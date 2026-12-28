// The crop model — the two numbers the cropper is driven by, and the one
// rectangle the encoder bakes.
//
// THE ENGINE IS `react-easy-crop`, NOT THIS FILE (D20's standard: the most
// used, best suited, maintained library). What lives here is only the shape of
// the state the wizard carries between screens and into the draft:
//
//   · `x`, `y`, `zoom` — the library's own controlled inputs. `x`/`y` are the
//     media's offset in CONTAINER pixels, which is the library's coordinate
//     system, not ours; nothing outside the frame should interpret them. They
//     mean something only on the stage they were counted on, which `on` names.
//   · `area` — the framed rectangle of the SOURCE, in the source's own pixels,
//     handed back by `onCropComplete`. This is the only part the encoder reads,
//     and being in source pixels makes it independent of the viewport that
//     produced it — a draft framed on a phone still encodes correctly when it
//     is restored in a wider window.
//   · `areaPercent` — the SAME rectangle as a fraction of the picture, the
//     library's other half of `onCropComplete`. Two units for one rectangle is
//     not duplication: source pixels are meaningless to a RENDERER, which has
//     no way to learn how many pixels wide the source is, while percentages
//     are meaningless to the ENCODER, which draws in source pixels. Held
//     together, the pair also yields the source's own extent
//     (`area.width * 100 / areaPercent.width`), which is what lets a thumbnail
//     anywhere downstream show the framing without decoding the picture first.
//     It is unrounded, so on a stage of any other size the library's inputs are
//     derived from it (`placeIn`): THE FRAMING IS THIS SHARE OF THE PICTURE, and
//     the offset and the zoom are how one stage draws it.
//
// ONE CROP MODEL, EVERY CROP (jakob 2026-11-11, seam 301: "fixed frame with
// mooving and zooming image"; sizes ComposeCrop.md, CoverCrop.md, AvatarCrop.md).
// Each crop has ONE STAGE that never changes size with the shape, and a FIXED
// FRAME of the shape centred in it; the picture moves and zooms under the
// frame and the rest of it stays in view under the scrim. The library lays the
// picture fitted whole into the stage ("contain") at zoom 1, so the stage's
// size, not the frame's, is what a zoom is relative to — which is why a shape
// switch can keep the zoom and the offset as they are: the picture does not
// move, only the frame around it changes. The zoom's floor is the frame's FILL
// (the picture just covers the frame), never the contained 1×.

import { POST_SHAPES } from "./aspect";

/** Where the picture stands under the frame, in the library's units. */
export type Place = { readonly x: number; readonly y: number; readonly zoom: number };

/** A rectangle of the source picture, in the source's own pixels. */
export type CropArea = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type Crop = {
  /** The library's media offset, in container pixels. Opaque outside the frame. */
  readonly x: number;
  readonly y: number;
  /**
   * The library's zoom: the picture's scale over its whole-picture fit in the
   * stage. Held between the frame's fill and 10× of it (`zoomBounds`).
   */
  readonly zoom: number;
  /**
   * What the frame currently shows, in source pixels. Null until the picture
   * has been decoded and measured — `encodeForUpload` falls back to the
   * centred rectangle, which is exactly what the frame shows at rest.
   */
  readonly area: CropArea | null;
  /**
   * The same rectangle as a fraction of the picture, 0–100. Null alongside
   * `area`, and re-measured with it whenever the shape changes (`reshape`).
   */
  readonly areaPercent: CropArea | null;
  /**
   * What `x`, `y` and `zoom` were counted on: the stage's width and the
   * frame's, in CSS pixels. Absent on a framing no stage has measured.
   */
  readonly on?: CountedOn;
};

export type CountedOn = { readonly stage: number; readonly frame: number };

/**
 * The zoom track's two ends, as shares of the frame's fill: the floor is the
 * fill itself, the ceiling 10× (CropViewport.jsx `CROP_ZOOM_MIN` /
 * `CROP_ZOOM_MAX`; each crop's sidecar).
 */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 10;

/**
 * Never framed: no rectangle, and nothing it was counted on. The frame opens it
 * at its fill, centred (`placeIn`), whatever the shape, and hands back a
 * measured framing from then on.
 */
export const CENTERED: Crop = { x: 0, y: 0, zoom: 1, area: null, areaPercent: null };

function clamp(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) return low;
  return Math.min(high, Math.max(low, value));
}

