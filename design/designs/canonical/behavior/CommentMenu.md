# CommentMenu · `spec:design:behavior-comment-menu`

ALWAYS the comment's menu opens stacked over the thread GIVEN it was opened in the thread, its wash between the two sheets and the thread's top still in view

ALWAYS the comment's menu opens unstacked over its host GIVEN it was opened from a comment's ⋮ in a list, the profile's Comments tab, History or Saved, as the feed's post menu rises over the feed

ALWAYS the comment's menu reads Save or Unsave, then Cite in a new post, then Hide with the comment's author's handle, then postDetail.menuSheet.citedBy, then Opinions on this, then License terms, then postDetail.menuSheet.report at the sheet tail

ALWAYS the comment's menu carries Hide on someone else's comment only, a removed one included, and never on the reader's own

WHEN tap postDetail.menuSheet.hide GIVEN the menu was opened in the thread -> the menu closes AND the hidden person's comments leave the thread at once, each with every reply under it, nothing marking where they stood (jakob 2026-12-04, H1, H2, H4) AND postDetail.snackbar reads @ada is hidden. with Undo AND NEVER a confirm step appears

WHEN tap Hide with the comment's author's handle GIVEN the menu was opened from a comment's ⋮ in a list -> the menu closes AND the host answers as after a hide from a post's menu there AND the snackbar reads @ada is hidden. with Undo AND NEVER a confirm step appears

WHEN tap Hide with the comment's author's handle GIVEN the hide does not go through -> the hide reverts AND the target's row says so with Retry

ALWAYS the hide row reads Unhide with the comment's author's handle GIVEN the author is already hidden, wherever their comment still stands — a thread opened on purpose at their comment or into the branch under it, Saved, a profile's Comments tab, and History until its next load — and keeps its one name whatever it reads

WHEN tap Unhide with the comment's author's handle -> the menu closes AND the reader stays where the menu was opened AND the author is unhidden AND the snackbar reads @ada is unhidden. with Undo AND NEVER a confirm step appears

WHEN tap Unhide with the comment's author's handle GIVEN the unhide does not go through -> the unhide reverts AND the target's row says That didn't go through. with Retry

ALWAYS the comment's menu's first row reads Unsave GIVEN the comment is kept

WHEN tap Save -> the comment is kept in the one Saved list beside posts and people AND the menu closes AND the snackbar reads Saved.

WHEN tap Save GIVEN the save does not go through -> the save reverts AND the target's row says so with Retry

WHEN tap Unsave -> the menu closes AND postDetail.snackbar reads Removed from Saved. with Undo on postDetail.snackbar.action

WHEN tap Cite in a new post -> the post wizard opens as New post opens it, fresh at its first stage or, with a draft kept on this device, under the draft card, whose Continue takes what rides along into the draft AND the comment rides along unseen until the details stage

WHEN an applicant taps Cite in a new post on a comment's menu, on any host -> the menu closes AND the snackbar reads You can post once you're in. AND NEVER the wizard opens

WHEN tap Opinions on this -> the menu closes AND the comment's opinions sheet comes up over the surface the menu was opened on, the thread or the host

WHEN tap postDetail.menuSheet.citedBy -> the menu closes AND what cites the comment comes up over the surface the menu was opened on, the thread or the host

ALWAYS Opinions on this and postDetail.menuSheet.citedBy stand in the comment's menu whatever their counts

WHEN tap License terms -> the menu closes AND the comment's terms come up in a sheet over the surface the menu was opened on, the thread or the host

WHEN tap postDetail.menuSheet.report -> the menu closes AND postDetail.reportSheet rises stacked over the thread, its postDetail.reportSheet.title reading Report this comment? AND NEVER anything is sent yet

WHEN tap Report GIVEN the menu was opened from a comment's ⋮ in a list -> the menu closes AND the report confirm rises over the host, its title reading Report this comment? AND NEVER anything is sent yet

WHEN a guest taps Save, Cite in a new post, Hide or Report on a comment's menu, on any host -> the guest gate opens AND NEVER postDetail.menuSheet.citedBy, Opinions on this or License terms raise it, a reading being open to a guest

WHEN tap the scrim, swipe the menu down, press system Back or press Escape -> the menu closes AND the surface it was opened on stands beneath it as it was

WHEN tap postDetail.snackbar.action GIVEN it is the Undo of a hide made in the thread -> the person is unhidden AND their comments and every reply under them come back to their places in the thread (jakob 2026-12-04, H4)
