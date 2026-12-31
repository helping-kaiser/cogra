"use client";

// THE STREAM (`design/designs/canonical/screens/Reel.jsx`, `ReelSensitive.jsx`;
// behavior/Reel.md, behavior/ReelSensitive.md; roadmap.md:596-609). The clip's
// fit, the last-clip notice and the share's pause cite Reel.md of design round 89 reel fill, d0a3c5c6c.
//
// A portrait or square clip's tap opens it, and so does a clip whose shape is
// not stated: the list the clip was tapped in, narrowed to those clips, in
// that list's order (Reel.md:3) — held by `stream-session.ts`. This file is
// the SCREEN over that state:
//
// - THE GROUND is the stream's own black in the dark theme (`data-theme`),
//   standing below the system status bar and drawing nothing outside its own
//   box (Reel.md: the stage ends below the status strip). The strip shows the
//   stream's dark ground while the stream stands: the view declares it, and
//   the declaration ends with the view (`status-bar.ts`). It ENDS AT THE BAR'S
//   TOP EDGE: the bar below it wears the app's theme (jakob 2026-11-30,
//   question 29.3; round 73's `ReelFrame`).
// - ONE CLIP ON ONE STAGE (web-stage-law.md L01, "one stage per scroll
//   surface"): the clip on screen is the only candidate, so the stage elects
//   it the moment it is on screen where the device allows autoplay, and
//   everything else the stage law says — the pad pausing and resuming, a
//   sheet stopping, a hidden page, suppression never stopping a playing clip
//   (ruling 96), the veil's unveil being an eligibility change — holds here
//   because it is the same engine (`stage.ts`).
// - THE CHROME: the way back top-left and the sound disc top-right, the rail
//   down the right, the caption above the bar, the thin seek line on the bar
//   (Reel.jsx:76-149), and the bottom bar itself, which stays (Reel.md:17).
// - THE SWIPE: up brings the next clip, down the one before; nothing moves by
//   itself (Reel.md:33-49) — the session decides, this file only hears the
//   gesture.
// - THE SCORE DOOR: the rail's score opens the trace, Why this reached you,
//   as the score does on every other host, and its way back returns the
//   stream on the same clip at the frame it reached (Reel.md:107, :181, :183;
//   jakob 2026-12-16, point 5a) — the clip's memory carries the frame
//   (`clip-memory.ts`). No page of the post opens from here: a post whose
//   clip is at least as tall as it is wide has none (Reel.md:5).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApolloClient } from "@apollo/client/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import { isPending, readCachedPost, type PostView } from "@/lib/api/content-api";
import { fetchFeedWindow } from "@/lib/api/feed-api";
import { withCachedRemoval } from "@/lib/api/removal-api";
import { useRemovals } from "@/lib/removal/provider";
import type { RemovalEntry } from "@/lib/removal/removals";
import {
  DIDNT_GO_THROUGH_ROW,
  DIDNT_SIGN_ROW,
  WRITE_RULE_ROW,
  type RowLineState,
} from "@/lib/ui/row-line";
import { useCommentCount, useHiddenSet } from "@/lib/hidden/provider";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { sheetBeneathAsk } from "@/lib/legal/left-screen";
import { useSeenOnOpen } from "@/lib/history/seen-tracker";
import {
  emptied,
  onScreen,
  saysLastClip,
  streamBack,
  streamFor,
  streamForDoor,
  streamOriginToken,
  type StreamOrigin,
  type StreamSession,
  type StreamState,
} from "@/lib/reel/stream-session";
import { streamFit } from "@/lib/reel/stream-clip";
import { hasHeldReply } from "@/lib/compose/reply-hold";
import { openingOf, postDoorHref, type PostDoor } from "@/lib/reel/stream-door";
import { streamFrom } from "@/lib/reel/stream-origin";
import { reportHoldLine, type HoldOwner } from "@/lib/reel/hold-fault";
import { DASH, cardFigure } from "@/lib/score/figure";
import { postCover } from "@/lib/score/cover";
import { heldViewer } from "@/lib/score/standing";
import { beginTrace, traceHref } from "@/lib/score/trace-session";
import { useScoreReader, useStanding } from "@/lib/score/use-standing";
import { useHostSnack, type Notify } from "@/lib/saved/save-row";
import { useAlwaysUnveil } from "@/lib/settings/sensitive-content";
import { PUBLIC_READ } from "@/lib/session/guard";
import { useActiveAccountId, useAuthPhase } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { postSubject } from "@/lib/stance/stance-subject";
import { BottomNav, type NavSlot } from "@/lib/ui/bottom-nav";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { COULDNT_LOAD_MORE } from "@/lib/ui/error-messages";
import { Icon } from "@/lib/ui/icons";
import { bodyIsSensitive, payloadIsRedacted, removalReason } from "@/lib/content/body";
import {
  galleryItems,
  removalWhen,
  veilReason,
  veilSource,
} from "@/lib/ui/post-media";
import { useShareCapable } from "@/lib/ui/share-button";
import { LINK_COPIED, raisesShareSheet, shareLink } from "@/lib/ui/share";
import { Snackbar } from "@/lib/ui/snackbar";
import { StanceControl } from "@/lib/ui/stance-control";
import { InlineAction } from "@/lib/ui2/inline-action";
import { Button } from "@/lib/ui/button";
import type { PostMenuRow } from "@/lib/ui2/post-menu";
import { PostMenuHost } from "@/lib/ui2/post-menu-host";
import { useCoversSurface } from "@/lib/ui2/covering-layer";
import { VeilContext, VisibilityGlyph, veilSourceLine } from "@/lib/ui2/media/body-veil";
import { RemovedPlaceholder } from "@/lib/ui2/media/removed-placeholder";
import { ReelCaption } from "@/lib/ui2/media/reel-caption";
import { ReelPlate } from "@/lib/ui2/media/reel-plate";
import { ReelRail } from "@/lib/ui2/media/reel-rail";
import { rememberReveal, sensitiveSignature, useRevealed } from "@/lib/ui2/media/reveal";
import { useVeilGate } from "@/lib/ui2/media/veil-gate";
import { StageHost } from "@/lib/ui2/media/stage-host";
import { VideoPlayer } from "@/lib/ui2/media/video-player";
import { CommentsSheet } from "@/app/comments/comments-sheet";
import { noteThreadClosed, useThreadClosedHere } from "@/app/comments/thread-closed";
import { recallThread, spendThread, type ThreadBeneathAsk } from "@/app/comments/thread-memory";
import { fetchHeldOpinions } from "@/lib/api/opinions-api";
import { fetchCitingArtifacts } from "@/lib/api/references-api";
import { useReferencesOnOpen } from "@/lib/references/use-references-on-open";
import { TopicsLine } from "@/lib/ui/topics-line";
import { RefsSheet } from "@/lib/ui2/refs-sheet";
import { detailRoot } from "@/app/shell";
import { WRITTEN } from "@/lib/ui/written";
import { STREAM_GROUND } from "@/lib/settings/status-bar";
import { useForcedDarkStrip } from "@/lib/settings/status-bar-sync";

