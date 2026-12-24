// WHAT A REMOVED THING READS, in the system's voice (copy-voice.md, the two
// marks): the author's own removal and the platform's never read alike.

import type { RemovalAgent } from "@/__generated__/graphql";

/** The author's own removal, their account deletion's sweep included. */
export const REMOVED_BY_AUTHOR = "Removed by its author";

/** The mark a moderation verdict's or CoGra's own removal reads. */
export const REMOVED_UNDER_RULES = "Removed under the platform's rules";

/** The word a deleted account reads, in the system's voice (`ActorChip.jsx`). */
export const REDACTED_ACTOR_NAME = "Deleted account";

/** Whose removal it was: `platform` is a passed proposal's, `cogra` CoGra's own. */
export type RemovalReason = "author" | "platform" | "cogra";

/** The mark each reason reads. */
export const REMOVED_WORDS: Record<RemovalReason, string> = {
  author: REMOVED_BY_AUTHOR,
  platform: REMOVED_UNDER_RULES,
  cogra: REMOVED_UNDER_RULES,
};

/**
 * A removal's mark in the system's voice (copy-voice, *The kept picks'
 * review*): AUTHOR and ACCOUNT both read `Removed by its author` (api-spec.md:
 * "the data keeps them distinct"), a moderation verdict and CoGra's own
 * removal `Removed under the platform's rules`.
 */
export function removalMark(removal: { readonly by: RemovalAgent } | null | undefined): string | null {
  if (removal === null || removal === undefined) return null;
  return removal.by === "MODERATION" || removal.by === "PLATFORM" ? REMOVED_UNDER_RULES : REMOVED_BY_AUTHOR;
}
