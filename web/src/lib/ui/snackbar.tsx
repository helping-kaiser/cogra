"use client";

// The transient confirmation of design.md §6: "Confirmation of a
// completed action is a snackbar on both platforms, fired once per
// event." §8.3 is what makes it load-bearing rather than decoration — a
// gesture that stages a priced act must never be silent, because silence
// reads as failure and invites the same act again.
//
// The live region is mounted whether or not it has anything to say.
// Assistive technology only announces changes to a region it was already
// watching, so a region that appears together with its own text is
// routinely missed — the point of a confirmation nobody hears is nil.
//
// It clears itself after Material's short duration; anything the reader
// still needs afterwards belongs on the surface it happened on, not
// here.
//
// THE ERROR SNACKBAR (`tone="error"`, Snackbar.jsx; jakob 2026-12-09): on a
// surface with no calm place of its own for a line — today the stream alone —
// a failure rides the same bar, the `error` glyph before the message in
// `--error-on-snackbar`, announced as an alert. With an action it stays until
// answered or dismissed; without one it leaves after 10s; a swipe takes either
// away sooner. Where there is no swipe it carries a close control, and Escape
// closes it.

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { part, testAttributes, type DataNode } from "./data-node";
import { Icon } from "./icons";
import { nameInText } from "./names";

/** Material's short snackbar duration. */
export const SNACKBAR_MS = 4000;

/** How long an error snackbar with no action stands (Snackbar.jsx `ERROR_ALONE_MS`). */
export const ERROR_SNACKBAR_MS = 10_000;

/** How far a drag travels sideways before it swipes the error snackbar away. */
const SWIPE_AWAY_PX = 48;

/**
 * ONE ACTION, AND ONLY WHERE THE ACT IS WORTH REVERSING
 * (`design/components/core/Snackbar.jsx`): Material's snackbar takes a single
 * action and this one takes the same — `Undo` after a hide or an unsave. It is
 * a word on the message's own line, never a button body: a pill's ground on a
 * surface that is itself a lift would be a second surface arguing with the
 * first.
 */
export type SnackbarAction = {
  label: string;
  onAction: () => void;
};

/**
 * WHERE THERE IS NO SWIPE (Snackbar.jsx `closable`): how a device without a
 * swipe is told apart is the build's technical call, which the design leaves
 * to it. The build reads the primary pointer's `hover` media feature (Media
 * Queries Level 4, https://drafts.csswg.org/mediaqueries-4/#hover; MDN
 * https://developer.mozilla.org/en-US/docs/Web/CSS/@media/hover): a mouse or a
 * trackpad hovers, a phone's finger does not. Read live, so a tablet docking a
 * mouse follows.
 */
const HOVER_QUERY = "(hover: hover)";

