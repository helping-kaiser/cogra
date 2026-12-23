// `Add CoGra to your home screen` in Settings (Settings.md:167-175) and the
// dialog it raises where the browser installs by hand (SettingsInstallHelp.md).
// What a browser can do reaches the page as it does live: the
// `beforeinstallprompt` event, the user agent and the display mode.

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { createTokenStore } from "@/lib/session/token-store";
import { fakeIdentityStore } from "@/test/identity";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { SettingsView } from "./settings-view";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings",
}));

const server = startMswServer();

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const SAFARI = `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`;
/** Browsers the drawn steps do not describe, or that cannot install. */
const NOT_BY_HAND: readonly (readonly [name: string, userAgent: string])[] = [
  ["Chrome on an iPhone", `${IPHONE} CriOS/141.0.7390.41 Mobile/15E148 Safari/604.1`],
  ["Firefox on an iPhone", `${IPHONE} FxiOS/143.0 Mobile/15E148 Safari/605.1.15`],
  ["Edge on an iPhone", `${IPHONE} Version/18.0 EdgiOS/140.0.3485.94 Mobile/15E148 Safari/604.1`],
  ["Opera on an iPhone", `${IPHONE} Version/18.7 Mobile/15E148 Safari/604.1 OPT/6.1.0`],
  ["a page inside another iPhone app", `${IPHONE} Mobile/15E148`],
  ["Firefox on Android", "Mozilla/5.0 (Android 15; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0"],
  [
    "Chrome on Android that never offers an install",
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
  ],
  [
    "Safari on a Mac, and an iPad that reports one",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  ],
];

const ROW = "settings.clearing.install";
const row = () => screen.getByTestId(ROW);
const noRow = () => expect(screen.queryByTestId(ROW)).not.toBeInTheDocument();
const noDialog = () => expect(screen.queryByTestId("settings.dialog")).not.toBeInTheDocument();

/** jsdom traverses on timers, so every settle waits them out. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

function browserIs(userAgent: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
}

function runsInstalled() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(display-mode: standalone)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** The browser offers an install, as Chromium does. */
function offer(prompt: () => Promise<unknown> = async () => ({ outcome: "dismissed", platform: "" })) {
  const asked = vi.fn(prompt);
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: asked });
  act(() => {
    window.dispatchEvent(event);
  });
  return { event, prompt: asked };
}

/** The app is installed, however the reader did it: nothing is on offer any more. */
function installed() {
  act(() => {
    window.dispatchEvent(new Event("appinstalled"));
  });
}

async function openSettings() {
  const tokens = createTokenStore();
  tokens.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(
    <AccountDeletionProvider>
      <SettingsView store={fakeIdentityStore({ keyOnDevice: true, seed: null, ephemeral: false })} />
    </AccountDeletionProvider>,
    { store: tokens },
  );
  await screen.findByTestId("settings.backup.recovery.status");
}

async function openHelp() {
  browserIs(SAFARI);
  await openSettings();
  fireEvent.click(row());
  return screen.getByTestId("settings.dialog");
}

beforeEach(() => {
  // What one test's browser offered does not stand in the next.
  installed();
  push.mockReset();
  replace.mockReset();
  server.use(
    gqlLink.query("AccountDeletion", () =>
      HttpResponse.json({
        data: {
          me: { __typename: "User", id: "u1", accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null },
        },
      }),
    ),
    gqlLink.query("SettingsAccount", () =>
      HttpResponse.json({
        data: {
          me: {
            __typename: "User",
            id: "u1",
            handle: "sol",
            email: "sol@solferreira.art",
            emailVerified: true,
            accountState: "MEMBER",
            actorPubkey: "pk",
            passwordChangedAt: null,
            keyBackupCreatedAt: "2026-08-12T10:00:00Z",
            pendingEmailChange: null,
            preferences: { __typename: "UserPreferences", defaultLicense: null },
            sessions: [],
          },
        },
      }),
    ),
  );
});

afterEach(async () => {
  // A closing dialog steps its history entry back on a timer.
  await settle();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the install row's presence (Settings.md:167, :169)", () => {
  it("leads Clearing data, one line and a chevron, on an offer that came before Settings opened", async () => {
    offer();
    await openSettings();
    expect(within(row()).getByTestId(`${ROW}.label`)).toHaveTextContent(/^Add CoGra to your home screen$/);
    expect(within(row()).getByTestId(`${ROW}.chevron`)).toBeInTheDocument();
    expect(screen.queryByTestId(`${ROW}.status`)).not.toBeInTheDocument();
    const rows = within(screen.getByTestId("settings.clearing")).getAllByRole("button");
    expect(rows).toEqual([row(), screen.getByTestId("settings.clearing.erase")]);
  });

  it("stands in Safari on an iPhone, which installs by hand", async () => {
    browserIs(SAFARI);
    await openSettings();
    expect(row()).toBeInTheDocument();
  });

  it.each(NOT_BY_HAND)("is absent in %s", async (_name, userAgent) => {
    browserIs(userAgent);
    await openSettings();
    noRow();
  });

  it("is absent where the app runs installed, whatever the browser could do", async () => {
    runsInstalled();
    browserIs(SAFARI);
    offer();
    await openSettings();
    noRow();
  });

  it("comes when the browser offers late, and goes once the app is installed", async () => {
    await openSettings();
    noRow();
    offer();
    expect(row()).toBeInTheDocument();
    installed();
    noRow();
  });
});

