// A REPLY BELONGS TO THE ACCOUNT THAT PRESSED (SignOutConfirm.md:41, :79).
// Another tab changes the browser's account while the reply still has something
// out, or holds a press: nothing goes up, is prepared, is signed or is said as
// the account that came after, and a press let go is never released later.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { echoedMedia } from "@/test/media-echo";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { ReplyWizard } from "./reply-wizard-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// The device's upload digest, pinned so the server below can echo it
// (test/media-echo.ts).
vi.mock("@/lib/api/media-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/media-api")>()),
  uploadDigestOf: async () => "ee".repeat(32),
}));

// jsdom decodes no video and Node runs no remux (`reply-video.test.tsx`).
vi.mock("@/lib/ui2/media/video", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ui2/media/video")>()),
  probeVideo: vi.fn(async () => ({ durationMs: 18_000, width: 1080, height: 1080 })),
  captureFrames: vi.fn(async () => []),
  captureFrameZero: vi.fn(async () => null),
}));
const strip = vi.hoisted(() => ({ passed: Promise.resolve(), asked: 0 }));
vi.mock("@/lib/media/strip-video", () => ({
  stripVideoMetadata: vi.fn(async () => {
    strip.asked += 1;
    await strip.passed;
    return { blob: new Blob([new Uint8Array(8)], { type: "video/mp4" }), tookMs: 3 };
  }),
}));
vi.mock("@/lib/media/compress-video", () => ({
  compressVideo: vi.fn(async (blob: Blob) => ({ blob, path: "unsupported", tookMs: 0, videoCodec: null })),
  clipOutlook: vi.fn(async () => "as-picked"),
}));

const A = "acct-a";
const B = "acct-b";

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

const awayAndBack = () => {
  switchInAnotherTab(B);
  switchInAnotherTab(A);
};

const CHANGES = [
  ["heard of", () => switchInAnotherTab(B)],
  ["not heard of yet", () => void writeFromAnotherTab(B)],
  ["away and back", awayAndBack],
] as const;

const refusedToken = () =>
  HttpResponse.json<{ data: null; errors: { message: string; extensions: { code: string } }[] }>({
    data: null,
    errors: [{ message: "no", extensions: { code: "UNAUTHENTICATED" } }],
  });

/** Answers the prepare, and says as whom each one was asked. */
function prepares({ before = () => Promise.resolve(), refuse = () => false }: {
  before?: () => Promise<void>;
  refuse?: () => boolean;
} = {}) {
  const askedAs: (string | null)[] = [];
  server.use(
    gqlLink.mutation("PrepareComment", async ({ request }) => {
      askedAs.push(accountOf(request));
      if (refuse()) return refusedToken();
      await before();
      return HttpResponse.json<{ data: Record<string, unknown> }>({
        data: {
          prepareComment: {
            __typename: "PrepareContentPayload",
            node: "comment-9",
            writes: [
              { __typename: "PreparedWrite", id: "w1", family: "REVIEW", canonicalProposal: "AA==", gcAfterEpochs: 3 },
            ],
            userErrors: [],
          },
        },
      });
    }),
  );
  return askedAs;
}

/** Answers the uploads, and says as whom each one was sent. */
function uploads({ before = () => Promise.resolve(), refuse = () => false }: {
  before?: () => Promise<void>;
  refuse?: () => boolean;
} = {}) {
  const sentAs: (string | null)[] = [];
  server.use(
    gqlLink.mutation("UploadMedia", async ({ request }) => {
      sentAs.push(accountOf(request));
      if (refuse()) return refusedToken();
      await before();
      return HttpResponse.json<{ data: Record<string, unknown> }>({
        data: {
          uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia(`m${sentAs.length}`), userErrors: [] },
        },
      });
    }),
  );
  return sentAs;
}

