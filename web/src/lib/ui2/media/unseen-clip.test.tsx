// A CLIP NOBODY CAN SEE PLAYS NOWHERE — every surface that plays one, by every
// way a reader leaves it or has it covered: "WHEN the reader leaves the feed,
// for another tab or for a page opened from it -> the playing clip pauses on
// the frame it reached AND NEVER its sound plays on" (Feed.md), the stream's
// and the post detail's lines alike (Reel.md, PostDetailVideo.md; jakob
// 2026-12-22, seam 774, design round 89 reel fill), a full-screen layer over
// it, and the page hidden. Then what stands when the reader comes back.
//
// THE ELEMENT IS WATCHED, NOT THE SCREEN: a clip that left takes its element
// out of the document, and an element out of the document can still play. In a
// browser the HTML standard pauses it once it is still out when the task ends
// ("When a media element is removed from a document"); jsdom never does, so a
// pause seen here is the stage's own.

import { act, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { intersectEach, setsPageVisibility } from "@/test/media-env";

import { BottomSheet } from "../bottom-sheet";
import { useCoversSurface } from "../covering-layer";
import { DetailClip } from "./detail-clip";
import { MediaViewer } from "./media-viewer";
import { resetMuteForTests, setMuted } from "./mute";
import { StageHost } from "./stage-host";
import { VideoPlayer } from "./video-player";
import { resetVideoStageForTests } from "./video-stage";

const CLIP = "https://media.example/clip.mp4";
const ID = "m1";

beforeEach(() => {
  // jsdom ships no 2D context; a leaving clip pictures its frame through one.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: () => {} }) as unknown as CanvasRenderingContext2D,
  );
  // With sound on: a paused element is a silent one, a playing one is heard.
  setMuted(false);
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMuteForTests();
  resetVideoStageForTests();
});

const list = (surface: "full" | "reading" | "stream") => (
  <StageHost>
    <VideoPlayer src={CLIP} mediaId={ID} surface={surface} testId="clip" />
  </StageHost>
);

type Surface = { name: string; draw: () => ReactElement; testId: string };

const CARD: Surface = { name: "a card on a list", draw: () => list("full"), testId: "clip" };

const PAGE_SURFACES: readonly Surface[] = [
  CARD,
  {
    name: "a comment's clip in the thread's sheet",
    draw: () => (
      <BottomSheet open onClose={() => {}} title="Comments" testId="thread">
        {list("reading")}
      </BottomSheet>
    ),
    testId: "clip",
  },
  { name: "the stream's clip", draw: () => list("stream"), testId: "clip" },
  {
    name: "the detail's clip",
    draw: () => <DetailClip src={CLIP} mimeType="video/mp4" mediaId={ID} testId="detail" />,
    testId: "detail-media",
  },
];

const VIEWER: Surface = {
  name: "the fullscreen viewer's clip",
  draw: () => (
    <MediaViewer
      items={[{ src: CLIP, mimeType: "video/mp4", mediaId: ID }]}
      onClose={() => {}}
      testId="viewer"
    />
  ),
  testId: "viewer-video",
};

const video = (testId: string) => screen.getByTestId(testId) as HTMLVideoElement;
const onScreen = (testId: string, ratio = 1) =>
  act(() => intersectEach([{ target: video(testId), ratio }]));

/** A page and whatever rises over it, one route at a time as the App Router draws them. */
function App({ page, over }: { page: ReactElement; over?: ReactElement }) {
  return (
    <>
      {page}
      {over}
    </>
  );
}

/** A full-screen layer, as the report page, the intro or a composer over the thread is. */
function FullScreenLayer() {
  useCoversSurface(true, "suspend");
  return <div role="dialog" aria-label="Over it all" />;
}

const elsewhere = <p>Paths and steps</p>;

/** The surface up, its clip heard at the sixth second. */
function playing({ draw, testId }: Surface) {
  const view = render(<App page={draw()} />);
  onScreen(testId);
  const clip = video(testId);
  clip.currentTime = 6;
  expect(clip.paused).toBe(false);
  expect(clip.muted).toBe(false);
  return { view, clip };
}

describe("leaving a playing clip", () => {
  it.each([...PAGE_SURFACES, VIEWER])("another route in its place stops it: $name", (surface) => {
    const { view, clip } = playing(surface);
    view.rerender(<App page={elsewhere} />);
    expect(clip.isConnected).toBe(false);
    expect(clip.paused).toBe(true);
    expect(clip.currentTime).toBe(6);
  });

  it.each([...PAGE_SURFACES, VIEWER])("the page hidden stops it: $name", (surface) => {
    const { clip } = playing(surface);
    act(() => setsPageVisibility("hidden"));
    expect(clip.paused).toBe(true);
    expect(clip.currentTime).toBe(6);
  });

  // Nothing rises over the viewer: it carries no act that raises a layer.
  it.each(PAGE_SURFACES)("a full-screen layer over it stops it: $name", (surface) => {
    const { view, clip } = playing(surface);
    view.rerender(<App page={surface.draw()} over={<FullScreenLayer />} />);
    expect(clip.paused).toBe(true);
    expect(clip.currentTime).toBe(6);
  });

  it("the next page drawing the same clip out of sight does not carry it on", () => {
    // The live element moves into its next presentation; off the screen there,
    // the first measurement freezes it (`Stage.arrivePlaying`).
    const { view, clip } = playing(CARD);
    view.rerender(
      <App
        page={
          <StageHost key="next">
            <VideoPlayer src={CLIP} mediaId={ID} testId="next" />
          </StageHost>
        }
      />,
    );
    expect(video("next")).toBe(clip);
    onScreen("next", 0);
    expect(clip.paused).toBe(true);
  });
});

describe("coming back to it", () => {
  it.each(PAGE_SURFACES)("back from another route, it plays on from the frame it reached: $name", (surface) => {
    const { view } = playing(surface);
    view.rerender(<App page={elsewhere} />);
    view.rerender(<App page={surface.draw()} />);
    onScreen(surface.testId);
    expect(video(surface.testId).paused).toBe(false);
    expect(video(surface.testId).currentTime).toBe(6);
  });

  it.each([...PAGE_SURFACES, VIEWER])("the page shown again, it plays on from that frame: $name", (surface) => {
    const { clip } = playing(surface);
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    expect(clip.paused).toBe(false);
    expect(clip.currentTime).toBe(6);
  });
});
