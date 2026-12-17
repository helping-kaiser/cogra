// The viewer's status strip (ViewerPicture.md:5, ViewerVideo.md:5,
// ViewerLandscape.md:11; jakob 2026-12-17): while the full-screen viewer
// stands, the strip shows its black with light icons; every way of closing
// gives the app's colour back; and a viewer closed over another dark surface
// never takes that surface's declaration with it (`status-bar.ts`).

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { isForcedDark, STREAM_GROUND } from "@/lib/settings/status-bar";
import { useForcedDarkStrip } from "@/lib/settings/status-bar-sync";
import { resetMuteForTests } from "./mute";
import { resetVideoStageForTests } from "./video-stage";
import { MediaViewer, type ViewerItem } from "./media-viewer";

afterEach(() => {
  cleanup();
  resetMuteForTests();
  resetVideoStageForTests();
});

const PICTURES: ViewerItem[] = [0, 1].map((at) => ({
  src: `https://media.example/p${at}.webp`,
  mimeType: "image/webp",
  altText: `Picture ${at}`,
}));

const CLIP: ViewerItem = {
  src: "https://media.example/clip.mp4",
  mimeType: "video/mp4",
  altText: "A clip",
  durationMs: 41_000,
};

/** The page that owns the viewer, as the post detail does: open until closed. */
function Host({ items }: { items: ViewerItem[] }) {
  const [open, setOpen] = useState(true);
  return open ? <MediaViewer items={items} onClose={() => setOpen(false)} /> : null;
}

/** Another dark surface standing beneath, as the stream would. */
function Stream() {
  useForcedDarkStrip();
  return null;
}

function drag(on: HTMLElement, from: [number, number], to: [number, number]) {
  act(() => {
    fireEvent.pointerDown(on, { pointerId: 1, clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(on, { pointerId: 1, clientX: to[0], clientY: to[1] });
    fireEvent.pointerUp(on, { pointerId: 1, clientX: to[0], clientY: to[1] });
  });
}

const WAYS_OUT: [string, () => void][] = [
  ["the X", () => act(() => screen.getByTestId("media-viewer-close").click())],
  ["Escape", () => act(() => void fireEvent.keyDown(window, { key: "Escape" }))],
  ["the backdrop", () => act(() => screen.getByTestId("media-viewer").click())],
  ["a swipe down", () => drag(screen.getByTestId("media-viewer-stage"), [200, 200], [200, 300])],
];

describe("the viewer's status strip", () => {
  it("paints the same black the strip shows (MediaViewer.jsx's ground)", () => {
    const master = readFileSync(
      join(process.cwd(), "..", "design", "components", "media", "MediaViewer.jsx"),
      "utf-8",
    );
    expect(master).toMatch(/background: "#000"/);
    render(<Host items={PICTURES} />);
    expect(screen.getByTestId("media-viewer").style.background).toBe("rgb(0, 0, 0)");
    expect(STREAM_GROUND).toBe("#000000");
  });

  it.each([
    ["a picture", PICTURES],
    ["a clip", [CLIP]],
  ])("takes the strip while it stands over %s", (_, items) => {
    render(<Host items={items as ViewerItem[]} />);
    expect(isForcedDark()).toBe(true);
  });

  it.each(WAYS_OUT)("gives the app's colour back when closed by %s", (_, close) => {
    render(<Host items={PICTURES} />);
    expect(isForcedDark()).toBe(true);
    close();
    expect(screen.queryByTestId("media-viewer")).toBeNull();
    expect(isForcedDark()).toBe(false);
  });

  it("gives it back on a route change underneath (the page unmounts)", () => {
    const page = render(<Host items={PICTURES} />);
    expect(isForcedDark()).toBe(true);
    page.unmount();
    expect(isForcedDark()).toBe(false);
  });

  it("closed over the stream, leaves the stream's declaration standing", () => {
    const stream = render(<Stream />);
    render(<Host items={PICTURES} />);
    act(() => screen.getByTestId("media-viewer-close").click());
    expect(isForcedDark()).toBe(true);
    stream.unmount();
    expect(isForcedDark()).toBe(false);
  });
});
