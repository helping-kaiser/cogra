package com.cogra.feature.content.reply

import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `ReplyCrop.md` against the crop's body, at the board's 390 column. The
 * frame and the strip's ring are drawn, not laid out, and no pixel can be
 * read under this repo's Robolectric (`CoverStepThemeRoleTest`), so the
 * frame's size is read from what a drag of a known length does to the window
 * Next reports.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h900dp")
class SquareCropStageTest {

    @get:Rule
    val compose = createComposeRule()

    private val reported = mutableListOf<List<SquareFraming>>()
    private var backs = 0
    private var leaves = 0

    private fun wide(id: String, crop: CropSpec? = null) = SquareCropPicture(id, "$id.jpg", WIDE, crop)

    private fun four() = listOf(wide("a"), wide("b"), wide("c"), wide("d"))

    @Composable
    private fun Stage(pictures: List<SquareCropPicture>, first: Int) {
        Cogra2PreviewTheme {
            SquareCropStage(
                pictures = pictures,
                first = first,
                title = "Crop",
                backLabel = "Back to the edit",
                leaveLabel = "Leave — the edit is discarded",
                onBack = { backs++ },
                onLeave = { leaves++ },
                onNext = { reported += it },
            )
        }
    }

    private fun render(pictures: List<SquareCropPicture>, first: Int = 0) {
        compose.setContent { Stage(pictures, first) }
    }

    private fun node(path: String) = compose.onNodeWithTag("replyCrop.$path", useUnmergedTree = true)

    /** One finger moves the picture [by] to the side in one step, past the touch slop. */
    private fun drag(by: Dp) {
        node("viewport").performTouchInput {
            down(center)
            moveBy(Offset(by.toPx(), 0f))
            up()
        }
        compose.waitForIdle()
    }

    private fun zoomTo(share: Float) {
        node("zoom.input").performSemanticsAction(SemanticsActions.SetProgress) { it(share) }
        compose.waitForIdle()
    }

    private fun next(): List<SquareFraming> {
        node("next").performClick()
        compose.waitForIdle()
        return reported.last()
    }

    private fun window(framing: SquareFraming): CropWindow = requireNotNull(framing.crop.window)

    // -- What stands on the page (ReplyCrop.jsx; nodes.json `replyCrop`)

    @Test
    fun everyRegisteredNameStandsOnItsNode() {
        render(four().take(2))
        listOf(
            "header", "header.back", "header.title", "header.leave",
            "viewport", "zoom", "zoom.input",
            "pictures", "pictures.thumb:1", "pictures.thumb:2",
            "next",
        ).forEach { node(it).assertExists("replyCrop.$it") }
    }

    /** ReplyCrop.md:5, the stage 390 × 488 at the screen's edges; the board's column under it. */
    @Test
    fun theStageAndTheBlocksUnderItStandAtTheBoardsSizes() {
        render(four().take(2))
        val header = node("header").getUnclippedBoundsInRoot()
        val stage = node("viewport").getUnclippedBoundsInRoot()
        val zoom = node("zoom").getUnclippedBoundsInRoot()
        val one = node("pictures.thumb:1").getUnclippedBoundsInRoot()
        val two = node("pictures.thumb:2").getUnclippedBoundsInRoot()
        val next = node("next").getUnclippedBoundsInRoot()
        near(stage.left, 0.dp, "the stage's left")
        near(stage.width, 390.dp, "the stage's width")
        near(stage.height, 488.dp, "the stage's height")
        near(stage.top - header.bottom, 8.dp, "the header to the stage")
        near(zoom.top - stage.bottom, 12.dp, "the stage to the zoom")
        near(zoom.left, 24.dp, "the zoom's gutter")
        near(zoom.width, 342.dp, "the zoom's width")
        near(one.top - zoom.bottom, 12.dp, "the zoom to the strip")
        near(one.left, 24.dp, "the strip's gutter")
        near(one.width, 48.dp, "a thumbnail's width")
        near(one.height, 48.dp, "a thumbnail's height")
        near(two.left - one.right, 8.dp, "between the thumbnails")
        near(next.left, 24.dp, "Next's gutter")
        near(next.width, 342.dp, "Next's width")
    }

