// Getting one picked picture onto the server: crop, downscale, strip, upload.
//
// The unit is ONE asset, and that is the design rather than an accident. The
// contract takes one file per call, so a ten-picture post is ten calls; running
// them concurrently and retrying them individually means a single flaky upload
// costs one retry instead of the whole gallery, which is worth much more than
// one fat request would be (D5).
//
// EVERY LEG HASHES WHAT IT SENDS AND CHECKS THE ECHO. The upload digest is
// SHA-256 over exactly the bytes about to go — after the device's own strip
// and encode — and the server answers with the upload digest it recorded. A
// mismatch means the bytes the server kept are not the bytes this device
// sent: the asset is refused at upload, retryably, in the server-side line,
// and never attached. With the device strip a fixed point of the server's
// (data-model.md "Media attachments"), that is a defect report, not a path.

import type { ApolloClient } from "@apollo/client";

import {
  echoes,
  fetchMediaAttachmentStatus,
  uploadDigestOf,
  uploadMedia,
  uploadVideo,
  UploadPartsError,
  type MediaAsset,
} from "@/lib/api/media-api";
import { PARTS_RATE_LIMITED } from "@/lib/api/part-uploader";
import type { Outcome, UserError } from "@/lib/api/outcome";
import type { AuthGuard } from "@/lib/session/guard";
import { mediaRefusalMessage } from "@/lib/ui/error-messages";
import { compressVideo } from "@/lib/ui2/media/compress-video";
import { encodeForUpload } from "@/lib/ui2/media/encode-image";
import { stripVideoMetadata } from "@/lib/ui2/media/strip-video";
import type { PickScale } from "./pick";
import { SERVER_REFUSED, type AssetUpload, type CoverAsset, type PickedAsset } from "./wizard";

export type UploadStep = (next: AssetUpload) => void;

/** Injectable timing, the way `write-signer.ts`'s `createWriteSigner` takes it. */
export type UploadDeps = {
  /** Injectable for tests; production uses the real timer. */
  sleep?: (ms: number) => Promise<void>;
};

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The media-poll's own interval — the seal-poll's idiom
 * (`write-signer.ts`'s `SEAL_POLL_DELAY_MS`: sleep, then read, on a fixed
 * interval), at the same 1-second spacing, but UNBOUNDED where the seal
 * poll caps its attempts.
 *
 * A staged write that outruns its budget falls back to `resume()`, replayed
 * from handshake material the app persists. A PROCESSING asset has no such
 * fallback: `draft-store.ts`'s `afterReload` already resets anything short
 * of `done` to `waiting` across a reload, so there is nowhere to resume a
 * still-processing leg FROM. A fixed attempt budget would only strand the
 * draft on a wait it can never finish, so this keeps sleeping until the
 * server answers READY or FAILED — a closed tab simply stops polling,
 * exactly as it already stops mid-upload.
 */
export const MEDIA_POLL_DELAY_MS = 1_000;

/** What a leg says when the server's echo is not the device's own digest. */
export const ECHO_MISMATCH = "The server couldn't finish that upload.";

/** What an upload leg is carrying, as its refusal names it. */
type Subject = keyof typeof SERVER_REFUSED;

/**
 * Whether the server's refusal was the rate limit (round 88 lane E, jakob
 * 2026-12-16, point 25): a failed step then carries `limited`, and its row and
 * gate read the limit sentence in place of the failed-upload fact.
 */
function rateLimited(errors: readonly UserError[]): boolean {
  return errors.some((error) => error.code === "RATE_LIMITED");
}

/** The failed step's `limited` mark, present only where the rate limit refused it. */
function limitedMark(errors: readonly UserError[]): { readonly limited?: true } {
  return rateLimited(errors) ? { limited: true } : {};
}

function refusalFor(errors: readonly UserError[], subject: string): string {
  const first = errors[0];
  return first === undefined
    ? `The server refused that ${subject}.`
    : mediaRefusalMessage(first.code, subject);
}

