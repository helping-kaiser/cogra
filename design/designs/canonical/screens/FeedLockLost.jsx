/* WHAT WAS LOCKED HERE IS GONE — a lock the server can no longer open (jakob
   2026-11-30, 16a: "yes the words are fine"; auth.md, Device lock, *A locked
   set that can no longer open completes the sign-in*).

   WHAT HAPPENED. An account that ticked "don't remember me" had what this
   device held for it locked — by a session ended from elsewhere, or by its
   own `Sign out, keep them locked` — and the lock can no longer open: its
   release answers that it is gone, the device holds the set but no lock
   id, or the released secret does not open it (auth.md, Device lock). The
   sign-in completes, the dead ciphertext is deleted, and the account is
   told so once, here. A session ended from elsewhere never erases
   a key (jakob 2026-12-03, "1. as rec."; auth.md, Sign-out): a key is lost
   here only with a lock that can no longer open.

   A NEW BOARD, NOT A CHIP OF THE SECURITY NOTICE. It is the same vehicle —
   `FeedSecurityNotice`'s olive `TaskCard` at the feed's head, standing until
   `Got it`, delivered once — told about a different event, so it is its own
   exemplar of `Feed`'s shell beside that board, as `KeyElsewhereNoBackup`
   stands beside `KeyElsewhere`; the security notice is not changed by it.
   Both can be due on one sign-in: the security notice stands first, then
   this one (PROPOSED), then the key card.

   TWO BODIES, BY THE RECOVERY CODE (the `code` chip). An account with no code
   held its only key here, so the key went with the lock: `Your key is gone
   for good`, with the key, the draft and the kept opinions named as gone, in
   the erase dialog's own words; the body names no cause, true whether a
   session ended elsewhere or the reader's own `Sign out, keep them locked`
   made the lock (jakob 2026-12-04, question 28 (b)). An account with a code:
   `What you kept here is gone`. In the app its key was locked with the rest
   and went with the lock, so the key card under the notice (`KeyElsewhere`'s,
   unwired here) keeps saying how to restore (`wording` = `app`). A browser
   never locks a backed key (it holds no bytes to seal): it stays in place,
   so a dead lock there loses the draft and the kept picks only, and the
   notice stands alone, no key card under it (`wording` = `browser`; jakob
   2026-12-04, question 27 (a)). `Got it` is the card's one control, outlined
   as on the security notice: nothing else can be offered.

   THE STANDING CARD FOR AN ACCOUNT THAT CAN NEVER SIGN AGAIN (no code, the
   lock lost) stands where `KeyElsewhereNoBackup`'s card stands, whose
   instruction no device can follow now: `This account can't sign anymore`,
   its one door `Delete account` (opening `Delete account · what goes and what
   stays`) in `TaskCard`'s secondary dress, outlined and left-aligned as
   `ApplicantLanding`'s restore door. It keeps the feed card's ground
   (PROPOSED; the olive the alternative): it only says how things stand, and
   nothing is owed. It stays after `Got it`, on this device, as the key card
   does. The `wording` chip names the platform (`This app held …`).

   REGISTERED under `Feed`'s prefix and body names, as the security notice
   is: the notice `lockLostNotice` and its `dismiss`; the standing card
   `keyCard`, the name of the card whose place it takes, and its
   `deleteAccount`. The band, the post and the nav are wired on `Feed`. */
export const NODE = "feed";
export const PROPS = {
  code: { editor: "enum", options: ["none", "made"], default: "none" },
  wording: { editor: "enum", options: ["browser", "app"], default: "browser" },
};
export const VALS = `lockLostTitle: this.props.code === "made" ? "What you kept here is gone" : "Your key is gone for good", lockLostBody: this.props.code === "made" ? "Your draft and any opinions you kept pending here were locked when this account was signed out from another device, and that lock can't be opened anymore, so they're gone." : this.props.wording === "app" ? "This app held the only copy of your key, and it has no recovery code. That lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone — no one, including CoGra, can bring them back." : "This browser held the only copy of your key, and it has no recovery code. That lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone — no one, including CoGra, can bring them back.", keyGoneShown: this.props.code === "made" ? "none" : "block", keyElsewhereShown: this.props.code === "made" && this.props.wording === "app" ? "block" : "none", keyTitle: this.props.wording === "app" ? "Your key isn't in this app" : "Your key isn't on this browser"`;

export function Screen() {
  return (
    <>
      <CograBand trailing={<FeedFilter node="filterTrigger" />} node="band" />
      <FeedList>
        <TaskCard tone="notice" title="{{lockLostTitle}}" body="{{lockLostBody}}" node="lockLostNotice">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button variant="outline" node="dismiss">Got it</Button>
          </div>
        </TaskCard>
        <div style={{ display: "{{keyGoneShown}}" }} data-node-chip="code" data-node-key="none">
          <TaskCard
            title="This account can't sign anymore"
            body="Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account."
            node="keyCard"
          >
            <Button variant="outline" selfStart node="deleteAccount">
              Delete account
            </Button>
          </TaskCard>
        </div>
        <div style={{ display: "{{keyElsewhereShown}}" }}>
          <TaskCard tone="notice" title="{{keyTitle}}" body="Restore it with your recovery code to post, vouch, and act. Until then, anything you sign waits as pending.">
            <div style={{ display: "flex" }}>
              <Button variant="inverse" size="sm">Restore the key</Button>
            </div>
          </TaskCard>
        </div>
        <PostCard {...ADA_POST} bundle={mkBundle(0.55, 0.2)} node="card" />
      </FeedList>
      <BottomNav active="feed" slots={ALL_SLOTS} inline node="bottomBar" />
    </>
  );
}
