// A press on a new post's seal that lands in part, driven through the wizard:
// the post is taken, and a tag or a citation staged with it is not
// (NetworkError.md:81-83; SealFaultBug.md:61-73).

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { postRestHref, postRestRow, readPostRest } from "@/lib/compose/post-rest";
import { createSealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { keepExpiredCards, readExpiredCards, resetExpiredCardsForTests } from "@/lib/didnt-sign/expired-cards";
import {
  addDidntSignRow,
  listDidntSignRows,
  removeDidntSignRow,
  resetDidntSignForTests,
  sweepDidntSignRows,
  updateDidntSignRow,
} from "@/lib/didnt-sign/rows";
import { newReferenceDraft } from "@/lib/references/draft";
import { createTokenStore } from "@/lib/session/token-store";
import type { UserError } from "@/lib/api/outcome";
import { hasRetry, retryDidntSignRow } from "@/lib/didnt-sign/retry";
import type { WriteResult } from "@/lib/signing/write-signer";
import { newTagDraft } from "@/lib/topics/draft";
import { byAnyTestId } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeWizard } from "./wizard-view";

/** Every sweep a Close started: its end is the signal that nothing more is written. */
const sweeps: Promise<readonly unknown[]>[] = [];
vi.mock("@/lib/didnt-sign/rows", async (original) => {
  const real = await original<typeof import("@/lib/didnt-sign/rows")>();
  return {
    ...real,
    sweepDidntSignRows: (...asked: Parameters<typeof real.sweepDidntSignRows>) => {
      const run = real.sweepDidntSignRows(...asked);
      sweeps.push(run);
      return run;
    },
  };
});

/** What the browser's marks say of an approval: that none was started. */
let noneStarted = true;
vi.mock("@/lib/signing/write-signer", async (original) => ({
  ...(await original<typeof import("@/lib/signing/write-signer")>()),
  noApprovalStarted: () => noneStarted,
}));

const push = vi.fn();
let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => searchParams,
}));

let prepares = 0;
/** The states the server answers a write's own read with, `GONE` for one it knows no more; a write not named here gets no answer. */
let states: Record<string, string> = {};
/** While set, no such read is answered. */
let unanswered: Promise<void> | null = null;
const stagedWrite = gqlLink.query("StagedWrite", async ({ variables }) => {
  await unanswered;
  return states[String(variables.id)] === undefined
    ? HttpResponse.error()
    : HttpResponse.json({
        data: {
          stagedWrite: states[String(variables.id)] === "GONE" ? null : {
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
      });
});
startMswServer(
  stagedWrite,
  // The minting record first, then the tags, then the citations.
  gqlLink.mutation("PreparePost", () => {
    prepares += 1;
    // A second prepare is a second post, its writes its own.
    const batch = prepares === 1 ? "" : `-again-${prepares}`;
    return HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: prepares === 1 ? "post-1" : `post-${prepares}`,
          writes: ["w-post", "w-tag", "w-cite-1", "w-cite-2"].map((id) => ({
            __typename: "PreparedWrite",
            id: `${id}${batch}`,
            family: "PUBLISH",
            canonicalProposal: "AA==",
            gcAfterEpochs: 3,
          })),
          userErrors: [],
        },
      },
    });
  }),
);

const IDS = ["w-post", "w-tag", "w-cite-1", "w-cite-2"];
const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const refused = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "BAD_INPUT", message: "no", field: ["tags", "0", "name"] }],
});
const expired = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }],
});
const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });
const answered = (code: UserError["code"]) => (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code, message: "no", field: null }],
});
/** The citations answered so, the post and its tag out. */
const citations = (answer: (id: string) => WriteResult) => (id: string) => (id.startsWith("w-cite") ? answer(id) : done(id));

/** The signer's own refusal of the asked-again batch. */
const deviceRefused = (id: string): WriteResult => ({ kind: "rejectedByDevice", id, reason: "changed" });

/** The server knows the write no more: its read answers null. */
const gone = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "NOT_FOUND", message: "the staged write is gone", field: null }],
});
/** The last asking is answered, and the seal has taken the answer in. */
const answeredAgain = async (signer: { signAgain?: unknown }) => {
  await vi.mocked(signer.signAgain as () => Promise<unknown>).mock.results.at(-1)!.value;
  await act(async () => {});
};

/** A draft left at its seal, which `resume=1` takes up at once. */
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

function heldDrafts(initial: WizardState): ComposeDraftStore & { held: () => WizardState | null } {
  let held: WizardState | null = initial;
  return {
    save: async (state) => {
      held = state;
    },
    load: async () => held,
    clear: async () => {
      held = null;
    },
    abandonPendingSaves: () => undefined,
    held: () => held,
  };
}

const seals = () => createSealedDraftStore({ activeAccountId: () => "acct-1" });

function mount(
  first: (id: string) => WriteResult,
  again: (id: string) => WriteResult = done,
  {
    drafts = heldDrafts(AT_THE_SEAL),
    copies = seals(),
    signAgain = async (ids) => ids.map(again),
  }: {
    drafts?: ReturnType<typeof heldDrafts>;
    copies?: SealedDraftStore;
    signAgain?: (ids: readonly string[]) => Promise<WriteResult[]>;
  } = {},
) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const signer = fakeWriteSigner({
    signStaged: vi.fn(async (write) => first(write.id)),
    signAgain: vi.fn(signAgain),
  });
  const view = renderWithProviders(
    <ComposeWizard
      store={fakeIdentityStore({ keyOnDevice: true })}
      drafts={drafts}
      seals={copies}
    />,
    { store, writeSigner: signer },
  );
  return { signer, drafts, view, store };
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;
const pressSign = async () => fireEvent.click(await screen.findByTestId("wizard-sign"));
const NO_ANSWER = "That didn't send. Try again.";
const NO_WORD_BACK = "Can't reach the server — this may or may not have gone through.";
/** The seal under a line with Retry in the commit's place, `left` still to be signed. */
const retryStands = (left: string) =>
  waitFor(() => {
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent(`${left}, signed`);
  });
