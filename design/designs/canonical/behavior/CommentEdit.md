# CommentEdit · `spec:design:behavior-comment-edit`

ALWAYS the comment edit is one screen and one batch: words, pictures or one video, tags, citations and the license

ALWAYS the comment edit's license row is locked

ALWAYS commentEdit.target names the post the comment stands on, Your comment on, then the post's title in quotes, then a full stop, as Your comment on "The long way home"., whether the comment answers the post or another comment, on every host the edit opens from — the thread, History, Saved and the profile's Comments tab

ALWAYS commentEdit.target names the post by its stand-in GIVEN the post has no title — a words post by its first line, a media post as Pictures by @ada or A video by @ada

ALWAYS commentEdit.target reads Your comment on, then the post's author's handle, then 's removed post., as Your comment on @ada's removed post., GIVEN the post was removed, as the comment card names it

ALWAYS commentEdit.target names the post by its title, or its stand-in, as for any post, and never by a handle GIVEN the post is a deleted account's and still there

ALWAYS commentEdit.target reads Your comment on a deleted account's removed post. and never the post's title GIVEN the post was a deleted account's and its content went with the account

ALWAYS the comment edit holds at most four pictures, each the square its author framed

ALWAYS the footer reads the live count of the batch, You're signing N things

WHEN tap the acts footer -> the acts sheet opens over the edit

WHEN tap a picture's remove control -> the picture leaves the batch

WHEN tap + Add pictures -> the platform's own picker opens AND NEVER a pick stage opens

WHEN pictures come back from the picker at the edit -> the comment's square crop opens, its strip holding every picture of the comment with the new ones selected first, AND they join commentEdit.pictures as their squares at its Next AND the cropped exports of the pictures added or re-framed start uploading

ALWAYS a picture the comment already holds can be re-framed in the comment's square crop, within its published square, tighter and never wider

ALWAYS a picture the comment already holds uploads again only when the crop changed its framing, its new square a replacement of it in the signed edit, and never otherwise

ALWAYS a picture the crop replaced rides the edit's own record, the comment's new content state, staging it when nothing else has and adding nothing to the footer's count when it is already staged

WHEN press the comment's square crop's back arrow GIVEN it was opened from the edit -> the edit comes back as it was before the crop opened AND every picture added and every framing changed in that visit goes unused

ALWAYS the comment edit's add row reads + Add pictures or a video GIVEN the comment holds words alone, no picture and no clip

ALWAYS whether the comment holds words alone is read on the edit's own state, so a comment whose pictures or clip were removed in this edit holds words alone and may take a video

ALWAYS commentEdit.pictures holds commentEdit.pictures.add alone, with no commentEdit.pictures.label, no commentEdit.pictures.thumb, no commentEdit.pictures.crop and no commentEdit.pictures.describeRow, GIVEN the comment holds words alone

ALWAYS commentEdit.pictures.crop reads Crop the pictures and stands directly above commentEdit.pictures.describeRow, in the describe door's pattern, its words the same for one picture as for four, GIVEN the comment holds pictures

WHEN tap commentEdit.pictures.crop -> the comment's square crop opens from the edit with every picture of the comment in its strip, the first picture in the crop viewport AND NEVER the picker opens

ALWAYS a picture's thumbnail on commentEdit.pictures carries its remove control alone and opens no crop

WHEN tap + Add pictures or a video -> the platform's own picker opens AND NEVER a pick stage opens

WHEN a video is picked from + Add pictures or a video -> the clip arrives as the comment's video with its cover row, as CommentEditVideo draws it

WHEN a video is picked at the edit GIVEN the comment holds pictures -> the refusal A comment carries pictures or one video, not both. stands under commentEdit.pictures with Remove it alone AND NEVER the video is taken

WHEN tap the × of a tag the comment already carries -> the withdrawal of that tag is staged in the batch AND the chip leaves the row for the line Withdrawn: under the tags AND the footer counts one more AND NEVER a dialog asks

WHEN tap the × of a citation the comment already carries -> the withdrawal of that citation is staged in the batch AND the row leaves for the line Withdrawn: under the references AND the footer counts the withdrawal's counter-records, possibly more than one AND NEVER a dialog asks

WHEN tap the × of a tag picked in this same edit -> the pick is unstaged AND the chip leaves the row AND the footer counts one fewer AND NEVER a withdrawal is staged AND NEVER a dialog asks

WHEN tap the × of a citation picked in this same edit -> the pick is unstaged AND the footer counts one fewer AND NEVER a withdrawal is staged AND NEVER a dialog asks

