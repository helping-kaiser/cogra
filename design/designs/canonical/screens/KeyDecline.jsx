/* Decline backup — what Not now actually costs (readme §13, entry). The
   dialog states the loss plainly and then states the two things that soften
   it: the sign-in survives, and a code can still be made later while the key
   exists. THE SAFE ACTION IS THE FILLED ONE, as on every think-twice dialog:
   Go back wears the filled button, and accepting the risk stays a text button
   the reader has to mean.

   THE SCRIM AND BACK TAKE THE SAFE ANSWER (the key-loss round): a press
   outside, or the system's Back, is Go back — nothing is made.

   ACCEPTING SAYS SO. The task card the reader came from completes and leaves
   the feed, so a silent close would read as nothing having happened; the
   snackbar names what did — `Key made — no backup yet. You can make a code in
   settings.` — which is also where `SettingsBackupNone` waits.

   THE PLATFORM NOUN IS THE `wording` CHIP (jakob 2026-10-05, E13), as on
   `KeyElsewhere` and `Restore`: the pledge says `on this browser` or `in this app`. The app renderings are blessed
   (jakob 2026-10-05; copy-voice, *The collected rulings' entry lines*).

   THE `answer` CHIP DRAWS THE TWO FAULT LINES (`KeyDecline.md`): with no
   answer, `That didn't send. Try again.` (`failed`); with an answered refusal,
   `That didn't go through. Try again.` (`refused`), in the dialog, the pair
   standing and `I accept the risk` reading `Retry`. Each value draws the
   dialog once, one shown at a time, as `FeedRemoveConfirm`'s `answer` does.

   REGISTERED under the `keyCeremony` prefix, as `KeyConfirm` (a dialog
   belongs to the surface it is raised over): `dialog`, with its `title`,
   `body` and `line`, and its two answers `back` (Go back) and `accept`
   (I accept the risk). The ceremony drawn beneath stays unnamed: it is wired
   on `KeyCeremony`. */
export const NODE = "keyCeremony";
export const PROPS = {
  wording: { editor: "enum", options: ["browser", "app"], default: "browser" },
  answer: { editor: "enum", options: ["asking", "failed", "refused"], default: "asking" },
};
export const VALS = `${KEY_PLEDGE_VALS}, askingShown: this.props.answer === "asking" ? "block" : "none", failedShown: this.props.answer === "failed" ? "block" : "none", refusedShown: this.props.answer === "refused" ? "block" : "none"`;

function DeclineDialog({ line }) {
  return (
    <DialogSurface
      node="dialog"
      onScrimPress={() => {}}
      title="Continue without a backup?"
      body="Without a recovery code, losing this device means losing your key. Your sign-in survives, but no one — including CoGra — can bring the key back. You can still create a code later, from settings, while the key exists."
      line={line}
      actions={
        <>
          <Button variant="text" node="accept">{line === undefined ? "I accept the risk" : "Retry"}</Button>
          <Button node="back">Go back</Button>
        </>
      }
    />
  );
}

export function Screen() {
  return (
    <>
      <KeyPledge />
      <div style={{ display: "{{askingShown}}" }} data-node-chip="answer" data-node-key="asking">
        <DeclineDialog />
      </div>
      <div style={{ display: "{{failedShown}}" }} data-node-chip="answer" data-node-key="failed">
        <DeclineDialog line="That didn't send. Try again." />
      </div>
      <div style={{ display: "{{refusedShown}}" }} data-node-chip="answer" data-node-key="refused">
        <DeclineDialog line="That didn't go through. Try again." />
      </div>
    </>
  );
}
