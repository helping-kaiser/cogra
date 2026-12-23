/* TERMS · THE NEW VERSION TO ACCEPT (round 89; jakob 2026-12-04, T2 "jep";
   2026-12-21, O-T2 "as drafted"). The Terms page as a member meets it while
   a Terms version CoGra announced waits for their accept: from CoGra's row
   on Notifications (drawn here, its arrow `Back to Notifications`) or from
   a door the version locked (`FeedTermsLocked`'s `Read them`, its arrow
   naming that door's surface), or from the Terms row in settings: every
   door while the version waits, save the join form's, which opens the
   version in force without `Accept` (jakob 2026-12-23, M1), and none once it
   is accepted (jakob 2026-12-21, T2).

   THE SAME READING PAGE, ONE ACTION AT ITS END. `LegalPageBody` with
   `consent`: the title `CoGra Terms`, the placeholder text, and `Accept`
   after the text's last paragraph, scrolling with it, never pinned — the
   reader meets it having read down to it. A press goes back to where the
   page was opened from, the snackbar there saying `Terms accepted.`, and
   every door the version locked opens again.

   A PRESS THAT DOES NOT GO THROUGH (jakob 2026-12-21, T1; the `answer`
   chip, named as `Join`'s): the line stands directly above `Accept`, by
   cause, the three lines the deletion's request already uses. `failed`,
   no answer: `That didn't send. Try again.`; `refused`, the server's
   error: `That didn't go through. Try again.`; `limited`, the limit:
   `Limit reached for now. Try again in a little while.` The page stays as
   it was and `Accept` stays, live: the press again is the retry.

   THE PRESS ON ITS WAY is the `answer` chip's `accepting`: once the answer is
   200ms late `Accept` reads `Accepting…`, inert and undimmed, no spinner
   (copy-voice, *In-flight labels*).

   THE PAGE'S OWN CHIPS ARE `Terms`' (`load`, `contents`, `language`): the same
   text, read the same way. `Accept` belongs to the text, so it stands neither
   while the text is on its way nor over its fault.

   REGISTERED under the `terms` prefix, as `Terms` is; `Accept` is
   `consent`, inside the `text` it ends, and the failed press's line is
   `fault`, one element whose words follow the chip. */
export const NODE = "terms";
export const FRAME = { width: 390, height: 3257 };
export const PROPS = { answer: { editor: "enum", options: ["rest", "accepting", "failed", "refused", "limited"], default: "rest" }, ...LEGAL_PROPS };
export const VALS = `${LEGAL_VALS}, acceptBusy: this.props.answer === "accepting" ? "true" : "false", acceptLabel: this.props.answer === "accepting" ? "Accepting…" : "Accept", faultShown: this.props.answer === "rest" || this.props.answer === "accepting" ? "none" : "block", answerLine: this.props.answer === "refused" ? "That didn't go through. Try again." : this.props.answer === "limited" ? "Limit reached for now. Try again in a little while." : "That didn't send. Try again."`;
export function Screen() {
  return <LegalPageBody title="CoGra Terms" unreachable="Can't reach the server — the Terms can't load right now." sections={16} other="/privacy" backLabel="Back to Notifications" consent fault="{{answerLine}}" faultShown="{{faultShown}}" acceptBusy="{{acceptBusy}}" acceptLabel="{{acceptLabel}}" />;
}
