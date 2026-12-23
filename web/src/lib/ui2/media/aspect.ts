// The shapes a post's media can take, and the one rule that bounds them.
//
// THREE POST SHAPES, chosen at compose and applied to the whole set (D17): the
// author picks one, every picture in the post is cropped to it, and the stored
// bytes are the cropped bytes. There is no per-post shape field anywhere —
// the assets' shared ratio IS the record of the choice.
//
// 4:5 IS THE TALLEST, and that is not a taste call: it is what guarantees the
// feed card's height cap. A 9:16 tile eats a phone screen whole, which is the
// opposite of a scrollable feed.

export const POST_SHAPES = {
  // The order the crop screen draws them in.
  tall: { label: "Tall 4:5", ratio: 4 / 5, css: "4 / 5" },
  square: { label: "Square 1:1", ratio: 1, css: "1 / 1" },
  wide: { label: "Wide 1.91:1", ratio: 1.91, css: "1.91 / 1" },
} as const;

export type PostShape = keyof typeof POST_SHAPES;

export const POST_SHAPE_ORDER: readonly PostShape[] = ["tall", "square", "wide"];

// The avatar is not a post body and does not take a post shape (D13). It is
// listed here so every fixed ratio in the client has one home.
export const AVATAR_RATIO = 1;

// The portrait cap, as a bound on the TILE rather than on the picture.
export const PORTRAIT_CAP = 4 / 5;

/**
 * The ratio a tile reserves for a given source ratio: the source itself, unless
 * it is taller than the 4:5 cap, in which case the cap.
 *
 * A non-finite or non-positive input means the server has not probed the asset
 * yet; the square is the neutral reservation rather than a collapsed box.
 */
export function tileRatio(sourceRatio: number | null | undefined): number {
  if (typeof sourceRatio !== "number" || !Number.isFinite(sourceRatio) || sourceRatio <= 0) {
    return 1;
  }
  return Math.max(sourceRatio, PORTRAIT_CAP);
}

/** The same value as a CSS `aspect-ratio`, which is what reserves the space. */
export function cssRatio(ratio: number): string {
  return `${ratio} / 1`;
}

/**
 * `MediaOptions.aspectRatio` as a number.
 *
 * The server derives the shape from the bytes and states it in lowest terms —
 * "4:5", "1:1", "540:283". Null comes back where the asset has no probed shape,
 * and a malformed or degenerate value is treated the same way rather than
 * producing a NaN that would collapse a tile: the caller's own fallback (a
 * square) is the honest reservation for "shape unknown".
 */
export function parseAspectRatio(text: string | null | undefined): number | null {
  if (typeof text !== "string") return null;
  const parts = text.split(":");
  // Exactly two parts. Reading the first two of three would silently accept
  // "4:5:6" as 4:5, which is a shape nobody stated.
  if (parts.length !== 2) return null;
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

/**
 * The tile's `object-fit`. Always `cover` — nothing is letterboxed
 * (design/components/media/MediaAttachment.jsx:34, jakob 2026-09-03: the
 * media law).
 */
export function fitFor(): "contain" | "cover" {
  return "cover";
}

/**
 * How a clip meets the frame reserved for it: `cover` fills it, `contain`
 * stands whole in it, and `height` is the stream's fit for an upright clip
 * (`FULL_HEIGHT`), which turns on the frame's own shape.
 */
export type ClipFit = "cover" | "contain" | "height";

/**
 * AN UPRIGHT CLIP ON ITS FRAME, IN CSS ALONE, for a replaced element (the
 * clip's `<video>`, its still's `<canvas>`). The element takes the frame's box
 * whole and `object-fit` does the rest, `object-position` centring by default
 * (CSS Images 3 §5.5):
 *
 * - a frame taller than it is wide is FILLED (`cover`): the sides are cut
 *   evenly where the frame is the taller shape, top and bottom where the clip is;
 * - a frame at least as wide as it is tall stands the clip whole (`contain`),
 *   as tall as the frame, the ground beside it.
 *
 * The frame's shape is read by a size container query (MDN, "Using container
 * size and style queries"; the `aspect-ratio` feature, MDN, "@container"),
 * which includes a square frame in `min-aspect-ratio: 1/1`. The frame must
 * declare `container-type: size`, and so take its size from its surroundings,
 * never from the clip.
 */
export const FULL_HEIGHT = "block size-full object-cover [@container_(min-aspect-ratio:1/1)]:object-contain";

/**
 * The post shape a published picture was cut to, read back off its ratio.
 *
 * THE ASSETS' SHARED RATIO IS THE RECORD OF THE CHOICE (D17, above), so a post
 * opened for editing states its shape through its pictures. The nearest of
 * the three is taken — measured as a ratio, so 4:5 and 1.91:1 sit equally far
 * either side of the square — because the server states a ratio in lowest
 * terms and a 1080-wide wide crop is 540:283, never exactly 1.91. Null where
 * there is no ratio to read.
 */
export function nearestPostShape(ratio: number | null | undefined): PostShape | null {
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0) return null;
  let best: PostShape = "square";
  for (const shape of POST_SHAPE_ORDER) {
    if (Math.abs(Math.log(ratio / POST_SHAPES[shape].ratio)) < Math.abs(Math.log(ratio / POST_SHAPES[best].ratio))) {
      best = shape;
    }
  }
  return best;
}
