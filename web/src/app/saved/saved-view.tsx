"use client";

// SAVED — everything the reader kept, as a feed (Saved.md, SavedUndo.md,
// SavedEmpty.md, SavedNone.md; design/designs/canonical/screens/Saved.jsx,
// round 12). Reached from the reader's own profile's ⋮.
//
// ONE MIXED LIST, EACH THING AS ITS KIND'S OWN FEED CARD: a post as the
// feed's `PostCard`, a comment as the `CommentFeedCard`, a person as the
// `ProfileFeedCard` — unchanged and fully live, so the opinion, the kind's own
// act and the share answer here exactly as on the feed. No card anatomy is
// this page's own: no age of the save, no kind label, no heading, no saved
// mark and no unsave control of Saved's own (the quiet-card law).
//
// NEWEST FIRST, BY WHEN THE READER SAVED EACH THING — never by when it was
// written or seen, and never by score.
//
// THE UNSAVE IS THE CARD'S OWN SAVE. Every card's ⋮ leads with `Save` /
// `Unsave`, and here every card is kept, so the row reads `Unsave`: the sheet
// closes, the card leaves, the cards behind it move up, and `Removed from
// Saved.` with `Undo` answers on this page's snackbar.
//
// THE LIST IS THE LAST READ WITH THE READER'S OWN ACTS LAID OVER IT
// (`SavedWrites`). That one rule carries the rest: Undo puts the card back in
// its place (the loaded page still holds it); an unsave made inside a page
// opened from here is gone on return, with no snackbar; a failed unsave brings
// the card back carrying `That didn't go through.` with Retry; a failed Undo's
// card stays on screen carrying that line.
//
// SEARCH ON TOP: the one search law, over the saved set, RUN ON THE SERVER
// (`User.bookmarks(query:)`; api-spec.md "Search", **Saved**). The matcher has
// to see the whole saved set, so a match is found wherever it stands, never
// only within the pages this browser has loaded. The field narrows once typing
// settles; the list on screen stands until the narrowed one arrives, and the
// list is drawn in the order served — people, then content, newest save first
// inside each. A search that finds nothing is SavedNone; a reader who has kept
// nothing meets SavedEmpty, which draws no field.
//
// A HIDDEN ACCOUNT'S THINGS STAY: the hidden list is the feed's, not this
// one's (ruling 49d), so nothing here reads the hidden set.

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { CommentsSheet } from "@/app/comments/comments-sheet";
import { useThreadArrival, useThreadOverList, type NamedThread } from "@/app/comments/thread-over-list";
import type { PostView } from "@/lib/api/content-api";
import { appendDeduped } from "@/lib/api/pagination";
import { fetchSavedPage, type SavedEntry, type SavedPost } from "@/lib/api/saved-api";
import { useSavedWrites } from "@/lib/saved/provider";
import { savedOrigin } from "@/lib/reel/origins";
import { openStream } from "@/lib/reel/stream-session";
import { streamHref } from "@/lib/reel/stream-origin";
import { useHostSnack } from "@/lib/saved/save-row";
import { useAuthGuard } from "@/lib/session/runtime";
import { Button } from "@/lib/ui/button";
import { CollapsingTop } from "@/lib/ui/collapsing-top";
import { CommentFeedCard } from "@/lib/ui/comment-feed-card";
import { tailIndexOf, useApproachingTail } from "@/lib/ui/infinite-list";
import { PageHeader } from "@/lib/ui/page-header";
import { PostCard } from "@/lib/ui/post-card";
import type { TraceOrigin } from "@/lib/score/trace-session";
import { ProfileFeedCard } from "@/lib/ui/profile-feed-card";
import { usePullToRefresh } from "@/lib/ui/pull-to-refresh";
import { scrollHostToTopAnimated, useScrollHost } from "@/lib/ui/scroll-host";
import { ANCHOR_ATTRIBUTE } from "@/lib/ui/scroll-pin";
import { useOriginPlace } from "@/lib/reel/origin-memory";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { LINK_COPIED } from "@/lib/ui/share";
import { Snackbar } from "@/lib/ui/snackbar";
import { TransportError } from "@/lib/ui/transport-error";
import { StageHost } from "@/lib/ui2/media/stage-host";
import { menuSheetNodes } from "@/lib/ui2/overflow-menu";
import { PostMenuHost } from "@/lib/ui2/post-menu-host";
import { SearchBar } from "@/lib/ui2/search-bar";
import { SectionLabel } from "@/lib/ui2/section-label";
import { HelpDialog, HELP_TOPICS } from "@/lib/ui2/help-dialog";
import { HelpDot } from "@/lib/ui2/help-dot";