const pressRetry = () => fireEvent.click(screen.getByTestId("wizard-retry"));
/** No answer, and the browser's marks say that no approval of it was started. */
const neverLeft = (id: string) => ({ ...lost(id), approvalNeverLeft: true }) as WriteResult;

beforeEach(async () => {
  states = {};
  noneStarted = true;
  unanswered = null;
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
  resetExpiredCardsForTests(() => globalThis.indexedDB);
  searchParams = new URLSearchParams("resume=1");
  prepares = 0;
  sweeps.length = 0;
  push.mockClear();
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

describe("a press that lands in part, the post itself out", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));
  const citationsLost = (id: string) => (id.startsWith("w-cite") ? lost(id) : done(id));

  it("SealFaultBug.md:61-65 the landed rows read Landed and Try again asks the same signing, preparing nothing", async () => {
    const { signer } = mount(citationsRefused);
    await pressSign();
    const notice = await screen.findByTestId("wizard-seal-bug");
    expect(notice).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("2 things, signed together");

    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    // The scoped re-sign answers a landed write done and never signs it again.
    expect(signer.signAgain).toHaveBeenCalledWith(IDS, expect.anything());
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it.each([
    ["NetworkError.md:27 with no answer before an approval left", neverLeft, NO_ANSWER],
    ["NetworkError.md:13 with no word back on an approval", lost, NO_WORD_BACK],
  ])("%s the line and Retry take the commit's place over Close, the landed rows kept (:81), and Retry asks the same signing", async (_name, answer, line) => {
    const { signer } = mount(citations(answer), citations(answer));
    await pressSign();
    for (const press of [1, 2]) {
      await retryStands("2 things");
      expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line);
      expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
      expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
      expect(screen.getByTestId("wizard-close")).toHaveTextContent("Close");
      expect(screen.queryByTestId("wizard-back")).toBeNull();
      if (press === 2) break;
      pressRetry();
      await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    }
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("a part landing at the second press is counted off the rest", async () => {
    mount(citationsLost, (id) => (id === "w-cite-2" ? lost(id) : done(id)));
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    await retryStands("1 thing");
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("1 thing, signed");
  });

  it("the header's X is named Close there, and only there", async () => {
    mount(citationsLost);
    expect(await screen.findByRole("button", { name: "Leave — your draft is kept" })).toBeInTheDocument();
    await pressSign();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "Leave — your draft is kept" })).toBeNull();
  });

  it("the back arrow does what it did: one stage back, the draft kept with its signing, the reading cleared", async () => {
    const { drafts, signer } = mount(citationsLost);
    await pressSign();
    await retryStands("2 things");
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    await waitFor(() => expect(screen.queryByTestId("wizard-seal-acts")).toBeNull());
    expect(push).not.toHaveBeenCalled();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(screen.getByRole("button", { name: "Leave — your draft is kept" })).toBeInTheDocument();
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("a changed fact takes the reading away, as it takes a fault away", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-open-license"));
    fireEvent.click(screen.getByTestId("wizard-license-attribution-1"));
    fireEvent.click(screen.getByTestId("wizard-license-done"));
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
    expect(screen.queryByText("Landed")).toBeNull();
  });
});

// NetworkError.md:91: the limit is no refusal of a tag or a citation, and no
// Retry stands beside its line: the commit is the way to ask again.
describe("an approval stopped by the attempt limit", () => {
  const LIMIT = "Limit reached for now. Try again in a little while.";
  const limited = answered("RATE_LIMITED");
  const limitStands = async (commit: string) => {
    const line = await screen.findByTestId("wizard-limited");
    expect(line).toHaveTextContent(LIMIT);
    expect(screen.getByTestId("wizard-sign")).toHaveTextContent(commit);
    expect(line.compareDocumentPosition(screen.getByTestId("wizard-sign")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const none of ["wizard-retry", "wizard-seal-bug", "wizard-transport-error"]) expect(screen.queryByTestId(none)).toBeNull();
  };

  it("part of the press out: the line stands above Sign 2 things, which signs the rest", async () => {
    const { signer } = mount(citations(limited));
    await pressSign();
    await limitStands("Sign 2 things");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-close")).toHaveTextContent("Close");
    await pressSign();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS]);
    expect(prepares).toBe(1);
  });

  it("Close leaves a row that keeps no refusal and has its Retry", async () => {
    mount(citations(limited));
    await pressSign();
    await limitStands("Sign 2 things");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    const [row] = await listDidntSignRows("acct-1");
    expect(row).toMatchObject({ state: "failed" });
    expect(hasRetry(row!)).toBe(true);
    expect(readPostRest(row!)?.refusals).toEqual([]);
  });

  it("on the plain seal: the line stands above Sign and publish, and the next press asks the same signing", async () => {
    const { signer } = mount(limited);
    await pressSign();
    await limitStands("Sign and publish");
    expect(screen.queryByText("Landed")).toBeNull();
    await pressSign();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(signer.signAgain).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("an act refused beside it keeps its own notice, and is the one refusal kept", async () => {
    mount((id) => (id === "w-cite-1" ? limited(id) : citations(refused)(id)));
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(readPostRest((await listDidntSignRows("acct-1"))[0]!)?.refusals).toEqual([{ kind: "bug", place: 3 }]);
  });

  it("an approval with no word back beside it is what the seal and the row say (:13)", async () => {
    mount((id) => (id === "w-cite-1" ? limited(id) : citations(lost)(id)));
    await pressSign();
    await retryStands("2 things");
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(NO_WORD_BACK);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ state: "noWordBack" }]);
  });
});

