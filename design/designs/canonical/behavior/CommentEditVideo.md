# CommentEditVideo · `spec:design:behavior-comment-edit-video`

ALWAYS the comment's clip is never swapped in an edit

WHEN tap the clip's remove control -> the clip leaves whole, taking the comment's media with it AND the comment is its words

WHEN a video is picked at the edit GIVEN the comment holds words alone on the edit's own state -> the clip takes the Video row AND starts uploading at once AND commentEdit.video.cover beside it is the dashed Add a cover door AND NEVER a crop step opens

WHEN a clip is picked at the edit -> the clip rides the edit's own record, staged once AND NEVER a record of the clip's own is staged

ALWAYS the line Uploading N of M — signing waits for the video. stands above the acts footer GIVEN the clip picked in the edit is uploading

ALWAYS the gate names what is still uploading GIVEN a clip picked in the edit and a new cover upload together: Uploading 0 of 2 — signing waits for the video. while the clip climbs, then Uploading 1 of 2 — signing waits for the cover. once the clip has landed, the two lines the gate already has

ALWAYS no note stands under the clip and its cover GIVEN a clip picked in the edit, with a cover or without one

WHEN tap Add a cover GIVEN the clip was picked in the edit -> the platform's own picker opens AND NEVER the clip's frames are offered

WHEN the clip picked in the edit fails to upload -> its thumbnail is marked AND the line That video didn't upload. stands under it with Retry and Remove it AND the gate line reads The video didn't upload. Signing waits for it. followed by Retry AND Sign the edit is disabled

WHEN press Retry GIVEN the clip picked in the edit failed -> the clip's upload tries again AND the gate runs again

WHEN press Remove it under the failed clip -> the clip leaves the batch AND the comment is its words again AND the gate line goes AND Sign the edit is enabled

WHEN a second video is picked GIVEN the edit holds a clip -> the second is refused under the Video row with A comment carries one video. and Remove it alone AND NEVER the second replaces the first

WHEN tap the × of a tag the comment already carries -> the withdrawal of that tag is staged in the batch AND the chip leaves the row for the line Withdrawn: under the tags AND the footer counts one more AND NEVER a dialog asks

WHEN tap the × of a tag picked in this same edit -> the pick is unstaged AND the chip leaves the row AND the footer counts one fewer AND NEVER a withdrawal is staged AND NEVER a dialog asks

WHEN tap Undo on a Withdrawn: line -> the withdrawal is unstaged AND the chip returns as it stood AND the line goes AND the footer counts the withdrawal's record off

ALWAYS commentEdit.video.cover stands beside commentEdit.video.thumb at the comment's square, 56 × 56, the clip tile's height

ALWAYS commentEdit.video.cover shows the cover wearing the Cover pill and is named Change the cover GIVEN the comment's clip has a cover

ALWAYS commentEdit.video.cover is the dashed tile with the add glyph and the words Add a cover stand beside it as the door's label GIVEN the comment's clip has no cover

WHEN tap commentEdit.video.cover -> the platform's own picker opens AND NEVER the clip's frames are offered

WHEN a picture comes back from the picker -> it passes through the cover's crop, locked to the comment's square, before it lands on the edit

WHEN a new cover lands on the edit GIVEN the edit's own record is not yet staged -> the edit's own record is staged AND the footer counts it once

WHEN a new cover lands on the edit GIVEN the edit's own record is already staged -> NEVER the footer's count moves AND NEVER a record of the cover's own is staged

WHEN the edit with a new cover is signed -> the clip's attachment points at the new picture AND NEVER the clip itself changes

ALWAYS the line Uploading N of M — signing waits for the cover. stands above the acts footer GIVEN the cover the edit set is uploading

ALWAYS Sign the edit is enabled GIVEN an upload is running

WHEN press Sign the edit GIVEN an upload is running -> Sign the edit refuses a second press AND NEVER anything is signed before the last upload lands AND NEVER Sign the edit dims

