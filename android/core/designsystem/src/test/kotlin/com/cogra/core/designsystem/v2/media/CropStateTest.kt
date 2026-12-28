package com.cogra.core.designsystem.v2.media

import com.cogra.core.designsystem.v2.token.MediaShape
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test

/**
 * The framing's own rules, on the JVM: what it reports untouched, re-entered,
 * re-shaped and restored. The gestures that move it are [CropGestureTest]'s;
 * the cut it makes is [CropRoundTripTest]'s.
 */
class CropStateTest {

    private val landscape = 4f / 3f

    @Test
    fun anUntouchedPictureReportsTheLargestWindowOfTheShapeCentred() {
        val state = CropState(CropFraming.Whole, landscape, CropKind.Post, 1f)
        val framing = state.framing
        assertThat(framing.left).isWithin(1e-5f).of(0.125f)
        assertThat(framing.right).isWithin(1e-5f).of(0.875f)
        assertThat(framing.top).isWithin(1e-5f).of(0f)
        assertThat(framing.bottom).isWithin(1e-5f).of(1f)
        assertThat(state.zoomShare).isWithin(1e-5f).of(1f)
        assertThat(state.zoomShareMax).isWithin(1e-4f).of(CropGeometry.MAX_ZOOM * (487.5f / 292.5f) / (390f / 292.5f))
    }

    @Test
    fun aPictureWhoseShapeIsNotYetKnownReportsTheWindowItWasGiven() {
        val given = CropFraming(0.1f, 0.2f, 0.5f, 0.7f)
        assertThat(CropState(given, null, CropKind.Post, 1f).framing).isEqualTo(given)
        assertThat(CropState(CropFraming.Whole, null, CropKind.Post, 1f).framing).isEqualTo(CropFraming.Whole)
    }

    @Test
    fun aReenteredCropReportsItsWindowExactlySoNothingIsSentAgain() {
        val first = CropState(CropFraming.Whole, landscape, CropKind.Post, 1f).apply {
            zoomTo(2.5f)
            panBy(0.03f, 0.02f)
        }
        val left = first.framing
        val again = CropState(left, landscape, CropKind.Post, 1f)
        // Bit for bit: an equal spec is what keeps a finished upload.
        assertThat(again.framing).isEqualTo(left)
        assertThat(again.zoomShare).isWithin(1e-4f).of(2.5f)
    }

    @Test
    fun aShapeSwitchKeepsTheScaleAndThePositionAndNeverShrinks() {
        val state = CropState(CropFraming.Whole, landscape, CropKind.Post, MediaShape.Wide.ratio)
        state.zoomTo(3f)
        state.panBy(-0.05f, 0.04f)
        val zoomed = state.zoomShare
        val scale = state.placement(requireNotNull(state.geometry())).zoom
        state.reshape(MediaShape.Tall.ratio)
        // Tall's fill (487.5 / 292.5) is above Wide's (1), so the same picture
        // reads a lower share of the new fill — but the picture itself keeps
        // its scale, and coming back it is where it was.
        assertThat(state.placement(requireNotNull(state.geometry())).zoom).isWithin(1e-4f).of(scale)
        assertThat(state.zoomShare).isLessThan(zoomed)
        state.reshape(MediaShape.Wide.ratio)
        assertThat(state.zoomShare).isWithin(1e-4f).of(zoomed)
    }

    @Test
    fun anOffStagePictureTakesTheNewShapeToo() {
        val state = CropState(CropFraming.Whole, 1.5f, CropKind.Post, MediaShape.Tall.ratio)
        state.reshape(MediaShape.Wide.ratio)
        val framing = state.framing
        assertThat(framing.width / framing.height * 1.5f).isWithin(1e-4f).of(MediaShape.Wide.ratio)
    }

    @Test
    fun aRestoredStateFramesWhatTheSavedOneFramed() {
        val state = CropState(CropFraming.Whole, landscape, CropKind.Cover, 16f / 9f).apply {
            zoomTo(1.7f)
            panBy(0.02f, -0.02f)
        }
        val restored = CropState.restored(state.saved())
        assertThat(restored.kind).isEqualTo(CropKind.Cover)
        assertThat(restored.frameRatio).isEqualTo(16f / 9f)
        assertThat(restored.framing).isEqualTo(state.framing)
    }

