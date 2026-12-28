// Every path the registry names for the boards that draw the key and the line
// where it is not given: YourKey, DeleteAccount, DeleteAccountPending,
// AccountFrozen and SignOutConfirm, each drawn in its own states.

package com.cogra.feature.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.DeletionStanding
import com.cogra.domain.hidden.HiddenEntry
import com.cogra.domain.hidden.HiddenPerson
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.identity.ExportedSecret
import com.cogra.domain.identity.LockFault
import com.cogra.domain.identity.SecretKind
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class KeyFaultBoardsTest {

    @get:Rule
    val compose = createComposeRule()

    private val gate = FakeKeyGate(KeyGateResult.Denied)
    private var stand by mutableIntStateOf(0)

    private val shown = KeyExportUiState(
        secrets = listOf(ExportedSecret(SecretKind.ACTOR_KEY, pem = "pem", hex = "hex")),
        revealed = true,
        held = true,
    )
    private val refused = KeyExportUiState(held = true, refused = true)
    private val notGiven = KeyExportUiState(held = true, revealed = true)
    private val noKey = KeyExportUiState(revealed = true)

    /** Each path [board] registers stands in one of [stands], but for those [notHere] names. */
    private fun everyPathStands(board: String, notHere: Set<String>, vararg stands: @Composable () -> Unit) {
        compose.setContent { key(stand) { stands[stand]() } }
        val worn = stands.indices.flatMap {
            stand = it
            compose.waitForIdle()
            compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
                .fetchSemanticsNodes()
                .mapNotNull { node -> node.config.getOrNull(SemanticsProperties.TestTag)?.substringBefore(':') }
        }.toSet()
        val registered = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes").keys().asSequence().toSet()
        assertThat(registered).containsAtLeastElementsIn(notHere)
        assertThat(registered - worn).isEqualTo(notHere)
    }

    @Composable
    private fun Step(state: KeyExportUiState, node: DataNode, unkept: Boolean = false) =
        KeyStep(state, onReveal = {}, onUnlockRefused = {}, node = node, keyGate = gate, unkept = unkept)

    private fun yourKey(state: KeyExportUiState): @Composable () -> Unit = {
        KeyExportScreen(state = state, onReveal = {}, onBack = {}, keyGate = gate)
    }

    @Test
    fun theKeysOwnPage() = everyPathStands("YourKey", emptySet(), yourKey(shown), yourKey(notGiven))

    private fun request(case: DeleteAccountCase, key: KeyExportUiState): @Composable () -> Unit = {
        DeleteAccountScreen(
            state = DeleteAccountUiState(case = case, forgets = true),
            onBack = {},
            onToggleSweep = {},
            onSend = {},
            onDeleteNow = {},
            keyStep = { unkept -> Step(key, DataNode("deleteAccount.export"), unkept) },
        )
    }

    @Test
    fun theDeletionRequest() = everyPathStands(
        "DeleteAccount",
        BROWSERS_OWN_GATE,
        request(DeleteAccountCase.MEMBER, shown),
        request(DeleteAccountCase.MEMBER, refused),
        request(DeleteAccountCase.MEMBER, notGiven),
        request(DeleteAccountCase.APPLICANT, shown),
    )

    private fun grace(key: KeyExportUiState): @Composable () -> Unit = {
        DeleteAccountPendingScreen(
            DeleteAccountPendingUiState(
                deletion = AccountDeletion(NOW.plusSeconds(6 * 86_400), includesContent = false),
                now = NOW,
            ),
            onBack = {},
            onCancel = {},
            keyStep = { Step(key, DataNode("deleteAccount.export")) },
        )
    }

    @Test
    fun theGracePage() = everyPathStands(
        "DeleteAccountPending",
        BROWSERS_OWN_GATE,
        grace(shown),
        grace(refused),
        grace(notGiven),
    )

    private fun frozen(key: KeyExportUiState): @Composable () -> Unit = {
        FrozenScreen(
            signingOut = false,
            onLeave = {},
            keyStep = {
                KeyStep(
                    state = key,
                    onReveal = {},
                    onUnlockRefused = {},
                    node = DataNode("frozen.export"),
                    keyGate = gate,
                    absent = { FrozenKeyAbsent() },
                )
            },
        )
    }

    @Test
    fun theFrozenScreen() {
        everyPathStands(
            "AccountFrozen",
            setOf(
                "frozen.export.current",
                "frozen.export.current.input",
                "frozen.export.current.label",
                "frozen.export.sealed",
            ),
            frozen(shown),
            frozen(refused),
            frozen(notGiven),
            frozen(noKey),
        )
        // The last stand drawn is the phone's without a key, under its registered key.
        compose.onNodeWithTag("frozen.keyAbsent:no-key-phone", useUnmergedTree = true).assertExists()
    }

    /** One person hidden, so the row that opens their list has its chevron. */
    private val hidden = HiddenSet(
        RecordingHiddenRepository().apply {
            val person = HiddenPerson("p1", "juno", "Juno Baptiste", avatarUrl = null, redacted = false)
            served = Outcome.Success(listOf(HiddenEntry(person, NOW)))
        },
        FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") },
        CoroutineScope(Dispatchers.Unconfined),
    )

    private fun signOut(key: KeyExportUiState, fault: LockFault? = null): @Composable () -> Unit = {
        SettingsScreen(
            state = SettingsUiState(
                account = account(keyBackupCreatedAt = null),
                actorKeyHere = true,
                now = NOW,
                signOutConfirmOpen = true,
                lockFault = fault,
                deletion = DeletionStanding(AccountDeletionPath.BY_LINK, null),
            ),
            versionName = "0.1.0",
            actions = SettingsActions(),
            doors = SettingsDoors(),
            keyStep = { Step(key, DataNode("settings.dialog.export")) },
            hidden = hidden,
            keyGate = gate,
        )
    }

    @Test
    fun theSignOutWithoutABackup() = everyPathStands(
        "SignOutConfirm",
        emptySet(),
        signOut(shown),
        signOut(notGiven, LockFault.NO_ANSWER),
    )

    private companion object {
        /** The recovery code a browser asks before it shows the key; a phone asks its own unlock (YourKeyGate.md). */
        val BROWSERS_OWN_GATE = setOf(
            "deleteAccount.export.current",
            "deleteAccount.export.current.input",
            "deleteAccount.export.current.label",
            "deleteAccount.export.sealed",
        )
    }
}
