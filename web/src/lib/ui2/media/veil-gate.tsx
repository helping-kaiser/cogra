"use client";

// WHAT A TAP ON A VEIL ASKS FIRST (ShowSensitiveConfirm.md; GuestGate.md).
// A veil never unveils at one press: a reader with an account is asked
// `Show sensitive content?`, and a guest is asked to join, who never unveils.
// Every veil in the app hands its unveil to this one gate, mounted in the
// shell, so the window is one and stands above whatever the veil stands on.
//
// `Always show` unveils the pressed post at once and turns the account's
// switch on only when the write has gone through: a write that does not leaves
// the switch off, the post unveiled all the same, and the error snackbar with
// `Retry`. Settings' own switch keeps its optimistic write.

import { useApolloClient } from "@apollo/client/react";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { setAlwaysUnveil } from "@/lib/api/settings-api";
import { type ActPress, pressAs, useActSurface, useOwnFailure } from "@/lib/session/act-surface";
import { useActiveAccountId, useAuthPhase, useTokenStore } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { setAccountFilterLevel } from "@/lib/settings/sensitive-content";
import { JoinPrompt } from "@/lib/ui/join-prompt";
import { DIDNT_GO_THROUGH_ROW } from "@/lib/ui/row-line";
import { Snackbar } from "@/lib/ui/snackbar";

import { ShowSensitiveConfirm } from "../show-sensitive-confirm";

/**
 * Asks before `unveil` runs. `veil` is the control that was tapped: focus
 * goes back to it on `Cancel`, and a failed switch write speaks in the sheet it
 * stands in.
 */
export type AskToUnveil = (unveil: () => void, veil: HTMLElement) => void;

const VeilGateContext = createContext<AskToUnveil | null>(null);

/** A veil drawn outside the app's shell (the design gallery, a lone component) unveils at the tap. */
const UNGATED: AskToUnveil = (unveil) => unveil();

export function useVeilGate(): AskToUnveil {
  return useContext(VeilGateContext) ?? UNGATED;
}

type Tap = { unveil: () => void; veil: HTMLElement; account: string | null; path: string | null };

export function VeilGate({ children }: { children: ReactNode }) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const store = useTokenStore();
  const phase = useAuthPhase();
  const account = useActiveAccountId();
  const path = usePathname();

  const [asking, setAsking] = useState<Tap | null>(null);
  const [joining, setJoining] = useState<string | null | false>(false);
  // The writer's own, shown under the writer alone and there again on their
  // return (SignOutConfirm.md:41).
  const [failed, setFailed] = useOwnFailure<{ account: string; sheet: HTMLDialogElement | null }>();
  /** The sheet that closed under its line, which the page says from then on. */
  const [left, setLeft] = useState<HTMLDialogElement | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const ask = useCallback<AskToUnveil>(
    (unveil, veil) => {
      // While the session resolves nothing is known of the reader, so the tap
      // neither unveils nor asks anyone to join.
      if (phase === "resolving") return;
      if (phase === "signedOut") setJoining(path);
      else setAsking({ unveil, veil, account, path });
    },
    [phase, account, path],
  );

  // A window belongs to the page and the account it was raised for, and is
  // dropped with them, so coming back never raises it again. Adjusting state
  // during render is React's way to reset it on a change (react.dev, "You
  // Might Not Need an Effect").
  // Another account finds it closed too, but as `Cancel` closes it: the hook
  // below lets go of the tap, handing the focus back.
  const standing = asking !== null && phase === "signedIn" && asking.path === path;
  if (asking !== null && !standing) setAsking(null);
  const open = standing && asking.account === account;
  const invited = joining !== false && phase === "signedOut" && joining === path;
  if (joining !== false && !invited) setJoining(false);

  const cancel = () => {
    returnTo.current = asking?.veil ?? null;
    setAsking(null);
  };
  // Before the effect below, which then finds the veil to go back to.
  const pressed = useActSurface(standing, { close: cancel });

  // Focus goes back after the dialog is gone: while it stands, the page
  // beneath is inert and refuses it.
  useEffect(() => {
    if (open) return;
    returnTo.current?.focus();
    returnTo.current = null;
  }, [open]);

  const show = () => {
    if (pressed()?.mine() !== true) return;
    asking?.unveil();
    setAsking(null);
  };

  const write = async (press: ActPress, writer: string, sheet: HTMLDialogElement | null) => {
    if (!press.still()) return;
    setFailed(writer, null);
    setLeft(null);
    const outcome = await press.run(() => setAlwaysUnveil(client, true));
    if (outcome.kind === "success") {
      // The writer signed out meanwhile, or another account in: the level in
      // this tab is not the writer's to set.
      if (press.mine()) setAccountFilterLevel(outcome.value);
      return;
    }
    // No answer and an answered refusal alike.
    setFailed(writer, { account: writer, sheet });
  };

  const alwaysShow = () => {
    const press = pressed();
    if (asking === null || asking.account === null || press === null) return;
    const sheet = asking.veil.closest("dialog");
    show();
    void write(press, asking.account, sheet);
  };

  // A snackbar outside an open modal sheet is inert and hidden beneath it, so
  // the failure of a veil in a sheet is said inside that sheet, and moves to
  // the page once the sheet is closed. A LAYOUT effect: it listens within the
  // commit that draws the line, so no close can fall between the two, which a
  // passive effect, run in a later task, allows. A sheet closed while the write
  // was on its way has had its event already, so its state is read as well.
  const sheet = failed?.sheet ?? null;
  useLayoutEffect(() => {
    if (sheet === null) return;
    const leave = () => setLeft(sheet);
    sheet.addEventListener("close", leave);
    // Before paint, so the line is never drawn in the closed sheet.
    if (!sheet.open) leave();
    return () => sheet.removeEventListener("close", leave);
  }, [sheet]);

  const inSheet = sheet !== null && sheet !== left && sheet.isConnected ? sheet : null;
  const snackbar = (shown: boolean) => (
    <Snackbar
      errors
      tone="error"
      testId="veil-snackbar"
      node={{ path: "feed.snackbar" }}
      message={shown ? DIDNT_GO_THROUGH_ROW : null}
      action={
        failed === null
          ? undefined
          : {
              label: "Retry",
              onAction: () => void write(pressAs(store, guard, failed.account), failed.account, inSheet),
            }
      }
      onDismiss={() => setFailed(account, null)}
    />
  );

  return (
    <VeilGateContext.Provider value={ask}>
      {children}
      {open && <ShowSensitiveConfirm onCancel={cancel} onShow={show} onAlwaysShow={alwaysShow} />}
      {invited && <JoinPrompt open onClose={() => setJoining(false)} />}
      {snackbar(failed !== null && inSheet === null)}
      {inSheet !== null && createPortal(snackbar(true), inSheet)}
    </VeilGateContext.Provider>
  );
}
