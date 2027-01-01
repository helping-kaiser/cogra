// The content surface (api-spec.md "Content authoring"; roadmap
// "Slice 2"): prepare verbs stage device-signed writes; reads serve the
// display store and need no session. An edit's field set is the full
// form state — a null title/description is the explicit clear; the
// wire's absent-means-untouched channel goes unused by this client.

import type { ApolloClient } from "@apollo/client";

import {
  CommentParentDocument,
  CommentCardDocument,
  CommentRepliesDocument,
  CommentSelfMarkDocument,
  FeedPostFragmentDoc,
  PostCommentCountDocument,
  PostBackingDocument,
  PostCommentsDocument,
  PostDetailDocument,
  PrepareCommentDocument,
  PrepareCommentEditDocument,
  PreparePostDocument,
  PreparePostEditDocument,
  ThreadCommentDocument,
  type CommentFieldsFragment,
  type CommentRepliesQuery,
  type FeedPostFragment,
  type LandingState,
  type PostCommentsQuery,
  type PostDetailQuery,
} from "@/__generated__/graphql";
import type { License } from "@/lib/license";
import type { ReferenceDraft } from "@/lib/references/draft";
import type { StancePair } from "@/lib/stance/model";
import type { TagDraft } from "@/lib/topics/draft";
import { failed, fetchOutcome, payloadOutcome, success, type Outcome } from "./outcome";
import { stagedFromPrepared, type StagedWriteView } from "./writes-api";

/**
 * A post as a card draws it: the `FeedPost` selection, whichever read wrote
 * it — the feed's window, or the cache the detail paints from.
 */
export type PostView = FeedPostFragment;

/**
 * A comment, as THE THREAD'S OWN read serves it.
 *
 * Off `PostComments` rather than `PostDetail` because the sheet is the one
 * comments surface and it is raised from the feed as readily as from the
 * detail — a shape derived from the detail read would name the wrong owner.
 * The two documents select the same fields, so the detail's own page is still
 * assignable to this where the parked reduction has not landed yet.
 */
export type CommentView = NonNullable<
  PostCommentsQuery["post"]
>["comments"]["edges"][number]["node"];
/**
 * A reply, as the EXPAND read serves it (Q49).
 *
 * It is no longer derived from the thread read, because the thread read no
 * longer carries replies: a comment arrives with its branch as a count, and
 * the nodes only exist once a reader unfolds one.
 */
export type ReplyView = NonNullable<
  CommentRepliesQuery["comment"]
>["replies"]["edges"][number]["node"];

export type Page<T> = {
  items: readonly T[];
  endCursor: string | null;
  hasNextPage: boolean;
};

/**
 * Whether a content node is authored but not yet ordered on L1
 * (api-spec.md "Landing"). An unlanded edit reads PENDING too — the
 * text on screen is the pending version.
 */
export function isPending(node: { landing: { state: LandingState } }): boolean {
  return node.landing.state === "PENDING";
}

/**
 * The detail read's own post.
 *
 * NOT `PostView`, which is the FEED query's node: the two queries select
 * different things, and typing the detail's post as the list's hid every field
 * only the detail asks for — `sensitiveSelfMark` among them, which the edit
 * switch needs. The list shape stays assignable to every component that takes a
 * `PostView`, so naming the detail's shape honestly costs those nothing.
 */
export type PostDetailView = NonNullable<PostDetailQuery["post"]>;

export type PostDetail = {
  post: PostDetailView;
  comments: Page<CommentView>;
};

/** The declaration a genesis content write carries (`@/lib/license`). */
export type LicenseChoice = License;

/**
 * A prepared content write: the node id the content will serve under
 * once landed, plus the staged writes for this device to sign.
 */
export type PreparedContent = {
  node: string;
  writes: readonly StagedWriteView[];
};

/**
 * The wire form of a drafted reference (`ReferenceInput`). The composer's
 * references are explicit structured input, never parsed from the body
 * (D15) — the same rule tags follow, and for the same reason: display
 * content and graph structure stay decoupled.
 */
