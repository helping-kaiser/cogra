# ApplicantLanding · `spec:design:behavior-applicant-landing`

ALWAYS the landing card stands GIVEN the application is approved and the account has not landed

ALWAYS the landing card is titled Approved — your registration is landing

ALWAYS the landing card is its title alone and carries no control GIVEN the key is on this device

ALWAYS the landing card reads Your key was made on another device — open CoGra there, or restore the key to land here. and carries Restore the key GIVEN the key is on another device

ALWAYS the landing card has no way to put it away

ALWAYS the band reads Browsing from @mira's view. naming the issuer of the reader's invite link

WHEN the app opens GIVEN the application is approved and the key is on this device -> the device signs the registration's handshake AND NEVER the reader is asked to act

WHEN this device refuses to sign what the server sent for the handshake -> feed.application keeps its title AND feed.application.fault stands last on the card, reading That didn't go through. with Retry at its end, in the ink the card's register scopes AND NEVER the line names the server or the registration as machinery

WHEN tap the Retry of feed.application.fault -> the registration's handshake is tried again

WHEN the account lands, its registration and the approving vouch both confirmed -> the landing card flips live to the vouch card where the reader stands AND NEVER the feed reloads AND NEVER a tap is needed

WHEN tap Restore the key GIVEN the key is on another device -> the restore opens

WHEN tap Restore the key GIVEN the key is on another device and the browser cannot hold a key -> KeyCeremonyUnsupported opens in the restore's place AND NEVER the recovery code is typed

WHEN the restore brings the key here -> the landing card is its title alone, Restore the key gone from it, AND the registration lands from this device

WHEN tap New post on the bar -> the snackbar reads You can post once you're in. AND NEVER the wizard opens

WHEN tap a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER the pad blooms

WHEN press-and-hold a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER anything is signed or staged

ALWAYS feed.bottomBar.composeSlot wears the locked look, visibly inactive at the disabled opacity and still tappable

ALWAYS every feed.card.actionRow.stance.anchor wears the locked look, visibly inactive at the disabled opacity and still tappable

WHEN tap Profile on the bar -> the applicant's own profile opens
