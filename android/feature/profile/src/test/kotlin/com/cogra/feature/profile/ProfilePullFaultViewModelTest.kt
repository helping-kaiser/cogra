// A pull that did not arrive over what a profile tab lists (Profile.md:99/:101,
// ProfileOther.md:113/:115, ProfilePosts.md:33/:35, ProfileComments.md:37/:39):
// the view model raises the tab's refresh line, keeps what is shown, and lets
// the line go once a refresh arrives; an empty tab keeps its first-page fault.

package com.cogra.feature.profile

import androidx.lifecycle.SavedStateHandle
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.ProfileComment
import com.cogra.domain.ProfileView
import com.cogra.domain.RecordRow
import com.cogra.domain.UserProfile
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testSeenRecord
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
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfilePullFaultViewModelTest {

    private val dispatcher = StandardTestDispatcher()

    private class Profiles : ThrowingProfileRepository() {
        var mine: Outcome<ProfileView?> = Outcome.Success(testProfile(id = "u1", handle = "jakob"))
        var posts: Outcome<Page<PostView>> = Outcome.Success(Page(emptyList(), null, false))

        override suspend fun myProfile(): Outcome<ProfileView?> = mine

        override suspend fun profilePosts(authorId: String, after: String?): Outcome<Page<PostView>> = posts

        override suspend fun profileComments(authorId: String, after: String?): Outcome<Page<ProfileComment>> =
            Outcome.Success(Page(emptyList(), null, false))

        override suspend fun chronicle(authorId: String, first: Int, after: String?): Outcome<Page<RecordRow>> =
            Outcome.Success(Page(emptyList(), null, false))

        override suspend fun figures(actorId: String) = Outcome.Failed(IOException("not scripted"))
    }

    private class Account : ThrowingAccountRepository() {
        override suspend fun me(): Outcome<UserProfile?> =
            Outcome.Success(UserProfile("u1", "jakob", null, AccountState.MEMBER, true, null))
    }

    private val profiles = Profiles()
    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val seenTracker = TestScope(dispatcher).let { scope ->
        SeenTracker(RecordingViewHistoryRepository(), session, scope, testSeenRecord(session, scope))
    }

    private val signed = SignedProfile(session, TestScope(dispatcher))

    private fun viewModel() = ProfileViewModel(SavedStateHandle(), profiles, Account(), seenTracker, signed)

    private val offline = Outcome.Failed(IOException("offline"))

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    private fun TestScope.postsShown(): ProfileViewModel {
        profiles.posts = Outcome.Success(Page(listOf(testPost("p1")), null, false))
        val vm = viewModel()
        vm.start(null)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.posts.map { it.id }).containsExactly("p1")
        return vm
    }

    @Test
    fun aPullWhoseListDoesNotArriveRaisesTheLineAndKeepsTheCards() = runTest(dispatcher) {
        val vm = postsShown()
        profiles.posts = offline
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.pullFailed).isTrue()
        assertThat(s.pageFailed).isFalse()
        assertThat(s.posts.map { it.id }).containsExactly("p1")
    }

    @Test
    fun aPullWhoseProfileReadDoesNotArriveRaisesTheLineToo() = runTest(dispatcher) {
        val vm = postsShown()
        profiles.mine = offline
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pullFailed).isTrue()
        assertThat(vm.state.value.posts.map { it.id }).containsExactly("p1")
    }

    @Test
    fun theLineGoesOnceARefreshArrives() = runTest(dispatcher) {
        val vm = postsShown()
        profiles.posts = offline
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pullFailed).isTrue()

        profiles.posts = Outcome.Success(Page(listOf(testPost("p2"), testPost("p1")), null, false))
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pullFailed).isFalse()
        assertThat(vm.state.value.posts.map { it.id }).containsExactly("p2", "p1").inOrder()
    }

    @Test
    fun aQuietReturnNeverRaisesTheLine() = runTest(dispatcher) {
        val vm = postsShown()
        profiles.posts = offline
        vm.onReturn()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pullFailed).isFalse()
    }

    @Test
    fun anEmptyTabsFailedPullKeepsItsFirstPageFault() = runTest(dispatcher) {
        val vm = viewModel()
        vm.start(null)
        dispatcher.scheduler.advanceUntilIdle()
        profiles.posts = offline
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pullFailed).isFalse()
        assertThat(vm.state.value.pageFailed).isTrue()
    }

    @Test
    fun aTabSwitchLetsTheLineGo() = runTest(dispatcher) {
        val vm = postsShown()
        profiles.posts = offline
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onTabChange(ProfileTab.COMMENTS)
        assertThat(vm.state.value.pullFailed).isFalse()
    }
}
