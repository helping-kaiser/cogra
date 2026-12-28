"use client";

// THE PROFILE HEADER (design/components/people/ProfileHeader.jsx): the top of
// a profile, your own or someone else's — the one surface whose subject is a
// person. Not a card: it sits on the page ground.
//
// THE SHAPE IS THE COMPACT ONE (jakob 2026-09-01): avatar left, the name (and,
// on your own page, the handle) in the column beside it, the bio below, then
// the one actions row. A summary, not a hero. The handle repeats only where
// the screen's own bar does not already carry it (`showHandle`).
//
// A DELETED ACCOUNT KEEPS THIS WHOLE HEADER (`redacted`, the redacted-actor
// law, jakob 2026-09-11): the reserved disc, `Deleted account` in the system's
// quiet voice, no handle, and the redaction mark standing where the bio's
// words were — a space kept, not a space lost (`RedactedContent`, reason
// `account`). The shells never go.
//
// THE ROW IS THE PAGE'S: the header hands it its node and the page places the
// controls, each named by its own registered part — the wide opinion, Message
// and the ⋮ on someone else's; Edit profile, Invites and the ⋮ on your own.
//
// THE FIGURES, EACH LABELLED, NEVER MERGED (ProfileHeader.jsx; readme §7):
// `Posts`, then `Opinions received` and `Opinions given`, one wording on
// every profile (jakob 2026-12-08). They count BUNDLES, never records — open-questions.md Q35, ruled by
// jakob 2026-11-10: the posts published (a removed and a still-settling
// one included, never an edit), the people holding an opinion on the person, and the people
// they hold one on (`ProfileFigures`). While they fit the column
// beside the avatar they stand under the name; where they do not, they move
// under the avatar-and-name block — a container query on the header's own
// width, 96px of avatar and gap plus the labels' width in rem.
//
// THE ROW HOLDS TWO DOORS AND A FACT (ProfileHeader.jsx `onCounts`, J-A;
// Profile.md:13, ProfileOther.md:9): `Opinions received` opens the opinions
// page on its Received state, `Opinions given` on Given, and `Posts` is no
// door. The row
// itself is no target. Each door is spoken as its figure's number and visible
// words and nothing more (copy-voice, *The profile's figures, spoken*):
// `1,204 Opinions received`, `7 Opinions given`. A door is a link here, the
// web's element for a door that navigates; the master draws a button for the
// canvas's own click.
//
// THE NAME IS WHOLE ON AT MOST TWO LINES (Profile.md:85-87, round 47): at the
// role's 22px on 28px it wraps at its spaces and a too-wide word breaks
// inside; a name that would take more lines takes the largest whole size from
// 22 down that holds two (`nameFitSize`), measured in the browser before the
// paint (`useNameFit`). Nothing is cut and nothing else in the head changes.
//
// THE AVATAR CHANGES WITHOUT THE EDIT SCREEN (ProfileHeader.jsx, jakob
// 2026-09-01): one's own avatar wears a change badge, the door to the
// picture's own crop and seal (Profile.md:47). The avatar itself is not
// tappable — the badge is the door, the picture is a picture — and the 28px
// badge answers to 48px through `cg-hit` without moving a pixel.

import Link from "next/link";
import type { ReactNode } from "react";

import type { OpinionDirection } from "@/lib/profile/opinions-route";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { useNameFit } from "@/lib/ui/name-fit";
import { MonogramAvatar } from "@/lib/ui2/monogram-avatar";
import { REDACTED_ACTOR_NAME } from "@/lib/content/removal";
import { nameInText } from "./names";
import { ladderAge } from "./timestamp";
import { WRITTEN } from "./written";

/** `RedactedContent`'s `account` reason (SensitiveVeil.jsx), the mark in the bio's place. */
export const ACCOUNT_REMOVAL_LINE = "Deleted by the person whose account it was";
/** The same line where CoGra deleted the account (ProfileDeleted.md:93). */
export const ACCOUNT_REMOVAL_RULES_LINE = "Deleted under the platform's rules";
export const ACCOUNT_REMOVAL_DETAIL =
  "Their name and profile are gone. What they signed stays on the graph and still credits them.";

