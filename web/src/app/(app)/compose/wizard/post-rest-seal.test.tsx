// The seal a new post's row on Didn't sign opens (DidntSign.md:43, :17): the
// post is out, and the rest of its press is signed from here.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { composeDraftStore } from "@/lib/compose/draft-store";
import { postRestRow, readPostRest, type RestRefusal } from "@/lib/compose/post-rest";
import type { SealFault } from "@/lib/compose/seal-fault";
import { intentOf } from "@/lib/compose/same-signing";
import { emptyWizard, postRequestOf, type WizardState } from "@/lib/compose/wizard";
import { readExpiredCards, resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import { hasRetry } from "@/lib/didnt-sign/retry";
import { addDidntSignRow, listDidntSignRows, resetDidntSignForTests, updateDidntSignRow } from "@/lib/didnt-sign/rows";
import { newReferenceDraft } from "@/lib/references/draft";
import { tokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { newTagDraft } from "@/lib/topics/draft";
import { byAnyTestId } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { webLocks } from "@/test/staged-acts";
import { PostRestSeal } from "./post-rest-seal";

const push = vi.fn();
const replace = vi.fn();
const router = { push, replace };
let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

let states: Record<string, string> = {};
let prepares = 0;
const server = startMswServer(
  gqlLink.query("StagedWrite", ({ variables }) =>
    states[String(variables.id)] === undefined
      ? HttpResponse.error()
      : HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state: states[String(variables.id)],
              carried: false,
              family: "PUBLISH",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        }),
  ),
  gqlLink.mutation("PreparePost", () => {
    prepares += 1;
    return HttpResponse.error();
  }),
);

const IDS = ["w-post", "w-tag", "w-cite"];
const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const refused = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "BAD_INPUT", message: "no", field: ["tags", "0", "name"] }],
});

const CONTENT: WizardState = {
  ...emptyWizard(),
  step: "seal",
  mode: "words",
  words: "Three weekends at low tide.",
  title: "Salt maps of the coast road",
  tags: [newTagDraft("saltmaps")],
  references: [newReferenceDraft("p-1", { kind: "Post", label: "The long way home", href: "/p/p-1" })],
};
const POST: WizardState = {
  ...CONTENT,
  attempt: { node: "post-1", writes: IDS, intent: intentOf(postRequestOf(CONTENT)) },
};
const OTHER: WizardState = { ...emptyWizard(), step: "details", mode: "words", words: "Another post entirely." };

async function keepRow(fault: SealFault | null = null): Promise<string> {
  return addDidntSignRow(
    "acct-1",
    await postRestRow({
      state: POST,
      landed: { tags: [false], references: [false] },
      expectation: { kind: "expectation", writes: [], netting: [] },
      pressedAt: Date.now(),
      unheard: false,
      fault,
    }),
  );
}

function open(id: string, again: (id: string) => WriteResult = done) {
  searchParams = new URLSearchParams({ rest: id });
  const signer = fakeWriteSigner({ signAgain: vi.fn(async (ids: readonly string[]) => ids.map(again)) });
  renderWithProviders(<PostRestSeal rowId={id} store={fakeIdentityStore({ keyOnDevice: true })} />, {
    store: tokenStore,
    writeSigner: signer,
  });
  return signer;
}

/** The server collected the batch, and the signer answers so. */
const collect = (ids: readonly string[]) => {
  for (const id of ids) states[id] = "EXPIRED";
};
const expired = (id: string): WriteResult => {
  collect(IDS);
  return { kind: "refused", id, errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }] };
};
const cards = async () => (await readExpiredCards("acct-1")).map(({ kind, name }) => ({ kind, name }));

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
  resetExpiredCardsForTests(() => globalThis.indexedDB);
  tokenStore.clear();
  tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" });
  states = { "w-post": "RELAYING", "w-tag": "AWAITING_APPROVAL", "w-cite": "AWAITING_APPROVAL" };
  prepares = 0;
  push.mockClear();
  replace.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

