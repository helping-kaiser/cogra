// Who sees what at the web's root (Landing.md:5-9, :47).

import { act, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INSTALLED_APP_QUERY } from "@/lib/session/installed-app";
import { SessionProvider } from "@/lib/session/provider";
import { createTokenStore } from "@/lib/session/token-store";
import { stubMatchMedia } from "@/test/match-media";
import { startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import manifest from "./manifest";
import { RootView } from "./root-view";

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

startMswServer();

const drawn = vi.fn();
/** Stands in for the landing and counts every time it is drawn at all. */
function Landing() {
  drawn();
  return <p>the landing</p>;
}
const root = <RootView landing={<Landing />} />;

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

beforeEach(() => {
  replace.mockClear();
  drawn.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the web's root", () => {
  it("shows the landing to a signed-out reader in a browser", async () => {
    stubMatchMedia();
    renderWithProviders(root, { hydrate: true });
    expect(await screen.findByText("the landing")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the landing in a browser that has no matchMedia to ask", async () => {
    renderWithProviders(root);
    expect(await screen.findByText("the landing")).toBeInTheDocument();
  });

  it.each<[string, string[]]>([
    ["a browser", []],
    ["the installed app", [INSTALLED_APP_QUERY]],
  ])("lands a signed-in reader on the feed in %s, never drawing the landing", async (_where, queries) => {
    stubMatchMedia(...queries);
    renderWithProviders(root, { store: signedInStore(), hydrate: true });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/feed"));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(drawn).not.toHaveBeenCalled();
  });

  it("opens the sign-in screen in the installed app signed out, never drawing the landing", async () => {
    stubMatchMedia(INSTALLED_APP_QUERY);
    renderWithProviders(root, { hydrate: true });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(drawn).not.toHaveBeenCalled();
  });

  it("stands an empty frame until the session is read", () => {
    const html = renderToString(<SessionProvider store={createTokenStore()}>{root}</SessionProvider>);
    expect(html).toMatch(/^<main aria-busy="true"[^>]*><\/main>$/);
    expect(drawn).not.toHaveBeenCalled();
  });

  it("leaves the landing for the feed when a session begins in another tab", async () => {
    stubMatchMedia();
    const { store } = renderWithProviders(root);
    await screen.findByText("the landing");
    act(() => store.save({ accessToken: "a", refreshToken: "r", accountId: "acct-1" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/feed"));
    expect(screen.queryByText("the landing")).not.toBeInTheDocument();
  });

  it("reads the display mode the manifest opens the app in", () => {
    expect(INSTALLED_APP_QUERY).toBe(`(display-mode: ${manifest().display})`);
  });
});
