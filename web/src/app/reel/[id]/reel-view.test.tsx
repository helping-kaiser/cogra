// THE STREAM, compiled from its two sidecars line by line (behavior/Reel.md,
// behavior/ReelSensitive.md) and the reel packet's §Test obligations. Each
// test names the line it holds. The lines another suite holds:
//
// - Reel.md:3, :33-49 (what the stream carries, the swipe grammar's state, the
//   fill rule, the fault and its Retry, the hold across the detail, the cold
//   link): `lib/reel/stream-session.test.ts`; the tap's routing:
//   `lib/reel/stream-routing.test.tsx`.
// - The stance control handing its hold's line to the stream (`onLine`):
//   `lib/ui/stance-control.test.tsx`, "the stance control over media"; the
//   error snackbar it raises is held here, "the error snackbar".
// - The stage engine's own rules the stream inherits (one stage, a sheet
//   suspending, the pad pausing, a hidden page, ruling 96): `stage.ts`'s
//   suites; here, each is pinned once on the stream itself.

import { forgetThread, holdThread, NO_DOOR, recallThread } from "@/app/comments/thread-memory";
import { InMemoryCache } from "@apollo/client";
import { streamFor } from "@/lib/reel/stream-session";
import { forgetHeldReply, holdReplyForRestore } from "@/lib/compose/reply-hold";
import { emptyReply } from "@/lib/compose/reply-wizard";
import { markedDepth } from "@/lib/compose/stage-history";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { HeldAnswer } from "@/lib/feed/derive";
import { forgetStream, heldStream, openStream, type StreamOrigin } from "@/lib/reel/stream-session";
import { useRemovals } from "@/lib/removal/provider";
import { STILL_SETTLING } from "@/lib/ui2/media/reel-rail";
import { SHOW } from "@/lib/ui2/media/reel-caption";
import { adoptTrace, forgetStandings, holdRanking } from "@/lib/score/standing";
import { createTokenStore } from "@/lib/session/token-store";
import { setAccountFilterLevel, UNVEIL_LEVEL } from "@/lib/settings/sensitive-content";
import { isForcedDark } from "@/lib/settings/status-bar";
import { writeStanceTaught } from "@/lib/stance/stance-coach";
import { createStubStanceData } from "@/lib/stance/stub-stance-data";
import { TAP_DEFAULT } from "@/lib/stance/model";
import { LONG_PRESS_MS } from "@/lib/ui/stance-control";
import { backFor } from "@/lib/ui/back-origin";
import { resetSeenQueueForTests, seenQueue } from "@/lib/history/seen-queue";
import { streamDoorHref, type PostDoor } from "@/lib/reel/stream-door";
import { citedByLabel, opinionsLabel } from "@/lib/ui2/post-menu";
import { keepPick } from "@/lib/stance/kept-picks";
import { citingRecord, citingRecords, nodeOpinions, opinionRecord } from "@/test/inbound";
import { openTrace, originOf, originParam, traceBack } from "@/lib/score/trace-session";
import { STAGE_FIT } from "@/lib/ui2/media/aspect";
import * as clipMemory from "@/lib/ui2/media/clip-memory";
import { forgetReveals } from "@/lib/ui2/media/reveal";
import { VeilGate } from "@/lib/ui2/media/veil-gate";
import { resetMuteForTests } from "@/lib/ui2/media/mute";
import { StageHost } from "@/lib/ui2/media/stage-host";
import { VideoPlayer } from "@/lib/ui2/media/video-player";
import { resetVideoStageForTests } from "@/lib/ui2/media/video-stage";
import { declared } from "@/test/css";
import { tripByTheAsk } from "@/test/ask-trip";
import { byNode } from "@/test/data-node";
import { fakeClampLayout } from "@/test/fake-clamp-layout";
import { intersectEach, setsPageVisibility, suppressesAutoplay, turnsTheScreen, whenObserved } from "@/test/media-env";
import { hiddenHandlers, hiddenLog, type HiddenLog } from "@/test/hidden";
import { historyUnknown } from "@/test/history-beneath";
import { fakeIdentityStore } from "@/test/identity";
import type { IdentityStore } from "@/lib/identity/store";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { reelPost } from "@/test/reel";
import { bookmarkHandlers, bookmarkLog, type BookmarkLog } from "@/test/saved";

import { CarriedSnackbar, resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { COULDNT_LOAD_MORE } from "@/lib/ui/error-messages";
import { LAST_CLIP_HERE, NOTHING_HERE_YET, ReelView, SIGNED_STILL_SETTLING } from "./reel-view";

const push = vi.fn();
const replace = vi.fn();
// The address the router renders the page for. The browser stands at it already on
// a Back or a Forward, and on a door only once the page has rendered.
let route = "/reel/p1";
beforeEach(() => {
  route = "/reel/p1";
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push, replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => route.split("?")[0],
  useSearchParams: () => new URLSearchParams(route.split("?")[1]),
}));

const server = startMswServer(
  gqlLink.query("PostComments", () =>
    HttpResponse.json({
      data: {
        post: {
          __typename: "Post",
          id: "p1",
          comments: {
            __typename: "CommentConnection",
            totalCount: 0,
            edges: [],
            pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null },
          },
        },
      },
    }),
  ),
  gqlLink.mutation("MarkSeen", () =>
    HttpResponse.json({ data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } } }),
  ),
);

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
});

afterEach(() => {
  forgetStream();
  forgetStandings();
  forgetReveals();
  clipMemory.forgetList(["p1-m", "p2-m", "p3-m", "s1-m"]);
  resetMuteForTests();
  resetVideoStageForTests();
  setAccountFilterLevel(null);
  localStorage.clear();
  sessionStorage.clear();
});

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "u1" });
  return store;
}

/**
 * An author's own mark as the read serves it: every status reads the OR of
 * the author's mark and a verdict, so `moderationStatus` reads SENSITIVE too,
 * and only `sensitiveSelfMark` says whose it is (api-spec.md, "Content
 * authoring").
 */
const SENSITIVE = { attachmentsStatus: "SENSITIVE", moderationStatus: "SENSITIVE", sensitiveSelfMark: true };
/** A moderator's verdict alone: the same statuses, the author's mark unset. */
const VERDICT = { attachmentsStatus: "SENSITIVE", moderationStatus: "SENSITIVE", sensitiveSelfMark: false };

/** Open a stream over `rows` on `startId`, then mount the screen there. */
function mountStream({
  rows = [reelPost("p1"), reelPost("p2"), reelPost("p3")],
  startId = "p1",
  origin = { kind: "feed" } as StreamOrigin,
  signedIn = false,
  stance = createStubStanceData(),
  identity,
  gated = false,
}: {
  rows?: ReturnType<typeof reelPost>[];
  startId?: string;
  origin?: StreamOrigin;
  signedIn?: boolean;
  stance?: ReturnType<typeof createStubStanceData>;
  /** The key custody the thread's seal reads; the page's own by default. */
  identity?: IdentityStore;
  /** Under the shell's veil gate, as the app mounts it. */
  gated?: boolean;
} = {}) {
  openStream({ origin, rows, startId });
  const view = <ReelView postId={startId} store={identity} />;
  return renderWithProviders(gated ? <VeilGate>{view}</VeilGate> : view, {
    store: signedIn ? signedInStore() : createTokenStore(),
    stanceData: stance,
  });
}

const clip = () => screen.getByTestId("reel-clip") as HTMLVideoElement;
const rail = () => screen.getByTestId(byNode("reel.rail"));
const caption = () => screen.getByTestId(byNode("reel.caption"));
const ground = () => screen.getByTestId("reel-ground");
const stage = () => ground().firstElementChild as HTMLElement;

/** The clip on screen, wholly in view. */
async function onScreen() {
  await whenObserved(clip());
  act(() => intersectEach([{ target: clip(), ratio: 1 }]));
}

/** The element's metadata lands, telling the clip's own size. */
function reports(video: HTMLVideoElement, width: number, height: number) {
  Object.defineProperty(video, "videoWidth", { configurable: true, value: width });
  Object.defineProperty(video, "videoHeight", { configurable: true, value: height });
  act(() => void fireEvent(video, new Event("loadedmetadata")));
}

/** A vertical drag across the stream: negative travel is a swipe up. */
function swipe(travel: number) {
  fireEvent.pointerDown(stage(), { clientX: 200, clientY: 400 });
  fireEvent.pointerUp(stage(), { clientX: 200, clientY: 400 + travel });
}

function answerOf(scores: Record<string, number>, settling: string[] = []): HeldAnswer {
  return {
    asOfEpoch: 1,
    entries: Object.entries(scores).map(([targetId, score], index) => ({
      targetId,
      kind: "POST",
      score,
      mark: null,
      newestIndex: index,
    })),
    settling: settling.map((targetId, index) => ({
      targetId,
      kind: "POST",
      mark: null,
      rankedPosition: index,
      newestPosition: index,
    })),
  } as HeldAnswer;
}

