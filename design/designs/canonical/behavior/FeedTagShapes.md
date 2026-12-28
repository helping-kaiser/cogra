# FeedTagShapes · `spec:design:behavior-feed-tag-shapes`

ALWAYS feed.tagCard's why-line names the people the tag reaches the reader through: the first person after the reader on each of its strongest paths, in the paths' strongest-first order, each named once

ALWAYS feed.tagCard's why-line reads Reaches you through @ada GIVEN the tag reaches the reader through one person

ALWAYS feed.tagCard's why-line reads Reaches you through @ada and @tobias GIVEN the tag reaches the reader through two people

ALWAYS feed.tagCard's why-line names the first person and counts the rest, as in Reaches you through @ada and 3 others GIVEN the tag reaches the reader through more than two people

ALWAYS feed.tagCard's why-line compresses to Through with the strongest path's person GIVEN the full line does not fit its one line

ALWAYS a handle that does not fit even the compressed why-line ellipsizes

ALWAYS feed.tagCard's glimpse line reads the newest thing's author alone GIVEN one thing carries the tag

ALWAYS feed.tagCard's glimpse line reads the newest thing's author, then how many more, as in @tobias · and 2 more GIVEN more than one thing carries the tag

ALWAYS the glimpse's how-many-more counts the things carrying the tag beside the newest one, removed things included, their content redacted but the things still there

ALWAYS feed.tagCard's glimpse names the newest thing carrying the tag that still stands, stepping past a removed one, and never names a removed thing GIVEN the newest thing carrying it was removed and a thing carrying it still stands

ALWAYS feed.tagCard's glimpse leads with the newest thing's cover GIVEN the newest is a picture post

ALWAYS feed.tagCard's face is the reader's own Affinity GIVEN the reader holds the topic

ALWAYS feed.tagCard keeps its why-line, reads Nothing carries this tag right now. in the glimpse's place, and shows no age GIVEN nothing carries the tag

ALWAYS feed.tagCard keeps its why-line, feed.tagCard.leftOut reading {n} removed things aren't shown., in the singular 1 removed thing isn't shown., in the glimpse's place in the quiet register, its number the count, names no removed thing, and shows no age GIVEN every thing carrying the tag was removed (jakob 2026-12-11, A4 (b) and small point 2)

ALWAYS a negative score reads with a minus sign and no colour

WHEN a guest taps feed.tagCard's face or its compose glyph -> the guest gate opens

ALWAYS feed.tagCard's compose glyph wears the locked look, at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN an applicant taps feed.tagCard's compose glyph -> the snackbar reads You can post once you're in. AND NEVER the composer opens

ALWAYS no removed thing draws a mark on feed.tagCard, removed things living in the count alone (jakob 2026-12-28, answers 142, X17)

ALWAYS feed.tagCard's row of marks shows three at most (jakob 2026-12-28, answers 142, X17)
