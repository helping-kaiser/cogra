package com.cogra.feature.invites

import android.content.ClipboardManager
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.Outcome
import com.cogra.domain.UserProfile
import com.cogra.domain.invites.InviteLinkInfo
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Duration
import java.time.Instant

/** A clipboard that refuses every write, as the platform's can (a SecurityException). */
private class RefusingClipboard : Clipboard {
    var attempts = 0

    override suspend fun getClipEntry(): ClipEntry? = null

    override suspend fun setClipEntry(clipEntry: ClipEntry?) {
        attempts++
        throw SecurityException("the platform refused the write")
    }

    override val nativeClipboard: ClipboardManager
        get() = error("the fake clipboard fronts no platform manager")
}

/**
 * A live link's copy through the route and its real state holder, where the
 * clipboard's answer is read (Invites.md:95): a refused copy is silent.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h2400dp")
class InvitesCardCopyTest {

    @get:Rule
    val compose = createComposeRule()

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val writes = SealingWriteRepository(actor)
    private val invites = ScriptedInvitesRepository(writes)
    private val account = object : ThrowingAccountRepository() {
        override suspend fun me(): Outcome<UserProfile?> =
            Outcome.Success(UserProfile("u", "jakob", null, AccountState.MEMBER, true, null))
    }

    private val link = InviteLinkInfo(
        id = "8f3c1d2a-5b47-4e90-9a61-2d7fbc084e15",
        singleUse = true,
        createdAt = Instant.now(),
        expiresAt = Instant.now().plus(Duration.ofDays(7)),
        revokedAt = null,
        usable = true,
    )

    @Test
    fun invites95_aRefusedCopyIsSilentAndTheLinkStaysWholeOnItsCard() {
        invites.links += link
        val clipboard = RefusingClipboard()
        val viewModel = InvitesViewModel(
            invites,
            account,
            WriteSigner(writes, identity),
            identity,
            StanceSignals(),
            "https://cogra.example",
            InMemoryKeptPickStore(),
        )
        compose.setContent {
            CompositionLocalProvider(LocalClipboard provides clipboard) {
                InvitesRoute(
                    from = null,
                    onBack = {},
                    onNotMember = {},
                    onRestoreKey = {},
                    viewModel = viewModel,
                )
            }
        }
        val address = "https://cogra.example/join/${link.id}"
        compose.onNodeWithTag("invites.link.address", useUnmergedTree = true).assertTextEquals(address)

        compose.onNodeWithTag("invites.link.copy", useUnmergedTree = true).performClick()
        compose.waitForIdle()

        // The press reached the clipboard, and the clipboard refused it.
        assertThat(clipboard.attempts).isEqualTo(1)
        // NEVER Link copied, NEVER a line or a Retry, the link whole on its card.
        compose.onAllNodesWithText("Link copied", useUnmergedTree = true).assertCountEquals(0)
        compose.onNodeWithTag("invites.link.copyFault", useUnmergedTree = true).assertDoesNotExist()
        compose.onAllNodesWithText("That didn't go through.", useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithText("Retry", useUnmergedTree = true).assertCountEquals(0)
        compose.onNodeWithTag("invites.link.address", useUnmergedTree = true).assertTextEquals(address)
        assertThat(viewModel.state.value.snack).isNull()
    }
}
