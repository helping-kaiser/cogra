"use client";

// THE APPLICANT'S CARDS IN THE MEMBER SHELL (design/designs/canonical/screens/
// ApplicantFeed.jsx, ApplicantLanding.jsx; their behavior sidecars; auth.md
// "The applicant experience"; Android's ApplicantStatus): per progress state,
// the one thing that moves the application forward, riding the feed as task
// cards above the posts.
//
// - `feed.verifyCard` while the email is not verified: it PRINTS THE ADDRESS
//   the link went to, beside `Wrong address?` (the applicant's own address
//   change), says the seven-day consequence once, and resends to that
//   address with the sent-shape snackbar naming it.
// - `feed.keyCard` while no key is attached: `Create my key` in `inverse` on
//   the account-notice olive, its body naming the approver; once the key is
//   on this browser and its attach did not go through, `Attach your key`
//   with the fault line and `Retry` in that place.
// - `feed.application` once approved and landing — the landing card, no
//   control while the key is here.
// - the waiting and closed cards are `ApplicationCard`'s.
//
// The approver's handle and the account's address come from the two reads
// the cards already share (`MyApplication`, `SettingsAccount`); a card whose
// words need one waits for it rather than printing a placeholder.

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useApolloClient } from "@apollo/client/react";

import { fetchMyApplication } from "@/lib/api/invites-api";
import { resendVerificationEmail } from "@/lib/api/onboarding-api";
import { fetchSettingsAccount } from "@/lib/api/settings-api";
import { useAuthGuard } from "@/lib/session/runtime";
import { ApplicationCard, type ApplicationSurface } from "./application-card";
import { useAttachActorKey, useRegistrationFlow } from "@/lib/signing/provider";
import { attachFaultOf, type AttachFault, type RegistrationProgress } from "@/lib/signing/registration-signer";
import { DIDNT_GO_THROUGH_ROW, RowLine } from "@/lib/ui/row-line";
import { buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { TransportError } from "@/lib/ui/transport-error";
import { NO_BACKUP_LINE } from "@/lib/ui/key-absent-notice";
import { Icon } from "@/lib/ui/icons";
import { Snackbar } from "@/lib/ui/snackbar";
import { pillClassName } from "@/lib/ui2/pill-button";
import { TaskCard } from "@/lib/ui2/task-card";
import { InlineAction } from "@/lib/ui2/inline-action";
import { useSlowAnswer } from "@/lib/ui2/waiting-commit";
import { RESTORE_ROUTE } from "@/lib/identity/key-custody-routes";
import { restoreQuery } from "@/lib/ui/restore-origin";
import { useOptionalStanceData } from "@/lib/stance/provider";

const VERIFY: DataNode = { path: "feed.verifyCard" };
/** The resend's line, keyed by the board's `verify` chip (nodes.json ApplicantFeed). */
const RESEND_FAILED: DataNode = { path: "feed.verifyCard.resendLine", key: "failed" };
const RESEND_RETRYING: DataNode = { path: "feed.verifyCard.resendLine", key: "retrying" };
/** The resend's wait while its Retry runs (ApplicantFeed.md:89). */
export const RESENDING_THE_LINK = "Resending the link…";
const KEY: DataNode = { path: "feed.keyCard" };
/** The fault line of the key that did not attach, drawn only at the chip's `attach`. */
const ATTACH_FAULT: DataNode = { path: "feed.keyCard.attachFault", key: "attach" };
const LANDING: DataNode = { path: "feed.application" };

/**
 * WHERE THE CARDS STAND (ApplicantFeed.jsx and its sibling boards: the task
 * cards are `FeedList`'s first children, full width, 8px under the band, 8px
 * apart and 8px above the first post). A list that heads with them provides
 * its head element here and the cards render into it; the stack's status
 * lines keep the banners' gutter. Without a head (the profile, or the head not
 * mounted yet) the cards stand where the stack is rendered.
 */
export const ApplicantCardsHead = createContext<HTMLElement | null>(null);

function Cards({ children }: { children: ReactNode }) {
  const head = useContext(ApplicantCardsHead);
  return head === null ? <div className="flex flex-col gap-2">{children}</div> : createPortal(children, head);
}

/** The approver's `@handle`, read once from the application the cards share. */
function useApprover(refreshKey: unknown): string | null {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const [approver, setApprover] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void guard.run(() => fetchMyApplication(client)).then((outcome) => {
      const handle = outcome.kind === "success" ? outcome.value.application?.approver?.handle : undefined;
      if (live && handle !== undefined) setApprover(`@${handle}`);
    });
    return () => {
      live = false;
    };
  }, [client, guard, refreshKey]);
  return approver;
}

