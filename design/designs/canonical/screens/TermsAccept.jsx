/* TERMS · THE NEW VERSION TO ACCEPT (round 89; jakob 2026-12-04, T2 "jep";
   2026-12-21, O-T2 "as drafted"). The Terms page as a member meets it while
   a Terms version CoGra announced waits for their accept: from CoGra's row
   on Notifications (drawn here, its arrow `Back to Notifications`) or from
   a door the version locked (`FeedTermsLocked`'s `Read them`, its arrow
   naming that door's surface), or from the Terms row in settings: every
   door while the version waits, and none once it is accepted (jakob
   2026-12-21, T2).

   THE SAME READING PAGE, ONE ACTION AT ITS END. `LegalPageBody` with
   `consent`: the title `CoGra Terms`, the placeholder text, and `Accept`
   after the text's last paragraph, scrolling with it, never pinned — the
   reader meets it having read down to it. A press goes back to where the
   page was opened from, the snackbar there saying `Terms accepted.`, and
   every door the version locked opens again.

   NOT DRAWN, NOT RULED (listed for jakob): what a press that does not go
   through shows.

   REGISTERED under the `terms` prefix, as `Terms` is; `Accept` is
   `consent`, inside the `text` it ends. */
export const NODE = "terms";
export function Screen() {
  return <LegalPageBody title="CoGra Terms" backLabel="Back to Notifications" consent />;
}
