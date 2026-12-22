# Settings · `spec:design:behavior-settings`

ALWAYS settings is one scrolling page, its groups in the ruled order: Theme, Giving an opinion, Writing, Reading, People, Sensitive content, Key backup, Clearing data, Sessions, Credentials, About, the sign-out group, the delete-account group

ALWAYS settings carries no bottom bar

ALWAYS the settings header and its back arrow stay pinned while the page scrolls

WHEN press the header back arrow -> the reader's own profile returns, where the gear was

WHEN settings opens from a mail landing's Back to settings GIVEN the app was opened cold by the mail's link -> settings stands over the reader's own profile as the Profile tab's root AND the bottom bar lights Profile AND the header back arrow returns that profile

ALWAYS an applicant reads the same settings page as a member, every row open to them

ALWAYS no row on settings carries a leading icon

ALWAYS a chevron on a row means the row opens another surface, and nothing else

WHEN tap Light, Dark or Auto -> the page repaints in the chosen theme AND the choice stays on this device AND NEVER the account carries it

ALWAYS the theme follows the device's own light-or-dark setting GIVEN Auto is chosen

ALWAYS one of The pad, Sliders and Typed values stands selected

ALWAYS settings.stance.help and settings.reading.help, a "?" each, trail their section's heading — the page's only "?", the one-per-screen law's Settings exception (jakob 2026-11-12)

ALWAYS The pad and Sliders carry no second line, their background standing behind settings.stance.help

WHEN tap settings.stance.help -> the dialog Giving an opinion opens over the page with Three ways to give an opinion: the pad opens on a tap, and you drift to where it feels right; sliders give each side of the opinion its own slider; typed values take both numbers exactly. and Close

WHEN tap settings.reading.help -> the dialog Reading opens over the page with Every feed starts from what it shows, and a change made inside a feed lasts until you change it back. Both choices stay on this device. and Close

ALWAYS the Reading group carries no footnote, its scope standing behind settings.reading.help

WHEN tap Close, tap the scrim, press the system's Back or press Escape GIVEN a section's dialog is open -> the dialog closes AND the page stands as it was

WHEN tap The pad, Sliders or Typed values -> that input is how every opinion and every backing is taken, everywhere AND the other two stand unselected AND the choice stays on this device

ALWAYS the Default license row reads the account's default license in the license block's own words

ALWAYS the What your feed shows row reads the default every feed opens with, in the filter pill's own words

WHEN tap Show exact values GIVEN the switch is off -> the switch turns on AND the exact number pairs appear beside every face and glyph AND the choice stays on this device

WHEN tap Show exact values GIVEN the switch is on -> the switch turns off AND the faces and glyphs carry the pairs alone AND scores and ranks still read in numbers

ALWAYS the Always unveil sensitive content switch is off GIVEN the account never chose otherwise

WHEN tap Always unveil sensitive content GIVEN the switch is off -> AlwaysShowConfirm's window Always show sensitive content? opens over settings AND NEVER the switch turns on before an answer (jakob 2026-12-04, V1)

WHEN tap Always unveil sensitive content GIVEN the switch is on -> the switch turns off AND sensitive content stays veiled until it is tapped

WHEN the switch's write does not go through, no answer or an answered refusal alike -> the switch goes back AND its row's second line reads That didn't go through. in the failure voice followed by Retry while the failure stands, as a read-side comfort's does AND NEVER the snackbar carries the failure

ALWAYS settings.sensitive.unveil carries no second line, on or off, GIVEN no failure of its write stands

ALWAYS settings.sensitive carries no footnote: a setting that follows the account never says so

ALWAYS the Sensitive content choice follows the account, never this device alone

ALWAYS the Hidden accounts row reads the bare count of hidden accounts GIVEN at least one account is hidden

ALWAYS the Hidden accounts row is inert and reads None GIVEN nobody is hidden

WHEN tap Hidden accounts GIVEN nobody is hidden -> NEVER a sheet opens

ALWAYS the Recovery code row reads Last created and the date the current code was made GIVEN a recovery code exists

ALWAYS the Recovery code row reads Not made yet GIVEN no recovery code has been made

ALWAYS the Key backup footnote says the key can't be brought back until a recovery code is made GIVEN no recovery code has been made