/**
 * An account's removal as it arrives (`User.removal`). `by` is a plain string
 * on purpose: the generated union is checked when this code is built, and an
 * agent added to the API since then still arrives as its own word.
 */
export type AccountRemoval = { readonly at: string; readonly by: string };

/**
 * What the mark says of who and when (ProfileDeleted.md). HOLDER is the
 * person whose account it was, PLATFORM is CoGra (:93), each with the
 * deletion's own moment in the one age ladder. Everything else says neither,
 * so the body stands alone and never reads as the person's own act: no record
 * yet (a deletion still running, or one that does not say who; jakob
 * 2026-12-23, record 139, 3), and an agent this build has no words for.
 */
export function accountMark(
  removal: AccountRemoval | null | undefined,
  now: number = Date.now(),
): { readonly line: string | null; readonly when: string | null } {
  if (removal?.by !== "HOLDER" && removal?.by !== "PLATFORM") return { line: null, when: null };
  return {
    line: removal.by === "HOLDER" ? ACCOUNT_REMOVAL_LINE : ACCOUNT_REMOVAL_RULES_LINE,
    when: ladderAge(removal.at, now) || null,
  };
}

/*
 * THE FIGURES MOVE UNDER WHEN THEY DO NOT FIT (ProfileHeader.jsx
 * `PROFILE_TOP_CSS`): below 96px of avatar and gap plus 16rem of labels, one
 * wording on every profile, the figures take the second row's full width,
 * the name centres on the avatar and the figures keep the header's own 12px
 * gap. Spelled whole so the class scanner sees them.
 */
const UNDER = "@max-[calc(96px+16rem)]:[grid-template-areas:'avatar_name''figures_figures']";
const UNDER_NAME = "@max-[calc(96px+16rem)]:self-center";
const UNDER_FIGURES = "@max-[calc(96px+16rem)]:mt-3";

/** The opinion figures' words, the same on every profile (ProfileHeader.jsx). */
const OPINIONS_RECEIVED = "Opinions received";
const OPINIONS_GIVEN = "Opinions given";

/** Figures are grouped the way every figure in the product groups them (copy-voice: `5,000`). */
const FIGURE_FORMAT = new Intl.NumberFormat("en-US");

/**
 * One figure: its number in title-medium, its label quiet beneath it, never
 * wrapping. Each sets its role whole, tracking included (`ProfileHeader.jsx`,
 * round 27). Given `href` it is a door onto the opinions page, spoken as its
 * number and words alone, its 48px target grown by `cg-hit` without moving a
 * pixel of the drawing (ProfileHeader.jsx, *Every door answers to 48px*);
 * the door adds no border and no padding, the same column.
 */
function Figure({
  value,
  label,
  node,
  href,
}: {
  value: number;
  label: string;
  node?: DataNode;
  href?: string;
}) {
  const figure = FIGURE_FORMAT.format(value);
  const content = (
    <>
      <span {...testAttributes(part(node, "value"))} className="text-title-medium">
        {figure}
      </span>
      <span
        {...testAttributes(part(node, "label"))}
        className="whitespace-nowrap text-label-small text-on-surface-variant"
      >
        {label}
      </span>
    </>
  );
  if (href === undefined) {
    return (
      <div {...testAttributes(node)} className="flex min-w-0 flex-col">
        {content}
      </div>
    );
  }
  return (
    <Link
      href={href}
      aria-label={`${figure} ${label}`}
      {...testAttributes(node)}
      className="cg-state cg-focus cg-hit flex min-w-0 flex-col rounded-small text-left font-sans text-on-surface no-underline"
    >
      {content}
    </Link>
  );
}

type Figures = {
  readonly posts: number | null;
  readonly opinionsOn: number | null;
  readonly opinionsBy: number | null;
};

