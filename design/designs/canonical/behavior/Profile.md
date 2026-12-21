# Profile · `spec:design:behavior-profile`

ALWAYS the band's trailing cluster reads the gear, then chats, then the bell, and the band carries no ⋮

ALWAYS the actions row reads Edit profile, then Invites, then the ⋮ that closes the row

ALWAYS the profile carries no cover image and no banner

ALWAYS the avatar wears the monogram GIVEN the reader has no picture

ALWAYS the figures read Posts, Opinions received and Opinions given, each labelled, and never one merged figure, the same words on every profile (jakob 2026-12-08)

ALWAYS the two opinion figures are two doors and the Posts figure is no door, each door spoken as its figure's number and visible words and nothing more, as 5 Opinions received and 5 Opinions given

ALWAYS profile.identity.figures.posts counts every post the reader published, a removed one and a still-settling one included, and never an edit, so the figure and profile.posts agree

ALWAYS Invites wears the bell's dot, never a count, and is spoken as Invites — someone is waiting GIVEN an application of the reader's is ready for their approval

ALWAYS profile.bottomBar.profileSlot is lit

ALWAYS the header collapses on the way down and returns on the way up

ALWAYS profile.tabRow reads Posts, Comments and Everything, by glyph, each named in the accessibility tree

WHEN the reader's own profile opens, from any door -> it lands with profile.tabRow.postsTab lit and profile.posts below it as post cards AND NEVER it lands on Everything or Comments

WHEN the reader's own profile is tapped from anywhere, the stream's rail, a card's author, a thread's author, a mention, a search result or a list of people included, save a card's author on Saved and on History, which does nothing there (jakob 2026-12-16) -> the Profile tab opens at its root, profile.bottomBar.profileSlot lit, profile.band with its gear, chats and bell, profile.identity.handle under profile.identity.name AND NEVER it opens as a drill-in in another tab's stack AND NEVER a back arrow stands over it (jakob 2026-12-04, question 6)

WHEN the link to the reader's own profile is opened cold, a shared link or a typed address -> the Profile tab opens at its root at once, profile.bottomBar.profileSlot lit, the profile's own Loading… standing while it reads AND NEVER a back arrow or a drill-in bar stands over it (jakob 2026-12-09)

WHEN tap profile.tabRow.everythingTab -> the chronicle stands below profile.tabRow AND the header above stays as it was

ALWAYS the chronicle stands one act to a card, newest first, each card leading with its act's disc, then its verb and snippet, its age on the trailing edge

ALWAYS a post or a comment the reader signed that is still settling stands on the chronicle as its act's card, at the head of the list above every landed one, and reads Still settling under its age

ALWAYS every other act stands on the chronicle once it has landed, and never while it pends

ALWAYS a chronicle card with no destination is the same card, inert

ALWAYS profile.chronicle.act.second reads Removed by its author where the target's title or words would stand, and never the title, GIVEN the act is an opinion, a tag or a citation on a post or comment since removed, a deleted account's swept one included

ALWAYS a chronicle card whose post or comment was removed keeps its place, its disc, its verb and its age, profile.chronicle.act.second reading Removed by its author where its words were, in the row's quiet second line, whatever the feed's filter holds

ALWAYS profile.chronicle.act.second reads Removed under the platform's rules wherever a removed post or comment wears Removed by its author, the row otherwise as the removed one stands, GIVEN a passed proposal or CoGra removed it

ALWAYS a tab with nothing in it reads Nothing here yet. below profile.tabRow, the line alone save a failed pull's line above it (jakob 2026-12-08)

ALWAYS the chronicle offers no Show more, no page numbers and no count of what is left

WHEN the chronicle is scrolled toward its end GIVEN more acts exist -> the next page arrives in place as the reader keeps going

WHEN the next page has not arrived 200ms after it was asked for -> Loading… stands where the next page will take its place AND NEVER a spinner appears

WHEN the next page does not arrive -> Couldn't load more with Retry stands where the next page would have AND NEVER the line takes the error colour

WHEN tap the gear -> Settings opens

WHEN tap chats in the band -> the chats coming-soon screen opens

WHEN tap the bell -> Notifications opens

WHEN tap the ⋮ -> the sheet holding Saved, History and Share your profile opens over the profile

WHEN tap profile.identity.changeBadge -> the picture's crop opens AND its Next leads to the picture's own seal

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap Edit profile -> the profile edit opens

WHEN tap Invites GIVEN an application waits or a link is live -> Invites opens

WHEN tap Invites GIVEN no application waits and no link is live -> Invites opens on its empty state

WHEN tap profile.tabRow.postsTab GIVEN another tab is lit -> the reader's posts stand below profile.tabRow as post cards AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> the reader's comments stand below profile.tabRow as comment cards AND the header above stays as it was

ALWAYS a tab keeps its list for as long as the profile is open: a switch back to it shows the list at once, at its place, reading nothing, and a pull refreshes it (jakob 2026-12-09)

WHEN tap a chronicle card for a published post -> the post's detail opens AND its back arrow reads Back to your profile

WHEN tap a chronicle card for a tag or a citation of a post -> the tagged or cited post's detail opens AND its back arrow reads Back to your profile

WHEN tap a chronicle card for a tag or a citation of a comment -> the comment opens in its thread, landed on, as a comment's reference row opens it