WHEN tap Undo on a Withdrawn: line -> the withdrawal is unstaged AND the chip or the row returns as it stood AND the line goes AND the footer counts the withdrawal's records off

WHEN tap a staged tag chip -> the tag's pair opens in a sheet over the edit

WHEN tap a staged citation's row -> the citation's pair opens in a sheet over the edit

ALWAYS a standing citation whose target was removed keeps its row, wearing the removed-mark face in place of a live preview, with Removed by its author where the name stood GIVEN its author removed it

ALWAYS commentEdit.references.stagedReference.name reads Removed under the platform's rules, wrapping to a second line and the row growing, never cut GIVEN a passed proposal or CoGra removed the target

ALWAYS a standing citation whose target was removed keeps its pair, its sheet and its ×, and adds nothing to the batch by standing

ALWAYS the line Uploading N of M — signing waits for the picture. stands above the acts footer GIVEN pictures the edit took or re-framed are uploading and M is 1

ALWAYS the line Uploading N of M — signing waits for the pictures. stands above the acts footer GIVEN pictures the edit took or re-framed are uploading and M is 2 or more

ALWAYS Sign the edit is enabled GIVEN an upload is running

WHEN press Sign the edit GIVEN an upload is running -> Sign the edit refuses a second press AND NEVER anything is signed before the last upload lands AND NEVER Sign the edit dims

WHEN the signing has not answered 200ms after a press of Sign the edit, held at the upload gate or not -> Sign the edit reads Signing the edit… in its own place AND NEVER a spinner appears

ALWAYS each picture the edit took or re-framed that is still uploading wears its progress as a ring on its thumbnail, the ring drawn once on EditCompose's board at its uploading state

WHEN the signing has not answered 5s after the press -> the line Still signing — the network is slow right now. stands under the acts footer AND NEVER a progress indicator appears

WHEN the signing answers GIVEN the slow line stands under the acts footer -> the slow line goes

WHEN press Sign the edit GIVEN the count the signing prepared differs from the count the footer read -> the held press drops AND the footer reads the prepared count AND Sign the edit reads Sign the edit again AND the line The count changed while you were editing — check it, then sign again. stands under the acts footer AND NEVER anything is signed

WHEN press Sign the edit again GIVEN the count line stands under the acts footer -> the count line goes

ALWAYS an upload has landed only once the server reports its file ready, so a file the server re-encodes after its bytes arrive reads as still uploading until then, its thumbnail keeping its ring and the gate line counting it among the uploads still running

ALWAYS a clip whose re-encode failed reads as a file the server refused, That video didn't upload. with Remove it alone where its row or stage stands and The video didn't upload. on a seal's gate, and never Retry

WHEN the last upload lands GIVEN Sign the edit was pressed while the uploads ran -> signing proceeds AND NEVER a second press is asked

WHEN an upload fails GIVEN Sign the edit was pressed while the uploads ran -> the held press drops AND the gate line takes its fault reading AND Sign the edit reads Sign the edit again AND the header X is named as at rest again AND NEVER anything is signed

ALWAYS Sign the edit is disabled GIVEN the gate line shows its fault reading

WHEN the server refuses a picture the edit took at its upload -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands on the gate AND Sign the edit is disabled until Remove it under the pictures takes the picture out

WHEN press Retry GIVEN the held press dropped -> the gate runs again AND NEVER signing proceeds until Sign the edit is pressed again

WHEN a picture the edit took fails to upload -> its thumbnail is marked AND the line One picture didn't upload. stands under the pictures with Retry and Remove it AND the gate line takes its fault reading

WHEN the server refuses a picture the edit took at its upload -> the line One picture didn't upload. stands under the pictures with Remove it alone AND NEVER Retry stands under the pictures, retrying being unable to change the answer

WHEN the re-framed square of a picture the comment already holds fails to upload -> its thumbnail is marked AND the line One picture didn't upload. stands under the pictures with Retry and Undo AND the gate line takes its fault reading AND Sign the edit is disabled AND NEVER Remove it stands for that picture

WHEN the server refuses the re-framed square of a picture the comment already holds at its upload -> the line One picture didn't upload. stands under the pictures with Undo alone AND the gate line reads the fact alone AND Sign the edit is disabled until Undo drops the re-crop AND NEVER Retry or Remove it stands for that picture

WHEN press Undo under the pictures -> the re-crop is dropped AND the picture stands as published AND the line and its mark on the thumbnail go AND NEVER the picture leaves the comment

ALWAYS a picture added in this edit whose upload fails or is refused keeps Remove it, nothing published standing behind it

WHEN press Retry under the pictures -> the failed upload tries again AND the gate runs again

