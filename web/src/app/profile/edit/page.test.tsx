import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listDidntSignRows } from "@/lib/didnt-sign/rows";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { fakeIdentityStore } from "@/test/identity";
import { stagedWriteState } from "@/test/staged-edits";
import { meAttachedElsewhere } from "@/test/invites";
import { settleReaderState } from "@/lib/session/reader-state";
import { ProfileEditScreen } from "./profile-edit-screen";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { NO_WORD_BACK_LINE } from "@/lib/ui/error-messages";
import { readSignedProfile, resetSignedProfileForTests } from "@/lib/profile/signed-profile";

/** The screen with the signing key on this browser. */
function ProfileEditPage() {
  return <ProfileEditScreen store={fakeIdentityStore({ keyOnDevice: true })} />;
}

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

const server = startMswServer();

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
  return store;
}

function asset(id: string) {
  return {
    __typename: "MediaAttachment",
    id,
    url: `https://media.test/${id}.webp`,
    altText: null,
    status: "NORMAL",
    options: { __typename: "MediaOptions", aspectRatio: "1:1" },
  };
}

function myProfileHandler({ avatar = null }: { avatar?: unknown } = {}) {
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
          avatar,
        },
      },
    }),
  );
}

/** Captures what the update actually carried, which is the whole question. */
function capturingUpdate(seen: { input?: Record<string, unknown> }) {
  return gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
    seen.input = (variables as { input: Record<string, unknown> }).input;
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

type Refusal = { readonly code: string; readonly message: string; readonly field: readonly string[] | null };

/** The server's answer for a reserved display name (`crates/api/src/reserved.rs`). */
const reservedName: Refusal = {
  code: "DISPLAY_NAME_RESERVED",
  message: "the display name is reserved",
  field: ["displayName"],
};

/** The write rule — CoGra's rate limit on signing — refusing the preparation. */
const writeRuleRefusal: Refusal = { code: "WRITE_RULE_FAILED", message: "rate limit", field: null };

/**
 * A preparation answered press by press: the n-th press gets the n-th
 * refusal, and every press past the list passes with one staged write.
 */
function preparing(refusals: readonly Refusal[]) {
  let calls = 0;
  const handler = gqlLink.mutation("PrepareProfileUpdate", () => {
    const refusal = refusals[calls];
    calls += 1;
    return HttpResponse.json({
      data: {
        prepareProfileUpdate:
          refusal === undefined
            ? {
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
              }
            : { __typename: "PreparePayload", writes: null, userErrors: [{ __typename: "UserError", ...refusal }] },
      },
    });
  });
  return { handler, calls: () => calls };
}

/** The one asset id a picked avatar is expected to come back as. */
/** The digest of what `installEncoder`'s canvas encodes to, by Node's own crypto. */
const ENCODED_DIGEST = createHash("sha256").update(new Uint8Array(8)).digest("hex");

/** An upload the server records faithfully: it echoes the digest of the bytes sent. */
function uploadHandler(id: string, uploadDigest: string = ENCODED_DIGEST, calls?: { count: number }) {
  return gqlLink.mutation("UploadMedia", () => {
    if (calls !== undefined) calls.count += 1;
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
            uploadDigest,
          },
          userErrors: [],
        },
      },
    });
  });
}

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder() {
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
      return new Blob([new Uint8Array(8) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", {
    value: () => "blob:preview",
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  // A change one test signs is never the next test's head.
  resetSignedProfileForTests();
});

function pickFace() {
  return new File([new Uint8Array([1, 2, 3]) as BlobPart], "face.jpg", { type: "image/jpeg" });
}

/**
 * Watches for the next upload to reach the server. Next STARTS the picture's
 * upload, but it is sent only once the encode has answered, and the shared
 * `settleFetches` can wait only for a request already sent: a test that ends
 * in between leaves the upload to be sent into the next test, or past the
 * file's teardown, where its failure fired a wrong-realm TypeError (PR 942).
 * So a test that starts an upload waits here for it to go out.
 */
function nextUploadSent(): () => Promise<void> {
  let sent = false;
  const listener = ({ request }: { request: Request }) => {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) sent = true;
  };
  server.events.on("request:start", listener);
  return async () => {
    try {
      await waitFor(() => expect(sent, "the picture's upload was never sent").toBe(true));
    } finally {
      server.events.removeListener("request:start", listener);
    }
  };
}

/** Change picture → the picker hands a picture back → its crop screen → Next, and the upload it starts sent. */
async function pickThroughCrop() {
  const uploadSent = nextUploadSent();
  fireEvent.change(await screen.findByTestId("profile-edit-avatar-input"), {
    target: { files: [pickFace()] },
  });
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("profile-edit");
  await uploadSent();
}

// ProfileEdit.md: a wizard stage — the top pinned, the fields scrolling under
// it, Save pinned in the foot, no field holding focus as it opens.
describe("the profile edit as its board draws it", () => {
  it("stands as a wizard stage: its heading focused, Bio and Website optional, Save in the foot", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const name = await screen.findByTestId("profileEdit.name.input");
    const heading = screen.getByRole("heading", { name: "Edit profile" });
    expect(heading).toHaveFocus();
    expect(screen.getByLabelText("Back")).toBeInTheDocument();
    // The display name is required and its corner stands empty (ProfileEdit.md:11).
    expect(screen.getAllByText("Optional")).toHaveLength(2);
    expect(screen.queryByTestId("profileEdit.name.corner")).toBeNull();
    // Save is the scrolling column's sibling, never inside it.
    const save = screen.getByTestId("profileEdit.save");
    expect(name.closest(".overflow-y-auto")).not.toBeNull();
    expect(save.closest(".overflow-y-auto")).toBeNull();
    expect(save).toHaveClass("w-full");
  });

  it("goes back to the profile from its arrow", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    fireEvent.click(await screen.findByLabelText("Back"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
  });
});

