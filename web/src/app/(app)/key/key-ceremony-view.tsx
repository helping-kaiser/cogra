"use client";

// The key ceremony (auth.md "Application" step 3; Android's
// KeyCeremonyScreen), drawn by design/designs/canonical/screens/KeyCeremony.jsx
// (registered `keyCeremony`) with its two dialogs: KeyConfirm over `Create my
// recovery code`, KeyDecline over `Not now`. Neither dialog is registered in
// nodes.json, so they keep their own test ids.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { DeclineAnswer, DeclinedKey, PreparedKey } from "@/lib/identity/key-ceremony";
import { ceremonyBackHref } from "@/lib/identity/key-custody-routes";
import { type ActPress, useActSurface } from "@/lib/session/act-surface";
import { useActiveAccountId } from "@/lib/session/provider";
import { useRegistrationFlow, useRegistrationProgress } from "@/lib/signing/provider";
import { useStanceData } from "@/lib/stance/provider";
import { carrySnackbar } from "@/lib/ui/carried-snackbar";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { PageHeader } from "@/lib/ui/page-header";
import { pressFaultLine } from "@/lib/ui/recovery-code";
import { DialogSurface } from "@/lib/ui2/dialog-surface";
import { PillButton } from "@/lib/ui2/pill-button";
import { RecoveryCodeScreen } from "@/lib/ui2/recovery-code-screen";
import { type HeldCeremony, useHeldCeremony } from "./held-ceremony";

const SCREEN: DataNode = { path: "keyCeremony" };

/** The ceremony's ending (RecoveryCode.md:33). */
export const KEY_MADE_AND_BACKED_UP = "Key made and backed up.";

/** The code road's ending over a key the account already runs on (RecoveryCode.md, jakob 2026-12-04, question 34). */
export const VOID_RECOVERY_CODE = "That code doesn't work for this account. You can make a new one in settings.";

/** The declined offer's ending (KeyDecline.md:15). */
export const KEY_MADE_NO_BACKUP = "Key made — no backup yet. You can make a code in settings.";

/** The pledge, the web's `wording` (KeyCeremony.md:37, `KEY_PLEDGE_VALS`). */
export const KEY_PLEDGE =
  "Everything you publish is signed with a key that is created on this browser and stays in your hands — CoGra never holds it and can never reissue it.";

const KEY_NOTE =
  "A recovery code is the one way to bring your key to another device, or back after a loss. It is shown once; you keep it somewhere safe.";

const DECLINE_BODY =
  "Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one — including CoGra — can bring the key back. You can still create a code later, from settings, while the key exists.";

// No board draws ACTOR_KEY_IN_USE; the explanation the screen gave before
// KeyDecline was built stands in the dialog's fault slot (a design-backlog ask).
const KEY_IN_USE_LINE =
  "This device's signing key already belongs to another account. Sign in to that account to use it — a key can only ever back one account.";

/** The dialog's fault line for an attach that did not go through (KeyDecline.md:17-19). */
function declineFaultLine(answer: Exclude<DeclineAnswer, { kind: "attached" | "approvedMeanwhile" }>): string {
  if (answer.kind === "refused" && answer.errors.some((e) => e.code === "ACTOR_KEY_IN_USE")) return KEY_IN_USE_LINE;
  return pressFaultLine(answer);
}

/**
 * `from` is the door the ceremony was opened by (`?from=settings` from a key
 * row in settings, else the applicant's feed): where its back arrow and its
 * end return (KeyCeremony.md:27-31, RecoveryCode.md:33, KeyDecline.md:15).
 */
