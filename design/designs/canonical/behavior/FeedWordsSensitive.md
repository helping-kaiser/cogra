# FeedWordsSensitive · `spec:design:behavior-feed-words-sensitive`

ALWAYS a words-only post marked sensitive draws its words blurred in place with Show beside them GIVEN the reader has not revealed it this session

ALWAYS the line The author's warning stands under the blurred words and their Show GIVEN the author marked the post, with the reason after an em dash where the author gave one

ALWAYS the line The platform's verdict stands under the blurred words and their Show GIVEN the platform's verdict marked the post, with the reason after an em dash where the verdict carries one

ALWAYS the post's title, author, timestamp, opinion, score, comment count and share stay readable outside the veil

ALWAYS the blurred words keep their exact space under the veil

WHEN press Show or Always show in the window Show sensitive content? raised by this post's Show -> the words unveil in place AND the source line goes (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN press Show or Always show in the window Show sensitive content? raised by this post's Show -> every veil in the post reveals together AND the reveal holds for the rest of the session (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

ALWAYS the source line stands once per post GIVEN the words are the post's whole body

ALWAYS the line The platform's verdict — Marked sensitive by CoGra. stands under the blurred words and their Show GIVEN CoGra marked the post, CoGra's line in the reason's place (jakob 2026-12-04, S1; 2026-12-21, O-S1 (a))

WHEN tap Show GIVEN the reader is a member and Always unveil sensitive content is off -> the window Show sensitive content? opens over the feed AND NEVER the words unveil before an answer (ShowSensitiveConfirm.md; jakob 2026-12-04, V1)

WHEN a guest taps Show -> the ask Join the conversation opens over the feed, unchanged, AND NEVER the words unveil (jakob 2026-12-04, V3; 2026-12-21, O-V2 (a))
