/* Restore — brings a signing key onto a device that doesn't have it
   (readme §13, entry): reached from KeyElsewhere and every key-absent state
   that offers the restore — the composer's seal, the pad, the backup settings
   and Your key.

   THE CODE IS READ THE WAY EVERY CODE INPUT READS IT (auth.md, "Blob
   format"; `readRecoveryCode`, the `RecoveryCode` master's fold): case,
   dashes and spaces never matter, and `I`, `L`, `O` are read as `1`, `1`,
   `0`. What survives the fold is checked on the press.

   TWO REFUSALS, BECAUSE A READER CAN ACT ON ONE (the key-loss round). A code
   of the wrong length after the fold is a shape the reader can fix, so it is
   named — `RestoreLength`, `A recovery code is 26 characters.` Every other
   failure is one line, `RestoreError`'s, since telling a wrong character from
   a wrong backup would help nobody but a guesser. Offline is `NetworkError`'s:
   the restore fetches the backup before it can open it.

   SUCCESS SAYS SO, AND WHAT OPENED IT CHANGES WITH IT. The reader returns
   where restore began, with the snackbar `Your key is on this browser now.`
   (`…in this app now.` in the app) — and the key-absent state that sent them
   is gone: the settings row that opened restore re-renders as its key-present
   board (`SettingsBackup`, `YourKey`), the feed's task card leaves, and a
   draft that waited on the key goes on to be signed. Picks kept pending do
   not sign on their own: with any waiting, success opens the kept picks'
   review (`KeptPicksReview`) under the same snackbar, and they sign together
   from its seal, one batch the reader has looked over.

   THE `lock` CHIP'S `refused` IS A DEVICE LOCK THE SERVER WOULD NOT ISSUE
   (jakob 2026-12-03, question 38): the box ticked, the code kept as typed,
   and `Limit reached for now. Try again in a little while.` above `Restore the
   key` in `SignInLimited`'s voice, no `Retry`.

   THE `fault` CHIP DRAWS THE RESTORE'S OWN TWO REFUSALS in that place, the
   code kept as typed and the box unticked, `YourKeyGate`'s chip for the same
   press: `no-backup`, the account with no backup on the server, in the gate's
   sentence, and `limited`, the restore past its rate limit, with no `Retry`
   (jakob 2026-12-23, answers 137, 5 and 6; `Restore.md`). A `fault` other than
   `none` is drawn in `lock`'s place, whichever `lock` stands. */
export const PROPS = { lock: { editor: "enum", options: ["issued", "refused"], default: "issued" }, fault: { editor: "enum", options: ["none", "no-backup", "limited"], default: "none" } };
export const VALS = `issuedShown: this.props.fault !== "none" || this.props.lock === "refused" ? "none" : "contents", refusedShown: this.props.fault === "none" && this.props.lock === "refused" ? "contents" : "none", noBackupShown: this.props.fault === "no-backup" ? "contents" : "none", limitedShown: this.props.fault === "limited" ? "contents" : "none"`;

export function Screen() {
  return (
    <>
      <div style={{ display: "{{issuedShown}}" }}>
        <RestoreBody />
      </div>
      <div style={{ display: "{{refusedShown}}" }}>
        <RestoreBody value="7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6G" lockRefused />
      </div>
      <div style={{ display: "{{noBackupShown}}" }}>
        <RestoreBody value="7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6G" fault="There's no backup on the server to open." />
      </div>
      <div style={{ display: "{{limitedShown}}" }}>
        <RestoreBody value="7Q3ZD-XK9P2-M4TVE-0RH8N-1WYB6G" fault="Too many tries. Wait a little, then try again." />
      </div>
    </>
  );
}
