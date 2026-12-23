// A CLIP THE DEVICE ITSELF STOPPED (`device-stops.ts`; jakob 2026-12-22), one
// test per sentence of the law and per way the app pauses a clip itself. The
// law: Feed.md:73, FeedCover.md:23, FeedCommentShapes.md:11, ReplyMedia.md:13
// (:15, :19, :21 for the press and the pad), PostDetailVideo.md:45-67. The
// stream's half is `reel-view.test.tsx`'s.
//
// THE DEVICE'S STOP IS THE ELEMENT'S OWN `pause()` HERE, called by the test and
// not by the app: `paused` flips and `pause` fires, which is all a page ever
// hears of one (html.spec.whatwg.org, "internal pause steps").

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  endsClip,
  intersectEach,
  refusesPlay,
  setsPageVisibility,
  suppressesAutoplay,
} from "@/test/media-env";

import { BottomSheet } from "../bottom-sheet";
import { useCoversSurface } from "../covering-layer";
import { DetailClip } from "./detail-clip";
import { isStoppedByDevice } from "./device-stops";
import { MediaGallery } from "./media-gallery";
import { isMuted, resetMuteForTests, setMuted } from "./mute";
import { StageHost } from "./stage-host";
import { resetVideoStageForTests } from "./video-stage";

afterEach(() => {
  resetMuteForTests();
  resetVideoStageForTests();
});

const noop = () => {};
const item = (id: string) => ({
  src: `https://media.example/${id}.mp4`,
  mimeType: "video/mp4",
  poster: null,
  mediaId: id,
});

/** Where a clip stands: its media node, and the form that surface gives it. */
const CARD = { path: "feed.card.media", surface: "full" } as const;
const COMMENT = { path: "feed.commentCard.media", surface: "reading" } as const;
const THREAD = { path: "postDetail.threadSheet.commentCard.media", surface: "reading" } as const;
type Host = typeof CARD | typeof COMMENT | typeof THREAD;

/** One clip on its card, as `PostMedia` draws it. */
function Clip({ id, host }: { id: string; host: Host }) {
  return (
    <div data-testid={id}>
      <MediaGallery items={[item(id)]} surface={host.surface} node={{ path: host.path, key: id }} />
    </div>
  );
}

function PadLayer({ open }: { open: boolean }) {
  useCoversSurface(open, "pause");
  return null;
}

type Raised = { sheet?: boolean; pad?: boolean };

/** A list, the comments sheet over it with its own thread, and the pad over either. */
function Page({
  ids = ["a", "b"],
  host = CARD,
  thread = [],
  raised = {},
  children,
}: {
  ids?: readonly string[];
  host?: Host;
  thread?: readonly string[];
  raised?: Raised;
  children?: ReactNode;
}) {
  return (
    <>
      {children}
      <StageHost>
        {ids.map((id) => (
          <Clip key={id} id={id} host={host} />
        ))}
      </StageHost>
      <BottomSheet open={raised.sheet ?? false} onClose={noop} title="Comments">
        <StageHost>
          {thread.map((id) => (
            <Clip key={id} id={id} host={THREAD} />
          ))}
        </StageHost>
      </BottomSheet>
      <PadLayer open={raised.pad ?? false} />
    </>
  );
}

const video = (id: string) => screen.getByTestId(id).querySelector("video") as HTMLVideoElement;
const playing = (...ids: string[]) => ids.filter((id) => !video(id).paused);
const frame = (ratios: Record<string, number>) =>
  act(() => intersectEach(Object.entries(ratios).map(([id, ratio]) => ({ target: video(id), ratio }))));
const playDisc = (id: string, host: Host = CARD) =>
  within(screen.getByTestId(id)).queryByTestId(`${host.path}.frame.playDisc`);
const soundDisc = (id: string, host: Host = CARD) =>
  within(screen.getByTestId(id)).queryByTestId(`${host.path}.frame.soundDisc`);

/** The device stops the clip: another app's sound, the headphones out. */
const deviceStops = (element: HTMLVideoElement) => act(() => element.pause());
/** The browser resumes it by itself. */
const browserResumes = (element: HTMLVideoElement) =>
  act(() => {
    void element.play();
  });

function expectStopped(id: string, host: Host = CARD) {
  expect(video(id).paused).toBe(true);
  expect(playDisc(id, host)).toBeInTheDocument();
  expect(soundDisc(id, host)).toBeNull();
}

function expectPlaying(id: string, host: Host = CARD) {
  expect(video(id).paused).toBe(false);
  expect(playDisc(id, host)).toBeNull();
  expect(soundDisc(id, host)).toBeInTheDocument();
}

