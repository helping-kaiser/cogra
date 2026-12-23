"use client";

// The account-status banners (Android's twin, design.md §6): the
// security notice, the application cards, and the member status —
// shell-scoped, riding above whichever tab is active until resolved
// (auth.md "The applicant experience": applicant vs member is cards,
// never navigation). The guarded Me read exercises refresh-and-replay;
// a refused read is a dead session — the phase flip handles it, the
// banners just stop loading.

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useApolloClient } from "@apollo/client/react";

import { fetchMe, type MeUser } from "@/lib/api/auth-api";
import { useAuthGuard } from "@/lib/session/runtime";
import { securityNotices, type SecurityNotices } from "@/lib/session/security-notices";
import { useRegistrationFlow, useRegistrationProgress } from "@/lib/signing/provider";
import { part, testAttributes } from "@/lib/ui/data-node";
import { useBackedUp } from "@/lib/ui/key-gone";
import { TransportError } from "@/lib/ui/transport-error";
import { pillClassName } from "@/lib/ui2/pill-button";
import { TaskCard } from "@/lib/ui2/task-card";
import type { ApplicationSurface } from "./application-card";
import { ApplicantStatus } from "./applicant-status";
import { MemberStatus } from "./member-status";

/**
 * THE DEAD LOCK'S NOTICE (FeedLockLost.md; `FeedLockLost`, `wording` =
 * `browser`): the sign-in found this account's set locked on this browser, the
 * lock could no longer open it, and what it held was deleted. The sign-in posts
 * it when no key is left here, for an account with a recovery code too, so its
 * words go by the server's word on the backup (the board's `code`).
 */
const LOCK_LOST_TITLE = "Your key is gone for good";
const LOCK_LOST_NOTICE =
  "This browser held the only copy of your key, and it has no recovery code. Its lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone — no one, including CoGra, can bring them back.";
/** With a recovery code made, only what was kept here is gone (FeedLockLost.md:15, :17). */
const LOCK_LOST_BACKED_TITLE = "What you kept here is gone";
const LOCK_LOST_BACKED_NOTICE =
  "Your draft and any opinions you kept pending here were locked, and that lock can't be opened anymore, so they're gone.";

const LOCK_LOST_NODE = { path: "feed.lockLostNotice" } as const;

/**
 * WHERE THE SECURITY NOTICE STANDS (FeedSecurityNotice.jsx: the card is
 * `FeedList`'s first child, full width, above the posts and above an
 * applicant's cards). A list that heads with it provides its head element
 * here and the card renders into it; without one the card stands where the
 * banners are rendered. The feed is its only surface: no board draws it on the
 * own profile, and a pending card waits for the feed until Got it (jakob,
 * seam 513 item 24).
 */
export const SecurityNoticeHead = createContext<HTMLElement | null>(null);

/**
 * THE SECURITY NOTICE (FeedSecurityNotice.jsx:36-44, FeedSecurityNotice.md):
 * the olive task card, in words that never name the token beneath a sign-in.
 * `Change password` (filled, the register's inverse) opens the credential
 * screen and leaves the notice standing; `Got it` (outlined) puts it away.
 */
function SecurityNotice({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div role="alert" className="flex flex-col">
      <TaskCard
        tone="notice"
        title="We signed out every device"
        body="A sign-in this account had already replaced was used again, which can mean someone else had a copy. If your password might be known to anyone, change it."
        testId="security_notice"
      >
        <div className="flex flex-wrap gap-2">
          <Link
            href="/settings/password"
            data-testid="security_notice_change_password"
            className={pillClassName({ variant: "inverse" })}
          >
            Change password
          </Link>
          <button
            type="button"
            data-testid="security_notice_dismiss"
            onClick={onDismiss}
            className={pillClassName({ variant: "outlined" })}
          >
            Got it
          </button>
        </div>
      </TaskCard>
    </div>
  );
}

/**
 * The security notice's vehicle (FeedLockLost.md): the olive task card, the
 * brand ring and the mark, `Got it` alone, outlined, and no other control.
 *
 * IT WAITS FOR THE SERVER'S ANSWER: until the backup is read, and where that
 * read failed, neither body is known to be true, so none is said and the notice
 * stays kept, as the app keeps it, for the next time the feed opens.
 */
