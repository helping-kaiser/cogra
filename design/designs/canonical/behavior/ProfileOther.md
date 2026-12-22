# ProfileOther · `spec:design:behavior-profile-other`

ALWAYS the header bar is titled with the person's handle and carries the way back alone

ALWAYS the profile carries no cover image and no banner

ALWAYS the figures read Posts, Opinions received and Opinions given, each labelled, and never one merged figure, the same words on every profile (jakob 2026-12-08)

ALWAYS the two opinion figures are two doors and the Posts figure is no door, each door spoken as its figure's number and visible words and nothing more, as 6 Opinions received and 6 Opinions given

ALWAYS profile.identity.figures.posts counts every post the person published, a removed one and a still-settling one included, and never an edit, so the figure and profile.posts agree

ALWAYS the actions row reads the opinion on the person, worn wide, then Message sized by its word, then the ⋮ that closes the row

ALWAYS the wide anchor wears the muted no-opinion face GIVEN the reader holds no opinion on the person

ALWAYS the header collapses on the way down and returns on the way up

ALWAYS profile.bottomBar keeps lit the slot of the root the profile was opened from, profile.bottomBar.feedSlot from the feed

WHEN another's profile opens, from any door -> it lands with profile.tabRow.postsTab lit and profile.posts below it as post cards AND NEVER it lands on Everything or Comments

WHEN tap profile.tabRow.everythingTab -> the person's chronicle stands below profile.tabRow AND the header above stays as it was

ALWAYS the chronicle stands one act to a card, newest first, each card leading with its act's disc, then its verb and snippet, its age on the trailing edge

ALWAYS a post or a comment the person signed that is still settling stands on the chronicle as its act's card, at the head of the list above every landed one, and reads Still settling under its age

ALWAYS every other act stands on the chronicle once it has landed, and never while it pends

ALWAYS a chronicle card with no destination is the same card, inert

ALWAYS profile.chronicle.act.second reads Removed by its author where the target's title or words would stand, and never the title, GIVEN the act is an opinion, a tag or a citation on a post or comment since removed, a deleted account's swept one included

ALWAYS profile.chronicle.act.aside reads on a deleted account where the target's handle would stand GIVEN the act's target is an account since deleted

ALWAYS profile.chronicle.act.aside reads a deleted account, with no on, after Mentioned or Vouched for GIVEN the person mentioned or vouched for has an account since deleted

ALWAYS a chronicle card whose post or comment was removed keeps its place, its disc, its verb and its age, profile.chronicle.act.second reading Removed by its author where its words were, in the row's quiet second line, whatever the feed's filter holds

ALWAYS profile.chronicle.act.second reads Removed under the platform's rules wherever a removed post or comment wears Removed by its author, the row otherwise as the removed one stands, GIVEN a passed proposal or CoGra removed it

WHEN tap the wide anchor -> the pad blooms at the lower centre of the viewport AND nothing is staged

WHEN a press-and-hold on the wide anchor signs -> the anchor refuses a second press-and-hold until the signing answers AND NEVER the anchor's face moves before the signature is taken

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around the anchor's face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing is taken -> a modest positive opinion lands on the person AND the anchor's face moves to it AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> the anchor's face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> the anchor's face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

WHEN tap the wide anchor GIVEN the person vouched the reader in and the reader has not vouched back -> the vouch-back pad opens

WHEN an opinion on the person is signed GIVEN the person vouched the reader in and the reader has not vouched back -> the ceremony You're part of the sky now. opens

WHEN a guest taps the wide anchor -> the guest gate opens

ALWAYS the wide anchor's words beside the hollow face name the borrowed view, as @genesis_mod's opinion, its handle ellipsized before 's opinion where the name outgrows the anchor, as @genesis…'s opinion, GIVEN the reader is a guest and the borrowed view holds no opinion on the person

ALWAYS every stance anchor on the page is spoken as the borrowed view's opinion, as @genesis_mod's opinion on @ada, its reading after it where the view holds one, GIVEN the reader is a guest

ALWAYS the wide anchor's accessible name keeps the borrowed view's full handle, never ellipsized GIVEN the reader is a guest

ALWAYS the wide anchor wears the locked look, visibly inactive at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN tap the wide anchor GIVEN the reader is an applicant -> the snackbar reads You can give your opinion once you're in. AND NEVER the pad blooms

WHEN press-and-hold the wide anchor GIVEN the reader is an applicant -> the snackbar reads You can give your opinion once you're in. AND NEVER anything is signed or staged

WHEN tap Message -> the chats coming-soon screen opens

WHEN a guest taps Message -> the guest gate opens

WHEN tap the ⋮ in the actions row -> the profile's menu opens over the page

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap profile.tabRow.postsTab GIVEN another tab is lit -> the person's posts stand below profile.tabRow as post cards AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> the person's comments stand below profile.tabRow as comment cards AND the header above stays as it was

ALWAYS a tab keeps its list for as long as the profile is open: a switch back to it shows the list at once, at its place, reading nothing, and a pull refreshes it (jakob 2026-12-09)

WHEN tap a chronicle card for a published post -> the post's detail opens AND its back arrow reads Back to the profile

