"use client";

// A recovery code shown for keeping, and the gate in front of dismissing
// it (auth.md "Key recovery"). The code is displayed exactly once and
// never persisted, so "I've written it down" is earned rather than
// clicked: the reader types the code back, or pastes the one they
// copied. Nothing checked that anything left the screen otherwise, and
// this browser wiped its seed at upload — a missed code here is an
// unrecoverable actor.
//
// Monospace is design.md §3's one exception to Figtree: this is read
// character by character, where `0/O` and `l/1` have to separate and a
// mistyped code is unrecoverable. `tracking-wider` is the same
// legibility device, not styling. title-large carries it — the largest
// role that still sits inside a card, so a code being copied by hand is
// the biggest thing on the surface.
//
// It draws no box of its own: it belongs inside a Card, and a bordered
// box on a filled card is a second surface saying the same thing twice.

// THE MISMATCH IS A DIVERGED PREFIX, not a submit-time verdict: it fires
// the moment the typed text no longer shares a prefix with the code,
// read the way `recoveryCodeTypedBack`'s full-match compare reads —
// under the recovery code's own normalization
// (`RecoveryCode.normalize`). An empty field says nothing and a correct
// partial says nothing, because both are still on their way to being
// right; a diverged prefix can never become the code, so it says so at
// once. The confirm button stays earned throughout: it enables only on
// an exact match, never on a diverged prefix that a submit could excuse.

// THE PRESS IS WHERE THE CODE BECOMES REAL (RecoveryCode.md:33-45): the
// caller's `onConfirmed` does the upload, so the press refuses a second one
// until its answer comes, never dims, and a fault keeps the code on screen
// with its line above the button — `That didn't send. Try again.` when no
// answer came, `That didn't go through. Try again.` when the server answered
// no (`pressFaultLine`) — and the button stays, the retry. Nothing leaves
// before this press, so leaving loses nothing.
//
// THE SCREEN HOLDS ITS GROUND (RecoveryCode.md:11, :47; SettingsBackup.md:13):
// the browser's back lands on an extra history entry — this same URL — and
// is put back, with the snackbar `Type the code back to finish`, never
// silently. Next.js documents `window.history.pushState` as router-integrated
// (node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md
// "Native History API").

import { useCallback, useEffect, useRef, useState } from "react";

import { RecoveryCode as RecoveryCodeCodec } from "@/lib/crypto/key-backup";
import { recoveryCodeTypedBack } from "@/lib/identity/recovery-code-confirmation";
import { Button } from "@/lib/ui/button";
import type { UserError } from "@/lib/api/outcome";
import { answeredFaultLine, NO_ANSWER_LINE, NOT_THROUGH_LINE, wholeActLine } from "@/lib/ui/error-messages";
import { Snackbar } from "@/lib/ui/snackbar";
import { TextField } from "@/lib/ui/text-field";

const MISMATCH = "That doesn't match the code above.";
const TYPE_IT_BACK = "Type the code back to finish";

/** A press that did not go through: answered no, or no answer at all. */
export type PressFault =
  | { readonly kind: "refused"; readonly errors: readonly UserError[] }
  | { readonly kind: "failed"; readonly cause: unknown };

/**
 * The line a press that did not go through says above `I've written it down`.
 * Every answered refusal is the not-through line (RecoveryCode.md:41 names
 * INTERNAL, CHALLENGE_EXPIRED and SIGNATURE_INVALID; the server answered, so
 * never the no-answer one); a transport fault is the no-answer line unless it
 * carried an answer (`answeredFaultLine`, NetworkError.md).
 */
export function pressFaultLine(fault: PressFault): string {
  if (fault.kind === "refused") return wholeActLine(fault.errors) ?? NOT_THROUGH_LINE;
  return answeredFaultLine(fault.cause) ?? NO_ANSWER_LINE;
}

export function RecoveryCode({
  code,
  explainer,
  testId,
  onConfirmed,
}: {
  code: string;
  explainer: string;
  testId: string;
  /**
   * The typed-back press's act: null once it went through and the screen may
   * go, else the line to stand above the button (`pressFaultLine`).
   */
  onConfirmed: () => Promise<string | null>;
}) {
  const [typedBack, setTypedBack] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  const [backNote, setBackNote] = useState<number | null>(null);
  const pressing = useRef(false);

  useEffect(() => {
    const hold = () => {
      window.history.pushState(null, "", window.location.href);
    };
    const onBack = () => {
      hold();
      setBackNote((n) => (n ?? 0) + 1);
    };
    hold();
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);
  const dismissBackNote = useCallback(() => setBackNote(null), []);

  const onDone = async () => {
    if (pressing.current) return;
    pressing.current = true;
    setFault(null);
    let line: string | null;
    try {
      line = await onConfirmed();
    } catch {
      line = NO_ANSWER_LINE;
    }
    pressing.current = false;
    if (line !== null) setFault(line);
  };

  const typed = RecoveryCodeCodec.normalize(typedBack);
  const target = RecoveryCodeCodec.normalize(code);
  const diverged = typed.length > 0 && !target.startsWith(typed);
  const matches = recoveryCodeTypedBack(code, typedBack);

  const onCopy = async () => {
    // writeText rejects on denied permission or a non-secure context —
    // silence would leave the Copy button looking dead, and the reader
    // still has to get the code off this screen somehow.
    try {
      await navigator.clipboard.writeText(code);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <>
      <p data-testid={testId} className="text-center font-mono text-title-large tracking-wider">
        {code}
      </p>
      <p className="text-body-medium text-on-surface-variant">{explainer}</p>
      <Button testId={`${testId}_copy`} variant="text" size="sm" selfStart onClick={onCopy}>
        Copy
      </Button>
      {copyFailed ? (
        <p data-testid={`${testId}_copy_failed`} role="status" className="text-body-medium">
          This browser would not let the page copy. Select the code and copy it yourself.
        </p>
      ) : null}
      <TextField
        label="Type or paste the code to confirm"
        value={typedBack}
        onChange={setTypedBack}
        testId={`${testId}_typed_back`}
        autoComplete="off"
        error={diverged ? MISMATCH : undefined}
        mono
      />
      {fault !== null ? (
        <p role="alert" data-testid={`${testId}_fault`} className="text-body-medium text-error">
          {fault}
        </p>
      ) : null}
      <Button
        testId={`${testId}_saved`}
        size="sm"
        selfStart
        disabled={!matches}
        onClick={() => void onDone()}
      >
        I&apos;ve written it down
      </Button>
      <Snackbar
        message={backNote === null ? null : TYPE_IT_BACK}
        token={backNote ?? undefined}
        onDismiss={dismissBackNote}
        testId={`${testId}_back_note`}
      />
    </>
  );
}
