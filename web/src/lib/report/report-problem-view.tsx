"use client";

// REPORT A PROBLEM (design/designs/canonical/ReportProblem, ReportProblemEmpty;
// the page is the boards' shared `ReportProblemBody`). One page whichever door
// opened it — Settings' `Report a problem` row or a seal's bug notice — and it
// carries nothing about where it was opened from (ReportProblem.md:3).
//
// A TASK PAGE (ReportProblem.md:23): the back arrow and no bottom bar. Then the
// headline, the lead, the one field `What happened` (four lines, growing a line
// at a time — `TextField`'s growth law), the four facts read back in the seal's
// fact list, the line saying nothing else travels, and `Send by email` — which
// stands AFTER the read-back, the two-placement law's stated exception
// (ReportProblem.jsx), so the reader sees everything that goes before the press.
//
// `Send by email` IS LIVE WHATEVER THE FIELD HOLDS (ReportProblem.md:29,
// ReportProblemEmpty.md:5): the press commits nothing, it only hands the reader's
// own mail a prefilled draft through a `mailto:` link (ReportProblem.md:33).
//
// THE WORDS ARE KEPT by Back and by the handoff (ReportProblem.md:39,41); an
// empty field keeps nothing (ReportProblemEmpty.md:15). They are kept for the
// account that typed them and shown only while it is the active one
// (`report-problem.ts`).
//
// THE `To` ROW ENDS IN THE COPY GLYPH (ReportProblem.md:11-13,
// ReportProblemEmpty.md:9): `Copy the address`, drawn as the board's
// `ReportCopyGlyph` — `PayoutAddress`'s control, 32px of secondary ink with an
// 18px `content_copy`, answering to 48px through `cg-hit`. The address lands on
// the clipboard through `navigator.clipboard.writeText` (MDN, Clipboard API:
// secure contexts only, a promise that rejects with `NotAllowedError` when the
// write is refused; Firefox and Safari want the tap's transient activation, so
// the write runs inside the click) and the snackbar says `Copied` only of a
// copy that landed.

import { useCallback, useEffect, useState } from "react";

