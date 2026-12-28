# Reel · `spec:design:behavior-reel`

ALWAYS the stream carries every clip at least as tall as it is wide, portrait or square, of the list it was opened from and only those, that list narrowed to them in its order, a clip wider than tall staying out of the stream and opening its post — the feed it narrowed, Saved's cards, History's rows, the profile's posts, a tag page's list, whose clips are the ones tagged with that tag, Explore's search results or a profile's Everything tab — and by no ranking of its own (jakob 2026-12-16, point 9)

ALWAYS the stream opened from Explore's search results carries the clips of the post results the search shows, under its filter and in its order, the rows past explore.seam included, and never a clip a comment result stands for (jakob 2026-12-16, point 9)

ALWAYS the stream opened from a profile's Everything tab carries the clip of every post any of its cards touches, whatever the act and whoever's the post: a post published, edited, tagged or cited, the post itself; a comment made, edited, tagged or cited, the post whose thread it stands in; an opinion, a walk-back, an un-tag or a citation withdrawn on a post or a comment, that post or the comment's post; each post once at its first such card, in the chronicle's order, and a card that touches no post, a vouch, an opinion on a person or a tag, a mention or a profile change, adds no clip (jakob 2026-12-16, point 9; every post a card touches, for now, jakob 2026-12-16)

ALWAYS a post whose clip is at least as tall as it is wide has no page of its own, every door that would open its page opening the stream on that clip instead, and a clip wider than tall keeps its page (jakob 2026-12-16, point 5d)

ALWAYS a post of a list the stream walks opens that list's stream on its clip from every door its card or its result row carries to the post, a card's words as its media, and never the stream holding one clip (jakob 2026-12-16, point 9)

