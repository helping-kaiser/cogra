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
function openReply({ signer = {}, identity = fakeIdentityStore({ keyOnDevice: true }), onLeave = vi.fn() }: {
  signer?: Partial<WriteSigner>;
  identity?: IdentityStore;
  onLeave?: () => void;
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

  it("a picture whose upload starts after the change is not sent as the second account's", async () => {
    const sentAs = uploads();
    openReply();
    switchInAnotherTab(B);
    await pick(aPicture());
    await settle(250);
    expect(sentAs).toEqual([]);
    expect(screen.queryByTestId(/^reply-media-error-/)).toBeNull();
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
      const { askedAs, sign, signAgain, onSigned } = await takenUnderB(change);
      press("reply-sign");
      await waitFor(() => expect(onSigned).toHaveBeenCalledWith("comment-9"));
      expect(signAgain).not.toHaveBeenCalled();
      expect(onSigned).toHaveBeenCalledOnce();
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