/**
 * From an upload leg's own answer to the step the reader sees.
 *
 * EVERY STILL COMES BACK READY (api-spec.md "Upload and gallery limits") —
 * only a video the server has to re-encode reads PROCESSING — so a picture
 * leg reading `media.state` here costs it nothing extra: the state is
 * already on the response this call already made, and the branch falls
 * through to `done` at once. A video that needs the wait is watched until
 * the server settles it, on the poll `mediaAttachment` is meant for (the
 * same query `stagedWrite` is read back through).
 */
async function awaitReady(
  client: ApolloClient,
  guard: AuthGuard,
  media: MediaAsset,
  uploadDigest: string,
  step: UploadStep,
  subject: Subject,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  if (!echoes(media, uploadDigest)) {
    step({ kind: "failed", message: ECHO_MISMATCH, retryable: true });
    return;
  }
  if (media.state !== "PROCESSING") {
    step({
      kind: "done",
      mediaId: media.id,
      media: { digest: media.digest, uploadDigest, mime: media.mimeType },
    });
    return;
  }
  step({ kind: "processing", mediaId: media.id });
  for (;;) {
    await sleep(MEDIA_POLL_DELAY_MS);
    const read = await guard.run(() => fetchMediaAttachmentStatus(client, media.id));
    if (read.kind === "refused") {
      step({ kind: "failed", message: refusalFor(read.errors, subject), retryable: true, ...limitedMark(read.errors) });
      return;
    }
    if (read.kind === "failed" || read.value === null) {
      // A transport fault, or the asset vanished mid-poll — either way this
      // leg cannot see the server's answer, exactly as any other read fault.
      step({ kind: "failed", message: "Couldn't reach the server.", retryable: true });
      return;
    }
    if (read.value.state === "FAILED") {
      // A FAILED RE-ENCODE READS AS A FILE THE SERVER REFUSED
      // (ComposeUploading.md:23): the board's words for the row, and not
      // retryable — the bytes already sent are what failed to become
      // servable, and only a new pick sends different ones. The server's
      // `failureReason` is developer-facing text and never reaches the screen.
      step({ kind: "failed", message: SERVER_REFUSED[subject], retryable: false });
      return;
    }
    if (read.value.state === "READY") {
      // The id the upload was handed stays the attachment's name: the poll
      // answers under it, and the manifest witnesses the upload digest of
      // the id attached. The rendition digest is the READY one — the only
      // bytes the asset will serve from now on.
      if (!echoes(read.value, uploadDigest)) {
        step({ kind: "failed", message: ECHO_MISMATCH, retryable: true });
        return;
      }
      step({
        kind: "done",
        mediaId: media.id,
        media: { digest: read.value.digest, uploadDigest, mime: read.value.mimeType },
      });
      return;
    }
    // Still PROCESSING: sleep and read again.
  }
}

/**
 * What a transport-tier failure says.
 *
 * "Couldn't reach the server" is right for a fetch that never landed and
 * wrong for a parts run that the server answered and refused, so the parts
 * path's own sentence is kept when it carries one.
 */
function transportMessage(outcome: Outcome<unknown> & { kind: "failed" }): string {
  return outcome.cause instanceof UploadPartsError
    ? outcome.cause.message
    : "Couldn't reach the server.";
}

