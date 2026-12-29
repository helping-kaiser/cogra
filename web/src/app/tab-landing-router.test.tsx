// A LANDING OVER THE ROUTER'S OWN QUEUE (SignOutConfirm.md:73-81). What stands
// at the root asks for the reader's first page, and a tab whose account changed
// elsewhere asks for the root; either request can be lost to a navigation asked
// for after it, and an arrival at the address already shown says so to nobody.
// Here the queue drops and commits as Next's does (`test/router-queue.tsx`),
// with the real root and the real gate in front of the pages.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VerifyView } from "@/app/verify/verify-view";
import { AccountDeletionProvider } from "@/lib/deletion/deletion-status";
import { tokenStore } from "@/lib/session/token-store";
import { signOutInAnotherTab, switchInAnotherTab, writeFromAnotherTab } from "@/test/another-tab";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { arrives, askedFor, asksFor, loadsAt, onItsWay, restores, RouterQueue, usePathname } from "@/test/router-queue";

import { AccountFrozenGate } from "./account-frozen-gate";
import { RootView } from "./root-view";

vi.mock("next/navigation", async () => {
  const queue = await import("@/test/router-queue");
  return { useRouter: queue.useRouter, usePathname: queue.usePathname, useSearchParams: queue.useSearchParams };
});

const A = "acct-a";
const B = "acct-b";
const C = "acct-c";

const active = () => tokenStore.activeAccountId();

const verified: string[] = [];
startMswServer(
  gqlLink.mutation("RefreshSession", () => {
    const id = active()!;
    return HttpResponse.json({
      data: {
        refreshSession: {
          __typename: "AuthPayload",
          auth: {
            __typename: "AuthSession",
            accessToken: `access-${id}`,
            refreshToken: `refresh-${id}`,
            user: { __typename: "User", id, accountFreeze: null },
          },
          userErrors: [],
        },
      },
    });
  }),
  gqlLink.query("AccountDeletion", () =>
    HttpResponse.json({
      data: {
        me: { __typename: "User", id: active(), accountFreeze: null, deletionPath: "BY_LINK", accountDeletion: null },
      },
    }),
  ),
  gqlLink.mutation("VerifyEmail", ({ variables }) => {
    verified.push((variables.input as { verificationToken: string }).verificationToken);
    return HttpResponse.json({ data: { verifyEmail: { __typename: "VerifyEmailPayload", ok: true, userErrors: [] } } });
  }),
  gqlLink.query("SettingsAccount", () => HttpResponse.error()),
);

const settle = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
/** Long enough for a request that was lost to be asked for again. */
const SOON = { timeout: 3_000 };

const pressed = vi.fn();
const mounted = vi.fn();
/** Any page a reader types into, and that does something as it opens. */
function Page() {
  useEffect(() => mounted(), []);
  return (
    <>
      <input data-testid="field" />
      <button data-testid="act" onClick={pressed} />
    </>
  );
}

function Routes({ at, children }: { at: string; children: ReactNode }) {
  const path = usePathname();
  if (path === "/") return <RootView landing={<p>the landing</p>} />;
  if (path === at) return <div data-testid="the-page">{children}</div>;
  return (
    <button data-testid="elsewhere" onClick={pressed}>
      {path}
    </button>
  );
}

function open(href: string, page: ReactNode = <Page />) {
  loadsAt(href);
  renderWithProviders(
    <RouterQueue>
      <AccountDeletionProvider>
        <AccountFrozenGate>
          <Routes at={href.split("?")[0]!}>{page}</Routes>
        </AccountFrozenGate>
      </AccountDeletionProvider>
    </RouterQueue>,
    { store: tokenStore },
  );
}

const alsoAsksFor = (href: string) => act(() => asksFor(href));
const comesBack = () => void fireEvent.focus(window);
const standsAt = (path: string) => expect(screen.getByTestId("elsewhere")).toHaveTextContent(path);
const blank = () => {
  expect(screen.queryByTestId("the-page")).toBeNull();
  expect(screen.queryByTestId("elsewhere")).toBeNull();
};

/** The tab on its way to another account's landing, `/` asked for. */
async function landing(href = "/posts/p1", page?: ReactNode) {
  open(href, page);
  await screen.findByTestId("the-page");
  await settle();
  switchInAnotherTab(B);
  comesBack();
  blank();
  expect(onItsWay()).toBe("/");
}

/** The landing's `/` arrives, and the root sends the reader on to the feed. */
async function landsOnTheFeed() {
  await waitFor(() => expect(onItsWay()).toBe("/"), SOON);
  await arrives();
  await waitFor(() => expect(onItsWay()).toBe("/feed"), SOON);
  await arrives();
  standsAt("/feed");
}

beforeEach(() => {
  verified.length = 0;
  pressed.mockReset();
  mounted.mockReset();
  tokenStore.save({ accessToken: `access-${A}`, refreshToken: `refresh-${A}`, accountId: A });
});
afterEach(() => tokenStore.clear());

