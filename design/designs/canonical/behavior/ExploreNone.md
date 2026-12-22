# ExploreNone · `spec:design:behavior-explore-none`

ALWAYS the results read Nothing carries that name. GIVEN the query matches nothing

WHEN the reader types a name something carries -> the results replace the empty state

ALWAYS a query scoped by a handle nobody holds takes this empty state and its line, and never a line of its own

ALWAYS explore.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press explore.legal.imprint, explore.legal.privacy or explore.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no explore.legal stands GIVEN the reader is signed in
