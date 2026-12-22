/**
 * The walk: "Your feed follows your own steps" drawn as dotted footpaths out
 * of one orange dot. Decoration: hidden from assistive technology, never
 * focusable. Its composition is pinned data; its trails follow from it.
 */
export interface WalkDot {
  x: number;
  y: number;
  /** The pinned radius, in field units; drawn at `r * dotScale`. */
  r: number;
  /** The trail's first turn into this dot. */
  bend?: number;
  /** The trail's second turn (an S when its sign differs from `bend`). */
  wig?: number;
}

export interface WalkSteps {
  /** The pick: the same orange dot as the mark's bowl. */
  pick: WalkDot;
  /** The near dots, each walked to from the pick. */
  near: WalkDot[];
  /** The second steps; `from` is the near dot each hangs off. */
  second: (WalkDot & { from: number })[];
  /** The olive third steps; `from` names the near dot whose second step leads to it. */
  third: (WalkDot & { from: number })[];
  /** Per near dot, what a pointer lights from it: field-coloured at rest. */
  reach?: (WalkDot & { next: WalkDot | null })[][];
  /** The quiet field: [x, y, r, alt]; a dot crossing the view's edge, on a trail or crowding a lit dot is dropped. */
  field?: [number, number, number, (0 | 1)?][];
}

export interface WalkDrawingProps {
  /** The placement set, in a 1000 × 1000 field. Defaults to the landing's. */
  steps?: WalkSteps;
  /** The window onto the field (a viewBox). Every lit dot must stand wholly inside it. */
  view?: { x: number; y: number; w: number; h: number };
  /** The box the drawing fills, in px or any CSS length. */
  width?: number | string;
  height?: number | string;
  /** How much larger than pinned every dot and trail is drawn (the phone draws larger). */
  dotScale?: number;
  /** false leaves the pick's place empty, for a head where something else stands there (Join's inviter picture). */
  pick?: boolean;
  /** The data-node name its placer gives the drawing (design ⇄ impl seam 002; renders as attributes only). */
  node?: string;
  style?: React.CSSProperties;
}

/** The landing's composition (direction B, jakob 2026-12-21). */
export declare const WALK_LANDING: WalkSteps;

export declare function WalkDrawing(props: WalkDrawingProps): JSX.Element;