const done: WriteResult[] = [{ kind: "done", id: "w1", state: "RELAYING" }];
const unanswered: WriteResult[] = [{ kind: "failed", id: "w1", cause: new Error("no answer") }];
const refusedAs = (code: "NOT_FOUND" | "STAGED_WRITE_EXPIRED"): WriteResult[] => [
  { kind: "refused", id: "w1", errors: [{ message: "no", code, field: null }] },
];

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder(before: () => Promise<void> = () => Promise.resolve()) {
  const read = vi.fn(async () => {
    await before();
    return { width: 1200, height: 1500, close: () => {} };
  });
  vi.stubGlobal("createImageBitmap", read);
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      return new Blob([new Uint8Array(8)], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  return read;
}

beforeEach(async () => {
  installEncoder();
  strip.passed = Promise.resolve();
  strip.asked = 0;
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  // The wizard rides history entries, and jsdom's history outlives a test.
  await new Promise((resolve) => setTimeout(resolve, 20));
  window.history.replaceState(null, "");
});
afterEach(() => vi.unstubAllGlobals());

/** The reply as A opens it. */
function openReply({ signer = {}, identity = fakeIdentityStore({ keyOnDevice: true }) }: {
  signer?: Partial<WriteSigner>;
  identity?: IdentityStore;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const onSigned = vi.fn();
  renderWithProviders(
    <ReplyWizard
      target={{
        id: "p1",
        kind: "post",
        label: "The long way home",
        authorHandle: "ada",
        authorName: "Ada",
        avatarUrl: null,
        snippet: "The light.",
      }}
      store={identity}
      onLeave={vi.fn()}
      onSigned={onSigned}
    />,
    { store, writeSigner: fakeWriteSigner(signer) },
  );
  return onSigned;
}

const press = (id: string) => fireEvent.click(screen.getByTestId(id));

async function pick(file: File) {
  const input = await screen.findByTestId("reply-media-input");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

const aPicture = () => new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });

/** A real MP4 header, so the container sniff passes for the right reason. */
function aClip() {
  const bytes = new Uint8Array(32);
  bytes[3] = 16;
  bytes.set(new TextEncoder().encode("ftypisom"), 4);
  return new File([bytes], "clip.mp4", { type: "video/mp4" });
}

async function toSeal() {
  fireEvent.change(screen.getByTestId("reply-words"), { target: { value: "Words of the first account." } });
  press("reply-next");
  await screen.findByTestId("reply-seal");
}

describe("a press held while the uploads run", () => {
  it.each(CHANGES)("nothing is prepared and nothing signed as the last upload lands, a change %s", async (_, change) => {
    const bytes = gate();
    const sentAs = uploads({ before: () => bytes.passed });
    const askedAs = prepares();
    const sign = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign } });
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(sentAs).toEqual([A]));
    press("reply-sign");
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…"));
    change();
    await bytes.open();
    await settle(250);
    expect(askedAs).toEqual([]);
    expect(sign).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    // What a dropped press leaves: the commit at rest, and no line.
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
  });

  it("the commit rests again at the change itself, and signs once at the next press of the account that is back", async () => {
    const bytes = gate();
    const sentAs = uploads({ before: () => bytes.passed });
    const askedAs = prepares();
    const onSigned = openReply();
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(sentAs).toEqual([A]));
    press("reply-sign");
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…"));
    awayAndBack();
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment"));
    await bytes.open();
    await settle();
    expect(askedAs).toEqual([]);
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(askedAs).toEqual([A]);
  });
});

describe("a press waiting for the key's read", () => {
  // A change this tab was not told of refuses the reads in between by itself
  // (`answeredAsSender`).
  it.each([CHANGES[0], CHANGES[2]])("nothing is prepared once the key answers, a change %s", async (_, change) => {
    const askedAs = prepares();
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const key = holdKeyRead(identity);
    // The key counts once the account's attached one is read beside it.
    let read = 0;
    server.use(
      gqlLink.query("Me", () => {
        read += 1;
        return HttpResponse.json({ data: null, errors: [{ message: "down", extensions: { code: "INTERNAL" } }] });
      }),
    );
    const sign = vi.fn(async () => done);
    openReply({ signer: { sign }, identity });
    await toSeal();
    press("reply-sign");
    await settle();
    change();
    await act(() => key.answer());
    await waitFor(() => expect(read).toBe(1));
    await settle(400);
    expect(askedAs).toEqual([]);
    expect(sign).not.toHaveBeenCalled();
  });
});

describe("a press while another account is active", () => {
  it("does nothing", async () => {
    const askedAs = prepares();
    openReply();
    await toSeal();
    await settle();
    switchInAnotherTab(B);
    press("reply-sign");
    await settle(250);
    expect(askedAs).toEqual([]);
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
  });
});

describe("the account changes while the prepare is out", () => {
  it.each(CHANGES)("nothing is signed, a change %s", async (_, change) => {
    const out = gate();
    const askedAs = prepares({ before: () => out.passed });
    const sign = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(askedAs).toEqual([A]));
    change();
    await out.open();
    await settle(250);
    expect(sign).not.toHaveBeenCalled();
    expect(onSigned).not.toHaveBeenCalled();
    // What the seal says already of a step that did not answer.
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
  });

  it("a refusal that comes meanwhile is not said under the second account", async () => {
    const out = gate();
    let asked = 0;
    server.use(
      gqlLink.mutation("PrepareComment", async () => {
        asked += 1;
        await out.passed;
        return HttpResponse.json({
          data: {
            prepareComment: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [{ __typename: "UserError", code: "WRITE_RULE_FAILED", message: "no", field: null }],
            },
          },
        });
      }),
    );
    openReply();
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(asked).toBe(1));
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(screen.queryByTestId("reply-write-rule")).toBeNull();
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
  });

  it("Retry of the account that is back asks the same signing again, and prepares no second reply", async () => {
    const out = gate();
    const askedAs = prepares({ before: () => out.passed });
    const sign = vi.fn(async () => done);
    const signAgain = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign, signAgain } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(askedAs).toEqual([A]));
    awayAndBack();
    await out.open();
    await settle();
    expect(sign).not.toHaveBeenCalled();
    press("reply-retry");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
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
    const sign = vi.fn(async () => done);
    openReply({ signer: { sign } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(askedAs).not.toEqual([]));
    await settle(250);
    expect(askedAs).toEqual([A]);
    expect(sign).not.toHaveBeenCalled();
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
  });
});

