# ExploreSearch · `spec:design:behavior-explore-search`

WHEN the reader types in explore.searchField -> the results refine as the reader types

ALWAYS explore.searchField and the trigger row under it collapse together on the way down and return together on the way up, as History's search top does

ALWAYS full matches stand before partial matches, a full match being a name or title equal to the query, case aside, each tier ordered by the reader's ranker and never newest by default GIVEN the order is Ranked

ALWAYS what the ranker cannot score stands behind a visible seam, newest first GIVEN the order is Ranked

ALWAYS the results stand in the search's sections, people, then topics, then content, under either order

ALWAYS each section stands under its caption, explore.tagsLabel reading Tags over the tags and explore.contentLabel reading Posts and comments over the content, under either order, GIVEN more than one kind stands in the results, Posts and Comments counting as two, whatever the filter names (jakob 2026-12-16, points 3 and 27)

ALWAYS each section stands its own ranked head and then its own rest, and explore.seam closes the head of each section that has a rest, one per section, keyed people, tags or content GIVEN the order is Ranked

ALWAYS the tags section holds at most three tags, the first three by the search's order, GIVEN another section stands beside it (jakob 2026-12-16; standing beside another, point 27)

ALWAYS explore.tagsDoor reads See all tags and closes the tags section GIVEN more than three tags match and another section stands beside it

ALWAYS no explore.tagsDoor stands GIVEN three tags or fewer match, or the tags stand alone

ALWAYS a tag past the tags' seam still counts toward the section's three, and the seam stands before explore.tagsDoor

WHEN tap explore.tagsDoor -> Tags alone becomes the search filter's kind AND the search re-queries once AND explore.filterTrigger reads Tags

ALWAYS the tags stand alone, every one the query matches, with no explore.tagsLabel and no explore.tagsDoor, GIVEN no other kind stands in the results, Tags alone being the filter's kind or the filter's other kinds standing nowhere, as plain text with Tags and Comments chosen shows the tags alone (jakob 2026-12-16, points 3 and 27)

ALWAYS the content stands with no explore.contentLabel GIVEN one kind alone stands in the results, posts or comments, as plain text with Posts and Comments chosen shows the posts alone, comments being found only under an @handle or #tag (jakob 2026-12-16, points 3 and 27)

ALWAYS explore.searchField.clear stands at the field's end, spoken Clear search, GIVEN a query stands in explore.searchField

WHEN tap explore.searchField.clear -> the query empties AND explore.searchField keeps the focus AND Explore at rest stands again with its recent searches

ALWAYS a row past the seam but a tag or a person shows its age in place of its rank, in the one age ladder: now, 35m, 2h, 3d up to 30 days, then the date as 06.09.2024

ALWAYS a tag or a person row past the seam carries nothing on its right edge

ALWAYS a ranked row carries its viewer-relative rank on its right edge beside the score's graph glyph

ALWAYS a tag result carries the reader's rank and never a use count GIVEN the order is Ranked

ALWAYS explore.filterTrigger reads Everything GIVEN the search filter is at its default

ALWAYS explore.filterTrigger's spoken name is its reading followed by what the search shows

ALWAYS search matches names and titles, and never a body, a description or a bio

ALWAYS plain text matches a person when any word of their display name or their handle starts with what is typed, as Mod finds Genesis Moderator and enesis finds nobody, and never needs an @

ALWAYS plain text matches a post when any word of its title or of its author's display name starts with what is typed, and never needs an @, while a handle match brings the person alone, what they made following only the @

ALWAYS a comment result appears only for a query scoped by @handle or #tag

ALWAYS an indirect result's second line names the target it was found through

ALWAYS search returns no item, offer or message rows

WHEN the query is a bare @handle with no text after it -> the people whose handle starts with what is typed stand first, as @sol surfaces @solarium, AND the things those people authored follow them AND NEVER the full handle is needed

WHEN the query is a bare #tag with no text after it -> the tags whose name starts with what is typed stand first AND the things that carry those tags follow them

ALWAYS a query scoped by @handle reaches every person whose handle starts with what is typed, and never needs the full handle

ALWAYS a query scoped by #tag reaches the things that carry the tag, the tag page's own set, its text matching a carried post's title and a carried comment's target's title

ALWAYS a query scoped by @handle also returns the tags that person tagged with, each reading tagged by @sol on its second line

ALWAYS a reply found under @handle is found through its thread's root post, its second line reading on and the root post's title

ALWAYS a query scoped by @handle with text after it returns no profile row

ALWAYS a sensitive result stands as the reader's sensitive setting has it, as the text T tile and never its cover, its title readable

ALWAYS a removed thing never matches

ALWAYS still-settling content is searchable, and its row shows nothing extra

WHEN tap a post result whose clip is at least as tall as it is wide -> the stream opens on that clip, the search's post results narrowed to their portrait and square clips in the results' order, as Reel.md carries them, AND reel.backDisc reads Back to the search (jakob 2026-12-16, point 9)

WHEN a keystroke refines the query -> the rows on screen stay readable until the answer AND NEVER Loading… shows within 200ms

WHEN the refine has not answered 200ms after the keystroke -> Loading… shows, by the loading ladder

WHEN the reader scrolls to the end of the content's loaded rows GIVEN more content matches -> the next rows join the content section in place, one continuous list AND NEVER a second explore.contentLabel, a door or a page control stands (jakob 2026-12-16)

WHEN a refine fails GIVEN rows are on screen -> the rows stay AND Couldn't load more with Retry stands at the head of the results

WHEN a read fails GIVEN nothing is loaded -> Can't reach the server — results can't load right now. over an outlined Retry stands in the results' place AND NEVER the line says try again

WHEN tap Retry -> the failed read is asked again

ALWAYS a guest's results stand newest first, each row but a tag or a person with its age, no row with a rank, and no explore.seam stands GIVEN the reader is a guest

ALWAYS an applicant's search reads as a member's

ALWAYS the order is Newest GIVEN the ranker does not serve the search yet

ALWAYS full matches stand before partial matches, each tier newest first GIVEN the order is Newest

ALWAYS explore.seam is absent and no row carries a rank GIVEN the order is Newest

ALWAYS every result but a tag or a person carries its age on its right edge, in the one ladder of ages GIVEN the order is Newest

ALWAYS a tag or a person result carries nothing on its right edge, never an age, a rank or a use count GIVEN the order is Newest

ALWAYS explore.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and is the last line of the collapsing top, leaving and returning with it GIVEN the reader is a guest (jakob 2026-12-22; 2026-12-23, D)

WHEN press explore.legal.imprint, explore.legal.privacy or explore.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this page where the reader left it (jakob 2026-12-22; 2026-12-23, D)
