"use client";

// One post, and the door to its thread (comment.md §2).
//
// THE THREAD IS NOT PART OF THIS PAGE. It is the comments sheet — the one
// comments surface, raised here by the card's count exactly as it is raised by
// a feed card's (`app/comments/comments-sheet.tsx`, jakob 2026-09-15). This
// page says which post and whether the sheet is up; everything the thread is,
// composers included, lives in the sheet.
//
// So what is left here is the post: its card, its media, its own menu and the
// sheets that menu raises, and the read behind all of it.

import { useCallback, useEffect, useReducer, useRef, useState, type MouseEvent } from "react";
import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";

import {
  fetchCommentResolves,
  fetchPostDetail,
  readCachedPost,
  type PostView as CardPost,
} from "@/lib/api/content-api";
import type { ReferenceClaimNode } from "@/lib/references/claims";
import { fetchHeldOpinions, type HeldOpinionView } from "@/lib/api/opinions-api";
import { fetchCitingArtifacts, type CitingArtifactView } from "@/lib/api/references-api";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { sheetBeneathAsk, useHoldBeneathAsk, useLeftScreen } from "@/lib/legal/left-screen";
import { Button } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { PageHeader } from "@/lib/ui/page-header";
import { usePullToRefresh } from "@/lib/ui/pull-to-refresh";
import { useScrollHost } from "@/lib/ui/scroll-host";
import { bodyIsSensitive, payloadIsRedacted } from "@/lib/content/body";
import {
  BodyRegion,
  galleryItems,
  hasVideo,
  sensitiveSignature,
} from "@/lib/ui/post-media";
import { MediaViewer } from "@/lib/ui2/media/media-viewer";
import { DetailClip } from "@/lib/ui2/media/detail-clip";
import { PostCard } from "@/lib/ui/post-card";
import { LINK_COPIED } from "@/lib/ui/share";
import { CitedBySheet } from "@/lib/ui2/cited-by-sheet";
import { OpinionsSheet } from "@/lib/ui2/opinions-sheet";
import { OverflowTrigger } from "@/lib/ui2/overflow-menu";
import { PostMenuHost } from "@/lib/ui2/post-menu-host";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";
import { CommentsSheet } from "@/app/comments/comments-sheet";
import { noteThreadClosed, useThreadClosedHere } from "@/app/comments/thread-closed";
import { recallThread, spendThread, type ThreadBeneathAsk } from "@/app/comments/thread-memory";
import { SEEN_ATTRIBUTE, useSeenTracker } from "@/lib/history/seen-tracker";
import { onAccountChange } from "@/lib/session/account-change";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useHostSnack } from "@/lib/saved/save-row";
import { Snackbar } from "@/lib/ui/snackbar";
import { TransportError, type TransportFault } from "@/lib/ui/transport-error";
import { backFor, parseDraftOrigin, postOrigin, postPageHref } from "@/lib/ui/back-origin";
import { isStreamClip } from "@/lib/reel/stream-clip";
import { streamDoorHref } from "@/lib/reel/stream-door";
import { hasHeldReply } from "@/lib/compose/reply-hold";

import { freezeReducer, type Freeze } from "./detail-freeze";
import { NewerVersionLine } from "./newer-version-line";
import { justPublished } from "./published-notice";

/** The post's first read that reached no server (PostUnreachable.md:3): the house line's noun form. */
export const POST_UNREACHABLE = "Can't reach the server — this post can't load right now.";
const REFRESH_FAULT: DataNode = { path: "postDetail.refreshFault" };
/** The `edited` query value the post edit lands with (`post-edit-route.tsx`). */
export const EDITED = "1";

/**
 * The post the page holds: the card's shape, painted off the feed's cache, or
 * the detail's own answer, which carries the citation list as well — the one
 * post a page reads it for (`PostDetail`). A cached paint has the count only,
 * and its sheet reads the rows by id if it rises before the answer lands.
 */
type Post = CardPost & { readonly references?: readonly ReferenceClaimNode[] };

