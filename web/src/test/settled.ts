// EVERY EDITED NODE HAS LANDED, answered by default (`edit-standing.graphql`):
// the profile edit reads where the profile stands as it opens, and the post and
// comment edits read their node after a refusal at its id, so every test of an
// edit reaches these reads; a test of the hold answers them with its own.

import { HttpResponse } from "msw/http";
import { gqlLink } from "./gql-link";

const LANDED = { __typename: "Landing", state: "LANDED" };

export const EVERYTHING_SETTLED = [
  gqlLink.query("PostEditStanding", ({ variables }) =>
    HttpResponse.json({ data: { post: { __typename: "Post", id: variables.id, landing: LANDED, removal: null } } }),
  ),
  gqlLink.query("CommentEditStanding", ({ variables }) =>
    HttpResponse.json({
      data: { comment: { __typename: "Comment", id: variables.id, landing: LANDED, removal: null } },
    }),
  ),
  gqlLink.query("MyProfileStanding", () =>
    HttpResponse.json({ data: { me: { __typename: "User", id: "u-viewer", landing: LANDED } } }),
  ),
];