/**
 * The stream's nodes, registered as `reel` (nodes.json, round 26 — `Reel` and
 * `ReelSensitive`, one surface in two states, one prefix).
 */
const REEL: DataNode = { path: "reel" };
const STAGE = part(REEL, "stage");
const RAIL = part(REEL, "rail");
const CAPTION = part(REEL, "caption");
/** The tags-and-references sheet as the detail registers it, one path wherever it is raised. */
const REFS_SHEET: DataNode = { path: "postDetail.refsSheet" };

/** The stream's lines (Reel.jsx:126-138; copy-voice, the slice-3 round). */
export const LAST_CLIP_HERE = "That's the last clip here.";
/** The stream with no clip left after a hide — the house empty state (round 73's `emptied`; 29.4). */
export const NOTHING_HERE_YET = "Nothing here yet.";

/**
 * The rows `ReelMenu` registers (`reel.menuSheet.*`, nodes.json ReelMenu): the
 * reader's post menu and the own one, row for row, under the stream's prefix.
 */
function reelMenuRow(row: PostMenuRow): DataNode {
  return part(part(REEL, "menuSheet"), row);
}

/**
 * THE STREAM'S FAILURES RIDE THE ERROR SNACKBAR (Reel.md, ReelMenu.md,
 * ReelSensitive.md; NetworkError.md: "save on a surface with no calm place of
 * its own for a line, today the stream alone"; jakob 2026-12-09): a hold that
 * did not sign, with `Retry`; the write rule's refusal, no action, gone after
 * 10s; the own clip's removal that did not go through after its dialog was
 * closed, with `Retry`. Each is the registered `reel.snackbar` keyed by its
 * board value (nodes.json `Reel` `unsigned` / `refused`, `ReelMenu`
 * `own-remove-failed`).
 *
 * NOT BUILT: the `no-word-back` value (`Can't reach the server — this may or
 * may not have gone through.`, its Retry asking the server first). The web's
 * hold has no such state: its signing answers taken or not taken, and an
 * approval left without an answer is classified only by the seals that read
 * `stagedWrite` (`same-signing.ts`), not by the hold.
 */
type StreamFault = {
  readonly kind: "unsigned" | "refused" | "own-remove-failed";
  /** A hold's failure is the stance control's; a removal's is the removals store's. */
  readonly source: "hold" | "removal";
  readonly onRetry?: () => void;
  /** A new raise of the same words stands its full time again. */
  readonly token: number;
};

const FAULT_WORDS: Record<StreamFault["kind"], string> = {
  unsigned: DIDNT_SIGN_ROW,
  refused: WRITE_RULE_ROW,
  "own-remove-failed": DIDNT_GO_THROUGH_ROW,
};

/** The create's landing snackbar (Reel.md:13; ComposeLanded.md, the post page's `PublishedNotice`). */
export const SIGNED_STILL_SETTLING = "Signed — it's in the thread now, still settling.";

/** A kept pick's line above the caption's title (Reel.md:73, :77; PadPending.md's words). */
export const WAITING_FOR_KEY = "Waiting for your key";
export const WAITING_FOR_REVIEW = "Waiting for your review";

/** The thread the stream raises (nodes.json, `postDetail.threadSheet`). */
const THREAD_SHEET: DataNode = { path: "postDetail.threadSheet" };

/** The veil's face (`SensitiveVeil` media face; copy-voice.md:4393-4401). */
const VEIL_LABEL = "Sensitive — tap to view";

/**
 * Where the stream's stacked chrome stands, from the stage's foot — the bar's
 * top edge, since the stage ends there (jakob 2026-11-30, question 29.3; round
 * 73's `REEL_RAIL_FOOT` and `REEL_CAPTION_FOOT`, unchanged on screen).
 */
const RAIL_FOOT = "95px";
const CAPTION_FOOT = "65px";

/**
 * The bottom wash, from the bar's top edge: the gradient that ran 260px from
 * the screen's foot at 0.62, cut at the edge (round 73's `REEL_WASH_BOTTOM`).
 */
const WASH_BOTTOM = { height: 195, background: "linear-gradient(to top, rgba(0,0,0,0.465), rgba(0,0,0,0))" };

/** How far a drag travels before it is a swipe rather than a tap. */
const SWIPE_PX = 48;

/** The caption, whose drags are never the stream's swipe. */
const CAPTION_SELECTOR = '[data-testid="reel.caption"]';

/** How far a press may wander and still be a tap on the clip. */
const TAP_SLOP_PX = 10;

/** What keeps a tap to itself: every control on the stream and every layer raised over it. */
const OWN_TAP = "a, button, input, textarea, select, label, [role=button], [role=slider], [role=dialog], dialog";

/**
 * THE ROOT THE STREAM KEEPS LIT IS ITS ORIGIN'S (jakob 2026-11-10;
 * BottomNav.prompt.md: "The originating root stays lit on a drill-in"; readme
 * §13: a stack is where a screen was opened FROM). The origin is read as the
 * `from` a drill-in from that list carries (`streamOriginToken`), through the
 * shell's one table: Saved, History and your own profile light Profile,
 * someone's profile — or your own, reached by its handle — the root it was
 * itself opened in, and the feed — a cold link's origin too (`streamFor`) —
 * lights Feed. The stream's doors carry the same token, so what they open
 * keeps the same root lit.
 */
export function streamRoot(origin: StreamOrigin): NavSlot {
  return detailRoot(streamOriginToken(origin));
}