describe("the stream's chrome (Reel.md:5-21)", () => {
  it("the_stream_draws_no_header_and_no_help (Reel.md:5)", () => {
    mountStream();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("button", { name: /how|help|\?/i })).toBeNull();
  });

  it("the_streams_black_and_washes_end_below_the_status_bar (Reel.md:7-9)", () => {
    mountStream();
    // The black is the stream's own box, in the page's flow under whatever the
    // system draws above it — never fixed over the viewport.
    expect(ground().style.background).toBe("rgb(0, 0, 0)");
    expect(ground().className).not.toMatch(/fixed/);
    expect(ground()).toHaveAttribute("data-theme", "dark");
    const top = screen.getByTestId(byNode("reel.washTop"));
    expect(top.className.split(" ")).toContain("top-0");
    expect(top).toHaveStyle({ height: "140px" });
    expect(ground()).toContainElement(top);
  });

  // Reel.md:19 and ReelSensitive.md:7: the strip shows the stream's dark ground
  // while the stream stands. Every way out of the stream — back, the score
  // door, a hand-on to another page — is a route change, which unmounts the
  // view; the unmount is what gives the strip back (`status-bar.ts`).
  it("the_status_strip_shows_the_streams_ground_while_it_stands (Reel.md:19)", () => {
    const view = mountStream();
    expect(isForcedDark()).toBe(true);
    view.unmount();
    expect(isForcedDark()).toBe(false);
  });

  it("a_cold_stream_declares_the_strip_from_its_first_frame (Reel.md:19)", async () => {
    server.use(
      gqlLink.query("Feed", () =>
        HttpResponse.json({
          data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("p9") }] } },
        }),
      ),
    );
    const view = renderWithProviders(<ReelView postId="p9" />, { stanceData: createStubStanceData() });
    // Before the read lands: the black already stands, and so does the strip.
    expect(isForcedDark()).toBe(true);
    await screen.findByTestId(byNode("reel.backDisc"));
    expect(isForcedDark()).toBe(true);
    view.unmount();
    expect(isForcedDark()).toBe(false);
  });

  // G14 (jakob 2026-11-30, question 29.3: "the bottom bar should have the apps
  // theme color and not always black"): the bar is the ordinary bar in the
  // app's theme, and the stream's dark scope ends at its top edge.
  it("the_bottom_bar_wears_the_apps_theme_never_the_streams_dark", () => {
    mountStream();
    const bar = screen.getByTestId(byNode("reel.bottomBar"));
    expect(bar.closest('[data-theme="dark"]')).toBeNull();
    expect(ground()).not.toContainElement(bar);
  });

  it("the_streams_black_ends_at_the_bars_top_edge_and_the_clip_never_runs_under_it", () => {
    mountStream();
    const bar = screen.getByTestId(byNode("reel.bottomBar"));
    // One column: the dark scope takes what the bar leaves, and the bar
    // stands below it in the flow, its own hairline its top edge.
    const column = screen.getByTestId("reel");
    expect(column.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-col"]));
    expect(ground().className.split(" ")).toEqual(expect.arrayContaining(["flex-1", "overflow-hidden"]));
    expect(ground().parentElement).toBe(column);
    expect(ground().compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.closest(".absolute")).toBeNull();
    expect(bar.className).toMatch(/border-t/);
    expect(ground()).toContainElement(clip());
  });

  // The chrome keeps its pixels, placed from the bar's top edge now (round 73,
  // `REEL_RAIL_FOOT` 95, `REEL_CAPTION_FOOT` 65, `REEL_SEEK_FOOT` 3, and the
  // bottom wash cut at the edge, `REEL_WASH_BOTTOM`).
  it("the_chrome_stands_from_the_bars_top_edge", () => {
    mountStream();
    expect(rail().style.bottom).toBe("95px");
    expect(caption().style.bottom).toBe("65px");
    expect(screen.getByTestId(byNode("reel.seekLine")).style.bottom).toBe("3px");
    const wash = screen.getByTestId(byNode("reel.washBottom"));
    expect(wash).toHaveStyle({ height: "195px" });
    // 0.465, as the CSS parser keeps an alpha: to the nearest 1/255 (0.467).
    expect(wash.style.background).toBe("linear-gradient(to top, rgba(0, 0, 0, 0.467), rgba(0, 0, 0, 0))");
  });

  // THE FIT (behavior/Reel.md, design round 89 reel fill; jakob 2026-12-22),
  // each test bound to its sentence by the sentence's first words. The stages:
  // a tall phone's, a phone browser's under its bars, a phone on its side, a
  // desktop window, and a square one for the boundary. A clip stated as wider
  // than tall never enters the stream (`isStreamClip`), so none stands here:
  // 16:9 is held in numbers by `stream-clip.test.ts`.
  const TALL = { width: 390, height: 844 };
  const UNDER_BARS = { width: 390, height: 664 };
  const ON_ITS_SIDE = { width: 844, height: 390 };
  const DESKTOP = { width: 1280, height: 720 };
  const SQUARE = { width: 600, height: 600 };
  const WIDE_CONTAIN = "[@container_(min-aspect-ratio:1/1)]:object-contain";

  /**
   * The picture the clip's classes draw on a stage, for a clip of `ratio`
   * (width over height). jsdom lays nothing out, so this is CSS Images 3's
   * `cover` and `contain` on a box that is the stage, and the container query
   * as it reads the stage; `aspect.test.ts` holds that the classes compile.
   */
  function pictureOn(ratio: number, on: { width: number; height: number }) {
    const video = clip().className.split(" ");
    expect(video).toContain("size-full");
    const queried = screen.getByTestId(byNode("reel.stage")).classList.contains("[container-type:size]");
    const wideStage = queried && on.width >= on.height;
    const covers = video.includes("object-cover") && !(wideStage && video.includes(WIDE_CONTAIN));
    const height = (covers ? Math.max : Math.min)(on.width / ratio, on.height);
    return { width: Math.round(height * ratio), height: Math.round(height) };
  }

  // "ALWAYS a clip of 9:16 or taller for its width stands as tall as
  // reel.stage, its sides cut evenly …"
  it.each([
    ["9:16", 9 / 16, TALL, 475, 844],
    ["540:959", 540 / 959, TALL, 475, 844],
  ])("a_%s_clip_on_a_taller_stage_stands_as_tall_as_it_its_sides_cut", (ratio, shape, on, width, height) => {
    mountStream({ rows: [reelPost("p1", ratio)] });
    expect(pictureOn(shape, on)).toEqual({ width, height });
  });

  // "ALWAYS a clip of 9:16 or taller for its width stands as wide as
  // reel.stage, cut evenly above and below …"
  it.each([
    ["9:16", 9 / 16, UNDER_BARS, 390, 693],
    ["540:959", 540 / 959, UNDER_BARS, 390, 693],
    ["9:21", 9 / 21, UNDER_BARS, 390, 910],
    ["9:21", 9 / 21, TALL, 390, 910],
  ])("a_%s_clip_on_a_less_tall_upright_stage_stands_as_wide_as_it_cut_above_and_below (%#)", (ratio, shape, on, width, height) => {
    mountStream({ rows: [reelPost("p1", ratio)] });
    expect(pictureOn(shape, on)).toEqual({ width, height });
  });

  // "ALWAYS the clip stands whole, as wide as reel.stage with the stream's
  // black above and below it …"
  it.each([
    ["54:95", 54 / 95, TALL, 390, 686],
    ["2:3", 2 / 3, TALL, 390, 585],
    ["3:4", 3 / 4, TALL, 390, 520],
    ["4:5", 4 / 5, TALL, 390, 488],
    ["1:1", 1, TALL, 390, 390],
    ["4:5", 4 / 5, UNDER_BARS, 390, 488],
    ["1:1", 1, UNDER_BARS, 390, 390],
  ])("a_%s_clip_on_a_taller_stage_stands_whole_as_wide_as_it (%#)", (ratio, shape, on, width, height) => {
    mountStream({ rows: [reelPost("p1", ratio)] });
    expect(pictureOn(shape, on)).toEqual({ width, height });
  });

  // "ALWAYS a clip wider for its height than 9:16 stands as tall as
  // reel.stage with the stream's black beside it …"
  it.each([
    ["4:5", 4 / 5, ON_ITS_SIDE, 312, 390],
    ["1:1", 1, ON_ITS_SIDE, 390, 390],
    ["4:5", 4 / 5, DESKTOP, 576, 720],
    ["1:1", 1, DESKTOP, 720, 720],
  ])("a_wider_%s_clip_on_a_less_tall_stage_stands_as_tall_as_it (%#)", (ratio, shape, on, width, height) => {
    mountStream({ rows: [reelPost("p1", ratio)] });
    expect(pictureOn(shape, on)).toEqual({ width, height });
  });

  // "ALWAYS the clip stands as tall as reel.stage with the stream's black
  // beside it, GIVEN the clip is taller for its width than the stage and the
  // stage is at least as wide as it is tall"
  it.each([
    ["9:16", 9 / 16, ON_ITS_SIDE, 219, 390],
    ["9:21", 9 / 21, ON_ITS_SIDE, 167, 390],
    ["540:959", 540 / 959, DESKTOP, 405, 720],
    ["9:16", 9 / 16, SQUARE, 338, 600],
    ["9:21", 9 / 21, SQUARE, 257, 600],
  ])("a_%s_clip_on_a_stage_at_least_as_wide_as_tall_stands_whole_as_tall_as_it (%#)", (ratio, shape, on, width, height) => {
    mountStream({ rows: [reelPost("p1", ratio)] });
    expect(pictureOn(shape, on)).toEqual({ width, height });
  });

  // "ALWAYS a clip whose shape the post does not state streams like any
  // other, shown by the same fit at the shape the player reports …"
  it("a_clip_whose_shape_the_post_does_not_state_fits_by_the_shape_the_player_reports", () => {
    mountStream({ rows: [reelPost("p1")] });
    // The stream holds the clip, and its post is read again with no shape.
    act(() => heldStream()!.replace(reelPost("p1", null)));
    expect(clip().className).toContain("object-contain");
    reports(clip(), 1080, 1918);
    expect(clip().className).toBe(STAGE_FIT);
    expect(pictureOn(1080 / 1918, UNDER_BARS)).toEqual({ width: 390, height: 693 });
    reports(clip(), 1080, 1350);
    expect(pictureOn(1080 / 1350, UNDER_BARS)).toEqual({ width: 390, height: 488 });
  });

  it("the_shape_the_post_states_stands_over_the_players", () => {
    mountStream({ rows: [reelPost("p1", "4:5")] });
    reports(clip(), 1080, 1920);
    expect(clip().className).toContain("object-contain");
  });

  it("the_veiled_clip_stands_by_the_same_fit (ReelSensitive.md:13)", () => {
    mountStream({ rows: [reelPost("p1", "9:16", SENSITIVE)] });
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
    expect(clip().className).toBe(STAGE_FIT);
  });

  it("wears the sound control and a thin seek line, never a pause or the full transport (Reel.md:39)", async () => {
    mountStream();
    await onScreen();
    expect(screen.getByTestId(byNode("reel.soundDisc"))).toHaveAccessibleName("Turn sound on");
    expect(screen.getByRole("slider", { name: "Seek" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(pause|play)$/i })).toBeNull();
    expect(screen.queryByTestId("reel-clip-transport")).toBeNull();
  });

  // The chrome's offsets are declared against the shell's custom properties,
  // which no test document defines — so their COMPUTED value is `auto`, as in
  // a browser without the stylesheet. What the surface owes is the
  // declaration itself, so these read the element's own style.
  it("the seek line rides directly above the bottom bar (Reel.md:55)", () => {
    mountStream();
    // 3px above the stage's foot, which is the bar's top edge.
    expect(screen.getByTestId(byNode("reel.seekLine")).style.bottom).toBe("3px");
  });

  it("the_seek_target_rises_48dp_from_the_track_and_the_ink_stays_3px (Reel.md:15)", () => {
    mountStream();
    const slider = screen.getByRole("slider", { name: "Seek" });
    expect(slider).toHaveStyle({ height: "3px" });
    const target = screen.getByTestId("reel-clip-timeline-target");
    expect(target.style.height).toBe(declared("height", "var(--touch-target-min)"));
    expect(target.className).toMatch(/bottom-0/);
    expect(screen.queryByTestId("reel-clip-timeline-knob")).toBeNull();
  });

  it("the_seek_target_and_mores_target_never_overlap (Reel.md:15; Reel.jsx:28-31)", () => {
    // A caption its two lines cut, so `More` stands (`clamp-fold.ts`).
    const layout = fakeClampLayout(10);
    onTestFinished(() => layout.restore());
    mountStream();
    // The seek line's foot stands 3px above the bar's edge and its 48px
    // target rises to 51px; the caption stands at 65, so `More`'s own 48px
    // target — its 20px ink grown 14px either side — meets the seek line's at
    // 51 and never reaches under it.
    expect(caption().style.bottom).toBe("65px");
    const SEEK_TOP = 3 + 48;
    const MORE_INK = 20;
    const MORE_GROWTH = (48 - MORE_INK) / 2;
    expect(65 - MORE_GROWTH).toBeGreaterThanOrEqual(SEEK_TOP);
    expect(screen.getByTestId(byNode("reel.caption.more")).className).toMatch(/cg-hit/);
  });

  it("the bottom bar stays on the stream, Feed lit (Reel.md:17)", () => {
    mountStream();
    const bar = screen.getByTestId(byNode("reel.bottomBar"));
    expect(screen.getByTestId(byNode("reel.bottomBar.feedSlot"))).toHaveAttribute("aria-current", "page");
    expect(bar).toBeInTheDocument();
  });

  it("the rail reads, top to bottom, the author, the opinion, the comments, the share and the score (Reel.md:21)", () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn(() => Promise.resolve()) });
    mountStream();
    const items = [...rail().children];
    expect(items[0]).toHaveAccessibleName("Mira Voss");
    expect(items[1]).toContainElement(screen.getByTestId(byNode("reel.rail.stance.anchor")));
    expect(items[2]).toHaveAccessibleName("2 comments");
    expect(items[3]).toHaveAccessibleName("Share this post");
    expect(items[4]).toHaveAccessibleName(/^Feed score/);
    delete (navigator as unknown as Record<string, unknown>).share;
  });

  // `More` stands only where the two lines cut the caption (`clamp-fold.ts`);
  // jsdom lays nothing out, so the stand-in layout sets the line's width.
  it("the caption carries the handle, the title and the description, with More where its two lines cut it (ReelCaption)", () => {
    const layout = fakeClampLayout(10);
    try {
      mountStream();
      expect(screen.getByTestId(byNode("reel.caption.handle"))).toHaveTextContent("@mira");
      expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
      expect(screen.getByTestId(byNode("reel.caption.description"))).toHaveTextContent("The light over the lake, p1");
      const more = screen.getByTestId(byNode("reel.caption.more"));
      fireEvent.click(more);
      expect(more).toHaveAttribute("aria-expanded", "true");
      expect(more).toHaveTextContent("Less");
    } finally {
      layout.restore();
    }
  });

  describe("More unfolds the title too (Reel.md:59-71; jakob 2026-12-16, point 5b)", () => {
    const LONG = "A very long title about the light over the lake at dawn";
    const longTitled = () => [reelPost("p1", "9:16", { title: { __typename: "ModeratedText", value: LONG, status: "NORMAL" } })];
    const title = () => screen.getByTestId(byNode("reel.caption.title"));

    it("reel_md_57_folded_the_title_stands_on_one_line_cut_at_its_end", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: longTitled() });
      expect(title().className).toMatch(/whitespace-nowrap/);
      expect(title().className).toMatch(/text-ellipsis/);
      expect(title().className).toMatch(/overflow-hidden/);
    });

    it("reel_md_59_more_stands_where_the_title_is_cut_though_the_description_stands_whole", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: longTitled() });
      expect(screen.getByTestId(byNode("reel.caption.more"))).toHaveTextContent("More");
    });

    it("reel_md_61_63_more_unfolds_the_title_whole_and_wrapping_the_caption_capped_at_half_the_stage", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: longTitled() });
      fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
      expect(title().className).toMatch(/whitespace-normal/);
      expect(title()).toHaveTextContent(LONG);
      expect(caption().style.maxHeight).toBe("50%");
      // Lane F (jakob 2026-12-16, point 13): the title and the description
      // scroll together in one column; the description never on its own.
      const words = screen.getByTestId("reel-caption-words");
      expect(words.className).toMatch(/overflow-y-auto/);
      expect(words.className).toMatch(/overscroll-contain/);
      expect(words.style.touchAction).toBe("pan-y");
      expect(words).toContainElement(title());
      expect(words).toContainElement(screen.getByTestId(byNode("reel.caption.description")));
      expect(screen.getByTestId(byNode("reel.caption.description")).className).not.toMatch(/overflow-y-auto/);
      // Above it the handle, below it Less: both stay in view, outside the scroll.
      expect(words).not.toContainElement(screen.getByTestId(byNode("reel.caption.handle")));
      expect(words).not.toContainElement(screen.getByTestId(byNode("reel.caption.more")));
      // The handle, the title and Less never shrink away (:63).
      for (const kept of ["handle", "title", "more"]) {
        expect(screen.getByTestId(byNode(`reel.caption.${kept}`)).className).toMatch(/flex-none/);
      }
      expect(screen.getByTestId(byNode("reel.caption.more"))).toHaveTextContent("Less");
    });

    it("reel_md_cap_folded_the_words_column_takes_no_box", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: longTitled() });
      expect(screen.getByTestId("reel-caption-words").className).toBe("contents");
    });

    it("jakob_2026_12_16_point_13_a_drag_in_the_caption_never_pages_the_stream", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: [...longTitled(), reelPost("p2")] });
      fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
      const words = screen.getByTestId("reel-caption-words");
      fireEvent.pointerDown(words, { clientX: 100, clientY: 600 });
      fireEvent.pointerUp(words, { clientX: 100, clientY: 300 });
      expect(title()).toHaveTextContent(LONG);
      // Outside the caption, the same drag pages.
      swipe(-200);
      expect(title()).toHaveTextContent("Clip p2");
    });

    it("reel_md_65_less_folds_the_title_back_to_its_one_line", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: longTitled() });
      fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
      fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
      expect(title().className).toMatch(/whitespace-nowrap/);
      expect(caption().style.maxHeight).toBe("");
    });

    it("reel_md_67_a_swipe_folds_the_caption_back", () => {
      const layout = fakeClampLayout(40);
      onTestFinished(() => layout.restore());
      mountStream({ rows: [...longTitled(), reelPost("p2")] });
      fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
      swipe(-200);
      swipe(200);
      expect(title().className).toMatch(/whitespace-nowrap/);
    });
  });

  it("a caption that fits its two lines carries no More (ReelCaption)", () => {
    const layout = fakeClampLayout(40);
    try {
      mountStream();
      expect(screen.getByTestId(byNode("reel.caption.description"))).toBeInTheDocument();
      expect(screen.queryByTestId(byNode("reel.caption.more"))).not.toBeInTheDocument();
    } finally {
      layout.restore();
    }
  });
});

describe("the rail's score (Reel.md:23-31)", () => {
  const value = () => screen.getByTestId(byNode("reel.rail.score.value"));
  const door = () => screen.getByTestId(byNode("reel.rail.score"));

  it("the_rail_score_is_the_snapshot_score — the same figure the card wears (Reel.md:105)", () => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream();
    expect(value()).toHaveTextContent("7.40");
  });

  it("the_rail_score_is_what_the_card_wears_its_trace_adoption_included and the_rail_adopts_a_differing_figure_its_trace_found (Reel.md:29)", () => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream();
    act(() => adoptTrace("p1", 3.1));
    expect(value()).toHaveTextContent("3.10");
  });

  it("the_rail_reads_a_dash_after_the_traces_fetch_found_no_paths, the_rail_never_shows_the_figure_it_wore_before_an_adoption", () => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream();
    act(() => adoptTrace("p1", null));
    expect(value()).toHaveTextContent("—");
    expect(rail()).not.toHaveTextContent("7.40");
  });

  it("the_next_feed_fetch_replaces_the_rails_adopted_figure and the_next_feed_fetch_dissolves_the_rail_dash (Reel.md:31)", () => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream();
    act(() => adoptTrace("p1", null));
    act(() => holdRanking(null, answerOf({ p1: 8.2 }), "viewer"));
    expect(value()).toHaveTextContent("8.20");
  });

  it("a_settling_clips_rail_score_is_the_bare_glyph_over_still_settling, inside the door (Reel.md:109; round 26)", () => {
    holdRanking(null, answerOf({}, ["p1"]), "viewer");
    mountStream();
    expect(screen.queryByTestId(byNode("reel.rail.score.value"))).toBeNull();
    const settling = screen.getByTestId(byNode("reel.rail.score.settling"));
    expect(settling).toHaveTextContent(STILL_SETTLING);
    // THE WHOLE FACE IS THE DOOR: the line is the door's own part, and the
    // door's name says it.
    expect(door()).toContainElement(settling);
    expect(door()).toHaveAccessibleName(`Feed score ${STILL_SETTLING}`);
    expect(rail()).not.toHaveTextContent(/^0$|—/);
  });

  it("the_settling_face_is_the_same_under_ranked_and_newest — a pending row is settling whatever the order", () => {
    // The face reads the row's own landing state, never the feed's order.
    mountStream({ rows: [reelPost("p1", "9:16", { landing: { __typename: "Landing", state: "PENDING" } })] });
    expect(screen.getByTestId(byNode("reel.rail.score.settling"))).toHaveTextContent(STILL_SETTLING);
  });

  it("reel_md_103_every_rail_score_face_opens_the_trace — the figure, the dash and the settling face, never the post's page", () => {
    const trace = "/trace/p1?from=stream%3Ap1&kind=post";
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    const { unmount } = mountStream();
    expect(door()).toHaveAttribute("href", trace);
    act(() => adoptTrace("p1", null));
    expect(door()).toHaveAttribute("href", trace);
    unmount();
    forgetStream();
    holdRanking(null, answerOf({}, ["p1"]), "viewer");
    mountStream();
    // The settling face opens the trace that makes no fetch (FeedEntryMoved).
    expect(door()).toHaveAttribute("href", `${trace}&settling=1`);
    expect(door().getAttribute("href")).not.toMatch(/posts/);
  });

  it("reel_md_177_the_trace_from_the_score_reads_back_to_the_stream_and_returns_on_the_clip", () => {
    expect(traceBack(originOf("stream:p1/saved"))).toEqual({ href: "/reel/p1", label: "Back to the stream" });
    expect(originParam(originOf("stream:p1/saved"))).toBe("stream:p1/saved");
  });

  it("reel_md_177_the_tap_hands_the_trace_the_clip_it_opens_on", () => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream({ signedIn: true });
    fireEvent.click(door());
    expect(openTrace("p1").cover).not.toBeNull();
  });

  it("no_stream_string_speaks_fetch (PR-41)", () => {
    for (const line of [STILL_SETTLING, LAST_CLIP_HERE, COULDNT_LOAD_MORE, "That didn't sign.", "Signing limit reached for now."]) {
      expect(line).not.toMatch(/fetch/i);
    }
  });
});

