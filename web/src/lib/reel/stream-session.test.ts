// @vitest-environment node
// THE STREAM'S STATE, compiled from Reel.md's sequence lines (:3, :31-47) and
// the reel packet's narrowing obligations (BD-4: "the same snapshot, narrowed
// post-rank … No relay call is its own"; ranked-feed-api §4.12, CD-2).

import { afterEach, describe, expect, it } from "vitest";

import type { PostView } from "@/lib/api/content-api";
import type { FeedItemView } from "@/lib/api/feed-api";
import { failed, success, type Outcome } from "@/lib/api/outcome";
import type { HeldAnswer } from "@/lib/feed/derive";
import { RankedFeed, type FeedIo } from "@/lib/feed/ranked-feed";

import { feedOrigin } from "./origins";
import {
  atTheEnd,
  emptied,
  forgetStream,
  heldStream,
  onScreen,
  openStream,
  saysLastClip,
  streamBack,
  streamFor,
  streamForDoor,
  streamOriginToken,
  type LoadOrigin,
  type OriginPage,
  type StreamOrigin,
} from "./stream-session";

afterEach(() => forgetStream());

/** A post whose one attachment has the shape `ratio` ("9:16"), or a picture post for "photo". */
function post(id: string, ratio: string | null | "photo" = "9:16", extra: Record<string, unknown> = {}): PostView {
  const attachment =
    ratio === "photo"
      ? { id: `${id}-m`, mimeType: "image/webp", status: "NORMAL", options: { aspectRatio: "4:5" } }
      : { id: `${id}-m`, mimeType: "video/mp4", status: "NORMAL", options: { aspectRatio: ratio } };
  return { __typename: "Post", id, attachments: [attachment], attachmentsStatus: "NORMAL", ...extra } as unknown as PostView;
}

const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

