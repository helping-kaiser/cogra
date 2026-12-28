/* DELETE ACCOUNT — the explain-and-request screen (readme §13, the
   account-deletion round; jakob's rulings 2026-09-11, and the mechanics in
   `docs/instances/erasure.md` §2 and §5).

   THE TASK-FLOW COLUMN, which is `Restore`'s and the three credential screens':
   heading, the consequence, the one choice, one commitment, the thing to know
   last. No bottom bar — this is a task the reader leaves — and the back arrow
   goes where they came from.

   WHAT GOES AND WHAT STAYS ARE DRAWN AS A PAIR, because the second half is the
   half a reader cannot guess and the half this product owes them. Deleting an
   account here does not unmake a record: the husk keeps authoring everything it
   authored (`erasure.md` §3), and a screen that only listed what disappears
   would let a reader press the commitment believing their comments would leave
   other people's threads. The pair is `ChangeEmailConfirm`'s inset, for the
   reason that board reached for it — two readings a reader has to hold at once,
   aligned so neither can be missed.

   THE CONTENT SWEEP IS AN OPT-IN AND IT IS A CHECKBOX, NOT A SWITCH. `erasure.md`
   §2 makes identity-level the default and content-level the choice, and the
   system's own distinction settles the control: a switch takes effect the moment
   it is pressed, and nothing here takes effect until the emailed link is opened.
   This is a form, so it takes the form control. Off is the drawn state because
   off is the default, and the default is the ruling.

   NO TYPED CONFIRMATION, NO PASSWORD, NO "ARE YOU SURE". The friction this act
   gets is the one `erasure.md` §5 specifies: a link sent to the account's own
   address, which is also the check against a compromised session — the thing a
   typed handle cannot do. Adding a second ceremony on top would be theatre, and
   theatre here reads as the product trying to talk the reader out of it.

   THE COMMITMENT SAYS WHAT THE PRESS DOES. `Send the confirmation link` — the
   register's own rule, and `Reset`'s `Send reset link` is the same sentence for
   the same mechanism. `Delete my account` would be a lie about a button that
   sends an email.

   AN APPLICANT'S DELETION IS IMMEDIATE (jakob 2026-10-02). The seven days
   protect landed records, and before approval nothing has landed: an
   applicant's confirmed deletion runs at once, with no grace and no pending
   state, and the in-app confirm suffices — no emailed link gates it.

   THE READER CHIP DRAWS IT AS THIS BOARD'S CASE (jakob 2026-10-02), not a
   board of its own. The body says what happens and why — `Nothing has landed
   yet — deleting removes your application and your account right away.` — and
   the one commitment deletes at once, landing the reader, signed out, on the
   bare borrowed view, where one snackbar answers: `Your account is deleted.`
   (jakob 2026-10-05). What goes and what stays, the content sweep and the
   link's note all speak of landed records and the mailed link, so the
   applicant's case draws none of them; the mail, the grace boards and
   `DeleteAccountConfirmed` stay the member's. Here `Delete my account` is the
   true sentence for the press.

   THE TWO BODIES KEY ON `User.deletionPath` (OS-15, seam 162 item 3; ER-G18),
   the one value the server computes, never on `application.*` fields. The
   chip's `member` value draws `BY_LINK` — a member, and an applicant whose
   Registration landed (item 69's husk path), for whom the member's body is
   just as true: they signed a Registration on the graph. Its `applicant`
   value draws `IMMEDIATE`, an applicant whose Registration was never sent, funded or not.
   `LOCKED` opens neither body: the settings row answers its own snackbar.

   THE KEY STEP STANDS ABOVE THE COMMITMENT, on both paths (the launch
   round; jakob 2026-12-07, points 1 and 2: "we try our very best that the
   user does not loose his key when deleting the account"). `KeyStep`, the
   step the sign-out dialog and the frozen screen carry, shows the key this
   device holds, in `YourKey`'s two encodings with their copies, after the
   choice and before the press. It never blocks: the commitment acts as it
   reads whether or not the key was copied. The key is the person's; the
   deletion takes the account, and the step is there so the key leaves with
   them. Drawn once for both `reader` values, so it takes one unkeyed name,
   `export`. The page grows past the phone frame with it, so the board is
   drawn taller (`FRAME`, `History`'s precedent); the page scrolls (the
   sidecar's scroll line).

   ON A DEVICE THAT DOES NOT REMEMBER THE ACCOUNT the applicant's immediate
   deletion removes this device's copy of the key, so the step says so under
   its lead: `This device won't keep it.` (jakob 2026-12-21, K3). The
   `forget` chip is the don't-remember switch; its `on` draws the line with
   `reader` = `applicant` only, the one path that deletes at once.

   THE NOTE NAMES THE RECOVERY CODE ONLY WHERE ONE EXISTS. On the mail-link
   path the note ends `Your recovery code stops working once the account is
   gone.` (jakob 2026-12-21, K5) when the account has a recovery code, and
   never when it has none (jakob 2026-12-21, K5; Z2-1). The `backup` chip is
   that fact, named and valued as `ApplicantKeyElsewhere`'s: `made`, the
   default, the house's sample account with its code (Settings' `backup`
   default); `none` draws the note without the sentence. It draws with
   `reader` = `member` only; the sentence is no node of its own, so no path
   moves.

   REGISTERED under the `deleteAccount` prefix (design ⇄ impl seam 080, the
   deletion packet), the family's surface. The one commitment is drawn once
   per `reader` value, one shown at a time, so its two copies take one path,
   `commit`, keyed by the chip's value (the chip-drawn duplicate rule); what
   only the member's case draws is named once and unkeyed.

   THE `gate` CHIP DRAWS THE STEP'S OTHER FORMS: `code`, a browser whose seed is sealed behind its backup
   (`YourKeyGate`'s sentence, field and `Show my key` in the key's place;
   `DeleteAccount.md:57`), `cancelled`, Android after the phone's own unlock
   was cancelled (the lead over an outlined `Show my key`; `:65`), both
   as `AccountFrozen` draws them, and `fault`, a kept key that could not be
   read (`YourKey`'s line under the lead; `:75`). `no-backup` is `code` after
   the press found no backup on the server: the code kept, `YourKeyGate`'s
   line between the field and `Show my key` (`:75`). The commitment under the
   step waits on none of them. `code` presupposes a backup, so it is read
   with `backup` = `made`. */
