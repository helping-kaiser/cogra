# ProfileCommentsOwn · `spec:design:behavior-profile-comments-own`

ALWAYS the reader's own profile's Comments view keeps the own profile's head as the profile's own page draws it, the band, the header with Edit profile and Invites, and profile.tabRow.commentsTab lit

ALWAYS profile.comments lists the reader's own comments, each a profile.comments.commentCard in reach of its thread

ALWAYS profile.comments lists a comment the reader signed that is still settling at the head of the list, above every landed one, the settling comments newest signed first among themselves, its card wearing Still settling, as the thread's landed reply does, and it takes its place in the list's order when it lands

ALWAYS a comment's ⋮ holds the own comment menu, Edit among its rows and no Report row, and the card carries no Edit button

WHEN tap the ⋮ on profile.comments.commentCard -> profile.menuSheet rises over the reader's own profile with the own comment menu's rows

ALWAYS a removed comment of the reader's own keeps its place in the list, profile.comments.commentCard.removalMark.line reading Removed by its author where its words were, with the removal's date, and nothing more under it, whatever the feed's filter holds, its ⋮ the own comment menu less Edit and Remove

WHEN profile.comments.commentCard.target is tapped GIVEN it names a post -> the post it answers opens AND its back arrow reads Back to your profile

WHEN profile.comments.commentCard.target is tapped GIVEN it names a comment -> the post's comment section opens scrolled to the comment it names

ALWAYS a profile.comments.commentCard carries no view-replies line

WHEN profile.comments.commentCard is tapped outside profile.comments.commentCard.target and its own controls -> the post's comment section opens scrolled to that comment

WHEN tap profile.tabRow.postsTab -> the reader's own posts stand below profile.tabRow AND the head above stays as it was

WHEN tap profile.tabRow.everythingTab -> the reader's own chronicle stands below profile.tabRow AND the head above stays as it was

WHEN tap profile.tabRow.commentsTab -> NEVER anything changes

ALWAYS profile.comments.empty below profile.tabRow reads Nothing here yet., the line alone save profile.comments.refreshFault above it after a failed pull (jakob 2026-12-08), GIVEN the reader has written no comment, an applicant's own tab as a member's

WHEN the tab's first page has not arrived 200ms after it was asked for -> profile.comments.loading stands in the list's place, reading Loading… AND NEVER profile.comments.empty stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the tab's first page does not arrive -> profile.comments.moreFault stands where the list would stand, reading Can't reach the server — comments can't load right now., then profile.comments.moreFault.retry as an inline action, Couldn't load more being a failed next page's line alone AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN the first page has not arrived 200ms after profile.comments.moreFault.retry is tapped -> Loading… stands in the row's place AND NEVER a spinner appears

WHEN the retried first page arrives -> its cards stand below profile.tabRow AND profile.comments.moreFault goes

WHEN the next page has not arrived 200ms after it was asked for -> Loading… stands where the next page will take its place AND NEVER a spinner appears

WHEN the next page does not arrive -> profile.comments.moreFault, Couldn't load more with profile.comments.moreFault.retry, stands where the next page would have AND NEVER the line takes the error colour

WHEN the pull's refresh does not arrive GIVEN comments stand on screen -> profile.comments.refreshFault stands above the first of them, reading Can't reach the server — this profile can't load right now. with profile.comments.refreshFault.retry AND the comments on screen stay readable and live under it, as the failed refresh under profile.tabRow.everythingTab leaves its acts (jakob 2026-12-07, point 9 (a))

WHEN the pull's refresh does not arrive GIVEN the tab holds no comment -> profile.comments.refreshFault stands above profile.comments.empty, reading Can't reach the server — this profile can't load right now. with profile.comments.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.comments.refreshFault.retry -> the profile refreshes again AND profile.comments.refreshFault goes once the refresh arrives

ALWAYS a comment of the reader's own removed under the platform's rules, by a passed proposal or by CoGra, keeps its place, profile.comments.commentCard.removalMark.line reading Removed under the platform's rules with the removal's date, its ⋮ your own removed comment's menu as after your own removal
