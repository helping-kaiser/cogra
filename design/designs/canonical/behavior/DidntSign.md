# DidntSign · `spec:design:behavior-didnt-sign`

ALWAYS a signed act whose surface was closed while it signed, and that did not go through, stands as one didntSign.unsigned row on this page and nowhere else, its wait having stood where the act lands

ALWAYS didntSign.unsigned rows stand newest first

ALWAYS a row reads what the act was about in didntSign.unsigned.name and its kind and age in didntSign.unsigned.kind, the kind one of Post, Comment, Edit, Opinion, Walk-back, Vouch or Profile change, the age in the house's ladder, save the kept picks' row, which reads its age alone (jakob 2026-12-11, C1)

ALWAYS a row's age counts from the press of its act, so it never moves when a Retry fails again (jakob 2026-12-11, C1)

ALWAYS an opinion signed with no side reads Opinion as its kind (jakob 2026-12-11)

ALWAYS the kept picks' failed batch stands as one row, its name 4 kept picks, 1 kept pick in the singular (jakob 2026-12-11), its second line its age alone, as 3h, its didntSign.unsigned.retry signing the whole batch again

ALWAYS a walk-back that did not sign stands as a row of its own kind, Walk-back, named for the target of the opinion it walks back, as Walk-back · 5m, its didntSign.unsigned.retry signing the walk-back (jakob 2026-12-11, C1)

ALWAYS the rest of a batch that landed in part stands as one row, named for what the batch was about and reading its kind (jakob 2026-12-11), its didntSign.unsigned.retry signing only the rest, and never a part that landed

ALWAYS a failure while its surface is still open keeps its own line on that surface and never becomes a row here

ALWAYS a press-and-hold that did not sign keeps its line on the target's row and never becomes a row here, save a hold on the stream whose error snackbar left unanswered (Reel.md)

ALWAYS a hold on the stream whose error snackbar left unanswered stands as one didntSign.unsigned row, an opinion's, named for the hold's target, didntSign.unsigned.state reading That didn't sign. or, after no word back, Can't reach the server — this may or may not have gone through. (jakob 2026-12-04, question 4; jakob 2026-12-09, 2026-12-10)

ALWAYS the write rule's refusal of a hold on the stream and a removal on the stream that did not go through never become a row here (jakob 2026-12-09)

WHEN tap didntSign.unsigned.retry GIVEN the row is a hold on the stream that got no word back -> the server is asked what became of the hold first AND the row leaves once the hold proves taken AND the same hold is signed again once it proves not taken AND NEVER a second hold is signed

ALWAYS a signed act that expired unlanded keeps its did-not-land card on the feed and never becomes a row here

ALWAYS a row stands about an hour from the press of its act, as a prepared act lives, whether or not anything of it reached the server, and then turns into its act's did-not-land card on the feed (ComposeExpired), a post's and a profile change's (jakob 2026-12-11) as a comment's, an edit's, an opinion's, a vouch's, a walk-back's and the kept picks' batch's (jakob 2026-12-11, backlog 398)

WHEN tap didntSign.unsigned.retry GIVEN the act did not work, an answered refusal or no answer before its approval left, so nothing of it can have been taken -> the act is signed again by the same signing, and by a fresh one only when nothing of the first try is alive on the server (jakob 2026-12-11) AND NEVER anything else is signed

WHEN the row's signing has not answered 200ms after didntSign.unsigned.retry -> didntSign.unsigned.state reads Signing… in the pending marker's quiet register AND didntSign.unsigned.retry goes until it answers

WHEN the row's signing is taken -> the row leaves this page AND the act wears its ordinary wait where it lands AND the snackbar confirms as the act's own landing does AND NEVER a snackbar of the page's own is shown

WHEN the row's signing does not go through again GIVEN it is known not to have gone through, refused by the server or failed before its approval left the device -> the row stays AND didntSign.unsigned.state reads That didn't sign. in the failure voice AND didntSign.unsigned.retry stands at the row's end again AND NEVER the snackbar carries the failure

WHEN the row's signing gets no word back on its approval after didntSign.unsigned.retry -> the row stays AND didntSign.unsigned.state reads Can't reach the server — this may or may not have gone through., as every approval with no word back reads here AND didntSign.unsigned.retry stands at the row's end again AND NEVER didntSign.unsigned.state reads That didn't sign.

WHEN tap a post's didntSign.unsigned row outside its Retry -> the post's draft opens at its seal AND the row stays until its signing is taken

ALWAYS a post's row reads A citation or tag was refused. Open it to see. in didntSign.unsigned.state in the failure voice and carries no didntSign.unsigned.retry GIVEN its signing was refused for a staged citation or tag after its seal was closed (jakob 2026-12-11, A3)

WHEN tap a post's didntSign.unsigned row GIVEN its signing was refused for a staged citation or tag -> the post's draft opens at its seal with the refusal standing as the seal draws it, a refused citation's line under its value (SealFaultRow) or the notice This shouldn't have happened for any other refused act (SealFaultBug) AND the row stays until the post's signing is taken

ALWAYS a reply's and an edit's row opens nothing, didntSign.unsigned.retry being their way back, save a row that Retry cannot help, which carries didntSign.unsigned.edit and opens the edit or the reply again (jakob 2026-12-28, answers 142, M)

ALWAYS a row's act keeps its words and pictures on this device, locked with the key, for as long as the row stands and no longer, GIVEN the act keeps no draft (jakob 2026-12-11)

ALWAYS the profile change's row reads One picture didn't upload. in didntSign.unsigned.state and carries no didntSign.unsigned.retry GIVEN the server refused a picture after its seal was closed

WHEN tap the profile change's didntSign.unsigned row GIVEN its picture was refused -> Edit profile opens AND the row leaves at the next profile change

