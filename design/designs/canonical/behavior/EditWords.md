# EditWords · `spec:design:behavior-edit-words`

WHEN the edit opens GIVEN the post's body is words -> the words edit stands with the body in its field

WHEN the last picture or the clip leaves a media post's edit -> the words edit stands AND the words field arrives empty

WHEN the last picture leaves a media post's edit GIVEN the post carries a description -> the media-to-words flip drops the standing description with the last picture AND NEVER the signed edit carries a description

ALWAYS the words edit carries a title field and no description field

ALWAYS the line A post's body is words or media, never both. stands under + Add pictures or a video

ALWAYS every change the edit makes signs together in one batch

ALWAYS the License row shows the license as signed, with the lock and no action

ALWAYS the Your backing row stands under the License row and reads the post's backing as it stands with the edit, its face and one number

ALWAYS the Your backing row reads the post's backing as it stands GIVEN the edit's pick was never moved

ALWAYS the edit's record carries the pick, the value it adds to the backing, 0.00 GIVEN the author never moved it

ALWAYS an edit whose pick was never moved changes the post's backing by exactly nothing

WHEN tap Adjust on the Your backing row -> the one-axis pad opens over the edit at the edit's pick AND NEVER anything is staged

ALWAYS the pick rides the edit's own record and adds nothing to the footer's count

ALWAYS no count stands under the body GIVEN more than 500 of its 5,000 characters remain

WHEN typing passes the body's 5,000 characters -> the body takes the error outline AND the line A post's words are at most 5,000 characters. stands under it AND Sign the edit goes inert

WHEN press + Add pictures or a video -> the device's own picker opens AND NEVER a pick stage opens

WHEN pictures are picked from + Add pictures or a video -> they pass the crop AND the words they replace are gone from the body

WHEN pictures picked from + Add pictures or a video break the cap of ten or come in a format nothing here reads -> the refusal says why under postEdit.body.add AND NEVER a dialog opens AND NEVER a pick stage opens

WHEN a video is picked from + Add pictures or a video -> its face is chosen on the cover step before the edit takes it

WHEN a video is picked from + Add pictures or a video GIVEN the edit's cover step is still staged -> the refusal A video can't join an edit yet — post it on its own. stands under postEdit.body.add with Remove it alone AND NEVER the video is taken AND NEVER a dialog opens

WHEN tap the × of a tag the post already carries -> the withdrawal of that tag is staged in the batch AND the chip leaves the row for the line Withdrawn: under the tags AND the footer counts one more AND NEVER a dialog asks

WHEN tap the × of a tag picked in this same edit -> the pick is unstaged AND the chip leaves the row AND the footer counts one fewer AND NEVER a withdrawal is staged AND NEVER a dialog asks

WHEN tap Undo on a Withdrawn: line -> the withdrawal is unstaged AND the chip returns to the row as it stood AND the line goes AND the footer counts one fewer

WHEN press Sign the edit GIVEN the signing is taken -> the post opens with the edit settling AND its body is words AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a and 2b)

WHEN the signing has not answered 5s after the press -> the line Still signing — the network is slow right now. stands under the acts footer AND NEVER a progress indicator appears

WHEN the signing answers GIVEN the slow line stands under the acts footer -> the slow line goes

WHEN press the header back arrow or the header X GIVEN the batch holds an act and Sign the edit was not pressed -> the dialog Discard the changes? opens over the edit with Nothing is kept. AND NEVER the changes are discarded unasked

WHEN press the header back arrow GIVEN the batch is empty and Sign the edit was not pressed -> the edit is left toward where it began AND NEVER a dialog asks

WHEN press the header X GIVEN the batch is empty and Sign the edit was not pressed -> the edit is left AND nothing is kept or discarded AND NEVER a dialog asks

WHEN tap Discard in the dialog Discard the changes? -> the changes are discarded AND the edit is left toward where it began with the post as it was AND NEVER a draft is kept

