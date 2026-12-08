"use client";

// THE INLINE ACTION (design/components/core/Button.jsx `InlineAction`): an
// action word at the end of somebody else's line — the sessions' `Revoke`,
// the pair's `Resend`, `Cancel the change`. It keeps every promise the pill
// keeps (state layer, focus ring, 48px target) without the pill's minimum.
//
// A CONSEQUENTIAL WORD WAITS AS THE PILL DOES: `busy` swaps the word for its
// `busyLabel` (`Revoke` → `Revoking…`) and the word goes inert, never dimmed.

import type { ReactNode, Ref } from "react";

import { BUTTON_CLASS } from "@/lib/ui/button";
import { testAttributes, type DataNode } from "@/lib/ui/data-node";

export function InlineAction({
  children,
  onClick,
  size = "lg",
  busy = false,
  busyLabel,
  disabled = false,
  node,
  testId,
  buttonRef,
  describedBy,
  ariaLabel,
  tone = "primary",
}: {
  children: ReactNode;
  onClick?: () => void;
  size?: "lg" | "sm";
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
  node?: DataNode;
  testId?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  /** The element that names what the word acts on — a row's title (`Unhide`). */
  describedBy?: string;
  /** The spoken name, when the word alone names the verb and not its object (`Update to version 0.1.3`). */
  ariaLabel?: string;
  /**
   * The word's ink: `primary`, or `inherit` for a word that takes its line's
   * own — the stream's plate, where a failure says itself in the plate's
   * white, words and `Retry` alike (ReelRail.jsx `ReelPlate`; Reel.md:135).
   */
  tone?: "primary" | "inherit";
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={busy ? undefined : onClick}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      aria-describedby={describedBy}
      {...testAttributes(node, testId)}
      className={`${BUTTON_CLASS} border-0 bg-transparent p-0 font-sans ${tone === "inherit" ? "text-inherit" : "text-primary"} ${
        size === "sm" ? "self-start text-label-small" : "flex-none text-label-large"
      } ${disabled ? "opacity-[var(--state-disabled)]" : ""} ${
        disabled || busy ? "cursor-default" : "cursor-pointer"
      }`}
    >
      {busy && busyLabel !== undefined ? busyLabel : children}
    </button>
  );
}
