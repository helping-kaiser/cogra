# CommentRemoveConfirm · `spec:design:behavior-comment-remove-confirm`

ALWAYS postDetail.dialog.title reads Remove this comment? and postDetail.dialog comes up over postDetail.threadSheet, the thread still where the menu was opened

ALWAYS postDetail.dialog.keep is the filled answer and postDetail.dialog.remove a text button in no colour

WHEN press postDetail.dialog.remove -> postDetail.dialog.remove refuses a second press until the removal answers AND NEVER postDetail.dialog.remove dims

WHEN the removal has not answered 200ms after the press -> postDetail.dialog.remove reads Removing… AND NEVER a spinner appears

WHEN the removal is taken -> postDetail.dialog closes AND the comment's words and pictures give way to postDetail.threadSheet.commentCard.removalMark in the comment's own place, its line reading Removed by its author

WHEN the removal does not go through GIVEN no answer reaches the device -> postDetail.dialog stays up with its pair AND postDetail.dialog.line reads That didn't send. Try again. AND postDetail.dialog.remove reads Retry AND NEVER the comment is marked removed

WHEN the removal does not go through GIVEN the server answers INTERNAL, FORBIDDEN or a BAD_INPUT naming no field -> postDetail.dialog stays up with its pair AND postDetail.dialog.line reads That didn't go through. Try again. AND postDetail.dialog.remove reads Retry AND NEVER the comment is marked removed

WHEN press postDetail.dialog.keep GIVEN postDetail.dialog.remove was not pressed -> postDetail.dialog closes AND postDetail.threadSheet stands as it was

WHEN tap the scrim GIVEN postDetail.dialog.remove was not pressed -> postDetail.dialog closes AND nothing is removed

WHEN press postDetail.dialog.remove -> postDetail.dialog.keep reads Close in its place from the press itself, filled and live AND NEVER Close dims

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN postDetail.dialog.remove was pressed and has not answered -> postDetail.dialog closes AND the removal goes on AND the removal's line in the row-line slot under postDetail.threadSheet.commentCard.actionRow reads Removing… in the pending marker's quiet register until it answers AND NEVER the removal is cancelled (jakob 2026-12-07, point 5 (a))

WHEN the removal is taken GIVEN postDetail.dialog was closed while it answered -> the line goes AND the comment gives way to its mark, Removed by its author, in its own place

WHEN the removal does not go through GIVEN postDetail.dialog was closed while it answered -> the comment stands as it was AND the line in the row-line slot under postDetail.threadSheet.commentCard.actionRow reads That didn't go through. in the failure voice followed by Retry, which asks the same removal again, AND NEVER the snackbar carries the failure AND NEVER the removal stands as a row on DidntSign (jakob 2026-12-07, point 5 (a))

WHEN tap Retry on the removal's line in the row-line slot under postDetail.threadSheet.commentCard.actionRow -> the same removal is asked again AND the line reads Removing… once 200ms pass without an answer (jakob 2026-12-07, point 5 (a))

WHEN postDetail.dialog is closed, by postDetail.dialog.keep, the scrim, the system's Back or Escape, GIVEN postDetail.dialog.line reads That didn't send. Try again. or That didn't go through. Try again. -> postDetail.dialog closes as postDetail.dialog.keep closes it AND nothing is removed AND NEVER a line stands under the comment (jakob 2026-12-04, question 20)

WHEN the comment's Remove is tapped again GIVEN its removal is still out after postDetail.dialog was closed -> postDetail.dialog opens showing postDetail.dialog.remove reading Removing… and postDetail.dialog.keep reading Close AND NEVER a second removal is asked (jakob 2026-12-04, question 21)

WHEN the removal is taken GIVEN postDetail.dialog was opened again over it -> postDetail.dialog closes AND the comment gives way to its mark, Removed by its author, in its own place

ALWAYS the removal's line after the close stands in the row-line slot inside postDetail.threadSheet.commentCard, under postDetail.threadSheet.commentCard.actionRow, the face level with the other actions (jakob 2026-12-07, point 5 (a))