function referenceInputs(references: readonly ReferenceDraft[] | undefined) {
  return (
    references?.map((reference) => ({
      target: reference.targetId,
      relevance: reference.relevance,
      support: reference.support,
    })) ?? null
  );
}

/**
 * One placement being authored: the asset, what it is a picture of, and — for
 * a clip — the still that fronts it.
 *
 * Both travel here rather than with the upload because both are facts about
 * this placement — the same asset can read differently in two posts, and
 * correcting a description or naming another poster is a new version of the
 * post rather than a re-upload. That is what lets the composer upload at pick
 * time.
 */
export type GalleryEntryDraft = {
  mediaId: string;
  /** Empty is not a description; an undescribed picture sends null. */
  altText: string | null;
  /**
   * The poster, on a video placement. Null on a picture and on a clip the
   * author left faceless — going without a cover is always possible.
   */
  coverMediaId?: string | null;
  /**
   * Whether the poster is a frame silently taken from the clip rather than a
   * still the author chose. Null on a picture and on a clip with no cover —
   * the question does not apply — mirroring `coverMediaId`'s own default.
   * True is refused by the contract without a `coverMediaId` alongside it.
   */
  coverTaken?: boolean | null;
};

/**
 * The gallery, as the contract wants it: the list IS the order, so
 * `displayOrder` states each entry's own index and `isCover` is true on the
 * first and nowhere else. A value that disagrees with its position is refused
 * rather than quietly overridden, so both are derived here and never passed in.
 *
 * `isCover` and `coverMediaId` are two different questions and both ride the
 * entry: the first says which attachment LEADS a multi-asset post, the second
 * says which still covers this one clip.
 */
export function attachmentInputs(entries: readonly GalleryEntryDraft[] | undefined) {
  if (entries === undefined || entries.length === 0) return null;
  return entries.map((entry, index) => ({
    mediaId: entry.mediaId,
    displayOrder: index,
    isCover: index === 0,
    altText: entry.altText === null || entry.altText.trim() === "" ? null : entry.altText.trim(),
    coverMediaId: entry.coverMediaId ?? null,
    coverTaken: entry.coverTaken ?? null,
  }));
}

/**
 * The author's own sensitive mark, as the contract wants it.
 *
 * A REASON WITHOUT THE MARK IS A REFUSAL on `["sensitiveReason"]`, so the reason
 * only ever travels WITH `sensitive: true`; a blank one counts as none and is
 * sent as null rather than as an empty string.
 *
 * The switch's value is always stated rather than omitted, because an EDIT is
 * complete state: omitting `sensitive` on an edit would UNMARK a post the author
 * had marked, silently, which is the one direction this must never fail in.
 */
export function sensitiveInput(sensitive: boolean | undefined, reason: string | undefined) {
  const marked = sensitive === true;
  const trimmed = (reason ?? "").trim();
  return {
    sensitive: marked,
    sensitiveReason: marked && trimmed !== "" ? trimmed : null,
  };
}

/**
 * One page per fetch — the server's own default, pinned to
 * `client-constants.json` in `lib/client-constants.test.ts`.
 */
export const CONTENT_PAGE_SIZE = 20;

/**
 * The landed-only opt-out (api-spec.md "Pagination"). Reads serve
 * pending entries by default — they are their author's content already;
 * `includePending: false` serves only what has landed on L1, for a
 * reader who wants the settled graph.
 */
export type ListingOptions = { includePending?: boolean };

const INCLUDE_PENDING_DEFAULT = true;

function includePendingOf(options: ListingOptions): boolean {
  return options.includePending ?? INCLUDE_PENDING_DEFAULT;
}

/**
 * A post's thread: one page of it, and how big the whole thing is.
 *
 * The total rides the page because the sheet states it whether or not the
 * surface underneath drew a count — it is cursor-independent, so it answers
 * the same on page one and page four.
 */
export type CommentThread = Page<CommentView> & { total: number };

