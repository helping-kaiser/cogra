package com.cogra.feature.profile

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.crypto.Family
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.RecordRow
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
 * The three legal doors on a guest's profile
 * (ProfileOther.md:147, ProfileNotFound.md:21, ProfileUnreachable.md:19).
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

    private val unread = mapOf(
        "ProfileNotFound" to profile(ProfileUiState(loading = false, notFound = true)),
        "ProfileUnreachable" to profile(ProfileUiState(loading = false, transportFailed = true)),
    )

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(mapOf("ProfileOther" to profile(ada)))

    @Test
    fun aProfileThatDidNotComeEndsWithTheDoors() = theDoorsStandUnnamed(unread)

    @Test
    fun aSignedInReaderHasNoDoors() = noDoorStandsSignedIn(unread + ("ProfileOther" to profile(ada)))

    @Test
    fun theLineIsTheLastOfTheTopAndLeavesWithIt() {
        show(mapOf("ProfileOther" to profile(ada)))
        val line = compose.onNodeWithTag("profile.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val list = compose.onNodeWithTag("profile.chronicle").getUnclippedBoundsInRoot()
        assertThat(line.bottom.value).isAtMost(list.top.value + 1f)
        compose.onNodeWithTag("profile.chronicle").performTouchInput { swipeUp() }
        compose.waitForIdle()
        assertThat(compose.onAllNodesWithTag("profile.legal").fetchSemanticsNodes()).isEmpty()
    }

    // No board draws the line on a deleted account's page.
    @Test
    fun aDeletedAccountsPageHasNoDoors() {
        val gone = testProfile(id = "u1", handle = "ada")
            .copy(displayName = ModeratedField(null, FieldStatus.REDACTED))
        show(mapOf("deleted" to profile(ada.copy(profile = gone))))
        assertThat(compose.onAllNodesWithText("Imprint").fetchSemanticsNodes()).isEmpty()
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