WHEN the words stage opens -> the body takes focus with its caret at the end AND the keyboard rises

WHEN the keyboard is up -> the stage's pinned foot stays at the bottom, under the keyboard, AND the focused field takes the room and is brought into view AND NEVER the foot rides above the keyboard

WHEN the signing has not answered 200ms after a press of Sign the edit, held at the upload gate or not -> Sign the edit reads Signing the edit… in its own place AND NEVER a spinner appears

WHEN press Sign the edit -> the header X is named Close from the press itself AND NEVER the dialog Discard the changes? opens while it signs

WHEN the signing gets no answer or is answered with a refusal GIVEN the edit stands open and, for a refusal, the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the line in its answer's words, That didn't send. Try again. or That didn't go through. Try again., takes Sign the edit's place AND an outlined Retry stands under it AND the acts footer stays above the line, as EditCompose's fault draws it AND NEVER a Back stands under Retry, the header's arrow and X being the edit's way back

WHEN press the header back arrow, the header X or the system's Back GIVEN Sign the edit was pressed and has not answered -> the edit closes AND the edit goes on, its wait and its answer on the edited card as SigningAfterClose draws them AND NEVER the edit is cancelled

ALWAYS one edit of a post is in flight at a time, and an edit refused because the last one is still in flight is never answered with the bug notice

WHEN the edit opens GIVEN the last edit of this post has not landed, or the post itself has not landed since it was signed -> Sign the edit stays visible and inert AND postEdit.settling.line reads Your last change is still settling. in the quiet voice, in the place the footer's Nothing to sign yet takes, drawn once on EditCompose's board at its settling state AND NEVER anything is signed AND NEVER the bug notice answers

WHEN the server drops this edit, not yet signed, because the same post's edit was prepared somewhere else GIVEN the edit stands open -> the edit answers as EditCompose's does, postEdit.elsewhere.line in the footer's place AND Sign the edit stays visible and inert AND every field keeps what was typed AND NEVER Retry appears

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id while the post or its last edit has not landed -> the edit holds as EditCompose's does, postEdit.settling.line in the footer's place AND everything the reader chose stays as it was AND NEVER Retry appears AND NEVER the bug notice answers

WHEN press Sign the edit GIVEN the server refuses the edit BAD_INPUT at id because the post was removed while the edit stood open -> the edit closes as EditCompose's does, onto the post's page with the removal mark AND NEVER anything is signed AND NEVER Retry appears

WHEN the last edit lands GIVEN the edit stands open -> postEdit.settling goes AND Sign the edit answers as the batch says

WHEN the last edit never lands, its did-not-land card arriving, GIVEN the edit stands open -> postEdit.settling goes AND Sign the edit answers as the batch says

WHEN the key is restored GIVEN the restore began at the key-absent seal Sign the edit opened -> that seal stands again with the edit intact, as EditCompose's does (jakob 2026-12-16, point e)

ALWAYS Sign the edit takes no press from the picker's return until the crop has opened, and never dims for it (jakob 2026-12-28, answers 142, K)

WHEN the crop is backed out of GIVEN Sign the edit was pressed and is held for uploads -> the held press drops AND NEVER anything is signed (jakob 2026-12-24, the implementation session's question 104)

ALWAYS the edit is locked from the press of Sign the edit, held at the upload gate or not, every field, tag and fact row and + Add pictures or a video refusing and never dimming, until the held press drops or the signing did not work (jakob 2026-12-28, answers 142, X14)

WHEN the signing starts GIVEN a sheet stands open over the edit -> the sheet closes (jakob 2026-12-28, answers 142, X14)

WHEN the signing is found expired GIVEN the edit stands open -> the line That didn't go through. Try again. takes Sign the edit's place AND an outlined Retry stands under it AND Retry signs afresh, as NetworkError.md has it (jakob 2026-12-28, answers 142, X18)