WHEN tap a chronicle card for a comment, Commented -> the post's detail opens with its comments sheet landed on that comment, as a comment's reference row opens it (jakob 2026-12-09)

WHEN tap a chronicle card for an edit of a post, Edited a post -> it opens as the card for the published post: the post's detail opens AND its back arrow reads Back to your profile (jakob 2026-12-11)

WHEN tap a chronicle card for an edit of a comment, Edited a comment -> it opens as Commented: the post's detail opens with its comments sheet landed on that comment (jakob 2026-12-11)

WHEN tap a chronicle card whose post or comment was removed -> it opens where the card opens for the act, the removed thing standing there as its mark

WHEN tap a chronicle card for a published post, an edit of a post or a tag or a citation of a post GIVEN the post's clip is at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed to the portrait and square clips of every post its cards touch, each post once at its first such card, in the chronicle's order, as Reel.md carries them, AND reel.backDisc reads Back to your profile (jakob 2026-12-16, point 9; every post a card touches, jakob 2026-12-16)

WHEN tap a chronicle card for a comment, an edit of a comment or a tag or a citation of a comment GIVEN the post the comment stands under has a clip at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed as a post's card opens it, with postDetail.threadSheet up over it, landed on that comment as Reel.md has it, AND reel.backDisc reads Back to your profile (jakob 2026-12-16)

WHEN tap profile.bottomBar.profileSlot GIVEN the profile is scrolled -> the profile travels back to its top AND NEVER the profile reloads

WHEN tap profile.bottomBar.profileSlot GIVEN the profile stands at its top -> NEVER anything happens

WHEN tap profile.bottomBar.profileSlot GIVEN a screen deeper in the Profile tab's stack is showing -> the profile comes back at the scroll it was left, its list as it was left AND the header's facts are read again beneath it AND NEVER the list reloads

WHEN press Android's system Back GIVEN the Profile tab's root is showing -> Feed's root opens for the reader's state AND NEVER the app leaves from the Profile tab

WHEN pull down GIVEN the profile stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.everythingTab is lit and acts stand on screen -> profile.chronicle.refreshFault stands above the first act, reading Can't reach the server — this profile can't load right now. with profile.chronicle.refreshFault.retry AND the acts on screen stay readable and live under it, as the feed's failed refresh leaves its posts (jakob 2026-12-04, question 10)

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.everythingTab is lit and the chronicle holds no act -> profile.chronicle.refreshFault stands above profile.chronicle.empty, reading Can't reach the server — this profile can't load right now. with profile.chronicle.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.chronicle.refreshFault.retry -> the profile refreshes again AND profile.chronicle.refreshFault goes once the refresh arrives

ALWAYS the system draws no refresh indicator of its own

ALWAYS a return to the profile keeps the list below profile.tabRow and its place as they were left, and reads profile.identity's facts again beneath them, so a changed handle shows on arrival, and the list never moves under the returning reader, save the return from the reader's own signed profile or picture change

WHEN the signing of the reader's own profile or picture change is taken in its seal -> the profile comes back at its top AND profile.identity's facts are read again, the change showing on arrival (jakob 2026-12-09)

ALWAYS a line under the head reads Signing… in the pending marker's quiet register GIVEN a profile or picture change was closed on while it signs, the head standing as it was until the change is taken

WHEN tap Edit profile or profile.identity.changeBadge GIVEN the line under the head reads Signing… -> NEVER anything happens, the profile edit and the crop included

ALWAYS Edit profile and profile.identity.changeBadge look as they do at rest, never at the disabled opacity, GIVEN the line under the head reads Signing… (jakob 2026-12-04, question 17)

ALWAYS the hold on Edit profile and profile.identity.changeBadge looks only at the reader's own last profile or picture change, never at whether their Registration has landed, so an applicant edits their profile as a member does (jakob 2026-12-04, question 16)

ALWAYS one profile or picture change is in flight at a time, and a change in flight is never answered with the bug notice

ALWAYS no line stands under the head and the head stands as it was GIVEN that change did not go through, the change standing as a row on DidntSign

ALWAYS profile.identity.name is shown whole on at most two lines, the named exception to the long-names rule, the head alone: at 22px on 28px it wraps at its spaces and a word wider than its line breaks inside the word, the one place a name may, and it is never cut GIVEN the display name is longer than its line

ALWAYS profile.identity.name takes the largest whole-pixel size, from 22 down in steps of 1, at which it holds two lines, its line-height round(size × 28 / 22) px, and the handle line and the rest of the head keep their sizes GIVEN at 22px it would take more than two lines, several words or one long word alike, with no smallest size: two lines are the hard cap

WHEN the chronicle's first page has not arrived 200ms after it was asked for -> profile.chronicle.loading stands in the list's place, reading Loading… AND NEVER Nothing here yet. stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the chronicle's first page does not arrive -> profile.chronicle.moreFault stands where the list would stand, reading Can't reach the server — this activity can't load right now., then profile.chronicle.moreFault.retry as an inline action AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN tap profile.chronicle.moreFault.retry -> the first page is read again AND Loading… stands in the row's place once the read is 200ms late

ALWAYS profile.tabRow.everythingTab reads Everything, whatever its first page shows
