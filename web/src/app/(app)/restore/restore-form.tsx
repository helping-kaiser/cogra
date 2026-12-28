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
//
// TICKED, THE DEVICE LOCK COMES FIRST (Restore.md:37; auth.md "Device lock"):
// without one held nothing is restored and nothing is stored.

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { answerLost } from "@/lib/api/outcome";
import { RecoveryCode } from "@/lib/crypto/key-backup";
import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { RESTORE_BACK_HREF, RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { restoreActor, type RestoreResult } from "@/lib/identity/restorer";
import { useActPress } from "@/lib/session/act-surface";
import { useActiveAccountId, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
import { holdOwnLock } from "@/lib/settings/own-lock";
import { useRegistrationFlow } from "@/lib/signing/provider";
import { keptOpinions, listKeptPicks } from "@/lib/stance/kept-picks";
import { keptPicksHref } from "@/lib/stance/kept-picks-route";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE, WRONG_CODE_LINE } from "@/lib/ui/error-messages";
import { RESTORE_HOME, restoreOrigin } from "@/lib/ui/restore-origin";
import { Checkbox } from "@/lib/ui2/checkbox";
import { FormTextField } from "@/lib/ui2/form-fields";
import { NO_BACKUP_TO_OPEN } from "@/lib/ui2/key-step";
import { NOT_A_RETRY_LIMIT_LINE, RATE_LIMITED_LINE, TaskPage } from "@/lib/ui2/task-page";
import { WaitingCommit } from "@/lib/ui2/waiting-commit";

/** The field's own line, or null when the result is not about the code. */
function fieldLineOf(result: RestoreResult | null): string | null {
  switch (result?.kind) {
    case "malformedCode":
      return "A recovery code is 26 characters.";
    case "wrongCode":
      return WRONG_CODE_LINE;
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
    // Restore.md:59, :61.
    case "noBackup":
      return NO_BACKUP_TO_OPEN;
    case "rateLimited":
      return RATE_LIMITED_LINE;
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
  const tokens = useTokenStore();
  const account = useActiveAccountId();
  const pressed = useActPress();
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

  /** A ticked press that held no device lock, until the next one (Restore.md:37, :45). */
  const [lockRefused, setLockRefused] = useState(false);

  // One line for every answer that holds no lock, no answer among them
  // (Restore.md:37, jakob 2026-12-23).
  const fault = lockRefused ? NOT_A_RETRY_LIMIT_LINE : faultLineOf(result);

  const onCode = (value: string) => {
    setCode(value);
    if (result?.kind === "malformedCode" && RecoveryCode.normalize(value).length === 26) setResult(null);
  };

  /**
   * Takes the signed-in account's device lock. One left by an earlier press
   * answers at once, so a failed restore gives none back. `broken` is this
   * device's own fault, not the lock's answer: its storage threw, or no
   * account, or by now another one, is signed in to hold it for.
   */
  const takeLock = async (): Promise<"held" | "notHeld" | "broken"> => {
    const press = pressed();
    if (press === null || press.by === null) return "broken";
    try {
      const { kind } = await holdOwnLock(press, { lock, client, guard, tokens });
      return kind === "lost" || (kind === "held" && !press.mine()) ? "broken" : kind;
    } catch {
      return "broken";
    }
  };

  /** The restore and what it records; it answers, whatever breaks. */
  const restore = async (): Promise<RestoreResult> => {
    try {
      const outcome = await restoreActor({ client, guard, store }, code);
      if (outcome.kind !== "restored") return outcome;
      // The restore offers the same "don't remember me" opt-in as login
      // (auth.md "Sign-out") — always written, so an unchecked restore
      // clears an earlier flag. Written after the key, since a code that
      // opens nothing changes nothing here (Restore.md:21).
      await store.setEphemeral(dontRemember);
      // An unchecked restore gives up the lock too (sign-out-custody §3.4),
      // best effort: a stale server half opens nothing.
      if (!dontRemember && account !== null) await lock.discard(account).catch(() => undefined);
      return outcome;
    } catch {
      // This device's own refusal, answered as one (NetworkError.md:7); the
      // press again restores the same key and writes the choice again.
      return { kind: "failed", cause: new Error("the restore did not finish on this device") };
    }
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (code === "" || inProgress) return;
    setResult(null);
    setLockRefused(false);
    // A typing slip spends none of the locks the server issues in an hour.
    if (dontRemember && RecoveryCode.normalize(code).length !== 26) {
      setResult({ kind: "malformedCode" });
      return;
    }
    setInProgress(true);
    const taken = dontRemember ? await takeLock() : "held";
    if (taken !== "held") {
      setInProgress(false);
      if (taken === "notHeld") setLockRefused(true);
      // Restore.md:35, a refusal this device makes itself (NetworkError.md:7).
      else setResult({ kind: "failed", cause: new Error("the device lock could not be taken here") });
      return;
    }
    const outcome = await restore();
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