// The device refuses the asked-again batch while the server holds an act of it
// as taken (NetworkError.md:7, :81, :83; DidntSign.md:17, :19). The words are
// the ones the batch was made of, so they are never a draft with no signing.
describe("a press the device refuses over a batch that is landing", () => {
  const NOT_THROUGH = "That didn't go through. Try again.";
  const reads = (post: string, tag: string, cites?: string) => ({
    "w-post": post,
    "w-tag": tag,
    ...(cites === undefined ? {} : { "w-cite-1": cites, "w-cite-2": cites }),
  });
  const staysPartLanded = async () => {
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NOT_THROUGH);
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("2 things, signed together");
    expect(push).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
  };

  it.each([
    ["the plain first seal", lost, "wizard-retry"],
    ["the part-landed seal", citations(refused), "wizard-try-again"],
  ])("%s stands part-landed with its signing, a second press prepares nothing, and Close leaves one row", async (_name, first, button) => {
    states = reads("RELAYING", "LANDED", "AWAITING_APPROVAL");
    const { signer, drafts } = mount(first, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId(button));
    await staysPartLanded();
    expect(drafts.held()).toMatchObject({ title: AT_THE_SEAL.title, attempt: { node: "post-1", writes: IDS } });

    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await staysPartLanded();
    expect(signer.sign).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ kind: "post", state: "failed", retry: { kind: "staged", writeIds: IDS } }]);
    // Held to what the FIRST press ordered: the rebuilt one is what the device refused.
    const { retry } = rows[0]!;
    expect(retry.kind === "staged" ? retry.expectation : null).toEqual(vi.mocked(signer.sign).mock.calls[0]![1]);
    expect(drafts.held()).toBeNull();
    expect(prepares).toBe(1);
  });

  it("opens the post's page as a success only where every act of the press is out, and leaves no draft of it", async () => {
    states = reads("RELAYING", "LANDED", "RELAYING");
    const { drafts } = mount(lost, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(drafts.held()).toBeNull();
    expect(prepares).toBe(1);
  });

  it.each([
    ["an act the server did not answer for", undefined],
    ["an act that expired beside one still open", "EXPIRED"],
  ])("does not leave over %s", async (_name, cite) => {
    states = { ...reads("RELAYING", "LANDED"), "w-cite-2": "AWAITING_APPROVAL", ...(cite === undefined ? {} : { "w-cite-1": cite }) };
    const { drafts } = mount(lost, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await staysPartLanded();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
  });

  it("NetworkError.md:13 says that the rest may have gone through where the server does not answer for an approval that may have left", async () => {
    noneStarted = false;
    states = { ...reads("RELAYING", "LANDED"), "w-cite-2": "AWAITING_APPROVAL" };
    mount(lost, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() =>
      expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(
        "Can't reach the server — this may or may not have gone through.",
      ),
    );
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ state: "noWordBack" }]);
  });

  it("SealFaultBug.md:73 a tag out without its post reads no row as Landed, and its signing is kept", async () => {
    states = reads("AWAITING_APPROVAL", "RELAYING", "AWAITING_APPROVAL");
    const { drafts } = mount(lost, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() => expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(NOT_THROUGH));
    expect(screen.queryByText("Landed")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(prepares).toBe(1);
  });

  it("NetworkError.md:13 a post whose approval has no recorded answer is not claimed as landed, and no page opens", async () => {
    states = reads("APPROVAL_UNCONFIRMED", "AWAITING_APPROVAL", "AWAITING_APPROVAL");
    const { drafts } = mount(lost, deviceRefused);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    await waitFor(() =>
      expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(
        "Can't reach the server — this may or may not have gone through.",
      ),
    );
    expect(screen.queryByText("Landed")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(prepares).toBe(1);
  });
});

// A press made under a part-landed reading signs its own batch or nothing: a
// batch found over is never prepared afresh in the same press, since the button
// signs the rest and a fresh batch is a second post.
describe("a press under the reading whose batch is over", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));
  const citationsLost = (id: string) => (id.startsWith("w-cite") ? lost(id) : done(id));

  it.each([
    ["Retry", citationsLost, "wizard-retry"],
    ["Try again", citationsRefused, "wizard-try-again"],
  ])("%s prepares and signs nothing, and the seal says so (NetworkError.md:89)", async (_name, first, button) => {
    const { signer, drafts } = mount(first, expired);
    await pressSign();
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId(button));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByText("Landed")).toBeNull();
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    // The signing is over, so the draft carries none.
    await waitFor(() => expect(drafts.held()?.attempt).toBeNull());

    // The post itself is over: only a new press, its Retry, makes a new one.
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(prepares).toBe(2));
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(2));
  });

  // The device refuses the words it once signed, and the server has every act as expired.
  it("a batch the device refuses is over where the server reads every write as expired", async () => {
    const { signer, drafts } = mount(citationsLost, deviceRefused);
    await pressSign();
    await retryStands("2 things");
    states = Object.fromEntries(IDS.map((write) => [write, "EXPIRED"]));
    pressRetry();
    await waitFor(() => expect(screen.queryByText("Landed")).toBeNull());
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    await waitFor(() => expect(drafts.held()?.attempt).toBeNull());
    expect(prepares).toBe(1);
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(2));
    expect(prepares).toBe(2);
  });

  it("a batch the device refuses is not over where the server knows one write no more", async () => {
    const { signer, drafts } = mount(citationsLost, deviceRefused);
    await pressSign();
    await retryStands("2 things");
    states = { ...Object.fromEntries(IDS.map((write) => [write, "EXPIRED"])), "w-cite-2": "GONE" };
    for (const press of [1, 2]) {
      pressRetry();
      await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(press));
      await answeredAgain(signer);
      expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    }
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(prepares).toBe(1);
  });

  it("the new batch never reads what the old one landed", async () => {
    let round = 0;
    mount((id) => (id.includes("again") ? lost(id) : citationsLost(id)), (id) => {
      round += 1;
      return round <= IDS.length ? expired(id) : lost(id);
    });
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    fireEvent.click(await screen.findByTestId("wizard-retry"));
    // The new post's own press got no answer: nothing of it is known to be out.
    await waitFor(() => expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent("That didn't send. Try again."));
    expect(screen.queryByText("Landed")).toBeNull();
  });
});

