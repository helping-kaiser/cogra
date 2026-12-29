// THE WIZARD'S SUBMIT AND ITS DRAFT BELONG TO THE ACCOUNT THAT PRESSED
// (SignOutConfirm.md:41, :79). Another tab changes the browser's account while
// the wizard still has something out: nothing is prepared, signed, kept or
// opened as the account that came after. The draft stores are the real ones,
// over the active account as the running page has them.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserError } from "@/lib/api/outcome";
import { createComposeDraftStore, type ComposeDraftStore } from "@/lib/compose/draft-store";
import { intentOf } from "@/lib/compose/same-signing";
import { createSealedDraftStore, type SealedDraftStore } from "@/lib/compose/sealed-draft";
import { emptyWizard, postRequestOf, type WizardState } from "@/lib/compose/wizard";
import { expiredCardsOf } from "@/lib/didnt-sign/expired-cards";
import { newReferenceDraft } from "@/lib/references/draft";
import { untypedTargetView } from "@/lib/references/normalize";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { testGraphId } from "@/test/graph-ids";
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
const THEIRS = "B's draft";
const POST = "/posts/post-1?published=1";

const accountOf = (request: Request) =>
  (request.headers.get("authorization") ?? "").replace(/^Bearer ?/, "").replace(/^(access|fresh)-/, "") || null;

