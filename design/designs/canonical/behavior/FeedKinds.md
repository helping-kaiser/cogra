# FeedKinds · `spec:design:behavior-feed-kinds`

ALWAYS every feed card's row reads the opinion, then the score, then the kind's own act, then the share GIVEN the card is a post's, a comment's or a tag's

ALWAYS a person's feed card's row reads the opinion, then the score, then the share, its act's slot waiting for chats

ALWAYS a feed card's score is the figure the latest fetch of its thing found — the reader's own last feed fetch, or its trace's fetch since — whatever kind the card is

ALWAYS nothing re-reads one card's standing in the background — the score's tap, which opens the trace and fetches its paths, is the only fetch of one thing's standing

WHEN the trace's fetch finds other than the card's score -> the card's score reads what it found, a dash still opening the trace where it found no paths AND NEVER the figure it wore before AND NEVER the feed re-orders

WHEN the feed is fetched again GIVEN a card's score reads what its trace's fetch found -> the card's score reads what that fetch computed

ALWAYS a feed card's score slot stands bare only for a thing still settling and reads zero only for a severed one, the dash standing for every other figure not computed

ALWAYS a feed card's score prints two decimals and never more, rounded half away from zero, whatever kind the card is

ALWAYS a feed card's score reads 0.01, or −0.01 below zero, GIVEN its computed figure is not zero and under 0.005 either way, so the slot reads 0.00 only for a severed one

ALWAYS a screen reader reads the score's printed figure after Feed score, never the computed one

ALWAYS a reply is a comment targeting a comment: as standalone content a reply card may appear in any feed, and the under-card reply expansion never appears in a feed

ALWAYS feed.commentCard carries no view-replies line

WHEN feed.commentCard.target is tapped GIVEN it names a post -> the post it answers opens AND its back arrow reads Back to feed

WHEN feed.commentCard.target is tapped GIVEN it names a comment -> the post's comment section opens scrolled to the comment it names

WHEN feed.commentCard is tapped outside feed.commentCard.target and its own controls -> the post's comment section opens scrolled to that comment

WHEN feed.commentCard.actionRow.reply is tapped -> the post's comment section opens scrolled to that comment AND the reply composer opens aimed at that comment

ALWAYS feed.commentCard.actionRow.reply stands at full strength for an applicant as for anyone, the door to reading the thread

WHEN feed.commentCard.actionRow.reply is tapped GIVEN the reader is an applicant -> the post's comment section opens scrolled to that comment AND its Add a comment foot and every Reply wear the locked look, answering You can comment once you're in. AND NEVER the reply composer opens

ALWAYS the comments sheet a feed card raises is postDetail.threadSheet, the thread drawn once, one path wherever it is raised

ALWAYS the tags-and-references sheet a feed card raises is postDetail.refsSheet, the sheet drawn once, one path wherever it is raised

WHEN feed.tagCard.actionRow.compose, Tag a new post with it, is tapped -> the post composer opens as New post opens it, at its first stage or, with a draft kept on this device, under the draft card, whose Continue takes the tag into the draft AND the tag rides staged among the new post's tags

ALWAYS feed.tagCard.actionRow.compose wears the locked look, at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN feed.tagCard.actionRow.compose is tapped GIVEN the reader is an applicant -> feed.snackbar reads You can post once you're in. AND NEVER the composer opens