describe("the swipe (Reel.md:33-49)", () => {
  it("swipe up brings the next clip, swipe down the one before (Reel.md:35, :37)", () => {
    mountStream();
    swipe(-200);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p2");
    swipe(200);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("a short drag or a sideways one is not a swipe", () => {
    mountStream();
    swipe(-20);
    fireEvent.pointerDown(stage(), { clientX: 0, clientY: 400 });
    fireEvent.pointerUp(stage(), { clientX: 300, clientY: 300 });
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("the keys page too", () => {
    mountStream();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p2");
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("the_last_clip_carries_thats_the_last_clip_here_at_the_captions_head (Reel.md:131)", () => {
    mountStream({ startId: "p3" });
    const notice = screen.getByTestId(byNode("reel.caption.notice"));
    expect(notice).toHaveTextContent(LAST_CLIP_HERE);
    // At the caption's head, before the handle.
    expect(caption().firstElementChild).toBe(notice);
    // As wide as its words, never stretched across the caption (ReelRail.jsx `ReelPlate`).
    expect(notice).toHaveStyle({ alignSelf: "flex-start" });
    swipe(-200);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p3");
  });

  it("a_failed_window_reads_couldnt_load_more_with_retry_on_the_plate, the clip on screen staying and playing on (Reel.md:47-49)", async () => {
    let fail = true;
    openStream({
      origin: { kind: "feed" },
      rows: [reelPost("p1")],
      startId: "p1",
      hasMore: true,
      more: async () =>
        fail
          ? { kind: "failed", cause: new Error("down") } as never
          : { kind: "success", value: { rows: [reelPost("p2")], hasMore: false } },
    });
    renderWithProviders(<ReelView postId="p1" />, { stanceData: createStubStanceData() });
    await onScreen();
    expect(clip().paused).toBe(false);
    swipe(-200);
    const notice = await screen.findByTestId(byNode("reel.caption.notice"));
    expect(notice).toHaveTextContent(COULDNT_LOAD_MORE);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
    expect(clip().paused).toBe(false);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry loading more" }));
    await waitFor(() => expect(screen.queryByTestId(byNode("reel.caption.notice"))).toBeNull());
    expect(heldStream()?.snapshot.clips).toHaveLength(2);
  });
});

describe("the stage (Reel.md:51-59; the stage law)", () => {
  it("one_clip_plays_on_the_stream, unmuted by nobody but the reader", async () => {
    mountStream();
    await onScreen();
    expect(clip().paused).toBe(false);
    expect(clip().muted).toBe(true);
    expect(document.querySelectorAll("video")).toHaveLength(1);
  });

  it("the_stream_opens_the_clip_at_the_frame_the_card_reached", async () => {
    // The card's clip played to 7s and left (the route swapping it out).
    const { unmount } = renderWithProviders(
      <StageHost>
        <VideoPlayer src="https://media.test/p1.mp4" mediaId="p1-m" testId="card" />
      </StageHost>,
    );
    const card = screen.getByTestId("card") as HTMLVideoElement;
    await whenObserved(card);
    act(() => intersectEach([{ target: card, ratio: 1 }]));
    card.currentTime = 7;
    unmount();
    mountStream();
    expect(clip().currentTime).toBe(7);
  });

  it("a_swipe_freezes_the_outgoing_clip_at_its_frame", async () => {
    mountStream();
    await onScreen();
    const first = clip();
    first.currentTime = 5;
    swipe(-200);
    expect(first.paused).toBe(true);
    expect(clipMemory.read("p1-m")?.time).toBe(5);
    swipe(200);
    expect(clip().currentTime).toBe(5);
  });

  it("a_hidden_page_pauses_the_stream_clip", async () => {
    mountStream();
    await onScreen();
    act(() => setsPageVisibility("hidden"));
    expect(clip().paused).toBe(true);
    act(() => setsPageVisibility("visible"));
    expect(clip().paused).toBe(false);
  });

  it("a_suppression_flip_never_stops_the_playing_stream_clip (ruling 96)", async () => {
    suppressesAutoplay({});
    mountStream();
    await onScreen();
    expect(clip().paused).toBe(false);
    act(() => suppressesAutoplay({ reducedMotion: true }));
    expect(clip().paused).toBe(false);
  });

  it("a_suppressed_stream_opens_paused_with_the_play_disc (Reel.md:139), in the sound control's corner", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream();
    await onScreen();
    expect(clip().paused).toBe(true);
    const disc = screen.getByTestId(byNode("reel.playDisc"));
    expect(disc).toHaveAccessibleName("Play this video");
    expect(disc).toHaveStyle({ top: "8px", right: "8px" });
    expect(screen.queryByTestId(byNode("reel.soundDisc"))).toBeNull();
  });

  it("the_play_disc_plays_and_the_sound_disc_takes_its_corner (Reel.md:55)", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream();
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.playDisc")));
    expect(clip().paused).toBe(false);
    expect(screen.getByTestId(byNode("reel.soundDisc"))).toHaveStyle({ top: "8px", right: "8px" });
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
  });

  it("a_swipe_under_suppression_brings_a_paused_clip_with_the_disc (Reel.md:53)", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream();
    await onScreen();
    swipe(-200);
    await onScreen();
    expect(clip().paused).toBe(true);
    expect(screen.getByTestId(byNode("reel.playDisc"))).toBeInTheDocument();
  });

  it("the_stream_never_moves_on_by_itself — a clip's end loops in place (RL-G5 reading)", () => {
    mountStream();
    expect(clip()).toHaveAttribute("loop");
  });

  it("dragging_the_seek_line_moves_the_clip (Reel.md:57)", async () => {
    mountStream();
    await onScreen();
    const slider = screen.getByRole("slider", { name: "Seek" });
    slider.getBoundingClientRect = () => ({ left: 0, width: 400, top: 0, height: 3, right: 400, bottom: 3, x: 0, y: 0, toJSON: () => ({}) });
    slider.setPointerCapture = () => {};
    slider.hasPointerCapture = () => true;
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 200 });
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 300 });
    // 41s from the record (`durationMs`), three quarters along.
    expect(clip().currentTime).toBeCloseTo(30.75);
    // The drag is the line's, never the stream's swipe.
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("sound_on_the_stream_flips_the_global_mute (Reel.md:59)", async () => {
    mountStream();
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.soundDisc")));
    expect(clip().muted).toBe(false);
    expect(screen.getByTestId(byNode("reel.soundDisc"))).toHaveAccessibleName("Turn sound off");
  });
});

describe("the tap on the clip (Reel.md:39-51, :173; jakob 2026-12-16, point 5f)", () => {
  /** The clip's first picture has come (`loadeddata` at HAVE_CURRENT_DATA). */
  const pictures = () => {
    Object.defineProperty(clip(), "readyState", { configurable: true, value: 2 });
    fireEvent(clip(), new Event("loadeddata"));
  };
  /** A tap on the stage where no control stands: a press that never travels. */
  const tapStage = () => {
    fireEvent.pointerDown(stage(), { clientX: 200, clientY: 300 });
    fireEvent.pointerUp(stage(), { clientX: 202, clientY: 301 });
    fireEvent.click(stage());
  };

  it("reel_md_39_a_tap_pauses_the_playing_clip_on_its_frame_with_the_play_disc_in_the_sound_discs_corner", async () => {
    mountStream();
    await onScreen();
    pictures();
    clip().currentTime = 3;
    tapStage();
    expect(clip().paused).toBe(true);
    expect(clip().currentTime).toBe(3);
    const disc = screen.getByTestId(byNode("reel.playDisc"));
    expect(disc).toHaveStyle({ top: "8px", right: "8px" });
    expect(screen.queryByTestId(byNode("reel.soundDisc"))).toBeNull();
    // The stream stays on the same clip.
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("reel_md_41_a_tap_again_plays_on_from_that_frame_and_the_sound_disc_takes_the_corner_back", async () => {
    mountStream();
    await onScreen();
    pictures();
    tapStage();
    clip().currentTime = 6;
    tapStage();
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(6);
    expect(screen.getByTestId(byNode("reel.soundDisc"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
  });

  it("reel_md_41_a_tap_plays_a_clip_suppressed_autoplay_left_standing", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream();
    await onScreen();
    pictures();
    expect(clip().paused).toBe(true);
    tapStage();
    expect(clip().paused).toBe(false);
  });

  // Reel.md:267, :269 (jakob 2026-12-16): the stage's one action for
  // assistive technology, Pause while playing, Play while paused, its press
  // the tap's act; none before the first picture or on a clip that cannot load.
  const action = () => screen.queryByTestId("reel-clip-stage-action");

  it("reel_md_267_the_stage_carries_pause_while_playing_and_play_while_paused_its_press_the_taps", async () => {
    mountStream();
    await onScreen();
    pictures();
    await waitFor(() => expect(action()).toHaveAccessibleName("Pause"));
    expect(action()!.tagName).toBe("BUTTON");
    // Never a control wrapping the stage's own controls.
    expect(action()!.children).toHaveLength(0);
    clip().currentTime = 4;
    fireEvent.click(action()!);
    expect(clip().paused).toBe(true);
    expect(clip().currentTime).toBe(4);
    await waitFor(() => expect(action()).toHaveAccessibleName("Play"));
    // The play disc keeps its own name beside it.
    expect(screen.getByTestId(byNode("reel.playDisc"))).toHaveAccessibleName("Play this video");
    fireEvent.click(action()!);
    expect(clip().paused).toBe(false);
    await waitFor(() => expect(action()).toHaveAccessibleName("Pause"));
  });

  it("reel_md_267_under_suppressed_autoplay_the_action_reads_play", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream();
    await onScreen();
    pictures();
    expect(action()).toHaveAccessibleName("Play");
    fireEvent.click(action()!);
    expect(clip().paused).toBe(false);
  });

  it("reel_md_269_no_action_before_the_first_picture_nor_on_a_clip_that_cannot_load", async () => {
    mountStream();
    await onScreen();
    expect(action()).toBeNull();
    Object.defineProperty(clip(), "error", { configurable: true, value: { code: 4 } });
    fireEvent(clip(), new Event("error"));
    await waitFor(() => expect(screen.queryByTestId(byNode("reel.stage.retry"))).not.toBeNull());
    expect(action()).toBeNull();
  });

  it("reel_md_45_before_the_first_picture_a_tap_changes_nothing", async () => {
    mountStream();
    await onScreen();
    tapStage();
    expect(clip().paused).toBe(false);
  });

  it("a_tap_on_a_control_is_the_controls_never_the_clips (sound disc, rail, a drag)", async () => {
    mountStream();
    await onScreen();
    pictures();
    fireEvent.click(screen.getByTestId(byNode("reel.soundDisc")));
    expect(clip().paused).toBe(false);
    // A press that travelled is a drag, never a tap.
    fireEvent.pointerDown(stage(), { clientX: 200, clientY: 300 });
    fireEvent.pointerUp(stage(), { clientX: 200, clientY: 330 });
    fireEvent.click(stage());
    expect(clip().paused).toBe(false);
  });

  it("reel_md_43_a_tap_with_the_caption_unfolded_pauses_and_the_caption_stays_unfolded", async () => {
    const layout = fakeClampLayout(10);
    onTestFinished(() => layout.restore());
    mountStream();
    await onScreen();
    pictures();
    fireEvent.click(screen.getByTestId(byNode("reel.caption.more")));
    tapStage();
    expect(clip().paused).toBe(true);
    expect(screen.getByTestId(byNode("reel.caption.more"))).toHaveAttribute("aria-expanded", "true");
  });

  it("reel_md_47_a_swipe_brings_the_next_clip_playing_the_pause_never_carrying_over", async () => {
    mountStream();
    await onScreen();
    pictures();
    tapStage();
    swipe(-200);
    await onScreen();
    expect(clip().paused).toBe(false);
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
    // Back on the first clip, it starts as any clip does.
    swipe(200);
    await onScreen();
    expect(clip().paused).toBe(false);
  });

  it("reel_md_169_a_clip_the_reader_paused_stays_paused_when_the_sheet_over_it_closes", async () => {
    mountStream({ signedIn: true });
    await onScreen();
    pictures();
    tapStage();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    const openSheet = () =>
      screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open) as HTMLDialogElement;
    await waitFor(() => expect(openSheet()).toBeDefined());
    const sheet = openSheet();
    fireEvent.click(sheet);
    await waitFor(() => expect(sheet.open).toBe(false));
    expect(clip().paused).toBe(true);
    expect(screen.getByTestId(byNode("reel.playDisc"))).toBeInTheDocument();
  });

  it("reel_md_169_a_clip_the_reader_paused_stays_paused_when_the_stream_comes_back_from_a_page", async () => {
    const view = mountStream();
    await onScreen();
    pictures();
    clip().currentTime = 5;
    tapStage();
    // The stream goes for a page (the route unmounts it) and comes back.
    view.unmount();
    renderWithProviders(<ReelView postId="p1" />);
    await onScreen();
    expect(clip().paused).toBe(true);
    expect(clip().currentTime).toBe(5);
    expect(screen.getByTestId(byNode("reel.playDisc"))).toBeInTheDocument();
  });

  it("reel_md_49_a_tap_on_a_sheet_over_the_stream_never_pauses_the_clip_beneath", async () => {
    mountStream();
    await onScreen();
    pictures();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.comments")));
    const sheet = await screen.findByTestId(byNode("postDetail.threadSheet"));
    fireEvent.click(sheet);
    // The sheet stops the clip (:219), but nothing held it still: the play
    // disc, the reader's pause's look, never came.
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
  });

  it("reel_sensitive_md_a_tap_on_the_veiled_clip_is_the_reveal_never_the_pause", async () => {
    mountStream({ rows: [reelPost("p1", "9:16", SENSITIVE)] });
    await onScreen();
    pictures();
    fireEvent.pointerDown(stage(), { clientX: 200, clientY: 300 });
    fireEvent.pointerUp(stage(), { clientX: 200, clientY: 300 });
    fireEvent.click(screen.getByTestId(byNode("reel.stage.veil")));
    await waitFor(() => expect(clip().paused).toBe(false));
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
  });
});

// THE DEVICE ITSELF STOPS THE STREAM'S CLIP (`device-stops.ts`; Feed.md:73,
// FeedCover.md:23, jakob 2026-12-22). Reel.md has no sentence of its own for it:
// the clip wears the stream's own play disc, the look a clip standing paused has
// there (Reel.md:59, :61).
describe("a clip the device stopped", () => {
  const deviceStops = () => act(() => clip().pause());
  const playDisc = () => screen.queryByTestId(byNode("reel.playDisc"));
  const soundDisc = () => screen.queryByTestId(byNode("reel.soundDisc"));
  function expectStopped() {
    expect(clip().paused).toBe(true);
    expect(playDisc()).toBeInTheDocument();
    expect(soundDisc()).toBeNull();
  }

  it("wears_the_play_disc_in_the_sound_discs_corner_and_its_press_plays_on", async () => {
    mountStream();
    await onScreen();
    clip().currentTime = 4;
    deviceStops();
    expectStopped();
    expect(playDisc()).toHaveStyle({ top: "8px", right: "8px" });
    fireEvent.click(playDisc()!);
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(4);
    expect(soundDisc()).toBeInTheDocument();
    expect(playDisc()).toBeNull();
  });

  it("stays_stopped_when_the_page_hides_and_shows_and_when_a_sheet_over_it_closes", async () => {
    mountStream({ signedIn: true });
    await onScreen();
    deviceStops();
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    expectStopped();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    const openSheet = () =>
      screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open) as HTMLDialogElement;
    await waitFor(() => expect(openSheet()).toBeDefined());
    const sheet = openSheet();
    fireEvent.click(sheet);
    await waitFor(() => expect(sheet.open).toBe(false));
    expectStopped();
  });

  it("stays_stopped_when_the_stream_comes_back_from_a_page", async () => {
    const view = mountStream();
    await onScreen();
    clip().currentTime = 5;
    deviceStops();
    view.unmount();
    renderWithProviders(<ReelView postId="p1" />);
    await onScreen();
    expectStopped();
    expect(clip().currentTime).toBe(5);
  });

  it("stays_stopped_when_swiped_away_and_back_the_next_clip_playing_as_any_does", async () => {
    mountStream();
    await onScreen();
    deviceStops();
    swipe(-200);
    await onScreen();
    expect(clip().paused).toBe(false);
    expect(playDisc()).toBeNull();
    swipe(200);
    await onScreen();
    expectStopped();
  });
});

describe("the pad, the sheet and the gates (Reel.md:63-77)", () => {
  beforeEach(() => writeStanceTaught());

  const anchor = () => screen.getByTestId(byNode("reel.rail.stance.anchor"));
  const tap = () => {
    fireEvent.pointerDown(anchor(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(anchor(), { pointerId: 1 });
    fireEvent.click(anchor());
  };

  it("the_pad_pauses_the_stream_clip and the_pad_closing_resumes_the_same_clip_at_its_position (Reel.md:63-65)", async () => {
    mountStream({ signedIn: true });
    await onScreen();
    clip().currentTime = 4;
    await act(async () => tap());
    await screen.findByTestId("reel-stance-scrim");
    expect(clip().paused).toBe(true);
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("reel-stance-scrim")).toBeNull());
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(4);
  });

  it("the_pad_closing_never_starts_a_clip_that_was_not_playing", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream({ signedIn: true });
    await onScreen();
    await act(async () => tap());
    await screen.findByTestId("reel-stance-scrim");
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByTestId("reel-stance-scrim")).toBeNull());
    expect(clip().paused).toBe(true);
  });

  it("the_comments_sheet_stops_the_stream_clip (Reel.md:73)", async () => {
    mountStream();
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.comments")));
    await screen.findByTestId(byNode("postDetail.threadSheet"));
    expect(clip().paused).toBe(true);
  });

  it("a_guests_stance_tap_opens_the_join_prompt_over_the_paused_clip (Reel.md:231)", async () => {
    mountStream({ signedIn: false });
    await onScreen();
    await act(async () => tap());
    // The bar keeps its own closed guest gate mounted; the stance opens one.
    await waitFor(() =>
      expect(screen.getAllByTestId("join-prompt").some((prompt) => prompt.hasAttribute("open"))).toBe(true),
    );
    expect(clip().paused).toBe(true);
  });

  it("a_keyless_stance_tap_opens_the_key_notice (graph.json Reel via 4)", async () => {
    mountStream({ signedIn: true, stance: createStubStanceData({ keyAbsent: true }) });
    await act(async () => tap());
    expect(await screen.findByTestId("reel-stance-key-absent")).toBeInTheDocument();
  });

  it("the rail's opinion is the system's control in its media dress", () => {
    mountStream();
    expect(anchor()).toHaveStyle({ width: "56px", height: "44px" });
  });
});

// THE ERROR SNACKBAR (Reel.md, ReelSensitive.md, Snackbar.jsx `tone="error"`;
// jakob 2026-12-09): the hold's failures leave the rail and ride the house
// snackbar's bar, the `error` glyph before the message. With Retry it stays
// until answered or dismissed; without an action it leaves after 10s; a swipe
// takes either away; a close control and Escape only where nothing swipes.
describe("the error snackbar (Reel.md, jakob 2026-12-09)", () => {
  beforeEach(() => {
    writeStanceTaught();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  });

  async function settle(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  const anchor = () => screen.getByTestId(byNode("reel.rail.stance.anchor"));
  const bar = () => screen.queryByTestId(byNode("reel.snackbar"));

  /** Press and hold the rail's face past the threshold, then lift. */
  async function holdFace() {
    fireEvent.pointerDown(anchor(), { pointerId: 1, clientX: 0, clientY: 0 });
    await settle(LONG_PRESS_MS + 1);
    await act(async () => {
      fireEvent.pointerUp(anchor(), { pointerId: 1 });
      fireEvent.click(anchor());
    });
    await settle();
  }

  /** A stream whose next hold does not sign (no answer). */
  async function unsignedHold() {
    const stance = createStubStanceData();
    mountStream({ signedIn: true, stance });
    await settle();
    const commit = stance.commit;
    stance.commit = createStubStanceData({ offline: true }).commit;
    await holdFace();
    return { stance, restore: () => (stance.commit = commit) };
  }

  /** A pointer that hovers: the web on a desktop, where nothing swipes. */
  function onADesktop() {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query === "(hover: hover)",
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    onTestFinished(() => {
      delete (window as unknown as Record<string, unknown>).matchMedia;
    });
  }

  it("a_hold_that_did_not_sign_reads_that_didnt_sign_with_retry_on_the_error_snackbar_and_no_line_beside_the_face", async () => {
    await unsignedHold();
    const snackbar = screen.getByTestId(byNode("reel.snackbar", "unsigned"));
    expect(screen.getByTestId(byNode("reel.snackbar.message", "unsigned"))).toHaveTextContent("That didn't sign.");
    expect(screen.getByTestId(byNode("reel.snackbar.action", "unsigned"))).toHaveTextContent("Retry");
    // The error glyph before the message, in the inverse ground's own error colour.
    const icon = screen.getByTestId(byNode("reel.snackbar.icon", "unsigned"));
    expect(icon.compareDocumentPosition(screen.getByTestId(byNode("reel.snackbar.message", "unsigned")))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(icon.style.color).toBe("var(--error-on-snackbar)");
    expect(icon.querySelector("path")).toHaveAttribute(
      "d",
      "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z",
    );
    // Announced as an alert; at the house snackbar's place, not on the rail.
    expect(screen.getByTestId("reel-snackbar-alert-region")).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("reel-snackbar-alert-region")).toContainElement(snackbar);
    expect(snackbar.className.split(" ")).toEqual(expect.arrayContaining(["fixed", "bottom-20"]));
    expect(rail()).not.toContainElement(snackbar);
    expect(rail()).not.toHaveTextContent("That didn't sign.");
    expect(screen.queryByTestId("reel-stance-row-line")).toBeNull();
    // On a phone a swipe takes it away: no close control.
    expect(screen.queryByTestId(byNode("reel.snackbar.close"))).toBeNull();
  });

  it("with_retry_it_stays_until_answered_and_retry_signs_the_same_hold_again", async () => {
    const { stance, restore } = await unsignedHold();
    await settle(60_000);
    expect(bar()).toHaveAttribute("data-testid-key", "unsigned");
    restore();
    await act(async () => {
      fireEvent.click(screen.getByTestId(byNode("reel.snackbar.action", "unsigned")));
    });
    await settle();
    expect(stance.sent).toEqual([{ target: "p1", pick: TAP_DEFAULT }]);
    expect(bar()).toBeNull();
  });

  it("a_refused_hold_reads_the_signing_limit_with_no_action_and_leaves_after_10s", async () => {
    mountStream({ signedIn: true, stance: createStubStanceData({ refuse: "WRITE_RULE_FAILED" }) });
    await settle();
    await holdFace();
    expect(screen.getByTestId(byNode("reel.snackbar.message", "refused"))).toHaveTextContent("Signing limit reached for now.");
    expect(screen.getByTestId(byNode("reel.snackbar.icon", "refused"))).toBeInTheDocument();
    expect(screen.queryByTestId(byNode("reel.snackbar.action"))).toBeNull();
    await settle(9_999);
    expect(bar()).toHaveAttribute("data-testid-key", "refused");
    await settle(1);
    expect(bar()).toBeNull();
  });

  it("a_swipe_takes_it_away_and_a_short_drag_does_not", async () => {
    const { stance } = await unsignedHold();
    const snackbar = screen.getByTestId(byNode("reel.snackbar", "unsigned"));
    fireEvent.pointerDown(snackbar, { pointerId: 1, clientX: 100, clientY: 700 });
    fireEvent.pointerMove(snackbar, { pointerId: 1, clientX: 120, clientY: 700 });
    fireEvent.pointerUp(snackbar, { pointerId: 1, clientX: 120, clientY: 700 });
    expect(bar()).toBe(snackbar);
    fireEvent.pointerDown(snackbar, { pointerId: 1, clientX: 100, clientY: 700 });
    fireEvent.pointerMove(snackbar, { pointerId: 1, clientX: 180, clientY: 700 });
    expect(snackbar.style.transform).toBe("translateX(80px)");
    fireEvent.pointerUp(snackbar, { pointerId: 1, clientX: 180, clientY: 700 });
    expect(bar()).toBeNull();
    // Left unanswered, nothing more happens on the web: the hold is not
    // signed (its row on Didn't sign is not built).
    await settle(60_000);
    expect(stance.sent).toEqual([]);
    expect(bar()).toBeNull();
  });

  it("on_a_desktop_it_carries_a_close_control_and_escape_closes_it", async () => {
    onADesktop();
    await unsignedHold();
    const close = screen.getByTestId(byNode("reel.snackbar.close", "unsigned"));
    expect(close).toHaveAccessibleName("Close");
    // At the bar's end, after the action.
    expect(
      screen.getByTestId(byNode("reel.snackbar.action", "unsigned")).compareDocumentPosition(close),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(close);
    expect(bar()).toBeNull();
    await holdFace();
    expect(bar()).toHaveAttribute("data-testid-key", "unsigned");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(bar()).toBeNull();
  });

  it("a_newer_snackbar_replaces_it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    onTestFinished(() => {
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    });
    await unsignedHold();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.share")));
    await settle();
    expect(bar()).toHaveTextContent("Link copied");
    expect(bar()).not.toHaveAttribute("data-testid-key");
    expect(screen.queryByText("That didn't sign.")).toBeNull();
  });

  // Not drawn by the law (asked of design in the lane report): the hold's
  // snackbar goes with its clip, as the plate's line did ("until it is
  // answered or the clip leaves the screen"), since its Retry is that clip's.
  it("the_holds_snackbar_goes_when_its_clip_leaves_the_screen", async () => {
    await unsignedHold();
    expect(bar()).toHaveAttribute("data-testid-key", "unsigned");
    swipe(-200);
    await settle();
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p2");
    expect(bar()).toBeNull();
  });
});

