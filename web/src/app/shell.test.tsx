import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { notificationsHref } from "@/lib/notifications/origin";
import { createTokenStore } from "@/lib/session/token-store";
import { carrySnackbar, resetCarriedSnackbarForTests } from "@/lib/ui/carried-snackbar";
import { useScrollHost } from "@/lib/ui/scroll-host";
import { usePinnedPlace, type ScrollPlace } from "@/lib/ui/scroll-pin";
import { BodyRegion } from "@/lib/ui/post-media";
import { byNode } from "@/test/data-node";
import { startMswServer } from "@/test/msw";
import { renderWithProviders } from "@/test/providers";
import { AppShell } from "./shell";

let pathname = "/feed";
let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  useSearchParams: () => new URLSearchParams(search),
}));

startMswServer();

function signedInStore() {
  const store = createTokenStore();
  store.save({ accessToken: "access-1", refreshToken: "refresh-1", accountId: "acct-1" });
  return store;
}

beforeEach(() => {
  window.localStorage.clear();
  pathname = "/feed";
  search = "";
});

describe("AppShell", () => {
  // A dead invite link lands a guest on the landing (Main.md:19).
  it.each(["/", "/feed"])("says a carried snackbar on %s signed out", (path) => {
    pathname = path;
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    act(() => carrySnackbar("Said here."));
    expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("Said here.");
    resetCarriedSnackbarForTests();
  });

  it("frames a signed-in viewer with the bottom bar", async () => {
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const nav = await screen.findByTestId(byNode("feed.bottomBar"));
    expect(nav).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.bottomBar.feedSlot"))).toHaveAttribute("href", "/feed");
    expect(screen.getByTestId(byNode("feed.bottomBar.composeSlot"))).toHaveAttribute("href", "/compose");
    expect(screen.getByTestId(byNode("feed.bottomBar.profileSlot"))).toHaveAttribute("href", "/profile");
    // The active tab is marked for assistive tech.
    expect(screen.getByTestId(byNode("feed.bottomBar.feedSlot"))).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId(byNode("feed.bottomBar.profileSlot"))).not.toHaveAttribute("aria-current");
  });

  // The bar is drawn once, by the shell, but its node is the SCREEN's
  // (`design/designs/canonical/nodes.json`): a registered screen names it by its
  // own prefix, and a screen not registered yet keeps the bar's own ids.
  it.each([
    ["/feed", "feed.bottomBar"],
    ["/posts/post-1", "postDetail.bottomBar"],
    ["/explore", "explore.bottomBar"],
    ["/profile", "profile.bottomBar"],
    ["/u/alice", "profile.bottomBar"],
    // History.md:145: the bar keeps lit the root History was opened from.
    ["/history", "history.bottomBar"],
    // The opinions page under either root (nodes.json `profileStances`, round 26).
    ["/profile/opinions", "profileStances.bottomBar"],
    ["/u/ada/opinions", "profileStances.bottomBar"],
    // WalletComingSoon registers its bar (round 23).
    ["/wallet", "wallet.bottomBar"],
  ])("names the bar on the registered screen %s after it", async (path, bar) => {
    pathname = path;
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByTestId(byNode(bar))).toBeInTheDocument();
    for (const slot of ["feedSlot", "searchSlot", "composeSlot", "walletSlot", "profileSlot"]) {
      expect(screen.getByTestId(byNode(`${bar}.${slot}`))).toBeInTheDocument();
    }
    expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument();
  });

  it.each(["/posts/post-1/edit"])(
    "keeps the bar's own ids on %s, whose screen is not registered",
    async (path) => {
      pathname = path;
      renderWithProviders(
        <AppShell>
          <p>content</p>
        </AppShell>,
        { store: signedInStore() },
      );
      expect(await screen.findByTestId("bottom-nav")).toBeInTheDocument();
      expect(screen.getByTestId("nav-feed")).toBeInTheDocument();
    },
  );

  it("keeps the profile slot lit on /history (History.md:145)", async () => {
    pathname = "/history";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByTestId(byNode("history.bottomBar.profileSlot"))).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  // THE OPINIONS PAGE KEEPS LIT THE ROOT ITS PROFILE WAS OPENED FROM
  // (ProfileStances.md:49, Feed from the feed).
  it.each([
    ["/profile/opinions", "", "/profile"],
    ["/u/ada/opinions", "", "/feed"],
    ["/u/ada/opinions", "from=saved", "/profile"],
    ["/u/ada/opinions", "from=search", "/explore"],
    // A row's person opened from the reader's own page stays in the Profile stack.
    ["/u/tobias", "from=opinions", "/profile"],
    // Someone's page opened with no origin of its own is Feed's.
    ["/u/tobias", "from=opinions.by%3Aada", "/feed"],
    // STACK OWNERSHIP (readme §4; ProfileStances.md:51, round 26): a person
    // opened from someone else's opinions page keeps the root that page's
    // stack began in — never Feed by default.
    ["/u/tobias", "from=opinions%3Aada%2Fsaved", "/profile"],
    ["/u/tobias", "from=opinions.by%3Aada%2Fsearch", "/explore"],
    ["/u/tobias", "from=opinions%3Amira%2Fopinions.by%3Aada%2Fhistory", "/profile"],
    ["/u/ada/opinions", "from=opinions%3Amira%2Fsaved", "/profile"],
  ])("lights the root on %s?%s whose slot goes to %s", async (path, query, root) => {
    pathname = path;
    search = query;
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { current: "page" })).toHaveAttribute("href", root);
  });

  it("marks the profile tab on /profile", async () => {
    pathname = "/profile";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByTestId(byNode("profile.bottomBar.profileSlot"))).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("frames an anonymous reader with the same bar, gated slots asking instead of bouncing", async () => {
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    const nav = await screen.findByTestId(byNode("feed.bottomBar"));
    expect(nav).toBeInTheDocument();
    expect(screen.getByTestId(byNode("feed.bottomBar.feedSlot"))).toHaveAttribute("href", "/feed");

    // A gated slot opens the prompt in place; the read stays behind it.
    fireEvent.click(screen.getByTestId(byNode("feed.bottomBar.composeSlot")));
    const prompt = screen.getByTestId("join-prompt") as HTMLDialogElement;
    expect(prompt.open).toBe(true);
    expect(screen.getByTestId("join-prompt-signin")).toHaveAttribute("href", "/login");
    expect(screen.getByText("content")).toBeInTheDocument();

    // Keep browsing closes it; nothing navigated.
    fireEvent.click(screen.getByTestId("join-prompt-dismiss"));
    await waitFor(() => expect(prompt.open).toBe(false));

    // The profile slot asks the same way.
    fireEvent.click(screen.getByTestId(byNode("feed.bottomBar.profileSlot")));
    expect(prompt.open).toBe(true);
  });

  // Every veil under the shell asks before it unveils (ShowSensitiveConfirm.md).
  it("mounts the veil gate over every screen", () => {
    renderWithProviders(
      <AppShell>
        <BodyRegion veiled testId="body" nodeId="post-1" signature="SENSITIVE|SENSITIVE">
          <p>the body</p>
        </BodyRegion>
      </AppShell>,
      { store: signedInStore() },
    );
    fireEvent.click(screen.getByTestId("body-veil-reveal"));
    expect(screen.getByTestId(byNode("feed.dialog"))).toBeInTheDocument();
    expect(screen.getByTestId("body-veil")).toBeInTheDocument();
  });

  // A DRILL-IN KEEPS ITS ORIGIN'S ROOT LIT (PostDetail.md:57-59;
  // ProfileOther.md:11; BottomNav.prompt.md, jakob 2026-10-06): from the feed,
  // a link or a notification the Feed; from a Saved row the Profile Saved
  // hangs from. Someone's profile is a drill-in exactly as a post is.
  it.each([
    ["/posts/post-1", "", "feedSlot"],
    ["/posts/post-1", "from=notifications", "feedSlot"],
    ["/posts/post-1", "from=saved", "profileSlot"],
    // A post opened from your own profile's chronicle hangs off Profile.
    ["/posts/post-1", "from=profile", "profileSlot"],
    ["/posts/post-1", "from=u:alice", "feedSlot"],
    ["/u/alice", "", "feedSlot"],
    ["/u/alice", "from=saved", "profileSlot"],
    // A History card's doors hang off Profile, as Saved's do.
    ["/posts/post-1", "from=history", "profileSlot"],
    ["/u/alice", "from=history", "profileSlot"],
    // A search result keeps Explore lit (BottomNav.prompt.md: "opened from
    // Explore lights Explore"; ExplorePerson.md:23).
    ["/posts/post-1", "from=search", "searchSlot"],
    ["/u/alice", "from=search", "searchSlot"],
  ])("lights the drill-in's origin root (%s %s)", async (path, query, lit) => {
    pathname = path;
    search = query;
    const bar = path === "/u/alice" ? "profile.bottomBar" : "postDetail.bottomBar";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const unlit = lit === "feedSlot" ? "profileSlot" : "feedSlot";
    expect(await screen.findByTestId(byNode(`${bar}.${lit}`))).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByTestId(byNode(`${bar}.${unlit}`))).not.toHaveAttribute("aria-current");
  });

  // THE CHAIN, COMPLETED (jakob 2026-11-10; BottomNav.prompt.md: "A screen
  // belongs to the stack it was opened from whatever its subject … The
  // originating root stays lit on a drill-in"): a door out of someone's
  // profile, a tag's page, the stream or a post's detail by its score keeps lit
  // the root that page's own stack began in — the origin its token carries —
  // and a token carrying none is the feed's.
  it.each([
    // Someone's profile (W-ORIGIN-CHAIN-U).
    ["/posts/post-1", "from=u%3Aada", "/feed"],
    ["/posts/post-1", "from=u%3Aada%2Fsaved", "/profile"],
    ["/posts/post-1", "from=u%3Aada%2Fsearch", "/explore"],
    ["/posts/post-1", "from=u%3Aada%2Fopinions%3Atobias%2Fhistory", "/profile"],
    ["/u/alice", "from=u%3Aada%2Fsearch", "/explore"],
    ["/trace/post-1", "from=u%3Aada%2Fsaved&kind=POST", "/profile"],
    // A tag's page, grandfathered: what it opens keeps the page's own root.
    ["/posts/post-1", "from=tag%3Acoast", "/feed"],
    ["/posts/post-1", "from=tag%3Acoast%2Ffeed", "/feed"],
    ["/posts/post-1", "from=tag%3Acoast%2Fsearch", "/explore"],
    ["/posts/post-1", "from=tag%3Acoast%2Fhistory", "/profile"],
    ["/u/alice", "from=tag%3Acoast%2Fu%3Aada%2Fsaved", "/profile"],
    ["/trace/post-1", "from=tag%3Acoast%2Fsearch&kind=POST", "/explore"],
    // A post's detail as the score's origin: the detail's own.
    ["/trace/post-1", "from=post%3Apost-1&kind=POST", "/feed"],
    ["/trace/post-1", "from=post%3Apost-1%3Asaved&kind=POST", "/profile"],
    ["/trace/post-1", "from=post%3Apost-1%3Atag%3Acoast%2Fsearch&kind=POST", "/explore"],
    // The stream's doors (W-STREAM-DOOR-ROOT): the list the stream narrowed.
    ["/posts/post-1", "from=stream%3Av2", "/feed"],
    ["/posts/post-1", "from=stream%3Av2%2Fsaved", "/profile"],
    ["/u/alice", "from=stream%3Av2%2Fhistory", "/profile"],
    ["/u/alice", "from=stream%3Av2%2Fu%3Aada%2Fsearch", "/explore"],
    // A post's detail as an origin (its author chip, opinions, references
    // and tags-and-references sheet): the detail's own.
    ["/u/alice", "from=post%3Apost-1", "/feed"],
    ["/u/alice", "from=post%3Apost-1%3Asaved", "/profile"],
    ["/posts/post-2", "from=tag%3Acoast%2Fpost%3Apost-1%3Asearch", "/explore"],
    // A tag page opened from Explore at rest or Your topics, Explore's
    // subpage, is Explore's stack (readme §4, "a tag page stays lit on the
    // root it was opened from").
    ["/posts/post-1", "from=tag%3Acoast%2FyourTopics", "/explore"],
    ["/posts/post-1", "from=tag%3Acoast%2Fexplore", "/explore"],
  ])("keeps the chained origin's root lit on %s?%s, its slot going to %s", async (path, query, root) => {
    pathname = path;
    search = query;
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { current: "page" })).toHaveAttribute("href", root);
  });

  // EXPLORE AND THE WALLET'S DOOR ARE TAB ROOTS, read by every viewer
  // (Explore.md:35-39; WalletComingSoon.md:3, :5, :9): the bar stands with
  // their own slot lit, each registered bar wearing its screen's node.
  it.each([
    ["/explore", "searchSlot", true],
    ["/explore", "searchSlot", false],
    ["/wallet", "walletSlot", true],
    ["/wallet", "walletSlot", false],
  ] as const)("frames the %s root with its %s lit (signed in: %s)", async (path, slot, signedIn) => {
    pathname = path;
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      signedIn ? { store: signedInStore() } : {},
    );
    const prefix = path === "/explore" ? "explore" : "wallet";
    const lit = await screen.findByTestId(byNode(`${prefix}.bottomBar.${slot}`));
    expect(lit).toHaveAttribute("aria-current", "page");
  });

  // THE LADDER AT A ROOT (Explore.md:43; WalletComingSoon.md:19-21): scrolled,
  // the slot's tap brings the root to its top; at the top it changes nothing.
  it("the_explore_slot_at_its_root_goes_to_the_top_and_at_the_top_does_nothing", async () => {
    pathname = "/explore";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const scroller = await screen.findByTestId("app-scroller");
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo as typeof scroller.scrollTo;
    const slot = screen.getByTestId(byNode("explore.bottomBar.searchSlot"));
    fireEvent.click(slot);
    expect(scrollTo).not.toHaveBeenCalled();
    scroller.scrollTop = 400;
    const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(slot, tap);
    expect(tap.defaultPrevented).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  // The bar is chrome by structure: a viewport-tall column, a scrolling
  // middle, the band as the column's last child. A `fixed` band is laid out
  // against a mobile browser's layout viewport and slides under the fold on a
  // long page — which is what a long post detail did.
  it("hangs the bar off a viewport-tall column whose middle scrolls", async () => {
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    const scroller = await screen.findByTestId("app-scroller");
    expect(scroller.className).toContain("overflow-y-auto");
    expect(scroller.className).toContain("flex-1");
    // The column fills a body the root layout pins to the dynamic viewport.
    expect(scroller.parentElement?.className).toContain("h-full");
    // The content scrolls INSIDE that middle; the band is its sibling, so no
    // amount of content can reach it.
    expect(scroller).toContainElement(screen.getByText("content"));
    expect(scroller).not.toContainElement(screen.getByTestId(byNode("feed.bottomBar")));
  });

  // A cold load — a typed address, a reload — mounts the shell and the surface
  // in one commit, and the shell's scroller ref attaches after the surface's
  // layout effects. A surface that pins its place still records it on the
  // shell's scroller, as it does when it arrives after the shell stood.
  it("hands its scroller to a surface mounted in the same commit", async () => {
    const places: ScrollPlace[] = [];
    function Surface() {
      usePinnedPlace({ host: useScrollHost(), place: null, record: (at) => places.push(at) });
      return <p>content</p>;
    }
    renderWithProviders(
      <AppShell>
        <Surface />
      </AppShell>,
      { store: signedInStore() },
    );
    const scroller = await screen.findByTestId("app-scroller");
    scroller.scrollTop = 1240;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(places.at(-1)?.offset).toBe(1240));
  });

  // `/settings/report`: ReportProblem.md:13, no bottom bar.
  it.each(["/compose", "/profile/edit", "/profile/picture", "/settings", "/settings/key", "/settings/report", "/invites", "/key", "/restore"])(
    "leaves the task flow %s without the bar",
    async (path) => {
      pathname = path;
      renderWithProviders(
        <AppShell>
          <p>content</p>
        </AppShell>,
        { store: signedInStore() },
      );
      expect(await screen.findByText("content")).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument(),
      );
    },
  );

  // YourTopics.md:17: Your topics carries no bottom bar — a subpage of Explore
  // a reader arrives at, reads and leaves (TagPage's arrangement). Its sibling
  // root carries one, so the session has settled when the subpage is asked.
  it("leaves Your topics, Explore's subpage, without the bar", async () => {
    pathname = "/explore";
    const { unmount } = renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByTestId(byNode("explore.bottomBar"))).toBeInTheDocument();
    unmount();
    pathname = "/explore/topics";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByText("content")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("keeps the bar off the front door", async () => {
    pathname = "/";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(await screen.findByText("content")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument(),
    );
  });

  it("keeps the bar off the own profile until the gate passes", async () => {
    pathname = "/profile";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(await screen.findByText("content")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument(),
    );
  });

  it("keeps the bar off the auth surfaces", async () => {
    pathname = "/login";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
    );
    expect(await screen.findByText("content")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("bottom-nav")).not.toBeInTheDocument(),
    );
  });

  // Notifications.md:27 — the bar keeps lit the slot of the root the bell was
  // tapped on, under the list's own registered bar node.
  it.each([
    ["feed", "notifications.bottomBar.feedSlot"],
    ["profile", "notifications.bottomBar.profileSlot"],
  ] as const)("the_originating_root_stays_lit from %s", async (root, slot) => {
    notificationsHref(root);
    pathname = "/notifications";
    renderWithProviders(
      <AppShell>
        <p>content</p>
      </AppShell>,
      { store: signedInStore() },
    );
    expect(await screen.findByTestId(byNode(slot))).toHaveAttribute("aria-current", "page");
  });
});