// ProfileEdit.md:41-51 and ProfileEditSeal.md:5: the edit signs only when a
// change is STAGED, never by comparing the fields' bytes. Nothing staged ->
// Save visible and inert under `Nothing to sign yet`, and the seal never
// opens; a change staged and typed back still signs, the row reading `A new …`
// for the staged parts. No board draws a `Nothing changed` row.
describe("the staged change, never the bytes", () => {
  it("opens with nothing staged: Save inert under Nothing to sign yet", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    await screen.findByTestId("profileEdit.name.input");
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
    // The line is a plain span at zero, no button (ActsFooter.jsx).
    expect(screen.getByTestId("profileEdit.acts.line").tagName).toBe("SPAN");
    const save = screen.getByTestId("profileEdit.save");
    expect(save).toBeVisible();
    expect(save).toBeDisabled();
  });

  it("never opens the seal from a Save with nothing staged, nor signs anything", async () => {
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler(), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const name = await screen.findByTestId("profileEdit.name.input");
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    // An Enter in a field submits the form whatever the button says.
    fireEvent.submit(name.closest("form") as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen.input).toBeUndefined();
    expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
    expect(screen.getByTestId("profile-edit")).toBeInTheDocument();
  });

  it("takes the line away and lets Save answer at the first staged change", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "Old bio!" } });
    expect(screen.queryByTestId("profileEdit.acts.line")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
  });

  it("still signs a change staged and typed back, its row naming the staged part", async () => {
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler(), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const name = await screen.findByTestId("profileEdit.name.input");
    fireEvent.change(name, { target: { value: "Adaa" } });
    fireEvent.change(name, { target: { value: "Ada" } });
    expect(screen.queryByTestId("profileEdit.acts.line")).toBeNull();
    fireEvent.click(screen.getByTestId("profileEdit.save"));

    await waitFor(() => expect(seen.input).toBeDefined());
    expect(await screen.findByText("A new display name")).toBeInTheDocument();
    expect(screen.queryByText("Nothing changed")).toBeNull();
  });

  it("is at rest again when the picture's removal is undone and nothing else is staged", async () => {
    server.use(myProfileHandler({ avatar: asset("m-old") }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.click(await screen.findByTestId("profileEdit.remove"));
    expect(screen.queryByTestId("profileEdit.acts.line")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
    fireEvent.click(screen.getByTestId("profileEdit.undo"));
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
  });
});

// AvatarCrop.md: the picture's crop is a screen of its own; no crop is drawn
// inline (seam 324, 323-11).
describe("Change picture and the picture's crop screen", () => {
  it("opens the crop screen, never an inline crop, and keeps the fields as typed", async () => {
    installEncoder();
    server.use(myProfileHandler(), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "Typed first" } });
    fireEvent.change(screen.getByTestId("profile-edit-avatar-input"), { target: { files: [pickFace()] } });

    expect(await screen.findByTestId("avatarCrop")).toBeInTheDocument();
    expect(screen.queryByTestId("profile-edit")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your picture" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Zoom" })).toBeInTheDocument();

    const uploadSent = nextUploadSent();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    expect(await screen.findByTestId("profileEdit.bio.input")).toHaveValue("Typed first");
    await uploadSent();
  });

  it("brings the picture back to the edit on Next, and signs nothing until Save", async () => {
    installEncoder();
    const sign = vi.fn();
    server.use(myProfileHandler(), uploadHandler("m-9"), gqlLink.mutation("PrepareProfileUpdate", () => {
      sign();
      return HttpResponse.json({ data: { prepareProfileUpdate: null } });
    }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    await pickThroughCrop();
    // The row holds the new picture beside `Change` and `Undo` (ProfileEdit.md:121).
    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent(/^Change$/);
    expect(screen.getByTestId("profileEdit.undo")).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toHaveAttribute(
      "src",
      "blob:preview",
    );
    expect(sign).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("goes back to the edit from the arrow, the picture unused", async () => {
    installEncoder();
    server.use(myProfileHandler({ avatar: asset("m-old") }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.change(await screen.findByTestId("profile-edit-avatar-input"), { target: { files: [pickFace()] } });
    fireEvent.click(await screen.findByLabelText("Back to the edit"));

    await screen.findByTestId("profile-edit");
    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent("Change");
    expect(screen.getByTestId("profileEdit.remove")).toHaveTextContent("Remove");
  });

  // AvatarCrop.md:41: off Change picture the X never leaves the edit.
  it("brings the edit back as it stood from the X, the picture unused, nothing signed", async () => {
    installEncoder();
    const prepare = vi.fn();
    server.use(myProfileHandler(), gqlLink.mutation("PrepareProfileUpdate", () => {
      prepare();
      return HttpResponse.json({ data: { prepareProfileUpdate: null } });
    }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.change(screen.getByTestId("profile-edit-avatar-input"), { target: { files: [pickFace()] } });
    fireEvent.click(await screen.findByLabelText("Leave"));

    expect(await screen.findByTestId("profileEdit.bio.input")).toHaveValue("A new bio");
    expect(screen.queryByTestId("avatarCrop.next")).toBeNull();
    // No picture was picked: the lone button stands, with no Undo.
    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent(/^Change picture$/);
    expect(screen.queryByTestId("profileEdit.undo")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  // THE OUTPUT DOES NOT CHANGE with the screen (seam 301; `crop-output.test.ts`
  // pins the measured rectangle itself): the crop screen hands the edit the
  // same framing the inline crop did, and the encoder cuts it the same way —
  // here the resting framing of a square 1200 picture, drawn whole at 1080.
  it("encodes the framing the crop screen handed back, exactly as the inline crop did", async () => {
    installEncoder();
    const drawn: unknown[][] = [];
    class Recording {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { drawImage: (...args: unknown[]) => drawn.push(args.slice(1)) };
      }
      async convertToBlob({ type }: { type: string }) {
        return new Blob([new Uint8Array(8) as BlobPart], { type });
      }
    }
    vi.stubGlobal("OffscreenCanvas", Recording);
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler(), uploadHandler("m-9"), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    await pickThroughCrop();
    fireEvent.click(screen.getByTestId("profileEdit.save"));

    // The seal may open over the running upload; its press prepares then.
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    await waitFor(() => expect(seen.input).toHaveProperty("avatarMediaId", "m-9"));
    expect(drawn).toEqual([[0, 0, 1200, 1200, 0, 0, 1080, 1080]]);
  });

  // ProfileEdit.md:19, :115, :121; the board's `state: picked`.
  it("stands a fresh pick beside Change and Undo, Remove hidden, no line under it, and Save answers", async () => {
    installEncoder();
    server.use(myProfileHandler({ avatar: asset("m-old") }), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    await pickThroughCrop();
    const change = screen.getByTestId("profileEdit.picture");
    expect(change).toHaveTextContent(/^Change$/);
    expect(change).toHaveAccessibleName("Change picture");
    const undo = screen.getByTestId("profileEdit.undo");
    expect(undo).toHaveTextContent(/^Undo$/);
    expect(undo).toHaveAccessibleName("Undo");
    expect(screen.queryByTestId("profileEdit.remove")).toBeNull();
    expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).not.toBeDisabled();
  });

  // AvatarCrop.md:51-65 — the refusal holds for Change picture too: the crop
  // opens empty under the line, Next dimmed, the arrow back to the edit.
  it("opens the crop empty under the refusal for a picked video, and frames the next good pick", async () => {
    installEncoder();
    server.use(myProfileHandler(), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "Typed first" } });
    const clip = new File([new Uint8Array([0, 0, 0, 0x18]) as BlobPart], "clip.mp4", { type: "video/mp4" });
    fireEvent.change(screen.getByTestId("profile-edit-avatar-input"), { target: { files: [clip] } });

    expect((await screen.findByTestId("avatarCrop.refusal")).textContent).toBe("That file isn't a picture CoGra can read.");
    expect(screen.getByTestId("avatar-crop-empty")).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: "Zoom" })).toBeNull();
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeDisabled();
    fireEvent.click(next);
    expect(screen.queryByTestId("profile-edit")).toBeNull();

    // The arrow is the way out; the edit comes back as it was, nothing picked.
    fireEvent.click(screen.getByLabelText("Back to the edit"));
    expect(await screen.findByTestId("profileEdit.bio.input")).toHaveValue("Typed first");
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toBeNull();

    // Picking again: a picture this time stands in the circle.
    fireEvent.change(screen.getByTestId("profile-edit-avatar-input"), { target: { files: [pickFace()] } });
    expect(await screen.findByRole("slider", { name: "Zoom" })).toBeInTheDocument();
    expect(screen.queryByTestId("avatarCrop.refusal")).toBeNull();
    const uploadSent = nextUploadSent();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await screen.findByTestId("profile-edit");
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toHaveAttribute("src", "blob:preview");
    await uploadSent();
  });

  it("opens the crop empty under the moving GIF's line", async () => {
    installEncoder();
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    const header = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0];
    const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00];
    const wave = new File([new Uint8Array([...header, ...frame, ...frame, 0x3b]) as BlobPart], "wave.gif", {
      type: "image/gif",
    });
    fireEvent.change(await screen.findByTestId("profile-edit-avatar-input"), { target: { files: [wave] } });
    expect((await screen.findByTestId("avatarCrop.refusal")).textContent).toBe(
      "That GIF moves, and CoGra can't take a moving GIF here. A still one is fine.",
    );
    expect(screen.getByTestId("avatarCrop.next")).toBeDisabled();
  });
});

describe("ProfileEditPage", () => {
  it("prefills the form from the current version", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, {
      store: signedInStore(),
      writeSigner: fakeWriteSigner(),
    });
    expect(await screen.findByTestId("profileEdit.name.input")).toHaveValue("Ada");
    expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("Old bio");
    expect(screen.getByTestId("profileEdit.website.input")).toHaveValue("");
  });

  // The server never lets a display name be cleared (crates/api/src/profile.rs),
  // so Save refuses it on the field, before the seal (ProfileEdit.md, the
  // board's `state: name-empty`; jakob 2026-12-22, seam 755).
  it.each(["", "  "])("refuses an emptied display name (%j) at Save, on its field, until the field is edited", async (emptied) => {
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler(), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    const name = await screen.findByTestId("profileEdit.name.input");
    fireEvent.change(name, { target: { value: emptied } });
    // Emptying it says nothing yet, and Save answers.
    expect(screen.queryByRole("alert")).toBeNull();
    const save = screen.getByTestId("profileEdit.save");
    expect(save).not.toBeDisabled();

    fireEvent.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent(/^A display name can't be empty\.$/);
    // Save never dims for it.
    expect(save).not.toBeDisabled();
    expect(name).toHaveAttribute("aria-invalid", "true");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.input).toBeUndefined();
    expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
    // Another field's edit leaves the line; the name's own takes it away.
    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.change(name, { target: { value: "Ada L" } });
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(save);
    await waitFor(() => expect(seen.input).toMatchObject({ displayName: "Ada L", bio: "A new bio" }));
    await screen.findByTestId("profile-edit-seal-sign");
  });

  it("refuses an emptied display name before the seal opens over a new picture too", async () => {
    installEncoder();
    server.use(myProfileHandler(), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    expect(screen.getByRole("alert")).toHaveTextContent("A display name can't be empty.");
    expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
  });

  // W-HUSK-COMPARE-ATTACHED (ProfileEditSeal, the key-absent notice): a slot key
  // the account has not attached is no key here, and nothing signs.
  it("puts the key-absent notice on the seal when this browser's key is not the account's attached key", async () => {
    server.use(
      myProfileHandler(),
      meAttachedElsewhere(),
      gqlLink.mutation("PrepareProfileUpdate", () =>
        HttpResponse.json({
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
        }),
      ),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    expect(await screen.findByTestId("profile-edit-seal-key-absent")).toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("signs the update and returns to the profile; a blanked bio clears", async () => {
    let variables: unknown;
    server.use(
      myProfileHandler(),
      gqlLink.mutation("PrepareProfileUpdate", ({ variables: v }) => {
        variables = v;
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
      }),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(
      <>
        <ProfileEditPage />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), writeSigner: signer },
    );

    const bio = await screen.findByTestId("profileEdit.bio.input");
    fireEvent.change(bio, { target: { value: "" } });
    fireEvent.change(screen.getByTestId("profileEdit.website.input"), {
      target: { value: "https://ada.example" },
    });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    // ProfileEdit.md:55: Save opens the seal and signs nothing; its commit does.
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(
      "Signed — your profile shows it now, still settling.",
    );
    // The form holds the full field set: a blanked bio rides null —
    // the wire's explicit clear (api-spec.md "Content authoring").
    expect(variables).toEqual({
      input: { displayName: "Ada", bio: null, websiteUrl: "https://ada.example" },
    });
    // ProfileEditSeal.md:47 "the profile shows the change": the profile's head
    // wears exactly what was signed until its next read answers.
    expect(readSignedProfile("u1")).toEqual({ displayName: "Ada", bio: null, websiteUrl: "https://ada.example" });
  });

  // ProfileEdit.md:87, :93: a reserved display name is refused on the field, the
  // name stays typed, the line stands through typing and goes at the next Save.
  it("says a reserved display name on its field and clears the line at the next Save", async () => {
    let calls = 0;
    server.use(
      myProfileHandler(),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json({
            data: {
              prepareProfileUpdate: {
                __typename: "PreparePayload",
                writes: null,
                userErrors: [
                  {
                    __typename: "UserError",
                    code: "DISPLAY_NAME_RESERVED",
                    message: "the display name is reserved",
                    field: ["displayName"],
                  },
                ],
              },
            },
          });
        }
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
      }),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });

    const name = (await screen.findByTestId("profileEdit.name.input")) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "CoGra" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));

    const line = await screen.findByText("That name isn't available.");
    expect(line).toHaveAttribute("role", "alert");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAttribute("aria-describedby", expect.stringContaining(line.id));
    expect(name.value).toBe("CoGra");
    expect(screen.queryByTestId("profile-edit-refused")).toBeNull();
    expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // ProfileEdit.md:87: Save dims and NEVER answers until the Display name field is edited.
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();

    // Typing never takes the line away; only the next press of Save does
    // (:93). The changed name answers Save again (:89).
    fireEvent.change(name, { target: { value: "CoGra Two" } });
    expect(screen.getByText("That name isn't available.")).toBeInTheDocument();
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();

    fireEvent.click(screen.getByTestId("profileEdit.save"));
    expect(await screen.findByTestId("profile-edit-seal-sign")).toBeInTheDocument();
    expect(screen.queryByText("That name isn't available.")).toBeNull();
    expect(calls).toBe(2);
  });

  // ProfileEdit.md:87, :89: after the reserved-name refusal Save holds until
  // the DISPLAY NAME is changed — another field staged, or an Enter in a
  // field, never asks the server again.
  it("holds Save after a reserved name until the display name changes, whatever else is typed", async () => {
    const prepare = preparing([reservedName]);
    server.use(myProfileHandler(), prepare.handler);
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const name = await screen.findByTestId("profileEdit.name.input");
    fireEvent.change(name, { target: { value: "CoGra" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByText("That name isn't available.");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();

    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    fireEvent.submit(name.closest("form") as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(prepare.calls()).toBe(1);
    expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();

    fireEvent.change(name, { target: { value: "Ada Lovelace" } });
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
  });

  // ProfileEdit.md:89 (round 87, jakob 2026-12-11): any edit of the Display
  // name field answers Save again, the name typed back to the refused one
  // included.
  it("answers Save again for any edit of the name, back to the refused one included", async () => {
    const prepare = preparing([reservedName]);
    server.use(myProfileHandler(), prepare.handler);
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const name = await screen.findByTestId("profileEdit.name.input");
    fireEvent.change(name, { target: { value: "CoGra" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByText("That name isn't available.");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();

    fireEvent.change(name, { target: { value: "CoGr" } });
    fireEvent.change(name, { target: { value: "CoGra" } });
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
  });

  // ProfileEdit.md:57-63 (jakob 2026-11-17, 2026-12-10): the write rule — the
  // rate limit on signing — refusing the preparation at Save is said ON SAVE,
  // in the quiet voice, on THIS press's answer alone: no refusal seen earlier
  // is remembered or needed (the "seen" condition of question 55 is gone).
  describe("the write rule at Save", () => {
    async function refusedAtSave(refusals: readonly Refusal[] = [writeRuleRefusal]) {
      const prepare = preparing(refusals);
      const signer = fakeWriteSigner();
      server.use(myProfileHandler(), prepare.handler);
      const view = renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      await screen.findByTestId("profileEdit.refused");
      return { prepare, signer, view };
    }

    it("says Signing limit reached for now. on Save at the first refusal, dims Save, and opens no seal", async () => {
      const { signer } = await refusedAtSave();

      const line = screen.getByTestId("profileEdit.refused.line");
      expect(line).toHaveTextContent(/^Signing limit reached for now\.$/);
      // Announced politely, as a status (:61), never the failure voice (:57).
      expect(screen.getByTestId("profileEdit.refused")).toHaveAttribute("role", "status");
      expect(line).toHaveClass("text-on-surface-variant");
      expect(line).not.toHaveClass("text-error");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByTestId("profile-edit-refused")).toBeNull();
      // Save dims; NEVER Retry appears; NEVER the seal opens.
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
      expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
      expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
      expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
      expect(signer.signStaged).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      // The line stands where `Nothing to sign yet` would, never beside it.
      expect(screen.queryByTestId("profileEdit.acts.line")).toBeNull();
    });

    // nodes.json `ProfileEdit`: the line wears the registered `refused`, its
    // `line` and its `help` — the board's names, not new ones.
    it("wears the registry's refused, refused.line and refused.help", async () => {
      await refusedAtSave();
      const registry = JSON.parse(
        readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
      ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
      const registered = Object.keys(registry.screens.ProfileEdit!.nodes);
      for (const path of ["profileEdit.refused", "profileEdit.refused.line", "profileEdit.refused.help"]) {
        expect(registered).toContain(path);
        expect(screen.getByTestId(path)).toBeInTheDocument();
      }
      expect(screen.getByTestId("profileEdit.refused")).toContainElement(screen.getByTestId("profileEdit.refused.help"));
      expect(screen.getByTestId("profileEdit.refused.help")).toHaveAccessibleName("Why signing waits");
    });

    it("opens Why signing waits from its ?, in the pad's no-draft reading", async () => {
      await refusedAtSave();
      fireEvent.click(screen.getByTestId("profileEdit.refused.help"));
      const dialog = screen.getByTestId("help-dialog");
      await waitFor(() => expect(dialog).toHaveAttribute("open"));
      expect(dialog).toHaveAttribute("aria-label", "Why signing waits");
      expect(dialog).toHaveTextContent("Nothing was signed. Try again in a little while.");
    });

    it("answers no Enter while dimmed, asking the server nothing", async () => {
      const { prepare } = await refusedAtSave();
      fireEvent.submit(screen.getByTestId("profileEdit.bio.input").closest("form") as HTMLFormElement);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(prepare.calls()).toBe(1);
      expect(screen.getByTestId("profileEdit.refused.line")).toBeInTheDocument();
    });

    it("gives the next staged change one fresh try at Save", async () => {
      const { prepare } = await refusedAtSave();
      fireEvent.change(screen.getByTestId("profileEdit.website.input"), { target: { value: "ada.example" } });
      expect(screen.queryByTestId("profileEdit.refused")).toBeNull();
      expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      expect(await screen.findByTestId("profile-edit-seal-sign")).toBeInTheDocument();
      expect(prepare.calls()).toBe(2);
    });

    it("gives the next opening of the edit one fresh try, holding nothing over", async () => {
      const { prepare, view } = await refusedAtSave();
      view.unmount();
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
      expect(screen.queryByTestId("profileEdit.refused")).toBeNull();
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      expect(await screen.findByTestId("profile-edit-seal-sign")).toBeInTheDocument();
      expect(prepare.calls()).toBe(2);
    });

    it("stays when the picture's removal is unstaged, and goes when it is staged again", async () => {
      server.use(myProfileHandler({ avatar: asset("m-old") }), preparing([writeRuleRefusal]).handler);
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
      fireEvent.click(screen.getByTestId("profileEdit.remove"));
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      await screen.findByTestId("profileEdit.refused");

      // Unstaging the removal stages nothing: the line and the dimmed Save stand.
      fireEvent.click(screen.getByTestId("profileEdit.undo"));
      expect(screen.getByTestId("profileEdit.refused.line")).toBeInTheDocument();
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();

      // Removing it again stages the picture's clearing: one fresh try.
      fireEvent.click(screen.getByTestId("profileEdit.remove"));
      expect(screen.queryByTestId("profileEdit.refused")).toBeNull();
      expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
    });

    it("stays when a new picture is undone, even back to a staged removal (:65, :117)", async () => {
      installEncoder();
      server.use(myProfileHandler({ avatar: asset("m-old") }), uploadHandler("m-9"), preparing([writeRuleRefusal]).handler);
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
      fireEvent.click(await screen.findByTestId("profileEdit.remove"));
      await pickThroughCrop();
      // The picture is up, so Save prepares at once rather than at the seal's press.
      await new Promise((resolve) => setTimeout(resolve, 50));
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      await screen.findByTestId("profileEdit.refused");

      fireEvent.click(screen.getByTestId("profileEdit.undo"));
      expect(screen.getByRole("button", { name: "Undo removing the picture" })).toBeInTheDocument();
      expect(screen.getByTestId("profileEdit.refused.line")).toBeInTheDocument();
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    });
  });

  // The three fields now draw through the ruled TextField atom
  // (web/src/lib/ui2/text-field.tsx), so they carry its late counter and
  // over-cap refusal exactly as any other capped field does — caps read
  // from lib/profile/caps.ts, the write side's own limits.
  describe("the ruled field caps", () => {
    it("shows the late counter as display name nears its cap", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const name = await screen.findByTestId("profileEdit.name.input");
      // Cap 50, window max(20, 5) = 20 -> counter appears at 30 chars.
      fireEvent.change(name, { target: { value: "a".repeat(30) } });
      expect(await screen.findByText("20 left")).toBeInTheDocument();
    });

    it("goes over the display name cap: refuses and disables Save", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const name = await screen.findByTestId("profileEdit.name.input");
      fireEvent.change(name, { target: { value: "a".repeat(51) } });
      expect(await screen.findByText("1 over")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("A display name is at most 50 characters.");
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    });

    it("shows the late counter as bio nears its cap", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const bio = await screen.findByTestId("profileEdit.bio.input");
      // Cap 500, window max(20, 50) = 50 -> counter appears at 450 chars.
      fireEvent.change(bio, { target: { value: "a".repeat(450) } });
      expect(await screen.findByText("50 left")).toBeInTheDocument();
    });

    it("goes over the bio cap: refuses and disables Save", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const bio = await screen.findByTestId("profileEdit.bio.input");
      fireEvent.change(bio, { target: { value: "a".repeat(501) } });
      expect(await screen.findByText("1 over")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("A bio is at most 500 characters.");
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    });

    it("shows the late counter as the website URL nears its cap", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const website = await screen.findByTestId("profileEdit.website.input");
      // Cap 2048, window max(20, 205) = 205 -> counter appears at 1843 chars.
      fireEvent.change(website, { target: { value: "a".repeat(1843) } });
      expect(await screen.findByText("205 left")).toBeInTheDocument();
    });

    it("goes over the website URL cap: refuses and disables Save", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const website = await screen.findByTestId("profileEdit.website.input");
      fireEvent.change(website, { target: { value: "a".repeat(2049) } });
      expect(await screen.findByText("1 over")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("A website address is at most 2,048 characters.");
      expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    });

    it("never truncates: typing past a cap keeps the full value reachable", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });
      const name = (await screen.findByTestId(
        "profileEdit.name.input",
      )) as HTMLInputElement;
      fireEvent.change(name, { target: { value: "a".repeat(60) } });
      expect(name.value).toHaveLength(60);
      expect(name).not.toHaveAttribute("maxLength");
    });
  });

  it("surfaces a refused prepare without navigating", async () => {
    server.use(
      myProfileHandler(),
      gqlLink.mutation("PrepareProfileUpdate", () =>
        HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  message: "an update must change at least one field",
                  field: ["input"],
                },
              ],
            },
          },
        }),
      ),
    );
    renderWithProviders(<ProfileEditPage />, {
      store: signedInStore(),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    expect(await screen.findByTestId("profile-edit-refused")).toHaveTextContent(
      "Something in this wasn't accepted",
    );
    expect(push).not.toHaveBeenCalled();
  });

  // A profile update is THREE-valued where a content edit is two-valued, and
  // the failure that matters is the silent one: sending null for a picture the
  // author never touched would clear it.
  describe("the avatar's three values", () => {
    it("sends nothing at all for a picture the author left alone", async () => {
      const seen: { input?: Record<string, unknown> } = {};
      server.use(myProfileHandler({ avatar: asset("m-old") }), capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), {
        target: { value: "A new bio" },
      });
      fireEvent.click(screen.getByTestId("profileEdit.save"));

      await waitFor(() => expect(seen.input).toBeDefined());
      expect(seen.input).not.toHaveProperty("avatarMediaId");
    });

    it("sends an explicit null to clear one", async () => {
      const seen: { input?: Record<string, unknown> } = {};
      server.use(myProfileHandler({ avatar: asset("m-old") }), capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      fireEvent.click(await screen.findByTestId("profileEdit.remove"));
      fireEvent.click(screen.getByTestId("profileEdit.save"));

      await waitFor(() => expect(seen.input).toBeDefined());
      expect(seen.input).toHaveProperty("avatarMediaId", null);
    });

    it("offers the removal back before it is saved", async () => {
      server.use(myProfileHandler({ avatar: asset("m-old") }));
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      fireEvent.click(await screen.findByTestId("profileEdit.remove"));
      expect(screen.getByTestId("profileEdit.undo")).toHaveTextContent("Undo");
      fireEvent.click(screen.getByTestId("profileEdit.undo"));
      expect(screen.getByTestId("profileEdit.remove")).toHaveTextContent("Remove");
    });

    it("offers no removal where there is nothing to remove", async () => {
      server.use(myProfileHandler());
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      await screen.findByTestId("profile-edit-avatar-preview");
      expect(screen.queryByTestId("profileEdit.remove")).not.toBeInTheDocument();
      // ProfileEdit.jsx: the row's one drawn control, whatever the profile carries.
      expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent("Change picture");
    });

    // The third value, and the one the other two cannot stand in for: a picked
    // file has to travel the whole way — encoded, uploaded, and the id it comes
    // back as written onto the profile. Asserting only that the control renders
    // would pass with the chain cut anywhere along it.
    it("uploads a picked avatar and saves the id it comes back as", async () => {
      installEncoder();
      const seen: { input?: Record<string, unknown> } = {};
      server.use(myProfileHandler(), uploadHandler("m-9"), capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      await pickThroughCrop();
      fireEvent.click(screen.getByTestId("profileEdit.save"));

      // The seal opens over the running upload; the press waits for it, then
      // prepares the change with the asset it came back as (ProfileEditSeal.md:23).
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      await waitFor(() => expect(seen.input).toHaveProperty("avatarMediaId", "m-9"));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    });

    it("refuses an avatar whose echo is not the bytes it sent, naming nothing", async () => {
      installEncoder();
      const seen: { input?: Record<string, unknown> } = {};
      server.use(myProfileHandler(), uploadHandler("m-9", "ab".repeat(32)), capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      await pickThroughCrop();
      // The upload has answered before Save: its row stands, and the seal's
      // gate reads it at once (ProfileEditSeal.md:29).
      await screen.findByTestId("profileEdit.uploadError");
      fireEvent.click(screen.getByTestId("profileEdit.save"));

      expect(await screen.findByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "upload-failed");
      expect(screen.getByTestId("profile-edit-seal-sign")).toBeDisabled();
      expect(seen.input).toBeUndefined();
    });

    // Round 87 (AvatarCrop, avatarCrop.refusal loses too-big; jakob 2026-12-11):
    // a picture is never refused for its size on the device, so even an encode
    // over ten mebibytes goes to the server, whose own answer is what speaks.
    it("never refuses the avatar for its size, an encode over ten mebibytes uploading", async () => {
      installEncoder();
      // An encode over the server's still cap, which the device never weighs.
      class Fat {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return { drawImage: () => {} };
        }
        async convertToBlob({ type }: { type: string }) {
          return new Blob(
            [new Uint8Array(new ArrayBuffer(11 * 1024 * 1024)) as BlobPart],
            { type },
          );
        }
      }
      vi.stubGlobal("OffscreenCanvas", Fat);
      const upload = vi.fn();
      server.use(
        myProfileHandler(),
        gqlLink.mutation("UploadMedia", () => {
          upload();
          // No answer: the press only has to reach the server, never a size refusal.
          return HttpResponse.error();
        }),
      );
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
      });

      await pickThroughCrop();
      fireEvent.click(screen.getByTestId("profileEdit.save"));

      await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(/too big/)).toBeNull();
      expect(push).not.toHaveBeenCalled();
    });
  });
});

