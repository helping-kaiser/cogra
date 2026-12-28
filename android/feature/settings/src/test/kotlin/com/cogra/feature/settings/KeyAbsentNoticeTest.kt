// Your key with the key elsewhere, against YourKeyAbsent.md, its board and
// the registry.

package com.cogra.feature.settings

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.settings.SettingsAccount
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class KeyAbsentNoticeTest {

    @get:Rule
    val compose = createComposeRule()

    private val gate = FakeKeyGate(KeyGateResult.Granted)
    private var restores = 0
    private var state by mutableStateOf(KeyExportUiState(revealed = true))

    private fun render(absence: KeyAbsence? = KeyAbsence.RESTORABLE) = compose.setContent {
        KeyExportScreen(
            state = state,
            onReveal = {},
            onBack = {},
            keyGate = gate,
            absence = absence,
            onRestoreKey = { restores++ },
        )
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun top(tag: String) = node(tag).fetchSemanticsNode().positionInRoot.y

    @Test
    fun theNoticeLeadsThePageOverTheParagraph() {
        render()
        node("yourKey.notice.title").assertTextEquals("Your key isn't in this app")
        node("yourKey.body").assertTextEquals(
            "This key signs everything you publish, and it lives only on the device it was made on. Store a copy " +
                "somewhere safe and you keep it whatever happens to CoGra. Anyone who has a copy can act as you.",
        )
        assertThat(top("yourKey.body")).isGreaterThan(top("yourKey.notice"))
    }

    /** "no key card is drawn, neither empty nor with a placeholder", and "NEVER an unlock ... is asked for". */
    @Test
    fun noCardNoNoteAndNoUnlockStand() {
        render()
        compose.waitForIdle()
        listOf("yourKey.exportCard", "yourKey.note", "key_export_reveal", "yourKey.fault")
            .forEach { node(it).assertDoesNotExist() }
        assertThat(gate.asked).isEqualTo(0)
    }

    @Test
    @Config(qualifiers = "w320dp-h240dp")
    fun restoreTheKeyIsWithinReachOnASmallScreen() {
        render()
        compose.onNodeWithTag("yourKey.notice.restore").performScrollTo().assertIsDisplayed()
            .assertTextEquals("Restore the key").performClick()
        assertThat(restores).isEqualTo(1)
    }

    /** "the no-backup sentence in place of its line and no Restore the key". */
    @Test
    fun withoutABackupTheNoticeSaysSoAndOffersNoRestore() {
        render(KeyAbsence.NO_BACKUP)
        node("key_absent_no_backup").assertTextEquals(
            "This account has no backup, so the key can't be brought here yet. Make a recovery code on the device " +
                "that holds it, then restore it here. Until then, anything you sign waits as pending.",
        )
        node("yourKey.notice.restore").assertDoesNotExist()
        node("yourKey.notice.title").assertTextEquals("Your key isn't in this app")
    }

    // YourKeyAbsent.md:29 (:31 by the words): no "?", no `Restore the key`, nothing else on the notice to press.
    @Test
    fun anAccountThatCanNeverSignAgainReadsTheStandingCardsWords() {
        render(KeyAbsence.GONE)
        node("yourKey.notice.title").assertTextEquals("This account can't sign anymore")
        node("key_gone_body").assertTextEquals(
            "Its only key is gone, and CoGra can never reissue it. You can still sign in and read, change your " +
                "password and remove what you posted — or delete the account.",
        )
        listOf("yourKey.notice.restore", "yourKey.notice.help", "key_absent_no_backup")
            .forEach { node(it).assertDoesNotExist() }
        assertThat(top("yourKey.body")).isGreaterThan(top("yourKey.notice"))
    }

    /** Until this device's store has answered no notice stands, so `Restore the key` never comes and goes. */
    @Test
    fun noNoticeStandsBeforeTheDeviceHasAnswered() {
        render(absence = null)
        node("yourKey.notice").assertDoesNotExist()
        node("yourKey.body").assertExists()
    }

    @Test
    fun theQuestionMarkOpensYourKeysText() {
        render()
        compose.onNodeWithTag("yourKey.notice.help").performClick()
        node("key_absent_help_dialog").assertExists()
        compose.onNodeWithText("Signing needs your key, and it isn't in this app", substring = true).assertExists()
    }

    /** "the key is restored from here -> Your key comes back": the notice goes with the key's return. */
    @Test
    fun theNoticeGoesOnceTheKeyIsHere() {
        render()
        state = KeyExportUiState(held = true, refused = true)
        compose.waitForIdle()
        node("yourKey.notice").assertDoesNotExist()
        compose.onNodeWithTag("key_export_reveal").assertExists()
    }

    @Test
    fun everyRegisteredPathStandsOnThePage() {
        render()
        val registered = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject("YourKeyAbsent").getJSONObject("nodes").keys().asSequence().toSet()
        val worn = compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
            .fetchSemanticsNodes()
            .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag) }
        assertThat(registered).isNotEmpty()
        assertThat(worn).containsAtLeastElementsIn(registered)
    }

    // ------------------------------------------------- what the page may say

    private val identity = FakeIdentityStore()
    private val tokens = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val notices = SecurityNotices(identity, tokens)

    private fun absenceAfter(answer: Outcome<SettingsAccount?>): KeyAbsence? {
        val settings: SettingsRepository = object : ThrowingSettingsRepository() {
            override suspend fun settingsAccount(): Outcome<SettingsAccount?> = answer
        }
        val vm = KeyAbsentViewModel(settings, notices)
        vm.onAbsent()
        compose.waitForIdle()
        return vm.absence.value
    }

    private val noBackup = Outcome.Success(account(keyBackupCreatedAt = null))
    private val backedUp = Outcome.Success(account(keyBackupCreatedAt = Instant.EPOCH))
    private val offline = Outcome.Failed(IOException("offline"))

    /** Only the account's own answer takes `Restore the key` away; a failed read leaves the way there. */
    @Test
    fun onlyAnAccountReadWithoutABackupSaysThereIsNone() {
        assertThat(absenceAfter(noBackup)).isEqualTo(KeyAbsence.NO_BACKUP)
        assertThat(absenceAfter(backedUp)).isEqualTo(KeyAbsence.RESTORABLE)
        assertThat(absenceAfter(Outcome.Success(null))).isEqualTo(KeyAbsence.RESTORABLE)
        assertThat(absenceAfter(offline)).isEqualTo(KeyAbsence.RESTORABLE)
    }

    // YourKeyAbsent.md:31: what `Got it` left here needs no server to be said.
    @Test
    fun oncePutAwayTheNoticeLeavesTheAccountKnownToSignNoMore() = runBlocking {
        notices.postLockLost("u1")
        notices.dismissLockLost(onlyKeyGone = true)
        assertThat(absenceAfter(offline)).isEqualTo(KeyAbsence.GONE)
        assertThat(absenceAfter(noBackup)).isEqualTo(KeyAbsence.GONE)
        // The account can sign again where a backup is there after all.
        assertThat(absenceAfter(backedUp)).isEqualTo(KeyAbsence.RESTORABLE)
    }

    // :29: the notice still waiting for `Got it` tells the same fact, once the account says it has no backup.
    @Test
    fun aWaitingNoticeSaysTheSameWithoutABackupAlone() = runBlocking {
        notices.postLockLost("u1")
        assertThat(absenceAfter(noBackup)).isEqualTo(KeyAbsence.GONE)
        assertThat(absenceAfter(offline)).isEqualTo(KeyAbsence.RESTORABLE)
        assertThat(absenceAfter(backedUp)).isEqualTo(KeyAbsence.RESTORABLE)
    }
}