export function ApplicantStatus({
  progress,
  surface = "feed",
}: {
  progress: RegistrationProgress | null;
  /** Which screen the stack rides: the feed, or the reader's own profile. */
  surface?: ApplicationSurface;
}) {
  const approver = useApprover(progress?.kind);

  if (progress === null) {
    return (
      <p role="status" data-testid="home_status_loading" className="text-body-medium text-on-surface-variant">
        Checking your application…
      </p>
    );
  }

  switch (progress.kind) {
    case "member":
      return null;
    case "awaitingLanding":
      return approver === null ? null : (
        <Cards>
          <TaskCard
            title="Approved — your registration is landing"
            node={LANDING}
            testId="home_landing"
          />
        </Cards>
      );
    case "awaitingSigningKey":
      // The restore card rides the screen's collapsing top (the
      // keyless read from the identity store covers this state).
      return null;
    case "rejectedByDevice":
      return (
        <p role="alert" data-testid="home_application_rejected" className="text-body-medium text-error">
          This device refused to sign your registration — the server returned something it never
          agreed to. Sign out and back in to retry once the application re-stages.
        </p>
      );
    case "refused":
      return (
        <p role="alert" data-testid="home_application_refused" className="text-body-medium text-error">
          Something went wrong with your application. Try again later.
        </p>
      );
    case "failed":
      return (
        <TransportError
          testId="home_application_offline"
          message="Can't reach the server. Your application resumes when the connection is back."
        />
      );
    case "awaitingApproval": {
      const { emailVerified, keyAttached, keyOnDevice } = progress;
      return (
        <Cards>
          {!emailVerified && <VerifyCard />}
          {!keyAttached && !keyOnDevice && approver !== null && <CeremonyCard approver={approver} />}
          {!keyAttached && keyOnDevice && <UnattachedKeyCard fault={progress.attachFault} />}
          {/* keyAttached && !keyOnDevice: the restore ask rides the
              screen's collapsing top, not this stack. */}
          {/* THE APPLICATION CARD (ApplicantWaiting, ApplicantRejected): waiting
              once every owed step is done, closed whatever they are. */}
          <ApplicationCard
            surface={surface}
            stepsDone={keyAttached && keyOnDevice && emailVerified}
            refreshKey={progress}
          />
        </Cards>
      );
    }
  }
}