export function ReelView({
  postId,
  door = null,
  store = identityStore,
}: {
  postId: string;
  door?: PostDoor | null;
  /** Test injection, handed to the thread as `PostView` hands it. */
  store?: IdentityStore;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const router = useRouter();
  // THE STREAM THE READER IS IN: the held one carrying this clip — the tap
  // that opened it, or a return from a page it opened — or, cold, a stream of
  // the one clip the cache already holds. A DOOR that stood in no list opens a
  // stream holding that one clip, its way back where the door stood
  // (`streamForDoor`; Reel.md:5, :7).
  const open = useCallback(
    (post: PostView | null) =>
      door === null ? streamFor(postId, post) : streamForDoor(postId, post, door.from, openingOf(door)),
    [door, postId],
  );
  const [session, setSession] = useState<StreamSession | null>(() => open(readCachedPost(client, postId)));
  // THE COLD READ THAT FAILED (Reel.md:271; jakob 2026-12-17): the stream the
  // app reopens on stands on that clip's place, reel.stage.retry on the
  // stream's black as for any clip that cannot load, and Retry reads again.
  // Never the post's page, never closing onto the door.
  const [coldFailed, setColdFailed] = useState(false);
  const [coldAsk, setColdAsk] = useState(0);
  // A COLD LINK the cache does not hold reads the post (the card's own read,
  // `feed(orderedIds)`), and a post that is not a stream clip opens as the
  // post it is.
  useEffect(() => {
    if (session !== null) return;
    let cancelled = false;
    void guard.run(() => fetchFeedWindow(client, [postId], ["POST"]), PUBLIC_READ).then((read) => {
      if (cancelled) return;
      if (read.kind !== "success") {
        setColdFailed(true);
        return;
      }
      const post = read.value[0] as PostView | undefined;
      const opened = post !== undefined ? open(post) : null;
      if (opened !== null) setSession(opened);
      // The door's asks ride on to the post's page (`postDoorHref`).
      else router.replace(door === null ? `/posts/${postId}` : postDoorHref(postId, door));
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, door, open, postId, router, session, coldAsk]);

  // THE STRIP SHOWS THE STREAM'S GROUND while the stream stands, cold load and
  // held session alike, and the app theme's again on any way out: the
  // declaration ends with this view (Reel.md: the status strip; `status-bar.ts`).
  useForcedDarkStrip();

  // ONE COLUMN: the stream's dark scope takes what the bar leaves, and the
  // bar stands below it in the app's theme (round 73's `ReelFrame`).
  return (
    <div data-testid="reel" className="relative flex min-h-0 flex-1 flex-col">
      {session !== null ? (
        <Stream session={session} store={store} />
      ) : (
        <Ground>
          {coldFailed && (
            <div {...testAttributes(STAGE)} className="absolute inset-0 grid place-items-center">
              <Button
                variant="outline"
                size="sm"
                testId="reel-clip-retry"
                node={{ ...part(STAGE, "retry"), key: "unloaded-bare" }}
                onClick={() => {
                  setColdFailed(false);
                  setColdAsk((ask) => ask + 1);
                }}
              >
                Retry
              </Button>
            </div>
          )}
        </Ground>
      )}
    </div>
  );
}

/**
 * THE STREAM'S DARK SCOPE — the stage, the black, the washes and the chrome —
 * ending at the bar's top edge, the bar's own hairline meeting the black
 * (jakob 2026-11-30, question 29.3). The black is the stream's own ground,
 * one value with the status bar's strip over it (`STREAM_GROUND`).
 */
function Ground({ children }: { children?: ReactNode }) {
  return (
    <div
      data-theme="dark"
      data-testid="reel-ground"
      className="relative min-h-0 flex-1 overflow-hidden text-on-surface"
      style={{ background: STREAM_GROUND, colorScheme: "dark" }}
    >
      {children}
    </div>
  );
}

function Stream({ session, store }: { session: StreamSession; store: IdentityStore }) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const state = useSyncExternalStore(session.subscribe, () => session.snapshot, () => session.snapshot);
  const held = onScreen(state);
  // A removal the cache learned since the stream took the clip — the detail's
  // fresh read behind the score door — stands as its mark at once (round 73,
  // jakob 2026-11-30, 29.5).
  const clip = held === undefined ? undefined : withCachedRemoval(client, held);
  // The stream holds what it learned, so the mark stays put once seen.
  useEffect(() => {
    if (clip !== undefined && clip !== held) session.replace(clip);
  }, [clip, held, session]);
  const back = streamBack(state.origin);
  const phase = useAuthPhase();
  const reader = useActiveAccountId();
  // WHAT THE DOOR THAT OPENED THE STREAM ASKED (`stream-door.ts`), read as
  // the stream first shows and spent once acted on, so a return from a page
  // the stream opened is a return, never the door again.
  // A thread the reader closed at this entry is no longer asked for
  // (`thread-closed.ts`).
  const [asked] = useState(() => session.pendingOpening);
  useEffect(() => session.spendOpening(asked), [asked, session]);
  const closedHere = useThreadClosedHere(clip?.id ?? null);
  const [opening] = useState(() =>
    asked !== null && closedHere
      ? { ...asked, comment: null, reply: false, editing: null }
      : asked,
  );
  // THE LANDING AFTER THE READER CREATED THE POST says so on the stream's
  // snackbar, the score in its settling face (Reel.md:13; ComposeLanded.md).
  const { snack, notify, dismiss } = useHostSnack(
    opening?.landing === "published" ? SIGNED_STILL_SETTLING : null,
  );
  // ONE SNACKBAR AT A TIME: a failure and a confirmation each replace the
  // other, the newer standing.
  const [fault, setFault] = useState<StreamFault | null>(null);
  const faultTokens = useRef(0);
  // The clip whose hold failure the snackbar stands for (`hold-fault.ts`).
  const holdOwner = useRef<HoldOwner>(null);
  const raise = useCallback(
    (next: Omit<StreamFault, "token">) => {
      if (next.source !== "hold") holdOwner.current = null;
      dismiss();
      faultTokens.current += 1;
      setFault({ ...next, token: faultTokens.current });
    },
    [dismiss],
  );
  const notifyOver = useCallback<Notify>(
    (message, action, cause) => {
      holdOwner.current = null;
      setFault(null);
      notify(message, action, cause);
    },
    [notify],
  );
  // THE HOLD'S LINE, as each clip's stance control hands it (`onLine`), keyed
  // by its clip: a failure is raised once and owned by its clip, and only that
  // clip's own report takes it away — Retry pressed, another act made on its
  // face, or its control gone with the clip. Another clip's report leaves it
  // standing, save a new failure there, which replaces it (`hold-fault.ts`).
  const onHoldLine = useCallback(
    (clip: string, line: RowLineState | null) => {
      const report = reportHoldLine(holdOwner.current, clip, line);
      holdOwner.current = report.owner;
      if (report.effect === "clear") {
        setFault((current) => (current?.source === "hold" ? null : current));
      } else if (report.effect === "raise") {
        const failed = report.owner.line;
        raise(
          failed.kind === "didntSign"
            ? { kind: "unsigned", source: "hold", onRetry: failed.onRetry }
            : { kind: "refused", source: "hold" },
        );
      }
    },
    [raise],
  );
  // THE OWN CLIP'S REMOVAL THAT DID NOT GO THROUGH after its dialog was
  // closed (ReelMenu.md): each failed attempt raised once; Retry asks the
  // same removal again, and while it is out the stream shows no wait word.
  const raisedRemoval = useRef<RemovalEntry | null>(null);
  // ONLY A FAILURE MADE WHILE THE STREAM IS OPEN rides its snackbar
  // (ReelMenu.md:57): a removal that had already failed elsewhere keeps its
  // line on the card where it failed when its clip comes on screen.
  const removalStore = useRemovals();
  const [failedBeforeOpen] = useState(() => removalStore.failedNow());
  const onRemovalFailed = useCallback(
    (entry: RemovalEntry, retry: () => void) => {
      if (entry === raisedRemoval.current || failedBeforeOpen.has(entry)) return;
      raisedRemoval.current = entry;
      raise({ kind: "own-remove-failed", source: "removal", onRetry: retry });
    },
    [failedBeforeOpen, raise],
  );
  // A FAILURE'S SNACKBAR LEFT UNANSWERED — swiped, closed, Escape, or replaced
  // — simply goes. The law makes a hold's unanswered snackbar its row on
  // `Didn't sign` (Reel.md:167, DidntSign.md), and that is not done here: the
  // pad's feeder into the `Didn't sign` store (`didnt-sign/rows.ts`) is not
  // built yet, so the hold is neither kept nor signed. A refusal and a removal never become a row.
  const leaveFault = useCallback(() => {
    holdOwner.current = null;
    setFault(null);
  }, []);
  // The direction the last move went, for the incoming clip's entrance.
  const [moved, setMoved] = useState<"next" | "previous" | null>(null);
  // A door that opens a post with its comments sheet up opens the one-clip
  // stream with postDetail.threadSheet up, landed on that comment as on the
  // page, the clip stopped under it (Reel.md:11).
  // A reply back from the restore begun at its seal stands the thread up over
  // its clip, the wizard at its seal (Restore.md:39; jakob 2026-12-16).
  // BACK THROUGH ONE OF THE THREAD'S OWN DOORS, the thread over the stream
  // stands as it was left: its offset, every branch the reader expanded
  // (Reel.md, as ReplyEntry.md:43 has it over the post; `thread-memory.ts`).
  // So does the way back of the guest's ask raised over it (GuestGate.md:35).
  const [beneathAsk] = useState(() => {
    const sheet = sheetBeneathAsk<ThreadBeneathAsk>();
    return sheet?.post.id === clip?.id ? sheet : null;
  });
  // The ask's comes first: its address can be the one a return came by.
  const [resumedThread] = useState(
    () =>
      beneathAsk?.thread ??
      (opening?.comment == null || clip === undefined
        ? null
        : recallThread({ reader, postId: clip.id, landOn: opening.comment, from: opening.from })),
  );
  useEffect(() => {
    if (resumedThread !== null) spendThread(resumedThread);
  }, [resumedThread]);
  const [commentsOpen, setCommentsOpen] = useState(
    () => opening?.comment != null || beneathAsk !== null || (clip !== undefined && hasHeldReply(reader, clip.id)),
  );
  const changeComments = useCallback(
    (open: boolean) => {
      setCommentsOpen(open);
      if (open && clip !== undefined) noteThreadClosed(clip.id, false);
    },
    [clip],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  // The post's tags-and-references sheet over the stream (Reel.md:87).
  const [refsOpen, setRefsOpen] = useState(false);
  // The clip the menu was last raised over, kept past the stream's last clip
  // (React's "storing information from previous renders" pattern).
  const [lastClip, setLastClip] = useState<PostView | null>(clip ?? null);
  if (clip !== undefined && clip.id !== lastClip?.id) setLastClip(clip);
  const [liveComments, setLiveComments] = useState<{ id: string; total: number } | null>(null);
  // THE MENU'S TWO READINGS CARRY THEIR COUNTS (ReelMenu.md; jakob 2026-12-16,
  // point 5e), read for the clip on screen as the detail reads its count lines
  // (`fetchHeldOpinions`, `fetchCitingArtifacts`: each count is its sheet's
  // length). Unknown until the reads land, when the rows read as every menu's.
  const clipId = clip?.id ?? null;
  const [readings, setReadings] = useState<{
    readonly id: string;
    readonly opinions: number | null;
    readonly citedBy: number | null;
  } | null>(null);
  useEffect(() => {
    if (clipId === null) return;
    let cancelled = false;
    const land = (part: "opinions" | "citedBy", count: number) => {
      if (cancelled) return;
      setReadings((held) => {
        const base = held?.id === clipId ? held : { id: clipId, opinions: null, citedBy: null };
        return { ...base, [part]: count };
      });
    };
    void guard.run(() => fetchHeldOpinions(client, clipId), PUBLIC_READ).then((outcome) => {
      if (outcome.kind === "success") land("opinions", outcome.value.length);
    });
    void guard.run(() => fetchCitingArtifacts(client, clipId), PUBLIC_READ).then((outcome) => {
      if (outcome.kind === "success") land("citedBy", outcome.value.length);
    });
    return () => {
      cancelled = true;
    };
  }, [client, guard, clipId]);
  const counts = readings !== null && readings.id === clipId ? readings : undefined;

  // THE READER'S HIDDEN SET TAKES CLIPS OUT AT ONCE (ReelMenu.md: "that
  // person's clips leave the stream at once, the one on screen too"), and its
  // Undo puts them back (29.4). A guest has no set.
  const hidden = useHiddenSet();
  const hiddenVersion = useSyncExternalStore(hidden.subscribe, hidden.snapshot, hidden.snapshot);
  useEffect(() => {
    if (reader === null) return;
    if (hidden.status === "unread") void hidden.ensure();
    session.syncHidden((author) => hidden.has(author), hidden.status === "read");
  }, [hidden, hiddenVersion, reader, session]);

  // THE ADDRESS FOLLOWS THE CLIP ON SCREEN, so a reload opens on it. The
  // native `replaceState` is the App Router's documented way to change the URL
  // without a navigation (Next docs, "Linking and navigating": window.history).
  useEffect(() => {
    if (clip === undefined) return;
    const here = `/reel/${clip.id}`;
    if (window.location.pathname !== here) window.history.replaceState(null, "", here);
  }, [clip]);

  const next = useCallback(() => {
    if (session.next()) setMoved("next");
  }, [session]);
  const previous = useCallback(() => {
    if (session.previous()) setMoved("previous");
  }, [session]);

  // THE KEYS PAGE TOO, for a reader with no swipe: the arrows and Page keys,
  // the scroller's own grammar. A key aimed at a control — the seek slider,
  // a field in a sheet — is that control's.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || commentsOpen || menuOpen) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, [role=slider], [role=dialog], dialog") !== null) return;
      if (event.key === "ArrowDown" || event.key === "PageDown") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        previous();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commentsOpen, menuOpen, next, previous]);

  // THE SWIPE: a vertical drag past `SWIPE_PX` that travelled more than it
  // strayed. Controls that own their own drag — the seek line, the opinion's
  // hold — stop the pointer before it reaches here.
  const start = useRef<{ x: number; y: number; inCaption: boolean } | null>(null);
  // Whether the last press travelled: a drag is never also a tap on the clip.
  const travelled = useRef(false);
  const onPointerDown = (event: ReactPointerEvent) => {
    // THE STREAM PAGES BY A SWIPE ON THE CLIP OUTSIDE THE CAPTION (Reel.md:75;
    // jakob 2026-12-16, point 13): a drag that starts in the caption is its own —
    // the unfolded text scrolling, and past its end nothing at all.
    const inCaption = event.target instanceof Element && event.target.closest(CAPTION_SELECTOR) !== null;
    start.current = { x: event.clientX, y: event.clientY, inCaption };
    travelled.current = false;
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const from = start.current;
    start.current = null;
    if (from === null) return;
    const dy = event.clientY - from.y;
    const dx = event.clientX - from.x;
    travelled.current = Math.hypot(dx, dy) >= TAP_SLOP_PX;
    if (from.inCaption) return;
    if (Math.abs(dy) < SWIPE_PX || Math.abs(dy) < Math.abs(dx)) return;
    if (dy < 0) next();
    else previous();
  };
  // A TAP ON THE CLIP PAUSES IT, AND A TAP AGAIN PLAYS IT (Reel.md:41, :43;
  // jakob 2026-12-16, point 5f: "just click anywhere on the clip where there is
  // no other clickable element"). The tap is the stage's only where no control
  // stands: a control, the veil's reveal (which keeps its press to itself) and
  // anything a sheet or the pad raised answer for themselves (:49), and so does
  // a tap whose element stands outside the stream's own box — a portal's.
  const tapToggleRef = useRef<(() => void) | null>(null);
  const onStageClick = (event: ReactMouseEvent) => {
    if (travelled.current || commentsOpen || menuOpen || refsOpen) return;
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (target.closest(OWN_TAP) !== null) return;
    tapToggleRef.current?.();
  };
  // A wheel's notch is one page, not a scroll: the stream has no offset.
  const wheelAt = useRef(0);
  const onWheel = (event: ReactWheelEvent) => {
    if (Math.abs(event.deltaY) < 20 || event.timeStamp - wheelAt.current < 400) return;
    wheelAt.current = event.timeStamp;
    if (event.deltaY > 0) next();
    else previous();
  };

  // THE WAY BACK (Reel.md:111-115), the media disc's surface because it sits
  // on photography. Back closes onto the origin exactly — the origin keeps its
  // own place (`feed-memory.ts`), so the arrow does not scroll it. It is also
  // the way out of a stream with no clip left (round 73's `emptied`).
  const backDisc = (
    <Link
      href={back.href}
      scroll={false}
      aria-label={back.label}
      {...testAttributes(part(REEL, "backDisc"))}
      className="cg-state cg-focus cg-hit absolute grid size-9 place-items-center rounded-full"
      style={{ top: 8, left: 8, zIndex: 4, background: "var(--surface-snackbar)", color: "var(--on-surface-snackbar)" }}
    >
      <Icon name="arrow_back" size={20} />
    </Link>
  );
  const snackbar =
    fault !== null ? (
      <Snackbar
        errors
        tone="error"
        testId="reel-snackbar"
        node={{ ...part(REEL, "snackbar"), key: fault.kind }}
        message={FAULT_WORDS[fault.kind]}
        action={fault.onRetry === undefined ? undefined : { label: "Retry", onAction: fault.onRetry }}
        token={fault.token}
        onDismiss={leaveFault}
      />
    ) : (
      <Snackbar
        errors
        testId="reel-snackbar"
        node={part(REEL, "snackbar")}
        message={snack?.message ?? null}
        action={snack?.action}
        token={snack?.token}
        onDismiss={dismiss}
      />
    );
  const bar = (
    <BottomNav
      active={streamRoot(state.origin)}
      signedIn={phase === "signedIn"}
      node={part(REEL, "bottomBar")}
      onLocked={(message) => notifyOver(message)}
    />
  );
  // THE POST'S OWN MENU, over the stream (ReelMenu.md; ReelMenu.jsx): the
  // card's rows, the reader's or the own, through the one host every surface
  // raises it with — Save, Hide and their Undo, Report's confirm, Remove's
  // think-twice dialog, the readings, the license and the guest gate are that
  // host's, never a second copy. Its sheet suspends the stage as the comments
  // sheet does, so the clip pauses under it and plays on from where it paused
  // when it closes without leaving. No Share row folds in at any width: the
  // rail keeps the share (round 73, a reading written as law). It outlives the
  // last clip, so a hide that empties the stream lets the sheet finish closing.
  const menu = (
    <PostMenuHost
      post={clip ?? lastClip}
      open={menuOpen}
      onClose={() => setMenuOpen(false)}
      nodes={{ sheet: part(REEL, "menuSheet"), row: reelMenuRow }}
      testId="reel-menu"
      notify={notifyOver}
      narrowShare={false}
      counts={counts}
      // An edit begun here returns here (Reel.md, ReelMenu.md; point 29).
      editFrom={lastClip === null ? null : streamFrom(lastClip.id, streamOriginToken(state.origin))}
      // THE STREAM STAYS ON IT, its mark in the clip's place (ReelMenu.md:
      // "the reader's own clip's removal is taken -> the stream stays on it").
      onRemoved={(removed) => session.replace(removed)}
    />
  );

  if (clip === undefined) {
    // EVERY CLIP WAS THE HIDDEN PERSON'S: the stream STAYS and reads the house
    // empty state on its black, the hide's Undo still on the snackbar, and the
    // back disc is the way out — no rail, caption, sound disc or seek line
    // (jakob 2026-11-30, 29.4: "the nothing here variant"; round 73's
    // `emptied`). It never closes by itself.
    return (
      <>
        <Ground>
          {emptied(state) && (
            <div {...testAttributes(STAGE)} className="absolute inset-0 grid place-items-center px-4">
              <EmptyState title={NOTHING_HERE_YET} node={part(STAGE, "empty")} testId="reel-empty" />
            </div>
          )}
          {backDisc}
          {snackbar}
        </Ground>
        {bar}
        {menu}
      </>
    );
  }
  const comments = liveComments?.id === clip.id ? liveComments.total : clip.comments.totalCount;

  return (
    <>
      <Ground>
        <div
          className="absolute inset-0"
          style={{ touchAction: "none" }}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (start.current = null)}
          onWheel={onWheel}
          onClick={onStageClick}
        >
          {/* THE STREAM'S ONE STAGE (web-stage-law.md L01). */}
          <StageHost>
            <Clip
              key={clip.id}
              post={clip}
              state={state}
              entrance={moved}
              onRetry={() => session.retry()}
              onOpenComments={() => changeComments(true)}
              comments={comments}
              onCopied={() => notifyOver(LINK_COPIED)}
              onLocked={(message) => notifyOver(message)}
              onOpenMenu={() => setMenuOpen(true)}
              onOpenRefs={() => setRefsOpen(true)}
              onHoldLine={onHoldLine}
              onRemovalFailed={onRemovalFailed}
              landing={opening?.landing != null}
              tapToggleRef={tapToggleRef}
              still={session.isStill(clip.id)}
              onStill={(still) => session.still(clip.id, still)}
            />
          </StageHost>
          {backDisc}
        </div>
        {snackbar}
      </Ground>
      {/* THE BOTTOM BAR STAYS (Reel.md:93), its origin's root lit
          (`streamRoot`) — the ordinary bar in the APP'S theme, light or dark,
          below the stream's black and never over the clip (jakob 2026-11-30,
          question 29.3: "the bottom bar should have the apps theme color and
          not always black"). */}
      {bar}
      {menu}
      {/* THE SAME COMMENTS SHEET, over the clip (Reel.md:223): its covering
          layer stops the clip — a sheet suspends the stage. */}
      {/* THE POST'S TAGS-AND-REFERENCES SHEET over the stream, raised by the
          caption's tags line (Reel.md:87): the sheet drawn once, one path
          wherever it is raised. A sheet suspends the stage, so the clip stops
          under it and plays on when it closes, if it was playing (:85). */}
      <StreamRefsSheet
        post={clip}
        open={refsOpen}
        onClose={() => setRefsOpen(false)}
        from={streamFrom(clip.id, streamOriginToken(state.origin))}
      />
      <CommentsSheet
        // The stream raises postDetail.threadSheet, the thread drawn once
        // (Reel.md:225).
        node={THREAD_SHEET}
        open={commentsOpen}
        onOpenChange={changeComments}
        onClosed={() => noteThreadClosed(clip.id, true)}
        post={clip}
        store={store}
        // The clip's own id is the thread itself, no comment to land on
        // (`commentsOrigin`): it rises at its top.
        landOn={resumedThread === null && opening?.comment !== clip.id ? (opening?.comment ?? null) : null}
        resume={resumedThread}
        resumeEdit={opening?.editing ?? null}
        aimReply={opening?.reply === true}
        onCount={(total) => setLiveComments({ id: clip.id, total })}
        // Its doors come back to the post, opened from the stream at this clip.
        from={streamFrom(clip.id, streamOriginToken(state.origin))}
      />
    </>
  );
}

