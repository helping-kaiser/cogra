package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ColorScheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.PreviewDarkColors
import com.cogra.core.designsystem.v2.token.PreviewLightColors
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * The entry head against its masters (`EntryHead.jsx`, `WalkDrawing.jsx`), and
 * the entrance's page that lays a sheet over the full one.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w390dp-h844dp")
class EntryHeadTest {

    @get:Rule
    val compose = createComposeRule()

    private val door = DataNode("inviteEntry")

    private fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()

    // --- the drawing ---------------------------------------------------

    @Test
    fun theStillsHoldTheirDotsAndTrails() {
        val full = entryStillFull()
        assertThat(full.trails.groupingBy { it.role }.eachCount())
            .containsExactly(WalkRole.Near, 4, WalkRole.Second, 4, WalkRole.Third, 1)
        assertThat(full.marks.last().role).isEqualTo(WalkRole.Pick)

        val quiet = entryStillQuiet()
        assertThat(quiet.trails.groupingBy { it.role }.eachCount())
            .containsExactly(WalkRole.Near, 4, WalkRole.Second, 2, WalkRole.Third, 1)
        // The picture stands where the pick would.
        assertThat(quiet.marks.map { it.role }).doesNotContain(WalkRole.Pick)
    }

    @Test
    fun aTrailStopsShortOfBothDotsAndIsDottedEvenly() {
        // From the pick to the first near dot, worked by hand: 209.43 long,
        // starting (22.5 + 14) * 1.479 out of the pick's centre.
        val first = entryStillFull().trails.first()
        assertThat(first.points.first().x).isWithin(0.1f).of(647.19f)
        assertThat(first.points.first().y).isWithin(0.1f).of(364.78f)
        assertThat(first.width).isWithin(0.001f).of(5.2f * 1.479f)
        first.points.zipWithNext { a, b ->
            assertThat(hypot(b.x - a.x, b.y - a.y)).isWithin(0.3f).of(13f * 1.479f)
        }
    }

    @Test
    fun everyDotStandsWhollyInsideItsStill() {
        listOf(entryStillFull(), entryStillQuiet()).forEach { still ->
            still.marks.forEach {
                assertWithMessage("$it").that(it.centre.x - it.radius).isAtLeast(0f)
                assertWithMessage("$it").that(it.centre.x + it.radius).isAtMost(still.width)
                assertWithMessage("$it").that(it.centre.y - it.radius).isAtLeast(0f)
                assertWithMessage("$it").that(it.centre.y + it.radius).isAtMost(still.height)
            }
        }
    }

    @Test
    fun aFieldDotCrowdingTheWalkIsLeftOut() {
        val crowded = ENTRY_WALK_QUIET.copy(
            field = listOf(
                WalkFieldDot(WalkDot(246.2f, 200f, 3f)), // under a near dot
                WalkFieldDot(WalkDot(4f, 112f, 3f)), // over the edge
                WalkFieldDot(WalkDot(51.3f, 112.8f, 3.9f)), // the set's own
            ),
        )
        val kept = walkStill(crowded, width = 1000f, height = 338.5f, dotScale = 1.183f).marks
            .filter { it.role == WalkRole.Field }
        assertThat(kept.map { it.centre }).containsExactly(Offset(51.3f, 112.8f))
    }

    @Test
    fun theWalkIsPaintedInItsRoles() {
        val still = entryStillFull()
        val colors = PreviewLightColors.walkColors(onWash = true)
        val bitmap = ImageBitmap(WIDTH, HEIGHT)
        CanvasDrawScope().draw(
            Density(1f),
            LayoutDirection.Ltr,
            Canvas(bitmap),
            Size(WIDTH.toFloat(), HEIGHT.toFloat()),
        ) { drawWalk(still, colors) }
        val pixels = bitmap.toPixelMap()
        fun at(point: Offset): Color = (WIDTH / 1000f).let { pixels[(point.x * it).toInt(), (point.y * it).toInt()] }
        assertThat(at(ENTRY_WALK_FULL.pick.let { Offset(it.x, it.y) })).isEqualTo(PreviewLightColors.primaryContainer)
        assertThat(at(ENTRY_WALK_FULL.near[0].dot.let { Offset(it.x, it.y) })).isEqualTo(PreviewLightColors.primary)
        // The trails are painted too, a dot at each point.
        assertThat(at(still.trails.first().points[2])).isEqualTo(PreviewLightColors.primary)
    }

    // --- the colours ---------------------------------------------------

    @Test
    fun theWashIsTheHeroTokenInBothThemes() {
        assertThat(washOf(PreviewLightColors)).isEqualTo(heroToken("tokens"))
        assertThat(washOf(PreviewDarkColors)).isEqualTo(heroToken("dark"))
    }

