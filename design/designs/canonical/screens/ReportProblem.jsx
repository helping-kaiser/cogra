/* REPORT A PROBLEM (the support stack, jakob 2026-10-01) — what Settings'
   `Report a problem` row opens, and the door the seal's bug register offers
   (`SealFaultBug`). One screen for both: the report carries the reader's
   words, never the place it was opened from.

   ONE FIELD, IN THE READER'S OWN WORDS. `What happened`, a multi-line field
   that opens at four lines and grows — `rows` is a minimum (the growth law,
   readme §13, *The sheets-and-video round*). No category picker and no
   severity: the reader says what happened, and sorting it is ours to do.

   YOU SEE EXACTLY WHAT TRAVELS — the honesty register. The send goes out
   through the reader's own mail (a `mailto:` on the web, the system's send
   on the app), so before it is pressed the screen reads back everything that
   goes with the words, in `FactRow`'s seal list — the list a reader checks
   before putting their name on something: where it goes, the version, what
   it is running on, and the time. Nothing else is attached — no account, no
   key, nothing posted — and the line under the list says so, and says the
   one thing the mail itself adds: the reader's own address, so we can write
   back.

   THE ADDRESS IS A PLACEHOLDER until CoGra is on a server (jakob: "we have
   placeholders until we have a server"), the APK path's way: real-shaped,
   on the repo's own `.local` domain, swapped when the address exists.

   THE COMMIT SAYS WHERE IT GOES. `Send by email`, because the press opens
   the reader's mail with all of this filled in and nothing leaves until they
   send it there; a bare `Send` would promise a delivery this screen does not
   make. The words are platform-independent, one string for app and web.

   THE TWO-PLACEMENT LAW'S STATED EXCEPTION (readme §4, *Spacing and
   layout*; jakob 2026-10-01). The commit does not follow the field: the
   read-back of what travels stands between them, so the reader sees
   everything that goes before the press.

   THE FIELD'S EDGES (jakob 2026-10-01, closing backlog item 118's first
   question; 2026-10-05, the collected brief's D6). `Send by email` is live
   whatever the field holds, empty or only spaces (`ReportProblemEmpty`): the
   press hands off a prefilled draft and commits nothing, so the
   disabled-until-filled law does not reach it. Leaving with Back keeps the
   words, and so does the handoff: a report the reader walked away from, or
   sent on to their mail, is there again the next time the page opens, as a
   post's draft is kept, until the reader clears it. `Time` is the moment of
   the press.

   THE FIXTURE is a report written from the bug register, so the two boards
   read as one moment; the platform value is the settings page's own session
   fixture. A TASK PAGE: the back arrow and no bottom bar. The page is
   `ReportProblemBody`, shared with its empty state.

   THE `To` ROW'S COPY CONTROL (jakob 2026-11-30, 28d) stands on both boards;
   the `copy` chip's `failed` draws a copy that did not go through, the house
   line for an act on a row (`NetworkError.md`) under the `To` row, the
   invite link's copy fault's shape. RETIRED BY RULING, STILL DRAWN (jakob
   2026-12-03, question 12): a refused copy shows no `Copied` and the
   address stays selectable text, no line and no `Retry`
   (`ReportProblem.md`); `copyFault` is registered and a registered path
   may not stop rendering, so the value and its path leave together in
   round 84's breaking change. The chip's `copied` draws the copy that went
   through as the browser answers it, and Android before 13: `Copied` in the
   house snackbar, 16px off the foot of a page with no bar
   (`SettingsUnhidden`'s; round 83, part c, seam 564, 3) — on Android 13
   and later the system's own confirmation answers alone (`ReportProblem.md`).
   REGISTERED under `reportProblem`
   (`ReportProblemBody`'s note names the parts). */
export const NODE = "reportProblem";
export const PROPS = {
  copy: { editor: "enum", options: ["rest", "copied", "failed"], default: "rest" },
};
export const VALS = `copyFailedShown: this.props.copy === "failed" ? "block" : "none", copiedShown: this.props.copy === "copied" ? "contents" : "none"`;
export function Screen() {
  return (
    <ReportProblemBody
      words="I tried to post with a citation and the seal said this shouldn't have happened. Try again said the same thing."
      copyFailed="{{copyFailedShown}}"
      copied="{{copiedShown}}"
    />
  );
}
