# Restore · `spec:design:behavior-restore`

WHEN press Restore the key on a key-absent card, the applicant's landing, the composer's seal, the reply's notice or its seal, the profile's seals, the key-absent pad, the backup settings or Your key GIVEN this browser has WebCrypto Ed25519 -> Restore opens

WHEN press Restore the key GIVEN this browser lacks WebCrypto Ed25519 -> KeyCeremonyUnsupported opens in the restore's place AND NEVER Restore opens

ALWAYS the header's arrow reads Back and is a link to the reader's own home, never history

WHEN press the header's back arrow GIVEN a member -> KeyElsewhere opens

WHEN press the header's back arrow GIVEN an applicant -> ApplicantKeyElsewhere opens

ALWAYS the field reads the code the way every code input reads it: case, dashes and spaces never matter, and I, L and O read as 1, 1 and 0

WHEN typing in the field GIVEN it carries no line -> NEVER a line appears before the next press

ALWAYS Don't remember this account on this device stands unticked until the reader ticks it

WHEN tap Don't remember this account on this device -> the box flips AND nothing else changes

WHEN the key is restored GIVEN Don't remember this account on this device is ticked -> the account's key material on this device is set to be cleared at sign-out

WHEN press Restore the key -> Restore the key refuses a second press until the restore answers AND NEVER Restore the key dims

WHEN the restore has not answered 200ms after the press -> Restore the key reads Restoring the key… AND NEVER a spinner appears

WHEN press Restore the key GIVEN the code, read that way, is not 26 characters -> the field's line reads A recovery code is 26 characters. AND the field takes the error state AND the field keeps what was typed

WHEN the code, read that way, is 26 characters and does not open the backup -> the field's line reads That code doesn't check out. AND the field takes the error state AND the field keeps what was typed

ALWAYS a mistyped character and a wrong backup read the same line, That code doesn't check out.

WHEN press Restore the key GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Restore the key AND Restore the key stays, the retry

WHEN press Restore the key GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Restore the key AND Restore the key stays, the retry

WHEN the device lock is refused GIVEN Don't remember this account on this device is ticked -> the field keeps what was typed AND the line Limit reached for now. Try again in a little while. stands above Restore the key AND NEVER the restore completes without its lock AND NEVER Retry appears

WHEN the key is restored -> the reader returns where restore began, a profile seal's restore to the profile the change was begun from (jakob 2026-12-16, point 9), a restore begun at the composer's seal or the reply's seal to that seal with the draft or the reply intact (jakob 2026-12-16, point 20), the reply's seal over postDetail.threadSheet up over the post's own detail view, or over the stream holding its one clip for a clip at least as tall as it is wide, whatever page the thread was raised over (jakob 2026-12-16, point 30), a restore begun at the key-absent seal of a post's edit or a comment's edit to that seal with the edit intact (jakob 2026-12-16, point e), AND the snackbar reads Your key is on this browser now. on the web and Your key is in this app now. in the app

WHEN the key is restored -> the key-absent state that sent the reader is gone AND the settings row that opened restore shows its key-present board AND the feed's key card leaves AND a draft that waited on the key goes on to be signed

WHEN the key is restored GIVEN picks kept pending wait -> KeptPicksReview opens under the same snackbar AND NEVER a kept pick signs on its own

ALWAYS a line the server answered stands until the next press of Restore the key, and only a field's local format line re-checks as the text changes

WHEN no answer has come 5s after the press of Restore the key -> Restore the key still reads Restoring the key… AND NEVER a slow line or a progress indicator appears

ALWAYS the header's arrow refuses a press, never dimmed, while Restore the key waits on its answer

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back -> the screen the header's back arrow links to opens, exactly as the arrow's press opens it AND NEVER Back walks the history instead

ALWAYS Restore the key stands disabled with no line above it and its spoken description reads Waiting for your recovery code GIVEN Recovery code is empty

WHEN the first character is typed in Recovery code -> Restore the key wakes AND its spoken description Waiting for your recovery code goes

WHEN press Restore the key GIVEN the account has no backup on the server -> the field keeps what was typed AND the line There's no backup on the server to open. stands above Restore the key AND NEVER anything is restored (jakob 2026-12-23, answers 137, 5)

WHEN the restore is refused by its rate limit -> the field keeps what was typed AND the line Too many tries. Wait a little, then try again. stands above Restore the key AND NEVER Retry appears (jakob 2026-12-23, answers 137, 6)

WHEN press Restore the key GIVEN Don't remember this account on this device is ticked -> the device lock is asked for first AND the restore runs only once the lock is held AND any answer that is not a held lock, a limit, another refusal or no answer at all, restores nothing, keeps the field as typed and puts the line Limit reached for now. Try again in a little while. above Restore the key AND NEVER Retry appears (jakob 2026-12-23, answers 137, 7)

WHEN the device's own storage fails while the lock is taken GIVEN Don't remember this account on this device is ticked -> nothing is restored AND the field keeps what was typed AND the line That didn't go through. Try again. stands above Restore the key, the fault being the device's and not the lock's answer, AND Restore the key stays, the retry (jakob 2026-12-23, answers 137, 7)
