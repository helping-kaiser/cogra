/** The house page header — back arrow, title, optional trailing action. */
export interface PageHeaderProps {
  /** Omit when the surface renders its own heading below the header. */
  title?: React.ReactNode;
  /** Omit on a tab root — tabs carry no back arrow. */
  backHref?: string;
  /** Accessible name for the arrow-only link, e.g. "Back to feed". */
  backLabel?: string;
  onBack?: (event: React.MouseEvent) => void;
  /** A trailing action: a text-variant link or button. */
  action?: React.ReactNode;
  /** The title names someone though it is no plain string: a title a board's chip draws once per state, each state's words passed through `NameInLine`. It yields its room as a title naming a handle does. */
  named?: boolean;
  /** The data-node name its placer gives this header (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `back`, `title`. */
  node?: string;
}

export declare function PageHeader(props: PageHeaderProps): JSX.Element;
