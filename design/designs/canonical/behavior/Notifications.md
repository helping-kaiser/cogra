# Notifications · `spec:design:behavior-notifications`

ALWAYS Notifications is one flat list, newest first, with no grouping

ALWAYS every row is one actor doing one thing at one moment, written as a sentence with the actor's handle as its subject, A deleted account in its place once the actor's account is gone, and CoGra the subject of CoGra's own rows (jakob 2026-12-04, T1; 2026-12-21, O-T1)

ALWAYS a row notifies only an act someone else made that reached something of the reader's, and nothing the reader did themselves, CoGra's rows for a changed Terms version and a changed Privacy Policy the one exception (jakob 2026-12-04, T1; 2026-12-21, O-T1)

ALWAYS an opinion on the reader's content never notifies, and only an opinion on the reader's profile does

ALWAYS the rows read @ada commented on your post, @tobias replied to your comment, @sol gave an opinion on you, @mira mentioned you, @ada cited your post, @rafa is ready for your approval, @juno landed through your vouch, @mira approved your application, @kel closed your application and @sol walked back their opinion on you, one sentence per kind

ALWAYS a row's sentence opens A deleted account in the actor's place, the rest of the sentence as it stands, as A deleted account cited your post, and the empty disc stands in the picture's place, a face staying as it is, GIVEN the actor's account was since deleted

ALWAYS a mention's and a citation's second line reads in a deleted account's removed post, whoever removed it, its content going with the account or removed before GIVEN the post that carries it was removed and its author's account is gone today

ALWAYS an opinion on the reader's profile walked back to nothing notifies as its own row, @sol walked back their opinion on you, and the row the opinion left stands as it was

ALWAYS a comment's and a reply's row carries the words that arrived as its second line GIVEN that comment still stands

ALWAYS a comment's and a reply's second line reads the removal mark's first line by who removed it, Removed by its author, or Removed under the platform's rules where a passed proposal or CoGra removed it, GIVEN that comment was removed since

ALWAYS a mention's and a citation's row reads in with the title of the piece that carries it as its second line GIVEN a post carries it and still stands

ALWAYS a mention's and a citation's second line is the first words of the comment that carries it GIVEN a comment carries it and still stands

ALWAYS a citation's sentence reads cited your comment in place of cited your post GIVEN the thing of the reader's that was cited is a comment

ALWAYS a mention's and a citation's second line reads in, then the comment's author's handle, then 's removed comment, as in @tobias's removed comment, in a deleted account's removed comment once that account is gone, and never the comment's words, whoever removed it GIVEN the comment that carries it was removed

ALWAYS a mention's and a citation's second line reads in, then the post's author's handle, then 's removed post, as in @mira's removed post, and never the title, whoever removed it GIVEN the post that carries it was removed and its author's account still stands

ALWAYS the opinion row wears the opinion's face where a picture would go, with no digits in either reading mode, and carries no second line

ALWAYS the withdrawal row wears the walked-back face 🤷 where a picture would go, with no digits, and carries no second line

ALWAYS the ready-for-your-approval row wears the monogram from the applicant's handle, never a picture

ALWAYS a row not yet opened wears the unread dot on its trailing edge under its age, spoken as New

ALWAYS Notifications offers no mark-all control

ALWAYS the header collapses on the way down and returns on the way up

ALWAYS notifications.bottomBar keeps lit the slot of the root the bell was tapped on, notifications.bottomBar.feedSlot from the feed

WHEN Notifications opens -> the bell's dot clears AND every row not yet opened keeps its own dot

WHEN tap a row -> that row's dot clears

WHEN tap a comment's or a reply's row -> the thread opens landed on that comment

WHEN tap a mention's or a citation's row GIVEN a post carries it -> the post that carries it opens AND its back arrow reads Back to Notifications

WHEN tap a mention's or a citation's row GIVEN a comment carries it -> the thread opens landed on that comment

