// A press on a reply's seal that lands in part, driven through the wizard: the
// reply is taken, and a tag staged with it is not (ReplySeal.md:53-57).

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listDidntSignRows, resetDidntSignForTests } from "@/lib/didnt-sign/rows";
import type { ReplyTarget } from "@/lib/compose/reply-wizard";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { byNode } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { StagedActs } from "@/test/staged-acts";
import { ReplyWizard } from "./reply-wizard-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const TARGET: ReplyTarget = {
  id: "p1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada Okonkwo",
  avatarUrl: null,
  snippet: "The light does something at the third headland.",
};

let prepares = 0;
/** The states the server answers a write's own read with, `GONE` for one it knows no more; a write not named here gets no answer. */
let states: Record<string, string> = {};
const stagedWrite = gqlLink.query("StagedWrite", ({ variables }) =>
  states[String(variables.id)] === undefined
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
      }),
);
const server = startMswServer(
  stagedWrite,
  gqlLink.mutation("PrepareComment", () => {
    prepares += 1;
    return HttpResponse.json({
      data: {
        prepareComment: {
          __typename: "PrepareContentPayload",
          node: "comment-9",
          writes: ["w-reply", "w-tag"].map((id) => ({
            __typename: "PreparedWrite",
            id,
            family: "REVIEW",
            canonicalProposal: "AA==",
            gcAfterEpochs: 3,
          })),
          userErrors: [],
        },
      },
    });
  }),
);

const done = (id: string): WriteResult => ({ kind: "done", id, state: "RELAYING" });
const refused = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "BAD_INPUT", message: "no", field: ["tags", "0", "name"] }],
});

const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });

const expired = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }],
});

const limited = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "RATE_LIMITED", message: "slow down", field: null }],
});

/** The server knows the write no more: its read answers null. */
const gone = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "NOT_FOUND", message: "the staged write is gone", field: null }],
});

async function toSeal(first: (id: string) => WriteResult, again: (id: string) => WriteResult = done) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const onLeave = vi.fn();
  const onSigned = vi.fn();
  const signer = fakeWriteSigner({
    signStaged: vi.fn(async (write) => first(write.id)),
    signAgain: vi.fn(async (ids: readonly string[]) => ids.map(again)),
  });
  renderWithProviders(
    <ReplyWizard
      target={TARGET}
      store={fakeIdentityStore({ keyOnDevice: true })}
      onLeave={onLeave}
      onSigned={onSigned}
    />,
    { store, writeSigner: signer },
  );
  fireEvent.change(screen.getByTestId("reply-words"), { target: { value: "Still here." } });
  fireEvent.click(screen.getByTestId("reply-next"));
  await screen.findByTestId("reply-seal");
  fireEvent.click(screen.getByTestId("reply-open-tags"));
  fireEvent.change(screen.getByRole("searchbox", { name: "Name a tag" }), { target: { value: "saltmaps" } });
  fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", "saltmaps")));
  fireEvent.click(screen.getByTestId(byNode("tagPicker.done")));
  await screen.findByTestId("reply-seal-tags");
  fireEvent.click(screen.getByTestId("reply-sign"));
  return { signer, onLeave, onSigned };
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;
/** The seal under a line with Retry in the commit's place, the tag still to be signed. */
const retryStands = () =>
  waitFor(() => {
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
    expect(screen.queryByTestId("reply-sign")).toBeNull();
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent("1 thing, signed");
  });

