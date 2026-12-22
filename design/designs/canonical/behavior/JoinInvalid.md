# JoinInvalid · `spec:design:behavior-join-invalid`

WHEN a link pasted at the invite door is read and refused as unusable -> JoinInvalid opens with This invite can't be used anymore AND the field and its ways out stand as the door's

WHEN press Sign in or join, the band's or a guest gate's, GIVEN the invite link held no longer works -> JoinInvalid opens

WHEN tap New here? Enter your invite on the sign-in screen GIVEN the invite link held no longer works -> JoinInvalid opens

WHEN the registration on Join is refused because its invite link can no longer be used -> JoinInvalid opens

WHEN a dead invite link is opened from outside the app -> the landing stands unchanged AND the snackbar reads This invite link has expired. once AND NEVER JoinInvalid opens

WHEN a dead invite link is opened GIVEN the reader is signed in -> the reader stays where they were AND the snackbar reads This invite link has expired. AND NEVER anything else moves

ALWAYS the paragraph promises nothing about an account made earlier

ALWAYS the header's arrow reads Back and is a link, never history, to Landing on the web and to the bare view in the app (jakob 2026-12-21, L1-19)

WHEN press the header's back arrow GIVEN the screen stands on the web -> Landing opens (jakob 2026-12-21, L1-19)

WHEN press Continue -> Continue refuses a second press until the link check answers AND NEVER Continue dims

WHEN the link check has not answered 200ms after the press -> Continue reads Continuing… AND NEVER a spinner appears

WHEN a different link pasted here checks out -> Join opens holding that link, with its inviter's face and name

WHEN the link pasted here is still unusable -> JoinInvalid stands AND NEVER the screen moves

WHEN press Continue GIVEN no answer reaches the device -> the field keeps what was pasted AND the line That didn't send. Try again. stands above Continue AND Continue stays, the retry

WHEN press Continue GIVEN the server answers INTERNAL -> the field keeps what was pasted AND the line That didn't go through. Try again. stands above Continue AND Continue stays, the retry

WHEN tap Already have an account? Sign in -> SignIn opens

WHEN tap Just looking? Browse the feed -> FeedBare opens

WHEN no answer has come 5s after the press of Continue -> Continue still reads Continuing… AND NEVER a slow line or a progress indicator appears

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Continue until its answer comes — an entry form keeps its exits held while it submits, the named exception to Close (jakob 2026-11-11)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back -> the screen the header's back arrow links to opens, exactly as the arrow's press opens it AND NEVER Back walks the history instead

ALWAYS Continue stands disabled with no line above it and its spoken description reads Waiting for your invite link GIVEN Invite link is empty

WHEN the first character is typed in Invite link -> Continue wakes AND its spoken description Waiting for your invite link goes

WHEN press the header's back arrow GIVEN the screen stands in the app -> FeedBare opens

ALWAYS inviteEntry.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press inviteEntry.legal.imprint, inviteEntry.legal.privacy or inviteEntry.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen with every field as the reader left it (jakob 2026-12-22)
