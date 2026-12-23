"use client";

// The guest prompt behind an account-needing slot (design.md §6):
// ask, never bounce — the reader picks the auth flow or stays put.
// A native <dialog>, so focus trapping, Esc, and the backdrop come
// from the platform. Joining is the one committing answer, so it wears the
// filled button and stands second (GuestGate.md:15); the three doors to the
// legal pages are the last line, under the answers (:33).

import Link from "next/link";
import { useEffect, useRef } from "react";

import { leaveByAsk } from "@/lib/legal/left-screen";
import { buttonClassName } from "@/lib/ui/button";
import { useCoversSurface } from "@/lib/ui2/covering-layer";
import { DIALOG_SURFACE_ACTIONS, DIALOG_SURFACE_BODY, DIALOG_SURFACE_BOX } from "@/lib/ui2/dialog-surface";
import { LegalDoors } from "@/lib/ui2/legal-doors";
import { useScrimPress } from "@/lib/ui2/sheet-drag";

export function JoinPrompt({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // A dialog over a surface suspends its stage (Feed.md:31, `covering-layer.tsx`).
  useCoversSurface(open, "suspend");
  const scrim = useScrimPress(ref, () => ref.current?.close());
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      data-testid="join-prompt"
      onClose={onClose}
      // A TAP ON THE SCRIM CLOSES THE ASK (GuestGate.md:21) and the read stands
      // where it was. The backdrop belongs to the dialog, so the whole tap is
      // the dialog's: nothing beneath hears it. A press on the surface's own
      // padding targets the dialog too, and is not one.
      {...scrim}
      className={DIALOG_SURFACE_BOX}
    >
      <h2 className="m-0 text-headline-small">Join the conversation</h2>
      <p className={DIALOG_SURFACE_BODY}>Posting and profiles need an account.</p>
      <div className={DIALOG_SURFACE_ACTIONS}>
        <button
          type="button"
          data-testid="join-prompt-dismiss"
          onClick={onClose}
          className={buttonClassName({ variant: "text" })}
        >
          Keep browsing
        </button>
        <Link
          href="/login"
          data-testid="join-prompt-signin"
          onClick={onClose}
          className={buttonClassName({})}
        >
          Sign in or join
        </Link>
      </div>
      {/* A host may keep its ask mounted while it is down, and another raise its
          own, so only the one that is up wears the registered names. */}
      {open && (
        <LegalDoors
          node={{ path: "guestGate.legal" }}
          place="ask"
          onLeave={() => {
            leaveByAsk();
            onClose();
          }}
        />
      )}
    </dialog>
  );
}