function VerifyCard() {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const [address, setAddress] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendFailed, setResendFailed] = useState(false);
  const [snack, setSnack] = useState<{ message: string; token: number } | null>(null);
  // A Retry still out past 200ms reads its wait (ApplicantFeed.md:89).
  const retrying = useSlowAnswer(resending && resendFailed);

  useEffect(() => {
    let live = true;
    void guard.run(() => fetchSettingsAccount(client)).then((outcome) => {
      if (live && outcome.kind === "success") setAddress(outcome.value.email ?? null);
    });
    return () => {
      live = false;
    };
  }, [client, guard]);

  const say = (message: string) => setSnack((current) => ({ message, token: (current?.token ?? 0) + 1 }));

  const onResend = async () => {
    if (address === null || resending) return;
    setResending(true);
    const outcome = await resendVerificationEmail(client, address);
    setResending(false);
    // Offline, the card keeps the line `That didn't go through.` last, with
    // Retry at its end in the place of Resend the link, in its own ink, never
    // the snackbar (ApplicantFeed.md:63; jakob 2026-12-11, 2026-12-15).
    if (outcome.kind === "failed") {
      setResendFailed(true);
      return;
    }
    setResendFailed(false);
    say(`Sent — the link is on its way to ${address}.`);
  };

  return (
    <TaskCard
      tone="notice"
      title="Verify your email"
      node={VERIFY}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-body-medium [overflow-wrap:anywhere]" {...testAttributes(part(VERIFY, "address"))}>
          {address === null ? "" : `Sent to ${address}`}
        </span>
        <Link
          href="/settings/email/applicant"
          className="cg-state cg-focus cg-hit flex-none self-start font-sans text-label-small text-primary"
          {...testAttributes(part(VERIFY, "wrongAddress"))}
        >
          Wrong address?
        </Link>
      </div>
      <p className="m-0 text-body-small text-on-surface-variant" {...testAttributes(part(VERIFY, "note"))}>
        An account left unverified for seven days is removed — joining again then starts over.
      </p>
      {resendFailed && retrying ? (
        // WHILE RETRY RUNS, past 200ms (ApplicantFeed.md:89; jakob 2026-12-16,
        // point 18): `Resending the link…` in the quiet voice, as a Didn't
        // sign row's Retry waits, and Retry gone until it answers; no spinner.
        <p
          role="status"
          className="m-0 text-label-small text-on-surface-variant"
          {...testAttributes(RESEND_RETRYING, "verify_resend_retrying")}
        >
          {RESENDING_THE_LINK}
        </p>
      ) : resendFailed ? (
        // FAILED (ApplicantFeed.md:63): `That didn't go through.` last on the
        // card in its own ink, Retry at its end in Resend the link's place;
        // Retry asks again and answers as Resend the link does (:91).
        <p role="alert" className="m-0 text-label-small" {...testAttributes(RESEND_FAILED, "verify_resend_failed")}>
          {DIDNT_GO_THROUGH_ROW}{" "}
          <InlineAction size="sm" onClick={() => void onResend()} node={part(RESEND_FAILED, "retry")} testId="verify_resend_retry">
            Retry
          </InlineAction>
        </p>
      ) : (
        <button
          type="button"
          onClick={() => void onResend()}
          aria-busy={resending || undefined}
          aria-disabled={resending || undefined}
          className={buttonClassName({ variant: "outline", selfStart: true })}
          {...testAttributes(part(VERIFY, "resend"), "verify_resend")}
        >
          Resend the link
        </button>
      )}
      <Snackbar
        testId="verify-card-snackbar"
        message={snack?.message ?? null}
        token={snack?.token}
        onDismiss={() => setSnack(null)}
      />
    </TaskCard>
  );
}

function CeremonyCard({ approver }: { approver: string }) {
  return (
    <TaskCard
      tone="notice"
      title="Create your key"
      body={`Your application needs a key on this browser before ${approver} can approve it.`}
      node={KEY}
    >
      <Link
        href="/key"
        className={`${pillClassName({ variant: "inverse" })} self-start`}
        {...testAttributes(part(KEY, "create"), "home_create_key")}
      >
        Create my key
      </Link>
    </TaskCard>
  );
}

/**
 * THE KEY ON THIS BROWSER THAT DID NOT ATTACH (ApplicantFeed.jsx `keyCard` =
 * `attach`, round 66; ApplicantFeed.md:19-21, 37-39). The poll's repair
 * attach says why (`attachFault`): the applicant's own key that did not reach
 * the application reads `Attach your key`, and `That didn't go through.` with
 * `Retry` (`SigningPending row`, the web's `RowLine`) stands in `Create my
 * key`'s place — never a fresh key, never "another account". Retry attaches
 * the SAME key again, as the ceremony does (`/key`), then polls at once
 * (`ensureAdvancing`), and the card leaves with the pass that reads the key
 * attached. A key the server refuses as another account's (`keyInUse`, now or
 * at a Retry) keeps today's card, which no board draws.
 */