/** One page of a post's comments, for the sheet that owns them. */
export async function fetchPostComments(
  client: ApolloClient,
  postId: string,
  after: string | null = null,
  options: ListingOptions = {},
): Promise<Outcome<CommentThread | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: PostCommentsDocument,
      variables: {
        id: postId,
        first: CONTENT_PAGE_SIZE,
        after,
        includePending: includePendingOf(options),
      },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const post = fetched.value.post;
  if (!post) return success(null);
  return success({
    items: post.comments.edges.map((edge) => edge.node),
    endCursor: post.comments.pageInfo.endCursor ?? null,
    hasNextPage: post.comments.pageInfo.hasNextPage,
    total: post.comments.totalCount,
  });
}

/** The size of a post's whole thread, as this reader sees it. Null: no such post. */
export async function fetchCommentCount(client: ApolloClient, postId: string): Promise<Outcome<number | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({ query: PostCommentCountDocument, variables: { id: postId }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.post?.comments.totalCount ?? null);
}

/** One comment as its thread draws it, and the node it answers. */
export type ThreadCommentView = { readonly comment: CommentView; readonly target: string | null };

/**
 * One comment by its id, whichever page holds it, or none: a hidden person's
 * comment is in no page of the reader's and still answers here (api-spec.md
 * "Private viewer state"). Null means the id names no comment.
 */
export async function fetchThreadComment(
  client: ApolloClient,
  id: string,
): Promise<Outcome<ThreadCommentView | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({ query: ThreadCommentDocument, variables: { id }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  const comment = fetched.value.comment;
  return success(comment ? { comment, target: comment.target?.id ?? null } : null);
}

/** A further page of one comment's direct replies (expand). */
export async function fetchCommentReplies(
  client: ApolloClient,
  commentId: string,
  after: string | null = null,
  options: ListingOptions = {},
): Promise<Outcome<Page<ReplyView>>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: CommentRepliesDocument,
      variables: {
        id: commentId,
        first: CONTENT_PAGE_SIZE,
        after,
        includePending: includePendingOf(options),
      },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const comment = fetched.value.comment;
  if (!comment) return failed(new Error("comment vanished under its replies"));
  return success({
    items: comment.replies.edges.map((edge) => edge.node),
    endCursor: comment.replies.pageInfo.endCursor ?? null,
    hasNextPage: comment.replies.pageInfo.hasNextPage,
  });
}


/**
 * The post as the cache already holds it — the card a feed (or any read that
 * selects `FeedPost`) drew it with — or null when it holds less than that.
 *
 * THE POST THE READER JUST TAPPED PAINTS AT ONCE (jakob 2026-10-09). The feed
 * wrote it into the normalized cache under its `Post:<id>` entity; a fragment
 * read answers off that entity whichever query wrote it (Apollo Client,
 * "Reading and writing data to the cache", `readFragment`).
 *
 * ALL OR NOTHING, ON PURPOSE. `returnPartialData` is left at its default
 * (false), so an entity missing any field the card draws — a post the cache
 * only knows as a citation's target, say — reads as null and the page loads
 * exactly as an uncached one does. A half-drawn card is not a faster card.
 *
 * It is the version the detail opens on, never the answer: the detail read
 * still goes to the network (`fetchPostDetail`), and the page decides how its
 * answer lands over what was opened (`app/posts/[id]/detail-freeze.ts`).
 */
export function readCachedPost(
  client: ApolloClient,
  id: string,
  options: ListingOptions = {},
): PostView | null {
  return client.readFragment({
    fragment: FeedPostFragmentDoc,
    // The document carries `PostFields` and the fragments it spreads too, so
    // the root is named (the `fragmentName` option's own rule).
    fragmentName: "FeedPost",
    id: client.cache.identify({ __typename: "Post", id }),
    variables: { includePending: includePendingOf(options) },
  });
}

/**
 * null: the id names no post.
 *
 * NETWORK-ONLY STILL, and the cache paint is `readCachedPost`'s job rather than
 * this read's policy. `client.query` resolves ONE result and has no partial
 * channel — its options carry no `returnPartialData`, and `cache-and-network`
 * is a watched query's policy, not its (Apollo Client 4, `QueryOptions` /
 * `FetchPolicy`). A feed-cached post is always a PARTIAL hit for this document
 * (the page of comments and the author's own mark are never on a feed card),
 * so `cache-first` here would wait on the network all the same — and on a
 * complete hit it would skip the network, which is the read pull-to-refresh
 * and the fresh answer both depend on.
 */
