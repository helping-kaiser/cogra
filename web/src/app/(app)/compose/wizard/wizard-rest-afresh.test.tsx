// The rest of a new post that expired under its open seal, signed afresh by
// Retry (NetworkError.md:89), driven through the wizard over a server that
// stages one act at a time.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { postRestOn, postRestRow, readPostRest } from "@/lib/compose/post-rest";
import { intentOf, type SigningAttempt } from "@/lib/compose/same-signing";
import { createSealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, postRequestOf, type WizardState } from "@/lib/compose/wizard";
import { readExpiredCards, resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { retryDidntSignRow } from "@/lib/didnt-sign/retry";
import { addDidntSignRow, listDidntSignRows, removeDidntSignRow, resetDidntSignForTests, updateDidntSignRow } from "@/lib/didnt-sign/rows";
import { newReferenceDraft } from "@/lib/references/draft";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { newTagDraft } from "@/lib/topics/draft";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { StagedActs, webLocks } from "@/test/staged-acts";
import { ComposeWizard } from "./wizard-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("resume=1"),
}));

const NOT_THROUGH = "That didn't go through. Try again.";
const NO_ANSWER = "That didn't send. Try again.";
const IDS = ["w-post", "w-tag", "w-cite-1", "w-cite-2"];
const AFRESH = ["w-post", "w-tag", "cite-p-1-afresh-1", "cite-p-2-afresh-1"];
const PAGE = "/posts/post-1?published=1";

let acts = new StagedActs();
let posts = 0;
const server = startMswServer(
  gqlLink.mutation("PreparePost", () => {
    posts += 1;
    const batch = [acts.stage("w-post", "post"), acts.stage("w-tag", "tag-saltmaps"), acts.stage("w-cite-1", "cite-p-1"), acts.stage("w-cite-2", "cite-p-2")];
    return HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: "post-1",
          writes: batch.map(({ id, family, canonicalProposal }) => ({
            __typename: "PreparedWrite",
            id,
            family,
            canonicalProposal,
            gcAfterEpochs: 3,
          })),
          userErrors: [],
        },
      },
    });
  }),
);

const AT_THE_SEAL: WizardState = {
  ...emptyWizard(),
  step: "seal",
  mode: "words",
  words: "Three weekends at low tide.",
  title: "Salt maps of the coast road",
  tags: [newTagDraft("saltmaps")],
  references: [
    newReferenceDraft("p-1", { kind: "Post", label: "The long way home", href: "/p/p-1" }),
    newReferenceDraft("p-2", { kind: "Post", label: "Tide tables", href: "/p/p-2" }),
  ],
};

/** The browser's one draft; `full` refuses a save that names a write signed afresh, as a full disk does. */
function browserDraft() {
  const disk: { held: WizardState | null; full: boolean } = { held: AT_THE_SEAL, full: false };
  const drafts: ComposeDraftStore = {
    save: async (state) => {
      if (disk.full && state.attempt?.writes.some((id) => id.includes("-afresh-"))) throw new DOMException("no room", "QuotaExceededError");
      disk.held = state;
    },
    load: async () => disk.held,
    clear: async () => {
      disk.held = null;
    },
    abandonPendingSaves: () => undefined,
  };
  return { disk, drafts };
}

function mount({ disk, drafts } = browserDraft()) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const signAgain = vi.fn(async (ids: readonly string[]) => ids.map(acts.sign));
  const signer = fakeWriteSigner({ signStaged: vi.fn(async (write) => acts.sign(write.id)), signAgain });
  const view = renderWithProviders(
    <ComposeWizard
      store={fakeIdentityStore({ keyOnDevice: true })}
      drafts={drafts}
      seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
    />,
    { store, writeSigner: signer },
  );
  return { signer, disk, view, asked: () => signAgain.mock.calls.map(([ids]) => ids) };
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;
const stands = (line: string, left: string) =>
  waitFor(() => {
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent(`${left}, signed`);
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
  });
const pressRetry = () => fireEvent.click(screen.getByTestId("wizard-retry"));

/** The post and its tag out, `expired` of its citations found expired by a Retry. */
async function toExpired(expired: readonly string[] = ["w-cite-1", "w-cite-2"], browser = browserDraft()) {
  acts.lost = new Set(["cite-p-1", "cite-p-2"]);
  const mounted = mount(browser);
  fireEvent.click(await screen.findByTestId("wizard-sign"));
  await stands(NO_ANSWER, "2 things");
  acts.set("EXPIRED", ...expired);
  pressRetry();
  await stands(NOT_THROUGH, "2 things");
  // The press that found it prepares nothing.
  expect(acts.prepared).toEqual([]);
  expect(mounted.asked()).toEqual([IDS]);
  return mounted;
}
/** Another tab's Close: the row of the batch as it was first staged. */
const rowOfTheBatch = (attempt: SigningAttempt) =>
  postRestRow({
    state: { ...AT_THE_SEAL, attempt },
    landed: { tags: [true], references: [false, false] },
    expectation: { kind: "expectation", writes: [], netting: [] },
    pressedAt: 5,
    unheard: false,
  });