ALWAYS every profile change's row leaves at the next profile change, whatever it reads, on both clients (jakob 2026-12-15), the next change meaning the press of its signing, never its landing, and a row that leaves that way turns into no did-not-land card (jakob 2026-12-16, point 24)

WHEN tap didntSign.unsigned.retry GIVEN the pick did not sign because its dialog was never asked -> the pad opens at the pick on its target where that thing lives, a post's detail, a person's profile, a tag's page or a comment in its thread, landed on, by the doors the profile's activity uses (Profile) (jakob 2026-12-11), with the dialog it owes over it AND NEVER the pick is signed without the dialog

ALWAYS didntSign.unsigned.state reads Can't reach the server — this may or may not have gone through. GIVEN the act's approval got no word back, before or after its surface closed (jakob 2026-12-11)

WHEN tap didntSign.unsigned.retry GIVEN the row's approval got no word back -> the server is asked what became of the attempt before anything is signed AND the row leaves as taken if it was taken AND NEVER a second act is signed

WHEN the server cannot be reached to ask what became of the attempt GIVEN the row's approval left the device and got no word back, the question asked at the close or as the first step of didntSign.unsigned.retry -> didntSign.unsigned.state reads Can't reach the server — this may or may not have gone through. AND didntSign.unsigned.retry stands at the row's end AND NEVER anything is signed AND NEVER didntSign.unsigned.state reads That didn't sign. (jakob 2026-12-16, point 23)

ALWAYS no control gives a row up, save didntSign.unsigned.drop, Drop it, on a row whose approval never left (jakob 2026-12-28, answers 143); a row leaves when its act is taken, when it turns into its act's did-not-land card (jakob 2026-12-11), when a profile change's row meets the next profile change (jakob 2026-12-15), or when its key is erased or cleared from this device, and it is sealed with the key under Sign out, keep them locked (jakob 2026-12-09), as the did-not-land card a row has turned into is

WHEN the last row leaves -> didntSign.empty reads Nothing here yet. AND the header's back arrow is the way out

WHEN press the header back -> the page closes to where it was opened from AND NEVER a row is signed AND NEVER a row is dropped

ALWAYS the door to this page is the feed head's card, standing as long as a row is here

WHEN tap a kept pick's anchor GIVEN the kept picks' batch stands as a didntSign.unsigned row -> the kept picks' review opens, the review and the row standing side by side, AND whichever of the review's seal and the row's didntSign.unsigned.retry lands first takes the other with it, the row leaving this page or the review emptying AND NEVER the anchor leads to this page (jakob 2026-12-16, point 26)

ALWAYS a row reads Limit reached for now. in didntSign.unsigned.state and carries didntSign.unsigned.retry, in the place where a refused upload's row reads One picture didn't upload. with no didntSign.unsigned.retry, GIVEN the server stopped an upload of its act with RATE_LIMITED past the client's bounded re-sends after its seal was closed, a post's or any other act's (jakob 2026-12-17)

ALWAYS a comment edit's row reads the edit's first words in didntSign.unsigned.name beside the comment glyph, and its kind and age in didntSign.unsigned.kind, as Edit · 5m (jakob 2026-12-28, answers 142, X13)

WHEN the signing of the next edit of the same thing is pressed -> the older edit's didntSign.unsigned row leaves, whatever it reads AND NEVER it turns into a did-not-land card (jakob 2026-12-28, answers 142, X23)

ALWAYS didntSign.unsigned.drop, Drop it, stands beside didntSign.unsigned.retry, which keeps the row's end, on an opinion's, a walk-back's and a vouch's row GIVEN the act was signed once on this device and its approval never left (jakob 2026-12-28, answers 143)

ALWAYS didntSign.unsigned.drop stands on no row whose approval got no word back, the act being perhaps taken (jakob 2026-12-28, answers 143)

WHEN tap didntSign.unsigned.drop -> the act is dropped AND the row leaves AND it turns into no did-not-land card AND NEVER a snackbar or a dialog answers (jakob 2026-12-28, answers 143)

ALWAYS didntSign.unsigned.edit, Edit, stands in the place and the shape of didntSign.unsigned.retry, and never a Retry beside it, on an edit's or a reply's row GIVEN its surface was closed while it signed and signing it again cannot change the answer: the server refused a picture of it, a tag or a citation of it was refused, or the count the signing prepared differs from the count pressed on (jakob 2026-12-28, M)

ALWAYS didntSign.unsigned.state reads, in the failure voice, the line the open surface would have read GIVEN didntSign.unsigned.edit stands on the row: One picture didn't upload. for a refused picture, That video didn't upload. for a refused clip, This tag didn't land. for a refused tag, This post didn't land, so it can't be cited. for a refused citation, This shouldn't have happened for any other refused act, and The count changed while you were editing — check it, then sign again. for an edit's changed count (jakob 2026-12-28, M)

WHEN tap didntSign.unsigned.edit on an edit's row -> the post's edit or the comment's edit opens again with its changes kept AND the refusal stands as the open edit draws it (EditCompose, CommentEdit) AND the row stays until the edit's signing is taken AND NEVER anything is signed by the tap (jakob 2026-12-28, M)

WHEN tap didntSign.unsigned.edit on a reply's row -> the reply opens again with its words, pictures, tags and citations kept AND the refusal stands as the open reply draws it AND the row stays until the reply's signing is taken AND NEVER anything is signed by the tap (jakob 2026-12-28, M)

ALWAYS an edit's or a reply's row opens by didntSign.unsigned.edit alone, its body opening nothing, and stands about an hour from the press of its act and then turns into its did-not-land card, as any row does, GIVEN didntSign.unsigned.edit stands on it
