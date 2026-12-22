// REPORT A PROBLEM, THE PARTS THAT ARE NOT THE PAGE (ReportProblem.md,
// ReportProblemEmpty.md): where a report goes, the four facts that travel with
// the reader's words, the `mailto:` draft the press hands to the reader's own
// mail, and the words kept between visits.
//
// NOTHING IS SENT FROM COGRA (ReportProblem.md: "NEVER the report is sent from
// CoGra"). The press only builds a `mailto:` URL (RFC 6068) and hands it to the
// browser, which opens the reader's own mail with the draft filled in; there
// is no server call and no API behind this page.

import { safeStorage } from "@/lib/safe-storage";
import { dateline } from "@/lib/ui/timestamp";

/**
 * The one address the reader writes to: Settings' Contact row and Report a
 * problem (Settings.md, jakob 2026-12-21, O-M4).
 */
export const CONTACT_ADDRESS = "contact@cogra.me";

/** Where a report goes. */
export const REPORT_ADDRESS = CONTACT_ADDRESS;

/** The page's title, and the draft's subject. */
export const REPORT_TITLE = "Report a problem";

export const REPORT_LEAD =
  "Sending opens your email with everything below filled in — nothing goes until you send it there.";
export const REPORT_FIELD_LABEL = "What happened";
export const REPORT_NOTE = "That's all that goes with your words — no account, no key, nothing you've posted.";
export const REPORT_SEND = "Send by email";
/** The `To` row's copy glyph, named as its master names it (PayoutAddress.jsx `copyLabel`). */
export const REPORT_COPY_LABEL = "Copy the address";
/** The web's snackbar once the address is on the clipboard (ReportProblem.md:13). */
export const REPORT_COPIED = "Copied";

/** The facts that travel with the words, read back on the page in this order. */
export type ReportFacts = {
  readonly to: string;
  readonly version: string;
  readonly runningOn: string;
  readonly time: string;
};

/** `01.10.2026, 14:32` — the house date, then the minute (the board's `Time`). */
export function reportTime(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dateline(at.toISOString())}, ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * The draft the press hands to the reader's mail: the report address as the
 * recipient, the page's title as the subject, and the words followed by the
 * three facts the address does not already carry. Empty or blank words still
 * make a draft (ReportProblemEmpty.md): the facts travel whatever the field
 * holds.
 */
export function reportMailto(words: string, facts: ReportFacts): string {
  const lines = [`Version: ${facts.version}`, `Running on: ${facts.runningOn}`, `Time: ${facts.time}`];
  const body = words.trim() === "" ? lines.join("\r\n") : `${words}\r\n\r\n${lines.join("\r\n")}`;
  return `mailto:${facts.to}?subject=${encodeURIComponent(REPORT_TITLE)}&body=${encodeURIComponent(body)}`;
}

/**
 * THE KEPT WORDS (ReportProblem.md:29,31: kept by Back and by the handoff;
 * ReportProblem.jsx: "as a post's draft is kept, until the reader clears it").
 *
 * THEY ARE THE TYPING ACCOUNT'S, as a draft is (seam 504 D2; SignOutConfirm.md:21;
 * auth.md "Multi-account device custody": bound "to the account it belongs to,
 * never to a device-global slot"): kept under `cogra.reportWords.<account>` —
 * the security notice's construction — so another account never finds them, a
 * plain sign-out keeps them for their account's return, the don't-remember
 * sign-out drops them with the draft (`forgetKeptWords`), and Settings' erase
 * takes them with every other `cogra.` value. With nobody signed in nothing is
 * read or kept. A browser that refuses storage keeps them for the page
 * (`safe-storage.ts`).
 */
const WORDS_PREFIX = "cogra.reportWords.";
/** The one device-wide slot the first build kept: no account can be named for it, so it is shown to no one. */
const LEGACY_WORDS_KEY = "cogra.reportWords";

const storage = safeStorage();

const wordsKey = (account: string) => `${WORDS_PREFIX}${account}`;

/** `account`'s kept words; none with nobody signed in. */
export function readKeptWords(account: string | null): string {
  storage.removeItem(LEGACY_WORDS_KEY);
  return account === null ? "" : (storage.getItem(wordsKey(account)) ?? "");
}

/** Keeps `account`'s words; an empty field keeps nothing (ReportProblemEmpty.md: "NEVER words are kept"). */
export function keepWords(account: string | null, words: string): void {
  if (account === null) return;
  if (words === "") storage.removeItem(wordsKey(account));
  else storage.setItem(wordsKey(account), words);
}

/** Drops `account`'s kept words with its other device material (the don't-remember sign-out). */
export function forgetKeptWords(account: string): void {
  storage.removeItem(wordsKey(account));
}
