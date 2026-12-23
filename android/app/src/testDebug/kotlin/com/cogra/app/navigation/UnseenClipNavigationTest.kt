// A CLIP NOBODY CAN SEE DOES NOT PLAY AND MAKES NO SOUND (jakob 2026-12-22;
// Feed.md:83, Reel.md:189, PostDetailVideo.md:43 (design round 89 reel fill,
// 3872f44e6)), on the real NavHost: the feed's clip, the detail's and the stream's, each left by a
// screen pushed over it, by a switch of tab, by back, and by the app leaving
// the screen (the background and a locked phone are the same ON_STOP) — and
// each playing again where the reader comes back to it.

package com.cogra.app.navigation

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.lifecycle.Lifecycle
import androidx.media3.common.util.UnstableApi
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.test.core.app.ApplicationProvider
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.UserProfile
import com.cogra.domain.score.TraceFetch
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FakeTraceRepository
import com.cogra.domain.testing.TraceCast
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.AudioDeviceInfoBuilder
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
// A phone-sized window, so the feed's first clip stands past the 70% gate.
@Config(qualifiers = "w411dp-h891dp")
class UnseenClipNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var traces: FakeTraceRepository

    private lateinit var navController: TestNavHostController

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val audio = context.getSystemService(AudioManager::class.java)

    @Before
    fun inject() {
        hilt.inject()
    }

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** The graph glyph on a card whose clip is playing — and the way back plays it on. */
    @Test
    fun theFeedsClipStopsUnderThePathsAndPlaysOnAfterThem() {
        onTheFeedPlaying()
        val reached = seek()
        traces.answers += TraceFetch.Answered(TraceCast.ownAnswer(score = 1.0))

        compose.onNodeWithTag("feed.card.actionRow.score").performScrollTo().performClick()
        waitUntil("ScoreTrace on top") { onTop<ScoreTrace>() }
        assertStopped()

        goBack()
        waitUntil("Feed on top") { onTop<Feed>() }
        assertPlaysFrom(reached)
    }

    /** The profile tab over a feed whose clip is playing — and the feed tab again. */
    @Test
    fun theFeedsClipStopsOnATabSwitchAndPlaysOnWhenTheTabComesBack() {
        onTheFeedPlaying()
        val reached = seek()

        tapSlot("profile")
        waitUntil("Profile on top") { onTop<Profile>() }
        assertStopped()

        tapSlot("feed")
        waitUntil("Feed on top") { onTop<Feed>() }
        assertPlaysFrom(reached)
    }

    @Test
    fun theFeedsClipStopsUnderAProfile() {
        onTheFeedPlaying()

        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitUntil("Profile on top") { onTop<Profile>() }

        assertStopped()
    }

    /** Feed.md:81, :85 — the background and a locked screen are one ON_STOP to the app. */
    @Test
    fun theFeedsClipStopsWhenTheAppLeavesTheScreen() {
        onTheFeedPlaying()

        leaveTheAppAndComeBack()
    }

    @Test
    fun theDetailsClipStopsUnderAProfile() {
        onTheDetailPlaying()

        compose.onAllNodesWithTag("postDetail.card.authorChip").onFirst().performScrollTo().performClick()
        waitUntil("Profile on top") { onTop<Profile>() }
        assertStopped()

        goBack()
        waitUntil("PostDetail on top") { onTop<PostDetail>() }
        assertPlays()
    }

    @Test
    fun theDetailsClipStopsOnATabSwitch() {
        onTheDetailPlaying()

        tapSlot("profile")
        waitUntil("Profile on top") { onTop<Profile>() }

        assertStopped()
    }

    /** Back to a screen with no clip of its own: nothing there takes the player over. */
    @Test
    fun theDetailsClipStopsWithBack() {
        onTheFeedPlaying()
        compose.runOnIdle { navController.navigate(Notifications()) }
        waitUntil("Notifications on top") { onTop<Notifications>() }
        compose.runOnIdle { navController.navigate(PostDetail("p1", from = "notifications")) }
        waitUntil("PostDetail on top") { onTop<PostDetail>() }
        assertPlays()

        goBack()
        waitUntil("Notifications on top") { onTop<Notifications>() }

        assertStopped()
    }

    @Test
    fun theDetailsClipStopsWhenTheAppLeavesTheScreen() {
        onTheDetailPlaying()

        leaveTheAppAndComeBack()
    }

    @Test
    fun theStreamsClipStopsUnderAProfileAndPlaysOnAfterIt() {
        onTheStreamPlaying()
        val reached = seek()

        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("Profile on top") { onTop<Profile>() }
        assertStopped()

        goBack()
        waitUntil("Reel on top") { onTop<Reel>() }
        assertPlaysFrom(reached)
    }

    @Test
    fun theStreamsClipStopsOnATabSwitch() {
        onTheStreamPlaying()

        tapSlot("profile")
        waitUntil("Profile on top") { onTop<Profile>() }

        assertStopped()
    }

    @Test
    fun theStreamsClipStopsWhenTheAppLeavesTheScreen() {
        onTheStreamPlaying()

        leaveTheAppAndComeBack()
    }

    /** The viewer over the detail, the app put away and brought back. */
    @Test
    fun theViewersClipStopsWhenTheAppLeavesTheScreen() {
        onTheDetailPlaying()
        openTheViewer()

        leaveTheAppAndComeBack()
    }

    /** PostDetailVideo.md:47, :55 (design round 89 clip return, e976035f5). */
    @Test
    fun aPausedDetailClipStaysPausedAfterAnotherPageAndTheBackground() {
        onTheDetailPlaying()
        val reached = seek()
        pause()

        compose.onAllNodesWithTag("postDetail.card.authorChip").onFirst().performScrollTo().performClick()
        waitUntil("Profile on top") { onTop<Profile>() }
        goBack()
        waitUntil("PostDetail on top") { onTop<PostDetail>() }
        assertStandsPausedAt(reached)

        backgroundAndReturn()
        assertStandsPausedAt(reached)
    }

    /** ViewerVideo.md:35. */
    @Test
    fun aClipPausedInTheViewerStaysPausedAfterTheBackground() {
        onTheDetailPlaying()
        openTheViewer()
        val reached = seek()
        pause()

        backgroundAndReturn()

        assertStandsPausedAt(reached)
    }

    /** Reel.md:195, :199. */
    @Test
    fun aPausedStreamClipStaysPausedAfterAnotherPageAndTheBackground() {
        onTheStreamPlaying()
        val reached = seek()
        compose.runOnIdle { VideoStage.rendered(CLIP_URL) }
        compose.onNodeWithTag("reel.stage", useUnmergedTree = true).performTouchInput { click(center) }
        waitForTag("reel.playDisc")

        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("Profile on top") { onTop<Profile>() }
        goBack()
        waitUntil("Reel on top") { onTop<Reel>() }
        assertStandsPausedAt(reached)

        backgroundAndReturn()
        assertStandsPausedAt(reached)
    }

    /** The system stopped the card's clip; the stage the reader comes back to is a new one. */
    @Test
    fun theFeedsClipTheHeadphonesStoppedStaysPausedAfterAnotherTab() {
        onTheFeedPlaying()
        val reached = seek()
        listenOnHeadphones()
        compose.waitUntil(30_000) {
            context.sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
            compose.waitForIdle()
            !plays()
        }

        tapSlot("profile")
        waitUntil("Profile on top") { onTop<Profile>() }
        tapSlot("feed")
        waitUntil("Feed on top") { onTop<Feed>() }
        assertStandsPausedAt(reached)
        waitForTag("feed.card.media.frame.playDisc")
    }

    @Test
    fun theFeedsClipStaysPausedWhenTheHeadphonesComeOutOnAnotherTab() {
        onTheFeedPlaying()
        val reached = seek()
        listenOnHeadphones()

        tapSlot("profile")
        waitUntil("Profile on top") { onTop<Profile>() }
        pullTheHeadphones()
        tapSlot("feed")
        waitUntil("Feed on top") { onTop<Feed>() }
        assertStandsPausedAt(reached)
    }

    @Test
    fun theDetailsClipStaysPausedWhenTheHeadphonesComeOutUnderAProfile() {
        onTheDetailPlaying()
        val reached = seek()
        listenOnHeadphones()

        compose.onAllNodesWithTag("postDetail.card.authorChip").onFirst().performScrollTo().performClick()
        waitUntil("Profile on top") { onTop<Profile>() }
        pullTheHeadphones()
        goBack()
        waitUntil("PostDetail on top") { onTop<PostDetail>() }
        assertStandsPausedAt(reached)
    }

    /** It wears the play disc, and a second leaving does not start it again. */
    @Test
    fun theStreamsClipStaysPausedWhenTheHeadphonesComeOutUnderAProfile() {
        onTheStreamPlaying()
        val reached = seek()
        listenOnHeadphones()

        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("Profile on top") { onTop<Profile>() }
        pullTheHeadphones()
        goBack()
        waitUntil("Reel on top") { onTop<Reel>() }
        waitForTag("reel.playDisc")
        assertStandsPausedAt(reached)

        backgroundAndReturn()
        assertStandsPausedAt(reached)
    }

    @Test
    fun theViewersClipStaysPausedWhenTheHeadphonesComeOutInTheBackground() {
        onTheDetailPlaying()
        openTheViewer()
        val reached = seek()
        listenOnHeadphones()

        backgroundAndReturn(meanwhile = ::pullTheHeadphones)

        assertStandsPausedAt(reached)
    }

    /** The page under the viewer is left — a link the app is handed: the viewer goes with it, silent. */
    @Test
    fun theViewersClipStopsWhenItsPageIsLeft() {
        onTheDetailPlaying()
        openTheViewer()

        compose.runOnIdle { navController.navigate(Notifications()) }
        waitUntil("Notifications on top") { onTop<Notifications>() }

        assertStopped()
    }

    /** Feed.md:61, :63 — the shell's own ask is a dialog over the feed like any other: the clip stops under it. */
    @Test
    fun theJoinPromptStopsTheFeedsClipAndItsDismissalPlaysItAgain() {
        content.listing = listOf(clip(WIDE))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")
        assertPlays()

        tapSlot("profile")
        waitForTag("join_prompt")
        assertStopped()

        compose.onNodeWithTag("join_prompt_dismiss").performClick()
        waitUntil("the prompt gone") {
            compose.onAllNodesWithTag("join_prompt").fetchSemanticsNodes().isEmpty()
        }
        assertPlays()
    }

    private fun leaveTheAppAndComeBack() {
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        assertStopped()
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        assertPlays()
    }

    private fun backgroundAndReturn(meanwhile: () -> Unit = {}) {
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        assertStopped()
        meanwhile()
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
    }

    /** Sound on, into headphones: only a clip that is heard minds them. */
    private fun listenOnHeadphones() {
        val headphones = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_WIRED_HEADPHONES).build()
        shadowOf(audio).setOutputDevices(listOf(headphones))
        compose.runOnIdle { VideoSound.toggle() }
        compose.waitForIdle()
        assertPlays()
    }

    private fun pullTheHeadphones() = shadowOf(audio).setOutputDevices(emptyList())

    /** What the transport's pause does to the one player. */
    private fun pause() {
        compose.runOnIdle { VideoStage.holding?.player?.pause() }
        compose.waitForIdle()
    }

    /** The screen holds its clip again, and leaves it as the reader did. */
    private fun assertStandsPausedAt(reached: Long) {
        waitUntil("the clip on its screen") { VideoStage.holding?.owner != null }
        compose.waitForIdle()
        assertThat(plays()).isFalse()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(reached)
    }

    private fun openTheViewer() {
        compose.onNodeWithTag("detail_clip_video", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("the viewer's clip") {
            compose.onAllNodesWithTag("video_surface", useUnmergedTree = true).fetchSemanticsNodes().size == 1 &&
                compose.onAllNodesWithTag("media_viewer_video", useUnmergedTree = true)
                    .fetchSemanticsNodes().isNotEmpty()
        }
        assertPlays()
    }

    private fun onTheDetailPlaying() {
        onTheFeedPlaying()
        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("PostDetail on top") { onTop<PostDetail>() }
        waitForTag("detail_clip_video")
        compose.waitForIdle()
        assertPlays()
    }

    private fun onTheStreamPlaying() {
        onTheFeed(PORTRAIT)
        compose.onNodeWithTag("feed.card:p1").performSemanticsAction(SemanticsActions.OnClick)
        waitUntil("Reel on top") { onTop<Reel>() }
        waitForTag("reel.stage")
        compose.waitForIdle()
        assertPlays()
    }

    private fun onTheFeedPlaying() {
        onTheFeed(WIDE)
        assertPlays()
    }

    /** A member on a feed whose one post is a clip. */
    private fun onTheFeed(ratio: Float) {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        profiles.others["mira"] = testProfile(id = "mira-1", handle = "mira")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        val post = clip(ratio)
        content.listing = listOf(post)
        content.details[post.id] = PostDetailView(post = post, comments = Page(listOf(testComment("c1")), null, false))
        render()
        waitForTag("feed.card:p1")
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
    }

    private fun seek(): Long = compose.runOnIdle {
        checkNotNull(VideoStage.holding?.player).run {
            seekTo(REACHED_MS)
            currentPosition
        }
    }

    private fun plays(): Boolean = VideoStage.holding?.let { it.owner != null && it.player.playWhenReady } == true

    private fun assertPlays() = waitUntil("the clip plays", ::plays)

    private fun assertPlaysFrom(reached: Long) {
        assertPlays()
        assertThat(VideoStage.holding?.player?.currentPosition).isEqualTo(reached)
    }

    /** Settled first: the exit transition has run, and nothing took the clip up again. */
    private fun assertStopped() {
        compose.waitForIdle()
        assertThat(VideoStage.holding?.player?.playWhenReady ?: false).isFalse()
        assertThat(VideoStage.holding?.owner).isNull()
    }

    private fun goBack() = compose.runOnIdle { navController.navigateUp() }

    private fun tapSlot(slot: String) {
        val inTheBar = SemanticsMatcher("is the bar's $slot slot") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag)
                ?.let { it == "bar_$slot" || it.endsWith(".bottomBar.${slot}Slot") } == true
        }
        compose.onNode(inTheBar).performClick()
    }

    private fun waitForTag(tag: String) = waitUntil(tag) {
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitUntil(what: String, condition: () -> Boolean) =
        compose.waitUntil(conditionDescription = what, timeoutMillis = 30_000, condition = condition)

    private inline fun <reified T : Any> onTop(): Boolean =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    private fun clip(ratio: Float): PostView = testPost("p1").copy(
        content = testModeratedField(null),
        author = ActorRef("mira-1", "mira", displayName = "Mira"),
        attachments = listOf(
            MediaAssetView(
                id = "m-p1",
                url = CLIP_URL,
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        const val CLIP_URL = "https://example.invalid/p1.mp4"
        const val PORTRAIT = 9f / 16f
        const val WIDE = 16f / 9f
        const val REACHED_MS = 4_000L
    }
}