const server = startMswServer(
  gqlLink.mutation("RefreshSession", ({ variables }) => {
    const id = String((variables.input as { refreshToken: string }).refreshToken).replace(/^refresh-/, "");
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `fresh-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id },
          },
          userErrors: [],
        },
      },
    });
  }),
);

const settle = (ms = 80) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Something the test lets through when it says so. */
function gate() {
  let open: () => void = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open: () => act(async () => open()) };
}

const slotOf = (account: string) => createComposeDraftStore({ activeAccountId: () => account });
const copiesOf = (account: string) => createSealedDraftStore({ activeAccountId: () => account });

const draftOf = (over: Partial<WizardState> = {}): WizardState => ({
  ...emptyWizard(),
  mode: "words",
  words: "Three weekends.",
  title: "A's post",
  step: "seal",
  ...over,
});

const CHANGES = [
  ["heard of", () => switchInAnotherTab(B)],
  ["not heard of yet", () => void writeFromAnotherTab(B)],
] as const;

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  push.mockClear();
  // Every stage rides a history entry, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
  await slotOf(B).save(draftOf({ title: THEIRS }));
});

type Opened = {
  own?: WizardState | null;
  signer?: Partial<WriteSigner>;
  identity?: ReturnType<typeof fakeIdentityStore>;
  drafts?: (real: ComposeDraftStore) => ComposeDraftStore;
  seals?: (real: SealedDraftStore) => SealedDraftStore;
};

/** The wizard as A opens it. */
async function openWizard({
  own = null,
  signer = {},
  identity = fakeIdentityStore({ keyOnDevice: true }),
  drafts = (real) => real,
  seals = (real) => real,
}: Opened = {}) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  if (own !== null) await slotOf(A).save(own);
  const activeAccountId = () => store.activeAccountId();
  renderWithProviders(
    <ComposeWizard
      store={identity}
      drafts={drafts(createComposeDraftStore({ activeAccountId }))}
      seals={seals(createSealedDraftStore({ activeAccountId }))}
    />,
    { store, writeSigner: fakeWriteSigner(signer) },
  );
}

/**
 * A's kept draft taken up, standing at its seal, the coalescing save run: what
 * a slot holds after a press is the press's own doing.
 */
async function atSeal(opened: Opened = {}) {
  await openWizard({ own: draftOf(), ...opened });
  fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
  await screen.findByTestId("wizard-seal-acts");
  await settle(250);
}

const press = (id: string) => fireEvent.click(screen.getByTestId(id));

/** Answers the prepare, and says as whom each one was asked. */
function prepares({ before = () => Promise.resolve(), refuse = () => false }: {
  before?: () => Promise<void>;
  refuse?: () => boolean;
} = {}) {
  const askedAs: (string | null)[] = [];
  server.use(
    gqlLink.mutation("PreparePost", async ({ request }) => {
      askedAs.push(accountOf(request));
      if (refuse()) {
        return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
      }
      await before();
      return HttpResponse.json({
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
      });
    }),
  );
  return askedAs;
}

/** Answers what became of each staged write, by the account asking. */
function fates(of: (as: string | null, id: string) => string | null | Promise<string | null>) {
  const askedAs: (string | null)[] = [];
  server.use(
    gqlLink.query("StagedWrite", async ({ request, variables }) => {
      askedAs.push(accountOf(request));
      const state = await of(accountOf(request), variables.id as string);
      return HttpResponse.json({
        data: {
          stagedWrite:
            state === null
              ? null
              : {
                  __typename: "StagedWrite",
                  id: variables.id,
                  state,
                  carried: false,
                  family: "PUBLISH",
                  canonicalProposal: "AA==",
                  verifiedAct: null,
                  record: null,
                },
        },
      });
    }),
  );
  return askedAs;
}

const done = (state: "RELAYING" | "LANDED"): WriteResult[] => [{ kind: "done", id: "w1", state }];
const refusedAs = (code: UserError["code"]): WriteResult[] => [
  { kind: "refused", id: "w1", errors: [{ message: "no", code, field: null }] },
];

const theirsStands = async () => expect((await slotOf(B).load())?.title).toBe(THEIRS);

// The request chain refuses the late answer to a read by itself
// (`answeredAsSender`); this holds the whole press to it.
describe("the account changes while the graph ids are out", () => {
  it.each(CHANGES)("nothing is prepared and nothing signed, a change %s", async (_, change) => {
    const out = gate();
    let asked = 0;
    server.use(
      gqlLink.query("ContentGraphIds", async ({ variables }) => {
        asked += 1;
        await out.passed;
        return HttpResponse.json({
          data: {
            nodes: (variables.ids as string[]).map((id) => ({ __typename: "Post", id, graphId: testGraphId(id) })),
          },
        });
      }),
    );
    const askedAs = prepares();
    const sign = vi.fn(async () => done("RELAYING"));
    await atSeal({
      own: draftOf({ references: [newReferenceDraft("p-cited", untypedTargetView("p-cited"))] }),
      signer: { sign },
    });
    press("wizard-sign");
    await waitFor(() => expect(asked).toBe(1));
    change();
    await out.open();
    await settle(250);
    expect(askedAs).toEqual([]);
    expect(sign).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // What the seal says already of a step that did not answer.
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    await theirsStands();
  });
});

describe("the account changes while the prepare is out", () => {
  it.each(CHANGES)("nothing is signed, and no draft of the next account is touched, a change %s", async (_, change) => {
    const out = gate();
    const askedAs = prepares({ before: () => out.passed });
    const sign = vi.fn(async () => done("RELAYING"));
    await atSeal({ signer: { sign } });
    press("wizard-sign");
    await waitFor(() => expect(askedAs).toEqual([A]));
    change();
    await out.open();
    await settle(250);
    expect(sign).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    await theirsStands();
    expect((await slotOf(A).load())?.title).toBe("A's post");
  });

  it("away and back is a change: nothing is signed, and Retry asks the same signing again", async () => {
    const out = gate();
    const askedAs = prepares({ before: () => out.passed });
    const sign = vi.fn(async () => done("RELAYING"));
    const signAgain = vi.fn(async () => done("RELAYING"));
    await atSeal({ signer: { sign, signAgain } });
    press("wizard-sign");
    await waitFor(() => expect(askedAs).toEqual([A]));
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    await out.open();
    await settle();
    expect(sign).not.toHaveBeenCalled();
    press("wizard-retry");
    await waitFor(() => expect(push).toHaveBeenCalledWith(POST));
    expect(signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
    expect(askedAs).toEqual([A]);
  });

  it("a refused token with the second account stored sends nothing again as it", async () => {
    const askedAs = prepares({
      refuse: () => {
        writeFromAnotherTab(B);
        return true;
      },
    });
    const sign = vi.fn(async () => done("RELAYING"));
    await atSeal({ signer: { sign } });
    press("wizard-sign");
    await screen.findByTestId("wizard-retry");
    await settle();
    expect(askedAs).toEqual([A]);
    expect(sign).not.toHaveBeenCalled();
    await theirsStands();
  });
});

describe("the account changes while the signing is out", () => {
  it.each([
    ["no answer", [{ kind: "failed", id: "w1", cause: new Error("no answer") }]],
    ["an expiry", refusedAs("STAGED_WRITE_EXPIRED")],
  ] as readonly (readonly [string, WriteResult[]])[])(
    "%s: the second account's draft is untouched, and nothing opens over its page",
    async (_, results) => {
      const out = gate();
      prepares();
      const sign = vi.fn(async () => (await out.passed, results));
      await atSeal({ signer: { sign } });
      press("wizard-sign");
      await waitFor(() => expect(sign).toHaveBeenCalledOnce());
      switchInAnotherTab(B);
      await out.open();
      await settle(250);
      await theirsStands();
      expect(push).not.toHaveBeenCalled();
      expect(expiredCardsOf(B)).toEqual([]);
      // A's own draft waits under A, with the signing to ask again.
      expect((await slotOf(A).load())?.attempt?.writes).toEqual(["w1"]);
    },
  );

  it("the post's page does not open once the account changes while the draft is sealed away", async () => {
    const out = gate();
    prepares();
    const seal = vi.fn();
    await atSeal({
      signer: { sign: async () => done("RELAYING") },
      seals: (real) => ({
        ...real,
        seal: async (...args) => {
          seal();
          await real.seal(...args);
          await out.passed;
        },
      }),
    });
    press("wizard-sign");
    await waitFor(() => expect(seal).toHaveBeenCalledOnce());
    await settle();
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(push).not.toHaveBeenCalled();
    await theirsStands();
    expect(await copiesOf(A).list()).toHaveLength(1);
  });

  it("nor where the sealing failed", async () => {
    const out = gate();
    prepares();
    const seal = vi.fn();
    await atSeal({
      signer: { sign: async () => done("RELAYING") },
      seals: (real) => ({
        ...real,
        seal: async () => {
          seal();
          await out.passed;
          throw new Error("no room");
        },
      }),
    });
    press("wizard-sign");
    await waitFor(() => expect(seal).toHaveBeenCalledOnce());
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(push).not.toHaveBeenCalled();
    await theirsStands();
  });
});

describe("a Retry over a signing already begun", () => {
  const begun = draftOf({
    attempt: { node: "post-1", writes: ["w1"], intent: intentOf(postRequestOf(draftOf())) },
  });

  it.each([
    ["to another account", () => switchInAnotherTab(B)],
    [
      "away and back",
      () => {
        switchInAnotherTab(B);
        switchInAnotherTab(A);
      },
    ],
  ])("is not given up on an answer that came after a change %s", async (_, change) => {
    const out = gate();
    const askedAs = prepares();
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const cleared = vi.spyOn(identity, "clearHandshake");
    // Asked as another account the write is gone, which reads as ended.
    const signAgain = vi.fn(async () => (await out.passed, refusedAs("NOT_FOUND")));
    await atSeal({ own: begun, identity, signer: { signAgain } });
    press("wizard-sign");
    await waitFor(() => expect(signAgain).toHaveBeenCalledOnce());
    change();
    await out.open();
    await settle(250);
    expect(cleared).not.toHaveBeenCalled();
    expect(askedAs).toEqual([]);
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    await theirsStands();
    expect((await slotOf(A).load())?.attempt?.writes).toEqual(["w1"]);
  });

  it("the first post already landing opens no page once the account changed", async () => {
    const out = gate();
    const askedAs = prepares();
    const keeping = vi.fn();
    fates(() => "RELAYING");
    await atSeal({
      own: { ...begun, words: "Other words." },
      drafts: (real) => ({
        ...real,
        save: async (...args) => {
          if (args[0].attempt === null) {
            keeping();
            await out.passed;
          }
          await real.save(...args);
        },
      }),
    });
    press("wizard-sign");
    await waitFor(() => expect(keeping).toHaveBeenCalled());
    switchInAnotherTab(B);
    await out.open();
    await settle(250);
    expect(push).not.toHaveBeenCalled();
    expect(askedAs).toEqual([]);
    await theirsStands();
  });
});

describe("the draft kept as it is written", () => {
  async function typed() {
    await openWizard();
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "typed as A" } });
  }

  it("the timer's save after a change this tab has not heard of leaves the next account's draft", async () => {
    await typed();
    writeFromAnotherTab(B);
    await settle(300);
    await theirsStands();
  });

  it("the departing page's save does too", async () => {
    await typed();
    writeFromAnotherTab(B);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    await settle(50);
    await theirsStands();
  });
});

describe("a way out that waits on the draft", () => {
  it("the restore's door opens nothing once the account changed", async () => {
    const out = gate();
    const saving = vi.fn();
    await atSeal({
      identity: fakeIdentityStore({ keyOnDevice: false }),
      drafts: (real) => ({
        ...real,
        save: async (...args) => {
          saving();
          await out.passed;
          await real.save(...args);
        },
      }),
    });
    fireEvent.click(await screen.findByTestId("wizard-restore-key"));
    await waitFor(() => expect(saving).toHaveBeenCalled());
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(push).not.toHaveBeenCalled();
    await theirsStands();
  });

  it("a discard opens nothing once the account changed", async () => {
    const out = gate();
    const clearing = vi.fn();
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
    await atSeal({
      drafts: (real) => ({
        ...real,
        clear: async (...args) => {
          clearing();
          await real.clear(...args);
          await out.passed;
        },
      }),
    });
    press("wizard-sign");
    fireEvent.click(await screen.findByTestId("wizard-discard"));
    press("wizard-discard-it");
    await waitFor(() => expect(clearing).toHaveBeenCalledOnce());
    await settle();
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(push).not.toHaveBeenCalled();
    await theirsStands();
    expect(await slotOf(A).load()).toBeNull();
  });
});

describe("the sealed copies as the composer opens", () => {
  it("a copy's fate is asked as its owner alone, and the copy waits where the account changed", async () => {
    await copiesOf(A).seal(draftOf({ title: "A's staged post" }), { node: "post-1", writes: ["w1", "w2"] });
    const out = gate();
    const askedAs = fates(async (as) => {
      if (as !== A) return null;
      await out.passed;
      return "RELAYING";
    });
    await openWizard();
    await waitFor(() => expect(askedAs).toEqual([A]));
    switchInAnotherTab(B);
    await out.open();
    await screen.findByTestId("wizard-to-words");
    expect(askedAs).toEqual([A]);
    expect(await copiesOf(A).list()).toHaveLength(1);
    expect(await slotOf(A).load()).toBeNull();
    // Nor is the next account's draft offered in this one's composer.
    expect(screen.queryByTestId("wizard-draft-card")).not.toBeInTheDocument();
    await theirsStands();
  });
});

describe("an account that never changed", () => {
  it("posts, seals its draft away and opens the post", async () => {
    const askedAs = prepares();
    const sign = vi.fn(async () => {
      // Kept before the signing, with the signing to ask again.
      expect((await slotOf(A).load())?.attempt?.writes).toEqual(["w1"]);
      return done("RELAYING");
    });
    await atSeal({ signer: { sign } });
    press("wizard-sign");
    await waitFor(() => expect(push).toHaveBeenCalledWith(POST));
    expect(sign).toHaveBeenCalledOnce();
    expect(askedAs).toEqual([A]);
    expect(await slotOf(A).load()).toBeNull();
    expect(await copiesOf(A).list()).toHaveLength(1);
    await theirsStands();
  });

  it("goes back to the feed on an expiry, its draft kept without the signing and its card raised", async () => {
    prepares();
    await atSeal({ signer: { sign: async () => refusedAs("STAGED_WRITE_EXPIRED") } });
    press("wizard-sign");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/feed"));
    expect(expiredCardsOf(A).map((card) => card.kind)).toEqual(["post"]);
    const kept = await slotOf(A).load();
    expect(kept?.words).toBe("Three weekends.");
    expect(kept?.attempt).toBeNull();
  });
});
