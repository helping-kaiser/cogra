import { readFileSync } from "node:fs";
import { forgetHeldEdits } from "@/lib/compose/edit-restore-hold";
import { forgetHeldReply, holdReplyForRestore } from "@/lib/compose/reply-hold";
import { join } from "node:path";
import { NOT_A_RETRY_LIMIT_LINE } from "@/lib/ui2/task-page";

import { gql, InMemoryCache } from "@apollo/client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { FeedDocument, type FeedQuery } from "@/__generated__/graphql";
import { COMMENT_BODY_MAX_CHARS, emptyReply } from "@/lib/compose/reply-wizard";
import { SENSITIVE_REASON_MAX_CHARS } from "@/lib/compose/wizard";
import { createTokenStore } from "@/lib/session/token-store";
import { forgetReveals } from "@/lib/ui2/media/reveal";
import { PULL_THRESHOLD } from "@/lib/ui/pull-to-refresh";
import { ScrollHostProvider } from "@/lib/ui/scroll-host";
import { tripByTheAsk } from "@/test/ask-trip";
import { hiddenHandlers, hiddenLog } from "@/test/hidden";
import { historyUnknown } from "@/test/history-beneath";
import { backupAnswers, forgetTheLostLock, KEY_GONE_LAW, loseTheLock, NO_BACKUP_LAW } from "@/test/key-gone";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { fakeIdentityStore } from "@/test/identity";
import { fakeWriteSigner } from "@/test/registration";
import { useState, type ReactNode } from "react";
import { intersectEach, isObserved, whenObserved } from "@/test/media-env";
import { resetSeenQueueForTests, seenQueue } from "@/lib/history/seen-queue";
import { seenRecord } from "@/lib/history/seen-record";
import { stanceBundle, stanceHandlers } from "@/test/stance";
import { keepPick } from "@/lib/stance/kept-picks";
import PostPage from "./page";
import { PostView } from "./post-view";
import { byNode } from "@/test/data-node";
import { borrowedViewHandler } from "@/test/borrowed-view";
import { commentsOrigin } from "@/lib/ui/back-origin";
import { noteThreadClosed } from "@/app/comments/thread-closed";
import { forgetThread, holdThread, NO_DOOR, recallThread } from "@/app/comments/thread-memory";
import { bookmarkHandlers, bookmarkLog } from "@/test/saved";
import { citingRecord, citingRecords } from "@/test/inbound";
import { CarriedSnackbar } from "@/lib/ui/carried-snackbar";
import { expectColoursOnlyMentions, expectKeepsNameUnits, LONG_HANDLE } from "@/test/names";
import { expectWrapsLongWords } from "@/test/written";

// The menu rows that go somewhere navigate rather than link, because a sheet
// row is a button — so the router is what a citing or editing row is measured
// against.
const routerPush = vi.fn();
const routerReplace = vi.fn();
// The address the router renders the page for. The browser stands at it already on
// a Back or a Forward, and on a door only once the page has rendered.
let route = "/posts/p1";
beforeEach(() => {
  route = "/posts/p1";
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({
    push: routerPush,
    replace: routerReplace,
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => route.split("?")[0],
  useSearchParams: () => new URLSearchParams(route.split("?")[1]),
}));

// The post and every comment read their own standing, so the read is a
// default rather than something each test remembers: an unhandled one
// degrades the control silently instead of failing the test.
//
// Opening a comment's editor reads that comment's OWN sensitive mark for the
// same reason — it is not on the thread read — so it gets the same treatment:
// unmarked by default, and a test that cares says so with its own handler.
const server = startMswServer(
  ...stanceHandlers(),
  gqlLink.query("CommentSelfMark", ({ variables }) =>
    HttpResponse.json({
      data: {
        comment: {
          __typename: "Comment",
          id: variables.id,
          sensitiveSelfMark: false,
          sensitiveReason: null,
        },
      },
    }),
  ),
);

function moderated(value: string | null) {
  return { __typename: "ModeratedText", value, status: "NORMAL" };
}

function landing(pending = false) {
  return { __typename: "Landing", state: pending ? "PENDING" : "LANDED" };
}

function topicClaim(name: string, relevance = 0.4, confidence = 0.9) {
  return {
    __typename: "TopicClaim",
    hashtag: {
      __typename: "Hashtag",
      id: `ht-${name}`,
      name: { __typename: "ModeratedText", value: name, status: "NORMAL" },
    },
    relevance,
    confidence,
    pending: false,
  };
}

type TopicFixture = ReturnType<typeof topicClaim>;

type FixtureComment = {
  id: string;
  body: string;
  authorId?: string;
  edited?: boolean;
  pending?: boolean;
  /** What `CommentConnection.totalCount` reports for this comment's branch. */
  replyCount?: number;
  topics?: TopicFixture[];
  references?: ReferenceFixture[];
  attachments?: unknown[];
  attachmentsStatus?: string;
  /** The node's mark (`Comment.removal`); absent, it stands. */
  removal?: { at: string; by: string };
};

/**
 * A `ReferenceClaim` as the wire serves it: the L1 identifier beside the
 * TYPED target, whose own `id` is the L2 one the prepare verbs take.
 */
function referenceClaim(
  target: Record<string, unknown>,
  relevance = 0.1,
  support = 0.1,
  pending = false,
  withdrawalCost = 1,
) {
  return {
    __typename: "ReferenceClaim",
    targetId: `l1-${target.id as string}`,
    relevance,
    support,
    withdrawalCost,
    pending,
    target,
  };
}

function userTarget(id: string, handle: string) {
  return {
    __typename: "User",
    id,
    handle,
    displayName: { __typename: "ModeratedText", value: handle },
  };
}

function postTarget(id: string, title: string) {
  return {
    __typename: "Post",
    id,
    title: { __typename: "ModeratedText", value: title },
    content: { __typename: "ModeratedText", value: "quoted body" },
    author: { __typename: "User", handle: "carol" },
  };
}

type ReferenceFixture = ReturnType<typeof referenceClaim>;

/**
 * A COMMENT CARRIES ITS CITATIONS AS A COUNT; the rows are the edit's own read
 * (`CommentReferences`), answered from the fixture the count was taken from.
 */
const commentCitations = new Map<string, ReferenceFixture[]>();

function commentReferencesRead() {
  return gqlLink.query("CommentReferences", ({ variables }) =>
    HttpResponse.json({
      data: {
        comment: {
          __typename: "Comment",
          id: variables.id,
          references: commentCitations.get(String(variables.id)) ?? [],
        },
      },
    }),
  );
}

function commentNode(comment: FixtureComment): Record<string, unknown> {
  commentCitations.set(comment.id, comment.references ?? []);
  return {
    __typename: "Comment",
    id: comment.id,
    content: moderated(comment.body),
    attachments: comment.attachments ?? [],
    attachmentsStatus: comment.attachmentsStatus ?? "NORMAL",
    sensitiveSelfMark: false,
    sensitiveReason: null,
    author: {
      __typename: "User",
      id: comment.authorId ?? "u2",
      handle: "bob",
      displayName: { __typename: "ModeratedText", value: "Bob" },
      avatar: null,
    },
    createdAt: "2026-08-12T10:05:00Z",
    updatedAt: comment.edited ? "2026-08-12T11:00:00Z" : "2026-08-12T10:05:00Z",
    landing: landing(comment.pending),
    moderationStatus: "NORMAL",
    removal: comment.removal ? { __typename: "Removal", ...comment.removal } : null,
    genesisRecordId: `rec-${comment.id}`,
    license: { __typename: "License", attribution: 0, provenance: 0 },
    topics: comment.topics ?? [],
    referenceCount: (comment.references ?? []).length,
    // Q49: a comment carries its branch as a COUNT, never as a page — on the
    // thread read and on the expand read alike. `withReplies` is gone with the
    // prefetch; every node answers the same way.
    replies: {
      __typename: "CommentConnection",
      totalCount: comment.replyCount ?? 0,
    },
  };
}

function detail(
  authorId: string,
  comments: FixtureComment[],
  page: { hasNextPage: boolean; endCursor: string | null } = {
    hasNextPage: false,
    endCursor: null,
  },
  postPending = false,
  postTopics: TopicFixture[] = [],
  postReferences: ReferenceFixture[] = [],
  body: {
    description?: string | null;
    content?: string | null;
    attachments?: unknown[];
    attachmentsStatus?: string;
    moderationStatus?: string;
    removal?: { at: string; by: string };
  } = {},
) {
  return {
    post: {
      __typename: "Post",
      id: "p1",
      title: moderated("The title"),
      description: moderated(body.description ?? null),
      content: moderated(body.content === undefined ? "The body" : body.content),
      attachments: body.attachments ?? [],
      attachmentsStatus: body.attachmentsStatus ?? "NORMAL",
      author: {
        __typename: "User",
        id: authorId,
        handle: "alice",
        displayName: { __typename: "ModeratedText", value: "Alice" },
        avatar: null,
      },
      createdAt: "2026-08-12T10:00:00Z",
      updatedAt: "2026-08-12T10:00:00Z",
      landing: landing(postPending),
      moderationStatus: body.moderationStatus ?? "NORMAL",
      removal: body.removal ? { __typename: "Removal", ...body.removal } : null,
      genesisRecordId: "rec-p1",
      license: { __typename: "License", attribution: 0, provenance: 0 },
      topics: postTopics,
      references: postReferences,
      referenceCount: postReferences.length,
      // Not kept: the menu's first row reads Save.
      viewerBookmarkedAt: null,
      // The detail read selects the author's own mark beside the card's
      // fields; an answer without it is one the cache cannot store whole.
      sensitiveSelfMark: false,
      sensitiveReason: null,
      comments: {
        __typename: "CommentConnection",
        // The card's affordance counts the WHOLE thread, not this page.
        totalCount: comments.length,
        edges: comments.map((comment) => ({
          __typename: "CommentEdge",
          node: commentNode(comment),
        })),
        pageInfo: {
          __typename: "PageInfo",
          hasNextPage: page.hasNextPage,
          endCursor: page.endCursor,
        },
      },
    },
  };
}

/** Whatever shape a test's own fixture builder hands back. */
type PostPayload = { post?: Record<string, unknown> | null };

/** The thread's own read, projected off a post fixture so the two agree. */
function commentsOf(data: PostPayload) {
  const post = data.post;
  if (post === null || post === undefined) return { post: null };
  return { post: { __typename: "Post", id: post.id, comments: post.comments } };
}

/** Both reads from one payload, for a test that builds its own fixture. */
function threadFrom(build: () => PostPayload) {
  return [
    gqlLink.query("PostDetail", () => HttpResponse.json({ data: build() })),
    gqlLink.query("PostComments", () => HttpResponse.json({ data: commentsOf(build()) })),
    commentReferencesRead(),
  ];
}

/**
 * THE TWO READS ONE POST FIXTURE ANSWERS.
 *
 * The thread arrives on its own operation, because the sheet is raised from
 * feed cards with no post read behind them at all — so a fixture has to answer
 * `PostComments` as well as `PostDetail` to reach the screen. Projecting both
 * from one payload is what keeps them agreeing.
 */
function thread(...args: Parameters<typeof detail>) {
  const data = detail(...args);
  return [
    gqlLink.query("PostDetail", () => HttpResponse.json({ data })),
    gqlLink.query("PostComments", () => HttpResponse.json({ data: commentsOf(data) })),
    commentReferencesRead(),
  ];
}

/**
 * THE THREAD IS A SHEET (`_shared.jsx:1247-1257`), so a test that reads it
 * opens it the way a reader does — through the affordance row's count.
 */
async function openComments() {
  fireEvent.click(await screen.findByTestId(byNode("postDetail.card.actionRow.comments")));
  const sheet = await screen.findByTestId("postDetail.threadSheet");
  // THE THREAD READS WHEN IT IS RAISED — it is the sheet's own read now, not
  // a slice of the post's — so opening it means waiting for that read, the
  // way a reader waits for the list to land.
  await waitFor(() =>
    expect(screen.queryByTestId("comments-loading")).not.toBeInTheDocument(),
  );
  return sheet;
}

/**
 * THE DETAIL'S ONE MENU SHEET (seam 094 item 64): the post's ⋮ and every
 * comment's raise `postDetail.menuSheet`, so the one standing open is the
 * one a test reads.
 */
function openMenuSheet(): HTMLElement {
  const open = screen
    .getAllByTestId("postDetail.menuSheet")
    .find((sheet) => (sheet as HTMLDialogElement).open);
  if (open === undefined) throw new Error("no postDetail.menuSheet stands open");
  return open;
}

/**
 * CommentMenuOwn.md:11-13 — the own comment's ⋮ holds Edit, the one door to
 * its edit; no comment card carries an Edit button (jakob on #423, seam 304).
 */
async function editFromMenu(id: string): Promise<void> {
  fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", id)));
  fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.edit"));
}

/** Sign the edit, once the author's own mark is read and the commit answers. */
async function signCommentEdit(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId("commentEdit.sign")).toBeEnabled());
  fireEvent.click(screen.getByTestId("commentEdit.sign"));
}

/**
 * THE COMMENT EDIT ADDS A TAG THROUGH THE PICKER (CommentEdit's `+ Add a tag`):
 * the door, the name typed, its row, Done — and the edit is back with the pick
 * staged.
 */
async function addTagThroughPicker(name: string) {
  fireEvent.click(screen.getByTestId("commentEdit.tags.add"));
  fireEvent.change(await screen.findByRole("searchbox", { name: "Name a tag" }), { target: { value: name } });
  fireEvent.click(await screen.findByTestId(byNode("tagPicker.tag", name)));
  fireEvent.click(screen.getByTestId("tagPicker.done"));
  await screen.findByTestId("commentEdit.header");
}

function storeFor(accountId: string) {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId });
  return store;
}

// The held thread is module memory (`thread-memory.ts`): a door followed out of
// one test's thread — a chip, a Cite — must not raise that thread in the next.
afterEach(() => forgetThread());

