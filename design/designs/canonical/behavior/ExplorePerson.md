# ExplorePerson · `spec:design:behavior-explore-person`

ALWAYS the results stand in sections, the people first under explore.profilesLabel reading Profiles and then the content, GIVEN the query reaches a person and another kind stands beside the people (jakob 2026-12-16, points 3 and 27)

ALWAYS the people section holds at most three people, the first three by the search's order, GIVEN another section stands beside it (jakob 2026-12-16, point 27)

ALWAYS explore.profilesDoor reads See all profiles and closes the people section GIVEN more than three people match and another section stands beside it

ALWAYS no explore.profilesDoor stands GIVEN three people or fewer match, or the people stand alone

ALWAYS the content after the people section stands by the search's own order, its full matches first and its seam where the order is Ranked, under explore.contentLabel reading Posts and comments

ALWAYS the tags stand as their own section between the people and the content, under explore.tagsLabel reading Tags, held to three and closed by explore.tagsDoor as ExploreSearch has it

ALWAYS explore.seam stands once in each section that has an unscored rest, keyed by the section, the people's before explore.profilesDoor, GIVEN the order is Ranked

ALWAYS a person past the people's seam carries nothing on its right edge and still counts toward the section's three

WHEN tap explore.profilesDoor -> Profiles alone becomes the search filter's kind AND the search re-queries once AND explore.filterTrigger reads Profiles

ALWAYS the people stand alone, every one the query matches, with no explore.profilesLabel and no explore.profilesDoor, GIVEN no other kind stands in the results, Profiles alone being the filter's kind or the filter's other kinds standing nowhere, as plain text with Profiles and Comments chosen shows the people alone (jakob 2026-12-16, points 3 and 27)

ALWAYS no people section stands GIVEN the search filter's kinds leave Profiles out, and a query by @handle still reaches what the matched people authored

ALWAYS a person's result row leads with their avatar, reads their display name over their @handle and carries their viewer-relative rank on its right edge beside the score's graph glyph GIVEN the order is Ranked

ALWAYS a person's result row carries nothing on its right edge, never an age or a rank GIVEN the order is Newest

WHEN tap a person's result row GIVEN the person is not the reader -> that person's profile opens AND its back arrow reads Back to the search

WHEN tap a person's result row GIVEN the person is the reader -> the reader's own profile opens

WHEN tap a post result whose clip is at least as tall as it is wide -> the stream opens on that clip, the search's post results narrowed to their portrait and square clips in the results' order, as ExploreSearch has it, AND reel.backDisc reads Back to the search (jakob 2026-12-16, point 9)
