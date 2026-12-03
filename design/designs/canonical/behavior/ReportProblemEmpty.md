# ReportProblemEmpty · `spec:design:behavior-report-problem-empty`

WHEN the report opens GIVEN no words were kept from an earlier visit -> reportProblem.whatHappened stands empty AND Send by email stands enabled

ALWAYS Send by email is enabled GIVEN reportProblem.whatHappened is empty or holds only spaces

ALWAYS the four facts that travel and the line under them stand read back GIVEN reportProblem.whatHappened is empty

ALWAYS reportProblem.facts.to ends in reportProblem.facts.to.copy, named Copy the address, and a press copies the report address as on ReportProblem GIVEN reportProblem.whatHappened is empty

WHEN press Send by email GIVEN reportProblem.whatHappened is empty -> the reader's own mail opens with the four facts and the report address filled in AND NEVER the report is sent from CoGra

WHEN the first character is typed in reportProblem.whatHappened -> Send by email stays enabled

WHEN press the header back arrow GIVEN reportProblem.whatHappened is empty -> the surface that opened the report returns AND nothing is sent AND NEVER words are kept