beforeEach(async () => {
  states = {};
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
  prepares = 0;
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

describe("a reply's press that lands in part", () => {
  it("ReplySeal.md:53-55 the reply reads Landed, the X is named Close, and Try again asks the same signing", async () => {
    const { signer, onSigned } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)));
    const notice = await screen.findByTestId("reply-seal-bug");
    expect(notice).not.toHaveTextContent("Nothing was signed");
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(slotOf("reply-seal-tags")).toHaveTextContent("1 tag");
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent("1 thing, signed");
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Leave — the reply is discarded" })).toBeNull();

    fireEvent.click(screen.getByTestId("reply-try-again"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w-reply", "w-tag"], expect.anything());
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("ReplySeal.md:57 Close leaves the rest as one row and the thread stands with the reply", async () => {
    const { signer, onSigned, onLeave } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)));
    await screen.findByTestId("reply-seal-bug");
    fireEvent.click(screen.getByTestId("reply-close"));
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    // The reply's own surface is the one dialog: none asks over it.
    expect(screen.getAllByRole("dialog")).toEqual([screen.getByTestId("reply-wizard")]);
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "comment",
      name: "Still here.",
      mark: { kind: "comment" },
      state: "failed",
      retry: { kind: "staged", writeIds: ["w-reply", "w-tag"] },
    });
    // A reply's row opens nothing (DidntSign.md:49), so nothing is kept to open.
    expect(rows[0]!.retry).not.toHaveProperty("payload");
    expect(signer.signAgain).not.toHaveBeenCalled();
  });

  it("the seal stays where the row cannot be written: a reply has no draft to fall back on", async () => {
    const { onSigned, onLeave } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)));
    await screen.findByTestId("reply-seal-bug");
    const open = vi.spyOn(globalThis.indexedDB, "open").mockImplementation(() => {
      throw new Error("no store");
    });
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(open).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onSigned).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    open.mockRestore();
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
  });

  it("a press under the reading whose batch is over prepares nothing and says so; only a new press does", async () => {
    const { signer, onSigned } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)), expired);
    await screen.findByTestId("reply-seal-bug");
    fireEvent.click(screen.getByTestId("reply-try-again"));
    // NetworkError.md:89: the seal says so.
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByText("Landed")).toBeNull();
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(prepares).toBe(2));
  });

  it.each([
    ["is over where the server reads every write as expired", "EXPIRED", 2],
    ["is not over where the server knows its tag no more", "GONE", 1],
  ])("a batch the device refuses %s", async (_name, tag, preparedAtLast) => {
    const { signer } = await toSeal((id) => (id === "w-tag" ? lost(id) : done(id)), (id) => ({ kind: "rejectedByDevice", id, reason: "changed" }));
    await retryStands();
    states = { "w-reply": "EXPIRED", "w-tag": tag };
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    await waitFor(() => expect(screen.queryAllByText("Landed")).toHaveLength(tag === "GONE" ? 1 : 0));
    expect(prepares).toBe(1);
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(tag === "GONE" ? signer.signAgain : signer.sign).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("reply-seal")).toBeInTheDocument();
    expect(prepares).toBe(preparedAtLast);
  });

  // NetworkError.md:37-43, :47, :81.
  it.each([
    ["INTERNAL", "That didn't go through. Try again."],
    ["EMAIL_NOT_VERIFIED", "Verify your email first — the link is in your inbox."],
  ] as const)("an answered %s reads its line with Retry, which signs the rest and prepares nothing", async (code, line) => {
    const { signer, onSigned } = await toSeal((id) =>
      id === "w-tag" ? { kind: "refused", id, errors: [{ code, message: "no", field: null }] } : done(id),
    );
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent(line);
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent("1 thing, signed");
    expect(screen.getByTestId("reply-close")).toHaveTextContent("Close");
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w-reply", "w-tag"], expect.anything());
    expect(prepares).toBe(1);
  });

  it("NetworkError.md:89 a rest found expired reads its line, and Retry asks again and prepares nothing", async () => {
    const { signer, onSigned } = await toSeal(
      (id) => (id === "w-tag" ? lost(id) : done(id)),
      (id) => (id === "w-tag" ? expired(id) : done(id)),
    );
    await retryStands();
    fireEvent.click(screen.getByTestId("reply-retry"));
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again.");
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
  });

  it.each([
    ["refused to this device", "FORBIDDEN", "reply-transport-error", "reply-retry"],
    ["known no more", "NOT_FOUND", "reply-seal-bug", "reply-try-again"],
  ] as const)("a batch %s is not found expired: the signing stays, and no press prepares a second reply", async (_name, code, says, button) => {
    const { signer, onSigned } = await toSeal(
      (id) => (id === "w-tag" ? lost(id) : done(id)),
      (id) => ({ kind: "refused", id, errors: [{ code, message: "no", field: null }] }),
    );
    await retryStands();
    fireEvent.click(screen.getByTestId("reply-retry"));
    expect(await screen.findByTestId(says)).toBeInTheDocument();
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId(button));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId(says)).toBeInTheDocument();
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
  });

  // ReplySeal.md:53; SealFaultBug.md:61: the reply was out, so the notice does
  // not say that nothing was signed, whatever became of the reply since.
  it.each([
    ["then expired, its tag known no more", expired],
    ["then expired, its tag with no answer", expired],
    ["then known no more, its tag with no answer", gone],
  ] as const)("a reply that was out, %s: nothing says that nothing was signed", async (name, reply) => {
    const { signer } = await toSeal(
      (id) => (id === "w-tag" ? refused(id) : done(id)),
      (id) => (id === "w-reply" ? reply(id) : name.endsWith("no answer") ? lost(id) : gone(id)),
    );
    fireEvent.click(await screen.findByTestId("reply-try-again"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    // The press's own answer stands: its foot is back, whichever it is.
    await waitFor(() =>
      expect(screen.queryByTestId("reply-seal-bug") ?? screen.queryByTestId("reply-transport-error")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Nothing was signed/)).toBeNull();
    expect(prepares).toBe(1);
    if (reply === gone) {
      expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
      expect(screen.getByTestId("reply-close")).toBeInTheDocument();
      expect(screen.queryByTestId("reply-discard")).toBeNull();
    }
  });

  it.each([
    ["NetworkError.md:27 with no answer before the approval left", true, "That didn't send. Try again."],
    ["NetworkError.md:13 with no word back on the approval", undefined, "Can't reach the server — this may or may not have gone through."],
  ])("%s the line and Retry take the commit's place over Close, and Retry asks the same signing", async (_name, approvalNeverLeft, line) => {
    const { signer, onSigned } = await toSeal((id) =>
      id === "w-tag" ? ({ ...lost(id), ...(approvalNeverLeft && { approvalNeverLeft }) } as WriteResult) : done(id),
    );
    await retryStands();
    expect(screen.getByTestId("reply-transport-error")).toHaveTextContent(line);
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(screen.getByTestId("reply-close")).toHaveTextContent("Close");
    expect(screen.queryByTestId("reply-back")).toBeNull();
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(signer.signAgain).toHaveBeenCalledWith(["w-reply", "w-tag"], expect.anything());
    expect(prepares).toBe(1);
  });

  // NetworkError.md:81: a reply read as expired is out no more, and the press
  // after it still prepares nothing.
  it("a reply last read as expired never reads Landed again, until the server answers it as taken", async () => {
    const answers = [
      (id: string) => (id === "w-reply" ? expired(id) : lost(id)),
      (id: string): WriteResult => ({ kind: "refused", id, errors: [{ code: "FORBIDDEN", message: "no", field: null }] }),
      lost,
      (id: string) => (id === "w-tag" ? refused(id) : done(id)),
    ];
    let asked = 0;
    const { signer } = await toSeal(
      (id) => (id === "w-tag" ? refused(id) : done(id)),
      (id) => answers[Math.floor(asked++ / 2)]!(id),
    );
    await waitFor(() => expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId("reply-try-again"));
    for (const line of ["That didn't send. Try again.", "That didn't go through. Try again.", "That didn't send. Try again."]) {
      await waitFor(() => expect(screen.getByTestId("reply-transport-error")).toHaveTextContent(line));
      expect(screen.queryByText("Landed")).toBeNull();
      expect(prepares).toBe(1);
      fireEvent.click(screen.getByTestId("reply-retry"));
    }
    expect(await screen.findByTestId("reply-seal-bug")).toBeInTheDocument();
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    expect(signer.signAgain).toHaveBeenCalledTimes(4);
    expect(prepares).toBe(1);
  });

  it.each([
    ["the reply out", (id: string) => (id === "w-tag" ? limited(id) : done(id)), "Sign 1 thing"],
    ["nothing out", (id: string) => limited(id), "Sign comment"],
  ])("NetworkError.md:91 an approval stopped by the attempt limit, %s: its line stands above the commit, with no Retry", async (_name, first, commit) => {
    const { signer, onSigned } = await toSeal(first);
    expect(await screen.findByTestId("reply-limited")).toHaveTextContent("Limit reached for now. Try again in a little while.");
    expect(screen.getByTestId("reply-sign")).toHaveTextContent(commit);
    expect(screen.queryByTestId("reply-retry")).toBeNull();
    expect(screen.queryByTestId("reply-seal-bug")).toBeNull();
    fireEvent.click(screen.getByTestId("reply-sign"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(signer.signAgain).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  // NetworkError.md:7, :81, at comment scale: closing as a success would leave
  // the tag unsigned with nothing that says so.
  it("a rest the device refuses keeps the seal, and Close leaves it as the one row", async () => {
    states = { "w-reply": "RELAYING", "w-tag": "AWAITING_APPROVAL" };
    const { signer, onSigned } = await toSeal(lost, (id) => ({ kind: "rejectedByDevice", id, reason: "changed" }));
    fireEvent.click(await screen.findByTestId("reply-retry"));
    await waitFor(() => expect(screen.getByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again."));
    expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(2));
    await screen.findByTestId("reply-transport-error");
    expect(onSigned).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    const rows = await listDidntSignRows("acct-1");
    expect(rows).toMatchObject([{ kind: "comment", retry: { kind: "staged", writeIds: ["w-reply", "w-tag"] } }]);
    const { retry } = rows[0]!;
    expect(retry.kind === "staged" ? retry.expectation : null).toEqual(vi.mocked(signer.sign).mock.calls[0]![1]);
  });

  it("a press while Close writes is refused, and nothing is signed after it", async () => {
    const { signer, onSigned } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)));
    await screen.findByTestId("reply-seal-bug");
    fireEvent.click(screen.getByTestId("reply-close"));
    fireEvent.click(screen.getByTestId("reply-try-again"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledTimes(1));
    // The surface stands still, as where the thread did not take over.
    fireEvent.click(screen.getByTestId("reply-try-again"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signer.signAgain).not.toHaveBeenCalled();
    expect(prepares).toBe(1);
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(await listDidntSignRows("acct-1")).toHaveLength(1);
  });

  it("a tag taken without its reply keeps every row, the total and the discard as before", async () => {
    await toSeal((id) => (id === "w-tag" ? done(id) : refused(id)));
    expect(await screen.findByTestId("reply-seal-bug")).toHaveTextContent("Nothing was signed");
    expect(screen.queryByText("Landed")).toBeNull();
    expect(screen.getByTestId("reply-seal-acts-total")).toHaveTextContent("2 things, signed together");
    expect(screen.getByTestId("reply-discard")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave — the reply is discarded" })).toBeInTheDocument();
  });
});

// NetworkError.md:89 at comment scale. A reply's signing lives in one mount, so
// no other tab stands beside it and no lock is asked for.
describe("a reply's tag that expired under the open seal", () => {
  let acts: StagedActs;
  beforeEach(() => {
    acts = new StagedActs();
    acts.stage("w-reply", "post");
    acts.stage("w-tag", "tag-saltmaps");
    acts.lost = new Set(["tag-saltmaps"]);
    server.use(...acts.handlers());
  });
  const NEW = ["w-reply", "tag-saltmaps-afresh-1"];
  const toExpired = async () => {
    const mounted = await toSeal(acts.sign, acts.sign);
    await retryStands();
    acts.set("EXPIRED", "w-tag");
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(screen.getByTestId("reply-transport-error")).toHaveTextContent("That didn't go through. Try again."));
    expect(acts.prepared).toEqual([]);
    return { ...mounted, asked: () => vi.mocked(mounted.signer.signAgain!).mock.calls.map(([ids]) => ids) };
  };

  it("is signed afresh by Retry, once, and the thread stands with the reply", async () => {
    const { asked, onSigned } = await toExpired();
    acts.lost = new Set();
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(acts.prepared).toEqual(["tag-saltmaps"]);
    expect(asked()).toEqual([["w-reply", "w-tag"], NEW]);
    expect(prepares).toBe(1);
  });

  it("not taken, it stays counted, the next Retry asks the new write, and Close writes one row with it", async () => {
    const { asked, onSigned } = await toExpired();
    for (const press of [2, 3]) {
      fireEvent.click(screen.getByTestId("reply-retry"));
      await waitFor(() => expect(asked()).toHaveLength(press));
      await retryStands();
      expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/);
    }
    expect(asked().slice(1)).toEqual([NEW, NEW]);
    expect(acts.prepared).toEqual(["tag-saltmaps"]);
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(await listDidntSignRows("acct-1")).toMatchObject([{ kind: "comment", retry: { kind: "staged", writeIds: NEW } }]);
    expect(prepares).toBe(1);
  });

  it("is not prepared where the server knows it no more", async () => {
    const { asked } = await toExpired();
    acts.gone.add("w-tag");
    fireEvent.click(screen.getByTestId("reply-retry"));
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(acts.prepared).toEqual([]);
    expect(prepares).toBe(1);
  });
});

// The row's Retry holds the batch to what the press ordered (`signAgain`): held
// to anything else the signer refuses every write and forgets its material.
describe("the expectation a reply's row is written with", () => {
  const pickLicense = (tier: 0 | 1) => {
    fireEvent.click(screen.getByTestId("reply-open-license"));
    fireEvent.click(screen.getByTestId(`reply-license-attribution-${tier}`));
    fireEvent.click(screen.getByTestId("reply-license-done"));
  };

  it("is the press's own after a changed fact, a press with no answer, and the fact changed back", async () => {
    const { signer, onSigned } = await toSeal((id) => (id === "w-tag" ? lost(id) : done(id)));
    await retryStands();
    pickLicense(1);
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment"));
    fireEvent.click(screen.getByTestId("reply-sign"));
    // No write's state could be read: nothing is decided and nothing is signed.
    expect(await screen.findByTestId("reply-transport-error")).toBeInTheDocument();
    expect(signer.signAgain).not.toHaveBeenCalled();
    pickLicense(0);
    await waitFor(() => expect(slotOf("reply-seal-comment")).toHaveTextContent(/^Landed$/));
    fireEvent.click(screen.getByTestId("reply-close"));
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));

    const [row] = await listDidntSignRows("acct-1");
    const pressed = vi.mocked(signer.sign).mock.calls[0]![1];
    expect(row!.retry).toMatchObject({ kind: "staged", writeIds: ["w-reply", "w-tag"] });
    expect(row!.retry.kind === "staged" ? row!.retry.expectation : null).toEqual(pressed);
    expect(prepares).toBe(1);
  });
});

// DidntSign.md:61 is an approval's that got no word back. A press whose batch
// could not be read whole sends none.
it("a reply's row says nothing of a lost approval where a press after a definite refusal only failed to read", async () => {
  const { signer, onSigned } = await toSeal(
    (id) => (id === "w-tag" ? refused(id) : done(id)),
    (id) => (id === "w-tag" ? { ...lost(id), approvalNeverLeft: true } : lost(id)) as WriteResult,
  );
  fireEvent.click(await screen.findByTestId("reply-try-again"));
  await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
  await retryStands();
  fireEvent.click(screen.getByTestId("reply-close"));
  await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
  expect(await listDidntSignRows("acct-1")).toMatchObject([{ kind: "comment", state: "failed" }]);
});