describe("the play disc on a clip the device stopped, autoplay allowed", () => {
  const surfaces: [string, Host][] = [
    ["on a card (FeedCover.md:23, Feed.md:73)", CARD],
    ["on a comment's card (FeedCommentShapes.md:11)", COMMENT],
  ];

  it.each(surfaces)("stands in the sound disc's place, the clip on the frame it reached, and its press plays on: %s", (_, host) => {
    render(<Page host={host} />);
    frame({ a: 1 });
    expectPlaying("a", host);
    act(() => {
      video("a").currentTime = 4;
    });
    deviceStops(video("a"));
    expectStopped("a", host);
    expect(video("a").currentTime).toBe(4);

    fireEvent.click(playDisc("a", host)!);
    expectPlaying("a", host);
    expect(video("a").currentTime).toBe(4);
  });

  it("in a comment thread too (ReplyMedia.md:13, :15)", () => {
    const { rerender } = render(<Page thread={["t1", "t2"]} />);
    rerender(<Page thread={["t1", "t2"]} raised={{ sheet: true }} />);
    frame({ t1: 1, t2: 1 });
    deviceStops(video("t1"));
    expectStopped("t1", THREAD);
    expect(playing("t1", "t2")).toEqual([]);

    fireEvent.click(playDisc("t1", THREAD)!);
    expectPlaying("t1", THREAD);
  });
});

describe("nothing but a press starts it again", () => {
  /** A list whose clip `a` the device has stopped. */
  function stoppedList(ratios: Record<string, number> = { a: 1 }) {
    const view = render(<Page />);
    frame(ratios);
    deviceStops(video("a"));
    return view;
  }

  it("not scrolling away and back", () => {
    stoppedList();
    frame({ a: 0 });
    frame({ a: 1 });
    expectStopped("a");
  });

  it("not the page hidden and shown", () => {
    stoppedList();
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    expectStopped("a");
  });

  it.each([
    ["the comments sheet", { sheet: true }],
    ["the opinion pad", { pad: true }],
  ] as const)("not %s closing", (_, raised) => {
    const { rerender } = stoppedList();
    rerender(<Page raised={raised} />);
    rerender(<Page />);
    expectStopped("a");
  });

  it("not the list mounting anew, back from another page", () => {
    const { rerender } = stoppedList();
    rerender(<Page key="back" />);
    frame({ a: 1 });
    expectStopped("a");
  });

  it("no neighbour starts in its place while it stands well in view; scrolled past, the next clip plays", () => {
    stoppedList({ a: 1, b: 1 });
    frame({ a: 0.8, b: 1 });
    expect(playing("a", "b")).toEqual([]);
    frame({ a: 0.5, b: 1 });
    expect(playing("a", "b")).toEqual(["b"]);
    expectStopped("a");
  });
});

describe("a pause of the app's own wears no play disc, and resumes as before", () => {
  it("scrolled out of view", () => {
    render(<Page />);
    frame({ a: 1 });
    frame({ a: 0.4 });
    expect(video("a").paused).toBe(true);
    expect(playDisc("a")).toBeNull();
    frame({ a: 1 });
    expectPlaying("a");
  });

  it("the stage handing over to another clip", () => {
    render(<Page />);
    frame({ a: 1, b: 1 });
    frame({ a: 0.4 });
    expect(playDisc("a")).toBeNull();
    expectPlaying("b");
  });

  it.each([
    ["under the comments sheet", { sheet: true }],
    ["under the opinion pad", { pad: true }],
  ] as const)("%s", (_, raised) => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    rerender(<Page raised={raised} />);
    expect(video("a").paused).toBe(true);
    expect(playDisc("a")).toBeNull();
    rerender(<Page />);
    expectPlaying("a");
  });

  it("the page hidden", () => {
    render(<Page />);
    frame({ a: 1 });
    act(() => setsPageVisibility("hidden"));
    expect(playDisc("a")).toBeNull();
    act(() => setsPageVisibility("visible"));
    expectPlaying("a");
  });

  it("the page left and come back to", () => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    rerender(<Page key="back" />);
    frame({ a: 1 });
    expectPlaying("a");
  });

  it("a clip another surface's start took the player from", () => {
    render(
      <Page>
        <StageHost>
          <Clip id="c" host={CARD} />
        </StageHost>
      </Page>,
    );
    frame({ a: 1 });
    frame({ c: 1 });
    expect(playing("a", "c")).toEqual(["c"]);
    expect(playDisc("a")).toBeNull();
  });
});