    /**
     * ReplyCrop.md:5 "the frame standing 342 × 342": at the fill a 3:2 picture
     * is laid 342 high and 513 wide, so a 50 drag moves the window 50/513. A
     * frame as wide as the stage, the post's square, would lay it 585.
     */
    @Test
    fun theFrameIsTheSquareBetweenTheGutters() {
        render(listOf(wide("a")))
        drag((-50).dp)
        val framed = next().single()
        val window = window(framed)
        assertThat(framed.crop.targetRatio).isEqualTo(1f)
        assertThat(window.width * WIDE / window.height).isWithin(NEAR).of(1f)
        assertThat(window.height).isWithin(NEAR).of(1f)
        assertThat(window.left).isWithin(NEAR).of(1f / 6f + 50f / 513f)
    }

    /** ReplyCrop.md:7 "no shape chips and no line under the zoom slider". */
    @Test
    fun noShapeChipsAndNoLineStand() {
        render(four())
        node("zoom").assertExists()
        listOf("One shape for the whole post.", "Tall 4:5", "Square 1:1", "Wide 1.91:1").forEach {
            compose.onAllNodesWithText(it).assertCountEquals(0)
        }
        listOf("shapes", "howTo").forEach { node(it).assertDoesNotExist() }
    }

    /** ReplyCrop.md:23 "no strip stands GIVEN one picture was picked". */
    @Test
    fun onePictureHasNoStrip() {
        render(listOf(wide("a")))
        node("viewport").assertExists()
        node("pictures").assertDoesNotExist()
        node("pictures.thumb:1").assertDoesNotExist()
    }

    /** ReplyCrop.md:21: a strip from two up, every picture in the caller's order. */
    @Test
    fun fourPicturesStandInAStripOfFour() {
        render(four(), first = 2)
        (1..4).forEach { node("pictures.thumb:$it").assertContentDescriptionEquals("Frame picture $it") }
        node("pictures.thumb:5").assertDoesNotExist()
    }

    // -- The header (ReplyCrop.md:55 to :69)

    @Test
    fun theHeaderWearsTheNamesItIsGivenAndReportsItsPresses() {
        render(four())
        node("header.title").assertTextEquals("Crop")
        node("header.back").assertExists()
        compose.onNodeWithTag("replyCrop.header.back").assertContentDescriptionEquals("Back to the edit")
        compose.onNodeWithTag("replyCrop.header.leave").assertContentDescriptionEquals("Leave — the edit is discarded")
        node("header.back").performClick()
        assertThat(backs to leaves).isEqualTo(1 to 0)
        node("header.leave").performClick()
        assertThat(backs to leaves).isEqualTo(1 to 1)
        assertThat(reported).isEmpty()
    }

    // -- Which picture stands, and what each keeps (ReplyCrop.md:29, :39, :41)

    @Test
    fun thePictureTheCallerNamesStandsFirst() {
        render(four(), first = 2)
        drag((-50).dp)
        assertThat(next().filter { it.reframed }.map { it.id }).containsExactly("c")
    }

    @Test
    fun aThumbnailPutsItsPictureOnTheStageAndEveryOtherKeepsItsFraming() {
        render(four())
        drag((-50).dp)
        node("pictures.thumb:3").performClick()
        drag(50.dp)
        val away = next()
        assertThat(away.filter { it.reframed }.map { it.id }).containsExactly("a", "c").inOrder()
        assertThat(window(away[0]).left).isWithin(NEAR).of(1f / 6f + 50f / 513f)
        assertThat(window(away[2]).left).isWithin(NEAR).of(1f / 6f - 50f / 513f)
        // Back on the first: it goes on from where it was left.
        node("pictures.thumb:1").performClick()
        drag((-20).dp)
        assertThat(window(next()[0]).left).isWithin(NEAR).of(1f / 6f + 70f / 513f)
    }

    // -- What Next reports

