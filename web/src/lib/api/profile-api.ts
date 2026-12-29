// The profile surface (api-spec.md "Actors"; roadmap "Slice 2.1"):
// public reads by handle, the viewer's own profile, the authored
// chronicle as labelled rows, and the parallel-Registration update.
// The edit's field set is the full form state — a null bio/websiteUrl
// is the explicit clear; the display name never nulls.

import type { ApolloClient } from "@apollo/client";

import {
  MyProfileDocument,
  PrepareProfileUpdateDocument,
  ProfileChronicleDocument,
  ProfileCommentsDocument,
  ProfileFiguresDocument,
  ProfilePostsDocument,
  UserProfileDocument,
  type ProfileChronicleQuery,
  type UserProfileQuery,
} from "@/__generated__/graphql";
import { ASKED_AS_ACCOUNT } from "@/lib/apollo-link";
import { removalMark } from "@/lib/content/removal";
import type { CommentFeedView } from "@/lib/ui/comment-feed-card";
import { fetchOutcome, payloadOutcome, success, type Outcome } from "./outcome";
import { stagedFromPrepared, type StagedWriteView } from "./writes-api";
import type { Page, PostView } from "./content-api";

export type ProfileView = NonNullable<UserProfileQuery["user"]>;

/**
 * The profile's tabs (`CHRONICLE_TABS`). Every profile lands on Posts, from
 * any door (ProfilePosts.md:7, ProfileOther.md:21, Profile.md:25): Posts
 * lists the person's posts as post cards (ProfilePosts.md:3,
 * `fetchProfilePosts`), Comments their comments as comment cards
 * (ProfileComments.md:3, `fetchProfileComments`), Everything is the one tab
 * the chronicle stands on.
 */
export type ChronicleFilter = "posts" | "comments" | "everything";

/** What a chronicle act is, which picks its disc (`_shared.jsx` `ProfileOwnBody`). */
export type ActKind =
  | "post"
  | "comment"
  | "opinion"
  | "walkBack"
  | "profile"
  | "tag"
  | "citation"
  | "other";

/**
 * One row of the actor's chronicle — the honest labelled history
 * (roadmap "Slice 2.1"): what the record did, a snippet of what it
 * touched, the post it opens where CoGra carries one, when it landed, and —
 * for an opinion — its own face and the person it was on.
 */
export type RecordRow = {
  id: string;
  kind: ActKind;
  label: string;
  /** The word riding the title, `on @mira` (an opinion on a person). */
  aside: string | null;
  snippet: string | null;
  postId: string | null;
  landedAt: string;
  /** The opinion's own pair, for the face its disc wears. */
  face: { pDirected: number; pInterest: number; severed: boolean } | null;
  /** What a citation cites, which picks its disc: the thing's own glyph, or the person's avatar. */
  cited: "post" | "comment" | "person" | null;
  /** The person a mention names, and their picture, for the avatar its disc wears. */
  mentioned: { readonly handle: string; readonly avatar: string | null } | null;
  /**
   * The comment the act's door lands the thread on: a tag or a citation of a
   * comment opens the comment in its thread, landed on (Profile.md:89,
   * ProfileOther.md:95), as are `Commented` and `Edited a comment` (Profile.md:91,
   * :95); null for every other act.
   */
  commentId: string | null;
};

/**
 * A POST OR A COMMENT THE PERSON SIGNED THAT IS STILL SETTLING, on the
 * chronicle as its act's card (Profile.md:31, ProfileOther.md:27): the row its
 * landed record will draw — the disc, the verb, the snippet, the door — with
 * its age read off its signing and `Still settling` under it. Its `id` is the
 * record it lands as (`genesisRecordId`), so the settling entry and its record
 * are one row by key.
 */
export type SettlingRow = Omit<RecordRow, "landedAt"> & {
  /**
   * Its own `landing` read PENDING. The server serves a post or comment here
   * only while it settles; one read LANDED in the instant its record is
   * mirrored keeps its row, unmarked, until the next read serves the record.
   */
  readonly pending: boolean;
  /** When its minting record was authored (`createdAt`): the age it reads. */
  readonly signedAt: string;
};

