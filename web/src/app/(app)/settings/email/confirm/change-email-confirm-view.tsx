"use client";

// CONFIRM THE CHANGE (design/designs/canonical/screens/ChangeEmailConfirm.jsx;
// behavior/ChangeEmailConfirm.md; copy-voice *The change in flight, and its
// ends*). Two errands, drawn as a pair under `Both have to land` — the code
// at the current address, the link at the new one, each side reading `still
// waiting` until it lands and `confirmed` once it has. The account keeps its
// address until both land, in either order.
//
// THE COMMIT SAYS WHAT IT DOES: `Confirm the code` (S12, seam 055.5) — not
// `Confirm email change`, which a reader would have believed applied it.
//
// ONCE THE CODE'S SIDE LANDED the field and the commit go (G3, RULED): a page
// shows only the errand still owed — the pair reads `Code — confirmed`, and
// Resend mails the link alone.
//
// RESEND IS ONE-SIDED (EC ruling B3): it mails only what is still owed, and
// its snackbar names that inbox — chosen from the sides owed before the press.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { hasCode } from "@/lib/api/outcome";
import {
  cancelEmailChange,
  confirmEmailChange,
  fetchSettingsAccount,
  resendEmailChange,
  type PendingEmailChange,
} from "@/lib/api/settings-api";
import { useActPress } from "@/lib/session/act-surface";
import { useAuthGuard } from "@/lib/session/runtime";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { formFaultLine, WRONG_CODE_LINE } from "@/lib/ui/error-messages";
import { usePageVisible } from "@/lib/ui/page-visibility";
import { Snackbar } from "@/lib/ui/snackbar";
import { FormTextField } from "@/lib/ui2/form-fields";
import { InlineAction } from "@/lib/ui2/inline-action";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { WaitingCommit } from "@/lib/ui2/waiting-commit";

import { NOT_A_RETRY_LIMIT_LINE, RATE_LIMITED_LINE, TaskPage } from "@/lib/ui2/task-page";

const NODE: DataNode = { path: "changeEmail" };
const node = (tail: string) => part(NODE, tail);

const CODE_DISABLED =
  "Too many tries — for safety we have disabled your current code. Resend sends a fresh one.";
const RAN_OUT =
  "This change ran out before both sides landed. Your email stays as it is — start again from settings.";
const TAKEN =
  "That address now belongs to another account. Your email stays as it is — if the address frees up before the change runs out, confirming again applies it.";

/** The Resend snackbar, by which sides were owed before the press. */
export function resendMessage(email: string, pending: PendingEmailChange): string {
  const codeOwed = pending.requiresCode && !pending.codeConfirmed;
  const linkOwed = !pending.linkConfirmed;
  if (codeOwed && linkOwed) return "Sent again — check both inboxes.";
  if (codeOwed) return `Sent again — the code is on its way to ${email}.`;
  return `Sent again — the link is on its way to ${pending.newEmail}.`;
}

