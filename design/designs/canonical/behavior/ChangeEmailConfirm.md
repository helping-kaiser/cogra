# ChangeEmailConfirm · `spec:design:behavior-change-email-confirm`

ALWAYS the confirmation draws both sides of the change as a pair under Both have to land, the code at the current address and the link at the new one, each naming its address

ALWAYS a side reads still waiting until it lands, and confirmed once it has

ALWAYS the account keeps its current address until both sides land, in either order

ALWAYS the confirmation carries one field, for the code from the current address GIVEN the code's side is still owed

ALWAYS the confirmation carries no field and no Confirm the code, the pair reading the code's side confirmed and Resend sending the link alone GIVEN the code's side is confirmed and the link's side is still owed

ALWAYS changeEmail.interim stands under changeEmail.pair and reads Done on this side — now open the link at, then the new address, as Done on this side — now open the link at sol@ferreira.studio. GIVEN the code's side is confirmed and the link's side is still owed

ALWAYS the confirmation keeps its back arrow, and nothing is lost by leaving it

WHEN the reader comes back to the confirmation GIVEN the change is still in its window -> the confirmation opens on the side still owed, each side's state as it stands

WHEN the reader comes back to the confirmation GIVEN the change applied while they were away -> settings returns AND the Email row reads the new address AND NEVER the snackbar reads Email changed to

WHEN press Confirm the code GIVEN the code is right and the link has not been opened -> the code's side reads confirmed AND the confirmation stays open, waiting on the link AND the Email row reads Change pending AND NEVER the address moves

WHEN press Confirm the code GIVEN the code is right and the link was opened -> the address moves to the new one AND settings returns AND the snackbar reads Email changed to, then the new address, as Email changed to sol@ferreira.studio. AND the Email row reads the new address
WHEN press Confirm the code GIVEN the code is wrong -> the field reads That code doesn't check out. AND NEVER the change moves

WHEN press Confirm the code GIVEN the change ran out before both sides landed -> the fault line above Confirm the code reads This change ran out before both sides landed. Your email stays as it is — start again from settings. AND NEVER the address moves

WHEN press Confirm the code GIVEN the new address now belongs to another account -> the fault line above Confirm the code reads That address now belongs to another account. Your email stays as it is — if the address frees up before the change runs out, confirming again applies it. AND NEVER the address moves

WHEN press Confirm the code again GIVEN the new address belonged to another account and has freed up within the change's window -> the change applies

WHEN the confirm has not answered 200ms after the press -> Confirm the code reads Confirming the code… in its own place AND NEVER a spinner appears

WHEN press Confirm the code GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Confirm the code AND Confirm the code stays, the retry AND NEVER the change moves

WHEN press Confirm the code GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Confirm the code AND Confirm the code stays, the retry AND NEVER the change moves

WHEN tap Resend GIVEN both sides still wait -> both messages go out again AND the snackbar reads Sent again — check both inboxes. AND NEVER a dialog asks

WHEN tap Resend GIVEN the link's side is confirmed -> only the code goes out again, to the current address AND the snackbar reads Sent again — the code is on its way to sol@solferreira.art. AND NEVER the link's side is reset AND NEVER a dialog asks

WHEN tap Resend GIVEN the code's side is confirmed -> only the link goes out again, to the new address AND the snackbar reads Sent again — the link is on its way to sol@ferreira.studio. AND NEVER the code's side is reset AND NEVER a dialog asks

WHEN press Confirm the code GIVEN the code was disabled after too many wrong tries -> the field reads Too many tries — for safety we have disabled your current code. Resend sends a fresh one. AND NEVER the change moves

WHEN typing in Confirmation code GIVEN the field reads Too many tries — for safety we have disabled your current code. Resend sends a fresh one. -> the line stands until a fresh code is sent

WHEN tap Resend GIVEN the account's mail limit is reached -> the line Limit reached for now. Try again in a little while. stands above Confirm the code AND NEVER a message is sent AND NEVER the snackbar reads Sent again

WHEN tap Resend GIVEN the reader is offline -> the line You're offline. Check your connection and try again. stands above Confirm the code AND NEVER a message is sent AND NEVER the snackbar reads Sent again (jakob 2026-12-28, answers 142, O)

WHEN tap Cancel the change -> the change is called off AND settings returns AND the Email row reads the address alone AND the snackbar reads Change canceled — your email stays, then the account's address AND NEVER a dialog asks

WHEN tap Cancel the change GIVEN the reader is offline -> the line You're offline. Check your connection and try again. stands above Confirm the code, where Resend's offline line stands, AND the change still stands AND NEVER the snackbar answers (jakob 2026-12-15; jakob 2026-12-28, answers 142, O)

WHEN tap Cancel the change GIVEN the server answers RATE_LIMITED -> the line Limit reached for now. Try again in a little while. stands above Confirm the code, where Resend's limit line stands, AND the change still stands AND NEVER the snackbar answers (jakob 2026-12-16, point 8)

WHEN tap Cancel the change GIVEN the server refuses it with any other answer -> the line That didn't go through. Try again. stands above Confirm the code, where Resend's offline line stands, AND the change still stands AND NEVER the snackbar answers (jakob 2026-12-16, points 8 and 22)

ALWAYS Cancel the change refuses a press, undimmed and unchanged in face, from the press of Confirm the code until its answer comes — submit is submit (jakob 2026-11-12)

WHEN press the header back arrow GIVEN Confirm the code has not been pressed -> settings returns AND the change stays live for its window AND the Email row reads Change pending

ALWAYS the header's arrow is named Close from the press of Confirm the code until its answer comes

WHEN press Close GIVEN Confirm the code was pressed -> settings returns AND the confirm goes on AND NEVER the confirm is canceled

WHEN the confirm fails GIVEN the confirmation was closed after the press -> the Email row in settings reads That didn't go through. AND NEVER Retry stands on the row

WHEN tap the Email row GIVEN it reads That didn't go through. after a confirm -> the confirmation opens again on the side still owed AND the line leaves the row AND the form stands at rest AND a refusal about one field, as That code doesn't check out. for a wrong code, stands beside that field in the form's own field-error line

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Confirm the code stands disabled with no line above it and its spoken description reads Waiting for the code GIVEN Confirmation code is empty

WHEN the first character is typed in Confirmation code -> Confirm the code wakes AND its spoken description Waiting for the code goes

ALWAYS Confirmation code takes a 6-digit single-use code, on the numeric keyboard, offered by the platform's one-time-code autofill

WHEN tap Resend GIVEN the server refuses it with any other answer -> the line That didn't go through. Try again. stands above Confirm the code AND Resend stays AND NEVER the snackbar reads Sent again (jakob 2026-12-28, answers 142, X11)
