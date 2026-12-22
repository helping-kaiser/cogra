import React from "react";
import { nameInText } from "../people/ActorChip.jsx";
import { Icon } from "../navigation/Icon.jsx";

/* The transient confirmation (readme §13, *The audit answers*): a completed
   action is confirmed by a snackbar on both platforms, fired once per event.
   The stance control's *Confirmation* (guidelines/stance-control.md) makes it
   load-bearing rather than decoration — a gesture that stages a priced act must
   never be silent, because silence reads as failure and invites the same act
   again.

   Elevation is tonal: the INVERSE SURFACE is what lifts a snackbar off the page,
   not a drop shadow. A confirmation clears itself after Material's short
   duration (4000ms); anything the reader still needs afterwards belongs on the
   surface it happened on.

   The live region is mounted whether or not it has anything to say — assistive
   technology only announces changes to a region it was already watching. */

/* ONE ACTION, AND ONLY WHERE THE ACT IS WORTH REVERSING (`action`, the
   review-fix round). Material's snackbar takes a single action and this one
   takes the same: `Undo` on hiding someone, a read-side comfort a reader may
   have meant for one post rather than for a person. It is a WORD, not a button
   body — a pill's ground inside a surface that is itself a lift off the page
   would be a second surface arguing with the first — and it takes
   `--action-on-snackbar`, since `primary` on the inverse ground is the one
   place the brand colour stops being legible. It rides the message's own line:
   a snackbar that grows a second row is a dialog nobody asked for.

   NOT EVERY SNACKBAR GETS ONE, and the absence is a decision each time. The
   canceled-deletion board records the case where a way back is worse than
   none.

   ONE STATED EXCEPTION TO "CONFIRMATIONS ONLY" (jakob 2026-10-01): once per
   release, on a cold app open, a snackbar on the feed's arrival says a newer
   version is out, its action opening What's new (`FeedNewerVersion`). It
   confirms nothing; it is the one quiet message a release gets.

   THE ERROR SNACKBAR, ONE NAMED REACH (jakob 2026-12-09): a failure rides the
   snackbar only on a surface with no calm place of its own for a line, today
   the stream alone (`Reel`, `ReelSensitive`, `ReelMenu`); every other
   failure keeps its line on the surface it happened on. `tone="error"` is
   the same bar with the `error` glyph before the message, in
   `--error-on-snackbar` (the inverse ground's own error colour), the message
   in the bar's own ink and `Retry` as its action where the failure can be
   retried. Material 3 advises against icons in a snackbar; the house departs
   by name (readme §11, *The error snackbar*), because an error must look
   different from a confirmation.

   OVER THE STREAM THE BAR IS THE LIGHT ONE, in both themes (jakob
   2026-12-11): every snackbar the stream raises, a failure, `Link copied`,
   the applicant's line or the hide's `Undo`, takes the dark theme's ground,
   ink, action colour and error glyph. The stream's stage is a dark scope
   (`data-theme="dark"`), and the bar's four aliases resolve there to the
   dark theme's roles (`semantic.css`), so over a clip the bar stands light
   whatever the app's theme.

   HOW LONG IT STAYS. A confirmation clears itself after 4000ms. An error
   with an action has no timer: it stays until it is answered or dismissed.
   An error without one leaves by itself after 10000ms. Either can always be
   swiped away sooner. Where there is no swipe, the web on a desktop, it
   carries a close control (`closable`), and Escape closes it; the web on a
   phone and the app show none. `closable` takes a boolean; a board whose
   chip draws both faces passes the chip's hole instead, the control's CSS
   display. */
const ERROR_WITH_ACTION_MS = null;
const ERROR_ALONE_MS = 10000;
const CONFIRMATION_MS = 4000;

