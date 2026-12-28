/* THE FROZEN ACCOUNT — what a frozen account's holder sees, signed in (the
   launch round; jakob 2026-12-07, Zk1 to Zk5 "all frozen account questions as
   you recommended"; "Yes, take C" for the two kinds; the words jakob
   2026-12-21, points 1 and 17).

   ONE SCREEN, NOTHING ELSE. A freeze is the operator's, set and cleared by
   hand, and it deletes nothing. The holder signs in as always; with the
   right password the app shows this screen and only this screen: the frozen
   line, the key step, `Sign out`. No feed, no bottom bar, no tabs, no
   header, no `Delete account` (ending an account is the operator's). A
   device signed in when the freeze lands falls straight here at its next
   request. Others see no change and no mark.

   THE LINE IS THE SCREEN'S WHOLE STATEMENT, so it stands where a title
   would and there is no title: `This account is frozen. Write to
   contact@cogra.me.` A freeze is support's matter, so the address is the
   contact mailbox (jakob 2026-12-21, point 1: "the freeze itself is to be
   handeled with support"). The address never breaks across lines.

   THE KEY STEP STANDS UNDER IT (`KeyStep`, the step of the sign-out and the
   deletion). A freeze that is not a legal hold shows the key, a freeze for
   being under 18 or under the house rules included: the key is the
   person's, and a freeze is never lifted to hand it over, so it is shown
   here. Its lead is the frozen screen's own blessed sentence (point 17):
   `Your key is yours to keep. Copy it before you go.` The `gate` chip draws
   its drawn forms: `open`, the key shown (a browser that keeps the
   seed, or Android after the phone's own unlock), and `code`, a browser
   whose seed is sealed behind its backup, `YourKeyGate`'s field and
   `Show my key` in the step's place. `cancelled` is Android after the
   phone's own unlock was cancelled: the lead over `Show my key`, which asks
   for the unlock again (jakob 2026-12-21, K6), outlined, so `Sign out` stays
   the one filled button (jakob 2026-12-21, G3); the step stands so in all
   four of its places, drawn here once. `no-backup` is `code` after the press
   found no backup on the server: the code kept, `YourKeyGate`'s line between
   the field and `Show my key`. `fault` is a kept key that could not be read:
   `YourKey`'s line under the lead (jakob 2026-12-23, answers 137, 2 and 3).
   `Sign out` waits on neither.

   A DEVICE THAT HOLDS NO KEY HAS NO KEY STEP (jakob 2026-12-28, answers 142,
   C): one line stands in its place and nothing else, no pointer and no
   restore, since a frozen holder can reach neither. `no-key` is a browser's
   line, `YourKey`'s own words; `no-key-phone` is the phone's. A resting fact
   and no failed read, so it is quiet. `Sign out` stands as ever.

   `SIGN OUT` is the screen's one commitment, filled, and it signs out as
   Settings' row does: the dialog for a key without a backup with its key
   step (Zk5), the clearing dialog for a backed key, or no dialog at all.

   THE SCREEN FOLLOWS THE ACCOUNT. When the operator turns the freeze into a
   legal hold the screen simply becomes `AccountFrozenHold`; when the freeze
   ends the app opens as it would (point 17). The legal-hold screen is its
   own board, without the key step.

   REGISTERED under the `frozen` prefix, a name of the product's word; the
   implementation loop has no schema name for the freeze's kind yet (seam
   612, 614): `line`, the step `export` (its `gate` = `code`,
   `no-backup`, `cancelled` and `fault` copies keyed by those values), `keyAbsent` in its place, the commitment `leave`. */
export const NODE = "frozen";
export const PROPS = { gate: { editor: "enum", options: ["open", "code", "no-backup", "cancelled", "fault", "no-key", "no-key-phone"], default: "open" } };
export const VALS = `openShown: this.props.gate === "open" ? "block" : "none", codeShown: this.props.gate === "code" ? "block" : "none", noBackupShown: this.props.gate === "no-backup" ? "block" : "none", cancelledShown: this.props.gate === "cancelled" ? "block" : "none", faultShown: this.props.gate === "fault" ? "block" : "none", noKeyShown: this.props.gate === "no-key" ? "block" : "none", noKeyPhoneShown: this.props.gate === "no-key-phone" ? "block" : "none"`;
export function Screen() {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "32px 24px", overflow: "hidden" }}>
      <FrozenLine />
      <div style={{ marginTop: 32, display: "{{openShown}}" }}>
        <KeyStep />
      </div>
      <div style={{ marginTop: 32, display: "{{codeShown}}" }} data-node-chip="gate" data-node-key="code">
        <KeyStep gate="code" id="frozen-gate" />
      </div>
      <div style={{ marginTop: 32, display: "{{noBackupShown}}" }} data-node-chip="gate" data-node-key="no-backup">
        <KeyStep gate="no-backup" id="frozen-no-backup" />
      </div>
      <div style={{ marginTop: 32, display: "{{cancelledShown}}" }} data-node-chip="gate" data-node-key="cancelled">
        <KeyStep gate="cancelled" id="frozen-cancelled" />
      </div>
      <div style={{ marginTop: 32, display: "{{faultShown}}" }} data-node-chip="gate" data-node-key="fault">
        <KeyStep gate="fault" id="frozen-fault" />
      </div>
      {[["no-key", "noKeyShown", "This browser no longer holds your key."], ["no-key-phone", "noKeyPhoneShown", "This phone doesn't hold your key."]].map(([value, hole, line]) => (
        <div key={value} style={{ marginTop: 32, display: `{{${hole}}}` }} data-node-chip="gate" data-node-key={value}>
          <p style={{ margin: 0, ...KEY_STEP_TEXT("body-medium"), color: "var(--text-secondary)" }} data-node="keyAbsent">
            {line}
          </p>
        </div>
      ))}
      <div style={{ marginTop: 32 }}>
        <Button style={{ width: "100%" }} node="leave">Sign out</Button>
      </div>
    </div>
  );
}