WHEN press Remove it under the pictures GIVEN nothing else the edit took is uploading -> the failed picture leaves the batch AND the gate line goes AND Sign the edit is enabled

WHEN the last upload lands GIVEN Sign the edit was not pressed -> the upload line goes AND Sign the edit stays as it was

WHEN tap Sign the edit -> Sign the edit refuses a second press until the signing answers AND NEVER Sign the edit dims

WHEN the signing has not answered 200ms after the press -> Sign the edit reads Signing the edit… AND NEVER a spinner appears

WHEN the signing is taken GIVEN the edit was opened from the thread -> the thread reopens AND the edit settles on its card wearing Still settling

WHEN the signing is taken GIVEN the edit was opened off the thread, from History, Saved or the profile's Comments tab -> that host comes back as it was left AND the edited comment's card settles in place there wearing Still settling, as the thread's card settles AND NEVER the thread opens

WHEN the signing gets no answer GIVEN the edit stands open -> commentEdit.fault reads That didn't send. Try again. in commentEdit.sign's place AND commentEdit.fault.retry stands under it, outlined, AND commentEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN the signing is answered with a refusal GIVEN the edit stands open and the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> commentEdit.fault reads That didn't go through. Try again. in commentEdit.sign's place AND commentEdit.fault.retry stands under it, outlined, AND commentEdit.acts stays above the line AND everything the reader chose stays as it was

WHEN press commentEdit.fault.retry -> the same signing is asked again AND past 200ms the commit's slot reads Signing the edit… AND the header's X is named Close

ALWAYS the header's arrow and X are the edit's way back GIVEN commentEdit.fault stands, and no Back stands under the fault's Retry

WHEN the write rule refuses the edit -> nothing is staged AND the notice's fact ends Nothing was signed — your edit is still here. AND the way out under the notice reads Not now AND NEVER the notice says a draft is kept AND NEVER Retry appears

WHEN press Not now on the write rule's notice -> the notice goes AND the comment edit stands again with the changes as they were

WHEN press Sign the edit GIVEN the signing key is not on this device -> the key-absent seal stands, its way out reading Not now, back to the edit with the changes as they were AND nothing is staged or signed AND NEVER Keep the draft, restore later stands

WHEN the signing is refused for one staged citation GIVEN the cited post never landed -> that citation's row reads This post didn't land, so it can't be cited. followed by Remove it AND Sign the edit stays AND NEVER Retry appears

WHEN the signing is refused for one staged tag GIVEN the tag never landed -> the line This tag didn't land. stands under the tags in the failure voice followed by Remove it AND Sign the edit stays AND NEVER Retry appears AND NEVER a reason is given AND NEVER the tag picker's name lines stand on the edit

ALWAYS the refused tag's chip wears the error ring GIVEN more than one tag stands on the row

WHEN press Remove it under the tags -> the refused pick is unstaged as its chip's × unstages it AND the line goes AND the footer counts one fewer

WHEN the signing is refused for one staged act GIVEN the act's target landed -> the notice This shouldn't have happened takes the commit's place AND Try again, Report a problem and Discard the edit stand with it

WHEN tap Discard the edit under the notice This shouldn't have happened GIVEN nothing of the edit landed -> the discard dialog Discard the changes? opens over the edit with Nothing is kept. AND NEVER the changes are discarded unasked

ALWAYS one edit of a comment is in flight at a time, and an edit refused because the last one is still in flight is never answered with the bug notice

WHEN the edit opens GIVEN the last edit of this comment has not settled -> Sign the edit stays visible and inert AND commentEdit.settling.line reads Your last change is still settling. in the quiet voice, in the place the footer's Nothing to sign yet takes AND NEVER anything is signed AND NEVER the bug notice answers

WHEN the edit opens GIVEN the comment itself has not landed since it was signed -> the edit holds as when its last edit has not landed, commentEdit.settling.line in the same place AND Sign the edit stays visible and inert AND NEVER anything is signed AND NEVER the bug notice answers

ALWAYS commentEdit.settling is announced politely, as a status, and never takes the failure voice

ALWAYS commentEdit.tags.withdrawn and commentEdit.references.withdrawn stand while the edit holds for its last edit, each with its Undo, as at any other time (jakob 2026-12-04, question 24)

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id while the comment or its last edit has not landed -> the edit holds as it opens while the last edit settles, commentEdit.settling.line in the footer's place AND Sign the edit stays visible and inert AND everything the reader chose stays as it was AND NEVER anything is signed AND NEVER Retry appears AND NEVER the line takes the failure voice AND NEVER the bug notice answers

