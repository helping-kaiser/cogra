"use client";

// CHANGE YOUR PASSWORD (design/designs/canonical/screens/ChangePassword.jsx;
// behavior/ChangePassword.md; copy-voice *The settings subpages*).
//
// The form opens at rest and typing never marks a field before the next
// press. A press checks the new password's length and its repeat here — the
// client knows 12 and 128, and whether the two match — each field on its own,
// and only a well-formed pair goes out; the server's own WEAK_PASSWORD past
// those checks is the breach. The length and mismatch lines re-check live
// once they stand; a wrong current password and the breach line stand until
// the next press. A run of wrong current passwords answers the account's
// re-authentication rate limit, said in the whole-act slot above the commit (B7's
// line, ruled PR-4), as does a press that gets no answer. The commit waits on
// the three fields with no line above it, and only its spoken description says
// what it waits for (ChangePassword.md:55).

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { hasCode } from "@/lib/api/outcome";
import { changePassword, fetchSettingsAccount } from "@/lib/api/settings-api";
import { BREACHED, LENGTH_LINES, PASSWORD_HINT } from "@/lib/onboarding/password-lines";
import { passwordLength } from "@/lib/onboarding/registration-rules";
import { mismatchAfterEdit, mismatchOnPress } from "@/lib/onboarding/repeat-password";
import { useActPress } from "@/lib/session/act-surface";
import { useAuthGuard } from "@/lib/session/runtime";
import { part, type DataNode } from "@/lib/ui/data-node";
import { formFaultLine } from "@/lib/ui/error-messages";
import { FormPasswordField } from "@/lib/ui2/form-fields";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { WaitingCommit } from "@/lib/ui2/waiting-commit";

import { RATE_LIMITED_LINE, TaskPage } from "@/lib/ui2/task-page";

const NODE: DataNode = { path: "changePassword" };

const WRONG_CURRENT = "That password isn't right.";

export function ChangePasswordView() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const router = useRouter();
  const pressed = useActPress();

  const [account, setAccount] = useState<string | undefined>(undefined);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [currentError, setCurrentError] = useState<string | null>(null);
  /** `length` re-checks live; `breach` stands until the next press. */
  const [nextError, setNextError] = useState<{ kind: "length" | "breach"; line: string } | null>(null);
  const [repeat, setRepeat] = useState("");
  const [repeatError, setRepeatError] = useState<string | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The account's address, for the hidden username a password manager reads.
  useEffect(() => {
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (outcome.kind === "success") setAccount(outcome.value.email ?? undefined);
    });
  }, [client, guard]);

  const onNext = (value: string) => {
    setNext(value);
    if (nextError?.kind === "length") {
      const length = passwordLength(value);
      setNextError(length === "ok" ? null : { kind: "length", line: LENGTH_LINES[length] });
    }
    setRepeatError(mismatchAfterEdit(repeatError, value, repeat));
  };
  const onRepeat = (value: string) => {
    setRepeat(value);
    setRepeatError(mismatchAfterEdit(repeatError, next, value));
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || current === "" || next === "" || repeat === "") return;
    // The change is the pressing account's (SignOutConfirm.md:41, :81).
    const press = pressed();
    if (press === null) return;
    setCurrentError(null);
    setFault(null);
    const length = passwordLength(next);
    const mismatch = mismatchOnPress(next, repeat);
    setNextError(length === "ok" ? null : { kind: "length", line: LENGTH_LINES[length] });
    setRepeatError(mismatch);
    if (length !== "ok" || mismatch !== null) return;
    setBusy(true);
    const outcome = await press.run(() => changePassword(client, current, next));
    setBusy(false);
    if (outcome.kind === "success") {
      if (press.mine()) router.push("/settings?done=password");
      return;
    }
    if (!press.still()) return;
    if (hasCode(outcome, "INVALID_CREDENTIALS")) setCurrentError(WRONG_CURRENT);
    else if (hasCode(outcome, "WEAK_PASSWORD")) setNextError({ kind: "breach", line: BREACHED });
    else if (hasCode(outcome, "RATE_LIMITED")) setFault(RATE_LIMITED_LINE);
    // ChangePassword.md:37 / :39 — an INTERNAL on the errors array was answered.
    else setFault(formFaultLine(outcome));
  };

  return (
    <TaskPage
      node={NODE}
      backHref="/settings"
      backLabel="Back to settings"
      title="Change your password"
      lead="Changing your password signs out every other device. This one stays signed in."
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col">
        <div className="mt-8">
          <FormPasswordField
            label="Current password"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
            account={account}
            enterKeyHint="next"
            error={currentError}
            node={part(NODE, "current")}
          />
        </div>
        <div className="mt-6">
          <FormPasswordField
            label="New password"
            value={next}
            onChange={onNext}
            autoComplete="new-password"
            enterKeyHint="next"
            hint={PASSWORD_HINT}
            error={nextError?.line ?? null}
            node={part(NODE, "password")}
          />
        </div>
        <div className="mt-6">
          <FormPasswordField
            label="Repeat password"
            value={repeat}
            onChange={onRepeat}
            autoComplete="new-password"
            error={repeatError}
            node={part(NODE, "confirm")}
          />
        </div>
        <div className="mt-6">
          <WaitingCommit
            label="Change password"
            busyLabel="Changing password…"
            reason="Waiting for both passwords"
            waiting={current === "" || next === "" || repeat === ""}
            busy={busy}
            fault={fault}
            node={part(NODE, "commit")}
          />
        </div>
        <div className="mt-6">
          <QuietNote node={part(NODE, "note")}>
            Your current password is asked for even though you are signed in: a live session is not
            proof enough to change the credential behind it.
          </QuietNote>
        </div>
      </form>
    </TaskPage>
  );
}
