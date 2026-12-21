// The filter sheet itself, compiled from its sidecars' lines (FeedSheet.md,
// SettingsReading.md): the sections and their chips, the people rows and the
// sign row, staging, Reset and Done, the corner "?" against
// the titled one. What a Done DOES is the host's (the feed's and Settings'
// tests); here the sheet only hands its staged value over. web's twin is
// `web/src/lib/ui2/feed-filter-sheet.test.tsx` and the feed's filter tests.

package com.cogra.feature.feedfilter

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.height
import com.cogra.core.designsystem.DataNode
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.feed.FeedForm
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.feed.FeedOrder
import com.cogra.domain.feed.PeopleScope
import com.cogra.domain.feed.PeopleSign
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h4000dp")
class FeedFilterSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private val feedSheet = DataNode("feed.filterSheet")
    private val settingsSheet = DataNode("settings.feedSheet")

    /** What the host saw: the staged value, Reset, Done and the dismissal. */
    private var staged by mutableStateOf(FeedFilter.DEFAULT)
    private var resets = 0
    private var dones = 0
    private var dismissals = 0

    private fun show(
        start: FeedFilter = FeedFilter.DEFAULT,
        node: DataNode = feedSheet,
        titled: Boolean = false,
        borrowedHandle: String? = null,
    ) {
        staged = start
        compose.setContent {
            FeedFilterSheet(
                staged = staged,
                onStage = { staged = it },
                onReset = { resets += 1 },
                onDone = { dones += 1 },
                onDismiss = { dismissals += 1 },
                node = node,
                titled = titled,
                borrowedHandle = borrowedHandle,
            )
        }
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    private fun toggled(state: ToggleableState) =
        SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, state)

    private fun on(path: String) = tag(path).assert(toggled(ToggleableState.On))

    private fun off(path: String) = tag(path).assert(toggled(ToggleableState.Off))

    // FeedSheet.md:3 (jakob 2026-12-16, point 1): the sheet stands as tall as its content
    // where the screen has room, never taller than 88% of it, the foot pinned under it.
    @Test
    fun onATallScreenTheSheetIsAsTallAsItsContentWithTheFootUnderIt() {
        show()
        val sheet = tag("feed.filterSheet").getUnclippedBoundsInRoot()
        val foot = tag("feed.filterSheet.foot").getUnclippedBoundsInRoot()
        assertThat(sheet.height.value).isLessThan(TALL_SCREEN_DP * SHEET_SHARE)
        assertThat(foot.bottom.value).isAtMost(sheet.bottom.value + 1f)
    }

    // FeedFilter.jsx `FeedPeopleRows`: each row at least 24 tall, 6 apart, and
    // the sign row 14 under them, as wide as the column, its words past the
    // dot's 28; the seen box's label 32 in (`Checkbox`: a 20 box, `space-3`).
    @Test
    fun thePeopleRowsAndTheSeenToggleStandAsTheMasterDrawsThem() {
        show(start = FeedFilter.DEFAULT.copy(people = PeopleScope.YOUR_PEOPLE))
        val everyone = tag("feed.filterSheet.people.everyone:your-people").getUnclippedBoundsInRoot()
        val yours = tag("feed.filterSheet.people.yourPeople:your-people").getUnclippedBoundsInRoot()
        val sign = tag("feed.filterSheet.people.sign:your-people").getUnclippedBoundsInRoot()
        val first = tag("feed.filterSheet.people.sign.for").getUnclippedBoundsInRoot()
        assertThat(everyone.height.value).isWithin(0.5f).of(24f)
        assertThat((yours.top - everyone.bottom).value).isWithin(0.5f).of(6f)
        assertThat((sign.top - yours.bottom).value).isWithin(0.5f).of(14f)
        assertThat(sign.left.value).isWithin(0.5f).of(everyone.left.value)
        assertThat(sign.right.value).isWithin(0.5f).of(everyone.right.value)
        assertThat((first.left - sign.left).value).isWithin(0.5f).of(28f)
        val seen = tag("feed.filterSheet.order.seen").getUnclippedBoundsInRoot()
        val seenLabel = tag("feed.filterSheet.order.seen.label").getUnclippedBoundsInRoot()
        assertThat((seenLabel.left - seen.left).value).isWithin(0.5f).of(32f)
    }

    // BottomSheet.jsx:121-131, BottomSheet.prompt.md:15 (round 88, H8): 16dp
    // between the last content and the foot's hairline, the last section's
    // own (its box ends on them); the scrolling column adds none, so the
    // foot's hairline starts where the last section's box ends.
    @Test
    fun theFeedSheetsHairlineStandsRightUnderTheLastSectionsOwn16() {
        show()
        assertTheFootMeetsTheLastSection(feedSheet)
    }

    @Test
    fun theSettingsSheetsHairlineStandsRightUnderTheLastSectionsOwn16() {
        show(node = settingsSheet, titled = true)
        assertTheFootMeetsTheLastSection(settingsSheet)
    }

    private fun assertTheFootMeetsTheLastSection(node: DataNode) {
        val people = tag((node / "people").tag).getUnclippedBoundsInRoot()
        val foot = tag((node / "foot").tag).getUnclippedBoundsInRoot()
        assertThat(foot.top.value - people.bottom.value).isWithin(0.5f).of(0f)
    }

    @Test
    @Config(qualifiers = "w411dp-h480dp")
    fun onAShortScreenTheSheetStopsAt88PercentAndItsFootStaysInView() {
        show()
        val sheet = tag("feed.filterSheet").getUnclippedBoundsInRoot()
        assertThat(sheet.height.value).isAtMost(SHORT_SCREEN_DP * SHEET_SHARE + 1f)
        assertThat(sheet.height.value).isAtLeast(SHORT_SCREEN_DP * SHEET_SHARE - 48f)
        tag("feed.filterSheet.foot").assertIsDisplayed()
    }

    // FeedSheet.md:3 — "ALWAYS the filter's kinds are the kinds V1.0 serves".
    @Test
    fun theKindsAreTheFourV10ServesInTheSheetsOrder() {
        show()
        listOf("postsChip", "commentsChip", "profilesChip", "tagsChip").forEach {
            tag("feed.filterSheet.kinds.$it").assertIsDisplayed()
        }
        compose.onNodeWithText("Tags").assertIsDisplayed()
    }

    // FeedSheet.md:35 — the default: Posts, Ranked, Everyone, Either, seen off,
    // Still settling on, Sensitive and Removed off.
    @Test
    fun theDefaultDrawsAsTheBoardDrawsIt() {
        show()
        on("feed.filterSheet.kinds.postsChip")
        off("feed.filterSheet.kinds.commentsChip")
        tag("feed.filterSheet.order.picker.rankedOption").assertIsSelected()
        off("feed.filterSheet.order.seen")
        on("feed.filterSheet.also.settlingChip")
        off("feed.filterSheet.also.sensitiveChip")
        off("feed.filterSheet.also.removedChip")
        tag("feed.filterSheet.people.everyone:everyone").assertIsSelected()
        // FeedSheet.md:21 — "ALWAYS no sign row stands GIVEN Everyone is on".
        compose.onAllNodesWithTag("feed.filterSheet.people.sign:your-people", useUnmergedTree = true)
            .assertCountEquals(0)
    }

    // FeedSheet.md:5-9, :29 — kinds and forms combine; a tap only stages.
    @Test
    fun kindAndFormChipsCombineAndOnlyStage() {
        show()
        tag("feed.filterSheet.kinds.commentsChip").performClick()
        tag("feed.filterSheet.forms.textChip").performClick()
        assertThat(staged.kinds).containsExactly(FeedKind.POST, FeedKind.COMMENT)
        assertThat(staged.forms).containsExactly(FeedForm.PHOTOS, FeedForm.VIDEO)
        assertThat(dones).isEqualTo(0)
    }

    // FeedSheet.md:79 — "WHEN the last kind chip is switched off -> NEVER the chip refuses the tap".
    @Test
    fun theLastKindChipNeverRefuses() {
        show()
        tag("feed.filterSheet.kinds.postsChip").performClick()
        assertThat(staged.kinds).isEmpty()
    }

    // FeedFilter.jsx `postsish` — the forms apply once posts or comments are in.
    @Test
    fun theFormsStandLockedWithNeitherPostsNorCommentsIn() {
        show(FeedFilter.DEFAULT.copy(kinds = setOf(FeedKind.PROFILE)))
        tag("feed.filterSheet.forms.textChip").assertIsNotEnabled()
        compose.onNodeWithText("Applies once posts or comments are in.").assertIsDisplayed()
    }

    // FeedSheet.md:11, :31-33 — one order; the seen toggle flips, staged.
    @Test
    fun theOrderIsOneAndTheSeenToggleFlipsStaged() {
        show()
        tag("feed.filterSheet.order.picker.newestOption").performClick()
        tag("feed.filterSheet.order.seen").performClick()
        assertThat(staged.order).isEqualTo(FeedOrder.NEWEST)
        assertThat(staged.showSeen).isTrue()
        tag("feed.filterSheet.order.picker.newestOption").assertIsSelected()
    }

    @Test
    fun theAlsoChipsStage() {
        show()
        tag("feed.filterSheet.also.settlingChip").performClick()
        tag("feed.filterSheet.also.sensitiveChip").performClick()
        assertThat(staged.stillSettling).isFalse()
        assertThat(staged.showSensitive).isTrue()
    }

    // FeedSheet.md:13-27 — the rows, the sign row under Your people, its word
    // kept across Everyone.
    @Test
    fun yourPeopleRaisesTheSignRowAndEveryoneLowersItKeepingItsWord() {
        show()
        tag("feed.filterSheet.people.yourPeople:everyone").performClick()
        assertThat(staged.people).isEqualTo(PeopleScope.YOUR_PEOPLE)
        tag("feed.filterSheet.people.sign:your-people").assertIsDisplayed()
        tag("feed.filterSheet.people.sign.either").assertIsSelected()
        compose.onNodeWithText("For").performClick()
        assertThat(staged.peopleSign).isEqualTo(PeopleSign.FOR)
        tag("feed.filterSheet.people.everyone:your-people").performClick()
        assertThat(staged.people).isEqualTo(PeopleScope.EVERYONE)
        assertThat(staged.peopleSign).isEqualTo(PeopleSign.FOR)
        compose.onAllNodesWithTag("feed.filterSheet.people.sign:everyone", useUnmergedTree = true)
            .assertCountEquals(0)
    }

    // `One tag` is retired (jakob 2026-12-16, round 88 point 1): no tag section,
    // no `All your tags`, no hint; People closes the body.
    @Test
    fun theSheetDrawsNoTagSectionAndPeopleClosesTheBody() {
        show()
        listOf("tags", "tags.label", "tags.hint", "tags.tag", "tags.allTags").forEach {
            compose.onAllNodesWithTag("feed.filterSheet.$it", useUnmergedTree = true).assertCountEquals(0)
        }
        listOf("One tag", "All your tags", "Tags you hold and are for.").forEach {
            compose.onAllNodesWithText(it, substring = true, useUnmergedTree = true).assertCountEquals(0)
        }
        val people = tag("feed.filterSheet.people").fetchSemanticsNode().boundsInRoot.top
        listOf("kinds", "forms", "order", "also").forEach {
            assertThat(tag("feed.filterSheet.$it").fetchSemanticsNode().boundsInRoot.top).isLessThan(people)
        }
    }

    // FeedSheet.md:45-53 — the foot: Reset and Done hand over, nothing else.
    @Test
    fun theFootsResetAndDoneHandOverToTheHost() {
        show()
        tag("feed.filterSheet.foot.reset").performClick()
        tag("feed.filterSheet.foot.done").performClick()
        assertThat(resets).isEqualTo(1)
        assertThat(dones).isEqualTo(1)
    }

    // FeedSheet.md:73-77 — the feed sheet's "?" sits in its corner and opens the filter's dialog.
    @Test
    fun theFeedSheetsHelpRidesTheCornerAndSaysWhatResetDoes() {
        show()
        compose.onAllNodesWithTag("feed.filterSheet.title", useUnmergedTree = true).assertCountEquals(0)
        tag("feed.filterSheet.help").performClick()
        compose.onNodeWithText("How the filter works").assertIsDisplayed()
        compose.onAllNodesWithText("Reset brings back your defaults, to change them go to settings.", substring = true)
            .assertCountEquals(1)
        compose.onAllNodesWithText("waits below the Already seen line", substring = true).assertCountEquals(1)
    }

    // SettingsReading.md:1-11 — titled, its "?" on the title's row, the note,
    // focus on the title, and no tag section.
    @Test
    fun theSettingsSheetIsTitledWithItsHelpOnTheTitlesRowAndNoTopics() {
        show(node = settingsSheet, titled = true)
        tag("settings.feedSheet.title").assertIsDisplayed().assertIsFocused()
        tag("settings.feedSheet.title.help").assertIsDisplayed()
        compose.onAllNodesWithTag("settings.feedSheet.note", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("settings.feedSheet.help", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("settings.feedSheet.tags", useUnmergedTree = true).assertCountEquals(0)
        tag("settings.feedSheet.kinds.postsChip").assertIsDisplayed()
    }

    // FeedSheet.md, GIVEN the feed borrows a view — the vantage's name, the
    // reader's own first person elsewhere.
    @Test
    fun aBorrowedViewSpeaksTheVantagesName() {
        show(FeedFilter.DEFAULT.copy(people = PeopleScope.YOUR_PEOPLE), borrowedHandle = "mira")
        compose.onNodeWithText("@mira's people").assertIsDisplayed()
        // FeedSheet.md:85 — the second row's line in the vantage's name.
        compose.onNodeWithText("Only the people @mira holds an opinion of.").assertIsDisplayed()
        compose.onNodeWithText("Show what you've already seen").assertIsDisplayed()
    }

    // FeedFilter.jsx `FeedFilterSheet` / `FeedPeopleRows`, OrderSection.jsx:56
    // (copy-voice *The filter's words*): the one section hint is Kinds of
    // post's, and only while its forms are off; Everyone carries no line;
    // Your people reads the master's short line. The settings sheet is the
    // same sheet, its hints the feed's (SettingsReading.md:5).
    @Test
    fun theFeedSheetsOnlyHintsAreTheMastersOwn() = assertOnlyTheMastersHints(feedSheet, titled = false)

    @Test
    fun theSettingsSheetsOnlyHintsAreTheFeeds() = assertOnlyTheMastersHints(settingsSheet, titled = true)

    private fun assertOnlyTheMastersHints(node: DataNode, titled: Boolean) {
        show(node = node, titled = titled)
        listOf("kinds", "forms", "order", "also", "people", "people.everyone").forEach {
            compose.onAllNodesWithTag("${node.tag}.$it.hint", useUnmergedTree = true).assertCountEquals(0)
        }
        tag("${node.tag}.people.yourPeople.hint").assertTextEquals("Only the people you hold an opinion of.")
    }

    @Test
    fun theFormsHintStandsOnlyWhileTheFormsAreOff() {
        show(FeedFilter.DEFAULT.copy(kinds = setOf(FeedKind.PROFILE)))
        tag("feed.filterSheet.forms.hint").assertTextEquals("Applies once posts or comments are in.")
    }
}

private const val TALL_SCREEN_DP = 4000f
private const val SHORT_SCREEN_DP = 480f

/** FeedSheet.md:3: never taller than 88% of the screen's height. */
private const val SHEET_SHARE = 0.88f
