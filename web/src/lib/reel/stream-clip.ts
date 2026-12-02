// WHICH ROWS ARE THE STREAM'S CLIPS — the one predicate the tap's routing and
// the stream's narrowing share (the reel packet's narrowing predicate;
// Reel.md:3) — and HOW A CLIP MEETS THE STAGE (`streamFit`).
//
// "ALWAYS the stream carries every clip at least as tall as it is wide,
// portrait or square, of the list it was opened from and only those, that
// list narrowed to them in its order … and by no ranking of its own"
// (Reel.md:3). That is a mechanical post-rank filter over
// what the client already holds — the ranker reads no payload
// (ranked-feed-api.md:773), so a shape cut anywhere upstream would be a
// payload signal in ranking.
//
// A ROW IS A STREAM CLIP IFF all of these hold:
//
// - it is a POST — a comment's clip is square-scale and the rail acts on
//   "this post" (the packet's RL-G12 reading);
// - its body is ONE CLIP: exactly one attachment, and it is a video — "at
//   most ten pictures, or one video" (MediaAttachment.prompt.md:13);
// - nothing of it is removed: a redacted payload draws its mark, never a
//   clip to stream;
// - its probed shape is AT LEAST AS TALL AS WIDE: `MediaOptions.aspectRatio`,
//   which the server derives from the bytes, parses to w:h with h >= w — a
//   square is a stream clip as a portrait one is (Reel.md:3; squares since
//   jakob's 2026-11-11 ruling). An UNPROBED shape is the post's: admitting a
//   shape nobody measured would put the stream's narrowing on a guess.
//
// THE ROUTER AND THE NARROWING CALL THIS SAME FUNCTION, so a clip whose tap
// opens the stream is always one the stream carries, and the reverse.

import { parseAspectRatio } from "@/lib/ui2/media/aspect";

/** The fields of a row the predicate reads — every list's post shape has them. */
export type StreamCandidate = {
  readonly __typename?: string;
  readonly attachmentsStatus?: string | null;
  readonly attachments?: readonly {
    readonly mimeType: string;
    readonly status?: string | null;
    readonly options: { readonly aspectRatio?: string | null };
  }[];
};

/** Whether `row` is a clip the stream carries — and so whether its media's tap opens the stream. */
export function isStreamClip(row: StreamCandidate | null | undefined): boolean {
  if (row == null || row.__typename !== "Post") return false;
  const attachments = row.attachments ?? [];
  if (attachments.length !== 1) return false;
  if (row.attachmentsStatus === "REDACTED") return false;
  const [clip] = attachments;
  if (!clip.mimeType.startsWith("video/") || clip.status === "REDACTED") return false;
  const ratio = parseAspectRatio(clip.options.aspectRatio);
  return ratio !== null && ratio <= 1;
}

/**
 * How every clip meets the stream's stage: WHOLE, at its own shape, as large
 * as the stage allows, centred on the stream's black, never cropped (jakob
 * 2026-11-30, question 29.1: "we never show less of the video. so we will just
 * have some black area above and below if it is not tall enough"; seam 513
 * item 29). A 9:16 clip on a phone taller than 9:16 gets bands too. One
 * function, so no surface of the stream picks a fit of its own — Android's
 * `streamScale` is the sibling.
 */
export function streamFit(): "contain" {
  return "contain";
}

/** A list narrowed to its stream clips, in the list's own order — never re-ordered. */
export function streamClipsOf<T extends StreamCandidate>(rows: readonly T[]): T[] {
  return rows.filter(isStreamClip);
}
