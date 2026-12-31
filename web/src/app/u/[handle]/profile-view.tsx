"use client";

// THE PROFILE (design/designs/canonical/screens/Profile.jsx, ProfileOther.jsx,
// ProfileDeleted.jsx, ProfileApplicant.jsx; `_shared.jsx` `ProfileOwnBody`,
// `ProfileOtherBody`, `ProfileDeletedBody`). One surface, the `profile`
// registry prefix, shared by /profile (the reader's own tab ROOT) and
// /u/<handle> (a drill-in):
//
// - The own root wears the band (`ProfileBand`): the mark, then the gear,
//   chats and the bell. A drill-in wears the header bar, titled with the
//   person's handle and carrying the way back alone — a deleted account's
//   titled with nothing, the handle having gone with it.
// - Under it the compact `ProfileHeader` and its one actions row: Edit
//   profile, Invites and the ⋮ on your own page; the wide opinion, Message and
//   the ⋮ on someone else's; the opinion and the ⋮ on a deleted account's.
// - Then the tab row and the list below it, the next page arriving as the
//   reader keeps going: on Posts the person's posts as post cards
//   (`profile-posts.tsx`, ProfilePosts.md), on Comments their comments as
//   comment cards (`profile-comments.tsx`, ProfileComments.md), on Everything
//   the chronicle, one act to a card, newest first.
//
// THE COLUMN SPENDS NO GAP. A flex gap is spent on every child, CollapsingTop's
// zero-height sentinel and the empty slots included, which put 16px of
// nothing under the header; each slot carries its own spacing instead.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";