/** One row of the Everything tab: a landed act, or a post or comment still settling. */
export type ChronicleRow = RecordRow | SettlingRow;

/** Whether a chronicle row is a post or comment entry rather than a landed record. */
export function isSettlingEntry(row: ChronicleRow): row is SettlingRow {
  return "signedAt" in row;
}

/**
 * One page of the chronicle per fetch — the server's own default, pinned
 * to `client-constants.json` in `lib/client-constants.test.ts`.
 */
export const PROFILE_PAGE_SIZE = 20;

export async function fetchProfileByHandle(
  client: ApolloClient,
  handle: string,
): Promise<Outcome<ProfileView | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: UserProfileDocument,
      variables: { handle },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.user ?? null);
}

/** The reader's own profile, asked as the account standing now and never as nobody. */
export async function fetchMyProfile(
  client: ApolloClient,
): Promise<Outcome<ProfileView | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: MyProfileDocument,
      fetchPolicy: "network-only",
      context: { [ASKED_AS_ACCOUNT]: true },
    }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.me ?? null);
}

/**
 * THE HEADER'S THREE FIGURES (ProfileHeader; open-questions.md Q35, ruled by
 * jakob 2026-11-10): they count BUNDLES, never records — each labelled and
 * never merged — the posts published (the Posts tab's own connection, a
 * removed and a still-settling post included, never an edit —
 * ProfilePosts.md:17), the people holding an opinion on the person, and the people they
 * hold one on. One person's opinions toward one target are one, however often
 * revised (`RecordConnection.bundleCount`).
 */
export type ProfileFigures = {
  /** Null where the count cannot be stated — the contract's room; the figure is then not drawn. */
  readonly posts: number | null;
  readonly opinionsOn: number | null;
  readonly opinionsBy: number | null;
};

export async function fetchProfileFigures(
  client: ApolloClient,
  id: string,
): Promise<Outcome<ProfileFigures | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: ProfileFiguresDocument,
      variables: { id },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const user = fetched.value.user;
  if (user === null || user === undefined) return success(null);
  return success({
    posts: user.posts.totalCount,
    opinionsOn: user.opinionsOn.bundleCount ?? null,
    opinionsBy: user.opinionsBy.bundleCount ?? null,
  });
}

/**
 * THE POSTS VIEW'S PAGE (ProfilePosts.md:3): the person's posts as the feed
 * card draws them (`User.posts`), the still-settling ones at the head
 * (ProfilePosts.md:9), then the landed ones newest first — the connection the
 * `Posts` figure counts, so the list and the figure agree (:15). Twenty a page,
 * the document's own literal (`profile.graphql`).
 */
export async function fetchProfilePosts(
  client: ApolloClient,
  id: string,
  after: string | null = null,
): Promise<Outcome<Page<PostView>>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: ProfilePostsDocument,
      variables: { id, after },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const posts = fetched.value.user?.posts;
  if (posts === undefined) return success({ items: [], endCursor: null, hasNextPage: false });
  return success({
    items: posts.edges.map((edge) => edge.node),
    endCursor: posts.pageInfo.endCursor ?? null,
    hasNextPage: posts.pageInfo.hasNextPage,
  });
}

/**
 * A comment as the comments view's card draws it: the feed card's own view
 * of it (`CommentFeedView` — the thread's fields, what it answers, the
 * thread's post).
 */
export type ProfileCommentView = CommentFeedView;

/**
 * THE COMMENTS VIEW'S PAGE (ProfileComments.md:3): the person's comments as
 * their cards draw them (`User.comments`), whatever they answer, never an
 * edit — the still-settling ones at the head (ProfileComments.md:5), then the
 * landed ones newest first. Twenty a page, the document's own literal
 * (`profile.graphql`).
 */
export async function fetchProfileComments(
  client: ApolloClient,
  id: string,
  after: string | null = null,
): Promise<Outcome<Page<ProfileCommentView>>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: ProfileCommentsDocument,
      variables: { id, after },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const comments = fetched.value.user?.comments;
  if (comments === undefined) return success({ items: [], endCursor: null, hasNextPage: false });
  return success({
    items: comments.edges.map((edge) => edge.node),
    endCursor: comments.pageInfo.endCursor ?? null,
    hasNextPage: comments.pageInfo.hasNextPage,
  });
}