export const NODE = "deleteAccount";
export const FRAME = { width: 390, height: 1240 };
export const PROPS = { reader: { editor: "enum", options: ["member", "applicant"], default: "member" }, forget: { editor: "enum", options: ["off", "on"], default: "off" }, backup: { editor: "enum", options: ["made", "none"], default: "made" }, gate: { editor: "enum", options: ["open", "code", "no-backup", "cancelled", "fault"], default: "open" } };
export const VALS = `deleteBody: this.props.reader === "applicant" ? "Nothing has landed yet — deleting removes your application and your account right away." : "This takes your name off CoGra. What you signed stays on the graph, because it is other people's record as much as yours — what goes is everything that says it was you.", memberShown: this.props.reader === "applicant" ? "none" : "block", applicantShown: this.props.reader === "applicant" ? "block" : "none", unkeptShown: this.props.reader === "applicant" && this.props.forget === "on" ? "block" : "none", recoveryShown: this.props.backup === "none" ? "none" : "inline", openShown: this.props.gate === "open" ? "block" : "none", codeShown: this.props.gate === "code" ? "block" : "none", noBackupShown: this.props.gate === "no-backup" ? "block" : "none", cancelledShown: this.props.gate === "cancelled" ? "block" : "none", faultShown: this.props.gate === "fault" ? "block" : "none"`;

const INSET = {
  marginTop: 24,
  display: "flex",
  flexDirection: "column",
  gap: "var(--space-2)",
  border: "1px solid var(--border-hairline)",
  borderRadius: "var(--radius-medium)",
  padding: "var(--space-3)",
};

