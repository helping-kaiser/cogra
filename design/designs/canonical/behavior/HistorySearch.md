# HistorySearch · `spec:design:behavior-history-search`

ALWAYS the matches stand in sections, the people first under history.profilesLabel reading Profiles, then the tags, and then the content, GIVEN the query reaches a person in History and another kind stands beside the people (jakob 2026-12-16, point f)

ALWAYS the people section holds at most three people, the ones the reader first saw most recently among the people the query matches, GIVEN another section stands beside it (jakob 2026-12-16, point f)

ALWAYS history.profilesDoor reads See all profiles and closes the people section GIVEN more than three people in History match and another section stands beside it

ALWAYS no history.profilesDoor stands GIVEN three people in History or fewer match, or the people stand alone

ALWAYS the tags stand in a section of their own under history.tagsLabel reading Tags, after the people and before the content, GIVEN the query reaches a tag in History and another kind stands beside the tags (jakob 2026-12-16, point f)

ALWAYS the tags section holds at most three tags, the ones the reader first saw most recently among the tags the query matches, GIVEN another section stands beside it (jakob 2026-12-16, point f)

ALWAYS history.tagsDoor reads See all tags and closes the tags section GIVEN more than three tags in History match and another section stands beside it

ALWAYS no history.tagsDoor stands GIVEN three tags in History or fewer match, or the tags stand alone

WHEN tap history.tagsDoor -> Tags alone becomes the history's filter kind AND History re-reads once AND history.filterTrigger reads Tags AND history.searchField keeps the query

ALWAYS the tags stand alone, every one the query matches, with no history.tagsLabel and no history.tagsDoor, GIVEN no other kind stands in the matches, Tags alone being the history's filter kind or the filter's other kinds standing nowhere (jakob 2026-12-16, point f)

ALWAYS the content section stands after the people and the tags, ordered by the time the reader first saw each thing, newest first, and never under a caption of its own

ALWAYS every card in the sections is the same card History draws, fully live

WHEN tap history.card.authorChip or history.commentCard.authorChip in the sections on a thing of the reader's own -> NEVER anything changes, as on History (jakob 2026-12-16, his hand-test line 30)

WHEN tap history.profilesDoor -> Profiles alone becomes the history's filter kind AND History re-reads once AND history.filterTrigger reads Profiles AND history.searchField keeps the query

ALWAYS the people stand alone, every one the query matches, with no history.profilesLabel and no history.profilesDoor, GIVEN no other kind stands in the matches, Profiles alone being the history's filter kind or the filter's other kinds standing nowhere (jakob 2026-12-16, point f)

ALWAYS no people section stands GIVEN the history's filter kinds leave Profiles out, and a query by @handle still reaches what the matched people authored

ALWAYS no tags section stands GIVEN the history's filter kinds leave Tags out, and a query by #tag still reaches what carries the matched tags

WHEN the reader empties history.searchField -> History stands whole as the filter has it, ordered by the time the reader first saw each thing, newest first, with no section caption

WHEN history.profileCard is tapped -> that person's profile opens AND its back arrow reads Back to History

WHEN tap history.filterTrigger -> the history's filter sheet opens over History

WHEN tap the back arrow -> the reader's own profile comes back, in the state it was left

ALWAYS the back arrow reads Back to your profile

ALWAYS history.bottomBar keeps lit the slot of the root History was opened from, history.bottomBar.profileSlot

ALWAYS a seen tag that nothing carries keeps its card and its why-line, history.tagCard.nothing reading Nothing carries this tag right now. in the glimpse's place, with no age

ALWAYS a seen tag whose every tagged thing was removed keeps its card and its why-line, history.tagCard.leftOut reading {n} removed things aren't shown., in the singular 1 removed thing isn't shown., in the glimpse's place in the quiet register, its number the count, names no removed thing, and shows no age, as feed.tagCard.leftOut reads (jakob 2026-12-16, point 6)