beforeEach(async () => {
  acts = new StagedActs();
  server.use(...acts.handlers());
  posts = 0;
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
  resetExpiredCardsForTests(() => globalThis.indexedDB);
  push.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

describe("Retry on a rest that expired under the open seal", () => {
  it("signs each expired act afresh, once, and the post's page opens", async () => {
    webLocks();
    const { asked } = await toExpired();
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
    expect(asked()).toEqual([IDS, AFRESH]);
    expect(acts.out("cite-p-1")).toHaveLength(1);
    expect(acts.out("cite-p-2")).toHaveLength(1);
    expect(posts).toBe(1);
  });

  it("one act expired beside one still open: the line at once, the count the whole rest, and Retry signs both", async () => {
    webLocks();
    // `toExpired` holds the line and `2 things` to it.
    const { asked } = await toExpired(["w-cite-1"]);
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(acts.prepared).toEqual(["cite-p-1"]);
    expect(asked()).toEqual([IDS, ["w-post", "w-tag", "cite-p-1-afresh-1", "w-cite-2"]]);
    expect(acts.out("cite-p-2")).toEqual(["w-cite-2"]);
  });

  it("the new ids are in the draft before anything is signed, and the next Retry asks them", async () => {
    webLocks();
    const { asked, signer, disk } = await toExpired();
    const inDraft: (readonly string[] | undefined)[] = [];
    vi.mocked(signer.signAgain!).mockImplementationOnce(async (ids) => {
      inDraft.push(disk.held?.attempt?.writes);
      return ids.map(acts.sign);
    });
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    expect(inDraft).toEqual([AFRESH]);
    acts.lost = new Set(["cite-p-2"]);
    pressRetry();
    await stands(NO_ANSWER, "1 thing");
    expect(asked()).toEqual([IDS, AFRESH, AFRESH]);
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
    expect(disk.held?.attempt).toMatchObject({ node: "post-1", writes: AFRESH });
    expect(posts).toBe(1);
  });

  it("Close after it writes one row with the new ids, whose own Retry signs them", async () => {
    webLocks();
    const { signer } = await toExpired();
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ kind: "post", retry: { kind: "staged", writeIds: AFRESH } }]);
    // Held to what the first press ordered.
    const { retry } = rows[0]!;
    expect(retry.kind === "staged" ? retry.expectation : null).toEqual(vi.mocked(signer.sign).mock.calls[0]![1]);
    acts.lost = new Set();
    const again = vi.fn(async (ids: readonly string[]) => ids.map(acts.sign));
    expect(
      await retryDidntSignRow(rows[0]!, {
        account: "acct-1",
        signer: { signAgain: again },
        pending: async () => ({ kind: "success", value: [] }),
        restage: async () => {},
      }),
    ).toBe("taken");
    expect(again.mock.calls).toEqual([[AFRESH, expect.anything()]]);
  });

  it("a new write that expires in its turn is signed afresh the same way", async () => {
    webLocks();
    await toExpired();
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    acts.set("EXPIRED", AFRESH[2]!);
    pressRetry();
    await stands(NOT_THROUGH, "2 things");
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2", "cite-p-1"]);
    expect(acts.out("cite-p-1")).toEqual(["cite-p-1-afresh-2"]);
  });
});

describe("Retry prepares nothing", () => {
  it("without Web Locks: the line only, and Retry asks the same signing", async () => {
    const { asked } = await toExpired();
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    expect(acts.prepared).toEqual([]);
  });

  it("while another tab holds the lock", async () => {
    const held = webLocks();
    const { asked } = await toExpired();
    held.add("cogra-didnt-sign-retry:post-1");
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    expect(acts.prepared).toEqual([]);
  });

  it("for an act the server knows no more: a null read is no proof of expiry", async () => {
    webLocks();
    const { asked } = await toExpired();
    acts.gone.add("w-cite-1");
    pressRetry();
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(acts.prepared).toEqual([]);
    expect(asked()[1]).toEqual(IDS);
  });

  it("while two untouched writes of the act stand: either may be about to be signed in another tab", async () => {
    webLocks();
    const { asked } = await toExpired(["w-cite-1"]);
    acts.stage("w-cite-1b", "cite-p-1");
    acts.stage("w-cite-1c", "cite-p-1");
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    expect(acts.prepared).toEqual([]);
  });

  it("while a row of the batch stands: another tab closed its seal", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    await addDidntSignRow("acct-1", await rowOfTheBatch(disk.held!.attempt!));
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    expect(acts.prepared).toEqual([]);
    expect(posts).toBe(1);
  });

  it("where the account's writes are not answered, and does once they are", async () => {
    webLocks();
    const { asked } = await toExpired();
    acts.lists = false;
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    expect(acts.prepared).toEqual([]);
    acts.lists = true;
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
  });
});

