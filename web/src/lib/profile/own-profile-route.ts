// ONE'S OWN PROFILE IS THE PROFILE TAB'S ROOT, from whatever door opened it
// (Profile.md, "WHEN the reader's own profile is tapped from anywhere";
// Reel.md's own-clip rule): the stream's rail, a card's author, a thread, a
// mention, a search result and a list of people all link a person by their
// handle, so the handle's route hands the reader's own over to `/profile` —
// Profile lit, the band, the handle under the name, no back arrow — and never
// draws it as a drill-in in another tab's stack.

import type { ApolloClient } from "@apollo/client";

import { MeDocument } from "@/__generated__/graphql";

/** The Profile tab's root: the reader's own profile. */
export const OWN_PROFILE_ROOT = "/profile";

/**
 * Whether the viewer this page load already read names `handle` as the
 * signed-in account's own, so its route can hand over before drawing a frame.
 *
 * A cache read only: no viewer read yet, or one left by another account, is
 * no answer, and the route then hands over once its own read finds the
 * profile is the reader's.
 */
export function knownOwnHandle(client: ApolloClient, account: string | null, handle: string): boolean {
  if (account === null) return false;
  // Only the id and the handle are asked of the read, so a cached viewer
  // missing a field another surface selects still answers.
  const me = client.readQuery({ query: MeDocument, returnPartialData: true })?.me ?? null;
  return me != null && me.id === account && me.handle === handle;
}
