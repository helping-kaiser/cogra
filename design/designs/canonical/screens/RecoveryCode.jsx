/* Recovery code — the key ceremony's write-it-down step (readme §13,
   entry): reached from KeyConfirm's "Show my code". No back affordance by
   design (RecoveryCode.prompt.md) — the empty PageHeader keeps the header
   band's height without offering a way out; the typed-back confirmation is
   the only exit, save the browser's second back on the web, whose leaving
   makes nothing (jakob 2026-12-09, hand test H9).

   ANDROID'S BACK IS ANSWERED, NOT SWALLOWED SILENTLY (the key-loss round): a
   snackbar says what the way out is — `Type the code back to finish` — and
   the screen stays. A tab closed or an app killed here is not a way out
   either: nothing this screen would make exists until the code confirms
   (`KeyCeremony`'s mint moment; on a re-key, the new backup uploads only
   then, so the old code keeps working until the new one is confirmed).

   IT RETURNS WHERE IT WAS OPENED FROM. The ceremony's code goes back to the
   feed it began on; a code made or replaced from settings goes back to
   `Settings`, whose snackbar confirms it — `Your key is backed up with the
   new code.` — because the screen that asked for it has done its job.

   NO `FLAG_SECURE` HERE, DELIBERATELY (jakob, the key-loss round, overruling
   the audit). The key EXPORT keeps it (`YourKey`, per auth.md): that window
   shows the key itself. This one shows a code a reader is meant to take away,
   and readers new to keys will take it away as a screenshot — a black
   screenshot would punish exactly them, on the one screen where losing what
   they took means losing the key. Storing the code in a screenshot is not
   recommended; blocking it is not how this screen says so. The asymmetry is
   the ruling — not a gap for a later pass to close.

   REGISTERED under the `recoveryCode` prefix (round 28, seam 254 A1), with
   `RecoveryCodeMismatch`: the empty band `header`, `title`, and the card
   `code`, holding the master's parts — the code's `value`, the `explainer`,
   `copy`, the confirm field `confirm` and `done`.

   THE `state` CHIP (round 83, part c; seam 564, 6) draws the screen's
   answers in `RecoveryCode.md`'s words, the default `rest` the screen as it
   always stood. `copied`: the browser's `Code copied` under Copy, the
   master's `copied`; `copy-failed`: the refused copy's line in the same
   place. `failed` and `refused`: the code typed back and `I've written it
   down` pressed, the press's line above it, `That didn't send. Try again.`
   or `That didn't go through. Try again.`, the master's `fault`, the
   button staying the retry. `back`: a press of Back answered by the
   snackbar `Type the code back to finish`, 16px off the foot of a page
   with no bar (`SettingsUnhidden`'s), the screen staying — the page's
   `snackbar`. Each answer of the card is a chip copy of `code`, keyed by
   its value; `rest` keeps the names unkeyed.

   `limited` (jakob 2026-12-16, point 28; his "Yes, refuse" to the
   implementation loop the same day): a code replaced from settings whose
   new backup the server refuses with `RATE_LIMITED`, the sixth replacement
   within the hour, reads the not-a-retry line `Limit reached for now. Try
   again in a little while.` in the fault's place, never the generic `That
   didn't go through. Try again.`; the old backup stands, the code stays on
   screen and `I've written it down` stays. */
export const NODE = "recoveryCode";
export const PROPS = { state: { editor: "enum", options: ["rest", "copied", "copy-failed", "failed", "refused", "limited", "back"], default: "rest" } };
export const VALS = `restShown: ["rest", "back"].includes(this.props.state) ? "block" : "none", copiedShown: this.props.state === "copied" ? "block" : "none", copyFailedShown: this.props.state === "copy-failed" ? "block" : "none", failedShown: this.props.state === "failed" ? "block" : "none", refusedShown: this.props.state === "refused" ? "block" : "none", limitedShown: this.props.state === "limited" ? "block" : "none", backShown: this.props.state === "back" ? "contents" : "none"`;
const RECOVERY_CODE_FIXTURE = "7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6C";
const RECOVERY_CODE_EXPLAINER = "This is the only way to restore your key. It is shown once and never stored — keep it offline, written down, somewhere safe.";
export function Screen() {
  return (
    <>
      <PageHeader node="header" />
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
          Your recovery code
        </h1>

        <div style={{ marginTop: 24 }}>
          <div style={{ display: "{{restShown}}" }}>
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} node="code" />
            </Card>
          </div>
          <div style={{ display: "{{copiedShown}}" }} data-node-chip="state" data-node-key="copied">
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} defaultCopy="copied" node="code" />
            </Card>
          </div>
          <div style={{ display: "{{copyFailedShown}}" }} data-node-chip="state" data-node-key="copy-failed">
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} defaultCopy="failed" node="code" />
            </Card>
          </div>
          <div style={{ display: "{{failedShown}}" }} data-node-chip="state" data-node-key="failed">
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} defaultTypedBack={RECOVERY_CODE_FIXTURE} fault="That didn't send. Try again." node="code" />
            </Card>
          </div>
          <div style={{ display: "{{refusedShown}}" }} data-node-chip="state" data-node-key="refused">
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} defaultTypedBack={RECOVERY_CODE_FIXTURE} fault="That didn't go through. Try again." node="code" />
            </Card>
          </div>
          <div style={{ display: "{{limitedShown}}" }} data-node-chip="state" data-node-key="limited">
            <Card node="code">
              <RecoveryCode code={RECOVERY_CODE_FIXTURE} explainer={RECOVERY_CODE_EXPLAINER} defaultTypedBack={RECOVERY_CODE_FIXTURE} fault="Limit reached for now. Try again in a little while." node="code" />
            </Card>
          </div>
        </div>
      </div>
      <span style={{ display: "{{backShown}}" }}>
        <Snackbar message="Type the code back to finish" offset={16} node="snackbar" />
      </span>
    </>
  );
}