describe("the account changes under an upload", () => {
  it("a picture still being encoded is not stored as the second account's: it reads as failed, and Retry sends it as the first's", async () => {
    const encoding = gate();
    const read = installEncoder(() => encoding.passed);
    const sentAs = uploads();
    openReply();
    await pick(aPicture());
    await waitFor(() => expect(read).toHaveBeenCalled());
    switchInAnotherTab(B);
    await encoding.open();
    await settle();
    expect(sentAs).toEqual([]);
    expect(screen.getByTestId(/^reply-media-error-/)).toHaveTextContent("One picture didn't upload.");
    switchInAnotherTab(A);
    fireEvent.click(screen.getByTestId(/^reply-media-retry-/));
    await waitFor(() => expect(sentAs).toEqual([A]));
    await waitFor(() => expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull());
  });

  it("a refused token with the second account stored sends no picture again as it", async () => {
    const sentAs = uploads({
      refuse: () => {
        writeFromAnotherTab(B);
        return true;
      },
    });
    openReply();
    await pick(aPicture());
    await screen.findByTestId(/^reply-media-error-/);
    await settle();
    expect(sentAs).toEqual([A]);
  });

  it("a picture whose upload starts after the change is not sent as the second account's", async () => {
    const sentAs = uploads();
    openReply();
    switchInAnotherTab(B);
    await pick(aPicture());
    await settle(250);
    expect(sentAs).toEqual([]);
    expect(screen.getByTestId(/^reply-media-error-/)).toBeInTheDocument();
  });

  it("a clip still being prepared is not stored as the second account's", async () => {
    const preparing = gate();
    strip.passed = preparing.passed;
    const sentAs = uploads();
    openReply();
    await pick(aClip());
    await waitFor(() => expect(strip.asked).toBe(1));
    switchInAnotherTab(B);
    await preparing.open();
    await settle();
    expect(sentAs).toEqual([]);
  });
});

describe("the account changes while the signing is out", () => {
  /** A's reply is taken while B is active; the seal then stands free, saying nothing. */
  async function takenUnderB(change: () => void) {
    const out = gate();
    const askedAs = prepares();
    const sign = vi.fn(async () => (await out.passed, done));
    const signAgain = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign, signAgain } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    change();
    await out.open();
    await settle(250);
    expect(onSigned).not.toHaveBeenCalled();
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    switchInAnotherTab(A);
    return { askedAs, sign, signAgain, onSigned };
  }

  it.each(CHANGES.slice(0, 2))(
    "a reply taken meanwhile opens nothing under the second account, and is never prepared twice, a change %s",
    async (_, change) => {
      const { askedAs, sign, signAgain, onSigned } = await takenUnderB(change);
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
      expect(sign).toHaveBeenCalledOnce();
      expect(askedAs).toEqual([A]);
    },
  );

  it("nor is it prepared twice once its words were changed: the first reply is the one that was taken", async () => {
    server.use(
      gqlLink.query("StagedWrite", ({ variables }) =>
        HttpResponse.json({
          data: {
            stagedWrite: {
              __typename: "StagedWrite",
              id: variables.id,
              state: "RELAYING",
              carried: false,
              family: "REVIEW",
              canonicalProposal: "AA==",
              verifiedAct: null,
              record: null,
            },
          },
        }),
      ),
    );
    const { askedAs, sign, onSigned } = await takenUnderB(() => switchInAnotherTab(B));
    press("reply-back");
    fireEvent.change(await screen.findByTestId("reply-words"), { target: { value: "Other words." } });
    press("reply-next");
    await screen.findByTestId("reply-seal");
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sign).toHaveBeenCalledOnce();
    expect(askedAs).toEqual([A]);
  });

  it("a reply taken once its own account is back closes onto the thread", async () => {
    const out = gate();
    prepares();
    const sign = vi.fn(async () => (await out.passed, done));
    const onSigned = openReply({ signer: { sign } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    awayAndBack();
    await out.open();
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
  });

  it("an answer read as the second account is not said: the seal reads that none came", async () => {
    const out = gate();
    prepares();
    const sign = vi.fn(async () => (await out.passed, refusedAs("NOT_FOUND")));
    openReply({ signer: { sign } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    switchInAnotherTab(B);
    await out.open();
    await settle();
    expect(screen.queryByTestId("reply-seal-bug")).toBeNull();
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
  });

  it("a first signing is not given up on the second account's answer, and no second reply is prepared", async () => {
    const out = gate();
    const askedAs = prepares();
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const clearHandshake = vi.spyOn(identity, "clearHandshake");
    const signAgain = vi.fn(async () => (await out.passed, refusedAs("STAGED_WRITE_EXPIRED")));
    openReply({ signer: { sign: async () => unanswered, signAgain }, identity });
    await toSeal();
    press("reply-sign");
    fireEvent.click(await screen.findByTestId("reply-retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledOnce());
    switchInAnotherTab(B);
    await out.open();
    await settle(250);
    expect(clearHandshake).not.toHaveBeenCalled();
    expect(askedAs).toEqual([A]);
    expect(screen.getByTestId("reply-retry")).toBeInTheDocument();
  });
});