// BN-EDIT-SETTLING: one profile or picture change is in flight at a time, so
// while the last one has not landed the edit holds (ProfileEdit.md:103-109,
// ProfileEditSeal.md:93).
describe("the profile edit holds while the last change settles (ProfileEdit.md:103-109)", () => {
  function standing(state: () => "LANDED" | "PENDING") {
    return gqlLink.query("MyProfileStanding", () =>
      HttpResponse.json({
        data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state: state() } } },
      }),
    );
  }

  function draw(settlingPollMs?: number) {
    renderWithProviders(
      <ProfileEditScreen store={fakeIdentityStore({ keyOnDevice: true })} settlingPollMs={settlingPollMs} />,
      { store: signedInStore(), writeSigner: fakeWriteSigner(), reader: "MEMBER" },
    );
  }

  // Profile.md:131: the hold looks "never at whether their Registration has
  // landed", which is what an applicant's PENDING says.
  it("a_hold_already_taken_never_holds_an_account_that_turns_out_an_applicant", async () => {
    server.use(myProfileHandler(), standing(() => "PENDING"));
    draw();
    await screen.findByTestId("profileEdit.settling.line");
    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    act(() => settleReaderState("APPLICANT", "u1"));
    expect(screen.queryByTestId("profileEdit.settling.line")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
  });

  it("opens held while the last change has not landed: Save inert under the line, the seal never opens", async () => {
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler(), standing(() => "PENDING"), capturingUpdate(seen));
    draw();
    const line = await screen.findByTestId("profileEdit.settling.line");
    expect(line).toHaveTextContent("Your last change is still settling.");
    expect(screen.getByTestId("profileEdit.settling")).toHaveAttribute("role", "status");
    expect(line.className).not.toContain("text-error");
    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    // In the place Nothing to sign yet takes, and Save visible and inert.
    expect(screen.queryByTestId("profileEdit.acts.line")).toBeNull();
    const save = screen.getByTestId("profileEdit.save");
    expect(save).toBeVisible();
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest("form") as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen.input).toBeUndefined();
    expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
  });

  it("lets Save answer the staged change once the last change lands", async () => {
    let state: "LANDED" | "PENDING" = "PENDING";
    server.use(myProfileHandler(), standing(() => state));
    draw(20);
    await screen.findByTestId("profileEdit.settling.line");
    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    state = "LANDED";
    await waitFor(() => expect(screen.queryByTestId("profileEdit.settling")).toBeNull());
    expect(screen.getByTestId("profileEdit.save")).toBeEnabled();
  });

  it("holds, never the refusal line, when the server refuses at input while the last change settles", async () => {
    let state: "LANDED" | "PENDING" = "LANDED";
    server.use(
      myProfileHandler(),
      standing(() => state),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        // Another device's change was signed meanwhile.
        state = "PENDING";
        return HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [
                {
                  __typename: "UserError",
                  code: "BAD_INPUT",
                  message: "a profile update is already in flight",
                  field: ["input"],
                },
              ],
            },
          },
        });
      }),
    );
    draw();
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEdit.settling.line");
    expect(screen.queryByTestId("profile-edit-refused")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("A new bio");
  });

  // NetworkError.md:5, :37: an answered refusal reads That didn't go
  // through. Try again. and never says the server can't be reached; the
  // standing read behind the refusal is part of the press.
  it.each([
    [
      "INTERNAL",
      () => HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] }),
      "profile-edit-refused",
      /^That didn't go through\. Try again\.$/,
    ],
    ["no answer", () => HttpResponse.error(), "profile-edit-submit-transport", /^Can't reach the server\./],
  ])("words a refusal at input whose standing read is answered %s by that answer", async (_answer, reply, slot, words) => {
    let refused = false;
    server.use(
      myProfileHandler(),
      gqlLink.query("MyProfileStanding", () =>
        refused
          ? reply()
          : HttpResponse.json({
              data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state: "LANDED" } } },
            }),
      ),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        refused = true;
        return HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "x", field: ["input"] }],
            },
          },
        });
      }),
    );
    draw();
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    expect((await screen.findByTestId(slot)).textContent).toMatch(words);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("A new bio");
  });
});