/**
 * Runs one asset all the way to an id, reporting each stage as it starts.
 *
 * Never throws: the caller is a fire-and-forget effect over ten of these, and a
 * rejected promise there is an unhandled rejection rather than a message the
 * reader can act on. Every failure comes back as a `failed` step instead, and
 * the two kinds are told apart because only one of them is worth a retry
 * button — a file the server refused is refused again.
 *
 * A FAILED READ IS WORTH A RETRY. Every picture reaching here was read once
 * already — the pick held its bytes (`holdBytes`) and the composer drew them — so a
 * decode that fails now is a fault of the moment (a phone short of memory with
 * ten pictures decoding at once), not a fact about the picture. Retry runs the
 * whole leg again from those bytes, which is exactly what removing the picture
 * and adding it again does; refusing the button there left the only way out
 * the long one (hand test 2026-11-17).
 *
 * THE UPLOAD IS GUARDED like every other authenticated call. The access token
 * lives in this tab's memory alone, so a tab that has loaded rather than signed
 * in holds none until something refreshes it — and in a composer the picture is
 * usually the FIRST authenticated call the page makes, with no earlier
 * `UNAUTHENTICATED` to have woken the refresh. Unguarded it fails on a freshly
 * loaded page and keeps failing, because the retry button re-sends the same
 * anonymous request.
 */
export async function runUpload(
  client: ApolloClient,
  guard: AuthGuard,
  asset: PickedAsset,
  /**
   * The post's shape. Undefined on a comment, which has no crop step at all —
   * the encoder then keeps the picture's own shape rather than cutting it to a
   * ratio the author was never shown.
   */
  ratio: number | undefined,
  step: UploadStep,
  deps: UploadDeps = {},
): Promise<void> {
  const sleep = deps.sleep ?? realSleep;
  let encoded;
  try {
    step({ kind: "encoding" });
    encoded = await encodeForUpload(asset.file, { ratio, crop: asset.crop });
  } catch {
    step({
      kind: "failed",
      message: "This browser couldn't read that picture.",
      retryable: true,
    });
    return;
  }
  let uploadDigest: string;
  try {
    uploadDigest = await uploadDigestOf(encoded.blob);
  } catch {
    step({
      kind: "failed",
      message: "This browser couldn't read that picture.",
      retryable: true,
    });
    return;
  }

  step({ kind: "uploading" });
  // A token in hand before the bytes go, or they go twice — see `prime`.
  await guard.prime();
  const uploaded = await guard.run(() => uploadMedia(client, { blob: encoded.blob }));

  if (uploaded.kind === "success") {
    await awaitReady(client, guard, uploaded.value, uploadDigest, step, "picture", sleep);
    return;
  }
  if (uploaded.kind === "refused") {
    // The refusal is read off its CODE, never off the server's sentence:
    // `UserError.message` is developer-facing fallback text (api-spec.md
    // § Errors). It stays retryable because a rate limit is the common case
    // and it clears.
    step({
      kind: "failed",
      message: refusalFor(uploaded.errors, "picture"),
      retryable: true,
      ...limitedMark(uploaded.errors),
    });
    return;
  }
  step({ kind: "failed", message: "Couldn't reach the server.", retryable: true });
}

/** Which assets an effect should start right now. */
export function waitingAssets(assets: readonly PickedAsset[]): readonly PickedAsset[] {
  return assets.filter((asset) => asset.upload.kind === "waiting");
}

