/* SETTINGS — the whole surface (readme §13, the settings round; backlog item
   20, jakob's rulings 2026-09-09). Reached from your own profile's gear.

   ONE SCROLLING PAGE, AND IT IS DRAWN WHOLE. The board exports a tall `FRAME`
   because the ruling this round exists to record is an ORDER — eight groups
   ranked most- to least-used — and an order cut off at 844px is an order
   nobody can review. It is the same reason the flow maps draw their own size:
   a board's frame is the state it draws, and this one's state is the page.

   NO BOTTOM BAR. Settings is a task the reader leaves, not a place they live
   in — the way the wizards and the ceremonies are drawn. The way out is the
   back arrow, and it goes where the gear was.

   THE ORDER IS FREQUENCY, NOT TAXONOMY (jakob): theme, stance, writing,
   reading, people, key backup, sessions, credentials, about, sign out. A
   taxonomist
   would put credentials near the top with identity; a reader reaches for the
   theme far more often than they change their email. People sits next to
   Reading because hiding someone is a reading comfort — and in a group of its
   own because Reading's "?" promises its choices stay on this device,
   which a hidden account does not. About is last before leaving for the same
   rule read from the other end: doors onto words about the product, and the
   ways to answer it (the support stack, jakob 2026-10-01), are the
   least-reached rows on the page, and none of them is a setting.

   THE ANATOMY IS `SettingsGroup` + `SettingsRow`, minted this round. Heading
   above, filled card of rows, footnote under — so a row stays one line of
   status and the fact a group owes the reader is said once, under it, rather
   than inside every row.

   NO LEADING ICONS, and that is §5 rather than taste. This page would want
   eight glyphs — brightness, palette, key, devices, logout — and the system
   has none of them. Icons here are exported from Material's set, never drawn,
   so the honest page is the one without them: grouping and headings do the
   scanning work, which is what an inset grouped list does anyway.

   THEME IS DRAWN INLINE, not behind a row that opens a picker. It is the one
   setting whose effect is the surface the reader is standing on — a chooser
   that covered the page would hide the very thing it changes. Three one-word
   readings need no explaining, so they take the segmented control; the stance
   input's three need a line each, so they stay rows.

   CREDENTIALS ARE ROWS, NOT FORMS. Both apps stack three whole forms — six
   fields and three commitments — on the settings page itself, which is the
   shape this round was called to leave behind. Each is a row showing where it
   stands and a chevron; the three screens behind them are gaps, honestly
   named.

   SIGN OUT KEEPS THE FORGET SWITCH (jakob): setting "don't remember" only on
   the login form makes the reader sign in and out again to reach it. It sits
   here, with the act it changes, and stays on the login form too. It takes no
   `error` colour — leaving is not a failure.

   THE PAGE ITSELF IS `SettingsBody`, in `_shared.jsx`. Two of its rows open
   sheets that cover it, and those boards draw the page they cover rather than a
   hand-made few rows of it: the order is the ruling, and a second drawing of it
   is a second order. This board is the page whole; those are the page under a
   sheet.

   DELETING THE ACCOUNT IS THE PAGE'S LAST ROW (jakob, the account-deletion
   round), in a group of its own after the sign-out group: leaving and ending
   are neighbours, and ending is last. It is drawn quiet — a navigating row with
   a chevron, no `error` colour and no `action` emphasis — because the weight of
   that act belongs to the flow it opens, not to a page a reader came to for the
   theme.

   AN APPLICANT READS THIS SAME PAGE (jakob 2026-10-01, K3.18). Account
   management is never gated (auth.md), so applicant days draw no second
   settings; the board is the member's, and this table names what each row is
   for an applicant. Back goes to `ProfileApplicant`.

     Theme · Giving an opinion  as for a member — device choices, kept for
                                the first opinion after the landing
     Writing                    as for a member; the first post after the
                                landing starts from the default license
     Reading                    as for a member; the borrowed feed wears the
                                same filter
     Hidden accounts            as for a member — hiding is a reading comfort,
                                open to applicants
     Recovery code · Your key   before the key ceremony both read
                                `Not made yet` and open the ceremony
                                (`KeyCeremony`); after it, as for a member
     Sessions · Credentials     as for a member
     Sign out (and its switch)  as for a member — an applicant signs out
                                exactly as a member does (auth.md)
     Delete account             open, as account management, and IMMEDIATE
                                (jakob 2026-10-02): nothing has landed, so no
                                7-day grace runs — the grace protects landed
                                records, and an applicant has none; with the
                                address unverified, the in-app confirm
                                suffices and no emailed link gates it
     About · the support stack  as for a member

   THE DELETION ROW READS `User.deletionPath` (OS-15, seam 140/162; ER-G18):
   one server-computed value, never a pair and never derived from
   `application.*` fields. `BY_LINK` (a member, or an applicant whose
   Registration landed) opens the request; `IMMEDIATE` (an applicant
   whose Registration was never sent, funded or not) the in-app confirm;
   `LOCKED` (Registration sent, not yet landed) wears the locked look, its tap answering `You can delete your account once your
   registration lands.` — the moment the path turns `BY_LINK`, which can
   come before the vouch lets them in. The group carries no footnote: the
   row's chevron promises the next screen, which says it all (jakob
   2026-11-12). The grace stays `accountDeletion`'s (`SettingsDeleting`).

   THE KEPT PICKS' ROW IS DRAWN PRESENT, to show where it stands (backlog item
   113, jakob's ruling B3): `4 kept picks waiting` (`KEPT_PICKS`, counted), last in the Key backup
   group, opening `KeptPicksReview` again. It is there only while picks kept
   with the key elsewhere wait, the key is back, and their review was left
   unsigned — the page's one row that comes and goes. If the key goes again,
   the row goes with it and the waiting-for-key state owns the surface
   (jakob 2026-10-02, kept picks 7). Quiet: a navigating row and nothing
   more, no badge, no colour, no reminder anywhere else.

   THE `handle` CHIP DRAWS A HANDLE CHANGE AFTER CLOSE (round 37, jakob
   2026-11-11): Close on `ChangeHandleConfirm` leaves the dialog and the form
   for this page while the change goes on. `changing` is the wait —
   `Changing handle…` in the Handle row's second line, the row refusing a
   second open; `failed` is `That didn't go through.` with `Retry` in the
   trailing slot, the hidden-accounts row's form; `taken` is the dialog's own
   `That handle is taken.` on the row, which still opens the form, the typed
   handle and the field's line waiting there. The old handle stands as the
   value until the change is taken; taken, the snackbar confirms and the row
   reads the new one, as the dialog's landing always did.

   THE `install` CHIP DRAWS THE INSTALL ROW (round 39, jakob 2026-11-11, seam
   285): `Add CoGra to your home screen`, leading the Clearing data group — the
   group whose rows concern the app on this device. `absent`, the default,
   is the page as every other board draws it: the row stands only in a
   browser that can install the app and is not running it installed, and
   never in the android app. Its tap raises the browser's own install prompt
   where there is one; elsewhere `SettingsInstallHelp`'s dialog.

   THE KEPT PICKS' BATCH AFTER CLOSE: while the batch signs, the Key backup
   row `4 kept picks waiting` is gone and the wait is the closed ring on each
   target's face (`KeptPicksSeal`); a batch that fails is one row on
   `DidntSign`, never a line here (jakob 2026-11-30, 16b + 22).

   THE `forms` CHIP DRAWS A FORM'S SUBMIT FAILING AFTER CLOSE (round 43,
   jakob 2026-11-12, the re-ask's 9 (a)): Close on a signed-in plain form —
   `ChangePassword`, `ChangeEmail`, `ChangeEmailConfirm`, `ApplicantEmail` —
   leaves while the submit goes on, and one that does not go through says
   so on the form's row: `password` draws the Password row, `email` the
   Email row (the email forms share it), each reading `That didn't go
   through.` — the Handle row's failed line without its `Retry` — and the
   row's tap opens the form again, the line leaving with that tap. While the
   submit runs the row reads the form's own in-flight label, as the Handle row
   reads `Changing handle…` (jakob 2026-11-12, 8): `password-changing`
   (`Changing password…`), `email-changing` (`Changing email…`, the request's
   and the applicant's change), `email-confirming` (`Confirming the code…`).

   TWO SECTIONS CARRY A "?" (jakob 2026-11-12, the re-ask's 8 (a)): the one
   "?" per screen gives way here, beside `Giving an opinion` and `Reading`,
   and the background that stood on the page moves behind them whole — the
   pad's and the sliders' hints, and the Reading footnote. Each opens a plain
   dialog titled by its heading (`SettingsInstallHelp`'s `HelpDialog` shape,
   on this page); the `help` chip draws them open, `opinion` and `reading`.

   THE FRAME FITS EVERY SETTING (backlog 175): 3103px, the page whole with the
   install row shown; the default draws 57px more surface under its last line.
   A second line costs a row nothing — a two-line row is 54px inside its 56px
   minimum — so the handle failure moves nothing.

   THE ANSWERS OF 2026-12-03 (round 82), one chip each, each a drawn copy
   beside the named row: `session`'s `failed` is a revoke that did not go
   through (60), `That didn't go through.` last on the session's row with
   `Retry` at its end; `unveil`'s `failed` the switch's write failing (66),
   the switch back and the row's second line the comfort's revert with
   `Retry`; `lock`'s `refused` a device lock the server would not issue as
   the don't-remember switch asks for one (38; the place blessed by jakob 2026-12-03), the
   switch back and the general too-many line in the row's second line, no
   `Retry`; `delete`'s `locked` an applicant's deletion refused while the
   Registration is sent and not landed (61), the row in its locked look and the snackbar drawn inline at the page's
   foot, under the row it answers.

   REGISTERED under the `settings` prefix (design ⇄ impl seam 059/061, the Hide
   packet): the body names its parts, and `NODE` carries them onto the built
   board and into `nodes.json`. */

