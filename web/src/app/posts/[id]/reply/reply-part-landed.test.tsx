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
startMswServer(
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

const expired = (id: string): WriteResult => ({
  kind: "refused",
  id,
  errors: [{ code: "STAGED_WRITE_EXPIRED", message: "gone", field: null }],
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

beforeEach(async () => {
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

  it("a press under the reading whose batch is over prepares nothing; only a new press on the plain seal does", async () => {
    const { signer, onSigned } = await toSeal((id) => (id === "w-tag" ? refused(id) : done(id)), expired);
    await screen.findByTestId("reply-seal-bug");
    fireEvent.click(screen.getByTestId("reply-try-again"));
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment"));
    expect(screen.queryByText("Landed")).toBeNull();
    expect(prepares).toBe(1);
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(onSigned).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("reply-sign"));
    await waitFor(() => expect(prepares).toBe(2));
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