/** SavedEmpty.md:3, verbatim. */
export const SAVED_EMPTY = "Nothing saved yet.";

/** SavedNone.md:3, verbatim: the line alone (round 88). */
export const SAVED_NONE = "Nothing you've saved carries that name.";

/** Saved.md:107: the header's "?" is named by the subject it explains. */
export const HOW_SEARCHING_WORKS = "How searching works";

/** SavedSearch.md:3, :7 — the people section's caption and its door. */
export const PROFILES = "Profiles";
export const SEE_ALL_PROFILES = "See all profiles";

/** SavedNone.md:7 — the empty state's one action. */
export const SHOW_EVERYTHING = "Show everything";

/** Saved.jsx: the field's placeholder, naming the list it searches. */
export const SEARCH_WHAT_YOU_SAVED = "Search what you saved";

/** The chronicle's load-more fault (design digest item 57; Saved.md). */
export const COULDNT_LOAD_MORE = "Couldn't load more";

/** How long the field waits for typing to settle before Saved narrows. */
export const SAVED_SEARCH_DEBOUNCE_MS = 250;

/** Where a card's doors say the reader came from: `Back to Saved`. */
const FROM = "saved";
/** A card's score opens its trace, whose back arrow reads `Back to Saved` (Saved.md:49). */
const SAVED_ORIGIN: TraceOrigin = { kind: "saved" };

type Entry = SavedEntry & { readonly id: string };

/** The kinds Saved stands as cards; a kind a later slice adds waits for its card. */
function isCardKind(entry: SavedEntry): boolean {
  const kind = entry.node.__typename;
  return kind === "Post" || kind === "Comment" || kind === "User";
}

/** Saved as its clip, or a door in the thread over it, left it: the pages and the query they answer. */
type SavedHeld = {
  readonly entries: readonly Entry[];
  readonly endCursor: string | null;
  readonly hasNextPage: boolean;
  readonly hasMorePeople: boolean;
  readonly query: string;
  readonly listQuery: string | null;
};

function entriesOf(items: readonly SavedEntry[]): Entry[] {
  return items.filter(isCardKind).map((entry) => ({ ...entry, id: entry.node.id }));
}

