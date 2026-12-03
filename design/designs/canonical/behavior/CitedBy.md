# CitedBy · `spec:design:behavior-cited-by`

ALWAYS postDetail.citedBySheet opens over the post detail, the post still open beneath it, GIVEN it was opened from the detail's count line or the detail's menu

ALWAYS postDetail.citedBySheet opens over the host, the list still open beneath it, GIVEN it was opened from the row in a card's menu — the feed, History, Saved, a profile or a tag page

ALWAYS postDetail.citedBySheet lists what cites the post, newest first

ALWAYS postDetail.citedBySheet holds as many postDetail.citedBySheet.citation rows as postDetail.card.citedBy counts

ALWAYS postDetail.citedBySheet stands apart from the tags-and-references sheet, and neither count folds into the other

ALWAYS postDetail.citedBySheet.citation carries the citing artifact's kind mark, postDetail.citedBySheet.citation.mark, its name, postDetail.citedBySheet.citation.name, and the pair its author signed, postDetail.citedBySheet.citation.value, in the reader's reading mode

ALWAYS postDetail.citedBySheet.citation.name reads Removed by its author, its mark's tile empty, and the row opens nothing, still counted and in its place, GIVEN the citing post or comment was removed, a deleted account's swept one included

ALWAYS postDetail.citedBySheet.citation.name reads Removed under the platform's rules in place of Removed by its author, the row otherwise as a removed one stands, GIVEN a passed proposal removed the citing post or comment

ALWAYS postDetail.citedBySheet.citation.name keeps the citing thing's title or words GIVEN it is a deleted account's and still there

WHEN tap a citing comment's row -> the thread opens on the post the comment answers

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND the post stands open beneath it as it was

ALWAYS postDetail.citedBySheet.empty alone reads Nothing cites this yet GIVEN the sheet's read finds nothing citing the post, as when the menu's row is tapped on a post nothing cites, or the count it was opened from has gone stale
