import type { StanceBundle, StancePair } from "../stance/StanceReadout";

/**
 * The top of a profile. Not a card — it sits on the page ground, because a card
 * would imply a second card beside it.
 *
 * The two counts say what a reader can place: the people who hold an opinion on
 * this person, and the people they hold an opinion on — bundles, never records
 * (one person's opinions toward one target count once however often revised).
 * Never one merged "followers"
 * figure — a link here has a direction and carries an opinion, so one number would
 * have to hide one of those facts.
 */
export interface ProfileHeaderProps {
  handle: string;
  displayName?: string | null;
  /** Their photo, where they have set one. The monogram is the fallback. */
  avatarSrc?: string;
  /** Their own words, body-medium, unclamped. Omit when there are none. Takes
   *  a node too: where the words were removed, `RedactedContent` stands in
   *  their place rather than the slot collapsing. */
  bio?: string | React.ReactNode;
  website?: string;
  /** Leads the figures row: every post the person published, a removed one included, never an edit. Already formatted. */
  posts?: string | number;
  /** How many people have given an opinion on them. Already formatted. */
  stancesOn?: string | number;
  /** How many opinions they have given. Already formatted. */
  stancesTaken?: string | number;
  /** The viewer's own profile: no opinion to give, so the row carries edit + invites. */
  own?: boolean;
  signedIn?: boolean;
  /** A guest's borrowed view, by handle — the wide anchor reads `@<handle>'s opinion` (StanceControl's `vantage`). */
  vantage?: string;
  /** StanceControl's `vantageHoles`, for a board that re-selects the reader. */
  vantageHoles?: { guest?: string; member?: string; label?: string };
  /** Owned by the shell, like `PostCard.taught`. */
  taught?: boolean;
  bundle?: StanceBundle | null;
  onCommit?: (pick: StancePair, bundle: StanceBundle) => void;
  /** Someone else's profile only, beside the stance control. Sized by its own
   *  word, not by the row — the width the ⋮ needs comes from here. */
  onMessage?: () => void;
  onEdit?: () => void;
  /** The viewer's own profile only, beside Edit profile. */
  onInvites?: () => void;
  /** The viewer's own avatar only: the change badge over the monogram/photo. */
  onAvatarChange?: () => void;
  /** Makes the two opinion figures doors to the opinions page: `Opinions received`
   *  calls it with `"on"`, `Opinions given` with `"by"` — the page's state to
   *  open on. The Posts figure is never a door. */
  onCounts?: (direction: "on" | "by") => void;
  /** The page's own overflow, closing the actions row — an `OverflowMenu` with
   *  `placement="row"`. No band carries a ⋮ (the band law), so a profile's
   *  rare acts hang off the row that holds its other acts. */
  menu?: React.ReactNode;
  /** An application has become approvable and is waiting on this person: the
   *  Invites button wears the bell's dot and its accessible name says so. A
   *  dot and never a count — the button says something is waiting, the list it
   *  opens says how many. */
  invitesWaiting?: boolean;
  /** The locked look on Invites for an applicant (auth.md):
   *  `var(--state-disabled)`, the button still tappable, its tap answering
   *  `You can invite once you're in.` */
  invitesOpacity?: string | number;
  /**
   * A deleted account (`erasure.md` §2–3). The header is unchanged — the same
   * counts, the same tabs and chronicle under it, the same actions row — and
   * only the identity is placeholdered: the reserved disc, `Deleted account`
   * in `text-secondary`, no handle, and `bio` carrying the redaction mark.
   * The shells never go.
   */
  redacted?: boolean;
  /** Off where the screen's own top bar already carries @handle. Defaults to true. */
  showHandle?: boolean;
  /** The name's fitted size and leading (`nameFitSize`): unset at the role's 22px / 28px; a name that would take more than two lines takes the largest whole px that holds two, the leading round(size × 28 / 22). Never cut. */
  nameSize?: string;
  nameLineHeight?: string;
  /** The data-node name its placer gives this header (design ⇄ impl seam 002; renders as attributes only). Given one, it also names its parts: `avatar`, `changeBadge`, `name`, `handle`, `figures` (`posts`, `stancesOn`, `stancesTaken`, each with its `value` and `label`), `bio` (a string bio — a node bio is named by its own placer), `website`, `actionRow` (`edit`, `invites` with its `dot`, `stance` with its `anchor`, `message`; the `menu` is named by its own placer). */
  node?: string;
}

export declare function ProfileHeader(props: ProfileHeaderProps): JSX.Element;
/** The head's two-line rule: given a measure of the name's line count at a size and leading, the largest whole size from 22 down that holds at most two lines, with its leading. `floor` (default 1, the head's: no floor) is the smallest size taken; a name that holds two lines at no size down to it takes the floor, on as many lines as it needs (the tag page's heading: 12). */
export declare function nameFitSize(lines: (size: number, lineHeight: number) => number, floor?: number): { size: number; lineHeight: number };
