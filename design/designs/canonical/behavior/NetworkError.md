# NetworkError · `spec:design:behavior-network-error`

ALWAYS a refused or failed act's words follow the answer and its shape follows the host

ALWAYS no answer at all reads That didn't send. Try again., an answered refusal reads That didn't go through. Try again., and a signed act answered on a target's row reads That didn't sign., save on a card, where both answers read alike

ALWAYS a refusal the signer on the device makes itself, with no server answer at all, reads as an answered refusal, That didn't go through. Try again.

ALWAYS a request that gets no answer within a set time counts as no answer reaching the device and reads in that answer's lines, the time being the build's own, save the seal's signing, which waits on its own answer and is never timed out (SealSigning.md) (jakob 2026-12-09, H10)

ALWAYS a signing surface has three states after its commit: it did not work, an answered refusal or no answer before the approval left, read in the lines above with Retry and the content free to change; still working, read in the commit's wait and the slow line with nothing free to change; and no word back on the approval, read as Can't reach the server — this may or may not have gone through. with Retry and nothing free to change

WHEN the approval gets no word back -> the line Can't reach the server — this may or may not have gone through. takes the commit's place AND an outlined Retry stands under it AND Close stands under Retry AND the header's X is named Close

ALWAYS the seal stays locked exactly as it is while it signs, Back reading Close and the fact rows not opening, GIVEN the approval got no word back

WHEN press Retry GIVEN the approval got no word back -> the server is asked what became of the attempt before anything is signed AND NEVER a second act is signed

WHEN the server answers that the attempt was taken GIVEN Retry asked it after no word back -> the seal finishes as taken, as a signing that goes through finishes

WHEN the server answers that the attempt was not taken GIVEN Retry asked it after no word back -> the same signing is asked again AND past 200ms the commit's slot reads the original commit's in-flight label

WHEN press Close GIVEN the approval got no word back -> the seal closes AND the act stands as a row on DidntSign in the same words, its Retry asking the server first AND the feed's head carries its door card AND NEVER the act is cancelled

ALWAYS a pad, a dialog and an edit screen read no word back by their own fault shapes, the line in their fault's place, Retry in their commit's, and their way out reading Close

WHEN the signing gets no answer at all -> the line That didn't send. Try again. takes the commit's place AND an outlined Retry stands under it AND Back stands under Retry

ALWAYS the fault line is in the failure voice, the error colour, and announced as an alert

ALWAYS every row of the acts card and every fact row reads back exactly what the author was about to sign GIVEN the fault stands

ALWAYS the fault is added at the foot and never replaces the seal with an error screen

ALWAYS nothing the author chose is lost GIVEN the fault stands

WHEN the server answers INTERNAL or FORBIDDEN -> the line That didn't go through. Try again. takes the commit's place AND an outlined Retry stands under it AND NEVER the line says the server can't be reached

WHEN the server answers SIGNATURE_INVALID -> the line That didn't go through. Try again. takes the commit's place AND an outlined Retry stands under it

WHEN the server answers BAD_INPUT naming no field -> the line That didn't go through. Try again. takes the commit's place AND an outlined Retry stands under it

WHEN the server answers EMAIL_NOT_VERIFIED -> the line Verify your email first — the link is in your inbox. takes the commit's place AND an outlined Retry stands under it

WHEN the server answers UNAUTHENTICATED or REFRESH_TOKEN_INVALID mid-session -> the sign-in screen opens with You've been signed out. under its heading AND the draft and any kept picks stay on this device

WHEN press Retry -> the same signing is asked again AND past 200ms the commit's slot reads the original commit's in-flight label AND Back reads Close again

ALWAYS Retry is the only re-send: the seal never asks again by itself, and its signing is never timed out

WHEN press Retry GIVEN the signing goes through this time -> the post's own detail view opens wearing Still settling, or the stream holding its one clip for a clip at least as tall as it is wide (Reel.md) AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a and 2b)

WHEN press Retry GIVEN still no answer reaches the seal -> the fault stays in place

WHEN press Retry GIVEN the write rule refuses -> the notice You've reached the signing limit takes the commit's place AND nothing is staged AND the draft is kept

WHEN press Retry GIVEN a cited post never landed -> that citation's row reads This post didn't land, so it can't be cited. followed by Remove it

WHEN press Retry GIVEN any other staged act is refused -> the notice This shouldn't have happened takes the commit's place with Try again, Report a problem and Discard the post

WHEN press Back -> the details stage comes back, one stage behind

