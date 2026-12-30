"use client";

// DELETE ACCOUNT — the explain-and-request screen
// (design/designs/canonical/screens/DeleteAccount.jsx; DeleteAccount.md;
// copy-voice.md "Deleting the account"). The task-flow column: heading, the
// consequence, the one choice, one commitment, the thing to know last.
//
// THE BODY KEYS ON THE SERVER'S `deletionPath` (OS-15), never on
// `application.*`. BY_LINK draws the member's case — what goes and what stays
// as a pair, the content sweep as a CHECKBOX (nothing takes effect until the
// mailed link is opened, so it is a form control, not a switch), and
// `Send the confirmation link`, which says what the press does. IMMEDIATE draws
// the reader chip's applicant case — one sentence and `Delete my account`,
// which deletes at once and lands the reader signed out on the bare view.
// LOCKED has no request screen (the row says why), and a deletion already in
// its grace has its own page, so either one leaves for where it belongs.
//
// THE KEY STEP STANDS ABOVE THE COMMITMENT on both paths (DeleteAccount.md:51,
// :53): the shared step shows the key this browser holds, and the commitment
// acts as it reads whether or not the key was copied.
//
// NO TYPED CONFIRMATION, NO PASSWORD, NO ARE-YOU-SURE (DeleteAccount.md:13):
// the friction is the mailed link.
//
// AN ACT IS THE ACCOUNT'S THAT PRESSED IT (SignOutConfirm.md:41): it is sent as
// that account or not at all, its wait and its fault stand under it alone, and
// its answer moves the page only while it is the one signed in.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { deleteApplicantAccount, requestAccountDeletion } from "@/lib/api/deletion-api";
import { hasCode, type Outcome } from "@/lib/api/outcome";
import { fetchSettingsAccount } from "@/lib/api/settings-api";
import { DeletionCommit as Commit } from "@/lib/deletion/deletion-commit";
import { SWEEP_HINT, SWEEP_LABEL } from "@/lib/deletion/deletion-copy";
import { useAccountDeletion } from "@/lib/deletion/deletion-status";
import type { BackupManager } from "@/lib/identity/backup";
import { identityStore, type IdentityStore } from "@/lib/identity/store";
import { useActPress, useOwnFailure } from "@/lib/session/act-surface";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { failedCallLine } from "@/lib/ui/error-messages";
import { Checkbox } from "@/lib/ui2/checkbox";
import { KeyStep } from "@/lib/ui2/key-step";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";

import { NOT_A_RETRY_LIMIT_LINE, NOT_THROUGH, TaskPage } from "@/lib/ui2/task-page";

const NODE: DataNode = { path: "deleteAccount" };
const node = (tail: string) => part(NODE, tail);

const MEMBER_BODY =
  "This takes your name off CoGra. What you signed stays on the graph, because it is other people's record as much as yours — what goes is everything that says it was you.";
const APPLICANT_BODY = "Nothing has landed yet — deleting removes your application and your account right away.";

const LINK_NOTE =
  "Nothing is deleted until you open that link. After that it runs in seven days, and you can cancel from any device until it does.";
/** Only where the account has a recovery code (DeleteAccount.md:69, :71). */
const CODE_NOTE = "Your recovery code stops working once the account is gone.";

/** Where the mail screen lands, carrying the request's sweep choice for its Resend. */
export function mailRoute(includeContent: boolean): string {
  return `/settings/delete/mail?content=${includeContent ? "1" : "0"}`;
}

/**
 * The whole-act line a press that did not land says above its commit
 * (copy-voice *Faults by code*). A spent deletion mail rate limit is its own
 * drawn line, the commit staying and nothing mailed (DeleteAccount.md:25).
 */
function faultOf(outcome: Outcome<unknown>): string {
  // DeleteAccount.md:21-23, :37-39 — an INTERNAL on the errors array was answered.
  if (outcome.kind === "failed") return failedCallLine(outcome.cause);
  return hasCode(outcome, "RATE_LIMITED") ? NOT_A_RETRY_LIMIT_LINE : NOT_THROUGH;
}

/**
 * What the page says of the account beyond its path: whether this device drops
 * the account's things with it (the don't-remember switch), and whether a
 * recovery code exists. Each reads false until its answer is in, so neither
 * line is claimed before it is known, and an answer for one account is never
 * read under another.
 */
function useAccountFacts(store: IdentityStore): { forget: boolean; recoveryCode: boolean } {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const account = useActiveAccountId();
  const [forgetOf, setForgetOf] = useState<string | null>(null);
  const [codeOf, setCodeOf] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void store.isEphemeral().then(
      (on) => {
        if (live) setForgetOf(on ? account : null);
      },
      () => {},
    );
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (live && outcome.kind === "success") setCodeOf(outcome.value.keyBackupCreatedAt != null ? account : null);
    });
    return () => {
      live = false;
    };
  }, [store, client, guard, account]);
  return {
    forget: account !== null && forgetOf === account,
    recoveryCode: account !== null && codeOf === account,
  };
}

