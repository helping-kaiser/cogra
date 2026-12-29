# History · `spec:design:behavior-history`

ALWAYS History is the reader's seen-list, the list slice-3 ranking filters the feed by, and holds nothing else

ALWAYS a content joins History the first time it was fully in the viewport, and a post also the first time its own page opens, for every post, the reader's own and others' alike (jakob 2026-12-09), save a comment read in postDetail.threadSheet, the page that opens after the reader created or edited the post, and the card of the reader's own post standing at the feed's head once its signing was taken with its seal closed (jakob 2026-12-16, point 8)

WHEN a post's own page opens as the landing after the reader created the post or signed an edit of it -> NEVER the opening counts as a seeing AND NEVER the post joins History by it AND NEVER the post stands under feed.seenSeparator by it (jakob 2026-12-16, points 2a and 2b)

ALWAYS the reader's own posts and comments join History as anything else does, save the landing after the reader's own act and the card of a post just signed with its seal closed at the feed's head, and their cards' ⋮ opens the own menus

ALWAYS the menu of the reader's own post or comment holds Edit, and no card carries an Edit button

ALWAYS only the top-layer content joins History: a post as itself, and never its author's avatar or handle, its citations or its tags

ALWAYS reading a post's comments never adds the commenters' profiles to History

ALWAYS a comment joins History only as a card standing whole on a list, and a comment read in postDetail.threadSheet, the post's comment section, never joins it (jakob 2026-12-16, point 7)

WHEN a profile opens -> the profile joins History AND its posts join only once the reader scrolls each fully into the viewport

ALWAYS a content taller than the viewport joins History once both its top and its bottom edge have been on screen, not necessarily at once

WHEN the reader sees a thing already in History -> NEVER the seeing is counted AND NEVER the thing moves AND NEVER the thing stands twice

ALWAYS a seeing stays in the app and never becomes a graph record

ALWAYS History is a feed of every kind the feed serves, Posts, Comments, Profiles and Tags, each as its own feed card

ALWAYS every card in History is the same card the feed draws, fully live, and History draws no card of its own

ALWAYS History stands ordered by the time the reader first saw each thing, newest first

ALWAYS a quiet day divider stands above the first thing first seen on each day, reading Today, Yesterday, or the date as 2 October with the year only when it is not the current one

ALWAYS a day divider is part of the list and never part of a card

ALWAYS the score on a card in History is the figure the latest fetch of its thing found — the reader's own last feed fetch, or its trace's fetch since — a dash only where that fetch found none, and the scores never order History

ALWAYS a card in History carries no age of the seeing, only the age the feed card itself carries

ALWAYS every card's row reads the opinion, then the score, then the kind's own act, then the share

ALWAYS a reply is a comment targeting a comment: as standalone content a reply card may appear in any feed, History included, and the under-card reply expansion never appears in a feed

ALWAYS a history.commentCard carries no view-replies line

ALWAYS a thing removed after it was seen keeps its place in History and wears its removal mark

ALWAYS a hidden account's posts and comments stay out of History while the account is hidden, and its own history.profileCard stays

ALWAYS sensitive content in History keeps its veil, as on the feed

ALWAYS History offers no way to clear the list and no way to remove one thing from it

WHEN tap history.commentCard.tagsLine.counts -> the comment's tags-and-references sheet rises over History, as a feed card's count opens it

WHEN history.commentCard.target is tapped GIVEN it names a post -> the post it answers opens AND its back arrow reads Back to History

WHEN history.commentCard.target is tapped GIVEN it names a comment -> the post's comment section opens scrolled to the comment it names

WHEN history.commentCard is tapped outside history.commentCard.target and its own controls -> the post's comment section opens scrolled to that comment AND the post's back arrow beneath the thread reads Back to History

WHEN the comment glyph on a history.commentCard is tapped -> the post's comment section opens scrolled to that comment AND the reply composer opens aimed at that comment

ALWAYS history.commentCard.actionRow.reply stands at full strength for an applicant as for anyone, the door to reading the thread

