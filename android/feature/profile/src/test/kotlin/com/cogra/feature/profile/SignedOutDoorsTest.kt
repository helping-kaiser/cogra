package com.cogra.feature.profile

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.crypto.Family
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.RecordRow
import com.cogra.domain.stance.HeldOpinion
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.stance.OpinionHolder
import com.cogra.domain.stance.StancePair
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The three legal doors on a guest's profile and its opinions page
 * (ProfileOther.md:147, ProfileDeleted.md:95, ProfileStances.md:61,
 * ProfileNotFound.md:21, ProfileUnreachable.md:19).
 * A tall screen, so a page's end is on it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class SignedOutDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<LegalDoorPage>()
    private var board by mutableStateOf("")
    private var signedOut by mutableStateOf(true)

    private fun registeredDoors(board: String): List<String> =
        JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes")
            .keys().asSequence().filter { ".legal" in it }.toList()

    private fun show(screens: Map<String, @Composable () -> Unit>) {
        board = screens.keys.first()
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
                key(board) { screens.getValue(board)() }
            }
        }
    }

    /** Each board's registered line stands on its screen, and each door opens its page. */
    private fun everyDoorStandsAndOpens(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            val paths = registeredDoors(name)
            assertWithMessage(name).that(paths).hasSize(LegalDoorPage.entries.size + 1)
            paths.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertIsDisplayed() }
            opened.clear()
            val line = paths.minBy { it.length }
            listOf("imprint", "privacy", "terms").forEach { compose.onNodeWithTag("$line.$it").performClick() }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private fun profile(state: ProfileUiState): @Composable () -> Unit = {
        ProfileScreen(
            state = state,
            profileSavedResult = false,
            onProfileSavedResultConsumed = {},
            onTabChange = {},
            onLoadMore = {},
            onRetry = {},
            onEdit = {},
            onOpenSettings = {},
            onOpenInvites = {},
            onOpenPost = {},
            onBack = {},
        )
    }

    private val ada = ProfileUiState(
        loading = false,
        profile = testProfile(id = "u1", handle = "ada"),
        tab = ProfileTab.EVERYTHING,
        rows = List(60) { RecordRow("r$it", Family.PUBLISH, true, "Act $it", null) },
    )

    /** ProfileDeleted.md:95: the shells stay, and so does the line. */
    private val gone = ada.copy(
        profile = testProfile(id = "u1", handle = "ada").copy(displayName = ModeratedField(null, FieldStatus.REDACTED)),
    )

    private fun opinions(state: ProfileStancesUiState): @Composable () -> Unit = {
        ProfileStancesScreen(state = state, onBack = {}, onDirection = {}, onRefresh = {}, onOpenPerson = {})
    }

    private val stances = ProfileStancesUiState(
        loading = false,
        profile = testProfile(id = "u1", handle = "ada"),
        direction = OpinionDirection.ON,
        rows = List(60) {
            HeldOpinion(
                holderId = "addr-$it",
                holder = OpinionHolder("id-$it", "person$it", null, null, redacted = false),
                pair = StancePair(0.5, 0.2),
                severed = false,
            )
        },
    )

    /** The pages whose list never ends: the line is the last of the collapsing top. */
    private val endless = mapOf(
        "ProfileOther" to profile(ada),
        "ProfileDeleted" to profile(gone),
        "ProfileStances" to opinions(stances),
    )

    private val unread = mapOf(
        "ProfileNotFound" to profile(ProfileUiState(loading = false, notFound = true)),
        "ProfileUnreachable" to profile(ProfileUiState(loading = false, transportFailed = true)),
    )

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(endless)

    @Test
    fun aProfileThatDidNotComeEndsWithTheDoors() = theDoorsStandUnnamed(unread)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(unread + endless)

    private fun line(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true).getUnclippedBoundsInRoot()

    private fun lines(path: String) = compose.onAllNodesWithTag(path, useUnmergedTree = true).fetchSemanticsNodes()

    /** Under [above], over [below]; gone once [below] scrolls down, and back in its place on the way up. */
    private fun theLineEndsTheTop(path: String, above: String, below: String) {
        fun assertInPlace(what: String) {
            assertWithMessage(what).that(lines(path)).hasSize(1)
            val list = compose.onNodeWithTag(below).getUnclippedBoundsInRoot()
            assertWithMessage(what).that(line(path).top.value).isAtLeast(line(above).bottom.value - 1f)
            assertWithMessage(what).that(line(path).bottom.value).isAtMost(list.top.value + 1f)
        }
        assertInPlace("as it opens")
        compose.onNodeWithTag(below).performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(lines(path)).isEmpty()
        repeat(3) { compose.onNodeWithTag(below).performTouchInput { swipeDown() } }
        compose.waitForIdle()
        assertInPlace("on the way up")
    }

    @Test
    fun theLineIsTheLastOfAProfilesTopAndLeavesWithIt() {
        show(mapOf("ProfileOther" to profile(ada)))
        theLineEndsTheTop("profile.legal", above = "profile.header", below = "profile.chronicle")
    }

    // ProfileDeleted.md:95.
    @Test
    fun aDeletedAccountsPageCarriesTheLineAsAnyProfileDoes() {
        show(mapOf("ProfileDeleted" to profile(gone)))
        compose.onNodeWithTag("profile.identity.name").assertTextEquals("Deleted account")
        theLineEndsTheTop("profile.legal", above = "profile.header", below = "profile.chronicle")
    }

    // ProfileStances.md:61: under the tab row, which stands directly under the bar (:59).
    @Test
    fun theOpinionsPageCarriesTheLineUnderItsTabs() {
        show(mapOf("ProfileStances" to opinions(stances)))
        theLineEndsTheTop("profileStances.legal", above = "profileStances.tabRow:on", below = "profileStances.list")
    }

    // The line is the top's, so it stands whatever the page has under it, on either tab.
    @Test
    fun theOpinionsPageCarriesTheLineInEveryState() {
        val states = mapOf(
            "given" to stances.copy(direction = OpinionDirection.BY),
            "empty" to stances.copy(rows = emptyList()),
            "loading" to stances.copy(loading = true, rows = null),
            "failed" to stances.copy(rows = null, failed = true),
            "nobody" to stances.copy(profile = null, rows = null, notFound = true),
        )
        show(states.mapValues { (_, state) -> opinions(state) })
        for (name in states.keys) {
            board = name
            compose.waitForIdle()
            assertWithMessage(name).that(lines("profileStances.legal")).hasSize(1)
        }
    }

    private fun noDoorStandsSignedIn(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        signedOut = false
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            assertWithMessage(name).that(compose.onAllNodesWithText("Imprint").fetchSemanticsNodes()).isEmpty()
        }
    }

    /** A board that registers no name for the line: its words, once. */
    private fun theDoorsStandUnnamed(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            opened.clear()
            listOf("Imprint", "Privacy Policy", "Terms").forEach {
                compose.onNodeWithText(it).assertIsDisplayed().performClick()
            }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }
}
