# DeleteAccountMail · `spec:design:behavior-delete-account-mail`

WHEN press Send the confirmation link GIVEN User.deletionPath reads BY_LINK -> the request is recorded with its content-sweep choice AND a confirmation link is mailed to the account's address AND the mail screen opens AND NEVER anything is scheduled AND NEVER anything is deleted

ALWAYS the mail screen names the address the link went to

ALWAYS the mail screen says nothing is scheduled and nothing has changed until the link is opened

ALWAYS the mail screen claims no expiry for the link

ALWAYS no deletion band stands GIVEN the deletion is requested and not yet confirmed

WHEN tap Resend the link -> a fresh message goes to the same address, carrying the request's recorded content-sweep choice AND the snackbar reads Sent again — the link is on its way to, then the account's address, as Sent again — the link is on its way to sol@solferreira.art. AND NEVER anything is scheduled AND NEVER a dialog asks

WHEN tap Resend the link GIVEN the deletion's mail limit is reached -> the line Limit reached for now. Try again in a little while. stands above Resend the link AND Resend the link stays AND NEVER a message is sent AND NEVER the snackbar reads Sent again

WHEN tap Resend the link GIVEN the server answers INTERNAL -> the line That didn't go through. Try again. stands above Resend the link AND Resend the link stays, the retry AND NEVER the snackbar reads Sent again

ALWAYS the settings Delete account row carries no status GIVEN a deletion is requested and not yet confirmed

WHEN tap Delete account in settings GIVEN a deletion is requested and not yet confirmed -> the request screen opens again

WHEN press Send the confirmation link GIVEN an earlier request is not yet confirmed -> the new request, with its own content-sweep choice, supersedes the earlier one AND NEVER two requests stand

WHEN the resend has not answered 200ms after the press -> Resend the link reads Resending the link… in its own place AND NEVER a spinner appears

WHEN tap Resend the link GIVEN the reader is offline -> the line You're offline. Check your connection and try again. stands above Resend the link AND Resend the link stays, the retry AND NEVER the snackbar reads Sent again (jakob 2026-12-28, answers 142, O)

WHEN press the header back arrow -> settings returns AND nothing changes AND NEVER the request is withdrawn

WHEN the mail screen is closed -> nothing changes AND the link stays the whole of the confirmation

WHEN the mailed link is opened -> the deletion is confirmed AND its seven days start from that moment

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach
