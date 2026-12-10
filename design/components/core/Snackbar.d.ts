/**
 * The transient confirmation of a completed action, fired once per event; on
 * the stream alone, also the error snackbar (`tone="error"`).
 */
export interface SnackbarProps {
  /** `null` leaves the live region mounted and silent. */
  message: string | null;
  /**
   * The snackbar's ONE action, as a word on the message's own line — `Undo`
   * on hiding someone, `Retry` on an error that can be retried. Drawn in
   * `--action-on-snackbar`, never as a pill. Leave it off where a way back
   * would be worse than none (the canceled deletion) or where the act is
   * cheap to do again.
   */
  action?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  /**
   * Overrides how long it stays. Unset: 4000ms for a confirmation (Material's
   * short duration); an error with an action stays until answered or
   * dismissed; an error without one leaves after 10000ms.
   */
  durationMs?: number;
  /**
   * `error` draws the `error` glyph before the message in
   * `--error-on-snackbar`, the message in the bar's own ink, and announces
   * as an alert. Only where a surface has no calm place of its own for a
   * line: today the stream alone.
   */
  tone?: "confirmation" | "error";
  /**
   * The close control at the bar's end, where there is no swipe (the web on
   * a desktop); Escape closes it too. A board whose chip draws both faces
   * passes the chip's hole, the control's CSS display.
   */
  closable?: boolean | string;
  /** Render in flow instead of fixed above the bottom bar — for specimens. */
  inline?: boolean;
  /**
   * Distance from the bottom edge, px. 80 clears the bottom bar on a read
   * surface; pass 16 on a task flow, which carries no bar.
   */
  offset?: number;
  /** The data-node name its placer gives the snackbar's drawn bar (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `message`, `action`, and on an error `icon` and `close`. */
  node?: string;
}

export declare function Snackbar(props: SnackbarProps): JSX.Element;
