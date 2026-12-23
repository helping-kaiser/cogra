// THE THREAD'S PLACE IS THE SURFACE'S, NOT THE DRAWN SHEET'S. The sheet is
// drawn only while the surface under it is resumed, so whatever comes over that
// surface takes the drawing away with no control in the sheet pressed: a link's
// screen, or the platform's own window (android's `ON_PAUSE`). The surface here
// is a `SaveableStateHolder`'s, which is how Navigation keeps an entry's saved
// state while another screen stands in front.

package com.cogra.feature.content

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.test.platform.app.InstrumentationRegistry
import com.cogra.domain.CommentPage
import com.cogra.domain.CommentView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.ReaderStanding
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.saved.SavedWrites
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.cogra.domain.testing.RecordingSavedRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.testComment
import com.cogra.feature.saved.HiddenHostViewModel
import com.cogra.feature.saved.SavedHostViewModel
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp")
class CommentsSheetPlaceTest {

    @get:Rule
    val compose = createComposeRule()

    private val stores = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    private val content = object : ThrowingContentRepository() {
        override suspend fun comments(
            postId: String,
            first: Int,
            after: String?,
            includePending: Boolean,
        ): Outcome<CommentPage?> {
            val thread = (0 until COMMENTS).map { testComment("c$it") }
                .map { if (it.id == BRANCHED) it.copy(replyCount = REPLIES) else it }
            return Outcome.Success(CommentPage(Page(thread, null, hasNextPage = false), total = COMMENTS))
        }

        override suspend fun commentReplies(
            commentId: String,
            first: Int,
            after: String?,
            includePending: Boolean,
        ): Outcome<Page<CommentView>> =
            Outcome.Success(Page((0 until REPLIES).map { testComment("r$it") }, null, hasNextPage = false))
    }

    /** The surface's entry: its lifecycle moved by hand, its view models outliving its composition. */
    private class Surface : LifecycleOwner, ViewModelStoreOwner {
        val registry: LifecycleRegistry = LifecycleRegistry.createUnsafe(this).apply {
            currentState = Lifecycle.State.RESUMED
        }
        override val lifecycle: Lifecycle get() = registry
        override val viewModelStore = ViewModelStore()
    }

    private val surface = Surface()
    private var inFront by mutableStateOf(true)
    private var raised by mutableStateOf(true)
    private val windowRoot = Class.forName("android.view.ViewRootImpl")
    private var olderFocusRule = false

    /**
     * A finger's reader on the platform the app targets. From Android 9 a window gives no first focus in
     * touch mode, for an app targeting 28 or later
     * (developer.android.com/about/versions/pie/android-9.0-changes-28); a library module's tests run as
     * targeting `minSdk`, which would keep the older rule and scroll the list to the control it focuses.
     */
    @Before
    fun touch() {
        InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
        olderFocusRule = ReflectionHelpers.getStaticField(windowRoot, FIRST_FOCUS)
        ReflectionHelpers.setStaticField(windowRoot, FIRST_FOCUS, false)
    }

    @Before
    fun hold() {
        val tokens = FakeTokenStore()
        val factory = viewModelFactory {
            initializer { SavedHostViewModel(SavedWrites(RecordingSavedRepository(), tokens, stores)) }
            initializer { HiddenHostViewModel(HiddenSet(RecordingHiddenRepository(), tokens, stores)) }
        }
        val held = ViewModelProvider.create(surface, factory)
        held[SavedHostViewModel::class]
        held[HiddenHostViewModel::class]
    }

    @After
    fun release() {
        ReflectionHelpers.setStaticField(windowRoot, FIRST_FOCUS, olderFocusRule)
        stores.cancel()
    }

    private fun aThreadStands() {
        val thread = CommentsViewModel(
            content,
            SensitiveReveals(),
            ReaderStanding(),
            ThrowingAccountRepository(),
            HiddenSet(RecordingHiddenRepository(), FakeTokenStore(), stores),
        )
        compose.setContent {
            val screens = rememberSaveableStateHolder()
            if (inFront) {
                screens.SaveableStateProvider("post") {
                    CompositionLocalProvider(
                        LocalLifecycleOwner provides surface,
                        LocalViewModelStoreOwner provides surface,
                    ) {
                        if (raised) {
                            CommentsSheetRoute(
                                postId = "p1",
                                viewerId = null,
                                signedIn = true,
                                onDismiss = {},
                                onReply = {},
                                onEditComment = {},
                                onOpenActor = {},
                                onOpenTopic = {},
                                onOpenPost = {},
                                onReference = {},
                                onSignInOrJoin = {},
                                viewModel = thread,
                            )
                        }
                    }
                }
            }
        }
        waitForTag(threadCard("c0"))
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
        compose.waitForIdle()
    }

