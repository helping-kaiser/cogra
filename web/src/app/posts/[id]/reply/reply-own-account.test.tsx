// A REPLY BELONGS TO THE ACCOUNT THAT PRESSED (SignOutConfirm.md:41, :79).
// Another tab changes the browser's account while the reply still has something
// out, or holds a press: nothing goes up, is prepared, is signed or is said as
// the account that came after, and a press let go is never released later.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetHeldReply, holdReplyForRestore } from "@/lib/compose/reply-hold";
import { emptyReply, replyReducer, type ReplyAction, type ReplyTarget } from "@/lib/compose/reply-wizard";
import type { IdentityStore } from "@/lib/identity/store";
import { createTokenStore } from "@/lib/session/token-store";
import { clipOutlook } from "@/lib/media/compress-video";
import type { WriteResult, WriteSigner } from "@/lib/signing/write-signer";
import { captureFrames, captureFrameZero } from "@/lib/ui2/media/video";
import { accountRead } from "@/test/account-read";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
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
function prepares({ before = () => Promise.resolve(), refuse = () => false, asked = () => {} }: {
  before?: () => Promise<void>;
  refuse?: () => boolean;
  /** What each one asked for. */
  asked?: (input: unknown) => void;
} = {}) {
  const askedAs: (string | null)[] = [];
  server.use(
    gqlLink.mutation("PrepareComment", async ({ request, variables }) => {
      askedAs.push(accountOf(request));
      asked(variables.input);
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

const TARGET: ReplyTarget = {
  id: "p1",
  kind: "post",
  label: "The long way home",
  authorHandle: "ada",
  authorName: "Ada",
  avatarUrl: null,
  snippet: "The light.",
};

/** The reply as A opens it. */
function openReply({ signer = {}, identity = fakeIdentityStore({ keyOnDevice: true }), onLeave = vi.fn(), postId = null }: {
  signer?: Partial<WriteSigner>;
  identity?: IdentityStore;
  onLeave?: () => void;
  postId?: string | null;
} = {}) {
  const store = createTokenStore();
  store.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
  const onSigned = vi.fn();
  renderWithProviders(
    <ReplyWizard
      target={TARGET}
      postId={postId}
      store={identity}
      onLeave={onLeave}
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

describe("a press held for the uploads, whose key turns out not to be here", () => {
  const noKey = () => {
    const identity = fakeIdentityStore({ keyOnDevice: false });
    return { identity, key: holdKeyRead(identity) };
  };

  /** The header answers: past the label's swap a press still held would refuse it. */
  async function theHeaderIsFree() {
    await settle(300);
    expect(screen.getByTestId("reply-key-absent")).toBeInTheDocument();
    press("header-leave");
    expect(screen.getByTestId("reply-discard-confirm")).toHaveAttribute("open");
  }

  it("leaves the header free, the key's answer before the last upload", async () => {
    const bytes = gate();
    const sentAs = uploads({ before: () => bytes.passed });
    const { identity, key } = noKey();
    openReply({ identity });
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(sentAs).toEqual([A]));
    press("reply-sign");
    await act(() => key.answer("none"));
    await screen.findByTestId("reply-key-absent");
    await bytes.open();
    await theHeaderIsFree();
  });

  it("leaves the header free, the last upload before the key's answer", async () => {
    const bytes = gate();
    const sentAs = uploads({ before: () => bytes.passed });
    const { identity, key } = noKey();
    openReply({ identity });
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(sentAs).toEqual([A]));
    press("reply-sign");
    await bytes.open();
    await settle(250);
    await act(() => key.answer("none"));
    await screen.findByTestId("reply-key-absent");
    await theHeaderIsFree();
  });
});

describe("a press with nobody signed in", () => {
  it("sends nothing and says that it did not send, and Retry goes once its own account is back", async () => {
    const askedAs = prepares();
    const sign = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign } });
    await toSeal();
    await settle();
    signOutInAnotherTab();
    press("reply-sign");
    expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't send. Try again.");
    press("reply-retry");
    await settle(250);
    expect(screen.getByTestId("reply-transport-error")).toHaveTextContent("That didn't send. Try again.");
    expect(askedAs).toEqual([]);
    expect(sign).not.toHaveBeenCalled();
    switchInAnotherTab(A);
    press("reply-retry");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(askedAs).toEqual([A]);
  });

  it("Retry then waits for a picture still on its way: no reply goes without it", async () => {
    const bytes = gate();
    const sentAs = uploads({ before: () => bytes.passed });
    const askedAs = prepares();
    const onSigned = openReply();
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(sentAs).toEqual([A]));
    await settle();
    signOutInAnotherTab();
    press("reply-sign");
    await screen.findByTestId("reply-transport-error");
    switchInAnotherTab(A);
    press("reply-retry");
    await settle(250);
    expect(askedAs).toEqual([]);
    await bytes.open();
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(askedAs).toEqual([A]);
    expect(sentAs).toEqual([A]);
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
  it("a picture still being encoded is not stored as the second account's: it waits, and goes as the first's once that one is back", async () => {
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
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
    switchInAnotherTab(A);
    await waitFor(() => expect(sentAs).toEqual([A]));
    await waitFor(() => expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull());
  });

  it("a picture caught by a change away and back goes up by itself, once", async () => {
    const encoding = gate();
    const read = installEncoder(() => encoding.passed);
    const sentAs = uploads();
    openReply();
    await pick(aPicture());
    await waitFor(() => expect(read).toHaveBeenCalled());
    awayAndBack();
    await encoding.open();
    await waitFor(() => expect(sentAs).toEqual([A]));
    await settle(250);
    expect(sentAs).toEqual([A]);
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
  });

  it("a clip caught by a change away and back goes up by itself, once", async () => {
    const preparing = gate();
    strip.passed = preparing.passed;
    const sentAs = uploads();
    openReply();
    await pick(aClip());
    await waitFor(() => expect(strip.asked).toBe(1));
    awayAndBack();
    await preparing.open();
    await waitFor(() => expect(sentAs).toEqual([A]));
    await settle(250);
    expect(sentAs).toEqual([A]);
  });

  it("a press held for a picture that a change not heard of stopped is let go: the picture goes up at the return, and nothing is signed", async () => {
    const encoding = gate();
    const read = installEncoder(() => encoding.passed);
    const sentAs = uploads();
    const askedAs = prepares();
    openReply();
    await pick(aPicture());
    await toSeal();
    await waitFor(() => expect(read).toHaveBeenCalled());
    press("reply-sign");
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…"));
    writeFromAnotherTab(B);
    await encoding.open();
    await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment"));
    switchInAnotherTab(A);
    await waitFor(() => expect(sentAs).toEqual([A]));
    await settle(250);
    expect(askedAs).toEqual([]);
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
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
    await waitFor(() => expect(sentAs).not.toEqual([]));
    await settle(250);
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
    expect(sentAs).toEqual([A]);
  });

  it("a picture whose upload starts after the change is not sent as the second account's: it goes up as the first's once that one is back", async () => {
    const sentAs = uploads();
    openReply();
    switchInAnotherTab(B);
    await pick(aPicture());
    await settle(250);
    expect(screen.getByTestId("reply-add-media")).toHaveTextContent("1 of 4");
    expect(sentAs).toEqual([]);
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
    switchInAnotherTab(A);
    await waitFor(() => expect(sentAs).toEqual([A]));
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
  async function takenUnderB(change: () => void, back: () => void = () => switchInAnotherTab(A)) {
    const out = gate();
    const askedAs = prepares();
    const sign = vi.fn(async () => (await out.passed, done));
    const signAgain = vi.fn(async () => done);
    const onLeave = vi.fn();
    const onSigned = openReply({ signer: { sign, signAgain }, onLeave });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    change();
    await out.open();
    await settle(250);
    expect(onSigned).not.toHaveBeenCalled();
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    back();
    return { askedAs, sign, signAgain, onSigned, onLeave };
  }

  /** The first account is active again, and this tab is not told of it. */
  const backUntold = () => void writeFromAnotherTab(A);

  it.each(CHANGES.slice(0, 2))(
    "a reply taken meanwhile closes onto the thread as its own account returns, once, a change %s",
    async (_, change) => {
      const { signAgain, onSigned } = await takenUnderB(change);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      switchInAnotherTab(B);
      switchInAnotherTab(A);
      await settle();
      expect(onSigned).toHaveBeenCalledOnce();
      expect(signAgain).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["focus", () => window.dispatchEvent(new Event("focus"))],
    ["visibilitychange", () => document.dispatchEvent(new Event("visibilitychange"))],
    ["pageshow", () => window.dispatchEvent(new Event("pageshow"))],
  ] as const)("the reader's return to the tab brings it too, where no word of the change came: %s", async (_, comesBack) => {
    const { onSigned } = await takenUnderB(CHANGES[1][1], backUntold);
    await settle();
    expect(onSigned).not.toHaveBeenCalled();
    act(() => void comesBack());
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(onSigned).toHaveBeenCalledOnce();
  });

  it("a press that comes first closes onto the thread, and asks and prepares nothing", async () => {
    const { askedAs, signAgain, onSigned } = await takenUnderB(CHANGES[1][1], backUntold);
    press("reply-sign");
    await settle(250);
    expect(onSigned).toHaveBeenCalledOnce();
    expect(signAgain).not.toHaveBeenCalled();
    expect(askedAs).toEqual([A]);
  });

  it("an X that comes first closes onto the thread, and asks for no discard", async () => {
    const { onSigned, onLeave } = await takenUnderB(CHANGES[1][1], backUntold);
    press("header-leave");
    await settle();
    expect(screen.getByTestId("reply-discard-confirm")).not.toHaveAttribute("open");
    expect(onSigned).toHaveBeenCalledOnce();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("nothing opens while nobody is signed in; once the first account signs in again it closes onto the thread", async () => {
    const { onSigned } = await takenUnderB(CHANGES[0][1], signOutInAnotherTab);
    await settle(250);
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(onSigned).not.toHaveBeenCalled();
    switchInAnotherTab(A);
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(onSigned).toHaveBeenCalledOnce();
  });

  it("with nobody signed in, a press after a taken reply sends nothing and says nothing false", async () => {
    const { askedAs, signAgain, onSigned } = await takenUnderB(CHANGES[0][1], signOutInAnotherTab);
    press("reply-sign");
    await settle(250);
    expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    expect(signAgain).not.toHaveBeenCalled();
    expect(askedAs).toEqual([A]);
    expect(onSigned).not.toHaveBeenCalled();
  });

  it("with nobody signed in, the X after a taken reply leaves without asking for a discard", async () => {
    const { onLeave } = await takenUnderB(CHANGES[0][1], signOutInAnotherTab);
    press("header-leave");
    expect(screen.getByTestId("reply-discard-confirm")).not.toHaveAttribute("open");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("nor does the arrow off the first stage ask", async () => {
    const { onLeave } = await takenUnderB(CHANGES[0][1], signOutInAnotherTab);
    press("reply-back");
    await screen.findByTestId("reply-words");
    press("header-back");
    expect(screen.getByTestId("reply-discard-confirm")).not.toHaveAttribute("open");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it.each(CHANGES.slice(0, 2))(
    "a reply taken meanwhile opens nothing under the second account, and is never prepared twice, a change %s",
    async (_, change) => {
      const { askedAs, sign, signAgain, onSigned } = await takenUnderB(change, () => {});
      press("reply-sign");
      await settle(250);
      expect(onSigned).not.toHaveBeenCalled();
      backUntold();
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(signAgain).not.toHaveBeenCalled();
      expect(onSigned).toHaveBeenCalledOnce();
      expect(sign).toHaveBeenCalledOnce();
      expect(askedAs).toEqual([A]);
    },
  );

  /** Other words in the reply, from its seal and back to it. */
  async function changeTheWords() {
    press("reply-back");
    fireEvent.change(await screen.findByTestId("reply-words"), { target: { value: "Other words." } });
    press("reply-next");
    await screen.findByTestId("reply-seal");
  }

  it("nor is it prepared twice once its words were changed: the first reply is the one that was taken", async () => {
    const { askedAs, sign, onSigned } = await takenUnderB(() => switchInAnotherTab(B), () => {});
    await changeTheWords();
    expect(onSigned).not.toHaveBeenCalled();
    backUntold();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(sign).toHaveBeenCalledOnce();
    expect(askedAs).toEqual([A]);
  });

  it("a signing a change left without its answer is read first once the words were changed, and no second reply is prepared", async () => {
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
    const out = gate();
    const askedAs = prepares();
    const sign = vi.fn(async () => (await out.passed, unanswered));
    const onSigned = openReply({ signer: { sign } });
    await toSeal();
    press("reply-sign");
    await waitFor(() => expect(sign).toHaveBeenCalledOnce());
    awayAndBack();
    await out.open();
    await screen.findByTestId("reply-retry");
    await changeTheWords();
    expect(onSigned).not.toHaveBeenCalled();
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

// A CLIP AND ITS COVER GO UP AS ONE RUN, and a run answers for the pair it was
// started with alone. A run whose clip was removed, or whose cover was chosen
// anew, says nothing more, and nothing it leaves waits for good.
describe("a clip, its cover, and the run that carries them", () => {
  const FRAME = new Blob([new Uint8Array([9])], { type: "image/png" });

  afterEach(() => {
    vi.mocked(captureFrameZero).mockImplementation(async () => null);
    forgetHeldReply();
  });

  /** The clip's own first frame is found, and rides with it as its cover. */
  const withAFrame = () => vi.mocked(captureFrameZero).mockImplementation(async () => FRAME);

  /** Every upload waits for its own answer; the first answered is `m1`, by the order they were sent in. */
  function uploadsInHand({ fails = () => false }: { fails?: (nth: number) => boolean } = {}) {
    const sent: { as: string | null; answer: () => Promise<void> }[] = [];
    server.use(
      gqlLink.mutation("UploadMedia", async ({ request }) => {
        const own = gate();
        sent.push({ as: accountOf(request), answer: own.open });
        const nth = sent.length;
        await own.passed;
        if (fails(nth)) return HttpResponse.error();
        return HttpResponse.json({
          data: { uploadMedia: { __typename: "UploadMediaPayload", media: echoedMedia(`m${nth}`), userErrors: [] } },
        });
      }),
    );
    return {
      sent,
      /** Waits for the upload to be sent, then answers it. */
      async answer(nth: number) {
        await waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(nth));
        await sent[nth - 1]!.answer();
        await settle();
      },
    };
  }

  async function chooseCover(face: File) {
    const input = screen.getByTestId("reply-cover-file-input");
    Object.defineProperty(input, "files", { value: [face], configurable: true });
    fireEvent.change(input);
    await settle();
  }

  const removeClip = () => fireEvent.click(screen.getByLabelText("Remove this video"));

  /** The one clip the reply was prepared with, and its cover. */
  const attached = (clip: string, cover: string | null) => ({
    attachments: [expect.objectContaining({ mediaId: clip, coverMediaId: cover })],
  });

  const theCountEnds = () => waitFor(() => expect(screen.queryByTestId("reply-seal-blocked")).toBeNull());

  it("a removed clip's stopped run leaves the next clip's cover landed, and a press held for that clip signs", async () => {
    withAFrame();
    const preparing = gate();
    strip.passed = preparing.passed;
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    await waitFor(() => expect(strip.asked).toBe(1));
    awayAndBack();
    removeClip();
    strip.passed = Promise.resolve();
    await pick(aClip());
    await answer(2);
    await waitFor(() => expect(sent).toHaveLength(3));
    // The first clip's run comes to its next step, and is refused there.
    await preparing.open();
    await settle();
    await toSeal();
    press("reply-sign");
    await answer(3);
    await theCountEnds();
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
    expect(sent).toHaveLength(3);
  });

  it.each([
    ["the change is heard of", () => switchInAnotherTab(A)],
    [
      "the reader returns to the tab",
      () => {
        writeFromAnotherTab(A);
        act(() => void window.dispatchEvent(new Event("focus")));
      },
    ],
  ])("a cover chosen with nobody signed in goes up with its clip once the account is back: %s", async (_, back) => {
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await waitFor(() => expect(sent).toHaveLength(1));
    signOutInAnotherTab();
    await chooseCover(aPicture());
    await answer(1);
    expect(sent).toHaveLength(1);
    back();
    await answer(2);
    await answer(3);
    await toSeal();
    await theCountEnds();
    expect(sent.map(({ as }) => as)).toEqual([A, A, A]);
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
  });

  it("an earlier cover's late answer leaves the later cover's: the reply is signed with the picture that stands", async () => {
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    await chooseCover(aPicture());
    await waitFor(() => expect(sent).toHaveLength(2));
    await chooseCover(aPicture());
    // The later cover, then its clip.
    await answer(3);
    await answer(4);
    // The earlier one, then the clip its run still sends.
    await answer(2);
    await answer(5);
    await toSeal();
    await theCountEnds();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m4", "m3")));
    expect(sent.map(({ as }) => as)).toEqual([A, A, A, A, A]);
  });

  it("a cover still being read as its clip is replaced does not join the next clip", async () => {
    const reading = gate();
    const face = aPicture();
    Object.defineProperty(face, "arrayBuffer", {
      value: async () => (await reading.passed, new Uint8Array([1, 2, 3]).buffer),
    });
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    await chooseCover(face);
    removeClip();
    await pick(aClip());
    await answer(2);
    await reading.open();
    await settle();
    await toSeal();
    await theCountEnds();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m2", null)));
    expect(sent).toHaveLength(2);
  });

  it("a reply back from the restore whose clip landed without its first frame sends the pair, and its count ends", async () => {
    const digest = "ee".repeat(32);
    const steps: readonly ReplyAction[] = [
      { type: "words", words: "Words of the first account." },
      { type: "pick", assets: [{ id: "v1", file: aClip(), kind: "video" }] },
      {
        type: "autoCover",
        cover: { id: "f1", file: FRAME, frame: 0, upload: { kind: "failed", message: "no", retryable: true } },
      },
      {
        type: "upload",
        id: "v1",
        upload: { kind: "done", mediaId: "m0", media: { digest, uploadDigest: digest, mime: "video/mp4" } },
      },
      { type: "advance" },
    ];
    const { sent, answer } = uploadsInHand();
    holdReplyForRestore(A, "p1", steps.reduce(replyReducer, emptyReply(TARGET)));
    openReply({ postId: "p1" });
    await screen.findByTestId("reply-seal");
    await answer(1);
    await answer(2);
    await theCountEnds();
    expect(sent.map(({ as }) => as)).toEqual([A, A]);
  });

  // Controls: the same before and after.

  it("control: a clip stopped by a change away and back goes up again with its cover, once", async () => {
    withAFrame();
    const preparing = gate();
    strip.passed = preparing.passed;
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    await waitFor(() => expect(strip.asked).toBe(1));
    awayAndBack();
    await preparing.open();
    await answer(2);
    await answer(3);
    await toSeal();
    await theCountEnds();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
    expect(sent.map(({ as }) => as)).toEqual([A, A, A]);
  });

  it("control: a cover stopped by the change waits with its clip, and the pair goes up once the account is back", async () => {
    withAFrame();
    const encoding = gate();
    const read = installEncoder(() => encoding.passed);
    const { sent, answer } = uploadsInHand();
    openReply();
    await pick(aClip());
    await waitFor(() => expect(read).toHaveBeenCalled());
    switchInAnotherTab(B);
    await encoding.open();
    await settle();
    expect(sent).toEqual([]);
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
    switchInAnotherTab(A);
    await answer(1);
    await answer(2);
    await toSeal();
    await theCountEnds();
    expect(sent.map(({ as }) => as)).toEqual([A, A]);
  });

  it("control: with one account, a cover chosen after the clip landed sends the cover and the clip again, once each", async () => {
    withAFrame();
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    await answer(2);
    await chooseCover(aPicture());
    await answer(3);
    await answer(4);
    await toSeal();
    await theCountEnds();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m4", "m3")));
    expect(sent).toHaveLength(4);
  });

  it("control: a first frame that did not go up fails its clip, and Retry sends the clip without it", async () => {
    withAFrame();
    const { sent, answer } = uploadsInHand({ fails: (nth) => nth === 1 });
    const asked = vi.fn();
    prepares({ asked });
    const onSigned = openReply();
    await pick(aClip());
    await answer(1);
    expect(await screen.findByTestId(/^reply-media-error-/)).toHaveTextContent("The cover didn't upload.");
    fireEvent.click(screen.getByTestId(/^reply-media-retry-/));
    await answer(2);
    await toSeal();
    await theCountEnds();
    press("reply-sign");
    await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
    expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m2", null)));
    expect(sent).toHaveLength(2);
  });

  /** A picture whose bytes are read only once `reading` lets them. */
  function aSlowPicture(reading: { passed: Promise<void> }) {
    const face = aPicture();
    Object.defineProperty(face, "arrayBuffer", {
      value: async () => (await reading.passed, new Uint8Array([1, 2, 3]).buffer),
    });
    return face;
  }

  /** The reply with its clip landed as `m1`, or still on its way, the key's read out. */
  async function aLandedClip({ fails, landed = true }: { fails?: (nth: number) => boolean; landed?: boolean } = {}) {
    const identity = fakeIdentityStore({ keyOnDevice: true });
    const key = holdKeyRead(identity);
    // The key counts once the account's attached one is read beside it.
    const account = accountRead(() => "MEMBER");
    server.use(account.handler);
    const { sent, answer } = uploadsInHand({ fails });
    const asked = vi.fn();
    prepares({ asked });
    const sign = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign }, identity });
    await pick(aClip());
    if (landed) await answer(1);
    else await waitFor(() => expect(sent).toHaveLength(1));
    const keyAnswers = async () => {
      await act(() => key.answer());
      await waitFor(() => expect(account.asked).toHaveLength(1));
      await settle();
    };
    return { sent, answer, asked, sign, onSigned, keyAnswers };
  }

  /**
   * Pressed while the clip was on its way, and left by the seal's own Back at
   * once, which keeps the press (ReplySealUploading.md:29): the clip then
   * landed, and the press waits for the key's read with the composer open.
   */
  async function waitingForTheKeyOnTheComposer(how: { fails?: (nth: number) => boolean } = {}) {
    const reply = await aLandedClip({ ...how, landed: false });
    await toSeal();
    press("reply-sign");
    press("reply-back");
    await screen.findByTestId("reply-words");
    await reply.answer(1);
    return reply;
  }

  const otherWords = () =>
    void fireEvent.change(screen.getByTestId("reply-words"), { target: { value: "Other words." } });

  // A PRESS THAT WAITS FOR THE KEY'S READ is not yet past the uploads: what it
  // confirmed is signed whole or not at all (ReplySealUploading.md:29).
  describe("a press waiting for the key's read, and a clip that waits again", () => {
    it("a cover chosen meanwhile holds the press for the pair: nothing is signed before it lands, then the reply once, with the clip", async () => {
      const { sent, answer, asked, sign, onSigned, keyAnswers } = await waitingForTheKeyOnTheComposer();
      await chooseCover(aPicture());
      await waitFor(() => expect(sent).toHaveLength(2));
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      await answer(2);
      await settle(250);
      expect(asked).not.toHaveBeenCalled();
      await answer(3);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      await settle(250);
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
      expect(sign).toHaveBeenCalledOnce();
      expect(sent).toHaveLength(3);
    });

    it("so does a cover whose bytes were still being read at the press, and the seal reads as it signs", async () => {
      const reading = gate();
      const { sent, answer, asked, sign, onSigned, keyAnswers } = await aLandedClip();
      await chooseCover(aSlowPicture(reading));
      await toSeal();
      press("reply-sign");
      await reading.open();
      await waitFor(() => expect(sent).toHaveLength(2));
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
      await answer(2);
      await answer(3);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
      expect(sign).toHaveBeenCalledOnce();
    });

    it("a cover that fails to go up drops the press, and its Retry signs nothing before the next one", async () => {
      const { answer, asked, onSigned, keyAnswers } = await waitingForTheKeyOnTheComposer({ fails: (nth) => nth === 2 });
      await chooseCover(aPicture());
      await answer(2);
      fireEvent.click(await screen.findByTestId(/^reply-media-retry-/));
      await keyAnswers();
      await answer(3);
      await answer(4);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      press("reply-next");
      await screen.findByTestId("reply-seal");
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m4", "m3")));
    });

    it.each([
      ["its words changed", otherWords],
      ["its clip removed", () => void removeClip()],
    ])("a reply that is no longer the one confirmed is not signed as the key answers: %s", async (_, change) => {
      const { asked, onSigned, keyAnswers } = await waitingForTheKeyOnTheComposer();
      change();
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      press("reply-next");
      await screen.findByTestId("reply-seal");
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledOnce();
    });

    it("nor as the last upload lands, where the words changed after the key answered", async () => {
      const { answer, asked, keyAnswers } = await waitingForTheKeyOnTheComposer();
      await chooseCover(aPicture());
      await keyAnswers();
      await settle();
      otherWords();
      await answer(2);
      await answer(3);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      press("reply-next");
      await screen.findByTestId("reply-seal");
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    });

    it("control: with the clip landed and nothing changed, the press signs once as the key answers", async () => {
      const { sent, asked, sign, onSigned, keyAnswers } = await aLandedClip();
      await toSeal();
      press("reply-sign");
      await settle(250);
      expect(asked).not.toHaveBeenCalled();
      await keyAnswers();
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m1", null)));
      expect(sign).toHaveBeenCalledOnce();
      expect(sent).toHaveLength(1);
    });

    it("control: a press with nobody signed in is not held for the clip: it says that it did not send", async () => {
      const { sent, asked, keyAnswers } = await aLandedClip();
      await chooseCover(aPicture());
      await waitFor(() => expect(sent).toHaveLength(2));
      await toSeal();
      signOutInAnotherTab();
      press("reply-sign");
      await settle();
      await keyAnswers();
      expect(await screen.findByTestId("reply-transport-error")).toHaveTextContent("That didn't send. Try again.");
      expect(asked).not.toHaveBeenCalled();
    });
  });

  // THE NOTICE OF A SIGN-OUT CAN BE LOST, so the reader's return asks a waiting
  // press whether its account still stands (SignOutConfirm.md:73, :79).
  describe("a press that waits with no upload out, at the reader's return", () => {
    /** The session ended by another tab, and this tab is told nothing. */
    const signOutUntold = () => {
      window.localStorage.removeItem("cogra.refreshToken");
      window.localStorage.removeItem("cogra.activeAccount");
    };

    const RETURNS = [
      ["focus", () => window.dispatchEvent(new Event("focus"))],
      ["visibilitychange", () => document.dispatchEvent(new Event("visibilitychange"))],
      ["pageshow", () => window.dispatchEvent(new Event("pageshow"))],
    ] as const;

    /** Pressed while the clip's frames are still being read: no upload has begun. */
    async function heldBeforeAnyUpload() {
      const frames = gate();
      vi.mocked(captureFrames).mockImplementationOnce(async () => (await frames.passed, []));
      const { sent, answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      const onSigned = openReply();
      await pick(aClip());
      await toSeal();
      press("reply-sign");
      await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…"));
      expect(sent).toEqual([]);
      return { frames, sent, answer, asked, onSigned };
    }

    it.each(RETURNS)("is let go where its account was signed out unheard, and nothing is sent: %s", async (_, comesBack) => {
      const { frames, sent, answer, asked, onSigned } = await heldBeforeAnyUpload();
      signOutUntold();
      await frames.open();
      await settle(250);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
      act(() => void comesBack());
      await waitFor(() => expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment"));
      expect(screen.queryByTestId("reply-transport-error")).toBeNull();
      expect(sent).toEqual([]);
      // Its account signs in again: the clip goes up, and the press stays gone.
      switchInAnotherTab(A);
      await answer(1);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(onSigned).not.toHaveBeenCalled();
    });

    it("so is one that waits for the key's read", async () => {
      const { asked, onSigned, keyAnswers } = await aLandedClip();
      await toSeal();
      press("reply-sign");
      signOutUntold();
      act(() => void window.dispatchEvent(new Event("focus")));
      writeFromAnotherTab(A);
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(onSigned).not.toHaveBeenCalled();
    });

    it.each(RETURNS)("control: with its own account active it stands, and signs once: %s", async (_, comesBack) => {
      const { frames, sent, answer, asked, onSigned } = await heldBeforeAnyUpload();
      act(() => void comesBack());
      await settle(250);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
      await frames.open();
      await answer(1);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m1", null)));
      expect(sent).toHaveLength(1);
    });
  });

  describe("two covers chosen, the first one's bytes read last", () => {
    it.each([
      ["a second picture", () => chooseCover(aPicture())],
      [
        "a frame of the clip",
        async () => {
          fireEvent.click(await screen.findByTestId("reply-cover-frame-0"));
          await settle();
        },
      ],
    ])("the later choice stands, and is what a held press signs: %s", async (_, chooseTheSecond) => {
      vi.mocked(captureFrames).mockImplementationOnce(async () => [FRAME]);
      const reading = gate();
      const { sent, answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      const onSigned = openReply();
      await pick(aClip());
      await answer(1);
      await chooseCover(aSlowPicture(reading));
      await chooseTheSecond();
      await waitFor(() => expect(sent).toHaveLength(2));
      await toSeal();
      press("reply-sign");
      await reading.open();
      await settle(250);
      expect(sent).toHaveLength(2);
      await answer(2);
      await answer(3);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
      expect(sent).toHaveLength(3);
    });
  });

  /** The reply on its seal with its clip on its way, the key known. */
  async function aClipOnItsWay() {
    const { sent, answer } = uploadsInHand();
    const asked = vi.fn();
    prepares({ asked });
    const sign = vi.fn(async () => done);
    const onSigned = openReply({ signer: { sign } });
    await pick(aClip());
    await waitFor(() => expect(sent).toHaveLength(1));
    await toSeal();
    await settle();
    return { sent, answer, asked, sign, onSigned };
  }

  /** The browser's own Back, off the seal onto the words. */
  async function browserBack() {
    act(() => window.history.back());
    await screen.findByTestId("reply-words");
  }

  const nextToTheSeal = async () => {
    press("reply-next");
    await screen.findByTestId("reply-seal");
  };

  // THE BROWSER'S BACK LETS A WAITING PRESS GO (ReplySealUploading.md, jakob
  // 2026-12-30): the uploads go on, nothing is said, and nothing is signed
  // until Sign comment is pressed again.
  describe("the browser's Back while a press waits", () => {
    it("held for the uploads: the clip still lands, nothing is signed, and the next press signs once", async () => {
      const { sent, answer, asked, sign, onSigned } = await aClipOnItsWay();
      press("reply-sign");
      await browserBack();
      await answer(1);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      await nextToTheSeal();
      await theCountEnds();
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      expect(screen.queryByTestId("reply-transport-error")).toBeNull();
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m1", null)));
      expect(sign).toHaveBeenCalledOnce();
      expect(sent).toHaveLength(1);
    });

    it("waiting for the key's read: nothing is signed as the key answers", async () => {
      const { asked, onSigned, keyAnswers } = await aLandedClip();
      await toSeal();
      press("reply-sign");
      await browserBack();
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(onSigned).not.toHaveBeenCalled();
    });

    it("waiting for both: words changed after it are not signed as the clip lands and the key answers, and the next press signs them", async () => {
      const { answer, asked, sign, onSigned, keyAnswers } = await aLandedClip({ landed: false });
      await toSeal();
      press("reply-sign");
      await browserBack();
      otherWords();
      await answer(1);
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      await nextToTheSeal();
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ content: "Other words.", ...attached("m1", null) }),
      );
      expect(sign).toHaveBeenCalledOnce();
    });

    it("the browser's Forward onto the seal does not bring the press back", async () => {
      const { answer, asked, onSigned } = await aClipOnItsWay();
      press("reply-sign");
      await browserBack();
      act(() => window.history.forward());
      await screen.findByTestId("reply-seal");
      await settle(300);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      await answer(1);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledOnce();
    });

    it.each(["reply-back", "header-back"])(
      "control: the seal's own way out keeps the press, and it signs as the clip lands: %s",
      async (wayOut) => {
        const { answer, asked, sign, onSigned } = await aClipOnItsWay();
        press("reply-sign");
        press(wayOut);
        await screen.findByTestId("reply-words");
        await answer(1);
        await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
        expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m1", null)));
        expect(sign).toHaveBeenCalledOnce();
      },
    );

    it("control: a request already out is not touched: the reply is signed once", async () => {
      const out = gate();
      const asked = vi.fn();
      prepares({ before: () => out.passed, asked });
      const sign = vi.fn(async () => done);
      const onSigned = openReply({ signer: { sign } });
      await toSeal();
      press("reply-sign");
      await waitFor(() => expect(asked).toHaveBeenCalledOnce());
      await browserBack();
      await out.open();
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledOnce();
      expect(sign).toHaveBeenCalledOnce();
    });
  });

  // THE KEY'S READ IS PART OF THE SIGNING'S WAIT (SealSigning.md): the rows
  // refuse from the press, and both marks count from it.
  describe("the seal while a press waits for the key's read", () => {
    const DOORS = [
      "reply-open-license",
      "reply-open-stance",
      "reply-open-sensitive",
      "reply-open-tags",
      "reply-open-references",
      "reply-back",
      "header-back",
    ] as const;

    /** Whether the seal stands with nothing opened over it or in its place. */
    const theSealStands = () =>
      screen.queryByTestId("reply-seal") !== null && document.querySelector("dialog[open]") === null;

    it.each(DOORS)("refuses a press from the press itself: %s", async (door) => {
      await aLandedClip();
      await toSeal();
      press("reply-sign");
      press(door);
      expect(theSealStands()).toBe(true);
    });

    it.each(DOORS)("control: answers before any press: %s", async (door) => {
      await aLandedClip();
      await toSeal();
      press(door);
      expect(theSealStands()).toBe(false);
    });

    it("the commit reads its in-flight label past 200ms, never at once, and signs once as the key answers", async () => {
      const { asked, sign, onSigned, keyAnswers } = await aLandedClip();
      await toSeal();
      press("reply-sign");
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      await settle(300);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
      press("reply-sign");
      press("header-leave");
      expect(screen.getByTestId("reply-discard-confirm")).not.toHaveAttribute("open");
      await keyAnswers();
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledOnce();
      expect(sign).toHaveBeenCalledOnce();
    });
  });

  // WHAT A PRESS CONFIRMED IS THE REPLY AS IT STOOD AT THE PRESS: the seal's
  // own Back keeps the press, and the words stand open behind it.
  describe("a reply changed under a press that the seal's own Back kept", () => {
    it("is not signed, held for the uploads alone", async () => {
      const { answer, asked } = await aClipOnItsWay();
      press("reply-sign");
      press("reply-back");
      await screen.findByTestId("reply-words");
      otherWords();
      await answer(1);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      await nextToTheSeal();
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    });

    it("nor held for the uploads and then for the key's read, the words changed before the clip landed", async () => {
      const { answer, asked, keyAnswers } = await aLandedClip({ landed: false });
      await toSeal();
      press("reply-sign");
      press("reply-back");
      await screen.findByTestId("reply-words");
      otherWords();
      await answer(1);
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
    });

    it("control: a picture picked before the press and still being read then is part of it: the reply is signed with both", async () => {
      const reading = gate();
      const { sent, answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      const onSigned = openReply();
      await pick(aPicture());
      await waitFor(() => expect(sent).toHaveLength(1));
      await pick(aSlowPicture(reading));
      await toSeal();
      await settle();
      press("reply-sign");
      await reading.open();
      await answer(2);
      await answer(1);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          attachments: [expect.objectContaining({ mediaId: "m1" }), expect.objectContaining({ mediaId: "m2" })],
        }),
      );
    });
  });

  // A FILE THAT JOINS WHERE THE SEAL SHOWED NO UPLOAD was not confirmed: the
  // press goes, whatever it waits for by then, and nothing is said.
  describe("a file picked before the press that joins while no upload holds it", () => {
    /** The reply with nothing picked yet, the key's read out. */
    function theKeyOut() {
      const identity = fakeIdentityStore({ keyOnDevice: true });
      const key = holdKeyRead(identity);
      const account = accountRead(() => "MEMBER");
      server.use(account.handler);
      const { sent, answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      openReply({ identity });
      const keyAnswers = async () => {
        await act(() => key.answer());
        await waitFor(() => expect(account.asked).toHaveLength(1));
        await settle();
      };
      return { sent, answer, asked, keyAnswers };
    }

    /** A clip whose screening ends only once `reading` lets it. */
    function aSlowClip(reading: { passed: Promise<void> }) {
      vi.mocked(clipOutlook).mockImplementationOnce(async () => {
        await reading.passed;
        return "as-picked";
      });
      return aClip();
    }

    it.each([
      ["a picture", aSlowPicture],
      ["a clip", aSlowClip],
    ])("waiting for the key's read alone, nothing is signed: %s", async (_, late) => {
      const reading = gate();
      const { answer, asked, keyAnswers } = theKeyOut();
      await pick(late(reading));
      await toSeal();
      press("reply-sign");
      await reading.open();
      await settle();
      await keyAnswers();
      await answer(1);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      expect(screen.queryByTestId("reply-transport-error")).toBeNull();
    });

    it("held for the uploads and then waiting for the key's read, nothing is signed", async () => {
      const reading = gate();
      const { sent, answer, asked, keyAnswers } = theKeyOut();
      await pick(aPicture());
      await waitFor(() => expect(sent).toHaveLength(1));
      await pick(aSlowPicture(reading));
      await toSeal();
      press("reply-sign");
      await answer(1);
      await reading.open();
      await settle();
      await answer(2);
      await keyAnswers();
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
    });
  });

  // THE SEAL NEVER READS AS SIGNING FOR A PRESS THAT CAN NO LONGER SIGN.
  describe("the seal after a reply changed under its press", () => {
    it("rests at once, held for the uploads: the next press signs what stands then, once", async () => {
      const { answer, asked, sign, onSigned } = await aClipOnItsWay();
      press("reply-sign");
      press("reply-back");
      await screen.findByTestId("reply-words");
      otherWords();
      await nextToTheSeal();
      await settle(300);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      expect(screen.queryByTestId("reply-transport-error")).toBeNull();
      press("reply-sign");
      await answer(1);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ content: "Other words.", ...attached("m1", null) }),
      );
      expect(sign).toHaveBeenCalledOnce();
    });

    it("rests at once, waiting for the key's read: its rows answer again", async () => {
      await waitingForTheKeyOnTheComposer();
      otherWords();
      await nextToTheSeal();
      await settle(300);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Sign comment");
      press("reply-open-license");
      expect(document.querySelector("dialog[open]")).not.toBeNull();
    });

    it("control: a reply that did not change keeps its press, the seal reads as it signs, and it signs once", async () => {
      const { answer, asked, onSigned } = await aClipOnItsWay();
      press("reply-sign");
      press("reply-back");
      await screen.findByTestId("reply-words");
      await nextToTheSeal();
      await settle(300);
      expect(screen.getByTestId("reply-sign")).toHaveTextContent("Signing comment…");
      await answer(1);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledOnce();
    });

    it("control: words changed once the request is out do not touch it: the reply is signed once, as it was sent", async () => {
      const out = gate();
      const asked = vi.fn();
      prepares({ before: () => out.passed, asked });
      const sign = vi.fn(async () => done);
      const onSigned = openReply({ signer: { sign } });
      await toSeal();
      press("reply-sign");
      await waitFor(() => expect(asked).toHaveBeenCalledOnce());
      await browserBack();
      otherWords();
      await out.open();
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ content: "Words of the first account." }),
      );
      expect(sign).toHaveBeenCalledOnce();
    });
  });

  describe("a cover picture still being read at the press", () => {
    /** A picture whose bytes turn out not to be readable, once `reading` lets them. */
    function anUnreadablePicture(reading: { passed: Promise<void> }) {
      const face = aPicture();
      Object.defineProperty(face, "arrayBuffer", {
        value: async () => {
          await reading.passed;
          throw new Error("the file is gone");
        },
      });
      return face;
    }

    /** The clip landed as `m1`, its new cover still being read, the seal open. */
    async function aCoverBeingRead(face: File) {
      const { sent, answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      const onSigned = openReply();
      await pick(aClip());
      await answer(1);
      await chooseCover(face);
      await toSeal();
      await settle();
      return { sent, answer, asked, onSigned };
    }

    it.each([
      ["read at last", aSlowPicture],
      ["its read failing, so the file itself goes up", anUnreadablePicture],
    ])("the press waits for it and for its upload, and signs with it: %s", async (_, picture) => {
      const reading = gate();
      const { sent, answer, asked, onSigned } = await aCoverBeingRead(picture(reading));
      press("reply-sign");
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
      expect(screen.getByTestId("reply-seal-blocked")).toHaveTextContent(
        "Uploading 0 of 1 — signing waits for the video.",
      );
      await reading.open();
      await answer(2);
      expect(asked).not.toHaveBeenCalled();
      await answer(3);
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m3", "m2")));
      expect(sent).toHaveLength(3);
    });

    it("the browser's Back lets that press go too, and the cover still goes up", async () => {
      const reading = gate();
      const { answer, asked } = await aCoverBeingRead(aSlowPicture(reading));
      press("reply-sign");
      await browserBack();
      await reading.open();
      await answer(2);
      await answer(3);
      await settle(400);
      expect(asked).not.toHaveBeenCalled();
    });

    it("control: a read whose clip was replaced is not waited for", async () => {
      const { answer } = uploadsInHand();
      const asked = vi.fn();
      prepares({ asked });
      const onSigned = openReply();
      await pick(aClip());
      await answer(1);
      await chooseCover(aSlowPicture(gate()));
      removeClip();
      await pick(aClip());
      await answer(2);
      await toSeal();
      await theCountEnds();
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(asked).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(attached("m2", null)));
    });
  });
});