WHEN history.commentCard.actionRow.reply is tapped GIVEN the reader is an applicant -> the post's comment section opens scrolled to that comment AND its Add a comment foot and every Reply wear the locked look, answering You can comment once you're in. AND NEVER the reply composer opens

ALWAYS the comments sheet a History card raises is postDetail.threadSheet, the thread drawn once, one path wherever it is raised

ALWAYS the tags-and-references sheet a History card raises is postDetail.refsSheet, the sheet drawn once, one path wherever it is raised

WHEN tap a portrait or square clip on history.card -> the stream opens on that clip, History's rows narrowed to their portrait and square clips in History's order, AND its back arrow reads Back to History

WHEN tap history.card.media GIVEN it is not a portrait or square clip -> the post opens as it does from the feed AND its back arrow reads Back to History

WHEN history.profileCard is tapped -> that person's profile opens AND its back arrow reads Back to History

WHEN tap history.card.authorChip on one of the reader's own posts -> NEVER anything changes AND NEVER a ripple answers the tap AND NEVER the card opens (jakob 2026-12-16, his hand-test line 30)

WHEN tap history.commentCard.authorChip on one of the reader's own comments -> NEVER anything changes AND NEVER a ripple answers the tap AND NEVER the card opens (jakob 2026-12-16, his hand-test line 30)

WHEN history.tagCard is tapped -> the tag's page opens AND its back arrow reads Back to History

ALWAYS no history.tagCard.through stands GIVEN the tag reaches the reader through no one

WHEN a card's Feed score is tapped -> the score's trace opens AND its back arrow reads Back to History

WHEN Tag a new post with it on a history.tagCard is tapped -> the post composer opens as New post opens it, at its first stage or, with a draft kept on this device, under the draft card, whose Continue takes the tag into the draft AND the tag rides staged among the new post's tags

ALWAYS Tag a new post with it on a history.tagCard wears the locked look, at the disabled opacity and still tappable GIVEN the reader is an applicant

WHEN Tag a new post with it on a history.tagCard is tapped GIVEN the reader is an applicant -> the snackbar reads You can post once you're in. AND NEVER the composer opens

WHEN a press-and-hold on a card's stance face signs -> the face refuses a second press-and-hold until the signing answers AND NEVER the face moves before the signature is taken

WHEN the hold's signing has not answered 200ms after the hold -> a visually hidden status speaks Signing… AND the ring that filled during the hold stays closed around the face AND NEVER a line stands under it for the wait AND NEVER a spinner appears

WHEN the hold's signing answers within 200ms of the hold -> NEVER the status Signing… is spoken

WHEN the hold's signing is taken -> the face moves to the new opinion AND the snackbar confirms the signature

WHEN the hold's signing does not go through -> the face stays where it was AND the line under it reads That didn't sign. followed by Retry AND NEVER the snackbar carries the failure

WHEN the hold's signing is refused by the write rule -> the face stays where it was AND the line under it reads Signing limit reached for now. AND NEVER Retry appears AND NEVER the line takes the failure voice

ALWAYS at most one clip plays in History, by the feed's stage law

WHEN scroll settles at History's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in History's order

WHEN an overscroll bounce settles back at History's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in History's order

ALWAYS a veiled clip has no playback

ALWAYS history.commentCard.media.frame.soundDisc is absent GIVEN history.commentCard.media.frame's clip is veiled

ALWAYS history.searchField reads Search your history at rest

ALWAYS history.header.help, a "?" named History, stands at the header's trailing edge, the page's one "?" (jakob 2026-12-16, point 6)

WHEN tap history.header.help -> the dialog History opens over History with Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. Start with # to find tags and what carries them. You can put a word after a handle or a tag. The search then stays with what that person made, or with what carries that tag, and looks for the word in the titles. then A post or comment joins your history once you have seen it whole on a list, a post also when you open its page. Comments read inside a post's thread do not. and Close