export async function fetchPostDetail(
  client: ApolloClient,
  id: string,
  commentsAfter: string | null = null,
  options: ListingOptions = {},
): Promise<Outcome<PostDetail | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: PostDetailDocument,
      variables: {
        id,
        commentsFirst: CONTENT_PAGE_SIZE,
        commentsAfter,
        includePending: includePendingOf(options),
      },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const post = fetched.value.post;
  if (!post) return success(null);
  return success({
    post,
    comments: {
      items: post.comments.edges.map((edge) => edge.node),
      endCursor: post.comments.pageInfo.endCursor ?? null,
      hasNextPage: post.comments.pageInfo.hasNextPage,
    },
  });
}

/** An author's own mark on their comment, as the edit surface holds it. */
export type CommentSelfMark = {
  readonly sensitive: boolean;
  /** The line shown on the veil; empty when the mark carries none. */
  readonly reason: string;
};

/**
 * The author's own sensitive mark on one comment — what its edit switch shows.
 *
 * Its own read rather than a field on the detail query: see the operation's own
 * note. Null means the comment is gone; the caller keeps the switch where it
 * was rather than guessing at false, because guessing false would offer to
 * unveil something the author had veiled. The reason travels with the mark for
 * the same reason: an edit carries complete state, so a reason left behind is a
 * reason erased.
 */
export async function fetchCommentSelfMark(
  client: ApolloClient,
  id: string,
): Promise<Outcome<CommentSelfMark | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: CommentSelfMarkDocument,
      variables: { id },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const comment = fetched.value.comment;
  if (!comment) return success(null);
  return success({
    sensitive: comment.sensitiveSelfMark,
    reason: comment.sensitiveReason ?? "",
  });
}

/**
 * One comment as every read selects it (`CommentFields`), read afresh — the
 * card that settles an edit in place. Null means the comment is gone.
 *
 * `includePending: false` leaves out the author's own tags and citations that
 * are signed and not landed. The words, the pictures and the mark are served as
 * the author last signed them either way (`isPending` says so).
 */