describe("the share (graph.json Reel via 6)", () => {
  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>).share;
    delete (navigator as unknown as Record<string, unknown>).clipboard;
  });

  it("share_opens_the_platform_sheet", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    mountStream();
    fireEvent.click(screen.getByTestId(byNode("reel.rail.share")));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ url: "http://localhost:3000/posts/p1" }));
  });

  it("share_without_navigator_share_copies_the_link, and no sheet stands so the clip plays on", async () => {
    let copied = () => {};
    const writeText = vi.fn(() => new Promise<void>((resolve) => (copied = resolve)));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mountStream();
    await onScreen();
    await act(async () => void fireEvent.click(screen.getByTestId(byNode("reel.rail.share"))));
    expect(clip().paused).toBe(false);
    await act(async () => copied());
    expect(await screen.findByTestId(byNode("reel.snackbar"))).toHaveTextContent("Link copied");
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/posts/p1");
    expect(clip().paused).toBe(false);
  });

  // Reel.md:249, :251 (design round 89 reel fill, d0a3c5c6c; jakob 2026-12-22).
  describe("the clip under the platform's share sheet", () => {
    type Sheet = { readonly choose: () => void; readonly dismiss: () => void };
    let sheets: Sheet[] = [];
    beforeEach(() => {
      sheets = [];
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: () =>
          new Promise<void>((resolve, reject) => {
            // One share at a time (Web Share API): a second is refused at once.
            if (sheets.length > 0) reject(new DOMException("", "InvalidStateError"));
            else sheets.push({ choose: resolve, dismiss: () => reject(new DOMException("", "AbortError")) });
          }),
      });
    });
    afterEach(() => setsPageVisibility("visible"));
    const share = () => act(async () => void fireEvent.click(screen.getByTestId(byNode("reel.rail.share"))));

    it.each(["choose", "dismiss"] as const)("reel_md_249_251_pauses_and_plays_on_from_there_when_the_sheet_closes (%s)", async (close) => {
      mountStream();
      await onScreen();
      clip().currentTime = 4;
      await share();
      expect(clip().paused).toBe(true);
      await act(async () => sheets[0][close]());
      expect(clip().paused).toBe(false);
      expect(clip().currentTime).toBe(4);
    });

    it("a_clip_the_reader_had_paused_stays_paused", async () => {
      mountStream();
      await onScreen();
      Object.defineProperty(clip(), "readyState", { configurable: true, value: 2 });
      fireEvent(clip(), new Event("loadeddata"));
      fireEvent.pointerDown(stage(), { clientX: 200, clientY: 300 });
      fireEvent.pointerUp(stage(), { clientX: 200, clientY: 300 });
      fireEvent.click(stage());
      expect(clip().paused).toBe(true);
      await share();
      await act(async () => sheets[0].choose());
      expect(clip().paused).toBe(true);
      expect(screen.getByTestId(byNode("reel.playDisc"))).toBeInTheDocument();
    });

    it("a_second_press_while_the_sheet_stands_leaves_the_clip_paused", async () => {
      mountStream();
      await onScreen();
      await share();
      await share();
      expect(clip().paused).toBe(true);
      await act(async () => sheets[0].dismiss());
      expect(clip().paused).toBe(false);
    });

    it("a_clip_swiped_away_meanwhile_never_starts, the one on screen playing as any does", async () => {
      mountStream();
      await onScreen();
      const shared = clip();
      await share();
      swipe(-200);
      await onScreen();
      expect(clip()).not.toBe(shared);
      expect(clip().paused).toBe(false);
      await act(async () => sheets[0].choose());
      expect(shared.paused).toBe(true);
      expect(clip().paused).toBe(false);
    });

    it("a_stream_left_meanwhile_starts_nothing", async () => {
      const view = mountStream();
      await onScreen();
      const shared = clip();
      await share();
      view.unmount();
      const play = vi.spyOn(shared, "play");
      await act(async () => sheets[0].choose());
      expect(play).not.toHaveBeenCalled();
      expect(shared.paused).toBe(true);
    });

    it("a_share_answered_while_the_page_is_hidden_behind_the_chosen_app_plays_on_once_it_shows", async () => {
      mountStream();
      await onScreen();
      await share();
      act(() => setsPageVisibility("hidden"));
      await act(async () => sheets[0].choose());
      expect(clip().paused).toBe(true);
      act(() => setsPageVisibility("visible"));
      expect(clip().paused).toBe(false);
    });
  });
});

/** The bar's lit slots, by name — exactly one on every stream. */
function litSlots(): string[] {
  return [...screen.getByTestId(byNode("reel.bottomBar")).querySelectorAll('[aria-current="page"]')].map(
    (slot) => slot.getAttribute("data-testid")?.replace(/^reel\.bottomBar\.(\w+)Slot$/, "$1") ?? "",
  );
}

// THE WAITS (jakob 2026-11-30, question 29.2; seam 513 item 29; round 73's
// Reel.md for the placement): black before the first picture, never the cover;
// `Loading…` once 200ms pass; `Retry` alone where nothing can be shown.
describe("the waits (G5, G21)", () => {
  const withCover = () =>
    reelPost("p1", "9:16", {
      attachments: [
        {
          ...reelPost("p1").attachments[0],
          coverMedia: { __typename: "MediaAttachment", id: "p1-c", url: "https://media.test/p1-cover.jpg", status: "NORMAL" },
          coverTaken: true,
        },
      ],
    });
  const hasPicture = (video: HTMLVideoElement) => {
    Object.defineProperty(video, "readyState", { configurable: true, value: 2 });
    fireEvent(video, new Event("loadeddata"));
  };
  const fails = (video: HTMLVideoElement) => {
    Object.defineProperty(video, "error", { configurable: true, value: { code: 4 } });
    fireEvent(video, new Event("error"));
  };
  const loading = () => screen.queryByTestId(byNode("reel.stage.loading"));
  const retry = () => screen.queryByTestId(byNode("reel.stage.retry"));
  // The real clock comes back in this block's own `afterEach`, never in an
  // `onTestFinished`: vitest runs `onTestFinished` after every `afterEach`, so
  // the file's settle wait (startMswServer's `afterEach`) ran on the fake clock.
  // The stream's mount sends requests, and Node's fetch (undici) waits one
  // `setTimeout(0)` turn before it reuses an idle kept-alive connection
  // (`scheduleIdleSocketValidation`); on the fake clock that turn never came,
  // so the request sat until the connection's 4 s keep-alive ran out, or for
  // the whole settle wait. An inner `afterEach` runs before the file's.
  let faked = false;
  const fakeTime = () => {
    vi.useFakeTimers();
    faked = true;
  };
  afterEach(() => {
    if (!faked) return;
    faked = false;
    vi.useRealTimers();
  });

  it("the_stream_never_hands_its_player_the_cover — black before the first picture (G21)", () => {
    mountStream({ rows: [withCover()] });
    expect(clip()).not.toHaveAttribute("poster");
  });

  it("loading_stands_on_the_plate_centred_on_the_stage_once_200ms_pass_with_no_picture", () => {
    fakeTime();
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => vi.advanceTimersByTime(199));
    expect(loading()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(loading()).toHaveTextContent(/^Loading…$/);
    expect(loading()).toHaveAttribute("data-testid-key", "loading");
    // Centred on the stage: the plate's own `align-self` kept out of the grid
    // by its wrapper (the harness measures the centre).
    expect(loading()!.parentElement!.tagName).toBe("SPAN");
    expect(loading()!.parentElement!.parentElement!.className.split(" ")).toEqual(
      expect.arrayContaining(["absolute", "inset-0", "place-items-center"]),
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    // The seek line waits for a clip to seek.
    expect(screen.queryByTestId(byNode("reel.seekLine"))).toBeNull();
    act(() => hasPicture(clip()));
    expect(loading()).toBeNull();
    expect(screen.getByTestId(byNode("reel.seekLine"))).toBeInTheDocument();
  });

  it("a_first_picture_within_200ms_shows_no_loading", () => {
    fakeTime();
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => vi.advanceTimersByTime(150));
    act(() => hasPicture(clip()));
    act(() => vi.advanceTimersByTime(500));
    expect(loading()).toBeNull();
  });

  it("a_stall_of_200ms_reads_loading_over_the_frozen_frame", () => {
    fakeTime();
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => hasPicture(clip()));
    act(() => fireEvent(clip(), new Event("waiting")));
    act(() => vi.advanceTimersByTime(200));
    expect(loading()).toHaveTextContent(/^Loading…$/);
    // The frame stays: the seek line with it.
    expect(screen.getByTestId(byNode("reel.seekLine"))).toBeInTheDocument();
    act(() => fireEvent(clip(), new Event("playing")));
    expect(loading()).toBeNull();
  });

  it("loading_stands_beside_the_end_line_never_in_its_place (seam 525 point 2)", () => {
    fakeTime();
    mountStream({ rows: [reelPost("p1")] });
    act(() => vi.advanceTimersByTime(200));
    expect(loading()).toHaveTextContent(/^Loading…$/);
    expect(screen.getByTestId(byNode("reel.caption.notice"))).toHaveTextContent(LAST_CLIP_HERE);
  });

  it("a_clip_that_cannot_load_with_no_cover_shows_the_outlined_retry_alone_on_the_black", () => {
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => fails(clip()));
    expect(retry()).toHaveTextContent(/^Retry$/);
    expect(retry()).toHaveAttribute("data-testid-key", "unloaded-bare");
    expect(retry()!.className).toMatch(/border-outline/);
    expect(loading()).toBeNull();
    expect(screen.queryByTestId(byNode("reel.seekLine"))).toBeNull();
    expect(screen.queryByTestId("reel-clip-cover")).toBeNull();
    // No sentence stands with it.
    expect(retry()!.parentElement!.textContent).toBe("Retry");
  });

  it("failed_begins_at_the_players_own_error_never_at_a_time_of_the_streams_own", () => {
    fakeTime();
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => vi.advanceTimersByTime(60_000));
    expect(retry()).toBeNull();
    expect(loading()).toHaveTextContent(/^Loading…$/);
  });

  it("a_clip_that_cannot_load_whose_cover_loads_wears_the_cover_whole_with_retry_on_it (Reel.md:73-77)", () => {
    mountStream({ rows: [withCover(), reelPost("p2")] });
    act(() => fails(clip()));
    const cover = screen.getByTestId("reel-clip-cover") as HTMLImageElement;
    expect(cover).toHaveAttribute("src", "https://media.test/p1-cover.jpg");
    // Until the cover has loaded, the black and the Retry alone.
    expect(retry()).toHaveAttribute("data-testid-key", "unloaded-bare");
    act(() => fireEvent.load(cover));
    expect(retry()).toHaveAttribute("data-testid-key", "unloaded");
    expect(cover.parentElement).toHaveStyle({ aspectRatio: "4 / 5" });
  });

  it("a_cover_that_cannot_load_either_leaves_the_retry_alone_on_the_black", () => {
    mountStream({ rows: [withCover(), reelPost("p2")] });
    act(() => fails(clip()));
    act(() => fireEvent.error(screen.getByTestId("reel-clip-cover")));
    expect(screen.queryByTestId("reel-clip-cover")).toBeNull();
    expect(retry()).toHaveAttribute("data-testid-key", "unloaded-bare");
  });

  it("retry_asks_for_the_clip_again (Reel.md:79)", () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    onTestFinished(() => load.mockRestore());
    mountStream({ rows: [reelPost("p1"), reelPost("p2")] });
    act(() => fails(clip()));
    load.mockClear();
    fireEvent.click(retry()!);
    expect(load).toHaveBeenCalledTimes(1);
    expect(retry()).toBeNull();
  });
});

// THE STREAM LIGHTS ITS ORIGIN'S ROOT (jakob 2026-11-10; BottomNav.prompt.md:
// "The originating root stays lit on a drill-in"; readme §13: "A stack is where
// a screen was opened FROM"): the root the list it narrowed belongs to.
describe("the lit root is the origin's (BottomNav.prompt.md)", () => {
  it("a_stream_from_the_feed_lights_feed", () => {
    mountStream({ origin: { kind: "feed" }, signedIn: true });
    expect(litSlots()).toEqual(["feed"]);
  });

  it("a_stream_from_saved_lights_profile", () => {
    mountStream({ origin: { kind: "saved" }, signedIn: true });
    expect(litSlots()).toEqual(["profile"]);
  });

  it("a_stream_from_history_lights_profile", () => {
    mountStream({ origin: { kind: "history" }, signedIn: true });
    expect(litSlots()).toEqual(["profile"]);
  });

  it("a_stream_from_your_own_profiles_posts_lights_profile", () => {
    mountStream({ origin: { kind: "profile", handle: "me", own: true }, signedIn: true });
    expect(litSlots()).toEqual(["profile"]);
  });

  it("a_stream_from_someones_profile_lights_the_root_that_profile_was_opened_in", () => {
    mountStream({ origin: { kind: "profile", handle: "ada", own: false, from: "search" }, signedIn: true });
    expect(litSlots()).toEqual(["search"]);
    cleanup();
    forgetStream();
    mountStream({ origin: { kind: "profile", handle: "ada", own: false, from: "saved" }, signedIn: true });
    expect(litSlots()).toEqual(["profile"]);
    cleanup();
    forgetStream();
    // A profile reached from someone's opinions page under Saved keeps the
    // root that page's stack began in (`opinions-route.ts`, the chain).
    mountStream({ origin: { kind: "profile", handle: "ada", own: false, from: "opinions:tobias/saved" }, signedIn: true });
    expect(litSlots()).toEqual(["profile"]);
    cleanup();
    forgetStream();
    // Opened from the feed's chip, or by a link: the feed's.
    mountStream({ origin: { kind: "profile", handle: "ada", own: false, from: null }, signedIn: true });
    expect(litSlots()).toEqual(["feed"]);
  });

  // W-REEL-OWN-BACK-NOUN: "Back to your profile from the reader's own"
  // (Reel.md:89), your own reached by its handle too — a feed chip's, a search
  // result's — returning to it in the stack it was opened in, that root lit.
  it("a_stream_from_your_own_profile_reached_by_handle_reads_back_to_your_profile", () => {
    mountStream({
      origin: { kind: "profile", handle: "me", own: true, byHandle: true, from: "search" },
      signedIn: true,
    });
    const disc = screen.getByTestId(byNode("reel.backDisc"));
    expect(disc).toHaveAccessibleName("Back to your profile");
    expect(disc).toHaveAttribute("href", "/u/me?from=search");
    expect(litSlots()).toEqual(["search"]);
  });

  // W-REEL-TAG-ORIGIN: "a stream opened from a tag page lights that same root"
  // (readme.md:4147-4148; TagPage.md:73, "the bar keeps the root the tag page
  // was opened from") — the root the tag page itself stands in, by the chain.
  it.each([
    ["search", "search"],
    ["u:ada/saved", "profile"],
    ["feed", "feed"],
    [null, "feed"],
  ])("a_stream_from_a_tag_page_opened_from_%s_lights_%s", (from, root) => {
    mountStream({ origin: { kind: "tag", name: "coast", from }, signedIn: true });
    expect(litSlots()).toEqual([root]);
  });
});

