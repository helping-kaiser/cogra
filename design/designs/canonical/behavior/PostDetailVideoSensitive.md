# PostDetailVideoSensitive · `spec:design:behavior-post-detail-video-sensitive`

ALWAYS the veiled detail holds a clip wider than tall, a square or vertical clip's veiled post opening the veiled stream instead (ReelSensitive.md; jakob 2026-12-16, point 5h)

WHEN a clip post's detail opens GIVEN the post is sensitive and unrevealed -> the clip veils in its own place above the card AND the card's body veils AND NEVER the clip plays

ALWAYS the veiled clip stands above the card and scrolls with the page, never moved into the card

ALWAYS the clip carries no transport while veiled, its veil face its only control

ALWAYS the title and the tags stay readable while the body is veiled

WHEN press Show or Always show in the window Show sensitive content? raised by the clip's veil face -> the clip and the card unveil together AND the clip and the transport come back in place (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN press Show or Always show in the window Show sensitive content? raised by Show on the card's veil -> the clip and the card unveil together AND the clip and the transport come back in place (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN the clip unveils GIVEN the device allows autoplay -> the clip plays

WHEN the clip unveils GIVEN the device suppresses autoplay -> NEVER the clip starts on its own

ALWAYS a reveal holds for every move inside the app until the app is fully closed or the media is hard reset

ALWAYS the detail holds the post as it opened and answers a change to the post, its tags or its citations with PostDetail's line Edited since you opened it under the header, in the page's flow, a redaction never held behind it

WHEN tap the clip's veil face or Show on the card's veil GIVEN the reader is a member and Always unveil sensitive content is off -> the window Show sensitive content? opens over the detail AND NEVER the clip or the card unveils before an answer (ShowSensitiveConfirm.md; jakob 2026-12-04, V1)

WHEN a guest taps the clip's veil face or Show on the card's veil -> the ask Join the conversation opens over the detail, unchanged, AND NEVER the clip or the card unveils (jakob 2026-12-04, V3; 2026-12-21, O-V2 (a))
