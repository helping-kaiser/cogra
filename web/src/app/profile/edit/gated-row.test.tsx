// THE GATED EDIT CLOSED WHILE ITS PICTURE GOES UP, and the row it leaves on
// `Didn't sign` (ProfileEditSeal.md:21, :23, :83-85; SigningAfterClose.md:51,
// :61; DidntSign.md:33, :53, :77). The rule its Retry meets: it signs exactly
// what was pressed, the fields AND the picture, or the row has no Retry. So
// the row keeps the fields as pressed with the bytes of the attempt the press
// waits on, and nothing at all before those bytes are held.

import { createHash } from "node:crypto";

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetDidntSignRetryForTests } from "@/lib/didnt-sign/retry";
import { listDidntSignRows, reloadDidntSignForTests, resolveDidntSignInFlight, type DidntSignRow } from "@/lib/didnt-sign/rows";
import {
  PROFILE_EDIT_FEEDER,
  PROFILE_EDIT_KEPT_VERSION,
  profileChangeRowsSettledForTests,
  resetProfileChangeForTests,
} from "@/lib/profile/profile-change";
import { keptEditOf } from "@/lib/profile/profile-change-feeder";
import { resetSignedProfileForTests } from "@/lib/profile/signed-profile";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";

import { ProfileEditScreen } from "./profile-edit-screen";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

const server = startMswServer();

/** What the stubbed canvas encodes to: eight zero bytes, and their digest. */
const ENCODED = new Uint8Array(8);
const ENCODED_DIGEST = createHash("sha256").update(ENCODED).digest("hex");

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
  return store;
}

function myProfileHandler() {
  return gqlLink.query("MyProfile", () =>
    HttpResponse.json({
      data: {
        me: {
          __typename: "User",
          id: "u1",
          handle: "ada",
          displayName: { __typename: "ModeratedText", value: "Ada", status: "NORMAL" },
          bio: { __typename: "ModeratedText", value: "Old bio", status: "NORMAL" },
          websiteUrl: { __typename: "ModeratedText", value: null, status: "NORMAL" },
          avatar: null,
        },
      },
    }),
  );
}

type How = "up" | "fail" | "limit" | "refuse";

/** An upload that answers only when the test says how. */
function heldUpload(id: string) {
  const waiting: ((how: How) => void)[] = [];
  const calls = { count: 0 };
  const handler = gqlLink.mutation("UploadMedia", async () => {
    calls.count += 1;
    const how = await new Promise<How>((resolve) => waiting.push(resolve));
    if (how === "fail") return HttpResponse.error();
    if (how === "limit" || how === "refuse") {
      const code = how === "refuse" ? "BAD_INPUT" : "RATE_LIMITED";
      return HttpResponse.json({
        data: {
          uploadMedia: {
            __typename: "UploadMediaPayload",
            media: null,
            userErrors: [{ __typename: "UserError", code, message: "no", field: how === "refuse" ? ["file"] : null }],
          },
        },
      });
    }
    return HttpResponse.json({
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
  });
  const answer = async (how: How) => {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    waiting.shift()!(how);
  };
  return { handler, calls, answer };
}

/** A preparation refused with `errors`, or one that never reaches the server. */
function prepareAnswering(answer: "unreachable" | { code: string; field: string[] | null }[], calls: { count: number }) {
  return gqlLink.mutation("PrepareProfileUpdate", () => {
    calls.count += 1;
    if (answer === "unreachable") return HttpResponse.error();
    return HttpResponse.json({
      data: {
        prepareProfileUpdate: {
          __typename: "PreparePayload",
          writes: null,
          userErrors: answer.map((error) => ({ __typename: "UserError", message: "no", ...error })),
        },
      },
    });
  });
}

/**
 * jsdom has no canvas and no WebP encoder, so the encode is stubbed whole;
 * `held`, the encode answers only once the test releases it.
 */
function installEncoder({ held = false }: { held?: boolean } = {}) {
  let release: () => void = () => {};
  const gate = held ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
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
      await gate;
      return new Blob([ENCODED as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
  return { release: () => release() };
}

function pickFace() {
  return new File([new Uint8Array([1, 2, 3]) as BlobPart], "face.jpg", { type: "image/jpeg" });
}

/**
 * The edit with a new name typed and a new picture picked, Save pressed while
 * the picture goes up, Sign the change pressed and the seal closed at once.
 */
async function pressAndClose(upload: ReturnType<typeof heldUpload>, { framed = true, extra = [] as Parameters<typeof server.use> } = {}) {
  server.use(myProfileHandler(), upload.handler, ...extra);
  const signer = fakeWriteSigner();
  renderWithProviders(<ProfileEditScreen store={fakeIdentityStore({ keyOnDevice: true })} />, {
    store: signedInStore(),
    writeSigner: signer,
  });
  const name = (await screen.findByTestId("profile-edit-display-name")) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "CoGra" } });
  fireEvent.change(await screen.findByTestId("profile-edit-avatar-input"), { target: { files: [pickFace()] } });
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("profile-edit");
  if (framed) await waitFor(() => expect(upload.calls.count).toBe(1));
  fireEvent.click(screen.getByTestId("profileEdit.save"));
  await screen.findByTestId("profileEditSeal.gate");
  fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
  await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
  fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  return { signer };
}

/** The account's one row, once the closed change has ended. */
async function theRow(): Promise<DidntSignRow> {
  let rows: DidntSignRow[] = [];
  await waitFor(async () => {
    await profileChangeRowsSettledForTests();
    rows = await listDidntSignRows("u1");
    expect(rows).toHaveLength(1);
  });
  return rows[0];
}

/** The fields exactly as the press sent them: the typed name, the standing bio, no website. */
const PRESSED = { displayName: "CoGra", bio: "Old bio", websiteUrl: null };

function expectKeptEdit(row: DidntSignRow, asset: unknown) {
  expect(row.retry.kind).toBe("unstaged");
  if (row.retry.kind !== "unstaged") return;
  expect(row.retry.payload.feeder).toBe(PROFILE_EDIT_FEEDER);
  expect(row.retry.payload.version).toBe(PROFILE_EDIT_KEPT_VERSION);
  const kept = keptEditOf(row);
  expect(kept).not.toBeNull();
  expect(kept?.fields).toEqual(PRESSED);
  expect(Array.from(new Uint8Array(kept?.bytes ?? new ArrayBuffer(1)))).toEqual(Array.from(ENCODED));
  expect(kept?.uploadDigest).toBe(ENCODED_DIGEST);
  expect(kept?.profileNode).toBe("u1");
  expect(kept?.asset ?? null).toEqual(asset);
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  resetSignedProfileForTests();
  // The store reads the tab's active account from the app's own token store.
  tokenStore.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
});