export function KeyCeremonyView({ from = null }: { from?: string | null }) {
  const ceremonyOf = useHeldCeremony();
  const flow = useRegistrationFlow();
  const progress = useRegistrationProgress();
  const router = useRouter();
  const home = ceremonyBackHref(from);

  const [inProgress, setInProgress] = useState(false);
  const [prepared, setPrepared] = useState<{
    readonly key: PreparedKey;
    readonly press: ActPress;
    readonly held: HeldCeremony;
  } | null>(null);
  const recoveryCode = prepared?.key.code ?? null;
  const [confirmingDecline, setConfirmingDecline] = useState(false);
  const [askingReady, setAskingReady] = useState(false);
  const [declineLine, setDeclineLine] = useState<string | null>(null);
  // A press in flight, read synchronously: `I accept the risk` refuses a
  // second press until the attach answers, and never dims (KeyDecline.md:13).
  const pressing = useRef<ActPress | null>(null);
  // Both questions are their opener's (SignOutConfirm.md:39): another account
  // finds them closed. The code screen stays, its press held to the account
  // that was shown the code. Every step of a press asks again who is signed in
  // (`held-ceremony.ts`).
  const account = useActiveAccountId();
  const pressedReady = useActSurface(askingReady, { close: () => setAskingReady(false) });
  const pressedDecline = useActSurface(confirmingDecline, {
    close: () => {
      pressing.current = null;
      setInProgress(false);
      setConfirmingDecline(false);
      setDeclineLine(null);
    },
  });

  // Whether the account already has a recovery backup, asked as the ceremony
  // opens: what a decline that kept no key falls back on where neither the slot
  // nor its own read answers. No attach removes a backup, so a yes stays true,
  // for the account it was asked under.
  const stanceData = useStanceData();
  // A read that throws did not answer either, and must not leave a press
  // unanswered.
  const askBackedUp = useCallback(
    (): Promise<boolean | null> => stanceData.keyBackedUp().catch(() => null),
    [stanceData],
  );
  const backedUp = useRef<{ by: string | null; answer: Promise<boolean | null> } | null>(null);
  const backedUpRead = useCallback(
    (by: string | null) => {
      const kept = backedUp.current;
      if (kept !== null && (kept.by === null || kept.by === by)) return kept.answer;
      const answer = askBackedUp();
      backedUp.current = { by, answer };
      return answer;
    },
    [askBackedUp],
  );
  useEffect(() => {
    void backedUpRead(account);
  }, [backedUpRead, account]);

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

  // Approved meanwhile: the ceremony ends into the feed, whose head is the
  // member's key-elsewhere card — no line, no Retry, no snackbar
  // (KeyCeremony.md:33, RecoveryCode.md:37, KeyDecline.md:21).
  const endIntoFeed = () => {
    flow.ensureAdvancing();
    router.replace("/");
  };

  // The declined offer's key, minted at its first press and held for every
  // retry: an attach whose answer was lost may have landed, and a fresh mint
  // would replace what may already be the account's only bound key. Held per
  // account: no other one's press ever attaches it.
  const declined = useRef(new Map<string | null, { readonly key: DeclinedKey; readonly held: HeldCeremony }>());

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
    const press = pressedReady();
    if (press === null) return;
    setAskingReady(false);
    setInProgress(true);
    const held = ceremonyOf(press);
    const key = await held.ceremony.prepareBackedKey();
    setInProgress(false);
    if (press.mine()) setPrepared({ key, press, held });
  };

  // `I accept the risk` (KeyDecline.md:13-21): the dialog stays up until the
  // attach answers; a fault keeps it up with its line and `Retry`.
  const onAcceptRisk = async () => {
    if (pressing.current !== null) return;
    const press = pressedDecline();
    if (press === null) return;
    pressing.current = press;
    setInProgress(true);
    let answer: DeclineAnswer;
    try {
      let own = declined.current.get(press.by);
      if (own === undefined) {
        const held = ceremonyOf(press);
        own = { key: await held.ceremony.createActorKey(), held };
        declined.current.set(press.by, own);
      }
      answer = press.still()
        ? await own.key.attach()
        : { kind: "failed", cause: new Error("the account changed before the act was sent") };
    } catch (cause) {
      answer = { kind: "failed", cause };
    }
    const held = declined.current.get(press.by)?.held;
    // The slot's own key says whether it has a backup (KeyDecline.md:15, :17):
    // the account's may be of an earlier key. A yes stands unless the account,
    // asked now, has no backup at all, for then this key has none either; an
    // opening read that said so may be older than the backup. Where the slot
    // does not say, a key this ceremony kept has none, and for any other the
    // account's answers.
    let backed: boolean | null = false;
    if (answer.kind === "attached") {
      backed = (await held?.backedUp()) ?? null;
      if (press.mine()) {
        if (backed === true) {
          backed = (await askBackedUp()) !== false;
        } else if (backed === null && held?.kept() !== true) {
          backed = (await askBackedUp()) ?? (press.mine() && (await backedUpRead(press.by)));
        }
      }
    }
    // Another tab's key stands in this one's place, whether the account has it
    // attached yet or not (KeyDecline.md:25). Approved meanwhile ends in the
    // feed, whatever key stands there.
    const replaced = answer.kind !== "approvedMeanwhile" && (await held?.displaced()) === true;
    const ended = replaced || answer.kind === "attached" || answer.kind === "approvedMeanwhile";
    // The account can have gone and come back while this press was out, its
    // dialog closed and another press begun over the same key. That one then
    // gives the ending, once. With none begun an ending is still said, "there
    // again when it returns" (SignOutConfirm.md:41), while a fault's line and
    // Retry went with the dialog they stand in.
    const current = pressing.current === press;
    const another = pressing.current !== null && !current;
    if (another || (ended ? !press.mine() : !current || !press.still())) {
      // Nothing is said here: another press has the ending, the fault's dialog
      // is gone, or the reader is a guest or another account by now.
      if (current) {
        pressing.current = null;
        setInProgress(false);
      }
      return;
    }
    if (replaced) {
      router.replace(home);
      return;
    }
    switch (answer.kind) {
      case "attached":
        // A decline over a key that already has a backup never says "no
        // backup" (KeyDecline.md:17).
        carrySnackbar(backed === true ? KEY_MADE_AND_BACKED_UP : KEY_MADE_NO_BACKUP);
        flow.ensureAdvancing();
        router.replace(home);
        return;
      case "approvedMeanwhile":
        endIntoFeed();
        return;
      default:
        setDeclineLine(declineFaultLine(answer));
        setInProgress(false);
        pressing.current = null;
    }
  };

  // Go back, the scrim, system Back and Escape: closed onto the ceremony with
  // nothing made — refused while the attach is out (KeyDecline.md:3-11).
  const closeDecline = () => {
    if (pressing.current !== null) return;
    setConfirmingDecline(false);
    setDeclineLine(null);
  };

  if (prepared !== null) {
    const { key, press, held } = prepared;
    const endVoid = () => {
      carrySnackbar(VOID_RECOVERY_CODE);
      router.replace(home);
    };
    return (
      <RecoveryCodeScreen
        testId="backup_code"
        code={key.code}
        onConfirmed={async () => {
          // Another account's press takes no step, and an answer that comes
          // once another account is in is not said to it.
          if (!press.mine()) return null;
          const answer = await key.confirm();
          // Another tab's key stands in this one's place: the void ending
          // whatever the upload answered, never a line, a Retry or `Key made
          // and backed up.` (RecoveryCode.md:37). Approved meanwhile
          // ends in the feed, whatever key stands there.
          const replaced = answer.kind !== "approvedMeanwhile" && (await held.replaced());
          if (!press.mine()) return null;
          if (replaced) {
            endVoid();
            return null;
          }
          switch (answer.kind) {
            case "backedUp":
              // RecoveryCode.md:33: back where the ceremony began, and the
              // snackbar says so there — carried, since this screen is gone
              // by the time it shows.
              carrySnackbar(KEY_MADE_AND_BACKED_UP);
              flow.ensureAdvancing();
              router.replace(home);
              return null;
            case "approvedMeanwhile":
              endIntoFeed();
              return null;
            case "alreadyAttached":
              // The slot already held the key the account runs on, so nothing
              // was kept and nothing uploaded: the code just noted backs
              // nothing. The ceremony ends as for an account whose key is
              // attached, back where it began, and the snackbar there says
              // the code is void (RecoveryCode.md; ApplicantWaiting's
              // `ending` = `void-code`) — never `Key made and backed up.`.
              endVoid();
              return null;
            default:
              return pressFaultLine(answer);
          }
        }}
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      {/* The arrow is a link to where the ceremony was opened from, and
          nothing is made by it (KeyCeremony.md:25-31). */}
      <PageHeader backHref={home} backLabel="Back" node={part(SCREEN, "header")} />
      <div className="flex flex-1 flex-col px-6 pb-8 pt-2">
        <h1 className="m-0 text-headline-small" {...testAttributes(part(SCREEN, "title"))}>
          Your key
        </h1>
        <p className="m-0 mt-2 text-body-large" {...testAttributes(part(SCREEN, "body"))}>
          {KEY_PLEDGE}
        </p>
        <p className="m-0 mt-4 text-body-medium text-on-surface-variant" {...testAttributes(part(SCREEN, "note"))}>
          {KEY_NOTE}
        </p>
        {/* Filled create, outlined later (KeyCeremony.md:23). */}
        <div className="mt-6 flex flex-col gap-2">
          <PillButton testId="backup_accept" node={part(SCREEN, "create")} full onClick={onAccept}>
            Create my recovery code
          </PillButton>
          <PillButton
            testId="backup_decline"
            node={part(SCREEN, "later")}
            variant="outlined"
            full
            onClick={() => {
              if (!inProgress) setConfirmingDecline(true);
            }}
          >
            Not now
          </PillButton>
        </div>
      </div>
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
      {confirmingDecline && (
        // KeyDecline: THE SAFE ANSWER IS THE FILLED ONE — Go back; accepting
        // the risk stays the quiet text button the reader has to mean.
        <DialogSurface
          title="Continue without a backup?"
          body={[DECLINE_BODY]}
          onDismiss={closeDecline}
          locked={inProgress}
          testId="key_decline"
          line={declineLine ?? undefined}
          lineTestId="key_decline_line"
          actions={
            <>
              <PillButton testId="backup_decline_confirm" variant="text" onClick={() => void onAcceptRisk()}>
                {declineLine === null ? "I accept the risk" : "Retry"}
              </PillButton>
              <PillButton testId="backup_decline_cancel" onClick={closeDecline}>
                Go back
              </PillButton>
            </>
          }
        />
      )}
    </main>
  );
}
