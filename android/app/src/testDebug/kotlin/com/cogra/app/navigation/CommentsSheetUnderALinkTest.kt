// A LINK OPENS OVER A RAISED COMMENTS SHEET, AND BACK FINDS THE SHEET AS IT WAS
// (design/readme.md §4, *Navigation*, the layer law: "exactly that state …
// the sheet that was up"; the mail landings' own line, VerifyExpired.md:57 and
// its twins). No control in the sheet was pressed, so nothing in it said where
// the reader stood: ThreadPlaceReturnTest holds the doors that do.
//
// The place is compared as the reader sees it: the first comment in the list's
// window and how far it stands from the window's top.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.media3.common.util.UnstableApi
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.test.platform.app.InstrumentationRegistry
import com.cogra.app.BuildConfig
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedOnboardingRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.InviteCheck
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.UserProfile
import com.cogra.domain.invites.AskLinkCheck
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.feature.content.StreamOrigin
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant
import javax.inject.Inject
import com.cogra.domain.PostDetail as PostDetailView

private const val LINK_ID = "0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901"
private const val VERIFICATION = "/verify?token=t"
private const val RESET = "/reset?token=t"
private const val DELETION = "/delete-account?token=t"
private const val EMAIL_CHANGE = "/email-change?token=t"
private const val INVITE = "/join/$LINK_ID"
private const val ASK = "/vouch/$LINK_ID"
private const val POST = "/posts/p2"
private const val COMMENT_IN_THE_SAME_THREAD = "/posts/p1?comment=c15"
private const val PROFILE = "/u/mira"
private const val TAG = "/topics/tidepools"

