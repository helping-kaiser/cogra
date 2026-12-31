# ReelMenu · `spec:design:behavior-reel-menu`

WHEN tap reel.rail.menu -> reel.menuSheet rises over the stream AND the clip pauses AND the stream stands beneath its wash, the clip, reel.rail and reel.caption in view

WHEN reel.menuSheet closes GIVEN no row left the stream and the clip was playing when the sheet rose -> the clip plays on from where it paused

ALWAYS reel.menuSheet reads Save or Unsave, then Cite in a new post, then Hide with the author's handle, then reel.menuSheet.citedBy, then Opinions on this, then License terms, then reel.menuSheet.report at the sheet tail, the reader's post menu's own rows, GIVEN the clip is someone else's

ALWAYS reel.menuSheet reads Save or Unsave, then Cite in a new post, then Edit, then Mark as sensitive, then Remove, then reel.menuSheet.citedBy, then Opinions on this, then License terms, the own post menu's rows, and carries no Hide and no Report row, GIVEN the clip is the reader's own

ALWAYS the stream adds no row to the post's menu and takes none away

ALWAYS reel.menuSheet carries no Share row at any width, reel.rail.share keeping the post's share on the rail

ALWAYS Opinions on this and reel.menuSheet.citedBy stand in reel.menuSheet whatever their counts

ALWAYS reel.menuSheet.opinions reads its count in postDetail.card.opinions's words, 1 opinion on this post or N opinions on this post, GIVEN an opinion is held on the post (jakob 2026-12-16, point 5e)

ALWAYS reel.menuSheet.citedBy carries its count after its word, in postDetail.card.citedBy's form, GIVEN something cites the post (jakob 2026-12-16, point 5e)

ALWAYS reel.menuSheet.opinions reads Opinions on this, with no count, GIVEN no opinion is held on the post (jakob 2026-12-16, point 11)

ALWAYS reel.menuSheet.citedBy carries its word alone, with no count, GIVEN nothing cites the post (jakob 2026-12-16, point 11)

WHEN tap reel.menuSheet.save GIVEN the post is not kept -> the post is kept AND the sheet closes AND the snackbar reads Saved.

WHEN tap reel.menuSheet.save GIVEN the post is kept -> the sheet closes AND the snackbar reads Removed from Saved. with Undo

WHEN tap reel.menuSheet.cite -> the post wizard opens as New post opens it, fresh at its first stage or, with a draft kept on this device, under the draft card, whose Continue takes what rides along into the draft AND the post rides along unseen until the details stage

WHEN tap reel.menuSheet.citedBy -> the menu closes AND what cites the post comes up over the stream

WHEN tap Opinions on this -> the menu closes AND the post's opinions sheet comes up over the stream

WHEN tap reel.menuSheet.license -> the menu closes AND the post's terms come up in a sheet over the stream

WHEN tap reel.menuSheet.report -> the menu closes AND the report confirm rises over the stream, its title reading Report this post? AND NEVER anything is sent yet

WHEN tap reel.menuSheet.edit or Mark as sensitive -> the post's edit opens

WHEN the edit opened from reel.menuSheet is signed -> the stream comes back as it was left, on the edited clip, reel.rail.score in its settling face AND NEVER a second stream opens, as Reel.md has it (jakob 2026-12-16, point 29)

WHEN tap reel.menuSheet.hide -> the sheet closes AND that person's clips leave the stream at once, whatever list it was opened from, the one on screen too AND the next clip takes the screen AND the snackbar reads the hide with Undo AND NEVER a confirm step appears

WHEN tap reel.menuSheet.hide GIVEN no clip of another person's stands after the one on screen -> the sheet closes AND that person's clips leave the stream at once AND the clip before it takes the screen AND That's the last clip here. stands at reel.caption's head on the stream's plate AND the snackbar reads the hide with Undo

WHEN tap reel.menuSheet.hide GIVEN every clip in the stream is that person's, as in a stream opened from their profile -> the sheet closes AND every clip leaves AND the stream stays AND reel.stage.empty reads Nothing here yet. centred on the stream's black AND reel.snackbar reads the hide with reel.snackbar.action, Undo AND NEVER the stream closes by itself

ALWAYS reel.backDisc is the way out of a stream with no clip left, naming the list it was opened from, and reel.rail, reel.caption, reel.soundDisc and reel.seekLine stand nowhere on it

