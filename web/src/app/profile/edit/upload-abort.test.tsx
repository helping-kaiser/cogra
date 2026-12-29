// THE NEW PICTURE'S UPLOAD IS ABORTED ONCE NOTHING WAITS ON IT
// (ProfileEdit.md:119): leaving the edit, Undo, or a newer picture ends the
// request itself, and no late answer of it reaches the screen. A pressed
// change is the exception: it goes on when its seal closes
// (ProfileEditSeal.md:41), and its upload with it.
//
// The requests are scripted (`fake-xhr.ts`), so a test says when an upload
// answers and reads whether it was aborted.

import { createHash } from "node:crypto";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDefaultXhrForTests } from "@/lib/api/bounded-fetch";
import type { IdentityStore } from "@/lib/identity/store";
import { resetSignedProfileForTests } from "@/lib/profile/signed-profile";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { FakeXhr } from "@/test/fake-xhr";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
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

/** The server's refusal of an upload whose session has ended. */
const UPLOAD_UNAUTHENTICATED = JSON.stringify({
  data: {
    uploadMedia: {
      __typename: "UploadMediaPayload",
      media: null,
      userErrors: [{ __typename: "UserError", code: "UNAUTHENTICATED", message: "no", field: null }],
    },
  },
});

/** Refreshes the session of whichever account is active by then. */
function refreshing() {
  const calls = { count: 0 };
  const handler = gqlLink.mutation("RefreshSession", () => {
    calls.count += 1;
    const id = tokenStore.activeAccountId()!;
    const pair = { accessToken: `access-${id}-fresh`, refreshToken: `refresh-${id}-fresh` };
    const auth = { __typename: "AuthSession", ...pair, user: { __typename: "User", id, accountFreeze: null } };
    return HttpResponse.json({ data: { refreshSession: { __typename: "AuthPayload", auth, userErrors: [] } } });
  });
  return { handler, calls };
}

/** Preparations refused as UNAUTHENTICATED once `first` has run; counts what was sent. */
function preparingUnauthenticated(first: () => void) {
  const calls = { count: 0 };
  const handler = gqlLink.mutation("PrepareProfileUpdate", () => {
    calls.count += 1;
    first();
    const userErrors = [{ __typename: "UserError", code: "UNAUTHENTICATED", message: "no", field: null }];
    return HttpResponse.json({ data: { prepareProfileUpdate: { __typename: "PreparePayload", writes: null, userErrors } } });
  });
  return { handler, calls };
}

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

/** Change picture, a picture picked, its crop's Next: the edit is back holding it. */
async function pick() {
  fireEvent.change(await screen.findByTestId("profile-edit-avatar-input"), {
    target: { files: [new File([new Uint8Array([1, 2, 3])], "face.jpg", { type: "image/jpeg" })] },
  });
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("profile-edit");
}

/** The nth upload, once its bytes are on their way. */
async function upload(nth: number): Promise<FakeXhr> {
  await waitFor(() => expect(FakeXhr.made[nth]?.sends).toBe(1));
  return FakeXhr.made[nth];
}

