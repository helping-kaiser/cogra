# Explore · `spec:design:behavior-explore`

ALWAYS Explore at rest reads explore.searchField, then explore.skyCard, then Your tags, then Recent

ALWAYS explore.skyCard reads The Sky — coming soon and opens nothing

WHEN the reader types in explore.searchField -> explore.skyCard drops off the bottom edge AND the searching view takes the screen

ALWAYS searching is a state of Explore's root and never a screen of its own

ALWAYS explore.searchField carries a trailing × GIVEN it holds text

WHEN tap the trailing × -> explore.searchField empties AND Explore stands at rest

WHEN press system Back GIVEN the searching view stands -> explore.searchField empties AND Explore stands at rest AND NEVER Explore is left

WHEN press Android's system Back GIVEN Explore's root stands at rest -> Feed's root opens for the reader's state AND NEVER the app leaves from the Explore tab

WHEN the reader empties explore.searchField -> Explore stands at rest

WHEN the reader comes back from an opened result -> the query and the results' scroll stand as they were left

ALWAYS the recent searches are kept on the device and never as a record

WHEN a result is opened GIVEN explore.searchField holds a query -> the query joins the recent searches

WHEN press the keyboard's action key GIVEN explore.searchField holds a query -> the keyboard dismisses AND the query joins the recent searches AND NEVER anything else happens

ALWAYS the recent searches keep the ten newest, newest first, and a query met again in any case moves to the top and never stands twice

ALWAYS explore.recent carries no × of its own

ALWAYS the recent searches are kept per account on the device and cleared at sign-out, and a guest's are kept on the device alone

WHEN tap a recent search -> its query runs again

ALWAYS explore.band stands bare, with no explore.band.bell, GIVEN the reader is a guest

ALWAYS no explore.yourTagsDoor stands GIVEN the reader is a guest

ALWAYS explore.yourTagsDoor reads Your tags alone, with no second line, GIVEN the held count has not arrived

ALWAYS explore.yourTagsDoor reads the held count under Your tags, as 5 held, and 0 held GIVEN the reader holds no topic

ALWAYS an applicant's Explore reads as a member's

ALWAYS Your tags' second line counts the topics the reader holds, the length of the list it opens

WHEN tap the bar's Explore slot GIVEN Explore is at its top -> NEVER Explore refreshes

WHEN pull down GIVEN Explore stands at rest -> NEVER Explore refreshes AND NEVER a refresh indicator shows

ALWAYS explore.searchField.input fills its row, whatever the query's length, and a board's width for it is its sample text's

ALWAYS the recent searches stay on the device at a sign-out from the legal-hold screen, the one sign-out that clears nothing (jakob 2026-12-08, Zk9)

ALWAYS explore.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press explore.legal.imprint, explore.legal.privacy or explore.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no explore.legal stands GIVEN the reader is signed in
