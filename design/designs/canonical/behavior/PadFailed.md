# PadFailed · `spec:design:behavior-pad-failed`

WHEN the pad's signing does not go through GIVEN no answer reaches the device -> the pad stays open on the same target AND the standing line, the pick and the landing line stay exactly as they were AND the line That didn't send. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN the pad's signing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the pad stays open on the same target AND the standing line, the pick and the landing line stay exactly as they were AND the line That didn't go through. Try again. stands above the commit row AND an outlined Retry takes Set's slot

ALWAYS the fault line is in the failure voice and announced as an alert

ALWAYS Cancel and Walk it back keep their places GIVEN the signing did not work

ALWAYS nothing is signed GIVEN the signing did not work

ALWAYS the failure is never carried on the snackbar

WHEN drag on the pad field GIVEN the signing did not work, and no application's approval was taken behind it -> the pick moves AND the landing line follows it AND Retry will sign the pick the pad shows

WHEN press Retry -> Retry refuses a second press until the signing answers AND the pad stays open AND NEVER Retry dims

WHEN press Retry GIVEN the signing goes through this time -> the pad closes back where it bloomed AND the face on the target moves to the new opinion AND the snackbar confirms the signature

WHEN press Retry GIVEN the signing still does not go through -> the fault stays in place AND the pad stays open at the pick

WHEN press Retry GIVEN the write rule refuses -> the notice You've reached the signing limit stands where the landing line and the commit row were, with Not now AND nothing is staged

WHEN press Retry GIVEN the pick now nets the standing bundle to (0, 0) -> the dialog Walk it all back? opens over the pad, which stays parked beneath it, with the pick line and its cost of 1 thing AND NEVER the pick is refused

WHEN tap Walk it back GIVEN the signing did not work -> the dialog Walk it all back? opens as its own act, untouched by the failed one

WHEN tap Cancel GIVEN the signing did not work -> the pad closes AND nothing is signed AND the standing opinion is what it was

WHEN press outside the pad, press the system's Back or press Escape GIVEN the signing did not work -> the pad closes AND nothing is signed AND the standing opinion is what it was

WHEN tap the pad's ? -> the pad's four help lines replace its body in place AND Retry is disabled while they show AND NEVER a dialog opens AND NEVER anything is staged

ALWAYS nothing cancels the act, save a drop of an act whose approval never left the device, GIVEN Set was pressed (jakob 2026-12-28, answers 143)

WHEN press Set -> Cancel reads Close in the same place from the press itself, as the moment chip's pressed draws it AND Set keeps its own label and refuses a second press AND the pick, the field and the landing line stay as they were

WHEN the pad's signing has not answered 200ms after Set -> Set reads Setting… beside Close AND NEVER Set dims AND NEVER a spinner appears

WHEN tap Close GIVEN Set is waiting on its signing -> the pad closes AND the act goes on AND the ring stands closed around the target's face while it signs, as after a hold, Signing… spoken from a visually hidden status and never drawn, AND NEVER a line stands under the face for the wait AND the anchor refuses a second hold until the signing answers AND NEVER the face moves before the signature is taken

WHEN press outside the pad, press the system's Back or press Escape GIVEN Set is waiting on its signing -> the pad closes as Close closes it AND the act goes on, carried by the target's row

WHEN tap Close, press outside the pad, press the system's Back or press Escape GIVEN Set was pressed under 200ms ago -> the pad closes AND the act goes on, carried by the target's row AND NEVER the act is cancelled

WHEN the signing is taken GIVEN the pad was closed while it signed -> the ring goes AND the face on the target moves to the new opinion AND the snackbar confirms the signature

WHEN the signing does not go through GIVEN the pad was closed while it signed -> the ring goes AND the face stays where it was AND the pick stands as a row on DidntSign AND the feed's head carries its door card AND NEVER a line stands under the face AND NEVER the snackbar carries the failure

WHEN tap Retry on the pick's row on DidntSign -> the same pick is signed again AND NEVER the hold's +0.10 / +0.10 is signed in its place

WHEN the pad's approval gets no word back -> the pad stays open on the same target AND the standing line, the pick and the landing line stay exactly as they were AND the line Can't reach the server — this may or may not have gone through. stands above the commit row AND an outlined Retry takes Set's slot AND Cancel reads Close

ALWAYS the pad stays locked exactly as it is while Set signs, the field not moving and the pick not changing, GIVEN the approval got no word back

WHEN press Retry GIVEN the approval got no word back -> the server is asked what became of the attempt before anything is signed AND NEVER a second pick is signed

