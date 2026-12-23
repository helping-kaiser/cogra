# Imprint · `spec:design:behavior-imprint`

ALWAYS Imprint is a plain reading page, imprint.header with its back arrow and the title Impressum, and imprint.text under it (jakob 2026-12-22)

ALWAYS every door to this page reads Imprint (jakob 2026-12-22)

ALWAYS imprint.text holds the German text first and the English text after it, in the one text (jakob 2026-12-22)

ALWAYS imprint.text is placeholder until the real, confirmed text replaces it before release, a drawing aid and not copy

ALWAYS Imprint carries no language line, no version line, no Contents and no Accept

ALWAYS the header and its back arrow stay pinned while imprint.text scrolls

ALWAYS Imprint carries no "?" and no bottom bar

ALWAYS the back arrow reads Back to settings GIVEN Imprint was opened from settings

WHEN press the header back arrow GIVEN Imprint was opened from settings -> settings returns

ALWAYS the back arrow reads a plain Back GIVEN Imprint was opened from the foot line of a signed-out screen (jakob 2026-12-22)

WHEN press the header back arrow GIVEN Imprint was opened from the foot line of a signed-out screen -> that screen returns as the reader left it (jakob 2026-12-22)

ALWAYS imprint.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, under imprint.text, imprint.loading or imprint.fault, whichever stands, GIVEN the reader is signed out (jakob 2026-12-22)

ALWAYS no imprint.legal stands GIVEN the reader is signed in

WHEN press imprint.legal.privacy or imprint.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns Imprint where the reader left it

WHEN press imprint.legal.imprint -> the page returns to its top AND NEVER a second copy of it opens

WHEN the text has not answered 200ms after the page opens -> imprint.loading reads Loading… where imprint.text will stand AND the header and its back arrow stand AND NEVER a spinner or a skeleton appears

WHEN the text's read reaches no server -> imprint.fault reads Can't reach the server — the Imprint can't load right now. in the failure voice, over an outlined imprint.fault.retry AND the header and its back arrow stand

WHEN press imprint.fault.retry GIVEN the read now brings the text -> imprint.text stands in the fault's place

WHEN press imprint.fault.retry GIVEN the read still reaches no server -> imprint.fault stays in place

WHEN press a link in the text to an outside page -> that page opens outside the app AND the text stays where the reader left it

WHEN press a mail address in the text -> the reader's own mail opens, addressed to it

ALWAYS a long heading or address wraps inside the text's column, breaking a word only where it is longer than the line

ALWAYS the back arrow reads a plain Back GIVEN Imprint was opened from another legal page, Terms or Privacy (jakob 2026-12-23, M6)

WHEN the server answers the text's read with an error, at the page's opening or at a press of imprint.fault.retry -> imprint.fault reads That didn't go through. Try again. in the failure voice, over an outlined imprint.fault.retry AND the header and its back arrow stand (jakob 2026-12-23, M7)

WHEN press the header back arrow, a plain Back, GIVEN Imprint was opened by its address with nothing behind it -> the app's root opens, the landing signed out and the feed signed in (jakob 2026-12-23, M9)

WHEN press imprint.legal.terms GIVEN Imprint was reached from the join form by way of another legal page -> Terms opens on the version in force AND NEVER Accept stands on it (jakob 2026-12-23, answers 137, 11)

WHEN press imprint.fault.retry -> imprint.fault stands until the read is 200ms late AND imprint.loading, reading Loading…, then stands in its place until the answer AND NEVER a spinner appears (jakob 2026-12-23, answers 137, 8)
