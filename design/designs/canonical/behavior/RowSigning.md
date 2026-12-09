# RowSigning · `spec:design:behavior-row-signing`

WHEN a press-and-hold on a stance face reaches 500ms -> the modest positive +0.10 / +0.10 is signed without the pad AND the anchor refuses a second hold until the signing answers AND NEVER the face moves before the signature is taken

WHEN the hold's signing runs -> the ring that filled during the hold stays closed around the face AND NEVER a row line stands for the wait AND NEVER the card grows AND NEVER a spinner appears

WHEN a pad or a dialog over it, or the kept picks' seal, is closed while its signing runs -> the act's wait stands on each target's row as a hold's does, the closed ring around the face and Signing… spoken once 200ms pass without an answer AND NEVER a row line stands for the wait

WHEN the signing does not go through GIVEN its pad, its dialog or the kept picks' seal was closed while it signed -> the ring goes AND the face stays where it was AND the act stands as a row on DidntSign AND NEVER a row line stands AND NEVER the snackbar carries the failure

ALWAYS a press-and-hold is not a closed surface: its failure stays on the target's row, where the reader's finger is, and never becomes a row on DidntSign, save a hold on the stream, whose failure the error snackbar says and whose snackbar left unanswered stands as its row there (Reel.md; jakob 2026-12-09)

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND NEVER Signing… is drawn

WHEN the hold's signing answers within 200ms of the hold -> NEVER the status Signing… is spoken

WHEN the hold's signing is taken -> the ring goes AND the face moves to the new opinion AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> the ring goes AND the face stays where it was AND the row line reads That didn't sign. in the failure voice followed by Retry AND NEVER the snackbar carries the failure

ALWAYS a card's row line stands in one slot, inside the card under the action row, and the action row keeps its one line in every state, the face level with the other actions, whether the row line is one line or wraps (jakob 2026-12-04, questions 4 and 19 (a))

ALWAYS a row line stands on one line, save a hold's no-word-back line, which wraps

WHEN the hold's signing gets no word back -> the ring goes AND the face stays where it was AND the row line reads Can't reach the server — this may or may not have gone through. in the failure voice followed by Retry, wrapping and the card growing under the action row (blessed for cards, jakob 2026-12-04, question 4) AND NEVER the words are shortened AND NEVER the snackbar carries the failure

WHEN tap Retry on the row line GIVEN the hold got no word back -> the server is asked what became of the hold first AND the line goes AND the closed ring stands around the face while it asks AND the face moves once the hold proves taken AND the same hold is signed again once it proves not taken

ALWAYS the failure line is announced as an alert

ALWAYS a row line stands until its own Retry is pressed, another act of its own kind is made on the same anchor, or the surface's next fresh load, and never fades on a timer

ALWAYS the failure lines of different acts on one card all stand in the card's row-line slot, one under the other, each with its own Retry, the hold's line first and the card's own act's under it (jakob 2026-12-08)

WHEN tap Retry on one of two failure lines on a card -> that act is asked again AND its line goes AND the other line stays

ALWAYS the kept pick's Waiting for your key or Waiting for your review and the row line of another act on the same card both stand in the card's row-line slot, the marker first and the line under it GIVEN a pick is kept pending on the card and a save, an unsave or a hide of it did not go through (jakob 2026-12-07, point 8)

ALWAYS one act never shows a failure line and a wait at once, its line going when its Retry is pressed (jakob 2026-12-07, point 8)

WHEN tap Retry on the row line GIVEN the hold did not sign -> the same hold is signed again AND the row line goes AND the closed ring stands around the face while it signs, as after the hold

WHEN a read-side comfort on the target does not go through -> the comfort reverts AND the row line reads That didn't go through. in the failure voice followed by Retry AND the face never moves AND NEVER the snackbar carries the failure

WHEN tap Retry on the row line GIVEN a comfort did not go through -> the comfort is asked again AND NEVER anything is signed

ALWAYS save, unsave, hide, undo and unhide answer at the tap and revert on failure, and every signed act waits for its signature

WHEN a press on a stance face is held -> a ring fills around the face in primary, clockwise from twelve o'clock, over 500ms AND NEVER the signature spends before the ring closes

WHEN the press lifts before 500ms -> the ring clears AND the press counts as a tap AND NEVER anything is signed

WHEN the hold reaches 500ms -> the ring stays closed AND the signing begins

WHEN the hold reaches 500ms GIVEN the device is Android -> the platform's one long-press pulse is given

ALWAYS the web gives no haptic, and nothing in the hold makes a sound
