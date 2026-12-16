# HistoryEmpty · `spec:design:behavior-history-empty`

ALWAYS History reads Nothing here yet. GIVEN the reader has seen nothing yet

ALWAYS the empty History offers no action button and wears no error colour

ALWAYS the empty History draws no search field and no filter trigger

WHEN a content is seen for the first time, fully in the viewport or, for a post, its own page opened, never the page that opens after the reader creates or edits the post, never the card of the reader's own post just signed with its seal closed at the feed's head, and never a comment read in a post's thread -> it joins History AND NEVER the reader has to act for it

WHEN tap the back arrow -> the reader's own profile comes back, in the state it was left

ALWAYS the back arrow reads Back to your profile

ALWAYS history.header.help, a "?" named History, stands at the header's trailing edge, the page's one "?", as on History (jakob 2026-12-16, point 4)

WHEN tap history.header.help -> the dialog History opens over the empty History with the two paragraphs and Close it carries on History
