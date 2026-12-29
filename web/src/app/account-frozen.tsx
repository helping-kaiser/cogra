"use client";

// THE FROZEN ACCOUNT, BOTH KINDS (design/designs/canonical/screens/
// AccountFrozen.jsx, AccountFrozenHold.jsx; behavior/AccountFrozen.md,
// AccountFrozenHold.md). One line, the key step (or, on a browser with no key,
// the line that says so), `Sign out`, and nothing else:
// no header, no title, no bottom bar. Under a legal hold the same screen
// stands without the key step, saying nothing of the key or of a reason.
//
// THE TWO SIGN-OUTS SHARE NO CODE. An ordinary freeze signs out as Settings'
// row does, dialogs and clearing included (`use-sign-out.tsx`). A legal hold's
// clears nothing whatever the don't-remember switch says, so it is written out
// here in full: the session ends, and no store of this device is named.
//
// THE SCREEN FOLLOWS THE ACCOUNT. A frozen account sends almost nothing, so
// there is no next request to hear the end of the freeze from: the screen asks
// again when the reader comes back to it. Coming back on screen is the
// account's own read (`deletion-status.tsx`); focus and the network's return
// are asked for here. What answers reaches `account-freeze.ts`, and the gate
// opens the app or changes the kind.

import { useApolloClient } from "@apollo/client/react";
import { useCallback, useEffect, useRef, type RefObject } from "react";

import { fetchKeyBackedUp, revokeSession } from "@/lib/api/settings-api";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import type { BackupManager } from "@/lib/identity/backup";
import { identityStore } from "@/lib/identity/store";
import { CONTACT_ADDRESS } from "@/lib/report/report-problem";
import type { Freeze } from "@/lib/session/account-freeze";
import { useActPress, useOwnFailure } from "@/lib/session/act-surface";
import { useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useSignInPrefetched } from "@/lib/session/sign-in-ready";
import { buttonClassName } from "@/lib/ui/button";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { KeyStep } from "@/lib/ui2/key-step";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { useOwnFact } from "./(app)/settings/own-facts";
import { SIGNING_OUT } from "./(app)/settings/sign-out-confirm";
import { type SignOutStores, useSignOut } from "./(app)/settings/use-sign-out";

const NODE: DataNode = { path: "frozen" };

/** Test injection: the stores an ordinary sign-out may clear, and the key step's backup. */
export type AccountFrozenStores = SignOutStores & { backup?: BackupManager };

export function AccountFrozen({ freeze, ...stores }: AccountFrozenStores & { freeze: Freeze }) {
  useSignInPrefetched();
  const { refresh } = useAccountDeletion();
  useEffect(() => {
    const ask = () => void refresh();
    window.addEventListener("focus", ask);
    window.addEventListener("online", ask);
    return () => {
      window.removeEventListener("focus", ask);
      window.removeEventListener("online", ask);
    };
  }, [refresh]);

  return (
    <main className="min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-6 py-8">
        <p className="m-0 text-body-large text-on-surface" {...testAttributes(part(NODE, "line"))}>
          This account is frozen. Write to{" "}
          <span className="whitespace-nowrap">{CONTACT_ADDRESS}.</span>
        </p>
        {freeze === "HOLD" ? <HoldSignOut /> : <OrdinaryFreeze {...stores} />}
      </div>
    </main>
  );
}

function OrdinaryFreeze({ backup, ...stores }: AccountFrozenStores) {
  const { store = identityStore } = stores;
  const client = useApolloClient();
  const guard = useAuthGuard();
  const button = useRef<HTMLButtonElement | null>(null);
  // What Settings knows from its own page: the switch, and whether the account
  // has a backup.
  const [forget] = useOwnFact(useCallback(() => store.isEphemeral().catch(() => false), [store]));
  const [backedUp] = useOwnFact(
    useCallback(async () => {
      const outcome = await guard.run(() => fetchKeyBackedUp(client));
      return outcome.kind === "success" ? outcome.value : null;
    }, [client, guard]),
  );
  const { signOut, busy, slow, dialogs } = useSignOut({ ...stores, forget, backedUp, opener: button });

  return (
    <>
      <KeyStep
        node={part(NODE, "export")}
        className="mt-8"
        store={store}
        backup={backup}
        absent={
          // The key step's lead register, never the failure voice (AccountFrozen.md:49, :53).
          <p
            role="status"
            className="m-0 mt-8 text-body-medium text-on-surface-variant"
            {...testAttributes(instance(NODE, "keyAbsent", "no-key"))}
          >
            This browser no longer holds your key.
          </p>
        }
      />
      <SignOutButton busy={busy} slow={slow} onPress={() => void signOut()} buttonRef={button} />
      {dialogs}
    </>
  );
}

function HoldSignOut() {
  const client = useApolloClient();
  const tokens = useTokenStore();
  const pressed = useActPress();
  /** The wait, its presser's alone (SignOutConfirm.md:41). */
  const [waiting, setWaiting] = useOwnFailure<true>();
  const busy = waiting !== null;
  const slow = useSlowAnswer(busy);

  const signOut = async () => {
    if (busy) return;
    const press = pressed();
    if (press === null) return;
    setWaiting(press.by, true);
    try {
      // Best effort, as every sign-out: an unreachable server never keeps the
      // reader signed in (auth.md "Sign-out").
      await press.run(() => revokeSession(client, null));
    } catch {
      // the session ends on this device regardless
    }
    // The session here is another account's by now: not this reader's to end.
    if (press.still()) tokens.clear();
    else setWaiting(press.by, null);
  };

  return <SignOutButton busy={busy} slow={slow} onPress={() => void signOut()} />;
}

function SignOutButton({
  busy,
  slow,
  onPress,
  buttonRef,
}: {
  busy: boolean;
  slow: boolean;
  onPress: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onPress();
      }}
      className={`${buttonClassName({ variant: "primary" })} mt-8 w-full`}
      {...testAttributes(part(NODE, "leave"))}
    >
      {slow ? SIGNING_OUT : "Sign out"}
    </button>
  );
}
