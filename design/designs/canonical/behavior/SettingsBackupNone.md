# SettingsBackupNone · `spec:design:behavior-settings-backup-none`

WHEN tap Recovery code GIVEN no recovery code has been made -> the make-a-code screen opens AND NEVER the replace screen opens

ALWAYS the make-a-code screen carries no code field, because no current code exists to prove

ALWAYS the make-a-code screen destroys nothing and mails nothing

WHEN press Create my recovery code in a browser -> the code screen opens with the first code AND back is swallowed there until the code is typed back

WHEN press Create my recovery code on Android GIVEN the phone has a screen lock -> the phone's own unlock is asked AND NEVER a code is made before it answers

WHEN the phone's unlock prompt is cancelled GIVEN Create my recovery code raised it -> the make-a-code screen stays as it was AND NEVER a code is made

WHEN press Create my recovery code on Android GIVEN the phone has no screen lock -> the no-screen-lock warning opens before anything else

WHEN the first code is typed back on the code screen -> the backup uploads AND settings returns with the snackbar Your key is backed up with the new code. AND the Recovery code row reads Last created with the day's date

WHEN the code screen is left before the code is typed back -> NEVER a backup is uploaded AND the Recovery code row still reads Not made yet

WHEN press the header back arrow -> settings returns AND NEVER a code is made

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN tap Recovery code GIVEN the key is not on this device and the account has no backup -> the make-a-code screen opens with settingsBackup.notice leading it AND settingsBackup.title stands under the notice alone AND NEVER settingsBackup.body, settingsBackup.create or settingsBackup.note stands AND NEVER the replace screen opens (jakob 2026-12-28, answers 142, D)

ALWAYS settingsBackup.notice reads Your key isn't on this browser over This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. Until then, anything you sign waits as pending., with no Restore the key, GIVEN the key is not on this device and the account has no backup (jakob 2026-12-28, answers 142, D)

ALWAYS settingsBackup.notice reads This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., with no ?, no Restore the key and no settingsBackup.title under it, GIVEN the account can never sign again (jakob 2026-12-28, answers 142, D)

WHEN tap the notice's ? GIVEN the key is not on this device and the account has no backup -> the Your key dialog opens over the screen

ALWAYS the header back arrow is the make-a-code screen's one way out GIVEN the key is not on this device

ALWAYS settingsBackup.notice reads Your key isn't on this browser on the web and Your key isn't in this app in the app, over the same sentences, GIVEN the key is not on this device and the account has no backup (round 90, by the form of KeyElsewhereNoBackup.md)

WHEN tap Recovery code GIVEN the key is not on this device and whether the account has a backup is not read yet -> nothing stands under the header for 200ms AND settingsBackup.loading, Loading…, then stands in the page's place until the answer AND NEVER a skeleton or a spinner appears AND NEVER a page is drawn on a guess (jakob 2026-12-29, answers 147, point 6)

WHEN the read whether the account has a backup does not arrive GIVEN the key is not on this device -> settingsBackup.fault stands in the page's place, reading Can't reach the server — your recovery code can't load right now. in the failure voice over settingsBackup.fault.retry, Retry, outlined AND NEVER settingsBackup.notice, settingsBackup.title or settingsBackup.create stands (jakob 2026-12-29, answers 147, point 6)

WHEN tap settingsBackup.fault.retry -> the backup is read again AND the fault stands until the read is 200ms late AND settingsBackup.loading then stands in its place until the answer (jakob 2026-12-29, answers 147, point 6)