describe("PostView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    routerPush.mockClear();
    // THE REVEAL IS A SESSION, A SUITE IS MANY SESSIONS (`reveal.ts`): every
    // fixture in this file answers to the same post id, so a reveal one test
    // clicks would otherwise stand for every later test that renders the
    // same node id and sensitive signature.
    forgetReveals();
  });

  // The narrow-share fold's own idiom (`post-card.test.tsx`): a test that
  // stubs the viewport or the share capability cleans up after itself, so
  // neither bleeds into the next test in this file.
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(window, "innerWidth", { value: 1024, configurable: true, writable: true });
  });

  it("renders the post with its thread", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.getByTestId(byNode("postDetail.card.body"))).toHaveTextContent("The body");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
    expect(screen.queryByTestId("post-no-comments")).not.toBeInTheDocument();
  });

  // Seam 631: on the post's own page its title and body are content, and so is
  // every comment's body in the thread; the author chips (doors) stay chrome.
  it("offers the post's title and body and a comment's body as selectable content", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect((await screen.findByTestId(byNode("postDetail.card.title"))).className).toContain("cg-selectable");
    expect(screen.getByTestId(byNode("postDetail.card.body")).className).toContain("cg-selectable");
    await openComments();
    const comment = await within(screen.getByTestId("post-comment-c1")).findByText("First!");
    expect(comment.className).toContain("cg-selectable");
    const chip = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.authorChip", "c1"));
    expect(chip.className).not.toContain("cg-selectable");
    expect(chip.querySelector(".cg-selectable")).toBeNull();
  });

  // jakob's hand test 2026-11-19: a comment's word longer than the card's line
  // ran off the thread sheet; it continues on the next line.
  it("breaks an over-long word in a thread comment onto the next line", async () => {
    const long = "W".repeat(120);
    server.use(...thread("u1", [{ id: "c1", body: long }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expectWrapsLongWords(await within(await screen.findByTestId("post-comment-c1")).findByText(long));
  });

  // CommentCard.jsx `withMentions` (jakob 2026-12-21, long-text audit, Q1).
  it("keeps a mention and a tag in a thread comment one unit each", async () => {
    server.use(...thread("u1", [{ id: "c1", body: `Ask @${LONG_HANDLE}, it is under #saltmaps too` }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expectKeepsNameUnits(await within(await screen.findByTestId("post-comment-c1")).findByText(/^Ask/), [
      `@${LONG_HANDLE}`,
      "#saltmaps",
    ]);
  });

  // design/readme.md §13: "Mentions render in `primary`".
  it("draws a mention in a thread comment in primary, and a tag as plain words", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "Ask @ada, it is under #saltmaps too" }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    const words = await within(await screen.findByTestId("post-comment-c1")).findByText(/^Ask/);
    expectColoursOnlyMentions(words, ["@ada"]);
  });

  // ROUND 27 REGISTERS `stance.pending` on the detail and the thread: a pick
  // kept pending wears its waiting line under the face, by the shared control.
  it("wears postDetail.card.actionRow.stance.pending and the thread's under a kept pick", async () => {
    await keepPick("u2", { kind: "post", id: "p1" }, { pDirected: 0.4, pInterest: 0.2 });
    await keepPick("u2", { kind: "comment", id: "c1" }, { pDirected: 0.3, pInterest: 0.1 });
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("u2"), writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card.actionRow.stance.pending"))).toHaveTextContent(
      /^Waiting for your (review|key)$/,
    );
    await openComments();
    expect(
      await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.pending", "c1")),
    ).toHaveTextContent(/^Waiting for your (review|key)$/);
    // In each card's row-line slot under its action row (PostDetail.md:67-69,
    // ReplyEntry.md:55-57), never inside the row.
    const postMarker = screen.getByTestId(byNode("postDetail.card.actionRow.stance.pending"));
    expect(screen.getByTestId(byNode("postDetail.card"))).toContainElement(postMarker);
    expect(screen.getByTestId(byNode("postDetail.card.actionRow"))).not.toContainElement(postMarker);
    const commentMarker = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.pending", "c1"));
    expect(screen.getByTestId("comment-c1-row-slot")).toContainElement(commentMarker);
    expect(
      screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow", "c1")),
    ).not.toContainElement(commentMarker);
  });

  it("carries a stance control on the post and on every comment", async () => {
    server.use(
      ...threadFrom(() => detail("u1", [{ id: "c1", body: "First!", replyCount: 1 }])),
      gqlLink.query("CommentReplies", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              replies: {
                __typename: "CommentConnection",
                edges: [
                  { __typename: "CommentEdge", node: commentNode({ id: "c1a", body: "Nested" }) },
                ],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    // Opinion toward any passive node — a post, a comment, a reply
    // (design.md §6; roadmap slice 2.2).
    expect(await screen.findByTestId(byNode("postDetail.card.actionRow.stance.anchor"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1"))).toBeInTheDocument();
    // The reply arrives unfolded, and wears the control like anything else.
    fireEvent.click(screen.getByTestId("replies-more-c1"));
    expect(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1a"))).toBeInTheDocument();
  });

  it("wears the viewer's own standing on the post and on a comment", async () => {
    // §8.3: at rest the target shows the standing — on every surface
    // that carries a control, not only on the one it was built for.
    server.use(
      ...threadFrom(() => detail("u1", [{ id: "c1", body: "First!" }])),
      ...stanceHandlers({
        p1: { pDirected: 0.9, pInterest: 0.25, recordCount: 3 },
        c1: { pDirected: -0.55, pInterest: 0.25, recordCount: 1 },
      }),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    await waitFor(() => expect(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor"))).toHaveAccessibleName(/Love this/));
    expect(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor.exact"))).toHaveTextContent("+0.90 / +0.25");
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1"))).toHaveAccessibleName(/Don't like this/),
    );
    expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor.exact", "c1"))).toHaveTextContent(
      "−0.55 / +0.25",
    );
  });

  // The quiet marker in design.md §9's register: the content reads in
  // full either way, and only its place in the order is unsettled.
  it("marks a pending post and a pending comment, leaving landed ones unmarked", async () => {
    server.use(
      ...threadFrom(() => detail(
            "u1",
            [
              { id: "c1", body: "Just signed", pending: true },
              { id: "c2", body: "Long landed" },
            ],
            { hasNextPage: false, endCursor: null },
            true,
          )),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expect(await screen.findByTestId("post-pending")).toHaveTextContent("Still settling");
    expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.pending", "c1"))).toHaveTextContent("Still settling");
    expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.pending", "c2"))).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.body"))).toHaveTextContent("The body");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("Just signed");
  });

  // CommentCard.jsx:352 draws the tags line inside the comment's own part, and
  // :459-460 the Edited and Still settling markers after it, directly over the
  // action row; the ReplySettled board draws the just-signed reply's marker
  // there. The opinion's own settling slot (#880) stays between them and the row.
  it("stands a thread comment's Edited and Still settling under its tags line, directly over the action row", async () => {
    server.use(
      ...threadFrom(() =>
        detail("u1", [
          { id: "c1", body: "Just signed", pending: true, edited: true, topics: [topicClaim("rust")] },
        ]),
      ),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    const pending = await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.pending", "c1"));
    expect(pending).toHaveTextContent(/^Still settling$/);
    const edited = screen.getByTestId("comment-edited-c1");
    const tags = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine", "c1"));
    const settlingSlot = screen.getByTestId("comment-c1-settling-slot");
    const row = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow", "c1"));
    // In the card's own order: tags line, Edited, Still settling, the opinion's slot, the row.
    const order = [tags, edited, pending, settlingSlot, row];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Directly over the row: nothing stands between the marker and the row but the slot.
    expect(pending.nextElementSibling).toBe(settlingSlot);
    expect(settlingSlot.nextElementSibling).toBe(row);
    expect(edited.nextElementSibling).toBe(pending);
  });

  it("leaves a landed post unmarked", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card.title"))).toBeInTheDocument();
    expect(screen.queryByTestId("post-pending")).not.toBeInTheDocument();
  });

  // Enforcement inside CoGra reduces to honest display
  // (platform-guidelines.md §5), so the qualifiers ride both the post
  // and every comment.
  // THE TERMS ARE NEVER A STATE OF THE CARD (`ReaderPostMenu.jsx:27-29`): the
  // license is a rare read, so it arrives from the menu in a sheet over the
  // surface the reader asked from, rather than sitting on the post.
  it("keeps the license off the surface, and raises it from the menu's row", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    expect(screen.queryByTestId("post-license-terms")).not.toBeInTheDocument();
    expect(screen.queryByTestId("comment-license-terms-c1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.license"));
    expect(screen.getByTestId("postDetail.licenseSheet.terms")).toHaveTextContent("Public domain");
    expect(screen.getByTestId("postDetail.licenseSheet.terms.publicDomain")).toHaveTextContent(
      "Public domain",
    );
    // Raised from the post's own menu, over the page — never stacked
    // (design/readme.md:2364).
    expect(screen.getByTestId("postDetail.licenseSheet").className).not.toContain(
      "bg-surface-container-highest",
    );
    expect(screen.getByTestId("postDetail.licenseSheet.dragHandle")).toBeInTheDocument();
    // The legacy ids are retired: the registered paths are the only names.
    expect(screen.queryByTestId("post-menu-license-sheet")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-menu-license-sheet-terms")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("post-menu-license-sheet-terms-public-domain"),
    ).not.toBeInTheDocument();
  });

  // The terms' two rows are the registered keyed `axis`
  // (design/readme.md round 10: `credit`, `public-record-of-use`).
  it("names the post's license rows by their registered axis keys", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.license"));
    const credit = screen.getByTestId(byNode("postDetail.licenseSheet.terms.axis", "credit"));
    expect(
      within(credit).getByTestId(byNode("postDetail.licenseSheet.terms.axis.label", "credit")),
    ).toHaveTextContent("Credit");
    expect(
      within(credit).getByTestId(byNode("postDetail.licenseSheet.terms.axis.value", "credit")),
    ).toHaveTextContent("Not required");
    const record = screen.getByTestId(
      byNode("postDetail.licenseSheet.terms.axis", "public-record-of-use"),
    );
    expect(
      within(record).getByTestId(
        byNode("postDetail.licenseSheet.terms.axis.label", "public-record-of-use"),
      ),
    ).toHaveTextContent("Public record of use");
    expect(
      within(record).getByTestId(
        byNode("postDetail.licenseSheet.terms.axis.value", "public-record-of-use"),
      ),
    ).toHaveTextContent("Not logged");
  });

  it("raises a comment's own terms from the comment's menu", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    // The comment's own menu is a sheet over the comments thread's sheet,
    // and takes the next tonal rung (`CommentMenu.jsx`, design/readme.md:2364).
    expect(openMenuSheet().className).toContain(
      "bg-surface-container-highest",
    );
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.license"));
    expect(screen.getByTestId("postDetail.licenseSheet.terms")).toHaveTextContent("Public domain");
    expect(screen.getByTestId("postDetail.licenseSheet.terms.publicDomain")).toHaveTextContent(
      "Public domain",
    );
    // Raised from a comment's menu, over the comments thread — stacked
    // (`CommentLicense.jsx`, design/readme.md:2364).
    expect(screen.getByTestId("postDetail.licenseSheet").className).toContain(
      "bg-surface-container-highest",
    );
    expect(screen.getByTestId("postDetail.licenseSheet.dragHandle")).toBeInTheDocument();
    // The legacy ids are retired: the registered paths are the only names.
    expect(screen.queryByTestId("license-sheet")).not.toBeInTheDocument();
    expect(screen.queryByTestId("license-sheet-terms")).not.toBeInTheDocument();
    expect(screen.queryByTestId("license-sheet-terms-public-domain")).not.toBeInTheDocument();
  });

  // The comment's stacked terms ride the same registered `postDetail.licenseSheet`
  // home, their two rows the keyed `axis` (`CommentLicense`, design/readme.md round 10).
  it("names a comment's license rows by their registered axis keys", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.license"));
    const credit = screen.getByTestId(byNode("postDetail.licenseSheet.terms.axis", "credit"));
    expect(
      within(credit).getByTestId(byNode("postDetail.licenseSheet.terms.axis.label", "credit")),
    ).toHaveTextContent("Credit");
    expect(
      within(credit).getByTestId(byNode("postDetail.licenseSheet.terms.axis.value", "credit")),
    ).toHaveTextContent("Not required");
    const record = screen.getByTestId(
      byNode("postDetail.licenseSheet.terms.axis", "public-record-of-use"),
    );
    expect(
      within(record).getByTestId(
        byNode("postDetail.licenseSheet.terms.axis.label", "public-record-of-use"),
      ),
    ).toHaveTextContent("Public record of use");
    expect(
      within(record).getByTestId(
        byNode("postDetail.licenseSheet.terms.axis.value", "public-record-of-use"),
      ),
    ).toHaveTextContent("Not logged");
  });

  // The rows are `OWN_POST_MENU` (`_shared.jsx:421-428`): Save · Cite in a
  // new post · Edit · Mark as sensitive · Remove · License terms. Cite
  // takes the reader menu's own position, second, so the thumb finds one
  // row in one place on every menu that has it.
  it("gives the creator the own-post menu, cite in second position", async () => {
    server.use(
      ...thread("acct-1", []),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent("Save");
    expect(screen.getByTestId("postDetail.menuSheet.cite")).toHaveTextContent("Cite in a new post");
    expect(screen.getByTestId("postDetail.menuSheet.edit")).toHaveTextContent("Edit");
    expect(screen.getByTestId("postDetail.menuSheet.markSensitive")).toHaveTextContent(
      "Mark as sensitive",
    );
    expect(screen.getByTestId("postDetail.menuSheet.remove")).toHaveTextContent("Remove");
    expect(screen.getByTestId("postDetail.menuSheet.license")).toHaveTextContent("License terms");
    // A reader's rows are not on an author's menu — nor is Report: a reader
    // has nothing to report themselves for (ruling 75).
    expect(screen.queryByTestId("postDetail.menuSheet.hide")).not.toBeInTheDocument();
    expect(screen.queryByTestId("postDetail.menuSheet.report")).not.toBeInTheDocument();
    const order = Array.from(
      screen.getByTestId("post-menu-sheet-body").querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "postDetail.menuSheet.save",
      "postDetail.menuSheet.cite",
      "postDetail.menuSheet.edit",
      "postDetail.menuSheet.markSensitive",
      "postDetail.menuSheet.remove",
      "postDetail.menuSheet.citedBy",
      "postDetail.menuSheet.opinions",
      "postDetail.menuSheet.license",
    ]);
  });

  // The rows are `READER_POST_MENU` (`_shared.jsx:605`): Save · Cite in a new
  // post · Hide @handle · License terms · Report at the sheet tail.
  it("gives a non-creator the reader menu, naming the author in its hide row", async () => {
    server.use(
      ...thread("someone-else", []),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    expect(await screen.findByTestId("post-no-comments")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent("Save");
    expect(screen.getByTestId("postDetail.menuSheet.cite")).toHaveTextContent("Cite in a new post");
    // `Hide @ada`, never "Hide this author" (`ActorChip.jsx:67`).
    expect(screen.getByTestId("postDetail.menuSheet.hide")).toHaveTextContent(/^Hide @/);
    expect(screen.getByTestId("postDetail.menuSheet.license")).toHaveTextContent("License terms");
    expect(screen.getByTestId("postDetail.menuSheet.report")).toHaveTextContent("Report");
    expect(screen.queryByTestId("postDetail.menuSheet.edit")).not.toBeInTheDocument();
    expect(screen.queryByTestId("postDetail.menuSheet.remove")).not.toBeInTheDocument();
    const order = Array.from(
      screen.getByTestId("post-menu-sheet-body").querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "postDetail.menuSheet.save",
      "postDetail.menuSheet.cite",
      "postDetail.menuSheet.hide",
      "postDetail.menuSheet.citedBy",
      "postDetail.menuSheet.opinions",
      "postDetail.menuSheet.license",
      "postDetail.menuSheet.report",
    ]);
  });

  // ReaderPostMenu.md:31, CitedBy.md:3 — on the detail the menu's Cited by
  // raises the sheet the count line raises, over the post.
  it("the_detail_menus_cited_by_raises_the_count_lines_own_sheet_over_the_post", async () => {
    server.use(
      ...thread("someone-else", []),
      citingRecords([citingRecord("bob", { kind: "post", id: "p9", title: "A reply post" }, 0.5, 0.5)]),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.citedBy"));
    const sheets = screen.getAllByTestId("postDetail.citedBySheet");
    expect(sheets).toHaveLength(1);
    expect((sheets[0] as HTMLDialogElement).open).toBe(true);
    expect(await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"))).toHaveTextContent(
      "A reply post",
    );
  });

  // ReaderPostMenu.md:33, PostOpinions.md:3; RemoveMenu.md:25 on the own menu.
  it("the_detail_menus_opinions_raises_the_posts_opinions_sheet_over_the_post", async () => {
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.opinions"));
    const sheets = screen.getAllByTestId("postDetail.opinionsSheet");
    expect(sheets).toHaveLength(1);
    expect((sheets[0] as HTMLDialogElement).open).toBe(true);
    expect(sheets[0]).toHaveTextContent("Opinions on this post");
    // ReaderPostMenu.md:37 — the count lines keep their own rule: none at zero.
    expect(await screen.findByTestId("postDetail.opinionsSheet.empty")).toHaveTextContent("No opinions yet");
  });

  // REPORT, CONFIRMED BEFORE IT GOES (ReportConfirm.md:3-11): the menu closes,
  // `postDetail.reportSheet` rises in its place with nothing sent, and only its
  // commit sends — the page's own snackbar then says `Reported.`.
  it("report_confirm_sends_the_mail_and_snackbars_reported", async () => {
    const targets: string[] = [];
    server.use(
      ...thread("someone-else", []),
      gqlLink.mutation("SendReport", ({ variables }) => {
        targets.push(variables.target as string);
        return HttpResponse.json({
          data: {
            sendReport: {
              __typename: "SendReportPayload",
              reportedAt: "2026-10-13T12:00:00Z",
              userErrors: [],
            },
          },
        });
      }),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.report"));
    const sheet = screen.getByTestId("postDetail.reportSheet") as HTMLDialogElement;
    expect(sheet.open).toBe(true);
    expect(screen.getByTestId("postDetail.reportSheet.title")).toHaveTextContent(
      "Report this post?",
    );
    expect(screen.queryByTestId("postDetail.reportSheet.body")).toBeNull();
    expect(targets).toEqual([]);

    fireEvent.click(screen.getByTestId("postDetail.reportSheet.report"));
    expect(await screen.findByTestId("postDetail.snackbar.message")).toHaveTextContent(
      "Reported.",
    );
    expect(targets).toEqual(["p1"]);
    await waitFor(() => expect(sheet.open).toBe(false));
  });

  // ReportConfirm.md:15: the day's reports spent keeps the sheet up with the
  // too-many line in it, Report keeping its word, never the snackbar.
  it("a_rate_limited_report_says_the_not_a_retry_line_in_the_sheet_and_keeps_report", async () => {
    server.use(
      ...thread("someone-else", []),
      gqlLink.mutation("SendReport", () =>
        HttpResponse.json({
          data: null,
          errors: [{ message: "rate limited; retry later", extensions: { code: "RATE_LIMITED" } }],
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.report"));
    fireEvent.click(screen.getByTestId("postDetail.reportSheet.report"));
    const sheet = screen.getByTestId("postDetail.reportSheet") as HTMLDialogElement;
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      NOT_A_RETRY_LIMIT_LINE,
    );
    expect(screen.getByTestId("postDetail.reportSheet.report")).toHaveTextContent(/^Report$/);
    expect(sheet.open).toBe(true);
    expect(screen.queryByTestId("postDetail.snackbar.message")).toBeNull();
  });

  // THE NARROW PHONE'S MENU HOLDS THE SHARE IT TOOK (design/readme.md, jakob
  // 2026-09-17, sharpened 2026-09-22 — PR #794): the detail's page-header
  // menu is the reader's menu too (`_shared.jsx:341-346` — the card's own
  // dot yields to it), so it leads with Share the same way the card's does,
  // strictly below the breakpoint.
  it("leads the detail's reader menu with Share strictly below the narrow breakpoint", async () => {
    vi.stubGlobal("navigator", { share: vi.fn() });
    Object.defineProperty(window, "innerWidth", { value: 359, configurable: true, writable: true });
    server.use(
      ...thread("someone-else", []),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("post-menu-share")).toHaveTextContent("Share");
    const order = Array.from(
      screen.getByTestId("post-menu-sheet-body").querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order[0]).toBe("post-menu-share");
  });

  // AT 360 THE WIDE LAYOUT STANDS — the inequality is strict (jakob
  // 2026-09-22): the detail's menu keeps the same rows the wide board draws.
  it("keeps the detail's reader menu free of Share at the breakpoint itself", async () => {
    vi.stubGlobal("navigator", { share: vi.fn() });
    Object.defineProperty(window, "innerWidth", { value: 360, configurable: true, writable: true });
    server.use(
      ...thread("someone-else", []),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    expect(screen.queryByTestId("post-menu-share")).not.toBeInTheDocument();
  });

  // The comment's rows (CommentMenu.md:7; round 51): someone else's comment
  // carries Hide with its author's handle in the post menu's slot (jakob
  // 2026-11-17, seam 355 349-1, replacing his 2026-09-12 ruling).
  // INBOUND BEFORE OPINIONS (`_shared.jsx:397-413`): `Cited by` sits between
  // the acts and the license, because it is a fact about the artifact where the
  // row under it is a fact about people.
  it("gives someone else's comment Save · Cite · Hide @bob · Cited by · Opinions · License", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.save")).toHaveTextContent("Save");
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.cite")).toHaveTextContent("Cite in a new post");
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.citedBy")).toHaveTextContent("Cited by");
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.opinions")).toHaveTextContent("Opinions on this");
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.license")).toHaveTextContent("License terms");
    expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide")).toHaveTextContent(
      "Hide @bob",
    );
  });

  // CommentMenu.md:11, :51 — Hide from the thread: the menu closes, the
  // person's comments leave at once, and the snackbar reads
  // `@bob is hidden.` with Undo, which brings them back; no confirm.
  it("hide_from_the_thread_takes_the_persons_comments_out_and_undo_brings_them_back", async () => {
    const log = hiddenLog();
    server.use(
      ...thread("u1", [
        { id: "c1", body: "Theirs" },
        { id: "c2", body: "Theirs too" },
      ]),
      ...hiddenHandlers(log),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("@bob is hidden.");
    expect(screen.getByTestId("postDetail.snackbar.action")).toHaveTextContent("Undo");
    await waitFor(() => expect(log.hides).toEqual([{ actor: "u2", at: null }]));
    expect(screen.queryByTestId("post-comment-c1")).toBeNull();
    expect(screen.queryByTestId("post-comment-c2")).toBeNull();
    // Undo takes the hide back.
    fireEvent.click(screen.getByTestId("postDetail.snackbar.action"));
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("Theirs");
    expect(screen.getByTestId("post-comment-c2")).toHaveTextContent("Theirs too");
    await waitFor(() => expect(log.unhides).toEqual(["u2"]));
  });

  // CommentMenu.md:15 — a hide that does not go through reverts and the
  // comment's own row says so with Retry.
  it("a_failed_hide_from_the_thread_reverts_and_the_comments_row_says_so_with_retry", async () => {
    const log = hiddenLog();
    server.use(...thread("u1", [{ id: "c1", body: "Theirs" }]), ...hiddenHandlers(log, { failHide: true }));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide"));
    const line = await screen.findByTestId("comment-c1-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(within(line).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(log.hides).toHaveLength(1);
    fireEvent.click(within(line).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(log.hides).toHaveLength(2));
  });

  // CommentMenu.md:17, :19 — while the author is hidden the row reads Unhide
  // with their handle; the tap unhides, the thread stands, Undo offered. The
  // comment stands because the thread was opened at it (ReplyEntry.md:67).
  it("a_hidden_authors_comment_reads_unhide_and_the_tap_unhides_with_undo", async () => {
    const log = hiddenLog();
    server.use(
      ...thread("u1", [{ id: "c1", body: "Theirs" }]),
      ...hiddenHandlers(log, { entries: [{ id: "u2", handle: "bob", displayName: "Bob", hiddenAt: "2026-10-01T00:00:00Z" }] }),
      gqlLink.query("CommentParent", ({ variables }) =>
        HttpResponse.json({
          data: { comment: { __typename: "Comment", id: variables.id, target: { __typename: "Post", id: "p1" } } },
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" landOn="c1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await waitFor(() => expect(log.reads).toBeGreaterThan(0));
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    const hide = () => within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide");
    await waitFor(() => expect(hide()).toHaveTextContent("Unhide @bob"));
    fireEvent.click(hide());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("@bob is unhidden.");
    await waitFor(() => expect(log.unhides).toEqual(["u2"]));
    expect(screen.getByTestId("post-comment-c1")).toBeInTheDocument();
  });

  // CommentMenu.md:47 — a guest's Hide raises the join gate and sends nothing.
  it("a_guests_hide_on_a_comment_raises_the_join_gate_and_sends_nothing", async () => {
    const log = hiddenLog();
    server.use(...thread("u1", [{ id: "c1", body: "Theirs" }]), ...hiddenHandlers(log));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide"));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect(log.hides).toEqual([]);
  });

  // A comment has no count line of its own, so its ⋮ row stands whatever the
  // count is — and is therefore the only door a reader can walk through and
  // find nothing behind it (`CommentCitedByEmpty.jsx`).
  it("opens the cited-by sheet from a comment's menu, stacked over the thread", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.citedBy"));
    expect(await screen.findByTestId("cited-by-sheet-empty")).toHaveTextContent(
      /^Nothing cites this yet$/,
    );
    expect(screen.getByTestId("cited-by-sheet").className).toContain(
      "bg-surface-container-highest",
    );
  });

  // CommentOpinionsEmpty.md: the comment's `Opinions on this` row raises the
  // opinions sheet stacked over the thread, titled for a comment, and with
  // nobody holding one it reads the calm empty line.
  it("opens the comment's opinions sheet from its menu, stacked over the thread", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.opinions"));
    expect(await screen.findByTestId("opinions-sheet-empty")).toHaveTextContent(
      /^No opinions yet$/,
    );
    expect(screen.getByRole("dialog", { name: "Opinions on this comment" })).toBeInTheDocument();
    expect(screen.getByTestId("opinions-sheet").className).toContain("bg-surface-container-highest");
    expect(screen.getByTestId("postDetail.threadSheet")).toBeInTheDocument();
  });

  // AT ZERO THERE IS NO ROW, and above it the line opens what it counts.
  it("draws the post's cited-by line only above zero", async () => {
    server.use(
      ...thread("u1", []),
      citingRecords(
        ["sol", "ada", "kel", "mira"].map((author, at) =>
          citingRecord(author, { kind: "post", id: `p-cite-${at}`, title: `Citing ${at}` }, 0.4, 0.2),
        ),
      ),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card.citedBy"))).toHaveTextContent("Cited by 4");
    // The count rides inside the name: the line's own words are it.
    expect(screen.getByRole("button", { name: "Cited by 4" })).toBeInTheDocument();
  });

  // ReaderPostMenu.md:15 — hiding from the detail keeps the reader on the post;
  // the person leaves the feed, never this page.
  it("hide_from_the_detail_keeps_the_reader_on_the_post", async () => {
    const log = hiddenLog();
    server.use(...thread("someone-else", []), ...hiddenHandlers(log));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.hide"));
    expect(await screen.findByText(/is hidden\.$/)).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.body"))).toBeInTheDocument();
    await waitFor(() => expect(log.hides).toEqual([{ actor: "someone-else", at: null }]));
  });

  // ReaderPostMenu.md:19 — the hide row reads Unhide with the author's handle
  // while the author is hidden, the post reached by a link; :21 — the tap
  // unhides, the reader stays, the snackbar offers Undo, and no confirm asks.
  it("a_hidden_authors_post_reads_unhide_and_the_tap_unhides_keeping_the_reader_on_it", async () => {
    const log = hiddenLog();
    server.use(
      ...thread("someone-else", []),
      ...hiddenHandlers(log, {
        entries: [{ id: "someone-else", handle: "x", displayName: "X", hiddenAt: "2026-10-01T00:00:00Z" }],
      }),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await waitFor(() => expect(log.reads).toBeGreaterThan(0));
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    await waitFor(() => expect(screen.getByTestId("postDetail.menuSheet.hide")).toHaveTextContent(/^Unhide @/));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.hide"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByText(/is unhidden\.$/)).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.body"))).toBeInTheDocument();
    await waitFor(() => expect(log.unhides).toEqual(["someone-else"]));
  });

  /** The detail's post, kept by the reader at `keptAt` (or not kept). */
  function keptThread(keptAt: string | null) {
    return threadFrom(() => {
      const data = detail("someone-else", []);
      return { post: { ...data.post, viewerBookmarkedAt: keptAt } };
    });
  }

  // THE SAVE ACTION (ReaderPostMenu.md:5-13): the row reads Save while the post
  // is not kept; the tap closes the sheet, keeps it and says `Saved.`.
  it("save_row_keeps_the_post_and_snackbars_saved", async () => {
    const log = bookmarkLog();
    server.use(...keptThread(null), ...bookmarkHandlers(log));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent(/^Save$/);
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.save"));
    expect(await screen.findByTestId("postDetail.snackbar.message")).toHaveTextContent("Saved.");
    expect(screen.queryByTestId("postDetail.snackbar.action")).not.toBeInTheDocument();
    await waitFor(() => expect(log.sets).toEqual([{ node: "p1", at: null }]));
    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent("Unsave");
  });

  // UNSAVE ON A MENU (design digest item 48): the sheet closes and the
  // snackbar reads `Removed from Saved.` with `Undo`, which keeps the post
  // again at its own first time.
  it("unsave_from_a_menu_closes_and_offers_undo", async () => {
    const log = bookmarkLog();
    server.use(...keptThread("2026-10-01T08:00:00Z"), ...bookmarkHandlers(log));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent("Unsave");
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.save"));
    expect(await screen.findByTestId("postDetail.snackbar.message")).toHaveTextContent(
      "Removed from Saved.",
    );
    await waitFor(() => expect(log.removes).toEqual(["p1"]));
    fireEvent.click(screen.getByTestId("postDetail.snackbar.action"));
    await waitFor(() =>
      expect(log.sets).toEqual([{ node: "p1", at: "2026-10-01T08:00:00Z" }]),
    );
  });

  // A COMFORT THAT FAILS (ReaderPostMenu.md:13; RowSigning.md): the save
  // reverts, the snackbar that announced it clears, and the target's row says
  // `That didn't go through.` with Retry — never the snackbar.
  it("a_failed_save_reverts_and_the_row_says_retry", async () => {
    const log = bookmarkLog();
    server.use(...keptThread(null), ...bookmarkHandlers(log, { failSet: true }));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.save"));
    const line = await screen.findByTestId("post-row-line");
    expect(line).toHaveTextContent("That didn't go through.");
    expect(line).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("postDetail.snackbar.message")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    expect(screen.getByTestId("postDetail.menuSheet.save")).toHaveTextContent(/^Save$/);
    // Retry asks the same save again, and signs nothing.
    fireEvent.click(screen.getByTestId("post-row-line-retry"));
    await waitFor(() => expect(log.sets).toHaveLength(2));
  });

  // GuestGate.md:5 — a guest's Save asks them to join and sends nothing.
  it("a_guest_meets_the_ask_on_save", async () => {
    const log = bookmarkLog();
    server.use(...keptThread(null), ...bookmarkHandlers(log));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.save"));
    expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
    expect(log.sets).toEqual([]);
  });

  // THE COMMENT MENUS GAIN THE SNACKBAR (design digest item 54): a comment's
  // Save keeps it and says `Saved.` on the thread.
  it("a_comments_save_keeps_it_and_snackbars_saved", async () => {
    const log = bookmarkLog();
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]), ...bookmarkHandlers(log));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.save"));
    expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("Saved.");
    await waitFor(() => expect(log.sets).toEqual([{ node: "c1", at: null }]));
  });

  // CommentMenu.md:11 — the thread sheet's own snackbar IS the registered
  // `postDetail.snackbar`: its words are `.message`, its Undo is `.action`.
  it("the_thread_sheets_hide_snackbar_wears_the_registered_node_with_its_action", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "Theirs" }]), ...hiddenHandlers(hiddenLog()));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.hide"));
    expect(await screen.findByTestId("postDetail.snackbar.message")).toHaveTextContent("@bob is hidden.");
    expect(screen.getByTestId("postDetail.snackbar.action")).toHaveTextContent("Undo");
    expect(screen.getByTestId("postDetail.snackbar")).toContainElement(screen.getByTestId("postDetail.snackbar.message"));
  });

  // CommentMenu.md:29 — Unsave closes the menu and `postDetail.snackbar` reads
  // `Removed from Saved.` with Undo on `postDetail.snackbar.action`.
  it("a_comments_unsave_snackbars_removed_from_saved_with_undo_on_the_node", async () => {
    const log = bookmarkLog();
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]), ...bookmarkHandlers(log));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    const saveRow = () => within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.save");
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(saveRow());
    await waitFor(() => expect(log.sets).toHaveLength(1));
    fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    await waitFor(() => expect(saveRow()).toHaveTextContent("Unsave"));
    fireEvent.click(saveRow());
    await waitFor(() =>
      expect(screen.getByTestId("postDetail.snackbar.message")).toHaveTextContent("Removed from Saved."),
    );
    expect(screen.getByTestId("postDetail.snackbar.action")).toHaveTextContent("Undo");
  });

  // LANDING ON A COMMENT (jakob 2026-10-01; Saved.md "tap a comment's row"):
  // the thread opens over the post, the reply's branch unfolds, and the reply
  // takes focus.
  it("a_saved_reply_opens_its_thread_landed_on_it", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "Top", replyCount: 1 }]),
      gqlLink.query("CommentParent", ({ variables }) =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: variables.id,
              target:
                variables.id === "r1"
                  ? { __typename: "Comment", id: "c1" }
                  : { __typename: "Post", id: "p1" },
            },
          },
        }),
      ),
      gqlLink.query("CommentReplies", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              replies: {
                __typename: "CommentConnection",
                edges: [{ __typename: "CommentEdge", node: commentNode({ id: "r1", body: "nested" }) }],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" landOn="r1" from="saved" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    const reply = await screen.findByTestId("post-comment-r1");
    await waitFor(() => expect(document.activeElement).toBe(reply));
    expect((screen.getByTestId("postDetail.threadSheet") as HTMLDialogElement).open).toBe(true);
  });

  // A SAVED ROW'S DESTINATION NAMES ITS ORIGIN (the origin-naming table).
  it("opened_from_saved_the_back_arrow_reads_back_to_saved", async () => {
    server.use(...thread("someone-else", []));
    renderWithProviders(<PostView postId="p1" from="saved" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    const back = await screen.findByTestId(byNode("postDetail.header.back"));
    expect(back).toHaveAttribute("aria-label", "Back to Saved");
    expect(back).toHaveAttribute("href", "/saved");
  });

  // CONTENT REMOVAL, on the detail and in its thread — compiled 1:1 from
  // RemoveMenu.md:19, Removed.md:3-17, CommentMenuOwn.md:3/:7/:13 and
  // CommentRemoved.md:3-21. The removal itself runs against MSW: the
  // mutation, the node's re-read, and the reads that follow.
  describe("content removal", () => {
    // The removal's own moment, a moment ago — the mark's `when` reads `now`.
    const removedAt = () => new Date(Date.now() - 20_000).toISOString();
    let removals: string[] = [];

    /** The server's side of a taken removal: the verb, and the node's mark after it. */
    function removalHandlers(kind: "post" | "comment", by = "AUTHOR") {
      const at = removedAt();
      return [
        gqlLink.mutation("RemoveContent", ({ variables }) => {
          removals.push(variables.record as string);
          return HttpResponse.json({
            data: {
              removeContent: {
                __typename: "RemoveContentPayload",
                records: [
                  { __typename: "Record", id: variables.record, payloadState: "REDUCED", redactedAt: at },
                ],
                userErrors: [],
              },
            },
          });
        }),
        gqlLink.query(kind === "post" ? "PostRemoval" : "CommentRemoval", ({ variables }) =>
          HttpResponse.json({
            data: {
              [kind]: {
                __typename: kind === "post" ? "Post" : "Comment",
                id: variables.id,
                removal: { __typename: "Removal", at, by },
              },
            },
          }),
        ),
      ];
    }

    beforeEach(() => {
      removals = [];
    });

    /** The own post's menu, up to its Remove. */
    async function raiseRemove() {
      fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
      // The sheet is named as the board names it (`RemoveMenu.jsx`: "Post actions").
      expect(screen.getByTestId(byNode("postDetail.menuSheet"))).toHaveAccessibleName("Post actions");
      fireEvent.click(screen.getByTestId("postDetail.menuSheet.remove"));
      return screen.getByTestId("postDetail.dialog") as HTMLDialogElement;
    }

    // RemoveMenu.md:19 WHEN tap Remove -> the think-twice dialog opens — and
    // the sheet it was tapped in closes (RemoveMenu, graph:1487).
    it("opens the think-twice dialog from the own menu's Remove, the sheet closing", async () => {
      server.use(...thread("acct-1", []));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const dialog = await raiseRemove();
      expect(dialog.open).toBe(true);
      expect(dialog).toHaveAccessibleName("Remove this post?");
      expect(dialog).toHaveTextContent("This is immediate and permanent.");
      await waitFor(() =>
        expect((screen.getByTestId("post-menu-sheet") as HTMLDialogElement).open).toBe(false),
      );
    });

    // RemoveConfirm.md:11 WHEN the removal is taken -> the post stands as its
    // mark; Removed.md:3/:7/:11/:13 — the mark in the words' place, its two
    // lines and its moment, back alone in the header, and the skeleton kept.
    it("stands the detail as Removed once the removal is taken", async () => {
      let removed = false;
      server.use(
        ...threadFrom(() =>
          removed
            ? detail("acct-1", [{ id: "c1", body: "First!" }], undefined, false, [], [], {
                content: null,
                removal: { at: removedAt(), by: "AUTHOR" },
              })
            : detail("acct-1", [{ id: "c1", body: "First!" }]),
        ),
        ...removalHandlers("post"),
        citingRecords(
          ["sol", "ada", "kel"].map((author, at) =>
            citingRecord(author, { kind: "post", id: `p-cite-${at}`, title: `Citing ${at}` }, 0.4, 0.2),
          ),
        ),
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      expect(await screen.findByTestId(byNode("postDetail.card.citedBy"))).toBeInTheDocument();
      const dialog = await raiseRemove();
      removed = true;
      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));

      const mark = await screen.findByTestId(byNode("postDetail.card.removalMark"));
      await waitFor(() => expect(dialog.isConnected && dialog.open).toBe(false));
      // The whole-chain removal, named by the genesis record.
      expect(removals).toEqual(["rec-p1"]);
      expect(screen.getByTestId(byNode("postDetail.card.removalMark.line"))).toHaveTextContent(
        "Removed by its author",
      );
      // The line and its date, no detail sentence (seam 314).
      expect(screen.queryByTestId(byNode("postDetail.card.removalMark.detail"))).toBeNull();
      expect(screen.getByTestId(byNode("postDetail.card.removalMark.when"))).toHaveTextContent("now");
      // Removed.md:9 — never the platform's words.
      expect(mark).not.toHaveTextContent("Removed under the platform's rules");
      // Removed.md:11 — the header carries the way back and the menu.
      expect(screen.getByTestId(byNode("postDetail.header.back"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.header.menu"))).toBeInTheDocument();
      // The words are gone, and the cited-by line with them (`PostCard.jsx`).
      expect(screen.queryByTestId(byNode("postDetail.card.title"))).not.toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.card.body"))).not.toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.card.citedBy"))).not.toBeInTheDocument();
      // Removed.md:13 — its author chip, its opinion, its comment count (share
      // is capability-gated and untouched by the removal; jsdom has no share door).
      expect(screen.getByTestId(byNode("postDetail.card.authorChip"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toBeInTheDocument();
    });

    // Removed.md:15 WHEN tap the comment count -> the thread opens with every
    // response in it.
    it("opens the whole thread from a removed post's comment count", async () => {
      server.use(
        ...thread(
          "acct-1",
          [
            { id: "c1", body: "First!" },
            { id: "c2", body: "Second" },
          ],
          undefined,
          false,
          [],
          [],
          { content: null, removal: { at: removedAt(), by: "AUTHOR" } },
        ),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await screen.findByTestId(byNode("postDetail.card.removalMark"));
      await openComments();
      expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
      expect(screen.getByTestId("post-comment-c2")).toHaveTextContent("Second");
    });

    // Removed.md:5 — swept with its author's account deletion, it reads the
    // author's own mark: AUTHOR and ACCOUNT never branch the words.
    it("reads an account sweep as Removed by its author", async () => {
      server.use(
        ...thread("u1", [], undefined, false, [], [], {
          content: null,
          removal: { at: removedAt(), by: "ACCOUNT" },
        }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      expect(await screen.findByTestId(byNode("postDetail.card.removalMark.line"))).toHaveTextContent(
        "Removed by its author",
      );
    });

    // LadderStates.md:33, :35, :37 (jakob 2026-12-23, record 140):
    // CoGra's own second line and the date, on the post and in its thread;
    // never a cause, never the passed proposal's sentence.
    it("reads CoGra's sweep as removed by CoGra under the platform's rules, on the post and a comment", async () => {
      const removal = { at: removedAt(), by: "PLATFORM" };
      server.use(
        ...thread("u1", [{ id: "c1", body: "gone", removal }], undefined, false, [], [], { content: null, removal }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      const mark = await screen.findByTestId(byNode("postDetail.card.removalMark"));
      expect(mark.textContent).toBe("Removed under the platform's rulesCoGra removed it.now");
      await openComments();
      expect(
        screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1")).textContent,
      ).toBe("Removed under the platform's rulesCoGra removed it.now");
    });

    // The mark is read off `removal`, never `moderationStatus` (the packet's
    // item 11): a removed post whose fields still read NORMAL wears it.
    it("reads the mark off the node's removal, whatever its fields still say", async () => {
      server.use(
        ...thread("u1", [], undefined, false, [], [], { removal: { at: removedAt(), by: "AUTHOR" } }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.card.body"))).not.toBeInTheDocument();
    });

    // RM-G8's build word: Removed is the detail in its removed state, so the
    // back arrow names the origin it arrived with (the origin table).
    it("keeps the origin's back label on a removed post", async () => {
      server.use(
        ...thread("u1", [], undefined, false, [], [], {
          content: null,
          removal: { at: removedAt(), by: "AUTHOR" },
        }),
      );
      renderWithProviders(<PostView postId="p1" from="saved" />, { writeSigner: fakeWriteSigner() });
      await screen.findByTestId(byNode("postDetail.card.removalMark"));
      expect(screen.getByTestId(byNode("postDetail.header.back"))).toHaveAttribute(
        "aria-label",
        "Back to Saved",
      );
    });

    // THE REMOVED DETAIL'S HEADER MENU — Removed.md:11/:13 (own) and
    // RemovedOther.md:5/:7 (another's). The boards' Cited by and Opinions on
    // this rows are not built on any web post menu yet (bite
    // W-POSTMENU-CITEDBY-OPINIONS), so the rows read the menu less them.
    describe("the removed detail's header menu", () => {
      const removedPost = (authorId: string) =>
        thread(authorId, [], undefined, false, [], [], {
          content: null,
          removal: { at: removedAt(), by: "AUTHOR" },
        });
      const rowsOfSheet = () =>
        Array.from(
          screen.getByTestId("post-menu-sheet-body").querySelectorAll("[data-testid]"),
          (row) => [row.getAttribute("data-testid"), row.textContent],
        );

      // Removed.md:11 — Save, Cite in a new post, License terms: the own post's
      // menu less Edit, Mark as sensitive and Remove; :13 the sheet rises over
      // the detail AND NEVER Edit, Mark as sensitive or Remove stands.
      it("the_authors_removed_post_menu_reads_save_cite_cited_by_opinions_license_never_edit_sensitive_remove", async () => {
        server.use(...removedPost("acct-1"));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await screen.findByTestId(byNode("postDetail.card.removalMark"));
        fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
        const sheet = screen.getByTestId(byNode("postDetail.menuSheet")) as HTMLDialogElement;
        expect(sheet.open).toBe(true);
        expect(sheet).toHaveAccessibleName("Post actions");
        expect(rowsOfSheet()).toEqual([
          ["postDetail.menuSheet.save", "Save"],
          ["postDetail.menuSheet.cite", "Cite in a new post"],
          ["postDetail.menuSheet.citedBy", "Cited by"],
          ["postDetail.menuSheet.opinions", "Opinions on this"],
          ["postDetail.menuSheet.license", "License terms"],
        ]);
        expect(screen.queryByTestId("postDetail.menuSheet.edit")).toBeNull();
        expect(screen.queryByTestId("postDetail.menuSheet.markSensitive")).toBeNull();
        expect(screen.queryByTestId("postDetail.menuSheet.remove")).toBeNull();
        // The post stands as its mark beneath the sheet.
        expect(screen.getByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
      });

      // RemovedOther.md:5, :7 — another's removed post: Save, Cite in a new
      // post, Hide with the author's handle, License terms, Report at the tail.
      it("anothers_removed_post_menu_reads_the_readers_menu_whole", async () => {
        server.use(...removedPost("someone-else"));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await screen.findByTestId(byNode("postDetail.card.removalMark"));
        fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
        expect((screen.getByTestId(byNode("postDetail.menuSheet")) as HTMLDialogElement).open).toBe(true);
        const rows = rowsOfSheet();
        expect(rows.map(([id]) => id)).toEqual([
          "postDetail.menuSheet.save",
          "postDetail.menuSheet.cite",
          "postDetail.menuSheet.hide",
          "postDetail.menuSheet.citedBy",
          "postDetail.menuSheet.opinions",
          "postDetail.menuSheet.license",
          "postDetail.menuSheet.report",
        ]);
        expect(rows[2][1]).toMatch(/^Hide @/);
        expect(rows[6][1]).toBe("Report");
      });

      // RemovedOther.md:7 — the reader's menu, a guest's included: its Save
      // asks to join (GuestGate.md:5), its License terms opens (:7).
      it("a_guests_removed_post_menu_asks_to_join_on_save_and_opens_the_license", async () => {
        server.use(...removedPost("someone-else"));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await screen.findByTestId(byNode("postDetail.card.removalMark"));
        fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
        expect(rowsOfSheet().map(([id]) => id)).toContain("postDetail.menuSheet.report");
        fireEvent.click(screen.getByTestId("postDetail.menuSheet.save"));
        expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
      });

      it("a_guests_removed_post_license_row_opens_the_terms", async () => {
        server.use(...removedPost("someone-else"));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await screen.findByTestId(byNode("postDetail.card.removalMark"));
        fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
        fireEvent.click(screen.getByTestId("postDetail.menuSheet.license"));
        expect(await screen.findByTestId("postDetail.licenseSheet")).toBeInTheDocument();
        expect(screen.queryByTestId("join-prompt")).toBeNull();
      });
    });

    // RemoveConfirm.md:13 over the detail: nothing removed, the post whole.
    it("leaves the post whole when the removal does not go through", async () => {
      server.use(...thread("acct-1", []), gqlLink.mutation("RemoveContent", () => HttpResponse.error()));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const dialog = await raiseRemove();
      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));
      const line = await screen.findByTestId("postDetail.dialog.line");
      expect(line).toHaveTextContent("That didn't send. Try again.");
      // The line is the surface's own slot, between the body and the pair —
      // never a paragraph of the body (DialogSurface's `line`, seam 248).
      expect(screen.getByTestId("postDetail.dialog.body")).not.toContainElement(line);
      expect(line.parentElement).toBe(dialog);
      expect(screen.getByTestId("postDetail.dialog.remove")).toHaveTextContent("Retry");
      expect(dialog.open).toBe(true);
      expect(screen.getByTestId(byNode("postDetail.card.body"))).toHaveTextContent("The body");
      expect(screen.queryByTestId(byNode("postDetail.card.removalMark"))).not.toBeInTheDocument();
    });

    /** A removal that answers only when the test lets it. */
    function gatedRemoval(kind: "post" | "comment") {
      const gate: { calls: number; release: (answer: "lost" | "taken") => void } = {
        calls: 0,
        release: () => {},
      };
      // The node's own re-read after a taken removal, as `removalHandlers`.
      const reread = removalHandlers(kind)[1]!;
      return {
        gate,
        handlers: [
          gqlLink.mutation("RemoveContent", async ({ variables }) => {
            gate.calls += 1;
            const answer = await new Promise<"lost" | "taken">((resolve) => {
              gate.release = resolve;
            });
            if (answer === "lost") return HttpResponse.error();
            removals.push(variables.record as string);
            return HttpResponse.json({
              data: { removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] } },
            });
          }),
          reread,
        ],
      };
    }

    // RemoveConfirm.md:21-29 — the closed road on the detail: Close from the
    // press, the dialog left while the removal is out, `Removing…` under the
    // post's words, then `That didn't go through.` with Retry, which asks the
    // same removal again and lands the mark.
    it("leaves the removal under the post's words when the dialog is closed on it", async () => {
      const { gate, handlers } = gatedRemoval("post");
      let removed = false;
      server.use(
        // The detail's re-read after the removal is taken answers it removed.
        ...threadFrom(() =>
          removed
            ? detail("acct-1", [], undefined, false, [], [], {
                content: null,
                removal: { at: removedAt(), by: "AUTHOR" },
              })
            : detail("acct-1", []),
        ),
        ...handlers,
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await raiseRemove();
      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));
      await waitFor(() => expect(gate.calls).toBe(1));
      // :21 Close in Keep it's place, filled and live.
      expect(screen.getByTestId("postDetail.dialog.keep")).toHaveTextContent("Close");
      fireEvent.click(screen.getByTestId("postDetail.dialog.keep"));
      await waitFor(() => expect(screen.queryByTestId("postDetail.dialog")).not.toBeInTheDocument());
      // :23 under its words, the pending marker's quiet register.
      const line = () => screen.queryByTestId("post-removal-line");
      expect(line()).toHaveTextContent("Removing…");
      // :37 in the card's row-line slot, inside postDetail.card under its
      // action row, never inside the row.
      const row = screen.getByTestId(byNode("postDetail.card.actionRow"));
      expect(screen.getByTestId(byNode("postDetail.card"))).toContainElement(line());
      expect(row).not.toContainElement(line());
      expect(row.compareDocumentPosition(line()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // :27 not through: the post stands as it was, the line and Retry.
      gate.release("lost");
      await waitFor(() => expect(line()).toHaveTextContent("That didn't go through."));
      expect(screen.getByTestId(byNode("postDetail.card.body"))).toHaveTextContent("The body");
      expect(screen.queryByTestId("postDetail.dialog")).not.toBeInTheDocument();
      // :29 Retry asks the same removal again; taken, the line goes (:25).
      fireEvent.click(screen.getByTestId("post-removal-line-retry"));
      await waitFor(() => expect(gate.calls).toBe(2));
      removed = true;
      gate.release("taken");
      expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
      await waitFor(() => expect(line()).not.toBeInTheDocument());
      expect(removals).toEqual(["rec-p1"]);
    });

    // CommentMenuOwn.md:3 — Save or Unsave, Cite in a new post, Edit, Remove,
    // Cited by, Opinions on this, License terms; :9 — no Report row. The rows
    // wear the detail's registered paths (CommentMenuOwn board).
    it("gives the reader's own comment the own menu's rows, in order", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1" }]));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      const order = Array.from(
        screen.getByTestId("comment-menu-c1-sheet-body").querySelectorAll("[data-testid]"),
        (node) => node.getAttribute("data-testid"),
      );
      expect(order).toEqual([
        "postDetail.menuSheet.save",
        "postDetail.menuSheet.cite",
        "postDetail.menuSheet.edit",
        "postDetail.menuSheet.remove",
        "postDetail.menuSheet.citedBy",
        "postDetail.menuSheet.opinions",
        "postDetail.menuSheet.license",
      ]);
      expect(openMenuSheet()).toHaveAccessibleName("Comment actions");
      expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).queryByTestId("postDetail.menuSheet.report")).not.toBeInTheDocument();
      // CommentMenu.md:9 — never Hide on the reader's own.
      expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).queryByTestId("postDetail.menuSheet.hide")).not.toBeInTheDocument();
    });

    it("gives someone else's comment no Remove", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      expect(within(screen.getByTestId("comment-menu-c1-sheet-body")).queryByTestId("postDetail.menuSheet.remove")).not.toBeInTheDocument();
    });

    // CommentMenu.md:7 — Save, Cite in a new post, Hide with the author's
    // handle, Cited by, Opinions on this, License terms, then
    // postDetail.menuSheet.report at the sheet's tail.
    it("gives someone else's comment its rows as postDetail.menuSheet paths, Report at the tail", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      const rows = within(openMenuSheet()).getAllByRole("button");
      expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual([
        "postDetail.menuSheet.save",
        "postDetail.menuSheet.cite",
        "postDetail.menuSheet.hide",
        "postDetail.menuSheet.citedBy",
        "postDetail.menuSheet.opinions",
        "postDetail.menuSheet.license",
        "postDetail.menuSheet.report",
      ]);
      expect(rows.at(-1)).toHaveTextContent("Report");
    });

    describe("a comment's Report, stacked over the thread", () => {
      const reports: string[] = [];
      const sendReport = (answer: "sent" | "refused") =>
        gqlLink.mutation("SendReport", ({ variables }) => {
          reports.push(variables.target as string);
          return HttpResponse.json({
            data: {
              sendReport: {
                __typename: "SendReportPayload",
                reportedAt: answer === "sent" ? "2026-11-12T12:00:00Z" : null,
                userErrors:
                  answer === "sent"
                    ? []
                    : [{ __typename: "UserError", code: "NOT_FOUND", message: "gone", field: ["target"] }],
              },
            },
          });
        });
      const openReport = (): HTMLDialogElement =>
        screen
          .getAllByTestId("postDetail.reportSheet")
          .find((sheet) => (sheet as HTMLDialogElement).open) as HTMLDialogElement;
      beforeEach(() => {
        reports.length = 0;
      });

      // CommentMenu.md:29 — the menu closes AND postDetail.reportSheet rises
      // stacked over the thread, its title reading Report this comment? AND
      // NEVER anything is sent yet; ReportConfirm.md:9 the thread unchanged.
      it("report_closes_the_menu_and_raises_the_stacked_confirm_sending_nothing", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]), sendReport("sent"));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        const thread_ = await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.report"));
        const confirm = openReport();
        expect(confirm).toBeDefined();
        expect(within(confirm).getByTestId("postDetail.reportSheet.title")).toHaveTextContent("Report this comment?");
        expect(confirm.className).toContain("bg-surface-container-highest");
        await waitFor(() =>
          expect(screen.queryAllByTestId("postDetail.menuSheet").some((d) => (d as HTMLDialogElement).open)).toBe(false),
        );
        expect((thread_ as HTMLDialogElement).open).toBe(true);
        expect(reports).toEqual([]);
      });

      // ReportConfirm.md:11 — the report goes out, the snackbar reads Reported.
      it("the_comments_report_goes_out_once_and_the_thread_reads_reported", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]), sendReport("sent"));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.report"));
        fireEvent.click(within(openReport()).getByTestId("postDetail.reportSheet.report"));
        expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("Reported.");
        expect(reports).toEqual(["c1"]);
      });

      // ReportConfirm.md:13 — refused: the sheet stays with its line and Retry,
      // NEVER the snackbar.
      it("a_refused_comment_report_keeps_the_confirm_up_with_its_line_and_retry", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]), sendReport("refused"));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.report"));
        const confirm = openReport();
        fireEvent.click(within(confirm).getByTestId("postDetail.reportSheet.report"));
        expect(await within(confirm).findByRole("alert")).toHaveTextContent(
          /^That didn't go through\. Try again\.$/,
        );
        expect(within(confirm).getByTestId("postDetail.reportSheet.report")).toHaveTextContent(/^Retry$/);
        expect(screen.queryByTestId("postDetail.snackbar.message")).toBeNull();
        expect(confirm.open).toBe(true);
      });

      // ReportConfirm.md:21 — signed out: the join prompt asks over the read
      // AND NEVER postDetail.reportSheet rises; GuestGate.md:5 — Cite too.
      it.each(["report", "cite"])("a_guests_%s_on_a_comment_raises_the_join_ask", async (row) => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]), sendReport("sent"));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId(`postDetail.menuSheet.${row}`));
        expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
        expect(screen.queryAllByTestId("postDetail.reportSheet").some((d) => (d as HTMLDialogElement).open)).toBe(false);
        expect(routerPush).not.toHaveBeenCalled();
        expect(reports).toEqual([]);
      });

      // ApplicantFeed.md:49's NEVER the wizard opens at a comment's Cite in
      // the thread, with ProfileMenu.md:19's answer on the thread's snackbar.
      it("an_applicants_cite_on_a_comment_says_post_once_in_and_opens_no_wizard", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2" }]));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
          reader: "APPLICANT",
        });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.cite"));
        expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent(
          "You can post once you're in.",
        );
        expect(routerPush).not.toHaveBeenCalled();
      });
    });

    // CommentMenuOwn.md:13 — tap Edit: the menu closes AND the comment's edit
    // opens over the thread; :11 — no comment's card carries an Edit button.
    it("edit_closes_the_menu_and_opens_the_comments_edit_no_card_carrying_an_edit_button", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1" }]));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.edit", "c1"))).toBeNull();
      expect(within(screen.getByTestId("post-comment-c1")).queryByRole("button", { name: "Edit" })).toBeNull();
      await editFromMenu("c1");
      expect(await screen.findByTestId("comment-edit")).toBeInTheDocument();
      expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("Mine");
      expect(screen.queryAllByTestId("postDetail.menuSheet").some((d) => (d as HTMLDialogElement).open)).toBe(false);
    });

    // CommentMenuOwn.md:13 WHEN tap Remove -> the menu closes AND the
    // think-twice dialog comes up over the thread; CommentRemoveConfirm.md:11
    // and CommentRemoved.md:3-19 — the mark in the comment's own place, the
    // card's author, time and place kept, no ⋮ and no Edit, Reply and the face
    // kept, its unfolded replies under it and readable, the thread's place held.
    it("removes the reader's own comment in place, the thread standing as it was", async () => {
      server.use(
        ...thread("u1", [
          { id: "c0", body: "Above" },
          { id: "c1", body: "Mine", authorId: "acct-1", replyCount: 1 },
        ]),
        gqlLink.query("CommentReplies", () =>
          HttpResponse.json({
            data: {
              comment: {
                __typename: "Comment",
                id: "c1",
                replies: {
                  __typename: "CommentConnection",
                  edges: [{ __typename: "CommentEdge", node: commentNode({ id: "c1a", body: "An answer" }) }],
                  pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
                },
              },
            },
          }),
        ),
        ...removalHandlers("comment"),
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const sheet = await openComments();
      fireEvent.click(screen.getByTestId("replies-more-c1"));
      expect(await screen.findByTestId("post-comment-c1a")).toHaveTextContent("An answer");
      const scroller = screen.getByTestId("comments-sheet-body");
      scroller.scrollTop = 440;

      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.remove"));
      const dialog = screen.getByTestId("postDetail.dialog") as HTMLDialogElement;
      expect(dialog).toHaveAccessibleName("Remove this comment?");
      await waitFor(() =>
        expect(screen.queryAllByTestId("postDetail.menuSheet").some((d) => (d as HTMLDialogElement).open)).toBe(false),
      );
      expect((sheet as HTMLDialogElement).open).toBe(true);

      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));
      const mark = await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"));
      await waitFor(() => expect(screen.queryByTestId("postDetail.dialog")).not.toBeInTheDocument());
      expect(removals).toEqual(["rec-c1"]);
      expect(mark).toHaveTextContent("Removed by its author");
      expect(mark).not.toHaveTextContent("The comment's place in the thread");
      expect(mark).toHaveTextContent("now");
      const card = screen.getByTestId("post-comment-c1");
      expect(card).not.toHaveTextContent("Mine");
      // :3 its author and its time; :9 its ⋮ kept; the removed card loses Edit.
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.authorChip", "c1"))).toBeInTheDocument();
      expect(screen.getByTestId("comment-c1-timestamp")).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1"))).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.edit", "c1"))).not.toBeInTheDocument();
      // :11 its opinion and its Reply.
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1"))).toBeInTheDocument();
      // One action row (CommentRemoved): the face leads, Reply at the row's end.
      const row = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow", "c1"));
      expect(row).toContainElement(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1")));
      expect(row).toContainElement(
        screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1")),
      );
      expect(row.className).toContain("justify-between");
      // :15 its replies stay under it, readable; its neighbours untouched.
      expect(screen.getByTestId("post-comment-c1a")).toHaveTextContent("An answer");
      expect(screen.getByTestId("post-comment-c0")).toHaveTextContent("Above");
      // :19 the thread holds the reader's offset, and the sheet stays up.
      expect(scroller.scrollTop).toBe(440);
      expect((sheet as HTMLDialogElement).open).toBe(true);
    });

    // A REMOVED COMMENT IN THE THREAD KEEPS ITS ⋮ — CommentRemoved.md:9,
    // CommentRemovedMenu.md (own) and CommentRemovedOther.md,
    // CommentRemovedOtherMenu.md (another's, round 57 point 4). No web comment
    // menu has `Hide @…` yet (bite W/A-COMMENT-MENU-HIDE), so another's rows
    // read the reader's menu less it.
    describe("a removed comment's menu in the thread", () => {
      const gone = () => ({ at: removedAt(), by: "AUTHOR" });
      const threadRows = (id: string) =>
        Array.from(
          screen.getByTestId(`comment-menu-${id}-sheet-body`).querySelectorAll("[data-testid]"),
          (row) => [row.getAttribute("data-testid"), row.textContent],
        );

      // CommentRemovedMenu.md:3, :5 — the reader's own removed comment: the
      // menu rises stacked over the thread, the thread unchanged beneath it,
      // and reads Save, Cite in a new post, Cited by, Opinions on this, License
      // terms — the own comment menu less Edit and Remove.
      it("the_readers_own_removed_comment_menu_reads_save_cite_citedby_opinions_license", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        const sheet = await openComments();
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"))).toHaveTextContent(
          "Removed by its author",
        );
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        expect(openMenuSheet()).toHaveAccessibleName("Comment actions");
        expect(threadRows("c1")).toEqual([
          ["postDetail.menuSheet.save", "Save"],
          ["postDetail.menuSheet.cite", "Cite in a new post"],
          ["postDetail.menuSheet.citedBy", "Cited by"],
          ["postDetail.menuSheet.opinions", "Opinions on this"],
          ["postDetail.menuSheet.license", "License terms"],
        ]);
        expect((sheet as HTMLDialogElement).open).toBe(true);
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"))).toBeInTheDocument();
      });

      // CommentRemovedMenu.md:7 — its License terms brings up the terms over
      // the thread, as any comment's do.
      it("the_own_removed_comments_license_row_opens_the_terms_over_the_thread", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        const sheet = await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.license"));
        expect(await screen.findByTestId("postDetail.licenseSheet")).toBeInTheDocument();
        expect((sheet as HTMLDialogElement).open).toBe(true);
      });

      // CommentRemovedOther.md:3, :5, :7, :9 — another's removed comment keeps
      // its author, time and place, the mark where its words were, its chip,
      // face, Reply and ⋮, and its replies unfolded under it and readable.
      it("anothers_removed_comment_stands_as_its_mark_with_its_replies_under_it", async () => {
        server.use(
          ...thread("u1", [
            { id: "c0", body: "Above" },
            { id: "c1", body: "Theirs", authorId: "u2", replyCount: 1, removal: gone() },
            { id: "c2", body: "Below" },
          ]),
          gqlLink.query("CommentReplies", () =>
            HttpResponse.json({
              data: {
                comment: {
                  __typename: "Comment",
                  id: "c1",
                  replies: {
                    __typename: "CommentConnection",
                    edges: [{ __typename: "CommentEdge", node: commentNode({ id: "c1a", body: "An answer" }) }],
                    pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
                  },
                },
              },
            }),
          ),
        );
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await openComments();
        const card = screen.getByTestId("post-comment-c1");
        expect(card).not.toHaveTextContent("Theirs");
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark.line", "c1"))).toHaveTextContent(
          "Removed by its author",
        );
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.removalMark.when", "c1"))).toHaveTextContent(
          "now",
        );
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.authorChip", "c1"))).toBeInTheDocument();
        expect(screen.getByTestId("comment-c1-timestamp")).toBeInTheDocument();
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor", "c1"))).toBeInTheDocument();
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1"))).toBeInTheDocument();
        expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1"))).toBeInTheDocument();
        // Its place in the thread's order.
        const order = Array.from(screen.getByTestId("comments-sheet-body").querySelectorAll('[data-testid^="post-comment-c"]'), (li) =>
          li.getAttribute("data-testid"),
        );
        expect(order).toEqual(["post-comment-c0", "post-comment-c1", "post-comment-c2"]);
        // :9 — its replies unfold under it and stay readable.
        fireEvent.click(screen.getByTestId("replies-more-c1"));
        const reply = await screen.findByTestId("post-comment-c1a");
        expect(reply).toHaveTextContent("An answer");
        expect(card).toContainElement(reply);
      });

      // CommentRemovedOther.md:11, CommentRemovedOtherMenu.md:3, :5 — the ⋮
      // raises the reader's comment menu whole, stacked over the thread: Save,
      // Cite in a new post, Hide @bob, Cited by, Opinions on this, License
      // terms, Report at the tail.
      // CommentRemovedOtherMenu.md:7 — Hide on another's removed comment: it
      // leaves the thread at once and the snackbar names the author.
      it("hide_on_anothers_removed_comment_takes_it_out_and_snackbars_with_undo", async () => {
        const log = hiddenLog();
        server.use(
          ...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2", removal: gone() }]),
          ...hiddenHandlers(log),
        );
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.hide"));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("@bob is hidden.");
        await waitFor(() => expect(log.hides).toEqual([{ actor: "u2", at: null }]));
        expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"))).toBeNull();
      });

      it("anothers_removed_comment_menu_reads_the_readers_comment_menu", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        const sheet = await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        expect(threadRows("c1")).toEqual([
          ["postDetail.menuSheet.save", "Save"],
          ["postDetail.menuSheet.cite", "Cite in a new post"],
          ["postDetail.menuSheet.hide", "Hide @bob"],
          ["postDetail.menuSheet.citedBy", "Cited by"],
          ["postDetail.menuSheet.opinions", "Opinions on this"],
          ["postDetail.menuSheet.license", "License terms"],
          ["postDetail.menuSheet.report", "Report"],
        ]);
        expect(screen.queryByTestId("postDetail.menuSheet.edit")).toBeNull();
        expect(screen.queryByTestId("postDetail.menuSheet.remove")).toBeNull();
        expect((sheet as HTMLDialogElement).open).toBe(true);
      });

      // CommentRemovedOtherMenu.md:11 — Report: the menu closes, the confirm
      // rises over the thread AND NEVER anything is sent yet.
      it("anothers_removed_comments_report_raises_the_confirm_and_sends_nothing", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, {
          store: storeFor("acct-1"),
          writeSigner: fakeWriteSigner(),
        });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.report"));
        const confirm = screen
          .getAllByTestId("postDetail.reportSheet")
          .find((d) => (d as HTMLDialogElement).open) as HTMLDialogElement;
        expect(confirm).toBeDefined();
        await waitFor(() =>
          expect(screen.queryAllByTestId("postDetail.menuSheet").some((d) => (d as HTMLDialogElement).open)).toBe(false),
        );
      });

      // CommentRemovedOtherMenu.md:13 — a guest's Save, Cite or Report opens
      // the guest gate AND NEVER Cited by, Opinions on this or License terms
      // raise it.
      it.each(["save", "cite", "report"])("a_guests_%s_on_a_removed_comment_raises_the_join_ask", async (row) => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId(`postDetail.menuSheet.${row}`));
        expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
      });

      it("a_guests_license_on_a_removed_comment_opens_the_terms_never_the_join_ask", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Theirs", authorId: "u2", removal: gone() }]));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
        fireEvent.click(within(openMenuSheet()).getByTestId("postDetail.menuSheet.license"));
        expect(await screen.findByTestId("postDetail.licenseSheet")).toBeInTheDocument();
        expect(screen.queryByTestId("join-prompt")).toBeNull();
      });
    });

    // CommentRemoveConfirm.md:13 / :15 — not through, or kept: the thread
    // stands as it was.
    it("leaves the comment whole when the removal does not go through, or is kept", async () => {
      server.use(
        ...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1" }]),
        gqlLink.mutation("RemoveContent", () => HttpResponse.error()),
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.remove"));
      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));
      await waitFor(() =>
        expect(screen.getByTestId("postDetail.dialog.remove")).toHaveTextContent("Retry"),
      );
      expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"))).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId("postDetail.dialog.keep"));
      await waitFor(() => expect(screen.queryByTestId("postDetail.dialog")).not.toBeInTheDocument());
      expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("Mine");
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1"))).toBeInTheDocument();
    });

    // CommentRemoveConfirm.md:21-29 — the closed road in the thread: Escape
    // leaves the dialog, the removal goes on, `Removing…` under the
    // comment's words in its own row; not through, `That didn't go through.`
    // with Retry; asked again and taken, the comment gives way to its mark.
    it("leaves the comment's removal on its row in the thread when the dialog is closed on it", async () => {
      const { gate, handlers } = gatedRemoval("comment");
      server.use(...thread("u1", [{ id: "c1", body: "Mine", authorId: "acct-1" }]), ...handlers);
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const sheet = (await openComments()) as HTMLDialogElement;
      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.remove"));
      fireEvent.click(screen.getByTestId("postDetail.dialog.remove"));
      await waitFor(() => expect(gate.calls).toBe(1));
      expect(screen.getByTestId("postDetail.dialog.keep")).toHaveTextContent("Close");
      fireEvent(screen.getByTestId("postDetail.dialog"), new Event("cancel", { cancelable: true }));
      await waitFor(() => expect(screen.queryByTestId("postDetail.dialog")).not.toBeInTheDocument());
      expect(sheet.open).toBe(true);
      const line = () => screen.queryByTestId("comment-c1-removal-line");
      // Its own row, under its words: inside the comment's card, in its
      // row-line slot under the action row (CommentRemoveConfirm.md:37).
      expect(line()).toHaveTextContent("Removing…");
      expect(screen.getByTestId("post-comment-c1")).toContainElement(line());
      expect(screen.getByTestId("comment-c1-row-slot-host")).toContainElement(line());
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow", "c1"))).not.toContainElement(line());
      gate.release("lost");
      await waitFor(() => expect(line()).toHaveTextContent("That didn't go through."));
      expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("Mine");
      fireEvent.click(screen.getByTestId("comment-c1-removal-line-retry"));
      await waitFor(() => expect(gate.calls).toBe(2));
      gate.release("taken");
      expect(
        await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1")),
      ).toHaveTextContent("Removed by its author");
      await waitFor(() => expect(line()).not.toBeInTheDocument());
      expect(removals).toEqual(["rec-c1"]);
    });
  });

  it("serves not-found for an unknown id", async () => {
    server.use(...threadFrom(() => ({ post: null })));
    renderWithProviders(<PostView postId="gone" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.notFound"))).toBeInTheDocument();
  });

  // ReplyEntry.md:23, :31; GuestGate.md:3 — the foot stands for a guest too, and
  // Add a comment or a comment's Reply raises the ask over the sheet AND NEVER
  // the composer opens AND NEVER the reader is bounced to another screen.
  it.each(["add", "reply"] as const)("a_guests_%s_raises_the_join_ask_over_the_sheet", async (door) => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    const sheet = await openComments();
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
    expect(screen.queryByTestId("comment-signin")).not.toBeInTheDocument();
    const pushedBefore = routerPush.mock.calls.length;
    fireEvent.click(
      door === "add"
        ? screen.getByTestId("postDetail.threadSheet.foot.addComment")
        : screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1")),
    );
    const ask = await screen.findByTestId("join-prompt");
    expect(ask).toHaveTextContent("Join the conversation");
    expect(ask).toHaveTextContent("Posting and profiles need an account.");
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    // The read beneath the ask stays exactly where it was.
    expect(sheet).toBeVisible();
    expect(routerPush.mock.calls.length).toBe(pushedBefore);
  });

  // GuestGate.md:35, :11.
  it("the_way_back_of_a_guests_ask_over_the_thread_brings_the_thread_as_it_stood", async () => {
    let threadReads = 0;
    const data = detail("u1", [{ id: "c1", body: "First!" }]);
    server.use(
      gqlLink.query("PostDetail", () => HttpResponse.json({ data })),
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({ data: commentsOf(data) });
      }),
    );
    const cache = new InMemoryCache();
    const first = renderWithProviders(<PostView postId="p1" landOn="gone" />, { cache });
    await openComments();
    const body = screen.getByTestId("comments-sheet-body");
    body.scrollTop = 320;
    fireEvent.scroll(body);
    tripByTheAsk("/posts/p1?comment=gone", first.unmount);
    renderWithProviders(<PostView postId="p1" landOn="gone" />, { cache });
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
    await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
    expect(threadReads).toBe(1);
    historyUnknown();
  });

  // GuestGate.md:35: the ask comes back over the screen the reader was on, and a
  // thread they had closed is not on it, though the address still names its comment.
  it("a_thread_closed_after_its_landing_stays_closed_on_the_way_back_of_a_guests_ask", async () => {
    onTestFinished(() => {
      historyUnknown();
      window.history.replaceState(null, "", "/");
    });
    window.history.replaceState(null, "", "/posts/p1?comment=c1");
    route = "/posts/p1?comment=c1";
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
      gqlLink.query("CommentParent", () =>
        HttpResponse.json({
          data: { comment: { __typename: "Comment", id: "c1", target: { __typename: "Post", id: "p1" } } },
        }),
      ),
    );
    const isUp = () => screen.queryByTestId("postDetail.threadSheet")?.hasAttribute("open") ?? false;
    const arrive = async () => {
      const view = renderWithProviders(<PostView postId="p1" landOn="c1" />);
      await screen.findByTestId(byNode("postDetail.card"));
      return view;
    };
    const first = await arrive();
    await waitFor(() => expect(isUp()).toBe(true));
    // Escape: the platform closes the dialog itself.
    act(() => screen.getByTestId<HTMLDialogElement>("postDetail.threadSheet").close());
    await waitFor(() => expect(isUp()).toBe(false));
    tripByTheAsk("/posts/p1?comment=c1", first.unmount);
    const back = await arrive();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(isUp()).toBe(false);

    // Raised again by the reader, it is up on the way back.
    await openComments();
    tripByTheAsk("/posts/p1?comment=c1", back.unmount);
    const again = await arrive();
    expect(isUp()).toBe(true);
    again.unmount();

    // The same address opened anew lands on the comment.
    window.history.pushState(null, "", "/posts/p1?comment=c1");
    await arrive();
    await waitFor(() => expect(isUp()).toBe(true));
  });

  // page.tsx: a way to this post's thread from a page of the same post is another
  // arrival. The router renders it while the entry it was pressed on is on screen.
  it("a_door_to_a_comment_raises_the_thread_the_reader_had_closed_on_the_page_it_was_pressed_on", async () => {
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    window.history.replaceState(null, "", "/posts/p1");
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    const first = renderWithProviders(<PostView postId="p1" />);
    const sheet = await openComments();
    act(() => (sheet as HTMLDialogElement).close());
    await waitFor(() => expect(sheet).not.toHaveAttribute("open"));
    first.unmount();
    route = "/posts/p1?comment=p1";
    renderWithProviders(<PostView postId="p1" landOn="p1" />);
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
  });

  // CitedBy.md:21: the thread rises landed at the citing comment, the page's own
  // address naming that same comment already. The router keeps the page and hands it
  // the row's origin.
  describe("a citing comment's row, on the page its thread was closed on", () => {
    beforeEach(() => {
      onTestFinished(() => window.history.replaceState(null, "", "/"));
      server.use(
        ...thread("u1", [{ id: "c1", body: "First!" }]),
        citingRecords([citingRecord("bob", { kind: "comment", id: "c1", body: "First!", root: "p1" }, 0.5, 0.5)]),
        gqlLink.query("CommentParent", () =>
          HttpResponse.json({
            data: { comment: { __typename: "Comment", id: "c1", target: { __typename: "Post", id: "p1" } } },
          }),
        ),
      );
    });
    const sheet = () => screen.getByTestId<HTMLDialogElement>("postDetail.threadSheet");
    /** The page; its button is the router handing it the address the row opened. */
    function Page({ from = null, aimReply = false }: { from?: string | null; aimReply?: boolean }) {
      const [followed, setFollowed] = useState(false);
      return (
        <>
          <button type="button" data-testid="followed" onClick={() => setFollowed(true)} />
          <PostView postId="p1" landOn="c1" from={followed ? "post:p1" : from} aimReply={aimReply && !followed} />
        </>
      );
    }
    const holdsTheFocus = () => screen.getByTestId("post-comment-c1").contains(document.activeElement);

    /** Taps the row as the router follows it: the entry it opens, then the page with the row's origin. */
    async function tapTheRow() {
      fireEvent.click(await screen.findByTestId(byNode("postDetail.card.citedBy")));
      const row = await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"));
      const href = (row.closest("a") ?? row).getAttribute("href")!;
      expect(href).toBe("/posts/p1?comment=c1&from=post%3Ap1");
      fireEvent.click(row.closest("a") ?? row);
      window.history.pushState(null, "", href);
      route = href;
      fireEvent.click(screen.getByTestId("followed"));
    }

    it("raises the thread again, landed at the comment", async () => {
      window.history.replaceState(null, "", "/posts/p1?comment=c1");
      route = "/posts/p1?comment=c1";
      const view = renderWithProviders(<Page />);
      await waitFor(() => expect(sheet()).toHaveAttribute("open"));
      await waitFor(() => expect(holdsTheFocus()).toBe(true));
      act(() => sheet().close());
      await waitFor(() => expect(sheet()).not.toHaveAttribute("open"));
      (document.activeElement as HTMLElement | null)?.blur();

      await tapTheRow();
      await waitFor(() => expect(sheet()).toHaveAttribute("open"));
      await waitFor(() => expect(holdsTheFocus()).toBe(true));

      // The entry the row opened is not one the thread was closed at.
      view.unmount();
      renderWithProviders(<Page from="post:p1" />);
      await waitFor(() => expect(sheet()).toHaveAttribute("open"));
    });

    it("raises it on a page come back to with its thread closed, and never the composer", async () => {
      window.history.replaceState(null, "", "/posts/p1?comment=c1&reply=1");
      noteThreadClosed("p1", true);
      route = "/posts/p1?comment=c1&reply=1";
      renderWithProviders(<Page aimReply />, { store: storeFor("u2"), writeSigner: fakeWriteSigner() });
      await screen.findByTestId(byNode("postDetail.card"));
      expect(sheet()).not.toHaveAttribute("open");

      await tapTheRow();
      await waitFor(() => expect(sheet()).toHaveAttribute("open"));
      await waitFor(() => expect(holdsTheFocus()).toBe(true));
      expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    });

    it("stays closed where the row is opened in another tab", async () => {
      window.history.replaceState(null, "", "/posts/p1?comment=c1");
      noteThreadClosed("p1", true);
      route = "/posts/p1?comment=c1";
      renderWithProviders(<Page />);
      fireEvent.click(await screen.findByTestId(byNode("postDetail.card.citedBy")));
      const row = await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"));
      fireEvent.click(row.closest("a") ?? row, { ctrlKey: true });
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(sheet()).not.toHaveAttribute("open");
    });
  });

  // ReplyEntry.md: the thread steps aside for the composer. A Back pressed while it
  // is still leaving reaches the dialog as a close, which is not the reader closing it.
  it("a_close_that_reaches_the_thread_as_it_yields_to_the_composer_is_not_the_readers", async () => {
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    window.history.replaceState(null, "", "/posts/p1?comment=p1");
    route = "/posts/p1?comment=p1";
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    const arrive = () =>
      renderWithProviders(<PostView postId="p1" landOn="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("u2"),
        writeSigner: fakeWriteSigner(),
      });
    const first = arrive();
    const sheet = await screen.findByTestId<HTMLDialogElement>("postDetail.threadSheet");
    await screen.findByTestId("post-comment-c1");
    fireEvent.click(await screen.findByTestId("postDetail.threadSheet.foot.addComment"));
    expect(sheet).toHaveAttribute("open");
    act(() => sheet.close());
    expect(await screen.findByTestId("reply-wizard")).toBeInTheDocument();
    first.unmount();
    arrive();
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
  });

  it("the_way_back_of_a_guests_ask_over_the_post_alone_raises_no_thread_and_keeps_the_place", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    const scroller = document.createElement("div");
    document.body.append(scroller);
    const mount = () =>
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <PostView postId="p1" />
        </ScrollHostProvider>,
      );
    const first = mount();
    await screen.findByTestId(byNode("postDetail.card"));
    scroller.scrollTop = 410;
    tripByTheAsk("/posts/p1", first.unmount);
    scroller.scrollTop = 0;
    mount();
    await screen.findByTestId(byNode("postDetail.card"));
    await waitFor(() => expect(scroller.scrollTop).toBe(410));
    expect(screen.queryByTestId("postDetail.threadSheet")?.hasAttribute("open") ?? false).toBe(false);
    scroller.remove();
    historyUnknown();
  });

  it("keeps the thread readable and faults at the load-more slot when a comments page fails", async () => {
    let calls = 0;
    const page = detail("u1", [{ id: "c1", body: "First!" }], {
      hasNextPage: true,
      endCursor: "cur1",
    });
    server.use(
      gqlLink.query("PostDetail", () => HttpResponse.json({ data: page })),
      // The thread pages on its OWN read, so the ask that fails is the
      // second one of those — the post underneath is never re-read for it.
      gqlLink.query("PostComments", () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({ data: commentsOf(page) }) : HttpResponse.error();
      }),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    fireEvent.click(await screen.findByTestId("post-more-comments"));
    expect(await screen.findByTestId("post-more-comments-error")).toBeInTheDocument();
    // The fault surfaces where the failed fetch was requested — at the
    // load-more slot, not the banner above the thread.
    expect(screen.queryByTestId("post-thread-transport-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-more-comments")).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
  });

  it("clears the load-more error when a retried comments page succeeds", async () => {
    let calls = 0;
    const first = detail("u1", [{ id: "c1", body: "First!" }], {
      hasNextPage: true,
      endCursor: "cur1",
    });
    const second = detail("u1", [{ id: "c2", body: "Second!" }]);
    server.use(
      gqlLink.query("PostDetail", () => HttpResponse.json({ data: first })),
      gqlLink.query("PostComments", () => {
        calls += 1;
        if (calls === 2) return HttpResponse.error();
        return HttpResponse.json({ data: commentsOf(calls === 1 ? first : second) });
      }),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    fireEvent.click(await screen.findByTestId("post-more-comments"));
    await screen.findByTestId("post-more-comments-error");
    fireEvent.click(screen.getByTestId("post-more-comments-retry"));
    expect(await screen.findByTestId("post-comment-c2")).toBeInTheDocument();
    expect(screen.queryByTestId("post-more-comments-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("post-comment-c1")).toBeInTheDocument();
  });

  it("offers a retry on the nothing-loaded transport error and heals from it", async () => {
    let calls = 0;
    server.use(
      gqlLink.query("PostDetail", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.error()
          : HttpResponse.json({ data: detail("u1", [{ id: "c1", body: "First!" }]) });
      }),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId("post-transport-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("post-retry"));
    expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.queryByTestId("post-transport-error")).not.toBeInTheDocument();
  });

  it("backs to the feed from every branch", async () => {
    server.use(...threadFrom(() => ({ post: null })));
    renderWithProviders(<PostView postId="gone" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.notFound"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to feed" })).toHaveAttribute("href", "/feed");
  });

  it("marks an edited comment softly and offers the edit to its creator only", async () => {
    server.use(
      ...threadFrom(() => detail("author-1", [
            { id: "c1", body: "mine", authorId: "acct-1", edited: true },
            { id: "c2", body: "theirs" },
          ])),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    expect(await screen.findByTestId("comment-edited-c1")).toBeInTheDocument();
    expect(screen.queryByTestId("comment-edited-c2")).not.toBeInTheDocument();
    // CommentMenuOwn.md:11 — the edit is offered as the own menu's Edit row,
    // and NO comment card carries an Edit button (seam 304, a ruled removal).
    expect(screen.queryByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.edit", "c1"))).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    expect(within(openMenuSheet()).getByTestId("postDetail.menuSheet.edit")).toHaveTextContent("Edit");
    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c2")));
    expect(within(openMenuSheet()).queryByTestId("postDetail.menuSheet.edit")).not.toBeInTheDocument();
  });

  it("edits a comment inline and signs the update", async () => {
    let variables: unknown;
    server.use(
      ...threadFrom(() => detail("author-1", [{ id: "c1", body: "old words", authorId: "acct-1" }])),
      gqlLink.mutation("PrepareCommentEdit", ({ variables: v }) => {
        variables = v;
        return HttpResponse.json({
          data: {
            prepareCommentEdit: {
              __typename: "PrepareContentPayload",
              node: "c1",
              writes: [
                {
                  __typename: "PreparedWrite",
                  id: "w1",
                  family: "REVIEW",
                  canonicalProposal: "cHJvcG9zYWw=",
                  gcAfterEpochs: 8,
                },
              ],
              userErrors: [],
            },
          },
        });
      }),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, { store: storeFor("acct-1"), writeSigner: signer });
    await openComments();
    await editFromMenu("c1");
    const input = screen.getByTestId("commentEdit.words.input");
    expect(input).toHaveValue("old words");
    fireEvent.change(input, { target: { value: "better words" } });
    await signCommentEdit();
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
    expect(variables).toEqual({
      // The mark is re-stated on the edit: a complete-state write that omitted
      // it would unveil a comment its author had veiled. The gallery is
      // complete state for the same reason — this comment carries none, so an
      // empty gallery is what the edit leaves standing.
      input: {
        id: "c1",
        content: "better words",
        attachments: null,
        sensitive: false,
        sensitiveReason: null,
      },
    });
    // The editor closes and the in-flight notice shows.
    expect(screen.queryByTestId("commentEdit.words.input")).not.toBeInTheDocument();
    expect(screen.getByTestId("postDetail.snackbar")).toBeInTheDocument();
  });

  // CommentEdit.md:171 — the comment removed while the edit stood open: the
  // edit closes onto the post's page, the comment wearing its mark, and
  // nothing is signed.
  it("closes a comment edit onto the thread with the comment's mark when it was removed meanwhile", async () => {
    window.history.replaceState(null, "", "/posts/p1");
    server.use(
      ...threadFrom(() => detail("author-1", [{ id: "c1", body: "old words", authorId: "acct-1" }])),
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: {
            prepareCommentEdit: {
              __typename: "PrepareContentPayload",
              node: null,
              writes: null,
              userErrors: [
                { __typename: "UserError", code: "BAD_INPUT", message: "removed content takes no edit", field: ["id"] },
              ],
            },
          },
        }),
      ),
      gqlLink.query("CommentEditStanding", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              landing: { __typename: "Landing", state: "LANDED" },
              removal: { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" },
            },
          },
        }),
      ),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, { store: storeFor("acct-1"), writeSigner: signer });
    await openComments();
    await editFromMenu("c1");
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "better words" } });
    await signCommentEdit();
    await waitFor(() => expect(screen.queryByTestId("commentEdit.words.input")).not.toBeInTheDocument());
    expect(await screen.findByText("Removed by its author")).toBeInTheDocument();
    expect(screen.queryByText("old words")).not.toBeInTheDocument();
    expect(signer.signStaged).not.toHaveBeenCalled();
    // The thread stands on the post's own page: nothing navigates.
    expect(routerPush).not.toHaveBeenCalledWith("/posts/p1");
  });

  describe("leaving a comment edit (CommentEdit, DiscardConfirm): the edit keeps no draft", () => {
    const ask = () => screen.getByTestId("comment-edit-discard-confirm");

    async function openEdit() {
      let prepared = false;
      server.use(
        ...threadFrom(() =>
          detail("author-1", [{ id: "c1", body: "old words", authorId: "acct-1" }]),
        ),
        gqlLink.mutation("PrepareCommentEdit", () => {
          prepared = true;
          return HttpResponse.json({ data: { prepareCommentEdit: null } });
        }),
      );
      const signer = fakeWriteSigner();
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: signer,
      });
      await openComments();
      await editFromMenu("c1");
      return { signer, wasPrepared: () => prepared };
    }

    it("the_x_is_named_leave_the_edit_is_discarded", async () => {
      await openEdit();
      expect(screen.getByRole("button", { name: "Leave — the edit is discarded" })).toBeVisible();
      expect(screen.queryByRole("button", { name: "Leave — this edit is discarded" })).toBeNull();
    });

    it("an_unchanged_edit_leaves_at_once_by_the_x_and_the_back_arrow", async () => {
      await openEdit();
      fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
      expect(screen.queryByTestId("comment-edit")).not.toBeInTheDocument();
      expect(screen.queryByTestId("comment-edit-discard-confirm")).not.toBeInTheDocument();
      await editFromMenu("c1");
      fireEvent.click(screen.getByTestId("commentEdit.header.back"));
      expect(screen.queryByTestId("comment-edit")).not.toBeInTheDocument();
      expect(screen.queryByTestId("comment-edit-discard-confirm")).not.toBeInTheDocument();
    });

    it("a_changed_edit_asks_discard_the_changes_before_the_x_leaves", async () => {
      await openEdit();
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "better words" },
      });
      fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
      expect(screen.getByTestId("comment-edit")).toBeInTheDocument();
      expect(ask()).toHaveAttribute("open");
      expect(ask()).toHaveTextContent("Discard the changes?");
      expect(ask()).toHaveTextContent("Nothing is kept.");
    });

    it("a_changed_edit_asks_the_same_before_the_back_arrow_leaves", async () => {
      await openEdit();
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "better words" },
      });
      fireEvent.click(screen.getByTestId("commentEdit.header.back"));
      expect(screen.getByTestId("comment-edit")).toBeInTheDocument();
      expect(ask()).toHaveAttribute("open");
    });

    it("keep_writing_closes_the_ask_onto_the_edit_as_it_was", async () => {
      await openEdit();
      const input = screen.getByTestId("commentEdit.words.input");
      fireEvent.change(input, { target: { value: "better words" } });
      fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
      fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-keep"));
      expect(ask()).not.toHaveAttribute("open");
      expect(screen.getByTestId("comment-edit")).toBeInTheDocument();
      expect(input).toHaveValue("better words");
    });

    it("discard_returns_to_the_thread_and_keeps_and_signs_nothing", async () => {
      const { signer, wasPrepared } = await openEdit();
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "better words" },
      });
      fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
      fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-discard"));
      expect(screen.queryByTestId("comment-edit")).not.toBeInTheDocument();
      expect(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1"))).toBeInTheDocument();
      expect(screen.getByText("old words")).toBeInTheDocument();
      expect(screen.queryByTestId("postDetail.snackbar")).not.toBeInTheDocument();
      expect(wasPrepared()).toBe(false);
      expect(signer.signStaged).not.toHaveBeenCalled();
      // Reopening starts from the comment, not from the discarded words.
      await editFromMenu("c1");
      expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("old words");
    });
  });

  // Landed words stand on the comment the edit was opened from, so the thread
  // reads again: an edit opened over the old copy would sign the old words back.
  it("leaving_an_edit_of_which_a_part_landed_reads_the_thread_again", async () => {
    let standing = "old words";
    let reads = 0;
    const prepared = (id: string) => [
      { __typename: "PreparedWrite", id, family: "REVIEW", canonicalProposal: "cHJvcG9zYWw=", gcAfterEpochs: 8 },
    ];
    server.use(
      ...threadFrom(() => {
        reads += 1;
        return detail("author-1", [{ id: "c1", body: standing, authorId: "acct-1" }]);
      }),
      gqlLink.mutation("PrepareCommentEdit", () =>
        HttpResponse.json({
          data: { prepareCommentEdit: { __typename: "PrepareContentPayload", node: "c1", writes: prepared("w1"), userErrors: [] } },
        }),
      ),
      gqlLink.mutation("PrepareTag", () =>
        HttpResponse.json({
          data: { prepareTag: { __typename: "PreparePayload", writes: prepared("w2"), userErrors: [] } },
        }),
      ),
    );
    const signer = fakeWriteSigner({
      sign: async () => [
        { kind: "done", id: "w1", state: "RELAYING" },
        {
          kind: "refused",
          id: "w2",
          errors: [{ code: "STAGED_WRITE_EXPIRED", message: "", field: null }],
        },
      ],
    });
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
      store: storeFor("acct-1"),
      writeSigner: signer,
    });
    await openComments();
    await editFromMenu("c1");
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "better words" } });
    await addTagThroughPicker("saltmaps");
    await signCommentEdit();
    await screen.findByTestId("commentEdit.tags.refused");
    standing = "better words";
    const before = reads;
    fireEvent.click(screen.getByTestId("commentEdit.header.leave"));
    fireEvent.click(screen.getByTestId("comment-edit-discard-confirm-discard"));
    await waitFor(() => expect(screen.getByText("better words")).toBeInTheDocument());
    expect(reads).toBeGreaterThan(before);
    // Nothing was signed to the end, so nothing says so.
    expect(screen.queryByTestId("postDetail.snackbar")).not.toBeInTheDocument();
    await editFromMenu("c1");
    expect(screen.getByTestId("commentEdit.words.input")).toHaveValue("better words");
  });

  // Q49: the thread read carries no replies at all. A branch is a count, and
  // the nodes arrive only for the reader who unfolds one.
  it("collapses a branch behind its count and unfolds it on request", async () => {
    server.use(
      ...threadFrom(() => detail("author-1", [{ id: "c1", body: "top", replyCount: 2 }])),
      gqlLink.query("CommentReplies", () =>
        HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "c1",
              replies: {
                __typename: "CommentConnection",
                edges: [
                  { __typename: "CommentEdge", node: commentNode({ id: "r1", body: "nested" }) },
                  { __typename: "CommentEdge", node: commentNode({ id: "r2", body: "more" }) },
                ],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();

    // Nothing of the branch is on screen, and the line promises the count.
    const unfold = await screen.findByTestId("replies-more-c1");
    expect(unfold).toHaveTextContent("View 2 replies");
    expect(screen.queryByTestId("post-comment-r1")).not.toBeInTheDocument();

    fireEvent.click(unfold);
    expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("nested");
    expect(screen.getByTestId("post-comment-r2")).toHaveTextContent("more");
    // The whole branch came in one page, so nothing is left to ask for.
    expect(screen.queryByTestId("replies-more-c1")).not.toBeInTheDocument();
  });

  // design/readme.md §13 (2026-08-28), matched by the canonical CommentCard
  // and Android's PostDetailScreen.kt (PR #574): the thread indents ONE
  // level on screen. A reply to a reply flattens into that same level
  // instead of indenting further — its own @handle lead is content the
  // composer prefilled, not something this view generates.
  it("flattens a reply-to-a-reply to the same indent as its parent", async () => {
    server.use(
      ...threadFrom(() => detail("author-1", [{ id: "c1", body: "top", replyCount: 1 }])),
      gqlLink.query("CommentReplies", ({ variables }) => {
        const parentId = variables.id as string;
        if (parentId === "c1") {
          return HttpResponse.json({
            data: {
              comment: {
                __typename: "Comment",
                id: "c1",
                replies: {
                  __typename: "CommentConnection",
                  edges: [
                    {
                      __typename: "CommentEdge",
                      node: commentNode({ id: "r1", body: "@alice nested", replyCount: 1 }),
                    },
                  ],
                  pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
                },
              },
            },
          });
        }
        return HttpResponse.json({
          data: {
            comment: {
              __typename: "Comment",
              id: "r1",
              replies: {
                __typename: "CommentConnection",
                edges: [
                  {
                    __typename: "CommentEdge",
                    node: commentNode({ id: "r1-1", body: "@bob grandchild" }),
                  },
                ],
                pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
              },
            },
          },
        });
      }),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();

    fireEvent.click(await screen.findByTestId("replies-more-c1"));
    fireEvent.click(await screen.findByTestId("replies-more-r1"));

    const child = await screen.findByTestId("post-comment-r1");
    const grandchild = await screen.findByTestId("post-comment-r1-1");
    expect(grandchild).toHaveTextContent("@bob grandchild");
    // Depth 1 (the child) and depth 2 (the grandchild) draw at the SAME
    // indent — the thread never grows a third rung.
    expect(grandchild.style.marginLeft).toBe(child.style.marginLeft);
    expect(grandchild.style.marginLeft).toBe("12px");
  });

  it("says one reply in the singular", async () => {
    server.use(
      ...threadFrom(() => detail("author-1", [{ id: "c1", body: "top", replyCount: 1 }])),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expect(await screen.findByTestId("replies-more-c1")).toHaveTextContent("View 1 reply");
  });

  it("draws no unfold line on a comment nobody answered", async () => {
    server.use(
      ...thread("author-1", [{ id: "c1", body: "top" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    await screen.findByTestId("post-comment-c1");
    expect(screen.queryByTestId("replies-more-c1")).not.toBeInTheDocument();
  });

  it("wears the standing on a load that starts with no access token", async () => {
    // The state every direct arrival at this URL begins in: the refresh
    // token is persisted, the access token is per-tab memory and this tab
    // has none yet. Nothing on this surface is viewer-scoped except the
    // stance controls — the post and its thread read fine anonymously —
    // so the stance read is the first request that needs a viewer, and it
    // must already be carrying one when it goes.
    window.localStorage.setItem("cogra.activeAccount", "u2");
    window.localStorage.setItem("cogra.refreshToken", "refresh-1");
    const store = createTokenStore();
    expect(store.accessToken()).toBeNull();

    const anonymous: string[] = [];
    const seeded = {
      p1: { pDirected: 1, pInterest: 0.2, recordCount: 3 },
      c1: { pDirected: -0.55, pInterest: 0.25, recordCount: 1 },
    };
    const stanceRoot = (operation: string, field: string, typename: string) =>
      gqlLink.query(operation, ({ variables, request }) => {
        const id = String(variables.id);
        const authorized = request.headers.get("authorization") !== null;
        if (!authorized) anonymous.push(id);
        return HttpResponse.json({
          data: {
            [field]: {
              __typename: typename,
              id,
              // What the server actually answers a request it did not
              // authenticate: a null field, not an error (types.rs
              // `viewer_stance`). Nothing in the errors array means
              // nothing for the guard to react to on its own.
              viewerStance: authorized ? stanceBundle(seeded[id as keyof typeof seeded]) : null,
            },
          },
        });
      });

    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
      gqlLink.mutation("RefreshSession", () =>
        HttpResponse.json({
          data: {
            refreshSession: {
              __typename: "AuthPayload",
              auth: {
                __typename: "AuthSession",
                accessToken: "access-2",
                refreshToken: "refresh-2",
                user: { __typename: "User", id: "u2", accountFreeze: null },
              },
              userErrors: [],
            },
          },
        }),
      ),
      stanceRoot("PostStance", "post", "Post"),
      stanceRoot("CommentStance", "comment", "Comment"),
    );

    renderWithProviders(<PostView postId="p1" />, { store, writeSigner: fakeWriteSigner() });
    await openComments();

    // Both controls, because both are viewer-scoped reads on this surface
    // and the defect took the whole class, not the post alone.
    expect(await screen.findByTestId(byNode("postDetail.card.actionRow.stance.anchor.exact"))).toHaveTextContent("+1.00 / +0.20");
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.stance.anchor.exact", "c1"))).toHaveTextContent(
        "−0.55 / +0.25",
      ),
    );
    expect(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor"))).toHaveAccessibleName(/Love this/);
    // And no read went out without one: the tab settled its session before
    // it sent anything, so the standing is right on the first answer rather
    // than on a replay of it.
    expect(anonymous).toEqual([]);
    expect(store.accessToken()).toBe("access-2");
  });

  it("shows the read-only chip row for a post the viewer doesn't own", async () => {
    server.use(
      ...threadFrom(() => ({
            ...detail("author-1", []),
            post: {
              ...detail("author-1", []).post,
              topics: [
                {
                  __typename: "TopicClaim",
                  hashtag: {
                    __typename: "Hashtag",
                    id: "ht-1",
                    name: moderated("rust"),
                  },
                  relevance: 0.1,
                  confidence: 1,
                  pending: false,
                },
              ],
            },
          })),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    expect(await screen.findByTestId(byNode("postDetail.card.tagsLine.tag", "p1/rust"))).toBeInTheDocument();
    // TWO TAP MODELS, NEVER MIXED (`TopicsLine.jsx:22-24`): on a detail
    // surface the WHOLE LINE is one control opening the tags-and-references
    // sheet, the chips inert inside it. The chip's own link belongs to the
    // summary card, where the counts are the opener instead.
    expect(screen.queryByTestId("post-topic-rust-link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.card.tagsLine")));
    expect(screen.getByTestId(byNode("postDetail.refsSheet.tag", "rust"))).toBeInTheDocument();
    // Not the viewer's own post — no add/remove affordance.
    expect(screen.queryByTestId("post-tag-input")).not.toBeInTheDocument();
  });

  // F3: tag editing moved onto the edit screen, so the detail view is
  // read-only for the author too — the Edit affordance is the way in.
  it("shows read-only chips on the viewer's OWN post, with no tag gestures", async () => {
    server.use(
      ...threadFrom(() => ({
            post: {
              ...detail("acct-1", []).post,
              topics: [
                {
                  __typename: "TopicClaim",
                  hashtag: { __typename: "Hashtag", id: "ht-1", name: moderated("rust") },
                  relevance: 0.1,
                  confidence: 1,
                  pending: false,
                },
              ],
            },
          })),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    expect(await screen.findByTestId(byNode("postDetail.card.tagsLine.tag", "p1/rust"))).toBeInTheDocument();
    // THE REVEAL HAS NO OWNERSHIP CASE: `graph.json:1197` carries one
    // `tags and references` edge off `PostDetail`, where the edge that does
    // split by ownership says so (`:1194`, the ⋮'s "the reader's sheet").
    // So an own post's line reads exactly like anyone else's — one control,
    // the chips inert, the sheet behind it.
    expect(screen.queryByTestId("post-topic-rust-link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.card.tagsLine")));
    expect(screen.getByTestId(byNode("postDetail.refsSheet.tag", "rust"))).toBeInTheDocument();
    expect(screen.queryByTestId("post-tag-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-topic-rust-remove")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.edit"));
    // The edit began on this page, and is left toward it (EditCompose.md:179).
    expect(routerPush).toHaveBeenCalledWith("/compose?post=p1&from=post%3Ap1");
  });

  // SENSITIVE STAYS IN EDIT (jakob 2026-09-14): marking a published post is
  // always a signed action changing it, so the row is a door into the edit
  // flow — the intentioned one beside Edit's general one — never its own
  // sheet with a commit of its own.
  it("sends Mark as sensitive into the edit flow", async () => {
    server.use(
      ...thread("acct-1", []),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.markSensitive"));
    expect(routerPush).toHaveBeenCalledWith("/compose?post=p1&from=post%3Ap1");
  });

  it("shows read-only chips on the viewer's own COMMENT too", async () => {
    server.use(
      ...threadFrom(() => {
        const base = detail("author-1", [{ id: "c1", body: "mine", authorId: "acct-1" }]);
        return {
          post: {
            ...base.post,
            comments: {
              ...base.post.comments,
              edges: base.post.comments.edges.map((edge) => ({
                ...edge,
                node: {
                  ...edge.node,
                  topics: [
                    {
                      __typename: "TopicClaim",
                      hashtag: { __typename: "Hashtag", id: "ht-1", name: moderated("rust") },
                      relevance: 0.1,
                      confidence: 1,
                      pending: false,
                    },
                  ],
                },
              })),
            },
          },
        };
      }),
    );
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    expect(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.tag", "c1/rust"))).toBeInTheDocument();
    expect(screen.queryByTestId("comment-c1-tag-input")).not.toBeInTheDocument();
  });

  // DV-18/20/21: the post is a card here too, the author leads it, and the
  // title is the card's heading rather than the app bar's.
  it("draws the post as a card, the author leading it", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    const { container } = renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
    });
    const card = await screen.findByTestId(byNode("postDetail.card"));
    expect(card.tagName).toBe("SECTION");
    expect(card.className).toContain("bg-surface-container-highest");
    expect(card).toContainElement(screen.getByTestId(byNode("postDetail.card.authorChip")));
    expect(card).toContainElement(screen.getByTestId(byNode("postDetail.card.title")));
    expect(card).toContainElement(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor")));
    const order = Array.from(
      container.querySelectorAll("[data-testid]"),
      (node) => node.getAttribute("data-testid"),
    );
    expect(order.indexOf("postDetail.card.authorChip")).toBeGreaterThan(-1);
    expect(order.indexOf("postDetail.card.authorChip")).toBeLessThan(
      order.indexOf("postDetail.card.title"),
    );
    expect(order.indexOf("postDetail.card.authorChip")).toBeLessThan(
      order.indexOf("postDetail.card.body"),
    );
  });

  // The count states the thread's size and raises it (graph.json: every
  // `comment count` edge advances to `ReplyEntry`).
  it("carries the comments affordance, counting the whole thread", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    const comments = await screen.findByTestId(byNode("postDetail.card.actionRow.comments"));
    expect(comments).toHaveAccessibleName("1 comment");
    const sheet = screen.getByTestId("postDetail.threadSheet");
    expect(sheet).not.toBeVisible();
    fireEvent.click(comments);
    expect(sheet).toBeVisible();
    expect(sheet).toHaveAccessibleName("Comments");
    // The thread is the sheet's own read, made when it is raised — so the
    // comments arrive a moment after the drawer does.
    expect(sheet).toContainElement(await screen.findByTestId("post-comment-c1"));
    // The foot rides the sheet for every reader (ReplyEntry.md:31) — this one
    // has no session, and it is still Add a comment.
    expect(sheet).toContainElement(screen.getByTestId("postDetail.threadSheet.foot.addComment"));
  });

  // A drawer the reader opened is a drawer the reader can drop, and the post
  // is where dropping it lands — never a page whose thread scrolled away.
  it("drops the thread again, leaving the post where it was", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    const sheet = await openComments();
    fireEvent.keyDown(sheet, { key: "Escape" });
    fireEvent(sheet, new Event("close"));
    await waitFor(() => expect(sheet).not.toBeVisible());
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
  });

  // ReplyEntry 7 → ReplyCompose, and every way out of the composer comes back
  // to the thread: the sheet steps aside for the full-focus surface rather
  // than standing behind it.
  it("yields the sheet to the composer and takes it back on the way out", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
    const sheet = await openComments();
    fireEvent.click(await screen.findByTestId("postDetail.threadSheet.foot.addComment"));
    expect(await screen.findByTestId("reply-wizard")).toBeInTheDocument();
    await waitFor(() => expect(sheet).not.toBeVisible());
    fireEvent.click(screen.getByTestId("header-back"));
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    expect(screen.getByTestId("postDetail.threadSheet")).toBeVisible();
  });

  // ReplyEntry.md:25 — Add a comment or a comment's Reply GIVEN the reader is
  // an applicant: the snackbar AND NEVER the composer opens.
  it.each(["add", "reply"] as const)("an_applicants_%s_says_comment_once_in_and_opens_no_composer", async (door) => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
      reader: "APPLICANT",
    });
    await openComments();
    fireEvent.click(
      door === "add"
        ? await screen.findByTestId("postDetail.threadSheet.foot.addComment")
        : await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1")),
    );
    expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("You can comment once you're in.");
    expect(screen.getByTestId("postDetail.snackbar.message")).toHaveTextContent("You can comment once you're in.");
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
  });

  // ReplyEntry.md:27, :29 — GIVEN the reader is an applicant, Add a comment and
  // every comment's Reply stand at the disabled opacity, and stay tappable.
  it("an_applicants_add_and_reply_stand_at_the_disabled_opacity", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
      reader: "APPLICANT",
    });
    await openComments();
    const add = await screen.findByTestId("postDetail.threadSheet.foot.addComment");
    const reply = await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1"));
    // The foot dims its field part, the box the door fills (`CommentComposerFoot`'s `fieldOpacity`).
    const field = screen.getByTestId("comment-add-field");
    for (const dimmed of [field, reply]) {
      // The token itself, not `disabled:`'s variant of it, which every Button carries.
      expect(dimmed.classList.contains("opacity-[var(--state-disabled)]")).toBe(true);
    }
    for (const door of [add, reply]) expect(door).not.toBeDisabled();
  });

  // ...and a member's stand at full strength.
  it("a_members_add_and_reply_stand_at_full_strength", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
      reader: "MEMBER",
    });
    await openComments();
    await screen.findByTestId("postDetail.threadSheet.foot.addComment");
    const field = screen.getByTestId("comment-add-field");
    const reply = await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1"));
    for (const door of [field, reply]) expect(door.classList.contains("opacity-[var(--state-disabled)]")).toBe(false);
  });

  // THE FOOT AS ITS BOARD DRAWS IT (`_shared.jsx` `CommentComposerFoot`,
  // `FOOT_LABEL`, `FOOT_BOX`): a row under a hairline, `12 16 0`, gap 12; a
  // face; then the door, the label-large words over an empty one-line box.
  describe("the comments sheet's foot", () => {
    function footParts() {
      const foot = screen.getByTestId("postDetail.threadSheet.foot");
      const field = screen.getByTestId("comment-add-field");
      const add = screen.getByTestId("postDetail.threadSheet.foot.addComment");
      const box = screen.getByTestId("comment-add-box");
      return { foot, field, add, box };
    }

    function expectDrawnDoor() {
      const { foot, field, add, box } = footParts();
      expect(foot).toHaveClass("flex", "items-center", "gap-3", "border-t", "px-4", "pt-3");
      expect(foot).toContainElement(field);
      expect(field).toHaveClass("flex-1");
      // The node is the door's own box: the door fills it.
      expect(field).toContainElement(add);
      expect(add).toHaveClass("w-full", "flex-col", "gap-1", "rounded-extra-small", "cg-state", "cg-focus");
      // Named by its words alone; the empty box is never read.
      expect(add).toHaveAccessibleName("Add a comment");
      expect(add.tagName).toBe("BUTTON");
      expect(add.firstElementChild).toHaveTextContent("Add a comment");
      expect(add.firstElementChild).toHaveClass("text-label-large");
      // The words stand OVER the box, never inside a bordered button.
      expect(add).not.toHaveClass("border");
      expect(add.lastElementChild).toBe(box);
      expect(box).toHaveAttribute("aria-hidden", "true");
      expect(box).toBeEmptyDOMElement();
      expect(box).toHaveClass(
        "h-[calc(var(--text-body-large--line-height)+18px)]",
        "rounded-extra-small",
        "border",
        "border-outline",
      );
    }

    /** The face before the field, if one stands. */
    function face(): HTMLElement | null {
      const { foot, field } = footParts();
      const first = foot.firstElementChild as HTMLElement | null;
      return first === field ? null : first;
    }

    // ReplyEntry.md:53 — a member's press opens the composer, and the field is
    // full strength. The own face is not drawn: no read here carries it.
    it("a_members_foot_is_the_door_alone_and_opens_the_composer", async () => {
      // A borrowed view stands to be read, and still a member's foot never wears it.
      server.use(...thread("u1", [{ id: "c1", body: "First!" }]), borrowedViewHandler("miravoss"));
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("u2"),
        writeSigner: fakeWriteSigner(),
        reader: "MEMBER",
      });
      await openComments();
      await screen.findByTestId("postDetail.threadSheet.foot.addComment");
      expectDrawnDoor();
      // Long enough for a stray borrowed-view read to answer and draw.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(face()).toBeNull();
      expect(footParts().field).not.toHaveClass("opacity-[var(--state-disabled)]");
      fireEvent.click(footParts().add);
      expect(await screen.findByTestId("reply-wizard")).toBeInTheDocument();
    });

    // ReplyEntry.md:27 — the applicant's field dims, the face (none drawn) does not
    // carry it, and the door stays a live button.
    it("an_applicants_foot_dims_the_field_and_stays_tappable", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "First!" }]), borrowedViewHandler("miravoss"));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("u2"),
        writeSigner: fakeWriteSigner(),
        reader: "APPLICANT",
      });
      await openComments();
      await screen.findByTestId("postDetail.threadSheet.foot.addComment");
      expectDrawnDoor();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(face()).toBeNull();
      const { field, add, foot } = footParts();
      expect(field).toHaveClass("opacity-[var(--state-disabled)]");
      expect(foot).not.toHaveClass("opacity-[var(--state-disabled)]");
      expect(add).not.toHaveClass("opacity-[var(--state-disabled)]");
      expect(add).not.toBeDisabled();
      fireEvent.click(add);
      expect(await screen.findByTestId("postDetail.snackbar")).toHaveTextContent("You can comment once you're in.");
      expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    });

    // ReplyEntry.md:31, :33, :35, :23 — a guest's foot stands, at full
    // strength, wearing the borrowed view's face; the press asks to join.
    it("a_guests_foot_wears_the_borrowed_views_face_and_asks_to_join", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "First!" }]), borrowedViewHandler("miravoss"));
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();
      await screen.findByTestId("postDetail.threadSheet.foot.addComment");
      expectDrawnDoor();
      await waitFor(() => expect(face()).not.toBeNull());
      const disc = face() as HTMLElement;
      expect(disc).toHaveClass("rounded-full");
      expect(disc).toHaveStyle({ width: "24px", height: "24px" });
      expect(disc).toHaveTextContent("M");
      // The face is unnamed (the board's foot), and stands at full strength.
      expect(disc).not.toHaveClass("opacity-[var(--state-disabled)]");
      expect(footParts().field).not.toHaveClass("opacity-[var(--state-disabled)]");
      fireEvent.click(footParts().add);
      expect(await screen.findByTestId("join-prompt")).toBeInTheDocument();
      expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    });

    // The face is the lender's picture where they have one, as the band wears it.
    it("a_guests_foot_wears_the_lenders_picture", async () => {
      server.use(
        ...thread("u1", [{ id: "c1", body: "First!" }]),
        gqlLink.query("BorrowedView", () =>
          HttpResponse.json({
            data: {
              borrowedView: {
                __typename: "User",
                id: "vantage-miravoss",
                handle: "miravoss",
                displayName: { __typename: "ModeratedText", value: "Mira Voss" },
                avatar: { __typename: "MediaAttachment", url: "http://media.test/mira.jpg" },
              },
            },
          }),
        ),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();
      await screen.findByTestId("postDetail.threadSheet.foot.addComment");
      await waitFor(() => expect(face()).not.toBeNull());
      const picture = (face() as HTMLElement).querySelector("img");
      expect(picture).not.toBeNull();
      expect(picture?.getAttribute("src")).toBe("http://media.test/mira.jpg");
    });

    // A borrowed view that does not answer names nobody: the door alone.
    it("a_guests_foot_without_a_borrowed_view_is_the_door_alone", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "First!" }]), borrowedViewHandler(null));
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();
      await screen.findByTestId("postDetail.threadSheet.foot.addComment");
      expectDrawnDoor();
      expect(face()).toBeNull();
    });
  });

  // ApplicantFeed.md:45-53's face on the post's own detail (the shared
  // control): locked, and a tap tells AND NEVER the pad blooms.
  it("an_applicants_stance_anchor_on_the_detail_is_locked_and_tells", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    renderWithProviders(
      <>
        <PostView postId="p1" />
        <CarriedSnackbar />
      </>,
      { store: storeFor("u2"), writeSigner: fakeWriteSigner(), reader: "APPLICANT" },
    );
    const anchor = await screen.findByTestId(byNode("postDetail.card.actionRow.stance.anchor"));
    expect(anchor.className).toContain("opacity-[var(--state-disabled)]");
    fireEvent.click(anchor);
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can give your opinion once you're in.");
    expect(document.querySelector('[data-testid$="-pad"], [data-testid$=".pad"]')).toBeNull();
  });

  // THE COMPOSER TAKES THE SCREEN AND GIVES IT BACK WHOLE (jakob 2026-09-15).
  // The return is two values — where the reader was, and which branch has to
  // be standing when they get back — and both composers take it: a reply and
  // an edit alike put what was just written in front of its author (Q6).
  describe("coming back from a composer", () => {
    /** One staged write, which is all these care about. */
    function oneWrite(id: string) {
      return {
        __typename: "PreparedWrite",
        id,
        family: "REVIEW",
        canonicalProposal: "AA==",
        gcAfterEpochs: 3,
      };
    }

    /** One comment's branch, as the expand read serves it. */
    function branchOf(parent: string, replies: FixtureComment[]) {
      return {
        comment: {
          __typename: "Comment",
          id: parent,
          replies: {
            __typename: "CommentConnection",
            edges: replies.map((reply) => ({
              __typename: "CommentEdge",
              node: commentNode(reply),
            })),
            pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
          },
        },
      };
    }

    /**
     * The reader, some way down the thread.
     *
     * A REAL BROWSER DROPS THIS ON THE WAY OUT — a closed `<dialog>` is
     * `display: none` and the offset goes with it — where jsdom keeps it. So
     * the tests below zero it by hand while the composer is up, which is what
     * the browser would have done, and the restore is what puts it back.
     *
     * The sheet measures the place a frame after a scroll, and a reader's next
     * tap comes after that frame — so the frame passes here, rather than the
     * measurement landing late, over the zeroed offset.
     */
    async function scrollThreadTo(offset: number) {
      const body = screen.getByTestId("comments-sheet-body");
      body.scrollTop = offset;
      fireEvent.scroll(body);
      await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      return body;
    }

    it("comes back to the reader's place with the reply's own branch standing", async () => {
      let reads = 0;
      const before = detail("author-1", [{ id: "c1", body: "First!" }]);
      // The refetch carries the branch the reply landed in as a COUNT (Q49);
      // unfolding it is the return's own second act.
      const after = detail("author-1", [{ id: "c1", body: "First!", replyCount: 1 }]);
      server.use(
        gqlLink.query("PostDetail", () => HttpResponse.json({ data: before })),
        gqlLink.query("PostComments", () => {
          reads += 1;
          return HttpResponse.json({ data: commentsOf(reads === 1 ? before : after) });
        }),
        gqlLink.query("CommentReplies", () =>
          HttpResponse.json({
            data: branchOf("c1", [{ id: "r1", body: "Mine, settling", pending: true }]),
          }),
        ),
        gqlLink.mutation("PrepareComment", () =>
          HttpResponse.json({
            data: {
              prepareComment: {
                __typename: "PrepareContentPayload",
                node: "r1",
                writes: [oneWrite("w-reply")],
                userErrors: [],
              },
            },
          }),
        ),
      );
      renderWithProviders(
        // The wizard signs on this device, so the key has to be on it.
        <PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />,
        { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() },
      );
      const sheet = await openComments();
      const body = await scrollThreadTo(320);
      // The branch is behind its count: nothing of it is on screen yet.
      expect(screen.queryByTestId("post-comment-r1")).not.toBeInTheDocument();

      fireEvent.click(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1")));
      await screen.findByTestId("reply-wizard");
      await waitFor(() => expect(sheet).not.toBeVisible());
      body.scrollTop = 0;
      // The thread as it was left before a restore, without this reply.
      const left = { reader: "acct-1", postId: "p1", landOn: "c1", from: "saved" };
      holdThread({ ...left, anchor: "c1", via: "saved", overDetail: false, comments: [], endCursor: null, hasMore: false, branches: {}, door: NO_DOOR, readUnder: 0, place: { offset: 0, anchorId: null, anchorTop: 0 } });

      fireEvent.change(screen.getByTestId("reply-words"), {
        target: { value: "Mine, settling" },
      });
      fireEvent.click(screen.getByTestId("reply-next"));
      await screen.findByTestId("reply-seal");
      await waitFor(() => expect(screen.getByTestId("reply-sign")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("reply-sign"));

      // THE BRANCH IS UNFOLDED, and the new reply is in it wearing the marker
      // a fresh write wears — a refetch alone would have left the thread
      // looking unchanged.
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("Mine, settling");
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.pending"))).toBeInTheDocument();
      expect(screen.getByTestId("postDetail.threadSheet")).toBeVisible();
      expect(screen.getByTestId("postDetail.snackbar")).toHaveTextContent("still settling");
      expect(screen.getByTestId("postDetail.snackbar.message")).toHaveTextContent("still settling");
      // ...and the reader is where they left off, not back at the top.
      await waitFor(() => expect(body.scrollTop).toBe(320));
      // A way back reads the thread with the reply in it, never the one held before.
      expect(recallThread(left)).toBeNull();
    });

    // Q6, jakob 2026-09-15: "we must extend for edit aswell.. editing sth and
    // then not seeing the corrected version gives the user uncertainty if it
    // even happened." An edited REPLY lives behind its parent's count, so the
    // edit's return unfolds that branch exactly as the reply's does.
    // Many sequential awaits through MSW: a starved full suite needs more than
    // the 5 s default (timeout argument below).
    it("unfolds the branch an edited reply lives in, so its author sees it", async () => {
      let reads = 0;
      let branches = 0;
      const thread1 = detail("author-1", [{ id: "c1", body: "First!", replyCount: 1 }]);
      server.use(
        gqlLink.query("PostDetail", () => HttpResponse.json({ data: thread1 })),
        gqlLink.query("PostComments", () => {
          reads += 1;
          return HttpResponse.json({ data: commentsOf(thread1) });
        }),
        gqlLink.query("CommentReplies", () => {
          branches += 1;
          return HttpResponse.json({
            data: branchOf("c1", [
              {
                id: "r1",
                body: branches === 1 ? "old words" : "better words",
                authorId: "acct-1",
                edited: branches > 1,
              },
            ]),
          });
        }),
        gqlLink.mutation("PrepareCommentEdit", () =>
          HttpResponse.json({
            data: {
              prepareCommentEdit: {
                __typename: "PrepareContentPayload",
                node: "r1",
                writes: [oneWrite("w-edit")],
                userErrors: [],
              },
            },
          }),
        ),
      );
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const sheet = await openComments();
      // The reader unfolds the branch themselves and edits their own reply.
      fireEvent.click(await screen.findByTestId("replies-more-c1"));
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("old words");
      const body = await scrollThreadTo(180);

      await editFromMenu("r1");
      await screen.findByTestId("comment-edit");
      // The sheet steps aside for the editor and drops on a 200 ms exit timer;
      // saving before that timer has run lets its close land on top of the
      // sheet's return (see the reply test above, which waits the same way).
      await waitFor(() => expect(sheet).not.toBeVisible());
      body.scrollTop = 0;
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "better words" },
      });
      await signCommentEdit();

      // The refetch re-collapsed every branch; this one comes back open,
      // because that is where the words the author just wrote are.
      // Marker lands after the sign, the thread refetch and the branch read:
      // three sequential reads, so the default 1 s is too tight under load.
      expect(
        await screen.findByTestId("comment-edited-r1", undefined, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(screen.getByTestId("post-comment-r1")).toHaveTextContent("better words");
      await waitFor(() => expect(screen.getByTestId("postDetail.threadSheet")).toBeVisible());
      await waitFor(() => expect(reads).toBe(2));
      await waitFor(() => expect(body.scrollTop).toBe(180));
    }, 15_000);

    // A comment on the POST is already at the top level, so there is no branch
    // to unfold — the place alone is the whole return.
    it("takes the reader's place back when the composer is dismissed", async () => {
      server.use(...thread("author-1", [{ id: "c1", body: "First!" }]));
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      const sheet = await openComments();
      const body = await scrollThreadTo(240);

      fireEvent.click(await screen.findByTestId("postDetail.threadSheet.foot.addComment"));
      await screen.findByTestId("reply-wizard");
      await waitFor(() => expect(sheet).not.toBeVisible());
      body.scrollTop = 0;

      // Discarded, not signed: the thread comes back exactly as it was.
      fireEvent.click(screen.getByTestId("header-back"));
      expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
      expect(screen.getByTestId("postDetail.threadSheet")).toBeVisible();
      await waitFor(() => expect(body.scrollTop).toBe(240));
    });
  });

  // CR-20: both apps read `createdAt` for the Edited comparison and drew none
  // of it.
  it("carries every comment's age beside its author", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    const stamp = await screen.findByTestId("comment-c1-timestamp");
    expect(stamp).toHaveAttribute("datetime");
    expect(stamp.textContent).toMatch(/^(now|\d+[mhd])$/);
  });

  // ProfileOther.md:73: "… Back to the post from a post's author chip".
  it("links authors as chips into their profiles", async () => {
    server.use(
      ...thread("author-1", [{ id: "c1", body: "top" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expect(await screen.findByTestId(byNode("postDetail.card.authorChip"))).toHaveAttribute("href", "/u/alice?from=post%3Ap1");
    // A comment's author is a door out of the thread: the profile reads
    // `Back to the comments` (ProfileOther.md:113).
    expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.authorChip", "c1"))).toHaveAttribute(
      "href",
      "/u/bob?from=comments%3Ap1%3Ac1",
    );
  });

  // ONE LINE, TWO CHIPS, THEN THE COUNTS on the post and on every comment
  // (`TopicsLine.jsx`). The values a reader can ask for live in the
  // topics-and-references sheet, which is not drawn here yet — so the line
  // states the counts and opens nothing, rather than growing a toggle the
  // boards do not carry.
  it("states the post's topics on one line, the rest as a count", async () => {
    server.use(
      ...threadFrom(() => detail("u1", [], { hasNextPage: false, endCursor: null }, false, [
            topicClaim("rust", 0.4, 0.9),
            topicClaim("wasm", 0.2, 0.8),
            topicClaim("axum", 0.1, 0.7),
          ])),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card.tagsLine.tag", "p1/rust"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.tagsLine.tag", "p1/wasm"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card.tagsLine.tag", "p1/axum"))).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.tagsLine.counts"))).toHaveTextContent("· 1 tag");
    expect(screen.queryByTestId("post-topics-reveal")).not.toBeInTheDocument();
  });

  it("gives every comment the same line", async () => {
    server.use(
      ...threadFrom(() => detail(
            "u1",
            [{ id: "c1", body: "First!", topics: [topicClaim("wasm", -0.25, 0.5)] }],
            { hasNextPage: false, endCursor: null },
            false,
            [topicClaim("rust", 0.4, 0.9)],
          )),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await openComments();
    expect(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.tag", "c1/wasm"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.tagsLine.tag", "p1/rust"))).toBeInTheDocument();
    expect(screen.queryByTestId("comment-c1-topics-reveal")).not.toBeInTheDocument();
  });

  // ---- F9: tagging is part of the comment compose gesture ----

  // ---- F10: the inline comment edit tags like the post edit ----

  describe("editing a comment's tags", () => {
    function tagPayload(id: string) {
      return {
        prepareTag: {
          __typename: "PreparePayload",
          writes: [
            {
              __typename: "PreparedWrite",
              id,
              family: "TAG",
              canonicalProposal: "cHJvcG9zYWw=",
            },
          ],
          userErrors: [],
        },
      };
    }

    function editPayload() {
      return {
        prepareCommentEdit: {
          __typename: "PrepareContentPayload",
          node: "c1",
          writes: [
            {
              __typename: "PreparedWrite",
              id: "w-edit",
              family: "REVIEW",
              canonicalProposal: "cHJvcG9zYWw=",
              gcAfterEpochs: 8,
            },
          ],
          userErrors: [],
        },
      };
    }

    /** The viewer's own comment, carrying whatever claims it was given. */
    function ownComment(topics: TopicFixture[]) {
      return detail("author-1", [
        { id: "c1", body: "old words", authorId: "acct-1", topics },
      ]);
    }

    it("opens the editor on the claims the comment actually carries", async () => {
      server.use(
        ...threadFrom(() => ownComment([topicClaim("rust", 0.4, 0.8)])),
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      await editFromMenu("c1");
      expect(screen.getByTestId("commentEdit.tags.tag")).toHaveTextContent("#rust");
      // The chip opens its pair in a sheet over the edit (CommentEdit.md), on
      // the values the claim actually carries — real ones, never the entry
      // defaults.
      fireEvent.click(screen.getByTestId("comment-edit-tag-0-select"));
      expect(screen.getByTestId("comment-edit-tag-pair-exact")).toHaveTextContent("+0.40 / 0.80");
      // No creation batch here, so no batch cap.
      expect(screen.queryByTestId("comment-edit-tag-cap")).not.toBeInTheDocument();
    });

    // Round 4: the display state is the OR of the author's mark and the
    // moderator's, and neither side can clear the other. Re-stating the OR on
    // an edit would quietly adopt a moderator's verdict as the author's own
    // mark, which the author could then never take back.
    it("carries the author's own sensitive mark on an edit, never a moderator's", async () => {
      let sent: { sensitive?: boolean } | null = null;
      server.use(
        ...threadFrom(() => ownComment([])),
        // The reader sees a veiled comment — but that veil is the moderator's.
        gqlLink.query("CommentSelfMark", () =>
          HttpResponse.json({
            data: {
              comment: {
                __typename: "Comment",
                id: "c1",
                sensitiveSelfMark: false,
                sensitiveReason: null,
              },
            },
          }),
        ),
        gqlLink.mutation("PrepareCommentEdit", ({ variables }) => {
          sent = (variables.input as { sensitive?: boolean }) ?? null;
          return HttpResponse.json({ data: editPayload() });
        }),
      );
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();

      await editFromMenu("c1");
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "new words" },
      });
      await signCommentEdit();

      await waitFor(() => expect(sent).not.toBeNull());
      expect(sent!.sensitive).toBe(false);
    });

    // The mark is the author's ongoing judgement (design/backlog.md item 25.2),
    // so the edit surface carries the row — and the mark is a term of the edit
    // record, so moving it alone is enough to write one.
    it("the mark row alone stages the edit, and the reason travels with it", async () => {
      let sent: { sensitive?: boolean; sensitiveReason?: string | null } | null = null;
      server.use(
        ...threadFrom(() => ownComment([])),
        gqlLink.mutation("PrepareCommentEdit", ({ variables }) => {
          sent = (variables.input as typeof sent) ?? null;
          return HttpResponse.json({ data: editPayload() });
        }),
      );
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();

      await editFromMenu("c1");
      // Nothing typed: the row is the only change.
      expect(screen.getByTestId("commentEdit.sign")).toBeDisabled();

      // `Mark` opens the sheet already marked (ComposeSensitive.jsx).
      fireEvent.click(screen.getByTestId("commentEdit.facts.sensitive.action"));
      fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), {
        target: { value: "A dead seabird." },
      });
      fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));

      expect(screen.getByTestId("commentEdit.facts.sensitive.value")).toHaveTextContent("Marked");
      await signCommentEdit();

      await waitFor(() => expect(sent).not.toBeNull());
      expect(sent!.sensitive).toBe(true);
      expect(sent!.sensitiveReason).toBe("A dead seabird.");
    });

    // An edit is complete state: a reason the editor never showed would be
    // erased by the very edit that left it alone.
    it("carries a reason the comment already had through an untouched edit", async () => {
      let sent: { sensitiveReason?: string | null } | null = null;
      server.use(
        ...threadFrom(() => ownComment([])),
        gqlLink.query("CommentSelfMark", () =>
          HttpResponse.json({
            data: {
              comment: {
                __typename: "Comment",
                id: "c1",
                sensitiveSelfMark: true,
                sensitiveReason: "One rubbing includes a dead seabird.",
              },
            },
          }),
        ),
        gqlLink.mutation("PrepareCommentEdit", ({ variables }) => {
          sent = (variables.input as typeof sent) ?? null;
          return HttpResponse.json({ data: editPayload() });
        }),
      );
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();

      await editFromMenu("c1");
      await waitFor(() =>
        expect(screen.getByTestId("commentEdit.facts.sensitive.value")).toHaveTextContent("Marked"),
      );
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "new words" },
      });
      await signCommentEdit();

      await waitFor(() => expect(sent).not.toBeNull());
      expect(sent!.sensitiveReason).toBe("One rubbing includes a dead seabird.");
    });

    // The words answer to the same cap a fresh comment does — mirrored so an
    // over-length edit never reaches the seal a refusal would otherwise waste.
    it("holds the save shut on words past the cap", async () => {
      server.use(...threadFrom(() => ownComment([])));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();

      await editFromMenu("c1");
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "x".repeat(COMMENT_BODY_MAX_CHARS + 1) },
      });

      expect(screen.getByTestId("commentEdit.sign")).toBeDisabled();
    });

    // The reason is entered on the editor's own sheet, so this is the one
    // place that cap is checked — and only while the mark is on, exactly as
    // the compose surfaces' own seal.
    it("holds the save shut on a sensitive reason past the cap, only while marked", async () => {
      server.use(...threadFrom(() => ownComment([])));
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();

      await editFromMenu("c1");
      // The sheet opens marked; over the cap its Done is visible and inert, so
      // an over-long reason never reaches the edit.
      fireEvent.click(screen.getByTestId("commentEdit.facts.sensitive.action"));
      fireEvent.change(screen.getByTestId("comment-edit-sensitive-reason"), {
        target: { value: "x".repeat(SENSITIVE_REASON_MAX_CHARS + 1) },
      });
      expect(screen.getByTestId("comment-edit-sensitive-done")).toBeDisabled();

      // Unmarking leaves Done free of THIS refusal: the leftover text is never
      // sent. A words change keeps something staged to sign, so the assertion
      // is not vacuously true against an empty batch.
      fireEvent.click(screen.getByTestId("comment-edit-sensitive-switch"));
      fireEvent.click(screen.getByTestId("comment-edit-sensitive-done"));
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "new words" },
      });

      await waitFor(() => expect(screen.getByTestId("commentEdit.sign")).toBeEnabled());
    });

    it("stages the edit record and one Tag act per change, in one signing pass", async () => {
      const tagInputs: Record<string, unknown>[] = [];
      let editCalled = false;
      server.use(
        ...threadFrom(() => ownComment([topicClaim("wasm", 0.1, 0.6)])),
        gqlLink.mutation("PrepareCommentEdit", () => {
          editCalled = true;
          return HttpResponse.json({ data: editPayload() });
        }),
        gqlLink.mutation("PrepareTag", ({ variables }) => {
          tagInputs.push(variables.input as Record<string, unknown>);
          return HttpResponse.json({ data: tagPayload(`w-tag-${tagInputs.length}`) });
        }),
      );
      const signer = fakeWriteSigner();
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: signer,
      });
      await openComments();
      await editFromMenu("c1");
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), {
        target: { value: "better words" },
      });
      await addTagThroughPicker("rust");
      // Drop the tag the comment came with.
      fireEvent.click(screen.getByTestId(byNode("commentEdit.tags.tag.remove", "wasm")));
      await signCommentEdit();

      await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(3));
      expect(editCalled).toBe(true);
      expect(tagInputs).toEqual([
        { target: "c1", name: "rust", pDirected: 0.1, pInterest: 1 },
        // A withdrawal is a Tag act at (0,0), never a deletion, whatever the
        // removed chip showed (hashtag.md §4) — never a hole the
        // server would fill.
        { target: "c1", name: "wasm", pDirected: 0, pInterest: 0 },
      ]);
    });

    it("stages no edit record when only the tags moved", async () => {
      let editCalled = false;
      server.use(
        ...threadFrom(() => ownComment([])),
        gqlLink.mutation("PrepareCommentEdit", () => {
          editCalled = true;
          return HttpResponse.json({ data: editPayload() });
        }),
        gqlLink.mutation("PrepareTag", () => HttpResponse.json({ data: tagPayload("w-tag-1") })),
      );
      const signer = fakeWriteSigner();
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: signer,
      });
      await openComments();
      await editFromMenu("c1");
      await addTagThroughPicker("rust");
      await signCommentEdit();

      await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(1));
      expect(editCalled).toBe(false);
    });

    // Re-tuning is its own act: a fresh declaration at the new values.
    it("stages a re-tune as its own Tag act", async () => {
      const tagInputs: Record<string, unknown>[] = [];
      server.use(
        ...threadFrom(() => ownComment([topicClaim("rust", 0.4, 0.8)])),
        gqlLink.mutation("PrepareTag", ({ variables }) => {
          tagInputs.push(variables.input as Record<string, unknown>);
          return HttpResponse.json({ data: tagPayload("w-tag-1") });
        }),
      );
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      await editFromMenu("c1");
      fireEvent.click(screen.getByTestId("comment-edit-tag-0-select"));
      fireEvent.click(screen.getByTestId("comment-edit-tag-pair-exact-route"));
      fireEvent.change(screen.getByTestId("comment-edit-tag-pair-tracks-directed"), {
        target: { value: "0.75" },
      });
      fireEvent.click(screen.getByTestId("comment-edit-tag-pair-done"));
      await signCommentEdit();

      await waitFor(() =>
        expect(tagInputs).toEqual([
          { target: "c1", name: "rust", pDirected: 0.75, pInterest: 0.8 },
        ]),
      );
    });

    // F2: prepared fully before signing — a refusal on a tag leaves
    // nothing signed at all.
    it("signs nothing when a Tag act is refused", async () => {
      server.use(
        ...threadFrom(() => ownComment([])),
        gqlLink.mutation("PrepareCommentEdit", () => HttpResponse.json({ data: editPayload() })),
        gqlLink.mutation("PrepareTag", () =>
          HttpResponse.json({
            data: {
              prepareTag: {
                __typename: "PreparePayload",
                writes: null,
                userErrors: [
                  {
                    __typename: "UserError",
                    message: "`a-b` is not a legal topic name: reserved",
                    code: "BAD_INPUT",
                    field: ["name"],
                  },
                ],
              },
            },
          }),
        ),
      );
      const signer = fakeWriteSigner();
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: signer,
      });
      await openComments();
      await editFromMenu("c1");
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "moved" } });
      await addTagThroughPicker("a-b");
      await signCommentEdit();

      // A refused NAME reads as the picker's own line, never the server's
      // text (jakob 2026-11-13; TagPickerRefused).
      expect(await screen.findByTestId("comment-edit-tag-error-0")).toHaveTextContent(
        "A tag name is plain letters (a–z), digits, dot, dash and underscore.",
      );
      expect(screen.getByTestId("comment-edit-tag-error-0")).not.toHaveTextContent(/topic name/);
      expect(signer.signStaged).not.toHaveBeenCalled();
      // The editor stays open on the work that was refused.
      expect(screen.getByTestId("commentEdit.words.input")).toBeInTheDocument();
    });

    it("counts the batch: the record once the words were typed, and each tag act", async () => {
      server.use(
        ...threadFrom(() => ownComment([topicClaim("wasm", 0.1, 1)])),
      );
      renderWithProviders(<PostView postId="p1" />, {
        store: storeFor("acct-1"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      await editFromMenu("c1");
      // Untouched: nothing to sign, and the press is inert.
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
        "Nothing to sign yet",
      );
      expect(screen.getByTestId("commentEdit.sign")).toBeDisabled();

      fireEvent.click(screen.getByTestId("commentEdit.tags.tag.remove"));
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
        "You're signing 1 thing",
      );
      const input = screen.getByTestId("commentEdit.words.input");
      const words = (input as HTMLTextAreaElement).value;
      fireEvent.change(input, { target: { value: "moved" } });
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
        "You're signing 2 things",
      );
      // THE GUARD IS THE ACTS BATCH, NOT A BYTE COMPARISON
      // (EditComposeUnchanged.md:3): typed back, the record stays staged.
      fireEvent.change(input, { target: { value: words } });
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
        "You're signing 2 things",
      );
    });

    it("signs a batch of more than one act on the press, no dialog asking again", async () => {
      server.use(
        ...threadFrom(() => ownComment([])),
        gqlLink.mutation("PrepareCommentEdit", () => HttpResponse.json({ data: editPayload() })),
        gqlLink.mutation("PrepareTag", () => HttpResponse.json({ data: tagPayload("w-tag-1") })),
      );
      const signer = fakeWriteSigner();
      renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: storeFor("acct-1"),
        writeSigner: signer,
      });
      await openComments();
      await editFromMenu("c1");
      fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "moved" } });
      await addTagThroughPicker("rust");
      expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
        "You're signing 2 things",
      );
      await signCommentEdit();

      // Sign is the confirmation: the count was said on the foot.
      expect(screen.queryByTestId("comment-edit-multi-action-count")).not.toBeInTheDocument();
      await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(2));
    });
  });

  // TagPage.md:91, ProfileOther.md:113: every door out of the thread reads
  // `Back to the comments` on what it opens; design/readme.md (the back
  // rule): "back from wherever it led returns the screen with its sheet up,
  // at the sheet's offset, its expanded branches still expanded".
  describe("coming back through a door out of the thread", () => {
    beforeEach(() => forgetThread());

    /** A top-level comment's parent read: it answers the post. */
    function parentOf(id: string) {
      return { comment: { __typename: "Comment", id, target: { __typename: "Post", id: "p1" } } };
    }

    function branchOf(parent: string, replies: FixtureComment[]) {
      return {
        comment: {
          __typename: "Comment",
          id: parent,
          replies: {
            __typename: "CommentConnection",
            edges: replies.map((reply) => ({ __typename: "CommentEdge", node: commentNode(reply) })),
            pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
          },
        },
      };
    }

    it("carries the comments origin on the chips, the author and the sheet's rows", async () => {
      server.use(
        ...thread("u1", [
          {
            id: "c1",
            body: "First!",
            topics: [topicClaim("rust")],
            references: [referenceClaim(userTarget("u-ada", "ada"))],
          },
        ]),
      );
      renderWithProviders(<PostView postId="p1" from="saved" />);
      await openComments();
      const origin = encodeURIComponent(commentsOrigin("p1", "c1", "saved"));
      // The chip's door is the link inside its registered pill.
      expect(
        (await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.tag", "c1/rust"))).querySelector("a"),
      ).toHaveAttribute("href", `/topics/rust?from=${origin}`);
      expect(
        screen.getByTestId(byNode("postDetail.threadSheet.commentCard.authorChip", "c1")),
      ).toHaveAttribute("href", `/u/bob?from=${origin}`);

      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.counts", "c1")));
      const refs = screen
        .getAllByTestId(byNode("postDetail.refsSheet"))
        .find((element) => element.hasAttribute("open"))!;
      expect(within(refs).getByTestId(byNode("postDetail.refsSheet.tag", "rust"))).toHaveAttribute(
        "href",
        `/topics/rust?from=${origin}`,
      );
      expect(
        await within(refs).findByTestId(byNode("postDetail.refsSheet.reference", "1")),
      ).toHaveAttribute("href", `/u/ada?from=${origin}`);
    });

    it("raises the thread as it was left — its branch unfolded, the reader's place — without reading it again", async () => {
      let threadReads = 0;
      let branchReads = 0;
      let resolves = 0;
      const data = detail("u1", [
        { id: "c1", body: "First!", replyCount: 1 },
        { id: "c2", body: "Second", topics: [topicClaim("rust")] },
      ]);
      server.use(
        gqlLink.query("PostDetail", () => HttpResponse.json({ data })),
        gqlLink.query("PostComments", () => {
          threadReads += 1;
          return HttpResponse.json({ data: commentsOf(data) });
        }),
        gqlLink.query("CommentReplies", () => {
          branchReads += 1;
          return HttpResponse.json({ data: branchOf("c1", [{ id: "r1", body: "A reply" }]) });
        }),
        gqlLink.query("CommentParent", ({ variables }) => {
          resolves += 1;
          return HttpResponse.json({ data: parentOf(String(variables.id)) });
        }),
        commentReferencesRead(),
      );
      const first = renderWithProviders(<PostView postId="p1" from="feed" />);
      await openComments();
      fireEvent.click(screen.getByTestId("replies-more-c1"));
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("A reply");
      const body = screen.getByTestId("comments-sheet-body");
      body.scrollTop = 320;
      fireEvent.scroll(body);
      await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

      // The reader follows c2's tag chip out of the thread.
      fireEvent.click(
        screen.getByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.tag", "c2/rust")).querySelector("a")!,
      );
      first.unmount();
      expect(threadReads).toBe(1);
      expect(branchReads).toBe(1);

      // The tag page's arrow: the post, landed on c2, opened from the feed.
      renderWithProviders(<PostView postId="p1" from="feed" landOn="c2" />);
      const sheet = await screen.findByTestId("postDetail.threadSheet");
      expect(sheet).toHaveAttribute("open");
      // The branch still unfolded, the place kept, nothing read again.
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("A reply");
      await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
      expect(threadReads).toBe(1);
      expect(branchReads).toBe(1);
      expect(resolves).toBe(0);
      // The post's own back arrow still names where the post was opened from.
      expect(screen.getByTestId(byNode("postDetail.header.back"))).toHaveAttribute("aria-label", "Back to feed");
    });

    // ComposePick.md:3, :9: the composer carries the door it was opened from —
    // Cite in a new post on the surface its menu was opened over — and leaving
    // it returns there. From the thread, that is the thread as it was left.
    it("Cite in a new post opens the composer carrying the thread's origin and holds the thread", async () => {
      let threadReads = 0;
      const data = detail("u1", [{ id: "c1", body: "First!", replyCount: 1 }]);
      server.use(
        gqlLink.query("PostDetail", () => HttpResponse.json({ data })),
        gqlLink.query("PostComments", () => {
          threadReads += 1;
          return HttpResponse.json({ data: commentsOf(data) });
        }),
        gqlLink.query("CommentReplies", () =>
          HttpResponse.json({ data: branchOf("c1", [{ id: "r1", body: "A reply" }]) }),
        ),
        gqlLink.query("CommentParent", ({ variables }) => HttpResponse.json({ data: parentOf(String(variables.id)) })),
        commentReferencesRead(),
      );
      const first = renderWithProviders(<PostView postId="p1" from="saved" />, {
        store: storeFor("u2"),
        writeSigner: fakeWriteSigner(),
      });
      await openComments();
      fireEvent.click(screen.getByTestId("replies-more-c1"));
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("A reply");

      fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
      fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.cite"));
      const origin = commentsOrigin("p1", "c1", "saved");
      expect(routerPush).toHaveBeenLastCalledWith(`/compose?reference=c1&from=${encodeURIComponent(origin)}`);
      first.unmount();

      // The composer's leave goes where `backFor(origin)` points: the post,
      // landed on c1, opened from Saved — and the thread stands as it was left.
      renderWithProviders(<PostView postId="p1" from="saved" landOn="c1" />, {
        store: storeFor("u2"),
        writeSigner: fakeWriteSigner(),
      });
      expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
      expect(await screen.findByTestId("post-comment-r1")).toHaveTextContent("A reply");
      expect(threadReads).toBe(1);
    });

    it("spends the held thread: a later arrival opens the post as it always did", async () => {
      server.use(...thread("u1", [{ id: "c1", body: "First!", topics: [topicClaim("rust")] }]));
      const first = renderWithProviders(<PostView postId="p1" />);
      await openComments();
      fireEvent.click(
        (await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.tag", "c1/rust"))).querySelector("a")!,
      );
      first.unmount();
      // The browser's back onto the detail the thread was raised over.
      const back = renderWithProviders(<PostView postId="p1" />);
      expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
      back.unmount();
      // Opened again afterwards: the post, its thread down.
      renderWithProviders(<PostView postId="p1" />);
      await screen.findByTestId(byNode("postDetail.card.body"));
      expect(screen.getByTestId("postDetail.threadSheet")).not.toHaveAttribute("open");
    });

    it("lands on the comment when nothing is held — a reload, a link", async () => {
      server.use(
        ...thread("u1", [
          { id: "c1", body: "First!" },
          { id: "c2", body: "Second" },
        ]),
        gqlLink.query("CommentParent", ({ variables }) =>
          HttpResponse.json({ data: parentOf(String(variables.id)) }),
        ),
      );
      renderWithProviders(<PostView postId="p1" from="feed" landOn="c2" />);
      expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
      await waitFor(() => expect(screen.getByTestId("post-comment-c2")).toHaveFocus());
    });
  });

  // The post detail is one of the named surfaces (design/readme.md, "The
  // pull-down lives on every full-screen scrolling root", ruled
  // 2026-09-10) — the feed's own twin test (feed-view.test.tsx,
  // "pulling down at the top").
  describe("pulling down at the top", () => {
    function touch(type: string, clientY: number): Event {
      const event = new Event(type, { bubbles: true });
      const points = [{ clientY }];
      Object.defineProperty(event, "touches", { value: points });
      Object.defineProperty(event, "changedTouches", { value: points });
      return event;
    }

    function pull(scroller: HTMLElement, travel = PULL_THRESHOLD) {
      fireEvent(scroller, touch("touchstart", 100));
      fireEvent(scroller, touch("touchmove", 100 + travel));
      fireEvent(scroller, touch("touchend", 100 + travel));
    }

    function postIn() {
      const scroller = document.createElement("div");
      document.body.append(scroller);
      renderWithProviders(
        <ScrollHostProvider value={{ current: scroller }}>
          <PostView postId="p1" />
        </ScrollHostProvider>,
        { writeSigner: fakeWriteSigner() },
      );
      return scroller;
    }

    it("asks the server again without blanking the post already on screen", async () => {
      let reads = 0;
      server.use(
        gqlLink.query("PostDetail", () => {
          reads += 1;
          return HttpResponse.json({ data: detail("u1", []) });
        }),
      );
      const scroller = postIn();
      await screen.findByTestId(byNode("postDetail.card.title"));
      expect(reads).toBe(1);

      pull(scroller);
      await waitFor(() => expect(reads).toBe(2));
      // The already-drawn post stays — the pull is an indicator, not a
      // blank page (the shared HT-10 rule).
      expect(screen.getByTestId(byNode("postDetail.card.title"))).toBeInTheDocument();
      scroller.remove();
    });

    it("says it is asking, in its own loading line, without the nothing-loaded page", async () => {
      let reads = 0;
      server.use(
        gqlLink.query("PostDetail", () => {
          reads += 1;
          return HttpResponse.json({ data: detail("u1", []) });
        }),
      );
      const scroller = postIn();
      await screen.findByTestId(byNode("postDetail.card.title"));

      pull(scroller);
      expect(screen.getByTestId("post-refreshing")).toHaveTextContent("Loading…");
      await waitFor(() => expect(reads).toBe(2));
      expect(screen.queryByTestId("post-refreshing")).not.toBeInTheDocument();
      scroller.remove();
    });

    it("takes a short tug for what it is — a scroll, not an ask", async () => {
      let reads = 0;
      server.use(
        gqlLink.query("PostDetail", () => {
          reads += 1;
          return HttpResponse.json({ data: detail("u1", []) });
        }),
      );
      const scroller = postIn();
      await screen.findByTestId(byNode("postDetail.card.title"));

      pull(scroller, PULL_THRESHOLD - 1);
      await waitFor(() => expect(reads).toBe(1));
      scroller.remove();
    });

    it("ignores a pull that starts anywhere but the top", async () => {
      let reads = 0;
      server.use(
        gqlLink.query("PostDetail", () => {
          reads += 1;
          return HttpResponse.json({ data: detail("u1", []) });
        }),
      );
      const scroller = postIn();
      await screen.findByTestId(byNode("postDetail.card.title"));

      scroller.scrollTop = 900;
      pull(scroller);
      await waitFor(() => expect(reads).toBe(1));
      scroller.remove();
    });
  });
});

