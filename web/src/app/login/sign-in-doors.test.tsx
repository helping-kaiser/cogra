// HOW THE SIGN-IN SCREEN IS LEFT (SignIn.md:3, :91-101), in the installed web
// app and in a browser tab. What lies beneath is said by the Navigation API's
// stand-in; the entries, the traversals and the popstate are jsdom's own.

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INSTALLED_APP_QUERY } from "@/lib/session/installed-app";
import { createTokenStore } from "@/lib/session/token-store";
import { historyHolds, historyUnknown } from "@/test/history-beneath";
import { stubMatchMedia } from "@/test/match-media";
import { gqlLink, startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { LoginForm } from "./login-form";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
}));

const server = startMswServer();

const LAYER = "/join/0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const OVER_LAYER = "/login?from=join&invite=0198c9a2-1f6b-7c31-9d70-3a4f5b6c7d8e";
const HOME = window.location.href;

/** jsdom traverses on timers, so every settle waits them out. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

/** Whether the entry the browser is on was added by the screen for its Back. */
const onAddedEntry = () => (window.history.state as { cograStage?: unknown } | null)?.cograStage !== undefined;

/** Opens the addresses one after another, the last one the sign-in on screen. */
function opened(...paths: string[]) {
  for (const path of paths) window.history.pushState({ opened: path }, "", path);
  historyHolds(...paths);
}

async function pressBack() {
  act(() => window.history.back());
  await settle();
}

function signedIn() {
  const store = createTokenStore();
  store.save({ accessToken: "access-0", refreshToken: "refresh-0", accountId: "acct-0" });
  return store;
}

const arrow = () => screen.queryByTestId("signIn.header.back");

function press() {
  fireEvent.change(screen.getByTestId("signIn.email.input"), { target: { value: "user@example.com" } });
  fireEvent.change(screen.getByTestId("signIn.password.input"), { target: { value: "correct horse battery" } });
  fireEvent.click(screen.getByTestId("signIn.commit.action"));
}

beforeEach(() => {
  window.localStorage.clear();
  replace.mockClear();
});

afterEach(async () => {
  cleanup();
  await settle();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  historyUnknown();
  window.history.pushState(null, "", HOME);
});