/**
 * Whether two framings are the same framing.
 *
 * NOT a nicety: the cropper re-reports its position whenever it recomputes —
 * on every re-render, including the one our own report caused. Handing back a
 * fresh object each time makes that a state change, the state change makes
 * another render, and the render makes another report; React stops it with
 * "Maximum update depth exceeded". Comparing by value is what closes the loop.
 */
export function sameCrop(a: Crop, b: Crop): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.zoom === b.zoom &&
    a.on?.stage === b.on?.stage &&
    a.on?.frame === b.on?.frame &&
    sameArea(a.area, b.area) &&
    sameArea(a.areaPercent, b.areaPercent)
  );
}

function sameArea(a: CropArea | null, b: CropArea | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** A width and a height — CSS pixels for the frame, the source's own for a picture. */
export type Size = { readonly width: number; readonly height: number };

/**
 * The picture as the library lays it at 1× in the stage — react-easy-crop
 * 6.2.5 `computeSizes`, `objectFit: "contain"`: fitted whole into the box, and never
 * scaled past its own pixels (a picture smaller than the box stands at its own
 * size).
 */
export function fittedPicture(source: Size, box: Size): Size {
  if (source.width <= box.width && source.height <= box.height) return source;
  const aspect = source.width / source.height;
  return box.width / box.height > aspect
    ? { width: box.height * aspect, height: box.height }
    : { width: box.width, height: box.width / aspect };
}

/**
 * Which crop a stage belongs to: the post's (three shapes, chosen), a video's
 * cover (the clip's shape, locked) or the profile picture (the circle).
 */
export type CropKind = "post" | "cover" | "avatar";

/**
 * The boards' stages at their 390 artboard — one per crop, the same under
 * every shape (ComposeCrop.md:7, CoverCrop.md:11, AvatarCrop.md:7). On a
 * wider column the stage keeps this proportion at the column's width.
 */
export const CROP_STAGE: Readonly<Record<CropKind, Size>> = {
  post: { width: 390, height: 488 },
  cover: { width: 390, height: 488 },
  avatar: { width: 390, height: 390 },
};

/**
 * The column's gutter. The post's frame spans the stage; the cover's and the
 * circle stand between the gutters (CropViewport.jsx `inset`).
 */
export const CROP_GUTTER = 24;

/** Under this a stage never stands; the page scrolls instead (every crop's sidecar). */
export const STAGE_MIN_HEIGHT = 240;

/**
 * The stage's width in a column `column` wide where the window leaves it `room`
 * in height: null where the column's width fits, else the width that keeps the
 * proportion in that height, in whole pixels so the frame is measured exactly
 * where it stands, and never one under `STAGE_MIN_HEIGHT` high.
 */
export function cappedWidth(kind: CropKind, column: number, room: number): number | null {
  const board = CROP_STAGE[kind];
  const across = board.width / board.height;
  const width = Math.max(Math.floor(room * across), Math.ceil(STAGE_MIN_HEIGHT * across));
  return width < column ? width : null;
}

/**
 * The gutter beside a cover's frame and the circle's: the column's own 24, and
 * on a stage the window caps the 24 of a 390 stage scaled down with it, so the
 * frame scales as the stage does (CoverCrop.md:15-17).
 */
export function gutterOf(width: number, column: number): number {
  return CROP_GUTTER * Math.min(1, width / Math.min(CROP_STAGE.post.width, column));
}

/** A frame inside its stage: where it stands and how large it is, in CSS pixels. */
export type Frame = Size & { readonly left: number; readonly top: number };

/** The stage at `width`, in the board's proportion. */
export function stageOf(kind: CropKind, width: number): Size {
  const board = CROP_STAGE[kind];
  return { width, height: (width * board.height) / board.width };
}

/**
 * The fixed frame of `ratio` (width ÷ height) in a stage `stageWidth` wide:
 * the stage's full width for a post, the width between the gutters for a
 * cover or the circle, at the ratio EXACTLY — what is cut is what is uploaded,
 * so the frame never rounds to a board's whole pixel — and centred.
 * A ratio too tall for the stage stands at the stage's height instead.
 */
export function frameOf(kind: CropKind, ratio: number, stageWidth: number, gutter: number = CROP_GUTTER): Frame {
  const stage = stageOf(kind, stageWidth);
  const across = kind === "post" ? stageWidth : stageWidth - 2 * gutter;
  const width = Math.min(across, stage.height * ratio);
  const height = width / ratio;
  return { width, height, left: (stageWidth - width) / 2, top: (stage.height - height) / 2 };
}

/** The zoom at which the laid picture just covers the frame. */
export function fillOf(picture: Size, frame: Size): number {
  return Math.max(frame.width / picture.width, frame.height / picture.height);
}

/** Where a crop's zoom may stand, in the library's units. */
export type ZoomBounds = { readonly floor: number; readonly ceiling: number };

/**
 * The zoom's floor and ceiling for a picture laid `picture` (the library's 1×
 * fit, `fittedPicture`) under the frame of `ratio`.
 *
 * The floor is the frame's fill: nothing outside the picture can show inside
 * the frame. The ceiling is 10× — of the TALLEST frame the stage holds on
 * a post, so that a shape switch, which may only ever raise the zoom
 * (ComposeCrop.md:19-21), never meets a ceiling below where the picture
 * stands. A cover and the circle have one frame, so theirs is 10× their fill.
 */
export function zoomBounds(
  kind: CropKind,
  picture: Size,
  ratio: number,
  stageWidth: number,
  gutter: number = CROP_GUTTER,
): ZoomBounds {
  const floor = fillOf(picture, frameOf(kind, ratio, stageWidth, gutter));
  const tallest = kind === "post" ? fillOf(picture, frameOf(kind, POST_SHAPES.tall.ratio, stageWidth)) : floor;
  return { floor, ceiling: MAX_ZOOM * Math.max(floor, tallest) };
}

/** A zoom held between the bounds; a value that is not a number stands at the floor. */
export function holdZoom(zoom: number, bounds: ZoomBounds): number {
  return clamp(zoom, bounds.floor, bounds.ceiling);
}

/**
 * The offset held where an edge of the picture meets the frame's — the
 * library's own bound (`restrictPosition`: |offset| ≤ |picture · zoom − frame| / 2).
 */
export function holdOffset(
  offset: { readonly x: number; readonly y: number },
  picture: Size,
  frame: Size,
  zoom: number,
): { x: number; y: number } {
  const hold = (value: number, laid: number, window: number) => {
    const limit = Math.abs((laid * zoom) / 2 - window / 2);
    return Math.max(-limit, Math.min(limit, value));
  };
  return { x: hold(offset.x, picture.width, frame.width), y: hold(offset.y, picture.height, frame.height) };
}

/**
 * The source's own extent, read back off the measured rectangle: the same cut
 * in source pixels and as a share of the picture (`areaPercent`'s note above).
 * Null until the frame has measured the picture.
 */
export function sourceOf(crop: Crop): Size | null {
  const { area, areaPercent } = crop;
  if (!usableArea(area) || !usableArea(areaPercent)) return null;
  return { width: (area.width * 100) / areaPercent.width, height: (area.height * 100) / areaPercent.height };
}

/**
 * What the frame shows for a framing, in both units — the rectangle the
 * library reports through `onCropComplete` for it.
 *
 * react-easy-crop 6.2.5 `computeCroppedArea` at rotation 0 with the position
 * restricted, line for line: the library does not export it, and a picture
 * that is not on the stage has no cropper to ask. Its `aspect` is the frame's
 * own (`getAspect()` takes the `cropSize`'s when one is given, as the frame
 * always does). `picture` is the laid size at 1× (`fittedPicture`), `source`
 * the picture's own pixels.
 */
export function measuredArea(
  framing: { readonly x: number; readonly y: number; readonly zoom: number },
  picture: Size,
  frame: Size,
  source: Size,
): { area: CropArea; areaPercent: CropArea } {
  const { x, y, zoom } = framing;
  const limit = (max: number, value: number) => Math.min(max, Math.max(0, value));
  const areaPercent = {
    x: limit(100, (((picture.width - frame.width / zoom) / 2 - x / zoom) / picture.width) * 100),
    y: limit(100, (((picture.height - frame.height / zoom) / 2 - y / zoom) / picture.height) * 100),
    width: limit(100, ((frame.width / picture.width) * 100) / zoom),
    height: limit(100, ((frame.height / picture.height) * 100) / zoom),
  };
  const aspect = frame.width / frame.height;
  const widthInPixels = Math.round(limit(source.width, (areaPercent.width * source.width) / 100));
  const heightInPixels = Math.round(limit(source.height, (areaPercent.height * source.height) / 100));
  const size =
    source.width >= source.height * aspect
      ? { width: Math.round(heightInPixels * aspect), height: heightInPixels }
      : { width: widthInPixels, height: Math.round(widthInPixels / aspect) };
  return {
    area: {
      ...size,
      x: Math.round(limit(source.width - size.width, (areaPercent.x * source.width) / 100)),
      y: Math.round(limit(source.height - size.height, (areaPercent.y * source.height) / 100)),
    },
    areaPercent,
  };
}

/**
 * Whether `crop`'s numbers cannot be taken for `here` and its share of the
 * picture can: they were counted on another stage or frame, or they name none,
 * as a framing saved before `on` existed does.
 */
export function countedElsewhere(crop: Crop, here: CountedOn): boolean {
  const { on, areaPercent } = crop;
  return (on === undefined || on.stage !== here.stage || on.frame !== here.frame) && usableArea(areaPercent);
}

/**
 * Where a framing's picture stands on THIS stage: `picture` as laid at 1×,
 * under a frame `here.frame` wide.
 *
 * Counted here, its own numbers are the answer, to the last digit. Counted on
 * another stage, or on none it names, they are derived from the share of the
 * picture the frame showed: the zoom that puts the same share across the frame,
 * and the offset that puts the share's centre under the frame's. A picture
 * never framed stands centred at the fill.
 */
export function placeIn(crop: Crop, picture: Size, here: CountedOn, floor: number): Place {
  const { x, y, zoom, area, areaPercent } = crop;
  if (countedElsewhere(crop, here) && areaPercent !== null) {
    const kept = here.frame / ((picture.width * areaPercent.width) / 100);
    const off = (start: number, length: number, laid: number) => (0.5 - (start + length / 2) / 100) * laid * kept;
    return {
      x: off(areaPercent.x, areaPercent.width, picture.width),
      y: off(areaPercent.y, areaPercent.height, picture.height),
      zoom: kept,
    };
  }
  const neverFramed = area === null && crop.on === undefined && x === 0 && y === 0 && zoom === CENTERED.zoom;
  return neverFramed ? { x: 0, y: 0, zoom: floor } : { x, y, zoom };
}

/**
 * The framing a picture keeps when the post's shape changes to ratio `to`:
 * the frame changes around the picture, never the picture (ComposeCrop.md:19-23).
 *
 * THE STAGE DOES NOT CHANGE with the shape, so the picture's laid size does not
 * either, and the zoom and the offset — the picture's centre from the stage's, in CSS
 * pixels — simply stay. Only the new frame's own bounds move them, each by the
 * least it asks: the zoom rises to the new frame's fill where it stood below
 * it (never further, and never down), and the offset shifts just enough that
 * no edge of the picture comes inside the frame. A framing counted on a stage
 * of another width is drawn on this one first (`placeIn`); one that names no
 * stage has not stood on any since it was saved, and its numbers are taken for
 * this one's.
 *
 * The old shape's measured rectangle is replaced by the new frame's
 * (`measuredArea`) — the one the library reports once the picture is on the
 * stage. Every picture of the post is re-shaped, and only one stands on the
 * stage: the others are never measured again unless the reader visits them, so
 * without this their upload would fall back to the centred rectangle, not the
 * place they kept. Without a measurement or a stage width there is nothing to
 * measure against; the rectangle goes, the zoom and offset stay, and the frame
 * holds them to the new bounds the moment the picture is on screen again.
 */
export function reshape(crop: Crop, to: number, stageWidth: number | null): Crop {
  const source = sourceOf(crop);
  if (source === null || stageWidth === null || !(stageWidth > 0)) {
    return { ...crop, area: null, areaPercent: null };
  }
  const picture = fittedPicture(source, stageOf("post", stageWidth));
  const bounds = zoomBounds("post", picture, to, stageWidth);
  const frame = frameOf("post", to, stageWidth);
  // The ceiling is the same under every post shape (`zoomBounds`), so holding
  // the zoom can only ever raise it here.
  const on = { stage: stageWidth, frame: frame.width };
  const place = placeIn({ ...crop, on: crop.on ?? on }, picture, on, bounds.floor);
  const zoom = holdZoom(place.zoom, bounds);
  const held = { zoom, ...holdOffset(place, picture, frame, zoom) };
  return { ...held, ...measuredArea(held, picture, frame, source), on };
}

/**
 * Whether a stored area can still be used to encode.
 *
 * A zero-width rectangle would produce a canvas that cannot be drawn, and an
 * area measured before the picture was decoded can arrive that way.
 */
export function usableArea(area: CropArea | null | undefined): area is CropArea {
  return (
    area !== null &&
    area !== undefined &&
    Number.isFinite(area.x) &&
    Number.isFinite(area.y) &&
    Number.isFinite(area.width) &&
    Number.isFinite(area.height) &&
    area.width > 0 &&
    area.height > 0
  );
}
