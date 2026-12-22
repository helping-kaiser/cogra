# RankPath · `spec:design:behavior-rank-path`

ALWAYS the path's facts stand before its steps

ALWAYS the path states what it adds, and no step carries a number of its own

ALWAYS what the path adds prints as every figure on the trace does, two decimals, and two significant digits up to six decimals GIVEN it is not zero and under 0.005 either way

ALWAYS what the path adds reads +0.000001 or −0.000001 GIVEN six decimals would print it as zero and it is not zero

ALWAYS the path's newest age is its last step's

ALWAYS every age on the path reads on the ages ladder

ALWAYS a publish by the post's author counts as a step, its age the post's own

ALWAYS a step is one record, a record with two legs reading as one step that names the thing it passed through, and a comment citing the post the path reached is one step, the comment's one citation record walked whole, from its author through the comment to the cited post, as Cited it in your comment (jakob 2026-12-09, hand test H8; jakob 2026-12-11), and the trace above the steps shows the people and the reached thing's mark, never a thing passed through

ALWAYS a step names the thing the path reached as it, any other post by its title, an untitled post by its kind as your post or @genesis's post, a comment by its kind as your comment or @genesis's comment, a person by their handle and a topic by its #name (jakob 2026-12-09, hand test H8)

ALWAYS a step another person gave names no giver, the trace's faces above the steps telling who gave it

ALWAYS an opinion's step reads Your opinion of @ada, or Opinion of @tobias when another person gave it

ALWAYS a publish's step reads Published it, and a comment reached through its own writing reads Wrote it

ALWAYS a comment's step that passes through the comment to what it answers reads Replied to it

ALWAYS a citation's step reads Cited it in, then the citing post's title, as Cited it in "The long way home", or the citing comment or untitled post by its kind, as Cited it in your comment, or Cited it in @genesis's comment when another person wrote it (jakob 2026-12-09, hand test H8)

ALWAYS a tag's step reads Tagged it, then the topic, as Tagged it #saltmaps

ALWAYS a step of feeling about a topic reads How you feel about #saltmaps, or How they feel about #saltmaps when another person holds it

ALWAYS a step the reader gave reads in the second person GIVEN the feed is the reader's own

ALWAYS every step reads in the form another person's step takes, as Opinion of @ada, and never in the second person GIVEN the feed borrows a view

ALWAYS a step's title stands on one line and is cut at its end with …, no part of it giving way first and nothing running past the row's edge

ALWAYS feedEntry.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press feedEntry.legal.imprint, feedEntry.legal.privacy or feedEntry.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no feedEntry.legal stands GIVEN the reader is signed in
