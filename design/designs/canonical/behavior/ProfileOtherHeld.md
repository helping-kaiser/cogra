# ProfileOtherHeld · `spec:design:behavior-profile-other-held`

ALWAYS the held profile is the other person's profile in the state the reader's opinion brings, and differs from it only in the anchor

ALWAYS the wide anchor carries the face of the opinion the reader holds on the person

ALWAYS the exact pair paints inside the anchor's own space, beside the face, only in geek mode

ALWAYS the anchor's accessible name carries the exact pair in both reading modes

ALWAYS Message keeps its own width and the ⋮ its place in both reading modes, and nothing in the actions row moves between them

ALWAYS the header bar is titled with the person's handle and carries the way back alone

ALWAYS profile.bottomBar keeps lit the slot of the root the profile was opened from, profile.bottomBar.feedSlot from the feed

WHEN tap the wide anchor -> the pad blooms at the lower centre of the viewport AND nothing is staged

WHEN a press-and-hold on the wide anchor signs -> the anchor refuses a second press-and-hold until the signing answers AND NEVER the anchor's face moves before the signature is taken

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around the anchor's face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing is taken -> another modest positive act joins the reader's opinion AND the anchor's face moves to the resulting opinion AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> the anchor's face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> the anchor's face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

WHEN tap Message -> the chats coming-soon screen opens

WHEN tap the ⋮ in the actions row -> the profile's menu opens over the page

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

ALWAYS the page lands on profile.tabRow.postsTab, as every profile does

WHEN tap profile.tabRow.postsTab GIVEN another tab is lit -> the person's posts stand below profile.tabRow as post cards AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> the person's comments stand below profile.tabRow as comment cards AND the header above stays as it was

WHEN tap a chronicle card for a published post -> the post's detail opens AND its back arrow reads Back to the profile

WHEN tap a chronicle card for a tag or a citation of a post -> the tagged or cited post's detail opens AND its back arrow reads Back to the profile

WHEN tap a chronicle card for a tag or a citation of a comment -> the comment opens in its thread, landed on, as a comment's reference row opens it

WHEN tap profile.bottomBar.profileSlot -> the reader's own profile opens

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the profile was entered with no history behind it

WHEN pull down GIVEN the profile stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

WHEN tap a chronicle card for a comment, Commented -> the post's detail opens with its comments sheet landed on that comment, as a comment's reference row opens it (jakob 2026-12-09)

WHEN tap a chronicle card for an edit of a post, Edited a post -> it opens as the card for the published post: the post's detail opens AND its back arrow reads Back to the profile (jakob 2026-12-11)

WHEN tap a chronicle card for an edit of a comment, Edited a comment -> it opens as Commented: the post's detail opens with its comments sheet landed on that comment (jakob 2026-12-11)

WHEN tap a chronicle card whose post or comment was removed -> it opens where the card opens for the act, the removed thing standing there as its mark

WHEN tap a chronicle card for a published post, an edit of a post or a tag or a citation of a post GIVEN the post's clip is at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed to the portrait and square clips of every post its cards touch, each post once at its first such card, in the chronicle's order, as Reel.md carries them, AND reel.backDisc reads Back to the profile (jakob 2026-12-16, point 9; every post a card touches, jakob 2026-12-16)

WHEN tap a chronicle card for a comment, an edit of a comment or a tag or a citation of a comment GIVEN the post the comment stands under has a clip at least as tall as it is wide -> the stream opens on that clip, the chronicle narrowed as a post's card opens it, with postDetail.threadSheet up over it, landed on that comment as Reel.md has it, AND reel.backDisc reads Back to the profile (jakob 2026-12-16)
