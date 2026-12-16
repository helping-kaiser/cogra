import * as React from "react";

export interface DeletionBandProps {
  /** Whole days left of the seven-day window. Spelled out in the line. */
  days?: number;
  /** The request opted into content-level redaction — the line names it. */
  content?: boolean;
  /** Overrides the composed line. The two readings above are the house ones. */
  line?: string;
  /** The way back. `Cancel` unless a surface has reason to say otherwise. */
  actionLabel?: string;
  onCancel?: () => void;
  /** A `Cancel` that did not go through: the sentence keeps its line, `That didn't go through.` with `Retry` stands on a line of its own under it, and `Cancel` is gone. A board drawing both states passes a display hole (`Snackbar`'s `closable` way). */
  fault?: boolean | string;
  /** The display hole of `Cancel`, for a board that draws both states; without it `Cancel` hides whenever `fault` is true. */
  cancel?: string;
  /** The fault line's `Retry`, which asks the cancel again. */
  onRetry?: () => void;
  /** The data-node name its placer gives this band (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `line`, `cancel`, and `fault` with its `retry` where it stands. */
  node?: string;
}

/** The deletion band: a confirmed account deletion's countdown and its cancel,
    riding directly under the surface's header on every logged-in screen until
    the deadline or the cancel. */
export function DeletionBand(props: DeletionBandProps): React.JSX.Element;