WHEN tap Undo on the hide's snackbar GIVEN a clip still stands on the screen -> that person is unhidden AND their clips come back in their places in the list AND the screen stays on the clip it shows

WHEN tap Undo on the hide's snackbar GIVEN every clip had left and reel.stage.empty stands -> that person is unhidden AND their clips come back in their places in the list AND the clip the hide was made from takes the screen

WHEN an applicant taps Save or Hide on reel.menuSheet -> it answers as it does for a member

WHEN tap reel.menuSheet.remove -> the think-twice dialog opens over the stream

WHEN the think-twice dialog over the stream is closed while the removal is out -> the dialog closes AND the removal goes on AND the clip stands as it was until it answers AND NEVER a wait word stands on the stream AND NEVER the removal is cancelled (jakob 2026-12-04, question 18; jakob 2026-12-09)

WHEN the removal does not go through GIVEN the dialog was closed while it answered -> the clip stands as it was AND reel.snackbar reads That didn't go through. in its error form, reel.snackbar.icon before reel.snackbar.message and reel.snackbar.action reading Retry, as Reel.md has the error form AND NEVER the removal stands as a row on DidntSign (jakob 2026-12-09)

WHEN tap reel.snackbar.action GIVEN the removal did not go through -> the same removal is asked again AND reel.snackbar goes AND NEVER a wait word stands on the stream

WHEN the removal's error snackbar leaves unanswered -> the clip stands as it was AND NEVER the removal stands as a row on DidntSign

ALWAYS reel.snackbar carries a removal's failure only for a removal that failed while the stream was open, a removal that failed elsewhere keeping its line on the card where it failed and never riding reel.snackbar when its clip comes on screen (jakob 2026-12-10)

WHEN the removal is taken GIVEN the dialog was closed while it answered -> reel.stage.removalMark stands in the clip's place, as for a removal taken with the dialog up

WHEN the reader's own clip's removal is taken -> the stream stays on it AND reel.stage.removalMark, Removed by its author at now, stands in the clip's place, centred on the stage clear of reel.rail AND reel.rail and reel.caption's handle stay AND reel.soundDisc and reel.seekLine go AND NEVER the next clip takes the screen by itself

WHEN a fresh read finds the post on reel.stage removed or redacted by someone else -> its mark stands on reel.stage at once in the clip's place, the anatomy of the reader's own removal, reel.stage.removalMark centred clear of reel.rail with what the post keeps around it AND NEVER the clip plays on AND NEVER the stream moves on by itself

WHEN a guest taps Save, Cite in a new post, Hide or Report on reel.menuSheet -> the guest gate opens AND NEVER reel.menuSheet.citedBy, Opinions on this or License terms raise it, a reading being open to a guest

WHEN an applicant taps Cite in a new post on reel.menuSheet -> the menu closes AND the snackbar reads You can post once you're in. AND NEVER the wizard opens

WHEN tap the scrim, swipe the sheet down, press system Back or press Escape -> the sheet closes AND the stream stands as it was

ALWAYS reel.menuSheet.opinions reads Opinions on this and reel.menuSheet.citedBy its word alone, neither with a number, GIVEN its count cannot be read (jakob 2026-12-28, answers 142, X10)

WHEN tap reel.menuSheet.save GIVEN the save or the unsave does not go through -> it reverts AND reel.snackbar reads That didn't go through. in its error form, reel.snackbar.icon before reel.snackbar.message and reel.snackbar.action reading Retry, as Reel.md has the error form (jakob 2026-12-09)

WHEN tap reel.menuSheet.hide GIVEN the hide does not go through -> the hide reverts AND that person's clips come back as Undo on the hide's snackbar brings them back AND reel.snackbar reads That didn't go through. in its error form with reel.snackbar.action reading Retry (jakob 2026-12-09)

WHEN tap reel.menuSheet.hide GIVEN the row reads Unhide and the unhide does not go through -> the unhide reverts AND reel.snackbar reads That didn't go through. in its error form with reel.snackbar.action reading Retry (jakob 2026-12-09)

WHEN tap reel.snackbar.action GIVEN a save, an unsave, a hide or an unhide did not go through -> the same act is asked again AND reel.snackbar goes