/**
 * A video and its cover: two standalone assets the placement ties together.
 *
 * THE COVER GOES FIRST because it is the cheap leg. Both are ordinary uploads
 * — the poster rides `AttachmentInput` at prepare, not the clip's own call —
 * so nothing in the contract forces an order; what does is that a refused
 * cover discovered after ninety megabytes have gone up costs the author the
 * whole wait. Proving the small one first is why this is a SEQUENCE rather
 * than one of ten independent uploads, and it is why a cover that fails fails
 * the video too, said in those words rather than leaving a video stuck at
 * "uploading" with no explanation.
 *
 * THE CLIP IS COMPRESSED, THEN STRIPPED, BEFORE IT GOES. Where the browser can
 * encode H.264 and AAC, a clip outside the upload target is encoded to it
 * first (`compress-video.ts` — the same target as Android's), and a browser
 * that cannot hands the picked bytes on unchanged. Either way the result is
 * then remuxed — its encoded packets copied into a fresh container with no
 * metadata boxes — so the tags are gone on every path. The server checks,
 * re-strips and transcodes regardless; this is the first line, not the only
 * one.
 *
 * A FAILED STRIP FAILS THE UPLOAD. Falling back to the picked bytes would
 * upload the file with its GPS tag intact, which is the outcome the strip
 * exists to prevent — so it is reported as a refusal instead, and it is not
 * retryable, because a second attempt cannot make the container readable.
 *
 * THE CLIP GOES BY WHICHEVER PATH ITS SIZE CALLS FOR. `uploadVideo` sends
 * anything at or above eight mebibytes as a resumable session whose parts are
 * retried individually, and anything smaller in one request — the same
 * boundary, on the same reasoning, as android's.
 *
 * A FACELESS CLIP STILL GOES UP. `cover` is null when the author left the face
 * unset — which the cover screen has allowed since the pick became optional
 * (jakob 2026-09-10) — and when the frame capture found nothing to offer. The
 * sequence then has no first leg, and the placement names no poster, which the
 * contract accepts. Treating null as "not ready yet" is what left a clip
 * waiting forever with nothing to report.
 */
export async function runVideoUpload(
  client: ApolloClient,
  guard: AuthGuard,
  video: PickedAsset,
  cover: CoverAsset | null,
  onVideo: UploadStep,
  onCover: UploadStep,
  /**
   * The destination — a post's or a comment's. A long clip is encoded at the
   * rate that fits its cap, exactly as Android plans one; a clip that still
   * comes out over it is refused in that destination's own sentence; and the
   * upload names it to the server (`destination`), which sizes, re-encodes and
   * validates the clip for that parent's cap.
   */
  scale: PickScale,
  deps: UploadDeps = {},
): Promise<void> {
  if (cover === null) {
    await sendVideo(client, guard, video, onVideo, scale, deps);
    return;
  }
  let encoded;
  let coverDigest: string;
  try {
    onCover({ kind: "encoding" });
    // No ratio: a cover is not cropped to the post's shape — it is the clip's
    // own frame, or a picture the author chose, and either keeps its shape.
    encoded = await encodeForUpload(cover.file);
    coverDigest = await uploadDigestOf(encoded.blob);
  } catch {
    // Retryable for the picture's reason (`runUpload`): the cover was read
    // once already, and the video's Retry runs this leg again.
    onCover({ kind: "failed", message: "This browser couldn't read that cover.", retryable: true });
    onVideo({ kind: "failed", message: "The cover didn't upload.", retryable: true });
    return;
  }
  // A cover is an ordinary still, weighed as CoGra encodes it, and never
  // refused for its size here (ComposePickedErrors.md:15; jakob 2026-12-11).

  onCover({ kind: "uploading" });
  await guard.prime();
  const poster = await guard.run(() => uploadMedia(client, { blob: encoded.blob }));
  if (poster.kind !== "success") {
    const message =
      poster.kind === "refused"
        ? refusalFor(poster.errors, "cover")
        : "Couldn't reach the server.";
    const limited = poster.kind === "refused" && rateLimited(poster.errors) ? { limited: true } : {};
    onCover({ kind: "failed", message, retryable: true, ...limited });
    onVideo({ kind: "failed", message: "The cover didn't upload.", retryable: true, ...limited });
    return;
  }
  // A still is stored as it arrived, so the cover is READY at once and its
  // rendition digest is its upload digest — once the echo says so.
  if (!echoes(poster.value, coverDigest)) {
    onCover({ kind: "failed", message: ECHO_MISMATCH, retryable: true });
    onVideo({ kind: "failed", message: "The cover didn't upload.", retryable: true });
    return;
  }
  onCover({
    kind: "done",
    mediaId: poster.value.id,
    media: { digest: poster.value.digest, uploadDigest: coverDigest, mime: poster.value.mimeType },
  });

  await sendVideo(client, guard, video, onVideo, scale, deps);
}

