// THE GUEST'S ASK AND ITS THREE DOORS (GuestGate.md:33, :35): whichever screen the
// ask rose over, a door opens its page plainly, and Back brings the ask back over
// that screen.

import { act, fireEvent, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tokenStore } from "@/lib/session/token-store";
import { JoinPrompt } from "@/lib/ui/join-prompt";
import { byNode } from "@/test/data-node";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { addressesOf, expectNoLegalDoors, PLAIN_ADDRESSES, theLegalDoors } from "@/test/legal-doors";
import { followed } from "@/test/mock-link";
import { startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { AppShell } from "./shell";

let pathname = "/feed";
const listeners = new Set<() => void>();
vi.mock("next/navigation", () => ({
  usePathname: () =>
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => pathname,
    ),
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => import("@/test/mock-link"));

startMswServer();

/** The window's history as it now stands, the last address on screen. */
function standAt(...history: string[]) {
  historyHolds(...history);
  act(() => {
    pathname = history.at(-1)!.replace(/\?.*$/, "");
    listeners.forEach((listener) => listener());
  });
}

/** A screen that raises the ask itself, as a post's stance or a thread's Reply does. */
function Page() {
  const [asking, setAsking] = useState(false);
  return (
    <main>
      <button onClick={() => setAsking(true)}>Reach</button>
      {asking && <JoinPrompt open onClose={() => setAsking(false)} />}
    </main>
  );
}

const open = (...history: string[]) => {
  standAt(...history);
  return renderWithProviders(
    <AppShell>
      <PageAt />
    </AppShell>,
    { store: tokenStore },
  );
};

/** The router unmounts a page as another opens. */
function PageAt() {
  return <Page key={usePathname()} />;
}

const reach = () => fireEvent.click(screen.getByText("Reach"));
const press = (door: string) => fireEvent.click(screen.getByTestId(`guestGate.legal.${door}`));
// The bottom bar keeps its own ask mounted while it is down.
const asks = () => (screen.queryAllByTestId("join-prompt") as HTMLDialogElement[]).filter((ask) => ask.open);
const asksUp = () => asks().length;
const keepBrowsing = () => fireEvent.click(within(asks()[0]!).getByTestId("join-prompt-dismiss"));

beforeEach(() => {
  window.localStorage.clear();
  followed.length = 0;
});
afterEach(() => {
  act(() => tokenStore.clear());
  historyUnknown();
});

describe("the ask's line of three doors", () => {
  it("stands last in the ask, under its two answers, and nowhere while no ask is up", () => {
    open("/feed");
    expectNoLegalDoors();
    reach();
    const doors = theLegalDoors("guestGate.legal");
    expect(addressesOf(doors)).toEqual(PLAIN_ADDRESSES);
    const line = doors[0]!.parentElement!;
    const [ask] = asks();
    expect(ask!.lastElementChild).toBe(line);
    const answers = within(line.previousElementSibling as HTMLElement);
    expect(answers.getByTestId("join-prompt-dismiss")).toHaveTextContent("Keep browsing");
    // GuestGate.md:15: joining is the filled answer, the quiet one stands first.
    expect(answers.getByTestId("join-prompt-signin").className).toContain("bg-primary");
    expect(answers.getByTestId("join-prompt-dismiss").nextElementSibling).toBe(answers.getByTestId("join-prompt-signin"));
  });

  it.each(["imprint", "privacy", "terms"])("opens /%s, and Back brings the ask back over the screen", (page) => {
    open("/explore", "/posts/p1");
    reach();
    press(page);
    expect(new URL(followed[0]!).pathname).toBe(`/${page}`);
    expect(asksUp()).toBe(0);
    standAt("/explore", "/posts/p1", `/${page}`);
    expect(asksUp()).toBe(0);
    standAt("/explore", "/posts/p1");
    expect(asksUp()).toBe(1);
    keepBrowsing();
    expect(asksUp()).toBe(0);
  });

  it.each(["/feed", "/explore", "/wallet", "/u/ada", "/topics/rust", "/trace/p1", "/reel/p1", "/vouch/v1"])(
    "comes back over %s",
    (screenPath) => {
      open(screenPath);
      reach();
      press("terms");
      standAt(screenPath, "/terms");
      standAt(screenPath);
      expect(asksUp()).toBe(1);
    },
  );

  it("comes back from the ask the bottom bar raised", () => {
    open("/feed");
    fireEvent.click(screen.getByTestId(byNode("feed.bottomBar.composeSlot")));
    expect(asksUp()).toBe(1);
    press("privacy");
    standAt("/feed", "/privacy");
    standAt("/feed");
    expect(asksUp()).toBe(1);
  });

  it("comes back from the ask it brought back, and through two legal pages", () => {
    open("/feed");
    reach();
    press("terms");
    standAt("/feed", "/terms");
    standAt("/feed");
    press("imprint");
    expect(asksUp()).toBe(0);
    standAt("/feed", "/imprint");
    standAt("/feed", "/imprint", "/privacy?from=imprint");
    standAt("/feed", "/imprint");
    expect(asksUp()).toBe(0);
    standAt("/feed");
    expect(asksUp()).toBe(1);
  });
});

describe("the ask stays down", () => {
  const leave = () => {
    open("/feed");
    reach();
    press("terms");
    standAt("/feed", "/terms");
  };

  it("on a later return to the screen it came back over", () => {
    leave();
    standAt("/feed");
    keepBrowsing();
    standAt("/feed", "/posts/p1");
    standAt("/feed");
    expect(asksUp()).toBe(0);
    standAt("/feed", "/terms");
    standAt("/feed");
    expect(asksUp()).toBe(0);
  });

  it("where the reader went on from the legal page", () => {
    leave();
    standAt("/feed", "/terms", "/explore");
    standAt("/feed");
    expect(asksUp()).toBe(0);
  });

  it("where the same screen is opened anew", () => {
    leave();
    standAt("/feed", "/terms", "/feed");
    expect(asksUp()).toBe(0);
  });

  it("once an account signed in meanwhile", () => {
    leave();
    act(() => tokenStore.save({ accessToken: "a", refreshToken: "r", accountId: "acct-9" }));
    standAt("/feed");
    expect(asksUp()).toBe(0);
  });

  it("in a browser that does not say where it stands", () => {
    historyUnknown();
    pathname = "/feed";
    renderWithProviders(
      <AppShell>
        <PageAt />
      </AppShell>,
      { store: tokenStore },
    );
    reach();
    press("terms");
    expect(followed).toHaveLength(1);
    expect(asksUp()).toBe(0);
  });
});
