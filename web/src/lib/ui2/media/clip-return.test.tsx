// COMING BACK TO THE POST from a page opened over it (PostDetailVideo.md:45-49).
// The App Router unmounts the post's page when another renders and mounts it
// anew on the way back, so a return and an open both arrive as a first mount:
// these tests say which one starts the clip.
//
// The routes are walked as the app walks them: the address moves first, then
// the pages swap in one commit. The arrow of a page opened over the post is a
// link back to the post's own address (`back-origin.ts`), and a list's card
// opens the post naming that list, so the addresses here are the app's own.

import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { endsClip, intersectEach, setsPageVisibility, statesDuration, suppressesAutoplay } from "@/test/media-env";

import { BottomSheet } from "../bottom-sheet";
import { DetailClip } from "./detail-clip";
import { MediaViewer } from "./media-viewer";
import { resetMuteForTests } from "./mute";
import { StageHost } from "./stage-host";
import { VideoPlayer } from "./video-player";
import { resetVideoStageForTests } from "./video-stage";

const CLIP = { src: "https://media.example/clip.mp4", mimeType: "video/mp4", mediaId: "m1" };
const POST = "/posts/p1";
/** The author's profile, opened from the post's author chip. */
const PROFILE = "/u/ada?from=post%3Ap1";

const at = (address: string) => window.history.replaceState(null, "", address);
beforeEach(() => at("/"));
afterEach(() => {
  at("/");
  resetMuteForTests();
  resetVideoStageForTests();
});

/** The post's page, its sheet and its viewer, as `post-view.tsx` wires them. */
function Post({ sheet = false }: { sheet?: boolean }) {
  const [viewer, setViewer] = useState(false);
  return (
    <>
      <DetailClip {...CLIP} behindViewer={viewer} onOpenViewer={() => setViewer(true)} testId="detail" />
      <BottomSheet open={sheet} onClose={() => {}} title="Comments">
        <p>No comments yet.</p>
      </BottomSheet>
      {viewer && <MediaViewer items={[CLIP]} onClose={() => setViewer(false)} testId="viewer" />}
    </>
  );
}

/** A list holding the clip's card: the feed, or its author's profile. */
const list = (name: string) => (
  <StageHost key={name}>
    <VideoPlayer src={CLIP.src} mediaId={CLIP.mediaId} testId="card" />
  </StageHost>
);
const elsewhere = <p key="elsewhere">Another page.</p>;

/** Opens the app at `address` and answers the way to walk on from there. */
function visit(address: string, page: ReactNode) {
  at(address);
  const { rerender } = render(page);
  return (next: string, to: ReactNode) => {
    at(next);
    rerender(to);
  };
}

const video = (id: string) => screen.getByTestId(id) as HTMLVideoElement;
const clip = () => video("detail-media");
const press = () => fireEvent.click(screen.getByTestId("detail-media-transport-play"));
const seek = (seconds: number) => act(() => { clip().currentTime = seconds; });
const cardOnScreen = () => act(() => intersectEach([{ target: video("card"), ratio: 1 }]));

