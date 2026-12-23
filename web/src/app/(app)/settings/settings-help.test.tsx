// Settings' two section "?" and their dialogs (Settings.md:25-:35;
// HelpDialog.md), and the lines four groups keep once those words stand behind
// them (Settings.dc.html).

import { readFileSync } from "node:fs";
import { join } from "node:path";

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

/** jsdom traverses on timers, so every settle waits them out. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

const SECTIONS = [
  {
    path: "settings.stance",
    title: "Giving an opinion",
    says: "Three ways to give an opinion: the pad opens on a tap, and you drift to where it feels right; sliders give each side of the opinion its own slider; typed values take both numbers exactly.",
  },
  {
    path: "settings.reading",
    title: "Reading",
    says: "Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. Both choices stay on this device.",
  },
] as const;

// jsdom has no modal dialog: the platform's two focus steps are stood in, as in
// `help-dialog.test.tsx` (`showModal()` remembers the focus, `close()` returns it).
const proto = HTMLDialogElement.prototype;
const native = { showModal: proto.showModal, close: proto.close };

beforeEach(() => {
  const previous = new WeakMap<HTMLDialogElement, Element | null>();
  proto.showModal = function (this: HTMLDialogElement) {
    previous.set(this, document.activeElement);
    this.open = true;
  };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    (previous.get(this) as HTMLElement | null | undefined)?.focus();
    this.dispatchEvent(new Event("close"));
  };
  window.localStorage.clear();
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
  proto.showModal = native.showModal;
  proto.close = native.close;
});

async function openSettings() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  renderWithProviders(
    <AccountDeletionProvider>
      <SettingsView store={fakeIdentityStore({ keyOnDevice: true, seed: null, ephemeral: false })} />
    </AccountDeletionProvider>,
    { store },
  );
  await screen.findByText("sol@solferreira.art");
}

const dot = (path: string) => screen.getByTestId(`${path}.help`);
const noDialog = () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

/** Opens a section's dialog from its "?", which holds the focus as a pressed button does. */
function ask(path: string) {
  dot(path).focus();
  fireEvent.click(dot(path));
  return screen.getByRole("dialog");
}

const WAYS_OUT = [
  { way: "Close", leave: (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Close" })) },
  { way: "the scrim", leave: (dialog: HTMLElement) => fireEvent.click(dialog) },
  {
    way: "Escape, the platform's close request",
    leave: (dialog: HTMLElement) =>
      act(() => {
        if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) (dialog as HTMLDialogElement).close();
      }),
  },
  // A desktop or Safari Back is a plain step in the history, never a close request.
  { way: "the browser's Back", leave: () => window.history.back() },
];

describe.each(SECTIONS)("$title's ? (Settings.md:25-:35)", ({ path, title, says }) => {
  it(":25 trails its section's heading, named by the dialog it opens", async () => {
    await openSettings();
    const heading = within(screen.getByTestId(path)).getByRole("heading", { level: 2, name: title });
    expect(heading).toBe(screen.getByTestId(`${path}.label`));
    expect(heading.nextElementSibling).toBe(dot(path));
    expect(dot(path)).toHaveAccessibleName(title);
    noDialog();
  });

  it(":29 :31 opens the dialog with the rule's one paragraph and Close alone", async () => {
    await openSettings();
    const dialog = ask(path);
    expect(dialog).toHaveAccessibleName(title);
    expect(within(dialog).getByRole("heading", { name: title })).toHaveFocus();
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([says]);
    expect(within(dialog).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close"]);
  });

  it.each(WAYS_OUT)(":35 $way closes it and the page stands as it was", async ({ leave }) => {
    window.history.pushState({ page: "before" }, "");
    window.history.pushState({ page: "settings" }, "");
    await openSettings();
    fireEvent.click(screen.getByTestId("settings.stance.sliders"));
    leave(ask(path));
    await waitFor(noDialog);
    expect(dot(path)).toHaveFocus();
    expect(screen.getByTestId("settings.stance.sliders").querySelector("input")).toBeChecked();
    // No step is left behind, and Settings is never left.
    await waitFor(() => expect(window.history.state).toEqual({ page: "settings" }));
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    // It opens again.
    expect(ask(path)).toHaveAccessibleName(title);
  });
});

describe("the page's lines (Settings.dc.html)", () => {
  it(":25 no other ? stands on the page", async () => {
    await openSettings();
    expect(screen.getAllByText("?").map((mark) => mark.parentElement)).toEqual(SECTIONS.map(({ path }) => dot(path)));
  });

  it(":27 the pad and Sliders carry no second line, nor does Typed values on the board", async () => {
    await openSettings();
    for (const row of ["pad", "sliders", "typed"]) {
      expect(screen.getByTestId(`settings.stance.${row}`)).toBeInTheDocument();
      expect(screen.queryByTestId(`settings.stance.${row}.status`)).not.toBeInTheDocument();
    }
  });

  it("the opinion footnote says the hold alone", async () => {
    await openSettings();
    expect(screen.getByTestId("settings.stance.footnote").textContent).toBe(
      "Press and hold instead, and a small positive one is signed on the spot.",
    );
  });

  it.each(["settings.theme", "settings.reading"])(":33 %s carries no footnote", async (path) => {
    await openSettings();
    expect(screen.getByTestId(path)).toBeInTheDocument();
    expect(screen.queryByTestId(`${path}.footnote`)).not.toBeInTheDocument();
  });

  it("the People footnote says what hiding leaves standing", async () => {
    await openSettings();
    expect(screen.getByTestId("settings.people.footnote").textContent).toBe(
      "Nothing changes for them. Your opinions on them still count in your friends' feeds until you walk them back.",
    );
  });

  it("the four groups wear only paths the board registers", async () => {
    await openSettings();
    const registry = JSON.parse(
      readFileSync(join(process.cwd(), "..", "design", "designs", "canonical", "nodes.json"), "utf8"),
    ) as { screens: Record<string, { nodes: Record<string, unknown> }> };
    const known = registry.screens.Settings!.nodes;
    const worn = ["theme", "stance", "reading", "people"].flatMap((group) =>
      [...screen.getByTestId(`settings.${group}`).querySelectorAll("[data-testid^='settings.']")].map(
        (part) => part.getAttribute("data-testid")!,
      ),
    );
    expect(worn).toContain("settings.stance.help");
    expect(worn).toContain("settings.reading.help");
    expect(worn.filter((path) => !(path in known))).toEqual([]);
  });
});
