"use client";

// THE WALK (design/components/brand/WalkDrawing.jsx; Landing.md): one orange
// dot, dotted walks out of it, and a quiet field standing around them. It
// arrives whole and still. A pointer or a tap on a near dot draws that dot's
// reach in and lets the one before withdraw, one reach at a time; the movement
// is `walk-drawing.css`'s, off `data-lit` alone.
//
// DECORATION: hidden from assistive technology, no dot takes focus, and
// nothing a reader needs lives in it.
//
// THE BOX MAY BE ANY SHAPE, THE VIEW IS KEPT WHOLE: the board's box has the
// view's own proportions, and where a window gives another one the drawing
// stands centred in it rather than cut, so every lit dot stays inside.

import "./walk-drawing.css";

import { useId, useState } from "react";

import { testAttributes, type DataNode } from "@/lib/ui/data-node";
import { useMediaQuery } from "@/lib/ui/use-media-query";
import {
  fieldDots,
  insideView,
  thirdFrom,
  trailPath,
  WALK_LANDING,
  type WalkSteps,
  type WalkView,
} from "@/lib/ui/walk-geometry";

type Placed = {
  readonly view: WalkView;
  /** How much larger than pinned every dot and trail is drawn. */
  readonly dotScale: number;
  /** The width of the board's box, in px. */
  readonly width: number;
};

/** The phone's strip, 390 by 203 on the board (`LANDING_WALK_PHONE`). */
export const WALK_PHONE: Placed = { view: { x: -172, y: 130, w: 1364, h: 710 }, dotScale: 2.04, width: 390 };
/** The wide window's column, 640 by 900 on the board (`LANDING_WALK_WIDE`). */
export const WALK_WIDE: Placed = { view: { x: 20, y: -145, w: 960, h: 1350 }, dotScale: 1, width: 640 };

/** From here the landing is drawn as `LandingWide`; `--breakpoint-wide` in globals.css is the same width. */
export const WIDE_QUERY = "(min-width: 900px)";

/** Half the house's 48px touch target. */
const PRESS_RADIUS = 24;

/** A dot at the radius it is drawn with. */
const drawnAt =
  (k: number) =>
  (dot: { readonly x: number; readonly y: number; readonly r: number }) => ({ x: dot.x, y: dot.y, r: dot.r * k });

const nearTrail = (k: number) => ({ strokeWidth: 5.2 * k, strokeDasharray: `0 ${13 * k}` });
const secondTrail = (k: number) => ({ strokeWidth: 4 * k, strokeDasharray: `0 ${11 * k}` });
const thirdTrail = (k: number) => ({ strokeWidth: 3.2 * k, strokeDasharray: `0 ${10 * k}` });

/** The trails that stand at rest, pick to near to second to third. */
function RestTrails({ steps, k }: { steps: WalkSteps; k: number }) {
  const drawn = drawnAt(k);
  const { pick, near, second, third } = steps;
  return (
    <>
      {near.map((dot, i) => (
        <path key={`n${i}`} d={trailPath(drawn(pick), drawn(dot), dot.bend, 14 * k, dot.wig)} stroke="var(--walk-near)" {...nearTrail(k)} />
      ))}
      {second.map((dot, i) => (
        <path key={`s${i}`} d={trailPath(drawn(near[dot.from]!), drawn(dot), dot.bend, 12 * k, dot.wig)} stroke="var(--walk-2)" {...secondTrail(k)} />
      ))}
      {third.map((dot, i) => (
        <path key={`t${i}`} d={trailPath(drawn(thirdFrom(steps, dot)), drawn(dot), dot.bend, 10 * k, dot.wig)} stroke="var(--walk-3)" {...thirdTrail(k)} />
      ))}
    </>
  );
}

function Field({ steps, view, k }: { steps: WalkSteps; view: WalkView; k: number }) {
  return fieldDots(steps, view, k).map((dot) => (
    <circle key={`f${dot.x},${dot.y}`} cx={dot.x} cy={dot.y} r={dot.r * k} fill={dot.faint ? "var(--walk-field-faint)" : "var(--walk-field)"} />
  ));
}

/** The lit dots, the pick last; without it, its place is left empty. */
function LitDots({ steps, k, pick }: { steps: WalkSteps; k: number; pick: boolean }) {
  return (
    <>
      {steps.second.map((dot, i) => (
        <circle key={`s${i}`} cx={dot.x} cy={dot.y} r={dot.r * k} fill="var(--walk-2)" />
      ))}
      {steps.third.map((dot, i) => (
        <circle key={`t${i}`} cx={dot.x} cy={dot.y} r={dot.r * k} fill="var(--walk-3)" />
      ))}
      {steps.near.map((dot, i) => (
        <circle key={`n${i}`} cx={dot.x} cy={dot.y} r={dot.r * k} fill="var(--walk-near)" />
      ))}
      {pick && <circle cx={steps.pick.x} cy={steps.pick.y} r={steps.pick.r * k} fill="var(--walk-pick)" />}
    </>
  );
}

