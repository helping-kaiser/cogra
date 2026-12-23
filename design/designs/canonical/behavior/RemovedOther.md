# RemovedOther · `spec:design:behavior-removed-other`

ALWAYS postDetail.card.removalMark stands in the post's words and pictures' place, postDetail.card.removalMark.when under its line

ALWAYS postDetail.header carries postDetail.header.back and postDetail.header.menu GIVEN the removed post is another's

WHEN tap postDetail.header.menu -> the sheet rises over the detail with Save or Unsave, then Cite in a new post, then Hide with the author's handle, then Cited by, then Opinions on this, then License terms, then Report at the sheet tail, the reader's post menu

ALWAYS the post keeps postDetail.card.authorChip, postDetail.card.actionRow.stance, postDetail.card.actionRow.score, postDetail.card.actionRow.comments.count and postDetail.card.actionRow.share

WHEN tap postDetail.card.actionRow.comments -> the thread opens with every response the reader can see in it (jakob 2026-12-21, point 33)

ALWAYS postDetail.header.back names the screen the post was opened from by the post detail's origin table, as Back to feed from the feed, Back to the profile from a card on another's profile and Back to the comments from postDetail.refsSheet or postDetail.citedBySheet raised over a comment in the thread, a comment card on a list taking its list's own label (jakob 2026-12-15)

WHEN press postDetail.header.back -> the screen the post was opened from comes back, in the state it was left

ALWAYS postDetail.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press postDetail.legal.imprint, postDetail.legal.privacy or postDetail.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no postDetail.legal stands GIVEN the reader is signed in
