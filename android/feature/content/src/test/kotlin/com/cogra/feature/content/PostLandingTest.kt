// THE LANDING AFTER CREATING A POST, AND AFTER EDITING ONE, COUNTS FOR NOTHING
// (jakob 2026-12-16, seam 669 point 2): when the post's page is a landing, and
// when it is met again. The screen's half is `PostPageSeenTest`; the whole
// graph's, `OwnLandingSeenNavigationTest` in :app.

package com.cogra.feature.content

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
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PostLandingTest {

    private val dispatcher = StandardTestDispatcher()
    private val appScope = TestScope(dispatcher)
    private val session = FakeTokenStore()

    private fun viewModel() = PostDetailViewModel(
        object : ThrowingContentRepository() {},
        LandingSignal(),
        SensitiveReveals(),
        SeenPosts(),
        "https://cogra.example",
        SeenTracker(
            RecordingViewHistoryRepository(),
            session,
            appScope,
            SeenRecord(FakeSeenRecordStore(), ScriptedSeenHistory(), session, appScope),
        ),
    )

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun theRoutesOwnWordMakesTheFirstFrameALandingBeforeThePageOpens() {
        assertThat(pageCountsForNothing(PageLanding.NOT_OPENED, opensAsLanding = true, ownEditReturned = false))
            .isTrue()
        assertThat(pageCountsForNothing(PageLanding.NOT_OPENED, opensAsLanding = false, ownEditReturned = false))
            .isFalse()
    }

    @Test
    fun theOwnEditsReturnIsALandingInTheFrameItArrives() {
        assertThat(pageCountsForNothing(PageLanding.MET, opensAsLanding = false, ownEditReturned = true)).isTrue()
    }

    @Test
    fun aPageMetAgainCountsWhateverItsRouteSays() {
        assertThat(pageCountsForNothing(PageLanding.MET, opensAsLanding = true, ownEditReturned = false)).isFalse()
        assertThat(pageCountsForNothing(PageLanding.LANDING, opensAsLanding = false, ownEditReturned = false))
            .isTrue()
    }

    @Test
    fun aPageOpenedByCreatingOrEditingIsALandingUntilTheReaderLeavesIt() {
        val vm = viewModel()
        vm.start("p1", opensAsLanding = true)
        assertThat(vm.landing.value).isEqualTo(PageLanding.LANDING)
        // The same page started again (a configuration change) stays the landing.
        vm.start("p1", opensAsLanding = true)
        assertThat(vm.landing.value).isEqualTo(PageLanding.LANDING)

        vm.leftPage()
        assertThat(vm.landing.value).isEqualTo(PageLanding.MET)
        // Back to it: the route still says `published`, the page is met again.
        vm.start("p1", opensAsLanding = true)
        assertThat(vm.landing.value).isEqualTo(PageLanding.MET)
    }

    @Test
    fun anOrdinaryVisitIsMetAndTheOwnEditsReturnMakesItALanding() {
        val vm = viewModel()
        vm.start("p1")
        assertThat(vm.landing.value).isEqualTo(PageLanding.MET)

        vm.landAfterOwnEdit()
        assertThat(vm.landing.value).isEqualTo(PageLanding.LANDING)
        vm.leftPage()
        assertThat(vm.landing.value).isEqualTo(PageLanding.MET)
    }
}
