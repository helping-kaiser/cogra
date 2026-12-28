// THE STREAM'S HELD STATE — the list it was opened from, narrowed, and where
// the reader stands in it (Reel.md:3, :33-49; the reel packet's BD-R2 hold).
//
// WHAT IT HOLDS. "ALWAYS the stream carries every clip at least as tall as it
// is wide, portrait or square, of the list it was opened from and only those,
// that list narrowed to them in its order — the feed it narrowed, Saved's
// cards, History's rows, the profile's posts or a tag page's list … and by no
// ranking of its own" (Reel.md:3). So a session is that ORIGIN, the origin's
// rows narrowed by the one predicate (`stream-clip.ts`), the clip on screen,
// and the origin's own way to its next page. Nothing here ranks, sorts or
// compares: rows enter in the origin's order and stay in it.
//
// WHERE IT LIVES. Module scope, like the feed's memory (`feed-memory.ts`) and
// for the same reason: the App Router unmounts a page on navigation, and the
// stream must survive its own score door — "the stream holds its place while
// the detail is up", and the detail's clip tap "expands back into the stream,
// the reader's place held" (PostDetailVideo.md:33; graph.json PostDetailVideo
// via 3). A cold start holds nothing, so a cold link opens a stream of its
// one clip whose way back is the feed's root (readme §13, the layer law).
//
// THE SWIPE GRAMMAR (Reel.md:33-49), as state:
// - up brings the next clip of the same list; on the last clip it stays and
//   never wraps, and with no clip after it the caption's head says so
//   (`saysLastClip`; Reel.md:147-149, design round 89 reel fill, d0a3c5c6c);
// - down brings the one before; on the first it stays, never wraps, never
//   closes;
// - past the clips loaded, the origin's next page is asked for — and a page
//   holding no clip asks for the one after it (the shared fill rule,
//   ranked-feed-api §5.1) — while the clip on screen stays and plays on. A
//   load that fails after the reader swiped for it raises `Couldn't load
//   more` with Retry, and the line goes once the clips come;
// - nothing here moves by itself: a page that lands adds clips, never moves
//   the reader onto them (Reel.md:41).

import type { Outcome } from "@/lib/api/outcome";
import type { PostView } from "@/lib/api/content-api";

import { onAccountChange } from "@/lib/session/account-change";
import { parseOpinionsOrigin } from "@/lib/profile/opinions-route";
import { backFor, carriedOrigin, parseInvitesOrigin, personHref, personOrigin, tagOrigin } from "@/lib/ui/back-origin";

import { isStreamClip } from "./stream-clip";
import { streamClipOf, streamViaOf } from "./stream-origin";

/** Where the stream was opened from — what it narrows, and where back goes. */
export type StreamOrigin =
  | { readonly kind: "feed" }
  | { readonly kind: "saved" }
  | { readonly kind: "history" }
  /**
   * Explore's search results (Reel.md:3, :5; jakob 2026-12-16, point 9): the
   * clips of the post results the search shows, in its order
   * (`search-stream.ts`); its way back is Explore as it was left.
   */
  | { readonly kind: "search" }
  | {
      readonly kind: "profile";
      readonly handle: string;
      readonly own: boolean;
      /**
       * Where someone's profile was itself opened from, which the way back
       * hands it again: the profile keeps its own back arrow and the root its
       * stack began in (ProfilePosts.md:53, :61; readme §4, "a stack is where a
       * screen was opened FROM").
       */
      readonly from?: string | null;
      /**
       * Your own profile reached by its handle (`/u/<you>` — a feed chip, a
       * search result), inside the stack it was opened in rather than at the
       * Profile tab's root: the way back returns there, still naming it yours.
       */
      readonly byHandle?: boolean;
    }
  | {
      /**
       * A DOOR STANDING IN NO LIST whose media opens the stream — a
       * notification, a search result row, a reference or citing row, a
       * comment's head row or card, a chronicle row, a comment's target, the
       * landing after the reader created or edited the post (Reel.md:7; jakob
       * 2026-12-16, point 5d): the stream holds that one clip, and `from` is
       * where the door stood, which the way back names by the post detail's
       * origin table (Reel.md:251). Null is no origin, a cold link's too:
       * `Back to feed`.
       */
      readonly kind: "door";
      readonly from: string | null;
    }
  | {
      /**
       * A tag's page (TagPage.md:73; Reel.md:3, "a tag page's list, whose
       * clips are the ones tagged with that tag"): `name` as the page was
       * asked for, the name its own doors carry (`tagOrigin`).
       */
      readonly kind: "tag";
      readonly name: string;
      /** Where the tag page was itself opened from, which the way back hands it again. */
      readonly from?: string | null;
    };

