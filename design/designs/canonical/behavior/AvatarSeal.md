# AvatarSeal · `spec:design:behavior-avatar-seal`

ALWAYS the seal reads back the new picture as one acts-card row, Picture, A new profile picture, counted as 1 picture

ALWAYS the acts card's total reads 1 thing, signed

ALWAYS the acts card carries no all-or-nothing line

ALWAYS the line Every change to your profile is signed in your name and stays in your public record. stands under the acts card

WHEN tap the "?" -> the dialog Changing your picture opens

WHEN the seal opens GIVEN the new picture's upload is still running -> the gate line reads Uploading 0 of 1 — signing waits for the picture. over the foot AND Sign the change stays enabled AND a press waits for the upload, then signs

WHEN the new picture's upload fails while the seal waits on it -> the gate line reads One picture didn't upload. Signing waits for it. followed by Retry AND Sign the change is disabled AND NEVER Remove it stands on the seal

WHEN the server refuses the new picture's upload while the seal waits on it -> the gate line reads One picture didn't upload. alone in the error ink AND NEVER Signing waits for it. stands beside it AND NEVER Retry stands AND Sign the change is disabled AND Back is the way out, to the crop

ALWAYS the gate line's fact One picture didn't upload. wears the error ink and Signing waits for it. the quiet voice

WHEN an upload fails GIVEN Sign the change was pressed while the upload ran -> the held press drops AND Sign the change reads Sign the change again AND Back reads Back again AND NEVER anything is signed

WHEN press Retry on the gate line -> the upload starts again AND the gate line returns to its running reading AND Sign the change is enabled again AND NEVER signing proceeds until Sign the change is pressed again

WHEN Sign the change is pressed -> Sign the change refuses a second press until the signing answers AND NEVER Sign the change dims

WHEN the signing has not answered 200ms after the press -> Sign the change reads Signing the change… AND NEVER a spinner appears

WHEN the signing answers within 200ms of the press -> NEVER Sign the change reads Signing the change…

WHEN the back arrow, Back or the X is pressed GIVEN Sign the change was pressed and has not answered -> the seal closes AND the change goes on AND NEVER the change is cancelled

ALWAYS Back reads Close and the X is named Close GIVEN Sign the change was pressed and has not answered

WHEN the signing has not answered 5s after the press -> the subline under the total reads Still signing — the network is slow right now. AND NEVER a progress indicator appears

WHEN the signing is taken -> the profile shows the change, met at its top (jakob 2026-12-09) AND the new picture shows at once everywhere the reader appears AND the snackbar reads Signed — your profile shows it now, still settling. AND NEVER a list moves or reloads for it

WHEN the signing does not go through GIVEN no answer reached the seal -> the fault line and Retry take the place of Sign the change AND everything above the foot stays as it was

WHEN the signing is refused by the write rule -> the notice You've reached the signing limit takes the place of Sign the change, over Only so much can be signed in a short time. Nothing was signed. AND Not now stands under the notice AND NEVER Retry appears AND NEVER the notice takes the error colour AND NEVER the notice promises a kept draft

ALWAYS the write-rule notice carries its own ? beside the header's ?, as every seal's notice does

WHEN tap the write-rule notice's ? -> the dialog Why signing waits opens, its second paragraph the pad's reading for a seal that keeps no draft, Nothing was signed. Try again in a little while.

WHEN tap the write-rule notice's Not now -> the seal comes back as it stood before the press AND nothing is signed

WHEN the signing does not go through GIVEN the server answers INTERNAL, FORBIDDEN, SIGNATURE_INVALID or a BAD_INPUT naming no field -> the line That didn't go through. Try again. takes the place of Sign the change AND an outlined Retry stands under it AND everything above the foot stays as it was

WHEN the signer on the device refuses the change itself, with no server answer at all -> the line That didn't go through. Try again. takes the place of Sign the change AND an outlined Retry stands under it, as for an answered refusal

WHEN the signing is refused GIVEN the refusal names a part of the change the crop should have stopped -> the notice This shouldn't have happened takes the place of Sign the change with Try again, Report a problem and Not now, as SealFaultBug draws it AND nothing is signed

WHEN tap the bug notice's Not now -> the crop returns with the picture as it was AND NEVER anything is signed

WHEN Sign the change is pressed GIVEN the signing key is not on this device -> the key-absent notice and Restore the key take the place of Sign the change AND Not now stands under the notice AND nothing is signed AND NEVER the notice takes the error colour AND NEVER Keep the draft, restore later appears

WHEN tap the key-absent notice's Not now -> the seal comes back as it stood before the press AND nothing is kept or signed