// NetworkError.md:37-43, :47, :81: a press under the reading that the server
// answered with a fault says which, and its Retry asks for the rest alone.
describe("a press under the reading that is answered with a fault", () => {
  it.each([
    ["INTERNAL", "That didn't go through. Try again."],
    ["FORBIDDEN", "That didn't go through. Try again."],
    ["SIGNATURE_INVALID", "That didn't go through. Try again."],
    ["BAD_INPUT", "That didn't go through. Try again."],
    ["EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ] as const)("%s reads its line with Retry, the landed rows and the count kept", async (code, line) => {
    let round = 0;
    const { signer } = mount(citations(lost), done, {
      signAgain: async (ids) => {
        round += 1;
        return ids.map(round === 1 ? citations(answered(code)) : done);
      },
    });
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(line);
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("2 things, signed together");
    expect(screen.getByTestId("wizard-close")).toHaveTextContent("Close");

    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS, IDS]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("Close under the line leaves the rest as its one row", async () => {
    mount(citations(answered("INTERNAL")));
    await pressSign();
    await screen.findByTestId("wizard-transport-error");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ kind: "post", state: "failed", retry: { writeIds: IDS } }]);
  });
});

// NetworkError.md:89, the post itself out: the seal says that nothing went
// through, on the server's own answer, and prepares nothing for it.
describe("a press on a rest that expired under the open seal", () => {
  it.each([
    ["expired", citations(expired)],
    ["signed in part, the last act expired", (id: string) => (id === "w-cite-2" ? expired(id) : done(id))],
  ])("reads its line with Retry where the rest is %s, and Retry asks again and prepares nothing", async (_name, again) => {
    const { signer, drafts } = mount(citations(lost), again);
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    for (const press of [1, 2]) {
      await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(press));
      expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
      expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
      if (press === 1) fireEvent.click(screen.getByTestId("wizard-retry"));
    }
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS, IDS]);
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
  });

  it("beside an act with no word back keeps that act's line and Retry: what is left is still signed by it", async () => {
    const { signer } = mount(citations(lost), (id) => (id === "w-cite-1" ? expired(id) : citations(lost)(id)));
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    await answeredAgain(signer);
    await retryStands("2 things");
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(NO_WORD_BACK);
    expect(prepares).toBe(1);
  });
});

