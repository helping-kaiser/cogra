# FeedLockLost · `spec:design:behavior-feed-lock-lost`

WHEN a sign-in finds the locked set dead, its lock release answering that the lock is gone, the device holding the set but no lock id, or the released secret not opening it -> the sign-in completes AND what the lock held is deleted from this device AND feed.lockLostNotice stands at the feed's head AND NEVER the sign-in is refused for it

ALWAYS feed.lockLostNotice is the security notice's vehicle: the olive account-notice register, the brand ring and the mark, standing until feed.lockLostNotice.dismiss is pressed, after leaving the feed and coming back and across an app restart

ALWAYS the notice is delivered exactly once, and only on the device whose lock was lost

ALWAYS feed.lockLostNotice stands after feed.securityNotice and before KeyElsewhere's card GIVEN both notices are due on the same sign-in

ALWAYS feed.lockLostNotice.title reads Your key is gone for good GIVEN the account has no recovery code

ALWAYS feed.lockLostNotice.body reads This browser held the only copy of your key, and it has no recovery code. Its lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone — no one, including CoGra, can bring them back. on the web, and This app held the only copy of your key … in the app, GIVEN the account has no recovery code (Its lock: jakob 2026-12-07, point 5)

ALWAYS feed.lockLostNotice.title reads What you kept here is gone GIVEN the account has a recovery code

ALWAYS feed.lockLostNotice.body reads Your draft and any opinions you kept pending here were locked, and that lock can't be opened anymore, so they're gone. GIVEN the account has a recovery code (jakob 2026-12-09)

ALWAYS feed.lockLostNotice carries feed.lockLostNotice.dismiss alone, outlined, and no other control

WHEN press feed.lockLostNotice.dismiss -> feed.lockLostNotice goes AND NEVER feed.lockLostNotice returns

ALWAYS KeyElsewhere's card stands under the notice, its restore working, GIVEN the account has a recovery code and the lock was the app's, its key locked with the rest

ALWAYS feed.lockLostNotice stands alone, What you kept here is gone with neither KeyElsewhere's card nor feed.keyCard under it, GIVEN the account has a recovery code and the lock was a browser's, a browser never locking a backed key, so only the draft and the kept picks are gone and the key stays (jakob 2026-12-04, question 27 (a))

ALWAYS feed.keyCard stands where KeyElsewhereNoBackup's card stands, reading This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., GIVEN the account has no recovery code and its only key went with a lock on this device that can no longer open, the lock made by a session ended from elsewhere or by the reader's own Sign out, keep them locked, since a session ended from elsewhere never erases a key

ALWAYS feed.keyCard keeps the feed card's ground with the brand ring and the mark, never the olive, GIVEN the account can never sign again

ALWAYS feed.keyCard carries feed.keyCard.deleteAccount alone, outlined and left-aligned, and never Restore the key

ALWAYS feed.keyCard stands on this device after the notice is put away, and has no way to put it away

WHEN press feed.keyCard.deleteAccount -> the DeleteAccount page opens on what goes and what stays

ALWAYS every signing door on the account shows the standing card's own sentences in its key notice's place, nothing staged or signed, and offers neither Keep it pending, restore later nor Keep the draft, and never Restore the key, GIVEN the account can never sign again

ALWAYS feed.band, the posts and feed.bottomBar beneath the cards answer as they do on the feed

WHEN press feed.lockLostNotice.dismiss GIVEN the account can never sign again -> this device keeps that one fact AND its Your key page reads This account can't sign anymore from then on (YourKeyAbsent.md; jakob 2026-12-23, answers 137, 4)

ALWAYS nothing is drawn of feed.lockLostNotice until the read of the account's backup answers GIVEN the notice is due (jakob 2026-12-28, answers 142, X6)

WHEN the read of the account's backup fails GIVEN feed.lockLostNotice is due -> nothing is drawn AND the notice is kept for the next opening (jakob 2026-12-28, answers 142, X6)
