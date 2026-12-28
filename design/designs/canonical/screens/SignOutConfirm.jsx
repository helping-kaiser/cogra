/* SIGN OUT WITHOUT A BACKUP? — a sign-out that asks first (the
   key-loss round; readme §11, Dialogs — the undo-vs-confirm rule).

   WHEN IT ASKS. Signing out is an auth act, not an identity act: the key
   stays on the device (auth.md, Sessions), so an ordinary sign-out asks
   nothing. The exception is the `Don't remember this account on this device`
   opt-in, made for shared and public devices, which clears the key with the
   session. With a recovery code a restore gives the key back, so this
   dialog does not ask; `SignOutClear` asks instead, every time, saying the
   code is the way back (jakob 2026-12-09). Without one, this device holds the only
   copy of the key, and clearing it is irreversible — the rule's
   think-twice case, so the Sign out row raises this dialog instead of
   signing out.

   WHAT IT SAYS, AND WHAT IT OFFERS. It names three things the opt-in
   would clear — the key, the draft, and any picks kept pending (jakob's
   ruling on the review) — because a reader deciding what to lose must see
   what they expect to keep. The `Didn't sign` rows go with the key and
   the body does not name them (jakob 2026-12-10: "this is not info a
   user expects to stay"). None is erased by default: signing out leaves them
   on this device, sealed with the key — unusable by
   anyone until this account signs in here again, online, with its current
   credentials. That is the same fate the key meets when the session is ended
   from somewhere else (below), so the two paths never disagree about what
   happens to it. The erase stays one press away, because the opt-in exists
   for the shared device, and a shared device needs a clean exit; it ends
   the session on the device whatever the server answers, and with no
   answer at all, so its press never meets a failure line (jakob
   2026-12-08). The `Didn't sign` rows follow the key, unnamed in the body:
   sealed with it and back at the next sign-in here, erased with it (jakob
   2026-12-09). And the way
   out of the dilemma leads: `Make a recovery code`, the safe answer, filled.

   THE KEY STANDS ABOVE THE ANSWERS (the launch round; jakob 2026-12-07,
   point 3: "still missing my choice of showing the user the key he is about
   to loose"; jakob 2026-12-21, point 18 (a)). The dialog carries the key
   step (`KeyStep`, the deletion's and the frozen screen's step too) between
   its body and its answers, so the key is in view before any answer is
   pressed: its lead, then the key in `YourKey`'s two encodings with their
   copies. It never blocks: the three answers stay as they were, and
   `Make a recovery code` still leads. The key here is always this device's
   only copy of an unbacked key, so the browser asks nothing before showing
   it and the phone asks its own unlock (`YourKey`'s gates). The step is
   `export` under the dialog, one copy per `answer` value like every part of
   it.

   THE REMOTE PATH HAS NO MOMENT TO ASK, AND NEVER ERASES (jakob 2026-12-03,
   "1. as rec."; auth.md, Sign-out). A session ended from elsewhere —
   `Sign out everywhere else` on another device, a session revoked there, a
   password changed or reset, a reused token caught, an expired session — on
   an account set to forget this device keeps its key, backed or not, and any
   picks kept pending: an unbacked key sealed exactly as above; a backed key
   on the web, which no lock can seal, kept in place and refused until this
   account signs in here again. The reader's own sign-out clears as above. An
   invalidation ends the session; it is not a remote wipe.

   THE PAGE BENEATH is `SettingsBody` for this reader — no backup, the switch
   on — scrolled to the row that was pressed, its header pinned the way a
   settings page pins it. It is inactive under the scrim and wired on
   `Settings`.

   REGISTERED under the `settings` prefix (design ⇄ impl seam 082, the
   settings packet): a dialog belongs to the surface it is raised over, so the
   page beneath keeps its `Settings` names and the dialog is `dialog`, its
   three answers `recovery`, `lock` and `erase`. The pinned header drawn over
   the scrolled page stays unnamed: the body's own `header` already carries
   the name.

   THE `answer` CHIP (round 83, part c; seam 564, 4) draws the dialog's
   three failure lines (`SignOutConfirm.md`), the confirms' shape
   (`RemoveConfirm`'s and `FeedReportConfirm`'s `answer`): the dialog stays
   up with its three answers and the line stands in it, the master's
   `line` slot between the body and the answers. `failed`, no answer, `That
   didn't send. Try again.`; `refused`, an answered refusal, `That didn't go
   through. Try again.` — each with the pressed answer reading `Retry`,
   drawn on `Sign out, keep them locked`, the one answer they belong to; `limited`, the device lock not
   issued, `Limit reached for now. Try again in a little while.`, the lock
   answer keeping its word. `asking`, the default, is the dialog as it
   always stood and keeps its names unkeyed; each failure is a chip copy,
   its line `dialog.line`. `signing` (round 83, part g; jakob 2026-12-04,
   question 12) is the wait while the lock is taken: the pressed answer
   reads `Signing out…` in its own place, the Settings row's word for the
   same act (`Settings.md`), drawn on `Sign out, keep them locked` as the
   failures draw their `Retry`; no line stands.

   THE `gate` CHIP DRAWS THE STEP'S FAILED READ, as `AccountFrozen`'s draws
   the step's forms: `open`, the key shown, and `fault`, a kept key that could
   not be read, `YourKey`'s line under the step's lead (`SignOutConfirm.md:67`).
   None of the three answers waits on it. In `fault` the body drops its first
   sentence, the only copy's, since the line under the step says otherwise
   (jakob 2026-12-23, answers 137, 1). */
