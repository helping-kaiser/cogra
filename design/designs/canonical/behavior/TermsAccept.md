# TermsAccept · `spec:design:behavior-terms-accept`

ALWAYS TermsAccept is the Terms page, terms.header with its back arrow and the title CoGra Terms, terms.text under it, and terms.text.consent reading Accept at the end of terms.text (jakob 2026-12-04, T2; 2026-12-21, O-T2)

ALWAYS terms.text.consent stands GIVEN the reader is a member or an applicant who has not accepted the Terms version CoGra announced, from whichever door but the join form's the page was opened, CoGra's Terms row on Notifications, a door the version locked or the Terms row in settings (jakob 2026-12-21, T2, G2; 2026-12-23, M1)

ALWAYS terms.text.consent stands after the last paragraph of terms.text and scrolls with it, never pinned, so the reader meets it having read down to it (jakob 2026-12-21, O-T2)

ALWAYS TermsAccept carries no "?" and no bottom bar

ALWAYS the back arrow reads Back to Notifications GIVEN the page was opened from CoGra's Terms row

ALWAYS the back arrow names the surface the locked door stands on, Back to feed from a door on the feed, GIVEN the page was opened from a door the version locked

WHEN press terms.text.consent -> the version is accepted AND the reader returns to where the page was opened from AND the snackbar there reads Terms accepted. AND every door the version locked opens again (jakob 2026-12-21, O-T2)

WHEN press terms.header.back GIVEN Accept has not been pressed -> the reader returns to where the page was opened from AND NEVER the version is accepted

WHEN Accept is pressed early, in the 14 days before the version applies -> the version is accepted as on its day AND NEVER a door locks for that reader on the day it applies (jakob 2026-12-21, O-T4)

ALWAYS terms.text.consent is absent GIVEN the reader has accepted the Terms version CoGra announced, whichever door opened the page (jakob 2026-12-21, T2)

ALWAYS the back arrow reads Back to settings GIVEN the page was opened from the Terms row in settings (jakob 2026-12-21, T2)

WHEN press terms.text.consent GIVEN no answer reaches the device -> terms.text.fault reads That didn't send. Try again. above terms.text.consent AND terms.text.consent stays, the retry AND NEVER the version is accepted (jakob 2026-12-21, T1)

WHEN press terms.text.consent GIVEN the server answers INTERNAL -> terms.text.fault reads That didn't go through. Try again. above terms.text.consent AND terms.text.consent stays, the retry AND NEVER the version is accepted (jakob 2026-12-21, T1)

WHEN press terms.text.consent GIVEN the server answers RATE_LIMITED -> terms.text.fault reads Limit reached for now. Try again in a little while. above terms.text.consent AND terms.text.consent stays AND NEVER the version is accepted (jakob 2026-12-21, T1)

WHEN press terms.text.consent GIVEN the server refuses the version because CoGra announced a newer one while the page stood open -> the page reads the newer text in the older one's place AND terms.text.consent stays, for the newer version AND NEVER the version is accepted AND NEVER a line says so (jakob 2026-12-22)

WHEN press terms.text.consent GIVEN the answer is 200ms late -> terms.text.consent reads Accepting… AND it refuses a second press, undimmed AND NEVER a spinner appears

WHEN press terms.header.back or the system's Back GIVEN Accept was pressed and has not answered -> the reader returns to where the page was opened from AND the acceptance goes on AND the snackbar reads Terms accepted. on the surface the reader is then on, once it lands AND NEVER a second return follows

WHEN the newer text cannot be read after the server refused the version for a newer one -> the older text stays AND terms.text.fault reads the line for the cause above terms.text.consent AND terms.text.consent stays, the retry AND NEVER the version is accepted

WHEN the page reads the newer text in the older one's place -> the page stands at the top of the newer text AND NEVER the reader is left at terms.text.consent with a text they have not read down (jakob 2026-12-22)

ALWAYS terms.loading, terms.fault, terms.text.language, terms.text.contents and the elements of the text are as on Terms

ALWAYS terms.text.consent is absent GIVEN the text has not come or its read failed

WHEN press terms.text.consent GIVEN the German text stands -> the same version is accepted as from the English one

WHEN Terms is opened from the join form GIVEN another account, one the announced version waits for, is signed in behind the form -> terms.text reads the version in force AND NEVER terms.text.consent stands (jakob 2026-12-23, M1)

WHEN press terms.text.contents.list.jump -> terms.text.contents.list stays open AND the system's Back leaves the page as terms.header.back does AND NEVER it undoes the jump (jakob 2026-12-23, M5)

WHEN the page reads the newer text in the older one's place -> the keyboard focus goes to terms.header.title AND a screen reader hears the title (jakob 2026-12-23, M18)

WHEN Terms is reached from the join form by way of Privacy or Imprint GIVEN another account, one the announced version waits for, is signed in behind the form -> terms.text reads the version in force AND NEVER terms.text.consent stands (jakob 2026-12-23, answers 137, 11)