// NetworkError.md:89 is for a signing FOUND EXPIRED. A batch that ended in any
// other way says nothing of the post, which was read as out: the press keeps
// its signing, and no press makes a second post of the same words.
describe("a press on a rest that ended with no expiry read", () => {
  it.each([
    ["every write refused to this device", answered("FORBIDDEN"), "wizard-transport-error", "wizard-retry"],
    ["no write known any more", gone, "wizard-seal-bug", "wizard-try-again"],
    ["the post unknown, the rest expired", (id: string) => (id === "w-post" ? gone(id) : expired(id)), "wizard-seal-bug", "wizard-try-again"],
  ] as const)("%s: the signing stays, and the next press asks it again and prepares nothing", async (_name, again, says, button) => {
    const { signer, drafts } = mount(citations(lost), again);
    await pressSign();
    await retryStands("2 things");
    pressRetry();
    expect(await screen.findByTestId(says)).toBeInTheDocument();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId(button));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await answeredAgain(signer);
    expect(await screen.findByTestId(says)).toBeInTheDocument();
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
  });

  it("the post known no more beside an act with no answer: it still reads Landed over Close, never Discard the post", async () => {
    const { signer } = mount(citations(refused), (id) => (id === "w-post" ? gone(id) : lost(id)));
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    await answeredAgain(signer);
    expect(await screen.findByTestId("wizard-seal-bug")).not.toHaveTextContent("Nothing was signed");
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    expect(screen.getByTestId("wizard-close")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-discard")).toBeNull();
    expect(prepares).toBe(1);
  });

  // NetworkError.md:81: a post read as expired is out no more, whatever is
  // answered after it; and the press after it still prepares nothing.
  it("a post last read as expired never reads Landed again, until the server answers it as taken", async () => {
    const answers = [
      (id: string) => (id === "w-post" ? expired(id) : lost(id)),
      answered("FORBIDDEN"),
      lost,
      citations(refused),
    ];
    let press = 0;
    const { signer } = mount(citations(refused), done, { signAgain: async (ids) => ids.map(answers[press++]!) });
    await pressSign();
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    for (const line of [NO_ANSWER, "That didn't go through. Try again.", NO_ANSWER]) {
      await waitFor(() => expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line));
      expect(screen.queryByText("Landed")).toBeNull();
      expect(prepares).toBe(1);
      pressRetry();
    }
    expect(await screen.findByTestId("wizard-seal-bug")).toBeInTheDocument();
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(signer.signAgain).toHaveBeenCalledTimes(4);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("nor after a stage back and forward, where the seal reads its plain commit", async () => {
    const { signer } = mount(citations(lost), answered("FORBIDDEN"));
    await pressSign();
    await retryStands("2 things");
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    fireEvent.click(await screen.findByTestId(byAnyTestId("wizard-next", "composeDetails.next")));
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
    await pressSign();
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(signer.signAgain).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });
});

// One press has one holder: once Close wrote the row, the draft beside it
// signs nothing, whatever step after the row failed.
describe("Close leaves one holder of the press", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));
  const rowOfTheBatch = () =>
    postRestRow({
      state: { ...AT_THE_SEAL, attempt: { node: "post-1", writes: IDS, intent: "{}" } },
      landed: { tags: [true], references: [false, false] },
      expectation: { kind: "expectation", writes: [], netting: [] },
      pressedAt: 5,
      unheard: false,
    });

  it("a draft left beside its row is no draft: the next opening offers nothing", async () => {
    const copies: SealedDraftStore = { ...seals(), seal: async () => Promise.reject(new Error("no room")) };
    const { drafts, view } = mount(citationsRefused, done, { copies });
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    expect(drafts.held()).not.toBeNull();
    view.unmount();
    window.history.replaceState(null, "");

    const { signer } = mount(done, done, { drafts });
    expect(await screen.findByTestId("wizard-to-words")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-sign")).toBeNull();
    expect(signer.signAgain).not.toHaveBeenCalled();
    // What Close could not put aside is put aside now.
    await waitFor(() => expect(drafts.held()).toBeNull());
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  // DidntSign.md:43 and SigningAfterClose.md:27: the same signing the row's
  // Retry asks, and never a jump to the page.
  it("a press on a seal whose batch another tab closed signs the rest, and the row leaves once all is taken", async () => {
    const { signer, drafts } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    await addDidntSignRow("acct-1", await rowOfTheBatch());
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    expect(vi.mocked(signer.signAgain!).mock.calls.map(([ids]) => ids)).toEqual([IDS]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    expect(drafts.held()).toBeNull();
    expect(push.mock.calls).toEqual([["/posts/post-1?published=1"]]);
  });

  it("not all taken, the row stays the one row and says what the press was answered, and Close keeps it one", async () => {
    mount(citationsRefused, (id) => (id === "w-cite-2" ? refused(id) : done(id)));
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("1 thing, signed"));
    expect(await screen.findByTestId("wizard-seal-bug")).toBeInTheDocument();
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ id, state: "citationRefused" }]);
    expect(readPostRest(rows[0]!)?.refusals).toEqual([{ kind: "bug", place: 3 }]);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
    expect(prepares).toBe(1);
  });

  it("prepares nothing where the post itself is found over, whatever the seal read before", async () => {
    // Taken up from the draft: the seal is plain, with no part-landed reading.
    const drafts = heldDrafts(AT_THE_SEAL);
    const first = mount(citationsRefused, done, { drafts });
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    first.view.unmount();
    window.history.replaceState(null, "");
    const { signer } = mount(done, expired, { drafts });
    await screen.findByTestId("wizard-sign");
    await addDidntSignRow("acct-1", await rowOfTheBatch());
    await pressSign();
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(signer.signAgain).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
    expect(push).not.toHaveBeenCalled();
  });

  // The row holds those words: a fresh post beside it would be a second holder.
  it("prepares no post where the device refuses and every write reads as expired: the row stands", async () => {
    const { signer, drafts } = mount(citationsRefused, deviceRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    states = Object.fromEntries(IDS.map((write) => [write, "EXPIRED"]));
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    for (const press of [1, 2]) {
      await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(press));
      await answeredAgain(signer);
      expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
      if (press === 1) pressRetry();
    }
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ id }]);
    expect(drafts.held()?.attempt).toMatchObject({ writes: IDS });
  });

  /**
   * THE FORCED ORDER of two tabs: the row's Retry has read every write as open
   * and is held there while the seal's press reads the same and signs. The
   * server's half is relay.rs `submit_approval`: an approval of a write it has
   * already taken is taken for the same act, never for a second one.
   */
  it("the row's Retry and the press at once name the same writes and no other, and one row leaves once", async () => {
    const taken = new Set(["w-post", "w-tag"]);
    const approvals: string[] = [];
    const tab = (between: () => Promise<void> = async () => {}) => async (ids: readonly string[]) => {
      const open = ids.filter((id) => !taken.has(id));
      await between();
      for (const id of open) {
        approvals.push(id);
        taken.add(id);
      }
      return ids.map(done);
    };
    const { signer } = mount(citationsRefused, done, { signAgain: tab() });
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    let goOn = () => {};
    let hasRead = () => {};
    const read = new Promise<void>((resolve) => {
      hasRead = resolve;
    });
    const heldThere = () =>
      new Promise<void>((resolve) => {
        goOn = resolve;
        hasRead();
      });
    const [row] = await listDidntSignRows("acct-1");
    const retry = retryDidntSignRow(row!, {
      account: "acct-1",
      signer: { signAgain: tab(heldThere) },
      pending: async () => ({ kind: "success", value: [] }),
      restage: async () => {},
    });
    await read;
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    goOn();
    expect(await retry).toBe("taken");
    // What the page does with a taken Retry, on a row that is gone.
    await removeDidntSignRow("acct-1", id);
    expect(await listDidntSignRows("acct-1")).toEqual([]);
    expect(signer.signAgain).toHaveBeenCalledTimes(1);
    expect(new Set(approvals)).toEqual(new Set(["w-cite-1", "w-cite-2"]));
    expect([...taken].sort()).toEqual([...IDS].sort());
    expect(prepares).toBe(1);
  });

  it("an answer of the row's Retry that comes after the row left brings none back", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    await updateDidntSignRow("acct-1", id, { state: "failedAgain" });
    expect(await listDidntSignRows("acct-1")).toEqual([]);
  });

  it("with a fact changed since it is another signing: nothing is signed or prepared, and the row stands", async () => {
    const { signer } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    fireEvent.click(screen.getByTestId("wizard-open-license"));
    fireEvent.click(screen.getByTestId("wizard-license-attribution-1"));
    fireEvent.click(screen.getByTestId("wizard-license-done"));
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
    await pressSign();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/didnt-sign"));
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  // THE FORCED ORDER: the device refuses the batch, the server says it is
  // landing, and a second press comes before the post's page has taken over.
  it("a second press while the landing post's page is on its way prepares no second post", async () => {
    const { signer } = mount(citationsRefused, deviceRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    await addDidntSignRow("acct-1", await rowOfTheBatch());
    states = Object.fromEntries(IDS.map((write) => [write, "RELAYING"]));
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    await act(async () => {});
    await pressSign();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(push.mock.calls).toEqual([["/posts/post-1?published=1"], ["/posts/post-1?published=1"]]);
    // Everything of the press is read as out, so its row leaves (DidntSign.md:37).
    expect(await listDidntSignRows("acct-1")).toEqual([]);
  });

  it("under a row, a refusal by the device over a part that is out leaves the row and its signing, and no page opens", async () => {
    states = { "w-post": "RELAYING", "w-tag": "LANDED", "w-cite-1": "AWAITING_APPROVAL", "w-cite-2": "RELAYING" };
    const { signer, drafts, id } = await plainSealUnderARow(deviceRefused);
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("1 thing, signed");
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await screen.findByTestId("wizard-transport-error");
    expect(prepares).toBe(1);
    expect(push).not.toHaveBeenCalled();
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
  });

  /** The seal taken up from the draft, reading its plain commit, with another tab's row beside it. */
  const plainSealUnderARow = async (again: (id: string) => WriteResult, aside?: WizardState) => {
    const drafts = heldDrafts(AT_THE_SEAL);
    const first = mount(citationsRefused, done, { drafts });
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    first.view.unmount();
    window.history.replaceState(null, "");
    const { signer } = mount(done, again, { drafts });
    await screen.findByTestId("wizard-sign");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    if (aside !== undefined) await seals().seal(aside, { node: "post-1", writes: ["w-post"] });
    await pressSign();
    return { signer, drafts, id };
  };

  it("under a row the attempt limit takes nothing from it: its Retry stands and it keeps no refusal (DidntSign.md:39)", async () => {
    const { id } = await plainSealUnderARow(citations(answered("RATE_LIMITED")));
    expect(await screen.findByTestId("wizard-limited")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-retry")).toBeNull();
    const [row] = await listDidntSignRows("acct-1");
    expect(row).toMatchObject({ id, state: "failed" });
    expect(hasRetry(row!)).toBe(true);
    expect(readPostRest(row!)?.refusals).toEqual([]);
  });

  it("under a row a batch that ended with no expiry read keeps its signing, and no press prepares", async () => {
    const { signer, drafts, id } = await plainSealUnderARow(answered("FORBIDDEN"));
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await answeredAgain(signer);
    expect(prepares).toBe(1);
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  // SealFaultBug.md:67: the row holds what was read of the post, so the seal
  // offers nothing against a post that is out.
  it("with no write known any more the seal reads the row's landed acts and Close, and never Discard the post", async () => {
    const { drafts, id } = await plainSealUnderARow(gone);
    const notice = await screen.findByTestId("wizard-seal-bug");
    expect(notice).toHaveTextContent("That's a fault on our side, not yours. Telling us helps us fix it.");
    expect(notice).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/);
    expect(slotOf("wizard-seal-tags")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("wizard-close")).toHaveTextContent("Close");
    expect(screen.queryByTestId("wizard-discard")).toBeNull();
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
    expect(prepares).toBe(1);
  });

  it("the whole press over leaves one holder of its words: the draft, with neither the row nor the copy put aside", async () => {
    states = Object.fromEntries(IDS.map((write) => [write, "EXPIRED"]));
    const { drafts } = await plainSealUnderARow(expired, AT_THE_SEAL);
    expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    expect(await seals().list()).toEqual([]);
    expect(drafts.held()).toMatchObject({ title: AT_THE_SEAL.title, attempt: null });
    await waitFor(async () => expect((await readExpiredCards("acct-1")).map(({ kind }) => kind)).toEqual(["post"]));
    expect(prepares).toBe(1);
  });

  it("a copy put aside with other words is no second holder, and waits", async () => {
    states = Object.fromEntries(IDS.map((write) => [write, "EXPIRED"]));
    await plainSealUnderARow(expired, { ...AT_THE_SEAL, title: "Other words" });
    await screen.findByTestId("wizard-transport-error");
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
    expect((await seals().list()).map(({ state }) => state.title)).toEqual(["Other words"]);
  });

  it("Close in a second tab on one draft adds no second row", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const id = await addDidntSignRow("acct-1", await rowOfTheBatch());
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect((await listDidntSignRows("acct-1")).map((row) => row.id)).toEqual([id]);
  });

  it("a press while Close writes is refused", async () => {
    const { signer } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    fireEvent.click(screen.getByTestId("wizard-try-again"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    await act(async () => {});
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  it("Close works again where the page did not change", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    await act(async () => {});
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
    expect(push).toHaveBeenLastCalledWith("/feed");
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });
});

describe("Close, the post itself out", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));

  it("SealFaultBug.md:69 leaves the rest as one row, asking nothing, and the draft is no draft any more", async () => {
    const { drafts, signer } = mount(citationsRefused);
    const before = Date.now();
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(screen.queryByRole("dialog")).toBeNull();

    const rows = await listDidntSignRows("acct-1");
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      kind: "post",
      name: "Salt maps of the coast road",
      state: "failed",
      retry: { kind: "staged", writeIds: IDS },
    });
    expect(row!.pressedAt).toBeGreaterThanOrEqual(before);
    // The whole press's expectation, so the Retry is checked as the press was.
    const { retry } = row!;
    expect(retry.kind === "staged" ? retry.expectation.writes : []).toHaveLength(4);
    expect(postRestHref(row!)).toContain(row!.id);
    expect(readPostRest(row!)).toMatchObject({
      node: "post-1",
      landed: { tags: [true], references: [false, false] },
      state: { step: "seal", title: "Salt maps of the coast road", attempt: { node: "post-1", writes: IDS } },
      // DidntSign.md:47: the refusal it was closed on stands at the reopening.
      fault: { kind: "bug" },
    });

    expect(drafts.held()).toBeNull();
    // Kept aside for the post's own expiry, by its own write alone.
    expect((await seals().list()).map(({ node, writes }) => ({ node, writes }))).toEqual([
      { node: "post-1", writes: ["w-post"] },
    ]);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("the header's X does what Close does, and no word back is said on the row", async () => {
    mount((id) => (id.startsWith("w-cite") ? lost(id) : done(id)));
    await pressSign();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ kind: "post", state: "noWordBack" }]);
  });

  it("keeps the draft, its signing with it, where the row cannot be written", async () => {
    const { drafts } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    const open = vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
      throw new Error("no store");
    });
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    open.mockRestore();
    expect(drafts.held()?.attempt).toEqual(expect.objectContaining({ node: "post-1", writes: IDS }));
  });
});

