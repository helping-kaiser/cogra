// A DISCARD BELONGS TO THE ACCOUNT THAT PRESSED IT (SignOutConfirm.md:39-43):
// the wizard's discard dialogs close when another tab changes the account, and
// no press made for one account's draft clears the next one's.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposeDraftStore } from "@/lib/compose/draft-store";
import { createSealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, type WizardState } from "@/lib/compose/wizard";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byAnyTestId } from "@/test/data-node";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeWizard } from "./wizard-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const A = "acct-a";
const B = "acct-b";

const server = startMswServer();
const settle = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const draftOf = (title: string): WizardState => ({ ...emptyWizard(), mode: "words", words: "Three weekends.", title });

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  push.mockClear();
  // Every stage rides a history entry, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});

/** The wizard as A opens it, over a store that holds one draft per account and resolves the active one per call. */
function openWizard({ own, signer = {} }: { own: WizardState | null; signer?: Partial<WriteSigner> }) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const theirs = draftOf("B's draft");
  const held = new Map<string | null, WizardState>([[B, theirs]]);
  if (own !== null) held.set(A, own);
  const drafts: ComposeDraftStore = {
    save: async (state) => void held.set(store.activeAccountId(), state),
    load: async () => held.get(store.activeAccountId()) ?? null,
    clear: async () => void held.delete(store.activeAccountId()),
    abandonPendingSaves: () => {},
  };
  const seals = createSealedDraftStore({ activeAccountId: () => store.activeAccountId() });
  renderWithProviders(
    <ComposeWizard store={fakeIdentityStore({ keyOnDevice: true })} drafts={drafts} seals={seals} />,
    { store, writeSigner: fakeWriteSigner(signer) },
  );
  return { held, theirs, seals };
}

const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const next = () => fireEvent.click(screen.getByTestId(byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next")));

async function writeWords() {
  fireEvent.click(await screen.findByTestId("wizard-to-words"));
  fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Three weekends." } });
}

async function toSeal() {
  await writeWords();
  next();
  await screen.findByTestId("composeDetails.title.input");
  next();
  await screen.findByTestId("wizard-sign");
}

type Case = { name: string; dialog: string; commit: string; open: () => Promise<ReturnType<typeof openWizard>> };

const CASES: readonly Case[] = [
  {
    name: "Discard your draft?",
    dialog: "wizard-draft-discard-ask",
    commit: "wizard-draft-discard-it",
    open: async () => {
      const wizard = openWizard({ own: draftOf("A's draft") });
      fireEvent.click(await screen.findByTestId("wizard-draft-shield"));
      return wizard;
    },
  },
  {
    name: "Discard this post?",
    dialog: "wizard-discard-confirm",
    commit: "wizard-discard-it",
    open: async () => {
      server.use(
        gqlLink.mutation("PreparePost", () =>
          HttpResponse.json({
            data: {
              preparePost: {
                __typename: "PrepareContentPayload",
                node: null,
                writes: null,
                userErrors: [{ __typename: "UserError", message: "no", code: "BAD_INPUT", field: ["content"] }],
              },
            },
          }),
        ),
      );
      const wizard = openWizard({ own: null });
      await toSeal();
      click("wizard-sign");
      fireEvent.click(await screen.findByTestId("wizard-discard"));
      // The coalescing save has run, so what a store holds below is the press's doing.
      await settle(250);
      return wizard;
    },
  },
  {
    name: "Discard the words?",
    dialog: "wizard-body-discard",
    commit: "wizard-body-discard-it",
    open: async () => {
      const wizard = openWizard({ own: null });
      await writeWords();
      click("wizard-to-media");
      await settle(250);
      return wizard;
    },
  },
];

describe.each(CASES)("$name", ({ dialog, commit, open }) => {
  it("SignOutConfirm.md:39 closes when another tab changes the account, and clears nobody's draft", async () => {
    const { held, theirs } = await open();
    const ours = held.get(A);
    expect(ours).toBeDefined();
    expect(screen.getByTestId(dialog)).toBeInTheDocument();
    switchInAnotherTab(B);
    await waitFor(() => expect(screen.queryByTestId(dialog)).toBeNull());
    await settle();
    expect(held.get(A)).toBe(ours);
    expect(held.get(B)).toBe(theirs);
    expect(push).not.toHaveBeenCalled();
  });

  it("a press made before this tab hears of the change discards nothing", async () => {
    const { held, theirs } = await open();
    const ours = held.get(A);
    const hear = writeFromAnotherTab(B);
    click(commit);
    await settle(250);
    expect(held.get(A)).toBe(ours);
    expect(held.get(B)).toBe(theirs);
    expect(push).not.toHaveBeenCalled();
    hear();
    await waitFor(() => expect(screen.queryByTestId(dialog)).toBeNull());
    expect(held.get(B)).toBe(theirs);
  });
});

describe("the body's own ask", () => {
  it("a press made before this tab hears of the change leaves the words where they were", async () => {
    openWizard({ own: null });
    await writeWords();
    click("wizard-to-media");
    const hear = writeFromAnotherTab(B);
    click("wizard-body-discard-it");
    hear();
    await waitFor(() => expect(screen.queryByTestId("wizard-body-discard")).toBeNull());
    expect(screen.getByTestId("wizard-words")).toHaveValue("Three weekends.");
  });
});

describe("the offered draft's own Discard", () => {
  it.each([
    ["heard of", () => switchInAnotherTab(B)],
    ["not heard of yet", () => void writeFromAnotherTab(B)],
  ])("clears no other account's draft after a change %s", async (_, change) => {
    const { held, theirs } = openWizard({ own: draftOf("A's draft") });
    await screen.findByTestId("wizard-draft-card");
    change();
    click("wizard-draft-discard");
    await settle();
    expect(held.get(B)).toBe(theirs);
    expect(held.get(A)).toBeDefined();
  });
});

describe("a post that landed after another account signed in", () => {
  it.each([
    ["landed", "LANDED"],
    ["still relaying, whose draft is sealed away until it lands", "RELAYING"],
  ] as const)("leaves the next account's draft standing: %s", async (_, state) => {
    server.use(
      gqlLink.mutation("PreparePost", () =>
        HttpResponse.json({
          data: {
            preparePost: {
              __typename: "PrepareContentPayload",
              node: "post-1",
              writes: [
                { __typename: "PreparedWrite", id: "w1", family: "PUBLISH", canonicalProposal: "AA==", gcAfterEpochs: 3 },
              ],
              userErrors: [],
            },
          },
        }),
      ),
    );
    let landed: () => void = () => {};
    const sign = vi.fn(
      () =>
        new Promise<WriteResult[]>((resolve) => {
          landed = () => resolve([{ kind: "done", id: "w1", state }]);
        }),
    );
    const { held, theirs, seals } = openWizard({ own: null, signer: { sign } });
    const sealed = vi.spyOn(seals, "seal");
    await toSeal();
    click("wizard-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    switchInAnotherTab(B);
    await act(async () => landed());
    await settle(80);
    expect(push).not.toHaveBeenCalled();
    // A seal drops the working draft of whoever is signed in at the call.
    expect(sealed).not.toHaveBeenCalled();
    expect(held.get(B)).toBe(theirs);
    // The post opens once its own account is back (SignOutConfirm.md:41).
    switchInAnotherTab(A);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/posts/post-1?published=1"));
  });
});
