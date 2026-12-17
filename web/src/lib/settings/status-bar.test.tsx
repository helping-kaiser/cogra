// The status bar's strip takes the app's ground (jakob 2026-12-17; the
// Android system-bar law, `android/app/.../ui/SystemBars.kt`): the page's
// `background` role for the theme the app paints, Auto following the device
// and a chosen theme winning both ways, live; the stream's ground while the
// stream stands; and the very first frame already right.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyTheme } from "./device-preference";
import { StatusBarSync, useForcedDarkStrip } from "./status-bar-sync";
import {
  declareForcedDark,
  DEVICE_DARK,
  isForcedDark,
  STREAM_GROUND,
  STREAM_PATH_PREFIX,
  STRIP_GROUND,
} from "./status-bar";
import { THEME_BOOT_SCRIPT, THEME_STORAGE_KEY } from "./theme-boot";

const TOKENS = JSON.parse(
  readFileSync(join(process.cwd(), "..", "design", "tokens", "scheme.json"), "utf-8"),
) as { light: Record<string, string>; dark: Record<string, string> };

/** The device's colour-scheme preference, firing `change` as the platform does. */
class DeviceScheme extends EventTarget {
  constructor(public matches: boolean) {
    super();
  }
  turn(dark: boolean) {
    this.matches = dark;
    this.dispatchEvent(new Event("change"));
  }
}

let device: DeviceScheme;

beforeEach(() => {
  device = new DeviceScheme(false);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => (query === DEVICE_DARK ? device : new DeviceScheme(false)),
  });
});

afterEach(() => {
  // Unmount first, so no watcher outlives the device stub below.
  cleanup();
  delete (window as unknown as Record<string, unknown>).matchMedia;
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.remove();
  window.history.replaceState(null, "", "/");
});

function strip(): string | null {
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  expect(metas.length, "exactly one theme-color meta").toBeLessThanOrEqual(1);
  return metas[0]?.content ?? null;
}

function Stream() {
  useForcedDarkStrip();
  return null;
}

describe("the strip's colours", () => {
  it("are the page's background role in each theme, pinned to the token file", () => {
    expect(STRIP_GROUND.light).toBe(TOKENS.light.background.toLowerCase());
    expect(STRIP_GROUND.dark).toBe(TOKENS.dark.background.toLowerCase());
  });

  it("is the stream's black on the stream (`ReelFrame`'s ground; the Android twin's StreamOverlay.Ground)", () => {
    const shared = readFileSync(
      join(process.cwd(), "..", "design", "designs", "canonical", "screens", "_shared.jsx"),
      "utf-8",
    );
    const frame = /function ReelFrame[\s\S]*?background: "(#[0-9a-fA-F]+)"/.exec(shared);
    expect(frame, "ReelFrame paints a ground").not.toBeNull();
    const short = frame![1].toLowerCase();
    const long = short.length === 4 ? `#${[...short.slice(1)].map((c) => c + c).join("")}` : short;
    expect(STREAM_GROUND).toBe(long);
  });
});

describe("the strip follows the app's theme", () => {
  it("Auto follows a light device", () => {
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("Auto follows a dark device", () => {
    device.matches = true;
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.dark);
  });

  it("Auto turns with the device while the page is up", () => {
    render(<StatusBarSync />);
    act(() => device.turn(true));
    expect(strip()).toBe(STRIP_GROUND.dark);
    act(() => device.turn(false));
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("a chosen Dark wins over a light device", () => {
    applyTheme("dark");
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.dark);
    act(() => device.turn(false));
    expect(strip()).toBe(STRIP_GROUND.dark);
  });

  it("a chosen Light wins over a dark device", () => {
    device.matches = true;
    applyTheme("light");
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("a change of the setting turns the strip at once, without a reload", async () => {
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.light);
    // The MutationObserver's records are delivered as a microtask.
    await act(async () => applyTheme("dark"));
    expect(strip()).toBe(STRIP_GROUND.dark);
    device.matches = true;
    await act(async () => applyTheme("light"));
    expect(strip()).toBe(STRIP_GROUND.light);
    await act(async () => applyTheme("auto"));
    expect(strip()).toBe(STRIP_GROUND.dark);
  });
});

describe("the stream takes the strip and gives it back", () => {
  it("shows the stream's ground while it stands and the theme's when it unmounts", () => {
    applyTheme("light");
    render(<StatusBarSync />);
    const stream = render(<Stream />);
    expect(strip()).toBe(STREAM_GROUND);
    stream.unmount();
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("gives back the theme chosen while it stood", async () => {
    render(<StatusBarSync />);
    const stream = render(<Stream />);
    await act(async () => applyTheme("dark"));
    expect(strip()).toBe(STREAM_GROUND);
    stream.unmount();
    expect(strip()).toBe(STRIP_GROUND.dark);
  });

  it("holds the dark across two overlapping stands, released once each", () => {
    render(<StatusBarSync />);
    const first = render(<Stream />);
    const second = render(<Stream />);
    first.unmount();
    expect(strip()).toBe(STREAM_GROUND);
    second.unmount();
    expect(strip()).toBe(STRIP_GROUND.light);
  });
});

describe("a declaration", () => {
  it("is released once, however often its release is called", () => {
    const held = declareForcedDark();
    const release = declareForcedDark();
    release();
    release();
    expect(isForcedDark()).toBe(true);
    held();
    expect(isForcedDark()).toBe(false);
  });
});

describe("the first frame (the head script)", () => {
  const boot = () => new Function(THEME_BOOT_SCRIPT)();

  it("writes the light ground on a light device under Auto", () => {
    boot();
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("writes the dark ground on a dark device under Auto", () => {
    device.matches = true;
    boot();
    expect(strip()).toBe(STRIP_GROUND.dark);
  });

  it("writes a chosen theme's ground against the device's, both ways", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    boot();
    expect(strip()).toBe(STRIP_GROUND.dark);
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.remove();
    delete document.documentElement.dataset.theme;
    device.matches = true;
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    boot();
    expect(strip()).toBe(STRIP_GROUND.light);
  });

  it("writes the stream's ground on a document opened on the stream", () => {
    window.history.replaceState(null, "", `${STREAM_PATH_PREFIX}some-post`);
    boot();
    expect(strip()).toBe(STREAM_GROUND);
  });

  it("is taken over by the sync without a second meta", () => {
    device.matches = true;
    boot();
    render(<StatusBarSync />);
    expect(strip()).toBe(STRIP_GROUND.dark);
  });
});