ALWAYS BAD_INPUT at id answers the held edit only GIVEN the edit's own read finds the comment or its last edit not landed, the same code refusing an edit of a comment removed while the edit stood open

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id because the comment was removed while the edit stood open -> the edit closes onto the post's page, the comment wearing its removal mark AND NEVER anything is signed AND NEVER Retry appears AND NEVER the bug notice answers

WHEN the last edit lands GIVEN the edit stands open -> commentEdit.settling goes AND the footer reads the batch as it stands AND Sign the edit answers as the batch says

WHEN the last edit never lands, its did-not-land card arriving, GIVEN the edit stands open -> commentEdit.settling goes AND the footer reads the batch as it stands AND Sign the edit answers as the batch says

WHEN a change is staged GIVEN the last edit has not landed -> the change is kept AND commentEdit.settling.line stays in the footer's place AND Sign the edit stays inert until the hold lifts AND NEVER the staged change lifts the hold

WHEN the server drops this edit, not yet signed, because the same comment's edit was prepared somewhere else GIVEN the edit stands open -> the line This edit was opened somewhere else. It can't be signed from here, but your text stays to copy. stands in the footer's place, as EditCompose's board draws it at its opened chip's elsewhere AND Sign the edit stays visible and inert AND every field keeps what was typed, its text selectable to copy AND NEVER the did-not-land card Your edit didn't land answers it AND NEVER Retry appears

WHEN an edit that was taken never lands -> the did-not-land card Your edit didn't land arrives in the feed, ComposeExpired's family

WHEN the stage opens -> focus lands on the stage's heading AND NEVER the keyboard rises before a field is tapped

WHEN the keyboard is up -> the stage's pinned foot stays at the bottom, under the keyboard, AND the words field takes the room and is brought into view AND the reader closes the keyboard to reach the commit AND NEVER the foot rides above the keyboard

WHEN press Sign the edit -> the header X is named Close from the press itself AND NEVER the dialog Discard the changes? opens while it signs

WHEN press the header back arrow, the header X or the system's Back GIVEN Sign the edit was pressed and has not answered -> the edit closes AND the edit goes on, its wait and its answer on the edited card as SigningAfterClose draws them AND NEVER the edit is cancelled

ALWAYS the key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep the draft, restore later, GIVEN the account can never sign again

ALWAYS the line under the pictures reads Limit reached for now. in the place of One picture didn't upload., its Retry and Remove it, or Retry and Undo for a re-framed square, staying, and the gate line reads it before Signing waits for it. with Retry in the place of One picture didn't upload., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

WHEN the key is restored GIVEN the restore began at the key-absent seal Sign the edit opened -> that seal stands again with the edit intact, the changes as they were AND NEVER the edit is lost (jakob 2026-12-16, point e)

ALWAYS Sign the edit takes no press from the picker's return until the crop has opened, and never dims for it (jakob 2026-12-28, answers 142, K)

