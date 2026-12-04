"use client";

// The key ceremony (auth.md "Application" step 3; Android's
// KeyCeremonyScreen).

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { DeclineAnswer, DeclinedKey, PreparedKey } from "@/lib/identity/key-ceremony";
import { ceremonyBackHref } from "@/lib/identity/key-custody-routes";
import { useRegistrationFlow, useKeyCeremony, useRegistrationProgress } from "@/lib/signing/provider";
import { Button } from "@/lib/ui/button";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { pressFaultLine } from "@/lib/ui/recovery-code";
import { TransportError } from "@/lib/ui/transport-error";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { PillButton } from "@/lib/ui2/pill-button";
import { RecoveryCodeScreen } from "@/lib/ui2/recovery-code-screen";

/** The ceremony's ending (RecoveryCode.md:33). */
export const KEY_MADE_AND_BACKED_UP = "Key made and backed up.";

/**
 * `from` is the door the ceremony was opened by (`?from=settings` from a key
 * row in settings, else the applicant's feed): where its end returns.
 */
export function KeyCeremonyView({ from = null }: { from?: string | null }) {
  const ceremony = useKeyCeremony();
  const flow = useRegistrationFlow();
  const progress = useRegistrationProgress();
  const router = useRouter();

  const [inProgress, setInProgress] = useState(false);
  const [prepared, setPrepared] = useState<PreparedKey | null>(null);
  const recoveryCode = prepared?.code ?? null;
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [askingReady, setAskingReady] = useState(false);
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

  // The declined offer's key, minted at its first press and held for every
  // retry: an attach whose answer was lost may have landed, and a fresh mint
  // would replace what may already be the account's only bound key.
  const declined = useRef<DeclinedKey | null>(null);

  const mintAndAttach = async (): Promise<boolean> => {
    setInProgress(true);
    setAttachError(null);
    let answer: DeclineAnswer;
    try {
      declined.current ??= await ceremony.createActorKey();
      answer = await declined.current.attach();
    } catch (cause) {
      answer = { kind: "failed", cause };
    }
    switch (answer.kind) {
      case "attached":
      // KeyCeremony.md:33: the ceremony ends into the feed — no line, no Retry.
      case "approvedMeanwhile":
        return true;
      default:
        setInProgress(false);
        setAttachError(
          answer.kind === "refused" && answer.errors.some((e) => e.code === "ACTOR_KEY_IN_USE")
            ? "keyInUse"
            : "network",
        );
        return false;
    }
  };

  // `Create my recovery code` asks first (KeyConfirm.md:3): nothing is made
  // and no code shows until `Show my code` answers.
  const onAccept = () => {
    if (inProgress || prepared !== null) return;
    setAskingReady(true);
  };

  // Mints and seals in memory only; the key is kept, attached and backed up
  // at the typed-back press (RecoveryCode.md:33, KeyConfirm.md:15).
  const onShowCode = async () => {
    if (inProgress || prepared !== null) return;
    setAskingReady(false);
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

  if (prepared !== null) {
    return (
      <RecoveryCodeScreen
        testId="backup_code"
        code={prepared.code}
        onConfirmed={async () => {
          const answer = await prepared.confirm();
          switch (answer.kind) {
            case "backedUp":
              // RecoveryCode.md:33: back where the ceremony began, and the
              // snackbar says so there — carried, since this screen is gone
              // by the time it shows.
              carrySnackbar(KEY_MADE_AND_BACKED_UP);
              flow.ensureAdvancing();
              router.replace(ceremonyBackHref(from));
              return null;
            case "approvedMeanwhile":
              // RecoveryCode.md:37, KeyCeremony.md:33: the ceremony ends into
              // the feed, whose head is the member's key-elsewhere card — no
              // line, no Retry, no snackbar.
              finish();
              return null;
            default:
              return pressFaultLine(answer);
          }
        }}
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 px-6 py-12">
      <h1 className="text-headline-small">Your key, your actor</h1>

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
      {askingReady && (
        // KeyConfirm: Cancel, the scrim, Back and Escape close it with
        // nothing made; `Show my code` is the filled answer.
        <DialogSurface
          title="Ready to record your code?"
          body={[
            "The next screen shows your recovery code — 26 characters, shown once, meant only for your eyes. Have somewhere safe ready to keep it, and you stay on that screen until the code is confirmed.",
          ]}
          onDismiss={() => setAskingReady(false)}
          testId="key_confirm"
          actions={
            <>
              <PillButton testId="key_confirm_cancel" variant="text" onClick={() => setAskingReady(false)}>
                Cancel
              </PillButton>
              <PillButton testId="key_confirm_show" onClick={() => void onShowCode()}>
                Show my code
              </PillButton>
            </>
          }
        />
      )}
    </main>
  );
}
