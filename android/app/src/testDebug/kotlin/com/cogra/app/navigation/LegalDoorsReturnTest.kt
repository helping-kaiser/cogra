// A LEGAL PAGE GIVES BACK THE PAGE IT WAS OPENED OVER (ExploreSearch.md:109,
// ProfileStances.md:63, ProfileDeleted.md:97): opened from a guest's search,
// opinions page or a deleted account's profile, its arrow reads a plain `Back`
// and the page stands as the reader left it, in the real NavHost.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.Outcome
import com.cogra.domain.search.SearchHit
import com.cogra.domain.search.SearchNode
import com.cogra.domain.search.SearchPage
import com.cogra.domain.stance.HeldOpinion
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.stance.OpinionHolder
import com.cogra.domain.stance.StancePair
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import javax.inject.Inject

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class LegalDoorsReturnTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var search: ScriptedSearchRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    /** A guest, on [route]. */
    private fun guestOn(route: Any) {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForTag("login_email")
        compose.runOnUiThread { navController.navigate(route) }
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /** Opens each of the three pages from [line] and comes back by its arrow; [asLeft] is asked after each. */
    private fun everyDoorReturns(line: String, asLeft: () -> Unit) {
        for (page in listOf("imprint", "privacy", "terms")) {
            waitForTag("$line.$page")
            compose.onNodeWithTag("$line.$page").performClick()
            waitForTag("$page.text")
            compose.onNodeWithTag("$page.header.back").assertContentDescriptionEquals("Back").performClick()
            waitForTag(line)
            compose.waitForIdle()
            asLeft()
        }
    }

    @Test
    fun aSearchStandsAsItWasTyped() {
        val tag = SearchNode.Tag("t1", "saltmaps")
        search.respond = { _, _ ->
            Outcome.Success(
                SearchPage(
                    hits = listOf(SearchHit(tag, score = null)),
                    endCursor = null,
                    hasNextPage = false,
                    hasMorePeople = false,
                ),
            )
        }
        guestOn(Explore)
        waitForTag("explore.searchField.input")
        val field = compose.onNodeWithTag("explore.searchField.input", useUnmergedTree = true)
        field.performTextInput("salt")
        waitForTag("explore.result:1")
        everyDoorReturns("explore.legal") {
            field.assertTextContains("salt")
            waitForTag("explore.result:1")
        }
    }

    @Test
    fun theOpinionsPageKeepsItsTab() {
        profiles.others["ada"] = testProfile(id = "ada-1", handle = "ada")
        profiles.opinions["ada-1" to OpinionDirection.BY] = listOf(
            HeldOpinion(
                holderId = "addr-mira",
                holder = OpinionHolder("mira-1", "mira", null, null, redacted = false),
                pair = StancePair(0.5, 0.2),
                severed = false,
            ),
        )
        guestOn(ProfileStances("ada"))
        waitForTag("profileStances.tabRow.byTab")
        compose.onNodeWithTag("profileStances.tabRow.byTab").performClick()
        waitForTag("profileStances.list.row:mira-1")
        everyDoorReturns("profileStances.legal") {
            compose.onNodeWithTag("profileStances.tabRow.byTab").assertIsSelected()
            assertThat(compose.onAllNodesWithTag("profileStances.list.row:mira-1").fetchSemanticsNodes()).hasSize(1)
        }
    }

    @Test
    fun aDeletedAccountsProfileKeepsItsTab() {
        profiles.others["ada"] = testProfile(id = "ada-1", handle = "ada")
            .copy(displayName = ModeratedField(null, FieldStatus.REDACTED))
        guestOn(Profile("ada"))
        waitForTag("profile.tabRow.everythingTab")
        compose.onNodeWithTag("profile.tabRow.everythingTab").performClick()
        everyDoorReturns("profile.legal") {
            compose.onNodeWithTag("profile.tabRow.everythingTab").assertIsSelected()
        }
    }
}
