"use client";

// THE TASK PAGE (settings-surface §3.0; ChangePassword.jsx and its siblings,
// and the entry screens SignIn.jsx, Reset.jsx, InviteEntry.jsx): a header with
// the back arrow alone, then a column padded 8px 24px 32px — the
// headline-small title, the lead in the secondary ink, the fields, the commit
// in flow after the last field, and a closing quiet note. The page scrolls
// with its content (readme §4 *two placements*: a task page puts its commit in
// content flow), so the commit stays within reach at any width or text size.
//
// A MAIL LINK'S LANDING CARRIES NO HEADER (ResetNew.md, ResetExpired.md,
// VerifyExpired.md: "no header, no back arrow and no mark") — the platform's
// own Back leaves to wherever the link was opened from — and its column takes
// the header's 48px back as padding: 32px 24px.
//
// THE ENTRANCE WEARS THE WASH (SignIn.jsx, InviteEntry.jsx and their states;
// `entrance`): the entry head stands behind the header, and the column is laid
// on the ground as a sheet over the wash's foot.

import type { ReactNode } from "react";

import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { ENTRY_FULL, EntryHeadFull } from "@/lib/ui/entry-head";
import { NO_ANSWER_LINE, NOT_THROUGH_LINE } from "@/lib/ui/error-messages";
import { PageHeader } from "@/lib/ui/page-header";

/** The wash that stands under the 48px header; it grows with the header where that carries the deletion band. */
const WASH_UNDER_HEADER = ENTRY_FULL.height - 48;

export function TaskPage({
  node,
  backHref,
  backLabel = "Back",
  bandOnly = false,
  entrance = false,
  headerAction,
  backHeld = false,
  returnBeneath,
  title,
  lead,
  children,
  deletionBand,
}: {
  /**
   * The screen's registered prefix — `changePassword`, `changeHandle`,
   * `changeEmail`, `deleteAccount`; omitted on an entry screen the registry
   * does not name.
   */
  node?: DataNode;
  /** Omitted on a mail link's landing, which carries no header. */
  backHref?: string;
  /**
   * The header keeps its band and offers no way out (RecoveryCode.md: the
   * typed-back confirm is the screen's only exit).
   */
  bandOnly?: boolean;
  /** The full entry head behind the header, the column a sheet over it (`EntryHeadFull`). */
  entrance?: boolean;
  backLabel?: string;
  /** The header's trailing control (Join's "?"). */
  headerAction?: ReactNode;
  /** The back arrow refuses a press, never dimmed, while the commit waits (Join.md). */
  backHeld?: boolean;
  /** Takes the back arrow's press when it answers true (`PageHeader`). */
  returnBeneath?: () => boolean;
  /** Omitted where the screen heads itself (Join's inviter block). */
  title?: string;
  /** Omitted while the words it needs are still being read. */
  lead?: ReactNode;
  children: ReactNode;
  /** `false` on the one page the deletion band steps aside on (DeleteAccountPending.md:9). */
  deletionBand?: false;
}) {
  const headed = backHref !== undefined || bandOnly;
  const header = headed && (
    <PageHeader
      backHref={bandOnly ? undefined : backHref}
      backLabel={backLabel}
      backHeld={backHeld}
      returnBeneath={returnBeneath}
      action={headerAction}
      node={part(node, "header")}
      deletionBand={deletionBand}
    />
  );
  const column = (
    <>
      {title !== undefined && (
        <h1 className="m-0 text-headline-small" {...testAttributes(part(node, "title"))}>
          {title}
        </h1>
      )}
      {lead !== undefined && (
        <p className="m-0 mt-2 text-body-medium text-on-surface-variant" {...testAttributes(part(node, "body"))}>
          {lead}
        </p>
      )}
      {children}
    </>
  );
  if (entrance) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <div className="relative flex-none" style={{ paddingBottom: WASH_UNDER_HEADER }}>
          <EntryHeadFull />
          <div className="relative">{header}</div>
        </div>
        <div
          className="relative flex flex-1 flex-col rounded-t-extra-large bg-surface px-6 pb-8 pt-6"
          style={{ marginTop: ENTRY_FULL.sheetTop - WASH_UNDER_HEADER }}
        >
          {column}
        </div>
      </main>
    );
  }
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      {header}
      <div className={`flex flex-1 flex-col px-6 ${headed ? "pb-8 pt-2" : "py-8"}`}>{column}</div>
    </main>
  );
}

/** The whole-act lines a credential form can say above its commit (copy-voice *Faults by code*). */
export const NO_ANSWER = NO_ANSWER_LINE;
/** A real retry spent: sign-in, codes, links, password and the reset (copy-voice *Faults by code*). */
export const RATE_LIMITED_LINE = "Too many tries. Wait a little, then try again.";
/**
 * A limit on something that is not a retry: reports, the device lock, the mails
 * of email change and of deletion, and the registration (round 87, jakob
 * 2026-12-11 and 2026-12-15; ReportConfirm.md:15, SignOutConfirm.md:31,
 * ChangeEmail.md:27, ChangeEmailConfirm.md:48, DeleteAccount.md:25,
 * DeleteAccountMail.md:15, Join.md:87), and the caller's own attempt limit on
 * the verification resend (round 88, VerifyExpired.md:55). The one place the wording lives;
 * task-page.test pins it to those law lines.
 */
export const NOT_A_RETRY_LIMIT_LINE = "Limit reached for now. Try again in a little while.";
export const NOT_THROUGH = NOT_THROUGH_LINE;