afterEach(() => {
  resetProfileChangeForTests();
  resetDidntSignRetryForTests();
  tokenStore.clear();
  vi.unstubAllGlobals();
});

describe("the gated edit closed while its picture goes up", () => {
  it("didntsign_md_77_gated_edit_closed_limited_keeps_fields_and_bytes", async () => {
    installEncoder();
    const upload = heldUpload("m-9");
    const { signer } = await pressAndClose(upload);
    await upload.answer("limit");
    const row = await theRow();
    expect(row.state).toBe("uploadLimited");
    expectKeptEdit(row, null);
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("didntsign_md_33_gated_edit_closed_failed_upload_has_retry", async () => {
    installEncoder();
    const upload = heldUpload("m-9");
    await pressAndClose(upload);
    await upload.answer("fail");
    const row = await theRow();
    expect(row.state).toBe("failed");
    expectKeptEdit(row, null);
  });

  it("didntsign_md_53_gated_edit_closed_refused_no_retry", async () => {
    installEncoder();
    const upload = heldUpload("m-9");
    await pressAndClose(upload);
    await upload.answer("refuse");
    const row = await theRow();
    expect(row.state).toBe("pictureRefused");
    expect(row.retry).toEqual({ kind: "none" });
  });

  it("gated_edit_closed_after_upload_keeps_asset: a prepare with no answer leaves the asset on the row", async () => {
    installEncoder();
    const upload = heldUpload("m-9");
    const prepared = { count: 0 };
    const { signer } = await pressAndClose(upload, { extra: [prepareAnswering("unreachable", prepared)] });
    await upload.answer("up");
    const row = await theRow();
    expect(row.state).toBe("failed");
    expect(prepared.count).toBe(1);
    expectKeptEdit(row, { mediaId: "m-9", url: "https://media.test/m-9.webp", digest: ENCODED_DIGEST, mime: "image/webp" });
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // ProfileEditSeal.md:85 + DidntSign.md:33 (option (i), granted 2026-12-20):
  // a closed change refused for its input stands as any failure does, its
  // Retry the same change prepared again.
  it("profile_edit_seal_md_85_a_closed_reserved_name_row_keeps_the_whole_change_with_retry", async () => {
    installEncoder();
    const upload = heldUpload("m-9");
    const prepared = { count: 0 };
    await pressAndClose(upload, {
      extra: [prepareAnswering([{ code: "DISPLAY_NAME_RESERVED", field: ["displayName"] }], prepared)],
    });
    await upload.answer("up");
    const row = await theRow();
    expect(row.state).toBe("failed");
    expectKeptEdit(row, { mediaId: "m-9", url: "https://media.test/m-9.webp", digest: ENCODED_DIGEST, mime: "image/webp" });
  });

  // THE ORCHESTRATOR'S RULE: closed before its picture's bytes are held, the
  // change keeps nothing and its row has no Retry — never one that signs the
  // fields alone. The tab ends here, so the next load meets the entry Close
  // wrote down.
  it("gated_edit_closed_before_framing_has_no_retry_and_keeps_nothing", async () => {
    installEncoder({ held: true });
    const upload = heldUpload("m-9");
    await pressAndClose(upload, { framed: false });
    await profileChangeRowsSettledForTests();
    expect(upload.calls.count).toBe(0);
    reloadDidntSignForTests();
    await resolveDidntSignInFlight("u1", async () => "open");
    const rows = await listDidntSignRows("u1");
    expect(rows).toHaveLength(1);
    expect(rows[0].retry).toEqual({ kind: "none" });
  });
});
