# ReelSensitive · `spec:design:behavior-reel-sensitive`

WHEN the clip on reel.stage is sensitive and unrevealed -> the stream stands full screen with the clip blurred under the standard veil, reel.stage.veil over it, AND NEVER the clip plays

ALWAYS a veiled clip has no playback and no sound-control presence

ALWAYS a veiled clip's post opens this veiled stream from every door that would open the stream on it, the stream holding one clip included (jakob 2026-12-16, point 5d)

ALWAYS a tap on the veiled clip is reel.stage.veil's, the reveal's first action, and never the stream's pause (jakob 2026-12-16, point 5f; the first action, jakob 2026-12-04, V1)

ALWAYS the stream and its veil stand below the system status strip, which shows the stream's dark ground with light icons, the stream adding no paint of its own to it

ALWAYS the veiled clip stands at its own shape by the stream's own fit, centred on the stream's black, as on an unveiled clip

ALWAYS reel.bottomBar wears the app's theme, light or dark, exactly the bar every root wears, and reel.stage and the stream's black end at its top edge

WHEN the platform veils the clip on reel.stage while it stands there GIVEN the reader has not revealed this post in this session -> reel.stage.veil drops over the clip at once AND the clip stops AND NEVER it plays on beneath the veil

WHEN the platform veils the clip on reel.stage while it stands there GIVEN the reader revealed this post in this session -> the reveal holds AND the clip plays on

ALWAYS the stream carries no reel.soundDisc and no reel.seekLine GIVEN the clip is veiled

ALWAYS reel.bottomBar lights the root of the stack the stream was opened from, the root its list stands in

ALWAYS reel.bottomBar lights Feed GIVEN the stream was reached with no origin, as from a shared link

ALWAYS reel.stage.veil reads Sensitive — tap to view over the source line naming whose mark it is, The author's warning or The platform's verdict, the reason after it where there is one

ALWAYS reel.caption.handle and reel.caption.title stay readable and reel.caption.description veils, reel.caption.show beside it

ALWAYS reel.caption.tagsLine stays readable while reel.caption.description veils, as reel.caption.title does (jakob 2026-12-16, point 5c)

WHEN tap reel.caption.tagsLine -> postDetail.refsSheet rises over the veiled clip, as on the unveiled stream (Reel.md) AND NEVER the clip unveils

ALWAYS reel.rail's acts stay live over the veil

ALWAYS reel.rail.score wears the faces it wears on an unveiled clip — the figure, the bare glyph over Still settling, the dash — and stays the door to the trace, Why this reached you (jakob 2026-12-16, point 5a)

WHEN press Show or Always show in the window Show sensitive content? raised by reel.stage.veil GIVEN the device allows autoplay -> the clip and reel.caption unveil together AND the clip joins the stage's rotation AND it plays (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN press Show or Always show in the window Show sensitive content? raised by reel.caption.show GIVEN the device allows autoplay -> the clip and reel.caption unveil together AND the clip joins the stage's rotation AND it plays (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN press Show or Always show in the window Show sensitive content? raised by reel.stage.veil or reel.caption.show GIVEN the device suppresses autoplay -> the clip and reel.caption unveil together AND the clip stands paused on its own frame, never its cover, with reel.playDisc, the card's own, in reel.soundDisc's corner AND NEVER it starts on its own (jakob 2026-12-04, V1; 2026-12-08, V2 (b))

WHEN swipe up on reel.stage -> the next clip in the same list takes the screen AND this one stays veiled

WHEN the hold's signing does not go through, gets no word back or is refused by the write rule -> reel.rail.stance.anchor.face stays where it was AND reel.snackbar says it in its error form, as on the unveiled stream (Reel.md) AND NEVER the clip unveils (jakob 2026-12-09, 2026-12-10)

ALWAYS a reveal holds for every move inside the app until the app is fully closed or the media is hard reset

WHEN tap reel.rail.score -> the trace, Why this reached you, opens in the stream's stack, as on the unveiled stream (Reel.md) AND its back arrow reads Back to the stream AND NEVER the clip unveils (jakob 2026-12-16, point 5a)

ALWAYS the way back into the stream from the trace is its back arrow, Back to the stream, or system Back, the clip standing veiled as the reader left it

WHEN tap reel.rail.stance.anchor -> the same pad opens over the veiled clip

WHEN tap reel.rail.comments -> the same comments sheet opens over the clip

WHEN tap reel.rail.menu -> reel.menuSheet rises over the veiled clip with the post's menu, the card's own rows AND NEVER the clip unveils

WHEN press reel.backDisc GIVEN the stream was opened from the feed it narrowed -> the stream closes on the feed it narrowed

WHEN press reel.backDisc GIVEN the stream was opened from anywhere else -> the stream closes onto where it was opened, the state the reader left exactly

ALWAYS reel.backDisc reads Back to feed from the feed it narrowed, Back to Saved from Saved, Back to History from History, Back to the profile from a card on another's profile, Back to your profile from a card on the reader's own, Back to #<thattag> from a tag's page and Back to the search from Explore's search results (jakob 2026-12-16, point 9)

ALWAYS reel.stage.veil's source line reads The platform's verdict — Marked sensitive by CoGra. GIVEN CoGra marked the post sensitive, CoGra's line in the reason's place (jakob 2026-12-04, S1; 2026-12-21, O-S1 (a))

WHEN tap reel.stage.veil or reel.caption.show GIVEN the reader is a member and Always unveil sensitive content is off -> the window Show sensitive content? opens over the stream, the clip still veiled beneath its scrim, AND NEVER the clip unveils before an answer (ShowSensitiveConfirm.md; jakob 2026-12-04, V1)

WHEN a guest taps reel.stage.veil or reel.caption.show -> the ask Join the conversation opens over the stream, unchanged, AND NEVER the clip unveils (jakob 2026-12-04, V3; 2026-12-21, O-V2 (a))
