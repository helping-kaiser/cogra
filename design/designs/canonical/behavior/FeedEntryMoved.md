# FeedEntryMoved · `spec:design:behavior-feed-entry-moved`

ALWAYS the trace reads the quiet line The paths that carried it here have moved on. under the cover GIVEN the trace's fetch finds no paths

ALWAYS the trace's score reads a dash, never 0.00, GIVEN no figure is computed for it — the trace's fetch finds no paths, or the thing is still settling

ALWAYS the trace reads the quiet line Still settling — its paths count once it lands. under the cover GIVEN the thing is still settling

ALWAYS the trace makes no fetch GIVEN the thing is still settling

ALWAYS the trace offers no action and draws no empty state GIVEN it has no paths to list

ALWAYS feedEntry.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press feedEntry.legal.imprint, feedEntry.legal.privacy or feedEntry.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no feedEntry.legal stands GIVEN the reader is signed in
