# ResetExpired · `spec:design:behavior-reset-expired`

WHEN a password reset link already used or past its 15 minutes is opened, in the app or in a browser -> ResetExpired opens

ALWAYS one screen answers both a used link and an expired one, and it never says which happened

ALWAYS the screen carries no header, no back arrow and no mark

ALWAYS the heading reads This link doesn't work anymore

ALWAYS the screen never says whose account the link belonged to

ALWAYS Reset your password is outlined and Sign in stands plain below it, both following the words

WHEN press Reset your password -> Reset opens with its field empty

WHEN press Sign in -> SignIn opens

WHEN press Set the new password on ResetNew GIVEN the link was spent or went past its time while the form stood open -> ResetExpired opens AND NEVER the password changes

WHEN press system Back GIVEN the mail link opened the app and no CoGra screen stood before this one -> the platform leaves to wherever the mail link was opened from AND NEVER a CoGra screen opens in its place

WHEN press system Back GIVEN the mail link opened this screen over the app as it was running -> the screen closes onto the app as it stood, untouched AND NEVER the platform leaves the app (jakob 2026-12-22)

ALWAYS reset.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press reset.legal.imprint, reset.legal.privacy or reset.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen (jakob 2026-12-22)