WHEN tap the opinion row -> the profile of the person who gave it opens AND its back arrow reads Back to Notifications

WHEN tap the withdrawal row -> the profile of the person who walked it back opens AND its back arrow reads Back to Notifications

WHEN tap a landed-through-your-vouch row -> the new member's profile opens AND its back arrow reads Back to Notifications

WHEN tap an application-approved row -> the approver's profile opens AND its back arrow reads Back to Notifications

WHEN tap a ready-for-your-approval row -> Invites opens on the application as it now stands AND NEVER a notice says it moved on

WHEN tap an application-closed row -> the applicant's own feed opens with the closed application's card

WHEN tap the back arrow -> the root the bell was tapped on comes back, in the state it was left

ALWAYS the back arrow reads Back to feed, Back to Explore, Back to Wallet or Back to your profile, by the root the bell was tapped on

WHEN the list is first read GIVEN nothing has loaded yet -> notifications.list.loading reads Loading… in the list's place AND NEVER a skeleton or a spinner appears

WHEN the first read gets no answer -> notifications.list.fault reads Can't reach the server — notifications can't load right now. over notifications.list.fault.retry, outlined, in the list's place AND NEVER the error dialog is raised

WHEN tap notifications.list.fault.retry -> the list is read again AND notifications.list.loading stands until it arrives

WHEN the next page does not arrive GIVEN rows stand -> the rows on screen stay AND notifications.list.moreFault reads Couldn't load more with notifications.list.moreFault.retry at its end, ending the list, in the list's quiet register AND NEVER the error colour

WHEN tap notifications.list.moreFault.retry -> the next page is asked again AND the rows on screen stay

ALWAYS a row whose actor the reader hides stays out of the list and never lights the bell, and comes back in its place once the reader unhides that person (jakob 2026-12-04, H; the notifications rule of the docs)

ALWAYS a mention of the reader by a person the reader hides makes no row, the mention still standing on the post or comment that carries it (jakob 2026-12-04)

ALWAYS CoGra's row for a changed Terms version reads CoGra updated the Terms. with Accept them by and the day the version applies as its second line, the date spelled day, month and year, as Accept them by 04.01.2027. (jakob 2026-12-04, T1; 2026-12-21, O-T1)

ALWAYS CoGra's row for a changed Privacy Policy reads CoGra updated the Privacy Policy. and carries no second line (jakob 2026-12-04, T1; 2026-12-21, O-T1)

ALWAYS CoGra's rows wear the CoGra mark where a picture would go, the brand's orange tile clipped round as a system account wears it, never a monogram (jakob 2026-11-23; 2026-12-21, O-T1)

ALWAYS CoGra's row for a changed Terms version arrives the day CoGra announces the version, 14 days before it applies, and in those days it is the only thing in the app that tells of the version, every door staying open (jakob 2026-12-04, T1; 2026-12-21, O-T4)

WHEN tap CoGra's row for a changed Terms version GIVEN the reader has not accepted that version -> the Terms page opens with Accept at the end of its text AND its back arrow reads Back to Notifications (jakob 2026-12-04, T2; 2026-12-21, O-T2, O-T4)

WHEN tap CoGra's row for a changed Privacy Policy -> the Privacy Policy page opens AND its back arrow reads Back to Notifications AND NEVER an accept step stands on it (jakob 2026-12-04, T1)

ALWAYS CoGra's row for a changed Terms version stays as it arrived, its second line Accept them by and the day included, after the reader accepts the version and after the day has passed (jakob 2026-12-21, T3)

WHEN tap CoGra's row for a changed Terms version GIVEN the reader has accepted that version -> the Terms page opens with no Accept at the end of its text AND its back arrow reads Back to Notifications (jakob 2026-12-21, T2, T3)

ALWAYS CoGra's rows for a changed Terms version and a changed Privacy Policy reach an applicant as they reach a member (jakob 2026-12-21, T6)