describe("a tag taken without its post", () => {
  it("SealFaultBug.md:73 every row, the total and the ways out read as before the press", async () => {
    mount((id) => (id === "w-tag" ? done(id) : refused(id)));
    await pressSign();
    // SealFaultBug.md:75: the fact drops the words that nothing was signed.
    expect(await screen.findByTestId("wizard-seal-bug")).toHaveTextContent(
      "That's a fault on our side, not yours. Telling us helps us fix it.",
    );
    expect(screen.getByTestId("wizard-seal-bug")).not.toHaveTextContent("Nothing was signed");
    expect(screen.queryByText("Landed")).toBeNull();
    expect(slotOf("wizard-seal-tags")).toHaveTextContent("1 tag");
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("4 things, signed together");
    expect(screen.getByTestId("wizard-discard")).toHaveTextContent("Discard the post");
    expect(screen.queryByTestId("wizard-close")).toBeNull();
    expect(screen.getByRole("button", { name: "Leave — your draft is kept" })).toBeInTheDocument();
    // SealDiscardConfirm.md:21: the ask does not say that nothing was signed.
    fireEvent.click(screen.getByTestId("wizard-discard"));
    const ask = screen.getByTestId("wizard-discard-confirm");
    expect(ask).toHaveTextContent("The draft goes, with its pictures, tags and citations.");
    expect(ask).not.toHaveTextContent("Nothing was signed");
    await act(async () => {});
  });
});

