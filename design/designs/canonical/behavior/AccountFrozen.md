# AccountFrozen · `spec:design:behavior-account-frozen`

WHEN the right password signs in GIVEN the account is frozen and the freeze is no legal hold -> the frozen screen opens alone AND NEVER the feed, a bottom bar, a tab or a header stands (jakob 2026-12-07, Zk1)

WHEN a signed-in device makes its next request GIVEN the account was frozen meanwhile and the freeze is no legal hold -> the app falls straight to the frozen screen AND NEVER the session ends (jakob 2026-12-07, Zk2)

ALWAYS frozen.line reads This account is frozen. Write to contact@cogra.me. and no title stands above it (jakob 2026-12-04, Z1; jakob 2026-12-21, points 1 and 17)

ALWAYS the address in frozen.line never breaks across lines, its full stop kept with it

ALWAYS frozen.export stands under frozen.line, frozen.export.lead reading Your key is yours to keep. Copy it before you go. over the key in YourKey's two encodings, PEM (PKCS#8) and Raw hex — Ed25519 private key, each with its own copy, GIVEN this device holds the key (jakob 2026-12-07, Zk1; jakob 2026-12-21, point 17)

ALWAYS the frozen screen shows the key for every freeze that is no legal hold, a freeze for being under 18 or under the house rules included (jakob 2026-12-07, "Yes, take C")

WHEN the frozen screen opens GIVEN Android and this device holds the key -> the phone's own unlock is asked AND frozen.export shows the key once it passes

WHEN the phone's own unlock is cancelled GIVEN the frozen screen is open -> the screen stays as it was with Sign out live AND NEVER the key is shown

WHEN the frozen screen opens GIVEN a browser whose seed is sealed behind its backup -> frozen.export.sealed reads On this browser your key is sealed inside its backup. over frozen.export.current and frozen.export.show, as YourKeyGate reads AND NEVER the key is shown before the code opens the backup

WHEN press Show my key GIVEN a browser whose seed is sealed behind its backup -> it answers as YourKeyGate's Show my key answers, its wait and its lines included, AND frozen.export shows the key once the code opens the backup AND NEVER the account password opens it

ALWAYS the key step never holds Sign out, which acts as it reads whether or not the key was copied (jakob 2026-12-07, point 1)

WHEN press Copy the PEM block or Copy the raw hex -> the copy lands and answers as YourKey's copies do

WHEN tap frozen.leave -> the sign-out runs as Settings' Sign out row runs it, the dialog Sign out without a backup? opening with its key step for this device's only copy of an unbacked key and the dialog Sign out and clear this browser? for a backed key where the don't-remember switch is on (jakob 2026-12-07, Zk5)

WHEN tap frozen.leave GIVEN the account was put under a legal hold this device has not learned of -> the sign-out runs as on any frozen screen, the device deciding at the press from what it knows (jakob 2026-12-08, Zk8)

ALWAYS no Delete account stands on the frozen screen, and the account is never deleted from it (jakob 2026-12-07, Zk4)

WHEN the freeze becomes a legal hold GIVEN the frozen screen stands -> AccountFrozenHold stands in its place AND NEVER the session ends AND NEVER a snackbar or a dialog answers (jakob 2026-12-07, Zk2; jakob 2026-12-21, point 17)

WHEN the freeze ends GIVEN the frozen screen stands -> the app opens as it opens for an account that is not frozen AND NEVER the session ends AND NEVER a snackbar answers (jakob 2026-12-21, point 17)

ALWAYS others see no change and no mark on a frozen account, its profile or its content (jakob 2026-12-04, Z2)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN the phone's own unlock is cancelled GIVEN the frozen screen is open -> frozen.export stands with frozen.export.lead over frozen.export.show reading Show my key in the key's place, outlined, so frozen.leave stays the one filled button (jakob 2026-12-21, K6, G3)

WHEN press frozen.export.show GIVEN the phone's own unlock was cancelled -> the phone's own unlock is asked again AND frozen.export shows the key once it passes (jakob 2026-12-21, K6)

WHEN the frozen screen opens GIVEN a browser whose storage cannot be read -> frozen.export draws nothing AND NEVER Sign out waits on it (jakob 2026-12-23, answers 137, 3)

WHEN frozen.export cannot show the key GIVEN it stands -> a failed read of a key this device keeps puts the line YourKey reads for that failure under frozen.export.lead AND Show my key finding no backup on the server puts There's no backup on the server to open. between frozen.export.current and frozen.export.show, the field keeping what was typed, AND NEVER Sign out waits on either (jakob 2026-12-23, answers 137, 2 and 3)

ALWAYS frozen.keyAbsent stands under frozen.line in frozen.export's place, reading This browser no longer holds your key. in a browser and This phone doesn't hold your key. on a phone, in the quiet register, GIVEN this device holds no key (jakob 2026-12-28, answers 142, C)

ALWAYS frozen.leave is the one control on the frozen screen, with no pointer to another place and no restore, GIVEN this device holds no key (jakob 2026-12-28, answers 142, C)

ALWAYS frozen.keyAbsent is announced politely, as a status, and never takes the failure voice GIVEN it comes to stand after the screen was first drawn (round 90, by the form of AvatarCrop.md and CommentEdit.md)

WHEN the frozen screen opens GIVEN a phone that cannot tell whether it keeps a key -> frozen.export draws nothing AND NEVER frozen.keyAbsent stands on a guess AND NEVER Sign out waits on it (jakob 2026-12-29, answers 147, point 3)
