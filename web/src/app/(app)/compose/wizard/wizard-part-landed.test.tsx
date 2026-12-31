// A press on a new post's seal that lands in part, driven through the wizard:
// the post is taken, and a tag or a citation staged with it is not
// (NetworkError.md:81-83; SealFaultBug.md:61-73).

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { createSealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { newReferenceDraft } from "@/lib/references/draft";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult } from "@/lib/signing/write-signer";
import { newTagDraft } from "@/lib/topics/draft";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeWizard } from "./wizard-view";

const push = vi.fn();
let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => searchParams,
}));

let prepares = 0;
startMswServer(
  // The minting record first, then the tags, then the citations.
  gqlLink.mutation("PreparePost", () => {
    prepares += 1;
    return HttpResponse.json({
      data: {
        preparePost: {
          __typename: "PrepareContentPayload",
          node: "post-1",
          writes: ["w-post", "w-tag", "w-cite-1", "w-cite-2"].map((id) => ({
            __typename: "PreparedWrite",
            id,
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
  errors: [{ code: "BAD_INPUT", message: "no", field: null }],
});
const lost = (id: string): WriteResult => ({ kind: "failed", id, cause: new TypeError("Failed to fetch") });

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

function mount(first: (id: string) => WriteResult, again: (id: string) => WriteResult = done) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  const drafts = heldDrafts(AT_THE_SEAL);
  const signer = fakeWriteSigner({
    signStaged: vi.fn(async (write) => first(write.id)),
    signAgain: vi.fn(async (ids: readonly string[]) => ids.map(again)),
  });
  renderWithProviders(
    <ComposeWizard
      store={fakeIdentityStore({ keyOnDevice: true })}
      drafts={drafts}
      seals={createSealedDraftStore({ activeAccountId: () => "acct-1" })}
    />,
    { store, writeSigner: signer },
  );
  return { signer, drafts };
}

const slotOf = (testId: string) => screen.getByTestId(testId).lastElementChild!;
const pressSign = async () => fireEvent.click(await screen.findByTestId("wizard-sign"));

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  searchParams = new URLSearchParams("resume=1");
  prepares = 0;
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

  it("NetworkError.md:81 with no answer for the rest the commit reads Sign 2 things and asks the same signing", async () => {
    const { signer } = mount(citationsLost, citationsLost);
    await pressSign();
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
    expect(screen.queryByTestId("wizard-transport-error")).toBeNull();
    await pressSign();
    await waitFor(() => expect(signer.signAgain).toHaveBeenCalledTimes(1));
    // Not through again: the seal stands as it stood.
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
    expect(signer.sign).toHaveBeenCalledTimes(1);
    expect(prepares).toBe(1);
  });

  it("a part landing at the second press is counted off the rest", async () => {
    mount(citationsLost, (id) => (id === "w-cite-2" ? lost(id) : done(id)));
    await pressSign();
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
    await pressSign();
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 1 thing"));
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
    await waitFor(() => expect(screen.getByTestId("wizard-sign")).toHaveTextContent("Sign 2 things"));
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

describe("a tag taken without its post", () => {
  it("SealFaultBug.md:73 every row, the total and the ways out read as before the press", async () => {
    mount((id) => (id === "w-tag" ? done(id) : refused(id)));
    await pressSign();
    expect(await screen.findByTestId("wizard-seal-bug")).toBeInTheDocument();
    expect(screen.queryByText("Landed")).toBeNull();
    expect(slotOf("wizard-seal-tags")).toHaveTextContent("1 tag");
    expect(screen.getByTestId("wizard-seal-acts-total")).toHaveTextContent("4 things, signed together");
    expect(screen.getByTestId("wizard-discard")).toHaveTextContent("Discard the post");
    expect(screen.queryByTestId("wizard-close")).toBeNull();
    expect(screen.getByRole("button", { name: "Leave — your draft is kept" })).toBeInTheDocument();
    await act(async () => {});
  });
});
