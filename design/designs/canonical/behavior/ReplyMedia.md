# ReplyMedia · `spec:design:behavior-reply-media`

ALWAYS a comment's several pictures share the comment's fixed square pager

WHEN swipe a comment's pager -> it pages between the comment's pictures

ALWAYS a comment's clip plays muted while it qualifies on screen, by the thread's stage law, in the comment pager's square frame GIVEN the device allows autoplay

ALWAYS a comment's clip wears postDetail.threadSheet.commentCard.media.frame.soundDisc and nothing else, with no play, no pause and no duration GIVEN the device allows autoplay or the clip is playing

ALWAYS a comment's clip wears the play disc in postDetail.threadSheet.commentCard.media.frame.soundDisc's place and nothing else GIVEN the device suppresses autoplay and the clip is not playing

ALWAYS a comment's clip wears the play disc in postDetail.threadSheet.commentCard.media.frame.soundDisc's place and nothing else GIVEN the device itself stopped the clip and left it stopped, as after another app's sound took over or headphones came out, and the clip has not played since, where the device allows autoplay included (jakob 2026-12-22)

WHEN tap a comment clip's play disc -> the clip plays where it stands in the thread AND it becomes the stage's incumbent

WHEN tap postDetail.threadSheet.commentCard.media.frame.soundDisc -> sound turns on or off for every clip on every surface together

WHEN the opinion pad opens over the comments sheet -> the playing comment's clip pauses on the frame it reached AND NEVER the thread's stage changes hands

WHEN the opinion pad over the comments sheet closes GIVEN it paused a clip, under suppressed autoplay included -> that same clip resumes from the frame it reached AND NEVER the thread's stage re-elects

ALWAYS the reader's own comment's ⋮ holds the own comment menu, Edit among its rows

ALWAYS a comment wears the Edited marker GIVEN it has been edited

WHEN tap the scrim, swipe the comments sheet down, press system Back or press Escape -> the comments sheet closes AND what it was opened over stands as it was