describe("the tap where the browser can ask (Settings.md:173)", () => {
  it("opens the browser's own prompt in the press, never a dialog of ours", async () => {
    const { event, prompt } = offer();
    // The browser's own install hint is the browser's: nothing here holds it back.
    expect(event.defaultPrevented).toBe(false);
    await openSettings();
    expect(prompt).not.toHaveBeenCalled();
    fireEvent.click(row());
    expect(prompt).toHaveBeenCalledTimes(1);
    noDialog();
    await settle();
    noDialog();
  });

  it("asks once per offer: the row stands while the prompt is up, then waits for the next offer", async () => {
    let answer = () => {};
    const first = offer(() => new Promise<void>((resolve) => (answer = resolve)));
    await openSettings();
    fireEvent.click(row());
    fireEvent.click(row());
    expect(first.prompt).toHaveBeenCalledTimes(1);
    await act(async () => answer());
    noRow();

    const second = offer();
    fireEvent.click(row());
    expect(second.prompt).toHaveBeenCalledTimes(1);
    expect(first.prompt).toHaveBeenCalledTimes(1);
  });

  it("an offer that arrives while an earlier prompt is unanswered is asked in its place, and kept", async () => {
    let answer = () => {};
    offer(() => new Promise<void>((resolve) => (answer = resolve)));
    await openSettings();
    fireEvent.click(row());
    const next = offer(() => new Promise<void>(() => {}));
    await act(async () => answer());
    fireEvent.click(row());
    expect(next.prompt).toHaveBeenCalledTimes(1);
    expect(row()).toBeInTheDocument();
  });

  it("a prompt the browser refuses takes the row away and raises nothing", async () => {
    offer(() => Promise.reject(new DOMException("used", "InvalidStateError")));
    await openSettings();
    fireEvent.click(row());
    await waitFor(noRow);
    noDialog();
  });
});

describe("the dialog where the browser installs by hand (SettingsInstallHelp.md)", () => {
  it(":3 :5 :7 says the title, the one paragraph with its spoken More, and Close alone", async () => {
    const dialog = await openHelp();
    expect(screen.getByRole("dialog", { name: "Add CoGra to your home screen" })).toBe(dialog);
    const paragraphs = within(dialog).getByTestId("settings.dialog.body").querySelectorAll("p");
    expect(paragraphs).toHaveLength(1);
    const words = paragraphs[0].cloneNode(true) as HTMLElement;
    const icon = words.querySelector('[role="img"]')!;
    expect(icon).toHaveAttribute("aria-label", "More");
    // Drawn, never a typed glyph (copy-voice, the ⋯ of the install steps).
    expect(icon.textContent).toBe("");
    icon.replaceWith("⋯");
    expect(words.textContent).toBe(
      "In Safari, tap ⋯, then Share. Scroll down and tap Add to Home Screen. Turn on Open as Web App, then tap Add.",
    );
    const close = within(dialog).getByTestId("settings.dialog.close");
    expect(within(dialog).getAllByRole("button")).toEqual([close]);
    expect(close).toHaveTextContent(/^Close$/);
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
  });

  it(":9 opens modally, the focus on its title", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const dialog = await openHelp();
    // Modal: the platform makes the page beneath inert, which keeps focus inside.
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByTestId("settings.dialog.title")).toHaveFocus();
  });

  it(":11 Close closes it onto Settings, the focus back on the row", async () => {
    await openHelp();
    fireEvent.click(screen.getByTestId("settings.dialog.close"));
    noDialog();
    expect(row()).toHaveFocus();
    await settle();
    expect(row()).toHaveFocus();
  });

  it(":13 the scrim closes it onto Settings, the focus back on the row", async () => {
    fireEvent.click(await openHelp());
    noDialog();
    expect(row()).toHaveFocus();
  });

  it(":15 a close request, as Escape sends one, closes it and Settings stays", async () => {
    const dialog = await openHelp();
    act(() => {
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    noDialog();
    expect(row()).toHaveFocus();
    expect(push).not.toHaveBeenCalled();
  });

  // Safari's Back is a plain step in the history, never a close request.
  it(":15 the browser's own Back closes it and never leaves Settings", async () => {
    window.history.pushState({ page: "before" }, "");
    window.history.pushState({ page: "settings" }, "");
    await openHelp();
    window.history.back();
    await waitFor(noDialog);
    expect(row()).toHaveFocus();
    await settle();
    expect(window.history.state).toEqual({ page: "settings" });
  });

  it(":11 Close leaves no step behind: the next Back is Settings' own", async () => {
    window.history.pushState({ page: "settings" }, "");
    await openHelp();
    expect(window.history.state).not.toEqual({ page: "settings" });
    fireEvent.click(screen.getByTestId("settings.dialog.close"));
    await waitFor(() => expect(window.history.state).toEqual({ page: "settings" }));
    noDialog();
  });

  it("opens again after it closed", async () => {
    await openHelp();
    fireEvent.click(screen.getByTestId("settings.dialog.close"));
    await settle();
    fireEvent.click(row());
    expect(screen.getByTestId("settings.dialog.title")).toHaveFocus();
  });
});
