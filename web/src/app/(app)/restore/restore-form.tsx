"use client";

// RESTORE YOUR KEY (design/designs/canonical/screens/Restore.jsx,
// RestoreError.jsx, RestoreLength.jsx; behavior/Restore.md and its two
// states). Actor restore (auth.md "Key recovery"; Android's RestoreScreen): the
// recovery code fetches the newest blob and opens it on device. Success
// pokes the poll loop — a staged Registration may be waiting on this key
// — and returns where the restore began (its `from`; home when none). The commit
// waits on the code with no line above it, and only its spoken description says
// so (Restore.md:55).
//
// WHAT A REFUSAL SAYS, AND WHERE. A code of the wrong length and a code that
// does not open the backup read on the field; everything about the whole act
// reads above the button, which stays, the retry. No line comes while typing:
// the length line alone re-checks and goes at 26 characters
// (RestoreLength.md:9), every other stands until the next press (Restore.md:45).

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { answerLost } from "@/lib/api/outcome";
import { RecoveryCode } from "@/lib/crypto/key-backup";
import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { RESTORE_BACK_HREF, RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { restoreActor, type RestoreResult } from "@/lib/identity/restorer";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
import { useRegistrationFlow } from "@/lib/signing/provider";
import { keptOpinions, listKeptPicks } from "@/lib/stance/kept-picks";
import { keptPicksHref } from "@/lib/stance/kept-picks-route";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { RESTORE_HOME, restoreOrigin } from "@/lib/ui/restore-origin";
import { Checkbox } from "@/lib/ui2/checkbox";
import { FormTextField } from "@/lib/ui2/form-fields";
import { TaskPage } from "@/lib/ui2/task-page";
import { WaitingCommit } from "@/lib/ui2/waiting-commit";

/** The field's own line, or null when the result is not about the code. */
function fieldLineOf(result: RestoreResult | null): string | null {
  switch (result?.kind) {
    case "malformedCode":
      return "A recovery code is 26 characters.";
    case "wrongCode":
      return "That code doesn't check out.";
    default:
      return null;
  }
}

/** The line about the whole act, above the button, or null. */
function faultLineOf(result: RestoreResult | null): string | null {
  switch (result?.kind) {
    // Restore.md:33, :35. A refusal this device makes itself reads as an
    // answered one (NetworkError.md:7).
    case "failed":
      return answerLost(result) ? NO_ANSWER_LINE : NOT_THROUGH_LINE;
    // No rule words these two on this screen.
    case "noBackup":
      return "This account has no key backup to restore from.";
    case "rateLimited":
      return "Too many attempts — wait a moment and try again.";
    default:
      return null;
  }
}

export function RestoreForm({
  store = identityStore,
  deviceLock,
}: {
  /** Test injection. */
  store?: IdentityStore;
  deviceLock?: DeviceLockEngine;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const clientLock = useDeviceLock();
  const lock = deviceLock ?? clientLock;
  const account = useActiveAccountId();
  const flow = useRegistrationFlow();
  const router = useRouter();
  // WHERE THE RESTORE BEGAN (Restore.md:39, :43; `restore-origin.ts`) — never
  // the restore itself.
  const origin = restoreOrigin(useSearchParams().get("from"));
  const from = origin === RESTORE_ROUTE || origin.startsWith(`${RESTORE_ROUTE}?`) ? RESTORE_HOME : origin;

  const [code, setCode] = useState("");
  const [dontRemember, setDontRemember] = useState(false);
  const [inProgress, setInProgress] = useState(false);
  const [result, setResult] = useState<RestoreResult | null>(null);

  const fault = faultLineOf(result);

  const onCode = (value: string) => {
    setCode(value);
    if (result?.kind === "malformedCode" && RecoveryCode.normalize(value).length === 26) setResult(null);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (code === "" || inProgress) return;
    setInProgress(true);
    setResult(null);
    const outcome = await restoreActor({ client, guard, store }, code);
    if (outcome.kind === "restored") {
      // The restore offers the same "don't remember me" opt-in as login
      // (auth.md "Sign-out") — always written, so an unchecked restore
      // clears an earlier flag.
      await store.setEphemeral(dontRemember);
      // The opt-in's lock (sign-out-custody §3.4): obtained when ticked,
      // discarded when not. Best effort here — a restore is already signed
      // in, and a lock that did not arrive is retried at the next start.
      if (account !== null) {
        try {
          if (dontRemember) await lock.ensureHeld(account);
          else await lock.discard(account);
        } catch {
          // retried at the next start
        }
      }
    }
    setInProgress(false);
    setResult(outcome);
    if (outcome.kind === "restored") {
      flow.ensureAdvancing();
      // PICKS KEPT WHILE THE KEY WAS AWAY open their review, under the
      // restore's own snackbar, and never sign on their own (Restore.md:43);
      // with none waiting the same words ride home (:39).
      const waiting =
        account === null ? [] : keptOpinions(await listKeptPicks(account).catch(() => []));
      carrySnackbar("Your key is on this browser now.");
      router.replace(waiting.length > 0 ? keptPicksHref(from) : from);
    }
  };

  return (
    // The arrow is held from the press itself (Restore.md:49).
    <TaskPage backHref={RESTORE_BACK_HREF} backHeld={inProgress} title="Restore your key">
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormTextField
          label="Recovery code"
          kind="code"
          mono
          // The browser is asked to keep no copy of a code typed here.
          autoComplete="off"
          enterKeyHint="go"
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
          value={code}
          onChange={onCode}
          error={fieldLineOf(result)}
          testId="restore_code"
        />
        <Checkbox
          label="Don't remember this account on this device"
          checked={dontRemember}
          onChange={setDontRemember}
          testId="restore_dont_remember"
        />
        {/* No line stands above a button that waits on an empty field (Restore.md:55). */}
        {fault !== null && code !== "" && (
          <p role="alert" data-testid="restore_fault" className="m-0 text-body-medium text-error">
            {fault}
          </p>
        )}
        <WaitingCommit
          label="Restore the key"
          busyLabel="Restoring the key…"
          reason="Waiting for your recovery code"
          waiting={code === ""}
          busy={inProgress}
          testId="restore_submit"
        />
      </form>
      <p className="m-0 mt-6 text-body-small text-on-surface-variant">
        This is the only way to restore your key. If the code is gone too, the key can&apos;t be brought back — your
        sign-in still works.
      </p>
    </TaskPage>
  );
}