describe("leaving sign-in in the installed web app", () => {
  beforeEach(() => {
    stubMatchMedia(INSTALLED_APP_QUERY);
  });

  it("the_arrow_links_to_the_bare_feed_when_sign_in_opened_from_inside", () => {
    opened("/feed", "/posts/p1", "/login");
    renderWithProviders(<LoginForm />);
    expect(arrow()).toHaveAttribute("href", "/feed");
    expect(arrow()).toHaveAccessibleName("Back");
  });

  it("the_arrow_stands_on_a_cold_load_once_the_browser_has_answered", async () => {
    opened("/feed", "/login");
    renderWithProviders(<LoginForm />, { hydrate: true });
    await waitFor(() => expect(arrow()).toHaveAttribute("href", "/feed"));
  });

  it.each<[string, string[]]>([
    ["with nothing beneath", ["/login"]],
    ["with only its own reset page beneath", ["/login", "/reset", "/login"]],
  ])("the_first_screen_has_no_arrow_and_leaves_back_to_the_platform_%s", async (_case, paths) => {
    opened(...paths);
    const before = window.history.length;
    renderWithProviders(<LoginForm />);
    await settle();
    expect(screen.getByTestId("signIn.header")).toBeInTheDocument();
    expect(arrow()).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
    await pressBack();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a_browser_that_cannot_say_what_is_beneath_gets_no_arrow_and_no_entry", async () => {
    opened("/feed", "/login");
    historyUnknown();
    const before = window.history.length;
    renderWithProviders(<LoginForm />);
    await settle();
    expect(arrow()).not.toBeInTheDocument();
    expect(window.history.length).toBe(before);
  });

  it("system_back_opens_what_the_arrow_links_to_and_never_the_page_beneath", async () => {
    opened("/feed", "/posts/p1", "/login");
    renderWithProviders(<LoginForm />);
    await settle();
    expect(onAddedEntry()).toBe(true);
    await pressBack();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/feed");
    // Still on sign-in's own entry, which the feed replaces: a second Back
    // from the feed leaves, rather than finding sign-in again.
    expect(window.location.pathname).toBe("/login");
    expect(onAddedEntry()).toBe(false);
  });

  // SignIn.md:83 — the ways out refuse a press while the sign-in is out.
  it("system_back_is_refused_while_the_sign_in_is_out_and_works_after", async () => {
    let answer: () => void = () => {};
    server.use(
      gqlLink.mutation("LogIn", async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.error();
      }),
    );
    opened("/feed", "/login");
    renderWithProviders(<LoginForm />);
    press();
    await waitFor(() => expect(arrow()).toHaveAttribute("aria-disabled", "true"));
    await pressBack();
    expect(replace).not.toHaveBeenCalled();
    expect(onAddedEntry()).toBe(true);
    answer();
    await screen.findByTestId("signIn.fault");
    await pressBack();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/feed");
  });

  it("system_back_over_the_join_layer_brings_the_form_back", async () => {
    opened("/feed", LAYER, OVER_LAYER);
    const before = window.history.length;
    renderWithProviders(<LoginForm joinLayer={LAYER} />, { store: signedIn() });
    await settle();
    // The step beneath is the form itself, so nothing is put in between.
    expect(window.history.length).toBe(before);
    expect(arrow()).toHaveAttribute("href", LAYER);
    await pressBack();
    expect(window.location.pathname).toBe(LAYER);
    expect(replace).not.toHaveBeenCalled();
  });

  it("system_back_over_the_join_layer_opened_cold_opens_the_form", async () => {
    opened(OVER_LAYER);
    renderWithProviders(<LoginForm joinLayer={LAYER} />, { store: signedIn() });
    await settle();
    await pressBack();
    expect(replace).toHaveBeenCalledExactlyOnceWith(LAYER);
  });

  // A signed-in reader who steps back onto sign-in is sent on; an entry added
  // here would hold them in a circle.
  it("adds_no_entry_for_a_reader_already_signed_in", async () => {
    opened("/feed", "/login");
    renderWithProviders(<LoginForm />, { store: signedIn() });
    await settle();
    expect(onAddedEntry()).toBe(false);
    expect(replace).toHaveBeenCalledWith("/");
  });

  // The landing of a sign-in is under way: a traversal then would cancel it.
  it("a_session_beginning_here_moves_nothing_in_the_history", async () => {
    opened("/feed", "/login");
    const { store } = renderWithProviders(<LoginForm />);
    await settle();
    const go = vi.spyOn(window.history, "go");
    act(() => store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" }));
    await settle();
    expect(replace).toHaveBeenCalledWith("/");
    expect(replace).not.toHaveBeenCalledWith("/feed");
    expect(go).not.toHaveBeenCalled();
    expect(onAddedEntry()).toBe(true);
  });
});

describe("leaving sign-in in a browser tab", () => {
  it.each<[string, string[], string | null, string]>([
    ["opened from inside", ["/feed", "/posts/p1", "/login"], null, "/"],
    ["opened first", ["/login"], null, "/"],
    ["over the join layer", ["/feed", LAYER, OVER_LAYER], LAYER, LAYER],
    ["over the join layer, cold", [OVER_LAYER], LAYER, LAYER],
  ])("adds_no_entry_and_registers_no_back_handler_%s", async (_case, paths, joinLayer, target) => {
    stubMatchMedia();
    opened(...paths);
    const push = vi.spyOn(window.history, "pushState");
    const go = vi.spyOn(window.history, "go");
    const listen = vi.spyOn(window, "addEventListener");
    renderWithProviders(<LoginForm joinLayer={joinLayer} />, {
      store: joinLayer === null ? undefined : signedIn(),
    });
    await settle();
    expect(arrow()).toHaveAttribute("href", target);
    expect(push).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(listen.mock.calls.map(([type]) => type)).not.toContain("popstate");
    await pressBack();
    expect(replace).not.toHaveBeenCalled();
  });
});
