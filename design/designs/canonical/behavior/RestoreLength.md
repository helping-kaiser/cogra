# RestoreLength · `spec:design:behavior-restore-length`

WHEN press Restore the key GIVEN the code, read the way every code input reads it, is not 26 characters -> the field's line reads A recovery code is 26 characters. AND the field takes the error state AND the field keeps what was typed

ALWAYS the wrong length is the one shape problem said apart, and every other refusal reads That code doesn't check out.

ALWAYS the length is counted after the reading takes the dashes and spaces out

WHEN typing in the field GIVEN it carries A recovery code is 26 characters. -> the field re-checks the length as the text changes AND the line goes once the code reads 26 characters AND the field leaves the error state

ALWAYS the header's arrow reads Back and is a link to the reader's own home, never history

WHEN press the header's back arrow GIVEN a member -> KeyElsewhere opens

WHEN press the header's back arrow GIVEN an applicant -> ApplicantKeyElsewhere opens

WHEN tap Don't remember this account on this device -> the box flips AND nothing else changes

WHEN the key is restored GIVEN Don't remember this account on this device is ticked -> the account's key material on this device is set to be cleared at sign-out

WHEN press Restore the key -> Restore the key refuses a second press until the restore answers AND NEVER Restore the key dims

WHEN the restore has not answered 200ms after the press -> Restore the key reads Restoring the key… AND NEVER a spinner appears

WHEN press Restore the key GIVEN the code is still the wrong length -> the line stands in place AND NEVER the screen changes

WHEN the code is 26 characters and does not open the backup -> the line reads That code doesn't check out. in the same place

WHEN press Restore the key GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Restore the key AND Restore the key stays, the retry

WHEN press Restore the key GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Restore the key AND Restore the key stays, the retry

WHEN the key is restored -> the line goes AND the reader returns where restore began AND the snackbar reads Your key is on this browser now. on the web and Your key is in this app now. in the app

WHEN the key is restored -> the key-absent state that sent the reader is gone AND the settings row that opened restore shows its key-present board AND the feed's key card leaves AND a draft that waited on the key goes on to be signed

WHEN the key is restored GIVEN picks kept pending wait -> KeptPicksReview opens under the same snackbar AND NEVER a kept pick signs on its own

ALWAYS a line the server answered stands until the next press of Restore the key, and only a field's local format line re-checks as the text changes

WHEN no answer has come 5s after the press of Restore the key -> Restore the key still reads Restoring the key… AND NEVER a slow line or a progress indicator appears

ALWAYS the header's arrow refuses a press, never dimmed, while Restore the key waits on its answer

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

WHEN press system Back -> the screen the header's back arrow links to opens, exactly as the arrow's press opens it AND NEVER Back walks the history instead
