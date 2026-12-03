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

WHEN press system Back -> the platform leaves to wherever the mail link was opened from AND NEVER a CoGra screen opens in its place

WHEN the link's check is refused by its budget -> the line Too many tries. Wait a little, then try again. stands over an outlined Retry in the screen's place, as ResetNew's link check reads it AND NEVER the mark or the heading stands AND NEVER the email is verified

WHEN tap that Retry -> the same link is checked again AND the screen answers as the check does
