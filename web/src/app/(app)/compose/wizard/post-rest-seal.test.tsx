// The seal a new post's row on Didn't sign opens (DidntSign.md:43, :17): the
// post is out, and the rest of its press is signed from here.

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { composeDraftStore } from "@/lib/compose/draft-store";
import { postRestRow } from "@/lib/compose/post-rest";
import { intentOf } from "@/lib/compose/same-signing";
import { emptyWizard, postRequestOf, type WizardState } from "@/lib/compose/wizard";
import { addDidntSignRow, listDidntSignRows, resetDidntSignForTests } from "@/lib/didnt-sign/rows";
import { newReferenceDraft } from "@/lib/references/draft";
import { tokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { newTagDraft } from "@/lib/topics/draft";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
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
startMswServer(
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

async function keepRow(): Promise<string> {
  return addDidntSignRow(
    "acct-1",
    await postRestRow({
      state: POST,
      landed: { tags: [false], references: [false] },
      expectation: { kind: "expectation", writes: [], netting: [] },
      pressedAt: Date.now(),
      unheard: false,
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

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  resetDidntSignForTests(() => globalThis.indexedDB);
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

  it("opens where no read answers, on what the row knew", async () => {
    states = {};
    open(await keepRow());
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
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
