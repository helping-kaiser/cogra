# CommentRefsSheet · `spec:design:behavior-comment-refs-sheet`

WHEN tap postDetail.threadSheet.commentCard.tagsLine.counts -> postDetail.refsSheet rises over the thread, stacked, AND the thread stands beneath its wash

ALWAYS postDetail.refsSheet holds the comment's every signed tag and reference as one row, its mark, its name and its signed pair, as the post's sheet holds the post's

ALWAYS postDetail.refsSheet.title reads Tags & references

WHEN tap a tag row -> the tag's page opens

WHEN tap a post's reference row -> the cited post opens

ALWAYS a row whose post or comment was removed stands as the post's sheet draws it, Removed by its author in the name's place, and opens as there: the removed post's page, or the removed comment's thread at its place (jakob 2026-12-09, hand test H1, H1b)

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND the thread stands as it was left

WHEN the sheet opens -> postDetail.refsSheet stands at its final height at once, its rows' place as tall as the card's tag and reference counts AND NEVER the sheet grows when the rows arrive

WHEN the rows have not arrived 200ms after the sheet opened -> postDetail.refsSheet.loading stands in the rows' place, reading Loading… AND NEVER a skeleton row or a spinner appears

WHEN the rows do not arrive -> postDetail.refsSheet.fault stands in the rows' place under the title, reading Can't reach the server — references can't load right now. over postDetail.refsSheet.fault.retry, outlined AND NEVER the sheet changes height

WHEN tap postDetail.refsSheet.fault.retry -> the rows are read again AND Loading… stands in the fault's place once the read is 200ms late

ALWAYS the rows scroll inside the sheet GIVEN they outgrow its ceiling
