package com.cogra.feature.onboarding

import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * JoinInvalid.md line by line against the door's unusable reading, and the
 * door's own heads (InviteEntry.md's drawn words) beside it. Tags are the
 * registered `inviteEntry.*` paths, which both boards wear.
 */
@RunWith(RobolectricTestRunner::class)
class InviteEntryScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val link = "https://cogra.social/join/0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1"

    private fun show(
        state: InviteEntryUiState,
        onContinue: () -> Unit = {},
        onSignIn: () -> Unit = {},
        onBrowseFeed: () -> Unit = {},
        onBack: () -> Unit = {},
    ) {
        compose.setContent {
            InviteEntryScreen(state, {}, onContinue, onSignIn, onBrowseFeed, onBack)
        }
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    // The page outgrows Robolectric's default screen: scroll a control into view before
    // pressing it, or the touch lands outside the window and nothing answers.
    private fun press(path: String) = compose.onNodeWithTag(path).performScrollTo().performClick()

    private fun top(path: String): Float = tag(path).fetchSemanticsNode().positionInRoot.y

    // JoinInvalid.md:3, 13 — the heading says the link can't be used; the
    // paragraph promises nothing about an account made earlier; the field and
    // the ways out stand as the door's.
    @Test
    fun theUnusableReadingSaysSoAndKeepsTheDoorsFieldAndWaysOut() {
        show(InviteEntryUiState(invalid = true))
        tag("inviteEntry.title").assertTextEquals("This invite can't be used anymore")
        tag("inviteEntry.body").assertTextEquals(
            "It may have expired or already been used. Ask the person who invited you for a new link.",
        )
        tag("inviteEntry.link.label").assertTextEquals("Invite link")
        compose.onNodeWithTag("inviteEntry.signInDoor").assertTextEquals("Already have an account? Sign in")
        compose.onNodeWithTag("inviteEntry.browse").assertTextEquals("Just looking? Browse the feed →")
        assertThat(top("inviteEntry.link")).isLessThan(top("inviteEntry.commit.action"))
        assertThat(top("inviteEntry.commit.action")).isLessThan(top("inviteEntry.signInDoor"))
        assertThat(top("inviteEntry.signInDoor")).isLessThan(top("inviteEntry.browse"))
    }

    // InviteEntry.jsx — the door's own head, the same field and ways out.
    @Test
    fun theDoorReadsItsOwnHead() {
        show(InviteEntryUiState())
        tag("inviteEntry.title").assertTextEquals("Enter your invite")
        tag("inviteEntry.body").assertTextEquals("CoGra is invite-only.")
    }

    // JoinInvalid.md:15 — the header's arrow reads Back.
    @Test
    fun theHeadersArrowReadsBack() {
        var back = 0
        show(InviteEntryUiState(invalid = true), onBack = { back++ })
        compose.onNode(hasContentDescription("Back") and SemanticsMatcher.keyIsDefined(SemanticsActions.OnClick))
            .assertExists()
        compose.onNodeWithTag("inviteEntry.header.back").performClick()
        assertThat(back).isEqualTo(1)
    }

    // JoinInvalid.md:19-21, 33 — Continue refuses a second press, never dims,
    // reads Continuing… past 200ms and still at 5s, with no spinner.
    @Test
    fun continueWaitsWithoutDimmingOrASpinner() {
        var presses = 0
        compose.mainClock.autoAdvance = false
        show(InviteEntryUiState(input = link, invalid = true, inFlight = true), onContinue = { presses++ })
        compose.mainClock.advanceTimeBy(100)
        compose.onNode(hasText("Continue"), useUnmergedTree = true).assertExists()
        compose.mainClock.advanceTimeBy(150)
        compose.onNode(hasText("Continuing…"), useUnmergedTree = true).assertExists()
        compose.mainClock.advanceTimeBy(5_000)
        compose.onNode(hasText("Continuing…"), useUnmergedTree = true).assertExists()
        // By its action: a scroll cannot settle on the clock this test holds still.
        compose.onNodeWithTag("inviteEntry.commit.action").assertIsEnabled()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertThat(presses).isEqualTo(0)
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
    }

    // JoinInvalid.md:27 — no answer: the field keeps the paste, the line stands
    // above Continue, and Continue is the retry.
    @Test
    fun noAnswerStandsAboveContinueWhichIsTheRetry() {
        var presses = 0
        show(InviteEntryUiState(input = link, invalid = true, noAnswer = true), onContinue = { presses++ })
        tag("inviteEntry.fault").assertTextEquals("That didn't send. Try again.")
        tag("inviteEntry.link.input").assertTextEquals(link)
        assertThat(top("inviteEntry.fault")).isLessThan(top("inviteEntry.commit.action"))
        press("inviteEntry.commit.action")
        assertThat(presses).isEqualTo(1)
    }

    // InviteEntry.md:23, JoinInvalid.md:31 — INTERNAL: the field keeps the
    // paste, the line stands above Continue, and Continue is the retry.
    @Test
    fun anInternalAnswerSaysItDidntGoThroughAboveContinue() {
        var presses = 0
        show(InviteEntryUiState(input = link, notThrough = true), onContinue = { presses++ })
        tag("inviteEntry.fault").assertTextEquals("That didn't go through. Try again.")
        tag("inviteEntry.link.input").assertTextEquals(link)
        assertThat(top("inviteEntry.fault")).isLessThan(top("inviteEntry.commit.action"))
        press("inviteEntry.commit.action")
        assertThat(presses).isEqualTo(1)
    }

    // JoinInvalid.md:33, 35 — the ways out open SignIn and the bare feed.
    @Test
    fun theWaysOutOpenSignInAndTheFeed() {
        var signIn = 0
        var browse = 0
        show(
            InviteEntryUiState(input = link, invalid = true),
            onSignIn = { signIn++ },
            onBrowseFeed = { browse++ },
        )
        press("inviteEntry.signInDoor")
        press("inviteEntry.browse")
        assertThat(signIn to browse).isEqualTo(1 to 1)
    }

    // InviteEntry.md:33, JoinInvalid.md:39 — every way out refuses a press,
    // undimmed, from 200ms after the press of Continue, system Back with them.
    @Test
    fun theWaysOutHoldFrom200MsWhileContinueWaits() {
        val left = mutableListOf<String>()
        compose.mainClock.autoAdvance = false
        lateinit var pressSystemBack: () -> Unit
        compose.setContent {
            pressSystemBack = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher::onBackPressed
            InviteEntryScreen(
                InviteEntryUiState(input = link, inFlight = true),
                {},
                {},
                onSignIn = { left += "signIn" },
                onBrowseFeed = { left += "browse" },
                onBack = { left += "back" },
            )
        }
        val ways = listOf("inviteEntry.signInDoor", "inviteEntry.browse", "inviteEntry.header.back")
        compose.mainClock.advanceTimeBy(100)
        ways.forEach { compose.onNodeWithTag(it).performSemanticsAction(SemanticsActions.OnClick) }
        assertThat(left).containsExactly("signIn", "browse", "back").inOrder()
        compose.mainClock.advanceTimeBy(200)
        ways.forEach { compose.onNodeWithTag(it).assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick) }
        compose.runOnUiThread { pressSystemBack() }
        assertThat(left).hasSize(3)
    }

    // InviteEntry.md:41, JoinInvalid.md:43 — system Back opens what the arrow opens.
    @Test
    fun systemBackGoesWhereTheArrowGoes() {
        var back = 0
        lateinit var pressSystemBack: () -> Unit
        compose.setContent {
            pressSystemBack = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher::onBackPressed
            InviteEntryScreen(InviteEntryUiState(), {}, {}, {}, {}, onBack = { back++ })
        }
        compose.runOnUiThread { pressSystemBack() }
        assertThat(back).isEqualTo(1)
    }

    // InviteEntry.jsx, JoinInvalid.jsx, jakob N6 — both faces stand the full
    // head behind the header and lay the form as a sheet over its foot.
    @Test
    @Config(qualifiers = "w390dp-h844dp")
    fun bothFacesWearTheFullHeadBehindTheHeader() {
        var state by mutableStateOf(InviteEntryUiState())
        compose.setContent { InviteEntryScreen(state, {}, {}, {}, {}) }
        listOf(false, true).forEach { invalid ->
            state = InviteEntryUiState(invalid = invalid)
            compose.waitForIdle()
            assertThat(top("entry_head")).isEqualTo(0f)
            assertThat(top("inviteEntry.header")).isEqualTo(0f)
            assertThat(top("inviteEntry.title")).isWithin(1f).of(48f + 236f + 24f)
        }
    }

    // InviteEntry.md:47 — the head is hidden from assistive technology.
    @Test
    fun theHeadSaysNothingToAScreenReader() {
        show(InviteEntryUiState())
        tag("entry_head").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.HideFromAccessibility))
        assertThat(compose.onNodeWithTag("entry_head").fetchSemanticsNode().children).isEmpty()
    }

    // InviteEntry.md (the door's field): a press finding nothing that reads as
    // a link says so on the field.
    @Test
    fun aFieldThatHoldsNoLinkSaysSo() {
        show(InviteEntryUiState(input = "garbage", notALink = true))
        tag("inviteEntry.link.support").assertTextEquals("That doesn't look like an invite link.")
        tag("inviteEntry.title").assertTextEquals("Enter your invite")
    }

    // JoinInvalid.md:37 — the page scrolls.
    @Test
    fun thePageScrolls() {
        show(InviteEntryUiState(invalid = true))
        compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy)).assertExists()
    }

    // InviteEntry.md:37-39, JoinInvalid.md:45-47 — Continue stands disabled
    // with no line above it, speaking what it waits for; the first character
    // wakes it.
    @Test
    fun continueWaitsOnAnEmptyFieldThenWakes() {
        val waits = "Waiting for your invite link"
        var state by mutableStateOf(InviteEntryUiState(invalid = true))
        compose.setContent { InviteEntryScreen(state, {}, {}, {}, {}) }
        tag("inviteEntry.commit.action")
            .assertIsNotEnabled()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, waits))
        compose.onNode(hasText(waits), useUnmergedTree = true).assertDoesNotExist()
        state = state.copy(input = "h")
        compose.waitForIdle()
        tag("inviteEntry.commit.action")
            .assertIsEnabled()
            .assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription))
    }
}
