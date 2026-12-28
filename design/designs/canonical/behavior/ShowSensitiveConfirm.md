# ShowSensitiveConfirm · `spec:design:behavior-show-sensitive-confirm`

WHEN tap a veil's Show or a media veil's face GIVEN the reader is a member and Always unveil sensitive content is off -> feed.dialog opens over the screen the veil stands on, feed.dialog.title reading Show sensitive content? AND the screen stays beneath the scrim, inert AND NEVER anything unveils before an answer (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

ALWAYS feed.dialog's answers read, in order, feed.dialog.cancel Cancel, feed.dialog.show Show and feed.dialog.always Always show, with no ? beside the title (jakob 2026-12-08, V5, V6)

ALWAYS feed.dialog.show is the filled answer, feed.dialog.cancel and feed.dialog.always the quiet ones (jakob 2026-12-21, O-V1)

ALWAYS the window is the same over a feed card's veil, the video detail's and the stream's, the house's dialog in the app's theme

WHEN the dialog opens -> focus moves to feed.dialog.title AND focus stays inside the dialog until it closes

WHEN press feed.dialog.show -> the dialog closes AND the post unveils as a tap on its veil unveiled it, every veil in the post at once, for the rest of the session

WHEN press feed.dialog.always -> the dialog closes AND the post unveils as feed.dialog.show unveils it AND the account's Always unveil sensitive content turns on, this device and every other, the same state as Settings' switch AND NEVER the window opens again while it stays on (jakob 2026-12-08, V2 (b))

WHEN the switch's write does not go through GIVEN feed.dialog.always was pressed, no answer or an answered refusal alike -> the post stands unveiled all the same AND the switch stays off AND feed.snackbar reads That didn't go through. in its error form with Retry (jakob 2026-12-21, O-V3)

WHEN tap Retry on feed.snackbar -> the switch's write is asked again AND NEVER the post veils again

WHEN press feed.dialog.cancel -> the dialog closes AND the post stays veiled AND focus returns to the veil that opened it

WHEN tap the scrim or press system Back or Escape GIVEN the dialog is open -> the dialog closes AND the post stays veiled AND focus returns to the veil that opened it

WHEN a guest taps a veil's Show or a media veil's face -> the ask Join the conversation opens as GuestGate.md has it, unchanged, AND NEVER this window opens AND NEVER the post unveils (jakob 2026-12-04, V3; 2026-12-21, O-V2 (a))

ALWAYS no window opens for a reader whose Always unveil sensitive content is on, nothing being veiled for them

ALWAYS feed.dialog.cancel, feed.dialog.show and feed.dialog.always stand one per row, end-aligned, in that order, as every dialog with three answers stands them (jakob 2026-12-21, V-a)

WHEN tap the Show or the face of a comment's veil GIVEN the reader is a member and Always unveil sensitive content is off -> feed.dialog opens over the screen the veil stands on as over a post's veil, feed.dialog.title reading Show sensitive content? AND NEVER the comment unveils before an answer (jakob 2026-12-23, M2)

WHEN press feed.dialog.show GIVEN the dialog rose from a comment's veil -> the dialog closes AND that comment unveils AND NEVER another comment or the post unveils (jakob 2026-12-23, M2)

ALWAYS a comment unveiled by feed.dialog.show or feed.dialog.always stays unveiled for the rest of the session, as a post does (jakob 2026-12-23, answers 137, 12)
