// THE DELETION LINK THAT DID NOT CONFIRM (DeleteAccountConfirmed.md:11-17;
// `DeleteAccountConfirmed.jsx`'s `answer` chip): no answer, a server fault and
// the spent rate limit, each over the one control that checks the link again.

package com.cogra.feature.settings

import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.google.common.truth.Truth.assertThat
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
class DeletionLinkUnansweredTest {

    @get:Rule
    val compose = createComposeRule()

    private val deletions = ScriptedAccountDeletionRepository()
    private val grace = AccountDeletion(NOW.plusSeconds(7 * 86_400), includesContent = false)
    private val limited = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))

    private fun tag(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun stands(tag: String) = tag(tag).runCatching { fetchSemanticsNode() }.isSuccess

    private fun open(answer: Outcome<AccountDeletion?>, signedIn: Boolean = false) {
        deletions.confirm = answer
        val vm = DeleteAccountConfirmedViewModel(deletions, AccountDeletionState(deletions)).also { it.clock = { NOW } }
        vm.start("t", signedIn)
        compose.setContent {
            val state by vm.state.collectAsState()
            DeleteAccountConfirmedScreen(
                state = state,
                signedIn = signedIn,
                onToggleSweep = vm::onToggleSweep,
                onAdd = vm::onAdd,
                onRetry = vm::onRetry,
                onGoToFeed = {},
                onSignIn = {},
            )
        }
        compose.waitForIdle()
    }

    /** The fault alone in the page's place: nothing is confirmed, so nothing says the link was the proof. */
    private fun theFaultStands(node: String, line: String) {
        tag(node).assertExists()
        tag(LINE).assertTextEquals(line)
        compose.onNodeWithTag(RETRY).assertTextEquals("Try again")
        listOf("title", "body", "add", "sweep", "proof", "onward").forEach { part ->
            tag("deleteAccount.$part").assertDoesNotExist()
        }
    }

    // DeleteAccountConfirmed.md:11.
    @Test
    fun `no_answer_reads_the_deletions_own_line_over_try_again`() {
        open(Outcome.Failed(IOException("offline")))
        theFaultStands(FAULT, UNCONFIRMED)
    }

    // DeleteAccountConfirmed.md:13.
    @Test
    fun `a_server_fault_reads_the_same_no_answer_line`() {
        open(Outcome.Failed(ServerFaultException(listOf("boom"))), signedIn = true)
        theFaultStands(FAULT, UNCONFIRMED)
    }

    // DeleteAccountConfirmed.md:15, :17.
    @Test
    fun `the_rate_limit_reads_too_many_tries_and_try_again_checks_the_same_link`() {
        open(limited)
        theFaultStands(LIMITED, "Too many tries. Wait a little, then try again.")

        deletions.confirm = Outcome.Success(grace)
        compose.onNodeWithTag(RETRY).performClick()
        compose.waitForIdle()

        assertThat(deletions.confirms).containsExactly("t" to false, "t" to false)
        tag("deleteAccount.title").assertTextEquals("Your account is deleted in 7 days")
        tag(LIMITED).assertDoesNotExist()
    }

    /** Every path the registry gives the board is worn in one of its three answers, each fault by its key. */
    @Test
    fun `every_registered_path_stands_in_one_of_the_landings_answers`() {
        val nodes = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject("DeleteAccountConfirmed").getJSONObject("nodes")
        val keys = nodes.getJSONArray("deleteAccount.fault")
        val roots = (0 until keys.length()).map { "deleteAccount.fault:${keys.getString(it)}" }
        val registered = nodes.keys().asSequence().filter { it != "deleteAccount.fault" }.toList() + roots

        val worn = mutableSetOf<String>()
        fun look() = registered.filterTo(worn) { stands(it) }
        open(Outcome.Failed(IOException("offline")))
        look()
        for (answer in listOf(limited, Outcome.Success(grace))) {
            deletions.confirm = answer
            compose.onNodeWithTag(RETRY).performClick()
            compose.waitForIdle()
            look()
        }
        assertThat(worn).containsExactlyElementsIn(registered)
    }

    private companion object {
        const val FAULT = "deleteAccount.fault:fault"
        const val LIMITED = "deleteAccount.fault:limited"
        const val RETRY = "deleteAccount.fault.retry"
        const val LINE = "delete_confirmed_fault_line"
        const val UNCONFIRMED = "Can't reach the server — the deletion can't be confirmed right now."
    }
}
