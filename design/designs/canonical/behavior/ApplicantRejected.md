# ApplicantRejected · `spec:design:behavior-applicant-rejected`

ALWAYS the closed application's card stands GIVEN the application was closed and no member has taken the reader up since

ALWAYS the closed application's card has no way to put it away

ALWAYS the card is titled by the member who closed the application, @kel closed your application

ALWAYS the ask link stands whole on the card with its label Ask someone you know to vouch for you and its caption Send it to anyone who is already in. It does not expire.

ALWAYS the account reads, ranks and browses exactly as before the close

ALWAYS the band names the issuer of the reader's invite link and reads Browsing from @kel's view — your own starts when someone vouches you in.

WHEN the application is closed -> NEVER the feed re-ranks AND NEVER the band changes its account

WHEN the application is closed while the reader is on the shell -> the card flips in place to the closed application's card where the reader stands

WHEN tap Copy your ask link -> the ask link lands on the clipboard AND the snackbar reads Link copied, save on Android 13 and later, where the system's own confirmation answers alone

WHEN tap New post on the bar -> the snackbar reads You can post once you're in. AND NEVER the wizard opens

WHEN tap a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER the pad blooms

WHEN press-and-hold a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER anything is signed or staged

ALWAYS feed.bottomBar.composeSlot wears the locked look, visibly inactive at the disabled opacity and still tappable

ALWAYS every feed.card.actionRow.stance.anchor wears the locked look, visibly inactive at the disabled opacity and still tappable

WHEN tap the closed application's notification -> this shell opens at the card where the ask link stands

WHEN tap Profile on the bar -> the applicant's own profile opens

WHEN a member takes the application up through the ask link -> the card flips to the landing card AND the band's line reads Browsing from @kel's view. AND the band still names @kel
