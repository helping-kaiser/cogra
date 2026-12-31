"use client";

// INVITES (the `Invites` board family: Invites, InvitesEmpty, InviteNew,
// InviteCreated, InviteExpiry, ApprovePad, RejectConfirm, RejectAllConfirm;
// behavior/<board>.md; copy-voice *The invites round*). Six boards, one page:
// the create sheet, the expiry chooser, the fresh link, the approval pad and
// the two closing dialogs are all drawn over this same page.
//
// APPLICATIONS LEAD, LIVE LINKS FOLLOW (Invites.md:7), People you let in
// between them once the reader has vouched someone in (`PeopleLetIn`,
// :7-27). The queue is the one read spanning both ends of the funnel
// (`approvalQueue`): rows taken up through the reader's ask-link door head
// the list, every other row stands grouped by the link it came through, by
// age and never by readiness (`layoutQueue`). Each row carries its own
// close; a group carries `Close all` past one waiting. Both halves stand
// whenever one holds something, an empty half keeping its label over `No
// applications waiting.` or `No live links.` (:29-35) — unless only people
// let in remain, when both halves go (:21); a refused copy of a link is
// silent, the link staying whole on its card (:95).
//
// APPROVING IS VOUCHING (ApprovePad.md:5): a ready row's tap blooms the
// ordinary opinion pad from an anchor that takes the close's slot, over the
// approval seam (`approval-stance-data.ts`) — `vouchesIn`, so a (0, 0) Set
// raises the empty sign's vouch-in ask and `Set it anyway` IS the act. A
// not-ready row answers with a snackbar and never opens the pad (:39).
//
// NO BOTTOM BAR (Invites.md:3): a task flow takes the back arrow, which names
// the door it came through (:95-97).

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";

