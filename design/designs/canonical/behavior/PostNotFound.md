# PostNotFound · `spec:design:behavior-post-not-found`

WHEN a shared post link or a notification opens a post GIVEN its id resolves to nothing -> the whole screen reads This post doesn't exist. AND the header carries its back arrow with no title and no menu

ALWAYS the screen is the answer no, never the failure voice and never a fault line

ALWAYS nothing on the screen retries and nothing on it acts on a post

ALWAYS a removed post never reaches this screen: it keeps its place and stands as its mark

WHEN press the header back arrow or the system's Back GIVEN the link opened over the app's state -> exactly that state comes back

WHEN press the header back arrow or the system's Back GIVEN the link opened the app cold -> the feed's root opens

ALWAYS the back arrow reads Back to feed GIVEN the link opened the app cold

ALWAYS the back arrow names the surface it returns to, by the post detail's origin-noun table — Back to feed, Back to the search, Back to Notifications and the rest — GIVEN the link opened over the app's state

WHEN tap the bottom bar's Feed -> the feed opens

WHEN tap the bottom bar's Explore -> Explore opens

WHEN tap the bottom bar's New post -> a new post's pick stage opens

WHEN tap the bottom bar's Wallet -> the wallet's coming-soon door opens

WHEN tap the bottom bar's Profile -> the reader's own profile opens

ALWAYS the foot line is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press Imprint, Privacy Policy or Terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no foot line stands GIVEN the reader is signed in
