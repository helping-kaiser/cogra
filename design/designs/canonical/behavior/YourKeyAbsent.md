# YourKeyAbsent · `spec:design:behavior-your-key-absent`

WHEN tap the Your key row in settings GIVEN the key is elsewhere -> YourKeyAbsent opens AND NEVER an unlock or a code is asked for

ALWAYS the notice Your key isn't on this browser leads the page on the web

ALWAYS the notice Your key isn't in this app leads the page in the app

ALWAYS no key card is drawn, neither empty nor with a placeholder

ALWAYS the paragraph says the key lives only on the device it was made on

ALWAYS the notice carries the no-backup sentence in place of its line and no Restore the key GIVEN the account has no backup

WHEN press Restore the key -> Restore opens

WHEN press Restore the key GIVEN a browser that cannot hold a key -> KeyCeremonyUnsupported opens in the restore's place AND NEVER the recovery code is typed

WHEN the key is restored from here -> Your key comes back as its key-present board

WHEN tap the notice's "?" -> HelpDialog opens with the Your key text

ALWAYS the header's arrow reads Back to settings and is the page's whole way out

WHEN press the header's back arrow -> Settings opens

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS the key-absent notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, GIVEN the account can never sign again

WHEN Your key opens GIVEN feed.lockLostNotice told this device that the account can never sign again and its Got it was pressed -> the notice reads This account can't sign anymore as the key-gone card does, from that sign-in on, this device keeping that one fact AND NEVER Restore the key stands (jakob 2026-12-23, answers 137, 4)

ALWAYS the notice reads This account can't sign anymore as the key-gone card does, and never the ordinary words for a key that is elsewhere, after a sign-out and the next sign-in too, GIVEN this device keeps the fact that the account can never sign again (SignOutConfirm.md; jakob 2026-12-28, answers 142, A)