// A `pause` is QUEUED while `paused` flips at once, so it can be heard after
// the app has gone on. The stub fires inside the call; here the element holds
// its events back until the test lets them go.
describe("the event arriving late", () => {
  function queued(element: HTMLVideoElement) {
    const waiting: string[] = [];
    let paused = element.paused;
    Object.defineProperty(element, "paused", { configurable: true, get: () => paused });
    element.pause = () => {
      if (!paused) waiting.push("pause");
      paused = true;
    };
    element.play = () => {
      if (paused) waiting.push("play");
      paused = false;
      return Promise.resolve();
    };
    return () =>
      act(() => {
        for (const type of waiting.splice(0)) element.dispatchEvent(new Event(type));
      });
  }

  it("the app's pause and its own start before either is heard: no stop", () => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    const deliver = queued(video("a"));
    rerender(<Page raised={{ pad: true }} />);
    rerender(<Page />);
    deliver();
    expectPlaying("a");
  });

  it("the app's start and its own pause before either is heard: no stop", () => {
    render(<Page />);
    const deliver = queued(video("a"));
    frame({ a: 1 });
    frame({ a: 0 });
    deliver();
    expect(video("a").paused).toBe(true);
    expect(playDisc("a")).toBeNull();
  });

  it("the device's stop heard only once a sheet has risen: still the device's", () => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    const deliver = queued(video("a"));
    video("a").pause();
    rerender(<Page raised={{ sheet: true }} />);
    deliver();
    rerender(<Page />);
    expectStopped("a");
  });

  it("the browser's own pause of a page it hides is the hide's, whichever is heard first (Feed.md:87)", () => {
    render(<Page />);
    frame({ a: 1 });
    const deliver = queued(video("a"));
    // The browser pauses as it hides the page; the page hears of both after.
    video("a").pause();
    act(() => setsPageVisibility("hidden"));
    deliver();
    expect(playDisc("a")).toBeNull();
    act(() => setsPageVisibility("visible"));
    deliver();
    expectPlaying("a");
  });
});

describe("a passing interruption the browser resumes by itself", () => {
  it("leaves no disc behind, and the clip answers scrolls and layers as before", () => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    deviceStops(video("a"));
    browserResumes(video("a"));
    expectPlaying("a");
    rerender(<Page raised={{ pad: true }} />);
    expect(video("a").paused).toBe(true);
    rerender(<Page />);
    expectPlaying("a");
  });

  it.each([
    ["the comments sheet", { sheet: true }],
    ["the opinion pad", { pad: true }],
  ] as const)("resumed under %s it waits there, and plays on once that closes (Feed.md:63, :69, :71)", (_, raised) => {
    const { rerender } = render(<Page />);
    frame({ a: 1 });
    deviceStops(video("a"));
    rerender(<Page raised={raised} />);
    browserResumes(video("a"));
    expect(video("a").paused).toBe(true);
    rerender(<Page />);
    expectPlaying("a");
  });

  it("resumed on a hidden page it waits for the page to show (Feed.md:83, :87)", () => {
    render(<Page />);
    frame({ a: 1 });
    deviceStops(video("a"));
    act(() => setsPageVisibility("hidden"));
    browserResumes(video("a"));
    expect(video("a").paused).toBe(true);
    act(() => setsPageVisibility("visible"));
    expectPlaying("a");
  });

  it("resumed once another clip holds the stage it freezes: at most one clip plays", () => {
    render(<Page />);
    frame({ a: 1, b: 1 });
    deviceStops(video("a"));
    frame({ a: 0.3, b: 1 });
    expect(playing("a", "b")).toEqual(["b"]);
    browserResumes(video("a"));
    expect(playing("a", "b")).toEqual(["b"]);
    expect(playDisc("a")).toBeNull();
  });
});

describe("what is no stop of the device's", () => {
  it("a start the browser refuses even muted keeps the sound disc, as it did", async () => {
    refusesPlay("always");
    render(<Page />);
    await act(async () => intersectEach([{ target: video("a"), ratio: 1 }]));
    expect(video("a").paused).toBe(true);
    expect(playDisc("a")).toBeNull();
    expect(soundDisc("a")).toBeInTheDocument();
  });

  it("a start refused with sound plays muted, as it did (FeedCover.md:47)", async () => {
    setMuted(false);
    refusesPlay("unmuted");
    render(<Page />);
    await act(async () => intersectEach([{ target: video("a"), ratio: 1 }]));
    expectPlaying("a");
    expect(isMuted()).toBe(true);
  });

  it("under suppressed autoplay the disc stands as it did, and a stop changes nothing", () => {
    suppressesAutoplay({ reducedMotion: true });
    render(<Page />);
    frame({ a: 1 });
    fireEvent.click(playDisc("a")!);
    expectPlaying("a");
    deviceStops(video("a"));
    expectStopped("a");
  });
});

