// The viewer in the installed web app (jakob 2026-12-22: "upright everywhere,
// viewer goes fullscreen and turns", "without status bar"): it takes the
// browser's fullscreen and every orientation, each way out of one is the way
// out of the other, and where the browser has none of it the viewer is the one
// it always was.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetMuteForTests } from "./mute";
import { resetVideoStageForTests } from "./video-stage";
import { MediaViewer, type ViewerItem } from "./media-viewer";

const PICTURE: ViewerItem = {
  src: "https://media.example/p.webp",
  mimeType: "image/webp",
  altText: "A picture",
};
const CLIP: ViewerItem = {
  src: "https://media.example/clip.mp4",
  mimeType: "video/mp4",
  altText: "A clip",
  durationMs: 41_000,
};

/** The browser's side: one tap's worth of permission, and the fullscreen it buys. */
const phone = {
  installed: true,
  tapped: true,
  full: null as Element | null,
  request: vi.fn(async function (this: Element) {
    if (!phone.tapped) throw new TypeError("API can only be initiated by a user gesture.");
    phone.tapped = false;
    phone.full = this;
    document.dispatchEvent(new Event("fullscreenchange"));
  }),
  exit: vi.fn(async () => {
    phone.full = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  }),
  lock: vi.fn<(to: string) => Promise<void>>(async () => {}),
};

function define(on: object, name: string, value: PropertyDescriptor) {
  Object.defineProperty(on, name, { configurable: true, ...value });
}

/** Lets the hook's promises run out. */
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))));

beforeEach(() => {
  phone.installed = true;
  phone.tapped = true;
  phone.full = null;
  define(document.documentElement, "requestFullscreen", { value: phone.request });
  define(document, "exitFullscreen", { value: phone.exit });
  define(document, "fullscreenElement", { get: () => phone.full });
  define(screen_(), "orientation", {
    value: Object.assign(new EventTarget(), { type: "portrait-primary", lock: phone.lock }),
  });
  define(screen_(), "width", { value: 412 });
  define(screen_(), "height", { value: 915 });
  define(window, "matchMedia", {
    value: (query: string) => ({
      matches: query === "(display-mode: standalone)" && phone.installed && phone.full === null,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

afterEach(async () => {
  cleanup();
  await settle();
  resetMuteForTests();
  resetVideoStageForTests();
  const added: [object, string][] = [
    [document.documentElement, "requestFullscreen"],
    [document, "exitFullscreen"],
    [document, "fullscreenElement"],
    [screen_(), "orientation"],
    [screen_(), "width"],
    [screen_(), "height"],
    [window, "matchMedia"],
  ];
  for (const [on, name] of added) delete (on as Record<string, unknown>)[name];
  vi.clearAllMocks();
});

/** The device's screen; the name `screen` is Testing Library's here. */
function screen_(): Screen {
  return window.screen;
}

/** The page that owns the viewer: a tap opens it, `onClose` lowers it. */
function Host({ item }: { item: ViewerItem }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="open" onClick={() => setOpen(true)} />
      {open && <MediaViewer items={[item]} onClose={() => setOpen(false)} />}
    </>
  );
}

const viewer = () => screen.queryByTestId("media-viewer");

describe("in the installed web app on a phone", () => {
  it.each([
    ["a clip", CLIP],
    ["a picture", PICTURE],
  ])("%s takes the whole screen and turns with the device", async (_, item) => {
    render(<Host item={item} />);
    await settle();
    expect(phone.full).toBe(document.documentElement);
    expect(phone.lock).toHaveBeenCalledExactlyOnceWith("any");
    expect(viewer()).toBeInTheDocument();
  });

  it.each<[string, () => void]>([
    ["the X", () => screen.getByTestId("media-viewer-close").click()],
    ["Escape", () => void fireEvent.keyDown(window, { key: "Escape" })],
    ["the backdrop", () => screen.getByTestId("media-viewer").click()],
  ])("%s leaves fullscreen with the viewer, so the screen stands upright again", async (_, close) => {
    render(<Host item={CLIP} />);
    await settle();
    act(close);
    await settle();
    expect(viewer()).toBeNull();
    expect(phone.full).toBeNull();
    expect(phone.exit).toHaveBeenCalledOnce();
  });

  it("the page leaving under the viewer leaves fullscreen too", async () => {
    const page = render(<Host item={CLIP} />);
    await settle();
    page.unmount();
    await settle();
    expect(phone.full).toBeNull();
  });

  it("the system's own way out of fullscreen closes the viewer", async () => {
    render(<Host item={CLIP} />);
    await settle();
    await act(async () => void (await phone.exit()));
    expect(viewer()).toBeNull();
    await settle();
    // Already out: the viewer does not ask to leave a second time.
    expect(phone.exit).toHaveBeenCalledOnce();
  });

  it("closed before the browser answered, it does not leave the page fullscreen", async () => {
    render(<Host item={CLIP} />);
    act(() => screen.getByTestId("media-viewer-close").click());
    await settle();
    expect(viewer()).toBeNull();
    expect(phone.full).toBeNull();
  });

  it("opened again at once, the second viewer gets its own fullscreen", async () => {
    render(<Host item={CLIP} />);
    await settle();
    act(() => screen.getByTestId("media-viewer-close").click());
    phone.tapped = true;
    act(() => screen.getByTestId("open").click());
    await settle();
    expect(viewer()).toBeInTheDocument();
    expect(phone.full).toBe(document.documentElement);
  });

  it("asks once under React's development double mount: the tap is good for one request", async () => {
    render(
      <StrictMode>
        <Host item={CLIP} />
      </StrictMode>,
    );
    await settle();
    expect(phone.request).toHaveBeenCalledOnce();
    expect(phone.full).toBe(document.documentElement);
    expect(viewer()).toBeInTheDocument();
  });

  it("refused fullscreen, the viewer stands as it does in a tab", async () => {
    phone.tapped = false;
    render(<Host item={CLIP} />);
    await settle();
    expect(viewer()).toBeInTheDocument();
    expect(phone.lock).not.toHaveBeenCalled();
    act(() => screen.getByTestId("media-viewer-close").click());
    await settle();
    expect(viewer()).toBeNull();
    expect(phone.exit).not.toHaveBeenCalled();
  });

  it("refused the turn, the viewer stays up, fullscreen and upright", async () => {
    phone.lock.mockRejectedValueOnce(new DOMException("no", "NotSupportedError"));
    render(<Host item={CLIP} />);
    await settle();
    expect(viewer()).toBeInTheDocument();
    expect(phone.full).toBe(document.documentElement);
  });
});

describe("everywhere else the viewer opens as it always has", () => {
  it.each<[string, () => void]>([
    ["a browser tab", () => void (phone.installed = false)],
    ["an installed app on a wide screen", () => define(screen_(), "width", { value: 800 })],
    [
      "a browser that cannot hold an orientation (iOS)",
      () => define(screen_(), "orientation", { value: new EventTarget() }),
    ],
    [
      "a browser without fullscreen (iPhone)",
      () => define(document.documentElement, "requestFullscreen", { value: undefined }),
    ],
  ])("%s", async (_, stand) => {
    stand();
    render(<Host item={CLIP} />);
    await settle();
    expect(viewer()).toBeInTheDocument();
    expect(phone.request).not.toHaveBeenCalled();
    act(() => screen.getByTestId("media-viewer-close").click());
    await settle();
    expect(viewer()).toBeNull();
    expect(phone.exit).not.toHaveBeenCalled();
  });
});