/** The way back, by the stream's noun table (Reel.md:249; readme §13, the nav-noun sweep). */
export function streamBack(origin: StreamOrigin): { readonly href: string; readonly label: string } {
  switch (origin.kind) {
    case "feed":
      return { href: "/feed", label: "Back to feed" };
    case "saved":
      return { href: "/saved", label: "Back to Saved" };
    case "history":
      return { href: "/history", label: "Back to History" };
    case "search":
      // "Back to the search from Explore's search results" (Reel.md, the back disc line).
      return backFor("search");
    case "profile":
      // "Back to the profile from another's posts and Back to your profile
      // from the reader's own" (Reel.md:89) — wherever your own was reached.
      return origin.own && origin.byHandle !== true
        ? { href: "/profile", label: "Back to your profile" }
        : {
            href: personHref(origin.handle, origin.from ?? null),
            label: origin.own ? "Back to your profile" : "Back to the profile",
          };
    case "door":
      // "reel.backDisc names where the door stood by the post detail's origin
      // table" (Reel.md:251) — the same table the post's page read.
      return backFor(origin.from);
    case "tag":
      // "Back to with the tag's name from a tag page" (Reel.md:115), the
      // blessed `Back to #<thattag>` — the origin table's own tag row, so the
      // stream and the page's other doors cannot name it two ways.
      return backFor(tagOrigin(origin.name, origin.from ?? null));
  }
}

/**
 * The origin token of the list the stream narrowed — what a drill-in from that
 * list carries as its `from` — or null for the feed's. The stream's doors chain
 * it (`streamFrom`), and the shell's one table reads the lit root off it.
 */
export function streamOriginToken(origin: StreamOrigin): string | null {
  switch (origin.kind) {
    case "feed":
      return null;
    case "saved":
    case "history":
    case "search":
      return origin.kind;
    case "profile":
      return origin.own && origin.byHandle !== true ? "profile" : personOrigin(origin.handle, origin.from ?? null);
    case "door":
      return origin.from;
    case "tag":
      // The page's own `from` chained, so the bar lights the root the tag page
      // stands in (readme.md:4147-4148, "a stream opened from a tag page lights
      // that same root").
      return tagOrigin(origin.name, origin.from ?? null);
  }
}

/** One page of the ORIGIN's list, unnarrowed, as the origin reads it. */
export type OriginPage = { readonly rows: readonly PostView[]; readonly hasMore: boolean };

/**
 * The origin's next page. Each call continues where the last answered one
 * ended; a failed call leaves its place, so asking again asks for the same
 * page (Reel.md:137).
 */
export type LoadOrigin = () => Promise<Outcome<OriginPage>>;

/**
 * How a door opened the stream, said once to the screen that first shows it
 * (`pendingOpening`, then `spendOpening`): the thread up and landed on a comment, the reply composer
 * aimed at it, and the landing after the reader's own create or edit.
 */
