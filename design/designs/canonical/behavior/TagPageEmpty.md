# TagPageEmpty · `spec:design:behavior-tag-page-empty`

ALWAYS the tag page reads Nothing carries this tag right now. GIVEN nothing carries the tag

ALWAYS the empty tag page never says not found and never says first

ALWAYS the empty tag page offers no action and wears no error colour

ALWAYS the empty tag page carries the topic's own stance row, holding nothing

WHEN tap the topic's stance face GIVEN nothing carries the tag -> the pad blooms with the master's three controls

WHEN a guest taps the topic's stance face GIVEN nothing carries the tag -> the guest gate opens over the tag page

ALWAYS tagPage.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press tagPage.legal.imprint, tagPage.legal.privacy or tagPage.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no tagPage.legal stands GIVEN the reader is signed in
