/**
 * The guest prompt behind an account-needing slot: ask, never bounce.
 */
export interface JoinPromptProps {
  open?: boolean;
  /** "Keep browsing" — dismiss and leave the reader where they were. */
  onClose?: () => void;
  /** "Sign in or join". */
  onSignIn?: () => void;
  /** Render in flow rather than over a scrim, for specimens. */
  inline?: boolean;
  /** A quiet last line under the answers: the doors to the legal pages. */
  foot?: React.ReactNode;
}

export declare function JoinPrompt(props: JoinPromptProps): JSX.Element | null;

/** The bare dialog surface — surfaceContainerHigh, extra-large rung, 24px
 *  padding, and `--dialog-max-width` held clear of the screen edge by
 *  `--dialog-inset`. */
export interface DialogSurfaceProps {
  /** For a dialog whose content is a master that lays itself out —
   *  `StanceAlternates`' chooser, the key notice. A dialog that asks passes the
   *  three slots instead. */
  children?: React.ReactNode;
  /** `headline-small`. Also the accessible name when `ariaLabel` is omitted. */
  title?: React.ReactNode;
  /** `body-medium` on `onSurfaceVariant`, 16px under the title: a string, a
   *  list of paragraphs, or nodes for a body that needs more than words. */
  body?: React.ReactNode | readonly React.ReactNode[];
  /** A part that is not words, 16px under the body and above the line: the
   *  key step in `Sign out without a backup?`. It carries its own name; a
   *  dialog with one scrolls inside the inset when it outgrows the screen. */
  step?: React.ReactNode;
  /** The fault that keeps the dialog up — `That didn't send. Try again.` —
   *  `body-medium` in `--text-failure`, 16px under the body, announced as an
   *  alert; the commitment's own slot reads `Retry` beside it. */
  line?: React.ReactNode;
  /** The buttons, at the default size, end-aligned, 24px under the body. */
  actions?: React.ReactNode;
  /** A quiet last line under the answers, carrying its own margins and name:
   *  the doors to the legal pages in the guest's ask. */
  foot?: React.ReactNode;
  ariaLabel?: string;
  inline?: boolean;
  /** The safe answer — cancel, keep, stay, close — which the scrim, Escape
   *  and Android's Back all take. Never the destructive act. */
  onScrimPress?: () => void;
  /** Overrides the max only — the inset still holds, so no dialog reaches the
   *  edge. Every product dialog uses the default. */
  width?: string;
  /** The data-node name its placer gives the dialog's surface (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its `title`, `body` and `line` slots; the buttons in `actions` are named by whoever placed them, and the scrim around the surface stays unnamed. */
  node?: string;
}

export declare function DialogSurface(props: DialogSurfaceProps): JSX.Element;
