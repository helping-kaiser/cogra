/* REPORT, CONFIRMED BEFORE IT GOES (jakob 2026-10-09, ruling 75). What the
   menus' tail row opens: one confirm sheet that names the thing — `Report
   this post?` here, `Report this comment?` over a thread, `Report @ada?` on
   a person, `Report this account?` on a redacted one — one body line saying
   what happens, and the pair `Report`/`Cancel`. The commit sends the report
   out and the snackbar reads `Reported.`; no report machinery exists behind
   it until proposals/moderation land, and the body says what happens without
   naming the mechanism.

   A SHEET, NOT A THINK-TWICE DIALOG. Reporting is not destructive and not
   irreversible harm to the reader's own things — it is a commitment surface,
   so it takes the sheet's grammar: the menu closes, this rises in its place,
   and the scrim, the swipe, system Back and Escape drop it with nothing
   sent. `Report` is the filled commit and `Cancel` the quiet way out —
   `RemoveConfirm` inverts that pair because a removal destroys; a report
   destroys nothing.

   IT NEVER CONNECTS TO REPORT-A-PROBLEM (jakob): reporting content must not
   read as reporting the app, so nothing here names, opens or shares anything
   with `ReportProblem`.

   DRAWN ON THE POST BEING READ — `ReaderPostMenu`'s detail with the confirm
   risen where the menu stood — and a MASTER for every other host: the same
   sheet rises over the thread, the feed and the profiles, its heading
   naming that host's thing. The title, the body and the confirm heading are
   drafted for jakob. The feed's host is drawn as its own state
   (`FeedReportConfirm`, FC-G10), the sheet `ReportPostSheet` both read.

   REGISTERED under the `postDetail` prefix (the hosting-surface rule): the
   detail beneath as `PostDetail` names it, the sheet `reportSheet` with its
   `title`, `body`, `report` and `cancel`. */
/* THE `answer` CHIP (round 51 act 2, jakob 2026-11-17, B6): `failed` is a
   report that got no answer, `refused` one the server answered no — the
   sheet stays up with its line above the pair and `Report` reading `Retry`
   (`ReportPostSheet`), never the snackbar. `limited` is the eleventh report
   of a day (jakob 2026-12-03, question 37; the words jakob 2026-12-11): `You've reached
   the limit for now. Try again in a little while.` in the same place, `Report` keeping its word, no
   `Retry`. */
export const NODE = "postDetail";
export const PROPS = { answer: { editor: "enum", options: ["asking", "failed", "refused", "limited"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", limitedShown: this.props.answer === "limited" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <DetailHeader items={READER_POST_MENU} node="header" />
      <DetailColumn>
        <PostCard {...ADA_POST} variant="detail" node="card" />
      </DetailColumn>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />

      <div style={{ display: "{{askingShown}}" }}>
        <ReportPostSheet />
      </div>
      <div style={{ display: "{{failedShown}}" }}>
        <ReportPostSheet answer="failed" />
      </div>
      <div style={{ display: "{{refusedShown}}" }}>
        <ReportPostSheet answer="refused" />
      </div>
      <div style={{ display: "{{limitedShown}}" }}>
        <ReportPostSheet answer="limited" />
      </div>
    </>
  );
}
