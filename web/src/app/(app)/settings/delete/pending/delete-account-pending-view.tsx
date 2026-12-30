"use client";

// DELETE ACCOUNT · DURING THE GRACE (design/designs/canonical/screens/
// DeleteAccountPending.jsx; DeleteAccountPending.md). What the settings row
// opens once the deletion is confirmed: the deadline in full and `Cancel`, the
// band's word for the same act, done here on purpose.
//
// THE BAND STEPS ASIDE ON THIS ONE PAGE (`:9`) — the page itself is the
// deletion's, and a band above it would say the paragraph twice. CANCELLING
// ASKS NOTHING: settings returns with the band gone, the row back to `Delete
// account` and the canceled snackbar, never with Undo (`:11`). With no
// answer or a refused one the deletion stands, and the line above `Cancel` says
// which (`:15`; NetworkError.md:5).
//
// THE KEY SHOWS HERE TOO (`:19`, `:21`): the shared key step between the
// deadline and `Cancel`, holding neither `Cancel` nor the back arrow.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { DeletionCommit } from "@/lib/deletion/deletion-commit";
import { pendingBody } from "@/lib/deletion/deletion-copy";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import type { BackupManager } from "@/lib/identity/backup";
import type { IdentityStore } from "@/lib/identity/store";
import { useActPress, useOwnFailure } from "@/lib/session/act-surface";
import { part, type DataNode } from "@/lib/ui/data-node";
import { formFaultLine } from "@/lib/ui/error-messages";
import { KeyStep } from "@/lib/ui2/key-step";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { TaskPage } from "@/lib/ui2/task-page";

const NODE: DataNode = { path: "deleteAccount" };

export function DeleteAccountPendingView({
  store,
  backup,
}: {
  /** Test injection, for the key step. */
  store?: IdentityStore;
  backup?: BackupManager;
} = {}) {
  const router = useRouter();
  const status = useAccountDeletion();
  const pressed = useActPress();
  const refresh = status.refresh;
  /** The Cancel's wait and its fault, their presser's alone (SignOutConfirm.md:41). */
  const [waiting, setWaiting] = useOwnFailure<true>();
  const [fault, setFault] = useOwnFailure<string>();
  const canceling = waiting !== null;
  const slow = useSlowAnswer(canceling);
  /** Set once this page's own Cancel landed, so the empty standing it leaves is not read as "nothing to show". */
  const [canceled, setCanceled] = useState(false);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const standing = status.standing;
  const grace = standing?.deletion ?? null;

  // Nothing stands — canceled elsewhere, or never confirmed: settings says where it is.
  // This page's own Cancel empties the standing while it is still in flight,
  // so neither that moment nor the one after it reads as "nothing stands".
  useEffect(() => {
    if (standing !== null && grace === null && !canceling && !canceled) router.replace("/settings");
  }, [standing, grace, canceling, canceled, router]);

  const onCancel = async () => {
    if (canceling) return;
    const press = pressed();
    if (press === null) return;
    setWaiting(press.by, true);
    setFault(press.by, null);
    const outcome = await status.cancel(press);
    setWaiting(press.by, null);
    if (outcome.kind === "success") {
      // The answer is the account's that pressed; whoever is here now is not moved by it.
      if (!press.mine()) return;
      setCanceled(true);
      router.push("/settings?done=deletionCanceled");
      return;
    }
    setFault(press.by, formFaultLine(outcome));
  };

  return (
    <TaskPage
      node={NODE}
      backHref="/settings"
      backLabel="Back to settings"
      title="Delete account"
      lead={grace === null ? undefined : pendingBody(grace, status.now)}
      deletionBand={false}
    >
      {grace !== null && (
        <>
          <KeyStep node={part(NODE, "export")} className="mt-6" store={store} backup={backup} />
          <DeletionCommit
            label="Cancel"
            busyLabel={slow ? "Canceling…" : undefined}
            busy={canceling}
            fault={fault}
            onCommit={() => void onCancel()}
            node={part(NODE, "cancel")}
          />
        </>
      )}
    </TaskPage>
  );
}
