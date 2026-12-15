# PadStanding · `spec:design:behavior-pad-standing`

WHEN tap a stance face GIVEN the reader already has an opinion standing on the target -> the pad blooms at the lower centre of the viewport AND NEVER anything is staged

WHEN tap the stance face on the reader's own post -> this pad blooms, as on anyone's post, and Set signs an ordinary opinion on it AND NEVER the post's own one-axis pad opens

ALWAYS Current opinion on the reader's own post reads the opinions given through its face alone, a bundle of their own that the post's own records never join

ALWAYS Walk it back and the severance confirm hold on the reader's own post exactly as on any target

ALWAYS the pad opens with the pick at the default +0.10 / +0.10, the hold's own pick, wherever it blooms

WHEN tap Set GIVEN the pick was never moved -> the default +0.10 / +0.10 is signed, as the hold signs it

ALWAYS the pad parks at the same spot every time, 16px above feed.bottomBar, or the bar of whatever surface it blooms over, and 16px off the bottom edge where the surface has no bar, never anchored to the target

ALWAYS the surface beneath the pad's wash stays inert while the pad is up

ALWAYS the pad is modal for assistive tech: focus moves into it on open, stays inside while it is up, and returns to the face that opened it on close

ALWAYS the pad reads Current opinion and Your pick above the field and Resulting opinion below it, each a label over its own face and pair, never merged into one line

ALWAYS a face reads the twenty anchors only GIVEN both numbers of its pair are non-zero

ALWAYS Your pick wears 🤔 and is spoken as its state, Interested, no side taken and its siblings, never a table face, GIVEN the pick has exactly one number at zero

ALWAYS Your pick wears 🤷 and is spoken Says nothing GIVEN the pick is exactly (0, 0)

ALWAYS Current opinion and the face on the target wear 🤷 and are spoken Says nothing, never Walked back, GIVEN the bundle nets to exactly (0, 0) and was never walked back

ALWAYS Current opinion, the face on the target and the snackbar's face wear 🤔 and are spoken as the state, never a table face, GIVEN the opinion they read has exactly one number at zero

ALWAYS the pad carries four controls, Walk it back on the left pushed away from Cancel and Set on the right, GIVEN an opinion stands on the target

ALWAYS the pad carries no Walk it back GIVEN nothing was ever signed toward the target

WHEN drag on the pad field -> the knob and the pick's face and pair follow the drag AND the landing line reads what the pick would come to AND NEVER anything is staged

WHEN tap the pad field without dragging -> NEVER the pick moves

WHEN release a drag on the pad field -> the pick is parked AND the knob's pressed layer lifts AND NEVER anything is signed

ALWAYS the knob never leaves the field, whose corners are the bounds of both axes

WHEN tap Walk it back -> the dialog Walk it all back? opens over the pad, which stays parked beneath it AND NEVER the dialog carries a pick line

WHEN tap Cancel GIVEN Set is not waiting on its signing -> the pad closes AND nothing is staged AND the standing opinion is what it was

WHEN press outside the pad, press the system's Back or press Escape GIVEN Set is not waiting on its signing -> the pad closes AND nothing is staged AND the standing opinion is what it was

WHEN press Set -> Cancel reads Close in the same place from the press itself, as PadFailed's pressed moment draws it AND Set reads Setting… beside it once 200ms pass without an answer, as PadFailed's setting moment draws it

WHEN tap Close, press outside the pad, press the system's Back or press Escape GIVEN Set is waiting on its signing -> the pad closes AND the act goes on, its wait carried by the closed ring around the target's face, Signing… spoken from a visually hidden status and never drawn, as PadFailed's closed moment draws it AND NEVER a line stands under the face for the wait AND NEVER the act is cancelled

WHEN tap the pad's ? -> the pad's four help lines replace its body in place AND Set is disabled while they show AND NEVER a dialog opens AND NEVER anything is staged

WHEN tap Back to the pad -> the field, the readouts and the pick return as they were

WHEN tap Set -> Set refuses a second press until the signing answers AND the pad stays open AND NEVER Set dims

WHEN the signing has not answered 200ms after Set -> Set reads Setting… AND NEVER a spinner appears

WHEN the signing answers within 200ms of Set -> NEVER Set reads Setting…

WHEN the signing is taken -> the pad closes back where it bloomed AND the face on the target moves to the new opinion AND the snackbar reads Signed, still settling. with the current opinion's face and pair

ALWAYS the landing line reads Resulting opinion over 🤔 and the state, as Interested, no side taken — this won't shape anyone's feed., GIVEN the pick lands one number at zero

WHEN tap the landing's 🤔 -> its three lines replace the pad's body in place, Back to the pad under them AND Set is disabled while they show AND NEVER a dialog opens AND NEVER anything is staged

WHEN tap Set GIVEN the pick lands one number at zero -> the opinion is signed like any other AND NEVER the dialog Walk it all back? opens

WHEN tap Set GIVEN the pick nets the standing bundle to (0, 0) -> the dialog Walk it all back? opens over the pad, which stays parked beneath it, with the pick line and its cost of 1 thing AND NEVER the pick is refused

WHEN tap Set GIVEN the pick lands at exactly (0, 0) and nothing stands toward the target, no record ever signed or a bundle walked back to nothing -> the dialog Sign an empty opinion? opens over the pad, which stays parked beneath it AND NEVER the dialog Walk it all back? opens AND NEVER the pick is refused

WHEN tap Set GIVEN the pick lands at exactly (0, 0) over the standing an empty sign left -> the dialog Walk it all back? opens over the pad, with the pick line and its cost of 1 thing AND NEVER the dialog Sign an empty opinion? opens

ALWAYS the landing line reads This takes you back to zero. GIVEN the pick lands at exactly (0, 0) over the standing an empty sign left
WHEN tap Set GIVEN the signing key is not on this device -> the pad's notice Your key isn't on this browser stands where the landing line and the actions were AND NEVER anything is signed

WHEN the signing does not go through GIVEN no answer reaches the device -> the pad stays open at the pick AND the line That didn't send. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN the signing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the pad stays open at the pick AND the line That didn't go through. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN the write rule refuses the signing -> the pad stays open at the pick AND the notice You've reached the signing limit stands where the landing line and the commit row were, with Not now AND nothing is staged or spent

ALWAYS the non-drag route Choose your opinion on this post stands beside the face, hidden until focused, and leads to the same pick by sliders or typed values

ALWAYS a typed value past a field's bound picks the nearest value the bound allows, read back in Your pick before anything is signed, and never a refusal line

WHEN a typed field is emptied or holds no number -> NEVER the pick moves AND NEVER the pick reads 0

WHEN focus leaves a typed field -> the field reads the value the pick holds

WHEN a pointer goes down on the pad field -> the knob wears a 40px pressed layer in its own colour at 10% for as long as the pointer stays down AND NEVER the knob scales

WHEN the knob crosses a zero line or meets the field's edge where the pick clamps GIVEN the device is Android -> the platform's one tick is given AND NEVER anything else in the drag vibrates

WHEN the pick changes -> the readouts redraw at once AND NEVER the spoken readouts change before the pick has rested 500ms

WHEN the pick has rested 500ms -> the spoken readouts say the pick and the landing once, politely, after whatever is being said AND NEVER they interrupt

ALWAYS the pad's key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as PadKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep it pending, restore later, GIVEN the account can never sign again