// W-REEL-TAG-ORIGIN: "Back to with the tag's name from a tag page" (Reel.md:115;
// ReelSensitive.md:49), the blessed `Back to #<thattag>` (seam 511, G2), and
// "the stream closes onto where it was opened" (Reel.md:113): the tag's page,
// opened with the origin it was itself opened with.
describe("the way back to a tag page", () => {
  it("back_from_a_tag_pages_stream_reads_back_to_the_tag_and_returns_to_its_page", () => {
    mountStream({ origin: { kind: "tag", name: "coast", from: "search" } });
    const disc = screen.getByTestId(byNode("reel.backDisc"));
    expect(disc).toHaveAccessibleName("Back to #coast");
    expect(disc).toHaveAttribute("href", "/topics/coast?from=search");
  });

  it("back_from_a_cold_tag_pages_stream_returns_to_the_page_opened_cold", () => {
    mountStream({ origin: { kind: "tag", name: "coast", from: null } });
    const disc = screen.getByTestId(byNode("reel.backDisc"));
    expect(disc).toHaveAccessibleName("Back to #coast");
    expect(disc).toHaveAttribute("href", "/topics/coast");
  });
});

// W-STREAM-DOOR-ROOT: the stream's own doors — its author's profile and its
// score's detail — carry the list the stream narrowed after the clip
// (`streamFrom`), so what they open keeps that list's root lit, never Feed by
// default, and still reads `Back to the stream` (Reel.md:83; readme §13).
describe("the doors out of the stream keep its origin's root", () => {
  const author = () => screen.getByTestId(byNode("reel.rail.author"));
  const score = () => screen.getByTestId(byNode("reel.rail.score"));

  it.each([
    [{ kind: "feed" } as StreamOrigin, "stream%3Ap1"],
    [{ kind: "saved" } as StreamOrigin, "stream%3Ap1%2Fsaved"],
    [{ kind: "history" } as StreamOrigin, "stream%3Ap1%2Fhistory"],
    [{ kind: "profile", handle: "me", own: true } as StreamOrigin, "stream%3Ap1%2Fprofile"],
    [{ kind: "profile", handle: "ada", own: false, from: "search" } as StreamOrigin, "stream%3Ap1%2Fu%3Aada%2Fsearch"],
    [{ kind: "tag", name: "coast", from: "search" } as StreamOrigin, "stream%3Ap1%2Ftag%3Acoast%2Fsearch"],
  ])("the_doors_from_a_stream_over_%o_carry_its_origin", (origin, token) => {
    holdRanking(null, answerOf({ p1: 7.4 }), "viewer");
    mountStream({ origin, signedIn: true });
    expect(author()).toHaveAttribute("href", `/u/mira?from=${token}`);
    expect(score()).toHaveAttribute("href", `/trace/p1?from=${token}&kind=post`);
    expect(backFor(decodeURIComponent(token))).toEqual({ href: "/reel/p1", label: "Back to the stream" });
  });
});

describe("the exits (Reel.md:79-83)", () => {
  const backDisc = () => screen.getByTestId(byNode("reel.backDisc"));
  beforeEach(() => resetSeenQueueForTests());

  it("back_from_the_stream_closes_on_the_feed_it_narrowed", () => {
    mountStream();
    expect(backDisc()).toHaveAttribute("href", "/feed");
    expect(backDisc()).toHaveAccessibleName("Back to feed");
  });

  it("back_from_a_history_stream_reads_back_to_history", () => {
    mountStream({ origin: { kind: "history" } });
    expect(backDisc()).toHaveAttribute("href", "/history");
    expect(backDisc()).toHaveAccessibleName("Back to History");
  });

  it("the_feed_slot_leaves_the_stream_for_the_feed", () => {
    mountStream({ origin: { kind: "history" } });
    expect(screen.getByTestId(byNode("reel.bottomBar.feedSlot"))).toHaveAttribute("href", "/feed");
  });

  it("a_deep_linked_reel_back_returns_the_prior_state — a return into a held stream stands on its clip", () => {
    openStream({ origin: { kind: "history" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p1" });
    renderWithProviders(<ReelView postId="p2" />, { stanceData: createStubStanceData() });
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p2");
    expect(backDisc()).toHaveAccessibleName("Back to History");
  });

  it("a_cold_reel_link_back_lands_on_feed", async () => {
    server.use(
      gqlLink.query("Feed", () =>
        HttpResponse.json({
          data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("p9") }] } },
        }),
      ),
    );
    renderWithProviders(<ReelView postId="p9" />, { stanceData: createStubStanceData() });
    expect(await screen.findByTestId(byNode("reel.backDisc"))).toHaveAttribute("href", "/feed");
  });

  it("a_cold_reel_link_lights_feed — an arrival with no origin lights the content's home root (BottomNav.prompt.md)", async () => {
    server.use(
      gqlLink.query("Feed", () =>
        HttpResponse.json({
          data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("p9") }] } },
        }),
      ),
    );
    renderWithProviders(<ReelView postId="p9" />, { stanceData: createStubStanceData() });
    await screen.findByTestId(byNode("reel.backDisc"));
    expect(litSlots()).toEqual(["feed"]);
  });

  // Reel.md:271 (jakob 2026-12-17): the stream the app is reopened on, whose
  // clip's read fails, opens on that clip's place with reel.stage.retry on the
  // stream's black; never the post's page, never closing onto its door.
  it("reel_md_271_a_reopened_stream_whose_read_fails_stands_retry_and_retry_reads_again", async () => {
    let fail = true;
    server.use(
      gqlLink.query("Feed", () =>
        fail
          ? HttpResponse.error()
          : HttpResponse.json({
              data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("p9") }] } },
            }),
      ),
    );
    renderWithProviders(<ReelView postId="p9" door={{ from: "notifications", comment: null, reply: false, published: false, edited: false }} />, {
      stanceData: createStubStanceData(),
    });
    const retry = await screen.findByTestId(byNode("reel.stage.retry"));
    expect(retry).toHaveTextContent("Retry");
    expect(retry).toHaveAttribute("data-testid-key", "unloaded-bare");
    expect(screen.getByTestId("reel-ground")).toContainElement(retry);
    expect(replace).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByTestId(byNode("reel.backDisc"))).toHaveAccessibleName("Back to Notifications");
    expect(screen.queryByTestId(byNode("reel.stage.retry"))).toBeNull();
  });

  it("a cold link to a post that is no stream clip opens the post", async () => {
    server.use(
      gqlLink.query("Feed", () =>
        HttpResponse.json({
          data: {
            feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("w1", "16:9") }] },
          },
        }),
      ),
    );
    renderWithProviders(<ReelView postId="w1" />, { stanceData: createStubStanceData() });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/posts/w1"));
  });

  it("reel_md_179_back_from_the_trace_the_same_clip_plays_on_from_its_frame", async () => {
    const { unmount } = mountStream();
    await onScreen();
    clip().currentTime = 6;
    // The trace's navigation swaps the stream out; its back arrow returns.
    unmount();
    renderWithProviders(<ReelView postId="p1" />);
    await onScreen();
    expect(clip().currentTime).toBe(6);
    expect(clip().paused).toBe(false);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });
});

