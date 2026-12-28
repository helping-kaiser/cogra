"use client";

// The crop frame — the boarded chrome (ComposeCrop, CoverCrop, AvatarCrop)
// around `react-easy-crop`.
//
// THE ENGINE IS THE LIBRARY, NOT US (jakob, round 5: "i cant imagine that you
// cant find a nice opensource cropping that we can use here"). Its drag, pinch,
// wheel and Safari gesture handling are its own; what lives here is the stage,
// the frame and the bounds of the zoom and the offset the boards draw, the
// scrim, the zoom track and the keyboard route.
//
// ONE CROP MODEL (jakob 2026-11-11, seam 301; sizes ComposeCrop.md:7-13,
// CoverCrop.md:11, AvatarCrop.md:7). The STAGE is one size under every shape —
// 390 × 488 for a post and a cover, 390 × 390 for the circle, at the column's
// width (`stageOf`), or smaller where the window is too short for it (`fitOf`).
// The FRAME is fixed inside it at the shape (`frameOf`) and
// handed to the library as its `cropSize`, so the window never depends on the
// picture and never moves; the library lays the picture fitted whole into the
// stage and the reader moves and zooms it under the frame, the rest of it in
// view under the scrim. The zoom's floor is the frame's fill and its ceiling
// 10× (`zoomBounds`). A picture never framed (`CENTERED`) opens at the fill; a
// framing handed in below the floor rises to it the moment the picture is
// measured. (react-easy-crop 6.2.5 README: `cropSize`,
// `minZoom` / `maxZoom`, `objectFit`, `style` / `classes`.)
//
// THE NON-DRAG ROUTE IS OURS TO FINISH (design.md §10: a non-drag equivalent
// for every drag gesture). The K13 round drew it (CropViewport.jsx, jakob
// 2026-10-05):
//
//  · THE ZOOM IS ON SCREEN — `CropZoom`, a range slider under the stage, from
//    the fill to 10×, because a desktop browser has no pinch. Its value
//    is the zoom as a share of the fill, so its floor reads 1 on every crop.
//  · THE PICTURE PANS BY KEY, under the master's name `Move the picture`: an
//    arrow moves it 1 % of itself, 10 % with Shift, and never past where an
//    edge of the picture meets the frame's (each crop's sidecar). The
//    library's own arrow handling steps in pixels, so the keys are taken here
//    first.
//  · `+`/`-`/`Home` stay as the keyboard's zoom, and a visually hidden
//    paragraph names the keys. `crop-frame.test.tsx` fails if either goes.
//
// THE STAGE IS FULL-BLEED (jakob, round 6: "the area for cropping was to
// small"; every crop board's `margin: 0 -24px`). The `-mx-6` here assumes the
// 24px column every surface holding a cropper has.
//
// THE FRAMING SURVIVES LEAVING THE SCREEN (jakob, round 6), AND ANY CHANGE OF
// THE STAGE'S SIZE. What is kept is the share of the picture the frame showed;
// the library's own inputs, `crop` and `zoom`, are counted on one stage and are
// derived for the stage in hand at each measure (`placeIn`). Every framing this
// frame reports therefore carries the share it was measured at. The saved
// `area` is never replayed through `initialCroppedAreaPixels`, whose rounding
// the README warns "may result in a slight drifting crop/zoom".

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import Cropper, { type Area, type MediaSize, type Point } from "react-easy-crop";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { useMeasureEffect } from "@/lib/ui/measure-effect";

import {
  cappedWidth,
  CENTERED,
  countedElsewhere,
  CROP_STAGE,
  fittedPicture,
  frameOf,
  holdOffset,
  holdZoom,
  MAX_ZOOM,
  measuredArea,
  MIN_ZOOM,
  placeIn,
  sameCrop,
  stageOf,
  usableArea,
  zoomBounds,
  type CountedOn,
  type Crop,
  type CropArea,
  type CropKind,
  type Place,
  type Size,
} from "./crop";
import { AVATAR_RATIO, POST_SHAPES, type PostShape } from "./aspect";

// The frame's shape. A post takes one of the three ruled shapes; the
// profile's avatar is its own fixed frame and is not a post shape (D13).
export type CropFrameShape = PostShape | "avatar";

/**
 * A shape no chip offers: a cover's, locked to the clip it fronts — the clip's
 * shape as it stands in a card in a post, the comment pager's square in a
 * comment (CoverCrop.md:3). Given as the ratio itself.
 */
