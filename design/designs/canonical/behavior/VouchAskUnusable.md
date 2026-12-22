# VouchAskUnusable · `spec:design:behavior-vouch-ask-unusable`

ALWAYS the page opens before the reader commits to anything GIVEN the ask link can stage nobody right now

ALWAYS the page opens only for a member or a guest GIVEN the reader is neither the person asking nor an applicant

WHEN the ask link opens GIVEN the reader is an applicant or the person asking -> the reader's own case answers where app-open lands for them, with its snackbar AND NEVER this page opens

WHEN press Set on the ask's pad GIVEN the link turned unusable since the ask opened -> this page opens with the case for the link's new state AND NEVER anything is signed

ALWAYS the page names nobody but the person asking

ALWAYS the page wears no error colour

ALWAYS the heading reads @noor is already in and the way on is See @noor's profile GIVEN the person has landed

WHEN tap See @noor's profile -> the person's profile opens

WHEN tap the back arrow -> the state the link opened over comes back AND NEVER anything is staged

WHEN tap the back arrow GIVEN the link opened the app cold -> the feed's root opens

ALWAYS vouchAsk.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press vouchAsk.legal.imprint, vouchAsk.legal.privacy or vouchAsk.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no vouchAsk.legal stands GIVEN the reader is signed in
