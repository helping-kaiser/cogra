// The picture's own flow from the head's change badge (Profile.md:65):
// AvatarCrop → AvatarSeal → the signed change, staged picture-only.

import { createHash } from "node:crypto";

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { HttpResponse } from "msw/http";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { UserError } from "@/lib/api/outcome";
import { avatarExpectation } from "@/lib/compose/payload-expectation";
import { listDidntSignRows, resetDidntSignForTests } from "@/lib/didnt-sign/rows";
import { holdPicture, heldPicture, releaseHeldPicture } from "@/lib/profile/held-picture";
import { PROFILE_SIGNED, resetProfileChangeForTests } from "@/lib/profile/profile-change";
import { readSignedProfile, resetSignedProfileForTests } from "@/lib/profile/signed-profile";
import { settleReaderState } from "@/lib/session/reader-state";
import { createTokenStore, tokenStore } from "@/lib/session/token-store";
import { expectation, profileUpdate } from "@/lib/signing/intent";
import type { WriteResult } from "@/lib/signing/write-signer";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { NO_WORD_BACK_LINE } from "@/lib/ui/error-messages";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeWriteSigner } from "@/test/registration";
import { fakeIdentityStore, holdKeyRead } from "@/test/identity";
import { stagedEdit, stagedWriteState } from "@/test/staged-edits";
import { meAttachedElsewhere } from "@/test/invites";
import { AvatarFlowScreen } from "./avatar-flow-screen";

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
          websiteUrl: { __typename: "ModeratedText", value: "ada.example", status: "NORMAL" },
          avatar: null,
        },
      },
    }),
  );
}

/** Captures what the change actually carried, which is the whole question. */
function capturingPrepare(seen: { input?: Record<string, unknown>; calls: number }) {
  return gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
    seen.calls += 1;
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

/** The digest of what `installEncoder`'s canvas encodes to, by Node's own crypto. */
const ENCODED_DIGEST = createHash("sha256").update(new Uint8Array(8)).digest("hex");

function uploadHandler(id: string) {
  return gqlLink.mutation("UploadMedia", () =>
    HttpResponse.json({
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
    }),
  );
}

/** jsdom has no canvas and no WebP encoder, so the encode is stubbed whole. */
function installEncoder(bytes = 8) {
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
      return new Blob([new Uint8Array(new ArrayBuffer(bytes)) as BlobPart], { type });
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:preview", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
}

function face() {
  return new File([new Uint8Array([1, 2, 3]) as BlobPart], "face.jpg", { type: "image/jpeg" });
}

function draw(signer = fakeWriteSigner(), store = fakeIdentityStore({ keyOnDevice: true })) {
  renderWithProviders(
    <>
      <AvatarFlowScreen store={store} />
      <CarriedSnackbar />
    </>,
    { store: signedInStore(), writeSigner: signer },
  );
  return signer;
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
  replace.mockClear();
  releaseHeldPicture();
  resetProfileChangeForTests();
});

// AvatarCrop.md:17-23 — the crop, opened from the badge.
describe("the crop, opened from the head's change badge", () => {
  it("opens on the picked picture, titled Your picture, with Next pinned", async () => {
    installEncoder();
    holdPicture(face());
    server.use(myProfileHandler());
    draw();
    expect(await screen.findByRole("heading", { name: "Your picture" })).toBeInTheDocument();
    expect(screen.getByTestId("avatarCrop.next")).toHaveTextContent("Next");
  });

  it("goes back to its opener, the profile, from the arrow, nothing signed (seam 335, 325-2)", async () => {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 };
    server.use(myProfileHandler(), capturingPrepare(seen));
    draw();
    fireEvent.click(await screen.findByLabelText("Back to your profile"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
    expect(seen.calls).toBe(0);
    // The pick is nobody's once the flow is left.
    expect(heldPicture()).toBeNull();
  });

  it("leaves the flow from the X, nothing signed", async () => {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 };
    server.use(myProfileHandler(), capturingPrepare(seen));
    draw();
    fireEvent.click(await screen.findByLabelText("Leave"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
    expect(seen.calls).toBe(0);
  });

  it("returns to the profile when nothing was picked (a reload, a typed address)", async () => {
    server.use(myProfileHandler());
    draw();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/profile"));
    expect(screen.queryByTestId("avatarCrop")).toBeNull();
  });

  it("opens the picture's own seal from Next, never the edit (AvatarCrop.md:17)", async () => {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
    server.use(myProfileHandler(), uploadHandler("m-9"), capturingPrepare(seen));
    const signer = draw();
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    expect(await screen.findByTestId("avatar-seal")).toBeInTheDocument();
    expect(screen.queryByTestId("profile-edit")).toBeNull();
    // Next stages the change and signs nothing; the seal's commit does.
    expect(signer.signStaged).not.toHaveBeenCalled();
  });
});

// AvatarCrop.md:49-63 — a picked file refused at the pick opens the crop
// empty, its line under the circle, Next dimmed and moving nothing on.
describe("a pick refused at the pick, from the badge", () => {
  function clip() {
    return new File([new Uint8Array([0, 0, 0, 0x18]) as BlobPart], "clip.mp4", { type: "video/mp4" });
  }
  function movingGif() {
    const header = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0];
    const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0x00];
    return new File([new Uint8Array([...header, ...frame, ...frame, 0x3b]) as BlobPart], "wave.gif", { type: "image/gif" });
  }
  function undecodable() {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new DOMException("The source image could not be decoded.", "InvalidStateError");
      }),
    );
    return new File([new Uint8Array([1, 2, 3]) as BlobPart], "face.heic", { type: "image/heic" });
  }

  it.each([
    ["a video", () => clip(), "That file isn't a picture CoGra can read."],
    ["a moving GIF", () => movingGif(), "That GIF moves, and CoGra can't take a moving GIF here. A still one is fine."],
    ["a file this browser cannot decode", () => undecodable(), "That file isn't a picture CoGra can read."],
  ])("opens the crop empty under the line for %s, uploading nothing", async (_kind, picked, line) => {
    installEncoder();
    holdPicture(picked());
    const upload = vi.fn();
    server.use(
      myProfileHandler(),
      gqlLink.mutation("UploadMedia", () => {
        upload();
        return HttpResponse.json({ data: { uploadMedia: null } });
      }),
    );
    draw();
    expect((await screen.findByTestId("avatarCrop.refusal")).textContent).toBe(line);
    expect(screen.getByTestId("avatar-crop-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("avatarCrop.viewport")).toBeNull();
    expect(screen.queryByRole("slider", { name: "Zoom" })).toBeNull();
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeDisabled();
    fireEvent.click(next);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("avatar-seal")).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });

  it("goes back to the profile from the arrow, the refused pick let go", async () => {
    installEncoder();
    holdPicture(clip());
    server.use(myProfileHandler());
    draw();
    await screen.findByTestId("avatarCrop.refusal");
    fireEvent.click(screen.getByLabelText("Back to your profile"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
    expect(heldPicture()).toBeNull();
  });

  it("frames a good pick made after a refused one", async () => {
    installEncoder();
    holdPicture(clip());
    server.use(myProfileHandler(), uploadHandler("m-9"));
    const first = renderWithProviders(<AvatarFlowScreen store={fakeIdentityStore({ keyOnDevice: true })} />, {
      store: signedInStore(),
      writeSigner: fakeWriteSigner(),
    });
    await screen.findByTestId("avatarCrop.refusal");
    fireEvent.click(screen.getByLabelText("Back to your profile"));
    first.unmount();
    // The badge again, a picture this time.
    holdPicture(face());
    draw();
    expect(await screen.findByTestId("avatarCrop.viewport")).toBeInTheDocument();
    expect(screen.queryByTestId("avatarCrop.refusal")).toBeNull();
    expect(screen.queryByTestId("avatar-crop-empty")).toBeNull();
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(await screen.findByTestId("avatar-seal")).toBeInTheDocument();
  });
});

describe("the avatar-only prepare", () => {
  it("stages the picture alone: no name, bio or website on the wire", async () => {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
    server.use(myProfileHandler(), uploadHandler("m-9"), capturingPrepare(seen));
    draw();
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    // The prepare rides the press, once the picture is up.
    expect(seen.calls).toBe(0);
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    await waitFor(() => expect(seen.input).toEqual({ avatarMediaId: "m-9" }));
  });

  // Round 87: `avatarCrop.refusal` keeps `gif` and `unreadable` alone; a
  // picture is never refused for its size on the device (jakob 2026-12-11).
  it("never refuses a picture for its size on the crop, an encode over ten mebibytes uploading", async () => {
    installEncoder(11 * 1024 * 1024);
    holdPicture(face());
    const upload = vi.fn();
    server.use(
      myProfileHandler(),
      gqlLink.mutation("UploadMedia", () => {
        upload();
        // No answer: the press only has to reach the server, never a size refusal.
        return HttpResponse.error();
      }),
    );
    draw();
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("avatarCrop.refusal")).toBeNull();
    expect(screen.queryByText(/too big/)).toBeNull();
  });
});

