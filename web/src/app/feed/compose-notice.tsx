"use client";

// ComposeExpired — what the feed says about the post that did not land, and
// the families that keep its shape (ComposeExpired.md:13, :17).
//
// The board is a FEED screen with a card at the top, and that is the right
// shape for THIS outcome: there is no post to look at, so the reader's next
// move is reading someone else's. A post that DID land is a different board
// entirely — the post's own page — and it lives there, not here.
//
// The card stands in the reader's did-not-land cards
// (`didnt-sign/expired-cards.ts`) until its Dismiss, sealed with the rows at
// a keep-locked sign-out (ComposeExpired.md:23); an earlier build carried it
// in the address, which the feed moves into the store once
// (`composeOutcomeOf`). The expiry wording is a promise the wizard has to
// have kept before this renders: "Nothing was signed — your draft is saved"
// is only true because the draft was written back before the redirect.

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { POST_LOCKED, useReaderIsApplicant } from "@/lib/session/reader-state";
import { Button, buttonClassName } from "@/lib/ui/button";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { nameInText } from "@/lib/ui/names";
import { composeDraftStore, draftSummary, type ComposeDraftStore } from "@/lib/compose/draft-store";
import type { ExpiredCard, ExpiredCardKind, SingleCardKind } from "@/lib/didnt-sign/expired-cards";
import { keptPicksName } from "@/lib/stance/kept-batch";

export type ComposeOutcome = "expired";

/** The one query value an earlier build carried; anything else is not a notice. */
export function composeOutcomeOf(value: string | null): ComposeOutcome | null {
  return value === "expired" ? value : null;
}

/** When that notice arrived (its `at`, ms since the epoch); null where the URL carries none. */
export function composeNoticeAt(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const at = Number(value);
  return Number.isSafeInteger(at) ? at : null;
}

export function ComposeNotice({
  onDismiss,
  account,
  drafts = composeDraftStore,
  place = 1,
}: {
  onDismiss: () => void;
  /** Whose post it was; the feed names the reader it shows. */
  account?: string | null;
  drafts?: ComposeDraftStore;
  /** Its place among the did-not-land cards, newest first, from 1 (`didntLandAt`). */
  place?: number;
}) {
  const node = didntLandAt(place);
  // Named from the draft that is still on the device, so the notice says which
  // post did not land rather than "a post".
  const [name, setName] = useState<string | null>(null);
  const applicant = useReaderIsApplicant();
  useEffect(() => {
    let cancelled = false;
    void drafts.load(account).then((draft) => {
      if (!cancelled) setName(draft === null ? null : draftSummary(draft).title);
    });
    return () => {
      cancelled = true;
    };
  }, [drafts, account]);

  return (
    <DidntLandCard
      node={node}
      testId="compose-expired"
      title="Your post didn't land"
      body={`${name === null ? "It" : `"${name}"`} couldn't finish settling. Nothing was signed — your draft is saved.`}
    >
      <Button testId="compose-expired-dismiss" node={part(node, "dismiss")} variant="text" size="sm" onClick={onDismiss}>
        Dismiss
      </Button>
      <Link
        href="/compose"
        // AN APPLICANT IS TOLD, NEVER THE WIZARD (`reader-state.ts`): the
        // composer's every door answers one way.
        onClick={
          applicant
            ? (event) => {
                event.preventDefault();
                carrySnackbar(POST_LOCKED);
              }
            : undefined
        }
        {...testAttributes(part(node, "openDraft"))}
        className={buttonClassName({ size: "sm" })}
      >
        Open the draft
      </Link>
    </DidntLandCard>
  );
}

/**
 * The profile family of the notice (ComposeExpired.md:13, ProfileEdit.md:109):
 * the post's shape, named for its family, with Dismiss alone — no draft is
 * promised (ComposeExpired.md:15; copy-voice "A post that didn't land").
 */
export function ProfileChangeNotice({ onDismiss, place = 1 }: { onDismiss: () => void; place?: number }) {
  const node = didntLandAt(place);
  return (
    <DidntLandCard
      node={node}
      testId="compose-expired-profile"
      title="Your profile change didn't land"
      body="Your profile change couldn't finish settling. Nothing was signed."
    >
      <Button testId="compose-expired-profile-dismiss" node={part(node, "dismiss")} variant="text" size="sm" onClick={onDismiss}>
        Dismiss
      </Button>
    </DidntLandCard>
  );
}

/** The families whose card is one each, named by the act's row. */
export type ActCardKind = Exclude<ExpiredCardKind, SingleCardKind>;

/** Whether a card is one of the families named by the act's row, not a post's or a profile change's. */
export function isActCard(card: ExpiredCard): card is ExpiredCard & { readonly kind: ActCardKind } {
  return card.kind !== "post" && card.kind !== "profileChange";
}

/**
 * THE OTHER FAMILIES' WORDS (ComposeExpired.md:13; ComposeExpired.jsx's
 * `kind` chip, round 88): the title names the family, the body what the act
 * was about — the row's own name (DidntSign.md:7) — then `couldn't finish
 * settling. Nothing was signed.`
 */