type ChronicleNode = NonNullable<
  ProfileChronicleQuery["user"]
>["chronicle"]["edges"][number]["node"];

export type RecordNode = Extract<ChronicleNode, { __typename: "Record" }>;

/** What a row's target is, in the chronicle's own words (`on a post`). */
type TargetWords = { aside: string | null; snippet: string | null };

/** The node a record names, read for the row's aside and second line. */
function targetWords(node: RecordNode["target"] | RecordNode["terminal"]): TargetWords {
  switch (node?.__typename) {
    case "User":
      return { aside: `@${node.handle}`, snippet: null };
    case "Post":
      return { aside: "a post", snippet: node.title?.value ?? node.content.value ?? null };
    case "Comment":
      return { aside: "a comment", snippet: node.content.value ?? null };
    default:
      return { aside: null, snippet: null };
  }
}

/**
 * THE CHRONICLE'S VERBS, ONE PER FAMILY IT LISTS (copy-voice, *The
 * chronicle's verbs*, round 22; seam 247 rider 2). A row's title is the act,
 * past tense, its actor the profile's owner and never named; the aside names
 * the target; the second line, where there is one, is the target's own words.
 * A record is one row, whatever gesture signed it.
 *
 * THE VERB READS THE SERVER'S `act` (`RecordAct`, #324), never a shape the
 * client derives: GENESIS is a post published, a comment made or the
 * account's registration; WALK_BACK every record a walk-back signed; VOUCH the
 * opinion that vouched someone in. An opinion is the reader's word for both
 * stance families — "stance" belongs to the docs, never to a screen.
 *
 * Exported because it is a pure decision over the family, the act, the record
 * and whose chronicle it is, and a branch matrix that reads wrong is the whole
 * defect.
 */
export function rowLabel(node: RecordNode, own = false): string {
  const genesis = node.act === "GENESIS";
  switch (node.family) {
    case "PUBLISH":
      return genesis ? "Published a post" : "Edited a post";
    case "REVIEW":
      return genesis ? "Commented" : "Edited a comment";
    case "REGISTRATION":
      // The first record, the account's own registration, is the joining.
      if (genesis) return "Joined";
      return own ? "Updated your profile" : "Updated their profile";
    case "OPINION":
    case "AFFINITY":
      if (node.act === "WALK_BACK") return "Walked back an opinion";
      if (node.act === "VOUCH") return "Vouched for";
      return "Gave an opinion";
    case "TAG": {
      // A tag at (0, 0) is its withdrawal — `Un-tag`'s past (api-spec.md:
      // "(0, 0) is the un-tag, read as withdrawn").
      const what = node.target?.__typename === "Comment" ? "a comment" : "a post";
      return node.pDirected === 0 && node.pInterest === 0 ? `Un-tagged ${what}` : `Tagged ${what}`;
    }
    case "REFERENCE":
      // One taken back reads its own verb (copy-voice, *A citation*): the act
      // the server reads off the counter-batch's shape (`RecordAct`).
      if (node.act === "WITHDRAWAL") return "Withdrew a citation";
      // The cited node's class is the whole distinction (edges.md): a person
      // cited is a mention.
      if (node.terminal?.__typename === "User") return "Mentioned";
      return node.terminal?.__typename === "Comment" ? "Cited a comment" : "Cited a post";
    default:
      // Unblessed (seam 247): families beyond these have no verb yet.
      return "Did something";
  }
}

const KIND: Record<string, ActKind> = {
  PUBLISH: "post",
  REVIEW: "comment",
  OPINION: "opinion",
  AFFINITY: "opinion",
  REGISTRATION: "profile",
  TAG: "tag",
  REFERENCE: "citation",
};