/**
 * Where the website link goes. The stored value is what its owner typed —
 * `solferreira.art` reads as a page RELATIVE to this one in an href — so a
 * bare host gains `https://`, and a scheme other than http(s) gets no link.
 */
export function websiteHref(value: string): string | null {
  const trimmed = value.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (scheme === null) return `https://${trimmed}`;
  return /^https?$/i.test(scheme[1] ?? "") ? trimmed : null;
}

export function ProfileHeader({
  handle,
  displayName,
  avatarSrc,
  bio,
  website,
  redacted = false,
  removal,
  showHandle = true,
  figures,
  figuresHref,
  own = false,
  onAvatarChange,
  node,
  children,
}: {
  /** One's own avatar's change badge; absent, no badge is drawn. */
  onAvatarChange?: () => void;
  /** The three record counts; a null count is not drawn, and none at all draws no cell. */
  figures?: Figures | null;
  /** Where each opinion figure opens the opinions page, by its direction; absent, no figure is a door. */
  figuresHref?: (direction: OpinionDirection) => string;
  /** One's own profile: its avatar wears the change badge. */
  own?: boolean;
  handle: string;
  displayName?: string | null;
  avatarSrc?: string | null;
  /** Their own words, body-medium, unclamped. Omit when there are none. */
  bio?: string | null;
  website?: string | null;
  /** A deleted account: the identity placeholdered, the shells kept. */
  redacted?: boolean;
  /** Who deleted the account and when, for the mark of a `redacted` one. */
  removal?: AccountRemoval | null;
  /** Off where the screen's own bar already carries `@handle`. */
  showHandle?: boolean;
  /** `profile.identity`; its parts are named under it. */
  node?: DataNode;
  /** The actions row's controls, in the page's order. */
  children: ReactNode;
}) {
  const figuresShown =
    figures !== null &&
    figures !== undefined &&
    (figures.posts !== null || figures.opinionsOn !== null || figures.opinionsBy !== null);
  const name = redacted
    ? REDACTED_ACTOR_NAME
    : displayName?.trim()
      ? displayName
      : handle;
  const mark = redacted ? accountMark(removal) : null;
  const [nameRef, nameFit] = useNameFit<HTMLHeadingElement>(name);
  return (
    <header
      {...testAttributes(node, "profile-identity")}
      className="flex flex-col gap-3 pb-1 pt-3"
    >
      <div className="@container">
      <div className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 [grid-template-areas:'avatar_name''avatar_figures'] ${UNDER}`}>
        <div className="relative flex-none [grid-area:avatar]">
          <MonogramAvatar
            name={name}
            size={80}
            src={redacted ? null : avatarSrc}
            redacted={redacted}
            node={part(node, "avatar")}
            testId="profile-avatar"
          />
          {own && !redacted && onAvatarChange && (
            <button
              type="button"
              aria-label="Change your picture"
              onClick={onAvatarChange}
              {...testAttributes(part(node, "changeBadge"), "profile-change-badge")}
              // Placed inline, as the master places it: `cg-state` sets
              // `position: relative` outside Tailwind's layers, so an
              // `absolute` utility loses to it and the badge drops below
              // the avatar (measured by the conformance harness).
              style={{ position: "absolute", right: -2, bottom: -2 }}
              className="cg-state cg-focus cg-hit grid size-7 cursor-pointer place-items-center rounded-full border-2 border-solid border-surface bg-secondary-container p-0 text-on-secondary-container"
            >
              <Icon name="photo_camera" size={16} />
            </button>
          )}
        </div>
        <div className={`flex min-w-0 flex-col gap-0.5 self-end [grid-area:name] ${UNDER_NAME}`}>
          <h1
            ref={nameRef}
            {...testAttributes(part(node, "name"), "profile-display-name")}
            style={nameFit === null ? undefined : { fontSize: nameFit.size, lineHeight: `${nameFit.lineHeight}px` }}
            className={`m-0 text-title-large [overflow-wrap:break-word] [word-break:normal] ${redacted ? "text-on-surface-variant" : "cg-selectable"}`}
          >
            {name}
          </h1>
          {/* The handle line is a ONE-LINE PLACE (ProfileHeader.jsx, round 40):
              it never wraps, and a handle too long for it is cut with "…". */}
          {showHandle && !redacted && (
            <span
              {...testAttributes(part(node, "handle"), "profile-handle")}
              className="cg-selectable truncate text-body-small text-on-surface-variant"
            >
              @{handle}
            </span>
          )}
        </div>
        {figuresShown && (
          // The row itself is no target: its two opinion figures are the doors
          // (ProfileHeader.jsx, *The row holds two doors and a fact*).
          <div
            {...testAttributes(part(node, "figures"), "profile-figures")}
            className={`mt-1.5 flex w-fit max-w-full gap-5 self-start text-on-surface [grid-area:figures] ${UNDER_FIGURES}`}
          >
            {figures && figures.posts !== null && (
              <Figure value={figures.posts} label="Posts" node={part(node, "figures.posts")} />
            )}
            {figures && figures.opinionsOn !== null && (
              <Figure
                value={figures.opinionsOn}
                label={OPINIONS_RECEIVED}
                node={part(node, "figures.stancesOn")}
                href={figuresHref?.("on")}
              />
            )}
            {figures && figures.opinionsBy !== null && (
              <Figure
                value={figures.opinionsBy}
                label={OPINIONS_GIVEN}
                node={part(node, "figures.stancesTaken")}
                href={figuresHref?.("by")}
              />
            )}
          </div>
        )}
      </div>
      </div>
      {mark !== null ? (
        // The mark lives where the payload was, worded so it never reads as a
        // dead link, nor as a verdict where the person deleted it themselves
        // (ProfileDeleted.md:21).
        <div
          {...testAttributes(part(node, "removalMark"), "profile-removal-mark")}
          className="flex flex-col gap-1 rounded-medium bg-surface-container-high p-4"
        >
          {mark.line !== null && (
            <span {...testAttributes(part(node, "removalMark.line"))} className="text-body-medium text-on-surface">
              {mark.line}
            </span>
          )}
          <span
            {...testAttributes(part(node, "removalMark.detail"))}
            className="text-body-small text-on-surface-variant [text-wrap:pretty]"
          >
            {ACCOUNT_REMOVAL_DETAIL}
          </span>
          {mark.when !== null && (
            <span
              {...testAttributes(part(node, "removalMark.when"))}
              className="text-label-small text-on-surface-variant"
            >
              {mark.when}
            </span>
          )}
        </div>
      ) : (
        bio?.trim() && (
          <p {...testAttributes(part(node, "bio"), "profile-bio")} className={`cg-selectable m-0 text-body-medium ${WRITTEN}`}>
            {nameInText(bio)}
          </p>
        )
      )}
      {!redacted && website?.trim() && <Website value={website} node={part(node, "website")} />}
      <div {...testAttributes(part(node, "actionRow"), "profile-actions")} className="flex items-center gap-2">
        {children}
      </div>
    </header>
  );
}

/**
 * The website row: a block in the header's column, so it spans the column's
 * width as the master's row does (ProfileHeader.jsx: no `alignSelf`, the
 * column's stretch), its words in primary. It is a ONE-LINE PLACE, cut
 * at its end with "…" (jakob 2026-12-21, long-text audit, Q5).
 */
function Website({ value, node }: { value: string; node?: DataNode }) {
  const href = websiteHref(value);
  const className = "truncate text-body-medium text-primary no-underline";
  return href === null ? (
    <span {...testAttributes(node, "profile-website")} className={className}>
      {value}
    </span>
  ) : (
    <a href={href} rel="noreferrer nofollow" {...testAttributes(node, "profile-website")} className={className}>
      {value}
    </a>
  );
}
