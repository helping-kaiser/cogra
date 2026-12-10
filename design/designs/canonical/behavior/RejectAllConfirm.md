# RejectAllConfirm · `spec:design:behavior-reject-all-confirm`

WHEN tap a group's Close all on Invites -> the dialog Close all 4 applications from this link? opens with the count of applications still waiting on that link in its title, and its two sentences: the people leave your list and are told, their accounts stay as they are, and any member can still vouch any of them in

ALWAYS the count counts only applications still waiting on the link, never one already closed and never one approved

ALWAYS the first sentence opens Both leave your list and both people are told. and the second reads vouch either of them in GIVEN two applications wait on the link

ALWAYS the first sentence reads All four leave your list and all four people are told. with the waiting count in both places, spelled through nine and in digits from 10, as in All 12, GIVEN three or more applications wait on the link

ALWAYS the dialog names no handles

ALWAYS Close all is named in full for the accessibility tree, as Close all 4 applications from this link

ALWAYS a group carries no Close all GIVEN only one application waits on its link

ALWAYS Keep them is the filled answer in the right-hand slot and Close them the quiet one on the left

ALWAYS the dialog carries no error colour and no deletion language

ALWAYS the invites list beneath the scrim stays inert while the dialog is up

WHEN press Close them -> the dialog stays up until the closing answers or the reader closes it AND Close them refuses a second press AND NEVER Close them dims

WHEN the closing has not answered 200ms after the press -> Close them reads Closing them… AND NEVER a spinner appears

WHEN the closing is taken -> the dialog closes AND every application still waiting on that link leaves this list at once AND each person is told AND NEVER an application already closed is closed again

ALWAYS closing a group removes nothing from the record: each person keeps the account they made, signed in and free to read, and any member can still vouch any of them in

WHEN the closing does not go through GIVEN no answer reaches the device -> the dialog stays up with its pair AND the line That didn't send. Try again. stands in it AND Close them reads Retry AND the group is still waiting, all of it

WHEN the closing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the dialog stays up with its pair AND the line That didn't go through. Try again. stands in it AND Close them reads Retry AND the group is still waiting, all of it

WHEN press Keep them GIVEN Close them was not pressed -> the dialog closes AND the group is still waiting, all of it

WHEN tap the scrim, press the system's Back or press Escape GIVEN Close them was not pressed -> the dialog closes AND nothing is closed

WHEN press Close them -> Keep them reads Close in its place from the press itself, filled and live AND NEVER Close dims

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN Close them was pressed and has not answered -> the dialog closes AND the closing goes on AND one line under the group's label on Invites reads Closing them… in the pending marker's quiet register until it answers AND NEVER the closing is cancelled

WHEN the closing is taken GIVEN the dialog was closed while it answered -> the line goes AND every application still waiting on that link leaves this list AND each person is told

WHEN the group's Close all is tapped again GIVEN its closing is still out after the dialog was closed -> the dialog opens showing Close them reading Closing them… and Keep them reading Close AND NEVER a second closing is asked (jakob 2026-12-09)

WHEN the closing is taken GIVEN the dialog was opened again over it -> the dialog closes AND every application still waiting on that link leaves this list AND each person is told

WHEN the closing does not go through GIVEN the dialog was closed while it answered -> the group and its rows on Invites stand as they were AND the line under the group's label reads That didn't go through. in the failure voice followed by Retry, which asks the whole closing again, AND NEVER a row carries a line of its own AND NEVER the snackbar carries the failure AND NEVER the closing stands as a row on DidntSign

WHEN tap Retry under the group's label -> the whole closing is asked again AND the line reads Closing them… once 200ms pass without an answer

ALWAYS closing a link's applications signs nothing, so its failure is never a signing's failure

ALWAYS the failed group closing says it once, in one line under the group's label where Close all stands, never once per row
