# PostUnreachable · `spec:design:behavior-post-unreachable`

ALWAYS the page reads Can't reach the server — this post can't load right now. in the failure voice, with an outlined Retry under it GIVEN the post's first read reached no server

ALWAYS the header carries its back arrow with no title and no menu, and the page's own chrome stands

ALWAYS the page is the fault, never the answer no: This post doesn't exist. is PostNotFound's alone

WHEN tap Retry GIVEN the read now reaches the server -> the post's detail opens in the fault's place

WHEN tap Retry GIVEN the read still reaches no server -> the fault stands in place

WHEN press the header back arrow or the system's Back GIVEN the post opened over the app's state -> exactly that state comes back

WHEN press the header back arrow or the system's Back GIVEN the post opened the app cold -> the feed's root opens

ALWAYS the back arrow reads Back to feed GIVEN the post opened the app cold

ALWAYS the back arrow names the surface it returns to, by the post detail's origin-noun table, GIVEN the post opened over the app's state

WHEN tap the bottom bar's Feed -> the feed opens

WHEN tap the bottom bar's Explore -> Explore opens

WHEN tap the bottom bar's New post -> a new post's pick stage opens

WHEN tap the bottom bar's Wallet -> the wallet's coming-soon door opens

WHEN tap the bottom bar's Profile -> the reader's own profile opens

WHEN tap Retry -> the fault stands until the read is 200ms late AND Loading… then stands in its place until the answer AND NEVER a spinner appears (jakob 2026-12-23, answers 137, 8)