WHEN tap a chronicle card for a tag or a citation of a post -> the tagged or cited post's detail opens AND its back arrow reads Back to the profile

WHEN tap a chronicle card for a tag or a citation of a comment -> the comment opens in its thread, landed on, as a comment's reference row opens it

WHEN tap a chronicle card for a comment, Commented -> the post's detail opens with its comments sheet landed on that comment, as a comment's reference row opens it (jakob 2026-12-09)

WHEN tap a chronicle card for an edit of a post, Edited a post -> it opens as the card for the published post: the post's detail opens AND its back arrow reads Back to the profile (jakob 2026-12-11)

WHEN tap a chronicle card for an edit of a comment, Edited a comment -> it opens as Commented: the post's detail opens with its comments sheet landed on that comment (jakob 2026-12-11)

WHEN tap a chronicle card whose post or comment was removed -> it opens where the card opens for the act, the removed thing standing there as its mark

WHEN tap a chronicle card for a published post, an edit of a post or a tag or a citation of a post GIVEN the post's clip is at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed to the portrait and square clips of every post its cards touch, each post once at its first such card, in the chronicle's order, as Reel.md carries them, AND reel.backDisc reads Back to the profile (jakob 2026-12-16, point 9; every post a card touches, jakob 2026-12-16)

WHEN tap a chronicle card for a comment, an edit of a comment or a tag or a citation of a comment GIVEN the post the comment stands under has a clip at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed as a post's card opens it, with postDetail.threadSheet up over it, landed on that comment as Reel.md has it, AND reel.backDisc reads Back to the profile (jakob 2026-12-16)

WHEN the chronicle is scrolled toward its end GIVEN more acts exist -> the next page arrives in place as the reader keeps going

WHEN the next page does not arrive -> Couldn't load more with Retry stands where the next page would have AND NEVER the line takes the error colour

WHEN tap profile.bottomBar.profileSlot -> the reader's own profile opens

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed from the feed in any of its states, Back to the post from the author on a post's detail, its opinions or its references, Back to the comments from the comments sheet, Back to the stream from the stream, Back to Notifications from Notifications, Back to Saved from Saved, Back to History from History, Back to the opinions from a profile's opinions list, Back to the profile from a card on another's profile, Back to your profile from a card on the reader's own, Back to the search from Explore mid-query, Back to Invites from the people you let in on Invites and Back to with the tag's name from a tag's page

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the profile was entered with no history behind it

WHEN a link to the profile opens GIVEN the app was already open -> the profile opens as a layer over the app's state AND the back arrow returns to exactly that state

WHEN pull down GIVEN the profile stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.everythingTab is lit and acts stand on screen -> profile.chronicle.refreshFault stands above the first act, reading Can't reach the server — this profile can't load right now. with profile.chronicle.refreshFault.retry AND the acts on screen stay readable and live under it, as the feed's failed refresh leaves its posts (jakob 2026-12-04, question 10)

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.everythingTab is lit and the chronicle holds no act -> profile.chronicle.refreshFault stands above profile.chronicle.empty, reading Can't reach the server — this profile can't load right now. with profile.chronicle.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.chronicle.refreshFault.retry -> the profile refreshes again AND profile.chronicle.refreshFault goes once the refresh arrives

WHEN the profile's read never reaches the server -> the profile's unreachable state stands in its place

ALWAYS profile.identity.name is shown whole on at most two lines, the named exception to the long-names rule, the head alone: at 22px on 28px it wraps at its spaces and a word wider than its line breaks inside the word, the one place a name may, and it is never cut GIVEN the display name is longer than its line

ALWAYS profile.identity.name takes the largest whole-pixel size, from 22 down in steps of 1, at which it holds two lines, its line-height round(size × 28 / 22) px, and the handle line and the rest of the head keep their sizes GIVEN at 22px it would take more than two lines, several words or one long word alike, with no smallest size: two lines are the hard cap

ALWAYS the name setting's values carry the size the two-line rule gives each sample at the head's 262px: sample and two-lines 22px on 28px, fifty 19px on 24px, one-word 20px on 25px, widest 10px on 13px — two lines are the hard cap, the size has no floor (round 47)

WHEN the chronicle's first page has not arrived 200ms after it was asked for -> profile.chronicle.loading stands in the list's place, reading Loading… AND NEVER Nothing here yet. stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the chronicle's first page does not arrive -> profile.chronicle.moreFault stands where the list would stand, reading Can't reach the server — this activity can't load right now., then profile.chronicle.moreFault.retry as an inline action AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN tap profile.chronicle.moreFault.retry -> the first page is read again AND Loading… stands in the row's place once the read is 200ms late

ALWAYS profile.tabRow.everythingTab reads Everything, whatever its first page shows

ALWAYS profile.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and is the last line of the collapsing top, leaving and returning with it GIVEN the reader is a guest (proposed; the place waits for jakob)

WHEN press profile.legal.imprint, profile.legal.privacy or profile.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this page where the reader left it (proposed; the place waits for jakob)

ALWAYS no profile.legal stands GIVEN the reader is signed in