describe("the veiled stream (ReelSensitive.md)", () => {
  const sensitiveRows = () => [reelPost("s1", "9:16", SENSITIVE), reelPost("p2")];

  it("a_sensitive_clip_reached_by_swipe_stands_veiled_and_silent (ReelSensitive.md:3)", async () => {
    mountStream({ rows: [reelPost("p1"), reelPost("s1", "9:16", SENSITIVE)] });
    swipe(-200);
    await onScreen();
    expect(clip().paused).toBe(true);
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toHaveAccessibleName(
      "Sensitive — tap to view. The author's warning",
    );
  });

  it("a_veiled_clip_shows_no_sound_disc_and_no_seek_line (ReelSensitive.md:5, :9)", async () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    await onScreen();
    expect(screen.queryByTestId(byNode("reel.soundDisc"))).toBeNull();
    expect(screen.queryByTestId(byNode("reel.playDisc"))).toBeNull();
    expect(screen.queryByRole("slider", { name: "Seek" })).toBeNull();
  });

  it("the_caption_description_veils_and_the_title_stays_readable (ReelSensitive.md:11)", () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    expect(screen.getByTestId(byNode("reel.caption.handle"))).toHaveTextContent("@mira");
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip s1");
    const description = screen.getByTestId(byNode("reel.caption.description"));
    expect(description.parentElement).toHaveAttribute("aria-hidden", "true");
    expect(description.parentElement).toHaveStyle({ filter: "blur(6px)" });
    expect(screen.getByTestId(byNode("reel.caption.show"))).toHaveTextContent(SHOW);
  });

  it("the_rail_stays_live_over_the_veil, its score wearing every face (ReelSensitive.md:13, :15)", () => {
    holdRanking(null, answerOf({ s1: 2.5 }), "viewer");
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    expect(screen.getByTestId(byNode("reel.rail.stance.anchor"))).toBeEnabled();
    expect(screen.getByTestId(byNode("reel.rail.comments"))).toBeEnabled();
    expect(screen.getByTestId(byNode("reel.rail.score.value"))).toHaveTextContent("2.50");
  });

  it("either_veil_face_reveals_clip_and_caption_and_it_plays (ReelSensitive.md:17, :19)", async () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.caption.show")));
    expect(screen.queryByTestId(byNode("reel.stage.veil"))).toBeNull();
    expect(screen.getByTestId(byNode("reel.caption.description")).parentElement).not.toHaveAttribute("aria-hidden");
    await onScreen();
    expect(clip().paused).toBe(false);
  });

  it("the veil's face reveals both too", async () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.stage.veil")));
    expect(screen.queryByTestId(byNode("reel.caption.show"))).toBeNull();
    await onScreen();
    expect(clip().paused).toBe(false);
  });

  // ShowSensitiveConfirm.md: the window is the same over the stream's veil.
  it.each(["reel.stage.veil", "reel.caption.show"])(
    "a member's tap on %s asks first, and Show reveals clip and caption",
    async (face) => {
      mountStream({ rows: sensitiveRows(), startId: "s1", signedIn: true, gated: true });
      await onScreen();
      fireEvent.click(screen.getByTestId(byNode(face)));
      expect(screen.getByTestId(byNode("feed.dialog.title"))).toHaveTextContent("Show sensitive content?");
      expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(byNode("feed.dialog.show")));
      expect(screen.queryByTestId(byNode("reel.stage.veil"))).toBeNull();
      expect(screen.queryByTestId(byNode("reel.caption.show"))).toBeNull();
    },
  );

  it("a guest's tap on the stream's veil asks to join and reveals nothing (GuestGate.md)", async () => {
    mountStream({ rows: sensitiveRows(), startId: "s1", gated: true });
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.stage.veil")));
    // The bar keeps its own ask mounted and closed; one ask stands open.
    const asks = screen.getAllByTestId("join-prompt") as HTMLDialogElement[];
    expect(asks.filter((ask) => ask.open)).toHaveLength(1);
    expect(screen.queryByTestId(byNode("feed.dialog"))).toBeNull();
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
  });

  it("a_suppressed_reveal_stands_paused_with_the_play_disc (ReelSensitive.md:21)", async () => {
    suppressesAutoplay({ reducedMotion: true });
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    await onScreen();
    fireEvent.click(screen.getByTestId(byNode("reel.stage.veil")));
    await onScreen();
    expect(clip().paused).toBe(true);
    expect(screen.getByTestId(byNode("reel.playDisc"))).toBeInTheDocument();
  });

  it("a_swipe_past_a_veiled_clip_leaves_it_veiled (ReelSensitive.md:23)", () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    swipe(-200);
    swipe(200);
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
  });

  it("a_reveal_holds_for_the_session (ReelSensitive.md:29)", () => {
    const { unmount } = mountStream({ rows: sensitiveRows(), startId: "s1" });
    fireEvent.click(screen.getByTestId(byNode("reel.stage.veil")));
    unmount();
    forgetStream();
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    expect(screen.queryByTestId(byNode("reel.stage.veil"))).toBeNull();
  });

  it("reel_sensitive_md_the_veiled_score_door_opens_the_trace_and_never_unveils", () => {
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    expect(screen.getByTestId(byNode("reel.rail.score"))).toHaveAttribute("href", "/trace/s1?from=stream%3As1&kind=post");
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
  });

  it("unveil_preference_on_never_veils_the_stream (settings B5)", async () => {
    setAccountFilterLevel(UNVEIL_LEVEL);
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    expect(screen.queryByTestId(byNode("reel.stage.veil"))).toBeNull();
    await onScreen();
    expect(clip().paused).toBe(false);
  });

  it("rotation_over_a_veiled_clip_opens_nothing_until_the_unveil (the veiled-rotation law)", async () => {
    turnsTheScreen("portrait-primary");
    mountStream({ rows: sensitiveRows(), startId: "s1" });
    await onScreen();
    act(() => turnsTheScreen("landscape-primary"));
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
  });

  it("the veil's face is a leaf inside reel.stage, beside the clip it hides (nodes.json reel.stage.veil)", () => {
    mountStream({ rows: [reelPost("s1", "9:16", SENSITIVE)], startId: "s1" });
    const stageNode = screen.getByTestId(byNode("reel.stage"));
    const veil = screen.getByTestId(byNode("reel.stage.veil"));
    expect(stageNode).toContainElement(veil);
    // Only the clip beneath is hidden from assistive tech, never the veil's control.
    expect(stageNode).not.toHaveAttribute("aria-hidden");
    expect(screen.getByRole("button", { name: /^Sensitive — tap to view/ })).toBe(veil);
    expect(clip().closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("the platform's verdict names its own source on the face", () => {
    mountStream({ rows: [reelPost("s1", "9:16", VERDICT)], startId: "s1" });
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toHaveTextContent("The platform's verdict");
  });

  it("the stream's media face reads the source and the author's reason after it (ReelSensitive.md:9; round 26)", () => {
    mountStream({ rows: [reelPost("s1", "9:16", { ...SENSITIVE, sensitiveReason: "One rubbing includes a dead seabird." })], startId: "s1" });
    const veil = screen.getByTestId(byNode("reel.stage.veil"));
    expect(veil).toHaveTextContent("The author's warning — One rubbing includes a dead seabird.");
    expect(veil).toHaveAccessibleName("Sensitive — tap to view. The author's warning — One rubbing includes a dead seabird.");
  });

  it("an author's own mark names the author's warning, though moderationStatus reads SENSITIVE with it (#336 defect)", () => {
    mountStream({ rows: [reelPost("s1", "9:16", SENSITIVE)], startId: "s1" });
    const veil = screen.getByTestId(byNode("reel.stage.veil"));
    expect(veil).toHaveTextContent("The author's warning");
    expect(veil).not.toHaveTextContent("The platform's verdict");
  });
});

describe("the rail over History's rows (PR-40)", () => {
  it("a_rail_opened_from_history_wears_the_history_cards_looked_up_figure (Reel.md:23; History.md:29)", () => {
    // History's card looks its figure up in the reader's last feed fetch, and
    // the rail over History's rows wears that same figure.
    holdRanking(null, answerOf({ p2: 4.25 }), "viewer");
    mountStream({ origin: { kind: "history" }, startId: "p2" });
    expect(screen.getByTestId(byNode("reel.rail.score.value"))).toHaveTextContent("4.25");
  });
});

// THE STREAM'S ⋮ AND THE MENU IT RAISES (behavior/ReelMenu.md on main;
// Reel.md:27-31; jakob 2026-11-30, question 29.4-29.5, placed by round 73's
// ReelMenu.md; the round's reading "no Share row at any width").
describe("the stream's menu (ReelMenu.md)", () => {
  const SOL = {
    __typename: "User",
    id: "u-sol",
    handle: "sol",
    displayName: { __typename: "ModeratedText", value: "Sol Arden" },
    avatar: null,
  };
  const OWN = { ...SOL, id: "u1", handle: "me", displayName: { __typename: "ModeratedText", value: "Me" } };
  const by = (id: string, author: typeof SOL) => reelPost(id, "9:16", { author });

  const menuButton = () => screen.getByTestId(byNode("reel.rail.menu"));
  const sheet = () => {
    const open = screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open);
    if (open === undefined) throw new Error("no reel.menuSheet stands open");
    return open as HTMLDialogElement;
  };
  const rows = () => within(sheet()).getAllByRole("button").map((row) => row.textContent);
  const openMenu = () => fireEvent.click(menuButton());
  const snack = () => screen.getByTestId(byNode("reel.snackbar"));
  const onScreenId = () => window.location.pathname;

  let hides: HiddenLog;
  let marks: BookmarkLog;
  beforeEach(() => {
    hides = hiddenLog();
    marks = bookmarkLog();
    server.use(...hiddenHandlers(hides), ...bookmarkHandlers(marks));
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>).share;
    resizeTo(1024);
  });

  /** The viewport's width, as `useNarrowShare` reads it. */
  function resizeTo(width: number) {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    window.dispatchEvent(new Event("resize"));
  }

  it("the_rails_lowest_item_is_the_posts_menu_named_more_on_this_post (Reel.md:27-29)", () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn(() => Promise.resolve()) });
    mountStream();
    const items = [...rail().children];
    expect(items.at(-1)).toBe(menuButton());
    expect(menuButton()).toHaveAccessibleName("More on this post");
    expect(items[4]).toHaveAccessibleName(/^Feed score/);
  });

  it("someone_elses_clip_reads_the_readers_post_menu_with_report_at_the_tail (ReelMenu.md:7)", async () => {
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(rows()).toEqual([
      "Save",
      "Cite in a new post",
      "Hide @mira",
      "Cited by",
      "Opinions on this",
      "License terms",
      "Report",
    ]);
    for (const row of ["save", "cite", "hide", "citedBy", "opinions", "license", "report"]) {
      expect(within(sheet()).getByTestId(`reel.menuSheet.${row}`)).toBeInTheDocument();
    }
  });

  it("the_readers_own_clip_reads_the_own_post_menu_with_no_hide_and_no_report (ReelMenu.md:9)", async () => {
    mountStream({ signedIn: true, rows: [by("p1", OWN)] });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(rows()).toEqual([
      "Save",
      "Cite in a new post",
      "Edit",
      "Mark as sensitive",
      "Remove",
      "Cited by",
      "Opinions on this",
      "License terms",
    ]);
  });

  it("a_guest_reads_the_readers_rows_too", async () => {
    mountStream({ signedIn: false });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(rows()).toEqual([
      "Save",
      "Cite in a new post",
      "Hide @mira",
      "Cited by",
      "Opinions on this",
      "License terms",
      "Report",
    ]);
  });

  // Round 73's reading, written as law: the rail keeps the share at every
  // width, so the narrow phone's fold (PR #794) never reaches this menu.
  it("the_menu_carries_no_share_row_at_any_width, the rail keeping it", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn(() => Promise.resolve()) });
    resizeTo(320);
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(rows()).not.toContain("Share");
    expect(screen.getByTestId(byNode("reel.rail.share"))).toBeInTheDocument();
  });

  it("the_sheet_pauses_the_clip_and_closing_it_plays_on_from_where_it_paused (ReelMenu.md:3-5)", async () => {
    mountStream({ signedIn: true });
    await onScreen();
    clip().currentTime = 4;
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(clip().paused).toBe(true);
    // The stream stands beneath it: the clip, the rail and the caption.
    expect(clip()).toBeInTheDocument();
    expect(rail()).toBeInTheDocument();
    expect(caption()).toBeInTheDocument();
    // ReelMenu.md:43 — the scrim (a press on the dialog itself is a press on
    // its backdrop) closes it and the stream stands as it was.
    const open = sheet();
    fireEvent.click(open);
    await waitFor(() => expect(open.open).toBe(false));
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(4);
    expect(onScreenId()).toBe("/reel/p1");
  });

  it("save_keeps_the_post_closes_the_sheet_and_says_saved; unsave_offers_undo (ReelMenu.md:15-17)", async () => {
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    const open = sheet();
    fireEvent.click(within(open).getByTestId("reel.menuSheet.save"));
    await waitFor(() => expect(open.open).toBe(false));
    expect(snack()).toHaveTextContent("Saved.");
    await waitFor(() => expect(marks.sets.map((set) => set.node)).toEqual(["p1"]));
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    expect(within(sheet()).getByTestId("reel.menuSheet.save")).toHaveTextContent("Unsave");
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.save"));
    expect(snack()).toHaveTextContent("Removed from Saved.");
    expect(within(snack()).getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("cite_opens_the_post_wizard_with_the_post_riding_along (ReelMenu.md:19)", async () => {
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.cite"));
    expect(push).toHaveBeenCalledWith("/compose?reference=p1");
  });

  it("an_applicants_cite_says_post_once_in_and_opens_no_wizard (ReelMenu.md:41)", async () => {
    openStream({ origin: { kind: "feed" }, rows: [reelPost("p1")], startId: "p1" });
    renderWithProviders(<ReelView postId="p1" />, {
      store: signedInStore(),
      reader: "APPLICANT",
      stanceData: createStubStanceData(),
    });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.cite"));
    expect(snack()).toHaveTextContent("You can post once you're in.");
    expect(push).not.toHaveBeenCalled();
  });

  // Reel.md:235, :201 (round 87, jakob 2026-12-11): an applicant's tap on the
  // face is told on reel.snackbar — the light bar inside the stream's dark
  // scope in both themes — never on the shell's carried snackbar, whose bar
  // stands outside that scope and so wore the light theme's dark ground.
  it("an_applicants_face_is_told_on_the_streams_own_snackbar_inside_its_dark_scope (Reel.md:235)", async () => {
    resetCarriedSnackbarForTests();
    openStream({ origin: { kind: "feed" }, rows: [reelPost("p1")], startId: "p1" });
    renderWithProviders(
      <>
        <ReelView postId="p1" />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), reader: "APPLICANT", stanceData: createStubStanceData() },
    );
    fireEvent.click(await screen.findByTestId(byNode("reel.rail.stance.anchor")));
    expect(await screen.findByTestId(byNode("reel.snackbar"))).toHaveTextContent(
      "You can give your opinion once you're in.",
    );
    expect(snack().closest('[data-theme="dark"]')).toBe(screen.getByTestId("reel-ground"));
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
  });

  // Reel.md:201 (seam 659): any line standing over the stream is the stream's
  // bar, so an applicant's New post in the bottom bar is told on reel.snackbar
  // inside the dark scope too, never on the shell's carried snackbar.
  it("an_applicants_new_post_in_the_bar_is_told_on_the_streams_own_snackbar (Reel.md:151)", async () => {
    resetCarriedSnackbarForTests();
    openStream({ origin: { kind: "feed" }, rows: [reelPost("p1")], startId: "p1" });
    renderWithProviders(
      <>
        <ReelView postId="p1" />
        <CarriedSnackbar />
      </>,
      { store: signedInStore(), reader: "APPLICANT", stanceData: createStubStanceData() },
    );
    fireEvent.click(await screen.findByTestId(byNode("reel.bottomBar.composeSlot")));
    expect(await screen.findByTestId(byNode("reel.snackbar"))).toHaveTextContent("You can post once you're in.");
    expect(snack().closest('[data-theme="dark"]')).toBe(screen.getByTestId("reel-ground"));
    expect(screen.queryByTestId("carried-snackbar")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(["save", "cite", "hide", "report"])(
    "a_guests_%s_opens_the_guest_gate_and_sends_nothing (ReelMenu.md:39)",
    async (row) => {
      mountStream({ signedIn: false });
      openMenu();
      await waitFor(() => expect(sheet().open).toBe(true));
      fireEvent.click(within(sheet()).getByTestId(`reel.menuSheet.${row}`));
      await waitFor(() =>
        expect(screen.getAllByTestId("join-prompt").some((prompt) => prompt.hasAttribute("open"))).toBe(true),
      );
      expect(push).not.toHaveBeenCalled();
      expect(hides.hides).toEqual([]);
      expect(marks.sets).toEqual([]);
    },
  );

  it("a_guests_license_terms_open_the_terms_never_the_gate (ReelMenu.md:39, :27)", async () => {
    mountStream({ signedIn: false });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.license"));
    expect(await screen.findByTestId("reel-menu-license-sheet")).toBeInTheDocument();
    expect(screen.queryAllByTestId("join-prompt").some((prompt) => prompt.hasAttribute("open"))).toBe(false);
  });

  it("report_rises_the_confirm_over_the_stream_and_sends_nothing_until_its_commit (ReelMenu.md:29)", async () => {
    const sent: string[] = [];
    server.use(
      gqlLink.mutation("SendReport", ({ variables }) => {
        sent.push(variables.target as string);
        return HttpResponse.json({
          data: { sendReport: { __typename: "SendReportPayload", ok: true, userErrors: [] } },
        });
      }),
    );
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    const open = sheet();
    fireEvent.click(within(open).getByTestId("reel.menuSheet.report"));
    await waitFor(() => expect(open.open).toBe(false));
    const confirm = await screen.findByTestId("reel-menu-report-sheet");
    expect(confirm).toHaveTextContent("Report this post?");
    expect(sent).toEqual([]);
    expect(screen.getByTestId("reel-ground")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reel-menu-report-sheet-report"));
    await waitFor(() => expect(sent).toEqual(["p1"]));
  });

  it("edit_and_mark_as_sensitive_open_the_posts_edit (ReelMenu.md:31)", async () => {
    mountStream({ signedIn: true, rows: [by("p1", OWN)] });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.edit"));
    expect(push).toHaveBeenLastCalledWith("/compose?post=p1&from=stream%3Ap1");
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.markSensitive"));
    expect(push).toHaveBeenLastCalledWith("/compose?post=p1&from=stream%3Ap1");
  });

  it("cited_by_and_opinions_rise_their_sheets_over_the_stream (ReelMenu.md:21-23)", async () => {
    mountStream({ signedIn: true });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.citedBy"));
    expect(await screen.findByTestId("postDetail.citedBySheet")).toBeInTheDocument();
    expect(screen.getByTestId("reel-ground")).toBeInTheDocument();
  });

  // design/readme.md, the post detail's origin table; Reel.md:111: a post opened
  // from a sheet raised over the stream reads `Back to the stream`.
  it("a_post_opened_through_the_menus_cited_by_names_the_stream", async () => {
    server.use(citingRecords([citingRecord("sol", { kind: "post", id: "p9", title: "A reply" }, 0.3, 0.3)]));
    mountStream({ signedIn: true, origin: { kind: "saved" } });
    openMenu();
    await waitFor(() => expect(sheet().open).toBe(true));
    fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.citedBy"));
    const row = await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"));
    expect(row.closest("a") ?? row).toHaveAttribute("href", "/posts/p9?from=stream%3Ap1%2Fsaved");
  });

  describe("hide (ReelMenu.md:33; jakob 2026-11-30, 29.4)", () => {
    const mixed = () => [reelPost("p1"), by("p2", SOL), reelPost("p3"), by("p4", SOL)];

    async function hideFromMenu() {
      openMenu();
      await waitFor(() => expect(sheet().open).toBe(true));
      const open = sheet();
      fireEvent.click(within(open).getByTestId("reel.menuSheet.hide"));
      await waitFor(() => expect(open.open).toBe(false));
    }

    it("their_clips_leave_at_once_the_next_takes_the_screen_and_the_snackbar_offers_undo_with_no_confirm", async () => {
      mountStream({ signedIn: true, rows: mixed(), startId: "p1" });
      await waitFor(() => expect(hides.reads).toBeGreaterThan(0));
      await hideFromMenu();
      await waitFor(() => expect(onScreenId()).toBe("/reel/p2"));
      expect(snack()).toHaveTextContent("@mira is hidden.");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(hides.hides.map((hide) => hide.actor)).toEqual(["u-mira"]);
      // Her later clip is gone too: the next swipe lands on Sol's.
      swipe(-120);
      expect(onScreenId()).toBe("/reel/p4");
    });

    it("undo_puts_the_clips_back_in_their_places_and_the_screen_stays_on_its_clip", async () => {
      mountStream({ signedIn: true, rows: mixed(), startId: "p1" });
      await waitFor(() => expect(hides.reads).toBeGreaterThan(0));
      await hideFromMenu();
      await waitFor(() => expect(onScreenId()).toBe("/reel/p2"));
      fireEvent.click(within(snack()).getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(hides.unhides).toEqual(["u-mira"]));
      expect(onScreenId()).toBe("/reel/p2");
      // In their places: p3 stands after p2 again, p1 before it.
      swipe(-120);
      expect(onScreenId()).toBe("/reel/p3");
      swipe(120);
      swipe(120);
      expect(onScreenId()).toBe("/reel/p1");
    });

    it("a_hidden_last_clip_hands_the_screen_to_the_one_before_with_thats_the_last_clip_here", async () => {
      mountStream({ signedIn: true, rows: [by("p2", SOL), reelPost("p3")], startId: "p3" });
      await waitFor(() => expect(hides.reads).toBeGreaterThan(0));
      await hideFromMenu();
      await waitFor(() => expect(onScreenId()).toBe("/reel/p2"));
      expect(screen.getByTestId(byNode("reel.caption.notice"))).toHaveTextContent(LAST_CLIP_HERE);
      expect(snack()).toHaveTextContent("@mira is hidden.");
    });

    it("every_clip_theirs_the_stream_stays_reading_nothing_here_yet_with_undo_and_the_back_disc", async () => {
      mountStream({
        signedIn: true,
        rows: [reelPost("p1"), reelPost("p3")],
        startId: "p3",
        origin: { kind: "profile", handle: "mira", own: false },
      });
      await waitFor(() => expect(hides.reads).toBeGreaterThan(0));
      await hideFromMenu();
      const empty = await screen.findByTestId(byNode("reel.stage.empty"));
      expect(screen.getByTestId(byNode("reel.stage.empty.title"))).toHaveTextContent(NOTHING_HERE_YET);
      expect(screen.getByTestId(byNode("reel.stage"))).toContainElement(empty);
      expect(snack()).toHaveTextContent("@mira is hidden.");
      expect(within(snack()).getByRole("button", { name: "Undo" })).toBeInTheDocument();
      expect(screen.getByTestId(byNode("reel.backDisc"))).toHaveAccessibleName("Back to the profile");
      for (const gone of ["reel.rail", "reel.caption", "reel.soundDisc", "reel.seekLine"]) {
        expect(screen.queryByTestId(byNode(gone))).toBeNull();
      }
      expect(push).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
      // Undo stands the stream as it was held before the hide, on its clip
      // (which clip stands here is open with jakob — backlog 324).
      fireEvent.click(within(snack()).getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(screen.queryByTestId(byNode("reel.stage.empty"))).toBeNull());
      expect(onScreenId()).toBe("/reel/p3");
    });
  });

  describe("a removal (ReelMenu.md:37; jakob 2026-11-30, 29.5)", () => {
    it("the_own_removal_taken_stands_the_mark_on_the_stage_and_the_stream_stays_on_it", async () => {
      const at = new Date(Date.now() - 60_000).toISOString();
      const removals: string[] = [];
      server.use(
        gqlLink.mutation("RemoveContent", ({ variables }) => {
          removals.push(variables.record as string);
          return HttpResponse.json({
            data: { removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] } },
          });
        }),
        gqlLink.query("PostRemoval", ({ variables }) =>
          HttpResponse.json({
            data: {
              post: { __typename: "Post", id: variables.id, removal: { __typename: "Removal", at, by: "AUTHOR" } },
            },
          }),
        ),
      );
      mountStream({ signedIn: true, rows: [by("p1", OWN), reelPost("p2")], startId: "p1" });
      openMenu();
      await waitFor(() => expect(sheet().open).toBe(true));
      fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.remove"));
      fireEvent.click(await screen.findByTestId("reel-menu-remove-confirm-remove"));
      const mark = await screen.findByTestId(byNode("reel.stage.removalMark"));
      expect(removals).toEqual(["rec-p1"]);
      expect(mark).toHaveTextContent("Removed by its author");
      expect(screen.getByTestId(byNode("reel.stage"))).toContainElement(mark);
      // The stream stays on it; the rail and the handle stay, the clip, the
      // sound disc, the seek line, the title and the words go.
      expect(onScreenId()).toBe("/reel/p1");
      expect(rail()).toBeInTheDocument();
      expect(screen.getByTestId(byNode("reel.caption.handle"))).toBeInTheDocument();
      expect(screen.queryByTestId("reel-clip")).toBeNull();
      expect(screen.queryByTestId(byNode("reel.soundDisc"))).toBeNull();
      expect(screen.queryByTestId(byNode("reel.seekLine"))).toBeNull();
      expect(screen.queryByTestId(byNode("reel.caption.title"))).toBeNull();
      expect(mark.parentElement).toHaveStyle({ left: "16px", right: "76px", top: "50%" });
    });

    // ReelMenu.md (jakob 2026-12-04, question 18; 2026-12-09): the think-twice
    // dialog closed while the removal is out — the clip stands as it was and
    // NEVER a wait word stands on the stream; not through, the error snackbar
    // reads That didn't go through. with Retry, which asks the same removal
    // again; taken, the mark stands.
    it("the_own_removal_closed_on_says_its_failure_on_the_error_snackbar_and_no_wait_word", async () => {
      const at = new Date(Date.now() - 60_000).toISOString();
      const gate: { calls: number; release: (answer: "lost" | "taken") => void } = {
        calls: 0,
        release: () => {},
      };
      let removed = false;
      server.use(
        gqlLink.mutation("RemoveContent", async () => {
          gate.calls += 1;
          const answer = await new Promise<"lost" | "taken">((resolve) => {
            gate.release = resolve;
          });
          if (answer === "lost") return HttpResponse.error();
          removed = true;
          return HttpResponse.json({
            data: { removeContent: { __typename: "RemoveContentPayload", records: [], userErrors: [] } },
          });
        }),
        gqlLink.query("PostRemoval", ({ variables }) =>
          HttpResponse.json({
            data: {
              post: {
                __typename: "Post",
                id: variables.id,
                removal: removed ? { __typename: "Removal", at, by: "AUTHOR" } : null,
              },
            },
          }),
        ),
      );
      mountStream({ signedIn: true, rows: [by("p1", OWN), reelPost("p2")], startId: "p1" });
      openMenu();
      await waitFor(() => expect(sheet().open).toBe(true));
      fireEvent.click(within(sheet()).getByTestId("reel.menuSheet.remove"));
      fireEvent.click(await screen.findByTestId("reel-menu-remove-confirm-remove"));
      await waitFor(() => expect(gate.calls).toBe(1));
      // Close in Keep it's place; the dialog closes and the removal goes on.
      fireEvent.click(screen.getByTestId("reel-menu-remove-confirm-keep"));
      await waitFor(() => expect(screen.queryByTestId("reel-menu-remove-confirm-remove")).toBeNull());
      // While it is out: no wait word anywhere on the stream, the clip as it was.
      expect(screen.queryByText("Removing…")).toBeNull();
      expect(screen.queryByTestId(byNode("reel.snackbar"))).toBeNull();
      expect(clip()).toBeInTheDocument();
      // Not through: the error snackbar, keyed by its board value, its glyph
      // before the words and Retry its action; the clip stands as it was and
      // the rail carries no line.
      gate.release("lost");
      const bar = await screen.findByTestId(byNode("reel.snackbar", "own-remove-failed"));
      expect(screen.getByTestId(byNode("reel.snackbar.message", "own-remove-failed"))).toHaveTextContent(
        "That didn't go through.",
      );
      expect(bar).toContainElement(screen.getByTestId(byNode("reel.snackbar.icon", "own-remove-failed")));
      expect(screen.getByTestId("reel-snackbar-alert-region")).toContainElement(bar);
      expect(rail()).not.toHaveTextContent("That didn't go through.");
      expect(screen.getAllByText("That didn't go through.")).toHaveLength(1);
      expect(screen.queryByTestId(byNode("reel.stage.removalMark"))).toBeNull();
      // Retry asks the same removal again; the snackbar goes and no wait word
      // stands while it is out; taken, the mark stands.
      fireEvent.click(screen.getByTestId(byNode("reel.snackbar.action", "own-remove-failed")));
      await waitFor(() => expect(gate.calls).toBe(2));
      expect(screen.queryByTestId(byNode("reel.snackbar"))).toBeNull();
      expect(screen.queryByText("Removing…")).toBeNull();
      gate.release("taken");
      expect(await screen.findByTestId(byNode("reel.stage.removalMark"))).toHaveTextContent("Removed by its author");
      expect(onScreenId()).toBe("/reel/p1");
    });

    // ReelMenu.md:57 (round 87, jakob 2026-12-10): reel.snackbar carries a
    // removal's failure only for one that failed while the stream was open; a
    // removal that failed elsewhere never rides it when its clip comes on screen.
    it("a_removal_that_failed_before_the_stream_opened_never_rides_its_snackbar", async () => {
      server.use(gqlLink.mutation("RemoveContent", () => HttpResponse.error()));
      function FailedElsewhere() {
        const store = useRemovals();
        const [open, setOpen] = useState(false);
        const entry = store.entry("p1");
        if (open) return <ReelView postId="p1" />;
        return (
          <>
            <button type="button" data-testid="remove-elsewhere" onClick={() => {
              store.start({ kind: "post", node: "p1", record: "rec-p1" }, () => {});
              store.close("p1");
            }} />
            {entry?.phase === "failed" && (
              <button type="button" data-testid="open-stream" onClick={() => setOpen(true)} />
            )}
          </>
        );
      }
      openStream({ origin: { kind: "feed" }, rows: [by("p1", OWN), reelPost("p2")], startId: "p1" });
      renderWithProviders(<FailedElsewhere />, { store: signedInStore(), stanceData: createStubStanceData() });
      fireEvent.click(screen.getByTestId("remove-elsewhere"));
      fireEvent.click(await screen.findByTestId("open-stream"));
      expect(await screen.findByTestId("reel-clip")).toBeInTheDocument();
      await act(async () => {});
      expect(screen.queryByTestId(byNode("reel.snackbar", "own-remove-failed"))).toBeNull();
      expect(screen.queryByText("That didn't go through.")).toBeNull();
    });

    it("a_removal_by_someone_else_already_learned_stands_its_mark_at_once", () => {
      mountStream({
        rows: [reelPost("p1", "9:16", { removal: { __typename: "Removal", at: new Date().toISOString(), by: "MODERATION" } })],
      });
      expect(screen.getByTestId(byNode("reel.stage.removalMark"))).toHaveTextContent("Removed under the platform's rules");
      expect(screen.queryByTestId("reel-clip")).toBeNull();
    });

    it("a_removal_by_cogra_says_cogra_removed_it_under_the_platforms_rules", () => {
      mountStream({
        rows: [reelPost("p1", "9:16", { removal: { __typename: "Removal", at: new Date().toISOString(), by: "PLATFORM" } })],
      });
      expect(screen.getByTestId(byNode("reel.stage.removalMark")).textContent).toBe("Removed under the platform's rulesCoGra removed it.now");
    });
  });
});

describe("the caption's tags line and kept pick (Reel.md:73-91; jakob 2026-12-16, points 5c and 5g)", () => {
  const moderated = (value: string) => ({ __typename: "ModeratedText", value, status: "NORMAL" });
  const tagged = (extra: Record<string, unknown> = {}) =>
    reelPost("p1", "9:16", {
      topics: ["stillwater", "coastroad"].map((name, at) => ({
        __typename: "TopicClaim",
        hashtag: { __typename: "Hashtag", id: `h${at}`, name: moderated(name) },
        relevance: 0.4,
        confidence: 0.9,
        pending: false,
      })),
      referenceCount: 1,
      ...extra,
    });
  const line = () => screen.getByTestId(byNode("reel.caption.tagsLine"));

  it("reel_md_77_the_tags_line_closes_the_caption_under_the_words_and_more", () => {
    const layout = fakeClampLayout(10);
    onTestFinished(() => layout.restore());
    mountStream({ rows: [tagged()] });
    expect(line()).toHaveAccessibleName("Tags and references");
    expect(caption()).toContainElement(line());
    // Under the words and More: the last of the caption's controls.
    const more = screen.getByTestId(byNode("reel.caption.more"));
    expect(more.compareDocumentPosition(line()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const words = screen.getByTestId(byNode("reel.caption.description"));
    expect(words.compareDocumentPosition(line()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("reel_md_79_no_tag_and_no_reference_stands_no_tags_line", () => {
    mountStream();
    expect(screen.queryByTestId(byNode("reel.caption.tagsLine"))).toBeNull();
  });

  it("reel_md_77_the_line_wears_the_media_dress — the count in the caption's white", () => {
    mountStream({ rows: [tagged()] });
    expect(line().style.textShadow).toBe("none");
  });

  it("reel_md_83_a_tap_on_the_tags_line_raises_the_refs_sheet_over_the_stream_and_stops_the_clip", async () => {
    mountStream({ rows: [tagged()] });
    await onScreen();
    fireEvent.click(line());
    await waitFor(() => expect((screen.getByTestId(byNode("postDetail.refsSheet")) as HTMLDialogElement).open).toBe(true));
    expect(clip().paused).toBe(true);
    // The stream stays beneath it.
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
  });

  it("reel_md_87_a_tag_from_the_sheet_over_the_stream_reads_back_to_the_stream", async () => {
    mountStream({ rows: [tagged()] });
    fireEvent.click(line());
    const sheet = await screen.findByTestId(byNode("postDetail.refsSheet"));
    const tag = within(sheet).getAllByRole("link").find((link) => link.getAttribute("href")?.startsWith("/topics/stillwater"));
    expect(tag).toBeDefined();
    const from = new URL(tag!.getAttribute("href")!, "http://x").searchParams.get("from");
    expect(backFor(from)).toEqual({ href: "/reel/p1", label: "Back to the stream" });
  });

  it("reel_sensitive_md_the_tags_line_stays_readable_over_the_veil", () => {
    mountStream({ rows: [tagged(SENSITIVE)] });
    expect(screen.getByTestId(byNode("reel.stage.veil"))).toBeInTheDocument();
    expect(line().closest("[aria-hidden='true']")).toBeNull();
  });

  it("reel_md_71_a_kept_pick_with_the_key_elsewhere_reads_waiting_for_your_key_directly_above_the_title", async () => {
    await keepPick("u1", { kind: "post", id: "p1" }, { pDirected: 0.55, pInterest: 0.2 });
    mountStream({ signedIn: true, stance: createStubStanceData({ keyAbsent: true }) });
    const pending = await screen.findByTestId(byNode("reel.caption.pending"));
    expect(pending).toHaveTextContent("Waiting for your key");
    // Directly above the title: the words column follows it, the title its first line.
    expect(pending.nextElementSibling).toBe(screen.getByTestId("reel-caption-words"));
    expect(screen.getByTestId("reel-caption-words").firstElementChild).toBe(screen.getByTestId(byNode("reel.caption.title")));
    // Never under the rail's face as well (one line for one kept pick).
    expect(within(rail()).queryByText("Waiting for your key")).toBeNull();
  });

  it("reel_md_73_with_the_key_here_and_the_review_unsigned_it_reads_waiting_for_your_review", async () => {
    await keepPick("u1", { kind: "post", id: "p1" }, { pDirected: 0.55, pInterest: 0.2 });
    mountStream({ signedIn: true, stance: createStubStanceData({ keyAbsent: false }) });
    expect(await screen.findByTestId(byNode("reel.caption.pending"))).toHaveTextContent("Waiting for your review");
  });

  it("reel_md_75_no_kept_pick_stands_no_waiting_line", async () => {
    mountStream({ signedIn: true });
    await act(async () => {});
    expect(screen.queryByTestId(byNode("reel.caption.pending"))).toBeNull();
  });
});

describe("an edit begun from the stream's menu (Reel.md, ReelMenu.md; jakob 2026-12-16, point 29)", () => {
  const OWN = { __typename: "User", id: "u1", handle: "me", displayName: { __typename: "ModeratedText", value: "Me" }, avatar: null };
  it("reel_menu_md_the_edit_row_carries_the_stream_so_the_edit_returns_to_it", async () => {
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1", "9:16", { author: OWN }), reelPost("p2")], startId: "p1" });
    renderWithProviders(<ReelView postId="p1" />, { store: signedInStore(), stanceData: createStubStanceData() });
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    const open = () =>
      screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open) as HTMLDialogElement;
    await waitFor(() => expect(open()).toBeDefined());
    fireEvent.click(within(open()).getByTestId(byNode("reel.menuSheet.edit")));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/compose?post=p1&from=stream%3Ap1%2Fsaved"));
  });

  it("reel_md_point_29_the_return_stands_the_same_stream_on_the_clip_the_score_settling", async () => {
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p0"), reelPost("p1"), reelPost("p2")], startId: "p1" });
    // The edit's read left the clip settling in the cache.
    const cache = new InMemoryCache();
    const { unmount } = renderWithProviders(<ReelView postId="p1" />, { cache, stanceData: createStubStanceData() });
    unmount();
    const held = heldStream();
    const pending = reelPost("p1", "9:16", { landing: { __typename: "Landing", state: "PENDING" } });
    expect(streamFor("p1", pending)).toBe(held);
    renderWithProviders(<ReelView postId="p1" />, { stanceData: createStubStanceData() });
    // The same stream, the same list, on the clip: no second stream.
    expect(heldStream()).toBe(held);
    expect(held?.snapshot.clips.map((clip) => clip.id)).toEqual(["p0", "p1", "p2"]);
    expect(screen.getByTestId(byNode("reel.backDisc"))).toHaveAccessibleName("Back to Saved");
    expect(screen.getByTestId(byNode("reel.rail.score.settling"))).toBeInTheDocument();
  });
});

describe("the stream menu's counts (ReelMenu.md; jakob 2026-12-16, point 5e)", () => {
  const openSheet = () =>
    screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open) as HTMLDialogElement;

  it("reel_menu_md_the_rows_carry_their_counts_in_the_detail_lines_words", async () => {
    server.use(
      nodeOpinions(Array.from({ length: 6 }, (_, at) => opinionRecord(`h${at}`, 0.2, 0.2))),
      citingRecords([citingRecord("sol", { kind: "post", id: "c1", title: "A reply" }, 0.3, 0.3)]),
    );
    mountStream({ signedIn: true });
    await act(async () => {});
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    await waitFor(() => expect(openSheet()).toBeDefined());
    await waitFor(() =>
      expect(within(openSheet()).getByTestId(byNode("reel.menuSheet.opinions"))).toHaveTextContent("6 opinions on this post"),
    );
    expect(within(openSheet()).getByTestId(byNode("reel.menuSheet.citedBy"))).toHaveTextContent("Cited by 1");
  });

  it("reel_menu_md_at_zero_the_rows_read_as_today (backlog 406, may turn)", async () => {
    server.use(nodeOpinions([]), citingRecords([]));
    mountStream({ signedIn: true });
    await act(async () => {});
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    await waitFor(() => expect(openSheet()).toBeDefined());
    expect(within(openSheet()).getByTestId(byNode("reel.menuSheet.opinions"))).toHaveTextContent("Opinions on this");
    expect(within(openSheet()).getByTestId(byNode("reel.menuSheet.citedBy"))).toHaveTextContent(/^Cited by$/);
  });

  it("one_opinion_reads_1_opinion_on_this_post", () => {
    expect(opinionsLabel(1)).toBe("1 opinion on this post");
    expect(opinionsLabel(null)).toBe("Opinions on this");
    expect(citedByLabel(0)).toBe("Cited by");
  });
});

describe("a door opens the stream on that one clip (Reel.md:5-15, :165-167, :251; jakob 2026-12-16, point 5d)", () => {
  const door = (over: Partial<PostDoor> = {}): PostDoor => ({
    from: null,
    comment: null,
    reply: false,
    published: false,
    edited: false,
    ...over,
  });
  const served = (...posts: ReturnType<typeof reelPost>[]) =>
    gqlLink.query("Feed", () =>
      HttpResponse.json({
        data: {
          feed: {
            __typename: "FeedConnection",
            edges: posts.map((node) => ({ __typename: "FeedEdge", node })),
          },
        },
      }),
    );
  const backDisc = () => screen.getByTestId(byNode("reel.backDisc"));

  it("reel_md_7_247_a_notification_opens_a_stream_of_that_one_clip_named_back_to_notifications", async () => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from: "notifications" })} />, { stanceData: createStubStanceData() });
    expect(await screen.findByTestId(byNode("reel.backDisc"))).toHaveAttribute("href", "/notifications");
    expect(backDisc()).toHaveAccessibleName("Back to Notifications");
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1"]);
  });

  it("reel_md_9_the_one_clip_stream_pages_nowhere", async () => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from: "search" })} />, { stanceData: createStubStanceData() });
    await screen.findByTestId(byNode("reel.backDisc"));
    swipe(-200);
    swipe(200);
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
    expect(backDisc()).toHaveAccessibleName("Back to the search");
  });

  it("reel_md_7_a_door_never_takes_the_held_lists_stream — a clip the feed's stream holds opens alone", async () => {
    openStream({ origin: { kind: "feed" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p2" });
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from: "notifications" })} />, { stanceData: createStubStanceData() });
    await screen.findByTestId(byNode("reel.backDisc"));
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1"]);
  });

  it("reel_md_249_a_door_back_into_the_stream_on_the_same_clip_returns_into_the_held_stream", () => {
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p2" });
    renderWithProviders(<ReelView postId="p1" door={door({ from: "stream:p1/saved", comment: "c1" })} />, {
      stanceData: createStubStanceData(),
    });
    expect(backDisc()).toHaveAccessibleName("Back to Saved");
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1", "p2"]);
  });

  it("reel_md_11_a_comments_up_door_opens_the_one_clip_stream_with_the_thread_up", async () => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from: "history", comment: "c1" })} />, {
      stanceData: createStubStanceData(),
    });
    expect(await screen.findByTestId(byNode("postDetail.threadSheet"))).toBeInTheDocument();
    expect(backDisc()).toHaveAccessibleName("Back to History");
  });

  it("reel_md_13_the_create_landing_reads_its_snackbar_and_counts_no_seeing (reel_md_161_163)", async () => {
    const seen: string[][] = [];
    server.use(
      served(reelPost("p1", "9:16", { landing: { __typename: "Landing", state: "PENDING" } })),
      gqlLink.mutation("MarkSeen", ({ variables }) => {
        seen.push((variables as { input: { ids: string[] } }).input.ids);
        return HttpResponse.json({ data: { markSeen: { __typename: "MarkSeenPayload", ok: true, userErrors: [] } } });
      }),
    );
    renderWithProviders(<ReelView postId="p1" door={door({ published: true })} />, {
      store: signedInStore(),
      stanceData: createStubStanceData(),
    });
    expect(await screen.findByText(SIGNED_STILL_SETTLING)).toBeInTheDocument();
    expect(backDisc()).toHaveAccessibleName("Back to feed");
    await onScreen();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(seen).toEqual([]);
    expect(seenQueue.hasSeen("p1")).toBe(false);
  });

  // Reel.md:147, :149 (design round 89 reel fill, d0a3c5c6c; jakob 2026-12-22,
  // hand test): a post's own view is no list, so it says nothing of a last clip.
  it.each([
    ["the_create_landing", { published: true }],
    ["the_edit_landing", { edited: true }],
    ["a_notifications_door", { from: "notifications" }],
    ["the_posts_shared_link", {}],
  ])("%s_says_nothing_of_a_last_clip, on a return from a page it opened too", async (_name, asked) => {
    server.use(served(reelPost("p1")));
    const view = renderWithProviders(<ReelView postId="p1" door={door(asked)} />, { stanceData: createStubStanceData() });
    expect(await screen.findByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
    expect(screen.queryByTestId(byNode("reel.caption.notice"))).toBeNull();
    view.unmount();

    renderWithProviders(<ReelView postId="p1" />, { stanceData: createStubStanceData() });
    expect(screen.getByTestId(byNode("reel.caption.title"))).toHaveTextContent("Clip p1");
    expect(screen.queryByTestId(byNode("reel.caption.notice"))).toBeNull();
  });

  it("the_new_posts_clip_opened_from_a_list_of_one_says_the_last_clip", async () => {
    server.use(served(reelPost("p1")));
    const view = renderWithProviders(<ReelView postId="p1" door={door({ published: true })} />, {
      stanceData: createStubStanceData(),
    });
    await screen.findByTestId(byNode("reel.backDisc"));
    view.unmount();

    mountStream({ rows: [reelPost("p1")], origin: { kind: "profile", handle: "mira", own: true } });
    expect(screen.getByTestId(byNode("reel.caption.notice"))).toHaveTextContent(LAST_CLIP_HERE);
  });

  // Reel.md:23, :263 (seam 694 point 4): the landing after an edit begun on
  // History's or Saved's own-post menu is the one-clip stream, its back disc
  // naming where the edit began and going there.
  it.each([
    ["history", "Back to History", "/history"],
    ["saved", "Back to Saved", "/saved"],
  ])("reel_md_263_an_edit_begun_on_%s_lands_on_the_one_clip_stream_reading_%s", async (from, label, href) => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from, edited: true })} />, {
      store: signedInStore(),
      stanceData: createStubStanceData(),
    });
    expect(await screen.findByTestId(byNode("reel.backDisc"))).toHaveAccessibleName(label);
    expect(screen.getByTestId(byNode("reel.backDisc"))).toHaveAttribute("href", href);
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1"]);
  });

  it("reel_md_163_the_edit_landing_counts_no_seeing_either", async () => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ edited: true })} />, {
      store: signedInStore(),
      stanceData: createStubStanceData(),
    });
    await screen.findByTestId(byNode("reel.backDisc"));
    await act(async () => {});
    expect(seenQueue.hasSeen("p1")).toBe(false);
    expect(screen.queryByText(SIGNED_STILL_SETTLING)).toBeNull();
  });

  it("reel_md_161_an_ordinary_door_is_a_seeing", async () => {
    server.use(served(reelPost("p1")));
    renderWithProviders(<ReelView postId="p1" door={door({ from: "notifications" })} />, {
      store: signedInStore(),
      stanceData: createStubStanceData(),
    });
    await screen.findByTestId(byNode("reel.backDisc"));
    await act(async () => {});
    expect(seenQueue.hasSeen("p1")).toBe(true);
  });

  it("a_door_whose_post_is_no_stream_clip_hands_its_asks_on_to_the_posts_page", async () => {
    server.use(served(reelPost("w1", "16:9")));
    renderWithProviders(<ReelView postId="w1" door={door({ from: "notifications", comment: "c1" })} />, {
      stanceData: createStubStanceData(),
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/posts/w1?from=notifications&comment=c1"));
  });
});