function toRow(node: RecordNode, own: boolean): RecordRow {
  const terminalComment =
    node.terminal?.__typename === "Comment" ? node.terminal : null;
  const targetPost = node.target?.__typename === "Post" ? node.target : null;
  const targetComment = node.target?.__typename === "Comment" ? node.target : null;
  const family = KIND[node.family] ?? "other";
  // A WALK-BACK WEARS 🤷, never the counter-record's own face, which would
  // read as an opinion against (copy-voice, *A walk-back*).
  const kind: ActKind = family === "opinion" && node.act === "WALK_BACK" ? "walkBack" : family;
  const target = targetWords(node.target);
  const cited = targetWords(node.terminal);
  // The aside names the target: an opinion's `on @mira` · `on a post` ·
  // `on a comment` · `on #saltmaps`, a vouch's `@rafa`, a mention's `@ada`, a
  // tag's `#saltmaps` (copy-voice, *The chronicle's verbs*). A Type is no Node,
  // so the topic arrives on its own field (`Record.topic`).
  const topic = node.topic?.name.value ? `#${node.topic.name.value}` : null;
  const onWhat = target.aside ?? topic;
  const aside =
    family === "opinion"
      ? node.act === "VOUCH"
        ? target.aside
        : onWhat === null
          ? null
          : `on ${onWhat}`
      : family === "tag"
        ? topic
        : family === "citation" && node.terminal?.__typename === "User"
          ? cited.aside
          : null;
  // The second line is the target's own words: a review its comment, a
  // citation the cited thing's, anything else the post or comment it names.
  // Once that thing is removed its mark stands where its words were, and no
  // other node's words ever fall through in their place (Profile.md:37, :39).
  const quoted = family === "comment" || family === "citation" ? node.terminal : node.target;
  const removed =
    quoted?.__typename === "Post" || quoted?.__typename === "Comment" ? removalMark(quoted.removal) : null;
  const snippet =
    removed ??
    terminalComment?.content.value ??
    (family === "citation" ? cited.snippet : null) ??
    targetPost?.title?.value ??
    targetPost?.content.value ??
    targetComment?.content.value ??
    null;
  // A Review's thread opens at its parent post, when the parent is a
  // post CoGra carries; nested reply chains stay unlinked until a
  // comment permalink exists.
  const citedPost = family === "citation" && node.terminal?.__typename === "Post" ? node.terminal : null;
  const postId =
    (terminalComment?.target?.__typename === "Post" ? terminalComment.target.id : null) ??
    citedPost?.id ??
    targetPost?.id ??
    (targetComment?.target?.__typename === "Post" ? targetComment.target.id : null) ??
    null;
  const mentioned =
    node.terminal?.__typename === "User"
      ? { handle: node.terminal.handle, avatar: node.terminal.avatar?.url ?? null }
      : null;
  return {
    id: node.id,
    kind,
    label: rowLabel(node, own),
    aside,
    snippet,
    postId,
    landedAt: node.landedAt,
    face:
      kind === "opinion"
        ? { pDirected: node.pDirected, pInterest: node.pInterest, severed: node.severed === true }
        : null,
    cited: family === "citation" ? (mentioned !== null ? "person" : node.terminal?.__typename === "Comment" ? "comment" : "post") : null,
    mentioned,
    // A TAG OR A CITATION OF A COMMENT OPENS THE COMMENT IN ITS THREAD, LANDED
    // ON (Profile.md:89, ProfileOther.md:95), as a comment's reference row
    // opens it: the tagged comment is the record's target, the cited one its
    // terminal. A removed one lands the same way, standing as its mark (:97).
    // `Commented` and `Edited a comment` land on the comment the review minted
    // or edited, its terminal (Profile.md:91, :95; ProfileOther.md:97, :101).
    commentId:
      family === "tag"
        ? (targetComment?.id ?? null)
        : family === "citation" || family === "comment"
          ? (terminalComment?.id ?? null)
          : null,
  };
}

/**
 * A still-settling post or comment as its act's row: the verb its landed
 * genesis record reads (`Published a post`, `Commented` — copy-voice, *The
 * chronicle's verbs*), its own words as the snippet (a post's title, else
 * its words), and the door its card opens on the Posts or Comments tab — the
 * post itself, or the thread landed on the comment.
 */
