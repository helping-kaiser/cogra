// THE ONE GATE BEFORE EVERY SENSITIVE VEIL, ON THE REAL NAVHOST
// (behavior/ShowSensitiveConfirm.md; GuestGate.md:3): on every surface that
// draws a veil, a member's tap opens the window and a guest's the join ask,
// and nothing unveils before a member answered.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.media3.common.util.UnstableApi
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.app.di.ScriptedSettingsRepository
import com.cogra.app.di.ScriptedTopicRepository
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.CommentView
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostView
import com.cogra.domain.TaggedNode
import com.cogra.domain.UserProfile
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryReaderDefaultStore
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.domain.testing.testTaggedContent
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1200dp")
class VeilWindowNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var topics: ScriptedTopicRepository

    @Inject lateinit var settings: ScriptedSettingsRepository

    @Inject lateinit var readerDefaults: InMemoryReaderDefaultStore

    @Inject lateinit var reveals: SensitiveReveals

    @Inject lateinit var choice: SensitiveContentChoice

    private lateinit var navController: TestNavHostController

    /** A surface that draws a veil: where it stands, the veil on it, and whose reveal it is. */
    private class Host(val name: String, val route: Any, val veil: SemanticsMatcher, val node: String)

    private val hosts = listOf(
        Host("a post's page", PostDetail("text"), tagged("detail_veil_reveal"), "text"),
        Host("a clip's page", PostDetail("wide"), tagged("detail_clip_veil_reveal"), "wide"),
        Host("the stream's stage", PostDetail("tall"), tagged("reel.stage.veil_reveal"), "tall"),
        Host("the stream's words", PostDetail("told"), tagged("reel.caption.show_reveal"), "told"),
        Host("a tag's card", Topic("rust"), cardVeil(), "filed"),
        Host("a profile's card", Profile("mira"), cardVeil(), "mine"),
        Host("a comment", PostDetail("plain", threadUp = true), tagged("comment_c1_veil") and hasClickAction(), "c1"),
    )

    @Before
    fun inject() {
        hilt.inject()
        val mira = ActorRef("mira-1", "mira", displayName = "Mira")
        serve(testPost("text").sensitive())
        serve(clipPost("wide", WIDE))
        serve(clipPost("tall", PORTRAIT))
        serve(clipPost("told", PORTRAIT))
        val comment = testComment("c1").let { it.copy(content = it.content.copy(status = FieldStatus.SENSITIVE)) }
        serve(testPost("plain"), listOf(comment))
        topics.content["rust"] = listOf(
            testTaggedContent("filed").copy(node = TaggedNode.Post(testPost("filed").sensitive())),
        )
        profiles.others["mira"] = testProfile(id = mira.id, handle = "mira")
        profiles.posts[mira.id] = listOf(testPost("mine", author = mira).sensitive())
    }

    @After
    fun tearDown() = VideoStage.release()

    private fun serve(post: PostView, comments: List<CommentView> = emptyList()) {
        content.details[post.id] = PostDetailView(post = post, comments = Page(comments, null, false))
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
    }

    /** A member on a feed of [posts], sensitive ones shown there. */
    private fun asMember(vararg posts: PostView) {
        runBlocking {
            tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1"))
            readerDefaults.save("u1", FeedFilter.DEFAULT.copy(showSensitive = true))
        }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        content.listing = posts.toList().ifEmpty { listOf(testPost("p1")) }
        content.listing.forEach { serve(it) }
        render()
        waitFor(tagged("feed.card:${content.listing.first().id}"))
    }

    private fun open(route: Any) = compose.runOnIdle { navController.navigate(route) }

    private fun nodes(matcher: SemanticsMatcher) = compose.onAllNodes(matcher, useUnmergedTree = true)

    private fun shows(tag: String): Boolean = nodes(tagged(tag)).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(matcher: SemanticsMatcher) = compose.waitUntil(timeoutMillis = 30_000) {
        nodes(matcher).fetchSemanticsNodes().isNotEmpty()
    }

    private fun waitGone(matcher: SemanticsMatcher) = compose.waitUntil(timeoutMillis = 30_000) {
        nodes(matcher).fetchSemanticsNodes().isEmpty()
    }

    private fun tap(matcher: SemanticsMatcher) {
        waitFor(matcher)
        nodes(matcher).onFirst().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    private fun tap(tag: String) = tap(tagged(tag))

    private fun revealed(): Set<String> = reveals.revealed.value.keys

    /** :3 and :13 — on every surface the window opens, nothing unveils, and Show unveils that one. */
    @Test
    fun aMembersTapAsksOnEverySurfaceAndShowUnveils() {
        asMember()
        hosts.forEach { host ->
            val before = revealed()
            open(host.route)
            tap(host.veil)
            assertWithMessage("${host.name}: the window").that(shows("feed.dialog")).isTrue()
            assertWithMessage("${host.name}: before an answer").that(revealed()).isEqualTo(before)
            assertWithMessage("${host.name}: no join ask").that(shows("join_prompt")).isFalse()

            tap("feed.dialog.show")

            assertWithMessage("${host.name}: closed").that(shows("feed.dialog")).isFalse()
            assertWithMessage("${host.name}: unveiled").that(revealed() - before).containsExactly(host.node)
            waitGone(host.veil)
            assertThat(settings.unveilSaves).isEmpty()
            compose.runOnIdle { navController.popBackStack(Feed, inclusive = false) }
            waitFor(tagged("feed.card:p1"))
        }
    }

    /** :25, GuestGate.md:3 — a guest meets the join ask on every surface, never the window, never the content. */
    @Test
    fun aGuestsTapAsksToJoinOnEverySurfaceAndUnveilsNothing() {
        render()
        waitFor(tagged("login_browse"))
        hosts.forEach { host ->
            open(host.route)
            tap(host.veil)
            assertWithMessage("${host.name}: the join ask").that(shows("join_prompt")).isTrue()
            assertWithMessage("${host.name}: no window").that(shows("feed.dialog")).isFalse()
            tap("join_prompt_dismiss")
            assertWithMessage("${host.name}: still veiled").that(revealed()).isEmpty()
            assertWithMessage("${host.name}: the veil stands")
                .that(nodes(host.veil).fetchSemanticsNodes()).isNotEmpty()
            compose.runOnIdle { navController.popBackStack(Login, inclusive = false) }
            waitFor(tagged("login_browse"))
        }
    }

    /** :3, :21 — the feed's own card, and Cancel leaves it as it was. */
    @Test
    fun cancelLeavesAFeedCardVeiled() {
        asMember(testPost("p1").sensitive())

        tap("feed_post_p1_veil_reveal")
        assertThat(shows("feed.dialog")).isTrue()
        tap("feed.dialog.cancel")

        assertThat(shows("feed.dialog")).isFalse()
        assertThat(shows("feed_post_p1_veil_reveal")).isTrue()
        assertThat(revealed()).isEmpty()
    }

    /** :15 — the post at once, the account's switch, and every other veil only once the write went through. */
    @Test
    fun alwaysShowUnveilsAtOnceAndTurnsTheSwitchOnWithTheWrite() {
        val answer = CompletableDeferred<Outcome<Int?>>()
        settings.unveilSave = { answer.await() }
        asMember(testPost("p1").sensitive(), testPost("p2").sensitive())

        tap("feed_post_p1_veil_reveal")
        tap("feed.dialog.always")

        assertThat(shows("feed.dialog")).isFalse()
        assertThat(shows("feed_post_p1_veil_reveal")).isFalse()
        assertThat(shows("feed_post_p2_veil_reveal")).isTrue()
        assertThat(choice.alwaysUnveil.value).isFalse()

        answer.complete(Outcome.Success(0))

        waitGone(tagged("feed_post_p2_veil_reveal"))
        assertThat(settings.unveilSaves).containsExactly(true)
        assertThat(choice.alwaysUnveil.value).isTrue()
        assertThat(shows("feed.snackbar")).isFalse()
    }

    /** :17, :19 — the post stays unveiled, the switch stays off, the error snackbar says so, and Retry asks again. */
    @Test
    fun aWriteThatFailsKeepsTheOtherVeilsAndOffersRetry() {
        settings.unveilSave = { Outcome.Failed(IOException("offline")) }
        asMember(testPost("p1").sensitive(), testPost("p2").sensitive())

        tap("feed_post_p1_veil_reveal")
        tap("feed.dialog.always")
        waitFor(tagged("feed.snackbar"))

        assertThat(textOf("feed.snackbar.message")).isEqualTo("That didn't go through.")
        assertThat(textOf("feed.snackbar.action")).isEqualTo("Retry")
        assertThat(shows("feed.snackbar.icon")).isTrue()
        assertThat(shows("feed_post_p1_veil_reveal")).isFalse()
        assertThat(shows("feed_post_p2_veil_reveal")).isTrue()
        assertThat(choice.alwaysUnveil.value).isFalse()

        // A retry that fails too is said again, and never re-veils the post.
        tap("feed.snackbar.action")
        compose.waitUntil(timeoutMillis = 30_000) { settings.unveilSaves.size == 2 }
        waitFor(tagged("feed.snackbar"))
        assertThat(shows("feed_post_p1_veil_reveal")).isFalse()

        settings.unveilSave = { Outcome.Success(0) }
        tap("feed.snackbar.action")
        waitGone(tagged("feed_post_p2_veil_reveal"))
        waitGone(tagged("feed.snackbar"))
        assertThat(settings.unveilSaves).hasSize(3)
        assertThat(shows("feed_post_p1_veil_reveal")).isFalse()
    }

    /** A sheet is a window over the page's own snackbar, so its veil's failure is said inside it. */
    @Test
    fun aCommentsFailureIsSaidInsideItsSheet() {
        settings.unveilSave = { Outcome.Failed(IOException("offline")) }
        asMember()
        open(PostDetail("plain", threadUp = true))
        tap(tagged("comment_c1_veil") and hasClickAction())
        tap("feed.dialog.always")
        waitFor(tagged("feed.snackbar"))

        val sheet = nodes(tagged("postDetail.threadSheet")).onFirst().fetchSemanticsNode()
        val said = nodes(tagged("feed.snackbar")).onFirst().fetchSemanticsNode()
        assertThat(said.root).isSameInstanceAs(sheet.root)
    }

    /** The window belongs to the screen the veil stands on: it goes with it, unanswered. */
    @Test
    fun theWindowGoesWithItsScreen() {
        asMember()
        open(PostDetail("text"))
        tap("detail_veil_reveal")
        assertThat(shows("feed.dialog")).isTrue()

        compose.runOnIdle { navController.navigateUp() }
        waitFor(tagged("feed.card:p1"))

        waitGone(tagged("feed.dialog"))
        assertThat(revealed()).isEmpty()
    }

    /** …and to the account that was asked: the next one finds nothing open. */
    @Test
    fun theWindowGoesWithItsAccount() = goesWhen { tokens.save(AuthTokens("access", "refresh", "u2")) }

    @Test
    fun theWindowGoesWithTheSession() = goesWhen { tokens.clear() }

    private fun goesWhen(change: suspend () -> Unit) {
        asMember(testPost("p1").sensitive())
        tap("feed_post_p1_veil_reveal")
        assertThat(shows("feed.dialog")).isTrue()
        runBlocking { change() }
        waitGone(tagged("feed.dialog"))
        assertThat(revealed()).isEmpty()
    }

    private fun textOf(tag: String): String =
        nodes(tagged(tag)).onFirst().fetchSemanticsNode().let { node ->
            (listOf(node) + node.children).firstNotNullOf { it.config.getOrNull(SemanticsProperties.Text) }
                .joinToString { it.text }
        }

    private fun PostView.sensitive(): PostView = copy(content = content.copy(status = FieldStatus.SENSITIVE))

    /** A sensitive clip whose post has words of its own under the veil. */
    private fun clipPost(id: String, ratio: Float): PostView = testPost(id).copy(
        content = testModeratedField(null),
        description = testModeratedField("Rubbings from three weekends at low tide."),
        attachmentsStatus = FieldStatus.SENSITIVE,
        attachments = listOf(
            MediaAssetView(
                id = "m-$id",
                url = "https://example.invalid/$id.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private companion object {
        const val PORTRAIT = 9f / 16f
        const val WIDE = 16f / 9f

        fun tagged(tag: String) = SemanticsMatcher("wears $tag") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag) == tag
        }

        /** The reveal of a post card, whichever list hosts it. */
        fun cardVeil() = SemanticsMatcher("a card's veil") { node ->
            node.config.getOrNull(SemanticsProperties.TestTag)?.endsWith("_veil_reveal") == true
        }
    }
}
