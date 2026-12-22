# ProfilePostsOwn · `spec:design:behavior-profile-posts-own`

ALWAYS the reader's own profile's Posts view is where the own profile lands, from any door, its states — empty, settling, loading, failed — the landing's own

ALWAYS the reader's own profile's Posts view keeps the own profile's head as the profile's own page draws it, the band, the header with Edit profile and Invites, and profile.tabRow.postsTab lit

ALWAYS profile.posts lists the reader's own posts, each card the feed's own, fully live

ALWAYS profile.posts lists a post the reader signed that is still settling at the head of the list, above every landed one, the settling posts newest signed first among themselves, its card wearing Still settling and carrying no score, its score slot bare, as the feed's card does, and it takes its place in the list's order when it lands

ALWAYS profile.identity.figures.posts counts every post the reader published, a removed one and a still-settling one included, and never an edit, so the figure and the list agree

ALWAYS the ⋮ on a card holds the own post menu, Edit among its rows, and carries no Hide and no Report row

WHEN tap the ⋮ on profile.posts.card -> profile.menuSheet rises over the reader's own profile with the own post menu's rows

ALWAYS a removed post of the reader's own keeps its place in the list as the feed's removed card, profile.posts.card.removalMark reading Removed by its author with the removal's date, whatever the feed's filter holds, its ⋮ your own post's menu less Edit, Mark as sensitive and Remove

ALWAYS a post of the reader's own removed before it lands wears both marks, profile.posts.card.removalMark in the content's place and Still settling over profile.posts.card.actionRow, its score slot bare, at the head of the list among the settling posts, its ⋮ your own removed post's menu, GIVEN the post is still settling

WHEN tap profile.tabRow.commentsTab -> the reader's own comments stand below profile.tabRow AND the head above stays as it was

WHEN tap profile.tabRow.everythingTab -> the reader's own chronicle stands below profile.tabRow AND the head above stays as it was

WHEN tap profile.tabRow.postsTab -> NEVER anything changes

WHEN tap Edit profile -> the profile edit opens

ALWAYS profile.posts.empty below profile.tabRow reads Nothing here yet., the line alone save profile.posts.refreshFault above it after a failed pull (jakob 2026-12-08), GIVEN the reader has published no post, an applicant's own tab as a member's

WHEN the tab's first page has not arrived 200ms after it was asked for -> profile.posts.loading stands in the list's place, reading Loading… AND NEVER profile.posts.empty stands meanwhile AND NEVER a skeleton card or a spinner appears

WHEN the tab's first page does not arrive -> profile.posts.moreFault stands where the list would stand, reading Can't reach the server — posts can't load right now., then profile.posts.moreFault.retry as an inline action, Couldn't load more being a failed next page's line alone AND NEVER the line takes the error colour AND NEVER a full-tab fault stands

WHEN the first page has not arrived 200ms after profile.posts.moreFault.retry is tapped -> Loading… stands in the row's place AND NEVER a spinner appears

WHEN the retried first page arrives -> its cards stand below profile.tabRow AND profile.posts.moreFault goes

WHEN the next page has not arrived 200ms after it was asked for -> Loading… stands where the next page will take its place AND NEVER a spinner appears

WHEN the next page does not arrive -> profile.posts.moreFault, Couldn't load more with profile.posts.moreFault.retry, stands where the next page would have AND NEVER the line takes the error colour

WHEN the pull's refresh does not arrive GIVEN posts stand on screen -> profile.posts.refreshFault stands above the first of them, reading Can't reach the server — this profile can't load right now. with profile.posts.refreshFault.retry AND the posts on screen stay readable and live under it, as the failed refresh under profile.tabRow.everythingTab leaves its acts (jakob 2026-12-07, point 9 (a))

WHEN the pull's refresh does not arrive GIVEN the tab holds no post -> profile.posts.refreshFault stands above profile.posts.empty, reading Can't reach the server — this profile can't load right now. with profile.posts.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.posts.refreshFault.retry -> the profile refreshes again AND profile.posts.refreshFault goes once the refresh arrives

ALWAYS a post of the reader's own removed under the platform's rules, by a passed proposal or by CoGra, keeps its place, profile.posts.card.removalMark reading Removed under the platform's rules with the removal's date, its ⋮ your own removed post's menu as after your own removal