function toSettlingRow(
  node: Extract<ChronicleNode, { __typename: "Post" | "Comment" }>,
): SettlingRow {
  const common = {
    id: node.genesisRecordId,
    aside: null,
    face: null,
    cited: null,
    mentioned: null,
    pending: node.landing.state === "PENDING",
    signedAt: node.createdAt,
  } as const;
  // A removed one reads its mark where its words were (Profile.md:39).
  const removed = removalMark(node.removal);
  if (node.__typename === "Post") {
    return {
      ...common,
      kind: "post",
      label: "Published a post",
      snippet: removed ?? node.title.value ?? node.content.value ?? null,
      postId: node.postId,
      commentId: null,
    };
  }
  return {
    ...common,
    kind: "comment",
    label: "Commented",
    snippet: removed ?? node.content.value ?? null,
    postId: node.post?.id ?? null,
    commentId: node.commentId,
  };
}

/**
 * THE EVERYTHING TAB'S PAGE (`User.chronicle`): the chronicle, every family
 * the person signed, one act to a row — the posts and comments still settling
 * first, newest signed first, then the landed acts newest first, in the order
 * the server pages them (Profile.md:31, ProfileOther.md:27). The Posts and
 * Comments tabs are card views on reads of their own.
 */
export async function fetchProfileChronicle(
  client: ApolloClient,
  id: string,
  after: string | null = null,
  /** The reader's own chronicle, whose profile updates say `your`. */
  own = false,
): Promise<Outcome<Page<ChronicleRow>>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: ProfileChronicleDocument,
      variables: { id, first: PROFILE_PAGE_SIZE, after },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const chronicle = fetched.value.user?.chronicle;
  if (chronicle === undefined) return success({ items: [], endCursor: null, hasNextPage: false });
  // Every entry in the order served: no client-side merge or sort.
  const items: ChronicleRow[] = [];
  for (const { node } of chronicle.edges) {
    items.push(node.__typename === "Record" ? toRow(node, own) : toSettlingRow(node));
  }
  return success({
    items,
    endCursor: chronicle.pageInfo.endCursor ?? null,
    hasNextPage: chronicle.pageInfo.hasNextPage,
  });
}

/**
 * A profile field the update leaves alone, clears, or replaces.
 *
 * The three-valued rule is the profile's own and differs from the two-valued
 * one every content edit uses, which is exactly why it is spelled out in a type
 * rather than left to `undefined` discipline: omitted = untouched, explicit
 * null = cleared, a value = replaced. `undefined` in a GraphQL variables object
 * serialises to an absent field, which is the "untouched" the contract means.
 */
export type MediaSelection = "unchanged" | { readonly clear: true } | { readonly mediaId: string };

/** The three-valued rule above, as the value the variables object carries. */
export function mediaField(selection: MediaSelection | undefined): string | null | undefined {
  if (selection === undefined || selection === "unchanged") return undefined;
  return "clear" in selection ? null : selection.mediaId;
}

export async function prepareProfileUpdate(
  client: ApolloClient,
  fields: {
    displayName: string;
    bio: string | null;
    websiteUrl: string | null;
    avatar?: MediaSelection;
  },
): Promise<Outcome<readonly StagedWriteView[]>> {
  return prepare(client, {
    displayName: fields.displayName,
    bio: fields.bio,
    websiteUrl: fields.websiteUrl,
    avatarMediaId: mediaField(fields.avatar),
  });
}

/**
 * A change that stages the picture ALONE (the head's badge → `AvatarSeal`):
 * every text field omitted, which the contract reads as untouched
 * (`PrepareProfileUpdateInput`, api-spec.md "Content authoring") — so the
 * payload carries the avatar and nothing else, and a bio or website the
 * reader never saw on this screen can never be restated or cleared by it.
 */
export async function prepareAvatarChange(
  client: ApolloClient,
  avatar: Exclude<MediaSelection, "unchanged">,
): Promise<Outcome<readonly StagedWriteView[]>> {
  return prepare(client, { avatarMediaId: mediaField(avatar) });
}

function prepare(
  client: ApolloClient,
  input: {
    displayName?: string;
    bio?: string | null;
    websiteUrl?: string | null;
    avatarMediaId: string | null | undefined;
  },
): Promise<Outcome<readonly StagedWriteView[]>> {
  return payloadOutcome(
    () => client.mutate({ mutation: PrepareProfileUpdateDocument, variables: { input } }),
    (data) => data.prepareProfileUpdate.userErrors,
    (data) => data.prepareProfileUpdate.writes?.map(stagedFromPrepared) ?? null,
  );
}