describe("a part-landed post's row, opened", () => {
  it("DidntSign.md:43 stands at the seal in its part-landed state, and the row stays", async () => {
    const id = await keepRow();
    open(id);
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("2 things, signed together");
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(2);
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  it("reads what landed since from the server, a Retry on the row having taken a part of it", async () => {
    states["w-tag"] = "LANDED";
    open(await keepRow());
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 1 thing"));
    expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
  });

  it("claims nothing where a read does not answer: no seal opens, and the row stands", async () => {
    states = {};
    open(await keepRow());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/didnt-sign"));
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(screen.queryByText("Landed")).toBeNull();
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    expect(await cards()).toEqual([]);
  });

  it("DidntSign.md:31 a row whose post expired opens no seal: it turns into the post's card", async () => {
    collect(IDS);
    open(await keepRow());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/didnt-sign"));
    expect(screen.queryByText("Landed")).toBeNull();
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    await waitFor(async () => expect(await cards()).toEqual([{ kind: "post", name: "Salt maps of the coast road" }]));
  });

  it("a row with nothing left to sign opens no seal: each act of it that expired gets its card", async () => {
    states["w-post"] = "LANDED";
    collect(["w-tag", "w-cite"]);
    open(await keepRow());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/didnt-sign"));
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    await waitFor(async () => expect((await cards()).map(({ kind }) => kind).sort()).toEqual(["citation", "tag"]));
  });

  // The one act that must never happen here: a fresh prepare is a second post.
  describe("never prepares", () => {
    const overToTheCards = async () => {
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/didnt-sign"));
      expect(prepares).toBe(0);
      expect(await listDidntSignRows("acct-1")).toEqual([]);
      await waitFor(async () => expect((await cards()).map(({ kind }) => kind)).toEqual(["post"]));
    };

    it("a press that finds the batch over signs nothing, and the row turns into its card", async () => {
      const signer = open(await keepRow(), expired);
      fireEvent.click(await screen.findByTestId("wizard-sign"));
      await overToTheCards();
      expect(signer.sign).not.toHaveBeenCalled();
      expect(await composeDraftStore.load("acct-1")).toBeNull();
    });

    it("nor after a stage back and forward, where the seal reads its plain commit", async () => {
      open(await keepRow(), expired);
      await screen.findByTestId("wizard-sign");
      fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
      fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next")));
      await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
      fireEvent.click(screen.getByTestId("wizard-sign"));
      await overToTheCards();
    });

    it("nor with a fact changed: the changed post is kept as the draft", async () => {
      open(await keepRow());
      await screen.findByTestId("wizard-sign");
      fireEvent.click(screen.getByTestId("wizard-open-license"));
      fireEvent.click(screen.getByTestId("wizard-license-attribution-1"));
      fireEvent.click(screen.getByTestId("wizard-license-done"));
      await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
      collect(IDS);
      fireEvent.click(screen.getByTestId("wizard-sign"));
      await overToTheCards();
      expect(await composeDraftStore.load("acct-1")).toMatchObject({ words: POST.words, attempt: null });
    });
  });

  it("signs no act afresh: one that expired beside one still open keeps the line it had, and Retry asks the same writes", async () => {
    webLocks();
    const signer = open(await keepRow(), (id) => {
      if (id === "w-post") return done(id);
      if (id === "w-cite") return { kind: "failed", id, cause: new TypeError("Failed to fetch"), approvalNeverLeft: true };
      states[id] = "EXPIRED";
      return { kind: "refused", id, errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }] };
    });
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    for (const press of [1, 2]) {
      await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(press));
      expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't send. Try again.");
      if (press === 1) fireEvent.click(screen.getByTestId("wizard-retry"));
    }
    // A prepare of any kind has no handler here and would fail the test.
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS, IDS]);
  });

  it("DidntSign.md:47 closed on a refused act, it opens with the notice standing", async () => {
    open(await keepRow({ kind: "bug" }));
    expect(await screen.findByTestId("wizard-seal-bug")).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-try-again")).toBeInTheDocument();
  });

  it("DidntSign.md:47 closed on a citation that never landed, it opens with that row's line", async () => {
    open(await keepRow({ kind: "row", targetId: "p-1" }));
    await screen.findByTestId("wizard-sign");
    expect(screen.getByText("This post didn't land, so it can't be cited.")).toBeInTheDocument();
  });

  it("the line goes once that citation is out", async () => {
    states["w-cite"] = "LANDED";
    open(await keepRow({ kind: "row", targetId: "p-1" }));
    await screen.findByTestId("wizard-sign");
    expect(screen.queryByText("This post didn't land, so it can't be cited.")).toBeNull();
  });

  it("signs the same signing, takes the row away once it is taken, and never touches the reader's own draft", async () => {
    await composeDraftStore.save(OTHER, "acct-1");
    const signer = open(await keepRow());
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledWith(IDS, expect.anything());
    expect(signer.sign).not.toHaveBeenCalled();
    expect(prepares).toBe(0);
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    expect((await composeDraftStore.load("acct-1"))?.words).toBe(OTHER.words);
  });

  it("Close returns to Didn't sign with the one row standing, and no second one", async () => {
    await composeDraftStore.save(OTHER, "acct-1");
    const id = await keepRow();
    open(id, (write) => (write === "w-post" ? done(write) : refused(write)));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/didnt-sign"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
    expect((await composeDraftStore.load("acct-1"))?.words).toBe(OTHER.words);
  });

  // NetworkError.md:37, :47, :81: the same line and Retry as at the first seal.
  it("an answered fault reads its line with Retry, which asks the row's own writes; Close leaves the one row", async () => {
    const id = await keepRow();
    const signer = open(id, (write) =>
      write === "w-post" ? done(write) : { kind: "refused", id: write, errors: [{ code: "INTERNAL", message: "no", field: null }] },
    );
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("2 things, signed together");
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await screen.findByTestId("wizard-transport-error");
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS, IDS]);
    expect(signer.sign).not.toHaveBeenCalled();
    expect(prepares).toBe(0);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/didnt-sign"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  it.each([
    ["NetworkError.md:27 no answer", true, "That didn't send. Try again."],
    ["NetworkError.md:13 no word back on an approval", undefined, "Can't reach the server — this may or may not have gone through."],
  ])("%s reads its line with Retry, which asks the row's own writes, over Close", async (_name, approvalNeverLeft, line) => {
    const id = await keepRow();
    const signer = open(id, (write) =>
      write === "w-post"
        ? done(write)
        : ({ kind: "failed", id: write, cause: new TypeError("Failed to fetch"), ...(approvalNeverLeft && { approvalNeverLeft }) } as WriteResult),
    );
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.queryByTestId("wizard-back")).toBeNull();
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS, IDS]);
    expect(prepares).toBe(0);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/didnt-sign"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  // NetworkError.md:7, :81: the device's refusal of the rest is the seal's to
  // say, and the post's words are no draft of a second one.
  it("a rest the device refuses keeps the seal and the one row, and saves no draft of the post", async () => {
    const id = await keepRow();
    const signer = open(id, (write) => ({ kind: "rejectedByDevice", id: write, reason: "changed" }));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await screen.findByTestId("wizard-transport-error");
    expect(push).not.toHaveBeenCalled();
    expect(await composeDraftStore.load("acct-1")).toBeNull();
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
    expect(prepares).toBe(0);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/didnt-sign"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  it("a row that is gone, or another account's, opens nothing", async () => {
    await keepRow();
    open("no-such-row");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/didnt-sign"));
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
  });

  it("a row whose every act was taken meanwhile leaves, and the post's page opens", async () => {
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite": "RELAYING" };
    open(await keepRow());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(await listDidntSignRows("acct-1")).toEqual([]);
  });
});