export function PostView({
  postId,
  store = identityStore,
  from = null,
  landOn: named = null,
  headRow = false,
  resumeEdit: namedEdit = null,
  aimReply = false,
  published = null,
  edited = null,
}: {
  postId: string;
  /** Test injection. */
  store?: IdentityStore;
  /** The surface the reader came from, which the back arrow names (`saved`). */
  from?: string | null;
  /**
   * A comment to land on: the thread opens over the post, scrolled to it
   * (jakob 2026-10-01; Saved.md "tap a comment's row").
   */
  landOn?: string | null;
  /**
   * The door is a comment's head row: on a clip at least as tall as it is
   * wide the stream holding it opens WITHOUT the comments sheet (Reel.md:13;
   * jakob 2026-12-16, point 15). The page itself still lands on the comment.
   */
  headRow?: boolean;
  /** A comment's edit opens again over the thread, back from its restore (G5c). */
  resumeEdit?: string | null;
  /** The landing opens the reply composer aimed at that comment (a card's comment glyph). */
  aimReply?: boolean;
  /** The wizard's `published` query value: the landing right after publishing. */
  published?: string | null;
  /** The post edit's `edited` query value: the landing right after an edit is signed. */
  edited?: string | null;
}) {
  // THE BACK ARROW NAMES WHERE THE READER CAME FROM (the origin-naming table):
  // a Saved row's destination reads `Back to Saved`, a notification's `Back to
  // Notifications`.
  const back = backFor(from);
  const router = useRouter();
  const client = useApolloClient();
  const guard = useAuthGuard();
  const host = useScrollHost();

  // THE POST THE READER JUST TAPPED PAINTS AT ONCE (jakob 2026-10-09): the
  // feed already holds it, so the page opens on that card rather than on
  // "Loading…", and the detail read below catches up behind it. Only a post
  // the cache does not hold whole — a deep link, a cold start — waits on the
  // read.
  //
  // What the page draws is the card's shape and nothing more: the thread is
  // the sheet's own read, and the author's own mark is the editor's. So the
  // cached card is not a stand-in for something bigger — it is everything
  // this page shows, one read early.
  //
  // AND IT HOLDS (jakob 2026-10-09, seam 120; PostDetail.md:5-15): a read that
  // brings another version of the post does not land over the one opened.
  // `newer` is that version, waiting behind the line until the reader asks for
  // it — every case of how an answer lands is `detail-freeze.ts`'s.
  const [{ post, newer }, land] = useReducer(
    freezeReducer<Post>,
    client,
    (apollo): Freeze<Post> => ({ post: readCachedPost(apollo, postId), newer: null }),
  );
  const [loading, setLoading] = useState(post === null);
  // The nothing-loaded page's own Retry: its fault stands until the read is late.
  const [retrying, setRetrying] = useState(false);
  const retryLate = useSlowAnswer(retrying);
  // Back from a legal page the guest's ask opened stands the reader where they were
  // (GuestGate.md:35).
  const { leave } = useLeftScreen<null>("post", !loading);
  useHoldBeneathAsk(() => leave(null));
  // The read in flight while the post is already on screen — distinct
  // from `loading`, which gates the nothing-loaded page. A pull-to-
  // refresh must not fall back to that blank page over content the
  // reader can already see (HT-10's shared rule).
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [transportFault, setTransportFault] = useState<TransportFault | null>(null);

  // THE THREAD IS A SHEET (`_shared.jsx:1247-1257`), raised by the affordance
  // row's comment count and dropped like any other drawer. The post keeps its
  // place underneath: nothing about the page scrolls when the sheet opens.
  // A Saved comment row opens the post with its thread already up.
  //
  // A COMMENT LINK WHOSE COMMENT RESOLVES TO NOTHING IS THE WHOLE SCREEN, AND
  // NEVER A THREAD OPENS (CommentNotFound.md:3): so the thread waits for the
  // comment's own answer. A failed read is not the answer no — the thread
  // opens as it always did, its landing settling for what it can find.
  //
  // BACK THROUGH ONE OF THE THREAD'S DOORS (`thread-memory.ts`): the thread
  // the reader left rises at once, as they left it — no landing, no read.
  const viewerId = useActiveAccountId();
  // So does the way back of the guest's ask raised over it (GuestGate.md:35).
  const [beneathAsk] = useState(() => {
    const sheet = sheetBeneathAsk<ThreadBeneathAsk>();
    return sheet?.post.id === postId ? sheet : null;
  });
  // A thread the reader closed here is no longer on the page, though the address
  // still names its comment or edit (`thread-closed.ts`).
  const closedHere = useThreadClosedHere(postId);
  // A ROW OF THIS PAGE NAMING THAT SAME COMMENT ASKS FOR THE THREAD AGAIN
  // (CitedBy.md:21, RefsSheet.md:29): only its origin is new in the address, so
  // the page stays, and the press is what says it. The entry the row opens is
  // none the thread was closed at.
  const [asksAgain, setAsksAgain] = useState(0);
  const landOn = closedHere && asksAgain === 0 ? null : named;
  const resumeEdit = closedHere ? null : namedEdit;
  const [resumed] = useState(
    () => beneathAsk?.thread ?? recallThread({ reader: viewerId, postId, landOn, from }),
  );
  // Spent by the thread this page raises; a post handed on to the stream
  // leaves it for the stream's own thread to rise as it was left (Reel.md).
  const handsOn = post !== null && isStreamClip(post);
  useEffect(() => {
    if (resumed !== null && !handsOn) spendThread(resumed);
  }, [resumed, handsOn]);
  // The post's own id is the thread itself, no comment to land on
  // (`commentsOrigin`): it rises at its top.
  const landTo = (resumed === null || asksAgain > 0) && landOn !== postId ? landOn : null;
  const [landing, setLanding] = useState<"none" | "asking" | "resolves" | "missing" | "unread">(
    landTo === null ? "none" : "asking",
  );
  // ...AND A REPLY BACK FROM THE RESTORE BEGUN AT ITS SEAL stands its thread
  // up with the reply's wizard over it, whatever page the thread was raised
  // over (Restore.md:39, ReplySealKeyAbsent.md:7; jakob 2026-12-16).
  const [commentsOpen, setCommentsOpen] = useState(
    resumed !== null ||
      beneathAsk !== null ||
      landOn === postId ||
      hasHeldReply(viewerId, postId) ||
      resumeEdit !== null,
  );
  const changeComments = useCallback(
    (open: boolean) => {
      setCommentsOpen(open);
      if (open) noteThreadClosed(postId, false);
    },
    [postId],
  );
  const onRowPressed = (event: MouseEvent) => {
    if (commentsOpen || named === null || named === postId) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (link === null) return;
    const door = new URL(link.href);
    if (door.origin !== window.location.origin || door.pathname !== postPageHref(postId)) return;
    if (door.searchParams.get("comment") === named) setAsksAgain((n) => n + 1);
  };
  useEffect(() => {
    if (landTo === null) return;
    let cancelled = false;
    void guard.run(() => fetchCommentResolves(client, landTo), PUBLIC_READ).then((outcome) => {
      if (cancelled) return;
      const answer = outcome.kind !== "success" ? "unread" : outcome.value ? "resolves" : "missing";
      setLanding(answer);
      if (answer !== "missing") setCommentsOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, landTo, asksAgain]);
  // THE PAGE'S ONE SNACKBAR (`postDetail.snackbar`): a copied link, and the
  // aftermath of what the post's menu did — `Removed from Saved.` with its
  // `Undo` on `postDetail.snackbar.action` among them.
  const { snack, notify, dismiss: dismissSnack } = useHostSnack();
  // THE POST'S MENU, hosted by the page (`PostMenuHost`): the same sheet the
  // feed hosts, raised here by the header's ⋮. What its rows raise — the
  // license terms, the report's confirm — rises over this page.
  const [menuOpen, setMenuOpen] = useState(false);
  // THE FULLSCREEN VIEWER, over one of this post's attachments (DV-01/H-25).
  // Null is closed; the number is which attachment it opened on. Held here
  // rather than in the card, because "it never changes the underlying route"
  // (`MediaViewer.jsx:26-27`) — the viewer is a layer over this page, so the
  // page is what owns whether it is up.
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  // THE DETAIL'S TWO COUNT LINES AND THE SHEETS THEY RAISE (PostDetail.md,
  // PostOpinions.md, CitedBy.md) — over the page, never over the thread, so
  // they never stack. Each line's count IS its sheet's length, so the line and
  // the sheet read ONE list: the folded rows, held here from the read until
  // the next one, and the line counts what the sheet will show. Null until
  // the read lands, which draws no line.
  const [opinions, setOpinions] = useState<readonly HeldOpinionView[] | null>(null);
  const [opinionsOpen, setOpinionsOpen] = useState(false);
  const [citing, setCiting] = useState<readonly CitingArtifactView[] | null>(null);
  const [citedByOpen, setCitedByOpen] = useState(false);
  // The page's own pull, which re-reads both lists with the post.
  const [listsToken, setListsToken] = useState(0);

  // `asked`: the reader's own pull — the one read that brings the newest in
  // over the opened version rather than holding it behind the line.
  //
  // A pull made while the opening read is still out cannot land an older
  // answer second: the two are the same operation with the same variables,
  // and Apollo Client deduplicates identical queries in flight
  // (`queryDeduplication`, on by default), so both settle on one answer.
  // The ask of the last read that went out, so the refresh fault's Retry reads
  // the post again the way the failed read would have landed it.
  const lastAsked = useRef(false);
  const refresh = useCallback((asked = false) => {
    let cancelled = false;
    lastAsked.current = asked;
    void guard.run(() => fetchPostDetail(client, postId), PUBLIC_READ).then((outcome) => {
      if (cancelled) return;
      setLoading(false);
      setRetrying(false);
      setRefreshing(false);
      // Over a cached paint a failed read is a failed refresh — the card stays
      // and the banner says so (HT-10's shared rule); with nothing painted it
      // is the nothing-loaded page, as it always was.
      if (outcome.kind !== "success") {
        setTransportFault("refresh");
      } else if (outcome.value === null) {
        setTransportFault(null);
        setNotFound(true);
      } else {
        setTransportFault(null);
        land({ kind: "read", fresh: outcome.value.post, asked });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, postId]);

  // ANOTHER READER BEFORE THE STANDING PAGE — the session ended elsewhere, or
  // another tab signed out or switched — reads the post anew, and that read
  // lands as a first one does: they opened no version for the page to hold.
  const tokens = useTokenStore();
  useEffect(() => {
    let cancel = refresh();
    const unsubscribe = onAccountChange(() => {
      cancel();
      land({ kind: "reader" });
      cancel = refresh(true);
    }, tokens);
    return () => {
      unsubscribe();
      cancel();
    };
  }, [refresh, tokens]);

  // The lists ride their own reads: neither is a field of the post, and each
  // is folded from the records behind it (`held-opinions.ts`,
  // `citing-fold.ts`) — the line needs the rows to count them, because a
  // revised opinion or citation is several records and one row. A failure
  // keeps what was held (null draws no line) — an inbound list is not worth a
  // fault banner over the post the reader came for.
  useEffect(() => {
    let cancelled = false;
    void guard.run(() => fetchHeldOpinions(client, postId), PUBLIC_READ).then((outcome) => {
      if (cancelled || outcome.kind !== "success") return;
      setOpinions(outcome.value);
    });
    void guard.run(() => fetchCitingArtifacts(client, postId), PUBLIC_READ).then((outcome) => {
      if (cancelled || outcome.kind !== "success") return;
      setCiting(outcome.value);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, postId, listsToken]);

  // Pull-down at the top is one of the surfaces the pull-to-refresh
  // ruling names (design/readme.md, "The pull-down lives on every
  // full-screen scrolling root", ruled 2026-09-10). It goes through
  // the same fetch the first arrival takes, so a fault it raises
  // surfaces in the same place.
  // What the thread last said its length was — the card arrives with the
  // count the post was read with, and a reply landing moves this one.
  const [liveComments, setLiveComments] = useState<number | null>(null);
  const [threadToken, setThreadToken] = useState(0);
  const onPull = useCallback(() => {
    setRefreshing(true);
    setThreadToken((n) => n + 1);
    setListsToken((n) => n + 1);
    refresh(true);
  }, [refresh]);
  // The thread is the sheet's own read, so the page's pull has to say so to
  // both owners — and it stands down entirely while the sheet is raised, so
  // one drag is not also a refetch of the page underneath.
  usePullToRefresh({ host, onPull, enabled: !commentsOpen });

  // THE POST'S OWN PAGE IS A SEEING (jakob 2026-12-09; `seen-tracker.ts`): the
  // post block — the clip and the card, one block — is tracked as a list of one
  // by the lists' own rule, wholly in view or both edges of a tall post, for a
  // signed-in reader only, once per session. A removed post counts as its card
  // does in a list. While a sheet or the viewer covers the page, nothing under
  // it is on screen.
  //
  // EXCEPT THE AUTHOR'S OWN LANDINGS (jakob 2026-12-10 and 2026-12-16): the page
  // the wizard lands on after publishing, and the page an edit lands on once it
  // is signed, are no seeing — the post stays in the feed's New section and out
  // of History until the reader meets it again. Latched at mount: the visit stays
  // the landing after its query value is dropped (the snackbar's dismissal for
  // `published`; at once for `edited`, below).
  const [landedAs] = useState<"published" | "edited" | null>(() =>
    justPublished(published) ? "published" : edited === EDITED ? "edited" : null,
  );
  const ownLanding = landedAs !== null;
  const tracked = post !== null && !ownLanding;
  // The edit's value is dropped from the address at once, so a Back to this
  // entry, or a reload, is a meeting like any other. WHERE THE EDIT BEGAN
  // stays (`from`): the back arrow names it, Back to History or Back to Saved
  // among them, and an edit begun from this page's own menu lands with the
  // page's own origin, so the page comes back with its own label
  // (PostDetail.md:75, PostDetailVideo.md:67; jakob 2026-12-17).
  useEffect(() => {
    if (edited !== EDITED) return;
    router.replace(`/posts/${postId}${from === null ? "" : `?from=${encodeURIComponent(from)}`}`, { scroll: false });
  }, [edited, postId, router, from]);
  const pageRef = useRef<HTMLElement>(null);
  useSeenTracker({
    root: host,
    list: pageRef,
    ids: tracked ? [post.id] : [],
    suspended: commentsOpen || menuOpen || opinionsOpen || citedByOpen || viewerAt !== null,
  });

  // A POST WHOSE CLIP IS AT LEAST AS TALL AS IT IS WIDE HAS NO PAGE OF ITS
  // OWN (Reel.md:5; jakob 2026-12-16, point 5d): every door that would open
  // this page opens the stream on that clip instead, holding that one clip,
  // its way back where the door stood (:7, :247), the thread up and landed
  // where the door asked for it (:11), the landing's rule kept (:13, :15). The
  // page knows once it holds the post — painted from the cache or read — and
  // hands the door's asks on (`stream-door.ts`); a landscape clip, pictures
  // and words keep the page (PostDetailVideo.md). A comment the door named
  // answers first, so a comment that resolves to nothing stays this page's
  // whole screen (CommentNotFound.md:3).
  const toStream = post !== null && isStreamClip(post) && landing !== "asking" && landing !== "missing";
  useEffect(() => {
    if (!toStream) return;
    // The landing as latched at mount: the edit's query value is dropped from
    // the address at once (above), and the stream must still know it.
    router.replace(
      streamDoorHref(postId, {
        // No rule names the stream's way back to a draft: it opens as from no
        // origin (ComposeDetailsReused.md:19 names the post's arrow alone).
        from: parseDraftOrigin(from) === null ? from : null,
        comment: headRow ? null : landOn,
        reply: headRow ? false : aimReply,
        editing: resumeEdit,
        published: landedAs === "published",
        edited: landedAs === "edited",
      }),
    );
  }, [toStream, router, postId, from, landOn, aimReply, landedAs, headRow, resumeEdit]);

  // The header rides every branch — a dead end (not found, transport
  // fault) is exactly where the back arrow matters most.
  //
  // ON A DETAIL SURFACE THE MENU LIVES UP HERE and the card's own dot yields
  // (`_shared.jsx:341-346` — `PostCard` hides it in `detail`): two dots would
  // be two menus for one post. The header carries the ⋮; the page hosts the
  // sheet it raises.
  //
  // THE DETAIL'S HEADER PINS (design/readme.md §4, "Browse collapses, task
  // pins": the post detail is a pinning surface, and "on web, pinned means
  // `position: sticky` — the bar rides the page's edge and never hides"; the
  // clip detail rulings restate it beside the clip that now scrolls under it).
  // THE HEADER OWNS ITS BAND, edge to edge (`PageHeader.jsx`: 48px tall, its
  // own 12px of side padding, the arrow landing on the 24px gutter by itself),
  // at the screen's top edge — PostDetail draws it at y 0, full width, and the
  // post 48px down. Its ground covers the edge-to-edge clip and card passing
  // beneath.
  const header = (menu: boolean) => (
    <div className="sticky top-0 z-10 bg-surface" data-testid="post-header-bar">
      <PageHeader
        backHref={back.href}
        // The feed restores the place the reader left it in; scrolling it to
        // the top would land on top of that restore.
        backScroll={false}
        backLabel={back.label}
        backTestId="post-back"
        node={{ path: "postDetail.header" }}
        action={
          menu ? (
            <OverflowTrigger
              ariaLabel="More on this post"
              testId="post-menu"
              node={{ path: "postDetail.header.menu" }}
              expanded={menuOpen}
              onOpen={() => setMenuOpen(true)}
            />
          ) : undefined
        }
      />
    </div>
  );

  // The page's own lines — a loading line, a dead end, a fault — keep the 24px
  // screen gutter under the edge-to-edge header.
  // A LINK THAT NAMES NOTHING (PostNotFound.jsx, CommentNotFound.jsx): the
  // header's back arrow with no title and no menu, and the one calm line —
  // `EmptyState`, never `TransportError`: the answer arrived and was no, so
  // nothing retries and nothing takes the error colour. The bar is the
  // shell's. A removed post or comment never reaches here: it resolves, and
  // stands as its mark.
  const nothingHere = (title: string, node: string) => (
    <main className="mx-auto flex w-full max-w-2xl flex-col">
      {header(false)}
      <div className="flex flex-col px-6 py-2">
        <EmptyState title={title} testId={node} node={{ path: node }} />
      </div>
    </main>
  );
  if (toStream) return null;
  if (landing === "missing") {
    return nothingHere("This comment doesn't exist.", "postDetail.commentNotFound");
  }
  // While the comment's answer is out, a post answered no waits with it: the
  // link named a comment, and its answer is the one the screen gives.
  if (loading || retryLate || (notFound && landing === "asking")) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 pb-6">
        {header(false)}
        <p className="px-6" data-testid="post-loading">
          Loading…
        </p>
      </main>
    );
  }
  if (notFound) {
    return nothingHere("This post doesn't exist.", "postDetail.notFound");
  }
  // THE POST'S FIRST READ REACHED NO SERVER (PostUnreachable.md:3,
  // PostUnreachable.jsx): the house line's noun form in the failure voice, an
  // outlined Retry under it, in the page's 16px 24px column. A press leaves
  // it standing until the read is 200ms late (PostUnreachable.md:31).
  if (post === null) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col pb-6">
        {header(false)}
        <div className="flex flex-col items-start gap-3 px-6 py-4">
          <TransportError testId="post-transport-error" message={POST_UNREACHABLE} />
          <Button
            testId="post-retry"
            variant="outline"
            size="sm"
            selfStart
            onClick={() => {
              if (retrying) return;
              setRetrying(true);
              refresh();
            }}
          >
            Retry
          </Button>
        </div>
      </main>
    );
  }

  // A REMOVED POST stands as its mark: what survives is the skeleton the card
  // draws — author, timestamp, thread position, and the stance a reader can
  // still take — and the header's menu (Removed.md:11, RemovedOther.md:5).
  const redacted = payloadIsRedacted(post);
  // THE DETAIL CLIP'S VEIL FACE (jakob 2026-09-24): the body veils as one and
  // revealing moves nothing, so this is the same `sensitive` the card's own
  // `BodyRegion` computes (`PostCard.tsx` — `!redacted && bodyIsSensitive`),
  // read here too so the clip above the card can share its veil.
  const sensitive = !redacted && bodyIsSensitive(post);
  // A VIDEO POST'S DETAIL IS ITS OWN BOARD (`screens/PostDetailVideo.jsx`):
  // the clip leaves the card body and stands above it, wearing the full
  // transport, and the card beneath is the post as it always reads. A post of
  // pictures is unchanged — its gallery is still the card's body.
  // A REMOVED RECORD HAS NO CLIP TO RAISE: redaction is record-granular, so
  // the skeleton is the whole card and the placeholder is its body.
  const clip = !redacted && hasVideo(post)
    ? galleryItems(post).find((item) => item.mimeType.startsWith("video/"))
    : undefined;
  // A gallery entry's `src` is optional on the tile because the tile also
  // draws the asset-less reserved region; a DETAIL clip is a clip, so a
  // sourceless one is not one and the card keeps its body.
  const detailClip = clip?.src ? { ...clip, src: clip.src } : undefined;

  return (
    // THE DETAIL'S COLUMN (`DetailColumn`): the post stands directly under the
    // header and the column ends 8px above the bar. No gap of its own between
    // the header and the post: PostDetail draws the card at y 48.
    <main ref={pageRef} onClickCapture={onRowPressed} className="mx-auto flex w-full max-w-2xl flex-col pb-2">
      {/* A REMOVED POST KEEPS THE HEADER'S ⋮ (Removed.md:11, RemovedOther.md:5):
          the reader's post menu whole, or the author's less Edit, Mark as
          sensitive and Remove — `postMenuItems`' `removed`, which the host
          reads off the post. */}
      {header(true)}
      {/* The page's own lines, in the gutter; empty, the slot is nothing at
          all to the layout. */}
      <div className="flex flex-col gap-4 px-6 py-4 empty:hidden">
        {refreshing && (
          <p role="status" aria-live="polite" data-testid="post-refreshing">
            Loading…
          </p>
        )}
      </div>
      {/* THE POST IS A CARD HERE TOO (`PostCard.jsx:363` — `<Card>` for every
          variant, `detail` included). It was the page ground while its own
          comments sat on cards, which is the inverse of the board's emphasis.
          Edge to edge inside the page's gutter, so the card and the feed's
          cards frame their media identically (design/backlog.md item 35). */}
      {/* THE CLIP HEADS THE COLUMN, FLUSH ON THE CARD (ruling 100,
          `PostDetailVideo.jsx:30-33`, `DetailClip.prompt.md:15` — "set the
          clip flush on the card — one block, no gap between them"): the two
          share one wrapper, so the page's stack gap falls above the block
          and never between its halves. Edge to edge like the card's own
          media, and in the page's flow — it scrolls with the page
          (PostDetailVideo.md:5). */}
      <div className="flex flex-col" {...(ownLanding ? {} : { [SEEN_ATTRIBUTE]: post.id })}>
        {/* BETWEEN THE HEADER AND THE POST (PostDetail.md:7; PostDetailVideo.md
            :65 — "under the header", so above a video post's clip too): the
            line that says a fresh read found another version, and whose tap
            brings it in. In this block for its full width, and because an
            empty live region here takes no page gap. */}
        <NewerVersionLine
          shown={newer !== null}
          onSwap={() => land({ kind: "swap" })}
          node={{ path: "postDetail.newerVersion" }}
        />
        {/* A REFRESH THAT DID NOT ARRIVE WITH THE POST ON SCREEN (PostDetail.md
            :15, `PostDetail`'s `read` = `refresh-failed`): the feed's refresh
            shape with the post's noun, directly above the post, which stays
            readable and live under it. Retry reads the post again, and the
            line goes only once that read arrives (:17). A failed thread read
            surfaces inside the sheet instead (web.md "Design guidelines"). */}
        {transportFault === "refresh" && (
          <div className="px-4 pt-2">
            <div className="flex items-center gap-3" {...testAttributes(REFRESH_FAULT)}>
              <TransportError testId="post-refresh-error" message={POST_UNREACHABLE} />
              <Button
                testId="post-refresh-retry"
                variant="outline"
                size="sm"
                node={part(REFRESH_FAULT, "retry")}
                onClick={() => {
                  refresh(lastAsked.current);
                }}
              >
                Retry
              </Button>
            </div>
          </div>
        )}
        {/* THE DETAIL CLIP'S VEIL FACE (jakob 2026-09-24): a sensitive post's
            clip veils IN PLACE, not demoted into the card, and ONE scope spans
            both — `BodyRegion` keys the reveal on the post's own id and
            sensitive signature, the same key the card's `BodyRegion` reads
            (`PostCard.tsx`), so the shared store in `reveal.ts` answers for
            both from one tap. */}
        {detailClip && (
          <BodyRegion
            veiled={sensitive}
            // The clip's media face names whose mark it is (DetailClip.jsx);
            // the card's words beneath leave the line to it, once per post.
            marks={post}
            nodeId={post.id}
            signature={sensitiveSignature(post)}
            testId="post-detail-clip"
          >
            <DetailClip
              src={detailClip.src}
              mimeType={detailClip.mimeType}
              poster={detailClip.poster}
              altText={detailClip.altText}
              sourceRatio={detailClip.sourceRatio}
              durationMs={detailClip.durationMs}
              mediaId={detailClip.mediaId}
              // The viewer is a layer presenting this same clip bigger: while
              // it is up the detail clip has handed its clip over to it
              // (PostDetailVideo.md:57–61).
              behindViewer={viewerAt !== null}
              // The clip's two routes into the viewer — the bar's fullscreen
              // toggle and the clip's own tap (graph.json, `PostDetailVideo`
              // via 19 and via 3; PostDetailVideo.md:35/37). The clip is the
              // post's one attachment, so the viewer opens on it.
              onOpenViewer={() => setViewerAt(0)}
              testId="post-detail-clip"
            />
          </BodyRegion>
        )}
        <PostCard
          post={post}
          variant="detail"
          mediaAbove={detailClip !== undefined}
          // THE POST'S TAP OPENS THE FRAME (graph.json, `PostDetail` via 4 —
          // "detail media → the frame, whole and full-screen"). The feed card's
          // tap opens the post instead, which is why only this variant is
          // handed the route.
          onOpenMedia={(at) => setViewerAt(at)}
          href={`/posts/${postId}`}
          // The registered PostDetail screen's card, keyed by the post's id
          // (`design/designs/canonical/nodes.json`).
          node={{ path: "postDetail.card", key: post.id }}
          // THE SCORE OPENS ITS TRACE, whose back arrow reads `Back to the
          // post` and returns here with this detail's own origin kept.
          scoreOrigin={{ kind: "post", postId: post.id, via: from }}
          // ITS AUTHOR CHIP AND ITS SHEET'S ROWS NAME THE POST, returning here with
          // this detail's own origin kept (ProfileOther.md:73, TagPage.md:35).
          doorFrom={postOrigin(post.id, from)}
          testId="post"
          authorTestId="post-author"
          stanceTestId="post-stance"
          // THE THREAD IS NOT HELD (the freeze governs the post, and the
          // thread is the sheet's own read): its size is the freshest read's,
          // the held version's while one waits behind the line.
          comments={liveComments ?? (newer ?? post).comments.totalCount}
          // THE COUNT RAISES THE THREAD (graph.json: every `comment count`
          // edge advances to `ReplyEntry`), here as on every other board that
          // carries it.
          onOpenComments={() => changeComments(true)}
          onLinkCopied={() => notify(LINK_COPIED)}
          opinions={opinions?.length ?? 0}
          onOpenOpinions={() => setOpinionsOpen(true)}
          citedBy={citing?.length ?? 0}
          onOpenCitedBy={() => setCitedByOpen(true)}
        />
      </div>
      {/* THE ONE COMMENTS SURFACE, raised over this page by the card's count.
          It owns its own read, its expansions and both composers, so the same
          thread stands whether it was raised from here or from a feed card. */}
      <CommentsSheet
        open={commentsOpen}
        onOpenChange={changeComments}
        onClosed={() => noteThreadClosed(postId, true)}
        post={post}
        store={store}
        onCount={setLiveComments}
        refreshToken={threadToken}
        landOn={landTo}
        landAgain={asksAgain}
        // A row's door aims no reply.
        aimReply={aimReply && asksAgain === 0}
        node={{ path: "postDetail.threadSheet" }}
        // Its doors return here, opened with this detail's own origin, the
        // thread up as the reader left it (TagPage.md:91, ProfileOther.md:113).
        from={from}
        overDetail
        resume={resumed}
        resumeEdit={resumeEdit}
      />
      {/* THE POST'S MENU AND WHAT ITS ROWS RAISE, over this page
          (ReaderPostMenu, ReportConfirm), the removed post's among them. */}
      <PostMenuHost
        // An edit begun here is left toward this page, opened as it was, and
        // lands on it with its own way back (`post-edit-route.tsx`).
        editFrom={postOrigin(postId, from)}
        post={post}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        nodes={{
          sheet: { path: "postDetail.menuSheet" },
          row: (row) => ({ path: `postDetail.menuSheet.${row}` }),
          licenseSheet: { path: "postDetail.licenseSheet" },
          reportSheet: { path: "postDetail.reportSheet" },
          // The RemoveConfirm board's dialog (nodes.json, round 23).
          removeDialog: { path: "postDetail.dialog" },
        }}
        testId="post-menu"
        notify={notify}
        // The menu's two readings open the very sheets the count lines raise
        // (CitedBy.md:3, PostOpinions.md:3), reading the lists they count.
        readings={{
          openCitedBy: () => setCitedByOpen(true),
          openOpinions: () => setOpinionsOpen(true),
        }}
        // TAKEN, THE DETAIL STANDS AS REMOVED (RemoveConfirm.md:11): the post
        // wearing its mark lands at once — the freeze lands a redaction
        // whatever else changed — and the detail re-reads behind it, as the
        // reader's own ask, so what stands is the server's whole answer.
        onRemoved={(removed) => {
          land({ kind: "read", fresh: removed, asked: true });
          refresh(true);
        }}
      />
      {/* The post's own count lines' sheets, reading the lists the lines
          count. A comment's ⋮ raises the thread's own copies, stacked over the
          sheet, which are the sheet's to mount. Each wears its
          board's node (nodes.json PostOpinions, CitedBy). */}
      <OpinionsSheet
        open={opinionsOpen}
        onClose={() => setOpinionsOpen(false)}
        on="post"
        opinions={opinions}
        node={{ path: "postDetail.opinionsSheet" }}
        // A holder's profile reads `Back to the post` (ProfileOther.md:73).
        from={postOrigin(postId, from)}
        testId="opinions-sheet"
      />
      <CitedBySheet
        open={citedByOpen}
        onClose={() => setCitedByOpen(false)}
        artifacts={citing}
        node={{ path: "postDetail.citedBySheet" }}
        // A citing post reads `Back to the post` (PostDetail.md:75).
        from={postOrigin(postId, from)}
        testId="cited-by-sheet"
      />
      {/* Where the browser has no platform share sheet the control copies the
          link, and this is what says so (readme §13, the audit answers); the
          menu's aftermath lands here too. */}
      <Snackbar
        testId="post-snackbar"
        node={{ path: "postDetail.snackbar" }}
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismissSnack}
      />
      {/* THE VIEWER, over everything and answering to nothing behind it. Last
          in the tree because it covers the screen: the layer drawn last is the
          layer on top, and it takes no part in the page's own layout. */}
      {viewerAt !== null && (
        <MediaViewer
          items={galleryItems(post)}
          index={viewerAt}
          onClose={() => setViewerAt(null)}
          testId="post-media-viewer"
        />
      )}
    </main>
  );
}