describe("where signing afresh stops half way", () => {
  it("a draft that cannot be saved signs nothing, and the next Retry takes the same new writes up", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    disk.full = true;
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]));
    await stands(NOT_THROUGH, "2 things");
    expect(asked()).toEqual([IDS]);
    expect(acts.out("cite-p-1")).toEqual([]);

    disk.full = false;
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(asked()).toEqual([IDS, AFRESH]);
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
  });

  it.each([
    ["FORBIDDEN", "wizard-transport-error", "wizard-retry"],
    ["NOT_FOUND", "wizard-seal-bug", "wizard-try-again"],
  ])("a prepare refused with %s signs nothing and says so, and the next press prepares again", async (code, says, button) => {
    webLocks();
    const { asked } = await toExpired();
    acts.refusal = { code, message: "no", field: null };
    acts.lost = new Set();
    pressRetry();
    await screen.findByTestId(button);
    expect(await screen.findByTestId(says)).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(asked()).toEqual([IDS]);
    acts.refusal = null;
    fireEvent.click(screen.getByTestId(button));
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(asked()).toEqual([IDS, AFRESH]);
  });
});

describe("two tabs on one draft", () => {
  const replacedElsewhere = (disk: { held: WizardState | null }) => {
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    disk.held = { ...disk.held!, attempt: { ...disk.held!.attempt!, writes } };
    return writes;
  };

  it("the other tab signed afresh first: its writes are signed, and none is prepared", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    const writes = replacedElsewhere(disk);
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(asked()).toEqual([IDS, writes]);
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
  });

  it("the other tab closed on its new writes: the row is the one holder, and the press signs the row's", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    const writes = replacedElsewhere(disk);
    await addDidntSignRow("acct-1", await rowOfTheBatch({ ...disk.held!.attempt!, writes }));
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(asked()).toEqual([IDS, writes]);
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
  });

  it("Close beside the other tab's row of the same press leaves that one row", async () => {
    webLocks();
    const { disk } = await toExpired();
    const writes = replacedElsewhere(disk);
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch({ ...disk.held!.attempt!, writes }));
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ id, retry: { writeIds: writes } }]);
  });
});

