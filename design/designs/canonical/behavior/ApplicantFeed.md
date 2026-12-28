# ApplicantFeed · `spec:design:behavior-applicant-feed`

ALWAYS feed.didntSign stands under the applicant's own cards, the last of the head cards, as on the member's feed, GIVEN the Didn't sign page holds at least one of the applicant's acts

ALWAYS the registration's own handshake keeps its landing card and never becomes a row on DidntSign

WHEN tap feed.didntSign.review -> DidntSign opens

ALWAYS the feed reads from the view of the issuer of the invite link the applicant registered through

ALWAYS the band reads Browsing from @mira's view. naming that issuer

ALWAYS the band reads Browsing from a deleted account's view. GIVEN the issuer's account was deleted

ALWAYS the application rides the feed as task cards above the posts

ALWAYS the feed's own lines, its wait, its faults and its empty line, stand below the applicant's cards and feed.didntSign, in the posts' place, as on the member's feed

ALWAYS feed.empty reads Nothing here yet., the line alone, GIVEN the feed's first page holds nothing and the seen tail admits no row

ALWAYS the application's first read draws no wait of its own: the feed's own wait is the screen's one wait, and the cards stand when their read answers

WHEN the application's read is answered with a fault -> feed.applicationFault stands in the cards' place, reading That didn't go through. with feed.applicationFault.retry ending the line AND NEVER the line takes the error colour

WHEN tap feed.applicationFault.retry -> the application is read again AND the cards stand in the fault's place once it answers

ALWAYS the application says nothing of its own GIVEN the reader is offline: the feed's fault line says it once

ALWAYS feed.verifyCard stands GIVEN the email is not verified yet

ALWAYS feed.keyCard stands GIVEN no key is attached to the application yet

ALWAYS feed.keyCard.title reads Create your key GIVEN the applicant has no key yet

ALWAYS feed.keyCard.body reads Your application needs a key on this browser before @mira can approve it. on the web and Your application needs a key in this app before @mira can approve it. in the app GIVEN the applicant has no key yet

ALWAYS feed.keyCard.title reads Attach your key GIVEN the applicant's own key is on this device and not attached

ALWAYS feed.keyCard.body reads Your key is on this browser. It hasn't reached your application yet. on the web and Your key is in this app. It hasn't reached your application yet. in the app GIVEN the applicant's own key is on this device and not attached

ALWAYS either owed step can be done first, and the other's card stands until it is

ALWAYS feed.verifyCard and feed.keyCard carry no way to put them away

ALWAYS feed.verifyCard prints the address the link was sent to, beside feed.verifyCard.wrongAddress

ALWAYS the line An account left unverified for seven days is removed — joining again then starts over. stands on feed.verifyCard and on no other surface

ALWAYS no figure counts down the seven days on any surface

WHEN the email is verified -> feed.verifyCard leaves AND the cards still owed stay

WHEN the key is attached -> feed.keyCard leaves AND the cards still owed stay

WHEN the applicant's own key, on this device and not yet attached, fails to attach -> feed.keyCard reads Attach your key AND feed.keyCard.attachFault reads That didn't go through. with Retry at its end in the place of Create my key, in the card's own ink AND NEVER the line takes the error colour AND NEVER a fresh key is offered in its place AND NEVER the key is said to belong to another account

WHEN tap the Retry of feed.keyCard.attachFault -> the same key is attached again AND feed.keyCard leaves once it is attached

WHEN the last owed step is done -> the waiting card takes the task cards' place

WHEN tap Resend the link -> the verification mail goes out again AND feed.verifyCard stays AND the snackbar reads Sent — the link is on its way to noor@fieldmail.org. with the address the card prints

WHEN tap Resend the link GIVEN the reader is offline -> feed.verifyCard stays AND feed.verifyCard.resendLine reads That didn't go through., last on feed.verifyCard with feed.verifyCard.resendLine.retry at its end in the place of Resend the link, in the card's own ink AND NEVER the line takes the error colour AND NEVER the snackbar carries the failure (jakob 2026-12-11; jakob 2026-12-15)

WHEN tap feed.verifyCard.wrongAddress -> the applicant's email change opens

WHEN tap Create my key -> the key ceremony opens

WHEN tap Create my key GIVEN a browser that cannot hold a key -> the ceremony says so before anything is minted

ALWAYS every stance face wears the hollow face, never the inviter's stance, the feed's walk alone borrowing the inviter's vantage (stance-control, *Only a nobody borrows stances*)

WHEN tap a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER the pad blooms

WHEN press-and-hold a stance face -> the snackbar reads You can give your opinion once you're in. AND NEVER anything is signed or staged

WHEN tap New post on the bar -> the snackbar reads You can post once you're in. AND NEVER the wizard opens

ALWAYS feed.bottomBar.composeSlot wears the locked look, visibly inactive at the disabled opacity and still tappable

ALWAYS every feed.card.actionRow.stance.anchor wears the locked look, visibly inactive at the disabled opacity and still tappable

WHEN tap Profile on the bar -> the applicant's own profile opens

WHEN the reader first enters this feed GIVEN the intro's seen flag is unset -> the intro opens over the feed at its first card

ALWAYS the newer-version snackbar announces on this feed as on the member's, once per release on a cold open

WHEN the resend has not answered 200ms after feed.verifyCard.resendLine.retry -> feed.verifyCard.resendLine reads Resending the link… in the quiet voice, as a didntSign.unsigned row's Retry waits, AND feed.verifyCard.resendLine.retry goes until it answers AND NEVER a spinner appears (jakob 2026-12-16, point 18)

WHEN tap feed.verifyCard.resendLine.retry -> the verification mail is asked again AND it answers as Resend the link does, the snackbar naming the address once it lands

WHEN tap Resend the link GIVEN the server answers RATE_LIMITED, the caller's own attempt limit spent -> feed.verifyCard stays AND the line Limit reached for now. Try again in a little while. stands above Resend the link AND Resend the link stays, as on VerifyExpired (jakob 2026-12-21, point n)

WHEN the application's read gets no answer GIVEN the feed's own read was answered -> feed.applicationFault stands in the cards' place, reading That didn't go through. with feed.applicationFault.retry ending the line, as for an answer with a fault AND NEVER the line takes the error colour (jakob 2026-12-03, question 64 (a))
