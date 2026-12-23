# InviteEntryError · `spec:design:behavior-invite-entry-error`

WHEN press Continue GIVEN nothing in the field reads as a link -> the field's line reads That doesn't look like an invite link. AND the field takes the error state AND the field keeps what was typed AND NEVER the heading or the intro changes

ALWAYS the error line names the link and never a code

WHEN typing in the field GIVEN the field carries its error line -> the field re-checks what is typed as it changes AND the line goes once the text reads as a link

ALWAYS the header's arrow reads Back and is a link, never history, to Landing on the web and to the bare view in the app GIVEN no signed-in state stands behind the screen

WHEN press the header's back arrow GIVEN the screen stands on the web and no signed-in state stands behind it -> Landing opens (jakob 2026-12-21, L2)

WHEN press Continue -> Continue refuses a second press until the link check answers AND NEVER Continue dims

WHEN the link check has not answered 200ms after the press -> Continue reads Continuing… AND NEVER a spinner appears

WHEN the link checks out -> Join opens holding the link, with the inviter's face and name

WHEN the link is read and refused as unusable -> JoinInvalid opens

WHEN press Continue GIVEN the text still reads as no link -> the line stands in place AND NEVER the screen changes

WHEN press Continue GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Continue AND Continue stays, the retry

WHEN press Continue GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Continue AND Continue stays, the retry

WHEN tap Already have an account? Sign in -> SignIn opens

WHEN tap Just looking? Browse the feed -> FeedBare opens

WHEN no answer has come 5s after the press of Continue -> Continue still reads Continuing… AND NEVER a slow line or a progress indicator appears

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Continue until its answer comes — an entry form keeps its exits held while it submits, the named exception to Close (jakob 2026-11-11)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Continue stands disabled with no line above it and its spoken description reads Waiting for your invite link GIVEN Invite link is empty

WHEN the first character is typed in Invite link -> Continue wakes AND its spoken description Waiting for your invite link goes

WHEN press the header's back arrow GIVEN the screen stands in the app and no signed-in state stands behind it -> FeedBare opens

WHEN press the header's back arrow GIVEN the screen opened over the signed-in state -> the layer closes onto the signed-in state, untouched, as Join's does (jakob 2026-12-22)

ALWAYS inviteEntry.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press inviteEntry.legal.imprint, inviteEntry.legal.privacy or inviteEntry.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen with every field as the reader left it (jakob 2026-12-22)
