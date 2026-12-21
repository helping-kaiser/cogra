// Where Your tags lives and how its arrow and its rows name their way back
// (design readme, the tag pages' origin table; YourTopics.md). One small
// module, so Explore reaches the subpage without importing it.

import type { BackTarget } from "@/lib/ui/back-origin";

/** Your tags: Explore's subpage (design readme, "a subpage off Explore"). */
export const YOUR_TOPICS_HREF = "/explore/topics";

/** The `from` a row's topic page carries: its arrow reads `Back to Your tags`. */
export const FROM_YOUR_TOPICS = "yourTopics";

/**
 * Your tags' arrow (YourTopics.md, jakob 2026-12-16): it reads `Back to
 * Explore` and leads to Explore — Explore's door is the one way in, so a cold
 * entry with no history behind it leads there too. Explore comes back in the
 * state it was left (its own `exploreMemory`).
 */
export const YOUR_TOPICS_BACK: BackTarget = { href: "/explore", label: "Back to Explore" };

/** The topic page a row opens, carrying Your tags as its origin. */
export function topicHref(name: string): string {
  return `/topics/${encodeURIComponent(name)}?from=${FROM_YOUR_TOPICS}`;
}
