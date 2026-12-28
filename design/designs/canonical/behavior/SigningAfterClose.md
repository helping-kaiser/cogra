# SigningAfterClose · `spec:design:behavior-signing-after-close`

ALWAYS a signed act whose surface was closed while it signed shows its wait where it lands, and its failure as a row on DidntSign with the door card at the feed's head, never on the snackbar

WHEN a seal, the reply's seal or an edit is closed GIVEN its commit was pressed -> the surface leaves AND the act goes on AND NEVER the act is cancelled

WHEN the post's signing has not answered GIVEN its seal was closed -> the feed's head reads Signing and publishing… above the first card in the pending marker's quiet register AND NEVER a card stands for the post before its signature is taken

WHEN the post's signing is taken GIVEN its seal was closed -> the line goes AND the post's card stands at the feed's head wearing Still settling AND the snackbar reads Signed — it's in the thread now, still settling. AND NEVER the card standing whole there counts as a seeing AND NEVER the post joins History by it AND NEVER the post stands under feed.seenSeparator by it (jakob 2026-12-16, point 8)

WHEN the post's signing does not go through GIVEN its seal was closed -> the line goes AND the draft stays on this device AND the post stands as a row on DidntSign AND the feed's head carries the door card AND NEVER the snackbar carries the failure

WHEN press New post GIVEN the post's signing did not go through -> the draft card leads the screen AND Continue resumes the draft at its seal

WHEN the reply's signing has not answered GIVEN its seal was closed -> the branch it answers opens AND on the parent it answers the line Signing comment… stands in the pending marker's quiet register AND NEVER a card stands for the reply before its signature is taken

WHEN the reply's signing is taken GIVEN its seal was closed -> the line goes AND the reply settles on its parent wearing Still settling

WHEN the reply's signing does not go through GIVEN its seal was closed -> the line goes AND the parent stands as it was AND the reply stands as a row on DidntSign AND the feed's head carries the door card AND NEVER the snackbar carries the failure

WHEN the edit's signing has not answered GIVEN the edit was closed -> the edited card stands as it was AND the line under it reads Signing… in the pending marker's quiet register

WHEN the edit's signing is taken GIVEN the edit was closed -> the card shows the edit AND the line goes AND the card wears Still settling

WHEN the edit's signing does not go through GIVEN the edit was closed -> the line goes AND the card stands as it was AND the edit stands as a row on DidntSign AND the feed's head carries the door card AND NEVER the snackbar carries the failure

WHEN tap Retry on the act's row on DidntSign -> the same signing is asked again, or a fresh one only when nothing of the first try is alive on the server (jakob 2026-12-11) AND NEVER anything else is signed

WHEN the act's signing is taken GIVEN Retry on its row on DidntSign asked it -> the row leaves AND the act wears its ordinary wait where it lands

ALWAYS the wait line is announced as a status

ALWAYS a wait line of this pattern stands until its act answers, and never fades on a timer

WHEN the signing is refused for a staged citation or tag GIVEN the surface was closed -> the post stands as a row on DidntSign with no Retry, reading A citation or tag was refused. Open it to see. AND the post's draft keeps the refusal, shown at its seal when the row opens it (jakob 2026-12-11, A3)

WHEN the app opens again GIVEN it was closed while a signing was in flight -> the server is asked once what became of the signing AND NEVER the device sends it again by itself, the row's Retry on DidntSign being the only re-send (jakob 2026-12-11)

WHEN the server answers that the signing was taken GIVEN the app asked it on opening again -> nothing shows but the act where it lands

WHEN the server answers that the act expired unlanded GIVEN the app asked it on opening again -> the act, whatever its kind, stands as its did-not-land card on the feed (ComposeExpired) (jakob 2026-12-28, answers 142, X22)

WHEN the server's answer is that the approval left with no word back, or the server cannot be reached, GIVEN the app asked it on opening again -> the act stands as a row on DidntSign reading Can't reach the server — this may or may not have gone through. AND the feed's head carries the door card

WHEN the server answers anything else, an act that never reached the server included, GIVEN the app asked it on opening again -> the act stands as a row on DidntSign as any failure does AND the feed's head carries the door card

WHEN a profile or picture change's signing has not answered GIVEN its seal was closed -> the reader's own profile stands as it was AND the line under its head reads Signing… in the pending marker's quiet register

WHEN a profile or picture change's signing is taken GIVEN its seal was closed -> the line goes AND the head shows the change AND the snackbar confirms as the seal's landing does

WHEN a profile or picture change's signing does not go through GIVEN its seal was closed -> the line goes AND the head stands as it was AND the change stands as a row on DidntSign AND the feed's head carries the door card AND NEVER the snackbar carries the failure

WHEN a profile or picture change is refused by the write rule or for any other reason GIVEN its seal was closed -> the line goes AND the head stands as it was AND the change stands as a row on DidntSign, as any failure does AND NEVER a line reads Signing limit reached for now. under the head

WHEN the server refuses a picture of the change GIVEN its seal was closed -> the line goes AND the head stands as it was AND the change's row on DidntSign reads One picture didn't upload. with no Retry

ALWAYS a reply or an edit keeps no draft, and after its failure the Retry on its row is the way back, or, where Retry cannot help, the row's Edit, which opens the edit or the reply again (jakob 2026-12-28, answers 142, M)

ALWAYS a failure while its surface still stands open keeps that surface's own line and never becomes a row on DidntSign

WHEN the server stops an upload of the change with RATE_LIMITED past the client's bounded re-sends GIVEN its seal was closed -> the line goes AND the head stands as it was AND the change's row on DidntSign reads Limit reached for now. with Retry, as DidntSign has it AND NEVER anything is signed (jakob 2026-12-17)

WHEN the edit's signing has not answered GIVEN the edit was begun from reel.menuSheet and closed -> Signing… is spoken as a status over the stream AND NEVER a line is drawn for the wait (jakob 2026-12-28, answers 142, X24)

WHEN the edit's signing is taken GIVEN the edit was begun from reel.menuSheet and closed -> reel.rail.score stands in its settling face (jakob 2026-12-28, answers 142, X24)

WHEN the edit's signing does not go through GIVEN the edit was begun from reel.menuSheet and closed -> the edit stands as a row on DidntSign AND the feed's head carries the door card AND NEVER the snackbar carries the failure (jakob 2026-12-28, answers 142, X24)