@UnstableApi
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class CommentsSheetUnderALinkTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var onboarding: ScriptedOnboardingRepository

    @Inject lateinit var invites: ScriptedInvitesRepository

    private lateinit var navController: TestNavHostController

    /** A finger's reader: outside touch mode the sheet's window focuses its first control and scrolls to it. */
    @Before
    fun touch() = InstrumentationRegistry.getInstrumentation().setInTouchMode(true)

    @Before
    fun inject() {
        hilt.inject()
        content.listing = listOf(testPost("p1"))
        listOf("p1", "p2").forEach { id ->
            content.details[id] = PostDetailView(
                post = testPost(id),
                comments = Page((0 until COMMENTS).map { testComment("c$it") }, null, hasNextPage = false),
            )
        }
        profiles.others["mira"] = testProfile(id = "u2", handle = "mira")
        onboarding.inviteCheck = Outcome.Success(InviteCheck(true, "mira", Instant.MAX))
        invites.askLinks[LINK_ID] = AskLinkCheck(usable = true, applicantHandle = "noor", reason = null)
    }

    private fun render() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
    }

    private fun memberOnTheFeed() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        render()
        waitForTag("feed.card:p1")
    }

    private fun guestOnTheFeed() {
        render()
        waitForTag("login_email")
        go { navController.navigate(Feed) }
        waitForTag("feed.card:p1")
    }

    private fun go(move: () -> Unit) {
        compose.runOnUiThread(move)
        compose.waitForIdle()
    }

    private fun waitForTag(tag: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /** Idles in every turn: a condition that only reads the stack lets nothing posted to the main thread run. */
    private fun waitForStack(settled: (List<String>) -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.waitForIdle()
            settled(stack())
        }
        compose.waitForIdle()
    }

    /** Every entry of the stack by its own id: equal lists are the same screens. */
    private fun stack(): List<String> = navController.currentBackStack.value.map { it.id }

    private val aCommentCard = SemanticsMatcher("is a thread comment card") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("$CARD:") == true
    }

    /** What the reader reads first: the top comment in the list's window, and its distance from the window's top. */
    private fun place(): Pair<String, Float> {
        val list = compose.onNodeWithTag("comments_list").fetchSemanticsNode().boundsInRoot
        val first = compose.onAllNodes(aCommentCard).fetchSemanticsNodes()
            .filter { it.boundsInRoot.bottom > list.top && it.boundsInRoot.top < list.bottom }
            .minBy { it.positionInRoot.y }
        return first.config[SemanticsProperties.TestTag] to first.positionInRoot.y - list.top
    }

    /** The reader scrolls to the middle of the thread and a little on, so the place is no card's own edge. */
    private fun readDownTheThread(): Pair<String, Float> {
        compose.onNodeWithTag("comments_list").performScrollToIndex(SCROLLED_TO)
        compose.onNodeWithTag("comments_list").performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, NUDGE) }
        compose.waitForIdle()
        return place().also { assertThat(it.first).isNotEqualTo("$CARD:c0") }
    }

    private fun raiseTheThreadOverThePost() {
        go { navController.navigate(PostDetail("p1")) }
        waitForTag("postDetail.card.actionRow.comments")
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag("$CARD:c0")
    }

    /** The link reaches the running app as the platform hands it to a `singleTask` activity; Back leaves its screen. */
    private fun backFromTheLinkFindsThePlace(path: String) {
        val left = readDownTheThread()
        val stood = stack()
        val link = Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_ORIGIN}$path"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        go { compose.activity.dispatchNewIntent(link) }
        waitForStack { it.size == stood.size + 1 && it.dropLast(1) == stood }
        go { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitForStack { it == stood }
        waitForTag("comments_list")
        compose.waitForIdle()
        assertThat(place()).isEqualTo(left)
    }

    private fun aMembersThreadKeepsItsPlaceUnder(path: String) {
        memberOnTheFeed()
        raiseTheThreadOverThePost()
        backFromTheLinkFindsThePlace(path)
    }

    private fun aGuestsThreadKeepsItsPlaceUnder(path: String) {
        guestOnTheFeed()
        raiseTheThreadOverThePost()
        backFromTheLinkFindsThePlace(path)
    }

    // -- Signed in, over a post's page --

    @Test
    fun aMembersThreadUnderAVerificationLink() = aMembersThreadKeepsItsPlaceUnder(VERIFICATION)

    @Test
    fun aMembersThreadUnderAResetLink() = aMembersThreadKeepsItsPlaceUnder(RESET)

    @Test
    fun aMembersThreadUnderADeletionLink() = aMembersThreadKeepsItsPlaceUnder(DELETION)

    @Test
    fun aMembersThreadUnderAnEmailChangeLink() = aMembersThreadKeepsItsPlaceUnder(EMAIL_CHANGE)

    @Test
    fun aMembersThreadUnderAnInviteLink() = aMembersThreadKeepsItsPlaceUnder(INVITE)

    @Test
    fun aMembersThreadUnderAnAskLink() = aMembersThreadKeepsItsPlaceUnder(ASK)

    @Test
    fun aMembersThreadUnderAPostLink() = aMembersThreadKeepsItsPlaceUnder(POST)

    /** The link's page raises a thread of its own, landed elsewhere: the one beneath is another list. */
    @Test
    fun aMembersThreadUnderALinkToACommentInIt() = aMembersThreadKeepsItsPlaceUnder(COMMENT_IN_THE_SAME_THREAD)

    @Test
    fun aMembersThreadUnderAProfileLink() = aMembersThreadKeepsItsPlaceUnder(PROFILE)

    @Test
    fun aMembersThreadUnderATagLink() = aMembersThreadKeepsItsPlaceUnder(TAG)

    // -- Signed out --

    @Test
    fun aGuestsThreadUnderAVerificationLink() = aGuestsThreadKeepsItsPlaceUnder(VERIFICATION)

    @Test
    fun aGuestsThreadUnderAResetLink() = aGuestsThreadKeepsItsPlaceUnder(RESET)

    @Test
    fun aGuestsThreadUnderADeletionLink() = aGuestsThreadKeepsItsPlaceUnder(DELETION)

    @Test
    fun aGuestsThreadUnderAnInviteLink() = aGuestsThreadKeepsItsPlaceUnder(INVITE)

    @Test
    fun aGuestsThreadUnderAPostLink() = aGuestsThreadKeepsItsPlaceUnder(POST)

    @Test
    fun aGuestsThreadUnderAProfileLink() = aGuestsThreadKeepsItsPlaceUnder(PROFILE)

    // -- The other surfaces that raise the thread --

    @Test
    fun theThreadOverTheFeedUnderAVerificationLink() {
        memberOnTheFeed()
        compose.onNodeWithTag("feed.card.actionRow.comments").performClick()
        waitForTag("$CARD:c0")
        backFromTheLinkFindsThePlace(VERIFICATION)
    }

    /** Reel.md:233 — opened landed on a comment, it returns to where the reader went on to, never to the landing. */
    @Test
    fun theStreamsLandedThreadUnderAVerificationLink() {
        memberOnTheFeed()
        val clip = testPost("r1").copy(
            attachments = listOf(
                MediaAssetView(
                    id = "m-r1",
                    url = "https://example.invalid/r1.mp4",
                    altText = null,
                    status = FieldStatus.NORMAL,
                    aspectRatio = 9f / 16f,
                    mimeType = "video/mp4",
                    durationMs = 8_000,
                ),
            ),
        )
        content.details["r1"] = content.details.getValue("p1").copy(post = clip)
        val landing = "c${COMMENTS - 1}"
        go { navController.navigate(Reel("r1", from = StreamOrigin.Door(null).token, commentId = landing)) }
        waitForTag("$CARD:$landing")
        backFromTheLinkFindsThePlace(VERIFICATION)
        VideoStage.release()
    }

    private companion object {
        const val CARD = "postDetail.threadSheet.commentCard"
        const val COMMENTS = 20
        const val SCROLLED_TO = 10
        const val NUDGE = 37f
    }
}