ALWAYS the stream a door opens on a clip holds that one clip alone GIVEN the door is not a post of a list the stream walks, as a notification, a reference or citing row, a comment's head row or card, a comment result on Explore, a comment's target or the landing after the reader created the post or edited it from elsewhere than reel.menuSheet (jakob 2026-12-16, points 5d, 9 and 29; a chronicle card that opens a comment opening the Everything tab's stream, jakob 2026-12-16)

ALWAYS the stream holding one clip pages nowhere, a swipe up or down keeping the clip on reel.stage as the list's last and first clip keep theirs

WHEN a door that opens a post with its comments sheet up opens it GIVEN the post's clip is at least as tall as it is wide and the door is not a card of a profile's Everything tab -> the stream holding that one clip opens with postDetail.threadSheet up over it, landed on that comment as on the page AND the clip stands stopped under it, as under reel.rail.comments (jakob 2026-12-16, point 5d)

WHEN tap a card of a profile's Everything tab that opens a comment, a comment made, edited, tagged or cited, GIVEN the post the comment stands under has a clip at least as tall as it is wide -> the stream opened from the Everything tab opens on that clip, as from a post's card, with postDetail.threadSheet up over it, landed on that comment as on the page AND the clip stands stopped under it AND NEVER the stream holding one clip opens (jakob 2026-12-16)

WHEN the reader's signing of a post is taken GIVEN its clip is at least as tall as it is wide -> the stream opens holding that one clip, reel.rail.score in its settling face AND reel.snackbar reads Signed — it's in the thread now, still settling. AND NEVER the post's page opens AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a, 2b and 5d)

WHEN the reader's signed edit of a post is taken GIVEN its clip is at least as tall as it is wide and the edit began elsewhere than reel.menuSheet -> the stream opens holding that one clip, the edit settling AND NEVER the post's page opens AND NEVER the opening counts as a seeing (jakob 2026-12-16, points 2a, 2b, 5d and 29)

WHEN the reader's signed edit of a post is taken GIVEN the edit began from reel.menuSheet, at reel.menuSheet.edit or Mark as sensitive -> the stream the edit began in comes back as it was left, on that clip, reel.rail.score in its settling face AND NEVER a second stream opens AND NEVER the post's page opens AND NEVER the coming back counts as a seeing, as the feed comes back after a comment's edit begun from its menu (jakob 2026-12-16, point 29)

ALWAYS no header labels the stream

ALWAYS reel.stage shows the clip at its own shape, never stretched, centred on the stream's black

ALWAYS a clip of 9:16 or taller for its width stands as tall as reel.stage, its sides cut evenly and nothing cut above or below, GIVEN the stage is taller for its width than the clip (jakob 2026-12-22)

ALWAYS a clip counts as 9:16 GIVEN its shape is within one percent of 9:16, a clip an encoder left a hair wider filling as a 9:16 clip does (jakob 2026-12-22)

ALWAYS nothing limits how much of its sides a clip of 9:16 or taller loses to stand as tall as reel.stage (jakob 2026-12-22)

ALWAYS a clip whose shape the post does not state streams like any other, shown by the same fit at the shape the player reports, and never stays out of the stream for it

ALWAYS the clip stands whole, as wide as reel.stage with the stream's black above and below it, GIVEN the clip is wider for its height than 9:16 and less tall for its width than the stage, as a square, a 4:5, a 3:4 or a 2:3 clip is on a phone

ALWAYS a clip of 9:16 or taller for its width stands as wide as reel.stage, cut evenly above and below and nothing cut at its sides, GIVEN the stage is taller than it is wide and less tall for its width than the clip, as a phone browser's stage is under its bars (jakob 2026-12-22)

ALWAYS a clip wider for its height than 9:16 stands as tall as reel.stage with the stream's black beside it, GIVEN it is taller for its width than the stage

ALWAYS the clip stands as tall as reel.stage with the stream's black beside it, GIVEN the clip is taller for its width than the stage and the stage is at least as wide as it is tall

ALWAYS reel.caption, reel.rail, reel.washTop and reel.washBottom keep their places over the stream's black, wherever the clip's edges fall

ALWAYS reel.stage ends below the system status strip, the clip never running under it

ALWAYS the system status strip shows the stream's dark ground with light icons while the stream stands, and the stream adds no paint of its own to it, reel.washTop included

ALWAYS reel.bottomBar wears the app's theme, light or dark, exactly the bar every root wears, and never the stream's dark

ALWAYS reel.stage and the stream's black end at reel.bottomBar's top edge, the bar's own hairline meeting the black

ALWAYS the stream wears reel.soundDisc, and reel.seekLine once there is a clip to seek, and never the full transport, its one pause a tap on the clip (jakob 2026-12-16, point 5f and follow-up B)

WHEN tap reel.stage where no other control stands GIVEN the clip is playing -> the clip pauses on its own frame AND reel.playDisc stands in reel.soundDisc's corner, the look suppressed autoplay wears AND NEVER the stream closes AND NEVER another clip takes the screen (jakob 2026-12-16, point 5f and follow-up B)

WHEN tap reel.stage where no other control stands GIVEN the clip stands paused on its own frame, by the reader's tap or under suppressed autoplay -> the clip plays on from that frame AND reel.soundDisc takes the disc's corner back (jakob 2026-12-16, point 5f and follow-up B)

WHEN tap reel.stage GIVEN reel.caption is unfolded -> the clip pauses or plays as on a folded caption AND reel.caption stays unfolded

WHEN tap reel.stage GIVEN the clip's first picture has not come or the clip cannot load -> NEVER anything changes, there being no clip to pause yet, reel.stage.retry answering for itself

WHEN swipe to another clip GIVEN the reader paused the clip on screen -> the clip that takes the screen starts as any clip does AND NEVER the pause carries over to it

ALWAYS a tap while postDetail.refsSheet, the comments sheet, reel.menuSheet or the opinion pad stands over the stream lands on that surface or its scrim, by its own rules, and never pauses or plays the clip beneath

ALWAYS reel.seekLine stands nowhere while the first picture loads or while a clip cannot load, its cover or the black standing alone, there being nothing to seek yet

ALWAYS reel.seekLine rides directly above reel.bottomBar, never on the screen's bottom edge

ALWAYS reel.seekLine's ink stays a 3px line and its touch target is 48dp, rising from the track, with reel.caption standing clear above that target

ALWAYS reel.caption.title stands on one line, cut at its end with …, reel.caption.handle above it and reel.caption.description below it in their places, GIVEN it is longer than the caption's line and reel.caption is folded

ALWAYS reel.caption.more stands where reel.caption.title or reel.caption.description is cut, and nowhere where both stand whole (jakob 2026-12-16, point 5b)

WHEN tap reel.caption.more -> reel.caption unfolds upward in its own column, clear of reel.rail on the right and of reel.seekLine's target below, AND reel.caption.title stands whole in its place, wrapping onto as many lines as it needs AND reel.caption.description stands in full below it AND reel.caption.more reads Less AND the clip plays on AND NEVER the stream pauses (jakob 2026-12-16, point 5b)

ALWAYS reel.caption stands at most half as tall as reel.stage, reel.caption.title and reel.caption.description scrolling together inside it past that, reel.caption.handle above them and reel.caption.more and reel.caption.tagsLine below them staying in view, GIVEN reel.caption is unfolded (jakob 2026-12-16, point 13)

WHEN drag inside reel.caption past the end of its text GIVEN reel.caption is unfolded -> the text stays at its end AND NEVER the stream pages, the stream paging by a swipe on reel.stage outside reel.caption, which folds reel.caption (jakob 2026-12-16, point 13)

WHEN tap reel.caption.more GIVEN reel.caption is unfolded -> reel.caption folds back, reel.caption.title to its one line and reel.caption.description to its two AND reel.caption.more reads More

WHEN swipe to another clip GIVEN reel.caption is unfolded -> reel.caption folds back, reel.caption.title to its one line and reel.caption.description to its two

ALWAYS the stream honours text scale and never caps it, every width on it scaling with the type, reel.caption.description keeping its two lines and reel.caption.title its one while reel.caption is folded

ALWAYS reel.caption.pending reads Waiting for your key on its own line directly above reel.caption.title, in the caption's white, GIVEN a pick is kept pending on the post and the key is not on this device (jakob 2026-12-16, point 5g)

ALWAYS reel.caption.pending stands with reel.caption.handle above the scrolling text and stays in view, GIVEN reel.caption is unfolded and its text scrolls

ALWAYS reel.caption.pending reads Waiting for your review directly above reel.caption.title GIVEN the key is on this device and the kept picks' review was left unsigned (jakob 2026-12-16, point 5g)

ALWAYS reel.caption.pending stands nowhere GIVEN no pick is kept pending on the post

ALWAYS reel.caption.tagsLine stands under reel.caption's words and reel.caption.more, the post card's own tags-and-references line, its tags then its count, GIVEN the post carries a tag or a reference (jakob 2026-12-16, point 5c)

ALWAYS reel.caption.tagsLine stands nowhere GIVEN the post carries no tag and no reference, as on the cards

ALWAYS reel.caption.tagsLine draws at 34dp and answers through an invisible 48dp touch target centred on it, clear of reel.seekLine's target below and of reel.rail on the right, reel.caption folded or unfolded

WHEN tap reel.caption.tagsLine -> the post's tags-and-references sheet, postDetail.refsSheet, rises over the stream, the sheet drawn once, one path wherever it is raised AND the clip pauses, as under the opinion pad AND NEVER the stream closes (jakob 2026-12-16, point 5c)

WHEN postDetail.refsSheet over the stream closes GIVEN no row left the stream and the clip was playing when it rose -> the clip plays on from where it paused

WHEN tap a tag row or a reference row in postDetail.refsSheet over the stream -> it opens as from any other host AND its back arrow reads Back to the stream (jakob 2026-12-16, point 5c)

ALWAYS reel.bottomBar stays on the stream

ALWAYS reel.bottomBar lights the root of the stack the stream was opened from, the root its list stands in

ALWAYS reel.bottomBar lights Feed GIVEN the stream was reached with no origin, as from a shared link

ALWAYS reel.rail reads, top to bottom, reel.rail.author, reel.rail.stance, reel.rail.comments, reel.rail.share, reel.rail.score and reel.rail.menu

ALWAYS reel.rail.menu is the post's ⋮, named More on this post as the card's is, the rail's lowest item, as the dots end every such list

WHEN tap reel.rail.menu -> reel.menuSheet rises over the stream with the post's menu, the card's own rows AND the clip pauses, as under the opinion pad AND NEVER the stream closes

ALWAYS reel.rail.score is the same figure the card wears, the one the latest fetch of the post found

ALWAYS reel.rail.score is the door to the trace, Why this reached you, whichever face it wears, as the score is on every other host (jakob 2026-12-16, point 5a)

ALWAYS reel.rail.score stands as the bare graph glyph with reel.rail.score.settling, Still settling, under it inside the door, never a 0, a dash or a placeholder, GIVEN the clip is still settling, under Ranked and Newest alike

WHEN the trace's fetch finds other than reel.rail.score -> reel.rail.score.value reads what it found, a dash where it found no paths AND NEVER the figure it wore before

WHEN the feed is fetched again GIVEN reel.rail.score reads what the trace's fetch found -> reel.rail.score.value reads what that fetch computed

ALWAYS the stream pages vertically, a swipe up bringing the next clip and a swipe down the one before, from the tapped clip both ways through the list's clips

WHEN swipe up on reel.stage -> the next clip in the same list takes the screen

WHEN swipe down on reel.stage GIVEN a clip stands before it in the list -> the clip before it takes the screen AND NEVER the stream closes

WHEN swipe down on reel.stage GIVEN it is the list's first -> the clip stays AND NEVER the stream closes AND NEVER it wraps to the last

ALWAYS the stream never moves on to the next clip by itself

ALWAYS the down arrow key and a turn of the wheel downward page the stream as a swipe up does, and the up arrow key and a turn upward as a swipe down does, the list's first and last clips holding as they hold under a swipe, GIVEN the stream is on web in a desktop browser, a device with no touch

WHEN the clip on reel.stage reaches its end -> it plays again from its start AND NEVER the next clip takes the screen

ALWAYS the stream carries posts' clips only, and never a comment's clip

ALWAYS reel.caption.notice reads That's the last clip here. at reel.caption's head, on the stream's plate, GIVEN the list holds no clip after the one on screen and the stream did not open holding one clip as a post's own view

ALWAYS reel.caption.notice says nothing of a last clip GIVEN the stream opened holding one clip as a post's own view, the landing after the reader created a post or signed an edit of it included, that stream being the view of one post and not a list (jakob 2026-12-22)

WHEN swipe up on reel.stage GIVEN it is the list's last -> the clip stays AND NEVER the stream wraps to the first

WHEN swipe up on reel.stage GIVEN the next clips have not loaded and their load fails -> the clip on screen stays and plays on AND reel.caption.notice reads Couldn't load more with reel.caption.notice.retry, Retry, at reel.caption's head on the stream's plate AND NEVER the stream closes AND NEVER an empty frame takes the screen

WHEN tap reel.caption.notice.retry -> the next clips are asked for again AND reel.caption.notice goes once they come

WHEN the stream opens GIVEN the device suppresses autoplay -> the tapped clip stands paused on its own frame AND reel.playDisc, the card's own, stands in reel.soundDisc's corner AND NEVER the clip starts on its own AND NEVER its cover stands in its place

WHEN swipe to another clip GIVEN the device suppresses autoplay -> that clip stands paused on its own frame with reel.playDisc AND NEVER it starts on its own AND NEVER its cover stands in its place

ALWAYS the stream never shows a clip's cover, its clip playing or paused on its own frame at its own shape

ALWAYS the stream never shows a clip's cover while the clip can still load

WHEN the stream waits for a clip's first picture -> reel.stage stands black AND NEVER the clip's cover stands in its place

ALWAYS reel.stage.loading reads Loading… on the stream's plate, centred on reel.stage, GIVEN the wait for the clip's first picture is 200ms old

ALWAYS reel.stage.loading reads Loading… on the stream's plate, centred on reel.stage over the frozen frame, GIVEN a playing clip has stalled for 200ms

ALWAYS a wait on reel.stage shows no spinner and no progress

ALWAYS a clip cannot load once the player itself reports that it cannot, and never after a time of the stream's own

ALWAYS the clip's cover stands in the stream, whole at its own 4:5, centred on the stream's black, nothing cropped, GIVEN the clip itself cannot load and its cover has loaded

WHEN the clip itself cannot load GIVEN its cover has loaded -> reel.stage.retry, the outlined Retry, stands alone on its cover AND NEVER a sentence stands with it

WHEN the clip itself cannot load GIVEN its cover has not loaded either -> reel.stage.retry, the outlined Retry, stands alone centred on the stream's black AND NEVER a sentence stands with it

WHEN press reel.stage.retry -> the clip is asked for again AND it plays in the place of its cover or of the black once it loads

ALWAYS the post of a clip standing whole on reel.stage is seen once, veiled or not, however briefly it stands, and a clip only partly on screen during a swipe is not, save on the stream that opens as the landing after the reader created or edited the post

WHEN the stream opens as the landing after the reader created the post or signed an edit of it -> NEVER its clip standing whole on reel.stage counts as a seeing AND NEVER the post joins History by it AND NEVER the post stands under feed.seenSeparator by it (jakob 2026-12-16, points 2a and 2b)

ALWAYS a clip keeps its position between a card and the stream, both ways, standing at the frame the other reached and never starting over

WHEN a page the stream opened stands over it, the trace included, or the reader leaves the stream for another tab -> the clip pauses on the frame it reached AND NEVER its sound plays on (jakob 2026-12-22)

WHEN the stream comes back from a page it opened GIVEN the device suppresses autoplay and the reader had started the clip themself -> the clip stands paused on the frame it reached AND reel.playDisc stands in reel.soundDisc's corner AND NEVER it plays on by itself

WHEN the stream comes back from a page it opened, or a sheet or the pad over it closes, GIVEN the reader had paused the clip by a tap -> the clip stands paused on the frame it reached AND reel.playDisc stands in reel.soundDisc's corner AND NEVER it plays on by itself (jakob 2026-12-16, point 5f)

WHEN the page is hidden, a backgrounded app and a locked screen included -> the clip pauses on the frame it reached

WHEN the hidden page shows again GIVEN the clip was playing when it hid and the device allows autoplay -> the clip plays on from the frame it reached AND NEVER it starts over

WHEN the hidden page shows again GIVEN the reader had paused the clip by a tap -> the clip stands paused on the frame it reached AND reel.playDisc stands in reel.soundDisc's corner AND NEVER it plays on by itself

WHEN the hidden page shows again GIVEN the device suppresses autoplay -> the clip stands paused on the frame it reached AND reel.playDisc stands in reel.soundDisc's corner AND NEVER it plays on by itself

WHEN tap reel.playDisc -> the clip plays AND reel.soundDisc takes the disc's corner

WHEN drag reel.seekLine -> the clip moves under the finger

WHEN tap reel.soundDisc -> sound turns on or off as the one sticky decision every video shares

WHEN tap reel.rail.score -> the trace, Why this reached you, opens in the stream's stack, as the score opens it from every other host, the dash and the settling face included AND its back arrow reads Back to the stream AND NEVER the post's page opens (jakob 2026-12-16, point 5a)

WHEN the stream comes back from the trace GIVEN the clip was playing when the trace opened -> the same clip stands on reel.stage and plays on from the frame it had reached AND NEVER it starts over AND NEVER another clip takes the screen (jakob 2026-12-16, point 5a)

WHEN tap reel.rail.stance.anchor -> the same pad opens over the clip AND the clip pauses

WHEN the pad over the clip closes GIVEN the clip was playing when the pad opened -> the stream resumes the same clip at its position

WHEN the hold's signing does not go through -> reel.rail.stance.anchor.face stays where it was AND reel.snackbar reads That didn't sign. in its error form, reel.snackbar.icon before reel.snackbar.message and reel.snackbar.action reading Retry AND NEVER a line stands beside the face (jakob 2026-12-09)

WHEN tap reel.snackbar.action GIVEN the hold did not sign -> the same hold is signed again AND reel.snackbar goes AND the closed ring stands around reel.rail.stance.anchor.face while it signs, as after the hold

WHEN the hold's signing gets no word back -> the ring goes AND reel.rail.stance.anchor.face stays where it was AND reel.snackbar reads Can't reach the server — this may or may not have gone through. in its error form, reel.snackbar.icon before reel.snackbar.message and reel.snackbar.action reading Retry (jakob 2026-12-09)

WHEN tap reel.snackbar.action GIVEN the hold got no word back -> the server is asked what became of the hold first AND reel.snackbar goes AND the face moves once the hold proves taken AND the same hold is signed again once it proves not taken AND NEVER a second hold is signed

WHEN the write rule refuses a hold's signing -> reel.rail.stance.anchor.face stays where it was AND reel.snackbar reads Signing limit reached for now. in its error form, reel.snackbar.icon before reel.snackbar.message AND NEVER reel.snackbar.action appears (jakob 2026-12-09)

ALWAYS the error form of reel.snackbar is the house snackbar's bar with reel.snackbar.icon, the error glyph, before reel.snackbar.message in the bar's own ink, at the house snackbar's place above reel.bottomBar, announced as an alert (jakob 2026-12-09)

ALWAYS reel.snackbar is the light bar over the stream in both themes, the dark theme's snackbar ground, ink, action colour and error glyph, whether it says a failure, Link copied, the applicant's line or the hide's Undo (jakob 2026-12-11)

ALWAYS reel.snackbar in its error form stays until it is answered or dismissed and never leaves on a timer GIVEN it carries reel.snackbar.action (jakob 2026-12-09)

ALWAYS reel.snackbar in its error form leaves by itself after 10s GIVEN it carries no reel.snackbar.action (jakob 2026-12-09)

WHEN swipe reel.snackbar away -> it leaves at once, whether it carries reel.snackbar.action or not (jakob 2026-12-09)

ALWAYS reel.snackbar in its error form carries reel.snackbar.close at its end, and Escape closes it, GIVEN there is no swipe, as on the web on a desktop (jakob 2026-12-09)

ALWAYS reel.snackbar in its error form carries no reel.snackbar.close GIVEN a swipe takes it away, as in the app and on the web on a phone (jakob 2026-12-09)

WHEN tap reel.snackbar.close or press Escape GIVEN reel.snackbar stands in its error form -> it leaves as a swipe takes it away

WHEN swipe to another clip GIVEN a hold's error snackbar stands -> reel.snackbar leaves with the clip it came from AND NEVER it stands over the next clip (jakob 2026-12-10)

WHEN a hold's error snackbar leaves unanswered, swiped away, closed, replaced by a newer snackbar, taken away with its clip when the reader moves to another clip or left by closing the stream, GIVEN it carried reel.snackbar.action -> the hold stands as a row on DidntSign in the same words, its Retry signing the hold again, or asking the server first after no word back AND the feed's head carries its door card (jakob 2026-12-09; jakob 2026-12-10)

WHEN the write rule's refusal leaves -> NEVER the hold stands as a row on DidntSign

ALWAYS a line on the stream's plate stands until it is answered or the clip leaves the screen, and never fades on a timer

WHEN tap reel.rail.comments -> the same comments sheet opens over the clip AND the clip stops

ALWAYS the comments sheet the stream raises is postDetail.threadSheet, the thread drawn once, one path wherever it is raised

WHEN back returns from a screen a control in postDetail.threadSheet over the stream opened -> postDetail.threadSheet stands open over the clip at the offset it was left AND every branch the reader expanded stands expanded, as over the post (ReplyEntry.md)

WHEN tap reel.rail.share -> the platform's own share sheet opens with the post's link AND the clip pauses, as under the opinion pad (jakob 2026-12-22)

WHEN the platform's share sheet over the stream closes GIVEN the clip was playing when it rose -> the clip plays on from where it paused (jakob 2026-12-22)

WHEN tap reel.rail.share GIVEN the platform has no share sheet -> the link lands on the clipboard AND reel.snackbar reads Link copied at the house snackbar's place above reel.bottomBar, save on Android 13 and later, where the system's own confirmation answers alone and reel.snackbar stays away

WHEN tap reel.rail.stance.anchor GIVEN the reader is signed out -> the join prompt opens over the paused clip

ALWAYS reel.rail.stance.anchor.face stands hollow in the locked look, GIVEN the reader is an applicant

WHEN tap or press and hold reel.rail.stance.anchor GIVEN the reader is an applicant -> reel.snackbar reads You can give your opinion once you're in., as on the applicant's feed AND NEVER the pad opens AND NEVER a line stands beside the face

ALWAYS reel.rail.score stays the door to the trace, GIVEN the reader is an applicant

WHEN tap reel.rail.author GIVEN the clip is someone else's -> the author's profile opens in the stream's stack AND its back arrow reads Back to the stream

WHEN tap reel.rail.author GIVEN the clip is the reader's own -> the Profile tab opens at its root, on its posts tab, as Profile.md's doors rule AND NEVER the reader's own profile opens in the stream's stack AND NEVER a back arrow reads Back to the stream

WHEN a fresh read finds the post on reel.stage edited -> the stream says nothing of it AND NEVER Edited since you opened it stands for it, the post of a clip at least as tall as it is wide having no page of its own (jakob 2026-12-16, point 5f)

WHEN press reel.backDisc GIVEN the stream was opened from the feed it narrowed -> the stream closes on the feed it narrowed

WHEN press reel.backDisc GIVEN the stream was opened from anywhere else -> the stream closes onto where it was opened, the state the reader left exactly

ALWAYS reel.backDisc reads Back to feed from the feed it narrowed, Back to Saved from Saved, Back to History from History, Back to the profile from a card on another's profile, Back to your profile from a card on the reader's own, Back to #<thattag> from a tag's page and Back to the search from Explore's search results (jakob 2026-12-16, point 9)

ALWAYS reel.backDisc names where the door stood by the post detail's origin table, Back to Notifications, Back to the search, Back to the post or Back to the comments among them, Back to feed on the landing after the reader created the post and where the edit began on the landing after an edit begun elsewhere than reel.menuSheet, GIVEN the stream holds one clip (jakob 2026-12-16, point 5d)

ALWAYS reel.backDisc names where the stream was opened GIVEN the reader came back into the stream from a page it opened, that page never being where the stream was opened

ALWAYS reel.stage carries one action for assistive technology, named Pause while the clip plays and Play while it stands paused on its own frame, by the reader's tap or under suppressed autoplay, its press pausing or playing the clip as a tap on reel.stage does (jakob 2026-12-16)

ALWAYS reel.stage carries no such action GIVEN the clip's first picture has not come or the clip cannot load, a tap on reel.stage changing nothing then and reel.stage.retry answering for itself

WHEN the app is reopened on the stream holding one clip GIVEN that clip's read fails -> the stream opens on that clip AND reel.stage.retry stands as for any clip that cannot load, on its cover or on the stream's black AND NEVER the stream closes onto where its door stood AND NEVER the post's page opens (jakob 2026-12-17)

ALWAYS reel.rail.stance.anchor draws 56 by 44 and answers through an invisible 48dp touch target centred on it, and reel.rail.author, reel.rail.share and reel.rail.menu answer through the same unseen 48dp target, no item of reel.rail moving from its drawn place (jakob 2026-12-21, point 41)

ALWAYS reel.backDisc reads Back to your draft GIVEN the clip was opened from composeDetails.published (jakob 2026-12-23, answers 141, 1)
