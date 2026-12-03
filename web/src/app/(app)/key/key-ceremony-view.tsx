"use client";

// The key ceremony (auth.md "Application" step 3; Android's
// KeyCeremonyScreen).

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { PreparedKey } from "@/lib/identity/key-ceremony";
import { useRegistrationFlow, useKeyCeremony, useRegistrationProgress } from "@/lib/signing/provider";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { pressFaultLine, RecoveryCode } from "@/lib/ui/recovery-code";
import { TransportError } from "@/lib/ui/transport-error";

export function KeyCeremonyView() {
  const ceremony = useKeyCeremony();
  const flow = useRegistrationFlow();
  const progress = useRegistrationProgress();
  const router = useRouter();

  const [inProgress, setInProgress] = useState(false);
  const [prepared, setPrepared] = useState<PreparedKey | null>(null);
  const recoveryCode = prepared?.code ?? null;
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [attachError, setAttachError] = useState<"network" | "keyInUse" | null>(null);

  // Already attached and not mid-ceremony: nothing to do here.
  const attached = progress?.kind === "awaitingApproval" && progress.keyAttached;
  useEffect(() => {
    if (attached && recoveryCode === null && !inProgress) router.replace("/");
  }, [attached, recoveryCode, inProgress, router]);

  // THE CODE SCREEN IS A TRAP (design/readme.md §13, entry): no back
  // affordance, and the only way out is the code typed or pasted back. The
  // browser's back is held by the code screen itself (`RecoveryCode`). Reload
  // and tab-close get `beforeunload`, whose `preventDefault` is MDN's own way
  // to ask the browser for its leave-this-page confirmation
  // (https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)
  // — a courtesy only: nothing exists before the press, so leaving costs the
  // unconfirmed code and nothing else (RecoveryCode.md:41).
  const showingCode = recoveryCode !== null;
  useEffect(() => {
    if (!showingCode) return;
    const confirmLeaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmLeaving);
    return () => window.removeEventListener("beforeunload", confirmLeaving);
  }, [showingCode]);

  const finish = () => {
    flow.ensureAdvancing();
    router.replace("/");
  };

  const mintAndAttach = async (): Promise<boolean> => {
    setInProgress(true);
    setAttachError(null);
    await ceremony.createActorKey();
    const outcome = await ceremony.attachActorKey();
    if (outcome.kind !== "success") {
      setInProgress(false);
      setAttachError(
        outcome.kind === "refused" && outcome.errors.some((e) => e.code === "ACTOR_KEY_IN_USE")
          ? "keyInUse"
          : "network",
      );
      return false;
    }
    return true;
  };

  // Mints and seals in memory only; the key is kept, attached and backed up
  // at the typed-back press (RecoveryCode.md:33).
  const onAccept = async () => {
    if (inProgress || prepared !== null) return;
    setInProgress(true);
    setAttachError(null);
    const next = await ceremony.prepareBackedKey();
    setInProgress(false);
    setPrepared(next);
  };

  const onConfirmDecline = async () => {
    if (inProgress) return;
    setConfirmingDecline(false);
    if (!(await mintAndAttach())) return;
    setInProgress(false);
    finish();
  };

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-6 py-12">
      <h1 className="text-headline-small">Your key, your actor</h1>

      {prepared === null ? (
        <>
          <p className="text-body-medium text-on-surface-variant">
            Your posts, relationships, and standing belong to a signing key that lives only on your
            devices — CoGra never holds it. A recovery code lets you restore that key if this
            browser is lost. We recommend creating one now.
          </p>
          {attachError === "network" && <TransportError testId="ceremony_attach_error" />}
          {attachError === "keyInUse" && (
            <p
              role="alert"
              data-testid="ceremony_key_in_use"
              className="text-body-medium text-error"
            >
              This device&apos;s signing key already belongs to another account. Sign in to that
              account to use it — a key can only ever back one account.
            </p>
          )}
          {inProgress && (
            <p role="status" data-testid="backup_progress" className="text-body-medium text-on-surface-variant">
              Working…
            </p>
          )}
          {!confirmingDecline && (
            <>
              <Button testId="backup_accept" onClick={onAccept} disabled={inProgress}>
                Create my recovery code
              </Button>
              <Button
                testId="backup_decline"
                variant="outline"
                onClick={() => setConfirmingDecline(true)}
                disabled={inProgress}
              >
                Not now
              </Button>
            </>
          )}
          {confirmingDecline && (
            /* Material's dialog surface and shape (§2.4, §4): a step above the
               card tier, since it interrupts rather than sits in the flow. */
            <div
              role="alertdialog"
              aria-labelledby="decline-title"
              aria-describedby="decline-consequence"
              className="flex flex-col gap-3 rounded-extra-large bg-surface-container-high p-4"
            >
              <h2 id="decline-title" className="text-headline-small">
                Continue without a backup?
              </h2>
              <p
                id="decline-consequence"
                data-testid="backup_decline_consequence"
                className="text-body-medium text-on-surface-variant"
              >
                If this browser&apos;s data is lost, your posts, relationships, and standing are
                permanently lost with it. Your login would survive, but the actor behind it can
                never be restored. You can create a backup later in Settings.
              </p>
              <Button testId="backup_decline_confirm" onClick={onConfirmDecline}>
                I accept the risk
              </Button>
              <Button
                testId="backup_decline_cancel"
                variant="outline"
                onClick={() => setConfirmingDecline(false)}
              >
                Go back
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <Card>
            <RecoveryCode
              testId="backup_code"
              code={prepared.code}
              explainer="Write this code down and keep it somewhere safe. It is shown only this once — CoGra cannot recover it for you."
              onConfirmed={async () => {
                const answer = await prepared.confirm();
                if (answer.kind !== "backedUp") return pressFaultLine(answer);
                finish();
                return null;
              }}
            />
          </Card>
        </>
      )}
    </main>
  );
}