// Follow-up 4: the menu's count reads EVERY page of the opinions, as the post
// page's count line does (`fetchHeldOpinions` reads all pages, up to its cap).
describe("the stream menu's count over more than one page", () => {
  it("counts the holders across the pages, never the first page's alone", async () => {
    const records = Array.from({ length: 7 }, (_, at) => opinionRecord(`h${at}`, 0.2, 0.2));
    server.use(
      gqlLink.query("NodeOpinions", ({ variables }) => {
        const second = variables.after === "page-2";
        return HttpResponse.json({
          data: {
            node: {
              __typename: "Post",
              id: variables.id,
              incomingRecords: {
                __typename: "RecordConnection",
                edges: (second ? records.slice(3) : records.slice(0, 3)).map((node) => ({ __typename: "RecordEdge", node })),
                pageInfo: { __typename: "PageInfo", hasNextPage: !second, endCursor: second ? null : "page-2" },
              },
            },
          },
        });
      }),
      citingRecords([]),
    );
    mountStream({ signedIn: true });
    await act(async () => {});
    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    const open = () =>
      screen.getAllByTestId("reel.menuSheet").find((dialog) => (dialog as HTMLDialogElement).open) as HTMLDialogElement;
    await waitFor(() => expect(open()).toBeDefined());
    await waitFor(() =>
      expect(within(open()).getByTestId(byNode("reel.menuSheet.opinions"))).toHaveTextContent("7 opinions on this post"),
    );
  });
});