// DidntSign.md:45, :47: the row says that an act was refused, and the seal it
// opens shows which, for as long as that act is not out.
describe("the refusal a row keeps", () => {
  const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
  const citationDead = (id: string): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code: "NOT_FOUND", message: "no", field: ["references", "0", "target"] }],
  });
  const refusedAs = (id: string, code: "INTERNAL" | "APPROVAL_OUTCOME_UNKNOWN"): WriteResult => ({
    kind: "refused",
    id,
    errors: [{ code, message: "no", field: null }],
  });
  const refusedRow = async (refusals: readonly RestRefusal[]) => {
    const id = await addDidntSignRow(
      "acct-1",
      await postRestRow({
        state: POST,
        landed: { tags: [false], references: [false] },
        expectation: { kind: "expectation", writes: [], netting: [] },
        pressedAt: Date.now(),
        unheard: false,
        fault: refusals[0] ?? null,
        refusals,
      }),
    );
    await updateDidntSignRow("acct-1", id, { state: "citationRefused" });
    return id;
  };
  const kept = async () => {
    const [row, ...others] = await listDidntSignRows("acct-1");
    expect(others).toEqual([]);
    return { id: row!.id, state: row!.state, refusals: readPostRest(row!)?.refusals };
  };
  /** Presses again until the seal takes the press: it takes none before the last answer is written to the row. */
  const pressTaken = (signer: { signAgain?: unknown }, times: number, button: string) =>
    waitFor(() => {
      fireEvent.click(screen.getByTestId(button));
      expect(vi.mocked(signer.signAgain as () => void).mock.calls.length).toBeGreaterThanOrEqual(times);
    });
  /** Nothing answers for the cited post any more. */
  const citedIsGone = () =>
    server.use(
      gqlLink.query("ContentGraphIds", ({ variables }) =>
        HttpResponse.json({ data: { nodes: (variables.ids as string[]).map(() => null) } }),
      ),
      gqlLink.query("UserGraphId", () => HttpResponse.json({ data: { user: null } })),
    );

  it("is the one met at the reopened seal, written to the same row", async () => {
    const id = await keepRow();
    open(id, (write) => (write === "w-tag" ? refused(write) : done(write)));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await screen.findByTestId("wizard-seal-bug");
    await waitFor(async () =>
      expect(await kept()).toEqual({ id, state: "citationRefused", refusals: [{ kind: "bug", place: 1 }] }),
    );
    expect(prepares).toBe(0);
  });

  it("names the citation that never landed, met the same way", async () => {
    const id = await keepRow();
    open(id, (write) => (write === "w-cite" ? citationDead(write) : done(write)));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByText("This post didn't land, so it can't be cited.")).toBeInTheDocument();
    await waitFor(async () =>
      expect(await kept()).toEqual({ id, state: "citationRefused", refusals: [{ kind: "row", targetId: "p-1", place: 2 }] }),
    );
  });

  it("is no refused signing where the citation is dead before anything is asked: the row keeps its Retry", async () => {
    const id = await keepRow();
    citedIsGone();
    const signer = open(id);
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    expect(await screen.findByText("This post didn't land, so it can't be cited.")).toBeInTheDocument();
    await waitFor(async () =>
      expect(await kept()).toEqual({ id, state: "failed", refusals: [{ kind: "row", targetId: "p-1", place: 2 }] }),
    );
    expect(hasRetry((await listDidntSignRows("acct-1"))[0]!)).toBe(true);
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("yields the row's line to an approval with no word back (:61), and stays kept until its act is out", async () => {
    const id = await refusedRow([{ kind: "bug", place: 1 }]);
    open(id, (write) => (write === "w-post" ? done(write) : lost(write)));
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    await waitFor(async () => expect(await kept()).toEqual({ id, state: "noWordBack", refusals: [{ kind: "bug", place: 1 }] }));
  });

  it("an approval whose outcome the server does not know has no word back either (:61)", async () => {
    const id = await keepRow();
    open(id, (write) => (write === "w-tag" ? refusedAs(write, "APPROVAL_OUTCOME_UNKNOWN") : done(write)));
    fireEvent.click(await screen.findByTestId("wizard-sign"));
    await waitFor(async () => expect(await kept()).toEqual({ id, state: "noWordBack", refusals: [] }));
  });

  it("stands where the same act is then answered for the whole act, its Retry still away", async () => {
    const id = await refusedRow([{ kind: "bug", place: 1 }]);
    const signer = open(id, (write) => (write === "w-tag" ? refusedAs(write, "INTERNAL") : done(write)));
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    await pressTaken(signer, 2, "wizard-retry");
    expect(await kept()).toEqual({ id, state: "citationRefused", refusals: [{ kind: "bug", place: 1 }] });
  });

  it("stands where a press read nothing", async () => {
    const id = await refusedRow([{ kind: "bug", place: 1 }]);
    const signer = open(id, lost);
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    // NetworkError.md:27: no answer reads its line with Retry.
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't send. Try again.");
    await pressTaken(signer, 2, "wizard-retry");
    expect(await kept()).toEqual({ id, state: "citationRefused", refusals: [{ kind: "bug", place: 1 }] });
  });

  it("goes once the act it names is out, from the seal and from the row", async () => {
    states["w-tag"] = "LANDED";
    const id = await refusedRow([{ kind: "bug", place: 1 }]);
    open(id);
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 1 thing"));
    expect(screen.queryByTestId("wizard-seal-bug")).toBeNull();
    await waitFor(async () => expect(await kept()).toEqual({ id, state: "failed", refusals: [] }));
  });

  it("another act's refusal stands in its place", async () => {
    states["w-tag"] = "LANDED";
    const id = await refusedRow([
      { kind: "bug", place: 1 },
      { kind: "row", targetId: "p-1", place: 2 },
    ]);
    open(id);
    expect(await screen.findByText("This post didn't land, so it can't be cited.")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-seal-bug")).toBeNull();
    await waitFor(async () =>
      expect(await kept()).toEqual({ id, state: "citationRefused", refusals: [{ kind: "row", targetId: "p-1", place: 2 }] }),
    );
  });
});