export type StreamOpening = {
  /** A comment to land the thread on, raised over the clip (Reel.md:11). */
  readonly comment: string | null;
  /** The landing aims the reply composer at that comment. */
  readonly reply: boolean;
  /**
   * A comment edit opening again over the thread, back from the restore begun
   * at its key-absent seal (`comment-editor.tsx` `commentEditReturn`).
   */
  readonly editing?: string | null;
  /**
   * The landing after the reader created the post (`published`) or signed an
   * edit of it (`edited`): no seeing (Reel.md:165, :167), and the create's
   * snackbar (:13).
   */
  readonly landing: "published" | "edited" | null;
  /**
   * Where the door stood (its `from`): a return through one of the thread's
   * own doors names the thread's origin, and finds the thread as it was left.
   */
  readonly from: string | null;
};

/** What the stream screen reads. A new object on every change. */
export type StreamState = {
  readonly origin: StreamOrigin;
  readonly clips: readonly PostView[];
  readonly index: number;
  /** The origin holds rows past what was read. */
  readonly hasMore: boolean;
  readonly loading: boolean;
  /** `Couldn't load more` stands at the caption's head (Reel.md:135). */
  readonly fault: boolean;
};

/** The clip on screen. */
export function onScreen(state: StreamState): PostView | undefined {
  return state.clips[state.index];
}

/** The list holds no clip after the one on screen. */
export function atTheEnd(state: StreamState): boolean {
  return state.index === state.clips.length - 1 && !state.hasMore;
}

/**
 * WHETHER THE STREAM SAYS "That's the last clip here.": at a list's end, a
 * list that happens to hold one clip included. A stream that opened holding
 * one clip as a post's own view is no list and says nothing (Reel.md:147, :149;
 * jakob 2026-12-22): the landing after the reader created or edited the post,
 * every other door standing in no list, and a cold link, which are the streams
 * of origin `door`. This is the condition's one home.
 */
export function saysLastClip(state: StreamState): boolean {
  return atTheEnd(state) && state.origin.kind !== "door";
}

/** "Nothing here yet." — every clip the stream held has left it (round 73's `emptied`; jakob 2026-11-30, 29.4). */
export function emptied(state: StreamState): boolean {
  return state.clips.length === 0;
}

export class StreamSession {
  private state: StreamState;
  private readonly listeners = new Set<() => void>();
  /** The last load failed; the swipe that wanted it raises the fault. */
  private failedLoad = false;
  /** The reader swiped up past the loaded clips since the last load landed. */
  private wanted = false;
  /**
   * EVERY CLIP THE LIST GAVE, in its order, the ones a hide took out included:
   * `state.clips` is this less `drop`, so an Undo puts them back in their
   * places (jakob 2026-11-30, 29.4).
   */
  private all: PostView[];
  private drop: (clip: PostView) => boolean = () => false;
  /** The clip that stood when the last clip left — where an Undo from the emptied stream stands again. */
  private emptiedOn: string | null = null;
  /**
   * The authors already hidden when the stream first knew the reader's hidden
   * set (`syncHidden`): their clips came with the list it was opened from — a
   * hidden person's own profile — and stay; only a hide made since takes clips out.
   */
  private hiddenAtOpen: Set<string> | null = null;

  constructor(
    origin: StreamOrigin,
    rows: readonly PostView[],
    startId: string,
    private readonly more: LoadOrigin | null,
    hasMore: boolean,
  ) {
    const clips = rows.filter(isStreamClip);
    this.all = clips;
    const at = clips.findIndex((clip) => clip.id === startId);
    this.state = {
      origin,
      clips,
      index: Math.max(0, at),
      hasMore: more !== null && hasMore,
      loading: false,
      fault: false,
    };
  }

  get snapshot(): StreamState {
    return this.state;
  }

  /** Whether `postId` is one of the stream's clips — a return into it. */
  holds(postId: string): boolean {
    return this.state.clips.some((clip) => clip.id === postId);
  }

