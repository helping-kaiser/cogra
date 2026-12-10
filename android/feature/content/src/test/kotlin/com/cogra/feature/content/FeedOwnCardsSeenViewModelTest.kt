// THE READER'S OWN CARDS GO OUT AS ANY OTHERS (History.md:7): the feed view
// model hands an own post, landed or still settling, to the seen tracker and
// sends it at the checkpoint — nothing between the list and the server drops
// it. The screen's half is `OwnCardsSeenTest`. Its own class: the harness is
// `FeedViewModelTest`'s, which is at detekt's size bound.

package com.cogra.feature.content

import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.Landing
import com.cogra.domain.Outcome
import com.cogra.domain.content.LandingSignal
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.feed.CommittedFeedFilter
import com.cogra.domain.feed.FeedViewer
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.history.SeenRecord
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.removal.RemovedMarks
import com.cogra.domain.score.FeedStandings
import com.cogra.domain.testing.FakeSeenRecordStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryCommittedFilterStore
import com.cogra.domain.testing.InMemoryReaderDefaultStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.ScriptedFeedRepository
import com.cogra.domain.testing.ScriptedHeldTopicsRepository
import com.cogra.domain.testing.ScriptedSeenHistory
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.rankingOf
import com.cogra.domain.testing.testPost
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
class FeedOwnCardsSeenViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val appScope = TestScope(dispatcher)
    private val history = RecordingViewHistoryRepository()
    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val server = ScriptedSeenHistory().apply { reader = "u1" }
    private val feed = ScriptedFeedRepository()

    /** The reader reads their own view: no borrowed view stands. */
    private val ownView = object : ThrowingAccountRepository() {
        override suspend fun borrowedView(): Outcome<ActorRef?> = Outcome.Success(null)
    }
    private val seenRecord by lazy { SeenRecord(FakeSeenRecordStore(), server, session, appScope) }
    private val seenTracker by lazy { SeenTracker(history, session, appScope, seenRecord) }

    private fun viewModel() = FeedViewModel(
        feed,
        FeedViewer(ownView, session),
        seenRecord,
        LandingSignal(),
        SensitiveReveals(),
        SeenPosts(),
        "https://cogra.example",
        seenTracker,
        HiddenSet(RecordingHiddenRepository(), session, appScope),
        ReaderDefaults(InMemoryReaderDefaultStore(), session),
        ScriptedHeldTopicsRepository(),
        RemovedMarks(),
        CommittedFeedFilter(InMemoryCommittedFilterStore(), session),
        FeedStandings(),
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
    fun theReadersOwnCardsGoOutAsAnyOthers() = runTest(dispatcher) {
        val me = ActorRef("u1", "me")
        feed.posts["own-landed"] = testPost("own-landed", author = me)
        feed.posts["own-settling"] = testPost("own-settling", author = me, landing = Landing.Pending)
        feed.answer = Outcome.Success(rankingOf("own-landed", "own-settling"))
        val vm = viewModel()
        settle()
        assertThat(vm.state.value.posts.map { it.id }).containsExactly("own-landed", "own-settling").inOrder()

        vm.seenCards.onCardsSeen(listOf("own-landed", "own-settling"))
        vm.seenCards.onSeenCheckpoint()
        settle()
        assertThat(history.calls).containsExactly(listOf("own-landed", "own-settling"))
    }
}