/**
 * A composition that stands still, filling its placer's box: no reach, no press,
 * nothing that moves (the entry heads, `entry-head.tsx`). Its box is cut to the
 * drawing's width, so a narrower phone slices the sides evenly.
 */
export function WalkStill({
  steps,
  view,
  dotScale: k,
  pick = true,
  className,
}: {
  steps: WalkSteps;
  view: WalkView;
  dotScale: number;
  /** `false` leaves the pick's place empty for what the placer stands there. */
  pick?: boolean;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={`cg-walk ${className ?? ""}`}>
      <svg
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
        className="block size-full"
      >
        <g fill="none" strokeLinecap="round">
          <RestTrails steps={steps} k={k} />
        </g>
        <g>
          <Field steps={steps} view={view} k={k} />
          <LitDots steps={steps} k={k} pick={pick} />
        </g>
      </svg>
    </div>
  );
}

export function WalkDrawing({ className, node }: { className?: string; node?: DataNode }) {
  const placed = useMediaQuery(WIDE_QUERY) === true ? WALK_WIDE : WALK_PHONE;
  const [lit, setLit] = useState<number | null>(null);
  const id = useId();
  const { view, dotScale: k } = placed;
  const { near, reach } = WALK_LANDING;
  const drawn = drawnAt(k);
  const press = (PRESS_RADIUS * view.w) / placed.width;
  const litMark = (i: number) => (lit === i ? "" : undefined);

  /** One trail of a reach and the mask that draws it in from its start. */
  const reachTrail = (key: string, path: string, style: ReturnType<typeof secondTrail>, further: boolean) => (
    <g key={key}>
      <mask id={`${id}-${key}`} maskUnits="userSpaceOnUse" x={view.x} y={view.y} width={view.w} height={view.h}>
        <path
          d={path}
          pathLength={1}
          stroke="white"
          strokeLinecap="butt"
          strokeWidth={style.strokeWidth * 4}
          className={further ? "cg-walk-mask cg-walk-mask-further" : "cg-walk-mask"}
        />
      </mask>
      <path
        d={path}
        stroke={further ? "var(--walk-3)" : "var(--walk-2)"}
        {...style}
        mask={`url(#${id}-${key})`}
        className="cg-walk-trail"
      />
    </g>
  );

  return (
    <div aria-hidden="true" className={`cg-walk relative ${className ?? ""}`} {...testAttributes(node)}>
      <svg
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        focusable="false"
        className="absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round">
          <RestTrails steps={WALK_LANDING} k={k} />
          {reach.map((steps, i) => (
            <g key={`r${i}`} className="cg-walk-reach" data-lit={litMark(i)} data-reach={i}>
              {steps.flatMap((step, j) => [
                reachTrail(`${i}-${j}`, trailPath(drawn(near[i]!), drawn(step), step.bend, 12 * k, step.wig), secondTrail(k), false),
                step.next === null
                  ? null
                  : reachTrail(`${i}-${j}-further`, trailPath(drawn(step), drawn(step.next), step.next.bend, 10 * k, step.next.wig), thirdTrail(k), true),
              ])}
            </g>
          ))}
        </g>
        <g>
          <Field steps={WALK_LANDING} view={view} k={k} />
          {reach.map((steps, i) => (
            <g key={`d${i}`} className="cg-walk-reach" data-lit={litMark(i)}>
              {steps.flatMap((step, j) => [
                insideView(view, step, step.r * k) ? (
                  <circle key={`${j}`} cx={step.x} cy={step.y} r={step.r * k} className="cg-walk-dot" />
                ) : null,
                step.next !== null && insideView(view, step.next, step.next.r * k) ? (
                  <circle key={`${j}-further`} cx={step.next.x} cy={step.next.y} r={step.next.r * k} className="cg-walk-dot cg-walk-dot-further" />
                ) : null,
              ])}
            </g>
          ))}
          <LitDots steps={WALK_LANDING} k={k} pick />
          {near.map((dot, i) => (
            <circle
              key={`p${i}`}
              cx={dot.x}
              cy={dot.y}
              r={press}
              fill="transparent"
              className="cg-walk-press"
              data-near={i}
              // A finger's press is the click below; its own pointer event
              // would also answer a scroll that merely starts on a dot.
              onPointerEnter={(event) => {
                if (event.pointerType !== "touch") setLit(i);
              }}
              onClick={() => setLit(i)}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