// The row's Retry holds the batch to what the press ordered (`signAgain`): held
// to anything else the signer refuses every write and forgets its material.
describe("the expectation a row is written with", () => {
  const tagLost = (id: string) => (id === "w-post" ? done(id) : lost(id));
  const pickLicense = (tier: 0 | 1) => {
    fireEvent.click(screen.getByTestId("wizard-open-license"));
    fireEvent.click(screen.getByTestId(`wizard-license-attribution-${tier}`));
    fireEvent.click(screen.getByTestId("wizard-license-done"));
  };

  it("is the press's own after a changed fact, a press with no answer, and the fact changed back", async () => {
    const { signer } = mount(tagLost);
    await pressSign();
    await retryStands("3 things");
    pickLicense(1);
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign and publish"));
    await pressSign();
    // No write's state could be read: nothing is decided and nothing is signed.
    expect(await screen.findByTestId("wizard-transport-error")).toBeInTheDocument();
    expect(signer.signAgain).not.toHaveBeenCalled();
    pickLicense(0);
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));

    const [row] = await listDidntSignRows("acct-1");
    const pressed = vi.mocked(signer.sign).mock.calls[0]![1];
    expect(row!.retry).toMatchObject({ kind: "staged", writeIds: IDS });
    expect(row!.retry.kind === "staged" ? row!.retry.expectation : null).toEqual(pressed);
    expect(prepares).toBe(1);
  });
});

// DidntSign.md:61 is an approval's that got no word back. A press whose batch
// could not be read whole sends none.
describe("what the row says of an approval, after a press that read nothing", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));
  const citationsLost = (id: string) => (id.startsWith("w-cite") ? lost(id) : done(id));
  const unread = (id: string) =>
    (id.startsWith("w-cite") ? { ...lost(id), approvalNeverLeft: true } : lost(id)) as WriteResult;

  it.each([
    ["a definite refusal before it: no word of a lost approval", citationsRefused, "wizard-try-again", "failed", NO_ANSWER],
    ["a lost approval before it: the row still says so, as the seal does", citationsLost, "wizard-retry", "noWordBack", NO_WORD_BACK],
  ])("%s", async (_name, first, button, state, line) => {
    const { signer } = mount(first, unread);
    await pressSign();
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId(button));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    await retryStands("2 things");
    expect(screen.getByTestId("wizard-transport-error")).toHaveTextContent(line);
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ kind: "post", state }]);
  });
});