import { fetchMe, type MeUser } from "@/lib/api/auth-api";
import { appendDeduped } from "@/lib/api/pagination";
import { useSeenOnOpen } from "@/lib/history/seen-tracker";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useKeyOnDevice } from "@/lib/identity/use-key-on-device";
import { useHoldBeneathAsk } from "@/lib/legal/left-screen";
import { RestoreCard } from "@/app/applicant-status";
import { CollapsingTop } from "@/lib/ui/collapsing-top";
import type { PostView } from "@/lib/api/content-api";
import { withRemoval } from "@/lib/api/removal-api";
import {
  fetchMyProfile,
  fetchProfileByHandle,
  fetchProfileChronicle,
  fetchProfileComments,
  fetchProfileFigures,
  fetchProfilePosts,
  isSettlingEntry,
  type ChronicleFilter,
  type ChronicleRow,
  type ProfileCommentView,
  type ProfileFigures,
  type ProfileView as Profile,
} from "@/lib/api/profile-api";
import {
  forgetProfileView,
  holdProfileUnderThread,
  recallProfileView,
  rememberProfilePlace,
  rememberProfileView,
  type HeldProfileList,
} from "@/lib/profile/profile-memory";
import { chronicleOrigin, chroniclePostIds, profileOrigin } from "@/lib/reel/origins";
import { readPostCards } from "@/lib/reel/search-stream";
import { isStreamClip } from "@/lib/reel/stream-clip";
import { streamHref } from "@/lib/reel/stream-origin";
import type { PostView as StreamCard } from "@/lib/api/content-api";
import { openStream } from "@/lib/reel/stream-session";
import type { TraceOrigin } from "@/lib/score/trace-session";
import { usePinnedPlace, type ScrollPlace } from "@/lib/ui/scroll-pin";
import { useThreadArrival, useThreadOverList, type NamedThread } from "@/app/comments/thread-over-list";
import { COMMENTS_NODE, ProfileCommentsList } from "./profile-comments";
import { POSTS_NODE, ProfilePostsList } from "./profile-posts";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useReaderIsApplicant } from "@/lib/session/reader-state";
import { useAuthGuard } from "@/lib/session/runtime";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { personSubject } from "@/lib/stance/stance-subject";
import { StatusBanners } from "@/app/status-banners";
import { Button, buttonClassName } from "@/lib/ui/button";
import { CograBand } from "@/lib/ui/cogra-band";
import { instance, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { InlineAction } from "@/lib/ui2/inline-action";
import { MoreFault } from "@/lib/ui2/more-fault";
import { EmptyState } from "@/lib/ui/empty-state";
import { Icon } from "@/lib/ui/icons";
import { tailIndexOf, useApproachingTail } from "@/lib/ui/infinite-list";
import { JoinPrompt } from "@/lib/ui/join-prompt";
import { KeyGoneCard, KeyGoneOr } from "@/lib/ui/key-gone";
import { PageHeader } from "@/lib/ui/page-header";
import { ProfileHeader } from "@/lib/ui/profile-header";
import { usePullToRefresh } from "@/lib/ui/pull-to-refresh";
import { useScrollHost } from "@/lib/ui/scroll-host";
import { StanceControl } from "@/lib/ui/stance-control";
import { ladderAge } from "@/lib/ui/timestamp";
import { TransportError } from "@/lib/ui/transport-error";
import { ContentRow, type ContentRowDisc } from "@/lib/ui2/content-row";
import { TabBar, type Tab } from "@/lib/ui2/tab-bar";
import { opensVouchBackOn, VOUCHED_IN_PATH, vouchBackVariant } from "@/lib/vouch/vouch-back";
import { useComfortLine } from "@/lib/saved/comfort-line";
import { useHostSnack } from "@/lib/saved/save-row";
import { RowLine } from "@/lib/ui/row-line";
import { useProfileChange, useProfileChangesLanded } from "@/lib/profile/profile-change";
import {
  signedProfileAsked,
  signedProfileRead,
  useSignedProfile,
  withSigned,
} from "@/lib/profile/signed-profile";
import { usePicturePick } from "@/app/profile/picture/use-picture-pick";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";
import { Snackbar } from "@/lib/ui/snackbar";
import { backFor, parsePersonOrigin, personOrigin } from "@/lib/ui/back-origin";
import { opinionsHref } from "@/lib/profile/opinions-route";
import { knownOwnHandle, OWN_PROFILE_ROOT } from "@/lib/profile/own-profile-route";
import { notificationsHref } from "@/lib/notifications/origin";
import { firstArrival, useBellLit, useFreshRootBell } from "@/lib/notifications/bell";
import { ProfileMenu } from "@/lib/ui2/profile-menu";

/** The chronicle's tab row (`_shared.jsx` `CHRONICLE_TABS`, `CHRONICLE_TABS_LABEL`). */
const CHRONICLE_TABS: readonly Tab<ChronicleFilter>[] = [
  { id: "posts", icon: "dynamic_feed", label: "Posts" },
  { id: "comments", icon: "chat_bubble", label: "Comments" },
  { id: "everything", icon: "history", label: "Everything" },
];
export const CHRONICLE_TABS_LABEL = "What the chronicle shows";

/** ProfileApplicant.md:17. */
export const INVITE_LOCKED = "You can invite once you're in.";
/** ProfileApplicant.md:21 — the applicant-foot family's `once you're in`. */
export const APPLICANT_CHRONICLE_EMPTY = "Nothing here yet.";
/**
 * The Everything tab's FIRST page that did not arrive (Profile.md:119,
 * ProfileOther.md:127; `_shared.jsx` `ChronicleRows`): the first-page family's
 * line, `this activity` (jakob 2026-11-30, 10).
 */
export const CHRONICLE_FIRST_PAGE_FAULT = "Can't reach the server — this activity can't load right now.";
/**
 * A card tab's FIRST page that did not arrive (ProfilePosts.md:25,
 * ProfileComments.md:29; `_shared.jsx` `ProfileTabFirstPage`): the house
 * line's noun form (copy-voice *A read with nothing loaded*).
 */
export function tabFirstPageFault(tab: "posts" | "comments"): string {
  return `Can't reach the server — ${tab} can't load right now.`;
}
/**
 * A pull that did not arrive over a tab's list (Profile.md:103, ProfileOther.md:117,
 * ProfilePosts.md:35, ProfilePostsOwn.md:43, ProfileComments.md:39, ProfileCommentsOwn.md:43).
 */
export const PROFILE_REFRESH_FAULT = "Can't reach the server — this profile can't load right now.";
/**
 * Whether a failed pull says the profile's line over a tab showing `shown`
 * items. The boards draw it over items only; a failed pull over an empty tab
 * is unruled (design seam, round 83 part h, H6) and keeps the tab's first-page
 * fault. Ruling the line over an empty tab too is this one line.
 */
export function pullFaultStands(shown: number): boolean {
  return shown > 0;
}
/** How long a page may take before `Loading…` stands for it (Profile.md:47, ProfilePosts.md:23). */
export const LOADING_AFTER_MS = 200;

const PROFILE_UNREACHABLE = "Can't reach the server — this profile can't load right now.";

const CHRONICLE: DataNode = { path: "profile.chronicle" };
/** The bar's back arrow (`PageHeader`'s `back` part under `profile.header`). */
const BACK_ARROW = "profile.header.back";
const IDENTITY: DataNode = { path: "profile.identity" };
const ROW = (name: string): DataNode => ({ path: `profile.identity.actionRow.${name}` });

/**
 * WHAT AN ARRIVAL DOES WITH THE LIST BELOW THE TAB ROW. A first arrival lands
 * on Posts and reads it alone (ProfilePosts.md:7, ProfileOther.md:21,
 * Profile.md:25 — every profile, from any door); a return keeps the view —
 * Posts, Comments or Everything — it came back to as it was left; a pull
 * re-reads the tab on screen and keeps it (ProfilePosts.md:85 — the profile
 * refreshes; nothing says the tab moves).
 */
type ListArrival = "land" | "keep" | ChronicleFilter;

export function ProfileScreen({
  handle,
  store = identityStore,
  from = null,
  thread = null,
}: {
  /** The thread the address names, on the way back to it over the posts view. */
  thread?: NamedThread | null;
  handle: string | null;
  /** Test injection. */
  store?: IdentityStore;
  /** The surface the reader came from, which the back arrow names (`saved`). */
  from?: string | null;
}) {
  // THE PAGE'S ONE SNACKBAR (`profile.snackbar`): the ⋮'s aftermath —
  // `Saved.`, `Removed from Saved.` with `Undo`, a copied link, a report —
  // and the applicant's locked Invites.
  const { snack, notify, dismiss } = useHostSnack();
  const keyOnDevice = useKeyOnDevice(store);
  const client = useApolloClient();
  const guard = useAuthGuard();
  const phase = useAuthPhase();
  const host = useScrollHost();
  const router = useRouter();
  // THE BELL ON THE OWN PROFILE ROOT (Profile.md:3, :41): lit only on this
  // root's fresh load — its first arrival in the page load — and never by a
  // return (FeedUnread.md:3, :9).
  const account = useActiveAccountId();
  const reader = handle === null && phase === "signedIn" ? account : null;
  const [freshRoot] = useState(() => firstArrival(reader, "profile"));
  useFreshRootBell(reader, freshRoot);
  const bellIsLit = useBellLit(reader);

  // THE WAY BACK LANDS WHERE THE READER LEFT (Reel.md:87; ProfilePosts.md:79;
  // ProfileComments.md:83): a profile left from a tab view — through the
  // stream, a card's post or its trace, a comment's thread, a chronicle act's
  // post — comes back on that
  // view, its cards, its paging and its place, and its own back arrow keeps the
  // origin it was opened with (`profile-memory.ts`). Read once, at mount.
  const memoryReader = phase === "signedIn" ? account : null;
  const arrival = useThreadArrival(
    memoryReader,
    (list) =>
      handle === null
        ? list === "profile"
        : parsePersonOrigin(list)?.handle.toLowerCase() === handle.toLowerCase(),
    thread,
  );
  const [returned] = useState(() => recallProfileView(memoryReader, handle, from, arrival !== null));
  const openedFrom = from ?? returned?.from ?? null;
  // A door followed in the thread over the posts view comes back to it there
  // (PostDetail.md:77), once: a turn of the tabs is no way back.
  const raised = useThreadOverList(
    memoryReader,
    handle === null ? "profile" : personOrigin(returned?.profile.handle ?? handle, openedFrom),
    arrival,
    () => (returned?.list.tab === "posts" ? returned.list.posts : []),
  );
  const [threadAgain, setThreadAgain] = useState(raised);
  const held: HeldProfileList | null = returned?.list ?? null;

  const [profile, setProfile] = useState<Profile | null>(returned?.profile ?? null);
  const [own, setOwn] = useState(returned?.own ?? false);
  // THE READER IS AN APPLICANT by the session's one reader state
  // (`reader-state.ts`) — the Invites lock, the empty chronicle's line and a
  // comment card's Reply all read it, never a verdict of this page's own.
  const applicant = useReaderIsApplicant();
  const [loading, setLoading] = useState(returned === null);
  // The unreachable page's own Retry: its fault stands until the read is
  // 200ms late (ProfileUnreachable.md:19).
  const [retrying, setRetrying] = useState(false);
  const retryLate = useSlowAnswer(retrying);
  const [notFound, setNotFound] = useState(false);
  const [transportFailed, setTransportFailed] = useState(false);
  // EVERY PROFILE LANDS ON POSTS, from any door (ProfilePosts.md:7,
  // ProfileOther.md:21, Profile.md:25); a return stands on the tab it left.
  const [filter, setFilter] = useState<ChronicleFilter>(held?.tab ?? "posts");
  const [rows, setRows] = useState<readonly ChronicleRow[]>(held?.tab === "everything" ? held.rows : []);
  // THE POSTS VIEW'S CARDS (ProfilePosts.md:3), in the order the read serves.
  const [posts, setPosts] = useState<readonly PostView[]>(held?.tab === "posts" ? held.posts : []);
  // THE COMMENTS VIEW'S CARDS (ProfileComments.md:3), in the order the read serves.
  const [comments, setComments] = useState<readonly ProfileCommentView[]>(
    held?.tab === "comments" ? held.comments : [],
  );
  const [rowsLoading, setRowsLoading] = useState(false);
  // Which read the list last asked for, as state the render can read.
  const [pageAsk, setPageAsk] = useState(0);
  const [pageFailed, setPageFailed] = useState(false);
  // A pull that did not arrive while a tab's list stands (Profile.md:103,
  // ProfileOther.md:117, ProfilePosts.md:35, ProfileComments.md:39): said
  // above the first item, the items staying, never the next page's line.
  const [pullFailed, setPullFailed] = useState(false);
  // How many items the lit tab shows, for reads that resolve after a render.
  const shownOnTab = useRef(0);
  const [endCursor, setEndCursor] = useState<string | null>(returned?.endCursor ?? null);
  const [hasMore, setHasMore] = useState(returned?.hasNextPage ?? false);
  const [joinOpen, setJoinOpen] = useState(false);
  // The viewer's own read, kept for the one profile it changes: the member
  // who vouched them in, whose anchor opens the vouch-back.
  const [viewer, setViewer] = useState<MeUser | null>(returned?.viewer ?? null);
  // THE HEADER'S FIGURES (`ProfileFigures`), read beside the profile: until
  // they answer — or where the read fails — the header draws no figures cell
  // rather than a number it does not have.
  const [figures, setFigures] = useState<ProfileFigures | null>(returned?.figures ?? null);

  // OPENING SOMEONE'S PROFILE ADDS THE PROFILE TO HISTORY (History.md:11) —
  // the profile alone; its posts join only as the reader's lists see them.
  // The reader's own profile is not reported: it is where History's own door
  // stands (ProfileOwnMenu.md:3, :15), and a reader who has seen nothing must
  // still find History empty there.
  useSeenOnOpen(profile !== null && handle !== null && !own ? profile.id : null);

  // Which chronicle read is the live one. A tab switch fires a new read
  // without cancelling the old, and the old one resolving afterwards would
  // overwrite the cleared list with the PREVIOUS tab's rows — and set that
  // tab's cursor, so the next page would then walk the wrong connection.
  const rowsRequest = useRef(0);

  const loadRows = useCallback(
    async (authorId: string, which: ChronicleFilter, after: string | null, mine: boolean, pulled = false) => {
      const request = (rowsRequest.current += 1);
      setPageAsk(request);
      setRowsLoading(true);
      setPageFailed(false);
      // A read that did not arrive: the pull's re-read of the first page over
      // a list that stands says the profile's line above it, the items and
      // the cursor they were paged with staying theirs; any other read says
      // its page's own fault.
      const failed = () => {
        if (pulled && after === null && pullFaultStands(shownOnTab.current)) setPullFailed(true);
        else setPageFailed(true);
      };
      if (which === "posts") {
        // THE POSTS VIEW pages the same way the chronicle does, on its own read.
        const outcome = await guard.run(() => fetchProfilePosts(client, authorId, after), PUBLIC_READ);
        if (request !== rowsRequest.current) return;
        setRowsLoading(false);
        if (outcome.kind === "success") {
          setPosts((current) =>
            after === null ? outcome.value.items : appendDeduped(current, outcome.value.items),
          );
          setEndCursor(outcome.value.endCursor);
          setHasMore(outcome.value.hasNextPage);
          if (after === null) setPullFailed(false);
        } else {
          failed();
        }
        return;
      }
      if (which === "comments") {
        // THE COMMENTS VIEW pages the same way, on its own read.
        const outcome = await guard.run(() => fetchProfileComments(client, authorId, after), PUBLIC_READ);
        if (request !== rowsRequest.current) return;
        setRowsLoading(false);
        if (outcome.kind === "success") {
          setComments((current) =>
            after === null ? outcome.value.items : appendDeduped(current, outcome.value.items),
          );
          setEndCursor(outcome.value.endCursor);
          setHasMore(outcome.value.hasNextPage);
          if (after === null) setPullFailed(false);
        } else {
          failed();
        }
        return;
      }
      const outcome = await guard.run(() => fetchProfileChronicle(client, authorId, after, mine), PUBLIC_READ);
      if (request !== rowsRequest.current) return;
      setRowsLoading(false);
      if (outcome.kind === "success") {
        // The chronicle is the surface most exposed to the repeat
        // `appendDeduped` exists for: a post or comment that lands between two
        // fetches leaves the settling head for its record's place below the
        // cursor the walk resumes from. A settling row is keyed by the record
        // it lands as (`genesisRecordId`), so that record is the same row by
        // id: the held copy stands and the repeat is dropped, never both.
        setRows((current) =>
          after === null ? outcome.value.items : appendDeduped(current, outcome.value.items),
        );
        setEndCursor(outcome.value.endCursor);
        setHasMore(outcome.value.hasNextPage);
        if (after === null) setPullFailed(false);
      } else {
        failed();
      }
    },
    [client, guard],
  );

  // Which refresh is the live one, so only the newest pull says it failed.
  const refreshAsk = useRef(0);
  const refresh = useCallback((list: ListArrival, pulled = false) => {
    let cancelled = false;
    const ask = (refreshAsk.current += 1);
    // A change this device signed before this read was asked is the read's to
    // confirm; one signed while it is out waits for the next read.
    const asked = signedProfileAsked();
    void (async () => {
      const viewer =
        phase === "signedIn" ? await guard.run(() => fetchMe(client)) : null;
      const outcome =
        handle === null
          ? await guard.run(() => fetchMyProfile(client))
          : await guard.run(() => fetchProfileByHandle(client, handle), PUBLIC_READ);
      if (cancelled) return;
      setLoading(false);
      setRetrying(false);
      if (outcome.kind === "success") {
        const loaded = outcome.value;
        if (loaded === null) {
          setNotFound(true);
          return;
        }
        setNotFound(false);
        setTransportFailed(false);
        setProfile(loaded);
        signedProfileRead(asked, loaded.id);
        const me = viewer?.kind === "success" ? viewer.value : null;
        const mine = me !== null && me.id === loaded.id;
        setViewer(me);
        setOwn(mine);
        if (list === "land") {
          setFilter("posts");
          void loadRows(loaded.id, "posts", null, mine);
        } else if (list !== "keep") {
          void loadRows(loaded.id, list, null, mine, pulled);
        }
        void guard.run(() => fetchProfileFigures(client, loaded.id), PUBLIC_READ).then((counted) => {
          if (!cancelled) setFigures(counted.kind === "success" ? counted.value : null);
        });
      } else {
        // A refusal is about the asker, never about the profile: only an
        // answered null says there is none. (The own profile of a session that
        // has ended leaves the screen with its phase.)
        setTransportFailed(true);
        // A pull over a tab's list that reached no server is the same failed
        // refresh as its list's re-read failing.
        if (pulled && ask === refreshAsk.current && pullFaultStands(shownOnTab.current)) {
          setPullFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, guard, handle, phase, loadRows]);

  // Waiting for the phase keeps the own/other decision stable — a
  // resolving phase would misread the viewer as anonymous.
  useEffect(() => {
    if (phase === "resolving") return;
    // An arrival that is no return opens this profile afresh: a view held
    // from an earlier visit is not the one this reader is now looking at.
    if (returned === null) forgetProfileView(memoryReader, handle);
    const stop = refresh(returned === null ? "land" : "keep");
    return () => {
      // `refresh`'s own cancellation does not reach the `loadRows` it launches,
      // so the request counter is bumped here too: a read still in flight
      // belongs to a screen that is going away.
      rowsRequest.current += 1;
      stop();
    };
  }, [refresh, phase, returned, memoryReader, handle]);

  // Pull-down at the top is one of the surfaces the pull-to-refresh
  // ruling names (design/readme.md, "The pull-down lives on every
  // full-screen scrolling root", ruled 2026-09-10). It goes through
  // the same fetch the first arrival takes, so a fault it raises
  // surfaces in the same place.
  //
  // THE PLACE, held against everything that lands late (`scroll-pin.ts`): a
  // return lands where the reader left the posts view, and a first arrival at
  // the top. Asking for fresh content is a move, so the place stops being held.
  const [returnedPlace] = useState<ScrollPlace | null>(() => returned?.place ?? null);
  const recordPlace = useCallback(
    (place: ScrollPlace) => rememberProfilePlace(memoryReader, handle, place),
    [memoryReader, handle],
  );
  const { release: releasePin } = usePinnedPlace({ host, place: returnedPlace, record: recordPlace });
  const onPull = useCallback(() => {
    releasePin();
    setLoading(true);
    refresh(filter, true);
  }, [refresh, filter, releasePin]);
  useEffect(() => {
    shownOnTab.current = filter === "posts" ? posts.length : filter === "comments" ? comments.length : rows.length;
  }, [filter, posts, comments, rows]);
  usePullToRefresh({ host, onPull });

  // A profile change taken after its seal closed: the head reads the profile
  // again and shows the change (Profile.jsx's `change` chip: "Taken, the line
  // goes, the head shows the change").
  const landed = useProfileChangesLanded();
  // The own avatar's change badge opens the picker, then the picture's crop
  // and its own seal (Profile.md:47).
  const picturePick = usePicturePick();
  // ONE PROFILE OR PICTURE CHANGE IN FLIGHT (Profile.md:107-109): while a
  // change signs, Edit profile and the badge never open — the board draws
  // them unchanged, so the tap answers nothing rather than dimming them.
  const changeSigning = useProfileChange()?.kind === "signing";
  const landedSeen = useRef(landed);
  useEffect(() => {
    if (landed === landedSeen.current || handle !== null) return;
    landedSeen.current = landed;
    return refresh("keep");
  }, [landed, handle, refresh]);

  const onFilter = (next: ChronicleFilter) => {
    if (next === filter || profile === null) return;
    // Off the view that was held, the profile's landing is the tab's own
    // again; the view now standing is held afresh, at its top.
    forgetProfileView(memoryReader, handle);
    setThreadAgain(null);
    setFilter(next);
    setRows([]);
    setPosts([]);
    setComments([]);
    setEndCursor(null);
    setHasMore(false);
    setPullFailed(false);
    void loadRows(profile.id, next, null, own);
  };

  // THE NEXT PAGE ARRIVES IN PLACE as the reader keeps going (Profile.md:29):
  // no Show more, no page numbers, no count of what is left.
  const nextPage = useCallback(() => {
    if (profile === null || rowsLoading || !hasMore || endCursor === null) return;
    void loadRows(profile.id, filter, endCursor, own);
  }, [profile, rowsLoading, hasMore, endCursor, loadRows, filter, own]);
  const tailRef = useApproachingTail({
    root: host,
    onReach: nextPage,
    enabled: hasMore && !pageFailed && !rowsLoading,
  });
  // The list below the tab row: a card view's cards, or the chronicle's acts.
  const listed =
    filter === "posts" ? posts.length : filter === "comments" ? comments.length : rows.length;
  const tailIndex = tailIndexOf(listed);
  const cardTab = filter === "posts" || filter === "comments" ? filter : null;
  const cardView = cardTab !== null;
  // `Loading…` stands only once a next page is 200ms late (Profile.md:47), and
  // so does a card tab's first page (ProfilePosts.md:23, :27;
  // ProfileComments.md:27, :31): the timer marks the read it was started for,
  // so an answered read — or the next one, a tab switched mid-read or a Retry
  // — is never shown late. Everything's first page waits the same 200ms
  // (Profile.md:117, ProfileOther.md:125; `ChronicleRows`' `loading`).
  const [lateRead, setLateRead] = useState<number | null>(null);
  useEffect(() => {
    if (!rowsLoading) return;
    const timer = window.setTimeout(() => setLateRead(pageAsk), LOADING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [rowsLoading, pageAsk]);
  const loadingShown = rowsLoading && lateRead === pageAsk;
  // The list's own node prefix for its first-page wait and fault: the card
  // view's, or the chronicle's (`ChronicleRows`: `profile.chronicle.*`).
  const listNode = cardTab ?? "chronicle";

  // A DELETED ACCOUNT READS OFF ITS REDACTED STATUS (ER-G10, design digest
  // item 19): the wire serves null values and the mark.
  const deleted = profile?.displayName.status === "REDACTED";
  // THE HEAD WEARS A CHANGE THIS DEVICE SIGNED FROM ITS FIRST FRAME
  // (ProfileEditSeal.md:45, AvatarSeal.md:37, Profile.md:101): a return draws
  // the head it held — the page as tall as it was left, the list unmoved — and
  // a change taken since lays what was signed over it until the arrival's read
  // answers (`signed-profile.ts`), so the values from before the edit never
  // stand under `Signed — your profile shows it now`.
  const signedOver = useSignedProfile(profile?.id ?? null);
  const head = profile === null ? null : withSigned(profile, signedOver);
  const comfort = useComfortLine(profile?.id ?? "");
  const back = backFor(openedFrom);
  // Where a chronicle card's post says it was opened from — this profile, and
  // the origin the profile itself was opened with (`back-origin.ts`, the
  // chain), so the post keeps lit the root this profile's stack began in.
  const origin = own && handle === null ? "profile" : profile ? personOrigin(profile.handle, openedFrom) : null;
  // What a posts-view card's score names on its trace's way back
  // (ProfilePosts.md:41-43): `Back to your profile` from your own root,
  // `Back to the profile` from a profile by its handle.
  const scoreOrigin: TraceOrigin | null =
    origin === "profile"
      ? { kind: "profile" }
      : profile
        ? { kind: "person", handle: profile.handle, from: openedFrom }
        : null;

  // THE CARDS STAND EDGE TO EDGE, as the feed's do (the ProfilePosts and
  // ProfileComments boards: the list's `padding: 8px 0 0`, Feed's and
  // History's own); the chronicle keeps its 16px gutter (`profile.chronicle`:
  // `8px 16px 0`). The lines that stand where cards would keep the gutter
  // either way.
  const lineGutter = cardView ? "px-4" : "";
  // WHAT A COMMENT CARD'S REPLY DOES FOR THIS READER (ProfileComments.md:27,
  // :29): a member's opens the thread, an applicant's is locked, and a guest
  // has none, as in the thread.
  const reply = phase !== "signedIn" ? "none" : applicant ? "locked" : "open";

  // THE TAB VIEW IS KEPT AS IT STANDS (`profile-memory.ts`) — written from an
  // effect rather than from each read, so no path can change it and forget to
  // record it. Only a view with something to come back to is kept.
  useEffect(() => {
    if (profile === null || (rowsLoading && listed === 0)) return;
    rememberProfileView({
      reader: memoryReader,
      route: handle,
      from: openedFrom,
      profile,
      figures,
      viewer,
      own,
      list:
        filter === "posts"
          ? { tab: "posts", posts }
          : filter === "comments"
            ? { tab: "comments", comments }
            : { tab: "everything", rows },
      endCursor,
      hasNextPage: hasMore,
    });
  }, [memoryReader, handle, openedFrom, profile, figures, viewer, own, filter, rowsLoading, listed, posts, comments, rows, endCursor, hasMore]);

  // A PROFILE LEFT BY NO DOOR OF ITS OWN IS NOT COME BACK TO. Every way back to
  // a profile is a link to its route carrying the origin it was opened with —
  // the same URL the door that opened it carries (the feed's chip, Saved's
  // row) — so the held view alone cannot tell a return from a new opening.
  // What tells them apart is how the reader left: through one of the page's
  // own doors (a card, a figure, Message, the menu — every click inside the
  // page but its bar's back arrow) the view waits for the way back; by the
  // bar's back arrow, a door outside the page (the bottom bar) or the
  // browser's own back, the reader has left the profile, and its next opening
  // lands on Posts (ProfileOther.md:21, Profile.md:25).
  //
  // Every click first marks the page left for good, at the WINDOW — the one
  // target whose capture runs before React's own listener, which the App
  // Router roots at the document itself — and one inside the page's own React
  // tree (its sheets included, which a portal puts outside its DOM but not
  // outside its tree) then takes the mark back in the page's capture handler
  // (`onPageClick`).
  const leftForGood = useRef(false);
  const onPageClick = (event: ReactMouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    leftForGood.current = target?.closest(`[data-testid="${BACK_ARROW}"]`) != null;
  };
  useEffect(() => {
    const leaveForGood = () => {
      leftForGood.current = true;
    };
    window.addEventListener("click", leaveForGood, true);
    window.addEventListener("popstate", leaveForGood);
    return () => {
      window.removeEventListener("click", leaveForGood, true);
      window.removeEventListener("popstate", leaveForGood);
      if (leftForGood.current) forgetProfileView(memoryReader, handle);
    };
  }, [memoryReader, handle]);
  // A door of the guest's ask comes back here, also from the ask the bottom bar
  // raised, outside the page's own tree (GuestGate.md:35).
  useHoldBeneathAsk(() => {
    leftForGood.current = false;
  });

  // A PORTRAIT CLIP'S TAP OPENS THE STREAM OVER THE POSTS VIEW (Reel.md:3,
  // ProfilePosts.md:45-47), in its order, and past the page on screen through
  // the view's own next pages — never a ranking. Its back disc names this
  // profile by the stream's noun table (Reel.md:89) and returns to its route,
  // handing the profile the origin it was opened with.
  // THE EVERYTHING TAB IS A LIST THE STREAM WALKS (Reel.md:7, :19; Profile.md,
  // ProfileOther.md, ProfileDeleted.md; jakob 2026-12-16, lane G): the clip of
  // every post its cards touch, each once at its first card, in the
  // chronicle's order. The touched posts' cards are read as the rows arrive,
  // so a card's tap opens the tab's stream at once; a card that opens a
  // comment opens it with the thread up, landed on that comment. Before the
  // cards answer, or for no stream clip, the card goes its own way.
  const streamCards = useRef(new Map<string, StreamCard>());
  useEffect(() => {
    const missing = chroniclePostIds(rows).filter((id) => !streamCards.current.has(id));
    if (missing.length === 0) return;
    let cancelled = false;
    void readPostCards(client, guard, missing).then((read) => {
      if (cancelled || read.kind !== "success") return;
      for (const card of read.value) streamCards.current.set(card.id, card);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, rows]);
  const openChronicleStream = (row: ChronicleRow): boolean => {
    const tapped = row.postId === null ? undefined : streamCards.current.get(row.postId);
    if (profile === null || tapped === undefined || !isStreamClip(tapped)) return false;
    const session = openStream({
      origin:
        origin === "profile"
          ? { kind: "profile", handle: profile.handle, own: true }
          : { kind: "profile", handle: handle ?? profile.handle, own, byHandle: own, from: openedFrom },
      rows: chroniclePostIds(rows)
        .map((id) => streamCards.current.get(id))
        .filter((card): card is StreamCard => card !== undefined),
      startId: tapped.id,
      more: endCursor === null ? null : chronicleOrigin({ client, guard, authorId: profile.id, after: endCursor, own }),
      hasMore,
    });
    if (row.commentId !== null) session.open({ comment: row.commentId, reply: false, landing: null, from: null });
    router.push(streamHref(tapped.id));
    return true;
  };

  const openPostsStream = (startId: string) => {
    if (profile === null) return;
    openStream({
      origin:
        origin === "profile"
          ? { kind: "profile", handle: profile.handle, own: true }
          : // Your own reached by its handle is still yours (Reel.md:89), in
            // the stack it was opened in.
            { kind: "profile", handle: handle ?? profile.handle, own, byHandle: own, from: openedFrom },
      rows: posts,
      startId,
      more:
        endCursor === null ? null : profileOrigin({ client, guard, authorId: profile.id, after: endCursor }),
      hasMore,
    });
  };

  // THE READER'S OWN PROFILE REACHED BY ITS HANDLE IS THE PROFILE TAB'S ROOT
  // (Profile.md, "from anywhere"; Reel.md's own-clip rule): the route hands
  // over to `/profile`, in place of its own history entry, and draws no frame
  // of a drill-in meanwhile — never a back arrow over one's own profile. Known
  // before the read when this page load already read the viewer, else once
  // the read finds the profile is the reader's.
  const handsToOwnRoot =
    handle !== null &&
    ((phase === "signedIn" && knownOwnHandle(client, account, handle)) ||
      (own && profile !== null && !deleted));
  useEffect(() => {
    if (handsToOwnRoot) router.replace(OWN_PROFILE_ROOT);
  }, [handsToOwnRoot, router]);
  if (handsToOwnRoot) return null;

  // THE TWO PAGES THAT HOLD NO PROFILE keep the asked handle in the bar
  // (ProfileNotFound.md:5, ProfileUnreachable.md:5).
  const unreachable = transportFailed && profile === null && !loading && !retryLate && !notFound;
  const unanswered = notFound || unreachable;
  const titleHandle = profile !== null ? (deleted ? null : profile.handle) : unanswered ? handle : null;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col pb-2" onClickCapture={onPageClick}>
      <CollapsingTop
        flush
        // A return lands scrolled where it was left: the header is collapsed
        // there, as it was (scroll-pin's "nothing is anchored at the origin").
        initiallyHidden={returnedPlace !== null && returnedPlace.offset > 0}
      >
        {handle === null ? (
          // THE OWN PROFILE ROOT WEARS THE BAND (`ProfileBand`, Profile.md:3):
          // the gear, then chats, then the bell — and no ⋮, which closes the
          // actions row instead.
          <CograBand
            node={{ path: "profile.band" }}
            trailing={
              <Link
                href="/settings"
                aria-label="Settings"
                data-testid="profile.band.gear"
                className="cg-state cg-focus cg-hit grid size-10 flex-none place-items-center rounded-full text-on-surface-variant"
              >
                <Icon name="settings" size={22} />
              </Link>
            }
            onChats={phase === "signedIn" ? () => router.push("/chats?from=profile") : undefined}
            bell={
              phase === "signedIn"
                ? { lit: bellIsLit, onOpen: () => router.push(notificationsHref("profile")) }
                : undefined
            }
          >
            {own && keyOnDevice === false && (
              <div className="flex flex-col gap-4 px-6 pb-2">
                <KeyGoneOr gone={<KeyGoneCard testId="home_key_gone_card" />}>
                  <RestoreCard />
                </KeyGoneOr>
              </div>
            )}
          </CograBand>
        ) : (
          // A DRILL-IN'S BAR CARRIES THE WAY BACK ALONE, titled with the
          // person's handle (ProfileOther.md:3) — and with nothing on a deleted
          // account, whose handle went with the rest (ProfileDeleted.md:11).
          <>
            <PageHeader
              node={{ path: "profile.header" }}
              title={titleHandle === null ? undefined : `@${titleHandle}`}
              titleSelectable
              backHref={back.href}
              backScroll={false}
              backLabel={back.label}
              backTestId="profile-back"
            />
            {own && keyOnDevice === false && (
              <div className="flex flex-col gap-4 px-6 pb-2">
                <KeyGoneOr gone={<KeyGoneCard testId="home_key_gone_card" />}>
                  <RestoreCard />
                </KeyGoneOr>
              </div>
            )}
          </>
        )}
      </CollapsingTop>
      {/* The account-status banners ride the reader's own page (design.md §6);
          an empty section takes no room. */}
      {own && (
        <div className="flex flex-col px-4 [&:has(>section:not(:empty))]:py-2">
          <StatusBanners surface="profile" />
        </div>
      )}
      {(loading || retryLate) && (
        <p role="status" aria-live="polite" data-testid="profile-loading" className="px-4 py-2">
          Loading…
        </p>
      )}
      {notFound && (
        <div className="px-6 py-2">
          <EmptyState title="This profile doesn't exist." testId="profile-not-found" />
        </div>
      )}
      {unreachable && (
        <div className="flex flex-col items-start gap-3 px-6 py-4">
          <TransportError testId="profile-transport-error" message={PROFILE_UNREACHABLE} />
          <Button
            testId="profile-retry"
            variant="outline"
            size="sm"
            selfStart
            onClick={() => {
              if (retrying) return;
              setRetrying(true);
              refresh("land");
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {profile && head && (
        <>
          <div className="px-4">
            <ProfileHeader
              node={IDENTITY}
              handle={head.handle}
              displayName={head.displayName.value}
              avatarSrc={head.avatar?.url}
              bio={head.bio.value}
              website={head.websiteUrl.value}
              redacted={deleted}
              removal={head.removal}
              figures={figures}
              // EACH OPINION FIGURE OPENS THE OPINIONS PAGE ON ITS OWN
              // DIRECTION (Profile.md:49-51, ProfileOther.md:57-59), under this
              // profile, carrying its own origin so the page lights the root
              // this profile did and returns to it as it was opened.
              figuresHref={(direction) => opinionsHref(handle, direction, openedFrom)}
              own={own}
              onAvatarChange={
                own
                  ? () => {
                      if (!changeSigning) picturePick.open();
                    }
                  : undefined
              }
              // The handle repeats only where the bar does not carry it: the
              // own root's band carries none.
              showHandle={handle === null}
            >
              {own ? (
                <>
                  <Link
                    href="/profile/edit"
                    data-testid="profile.identity.actionRow.edit"
                    aria-disabled={changeSigning || undefined}
                    onClick={(event) => {
                      if (changeSigning) event.preventDefault();
                    }}
                    className={`${buttonClassName({ variant: "outline", size: "sm" })} min-w-0 flex-1`}
                  >
                    Edit profile
                  </Link>
                  {/* AN APPLICANT'S INVITES IS LOCKED, NOT GONE
                      (ProfileApplicant.md:15-17; auth.md's locked look): the
                      disabled opacity, still tappable, the tap answering in
                      the snackbar — never a gate screen. */}
                  {applicant ? (
                    <button
                      type="button"
                      data-testid="profile.identity.actionRow.invites"
                      onClick={() => notify(INVITE_LOCKED)}
                      className={`${buttonClassName({ variant: "outline", size: "sm" })} min-w-0 flex-1 opacity-[var(--state-disabled)]`}
                    >
                      Invites
                    </button>
                  ) : (
                    <Link
                      href="/invites?from=profile"
                      data-testid="profile.identity.actionRow.invites"
                      className={`${buttonClassName({ variant: "outline", size: "sm" })} min-w-0 flex-1`}
                    >
                      Invites
                    </Link>
                  )}
                  {/* YOUR OWN ⋮, closing the actions row (`ownProfileMenu`):
                      Saved, History, Share your profile. */}
                  <ProfileMenu kind="own" profile={profile} signedIn notify={notify} />
                </>
              ) : (
                <>
                  {/* THE OPINION ON THE PERSON LEADS, worn wide (ProfileOther.md:9;
                      `StanceControl` `wide`): the row's one action, taking what
                      Message and the ⋮ leave. A deleted account is named `this
                      account`, never a handle (ProfileDeleted.md:25). */}
                  <div className="flex min-w-0 flex-1">
                    <StanceControl
                      wide
                      node={ROW("stance")}
                      target={{
                        id: profile.id,
                        kind: "profile",
                        label: deleted ? "this account" : `@${profile.handle}`,
                      }}
                      subject={personSubject(profile)}
                      testIdPrefix="profile-stance"
                      // THE VOUCH-BACK STAYS OPEN FROM HERE (VouchBack.md:51): on
                      // the member who vouched the reader in, the anchor's tap
                      // opens the vouch-back pad (ProfileOther.md:35) and any
                      // signing taken on it — Set or the hold — opens the
                      // ceremony (:37). Cancel closes back onto this profile
                      // (VouchBackPad.md:47).
                      variant={
                        viewer !== null && opensVouchBackOn(viewer, profile.id)
                          ? vouchBackVariant(() => router.push(VOUCHED_IN_PATH))
                          : undefined
                      }
                    />
                  </div>
                  {/* MESSAGE, SIZED BY ITS WORD (ProfileHeader.jsx): the chats
                      coming-soon screen, or the guest gate (ProfileOther.md:53-55).
                      A deleted account has no person left to address
                      (ProfileDeleted.md:21). */}
                  {!deleted && (
                    <button
                      type="button"
                      data-testid="profile.identity.actionRow.message"
                      onClick={() =>
                        phase === "signedIn"
                          ? router.push(`/chats?from=${encodeURIComponent(personOrigin(profile.handle, openedFrom))}`)
                          : setJoinOpen(true)
                      }
                      className={`${buttonClassName({ variant: "outline" })} flex-none`}
                    >
                      Message
                    </button>
                  )}
                  {/* THE ⋮ CLOSES THE ACTIONS ROW (`otherProfileMenu`,
                      `deletedProfileMenu`). */}
                  <ProfileMenu
                    kind={deleted ? "deleted" : "other"}
                    profile={profile}
                    signedIn={phase === "signedIn"}
                    notify={notify}
                  />
                </>
              )}
            </ProfileHeader>
            {/* THE ROW LINE IN THE ACTIONS ROW (design digest item 46): a save or
                unsave of this person that did not go through. */}
            {comfort !== null && <RowLine state={comfort} testId="profile-row-line" />}
            {own && <ProfileChangeLine />}
            {own && picturePick.input}
          </div>
          <TabBar
            tabs={CHRONICLE_TABS}
            value={filter}
            ariaLabel={CHRONICLE_TABS_LABEL}
            onSelect={onFilter}
            node={{ path: "profile.tabRow" }}
            testId="profile-tabs"
          />
          {/* THE LIST BELOW THE TAB ROW: the posts view's cards on the Posts
              tab (ProfilePosts.md:3), the comments view's on the Comments tab
              (ProfileComments.md:3), the chronicle on Everything
              (`ChronicleList`: one act to a card on 8px of surface, newest
              first, each keyed by its position). */}
          <div
            data-testid={
              filter === "posts" ? POSTS_NODE : filter === "comments" ? COMMENTS_NODE : "profile.chronicle"
            }
            // A CARD VIEW'S NODE IS THE VIEW, its list 8px under the tab row
            // inside it (the ProfilePosts and ProfileComments boards, round 27:
            // `profile.posts` / `profile.comments` wrap the `8px 0 0` list); the
            // chronicle is its own padded list (`8px 16px 0`).
            className={cardView ? "flex flex-col" : "flex flex-col gap-2 px-4 pt-2"}
          >
            <div className={cardView ? "flex flex-col gap-2 pt-2" : "contents"}>
              {/* A PULL THAT DID NOT ARRIVE OVER THE LIT TAB'S LIST
                  (Profile.md:103, ProfileOther.md:117, ProfilePosts.md:35,
                  ProfilePostsOwn.md:43, ProfileComments.md:39,
                  ProfileCommentsOwn.md:43; the boards' `refresh-failed`): the
                  feed's refresh shape with the profile's noun, above the first
                  act or card, the list readable and live under it — a card
                  tab's at `8px 16px 0`, the chronicle's inside its own padded
                  list. Retry is the pull again, and the line goes once that
                  refresh arrives (Profile.md:105, ProfileOther.md:119,
                  ProfilePosts.md:37, ProfileComments.md:41). */}
              {pullFailed && pullFaultStands(listed) && (
                <div
                  className={`flex items-center gap-3 ${lineGutter}`}
                  {...testAttributes({ path: `profile.${listNode}.refreshFault` })}
                >
                  <TransportError testId="profile-refresh-error" message={PROFILE_REFRESH_FAULT} />
                  <Button
                    testId="profile-refresh-retry"
                    variant="outline"
                    size="sm"
                    node={{ path: `profile.${listNode}.refreshFault.retry` }}
                    onClick={onPull}
                  >
                    Retry
                  </Button>
                </div>
              )}
              {/* NOTHING PUBLISHED: the line alone (ProfilePosts.md:7). */}
              {filter === "posts" && posts.length === 0 && !rowsLoading && !pageFailed && (
                <div className={lineGutter}>
                  <EmptyState
                    testId="profile-posts-empty"
                    node={{ path: `${POSTS_NODE}.empty` }}
                    title="Nothing here yet."
                  />
                </div>
              )}
              {filter === "posts" && posts.length > 0 && scoreOrigin !== null && origin !== null && (
                <ProfilePostsList
                  posts={posts}
                  from={origin}
                  scoreOrigin={scoreOrigin}
                  notify={notify}
                  onOpenStream={openPostsStream}
                  raised={threadAgain}
                  holdList={() => holdProfileUnderThread(memoryReader, handle)}
                  // The author's own Remove from a card's ⋮: the card stands as
                  // its mark where it stood (RM-G9's build word).
                  onRemoved={(removed) =>
                    setPosts((current) => current.map((post) => (post.id === removed.id ? removed : post)))
                  }
                  tailIndex={tailIndex}
                  tailRef={tailRef}
                />
              )}
              {/* NO COMMENT WRITTEN: the line alone (ProfileComments.md:7). */}
              {filter === "comments" && comments.length === 0 && !rowsLoading && !pageFailed && (
                <div className={lineGutter}>
                  <EmptyState
                    testId="profile-comments-empty"
                    node={{ path: `${COMMENTS_NODE}.empty` }}
                    title="Nothing here yet."
                  />
                </div>
              )}
              {filter === "comments" && comments.length > 0 && origin !== null && (
                <ProfileCommentsList
                  comments={comments}
                  from={origin}
                  reply={reply}
                  notify={notify}
                  // The author's own Remove from a card's ⋮: the card stands as
                  // its mark where it stood (RM-G9's build word), here and in the
                  // view held for a return.
                  onRemoved={(id, removal) =>
                    setComments((current) =>
                      current.map((comment) => (comment.id === id ? withRemoval(comment, removal) : comment)),
                    )
                  }
                  tailIndex={tailIndex}
                  tailRef={tailRef}
                />
              )}
              {filter === "everything" && rows.length === 0 && !rowsLoading && !pageFailed && (
                <EmptyState
                  testId="profile-chronicle-empty"
                  node={applicant && own ? { path: "profile.chronicle.empty" } : undefined}
                  title={applicant && own ? APPLICANT_CHRONICLE_EMPTY : "Nothing here yet."}
                />
              )}
              {filter === "everything" && rows.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="profile-chronicle">
                  {rows.map((row, index) => (
                    <li
                      key={row.id}
                      ref={index === tailIndex ? tailRef : undefined}
                      // The tab's stream, taken before the card's own link (Reel.md:7, :19).
                      onClickCapture={(event) => {
                        if (openChronicleStream(row)) event.preventDefault();
                      }}
                    >
                      <ChronicleAct row={row} position={index + 1} origin={origin} />
                    </li>
                  ))}
                </ul>
              )}
              {/* A TAB'S FIRST PAGE, 200ms LATE: `LoadingState` in the list's
                  place (`ProfileTabFirstPage`, `ChronicleRows`), never the
                  empty line. */}
              {loadingShown && listed === 0 && (
                <p
                  role="status"
                  aria-live="polite"
                  {...testAttributes({ path: `profile.${listNode}.loading` })}
                  className={`m-0 text-body-medium text-on-surface-variant ${lineGutter}`}
                >
                  Loading…
                </p>
              )}
              {loadingShown && listed > 0 && (
                <p role="status" aria-live="polite" data-testid="profile-rows-loading" className={`py-2 ${lineGutter}`}>
                  Loading…
                </p>
              )}
              {/* A TAB'S FIRST PAGE THAT DID NOT ARRIVE (ProfilePosts.md:25,
                  ProfileComments.md:29, Profile.md:119, ProfileOther.md:127):
                  `ProfileMoreFailed`'s quiet row in the first-page family's
                  words, Retry ending the line, where the list would stand —
                  never the error colour, never a full-tab fault. Retry asks
                  the first page again. */}
              {pageFailed && listed === 0 && (
                <div className={lineGutter} role="alert">
                  <p
                    className="m-0 pb-4 text-body-medium text-on-surface-variant"
                    {...testAttributes({ path: `profile.${listNode}.moreFault` })}
                  >
                    {cardTab !== null ? tabFirstPageFault(cardTab) : CHRONICLE_FIRST_PAGE_FAULT}{" "}
                    <InlineAction
                      size="sm"
                      node={{ path: `profile.${listNode}.moreFault.retry` }}
                      onClick={() => profile && void loadRows(profile.id, filter, null, own)}
                    >
                      Retry
                    </InlineAction>
                  </p>
                </div>
              )}
              {/* A NEXT PAGE THAT DID NOT ARRIVE (ProfileMoreFailed.md:3-9;
                  Profile.md:55, ProfileOther.md:111): the quiet line with its
                  inline Retry where the next page would have stood — never the
                  error colour. A card tab's gutter is 12px, the line's own 4px
                  making the 16 (`ProfileTabNextPage`). */}
              {pageFailed && listed > 0 && (
                <div className={cardView ? "px-3" : ""}>
                  <MoreFault
                    testId="profile-rows-failed"
                    retryTestId="profile-rows-retry"
                    onRetry={() => profile && void loadRows(profile.id, filter, endCursor, own)}
                  />
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {joinOpen && <JoinPrompt open onClose={() => setJoinOpen(false)} />}
      <Snackbar
        testId="profile-snackbar"
        node={{ path: "profile.snackbar" }}
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismiss}
      />
    </main>
  );
}

/** Each act's disc, by kind (`_shared.jsx` `ProfileOwnBody`'s chronicle). */
function discOf(row: ChronicleRow): ContentRowDisc {
  switch (row.kind) {
    case "post":
      return { kind: "glyph", glyph: "dynamic_feed" };
    case "comment":
      return { kind: "glyph", glyph: "chat_bubble" };
    case "profile":
      return { kind: "glyph", glyph: "person" };
    case "opinion":
      // The stance record's own face — which (0, 0) it is, from the record's
      // own `severed` (ContentRow's `face`).
      return row.face === null
        ? { kind: "glyph", glyph: "history" }
        : {
            kind: "face",
            pDirected: row.face.pDirected,
            pInterest: row.face.pInterest,
            severed: row.face.severed,
          };
    // A walk-back's every record wears 🤷 — never the counter-record's own
    // face, which would read as an opinion against (copy-voice, the chronicle).
    case "walkBack":
      return { kind: "walkedBack" };
    // A tag wears the `#` monogram, as Explore's `Your topics` door does.
    case "tag":
      return { kind: "letter", letter: "#" };
    // A citation wears the cited thing's own glyph; a mention the person's.
    case "citation":
      return row.cited === "person" && row.mentioned !== null
        ? row.mentioned.avatar !== null
          ? { kind: "picture", src: row.mentioned.avatar, name: row.mentioned.handle }
          : { kind: "monogram", name: row.mentioned.handle }
        : { kind: "glyph", glyph: row.cited === "comment" ? "chat_bubble" : "dynamic_feed" };
    default:
      return { kind: "glyph", glyph: "history" };
  }
}

/**
 * One act (`ContentRow` chronicle): its disc, its verb and snippet, its age on
 * the trailing edge. A card with somewhere to go opens its post, whose back
 * arrow names this profile; one with nowhere to go is the same card, inert.
 *
 * A POST OR A COMMENT STILL SETTLING (Profile.md:31, ProfileOther.md:27) is
 * its act's card, its age its signing and `Still settling` under it
 * (`_shared.jsx` `ChronicleAct`'s `settling`: `ContentRow` `pending`); its
 * door is its card's on the Posts or Comments tab — the post, or the thread
 * landed on the comment (`comment-feed-card.tsx` `place`).
 */
function ChronicleAct({
  row,
  position,
  origin,
}: {
  row: ChronicleRow;
  position: number;
  origin: string | null;
}) {
  const node = instance(CHRONICLE, "act", String(position));
  const entry = isSettlingEntry(row) ? row : null;
  // A comment's door lands its thread on it: a settling comment's, and a tag's
  // or a citation's of a comment (Profile.md:89, ProfileOther.md:95), and a review's (Profile.md:91, :95).
  const query = [
    row.commentId !== null ? `comment=${row.commentId}` : null,
    origin === null ? null : `from=${encodeURIComponent(origin)}`,
  ].filter((part) => part !== null);
  const href =
    row.postId === null
      ? undefined
      : `/posts/${row.postId}${query.length > 0 ? `?${query.join("&")}` : ""}`;
  return (
    <ContentRow
      variant="chronicle"
      title={row.label}
      titleAside={row.aside ?? undefined}
      second={row.snippet?.trim() ? row.snippet : undefined}
      trailing={ladderAge(isSettlingEntry(row) ? row.signedAt : row.landedAt)}
      pending={entry?.pending === true}
      disc={discOf(row)}
      href={href}
      node={node}
      testId={`chronicle-row-${row.id}`}
    />
  );
}

/**
 * The line under one's own head for a profile change whose seal was closed
 * while it signs (Profile.md:121; Profile.jsx's `change` chip, `none` /
 * `signing`): `Signing…` in the pending marker's quiet register once 200ms
 * pass without an answer, standing until the change answers. A change that
 * does not go through leaves no line here: the line goes, the head stands as
 * it was, and the change is a row on `Didn't sign` (ProfileEditSeal.md:83,
 * AvatarSeal.md:75, `profile-change.ts`). The board's head line pads 8 / 16 / 12.
 */
export function ProfileChangeLine() {
  const change = useProfileChange();
  const waited = useSlowAnswer(change !== null);
  if (change === null || !waited) return null;
  return (
    <div className="pb-3 pt-2">
      <RowLine state={{ kind: "signing" }} testId="profile-change-line" />
    </div>
  );
}