// ProfileEdit.md:31, :33, :37, :113 (round 88 lane G, the row the web lacked):
// the new picture goes up as it comes back from the crop, and its answer
// stands under the picture's row as the other upload hosts' line does.
describe("the new picture's upload row (ProfileEdit.md:31-39, :113)", () => {
  function failingUpload(how: "fail" | "refuse" | "limit", calls: { count: number }) {
    return gqlLink.mutation("UploadMedia", () => {
      calls.count += 1;
      if (how === "fail") return HttpResponse.error();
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
    });
  }

  it("profile_edit_md_31_37_39_a_failed_upload_reads_its_line_with_retry_alone_and_retry_sends_again", async () => {
    installEncoder();
    const calls = { count: 0 };
    server.use(myProfileHandler(), failingUpload("fail", calls));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    const line = await screen.findByTestId("profileEdit.uploadError");
    expect(screen.getByTestId("profileEdit.uploadError.message")).toHaveTextContent(/^One picture didn't upload\.$/);
    expect(screen.getByTestId("profileEdit.uploadError.retry")).toBeInTheDocument();
    expect(line).toHaveTextContent(/^One picture didn't upload\. Retry$/);
    // The one way back is the row's Undo, and the line stands in the row's own group.
    expect(screen.queryByTestId("profileEdit.uploadError.remove")).toBeNull();
    expect(screen.getByTestId("profileEdit.undo")).toBeInTheDocument();
    expect(line.parentElement).toContainElement(screen.getByTestId("profileEdit.picture"));
    expect(line.parentElement).toHaveClass("flex-col", "gap-2");
    expect(calls.count).toBe(1);
    fireEvent.click(screen.getByTestId("profileEdit.uploadError.retry"));
    await waitFor(() => expect(calls.count).toBe(2));
    // Save still answers (:31).
    expect(screen.getByTestId("profileEdit.save")).not.toBeDisabled();
  });

  it("profile_edit_md_33_39_a_refused_file_reads_the_fact_alone_and_undo_is_the_way_back", async () => {
    installEncoder();
    server.use(myProfileHandler(), failingUpload("refuse", { count: 0 }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    await screen.findByTestId("profileEdit.uploadError");
    expect(screen.getByTestId("profileEdit.uploadError.message")).toHaveTextContent(/^One picture didn't upload\.$/);
    expect(screen.queryByTestId("profileEdit.uploadError.retry")).toBeNull();
    expect(screen.queryByTestId("profileEdit.uploadError.remove")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).not.toBeDisabled();
    fireEvent.click(screen.getByTestId("profileEdit.undo"));
    await waitFor(() => expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull());
  });

  it("profile_edit_md_113_a_rate_limited_upload_reads_the_short_limit_line_with_retry", async () => {
    installEncoder();
    server.use(myProfileHandler(), failingUpload("limit", { count: 0 }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    await screen.findByTestId("profileEdit.uploadError");
    expect(screen.getByTestId("profileEdit.uploadError.message")).toHaveTextContent(/^Limit reached for now\.$/);
    expect(screen.getByTestId("profileEdit.uploadError.retry")).toBeInTheDocument();
    expect(screen.queryByTestId("profileEdit.uploadError.remove")).toBeNull();
  });

  it("saves with the upload the crop started, never sending the bytes twice", async () => {
    installEncoder();
    const seen: { input?: Record<string, unknown> } = {};
    const uploads = { count: 0 };
    server.use(myProfileHandler(), uploadHandler("m-9", undefined, uploads), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    await waitFor(() => expect(seen.input).toHaveProperty("avatarMediaId", "m-9"));
    expect(uploads.count).toBe(1);
  });
});

// THE SEAL OPENS OVER A PICTURE STILL GOING UP (ProfileEditSeal.md:23-31, :97;
// the gate's option (a)): Save opens the seal at once, its gate reading the
// running upload, and the change is prepared once the picture is up, at the
// press — as the picture's own seal does. What is signed, and the order of
// the signing calls, are the plain path's.
describe("the seal's gate over the new picture's upload", () => {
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

  async function saveOverRunningUpload(upload: ReturnType<typeof heldUpload>, seen: { input?: Record<string, unknown> }) {
    installEncoder();
    server.use(myProfileHandler(), upload.handler, capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    await waitFor(() => expect(upload.calls.count).toBe(1));
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    return screen.findByTestId("profileEditSeal.gate");
  }

  it("profile_edit_seal_md_23_opens_over_the_running_upload_and_a_press_waits_then_prepares_and_signs", async () => {
    const upload = heldUpload("m-9");
    const seen: { input?: Record<string, unknown> } = {};
    const gate = await saveOverRunningUpload(upload, seen);
    expect(gate).toHaveAttribute("data-testid-key", "uploading");
    expect(screen.getByTestId("profileEditSeal.gate.line")).toHaveTextContent(/Uploading 0 of 1/);
    // Nothing is prepared before the picture is up.
    expect(seen.input).toBeUndefined();
    const sign = screen.getByTestId("profile-edit-seal-sign");
    expect(sign).not.toBeDisabled();
    fireEvent.click(sign);
    // The press waits: still nothing prepared, nothing taken.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.input).toBeUndefined();
    expect(push).not.toHaveBeenCalledWith("/profile", { scroll: false });
    await upload.answer("up");
    await waitFor(() => expect(seen.input).toHaveProperty("avatarMediaId", "m-9"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    // The bytes went up once: the seal's press took the crop's upload.
    expect(upload.calls.count).toBe(1);
  });

  it("profile_edit_seal_md_25_31_a_failed_upload_reads_the_fault_with_retry_and_retry_runs_again", async () => {
    const upload = heldUpload("m-9");
    await saveOverRunningUpload(upload, {});
    await upload.answer("fail");
    expect(await screen.findByTestId("profileEditSeal.gate.message")).toHaveTextContent("One picture didn't upload.");
    expect(screen.getByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "upload-failed");
    expect(screen.getByTestId("profileEditSeal.gate.wait")).toHaveTextContent("Signing waits for it.");
    expect(screen.getByTestId("profile-edit-seal-sign")).toBeDisabled();
    fireEvent.click(screen.getByTestId("profileEditSeal.gate.retry"));
    await waitFor(() => expect(upload.calls.count).toBe(2));
    await waitFor(() => expect(screen.getByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "uploading"));
    expect(screen.getByTestId("profile-edit-seal-sign")).not.toBeDisabled();
    // The retried upload is answered, not left held past the test (the shared
    // settle would wait its full limit for it, then leave it in flight).
    await upload.answer("up");
  });

  it("profile_edit_seal_md_97_a_rate_limited_upload_reads_the_limit_line_with_retry", async () => {
    const upload = heldUpload("m-9");
    await saveOverRunningUpload(upload, {});
    await upload.answer("limit");
    expect(await screen.findByTestId("profileEditSeal.gate.message")).toHaveTextContent(/^Limit reached for now\.$/);
    expect(screen.getByTestId("profileEditSeal.gate.wait")).toHaveTextContent("Signing waits for it.");
    expect(screen.getByTestId("profileEditSeal.gate.retry")).toHaveTextContent("Retry");
    expect(screen.getByTestId("profile-edit-seal-sign")).toBeDisabled();
  });

  it("profile_edit_seal_md_27_a_refused_upload_reads_the_fact_alone_and_back_is_the_way_out", async () => {
    const upload = heldUpload("m-9");
    await saveOverRunningUpload(upload, {});
    await upload.answer("refuse");
    await waitFor(() => expect(screen.getByTestId("profileEditSeal.gate")).toHaveAttribute("data-testid-key", "upload-refused"));
    expect(screen.queryByTestId("profileEditSeal.gate.retry")).toBeNull();
    expect(screen.queryByTestId("profileEditSeal.gate.wait")).toBeNull();
    expect(screen.getByTestId("profile-edit-seal-sign")).toBeDisabled();
  });

  // SAVE OVER AN UPLOAD THAT HAD ALREADY ANSWERED NO (ProfileEditSeal.md:29,
  // ProfileEdit.md:35): the seal opens with its gate reading it, `Sign the
  // change` disabled, and the other changes are never signed without the
  // picture.
  async function saveOverAnsweredUpload(how: "fail" | "limit" | "refuse") {
    const upload = heldUpload("m-9");
    const seen: { input?: Record<string, unknown> } = {};
    installEncoder();
    const signer = fakeWriteSigner();
    server.use(myProfileHandler(), upload.handler, capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    await pickThroughCrop();
    await upload.answer(how);
    await screen.findByTestId("profileEdit.uploadError");
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    const gate = await screen.findByTestId("profileEditSeal.gate");
    return { upload, seen, signer, gate };
  }

  it.each([
    { how: "fail", reading: "upload-failed", line: "One picture didn't upload. Signing waits for it. Retry" },
    { how: "limit", reading: "upload-failed", line: "Limit reached for now. Signing waits for it. Retry" },
    { how: "refuse", reading: "upload-refused", line: "One picture didn't upload." },
  ] as const)("profile_edit_seal_md_29_save_over_an_upload_already_answered ($how) opens the seal on its gate", async ({ how, reading, line }) => {
    const { upload, seen, signer, gate } = await saveOverAnsweredUpload(how);
    expect(gate).toHaveAttribute("data-testid-key", reading);
    expect(gate.textContent?.replace(/\s+/g, "")).toBe(line.replace(/\s+/g, ""));
    // The seal still reads back both changes, and neither is prepared or signed.
    expect(screen.getByText("A new picture and bio")).toBeInTheDocument();
    const sign = screen.getByTestId("profile-edit-seal-sign");
    expect(sign).toBeDisabled();
    fireEvent.click(sign);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.input).toBeUndefined();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(upload.calls.count).toBe(1);
  });

  it("profile_edit_seal_md_29_retry_on_that_gate_sends_the_picture_again_and_the_press_signs_both_changes", async () => {
    const { upload, seen } = await saveOverAnsweredUpload("fail");
    fireEvent.click(screen.getByTestId("profileEditSeal.gate.retry"));
    await waitFor(() => expect(upload.calls.count).toBe(2));
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    await upload.answer("up");
    await waitFor(() => expect(seen.input).toMatchObject({ bio: "A new bio", avatarMediaId: "m-9" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  });

  it("profile_edit_seal_md_29_back_from_that_gate_and_undo_leave_no_alert_and_the_other_change_is_signable", async () => {
    const { seen } = await saveOverAnsweredUpload("refuse");
    fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
    await screen.findByTestId("profileEdit.uploadError");
    // The row's line is the edit's only word on the upload.
    expect(screen.queryByTestId("profile-edit-refused")).toBeNull();
    fireEvent.click(screen.getByTestId("profileEdit.undo"));
    expect(screen.queryByTestId("profileEdit.uploadError")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("A new bio");
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await waitFor(() => expect(seen.input).toMatchObject({ bio: "A new bio" }));
    expect(seen.input).not.toHaveProperty("avatarMediaId");
    await screen.findByTestId("profile-edit-seal-sign");
    expect(screen.queryByTestId("profileEditSeal.gate")).toBeNull();
  });

  // THE GATED PRESS'S LATE REFUSALS (jakob 2026-12-17, point j): a reserved
  // name and a change in flight send the reader back to the edit as Save
  // would; the write rule keeps the seal's notice (ProfileEditSeal.md:51).
  function refusingPrepare(errors: { code: string; field: string[] | null }[], calls: { count: number }) {
    return gqlLink.mutation("PrepareProfileUpdate", () => {
      calls.count += 1;
      return HttpResponse.json({
        data: {
          prepareProfileUpdate: {
            __typename: "PreparePayload",
            writes: null,
            userErrors: errors.map((error) => ({ __typename: "UserError", message: "no", ...error })),
          },
        },
      });
    });
  }

  async function pressOverRunningUpload(prepare: ReturnType<typeof gqlLink.mutation>, extra: Parameters<typeof server.use> = []) {
    const upload = heldUpload("m-9");
    installEncoder();
    const signer = fakeWriteSigner();
    server.use(myProfileHandler(), upload.handler, prepare, ...extra);
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
    const name = (await screen.findByTestId("profileEdit.name.input")) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "CoGra" } });
    await pickThroughCrop();
    await waitFor(() => expect(upload.calls.count).toBe(1));
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await screen.findByTestId("profileEditSeal.gate");
    fireEvent.click(screen.getByTestId("profile-edit-seal-sign"));
    await upload.answer("up");
    return { name, signer };
  }

  it("profile_edit_md_87_a_reserved_name_on_a_gated_press_returns_to_the_edit_with_its_line", async () => {
    const calls = { count: 0 };
    const { name, signer } = await pressOverRunningUpload(
      refusingPrepare([{ code: "DISPLAY_NAME_RESERVED", field: ["displayName"] }], calls),
    );
    const line = await screen.findByText("That name isn't available.");
    expect(line).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
    expect(screen.queryByTestId("profile-edit-seal-bug")).toBeNull();
    expect(name.value).toBe("CoGra");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(calls.count).toBe(1);
  });

  it("profile_edit_md_103_a_change_in_flight_on_a_gated_press_returns_to_the_edit_held", async () => {
    // Landed as the edit opens; another device's change is signed meanwhile,
    // so the standing read after the refusal finds it unlanded.
    const calls = { count: 0 };
    const { signer } = await pressOverRunningUpload(refusingPrepare([{ code: "BAD_INPUT", field: ["input"] }], calls), [
      gqlLink.query("MyProfileStanding", () =>
        HttpResponse.json({
          data: {
            me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state: calls.count > 0 ? "PENDING" : "LANDED" } },
          },
        }),
      ),
    ]);
    await screen.findByTestId("profileEdit.settling.line");
    expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // ProfileEditSeal.md:59: the signing does not go through GIVEN the server
  // answers INTERNAL -> That didn't go through. Try again. takes the place of
  // Sign the change, an outlined Retry under it.
  it("profile_edit_seal_md_59_a_standing_read_answered_internal_on_a_gated_press_stays_on_the_seal", async () => {
    const calls = { count: 0 };
    const { signer } = await pressOverRunningUpload(refusingPrepare([{ code: "BAD_INPUT", field: ["input"] }], calls), [
      gqlLink.query("MyProfileStanding", () =>
        calls.count > 0
          ? HttpResponse.json({ data: null, errors: [{ message: "x", extensions: { code: "INTERNAL" } }] })
          : HttpResponse.json({
              data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state: "LANDED" } } },
            }),
      ),
    ]);
    const retry = await screen.findByTestId("profile-edit-seal-retry");
    expect(retry.className).toContain("border-outline");
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Try again.");
    expect(screen.queryByTestId("profileEdit.save")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("profile_edit_seal_md_51_the_write_rule_on_a_gated_press_keeps_the_seals_notice", async () => {
    await pressOverRunningUpload(refusingPrepare([{ code: "WRITE_RULE_FAILED", field: null }], { count: 0 }));
    expect(await screen.findByTestId("profile-edit-seal-write-rule")).toBeInTheDocument();
    expect(screen.queryByTestId("profileEdit.save")).toBeNull();
  });

  // ONE PREPARATION PER CHANGE: a second press asks the same signing again,
  // never a second preparation (one rate-limit unit, one signing).
  it("prepares a gated change once over two presses, the second asking the same signing again", async () => {
    const prepared = { count: 0 };
    const counting = gqlLink.mutation("PrepareProfileUpdate", () => {
      prepared.count += 1;
      return HttpResponse.json({
        data: {
          prepareProfileUpdate: {
            __typename: "PreparePayload",
            writes: [
              { __typename: "PreparedWrite", id: "w1", family: "REGISTRATION", canonicalProposal: "cHJvcG9zYWw=", gcAfterEpochs: 8 },
            ],
            userErrors: [],
          },
        },
      });
    });
    const upload = heldUpload("m-9");
    installEncoder();
    let first = true;
    const signer = fakeWriteSigner();
    signer.signStaged = vi.fn(async (staged) => {
      if (first) {
        first = false;
        return { kind: "failed" as const, id: staged.id, cause: new Error("offline") };
      }
      return { kind: "done" as const, id: staged.id, state: "RELAYING" as const };
    });
    // The first press never reached the server's approval: known, so Retry signs.
    server.use(myProfileHandler(), upload.handler, counting, stagedWriteState("AWAITING_PRE_SIGN"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
    await pickThroughCrop();
    await waitFor(() => expect(upload.calls.count).toBe(1));
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    await upload.answer("up");
    fireEvent.click(await screen.findByTestId("profile-edit-seal-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(prepared.count).toBe(1);
    expect(signer.signStaged).toHaveBeenCalledTimes(2);
    const ids = (signer.signStaged as ReturnType<typeof vi.fn>).mock.calls.map(([staged]) => (staged as { id: string }).id);
    expect(ids[0]).toBe(ids[1]);
  });

  // NetworkError.md:11, :13: an approval with no word back never reads
  // `Nothing was signed`, and Retry asks the same signing.
  it("an_approval_with_no_word_back_stands_the_fault_line_and_retry_asks_the_same_signing", async () => {
    const update = preparing([]);
    let first = true;
    const signer = fakeWriteSigner();
    signer.signStaged = vi.fn(async (staged) => {
      if (!first) return { kind: "done" as const, id: staged.id, state: "RELAYING" as const };
      first = false;
      const errors = [{ code: "APPROVAL_OUTCOME_UNKNOWN" as const, message: "", field: null }];
      return { kind: "refused" as const, id: staged.id, errors };
    });
    server.use(myProfileHandler(), update.handler, stagedWriteState("APPROVAL_UNCONFIRMED"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
    fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
    const retry = await screen.findByTestId("profile-edit-seal-retry");
    expect(screen.queryByTestId("profile-edit-seal-bug")).toBeNull();
    expect(screen.queryByText(/Nothing was signed/)).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(update.calls()).toBe(1);
    expect(vi.mocked(signer.signStaged).mock.calls.map(([staged]) => staged.id)).toEqual(["w1", "w1"]);
  });

  // NetworkError.md:11, :17, :19 (seam 887): an approval that may have left
  // never reads `That didn't send.`, and its Retry asks the server first,
  // which needs no key.
  describe("an approval that may have left", () => {
    it("known_never_to_have_left_it_reads_that_it_did_not_send_and_retry_signs", async () => {
      const update = preparing([]);
      const signer = fakeWriteSigner();
      signer.signStaged = vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("no answer") }));
      server.use(myProfileHandler(), update.handler, stagedWriteState("AWAITING_PRE_SIGN"));
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      expect(await screen.findByTestId("profile-edit-seal-offline")).toHaveTextContent("That didn't send. Try again.");
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(2));
      expect(update.calls()).toBe(1);
    });

    async function pressedInSilence() {
      const update = preparing([]);
      const signer = fakeWriteSigner();
      signer.signStaged = vi.fn(async (staged) => ({ kind: "failed" as const, id: staged.id, cause: new Error("no answer") }));
      const store = fakeIdentityStore({ keyOnDevice: true });
      server.use(myProfileHandler(), update.handler);
      renderWithProviders(<ProfileEditScreen store={store} />, { store: signedInStore(), writeSigner: signer });
      fireEvent.change(await screen.findByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      expect(await screen.findByTestId("profile-edit-seal-offline")).toHaveTextContent(NO_WORD_BACK_LINE);
      return { update, signer, store };
    }

    it("reads_that_it_may_have_gone_through_when_its_state_cannot_be_read", async () => {
      const asks = { count: 0 };
      server.use(
        gqlLink.query("StagedWrite", () => {
          asks.count += 1;
          return HttpResponse.error();
        }),
      );
      const { signer } = await pressedInSilence();
      expect(asks.count).toBe(1);
      // Nothing is sent while the server cannot be asked.
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
      await waitFor(() => expect(asks.count).toBe(2));
      expect(await screen.findByTestId("profile-edit-seal-offline")).toHaveTextContent(NO_WORD_BACK_LINE);
      expect(signer.sign).toHaveBeenCalledTimes(1);
    });

    it("a_retry_without_the_key_asks_the_server_first_and_finishes_as_taken", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { update, signer, store } = await pressedInSilence();
      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      server.use(stagedWriteState("RELAYING"));
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
      expect(signer.sign).toHaveBeenCalledTimes(1);
      expect(update.calls()).toBe(1);
    });

    it("not_taken_and_without_the_key_the_key_notice_stands_only_then", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { signer, store } = await pressedInSilence();
      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      server.use(stagedWriteState("AWAITING_APPROVAL"));
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
      expect(await screen.findByTestId("profile-edit-seal-key-absent")).toBeInTheDocument();
      expect(signer.sign).toHaveBeenCalledTimes(1);
    });
  });

  // The change's payload binds to the profile's own id: a press after the
  // form's read failed reads it again before anything is prepared, and what the
  // reader never touched is sent as that read has it, never as the empty form.
  describe("a press after the profile's read failed", () => {
    function readAnswering(answers: { up: boolean }) {
      const reads = { count: 0 };
      const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
      const handler = gqlLink.query("MyProfile", () => {
        reads.count += 1;
        if (!answers.up) return HttpResponse.error();
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              handle: "ada",
              displayName: text("Ada"),
              bio: text("Old bio"),
              websiteUrl: text("ada.example"),
              avatar: null,
            },
          },
        });
      });
      return { handler, reads };
    }
    const nameTyped = async () => {
      expect(await screen.findByTestId("profile-edit-transport-error")).toBeInTheDocument();
      fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "Ada L" } });
    };
    /** The profile the signer was told the change is on. */
    const boundTo = (signer: ReturnType<typeof fakeWriteSigner>) =>
      vi.mocked(signer.sign).mock.calls.map(([, expected]) => JSON.stringify(expected).includes('"u1"'));

    it("reads_it_again_and_signs_the_change_for_that_profile", async () => {
      const answers = { up: false };
      const { handler, reads } = readAnswering(answers);
      const seen: { input?: Record<string, unknown> } = {};
      const signer = fakeWriteSigner();
      server.use(handler, capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
      await nameTyped();
      answers.up = true;
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      expect(reads.count).toBeGreaterThan(1);
      expect(boundTo(signer)).toEqual([true]);
      expect(seen.input).toEqual({ displayName: "Ada L", bio: "Old bio", websiteUrl: "ada.example" });
    });

    it("prepares_nothing_while_the_read_gets_no_answer", async () => {
      const { handler } = readAnswering({ up: false });
      const update = preparing([]);
      server.use(handler, update.handler);
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
      await nameTyped();
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      expect(await screen.findByTestId("profile-edit-submit-transport")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("profileEdit.save")).toBeEnabled());
      expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
      expect(update.calls()).toBe(0);
    });

    it("a_press_over_a_running_upload_reads_it_again_and_until_then_prepares_nothing", async () => {
      const answers = { up: false };
      const { handler } = readAnswering(answers);
      const upload = heldUpload("m-9");
      const seen: { input?: Record<string, unknown> } = {};
      const signer = fakeWriteSigner();
      installEncoder();
      server.use(handler, upload.handler, capturingUpdate(seen));
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });
      await nameTyped();
      await pickThroughCrop();
      await waitFor(() => expect(upload.calls.count).toBe(1));
      fireEvent.click(screen.getByTestId("profileEdit.save"));
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      await upload.answer("up");
      const retry = await screen.findByTestId("profile-edit-seal-retry");
      expect(seen.input).toBeUndefined();
      expect(signer.sign).not.toHaveBeenCalled();
      answers.up = true;
      fireEvent.click(retry);
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      expect(boundTo(signer)).toEqual([true]);
      expect(seen.input).toEqual({
        displayName: "Ada L",
        bio: "Old bio",
        websiteUrl: "ada.example",
        avatarMediaId: "m-9",
      });
    });
  });

  // THE EDIT IS THE ACCOUNT'S THAT OPENED IT (auth.md "Multi-account device
  // custody"): what was typed as one account is never prepared or signed as
  // another. The account back again goes on with it (SignOutConfirm.md:75); an
  // act already on its way when the account changed does not.
  describe("the account changes while the edit stands open", () => {
    const becomes = (accountId: string) =>
      tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
    const awayAndBack = () => {
      becomes("u2");
      becomes("u1");
    };
    /** The active account's own profile, once `answers.up`. */
    const activeProfile = (answers: { up: boolean }) => {
      const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
      return gqlLink.query("MyProfile", () => {
        if (!answers.up) return HttpResponse.error();
        const id = tokenStore.activeAccountId()!;
        const mine = { displayName: text(id), bio: text("Old bio"), websiteUrl: text("ada.example"), avatar: null };
        return HttpResponse.json({ data: { me: { __typename: "User", id, handle: id, ...mine } } });
      });
    };
    /** A preparation that runs `first` before it answers, and gets no answer where that says false. */
    const preparingAfter = (first: () => void | Promise<boolean>) => {
      const calls = { count: 0 };
      const handler = gqlLink.mutation("PrepareProfileUpdate", async () => {
        calls.count += 1;
        if ((await first()) === false) return HttpResponse.error();
        const write = { id: "w1", family: "REGISTRATION", canonicalProposal: "cHJvcG9zYWw=", gcAfterEpochs: 8 };
        return HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: [{ __typename: "PreparedWrite", ...write }],
              userErrors: [],
            },
          },
        });
      });
      return { handler, calls };
    };
    const typeName = () =>
      fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "Ada L" } });
    const save = () => fireEvent.click(screen.getByTestId("profileEdit.save"));
    /** The edit open as u1, a name typed; `up: false` leaves its profile unread. */
    async function typedAsU1(answers: { up: boolean }, prepare: ReturnType<typeof preparingAfter>["handler"]) {
      const signer = fakeWriteSigner();
      server.use(activeProfile(answers), prepare);
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer, reader: "MEMBER" });
      if (answers.up) await waitFor(() => expect(screen.getByTestId("profileEdit.name.input")).toHaveValue("u1"));
      else await screen.findByTestId("profile-edit-transport-error");
      typeName();
      return signer;
    }
    async function savedNothing(signer: ReturnType<typeof fakeWriteSigner>) {
      expect(await screen.findByTestId("profile-edit-submit-transport")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("profileEdit.save")).toBeEnabled());
      expect(screen.queryByTestId("profile-edit-seal-sign")).toBeNull();
      expect(signer.sign).not.toHaveBeenCalled();
    }

    it("an_edit_begun_as_one_account_whose_profile_was_unread_is_never_prepared_as_another", async () => {
      const answers = { up: false };
      const prepare = preparingAfter(() => {});
      const signer = await typedAsU1(answers, prepare.handler);
      becomes("u2");
      answers.up = true;
      save();
      await savedNothing(signer);
      expect(prepare.calls.count).toBe(0);
    });

    it("save_prepares_nothing_once_another_account_is_active", async () => {
      const prepare = preparingAfter(() => {});
      const signer = await typedAsU1({ up: true }, prepare.handler);
      becomes("u2");
      save();
      await savedNothing(signer);
      expect(prepare.calls.count).toBe(0);
    });

    it("a_switch_away_and_back_while_save_prepares_opens_no_seal", async () => {
      const prepare = preparingAfter(awayAndBack);
      const signer = await typedAsU1({ up: true }, prepare.handler);
      save();
      await savedNothing(signer);
      expect(prepare.calls.count).toBe(1);
    });

    it("the_open_seal_signs_nothing_while_another_account_is_active_and_signs_once_its_own_is_back", async () => {
      const signer = await typedAsU1({ up: true }, preparingAfter(() => {}).handler);
      save();
      const sign = await screen.findByTestId("profile-edit-seal-sign");
      becomes("u2");
      fireEvent.click(sign);
      expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
      expect(signer.sign).not.toHaveBeenCalled();
      expect(window.localStorage.getItem("cogra.profileChangePressed.u1")).toBeNull();
      expect(window.localStorage.getItem("cogra.profileChangePressed.u2")).toBeNull();
      becomes("u1");
      fireEvent.click(screen.getByTestId("profile-edit-seal-retry"));
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    });

    it("its_own_account_saves_and_signs_through_a_rotation_of_its_tokens", async () => {
      const prepare = preparingAfter(() => {});
      const signer = await typedAsU1({ up: true }, prepare.handler);
      becomes("u1");
      save();
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      expect(prepare.calls.count).toBe(1);
    });

    /** The seal over a running upload, pressed. */
    async function pressedOverAnUpload(answers: { up: boolean }, prepare: ReturnType<typeof preparingAfter>["handler"]) {
      const upload = heldUpload("m-9");
      installEncoder();
      server.use(upload.handler);
      const signer = await typedAsU1(answers, prepare);
      await pickThroughCrop();
      await waitFor(() => expect(upload.calls.count).toBe(1));
      save();
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      return { signer, upload };
    }

    it("a_switch_away_and_back_while_the_picture_goes_up_prepares_nothing", async () => {
      const prepare = preparingAfter(() => {});
      const { signer, upload } = await pressedOverAnUpload({ up: true }, prepare.handler);
      await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
      awayAndBack();
      await upload.answer("up");
      expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
      expect(prepare.calls.count).toBe(0);
      expect(signer.sign).not.toHaveBeenCalled();
    });

    it("a_switch_away_and_back_while_the_gated_change_is_prepared_signs_nothing", async () => {
      const prepare = preparingAfter(awayAndBack);
      const { signer, upload } = await pressedOverAnUpload({ up: true }, prepare.handler);
      await upload.answer("up");
      expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
      expect(prepare.calls.count).toBe(1);
      expect(signer.sign).not.toHaveBeenCalled();
    });

    it("a_gated_edit_closed_after_its_profile_was_read_again_keeps_that_profile_in_its_row", async () => {
      const answers = { up: false };
      let fail!: () => void;
      const held = new Promise<boolean>((resolve) => (fail = () => resolve(false)));
      const prepare = preparingAfter(() => held);
      const { upload } = await pressedOverAnUpload(answers, prepare.handler);
      answers.up = true;
      await upload.answer("up");
      await waitFor(() => expect(prepare.calls.count).toBe(1));
      fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
      fail();
      await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
      const [row] = await listDidntSignRows("u1");
      expect(row!.retry).toMatchObject({
        kind: "unstaged",
        payload: {
          data: { profileNode: "u1", fields: { displayName: "Ada L", bio: "Old bio", websiteUrl: "ada.example" } },
        },
      });
    });

    it("a_gated_edit_closed_with_its_profile_never_read_leaves_a_row_without_a_retry", async () => {
      const { upload } = await pressedOverAnUpload({ up: false }, preparingAfter(() => {}).handler);
      await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
      fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
      await upload.answer("up");
      await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
      const [row] = await listDidntSignRows("u1");
      expect(row!.retry).toEqual({ kind: "none" });
    });

    it("a_picture_answered_over_an_away_and_back_is_never_kept_in_the_closed_edits_row", async () => {
      const { upload } = await pressedOverAnUpload({ up: true }, preparingAfter(() => {}).handler);
      await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
      fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
      awayAndBack();
      await upload.answer("up");
      await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
      const [row] = await listDidntSignRows("u1");
      expect(row!.retry).toMatchObject({
        kind: "unstaged",
        payload: { data: { fields: { displayName: "Ada L" }, asset: null } },
      });
    });

    it("an_opening_profile_read_over_an_away_and_back_never_fills_the_edit", async () => {
      const text = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
      const theirs = { displayName: text("Bea"), bio: text("Bea's bio"), websiteUrl: text("bea.example"), avatar: null };
      const mine = { displayName: text("Ada"), bio: text("Ada's bio"), websiteUrl: text("ada.example"), avatar: null };
      /** Whether the form stood, or anything of the other account did, as each read was asked. */
      const drawn: boolean[] = [];
      server.use(
        gqlLink.query("MyProfile", () => {
          drawn.push(
            screen.queryByTestId("profileEdit.name.input") !== null ||
              screen.queryByTestId("profile-edit-transport-error") !== null,
          );
          if (drawn.length > 1)
            return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", handle: "ada", ...mine } } });
          awayAndBack();
          return HttpResponse.json({ data: { me: { __typename: "User", id: "u2", handle: "bea", ...theirs } } });
        }),
      );
      becomes("u1");
      renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
      expect(await screen.findByTestId("profileEdit.name.input")).toHaveValue("Ada");
      expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("Ada's bio");
      expect(screen.queryByTestId("profile-edit-transport-error")).toBeNull();
      expect(drawn).toEqual([false, false]);
    });

    it("an_opening_standing_read_over_an_away_and_back_never_holds_the_edit", async () => {
      const reads = { count: 0 };
      server.use(
        activeProfile({ up: true }),
        gqlLink.query("MyProfileStanding", () => {
          reads.count += 1;
          awayAndBack();
          const landing = { __typename: "Landing", state: "PENDING" };
          return HttpResponse.json({ data: { me: { __typename: "User", id: "u2", landing } } });
        }),
      );
      becomes("u1");
      renderWithProviders(<ProfileEditPage />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
        reader: "MEMBER",
      });
      await screen.findByTestId("profileEdit.name.input");
      await waitFor(() => expect(reads.count).toBe(1));
      await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
      expect(screen.queryByTestId("profileEdit.settling.line")).toBeNull();
    });

    /** Another tab went away and back before this one was told of either. */
    const awayAndBackElsewhere = () => {
      for (const [oldValue, newValue] of [
        ["u1", "u2"],
        ["u2", "u1"],
      ])
        window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue, newValue }));
    };

    const refreshed = gqlLink.mutation("RefreshSession", () => {
      const user = { __typename: "User", id: tokenStore.activeAccountId()!, accountFreeze: null };
      const auth = { __typename: "AuthSession", accessToken: "access-2", refreshToken: "refresh-2", user };
      return HttpResponse.json({ data: { refreshSession: { __typename: "AuthPayload", auth, userErrors: [] } } });
    });

    describe.each([
      ["in this tab", awayAndBack],
      ["in another tab", awayAndBackElsewhere],
    ])("away and back %s before a press (SignOutConfirm.md:75)", (_where, moves) => {
      it("save_prepares_what_was_typed_and_its_seal_signs_it", async () => {
        const prepare = preparingAfter(() => {});
        const signer = await typedAsU1({ up: true }, prepare.handler);
        // Another tab's change drops this one's access token (`token-store.ts`).
        server.use(refreshed);
        moves();
        save();
        fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
        await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
        expect(prepare.calls.count).toBe(1);
      });

      it("the_open_seal_signs_the_change_it_holds", async () => {
        const signer = await typedAsU1({ up: true }, preparingAfter(() => {}).handler);
        save();
        const sign = await screen.findByTestId("profile-edit-seal-sign");
        moves();
        fireEvent.click(sign);
        await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
      });
    });

    // The other account's profile has landed, which says nothing of this one's.
    it("another_accounts_standing_never_lets_go_of_a_change_still_settling", async () => {
      const asked: (string | null)[] = [];
      server.use(
        activeProfile({ up: true }),
        gqlLink.query("MyProfileStanding", () => {
          const id = tokenStore.activeAccountId();
          asked.push(id);
          const landing = { __typename: "Landing", state: id === "u1" ? "PENDING" : "LANDED" };
          return HttpResponse.json({ data: { me: { __typename: "User", id, landing } } });
        }),
      );
      becomes("u1");
      renderWithProviders(
        <ProfileEditScreen store={fakeIdentityStore({ keyOnDevice: true })} settlingPollMs={20} />,
        { store: signedInStore(), writeSigner: fakeWriteSigner(), reader: "MEMBER" },
      );
      await screen.findByTestId("profileEdit.settling.line");
      becomes("u2");
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      becomes("u1");
      expect(screen.getByTestId("profileEdit.settling.line")).toBeInTheDocument();
      const before = asked.length;
      await waitFor(() => expect(asked.length).toBeGreaterThan(before));
      expect(screen.getByTestId("profileEdit.settling.line")).toBeInTheDocument();
    });

    /** The next profile read answers, the account gone away and back on its way. */
    const readAgainOverAnAwayAndBack = () => {
      const text = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
      const mine = { displayName: text("u1"), bio: text("Old bio"), websiteUrl: text("ada.example"), avatar: null };
      const reads = { count: 0 };
      server.use(
        gqlLink.query("MyProfile", () => {
          reads.count += 1;
          awayAndBack();
          return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", handle: "u1", ...mine } } });
        }),
      );
      return reads;
    };

    it("a_switch_away_and_back_while_save_reads_the_profile_again_prepares_and_fills_in_nothing", async () => {
      const prepare = preparingAfter(() => {});
      const signer = await typedAsU1({ up: false }, prepare.handler);
      const reads = readAgainOverAnAwayAndBack();
      save();
      await savedNothing(signer);
      expect(reads.count).toBe(1);
      expect(prepare.calls.count).toBe(0);
      expect(screen.getByTestId("profileEdit.bio.input")).toHaveValue("");
    });

    it("a_switch_away_and_back_while_the_gated_press_reads_the_profile_again_prepares_nothing", async () => {
      const prepare = preparingAfter(() => {});
      const { signer, upload } = await pressedOverAnUpload({ up: false }, prepare.handler);
      const reads = readAgainOverAnAwayAndBack();
      await upload.answer("up");
      expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
      expect(reads.count).toBe(1);
      expect(prepare.calls.count).toBe(0);
      expect(signer.sign).not.toHaveBeenCalled();
    });

    it("save_over_a_running_upload_opens_no_seal_after_a_switch", async () => {
      const upload = heldUpload("m-9");
      installEncoder();
      server.use(upload.handler);
      const prepare = preparingAfter(() => {});
      const signer = await typedAsU1({ up: true }, prepare.handler);
      await pickThroughCrop();
      await waitFor(() => expect(upload.calls.count).toBe(1));
      becomes("u2");
      save();
      await savedNothing(signer);
      expect(prepare.calls.count).toBe(0);
      await upload.answer("up");
    });

    /** A preparation refused at `input`, and a standing read after it that says "settling" over an away and back. */
    const refusedThenSettlingElsewhere = () => {
      const calls = { count: 0 };
      const reads = { count: 0 };
      server.use(
        gqlLink.query("MyProfileStanding", () => {
          if (calls.count > 0) {
            reads.count += 1;
            awayAndBack();
          }
          const state = calls.count > 0 ? "PENDING" : "LANDED";
          return HttpResponse.json({
            data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state } } },
          });
        }),
      );
      return { handler: refusingPrepare([{ code: "BAD_INPUT", field: ["input"] }], calls), reads };
    };

    it("a_standing_read_over_a_switch_never_holds_the_edit", async () => {
      const { handler, reads } = refusedThenSettlingElsewhere();
      const signer = await typedAsU1({ up: true }, handler);
      save();
      await savedNothing(signer);
      expect(reads.count).toBe(1);
      expect(screen.queryByTestId("profileEdit.settling.line")).toBeNull();
    });

    it("a_standing_read_over_a_switch_never_closes_the_gated_seal", async () => {
      const { handler, reads } = refusedThenSettlingElsewhere();
      const { signer, upload } = await pressedOverAnUpload({ up: true }, handler);
      await upload.answer("up");
      expect(await screen.findByTestId("profile-edit-seal-retry")).toBeInTheDocument();
      // The press's own read; the edit asks again once the press has answered.
      expect(reads.count).toBeGreaterThan(0);
      expect(screen.queryByTestId("profileEdit.settling.line")).toBeNull();
      expect(signer.sign).not.toHaveBeenCalled();
    });

    it("a_gated_edit_saved_anew_keeps_its_own_fields_in_its_row_never_the_earlier_press_s", async () => {
      const answers = { up: false };
      const prepare = refusingPrepare([{ code: "DISPLAY_NAME_RESERVED", field: ["displayName"] }], { count: 0 });
      const { upload } = await pressedOverAnUpload(answers, prepare);
      answers.up = true;
      await upload.answer("up");
      await screen.findByText("That name isn't available.");
      fireEvent.change(screen.getByTestId("profileEdit.name.input"), { target: { value: "Ada M" } });
      await pickThroughCrop();
      await waitFor(() => expect(upload.calls.count).toBe(2));
      save();
      fireEvent.click(await screen.findByTestId("profile-edit-seal-sign"));
      await waitFor(() => expect(screen.getByTestId("profile-edit-seal-back")).toHaveTextContent("Close"));
      fireEvent.click(screen.getByTestId("profile-edit-seal-back"));
      await upload.answer("fail");
      await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
      const [row] = await listDidntSignRows("u1");
      expect(row!.retry).toMatchObject({ kind: "unstaged", payload: { data: { fields: { displayName: "Ada M" } } } });
    });
  });

  it("prepares at Save as before when the picture was already up", async () => {
    const upload = heldUpload("m-9");
    const seen: { input?: Record<string, unknown> } = {};
    installEncoder();
    server.use(myProfileHandler(), upload.handler, capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await pickThroughCrop();
    await upload.answer("up");
    // The row has the answer: nothing stands under the picture.
    await new Promise((resolve) => setTimeout(resolve, 20));
    fireEvent.click(screen.getByTestId("profileEdit.save"));
    await waitFor(() => expect(seen.input).toHaveProperty("avatarMediaId", "m-9"));
    await screen.findByTestId("profile-edit-seal-sign");
    expect(screen.queryByTestId("profileEditSeal.gate")).toBeNull();
  });
});