export const NODE = "settings";
const SIGN_OUT_ONLY_COPY = "This browser holds the only copy of your key. ";
const SIGN_OUT_BODY = `${SIGN_OUT_ONLY_COPY}Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back.`;
export const PROPS = { answer: { editor: "enum", options: ["asking", "signing", "failed", "refused", "limited"], default: "asking" }, gate: { editor: "enum", options: ["open", "fault"], default: "open" } };
export const VALS = `askingShown: this.props.answer === "asking" ? "block" : "none", signingShown: this.props.answer === "signing" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none", limitedShown: this.props.answer === "limited" ? "block" : "none", openShown: this.props.gate === "open" ? "block" : "none", faultShown: this.props.gate === "fault" ? "block" : "none", signOutBody: this.props.gate === "fault" ? ${JSON.stringify(SIGN_OUT_BODY.slice(SIGN_OUT_ONLY_COPY.length))} : ${JSON.stringify(SIGN_OUT_BODY)}`;
function SignOutDialog({ line, lockLabel = "Sign out, keep them locked" }) {
  return (
    <DialogSurface
      node="dialog"
      onScrimPress={() => {}}
      title="Sign out without a backup?"
      body="{{signOutBody}}"
      step={
        <>
          <div style={{ display: "{{openShown}}" }}>
            <KeyStep />
          </div>
          <div style={{ display: "{{faultShown}}" }} data-node-chip="gate" data-node-key="fault">
            <KeyStep gate="fault" id="sign-out-fault" />
          </div>
        </>
      }
      line={line}
      actions={
        <>
          <Button node="recovery">Make a recovery code</Button>
          <Button variant="text" node="lock">{lockLabel}</Button>
          <Button variant="text" node="erase">Erase them and sign out</Button>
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
          <SettingsBody backup="none" forget />
        </div>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, background: "var(--surface)" }}>
          <PageHeader title="Settings" backHref="/profile" backLabel="Back to your profile" />
        </div>
      </div>
      <div style={{ display: "{{askingShown}}" }}>
        <SignOutDialog />
      </div>
      <div style={{ display: "{{signingShown}}" }} data-node-chip="answer" data-node-key="signing">
        <SignOutDialog lockLabel="Signing out…" />
      </div>
      <div style={{ display: "{{failedShown}}" }} data-node-chip="answer" data-node-key="failed">
        <SignOutDialog line="That didn't send. Try again." lockLabel="Retry" />
      </div>
      <div style={{ display: "{{refusedShown}}" }} data-node-chip="answer" data-node-key="refused">
        <SignOutDialog line="That didn't go through. Try again." lockLabel="Retry" />
      </div>
      <div style={{ display: "{{limitedShown}}" }} data-node-chip="answer" data-node-key="limited">
        <SignOutDialog line="Limit reached for now. Try again in a little while." />
      </div>
    </>
  );
}
