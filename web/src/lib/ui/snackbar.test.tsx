// The snackbar's one action (design/components/core/Snackbar.jsx) and the
// registered nodes a host's snackbar wears (`feed.snackbar{,.message,.action}`,
// `postDetail.snackbar.*`; item 83's aftermath slot).

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ERROR_SNACKBAR_MS, SNACKBAR_MS, Snackbar } from "./snackbar";

describe("Snackbar", () => {
  it("a_hosts_snackbar_wears_its_node_with_the_words_on_message", () => {
    render(
      <Snackbar
        testId="feed-snackbar"
        node={{ path: "feed.snackbar" }}
        message="Reported."
        onDismiss={() => {}}
      />,
    );
    expect(screen.getByTestId("feed.snackbar")).toBeInTheDocument();
    expect(screen.getByTestId("feed.snackbar.message")).toHaveTextContent("Reported.");
    // A confirmation with no way back carries no action.
    expect(screen.queryByTestId("feed.snackbar.action")).not.toBeInTheDocument();
  });

  it("the_action_slot_runs_its_act_and_drops_the_snackbar", () => {
    const undo = vi.fn();
    const dismiss = vi.fn();
    render(
      <Snackbar
        testId="post-snackbar"
        node={{ path: "postDetail.snackbar" }}
        message="Removed from Saved."
        action={{ label: "Undo", onAction: undo }}
        onDismiss={dismiss}
      />,
    );
    const action = screen.getByTestId("postDetail.snackbar.action");
    expect(action).toHaveTextContent("Undo");
    // The action rides the message's own line, inside the one surface.
    expect(screen.getByTestId("postDetail.snackbar")).toContainElement(action);
    fireEvent.click(action);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps_its_own_ids_on_a_surface_with_no_registered_snackbar", () => {
    render(
      <Snackbar
        testId="profile-snackbar"
        message="Saved."
        action={{ label: "Undo", onAction: () => {} }}
        onDismiss={() => {}}
      />,
    );
    expect(screen.getByTestId("profile-snackbar")).toHaveTextContent("Saved.");
    expect(screen.getByTestId("profile-snackbar-action")).toHaveTextContent("Undo");
  });

  // HOW LONG IT STAYS (Snackbar.jsx; jakob 2026-12-09): a confirmation 4s, an
  // error without an action 10s, an error with one until answered.
  describe("how long it stays", () => {
    const fakeTime = () => {
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
    };

    it.each([
      ["a confirmation", "confirmation", undefined, SNACKBAR_MS],
      ["an error with no action", "error", undefined, ERROR_SNACKBAR_MS],
    ] as const)("%s leaves after its time", (_, tone, action, ms) => {
      fakeTime();
      const dismiss = vi.fn();
      render(<Snackbar testId="s" tone={tone} action={action} message="Words." onDismiss={dismiss} />);
      act(() => vi.advanceTimersByTime(ms - 1));
      expect(dismiss).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(dismiss).toHaveBeenCalledTimes(1);
    });

    it("an error with an action never leaves on a timer", () => {
      fakeTime();
      const dismiss = vi.fn();
      render(
        <Snackbar
          testId="s"
          tone="error"
          action={{ label: "Retry", onAction: () => {} }}
          message="That didn't sign."
          onDismiss={dismiss}
        />,
      );
      act(() => vi.advanceTimersByTime(10 * 60_000));
      expect(dismiss).not.toHaveBeenCalled();
    });
  });

  it("an_error_is_an_alert_and_a_confirmation_host_mounts_no_alert_region", () => {
    const { rerender } = render(<Snackbar testId="s" message="Saved." onDismiss={() => {}} />);
    expect(screen.queryByTestId("s-alert-region")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<Snackbar testId="s" errors message={null} onDismiss={() => {}} />);
    expect(screen.getByTestId("s-alert-region")).toBeEmptyDOMElement();
    rerender(<Snackbar testId="s" errors tone="error" message="Signing limit reached for now." onDismiss={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Signing limit reached for now.");
    expect(screen.getByTestId("s-region")).toBeEmptyDOMElement();
    expect(screen.getByTestId("s-icon").style.color).toBe("var(--error-on-snackbar)");
  });

  it("a_confirmation_carries_no_glyph_and_no_swipe", () => {
    render(<Snackbar testId="s" message="Saved." onDismiss={() => {}} />);
    expect(screen.queryByTestId("s-icon")).toBeNull();
    expect(screen.getByTestId("s").style.touchAction).toBe("");
  });
});
