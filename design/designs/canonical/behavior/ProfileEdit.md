# ProfileEdit · `spec:design:behavior-profile-edit`

ALWAYS the profile edit is a wizard stage, its Save pinned in the foot

ALWAYS the profile edit carries no bottom bar

ALWAYS the profile edit's top stays pinned while its fields scroll

ALWAYS the profile edit holds the picture's row, Display name, Bio and Website, and no handle

ALWAYS Bio and Website each read Optional

ALWAYS the Display name field carries no corner, a display name being required (jakob 2026-12-22)

WHEN tap Change picture -> the picture's crop opens AND its Next brings the picture back to this edit, to be signed with the fields under one seal

ALWAYS Remove picture stands beside Change picture GIVEN a picture stands and no new picture is staged, and never otherwise

ALWAYS the picture's buttons stand side by side on one line beside the picture, never one above the other

ALWAYS the two buttons read Change and Remove, or Change and Undo, GIVEN two stand, their spoken names Change picture, Remove picture, and Undo removing the picture after a removal or Undo after a new pick (jakob 2026-12-21, point 42)

ALWAYS a lone button reads Change picture

WHEN tap Remove picture -> the removal is staged AND the monogram returns on the edit at once AND Undo stands where Remove stood AND NEVER anything is signed before the seal's own commit

WHEN tap Undo GIVEN a removal is staged -> the removal is unstaged AND the picture returns as it stood AND Remove stands again

WHEN tap Undo GIVEN nothing else is staged -> the edit is at rest again AND the line Nothing to sign yet stands on Save AND Save is inert

ALWAYS a staged removal is signed with the fields under one seal, as the picture's clearing

WHEN a new picture's upload fails GIVEN it came back from the crop -> the line One picture didn't upload. stands under the picture's row with Retry AND Save still answers AND NEVER Remove it stands, Undo in the picture's row the one way back (jakob 2026-12-21, F4)

WHEN the server refuses a new picture's upload GIVEN it came back from the crop -> the line One picture didn't upload. stands under the picture's row alone AND Save still answers AND NEVER Retry stands, retrying being unable to change the answer AND NEVER Remove it stands, Undo in the picture's row the one way back (jakob 2026-12-21, F4)

WHEN press Save GIVEN a new picture's upload has failed or was refused -> the seal opens with its gate line reading the failure AND NEVER the other changes are signed without the picture (jakob 2026-12-22)

WHEN press Retry under the picture's row -> the failed upload tries again

ALWAYS the line under the picture's row carries no Remove it, Undo in the picture's row being the one way back from a new pick (jakob 2026-12-21, F4)

ALWAYS the edit signs only when a change is staged, never by comparing the fields' bytes

ALWAYS Save stays visible and inert GIVEN nothing is staged

ALWAYS the line Nothing to sign yet stands on Save in the quiet voice GIVEN nothing is staged

WHEN press Save GIVEN nothing is staged -> NEVER the seal opens AND NEVER anything is signed

WHEN a field change or the picture stages the first change GIVEN no profile or picture change is settling -> Nothing to sign yet goes AND Save answers

WHEN a field change or the picture stages a change GIVEN the last profile or picture change has not landed -> the change is staged and kept AND profileEdit.settling.line stays on Save AND Save stays inert until the hold lifts AND NEVER the staged change lifts the hold

ALWAYS the edit opens with nothing staged

WHEN tap Save GIVEN a change is staged -> the server is asked to prepare the change AND the change's seal opens once the preparation passes AND NEVER anything is signed before the seal's own commit (jakob 2026-12-09, 2026-12-10)

WHEN the server refuses the preparation at Save by the write rule -> the line Signing limit reached for now. stands on Save in the quiet voice with its ? AND Save dims AND NEVER the seal opens AND NEVER Retry appears AND NEVER the line takes the failure voice (jakob 2026-11-17, 2026-12-10)

WHEN tap the ? beside Signing limit reached for now. -> the dialog Why signing waits opens, its second paragraph the pad's reading for a surface that keeps no draft, Nothing was signed. Try again in a little while.

ALWAYS the write rule's line on the edit is announced politely, as a status

ALWAYS the write rule's line stands, and Save stays dimmed with it, until a newly staged change or the next opening of the edit, which gets one fresh try at Save (jakob 2026-12-09, 2026-12-11)

WHEN a staged change is undone GIVEN the write rule's line stands -> the line stands AND Save stays dimmed AND NEVER the undoing counts as a newly staged change (jakob 2026-12-11)

