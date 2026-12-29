/* MAKE A RECOVERY CODE — the backup made late, for a reader who declined it
   at the ceremony (the key-loss round; auth.md, "declining is not final").
   Reached from the settings page's Recovery code row, which reads
   `Not made yet` for this reader.

   IT IS ITS OWN SCREEN BECAUSE IT IS A DIFFERENT ACT. Replacing a code
   destroys a backup and mails a notice; this destroys nothing and mails
   nothing — there is no old code to keep working and none to ask for. So it
   takes `SettingsBackup`'s column and none of its proof: heading, the
   consequence, the commitment, the thing to know last.

   THE CONSEQUENCE IS `KeyDecline`'S, word for word, because it is the same
   fact read from the other side: the dialog said what going without costs,
   and this screen is where that cost stops. The commitment is the ceremony's
   own `Create my recovery code`, leading to the ceremony's own code screen,
   trap and all.

   NO FIELD. While no backup exists the browser still keeps the seed beside
   the key (web.md), so enabling is one step — seal, upload, wipe — and there
   is no current code to prove. ON ANDROID the commitment raises the phone's
   own unlock, as every act that shows a secret does, a cancelled prompt
   leaves the screen as it was, and a phone with no screen lock is warned
   first (`NoScreenLock`).

   THE `keyIs` CHIP DRAWS THE KEY NOT HERE (jakob 2026-12-28, answers 142, D).
   `elsewhere`: the key is on another device and the account has no backup, so
   the no-backup notice (`KeyElsewhereNoBackup`'s sentence whole, no `Restore
   the key`) leads, `SettingsBackupKeyAbsent`'s place and corner, over the
   heading alone: the consequence, the commitment and the note are all about a
   key this device holds. `gone`: the account can never sign again, so the
   standing card's title and sentences stand with no "?" and no heading under
   them. The back arrow is the way out of both.

   THE `load` CHIP IS THE READ BEFORE ANY OF THAT (jakob 2026-12-29, answers
   147, point 6): on a device without the key the page cannot tell which of its
   faces is due until the server says whether a backup exists. `loading` is
   that read past 200ms; `failed` is it not answering, the whole-surface fault
   line over an outlined `Retry` (`PostUnreachable`'s place and gap). Neither
   guesses, so nothing else of the page stands. Named `loading`, `fault` and
   its `retry`.

   REGISTERED under the `settingsBackup` prefix (round 28): `title`, `body`,
   the ceremony's own commitment `create` (`KeyCeremony`'s name for the same
   words) and the thing to know last `note`. */
export const NODE = "settingsBackup";
export const PROPS = { keyIs: { editor: "enum", options: ["here", "elsewhere", "gone"], default: "here" }, load: { editor: "enum", options: ["loaded", "loading", "failed"], default: "loaded" } };
export const VALS = `hereShown: this.props.load !== "loaded" || this.props.keyIs === "elsewhere" || this.props.keyIs === "gone" ? "none" : "contents", headingShown: this.props.load !== "loaded" || this.props.keyIs === "gone" ? "none" : "contents", elsewhereShown: this.props.load === "loaded" && this.props.keyIs === "elsewhere" ? "block" : "none", goneShown: this.props.load === "loaded" && this.props.keyIs === "gone" ? "block" : "none", loadingShown: this.props.load === "loading" ? "block" : "none", failedShown: this.props.load === "failed" ? "block" : "none"`;
export function Screen() {
  return (
    <>
      <PageHeader backHref="/settings" backLabel="Back to settings" node="header" />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 24px 32px", overflow: "hidden" }}>
        <div style={{ display: "{{loadingShown}}", paddingTop: "var(--space-2)" }} data-node-chip="load" data-node-key="loading">
          <div data-node="loading">
            <LoadingState />
          </div>
        </div>
        <div style={{ display: "{{failedShown}}", paddingTop: "var(--space-2)" }} data-node-chip="load" data-node-key="failed">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "var(--space-3)" }} data-node="fault">
            <TransportError message="Can't reach the server — your recovery code can't load right now." />
            <Button variant="outline" size="sm" selfStart node="retry">
              Retry
            </Button>
          </div>
        </div>
        <div style={{ display: "{{elsewhereShown}}", marginBottom: 24 }} data-node-chip="keyIs" data-node-key="elsewhere">
          <NoticePanel title="Your key isn't on this browser" helpLabel="Your key" corner="large" node="notice">
            <NoticeLine node="body">This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending.</NoticeLine>
          </NoticePanel>
        </div>
        <div style={{ display: "{{goneShown}}" }} data-node-chip="keyIs" data-node-key="gone">
          <NoticePanel title="This account can't sign anymore" corner="large" node="notice">
            <NoticeLine node="body">Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account.</NoticeLine>
          </NoticePanel>
        </div>

        <div style={{ display: "{{headingShown}}" }}>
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
          Make a recovery code
        </h1>
        </div>
        <div style={{ display: "{{hereShown}}" }}>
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
          Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one —
          including CoGra — can bring the key back.
        </p>

        <div style={{ marginTop: 32 }}>
          <Button style={{ width: "100%" }} node="create">Create my recovery code</Button>
        </div>

        <p
          style={{
            margin: "24px 0 0",
            fontSize: "var(--text-body-small)",
            fontWeight: "var(--text-body-small--font-weight)",
            lineHeight: "var(--text-body-small--line-height)",
            letterSpacing: "var(--text-body-small--letter-spacing)",
            color: "var(--text-secondary)",
          }}
          data-node="note"
        >
          The code is shown once and never stored. Have somewhere to write it down before you go on.
        </p>
        </div>
      </div>
    </>
  );
}