/** The veil's predicate (settings packet B5): sensitive, and the account does not always unveil. */
function useStreamVeil(post: PostView): { veiled: boolean; reveal: (veil: HTMLElement) => void } {
  const ask = useVeilGate();
  const alwaysUnveil = useAlwaysUnveil();
  const signature = sensitiveSignature(post);
  const revealed = useRevealed(post.id, signature);
  const sensitive = !payloadIsRedacted(post) && bodyIsSensitive(post) && !alwaysUnveil;
  return {
    veiled: sensitive && !revealed,
    // ONE REVEAL FOR THE POST, AND IT LASTS THE SESSION (ReelSensitive.md:29):
    // the shared reveal store every surface showing the post reads. The tap
    // asks first (`veil-gate.tsx`), on this face and on the caption's Show.
    reveal: (veil) => ask(() => rememberReveal(post.id, signature), veil),
  };
}

function Clip({
  post,
  state,
  entrance,
  onRetry,
  onOpenComments,
  comments,
  onCopied,
  onLocked,
  onOpenMenu,
  onOpenRefs,
  onHoldLine,
  onRemovalFailed,
  landing,
  tapToggleRef,
  still,
  onStill,
}: {
  post: PostView;
  state: StreamState;
  entrance: "next" | "previous" | null;
  onRetry: () => void;
  onOpenComments: () => void;
  comments: number;
  onCopied: () => void;
  /** An applicant's face, told on the stream's own snackbar (Reel.md:185). */
  onLocked: (message: string) => void;
  onOpenMenu: () => void;
  /** The caption's tags line raises the post's tags-and-references sheet (Reel.md:87). */
  onOpenRefs: () => void;
  onHoldLine: (clip: string, line: RowLineState | null) => void;
  onRemovalFailed: (entry: RemovalEntry, retry: () => void) => void;
  /**
   * The stream opened as the landing after the reader created or edited the
   * post: its clip on the stage is no seeing (Reel.md:165, :167).
   */
  landing: boolean;
  /** The stage's tap on the clip, which the player fills (`VideoPlayer` `tapToggleRef`). */
  tapToggleRef: { current: (() => void) | null };
  /** The reader left this clip stopped by a tap (Reel.md:173). */
  still: boolean;
  onStill: (still: boolean) => void;
}) {
  // A REMOVED CLIP STANDS AS ITS MARK IN ITS PLACE (ReelMenu.md: the own
  // removal taken; round 73, 29.5: a removal or redaction learned): the payload
  // went, so the clip, the sound disc and the seek line go with it, and the
  // title and the words with the caption — the rail and the handle stay.
  const removed = payloadIsRedacted(post);
  const commentCount = useCommentCount(post, comments, null);
  const [media] = removed ? [] : galleryItems(post);
  const { veiled, reveal } = useStreamVeil(post);
  const standing = useStanding(post.id, isPending(post));
  const scoreReader = useScoreReader();
  const shareCapable = useShareCapable();
  // THE PLATFORM'S SHARE SHEET OVER THE STREAM PAUSES THE CLIP as the opinion
  // pad does, and its closing plays it on if it was playing (Reel.md:249, :251;
  // jakob 2026-12-22): the pad's own signal, held while a share is out. The
  // sheet is the system's, so the share's promise is the page's only word on
  // its closing. Counted, because a second press while one sheet stands is
  // refused at once and must not end the first one's cover. It is this clip's:
  // a swipe away takes it along, so a share that never answers holds no other clip.
  const [sharesOut, setSharesOut] = useState(0);
  useCoversSurface(sharesOut > 0, "pause");
  // THE OWN CLIP'S REMOVAL, ITS DIALOG CLOSED (ReelMenu.md): while it is out
  // the clip stands as it was and no wait word stands on the stream; if it did
  // not go through, the host's error snackbar says so (`onRemovalFailed`).
  const removals = useRemovals();
  const removal = removals.entry(post.id);
  const failedRemoval = removal !== null && removal.closed && removal.phase === "failed" ? removal : null;
  useEffect(() => {
    if (failedRemoval !== null) onRemovalFailed(failedRemoval, () => removals.retry(post.id));
  }, [failedRemoval, onRemovalFailed, removals, post.id]);
  // A CLIP STANDING ON THE STREAM'S STAGE COUNTS ITS POST SEEN, once (the
  // packet's RL-G14 reading; Reel.md:165 — the top-layer content, whole), save
  // on the stream that opens as the landing after the reader created or
  // edited the post: then it never counts, joins no History and stands under
  // no seen separator (Reel.md:167; History.md:7, the post page's own rule).
  useSeenOnOpen(landing ? null : post.id);

  const from = streamFrom(post.id, streamOriginToken(state.origin));
  // Which kept pick the rail's control holds on the post, told by the control.
  const [kept, setKept] = useState<"key" | "review" | null>(null);
  const author = post.author;
  const title = removed ? null : (post.title.value ?? null);
  const description = removed ? null : (post.description.value ?? null);
  // WHOSE MARK THE VEIL IS: the author's mark alone says (`veilSource`) — every
  // status, `moderationStatus` included, reads the OR of the two marks — and
  // the reason follows it where there is one (ReelSensitive.md:9).
  const source = veilSourceLine(veilSource(post), veilReason(post));

  const notice = saysLastClip(state) ? (
    <ReelPlate node={part(CAPTION, "notice")}>
      <span className="text-on-surface-variant">{LAST_CLIP_HERE}</span>
    </ReelPlate>
  ) : state.fault ? (
    <ReelPlate node={part(CAPTION, "notice")}>
      <span className="text-on-surface-variant">{COULDNT_LOAD_MORE}</span>
      <InlineAction size="sm" ariaLabel="Retry loading more" onClick={onRetry} node={part(CAPTION, "notice.retry")}>
        Retry
      </InlineAction>
    </ReelPlate>
  ) : undefined;

  return (
    <div
      className={
        entrance === "next" ? "cg-reel-next absolute inset-0" : entrance === "previous" ? "cg-reel-previous absolute inset-0" : "absolute inset-0"
      }
    >
      {/* THE CLIP ON THE BLACK, by the stream's one fit (`streamFit`;
          Reel.md:29-45; jakob 2026-12-22): its own shape, centred, a clip of
          9:16 or taller filling an upright stage and standing whole on one at
          least as wide as tall, every other whole. The stage is the size query
          container that decides it (`STAGE_FIT`). The shape is the post's,
          or the player's where the post states none (:37).
          The veiled clip follows the same fit (ReelSensitive.md:13): it
          stays mounted and blurred in place, so the unveil moves nothing and
          is an eligibility change on the same element (ReelSensitive.jsx
          :24-28; `body-veil.tsx`). */}
      <div {...testAttributes(STAGE, undefined)} className="absolute inset-0 overflow-hidden [container-type:size]">
        <div
          aria-hidden={veiled ? "true" : undefined}
          className="absolute inset-0"
          style={veiled ? { filter: "blur(24px)", transform: "scale(1.06)" } : undefined}
        >
          <VeilContext.Provider value={veiled}>
            {media !== undefined && media.src && (
                <div className="absolute inset-0">
                  <VideoPlayer
                    src={media.src}
                    // NO POSTER: "the stream never shows a clip's cover" while
                    // the clip can still load — black before the first picture
                    // (jakob 2026-11-30, question 29.2; Reel.md:145). The cover
                    // is handed over only for the face of a clip that cannot
                    // load (Reel.md:73).
                    cover={media.poster}
                    altText={media.altText}
                    durationMs={media.durationMs}
                    mediaId={media.mediaId}
                    surface="stream"
                    framed
                    fit={(reported) => streamFit(media.sourceRatio ?? reported)}
                    testId="reel-clip"
                    soundNode={part(REEL, "soundDisc")}
                    playNode={part(REEL, "playDisc")}
                    seekNode={part(REEL, "seekLine")}
                    loadingNode={{ ...part(STAGE, "loading"), key: "loading" }}
                    retryNode={part(STAGE, "retry")}
                    tapToggleRef={tapToggleRef}
                    still={still}
                    onStill={onStill}
                  />
                </div>
            )}
          </VeilContext.Provider>
        </div>
        {removed && (
          // Centred on the stage's black, kept clear of the rail as the veil's
          // face is (ReelMenu.jsx `own-removed`: left 16, right 76).
          <div className="absolute" style={{ left: 16, right: 76, top: "50%", transform: "translateY(-50%)" }}>
            <RemovedPlaceholder
              reason={removalReason(post)}
              when={removalWhen(post)}
              node={part(STAGE, "removalMark")}
              testId="reel-removed"
            />
          </div>
        )}
        {veiled && (
          // THE STANDARD VEIL'S MEDIA FACE over the whole frame (ReelSensitive.jsx
          // :42-48): the mark, whose mark it is, and the face's words kept clear
          // of the rail on both sides (`faceGutter="76px"`) so they stay centred.
          // A LEAF INSIDE THE STAGE beside the clip it covers (`stage.veil`,
          // the data-node join's wrapper rule), so only the clip beneath is
          // hidden from assistive tech, never the veil's own control.
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              reveal(event.currentTarget);
            }}
            aria-label={`${VEIL_LABEL}. ${source}`}
            {...testAttributes(part(STAGE, "veil"))}
            className="cg-focus absolute inset-0 grid cursor-pointer place-items-center border-0 p-0"
            style={{ background: "color-mix(in oklab, var(--scrim-dialog) 55%, transparent)", zIndex: 1 }}
          >
            <span className="flex flex-col items-center gap-2 text-center" style={{ padding: "0 76px", color: "#fff" }}>
              <VisibilityGlyph />
              <span className="text-label-large">{VEIL_LABEL}</span>
              <span className={`text-body-small ${WRITTEN}`} style={{ opacity: 0.85 }}>
                {source}
              </span>
            </span>
          </button>
        )}
      </div>
      {/* THE TWO WASHES (Reel.jsx:66-74): chrome over photography needs its own
          contrast, and a gradient does it without drawing a bar. Inert, so a
          veil beneath keeps the whole frame as its tap (ReelSensitive.jsx:54). */}
      <div
        aria-hidden="true"
        {...testAttributes(part(REEL, "washTop"))}
        className="pointer-events-none absolute inset-x-0 top-0"
        style={{ height: 140, zIndex: 2, background: "linear-gradient(to bottom, rgba(0,0,0,0.45), rgba(0,0,0,0))" }}
      />
      <div
        aria-hidden="true"
        {...testAttributes(part(REEL, "washBottom"))}
        className="pointer-events-none absolute inset-x-0 bottom-0"
        style={{ ...WASH_BOTTOM, zIndex: 2 }}
      />
      <ReelRail
        node={RAIL}
        bottom={RAIL_FOOT}
        author={
          author === null
            ? null
            : {
                handle: author.handle,
                displayName: author.displayName.value ?? author.handle,
                src: author.avatar?.url ?? null,
                // The profile's way back reads `Back to the stream`
                // (copy-voice.md:1016-1018); the reader's own clip's opens the
                // Profile tab at its root instead, its route handing over
                // (Reel.md's own-clip rule, `own-profile-route.ts`).
                href: `/u/${encodeURIComponent(author.handle)}?from=${encodeURIComponent(from)}`,
              }
        }
        stance={
          // THE SYSTEM'S OWN CONTROL in its media dress: the same tap, hold,
          // pad over the paused clip, seal, guest gate and key notice
          // (Reel.md:63-77; graph.json Reel via 4).
          <StanceControl
            overMedia
            target={{ id: post.id, kind: "post", label: "this post" }}
            subject={postSubject(post)}
            testIdPrefix="reel-stance"
            node={part(RAIL, "stance")}
            // No line beside the face: the stream's error snackbar says a
            // hold that did not sign or was refused (Reel.md).
            onLine={(line) => onHoldLine(post.id, line)}
            // A kept pick says so above the caption's title, never under the
            // rail's face (Reel.md:73-79).
            onKept={setKept}
            onLocked={onLocked}
          />
        }
        comments={commentCount}
        onOpenComments={onOpenComments}
        share={
          shareCapable
            ? {
                onShare: () => {
                  // Where the link is copied instead no sheet stands, and the clip plays on.
                  const covered = raisesShareSheet() ? 1 : 0;
                  setSharesOut((out) => out + covered);
                  void shareLink(new URL(`/posts/${post.id}`, window.location.href).toString()).then(
                    (outcome) => {
                      setSharesOut((out) => out - covered);
                      if (outcome === "copied") onCopied();
                    },
                  );
                },
              }
            : undefined
        }
        score={{
          // THE SAME FIGURE THE CARD WEARS, the one the latest fetch of the post
          // found (Reel.md:105, :111, :113 — `standing.ts`, the score readout's
          // store), and every face is the door to the TRACE, Why this reached
          // you, as the score is on every other host (Reel.md:107, :181; jakob
          // 2026-12-16, point 5a): its back arrow reads `Back to the stream` and
          // returns the stream on this clip (:179). The tap hands the trace
          // what the stream holds, as a card's slot does (`ScoreSlot`).
          value: standing.kind === "figure" ? cardFigure(standing.score) : DASH,
          settling: standing.kind === "settling",
          href: traceHref({
            targetId: post.id,
            kind: "post",
            origin: { kind: "stream", postId: post.id, via: streamOriginToken(state.origin) },
            settling: standing.kind === "settling",
          }),
          onOpen: () =>
            beginTrace(post.id, postCover(post), standing.kind === "settling" ? null : heldViewer(scoreReader)),
        }}
        onOpenMenu={onOpenMenu}
      />
      <ReelCaption
        node={CAPTION}
        bottom={CAPTION_FOOT}
        handle={author?.handle ?? null}
        title={title}
        description={description}
        notice={notice}
        veiled={veiled}
        onReveal={reveal}
        pending={kept === "key" ? WAITING_FOR_KEY : kept === "review" ? WAITING_FOR_REVIEW : null}
        tagsLine={
          // THE CARD'S OWN TAGS-AND-REFERENCES LINE closes the caption, one
          // control opening the sheet, in the media dress; nowhere when the
          // post carries no tag and no reference (Reel.md:81-85). Readable
          // over the veil, as the title is (ReelSensitive.md).
          removed || (post.topics.length === 0 && post.referenceCount === 0) ? undefined : (
            <TopicsLine
              topics={post.topics.map((claim) => ({ name: claim.hashtag.name.value ?? "", pending: claim.pending }))}
              references={post.referenceCount}
              testIdPrefix="reel-caption"
              node={part(CAPTION, "tagsLine")}
              onOpen={onOpenRefs}
              overMedia
            />
          )
        }
      />
    </div>
  );
}

/**
 * The post's tags-and-references sheet over the stream (Reel.md:87-91): its
 * rows read by id as it rises (`useReferencesOnOpen`), and every door in it
 * carries the stream's origin, so a tag's page and a cited post read `Back to
 * the stream` (TagPage.md, PostDetail.md; jakob 2026-12-16, point 5c).
 */
function StreamRefsSheet({
  post,
  open,
  onClose,
  from,
}: {
  post: PostView;
  open: boolean;
  onClose: () => void;
  from: string;
}) {
  const cited = useReferencesOnOpen({ open, node: { kind: "Post", id: post.id }, count: post.referenceCount });
  return (
    <RefsSheet
      open={open}
      onClose={onClose}
      topics={post.topics}
      count={post.referenceCount}
      references={cited.references}
      failed={cited.failed}
      onRetry={cited.retry}
      from={from}
      citedPostFrom={from}
      node={REFS_SHEET}
      testId="reel-refs-sheet"
    />
  );
}
