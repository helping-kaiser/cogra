/* DELETE ACCOUNT · DURING THE GRACE — what the settings row opens once the
   deletion is confirmed (jakob 2026-10-01, audit K3.22; mechanics in
   `docs/instances/erasure.md` §5 step 3).

   THE ROW'S SCREEN IS WHERE CANCELLING IS DONE ON PURPOSE. The band offers
   `Cancel` in passing on every surface; a reader who goes to settings to undo
   the deletion should find the same act where they looked for it, with the
   deadline said in full. So the page is `DeleteAccount`'s column with its
   request spent: the heading is the row's, the paragraph is the deadline and
   what holds until it, and the one commitment is `Cancel`, the band's word for
   the same act.

   THE BAND STEPS ASIDE ON THIS ONE PAGE. It rides every logged-in surface
   to put the deletion in front of the reader; here the page itself is the
   deletion's, and a band above it would say the paragraph twice and offer the
   button twice.

   CANCELLING ASKS NOTHING. It returns to settings with the canceled
   snackbar (`DeleteAccountCanceled`'s words), the band gone and the row back
   to `Delete account`. Nothing had been deleted, so nothing is restored.

   THE KEY SHOWS HERE TOO (the launch round; jakob 2026-12-07, point 2: the
   key is shown "on the seven day path", its waiting screens, not only by a
   door). `KeyStep` stands between the deadline and `Cancel`, as it stands
   above the request's commitment: the key this device holds, in `YourKey`'s
   two encodings with their copies. The band and the settings row carry
   nothing new (jakob 2026-12-21, point 19); this page is where the key is.

   REGISTERED under the `deleteAccount` prefix (design ⇄ impl seam 080, the
   deletion packet), named as the request screen names its column.

   THE `gate` CHIP DRAWS THE STEP'S OTHER FORMS: `code`, a browser whose seed is sealed behind its backup
   (`YourKeyGate`'s sentence, field and `Show my key` in the key's place;
   `DeleteAccountPending.md:25`), `cancelled`, Android after the phone's own
   unlock was cancelled (the lead over an outlined `Show my key`; `:31`),
   both as `AccountFrozen` draws them, and `fault`, a kept key that could not
   be read (`YourKey`'s line under the lead; `:39`). `no-backup` is `code`
   after the press found no backup on the server: the code kept,
   `YourKeyGate`'s line between the field and `Show my key` (`:39`). `Cancel`
   under the step waits on none of them. */
export const NODE = "deleteAccount";
export const PROPS = { gate: { editor: "enum", options: ["open", "code", "no-backup", "cancelled", "fault"], default: "open" } };
export const VALS = `openShown: this.props.gate === "open" ? "block" : "none", codeShown: this.props.gate === "code" ? "block" : "none", noBackupShown: this.props.gate === "no-backup" ? "block" : "none", cancelledShown: this.props.gate === "cancelled" ? "block" : "none", faultShown: this.props.gate === "fault" ? "block" : "none"`;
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
          Your account is deleted in 6 days, on 08.10.2026. Until then nothing changes, and you can cancel from any device.
        </p>

        <div style={{ marginTop: 24, display: "{{openShown}}" }}>
          <KeyStep />
        </div>
        <div style={{ marginTop: 24, display: "{{codeShown}}" }} data-node-chip="gate" data-node-key="code">
          <KeyStep gate="code" id="pending-gate" />
        </div>
        <div style={{ marginTop: 24, display: "{{noBackupShown}}" }} data-node-chip="gate" data-node-key="no-backup">
          <KeyStep gate="no-backup" id="pending-no-backup" />
        </div>
        <div style={{ marginTop: 24, display: "{{cancelledShown}}" }} data-node-chip="gate" data-node-key="cancelled">
          <KeyStep gate="cancelled" id="pending-cancelled" />
        </div>
        <div style={{ marginTop: 24, display: "{{faultShown}}" }} data-node-chip="gate" data-node-key="fault">
          <KeyStep gate="fault" id="pending-fault" />
        </div>

        <div style={{ marginTop: 24 }}>
          <Button style={{ width: "100%" }} node="cancel">Cancel</Button>
        </div>
      </div>
    </>
  );
}