export type LockedRatio = { readonly ratio: number };

function ratioOf(shape: CropFrameShape | LockedRatio): number {
  if (typeof shape !== "string") return shape.ratio;
  return shape === "avatar" ? AVATAR_RATIO : POST_SHAPES[shape].ratio;
}

function kindOf(shape: CropFrameShape | LockedRatio): CropKind {
  if (typeof shape !== "string") return "cover";
  return shape === "avatar" ? "avatar" : "post";
}

/** One press of a zoom key, as a share of the fill. */
const ZOOM_STEP = 0.1;

/**
 * The library's arrow-key step, in pixels — only reached if our own arrow
 * route below has nothing measured yet. Its default of 1 moves the framing
 * by an amount a reader cannot see.
 */
const KEYBOARD_STEP = 8;

/** The measured stage and picture, and what the boards derive from them. */
type Geometry = {
  readonly source: Size;
  readonly on: CountedOn;
  readonly picture: Size;
  readonly frame: Size;
  readonly floor: number;
  readonly ceiling: number;
};

export function CropFrame({
  src,
  shape,
  crop = CENTERED,
  onChange,
  alt = "",
  zoomSlider = false,
  viewportRef,
  testId = "crop-frame",
  node,
}: {
  src: string;
  shape: CropFrameShape | LockedRatio;
  crop?: Crop;
  onChange: (next: Crop) => void;
  alt?: string;
  /** The stage, for a host that re-frames against its width (`reshape`). */
  viewportRef?: Ref<HTMLDivElement>;
  /** Draws `CropZoom` under the stage (each crop board: "the zoom slider stands under the crop on both platforms"). */
  zoomSlider?: boolean;
  testId?: string;
  /**
   * The registered crop screen (`composeCrop`, `coverCrop`): the stage is its
   * `viewport`, the slider's row its `zoom` and the slider `zoom.input`.
   */
  node?: DataNode;
}) {
  const kind = kindOf(shape);
  const ratio = ratioOf(shape);

  // The library reports position, zoom, and the framed area through three
  // separate callbacks that can fire in one tick. Each merges into the newest
  // value rather than into the one this render closed over, or the second
  // callback would undo the first.
  const latest = useRef(crop);
  useEffect(() => {
    latest.current = crop;
  }, [crop]);

  const report = useCallback(
    (patch: Partial<Crop>) => {
      const next = { ...latest.current, ...patch };
      // A report that changes nothing is not reported. The cropper re-reports
      // its position on every recompute — including the recompute our own
      // report triggered — so passing an equal-but-new object straight through
      // is an infinite render loop rather than a wasted update.
      if (sameCrop(next, latest.current)) return;
      latest.current = next;
      onChange(next);
    },
    [onChange],
  );

  // THE STAGE'S SIZE, read off the laid-out page and kept current by a
  // `ResizeObserver` (MDN) and the window's `resize`: the frame and the zoom's
  // bounds are proportions of it. The ref is the host's too (`viewportRef`).
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [fit, setFit] = useState<Fit>(UNMEASURED);
  // A NEW SIZE REACHES THE CROPPER IN TWO STEPS, the same cropper throughout: a
  // gesture lives in its listeners, and a fresh one would load the picture
  // again. react-easy-crop 6.2.5 takes a new `cropSize` only in an update that
  // leaves the zoom alone (`componentDidUpdate`), so the cut goes first (`cut`)
  // and the place and the zoom drawn for it follow (`drawn`). Each step is set
  // in a layout effect, so none of them is painted.
  const [cut, setCut] = useState<Fit>(UNMEASURED);
  const [drawn, setDrawn] = useState<Fit>(UNMEASURED);
  const { width } = drawn;
  /** The size on its way to the cropper: what it reports meanwhile belongs to no size (`outdated`). */
  const pending = useRef<Fit | null>(null);
  /** The cropper measured the picture on that way, and will not say so again. */
  const missed = useRef(false);
  // The host's ref is handed the same element (React: `useImperativeHandle`).
  useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(
    viewportRef as Ref<HTMLDivElement | null> | undefined,
    () => stage,
    [stage],
  );
  /** What the stage takes beyond its parent's content: the column's gutters (`-mx-6`). */
  const bleed = useRef(0);
  useMeasureEffect(() => {
    if (stage === null) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    const watched = new Set<Element>();
    let laid = UNMEASURED;
    const measure = () => {
      const next = fitOf(kind, stage, bleed);
      for (const element of next.watch) {
        if (watched.has(element)) continue;
        watched.add(element);
        observer?.observe(element);
      }
      if (sameFit(laid, next)) return;
      laid = { width: next.width, capped: next.capped, margin: next.margin };
      pending.current = laid;
      setFit(laid);
    };
    measure();
    // A line that comes to stand in a column already full resizes nothing that
    // is watched: its arrival is what tells (MDN, `MutationObserver`).
    const arrivals = new MutationObserver(measure);
    if (stage.parentElement !== null) arrivals.observe(stage.parentElement, { childList: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
      arrivals.disconnect();
    };
  }, [stage, kind]);

  // The picture's own pixels, as the library read them on load, kept with the
  // source they belong to so a new picture never borrows the last one's.
  const [natural, setNatural] = useState<{ src: string; size: Size } | null>(null);
  const onMediaLoaded = useCallback(
    (media: MediaSize) => setNatural({ src, size: { width: media.naturalWidth, height: media.naturalHeight } }),
    [src],
  );

  const source = natural !== null && natural.src === src ? natural.size : null;
  const geometry = useMemo<Geometry | null>(() => {
    if (!(width > 0) || source === null || !(source.width > 0) || !(source.height > 0)) return null;
    const picture = fittedPicture(source, stageOf(kind, width));
    const frame = frameSize(kind, ratio, width);
    return {
      source,
      picture,
      frame,
      on: { stage: width, frame: frame.width },
      ...zoomBounds(kind, picture, ratio, width),
    };
  }, [width, source, kind, ratio]);

  // Where the picture stands on this stage, held to its bounds.
  const place = geometry === null ? { x: crop.x, y: crop.y, zoom: crop.zoom } : held(placeOf(crop, geometry), geometry);
  const { x, y, zoom } = place;
  /** The place as the cropper is handed it, one object for as long as it stands. */
  const handed = useMemo<Point>(() => ({ x, y }), [x, y]);

  /**
   * One move of the picture, from wherever it stands on this stage, reported
   * with the share it now shows. The library sends a zoom about a point as two
   * reports, the offset for the zoom to come and then the zoom, so an offset is
   * kept as sent and held to the bounds only in what is measured from it.
   */
  const move = useCallback(
    (patch: Partial<Place>) => {
      if (geometry === null) return report(patch);
      const from = placeOf(latest.current, geometry);
      const asked = { ...from, ...patch, zoom: holdZoom(patch.zoom ?? from.zoom, geometry) };
      const next = patch.zoom === undefined ? asked : held(asked, geometry);
      if (samePlace(next, held(from, geometry))) return;
      report({ ...next, ...measured(next, geometry) });
    },
    [report, geometry],
  );

  // THE FLOOR HOLDS. A picture never framed takes its place at the fill, and a
  // framing below the floor rises to it, once the picture is measured. One
  // counted on another stage is not re-reported: its share has not changed.
  // One that names no stage takes this one's numbers, its rectangle untouched,
  // so that a change of shape (`reshape`) starts from where it is drawn.
  useEffect(() => {
    if (geometry === null) return;
    const next = held(placeOf(crop, geometry), geometry);
    if (countedElsewhere(crop, geometry.on)) {
      if (crop.on === undefined) report({ ...next, on: geometry.on });
      return;
    }
    if (next.x === crop.x && next.y === crop.y && next.zoom === crop.zoom) return;
    report({ ...next, ...measured(next, geometry) });
  }, [geometry, crop, report]);

  // The two steps of a new size, and the end of them. This runs after the
  // cropper's own update in the same commit, so its last word on the old size
  // is still dropped.
  useMeasureEffect(() => {
    if (cut !== fit) return setCut(fit);
    if (drawn !== fit) return setDrawn(fit);
    if (pending.current !== fit) return;
    pending.current = null;
    if (missed.current && geometry !== null && !usableArea(latest.current.area)) {
      const stands = held(placeOf(latest.current, geometry), geometry);
      report({ ...stands, ...measured(stands, geometry) });
    }
    missed.current = false;
  }, [fit, cut, drawn, geometry, report]);

  // THE LIBRARY SPEAKS FOR THE STAGE IT MEASURED. Its own observer hears of a
  // new width before this frame has handed it the new cut, and on taking a cut
  // it scales the offset by the cut's growth (`recomputeCropPosition`), which
  // would move a picture already drawn in its place. Such a report is dropped:
  // the framing is drawn for the new size from its share.
  const outdated = useCallback(
    () => pending.current !== null || (stage !== null && Math.abs(widthOf(stage) - width) >= 0.5),
    [stage, width],
  );

  // A DRAG GOES ON THROUGH A CHANGE OF SIZE, AND THROUGH A WHEEL'S ZOOM. The
  // library counts every offset of a drag from the one at the press
  // (`dragStartCrop`), in the pixels of the stage it was pressed on. After
  // either the picture stands elsewhere, so what the pointer has moved since
  // is added to that place.
  const grip = useRef<Grip | null>(null);
  const onInteractionStart = useCallback(
    ({ source }: { source: string }) => {
      if (source !== "mouse" && source !== "touch") return;
      grip.current = { last: handed, shift: { x: 0, y: 0 }, on: geometry?.on ?? null, wheeled: false };
    },
    [handed, geometry],
  );
  // The library takes a wheel's turn with a button held too, and asks here
  // before it reports the turn's offset and then its zoom, in one go.
  const onWheelRequest = useCallback(() => {
    if (grip.current !== null) grip.current.wheeled = true;
    return true;
  }, []);
  // The last move before the release is answered in the next frame, after the
  // library has said the gesture ended, so the grip is kept until then.
  const letGo = useCallback(() => {
    const ended = grip.current;
    if (ended === null) return;
    requestAnimationFrame(() => {
      if (grip.current === ended) grip.current = null;
    });
  }, []);
  const onInteractionEnd = useCallback(
    ({ source }: { source: string }) => {
      if (source === "mouse" || source === "touch") letGo();
    },
    [letGo],
  );

  const onCropChange = useCallback(
    (point: Point) => {
      // The library answers every recompute with the very offset it was handed.
      if (point === handed || outdated()) return;
      const drag = grip.current;
      // A wheel's offset is no drag's: it is counted from where the picture stands.
      if (drag === null || drag.wheeled || geometry === null) return move({ x: point.x, y: point.y });
      const from = placeOf(latest.current, geometry);
      if (drag.on?.stage !== geometry.on.stage || drag.on.frame !== geometry.on.frame) {
        const stood = held(from, geometry);
        drag.shift = { x: stood.x - drag.last.x, y: stood.y - drag.last.y };
        drag.on = geometry.on;
      }
      drag.last = point;
      const to = { x: point.x + drag.shift.x, y: point.y + drag.shift.y };
      move(holdOffset(to, geometry.picture, geometry.frame, holdZoom(from.zoom, geometry)));
    },
    [move, outdated, handed, geometry],
  );
  const onZoomChange = useCallback(
    (next: number) => {
      const drag = grip.current;
      if (drag?.wheeled) {
        drag.wheeled = false;
        drag.on = null;
      }
      if (!outdated()) move({ zoom: next });
    },
    [move, outdated],
  );
  // `croppedAreaPixels` is the rectangle of the SOURCE the frame shows, in the
  // source's own pixels — exactly what the encoder bakes, and independent of
  // the viewport that produced it.
  //
  // Once this frame knows the picture and the stage it measures by itself, and
  // the report only says that it is time to. Between the stage's size and the
  // picture's there is nothing to measure yet.
  //
  // A measurement taken before the cropper has a size to measure against — a
  // hidden container, the tick before layout — comes back zeroed or NaN. It is
  // dropped rather than stored: overwriting a good framing with an unusable one
  // would upload a rectangle the author never chose, and a value that is never
  // equal to itself also keeps the report/re-render cycle from ever settling.
  //
  // The percentage half of the same report is kept beside it. It is what lets a
  // thumbnail downstream draw this framing without decoding the picture —
  // see `crop-preview.ts` — and it costs nothing, being already in hand.
  //
  // A report of the share already held is not news: the laid-out stage stands
  // on fractions of a pixel, and a share a hair off the kept one would replace
  // a whole picture by all but one row of it.
  const onCropComplete = useCallback(
    (percent: Area, pixels: Area) => {
      if (!usableArea(pixels)) return;
      if (outdated()) {
        missed.current = true;
        return;
      }
      const areaPercent = usableArea(percent) ? percent : null;
      if (geometry === null) {
        if (!(width > 0)) report({ area: pixels, areaPercent });
        return;
      }
      const now = latest.current;
      if (usableArea(now.area) && nearShare(now.areaPercent, areaPercent)) return;
      const stands = held(placeOf(now, geometry), geometry);
      report({ ...stands, ...measured(stands, geometry) });
    },
    [report, geometry, outdated, width],
  );

  const floor = geometry?.floor ?? MIN_ZOOM;
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = ZOOM_STEP * floor;
    const at = geometry === null ? latest.current.zoom : placeOf(latest.current, geometry).zoom;
    switch (event.key) {
      case "+":
      case "=":
        event.preventDefault();
        return move({ zoom: at + step });
      case "-":
      case "_":
        event.preventDefault();
        return move({ zoom: at - step });
      case "Home":
        event.preventDefault();
        return move({ x: 0, y: 0, zoom: floor });
      default:
        return;
    }
  };

  // THE ARROWS ARE TAKEN BEFORE THE LIBRARY SEES THEM (capture phase): its own
  // step is a fixed pixel count, the board's is a share of the picture.
  const onArrow = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const way = ARROWS[event.key];
    if (way === undefined || geometry === null) return;
    event.preventDefault();
    event.stopPropagation();
    move(
      panBy(
        held(placeOf(latest.current, geometry), geometry),
        way,
        event.shiftKey ? PAN_STEP_SHIFT : PAN_STEP,
        geometry.picture,
        geometry.frame,
      ),
    );
  };

  const board = CROP_STAGE[kind];
  const describedBy = `${testId}-keys`;
  const ceiling = geometry?.ceiling ?? MAX_ZOOM;

  return (
    <>
      {/* No `w-full`: an auto width plus the negative margins is what makes the
          stage the column's width PLUS its padding. */}
      <div
        ref={setStage}
        {...testAttributes(part(node, "viewport"), testId)}
        style={{
          aspectRatio: `${board.width} / ${board.height}`,
          ...(fit.capped ? { width: `${fit.width}px`, marginLeft: `${fit.margin}px`, marginRight: `${fit.margin}px` } : {}),
        }}
        // No ground of its own: every crop board's stage is transparent, so
        // what the picture leaves uncovered is the page under the scrim.
        // A stage the window caps stands centred in the column by its own
        // margins (`Fit.margin`); `mx-auto` says so but could not place one
        // wider than the parent's content.
        className={`relative flex-none overflow-hidden ${fit.capped ? "mx-auto" : "-mx-6"}`}
        onKeyDown={onKeyDown}
        onKeyDownCapture={onArrow}
        // The library hears no `touchcancel`: a touch the browser takes away
        // ends no interaction of its own.
        onTouchCancel={letGo}
      >
        {/* ONE CROPPER PER SHAPE (`key`), whatever the stage's size: a shape
            changes at a tap, when no gesture is in progress. */}
        <Cropper
          key={ratio}
          image={src}
          aspect={ratio}
          // The FIXED frame (`frameOf`): with a `cropSize` the library's window
          // is this size whatever the picture, centred in the stage.
          cropSize={cut.width > 0 ? frameSize(kind, ratio, cut.width) : undefined}
          crop={handed}
          zoom={zoom}
          minZoom={floor}
          maxZoom={ceiling}
          cropShape={kind === "avatar" ? "round" : "rect"}
          // The whole picture laid in the stage at 1×; the floor, not this,
          // is what keeps the frame covered.
          objectFit="contain"
          // The rule of thirds is a composition aid for the shape an author
          // chooses (ComposeCrop.md:15); a locked window draws none.
          showGrid={kind === "post"}
          keyboardStep={KEYBOARD_STEP}
          // The bounds are held here (`held`). The library would hold a drag to
          // them before its offset is counted for the stage in hand, and an
          // edge could then be out of reach.
          restrictPosition={false}
          onWheelRequest={onWheelRequest}
          onInteractionStart={onInteractionStart}
          onInteractionEnd={onInteractionEnd}
          onCropChange={onCropChange}
          onZoomChange={onZoomChange}
          onCropComplete={onCropComplete}
          onMediaLoaded={onMediaLoaded}
          classes={{ cropAreaClassName: `cg-crop-frame cg-crop-frame--${kind}` }}
          mediaProps={{ alt }}
          cropperProps={{ role: "group", "aria-label": CROP_PAN_NAME, "aria-describedby": describedBy }}
        />
      </div>
      <p id={describedBy} className="sr-only">
        Drag the picture to move it, or use the arrow keys. Press plus to zoom in, minus to zoom
        out, and Home to centre it again.
      </p>
      {/* `CropZoom` (CropViewport.jsx): the drawn track (`.cg-range`,
          `CROP_ZOOM_CSS`) at the column's width, 48px tall so the thumb's
          target is the minimum, no words beside it — its name says what it
          does. Its value is the zoom as a share of the fill. */}
      {zoomSlider && (
        <ZoomTrack
          value={zoom / floor}
          // The input's own step is a hundredth; its bounds are too, so a
          // reader's assistive tech never hears "5.000000000000001".
          max={Math.round((ceiling / floor) * 100) / 100}
          onChange={(share) => move({ zoom: share * floor })}
          node={node}
          testId={testId}
        />
      )}
    </>
  );
}

