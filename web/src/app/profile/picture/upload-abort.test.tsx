// THE PICTURE'S OWN FLOW ABORTS AN UPLOAD NOTHING WAITS ON (jakob 2026-12-22:
// the profile edit's rule, ProfileEdit.md:119, "there too"): leaving the flow,
// or a newer framed picture, ends the request itself, and no late answer of it
// reaches the screen. A pressed change is the exception: it goes on when its
// seal closes (AvatarSeal.md:73), and its upload with it.
//
// The requests are scripted (`fake-xhr.ts`), so a test says when an upload
// answers and reads whether it was aborted.

import { createHash } from "node:crypto";

import type { ComponentProps } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDefaultXhrForTests } from "@/lib/api/bounded-fetch";
import type { IdentityStore } from "@/lib/identity/store";
import { holdPicture, releaseHeldPicture } from "@/lib/profile/held-picture";
import { resetProfileChangeForTests } from "@/lib/profile/profile-change";
import { resetSignedProfileForTests } from "@/lib/profile/signed-profile";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { FakeXhr } from "@/test/fake-xhr";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { AvatarFlowScreen } from "./avatar-flow-screen";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

// Next's own link needs its running router: a plain click here is a client
// navigation, which is when Next calls `onNavigate`.
vi.mock("next/link", () => ({
  default: ({ onNavigate, children, ...anchor }: ComponentProps<"a"> & { onNavigate?: () => void }) => (
    <a
      {...anchor}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
      }}
    >
      {children}
    </a>
  ),
}));

const server = startMswServer();

/** What the stubbed canvas encodes to: eight zero bytes, and their digest. */
const ENCODED = new Uint8Array(8);
const ENCODED_DIGEST = createHash("sha256").update(ENCODED).digest("hex");

const SESSION = { accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" };

function myProfileHandler() {
  const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
  return gqlLink.query("MyProfile", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "ada",
          displayName: text("Ada"),
          bio: text("Old bio"),
          websiteUrl: text(null),
          avatar: null,
        },
      },
    }),
  );
}

/** Collects the picture each preparation names. */
function preparing(named: unknown[]) {
  return gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
    named.push((variables as { input: { avatarMediaId?: string } }).input.avatarMediaId);
    return HttpResponse.json({
      data: {
        prepareProfileUpdate: {
          __typename: "PreparePayload",
          writes: [
            {
              __typename: "PreparedWrite",
              id: "w1",
              family: "REGISTRATION",
              canonicalProposal: "cHJvcG9zYWw=",
              gcAfterEpochs: 8,
            },
          ],
          userErrors: [],
        },
      },
    });
  });
}

/** The server's answer to an upload it took, as asset `id`. */
function uploaded(id: string): string {
  return JSON.stringify({
    data: {
      uploadMedia: {
        __typename: "UploadMediaPayload",
        media: {
          __typename: "MediaAttachment",
          id,
          url: `https://media.test/${id}.webp`,
          altText: null,
          status: "NORMAL",
          mimeType: "image/webp",
          options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
          coverMedia: null,
          coverTaken: false,
          state: "READY",
          failureReason: null,
          digest: ENCODED_DIGEST,
          uploadDigest: ENCODED_DIGEST,
        },
        userErrors: [],
      },
    },
  });
}

/** The server's refusal of an upload. */
const REFUSED = JSON.stringify({
  data: {
    uploadMedia: {
      __typename: "UploadMediaPayload",
      media: null,
      userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "no", field: ["file"] }],
    },
  },
});

