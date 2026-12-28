// The profile picture's way up — one picked file, framed by its crop, encoded,
// weighed against the picture cap, uploaded and its echo checked — shared by
// the two entrances that change the picture: the edit's `Change picture`
// (signed with the fields under `ProfileEditSeal`) and the head's change badge
// (signed alone under `AvatarSeal`). Both need the same bytes and the same
// refusals, so the way up is written once.
//
// TWO LEGS. The encode is the device's own and answers at once: a picture this
// browser cannot read, or one over the picture cap, is refused before anything
// leaves, so it stands where the picked file is (AvatarCrop.md:51-59, the
// crop's refusal line). The upload is the network's: behind the picture's own
// seal it runs under the seal's gate (AvatarSeal.md:13-23), where a failure
// offers Retry and a refusal by the server does not (:15, :17).

import type { ApolloClient } from "@apollo/client";

import { echoes, uploadDigestOf, uploadMedia, type MediaAsset } from "@/lib/api/media-api";
import type { Outcome } from "@/lib/api/outcome";
import type { MediaSelection } from "@/lib/api/profile-api";
import type { MediaLedger } from "@/lib/compose/payload-expectation";
import { ECHO_MISMATCH } from "@/lib/compose/uploads";
import { UPLOAD_LIMITED } from "@/lib/compose/wizard";
import type { AuthGuard } from "@/lib/session/guard";
import { mediaRefusalMessage } from "@/lib/ui/error-messages";
import { AVATAR_RATIO } from "@/lib/ui2/media/aspect";
import type { Crop } from "@/lib/ui2/media/crop";
import { encodeForUpload } from "@/lib/media/encode-image";

export const UNREADABLE_PICTURE = "This browser couldn't read that picture.";
export const REFUSED_PICTURE = "The server refused that picture.";
export const UNREACHABLE_UPLOAD = "Couldn't reach the server.";

/** The framed picture's bytes, encoded and weighed, ready to go up. */
export type EncodedPicture = {
  readonly kind: "encoded";
  readonly blob: Blob;
  readonly uploadDigest: string;
};

/**
 * Why a picture did not go up. `refused` is an answer retrying cannot change —
 * the server's refusal, or the device's own before anything left; otherwise
 * the upload failed and may be tried again (UploadNotice.jsx's two readings).
 */
export type PictureProblem = {
  readonly kind: "problem";
  readonly message: string;
  readonly refused: boolean;
  /**
   * The server refused the upload with RATE_LIMITED: worth a Retry once the
   * limit clears, and the gate reads the limit sentence (AvatarSeal.md,
   * ProfileEditSeal.md, ProfileEdit.md; round 88 lane E, jakob 2026-12-16, point 25).
   */
  readonly limited?: boolean;
};

/** The picture did not go up, and may be sent again. */
export const PICTURE_NOT_UP: PictureProblem = { kind: "problem", message: UNREACHABLE_UPLOAD, refused: false };

/** What one picture's way up came to. */
export type PictureUpload =
  | {
      readonly kind: "uploaded";
      readonly selection: Extract<MediaSelection, { readonly mediaId: string }>;
      readonly ledger: MediaLedger;
      /** The asset as it went up, which the profile's head wears once the change is taken. */
      readonly picture: { readonly id: string; readonly url: string };
    }
  | PictureProblem;

/** The hold a screen has on a picture's running upload. */
export type UploadHold = {
  /** Its signal rides the upload's request. */
  readonly abort: AbortController;
  /**
   * A pressed `Sign the change` waits on this upload. From the press the
   * change goes on whatever closes, and is never cancelled
   * (ProfileEditSeal.md:41, AvatarSeal.md:73), so its upload is no longer the
   * screen's to abort.
   */
  pressed: boolean;
};

/**
 * ProfileEdit.md:119, and the picture's own flow by the same rule (jakob
 * 2026-12-22): the upload nobody waits on any more is aborted, the request
 * itself and not only its answer. One already answered is unmoved.
 */
export function abortUnlessPressed(upload: UploadHold): void {
  if (!upload.pressed) upload.abort.abort();
}

/** The device's leg: the picture in the framing its crop gave it, encoded. */
export async function encodeProfilePicture(picked: {
  readonly file: Blob;
  readonly crop: Crop;
}): Promise<EncodedPicture | PictureProblem> {
  let encoded;
  let uploadDigest: string;
  try {
    encoded = await encodeForUpload(picked.file, { ratio: AVATAR_RATIO, crop: picked.crop });
    uploadDigest = await uploadDigestOf(encoded.blob);
  } catch {
    return { kind: "problem", message: UNREADABLE_PICTURE, refused: true };
  }
  // A picture is never refused for its size on the device: the crop draws no
  // too-big reading (round 87, `avatarCrop.refusal` keys `gif` and `unreadable`).
  return { kind: "encoded", blob: encoded.blob, uploadDigest };
}

/**
 * The network's leg: uploads the encoded picture and answers the asset's id
 * with the ledger the intent check holds the signed payload to. Aborting
 * `signal` ends the request; what this then answers is nobody's to read.
 *
 * `theirs` is asked before each sending, the replay after a refreshed session
 * included: a picture is never sent as another account than the one whose it
 * is, and reads as one that did not go up.
 */
export async function uploadEncodedPicture(
  client: ApolloClient,
  guard: AuthGuard,
  encoded: EncodedPicture,
  signal?: AbortSignal,
  theirs: () => boolean = () => true,
): Promise<PictureUpload> {
  const result = await guard.run(async (): Promise<Outcome<MediaAsset>> =>
    theirs()
      ? uploadMedia(client, { blob: encoded.blob }, signal)
      : { kind: "failed", cause: new Error("the picture is another account's") },
  );
  if (result.kind === "success") {
    // The echo first: an avatar whose recorded bytes are not the ones sent is
    // never named (uploads.ts). Sending them again may land them whole, so it
    // is a failure, not a refusal.
    if (!echoes(result.value, encoded.uploadDigest)) return { kind: "problem", message: ECHO_MISMATCH, refused: false };
    return {
      kind: "uploaded",
      selection: { mediaId: result.value.id },
      picture: { id: result.value.id, url: result.value.url },
      ledger: new Map([
        [result.value.id, { digest: result.value.digest, uploadDigest: encoded.uploadDigest, mime: result.value.mimeType }],
      ]),
    };
  }
  if (result.kind === "refused") {
    if (result.errors.some((error) => error.code === "RATE_LIMITED")) {
      return { kind: "problem", message: UPLOAD_LIMITED, refused: false, limited: true };
    }
    const first = result.errors[0];
    return {
      kind: "problem",
      message: first === undefined ? REFUSED_PICTURE : mediaRefusalMessage(first.code, "picture"),
      refused: true,
    };
  }
  return PICTURE_NOT_UP;
}
