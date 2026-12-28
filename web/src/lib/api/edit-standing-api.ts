// Where an edited node stands, for the edit's hold (`edit-standing.graphql`).

import type { ApolloClient } from "@apollo/client";

import {
  CommentEditStandingDocument,
  MyProfileStandingDocument,
  PostEditStandingDocument,
} from "@/__generated__/graphql";
import { ASKED_AS_ACCOUNT } from "@/lib/apollo-link";
import { fetchOutcome, success, type Outcome } from "./outcome";
import type { Removal } from "./removal-api";

/** An edited node as the hold reads it. */
export type EditStanding = {
  /** Its last change has landed — and so has the node itself. */
  readonly landed: boolean;
  /** Its payload was removed: an edit of it is refused for that, not for a change in flight. */
  readonly removed: boolean;
  /** The removal itself, for the mark the edit closes onto; null where none. */
  readonly removal: Removal | null;
};

/** The two content kinds an edit surface edits. */
export type EditedKind = "post" | "comment";

/** One post's or comment's standing, read afresh; null where the id names nothing. */
export async function fetchEditStanding(
  client: ApolloClient,
  kind: EditedKind,
  id: string,
): Promise<Outcome<EditStanding | null>> {
  if (kind === "post") {
    const fetched = await fetchOutcome(() =>
      client.query({ query: PostEditStandingDocument, variables: { id }, fetchPolicy: "network-only" }),
    );
    if (fetched.kind !== "success") return fetched;
    const post = fetched.value.post;
    return success(
      post
        ? { landed: post.landing.state === "LANDED", removed: post.removal !== null, removal: post.removal ?? null }
        : null,
    );
  }
  const fetched = await fetchOutcome(() =>
    client.query({ query: CommentEditStandingDocument, variables: { id }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  const comment = fetched.value.comment;
  return success(
    comment
      ? { landed: comment.landing.state === "LANDED", removed: comment.removal !== null, removal: comment.removal ?? null }
      : null,
  );
}

/** The viewer's own profile's standing; null without a session's profile. A profile is never removed. */
export async function fetchMyProfileStanding(client: ApolloClient): Promise<Outcome<EditStanding | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: MyProfileStandingDocument,
      fetchPolicy: "network-only",
      context: { [ASKED_AS_ACCOUNT]: true },
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const me = fetched.value.me;
  return success(me ? { landed: me.landing.state === "LANDED", removed: false, removal: null } : null);
}
