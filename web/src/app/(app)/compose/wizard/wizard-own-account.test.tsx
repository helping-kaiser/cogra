// THE WIZARD'S SUBMIT AND ITS DRAFT BELONG TO THE ACCOUNT THAT PRESSED
// (SignOutConfirm.md:41, :79). Another tab changes the browser's account while
// the wizard still has something out: nothing is prepared, signed, kept or
// opened as the account that came after. The draft stores are the real ones,
// over the active account as the running page has them.

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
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
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { byAnyTestId, byNode } from "@/test/data-node";
import { testGraphId } from "@/test/graph-ids";
import { fakeIdentityStore } from "@/test/identity";
import { echoedMedia, SENT_DIGEST } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ComposeWizard } from "./wizard-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// jsdom encodes no picture and decodes no clip. The encode is where an upload
// can be held while the account changes under it.
const encoding = vi.hoisted(() => ({ asked: 0, hold: Promise.resolve() as Promise<void> }));
vi.mock("@/lib/media/encode-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/media/encode-image")>()),
  encodeForUpload: async (file: Blob) => {
    encoding.asked += 1;
    await encoding.hold;
    return { blob: file, width: 1080, height: 1350 };
  },
}));
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));
vi.mock("@/lib/ui2/media/video", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ui2/media/video")>()),
  probeVideo: async () => ({ durationMs: 42_000, width: 1920, height: 1080 }),
  captureFrames: async () => [],
  captureFrameZero: async () => null,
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
  /** A tab that has just loaded: the session stands, its access token still to be had. */
  loading?: boolean;
  own?: WizardState | null;
  signer?: Partial<WriteSigner>;
  identity?: ReturnType<typeof fakeIdentityStore>;
  drafts?: (real: ComposeDraftStore) => ComposeDraftStore;
  seals?: (real: SealedDraftStore) => SealedDraftStore;
};