  /**
   * THE READER'S HIDDEN SET, AS IT STANDS NOW (ReelMenu.md: "that person's
   * clips leave the stream at once, the one on screen too"). `isHidden` is the
   * set's answer; `known` says the set has been read, so the authors hidden
   * before the stream opened can be told from a hide made on it. A person
   * unhidden since leaves that first count, so hiding them again takes their
   * clips out.
   */
  syncHidden(isHidden: (author: string) => boolean, known: boolean): void {
    if (this.hiddenAtOpen === null) {
      if (!known) return;
      this.hiddenAtOpen = new Set(
        this.all.map((clip) => clip.author?.id).filter((id): id is string => id != null && isHidden(id)),
      );
    }
    const atOpen = this.hiddenAtOpen;
    for (const author of atOpen) if (!isHidden(author)) atOpen.delete(author);
    this.exclude((clip) => {
      const author = clip.author?.id;
      return author != null && isHidden(author) && !atOpen.has(author);
    });
  }

  /**
   * Takes out the clips `drop` names and puts back the ones it no longer
   * names, each in its place in the list. THE SCREEN STAYS ON ITS CLIP while
   * that clip stands (29.4: "Undo puts the clips back … and the screen stays on
   * the clip it shows"); a clip on screen that leaves hands the screen to the
   * next clip standing after it, else to the one before it (29.4: "a hidden
   * last clip: the one before takes the screen"), else to no clip at all — the
   * emptied stream, which stays.
   */
  exclude(drop: (clip: PostView) => boolean): void {
    this.drop = drop;
    this.reflow();
  }

  /**
   * The clip `post.id` as it stands now — a removal's mark taken or learned
   * (ReelMenu.md: "the stream stays on it"; round 73, 29.5: "its mark stands
   * on reel.stage at once"). Nothing moves.
   */
  replace(post: PostView): void {
    const at = this.all.findIndex((clip) => clip.id === post.id);
    if (at < 0) return;
    this.all = this.all.map((clip) => (clip.id === post.id ? post : clip));
    this.reflow();
  }