/** Turns enough for a request's answer to reach the screen, were it still heard. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

function renderEdit(identity: IdentityStore = fakeIdentityStore({ keyOnDevice: true })) {
  const store = createTokenStore();
  store.save(SESSION);
  const signer = fakeWriteSigner();
  const view = renderWithProviders(<ProfileEditScreen store={identity} />, {
    store,
    writeSigner: signer,
  });
  return { ...view, signer };
}

const undo = () => fireEvent.click(screen.getByTestId("profileEdit.undo"));

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  resetSignedProfileForTests();
  tokenStore.save(SESSION);
  FakeXhr.reset();
  setDefaultXhrForTests(() => new FakeXhr() as unknown as XMLHttpRequest);
});

afterEach(() => {
  tokenStore.clear();
  vi.unstubAllGlobals();
});

describe("a running upload nothing waits on any more (ProfileEdit.md:119)", () => {
  it("profile_edit_md_119_undo_aborts_the_upload_and_its_late_answer_changes_nothing", async () => {
    installEncoder();
    server.use(myProfileHandler());
    renderEdit();
    await pick();
    const running = await upload(0);
    expect(running.aborted).toBe(false);

    undo();
    expect(running.aborted).toBe(true);
    running.answer(200, REFUSED);
    await settle();

    expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull();
    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent(/^Change picture$/);
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
  });

  it("profile_edit_md_119_a_newer_picture_aborts_the_older_upload_whose_late_answer_never_speaks_for_it", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    renderEdit();
    await pick();
    const older = await upload(0);
    await pick();
    const newer = await upload(1);
    expect(older.aborted).toBe(true);
    expect(newer.aborted).toBe(false);

    older.answer(200, uploaded("m-old"));
    await settle();
    // The newer picture still goes up: the seal's gate reads it, never the older answer.
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    expect(await screen.findByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "uploading");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    await settle();
    expect(named).toEqual([]);
    newer.answer(200, uploaded("m-new"));
    await waitFor(() => expect(named).toEqual(["m-new"]));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  });

  it.each([
    { way: "arrow", label: "Back to the edit" },
    { way: "X", label: "Leave" },
  ])("keeps the upload while a newer pick is only being framed, and when its crop is left by the $way", async ({ label }) => {
    installEncoder();
    server.use(myProfileHandler());
    renderEdit();
    await pick();
    const running = await upload(0);

    fireEvent.change(screen.getByTestId("profile-edit-avatar-input"), {
      target: { files: [new File([new Uint8Array([4])], "other.jpg", { type: "image/jpeg" })] },
    });
    await screen.findByTestId("avatarCrop.next");
    expect(running.aborted).toBe(false);
    fireEvent.click(screen.getByLabelText(label));
    await screen.findByTestId("profile-edit");
    // The earlier pick still stands on the edit.
    expect(screen.getByTestId("profileEdit.undo")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(running.aborted).toBe(false);
    expect(FakeXhr.made).toHaveLength(1);
  });

  it("profile_edit_md_119_leaving_the_edit_aborts_the_upload", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = renderEdit();
    await pick();
    const running = await upload(0);

    unmount();
    expect(running.aborted).toBe(true);
  });

  it("profile_edit_md_119_leaving_from_the_seal_before_the_press_aborts_the_upload", async () => {
    installEncoder();
    server.use(myProfileHandler());
    const { unmount } = renderEdit();
    await pick();
    const running = await upload(0);
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    // Back to the edit is not leaving it.
    fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
    await screen.findByTestId("profile-edit");
    expect(running.aborted).toBe(false);

    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    unmount();
    expect(running.aborted).toBe(true);
  });

  it("never sends a picture taken back while it was still being encoded", async () => {
    const encoder = installEncoder({ held: true });
    server.use(myProfileHandler());
    renderEdit();
    await pick();
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());

    undo();
    encoder.release();
    await settle();

    expect(FakeXhr.made.filter((xhr) => xhr.sends > 0)).toEqual([]);
    expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull();
  });
});

describe("a pressed change's upload (ProfileEditSeal.md:41)", () => {
  it("goes on when the seal closes and the edit is gone, and the change is signed", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = renderEdit();
    await pick();
    const running = await upload(0);
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
    await settle();
    fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });

  // ProfileEditSeal.md:41, :81: a pressed change goes on, whatever closes.
  it("goes on when the edit is gone in the same moment as the press", async () => {
    installEncoder();
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = renderEdit();
    await pick();
    const running = await upload(0);
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    unmount();

    expect(running.aborted).toBe(false);
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });

  it("goes on when the edit is gone while the picture is still being encoded", async () => {
    const encoder = installEncoder({ held: true });
    const named: unknown[] = [];
    server.use(myProfileHandler(), preparing(named));
    const { unmount, signer } = renderEdit();
    await pick();
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    unmount();
    encoder.release();
    (await upload(0)).answer(200, uploaded("m-9"));
    await waitFor(() => expect(named).toEqual(["m-9"]));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalled());
  });

  it("goes on in the same moment with no picture in the change", async () => {
    server.use(myProfileHandler(), preparing([]));
    const { unmount, signer } = renderEdit();
    await waitFor(() => expect(screen.getByTestId("profileEdit.name.input")).toHaveValue("Ada"));
    fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "Ada L" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    unmount();
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
  });
});

// THE PICTURE IS THE ACCOUNT'S THE EDIT WAS OPENED AS (SignOutConfirm.md:41,
// :43): its bytes never go up as another's, whichever control starts them.
describe("the account changes while the edit holds a new picture", () => {
  const becomes = (accountId: string) =>
    tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
  const awayAndBack = () => {
    becomes("u2");
    becomes("u1");
  };
  const moves = [
    ["to another account", () => becomes("u2")],
    ["away and back", awayAndBack],
  ] as const;
  const sent = () => FakeXhr.made.filter((xhr) => xhr.sends > 0).length;
  async function openEdit(store: IdentityStore = fakeIdentityStore({ keyOnDevice: true })) {
    server.use(myProfileHandler());
    const view = renderEdit(store);
    await waitFor(() => expect(screen.getByTestId("profileEdit.name.input")).toHaveValue("Ada"));
    return view;
  }

  it("a_picture_framed_after_a_switch_to_another_account_is_never_sent", async () => {
    installEncoder();
    await openEdit();
    act(() => becomes("u2"));
    await pick();
    await settle();
    expect(sent()).toBe(0);
    expect(screen.getByTestId("profileEdit.uploadError.message")).toHaveTextContent(/^One picture didn't upload\.$/);
  });

  // SignOutConfirm.md:75: its own account active again, the edit goes on.
  it("a_picture_framed_after_a_switch_away_and_back_goes_up_as_the_edits_own", async () => {
    installEncoder();
    await openEdit();
    act(awayAndBack);
    await pick();
    (await upload(0)).answer(200, uploaded("m-9"));
    await settle();
    expect(sent()).toBe(1);
    expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull();
  });

  it.each(moves)("a_switch_%s_while_the_picture_is_encoded_sends_nothing", async (_way, move) => {
    const encoder = installEncoder({ held: true });
    await openEdit();
    await pick();
    await waitFor(() => expect(encoder.encoding).toHaveBeenCalled());
    act(move);
    encoder.release();
    await settle();
    expect(sent()).toBe(0);
    expect(screen.getByTestId("profileEdit.uploadError")).toBeInTheDocument();
  });

  it("the_rows_retry_sends_nothing_after_a_switch", async () => {
    installEncoder();
    await openEdit();
    await pick();
    (await upload(0)).fail();
    const retry = await screen.findByTestId("profileEdit.uploadError.retry");
    act(() => becomes("u2"));
    fireEvent.click(retry);
    await settle();
    expect(sent()).toBe(1);
    expect(screen.getByTestId("profileEdit.uploadError")).toBeInTheDocument();
  });

  it("the_gates_retry_sends_nothing_after_a_switch", async () => {
    installEncoder();
    await openEdit();
    await pick();
    (await upload(0)).fail();
    await screen.findByTestId("profileEdit.uploadError");
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    const retry = await screen.findByTestId("profileEditSeal.gate.retry");
    act(() => becomes("u2"));
    fireEvent.click(retry);
    await settle();
    expect(sent()).toBe(1);
    expect(screen.getByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "upload-failed");
  });

  // A REFRESHED SESSION MAY BE ANOTHER ACCOUNT'S: nothing is sent again as it.
  it("an_upload_refused_as_unauthenticated_is_not_sent_again_as_another_account", async () => {
    installEncoder();
    const refresh = refreshing();
    server.use(refresh.handler);
    await openEdit();
    await pick();
    const running = await upload(0);
    act(() => becomes("u2"));
    running.answer(200, UPLOAD_UNAUTHENTICATED);
    await waitFor(() => expect(refresh.calls.count).toBe(1));
    expect(await screen.findByTestId("profileEdit.uploadError")).toBeInTheDocument();
    expect(sent()).toBe(1);
  });

  it("saves_prepare_refused_as_unauthenticated_is_not_sent_again_as_another_account", async () => {
    const refresh = refreshing();
    const prepare = preparingUnauthenticated(() => becomes("u2"));
    server.use(refresh.handler, prepare.handler);
    const { signer } = await openEdit();
    fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "Ada L" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await waitFor(() => expect(refresh.calls.count).toBe(1));
    expect(await screen.findByTestId("profile-edit-submit-transport")).toBeInTheDocument();
    expect(prepare.calls.count).toBe(1);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it("the_gated_press_s_prepare_refused_as_unauthenticated_is_not_sent_again_as_another_account", async () => {
    installEncoder();
    const refresh = refreshing();
    const prepare = preparingUnauthenticated(() => becomes("u2"));
    server.use(refresh.handler, prepare.handler);
    const { signer } = await openEdit();
    await pick();
    const running = await upload(0);
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    running.answer(200, uploaded("m-9"));
    await waitFor(() => expect(refresh.calls.count).toBe(1));
    expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
    expect(prepare.calls.count).toBe(1);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  /** The seal over a running upload, its press waiting on the key. */
  async function pressReadingTheKey() {
    installEncoder();
    const named: unknown[] = [];
    server.use(preparing(named));
    const store = fakeIdentityStore({ keyOnDevice: true });
    const view = await openEdit(store);
    await pick();
    const running = await upload(0);
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    const key = holdKeyRead(store);
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    await waitFor(() => expect(key.asked()).toBe(1));
    return { ...view, named, running, key };
  }

  it.each(moves)("a_switch_%s_while_the_press_reads_the_key_leaves_the_upload_the_edits", async (_way, move) => {
    const { unmount, signer, named, running, key } = await pressReadingTheKey();
    act(move);
    await act(() => key.answer());
    expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
    unmount();
    expect(running.aborted).toBe(true);
    expect(named).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });

  it("a_press_refused_after_the_edit_is_gone_aborts_the_upload_it_held_and_signs_nothing", async () => {
    const { unmount, signer, named, running, key } = await pressReadingTheKey();
    unmount();
    expect(running.aborted).toBe(false);
    awayAndBack();
    await act(() => key.answer());
    await settle();
    expect(running.aborted).toBe(true);
    expect(named).toEqual([]);
    expect(signer.sign).not.toHaveBeenCalled();
  });
});
