import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resetReaderStateForTests, settleReaderState } from "@/lib/session/reader-state";
import { ALL_SLOTS, BottomNav } from "./bottom-nav";
import { CarriedSnackbar } from "./carried-snackbar";

describe("BottomNav", () => {
  // Every canonical board draws five slots, and V1.0 carries all five
  // (BottomNav.jsx; readme §13, the V1.0 scope cut): the search slot opens
  // Explore, the wallet slot its coming-soon door.
  it("names the five slots the boards are drawn against", () => {
    expect(ALL_SLOTS).toEqual(["feed", "search", "compose", "wallet", "profile"]);
  });

  it("the_v1_bar_carries_all_five_slots_by_default", () => {
    render(<BottomNav active="feed" signedIn />);
    const slots = screen.getAllByRole("link").map((link) => link.getAttribute("data-testid"));
    expect(slots).toEqual(["nav-feed", "nav-search", "nav-compose", "nav-wallet", "nav-profile"]);
    expect(screen.getByTestId("nav-search")).toHaveAttribute("href", "/explore");
    expect(screen.getByTestId("nav-search")).toHaveTextContent("Explore");
    expect(screen.getByTestId("nav-wallet")).toHaveAttribute("href", "/wallet");
    expect(screen.getByTestId("nav-wallet")).toHaveTextContent("Wallet");
  });

  // WalletComingSoon.md:3 — the wallet slot's tap opens the door and lights
  // the slot, never does nothing.
  it("lights_the_wallet_slot_on_its_door", () => {
    render(<BottomNav active="wallet" signedIn />);
    expect(screen.getByTestId("nav-wallet")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("nav-search")).not.toHaveAttribute("aria-current");
  });

  // A word is never shortened to an ellipsis; up to 1.3× the bar is as it was.
  it("never ellipsizes a word", () => {
    render(<BottomNav active="feed" signedIn />);
    const slot = screen.getByTestId("nav-feed");
    expect(slot.className).not.toContain("truncate");
    expect(slot.className).toContain("whitespace-normal");
    expect(slot.className).toContain("break-words");
  });

  // ABOVE 1.3× THE WORDS DROP (jakob 2026-11-23, seam 411 (c)): the drawn word
  // is the part that drops, so it is print only, and every slot — member,
  // applicant, guest — carries its word as its own accessible name.
  describe("the words above 1.3×", () => {
    const WORDS = { feed: "Feed", search: "Explore", compose: "New post", wallet: "Wallet", profile: "Profile" };
    afterEach(() => resetReaderStateForTests());

    it.each([
      ["a member", true, "MEMBER"],
      ["an applicant", true, "APPLICANT"],
      ["a guest", false, null],
    ] as const)("every_slot_keeps_its_word_as_its_own_accessible_name_for_%s", (_who, signedIn, state) => {
      settleReaderState(state);
      render(<BottomNav active="feed" signedIn={signedIn} />);
      for (const [slot, word] of Object.entries(WORDS)) {
        const element = screen.getByTestId(`nav-${slot}`);
        expect(element).toHaveAttribute("aria-label", word);
        expect(element).toHaveAccessibleName(word);
        expect(element.className).toContain("cg-bar-slot");
      }
      expect(screen.getByTestId("nav-feed")).toHaveAttribute("aria-current", "page");
    });

    it("the_drawn_word_is_the_part_that_drops_and_is_print_only", () => {
      render(<BottomNav active="feed" signedIn />);
      for (const [slot, word] of Object.entries(WORDS)) {
        if (slot === "compose") continue;
        const drawn = screen.getByTestId(`nav-${slot}`).querySelector(".cg-bar-word");
        expect(drawn).toHaveTextContent(word);
        expect(drawn).toHaveAttribute("aria-hidden", "true");
      }
      expect(screen.getByTestId("nav-compose").querySelector(".cg-bar-compose")).not.toBeNull();
    });

    // The comparison itself is CSS; jsdom evaluates neither `sign()` nor a
    // style query, so the rule is pinned here and measured in a browser.
    it("the_rule_drops_the_words_past_a_root_of_20_8px_and_keeps_the_1x_geometry", () => {
      const css = readFileSync(join(process.cwd(), "src", "app", "tokens-2.css"), "utf8");
      expect(css).toMatch(/@property --cg-text-past-bar \{\s*syntax: "<number>";\s*inherits: true;\s*initial-value: 0;/);
      expect(css).toContain("--cg-text-past-bar: max(0, sign(1rem - 20.8px));");
      const rule = css.slice(css.indexOf("@container style(--cg-text-past-bar: 1)"));
      expect(rule).toMatch(/\.cg-bar-word \{\s*display: none;/);
      expect(rule).toMatch(/\.cg-bar-slot \{\s*padding-block: 8px 0;\s*gap: 0;/);
      expect(rule).toMatch(/\.cg-bar-compose \{\s*width: 40px;\s*height: 40px;/);
    });
  });

  // 64px band, hairline top border, safe-area padding — and the height read as
  // the token, not respelled.
  it("keeps the 64px band and its hairline", () => {
    render(<BottomNav active="feed" signedIn />);
    const bar = screen.getByTestId("bottom-nav");
    expect(bar.className).toContain("min-h-[var(--bottom-bar-height)]");
    expect(bar.className).toContain("border-t");
    expect(bar.className).toContain("border-outline-variant");
    expect(bar.className).toContain("bg-surface-container");
    expect(bar.className).toContain("pb-[env(safe-area-inset-bottom)]");
  });

  // The shell pins the bar by being a viewport-tall column with a scrolling
  // middle; a `fixed` band is laid out against a mobile browser's layout
  // viewport and slides under the fold on a long page. It must never come back.
  it("stays in flow and gives no height to the scroller beside it", () => {
    render(<BottomNav active="feed" signedIn />);
    const bar = screen.getByTestId("bottom-nav");
    expect(bar.className).toContain("flex-none");
    expect(bar.className).not.toContain("fixed");
  });

  // Selection shows in colour and in the filled icon cut — never an indicator
  // pill, and never colour alone: `aria-current` carries it for a reader who
  // sees none of it.
  // BottomNav.jsx (jakob 2026-12-16): the lit slot's icon and word take
  // `primary`, the unlit ones keep `onSurfaceVariant`.
  it("marks the active slot in colour and in the record", () => {
    const { rerender } = render(<BottomNav active="profile" signedIn />);
    expect(screen.getByTestId("nav-profile")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("nav-profile").className.split(" ")).toContain("text-primary");
    expect(screen.getByTestId("nav-profile").className).not.toContain("text-on-surface");
    for (const slot of ["feed", "search", "wallet"]) {
      expect(screen.getByTestId(`nav-${slot}`), slot).not.toHaveAttribute("aria-current");
      expect(screen.getByTestId(`nav-${slot}`).className.split(" "), slot).toContain("text-on-surface-variant");
      expect(screen.getByTestId(`nav-${slot}`).className, slot).not.toContain("text-primary");
    }
    // The `+` keeps its own disc and glyph, never the lit tone.
    expect(screen.getByTestId("nav-compose").className).not.toContain("text-primary");

    rerender(<BottomNav active={null} signedIn />);
    expect(screen.getByTestId("nav-profile")).not.toHaveAttribute("aria-current");
  });

  // BottomNav.jsx (jakob 2026-12-16): the lit slot's word is 700, the others
  // keep the label's 500. The weight is read off the slot's own aria-current.
  it("bottomnav_jsx_the_lit_slots_word_alone_is_bold", () => {
    const css = readFileSync(join(process.cwd(), "src", "app", "tokens-2.css"), "utf8");
    expect(css).toMatch(/\.cg-bar-slot\[aria-current="page"\] \.cg-bar-word \{\s*font-weight: 700;\s*\}/);
    render(<BottomNav active="search" signedIn />);
    const lit = screen.getByTestId("nav-search");
    expect(lit.matches('.cg-bar-slot[aria-current="page"]')).toBe(true);
    expect(lit.querySelector(".cg-bar-word")).toHaveTextContent("Explore");
    for (const slot of ["feed", "wallet", "profile"]) {
      expect(screen.getByTestId(`nav-${slot}`).matches('.cg-bar-slot[aria-current="page"]'), slot).toBe(false);
    }
  });

  it("wears the state layer and the focus ring on every slot", () => {
    render(<BottomNav active="feed" signedIn />);
    for (const slot of ALL_SLOTS) {
      const item = screen.getByTestId(`nav-${slot}`);
      expect(item.className, slot).toContain("cg-state");
      expect(item.className, slot).toContain("cg-focus");
    }
  });

  // Ask, never bounce: the feed and Explore read without an account and the
  // wallet's door serves every reader (Explore.md:35-37; WalletComingSoon.md:5),
  // and the two slots that need one prompt instead of navigating
  // (WalletComingSoon.md:15).
  it("asks the anonymous reader rather than yanking the read away", () => {
    render(<BottomNav active="feed" signedIn={false} />);
    expect(screen.getByTestId("nav-feed")).toHaveAttribute("href", "/feed");
    expect(screen.getByTestId("nav-search")).toHaveAttribute("href", "/explore");
    expect(screen.getByTestId("nav-wallet")).toHaveAttribute("href", "/wallet");
    expect(screen.getByTestId("nav-compose")).not.toHaveAttribute("href");
    expect(screen.getByTestId("nav-profile")).not.toHaveAttribute("href");
  });

  it("gives the compose action a name, since it is a glyph", () => {
    render(<BottomNav active="feed" signedIn />);
    expect(screen.getByTestId("nav-compose")).toHaveAttribute("aria-label", "New post");
  });

  // Feed.md:81-91 — over the feed's own root the Feed slot is a re-tap the
  // feed answers, not a navigation to where the reader already is.
  it("the_feed_slot_over_the_feeds_root_is_a_re_tap_the_feed_answers", () => {
    const onReselectFeed = vi.fn();
    render(<BottomNav active="feed" signedIn onReselectFeed={onReselectFeed} />);
    const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(screen.getByTestId("nav-feed"), tap);
    expect(onReselectFeed).toHaveBeenCalledTimes(1);
    expect(tap.defaultPrevented).toBe(true);
  });

  // The ladder for the other roots (Explore.md:43; WalletComingSoon.md:19-21):
  // the active tab tapped at its own root is the root's to answer.
  it.each(["search", "wallet", "profile"] as const)("the_%s_slot_at_its_own_root_is_a_re_tap_the_root_answers", (slot) => {
    const onReselect = vi.fn();
    render(<BottomNav active={slot} signedIn reselect={{ [slot]: onReselect }} />);
    const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(screen.getByTestId(`nav-${slot}`), tap);
    expect(onReselect).toHaveBeenCalledTimes(1);
    expect(tap.defaultPrevented).toBe(true);
  });

  // AN APPLICANT'S NEW POST (ApplicantFeed.md:49-51 on `feed.bottomBar`,
  // ProfileApplicant.md:24-26 on `profile.bottomBar`): locked, not gone.
  describe.each(["feed", "profile"] as const)("the applicant's %s.bottomBar", (screenName) => {
    const node = { path: `${screenName}.bottomBar` };
    const slot = () => screen.getByTestId(`${screenName}.bottomBar.composeSlot`);

    // :51 / :24 — the locked look, visibly inactive at the disabled opacity and still tappable.
    it("the_compose_slot_wears_the_locked_look_and_stays_tappable", () => {
      settleReaderState("APPLICANT");
      render(<BottomNav active={screenName} signedIn node={node} />);
      expect(slot().tagName).toBe("BUTTON");
      expect(slot()).not.toBeDisabled();
      expect(slot()).not.toHaveAttribute("href");
      expect(slot().className).toContain("opacity-[var(--state-disabled)]");
      expect(slot()).toHaveAttribute("aria-label", "New post");
    });

    // :49 / :26 — the snackbar reads You can post once you're in. AND NEVER the wizard opens.
    it("tapping_new_post_says_post_once_in_and_opens_no_wizard", () => {
      settleReaderState("APPLICANT");
      render(
        <>
          <BottomNav active={screenName} signedIn node={node} />
          <CarriedSnackbar />
        </>,
      );
      const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
      fireEvent(slot(), tap);
      expect(screen.getByTestId("carried-snackbar")).toHaveTextContent("You can post once you're in.");
      // The bar's join prompt stands mounted and closed: an applicant is never asked to join.
      expect((screen.getByTestId("join-prompt") as HTMLDialogElement).open).toBe(false);
      expect(screen.queryByRole("link", { name: "New post" })).not.toBeInTheDocument();
    });

    // A member's slot is unchanged: the loud link to the wizard.
    it("a_members_compose_slot_is_the_plain_link_to_the_wizard", () => {
      settleReaderState("MEMBER");
      render(<BottomNav active={screenName} signedIn node={node} />);
      expect(slot()).toHaveAttribute("href", "/compose");
      expect(slot().className).not.toContain("opacity-[var(--state-disabled)]");
    });
  });

  // GuestGate: a guest's New post still asks to join — the lock is the
  // applicant's, never the guest's.
  it("a_guests_new_post_still_raises_the_join_ask", () => {
    settleReaderState(null);
    render(<BottomNav active="feed" signedIn={false} node={{ path: "feed.bottomBar" }} />);
    fireEvent.click(screen.getByTestId("feed.bottomBar.composeSlot"));
    expect((screen.getByTestId("join-prompt") as HTMLDialogElement).open).toBe(true);
    expect(screen.getByTestId("feed.bottomBar.composeSlot").className).not.toContain(
      "opacity-[var(--state-disabled)]",
    );
  });

  // Feed.md:85 — from anywhere else the slot stays the way to the feed.
  it("the_feed_slot_elsewhere_is_the_plain_way_to_the_feed", () => {
    render(<BottomNav active={null} signedIn />);
    expect(screen.getByTestId("nav-feed")).toHaveAttribute("href", "/feed");
  });
});
