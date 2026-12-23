// THE LEGAL DOORS STAND IN KEY PLACES ONLY (jakob 2026-12-23): sign in, About
// CoGra, the three legal pages and the ask to join or sign in. No other screen
// wears the line, so none names it in the design's registry, none calls it in
// the sources, and none a guest can walk to draws it.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.json.JSONObject
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class LegalDoorsKeyPlacesTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    @Test
    fun theDesignNamesTheLineInTheKeyPlacesAlone() {
        val screens = JSONObject(File("../../design/designs/canonical/nodes.json").readText()).getJSONObject("screens")
        val prefixes = screens.keys().asSequence().flatMap { board ->
            screens.getJSONObject(board).getJSONObject("nodes").keys().asSequence()
        }.filter { it.endsWith(".legal") }.toSet()
        // The landing is the web's.
        assertThat(prefixes - "landing.foot.legal").containsExactly(
            "about.legal",
            "guestGate.legal",
            "imprint.legal",
            "privacy.legal",
            "signIn.legal",
            "terms.legal",
        )
    }

    @Test
    fun noOtherFileCallsTheLine() {
        val root = File("..").canonicalFile
        val mains = root.listFiles().orEmpty()
            .flatMap { listOf(it) + it.listFiles().orEmpty().filter(File::isDirectory) }
            .map { File(it, "src/main/kotlin") }
            .filter(File::isDirectory)
        val call = Regex("""\bLegalDoors(Foot)?\(""")
        val callers = mains.flatMap { main -> main.walkTopDown().filter { it.extension == "kt" } }
            .filter { file -> file.readLines().any { call.containsMatchIn(it) } }
            .map { it.name }
        assertThat(callers).containsExactly(
            "AboutTopic.kt",
            "JoinPrompt.kt",
            "LegalDoors.kt",
            "LegalScreen.kt",
            "LoginScreen.kt",
        )
    }

    /** What a guest can reach, each as the test's empty repositories leave it. */
    private val walk = listOf(
        Feed,
        Explore,
        Wallet,
        PostDetail("p1"),
        Topic("rust"),
        Profile("ada"),
        ProfileStances("ada"),
        InviteEntry(),
        InviteEntry(invalid = true),
        Join("0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901", "mira", "Mira Voss"),
        PasswordReset,
        ResetNew("token"),
        ResetExpired,
        VerifyEmail(),
        VouchAsk("ask-1"),
        ChangeEmailLinked("token"),
        DeleteAccountConfirmed("token"),
    )

    private fun lines() = compose.onAllNodes(
        SemanticsMatcher("wears a legal line's path") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag)?.contains(".legal") == true
        },
        useUnmergedTree = true,
    ).fetchSemanticsNodes()

    @Test
    fun noScreenAGuestWalksToDrawsTheLine() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("login_email").fetchSemanticsNodes().isNotEmpty()
        }
        // The screen the walk starts from does draw it, so the matcher finds one that stands.
        assertThat(lines()).isNotEmpty()
        for (route in walk) {
            compose.runOnUiThread { navController.navigate(route) }
            compose.waitForIdle()
            assertWithMessage("$route").that(lines()).isEmpty()
        }
    }
}