    @Test
    fun nextReportsEveryPictureInTheCallersOrder() {
        render(four(), first = 3)
        val all = next()
        assertThat(all.map { it.id }).containsExactly("a", "b", "c", "d").inOrder()
        all.forEach {
            assertThat(it.reframed).isFalse()
            assertThat(it.crop.targetRatio).isEqualTo(1f)
            assertThat(window(it).left).isWithin(NEAR).of(1f / 6f)
            assertThat(window(it).right).isWithin(NEAR).of(5f / 6f)
        }
        assertThat(reported).hasSize(1)
    }

    /** A framing handed in is where the picture opens, and unmoved it comes back as it was. */
    @Test
    fun aFramingHandedInComesBackUntouched() {
        val kept = CropSpec(1f, CropWindow(0.1f, 0.2f, 0.5f, 0.8f))
        render(listOf(wide("a", kept), wide("b")))
        val first = next()[0]
        assertThat(first.crop).isEqualTo(kept)
        assertThat(first.reframed).isFalse()
        zoomTo(5f)
        assertThat(next()[0].reframed).isTrue()
    }

    /** A picture nobody could measure is left to the exporter's own centred square, never sent whole. */
    @Test
    fun aPictureOfUnknownShapeIsReportedWithNoWindow() {
        render(listOf(wide("a"), SquareCropPicture("b", "b.jpg", null)))
        assertThat(next()[1]).isEqualTo(SquareFraming("b", CropSpec(1f), reframed = false))
    }

    // -- The limits (ReplyCrop.md:25, :43, :45, :75)

    /** A published square: its own fill is the floor, 10x that the ceiling, and nothing wider can be framed. */
    @Test
    fun aPictureIsNeverFramedWiderThanItWasHandedIn() {
        render(listOf(SquareCropPicture("held", "held.webp", 1f)))
        val range = node("zoom.input").fetchSemanticsNode().config[SemanticsProperties.ProgressBarRangeInfo].range
        assertThat(range.start).isWithin(NEAR).of(1f)
        assertThat(range.endInclusive).isWithin(NEAR).of(10f)
        // At the floor every edge of the square meets the frame's: a drag moves nothing.
        drag(80.dp)
        next().single().let {
            assertThat(it.reframed).isFalse()
            assertThat(window(it).width).isWithin(NEAR).of(1f)
        }
        zoomTo(2f)
        drag(2000.dp)
        next().single().let {
            assertThat(it.reframed).isTrue()
            assertThat(window(it).left).isWithin(NEAR).of(0f)
            assertThat(window(it).width).isWithin(NEAR).of(0.5f)
        }
        zoomTo(100f)
        assertThat(window(next().single()).width).isWithin(NEAR).of(0.1f)
        // Back at the floor the published square stands again: not a change.
        zoomTo(0f)
        assertThat(next().single().reframed).isFalse()
    }

    // -- What survives, and a short window

    @Test
    fun theFramingsAndTheStandingPictureSurviveARecreation() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Stage(four(), first = 0) }
        node("pictures.thumb:2").performClick()
        drag((-50).dp)
        restoration.emulateSavedInstanceStateRestore()
        assertThat(window(next()[1]).left).isWithin(NEAR).of(1f / 6f + 50f / 513f)
        drag((-20).dp)
        assertThat(next().filter { it.reframed }.map { it.id }).containsExactly("b")
        assertThat(window(reported.last()[1]).left).isWithin(NEAR).of(1f / 6f + 70f / 513f)
    }

    /** ReplyCrop.md:19 "Next is pinned in the foot". */
    @Test
    @Config(qualifiers = "w390dp-h480dp")
    fun nextStaysInTheFootOfAShortWindow() {
        render(four())
        node("next").assertIsDisplayed()
        node("header").assertIsDisplayed()
    }

    private fun near(actual: Dp, expected: Dp, what: String) =
        assertWithMessage(what).that(actual.value).isWithin(1f).of(expected.value)

    private companion object {
        const val WIDE = 1.5f
        const val NEAR = 2e-3f
    }
}
