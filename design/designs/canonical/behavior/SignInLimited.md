# SignInLimited · `spec:design:behavior-sign-in-limited`

WHEN the sign-in is refused by the login backoff or by the per-connection window, one answer the device cannot tell apart -> the line Too many tries in a row. Wait a moment, then try again. stands above Sign in AND the fields keep what was typed AND NEVER either field is marked

ALWAYS the line names no figure and no countdown

ALWAYS the line reads the same whether or not the email has an account

ALWAYS Sign in stays enabled while the line stands

WHEN typing in either field GIVEN the line stands -> the line stands AND NEVER it goes before the next press of Sign in

ALWAYS the header's arrow reads Back and is a link, never history, to Landing on the web and to the bare view in the app GIVEN the sign-in did not open from the join layer over the signed-in state and does not stand as the app's signed-out first screen

WHEN press the header's back arrow GIVEN the sign-in opened from the join layer over the signed-in state -> the join layer comes back AND NEVER FeedBare opens

WHEN press the header's back arrow GIVEN the sign-in did not open from the join layer over the signed-in state, on the web -> Landing opens (jakob 2026-12-21, L2)

WHEN press the password's reveal control GIVEN the password is hidden -> the password shows AND the control is named Hide password

WHEN press the password's reveal control GIVEN the password shows -> the password hides AND the control is named Show password

WHEN tap Don't remember this account on this device -> the box flips AND nothing else changes

ALWAYS On Android? Download the app (APK) stands only on the web, and the app never carries it

WHEN tap On Android? Download the app (APK) -> the browser downloads the app

WHEN tap Forgot password? -> Reset opens

WHEN tap New here? Enter your invite GIVEN no invite link is held -> InviteEntry opens

WHEN tap New here? Enter your invite GIVEN a live invite link is held -> Join opens with the link in hand AND NEVER the invite door is shown

WHEN tap New here? Enter your invite GIVEN the invite link held no longer works -> JoinInvalid opens

WHEN tap Just looking? Browse the feed -> FeedBare opens

WHEN press Sign in -> Sign in refuses a second press until the sign-in answers AND NEVER Sign in dims

WHEN the sign-in has not answered 200ms after the press -> Sign in reads Signing in… AND NEVER a spinner appears

WHEN press Sign in GIVEN the backoff has not passed -> the line stays as it stands

WHEN the sign-in is taken GIVEN the backoff has passed -> the line goes AND the app opens where app-open lands for that account in its state, as SignIn's own sign-in lands

WHEN the sign-in is refused for its email and password GIVEN the backoff has passed -> the line reads That email and password don't match. in the same place

WHEN press Sign in GIVEN no answer reaches the device -> the fields keep what was typed AND the line That didn't send. Try again. stands above Sign in AND Sign in stays, the retry

WHEN press Sign in GIVEN the server answers INTERNAL or a BAD_INPUT naming no field -> the fields keep what was typed AND the line That didn't go through. Try again. stands above Sign in AND Sign in stays, the retry

ALWAYS a line the server answered stands until the next press of Sign in, and only a field's local format line re-checks as the text changes

WHEN no answer has come 5s after the press of Sign in -> Sign in still reads Signing in… AND NEVER a slow line or a progress indicator appears

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Sign in until its answer comes — an entry form keeps its exits held while it submits, the named exception to Close (jakob 2026-11-11)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back GIVEN the sign-in did not open from the join layer over the signed-in state -> the screen the header's back arrow links to opens, exactly as the arrow's press opens it AND NEVER Back walks the history instead

WHEN press system Back GIVEN the sign-in opened from the join layer over the signed-in state -> the join layer comes back, exactly as the arrow's press brings it back AND NEVER FeedBare opens

WHEN press the header's back arrow GIVEN the sign-in did not open from the join layer over the signed-in state, in the app -> FeedBare opens

ALWAYS signIn.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press signIn.legal.imprint, signIn.legal.privacy or signIn.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen with every field as the reader left it (jakob 2026-12-22)