describe("the post's own page (PostDetailVideo.md)", () => {
  function Detail({ raised = {}, thread = [] }: { raised?: Raised; thread?: readonly string[] }) {
    return (
      <Page ids={[]} thread={thread} raised={raised}>
        <div data-testid="a">
          <DetailClip {...item("a")} testId="detail" />
        </div>
      </Page>
    );
  }
  const transportPlay = () => screen.getByTestId("detail-media-transport-play");

  it("the clip stands paused under its transport, with no disc, and its Play plays on", () => {
    render(<Detail />);
    expect(video("a").paused).toBe(false);
    deviceStops(video("a"));
    expect(transportPlay()).toHaveAccessibleName("Play");
    expect(screen.queryByTestId("detail-media-play")).toBeNull();
    fireEvent.click(transportPlay());
    expect(video("a").paused).toBe(false);
  });

  it.each([
    ["a sheet", { sheet: true }],
    ["the pad", { pad: true }],
  ] as const)("%s closing does not start it", (_, raised) => {
    const { rerender } = render(<Detail />);
    deviceStops(video("a"));
    rerender(<Detail raised={raised} />);
    rerender(<Detail />);
    expect(video("a").paused).toBe(true);
  });

  it("nor the page showing again, nor coming back from a page opened over it (:45)", () => {
    const { rerender } = render(<Detail />);
    deviceStops(video("a"));
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    expect(video("a").paused).toBe(true);

    rerender(<p>Another page.</p>);
    rerender(<Detail />);
    expect(video("a").paused).toBe(true);
    fireEvent.click(transportPlay());
    expect(video("a").paused).toBe(false);
  });

  it("opening the post of a clip stopped on its card plays it (:9), and ends the stop", () => {
    const { rerender } = render(<Page key="feed" />);
    frame({ a: 1 });
    deviceStops(video("a"));
    rerender(<Detail key="post" />);
    expect(video("a").paused).toBe(false);
    rerender(<Page key="feed-again" />);
    frame({ a: 1 });
    expectPlaying("a");
  });

  it("stopped on the detail, it stands stopped on its card, and opens playing again", () => {
    const { rerender } = render(<Detail key="post" />);
    deviceStops(video("a"));
    rerender(<Page key="feed" />);
    frame({ a: 1 });
    expectStopped("a");
    rerender(<Detail key="post-again" />);
    expect(video("a").paused).toBe(false);
  });

  it("a clip that ran out is no stop", () => {
    render(<Detail />);
    const element = video("a");
    Object.defineProperty(element, "ended", { configurable: true, value: true });
    act(() => element.pause());
    act(() => endsClip(element));
    expect(transportPlay()).toHaveAccessibleName("Replay");
    expect(isStoppedByDevice("a")).toBe(false);
  });

  it("the pad over the comments sheet pauses the thread's clip and resumes that same clip, the post's own staying stopped (ReplyMedia.md:19, :21)", () => {
    const thread = ["t1", "t2"];
    const { rerender } = render(<Detail thread={thread} />);
    rerender(<Detail thread={thread} raised={{ sheet: true }} />);
    frame({ t1: 0.5, t2: 1 });
    act(() => {
      video("t2").currentTime = 3;
    });
    expect(playing("a", "t1", "t2")).toEqual(["t2"]);

    rerender(<Detail thread={thread} raised={{ sheet: true, pad: true }} />);
    expect(playing("a", "t1", "t2")).toEqual([]);
    // The first clip qualifies too now: still no re-election.
    frame({ t1: 1, t2: 1 });
    rerender(<Detail thread={thread} raised={{ sheet: true }} />);
    expect(playing("a", "t1", "t2")).toEqual(["t2"]);
    expect(video("t2").currentTime).toBe(3);
  });

  it("the pad over a thread's clip the device stopped does not start it", () => {
    const thread = ["t1"];
    const { rerender } = render(<Detail thread={thread} />);
    rerender(<Detail thread={thread} raised={{ sheet: true }} />);
    frame({ t1: 1 });
    deviceStops(video("t1"));
    rerender(<Detail thread={thread} raised={{ sheet: true, pad: true }} />);
    rerender(<Detail thread={thread} raised={{ sheet: true }} />);
    expectStopped("t1", THREAD);
  });
});
