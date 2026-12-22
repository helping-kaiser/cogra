# VouchAskInvalid · `spec:design:behavior-vouch-ask-invalid`

ALWAYS the page opens GIVEN the ask link's id resolves to nobody, the reader signed in or not

ALWAYS the paragraph names no cause for the dead link

ALWAYS the page wears no error colour

ALWAYS the back arrow is the page's only way out, with no field and no other way on

WHEN tap the back arrow -> the state the link opened over comes back

WHEN tap the back arrow GIVEN the link opened the app cold -> the feed's root opens

ALWAYS vouchAsk.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press vouchAsk.legal.imprint, vouchAsk.legal.privacy or vouchAsk.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no vouchAsk.legal stands GIVEN the reader is signed in