    private fun lifecycle(state: Lifecycle.State) {
        compose.runOnIdle { surface.registry.currentState = state }
        compose.waitForIdle()
    }

    /** Another screen comes to the front and goes again, as Navigation moves the entry beneath it. */
    private fun anotherScreenComesAndGoes() {
        lifecycle(Lifecycle.State.STARTED)
        compose.runOnIdle { inFront = false }
        lifecycle(Lifecycle.State.CREATED)
        assertThat(compose.onAllNodesWithTag("comments_list").fetchSemanticsNodes()).isEmpty()
        lifecycle(Lifecycle.State.STARTED)
        compose.runOnIdle { inFront = true }
        lifecycle(Lifecycle.State.RESUMED)
        waitForTag("comments_list")
    }

    private val aCommentCard = SemanticsMatcher("is a thread comment card") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)?.startsWith(threadCard("")) == true
    }

    /** The first comment or reply in the list's window, and its distance from the window's top. */
    private fun place(): Pair<String, Float> {
        val list = compose.onNodeWithTag("comments_list").fetchSemanticsNode().boundsInRoot
        val first = compose.onAllNodes(aCommentCard).fetchSemanticsNodes()
            .filter { it.boundsInRoot.bottom > list.top && it.boundsInRoot.top < list.bottom }
            .minBy { it.positionInRoot.y }
        return first.config[SemanticsProperties.TestTag] to first.positionInRoot.y - list.top
    }

    private fun scrollOnBy(pixels: Float) {
        compose.onNodeWithTag("comments_list").performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, pixels) }
        compose.waitForIdle()
    }

    private fun scrolledDown(): Pair<String, Float> {
        compose.onNodeWithTag("comments_list").performScrollToIndex(SCROLLED_TO)
        scrollOnBy(NUDGE)
        return place().also { assertThat(it.first).isNotEqualTo(threadCard("c0")) }
    }

    // design/readme.md §4: back returns "with its sheet up, at the sheet's
    // offset, its expanded branches still expanded".
    @Test
    fun aReaderInsideAnOpenBranchReturnsToTheSameReply() {
        aThreadStands()
        compose.onNodeWithTag("comments_list").performScrollToIndex(SCROLLED_TO)
        compose.onNodeWithTag("replies_more_$BRANCHED").performClick()
        waitForTag(threadCard("r0"))
        scrollOnBy(INTO_THE_BRANCH)
        val left = place()
        assertThat(left.first).startsWith(threadCard("r"))
        anotherScreenComesAndGoes()
        assertThat(place()).isEqualTo(left)
    }

    /** The platform's own window in front, or the app in the background: the surface pauses and stays composed. */
    @Test
    fun aPauseAndAResumeLeaveThePlace() {
        aThreadStands()
        val left = scrolledDown()
        lifecycle(Lifecycle.State.STARTED)
        lifecycle(Lifecycle.State.RESUMED)
        waitForTag("comments_list")
        assertThat(place()).isEqualTo(left)
    }

    /** The place lasts as long as the sheet is up: one closed and raised again opens at its top. */
    @Test
    fun aSheetRaisedAgainOpensAtTheTop() {
        aThreadStands()
        scrolledDown()
        compose.runOnIdle { raised = false }
        compose.waitForIdle()
        compose.runOnIdle { raised = true }
        waitForTag("comments_list")
        assertThat(place().first).isEqualTo(threadCard("c0"))
    }

    private companion object {
        const val FIRST_FOCUS = "sAlwaysAssignFocus"
        const val COMMENTS = 20
        const val SCROLLED_TO = 10
        const val BRANCHED = "c10"
        const val REPLIES = 12
        const val NUDGE = 37f
        const val INTO_THE_BRANCH = 700f
    }
}
