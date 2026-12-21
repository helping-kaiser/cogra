# ViewerLandscape · `spec:design:behavior-viewer-landscape`

ALWAYS the clip takes the screen's whole height below the system status bar and stands whole, never cut to the edges

ALWAYS a clip whose shape is not the screen's leaves black ground at its sides

ALWAYS the chrome is the upright viewer's own, nothing added and nothing taken away

ALWAYS the transport's bar stays held clear of the screen's bottom edge

ALWAYS the system status strip shows the viewer's black ground with light icons while the viewer stands, and the viewer adds no paint of its own to it (jakob 2026-12-17)

WHEN tap play or pause -> the clip stops or starts where it is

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
