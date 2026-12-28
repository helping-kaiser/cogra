// The feed's filter as the reader meets it, compiled from the sidecars' lines:
// the band's trigger (Feed.md / FeedCover.md `feed.band.filterTrigger`;
// FeedNarrowed.md, FeedSheet.md:63-71, :83), the sheet over the feed
// and its Done (FeedSheet.md:95-107), FeedNothing (FeedNothing.md), and the
// other kinds' cards in the list (FeedKinds.md). Mutations are the host's
// callbacks; the reader default is device-only, so nothing here is sent.

package com.cogra.feature.content

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.feed.FeedOrder
import com.cogra.domain.feed.PeopleScope
import com.cogra.domain.feed.PeopleSign
import com.cogra.domain.testing.TestTagged
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testTagCardTopic
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h4000dp")
class FeedFilterScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val applied = mutableListOf<FeedFilter>()
    private var postsAgain = 0

    private fun render(state: FeedUiState) {
        compose.setContent {
            FeedScreen(
                state = state,
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                filter = FeedFilterCallbacks(
                    onApply = { applied += it },
                    onShowPostsAgain = { postsAgain++ },
                ),
            )
        }
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private val trigger get() = node("feed.band.filterTrigger")

    private fun spoken(name: String) =
        SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf(name))

    // ── THE TRIGGER (FeedNarrowed.md, FeedSheet.md) ────────

    @Test
    fun theTriggerReadsPostsAtTheDefaultAndCarriesNoGlyph() {
        render(FeedUiState(loading = false))
        trigger.assertIsDisplayed()
        compose.onNodeWithText("Posts").assertIsDisplayed()
    }

    // FeedSheet.md:83 — "the trigger's spoken name is its reading followed by what your feed shows".
    @Test
    fun theTriggersSpokenNameIsItsReadingThenItsPurpose() {
        render(FeedUiState(loading = false))
        compose.onNode(spoken("Posts, what your feed shows")).assertIsDisplayed()
    }

    @Test
    fun theTriggerSpeaksTheDeviationsFromTheReadersDefault() {
        val readers = FeedFilter.DEFAULT.copy(order = FeedOrder.NEWEST)
        render(FeedUiState(loading = false, filter = FeedFilter.DEFAULT, readerDefault = readers))
        // Back toward the app's default reads like any other deviation (FeedSheet.md:65).
        compose.onNodeWithText("Posts · ranked").assertIsDisplayed()
    }

    @Test
    fun theTriggerReadsSettledOnlyAndTheBorrowedPeoplesName() {
        val narrowed = FeedFilter.DEFAULT.copy(people = PeopleScope.YOUR_PEOPLE, peopleSign = PeopleSign.FOR)
        render(FeedUiState(loading = false, filter = narrowed, borrowedHandle = "mira"))
        // `Posts · @mira's people, for` outgrows the 154 budget: the count (FeedSheet.md, borrowed view).
        compose.onNodeWithText("Posts · 1 change").assertIsDisplayed()
    }

    // ── THE SHEET OVER THE FEED (FeedSheet.md) ───────────────────────────

    @Test
    fun theTriggerOpensTheSheetStagedFromWhatTheFeedShows() {
        render(FeedUiState(loading = false, filter = FeedFilter.DEFAULT.copy(order = FeedOrder.NEWEST)))
        trigger.performClick()
        node("feed.filterSheet").assertIsDisplayed()
        node("feed.filterSheet.order.picker.newestOption").assertIsSelected()
    }

    // FeedSheet.md:29 + :95 — taps stage, the feed never moves before Done; Done
    // with changes hands the staged filter over once and says the new name.
    @Test
    fun doneWithChangesCommitsOnceSaysTheNewNameAndReturnsFocus() {
        render(FeedUiState(loading = false))
        trigger.performClick()
        node("feed.filterSheet.order.picker.newestOption").performClick()
        assertThat(applied).isEmpty()

        node("feed.filterSheet.foot.done").performClick()

        assertThat(applied).containsExactly(FeedFilter.DEFAULT.copy(order = FeedOrder.NEWEST))
        compose.onAllNodesWithTag("feed.filterSheet", useUnmergedTree = true).assertCountEquals(0)
        node(FEED_FILTER_STATUS).assert(spoken("Posts · newest, what your feed shows"))
        // The focus lands on the control the trigger is — its 48dp target, named by
        // its reading (the host here holds its filter, so it still reads Posts).
        compose.onNode(spoken("Posts, what your feed shows")).assertIsFocused()
    }

    // FeedSheet.md:103 — "WHEN tap Done GIVEN … nothing changed -> … NEVER the feed re-queries".
    @Test
    fun doneUnchangedCommitsNothingAndSaysNothing() {
        render(FeedUiState(loading = false))
        trigger.performClick()
        node("feed.filterSheet.foot.done").performClick()
        assertThat(applied).isEmpty()
        node(FEED_FILTER_STATUS).assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.ContentDescription))
    }

    // FeedSheet.md:53 — "WHEN tap Reset -> the sheet stages the reader's default AND NEVER the feed re-queries".
    @Test
    fun resetStagesTheReadersDefaultNeverCoGras() {
        val readers = FeedFilter.DEFAULT.copy(order = FeedOrder.NEWEST)
        val tagsOnly = FeedFilter.DEFAULT.copy(kinds = setOf(FeedKind.TAG))
        render(FeedUiState(loading = false, filter = tagsOnly, readerDefault = readers))
        trigger.performClick()
        node("feed.filterSheet.foot.reset").performClick()
        assertThat(applied).isEmpty()
        node("feed.filterSheet.foot.done").performClick()
        assertThat(applied).containsExactly(readers)
    }

    // `One tag` is retired (round 88): the feed's sheet carries no tag section.
    @Test
    fun theFeedsSheetCarriesNoTagSection() {
        render(FeedUiState(loading = false))
        trigger.performClick()
        node("feed.filterSheet.people").assertExists()
        compose.onAllNodesWithTag("feed.filterSheet.tags", useUnmergedTree = true).assertCountEquals(0)
    }

    // ── FEEDNOTHING (FeedNothing.md) ─────────────────────────────────────

    @Test
    fun everyKindOffShowsTheEmptyStateAloneAndItsWayBack() {
        render(FeedUiState(loading = false, filter = FeedFilter.DEFAULT.copy(kinds = emptySet())))
        compose.onNodeWithText("Nothing").assertIsDisplayed()
        node("feed.nothing.title").assertTextEquals("Everything is switched off.")
        compose.onAllNodesWithTag(FEED_SEEN_SEPARATOR, useUnmergedTree = true).assertCountEquals(0)
        node("feed.nothing.action").performClick()
        assertThat(postsAgain).isEqualTo(1)
    }

    // ── EVERY KIND AS ITS OWN CARD (FeedKinds.md) ────────────────────────

    @Test
    fun theOtherKindsStandAsTheirOwnCardsInTheListsOrder() {
        render(
            FeedUiState(
                loading = false,
                filter = FeedFilter.DEFAULT.copy(kinds = FeedKind.entries.toSet()),
                cards = listOf(
                    FeedCard.Post(testPost("p1")),
                    FeedCard.Comment(testComment("c1"), target = null, threadPostId = "p1"),
                    FeedCard.Person(testProfile("u-mira", "mira", "Mira")),
                    FeedCard.Tag(testTagCardTopic("saltmaps")),
                ),
            ),
        )
        node("feed.card:p1").assertExists()
        node("feed.commentCard:c1").assertExists()
        node("feed.profileCard:u-mira").assertExists()
        node("feed.tagCard:saltmaps").assertExists()
        // FeedTagShapes.md — an empty tag keeps its card and says so.
        compose.onNodeWithText("Nothing carries this tag right now.").assertIsDisplayed()
    }

    // FeedTagShapes.md:19: the feed's card counts the whole tag beside the one it names.
    @Test
    fun theFeedsTagCardCountsTheWholeTagBesideTheOneItNames() {
        val at = Instant.parse("2026-10-05T09:00:00Z")
        val rows = listOf("p1", "p2", "p3").map { TestTagged(it, "Low tide", "tobias", at) }
        render(
            FeedUiState(
                loading = false,
                filter = FeedFilter.DEFAULT.copy(kinds = FeedKind.entries.toSet()),
                cards = listOf(FeedCard.Tag(testTagCardTopic("saltmaps", rows, count = 7))),
            ),
        )
        node("feed.tagCard.glimpse.by").assertTextEquals("@tobias · and 6 more")
    }
}
