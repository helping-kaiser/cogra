package com.cogra.feature.content.reply

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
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
import androidx.compose.ui.test.performScrollTo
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

    // -- One framing at every width (ReplyCrop.md:29, :47)

    private fun squares() = listOf(SquareCropPicture("a", "a.webp", 1f), SquareCropPicture("b", "b.webp", 1f))

    /** A 411 column is where a phone stands; the recreation is a theme change or a process death. */
    @Test
    @Config(qualifiers = "w411dp-h900dp")
    fun aPublishedSquareOnlyTouchedIsStillPublishedAfterARecreation() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Stage(squares(), first = 0) }
        // At the fill nothing moves, but the drag is the author's.
        drag(80.dp)
        node("pictures.thumb:2").performClick()
        restoration.emulateSavedInstanceStateRestore()
        next().forEach {
            assertWithMessage(it.id).that(it.reframed).isFalse()
            assertThat(window(it).left).isWithin(EXACT).of(0f)
            assertThat(window(it).top).isWithin(EXACT).of(0f)
            assertThat(window(it).right).isWithin(EXACT).of(1f)
            assertThat(window(it).bottom).isWithin(EXACT).of(1f)
        }
    }

    @Test
    @Config(qualifiers = "w411dp-h900dp")
    fun aRealFramingSurvivesARecreationExactly() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Stage(squares(), first = 0) }
        zoomTo(2f)
        drag(2000.dp)
        node("pictures.thumb:2").performClick()
        val before = next()
        assertThat(window(before[0]).left).isWithin(EXACT).of(0f)
        assertThat(window(before[0]).right).isWithin(EXACT).of(0.5f)
        restoration.emulateSavedInstanceStateRestore()
        assertThat(next()).isEqualTo(before)
    }

    @Test
    @Config(qualifiers = "w800dp-h1200dp")
    fun aWidthChangeLeavesAnUntouchedFillAlone() {
        var width by mutableStateOf(800.dp)
        compose.setContent { Box(Modifier.width(width)) { Stage(squares(), first = 0) } }
        drag(80.dp)
        width = 411.dp
        compose.waitForIdle()
        next().forEach {
            assertWithMessage(it.id).that(it.reframed).isFalse()
            assertThat(window(it).left).isWithin(EXACT).of(0f)
            assertThat(window(it).right).isWithin(EXACT).of(1f)
        }
    }

    // -- The stage fits the window (ReplyCrop.md:13, :15, :17)

    private fun scrollRange(): Float = compose
        .onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))
        .fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue()

    /** The page to its end: a thumbnail's own nearest scroll is the strip's, sideways. */
    private fun scrollPageToItsEnd() {
        val end = scrollRange()
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))
            .performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, end) }
        compose.waitForIdle()
    }

    /** The stage takes what the blocks leave, all of it: 12 from the strip to Next, and nothing scrolls. */
    private fun assertCappedStage(column: Dp) {
        val stage = node("viewport").getUnclippedBoundsInRoot()
        val zoom = node("zoom").getUnclippedBoundsInRoot()
        val thumb = node("pictures.thumb:1").getUnclippedBoundsInRoot()
        val next = node("next").getUnclippedBoundsInRoot()
        println("capped stage in a $column column: ${stage.width} x ${stage.height}, next at ${next.top}")
        assertThat(stage.width.value).isLessThan(column.value - 1f)
        assertThat(stage.width.value / stage.height.value).isWithin(5e-3f).of(390f / 488f)
        near(stage.left + stage.width / 2, column / 2, "the stage's middle")
        near(zoom.top - stage.bottom, 12.dp, "the stage to the zoom")
        near(zoom.width, column - 48.dp, "the zoom's width")
        near(zoom.height, 48.dp, "the zoom's height")
        near(thumb.top - zoom.bottom, 12.dp, "the zoom to the strip")
        near(thumb.height, 48.dp, "a thumbnail")
        near(next.top - thumb.bottom, 14.dp, "the strip to Next, the drawn pill or its 48 target", within = 3f)
        assertThat(scrollRange()).isEqualTo(0f)
        listOf("zoom", "pictures.thumb:1", "next").forEach { node(it).assertIsDisplayed() }
    }

    /** The frame scales with the stage: 342 of the board's 390, its gutters never past 24. */
    private fun assertFrameScalesWithTheStage() {
        val stage = node("viewport").getUnclippedBoundsInRoot().width.value
        val frame = stage - 48f * minOf(1f, stage / 390f)
        drag((-30).dp)
        assertThat(window(next()[0]).left).isWithin(NEAR).of(1f / 6f + 30f / (frame * WIDE))
    }

    /** ComposeCropShort's window. */
    @Test
    @Config(qualifiers = "w672dp-h720dp")
    fun theStageFitsTheBoardsShortWindow() {
        render(four())
        assertCappedStage(672.dp)
        assertFrameScalesWithTheStage()
    }

    @Test
    @Config(qualifiers = "w411dp-h640dp")
    fun theStageFitsAShortPhone() {
        render(four())
        assertCappedStage(411.dp)
        assertFrameScalesWithTheStage()
    }

    /** Under the floor the page scrolls, and only then. */
    @Test
    @Config(qualifiers = "w672dp-h400dp")
    fun theStageNeverStandsUnderItsFloor() {
        render(four())
        near(node("viewport").getUnclippedBoundsInRoot().height, 240.dp, "the floor")
        assertThat(scrollRange()).isGreaterThan(0f)
        node("next").assertIsDisplayed()
        scrollPageToItsEnd()
        compose.onNodeWithTag("replyCrop.pictures.thumb:1").assertIsDisplayed()
        compose.onNodeWithTag("replyCrop.zoom.input").performScrollTo().assertIsDisplayed()
        node("next").assertIsDisplayed()
    }

    // -- A list that arrives late (ReplyCrop.md:39)

    @Test
    fun thePictureNamedFirstStandsAlsoWhenTheListArrivesLate() {
        var pictures by mutableStateOf(emptyList<SquareCropPicture>())
        compose.setContent { Stage(pictures, first = 2) }
        compose.waitForIdle()
        pictures = four()
        compose.waitForIdle()
        drag((-50).dp)
        assertThat(next().filter { it.reframed }.map { it.id }).containsExactly("c")
        // Once it stands it stays, whoever joins in front of it.
        pictures = listOf(wide("z")) + four()
        compose.waitForIdle()
        drag((-20).dp)
        assertThat(next().filter { it.reframed }.map { it.id }).containsExactly("c")
    }

    private fun near(actual: Dp, expected: Dp, what: String, within: Float = 1f) =
        assertWithMessage(what).that(actual.value).isWithin(within).of(expected.value)

    private companion object {
        const val WIDE = 1.5f
        const val NEAR = 2e-3f
        const val EXACT = 1e-5f
    }
}
