// A POST'S OWN PAGE IS A SEEING (jakob 2026-12-09; History.md:5, :7): the
// detail's view model hands the page's reports to the one seen tracker the
// lists report to, so the post joins the seen record and goes out at the
// checkpoint like a list card — and nothing is recorded without a session. The
// screen's half is `PostPageSeenTest`.

package com.cogra.feature.content

import com.cogra.core.designsystem.EdgeSighting
import com.cogra.domain.AuthTokens
import com.cogra.domain.content.LandingSignal
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.history.SeenRecord
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.testing.FakeSeenRecordStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.ScriptedSeenHistory
import com.cogra.domain.testing.ThrowingContentRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PostPageSeenViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val appScope = TestScope(dispatcher)
    private val history = RecordingViewHistoryRepository()
    private val session = FakeTokenStore()
    private val seenRecord by lazy {
        SeenRecord(FakeSeenRecordStore(), ScriptedSeenHistory().apply { reader = "u1" }, session, appScope)
    }

    private fun viewModel() = PostDetailViewModel(
        object : ThrowingContentRepository() {},
        LandingSignal(),
        SensitiveReveals(),
        SeenPosts(),
        "https://cogra.example",
        SeenTracker(history, session, appScope, seenRecord),
    )

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun thePagesPostJoinsTheSeenRecordAndGoesOutAtTheCheckpoint() = runTest(dispatcher) {
        session.tokens.value = AuthTokens("a", "r", "u1")
        val vm = viewModel()
        settle()

        vm.seenReports.onSeen(listOf("p1"))
        // A frame later the block still stands in view: once per session.
        vm.seenReports.onSeen(listOf("p1"))
        vm.seenReports.onCheckpoint()
        settle()

        assertThat(history.calls).containsExactly(listOf("p1"))
        assertThat(seenRecord.seenIds()).contains("p1")
    }

    @Test
    fun aTallPostIsSeenOnceBothItsEdgesHaveStoodOnScreen() = runTest(dispatcher) {
        session.tokens.value = AuthTokens("a", "r", "u1")
        val vm = viewModel()
        settle()

        vm.seenReports.onEdgesSeen(listOf(EdgeSighting("p1", top = true, bottom = false)))
        vm.seenReports.onCheckpoint()
        settle()
        assertThat(history.calls).isEmpty()

        vm.seenReports.onEdgesSeen(listOf(EdgeSighting("p1", top = false, bottom = true)))
        vm.seenReports.onCheckpoint()
        settle()
        assertThat(history.calls).containsExactly(listOf("p1"))
    }

    @Test
    fun withoutASessionNothingIsRecordedOrSent() = runTest(dispatcher) {
        val vm = viewModel()
        settle()

        vm.seenReports.onSeen(listOf("p1"))
        vm.seenReports.onCheckpoint()
        settle()

        assertThat(history.calls).isEmpty()
        assertThat(seenRecord.seenIds()).isEmpty()
    }
}
