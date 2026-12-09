# RejectConfirm · `spec:design:behavior-reject-confirm`

WHEN tap a row's close on Invites -> the dialog Close @imke's application? opens, named for the row it was raised from, with It leaves your list and @imke is told. Their account stays as it is. and Any member can still vouch them in, and @imke gets a link to ask with.

ALWAYS one dialog serves every row's close, a ready application's, one not fully registered yet and a kept approval's alike

WHEN the closing is taken GIVEN the row was a kept approval -> the kept vouch is dropped AND nothing is signed

ALWAYS Keep it is the filled answer in the right-hand slot and Close it the quiet one on the left

ALWAYS the dialog carries no error colour and no deletion language

ALWAYS the invites list beneath the scrim stays inert while the dialog is up

WHEN press Close it -> the dialog stays up until the closing answers or the reader closes it AND Close it refuses a second press AND NEVER Close it dims

WHEN the closing has not answered 200ms after the press -> Close it reads Closing it… AND NEVER a spinner appears

WHEN the closing is taken -> the dialog closes AND the row leaves this reader's list AND the applicant is told AND focus moves to what now stands in the row's place

ALWAYS closing an application removes nothing from the record: the person keeps the account they made, signed in and free to read, and any other member can still vouch them in

WHEN the closing does not go through GIVEN no answer reaches the device -> the dialog stays up with its pair AND the line That didn't send. Try again. stands in it AND Close it reads Retry AND the application is still waiting

WHEN the closing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the dialog stays up with its pair AND the line That didn't go through. Try again. stands in it AND Close it reads Retry AND the application is still waiting

WHEN press Keep it GIVEN Close it was not pressed -> the dialog closes AND the application is still waiting

WHEN tap the scrim, press the system's Back or press Escape GIVEN Close it was not pressed -> the dialog closes AND nothing is closed

WHEN press Close it -> Keep it reads Close in its place from the press itself, filled and live AND NEVER Close dims

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN Close it was pressed and has not answered -> the dialog closes AND the closing goes on AND the application's own row on Invites reads Closing it… in the pending marker's quiet register until it answers AND NEVER the closing is cancelled

WHEN the closing is taken GIVEN the dialog was closed while it answered -> the line goes AND the row leaves this reader's list AND the applicant is told

WHEN the row's close is tapped again GIVEN its closing is still out after the dialog was closed -> the dialog opens showing Close it reading Closing it… and Keep it reading Close AND NEVER a second closing is asked (jakob 2026-12-09)

WHEN the closing is taken GIVEN the dialog was opened again over it -> the dialog closes AND the row leaves this reader's list AND the applicant is told

WHEN the closing does not go through GIVEN the dialog was closed while it answered -> the row on Invites stands as it was AND the line under the application's row reads That didn't go through. in the failure voice followed by Retry, which asks the same closing again, AND NEVER the snackbar carries the failure AND NEVER the closing stands as a row on DidntSign

WHEN tap Retry under the application's row -> the same closing is asked again AND the line reads Closing it… once 200ms pass without an answer

ALWAYS closing an application signs nothing, so its failure is never a signing's failure

ALWAYS the failed closing's line stands under the application's row, its words and its Retry drawn as a removal's after Close