import { DeletionBandSlot } from "@/lib/deletion/deletion-status";
import { copyLink } from "@/lib/invites/queue";
import { RUNNING_VERSION } from "@/lib/release/running-version";
import { onAccountChange } from "@/lib/session/account-change";
import { deviceLabel } from "@/lib/session/device-label";
import { tokenStore, type TokenStore } from "@/lib/session/token-store";
import { part, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { Snackbar } from "@/lib/ui/snackbar";
import { FactRow } from "@/lib/ui2/fact-row";
import { HeaderBar } from "@/lib/ui2/header-bar";
import { PillButton } from "@/lib/ui2/pill-button";
import { QuietNote } from "@/lib/ui2/quiet-note";
import { TextField } from "@/lib/ui2/text-field";

import {
  keepWords,
  readKeptWords,
  REPORT_ADDRESS,
  REPORT_COPIED,
  REPORT_COPY_LABEL,
  REPORT_FIELD_LABEL,
  REPORT_LEAD,
  REPORT_NOTE,
  REPORT_SEND,
  REPORT_TITLE,
  reportMailto,
  reportTime,
} from "./report-problem";

export function ReportProblemView({
  onBack,
  now = () => new Date(),
  userAgent,
  version = RUNNING_VERSION,
  openMail = (url) => {
    window.location.href = url;
  },
  accounts = tokenStore,
}: {
  /** The header's back arrow: the surface that opened the report returns (ReportProblem.md:41). */
  onBack: () => void;
  /** Test injection: the clock `Time` reads. */
  now?: () => Date;
  /** Test injection: what `Running on` is read from. */
  userAgent?: string;
  version?: string;
  /** Test injection: hands the draft to the reader's own mail. */
  openMail?: (url: string) => void;
  /** Whose words the field shows and keeps: the active account, and word when it changes. */
  accounts?: Pick<TokenStore, "activeAccountId" | "subscribe">;
}) {
  // The field's words and the account they are kept for: what is typed is
  // kept as the account the field was showing, never as one that arrived
  // since.
  const [field, setField] = useState<{ owner: string | null; words: string }>({ owner: null, words: "" });
  const [runningOn, setRunningOn] = useState("");
  const [time, setTime] = useState("");

  useEffect(() => {
    // THE RULE IS DISABLED DELIBERATELY: the kept words, the browser and the
    // clock are this device's, which the server render cannot read, so they
    // are read after hydration — React's documented pattern for content that
    // differs between server and client (react.dev, hydrateRoot, "Handling
    // different client and server content"), as the sign-in form reads its mark.
    const show = () => {
      const owner = accounts.activeAccountId();
      setField({ owner, words: readKeptWords(owner) });
    };
    show();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRunningOn(deviceLabel(userAgent) ?? "");
    setTime(reportTime(now()));
    // A sign-out, a switch or a sign-in here or in another tab hands the field
    // to the account now active: its own kept words, or none (seam 504 D2).
    return onAccountChange(show, accounts);
    // Read once, on opening; the clock is read again at the press.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const words = field.words;

  const [copied, setCopied] = useState<{ token: number } | null>(null);
  const dismissCopied = useCallback(() => setCopied(null), []);

  const copyAddress = () => {
    // A COPY THAT DOES NOT GO THROUGH SAYS NOTHING HERE, deliberately: the
    // law's fault line (ReportProblem.md:17-19, `reportProblem.facts.copyFault`
    // with Retry) is being withdrawn by the design round now under way, so it
    // is not built — a refused write or a browser with no clipboard API leaves
    // no line and no error, only no `Copied`, and the address stays selectable
    // text in its row. A deviation from the text on main, named in its PR.
    void copyLink(REPORT_ADDRESS).then((ok) => ok && setCopied((c) => ({ token: (c?.token ?? 0) + 1 })));
  };

  const write = (next: string) => {
    setField({ owner: field.owner, words: next });
    keepWords(field.owner, next);
  };

  const send = () => {
    // `Time` reads the moment of the press (ReportProblem.md:31).
    const pressed = reportTime(now());
    setTime(pressed);
    keepWords(field.owner, words);
    openMail(reportMailto(words, { to: REPORT_ADDRESS, version, runningOn, time: pressed }));
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col" data-testid="reportProblem">
      <HeaderBar onBack={onBack} backLabel="Back" testId="reportProblem.header" />
      {/* Every inner surface carries the deletion band under its header
          (FeedDeleting.md:5), as `PageHeader` places it; the band is the
          header's because the report's back arrow is a press, not a link. */}
      <DeletionBandSlot />
      <div className="flex flex-col px-6 pb-8 pt-2">
        <h1 className="m-0 text-headline-small">{REPORT_TITLE}</h1>
        <p className="m-0 mt-2 text-body-medium text-on-surface-variant">{REPORT_LEAD}</p>

        <div className="mt-6">
          <TextField
            label={REPORT_FIELD_LABEL}
            value={words}
            onChange={write}
            multiline
            rows={4}
            testId="reportProblem.words"
          />
        </div>

        <div className="mt-6 flex flex-col" data-testid="reportProblem.facts">
          <FactRow
            label="To"
            value={REPORT_ADDRESS}
            node={TO_ROW}
            action={
              <button
                type="button"
                aria-label={REPORT_COPY_LABEL}
                onClick={copyAddress}
                data-testid={part(TO_ROW, "copy").path}
                className="cg-state cg-focus cg-hit grid size-8 flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-on-surface-variant"
              >
                <Icon name="content_copy" size={18} />
              </button>
            }
          />
          <FactRow label="Version" value={version} />
          <FactRow label="Running on" value={runningOn} />
          <FactRow label="Time" value={time} last />
        </div>

        <div className="mt-3">
          <QuietNote testId="reportProblem.note">{REPORT_NOTE}</QuietNote>
        </div>

        <div className="mt-6 flex flex-col gap-2">
          <PillButton testId="reportProblem.send" full onClick={send}>
            {REPORT_SEND}
          </PillButton>
        </div>
      </div>
      <Snackbar
        testId="reportProblem-snackbar"
        message={copied === null ? null : REPORT_COPIED}
        token={copied?.token}
        onDismiss={dismissCopied}
      />
    </main>
  );
}

/** The registered `To` row (nodes.json `reportProblem.facts.to`), whose part `copy` is the glyph. */
const TO_ROW: DataNode = { path: "reportProblem.facts.to" };