WHEN the reader types in history.searchField -> History narrows to what matches AND the matches stand in sections, the people first, then the tags, and then the content, each section ordered by the time the reader first saw each thing, newest first, a caption, a cap and a door standing only where another kind stands beside the section, as HistorySearch has it (jakob 2026-12-16, point f)

ALWAYS history.searchField matches by the one search rule Explore uses: names and titles, and never a body, a description or a bio

ALWAYS plain text in history.searchField matches a person when any word of their display name or their handle starts with what is typed, and a post when any word of its title or of its author's display name starts with what is typed, never needing an @, a handle match bringing the person alone, what they made following only the @, and a comment never found by plain text

ALWAYS a query reaches everything the reader has seen, never only the cards already loaded

WHEN the query starts with @handle -> the remainder matches the own things in History of every person whose handle starts with what is typed, a comment through the title of what it answers and a reply through its thread's root post's title AND NEVER the full handle is needed

WHEN the query starts with #tag -> the remainder matches the things in History that carry that tag, a carried post through its title and a carried comment through its target's title

WHEN the query is a bare @handle with no text after it -> the people in History whose handle starts with what is typed stand first AND the things in History those people authored follow them AND NEVER the full handle is needed

WHEN the query is a bare #tag with no text after it -> the tags in History whose name starts with what is typed stand first AND the things in History that carry those tags follow them

WHEN the reader types a query nothing in History carries -> History stands narrowed to nothing, with Show everything

ALWAYS history.filterTrigger reads Everything GIVEN no kind is narrowed

WHEN tap history.filterTrigger -> the history's filter sheet opens over History

ALWAYS the order History opened in stands frozen while the reader scrolls, and a thing first seen meanwhile joins only at the next open or the next pull down

WHEN pull down GIVEN History stands all the way at its top -> History re-reads AND the platform's own refresh indicator shows

WHEN the reader scrolls back up far enough to summon the collapsing top GIVEN History is 3 viewport-heights deep or more -> the Back to top pill rides in with the top, centred under it

WHEN the reader scrolls back up far enough to summon the collapsing top GIVEN History is shallower than 3 viewport-heights -> NEVER the Back to top pill appears

WHEN tap Back to top -> the list goes to the top, animated AND NEVER History re-reads

ALWAYS the header, history.searchField and history.filterTrigger collapse on the way down and return on the way up

ALWAYS history.bottomBar keeps lit the slot of the root History was opened from, history.bottomBar.profileSlot

WHEN tap the back arrow -> the reader's own profile comes back, in the state it was left

ALWAYS the back arrow reads Back to your profile

ALWAYS history.card.actionRow.stance.pending and history.commentCard.actionRow.stance.pending read Waiting for your key, in the row-line slots under history.card.actionRow and history.commentCard.actionRow, the face level with the other actions (jakob 2026-12-07, points 2 (a) and 5 (a)), GIVEN a pick is kept pending on the card's thing and the key is not on this device

ALWAYS history.card.actionRow.stance.pending and history.commentCard.actionRow.stance.pending read Waiting for your review, in the row-line slots under history.card.actionRow and history.commentCard.actionRow GIVEN the key is on this device and the kept picks' review was left unsigned

ALWAYS history.searchField.input fills its row, whatever the query's length, and a board's width for it is its sample text's

ALWAYS a seen tag whose every tagged thing was removed keeps its card and its why-line on History's list as on its search, history.tagCard.leftOut reading {n} removed things aren't shown., in the singular 1 removed thing isn't shown., in the glimpse's place in the quiet register, its number the count, names no removed thing, and shows no age, as feed.tagCard.leftOut reads (jakob 2026-12-16, point 6; FeedTagShapes.md:29)

WHEN the next page of History does not arrive -> the cards on screen stay AND history.moreFault, Couldn't load more with history.moreFault.retry, Retry, ends the list in the quiet register AND NEVER the line takes the error colour (jakob 2026-12-28, answers 142, X7)

WHEN tap history.moreFault.retry -> the next page is asked for again
