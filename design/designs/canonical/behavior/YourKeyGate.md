# YourKeyGate · `spec:design:behavior-your-key-gate`

WHEN tap the Your key row in settings GIVEN a browser whose seed is sealed behind its backup -> YourKeyGate opens AND NEVER the key is shown before the code opens the backup

ALWAYS the gate is the browser's alone: Android asks the phone's own unlock, and a browser that still keeps the seed asks nothing

ALWAYS the account password never opens the export

ALWAYS the field asks for the current recovery code and reads it the way every code input reads it: case, dashes and spaces never matter, and I, L and O read as 1, 1 and 0

WHEN typing in the field GIVEN it carries no line -> NEVER a line appears before the next press

WHEN press Show my key -> Show my key refuses a second press until the backup answers AND NEVER Show my key dims

WHEN the backup has not answered 200ms after the press -> Show my key reads Showing my key… AND NEVER a spinner appears

WHEN the code opens the backup -> YourKey opens with the key shown AND nothing is re-persisted

WHEN the code does not open the backup -> the field's line reads That code doesn't check out. AND the field takes the error state AND the field keeps what was typed AND NEVER the key is shown

WHEN press Show my key GIVEN the code, read that way, is not 26 characters -> the field's line reads A recovery code is 26 characters. AND the field takes the error state AND the field keeps what was typed AND NEVER the key is shown

WHEN typing in the field GIVEN it carries A recovery code is 26 characters. -> the field re-checks the length as the text changes AND the line goes once the code reads 26 characters

WHEN press Show my key GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Show my key AND Show my key stays, the retry

WHEN press Show my key GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Show my key AND Show my key stays, the retry AND NEVER the key is shown

ALWAYS the header's arrow reads Back to settings

WHEN press the header's back arrow -> Settings opens AND nothing is shown

ALWAYS a line the server answered stands until the next press of Show my key, and only a field's local format line re-checks as the text changes

WHEN no answer has come 5s after the press of Show my key -> Show my key still reads Showing my key… AND NEVER a slow line or a progress indicator appears

ALWAYS the screen's ways out stay live while Show my key waits on its answer — a reveal submits nothing, so leaving only leaves the key unshown, and the arrow keeps its name (jakob 2026-11-12)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Show my key stands disabled with no line above it and its spoken description reads Waiting for your recovery code GIVEN Current recovery code is empty

WHEN the first character is typed in Current recovery code -> Show my key wakes AND its spoken description Waiting for your recovery code goes

WHEN press Show my key GIVEN the account has no backup on the server -> the field keeps what was typed AND the line There's no backup on the server to open. stands above Show my key AND NEVER the key is shown (jakob 2026-12-23, M14)

WHEN press Show my key GIVEN the backup is refused by its rate limit -> the field keeps what was typed AND the line Too many tries. Wait a little, then try again. stands above Show my key AND NEVER Retry appears AND NEVER the key is shown (the copy rule's line for a code tried again, as Restore.md reads it)
