# SettingsBackup · `spec:design:behavior-settings-backup`

ALWAYS the replace screen says before the act that the old code keeps working until the new one is confirmed

ALWAYS the replace screen keeps its back arrow, and nothing is lost by leaving it

ALWAYS the browser's replace screen carries the field Current recovery code and, under it, the line for a browser that lost its code

ALWAYS the Android replace screen carries no code field and no lost-code line

WHEN typing in Current recovery code -> NEVER the field is marked before the next press of Create a new recovery code

WHEN press Create a new recovery code in a browser GIVEN the current code checks out -> the code screen opens with the new code AND back is swallowed there until the code is typed back

WHEN press Create a new recovery code in a browser GIVEN the current code doesn't check out -> the field reads That code doesn't check out. AND NEVER a new code is made AND NEVER the old backup changes

WHEN press Create a new recovery code in a browser GIVEN the current code, read the way every code input reads it, is not 26 characters -> the field reads A recovery code is 26 characters. AND NEVER a new code is made AND NEVER the old backup changes

WHEN typing in Current recovery code GIVEN it carries A recovery code is 26 characters. -> the field re-checks the length as the text changes AND the line goes once the code reads 26 characters

WHEN press Create a new recovery code on Android GIVEN the phone has a screen lock -> the phone's own unlock is asked AND NEVER a new code is made before it answers

WHEN the phone's unlock prompt is cancelled GIVEN Create a new recovery code raised it -> the replace screen stays as it was AND NEVER a new code is made

WHEN press Create a new recovery code on Android GIVEN the phone has no screen lock -> the no-screen-lock warning opens before anything else

WHEN the replace has not answered 200ms after the press in a browser -> Create a new recovery code reads Creating a new recovery code… in its own place AND NEVER a spinner appears

WHEN press Create a new recovery code in a browser GIVEN no answer reaches the device -> the field keeps what was typed AND the line That didn't send. Try again. stands above Create a new recovery code AND Create a new recovery code stays, the retry AND NEVER the old backup changes

WHEN press Create a new recovery code in a browser GIVEN the server answers INTERNAL -> the field keeps what was typed AND the line That didn't go through. Try again. stands above Create a new recovery code AND Create a new recovery code stays, the retry AND NEVER the old backup changes

WHEN the new code is typed back on the code screen and its backup's upload lands -> the old code stops working AND a notice of the replacement is mailed AND settings returns with the snackbar Your key is backed up with the new code.

WHEN the code screen is left before the new code is typed back -> the old backup stands exactly as it was AND the old code keeps working

WHEN press the header back arrow GIVEN Create a new recovery code has not been pressed -> settings returns AND NEVER a code is made AND NEVER the old backup changes

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Create a new recovery code until its answer comes — the new code is shown once, so a Close that left before it showed would lose it; the entry forms' held exits, the named exception to Close (jakob 2026-11-12)

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Create a new recovery code stands disabled with no line above it and its spoken description reads Waiting for your current recovery code GIVEN Current recovery code is empty

WHEN the first character is typed in Current recovery code -> Create a new recovery code wakes AND its spoken description Waiting for your current recovery code goes

WHEN the new code is typed back on the code screen GIVEN the server refuses its backup with RATE_LIMITED -> the code screen reads Limit reached for now. Try again in a little while. above I've written it down, as RecoveryCode has it, AND the old backup stands exactly as it was AND the old code keeps working (jakob 2026-12-16, point 28)

WHEN press Create a new recovery code in a browser GIVEN the attempt limit stops it -> the line Too many tries. Wait a little, then try again. stands above Create a new recovery code (jakob 2026-12-28, answers 142, X16)
