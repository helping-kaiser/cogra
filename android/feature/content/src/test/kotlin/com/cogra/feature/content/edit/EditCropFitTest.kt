package com.cogra.feature.content.edit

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
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.domain.compose.DraftShape
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.feature.content.wizard.PickedAsset
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The post's crop and the cover's, which share their stage and their framing
 * with the comment's: a framing means the same at every width and after a
 * recreation, and the stage fits the window (ComposeCrop.md, CoverCrop.md,
 * ComposeCropShort.md).
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1000dp")
class EditCropFitTest {

    @get:Rule
    val compose = createComposeRule()

    private var specs: Map<String, CropSpec> = emptyMap()
    private var cover: CropSpec? = null
    private var framing by mutableStateOf(0)

    @Composable
    private fun Post(shape: DraftShape = DraftShape.Square) = Stage(
        EditCrop.Pictures(
            picked = listOf(PickedAsset("a", WIDE), PickedAsset("b", WIDE), PickedAsset("c", WIDE)),
            shape = shape,
            locked = false,
            framingIndex = framing,
        ),
    )

    @Composable
    private fun Cover() = Stage(EditCrop.Cover(PickedAsset("face", WIDE), ratio = 1f))

    @Composable
    private fun Stage(crop: EditCrop) {
        Cogra2PreviewTheme {
            EditCropStage(
                crop = crop,
                actions = EditCropActions(
                    onBack = {},
                    onLeave = {},
                    onNext = {},
                    onFrameAsset = { framing = it },
                    onCropsChanged = { specs = it },
                    onCoverCropChanged = { cover = it },
                ),
                leaveLabel = "Leave",
                testTagPrefix = "post_edit",
            )
        }
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun bounds(tag: String): DpRect = node(tag).getUnclippedBoundsInRoot()

    private fun drag(tag: String, by: Dp) {
        node(tag).performTouchInput {
            down(center)
            moveBy(Offset(by.toPx(), 0f))
            up()
        }
        compose.waitForIdle()
    }

    private fun zoomTo(prefix: String, share: Float) {
        node("$prefix.zoom.input").performSemanticsAction(SemanticsActions.SetProgress) { it(share) }
        compose.waitForIdle()
    }

    private fun window(spec: CropSpec?): CropWindow = requireNotNull(requireNotNull(spec).window)

    private fun same(actual: CropWindow, expected: CropWindow) {
        assertThat(actual.left).isWithin(EXACT).of(expected.left)
        assertThat(actual.top).isWithin(EXACT).of(expected.top)
        assertThat(actual.right).isWithin(EXACT).of(expected.right)
        assertThat(actual.bottom).isWithin(EXACT).of(expected.bottom)
    }

    // -- The framing

    @Test
    fun thePostsFramingsSurviveARecreation() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Post() }
        zoomTo("composeCrop", 2f)
        drag("composeCrop.viewport", 2000.dp)
        node("composeCrop.pictures.thumb:2").performClick()
        // The second picture on the stage moves by what the finger moved: 411 square, laid 616.5 wide.
        drag("composeCrop.viewport", (-50).dp)
        assertThat(window(specs["b"]).left).isWithin(2e-3f).of(1f / 6f + 50f / 616.5f)
        val before = specs
        restoration.emulateSavedInstanceStateRestore()
        assertThat(specs.keys).isEqualTo(before.keys)
        before.forEach { (id, spec) -> same(window(specs[id]), window(spec)) }
    }

    @Test
    fun theCoversFramingSurvivesARecreation() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { Cover() }
        zoomTo("coverCrop", 2f)
        drag("coverCrop.viewport", 2000.dp)
        val before = window(cover)
        assertThat(before.left).isWithin(EXACT).of(0f)
        restoration.emulateSavedInstanceStateRestore()
        same(window(cover), before)
    }

    @Test
    @Config(qualifiers = "w800dp-h1400dp")
    fun aWidthChangeMovesNeitherThePostsFillNorTheCovers() {
        var column by mutableStateOf(800.dp)
        var post by mutableStateOf(true)
        compose.setContent { Box(Modifier.width(column)) { if (post) Post() else Cover() } }
        val fill = CropWindow(1f / 6f, 0f, 5f / 6f, 1f)
        // A press and a drag down: the author's touch, and nothing to move by.
        touchWithoutMoving("composeCrop.viewport")
        column = 411.dp
        compose.waitForIdle()
        same(window(specs["a"]), fill)
        post = false
        column = 800.dp
        compose.waitForIdle()
        touchWithoutMoving("coverCrop.viewport")
        column = 411.dp
        compose.waitForIdle()
        same(window(cover), fill)
    }

    /** Past the slop straight down: at the fill a wide picture has no room there. */
    private fun touchWithoutMoving(tag: String) {
        node(tag).performTouchInput {
            down(center)
            moveBy(Offset(0f, 80.dp.toPx()))
            up()
        }
        compose.waitForIdle()
    }

    // -- The stage fits the window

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

    private fun assertCapped(prefix: String, column: Dp, last: String) {
        val stage = bounds("$prefix.viewport")
        println("$prefix stage in a $column column: ${stage.width} x ${stage.height}")
        assertThat(stage.width.value).isLessThan(column.value - 1f)
        assertThat(stage.width.value / stage.height.value).isWithin(5e-3f).of(390f / 488f)
        near(stage.left + stage.width / 2, column / 2, "the stage's middle")
        near(bounds("$prefix.zoom").width, column - 48.dp, "the zoom's width")
        near(bounds("$prefix.zoom").height, 48.dp, "the zoom's height")
        // The drawn pill or its 48 target: 12 to 16 above it.
        near(bounds("$prefix.next").top - bounds(last).bottom, 14.dp, "the last block to Next", within = 3f)
        assertThat(scrollRange()).isEqualTo(0f)
        listOf("$prefix.zoom", last, "$prefix.next").forEach { node(it).assertIsDisplayed() }
    }

    /** ComposeCropShort: 672 x 720, the shape row, the line and the strip around the stage. */
    @Test
    @Config(qualifiers = "w672dp-h720dp")
    fun thePostsStageFitsTheBoardsShortWindow() {
        compose.setContent { Post() }
        assertCapped("composeCrop", 672.dp, last = "composeCrop.pictures.thumb:1")
        node("composeCrop.shapes").assertIsDisplayed()
        node("composeCrop.howTo").assertIsDisplayed()
        // The post's square runs the capped stage's full width.
        val frame = bounds("composeCrop.viewport").width.value
        drag("composeCrop.viewport", (-30).dp)
        assertThat(window(specs["a"]).left).isWithin(2e-3f).of(1f / 6f + 30f / (frame * WIDE))
    }

    @Test
    @Config(qualifiers = "w411dp-h640dp")
    fun thePostsStageFitsAShortPhone() {
        compose.setContent { Post() }
        assertCapped("composeCrop", 411.dp, last = "composeCrop.pictures.thumb:1")
    }

    @Test
    @Config(qualifiers = "w672dp-h720dp")
    fun theCoversStageFitsTheBoardsShortWindow() {
        compose.setContent { Cover() }
        assertCapped("coverCrop", 672.dp, last = "coverCrop.zoom")
        val stage = bounds("coverCrop.viewport").width.value
        drag("coverCrop.viewport", (-30).dp)
        // The gutters are 24, and scale with a stage narrower than the board's.
        val square = stage - 48f * minOf(1f, stage / 390f)
        assertThat(window(cover).left).isWithin(2e-3f).of(1f / 6f + 30f / (square * WIDE))
    }

    @Test
    @Config(qualifiers = "w672dp-h400dp")
    fun thePostsStageNeverStandsUnderItsFloor() {
        compose.setContent { Post() }
        near(bounds("composeCrop.viewport").height, 240.dp, "the floor")
        assertThat(scrollRange()).isGreaterThan(0f)
        scrollPageToItsEnd()
        compose.onNodeWithTag("composeCrop.pictures.thumb:1").assertIsDisplayed()
        node("composeCrop.next").assertIsDisplayed()
    }

    private fun near(actual: Dp, expected: Dp, what: String, within: Float = 1f) =
        assertWithMessage(what).that(actual.value).isWithin(within).of(expected.value)

    private companion object {
        const val WIDE = 1.5f
        const val EXACT = 1e-5f
    }
}
