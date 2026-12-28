/* YOUR KEY, BEHIND ITS GATE — the browser's proof before the export (the
   key-loss round; auth.md, "Revealing or replacing key material"). Once a
   backup exists the browser wipes the raw seed and keeps only a key it cannot
   read out, so the export has to open the backup to show anything — and the
   current recovery code is what opens it.

   IT STANDS IN `SettingsBackup`'S COLUMN, and for `SettingsBackup`'s reason:
   the same secret asked for in the same words, a heading, one line saying
   why, the field, the commitment. Its heading is the row's and the export's
   own, `Your key`, because this is the export's first step rather than a
   screen of its own.

   THE OTHER PLATFORMS' GATES ARE NOT BOARDS. Android's proof is the phone's
   own unlock — a system prompt, cancelled by staying on the settings page,
   and warned about first on a phone with no screen lock (`NoScreenLock`). A
   browser that still keeps the seed (no backup yet) asks nothing, because a
   prompt there would prove nothing. A refused code wears `RestoreError`'s
   line in place; offline is `NetworkError`'s.

   REGISTERED under the `yourKey` prefix (round 28), `SettingsBackup`'s names
   for the same secret asked: `body`, the proof `current`, `commit`.

   NO BACKUP ON THE SERVER is the `fault` chip's `no-backup` (jakob
   2026-12-23, M14; `YourKeyGate.md:45`), `ChangeEmail`'s chip for a form's
   refused press: the field keeps what was typed and
   `There's no backup on the server to open.` stands above the live `Show my
   key`, on no field, registered `fault`, `SignInError`'s name for the line
   above a commit. */
export const NODE = "yourKey";
export const PROPS = { fault: { editor: "enum", options: ["none", "no-backup"], default: "none" } };
export const VALS = `restShown: this.props.fault === "none" ? "block" : "none", noBackupShown: this.props.fault === "no-backup" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <PageHeader title="Your key" backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <p
          style={{
            margin: 0,
            fontSize: "var(--text-body-medium)",
            fontWeight: "var(--text-body-medium--font-weight)",
            lineHeight: "var(--text-body-medium--line-height)",
            letterSpacing: "var(--text-body-medium--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="body"
        >
          On this browser your key is sealed inside its backup.
        </p>

        <div style={{ display: "{{restShown}}" }}>
          <div style={{ marginTop: 32 }}>
            <TextField
              id="your-key-gate-code"
              label="Current recovery code"
              mono
              enterKeyHint="go"
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
              value=""
              node="current"
            />
          </div>

          <div style={{ marginTop: 16 }}>
            <WaitingCommit id="your-key-gate" label="Show my key" reason="Waiting for your recovery code" node="commit" />
          </div>
        </div>

        <div style={{ display: "{{noBackupShown}}" }} data-node-chip="fault" data-node-key="no-backup">
          <div style={{ marginTop: 32 }}>
            <TextField
              id="your-key-gate-code-no-backup"
              label="Current recovery code"
              mono
              enterKeyHint="go"
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
              value="7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6G"
              node="current"
            />
          </div>

          <div style={{ marginTop: 16 }} data-node="fault">
            <TransportError message="There's no backup on the server to open." />
          </div>

          <div style={{ marginTop: 16 }}>
            <WaitingCommit id="your-key-gate-no-backup" label="Show my key" waiting={false} node="commit" />
          </div>
        </div>
      </div>
    </>
  );
}
