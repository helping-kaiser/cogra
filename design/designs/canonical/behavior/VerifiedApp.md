# VerifiedApp · `spec:design:behavior-verified-app`

WHEN the verification mail's link is opened where App Links hand the URL to the app -> VerifiedApp opens AND the email is verified, the link being the proof

ALWAYS the screen carries no field, and never asks for the link's secret to be pasted by hand

ALWAYS the screen carries no header and no back arrow

ALWAYS the mark, the heading and the line stand centred, and Go to the feed is a text button, the one way on

WHEN press Go to the feed GIVEN the application is still running -> ApplicantFeed opens with the task cards still left

WHEN press Go to the feed GIVEN the account is already a member -> Feed opens

ALWAYS the way on reads Sign in GIVEN the app holds no session

WHEN press Sign in GIVEN the app holds no session -> SignIn opens AND the verification has landed anyway

WHEN the link is opened GIVEN the app is signed in to a different account -> the link verifies the account it belongs to AND NEVER the app switches accounts

WHEN press Go to the feed GIVEN the app is signed in to a different account -> the app opens where app-open lands for the signed-in account

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back GIVEN the mail link opened the app and no CoGra screen stood before this one -> the platform leaves to wherever the mail link was opened from AND NEVER a CoGra screen opens in its place

WHEN press system Back GIVEN the mail link opened this screen over the app as it was running -> the screen closes onto the app as it stood, untouched AND NEVER the platform leaves the app (jakob 2026-12-22)

WHEN the link's check is refused by its rate limit -> verify.fault reads Too many tries. Wait a little, then try again. over verify.fault.retry, outlined and reading Retry, leading the screen as ResetNew's link check reads it AND NEVER verify.mark or verify.title stands AND NEVER the email is verified

WHEN the link's check gets no answer -> verify.fault reads Can't reach the server — this link can't be checked right now. over verify.fault.retry, the reset link's own line, leading the screen AND NEVER verify.mark or verify.title stands AND NEVER the email is verified

WHEN tap verify.fault.retry -> the same link is checked again AND the screen answers as the check does

ALWAYS verify.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN no session is on this device (jakob 2026-12-22)

WHEN press verify.legal.imprint, verify.legal.privacy or verify.legal.terms GIVEN no session is on this device -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen (jakob 2026-12-22)

ALWAYS no verify.legal stands GIVEN a session is on this device
