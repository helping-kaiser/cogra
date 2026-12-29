# ProfileComments · `spec:design:behavior-profile-comments`

ALWAYS profile.comments lists the person's comments, each a profile.comments.commentCard in reach of its thread

ALWAYS profile.comments lists a comment the person signed that is still settling at the head of the list, above every landed one, the settling comments newest signed first among themselves, its card wearing Still settling, as the thread's landed reply does, and it takes its place in the list's order when it lands

ALWAYS profile.comments.commentCard leads with profile.comments.commentCard.target, the pointer to what it answers

ALWAYS profile.comments.commentCard carries profile.comments.commentCard.tagsLine, its tags as profile.comments.commentCard.tagsLine.tag and its count as profile.comments.commentCard.tagsLine.counts, as a comment carries it in the feed

WHEN tap profile.comments.commentCard.tagsLine.counts -> the comment's tags-and-references sheet rises over the profile, as a feed card's count opens it

ALWAYS the tags-and-references sheet profile.comments.commentCard raises is postDetail.refsSheet, the sheet drawn once, one path wherever it is raised

ALWAYS profile.comments.commentCard.target reads On with the post's author's handle and removed post, as On @sol's removed post, and never the post's title GIVEN the post it answers was removed

ALWAYS profile.comments.commentCard.target reads On with the post's title and Deleted account in the handle's place GIVEN the post it answers is a deleted account's and still there

ALWAYS profile.comments.commentCard.target reads On a deleted account's removed post GIVEN the post it answers was a deleted account's and its content went with the account

ALWAYS a removed comment keeps its place in the list, profile.comments.commentCard.removalMark.line reading Removed by its author where its words were, and nothing more under it

ALWAYS a removed comment keeps profile.comments.commentCard.authorChip, its time and profile.comments.commentCard.target, and keeps profile.comments.commentCard.menu, the reader's comment menu whole — Save or Unsave, Cite in a new post, Hide with the comment's author's handle, Cited by, Opinions on this, License terms, then Report at the sheet tail — GIVEN the comment is someone else's

ALWAYS profile.comments.empty below profile.tabRow reads Nothing here yet., the line alone save profile.comments.refreshFault above it after a failed pull (jakob 2026-12-08), GIVEN the person has written no comment

WHEN the tab's first page has not arrived 200ms after it was asked for -> profile.comments.loading stands in the list's place, reading Loading… AND NEVER profile.comments.empty stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the tab's first page does not arrive -> profile.comments.moreFault stands where the list would stand, reading Can't reach the server — comments can't load right now., then profile.comments.moreFault.retry as an inline action, Couldn't load more being a failed next page's line alone AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN the first page has not arrived 200ms after profile.comments.moreFault.retry is tapped -> Loading… stands in the row's place AND NEVER a spinner appears

WHEN the retried first page arrives -> its cards stand below profile.tabRow AND profile.comments.moreFault goes

WHEN the next page has not arrived 200ms after it was asked for -> Loading… stands where the next page will take its place AND NEVER a spinner appears

WHEN the next page does not arrive -> profile.comments.moreFault, Couldn't load more with profile.comments.moreFault.retry, stands where the next page would have AND NEVER the line takes the error colour

WHEN the pull's refresh does not arrive GIVEN comments stand on screen -> profile.comments.refreshFault stands above the first of them, reading Can't reach the server — this profile can't load right now. with profile.comments.refreshFault.retry AND the comments on screen stay readable and live under it, as the failed refresh under profile.tabRow.everythingTab leaves its acts (jakob 2026-12-07, point 9 (a))

WHEN the pull's refresh does not arrive GIVEN the tab holds no comment -> profile.comments.refreshFault stands above profile.comments.empty, reading Can't reach the server — this profile can't load right now. with profile.comments.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.comments.refreshFault.retry -> the profile refreshes again AND profile.comments.refreshFault goes once the refresh arrives

ALWAYS profile.comments.commentCard.removalMark.when reads the removal's own moment under the mark, in the one age vocabulary, never the comment's age, GIVEN the comment was removed

ALWAYS the header block above profile.tabRow stands unchanged in every tab view, and only the list below profile.tabRow changes

ALWAYS the ⋮ closes the actions row and holds the whole profile menu, as the profile's own page does

ALWAYS the header bar carries the way back alone, titled with the person's handle

WHEN tap profile.tabRow.postsTab -> the person's posts stand below profile.tabRow AND the header above stays as it was

WHEN tap profile.tabRow.everythingTab -> the person's chronicle stands below profile.tabRow AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> NEVER anything changes

WHEN tap profile.comments.commentCard.authorChip on one of the person's own comments -> NEVER anything changes

WHEN profile.comments.commentCard.target is tapped GIVEN it names a post -> the post it answers opens AND its back arrow reads Back to the profile

WHEN profile.comments.commentCard.target is tapped GIVEN it names a comment -> the post's comment section opens scrolled to the comment it names

WHEN tap Reply on a comment -> the thread the comment lives in opens scrolled to that comment

ALWAYS a profile.comments.commentCard carries no view-replies line

WHEN profile.comments.commentCard is tapped outside profile.comments.commentCard.target and its own controls -> the post's comment section opens scrolled to that comment

ALWAYS every profile.comments.commentCard.actionRow.reply wears the locked look, at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN tap profile.comments.commentCard.actionRow.reply GIVEN the reader is an applicant -> profile.snackbar reads You can comment once you're in. AND NEVER the thread's composer opens

WHEN tap a comment's ⋮ GIVEN the comment is the reader's own -> the own comment's menu opens

WHEN tap a comment's ⋮ GIVEN the comment is someone else's -> the comment's menu opens

WHEN tap the ⋮ in the actions row -> the profile's menu opens over the page

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap Message -> the chats coming-soon screen opens

WHEN a guest taps Message -> the guest gate opens

WHEN a guest taps the profile's stance anchor -> the guest gate opens

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed from the feed in any of its states, Back to the post from a post's author, opinions or references, Back to the comments from the comments sheet, Back to the stream from the stream, Back to Notifications from Notifications, Back to Saved from Saved, Back to History from History, Back to the opinions from a profile's opinions list, Back to the profile from a card on another's profile, Back to your profile from a card on the reader's own, Back to the search from Explore mid-query, Back to Invites from the people you let in on Invites and Back to with the tag's name from a tag's page

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the profile was entered with no history behind it

WHEN pull down GIVEN the comments view stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

ALWAYS profile.bottomBar keeps lit the slot of the root the profile was opened from, profile.bottomBar.feedSlot from the feed

ALWAYS profile.comments.commentCard.removalMark.line reads Removed under the platform's rules with the removal's date under it in profile.comments.commentCard.removalMark.when, the card otherwise as an author's removal draws it, GIVEN the comment was removed under the platform's rules, by a passed proposal or by CoGra

ALWAYS profile.comments.commentCard.removalMark.line reads Removed with the removal's date under it in profile.comments.commentCard.removalMark.when and no second line, the card otherwise as an author's removal draws it, GIVEN the app cannot tell who removed the comment (jakob 2026-12-28, answers 142, B)