  private reflow(): void {
    const standing = onScreen(this.state)?.id ?? this.emptiedOn;
    const clips = this.all.filter((clip) => !this.drop(clip));
    if (clips.length === 0) {
      this.emptiedOn = standing;
      this.set({ clips, index: 0, fault: false });
      return;
    }
    this.emptiedOn = null;
    let index = standing === null ? 0 : clips.findIndex((clip) => clip.id === standing);
    let handedBack = false;
    if (index < 0) {
      const from = this.all.findIndex((clip) => clip.id === standing);
      const after = this.all.slice(from + 1).find((clip) => !this.drop(clip));
      const before = this.all
        .slice(0, Math.max(0, from))
        .reverse()
        .find((clip) => !this.drop(clip));
      handedBack = after === undefined;
      index = Math.max(0, clips.indexOf((after ?? before)!));
    }
    const moved = clips[index]?.id !== standing;
    const same =
      index === this.state.index &&
      clips.length === this.state.clips.length &&
      clips.every((clip, at) => clip === this.state.clips[at]);
    if (same) return;
    this.set({ clips, index, fault: moved ? false : this.state.fault });
    // The clip before took the screen as the list's last loaded one: the
    // clips after it are asked for, as on any arrival there.
    if (handedBack) this.prefetch();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(next: Partial<StreamState>): void {
    this.state = { ...this.state, ...next };
    // THE READER'S PAUSE NEVER CARRIES OVER to another clip (Reel.md:49).
    if (this.stilledOn !== null && onScreen(this.state)?.id !== this.stilledOn) this.stilledOn = null;
    for (const listener of this.listeners) listener();
  }

  /** What the door that opened the stream asked, until the screen takes it. */
  private opening: StreamOpening | null = null;

  /** What the door asked, until it is spent; null on every later showing (a return from a page). */
  get pendingOpening(): StreamOpening | null {
    return this.opening;
  }

  /** The screen acted on `opening`: a later showing of the stream is a return, never the door again. */
  spendOpening(opening: StreamOpening | null): void {
    if (opening !== null && this.opening === opening) this.opening = null;
  }

  /** The door's asks, set as the stream opens. */
  open(opening: StreamOpening): void {
    this.opening = opening;
  }

  /** The clip the reader stopped by a tap, held across the pages the stream opens (Reel.md:173). */
  private stilledOn: string | null = null;

  /** Whether the reader left `postId` stopped by a tap. */
  isStill(postId: string): boolean {
    return this.stilledOn === postId;
  }

  /** The reader's tap stopped `postId`, or its start played it on. */
  still(postId: string, still: boolean): void {
    if (still) this.stilledOn = postId;
    else if (this.stilledOn === postId) this.stilledOn = null;
  }

  /** The reader stands on `postId` again — the detail's clip tap returning (BD-R2). */
  stand(postId: string): void {
    const at = this.state.clips.findIndex((clip) => clip.id === postId);
    if (at >= 0 && at !== this.state.index) this.set({ index: at, fault: false });
  }

  /**
   * A swipe up (Reel.md:117, :133, :135). Moves to the next loaded clip; past
   * them, asks the origin for more and stays. Returns whether it moved.
   */
  next(): boolean {
    const { index, clips, hasMore } = this.state;
    if (index < clips.length - 1) {
      // A clip leaving the screen takes its plate lines with it (Reel.md:71).
      this.set({ index: index + 1, fault: false });
      this.prefetch();
      return true;
    }
    if (!hasMore) return false;
    this.wanted = true;
    if (this.failedLoad) {
      this.set({ fault: true });
      return false;
    }
    void this.load();
    return false;
  }

  /** A swipe down (Reel.md:37, :39): the clip before, or nothing — never a close. */
  previous(): boolean {
    const { index } = this.state;
    if (index === 0) return false;
    this.set({ index: index - 1, fault: false });
    return true;
  }

  /** `Retry` on `Couldn't load more` (Reel.md:49): asks again; the line goes once clips come. */
  retry(): void {
    this.failedLoad = false;
    this.wanted = true;
    void this.load();
  }

  /**
   * The clips after the last one are asked for as soon as the reader reaches
   * it, so a swipe there finds them waiting. Its failure says nothing until a
   * swipe wants what it was fetching.
   */
  prefetch(): void {
    const { index, clips, hasMore } = this.state;
    if (index >= clips.length - 1 && hasMore && !this.failedLoad) void this.load();
  }

  /**
   * The origin's pages until one brings a clip or the origin ends — a page
   * holding no clip loads the next (the fill rule).
   */
  private async load(): Promise<void> {
    if (this.more === null || this.state.loading) return;
    this.set({ loading: true });
    let found = false;
    let hasMore = this.state.hasMore;
    while (!found && hasMore) {
      const page = await this.more();
      if (page.kind !== "success") {
        this.failedLoad = true;
        this.set({ loading: false, fault: this.wanted });
        return;
      }
      hasMore = page.value.hasMore;
      const known = new Set(this.all.map((clip) => clip.id));
      const arrived = page.value.rows.filter((row) => isStreamClip(row) && !known.has(row.id));
      this.all = [...this.all, ...arrived];
      // A page whose clips are all a hidden person's brings none to the screen.
      found = arrived.some((clip) => !this.drop(clip));
      this.set({ hasMore });
      this.reflow();
    }
    this.failedLoad = false;
    this.wanted = false;
    this.set({ loading: false, fault: false });
  }
}

/**
 * The held streams, the one the reader is in last. A stream opened out of
 * another — a cited clip, a profile reached from it — leaves that one standing
 * beneath, so its own way back finds it as it was left ("the reader returns to
 * where they came from, in the state they left it", ProfileUnreachable.md:13).
 */
let held: readonly StreamSession[] = [];

/** The origin beneath `from`, whichever chained token it is; null at the chain's end. */
function beneath(from: string): string | null {
  const opinions = parseOpinionsOrigin(from);
  if (opinions !== null) return opinions.from;
  const invites = parseInvitesOrigin(from);
  if (invites !== null) return invites.from;
  return carriedOrigin(from) ?? null;
}

/** The held stream the token `from` names: carrying its clip, opened from its list. */
function heldBy(from: string): StreamSession | undefined {
  const clip = streamClipOf(from);
  if (clip === null) return undefined;
  const via = streamViaOf(from);
  return held.findLast((session) => session.holds(clip) && streamOriginToken(session.snapshot.origin) === via);
}

/** Stand `session` over the held streams its origin leads back to; the rest are let go. */
function enter(session: StreamSession): StreamSession {
  const under = new Set<StreamSession>();
  for (let from = streamOriginToken(session.snapshot.origin); from !== null; from = beneath(from)) {
    const named = heldBy(from);
    if (named !== undefined) under.add(named);
  }
  held = [...held.filter((one) => under.has(one)), session];
  return session;
}

/** Return into a held stream: whatever stood over it is let go. */
function returnTo(session: StreamSession): StreamSession {
  held = held.slice(0, held.indexOf(session) + 1);
  return session;
}

// The held lists are the opening reader's — their feed, their Saved, their
// History. When the tab's active account ends or changes they are let go, so
// another account arriving on one of its clips is a cold link, never a
// reader of that list.
onAccountChange(() => {
  held = [];
});

/**
 * A portrait or square clip's tap opens the stream on it (Reel.md:3; graph.json
 * «post media», «a portrait or square clip — the stream opens»): the surface hands its list
 * as it stands — its rows, the tapped clip, and its own way to the next page.
 */
export function openStream({
  origin,
  rows,
  startId,
  more = null,
  hasMore = false,
}: {
  origin: StreamOrigin;
  rows: readonly PostView[];
  startId: string;
  more?: LoadOrigin | null;
  hasMore?: boolean;
}): StreamSession {
  const session = enter(new StreamSession(origin, rows, startId, more, hasMore));
  session.prefetch();
  return session;
}

/**
 * The held stream that carries `postId`, or a cold one of that clip alone,
 * whose way back is the feed (readme §13: "a cold link's back lands on
 * Feed's root").
 */
export function streamFor(postId: string, cold: PostView | null): StreamSession | null {
  const found = held.findLast((session) => session.holds(postId));
  if (found !== undefined) {
    found.stand(postId);
    // A RETURN TAKES THE CLIP AS THE LATEST READ HOLDS IT: after an edit begun
    // from the stream's menu, the edit settling on the score (Reel.md, point
    // 29). Nothing else moves.
    if (cold !== null && cold.id === postId) found.replace(cold);
    return returnTo(found);
  }
  if (cold === null || !isStreamClip(cold)) return null;
  return enter(new StreamSession({ kind: "door", from: null }, [cold], cold.id, null, false));
}

/**
 * A DOOR OPENS THE STREAM ON A CLIP (Reel.md:5, :7; jakob 2026-12-16, point
 * 5d): a door that stood in no list opens a stream holding that one clip —
 * a swipe keeps it, as a list's last and first clip keep theirs (:9) — whose
 * way back names where the door stood. A door back INTO the stream on that
 * very clip (`from` is the stream's own token for it, as a page the stream
 * opened hands it) returns into the held stream it names instead, the way any
 * page the stream opened returns. Null where `cold` is no stream clip.
 */
export function streamForDoor(
  postId: string,
  cold: PostView | null,
  from: string | null,
  opening: StreamOpening,
): StreamSession | null {
  const found =
    from !== null && streamClipOf(from) === postId
      ? (heldBy(from) ?? held.findLast((session) => session.holds(postId)))
      : undefined;
  if (found !== undefined) {
    found.stand(postId);
    found.open(opening);
    return returnTo(found);
  }
  if (cold === null || !isStreamClip(cold)) return null;
  const session = enter(new StreamSession({ kind: "door", from }, [cold], cold.id, null, false));
  session.open(opening);
  return session;
}

/** The stream the reader is in, whatever it holds — for a test. */
export function heldStream(): StreamSession | null {
  return held.at(-1) ?? null;
}

/** Drop every held stream — a cold start, for a test. */
export function forgetStream(): void {
  held = [];
}
