/**
 * PROPOSED. The two rungs of the video control ladder above a feed card's sound
 * disc (readme §13, the reel round).
 *
 * `VideoTransport` — play/pause, elapsed, a real timeline (tap or drag to seek),
 * duration, and the global sticky sound control. It is uniform for every clip:
 * no length threshold decides whether a reader gets controls. Drawn on the post
 * detail view and in the fullscreen viewer.
 *
 * `SeekLine` — the same timeline thinned to a hairline riding above the bottom
 * bar, with no glyphs beside it. The stream's only drawn transport: its pause
 * is a tap on the clip (round 88, jakob 2026-12-16), never a control beside it.
 *
 * Both auto-hide with the rest of the chrome; a tap on the video reveals them.
 */
export interface VideoTransportProps {
  playing?: boolean;
  /** The clip has run to its end. A detail clip stops there rather than
   *  looping, and the play/pause slot becomes Replay. Wins over `playing`. */
  ended?: boolean;
  /** Both are already-formatted times — the component never does arithmetic. */
  elapsed?: string;
  duration?: string;
  /** 0..1 along the timeline. */
  progress?: number;
  muted?: boolean;
  /** Shows the fullscreen toggle at the bar's right end. Defaults to true. */
  fullscreen?: boolean;
  onTogglePlay?: () => void;
  onToggleMute?: () => void;
  onFullscreen?: () => void;
  /** Fired by both skip-back and skip-forward. */
  onSkip?: () => void;
  /** The bar's distance from the frame's bottom edge, clear of the system
   *  gesture zone. Defaults to `GESTURE_ZONE`. */
  inset?: number;
}

export declare function VideoTransport(props: VideoTransportProps): JSX.Element;

export interface SeekLineProps {
  progress?: number;
  elapsed?: string;
  duration?: string;
  /** The data-node name its placer gives the line — the slider itself (design ⇄ impl seam 002; renders as attributes only). */
  node?: string;
}

export declare function SeekLine(props: SeekLineProps): JSX.Element;

/** A slider, not a progress bar: it reports where the clip is and is how the
 *  reader moves it, so it carries the knob and the slider role. */
export interface TimelineProps {
  /** 0..1 along the timeline. */
  progress?: number;
  elapsed?: string;
  duration?: string;
  /** The stream's rung: a 3px hairline with no knob, no glyphs. */
  thin?: boolean;
  /** The ground the timeline lies on: `media` (default) over footage, `surface` on a fill — a voice note's bubble. */
  tone?: "media" | "surface";
  /** The 48px target hangs down from the track's top instead of centring on
   *  it — the transport's bar, where the space above is the clip's own tap. */
  hitBelow?: boolean;
  /** The 48px target rises from the track's foot — the stream's seek line,
   *  which sits on the bottom bar; the surface keeps the caption clear above it. */
  hitAbove?: boolean;
  /** The data-node name its placer gives the slider (design ⇄ impl seam 002; renders as attributes only). */
  node?: string;
}

export declare function Timeline(props: TimelineProps): JSX.Element;

/** The inset that keeps the transport's bottom bar clear of the system
 *  gesture zone. */
export declare const GESTURE_ZONE: number;