    @Test
    fun theFieldKeepsOneInkOnTheWashAndTwoOnThePlainGround() {
        val light = PreviewLightColors
        val dark = PreviewDarkColors
        assertThat(field(light, onWash = true)).isEqualTo(light.surfaceContainerHigh to light.surfaceContainerHigh)
        assertThat(field(dark, onWash = true)).isEqualTo(dark.surfaceVariant to dark.surfaceVariant)
        assertThat(field(light, onWash = false)).isEqualTo(light.surfaceContainerHighest to light.outlineVariant)
        assertThat(field(dark, onWash = false)).isEqualTo(dark.surfaceContainerHigh to dark.surfaceContainerHighest)
        assertThat(light.walkColors(true)[WalkRole.Second]).isEqualTo(light.secondaryContainer)
        assertThat(dark.walkColors(true)[WalkRole.Second]).isEqualTo(dark.inversePrimary)
    }

    private fun field(colors: ColorScheme, onWash: Boolean) =
        colors.walkColors(onWash).let { it[WalkRole.Field] to it[WalkRole.FieldAlt] }

    private fun washOf(colors: ColorScheme) =
        colors.heroWash().zip(colors.heroWashStops().map { (it * 100).roundToInt() })

    /** `--surface-hero`'s stops as the token file writes them: `#feaa81 0%, …`. */
    private fun heroToken(theme: String): List<Pair<Color, Int>> {
        val css = Json.parseToJsonElement(File("../../../design/tokens.json").readText()).jsonObject
            .getValue("files").jsonObject.values
            .firstNotNullOf { it.jsonObject[theme]?.jsonObject?.get("--surface-hero") }
            .jsonObject.getValue("resolved").jsonPrimitive.content
        return Regex("#([0-9a-f]{6}) (\\d+)%").findAll(css)
            .map { Color(0xFF000000 or it.groupValues[1].toLong(16)) to it.groupValues[2].toInt() }
            .toList()
    }

    // --- the heads in place ----------------------------------------------

    @Test
    fun theHeadsAreHiddenFromAssistiveTechnology() {
        compose.setContent { Cogra2PreviewTheme { EntryHeadFull() } }
        val head = compose.onNodeWithTag(ENTRY_HEAD_TAG, useUnmergedTree = true)
        head.assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.HideFromAccessibility))
        head.assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Text))
        // The wordmark's letters stop at the head: the tree a listener walks holds none of them.
        assertThat(compose.onNodeWithTag(ENTRY_HEAD_TAG).fetchSemanticsNode().children).isEmpty()
        assertThat(bounds(ENTRY_HEAD_TAG).height).isEqualTo(300.dp)
    }

    @Test
    fun theQuietHeadReachesPastItsGutterToTheEdges() {
        compose.setContent {
            Cogra2PreviewTheme { Box(Modifier.fillMaxWidth().padding(horizontal = 24.dp)) { EntryHeadQuiet() } }
        }
        val head = bounds(ENTRY_HEAD_TAG)
        assertThat(head.left).isEqualTo(0.dp)
        assertThat(head.width).isEqualTo(390.dp)
        assertThat(head.height).isEqualTo(132.dp)
    }

    private fun showPage(bodyHeight: Int, onWayOut: () -> Unit = {}) {
        compose.setContent {
            Cogra2PreviewTheme {
                EntrancePage(door, title = "Enter your invite", onBack = {}, lead = "CoGra is invite-only.") {
                    Spacer(Modifier.height(bodyHeight.dp))
                    EntranceWayOut("Just looking? Browse the feed →", onWayOut, testTag = "way")
                    EntranceWayOut("Forgot password?", {}, testTag = "nextWay")
                }
            }
        }
    }

    @Test
    fun theSheetStartsOverTheWashsFootAndAWayOutIsAFlushFullWidthRow() {
        showPage(bodyHeight = 100)
        assertThat(bounds(ENTRY_HEAD_TAG).top).isEqualTo(0.dp)
        compose.onNodeWithTag("inviteEntry.header").assertTopPositionInRootIsEqualTo(0.dp)
        // 48 of header, 236 of wash, 24 of the sheet's own inset.
        compose.onNodeWithTag("inviteEntry.title").assertTopPositionInRootIsEqualTo(308.dp)
        assertThat(bounds("way").left).isEqualTo(24.dp)
        assertThat(bounds("way").width).isEqualTo(342.dp)
        // Each row answers at 48 while the two stand 40 apart, as drawn.
        assertThat(bounds("way").height).isEqualTo(48.dp)
        assertThat(bounds("nextWay").top - bounds("way").top).isEqualTo(40.dp)
    }

    @Test
    fun aTallSheetScrollsWhileTheHeaderAndTheWashStay() {
        var out = 0
        showPage(bodyHeight = 900, onWayOut = { out++ })
        compose.onNodeWithTag("way").performScrollTo().performClick()
        assertThat(out).isEqualTo(1)
        assertThat(bounds("inviteEntry.title").top).isLessThan(0.dp)
        compose.onNodeWithTag("inviteEntry.header").assertTopPositionInRootIsEqualTo(0.dp)
        assertThat(bounds(ENTRY_HEAD_TAG).top).isEqualTo(0.dp)
    }

    private companion object {
        const val WIDTH = 390
        const val HEIGHT = 300
    }
}
