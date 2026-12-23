package com.cogra.feature.settings

import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.identity.ExportedSecret
import com.cogra.domain.identity.SecretKind
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
class KeyExportScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val actorKey = ExportedSecret(
        kind = SecretKind.ACTOR_KEY,
        pem = "-----BEGIN PRIVATE KEY-----\nMC4=\n-----END PRIVATE KEY-----",
        hex = "d4ee72db",
    )

    private fun render(
        state: KeyExportUiState = KeyExportUiState(refused = true),
        onReveal: () -> Unit = {},
        onBack: () -> Unit = {},
        keyGate: KeyGate = FakeKeyGate(KeyGateResult.Granted),
    ) {
        compose.setContent {
            KeyExportScreen(
                state = state,
                onReveal = onReveal,
                onBack = onBack,
                keyGate = keyGate,
                absence = KeyAbsence.RESTORABLE,
            )
        }
    }

    @Test
    fun nothingIsShownBeforeTheDeviceConfirms() {
        render()
        compose.onNodeWithTag("key_export_reveal").assertExists()
        compose.onNodeWithTag("yourKey.exportCard.pem.value").assertDoesNotExist()
        compose.onNodeWithTag("yourKey.exportCard.hex.value").assertDoesNotExist()
    }

    @Test
    fun aConfirmedRevealAsksForTheSecrets() {
        var revealed = false
        render(onReveal = { revealed = true })
        compose.onNodeWithTag("key_export_reveal").performClick()
        compose.waitForIdle()
        assertThat(revealed).isTrue()
    }

    @Test
    fun aRefusedConfirmationRevealsNothing() {
        var revealed = false
        render(onReveal = { revealed = true }, keyGate = FakeKeyGate(KeyGateResult.Denied))
        compose.onNodeWithTag("key_export_reveal").performClick()
        compose.waitForIdle()
        assertThat(revealed).isFalse()
    }

    @Test
    fun aPhoneThatCannotAskWarnsAndThenReveals() {
        var revealed = false
        render(onReveal = { revealed = true }, keyGate = FakeKeyGate(KeyGateResult.Unavailable))
        compose.onNodeWithTag("key_export_reveal").performClick()
        compose.waitForIdle()
        assertThat(revealed).isFalse()

        compose.onNodeWithTag("key_gate_continue").performClick()
        compose.waitForIdle()
        assertThat(revealed).isTrue()
    }

    @Test
    fun eachSecretShowsBothPortableForms() {
        render(KeyExportUiState(secrets = listOf(actorKey), revealed = true))
        compose.onNodeWithTag("yourKey.exportCard.pem.value").assertExists()
        compose.onNodeWithTag("yourKey.exportCard.hex.value").assertExists()
        compose.onNodeWithTag("key_export_reveal").assertDoesNotExist()
    }

    @Test
    fun aPhoneWithoutTheKeySaysSo() {
        render(KeyExportUiState(secrets = emptyList(), revealed = true))
        compose.onNodeWithTag("yourKey.notice").assertExists()
        compose.onNodeWithTag("yourKey.fault").assertDoesNotExist()
        compose.onNodeWithTag("yourKey.exportCard.pem.value").assertDoesNotExist()
    }

    /** YourKey.md:29, :35, :37 (`YourKey.jsx`, `wording` = `app`): the board's two paragraphs, letter for letter. */
    @Test
    fun thePageSpeaksOfThisAppInTheBoardsWords() {
        render(KeyExportUiState(secrets = listOf(actorKey), revealed = true))
        compose.onNodeWithTag("yourKey.header.title", useUnmergedTree = true).assertTextEquals("Your key")
        compose.onNodeWithTag("yourKey.body").assertTextEquals(
            "This key signs everything you publish, and it lives only in this app. Store a copy somewhere safe " +
                "and you keep it whatever happens to CoGra. Anyone who has a copy can act as you.",
        )
        compose.onNodeWithTag("yourKey.note")
            .assertTextEquals("Nothing here is sent anywhere — the key is read from this app and shown.")
    }

    /** The note says the key is shown, so it stands with the key alone. */
    @Test
    fun noNoteStandsWhereNoKeyIsShown() {
        render()
        compose.onNodeWithTag("yourKey.note").assertDoesNotExist()
    }

    /** Nothing asks and nothing is said while the page's first read is out. */
    @Test
    fun beforeTheReadAnswersOnlyTheParagraphStands() {
        render(KeyExportUiState())
        compose.onNodeWithTag("yourKey.body").assertExists()
        compose.onNodeWithTag("key_export_reveal").assertDoesNotExist()
        compose.onNodeWithTag("yourKey.fault").assertDoesNotExist()
    }

    /** The key step's line for the same failure is this page's own (DeleteAccount.md:75). */
    @Test
    fun aKeptKeyThatIsNotGivenReadsTheSameLineAsTheStep() {
        render(KeyExportUiState(held = true, revealed = true))
        compose.onNodeWithTag("yourKey.fault")
            .assertTextEquals("This phone doesn't hold your key. Restore it first from the home screen.")
        // Under the paragraph, with no card and no note (`YourKey.jsx`).
        val paragraph = compose.onNodeWithTag("yourKey.body").getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("yourKey.fault").getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(paragraph.bottom.value)
        listOf("yourKey.exportCard", "yourKey.note", "key_export_reveal")
            .forEach { compose.onNodeWithTag(it).assertDoesNotExist() }
    }

    // design/readme.md "Browse collapses, task pins" (backlog item 98): a
    // ceremony pins its top, so the way back never leaves mid-task.
    @Test
    @Config(qualifiers = "w360dp-h480dp")
    fun theTopBarStaysOnScreenAsThePageScrolls() {
        render(KeyExportUiState(secrets = List(3) { actorKey }, revealed = true))
        repeat(3) { compose.onRoot().performTouchInput { swipeUp() } }
        compose.waitForIdle()
        compose.onNodeWithTag("yourKey.header.back").assertIsDisplayed()
    }

    @Test
    fun theTopBarBackArrowReportsUp() {
        var back = false
        render(onBack = { back = true })
        compose.onNodeWithTag("yourKey.header.back")
            .assertContentDescriptionEquals("Back to settings")
            .performClick()
        assertThat(back).isTrue()
    }
}
