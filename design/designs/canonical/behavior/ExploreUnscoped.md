# ExploreUnscoped · `spec:design:behavior-explore-unscoped`

ALWAYS the results region reads Found through people and tags — start with @handle or #tag. where results would stand GIVEN Comments alone is the search filter's kind and the query names no @handle or #tag

ALWAYS no result row stands GIVEN Comments alone is the search filter's kind and the query names no @handle or #tag

ALWAYS the other kinds' results stand, and explore.empty reads Found through people and tags — start with @handle or #tag. after the last row GIVEN Comments is on beside another kind and the query names no @handle or #tag

ALWAYS explore.filterTrigger reads Comments GIVEN Comments alone is the search filter's kind

ALWAYS explore.empty alone reads Found through people and tags — start with @handle or #tag. where results would stand, and no other line stands beside it GIVEN Comments is on beside another kind, the query names no @handle or #tag, and the other kinds found nothing

WHEN the reader types a query scoped by @handle or #tag -> the comments it reaches replace the line

ALWAYS explore.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest and no result row stands (jakob 2026-12-22; 2026-12-23, D)

WHEN press explore.legal.imprint, explore.legal.privacy or explore.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22; 2026-12-23, D)