WHEN an edit's signing fails while the edit stands open -> the line in its answer's words takes Sign the edit's place AND an outlined Retry stands under it AND the acts count stays above the line AND NEVER a Back stands under Retry, the header's arrow and X being the edit's way back

WHEN a pad's Set gets no answer -> the pad stays open at the pick AND the line That didn't send. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN a pad's Set is answered with a refusal -> the pad stays open at the pick AND the line That didn't go through. Try again. stands above the commit row AND an outlined Retry takes Set's slot

WHEN a dialog's or a small sheet's commitment gets no answer -> it stays up with its pair AND the line That didn't send. Try again. stands in it AND the commitment reads Retry

WHEN a dialog's or a small sheet's commitment is answered with a refusal -> it stays up with its pair AND the line That didn't go through. Try again. stands in it AND the commitment reads Retry

WHEN an act on a card does not go through, whether no answer came or a refusal -> the line That didn't go through. stands last on the card with Retry at its end AND the card stays AND NEVER it replaces the line of another act that failed on the same card, the two standing one under the other, each with its own Retry (jakob 2026-12-08)

WHEN a form's submit gets no answer -> every field keeps what was typed AND the fault line stands on the form

WHEN a press-and-hold gets no answer -> the face stays where it was AND the target's row reads That didn't sign. followed by Retry, save on the stream, where the error snackbar says it (Reel.md)

ALWAYS a failure is never carried on the snackbar, save on a surface with no calm place of its own for a line, today the stream and the window Show sensitive content? whose Always show does not turn the switch on, where it rides the error snackbar (Reel.md, ReelMenu.md, ShowSensitiveConfirm.md; jakob 2026-12-09; jakob 2026-12-21, O-V3)

WHEN the attempt read back after a fault finds part of the batch landed and the rest not -> the acts card stays AND each landed row reads Landed in its count's slot, in the quiet register AND the total counts only the rest, as 2 things, signed together AND the commit reads Sign 2 things, signing only the rest AND the way out reads Close AND NEVER a landed part is signed again

WHEN press Close GIVEN part of the batch landed -> the seal closes AND the rest stands as one row on DidntSign

ALWAYS the How signing works dialog keeps its sentence that the parts land together or none does GIVEN part of a batch landed

WHEN a signing surface is left by any way out GIVEN no signing it asked is still under way or without word back -> what was staged for it is let go AND the draft stays as it is AND NEVER what the reader left is signed without a new press of its commit (jakob 2026-12-24, the implementation session's question 103)

WHEN a signing is found expired GIVEN the post's seal, the reply's seal, the post's edit or the comment's edit stands open over it -> the line That didn't go through. Try again. stands with Retry, as for an answered refusal AND Retry signs afresh (jakob 2026-12-28, answers 142, X18)

WHEN the general attempt limit stops a signing on any of its legs, the read before the prepare, the prepare or the approval, GIVEN it was asked on a seal, the post's edit or the comment's edit -> the line Limit reached for now. Try again in a little while. stands above the commit AND the commit stays under its own label AND the draft or the edit is kept AND NEVER an outlined Retry stands AND NEVER anything is signed (jakob 2026-12-28, answers 142, X19)

ALWAYS every place that reads That didn't send. Try again. says instead You're offline. Check your connection and try again., and every place that reads That didn't sign. with an inline Retry says instead You're offline., GIVEN the device itself knows it has no network and nothing left it, there being no network at the press or a signing's first step having failed before its approval left (jakob 2026-12-28, answers 142, O)

ALWAYS what stands under the offline line is what stands under the no-answer line in the same place, the same Retry or submit, the content free to change, nothing locked and Back reading Back (jakob 2026-12-28, answers 142, O)

ALWAYS Can't reach the server — this may or may not have gone through. stays, and the offline line never stands in its place, GIVEN the approval may have left the device (jakob 2026-12-28, answers 142, O)

ALWAYS the no-answer line stands as it reads GIVEN the device cannot tell that it is offline (jakob 2026-12-28, answers 142, O)

ALWAYS a read's Can't reach the server — … line and a card's, a row's or a band's That didn't go through. keep their words GIVEN the device is offline (jakob 2026-12-28, answers 142, O)

WHEN a part of what one press confirmed cannot go out, an upload that failed or a part refused before the sending -> nothing of it is sent AND the reader reads why it failed and has a way to fix it AND NEVER a part of a signed bundle goes out without the rest (jakob 2026-12-30, answers 149, 9)
