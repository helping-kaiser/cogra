# EditComposeVideo · `spec:design:behavior-edit-compose-video`

ALWAYS the clip itself never changes at an edit and is never swapped for another

ALWAYS postEdit.video.cover stands beside postEdit.video.thumb at its 96 high and, a cover chosen, at the cover's own shape, a tall clip's 4:5, 76.8 × 96, a square clip's 1:1, a wide clip's 16:9, never the clip's own

ALWAYS postEdit.video.cover is the dashed Add a cover door, a square at the clip tile's height, 96 × 96, GIVEN no cover was ever chosen, even when a taken still exists

ALWAYS postEdit.video.cover shows the chosen cover wearing the Cover pill and is named Change the cover GIVEN a cover was chosen

WHEN tap postEdit.video.cover GIVEN a cover was chosen -> the device's own picker opens AND NEVER the clip's frames are offered

ALWAYS the line A video is the whole post. stands where an add control would

ALWAYS every change the edit makes signs together in one batch

ALWAYS the License row shows the license as signed, with the lock and no action

ALWAYS the Your backing row stands under the License row and reads the post's backing as it stands with the edit, its face and one number

ALWAYS the Your backing row reads the post's backing as it stands GIVEN the edit's pick was never moved

ALWAYS the edit's record carries the pick, the value it adds to the backing, 0.00 GIVEN the author never moved it

ALWAYS an edit whose pick was never moved changes the post's backing by exactly nothing

WHEN tap Adjust on the Your backing row -> the one-axis pad opens over the edit at the edit's pick AND NEVER anything is staged

ALWAYS the pick rides the edit's own record and adds nothing to the footer's count

WHEN tap Add a cover -> the device's own picker opens AND NEVER the clip's frames are offered

WHEN a picture is picked for the cover -> it passes the crop locked to the clip's shape AND the new cover rides the edit's own record

WHEN a new cover lands on the edit GIVEN the edit's own record is not yet staged -> the edit's own record is staged AND the footer counts it once

WHEN a new cover lands on the edit GIVEN the edit's own record is already staged -> NEVER the footer's count moves AND NEVER a record of the cover's own is staged

ALWAYS the References block stands after the tags, with + Cite something, as on every edit

WHEN tap + Cite something -> the citation picker opens AND its arrow reads Back to the post

WHEN tap the clip's remove control -> the clip leaves whole AND the words edit stands with its field empty

WHEN tap Describe the video -> the describe sheet opens on one description for the clip, none for its cover

WHEN tap the × of a tag the post already carries -> the withdrawal of that tag is staged in the batch AND the chip leaves the row for the line Withdrawn: under the tags AND the footer counts one more AND NEVER a dialog asks

WHEN tap the × of a tag picked in this same edit -> the pick is unstaged AND the chip leaves the row AND the footer counts one fewer AND NEVER a withdrawal is staged AND NEVER a dialog asks

WHEN tap Undo on a Withdrawn: line -> the withdrawal is unstaged AND the chip returns as it stood AND the line goes AND the footer counts the withdrawal's record off

WHEN press Sign the edit GIVEN the signing is taken -> the post opens with the edit settling, or the stream holding its one clip for a clip at least as tall as it is wide (Reel.md), or the stream the edit began in on that clip for an edit begun from reel.menuSheet (Reel.md), AND the clip points at the cover the edit set, if it set one AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a, 2b and 29)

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

ALWAYS an upload has landed only once the server reports its file ready, so a file the server re-encodes after its bytes arrive reads as still uploading until then, its thumbnail keeping its ring and the gate line counting it among the uploads still running

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN the last upload lands GIVEN Sign the edit was pressed while the uploads ran -> signing proceeds AND NEVER a second press is asked

WHEN an upload fails GIVEN Sign the edit was pressed while the uploads ran -> the held press drops AND the gate line takes its fault reading AND Sign the edit reads Sign the edit again AND the header X is named as at rest again AND NEVER anything is signed

ALWAYS Sign the edit is disabled GIVEN the gate line shows its fault reading

WHEN press Retry GIVEN the held press dropped -> the gate runs again AND NEVER signing proceeds until Sign the edit is pressed again

WHEN the cover the edit set fails to upload -> postEdit.video.cover is marked AND the line One picture didn't upload. stands under the clip and its cover with Retry and Remove it AND the gate line takes its fault reading

WHEN press Retry under the clip and its cover -> the cover's upload tries again AND the gate runs again

WHEN press Remove it under the clip and its cover -> the new cover leaves the batch AND postEdit.video.cover reads as it stood before the edit, the chosen cover or the Add a cover door AND the gate line goes AND Sign the edit is enabled

WHEN the last upload lands GIVEN Sign the edit was not pressed -> the upload line goes AND Sign the edit stays as it was