// Slice 2.4. Named apart from the topics suites above: the reference row
// and the tag row are siblings on this screen.
describe("PostView — references", () => {
  beforeEach(() => {
    window.localStorage.clear();
    // THE REVEAL IS A SESSION, A SUITE IS MANY SESSIONS (`reveal.ts`): this
    // describe is its own top-level suite, sibling to `PostView` above, so
    // it needs its own reset — a reveal one of its tests clicks would
    // otherwise stand for every later test sharing the fixture's post id
    // and sensitive signature (`the gallery`, below).
    forgetReveals();
  });

  function referenceWrites(count: number) {
    return Array.from({ length: count }, (_, i) => ({
      __typename: "PreparedWrite",
      id: `r${i}`,
      family: "REFERENCE",
      canonicalProposal: "cHJvcG9zYWw=",
      gcAfterEpochs: 8,
    }));
  }

  // A CARD NEVER LISTS ITS REFERENCES INLINE (design/readme.md, "Reference
  // rows and signed pairs — 2026-08-28"):
  // the count is on the topics line, and the full set — with each claim's
  // pair — is the topics-and-references sheet's, which is not drawn yet.
  it("states the post's references as a count, never as chips", async () => {
    server.use(
      ...threadFrom(() => detail("u1", [], undefined, false, [], [
            referenceClaim(userTarget("u-ada", "ada"), 0.4, -0.2),
            referenceClaim(postTarget("p-quoted", "On folding")),
          ])),
    );
    renderWithProviders(<PostView postId="p1" />);

    expect(await screen.findByTestId(byNode("postDetail.card.tagsLine.counts"))).toHaveTextContent("· 2 references");
    expect(screen.queryByTestId("post-reference-l1-u-ada-link")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-references-reveal")).not.toBeInTheDocument();
  });

  it("counts a comment's own references the same way", async () => {
    server.use(
      ...threadFrom(() => detail("u1", [
            {
              id: "c1",
              body: "First!",
              references: [referenceClaim(userTarget("u-ada", "ada"))],
            },
          ])),
    );
    renderWithProviders(<PostView postId="p1" />);
    await openComments();
    expect(
      await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.counts", "c1")),
    ).toHaveTextContent("· 1 reference");
    expect(screen.queryByTestId("comment-c1-reference-l1-u-ada-link")).not.toBeInTheDocument();
  });

  // CommentRefsSheet.md:3, :5, :7, :13 — the comment's counts raise ITS sheet
  // over the thread, stacked, the thread still up beneath; every signed tag
  // and reference of the comment is a row; closing it leaves the thread.
  it("raises a comment's tags-and-references sheet over the thread from its counts", async () => {
    server.use(
      ...threadFrom(() =>
        detail("u1", [
          {
            id: "c1",
            body: "First!",
            topics: [topicClaim("alpha"), topicClaim("beta"), topicClaim("gamma", 0.1, 1)],
            references: [referenceClaim(userTarget("u-ada", "ada"), 0.4, -0.2)],
          },
        ]),
      ),
    );
    renderWithProviders(<PostView postId="p1" />);
    await openComments();
    fireEvent.click(
      await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.tagsLine.counts", "c1")),
    );

    // Registered as the detail's `postDetail.refsSheet` (CommentRefsSheet.md:3).
    const registered = screen
      .getAllByTestId(byNode("postDetail.refsSheet"))
      .filter((element) => element.hasAttribute("open"));
    expect(registered).toHaveLength(1);
    const refs = registered[0]!;
    // A sheet over a sheet: the next tonal rung, no second scrim.
    expect(refs.className).toContain("bg-surface-container-highest");
    expect(within(refs).getByTestId(byNode("postDetail.refsSheet.title"))).toHaveTextContent(
      "Tags & references",
    );
    for (const name of ["alpha", "beta", "gamma"]) {
      expect(within(refs).getByTestId(byNode("postDetail.refsSheet.tag", name))).toBeInTheDocument();
    }
    // The comment's citation, read by id as the sheet rose (`CommentReferences`).
    expect(
      await within(refs).findByTestId(byNode("postDetail.refsSheet.reference", "1")),
    ).toHaveTextContent("ada");
    // The thread stands beneath.
    expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");

    // The reader's close (Escape, the scrim, the pull all end in the dialog's `close`).
    act(() => (refs as HTMLDialogElement).close());
    await waitFor(() =>
      expect(
        screen.getAllByTestId(byNode("postDetail.refsSheet")).filter((element) => element.hasAttribute("open")),
      ).toHaveLength(0),
    );
    expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");
  });

  // CITING RIDES THE MENU on every content (`_shared.jsx:165-175`), post and
  // comment alike — it opens the composer with the node already drafted as a
  // chip. The word is the menu's own: `Cite in a new post`.
  it("sends the composer the node the menu's cite row was opened on", async () => {
    server.use(
      ...thread("u2", [{ id: "c1", body: "First!" }]),
    );
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("u1") });
    await openComments();
    await screen.findByTestId(byNode("postDetail.card.body"));

    fireEvent.click(screen.getByTestId(byNode("postDetail.header.menu")));
    fireEvent.click(screen.getByTestId("postDetail.menuSheet.cite"));
    expect(routerPush).toHaveBeenCalledWith("/compose?reference=p1");

    fireEvent.click(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.menu", "c1")));
    fireEvent.click(within(screen.getByTestId("comment-menu-c1-sheet-body")).getByTestId("postDetail.menuSheet.cite"));
    // From the thread, the composer also carries the thread it was opened over
    // (ComposePick.md:3).
    expect(routerPush).toHaveBeenCalledWith(
      `/compose?reference=c1&from=${encodeURIComponent(commentsOrigin("p1", "c1"))}`,
    );
  });

  it("counts a comment's withdrawal at its served cost before anything is prepared", async () => {
    let withdrawalInput: Record<string, unknown> | undefined;
    server.use(
      ...threadFrom(() => detail("u2", [
            {
              id: "c1",
              body: "First!",
              authorId: "u1",
              references: [referenceClaim(userTarget("u-ada", "ada"), 1, 1, false, 2)],
            },
          ])),
      gqlLink.mutation("PrepareReferenceWithdrawal", ({ variables }) => {
        withdrawalInput = variables;
        return HttpResponse.json({
          data: {
            prepareReferenceWithdrawal: {
              __typename: "PreparePayload",
              writes: referenceWrites(2),
              userErrors: [],
            },
          },
        });
      }),
    );
    const signer = fakeWriteSigner();
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
      store: storeFor("u1"),
      writeSigner: signer,
    });
    await openComments();

    await editFromMenu("c1");
    // The edit opens once its citations are read by id (`CommentReferences`).
    fireEvent.click(await screen.findByTestId("commentEdit.references.stagedReference.remove"));
    // The foot counts the withdrawal's counter-records, served by the claim,
    // and nothing is staged while the reader reads it.
    expect(screen.getByTestId("commentEdit.acts.line")).toHaveTextContent(
      "You're signing 2 things",
    );
    expect(screen.getByText(/Withdrawn:/)).toBeInTheDocument();
    expect(withdrawalInput).toBeUndefined();
    expect(signer.signStaged).not.toHaveBeenCalled();

    await signCommentEdit();
    await waitFor(() => expect(signer.signStaged).toHaveBeenCalledTimes(2));
    // The withdrawal names the L2 id, never the claim's L1 identifier.
    expect((withdrawalInput as { input: { target: string } }).input.target).toBe("u-ada");
  });

  it("stages nothing for an untouched reference section on a comment edit", async () => {
    server.use(
      ...threadFrom(() => detail("u2", [
            {
              id: "c1",
              body: "First!",
              authorId: "u1",
              references: [referenceClaim(userTarget("u-ada", "ada"))],
            },
          ])),
    );
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("u1") });
    await openComments();
    await editFromMenu("c1");
    expect(await screen.findByTestId("commentEdit.acts.line")).toHaveTextContent(
      "Nothing to sign yet",
    );
    expect(screen.getByTestId("commentEdit.references.stagedReference")).toHaveTextContent("@ada");
  });

  // The gallery on the read side: what a media post looks like when the body
  // is pictures, what happens when the bytes are gone, and what the veil
  // covers.
  describe("the gallery", () => {
    const picture = (id: string, altText: string | null, status = "NORMAL") => ({
      __typename: "MediaAttachment",
      id,
      url: `https://media.test/${id}.webp`,
      altText,
      status,
      mimeType: "image/webp",
      options: { __typename: "MediaOptions", aspectRatio: "4:5", durationMs: null },
      coverMedia: null,
    });

    const clip = (id: string, status = "NORMAL") => ({
      __typename: "MediaAttachment",
      id,
      url: `https://media.test/${id}.mp4`,
      altText: null,
      status,
      mimeType: "video/mp4",
      options: { __typename: "MediaOptions", aspectRatio: "16:9", durationMs: 41_000 },
      coverMedia: null,
    });

    const withBody = (body: Parameters<typeof detail>[6]) =>
      thread("u1", [], undefined, false, [], [], body);

    // A VIDEO POST'S DETAIL IS ITS OWN BOARD (`screens/PostDetailVideo.jsx`):
    // the clip STANDS ABOVE THE CARD, not inside it, flush on it and in the
    // page's flow (ruling 100), and it wears the full transport. A post of
    // pictures keeps the gallery in its body.
    describe("a video post", () => {
      it("stands the clip above the card, flush on it as one block, and leaves the card without it (PostDetailVideo.md:3)", async () => {
        server.use(...withBody({ content: null, attachments: [clip("m1")] }));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        const above = await screen.findByTestId("post-detail-clip");
        const card = screen.getByTestId(byNode("postDetail.card"));
        expect(card).not.toContainElement(above);
        // ABOVE it, which is the whole of why the author chip leads the card
        // rather than the screen.
        expect(above.compareDocumentPosition(card)).toBe(
          Node.DOCUMENT_POSITION_FOLLOWING,
        );
        // FLUSH ON IT: the clip and the card share one block, so the page's
        // stack gap never falls between them (`DetailClip.prompt.md:15`).
        const block = card.parentElement!;
        expect(block).toContainElement(above);
        expect(block.className).not.toMatch(/\bgap-/);
        // IN THE PAGE'S FLOW: nothing holds it on screen (PostDetailVideo.md:5).
        expect(above.className).not.toMatch(/\b(sticky|fixed)\b/);
        expect(block.className).not.toMatch(/\b(sticky|fixed)\b/);
        expect(screen.queryByTestId(byNode("postDetail.card.media"))).not.toBeInTheDocument();
        // The title still leads the card: it titles the thing.
        expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
      });

      it("gives the detail clip the transport, not the disc", async () => {
        server.use(...withBody({ content: null, attachments: [clip("m1")] }));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        await screen.findByTestId("post-detail-clip");
        expect(screen.getByTestId("post-detail-clip-media-transport")).toBeInTheDocument();
        expect(screen.queryByTestId("post-detail-clip-media-sound")).toBeNull();
        // An unmarked post raises no veil over its clip.
        expect(screen.queryByTestId("post-detail-clip-veil")).toBeNull();
      });

      // THE DETAIL'S HEADER PINS (design/readme.md §4, "Browse collapses, task
      // pins"; restated by the clip detail rulings): the clip and the card
      // scroll under a bar that rides the page's edge.
      it("pins the detail's header above the clip that scrolls under it", async () => {
        server.use(...withBody({ content: null, attachments: [clip("m1")] }));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        const above = await screen.findByTestId("post-detail-clip");
        const bar = screen.getByTestId("post-header-bar");
        expect(bar.className).toMatch(/\bsticky\b/);
        expect(bar.className).toMatch(/\btop-0\b/);
        expect(bar).toContainElement(screen.getByTestId(byNode("postDetail.header")));
        expect(bar.compareDocumentPosition(above)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      });

      // ONE CLIP SHOWN BIGGER (PostDetailVideo.md:57–61, ViewerVideo.md:7):
      // the page hands its detail clip to the viewer and takes it back.
      it("hands the detail clip to the viewer at its frame, and takes it back at the viewer's", async () => {
        // The page's count read lands inside this test, never after it.
        let counted = false;
        server.use(
          ...withBody({ content: null, attachments: [clip("m1")] }),
          citingRecords([], () => {
            counted = true;
          }),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        await screen.findByTestId("post-detail-clip");
        await waitFor(() => expect(counted).toBe(true));
        const element = screen.getByTestId("post-detail-clip-media") as HTMLVideoElement;
        // The open started it: no share of the screen was ever reported
        // (PostDetailVideo.md:7). Its registration is the open, so waiting
        // for the stage to watch it is waiting for the open.
        await whenObserved(element);
        expect(element.paused).toBe(false);
        element.currentTime = 6;

        fireEvent.click(screen.getByTestId("post-detail-clip-media-transport-fullscreen"));
        const viewer = screen.getByTestId("post-media-viewer-video") as HTMLVideoElement;
        // The clip's one element moves into the viewer, so nothing of the
        // detail clip plays behind it (PostDetailVideo.md:57); the viewer
        // stands where it stood, playing (ViewerVideo.md:7, N1).
        expect(viewer).toBe(element);
        expect(screen.queryByTestId("post-detail-clip-media")).toBeNull();
        expect(viewer.currentTime).toBe(6);
        expect(viewer.paused).toBe(false);

        viewer.currentTime = 15;
        fireEvent.click(screen.getByTestId("post-media-viewer-close"));
        // Plays on from the viewer's position (PostDetailVideo.md:59).
        expect(screen.queryByTestId("post-media-viewer")).toBeNull();
        expect(element.currentTime).toBe(15);
        expect(element.paused).toBe(false);
      });

      // The App Router unmounts the page another one is opened over, and mounts
      // it anew on the way back (PostDetailVideo.md:45, :47).
      it.each([
        ["the reader had paused stands paused", true],
        ["that was playing resumes", false],
      ])("back from a page opened over the post, a clip %s", async (_, paused) => {
        server.use(...withBody({ content: null, attachments: [clip("m1")] }));
        function Routes() {
          const [away, setAway] = useState(false);
          return (
            <>
              <button data-testid="navigate" onClick={() => setAway(!away)} />
              {away ? <p>A profile.</p> : <PostView postId="p1" />}
            </>
          );
        }
        renderWithProviders(<Routes />, { writeSigner: fakeWriteSigner() });
        const media = async () => {
          const element = (await screen.findByTestId("post-detail-clip-media")) as HTMLVideoElement;
          await whenObserved(element);
          return element;
        };
        expect((await media()).paused).toBe(false);
        if (paused) fireEvent.click(screen.getByTestId("post-detail-clip-media-transport-play"));

        fireEvent.click(screen.getByTestId("navigate"));
        expect(screen.queryByTestId("post-detail-clip-media")).toBeNull();
        fireEvent.click(screen.getByTestId("navigate"));
        expect((await media()).paused).toBe(paused);
      });

      // THE DETAIL CLIP'S VEIL FACE (jakob 2026-09-24): a sensitive video
      // post's clip veils IN PLACE — never demoted into the card — and ONE
      // scope spans the clip and the card body, sharing the post's own
      // reveal (`reveal.ts`) the way the card's own `BodyRegion` already
      // does.
      it("veils the detail clip in place, mounted but wearing no transport or sound disc", async () => {
        server.use(
          ...withBody({
            description: "One rubbing includes a dead seabird.",
            attachments: [clip("m1")],
            attachmentsStatus: "SENSITIVE",
          }),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        await screen.findByTestId("post-detail-clip-veil");
        // Still mounted under the veil, the same contract `BodyVeil` keeps
        // for every other veiled body — revealing must move nothing.
        expect(screen.getByTestId("post-detail-clip")).toBeInTheDocument();
        // Nothing plays beneath a veil (backlog item 103): no transport bar
        // to operate and no sound disc for a clip that cannot claim playback.
        expect(screen.queryByTestId("post-detail-clip-media-transport")).toBeNull();
        expect(screen.queryByTestId("post-detail-clip-media-sound")).toBeNull();
        // The card's own body veils too — the same post, one sensitive state.
        expect(screen.getByTestId("post-veil")).toBeInTheDocument();
      });

      // THE SOURCE LINE RIDES THE CLIP'S FACE, ONCE PER POST (LadderStates.md,
      // round 26): the card's words beneath blur in place with their Show and
      // leave the line to the clip.
      it("names whose mark it is on the clip's face alone, the card's words wearing only Show", async () => {
        server.use(
          ...withBody({
            description: "One rubbing includes a dead seabird.",
            attachments: [clip("m1")],
            attachmentsStatus: "SENSITIVE",
          }),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        await screen.findByTestId("post-detail-clip-veil");
        expect(screen.getByTestId("post-detail-clip-veil-source")).toHaveTextContent("The platform's verdict");
        expect(screen.queryByTestId("post-veil-source")).toBeNull();
        expect(within(screen.getByTestId("post-veil")).getByRole("button", { name: "Show" })).toBeInTheDocument();
      });

      it("a sensitive comment wears the compact face, naming whose mark it is (CommentCard.jsx)", async () => {
        server.use(...thread("u1", [{ id: "c1", body: "Marked words", attachmentsStatus: "SENSITIVE" }]));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        const block = await screen.findByTestId("comment-c1-veil-reveal");
        expect(block).toHaveAccessibleName("Sensitive — tap to view. The platform's verdict");
        expect(screen.getByTestId("comment-c1-veil-source")).toHaveTextContent("The platform's verdict");
      });

      it("answers one reveal for the detail clip and the card together", async () => {
        server.use(
          ...withBody({
            description: "One rubbing includes a dead seabird.",
            attachments: [clip("m1")],
            attachmentsStatus: "SENSITIVE",
          }),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        const veil = await screen.findByTestId("post-detail-clip-veil");
        fireEvent.click(within(veil).getByRole("button"));

        // The one tap on the clip's own face lifted the card's veil too. The
        // reveal lands as a store update re-rendering two surfaces, which
        // under load can commit a beat after the click returns — so it is
        // waited for rather than read the instant the tap is dispatched.
        await waitFor(() => {
          expect(screen.queryByTestId("post-detail-clip-veil")).toBeNull();
          expect(screen.queryByTestId("post-veil")).toBeNull();
        });
        expect(screen.getByTestId(byNode("postDetail.card.description"))).toHaveTextContent(
          "One rubbing includes a dead seabird.",
        );
        // Revealed, the clip stands with its ladder's second rung back.
        expect(await screen.findByTestId("post-detail-clip-media-transport")).toBeInTheDocument();
      });

      it("leaves a post of pictures exactly where it was", async () => {
        server.use(...withBody({ content: null, attachments: [picture("m1", null)] }));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        expect(await screen.findByTestId(byNode("postDetail.card.media"))).toBeInTheDocument();
        expect(screen.queryByTestId("post-detail-clip")).toBeNull();
      });

      // REDACTION IS RECORD-GRANULAR: a removed clip removes the payload, so
      // the card is the skeleton and there is no clip left to stand above it.
      it("raises no clip when the clip was removed", async () => {
        server.use(
          ...withBody({
            content: null,
            attachments: [clip("m1", "REDACTED")],
          }),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

        expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
        expect(screen.queryByTestId("post-detail-clip")).toBeNull();
      });
    });

    it("renders a media post's gallery and no words body", async () => {
      server.use(
        ...withBody({
          content: null,
          description: "Rubbings from three weekends.",
          attachments: [picture("m1", "paper against the salt crust"), picture("m2", null)],
        }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

      expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
      expect(screen.getByTestId(byNode("postDetail.card.media"))).toBeInTheDocument();
      // The XOR: a media post has no words half at all.
      expect(screen.queryByTestId(byNode("postDetail.card.body"))).not.toBeInTheDocument();
      // The described picture reads as its description; the undescribed one is
      // decorative rather than announced as "image".
      expect(screen.getByAltText("paper against the salt crust")).toBeInTheDocument();
    });

    // REDACTION IS RECORD-GRANULAR: the payload goes at once — title, body,
    // description, media and the license together — and what is left is the
    // skeleton, which is the point.
    it("shows the Removed mark in place of the whole payload", async () => {
      server.use(
        ...withBody({
          content: null,
          attachments: [picture("m1", null, "REDACTED")],
          attachmentsStatus: "REDACTED",
        }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

      const mark = await screen.findByTestId(byNode("postDetail.card.removalMark"));
      expect(mark).toHaveTextContent("Removed by its author");
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.card.title"))).not.toBeInTheDocument();
      expect(screen.queryByTestId(byNode("postDetail.card.media"))).not.toBeInTheDocument();
      // The license rode the payload, so a redacted record has none to show.
      expect(screen.queryByTestId("post-license-terms")).not.toBeInTheDocument();
      // RemovedOther.md:5 — the header keeps its ⋮ (its rows: "the removed
      // detail's header menu" below).
      expect(screen.getByTestId(byNode("postDetail.header.menu"))).toBeInTheDocument();
      // What survives: the author, the timestamp, and the stance a reader can
      // still take, beside the count that proves nothing was quietly deleted.
      expect(screen.getByTestId(byNode("postDetail.card.authorChip"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.timestamp"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.stance.anchor"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toBeInTheDocument();
    });

    it("names a platform removal differently from an author's own", async () => {
      server.use(
        ...withBody({
          content: null,
          attachments: [picture("m1", null, "REDACTED")],
          attachmentsStatus: "REDACTED",
          moderationStatus: "ILLEGAL",
        }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

      expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toHaveTextContent(
        "Removed under the platform's rules",
      );
    });

    it("veils the body as one and leaves the title readable", async () => {
      server.use(
        ...withBody({
          description: "Rubbings from three weekends.",
          attachments: [picture("m1", null)],
          attachmentsStatus: "SENSITIVE",
        }),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

      // The title is outside the veil, so the choice to look is informed.
      expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
      const veil = screen.getByTestId("post-veil");
      expect(veil).toBeInTheDocument();
      // One reveal answers for the whole body — the media and the words
      // beside it, which on a media post are the description (the XOR).
      fireEvent.click(within(veil).getByRole("button"));
      expect(screen.getByTestId(byNode("postDetail.card.media"))).toBeInTheDocument();
      expect(screen.getByTestId(byNode("postDetail.card.description"))).toHaveTextContent(
        "Rubbings from three weekends.",
      );
    });

    it("renders a comment's picture beside its words, which a comment keeps", async () => {
      server.use(
        ...threadFrom(() => detail("u1", [
              { id: "c1", body: "Look at this", attachments: [picture("mc", "a salt flat")] },
            ])),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();

      expect(await screen.findByTestId("post-comment-c1")).toHaveTextContent("Look at this");
      expect(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media", "c1"))).toBeInTheDocument();
      expect(screen.getByAltText("a salt flat")).toBeInTheDocument();
    });

    // ReplyMedia (round 60, seam 392 point 3): a thread comment's media
    // registers under `postDetail` — the card's `media`, each picture its
    // `frame` keyed `<comment id>/<position>`, a clip's sound its frame's
    // `soundDisc`, a gallery's `dots`. The board draws @tobias's clip comment
    // and @sol's two-picture comment; every media path it registers stands.
    it("a_thread_comments_media_wears_ReplyMedias_registered_nodes", async () => {
      const clip = {
        ...picture("mv", null),
        url: "https://media.test/mv.mp4",
        mimeType: "video/mp4",
        options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 12_000 },
      };
      server.use(
        ...threadFrom(() =>
          detail("u1", [
            { id: "clip", body: "Listen", attachments: [clip] },
            { id: "pair", body: "Two", attachments: [picture("ma", "first"), picture("mb", "second")] },
          ]),
        ),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();
      await screen.findByTestId("post-comment-pair");
      const keys = (path: string) => screen.queryAllByTestId(path).map((element) => element.getAttribute("data-testid-key"));
      expect(keys("postDetail.threadSheet.commentCard.media")).toEqual(["clip", "pair"]);
      expect(keys("postDetail.threadSheet.commentCard.media.frame")).toEqual(["clip/1", "pair/1", "pair/2"]);
      expect(keys("postDetail.threadSheet.commentCard.media.frame.soundDisc")).toEqual(["clip/1"]);
      expect(keys("postDetail.threadSheet.commentCard.media.dots")).toEqual(["pair"]);
      // Each part inside its own card.
      const pair = screen.getByTestId(byNode("postDetail.threadSheet.commentCard", "pair"));
      expect(within(pair).getByTestId(byNode("postDetail.threadSheet.commentCard.media.dots", "pair"))).toBeInTheDocument();
    });

    // B4: design/readme.md states the rule for every comment attachment, not
    // only a video or a multi-picture set — "Square is the comment scale's
    // shape, and a comment's pictures and clips alike fill it". A single
    // picture used to keep its own (here, tall) shape and letterbox instead.
    it("fills a lone comment picture into the square frame, whatever its own shape", async () => {
      const tallPicture = {
        ...picture("mc", "a salt flat"),
        options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: null },
      };
      server.use(
        ...threadFrom(() => detail("u1", [{ id: "c1", body: "Look at this", attachments: [tallPicture] }])),
      );
      renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
      await openComments();

      await screen.findByTestId("post-comment-c1");
      const frame = screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/1"));
      expect(frame.style.aspectRatio).toBe("1 / 1");
      // Filled (`cover`), not letterboxed (`contain`) — a 9:16 source would
      // otherwise fit whole inside the square with bars at the sides.
      expect(within(frame).getByAltText("a salt flat")).toHaveStyle({ objectFit: "cover" });
    });

    // THE SQUARE STANDS WHOLE (jakob 2026-11-18, W48: "the image/clip should
    // be square … why is there a cap on how high it can be?"): a comment's
    // frame is a square at the column's width with no height cap — one
    // picture, several, a clip — and the veil and the removed mark keep
    // working over it.
    describe("a_comments_media_is_a_square_at_the_columns_width_with_no_height_cap", () => {
      const square = (frame: HTMLElement) => {
        expect(frame.style.aspectRatio).toBe("1 / 1");
        expect(frame.style.maxHeight).toBe("");
      };

      it("one picture", async () => {
        server.use(...threadFrom(() => detail("u1", [{ id: "c1", body: "One", attachments: [picture("mc", "a salt flat")] }])));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        await screen.findByTestId("post-comment-c1");
        square(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/1")));
      });

      it("several pictures, every page", async () => {
        server.use(
          ...threadFrom(() =>
            detail("u1", [{ id: "c1", body: "Two", attachments: [picture("ma", "first"), picture("mb", "second")] }]),
          ),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        await screen.findByTestId("post-comment-c1");
        square(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/1")));
        square(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/2")));
      });

      it("a clip, its poster inside the same square", async () => {
        const tallClip = {
          ...picture("mv", null),
          url: "https://media.test/mv.mp4",
          mimeType: "video/mp4",
          options: { __typename: "MediaOptions", aspectRatio: "9:16", durationMs: 12_000 },
        };
        server.use(...threadFrom(() => detail("u1", [{ id: "c1", body: "Clip", attachments: [tallClip] }])));
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        await screen.findByTestId("post-comment-c1");
        square(screen.getByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/1")));
      });

      it("a sensitive comment, revealed, shows the same square", async () => {
        server.use(
          ...threadFrom(() =>
            detail("u1", [
              { id: "c1", body: "Marked", attachments: [picture("mc", "a salt flat")], attachmentsStatus: "SENSITIVE" },
            ]),
          ),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        fireEvent.click(await screen.findByTestId("comment-c1-veil-reveal"));
        square(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.media.frame", "c1/1")));
      });

      it("a removed comment keeps its mark, and no frame stands", async () => {
        server.use(
          ...threadFrom(() =>
            detail("u1", [
              { id: "c1", body: "Gone", attachments: [picture("mc", null, "REDACTED")], attachmentsStatus: "REDACTED" },
            ]),
          ),
        );
        renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
        await openComments();
        expect(await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1"))).toBeInTheDocument();
        expect(screen.queryByTestId("postDetail.threadSheet.commentCard.media.frame")).toBeNull();
      });
    });
  });
});

// OPENED FROM THE FEED (jakob 2026-10-09): the post the reader just tapped is
// already in the cache, so the page paints it at once and the detail read lands
// over it. A post the cache does not hold whole loads exactly as before.
describe("PostView — opened from the feed", () => {
  beforeEach(() => {
    window.localStorage.clear();
    forgetReveals();
  });

  /** The card the feed drew: the detail fixture's post with the feed's count. */
  function feedNode(data: PostPayload, totalCount: number) {
    return {
      ...data.post,
      comments: { __typename: "CommentConnection", totalCount },
    };
  }

  /** A cache holding what the feed's own read wrote. */
  function feedCache(...nodes: Record<string, unknown>[]) {
    const cache = new InMemoryCache();
    cache.writeQuery({
      query: FeedDocument,
      variables: {
        orderedIds: nodes.map((node) => String(node.id)),
        first: nodes.length,
        includePending: true,
      },
      data: {
        feed: {
          __typename: "FeedConnection",
          edges: nodes.map((node) => ({ __typename: "FeedEdge", node })),
        },
      } as unknown as FeedQuery,
    });
    return cache;
  }

  /**
   * The detail read, held until the test lets it land — so the page can be
   * measured BEFORE its read answers. Every test releases it and waits for it
   * to land inside its own body: nothing is left in flight for the next.
   */
  function heldDetail(answer: () => Response) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = 0;
    return {
      release,
      asked: () => asked,
      handler: gqlLink.query("PostDetail", async () => {
        asked += 1;
        await held;
        return answer();
      }),
    };
  }

  /** Another version of the post: an edit, which stamps a new `updatedAt`. */
  function edited(data: PostPayload, title: string, at = "2026-08-12T12:00:00Z"): PostPayload {
    return { post: { ...data.post, title: moderated(title), updatedAt: at } };
  }

  it("paints the post the feed holds at once, with no loading page", async () => {
    const data = detail("u1", [{ id: "c1", body: "First!" }]);
    // The same version, its thread grown — so the answer's landing can be seen.
    const answer = detail("u1", [
      { id: "c1", body: "First!" },
      { id: "c2", body: "Two" },
    ]);
    const read = heldDetail(() => HttpResponse.json({ data: answer }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 1)),
    });

    // The FIRST render is the card — no read has answered yet.
    expect(screen.queryByTestId("post-loading")).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toHaveAccessibleName(
      "1 comment",
    );
    // The detail read still goes out behind the paint …
    await waitFor(() => expect(read.asked()).toBe(1));
    // … and the paint wears no refresh line while it does.
    expect(screen.queryByTestId("post-refreshing")).not.toBeInTheDocument();

    read.release();
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toHaveAccessibleName(
        "2 comments",
      ),
    );
    expect(screen.queryByTestId("post-loading")).not.toBeInTheDocument();
  });

  // CASE (a): the fresh read IS the version that was opened — same edit stamp,
  // same tags, same citations — so it is taken in silently, and what it moves
  // is the live count around the post, never the post.
  it("takes a fresh read of the same version silently, with no line", async () => {
    const fresh = detail("u1", [{ id: "c1", body: "First!" }, { id: "c2", body: "Two" }]);
    const read = heldDetail(() => HttpResponse.json({ data: fresh }));
    server.use(read.handler);
    const stale = detail("u1", [{ id: "c1", body: "First!" }]);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(stale, 1)),
    });

    read.release();
    // The count the card states is the detail read's own whole-thread count now.
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toHaveAccessibleName(
        "2 comments",
      ),
    );
    expect(screen.queryByTestId(byNode("postDetail.newerVersion"))).not.toBeInTheDocument();
  });

  it("still loads a post the cache does not hold", async () => {
    const data = detail("u1", []);
    const read = heldDetail(() => HttpResponse.json({ data }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

    expect(screen.getByTestId("post-loading")).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card"))).not.toBeInTheDocument();
    read.release();
    expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.queryByTestId("post-loading")).not.toBeInTheDocument();
  });

  // ALL OR NOTHING: a post the cache knows only in part — here only as a
  // citation's target, which carries its title and body and nothing else —
  // loads like an uncached one. Never a card with holes, never a crash.
  it("loads, rather than half-drawing, a post the cache holds only in part", async () => {
    const cache = new InMemoryCache();
    cache.writeFragment({
      id: "Post:p1",
      fragment: gql`
        fragment CitedPost on Post {
          id
          title {
            value
          }
          content {
            value
          }
        }
      `,
      data: {
        __typename: "Post",
        id: "p1",
        title: { __typename: "ModeratedText", value: "The title" },
        content: { __typename: "ModeratedText", value: "The body" },
      },
    });
    const data = detail("u1", []);
    const read = heldDetail(() => HttpResponse.json({ data }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner(), cache });

    expect(screen.getByTestId("post-loading")).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card"))).not.toBeInTheDocument();
    read.release();
    expect(await screen.findByTestId(byNode("postDetail.card.body"))).toHaveTextContent("The body");
  });

  // Over a card the reader can already see, a failed read is a failed refresh
  // (HT-10's shared rule): the card stays and the banner says so — never the
  // nothing-loaded page.
  it("keeps the cached card when its read fails, and says the refresh failed", async () => {
    const data = detail("u1", []);
    const read = heldDetail(() => HttpResponse.error());
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });

    read.release();
    expect(await screen.findByTestId(byNode("postDetail.refreshFault"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.queryByTestId("post-transport-error")).not.toBeInTheDocument();
  });

  // PostDetail.md:15 WHEN a refresh does not arrive GIVEN the post is on screen
  // -> postDetail.refreshFault stands directly above postDetail.card, reading
  // Can't reach the server — this post can't load right now. with
  // postDetail.refreshFault.retry AND postDetail.card stays readable and live under it.
  it("PostDetail:15 a failed refresh says the post's line with Retry directly above the card", async () => {
    const law = "Can't reach the server — this post can't load right now.";
    expect(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "PostDetail.md"), "utf8"),
    ).toContain(`postDetail.refreshFault stands directly above postDetail.card, reading ${law} with postDetail.refreshFault.retry`);
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, string[]> }> };
    expect(Object.keys(registry.screens.PostDetail!.nodes)).toEqual(
      expect.arrayContaining(["postDetail.refreshFault", "postDetail.refreshFault.retry"]),
    );
    const data = detail("u1", []);
    server.use(gqlLink.query("PostDetail", () => HttpResponse.error()));
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });
    const fault = await screen.findByTestId(byNode("postDetail.refreshFault"));
    expect(fault).toHaveTextContent(law);
    // The failure voice, as the feed's failed refresh says it.
    expect(within(fault).getByRole("alert").className).toContain("text-error");
    const retry = within(fault).getByTestId(byNode("postDetail.refreshFault.retry"));
    expect(retry).toHaveTextContent("Retry");
    expect(retry.className).toContain("border-outline");
    // Directly above the card: the next thing the page draws is the post.
    const card = screen.getByTestId(byNode("postDetail.card"));
    expect(fault.parentElement?.nextElementSibling?.contains(card) ?? false).toBe(true);
    expect(fault.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The card stays, and no nothing-loaded page stands in its place.
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.queryByTestId("post-transport-error")).not.toBeInTheDocument();
  });

  // PostDetail.md:17 WHEN tap postDetail.refreshFault.retry -> the post is read
  // again AND postDetail.refreshFault goes once the read arrives.
  it("PostDetail:17 Retry reads the post again; the line holds until the read arrives, and through a second failure", async () => {
    expect(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "PostDetail.md"), "utf8"),
    ).toContain("WHEN tap postDetail.refreshFault.retry -> the post is read again AND postDetail.refreshFault goes once the read arrives");
    const data = detail("u1", []);
    let asked = 0;
    let answer: "fail" | "ok" = "fail";
    let release: () => void = () => {};
    server.use(
      gqlLink.query("PostDetail", async () => {
        asked += 1;
        if (asked > 1)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return answer === "fail" ? HttpResponse.error() : HttpResponse.json({ data });
      }),
    );
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });
    await screen.findByTestId(byNode("postDetail.refreshFault"));
    // A second failure: the line stands, Retry still offered.
    fireEvent.click(screen.getByTestId(byNode("postDetail.refreshFault.retry")));
    await waitFor(() => expect(asked).toBe(2));
    expect(screen.getByTestId(byNode("postDetail.refreshFault"))).toBeInTheDocument();
    act(() => release());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByTestId(byNode("postDetail.refreshFault.retry"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    // The read arrives: the line goes.
    answer = "ok";
    fireEvent.click(screen.getByTestId(byNode("postDetail.refreshFault.retry")));
    await waitFor(() => expect(asked).toBe(3));
    expect(screen.getByTestId(byNode("postDetail.refreshFault"))).toBeInTheDocument();
    act(() => release());
    await waitFor(() => expect(screen.queryByTestId(byNode("postDetail.refreshFault"))).not.toBeInTheDocument());
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
  });

  it("turns the cached card to not-found when the post no longer resolves", async () => {
    const data = detail("u1", []);
    const read = heldDetail(() => HttpResponse.json({ data: { post: null } }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });

    expect(screen.getByTestId(byNode("postDetail.card.title"))).toBeInTheDocument();
    read.release();
    expect(await screen.findByTestId(byNode("postDetail.notFound"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card"))).not.toBeInTheDocument();
  });

  // CommentNotFound.md:3 — AND NEVER a thread opens: over a cached card, the
  // thread waits for the comment's answer, and the answer no is the screen.
  it("a_cached_card_never_raises_the_thread_of_a_comment_that_resolves_to_nothing", async () => {
    const data = detail("u1", []);
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      ...thread("u1", []),
      gqlLink.query("CommentParent", async () => {
        await answered;
        return HttpResponse.json({ data: { comment: null } });
      }),
    );
    renderWithProviders(<PostView postId="p1" landOn="gone" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toBeInTheDocument();
    expect((screen.getByTestId("postDetail.threadSheet") as HTMLDialogElement).open).toBe(false);
    answer();
    expect(await screen.findByTestId(byNode("postDetail.commentNotFound.title"))).toHaveTextContent(
      "This comment doesn't exist.",
    );
    expect(screen.queryByTestId("postDetail.threadSheet")).not.toBeInTheDocument();
  });

  // THE DETAIL CLIP MOUNTS WITH THE PAINT — which is what lets the handover
  // still (#137) begin at once rather than one read later — and the fresh
  // answer landing over it keeps the same element: nothing remounts.
  it("mounts a cached video post's clip on the first render and keeps it through the fresh answer", async () => {
    const clip = {
      __typename: "MediaAttachment",
      id: "m1",
      url: "https://media.test/m1.mp4",
      altText: null,
      status: "NORMAL",
      mimeType: "video/mp4",
      options: { __typename: "MediaOptions", aspectRatio: "16:9", durationMs: 41_000 },
      coverMedia: null,
      coverTaken: false,
    };
    const data = detail("u1", [], undefined, false, [], [], { content: null, attachments: [clip] });
    const read = heldDetail(() => HttpResponse.json({ data }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      // The feed drew it before its thread grew, so the answer's landing shows.
      cache: feedCache(feedNode(data, 3)),
    });

    const media = screen.getByTestId("post-detail-clip-media");
    read.release();
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toHaveAccessibleName(
        "0 comments",
      ),
    );
    expect(screen.getByTestId("post-detail-clip-media")).toBe(media);
  });

  // ---- FC-7b · THE DETAIL HOLDS WHAT WAS OPENED (PostDetail.md:5-13) ---------

  const LINE = /^Edited since you opened it$/;
  const line = () => screen.queryByTestId(byNode("postDetail.newerVersion"));

  /** The reader's own pull, from the top (the "pulling down at the top" suite's gesture). */
  function pullDown(scroller: HTMLElement) {
    const touch = (type: string, clientY: number) => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, "touches", { value: [{ clientY }] });
      Object.defineProperty(event, "changedTouches", { value: [{ clientY }] });
      return event;
    };
    fireEvent(scroller, touch("touchstart", 100));
    fireEvent(scroller, touch("touchmove", 100 + PULL_THRESHOLD));
    fireEvent(scroller, touch("touchend", 100 + PULL_THRESHOLD));
  }

  /** Opens the detail on the feed's card and lets the fresh read land. */
  async function openOnto(painted: PostPayload, fresh: PostPayload, count = 0) {
    const read = heldDetail(() => HttpResponse.json({ data: fresh }));
    server.use(read.handler);
    const view = renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(painted, count)),
    });
    read.release();
    await waitFor(() => expect(read.asked()).toBe(1));
    return view;
  }

  it("an edit found on refresh holds the snapshot and offers the new version", async () => {
    const data = detail("u1", []);
    await openOnto(data, edited(data, "Edited title"));

    expect(await screen.findByTestId(byNode("postDetail.newerVersion"))).toBeInTheDocument();
    // AND NEVER postDetail.card changes (PostDetail.md:7).
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
    expect(screen.getByTestId(byNode("postDetail.card.title"))).not.toHaveTextContent("Edited title");
  });

  it("the newer version line reads Edited since you opened it", async () => {
    const data = detail("u1", []);
    await openOnto(data, edited(data, "Edited title"));

    const shown = await screen.findByTestId(byNode("postDetail.newerVersion"));
    expect(shown).toHaveTextContent(LINE, { normalizeWhitespace: false });
    // An offer the reader acts on, announced politely — news, not a fault.
    expect(shown.tagName).toBe("BUTTON");
    expect(shown.closest('[role="status"]')).toHaveAttribute("aria-live", "polite");
  });

  it("a tag or citation change raises the same line in the same words", async () => {
    const data = detail("u1", [], undefined, false, [topicClaim("rust")]);
    // No new edit stamp: a tag is an act of its own on L1, and it still counts.
    const retagged = detail("u1", [], undefined, false, [topicClaim("rust"), topicClaim("wasm")]);
    const { unmount } = await openOnto(data, retagged);

    expect(await screen.findByTestId(byNode("postDetail.newerVersion"))).toHaveTextContent(LINE);
    expect(screen.queryByTestId(byNode("postDetail.card.tagsLine.tag", "p1/wasm"))).not.toBeInTheDocument();
    unmount();

    const cited = detail("u1", [], undefined, false, [], [referenceClaim(userTarget("u-ada", "ada"))]);
    await openOnto(detail("u1", []), cited);
    expect(await screen.findByTestId(byNode("postDetail.newerVersion"))).toHaveTextContent(LINE);
    // The opened post cited nothing, so its card still draws no line at all.
    expect(screen.queryByTestId(byNode("postDetail.card.tagsLine.counts"))).not.toBeInTheDocument();
  });

  it("the newer version line stands in flow and is never pinned", async () => {
    const data = detail("u1", []);
    await openOnto(data, edited(data, "Edited title"));

    const shown = await screen.findByTestId(byNode("postDetail.newerVersion"));
    // Not in the header that pins, and nothing between it and the page pins.
    expect(screen.getByTestId("post-header-bar")).not.toContainElement(shown);
    for (let at: HTMLElement | null = shown; at !== null; at = at.parentElement) {
      expect(at.className).not.toMatch(/\b(sticky|fixed)\b/);
    }
    // Between the header and the post, in the card's own edge-to-edge block:
    // full width, and the row itself is the 48px target.
    const card = screen.getByTestId(byNode("postDetail.card"));
    expect(shown.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The block bleeds nowhere: the page itself holds no gutter (the header
    // owns its own), so the line and the card meet the screen edge as one.
    expect(shown.parentElement?.parentElement).toContainElement(card);
    expect(shown.closest(".px-6")).toBeNull();
    expect(shown).toHaveClass("w-full");
    expect(shown.style.minHeight).toBe("var(--touch-target-min)");
  });

  it("tapping the line swaps the newest post tags and citations in place", async () => {
    const data = detail("u1", [], undefined, false, [topicClaim("rust")]);
    const newest = edited(
      detail("u1", [], undefined, false, [topicClaim("rust"), topicClaim("wasm")], [
        referenceClaim(userTarget("u-ada", "ada")),
      ]),
      "Edited title",
    );
    await openOnto(data, newest);
    const card = screen.getByTestId(byNode("postDetail.card"));

    fireEvent.click(await screen.findByTestId(byNode("postDetail.newerVersion")));

    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("Edited title");
    expect(screen.getByTestId(byNode("postDetail.card.tagsLine.tag", "p1/wasm"))).toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.card.tagsLine.counts"))).toHaveTextContent("1 reference");
    // In place: the same card, swapped, and the line gone.
    expect(screen.getByTestId(byNode("postDetail.card"))).toBe(card);
    expect(line()).not.toBeInTheDocument();
  });

  // THE THREAD IS NOT HELD: the freeze governs the post, and the thread is the
  // sheet's own read — so the count that raises it is the freshest read's.
  it("counts the thread from the freshest read while the post itself is held", async () => {
    const data = detail("u1", []);
    const fresh = edited(detail("u1", [{ id: "c1", body: "First!" }]), "Edited title");
    await openOnto(data, fresh);

    await screen.findByTestId(byNode("postDetail.newerVersion"));
    expect(screen.getByTestId(byNode("postDetail.card.actionRow.comments"))).toHaveAccessibleName(
      "1 comment",
    );
    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("The title");
  });

  // CASE (c): with nothing painted there is no opened version to hold.
  it("paints an edited post it never held, with no line", async () => {
    const data = detail("u1", []);
    const read = heldDetail(() => HttpResponse.json({ data: edited(data, "Edited title") }));
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });

    read.release();
    expect(await screen.findByTestId(byNode("postDetail.card.title"))).toHaveTextContent("Edited title");
    expect(line()).not.toBeInTheDocument();
  });

  // THE PULL IS THE READER ASKING FOR THE NEWEST (PostDetail.md:5, "until the
  // reader asks for the newest"): it lands over the opened version, line or no.
  it("lands the reader's own pull over the held version and takes the line down", async () => {
    const data = detail("u1", []);
    const first = edited(data, "Edited title");
    const second = edited(data, "Edited twice", "2026-08-12T13:00:00Z");
    let reads = 0;
    server.use(
      gqlLink.query("PostDetail", () => {
        reads += 1;
        return HttpResponse.json({ data: reads === 1 ? first : second });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <PostView postId="p1" />
      </ScrollHostProvider>,
      { writeSigner: fakeWriteSigner(), cache: feedCache(feedNode(data, 0)) },
    );
    await screen.findByTestId(byNode("postDetail.newerVersion"));

    pullDown(scroller);

    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("Edited twice"),
    );
    expect(line()).not.toBeInTheDocument();
    scroller.remove();
  });

  // A PULL WHILE THE OPENING READ IS OUT is the same operation with the same
  // variables, which Apollo deduplicates in flight: one answer settles both,
  // so no older answer can land second and raise a line for an older version.
  it("settles a pull made during the opening read on that one answer, with no line", async () => {
    const data = detail("u1", []);
    let releaseOpening!: () => void;
    const opening = new Promise<void>((resolve) => {
      releaseOpening = resolve;
    });
    let reads = 0;
    server.use(
      gqlLink.query("PostDetail", async () => {
        reads += 1;
        if (reads === 1) {
          await opening;
          return HttpResponse.json({ data: edited(data, "Edited once") });
        }
        return HttpResponse.json({ data: edited(data, "Edited twice", "2026-08-12T13:00:00Z") });
      }),
    );
    const scroller = document.createElement("div");
    document.body.append(scroller);
    renderWithProviders(
      <ScrollHostProvider value={{ current: scroller }}>
        <PostView postId="p1" />
      </ScrollHostProvider>,
      { writeSigner: fakeWriteSigner(), cache: feedCache(feedNode(data, 0)) },
    );
    await waitFor(() => expect(reads).toBe(1));

    pullDown(scroller);
    releaseOpening();
    // The pull is the reader asking, so the one answer lands over the opened
    // version — and nothing older is left in flight to land behind it.
    await waitFor(() =>
      expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("Edited once"),
    );
    expect(reads).toBe(1);
    expect(line()).not.toBeInTheDocument();
    scroller.remove();
  });

  // ---- FC-7c · A REDACTION PATCHES THROUGH (PostDetail.md:15; seam 120.2) ----

  /** The record removed whole: every field and the gallery REDACTED. */
  function removed(data: PostPayload): PostPayload {
    const gone = { __typename: "ModeratedText", value: null, status: "REDACTED" };
    return {
      post: {
        ...data.post,
        title: gone,
        description: gone,
        content: gone,
        attachmentsStatus: "REDACTED",
        sensitiveSelfMark: false,
        sensitiveReason: null,
        updatedAt: "2026-08-12T12:00:00Z",
      },
    };
  }

  it("a redaction patches through the painted snapshot at once", async () => {
    const data = detail("u1", []);
    await openOnto(data, removed(data));

    expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card.title"))).not.toBeInTheDocument();
    expect(line()).not.toBeInTheDocument();
  });

  it("a redaction never waits behind the newer version line", async () => {
    // ONE PART removed — a single picture of the gallery — in the same read
    // as an edit, which on its own would wait behind the line.
    const picture = (id: string, status = "NORMAL") => ({
      __typename: "MediaAttachment",
      id,
      url: `https://media.test/${id}.webp`,
      altText: null,
      status,
      mimeType: "image/webp",
      options: { __typename: "MediaOptions", aspectRatio: "1:1", durationMs: null },
      coverMedia: null,
      coverTaken: false,
    });
    const data = detail("u1", [], undefined, false, [], [], {
      content: null,
      attachments: [picture("m1"), picture("m2")],
    });
    const fresh = edited(
      detail("u1", [], undefined, false, [], [], {
        content: null,
        attachments: [picture("m1"), picture("m2", "REDACTED")],
      }),
      "Edited title",
    );
    await openOnto(data, fresh);

    expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
    expect(line()).not.toBeInTheDocument();
  });

  // ---- THE CARRIED ELEMENT ACROSS THE HOLD (#146, #150) ----------------------

  function videoPost() {
    const clip = {
      __typename: "MediaAttachment",
      id: "m1",
      url: "https://media.test/m1.mp4",
      altText: null,
      status: "NORMAL",
      mimeType: "video/mp4",
      options: { __typename: "MediaOptions", aspectRatio: "16:9", durationMs: 41_000 },
      coverMedia: null,
      coverTaken: false,
    };
    return { clip, data: detail("u1", [], undefined, false, [], [], { content: null, attachments: [clip] }) };
  }

  // The line arrives ABOVE the clip, and swapping in a version whose clip is
  // the same clip keeps the one element: neither remounts the detail clip.
  it("keeps the detail clip's element through the line and through the swap", async () => {
    const { data } = videoPost();
    await openOnto(data, edited(data, "Edited title"));
    const media = screen.getByTestId("post-detail-clip-media");
    const element = media.querySelector("video");

    fireEvent.click(await screen.findByTestId(byNode("postDetail.newerVersion")));

    expect(screen.getByTestId(byNode("postDetail.card.title"))).toHaveTextContent("Edited title");
    expect(screen.getByTestId("post-detail-clip-media")).toBe(media);
    expect(screen.getByTestId("post-detail-clip-media").querySelector("video")).toBe(element);
  });

  // A removed clip patches through like any removal, and the detail clip
  // leaves: its element goes out of the page with it (`video-stage.ts`'s
  // release), never left playing above the skeleton.
  it("lets the detail clip go when a redaction removes it", async () => {
    const { clip, data } = videoPost();
    const read = heldDetail(() =>
      HttpResponse.json({
        data: edited(
          detail("u1", [], undefined, false, [], [], {
            content: null,
            attachments: [{ ...clip, status: "REDACTED" }],
          }),
          "Edited title",
        ),
      }),
    );
    server.use(read.handler);
    renderWithProviders(<PostView postId="p1" />, {
      writeSigner: fakeWriteSigner(),
      cache: feedCache(feedNode(data, 0)),
    });
    const element = screen.getByTestId("post-detail-clip-media").querySelector("video");

    read.release();
    expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
    expect(screen.queryByTestId("post-detail-clip")).toBeNull();
    expect(element?.isConnected ?? false).toBe(false);
    expect(line()).not.toBeInTheDocument();
  });
});

// A LINK THAT NAMES NOTHING — PostNotFound.md and CommentNotFound.md, line by
// line: the calm answer no under a bare header, distinct from a removed post or
// comment (which resolve and stand as their mark) and from a fault (which keeps
// its retry).
describe("PostView — a link that names nothing", () => {
  beforeEach(() => {
    window.localStorage.clear();
    forgetReveals();
  });

  const commentAnswers = (comment: Record<string, unknown> | null) =>
    gqlLink.query("CommentParent", () => HttpResponse.json({ data: { comment } }));
  const aComment = (id: string) => ({
    __typename: "Comment",
    id,
    target: { __typename: "Post", id: "p1" },
  });

  /** PostNotFound.md:3, :5, :7 — the words, a bare header, nothing that retries or acts. */
  function expectBareHeader() {
    expect(screen.getByTestId(byNode("postDetail.header.back"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.header.title"))).not.toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.header.menu"))).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-retry")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.card"))).not.toBeInTheDocument();
  }

  it("a_post_link_that_resolves_to_nothing_reads_this_post_doesnt_exist_under_a_bare_header", async () => {
    server.use(...threadFrom(() => ({ post: null })));
    renderWithProviders(<PostView postId="gone" />, { writeSigner: fakeWriteSigner() });
    const title = await screen.findByTestId(byNode("postDetail.notFound.title"));
    expect(title).toHaveTextContent(/^This post doesn't exist\.$/);
    // ALWAYS the screen is the answer no, never the failure voice.
    expect(title.className).not.toMatch(/text-error/);
    expectBareHeader();
  });

  it("opened_cold_its_back_arrow_reads_back_to_feed_and_leads_to_the_feed", async () => {
    server.use(...threadFrom(() => ({ post: null })));
    renderWithProviders(<PostView postId="gone" />, { writeSigner: fakeWriteSigner() });
    await screen.findByTestId(byNode("postDetail.notFound"));
    const back = screen.getByTestId(byNode("postDetail.header.back"));
    expect(back).toHaveAttribute("aria-label", "Back to feed");
    expect(back).toHaveAttribute("href", "/feed");
  });

  it("opened_over_notifications_its_back_arrow_names_notifications", async () => {
    server.use(...threadFrom(() => ({ post: null })));
    renderWithProviders(<PostView postId="gone" from="notifications" />, { writeSigner: fakeWriteSigner() });
    await screen.findByTestId(byNode("postDetail.notFound"));
    const back = screen.getByTestId(byNode("postDetail.header.back"));
    expect(back).toHaveAttribute("aria-label", "Back to Notifications");
    expect(back).toHaveAttribute("href", "/notifications");
  });

  // PostNotFound.md:9 — a removed post never reaches this screen.
  it("a_removed_post_stands_as_its_mark_never_as_not_found", async () => {
    server.use(
      ...thread("u1", [], undefined, false, [], [], {
        removal: { at: new Date(Date.now() - 20_000).toISOString(), by: "AUTHOR" },
      }),
    );
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card.removalMark"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.notFound"))).not.toBeInTheDocument();
  });

  // PostNotFound.md:5 — the answer no is never the fault, and the fault keeps its retry.
  it("a_failed_read_keeps_its_fault_and_retry_never_not_found", async () => {
    server.use(gqlLink.query("PostDetail", () => HttpResponse.error()));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId("post-transport-error")).toBeInTheDocument();
    expect(screen.getByTestId("post-retry")).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("postDetail.notFound"))).not.toBeInTheDocument();
  });

  // PostUnreachable.md:3 ALWAYS the page reads Can't reach the server — this
  // post can't load right now. in the failure voice, with an outlined Retry
  // under it GIVEN the post's first read reached no server.
  it("PostUnreachable:3 the_unreached_post_says_its_noun_line_over_an_outlined_retry", async () => {
    const law = "Can't reach the server — this post can't load right now.";
    expect(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "behavior", "PostUnreachable.md"), "utf8"),
    ).toContain(`ALWAYS the page reads ${law} in the failure voice, with an outlined Retry under it`);
    server.use(gqlLink.query("PostDetail", () => HttpResponse.error()));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    const line = await screen.findByTestId("post-transport-error");
    expect(line).toHaveTextContent(law);
    expect(line.className).toContain("text-error");
    const retry = screen.getByTestId("post-retry");
    expect(retry.className).toContain("border-outline");
    // Under, not beside: one column, the line first.
    const column = line.parentElement!;
    expect(column).toContainElement(retry);
    expect(column.className).toContain("flex-col");
    expect(line.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a_comment_link_that_resolves_to_nothing_is_the_whole_screen_and_never_a_thread", async () => {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]), commentAnswers(null));
    renderWithProviders(<PostView postId="p1" landOn="gone" from="notifications" />, {
      writeSigner: fakeWriteSigner(),
    });
    const title = await screen.findByTestId(byNode("postDetail.commentNotFound.title"));
    expect(title).toHaveTextContent(/^This comment doesn't exist\.$/);
    expect(title.className).not.toMatch(/text-error/);
    expectBareHeader();
    expect(screen.queryByTestId("postDetail.threadSheet")).not.toBeInTheDocument();
    expect(screen.queryByTestId("post-comment-c1")).not.toBeInTheDocument();
    // CommentNotFound.md:15 — opened over the app's state, the arrow names it.
    expect(screen.getByTestId(byNode("postDetail.header.back"))).toHaveAttribute("aria-label", "Back to Notifications");
  });

  // A comment link whose post resolves to nothing as well still answers for the comment it named.
  it("a_comment_link_whose_post_is_gone_too_reads_this_comment_doesnt_exist", async () => {
    server.use(...threadFrom(() => ({ post: null })), commentAnswers(null));
    renderWithProviders(<PostView postId="gone" landOn="gone-too" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.commentNotFound.title"))).toHaveTextContent(
      "This comment doesn't exist.",
    );
    expect(screen.queryByTestId(byNode("postDetail.notFound"))).not.toBeInTheDocument();
    expect(screen.getByTestId(byNode("postDetail.header.back"))).toHaveAttribute("href", "/feed");
  });

  // CommentNotFound.md:9 — a removed comment keeps its place in its thread under its mark.
  it("a_removed_comment_opens_its_thread_under_its_mark_never_as_not_found", async () => {
    server.use(
      ...thread("u1", [
        { id: "c1", body: "gone", removal: { at: new Date(Date.now() - 20_000).toISOString(), by: "AUTHOR" } },
      ]),
      commentAnswers(aComment("c1")),
    );
    renderWithProviders(<PostView postId="p1" landOn="c1" />, { writeSigner: fakeWriteSigner() });
    expect(
      await screen.findByTestId(byNode("postDetail.threadSheet.commentCard.removalMark", "c1")),
    ).toBeInTheDocument();
    expect((screen.getByTestId("postDetail.threadSheet") as HTMLDialogElement).open).toBe(true);
    expect(screen.queryByTestId(byNode("postDetail.commentNotFound"))).not.toBeInTheDocument();
  });

  // CommentNotFound.md:5 — a failed read of the comment is not the answer no:
  // the thread opens as a comment link's always did.
  it("a_failed_comment_read_opens_the_thread_never_not_found", async () => {
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
      gqlLink.query("CommentParent", () => HttpResponse.error()),
    );
    renderWithProviders(<PostView postId="p1" landOn="c1" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId("post-comment-c1")).toBeInTheDocument();
    expect((screen.getByTestId("postDetail.threadSheet") as HTMLDialogElement).open).toBe(true);
    expect(screen.queryByTestId(byNode("postDetail.commentNotFound"))).not.toBeInTheDocument();
  });
});