WHEN the signing has not answered 200ms after a press of Sign the edit, held at the upload gate or not -> Sign the edit reads Signing the edit… in its own place AND NEVER a spinner appears

ALWAYS the cover the edit set wears its upload's progress as a ring on its thumbnail, the ring drawn once on EditCompose's board at its uploading state GIVEN it is still uploading

ALWAYS a failed cover's line reads One picture didn't upload., the cover being one picture

WHEN the signing has not answered 5s after the press -> the line Still signing — the network is slow right now. stands under the acts footer AND NEVER a progress indicator appears

WHEN the signing answers GIVEN the slow line stands under the acts footer -> the slow line goes

WHEN press Sign the edit GIVEN the count the signing prepared differs from the count the footer read -> the held press drops AND the footer reads the prepared count AND Sign the edit reads Sign the edit again AND the line The count changed while you were editing — check it, then sign again. stands under the acts footer AND NEVER anything is signed

WHEN press Sign the edit again GIVEN the count line stands under the acts footer -> the count line goes

ALWAYS an upload has landed only once the server reports its file ready, so a clip the server re-encodes after its bytes arrive reads as still uploading until then, its tile keeping its ring and the gate line counting it among the uploads still running

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN the last upload lands GIVEN Sign the edit was pressed while the uploads ran -> signing proceeds AND NEVER a second press is asked

WHEN an upload fails GIVEN Sign the edit was pressed while the uploads ran -> the held press drops AND the gate line takes its fault reading AND Sign the edit reads Sign the edit again AND the header X is named as at rest again AND NEVER anything is signed

ALWAYS Sign the edit is disabled GIVEN the gate line shows its fault reading

WHEN press Retry GIVEN the held press dropped -> the gate runs again AND NEVER signing proceeds until Sign the edit is pressed again

WHEN the cover the edit set fails to upload -> commentEdit.video.cover is marked AND the line One picture didn't upload. stands under the clip and its cover with Retry and Remove it AND the gate line takes its fault reading

WHEN press Retry under the clip and its cover -> the cover's upload tries again AND the gate runs again

WHEN press Remove it under the clip and its cover -> the new cover leaves the batch AND commentEdit.video.cover reads as it stood before the edit, the cover it had or the Add a cover door AND the gate line goes AND Sign the edit is enabled

WHEN the last upload lands GIVEN Sign the edit was not pressed -> the upload line goes AND Sign the edit stays as it was

WHEN the write rule refuses the edit -> nothing is staged AND the notice's fact ends Nothing was signed — your edit is still here. AND the way out under the notice reads Not now AND NEVER the notice says a draft is kept AND NEVER Retry appears

WHEN press Not now on the write rule's notice -> the notice goes AND the comment edit stands again with the changes as they were

WHEN press Sign the edit GIVEN the signing key is not on this device -> the key-absent seal stands, its way out reading Not now, back to the edit with the changes as they were AND nothing is staged or signed AND NEVER Keep the draft, restore later stands

WHEN press Sign the edit -> the header X is named Close from the press itself AND NEVER the dialog Discard the changes? opens while it signs

WHEN press the header back arrow, the header X or the system's Back GIVEN Sign the edit was pressed and has not answered -> the edit closes AND the edit goes on, its wait and its answer on the edited card as SigningAfterClose draws them AND NEVER the edit is cancelled

WHEN the server refuses the cover the edit set at its upload -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands on the gate AND Sign the edit is disabled until Remove it under the clip and its cover takes the cover out

WHEN the server refuses the cover the edit set at its upload -> the line One picture didn't upload. stands under the clip and its cover with Remove it alone AND NEVER Retry stands under them, retrying being unable to change the answer

WHEN the server refuses a clip picked in the edit at its upload -> the gate line reads The video didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands on the gate AND Sign the edit is disabled until Remove it under the clip takes the clip out