export function ChangeEmailConfirmView() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  // Each sending and its answer belong to the account that pressed
  // (SignOutConfirm.md:39, :41).
  const pressed = useActPress();
  const router = useRouter();

  const [email, setEmail] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingEmailChange | null>(null);
  const [code, setCode] = useState("");
  /** `wrong` stands until the next press; `disabled` until a fresh code is sent. */
  const [fieldError, setFieldError] = useState<{ kind: "wrong" | "disabled"; line: string } | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [snackbar, setSnackbar] = useState<string | null>(null);
  const dismiss = useCallback(() => setSnackbar(null), []);

  /** Nothing pending any more — the settings row is where that reads. */
  const [gone, setGone] = useState(false);

  // A confirm or a cancel in flight answers for itself; a read landing under
  // it could route to settings ahead of the confirm's own `Email changed`.
  // Set by the handlers themselves, so it holds from the press on.
  const answering = useRef(false);

  // A READ ON ARRIVAL, AND ON EVERY RETURN. The link's side lands in another
  // tab or app — the mail client, the browser it opens — so coming back is
  // exactly when the change may have moved: the page then opens on the side
  // still owed, each side as it stands, and a change that applied, ran out or
  // was called off meanwhile routes to settings, whose Email row reads it
  // (`ChangeEmailConfirm.md` "the reader comes back"; `Settings.md` Email
  // row). A return is the Page Visibility API's `visibilitychange` back to
  // visible (https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API),
  // read through `usePageVisible`.
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible || answering.current) return;
    let live = true;
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (!live || outcome.kind !== "success" || answering.current) return;
      if (outcome.value.pendingEmailChange == null) {
        setGone(true);
        return;
      }
      setEmail(outcome.value.email ?? null);
      setPending(outcome.value.pendingEmailChange);
    });
    return () => {
      live = false;
    };
  }, [client, guard, visible]);

  // Applied, canceled or run out elsewhere: settings says which.
  useEffect(() => {
    if (gone) router.replace("/settings");
  }, [gone, router]);

  const codeOwed = pending !== null && pending.requiresCode && !pending.codeConfirmed;

  const onConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || code === "") return;
    const press = pressed();
    if (press === null) return;
    setFault(null);
    if (fieldError?.kind === "wrong") setFieldError(null);
    setBusy(true);
    answering.current = true;
    const outcome = await press.run(() => confirmEmailChange(client, code));
    answering.current = false;
    setBusy(false);
    if (outcome.kind === "success") {
      if (!press.mine()) return;
      if (outcome.value.pending === null) {
        router.push("/settings?done=email");
        return;
      }
      // The code's side landed, the link's still owed: the page stays, and its
      // interim line says the link at the new address is what is left.
      setPending(outcome.value.pending);
      setCode("");
      setFieldError(null);
      return;
    }
    if (!press.still()) return;
    if (hasCode(outcome, "EMAIL_CHANGE_CODE_DISABLED")) {
      setFieldError({ kind: "disabled", line: CODE_DISABLED });
    } else if (hasCode(outcome, "VERIFICATION_TOKEN_INVALID")) {
      setFieldError({ kind: "wrong", line: WRONG_CODE_LINE });
    } else if (hasCode(outcome, "EMAIL_CHANGE_EXPIRED")) {
      setFault(RAN_OUT);
    } else if (hasCode(outcome, "EMAIL_IN_USE")) {
      setFault(TAKEN);
    } else if (hasCode(outcome, "RATE_LIMITED")) {
      setFault(RATE_LIMITED_LINE);
    } else {
      setFault(formFaultLine(outcome));
    }
  };

  const onResend = async () => {
    if (resending || pending === null || email === null) return;
    const press = pressed();
    if (press === null) return;
    const message = resendMessage(email, pending);
    setResending(true);
    const outcome = await press.run(() => resendEmailChange(client));
    setResending(false);
    if (outcome.kind === "success") {
      if (!press.mine()) return;
      setPending(outcome.value);
      setFault(null);
      // A fresh code re-arms the cap, so the disabled line goes.
      if (fieldError?.kind === "disabled") setFieldError(null);
      setSnackbar(message);
      return;
    }
    if (!press.still()) return;
    // ChangeEmailConfirm.md:48, :50 — the mail limit and the offline answer
    // each stand as the line above Confirm the code, never a snackbar; a refusal
    // with no line of its own stands there too (NetworkError.md:5, :79).
    if (hasCode(outcome, "RATE_LIMITED")) {
      setFault(NOT_A_RETRY_LIMIT_LINE);
    } else if (hasCode(outcome, "NOT_FOUND")) {
      // The change ended elsewhere; the settings row says how.
      if (press.mine()) router.replace("/settings");
    } else {
      setFault(formFaultLine(outcome));
    }
  };

  const onCancel = async () => {
    if (canceling) return;
    const press = pressed();
    if (press === null) return;
    setCanceling(true);
    answering.current = true;
    const outcome = await press.run(() => cancelEmailChange(client));
    answering.current = false;
    setCanceling(false);
    if (outcome.kind === "success") {
      if (press.mine()) router.push("/settings?done=canceled");
      return;
    }
    if (!press.still()) return;
    // EVERY REFUSAL STANDS AS THE LINE ABOVE Confirm the code, and the change
    // still stands; never the snackbar (ChangeEmailConfirm.md:54, :56, :58;
    // jakob 2026-12-15 and 2026-12-16, point 8): offline, Resend's offline
    // line; the server's RATE_LIMITED, the limit sentence where Resend's limit
    // line stands; any other refusal, `That didn't go through. Try again.`.
    setFault(hasCode(outcome, "RATE_LIMITED") ? NOT_A_RETRY_LIMIT_LINE : formFaultLine(outcome));
  };

  const side = (landed: boolean) => (landed ? "confirmed" : "still waiting");

  return (
    <TaskPage
      node={NODE}
      backHref="/settings"
      backLabel="Back to settings"
      title="Confirm the change"
      lead="Two messages, two different errands — a code to type here, and a link to open at the new address. Your email moves when both have been answered, in either order."
    >
      {pending !== null && email !== null && (
        <>
          <div
            className="mt-6 flex flex-col gap-2 rounded-medium border border-outline-variant p-3"
            {...testAttributes(node("pair"))}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-label-small text-on-surface-variant" {...testAttributes(node("pair.label"))}>
                Both have to land
              </span>
              <InlineAction size="sm" onClick={() => void onResend()} busy={resending} node={node("pair.resend")}>
                Resend
              </InlineAction>
            </div>
            <div className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 text-body-small">
              {pending.requiresCode && (
                <>
                  <span className="text-on-surface-variant" {...testAttributes(node("pair.codeLabel"))}>
                    Code
                  </span>
                  <span className="[overflow-wrap:anywhere]" {...testAttributes(node("pair.codeSide"))}>
                    {`${email} — ${side(pending.codeConfirmed)}`}
                  </span>
                </>
              )}
              <span className="text-on-surface-variant" {...testAttributes(node("pair.linkLabel"))}>
                Link
              </span>
              <span className="[overflow-wrap:anywhere]" {...testAttributes(node("pair.linkSide"))}>
                {`${pending.newEmail} — ${side(pending.linkConfirmed)}`}
              </span>
            </div>
          </div>

          {pending.requiresCode && pending.codeConfirmed && (
            <div className="mt-6">
              <QuietNote node={node("interim")}>{`Done on this side — now open the link at ${pending.newEmail}.`}</QuietNote>
            </div>
          )}

          {codeOwed ? (
            <form onSubmit={onConfirm} noValidate className="flex flex-col">
              <div className="mt-6">
                <FormTextField
                  label="Confirmation code"
                  kind="digits"
                  mono
                  enterKeyHint="go"
                  value={code}
                  onChange={setCode}
                  hint={`From the message to ${email}.`}
                  error={fieldError?.line ?? null}
                  node={node("code")}
                />
              </div>
              <div className="mt-6 flex flex-col gap-2">
                {/* A Resend's line stands above Confirm the code even while the
                    commit waits for a code (ChangeEmailConfirm.md:48, :50);
                    the waiting commit itself speaks no fault. */}
                {code === "" && fault !== null && (
                  <p role="alert" className="m-0 text-body-medium text-error" data-testid="commit-fault">
                    {fault}
                  </p>
                )}
                <WaitingCommit
                  label="Confirm the code"
                  busyLabel="Confirming the code…"
                  reason="Waiting for the code"
                  waiting={code === ""}
                  busy={busy}
                  fault={fault}
                  node={node("commit")}
                />
              </div>
            </form>
          ) : (
            fault !== null && (
              <p role="alert" className="m-0 mt-6 text-body-medium text-error" data-testid="commit-fault">
                {fault}
              </p>
            )
          )}

          <div className="mt-6">
            <QuietNote node={node("note")}>
              Until both sides land your account keeps the address it has, and a reset still goes there.
            </QuietNote>
          </div>
          <div className="mt-4 flex">
            <InlineAction size="sm" onClick={() => void onCancel()} busy={canceling} node={node("cancel")}>
              Cancel the change
            </InlineAction>
          </div>
        </>
      )}
      <Snackbar testId="change-email-snackbar" message={snackbar} onDismiss={dismiss} />
    </TaskPage>
  );
}