describe("a row of the old writes beside the tab that signed afresh", () => {
  const NO_WORD_BACK = "Can't reach the server — this may or may not have gone through.";
  /** A stale tab's Close: its row names the writes that were replaced. */
  const staleRow = async (disk: { held: WizardState | null }) =>
    addDidntSignRow("acct-1", await rowOfTheBatch({ ...disk.held!.attempt!, writes: IDS }));
  /** The next asking: each citation's approval leaves and gets no word back. */
  const noWord = (signer: ReturnType<typeof mount>["signer"]) =>
    vi.mocked(signer.signAgain!).mockImplementationOnce(async (ids) =>
      ids.map((id, place): WriteResult => (place < 2 ? acts.sign(id) : { kind: "failed", id, cause: new TypeError("Failed to fetch") })),
    );
  /** One row, which names `writes` for its own Retry and for the seal it opens alike. */
  const oneRowOf = async (writes: readonly string[], row: object = {}) => {
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ kind: "post", retry: { kind: "staged", writeIds: writes }, ...row }]);
    expect(readPostRest(rows[0]!)?.state.attempt?.writes).toEqual(writes);
  };

  it("Retry keeps the new writes, puts them in the row with what they were answered, and signs each act once", async () => {
    webLocks();
    const { asked, signer, disk } = await toExpired();
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    const id = await staleRow(disk);
    noWord(signer);
    pressRetry();
    await stands(NO_WORD_BACK, "2 things");
    expect(asked()).toEqual([IDS, AFRESH, AFRESH]);
    await waitFor(() => oneRowOf(AFRESH, { id, state: "noWordBack" }));
    acts.lost = new Set();
    pressRetry();
    await waitFor(() => expect(push).toHaveBeenCalledWith(PAGE));
    expect(acts.out("cite-p-1")).toEqual([AFRESH[2]]);
    expect(acts.prepared).toEqual(["cite-p-1", "cite-p-2"]);
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
  });

  it("Retry keeps new writes that the draft gave it, too", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    disk.held = { ...disk.held!, attempt: { ...disk.held!.attempt!, writes } };
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    await staleRow(disk);
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, writes, writes]));
    await waitFor(() => oneRowOf(writes));
  });

  it("a composer opened again on the new writes keeps them: the server reads them as live", async () => {
    webLocks();
    acts.stage("w-post", "post", "RELAYING");
    acts.stage("w-tag", "tag-saltmaps", "RELAYING");
    acts.stage("w-cite-1", "cite-p-1", "EXPIRED");
    acts.stage("w-cite-2", "cite-p-2", "EXPIRED");
    acts.prepare("cite-p-1");
    acts.prepare("cite-p-2");
    acts.lost = new Set(["cite-p-1", "cite-p-2"]);
    const browser = browserDraft();
    const attempt = { node: "post-1", writes: AFRESH, intent: intentOf(postRequestOf(AT_THE_SEAL)) };
    browser.disk.held = { ...AT_THE_SEAL, attempt };
    const { asked, disk } = mount(browser);
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await stands(NO_ANSWER, "2 things");
    await staleRow(disk);
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([AFRESH, AFRESH]));
    await waitFor(() => oneRowOf(AFRESH));
  });

  it("Close keeps the new writes: they and this tab's answers go into the row that stands", async () => {
    webLocks();
    const { signer, disk } = await toExpired();
    noWord(signer);
    pressRetry();
    await stands(NO_WORD_BACK, "2 things");
    const id = await staleRow(disk);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    await oneRowOf(AFRESH, { id, state: "noWordBack" });
    expect(await readExpiredCards("acct-1")).toEqual([]);
  });

  it("what the old writes were answered is not told to a row that took the new ones meanwhile", async () => {
    webLocks();
    const { signer, disk } = await toExpired();
    const id = await staleRow(disk);
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    vi.mocked(signer.signAgain!).mockImplementationOnce(async (ids) => {
      const [row] = await listDidntSignRows("acct-1");
      await updateDidntSignRow("acct-1", id, postRestOn(row!, writes)!);
      return ids.map((one, place): WriteResult => (place < 2 ? acts.sign(one) : { kind: "failed", id: one, cause: new TypeError("Failed to fetch") }));
    });
    pressRetry();
    await stands(NO_WORD_BACK, "2 things");
    await oneRowOf(writes, { id, state: "failed" });
  });

  it("a stale seal that pressed on the row follows it to the new writes", async () => {
    webLocks();
    const { asked, disk } = await toExpired();
    const id = await staleRow(disk);
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS]));
    await stands(NOT_THROUGH, "2 things");
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    await removeDidntSignRow("acct-1", id);
    await addDidntSignRow("acct-1", await rowOfTheBatch({ ...disk.held!.attempt!, writes }));
    pressRetry();
    await waitFor(() => expect(asked()).toEqual([IDS, IDS, writes]));
    await waitFor(() => oneRowOf(writes));
  });
});

describe("Close of a tab that stood still while another signed afresh", () => {
  /** The composer's own timed save is over: nothing of this tab reaches the draft again. */
  const idle = () => new Promise((resolve) => setTimeout(resolve, 300));
  const closed = async () => {
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
  };

  it("its row names the writes the draft holds, not the ones that were replaced", async () => {
    webLocks();
    const { disk } = await toExpired();
    await idle();
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    disk.held = { ...disk.held!, attempt: { ...disk.held!.attempt!, writes } };
    await closed();
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ retry: { kind: "staged", writeIds: writes } }]);
    expect(readPostRest(rows[0]!)?.state.attempt?.writes).toEqual(writes);
    expect(await readExpiredCards("acct-1")).toEqual([]);
  });

  it("no card says of an act that the other tab got out that it did not land", async () => {
    webLocks();
    const { disk } = await toExpired();
    await idle();
    const writes = ["w-post", "w-tag", acts.prepare("cite-p-1").id, acts.prepare("cite-p-2").id];
    acts.set("RELAYING", ...writes);
    // What the other tab leaves of a post that is taken: the copy put aside, and no draft.
    const { attempt, ...words } = disk.held!;
    await createSealedDraftStore({ activeAccountId: () => "acct-1" }).seal({ ...words, attempt: null }, { node: attempt!.node, writes });
    disk.held = null;
    await closed();
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    // A card is kept behind the row that goes.
    await idle();
    expect(await readExpiredCards("acct-1")).toEqual([]);
  });

  it("the old writes a stale tab put back in the draft are not taken for the new ones", async () => {
    webLocks();
    const { disk } = await toExpired();
    pressRetry();
    await stands(NO_ANSWER, "2 things");
    await idle();
    disk.held = { ...disk.held!, attempt: { ...disk.held!.attempt!, writes: IDS } };
    await closed();
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ retry: { writeIds: AFRESH } }]);
  });
});