WHEN press the header back arrow or the header X GIVEN the batch holds an act and Sign the edit was not pressed -> the dialog Discard the changes? opens over the edit with Nothing is kept. AND NEVER the changes are discarded unasked

WHEN press the header back arrow GIVEN the batch is empty and Sign the edit was not pressed -> the edit is left toward where it began AND NEVER a dialog asks

WHEN press the header X GIVEN the batch is empty and Sign the edit was not pressed -> the edit is left AND nothing is kept or discarded AND NEVER a dialog asks

WHEN tap Discard in the dialog Discard the changes? -> the changes are discarded AND the edit is left toward where it began with the post as it was AND NEVER a draft is kept

WHEN press Sign the edit -> the header X is named Close from the press itself AND NEVER the dialog Discard the changes? opens while it signs

WHEN press the header back arrow, the header X or the system's Back GIVEN Sign the edit was pressed and has not answered -> the edit closes AND the edit goes on, its wait and its answer on the edited card as SigningAfterClose draws them AND NEVER the edit is cancelled

WHEN the server refuses the cover the edit set at its upload -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands on the gate AND Sign the edit is disabled until Remove it under the clip and its cover takes the cover out

WHEN the server refuses the cover the edit set at its upload -> the line One picture didn't upload. stands under the clip and its cover with Remove it alone AND NEVER Retry stands under them, retrying being unable to change the answer

WHEN the signing gets no answer GIVEN the edit stands open -> postEdit.fault reads That didn't send. Try again. in postEdit.sign's place AND postEdit.fault.retry stands under it, outlined, AND postEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN the signing is answered with a refusal GIVEN the edit stands open and the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> postEdit.fault reads That didn't go through. Try again. in postEdit.sign's place AND postEdit.fault.retry stands under it, outlined, AND postEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN press postEdit.fault.retry -> the same signing is asked again AND past 200ms the commit's slot reads Signing the edit… AND the header's X is named Close

ALWAYS the header's arrow and X are the edit's way back GIVEN postEdit.fault stands, and no Back stands under the fault's Retry

ALWAYS one edit of a post is in flight at a time, and an edit refused because the last one is still in flight is never answered with the bug notice

WHEN the edit opens GIVEN the last edit of this post has not landed, or the post itself has not landed since it was signed -> Sign the edit stays visible and inert AND postEdit.settling.line reads Your last change is still settling. in the quiet voice, in the place the footer's Nothing to sign yet takes, drawn once on EditCompose's board at its settling state AND NEVER anything is signed AND NEVER the bug notice answers

WHEN the server drops this edit, not yet signed, because the same post's edit was prepared somewhere else GIVEN the edit stands open -> the edit answers as EditCompose's does, postEdit.elsewhere.line in the footer's place AND Sign the edit stays visible and inert AND every field keeps what was typed AND NEVER Retry appears

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id while the post or its last edit has not landed -> the edit holds as EditCompose's does, postEdit.settling.line in the footer's place AND everything the reader chose stays as it was AND NEVER Retry appears AND NEVER the bug notice answers

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id because the post was removed while the edit stood open -> the edit closes as EditCompose's does, onto the post's page with the removal mark AND NEVER anything is signed AND NEVER Retry appears

WHEN the last edit lands GIVEN the edit stands open -> postEdit.settling goes AND Sign the edit answers as the batch says

WHEN the last edit never lands, its did-not-land card arriving, GIVEN the edit stands open -> postEdit.settling goes AND Sign the edit answers as the batch says

ALWAYS the line under the clip and its cover reads Limit reached for now. in the place of a cover's One picture didn't upload., its Retry and Remove it staying, and the gate line reads it before Signing waits for it. with Retry in the place of One picture didn't upload., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

WHEN the key is restored GIVEN the restore began at the key-absent seal Sign the edit opened -> that seal stands again with the edit intact, as EditCompose's does (jakob 2026-12-16, point e)

ALWAYS Sign the edit takes no press from the picker's return with a picture for the cover until the cover's crop has opened, and never dims for it (jakob 2026-12-28, answers 142, K)

WHEN the cover's crop is backed out of GIVEN Sign the edit was pressed and is held for uploads -> the held press drops AND NEVER anything is signed (jakob 2026-12-24, the implementation session's question 104)

ALWAYS the edit is locked from the press of Sign the edit, held at the upload gate or not, every field, the clip and its cover, every tag, citation and fact row refusing and never dimming, until the held press drops or the signing did not work (jakob 2026-12-28, answers 142, X14)

WHEN the signing starts GIVEN a sheet stands open over the edit -> the sheet closes (jakob 2026-12-28, answers 142, X14)

WHEN the signing is found expired GIVEN the edit stands open -> postEdit.fault reads That didn't go through. Try again. with postEdit.fault.retry, which signs afresh, as NetworkError.md has it (jakob 2026-12-28, answers 142, X18)
