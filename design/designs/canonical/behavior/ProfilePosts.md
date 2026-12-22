# ProfilePosts · `spec:design:behavior-profile-posts`

ALWAYS the posts view lists the person's posts as post cards, never as chronicle entries

ALWAYS the tags-and-references sheet profile.posts.card raises is postDetail.refsSheet, the sheet drawn once, one path wherever it is raised

ALWAYS the posts view is where another's profile lands, from any door, its states — empty, settling, loading, failed — the landing's own

ALWAYS the posts view lists a post the person signed that is still settling at the head of the list, above every landed one, the settling posts newest signed first among themselves, its card wearing Still settling and carrying no score, its score slot bare, as the feed's card does, and it takes its place in the list's order when it lands

ALWAYS a removed post keeps its place in the list as the feed's removed card, profile.posts.card.removalMark.line reading Removed by its author where its words and pictures were, with the removal's date, and nothing more under it, whatever the feed's filter holds

ALWAYS a post removed before it lands wears both marks, profile.posts.card.removalMark in the content's place and Still settling over profile.posts.card.actionRow, its score slot bare, at the head of the list among the settling posts, GIVEN the post is still settling

ALWAYS a removed post keeps profile.posts.card.authorChip, its stance, its score, its comments count, its share and profile.posts.card.menu, the reader's post menu whole — Save or Unsave, Cite in a new post, Hide with the author's handle, Cited by, Opinions on this, License terms, then Report at the sheet tail — GIVEN the post is someone else's

ALWAYS profile.identity.figures.posts counts every post the person published, a removed one and a still-settling one included, and never an edit, so the figure and the list agree

ALWAYS profile.posts.card.removalMark.when reads the removal's own moment under the mark, in the one age vocabulary, never the post's age, GIVEN the post was removed

ALWAYS profile.posts.empty below profile.tabRow reads Nothing here yet., the line alone save profile.posts.refreshFault above it after a failed pull (jakob 2026-12-08), GIVEN the person has published no post

WHEN the tab's first page has not arrived 200ms after it was asked for -> profile.posts.loading stands in the list's place, reading Loading… AND NEVER profile.posts.empty stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the tab's first page does not arrive -> profile.posts.moreFault stands where the list would stand, reading Can't reach the server — posts can't load right now., then profile.posts.moreFault.retry as an inline action, Couldn't load more being a failed next page's line alone AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN the first page has not arrived 200ms after profile.posts.moreFault.retry is tapped -> Loading… stands in the row's place AND NEVER a spinner appears

WHEN the retried first page arrives -> its cards stand below profile.tabRow AND profile.posts.moreFault goes

WHEN the next page has not arrived 200ms after it was asked for -> Loading… stands where the next page will take its place AND NEVER a spinner appears

WHEN the next page does not arrive -> profile.posts.moreFault, Couldn't load more with profile.posts.moreFault.retry, stands where the next page would have AND NEVER the line takes the error colour

WHEN the pull's refresh does not arrive GIVEN posts stand on screen -> profile.posts.refreshFault stands above the first of them, reading Can't reach the server — this profile can't load right now. with profile.posts.refreshFault.retry AND the posts on screen stay readable and live under it, as the failed refresh under profile.tabRow.everythingTab leaves its acts (jakob 2026-12-07, point 9 (a))

WHEN the pull's refresh does not arrive GIVEN the tab holds no post -> profile.posts.refreshFault stands above profile.posts.empty, reading Can't reach the server — this profile can't load right now. with profile.posts.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.posts.refreshFault.retry -> the profile refreshes again AND profile.posts.refreshFault goes once the refresh arrives

ALWAYS at most one clip plays in the posts view, by the feed's stage law

WHEN scroll settles at the posts view's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in the posts view's order

WHEN an overscroll bounce settles back at the posts view's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in the posts view's order

ALWAYS the header block above profile.tabRow stands unchanged in every tab view, and only the list below profile.tabRow changes

ALWAYS the ⋮ closes the actions row and holds the whole profile menu, as the profile's own page does

ALWAYS the header bar carries the way back alone, titled with the person's handle

WHEN tap profile.tabRow.commentsTab -> the person's comments stand below profile.tabRow AND the header above stays as it was

WHEN tap profile.tabRow.everythingTab -> the person's chronicle stands below profile.tabRow AND the header above stays as it was

WHEN tap profile.tabRow.postsTab -> NEVER anything changes

WHEN tap profile.posts.card.authorChip on one of the person's own cards -> NEVER anything changes

WHEN tap the ⋮ in the actions row -> the profile's menu opens over the page

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap Message -> the chats coming-soon screen opens

WHEN a guest taps Message -> the guest gate opens

WHEN a guest taps the profile's stance anchor -> the guest gate opens

ALWAYS a card's Feed score in the posts view is the figure the latest fetch of its post found — the reader's own last feed fetch, or its trace's fetch since — a dash only where that fetch found none

WHEN tap a card's Feed score GIVEN the profile is another's -> the score's trace opens AND its back arrow reads Back to the profile

WHEN tap a card's Feed score GIVEN the profile is the reader's own -> the score's trace opens AND its back arrow reads Back to your profile

WHEN tap a portrait or square clip on a card GIVEN the profile is another's -> the stream opens AND its back arrow reads Back to the profile

WHEN tap a portrait or square clip on a card GIVEN the profile is the reader's own -> the stream opens AND its back arrow reads Back to your profile

WHEN tap a card's media GIVEN it is not a portrait or square clip and the profile is another's -> the post's detail opens AND its back arrow reads Back to the profile

WHEN tap a card's media GIVEN it is not a portrait or square clip and the profile is the reader's own -> the post's detail opens AND its back arrow reads Back to your profile

WHEN tap the back arrow -> the reader returns to where they came from, in the state they left it AND the arrow's label names that origin

ALWAYS the back arrow reads Back to feed from the feed in any of its states, Back to the post from a post's author, opinions or references, Back to the comments from the comments sheet, Back to the stream from the stream, Back to Notifications from Notifications, Back to Saved from Saved, Back to History from History, Back to the opinions from a profile's opinions list, Back to the profile from a card on another's profile, Back to your profile from a card on the reader's own, Back to the search from Explore mid-query, Back to Invites from the people you let in on Invites and Back to with the tag's name from a tag's page

ALWAYS the back arrow reads Back to feed and leads to the feed GIVEN the profile was entered with no history behind it

WHEN pull down GIVEN the posts view stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

ALWAYS profile.bottomBar keeps lit the slot of the root the profile was opened from, profile.bottomBar.feedSlot from the feed

ALWAYS profile.posts.card.removalMark.line reads Removed under the platform's rules with the removal's date under it in profile.posts.card.removalMark.when, the card otherwise as an author's removal draws it, GIVEN the post was removed under the platform's rules, by a passed proposal or by CoGra
