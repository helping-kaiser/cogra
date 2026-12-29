# SettingsBackupKeyAbsent · `spec:design:behavior-settings-backup-key-absent`

WHEN tap Recovery code GIVEN the key is not on this device and the account has a backup -> the replace screen opens with the key-absent notice leading it AND NEVER an unlock or a current code is asked for

ALWAYS the key-absent notice stands above the heading, inset to the page's margins, in the waiting register and never the error one

ALWAYS the replace screen carries no code field and no Create a new recovery code GIVEN the key is not on this device

ALWAYS the replace screen still says when the current code was made, and that the current code keeps working GIVEN the key is not on this device

ALWAYS the notice's "?" is the screen's one "?" and is named Your key

WHEN tap the notice's "?" -> the Your key dialog opens over the screen

WHEN tap Restore the key -> the restore screen opens

WHEN tap Restore the key GIVEN a browser that cannot hold a key -> KeyCeremonyUnsupported opens in the restore's place AND NEVER the recovery code is typed

ALWAYS the back arrow is the screen's one way out besides Restore the key

WHEN press the header back arrow -> settings returns AND nothing has changed

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS the key-absent notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, GIVEN the account can never sign again, the make-a-code screen opening for it and never the replace screen (jakob 2026-12-28, answers 142, D)

ALWAYS the replace screen opens on a device without the key only GIVEN the account has a backup; an account with none meets the make-a-code screen, as SettingsBackupNone's keyIs draws it, and an account that can never sign again meets that screen's standing notice with no heading under it (jakob 2026-12-28, answers 142, D)

ALWAYS the replace screen opens only once the read says that the account has a backup, SettingsBackupNone's load drawing the wait and the fault before that, GIVEN the key is not on this device (jakob 2026-12-29, answers 147, point 6)