export function Snackbar({ message, action, onAction, onDismiss, durationMs, tone = "confirmation", closable = false, inline = false, offset = 80, node }) {
  const error = tone === "error";
  const stay = durationMs !== undefined ? durationMs : error ? (action ? ERROR_WITH_ACTION_MS : ERROR_ALONE_MS) : CONFIRMATION_MS;
  React.useEffect(() => {
    if (message === null || message === undefined || stay === null) return undefined;
    const timer = setTimeout(() => onDismiss && onDismiss(), stay);
    return () => clearTimeout(timer);
  }, [message, onDismiss, stay]);
  React.useEffect(() => {
    if (message === null || message === undefined || closable !== true) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && onDismiss) onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [message, closable, onDismiss]);
  const closeDisplay = closable === true ? "inline-grid" : closable === false ? "none" : closable;

  // 16px side insets, centred, and `offset` off the bottom edge. 80px clears the
  // 64px bottom bar on a read surface; a task flow carries no bar, so it passes
  // 16 — the source hardcodes 80 everywhere, which leaves the snackbar floating
  // on every surface that has nothing under it.
  const placement = inline
    ? { position: "relative", margin: "0 auto" }
    : { position: "fixed", left: "16px", right: "16px", bottom: `${offset}px`, margin: "0 auto", zIndex: 30 };

  return (
    <div role={error ? "alert" : "status"} aria-live={error ? "assertive" : "polite"}>
      {message !== null && message !== undefined && (
        <div
          style={{
            ...placement,
            width: "fit-content",
            maxWidth: "min(92vw, 24rem)",
            borderRadius: "var(--radius-extra-small)",
            background: "var(--surface-snackbar)",
            color: "var(--on-surface-snackbar)",
            padding: "12px 16px",
            boxSizing: "border-box",
            // The whole body-medium role, not just its size: a snackbar can be
            // mounted anywhere in the tree, and inheriting a heading's weight is
            // what makes it read as a different component.
            fontFamily: "var(--font-sans)",
            fontSize: "var(--text-body-medium)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            fontWeight: "var(--text-body-medium--font-weight)",
            textAlign: "left",
            textWrap: "pretty",
            display: "flex",
            alignItems: "center",
            gap: "var(--space-4)",
          }}
          data-node={node}
        >
          {/* TEXT THAT WRAPS (round 40): the message wraps at its spaces; a
              handle or name in it is one unit (`nameInText`) that moves whole
              to the next line, cut at its end only when longer than a line. */}
          {error && (
            <span style={{ display: "inline-grid", flex: "none", color: "var(--error-on-snackbar)" }} data-node={node && "icon"}>
              <Icon name="error" size={20} />
            </span>
          )}
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }} data-node={node && "message"}>
            {nameInText(message)}
          </span>
          {action && (
            <button
              type="button"
              onClick={onAction}
              className="cg-state cg-focus cg-hit cg-snackbar-action"
              style={{
                flex: "none",
                border: 0,
                background: "none",
                padding: 0,
                cursor: "pointer",
                color: "var(--action-on-snackbar)",
                fontFamily: "var(--font-sans)",
                fontSize: "var(--text-label-large)",
                lineHeight: "var(--text-label-large--line-height)",
                letterSpacing: "var(--text-label-large--letter-spacing)",
                fontWeight: "var(--text-label-large--font-weight)",
                whiteSpace: "nowrap",
                borderRadius: "var(--radius-extra-small)",
              }}
              data-node={node && "action"}
            >
              {action}
            </button>
          )}
          {closable !== false && (
            <button
              type="button"
              aria-label="Close"
              onClick={onDismiss}
              className="cg-state cg-focus cg-hit"
              style={{
                display: closeDisplay,
                placeItems: "center",
                flex: "none",
                border: 0,
                background: "none",
                padding: 0,
                cursor: "pointer",
                color: "var(--on-surface-snackbar)",
                borderRadius: "var(--radius-full)",
              }}
              data-node={node && "close"}
            >
              <Icon name="close" size={20} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
