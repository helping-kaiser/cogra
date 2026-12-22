# PostDetailVideo · `spec:design:behavior-post-detail-video`

ALWAYS the detail holds a clip wider than tall, a square or vertical clip's post having no page of its own and opening the stream instead (Reel.md; jakob 2026-12-16, point 5h)

ALWAYS the clip stands at the top of the detail above the card and the author chip leads the card

ALWAYS the clip scrolls with the page, never held on screen while the page moves

WHEN the detail opens GIVEN the clip stands unveiled and the device allows autoplay -> the clip plays AND NEVER the 70% gate holds it back

WHEN the detail opens GIVEN the device suppresses autoplay -> NEVER the clip starts on its own

WHEN the clip scrolls out of view GIVEN it is playing -> it plays on AND NEVER it stops AND NEVER a mini-player takes its place

WHEN the clip scrolls back into view GIVEN it is paused -> NEVER it starts on its own

ALWAYS the transport carries play and pause between the two skips, and elapsed, the timeline, total, sound and the fullscreen toggle on its bar

ALWAYS the transport is the same for every clip whatever its length

WHEN the clip plays to its end -> it stops AND offers replay AND NEVER it loops

WHEN tap play or pause -> the clip stops or starts where it is

WHEN tap a skip -> the clip moves ten seconds back or forward

WHEN tap or drag the seek line -> the clip moves under the finger

WHEN tap the sound control -> sound turns on or off as the one sticky decision every video shares

WHEN tap the clip GIVEN the web's transport chrome has auto-hidden -> the chrome comes back AND NEVER the viewer opens

ALWAYS the transport chrome stays up on Android

WHEN tap the clip GIVEN the reader is on Android or the web's transport chrome is up -> the fullscreen viewer opens on the clip

WHEN tap the fullscreen toggle -> the fullscreen viewer opens on the clip

WHEN tap the comment count -> the comments sheet opens over the post AND the clip stops

WHEN a sheet or a dialog opens over the post -> the clip stops where it is

WHEN another page opens over the post, or the reader leaves the post -> the clip stops where it is AND NEVER its sound plays on (jakob 2026-12-22)

WHEN the reader comes back to the post from a page opened over it GIVEN the clip was playing when the page opened and the device allows autoplay -> the clip resumes where it stopped

WHEN the reader comes back to the post from a page opened over it GIVEN the reader had paused the clip -> NEVER the clip resumes on its own

WHEN the reader comes back to the post from a page opened over it GIVEN the device suppresses autoplay -> NEVER the clip starts on its own

WHEN the page is hidden, a backgrounded app and a locked screen included -> the clip stops where it is

WHEN the hidden page shows again GIVEN the clip was playing when it hid and the device allows autoplay -> the clip resumes where it stopped

WHEN the hidden page shows again GIVEN the reader had paused the clip -> NEVER the clip resumes on its own

WHEN the hidden page shows again GIVEN the device suppresses autoplay -> NEVER the clip starts on its own

WHEN the sheet or the dialog over the post dismisses GIVEN the clip was playing when it rose and the device allows autoplay -> the clip resumes where it stopped

WHEN the sheet or the dialog over the post dismisses GIVEN the reader had paused the clip -> NEVER the clip resumes on its own

WHEN the sheet or the dialog over the post dismisses GIVEN the device suppresses autoplay -> NEVER the clip starts on its own

WHEN the opinion pad opens over the post GIVEN the clip is playing -> the clip pauses where it is

WHEN the opinion pad over the post closes GIVEN it paused the clip, under suppressed autoplay included -> the clip resumes where it paused

WHEN the detail opens from a card whose clip has played -> the detail's clip stands at the frame the card's clip reached AND NEVER the clip starts over

WHEN back leaves the detail for the card it was opened from -> the card's clip stands at the frame the detail's clip reached AND NEVER the stored still returns

WHEN the fullscreen viewer opens over the post -> the clip stops AND NEVER it plays behind the viewer

WHEN the fullscreen viewer closes GIVEN the viewer's clip was playing -> the detail's clip plays on from the position the viewer's clip reached AND NEVER the clip starts over

WHEN the fullscreen viewer closes GIVEN the viewer's clip was paused -> the detail's clip stands paused at the position the viewer's clip reached AND NEVER the clip starts over

WHEN the phone turns to landscape GIVEN the detail holds a landscape clip and the platform tells the page of the turn -> the fullscreen viewer opens on the clip, turned with the phone, the clip standing whole (jakob 2026-12-22)

ALWAYS the detail itself stays upright, however the phone is held (jakob 2026-12-22)

ALWAYS the detail holds the post as it opened and answers a change to the post, its tags or its citations with PostDetail's line Edited since you opened it under the header, in the page's flow, a redaction never held behind it

ALWAYS the back arrow names the screen the post was opened from by the post detail's origin table, Back to the profile GIVEN it was opened from a card on another's profile, Back to your profile from a card on the reader's own, and Back to the comments from postDetail.refsSheet or postDetail.citedBySheet raised over a comment in the thread, a comment card on a list taking its list's own label (jakob 2026-12-15), and where the edit began, Back to History or Back to Saved among them, on the page that opens as the landing after an edit begun elsewhere than postDetail.menuSheet, as reel.backDisc names it on the stream holding one clip (jakob 2026-12-17)

ALWAYS the foot line is one quiet line of three doors reading Imprint, Privacy Policy and Terms, and ends the page, at the screen's bottom or after the last line of a longer page, and scrolls with it GIVEN the reader is a guest (jakob 2026-12-22)

WHEN press Imprint, Privacy Policy or Terms GIVEN the reader is a guest -> the page it names opens, its back arrow a plain Back AND that arrow returns this screen as the reader left it (jakob 2026-12-22)

ALWAYS no foot line stands GIVEN the reader is signed in