// A row is written for what is left to sign, as the server says at Close: the
// row of this press may have come and gone in another tab meanwhile.
describe("Close where nothing is left to sign", () => {
  const citationsRefused = (id: string) => (id.startsWith("w-cite") ? refused(id) : done(id));
  /** Another tab closed this very press into its row. */
  const rowOfAnotherTab = async () =>
    addDidntSignRow(
      "acct-1",
      await postRestRow({
        state: { ...AT_THE_SEAL, attempt: { node: "post-1", writes: IDS, intent: "{}" } },
        landed: { tags: [true], references: [false, false] },
        expectation: { kind: "expectation", writes: [], netting: [] },
        pressedAt: 5,
        unheard: false,
      }),
    );
  const noRow = () => waitFor(async () => expect(await listDidntSignRows("acct-1")).toEqual([]));
  /** The server answers for no write until `answerReads`. */
  let answerReads = () => {};
  const holdTheReads = () => {
    unanswered = new Promise((resolve) => (answerReads = resolve));
  };
  afterEach(() => answerReads());
  const cards = async () => (await readExpiredCards("acct-1")).map(({ kind, name }) => ({ kind, name }));
  const settled = async () => {
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    await act(async () => {});
  };
  const TWO_CARDS = [
    { kind: "citation", name: "The long way home" },
    { kind: "citation", name: "Tide tables" },
  ];
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

  it("leaves no row after another tab's row was signed and left, and the page is the one Close leads to", async () => {
    const { signer, drafts } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    await removeDidntSignRow("acct-1", await rowOfAnotherTab());
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "LANDED", "w-cite-2": "RELAYING" };
    fireEvent.click(screen.getByTestId("wizard-close"));
    await settled();
    await noRow();
    // The sweep's own end: it answered for no card, so none is written later.
    expect(await sweeps.at(-1)).toEqual([]);
    expect(await cards()).toEqual([]);
    expect(drafts.held()).toBeNull();
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
  });

  it("leaves no row and no second card after another tab's row expired into its cards", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    await rowOfAnotherTab();
    keepExpiredCards(
      "acct-1",
      await sweepDidntSignRows("acct-1", async (id) => (id.startsWith("w-cite") ? "expired" : "taken"), 1),
    );
    await waitFor(async () => expect((await cards()).sort(byName)).toEqual(TWO_CARDS));
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "EXPIRED", "w-cite-2": "EXPIRED" };
    fireEvent.click(screen.getByTestId("wizard-close"));
    await settled();
    await noRow();
    // Raised again, each under its own write: the same two, arrived anew.
    await waitFor(async () => expect((await readExpiredCards("acct-1")).every(({ at }) => at > 1)).toBe(true));
    expect((await cards()).sort(byName)).toEqual(TWO_CARDS);
  });

  it("says what expired where no row ever did: one card each, and no row", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "EXPIRED", "w-cite-2": "EXPIRED" };
    fireEvent.click(screen.getByTestId("wizard-close"));
    await settled();
    await noRow();
    await waitFor(async () => expect((await cards()).sort(byName)).toEqual(TWO_CARDS));
  });

  it("keeps the row where one act is left, and where the server does not answer for one", async () => {
    mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "LANDED" };
    fireEvent.click(screen.getByTestId("wizard-close"));
    await settled();
    await waitFor(() => expect(sweeps).toHaveLength(1));
    expect(await sweeps[0]).toEqual([]);
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  it("keeps the row where the account changes during the read: nothing another account is told is read as its fate", async () => {
    holdTheReads();
    const { store } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(sweeps).toHaveLength(1));
    act(() => store.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "acct-2" }));
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "EXPIRED", "w-cite-2": "EXPIRED" };
    answerReads();
    // Answered with no card, or ended by the refusal to ask as another account.
    expect(await sweeps[0]!.catch(() => [])).toEqual([]);
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    expect(await listDidntSignRows("acct-2")).toEqual([]);
    expect(await readExpiredCards("acct-1")).toEqual([]);
  });

  it("leaves at once with the row standing while the server does not answer, and the row goes once nothing is left", async () => {
    holdTheReads();
    const { drafts } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await settled();
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    expect(drafts.held()).toBeNull();
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "LANDED", "w-cite-2": "LANDED" };
    answerReads();
    await noRow();
    expect(await sweeps.at(-1)).toEqual([]);
    expect(await cards()).toEqual([]);
  });

  it("leaves the row where the reader goes a stage back at once", async () => {
    holdTheReads();
    const { drafts } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    fireEvent.click(screen.getByRole("button", { name: "Back a step" }));
    await settled();
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
    // The press is the row's alone: no draft, and the post's copy kept for its own expiry.
    expect(drafts.held()).toBeNull();
    expect((await seals().list()).map(({ node, writes }) => ({ node, writes }))).toEqual([
      { node: "post-1", writes: ["w-post"] },
    ]);
    answerReads();
  });

  it("needs no composer to end: with the page gone the row still turns into its cards", async () => {
    holdTheReads();
    const { view } = mount(citationsRefused);
    await pressSign();
    await screen.findByTestId("wizard-seal-bug");
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(async () => expect(await listDidntSignRows("acct-1")).toHaveLength(1));
    view.unmount();
    states = { "w-post": "LANDED", "w-tag": "LANDED", "w-cite-1": "EXPIRED", "w-cite-2": "EXPIRED" };
    answerReads();
    await noRow();
    await waitFor(async () => expect((await cards()).sort(byName)).toEqual(TWO_CARDS));
  });
});

// DidntSign.md:61: the server does not know what became of an approval, which is
// no refusal for the row to keep.
it("an approval whose outcome is unknown leaves a row that says no word came back, and keeps no refusal", async () => {
  mount((id) =>
    id.startsWith("w-cite")
      ? { kind: "refused", id, errors: [{ code: "APPROVAL_OUTCOME_UNKNOWN", message: "", field: null }] }
      : done(id),
  );
  await pressSign();
  // NetworkError.md:13: the same line as for an approval nobody answered.
  expect(await screen.findByTestId("wizard-transport-error")).toHaveTextContent(NO_WORD_BACK);
  fireEvent.click(screen.getByTestId("wizard-close"));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
  const [row] = await listDidntSignRows("acct-1");
  expect(row).toMatchObject({ kind: "post", state: "noWordBack" });
  expect(readPostRest(row!)?.refusals).toEqual([]);
});

// DidntSign.md:47: the seal opened from the row shows what was refused, so the
// row keeps it for as long as the act is not out, as the reopened seal does.
describe("what Close keeps of a refusal", () => {
  const closeAndRead = async () => {
    fireEvent.click(screen.getByTestId("wizard-close"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    const [row] = await listDidntSignRows("acct-1");
    return readPostRest(row!)?.refusals;
  };

  it("stands through a press that read nothing", async () => {
    const { signer } = mount(citations(refused), lost);
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    await answeredAgain(signer);
    await retryStands("2 things");
    expect(await closeAndRead()).toEqual([
      { kind: "bug", place: 2 },
      { kind: "bug", place: 3 },
    ]);
  });

  it("goes with its own act out", async () => {
    mount(citations(refused), (id) => (id === "w-cite-2" ? answered("INTERNAL")(id) : done(id)));
    await pressSign();
    fireEvent.click(await screen.findByTestId("wizard-try-again"));
    await waitFor(() => expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("1 thing, signed"));
    expect(await closeAndRead()).toEqual([{ kind: "bug", place: 3 }]);
  });

  it("is none where a read was refused beside a post that did not answer: that notice names no act", async () => {
    const { signer } = mount(citations(answered("INTERNAL")), (id) =>
      id === "w-cite-1" ? answered("RATE_LIMITED")(id) : lost(id),
    );
    await pressSign();
    await waitFor(() => expect(slotOf("wizard-seal-post")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId("wizard-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("wizard-limited")).toBeInTheDocument();
    expect(await closeAndRead()).toEqual([]);
  });
});
