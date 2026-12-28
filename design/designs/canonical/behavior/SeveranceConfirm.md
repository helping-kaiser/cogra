# SeveranceConfirm · `spec:design:behavior-severance-confirm`

WHEN tap Set GIVEN the pick nets the standing bundle to (0, 0) -> the dialog Walk it all back? opens with Your pick and its face and pair above the consequences AND NEVER the pick is refused

WHEN tap Walk it back on the pad -> the same dialog opens AND NEVER the dialog carries a pick line

ALWAYS the dialog reads, in order, its title, the pick line when a pick raised it, the consequences, the raw total of everything said, the cap only when the total exceeds it, the cost, and the fault line when one stands

ALWAYS the dialog names its target the way the pad names it, this post on a post's pad

ALWAYS the raw total leads and the cap line follows it, and the cap line stands only when the raw total exceeds the cap

ALWAYS the cost is counted in things: It signs 1 thing. or It signs N things.

ALWAYS the cost reads It signs 1 thing. GIVEN a pick raised the dialog, since the pick is one record

ALWAYS the cost counts the counter-records the walk-back stages, the larger of the two raw sums rounded up, GIVEN Walk it back raised the dialog

ALWAYS Keep it is the filled answer in the right-hand slot and Walk it back the quiet one on the left

ALWAYS the dialog carries no error colour, the fault line aside

ALWAYS the dialog's words are the target family's own: a person or a post is walked back, a topic is disconnected from

ALWAYS the pad it was picked on stays parked behind the dialog's scrim

WHEN press Walk it back in the dialog -> the dialog stays up until the signing answers or the reader closes it AND Walk it back refuses a second press AND NEVER Walk it back dims

WHEN the signing has not answered 200ms after Walk it back -> Walk it back reads Walking it back… AND NEVER a spinner appears

WHEN the signing is taken -> the dialog closes AND the pad beneath it closes AND the bundle goes to nothing AND the snackbar says the signing is still settling and ends You've walked this post back to nothing.

WHEN the signing does not go through GIVEN no answer reaches the device -> the dialog stays up with its pair AND the line That didn't send. Try again. stands above the pair AND Walk it back reads Retry AND nothing is walked back

WHEN the signing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the dialog stays up with its pair AND the line That didn't go through. Try again. stands above the pair AND Walk it back reads Retry AND nothing is walked back

WHEN the walk-back's approval gets no word back -> the dialog stays up with its pair AND the line Can't reach the server — this may or may not have gone through. stands above the pair AND Walk it back reads Retry AND Keep it reads Close AND NEVER the dialog unlocks before the attempt's fate is read

WHEN press Retry GIVEN the walk-back's approval got no word back -> the server is asked what became of the attempt before anything is signed AND NEVER a second walk-back is signed

WHEN the server answers that the attempt was taken GIVEN Retry asked it after no word back -> the dialog closes AND the pad beneath it closes AND the bundle goes to nothing, as a walk-back that is taken closes

WHEN the server answers that the attempt was not taken GIVEN Retry asked it after no word back -> the same walk-back is signed again as Walk it back signs it

WHEN press Close, tap the scrim, press the system's Back or press Escape GIVEN the walk-back's approval got no word back -> the dialog and the pad beneath it close AND the walk-back stands as a row on DidntSign in the same words, its Retry asking the server first AND NEVER the walk-back is cancelled

WHEN the write rule refuses the walk-back -> the dialog stays up with its pair AND the line Signing limit reached for now. Nothing was signed. stands where the fault line would AND Walk it back dims AND NEVER a Retry stands AND NEVER anything is staged or signed

ALWAYS the write rule's line stands in the notice's olive band, the tertiary container's ground and its ink, at the dialog body's own size with no headline, no ? and no glyph, and is announced politely, never the error colour and never as an alert (jakob 2026-12-15)

WHEN press Keep it GIVEN the write rule refused the walk-back -> the dialog closes AND nothing is signed AND the pick is still parked on the pad beneath

WHEN press Keep it GIVEN Walk it back is not waiting on its signing and its approval did not go without word back -> the dialog closes AND nothing is signed AND the pick is still parked on the pad beneath

WHEN tap the scrim, press the system's Back or press Escape GIVEN Walk it back is not waiting on its signing and its approval did not go without word back -> the dialog closes as Keep it closes it AND nothing is signed AND the pick is still parked on the pad beneath

ALWAYS nothing cancels the walk-back GIVEN Walk it back was pressed

WHEN press Walk it back -> Keep it reads Close in the same place from the press itself, filled and live AND Walk it back keeps its own label and refuses a second press AND NEVER Close dims

WHEN the signing has not answered 200ms after Walk it back -> Walk it back reads Walking it back… beside Close, as the answer chip's signing draws it

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN Walk it back is waiting on its signing -> the dialog and the pad beneath it close AND the whole walk-back goes on, its wait carried by the closed ring around the target's face, Signing… spoken from a visually hidden status and never drawn, as PadFailed's closed moment draws it AND NEVER a line stands under the face for the wait AND NEVER the face moves before the signing is taken

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN Walk it back was pressed under 200ms ago -> the dialog and the pad beneath it close AND the walk-back goes on AND NEVER the walk-back is cancelled

WHEN the dialog Walk it all back? is owed by a pick GIVEN the pad it was picked on was closed -> the dialog opens over the row the pad was opened from AND NEVER the walk-back is signed without the dialog AND NEVER the pick is dropped silently (jakob 2026-12-28, answers 142, L)
