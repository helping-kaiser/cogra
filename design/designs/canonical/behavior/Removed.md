# Removed · `spec:design:behavior-removed`

ALWAYS postDetail.card.removalMark stands in the post's words and pictures' place

ALWAYS postDetail.card.removalMark.line reads Removed by its author GIVEN the post went with its author's account deletion, its content sweep chosen

ALWAYS postDetail.card.removalMark carries the line and the removal's date and no detail

ALWAYS the author's mark never reads like Removed under the platform's rules

ALWAYS postDetail.header carries postDetail.header.back and postDetail.header.menu, whose rows read Save or Unsave, then Cite in a new post, then Cited by, then Opinions on this, then License terms, your own post's menu less Edit, Mark as sensitive and Remove GIVEN the post is the reader's own

WHEN tap postDetail.header.menu -> the sheet rises over the detail with those rows AND NEVER Edit, Mark as sensitive or Remove stands

ALWAYS the post keeps postDetail.card.authorChip, postDetail.card.actionRow.stance, postDetail.card.actionRow.score, postDetail.card.actionRow.comments.count and postDetail.card.actionRow.share

WHEN tap postDetail.card.actionRow.comments -> the thread opens with every response the reader can see in it (jakob 2026-12-21, point 33)

ALWAYS postDetail.header.back names the screen the post was opened from by the post detail's origin table, as Back to feed from the feed, Back to Saved from Saved and Back to the comments from postDetail.refsSheet or postDetail.citedBySheet raised over a comment in the thread, a comment card on a list taking its list's own label (jakob 2026-12-15)

WHEN press postDetail.header.back -> the screen the post was opened from comes back, in the state it was left
