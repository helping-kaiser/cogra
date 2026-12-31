# ComposeSeal · `spec:design:behavior-compose-seal`

WHEN Sign and publish is pressed -> Sign and publish refuses a second press until the signing answers AND NEVER Sign and publish dims

WHEN the signing has not answered 200ms after the press -> Sign and publish reads Signing and publishing… AND NEVER a spinner appears

WHEN the signing answers within 200ms of the press -> NEVER Sign and publish reads Signing and publishing…

WHEN the back arrow, Back or the X is pressed GIVEN Sign and publish was pressed and has not answered -> the seal closes AND the post goes on, its wait and its answer at the feed's head as SigningAfterClose draws them AND NEVER the post is cancelled

ALWAYS Back reads Close and the X is named Close GIVEN Sign and publish was pressed and has not answered

WHEN the signing has not answered 5s after the press -> the subline under the total reads Still signing — the network is slow right now. AND NEVER a progress indicator appears

WHEN the app opens again GIVEN it was closed while a signing was in flight -> the server is asked once what became of the signing, as SigningAfterClose draws it AND NEVER the seal sends it again by itself

WHEN the signing does not go through GIVEN no answer reached the seal -> the fault line and Retry take the place of Sign and publish AND everything above the foot stays as it was

WHEN the signing is refused for one staged citation GIVEN the cited post never landed -> that citation's row reads This post didn't land, so it can't be cited. followed by Remove it AND Sign and publish stays AND NEVER Retry appears

WHEN the signing is refused for one staged tag GIVEN the tag never landed -> the Tags row reads back as before AND under its value the line This tag didn't land. stands in the failure voice followed by Remove it AND Sign and publish stays AND NEVER Retry appears AND NEVER a reason is given

WHEN the signing is refused for one staged act GIVEN the act's target landed -> the notice This shouldn't have happened takes the place of Sign and publish AND Try again, Report a problem and Discard the post stand with it AND everything above the foot stays as it was AND NEVER a line in the failure voice appears

WHEN the signing is refused by the write rule -> the notice You've reached the signing limit takes the place of Sign and publish AND Keep the draft, sign later stands under it AND everything above the foot stays as it was AND NEVER Retry appears AND NEVER the notice takes the error colour

WHEN Sign and publish is pressed GIVEN the signing key is not on this device -> the notice Your key isn't on this browser and Restore the key take the place of Sign and publish AND Keep the draft, restore later stands under it AND nothing is staged or signed AND NEVER the notice takes the error colour

WHEN the signing is taken -> the post's own detail view opens wearing Still settling, or the stream holding its one clip for a clip at least as tall as it is wide (Reel.md) AND the snackbar reads Signed — it's in the thread now, still settling. AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a and 2b)

ALWAYS the acts on the seal are signed together by one press of Sign and publish, and a batch that landed in part reads as NetworkError and SealFaultBug rule it (jakob 2026-12-28, G)

ALWAYS every act the signature commits is read back in the acts card, one row per kind with its count

ALWAYS the acts card's total reads the number of things signed together

ALWAYS the acts card carries no all-or-nothing line, the seal's "?" How signing works saying it

ALWAYS the References row reads the one staged citation by its name over its pair GIVEN one citation is staged

ALWAYS the References row reads N cited and a bare count of the citations GIVEN two or more citations are staged

WHEN tap the References row GIVEN two or more citations are staged -> the citations sheet opens over the seal

ALWAYS the Tags row reads the staged tags as chips GIVEN they fit the row

ALWAYS the Tags row reads N tags and a bare count of the tags GIVEN more tags are staged than the row holds

WHEN tap the Tags row GIVEN it reads N tags -> the tags sheet opens over the seal

ALWAYS the License row reads the author's default until the author changes it

ALWAYS the Your backing row reads one number, never a pair

ALWAYS the Your backing row reads +0.10 GIVEN the author has not adjusted it

WHEN tap Adjust on the Your backing row -> the one-axis pad opens over the seal at the row's pick AND NEVER a pad with a second axis opens

WHEN tap Set on the pad over the seal -> the pad closes AND the Your backing row reads the pick AND NEVER anything is signed before Sign and publish

ALWAYS the number on the Your backing row rides the post's own record, the one the Post row counts, and adds nothing to the acts card's total

WHEN the sensitive sheet closes on Done GIVEN its switch is on -> the Sensitive row reads Marked with Change

ALWAYS the Sensitive row offers no control that clears the mark

WHEN press the header back arrow GIVEN Sign and publish was not pressed -> the details stage comes back, one stage behind

WHEN press Back GIVEN Sign and publish was not pressed -> the details stage comes back, one stage behind

WHEN press the header X GIVEN Sign and publish was not pressed -> the whole flow is left for where the composer was opened from AND the draft is kept AND NEVER a dialog asks

WHEN press Sign and publish -> Back reads Close in its place from the press itself AND the header X is named Close AND NEVER Close dims

WHEN press Close, the header back arrow, the header X or the system's Back GIVEN Sign and publish was pressed and has not answered -> the seal closes AND the post goes on, its wait and its answer at the feed's head as SigningAfterClose draws them AND the draft stays on this device until the signature is taken AND NEVER the act is cancelled

ALWAYS the key notice says the standing card's own title and sentences, This account can't sign anymore over Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your password and remove what you posted — or delete the account., as ComposeKeyAbsent's key gone draws them, with no ? and no Restore the key, and never Keep the draft, restore later, GIVEN the account can never sign again

WHEN the server refuses a new post's staged tag for its name or for the cap on tags -> the notice This shouldn't have happened takes the place of Sign and publish, the picker never letting such a tag be staged (jakob 2026-12-28, answers 142, X9)