/** The wizard as A opens it. */
async function openWizard({
  loading = false,
  own = null,
  signer = {},
  identity = fakeIdentityStore({ keyOnDevice: true }),
  drafts = (real) => real,
  seals = (real) => real,
}: Opened = {}) {
  const signedIn = createTokenStore();
  signedIn.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const store = loading ? createTokenStore() : signedIn;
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

describe("the account changes while a thrown signing's writes are read", () => {
  it.each([
    ...CHANGES,
    [
      "away and back",
      () => {
        switchInAnotherTab(B);
        switchInAnotherTab(A);
      },
    ],
  ] as const)("a post that was taken neither opens nor is sealed away, a change %s", async (_, change) => {
    const out = gate();
    const preparedAs = prepares();
    const askedAs = fates(async () => {
      await out.passed;
      return "RELAYING";
    });
    await atSeal({ signer: { sign: () => Promise.reject(new DOMException("no room", "QuotaExceededError")) } });
    press("wizard-sign");
    await waitFor(() => expect(askedAs).toEqual([A]));
    change();
    await out.open();
    await settle(250);
    expect(push).not.toHaveBeenCalled();
    expect(askedAs).toEqual([A]);
    expect(preparedAs).toEqual([A]);
    // The signing waits under A, to be asked again there.
    expect(screen.getByTestId("wizard-retry")).toBeInTheDocument();
    expect((await slotOf(A).load())?.attempt?.writes).toEqual(["w1"]);
    expect(await copiesOf(A).list()).toHaveLength(0);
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

describe("a sealed copy half asked about as the account goes", () => {
  it.each([...CHANGES, ["to nobody", () => signOutInAnotherTab()]] as const)(
    "is not put back as a draft, a change %s",
    async (_, change) => {
      await copiesOf(A).seal(draftOf({ title: "A's staged post" }), { node: "post-1", writes: ["w1", "w2"] });
      const out = gate();
      const second = vi.fn();
      fates(async (_as, id) => {
        if (id === "w1") return "EXPIRED";
        second();
        await out.passed;
        return "RELAYING";
      });
      await openWizard();
      await waitFor(() => expect(second).toHaveBeenCalledOnce());
      change();
      await out.open();
      await settle(250);
      expect(await slotOf(A).load()).toBeNull();
      expect(await copiesOf(A).list()).toHaveLength(1);
      await theirsStands();
    },
  );
});

const bytes = (type: string) => new Blob([new Uint8Array([1, 2, 3]) as BlobPart], { type });

const withMedia = (kind: "picture" | "video", upload: WizardState["assets"][number]["upload"]): WizardState => ({
  ...emptyWizard(),
  step: "details",
  mode: "media",
  title: "A's post",
  assets: [
    {
      id: "a0",
      file: bytes(kind === "video" ? "video/mp4" : "image/jpeg"),
      crop: { x: 0, y: 0, zoom: 1, area: null, areaPercent: null },
      altText: "",
      upload,
      kind,
    },
  ],
  cover: kind === "video" ? { id: "c0", file: bytes("image/jpeg"), frame: 0, upload: { kind: "waiting" } } : null,
});

describe("what the composer asks of itself goes out as the account it opened for", () => {
  beforeEach(() => {
    encoding.asked = 0;
    encoding.hold = Promise.resolve();
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  });

  /** Answers the uploads, and says as whom each one was sent. */
  function uploads(refuse: () => boolean = () => false) {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.mutation("UploadMedia", ({ request }) => {
        askedAs.push(accountOf(request));
        if (refuse()) {
          return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
        }
        return HttpResponse.json({
          data: {
            uploadMedia: {
              __typename: "UploadMediaPayload",
              media: echoedMedia(`m-${askedAs.length}`),
              userErrors: [],
            },
          },
        });
      }),
    );
    return askedAs;
  }

  async function atDetails(own: WizardState) {
    await openWizard({ own });
    fireEvent.click(await screen.findByTestId("wizard-draft-continue"));
    await screen.findByTestId(byNode("composeDetails.title.input"));
  }

  it.each(["picture", "video"] as const)(
    "a %s made ready as the account changes is not sent as the next one, and its row says it failed",
    async (kind) => {
      const out = gate();
      encoding.hold = out.passed;
      const askedAs = uploads();
      await atDetails(withMedia(kind, { kind: "waiting" }));
      await waitFor(() => expect(encoding.asked).toBe(1));
      switchInAnotherTab(B);
      await out.open();
      await settle(250);
      expect(askedAs).toEqual([]);
      expect(screen.getByTestId("wizard-upload-error")).toBeInTheDocument();
      expect(screen.getByTestId("wizard-upload-error-retry")).toBeInTheDocument();
      await theirsStands();
    },
  );

  it("a picture that failed so goes up on Retry once its own account is back", async () => {
    const out = gate();
    encoding.hold = out.passed;
    const askedAs = uploads();
    await atDetails(withMedia("picture", { kind: "waiting" }));
    await waitFor(() => expect(encoding.asked).toBe(1));
    switchInAnotherTab(B);
    await out.open();
    await settle(250);
    switchInAnotherTab(A);
    fireEvent.click(screen.getByTestId("wizard-upload-error-retry"));
    await waitFor(() => expect(askedAs).toEqual([A]));
    await waitFor(() => expect(screen.queryByTestId("wizard-upload-error")).toBeNull());
  });

  it("a picture whose token was refused is not sent again as the account stored since", async () => {
    let refusals = 0;
    const askedAs = uploads(() => {
      if (refusals > 0) return false;
      refusals += 1;
      writeFromAnotherTab(B);
      return true;
    });
    await atDetails(withMedia("picture", { kind: "waiting" }));
    await waitFor(() => expect(askedAs[0]).toBe(A));
    await settle(250);
    expect(askedAs).toEqual([A]);
    expect(screen.getByTestId("wizard-upload-error")).toBeInTheDocument();
  });

  it("the next account's default license is not taken for this one's", async () => {
    const askedAs: (string | null)[] = [];
    server.use(
      // The account changes while this tab's first refresh is out.
      gqlLink.mutation("RefreshSession", ({ variables }) => {
        if ((variables.input as { refreshToken: string }).refreshToken === `refresh-${A}`) writeFromAnotherTab(B);
      }),
      gqlLink.query("DefaultLicense", ({ request }) => {
        const as = accountOf(request);
        askedAs.push(as);
        if (as === null) {
          return HttpResponse.json({ data: null, errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }] });
        }
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: as,
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", attribution: 1, provenance: 0 },
              },
            },
          },
        });
      }),
    );
    await openWizard({ loading: true });
    const next = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Three weekends." } });
    fireEvent.click(screen.getByTestId(next));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(next));
    const row = (await screen.findByTestId("wizard-open-license")).parentElement!;
    await settle(250);
    expect(row).toHaveTextContent("Public domain");
    expect(askedAs).toEqual([]);
  });

  /** Answers the default license of whoever asks, or nothing, and says as whom it was asked. */
  function defaultLicense(answers = true, hold = Promise.resolve()) {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.query("DefaultLicense", async ({ request }) => {
        const as = accountOf(request);
        askedAs.push(as);
        await hold;
        if (!answers) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: as,
              preferences: {
                __typename: "UserPreferences",
                defaultLicense: { __typename: "License", attribution: 1, provenance: 0 },
              },
            },
          },
        });
      }),
    );
    return askedAs;
  }

  /** Loses one refresh whole, its three retries included; `then` runs as the next one is asked. */
  function firstRefreshLost(then: () => void = () => {}) {
    const refreshes = { n: 0 };
    server.use(
      gqlLink.mutation("RefreshSession", () => {
        refreshes.n += 1;
        if (refreshes.n <= 4) return HttpResponse.error();
        if (refreshes.n === 5) then();
        return undefined;
      }),
    );
    return refreshes;
  }

  /** The seal's license row, in a composer opened fresh. */
  async function licenseRow() {
    const next = byAnyTestId("wizard-next", "composeDetails.next", "composeCrop.next");
    fireEvent.click(await screen.findByTestId("wizard-to-words"));
    fireEvent.change(screen.getByTestId("wizard-words"), { target: { value: "Three weekends." } });
    fireEvent.click(screen.getByTestId(next));
    await screen.findByTestId(byNode("composeDetails.title.input"));
    fireEvent.click(screen.getByTestId(next));
    return (await screen.findByTestId("wizard-open-license")).parentElement!;
  }

  it("the default license is asked for again where the first refresh got no answer", async () => {
    const askedAs = defaultLicense();
    firstRefreshLost();
    await openWizard({ loading: true });
    const row = await licenseRow();
    await waitFor(() => expect(askedAs).toEqual([A]), { timeout: 5000 });
    await waitFor(() => expect(row).not.toHaveTextContent("Public domain"));
    await settle(250);
    expect(askedAs).toEqual([A]);
  }, 10_000);

  it("the default license asked for again, landing while a press waits for the key, is not signed", async () => {
    const out = gate();
    const key = gate();
    const askedAs = defaultLicense(true, out.passed);
    const licenses: unknown[] = [];
    prepares();
    server.use(
      // Only looks: the handler of `prepares` answers.
      gqlLink.mutation("PreparePost", ({ variables }) => {
        licenses.push((variables.input as { license: unknown }).license);
      }),
    );
    firstRefreshLost();
    const base = fakeIdentityStore({ keyOnDevice: true });
    await openWizard({
      loading: true,
      identity: { ...base, actorKey: async () => (await key.passed, base.actorKey()) },
    });
    const row = await licenseRow();
    expect(row).toHaveTextContent("Public domain");
    press("wizard-sign");
    await waitFor(() => expect(askedAs).toEqual([A]), { timeout: 5000 });
    await out.open();
    await settle();
    await key.open();
    await waitFor(() => expect(licenses).toHaveLength(1));
    expect(licenses).toEqual([{ attribution: 0, provenance: 0 }]);
  }, 10_000);

  it("the default license asked for again never goes as the next account", async () => {
    const askedAs = defaultLicense();
    const refreshes = firstRefreshLost(() => void writeFromAnotherTab(B));
    await openWizard({ loading: true });
    const row = await licenseRow();
    await waitFor(() => expect(refreshes.n).toBeGreaterThan(4), { timeout: 5000 });
    await settle(250);
    expect(askedAs).toEqual([]);
    expect(row).toHaveTextContent("Public domain");
  }, 10_000);

  it("a default license that was asked for and got no answer is not asked for again", async () => {
    const askedAs = defaultLicense(false);
    await openWizard();
    const row = await licenseRow();
    await settle(250);
    expect(askedAs).toEqual([A]);
    expect(row).toHaveTextContent("Public domain");
  });

  it("the next account's published post is not named as this one's", async () => {
    const askedAs: (string | null)[] = [];
    server.use(
      gqlLink.query("OwnPublishedPlacement", ({ request }) => {
        askedAs.push(accountOf(request));
        return HttpResponse.json({
          data: { ownPublishedPlacement: { __typename: "Post", id: "p-theirs", createdAt: "2026-09-12T10:00:00Z" } },
        });
      }),
    );
    await openWizard({
      own: withMedia("picture", {
        kind: "done",
        mediaId: "m-held",
        media: { digest: SENT_DIGEST, uploadDigest: SENT_DIGEST, mime: "image/webp" },
      }),
    });
    const taken = await screen.findByTestId("wizard-draft-continue");
    switchInAnotherTab(B);
    fireEvent.click(taken);
    await screen.findByTestId(byNode("composeDetails.title.input"));
    await settle(250);
    expect(screen.queryByTestId("composeDetails.published")).not.toBeInTheDocument();
    expect(askedAs).toEqual([]);
  });
});

