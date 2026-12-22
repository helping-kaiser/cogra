# Verified · `spec:design:behavior-verified`

WHEN the verification mail's link is opened in a browser -> Verified opens AND the email is verified, the link being the proof

ALWAYS the verification lands whether or not this browser holds a CoGra session

ALWAYS the screen carries no header and no back arrow

ALWAYS the mark, the heading and the line stand centred, and Back to CoGra is a text button, the one way on

WHEN press Back to CoGra GIVEN the application is still running -> ApplicantFeed opens

WHEN press Back to CoGra GIVEN the account is already a member -> Feed opens

WHEN press Back to CoGra GIVEN this browser holds no CoGra session -> SignIn opens AND NEVER the button's words change

WHEN the link is opened GIVEN this browser is signed in to a different account -> the link verifies the account it belongs to AND NEVER the browser switches accounts

WHEN press Back to CoGra GIVEN this browser is signed in to a different account -> CoGra opens where app-open lands for the signed-in account

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back GIVEN the mail link opened the app and no CoGra screen stood before this one -> the platform leaves to wherever the mail link was opened from AND NEVER a CoGra screen opens in its place

WHEN press system Back GIVEN the mail link opened this screen over the app as it was running -> the screen closes onto the app as it stood, untouched AND NEVER the platform leaves the app (jakob 2026-12-22)

WHEN the link's check is refused by its rate limit -> verify.fault reads Too many tries. Wait a little, then try again. over verify.fault.retry, outlined and reading Retry, leading the screen as ResetNew's link check reads it AND NEVER verify.mark or verify.title stands AND NEVER the email is verified

WHEN the link's check gets no answer -> verify.fault reads Can't reach the server — this link can't be checked right now. over verify.fault.retry, the reset link's own line, leading the screen AND NEVER verify.mark or verify.title stands AND NEVER the email is verified

WHEN tap verify.fault.retry -> the same link is checked again AND the screen answers as the check does

ALWAYS verify.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN no session is on this device (jakob 2026-12-22)

WHEN press verify.legal.imprint, verify.legal.privacy or verify.legal.terms GIVEN no session is on this device -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen (jakob 2026-12-22)

ALWAYS no verify.legal stands GIVEN a session is on this device