import { fetchMe } from "@/lib/api/auth-api";
import type { Outcome } from "@/lib/api/outcome";
import {
  fetchInvites,
  rejectApplication,
  rejectLinkApplications,
  revokeInviteLink,
  type ApplicationView,
  type InviteLinkView,
  type InvitesRead,
} from "@/lib/api/invites-api";
import { createApprovalStanceData } from "@/lib/invites/approval-stance-data";
import {
  peekInvitesNotice,
  takeInvitesNotice,
  type InvitesNotice,
} from "@/lib/invites/invites-notice";
import {
  approvalTarget,
  dropKeptApprovals,
  useKeptApproval,
} from "@/lib/invites/kept-approvals";
import {
  APPLICATIONS_LABEL,
  CLOSE_ALL,
  CLOSE_IT,
  CLOSE_THEM,
  CLOSING_IT,
  CLOSING_THEM,
  COPY_THE_LINK,
  CREATE_INVITE,
  DIDNT_SEND,
  HOW_VOUCHING_WORKS,
  HOW_VOUCHING_WORKS_HELP,
  INVITES_EMPTY,
  INVITES_TITLE,
  INVITE_REVOKED,
  KEEP_IT,
  KEEP_THEM,
  LINK_COPIED,
  LIVE_LINKS_LABEL,
  NO_APPLICATIONS_WAITING,
  NO_LIVE_LINKS,
  NEW_INVITE,
  REVOKE,
  REVOKING,
  alreadyWaiting,
  approvable,
  approvePadNote,
  closeAllLabel,
  closeApplicationLabel,
  copyLink,
  finishRegistering,
  groupClosesAll,
  groupLabel,
  handleOf,
  invitesOrigin,
  joinUrl,
  layoutQueue,
  linkCaption,
  linkLabel,
  liveLinks,
  rejectAllBody,
  rejectAllTitle,
  rejectBody,
  rejectTitle,
  secondLine,
  type ApplicationGroup,
} from "@/lib/invites/queue";
import { type ActPress, useActPress, useOwnFailure } from "@/lib/session/act-surface";
import { useActiveAccountId } from "@/lib/session/provider";
import { useAuthGuard } from "@/lib/session/runtime";
import { useWriteSigner } from "@/lib/signing/provider";
import { StanceDataProvider, useStanceData } from "@/lib/stance/provider";
import { applicantSubject } from "@/lib/stance/stance-subject";
import { buttonClassName } from "@/lib/ui/button";
import { CollapsingTop } from "@/lib/ui/collapsing-top";
import { instance, part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { EmptyState } from "@/lib/ui/empty-state";
import { Icon } from "@/lib/ui/icons";
import { PageHeader } from "@/lib/ui/page-header";
import { usePullToRefresh } from "@/lib/ui/pull-to-refresh";
import { useScrollHost } from "@/lib/ui/scroll-host";
import { Snackbar } from "@/lib/ui/snackbar";
import { StanceControl } from "@/lib/ui/stance-control";
import { signedLine } from "@/lib/ui/stance-readout";
import { ladderAge } from "@/lib/ui/timestamp";
import { TransportError } from "@/lib/ui/transport-error";
import { outcomeFaultLine } from "@/lib/ui/error-messages";
import { AddressCard } from "@/lib/ui2/address-card";
import { ContentRow } from "@/lib/ui2/content-row";
import { SectionLabel } from "@/lib/ui2/section-label";

import { CloseDialog } from "./close-dialog";
import { ClosingLine, useClosings } from "./closing-line";
import type { CloseResult } from "@/lib/invites/closings";
import { InviteSheet } from "./invite-sheet";
import { PeopleLetIn } from "./people-let-in";

const ROOT: DataNode = { path: "invites" };

/** How long a revoke may stay unanswered before it says it is still working (Invites.md:51). */
export const REVOKING_AFTER_MS = 200;

/** Which closing dialog stands, and over what. */
type Closing =
  | { readonly kind: "one"; readonly application: ApplicationView }
  | { readonly kind: "all"; readonly group: ApplicationGroup };

/** What a closing closes, as the page's `Closings` keys it. */
function closingKeyOf(closing: Closing): string {
  return closing.kind === "one" ? `one:${closing.application.id}` : `all:${closing.group.linkId}`;
}

/** Where focus goes once a row or a card removes itself (Invites.md:61). */
type FocusAfter = { readonly section: "application" | "link"; readonly index: number };

function noticeMessage(notice: InvitesNotice): ReactNode {
  const handle = `@${notice.handle}`;
  switch (notice.kind) {
    case "alreadyWaiting":
      return alreadyWaiting(handle);
    case "notRegistered":
      return finishRegistering(handle);
    case "signed":
      return signedLine(notice.landing, 1, false, handle);
  }
}

export function InvitesView({
  from,
  now = Date.now,
}: {
  /** The door Invites was opened from (`?from=`), for the back arrow's words. */
  from: string | null;
  /** Test injection: the clock captions and ages are read against. */
  now?: () => number;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const router = useRouter();
  const account = useActiveAccountId();
  const host = useScrollHost();
  const origin = invitesOrigin(from);

  const [read, setRead] = useState<InvitesRead | null>(null);
  const [fault, setFault] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [closing, setClosing] = useState<Closing | null>(null);
  // The account's whose press it was, and shown under it alone (SignOutConfirm.md:41).
  const [revokeWait, setRevoking] = useState<{ id: string; slow: boolean; press: ActPress } | null>(null);
  const revoking = revokeWait?.press.by === account ? revokeWait : null;
  // The revoke's fault: its answered line, or undefined for no answer (TransportError's own).
  const [revokeFault, setRevokeFault] = useOwnFailure<{ readonly line: string | undefined }>();
  // What an ask link handed over on the way here: its snackbar, and the row
  // to stand at (VouchAsk.md:17, :27, :31). Read in the first render, taken
  // once the page stands.
  const [arrival] = useState(peekInvitesNotice);
  const [snack, setSnack] = useState<{ message: ReactNode; token: number } | null>(() =>
    arrival === null ? null : { message: noticeMessage(arrival), token: 0 },
  );
  const tokens = useRef(0);
  const focusAfter = useRef<FocusAfter | null>(null);
  const standAt = useRef<string | null>(
    arrival !== null && arrival.kind !== "signed" ? arrival.handle : null,
  );
  useEffect(() => {
    takeInvitesNotice();
  }, []);
  const opener = useRef<HTMLElement | null>(null);
  const pressed = useActPress();

  const notify = useCallback((message: ReactNode) => {
    tokens.current += 1;
    setSnack({ message, token: tokens.current });
  }, []);
  const dismissSnack = useCallback(() => setSnack(null), []);

  /** What a read answered: the page, or the fault line beside what it shows. */
  const apply = useCallback((outcome: Outcome<InvitesRead>) => {
    if (outcome.kind === "success") {
      setRead(outcome.value);
      setFault(false);
    } else {
      setFault(true);
    }
  }, []);

  const refresh = useCallback(async () => {
    apply(await guard.run(() => fetchInvites(client)));
  }, [client, guard, apply]);

  // AN APPLICANT NEVER STANDS HERE (ProfileApplicant.md:18: their Invites
  // answers with a snackbar and never opens). A reader who is not a member
  // and reaches the address anyway lands where app-open lands for them.
  useEffect(() => {
    let live = true;
    void guard.run(() => fetchMe(client)).then((me) => {
      if (live && me.kind === "success" && me.value.accountState !== "MEMBER") router.replace("/");
    });
    return () => {
      live = false;
    };
  }, [client, guard, router]);

  useEffect(() => {
    let live = true;
    void guard.run(() => fetchInvites(client)).then((outcome) => {
      if (live) apply(outcome);
    });
    return () => {
      live = false;
    };
  }, [client, guard, apply]);

  const onPull = useCallback(() => void refresh(), [refresh]);
  usePullToRefresh({ host, onPull, enabled: !sheetOpen && closing === null && approving === null });

  const layout = useMemo(() => layoutQueue(read?.queue ?? []), [read]);
  const links = useMemo(() => liveLinks(read?.links ?? []), [read]);
  const people = read?.people ?? [];
  const halvesEmpty = layout.head.length === 0 && layout.groups.length === 0 && links.length === 0;
  // The empty Invites never stands for a reader who let someone in
  // (InvitesEmpty.md:3, :5); with only people let in, New invite and People
  // you let in stand, and both halves go, labels and empty lines with them
  // (Invites.md:21).
  const empty = read !== null && halvesEmpty && people.length === 0;
  const onlyLetIn = read !== null && halvesEmpty && people.length > 0;

  // FOCUS FOLLOWS A REMOVAL (Invites.md:61): the next row, else the previous,
  // else the empty state. And an ask link's arrival stands at its row.
  useEffect(() => {
    if (read === null) return;
    const wanted = focusAfter.current;
    focusAfter.current = null;
    if (wanted !== null) {
      const path = wanted.section === "application" ? "invites.application" : "invites.link";
      const items = [...document.querySelectorAll<HTMLElement>(`[data-testid="${path}"]`)];
      const target = items[Math.min(wanted.index, items.length - 1)];
      const focusable =
        target?.querySelector<HTMLElement>("button, a") ??
        document.querySelector<HTMLElement>('[data-testid="invites.empty.create"], [data-testid="invites.create"]');
      focusable?.focus();
    }
    // The arrival names the asker by handle; the row is keyed by its
    // application's id, so the handle is resolved to that id first.
    const at = standAt.current;
    if (at !== null) {
      standAt.current = null;
      const id = read.queue.find((application) => application.handle === at)?.id;
      if (id !== undefined) {
        document
          .querySelector<HTMLElement>(`[data-testid="invites.application"][data-testid-key="${id}"]`)
          ?.scrollIntoView?.({ block: "center" });
      }
    }
  }, [read]);

  const indexOfApplication = (id: string): number => {
    const order = [...layout.head, ...layout.groups.flatMap((g) => g.rows)];
    return Math.max(0, order.findIndex((a) => a.id === id));
  };

  const openSheet = (event: React.MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setSheetOpen(true);
  };

  const closeSheet = () => {
    setSheetOpen(false);
    // Focus returns to the control that opened it (InviteNew.md:27).
    opener.current?.focus();
  };

  const onRevoke = async (link: InviteLinkView, index: number) => {
    if (revoking !== null) return;
    const press = pressed();
    if (press === null) return;
    setRevokeFault(press.by, null);
    setRevoking({ id: link.id, slow: false, press });
    const timer = setTimeout(
      () => setRevoking((current) => (current?.press === press ? { ...current, slow: true } : current)),
      REVOKING_AFTER_MS,
    );
    const done = () => setRevoking((current) => (current?.press === press ? null : current));
    const outcome = await press.run(() => revokeInviteLink(client, link.id));
    clearTimeout(timer);
    if (outcome.kind === "success" && press.mine()) {
      focusAfter.current = { section: "link", index };
      await refresh();
      done();
      if (press.mine()) notify(INVITE_REVOKED);
      return;
    }
    done();
    // The card stays (:59).
    if (outcome.kind !== "success") {
      setRevokeFault(press.by, { line: outcomeFaultLine(outcome) ?? undefined });
    }
  };

  // THE CLOSINGS ON THEIR WAY (RejectConfirm.md:31-39, RejectAllConfirm.md:39-47):
  // a closing outlives the dialog it was pressed in.
  const closings = useClosings();

  const sendClose = async (asked: Closing, press: ActPress): Promise<CloseResult> => {
    const outcome =
      asked.kind === "one"
        ? await press.run(() => rejectApplication(client, asked.application.id))
        : await press.run(() => rejectLinkApplications(client, asked.group.linkId));
    if (outcome.kind !== "success") return { ok: false, fault: outcomeFaultLine(outcome) ?? DIDNT_SEND };
    // A kept approval's close drops the kept vouch; nothing is signed
    // (RejectConfirm.md:7, Invites.md:89).
    const closed = asked.kind === "one" ? [asked.application] : asked.group.rows;
    await dropKeptApprovals(
      press.by,
      closed.map((application) => application.id),
    );
    return { ok: true };
  };

  // TAKEN: the row (or the group) leaves. Focus moves to what now stands in
  // its place only when the dialog still stood (:19); closed on, the line
  // goes as the row leaves (:35).
  const onClosed = async (asked: Closing, dialogUp: boolean) => {
    if (dialogUp) {
      const first = asked.kind === "one" ? asked.application : asked.group.rows[0];
      focusAfter.current = { section: "application", index: indexOfApplication(first.id) };
    }
    setClosing((standing) => (standing !== null && closingKeyOf(standing) === closingKeyOf(asked) ? null : standing));
    await refresh();
  };

  const rowFor = (application: ApplicationView) => (
    <Fragment key={application.id}>
      <ApplicationRow
        application={application}
        now={now()}
        approving={approving === application.id}
        onApprove={() => setApproving(application.id)}
        onApproveEnd={() => setApproving(null)}
        onTaken={(landing) => {
          setApproving(null);
          focusAfter.current = { section: "application", index: indexOfApplication(application.id) };
          notify(signedLine(landing, 1, false, handleOf(application)));
          void refresh();
        }}
        onNotReady={() => notify(finishRegistering(handleOf(application)))}
        onClose={() => setClosing({ kind: "one", application })}
      />
      <ClosingLine
        closings={closings}
        closingKey={closingKeyOf({ kind: "one", application })}
        waitLabel={CLOSING_IT}
        testId={`invites-closing-${application.id}`}
      />
    </Fragment>
  );

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col pb-8">
      <CollapsingTop flush>
        <PageHeader
          title={INVITES_TITLE}
          backHref={origin.href}
          backLabel={origin.label}
          backScroll={false}
          node={part(ROOT, "header")}
        />
      </CollapsingTop>

      {read === null && !fault && (
        <p role="status" aria-live="polite" data-testid="invites-loading" className="px-6 pt-2 text-body-medium text-on-surface-variant">
          Loading…
        </p>
      )}
      {fault && <div className="px-6 pt-2"><TransportError testId="invites-error" /></div>}

      {empty && (
        // INVITESEMPTY (InvitesEmpty.md): the calm line, and the page's one
        // committing control under it at the column's full width — no error
        // colour, no bar.
        <div className="flex flex-col px-6 pb-8 pt-4">
          <EmptyState
            title={INVITES_EMPTY}
            testId="invites-empty-state"
            node={part(ROOT, "empty")}
            action={
              <button
                type="button"
                {...testAttributes(part(ROOT, "empty.create"))}
                onClick={openSheet}
                className={`w-full ${buttonClassName({ variant: "primary" })}`}
              >
                {CREATE_INVITE}
              </button>
            }
          />
        </div>
      )}

      {read !== null && !empty && (
        <div className="flex flex-col pt-2">
          <div className="px-4">
            <button
              type="button"
              onClick={openSheet}
              {...testAttributes(part(ROOT, "create"))}
              className={`w-full ${buttonClassName({ variant: "primary" })}`}
            >
              {NEW_INVITE}
            </button>
          </div>

          {/* BOTH HALVES STAND WHENEVER ONE HOLDS SOMETHING (Invites.md:29): a
              half with nothing in it keeps its label and says so in one quiet
              line (:31, :33, :35) — only both empty is InvitesEmpty, or, with
              someone let in, the page without either half (:21). */}
          {!onlyLetIn && (
            <>
              <SectionLabel node={part(ROOT, "applicationsLabel")}>{APPLICATIONS_LABEL}</SectionLabel>
              {layout.head.length === 0 && layout.groups.length === 0 && (
                <EmptyHalf node={part(ROOT, "applicationsEmpty")}>{NO_APPLICATIONS_WAITING}</EmptyHalf>
              )}
              {layout.head.length > 0 && (
                <div className="flex flex-col gap-2 px-4 pb-2">{layout.head.map(rowFor)}</div>
              )}
              {layout.groups.length > 0 && (
                <div className="flex flex-col gap-2 px-4">
                  {layout.groups.map((group) => (
                    <GroupBlock
                      key={group.linkId}
                      group={group}
                      onCloseAll={() => setClosing({ kind: "all", group })}
                      line={
                        <ClosingLine
                          closings={closings}
                          closingKey={closingKeyOf({ kind: "all", group })}
                          waitLabel={CLOSING_THEM}
                          testId={`invites-closing-${group.linkId}`}
                        />
                      }
                    >
                      {group.rows.map(rowFor)}
                    </GroupBlock>
                  ))}
                </div>
              )}
            </>
          )}

          {/* PEOPLE YOU LET IN stands between the halves, the newest first,
              absent until someone is let in (Invites.md:7-27). */}
          <PeopleLetIn people={people} now={now()} from={from} root={ROOT} />

          {!onlyLetIn && (
            <>
              <SectionLabel node={part(ROOT, "linksLabel")}>{LIVE_LINKS_LABEL}</SectionLabel>
              {links.length === 0 && <EmptyHalf node={part(ROOT, "linksEmpty")}>{NO_LIVE_LINKS}</EmptyHalf>}
              {links.length > 0 && (
                <div className="flex flex-col gap-2 px-4">
                  {links.map((link, index) => {
                    const url = joinUrl(window.location.origin, link.id);
                    const card = instance(ROOT, "link", link.id);
                    // A refused copy is silent: never `Link copied`, no line,
                    // no Retry, the link stays whole on the card (Invites.md:95).
                    const copy = () =>
                      void copyLink(url).then((copied) => copied && notify(LINK_COPIED));
                    return (
                      <AddressCard
                        key={link.id}
                        address={url}
                        label={linkLabel(link)}
                        copyLabel={COPY_THE_LINK}
                        onCopy={copy}
                        action={{
                          label: REVOKE,
                          busyLabel: REVOKING,
                          // Inert from the press, `Revoking…` past 200ms,
                          // never dimmed and never a spinner (:49-51).
                          busy: revoking?.id === link.id && revoking.slow,
                          onClick: () => void onRevoke(link, index),
                        }}
                        caption={linkCaption(link, now())}
                        node={card}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}
          {revokeFault !== null && (
            <div className="px-6 pt-2">
              <TransportError
                testId="invites-revoke-failed"
                message={revokeFault.line}
              />
            </div>
          )}
        </div>
      )}

      <InviteSheet
        open={sheetOpen}
        onClose={closeSheet}
        onCreated={() => void refresh()}
        notify={notify}
        now={now}
      />

      {closing !== null &&
        (closing.kind === "one" ? (
          <CloseDialog
            title={rejectTitle(handleOf(closing.application))}
            body={rejectBody(handleOf(closing.application))}
            commitLabel={CLOSE_IT}
            busyLabel={CLOSING_IT}
            keepLabel={KEEP_IT}
            closings={closings}
            closingKey={closingKeyOf(closing)}
            send={(press) => sendClose(closing, press)}
            onTaken={(dialogUp) => onClosed(closing, dialogUp)}
            onClose={() => setClosing(null)}
          />
        ) : (
          <CloseDialog
            title={rejectAllTitle(closing.group.rows.length)}
            body={rejectAllBody(closing.group.rows.length)}
            commitLabel={CLOSE_THEM}
            busyLabel={CLOSING_THEM}
            keepLabel={KEEP_THEM}
            closings={closings}
            closingKey={closingKeyOf(closing)}
            send={(press) => sendClose(closing, press)}
            onTaken={(dialogUp) => onClosed(closing, dialogUp)}
            onClose={() => setClosing(null)}
          />
        ))}

      <Snackbar
        testId="invites-snackbar"
        message={snack?.message ?? null}
        token={snack?.token}
        onDismiss={dismissSnack}
      />
    </main>
  );
}

/**
 * An empty half's one line (`INVITES_EMPTY_LINE`: body-medium, secondary,
 * 0 24px 8px) — the empty list's calm register, never the error colour.
 */
function EmptyHalf({ children, node }: { children: string; node: DataNode }) {
  return (
    <p {...testAttributes(node)} className="m-0 px-6 pb-2 text-body-medium text-on-surface-variant">
      {children}
    </p>
  );
}

/**
 * A link's group (the board's `ApplicationGroup`): its label and waiting
 * count, `Close all` past one waiting, then its rows by age.
 */
function GroupBlock({
  group,
  onCloseAll,
  line,
  children,
}: {
  group: ApplicationGroup;
  onCloseAll: () => void;
  /** The link's closing closed on, under its label where `Close all` stands (RejectAllConfirm.md:45). */
  line: ReactNode;
  children: ReactNode;
}) {
  const node = instance(ROOT, "group", group.linkId);
  return (
    <>
      <div {...testAttributes(node)} className="flex items-center justify-between gap-3 px-1 pt-1">
        <span {...testAttributes(part(node, "label"))} className="text-label-medium text-on-surface-variant">
          {groupLabel(group)}
        </span>
        {groupClosesAll(group) && (
          <button
            type="button"
            aria-label={closeAllLabel(group.rows.length)}
            onClick={onCloseAll}
            {...testAttributes(part(node, "close"))}
            className={buttonClassName({ variant: "text", size: "sm" })}
          >
            {CLOSE_ALL}
          </button>
        )}
      </div>
      {line}
      {children}
    </>
  );
}

/**
 * One application (the board's `ContentRow` in its chronicle variant): the
 * monogram from the handle, the handle alone, the reader's fact, the age, and
 * the row's own close — or, while its pad is up, the stance anchor the pad
 * bloomed from in the close's slot (ApprovePad.md:15).
 */
function ApplicationRow({
  application,
  now,
  approving,
  onApprove,
  onApproveEnd,
  onTaken,
  onNotReady,
  onClose,
}: {
  application: ApplicationView;
  now: number;
  approving: boolean;
  onApprove: () => void;
  onApproveEnd: () => void;
  onTaken: (landing: { pDirected: number; pInterest: number }) => void;
  onNotReady: () => void;
  onClose: () => void;
}) {
  const client = useApolloClient();
  const guard = useAuthGuard();
  const signer = useWriteSigner();
  const base = useStanceData();
  const kept = useKeptApproval(application.id);
  const data = useMemo(
    () => createApprovalStanceData({ client, guard, signer, base }, application),
    [client, guard, signer, base, application],
  );
  const handle = handleOf(application);
  // Keyed by the application's id, the lowercase UUID the wire carries.
  const node = instance(ROOT, "application", application.id);
  const ready = approvable(application);

  return (
    <ContentRow
      variant="chronicle"
      title={handle}
      second={secondLine(application, kept.keyElsewhere)}
      trailing={ladderAge(application.createdAt, now)}
      disc={{ kind: "monogram", name: application.handle }}
      // A kept approval whose key is elsewhere meets the key notice, as a
      // kept pick's face does (:79) — the pad carries it in its place.
      onOpen={ready || kept.keyElsewhere ? onApprove : onNotReady}
      node={node}
      testId={`invites-application-${application.id}`}
      action={
        approving ? (
          <StanceDataProvider data={data}>
            <StanceControl
              target={{ ...approvalTarget(application.id), label: handle }}
              subject={applicantSubject(application.handle)}
              testIdPrefix={`invites-approve-${application.id}`}
              node={part(node, "stance")}
              vouchesIn
              padOnly={{ onClose: onApproveEnd, keepAnchor: true }}
              variant={{
                helpLabel: HOW_VOUCHING_WORKS,
                help: HOW_VOUCHING_WORKS_HELP,
                note: approvePadNote(handle),
                onTaken,
                padNode: part(node, "stance.pad"),
              }}
            />
          </StanceDataProvider>
        ) : (
          <button
            type="button"
            aria-label={closeApplicationLabel(handle)}
            onClick={onClose}
            {...testAttributes(part(node, "close"))}
            className="cg-state cg-focus cg-hit grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-on-surface-variant"
          >
            <Icon name="close" size={20} />
          </button>
        )
      }
    />
  );
}
