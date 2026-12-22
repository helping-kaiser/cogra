# VouchAsk · `spec:design:behavior-vouch-ask`

ALWAYS the ask lands with the pad closed

ALWAYS the ask names the person asking and nobody else, and gives no reason

ALWAYS the person asking wears a monogram and never a picture

ALWAYS the ask carries its card and its way back and nothing else, no band, no bar and no feed

WHEN an ask link opens GIVEN a member with a usable link, or a guest -> this page opens with the pad closed AND NEVER anything is staged by the opening

WHEN an ask link opens GIVEN the reader is an applicant -> the reader lands where app-open lands for them AND the snackbar reads You can vouch once you're in. AND NEVER this page opens

WHEN an ask link opens GIVEN the reader is the asker -> the reader lands where app-open lands for them AND the snackbar reads That's your own ask link — send it to someone who's already in. AND NEVER this page opens

WHEN an ask link opens GIVEN a member who already has the asker in their queue -> Invites opens where that row is AND the snackbar reads @noor is already waiting in your invites. AND NEVER this page opens

WHEN tap the stance affordance GIVEN a member -> the pad blooms over the ask at the standing low default AND NEVER at a value the link carried

WHEN tap the stance affordance GIVEN a guest -> the guest gate rises over the ask AND NEVER the pad opens

WHEN a guest signs in from the gate over the ask -> the ask comes back

WHEN a press-and-hold on the stance affordance reaches 500ms GIVEN a member -> the modest positive +0.10 / +0.10 is signed without the pad AND the affordance refuses a second press-and-hold until the signing answers AND NEVER a value the link carried is signed AND NEVER the face moves before the signature is taken

WHEN a press-and-hold on the stance affordance reaches 500ms GIVEN a member and the asker is not fully registered yet -> the application is staged AND the modest positive +0.10 / +0.10 is kept as a kept approval AND Invites opens where that row is AND the snackbar reads @noor has to finish registering before you can approve AND NEVER anything is signed

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around the affordance's face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing is taken -> the vouch is signed AND Invites opens with the person now this member's to have vouched in AND the snackbar reads Signed, still settling. Current opinion with the pick's face

WHEN the hold's signing does not go through -> the affordance's face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> the affordance's face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

WHEN press and hold the stance affordance GIVEN a guest -> the guest gate rises over the ask, as a tap raises it AND NEVER anything is signed

ALWAYS the header's arrow reads a plain Back, with no origin noun

WHEN tap Not now -> the state the link opened over comes back AND nothing is signed AND the ask still stands

WHEN tap the back arrow -> the state the link opened over comes back AND nothing is signed AND the ask still stands

WHEN tap Not now GIVEN the link opened the app cold -> the feed's root opens AND nothing is signed

WHEN tap the back arrow GIVEN the link opened the app cold -> the feed's root opens AND nothing is signed

WHEN an ask link opens GIVEN the reader is an applicant or the asker and the link cannot stage anyone right now -> the reader's own case answers, at app-open with its snackbar AND NEVER VouchAskUnusable opens

ALWAYS the same ask link opens this page again for every reader it was sent to GIVEN its application can still be staged

ALWAYS vouchAsk.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press vouchAsk.legal.imprint, vouchAsk.legal.privacy or vouchAsk.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no vouchAsk.legal stands GIVEN the reader is signed in
