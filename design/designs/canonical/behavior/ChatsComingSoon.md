# ChatsComingSoon · `spec:design:behavior-chats-coming-soon`

ALWAYS the band's chats icon stands on every root band, in the same corner, between the screen's own control and the bell

WHEN tap the band's chats icon GIVEN the reader is signed in -> the coming-soon page opens reading Chats — coming soon and nothing under it AND NEVER the tap does nothing

WHEN tap Message on another's profile, its held state, its posts or its comments GIVEN the reader is signed in -> the coming-soon page opens AND NEVER the tap does nothing

ALWAYS the chats' coming-soon page serves every signed-in reader state with one face: a member, a member whose key is elsewhere, an applicant and a turned-down applicant

ALWAYS the coming-soon page offers no action and names no date

ALWAYS the chats' coming-soon page wears chats.header.back and chats.bottomBar with all five slots, the slot of the root it was opened from lit

ALWAYS the back arrow reads Back to feed, Back to Explore, Back to Wallet or Back to your profile, by the root the chats icon was tapped on, GIVEN the page was opened from the band's chats icon

ALWAYS the back arrow reads Back to the profile GIVEN the page was opened from a profile's Message

WHEN tap the back arrow -> the screen it was opened from comes back, in the state it was left

WHEN press Android's system Back -> the screen it was opened from comes back, exactly as the back arrow's press brings it

WHEN tap chats.bottomBar.feedSlot -> the feed opens

WHEN tap chats.bottomBar.searchSlot -> Explore opens

WHEN tap chats.bottomBar.composeSlot GIVEN the reader is a member, their key on this device or elsewhere -> a new post's pick stage opens

WHEN tap chats.bottomBar.walletSlot -> the wallet's coming-soon door opens

WHEN tap chats.bottomBar.profileSlot -> the reader's own profile opens

WHEN tap chats.bottomBar.composeSlot GIVEN the reader is an applicant or a turned-down applicant -> the snackbar reads You can post once you're in. AND NEVER the wizard opens (jakob 2026-11-13, N1)

ALWAYS chats.bottomBar.composeSlot wears the locked look, visibly inactive at the disabled opacity and still tappable, GIVEN the reader is an applicant or a turned-down applicant (jakob 2026-11-13, N1)
