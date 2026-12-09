import React from "react";
import { Button } from "../core/Button.jsx";
import { TextField } from "./TextField.jsx";

/* A recovery code shown for keeping, and the gate in front of dismissing it. The
   code is displayed exactly once and never persisted, so "I've written it down" is
   EARNED rather than clicked: the reader types the code back, or pastes the one
   they copied.

   Monospace is readme §4 *Type*'s one exception to Figtree — read character by
   character, where 0/O and l/1 have to separate and a mistyped code is
   unrecoverable. Wider tracking is the same legibility device, not styling.
   `body-large` carries it, not the source's `title-large`: a real code is 26
   Crockford characters in 5-5-5-5-6 groups, which cannot hold one line at
   22px inside a card at mobile width — and the one-line grouping is the
   point. The size gives way, the tracking stays (§11, Small fixes).

   It draws NO BOX of its own — it belongs inside a Card, and a bordered box on a
   filled card is a second surface saying the same thing twice.

   THE CODE IS READ THE WAY EVERY CODE INPUT READS IT (auth.md, "Blob format"):
   upper case, `I` and `L` folded to `1`, `O` to `0`, whitespace and dashes
   stripped. `readRecoveryCode` is that one fold, and both `matches` and the
   divergence below go through it — a reader who writes the code down without
   its dashes, or copies an `O` where the code has a `0`, is typing the code,
   not diverging from it.

   THE MISMATCH IS A DIVERGED PREFIX, and the two halves of it are owned apart:
   the surface words the line through `error`, the master decides the moment it
   appears. That moment is the first character the typed text no longer shares
   with the code — read through the same fold. An empty field says nothing and
   a correct partial says nothing, because a partial is still on its way to
   being right; a wrong paste or a mistyped character says so at once, because
   a prefix that has diverged can never become the code. The recovery gate is
   where the readme's on-submit timing gives way (§13, the input-error round):
   the confirm button never enables on a diverged prefix, so a signal held until
   submit is a signal that never comes. `error` reaches TextField's own M3 error
   state through the confirm field the master owns; `defaultTypedBack` seeds
   that field, which is how a board draws the diverged state at rest.

   A COPY THAT WORKED SAYS SO (the key-loss round): `Code copied`, in the line
   the refused copy already speaks in. This is the browser's line — Android's
   own clip confirmation answers there, masked by `EXTRA_IS_SENSITIVE`
   (auth.md), and a second confirmation on top would say it twice.

   `node` turns on its parts' names where a registered board places it
   (design ⇄ impl seam 002; round 28). The master draws no box, so it has no
   element of its own to carry a name: the board names the `Card` it sits in,
   and the parts join under that — the code `value`, the `explainer`, `copy`
   and the line it answers with `copied`, the confirm field `confirm`, and
   `done`.

   `defaultCopy` and `fault` are how a board draws the answers at rest
   (round 83, part c; seam 564, 6), as `defaultTypedBack` draws the typed
   field: `defaultCopy` seeds the copy's line (`"copied"` or `"failed"`),
   and `fault` is the press's fault line above `done`, in the failure voice
   and announced as an alert, a form's line in SignInError's slot
   (`RecoveryCode.md`'s no-answer and refusal lines; `NetworkError`). Its
   part is `fault`. */

/** The one normalization every recovery-code input applies (auth.md, "Blob
    format"): upper case, I/L → 1, O → 0, whitespace and dashes stripped. */
export function readRecoveryCode(text) {
  return text
    .toUpperCase()
    .replace(/[\s\-‐-―]+/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

export function RecoveryCode({ code, explainer, onConfirmed, error, defaultTypedBack = "", defaultCopy = null, fault, node }) {
  const part = (name) => (node ? name : undefined);
  const [typedBack, setTypedBack] = React.useState(defaultTypedBack);
  const [copy, setCopy] = React.useState(defaultCopy);
  const typed = readRecoveryCode(typedBack);
  const target = readRecoveryCode(code);
  const matches = typed === target;
  const diverged = typed.length > 0 && !target.startsWith(typed);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  };

  return (
    <>
      <p
        style={{
          margin: 0,
          textAlign: "center",
          fontFamily: "var(--font-mono)",
          fontSize: "var(--text-body-large)",
          fontWeight: "var(--text-body-large--font-weight)",
          lineHeight: "var(--text-body-large--line-height)",
          letterSpacing: "0.05em",
        }}
        data-node={part("value")}
      >
        {code}
      </p>
      <p style={{ margin: 0, fontSize: "var(--text-body-medium)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)", color: "var(--text-secondary)" }} data-node={part("explainer")}>{explainer}</p>
      <Button variant="text" size="sm" selfStart onClick={onCopy} node={part("copy")}>
        Copy
      </Button>
      {copy !== null && (
        <p role="status" style={{ margin: 0, fontSize: "var(--text-body-medium)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", fontWeight: "var(--text-body-medium--font-weight)" }} data-node={part("copied")}>
          {copy === "copied" ? "Code copied" : "This browser would not let the page copy. Select the code and copy it yourself."}
        </p>
      )}
      <TextField label="Type or paste the code to confirm" mono value={typedBack} onChange={setTypedBack} error={diverged ? error : undefined} node={part("confirm")} />
      {fault !== undefined && (
        <p role="alert" style={{ margin: 0, fontSize: "var(--text-body-medium)", fontWeight: "var(--text-body-medium--font-weight)", lineHeight: "var(--text-body-medium--line-height)", letterSpacing: "var(--text-body-medium--letter-spacing)", color: "var(--error)" }} data-node={part("fault")}>
          {fault}
        </p>
      )}
      <Button size="sm" selfStart disabled={!matches} onClick={onConfirmed} node={part("done")}>
        I&apos;ve written it down
      </Button>
    </>
  );
}
