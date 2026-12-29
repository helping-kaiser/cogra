# SignOutConfirm · `spec:design:behavior-sign-out-confirm`

WHEN tap Sign out GIVEN the don't-remember switch is on and this device holds the only copy of an unbacked key -> the dialog Sign out without a backup? opens over settings AND settings stays beneath the scrim, inert AND the reader is still signed in

ALWAYS the dialog's body names three things the sign-out would clear, the key, the draft and any picks kept pending, and leaves the rows on DidntSign and the did-not-land cards unnamed, though they go with the key as the answers read (jakob 2026-12-10)

ALWAYS the dialog's body reads This browser holds the only copy of your key. Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back. on the web

ALWAYS the dialog's body reads This app holds the only copy of your key. Signing out leaves your key, your draft and any opinions you kept pending here, locked until you sign in again. Erase them instead, and no one — including CoGra — can bring them back. on android

ALWAYS Make a recovery code is the filled answer and leads, and Sign out, keep them locked and Erase them and sign out are the quiet ones

WHEN the dialog opens -> focus moves to its title AND focus stays inside the dialog until it closes

WHEN tap Make a recovery code -> the make-a-code screen opens AND the reader stays signed in AND NEVER anything is cleared

WHEN a recovery code has been made GIVEN the dialog was answered with Make a recovery code -> the next Sign out signs out without asking

WHEN tap Sign out, keep them locked -> the session ends AND the key, the draft, any picks kept pending, the rows on DidntSign and the did-not-land cards stay on this device, sealed until this account signs in on this device again, online, with its current credentials, the rows standing on DidntSign and the cards on the feed again from that sign-in (jakob 2026-12-09; the cards with the rows, jakob 2026-12-17) AND the sign-in screen opens AND NEVER anything is erased

ALWAYS the words typed into Report a problem, the input mode and the security notice's seen mark stay on this device as they were, unsealed, after Sign out, keep them locked

WHEN tap Erase them and sign out -> the session ends AND the key, the draft, any picks kept pending, the rows on DidntSign and the did-not-land cards are erased from this device for good AND the sign-in screen opens, whatever the server answers and with no answer at all (jakob 2026-12-08, 2026-12-09) AND NEVER a failure line stands AND NEVER Retry appears

WHEN the sign-out has not answered 200ms after the press of Sign out, keep them locked or Erase them and sign out -> the pressed answer reads Signing out… in its own place, the Settings row's word for the same act AND NEVER a spinner appears (jakob 2026-12-04, question 12)

WHEN tap Sign out, keep them locked GIVEN no answer reaches the device -> the dialog stays up with its three answers AND the line That didn't send. Try again. stands in it AND the pressed answer reads Retry AND NEVER the session ends

WHEN tap Sign out, keep them locked GIVEN the server answers with a refusal -> the dialog stays up with its three answers AND the line That didn't go through. Try again. stands in it AND the pressed answer reads Retry AND NEVER the session ends

WHEN tap Sign out, keep them locked GIVEN the server will not issue the device lock, ten an hour or the account's live locks at their cap -> the dialog stays up with its three answers AND the line Limit reached for now. Try again in a little while. stands in it AND Sign out, keep them locked keeps its word AND NEVER the session ends AND NEVER anything is erased

WHEN tap the scrim -> the dialog closes onto settings AND the reader is still signed in AND NEVER anything is erased AND focus returns to the Sign out row

WHEN press system Back GIVEN the dialog is open -> the dialog closes onto settings AND the reader is still signed in AND NEVER anything is erased

WHEN this device's session is ended from another device GIVEN the don't-remember switch is on and this device holds the only copy of an unbacked key -> the key, any picks kept pending, the rows on DidntSign and the did-not-land cards stay on this device, sealed AND NEVER they are purged AND NEVER the dialog opens

WHEN the reader switches this device to another account GIVEN a pad or a dialog of the first account stands open over an act -> it closes as Close closes it AND the act goes on under the account that pressed it

ALWAYS an act belongs to the account that pressed it: its wait, its row on DidntSign, its did-not-land card, its Signed … snackbar and its result stand under that account alone, hidden under another account and there again when it returns

ALWAYS another account never presses the first account's Retry

