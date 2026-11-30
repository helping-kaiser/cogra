# ReportProblem · `spec:design:behavior-report-problem`

ALWAYS the report is one page whether settings or the seal's bug notice opened it, and carries nothing about where it was opened from

ALWAYS the report's one field is reportProblem.whatHappened, opening at four lines and growing a line at a time as the words need

ALWAYS the report carries no category and no severity

ALWAYS the four facts that travel with the words stand read back between the field and reportProblem.commit: reportProblem.facts.to, reportProblem.facts.version, reportProblem.facts.runningOn and reportProblem.facts.time

ALWAYS reportProblem.facts.to ends in reportProblem.facts.to.copy, the copy glyph named Copy the address, whatever the device has for mail

WHEN tap reportProblem.facts.to.copy on the web -> the report address lands on the clipboard AND the snackbar reads Copied

WHEN tap reportProblem.facts.to.copy in the app -> the report address lands on the clipboard AND Android's own clip confirmation answers AND NEVER the snackbar reads Copied

WHEN tap reportProblem.facts.to.copy GIVEN the copy does not go through -> reportProblem.facts.copyFault reads That didn't go through. with Retry at its end, under reportProblem.facts.to AND NEVER the snackbar reads Copied AND NEVER the error dialog or a notice is raised

WHEN tap the Retry of reportProblem.facts.copyFault -> the copy is asked again AND the line leaves once the address lands on the clipboard

ALWAYS the report says nothing travels with the words but the four facts and the reader's own address, and never the account, the key or anything posted

ALWAYS the report carries no bottom bar and keeps its back arrow

WHEN typing in reportProblem.whatHappened -> the field grows a line at a time AND Send by email stays enabled

WHEN the last character in reportProblem.whatHappened is deleted -> Send by email stays enabled

ALWAYS Send by email is enabled whatever reportProblem.whatHappened holds, because the press only hands a prefilled draft to the reader's own mail

ALWAYS Time reads the moment Send by email is pressed

WHEN press Send by email on the web -> the reader's own mail opens through a mailto link with the words, the four facts and the report address filled in AND NEVER the report is sent from CoGra

WHEN press Send by email in the app -> the system's own send opens with the words, the four facts and the report address filled in AND NEVER the report is sent from CoGra

ALWAYS nothing of the report leaves until the reader sends it from their own mail

WHEN the report opens again GIVEN Send by email handed its words to the reader's mail -> the words stand in reportProblem.whatHappened as they were AND NEVER they are cleared by the handoff

WHEN press the header back arrow -> the surface that opened the report returns AND nothing is sent AND the words are kept for the next time the report opens

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach
