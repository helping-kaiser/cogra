# SavedSearch · `spec:design:behavior-saved-search`

ALWAYS the matches stand in sections, the people first under saved.profilesLabel reading Profiles and then the content, GIVEN the query reaches a saved person and another kind stands beside the people (jakob 2026-12-16, point f)

ALWAYS the people section holds at most three people, the newest saves among the people the query matches, GIVEN another section stands beside it (jakob 2026-12-16, point f)

ALWAYS saved.profilesDoor reads See all profiles and closes the people section GIVEN more than three saved people match and another section stands beside it

ALWAYS no saved.profilesDoor stands GIVEN three saved people or fewer match, or the people stand alone

ALWAYS the content section stands after the people section, newest first by when the reader saved each thing, and never under a caption of its own

ALWAYS every card in the sections is the same card Saved draws, fully live, and the first row of each one's ⋮ reads Unsave

WHEN tap saved.card.authorChip or saved.commentCard.authorChip in the sections on a thing of the reader's own -> NEVER anything changes, as on Saved (jakob 2026-12-16, his hand-test line 30)

WHEN tap saved.profilesDoor -> Saved narrows to the people the query matches alone, every one, newest save first AND the content section stands away AND saved.searchField keeps the query

ALWAYS the people stand alone, every one the query matches, with no saved.profilesLabel and no saved.profilesDoor, GIVEN no other kind stands in the matches, Saved narrowed to the people or no saved thing matching beside them (jakob 2026-12-16, point f)

WHEN the reader empties saved.searchField -> Saved stands whole, newest first, by when the reader saved each thing, with no section caption

WHEN saved.profileCard is tapped -> that person's profile opens AND its back arrow reads Back to Saved

WHEN tap the back arrow -> the reader's own profile comes back, in the state it was left

ALWAYS the back arrow reads Back to your profile

ALWAYS saved.bottomBar keeps lit the slot of the root Saved was opened from, saved.bottomBar.profileSlot

WHEN the reader changes the query in saved.searchField GIVEN Saved stands narrowed to the people by saved.profilesDoor -> Saved stays narrowed to the people, every one the new query matches, newest save first, with no saved.profilesLabel and no saved.profilesDoor AND NEVER the content section stands, the narrowing holding until the reader empties saved.searchField (jakob 2026-12-17)

ALWAYS the list reads Nothing you've saved carries that name., the line alone over Show everything as on SavedNone, GIVEN Saved stands narrowed to the people by saved.profilesDoor and the query matches no saved person (jakob 2026-12-21, point k)
