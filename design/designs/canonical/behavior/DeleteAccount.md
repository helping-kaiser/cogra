# DeleteAccount · `spec:design:behavior-delete-account`

WHEN tap Delete account GIVEN User.deletionPath reads BY_LINK and no deletion is in its grace -> the deletion's request screen opens AND NEVER anything is deleted from the row

ALWAYS the request screen carries the back arrow and no bottom bar

WHEN the board opens GIVEN User.deletionPath reads BY_LINK -> the body reads This takes your name off CoGra. What you signed stays on the graph, because it is other people's record as much as yours — what goes is everything that says it was you. AND What goes and What stays stand as a pair under it AND Also remove what I posted stands unticked AND Send the confirmation link stands as the one commitment AND NEVER Delete my account stands

ALWAYS What goes names the profile, the link between the reader and the account, and the sessions with what the account kept for the reader alone, its notifications among it, GIVEN User.deletionPath reads BY_LINK (jakob 2026-12-04, question 36; jakob 2026-12-21, point 21)

ALWAYS What stays names everything the reader signed and everything others signed about them GIVEN User.deletionPath reads BY_LINK

ALWAYS the request asks for no typed confirmation, no password and no are-you-sure GIVEN User.deletionPath reads BY_LINK

ALWAYS the note under the commitment says nothing is deleted until the link is opened, that it then runs in seven days, and that any device can cancel until it does GIVEN User.deletionPath reads BY_LINK

WHEN tap Also remove what I posted -> the box ticks or unticks AND NEVER anything is deleted or scheduled

WHEN press Send the confirmation link GIVEN User.deletionPath reads BY_LINK -> the request is recorded with its content-sweep choice AND a confirmation link is mailed to the account's address AND the mail screen opens AND NEVER anything is scheduled AND NEVER anything is deleted

WHEN press Send the confirmation link GIVEN no answer reaches the device -> the content-sweep choice stays as it was AND the line That didn't send. Try again. stands above Send the confirmation link AND Send the confirmation link stays, the retry AND NEVER a link is mailed

WHEN press Send the confirmation link GIVEN the server answers INTERNAL -> the content-sweep choice stays as it was AND the line That didn't go through. Try again. stands above Send the confirmation link AND Send the confirmation link stays, the retry AND NEVER a link is mailed

WHEN press Send the confirmation link GIVEN the deletion's mail limit is reached -> the line Limit reached for now. Try again in a little while. stands above Send the confirmation link AND Send the confirmation link stays AND NEVER a link is mailed

WHEN press the header back arrow -> settings returns AND NEVER a link is mailed AND NEVER anything is deleted

ALWAYS the request's ways out keep their names and acts as drawn while Send the confirmation link waits on its answer, never renamed Close (jakob 2026-11-12)

WHEN the board opens GIVEN User.deletionPath reads IMMEDIATE -> the body reads Nothing has landed yet — deleting removes your application and your account right away. AND Delete my account stands as the one commitment AND NEVER Send the confirmation link stands AND NEVER Also remove what I posted stands

WHEN Delete my account is pressed GIVEN User.deletionPath reads IMMEDIATE -> the account and its application are deleted at once AND the reader lands signed out on the bare view AND the snackbar reads Your account is deleted. AND NEVER a confirmation link is mailed AND NEVER the seven-day grace runs AND NEVER the deletion band stands AND NEVER DeleteAccountConfirmed opens AND this device keeps or removes its copy of the key and the account's things as the don't-remember switch says (jakob 2026-12-07, point 10)

ALWAYS CoGra's servers keep nothing of an applicant deleted before anything of theirs landed, the moment of the deletion included, save two things: the funding row and the burn beneath L1 of an address an approval funded, which stay with the address, never funded again, and the nightly backups, which hold the account until they age out, seven dailies and four weeklies, up to about five weeks GIVEN User.deletionPath reads IMMEDIATE (jakob 2026-12-04, question 31; jakob 2026-12-21, point 23)

ALWAYS after an immediate deletion a device whose don't-remember switch is on removes from this device its copy of the key, backed or not, the draft, any picks kept pending, the rows on DidntSign and the did-not-land cards, and a device that remembers the account keeps them all, sealed where the device can seal them and otherwise kept, on both clients alike (jakob 2026-12-07, point 10; jakob 2026-12-21, point 20)

