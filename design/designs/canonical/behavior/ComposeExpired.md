# ComposeExpired · `spec:design:behavior-compose-expired`

WHEN a staged post expires unlanded -> the notice Your post didn't land arrives as a card in the feed AND the post has left every reader's view AND nothing was signed AND the draft is kept

WHEN press Open the draft -> compose opens with the draft card leading

ALWAYS Open the draft wears the locked look, at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN press Open the draft GIVEN the reader is an applicant -> the snackbar reads You can post once you're in. AND NEVER compose opens

WHEN press Dismiss -> the notice leaves the feed

WHEN a staged act that is not a post expires unlanded -> the notice arrives as a card in the feed titled for its family, Your opinion didn't land, Your comment didn't land, Your edit didn't land, Your tag didn't land, Your citation didn't land, Your vouch didn't land, Your walk-back didn't land, Your picks didn't land or Your profile change didn't land (the vouch's, the walk-back's and the picks' titles jakob 2026-12-16) AND its body names what the act was about, then reads couldn't finish settling. Nothing was signed. AND the act has left every reader's view

ALWAYS the notice for a staged act that is not a post carries Dismiss alone, never Open the draft

WHEN a didntSign.unsigned row of a comment, an edit, an opinion, a vouch, a walk-back or the kept picks' batch expires unlanded -> the row leaves DidntSign AND its act's notice arrives as a card in the feed titled for its family, as a post's and a profile change's row do (jakob 2026-12-11, backlog 398)

ALWAYS the did-not-land cards stand newest first, as the rows on DidntSign stand, GIVEN two or more stand at once (jakob 2026-12-04, question 13)

WHEN a staged post and a tag staged in its batch both expire unlanded -> only the notice Your post didn't land stands AND NEVER the notice Your tag didn't land stands for that tag (jakob 2026-12-04, question 15)

ALWAYS a did-not-land card stands under the account whose act it was, sealed with the rows on DidntSign under Sign out, keep them locked and standing on the feed again from that account's next sign-in on this device, erased or cleared with them, and never shown under another account (jakob 2026-12-17)

WHEN a staged edit of a comment expires unlanded -> feed.didntLand.body names the post the comment stands on, reading Your edit of your comment on "The long way home" couldn't finish settling. Nothing was signed. (jakob 2026-12-28, answers 142, J)

ALWAYS an untitled post's first line inside feed.didntLand.body's sentence is cut at a word, with … closing it, at about 60 characters (jakob 2026-12-28, answers 142, J)