// Restore.md:39 (jakob 2026-12-16): a reply back from the restore begun at its
// seal, for a clip at least as tall as it is wide: the stream holding that clip
// with the thread up and the reply's wizard at its seal.
describe("a reply back from the restore begun at its seal, on the stream", () => {
  afterEach(() => forgetHeldReply());

  it("restore_md_39_the_stream_stands_the_thread_up_with_the_wizard_at_its_seal", async () => {
    holdReplyForRestore("u1", "p1", {
      ...emptyReply({ id: "p1", kind: "post", label: "Clip p1", authorHandle: "mira", authorName: "Mira Voss", avatarUrl: null, snippet: "" }),
      step: "seal",
      words: "Kept across the restore.",
    });
    // A restored key returns to this seal (ReplySealKeyAbsent.md:7): the key
    // is on this browser. The page's default store holds none, so its read
    // landed as key-absent, whose notice takes the footer's place, Back with
    // it (:3), and the press raced that read.
    mountStream({ signedIn: true, identity: fakeIdentityStore({ keyOnDevice: true }) });
    expect(await screen.findByTestId("reply-seal")).toBeInTheDocument();
    // A modal sheet over the wizard would leave it inert: the thread stands under
    // it and rises as the wizard leaves.
    const sheet = screen.getByTestId(byNode("postDetail.threadSheet"));
    expect(sheet).not.toHaveAttribute("open");
    fireEvent.click(screen.getByTestId("reply-back"));
    expect(await screen.findByTestId("reply-words")).toHaveValue("Kept across the restore.");
    // The arrow steps the history back too; its pop is this test's own.
    await waitFor(() => expect(markedDepth(window.history.state, "reply")).toBe(1));
  });

  it("a Back of the browser at that seal is the wizard's and closes no thread", async () => {
    holdReplyForRestore("u1", "p1", {
      ...emptyReply({ id: "p1", kind: "post", label: "Clip p1", authorHandle: "mira", authorName: "Mira Voss", avatarUrl: null, snippet: "" }),
      step: "seal",
      words: "Kept across the restore.",
    });
    mountStream({ signedIn: true, identity: fakeIdentityStore({ keyOnDevice: true }) });
    expect(await screen.findByTestId("reply-seal")).toBeInTheDocument();
    await waitFor(() => expect(markedDepth(window.history.state, "reply")).toBe(2));
    act(() => window.history.back());
    expect(await screen.findByTestId("reply-words")).toHaveValue("Kept across the restore.");
    expect(markedDepth(window.history.state, "reply")).toBe(1);
    fireEvent.click(screen.getByTestId("header-back"));
    fireEvent.click(await screen.findByTestId("reply-discard-confirm-discard"));
    await waitFor(() => expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open"));
  });
});

// ReplySealKeyAbsent.md:7, ProfileUnreachable.md:13: the restored reply stands
// over the stream holding its one clip, and the way back from it is the stream
// the reader left, its thread up as it was.
describe("the restore begun at a reply's seal over the stream", () => {
  afterEach(() => {
    forgetHeldReply();
    forgetThread();
  });

  function heldAtItsSeal() {
    holdReplyForRestore("u1", "p1", {
      ...emptyReply({ id: "p1", kind: "post", label: "Clip p1", authorHandle: "mira", authorName: "Mira Voss", avatarUrl: null, snippet: "" }),
      step: "seal",
      words: "Kept across the restore.",
    });
  }

  it.each([
    [{ kind: "saved" } as StreamOrigin, "comments:p1:p1:stream:p1/saved"],
    [{ kind: "feed" } as StreamOrigin, "comments:p1:p1:stream:p1"],
    // Restored once already: the page leads back to this thread as it is.
    [{ kind: "door", from: "comments:p1:p1:stream:p1/saved" } as StreamOrigin, "comments:p1:p1:stream:p1/saved"],
  ])("returns to the post leading back to the thread over the stream: %o", async (origin, token) => {
    heldAtItsSeal();
    mountStream({ signedIn: true, origin, identity: fakeIdentityStore({ keyOnDevice: false }) });
    fireEvent.click(await screen.findByTestId("reply-restore-key"));
    const address = `/posts/p1?from=${encodeURIComponent(token)}`;
    expect(push).toHaveBeenLastCalledWith(`/restore?from=${encodeURIComponent(address)}`);
  });

  it("the way back stands the thread over the stream it was raised on, its list with it", async () => {
    const plain = { reply: false, published: false, edited: false };
    const cache = new InMemoryCache();
    const arrive = (door: PostDoor) =>
      renderWithProviders(<ReelView postId="p1" door={door} store={fakeIdentityStore({ keyOnDevice: true })} />, {
        store: signedInStore(),
        stanceData: createStubStanceData(),
        cache,
      });
    heldAtItsSeal();
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p1" });
    const list = heldStream();
    const left = renderWithProviders(<ReelView postId="p1" store={fakeIdentityStore({ keyOnDevice: false })} />, {
      store: signedInStore(),
      stanceData: createStubStanceData(),
      cache,
    });
    fireEvent.click(await screen.findByTestId("reply-restore-key"));
    left.unmount();
    forgetHeldReply();

    // The restored reply's stream: its one clip, read as any door's is.
    server.use(
      gqlLink.query("Feed", () =>
        HttpResponse.json({
          data: { feed: { __typename: "FeedConnection", edges: [{ __typename: "FeedEdge", node: reelPost("p1") }] } },
        }),
      ),
    );
    const own = arrive({ ...plain, from: "comments:p1:p1:stream:p1/saved", comment: null });
    const back = await screen.findByTestId(byNode("reel.backDisc"));
    expect(back).toHaveAccessibleName("Back to the comments");
    expect(back).toHaveAttribute("href", `/posts/p1?comment=p1&from=${encodeURIComponent("stream:p1/saved")}`);
    expect(heldStream()).not.toBe(list);
    own.unmount();

    let asked = 0;
    server.use(
      gqlLink.query("CommentParent", () => {
        asked += 1;
        return HttpResponse.json({ data: { comment: null } });
      }),
    );
    arrive({ ...plain, from: "stream:p1/saved", comment: "p1" });
    expect(await screen.findByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");
    expect(heldStream()).toBe(list);
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1", "p2"]);
    expect(screen.getByTestId(byNode("reel.backDisc"))).toHaveAccessibleName("Back to Saved");
    expect(asked).toBe(0);
  });

  // The disc of a reply's own stream leads to the thread over the same clip: the
  // router renders it while the entry it was pressed on is still on screen.
  it("the way back raises the thread the reader had closed on the stream it was pressed on", async () => {
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    window.history.replaceState(null, "", "/reel/p1");
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1")], startId: "p1" });
    const sheet = () => screen.getByTestId<HTMLDialogElement>("postDetail.threadSheet");
    const own = renderWithProviders(<ReelView postId="p1" />, { stanceData: createStubStanceData() });
    fireEvent.click(await screen.findByTestId(byNode("reel.rail.comments")));
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
    act(() => sheet().close());
    await waitFor(() => expect(sheet()).not.toHaveAttribute("open"));
    own.unmount();
    route = `/posts/p1?comment=p1&from=${encodeURIComponent("stream:p1/saved")}`;
    renderWithProviders(
      <ReelView postId="p1" door={{ from: "stream:p1/saved", comment: "p1", reply: false, published: false, edited: false }} />,
      { stanceData: createStubStanceData() },
    );
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
  });

  it("with no thread held it rises at its top, asking for no comment", async () => {
    let asked = 0;
    server.use(
      gqlLink.query("CommentParent", () => {
        asked += 1;
        return HttpResponse.json({ data: { comment: null } });
      }),
    );
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1")], startId: "p1" });
    renderWithProviders(
      <ReelView postId="p1" door={{ from: "stream:p1/saved", comment: "p1", reply: false, published: false, edited: false }} />,
      { store: signedInStore(), stanceData: createStubStanceData() },
    );
    expect(await screen.findByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(asked).toBe(0);
  });
});

// Reel.md (lane F; jakob 2026-12-16): back through one of the thread's own doors,
// postDetail.threadSheet over the stream stands as it was left, its offset and
// every expanded branch, as ReplyEntry.md:43 has it over the post.
describe("the thread over the stream comes back as it was left", () => {
  afterEach(() => forgetThread());

  // GuestGate.md:35, :11.
  it("the_way_back_of_a_guests_ask_over_the_thread_brings_the_thread", async () => {
    mountStream({ signedIn: false });
    fireEvent.click(screen.getByTestId(byNode("reel.rail.comments")));
    await waitFor(() => expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open"));
    tripByTheAsk("/reel/p1", cleanup);
    renderWithProviders(<ReelView postId="p1" />, { stanceData: createStubStanceData() });
    expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");
    historyUnknown();
  });

  // GuestGate.md:35: a thread the reader had closed is not on the screen the ask
  // comes back over, though the address still names its comment.
  it("a_thread_closed_after_its_landing_stays_closed_on_the_way_back_of_a_guests_ask", async () => {
    const address = "/reel/p1?comment=c1&from=stream%3Ap1%2Fsaved";
    onTestFinished(() => {
      historyUnknown();
      window.history.replaceState(null, "", "/");
    });
    window.history.replaceState(null, "", address);
    route = address;
    server.use(
      gqlLink.query("PostComments", () => HttpResponse.json({ data: { post: null } })),
      gqlLink.query("CommentParent", () => HttpResponse.json({ data: { comment: null } })),
    );
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p1" });
    const arrive = () =>
      renderWithProviders(
        <ReelView postId="p1" door={{ from: "stream:p1/saved", comment: "c1", reply: false, published: false, edited: false }} />,
        { stanceData: createStubStanceData() },
      );
    const sheet = () => screen.getByTestId<HTMLDialogElement>("postDetail.threadSheet");
    arrive();
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
    act(() => sheet().close());
    await waitFor(() => expect(sheet()).not.toHaveAttribute("open"));
    tripByTheAsk(address, cleanup);
    arrive();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sheet()).not.toHaveAttribute("open");
    // The clip plays on under no sheet, and its count still raises the thread.
    fireEvent.click(screen.getByTestId(byNode("reel.rail.comments")));
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
  });

  it("the_ask_over_a_thread_that_was_itself_a_return_brings_that_thread_as_it_stood", async () => {
    let threadReads = 0;
    let resolves = 0;
    server.use(
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({ data: { post: null } });
      }),
      gqlLink.query("CommentParent", () => {
        resolves += 1;
        return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1" } } });
      }),
    );
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p1" });
    holdThread({
      reader: null,
      postId: "p1",
      anchor: "c1",
      via: "stream:p1/saved",
      overDetail: false,
      comments: [],
      endCursor: null,
      hasMore: false,
      branches: {},
      door: NO_DOOR,
      readUnder: 0,
      place: { offset: 240, anchorId: null, anchorTop: 0 },
    });
    const arrive = () =>
      renderWithProviders(
        <ReelView
          postId="p1"
          door={{ from: "stream:p1/saved", comment: "c1", reply: false, published: false, edited: false }}
        />,
        { stanceData: createStubStanceData() },
      );
    arrive();
    await waitFor(() => expect(recallThread({ reader: null, postId: "p1", landOn: "c1", from: "stream:p1/saved" })).toBeNull());
    tripByTheAsk("/reel/p1?comment=c1&from=stream%3Ap1%2Fsaved", cleanup);
    arrive();
    expect(screen.getByTestId(byNode("postDetail.threadSheet"))).toHaveAttribute("open");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(threadReads).toBe(0);
    expect(resolves).toBe(0);
    historyUnknown();
  });

  it("reel_md_back_through_a_thread_door_raises_the_thread_as_it_was_left_never_relanded", async () => {
    let resolves = 0;
    let threadReads = 0;
    server.use(
      gqlLink.query("PostComments", () => {
        threadReads += 1;
        return HttpResponse.json({ data: { post: null } });
      }),
      gqlLink.query("CommentParent", () => {
        resolves += 1;
        return HttpResponse.json({ data: { comment: { __typename: "Comment", id: "c1" } } });
      }),
    );
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1"), reelPost("p2")], startId: "p1" });
    holdThread({
      reader: "u1",
      postId: "p1",
      anchor: "c1",
      via: "stream:p1/saved",
      overDetail: false,
      comments: [],
      endCursor: null,
      hasMore: false,
      branches: {},
      door: NO_DOOR,
      readUnder: 0,
      place: { offset: 240, anchorId: null, anchorTop: 0 },
    });
    renderWithProviders(
      <ReelView postId="p1" door={{ from: "stream:p1/saved", comment: "c1", reply: false, published: false, edited: false }} />,
      { store: signedInStore(), stanceData: createStubStanceData() },
    );
    expect(await screen.findByTestId(byNode("postDetail.threadSheet"))).toBeInTheDocument();
    // The held thread is the one that rose: spent, and no landing asked for.
    await waitFor(() => expect(recallThread({ reader: "u1", postId: "p1", landOn: "c1", from: "stream:p1/saved" })).toBeNull());
    expect(resolves).toBe(0);
    // The thread stands as held: never read again from its top.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(threadReads).toBe(0);
    // The same stream it was raised over.
    expect(heldStream()?.snapshot.clips.map((clip) => clip.id)).toEqual(["p1", "p2"]);
  });

  // CitedBy.md:21, on a clip: the row leads through the post's page, which hands
  // the reader on to the stream's door (`stream-door.ts`), here the very address
  // the thread was closed at.
  it("a_citing_comments_row_raises_the_thread_the_reader_had_closed_at_the_same_address", async () => {
    onTestFinished(() => window.history.replaceState(null, "", "/"));
    const asks = { from: "stream:p1/saved", comment: "c1", reply: false, published: false, edited: false };
    const address = streamDoorHref("p1", asks);
    const landings: unknown[] = [];
    server.use(
      gqlLink.query("PostComments", () => HttpResponse.json({ data: { post: null } })),
      gqlLink.query("CommentParent", ({ variables }) => {
        landings.push(variables.id);
        return HttpResponse.json({ data: { comment: null } });
      }),
      citingRecords([citingRecord("bob", { kind: "comment", id: "c1", body: "First!", root: "p1" }, 0.5, 0.5)]),
    );
    openStream({ origin: { kind: "saved" }, rows: [reelPost("p1")], startId: "p1" });
    window.history.replaceState(null, "", address);
    route = address;
    const arrive = () =>
      renderWithProviders(<ReelView postId="p1" door={asks} />, { store: signedInStore(), stanceData: createStubStanceData() });
    const sheet = () => screen.getByTestId<HTMLDialogElement>("postDetail.threadSheet");
    const first = arrive();
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
    await waitFor(() => expect(landings).toEqual(["c1"]));
    act(() => sheet().close());
    await waitFor(() => expect(sheet()).not.toHaveAttribute("open"));

    fireEvent.click(screen.getByTestId(byNode("reel.rail.menu")));
    const menu = screen.getAllByTestId("reel.menuSheet").find((dialog) => dialog.hasAttribute("open"));
    fireEvent.click(within(menu!).getByTestId("reel.menuSheet.citedBy"));
    const row = await screen.findByTestId(byNode("postDetail.citedBySheet.citation", "1"));
    const href = (row.closest("a") ?? row).getAttribute("href")!;
    expect(href).toBe("/posts/p1?comment=c1&from=stream%3Ap1%2Fsaved");
    fireEvent.click(row.closest("a") ?? row);
    first.unmount();
    // The post's page stands at the row's entry and replaces it with the door's:
    // the stream renders for the door while the row's entry is still on screen.
    window.history.pushState(null, "", href);
    arrive();
    await waitFor(() => expect(sheet()).toHaveAttribute("open"));
    await waitFor(() => expect(landings).toEqual(["c1", "c1"]));
  });
});