/**
 * The clip's own leg: compress, strip, then upload.
 *
 * Shared by both entries so a faceless clip takes exactly the path a covered
 * one does — the alternative was a second copy of the strip and its refusal
 * wording, which is how the two drift apart.
 */
async function sendVideo(
  client: ApolloClient,
  guard: AuthGuard,
  video: PickedAsset,
  onVideo: UploadStep,
  scale: PickScale,
  deps: UploadDeps = {},
): Promise<void> {
  const sleep = deps.sleep ?? realSleep;
  // The compression and the strip are both reported as `encoding`: they are
  // the same stage in the same story — bytes being made ready — and inventing
  // a further state for either would put a word on screen that means nothing
  // to the person reading it.
  onVideo({ kind: "encoding" });
  // Never throws: a browser that cannot encode, or an encode that fails, hands
  // back the picked bytes and the clip carries on exactly as it would have.
  const compressed = await compressVideo(video.file, scale.videoMaxBytes);
  // A picture that is not H.264 and was not encoded here — the pick found this
  // browser able to, and the encode then failed or was refused — is one the
  // server admits no other way. Saying so now spares the author the upload
  // that would only earn that refusal. A failure mid-encode may pass on a
  // second try; a refusal of the configuration will not.
  if (
    compressed.path !== "encoded" &&
    compressed.videoCodec !== null &&
    compressed.videoCodec !== "avc"
  ) {
    onVideo({
      kind: "failed",
      message: "This browser couldn't prepare that video.",
      retryable: compressed.path === "failed",
    });
    return;
  }
  let stripped;
  try {
    stripped = await stripVideoMetadata(compressed.blob);
  } catch {
    onVideo({
      kind: "failed",
      message: "This browser couldn't prepare that video.",
      retryable: false,
    });
    return;
  }

  // THE CAP IS WEIGHED HERE, ON WHAT WOULD BE SENT (jakob 2026-09-23: "what
  // matters is the size after compression and before upload"). The pick lets
  // an over-cap clip in wherever this browser can encode it down, so the size
  // question is only settled now — the picture path's order exactly. A clip
  // still over the cap here is one whose encode overshot or never happened;
  // sending it would cost the whole upload to earn the server's refusal. Not
  // retryable, like the picture's: the same clip comes out the same size.
  if (stripped.blob.size > scale.videoMaxBytes) {
    onVideo({ kind: "failed", message: scale.tooBigVideo, retryable: false });
    return;
  }

  // The upload digest, over exactly what is about to go — and only once it
  // is certain to go.
  let uploadDigest: string;
  try {
    uploadDigest = await uploadDigestOf(stripped.blob);
  } catch {
    onVideo({
      kind: "failed",
      message: "This browser couldn't prepare that video.",
      retryable: false,
    });
    return;
  }

  onVideo({ kind: "uploading" });
  // THE CLIP IS THE BODY WORTH PROTECTING. A picture sent twice costs a
  // moment; a video sent twice is the whole wait, twice.
  await guard.prime();
  const uploaded = await uploadVideo(client, guard, {
    blob: stripped.blob,
    scale: scale.destination,
  });

  if (uploaded.kind === "success") {
    await awaitReady(client, guard, uploaded.value, uploadDigest, onVideo, "video", sleep);
    return;
  }
  if (uploaded.kind === "refused") {
    onVideo({
      kind: "failed",
      message: refusalFor(uploaded.errors, "video"),
      retryable: true,
      ...limitedMark(uploaded.errors),
    });
    return;
  }
  // A parts run that kept meeting the rate limit past its bounded re-sends.
  const partsLimited = uploaded.cause instanceof UploadPartsError && uploaded.cause.message === PARTS_RATE_LIMITED;
  onVideo({ kind: "failed", message: transportMessage(uploaded), retryable: true, ...(partsLimited ? { limited: true } : {}) });
}
