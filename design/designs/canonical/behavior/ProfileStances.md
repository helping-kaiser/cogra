# ProfileStances · `spec:design:behavior-profile-stances`

ALWAYS profileStances.header.title reads the person's handle and Opinions, @ada · Opinions

ALWAYS profileStances.header.title reads Opinions alone GIVEN the account was deleted, the handle dropped and never replaced

ALWAYS the two directions stand on profileStances.tabRow, two tabs named in words, and never in one merged list

ALWAYS profileStances.tabRow.onTab and profileStances.tabRow.byTab read Received and Given on every page, the reader's own, another person's and a deleted account's (jakob 2026-12-08)

ALWAYS the page opens on the direction of the profile's figure that opened it, profileStances.tabRow.onTab from the Opinions received figure and profileStances.tabRow.byTab from the Opinions given figure

ALWAYS each profileStances.list.row is a person with the public opinion the row is about, its face leading and its pair in the reader's reading mode

ALWAYS a row's face is 🤔, spoken as the state, as Interested, no side taken on +0.00 / +0.35, never a table face, GIVEN the row's opinion has exactly one number at zero

ALWAYS a row's opinion is read-only, and no row carries a control that changes it

ALWAYS the rows of profileStances.list stand strongest first, by the for-or-against value, down past nothing into the ones held against

ALWAYS the reader is never a row on their own page

ALWAYS profileStances.list.redactedRow stands for a person whose account was deleted, where its value puts it, profileStances.list.redactedRow.name reading Deleted account in the system's voice, with the reserved disc and no handle line

ALWAYS profileStances.list.redactedRow keeps the opinion it holds or is held by, read as any row's

WHEN tap profileStances.list.redactedRow -> the deleted account's page opens

WHEN tap profileStances.tabRow.onTab -> the people holding an opinion on this person stand in profileStances.list

WHEN tap profileStances.tabRow.byTab -> the people this person holds an opinion on stand in profileStances.list

ALWAYS profileStances.empty stands in profileStances.list's place, calm and in no error colour, GIVEN the tab holds no one

ALWAYS profileStances.empty.title reads No opinions received yet. GIVEN the Received tab holds no one, on every page (jakob 2026-12-08)

ALWAYS profileStances.empty.title reads No opinions given yet. GIVEN the Given tab holds no one on the reader's own page or another person's (jakob 2026-12-08)

ALWAYS profileStances.empty.title reads This account gave no opinions. GIVEN a deleted account's Given tab holds no one (jakob 2026-12-08 21:51)

WHEN tap profileStances.list.row -> that person's profile opens AND its back arrow reads Back to the opinions

WHEN tap profileStances.header.back -> the profile whose figures were tapped comes back, in the state it was left

ALWAYS profileStances.header.back reads Back to the profile GIVEN the page was opened from another's profile or a deleted account's

ALWAYS profileStances.header.back reads Back to your profile GIVEN the page was opened from the reader's own profile

ALWAYS profileStances.bottomBar keeps lit the slot of the root the profile was opened from, profileStances.bottomBar.feedSlot from the feed

ALWAYS a profile opened from profileStances.list.row keeps lit the slot the opinions page keeps, the root its stack began in, and never Feed by default

WHEN scroll down -> profileStances.header and profileStances.tabRow collapse with the page AND they return on the way up

WHEN pull down GIVEN the page stands all the way at its top -> the page refreshes AND the platform's own refresh indicator shows

ALWAYS the Received tab holds no profileStances.list.row for a person the reader has hidden GIVEN the page is the reader's own (jakob 2026-12-04, H6; jakob 2026-12-21, O-H2)

ALWAYS the Given tab keeps its row for a person the reader has hidden, the opinion being the reader's own act, GIVEN the page is the reader's own (jakob 2026-12-21, O-H2)

ALWAYS profileStances.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and is the last line of the collapsing top, leaving and returning with it GIVEN the reader is a guest (jakob 2026-12-22; 2026-12-23, D)

WHEN press profileStances.legal.imprint, profileStances.legal.privacy or profileStances.legal.terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this page where the reader left it (jakob 2026-12-22; 2026-12-23, D)