export async function fetchComment(
  client: ApolloClient,
  id: string,
  includePending?: boolean,
): Promise<Outcome<CommentFieldsFragment | null>> {
  const variables = includePending === undefined ? { id } : { id, includePending };
  const fetched = await fetchOutcome(() =>
    client.query({ query: CommentCardDocument, variables, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.comment ?? null);
}

/**
 * Whether a comment's id names a comment (CommentNotFound.md:3). A removed
 * comment does: it is never deleted, it keeps its place under its mark
 * (CommentNotFound.md:9). False is the answer no; a failed read is the fault.
 */
export async function fetchCommentResolves(client: ApolloClient, id: string): Promise<Outcome<boolean>> {
  const fetched = await fetchOutcome(() =>
    client.query({ query: CommentParentDocument, variables: { id }, fetchPolicy: "network-only" }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.comment != null);
}

/** How far up a chain the landing walks before it settles for the deepest ancestor it found. */
const LANDING_DEPTH = 16;

/**
 * A comment's chain from its top-level ancestor down to itself — what the
 * thread must unfold for the comment to be on screen. One read per level; a
 * chain deeper than the bound, or one the read cannot finish, answers with
 * what it walked so far (the landing then stops at the deepest branch it can
 * open).
 */
export async function fetchCommentChain(
  client: ApolloClient,
  id: string,
): Promise<Outcome<readonly string[]>> {
  const chain = [id];
  let current = id;
  for (let step = 0; step < LANDING_DEPTH; step += 1) {
    const fetched = await fetchOutcome(() =>
      client.query({
        query: CommentParentDocument,
        variables: { id: current },
        fetchPolicy: "network-only",
      }),
    );
    if (fetched.kind !== "success") return step === 0 ? fetched : success(chain);
    const target = fetched.value.comment?.target;
    if (target?.__typename !== "Comment") return success(chain);
    current = target.id;
    chain.unshift(current);
  }
  return success(chain);
}

function liftPrepared(payload: {
  node?: string | null;
  writes?: readonly Parameters<typeof stagedFromPrepared>[0][] | null;
}): PreparedContent | null {
  if (!payload.node || !payload.writes) return null;
  return { node: payload.node, writes: payload.writes.map(stagedFromPrepared) };
}

export async function preparePost(
  client: ApolloClient,
  fields: {
    title: string | null;
    description: string | null;
    /** Null on a media post: the body is words XOR media (D16). */
    content: string | null;
    license: LicenseChoice;
    tags?: readonly TagDraft[];
    references?: readonly ReferenceDraft[];
    /** Assets already uploaded, in gallery order, each with its description. */
    attachments?: readonly GalleryEntryDraft[];
    /** The author's own sensitive mark. Omitted counts as false. */
    sensitive?: boolean;
    sensitiveReason?: string;
    /**
     * The author's backing of their own post — the genesis Publish's
     * `pDirected`, exactly as the seal's Your backing row shows it (the
     * wizard pre-fills +0.1; Adjust moves it). Required on the wire: the
     * server never fills it in. `pInterest` is census-fixed, so no field.
     */
    pDirected: number;
  },
): Promise<Outcome<PreparedContent>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: PreparePostDocument,
        variables: {
          input: {
            title: fields.title,
            description: fields.description,
            content: fields.content,
            license: fields.license,
            pDirected: fields.pDirected,
            attachments: attachmentInputs(fields.attachments),
            ...sensitiveInput(fields.sensitive, fields.sensitiveReason),
            // The composer's tags are explicit structured input, never
            // parsed from the body (api-spec.md `preparePost`); each
            // carries the pair its sliders hold (F6).
            tags:
              fields.tags?.map((tag) => ({
                name: tag.name,
                pDirected: tag.relevance,
                pInterest: tag.confidence,
              })) ?? null,
            references: referenceInputs(fields.references),
          },
        },
      }),
    (data) => data.preparePost.userErrors,
    (data) => liftPrepared(data.preparePost),
  );
}

export async function preparePostEdit(
  client: ApolloClient,
  fields: {
    id: string;
    title: string | null;
    description: string | null;
    content: string;
    /**
     * REQUIRED, and deliberately not optional: an edit is COMPLETE STATE, so
     * omitting the mark unmarks a post the author had marked. Making the caller
     * state it is what stops that happening by forgetting.
     */
    sensitive: boolean;
    sensitiveReason?: string;
    /**
     * The gallery the edit LEAVES STANDING — complete, not a delta, and
     * required for the same reason the mark is. An omitted gallery is an empty
     * gallery on the wire, so an edit that forgot to re-state it would replace
     * an image post's body with the words in the form and destroy the media.
     */
    attachments: readonly GalleryEntryDraft[];
    /**
     * The edit's own pick — the attachment its Publish carries, the value it
     * ADDS to the post's backing (round 15, PICK-IS-THE-EDGE; post.md §4).
     * Required here although the wire defaults it to the inert 0: the
     * required-stance wire says a stance is always stated, never filled in.
     * `pInterest` is census-fixed at 1 for Publish, so it is no field.
     */
    pDirected: number;
  },
): Promise<Outcome<PreparedContent>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: PreparePostEditDocument,
        variables: {
          input: {
            id: fields.id,
            title: fields.title,
            description: fields.description,
            content: fields.content,
            attachments: attachmentInputs(fields.attachments),
            ...sensitiveInput(fields.sensitive, fields.sensitiveReason),
            pDirected: fields.pDirected,
          },
        },
      }),
    (data) => data.preparePostEdit.userErrors,
    (data) => liftPrepared(data.preparePostEdit),
  );
}

/**
 * The author's BACKING of their own post: the RAW sum of their Publish
 * records toward it — the genesis and every edit — the bundle the edit pad's
 * `Current backing`, `Backing after` and `Walk it all back` read (EditPad.md).
 * Raw, not clipped: Backing after is `clip(raw sum + pick)`.
 */