export function SavedScreen({
  searchDebounceMs = SAVED_SEARCH_DEBOUNCE_MS,
  thread = null,
}: {
  /** The thread the address names, on the way back to it over this list. */
  thread?: NamedThread | null;
  /** Test injection — how long the field waits for typing to settle. */
  searchDebounceMs?: number;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const host = useScrollHost();
  const writes = useSavedWrites();
  const { snack, notify, dismiss } = useHostSnack();
  // BACK FROM THE STREAM LANDS WHERE THE READER WAS (Reel.md:113): the list as
  // it stood when its clip opened the stream, and the place (`origin-memory.ts`).
  const phase = useAuthPhase();
  const account = useActiveAccountId();
  const reader = phase === "signedIn" ? account : null;
  const arrival = useThreadArrival(reader, (list) => list === FROM, thread);
  const origin = useOriginPlace<SavedHeld>("saved", reader, host, arrival !== null);
  const returned = origin.returned;

  const [entries, setEntries] = useState<readonly Entry[]>(returned?.entries ?? []);
  const [endCursor, setEndCursor] = useState<string | null>(returned?.endCursor ?? null);
  const [hasNextPage, setHasNextPage] = useState(returned?.hasNextPage ?? false);
  const [loading, setLoading] = useState(returned === null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  // What the reader typed, and the query the list on screen answers — null
  // until the first read lands. They differ while typing settles and while
  // the narrowed read is on its way.
  const [query, setQuery] = useState(returned?.query ?? "");
  const [listQuery, setListQuery] = useState<string | null>(returned?.listQuery ?? null);
  // SEE ALL PROFILES NARROWS TO THE PEOPLE ALONE (SavedSearch.md:17): every
  // matched person, the query kept, until the field is emptied (:21).
  const [peopleOnly, setPeopleOnly] = useState(false);
  const peopleOnlyRef = useRef(false);
  // More saved people match than the capped section serves (SavedSearch.md:7).
  const [hasMorePeople, setHasMorePeople] = useState(returned?.hasMorePeople ?? false);
  // The feed's own two hosted sheets: a post card's menu, and the thread its
  // comment count raises — over this page, as over the feed.
  const [menuPost, setMenuPost] = useState<PostView | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [help, setHelp] = useState(false);
  // A door followed in the thread comes back to it, over this list
  // (PostDetail.md:77).
  const raised = useThreadOverList(reader, FROM, arrival, () =>
    entries.filter((entry) => writes.kept(entry.id, entry.bookmarkedAt) !== null).map((entry) => entry.node),
  );
  const [commentsPost, setCommentsPost] = useState<PostView | null>(raised?.post ?? null);
  const [commentsOpen, setCommentsOpen] = useState(raised !== null);
  const [liveComments, setLiveComments] = useState<{ id: string; total: number } | null>(null);
  // Which read is live: a pull or a new query fires a new one, and an older
  // one — a first page or a next page — resolving afterwards must not
  // overwrite it.
  const request = useRef(0);
  // The query the list on screen answers, for the reads that continue it.
  const listQueryRef = useRef<string | null>(returned?.listQuery ?? null);

  /** The first page of Saved narrowed by `asked` (blank: the whole list). */
  const read = useCallback(
    (asked: string, people: boolean = false) => {
      const mine = (request.current += 1);
      void (async () => {
        const outcome = await guard.run(() => fetchSavedPage(client, null, asked, people));
        if (mine !== request.current) return;
        setLoading(false);
        if (outcome.kind !== "success") {
          setFailed(true);
          // A FAILED REFRESH keeps the cards on screen; a failed NEW QUERY
          // must not leave another query's cards standing as its answer.
          if (asked !== listQueryRef.current) {
            listQueryRef.current = asked;
            setListQuery(asked);
            setEntries([]);
            setEndCursor(null);
            setHasNextPage(false);
          }
          return;
        }
        // A FRESH LOAD: the cards' lines go (RowSigning.md:17), and the overlay
        // steps aside for what the read now says.
        writes.settle();
        listQueryRef.current = asked;
        setListQuery(asked);
        setFailed(false);
        setMoreFailed(false);
        setEntries(entriesOf(outcome.value.items));
        setEndCursor(outcome.value.endCursor);
        setHasNextPage(outcome.value.hasNextPage);
        peopleOnlyRef.current = people;
        setHasMorePeople(outcome.value.hasMorePeople);
      })();
    },
    [client, guard, writes],
  );

  // THE FIELD NARROWS ONCE TYPING SETTLES: every keystroke would otherwise be a
  // read, and only the last one's answer could ever stand. Clearing the field asks for
  // the whole list at once. The first arrival is this same read, blank.
  const asked = query.trim();
  const arrived = useRef(false);
  // A RETURN FROM THE STREAM READS NOTHING: its pages are the ones left, the
  // answer to the query it left — until the reader asks for another.
  const restoredAsk = useRef(returned === null ? null : returned.query.trim());
  useEffect(() => {
    if (restoredAsk.current === asked) {
      arrived.current = true;
      return;
    }
    restoredAsk.current = null;
    // The door's narrowing asks at once, as a filter's Done does.
    const people = peopleOnly && asked !== "";
    const wait = !arrived.current || asked === "" || people !== peopleOnlyRef.current ? 0 : searchDebounceMs;
    arrived.current = true;
    const timer = setTimeout(() => read(asked, people), wait);
    return () => {
      clearTimeout(timer);
      request.current += 1;
    };
  }, [asked, peopleOnly, read, searchDebounceMs]);

  // Saved pull-down on (Saved.md): the platform's own refresh, through the
  // same read the first arrival takes, of the list the field asks for.
  const { release } = origin;
  const onPull = useCallback(() => {
    release();
    setLoading(true);
    read(asked, peopleOnly && asked !== "");
  }, [release, read, asked, peopleOnly]);
  usePullToRefresh({ host, onPull });

  // THE NEXT PAGE OF THE SAME LIST: a narrowed list pages on cursors of its
  // own, so the next page carries the query its first page answered.
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasNextPage || endCursor === null) return;
    const mine = request.current;
    setLoadingMore(true);
    setMoreFailed(false);
    const outcome = await guard.run(() => fetchSavedPage(client, endCursor, listQueryRef.current ?? "", peopleOnlyRef.current));
    setLoadingMore(false);
    // A new read replaced the list this page continued.
    if (mine !== request.current) return;
    if (outcome.kind !== "success") {
      // THE CARDS ON SCREEN STAY, and the fault ends the list (Saved.md).
      setMoreFailed(true);
      return;
    }
    setEntries((current) => appendDeduped(current, entriesOf(outcome.value.items)));
    setEndCursor(outcome.value.endCursor);
    setHasNextPage(outcome.value.hasNextPage);
  }, [client, guard, loadingMore, hasNextPage, endCursor]);

  /** The field: emptied, Saved stands whole again, the people narrowing gone (SavedSearch.md:21). */
  const changeQuery = (next: string) => {
    setQuery(next);
    if (next.trim() === "") setPeopleOnly(false);
  };

  const searching = asked !== "";
  const narrowed = listQuery !== null && listQuery !== "";

  // What the reader still keeps, plus a card whose Undo did not go through,
  // which stays carrying its line — in the order the server served them.
  const shown = entries.filter(
    (entry) =>
      writes.kept(entry.id, entry.bookmarkedAt) !== null || writes.failure(entry.id)?.kind === "restore",
  );

  // The watch is rebuilt only when `loadMore` changes — a page landed, a fresh
  // cursor — never on a render that changed nothing (`infinite-list.ts`).
  const tailRef = useApproachingTail({
    root: host,
    onReach: loadMore,
    enabled: hasNextPage && !moreFailed,
  });
  const tailIndex = tailIndexOf(shown.length);

  // THE SECTIONS UNDER A QUERY (SavedSearch.md:3-11, :19; Saved.md:111): the
  // people first, then the content, in the order served. WHAT STANDS DECIDES
  // (jakob 2026-12-16, point f): `Profiles` and its door stand only where
  // another kind stands beside the people; the people standing alone hold
  // every match with neither; the content never takes a caption of its own.
  const people = narrowed ? shown.filter((entry) => entry.node.__typename === "User") : [];
  const sectioned = people.length > 0 && people.length < shown.length;
  const lastPerson = sectioned ? shown.findIndex((entry) => entry.node.__typename !== "User") - 1 : -1;

  // FOCUS AFTER A CARD'S UNSAVE LANDS (Saved.md; the K13 focus law): the next
  // card, else the previous, else the empty state.
  const cards = useRef(new Map<string, HTMLDivElement>());
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const before = useRef<readonly string[]>([]);
  const shownIds = shown.map((entry) => entry.id).join(" ");
  useEffect(() => {
    const now = shownIds === "" ? [] : shownIds.split(" ");
    const previous = before.current;
    before.current = now;
    const gone = previous.filter((id) => !now.includes(id) && writes.touched(id));
    if (gone.length !== 1) return;
    const at = previous.indexOf(gone[0]!);
    const next = previous.slice(at + 1).find((id) => now.includes(id));
    const prior = [...previous.slice(0, at)].reverse().find((id) => now.includes(id));
    const card = cards.current.get(next ?? prior ?? "");
    const target = card?.querySelector<HTMLElement>("a[href], button") ?? emptyRef.current;
    target?.focus();
  }, [shownIds, writes]);

  // The list as it stands, for its way back.
  const asItStands = (): SavedHeld => ({
    entries,
    endCursor,
    hasNextPage,
    hasMorePeople,
    query,
    listQuery: listQueryRef.current,
  });

  // A PORTRAIT CLIP'S TAP OPENS THE STREAM OVER SAVED'S CARDS (Saved.md: "the
  // stream opens on that clip, Saved's cards narrowed to their portrait clips
  // in Saved's order"; Reel.md:3), the cards on screen first and past them
  // Saved's own next pages under the query this list answers — never a
  // ranking. Its way back reads `Back to Saved` (`streamBack`).
  const openSavedStream = (startId: string) => {
    origin.hold(asItStands());
    openStream({
      origin: { kind: "saved" },
      rows: shown.map((entry) => entry.node).filter((node): node is SavedPost => node.__typename === "Post"),
      startId,
      more:
        endCursor === null
          ? null
          : savedOrigin({ client, guard, after: endCursor, query: listQueryRef.current ?? "" }),
      hasMore: hasNextPage,
    });
  };

  const nothingShown = !loading && !failed && shown.length === 0 && !hasNextPage && !loadingMore;
  // SAVEDEMPTY is the whole list holding nothing, and draws no field: it
  // arrives with the first thing saved. A query still standing keeps the
  // field, so `Show everything` is the way back.
  const empty = nothingShown && !narrowed && !searching;
  // SAVEDNONE is the server's answer to a standing query holding nothing; it
  // stands while the next keystroke's answer is on its way, and goes the
  // moment the field is cleared.
  const none = nothingShown && narrowed && searching;
  const fielded = !empty && (shown.length > 0 || searching || narrowed);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col">
      {/* THE HEADER AND THE FIELD COLLAPSE ON THE WAY DOWN AND RETURN ON THE
          WAY UP, and a reader three screens down summons Back to top with
          them; its tap goes up, animated, and never re-reads. ONE BLOCK: the
          board stacks the header and the field with no gap of their own
          (Saved.jsx), so the region's column gap never opens between them.
          FLUSH: what stands under it — the list, SavedNone, SavedEmpty — keeps
          its own 8px top, as the boards draw it. */}
      <CollapsingTop flush onBackToTop={() => scrollHostToTopAnimated(host)}>
        <div className="flex flex-col">
          <PageHeader
            title="Saved"
            backHref="/profile"
            backLabel="Back to your profile"
            backScroll={false}
            backTestId="saved-back"
            node={{ path: "saved.header" }}
            // THE PAGE'S ONE "?" (Saved.md:107, :109): at the header's trailing
            // edge wherever the search field stands, never on SavedEmpty, which
            // draws no field.
            action={
              fielded ? (
                <HelpDot ariaLabel={HOW_SEARCHING_WORKS} onOpen={() => setHelp(true)} node={{ path: "saved.header.help" }} />
              ) : undefined
            }
          />
          {fielded && (
            <SearchBar
              query={query}
              onChange={changeQuery}
              placeholder={SEARCH_WHAT_YOU_SAVED}
              ariaLabel={SEARCH_WHAT_YOU_SAVED}
              node={{ path: "saved.searchField" }}
            />
          )}
        </div>
      </CollapsingTop>
      {loading && entries.length === 0 && (
        <p role="status" aria-live="polite" data-testid="saved-loading" className="px-4 pt-2">
          Loading…
        </p>
      )}
      {failed && entries.length === 0 && !loading && (
        <div className="flex items-center gap-3 px-4 pt-2">
          <TransportError testId="saved-transport-error" />
          <Button
            testId="saved-retry"
            variant="outline"
            size="sm"
            onClick={() => {
              setLoading(true);
              read(asked);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {empty && (
        // SAVEDEMPTY: words only — no action button, no error colour, and the
        // save named in words, never drawn as its glyph. `saved.empty` is the
        // empty state's own box (EmptyState.jsx); the board's 8px 24px wrapper
        // around it is the page's, unregistered (SavedEmpty.jsx).
        <div className="px-6 py-2">
          <div className="flex flex-col items-start gap-3 py-2" data-testid="saved.empty">
            <p
              ref={emptyRef}
              tabIndex={-1}
              data-testid="saved.empty.title"
              className="text-body-medium text-on-surface-variant outline-none"
            >
              {SAVED_EMPTY}
            </p>
          </div>
        </div>
      )}
      {none && (
        // SAVEDNONE: the reader's own search found nothing — the field keeps
        // the query, and the one way back clears it. The node and its
        // wrapper as SavedEmpty's (SavedNone.jsx).
        <div className="px-6 py-2">
          <div className="flex flex-col items-start gap-3 py-2" data-testid="saved.empty">
            <p
              ref={emptyRef}
              tabIndex={-1}
              data-testid="saved.empty.title"
              className="text-body-medium text-on-surface-variant outline-none"
            >
              {SAVED_NONE}
            </p>
            <Button
              testId="saved-none-action"
              node={{ path: "saved.empty.action" }}
              variant="outline"
              size="sm"
              selfStart
              onClick={() => changeQuery("")}
            >
              {SHOW_EVERYTHING}
            </Button>
          </div>
        </div>
      )}
      {shown.length > 0 && (
        // THE FEED'S ONE STAGE (Saved.md): at most one clip plays, and the
        // stage re-elects at the list's hard top, by the feed's law.
        <StageHost>
          <ul data-testid="saved-list" className="m-0 flex list-none flex-col gap-2 p-0 pt-2">
            {shown.map((entry, index) => (
              <Fragment key={entry.id}>
              {sectioned && index === 0 && (
                <li role="none">
                  <SectionLabel node={{ path: "saved.profilesLabel" }}>{PROFILES}</SectionLabel>
                </li>
              )}
              <li
                data-saved-id={entry.id}
                {...{ [ANCHOR_ATTRIBUTE]: entry.id }}
                ref={index === tailIndex ? tailRef : undefined}
              >
                <div
                  ref={(element) => {
                    if (element === null) cards.current.delete(entry.id);
                    else cards.current.set(entry.id, element);
                  }}
                >
                <SavedCard
                  entry={entry}
                  notify={notify}
                  comments={(post) =>
                    liveComments?.id === post.id ? liveComments.total : post.comments.totalCount
                  }
                  onOpenComments={(post) => {
                    setCommentsPost(post);
                    setCommentsOpen(true);
                  }}
                  onOpenMenu={(post) => {
                    setMenuPost(post);
                    setMenuOpen(true);
                  }}
                  menuOpenFor={menuOpen ? (menuPost?.id ?? null) : null}
                  onOpenStream={openSavedStream}
                />
                </div>
              </li>
              {/* The people section closes with its door, where more match
                  beside another kind (SavedSearch.md:7, :9). */}
              {index === lastPerson && hasMorePeople && (
                <li role="none" className="flex px-2">
                  <Button
                    testId="saved-profiles-door"
                    node={{ path: "saved.profilesDoor" }}
                    variant="text"
                    size="sm"
                    onClick={() => setPeopleOnly(true)}
                  >
                    {SEE_ALL_PROFILES}
                  </Button>
                </li>
              )}
              </Fragment>
            ))}
          </ul>
        </StageHost>
      )}
      {moreFailed && (
        <div className="flex items-center gap-3 px-4 pt-3" role="alert">
          <span className="text-body-medium text-error" data-testid="saved-more-failed">
            {COULDNT_LOAD_MORE}
          </span>
          <Button
            testId="saved-more-retry"
            variant="text"
            size="sm"
            onClick={() => void loadMore()}
          >
            Retry
          </Button>
        </div>
      )}
      {loadingMore && (
        <p role="status" aria-live="polite" data-testid="saved-loading-more" className="px-4 pt-3">
          Loading…
        </p>
      )}
      <Snackbar
        testId="saved-snackbar"
        node={{ path: "saved.snackbar" }}
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismiss}
      />
      {/* A POST CARD'S MENU, OVER SAVED: the reader's menu every post card
          opens, its Unsave first, its aftermath on this page's snackbar. */}
      <PostMenuHost
        post={menuPost}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        // SavedPostMenu: `saved.menuSheet` and its rows.
        nodes={menuSheetNodes("saved")}
        testId="saved-menu"
        // AN EDIT BEGUN HERE names this list on its landing: a clip at least as
        // tall as it is wide lands on the one-clip stream whose back disc reads
        // Back to Saved (Reel.md:23, :263; EditCompose.md:133, seam 694 point 4).
        editFrom={FROM}
        notify={notify}
        // A kept post the reader removes keeps its place on the shelf, wearing
        // its mark (RM-G9's build word; History.md:43's "keeps its place").
        onRemoved={(removed) =>
          setEntries((current) =>
            current.map((entry) =>
              entry.node.__typename === "Post" && entry.node.id === removed.id
                ? { ...entry, node: { ...entry.node, removal: removed.removal } }
                : entry,
            ),
          )
        }
      />
      {commentsPost !== null && (
        <CommentsSheet
          open={commentsOpen}
          onOpenChange={setCommentsOpen}
          post={commentsPost}
          onCount={(total) => setLiveComments({ id: commentsPost.id, total })}
          // Its doors come back to it, over Saved.
          from={FROM}
          overList
          holdList={() => origin.hold(asItStands(), true)}
          resume={raised?.thread ?? null}
          landOn={raised?.post.id === commentsPost.id ? raised.landOn : null}
        />
      )}
      <HelpDialog open={help} onClose={() => setHelp(false)} topic={HELP_TOPICS.searchingSaved} testId="saved-help-dialog" />
    </main>
  );
}

/** One kept thing, as its kind's own feed card. */
function SavedCard({
  entry,
  notify,
  comments,
  onOpenComments,
  onOpenMenu,
  menuOpenFor,
  onOpenStream,
}: {
  entry: Entry;
  notify: ReturnType<typeof useHostSnack>["notify"];
  comments: (post: SavedPost) => number;
  onOpenComments: (post: SavedPost) => void;
  onOpenMenu: (post: SavedPost) => void;
  menuOpenFor: string | null;
  /** A portrait clip's tap: the stream over Saved's cards, opened on this one. */
  onOpenStream: (startId: string) => void;
}) {
  const viewerId = useActiveAccountId();
  const node = entry.node;
  const copied = () => notify(LINK_COPIED);
  // THE READER'S OWN NAME AND PICTURE ARE INERT HERE (jakob's hand test
  // 2026-12-10, 1.12.4): their profile is no layer over Saved, so the chip's door
  // would lead away from the list and Back past it. Other authors stay doors.
  const ownAuthor = (author: { readonly id: string } | null | undefined) =>
    viewerId !== null && author?.id === viewerId;
  switch (node.__typename) {
    case "Post":
      return (
        <PostCard
          post={node}
          // Each card keeps its kind's own name on the page (Saved.jsx),
          // keyed by the record's own identity, as the feed keys its cards.
          node={{ path: "saved.card", key: node.id }}
          scoreOrigin={SAVED_ORIGIN}
          href={`/posts/${node.id}?from=${FROM}`}
          shareHref={`/posts/${node.id}`}
          stream={{ href: streamHref(node.id), onOpen: () => onOpenStream(node.id) }}
          testId={`saved-post-${node.id}`}
          authorTestId={`saved-author-${node.id}`}
          authorHere={ownAuthor(node.author)}
          doorFrom={FROM}
          stanceTestId={`saved-stance-${node.id}`}
          comments={comments(node)}
          onOpenComments={() => onOpenComments(node)}
          onLinkCopied={copied}
          onOpenMenu={() => onOpenMenu(node)}
          menuOpen={menuOpenFor === node.id}
        />
      );
    case "Comment":
      return (
        <CommentFeedCard
          comment={node}
          from={FROM}
          node={{ path: "saved.commentCard", key: node.id }}
          authorHere={ownAuthor(node.author)}
          scoreOrigin={SAVED_ORIGIN}
          testId={`saved-comment-${node.id}`}
          onNotify={notify}
          onLinkCopied={copied}
        />
      );
    case "User":
      return (
        <ProfileFeedCard
          person={node}
          href={`/u/${node.handle}?from=${FROM}`}
          node={{ path: "saved.profileCard", key: node.id }}
          scoreOrigin={SAVED_ORIGIN}
          testId={`saved-person-${node.id}`}
          onNotify={notify}
          onLinkCopied={copied}
        />
      );
    default:
      return null;
  }
}
