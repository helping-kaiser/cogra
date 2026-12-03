# RemoveConfirm · `spec:design:behavior-remove-confirm`

ALWAYS postDetail.dialog.keep is the filled answer and postDetail.dialog.remove the quiet one

ALWAYS postDetail.dialog.remove carries no error colour

WHEN press postDetail.dialog.remove -> postDetail.dialog stays up on Remove until the removal answers AND postDetail.dialog.remove refuses a second press AND NEVER postDetail.dialog.remove dims

WHEN the removal has not answered 200ms after the press -> postDetail.dialog.remove reads Removing… AND NEVER a spinner appears

WHEN the removal is taken -> the post stands as its mark, Removed by its author AND NEVER the post leaves without a mark

WHEN the removal does not go through GIVEN no answer reaches the device -> postDetail.dialog stays up with its pair AND postDetail.dialog.line reads That didn't send. Try again. AND postDetail.dialog.remove reads Retry AND the post is not removed

WHEN the removal does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> postDetail.dialog stays up with its pair AND postDetail.dialog.line reads That didn't go through. Try again. AND postDetail.dialog.remove reads Retry AND the post is not removed

WHEN press postDetail.dialog.keep GIVEN postDetail.dialog.remove was not pressed -> postDetail.dialog closes AND nothing is removed

WHEN tap the scrim GIVEN postDetail.dialog.remove was not pressed -> postDetail.dialog closes AND nothing is removed

WHEN press postDetail.dialog.remove -> postDetail.dialog.keep reads Close in its place from the press itself, filled and live AND NEVER Close dims

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN postDetail.dialog.remove was pressed and has not answered -> postDetail.dialog closes AND the removal goes on AND the post's own row on its detail, under its words reads Removing… in the pending marker's quiet register until it answers AND NEVER the removal is cancelled

WHEN the removal is taken GIVEN postDetail.dialog was closed while it answered -> the line goes AND the post stands as its mark, Removed by its author

WHEN the removal does not go through GIVEN postDetail.dialog was closed while it answered -> the line goes AND the post stands as it was AND the removal stands as a row on DidntSign, its Retry asking the same act again AND the feed's head carries its door card AND NEVER the snackbar carries the failure

WHEN the removal's approval gets no word back -> postDetail.dialog stays up with its pair AND postDetail.dialog.line reads Can't reach the server — this may or may not have gone through. AND postDetail.dialog.remove reads Retry AND postDetail.dialog.keep reads Close AND NEVER the dialog unlocks before the attempt's fate is read

WHEN press postDetail.dialog.remove GIVEN the removal's approval got no word back -> the server is asked what became of the attempt before anything is signed AND NEVER a second removal is signed

WHEN the server answers that the attempt was taken GIVEN postDetail.dialog.remove asked it after no word back -> postDetail.dialog closes AND the post stands as its mark, Removed by its author

WHEN the server answers that the attempt was not taken GIVEN postDetail.dialog.remove asked it after no word back -> the same removal is signed again as Remove signs it

WHEN press postDetail.dialog.keep, tap the scrim, press the system's Back or press Escape GIVEN the removal's approval got no word back -> postDetail.dialog closes AND the removal stands as a row on DidntSign in the same words, its Retry asking the server first AND NEVER the removal is cancelled
