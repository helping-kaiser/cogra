# CitedBy · `spec:design:behavior-cited-by`

ALWAYS postDetail.citedBySheet opens over the post detail, the post still open beneath it, GIVEN it was opened from the detail's count line or the detail's menu

ALWAYS postDetail.citedBySheet opens over the host, the list still open beneath it, GIVEN it was opened from the row in a card's menu — the feed, History, Saved, a profile or a tag page

ALWAYS postDetail.citedBySheet lists what cites the post, newest first

ALWAYS postDetail.citedBySheet holds as many postDetail.citedBySheet.citation rows as postDetail.card.citedBy counts

ALWAYS postDetail.citedBySheet stands apart from the tags-and-references sheet, and neither count folds into the other

ALWAYS postDetail.citedBySheet.citation carries the citing artifact's kind mark, postDetail.citedBySheet.citation.mark, its name, postDetail.citedBySheet.citation.name, and the pair its author signed, postDetail.citedBySheet.citation.value, in the reader's reading mode

ALWAYS postDetail.citedBySheet.citation.name reads Removed by its author, its mark's tile empty, and the row stays a door, still counted and in its place, GIVEN its author removed the citing post or comment, one swept with an account its own person deleted included

ALWAYS postDetail.citedBySheet.citation.name reads Removed under the platform's rules in place of Removed by its author, the row otherwise as a removed one stands, GIVEN a passed proposal or CoGra removed the citing post or comment, one swept with an account CoGra ended included

ALWAYS postDetail.citedBySheet.citation.name keeps the citing thing's title or words GIVEN it is a deleted account's and still there

WHEN tap a citing comment's row -> the thread opens on the post the comment answers, landed at the citing comment, scrolled to and highlighted as any deep-linked comment is (jakob 2026-12-21, point 32)

WHEN tap a citing post's row GIVEN the citing post was removed -> the removed post's page opens, its mark standing there (jakob 2026-12-09, hand test H1)

WHEN tap a citing comment's row GIVEN the citing comment was removed -> its thread opens landed at the removed comment's place, the comment standing there as its mark (jakob 2026-12-09, hand test H1b)

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND the post stands open beneath it as it was

ALWAYS postDetail.citedBySheet.empty alone reads Nothing cites this yet GIVEN the sheet's read finds nothing citing the post, as when the menu's row is tapped on a post nothing cites, or the count it was opened from has gone stale

ALWAYS postDetail.citedBySheet holds no postDetail.citedBySheet.citation whose citing post or comment is a hidden person's GIVEN the post or comment it lists for is the reader's own (jakob 2026-12-04, H6; jakob 2026-12-21, point 29, corrected)

ALWAYS postDetail.card.citedBy counts every post and comment that cites the post, whatever its author's distance on the graph, leaving out those of a person the reader hides GIVEN the post is the reader's own (jakob 2026-12-21, point 29, corrected)

WHEN the rows do not arrive -> postDetail.citedBySheet.fault stands in the rows' place under the title, reading Can't reach the server — citations can't load right now. over postDetail.citedBySheet.fault.retry, outlined, from every door that opens the sheet, a comment's too, AND NEVER the sheet changes height (jakob 2026-12-28, answers 142, X10)

WHEN tap postDetail.citedBySheet.fault.retry -> the rows are read again AND postDetail.citedBySheet.loading, Loading…, stands in the fault's place once the read is 200ms late

WHEN the rows have not arrived 200ms after the sheet opened -> postDetail.citedBySheet.loading, Loading…, stands in the rows' place, on the first read as after postDetail.citedBySheet.fault.retry AND NEVER a skeleton row or a spinner appears (round 90, by the form of RefsSheet.md)

ALWAYS postDetail.citedBySheet opens at its full height at once, 88% of the screen, and keeps it whatever arrives, its rows, Nothing cites this yet, Loading… or the fault, GIVEN the door it was opened from carries no number: a card's menu, the post page's menu or its line where the count was not read, and the stream's menu where the count cannot be read (jakob 2026-12-29, answers 147, point 4, for now)