// THE STABLE-ID LAW (nodes.json `ProfileEdit`): the edit at rest wears every
// registered path its board draws at rest, and nothing unregistered under the
// screen's prefix. The states' own nodes (refused, settling, uploadError,
// undo) are proved by their own tests above.
describe("the edit and its registry (ProfileEdit.dc.html, nodes.json ProfileEdit)", () => {
  it("wears the board's registered paths at rest", async () => {
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    const registered = Object.keys(registry.screens.ProfileEdit!.nodes);
    server.use(myProfileHandler({ avatar: asset("m-old") }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    await screen.findByTestId("profileEdit.name.input");

    // The Display name field carries no corner (ProfileEdit.md:11).
    const atRest = registered.filter((path) => !/^profileEdit\.(refused|settling|uploadError|undo|name\.corner)\b/.test(path));
    for (const path of atRest) expect(screen.queryByTestId(path), path).not.toBeNull();
    const worn = [...document.querySelectorAll("[data-testid^='profileEdit.']")].map((e) => e.getAttribute("data-testid")!);
    for (const path of worn) expect(registered, path).toContain(path);
  });

  it("names the staged removal's button undo, where Remove stood", async () => {
    server.use(myProfileHandler({ avatar: asset("m-old") }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });
    fireEvent.click(await screen.findByTestId("profileEdit.remove"));
    expect(screen.getByTestId("profileEdit.undo")).toBeInTheDocument();
    expect(screen.queryByTestId("profileEdit.remove")).toBeNull();
  });
});

// THE PICTURE'S ROW (ProfileEdit.md:15-27; ProfileEdit.dc.html `state`
// picture / removed; copy-voice, *The edit*): two outlined buttons side by
// side in their short words, spoken in full; the removal staged and undone in
// place, nothing signed before the seal's own commit.
describe("the picture's row (ProfileEdit.md:15-27, :115-117)", () => {
  const removePicture = () => screen.getByRole("button", { name: "Remove picture" });
  const undoRemoval = () => screen.getByRole("button", { name: "Undo removing the picture" });

  it(":15, :17, :19 with a picture standing: Change and Remove, outlined, side by side, spoken in full", async () => {
    server.use(myProfileHandler({ avatar: asset("m-old") }));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const change = await screen.findByRole("button", { name: "Change picture" });
    expect(change).toHaveTextContent(/^Change$/);
    expect(change).toBe(screen.getByTestId("profileEdit.picture"));
    expect(removePicture()).toHaveTextContent(/^Remove$/);
    expect(removePicture()).toBe(screen.getByTestId("profileEdit.remove"));
    // The board's look: both outlined and small, one row that never wraps, 8 apart.
    for (const button of [change, removePicture()]) {
      expect(button).toHaveClass("border-outline", "text-primary", "min-h-8", "px-4");
    }
    const row = change.parentElement as HTMLElement;
    expect(removePicture().parentElement).toBe(row);
    expect(row).toHaveClass("flex", "flex-nowrap", "gap-2");
    // Beside the picture, never under it.
    expect(row.parentElement).toContainElement(screen.getByTestId("profile-edit-avatar-preview"));
    expect(row.parentElement).toHaveClass("flex", "items-center");
  });

  it(":21 a lone button reads Change picture where no picture stands", async () => {
    server.use(myProfileHandler());
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    const change = await screen.findByTestId("profileEdit.picture");
    expect(change).toHaveTextContent(/^Change picture$/);
    expect(change).toHaveAccessibleName("Change picture");
    expect(change.parentElement?.querySelectorAll("button")).toHaveLength(1);
  });

  it(":23 Remove stages the removal: the monogram at once, Undo where Remove stood, nothing signed", async () => {
    const prepare = vi.fn();
    const signer = fakeWriteSigner();
    server.use(
      myProfileHandler({ avatar: asset("m-old") }),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        prepare();
        return HttpResponse.json({ data: { prepareProfileUpdate: null } });
      }),
    );
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });

    await screen.findByRole("button", { name: "Remove picture" });
    const preview = screen.getByTestId("profile-edit-avatar-preview");
    expect(preview.querySelector("img")).toHaveAttribute("src", "https://media.test/m-old.webp");
    const slot = removePicture();
    slot.focus();
    fireEvent.click(slot);

    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toBeNull();
    // The same control, its word turned: focus stays where the press was.
    expect(undoRemoval()).toBe(slot);
    expect(slot).toHaveTextContent(/^Undo$/);
    expect(slot).toHaveFocus();
    expect(slot).toHaveAttribute("data-testid", "profileEdit.undo");
    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent(/^Change$/);
    // No line explains it (the board draws none).
    expect(screen.queryByText(/monogram/i)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(prepare).not.toHaveBeenCalled();
    expect(signer.sign).not.toHaveBeenCalled();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it(":25, :27 Undo unstages it: the picture as it stood, Remove again, the edit at rest, nothing signed", async () => {
    const prepare = vi.fn();
    const signer = fakeWriteSigner();
    server.use(
      myProfileHandler({ avatar: asset("m-old") }),
      gqlLink.mutation("PrepareProfileUpdate", () => {
        prepare();
        return HttpResponse.json({ data: { prepareProfileUpdate: null } });
      }),
    );
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });

    fireEvent.click(await screen.findByRole("button", { name: "Remove picture" }));
    const slot = undoRemoval();
    slot.focus();
    fireEvent.click(slot);

    expect(removePicture()).toBe(slot);
    expect(slot).toHaveTextContent(/^Remove$/);
    expect(slot).toHaveFocus();
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toHaveAttribute(
      "src",
      "https://media.test/m-old.webp",
    );
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
    // Save, and an Enter in a field, answer nothing.
    fireEvent.submit(screen.getByTestId("profileEdit.save").closest("form") as HTMLFormElement);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(prepare).not.toHaveBeenCalled();
    expect(signer.sign).not.toHaveBeenCalled();
    expect(screen.queryByTestId("profile-edit-seal")).toBeNull();
  });

  it("a removal staged and undone leaves the staged profile as it stands: the picture never in the change", async () => {
    const seen: { input?: Record<string, unknown> } = {};
    server.use(myProfileHandler({ avatar: asset("m-old") }), capturingUpdate(seen));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.click(await screen.findByRole("button", { name: "Remove picture" }));
    fireEvent.click(undoRemoval());
    fireEvent.change(screen.getByTestId("profileEdit.bio.input"), { target: { value: "A new bio" } });
    fireEvent.click(screen.getByTestId("profileEdit.save"));

    await waitFor(() => expect(seen.input).toBeDefined());
    // Absent, not null: the picture the profile carries is left as it stands.
    expect(seen.input).not.toHaveProperty("avatarMediaId");
    expect(await screen.findByText("A new bio")).toBeInTheDocument();
    expect(screen.queryByText(/picture removed/i)).toBeNull();
  });

  it(":117 Undo after a pick over a staged removal brings the removal back, with its own Undo", async () => {
    installEncoder();
    server.use(myProfileHandler({ avatar: asset("m-old") }), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    fireEvent.click(await screen.findByRole("button", { name: "Remove picture" }));
    await pickThroughCrop();
    const undo = screen.getByTestId("profileEdit.undo");
    expect(undo).toHaveAccessibleName("Undo");
    fireEvent.click(undo);

    expect(undoRemoval()).toBe(undo);
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toBeNull();
    expect(screen.getByTestId("profileEdit.save")).not.toBeDisabled();
    fireEvent.click(undoRemoval());
    expect(removePicture()).toBeInTheDocument();
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
  });

  it(":27, :117 Undo after a pick over a standing picture brings it back with Remove, the edit at rest", async () => {
    installEncoder();
    const signer = fakeWriteSigner();
    server.use(myProfileHandler({ avatar: asset("m-old") }), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: signer });

    // Two picks: Undo goes back past both, to what stood before the first.
    await pickThroughCrop();
    await pickThroughCrop();
    fireEvent.click(screen.getByTestId("profileEdit.undo"));

    expect(removePicture()).toBeInTheDocument();
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toHaveAttribute(
      "src",
      "https://media.test/m-old.webp",
    );
    expect(screen.getByTestId("profileEdit.acts.line")).toHaveTextContent("Nothing to sign yet");
    expect(screen.getByTestId("profileEdit.save")).toBeDisabled();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it(":21, :117 Undo after a pick with no picture brings the monogram back beside a lone Change picture", async () => {
    installEncoder();
    server.use(myProfileHandler(), uploadHandler("m-9"));
    renderWithProviders(<ProfileEditPage />, { store: signedInStore(), writeSigner: fakeWriteSigner() });

    await pickThroughCrop();
    fireEvent.click(screen.getByTestId("profileEdit.undo"));

    expect(screen.getByTestId("profileEdit.picture")).toHaveTextContent(/^Change picture$/);
    expect(screen.queryByTestId("profileEdit.undo")).toBeNull();
    expect(screen.getByTestId("profile-edit-avatar-preview").querySelector("img")).toBeNull();
  });
});
