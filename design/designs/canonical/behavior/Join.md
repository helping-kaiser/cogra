# Join · `spec:design:behavior-join`

WHEN a live invite link checks out at the invite door -> Join opens holding the link

WHEN press Sign in or join, the band's or a guest gate's, GIVEN a live invite link is held -> Join opens holding the link AND NEVER the invite door is shown

WHEN a live invite link is opened GIVEN the reader is signed in -> Join opens holding the link as a layer over the signed-in state

ALWAYS the face and the name over the form are the link's inviter's

ALWAYS the heading names the inviter by the whole display name, else by the handle with its @, and reads Mira Voss invited you over the sample's inviter

ALWAYS the heading wraps as running text and the inviter's name in it is one unit that never stands on two lines, whole on a line or cut at its end with … when longer than the line

ALWAYS the header's arrow reads a plain Back, with no origin noun

WHEN press the header's back arrow GIVEN the link was pasted at the invite door -> InviteEntry opens

WHEN press the header's back arrow GIVEN the link was held from the arrival -> the borrowed view it was opened from comes back

WHEN press the header's back arrow GIVEN the form opened over the signed-in state -> the layer closes onto the signed-in state, untouched

ALWAYS the header's "?" is the screen's one explanation, named About CoGra

WHEN tap the header's "?" -> About opens with a plain Back on its arrow

WHEN About's back arrow is pressed GIVEN About was opened from the form -> the form comes back with every field as it was left

WHEN Join opens again in the same session GIVEN the reader left it by Already have an account? Sign in or the back arrow -> the Handle and Email fields hold what was typed AND the Password and Repeat password fields are empty

WHEN the app is launched cold -> NEVER a field of the form holds what was typed before

WHEN press the header's back arrow on SignIn GIVEN SignIn opened from this form over the signed-in state -> the form comes back as a layer over the signed-in state

ALWAYS the Handle field's hint reads 3–30 characters: a–z, 0–9, _ GIVEN the field carries no error line

ALWAYS the Password field's hint reads At least 12 characters. GIVEN the field carries no error line

ALWAYS a second field, Repeat password, stands under Password, masked like it, with its own reveal control and no hint

WHEN press a password field's reveal control GIVEN its password is hidden -> that field's password shows AND its control is named Hide password

WHEN press a password field's reveal control GIVEN its password shows -> that field's password hides AND its control is named Show password

WHEN typing in a field that carries no error line -> NEVER the field turns to its error state before the next press of Create account

WHEN press Create account -> Create account refuses a second press until the registration answers AND NEVER Create account dims

WHEN the registration has not answered 200ms after the press -> Create account reads Creating account… AND NEVER a spinner appears

ALWAYS the screen's ways out refuse a press, undimmed and unchanged in face, from 200ms after the press of Create account until its answer comes — an entry form keeps its exits held while it submits, the named exception to Close (jakob 2026-11-11)

WHEN the registration has not answered 5s after the press -> Create account still reads Creating account… AND NEVER a slow line or a progress indicator appears

ALWAYS the header's arrow, the "?", Already have an account? Sign in and, on the phone, system Back refuse a press, never dimmed, from 200ms after the press of Create account until its answer comes (jakob 2026-11-11)

WHEN the account is created -> the applicant days begin on ApplicantFeed

WHEN the account is created GIVEN the form opened over the signed-in state -> the new account's applicant days begin on ApplicantFeed AND this device switches to the new account AND the other account's sessions stay valid wherever they are

WHEN the registration is refused because the handle is taken or is one of CoGra's reserved handles -> the Handle field's line reads That handle is taken. in place of its hint AND the field takes the error state

ALWAYS a reserved handle and a handle an account holds read the one refusal, That handle is taken., and nothing tells them apart

WHEN the registration is refused because the email already has an account -> the Email field's line reads That email already has an account. AND the field takes the error state

WHEN press Create account GIVEN the handle is not 3–30 characters of a–z, 0–9 and _ -> the Handle field's line reads A handle is 3–30 characters: a–z, 0–9, _. in place of its hint AND the field takes the error state

WHEN press Create account GIVEN the email does not read as an address -> the Email field's line reads That doesn't look like an email address. AND the field takes the error state

WHEN press Create account GIVEN the password is shorter than 12 characters -> the Password field's line reads A password is at least 12 characters. in place of its hint AND the field takes the error state

WHEN press Create account GIVEN the password is longer than 128 characters -> the Password field's line reads A password is at most 128 characters. in place of its hint AND the field takes the error state

WHEN press Create account GIVEN Repeat password differs from Password -> the Repeat password field's line reads The two passwords don't match. AND the field takes the error state

WHEN typing in Password or Repeat password GIVEN Repeat password carries The two passwords don't match. -> the line re-checks as the text changes AND it goes once the two passwords match

WHEN the registration is refused because the password turned up in a data breach -> the Password field's line reads That password has turned up in a data breach — pick another one. in place of its hint AND the field takes the error state

ALWAYS an errored field's line replaces its hint, and an unerrored field keeps its own

