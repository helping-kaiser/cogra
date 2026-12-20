// THE `Didn't sign` PAGE (DidntSign.md; `DidntSign.jsx`), line by line: the
// rows keyed by place, each part on its registered path, each state's line in
// its register, `Signing…` past 200ms with Retry gone, what a tap on a row
// opens, the empty state and the way out. The words and the paths are read
// from the board, its law and the registry, never retyped.

package com.cogra.feature.content.didntsign

import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.didntsign.DidntSignMark
import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class DidntSignScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val law = File("../../../design/designs/canonical/behavior/DidntSign.md").readText()
    private val board = File("../../../design/designs/canonical/screens/DidntSign.jsx").readText()
    private val registry = Json.parseToJsonElement(File("../../../design/designs/canonical/nodes.json").readText())
    private val nodes = registry.jsonObject["screens"]!!.jsonObject["DidntSign"]!!.jsonObject["nodes"]!!.jsonObject

    /** The keys the registry draws a path with. */
    private fun keysOf(path: String): List<String> = nodes[path]!!.jsonArray.map { it.jsonPrimitive.content }

    /** A quoted sentence of the law, after [before]. */
    private fun said(before: String, sentence: String): String {
        val found = Regex(Regex.escape(before) + " (" + Regex.escape(sentence) + ")").find(law)
        return checkNotNull(found) { "the law no longer says $sentence after $before" }.groupValues[1]
    }

    private val failedAgain by lazy { said("didntSign.unsigned.state reads", "That didn't sign.") }
    private val noWordBack by lazy {
        said("didntSign.unsigned.state reads", "Can't reach the server — this may or may not have gone through.")
    }
    private val pictureRefused by lazy { said("reads", "One picture didn't upload.") }
    private val signing by lazy { said("didntSign.unsigned.state reads", "Signing…") }
    private val empty by lazy { said("didntSign.empty reads", "Nothing here yet.") }

    private fun row(
        id: String,
        name: String = id,
        kindLine: String = "Post · now",
        line: DidntSignLine? = null,
        retry: Boolean = true,
        door: DidntSignDoor? = null,
        mark: DidntSignMark = DidntSignMark.Cover(null),
    ) = DidntSignRowUi(id, name, mark, kindLine, line, retry, door)

    private val retried = mutableListOf<String>()
    private val opened = mutableListOf<DidntSignDoor>()
    private var closed = 0

    private fun show(state: DidntSignUiState) {
        compose.setContent {
            DidntSignScreen(
                state,
                DidntSignActions(onBack = { closed++ }, onRetry = { retried += it }, onOpen = { opened += it }),
            )
        }
    }

    private fun part(index: Int, part: String) = compose.onNode(
        hasTestTag("didntSign.unsigned.$part") and hasAnyAncestor(hasTestTag("didntSign.unsigned:$index")),
        useUnmergedTree = true,
    )

    // ---- the rows --------------------------------------------------------

    @Test
    fun severalRowsStandNewestFirstKeyedByPlaceFromOneEveryPartOnItsRegisteredPath() {
        // The board's `several` chip: six rows, one of each mark.
        val marks = listOf(
            DidntSignMark.Cover("post-photo.jpg"),
            DidntSignMark.Comment,
            DidntSignMark.Cover(null),
            DidntSignMark.Person("ada", null),
            DidntSignMark.Person("sol", null),
            DidntSignMark.KeptBatch,
        )
        show(DidntSignUiState(rows = marks.mapIndexed { i, mark -> row("r$i", mark = mark) }))
        for (index in 1..6) {
            compose.onNodeWithTag("didntSign.unsigned:$index", useUnmergedTree = true).assertExists()
            for (path in listOf("mark", "name", "kind", "retry")) part(index, path).assertExists()
        }
        for (path in listOf("unsigned", "unsigned.mark", "unsigned.name", "unsigned.kind", "unsigned.retry")) {
            assertThat(keysOf("didntSign.$path")).containsExactly("1", "2", "3", "4", "5", "6").inOrder()
        }
        part(1, "name").assertTextEquals("r0")
        part(6, "name").assertTextEquals("r5")
        // A row that failed once says nothing more: no state line.
        part(1, "state").assertDoesNotExist()
    }

    @Test
    fun aRowReadsWhatItWasAboutAndItsKindAndAge() {
        show(DidntSignUiState(rows = listOf(row("a", name = "Salt maps of the coast road", kindLine = "Post · now"))))
        assertThat(board).contains("name: \"Salt maps of the coast road\", sub: \"Post · now\"")
        part(1, "name").assertTextEquals("Salt maps of the coast road")
        part(1, "kind").assertTextEquals("Post · now")
    }

    @Test
    fun aRetryThatFailedAgainReadsThatDidntSignInTheFailureVoiceWithRetryAgain() {
        show(DidntSignUiState(rows = listOf(row("a", line = DidntSignLine.FAILED_AGAIN))))
        part(1, "state").assertTextEquals(failedAgain).assert(liveRegion(LiveRegionMode.Assertive))
        part(1, "retry").assertTextEquals("Retry").assertHasClickAction()
    }

    @Test
    fun anActClosedAfterNoWordBackReadsTheNoWordBackSentence() {
        show(DidntSignUiState(rows = listOf(row("a", line = DidntSignLine.NO_WORD_BACK))))
        part(1, "state").assertTextEquals(noWordBack).assert(liveRegion(LiveRegionMode.Assertive))
        part(1, "retry").assertExists()
    }

    /** DidntSign.md:77, the board's `rows` = `upload-limited`: the short limit line in the failure voice, with Retry. */
    @Test
    fun aLimitStoppedUploadReadsTheShortLimitLineWithRetry() {
        show(DidntSignUiState(rows = listOf(row("a", line = DidntSignLine.UPLOAD_LIMITED))))
        part(1, "state").assertTextEquals("Limit reached for now.").assert(liveRegion(LiveRegionMode.Assertive))
        part(1, "retry").assertTextEquals("Retry").assertHasClickAction()
    }

    @Test
    fun theRefusedPictureReadsOnePictureDidntUploadHasNoRetryAndItsRowOpensEditProfile() {
        show(
            DidntSignUiState(
                rows = listOf(
                    row("a", line = DidntSignLine.PICTURE_REFUSED, retry = false, door = DidntSignDoor.EDIT_PROFILE),
                ),
            ),
        )
        part(1, "state").assertTextEquals(pictureRefused)
        part(1, "retry").assertDoesNotExist()
        part(1, "name").performClick()
        assertThat(opened).containsExactly(DidntSignDoor.EDIT_PROFILE)
        assertThat(retried).isEmpty()
    }

    @Test
    fun aReplysAndAnEditsRowOpensNothingRetryBeingTheirWayBack() {
        show(DidntSignUiState(rows = listOf(row("a", kindLine = "Comment · 2m"), row("b", kindLine = "Edit · 5m"))))
        for (index in 1..2) {
            part(index, "name").performClick()
            compose.onNode(
                hasTestTag("didntSign.unsigned:$index") and hasClickAction(),
                useUnmergedTree = true,
            ).assertDoesNotExist()
        }
        assertThat(opened).isEmpty()
    }

    @Test
    fun tapRetryPressesThatRowsRetry() {
        show(DidntSignUiState(rows = listOf(row("a"), row("b"))))
        part(2, "retry").performClick()
        assertThat(retried).containsExactly("b")
    }

    @Test
    fun theRunningRowsRetryIsInertUntil200msThenItReadsSigningAndRetryGoes() {
        compose.mainClock.autoAdvance = false
        show(DidntSignUiState(rows = listOf(row("a"), row("b")), running = "a"))
        compose.mainClock.advanceTimeByFrame()
        part(1, "retry").assertExists().performClick()
        assertThat(retried).isEmpty()
        part(1, "state").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(PAST_200_MS)
        part(1, "state").assertTextEquals(signing).assert(liveRegion(LiveRegionMode.Polite))
        part(1, "retry").assertDoesNotExist()
        // The other row keeps its Retry.
        part(2, "retry").assertExists()
    }

    // ---- empty and the way out -------------------------------------------

    @Test
    fun whenTheLastRowLeftThePageReadsNothingHereYetUnderItsHeader() {
        assertThat(keysOf("didntSign.empty")).containsExactly("empty")
        show(DidntSignUiState(rows = emptyList()))
        compose.onNodeWithTag("didntSign.header.title", useUnmergedTree = true).assertTextEquals("Didn't sign")
        compose.onNodeWithTag("didntSign.empty.title", useUnmergedTree = true).assertTextEquals(empty)
        compose.onNodeWithTag("didntSign.empty:empty", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("didntSign.unsigned:1", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun beforeTheStoreAnswersThePageDrawsNoRowAndNoEmptyState() {
        show(DidntSignUiState(rows = null))
        compose.onNodeWithTag("didntSign.header", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("didntSign.empty:empty", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun theHeaderBackClosesThePageAndPressesNoRetry() {
        show(DidntSignUiState(rows = listOf(row("a"))))
        compose.onNodeWithTag("didntSign.header.back", useUnmergedTree = true).performClick()
        assertThat(closed).isEqualTo(1)
        assertThat(retried).isEmpty()
        assertThat(opened).isEmpty()
        part(1, "name").assertExists().assertHasNoClickAction()
    }

    private fun liveRegion(mode: LiveRegionMode) = SemanticsMatcher.expectValue(SemanticsProperties.LiveRegion, mode)

    private companion object {
        const val PAST_200_MS = 250L
    }
}
