# FeedRemoveConfirm · `spec:design:behavior-feed-remove-confirm`

ALWAYS feed.dialog is the post detail's removal dialog on the feed, feed.dialog.title reading Remove this post?

ALWAYS feed.dialog.keep is the filled answer and feed.dialog.remove the quiet one, in no error colour

WHEN press feed.dialog.remove -> feed.dialog stays up on Remove until the removal answers or the reader closes it AND feed.dialog.remove refuses a second press AND NEVER feed.dialog.remove dims

WHEN the removal has not answered 200ms after the press -> feed.dialog.remove reads Removing… AND NEVER a spinner appears

WHEN the removal is taken -> feed.dialog closes AND the card stands in its place in the feed as its mark, Removed by its author AND NEVER the card leaves the feed without a mark

WHEN the removal does not go through GIVEN no answer reaches the device -> feed.dialog stays up with its pair AND feed.dialog.line reads That didn't send. Try again. AND feed.dialog.remove reads Retry AND the post is not removed

WHEN the removal does not go through GIVEN the server answers INTERNAL, FORBIDDEN or a BAD_INPUT naming no field -> feed.dialog stays up with its pair AND feed.dialog.line reads That didn't go through. Try again. AND feed.dialog.remove reads Retry AND the post is not removed

WHEN press feed.dialog.keep GIVEN feed.dialog.remove was not pressed -> feed.dialog closes AND nothing is removed

WHEN tap the scrim GIVEN feed.dialog.remove was not pressed -> feed.dialog closes AND nothing is removed

WHEN press feed.dialog.remove -> feed.dialog.keep reads Close in its place from the press itself, filled and live AND NEVER Close dims

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN feed.dialog.remove was pressed and has not answered -> feed.dialog closes AND the removal goes on AND the removal's line in the card's row-line slot under feed.card.actionRow reads Removing… in the pending marker's quiet register until it answers AND NEVER the removal is cancelled (jakob 2026-12-04, question 19 (a))

WHEN the removal is taken GIVEN feed.dialog was closed while it answered -> the line goes AND the card stands in its place as its mark, Removed by its author

WHEN the removal does not go through GIVEN feed.dialog was closed while it answered -> the card stands as it was AND the line in the card's row-line slot under feed.card.actionRow reads That didn't go through. in the failure voice followed by Retry, which asks the same removal again, AND NEVER the snackbar carries the failure AND NEVER the removal stands as a row on DidntSign (jakob 2026-12-04, question 19 (a))

ALWAYS the removal's line after the close stands in the card's row-line slot, inside the card under feed.card.actionRow, the face level with the other actions (jakob 2026-12-04, question 19 (a))

WHEN tap Retry on the removal's line in the card's row-line slot under feed.card.actionRow -> the same removal is asked again AND the line reads Removing… once 200ms pass without an answer (jakob 2026-12-04, question 19 (a))

WHEN feed.dialog is closed, by feed.dialog.keep, the scrim, the system's Back or Escape, GIVEN feed.dialog.line reads That didn't send. Try again. or That didn't go through. Try again. -> feed.dialog closes as feed.dialog.keep closes it AND nothing is removed AND NEVER a line stands under the card (jakob 2026-12-04, question 20)

WHEN the post's Remove is tapped again GIVEN its removal is still out after feed.dialog was closed -> feed.dialog opens showing feed.dialog.remove reading Removing… and feed.dialog.keep reading Close AND NEVER a second removal is asked (jakob 2026-12-04, question 21)

WHEN the removal is taken GIVEN feed.dialog was opened again over it -> feed.dialog closes AND the card stands in its place as its mark, Removed by its author
