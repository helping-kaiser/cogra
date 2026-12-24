// How a reference's two parameters are named and spoken.
//
// D20 fixes the reader-facing words. RELEVANCE is the census's effort
// `f` in the `pDirected` slot: how load-bearing the referenced thing is
// to this post — the same word, the same signed range, and the same slot
// users met on the 2.3 tag sliders. SUPPORT is the census's enthusiasm
// `e` in the `pInterest` slot: endorsing versus refuting, the axis that
// decides whether a mention vouches. Neither census name reaches the
// screen.
//
// Both are bipolar over `[-1, 1]`, so both carry a forced sign — unlike
// a tag's confidence, which cannot go negative.

import { formatDimension } from "./stance-format";

export const RELEVANCE_LABEL = "Relevance";
export const SUPPORT_LABEL = "Support";

/** The same two values with their axes named, for a reader without the row. */
export function formatReferenceParamWords(relevance: number, support: number): string {
  return (
    `${RELEVANCE_LABEL.toLowerCase()} ${formatDimension(relevance)}, ` +
    `${SUPPORT_LABEL.toLowerCase()} ${formatDimension(support)}`
  );
}