export const NODE = "settings";
export const FRAME = { width: 390, height: 3103 };
export const PROPS = {
  handle: { editor: "enum", options: ["rest", "changing", "failed", "taken"], default: "rest" },
  install: { editor: "enum", options: ["absent", "shown"], default: "absent" },
  forms: { editor: "enum", options: ["rest", "password-changing", "password", "email-changing", "email-confirming", "email"], default: "rest" },
  help: { editor: "enum", options: ["closed", "opinion", "reading"], default: "closed" },
  session: { editor: "enum", options: ["rest", "failed"], default: "rest" },
  unveil: { editor: "enum", options: ["rest", "failed"], default: "rest" },
  lock: { editor: "enum", options: ["issued", "refused"], default: "issued" },
  delete: { editor: "enum", options: ["open", "locked"], default: "open" },
};
export const VALS = `helpOpinionShown: this.props.help === "opinion" ? "block" : "none", helpReadingShown: this.props.help === "reading" ? "block" : "none", passwordRestShown: this.props.forms === "password" || this.props.forms === "password-changing" ? "none" : "block", passwordChangingShown: this.props.forms === "password-changing" ? "block" : "none", passwordFailedShown: this.props.forms === "password" ? "block" : "none", emailRestShown: ["email", "email-changing", "email-confirming"].includes(this.props.forms) ? "none" : "block", emailChangingShown: this.props.forms === "email-changing" ? "block" : "none", emailConfirmingShown: this.props.forms === "email-confirming" ? "block" : "none", emailFailedShown: this.props.forms === "email" ? "block" : "none", installShown: this.props.install === "shown" ? "block" : "none",handleRestShown: this.props.handle === "rest" ? "block" : "none", handleChangingShown: this.props.handle === "changing" ? "block" : "none", handleFailedShown: this.props.handle === "failed" ? "block" : "none", handleTakenShown: this.props.handle === "taken" ? "block" : "none", sessionRestShown: this.props.session === "failed" ? "none" : "block", sessionFailedShown: this.props.session === "failed" ? "block" : "none", unveilRestShown: this.props.unveil === "failed" ? "none" : "block", unveilFailedShown: this.props.unveil === "failed" ? "block" : "none", lockIssuedShown: this.props.lock === "refused" ? "none" : "block", lockRefusedShown: this.props.lock === "refused" ? "block" : "none", deleteOpacity: this.props.delete === "locked" ? "var(--state-disabled)" : "1", deleteLockedShown: this.props.delete === "locked" ? "block" : "none"`;

export function Screen() {
  return <SettingsBody handleChip formsChip helpChip answersChip keptPicks={KEPT_PICKS.length} install="{{installShown}}" />;
}
