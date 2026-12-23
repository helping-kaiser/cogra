# ProfileNotFound · `spec:design:behavior-profile-not-found`

ALWAYS the page reads This profile doesn't exist. GIVEN the profile link's handle resolves to nothing

ALWAYS the header bar keeps the handle that was asked for as its title

ALWAYS the page offers no Retry and no other way on but the back arrow

ALWAYS the page carries no ⋮

ALWAYS the page never takes the error colour

ALWAYS the bottom bar keeps lit the slot of the root the profile was opened from, Feed from the feed

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the page was entered with no history behind it

WHEN tap the Profile slot -> the reader's own profile opens

ALWAYS the foot line is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press Imprint, Privacy Policy or Terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no foot line stands GIVEN the reader is signed in