// The result stands under the account that pressed alone, "hidden under another
// account and there again when it returns" (SignOutConfirm.md:41): its post
// opens once that account is active again in the tab, and never twice.
describe("a post taken while its account is away", () => {
  const AWAY = [...CHANGES, ["to nobody signed in", signOutInAnotherTab]] as const;
  const returned = () => fireEvent(window, new Event("focus"));

  /** A presses, `change` comes while the signing is out, and then its answer. */
  async function signedOver(change: () => void, results: WriteResult[] = done("RELAYING")) {
    const out = gate();
    const askedAs = prepares();
    const sign = vi.fn(async () => (await out.passed, results));
    await atSeal({ signer: { sign } });
    press("wizard-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    change();
    await out.open();
    await settle(250);
    return { askedAs, sign };
  }

  it.each(AWAY)("nothing opens and nothing is said, a change %s", async (_, change) => {
    await signedOver(change);
    returned();
    await settle();
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByTestId("wizard-retry")).toBeNull();
    await theirsStands();
  });

  it.each(AWAY)("opens once its account is back, and never again, a change %s", async (_, change) => {
    await signedOver(change);
    push.mockClear();
    switchInAnotherTab(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    switchInAnotherTab(B);
    switchInAnotherTab(A);
    returned();
    await settle();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("opens as the reader comes back to a tab that was told of no change", async () => {
    await signedOver(() => void writeFromAnotherTab(B));
    push.mockClear();
    writeFromAnotherTab(A);
    await settle();
    expect(push).not.toHaveBeenCalled();
    returned();
    returned();
    expect(push.mock.calls).toEqual([[POST]]);
  });

  it("a press in a tab that was told of no change opens it and signs nothing more", async () => {
    const { askedAs, sign } = await signedOver(() => void writeFromAnotherTab(B));
    push.mockClear();
    writeFromAnotherTab(A);
    press("wizard-sign");
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    expect(askedAs).toEqual([A]);
    expect(sign).toHaveBeenCalledOnce();
  });

  it("the X in a tab that was told of no change opens it and does not leave for the feed", async () => {
    await signedOver(() => void writeFromAnotherTab(B));
    push.mockClear();
    writeFromAnotherTab(A);
    fireEvent.click(screen.getByLabelText(/^Leave/));
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
  });

  // The router drops a navigation on its way at a step through the history or a
  // newer one (`go-until-gone.ts`), and the composer still stands.
  it.each([
    ["Sign", () => press("wizard-sign")],
    ["the arrow", () => fireEvent.click(screen.getByLabelText("Back a step"))],
    ["the X", () => fireEvent.click(screen.getByLabelText(/^Leave/))],
    ["the browser's Back", () => act(() => window.history.back())],
  ])("the page lost on its way opens again at %s, each time, and nothing is signed", async (_, presses) => {
    const { askedAs, sign } = await signedOver(() => switchInAnotherTab(B));
    switchInAnotherTab(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    presses();
    await settle();
    expect(push.mock.calls).toEqual([[POST], [POST]]);
    presses();
    await settle();
    expect(push.mock.calls).toEqual([[POST], [POST], [POST]]);
    expect(askedAs).toEqual([A]);
    expect(sign).toHaveBeenCalledOnce();
  });

  it("CONTROL: a composer its own account left meanwhile still opens the post", async () => {
    await signedOver(cleanup);
    expect(push.mock.calls).toEqual([[POST]]);
  });

  it.each([
    ["taken", async () => {}],
    ["refused", () => Promise.reject(new Error("no room"))],
  ])("a change in the instant the draft is sealed away, the seal %s: it opens at the return", async (_, end) => {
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
          await end();
        },
      }),
    });
    press("wizard-sign");
    await waitFor(() => expect(seal).toHaveBeenCalledOnce());
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(push).not.toHaveBeenCalled();
    switchInAnotherTab(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    await theirsStands();
  });

  it("a first post already landing under changed words opens at the return, and the words stay A's draft", async () => {
    const out = gate();
    fates(() => "RELAYING");
    const saving = vi.fn();
    const attempt = { node: "post-1", writes: ["w1"], intent: intentOf(postRequestOf(draftOf())) };
    await atSeal({
      own: draftOf({ words: "Other words.", attempt }),
      drafts: (real) => ({
        ...real,
        save: async (...args) => {
          if (args[0].attempt === null) {
            saving();
            await out.passed;
          }
          await real.save(...args);
        },
      }),
    });
    press("wizard-sign");
    await waitFor(() => expect(saving).toHaveBeenCalled());
    switchInAnotherTab(B);
    await out.open();
    await settle(250);
    expect(push).not.toHaveBeenCalled();
    switchInAnotherTab(A);
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
    expect((await slotOf(A).load())?.words).toBe("Other words.");
    await theirsStands();
  });

  it.each([
    ["no answer", [{ kind: "failed", id: "w1", cause: new Error("no answer") }]],
    ["an expiry", refusedAs("STAGED_WRITE_EXPIRED")],
    ["a refusal", refusedAs("BAD_INPUT")],
  ] as readonly (readonly [string, WriteResult[]])[])("CONTROL: %s opens nothing at the return", async (_, results) => {
    await signedOver(() => switchInAnotherTab(B), results);
    switchInAnotherTab(A);
    returned();
    await settle();
    expect(push).not.toHaveBeenCalled();
  });

  it("CONTROL: an account back before the answer comes sees its post open at once, and once", async () => {
    await signedOver(() => {
      switchInAnotherTab(B);
      switchInAnotherTab(A);
    });
    returned();
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
  });

  it("CONTROL: with no change the post opens once, whatever the tab does after", async () => {
    await signedOver(() => {});
    returned();
    await settle();
    expect(push.mock.calls).toEqual([[POST]]);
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
