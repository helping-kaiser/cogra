// WHICH ROWS ARE THE STREAM'S CLIPS — the one predicate the tap's routing and
// the stream's narrowing share (the reel packet's narrowing predicate;
// Reel.md:3) — and HOW A CLIP MEETS THE STAGE (`streamFit`; Reel.md:29-41,
// design round 89 reel fill, d0a3c5c6c).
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
// - its shape is AT LEAST AS TALL AS WIDE, or the post states none:
//   `MediaOptions.aspectRatio`, which the server derives from the bytes, parses
//   to w:h with h >= w — a square is a stream clip as a portrait one is
//   (Reel.md:3; squares since jakob's 2026-11-11 ruling). A clip whose shape
//   the post does not state streams like any other and is fitted at the shape
//   the player reports (Reel.md:37); a value `parseAspectRatio` cannot read
//   states no shape.
//
// THE ROUTER AND THE NARROWING CALL THIS SAME FUNCTION, so a clip whose tap
// opens the stream is always one the stream carries, and the reverse.

import { parseAspectRatio, type ClipFit } from "@/lib/ui2/media/aspect";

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
  return ratio === null || ratio <= 1;
}

/** An upright phone clip's shape, width over height. */
const NINE_SIXTEEN = 9 / 16;

/**
 * How far from 9:16 a clip's shape may lie and still count as 9:16
 * (Reel.md:33): one percent OF 9:16, on width over height, so a shape `r`
 * counts when `|r - 9/16| <= 0.01 * 9/16`. A taller clip fills whatever its
 * distance (Reel.md:31), so only the wider side of this decides anything: the
 * widest clip that fills is 0.568125 wide for a height of 1. 1080 x 1918
 * (0.10 % wider) fills; 1080 x 1900 (1.05 % wider) stands whole.
 */
const NEAR_NINE_SIXTEEN = 0.01;

/**
 * How a clip meets the stream's stage, by its own shape (width over height):
 *
 * - 9:16 or taller (`height`): on a stage taller than it is wide the clip
 *   FILLS it — where the stage is the taller shape, as tall as the stage and
 *   the sides cut evenly, however much that takes (Reel.md:31, :35); where the
 *   clip is, as wide as the stage and cut evenly above and below (:41). On a
 *   stage at least as wide as tall it is as tall as the stage, the black beside
 *   it (:45). The stage's shape is CSS's to read (`FULL_HEIGHT`).
 * - wider than that: WHOLE (`contain`), the black above and below on a stage
 *   taller for its width (:39), beside it on a wider one (:43).
 *
 * `null` is a shape nobody knows yet: the post states none and the player has
 * not reported one (:37), so there is no picture on the stage to fit.
 */
export function streamFit(ratio: number | null): ClipFit {
  return ratio !== null && ratio <= NINE_SIXTEEN * (1 + NEAR_NINE_SIXTEEN) ? "height" : "contain";
}

/** A list narrowed to its stream clips, in the list's own order — never re-ordered. */
export function streamClipsOf<T extends StreamCandidate>(rows: readonly T[]): T[] {
  return rows.filter(isStreamClip);
}