export function DeleteAccountView({
  store = identityStore,
  backup,
}: {
  /** Test injection, for the key step and the don't-remember switch. */
  store?: IdentityStore;
  backup?: BackupManager;
} = {}) {
  const client = useApolloClient();
  const pressed = useActPress();
  const router = useRouter();
  const status = useAccountDeletion();
  const refresh = status.refresh;
  const facts = useAccountFacts(store);

  const [sweep, setSweep] = useState(false);
  const [waiting, setWaiting] = useOwnFailure<true>();
  const [fault, setFault] = useOwnFailure<string>();
  const busy = waiting !== null;
  const slow = useSlowAnswer(busy);

  // The screen reads what stands now: the path can change under an open
  // settings tab (an approval funds the address; a link confirms elsewhere).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const path = status.standing?.path ?? null;
  const grace = status.standing?.deletion ?? null;

  useEffect(() => {
    if (grace !== null) router.replace("/settings/delete/pending");
    else if (path === "LOCKED") router.replace("/settings");
  }, [grace, path, router]);

  const onSend = async () => {
    if (busy) return;
    const press = pressed();
    if (press === null) return;
    setWaiting(press.by, true);
    setFault(press.by, null);
    const outcome = await press.run(() => requestAccountDeletion(client, sweep));
    setWaiting(press.by, null);
    if (outcome.kind === "success") {
      if (!press.mine()) return;
      // A request raced into a confirmed grace answers that deletion and
      // changes nothing; its page is the grace page.
      if (outcome.value !== null) {
        status.setDeletion(outcome.value);
        router.replace("/settings/delete/pending");
        return;
      }
      router.push(mailRoute(sweep));
      return;
    }
    // The choice stays as it was, and the commit is the retry (DeleteAccount.md:21).
    setFault(press.by, faultOf(outcome));
    if (outcome.kind === "refused" && press.mine()) void refresh();
  };

  const onDelete = async () => {
    if (busy) return;
    const press = pressed();
    if (press === null) return;
    setWaiting(press.by, true);
    setFault(press.by, null);
    const outcome = await press.run(() => deleteApplicantAccount(client));
    setWaiting(press.by, null);
    if (outcome.kind === "success") {
      // The account this was pressed and sent as, not the one signed in by now.
      status.leaveDeleted(press.by);
      return;
    }
    setFault(press.by, faultOf(outcome));
    if (outcome.kind === "refused" && press.mine()) void refresh();
  };

  return (
    <TaskPage
      node={NODE}
      backHref="/settings"
      backLabel="Back to settings"
      title="Delete account"
      lead={path === "BY_LINK" ? MEMBER_BODY : path === "IMMEDIATE" ? APPLICANT_BODY : undefined}
    >
      {path === "BY_LINK" && (
        <>
          <Inset label="What goes" node={node("goes")}>
            <Line>Your profile — display name, bio and picture.</Line>
            <Line>The link between you and this account. Nothing left here points back to you.</Line>
            <Line>
              Your sessions, and what this account kept for you alone: saved items, hidden accounts, what you have
              read, your notifications.
            </Line>
          </Inset>
          <Inset label="What stays" node={node("stays")}>
            <Line>
              Everything you signed, and everything others signed about you. Your posts still route and still credit
              their author; what is removed leaves a mark saying so.
            </Line>
          </Inset>

          <div className="mt-6">
            <Checkbox label={SWEEP_LABEL} checked={sweep} onChange={setSweep} node={node("sweep")} />
            <p
              className="m-0 mt-1 pl-[30px] text-body-small text-on-surface-variant"
              {...testAttributes(node("sweepHint"))}
            >
              {SWEEP_HINT}
            </p>
          </div>
        </>
      )}

      {(path === "BY_LINK" || path === "IMMEDIATE") && (
        <KeyStep
          node={node("export")}
          className="mt-6"
          unkept={path === "IMMEDIATE" && facts.forget}
          store={store}
          backup={backup}
        />
      )}

      {path === "BY_LINK" && (
        <>
          <Commit
            label="Send the confirmation link"
            busyLabel={slow ? "Sending the confirmation link…" : undefined}
            busy={busy}
            fault={fault}
            onCommit={() => void onSend()}
            node={instance(NODE, "commit", "member")}
          />

          <div className="mt-6">
            <QuietNote node={node("note")}>
              {facts.recoveryCode ? `${LINK_NOTE} ${CODE_NOTE}` : LINK_NOTE}
            </QuietNote>
          </div>
        </>
      )}

      {path === "IMMEDIATE" && (
        <Commit
          label="Delete my account"
          busyLabel={slow ? "Deleting my account…" : undefined}
          busy={busy}
          fault={fault}
          onCommit={() => void onDelete()}
          node={instance(NODE, "commit", "applicant")}
        />
      )}
    </TaskPage>
  );
}

function Inset({ label, node, children }: { label: string; node: DataNode; children: React.ReactNode }) {
  return (
    <div className="mt-6 flex flex-col gap-2 rounded-medium border border-outline-variant p-3" {...testAttributes(node)}>
      <span className="text-label-small text-on-surface-variant" {...testAttributes(part(node, "label"))}>
        {label}
      </span>
      {children}
    </div>
  );
}

function Line({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-body-small">{children}</p>;
}
