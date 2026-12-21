# RecoveryCodeMismatch · `spec:design:behavior-recovery-code-mismatch`

WHEN the typed text, read the way every code input reads it, stops being a beginning of the code -> the field's line reads That doesn't match the code above. at once AND the field takes the error state AND NEVER the line waits for a press

ALWAYS the field keeps the diverged text as typed

ALWAYS I've written it down is disabled GIVEN the line stands

WHEN the typed text is edited back into a beginning of the code -> the line goes AND the field leaves the error state

WHEN the typed text, read that way, becomes the code -> I've written it down enables

ALWAYS the code is shown once and never stored

ALWAYS the header keeps its band and offers no way out

WHEN press Android Back -> the snackbar reads Type the code back to finish AND the screen stays AND NEVER the press is swallowed silently

ALWAYS screenshots of the screen stay possible, and the window never takes FLAG_SECURE

WHEN press Copy GIVEN the web -> the code lands on the clipboard AND the line Code copied stands under Copy

WHEN press Copy GIVEN the web and the browser refuses the copy -> the line This browser would not let the page copy. Select the code and copy it yourself. stands under Copy

WHEN press Copy GIVEN the app -> the code lands on the clipboard flagged sensitive AND the system's own masked clip confirmation answers AND NEVER the line Code copied appears

WHEN press I've written it down GIVEN the code was made by the ceremony -> the key is attached, kept and its sealed backup uploaded, all at this moment AND the reader returns where the ceremony began AND the snackbar reads Key made and backed up.

WHEN press I've written it down GIVEN the code was made or replaced from settings -> the new backup uploads AND Settings opens AND the snackbar reads Your key is backed up with the new code.

WHEN press I've written it down GIVEN the code was made by the ceremony and the attach is refused because the application was approved meanwhile -> the ceremony ends AND the feed opens with the member's key-elsewhere card at its head, as KeyCeremony says AND NEVER the new key is attached AND NEVER the backup uploads AND NEVER a fault line or Retry stands

WHEN press I've written it down GIVEN no answer reaches the device -> the code stays on screen until the backup uploads AND the line That didn't send. Try again. stands above I've written it down AND I've written it down stays, the retry

WHEN press I've written it down GIVEN the server answers INTERNAL, CHALLENGE_EXPIRED or SIGNATURE_INVALID -> the code stays on screen until the backup uploads AND the line That didn't go through. Try again. stands above I've written it down AND I've written it down stays, the retry

WHEN press I've written it down GIVEN the last upload was answered CHALLENGE_EXPIRED -> a fresh challenge is asked AND the upload is signed over it

WHEN press I've written it down GIVEN the last upload was answered SIGNATURE_INVALID -> the upload is signed again

WHEN the tab is closed or the app is killed before the code confirms -> nothing this screen would make exists

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press the browser's back on the web -> the snackbar reads Type the code back to finish AND the screen stays, as Android Back answers

WHEN press the browser's back again on the web after the snackbar answered the first press -> the browser may leave the screen AND the leaving makes nothing, no key and no code, as a closed tab (jakob 2026-12-09, hand test H9)

WHEN press I've written it down GIVEN the code was replaced from settings and the server refuses its backup with RATE_LIMITED, the account's replacements for the hour spent -> the code stays on screen AND the line Limit reached for now. Try again in a little while. stands above I've written it down AND I've written it down stays AND the old backup stands exactly as it was AND NEVER the line reads That didn't go through. Try again. (jakob 2026-12-16, point 28)
