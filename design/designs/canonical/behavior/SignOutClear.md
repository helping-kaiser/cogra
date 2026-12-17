# SignOutClear · `spec:design:behavior-sign-out-clear`

WHEN tap settings.leaving.leave GIVEN the don't-remember switch is on and this device holds a backed key -> settings.dialog opens over settings, its settings.dialog.title reading Sign out and clear this browser? on the web and Sign out and clear this app? on android AND settings stays beneath the scrim, inert AND the reader is still signed in AND NEVER anything is cleared before an answer (jakob 2026-12-09)

ALWAYS the dialog opens at every such sign-out, never only the first time

ALWAYS the dialog never opens on a device that holds no key, where the sign-out ends the session and clears as Settings.md has it (jakob 2026-12-09, point 4)

ALWAYS settings.dialog.body reads Your key, your draft, any opinions you kept pending and what you've seen are cleared from this browser. To act with this account here again you'll need your recovery code. on the web and Your key, your draft, any opinions you kept pending and what you've seen are cleared from this app. To act with this account here again you'll need your recovery code. on android

ALWAYS settings.dialog.cancel reads Cancel, quiet on the left, and settings.dialog.leave reads Sign out, filled on the right

WHEN the dialog opens -> focus moves to settings.dialog.title AND focus stays inside the dialog until it closes

WHEN tap settings.dialog.leave -> the session ends AND the key, the draft, any picks kept pending, the rows on DidntSign, the did-not-land cards and the seen list's copy are cleared from this device AND the sign-in screen opens, whatever the server answers and with no answer at all AND NEVER a failure line stands AND NEVER Retry appears AND NEVER a snackbar answers

WHEN the sign-out has not answered 200ms after the press of settings.dialog.leave -> settings.dialog.leave reads Signing out… in its own place AND NEVER a spinner appears

WHEN tap settings.dialog.cancel -> the dialog closes onto settings AND the reader is still signed in AND NEVER anything is cleared AND focus returns to settings.leaving.leave

WHEN tap the scrim -> the dialog closes onto settings AND the reader is still signed in AND NEVER anything is cleared AND focus returns to settings.leaving.leave

WHEN press system Back GIVEN the dialog is open -> the dialog closes onto settings AND the reader is still signed in AND NEVER anything is cleared