WHEN press Delete my account GIVEN User.deletionPath reads IMMEDIATE and no answer reaches the device -> the line That didn't send. Try again. stands above Delete my account AND Delete my account stays, the retry AND NEVER the account is deleted

WHEN press Delete my account GIVEN User.deletionPath reads IMMEDIATE and the server answers INTERNAL -> the line That didn't go through. Try again. stands above Delete my account AND Delete my account stays, the retry AND NEVER the account is deleted

WHEN press Delete my account GIVEN User.deletionPath reads IMMEDIATE and the server refuses it because the applicant's Registration was sent meanwhile and has not landed -> the screen closes onto Settings AND the Delete account row wears its locked look AND the snackbar reads You can delete your account once your registration lands. AND NEVER the account is deleted

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN the request has not answered 200ms after Send the confirmation link GIVEN User.deletionPath reads BY_LINK -> Send the confirmation link reads Sending the confirmation link… in its own place AND NEVER a spinner appears

WHEN the deletion has not answered 200ms after Delete my account GIVEN User.deletionPath reads IMMEDIATE -> Delete my account reads Deleting my account… in its own place AND NEVER a spinner appears

ALWAYS deleteAccount.export stands above the commitment, Send the confirmation link or Delete my account, deleteAccount.export.lead reading Your key is yours to keep. Copy it before you go. over the key in YourKey's two encodings, PEM (PKCS#8) and Raw hex — Ed25519 private key, each with its own copy, GIVEN this device holds the key (jakob 2026-12-07, points 1 and 2; jakob 2026-12-21, point 17)

ALWAYS the key step never holds the commitment: Send the confirmation link and Delete my account act as they read whether or not the key was copied (jakob 2026-12-07, point 1)

WHEN the board opens GIVEN Android and this device holds the key -> the phone's own unlock is asked AND deleteAccount.export shows the key once it passes

WHEN the board opens GIVEN a browser whose seed is sealed behind its backup -> deleteAccount.export asks for the current recovery code in YourKeyGate's sentence, field and Show my key, and shows the key once the code opens the backup AND NEVER the commitment waits on it

WHEN the phone's own unlock is cancelled GIVEN the board is open -> the request stays as it was with its commitment live AND NEVER the key is shown

WHEN press Copy the PEM block or Copy the raw hex -> the copy lands and answers as YourKey's copies do AND NEVER anything is sent or deleted

ALWAYS deleteAccount.export.unkept reads This device won't keep it. under deleteAccount.export.lead GIVEN User.deletionPath reads IMMEDIATE and the don't-remember switch is on (jakob 2026-12-21, K3)

WHEN the phone's own unlock is cancelled GIVEN the board is open -> deleteAccount.export stands with deleteAccount.export.lead over a Show my key button in the key's place, outlined, so the commitment under it stays the one filled button (jakob 2026-12-21, K6, G3)

WHEN press Show my key GIVEN the phone's own unlock was cancelled -> the phone's own unlock is asked again AND deleteAccount.export shows the key once it passes (jakob 2026-12-21, K6)

ALWAYS deleteAccount.note ends with Your recovery code stops working once the account is gone. GIVEN User.deletionPath reads BY_LINK and the account has a recovery code (jakob 2026-12-21, K5; Z2-1)

WHEN the board opens GIVEN User.deletionPath reads BY_LINK and the account has no recovery code -> deleteAccount.note ends with its seven days and the cancel from any device AND NEVER deleteAccount.note carries Your recovery code stops working once the account is gone. (jakob 2026-12-21, K5; Z2-1)

WHEN the board opens GIVEN a browser whose storage cannot be read -> deleteAccount.export draws nothing AND NEVER the commitment waits on it (jakob 2026-12-23, M12)

WHEN deleteAccount.export cannot show the key GIVEN it stands -> a failed read of a key this device keeps puts the line YourKey reads for that failure under deleteAccount.export.lead AND Show my key finding no backup on the server puts There's no backup on the server to open. between deleteAccount.export.current and deleteAccount.export.show, the field keeping what was typed, AND NEVER the commitment waits on either (jakob 2026-12-23, M12; answers 137, 2)
