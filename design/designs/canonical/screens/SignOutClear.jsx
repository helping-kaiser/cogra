/* SIGN OUT AND CLEAR THIS BROWSER? — the sign-out that asks before a backed
   key leaves the device (jakob 2026-12-09, hand test H2 (a)).

   WHEN IT ASKS. The `Don't remember this account on this device` opt-in
   clears the key with the session. Where this device holds the only copy of
   an unbacked key, `SignOutConfirm` asks. Where the key is backed, a
   recovery code brings it back, yet the reader who signs out still loses it
   here: to act with this account on this device again they need the code.
   So the Sign out row raises this dialog first, at every such sign-out,
   never only the first time.

   WHAT IT SAYS. What is cleared, in the switch's own words (`Your key, your
   draft, any kept picks and what you've seen…`, the line under the switch),
   with the picks spoken as `any opinions you kept pending`, as
   `SignOutConfirm`'s body speaks them; then what it costs: the recovery
   code. The `Didn't sign` rows go with the key and the body does not name
   them.

   WHAT IT OFFERS. Two answers, `Cancel` quiet on the left and `Sign out`
   filled on the right: signing out is what the reader asked for, and the
   code is the way back. The scrim and system Back take `Cancel`'s way.

   BEST EFFORT. `Sign out` ends the session and clears the device whatever
   the server answers, and with no answer at all, as `Erase them and sign
   out` does (jakob 2026-12-08): no failure line, no `Retry`. Past 200ms the
   pressed answer reads `Signing out…` in its own place, the house's wait
   (`SignOutConfirm`'s `signing`).

   THE PAGE BENEATH is `SettingsBody` for this reader — a recovery code
   made, the switch on — scrolled to the row that was pressed, its header
   pinned. It is inactive under the scrim and wired on `Settings`.

   REGISTERED under the `settings` prefix, as `SignOutConfirm` and
   `EraseConfirm` are: the dialog is `dialog`, its answers `cancel` and
   `leave` (the Sign out row's own name, `settings.leaving.leave`). The
   `answer` chip draws the wait: `asking`, the default, keeps its names
   unkeyed; `signing` is a chip copy keyed by its value. */
export const NODE = "settings";
export const PROPS = { answer: { editor: "enum", options: ["asking", "signing"], default: "asking" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", signingShown: this.props.answer === "signing" ? "block" : "none"`;
const CLEAR_BODY = "Your key, your draft, any opinions you kept pending and what you've seen are cleared from this browser. To act with this account here again you'll need your recovery code.";
function ClearDialog({ leaveLabel = "Sign out" }) {
  return (
    <DialogSurface
      node="dialog"
      onScrimPress={() => {}}
      title="Sign out and clear this browser?"
      body={CLEAR_BODY}
      actions={
        <>
          <Button variant="text" node="cancel">Cancel</Button>
          <Button node="leave">{leaveLabel}</Button>
        </>
      }
    />
  );
}
export function Screen() {
  return (
    <>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column" }}>
          <SettingsBody backup="made" forget />
        </div>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, background: "var(--surface)" }}>
          <PageHeader title="Settings" backHref="/profile" backLabel="Back to your profile" />
        </div>
      </div>
      <div style={{ display: "{{askingShown}}" }}>
        <ClearDialog />
      </div>
      <div style={{ display: "{{signingShown}}" }} data-node-chip="answer" data-node-key="signing">
        <ClearDialog leaveLabel="Signing out…" />
      </div>
    </>
  );
}