ALWAYS the Recovery code row and the Your key row read Not made yet and open the key ceremony GIVEN the reader is an applicant before the key ceremony

WHEN tap Your key on Android GIVEN the key is on this phone and the phone has a screen lock -> the phone's own unlock is asked before the key opens

WHEN the phone's unlock prompt is cancelled GIVEN Your key raised it -> settings stays as it was AND NEVER the key opens

WHEN tap Your key on Android GIVEN the phone has no screen lock -> the no-screen-lock warning opens before anything else

WHEN tap Your key in a browser GIVEN the browser still keeps the seed beside the key -> the key opens AND NEVER anything is asked first

WHEN tap Your key in a browser GIVEN the seed is sealed behind the backup -> the current recovery code is asked for first AND NEVER the key opens before it checks out

WHEN tap Your key GIVEN the key is elsewhere -> the key-absent screen opens AND NEVER an unlock is asked for

ALWAYS the row 4 kept picks waiting stands last in the Key backup group, reading 1 kept pick waiting in the singular, GIVEN picks kept with the key elsewhere wait unsigned, the key is here, and their review was left unsigned

ALWAYS no kept-picks row stands in the Key backup group GIVEN no kept pick waits for its review

WHEN the key leaves this device again GIVEN the kept-picks row stands -> the kept-picks row goes AND the waiting-for-key state owns the surface

ALWAYS the kept-picks row carries no status line, no badge and no colour, and nothing elsewhere reminds of it

WHEN tap the kept-picks row -> the kept picks' review opens with every kept pick still in it

ALWAYS the current session's row reads This browser on the web and This phone in the app, and carries no Revoke

ALWAYS every other session's row reads its device and Last used with the session's age, with Revoke on its trailing edge

ALWAYS a session's row is inert apart from its Revoke

WHEN tap Revoke -> that session's row goes AND the snackbar reads Signed out of, then the session's device, as Signed out of Pixel 8. AND focus moves to the next row, else the previous AND NEVER a dialog asks

WHEN the revoke has not answered 200ms after the press -> Revoke reads Revoking… in its own place AND NEVER a spinner appears

WHEN the revoke does not go through, no answer or an answered refusal alike -> the session's row stays AND That didn't go through. stands last on the row, in the failure voice, with Retry at its end, as Invites' Revoke reads AND NEVER the snackbar carries the failure

WHEN tap Retry on the session's row -> the same revoke is asked again AND Revoke's wait reads Revoking… once 200ms pass without an answer

WHEN tap Sign out everywhere else -> every session row but this one goes AND the snackbar reads Signed out everywhere else. AND this device stays signed in AND NEVER a dialog asks

WHEN tap Sign out everywhere else GIVEN the reader is offline -> every session row stays AND That didn't go through. stands last on settings.sessions.elsewhere, in the failure voice, with Retry at its end in the place of Sign out everywhere else, as a session's Revoke reads AND NEVER the snackbar carries the failure (jakob 2026-12-11; jakob 2026-12-15)

ALWAYS the Password row reads Changed and the age of the last change

ALWAYS the Handle row reads the reader's handle

ALWAYS the Email row reads the address the account has

ALWAYS the Email row reads Change pending under the address the account still has GIVEN an email change has a side still owed

WHEN tap Email GIVEN no email change is in flight -> the change request opens

WHEN tap Email GIVEN the reader is an applicant whose address is not verified yet -> the applicant's own address change opens AND NEVER the member's two-sided change request opens

WHEN tap Email GIVEN the reader is an applicant whose address is not verified yet and an email change is pending -> the applicant's own address change opens AND NEVER the change's confirmation opens

ALWAYS the Email row reads the address alone, with no Change pending, GIVEN an email change ran out before both sides landed

WHEN tap Email GIVEN an email change ran out before both sides landed -> the change request opens again

WHEN tap Email GIVEN an email change has a side still owed -> the change's confirmation opens on the side still owed AND NEVER a second request opens

ALWAYS the What's new row reads the version running here

WHEN tap Watch the intro again -> the intro opens from its first card

WHEN tap Report a problem GIVEN words were kept from a visit left with Back -> the report opens with those words in its field