function LockLostNotice({ onDismiss }: { onDismiss: () => void }) {
  const backedUp = useBackedUp(true);
  if (backedUp === null) return null;
  return (
    <div role="alert" className="flex flex-col">
      <TaskCard
        tone="notice"
        title={backedUp ? LOCK_LOST_BACKED_TITLE : LOCK_LOST_TITLE}
        body={backedUp ? LOCK_LOST_BACKED_NOTICE : LOCK_LOST_NOTICE}
        node={LOCK_LOST_NODE}
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            {...testAttributes(part(LOCK_LOST_NODE, "dismiss"))}
            onClick={onDismiss}
            className={pillClassName({ variant: "outlined" })}
          >
            Got it
          </button>
        </div>
      </TaskCard>
    </div>
  );
}

export function StatusBanners({
  notices = securityNotices,
  surface = "feed",
}: {
  /** Test injection. */
  notices?: SecurityNotices;
  /** The screen the banners ride: the application card says it in that screen's words. */
  surface?: ApplicationSurface;
} = {}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const flow = useRegistrationFlow();
  const progress = useRegistrationProgress();

  const [me, setMe] = useState<MeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [transportFailed, setTransportFailed] = useState(false);
  const [welcome, setWelcome] = useState(false);

  const reuseDetectedAt = useSyncExternalStore(
    notices.subscribe,
    notices.reuseDetectedAt,
    () => null,
  );
  const lockLost = useSyncExternalStore(notices.subscribe, notices.lockLost, () => false);
  const noticeHead = useContext(SecurityNoticeHead);

  const refresh = useCallback(() => {
    let cancelled = false;
    void guard
      .run(() => fetchMe(client))
      .then((outcome) => {
        if (cancelled) return;
        setLoading(false);
        if (outcome.kind === "success") {
          setMe(outcome.value);
          setTransportFailed(false);
        } else if (outcome.kind === "failed") {
          setTransportFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, guard]);

  useEffect(() => refresh(), [refresh]);

  // The poll loop is an applicant-only mechanism: start (or poke) it
  // whenever the viewer turns out to be an applicant, never for a member.
  const isApplicant = me?.accountState === "APPLICANT";
  useEffect(() => {
    if (isApplicant) flow.ensureAdvancing();
  }, [isApplicant, flow]);

  // A RETURN TO THE PAGE ASKS AT ONCE (ApplicantFeed.md:51, seam 697): a proof
  // can change elsewhere — the email verified in another tab or on another
  // device — while this page was hidden, where the browser slows or freezes
  // the loop's timer. When the page is visible again (the Page Visibility
  // API's `visibilitychange`, MDN) the loop is poked into one pass now, the
  // same read it makes on its own cadence, so `feed.verifyCard` leaves without
  // a reload. No extra polling: a poke conflates with the running loop.
  useEffect(() => {
    if (!isApplicant) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") flow.ensureAdvancing();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isApplicant, flow]);

  // A landing watched live arrives as a flow notification: greet once
  // (consumeLanded is the one-shot filter — a cold open as member greets
  // nobody), then re-read the viewer, whose account state just flipped.
  useEffect(() => {
    return flow.subscribe(() => {
      if (flow.progress()?.kind !== "member") return;
      if (flow.consumeLanded()) setWelcome(true);
      refresh();
    });
  }, [flow, refresh]);

  return (
    <section aria-label="Account status" className="flex w-full flex-col gap-4">
      {surface === "feed" &&
        reuseDetectedAt !== null &&
        (noticeHead === null ? (
          <SecurityNotice onDismiss={notices.dismiss} />
        ) : (
          createPortal(<SecurityNotice onDismiss={notices.dismiss} />, noticeHead)
        ))}
      {/* At the feed's head, after the security notice and before the key's
          card (FeedLockLost.md), the feed its only surface as the security
          notice's. */}
      {surface === "feed" &&
        lockLost &&
        (noticeHead === null ? (
          <LockLostNotice onDismiss={notices.dismissLockLost} />
        ) : (
          createPortal(<LockLostNotice onDismiss={notices.dismissLockLost} />, noticeHead)
        ))}
      {loading && (
        <p role="status" data-testid="home_loading" className="text-body-medium text-on-surface-variant">
          Loading…
        </p>
      )}
      {welcome && (
        <p role="status" data-testid="home_welcome" className="text-body-medium">
          Welcome — you&apos;re in. Your registration landed.
        </p>
      )}
      {isApplicant && <ApplicantStatus progress={progress} surface={surface} />}
      {me?.accountState === "MEMBER" && <MemberStatus />}
      {transportFailed && <TransportError testId="home_transport_error" />}
    </section>
  );
}
