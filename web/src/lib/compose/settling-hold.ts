"use client";

// THE EDIT HOLDS WHILE THE LAST CHANGE SETTLES (EditCompose.md:147-161,
// EditComposeVideo.md:119-123, EditWords.md:77-81, CommentEdit.md:157-171,
// CommentEditVideo.md:115-119, ProfileEdit.md:97-101): one change of an item is
// in flight at a time, so while the item's last change has not landed the
// edit stands open with its commit inert and `Your last change is still
// settling.` in the foot's place, and the hold goes once the change lands.
//
// WHY THE HOLD IS NOT COSMETIC. The server refuses a second edit while a signed
// one is in flight (api-spec.md `preparePostEdit`, `PrepareCommentEditInput`,
// `PrepareProfileUpdateInput`), and the L1 team's answer of 2026-12-02 is that
// a second edit naming a first that has not landed lands, is charged, and is
// ignored as the current version. The hold keeps the reader from paying for an
// act that would change nothing.
//
// WHERE "HAS LANDED" COMES FROM. The node's own `landing`: an unlanded edit
// leaves its node PENDING, and so does a node that has not landed itself
// (api-spec.md `Landing`; `User.landing` for a profile). The edit reads it as
// it opens; a hold re-reads it once per epoch close (deployment.md, the
// stand-in's 3 s `L1_EPOCH_CLOSE_INTERVAL_SECS`) until the change lands.
//
// THE REFUSAL IS READ, NEVER GUESSED. `BAD_INPUT` at the edit's own id also
// refuses an edit of a removed node (and, on a profile, `input` an empty
// update), so the refusal holds the edit only where the edit's own read finds
// the node unlanded (EditCompose.md:159, CommentEdit.md:169). A node the read
// finds removed closes the edit onto the post's page, its mark standing
// (EditCompose.md:161, CommentEdit.md:171): nothing about the edit can be
// tried again.

import { useCallback, useEffect, useRef, useState } from "react";

import type { EditStanding } from "@/lib/api/edit-standing-api";
import type { Outcome, UserError } from "@/lib/api/outcome";

/** How often a held edit asks whether its last change has landed: one epoch close. */
export const SETTLING_POLL_MS = 3_000;

/** A refusal that may be the one-change-in-flight rule: `BAD_INPUT` at exactly `field`. */
export function refusedAt(errors: readonly UserError[], field: string): boolean {
  return errors.some(
    (error) => error.code === "BAD_INPUT" && error.field?.length === 1 && error.field[0] === field,
  );
}

/** What a read of the node says the refusal was. */
export type RefusalReading = "settling" | "removed" | "other" | "unread";

/**
 * Reads the node after a refusal at its id: still settling holds the edit; a
 * removed node was removed while the edit stood open; a landed or vanished
 * node is the refusal's other meaning; no answer is no answer.
 */
export function readingOf(outcome: Outcome<EditStanding | null>): RefusalReading {
  if (outcome.kind !== "success") return "unread";
  const standing = outcome.value;
  if (standing === null) return "other";
  if (standing.removed) return "removed";
  return standing.landed ? "other" : "settling";
}

/**
 * The hold. `held` is true while the last change has not landed; `hold()`
 * holds the edit from a refusal its read confirmed. While held, the node is
 * read again every `pollMs` and the hold goes once it reads landed — or
 * removed, or gone, where nothing settles any more and the edit's own flows
 * answer the next press.
 */
export function useSettlingHold({
  initiallyHeld,
  read,
  pollMs = SETTLING_POLL_MS,
}: {
  initiallyHeld: boolean;
  read: () => Promise<Outcome<EditStanding | null>>;
  pollMs?: number;
}): { held: boolean; hold: () => void } {
  const [held, setHeld] = useState(initiallyHeld);
  // The read as last rendered: the poll asks the current one, never a stale closure.
  const latestRead = useRef(read);
  useEffect(() => {
    latestRead.current = read;
  }, [read]);

  useEffect(() => {
    if (!held) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const outcome = await latestRead.current();
      if (cancelled) return;
      // A read that did not answer says nothing: the hold stands and asks again.
      if (outcome.kind === "success" && (outcome.value === null || outcome.value.landed || outcome.value.removed)) {
        setHeld(false);
        return;
      }
      timer = setTimeout(() => void ask(), pollMs);
    };
    timer = setTimeout(() => void ask(), pollMs);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [held, pollMs]);

  const hold = useCallback(() => setHeld(true), []);
  return { held, hold };
}
