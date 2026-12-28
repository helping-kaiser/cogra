# ReplyKeyAbsent · `spec:design:behavior-reply-key-absent`

WHEN tap Reply on a comment GIVEN the key is elsewhere -> the notice A reply can't wait as pending — restore the key before you write. opens over the thread with Not now AND NEVER the composer opens

WHEN tap Add a comment GIVEN the key is elsewhere -> the notice A reply can't wait as pending — restore the key before you write. opens over the thread with Not now AND NEVER the composer opens

WHEN tap Not now -> the notice closes AND the thread stands as it was AND nothing is kept

WHEN tap the scrim -> the notice closes AND the thread stands as it was AND nothing is kept

ALWAYS the reply's door notice offers no way to keep a reply pending

ALWAYS the notice carries the no-backup sentence in place of its line and no restore button, with Not now alone GIVEN the reader has no backup

WHEN tap Restore the key -> the restore opens

WHEN the key is restored GIVEN the restore began at this notice -> the thread stands again as it was, where the restore began (jakob 2026-12-16, point 9)

WHEN tap Restore the key GIVEN a browser that cannot hold a key -> KeyCeremonyUnsupported opens in the restore's place AND NEVER the recovery code is typed

ALWAYS the reply's door notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with Not now alone and no Restore the key, GIVEN the account can never sign again

ALWAYS the key notice's no-backup sentence reads This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. and never says Until then, anything you sign waits as pending. GIVEN the account has no backup (jakob 2026-12-28, answers 142, E)