WHEN press Create account GIVEN no answer reaches the device -> the fields keep what was typed AND the line That didn't send. Try again. stands first under the fields, above the Terms line, which stands directly above Create account AND Create account stays, the retry

WHEN press Create account GIVEN the server answers INTERNAL or a BAD_INPUT naming no field -> the fields keep what was typed AND the line That didn't go through. Try again. stands first under the fields, above the Terms line, which stands directly above Create account AND Create account stays, the retry

WHEN the registration is refused by its rate limit, per IP or per invite link -> the fields keep what was typed AND the line Limit reached for now. Try again in a little while. stands first under the fields, above the Terms line AND Create account stays

WHEN the registration is refused because the invite link can no longer be used -> JoinInvalid opens

ALWAYS the commit stack reads, in order, the failure line, the line Everything you put on CoGra is public, to everyone., the line By creating your account you accept the Terms., then Create account GIVEN a press got no answer

WHEN tap Already have an account? Sign in -> SignIn opens

ALWAYS Already have an account? Sign in stands GIVEN the form opened over the signed-in state

ALWAYS a line the server answered stands until the next press of Create account, and only a field's local format line re-checks as the text changes

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach

ALWAYS the line By creating your account you accept the Terms. stands directly above Create account, with Terms a door

ALWAYS no checkbox stands on the form

ALWAYS the notice How CoGra handles your data: the Privacy Policy. stands at the form's foot, its own line with Privacy Policy a door, and never inside the accept sentence

WHEN tap Terms -> the Terms page opens, its back arrow a plain Back, AND the form keeps every field as it was left on the way back

WHEN tap Privacy Policy -> the Privacy page opens, its back arrow a plain Back, AND the form keeps every field as it was left on the way back

ALWAYS Create account stands disabled with no failure line above it and its spoken description reads Waiting for a handle, your email, a password and your date of birth GIVEN Handle, Email, Password, Repeat password, Day, Month or Year is empty

WHEN all seven fields hold a character -> Create account wakes AND its spoken description Waiting for a handle, your email, a password and your date of birth goes

ALWAYS the line Everything you put on CoGra is public, to everyone. stands directly above the Terms line, with or without a failure line above it (jakob 2026-12-04, J1; 2026-12-21, O-J1)

ALWAYS the field Date of birth stands last among the fields, under Repeat password: three empty typed fields, Day, Month and Year in that order, with no preset and no hint (jakob 2026-12-04, B1; the words jakob 2026-12-21)

ALWAYS nothing on the form names an age or a date that would pass, the refusal included, and no sentence on the form speaks of being 18 (jakob 2026-12-04, B2 and question 35)

WHEN the registration is refused because the date of birth is under 18 -> the line You can't create an account. stands under the three date fields AND the three fields take the error state AND they keep what was typed and can be corrected AND NEVER an account is made (jakob 2026-12-04, B2; 2026-12-08, B4; 2026-12-21, O-B2)

ALWAYS CoGra keeps a refused date of birth nowhere on the device, the browser's own form memory being the reader's tool, and the form can be filled in again at once (jakob 2026-12-08, B3: no hold; jakob 2026-12-23, M16)

WHEN press Create account GIVEN Day, Month and Year name no date that exists -> the line That date doesn't exist. stands under the three date fields AND the three fields take the error state (jakob 2026-12-21, O-B3)

ALWAYS the date's line, You can't create an account. or That date doesn't exist., is the one line of all three date fields, under them, and no date field carries a line of its own

WHEN Join opens again in the same session GIVEN the reader left it by Already have an account? Sign in or the back arrow -> the Day, Month and Year fields are empty, as the Password and Repeat password fields are (jakob 2026-12-21, E4)

ALWAYS the head's drawing and wordmark are hidden from assistive technology (jakob 2026-12-21, N6, N7, L4)

ALWAYS join.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it (jakob 2026-12-22)

WHEN press join.legal.imprint, join.legal.privacy or join.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns the join form with every field as the reader left it (jakob 2026-12-22)

ALWAYS join.terms and join.privacy keep their own doors above join.legal

WHEN tap Terms or join.legal.terms GIVEN another account is signed in behind the form -> the Terms page reads the version in force AND NEVER Accept stands on it (jakob 2026-12-23, M1)

WHEN press Create account GIVEN Year is not four digits, or Day, Month or Year holds a character that is no digit -> the line That date doesn't exist. stands under the three date fields AND the three fields take the error state (jakob 2026-12-23, M17)

WHEN press Create account GIVEN the date lies more than 120 years back -> the line That date doesn't exist. stands under the three date fields AND the three fields take the error state (jakob 2026-12-23, M17)

WHEN Day, Month or Year is corrected so that the three name a date GIVEN That date doesn't exist. stands -> the line goes at once (jakob 2026-12-23, M17)

WHEN typing in Day, Month or Year GIVEN You can't create an account. stands -> the line stands until the next press of Create account (jakob 2026-12-23, M17)

WHEN the reader comes back from the Terms page, the Privacy page or About GIVEN the server refused the date -> Day, Month and Year hold the refused date, kept in memory only AND NEVER CoGra writes it to the device's storage (jakob 2026-12-23, M17)
