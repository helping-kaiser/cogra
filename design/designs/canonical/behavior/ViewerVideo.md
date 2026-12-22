# ViewerVideo · `spec:design:behavior-viewer-video`

ALWAYS the viewer is the whole screen, on black with nothing behind it

ALWAYS the system status bar is hidden while the viewer stands, in the phone app and in the installed web app's fullscreen (jakob 2026-12-22)

ALWAYS the system status strip shows the viewer's black ground with light icons, the viewer adding no paint of its own to it GIVEN the web viewer stands without fullscreen, in a browser tab, on iOS or where fullscreen is refused (jakob 2026-12-17)

WHEN the viewer closes, by any way out -> the system status bar returns

WHEN the viewer opens on the post's clip -> the clip stands at the position the detail's clip reached AND NEVER it starts over

ALWAYS the clip stands whole at its own ratio, never cut

ALWAYS the viewer never shows a clip's cover, the clip playing or paused on its own frame at its own shape, so the shape never jumps at play

WHEN the viewer opens on a clip GIVEN the device suppresses autoplay -> the clip stands paused on its own frame AND NEVER its cover stands in its place

ALWAYS the clip's cover stands in the viewer, whole at its own 4:5, centred on the black, nothing cropped, GIVEN the clip itself cannot load and its cover has loaded

WHEN the clip itself cannot load -> the outlined Retry stands alone on its cover AND NEVER a sentence stands with it AND NEVER the transport stands, the X staying the way out

WHEN press Retry on the cover of a clip that cannot load -> the clip is asked for again AND it plays in the cover's place once it loads

ALWAYS the viewer carries no acts and never shows the description

ALWAYS the transport carries play and pause between the two skips, and elapsed, the timeline and total on a bar held clear of the screen's bottom edge

ALWAYS the viewer draws no rotate control and no fullscreen toggle

WHEN tap play or pause -> the clip stops or starts where it is

WHEN the page is hidden, a backgrounded app and a locked screen included -> the clip pauses on the frame it reached

WHEN the hidden page shows again GIVEN the clip was playing when it hid and the device allows autoplay -> the clip plays on from the frame it reached

WHEN the hidden page shows again GIVEN the reader had paused the clip -> NEVER the clip plays on by itself

WHEN the hidden page shows again GIVEN the device suppresses autoplay -> NEVER the clip plays on by itself

WHEN tap a skip -> the clip moves ten seconds back or forward

WHEN tap or drag the seek line -> the clip moves under the finger

WHEN tap the sound control -> sound turns on or off as the one sticky decision every video shares

WHEN the device is turned to landscape -> the viewer turns with it AND the clip stands whole, as large as the turned screen allows (jakob 2026-12-22)

WHEN tap the X -> the viewer closes

WHEN swipe down -> the viewer closes

WHEN press Android Back -> the viewer closes

WHEN tap the backdrop GIVEN a backdrop is visible beside the frame on a wide screen -> the viewer closes

WHEN tap the ground beside the frame GIVEN the phone is rotated and the frame leaves ground at its sides -> the viewer closes

WHEN tap the clip -> NEVER the viewer closes

ALWAYS the viewer's spoken name reads Video

WHEN the viewer opens -> focus lands on the X

WHEN the viewer closes -> focus returns to the frame that opened it
