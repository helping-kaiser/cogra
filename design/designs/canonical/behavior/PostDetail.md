# PostDetail · `spec:design:behavior-post-detail`

ALWAYS postDetail.header.menu is the post's one overflow and postDetail.card carries no overflow of its own

ALWAYS postDetail.card holds the post as it was when the detail opened, never changing under the reader, until the reader asks for the newest

WHEN a fresh read finds the post changed since the detail opened -> postDetail.newerVersion appears between postDetail.header and postDetail.card reading Edited since you opened it AND NEVER postDetail.card changes

WHEN a fresh read finds the post's tags or citations changed since the detail opened -> postDetail.newerVersion appears the same way, in the same words AND NEVER postDetail.card changes

ALWAYS postDetail.newerVersion stands in the page's flow and scrolls with it, full width, answering to a 48dp target, and is never pinned

WHEN tap postDetail.newerVersion -> postDetail.card swaps in place to the newest version of the post, its tags and its citations AND postDetail.newerVersion goes

WHEN a refresh does not arrive GIVEN the post is on screen -> postDetail.refreshFault stands directly above postDetail.card, reading Can't reach the server — this post can't load right now. with postDetail.refreshFault.retry AND postDetail.card stays readable and live under it, as the feed's failed refresh leaves its posts (jakob 2026-12-04, question 9)

WHEN tap postDetail.refreshFault.retry -> the post is read again AND postDetail.refreshFault goes once the read arrives

ALWAYS postDetail.newerVersion and postDetail.refreshFault both stand GIVEN both are true, in the order postDetail.header, postDetail.newerVersion, postDetail.refreshFault, postDetail.card (jakob 2026-12-09, question 5)

ALWAYS postDetail.newerVersion and postDetail.refreshFault stand under postDetail.header and above the clip GIVEN the post is a video, the clip heading the column, in that order when both stand (jakob 2026-12-09, question 7)

WHEN a fresh read finds the post or any of its parts redacted -> the redaction shows in postDetail.card at once, with its mark AND NEVER it waits behind postDetail.newerVersion

ALWAYS postDetail.card.actionRow reads postDetail.card.actionRow.stance, then postDetail.card.actionRow.score, then postDetail.card.actionRow.comments, then postDetail.card.actionRow.share

ALWAYS postDetail.card.actionRow.score is the figure the latest fetch of the post found — the reader's own last feed fetch, or its trace's fetch since — a dash only where that fetch found none, wherever the detail was opened from

ALWAYS postDetail.card.actionRow.share carries no number

ALWAYS postDetail.card keeps the one order of its contents a post card has on every surface, with nothing clamped to lift postDetail.card.actionRow above the fold

ALWAYS postDetail.card.opinions counts the opinions held on the post and carries no face

ALWAYS postDetail.card.opinions is absent GIVEN no opinion is held on the post

ALWAYS postDetail.card.citedBy is absent GIVEN nothing cites the post

ALWAYS postDetail.card.citedBy counts what cites the post, apart from postDetail.card.tagsLine's count

ALWAYS postDetail.card.tagsLine's count counts the post's references only, as many as the References section's rows in the tags-and-references sheet

ALWAYS postDetail.card.tagsLine draws at 34dp and answers through an invisible 48dp touch target centred on it, the line spanning the card's content width as drawn

WHEN tap postDetail.card.media.frame -> the fullscreen viewer opens on that frame AND NEVER the post reopens

WHEN a press-and-hold on postDetail.card.actionRow.stance.anchor signs -> postDetail.card.actionRow.stance.anchor refuses a second press-and-hold until the signing answers AND NEVER postDetail.card.actionRow.stance.anchor.face moves before the signature is taken

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around postDetail.card.actionRow.stance.anchor.face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing answers within 200ms of the hold -> NEVER the status Signing… is spoken

WHEN the hold's signing is taken -> postDetail.card.actionRow.stance.anchor.face moves to the new opinion AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> postDetail.card.actionRow.stance.anchor.face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> postDetail.card.actionRow.stance.anchor.face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

WHEN press Enter or Space on postDetail.card.media.frame GIVEN it has focus -> the fullscreen viewer opens on that frame

WHEN the fullscreen viewer closes -> focus returns to postDetail.card.media.frame that opened it

ALWAYS postDetail.card.opinions and postDetail.card.citedBy are named by their own words, the count inside them

ALWAYS postDetail.bottomBar keeps lit the slot of the root the post was opened from, postDetail.bottomBar.feedSlot from the feed and postDetail.bottomBar.searchSlot from Explore

ALWAYS postDetail.bottomBar lights postDetail.bottomBar.feedSlot GIVEN the post was opened from outside the app, by a link or a push notification

ALWAYS postDetail.bottomBar keeps lit the slot of the root the bell was tapped on GIVEN the post was opened from a row of Notifications, postDetail.bottomBar.feedSlot from the feed's bell and postDetail.bottomBar.profileSlot from the profile's

ALWAYS postDetail.card.actionRow.stance.pending reads Waiting for your key in the card's row-line slot under postDetail.card.actionRow, the face level with the other actions (jakob 2026-12-07, point 2 (a)), GIVEN a pick is kept pending on the post and the key is not on this device

ALWAYS postDetail.card.actionRow.stance.pending reads Waiting for your review in the card's row-line slot under postDetail.card.actionRow GIVEN the key is on this device and the kept picks' review was left unsigned

ALWAYS the back arrow names the screen the post was opened from by the post detail's origin table, Back to the profile GIVEN it was opened from a card on another's profile, Back to your profile from a card on the reader's own, and Back to the comments from postDetail.refsSheet or postDetail.citedBySheet raised over a comment in the thread, a comment card on a list taking its list's own label (jakob 2026-12-15), and Back to the stream from postDetail.refsSheet raised over the stream (jakob 2026-12-16, point 5c), and where the edit began, Back to History or Back to Saved among them, on the page that opens as the landing after an edit begun elsewhere than postDetail.menuSheet, as reel.backDisc names it on the stream holding one clip (jakob 2026-12-17)

ALWAYS a way back to a screen the reader left with a sheet up finds that sheet up again, the state they left it in, and its arrow reads Back to the comments where that sheet is postDetail.threadSheet, also where the thread stood over the stream, GIVEN the page was reached from inside the sheet, an edit or a reply begun in the thread among them

ALWAYS the back arrow takes its list's own label GIVEN the page was reached from postDetail.refsSheet or postDetail.citedBySheet raised from a card on a list

ALWAYS the back arrow reads Back to your draft GIVEN the post was opened from composeDetails.published (jakob 2026-12-23, answers 139, 2)

ALWAYS postDetail.card.opinions reads Opinions on this and postDetail.card.citedBy reads Cited by, without a number, each in its own place, GIVEN its count cannot be read, a line whose count was read keeping its number (jakob 2026-12-29, answers 147, point 5)

WHEN tap postDetail.card.opinions or postDetail.card.citedBy GIVEN its count cannot be read -> the line's own sheet opens over the post, postDetail.opinionsSheet or postDetail.citedBySheet, as it opens from the line with its number (jakob 2026-12-29, answers 147, point 5)