WHEN the key is restored GIVEN the restore began at this seal's key-absent notice -> the profile the change was begun from stands again AND NEVER the seal stands again (jakob 2026-12-16, point 9)

WHEN press the header back arrow GIVEN Sign the change was not pressed -> the picture's crop comes back, one stage behind

WHEN press Back GIVEN Sign the change was not pressed -> the picture's crop comes back, one stage behind

WHEN press the header X GIVEN Sign the change was not pressed -> the flow is left AND nothing is signed

WHEN the reader leaves the flow, or Next is pressed again on the crop, GIVEN the new picture's upload still runs and Sign the change was not pressed -> that upload is aborted AND NEVER Back from the seal to the crop aborts it AND NEVER Restore the key on the key-absent notice aborts it (jakob 2026-12-22, seam 748, seam 751)

WHEN press Sign the change -> Back reads Close in its place from the press itself AND the header X is named Close AND NEVER Close dims

WHEN press Close, the header back arrow, the header X or the system's Back GIVEN Sign the change was pressed and has not answered -> the seal closes AND the change goes on AND NEVER the act is cancelled

WHEN the change has not answered GIVEN the seal was closed while it signed -> the reader's own profile stands as it was AND the line under its head reads Signing… in the pending marker's quiet register

WHEN the signing does not go through GIVEN the seal was closed while it signed -> the line under the head goes AND the profile's head stands as it was AND the change stands as a row on DidntSign AND the feed's head carries its door card AND NEVER the snackbar carries the failure

WHEN the signing is refused by the write rule or for any other reason GIVEN the seal was closed while it signed -> the line under the head goes AND the profile's head stands as it was AND the change stands as a row on DidntSign, as any failure does AND NEVER a line reads Signing limit reached for now. under the head

WHEN the server refuses the picture GIVEN the seal was closed while it uploaded -> the line under the head goes AND the profile's head stands as it was AND the change's row on DidntSign reads One picture didn't upload. with no Retry AND NEVER anything is signed

ALWAYS a change refused because the last one is still in flight never reads as the bug notice: one profile or picture change is in flight at a time

ALWAYS the key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep the draft, restore later, GIVEN the account can never sign again

ALWAYS the gate line reads Limit reached for now. Signing waits for it. followed by Retry, in the place of One picture didn't upload. Signing waits for it., GIVEN the server refused the upload with RATE_LIMITED past the client's bounded re-sends, waiting helping where an immediate retry does not (jakob 2026-12-16, point 25, in its short form)

WHEN the server refuses the change's preparation because the last profile or picture change is still in flight GIVEN Sign the change was pressed while the new picture's upload ran -> the picture's crop comes back held as AvatarCrop has it while the last change has not landed, avatarCrop.next inert under avatarCrop.settling.line reading Your last change is still settling. AND NEVER the bug notice answers AND NEVER anything is signed (jakob 2026-12-17)

WHEN the server refuses the change's preparation by the write rule GIVEN Sign the change was pressed while the new picture's upload ran -> the notice You've reached the signing limit takes the place of Sign the change, as for any press AND NEVER the picture's crop comes back for it (jakob 2026-12-17)

WHEN the server stops the picture's upload with RATE_LIMITED past the client's bounded re-sends GIVEN the seal was closed while it uploaded -> the line under the head goes AND the profile's head stands as it was AND the change's row on DidntSign reads Limit reached for now. with Retry, as DidntSign has it AND NEVER anything is signed (jakob 2026-12-17)

WHEN the staged change expires before its signing is taken -> the seal closes AND the feed card Your profile change didn't land stands, as ComposeExpired rules for an act that is not a post, AND NEVER the bug notice answers AND NEVER the change stands as a row on DidntSign (a reading of jakob 2026-12-04, question 14, by the profile edit's twin; round 88, seam 711)

WHEN the staged change expires before its signing is taken GIVEN the seal was closed while it signed -> the line under the head goes AND the profile's head stands as it was AND the feed card Your profile change didn't land stands AND NEVER the change stands as a row on DidntSign (a reading of jakob 2026-12-04, question 14, by the profile edit's twin; round 88, seam 711)

ALWAYS the picture's seal reads no word back on its approval by the seal's shape, as NetworkError.md has it for every seal (jakob 2026-12-28, answers 142, X20)

ALWAYS the key notice's no-backup sentence reads This account has no backup, so the key can't be brought here yet. Make a recovery code on the device that holds it, then restore it here. and never says Until then, anything you sign waits as pending. GIVEN the account has no backup (jakob 2026-12-28, answers 142, E)