// A POST'S OWN PAGE IS A SEEING, for every post (jakob 2026-12-09, RULINGS.md
// "a post's own page is a seeing…"; History.md:5, :7): the post block, wholly in
// view, is queued and sent by the lists' own tracker — so a post met only on
// its page (a removal) joins History. The author's own landings, right after
// publishing and right after a signed edit, are no seeing (jakob 2026-12-10,
// 2026-12-16).
describe("PostView — the post's own page is a seeing", () => {
  beforeEach(() => {
    resetSeenQueueForTests();
    window.localStorage.clear();
  });

  function marking() {
    const marked: unknown[] = [];
    server.use(
      gqlLink.mutation("MarkSeen", ({ variables }) => {
        marked.push(variables.nodes);
        return HttpResponse.json({
          data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    return marked;
  }

  async function seeThePost() {
    await screen.findByTestId(byNode("postDetail.card"));
    const block = document.querySelector('[data-seen-id="p1"]') as HTMLElement;
    expect(block).not.toBeNull();
    await whenObserved(block);
    intersectEach([{ target: block, ratio: 1 }]);
    return block;
  }

  it("the reader's own post, met only on its page, joins the seen record and is sent", async () => {
    const marked = marking();
    server.use(...thread("acct-1", []));
    const { unmount } = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await seeThePost();
    expect(seenQueue.hasSeen("p1")).toBe(true);
    await seenRecord.use("acct-1");
    expect(seenRecord.has("p1")).toBe(true);
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  // THE LANDING AFTER PUBLISHING IS NOT A SEEING (jakob 2026-12-10): the new
  // post must stand in the feed's New section for its first go-around.
  it("the landing right after publishing records nothing, even once the notice drops its query value", async () => {
    const marked = marking();
    server.use(...thread("acct-1", []));
    // The snackbar's dismissal replaces the URL without the value: the same
    // visit, the same mounted page, a new prop.
    function Landing() {
      const [published, setPublished] = useState<string | null>("1");
      return (
        <>
          <button type="button" onClick={() => setPublished(null)}>
            drop the query value
          </button>
          <PostView postId="p1" published={published} />
        </>
      );
    }
    const { unmount } = renderWithProviders(<Landing />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    const card = await screen.findByTestId(byNode("postDetail.card"));
    expect(document.querySelector("[data-seen-id]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "drop the query value" }));
    await act(async () => {});
    expect(screen.getByTestId(byNode("postDetail.card"))).toBe(card);
    expect(document.querySelector("[data-seen-id]")).toBeNull();
    expect(isObserved(card.parentElement as HTMLElement)).toBe(false);
    expect(seenQueue.hasSeen("p1")).toBe(false);
    await seenRecord.use("acct-1");
    expect(seenRecord.has("p1")).toBe(false);
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(marked).toEqual([]);
  });

  it("meeting the post's page again after the landing is a seeing", async () => {
    const marked = marking();
    server.use(...thread("acct-1", []));
    const first = renderWithProviders(<PostView postId="p1" published="1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await screen.findByTestId(byNode("postDetail.card"));
    expect(seenQueue.hasSeen("p1")).toBe(false);
    first.unmount();
    const second = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await seeThePost();
    expect(seenQueue.hasSeen("p1")).toBe(true);
    await seenRecord.use("acct-1");
    expect(seenRecord.has("p1")).toBe(true);
    second.unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  // THE LANDING AFTER A SIGNED EDIT IS NO SEEING (jakob 2026-12-16): the value
  // leaves the address at once, and the visit stays the landing.
  it("the landing right after an edit records nothing, and drops its query value at once", async () => {
    const marked = marking();
    routerReplace.mockClear();
    server.use(...thread("acct-1", []));
    function Landing() {
      const [edited, setEdited] = useState<string | null>("1");
      return (
        <>
          <button type="button" onClick={() => setEdited(null)}>
            drop the query value
          </button>
          <PostView postId="p1" edited={edited} />
        </>
      );
    }
    const { unmount } = renderWithProviders(<Landing />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    const card = await screen.findByTestId(byNode("postDetail.card"));
    expect(routerReplace).toHaveBeenCalledWith("/posts/p1", { scroll: false });
    expect(document.querySelector("[data-seen-id]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "drop the query value" }));
    await act(async () => {});
    expect(screen.getByTestId(byNode("postDetail.card"))).toBe(card);
    expect(document.querySelector("[data-seen-id]")).toBeNull();
    expect(isObserved(card.parentElement as HTMLElement)).toBe(false);
    expect(seenQueue.hasSeen("p1")).toBe(false);
    await seenRecord.use("acct-1");
    expect(seenRecord.has("p1")).toBe(false);
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(marked).toEqual([]);
  });

  // PostDetail.md:75, PostDetailVideo.md:67 (jakob 2026-12-17): on the page an
  // edit lands on, the back arrow names where the edit began; the address
  // drops the edit's value and keeps where it began.
  it.each([
    ["history", "Back to History", "/history"],
    ["saved", "Back to Saved", "/saved"],
  ])("post_detail_md_75_the_landing_after_an_edit_begun_on_%s_reads_%s", async (from, label, href) => {
    routerReplace.mockClear();
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" edited="1" from={from} />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    const back = await screen.findByTestId(byNode("postDetail.header.back"));
    expect(back).toHaveAttribute("aria-label", label);
    expect(back).toHaveAttribute("href", href);
    expect(routerReplace).toHaveBeenCalledWith(`/posts/p1?from=${from}`, { scroll: false });
  });

  it("meeting the post's page again after an edit's landing is a seeing", async () => {
    const marked = marking();
    server.use(...thread("acct-1", []));
    const first = renderWithProviders(<PostView postId="p1" edited="1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await screen.findByTestId(byNode("postDetail.card"));
    expect(seenQueue.hasSeen("p1")).toBe(false);
    first.unmount();
    const second = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await seeThePost();
    expect(seenQueue.hasSeen("p1")).toBe(true);
    await seenRecord.use("acct-1");
    expect(seenRecord.has("p1")).toBe(true);
    second.unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  it("an ordinary visit never touches the address", async () => {
    routerReplace.mockClear();
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() });
    await seeThePost();
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("someone else's post counts the same way", async () => {
    const marked = marking();
    server.use(...thread("u-other", []));
    const { unmount } = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await seeThePost();
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  // A removed card counts in a list (the feed names it to the tracker), so its
  // page does too.
  it("a removed post's page counts, as its card does in a list", async () => {
    const marked = marking();
    const removal = { at: new Date(Date.now() - 20_000).toISOString(), by: "AUTHOR" };
    server.use(...thread("acct-1", [], undefined, false, [], [], { content: null, removal }));
    const { unmount } = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    await screen.findByTestId(byNode("postDetail.card.removalMark"));
    await seeThePost();
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
  });

  it("a post only partly in view is not yet seen", async () => {
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() });
    await screen.findByTestId(byNode("postDetail.card"));
    const block = document.querySelector('[data-seen-id="p1"]') as HTMLElement;
    await whenObserved(block);
    intersectEach([{ target: block, ratio: 0.6 }]);
    expect(seenQueue.hasSeen("p1")).toBe(false);
  });

  it("records nothing without a session", async () => {
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" />, { writeSigner: fakeWriteSigner() });
    await screen.findByTestId(byNode("postDetail.card"));
    const block = document.querySelector('[data-seen-id="p1"]') as HTMLElement;
    intersectEach([{ target: block, ratio: 1 }]);
    expect(seenQueue.hasSeen("p1")).toBe(false);
  });

  it("records nothing while the thread covers the page", async () => {
    server.use(...thread("acct-1", []));
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() });
    await openComments();
    const block = document.querySelector('[data-seen-id="p1"]') as HTMLElement;
    intersectEach([{ target: block, ratio: 1 }]);
    expect(seenQueue.hasSeen("p1")).toBe(false);
  });

  // History.md:17 (round 88, jakob 2026-12-16, point 7): a comment joins
  // History only as a card standing whole on a list; a comment read in
  // postDetail.threadSheet never joins it. The thread's rows carry no seen
  // mark, so nothing in the thread can be queued or sent.
  it("history_md_17_a_comment_read_in_the_thread_never_joins_history", async () => {
    const marked = marking();
    server.use(...thread("acct-1", [{ id: "c1", body: "First!" }]));
    const { unmount } = renderWithProviders(<PostView postId="p1" />, {
      store: storeFor("acct-1"),
      writeSigner: fakeWriteSigner(),
    });
    // The post seen first, on its page: that seeing is the page's, and stands.
    await seeThePost();
    await openComments();
    const row = await screen.findByTestId("post-comment-c1");
    const sheet = screen.getByTestId("postDetail.threadSheet");
    expect(sheet).toContainElement(row);
    expect(sheet.querySelectorAll("[data-seen-id]")).toHaveLength(0);
    // Every seen-marked block on the page in full view: still nothing from the thread.
    intersectEach([...document.querySelectorAll("[data-seen-id]")].map((target) => ({ target, ratio: 1 })));
    expect(seenQueue.hasSeen("c1")).toBe(false);
    unmount();
    await waitFor(() => expect(marked).toEqual([["p1"]]));
    expect(marked.flat()).not.toContain("c1");
  });
});

// A POST WHOSE CLIP IS AT LEAST AS TALL AS IT IS WIDE HAS NO PAGE OF ITS OWN
// (Reel.md:5; jakob 2026-12-16, point 5d): the page hands every door on to the
// stream holding that one clip, the door's asks with it (`stream-door.ts`).
describe("a square or vertical clip's post opens the stream instead (Reel.md:5-15)", () => {
  const clipOf = (ratio: string) => ({
    __typename: "MediaAttachment",
    id: "m1",
    url: "https://media.test/m1.mp4",
    altText: null,
    status: "NORMAL",
    mimeType: "video/mp4",
    options: { __typename: "MediaOptions", aspectRatio: ratio, durationMs: 41_000 },
    coverMedia: null,
    coverTaken: false,
  });
  const clipPost = (ratio: string) =>
    thread("u1", [], undefined, false, [], [], { content: null, attachments: [clipOf(ratio)] });

  beforeEach(() => routerReplace.mockReset());

  it.each(["9:16", "1:1", "4:5"])("reel_md_5_a_%s_clips_page_hands_the_door_on_to_the_one_clip_stream", async (ratio) => {
    server.use(...clipPost(ratio));
    renderWithProviders(<PostView postId="p1" from="notifications" />, { writeSigner: fakeWriteSigner() });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/reel/p1?door=1&from=notifications"));
    // Nothing of the page stands meanwhile: no post block to count as seen.
    expect(screen.queryByTestId(byNode("postDetail.card"))).toBeNull();
  });

  // The composer's already-published marker on a clip: no rule names the
  // stream's way back to a draft, so the stream opens as from no origin.
  it("hands the stream no draft to name", async () => {
    server.use(...clipPost("9:16"));
    renderWithProviders(<PostView postId="p1" from="draft/saved" />, { writeSigner: fakeWriteSigner() });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/reel/p1?door=1"));
  });

  it("reel_md_13_15_the_landings_ride_on_to_the_stream", async () => {
    server.use(...clipPost("9:16"));
    renderWithProviders(<PostView postId="p1" published="1" />, { writeSigner: fakeWriteSigner() });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/reel/p1?door=1&published=1"));
  });

  it("reel_md_15_the_edit_landing_reaches_the_stream_though_its_query_value_drops_at_once (PR 931)", async () => {
    server.use(...clipPost("9:16"));
    renderWithProviders(<PostView postId="p1" edited="1" />, { writeSigner: fakeWriteSigner() });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/reel/p1?door=1&edited=1"));
  });

  // Reel.md:13 (jakob 2026-12-16, point 15): a comment's head row on a clip
  // post opens the one-clip stream WITHOUT the comments sheet; any other door
  // naming the comment opens it with the sheet up, landed on it.
  it.each([
    [true, "/reel/p1?door=1&from=saved"],
    [false, "/reel/p1?door=1&from=saved&comment=c1"],
  ])("reel_md_13_point_15_a_head_row_%s_opens_the_stream_at_%s", async (headRow, landing) => {
    server.use(
      ...clipPost("9:16"),
      gqlLink.query("CommentParent", ({ variables }) =>
        HttpResponse.json({
          data: { comment: { __typename: "Comment", id: variables.id, target: { __typename: "Post", id: "p1" } } },
        }),
      ),
    );
    renderWithProviders(<PostView postId="p1" from="saved" landOn="c1" headRow={headRow} />, { writeSigner: fakeWriteSigner() });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith(landing));
  });

  it("post_detail_video_md_a_clip_wider_than_tall_keeps_its_page", async () => {
    server.use(...clipPost("16:9"));
    renderWithProviders(<PostView postId="p1" from="notifications" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId("post-detail-clip")).toBeInTheDocument();
    expect(routerReplace).not.toHaveBeenCalledWith(expect.stringMatching(/^\/reel\//));
  });

  it("a_post_of_pictures_or_words_keeps_its_page", async () => {
    server.use(...thread("u1", []));
    renderWithProviders(<PostView postId="p1" from="notifications" />, { writeSigner: fakeWriteSigner() });
    expect(await screen.findByTestId(byNode("postDetail.card"))).toBeInTheDocument();
    expect(routerReplace).not.toHaveBeenCalledWith(expect.stringMatching(/^\/reel\//));
  });
});

// Restore.md:39, ReplySealKeyAbsent.md:7 (jakob 2026-12-16): back from a
// restore begun at a reply's seal, the post's own page stands with its thread
// up and the reply's wizard at its seal, the reply intact.
describe("a reply back from the restore begun at its seal", () => {
  afterEach(() => forgetHeldReply());

  it("restore_md_39_the_posts_page_stands_the_thread_up_with_the_wizard_at_its_seal", async () => {
    holdReplyForRestore("u2", "p1", {
      ...emptyReply({ id: "p1", kind: "post", label: "The title", authorHandle: "alice", authorName: "Alice", avatarUrl: null, snippet: "" }),
      step: "seal",
      words: "Kept across the restore.",
    });
    server.use(...thread("u1", []));
    // A restored key returns to this seal (ReplySealKeyAbsent.md:7): the key
    // is on this browser. The page's default store holds none, so its read
    // landed as key-absent, whose notice takes the footer's place, Back with
    // it (:3), and the press raced that read.
    renderWithProviders(<PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: true })} />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
    expect(await screen.findByTestId("reply-seal")).toBeInTheDocument();
    expect(screen.getByTestId("postDetail.threadSheet")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reply-back"));
    expect(await screen.findByTestId("reply-words")).toHaveValue("Kept across the restore.");
  });

  it("another_readers_page_raises_nothing", async () => {
    holdReplyForRestore("u3", "p1", { ...emptyReply({ id: "p1", kind: "post", label: "t", authorHandle: "a", authorName: "A", avatarUrl: null, snippet: "" }), step: "seal" });
    server.use(...thread("u1", []));
    renderWithProviders(<PostView postId="p1" />, { store: storeFor("u2"), writeSigner: fakeWriteSigner() });
    await screen.findByTestId(byNode("postDetail.card"));
    expect(screen.queryByTestId("reply-seal")).toBeNull();
  });
});

// CommentEdit.md, its last line; Restore.md:39 (G5c): a restore begun at a
// comment edit's key-absent seal returns to the post's page with the thread up
// and the edit open again, the changes as they were.
describe("a comment edit back from the restore begun at its seal", () => {
  afterEach(() => forgetHeldEdits());

  it("comment_edit_md_the_thread_rises_with_the_edit_open_and_its_changes_intact", async () => {
    server.use(...threadFrom(() => detail("author-1", [{ id: "c1", body: "old words", authorId: "acct-1" }])));
    const { unmount } = renderWithProviders(
      <PostView postId="p1" store={fakeIdentityStore({ keyOnDevice: false })} />,
      { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() },
    );
    await openComments();
    await editFromMenu("c1");
    fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "better words" } });
    await signCommentEdit();
    const restore = await screen.findByTestId("comment-edit-restore");
    const back = decodeURIComponent(restore.getAttribute("href")!.split("from=")[1]!);
    expect(back).toBe("/posts/p1?comment=c1&editing=c1");
    fireEvent.click(restore);
    unmount();
    // The restore returns client-side to that address: the page reads its query.
    renderWithProviders(
      <PostView postId="p1" landOn="c1" resumeEdit="c1" store={fakeIdentityStore({ keyOnDevice: true })} />,
      { store: storeFor("acct-1"), writeSigner: fakeWriteSigner() },
    );
    expect(await screen.findByTestId("commentEdit.words.input")).toHaveValue("better words");
    expect(screen.getByTestId("postDetail.threadSheet")).toBeInTheDocument();
  });
});

// PostDetail.md:75; design/readme.md, "The post detail's way back names its
// origin": another post, through its references or Cited by sheet, reads
// `Back to the post`, and the way back returns to this page opened as it was.
describe("a post opened through this post's own sheets names this post", () => {
  const linkOf = (row: HTMLElement) => row.closest("a") ?? row;

  it("postdetail_md_75_from_its_references", async () => {
    server.use(...thread("u1", [], undefined, false, [topicClaim("rust")], [referenceClaim(postTarget("p-salt", "Salt maps"))]));
    renderWithProviders(<PostView postId="p1" from="saved" />, { writeSigner: fakeWriteSigner() });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.card.tagsLine")));
    expect(linkOf(await screen.findByTestId(byNode("postDetail.refsSheet.reference", "1")))).toHaveAttribute(
      "href",
      "/posts/p-salt?from=post%3Ap1%3Asaved",
    );
  });

  it("postdetail_md_75_from_its_cited_by", async () => {
    server.use(
      ...thread("u1", []),
      citingRecords([citingRecord("bob", { kind: "post", id: "p9", title: "A reply post" }, 0.5, 0.5)]),
    );
    renderWithProviders(<PostView postId="p1" from="saved" />, { writeSigner: fakeWriteSigner() });
    fireEvent.click(await screen.findByTestId(byNode("postDetail.card.citedBy")));
    expect(linkOf(await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1")))).toHaveAttribute(
      "href",
      "/posts/p9?from=post%3Ap1%3Asaved",
    );
  });

  it("reads Back to the post on the page it opens", async () => {
    server.use(...thread("u1", []));
    renderWithProviders(<PostView postId="p9" from="post:p1:saved" />, { writeSigner: fakeWriteSigner() });
    const back = await screen.findByTestId("postDetail.header.back");
    expect(back).toHaveAccessibleName("Back to the post");
    expect(back).toHaveAttribute("href", "/posts/p1?from=saved");
  });
});

// ReplySealKeyAbsent.md:7: the page a restored key returns a reply to. Its way
// back raises the thread as it was left, over the post's own page. A thread over a
// list comes back over it, a tag's page among them (`thread-over-list.test.tsx`).
describe("the restore begun at a reply's seal leads back to the thread", () => {
  afterEach(() => forgetHeldReply());
  const asPost = { id: "p1", kind: "post" as const, label: "The title", authorHandle: "alice", authorName: "Alice", avatarUrl: null, snippet: "" };
  const asComment = { ...asPost, id: "c1", kind: "comment" as const, snippet: "First!" };

  function atItsSeal(from: string | null, target: typeof asPost | typeof asComment, path: string) {
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    window.history.replaceState(null, "", path);
    holdReplyForRestore("u2", "p1", { ...emptyReply(target), step: "seal", words: "Kept across the restore." });
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    return renderWithProviders(<PostView postId="p1" from={from} store={fakeIdentityStore({ keyOnDevice: false })} />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
  }

  it.each([
    ["the post, over Saved", "saved", asPost, commentsOrigin("p1", "p1", "saved")],
    ["a comment, over Saved", "saved", asComment, commentsOrigin("p1", "c1", "saved")],
    ["a comment, over a tag's page", "tag:coast/search", asComment, commentsOrigin("p1", "c1", "tag:coast/search")],
    ["the post, over the feed", null, asPost, commentsOrigin("p1", "p1")],
  ])("a reply to %s", async (_name, from, target, origin) => {
    atItsSeal(from, target, "/saved");
    fireEvent.click(await screen.findByTestId("reply-restore-key"));
    const address = `/posts/p1?from=${encodeURIComponent(origin)}`;
    expect(routerPush).toHaveBeenLastCalledWith(`/restore?from=${encodeURIComponent(address)}`);
  });

  // The thread stands on the post's own page: the restored page is that very
  // page, so its arrow names what it named.
  it.each([
    ["saved", "/posts/p1?from=saved"],
    [null, "/posts/p1"],
  ])("over the post's own page, opened from %s, it is that page again", async (from, address) => {
    atItsSeal(from, asPost, "/posts/p1");
    fireEvent.click(await screen.findByTestId("reply-restore-key"));
    expect(routerPush).toHaveBeenLastCalledWith(`/restore?from=${encodeURIComponent(address)}`);
  });

  it("the way back raises the thread as it was left", async () => {
    const first = atItsSeal("saved", asPost, "/saved");
    await screen.findByTestId("post-comment-c1");
    fireEvent.click(await screen.findByTestId("reply-restore-key"));
    first.unmount();
    let threadReads = 0;
    server.use(
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({ data: { post: null } });
      }),
    );
    forgetHeldReply();
    renderWithProviders(<PostView postId="p1" from="saved" landOn="p1" />, { store: storeFor("u2") });
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
    expect(threadReads).toBe(0);
  });

  // Nothing held, a reload: the post's own id names the thread, not a comment,
  // so it rises at its top and no comment is asked for.
  it("with nothing held the thread rises at its top", async () => {
    let asked = 0;
    server.use(
      ...thread("u1", [{ id: "c1", body: "First!" }]),
      gqlLink.query("CommentParent", () => {
        asked += 1;
        return HttpResponse.json({ data: { comment: null } });
      }),
    );
    renderWithProviders(<PostView postId="p1" from="saved" landOn="p1" />, { store: storeFor("u2") });
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
    expect(await screen.findByTestId("post-comment-c1")).toHaveTextContent("First!");
    expect(asked).toBe(0);
  });
});

// CommentEdit.md:171, PostDetail.md:75: a comment removed under its edit, the
// thread standing elsewhere: the post's page opens, and its way back raises the
// thread the reader left.
it("a comment edit closed by a removal opens the post's page, whose way back raises the thread as it was left", async () => {
  onTestFinished(() => window.history.replaceState(null, "", "/"));
  window.history.replaceState(null, "", "/saved");
  let threadReads = 0;
  server.use(
    ...threadFrom(() => detail("author-1", [{ id: "c1", body: "old words", authorId: "acct-1" }])),
    gqlLink.mutation("PrepareCommentEdit", () =>
      HttpResponse.json({
        data: {
          prepareCommentEdit: {
            __typename: "PrepareContentPayload",
            node: null,
            writes: null,
            userErrors: [
              { __typename: "UserError", code: "BAD_INPUT", message: "removed content takes no edit", field: ["id"] },
            ],
          },
        },
      }),
    ),
    gqlLink.query("CommentEditStanding", () =>
      HttpResponse.json({
        data: {
          comment: {
            __typename: "Comment",
            id: "c1",
            landing: { __typename: "Landing", state: "LANDED" },
            removal: { __typename: "Removal", at: "2026-12-01T10:00:00Z", by: "AUTHOR" },
          },
        },
      }),
    ),
  );
  const first = renderWithProviders(<PostView postId="p1" from="saved" store={fakeIdentityStore({ keyOnDevice: true })} />, {
    store: storeFor("acct-1"),
    writeSigner: fakeWriteSigner(),
  });
  await openComments();
  screen.getByTestId("comments-sheet-body").scrollTop = 260;
  await editFromMenu("c1");
  // A closed dialog holds no offset: the place is the one the thread was left at.
  screen.getByTestId("comments-sheet-body").scrollTop = 0;
  fireEvent.change(screen.getByTestId("commentEdit.words.input"), { target: { value: "better words" } });
  await signCommentEdit();
  const origin = commentsOrigin("p1", "c1", "saved");
  await waitFor(() => expect(routerPush).toHaveBeenLastCalledWith(`/posts/p1?from=${encodeURIComponent(origin)}`));
  first.unmount();

  server.use(
    gqlLink.query("PostComments", () => {
      threadReads += 1;
      return HttpResponse.json({ data: { post: null } });
    }),
  );
  const page = renderWithProviders(<PostView postId="p1" from={origin} />, { store: storeFor("acct-1") });
  const back = await screen.findByTestId("postDetail.header.back");
  expect(back).toHaveAccessibleName("Back to the comments");
  expect(back).toHaveAttribute("href", "/posts/p1?comment=c1&from=saved");
  page.unmount();

  renderWithProviders(<PostView postId="p1" from="saved" landOn="c1" />, { store: storeFor("acct-1") });
  expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
  expect(await screen.findByText("Removed by its author")).toBeInTheDocument();
  expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(260);
  expect(threadReads).toBe(0);
});

// Next keeps a page's state when only its search params change (layout-router,
// the segment's state key), so the way back from `/posts/p1?from=comments:…` to
// `/posts/p1?comment=…` is a page of its own only by its key.
it("the way back to the thread opens the page anew", async () => {
  server.use(
    ...thread("u1", [{ id: "c1", body: "First!" }]),
    gqlLink.query("CommentParent", () =>
      HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1", target: { __typename: "Post", id: "p1" } } } }),
    ),
  );
  function Pages({ pages }: { pages: readonly ReactNode[] }) {
    const [at, setAt] = useState(0);
    return (
      <>
        <button onClick={() => setAt(at + 1)}>on</button>
        {pages[at]}
      </>
    );
  }
  const at = (query: Record<string, string>) =>
    PostPage({ params: Promise.resolve({ id: "p1" }), searchParams: Promise.resolve(query) });
  const pages = [await at({ from: commentsOrigin("p1", "c1", "saved") }), await at({ comment: "c1", from: "saved" })];
  renderWithProviders(<Pages pages={pages} />, { store: storeFor("u2"), writeSigner: fakeWriteSigner() });
  await screen.findByTestId(byNode("postDetail.card.body"));
  const before = screen.getByTestId("postDetail.threadSheet");
  expect(before).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("on"));
  await waitFor(() => expect(screen.getByTestId("postDetail.threadSheet")).toHaveAttribute("open"));
  expect(screen.getByTestId("postDetail.threadSheet")).not.toBe(before);
});

// ReplyKeyAbsent.md: a reply keeps no draft, so with the key elsewhere the notice
// comes before a word is written.
describe("the reply's door with the key elsewhere", () => {
  const LINE = "A reply can't wait as pending — restore the key before you write.";
  const DOORS = {
    "Add a comment": () => screen.findByTestId("postDetail.threadSheet.foot.addComment"),
    Reply: () => screen.findByTestId(byNode("postDetail.threadSheet.commentCard.actionRow.reply", "c1")),
  };

  async function atTheDoor(door: keyof typeof DOORS, from: string | null = null, store = fakeIdentityStore()) {
    server.use(...thread("u1", [{ id: "c1", body: "First!" }]));
    const view = renderWithProviders(<PostView postId="p1" from={from} store={store} />, {
      store: storeFor("u2"),
      writeSigner: fakeWriteSigner(),
    });
    await openComments();
    fireEvent.click(await DOORS[door]());
    return view;
  }
  const notice = () => screen.findByTestId("reply-door-key-absent");
  const threadIsUp = () => screen.getByTestId("postDetail.threadSheet").hasAttribute("open");

  it.each(["Add a comment", "Reply"] as const)(":3-:11 %s raises the notice over the thread, never the composer", async (door) => {
    await atTheDoor(door);
    expect(await notice()).toHaveTextContent(LINE);
    expect(screen.getByRole("dialog", { name: "Your key isn't on this browser" })).toContainElement(await notice());
    expect(threadIsUp()).toBe(true);
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    expect(screen.queryByText(/Keep it pending|Keep the draft/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reply-door-key-help"));
    expect(screen.getByTestId("reply-door-help")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reply-door-not-now"));
    await waitFor(() => expect(screen.queryByTestId("reply-door-key-absent")).not.toBeInTheDocument());
    expect(threadIsUp()).toBe(true);
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
  });

  it(":9 closed any other way, the thread is as it was", async () => {
    await atTheDoor("Reply");
    await notice();
    const dialog = screen.getByTestId<HTMLDialogElement>("reply-door");
    act(() => dialog.close());
    await waitFor(() => expect(screen.queryByTestId("reply-door-key-absent")).not.toBeInTheDocument());
    expect(threadIsUp()).toBe(true);
  });

  it(":13 says there is no backup in the line's place, Not now alone", async () => {
    server.use(backupAnswers("none"));
    await atTheDoor("Reply");
    await waitFor(async () => expect(await notice()).toHaveTextContent(NO_BACKUP_LAW));
    expect(await notice()).not.toHaveTextContent(LINE);
    expect(screen.queryByTestId("reply-door-restore")).not.toBeInTheDocument();
    expect(screen.getByTestId("reply-door-not-now")).toBeInTheDocument();
  });

  it(":21 says the account can't sign anymore, Not now alone", async () => {
    server.use(backupAnswers("none"));
    loseTheLock("u2");
    onTestFinished(() => forgetTheLostLock("u2"));
    await atTheDoor("Reply");
    await waitFor(async () => expect((await notice()).textContent).toBe(KEY_GONE_LAW));
    expect(screen.queryByTestId("reply-door-restore")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reply-door-not-now"));
    expect(threadIsUp()).toBe(true);
  });

  it.each([
    ["Reply", "saved", "/posts/p1?comment=c1&from=saved", "c1"],
    ["Add a comment", null, "/posts/p1?comment=p1", "p1"],
  ] as const)(":15-:17 the restore begun at %s returns to the thread as it was", async (door, from, address, landOn) => {
    const first = await atTheDoor(door, from);
    const restore = await screen.findByTestId("reply-door-restore");
    expect(restore).toHaveTextContent("Restore the key");
    expect(restore).toHaveAttribute("href", `/restore?from=${encodeURIComponent(address)}`);
    const body = screen.getByTestId("comments-sheet-body");
    body.scrollTop = 320;
    fireEvent.scroll(body);
    fireEvent.click(restore);
    first.unmount();

    let threadReads = 0;
    server.use(
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({ data: { post: null } });
      }),
    );
    renderWithProviders(
      <PostView postId="p1" from={from} landOn={landOn} store={fakeIdentityStore({ keyOnDevice: true })} />,
      { store: storeFor("u2"), writeSigner: fakeWriteSigner() },
    );
    expect(await screen.findByTestId("postDetail.threadSheet")).toHaveAttribute("open");
    expect(screen.getByTestId("post-comment-c1")).toHaveTextContent("First!");
    await waitFor(() => expect(screen.getByTestId("comments-sheet-body").scrollTop).toBe(320));
    expect(threadReads).toBe(0);
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
  });

  // A press before this browser has said whether the key is here waits for it.
  it.each([
    [true, "reply-wizard"],
    [false, "reply-door-key-absent"],
  ])("a press before the key was read waits for it: here %s", async (keyOnDevice, opens) => {
    const store = fakeIdentityStore({ keyOnDevice });
    const { actorKey } = store;
    let answer = () => {};
    const read = new Promise<void>((resolve) => (answer = resolve));
    store.actorKey = async () => {
      await read;
      return actorKey();
    };
    await atTheDoor("Add a comment", null, store);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByTestId("reply-wizard")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reply-door-key-absent")).not.toBeInTheDocument();
    answer();
    expect(await screen.findByTestId(opens)).toBeInTheDocument();
  });
});
