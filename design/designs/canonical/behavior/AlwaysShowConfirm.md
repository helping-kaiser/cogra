# AlwaysShowConfirm · `spec:design:behavior-always-show-confirm`

WHEN tap settings.sensitive.unveil GIVEN the switch is off -> settings.dialog opens over settings, settings.dialog.title reading Always show sensitive content? AND settings stays beneath the scrim, inert AND NEVER the switch turns on before an answer (jakob 2026-12-04, V1)

ALWAYS settings.dialog's answers read, in order, settings.dialog.cancel Cancel and settings.dialog.turnOn Turn on, settings.dialog.turnOn the filled one

WHEN tap settings.sensitive.unveil GIVEN the switch is on -> the switch turns off at once AND NEVER a window opens (jakob 2026-12-04, V4)

WHEN the dialog opens -> focus moves to settings.dialog.title AND focus stays inside the dialog until it closes

WHEN press settings.dialog.turnOn -> the dialog closes onto settings AND the switch turns on AND sensitive content stands unveiled wherever the account reads, this device and every other AND focus returns to settings.sensitive.unveil

WHEN the switch's write does not go through GIVEN settings.dialog.turnOn was pressed -> the switch goes back as Settings.md has its failed write, its row's second line reading That didn't go through. with Retry

WHEN press settings.dialog.cancel -> the dialog closes onto settings AND the switch stays off AND focus returns to settings.sensitive.unveil

WHEN tap the scrim or press system Back or Escape GIVEN the dialog is open -> the dialog closes onto settings AND the switch stays off AND focus returns to settings.sensitive.unveil
