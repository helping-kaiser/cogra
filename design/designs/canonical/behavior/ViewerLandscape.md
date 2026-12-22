# ViewerLandscape · `spec:design:behavior-viewer-landscape`

ALWAYS the clip stands whole, as large as the turned screen allows, never cut to the edges (jakob 2026-12-22)

ALWAYS a clip whose shape is not the screen's leaves black ground beside it, at its sides or above and below it

ALWAYS the chrome is the upright viewer's own, nothing added and nothing taken away

ALWAYS the transport's bar stays held clear of the screen's bottom edge

ALWAYS the system status bar is hidden while the viewer stands, in the phone app and in the installed web app's fullscreen (jakob 2026-12-22)

ALWAYS the system status strip shows the viewer's black ground with light icons, the viewer adding no paint of its own to it GIVEN the web viewer stands without fullscreen, in a browser tab, on iOS or where fullscreen is refused (jakob 2026-12-17)

WHEN tap play or pause -> the clip stops or starts where it is

WHEN the page is hidden, a backgrounded app and a locked screen included -> the clip pauses on the frame it reached

WHEN the hidden page shows again GIVEN the clip was playing when it hid and the device allows autoplay -> the clip plays on from the frame it reached

WHEN the hidden page shows again GIVEN the reader had paused the clip -> NEVER the clip plays on by itself

WHEN the hidden page shows again GIVEN the device suppresses autoplay -> NEVER the clip plays on by itself

WHEN tap a skip -> the clip moves ten seconds back or forward

WHEN tap or drag the seek line -> the clip moves under the finger

WHEN tap the sound control -> sound turns on or off as the one sticky decision every video shares

WHEN tap the X -> the viewer closes

WHEN swipe down -> the viewer closes

WHEN press Android Back -> the viewer closes

WHEN tap the backdrop GIVEN a backdrop is visible beside the frame on a wide screen -> the viewer closes

WHEN tap the ground beside the frame GIVEN the phone is rotated and the frame leaves ground at its sides -> the viewer closes

WHEN tap the clip -> NEVER the viewer closes

ALWAYS the viewer's spoken name reads Video

WHEN the viewer opens -> focus lands on the X

WHEN the viewer closes -> focus returns to the frame that opened it

ALWAYS on Android the viewer is the one screen that turns with the device, and every other screen stays upright
