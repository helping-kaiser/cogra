"use client";

// DELETE ACCOUNT · CHECK YOUR MAIL (design/designs/canonical/screens/
// DeleteAccountMail.jsx; DeleteAccountMail.md). Where the request lands: the
// confirmation is the mailed link, so the one thing this screen owes the reader
// is that nothing is scheduled yet. THE ADDRESS IS NAMED, NOT DESCRIBED — read
// from the account, never carried in the URL — and no expiry is claimed.
//
// `Resend the link` re-calls the request with the choice the request screen
// recorded (`?content=`, client memory of its checkbox — the erasure packet's
// reading); the new request supersedes the earlier one, and the snackbar names
// the address it went to (`:13`). A spent mail rate limit says the drawn line above
// the Resend instead, which stays and sends nothing (`:15`). No band stands
// here: nothing is confirmed. Back and closing change nothing.

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { requestAccountDeletion } from "@/lib/api/deletion-api";
import { hasCode } from "@/lib/api/outcome";
import { fetchSettingsAccount } from "@/lib/api/settings-api";
import { DeletionCommit } from "@/lib/deletion/deletion-commit";
import { mailBody, resentTo } from "@/lib/deletion/deletion-copy";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import { useActPress, useOwnFailure } from "@/lib/session/act-surface";
import { useAuthGuard } from "@/lib/session/runtime";
import { part, type DataNode } from "@/lib/ui/data-node";
import { formFaultLine } from "@/lib/ui/error-messages";
import { Snackbar } from "@/lib/ui/snackbar";
import { TransportError } from "@/lib/ui/transport-error";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { NOT_A_RETRY_LIMIT_LINE, TaskPage } from "@/lib/ui2/task-page";

const NODE: DataNode = { path: "deleteAccount" };
const node = (tail: string) => part(NODE, tail);

export function DeleteAccountMailView() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const pressed = useActPress();
  const router = useRouter();
  const status = useAccountDeletion();
  const includeContent = useSearchParams().get("content") === "1";

  const [email, setEmail] = useState<string | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  /** The Resend's wait and its fault, their presser's alone (SignOutConfirm.md:41). */
  const [waiting, setWaiting] = useOwnFailure<true>();
  const [fault, setFault] = useOwnFailure<string>();
  const resending = waiting !== null;
  const [snackbar, setSnackbar] = useState<string | null>(null);
  const slow = useSlowAnswer(resending);
  const dismiss = useCallback(() => setSnackbar(null), []);

  useEffect(() => {
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (outcome.kind === "success") setEmail(outcome.value.email ?? null);
      else setReadFailed(true);
    });
  }, [client, guard]);

  const onResend = async () => {
    if (resending) return;
    const press = pressed();
    if (press === null) return;
    setWaiting(press.by, true);
    setFault(press.by, null);
    const outcome = await press.run(() => requestAccountDeletion(client, includeContent));
    setWaiting(press.by, null);
    if (outcome.kind === "success") {
      if (!press.mine()) return;
      if (outcome.value !== null) {
        // Confirmed meanwhile: the request changed nothing, and the grace page is where it stands.
        status.setDeletion(outcome.value);
        router.replace("/settings/delete/pending");
        return;
      }
      // The snackbar names the address; with none read, nothing is claimed about where it went.
      if (email !== null) setSnackbar(resentTo(email));
      return;
    }
    // The spent rate limit's line stands above the Resend, which stays (DeleteAccountMail.md:15).
    if (hasCode(outcome, "RATE_LIMITED")) {
      setFault(press.by, NOT_A_RETRY_LIMIT_LINE);
      return;
    }
    // Offline and INTERNAL each stand their line above Resend the link, which
    // stays the retry; never a snackbar (DeleteAccountMail.md:17, :27).
    setFault(press.by, formFaultLine(outcome));
  };

  return (
    <TaskPage
      node={NODE}
      backHref="/settings"
      backLabel="Back to settings"
      title="Check your mail"
      lead={email === null ? undefined : mailBody(email)}
    >
      {readFailed && email === null && <TransportError testId="delete-account-mail-read-failed" />}
      <div className="mt-6">
        <QuietNote node={node("note")}>
          Until you open it nothing is scheduled and nothing has changed. Closing this screen changes nothing either —
          the link is the whole of it.
        </QuietNote>
      </div>
      <DeletionCommit
        label="Resend the link"
        busyLabel={slow ? "Resending the link…" : undefined}
        busy={resending}
        fault={fault}
        onCommit={() => void onResend()}
        node={node("resend")}
        variant="outline"
      />
      <Snackbar testId="delete-account-mail-snackbar" message={snackbar} onDismiss={dismiss} />
    </TaskPage>
  );
}