export function notLandedWords(kind: ActCardKind, name: string): { title: string; body: string } {
  const tail = "couldn't finish settling. Nothing was signed.";
  switch (kind) {
    case "comment":
      return { title: "Your comment didn't land", body: `Your comment on "${name}" ${tail}` };
    case "edit":
      return { title: "Your edit didn't land", body: `Your edit of "${name}" ${tail}` };
    case "opinion":
      return { title: "Your opinion didn't land", body: `Your opinion of ${name} ${tail}` };
    case "vouch":
      return { title: "Your vouch didn't land", body: `Your vouch for ${name} ${tail}` };
    // A tag's or a citation's card is the rest's of a press that landed in
    // part; the tag's name says what it was put on (copy-voice, FC-G6).
    case "tag":
      return { title: "Your tag didn't land", body: `${name} ${tail}` };
    case "citation":
      return { title: "Your citation didn't land", body: `Your citation of "${name}" ${tail}` };
    // The walk-back's and the picks' bodies are ruled (round 88 lane E, jakob
    // 2026-12-16, point 19).
    case "walkBack":
      return { title: "Your walk-back didn't land", body: `Your walk-back on "${name}" ${tail}` };
    // The row's name is the batch's, `4 kept picks` (DidntSign.md:13); one pick
    // reads the ruled singular, `Your kept pick couldn't finish settling.`
    case "keptBatch":
      return {
        title: "Your picks didn't land",
        body: name === keptPicksName(1) ? `Your kept pick ${tail}` : `Your ${name} ${tail}`,
      };
  }
}

/**
 * A comment's, an edit's, an opinion's, a vouch's, a walk-back's or the kept
 * picks' batch's card (ComposeExpired.md:13, :17): the post's shape named for
 * its family, Dismiss alone (:15).
 */
export function ActNotLandedNotice({
  card,
  onDismiss,
  place = 1,
}: {
  card: ExpiredCard & { readonly kind: ActCardKind };
  onDismiss: () => void;
  place?: number;
}) {
  const words = notLandedWords(card.kind, card.name);
  // A BODY THAT NAMES A PERSON KEEPS THE HANDLE ONE UNIT, and those two kinds
  // alone (ComposeExpired.jsx:44-52): a quoted title is never split.
  const body = card.kind === "opinion" || card.kind === "vouch" ? nameInText(words.body) : words.body;
  const node = didntLandAt(place);
  return (
    <DidntLandCard node={node} testId={`compose-expired-${card.kind}`} title={words.title} body={body}>
      <Button testId={`compose-expired-${card.kind}-dismiss`} node={part(node, "dismiss")} variant="text" size="sm" onClick={onDismiss}>
        Dismiss
      </Button>
    </DidntLandCard>
  );
}

/**
 * The door to `Didn't sign` (Feed.md:3-11; `_shared.jsx` `DidntSignCard`):
 * the count as the card's title — `1 thing didn't sign.`, `{n} things didn't
 * sign.` — and `Review` at its end, small and filled, in `Open the draft`'s
 * place. No control dismisses it; it goes when the page's last row leaves.
 */
export function DidntSignCard({ count }: { count: number }) {
  return (
    <FeedTaskCard node={DIDNT_SIGN} title={didntSignTitle(count)}>
      <Link href={DIDNT_SIGN_ROUTE} {...testAttributes(part(DIDNT_SIGN, "review"))} className={buttonClassName({ size: "sm" })}>
        Review
      </Link>
    </FeedTaskCard>
  );
}

const DIDNT_SIGN: DataNode = { path: "feed.didntSign" };
/**
 * The did-not-land card at its place among the cards at the feed's head,
 * newest first, counted from 1, whatever their kinds (`ComposeExpired`,
 * `KEY_RULES.didntLand`; round 88 lane H, H4): two cards may share a kind, so
 * the place, never the kind, tells them apart, as `didntSign.unsigned`'s rows.
 * Every node inside the card carries the same key.
 */
export function didntLandAt(place: number): DataNode {
  return { path: "feed.didntLand", key: String(place) };
}
/** The page the card opens (ds-plan 1.3; its route is the next change's). */
export const DIDNT_SIGN_ROUTE = "/didnt-sign";

/** The card's title (Feed.md:3). */
export function didntSignTitle(count: number): string {
  return count === 1 ? "1 thing didn't sign." : `${count} things didn't sign.`;
}

function DidntLandCard({
  node,
  testId,
  title,
  body,
  children,
}: {
  node: DataNode;
  testId: string;
  title: string;
  body: ReactNode;
  children: ReactNode;
}) {
  // THE REGISTERED CARD (nodes.json `ComposeExpired`: `feed.didntLand`,
  // `.title`, `.body`, `.dismiss`, `.openDraft`, keyed by the card's
  // place), every family's the same path; the family's own id rides a wrapper
  // that takes no box.
  return (
    <div className="contents" data-testid={testId}>
      <FeedTaskCard node={node} title={title} body={body}>
        {children}
      </FeedTaskCard>
    </div>
  );
}

/**
 * Every head card of the reader's own acts: `TaskCard` (the system speaking,
 * so it wears the task ring and the mark), on the feed card's ground — it
 * says how things stand rather than asking a step the reader owes, so not
 * the notice's olive (Feed.md:7). A card says its title alone where nothing
 * else is novel.
 */
function FeedTaskCard({
  testId,
  node,
  title,
  body,
  children,
}: {
  testId?: string;
  node?: DataNode;
  title: string;
  body?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      {...testAttributes(node, testId)}
      className="cg-task-ring flex flex-col gap-3 rounded-medium p-4 text-on-surface"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="m-0 text-title-medium" {...testAttributes(part(node, "title"))}>
          {title}
        </h2>
        <span className="flex-none text-primary">
          <Icon name="mark" size={20} pickColor="var(--primary-container)" />
        </span>
      </div>
      {body !== undefined && (
        <p
          className="m-0 text-body-medium text-on-surface-variant [overflow-wrap:anywhere]"
          {...testAttributes(part(node, "body"))}
        >
          {body}
        </p>
      )}
      <div className="flex justify-end gap-2">{children}</div>
    </section>
  );
}
