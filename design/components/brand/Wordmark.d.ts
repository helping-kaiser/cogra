/**
 * The wordmark: lowercase `cogra`, Figtree 700, `primary`, the mark standing
 * in for the g at the real glyph's metrics (guidelines/brand-wordmark.html).
 */
export interface WordmarkProps {
  /** The font size in px. One size is in use: 32 (jakob 2026-12-21, L12). */
  size?: number;
  /**
   * Given, the wordmark is spoken as an image of that name (the page's own
   * name, `cogra`); absent, it is hidden from assistive technology (a head's
   * dressing). It is never a link by itself.
   */
  label?: string;
  /** The data-node name its placer gives the wordmark (design ⇄ impl seam 002; renders as attributes only). */
  node?: string;
  style?: React.CSSProperties;
}

export declare function Wordmark(props: WordmarkProps): JSX.Element;