/** The frame's size before the picture is measured — the stage's, not the picture's. */
function frameSize(kind: CropKind, ratio: number, width: number): Size {
  const frame = frameOf(kind, ratio, width);
  return { width: frame.width, height: frame.height };
}

function placeOf(crop: Crop, { picture, on, floor }: Geometry): Place {
  return placeIn(crop, picture, on, floor);
}

/** A place held to the zoom's bounds and to the frame's edges. */
function held(place: Place, geometry: Geometry): Place {
  const zoom = holdZoom(place.zoom, geometry);
  return { ...holdOffset(place, geometry.picture, geometry.frame, zoom), zoom };
}

/** What the frame shows with the picture there, and the stage it was counted on. */
function measured(place: Place, geometry: Geometry): Pick<Crop, "area" | "areaPercent" | "on"> {
  const { picture, frame, source, on } = geometry;
  return { ...measuredArea(held(place, geometry), picture, frame, source), on };
}

/** Under these two places and two shares are one: a sum's last digits, and a stage's fraction of a pixel. */
const PLACE_NOISE = 1e-6;
const SHARE_NOISE = 0.05;

function samePlace(a: Place, b: Place): boolean {
  return [a.x - b.x, a.y - b.y, a.zoom - b.zoom].every((apart) => Math.abs(apart) < PLACE_NOISE);
}