WHEN tap Report a problem GIVEN no words were kept -> the report opens with its field empty

WHEN tap Contact -> the reader's own mail opens addressed to contact@cogra.me, the address Report a problem writes to as well (jakob 2026-12-21, O-M4) AND NEVER the report opens

WHEN tap Privacy Policy -> the Privacy Policy page opens, its back arrow reading Back to settings (jakob 2026-12-04, q5)

WHEN tap Terms -> the Terms page opens, its back arrow reading Back to settings

ALWAYS the don't-remember switch's line reads Your key, your draft, any kept picks and what you've seen are cleared from this browser when you sign out. on the web

ALWAYS the don't-remember switch's line reads Your key, your draft, any kept picks and what you've seen are cleared from this app when you sign out. on android

ALWAYS settings.backup.footnote reads Your key signs everything you publish and lives only in this browser. Your recovery code is the only way back. on the web and Your key signs everything you publish and lives only in this app. Your recovery code is the only way back. on android GIVEN a recovery code exists

ALWAYS settings.backup.footnote reads Your key signs everything you publish and lives only in this browser. Until you make a recovery code, it can't be brought back. on the web and Your key signs everything you publish and lives only in this app. Until you make a recovery code, it can't be brought back. on android GIVEN no recovery code exists

ALWAYS settings.clearing.footnote reads Clear CoGra's data here and the key is erased with it — without your recovery code, your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. on the web and Clear the app's data, or uninstall it without keeping the data, and the key is erased with it — without your recovery code, your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. on android GIVEN a recovery code exists

ALWAYS settings.clearing.footnote reads Clear CoGra's data here and the key is erased with it — your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. on the web and Clear the app's data, or uninstall it without keeping the data, and the key is erased with it — your account is gone for good. Your draft, any kept picks and the choices kept on this device go too, and you're signed out. on android GIVEN no recovery code exists

ALWAYS settings.clearing.footnote opens on the key and says the account is gone for good before it names anything else that goes

ALWAYS settings.clearing ends on settings.clearing.erase, reading Erase everything from this browser on the web and Erase everything from this app on android, quiet like Sign out and in no error colour

WHEN tap settings.clearing.erase -> the dialog Erase everything from this browser? opens over settings AND NEVER anything is erased before an answer

ALWAYS settings.clearing.install leads settings.clearing, reading Add CoGra to your home screen, one line and a chevron GIVEN the browser can install the web app and it is not running installed

ALWAYS settings.clearing.install is absent GIVEN the web app runs installed from the home screen, or the browser can neither ask to install it nor install it by hand

ALWAYS settings.clearing.install is absent on android

WHEN tap settings.clearing.install GIVEN the browser can ask to install the web app (Android Chrome) -> the browser's own install prompt opens AND NEVER a dialog of ours opens

WHEN tap settings.clearing.install GIVEN the browser installs by hand and never asks (iOS Safari) -> the dialog Add CoGra to your home screen opens over settings

WHEN tap Manage space on the phone's own storage screen for CoGra on android -> settings opens with settings.clearing in view AND NEVER anything is cleared

WHEN uninstalling CoGra on android -> the phone's own uninstall dialog offers to keep the app's data

WHEN tap Don't remember this account on this device -> the switch flips AND NEVER a dialog asks AND NEVER the reader is signed out

WHEN the device lock the switch asks for is refused GIVEN tap Don't remember this account on this device turned it on -> the switch goes back AND its row's second line reads Limit reached for now. Try again in a little while. in the failure voice, in its line's place while the refusal stands AND NEVER Retry appears AND NEVER the snackbar carries the refusal

ALWAYS the login form carries the same Don't remember this account on this device

WHEN tap Sign out GIVEN the don't-remember switch is off -> the session ends AND the sign-in screen opens with the account still offered AND the key stays on this device AND NEVER a dialog asks

WHEN tap Sign out GIVEN the don't-remember switch is on and this device holds no key -> the session ends AND the draft, any picks kept pending and the seen list's copy are cleared from this device AND the sign-in screen opens AND NEVER a dialog asks (jakob 2026-12-09, point 4)