/** An origin whose pages are scripted; "fault" fails that ask. */
function pages(script: (OriginPage | "fault")[]): { load: LoadOrigin; asked: () => number } {

  let asked = 0;
  return {
    load: async () => {
      asked += 1;
      const step = script[Math.min(asked - 1, script.length - 1)];
      if (step === "fault") return failed(new Error("down")) as Outcome<never>;

      return success(step);
    },
    asked: () => asked,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("what the stream carries (Reel.md:3)", () => {
  it("the_stream_is_the_derived_list_narrowed_to_portrait_and_square_clips_in_order", () => {
    const rows = [post("a"), post("wide", "16:9"), post("b", "3:4"), post("sq", "1:1"), post("ph", "photo"), post("c")];
    const stream = openStream({ origin: { kind: "feed" }, rows, startId: "b" });
    expect(ids(stream.snapshot.clips)).toEqual(["a", "b", "sq", "c"]);
    expect(onScreen(stream.snapshot)?.id).toBe("b");
  });

  it("opens on the tapped clip and keeps the clips before it reachable", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a"), post("b")], startId: "b" });
    expect(stream.previous()).toBe(true);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
  });
});

describe("the swipe grammar (Reel.md:33-45)", () => {
  const three = () => openStream({ origin: { kind: "feed" }, rows: [post("a"), post("b"), post("c")], startId: "a" });

  it("swipe up brings the next clip in the same list", () => {
    const stream = three();
    expect(stream.next()).toBe(true);
    expect(onScreen(stream.snapshot)?.id).toBe("b");
  });

  it("swipe_down_brings_the_clip_before_and_never_closes", () => {
    const stream = three();
    stream.next();
    expect(stream.previous()).toBe(true);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
    expect(heldStream()).toBe(stream);
  });

  it("swipe_down_on_the_first_clip_stays_and_never_wraps", () => {
    const stream = three();
    expect(stream.previous()).toBe(false);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
  });

  it("swipe_up_on_the_last_clip_stays_and_never_wraps", () => {
    const stream = three();
    stream.next();
    stream.next();
    expect(stream.next()).toBe(false);
    expect(onScreen(stream.snapshot)?.id).toBe("c");
  });

  it("the_last_clip_carries_thats_the_last_clip_here_at_the_captions_head — only where the list ends", () => {
    const stream = three();
    expect(atTheEnd(stream.snapshot)).toBe(false);
    stream.next();
    stream.next();
    expect(atTheEnd(stream.snapshot)).toBe(true);
  });

  it("the_stream_never_moves_on_by_itself — a page that lands adds clips and moves nobody", async () => {
    const origin = pages([{ rows: [post("d")], hasMore: false }]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    await flush();
    expect(ids(stream.snapshot.clips)).toEqual(["a", "d"]);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
  });
});

describe("past the clips loaded (Reel.md:47-49; the fill rule)", () => {
  it("a_window_with_no_stream_clip_loads_the_next", async () => {
    const origin = pages([
      { rows: [post("w1", "16:9"), post("p1", "photo")], hasMore: true },
      { rows: [post("w2", "16:9")], hasMore: true },
      { rows: [post("d")], hasMore: true },
    ]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    await flush();
    expect(origin.asked()).toBe(3);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "d"]);
    expect(stream.snapshot.hasMore).toBe(true);
  });

  // Reel.md:37: a clip whose shape the post does not state is a stream clip.
  it("a_window_whose_only_clip_states_no_shape_stops_the_fill", async () => {
    const origin = pages([
      { rows: [post("un", null)], hasMore: true },
      { rows: [post("d")], hasMore: true },
    ]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    await flush();
    expect(origin.asked()).toBe(1);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "un"]);
    expect(stream.snapshot.hasMore).toBe(true);
  });

  it("a_failed_load_keeps_the_clip_playing_and_reads_couldnt_load_more — once the reader swiped for it", async () => {
    const origin = pages(["fault"]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    await flush();
    // The prefetch failed, but nobody asked yet: no line.
    expect(stream.snapshot.fault).toBe(false);
    expect(stream.next()).toBe(false);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
    expect(stream.snapshot.fault).toBe(true);
    expect(atTheEnd(stream.snapshot)).toBe(false);
  });

  it("a swipe while the load is in flight raises the fault when it fails", async () => {
    const origin = pages(["fault"]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    stream.next();
    await flush();
    expect(stream.snapshot.fault).toBe(true);
  });

  it("retry_on_couldnt_load_more_asks_again_and_the_line_goes", async () => {
    const origin = pages(["fault", { rows: [post("d")], hasMore: false }]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a")], startId: "a", more: origin.load, hasMore: true });
    await flush();
    stream.next();
    expect(stream.snapshot.fault).toBe(true);
    stream.retry();
    await flush();
    expect(stream.snapshot.fault).toBe(false);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "d"]);
    // The swipe onward opens, and is the reader's.
    expect(onScreen(stream.snapshot)?.id).toBe("a");
    expect(stream.next()).toBe(true);
    expect(atTheEnd(stream.snapshot)).toBe(true);
  });

  it("a clip leaving the screen takes the stream's line with it (Reel.md:71)", async () => {
    const origin = pages(["fault"]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a"), post("b")], startId: "b", more: origin.load, hasMore: true });
    await flush();
    stream.next();
    expect(stream.snapshot.fault).toBe(true);
    stream.previous();
    expect(stream.snapshot.fault).toBe(false);
  });
});

describe("the feed's windows (BD-4, CD-2)", () => {
  function answerOf(targets: string[]): HeldAnswer {
    return {
      asOfEpoch: 1,
      entries: targets.map((targetId, index) => ({ targetId, kind: "POST", score: 1, mark: null, newestIndex: index })),
      settling: [],
    } as HeldAnswer;
  }

  async function heldFeed(targets: string[], hydrated: string[][], ranks: { n: number }) {
    const feed = new RankedFeed(null);
    const io: FeedIo = {
      resolveViewer: async () => success("viewer"),
      rank: async () => {
        ranks.n += 1;
        return success(answerOf(targets));
      },
      hydrate: async (asked) => {
        hydrated.push([...asked]);
        return success(asked.map((id) => post(id, id.startsWith("w") ? "16:9" : "9:16") as unknown as FeedItemView));
      },
      seen: async () => ({ has: () => false }) as never,
    };
    await feed.refresh(io);
    return { feed, io };
  }

  it("the_stream_never_calls_feed_ranking and the_stream_never_asks_for_more_than_100_ids", async () => {
    // 150 landscape rows, then a portrait one: the walk crosses many windows.
    const targets = [...Array.from({ length: 150 }, (_, i) => `w${i}`), "p1"];
    const hydrated: string[][] = [];
    const ranks = { n: 0 };
    const { feed, io } = await heldFeed(targets, hydrated, ranks);
    expect(ranks.n).toBe(1);
    const stream = openStream({
      origin: { kind: "feed" },
      rows: [],
      startId: "none",
      more: feedOrigin(feed, 0, { hydrate: io.hydrate }),
      hasMore: true,
    });
    await flush();
    await flush();
    expect(ranks.n).toBe(1);
    expect(hydrated.every((window) => window.length <= 100)).toBe(true);
    expect(ids(stream.snapshot.clips)).toEqual(["p1"]);
  });

  it("hidden_authors_never_enter_the_stream", async () => {
    const hydrated: string[][] = [];
    const { feed, io } = await heldFeed(["p1", "p2"], hydrated, { n: 0 });
    const stream = openStream({
      origin: { kind: "feed" },
      rows: [],
      startId: "none",
      more: feedOrigin(feed, 0, { hydrate: io.hydrate, hides: (item) => item.id === "p1" }),
      hasMore: true,
    });
    await flush();
    expect(ids(stream.snapshot.clips)).toEqual(["p2"]);
  });
});

describe("the hold across the detail, and the cold link (BD-R2; readme §13, the layer law)", () => {
  it("the_stream_holds_its_place_while_the_detail_is_up — a return stands on the clip", () => {
    const stream = openStream({ origin: { kind: "history" }, rows: [post("a"), post("b"), post("c")], startId: "a" });
    stream.next();
    expect(streamFor("b", null)).toBe(stream);
    expect(onScreen(stream.snapshot)?.id).toBe("b");
    expect(streamFor("c", null)).toBe(stream);
    expect(onScreen(stream.snapshot)?.id).toBe("c");
  });

  it("a_cold_reel_link_back_lands_on_feed — a stream of its one clip", () => {
    const cold = streamFor("x", post("x"));
    expect(cold).not.toBeNull();
    expect(ids(cold!.snapshot.clips)).toEqual(["x"]);
    expect(streamBack(cold!.snapshot.origin)).toEqual({ href: "/feed", label: "Back to feed" });
    expect(atTheEnd(cold!.snapshot)).toBe(true);
  });

  it("a cold link to a clip that is not a stream clip opens no stream", () => {
    expect(streamFor("w", post("w", "16:9"))).toBeNull();
  });
});

// "the reader returns to where they came from, in the state they left it"
// (ProfileUnreachable.md:13): a stream opened out of another leaves the one
// beneath it standing for its own way back.
describe("a stream opened out of a stream", () => {
  const asks = { comment: null, reply: false, landing: null, from: null };
  const saved = () =>
    openStream({ origin: { kind: "saved" }, rows: [post("a"), post("b"), post("c")], startId: "b" });

  it("a cited tall clip leaves the stream it was opened from as it was", () => {
    const list = saved();
    const cited = streamForDoor("x", post("x"), "stream:b/saved", asks)!;
    expect(heldStream()).toBe(cited);
    expect(ids(cited.snapshot.clips)).toEqual(["x"]);
    expect(streamFor("b", post("b"))).toBe(list);
    expect(heldStream()).toBe(list);
    expect(ids(list.snapshot.clips)).toEqual(["a", "b", "c"]);
    expect(onScreen(list.snapshot)?.id).toBe("b");
  });

  it.each([
    ["a post's page", "post:q:stream:b/saved"],
    ["a comments sheet", "comments:q:c1:stream:b/saved"],
    ["someone's profile", "u:ada/stream:b/saved"],
    ["someone's opinions page", "opinions:ada/stream:b/saved"],
    ["a tag's page", "tag:lake/stream:b/saved"],
    ["Invites", "invites/stream:b/saved"],
  ])("finds it through %s", (_name, from) => {
    const list = saved();
    streamForDoor("x", post("x"), from, asks);
    expect(streamFor("b", null)).toBe(list);
  });

  it("a list's stream opened further on leaves it standing too", () => {
    const list = saved();
    openStream({
      origin: { kind: "profile", handle: "ada", own: false, from: "stream:b/saved" },
      rows: [post("x"), post("y")],
      startId: "x",
    });
    expect(streamFor("b", null)).toBe(list);
  });

  it("returns through two, one at a time", () => {
    const list = saved();
    const first = streamForDoor("x", post("x"), "stream:b/saved", asks)!;
    streamForDoor("y", post("y"), "stream:x/stream:b/saved", asks);
    expect(streamFor("x", null)).toBe(first);
    expect(streamFor("b", null)).toBe(list);
  });

  it("a thread's way back takes the stream its token names, not the clip's own on top", () => {
    const list = saved();
    const own = streamForDoor("b", post("b"), "comments:b:c1:stream:b/saved", asks)!;
    expect(own).not.toBe(list);
    expect(streamForDoor("b", post("b"), "stream:b/saved", { ...asks, comment: "c1" })).toBe(list);
    expect(heldStream()).toBe(list);
    expect(list.pendingOpening?.comment).toBe("c1");
  });

  it("lets go a stream the new one does not lead back to", () => {
    const list = saved();
    openStream({ origin: { kind: "history" }, rows: [post("x")], startId: "x" });
    expect(streamFor("b", post("b"))).not.toBe(list);
  });
});

// Reel.md:147, :149 (design round 89 reel fill, d0a3c5c6c; jakob 2026-12-22).
describe("the stream says the last clip", () => {
  const door = (landing: "published" | "edited" | null, comment: string | null = null) => ({
    comment,
    reply: false,
    landing,
    from: null,
  });
  const LISTS: StreamOrigin[] = [
    { kind: "feed" },
    { kind: "saved" },
    { kind: "history" },
    { kind: "search" },
    { kind: "profile", handle: "ada", own: false },
    { kind: "tag", name: "lake" },
  ];

  it.each(LISTS)("says it at the end of a real list, never before ($kind)", (origin) => {
    const stream = openStream({ origin, rows: [post("a"), post("b")], startId: "a" });
    expect(saysLastClip(stream.snapshot)).toBe(false);
    stream.next();
    expect(saysLastClip(stream.snapshot)).toBe(true);
  });

  it.each(LISTS)("says it on a list that happens to hold one clip ($kind)", (origin) => {
    expect(saysLastClip(openStream({ origin, rows: [post("a")], startId: "a" }).snapshot)).toBe(true);
  });

  it.each([
    ["the landing after creating", null, door("published")],
    ["the landing after an edit", null, door("edited")],
    ["the landing after an edit begun on Saved", "saved", door("edited")],
    ["a notification", "notifications", door(null)],
    ["a comment's door", "history", door(null, "c1")],
    ["the post's shared link", null, door(null)],
  ])("says nothing on a post's own view: %s", (_name, from, opening) => {
    const stream = streamForDoor("a", post("a"), from, opening)!;
    expect(atTheEnd(stream.snapshot)).toBe(true);
    expect(saysLastClip(stream.snapshot)).toBe(false);
  });

  it("says nothing on a cold stream address, which has no list behind it", () => {
    expect(saysLastClip(streamFor("a", post("a"))!.snapshot)).toBe(false);
  });

  it("keeps each stream's answer on a return into it", () => {
    const own = streamForDoor("a", post("a"), null, door("published"))!;
    own.spendOpening(own.pendingOpening);
    expect(streamFor("a", post("a"))).toBe(own);
    expect(saysLastClip(own.snapshot)).toBe(false);

    const list = openStream({ origin: { kind: "saved" }, rows: [post("a")], startId: "a" });
    expect(streamForDoor("a", post("a"), "stream:a/saved", door(null, "c1"))).toBe(list);
    expect(saysLastClip(list.snapshot)).toBe(true);
  });
});

describe("the way back's noun (Reel.md:83)", () => {
  it("back_from_a_history_stream_reads_back_to_history, and the profiles read theirs", () => {
    expect(streamBack({ kind: "feed" })).toEqual({ href: "/feed", label: "Back to feed" });
    expect(streamBack({ kind: "history" })).toEqual({ href: "/history", label: "Back to History" });
    expect(streamBack({ kind: "profile", handle: "ada", own: false })).toEqual({ href: "/u/ada", label: "Back to the profile" });
    expect(streamBack({ kind: "profile", handle: "me", own: true })).toEqual({ href: "/profile", label: "Back to your profile" });
  });

  // "Back to your profile from the reader's own" (Reel.md:89) — your own
  // reached by its handle too, a feed chip's or a search result's, whose way
  // back returns to it in the stack it was opened in.
  it("back_from_your_own_profile_reached_by_handle_reads_back_to_your_profile", () => {
    expect(streamBack({ kind: "profile", handle: "me", own: true, byHandle: true, from: "search" })).toEqual({
      href: "/u/me?from=search",
      label: "Back to your profile",
    });
    expect(streamBack({ kind: "profile", handle: "me", own: true, byHandle: true })).toEqual({
      href: "/u/me",
      label: "Back to your profile",
    });
    expect(streamBack({ kind: "profile", handle: "ada", own: false, from: "saved" })).toEqual({
      href: "/u/ada?from=saved",
      label: "Back to the profile",
    });
  });
});

// The token the stream's doors chain (`streamFrom`), and the shell reads the
// lit root off: the list the stream narrowed, as its own drill-ins name it.
describe("the origin the stream's doors carry", () => {
  it.each([
    [{ kind: "feed" } as const, null],
    [{ kind: "saved" } as const, "saved"],
    [{ kind: "history" } as const, "history"],
    [{ kind: "profile", handle: "me", own: true } as const, "profile"],
    [{ kind: "profile", handle: "me", own: true, byHandle: true, from: "search" } as const, "u:me/search"],
    [{ kind: "profile", handle: "ada", own: false } as const, "u:ada"],
    [{ kind: "profile", handle: "ada", own: false, from: "opinions:tobias/saved" } as const, "u:ada/opinions:tobias/saved"],
  ])("%o → %s", (origin, token) => {
    expect(streamOriginToken(origin)).toBe(token);
  });
});

// AFTER A HIDE ON THE STREAM (ReelMenu.md: "that person's clips leave the
// stream at once, the one on screen too AND the next clip takes the screen";
// jakob 2026-11-30, question 29.4, as round 73 places it).
describe("a hide on the stream (ReelMenu.md; jakob 2026-11-30, 29.4)", () => {
  const by = (id: string, author: string) => post(id, "9:16", { author: { id: author } });
  const mixed = () => [by("a", "mira"), by("b", "sol"), by("c", "mira"), by("d", "sol"), by("e", "mira")];
  const hiddenOf = (...people: string[]) => {
    const set = new Set(people);
    return (author: string) => set.has(author);
  };

  it("the_hidden_persons_clips_leave_and_the_next_clip_takes_the_screen", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: mixed(), startId: "c" });
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    expect(ids(stream.snapshot.clips)).toEqual(["b", "d"]);
    expect(onScreen(stream.snapshot)?.id).toBe("d");
  });

  it("undo_puts_the_clips_back_in_their_places_and_the_screen_stays_on_its_clip", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: mixed(), startId: "c" });
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    stream.syncHidden(hiddenOf(), true);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "b", "c", "d", "e"]);
    expect(onScreen(stream.snapshot)?.id).toBe("d");
  });

  it("a_hidden_last_clip_hands_the_screen_to_the_one_before_with_the_end_line", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: mixed(), startId: "e" });
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    expect(onScreen(stream.snapshot)?.id).toBe("d");
    expect(atTheEnd(stream.snapshot)).toBe(true);
  });

  it("a_stream_of_only_their_clips_stays_emptied_and_undo_stands_it_as_it_was", () => {
    const rows = [by("a", "mira"), by("c", "mira"), by("e", "mira")];
    const stream = openStream({ origin: { kind: "profile", handle: "mira", own: false }, rows, startId: "c" });
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    expect(emptied(stream.snapshot)).toBe(true);
    expect(onScreen(stream.snapshot)).toBeUndefined();
    expect(heldStream()).toBe(stream);
    stream.syncHidden(hiddenOf(), true);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "c", "e"]);
    expect(onScreen(stream.snapshot)?.id).toBe("c");
  });

  it("a_person_hidden_before_the_stream_opened_keeps_their_clips — the list it was opened from carries them", () => {
    const rows = [by("a", "mira"), by("c", "mira")];
    const stream = openStream({ origin: { kind: "profile", handle: "mira", own: false }, rows, startId: "c" });
    stream.syncHidden(hiddenOf("mira"), true);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "c"]);
    // Unhidden from the menu's Unhide row, then hidden again: now they leave.
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    expect(emptied(stream.snapshot)).toBe(true);
  });

  it("nothing_leaves_before_the_hidden_set_is_known", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: mixed(), startId: "a" });
    stream.syncHidden(hiddenOf("mira"), false);
    expect(ids(stream.snapshot.clips)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("a_page_arriving_after_a_hide_brings_none_of_their_clips", async () => {
    const more = pages([{ rows: [by("f", "mira"), by("g", "sol")], hasMore: false }]);
    const stream = openStream({ origin: { kind: "feed" }, rows: [by("a", "sol")], startId: "a", more: more.load, hasMore: true });
    stream.syncHidden(hiddenOf(), true);
    stream.syncHidden(hiddenOf("mira"), true);
    await flush();
    expect(ids(stream.snapshot.clips)).toEqual(["a", "g"]);
    expect(onScreen(stream.snapshot)?.id).toBe("a");
  });
});

// A REMOVAL'S MARK (ReelMenu.md: "the stream stays on it"; round 73, 29.5).
describe("a removal on the stream", () => {
  it("replace_stands_the_marked_clip_in_place_and_nothing_moves", () => {
    const stream = openStream({ origin: { kind: "feed" }, rows: [post("a"), post("b")], startId: "b" });
    stream.replace(post("b", "9:16", { removal: { at: "now", by: "AUTHOR" } }));
    expect(onScreen(stream.snapshot)?.id).toBe("b");
    expect(onScreen(stream.snapshot)?.removal).toEqual({ at: "now", by: "AUTHOR" });
    expect(ids(stream.snapshot.clips)).toEqual(["a", "b"]);
  });
});