WHEN a field is typed in -> it edits in place

ALWAYS a field shows no count while it has room

ALWAYS Display name shows its remaining count in the quiet colour as N left GIVEN 20 characters or fewer remain of its 50

ALWAYS Bio shows its remaining count in the quiet colour as N left GIVEN 50 characters or fewer remain of its 500

ALWAYS Website shows its remaining count in the quiet colour as N left GIVEN 205 characters or fewer remain of its 2,048

ALWAYS a field past its cap takes the error colour, reads its count as N over and its line as its own refusal

ALWAYS Display name's refusal reads A display name is at most 50 characters. GIVEN it is past its cap

ALWAYS Bio's refusal reads A bio is at most 500 characters. GIVEN it is past its cap

ALWAYS Website's refusal reads A website address is at most 2,048 characters. GIVEN it is past its cap

ALWAYS Save stands visible and disabled, the field's refusal on screen as the reason GIVEN a field is past its cap

WHEN press Save GIVEN the Display name field is empty, spaces alone counting as empty -> the Display name field's line reads A display name can't be empty. AND the field takes the error state AND NEVER the seal opens AND NEVER anything is signed AND NEVER Save dims for it (jakob 2026-12-22)

WHEN the Display name field is edited GIVEN it carries A display name can't be empty. -> the line goes (jakob 2026-12-22)

WHEN the server refuses the preparation at Save because the display name is one of CoGra's reserved names -> the edit stands with the name still typed AND the Display name field's line reads That name isn't available. AND the field takes the error state AND Save dims AND NEVER Save answers until the Display name field is edited AND NEVER the seal opens AND NEVER anything is signed (jakob 2026-12-10)

WHEN the Display name field is edited, any edit, the name back to the refused one included, GIVEN Save is dimmed for That name isn't available. -> Save answers again (jakob 2026-12-10, 2026-12-11)

ALWAYS a display name is refused only when the whole name, its case and spacing folded, is on CoGra's reserved list, and never for a word inside a longer name

WHEN typing in the Display name field GIVEN it carries That name isn't available. -> the line stands AND NEVER it goes before the next press of Save

ALWAYS a cap counts characters as Unicode scalar values

WHEN tap the back arrow -> the profile comes back

WHEN the stage opens -> focus lands on the stage's heading AND NEVER the keyboard rises before a field is tapped

WHEN the keyboard is up -> the stage's pinned foot stays at the bottom, under the keyboard, AND the focused field takes the room and is brought into view AND NEVER the foot rides above the keyboard

WHEN the edit opens GIVEN the last profile or picture change has not landed -> Save stays visible and inert AND profileEdit.settling.line reads Your last change is still settling. on Save in the quiet voice, in the place Nothing to sign yet and Signing limit reached for now. take AND NEVER the seal opens AND NEVER the bug notice answers

ALWAYS profileEdit.settling is announced politely, as a status, and never takes the failure voice

WHEN the last change lands GIVEN the edit stands open -> profileEdit.settling goes AND Save answers as the staged change says

WHEN the last change never lands, its did-not-land card arriving, GIVEN the edit stands open -> profileEdit.settling goes AND Save answers as the staged change says

WHEN a change that was taken never lands -> the did-not-land card Your profile change didn't land arrives in the feed, ComposeExpired's family

ALWAYS the line under the picture's row reads Limit reached for now. in the place of One picture didn't upload., its Retry staying, GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

ALWAYS Change and Undo stand GIVEN a new picture is staged, back from the crop, Remove picture staying hidden (jakob 2026-11-17, C3; jakob 2026-12-21, point 42)

WHEN tap Undo GIVEN a new picture is staged -> the new picture is unstaged AND what stood before the pick returns as it stood, the picture, the monogram or a staged removal, with its own buttons AND NEVER anything is signed (jakob 2026-12-21, point 42)

WHEN the reader leaves the edit, taps Undo or picks a newer picture GIVEN a picked picture's upload still runs -> that upload is aborted (jakob 2026-12-21, seam 734)

ALWAYS the picture's row shows the new picture with Change and Undo, no line under it, and Save answers GIVEN a new picture came back from the crop and its upload runs or has landed (jakob 2026-12-21, F4)

WHEN press Save GIVEN the server answers the preparation with a fault -> the line That didn't go through. Try again. stands above Save AND Save stays, the retry, AND NEVER the seal opens AND NEVER anything is signed (jakob 2026-12-28, answers 142, X11)