export type PostBacking = { readonly rawSum: number };

/**
 * The author's backing of their own post, off `Post.viewerBacking` — never
 * `viewerStance`, which folds the face's Opinion bundle (PadStanding.md).
 *
 * Null when the server answers none: the post does not resolve, or the viewer
 * is not its creator. The readouts then stand unread rather than guess.
 *
 * Always asked of the server: an edit just signed moves the backing, and the
 * next edit opened must fold it in (pending records count), so a cached
 * answer from an earlier opening would park the walk-back against a sum that
 * no longer stands.
 */
export async function fetchPostBacking(
  client: ApolloClient,
  postId: string,
): Promise<Outcome<PostBacking | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: PostBackingDocument,
      variables: { id: postId },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  const backing = fetched.value.post?.viewerBacking;
  return success(backing == null ? null : { rawSum: backing.rawPDirected });
}

export async function prepareComment(
  client: ApolloClient,
  fields: {
    target: string;
    content: string;
    license: LicenseChoice;
    tags?: readonly TagDraft[];
    references?: readonly ReferenceDraft[];
    /** The pictures, in the author's order, each with its description. */
    attachments?: readonly GalleryEntryDraft[];
    /**
     * Where the author stands on what they answer — the genesis Review's own
     * pair, exactly as the seal shows it (pre-filled +0.1 each; ReplySeal /
     * ReplyPad's Adjust moves it). Required on the wire: the server never
     * fills it in.
     */
    stance: StancePair;
    /**
     * The author's own sensitive mark, as ReplySeal's third term row sets it.
     * Stated rather than omitted for the reason an edit states it: the mark is
     * complete state on the wire, and a comment that carries one has to say so
     * on the record that mints it.
     */
    sensitive?: boolean;
    sensitiveReason?: string;
  },
): Promise<Outcome<PreparedContent>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: PrepareCommentDocument,
        variables: {
          input: {
            target: fields.target,
            content: fields.content,
            license: fields.license,
            // A comment is words PLUS optional pictures — the words-or-media
            // XOR is the post's rule alone (D16), so both travel together.
            attachments: attachmentInputs(fields.attachments),
            ...sensitiveInput(fields.sensitive, fields.sensitiveReason),
            // Tagging is part of the compose gesture on a comment as on
            // a post (api-spec.md `PrepareCommentInput.tags`, "same rules
            // as on a Post") — one batch on the minting record.
            tags:
              fields.tags?.map((tag) => ({
                name: tag.name,
                pDirected: tag.relevance,
                pInterest: tag.confidence,
              })) ?? null,
            // Referencing is part of the same gesture, under its own
            // ten-per-batch cap (D7).
            references: referenceInputs(fields.references),
            pDirected: fields.stance.pDirected,
            pInterest: fields.stance.pInterest,
          },
        },
      }),
    (data) => data.prepareComment.userErrors,
    (data) => liftPrepared(data.prepareComment),
  );
}

export async function prepareCommentEdit(
  client: ApolloClient,
  // `sensitive` is required for the same reason it is on a post edit: an edit
  // is complete state, so an omitted mark unveils a comment its author veiled.
  fields: {
    id: string;
    content: string;
    sensitive: boolean;
    sensitiveReason?: string;
    /**
     * The gallery the edit LEAVES STANDING — complete, not a delta, exactly
     * like the body and the mark. An empty gallery is sent as an empty
     * gallery, which is what removing the last picture has to mean.
     */
    attachments?: readonly GalleryEntryDraft[];
  },
): Promise<Outcome<PreparedContent>> {
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: PrepareCommentEditDocument,
        variables: {
          input: {
            id: fields.id,
            content: fields.content,
            attachments: attachmentInputs(fields.attachments),
            ...sensitiveInput(fields.sensitive, fields.sensitiveReason),
          },
        },
      }),
    (data) => data.prepareCommentEdit.userErrors,
    (data) => liftPrepared(data.prepareCommentEdit),
  );
}