WHEN the crop is backed out of GIVEN Sign the edit was pressed and is held for uploads -> the held press drops AND NEVER anything is signed (jakob 2026-12-24, the implementation session's question 104)

ALWAYS the edit is locked from the press of Sign the edit, held at the upload gate or not, every field, picture, tag, citation and fact row refusing and never dimming, until the held press drops or the signing did not work (jakob 2026-12-28, answers 142, X14)

WHEN the signing starts GIVEN a sheet stands open over the edit -> the sheet closes (jakob 2026-12-28, answers 142, X14)

WHEN the signing is found expired GIVEN the edit stands open -> commentEdit.fault reads That didn't go through. Try again. with commentEdit.fault.retry, which signs afresh, as NetworkError.md has it (jakob 2026-12-28, answers 142, X18)

ALWAYS two lines One picture didn't upload. stand under the pictures, one under the other, each with its own Retry and its own way out, Remove it for the added picture and Undo for the re-framed one, GIVEN an added picture and a re-framed picture fail together (jakob 2026-12-28, answers 142, X26)

ALWAYS the line under the pictures reads N pictures didn't upload., as 2 pictures didn't upload., with Retry and Remove them GIVEN more than one picture added in this edit fails to upload (jakob 2026-12-28, answers 142, X26)

WHEN the edit's approval gets no word back GIVEN the edit stands open -> commentEdit.fault reads Can't reach the server — this may or may not have gone through. in commentEdit.sign's place AND commentEdit.fault.retry stands under it, outlined, AND commentEdit.acts stays above the line AND the header's X is named Close

ALWAYS the edit stays locked exactly as it is while it signs, no field, picture, tag, citation or fact row opening, GIVEN its approval got no word back

WHEN press commentEdit.fault.retry GIVEN the edit's approval got no word back -> the server is asked what became of the attempt before anything is signed AND NEVER a second edit is signed

WHEN the server answers that the attempt was taken GIVEN commentEdit.fault.retry asked it after no word back -> the edit closes as a signed edit closes

WHEN the server answers that the attempt was not taken GIVEN commentEdit.fault.retry asked it after no word back -> the same signing is asked again AND past 200ms the commit's slot reads Signing the edit…

WHEN press the header's arrow or X GIVEN the edit's approval got no word back -> the edit closes AND the edited card stands as it was AND the edit stands as a row on DidntSign in the same words, its Retry asking the server first AND NEVER the edit is cancelled

WHEN the signing answers that part of the edit landed and the rest was refused GIVEN the edit stands open -> the edit stays open AND commentEdit.acts counts only what is left, as You're signing 1 thing AND what did not land keeps its own line, commentEdit.tags.refused under the tags, the refused citation's under its row, or commentEdit.fault for the edit's own record AND NEVER the edit closes as a signed edit closes (jakob 2026-12-28, G)

ALWAYS the commit stays Sign the edit GIVEN the edit's own record landed and a tag or a citation did not (jakob 2026-12-28, G)

ALWAYS commentEdit.fault reads That didn't go through. Try again. over Retry in the commit's place GIVEN part of the edit landed, the edit's own record was refused and no tag of the edit was refused (jakob 2026-12-28, G; jakob 2026-12-29, answers 147, point 8)

WHEN press Sign the edit, or Retry under commentEdit.fault, GIVEN part of the edit landed and nothing was changed since -> only the rest is signed AND NEVER a landed part is signed again (jakob 2026-12-28, G)

ALWAYS each landed row of the acts sheet reads Landed in its count's slot, in the quiet register, and the sheet's title counts only what is left, as 1 thing, signed, GIVEN part of the edit landed (CommentEditActs) (jakob 2026-12-28, G)

ALWAYS a withdrawal that landed has no Withdrawn: line and no Undo GIVEN the rest of its edit did not land

WHEN the edit is changed GIVEN part of it landed and has not settled -> the edit holds, commentEdit.settling.line reading Your last change is still settling. in the footer's place AND Sign the edit stays visible and inert AND everything the reader chose stays as it was AND the line of what did not land stays AND NEVER anything is signed (jakob 2026-12-28, G)

WHEN the landed part settles GIVEN a changed edit held for it -> commentEdit.settling goes AND the edit stands on the comment as it landed, with the reader's changes on it AND the footer counts only what is left AND Sign the edit signs it as an ordinary new edit AND NEVER it overwrites what landed (jakob 2026-12-28, G)

ALWAYS the notice This shouldn't have happened reads That's a fault on our side, not yours. Telling us helps us fix it., without the words that nothing was signed, GIVEN part of the edit landed (jakob 2026-12-28, G)

ALWAYS the key notice's no-backup sentence reads This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. and never says Until then, anything you sign waits as pending. GIVEN the account has no backup (jakob 2026-12-28, answers 142, E)

ALWAYS commentEdit.elsewhere.line stands in the footer's place, and no count and no fault line beside it, GIVEN the edit was opened somewhere else

WHEN the server refuses a tag staged in a comment's edit for its name or for the cap on tags -> the notice This shouldn't have happened takes the place of Sign the edit, the picker never letting such a tag be staged AND NEVER a name line, a cap line or the server's own words stand under the tags (round 90, by the form of ComposeSeal.md)

ALWAYS commentEdit.tags.refused is one line reading N tags didn't land., as 2 tags didn't land., with Remove them in the place of Remove it, and the error ring stands on every refused tag's chip, GIVEN more than one tag picked in this edit never landed (jakob 2026-12-29, answers 147, point 7)

WHEN press Remove them under the tags -> every refused pick is unstaged as its chip's × unstages it AND the line goes AND the footer counts those acts off (jakob 2026-12-29, answers 147, point 7)

ALWAYS commentEdit.tags.refused stands alone under the tags, with Sign the edit in its place, no commentEdit.fault and no Retry, and commentEdit.acts counting the tag and the edit's own record both, GIVEN a tag of the edit never landed and the edit's own record was refused with it, whether or not another part of the edit landed (jakob 2026-12-29, answers 147, point 8)

WHEN press the header's X, the header's back arrow or Discard the edit under the notice This shouldn't have happened GIVEN part of the edit landed and the rest did not -> the dialog Discard the rest? opens over the edit with What landed stays. The rest isn't kept., Keep writing and Discard its answers AND NEVER the rest is discarded unasked (jakob 2026-12-29, answers 147, point 9)