function subscribeHover(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(HOVER_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function canHover(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(HOVER_QUERY).matches;
}

export function Snackbar({
  message,
  onDismiss,
  testId,
  node,
  action,
  token,
  tone = "confirmation",
  errors = false,
}: {
  /**
   * `null` leaves the region mounted and silent. A node rather than a string
   * where the line carries a face and a `cg-exact` pair with a spoken twin
   * (`signedLine`, readme §13).
   */
  message: ReactNode | null;
  onDismiss: () => void;
  testId: string;
  /**
   * The registered snackbar of a registered screen (`feed.snackbar`,
   * `postDetail.snackbar`): the bar wears it, its words `message` and its
   * action `action`; an error's glyph `icon` and close control `close`.
   */
  node?: DataNode;
  action?: SnackbarAction;
  /**
   * A RENEWED SNACKBAR STANDS ITS FULL 4s AGAIN (SavedUndo.md: a second unsave
   * while it stands "renews" it). The same words raised twice are the same
   * `message`, so the raise itself has to say it is new.
   */
  token?: number;
  /** `error`: the stream's failures (Snackbar.jsx `tone`). */
  tone?: "confirmation" | "error";
  /** This host can raise the error snackbar: its alert region stands mounted. */
  errors?: boolean;
}) {
  const error = tone === "error";
  // An error with an action has no timer: it waits to be answered or dismissed.
  const stay = !error ? SNACKBAR_MS : action === undefined ? ERROR_SNACKBAR_MS : null;
  useEffect(() => {
    if (message === null || stay === null) return;
    const timer = setTimeout(onDismiss, stay);
    return () => clearTimeout(timer);
  }, [message, onDismiss, token, stay]);

  const hovers = useSyncExternalStore(subscribeHover, canHover, () => false);
  const closable = error && hovers;
  const shown = message !== null;
  const dismissOnEscape = useEffectEvent((event: KeyboardEvent) => {
    // A key a dialog or a sheet answers is theirs: Escape closes the top layer
    // first, never the bar beneath it as well.
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof Element && target.closest("dialog, [role=dialog]") !== null) return;
    onDismiss();
  });
  useEffect(() => {
    if (!shown || !closable) return;
    const onKey = (event: KeyboardEvent) => dismissOnEscape(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, closable]);

  // THE SWIPE (an error's only): the bar follows the finger sideways and goes
  // once it has travelled far enough, or springs back.
  const from = useRef<number | null>(null);
  const [dragged, setDragged] = useState(0);
  const swipe = error
    ? {
        onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
          if (event.target instanceof Element && event.target.closest("button") !== null) return;
          from.current = event.clientX;
          event.currentTarget.setPointerCapture?.(event.pointerId);
        },
        onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
          if (from.current !== null) setDragged(event.clientX - from.current);
        },
        onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => {
          if (from.current === null) return;
          const travelled = event.clientX - from.current;
          from.current = null;
          setDragged(0);
          if (Math.abs(travelled) >= SWIPE_AWAY_PX) onDismiss();
        },
        onPointerCancel: () => {
          from.current = null;
          setDragged(0);
        },
      }
    : {};

  const bar = shown && (
    <div
      {...testAttributes(node, testId)}
      {...swipe}
      // Elevation is tonal (design.md §4): the inverse surface is
      // what lifts a snackbar off the page, not a drop shadow.
      className="fixed inset-x-4 bottom-20 z-30 mx-auto flex w-fit max-w-[min(92vw,24rem)] items-center gap-4 rounded-extra-small bg-inverse-surface px-4 py-3 text-body-medium text-inverse-on-surface"
      style={
        error
          ? {
              // Vertical moves stay the page's; a sideways one is the swipe's.
              touchAction: "pan-y",
              transform: dragged === 0 ? undefined : `translateX(${dragged}px)`,
              opacity: dragged === 0 ? undefined : Math.max(0.2, 1 - Math.abs(dragged) / 200),
            }
          : undefined
      }
    >
      {error && (
        <span
          aria-hidden="true"
          {...testAttributes(part(node, "icon"), `${testId}-icon`)}
          className="inline-grid flex-none"
          style={{ color: "var(--error-on-snackbar)" }}
        >
          <Icon name="error" size={20} />
        </span>
      )}
      {/* TEXT THAT WRAPS (Snackbar.jsx, round 40): the message wraps at its
          spaces; a handle in it is one unit (`nameInText`) that moves whole
          to the next line, cut at its end only when longer than a line.
          Other unbroken tokens may still break inside. */}
      <span className="min-w-0 [overflow-wrap:anywhere]" {...testAttributes(part(node, "message"))}>
        {nameInText(message)}
      </span>
      {action !== undefined && (
        <button
          type="button"
          {...testAttributes(part(node, "action"), `${testId}-action`)}
          onClick={() => {
            action.onAction();
            onDismiss();
          }}
          // `--action-on-snackbar` is `--inverse-primary`
          // (design/tokens/semantic.css): `primary` on the inverse ground
          // is the one place the brand colour stops being legible.
          className="cg-state cg-focus cg-hit flex-none whitespace-nowrap rounded-extra-small border-0 bg-transparent p-0 text-label-large text-inverse-primary"
        >
          {action.label}
        </button>
      )}
      {closable && (
        <button
          type="button"
          aria-label="Close"
          {...testAttributes(part(node, "close"), `${testId}-close`)}
          onClick={onDismiss}
          className="cg-state cg-focus cg-hit inline-grid flex-none place-items-center rounded-full border-0 bg-transparent p-0 text-inverse-on-surface"
        >
          <Icon name="close" size={20} />
        </button>
      )}
    </div>
  );

  // A confirmation is said politely, a failure as an alert (Snackbar.jsx
  // `role`). A host that can raise one (`errors`) mounts the alert region from
  // the start, so it too is watched before its words arrive.
  return (
    <>
      <div role="status" aria-live="polite" data-testid={`${testId}-region`}>
        {!error && bar}
      </div>
      {(errors || error) && (
        <div role="alert" aria-live="assertive" data-testid={`${testId}-alert-region`}>
          {error && bar}
        </div>
      )}
    </>
  );
}
