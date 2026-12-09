# ProfileApplicant · `spec:design:behavior-profile-applicant`

ALWAYS the applicant's profile wears the member's header and layout, and differs only in its card and its states

ALWAYS the application card rides above the header, titled Waiting on with the handle of the member whose approval is in play, over Their approval brings you in. GIVEN the application is open

ALWAYS the application card never names the role inviter

ALWAYS the application card holds the ask link whole, labelled Your ask link, with its copy control and the caption It does not expire. Anyone who holds your ask can let you in — the first vouch lands it. GIVEN the application is open

ALWAYS the card wears the account-notice olive, titled @mira closed your application over That was @mira's call. Your account stays as it is, and any member you know can vouch you in instead. GIVEN the member whose approval was in play closed the application

ALWAYS the card holds the ask link whole, labelled Ask someone you know to vouch for you, with its copy control and the caption Send it to anyone who is already in. It does not expire. GIVEN the application was closed
ALWAYS the application card carries no way to put it away

ALWAYS Invites wears the locked look, visibly inactive at the disabled opacity and still tappable

WHEN tap Invites -> the snackbar reads You can invite once you're in. AND NEVER a gate screen opens AND NEVER Invites opens

WHEN tap the ask link's copy control -> the ask link lands on the clipboard AND the snackbar reads Link copied, save on Android 13 and later, where the system's own confirmation answers alone

ALWAYS the page lands with profile.tabRow.postsTab lit, as every profile does, profile.posts.empty reading Nothing here yet.

ALWAYS profile.chronicle holds no act, and profile.chronicle.empty reads Nothing here yet., GIVEN profile.tabRow.everythingTab is lit

ALWAYS profile.bottomBar.composeSlot wears the locked look, visibly inactive at the disabled opacity and still tappable

WHEN tap New post in profile.bottomBar -> the snackbar reads You can post once you're in. AND NEVER the wizard opens

WHEN tap profile.bottomBar.feedSlot -> the applicant's own feed opens

WHEN tap the bell -> Notifications opens

WHEN tap the ⋮ -> the sheet holding Saved, History and Share your profile opens over the profile

WHEN tap the gear -> Settings opens

WHEN tap Edit profile GIVEN the reader's Registration has not landed -> the profile edit opens as on a member's profile, its hold looking only at the reader's own last change (jakob 2026-12-04, question 16)

WHEN tap the Opinions received figure -> the opinions page opens on this profile on its Received state

WHEN tap the Opinions given figure -> the opinions page opens on this profile on its Given state

WHEN tap the Posts figure -> NEVER anything happens

WHEN tap profile.tabRow.postsTab -> the reader's posts stand below profile.tabRow as post cards AND the header above stays as it was

WHEN tap profile.tabRow.commentsTab -> the reader's comments stand below profile.tabRow as comment cards AND the header above stays as it was

ALWAYS a tab keeps its list for as long as the profile is open: a switch back to it shows the list at once, at its place, reading nothing, and a pull refreshes it (jakob 2026-12-09)

WHEN tap profile.bottomBar.profileSlot GIVEN the profile is scrolled -> the profile travels back to its top AND NEVER the profile reloads

WHEN tap profile.bottomBar.profileSlot GIVEN the profile stands at its top -> NEVER anything happens

WHEN pull down GIVEN the profile stands all the way at its top -> the profile refreshes AND the platform's own refresh indicator shows

ALWAYS the list below profile.tabRow reads Nothing here yet., the line alone save a failed pull's line above it (jakob 2026-12-08), GIVEN the lit tab holds nothing

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.postsTab is lit -> profile.posts.refreshFault stands above profile.posts.empty, reading Can't reach the server — this profile can't load right now. with profile.posts.refreshFault.retry (jakob 2026-12-08)

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.commentsTab is lit -> profile.comments.refreshFault stands above profile.comments.empty, reading Can't reach the server — this profile can't load right now. with profile.comments.refreshFault.retry (jakob 2026-12-08)

WHEN the pull's refresh does not arrive GIVEN profile.tabRow.everythingTab is lit -> profile.chronicle.refreshFault stands above profile.chronicle.empty, reading Can't reach the server — this profile can't load right now. with profile.chronicle.refreshFault.retry (jakob 2026-12-08)

WHEN tap profile.posts.refreshFault.retry, profile.comments.refreshFault.retry or profile.chronicle.refreshFault.retry -> the profile refreshes again AND the line goes once the refresh arrives