ALWAYS a card's opinion face is the hollow face under the next account until that account's own read arrives

ALWAYS settings.dialog.export stands between the dialog's body and its three answers, settings.dialog.export.lead reading Your key is yours to keep. Copy it before you go. over the key in YourKey's two encodings, PEM (PKCS#8) and Raw hex — Ed25519 private key, each with its own copy (jakob 2026-12-07, point 3; jakob 2026-12-21, points 17 and 18)

ALWAYS the key step never holds the sign-out: each of the three answers acts as it reads whether or not the key was copied, and Make a recovery code still leads (jakob 2026-12-07, point 1)

WHEN the dialog opens GIVEN Android -> the phone's own unlock is asked AND settings.dialog.export shows the key once it passes

WHEN the phone's own unlock is cancelled GIVEN the dialog is open -> the dialog stays up with its three answers AND NEVER the key is shown AND NEVER the reader is signed out

WHEN press Copy the PEM block or Copy the raw hex GIVEN the dialog is open -> the copy lands and answers as YourKey's copies do AND the dialog stays up AND the reader is still signed in

WHEN the phone's own unlock is cancelled GIVEN the dialog is open -> settings.dialog.export stands with settings.dialog.export.lead over a Show my key button in the key's place, outlined, so Make a recovery code stays the one filled button (jakob 2026-12-21, K6, G3)

WHEN press Show my key GIVEN the phone's own unlock was cancelled -> the phone's own unlock is asked again AND settings.dialog.export shows the key once it passes (jakob 2026-12-21, K6)

ALWAYS the stance pad's taught mark, the application card's put-away mark and the pending lock-lost notice stay on this device as they were, unsealed, after Sign out, keep them locked, on the phone app as on the web (jakob 2026-12-21, point 35)

ALWAYS the fact that this device's key is backed up is sealed with the key after Sign out, keep them locked, on the phone app (jakob 2026-12-21, point 35)

WHEN the dialog opens GIVEN a browser whose storage cannot be read -> settings.dialog.export draws nothing AND NEVER one of the three answers waits on it (jakob 2026-12-23, M12)

WHEN reading a key this device keeps fails GIVEN settings.dialog.export stands -> under settings.dialog.export.lead stands the line YourKey reads for that failure AND NEVER one of the three answers waits on it (jakob 2026-12-23, M12)

ALWAYS the dialog's body stands without its first sentence, This browser holds the only copy of your key. on the web and This app holds the only copy of your key. on android, the rest of it as it reads, GIVEN settings.dialog.export.fault stands (jakob 2026-12-23, answers 137, 1)

ALWAYS the fact that an account can never sign again outlives its sign-out on this device, one marker per account, kept as the stance pad's taught mark is kept, unsealed (jakob 2026-12-28, answers 142, A)

ALWAYS a web tab follows the browser's active account, asking who is active when the reader returns to the tab and when the reader presses in it (jakob 2026-12-29, answers 147, point 12)

WHEN the reader returns to a web tab or presses in it GIVEN the browser's active account is the one the tab shows, never changed or active again -> the tab stands as it was AND a form open in it goes on with what was typed (jakob 2026-12-29, answers 147, point 12)

WHEN the reader returns to a web tab or presses in it GIVEN the browser's active account is another one than the tab shows -> the tab opens where app-open lands for the active account AND the form that stood open is gone with what was typed AND NEVER the press acts AND NEVER a line, a dialog or a snackbar says so (jakob 2026-12-29, answers 147, point 12)

ALWAYS no press in a web tab acts for an account other than the one the tab shows (jakob 2026-12-29, answers 147, point 12)

ALWAYS the following of the browser's active account reaches every form that stands open in a web tab: the reply, a comment's edit, the profile's edit and its picture, the settings forms (handle, password, email, default license, always show, the session list, What your feed shows), the recovery code and the restore, the writes on Invites, the report sheet and the delete choice (jakob 2026-12-29, answers 147, point 12)

WHEN the reader returns to a web tab or presses in it GIVEN the browser was signed out in the meantime -> the tab answers as a session ended elsewhere answers (SignInExpired.md) AND an act already pressed stays with the account that pressed it (jakob 2026-12-29, answers 147, point 12)