describe("the reader had paused the clip: coming back never starts it (:47)", () => {
  it("from a page that does not show the clip, on the frame it was paused at, and Play plays on", () => {
    const go = visit(POST, <Post />);
    seek(7);
    press();
    go("/topics/coast?from=post%3Ap1", elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
    expect(clip().currentTime).toBe(7);
    press();
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(7);
  });

  it("from its author's profile, whose own card shows the same clip", () => {
    const go = visit(POST, <Post />);
    press();
    go(PROFILE, list("profile"));
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("from that profile, though the clip played on its card there", () => {
    const go = visit(POST, <Post />);
    press();
    go(PROFILE, list("profile"));
    cardOnScreen();
    expect(video("card").paused).toBe(false);
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("the post having been opened from the feed", () => {
    const go = visit("/feed", list("feed"));
    cardOnScreen();
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
    press();
    go(PROFILE, list("profile"));
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("from the reader's own profile, which the app shows at an address naming no origin", () => {
    const go = visit("/feed", list("feed"));
    go(POST, <Post />);
    press();
    go("/profile", list("profile"));
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("from one page after another", () => {
    const go = visit(POST, <Post />);
    press();
    for (let times = 0; times < 2; times++) {
      go(PROFILE, elsewhere);
      go(POST, <Post />);
      expect(clip().paused).toBe(true);
    }
  });

  it("paused, then moved along the seek line", () => {
    const go = visit(POST, <Post />);
    act(() => statesDuration(clip(), 60));
    press();
    fireEvent.click(screen.getByTestId("detail-media-transport-forward"));
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
    expect(clip().currentTime).toBe(10);
  });

  it("paused, then the page hidden and shown, before and after the way back", () => {
    const go = visit(POST, <Post />);
    press();
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    act(() => setsPageVisibility("hidden"));
    act(() => setsPageVisibility("visible"));
    expect(clip().paused).toBe(true);
  });

  it("back through the comments sheet, its closing starting nothing either", () => {
    const go = visit(POST, <Post />);
    press();
    go(POST, <Post sheet />);
    go("/u/ben?from=comments%3Ap1%3Ac1", elsewhere);
    go(`${POST}?comment=c1`, <Post sheet />);
    expect(clip().paused).toBe(true);
    go(`${POST}?comment=c1`, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("paused in the fullscreen viewer", () => {
    const go = visit(POST, <Post />);
    fireEvent.click(screen.getByTestId("detail-media-transport-fullscreen"));
    fireEvent.click(screen.getByTestId("viewer-video-transport-play"));
    fireEvent.click(screen.getByTestId("viewer-close"));
    expect(clip().paused).toBe(true);
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });
});

it("a clip that had played to its end is not started over by the way back (:19)", () => {
  const go = visit(POST, <Post />);
  // A browser pauses the element as it ends; the stub only flags the end.
  act(() => {
    endsClip(clip());
    clip().pause();
  });
  go(PROFILE, elsewhere);
  go(POST, <Post />);
  expect(clip().paused).toBe(true);
});

it("a clip the device had stopped stands too, though its author's profile showed its card", () => {
  const go = visit(POST, <Post />);
  act(() => clip().pause());
  go(PROFILE, list("profile"));
  go(POST, <Post />);
  expect(clip().paused).toBe(true);
});

describe("the clip was playing: coming back resumes it (:45)", () => {
  it("where it stopped", () => {
    const go = visit(POST, <Post />);
    seek(5);
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
    expect(clip().currentTime).toBe(5);
  });

  it("paused once and played on before the page opened", () => {
    const go = visit(POST, <Post />);
    press();
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    press();
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
  });

  it("started again by the reader on its card there, and a later pause holds as the first did", () => {
    const go = visit("/feed", list("feed"));
    go(POST, <Post />);
    press();
    go(PROFILE, list("profile"));
    cardOnScreen();
    // The device stops it, which is what gives the card its play disc.
    act(() => video("card").pause());
    fireEvent.click(screen.getByTestId("card-play"));
    go(POST, <Post />);
    expect(clip().paused).toBe(false);

    press();
    go(PROFILE, list("profile"));
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });

  it("stopped only by the comments sheet a door was taken from, once that closes", () => {
    const go = visit(POST, <Post />);
    go(POST, <Post sheet />);
    expect(clip().paused).toBe(true);
    go("/u/ben?from=comments%3Ap1%3Ac1", elsewhere);
    go(`${POST}?comment=c1`, <Post sheet />);
    expect(clip().paused).toBe(true);
    go(`${POST}?comment=c1`, <Post />);
    expect(clip().paused).toBe(false);
  });

  it("never where the device suppresses autoplay (:49)", () => {
    suppressesAutoplay({ reducedMotion: true });
    const go = visit(POST, <Post />);
    press();
    expect(clip().paused).toBe(false);
    go(PROFILE, elsewhere);
    go(POST, <Post />);
    expect(clip().paused).toBe(true);
  });
});

describe("opening the post anew is no coming back: the clip plays (:9)", () => {
  it("from the feed it was opened from, gone back to", () => {
    const go = visit("/feed", list("feed"));
    go(POST, <Post />);
    press();
    go("/feed", list("feed"));
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
  });

  it("from there too after a page opened over the post", () => {
    const go = visit("/feed", list("feed"));
    go(POST, <Post />);
    press();
    go(PROFILE, list("profile"));
    go(POST, <Post />);
    go("/feed", list("feed"));
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
  });

  it("from the feed, though a link had opened the post first", () => {
    const go = visit(POST, <Post />);
    press();
    go("/feed", list("feed"));
    go(POST, <Post />);
    expect(clip().paused).toBe(false);
  });

  it("from its card on the profile opened over it, or from any other list", () => {
    const go = visit(POST, <Post />);
    press();
    go(PROFILE, list("profile"));
    go(`${POST}?from=u%3Aada%2Fpost%3Ap1`, <Post />);
    expect(clip().paused).toBe(false);
  });
});