const CAPTION = {
  fontSize: "var(--text-label-small)",
  lineHeight: "var(--text-label-small--line-height)",
  fontWeight: "var(--text-label-small--font-weight)",
  letterSpacing: "var(--text-label-small--letter-spacing, 0.5px)",
  color: "var(--text-secondary)",
};

const LINE = {
  margin: 0,
  fontSize: "var(--text-body-small)",
  fontWeight: "var(--text-body-small--font-weight)",
  lineHeight: "var(--text-body-small--line-height)",
  letterSpacing: "var(--text-body-small--letter-spacing)",
};

export function Screen() {
  return (
    <>
      <PageHeader backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <h1
          style={{
            margin: 0,
            fontSize: "var(--text-headline-small)",
            letterSpacing: "var(--text-headline-small--letter-spacing)",
            lineHeight: "var(--text-headline-small--line-height)",
            fontWeight: "var(--text-headline-small--font-weight)",
          }}
          data-node="title"
        >
          Delete account
        </h1>
        <p
          style={{
            margin: "8px 0 0",
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="body"
        >
          {"{{deleteBody}}"}
        </p>

        <div style={{ display: "{{memberShown}}" }}>
          <div style={INSET} data-node="goes">
            <span style={CAPTION} data-node="label">What goes</span>
            <p style={LINE}>Your profile — display name, bio and picture.</p>
            <p style={LINE}>The link between you and this account. Nothing left here points back to you.</p>
            <p style={LINE}>Your sessions, and what this account kept for you alone: saved items, hidden accounts, what you have read, your notifications.</p>
          </div>

          <div style={INSET} data-node="stays">
            <span style={CAPTION} data-node="label">What stays</span>
            <p style={LINE}>
              Everything you signed, and everything others signed about you. Your posts still route and
              still credit their author; what is removed leaves a mark saying so.
            </p>
          </div>

          <div style={{ marginTop: 24 }}>
            <Checkbox id="delete-content" label="Also remove what I posted" node="sweep" />
            <p style={{ ...LINE, marginTop: "var(--space-1)", paddingLeft: 30, color: "var(--text-secondary)" }} data-node="sweepHint">
              The words and pictures go out of your posts and comments, each leaving its mark.
            </p>
          </div>
        </div>

        <div style={{ marginTop: 24, display: "{{openShown}}" }}>
          <KeyStep unkept="{{unkeptShown}}" />
        </div>
        <div style={{ marginTop: 24, display: "{{codeShown}}" }} data-node-chip="gate" data-node-key="code">
          <KeyStep gate="code" id="delete-gate" unkept="{{unkeptShown}}" />
        </div>
        <div style={{ marginTop: 24, display: "{{noBackupShown}}" }} data-node-chip="gate" data-node-key="no-backup">
          <KeyStep gate="no-backup" id="delete-no-backup" unkept="{{unkeptShown}}" />
        </div>
        <div style={{ marginTop: 24, display: "{{cancelledShown}}" }} data-node-chip="gate" data-node-key="cancelled">
          <KeyStep gate="cancelled" id="delete-cancelled" unkept="{{unkeptShown}}" />
        </div>
        <div style={{ marginTop: 24, display: "{{faultShown}}" }} data-node-chip="gate" data-node-key="fault">
          <KeyStep gate="fault" id="delete-fault" unkept="{{unkeptShown}}" />
        </div>

        <div style={{ display: "{{memberShown}}" }}>
          <div style={{ marginTop: 24 }} data-node-chip="reader" data-node-key="member">
            <Button style={{ width: "100%" }} node="commit">Send the confirmation link</Button>
          </div>

          <div style={{ marginTop: 24 }}>
            <QuietNote node="note">
              Nothing is deleted until you open that link. After that it runs in seven days, and you can
              cancel from any device until it does.
              <span style={{ display: "{{recoveryShown}}" }}> Your recovery code stops working once the account is gone.</span>
            </QuietNote>
          </div>
        </div>

        <div style={{ marginTop: 24, display: "{{applicantShown}}" }} data-node-chip="reader" data-node-key="applicant">
          <Button style={{ width: "100%" }} node="commit">Delete my account</Button>
        </div>
      </div>
    </>
  );
}