WHEN tap Sign out GIVEN the don't-remember switch is on and this device holds a backed key -> the dialog Sign out and clear this browser? opens over settings, at every such sign-out AND NEVER the session ends before an answer AND NEVER anything is cleared before an answer (jakob 2026-12-09)

WHEN tap Sign out GIVEN the don't-remember switch is on and this device holds the only copy of an unbacked key -> the dialog Sign out without a backup? opens over settings AND NEVER the session ends before an answer AND NEVER anything is cleared before an answer

WHEN the sign-out has not answered 200ms after the press -> Sign out reads Signing out… in its own place AND NEVER a spinner appears

ALWAYS the deletion group carries no footnote

ALWAYS the Delete account row's state reads User.deletionPath, the one value the server computes, and never the application's fields

ALWAYS User.deletionPath reads LOCKED GIVEN the applicant's Registration was sent and has not landed

ALWAYS User.deletionPath reads IMMEDIATE GIVEN the applicant's Registration was never sent, whether or not an approval funded the address

WHEN tap Delete account GIVEN User.deletionPath reads IMMEDIATE or BY_LINK and no deletion is in its grace -> the deletion's request screen opens AND NEVER anything is deleted from the row

ALWAYS Delete account wears the locked look, visibly inactive at the disabled opacity and still tappable GIVEN User.deletionPath reads LOCKED

WHEN tap Delete account GIVEN User.deletionPath reads LOCKED -> the snackbar reads You can delete your account once your registration lands. AND NEVER the deletion's request screen opens AND NEVER anything is deleted

ALWAYS a handle change closed on while in flight carries its wait and its answer on settings.credentials.handle, the old handle standing as its value until the change is taken

WHEN tap settings.credentials.handle GIVEN its second line reads Changing handle… -> NEVER the form opens

ALWAYS settings.credentials.handle reads That didn't go through. with Retry in its trailing slot GIVEN a handle change was closed on and did not go through — a handle change's retry needs nothing typed again, unlike the password and email rows, whose tap reopens the form (jakob 2026-11-12)

ALWAYS settings.backup.kept is gone GIVEN the kept picks' batch was closed on and still signs, or was closed on and did not go through, its failure then standing as one row on DidntSign

ALWAYS settings.credentials.password reads That didn't go through. in the failure voice in its second line, with no Retry, GIVEN a password change was closed on after its press and did not go through

ALWAYS settings.credentials.email reads That didn't go through. in the failure voice under the address the account still has, with no Retry, GIVEN an email change's request, its confirm or an applicant's change was closed on after its press and did not go through

ALWAYS settings.credentials.password reads Changing password… in its second line, the row refusing a second open, GIVEN a password change was closed on after its press and has not answered

ALWAYS settings.credentials.email reads Changing email… in its second line, the row refusing a second open, GIVEN an email change's request or an applicant's change was closed on after its press and has not answered

ALWAYS settings.credentials.email reads Confirming the code… in its second line, the row refusing a second open, GIVEN an email change's confirm was closed on after its press and has not answered

WHEN tap settings.credentials.password GIVEN its second line reads That didn't go through. -> the password change opens AND the line leaves the row AND the form stands at rest AND a refusal about one field, as a wrong current password, stands beside that field in the form's own field-error line

WHEN tap settings.credentials.email GIVEN its second line reads That didn't go through. -> the form that failed opens again AND the line leaves the row AND the form stands at rest AND a refusal about one field, as a wrong current password, stands beside that field in the form's own field-error line

ALWAYS the frozen screen's Sign out runs as Sign out here runs, and the legal-hold screen's Sign out ends the session and clears nothing from this device, whatever the don't-remember switch says, with no dialog, as AccountFrozenHold.md has it (jakob 2026-12-07, Zk5; jakob 2026-12-08, Zk7)

WHEN tap Terms GIVEN the reader is a member or an applicant who has not accepted the Terms version CoGra announced -> the Terms page opens with Accept at the end of its text AND its back arrow reads Back to settings (jakob 2026-12-21, T2, G2)

ALWAYS the Sessions group carries no footnote, a signed-out device being refused at its next request (jakob 2026-12-22)

WHEN tap Imprint -> the Imprint page opens AND its back arrow reads Back to settings (jakob 2026-12-22)
