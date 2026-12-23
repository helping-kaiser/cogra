// A drill-in opened by handle whose read brings no profile, as the view model
// leaves it and the screen draws it: `ProfileUnreachable` and `ProfileNotFound`.

package com.cogra.feature.profile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.DpRect
import androidx.lifecycle.SavedStateHandle
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.ProfileView
import com.cogra.domain.UserProfile
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.testSeenRecord
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestDispatcher
import kotlinx.coroutines.test.TestScope
import java.io.IOException

/** The page a profile's [answer] leaves, driven by the real view model. */
@OptIn(ExperimentalCoroutinesApi::class)
internal class UnreadProfile(
    private val compose: ComposeContentTestRule,
    private val dispatcher: TestDispatcher,
    var answer: Outcome<ProfileView?>,
) {
    /** Every handle the profile was read by, in order. */
    val reads = mutableListOf<String>()

    private val profiles = object : ThrowingProfileRepository() {
        override suspend fun profileByHandle(handle: String): Outcome<ProfileView?> {
            reads += handle
            return answer
        }

        override suspend fun profilePosts(authorId: String, after: String?): Outcome<Page<PostView>> =
            Outcome.Success(Page(emptyList(), endCursor = null, hasNextPage = false))

        override suspend fun figures(actorId: String) = Outcome.Failed(IOException("not scripted"))
    }

    private val account = object : ThrowingAccountRepository() {
        override suspend fun me(): Outcome<UserProfile?> = Outcome.Success(null)
    }

    private val session = FakeTokenStore()
    private val viewModel = TestScope(dispatcher).let { scope ->
        ProfileViewModel(
            SavedStateHandle(),
            profiles,
            account,
            SeenTracker(RecordingViewHistoryRepository(), session, scope, testSeenRecord(session, scope)),
            SignedProfile(session, scope),
        )
    }

    private var drawn by mutableStateOf(viewModel.state.value)

    /** Opens the profile of [handle] and draws what its read left. */
    fun open(handle: String) {
        viewModel.start(handle)
        settle()
        compose.setContent {
            ProfileScreen(
                state = drawn,
                profileSavedResult = false,
                onProfileSavedResultConsumed = {},
                onTabChange = {},
                onLoadMore = {},
                onRetry = {
                    viewModel.refresh()
                    drawn = viewModel.state.value
                },
                onEdit = {},
                onOpenSettings = {},
                onOpenInvites = {},
                onOpenPost = {},
                onBack = {},
            )
        }
    }

    /** The read in flight answers, and the screen draws it. */
    fun settle() {
        dispatcher.scheduler.advanceUntilIdle()
        drawn = viewModel.state.value
    }

    fun shown(tag: String): Boolean = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    fun bounds(tag: String): DpRect = compose.onNodeWithTag(tag).getUnclippedBoundsInRoot()

    /** The style the one text under [tag] was laid out in. */
    fun styleOf(tag: String): TextStyle {
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithTag(tag).fetchSemanticsNode()
            .config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
        return layouts.single().layoutInput.style
    }
}
