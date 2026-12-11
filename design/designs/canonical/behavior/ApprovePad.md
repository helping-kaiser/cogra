# ApprovePad · `spec:design:behavior-approve-pad`

WHEN tap an application's row on Invites GIVEN it reads Ready for your approval -> the pad blooms over Invites on that applicant AND NEVER anything is staged

ALWAYS approving is vouching: the pad is the opinion pad, the same anchor and the same acts, never a button labelled Approve

ALWAYS the pad opens at the standing default +0.10 / +0.10, never at a value the invite link carried

ALWAYS the pad carries no Walk it back

ALWAYS the pad parks 16px off the bottom edge, since Invites carries no bottom bar

ALWAYS the page beneath the wash stays inert while the pad is up, its New invite, its rows, its close controls and its link cards included

ALWAYS the row's close stands down while the pad is open, its slot holding the stance anchor the pad bloomed from

ALWAYS the pad carries its two lines every time it opens, saying what Set does and that the act is theirs to answer, never as one-time coaching

ALWAYS the pad's ? is named How vouching works

WHEN tap the pad's ? -> How vouching works replaces the pad's body in place, A link lets someone make an account. Your vouch — the opinion you sign when you approve them — is what brings them in. and Nothing is signed until Set. AND Set is disabled while it shows AND NEVER a dialog opens AND NEVER anything is staged

WHEN tap Back to the pad -> the field, the two lines and the pick return as they were

WHEN tap the pad field without dragging -> NEVER the pick moves

WHEN drag on the pad field GIVEN this application's approval has not been taken -> the pick moves AND its face and pair follow AND the landing line reads what it would come to AND NEVER anything is staged

WHEN tap Cancel GIVEN no approval of this application was taken -> the pad closes onto Invites AND nothing is signed AND the application is still waiting

WHEN press Set -> Cancel reads Close in the same place from the press itself, as PadFailed's pressed moment draws it AND Set reads Setting… beside it once 200ms pass without an answer, as PadFailed's setting moment draws it

WHEN tap Close, press outside the pad, press the system's Back or press Escape GIVEN Set is waiting on its signing -> the pad closes AND the act goes on, its wait carried by the closed ring around the target's face, Signing… spoken from a visually hidden status and never drawn, as PadFailed's closed moment draws it AND NEVER a line stands under the face for the wait AND NEVER the act is cancelled

WHEN press outside the pad, press the system's Back or press Escape GIVEN no approval of this application was taken -> the pad closes onto Invites AND nothing is signed AND the application is still waiting

WHEN tap Close, press outside the pad, press the system's Back or press Escape GIVEN the application's approval was taken and the vouch's signing behind it did not go through -> the pad closes onto Invites AND the vouch stands as a row on DidntSign, naming the applicant, its Retry signing that vouch at the approved pick AND the feed's head carries its door card AND NEVER the approval is asked again AND NEVER the vouch is cancelled

WHEN tap Set -> Set refuses a second press until the signing answers AND the pad stays open AND NEVER Set dims

WHEN the signing has not answered 200ms after Set -> Set reads Setting… AND NEVER a spinner appears

WHEN the signing is taken -> the vouch is signed AND the row leaves the queue AND the approval notifies the applicant AND the pad closes onto Invites AND the snackbar reads Signed, still settling. Current opinion with the pick's face

WHEN tap Set GIVEN the signing key is not on this device -> the pad's key notice stands where the landing line and the actions were AND the write waits as pending AND NEVER anything is signed

WHEN the key is restored GIVEN an approval was kept pending -> the approval surfaces as its own card on Invites and signs through this pad, its ceremony kept AND NEVER it joins the kept picks' batch

WHEN tap Set GIVEN the pick lands at exactly (0, 0) -> the dialog Sign an empty opinion? opens over the pad, which stays parked beneath it, its first line the vouch-in warning, as EmptySignConfirm draws it under its vouchIn chip AND NEVER the dialog Walk it all back? opens AND NEVER the pick is refused

WHEN tap Set it anyway in that dialog -> the vouch is signed as Set signs it AND the person is vouched in, starting out cut off AND NEVER the act is blocked

WHEN press Set GIVEN the server refuses the approval because the application turned unusable since the pad opened -> the pad closes AND the case answers in its own words where the lines below give it some, and every other case as approved or closed elsewhere or no longer approvable answers on Invites with the snackbar @rafa's application isn't waiting anymore. AND NEVER a Retry stands that would send the refused approval again AND NEVER anything is signed or spent

WHEN press Set GIVEN the applicant deleted their account since the pad opened -> the pad closes onto Invites AND the snackbar reads That application isn't waiting anymore. AND the row has left the queue AND NEVER anything is signed or spent

WHEN press Set GIVEN the applicant landed through another vouch since the pad opened -> the pad closes AND VouchAskUnusable opens with its landed case AND NEVER anything is signed

WHEN press Set GIVEN the applicant is no longer fully registered as the approval needs -> the pad closes onto Invites AND the row reads Not fully registered yet AND the snackbar reads @imke has to finish registering before you can approve AND NEVER anything is signed

WHEN the signing does not go through GIVEN no answer reaches the device -> the pad stays open at the pick AND the line That didn't send. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN the signing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the pad stays open at the pick AND the line That didn't go through. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN the write rule refuses the signing -> the pad stays open at the pick AND the notice You've reached the signing limit stands where the landing line and Set were, with Not now AND nothing is staged or spent

ALWAYS the pad holds the approved pick, the field not moving and the pick not changing, GIVEN the application's approval was taken, its opinion's values fixed with it, and the vouch's signing behind it did not go through

WHEN drag on the pad field GIVEN the application's approval was taken and the vouch's signing behind it did not go through -> NEVER the pick moves

WHEN tap Retry GIVEN the application's approval was taken and the vouch's signing behind it did not go through -> that vouch is signed, at the approved pick AND NEVER the approval is asked again AND NEVER another pick is signed

ALWAYS the pad's key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as PadKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep it pending, restore later, GIVEN the account can never sign again
