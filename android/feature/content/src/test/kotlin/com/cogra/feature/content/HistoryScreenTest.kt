// History as the reader sees it, compiled from the sidecars line by line:
// History.md (the cards, the day dividers, the field and the trigger, the
// doors and the back arrow), HistoryEmpty.md, HistoryNone.md,
// HistoryFilter.md and HistorySearch.md. web's twin is `history-view.test.tsx`.

package com.cogra.feature.content

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.cogra.domain.ActorRef
import com.cogra.domain.Landing
import com.cogra.domain.ModerationState
import com.cogra.domain.Removal
import com.cogra.domain.RemovalAgent
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.history.HistoryCard
import com.cogra.domain.history.HistoryEntry
import com.cogra.domain.saved.CommentTarget
import com.cogra.domain.testing.TestTagged
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testTagCardTopic
import com.google.common.truth.Truth.assertThat
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Instant
import java.time.ZoneId

// A tall window, so every row of the column is composed at once: a lazy list
// composes only what stands on screen.
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h4000dp")
class HistoryScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val zone = ZoneId.systemDefault()
    private val now = Instant.now()
    private val today = now
    private val yesterday = now.atZone(zone).minusDays(1).toInstant()
    private val longAgo = now.atZone(zone).minusDays(3).toInstant()

    private val ada = ActorRef("u-ada", "ada")

    private val commentEntry = HistoryEntry(
        HistoryCard.Comment(
            comment = testComment("c1", author = ActorRef("u-t", "tobias")),
            target = CommentTarget.Post(
                id = "p1",
                title = testModeratedField("The long way home"),
                content = testModeratedField("words"),
                mimeTypes = emptyList(),
                coverUrl = null,
                authorHandle = "ada",
                moderation = ModerationState.NORMAL,
                removed = false,
            ),
            threadPostId = "p1",
        ),
        today,
    )
    private val postEntry = HistoryEntry(HistoryCard.Post(testPost("p1", author = ada)), today)
    private val personEntry = HistoryEntry(HistoryCard.Person(testProfile("u-mira", "mira", "Mira Voss")), yesterday)
    private val tagEntry = HistoryEntry(
        HistoryCard.Tag(testTagCardTopic("saltmaps", listOf(TestTagged("p9", "Low tide", "tobias", yesterday)))),
        yesterday,
    )
    private val oldPost = HistoryEntry(HistoryCard.Post(testPost("p3")), longAgo)

    private val calls = mutableListOf<String>()
    private val doors = HistoryDoors(
        cards = CardDoors(
            onOpenPost = { calls += "post:$it" },
            onOpenComment = { postId, commentId, aim ->
                calls += "comment:$postId/$commentId" + if (aim) "+reply" else ""
            },
            onOpenActor = { calls += "actor:$it" },
            onOpenTopic = { calls += "topic:$it" },
        ),
        onComposeWithTag = { calls += "compose:$it" },
    )
    private val callbacks = HistoryCallbacks(
        onSearch = { calls += "search:$it" },
        onApplyKinds = { calls += "kinds:${it.sorted()}" },
        onNarrowTo = { calls += "narrow:$it" },
        onShowEverything = { calls += "everything" },
        onBack = { calls += "back" },
    )

    /** [paths] stand in the registry for History. */
    private fun assertRegistered(vararg paths: String) {
        val nodes = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject("History").getJSONObject("nodes").keys().asSequence().toSet()
        assertThat(nodes).containsAtLeastElementsIn(paths)
    }

    private fun render(state: HistoryUiState) {
        compose.setContent {
            HistoryScreen(state = state, writes = null, callbacks = callbacks, doors = doors, now = now)
        }
    }

    private fun whole(vararg entries: HistoryEntry) = HistoryUiState(
        entries = entries.toList(),
        loading = false,
        answered = HistoryAsk(null, emptySet()),
    )

    private fun searched(
        query: String,
        vararg entries: HistoryEntry,
        kinds: Set<FeedKind> = emptySet(),
        morePeople: Boolean = false,
        moreTags: Boolean = false,
    ) = HistoryUiState(
        entries = entries.toList(),
        loading = false,
        query = query,
        kinds = kinds,
        hasMorePeople = morePeople,
        hasMoreTags = moreTags,
        answered = HistoryAsk(query, kinds),
    )

    private fun tagsInOrder(): List<String> =
        compose.onAllNodes(SemanticsMatcher("tagged") { it.config.contains(SemanticsProperties.TestTag) }, true)
            .fetchSemanticsNodes()
            .map { it.config[SemanticsProperties.TestTag] }

    // History.md:19-21 — every kind as its own feed card.
    @Test
    fun everyKindStandsAsItsOwnFeedCard() {
        render(whole(commentEntry, postEntry, personEntry, tagEntry))
        compose.onNodeWithTag("history.commentCard:c1").assertIsDisplayed()
        compose.onNodeWithTag("history.card:p1").assertIsDisplayed()
        compose.onNodeWithTag("history.profileCard:u-mira").assertIsDisplayed()
        compose.onNodeWithTag("history.tagCard:saltmaps").assertIsDisplayed()
    }

    // Seam 858, point 9: History's next page reads as the feed's and Saved's.
    @Test
    fun aNextPageThatDidNotArriveEndsTheListQuietly() {
        var retried = 0
        compose.setContent {
            HistoryScreen(
                state = whole(postEntry).copy(moreFailed = true, hasNextPage = true),
                writes = null,
                callbacks = callbacks.copy(onRetryMore = { retried++ }),
                doors = doors,
                now = now,
            )
        }
        compose.onNodeWithTag("history.card:p1").assertExists()
        compose.assertQuietMoreLine("history.moreFault:more")
        assertRegistered("history.moreFault", "history.moreFault.retry")
        compose.onNodeWithTag("history.moreFault.retry", useUnmergedTree = true).performClick()
        assertThat(retried).isEqualTo(1)
    }

    // History.md:7 — the reader's own posts and comments stand in History as
    // anything else does, landed or still settling, their ⋮ opening the own menus.
    @Test
    fun theReadersOwnCardsStandInHistoryWithTheOwnMenus() {
        val me = ActorRef("u-me", "me")
        val settling = testPost("p-own", author = me, landing = Landing.Pending)
        val ownSettling = HistoryEntry(HistoryCard.Post(settling), today)
        val ownLanded = HistoryEntry(HistoryCard.Post(testPost("p-own2", author = me)), today)
        val ownComment = HistoryEntry(
            HistoryCard.Comment(
                comment = testComment("c-own", author = me),
                target = (commentEntry.card as HistoryCard.Comment).target,
                threadPostId = "p1",
            ),
            today,
        )
        compose.setContent {
            HistoryScreen(
                state = whole(ownSettling, ownLanded, ownComment),
                writes = null,
                callbacks = callbacks,
                doors = doors,
                hooks = CardHooks(viewerId = me.id),
                now = now,
            )
        }
        compose.onNodeWithTag("history.card:p-own").assertIsDisplayed()
        compose.onNodeWithTag("history.card:p-own2").assertIsDisplayed()
        compose.onNodeWithTag("history.commentCard:c-own").assertIsDisplayed()
        compose.onNodeIn("history.card:p-own", "history.card.menu").performClick()
        compose.onNodeWithTag("history.menuSheet.edit").assertExists()
    }

    // jakob's hand test 2026-12-10, line 30: on a History card a tap on the
    // reader's OWN name or picture does nothing — no click, no ripple, no role,
    // and not even the card opens; another author's stays a door.
    @Test
    fun theReadersOwnNameAndPictureAreInertOnItsCardsAndAnothersStayDoors() {
        val me = ActorRef("u-me", "me")
        val ownPost = HistoryEntry(HistoryCard.Post(testPost("p71", author = me)), today)
        val ownComment = HistoryEntry(
            HistoryCard.Comment(
                comment = testComment("c71", author = me),
                target = (commentEntry.card as HistoryCard.Comment).target,
                threadPostId = "p1",
            ),
            today,
        )
        compose.setContent {
            HistoryScreen(
                state = whole(ownPost, ownComment, postEntry),
                writes = null,
                callbacks = callbacks,
                doors = doors,
                hooks = CardHooks(viewerId = me.id),
                now = now,
            )
        }

        for ((card, chip) in listOf(
            "history.card:p71" to "history.card.authorChip",
            "history.commentCard:c71" to "history.commentCard.authorChip",
        )) {
            compose.onNodeIn(card, chip, useUnmergedTree = true)
                .assertHasNoClickAction()
                .assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Role))
            for (part in listOf(chip, "$chip.avatar", "$chip.name", "$chip.handle")) {
                compose.onNodeIn(card, part, useUnmergedTree = true).performClick()
            }
        }
        assertThat(calls).isEmpty()

        compose.onNodeIn("history.card:p1", "history.card.authorChip", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("actor:ada")
    }

    // HistoryRemovedMenu.md:3, :5 — another's removed post keeps its ⋮ in
    // History, the reader's post menu whole, Report at the sheet tail.
    @Test
    fun aRemovedPostsCardKeepsTheReadersMenuWhole() {
        val removed = testPost("p1", author = ada).copy(
            content = testModeratedField(null),
            removal = Removal(now, RemovalAgent.AUTHOR),
        )
        render(whole(HistoryEntry(HistoryCard.Post(removed), today)))
        compose.onNodeIn("history.card:p1", "history.card.menu").performClick()
        val rows = listOf("save", "cite", "hide", "citedBy", "opinions", "license", "report")
        val tops = rows.map { compose.onNodeWithTag("history.menuSheet.$it").fetchSemanticsNode().boundsInRoot.top }
        assertThat(tops).isInStrictOrder()
        listOf("edit", "markSensitive", "remove").forEach {
            compose.onNodeWithTag("history.menuSheet.$it").assertDoesNotExist()
        }
    }

    // History.md:25-27 — a quiet divider above the first thing of each day.
    @Test
    fun aDayDividerStandsAboveTheFirstThingSeenOnEachDay() {
        render(whole(commentEntry, postEntry, personEntry, tagEntry, oldPost))
        compose.onNodeWithTag("history.day:today", useUnmergedTree = true).assertTextEquals("Today")
        compose.onNodeWithTag("history.day:yesterday", useUnmergedTree = true).assertTextEquals("Yesterday")
        compose.onAllNodesWithTag("history.day:today", useUnmergedTree = true).assertCountEquals(1)
        val order = tagsInOrder()
        assertThat(order.indexOf("history.day:yesterday")).isLessThan(order.indexOf("history.profileCard:u-mira"))
        assertThat(order.indexOf("history.card:p1")).isLessThan(order.indexOf("history.day:yesterday"))
        assertThat(order.count { it.startsWith("history.day:") }).isEqualTo(3)
    }

    // History.md:85, :105 — the field at rest, and the trigger reading Everything.
    @Test
    fun theFieldReadsSearchYourHistoryAndTheTriggerEverything() {
        render(whole(postEntry))
        compose.onNodeWithTag("history.searchField", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("Everything, what your history shows").assertIsDisplayed()
    }

    // HistoryFilter.md:31 — a narrowed trigger speaks the filter pill's state words.
    @Test
    fun aNarrowedTriggerReadsTheNarrowedKinds() {
        render(whole(postEntry).copy(kinds = setOf(FeedKind.TAG), answered = HistoryAsk(null, setOf(FeedKind.TAG))))
        compose.onNodeWithContentDescription("Tags, what your history shows").assertIsDisplayed()
    }

    // History.md:121-123 — the back arrow reads Back to your profile, and goes there.
    @Test
    fun theBackArrowReadsBackToYourProfile() {
        render(whole(postEntry))
        compose.onNodeWithContentDescription("Back to your profile").performClick()
        assertThat(calls).containsExactly("back")
    }

    // History.md:47-57 — every card's door, landing with History as the origin.
    @Test
    fun theCardsDoorsOpenTheirThings() {
        render(whole(commentEntry, postEntry, personEntry, tagEntry))
        compose.onNodeWithText("Mira Voss").performClick()
        compose.onNodeWithTag("history.tagCard:saltmaps").performClick()
        compose.onNodeWithTag("history_comment_c1_head", useUnmergedTree = true).performClick()
        compose.onNodeIn("history.commentCard:c1", "history.commentCard.actionRow.reply", useUnmergedTree = true)
            .performClick()
        assertThat(calls).containsExactly(
            "actor:mira",
            "topic:saltmaps",
            "post:p1",
            "comment:p1/c1+reply",
        ).inOrder()
    }

    // History.md:63 — Tag a new post with it opens the composer with the tag staged.
    @Test
    fun theTagCardsActComposesWithTheTag() {
        render(whole(tagEntry))
        compose.onNodeWithTag("history.tagCard.actionRow.compose", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("compose:saltmaps")
    }

    // History.md:45 — no way to clear the list and no way to remove one thing.
    @Test
    fun historyOffersNoClearAndNoRemove() {
        render(whole(postEntry))
        compose.onAllNodesWithTag("history.clear", useUnmergedTree = true).assertCountEquals(0)
        assertThat(tagsInOrder().none { it.contains("remove", ignoreCase = true) }).isTrue()
    }

    // HistoryEmpty.md:3-7 — words only, no field, no trigger, no action.
    @Test
    fun anEmptyHistoryReadsItsLineAndDrawsNoFieldAndNoTrigger() {
        render(whole())
        compose.onNodeWithTag("history.empty.title", useUnmergedTree = true)
            .assertTextEquals("Nothing here yet. Everything you see shows up here on its own, newest first.")
        compose.onAllNodesWithTag("history.searchField", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.filterTrigger", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.empty.action", useUnmergedTree = true).assertCountEquals(0)
        // HistoryEmpty.md:15, :17 (jakob 2026-12-16, point 4): the page's one "?" stands
        // and opens `History` with its two paragraphs.
        compose.onNodeWithTag("history.header.help").assertContentDescriptionEquals("History").performClick()
        compose.onNodeWithTag("history_help_dialog", useUnmergedTree = true).assertExists()
    }

    // History.md:119-121 (jakob 2026-12-16, point 6): the page's one "?", named History,
    // opens History with its two paragraphs and Close.
    @Test
    fun historysHelpOpensHistoryWithItsTwoParagraphsAndClose() {
        render(whole(postEntry))
        compose.onNodeWithTag("history.header.help").assertContentDescriptionEquals("History").performClick()
        val dialog = compose.onNodeWithTag("history_help_dialog")
        dialog.assertExists()
        compose.onNodeWithText(
            "Search reads names, handles and titles, never bodies. Start with @ to find people by their handle. " +
                "Start with # to find tags and what carries them. You can put a word after a handle or a tag. " +
                "The search then stays with what that person made, or with what carries that tag, and looks " +
                "for the word in the titles.",
        ).assertIsDisplayed()
        compose.onNodeWithText(
            "A post or comment joins your history once you have seen it whole on a list, a post also when " +
                "you open its page. Comments read inside a post's thread do not.",
        ).assertIsDisplayed()
        compose.onNodeWithText("Close").performClick()
        compose.onAllNodesWithTag("history_help_dialog").assertCountEquals(0)
    }

    // HistoryNone.md:3, :7, :9 — a query nothing seen carries.
    @Test
    fun aQueryNothingCarriesReadsItsLineKeepsTheFieldAndOffersShowEverything() {
        render(searched("brackish cartography"))
        // The line alone (round 88, point 6c).
        compose.onNodeWithTag("history.empty.title", useUnmergedTree = true)
            .assertTextEquals("Nothing you've seen carries that name.")
        compose.onNodeWithTag("history.searchField", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("history.empty.action", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("everything")
    }

    // HistoryNone.md:5 — kinds that hold nothing seen, with no query.
    @Test
    fun kindsThatHoldNothingReadTheirOwnLine() {
        val tags = setOf(FeedKind.TAG)
        render(HistoryUiState(loading = false, kinds = tags, answered = HistoryAsk(null, tags)))
        compose.onNodeWithTag("history.empty.title", useUnmergedTree = true)
            .assertTextEquals("Nothing you've seen is of that kind.")
        compose.onNodeWithContentDescription("Tags, what your history shows").assertIsDisplayed()
    }

    // HistorySearch.md:3-23 — sections: people, then tags, then content; no day dividers.
    @Test
    fun aQueryStandsInSectionsPeopleThenTagsThenContent() {
        render(searched("m", postEntry, personEntry, tagEntry, morePeople = true, moreTags = true))
        val order = tagsInOrder()
        val profiles = order.indexOf("history.profilesLabel")
        val person = order.indexOf("history.profileCard:u-mira")
        val profilesDoor = order.indexOf("history.profilesDoor")
        val tags = order.indexOf("history.tagsLabel")
        val tag = order.indexOf("history.tagCard:saltmaps")
        val tagsDoor = order.indexOf("history.tagsDoor")
        val post = order.indexOf("history.card:p1")
        assertThat(listOf(profiles, person, profilesDoor, tags, tag, tagsDoor, post)).isInStrictOrder()
        assertThat(order.none { it.startsWith("history.day") }).isTrue()
        compose.onNodeWithTag("history.profilesLabel", useUnmergedTree = true).assertTextEquals("Profiles")
        compose.onNodeWithTag("history.tagsLabel", useUnmergedTree = true).assertTextEquals("Tags")
    }

    // HistorySearch.md:9, :17 — no door with three or fewer matches.
    @Test
    fun noDoorStandsWhenNoMoreMatch() {
        render(searched("m", personEntry, tagEntry))
        compose.onAllNodesWithTag("history.profilesDoor", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.tagsDoor", useUnmergedTree = true).assertCountEquals(0)
    }

    // HistorySearch.md:19, :27 — a door narrows to its kind alone.
    @Test
    fun theDoorsNarrowToTheirKind() {
        render(searched("m", personEntry, tagEntry, morePeople = true, moreTags = true))
        compose.onNodeWithTag("history.profilesDoor", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("history.tagsDoor", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("narrow:PROFILE", "narrow:TAG").inOrder()
    }

    // HistorySearch.md:21, :29 — a kind alone stands with no caption and no door.
    @Test
    fun aKindAloneStandsWithoutItsCaptionAndDoor() {
        render(searched("m", personEntry, kinds = setOf(FeedKind.PROFILE), morePeople = true))
        compose.onNodeWithTag("history.profileCard:u-mira").assertIsDisplayed()
        compose.onAllNodesWithTag("history.profilesLabel", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.profilesDoor", useUnmergedTree = true).assertCountEquals(0)
    }

    // HistorySearch.md:9, :17, :21, :31 (round 88, point f): what stands
    // decides, not the filter. Under Everything, a kind the query alone
    // reaches stands with no caption and no door.
    @Test
    fun aKindStandingAloneUnderEveryKindHasNoCaptionAndNoDoor() {
        render(searched("m", personEntry))
        compose.onNodeWithTag("history.profileCard:u-mira").assertIsDisplayed()
        compose.onAllNodesWithTag("history.profilesLabel", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.profilesDoor", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun theTagsStandingAloneUnderEveryKindHaveNoCaptionAndNoDoor() {
        render(searched("salt", tagEntry))
        compose.onNodeWithTag("history.tagCard:saltmaps").assertIsDisplayed()
        compose.onAllNodesWithTag("history.tagsLabel", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.tagsDoor", useUnmergedTree = true).assertCountEquals(0)
    }

    // HistorySearch.md:31: "the filter's other kinds standing nowhere" — the
    // filter keeps Posts, but no post matches, so the people stand alone.
    @Test
    fun peopleAloneUnderAFilterWhoseOtherKindsMatchNothingHaveNoCaption() {
        render(searched("m", personEntry, kinds = setOf(FeedKind.PROFILE, FeedKind.POST)))
        compose.onAllNodesWithTag("history.profilesLabel", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.profilesDoor", useUnmergedTree = true).assertCountEquals(0)
    }

    // HistorySearch.md:3, :7: the content standing beside the people is
    // another kind; the people's caption and door stand, and the content
    // keeps no caption of its own (:23).
    @Test
    fun peopleBesideTheContentAloneKeepTheirCaptionAndDoor() {
        render(searched("m", personEntry, postEntry, morePeople = true))
        val order = tagsInOrder()
        val label = order.indexOf("history.profilesLabel")
        val door = order.indexOf("history.profilesDoor")
        val post = order.indexOf("history.card:p1")
        assertThat(listOf(label, order.indexOf("history.profileCard:u-mira"), door, post)).isInStrictOrder()
        compose.onAllNodesWithTag("history.tagsLabel", useUnmergedTree = true).assertCountEquals(0)
    }

    // History.md:169 (round 88, H9): History's OWN list, no query, keeps the
    // all-removed tag card's line in the glimpse's place, with no age.
    @Test
    fun historysOwnListKeepsTheAllRemovedTagCardsLine() {
        val gone = TestTagged("p9", "Low tide", "tobias", yesterday, removed = true)
        val topic = testTagCardTopic("millpond", listOf(gone, gone.copy(id = "p8"))).copy(id = "h2")
        val millpond = HistoryEntry(HistoryCard.Tag(topic), yesterday)
        render(whole(postEntry, millpond))
        compose.onNodeIn("history.tagCard:millpond", "history.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("2 removed things aren't shown.")
        compose.onAllNodesWithTag("history.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag("history.tagCard.glimpse", useUnmergedTree = true).assertCountEquals(0)
    }

    // History.md:169, "its number the count": five things, of which the card
    // marks three, all removed.
    @Test
    fun historysOwnListCountsEveryRemovedThingPastTheThreeItMarks() {
        val gone = listOf("p9", "p8", "p7").map { TestTagged(it, "Low tide", "tobias", yesterday, removed = true) }
        val topic = testTagCardTopic("millpond", gone, count = 5).copy(id = "h2")
        render(whole(postEntry, HistoryEntry(HistoryCard.Tag(topic), yesterday)))
        compose.onNodeIn("history.tagCard:millpond", "history.tagCard.leftOut", useUnmergedTree = true)
            .assertTextEquals("5 removed things aren't shown.")
        compose.onAllNodesWithTag("history.tagCard.timestamp", useUnmergedTree = true).assertCountEquals(0)
    }

    // FeedTagShapes.md:19: History's card counts the whole tag beside the one it names.
    @Test
    fun historysTagCardCountsTheWholeTagBesideTheOneItNames() {
        val rows = listOf("p9", "p8", "p7").map { TestTagged(it, "Low tide", "tobias", yesterday) }
        render(whole(HistoryEntry(HistoryCard.Tag(testTagCardTopic("saltmaps", rows, count = 7)), yesterday)))
        compose.onNodeIn("history.tagCard:saltmaps", "history.tagCard.glimpse.by", useUnmergedTree = true)
            .assertTextEquals("@tobias · and 6 more")
    }

    // HistoryFilter.md:3-13, :25 — the sheet: its title, the four kinds, no "?",
    // a chip stages without History moving, Reset in the corner, Done at the end.
    @Test
    fun theFilterSheetStagesItsKindsAndDoneCommitsOnce() {
        render(whole(postEntry))
        compose.onNodeWithTag("history.filterTrigger", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("history.filterSheet").assertIsDisplayed()
        compose.onNodeWithText("What your history shows").assertIsDisplayed()
        listOf("postsChip", "commentsChip", "profilesChip", "tagsChip").forEach { chip ->
            compose.onNodeWithTag("history.filterSheet.kinds.$chip", useUnmergedTree = true).assertIsDisplayed()
        }
        compose.onAllNodesWithContentDescription("What this means").assertCountEquals(0)
        compose.onNodeWithTag("history.filterSheet.kinds.tagsChip", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("history.filterSheet.kinds.postsChip", useUnmergedTree = true).performClick()
        // A chip stages: History never moves behind the sheet.
        assertThat(calls).isEmpty()
        compose.onNodeWithTag("history.filterSheet.foot.done", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("kinds:[POST, TAG]")
        compose.onAllNodesWithTag("history.filterSheet").assertCountEquals(0)
    }

    // HistoryFilter.md:29 — Reset stages the default, no kind narrowed, and reads nothing.
    @Test
    fun resetStagesTheDefaultAndReadsNothing() {
        render(whole(postEntry).copy(kinds = setOf(FeedKind.TAG), answered = HistoryAsk(null, setOf(FeedKind.TAG))))
        compose.onNodeWithTag("history.filterTrigger", useUnmergedTree = true).performClick()
        compose.onNodeWithTag("history.filterSheet.kinds.tagsChip")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, ToggleableState.On))
        compose.onNodeWithTag("history.filterSheet.foot.reset", useUnmergedTree = true).performClick()
        assertThat(calls).isEmpty()
        compose.onNodeWithTag("history.filterSheet.foot.done", useUnmergedTree = true).performClick()
        assertThat(calls).containsExactly("kinds:[]")
    }
}