describe("the root sends the reader on until it is left", () => {
  // The return of a restore, and a key ceremony's end, ask for `/` and may
  // answer once the root already stands (`restore-form.tsx`, `key-ceremony-view.tsx`).
  it("a_late_navigation_to_the_root_itself_leaves_no_empty_page", async () => {
    open("/");
    expect(onItsWay()).toBe("/feed");
    alsoAsksFor("/");
    await arrives();
    blank();
    await waitFor(() => expect(onItsWay()).toBe("/feed"), SOON);
    await arrives();
    standsAt("/feed");
  });

  it("a_restore_out_of_the_back_forward_cache_leaves_no_empty_page", async () => {
    open("/");
    await restores();
    await waitFor(() => expect(onItsWay()).toBe("/feed"), SOON);
    await arrives();
    standsAt("/feed");
  });

  it("asks_once_while_its_request_is_still_on_its_way", async () => {
    open("/");
    await settle(1_300);
    expect(askedFor()).toEqual(["/feed"]);
  });

  it("lands_a_tab_another_account_took_over_through_a_late_navigation_to_the_root", async () => {
    await landing();
    await arrives();
    expect(onItsWay()).toBe("/feed");
    alsoAsksFor("/");
    await arrives();
    blank();
    await waitFor(() => expect(onItsWay()).toBe("/feed"), SOON);
    await arrives();
    standsAt("/feed");
    press(screen.getByTestId("elsewhere"));
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});

/** A whole press, as a pointer makes one. */
function press(target: Element) {
  for (const step of [fireEvent.pointerDown, fireEvent.mouseDown, fireEvent.pointerUp, fireEvent.mouseUp, fireEvent.click]) {
    if (target.isConnected) step(target);
  }
}

describe("a landing discarded without a change of address", () => {
  // HTML Standard, "reactivate a document": the page is made visible first and
  // `pageshow` is fired after, so the landing begins at the first and Next's
  // own restore, at the second, discards it.
  it("is_asked_for_again_as_the_page_shows_out_of_the_back_forward_cache", async () => {
    await landing();
    await restores();
    act(() => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
    expect(onItsWay()).toBe("/");
    await landsOnTheFeed();
  });

  it("is_asked_for_again_after_two_late_answers_to_one_address", async () => {
    await landing();
    for (const late of [1, 2]) {
      alsoAsksFor("/settings?done=password");
      await arrives();
      blank();
      await waitFor(() => expect(onItsWay(), `after answer ${late}`).toBe("/"), SOON);
    }
    await landsOnTheFeed();
  });

  it("is_asked_for_again_at_a_press_once_none_is_on_its_way", async () => {
    await landing();
    press(document.body);
    expect(askedFor()).toEqual(["/"]);
    await restores();
    expect(onItsWay()).toBeNull();
    press(document.body);
    expect(onItsWay()).toBe("/");
    await landsOnTheFeed();
  });
});

describe("a sign-out this tab heard, and a sign-in it has not", () => {
  // One event is all a return or a key gives; a pointer's press is several, and
  // the later ones would hide that the first did nothing.
  it.each<readonly [string, () => unknown]>([
    ["the tab's return", comesBack],
    ["the first event of a press", () => fireEvent.pointerDown(screen.getByTestId("act"))],
    ["a key", () => fireEvent.keyDown(screen.getByTestId("field"), { key: "Enter" })],
  ])("%s_alone_lands_the_tab", async (_what, happens) => {
    open("/posts/p1");
    await screen.findByTestId("field");
    await settle();
    signOutInAnotherTab();
    writeFromAnotherTab(B);
    happens();
    blank();
    await landsOnTheFeed();
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it("one_press_lands_the_tab_and_acts_for_nobody", async () => {
    open("/posts/p1");
    fireEvent.change(await screen.findByTestId("field"), { target: { value: "typed" } });
    await settle();
    signOutInAnotherTab();
    expect(screen.getByTestId("field")).toHaveValue("typed");
    writeFromAnotherTab(B);
    press(screen.getByTestId("act"));
    expect(pressed).not.toHaveBeenCalled();
    blank();
    await landsOnTheFeed();
    expect(mounted).toHaveBeenCalledTimes(1);
    press(screen.getByTestId("elsewhere"));
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});

describe("a page that went for a landing", () => {
  it("a_verification_link_is_sent_once_though_the_session_ends_during_the_landing", async () => {
    await landing("/verify?token=t-1", <VerifyView />);
    expect(verified).toEqual(["t-1"]);
    signOutInAnotherTab();
    blank();
    await settle();
    expect(verified).toEqual(["t-1"]);
    await waitFor(() => expect(onItsWay()).toBe("/"), SOON);
    await arrives();
    expect(await screen.findByText("the landing")).toBeInTheDocument();
    expect(verified).toEqual(["t-1"]);
  });

  it("never_comes_back_and_acts_again_whoever_the_session_becomes", async () => {
    await landing();
    signOutInAnotherTab();
    await settle();
    switchInAnotherTab(A);
    await settle();
    comesBack();
    blank();
    await landsOnTheFeed();
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a third account", C],
    ["its opener again", A],
  ])("lands_for_%s_once_that_one_is_active_during_the_landing", async (_who, account) => {
    await landing();
    switchInAnotherTab(account);
    comesBack();
    press(document.body);
    blank();
    await landsOnTheFeed();
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(active()).toBe(account);
    press(screen.getByTestId("elsewhere"));
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(onItsWay()).toBeNull();
  });
});
