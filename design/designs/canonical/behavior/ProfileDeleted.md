# ProfileDeleted · `spec:design:behavior-profile-deleted`

ALWAYS a deleted account's profile keeps the other-profile page's whole structure: the header, the real counts, the tabs and the chronicle of what the account did

WHEN a deleted account's profile opens, from any door -> it lands with profile.tabRow.postsTab lit and profile.posts below it, as every profile does AND NEVER it lands on Everything or Comments

ALWAYS each post under profile.posts stands as its post card under profile.posts.card.authorChip reading Deleted account, the reserved disc, GIVEN the deletion took the identity alone

ALWAYS each post under profile.posts stands as profile.posts.card.removalMark, Removed by its author with its date, GIVEN the person deleted the account and the deletion took the content too

WHEN tap profile.tabRow.everythingTab -> the chronicle stands below profile.tabRow AND the header above stays as it was

ALWAYS the avatar is the reserved disc, with no monogram and no glyph

ALWAYS the name slot reads Deleted account in the system's quiet voice

ALWAYS no handle stands anywhere on the page, the header bar's title included

ALWAYS profile.identity.removalMark stands in the bio's place, reading Deleted by the person whose account it was over Their name and profile are gone. What they signed stays on the graph and still credits them. with the moment of the deletion GIVEN the person whose account it was deleted it

ALWAYS the mark never reads like a dead link, nor like a moderation verdict where the person whose account it was deleted it

ALWAYS the chronicle carries the account's acts with their own words GIVEN the deletion took the identity alone

ALWAYS each act of a post or a comment still stands in the chronicle, its disc, its verb and its age kept, profile.chronicle.act.second reading Removed by its author where its words were, and the opinion's act as it stands, GIVEN the person deleted the account and the deletion took the content too

ALWAYS the actions row reads the opinion on the account, worn wide, then the ⋮, and carries no Message

ALWAYS the two opinion figures are two doors and the Posts figure is no door, each door spoken as its figure's number and visible words and nothing more, as on another's profile

ALWAYS profile.identity.figures.posts counts every post the account published, a removed one and a still-settling one included, and never an edit, so the figure and profile.posts agree, its contents kept or removed

ALWAYS the wide anchor's accessible name says this account and never the deleted account's handle

ALWAYS profile.bottomBar keeps lit the slot of the root the profile was opened from, profile.bottomBar.feedSlot from the feed

ALWAYS the page is reached by structure that still points at the account, a post's or a comment's author or a name in a chronicle, and never by a shared handle link

WHEN a deleted account's profile opens -> profile.identity.removalMark stands in the bio's place AND the header, the real counts, the tabs and the chronicle stand around it AND NEVER the page is stripped to a notice AND NEVER the page stands without the mark AND NEVER a handle is printed or invented

WHEN tap the wide anchor -> the pad blooms at the lower centre of the viewport AND nothing is staged

WHEN a press-and-hold on the wide anchor signs -> the anchor refuses a second press-and-hold until the signing answers AND NEVER the anchor's face moves before the signature is taken

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around the anchor's face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing is taken -> a modest positive opinion lands on the account AND the anchor's face moves to it AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> the anchor's face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> the anchor's face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

WHEN a guest taps the wide anchor -> the guest gate opens

WHEN tap the ⋮ in the actions row -> the deleted account's menu opens over the page

WHEN tap the Opinions received figure -> the opinions page opens on this account on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this account on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap profile.tabRow.postsTab GIVEN another tab is lit -> the account's posts stand below profile.tabRow as post cards AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> the account's comments stand below profile.tabRow as comment cards AND the header above stays as it was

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

WHEN tap profile.bottomBar.profileSlot -> the reader's own profile opens

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the page was entered with no history behind it

ALWAYS profile.identity.removalMark stands in the bio's place, reading Deleted under the platform's rules over Their name and profile are gone. What they signed stays on the graph and still credits them. with the moment of the deletion GIVEN CoGra deleted the account under the platform's rules (jakob 2026-12-21, point 7; jakob 2026-12-21, K1)

ALWAYS the wide anchor's words beside the hollow face name the borrowed view, as @genesis_mod's opinion, its handle ellipsized before 's opinion where the name outgrows the anchor, as @genesis…'s opinion, GIVEN the reader is a guest and the borrowed view holds no opinion on the account (jakob 2026-12-23, answers 137, 9)

ALWAYS every stance anchor on the page is spoken as the borrowed view's opinion, as @genesis_mod's opinion on this account, its reading after it where the view holds one, GIVEN the reader is a guest (jakob 2026-12-23, answers 137, 9)

ALWAYS the wide anchor's accessible name keeps the borrowed view's full handle, never ellipsized GIVEN the reader is a guest (jakob 2026-12-23, answers 137, 9)

ALWAYS profile.identity.removalMark stands in the bio's place with its two body sentences alone, Their name and profile are gone. What they signed stays on the graph and still credits them., no first line and no moment, GIVEN the server has not yet said who deleted the account (jakob 2026-12-23, answers 139, 3)

ALWAYS each post under profile.posts stands as profile.posts.card.removalMark reading Removed under the platform's rules over CoGra removed it. with its date, and profile.chronicle.act.second reads Removed under the platform's rules where its words were, GIVEN CoGra deleted the account under the platform's rules and the deletion took the content too (LadderStates.md; jakob 2026-12-04, Z3; 2026-12-23, answers 139 and 140)
