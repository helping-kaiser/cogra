# ApplicantEmail · `spec:design:behavior-applicant-email`

ALWAYS the change asks for the new address and the current password and nothing else

ALWAYS the paragraph names the address the standing link was sent to

WHEN tap reveal password -> the current password shows

WHEN press Change email GIVEN the change opened from the applicant's feed -> a fresh verification link goes to the new address AND the link sent to the old address stops working AND the applicant's feed comes back with the verify card printing the new address AND the snackbar reads Sent — the link is on its way to noor@fieldnotes.org. AND NEVER a code goes to the old address

WHEN press Change email GIVEN the change opened from settings -> a fresh verification link goes to the new address AND the link sent to the old address stops working AND settings comes back AND the snackbar reads Sent — the link is on its way to noor@fieldnotes.org. AND NEVER a code goes to the old address

WHEN the fresh link is opened -> the address moves to the new one AND the account is verified in the same step

WHEN press Change email GIVEN the change has not answered 200ms after the press -> the commitment reads Changing email… AND NEVER a spinner appears

WHEN press Change email GIVEN no answer reaches the device -> the fields keep what was typed AND the line That didn't send. Try again. stands above Change email AND Change email stays, the retry AND the address on file stands AND NEVER a link is sent

WHEN press Change email GIVEN the server answers INTERNAL -> the fields keep what was typed AND the line That didn't go through. Try again. stands above Change email AND Change email stays, the retry AND the address on file stands AND NEVER a link is sent

WHEN press Change email GIVEN the account's mail limit is reached -> the line You've reached the limit for now. Try again in a little while. stands above Change email AND Change email stays AND the address on file stands AND NEVER a link is sent

WHEN the address changes -> NEVER the seven days restart AND NEVER the screen speaks of them

WHEN tap the back arrow GIVEN the change opened from the applicant's feed and Change email has not been pressed -> the applicant's feed comes back at the verify card AND nothing is sent AND the address on file stands

WHEN tap the back arrow GIVEN the change opened from settings and Change email has not been pressed -> settings comes back AND nothing is sent AND the address on file stands

ALWAYS the header's arrow is named Close from the press of Change email until its answer comes

WHEN tap Close GIVEN Change email was pressed -> the surface the change opened from comes back AND the change goes on AND NEVER the change is canceled

WHEN the change fails GIVEN the form was closed after the press -> the Email row in settings reads That didn't go through. AND the address on file stands AND NEVER Retry stands on the row

WHEN tap the Email row GIVEN it reads That didn't go through. after an applicant's change -> the change opens again AND the line leaves the row AND the form stands at rest AND a refusal about one field, as a wrong current password, stands beside that field in the form's own field-error line

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS Change email stands disabled with no line above it and its spoken description reads Waiting for a new email and your password GIVEN New email or Current password is empty

WHEN both fields hold a character -> Change email wakes AND its spoken description Waiting for a new email and your password goes

WHEN press Change email GIVEN the current password is wrong -> the Current password field reads That password isn't right. AND NEVER a link is sent

WHEN press Change email GIVEN the new address is not an email address -> the New email field reads That doesn't look like an email address. AND NEVER a link is sent

WHEN typing in New email GIVEN the field reads That doesn't look like an email address. -> the line re-checks as the reader types and goes once the address is well formed

WHEN typing in Current password GIVEN the field reads That password isn't right. -> the line stands until the next press of Change email

WHEN press Change email GIVEN the new address already belongs to another account -> NEVER the request says so

WHEN the fresh link is opened GIVEN the new address belongs to another account -> the landing reads That address is taken now over That address now belongs to another account. Your email stays as it is. AND its way on reads Go to the feed with a session on this device and Sign in without one AND NEVER the address moves AND NEVER the landing promises that confirming again applies it

ALWAYS the Current password field names the account by a hidden username carrying the address on file