// AvatarSeal.md — the seal in the flow.
describe("the picture's seal in its flow", () => {
  async function toSeal(signer = fakeWriteSigner()) {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
    server.use(myProfileHandler(), uploadHandler("m-9"), capturingPrepare(seen));
    draw(signer);
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    return signer;
  }

  it("signs the change, lands on the profile and confirms in the snackbar", async () => {
    const signer = await toSeal();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent(
      "Signed — your profile shows it now, still settling.",
    );
    // AvatarSeal.md:37 "the profile shows the change": the head wears the new
    // picture — and no other field — until its next read answers.
    expect(readSignedProfile("u1")).toEqual({ avatar: { id: "m-9", url: "https://media.test/m-9.webp" } });
  });

  // W-HUSK-COMPARE-ATTACHED (AvatarSeal.md, the key-absent notice): a slot key
  // the account has not attached is no key here, and nothing signs.
  it("puts the key-absent notice there when this browser's key is not the account's attached key", async () => {
    server.use(meAttachedElsewhere());
    const signer = await toSeal();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatar-seal-key-absent")).toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("brings the crop back, one stage behind, from Back and the arrow (AvatarSeal.md:41-43)", async () => {
    await toSeal();
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    expect(await screen.findByTestId("avatarCrop")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    fireEvent.click(screen.getByLabelText("Back a step"));
    expect(await screen.findByTestId("avatarCrop")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("leaves the flow from the X, nothing signed (AvatarSeal.md:45)", async () => {
    const signer = await toSeal();
    fireEvent.click(screen.getByLabelText("Leave"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  it("returns to the crop from the bug notice's Not now, signing nothing (AvatarSeal.md:35)", async () => {
    const refused = fakeWriteSigner();
    refused.signStaged = vi.fn(async (staged: { id: string }) => ({
      kind: "refused" as const,
      id: staged.id,
      errors: [{ message: "no", code: "BAD_INPUT" as const, field: ["avatar"] }],
    }));
    await toSeal(refused);
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatar-seal-bug")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("avatar-seal-not-now"));
    expect(await screen.findByTestId("avatarCrop")).toBeInTheDocument();
  });
});

/** An upload the test answers when it chooses: ok, a failure, or the server's refusal. */
function heldUpload() {
  let answer: (how: "ok" | "fail" | "refuse" | "limit") => void = () => {};
  const calls = { count: 0 };
  const handler = gqlLink.mutation("UploadMedia", async () => {
    calls.count += 1;
    const how = await new Promise<"ok" | "fail" | "refuse" | "limit">((resolve) => {
      answer = resolve;
    });
    if (how === "fail") return HttpResponse.error();
    if (how === "limit") {
      return HttpResponse.json({
        data: {
          uploadMedia: {
            __typename: "UploadMediaPayload",
            media: null,
            userErrors: [{ __typename: "UserError", code: "RATE_LIMITED", message: "too many uploads", field: null }],
          },
        },
      });
    }
    if (how === "refuse") {
      return HttpResponse.json({
        data: {
          uploadMedia: {
            __typename: "UploadMediaPayload",
            media: null,
            userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "not a picture", field: ["file"] }],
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
            id: "m-9",
            url: "https://media.test/m-9.webp",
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
  return { handler, calls, answer: (how: "ok" | "fail" | "refuse" | "limit") => answer(how) };
}

// AvatarSeal.md:13-23 — the seal opens at once, its upload behind the gate;
// a press held at the gate is the act (design/readme.md, round 50).
describe("the picture's seal waits on its upload", () => {
  async function toGate(signer = fakeWriteSigner()) {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
    const upload = heldUpload();
    server.use(myProfileHandler(), upload.handler, capturingPrepare(seen));
    draw(signer);
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    await waitFor(() => expect(upload.calls.count).toBe(1));
    return { signer, seen, upload };
  }

  it("opens before the picture is up, the gate running over the foot and Sign the change live (:13)", async () => {
    await toGate();
    const gate = screen.getByTestId("avatarSeal.gate");
    expect(gate).toHaveAttribute("data-testid-key", "uploading");
    expect(screen.getByTestId("avatarSeal.gate.line")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the picture.",
    );
    expect(screen.getByTestId("avatar-seal-sign")).toBeEnabled();
  });

  it("holds a press until the picture is up, then prepares and signs once (:13)", async () => {
    const { signer, seen, upload } = await toGate();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    // From the press itself Back reads Close (:63).
    expect(await screen.findByTestId("avatar-seal-back")).toHaveTextContent("Close");
    expect(seen.calls).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
    upload.answer("ok");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(seen.input).toEqual({ avatarMediaId: "m-9" });
    expect(signer.signStaged).toHaveBeenCalledTimes(1);
    expect(readSignedProfile("u1")).toEqual({ avatar: { id: "m-9", url: "https://media.test/m-9.webp" } });
  });

  // AvatarSeal.md (round 88 lane E, jakob 2026-12-16, point 25): an upload the
  // server refused with RATE_LIMITED reads the limit sentence in the gate,
  // `Signing waits for it.` and Retry staying, the failed foot's key kept.
  it("avatar_seal_md_a_rate_limited_upload_reads_the_limit_sentence_with_retry", async () => {
    const { upload } = await toGate();
    upload.answer("limit");
    const gate = await screen.findByTestId("avatarSeal.gate.message");
    expect(gate).toHaveTextContent(/^Limit reached for now\.$/);
    expect(screen.getByTestId("avatarSeal.gate.wait")).toHaveTextContent("Signing waits for it.");
    expect(screen.getByTestId("avatarSeal.gate")).toHaveAttribute("data-testid-key", "upload-failed");
    expect(screen.getByTestId("avatarSeal.gate.retry")).toHaveTextContent("Retry");
  });

  it("reads the gate's fault with Retry and disables the commit when the upload fails, no Remove it (:15, :19)", async () => {
    const { upload } = await toGate();
    upload.answer("fail");
    const gate = await screen.findByTestId("avatarSeal.gate.message");
    expect(gate).toHaveTextContent("One picture didn't upload.");
    expect(gate).toHaveClass("text-error");
    expect(screen.getByTestId("avatarSeal.gate.wait")).toHaveTextContent("Signing waits for it.");
    expect(screen.getByTestId("avatarSeal.gate")).toHaveAttribute("data-testid-key", "upload-failed");
    expect(screen.getByTestId("avatarSeal.gate.retry")).toHaveTextContent("Retry");
    expect(screen.getByTestId("avatar-seal-sign")).toBeDisabled();
    expect(screen.queryByText("Remove it")).toBeNull();
  });

  it("drops a held press when its upload fails: Sign the change and Back again, nothing signed (:21)", async () => {
    const { signer, seen, upload } = await toGate();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatar-seal-back")).toHaveTextContent("Close");
    upload.answer("fail");
    await screen.findByTestId("avatarSeal.gate.message");
    await waitFor(() => expect(screen.getByTestId("avatar-seal-back")).toHaveTextContent("Back"));
    expect(screen.getByTestId("avatar-seal-sign")).toHaveTextContent("Sign the change");
    expect(seen.calls).toBe(0);
    expect(signer.signStaged).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("starts the upload again from Retry, the gate running and the commit live, signing nothing until pressed (:23)", async () => {
    const { signer, upload } = await toGate();
    upload.answer("fail");
    fireEvent.click(await screen.findByTestId("avatarSeal.gate.retry"));
    await waitFor(() => expect(upload.calls.count).toBe(2));
    expect(screen.getByTestId("avatarSeal.gate.line")).toHaveTextContent(
      "Uploading 0 of 1 — signing waits for the picture.",
    );
    expect(screen.getByTestId("avatar-seal-sign")).toBeEnabled();
    upload.answer("ok");
    await waitFor(() => expect(screen.queryByTestId("avatarSeal.gate")).toBeNull());
    expect(signer.signStaged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
  });

  it("reads a refused upload's fact alone, no Retry, the commit disabled and Back to the crop (:17)", async () => {
    const { upload } = await toGate();
    upload.answer("refuse");
    const message = await screen.findByTestId("avatarSeal.gate.message");
    expect(message).toHaveTextContent("One picture didn't upload.");
    expect(message).toHaveClass("text-error");
    expect(screen.getByTestId("avatarSeal.gate")).toHaveAttribute("data-testid-key", "upload-refused");
    expect(screen.queryByTestId("avatarSeal.gate.wait")).toBeNull();
    expect(screen.queryByTestId("avatarSeal.gate.retry")).toBeNull();
    expect(screen.getByTestId("avatar-seal-sign")).toBeDisabled();
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    expect(await screen.findByTestId("avatarCrop")).toBeInTheDocument();
  });

  it("goes on after Close on a held press: the upload finishes and the signing proceeds (:65; readme)", async () => {
    const { signer, upload } = await toGate();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    fireEvent.click(await screen.findByTestId("avatar-seal-back"));
    expect(push).toHaveBeenCalledWith("/profile", { scroll: false });
    upload.answer("ok");
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
  });
});

// AvatarCrop.md:23-29 — from the badge, the crop holds while the last profile
// or picture change has not landed, and lets go once it lands.
describe("the crop holds while the last change settles", () => {
  function standingHandler(states: readonly ("PENDING" | "LANDED")[]) {
    let read = 0;
    return gqlLink.query("MyProfileStanding", () => {
      const state = states[Math.min(read, states.length - 1)];
      read += 1;
      return HttpResponse.json({
        data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state } } },
      });
    });
  }

  function drawHeld(pollMs: number) {
    renderWithProviders(
      <AvatarFlowScreen store={fakeIdentityStore({ keyOnDevice: true })} settlingPollMs={pollMs} />,
      { store: signedInStore(), writeSigner: fakeWriteSigner(), reader: "MEMBER" },
    );
  }

  // Profile.md:131: the hold looks "never at whether their Registration has
  // landed", which is what an applicant's PENDING says.
  it("a_hold_already_taken_never_holds_an_account_that_turns_out_an_applicant", async () => {
    installEncoder();
    holdPicture(face());
    server.use(myProfileHandler(), standingHandler(["PENDING"]));
    drawHeld(60_000);
    await screen.findByTestId("avatarCrop.settling.line");
    act(() => settleReaderState("APPLICANT", "u1"));
    expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
    expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
  });

  it("keeps Next inert under the settling line, the seal never opening", async () => {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 };
    server.use(myProfileHandler(), capturingPrepare(seen), standingHandler(["PENDING"]));
    drawHeld(60_000);
    expect(await screen.findByTestId("avatarCrop.settling.line")).toHaveTextContent(
      "Your last change is still settling.",
    );
    const next = screen.getByTestId("avatarCrop.next");
    expect(next).toBeDisabled();
    fireEvent.click(next);
    expect(screen.queryByTestId("avatar-seal")).toBeNull();
    expect(seen.calls).toBe(0);
  });

  it("lets Next answer once the last change lands", async () => {
    installEncoder();
    holdPicture(face());
    server.use(myProfileHandler(), standingHandler(["PENDING", "LANDED"]));
    drawHeld(20);
    await screen.findByTestId("avatarCrop.settling");
    await waitFor(() => expect(screen.queryByTestId("avatarCrop.settling")).toBeNull());
    expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
  });

  it("holds nothing when the profile reads landed", async () => {
    installEncoder();
    holdPicture(face());
    server.use(myProfileHandler(), standingHandler(["LANDED"]));
    drawHeld(60_000);
    await screen.findByRole("heading", { name: "Your picture" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("avatarCrop.settling")).toBeNull();
    expect(screen.getByTestId("avatarCrop.next")).toBeEnabled();
  });

  // A standing another account was answered says nothing of this one's.
  describe("the account changes while the standing is read", () => {
    const becomes = (accountId: string) =>
      tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
    const standing = (state: () => string, reads: { count: number }) =>
      gqlLink.query("MyProfileStanding", () => {
        reads.count += 1;
        const landing = { __typename: "Landing", state: state() };
        return HttpResponse.json({ data: { me: { __typename: "User", id: "u1", landing } } });
      });
    const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    const open = () => {
      holdPicture(face());
      installEncoder();
      renderWithProviders(<AvatarFlowScreen store={fakeIdentityStore({ keyOnDevice: true })} settlingPollMs={5} />, {
        store: signedInStore(),
        writeSigner: fakeWriteSigner(),
        reader: "MEMBER",
      });
    };

    it("an_opening_read_over_an_away_and_back_holds_nothing", async () => {
      const reads = { count: 0 };
      server.use(
        myProfileHandler(),
        standing(() => {
          becomes("u2");
          becomes("u1");
          return "PENDING";
        }, reads),
      );
      open();
      await screen.findByTestId("avatarCrop.next");
      await waitFor(() => expect(reads.count).toBeGreaterThan(0));
      await settled();
      expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
    });

    it("a_held_crop_is_never_let_go_by_another_accounts_standing", async () => {
      const reads = { count: 0 };
      let theirs = "PENDING";
      server.use(
        myProfileHandler(),
        standing(() => (tokenStore.activeAccountId() === "u1" ? theirs : "LANDED"), reads),
      );
      open();
      await screen.findByTestId("avatarCrop.settling.line");
      act(() => becomes("u2"));
      await settled();
      expect(screen.getByTestId("avatarCrop.settling.line")).toBeInTheDocument();
      // The owner back, its own landing lets the crop go.
      act(() => becomes("u1"));
      theirs = "LANDED";
      await waitFor(() => expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull());
    });
  });
});

// SealSigning.md:31, SigningAfterClose.md:27: Retry asks the same signing
// again. A second change prepared beside a first that may still land is
// signed, and paid for, twice.
describe("the seal's Retry asks the same signing again", () => {
  type Answer = (ids: readonly string[]) => WriteResult[];
  const lost: Answer = (ids) => ids.map((id) => ({ kind: "failed", id, cause: new Error("no answer") }));
  const done: Answer = (ids) => ids.map((id) => ({ kind: "done", id, state: "RELAYING" }));
  const refusedAs =
    (code: UserError["code"]): Answer =>
    (ids) =>
      ids.map((id) => ({ kind: "refused", id, errors: [{ code, message: "", field: null }] }));

  /** The prepares, each staging a write of its own: w1, w2, … */
  function prepares() {
    const named: unknown[] = [];
    server.use(
      gqlLink.mutation("PrepareProfileUpdate", ({ variables }) => {
        named.push((variables as { input: { avatarMediaId?: string } }).input.avatarMediaId);
        return HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: `w${named.length}`,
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
    return named;
  }

  /** The seal over m-9, its first signing left as `first` says, with no answer by default: the fault line stands. */
  async function atTheFault(again: Answer, handshakeIds: string[] = [], first: Answer = lost) {
    installEncoder();
    holdPicture(face());
    server.use(myProfileHandler(), uploadHandler("m-9"));
    const named = prepares();
    const signed: string[] = [];
    const signAgain = vi.fn(async (ids: readonly string[]) => again(ids));
    const store = fakeIdentityStore({ keyOnDevice: true, handshakeIds });
    draw(
      fakeWriteSigner({
        signStaged: vi.fn(async (staged) => {
          signed.push(staged.id);
          return signed.length === 1 ? first([staged.id])[0]! : done([staged.id])[0]!;
        }),
        signAgain,
      }),
      store,
    );
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    fireEvent.click(await screen.findByTestId("avatar-seal-sign"));
    await screen.findByTestId("avatar-seal-retry");
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
    return { named, signed, signAgain, store };
  }
  const retry = () => fireEvent.click(screen.getByTestId("avatar-seal-retry"));
  const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

  it("a_change_that_lands_on_retry_is_taken_and_never_prepared_twice", async () => {
    const { named, signed, signAgain } = await atTheFault(done);
    retry();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(signAgain).toHaveBeenCalledWith(["w1"], expect.anything());
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
    expect(readSignedProfile("u1")).toEqual({ avatar: { id: "m-9", url: "https://media.test/m-9.webp" } });
  });

  // NetworkError.md:11, :13: the approval left, so the notice whose words are
  // `Nothing was signed` never answers it, and Retry asks the same signing.
  it("a_first_press_whose_approval_got_no_word_back_never_reads_nothing_was_signed", async () => {
    const { named, signed, signAgain } = await atTheFault(done, [], refusedAs("APPROVAL_OUTCOME_UNKNOWN"));
    expect(screen.queryByTestId("avatar-seal-bug")).toBeNull();
    expect(screen.queryByText(/Nothing was signed/)).toBeNull();
    retry();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain.mock.calls.map(([ids]) => ids)).toEqual([["w1"]]);
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
  });

  // NetworkError.md:11: `That didn't send.` is for an approval known never to
  // have left; where the server cannot say, it may have (seam 887).
  describe("an approval that may have left", () => {
    const line = () => screen.getByTestId("avatar-seal-offline");

    it("reads_that_it_may_have_gone_through_when_its_state_cannot_be_read", async () => {
      server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
      await atTheFault(lost);
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
    });

    it("known_never_to_have_left_it_reads_that_it_did_not_send", async () => {
      server.use(stagedWriteState("AWAITING_PRE_SIGN"));
      await atTheFault(lost);
      expect(line()).toHaveTextContent("That didn't send. Try again.");
    });

    it("a_signing_that_threw_is_asked_after_and_never_reads_that_it_did_not_send_unless_known", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { signAgain } = await atTheFault(done, [], () => {
        throw new Error("storage");
      });
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
      signAgain.mockRejectedValueOnce(new Error("storage"));
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await settled();
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
    });

    it("a_first_press_refused_as_another_account_never_reads_nothing_was_signed", async () => {
      const { named } = await atTheFault(done, [], (ids) => {
        tokenStore.save({ accessToken: "access-2", refreshToken: "refresh-2", accountId: "u2" });
        return refusedAs("NOT_FOUND")(ids);
      });
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
      expect(screen.queryByTestId("avatar-seal-bug")).toBeNull();
      expect(named).toEqual(["m-9"]);
    });

    it("reads_so_when_the_host_says_its_answer_was_not_recorded_and_after_a_retry_that_found_it_unconfirmed", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { signAgain } = await atTheFault(
        refusedAs("APPROVAL_OUTCOME_UNKNOWN"),
        [],
        refusedAs("APPROVAL_OUTCOME_UNKNOWN"),
      );
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await settled();
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
    });

    // NetworkError.md:17, :19: the asking needs no key.
    it("a_retry_without_the_key_asks_the_server_first_and_finishes_as_taken", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { named, signed, signAgain, store } = await atTheFault(done);
      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      server.use(stagedWriteState("RELAYING"));
      retry();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
      expect(signAgain).not.toHaveBeenCalled();
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
    });

    it("a_retry_without_the_key_keeps_the_line_until_the_server_says_it_was_not_taken", async () => {
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      const { named, signed, signAgain, store } = await atTheFault(done);
      vi.spyOn(store, "actorKey").mockResolvedValue(null);
      const cleared = vi.spyOn(store, "clearHandshake");
      retry();
      await settled();
      expect(line()).toHaveTextContent(NO_WORD_BACK_LINE);
      expect(screen.queryByTestId("avatar-seal-key-absent")).toBeNull();
      server.use(stagedWriteState("AWAITING_APPROVAL"));
      retry();
      expect(await screen.findByTestId("avatar-seal-key-absent")).toBeInTheDocument();
      expect(signAgain).not.toHaveBeenCalled();
      expect(cleared).not.toHaveBeenCalled();
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
    });
  });

  it("a_retry_with_no_answer_keeps_the_same_signing_for_the_next_retry", async () => {
    const { named, signed, signAgain } = await atTheFault(lost);
    retry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await settled();
    fireEvent.click(await screen.findByTestId("avatar-seal-retry"));
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(2));
    await settled();
    expect(signAgain.mock.calls.map(([ids]) => ids)).toEqual([["w1"], ["w1"]]);
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
  });

  it("a_change_nothing_of_which_can_land_is_prepared_afresh_once", async () => {
    server.use(stagedWriteState("AWAITING_PRE_SIGN"));
    const { named, signed, signAgain } = await atTheFault(refusedAs("FORBIDDEN"));
    retry();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(named).toEqual(["m-9", "m-9"]);
    expect(signed).toEqual(["w1", "w2"]);
  });

  it("a_refused_ask_over_an_approval_the_server_holds_unconfirmed_prepares_nothing", async () => {
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    const { named, signed, signAgain } = await atTheFault(refusedAs("FORBIDDEN"));
    retry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await settled();
    expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
  });

  // A refusal can spend what this device kept to approve the write with; then
  // nobody can approve it any more, and asking it again would never end.
  it("a_write_past_its_pre_signature_with_nothing_kept_here_is_prepared_afresh", async () => {
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const { named, signed, signAgain } = await atTheFault(refusedAs("INTERNAL"));
    retry();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(named).toEqual(["m-9", "m-9"]);
    expect(signed).toEqual(["w1", "w2"]);
  });

  it("a_refused_ask_whose_material_is_still_kept_here_prepares_nothing", async () => {
    server.use(stagedWriteState("AWAITING_APPROVAL"));
    const { named, signed, signAgain } = await atTheFault(refusedAs("INTERNAL"), ["w1"]);
    retry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await settled();
    expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
  });

  it("a_change_let_go_of_with_its_fate_unread_is_asked_after_again_never_signed_again", async () => {
    server.use(gqlLink.query("StagedWrite", () => HttpResponse.error()));
    const { named, signed, signAgain } = await atTheFault(refusedAs("FORBIDDEN"));
    retry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    await settled();
    expect(named).toEqual(["m-9"]);
    server.use(stagedWriteState("AWAITING_PRE_SIGN"));
    fireEvent.click(await screen.findByTestId("avatar-seal-retry"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(named).toEqual(["m-9", "m-9"]);
    expect(signed).toEqual(["w1", "w2"]);
  });

  // AvatarSeal.md:83, :89: a change refused because the last one is in flight.
  it("a_prepare_refused_while_the_last_change_settles_holds_the_crop_never_the_bug_notice", async () => {
    installEncoder();
    holdPicture(face());
    let landing = "LANDED";
    server.use(
      myProfileHandler(),
      uploadHandler("m-9"),
      gqlLink.query("MyProfileStanding", () =>
        HttpResponse.json({
          data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state: landing } } },
        }),
      ),
      gqlLink.mutation("PrepareProfileUpdate", () =>
        HttpResponse.json({
          data: {
            prepareProfileUpdate: {
              __typename: "PreparePayload",
              writes: null,
              userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "in flight", field: ["input"] }],
            },
          },
        }),
      ),
    );
    const signer = draw();
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    landing = "PENDING";
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatarCrop.settling.line")).toHaveTextContent(
      "Your last change is still settling.",
    );
    expect(screen.queryByTestId("avatar-seal-bug")).toBeNull();
    expect(signer.signStaged).not.toHaveBeenCalled();
  });

  // AvatarSeal.md:95: the seal closes, the feed's card stands, never the bug notice.
  it("a_change_that_expired_closes_the_seal_and_prepares_nothing", async () => {
    server.use(stagedWriteState("EXPIRED"));
    const { named, signed, signAgain } = await atTheFault(refusedAs("STAGED_WRITE_EXPIRED"));
    retry();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).toHaveBeenCalledTimes(1);
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
  });

  /** Back to the crop, Next again: the picture goes up anew, as another asset. */
  async function framedAnew() {
    server.use(uploadHandler("m-10"));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await waitFor(() => expect(screen.queryByTestId("avatar-seal-sign")).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId("avatarSeal.gate")).toBeNull());
  }

  it("a_picture_framed_anew_is_signed_as_its_own_change_never_as_the_first_one", async () => {
    server.use(stagedWriteState("AWAITING_PRE_SIGN"));
    const { named, signed, signAgain } = await atTheFault(done);
    await framedAnew();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
    expect(signAgain).not.toHaveBeenCalled();
    expect(named).toEqual(["m-9", "m-10"]);
    expect(signed).toEqual(["w1", "w2"]);
    expect(readSignedProfile("u1")).toEqual({ avatar: { id: "m-10", url: "https://media.test/m-10.webp" } });
  });

  // AvatarSeal.md:83, AvatarCrop.md:25: one change is in flight at a time.
  it("a_picture_framed_anew_while_the_first_may_be_landing_prepares_nothing_and_holds_the_crop", async () => {
    server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
    const { named, signed, signAgain } = await atTheFault(done);
    await framedAnew();
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatarCrop.settling.line")).toHaveTextContent(
      "Your last change is still settling.",
    );
    expect(signAgain).not.toHaveBeenCalled();
    expect(named).toEqual(["m-9"]);
    expect(signed).toEqual(["w1"]);
    expect(screen.queryByTestId("avatar-seal-bug")).toBeNull();
  });

  it("a_seal_closed_after_its_attempt_was_retired_leaves_a_row_without_the_retired_writes", async () => {
    const idb = new IDBFactory();
    resetDidntSignForTests(() => idb);
    server.use(stagedWriteState("AWAITING_PRE_SIGN"));
    const { signAgain } = await atTheFault(refusedAs("FORBIDDEN"));
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    let asked = 0;
    server.use(
      gqlLink.mutation("PrepareProfileUpdate", async () => {
        asked += 1;
        await out;
        return HttpResponse.error();
      }),
    );
    retry();
    await waitFor(() => expect(asked).toBe(1));
    expect(signAgain).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    answer();
    await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
    const [row] = await listDidntSignRows("u1");
    expect(row!.retry).toMatchObject({ kind: "unstaged", payload: { data: { asset: { mediaId: "m-9" } } } });
  });

  it("a_seal_closed_while_its_retry_asks_leaves_a_row_that_asks_the_same_writes", async () => {
    const idb = new IDBFactory();
    resetDidntSignForTests(() => idb);
    let answer!: () => void;
    const out = new Promise<void>((resolve) => (answer = resolve));
    const { signAgain } = await atTheFault(lost);
    signAgain.mockImplementation(async (ids) => {
      await out;
      return lost(ids);
    });
    retry();
    await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("avatar-seal-back"));
    answer();
    await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
    const [row] = await listDidntSignRows("u1");
    expect(row!.retry).toMatchObject({ kind: "staged", writeIds: ["w1"] });
  });

  // THE STAGED WRITES ARE READ AS THE ACTIVE ACCOUNT'S (query.rs, `stagedWrite`),
  // so after a switch another account's answers say nothing of this change.
  describe("the account changes while the first signing is asked about", () => {
    /** What a switch in another tab leaves behind: the shared store names `accountId`. */
    const becomes = (accountId: string) =>
      createTokenStore().save({ accessToken: "access-2", refreshToken: "refresh-2", accountId });
    /** Every staged write unknown, as the server answers an account it is not of. */
    const notTheirs = (before: () => void = () => {}) =>
      gqlLink.query("StagedWrite", () => {
        before();
        return HttpResponse.json({ data: { stagedWrite: null } });
      });
    /** The seal still offers its Retry, and nothing went out or was said of the change. */
    async function nothingWasDecided(named: unknown[]) {
      await settled();
      expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      expect(named).toEqual(["m-9"]);
    }

    it("a_switch_while_it_is_signed_again_clears_and_forgets_nothing", async () => {
      server.use(notTheirs());
      const { named, signed, signAgain, store } = await atTheFault((ids) => {
        becomes("u2");
        return refusedAs("FORBIDDEN")(ids);
      });
      const cleared = vi.spyOn(store, "clearHandshake");
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await nothingWasDecided(named);
      expect(cleared).not.toHaveBeenCalled();
      // The owner back, the same signing is asked again: it was remembered.
      act(() => becomes("u1"));
      signAgain.mockImplementation(async (ids) => done(ids));
      retry();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
      expect(signAgain.mock.calls.map(([ids]) => ids)).toEqual([["w1"], ["w1"]]);
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
    });

    it("a_switch_before_its_fate_is_read_never_reads_as_expired", async () => {
      server.use(notTheirs());
      const { named, signed, signAgain, store } = await atTheFault(refusedAs("FORBIDDEN"));
      vi.spyOn(store, "clearHandshake").mockImplementationOnce(async () => becomes("u2"));
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await nothingWasDecided(named);
      // The owner back, its fate is still asked after before anything else.
      act(() => becomes("u1"));
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      retry();
      await nothingWasDecided(named);
      expect(signed).toEqual(["w1"]);
    });

    it("a_switch_while_a_refused_ask_reads_the_state_says_nothing_of_the_change", async () => {
      const { named, signed, signAgain } = await atTheFault(refusedAs("RATE_LIMITED"));
      server.use(notTheirs(() => becomes("u2")));
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await nothingWasDecided(named);
      expect(screen.queryByTestId("avatar-seal-bug")).toBeNull();
      expect(signed).toEqual(["w1"]);
    });

    it("a_switch_while_the_kept_material_is_listed_never_forgets_the_signing", async () => {
      server.use(stagedWriteState("AWAITING_APPROVAL"));
      const { named, signed, signAgain, store } = await atTheFault(refusedAs("INTERNAL"), ["w1"]);
      vi.spyOn(store, "handshakeIds").mockImplementationOnce(async () => {
        becomes("u2");
        return [];
      });
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await nothingWasDecided(named);
      act(() => becomes("u1"));
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(2));
      await nothingWasDecided(named);
      expect(signed).toEqual(["w1"]);
    });

    it("a_switch_while_a_picture_framed_anew_lets_the_first_go_forgets_nothing", async () => {
      server.use(stagedWriteState("AWAITING_PRE_SIGN"));
      const { named, signed, signAgain, store } = await atTheFault(done);
      vi.spyOn(store, "clearHandshake").mockImplementationOnce(async () => becomes("u2"));
      await framedAnew();
      fireEvent.click(screen.getByTestId("avatar-seal-sign"));
      await nothingWasDecided(named);
      // The owner back, the first change still stands before the second.
      act(() => becomes("u1"));
      server.use(stagedWriteState("APPROVAL_UNCONFIRMED"));
      retry();
      expect(await screen.findByTestId("avatarCrop.settling.line")).toBeInTheDocument();
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
      expect(signAgain).not.toHaveBeenCalled();
    });

    /** The writes kept for `account`, whose landing its feed asks after. */
    const watched = (account: string) =>
      (JSON.parse(window.localStorage.getItem(`cogra.profileChangeFate.${account}`) ?? "{}") as { watching?: unknown })
        .watching;
    /** The change was taken for u1 alone: kept for its feed, and no word or picture of it for u2. */
    async function takenForItsAccountAlone(named: unknown[], signed: string[]) {
      await waitFor(() => expect(watched("u1")).toEqual([["w1"]]));
      await settled();
      expect(watched("u2")).toBeUndefined();
      expect(screen.queryByText(PROFILE_SIGNED)).toBeNull();
      expect(readSignedProfile("u1")).toBeNull();
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
    }

    it("a_change_the_re_ask_brought_back_done_is_taken_for_its_account_after_a_switch", async () => {
      resetSignedProfileForTests();
      const { named, signed, signAgain } = await atTheFault((ids) => {
        becomes("u2");
        return done(ids);
      });
      retry();
      await takenForItsAccountAlone(named, signed);
      expect(signAgain).toHaveBeenCalledTimes(1);
    });

    it("a_landing_read_as_its_own_account_is_taken_for_it_after_a_switch", async () => {
      resetSignedProfileForTests();
      // The switch falls between the read's answer and what is made of it.
      let moved = false;
      const active = vi.spyOn(tokenStore, "activeAccountId").mockImplementation(() => (moved ? "u2" : "u1"));
      onTestFinished(() => active.mockRestore());
      const { named, signed, signAgain } = await atTheFault((ids) =>
        ids.map((id) => ({ kind: "rejectedByDevice", id, reason: "" })),
      );
      server.use(
        gqlLink.query("StagedWrite", ({ variables }) => {
          moved = true;
          return HttpResponse.json({
            data: { stagedWrite: stagedEdit({ id: variables.id as string, state: "RELAYING", seq: 4 }) },
          });
        }),
      );
      retry();
      await takenForItsAccountAlone(named, signed);
      expect(signAgain).toHaveBeenCalledTimes(1);
    });

    it("a_closed_seal_whose_account_changes_as_the_change_is_let_go_keeps_a_row_asking_the_same_writes", async () => {
      server.use(stagedWriteState("AWAITING_PRE_SIGN"));
      const { named, signAgain, store } = await atTheFault(refusedAs("FORBIDDEN"));
      let answer!: () => void;
      const out = new Promise<void>((resolve) => (answer = resolve));
      signAgain.mockImplementation(async (ids) => {
        await out;
        return refusedAs("FORBIDDEN")(ids);
      });
      vi.spyOn(store, "clearHandshake").mockImplementationOnce(async () => becomes("u2"));
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByTestId("avatar-seal-back"));
      answer();
      await waitFor(async () => expect(await listDidntSignRows("u1")).toHaveLength(1));
      const [row] = await listDidntSignRows("u1");
      expect(row!.retry).toMatchObject({ kind: "staged", writeIds: ["w1"] });
      expect(await listDidntSignRows("u2")).toEqual([]);
      expect(named).toEqual(["m-9"]);
    });

    // AWAY AND BACK: what was asked in between was asked as the other account,
    // though the owner is the active one again when it is read.
    const awayAndBack = () => {
      const as = (accountId: string) =>
        tokenStore.save({ accessToken: `access-${accountId}`, refreshToken: `refresh-${accountId}`, accountId });
      as("u2");
      as("u1");
    };
    /** Another tab went away and back before this one was told of either. */
    const awayAndBackElsewhere = () => {
      for (const [oldValue, newValue] of [
        ["u1", "u2"],
        ["u2", "u1"],
      ])
        window.dispatchEvent(new StorageEvent("storage", { key: "cogra.activeAccount", oldValue, newValue }));
    };

    it.each([
      ["in this tab", awayAndBack],
      ["in another tab", awayAndBackElsewhere],
    ])("a_switch_away_and_back_%s_while_it_is_signed_again_clears_and_forgets_nothing", async (_where, moves) => {
      server.use(stagedWriteState("AWAITING_PRE_SIGN"));
      const { named, signed, signAgain, store } = await atTheFault((ids) => {
        moves();
        return refusedAs("NOT_FOUND")(ids);
      });
      const cleared = vi.spyOn(store, "clearHandshake");
      retry();
      await waitFor(() => expect(signAgain).toHaveBeenCalledTimes(1));
      await nothingWasDecided(named);
      expect(cleared).not.toHaveBeenCalled();
      // The next press asks the same signing: it was remembered.
      signAgain.mockImplementation(async (ids) => done(ids));
      retry();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
      expect(signAgain.mock.calls.map(([ids]) => ids)).toEqual([["w1"], ["w1"]]);
      expect(named).toEqual(["m-9"]);
      expect(signed).toEqual(["w1"]);
    });

    it("a_switch_away_and_back_while_the_change_is_prepared_signs_nothing", async () => {
      installEncoder();
      holdPicture(face());
      server.use(
        myProfileHandler(),
        uploadHandler("m-9"),
        gqlLink.mutation("PrepareProfileUpdate", () => {
          awayAndBack();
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
        }),
      );
      const signer = draw();
      fireEvent.click(await screen.findByTestId("avatarCrop.next"));
      fireEvent.click(await screen.findByTestId("avatar-seal-sign"));
      expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
      expect(signer.sign).not.toHaveBeenCalled();
    });

    // An answer given to another account is never read as this change's.
    it.each([
      ["its preparation is refused", "prepare"],
      ["the profile's standing is read after a refusal", "standing"],
    ])("a_switch_away_and_back_while_%s_neither_holds_the_crop_nor_reads_as_the_bug", async (_when, at) => {
      installEncoder();
      holdPicture(face());
      let refused = false;
      server.use(
        myProfileHandler(),
        uploadHandler("m-9"),
        gqlLink.query("MyProfileStanding", () => {
          if (refused && at === "standing") awayAndBack();
          const state = refused && at === "standing" ? "PENDING" : "LANDED";
          return HttpResponse.json({
            data: { me: { __typename: "User", id: "u1", landing: { __typename: "Landing", state } } },
          });
        }),
        gqlLink.mutation("PrepareProfileUpdate", () => {
          refused = true;
          if (at === "prepare") awayAndBack();
          return HttpResponse.json({
            data: {
              prepareProfileUpdate: {
                __typename: "PreparePayload",
                writes: null,
                userErrors: [{ __typename: "UserError", code: "BAD_INPUT", message: "in flight", field: ["input"] }],
              },
            },
          });
        }),
      );
      const signer = draw();
      fireEvent.click(await screen.findByTestId("avatarCrop.next"));
      fireEvent.click(await screen.findByTestId("avatar-seal-sign"));
      expect(await screen.findByTestId("avatar-seal-retry")).toBeInTheDocument();
      expect(screen.queryByTestId("avatarCrop.settling.line")).toBeNull();
      expect(signer.sign).not.toHaveBeenCalled();
    });
  });
});

// AvatarSeal.md:25: Sign the change refuses a second press until the signing answers.
it("a_second_press_before_the_first_has_read_the_key_prepares_and_signs_nothing_more", async () => {
  installEncoder();
  holdPicture(face());
  const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
  server.use(myProfileHandler(), uploadHandler("m-9"), capturingPrepare(seen));
  const store = fakeIdentityStore({ keyOnDevice: true });
  const signer = fakeWriteSigner();
  renderWithProviders(<AvatarFlowScreen store={store} />, { store: signedInStore(), writeSigner: signer });
  fireEvent.click(await screen.findByTestId("avatarCrop.next"));
  await screen.findByTestId("avatar-seal");
  await waitFor(() => expect(screen.queryByTestId("avatarSeal.gate")).toBeNull());
  const key = holdKeyRead(store);
  fireEvent.click(screen.getByTestId("avatar-seal-sign"));
  fireEvent.click(screen.getByTestId("avatar-seal-sign"));
  await act(() => key.answer());
  await waitFor(() => expect(push).toHaveBeenCalledWith("/profile", { scroll: false }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
  expect(seen.calls).toBe(1);
  expect(signer.signStaged).toHaveBeenCalledTimes(1);
});

// The change's payload binds to the profile's own id: without it the device
// refuses what it is asked to sign, so the id is read before anything is asked.
describe("a press after the profile's read failed", () => {
  async function pressAfterAFailedRead(answers: () => boolean) {
    installEncoder();
    holdPicture(face());
    const seen = { calls: 0 } as { input?: Record<string, unknown>; calls: number };
    const reads = { count: 0 };
    server.use(
      gqlLink.query("MyProfile", () => {
        reads.count += 1;
        if (!answers()) return HttpResponse.error();
        const text = (value: string | null) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
        return HttpResponse.json({
          data: {
            me: {
              __typename: "User",
              id: "u1",
              handle: "ada",
              displayName: text("Ada"),
              bio: text(null),
              websiteUrl: text(null),
              avatar: null,
            },
          },
        });
      }),
      uploadHandler("m-9"),
      capturingPrepare(seen),
    );
    const signer = draw();
    fireEvent.click(await screen.findByTestId("avatarCrop.next"));
    await screen.findByTestId("avatar-seal");
    await waitFor(() => expect(reads.count).toBe(1));
    return { signer, seen, reads };
  }

  it("reads_it_again_and_signs_the_change_for_that_profile", async () => {
    let up = false;
    const { signer, seen } = await pressAfterAFailedRead(() => up);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    up = true;
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    await waitFor(() => expect(signer.sign).toHaveBeenCalledTimes(1));
    expect(seen.input).toEqual({ avatarMediaId: "m-9" });
    const [, expected] = vi.mocked(signer.sign).mock.calls[0]!;
    expect(expected).toEqual(
      expectation([
        profileUpdate(
          avatarExpectation(
            "u1",
            { mediaId: "m-9" },
            new Map([["m-9", { digest: ENCODED_DIGEST, uploadDigest: ENCODED_DIGEST, mime: "image/webp" }]]),
          ),
        ),
      ]),
    );
  });

  it("prepares_nothing_while_the_read_gets_no_answer", async () => {
    const { signer, seen, reads } = await pressAfterAFailedRead(() => false);
    fireEvent.click(screen.getByTestId("avatar-seal-sign"));
    expect(await screen.findByTestId("avatar-seal-offline")).toHaveTextContent("That didn't send. Try again.");
    expect(reads.count).toBe(2);
    expect(seen.calls).toBe(0);
    expect(signer.sign).not.toHaveBeenCalled();
  });
});
