"use client";

// Actor restore (auth.md "Key recovery"; Android's RestoreScreen): the
// recovery code fetches the newest blob and opens it on device. Success
// pokes the poll loop — a staged Registration may be waiting on this key
// — and returns where the restore began (its `from`; home when none). The commit
// waits on the code with no line above it, and only its spoken description says
// so (Restore.md:55).

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import type { DeviceLockEngine } from "@/lib/identity/device-lock";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { restoreActor, type RestoreResult } from "@/lib/identity/restorer";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard, useDeviceLock } from "@/lib/session/runtime";
import { useRegistrationFlow } from "@/lib/signing/provider";
import { keptOpinions, listKeptPicks } from "@/lib/stance/kept-picks";
import { keptPicksHref } from "@/lib/stance/kept-picks-route";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { RESTORE_HOME, restoreOrigin } from "@/lib/ui/restore-origin";
import { WaitingCommit } from "@/lib/ui2/waiting-commit";

function restoreMessage(result: RestoreResult): string | null {
  switch (result.kind) {
    case "malformedCode":
      return "A recovery code is 26 letters and digits — check for missing ones.";
    case "wrongCode":
      return "That code doesn't open your backup. Check it and try again.";
    case "noBackup":
      return "This account has no key backup to restore from.";
    case "rateLimited":
      return "Too many attempts — wait a moment and try again.";
    case "failed":
      return "Can't reach the server. Check your connection and try again.";
    case "restored":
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

  const errorMessage = result === null ? null : restoreMessage(result);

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
      // restore's own snackbar, and never sign on their own (Restore.md:41).
      const waiting =
        account === null ? [] : keptOpinions(await listKeptPicks(account).catch(() => []));
      if (waiting.length > 0) {
        carrySnackbar("Your key is on this browser now.");
        router.replace(keptPicksHref(from));
        return;
      }
      router.replace(from);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-6 py-12">
      <h1 className="text-headline-small">Restore your key</h1>
      <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor="restore-code" className="text-label-large">
            Recovery code
          </label>
          <input
            id="restore-code"
            data-testid="restore_code"
            type="text"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setResult(null);
            }}
            autoComplete="off"
            spellCheck={false}
            className="rounded-extra-small border border-outline bg-transparent px-3 py-2 font-mono"
          />
        </div>
        <label htmlFor="restore-dont-remember" className="flex items-center gap-2 text-body-medium">
          <input
            id="restore-dont-remember"
            data-testid="restore_dont_remember"
            type="checkbox"
            checked={dontRemember}
            onChange={(event) => setDontRemember(event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Don&apos;t remember this account on this device
        </label>
        {errorMessage !== null && (
          <p role="alert" data-testid="restore_error" className="text-body-medium text-error">
            {errorMessage}
          </p>
        )}
        {result?.kind === "restored" && (
          <p role="status" data-testid="restore_success" className="text-body-medium">
            Your key is back on this browser.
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
    </main>
  );
}
