# RecoveryCode · `spec:design:behavior-recovery-code`

WHEN press Show my code on the ceremony's ask -> RecoveryCode opens with the code shown

WHEN a recovery code is made late or replaced from settings and its proof is given -> RecoveryCode opens with the new code shown

ALWAYS the code is shown once and never stored

ALWAYS the header keeps its band and offers no way out

ALWAYS the typed-back confirmation is the screen's only exit, save the browser's second back on the web

WHEN press Android Back -> the snackbar reads Type the code back to finish AND the screen stays AND NEVER the press is swallowed silently

ALWAYS screenshots of the screen stay possible, and the window never takes FLAG_SECURE

WHEN press Copy GIVEN the web -> the code lands on the clipboard AND the line Code copied stands under Copy

WHEN press Copy GIVEN the web and the browser refuses the copy -> the line This browser would not let the page copy. Select the code and copy it yourself. stands under Copy

WHEN press Copy GIVEN the app -> the code lands on the clipboard flagged sensitive AND the system's own masked clip confirmation answers AND NEVER the line Code copied appears

ALWAYS the confirm field reads what is typed or pasted the way every code input reads it: case, dashes and spaces never matter, and I, L and O read as 1, 1 and 0

ALWAYS I've written it down stays disabled until the typed text, read that way, is the code

ALWAYS the confirm field carries no line GIVEN it is empty or holds a correct beginning of the code

WHEN the typed text, read that way, stops being a beginning of the code -> the field's line reads That doesn't match the code above. at once AND the field takes the error state AND NEVER the line waits for a press

WHEN press I've written it down -> I've written it down refuses a second press until the answer comes AND NEVER I've written it down dims

WHEN press I've written it down GIVEN the code was made by the ceremony -> the key is attached, kept and its sealed backup uploaded, all at this moment AND the reader returns where the ceremony began AND the snackbar reads Key made and backed up.

WHEN press I've written it down GIVEN the code was made by the ceremony and the ceremony finds that the account already runs on the key this device holds -> the ceremony ends as for an account whose key is attached AND the reader returns where the ceremony began AND the snackbar reads That code doesn't work for this account. You can make a new one in settings. (the words blessed, jakob 2026-12-04, question 34; the place blessed, jakob 2026-12-07, ApplicantWaiting's ending) AND NEVER the snackbar reads Key made and backed up.

WHEN press I've written it down GIVEN the code was made by the ceremony and another tab replaced the account's key while the steps ran -> the ceremony ends as KeyCeremony says, as for an account whose key is attached, AND the reader returns where the ceremony began AND the snackbar reads That code doesn't work for this account. You can make a new one in settings., as the line above has it AND NEVER a line or a Retry answers AND NEVER the snackbar reads Key made and backed up. (jakob 2026-12-09, question 12 and point 7)

WHEN press I've written it down GIVEN the code was made or replaced from settings -> the new backup uploads AND Settings opens AND the snackbar reads Your key is backed up with the new code.

WHEN press I've written it down GIVEN the code was made by the ceremony and the attach is refused because the application was approved meanwhile -> the ceremony ends AND the feed opens with the member's key-elsewhere card at its head, as KeyCeremony says AND NEVER the new key is attached AND NEVER the backup uploads AND NEVER a fault line or Retry stands

WHEN press I've written it down GIVEN no answer reaches the device -> the code stays on screen until the backup uploads AND the line That didn't send. Try again. stands above I've written it down AND I've written it down stays, the retry

WHEN press I've written it down GIVEN the server answers INTERNAL, CHALLENGE_EXPIRED or SIGNATURE_INVALID -> the code stays on screen until the backup uploads AND the line That didn't go through. Try again. stands above I've written it down AND I've written it down stays, the retry

WHEN press I've written it down GIVEN the server refuses the backup BAD_INPUT at blob, a field this screen does not show -> it reads as a refusal that names no field: the code stays on screen AND the line That didn't go through. Try again. stands above I've written it down AND NEVER the bug notice answers

WHEN press I've written it down GIVEN the last upload was answered CHALLENGE_EXPIRED -> a fresh challenge is asked AND the upload is signed over it

WHEN press I've written it down GIVEN the last upload was answered SIGNATURE_INVALID -> the upload is signed again

WHEN the tab is closed or the app is killed before the key is attached and before a new backup has landed -> nothing this screen would make exists AND the next open shows what stood before the ceremony exactly as it was

WHEN the tab is closed or the app is killed GIVEN the ceremony's key was attached and its backup's upload was refused or never answered -> the account stands exactly as after I accept the risk is taken, its key attached and kept with no backup and a recovery code to make in settings AND NEVER the code screen comes back

ALWAYS an account reads as backed up, in every rule that asks whether its key is backed, only GIVEN this device saw the code typed back and the backup's upload land

ALWAYS the old code keeps working until the new one is typed back and its backup has landed GIVEN a code being replaced

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press the browser's back on the web -> the snackbar reads Type the code back to finish AND the screen stays, as Android Back answers

WHEN press the browser's back again on the web after the snackbar answered the first press -> the browser may leave the screen AND the leaving makes nothing, no key and no code, as a closed tab (jakob 2026-12-09, hand test H9)

WHEN press I've written it down GIVEN the code was replaced from settings and the server refuses its backup with RATE_LIMITED, the account's replacements for the hour spent -> the code stays on screen AND the line Limit reached for now. Try again in a little while. stands above I've written it down AND I've written it down stays AND the old backup stands exactly as it was AND NEVER the line reads That didn't go through. Try again. (jakob 2026-12-16, point 28)