    @Test
    fun resetPutsThePictureBackAtRest() {
        val state = CropState(CropFraming(0f, 0f, 0.4f, 0.4f), 1f, CropKind.Avatar, 1f)
        state.reset()
        assertThat(state.framing.left).isWithin(1e-5f).of(0f)
        assertThat(state.framing.right).isWithin(1e-5f).of(1f)
        assertThat(state.zoomShare).isWithin(1e-5f).of(1f)
    }

    // -- One framing at every column width (the frame's share of its stage
    // depends on the width: 342 of 390, but 363 of 411)

    private val crops = listOf(
        CropKind.Post to MediaShape.Tall.ratio,
        CropKind.Post to MediaShape.Square.ratio,
        CropKind.Post to MediaShape.Wide.ratio,
        CropKind.Cover to 1f,
        CropKind.Cover to 16f / 9f,
        CropKind.Avatar to 1f,
    )

    private val sources = listOf(1f, 0.75f, 16f / 9f)

    private fun forEachCrop(check: (state: CropState, what: String) -> Unit) = crops.forEach { (kind, frame) ->
        sources.forEach { source ->
            check(CropState(CropFraming.Whole, source, kind, frame), "$kind $frame over $source")
        }
    }

    private fun same(actual: CropFraming, expected: CropFraming, what: String) {
        assertWithMessage("$what left").that(actual.left).isWithin(1e-5f).of(expected.left)
        assertWithMessage("$what top").that(actual.top).isWithin(1e-5f).of(expected.top)
        assertWithMessage("$what right").that(actual.right).isWithin(1e-5f).of(expected.right)
        assertWithMessage("$what bottom").that(actual.bottom).isWithin(1e-5f).of(expected.bottom)
    }

    /** Restored and not on the stage, so never measured again: a picture touched and not moved. */
    @Test
    fun aTouchedFillComesBackFromARecreationAsTheFill() = forEachCrop { state, what ->
        val fill = state.framing
        state.onStage(411f, 24f)
        state.panBy(0f, 0f)
        val restored = CropState.restored(state.saved())
        same(restored.framing, fill, what)
        restored.onStage(411f, 24f)
        same(restored.framing, fill, "$what, measured")
        assertWithMessage(what).that(restored.zoomShare).isWithin(1e-4f).of(1f)
    }

    /** Twice the fill at the left edge, and the ceiling in a corner. */
    @Test
    fun aRealFramingComesBackFromARecreationExactly() = forEachCrop { state, what ->
        state.onStage(411f, 24f)
        listOf(2f to 0f, state.zoomShareMax to 1f).forEach { (share, down) ->
            state.zoomTo(share)
            state.panBy(1f, down)
            val framed = state.framing
            val restored = CropState.restored(state.saved())
            // Bit for bit, before the stage is measured and after it, twice over.
            assertWithMessage(what).that(restored.framing).isEqualTo(framed)
            restored.onStage(411f, 24f)
            assertWithMessage(what).that(restored.framing).isEqualTo(framed)
            assertWithMessage(what).that(CropState.restored(restored.saved()).framing).isEqualTo(framed)
            assertWithMessage(what).that(restored.zoomShare).isWithin(1e-3f).of(state.zoomShare)
        }
    }

    @Test
    fun aWidthChangeMovesNoFraming() = forEachCrop { state, what ->
        val fill = state.framing
        state.onStage(800f, 24f)
        state.panBy(0f, 0f)
        state.onStage(411f, 24f)
        same(state.framing, fill, "$what, the fill")
        state.zoomTo(3f)
        state.panBy(0.1f, -0.05f)
        val framed = state.framing
        listOf(800f, 360f, 1280f, 411f).forEach { width ->
            state.onStage(width, 24f)
            same(state.framing, framed, "$what at $width")
        }
        // And the author goes on from there: the zoom steps from where it stood.
        assertWithMessage(what).that(state.zoomShare).isWithin(1e-3f).of(3f)
    }
}