WHEN the server answers that the attempt was taken GIVEN Retry asked it after no word back -> the pad closes back where it bloomed AND the face on the target moves to the new opinion AND the snackbar confirms the signature

WHEN the server answers that the attempt was not taken GIVEN Retry asked it after no word back -> the same pick is signed again as Set signs it

WHEN tap Close, press outside the pad, press the system's Back or press Escape GIVEN the approval got no word back -> the pad closes AND the pick stands as a row on DidntSign in the same words, its Retry asking the server first AND NEVER the act is cancelled

WHEN press Sign it GIVEN the reader's input is sliders or typed values -> Cancel reads Close in the same place from the press itself AND Sign it keeps its own label and refuses a second press

WHEN the alternates' signing has not answered 200ms after Sign it GIVEN the reader's input is sliders or typed values -> Sign it reads Signing… beside Close AND NEVER Sign it dims

WHEN tap Close in the alternates GIVEN Sign it is waiting on its signing -> the alternates close as Close closes the pad AND the act goes on, carried by the target's row

WHEN the alternates' signing gets no answer GIVEN the reader's input is sliders or typed values -> the dialog stays up at the pick AND the line That didn't send. Try again. stands above its row of actions AND an outlined Retry takes Sign it's slot AND Cancel and Walk it back keep their places

WHEN the alternates' signing is answered with a refusal GIVEN the reader's input is sliders or typed values and the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the dialog stays up at the pick AND the line That didn't go through. Try again. stands above its row of actions AND an outlined Retry takes Sign it's slot AND Cancel and Walk it back keep their places

WHEN press Retry GIVEN the pick is found landed and the standing cannot be read -> the snackbar reads Signed, still settling. alone AND NEVER it states a face or a pair (jakob 2026-12-28, answers 142, X21)

WHEN press Retry or a dialog's confirm GIVEN another screen is still signing the same target -> the press is refused AND NEVER the control dims AND NEVER anything is said (jakob 2026-12-28, answers 142, X27)

ALWAYS a Walk it all back? owed after the pad was closed opens over the row the pad was opened from, as SeveranceConfirm.md has it (jakob 2026-12-28, answers 142, L)

WHEN the pad opens GIVEN an opinion, a walk-back or a vouch of the reader toward the same target was signed once on this device and its approval never left -> feed.card.actionRow.stance.pad.unfinished stands where the landing line and the commit row stand AND it reads Your last opinion here didn't finish signing. Sign it or drop it first., walk-back or vouch in opinion's place as the act was one, AND feed.card.actionRow.stance.pad.drop, Drop it, and feed.card.actionRow.stance.pad.finish, Sign it, stand under it AND NEVER a Set, a Cancel, a Walk it back or a Retry stands beside them (jakob 2026-12-28, answers 143)

ALWAYS no new opinion, walk-back or vouch toward a target is signed GIVEN an act of the reader toward it is half signed, its approval never sent; an act whose approval left and got no word back is not half signed, and it is never dropped (jakob 2026-12-28, answers 143)

ALWAYS the notice wears the tertiary container, never the error colour and never the failure voice, GIVEN feed.card.actionRow.stance.pad.unfinished stands

WHEN drag on the pad field GIVEN feed.card.actionRow.stance.pad.unfinished stands -> the pick moves AND the notice stays AND NEVER anything is signed

WHEN press feed.card.actionRow.stance.pad.finish -> the half-signed act's own signing is asked again, as didntSign.unsigned.retry asks it, a fresh one only when nothing of the first try is alive on the server, AND its wait, its failure and its landing read as the pad's own do AND NEVER the pad's pick is signed in its place (jakob 2026-12-28, answers 143)

WHEN press feed.card.actionRow.stance.pad.drop -> the half-signed act is dropped AND its row on DidntSign leaves AND the pad stands as the ordinary pad on the reader's standing opinion AND NEVER a snackbar or a dialog answers (jakob 2026-12-28, answers 143)

WHEN press outside the pad, press the system's Back or press Escape GIVEN feed.card.actionRow.stance.pad.unfinished stands -> the pad closes AND nothing is signed AND the half-signed act is neither signed nor dropped

WHEN press and hold the anchor of a target that has a half-signed act of the reader -> the pad opens with feed.card.actionRow.stance.pad.unfinished AND NEVER anything is signed (jakob 2026-12-28, answers 143)

WHEN a changed pick or Walk it back lets the failed pick go on the pad still open after its failure -> the device drops the failed pick's staged signing AND NEVER feed.card.actionRow.stance.pad.unfinished stands for it (jakob 2026-12-28, answers 143)

ALWAYS an edit and a profile change are never held by a half-signed act (jakob 2026-12-28, answers 143)