WHEN the server refuses a clip picked in the edit at its upload -> the line That video didn't upload. stands under the clip with Remove it alone AND NEVER Retry stands under it, retrying being unable to change the answer

WHEN the signing gets no answer GIVEN the edit stands open -> commentEdit.fault reads That didn't send. Try again. in commentEdit.sign's place AND commentEdit.fault.retry stands under it, outlined, AND commentEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN the signing is answered with a refusal GIVEN the edit stands open and the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> commentEdit.fault reads That didn't go through. Try again. in commentEdit.sign's place AND commentEdit.fault.retry stands under it, outlined, AND commentEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN press commentEdit.fault.retry -> the same signing is asked again AND past 200ms the commit's slot reads Signing the edit… AND the header's X is named Close

ALWAYS the header's arrow and X are the edit's way back GIVEN commentEdit.fault stands, and no Back stands under the fault's Retry

ALWAYS one edit of a comment is in flight at a time, and an edit refused because the last one is still in flight is never answered with the bug notice

WHEN the edit opens GIVEN the last edit of this comment has not landed, or the comment itself has not landed since it was signed -> Sign the edit stays visible and inert AND commentEdit.settling.line reads Your last change is still settling. in the quiet voice, in the place the footer's Nothing to sign yet takes, drawn once on CommentEdit's board at its settling state AND NEVER anything is signed AND NEVER the bug notice answers

WHEN the server drops this edit, not yet signed, because the same comment's edit was prepared somewhere else GIVEN the edit stands open -> the edit answers as CommentEdit's does, its line in the footer's place AND Sign the edit stays visible and inert AND every field keeps what was typed AND NEVER Retry appears

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id while the comment or its last edit has not landed -> the edit holds as CommentEdit's does, commentEdit.settling.line in the footer's place AND everything the reader chose stays as it was AND NEVER Retry appears AND NEVER the bug notice answers

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id because the comment was removed while the edit stood open -> the edit closes as CommentEdit's does, onto the post's page with the removal mark AND NEVER anything is signed AND NEVER Retry appears

WHEN the last edit lands GIVEN the edit stands open -> commentEdit.settling goes AND Sign the edit answers as the batch says

WHEN the last edit never lands, its did-not-land card arriving, GIVEN the edit stands open -> commentEdit.settling goes AND Sign the edit answers as the batch says

ALWAYS the key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep the draft, restore later, GIVEN the account can never sign again

ALWAYS the line under the clip reads Limit reached for now. in the place of That video didn't upload. or a cover's One picture didn't upload., its Retry and Remove it staying, and the gate line reads it before Signing waits for it. with Retry in the place of The video didn't upload. or One picture didn't upload., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

WHEN the key is restored GIVEN the restore began at the key-absent seal Sign the edit opened -> that seal stands again with the edit intact, the changes as they were AND NEVER the edit is lost (jakob 2026-12-16, point e)

ALWAYS Sign the edit takes no press from the picker's return with a picture for the cover until the cover's crop has opened, and never dims for it (jakob 2026-12-28, answers 142, K)

WHEN the cover's crop is backed out of GIVEN Sign the edit was pressed and is held for uploads -> the held press drops AND NEVER anything is signed (jakob 2026-12-24, the implementation session's question 104)

ALWAYS the edit is locked from the press of Sign the edit, held at the upload gate or not, every field, the clip and its cover, every tag, citation and fact row refusing and never dimming, until the held press drops or the signing did not work (jakob 2026-12-28, answers 142, X14)

WHEN the signing starts GIVEN a sheet stands open over the edit -> the sheet closes (jakob 2026-12-28, answers 142, X14)

WHEN the signing is found expired GIVEN the edit stands open -> commentEdit.fault reads That didn't go through. Try again. with commentEdit.fault.retry, which signs afresh, as NetworkError.md has it (jakob 2026-12-28, answers 142, X18)