function nearShare(a: CropArea | null, b: CropArea | null): boolean {
  if (a === null || b === null) return a === b;
  return [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((apart) => Math.abs(apart) < SHARE_NOISE);
}

/** A drag or pinch in progress. */
type Grip = {
  /** The offset the library last reported for it, as reported. */
  last: Point;
  /** What a change of size or a wheel's zoom since the press adds to that. */
  shift: Point;
  /** The stage `shift` was counted on; null where the next move counts it anew. */
  on: CountedOn | null;
  /** A wheel's turn is being reported. */
  wheeled: boolean;
};

/** The stage as laid out: its width, and whether the window caps it. */
type Fit = {
  readonly width: number;
  readonly capped: boolean;
  /**
   * The margin on each side that centres a capped stage in the column it would
   * bleed into. The two sum with its width to the parent's content exactly, so
   * nothing overflows; on a stage wider than that content they are negative,
   * where auto margins would be zero and the stage would run out at the end
   * (CSS Flexible Box Layout §9.6, cross-axis auto margins).
   */
  readonly margin: number;
};

const UNMEASURED: Fit = { width: 0, capped: false, margin: 0 };

function sameFit(a: Fit, b: Fit): boolean {
  return a.width === b.width && a.capped === b.capped && a.margin === b.margin;
}

/**
 * An element's width to the fraction of a pixel it is laid out at, as the
 * library reads it. `clientWidth` alone is that rounded; the rectangle alone
 * would take a transform on the page for the layout's own.
 */
function widthOf(element: HTMLElement): number {
  const { width } = element.getBoundingClientRect();
  return Math.abs(width - element.clientWidth) < 1 ? width : element.clientWidth;
}

const px = (value: string) => parseFloat(value) || 0;

/**
 * THE STAGE FITS THE WINDOW (design/readme.md; every crop's sidecar): as wide
 * as the column, and never taller than the window leaves once every other block
 * has its place.
 *
 * MEASURED, NOT LEFT TO THE LAYOUT: two of the crops stand in a page that grows
 * with its content, where no box has a height the stage could
 * be shrunk into. So the room is the window's height, or that of the full-screen
 * layer the crop stands in, less what stands beside the stage in every column
 * around it. `watch` is all it was read from.
 */
function fitOf(kind: CropKind, stage: HTMLElement, bleed: { current: number }): Fit & { watch: Element[] } {
  const watch: Element[] = [stage];
  const parent = stage.parentElement;
  const around = parent === null ? null : getComputedStyle(parent);
  const content = parent === null || around === null ? 0 : parent.clientWidth - px(around.paddingLeft) - px(around.paddingRight);
  const capped = stage.style.width !== "";
  if (!capped) bleed.current = widthOf(stage) - content;
  const column = capped ? content + bleed.current : widthOf(stage);

  let taken = 0;
  let room: number | null = null;
  for (let at: HTMLElement = stage; at.parentElement !== null && room === null; at = at.parentElement) {
    const box = at.parentElement;
    const style = getComputedStyle(box);
    watch.push(box);
    taken += px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
    const flex = style.display.includes("flex");
    // Beside each other rather than under: only the stage's own branch counts.
    const stacked = flex ? style.flexDirection.startsWith("column") : !style.display.includes("grid");
    if (stacked) {
      let blocks = 0;
      for (const block of box.children) {
        if (!(block instanceof HTMLElement)) continue;
        const its = getComputedStyle(block);
        if (its.display === "none" || its.position === "absolute" || its.position === "fixed") continue;
        blocks += 1;
        taken += px(its.marginTop) + px(its.marginBottom);
        if (block === at) continue;
        watch.push(block);
        // An empty block that grows is the slack of a column, not a block in it.
        if (!(px(its.flexGrow) > 0 && block.childElementCount === 0)) taken += block.offsetHeight;
      }
      if (flex) taken += px(style.rowGap) * Math.max(0, blocks - 1);
    }
    if (style.position === "fixed" && box.clientHeight > 0) room = box.clientHeight - taken;
  }
  const width = column > 0 ? cappedWidth(kind, column, room ?? window.innerHeight - taken) : null;
  return {
    width: width ?? column,
    capped: width !== null,
    margin: width === null ? 0 : (content - width) / 2,
    watch,
  };
}

function ZoomTrack({
  value,
  max,
  onChange,
  node,
  testId,
}: {
  value: number;
  max: number;
  onChange: (share: number) => void;
  node?: DataNode;
  testId: string;
}) {
  const at = max > MIN_ZOOM ? ((value - MIN_ZOOM) / (max - MIN_ZOOM)) * 100 : 0;
  return (
    <div className="flex-none" {...testAttributes(part(node, "zoom"))}>
      <input
        type="range"
        {...testAttributes(part(node, "zoom.input"), `${testId}-zoom`)}
        min={MIN_ZOOM}
        max={max}
        step={0.01}
        value={value}
        aria-label={CROP_ZOOM_NAME}
        onChange={(event) => onChange(Number(event.target.value))}
        className="cg-focus cg-range m-0 block h-12 w-full flex-none"
        style={{ "--cg-range-at": `${Math.min(100, Math.max(0, at)).toFixed(2)}%` } as React.CSSProperties}
      />
    </div>
  );
}

/** The stage's and the slider's spoken names (CropViewport.jsx; blessed, jakob 2026-10-05). */
export const CROP_PAN_NAME = "Move the picture";
export const CROP_ZOOM_NAME = "Zoom";

/** One arrow press moves the picture this share of itself; Shift, ten times it. */
const PAN_STEP = 0.01;
const PAN_STEP_SHIFT = 0.1;

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * The framing one arrow press leaves: the picture moved `share` of its own
 * rendered size along `move`, held where its edge meets the frame's — the
 * library's own bound (`restrictPosition`: |offset| ≤ |picture · zoom − frame| / 2).
 * `picture` is the library's 1× lay, `crop.zoom` already held to the bounds.
 */
export function panBy(
  crop: Pick<Crop, "x" | "y" | "zoom">,
  move: readonly [number, number],
  share: number,
  picture: Size,
  frame: Size,
): { x: number; y: number } {
  const { zoom } = crop;
  const bound = (laid: number, window: number) => Math.abs((laid * zoom) / 2 - window / 2);
  const hold = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  return {
    x: hold(crop.x + move[0] * share * picture.width * zoom, bound(picture.width, frame.width)),
    y: hold(crop.y + move[1] * share * picture.height * zoom, bound(picture.height, frame.height)),
  };
}
