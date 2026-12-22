# ReplyEntry · `spec:design:behavior-reply-entry`

WHEN scroll settles at the thread's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in thread order

WHEN an overscroll bounce settles back at the thread's hard top GIVEN a qualifying clip exists and the device allows autoplay -> the stage re-elects to the first qualifying clip in thread order

ALWAYS a clip the reader started by its play disc keeps the stage GIVEN it still qualifies, at the thread's hard top included

WHEN scroll settles anywhere below the thread's hard top GIVEN the incumbent still qualifies -> NEVER the stage re-elects upward

ALWAYS the thread's top-level comments stand newest first, the comments still settling at the head, newest signed first among themselves, each taking its place in the order when it lands

ALWAYS the replies in a branch stand oldest first, the replies still settling closing the branch, oldest signed first among themselves, each taking its place in the order when it lands

WHEN the author's confirmed Remove on their own comment lands -> the comment's words and pictures give way to the mark Removed by its author in the comment's own place AND NEVER the comment leaves the thread

ALWAYS a removed comment's replies stay under it and readable

WHEN tap a comment's View N replies -> the branch unfolds in place AND it stays unfolded for as long as the sheet stays open

WHEN the sheet reopens after the reader's reply is signed -> the thread scrolls to the new reply's card AND NEVER the new reply's card stands below the sheet's foot

WHEN Add a comment or a comment's Reply is pressed GIVEN the reader is signed out -> the join prompt opens over the comments sheet AND NEVER the composer opens

WHEN Add a comment or a comment's Reply is pressed GIVEN the reader is an applicant -> the snackbar reads You can comment once you're in. AND NEVER the composer opens AND NEVER a comment stages

ALWAYS Add a comment stands at the disabled opacity and stays tappable GIVEN the reader is an applicant

ALWAYS every comment's Reply stands at the disabled opacity and stays tappable GIVEN the reader is an applicant

ALWAYS the comments sheet's foot stands for every reader, signed out and applicant included

ALWAYS the foot, every comment's Reply and a list card's comment glyph stand at full strength GIVEN the reader is signed out, as Main, FeedBare and GuestGate draw a guest's acting controls, the dimmed look being the applicant's alone (jakob 2026-11-17)

ALWAYS postDetail.threadSheet.foot wears the borrowed view's face, as the guest band shows it, GIVEN the reader is signed out

WHEN a deep link opens the thread on a comment -> the comments sheet opens with that comment scrolled to the sheet's top AND the comment's branch stands expanded AND the comment wears a tonal highlight AND the highlight has faded WITHIN 1s

WHEN a deep link opens the thread on a comment GIVEN reduced motion is set -> the comment's tonal highlight clears WITHIN 1s AND NEVER the highlight fades

ALWAYS a deep-linked comment's highlight is a step up the surface ladder and never a hue

WHEN back returns from a screen a control in the sheet opened -> the comments sheet stands open over the post at the offset it was left AND every branch the reader expanded stands expanded

WHEN tap a comment's tag chip -> that tag's page opens

WHEN tap the counts on a comment's card -> the tags-and-references sheet opens over the thread

WHEN the post wizard that Cite in a new post opened closes with its X -> the comments sheet stands open over the post as it was left

WHEN tap the scrim, swipe the comments sheet down, press system Back or press Escape -> the comments sheet closes AND what it was opened over stands as it was

WHEN Add a comment is pressed GIVEN the reader is a member -> the reply composer opens AND NEVER a text field takes focus in the comments sheet AND NEVER the keyboard rises over it

ALWAYS postDetail.threadSheet.commentCard.actionRow.stance.pending reads Waiting for your key in the row-line slot under postDetail.threadSheet.commentCard.actionRow, the face level with the other actions (jakob 2026-12-07, point 5 (a)), GIVEN a pick is kept pending on the comment and the key is not on this device

ALWAYS postDetail.threadSheet.commentCard.actionRow.stance.pending reads Waiting for your review in the row-line slot under postDetail.threadSheet.commentCard.actionRow GIVEN the key is on this device and the kept picks' review was left unsigned

ALWAYS the post's back arrow beneath the sheet reads Back to the profile GIVEN the thread was opened from a comment on another's profile's Comments tab — its target, Reply or its replies — and Back to your profile from one on the reader's own

ALWAYS a hidden person's comment and every reply under it stand out of the thread, nothing marking where they stood (jakob 2026-12-04, H1, H2), GIVEN no door opened the thread at a hidden person's comment or into the branch under one

ALWAYS a comment's View N replies and the post's comment count count only what the reader can see, a hidden person's comments and the replies under them left out (jakob 2026-12-04, H3)

ALWAYS the reader's own reply under a hidden person's comment leaves the thread with that branch and still stands on the reader's own profile's Comments tab (jakob 2026-12-04, H7), GIVEN no door opened the thread at a hidden person's comment or into the branch under one

WHEN a door opens the thread at one comment, a shared link, a notification, a search result or a row or card on another surface that lands on it, GIVEN the comment is a hidden person's -> the comments sheet opens with that comment standing in the thread, scrolled to and highlighted as any deep-linked comment is (jakob 2026-12-04, H5, H8)

WHEN a door opens the thread at one comment, a shared link, a notification, a search result or a row or card on another surface that lands on it, GIVEN the comment stands in the branch under a hidden person's comment -> the comments sheet opens with that branch standing in the thread, the hidden person's comment it hangs from included (jakob 2026-12-04, H8)

ALWAYS the hidden person's other comments in the thread, and every reply under them, stand out of it GIVEN a door opened the thread at one of their comments or into the branch under one, only the reached comment or branch standing (jakob 2026-12-21, O-H1)
