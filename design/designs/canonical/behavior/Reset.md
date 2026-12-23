# Reset · `spec:design:behavior-reset`

WHEN tap Forgot password? on the sign-in screen -> Reset opens

WHEN press the header's back arrow -> SignIn opens

WHEN press Send reset link -> Send reset link refuses a second press until the request answers AND NEVER Send reset link dims

WHEN the request has not answered 200ms after the press -> Send reset link reads Sending reset link… AND NEVER a spinner appears

WHEN the request answers -> reset.status reads If that email has an account, a reset link is on its way. The link works once and expires after 15 minutes. AND NEVER the screen says whether that email has an account

ALWAYS the request answers the same way whether or not the email has an account, and whether or not the account's own sending limit is reached

ALWAYS the quiet note under reset.status says the reset restores the sign-in only, never the key

WHEN the reset mail's link is opened GIVEN the link is live -> ResetNew opens

WHEN press Send reset link GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Send reset link AND Send reset link stays, the retry

WHEN press Send reset link GIVEN the server answers INTERNAL or a BAD_INPUT naming no field -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Send reset link AND Send reset link stays, the retry

WHEN the request is refused by its rate limit per IP -> the field keeps what was typed AND the line Too many tries. Wait a little, then try again. stands above Send reset link AND Send reset link stays AND NEVER reset.status stands

WHEN no answer has come 5s after the press of Send reset link -> Send reset link still reads Sending reset link… AND NEVER a slow line or a progress indicator appears

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Send reset link until its answer comes — an entry form keeps its exits held while it submits, the named exception to Close (jakob 2026-11-11)

ALWAYS reset.status stands only after a press of Send reset link, never at rest

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Send reset link stands disabled with no line above it and its spoken description reads Waiting for your email GIVEN Email is empty

WHEN the first character is typed in Email -> Send reset link wakes AND its spoken description Waiting for your email goes

ALWAYS reset.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press reset.legal.imprint, reset.legal.privacy or reset.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen with every field as the reader left it (jakob 2026-12-22)