/** jsdom has no canvas and no WebP encoder; `held`, the encode waits for its release. */
function installEncoder({ held = false }: { held?: boolean } = {}) {
  let release: () => void = () => {};
  const gate = held ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  const encoding = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1200, height: 1200, close: () => {} })),
  );
  class Canvas {
    constructor(
      public width: number,
      public height: number,
    ) {}
    getContext() {
      return { drawImage: () => {} };
    }
    async convertToBlob({ type }: { type: string }) {
      encoding();
      await gate;
      return new Blob([ENCODED as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  return { release: () => release(), encoding };
}

/** The nth upload, once its bytes are on their way. */
async function upload(nth: number): Promise<FakeXhr> {
  await waitFor(() => expect(FakeXhr.made[nth]?.sends).toBe(1));
  return FakeXhr.made[nth];
}

/** Turns enough for a request's answer to reach the screen, were it still heard. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

/** The flow on the badge's pick, its crop open. */
async function renderFlow(identity: IdentityStore = fakeIdentityStore({ keyOnDevice: true })) {
  holdPicture(new File([new Uint8Array([1, 2, 3])], "face.jpg", { type: "image/jpeg" }));
  const store = createTokenStore();
  store.save(SESSION);
  const signer = fakeWriteSigner();
  const view = renderWithProviders(<AvatarFlowScreen store={identity} />, { store, writeSigner: signer });
  await screen.findByTestId("avatarCrop.next");
  return { ...view, signer };
}

/** The crop's Next: the seal opens over the running upload. */
async function next() {
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("avatar-seal");
}

const gate = () => screen.queryByTestId("avatarSeal.gate");
const sign = () => fireEvent.click(screen.getByTestId("avatar-seal-sign"));

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  releaseHeldPicture();
  resetProfileChangeForTests();
  resetSignedProfileForTests();
  tokenStore.save(SESSION);
  FakeXhr.reset();
  setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
});

afterEach(() => {
  tokenStore.clear();
  vi.unstubAllGlobals();
});

describe("a running upload nothing waits on any more", () => {
  it("is aborted when the flow is left from the seal, and its late answer changes nothing", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    expect(running.aborted).toBe(false);

    fireEvent.click(screen.getByLabelText("Leave"));
    unmount();
    expect(running.aborted).toBe(true);
    running.answer(200, uploaded("m-late"));
    await settle();
    expect(named).toEqual([]);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(FakeXhr.made).toHaveLength(1);
  });

  it("is aborted when the flow is left after a press another account made on the seal", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount } = await renderFlow();
    await next();
    const running = await upload(0);
    tokenStore.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "u2" });
    sign();
    await screen.findByTestId("avatar-seal-retry");
    fireEvent.click(screen.getByLabelText("Leave"));
    unmount();
    expect(running.aborted).toBe(true);
    expect(named).toEqual([]);
  });

  it("runs on through the seal's step back to the crop, and is aborted when the crop is left", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow();
    await next();
    const running = await upload(0);

    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    await screen.findByTestId("avatarCrop.next");
    await settle();
    expect(running.aborted).toBe(false);

    fireEvent.click(screen.getByLabelText("Back to your profile"));
    unmount();
    expect(running.aborted).toBe(true);
  });

  it("is aborted by a newer framed picture's upload, and its late answer never speaks for the newer one", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    await renderFlow();
    await next();
    const older = await upload(0);
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    await next();
    const newer = await upload(1);
    expect(older.aborted).toBe(true);
    expect(newer.aborted).toBe(false);

    older.answer(200, REFUSED);
    await settle();
    expect(gate()).toHaveAttribute("data-testid-key", "uploading");
    sign();
    await settle();
    expect(named).toEqual([]);
    newer.answer(200, uploaded("m-new"));
    await waitFor(() => expect(named).toEqual(["m-new"]));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  });

  it("is never sent when the flow is left while the picture is still being encoded", async () => {
    const encoder = installEncoder({ held: true });
    server.use(myProfileHandler());
    const { unmount } = await renderFlow();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());

    unmount();
    encoder.release();
    await settle();
    expect(FakeXhr.made.filter((xhr) => xhr.sends > 0)).toEqual([]);
  });

  it("is aborted on leaving after a press that signed nothing, the key not being here", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow(fakeIdentityStore({ keyOnDevice: false }));
    await next();
    const running = await upload(0);
    sign();
    await screen.findByTestId("avatar-seal-key-absent");

    unmount();
    expect(running.aborted).toBe(true);
  });

  it("avatar_seal_md_69_runs_on_when_restore_the_key_takes_the_reader_off_the_flow", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = await renderFlow(fakeIdentityStore({ keyOnDevice: false }));
    await next();
    const running = await upload(0);
    sign();
    fireEvent.click(await screen.findByTestId("avatar-seal-restore"));

    unmount();
    await settle();
    expect(running.aborted).toBe(false);
  });
});

describe("a pressed change's upload (AvatarSeal.md:73)", () => {
  it("goes on when the seal closes and the flow is gone, and the change is signed", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    sign();
    await waitFor(() => expect(screen.getByTestId("avatar-seal-back")).toHaveTextContent("Close"));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });

  it("goes on when the flow is gone in the same moment as the press", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = await renderFlow();
    await next();
    const running = await upload(0);
    sign();
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });
});
