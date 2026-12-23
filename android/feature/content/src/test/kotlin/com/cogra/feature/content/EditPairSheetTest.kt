// The pair sheets a staged tag and a staged citation open on an EDIT, of a post
// and of a comment: TagPad.md, RefPairEdit.md, EditCompose.md:51-53 and
// CommentEdit.md:65-67, clause by clause where a JVM test can reach them. The
// sections here are live state, so what a sheet hands over is read off the edit.

package com.cogra.feature.content

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertContentDescriptionContains
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import com.cogra.core.designsystem.LocalShowExactValues
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.references.ReferenceClaim
import com.cogra.feature.content.edit.PostEditActions
import com.cogra.feature.content.edit.PostEditScreen
import com.cogra.feature.content.edit.PostEditUiState
import com.cogra.feature.content.reply.CommentEditActions
import com.cogra.feature.content.reply.CommentEditScreen
import com.cogra.feature.content.reply.CommentEditState
import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
class EditPairSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private var tags by mutableStateOf(TagSectionState())
    private var references by mutableStateOf(ReferenceSectionState())

    private fun postEdit(geek: Boolean = false) = compose.setContent {
        CompositionLocalProvider(LocalShowExactValues provides geek) {
            PostEditScreen(
                state = PostEditUiState(
                    postId = "p1",
                    body = "Salt maps",
                    tagSection = tags,
                    referenceSection = references,
                ),
                actions = PostEditActions(
                    onRemoveTag = { tags = tags.removed(it) },
                    onTuneTag = { tags = tags.tuned(it) },
                    onDoneTuningTag = { tags = tags.tuned(null) },
                    onTagRelevanceChange = { name, value -> tags = tags.withRelevance(name, value) },
                    onTagConfidenceChange = { name, value -> tags = tags.withConfidence(name, value) },
                    onRemoveReference = { references = references.removed(it) },
                    onTuneReference = { references = references.tuned(it) },
                    onDoneTuningReference = { references = references.tuned(null) },
                    onReferenceRelevanceChange = { id, value -> references = references.withRelevance(id, value) },
                    onReferenceSupportChange = { id, value -> references = references.withSupport(id, value) },
                ),
            )
        }
    }

    private fun commentEdit() = compose.setContent {
        CommentEditScreen(
            state = CommentEditState(
                commentId = "c1",
                parentTitle = "The long way home",
                body = "Almost.",
                loadedBody = "Almost.",
                loading = false,
                tagSection = tags,
                referenceSection = references,
            ),
            actions = CommentEditActions(
                onRemoveTag = { tags = tags.removed(it) },
                onTuneTag = { tags = tags.tuned(it) },
                onDoneTuningTag = { tags = tags.tuned(null) },
                onTagRelevanceChange = { name, value -> tags = tags.withRelevance(name, value) },
                onTagConfidenceChange = { name, value -> tags = tags.withConfidence(name, value) },
                onRemoveReference = { references = references.removed(it) },
                onTuneReference = { references = references.tuned(it) },
                onDoneTuningReference = { references = references.tuned(null) },
                onReferenceRelevanceChange = { id, value -> references = references.withRelevance(id, value) },
                onReferenceSupportChange = { id, value -> references = references.withSupport(id, value) },
            ),
        )
    }

    private val standingTag = TagRow("saltmaps", relevance = 0.4, confidence = 0.9)

    private fun standingTags(tuning: String? = null) {
        tags = TagSectionState(tags = listOf(standingTag), loaded = listOf(standingTag), tuning = tuning)
    }

    private fun citation(cost: Int = 1, removed: Boolean = false) = ReferenceRow(
        targetId = "p2",
        target = ReferenceTargetView.Content(
            kind = ReferenceContentKind.POST,
            id = "p2",
            title = "The long way home",
            snippet = null,
            authorHandle = "ada",
            authorDisplayName = "Ada",
            removed = removed,
        ),
        withdrawalCost = cost,
    )

    private fun standingCitation(cost: Int = 1, removed: Boolean = false, tuning: String? = "p2") {
        val row = citation(cost, removed)
        references = ReferenceSectionState(references = listOf(row), loaded = listOf(row), tuning = tuning)
    }

    /** Pressed by its action, as `ContentScreensTest` does: text measures near zero wide on the JVM. */
    private fun openTheTag() {
        compose.onNodeWithContentDescription("#saltmaps — set how it relates").performScrollTo()
            .performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun bounds(tag: String) = node(tag).getUnclippedBoundsInRoot()

    // -- A tag --

    /** TagPad.md:5, :17, :21; EditCompose.md:51. */
    @Test
    fun aStagedTagOfThePostEditOpensItsPairInTheSheet() {
        standingTags()
        postEdit()
        openTheTag()

        node("postEdit.pairSheet").assertExists()
        compose.onNodeWithTag("post_edit_tag_params").assertDoesNotExist()
        compose.onNodeWithTag("postEdit.pairSheet.pick")
            .assertContentDescriptionContains("about this +0.40, How sure you are 0.90", substring = true)
        node("postEdit.pairSheet.note").assertTextEquals("Signed with the post, as its own action.")
    }

    /** TagPad.md:19, :23; CommentEdit.md:65. */
    @Test
    fun aStagedTagOfTheCommentEditOpensTheSameSheetNamedForTheComment() {
        standingTags()
        commentEdit()
        openTheTag()

        node("comment_edit_tag_pair_sheet").assertExists()
        compose.onNodeWithTag("comment_edit_tag_params").assertDoesNotExist()
        compose.onNodeWithText("Signed with the comment, as its own action.").assertExists()
        compose.onNodeWithText("Signed with the post, as its own action.").assertDoesNotExist()
        compose.onNodeWithText("Un-tag").assertExists()
    }

    /** TagPad.md:25, :33: the drag stays in the sheet, never below the floor, until Done hands it over. */
    @Test
    fun theTagsPairIsTheEditsOnlyFromDone() {
        standingTags(tuning = "saltmaps")
        postEdit()
        repeat(2) { node("postEdit.pairSheet.pad.field.square").performTouchInput { swipeLeft() } }
        assertThat(tags.tags).containsExactly(standingTag)

        compose.onNodeWithTag("postEdit.pairSheet.done").performClick()

        assertThat(tags.tags.single().relevance).isEqualTo(0.01)
        assertThat(tags.tags.single().confidence).isEqualTo(0.9)
        node("postEdit.pairSheet").assertDoesNotExist()
    }

    /** TagPad.md:31: the withdrawal the chip's × stages, by its second door, and nothing asks. */
    @Test
    fun unTagStagesTheWithdrawalAndClosesTheSheet() {
        standingTags(tuning = "saltmaps")
        postEdit()
        compose.onNodeWithTag("postEdit.pairSheet.untag").assertTextEquals("Un-tag").performClick()

        node("postEdit.pairSheet").assertDoesNotExist()
        assertThat(tags.removes).containsExactly(standingTag)
        assertThat(tags.changeCount).isEqualTo(1)
        compose.onNodeWithText("Withdrawn: #saltmaps").assertExists()
    }

    @Test
    fun unTagStagesTheWithdrawalOnTheCommentEditToo() {
        standingTags(tuning = "saltmaps")
        commentEdit()
        compose.onNodeWithText("Un-tag").performClick()

        node("comment_edit_tag_pair_sheet").assertDoesNotExist()
        assertThat(tags.removes).containsExactly(standingTag)
        compose.onNodeWithText("Withdrawn: #saltmaps").assertExists()
    }

    /** TagPad.jsx: a tag nothing has signed yet has nothing to withdraw, so its sheet is the composer's. */
    @Test
    fun aTagPickedInThisEditCarriesNoUnTag() {
        tags = TagSectionState(tags = listOf(TagRow("coastroad")), tuning = "coastroad")
        postEdit()

        node("postEdit.pairSheet").assertExists()
        compose.onNodeWithText("Un-tag").assertDoesNotExist()
    }

    /** nodes.json registers TagPad's sheet under `postEdit.pairSheet`; every part wears its name. */
    @Test
    fun thePostEditsTagSheetWearsItsRegisteredNodes() {
        val registry = Json.parseToJsonElement(File("../../../design/designs/canonical/nodes.json").readText())
        val registered = registry.jsonObject["screens"]!!.jsonObject["TagPad"]!!.jsonObject["nodes"]!!
            .jsonObject.keys.filter { it.startsWith("postEdit.pairSheet") }
        assertThat(registered).contains("postEdit.pairSheet.untag")
        standingTags(tuning = "saltmaps")
        postEdit(geek = true)
        registered.forEach { node(it).assertExists() }
    }

    /** TagPad.jsx:193-200: the line over the row, 10 apart; Un-tag pushed left, Done kept right. */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun theLineStandsOverTheRowOfUnTagAndDone() {
        standingTags(tuning = "saltmaps")
        postEdit()
        val note = bounds("postEdit.pairSheet.note")
        val untag = bounds("postEdit.pairSheet.untag")
        val done = bounds("postEdit.pairSheet.done")

        assertThat((done.top - note.bottom).value).isWithin(0.5f).of(10f)
        assertThat(untag.top.value).isWithin(0.5f).of(done.top.value)
        assertThat(untag.left.value).isWithin(0.5f).of(24f)
        assertThat(done.right.value).isWithin(0.5f).of(411f - 24f)
    }

    /** TagPad.md:7: at most 88% of the screen, Done inside a 360 by 640 one. */
    @Test
    @Config(qualifiers = "w360dp-h640dp")
    fun theTagSheetStandsInsideASmallScreen() {
        standingTags(tuning = "saltmaps")
        postEdit()
        val sheet = bounds("postEdit.pairSheet")

        assertThat((sheet.bottom - sheet.top).value).isAtMost(640f * 0.88f)
        assertThat(bounds("postEdit.pairSheet.done").bottom.value).isAtMost(640f)
    }

    // -- A citation --

    /** RefPairEdit.md:5, :9; EditCompose.md:53. The cost follows the line (copy-voice). */
    @Test
    fun aStagedCitationOfThePostEditOpensItsPairInTheSheet() {
        standingCitation(tuning = null)
        postEdit()
        compose.onNodeWithContentDescription("The long way home — @ada — set how it relates")
            .performScrollTo().performClick()

        node("post_edit_reference_pair_sheet").assertExists()
        compose.onNodeWithTag("post_edit_reference_params").assertDoesNotExist()
        compose.onNodeWithText("Signed with the post, as its own action. Removing it signs 1 thing.").assertExists()
    }

    /** RefPairEdit.md:7, :11; CommentEdit.md:67; copy-voice "Removing it signs 3 things." */
    @Test
    fun aStagedCitationOfTheCommentEditIsNamedForTheComment() {
        standingCitation(cost = 3)
        commentEdit()

        node("comment_edit_reference_pair_sheet").assertExists()
        compose.onNodeWithTag("comment_edit_reference_params").assertDoesNotExist()
        compose.onNodeWithText("Signed with the comment, as its own action. Removing it signs 3 things.")
            .assertExists()
    }

    /** RefPairEdit.jsx:29-42: the withdrawal the row's × stages, at its real count, and nothing asks. */
    @Test
    fun removeCitationStagesTheWithdrawalAndClosesTheSheet() {
        standingCitation(cost = 3)
        postEdit()
        compose.onNodeWithText("Remove citation").performClick()

        node("post_edit_reference_pair_sheet").assertDoesNotExist()
        assertThat(references.changeCount).isEqualTo(3)
        compose.onNodeWithText("Withdrawn: The long way home — @ada").assertExists()
    }

    @Test
    fun removeCitationStagesTheWithdrawalOnTheCommentEditToo() {
        standingCitation()
        commentEdit()
        compose.onNodeWithText("Remove citation").performClick()

        node("comment_edit_reference_pair_sheet").assertDoesNotExist()
        assertThat(references.changeCount).isEqualTo(1)
    }

    /** A citation picked in this edit has no record to remove and no cost to say. */
    @Test
    fun aCitationPickedInThisEditCarriesNoRemoval() {
        references = ReferenceSectionState(references = listOf(citation()), tuning = "p2")
        commentEdit()

        compose.onNodeWithText("Signed with the comment, as its own action.").assertExists()
        compose.onNodeWithText("Remove citation").assertDoesNotExist()
    }

    /** RefPairEdit.md:27: a pick never moved stages nothing. */
    @Test
    fun doneOnAnUnmovedCitationStagesNothing() {
        standingCitation()
        postEdit()
        compose.onNodeWithTag("post_edit_reference_pair_done").performClick()

        node("post_edit_reference_pair_sheet").assertDoesNotExist()
        assertThat(references.changeCount).isEqualTo(0)
    }

    // -- The pick over a standing citation --

    private val cited = "The long way home — @ada"

    private fun standingAt(row: ReferenceRow) {
        references = ReferenceSectionState(references = listOf(row), loaded = listOf(row), tuning = "p2")
    }

    /** The field's non-drag route, by the name the board gives it. */
    private fun openTheExactRoute(prefix: String = "post_edit") {
        val actions = node("${prefix}_reference_pair_field").fetchSemanticsNode()
            .config[SemanticsActions.CustomActions]
        compose.runOnIdle { actions.single { it.label == "Set exact values for $cited" }.action() }
    }

    private fun slide(tag: String, value: Float) =
        compose.onNodeWithTag(tag).performSemanticsAction(SemanticsActions.SetProgress) { it(value) }

    /** RefPairEdit.md:3; RefPairEdit.jsx's `Current`, `Your pick`, `Resulting`, spoken by the axes. */
    @Test
    fun theSheetOpensAtTheOriginBetweenWhatStandsAndWhatItComesTo() {
        standingAt(citation().copy(relevance = 0.4, support = -0.2, rawRelevance = 0.4, rawSupport = -0.2))
        postEdit(geek = true)

        node("post_edit_reference_pair_current").assertContentDescriptionEquals(
            "Current: How much it leans on this +0.40, For or against −0.20",
        )
        node("post_edit_reference_pair_readout").assertContentDescriptionEquals(
            "Your pick: How much it leans on this +0.00, For or against +0.00",
        )
        node("post_edit_reference_pair_landing").assertContentDescriptionEquals(
            "Resulting: How much it leans on this +0.40, For or against −0.20",
        )
        node("post_edit_reference_pair_current_pair").assertExists()
        node("post_edit_reference_pair_landing_pair").assertExists()
    }

    /** RefPairEdit.jsx: what stands and the pick over the field, what it comes to under it. */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun theReadoutsStandOverAndUnderTheField() {
        standingCitation()
        postEdit()
        val current = bounds("post_edit_reference_pair_current")
        val pick = bounds("post_edit_reference_pair_readout")
        val field = bounds("post_edit_reference_pair_field")
        val landing = bounds("post_edit_reference_pair_landing")

        assertThat((pick.top - current.bottom).value).isWithin(0.5f).of(8f)
        assertThat(field.top.value).isGreaterThan(pick.bottom.value)
        assertThat(landing.top.value).isGreaterThan(field.bottom.value)
        assertThat(bounds("post_edit_reference_pair_foot").top.value).isGreaterThan(landing.bottom.value)
    }

    /**
     * RefPairEdit.md:13-15, :25: 0.10 + 0.20 = 0.30. The route keeps the
     * readouts and Done, and what Done stages is the 0.20.
     */
    @Test
    fun theExactRouteStagesThePickAndNotWhatItComesTo() {
        standingCitation()
        postEdit()
        openTheExactRoute()
        node("post_edit_reference_pair_field").assertDoesNotExist()
        slide("post_edit_reference_pair_exact_directed", 0.2f)

        node("post_edit_reference_pair_readout")
            .assertContentDescriptionContains("leans on this +0.20, For or against +0.00", substring = true)
        node("post_edit_reference_pair_landing")
            .assertContentDescriptionContains("leans on this +0.30, For or against +0.10", substring = true)
        assertThat(references.changeCount).isEqualTo(0)
        compose.onNodeWithTag("post_edit_reference_pair_done").performClick()

        node("post_edit_reference_pair_sheet").assertDoesNotExist()
        assertThat(references.adds.single().toClaim()).isEqualTo(ReferenceClaim("p2", 0.2, 0.0))
        assertThat(references.references.single().relevance).isEqualTo(0.3)
    }

    /** RefPairEdit.md:15: typed values one tap away, in the same place, over the same pick. */
    @Test
    @Config(qualifiers = "w411dp-h891dp")
    fun typedValuesMoveTheSamePickOnTheCommentEditToo() {
        standingAt(citation().copy(relevance = 0.9, rawRelevance = 0.9))
        commentEdit()
        openTheExactRoute("comment_edit")
        compose.onNodeWithText("Type exact values").performClick()
        compose.onNodeWithTag("comment_edit_reference_pair_typed_directed").performTextReplacement("0.5")
        // Nothing a number can be read from moves nothing.
        compose.onNodeWithTag("comment_edit_reference_pair_typed_interest").performTextReplacement("-")

        // 0.90 + 0.50 = 1.40, clipped to 1.00.
        node("comment_edit_reference_pair_landing")
            .assertContentDescriptionContains("leans on this +1.00, For or against +0.10", substring = true)
        compose.onNodeWithTag("comment_edit_reference_pair_done").performClick()
        assertThat(references.adds.single().toClaim()).isEqualTo(ReferenceClaim("p2", 0.5, 0.0))
    }

    /** The master's words where the pick leaves no pair to read: 0.10 - 0.10 = 0 on one number, then on both. */
    @Test
    fun aPickThatLandsOnZeroSaysSoInTheMastersWords() {
        standingCitation()
        postEdit()
        openTheExactRoute()
        slide("post_edit_reference_pair_exact_interest", -0.1f)
        node("post_edit_reference_pair_landing").assertContentDescriptionEquals(
            "Resulting: For it, no interest either way — this won't shape anyone's feed.",
        )
        slide("post_edit_reference_pair_exact_directed", -0.1f)
        node("post_edit_reference_pair_landing").assertContentDescriptionEquals("This takes you back to zero.")
    }

    /** RefPairEdit.md:3 on every opening, an edit that already holds a pick included. */
    @Test
    fun aSecondOpeningStartsAtTheOriginOverWhatStillStands() {
        standingCitation()
        references = references.withRelevance("p2", 0.2).withSupport("p2", 0.0)
        postEdit()

        node("post_edit_reference_pair_current")
            .assertContentDescriptionContains("leans on this +0.10, For or against +0.10", substring = true)
        node("post_edit_reference_pair_readout")
            .assertContentDescriptionContains("leans on this +0.00, For or against +0.00", substring = true)
        compose.onNodeWithTag("post_edit_reference_pair_done").performClick()
        assertThat(references.adds.single().toClaim()).isEqualTo(ReferenceClaim("p2", 0.2, 0.0))
    }

    /** A citation picked in this edit opens the composer's `RefPair`: one readout, at its own pair. */
    @Test
    fun aCitationPickedInThisEditOpensAtItsOwnPair() {
        references = ReferenceSectionState(references = listOf(citation()), tuning = "p2")
        postEdit()

        node("post_edit_reference_pair_readout")
            .assertContentDescriptionContains("leans on this +0.10, For or against +0.10", substring = true)
        node("post_edit_reference_pair_current").assertDoesNotExist()
        node("post_edit_reference_pair_landing").assertDoesNotExist()
    }

    /** RefPairEdit.md:17, :21, :23. */
    @Test
    fun aRemovedTargetKeepsItsSheetAndIsNamedByTheMark() {
        standingCitation(removed = true, tuning = null)
        postEdit()
        compose.onNodeWithContentDescription("Post, Removed by its author — set how it relates")
            .performScrollTo().performClick()

        compose.onNodeWithText("Post, Removed by its author").assertExists()
        compose.onNodeWithText("The long way home", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Remove citation").assertExists()
        compose.onNodeWithTag("post_edit_reference_pair_done").assertExists()
    }

    /** RefPairEdit.jsx:117: the raised height class, 88%. */
    @Test
    @Config(qualifiers = "w360dp-h640dp")
    fun theCitationSheetStandsInsideASmallScreen() {
        standingCitation(cost = 3)
        commentEdit()
        val sheet = bounds("comment_edit_reference_pair_sheet")

        assertThat((sheet.bottom - sheet.top).value).isAtMost(640f * 0.88f)
        assertThat(bounds("comment_edit_reference_pair_done").bottom.value).isAtMost(640f)
    }
}
