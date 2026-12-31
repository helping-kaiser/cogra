# DeleteAccountPending · `spec:design:behavior-delete-account-pending`

WHEN tap the Delete account row GIVEN the account's confirmed deletion is in its grace period -> the grace page opens, titled Delete account, with the deadline in days and its date AND Cancel as its one commitment

ALWAYS the days left round to the nearest whole day while 24 hours or more remain, then the page counts the hours left, rounded up

ALWAYS the grace page says nothing changes until the deadline and the deletion can be canceled from any device (jakob 2026-12-23, M11)

ALWAYS the deletion band does not stand on the grace page

WHEN press Cancel -> the deletion is called off AND settings returns with the deletion band gone AND the Delete account row reads Delete account AND the snackbar reads Canceled — your account stays. AND NEVER the snackbar offers Undo AND NEVER a dialog asks

WHEN the cancel has not answered 200ms after the press -> Cancel reads Canceling… in its own place AND NEVER a spinner appears

WHEN press Cancel GIVEN the reader is offline -> the network error answers, its line reading You're offline. Check your connection and try again., AND Cancel stays, the retry, AND the deletion still stands (jakob 2026-12-28, answers 142, O)

WHEN press the header back arrow -> settings returns under the deletion band AND the deletion still stands

ALWAYS deleteAccount.export stands between deleteAccount.body and deleteAccount.cancel, deleteAccount.export.lead reading Your key is yours to keep. Copy it before you go. over the key in YourKey's two encodings, PEM (PKCS#8) and Raw hex — Ed25519 private key, each with its own copy, GIVEN this device holds the key (jakob 2026-12-07, point 2; jakob 2026-12-21, point 17)

ALWAYS the key step never holds Cancel or the back arrow, each acting as it reads whether or not the key was copied (jakob 2026-12-07, point 1)

WHEN the grace page opens GIVEN Android and this device holds the key -> the phone's own unlock is asked AND deleteAccount.export shows the key once it passes

WHEN the grace page opens GIVEN a browser whose seed is sealed behind its backup -> deleteAccount.export asks for the current recovery code in YourKeyGate's sentence, field and Show my key, and shows the key once the code opens the backup

WHEN the phone's own unlock is cancelled GIVEN the grace page is open -> the page stays as it was with Cancel live AND NEVER the key is shown

WHEN press Copy the PEM block or Copy the raw hex -> the copy lands and answers as YourKey's copies do AND the deletion still stands

WHEN the phone's own unlock is cancelled GIVEN the grace page is open -> deleteAccount.export stands with deleteAccount.export.lead over a Show my key button in the key's place, outlined, so Cancel under it stays the one filled button (jakob 2026-12-21, K6, G3)

WHEN press Show my key GIVEN the phone's own unlock was cancelled -> the phone's own unlock is asked again AND deleteAccount.export shows the key once it passes (jakob 2026-12-21, K6)

ALWAYS deleteAccount.body is one paragraph of two sentences, reading Your account is deleted in 6 days, on 08.10.2026. Until then nothing changes, and you can cancel from any device., the days and the date being the sample's (jakob 2026-12-23, M11)

WHEN the grace page opens GIVEN a browser whose storage cannot be read -> deleteAccount.export draws nothing AND NEVER Cancel waits on it (jakob 2026-12-23, M12)

WHEN deleteAccount.export cannot show the key GIVEN it stands -> a failed read of a key this device keeps puts the line YourKey reads for that failure under deleteAccount.export.lead AND Show my key finding no backup on the server puts There's no backup on the server to open. between deleteAccount.export.current and deleteAccount.export.show, the field keeping what was typed, AND NEVER Cancel waits on either (jakob 2026-12-23, M12; answers 137, 2)

WHEN press Cancel GIVEN the server answers with a fault -> the line That didn't go through. Try again. stands above Cancel AND Cancel stays, the retry, AND the deletion still stands (jakob 2026-12-28, answers 142, X11)