function UnattachedKeyCard({ fault }: { fault: AttachFault | undefined }) {
  const attachActorKey = useAttachActorKey();
  const flow = useRegistrationFlow();
  // A Retry's answer is fresher than the pass that drew the card.
  const [retried, setRetried] = useState<AttachFault | "attached" | null>(null);
  const [retrying, setRetrying] = useState(false);
  const shown = retried ?? fault;

  if (shown !== "failed" && shown !== "attached") return <KeyElsewhereCard />;

  const onRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    const answer = attachFaultOf(await attachActorKey());
    setRetrying(false);
    setRetried(answer ?? "attached");
    if (answer === null) flow.ensureAdvancing();
  };

  return (
    <TaskCard
      tone="notice"
      title="Attach your key"
      body="Your key is on this browser. It hasn't reached your application yet."
      node={KEY}
    >
      {shown === "failed" && (
        <RowLine
          state={{ kind: "didntGoThrough", onRetry: () => void onRetry() }}
          node={ATTACH_FAULT}
          testId="home_attach_fault"
        />
      )}
    </TaskCard>
  );
}

/**
 * A key on this browser that belongs to another account — no board draws it.
 * The olive task card, in the words it has always had.
 */
function KeyElsewhereCard() {
  return (
    <TaskCard
      tone="notice"
      title="This browser's key belongs to another account"
      body="A signing key can only ever back one account, so this account needs its own. Creating a fresh key replaces the stored one — the other account's key stays restorable with its recovery code."
      testId="home_key_elsewhere"
    >
      <Link
        href="/key"
        data-testid="home_fresh_key"
        className={`${pillClassName({ variant: "inverse" })} self-start`}
      >
        Create a fresh key
      </Link>
    </TaskCard>
  );
}

/**
 * THE KEY CARD (KeyElsewhere.md, KeyElsewhereNoBackup.md; `TaskCard`'s
 * `tone="notice"`): the account-notice register — the olive ground under the
 * task ring, the mark in the corner, and `Restore the key` filled in inverse.
 * It stands at the head of the feed until the key is restored here.
 *
 * WITH NO BACKUP there is nothing to restore from: the body says so and the
 * card carries no control. Which one stands is read once, as the card mounts
 * (the card never changes while the feed stands loaded); an unread answer
 * keeps the restore on offer.
 */
export function RestoreCard({
  node,
  from = "/feed",
  onRestore,
}: {
  node?: DataNode;
  /**
   * Where the restore returns (Restore.md:39): the feed by default; the post
   * edit's key-absent seal passes its own address, so the restore comes back
   * to that seal with the edit intact (jakob 2026-12-16, point e).
   */
  from?: string;
  /** Runs as the door is taken, before the page leaves: the edit holds its state. */
  onRestore?: () => void;
} = {}) {
  const data = useOptionalStanceData();
  const [backedUp, setBackedUp] = useState<boolean | null>(null);
  useEffect(() => {
    if (data === null) return undefined;
    let live = true;
    void data.keyBackedUp().then((backed) => {
      if (live) setBackedUp(backed);
    });
    return () => {
      live = false;
    };
  }, [data]);
  const noBackup = backedUp === false;
  return (
    <section
      // The registered card on the feed (`feed.keyCard`, KeyElsewhere and
      // KeyElsewhereNoBackup): one node in both readings, its `restore` only
      // where there is a backup to restore from.
      {...testAttributes(node, noBackup ? "home_key_no_backup" : "home_key_elsewhere_card")}
      className="cg-task-ring-notice flex flex-none flex-col gap-3 rounded-medium p-4 text-on-tertiary-container"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="m-0 text-title-medium" {...testAttributes(part(node, "title"))}>
          Your key isn&apos;t on this browser
        </h2>
        <span className="flex-none text-on-tertiary-container">
          <Icon name="mark" size={20} pickColor="var(--primary-container)" />
        </span>
      </div>
      <p className="m-0 text-body-medium" {...testAttributes(part(node, "body"))}>
        {noBackup
          ? NO_BACKUP_LINE
          : "Restore it with your recovery code to post, vouch, and act. Until then, anything you sign waits as pending."}
      </p>
      {!noBackup && (
        <div className="flex">
          <Link
            // The applicant's feed stands again once the key is here
            // (ApplicantKeyElsewhere.md:21; jakob 2026-12-16, point 9).
            href={`${RESTORE_ROUTE}${restoreQuery(from)}`}
            onClick={onRestore}
            {...testAttributes(part(node, "restore"), "home_restore")}
            className={pillClassName({ variant: "inverse", size: "sm" })}
          >
            Restore the key
          </Link>
        </div>
      )}
    </section>
  );
}
