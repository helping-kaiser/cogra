// NavHost tests per the documented Navigation Compose pattern: a
// TestNavHostController drives the real graph, real destinations, and
// real Hilt ViewModels over the fake DI graph (FakeBindingsModule).

package com.cogra.app.navigation

import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.net.Uri
import androidx.activity.BackEventCompat
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performTextInput
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import androidx.navigation.toRoute
import com.cogra.app.BuildConfig
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.app.di.ScriptedOnboardingRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.app.di.ScriptedSettingsRepository
import com.cogra.app.di.ScriptedTopicRepository
import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.sealKeyBackup
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.AuthTokens
import com.cogra.domain.InviteCheck
import com.cogra.domain.Outcome
import com.cogra.domain.UserProfile
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.cogra.domain.stance.StancePair
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeStorageHealth
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.cogra.feature.legal.LegalDoor
import com.cogra.feature.profile.COMMENTS_ORIGIN
import com.cogra.feature.profile.FEED_ORIGIN
import java.time.Instant
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import javax.inject.Inject
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowBiometricManager

@OptIn(ExperimentalTestApi::class)
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class CograNavGraphTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var settings: ScriptedSettingsRepository

    @Inject lateinit var onboarding: ScriptedOnboardingRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    @Inject lateinit var topics: ScriptedTopicRepository

    @Inject lateinit var notices: SecurityNotices

    @Inject lateinit var storageHealth: FakeStorageHealth

    @Inject lateinit var invites: ScriptedInvitesRepository

    @Inject lateinit var legal: ScriptedLegalDocumentRepository

    /** The key the fake write repository seals against. */
    @Inject lateinit var actor: ActorKey

    @Inject lateinit var reveals: com.cogra.domain.content.SensitiveReveals

    @Inject lateinit var readerDefaults: com.cogra.domain.testing.InMemoryReaderDefaultStore

    @Inject lateinit var keptPicks: com.cogra.domain.testing.InMemoryKeptPickStore

    @Inject lateinit var didntSign: com.cogra.domain.testing.InMemoryDidntSignStore

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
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

    private fun signIn() = runBlocking {
        tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1"))
    }

    private fun member(): UserProfile {
        profiles.profile = com.cogra.domain.testing.testProfile(id = "u1", handle = "jakob")
        return UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    private fun applicant(): UserProfile {
        profiles.profile = com.cogra.domain.testing.testProfile(id = "u1", handle = "joiner")
        return UserProfile("u1", "joiner", null, AccountState.APPLICANT, false, invitedBy = null)
    }

    private fun applicantStatus(keyAttached: Boolean) = ApplicationStatus(
        accountState = AccountState.APPLICANT,
        application = ApplicationView(
            handle = "joiner",
            emailVerified = true,
            keyAttached = keyAttached,
            approvedAt = null,
            landedAt = null,
        ),
        stagedRegistration = null,
        actorPubkey = null,
    )

    /** A real UUID: the entry's paste-fallback extraction demands one. */
    private val inviteId = "0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901"

    private fun joinIntent(path: String) =
        Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.WEB_ORIGIN}$path"))

    private fun currentInviteEntry(): InviteEntry? =
        navController.currentBackStackEntry
            ?.takeIf { it.destination.hasRoute<InviteEntry>() }
            ?.toRoute<InviteEntry>()

    private fun waitForTag(tag: String) {
        // Generous: the first Robolectric + Hilt test in a JVM pays a
        // multi-second class-loading warmup that once tripped 5s.
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitFor(matcher: SemanticsMatcher, unmerged: Boolean = false) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(matcher, useUnmergedTree = unmerged).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /**
     * The shell's bar under whichever screen it stands. A registered screen
     * names it with its own data-node (`feed.bottomBar`,
     * `postDetail.bottomBar`); every other surface keeps `bottom_bar`.
     */
    private fun isBottomBar() = SemanticsMatcher("is the shell's bottom bar") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)
            ?.let { it == "bottom_bar" || it.endsWith(".bottomBar") } == true
    }

    /** One of the bar's slots, by the same two namings ([isBottomBar]). */
    private fun barSlot(slot: String) = SemanticsMatcher("is the bar's $slot slot") { node ->
        node.config.getOrNull(SemanticsProperties.TestTag)
            ?.let { it == "bar_$slot" || it.endsWith(".bottomBar.${slot}Slot") } == true
    }

    @Test
    fun aSignedOutUserLandsOnTheLoginScreen() {
        render()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Login>())
            .isTrue()
    }

    @Test
    fun theSecurityNoticeIsTheFeedsFirstCardAndGotItPutsItAwayForGood() {
        // Kept before the shell composed — as after a process death between the
        // sign-in and the first frame (FeedSecurityNotice.md:17).
        runBlocking { notices.post(Instant.parse("2026-08-10T09:30:00Z"), "u1") }
        feedWithAPost()
        waitFor(hasTestTag("security_notice") and hasAnyAncestor(hasTestTag("feed_list")))
        // A card of the list, not a dialog over the graph.
        assertThat(compose.onAllNodes(isDialog()).fetchSemanticsNodes()).isEmpty()
        compose.onNodeWithTag("security_notice_dismiss").performClick()
        compose.waitForIdle()
        assertThat(compose.onAllNodesWithTag("security_notice").fetchSemanticsNodes()).isEmpty()
        assertThat(identity.securityNoticeAt.value).isNull()
    }

    @Test
    fun changePasswordOpensTheCredentialScreenAndTheNoticeStillStands() {
        runBlocking { notices.post(Instant.parse("2026-08-10T09:30:00Z"), "u1") }
        feedWithAPost()
        waitForTag("security_notice")
        compose.onNodeWithTag("security_notice_change_password").performClick()
        onRoute { it.hasRoute<ChangePassword>() }
        // Nothing about the notice depends on what the reader does there.
        assertThat(identity.securityNoticeAt.value).isNotNull()
        compose.runOnUiThread { navController.popBackStack() }
        waitForTag("security_notice")
    }

    @Test
    fun theSecurityNoticeShowsOnTheFeedOnlyAndStaysKeptAcrossTheOwnProfile() {
        // Seam 513 item 24: the feed only. The own profile carries the same
        // banner stack, and must neither show the notice nor put it away.
        runBlocking { notices.post(Instant.parse("2026-08-10T09:30:00Z"), "u1") }
        feedWithAPost()
        waitForTag("security_notice")
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        assertThat(compose.onAllNodesWithTag("security_notice").fetchSemanticsNodes()).isEmpty()
        assertThat(identity.securityNoticeAt.value).isNotNull()
        compose.onNode(barSlot("feed")).performClick()
        waitFor(hasTestTag("security_notice") and hasAnyAncestor(hasTestTag("feed_list")))
    }

    @Test
    fun theStorageLossNoticeShowsAboveTheGraphAndAcknowledges() {
        // Secure-store data loss is surfaced, never silent; the
        // acknowledgement clears the persisted mark.
        render()
        storageHealth.lost.value = true
        waitForTag("storage_notice")
        compose.onNodeWithTag("storage_notice_dismiss").performClick()
        compose.waitForIdle()
        assertThat(compose.onAllNodesWithTag("storage_notice").fetchSemanticsNodes()).isEmpty()
        assertThat(storageHealth.lost.value).isFalse()
    }

    @Test
    fun theFeedOpensAPostAndItsThread() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = com.cogra.domain.testing.testPost("p1"),
            comments = com.cogra.domain.Page(
                listOf(com.cogra.domain.testing.testComment("c1")),
                endCursor = null,
                hasNextPage = false,
            ),
        )
        render()
        // The signed-in root IS the feed tab (design.md §6).
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()

        compose.onNodeWithTag("feed.card:p1").performClick()
        // The thread stands in its own sheet, which the affordance row's
        // count raises (`ReplyEntry`).
        waitForTag("postDetail.card.actionRow.comments")
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag("postDetail.threadSheet.commentCard:c1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>()).isTrue()

        // A read drill-in keeps the frame and carries its own back arrow
        // (design.md §6), the feed it was opened from still lit
        // (TabNavigationTest). The bar wears the detail's own registered
        // name there, not the feed's.
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()
        assertThat(compose.onAllNodesWithTag("postDetail.bottomBar").fetchSemanticsNodes()).isNotEmpty()
        assertThat(compose.onAllNodesWithTag("feed.bottomBar").fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodesWithTag("postDetail.header.back").fetchSemanticsNodes()).isNotEmpty()
    }

    // A topic chip reaches its own screen from wherever it renders — the
    // feed card here — the way any chip anywhere is meant to (D20).
    @Test
    fun aPostCardsTopicChipOpensTheTopicScreen() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(
            com.cogra.domain.testing.testPost("p1").copy(
                topics = listOf(com.cogra.domain.testing.testTopicClaim("rust")),
            ),
        )
        render()
        waitForTag("feed.card.tagsLine.tag:rust")

        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performClick()
        waitForTag("tagPage.header.title")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Topic>()).isTrue()
        // TagPage.md:49 — from the feed, the arrow reads `Back to feed`.
        compose.onNodeWithContentDescription("Back to feed").assertExists()

        compose.onNodeWithTag("tagPage.header.back").performClick()
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // The topic page is the reader's one action on a topic, and it is a
    // public page: a guest reaches it like anyone else, the face wears
    // the same no-standing affordance, and the tap asks rather than
    // bounces (backlog item 81, ruled 2026-09-15 — the drawn join-gate
    // pattern, and what web's control already does behind `signedIn`).
    @Test
    fun aGuestTapOnTheTopicsStanceRowOpensTheJoinGate() {
        content.listing = listOf(
            com.cogra.domain.testing.testPost("p1").copy(
                topics = listOf(com.cogra.domain.testing.testTopicClaim("rust")),
            ),
        )
        topics.content["rust"] = listOf(com.cogra.domain.testing.testTaggedContent("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performClick()
        // TagPage.md:59 — the registered row's face (`tagPage.actionRow.stance`).
        waitForTag("tagPage.actionRow.stance.anchor")

        compose.onNodeWithTag("tagPage.actionRow.stance.anchor").performClick()

        waitForTag("join_prompt")
        // Asked, never bounced: the reader is still on the topic page.
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Topic>()).isTrue()
    }

    // FeedBare.md:27 — WHEN tap a stance face GIVEN signed out -> the guest
    // gate rises AND NEVER the pad opens; FeedBare.md:9 — the card's anchor
    // speaks as the borrowed view's. The card's face is a leaf no host threads
    // a gate to: the shell provides it (`LocalGuestGate`).
    @Test
    fun aGuestTapOnAFeedCardsFaceRaisesTheGateAndSpeaksTheBorrowedView() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card.actionRow.stance.anchor")
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasContentDescription("@genesis_mod's opinion on this post"))
                .fetchSemanticsNodes().isNotEmpty()
        }

        compose.onNodeWithTag("feed.card.actionRow.stance.anchor").performClick()

        waitForTag("join_prompt")
        assertThat(compose.onAllNodesWithTag("feed_post_p1_stance_pad").fetchSemanticsNodes()).isEmpty()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // TagPage.md:15, :41 — the tag page draws the feed's own post card under
    // the claim that put it there, wired by the shell: a tag chip on that card
    // opens the other tag's page, whose arrow names this tag on the way back.
    @Test
    fun theTagPageDrawsTheFeedsCardsAndAnotherTagNamesItOnTheWayBack() {
        val tagged = com.cogra.domain.testing.testPost("p1").copy(
            topics = listOf(
                com.cogra.domain.testing.testTopicClaim("rust"),
                com.cogra.domain.testing.testTopicClaim("fieldnotes"),
            ),
        )
        content.listing = listOf(tagged)
        topics.content["rust"] = listOf(
            com.cogra.domain.testing.testTaggedContent("p1").copy(node = com.cogra.domain.TaggedNode.Post(tagged)),
        )
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performClick()

        waitForTag("tagPage.card:p1")
        compose.onNodeWithTag("tagPage.claim:p1").assertExists()
        compose.onNodeWithTag("topic_content_POST_p1").assertDoesNotExist()

        compose.onNodeWithTag("tagPage.card.tagsLine.tag:fieldnotes").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.takeIf { it.destination.hasRoute<Topic>() }
                ?.toRoute<Topic>()?.name == "fieldnotes"
        }
        compose.onNodeWithContentDescription("Back to #rust").assertExists()
    }

    // jakob 2026-11-23: on a tag's own page its chip does nothing — as a
    // person's own name does nothing on their profile (ProfilePosts.md:25) —
    // so no second page of the same tag stacks, and one Back leaves; the tap
    // never falls through to the card's door either.
    @Test
    fun onATagsPageItsOwnChipIsInertAndOneBackLeaves() {
        val tagged = com.cogra.domain.testing.testPost("p1").copy(
            topics = listOf(
                com.cogra.domain.testing.testTopicClaim("rust"),
                com.cogra.domain.testing.testTopicClaim("fieldnotes"),
            ),
        )
        content.listing = listOf(tagged)
        topics.content["rust"] = listOf(
            com.cogra.domain.testing.testTaggedContent("p1").copy(node = com.cogra.domain.TaggedNode.Post(tagged)),
        )
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performClick()
        waitForTag("tagPage.card:p1")

        // Inert, the chip merges into its card: it is reached in the unmerged tree.
        compose.onNodeWithTag("tagPage.card.tagsLine.tag:rust", useUnmergedTree = true).performClick()
        compose.waitForIdle()

        assertThat(navController.currentBackStack.value.count { it.destination.hasRoute<Topic>() }).isEqualTo(1)
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Topic>()).isTrue()
        compose.onNodeWithTag("tagPage.card.tagsLine.tag:rust", useUnmergedTree = true).assertHasNoClickAction()

        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // TagPage.md:31 — a tagged card wears its score as the feed's cards do,
    // the slot a door to its trace over the tag page.
    @Test
    fun theTagPagesCardsWearTheirScore() {
        val tagged = com.cogra.domain.testing.testPost("p1").copy(
            topics = listOf(com.cogra.domain.testing.testTopicClaim("rust")),
        )
        content.listing = listOf(tagged)
        topics.content["rust"] = listOf(
            com.cogra.domain.testing.testTaggedContent("p1").copy(node = com.cogra.domain.TaggedNode.Post(tagged)),
        )
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card.tagsLine.tag:rust")
        compose.onNodeWithTag("feed.card.tagsLine.tag:rust").performClick()
        waitForTag("tagPage.card:p1")
        compose.onNodeWithTag("tagPage.card.actionRow.score", useUnmergedTree = true).assertExists()
    }

    // Backlog item 68, ruled 2026-09-14: chats moved down the release
    // order but the band's chats affordance stays on the root, and a
    // signed-in tap now reaches the coming-soon destination rather than
    // drawing no control at all.
    @Test
    fun theChatsAffordanceOpensTheComingSoonScreenAndBackReturnsToFeed() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("feed.card:p1")

        compose.onNodeWithTag("feed.band.chats").performClick()
        waitForTag("chats_empty")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ChatsComingSoon>())
            .isTrue()
        // The blessed line (design/guidelines/copy-voice.md "The
        // coming-soon surfaces"; the board's own
        // `EmptyState title="Chats — coming soon. Your conversations will
        // be here."`) — verbatim, never retyped.
        compose.onNodeWithTag("chats_empty").assertTextEquals(
            "Chats — coming soon. Your conversations will be here.",
        )
        // The arrow names the root the icon was tapped on (ChatsComingSoon.md:15).
        compose.onNodeWithTag("chats_back").assertContentDescriptionEquals("Back to feed")

        // A read drill-in keeps the shell frame (design.md §6), same as a
        // post detail's own drill-in.
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()

        compose.onNodeWithTag("chats_back").performClick()
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    // The signed-out edge is unchanged (`graph.json` "FeedBare" →
    // `GuestGate`): the guest gate opens, not the coming-soon screen.
    @Test
    fun theChatsAffordanceOpensTheGuestGateWhenSignedOut() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")

        compose.onNodeWithTag("feed.band.chats").performClick()
        waitForTag("join_prompt")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ChatsComingSoon>())
            .isFalse()
    }

    // The Reference affordance opens the composer with the node staged,
    // so the author writes the citing post rather than hunting for an
    // id to paste (D20).
    @Test
    fun theReferenceAffordanceOpensTheComposerCarryingTheNode() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        val post = com.cogra.domain.testing.testPost("p1")
        content.listing = listOf(post)
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = post,
            comments = com.cogra.domain.Page(emptyList(), null, hasNextPage = false),
        )
        render()
        waitForTag("feed.card:p1")

        compose.onNodeWithTag("feed.card:p1").performClick()
        // Citing rides the ⋮ now (`_shared.jsx:165-175`), not a button on the
        // affordance row.
        waitForTag("postDetail.header.menu")
        compose.onNodeWithTag("postDetail.header.menu").performClick()
        compose.onNodeWithTag("postDetail.menuSheet.cite").performClick()
        compose.waitForIdle()

        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ComposePost>())
            .isTrue()
        assertThat(navController.currentBackStackEntry?.toRoute<ComposePost>()?.referenceTargetId)
            .isEqualTo("p1")
    }

    // The reader drills into a still-settling post and reads it landed
    // there; the card they come back to already knows. The listing
    // itself is untouched — the fake still serves the pending page —
    // so nothing here is the page reconciliation the snapshot rule
    // forbids (api-spec.md "A page is a snapshot, not a live view").
    @Test
    fun aLandingReadOnTheDetailClearsTheFeedCardsMarker() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(
            com.cogra.domain.testing.testPost("p1", landing = com.cogra.domain.Landing.Pending),
        )
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = com.cogra.domain.testing.testPost(
                "p1",
                landing = com.cogra.domain.Landing.landed(9),
            ),
            comments = com.cogra.domain.Page(emptyList(), endCursor = null, hasNextPage = false),
        )
        render()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed_post_pending_p1", useUnmergedTree = true).assertExists()

        compose.onNodeWithTag("feed.card:p1").performClick()
        waitForTag("detail_body")
        compose.onNodeWithTag("postDetail.header.back").performClick()
        waitForTag("feed.card:p1")

        assertThat(
            compose.onAllNodesWithTag("feed_post_pending_p1", useUnmergedTree = true)
                .fetchSemanticsNodes(),
        ).isEmpty()
    }

    // The sensitive veil's session scope (design/readme.md §9, jakob
    // 2026-09-22): a reveal survives every move inside the app. This is
    // `SensitiveReveals`, a Hilt `@Singleton` outliving the destination
    // ViewModels the navigation graph tears down and rebuilds, so this
    // NavHost-level test is what actually exercises that survival —
    // `SensitiveRevealsTest` (core:domain) proves the singleton's own
    // logic, not that navigation leaves it alone.
    // The click-to-reveal interaction itself is already covered at the
    // isolated composable level by `MediaComponentsTest`
    // (core:designsystem) and the singleton's own sharing/reset logic by
    // `SensitiveRevealsTest` (core:domain). What neither proves is the
    // thing this ruling is actually about: that a reveal already on
    // record is not lost when the reader moves through REAL destinations
    // — each with its own ViewModel the NavHost tears down and rebuilds —
    // rather than staying on one screen. So this test records the reveal
    // directly against the singleton (the same act a real tap performs)
    // and spends its NavHost machinery on the move itself: feed → detail
    // → feed, with a fresh ViewModel at each stop, checking the veil
    // stays down throughout.
    @Test
    fun aReadRevealSurvivesNavigatingFromTheFeedToDetailAndBack() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        val post = com.cogra.domain.testing.testPost("p1").let {
            it.copy(content = it.content.copy(status = com.cogra.domain.FieldStatus.SENSITIVE))
        }
        content.listing = listOf(post)
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = post,
            comments = com.cogra.domain.Page(emptyList(), null, hasNextPage = false),
        )
        // A sensitive body reaches the feed only with Also show's Sensitive on
        // (FeedSheet.md:35: off by default) — so this reader set it in Settings.
        runBlocking {
            readerDefaults.save("u1", com.cogra.domain.feed.FeedFilter.DEFAULT.copy(showSensitive = true))
        }
        reveals.reveal(
            "p1",
            com.cogra.domain.content.SensitiveMark(
                content = post.content.status,
                description = post.description.status,
                attachments = post.attachmentsStatus,
            ),
        )
        render()
        waitForTag("feed.card:p1")
        // Already revealed on arrival — the choice was made before this
        // screen existed, so nothing here asks again.
        assertThat(
            compose.onAllNodesWithTag("feed_post_p1_veil_reveal").fetchSemanticsNodes(),
        ).isEmpty()

        // Off the feed and onto the detail — a fresh destination, a fresh
        // ViewModel, the same singleton underneath it.
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitForTag("detail_body")
        assertThat(
            compose.onAllNodesWithTag("detail_veil_reveal").fetchSemanticsNodes(),
        ).isEmpty()

        // And back — the feed's own ViewModel was recreated on the way
        // out and in; only the singleton could carry the reveal across.
        compose.onNodeWithTag("postDetail.header.back").performClick()
        waitForTag("feed.card:p1")
        assertThat(
            compose.onAllNodesWithTag("feed_post_p1_veil_reveal").fetchSemanticsNodes(),
        ).isEmpty()
    }

    @Test
    fun theComposerOpensFromTheBarsCenterAction() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("compose"))
        compose.onNode(barSlot("compose")).performClick()
        // Creating a post is the wizard now (D19); the shipped composer
        // is reached only by editing one. It opens images-first, so the
        // pick region is the stage that greets the author.
        waitForTag("wizard_pick_region")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ComposePost>()).isTrue()
        // A task flow owns the screen: the bar leaves (design.md §6).
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isEmpty()
    }

    // `ComposeLanded` lands the author on the post they just made. The
    // feed underneath is still re-read, so backing out of the post finds
    // it at the top, marked as still settling — content exists at
    // authoring, not at landing (substrate.md §6).
    @Test
    fun aSignedPostLandsOnThePostItself() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.preparedNode = "p-new"
        content.pendingAfterPrepare = com.cogra.domain.testing.testPost(
            "p-new",
            landing = com.cogra.domain.Landing.Pending,
        )
        render()
        waitFor(barSlot("compose"))
        compose.onNode(barSlot("compose")).performClick()
        // The wizard's words path: the composer opens on the pictures, so
        // the words half is reached by the caption's own branch.
        waitForTag("wizard_switch_words")
        compose.onNodeWithTag("wizard_switch_words").performClick()
        waitForTag("wizard_body")
        compose.onNodeWithTag("wizard_body").performTextInput("Something new")
        // Every stage's forward action sits at the bottom, never in the
        // header — the corner means "leave" for the whole flow.
        compose.onNodeWithTag("wizard_words_next").performClick()
        waitForTag("composeDetails.next")
        // The details pill is pinned below the scrolling fields, as the
        // canonical board draws it, so there is nothing to scroll to.
        compose.onNodeWithTag("composeDetails.next").performClick()
        waitForTag("wizard_sign")
        compose.onNodeWithTag("wizard_sign").performClick()

        // Settle first, and surface a wizard-side refusal as itself
        // rather than as a timeout on a screen that never changed.
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ComposePost>() != true ||
                compose.onAllNodesWithTag("wizard_problem").fetchSemanticsNodes().isNotEmpty()
        }
        assertThat(compose.onAllNodesWithTag("wizard_problem").fetchSemanticsNodes()).isEmpty()

        // The author lands on what they just made.
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>() == true
        }
        assertThat(navController.currentBackStackEntry?.toRoute<PostDetail>()?.postId)
            .isEqualTo("p-new")

        // The composer left the stack: back never returns to a spent
        // form — it reaches the re-read feed underneath.
        assertThat(
            navController.currentBackStack.value.any { it.destination.hasRoute<ComposePost>() },
        ).isFalse()
        assertThat(
            navController.currentBackStack.value.any { it.destination.hasRoute<Feed>() },
        ).isTrue()
    }

    @Test
    fun theBottomBarSwitchesToTheProfileTab() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.identity.name")
        val entry = navController.currentBackStackEntry
        assertThat(entry?.destination?.hasRoute<Profile>()).isTrue()
        assertThat(entry?.toRoute<Profile>()?.handle).isNull()
        // The own-profile tab carries no back arrow; the bar stays.
        assertThat(compose.onAllNodesWithTag("profile.header.back").fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()

        // Back to the feed tab by the bar.
        compose.onNode(barSlot("feed")).performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun anAuthorChipOpensTheirProfile() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        profiles.others["author"] =
            com.cogra.domain.testing.testProfile(id = "author-1", handle = "author")
        render()
        waitForTag("feed.card.authorChip")
        compose.onNodeWithTag("feed.card.authorChip").performClick()
        waitForTag("profile.identity.name")
        val entry = navController.currentBackStackEntry
        assertThat(entry?.destination?.hasRoute<Profile>()).isTrue()
        assertThat(entry?.toRoute<Profile>()?.handle).isEqualTo("author")
        // It names the door it came through (ProfileOther.md:73).
        assertThat(entry?.toRoute<Profile>()?.from).isEqualTo(FEED_ORIGIN)
        // Another actor's profile is a read drill-in: back arrow, no
        // edit, and the frame stays.
        assertThat(compose.onAllNodesWithTag("profile.header.back").fetchSemanticsNodes()).isNotEmpty()
        assertThat(compose.onAllNodesWithTag("profile.identity.actionRow.edit").fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()
    }

    /**
     * THE DEVICE'S BACK GESTURE DOES WHAT THE HEADER'S ARROW DOES from a
     * profile opened out of the thread (ProfileOther.md:73, `Back to the
     * comments`): the post comes back with its thread raised over it (jakob's
     * round-2 hand test, 2026-11-11). The thread is a modal sheet — its own
     * window — so it must not rise over the gesture's preview of the post: on a
     * device that window took the gesture, the sheet flashed and the reader
     * stayed on the profile. Robolectric has no window focus to lose, so the
     * flash is what this pins, then where the completed gesture lands.
     */
    @Test
    fun theBackGestureFromACommentersProfileLandsOnThePostWithItsThread() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = com.cogra.domain.testing.testPost("p1"),
            comments = com.cogra.domain.Page(
                listOf(com.cogra.domain.testing.testComment("c1")),
                endCursor = null,
                hasNextPage = false,
            ),
        )
        profiles.others["commenter"] =
            com.cogra.domain.testing.testProfile(id = "author-2", handle = "commenter")
        render()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitForTag("postDetail.card.actionRow.comments")
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag("postDetail.threadSheet.commentCard:c1")

        compose.onNodeWithTag("postDetail.threadSheet.commentCard.authorChip").performClick()
        waitForTag("profile.identity.name")
        assertThat(navController.currentBackStackEntry?.toRoute<Profile>()?.from).isEqualTo(COMMENTS_ORIGIN)

        val dispatcher = compose.activity.onBackPressedDispatcher
        compose.runOnIdle { dispatcher.dispatchOnBackStarted(backEvent(0f)) }
        compose.runOnIdle { dispatcher.dispatchOnBackProgressed(backEvent(GESTURE_MIDWAY)) }
        compose.waitForIdle()
        // NEVER the thread's window over the preview.
        assertThat(compose.onAllNodesWithTag("postDetail.threadSheet").fetchSemanticsNodes()).isEmpty()

        compose.runOnIdle { dispatcher.onBackPressed() }
        waitForTag("postDetail.threadSheet.commentCard:c1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>()).isTrue()
    }

    private fun backEvent(progress: Float) =
        BackEventCompat(touchX = 0f, touchY = 400f, progress = progress, swipeEdge = BackEventCompat.EDGE_LEFT)

    @Test
    fun theProfileEditSavesAndConfirms() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.identity.actionRow.edit")
        compose.onNodeWithTag("profile.identity.actionRow.edit").performScrollTo().performClick()
        waitForTag("profileEdit.bio.input")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ProfileEdit>()).isTrue()
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isEmpty()

        compose.onNodeWithTag("profileEdit.bio.input").performTextInput("Hello from the hand test.")
        compose.onNodeWithTag("profileEdit.save").performScrollTo().performClick()
        // Save opens the change's seal; its commit signs (ProfileEditSeal.md).
        waitForTag("profileEditSeal.foot.sign")
        compose.onNodeWithTag("profileEditSeal.foot.sign").performScrollTo().performClick()

        // The signing pops back to the profile, which re-reads.
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Profile>() == true
        }
        assertThat(profiles.updates).hasSize(1)
        assertThat(profiles.updates.first().second).contains("Hello")
        compose.waitUntilAtLeastOneExists(
            hasTestTag("profile.identity.bio") and hasText("Hello", substring = true),
            timeoutMillis = 30_000,
        )
        // The confirmation is the snackbar, and it is the profile's own
        // host that shows it — not the shell's, which outlives the
        // surface and would follow the reader onto another tab (HT-8).
        compose.waitUntilAtLeastOneExists(hasTestTag("profile.snackbar"), timeoutMillis = 30_000)
        assertThat(compose.onAllNodesWithTag("shell_snackbar").fetchSemanticsNodes()).isEmpty()
    }

    // ProfileEditSeal.md:65: without the key on this device the seal's notice
    // stands in the commit's place, and `Restore the key` opens the restore route.
    @Test
    fun theProfileSealWithoutTheKeyOpensRestore() {
        signIn()
        identity.seed = null
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.identity.actionRow.edit")
        compose.onNodeWithTag("profile.identity.actionRow.edit").performScrollTo().performClick()
        waitForTag("profileEdit.bio.input")
        compose.onNodeWithTag("profileEdit.bio.input").performTextInput("Hello.")
        compose.onNodeWithTag("profileEdit.save").performScrollTo().performClick()
        waitForTag("profileEditSeal.foot.sign")
        compose.onNodeWithTag("profileEditSeal.foot.sign").performScrollTo().performClick()

        waitForTag("profile_edit_seal_restore")
        // Save asked the server to prepare (ProfileEdit.md:53); the press, with no
        // key here, prepared nothing more and signed nothing (ProfileEditSeal.md:65).
        assertThat(profiles.updates).hasSize(1)
        compose.onNodeWithTag("profile_edit_seal_restore").performScrollTo().performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Restore>()).isTrue()
    }

    @Test
    fun aPictureTheCropBringsBackIsHeldByTheEditAndNothingIsSigned() {
        // AvatarCrop.md: opened from Change picture on the profile edit,
        // Next brings the edit back holding the new picture AND NEVER the
        // picture's own seal opens — the edit's one seal signs it with the
        // fields. A seal here signed a second act the edit's Save then
        // raced, refused as already in flight (hand test, round 4).
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.identity.actionRow.edit")
        compose.onNodeWithTag("profile.identity.actionRow.edit").performScrollTo().performClick()
        waitForTag("profileEdit.bio.input")

        // The crop itself draws through GL, which Robolectric cannot host, so
        // what its Next leaves behind is placed here as the graph's onFramed
        // places it: the framing on the edit's own entry, the flow popped.
        compose.runOnIdle {
            val edit = navController.currentBackStackEntry!!
            assertThat(edit.destination.hasRoute<ProfileEdit>()).isTrue()
            edit.savedStateHandle["framed_picture_window"] = floatArrayOf(0.1f, 0.1f, 0.9f, 0.9f)
            edit.savedStateHandle["framed_picture_uri"] = "content://picked"
        }

        // The edit holds the picture on its way up — staged, so the zero foot
        // leaves Save, or refused as unreadable by the real pipeline — and
        // nothing is signed before Save.
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasTestTag("profile_edit_acts")).fetchSemanticsNodes().isEmpty() ||
                compose.onAllNodes(hasTestTag("profileEdit.uploadError")).fetchSemanticsNodes().isNotEmpty()
        }
        assertThat(profiles.updates).isEmpty()
        // The result is taken, so a recomposition cannot hand it over twice.
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.savedStateHandle?.get<String?>("framed_picture_uri") == null
        }
    }

    // The guest read shell: Feed and PostDetail live on the signed-out
    // stack too, write affordances swapped for join entries
    // (android.md "Screens").

    @Test
    fun aGuestBrowsesTheFeedFromTheFrontDoor() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
        // One shell for every viewer: the guest keeps the bar.
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()
        // The band is the guest's one sign-in-or-join entry, and it says
        // whose view they are reading from.
        assertThat(
            compose.onAllNodesWithTag("feed.borrowedViewBand.action").fetchSemanticsNodes(),
        ).isNotEmpty()
    }

    @Test
    fun aGuestReadsAPostAndItsJoinEntryKeepsTheReadingContext() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = com.cogra.domain.testing.testPost("p1"),
            comments = com.cogra.domain.Page(
                listOf(com.cogra.domain.testing.testComment("c1")),
                endCursor = null,
                hasNextPage = false,
            ),
        )
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")
        compose.onNodeWithTag("feed.card:p1").performClick()
        waitForTag("postDetail.card.actionRow.comments")

        // The frame rides the drill-in for the guest too, its gated
        // slots still asking in place rather than bouncing the read.
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()
        compose.onNode(barSlot("compose")).performClick()
        waitForTag("join_prompt")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>()).isTrue()
        compose.onNodeWithTag("join_prompt_dismiss").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("join_prompt").fetchSemanticsNodes().isEmpty()
        }

        // The foot stands for the guest too (ReplyEntry.md:31), with the
        // thread the count raises; pressed, the join prompt opens over the
        // sheet AND NEVER the composer (:23).
        compose.onNodeWithTag("postDetail.card.actionRow.comments").performClick()
        waitForTag("postDetail.threadSheet.foot.addComment")
        compose.onNodeWithTag("postDetail.threadSheet.foot.addComment").performClick()
        waitForTag("join_prompt")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>()).isTrue()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ReplyWizard>()).isFalse()
    }

    @Test
    fun aGuestsComposeSlotAsksAndSignInPushesTheLogin() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")

        // The gated slot asks in place — the feed stays underneath.
        compose.onNode(barSlot("compose")).performClick()
        waitForTag("join_prompt")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()

        // Sign in or join pushes the login, back returning to the read.
        compose.onNodeWithTag("join_prompt_signin").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Login>()).isTrue()
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun aGuestsProfileSlotAsksAndKeepBrowsingStays() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.card:p1")

        compose.onNode(barSlot("profile")).performClick()
        waitForTag("join_prompt")

        // Keep browsing dismisses; nothing navigated.
        compose.onNodeWithTag("join_prompt_dismiss").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("join_prompt").fetchSemanticsNodes().isEmpty()
        }
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun signingInWhileBrowsingLandsOnTheFeedTabWithAClearedStack() {
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitForTag("login_browse")
        compose.onNodeWithTag("login_browse").performScrollTo().performClick()
        waitForTag("feed.borrowedViewBand.action")

        signIn()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true &&
                navController.previousBackStackEntry == null
        }
    }

    @Test
    fun aSignedInSessionLandsOnTheFeedTabWithTheBar() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(isBottomBar())
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun aRestoredActorRefreshesTheShellAndConfirms() {
        val actor = ActorKey.generate()
        val code = RecoveryCode.generate()
        signIn()
        identity.seed = null
        account.profile = member()
        account.backupBlob = sealKeyBackup(actor.seed(), code)
        render()

        // The husk state offers restore; take it.
        waitForTag("feed.keyCard.restore")
        compose.onNodeWithTag("feed.keyCard.restore").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Restore>()).isTrue()

        // A real restore: the typed code opens the sealed blob.
        compose.onNodeWithTag("restore_code").performTextInput(code.display())
        compose.onNodeWithTag("restore_submit").performClick()

        // Back on the feed tab with the husk banner gone — no process
        // death. (The snackbar itself is asserted in StatusBannersTest;
        // under Robolectric's fast-forwarded clock it auto-dismisses
        // before a poll can catch it here.)
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true &&
                compose.onAllNodesWithTag("feed.keyCard.restore").fetchSemanticsNodes().isEmpty()
        }
        assertThat(identity.seed).isEqualTo(actor.seed())
    }

    // The husk banner rides the composer (design.md §6) and warns before
    // drafting. Settings no longer carries it: the header is pinned and
    // the key card stands at the feed's head (Settings.md; KeyElsewhere.md
    // :3).
    @Test
    fun theHuskBannerRidesTheComposerButNotSettings() {
        signIn()
        identity.seed = null
        account.profile = member()
        render()

        waitFor(barSlot("compose"))
        compose.onNode(barSlot("compose")).performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ComposePost>() == true
        }
        waitForTag("home_restore")

        compose.onNodeWithTag("wizard_header_back").performClick()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        compose.onNodeWithTag("profile.band.gear").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Settings>() == true
        }
        waitForTag("settings.header")
        assertThat(compose.onAllNodesWithTag("home_restore").fetchSemanticsNodes()).isEmpty()
    }

    @Test
    fun aChangedHandleRefreshesTheProfile() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()

        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        compose.onNodeWithTag("profile.band.gear").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Settings>()).isTrue()

        // The Handle row opens ChangeHandle; the press asks first (053.8).
        compose.onNodeWithTag("settings.credentials.handle").performScrollTo().performClick()
        waitForTag("changeHandle.handle.input")
        compose.onNodeWithTag("changeHandle.handle.input").performTextInput("renamed")
        compose.onNodeWithTag("changeHandle.commit.action").performScrollTo().performClick()
        waitForTag("changeHandle.dialog.change")
        // The service knows the new handle; the profile fake follows.
        profiles.profile = com.cogra.domain.testing.testProfile(id = "u1", handle = "renamed")
        compose.onNodeWithTag("changeHandle.dialog.change").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Settings>() == true
        }

        // The profile outlives the push/pop; only the nav result
        // re-reads, so the handle must refresh on return.
        waitForTag("settings.header.back")
        compose.onNodeWithTag("settings.header.back").performClick()
        compose.waitUntilAtLeastOneExists(
            hasTestTag("profile.identity.handle") and hasText("renamed", substring = true),
            timeoutMillis = 30_000,
        )
    }

    /** `app_link_opens_email_change_in_the_app`: the `/email-change` App Link lands in the app and applies the side. */
    @Test
    fun `app_link_opens_email_change_in_the_app`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))

        val handled = navController.handleDeepLink(joinIntent("/email-change?token=link-token"))
        assertThat(handled).isTrue()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ChangeEmailLinked>() == true
        }
        assertThat(navController.currentBackStackEntry?.toRoute<ChangeEmailLinked>()?.token).isEqualTo("link-token")
        // Signed in: the landing applies the side with the token itself.
        waitForTag("changeEmail.onward")
        assertThat(settings.confirmedTokens).containsExactly("link-token")
    }

    /** ResetNew.md:3, 23 — the reset mail's App Link opens ResetNew; a taken password opens SignIn. */
    @Test
    fun `reset_link_opens_the_new_password_step_and_a_taken_password_opens_sign_in`() {
        render()
        waitForTag("login_email")
        assertThat(navController.handleDeepLink(joinIntent("/reset?token=reset-token"))).isTrue()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ResetNew>() == true
        }
        assertThat(navController.currentBackStackEntry?.toRoute<ResetNew>()?.token).isEqualTo("reset-token")
        waitForTag("reset.password.input")
        compose.onNodeWithTag("reset.password.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.confirm.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.commit.action").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
        assertThat(account.resetTokens).containsExactly("reset-token")
        // The landing left the stack: SignIn stands in its place.
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<ResetNew>()).isNotEqualTo(true)
    }

    private fun onRoute(check: (androidx.navigation.NavDestination) -> Boolean) {
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.let(check) == true
        }
    }

    private fun openSpentResetLink() {
        account.resetLinkCheck = com.cogra.domain.Outcome.Success(false)
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/reset?token=spent"))
        onRoute { it.hasRoute<ResetExpired>() }
        waitForTag("reset.again")
    }

    /** ResetExpired.md:1, ResetNew.md:43 — a spent link opens ResetExpired, and NEVER ResetNew. */
    @Test
    fun `a_spent_reset_link_opens_reset_expired_and_never_the_form`() {
        openSpentResetLink()
        compose.onNodeWithTag("reset.title").assertTextEquals("This link doesn't work anymore")
        assertThat(compose.onAllNodesWithTag("reset.password.input").fetchSemanticsNodes()).isEmpty()
        assertThat(account.resetTokens).isEmpty()
        // The landing left the stack: ResetExpired stands in its place.
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<ResetNew>()).isNotEqualTo(true)
    }

    /** ResetNew.md:41, ResetExpired.md:19 — a press on a link spent meanwhile opens ResetExpired. */
    @Test
    fun `a_link_spent_while_the_form_stood_open_opens_reset_expired`() {
        account.resetOutcome = com.cogra.domain.Outcome.Refused(
            listOf(com.cogra.domain.UserError(com.cogra.domain.ErrorCode.RESET_TOKEN_INVALID, "spent")),
        )
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/reset?token=spent-meanwhile"))
        waitForTag("reset.password.input")
        compose.onNodeWithTag("reset.password.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.confirm.input").performTextInput("a strong password")
        compose.onNodeWithTag("reset.commit.action").performScrollTo().performClick()
        onRoute { it.hasRoute<ResetExpired>() }
        // One refused press, and nothing signed anyone in or out.
        assertThat(account.resetTokens).containsExactly("spent-meanwhile")
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<ResetNew>()).isNotEqualTo(true)
    }

    /** ResetNew.md:9, :15 — a check with no answer opens no form; Retry checks the link again. */
    @Test
    fun `a_reset_link_check_without_an_answer_offers_retry_and_never_the_form`() {
        account.resetLinkCheck = com.cogra.domain.Outcome.Failed(java.io.IOException("offline"))
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/reset?token=unchecked"))
        waitForTag("reset.fault.retry")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ResetNew>()).isTrue()
        assertThat(compose.onAllNodesWithTag("reset.password.input").fetchSemanticsNodes()).isEmpty()
        account.resetLinkCheck = com.cogra.domain.Outcome.Success(true)
        compose.onNodeWithTag("reset.fault.retry").performClick()
        waitForTag("reset.password.input")
    }

    /** ResetExpired.md:15 — Reset your password opens Reset with its field empty, in this screen's place. */
    @Test
    fun `reset_expired_asks_for_a_fresh_link_on_reset_with_its_field_empty`() {
        openSpentResetLink()
        compose.onNodeWithTag("reset.again").performScrollTo().performClick()
        onRoute { it.hasRoute<PasswordReset>() }
        waitForTag("reset.email.input")
        assertThat(
            compose.onNodeWithTag("reset.email.input").fetchSemanticsNode()
                .config.getOrNull(SemanticsProperties.EditableText)?.text.orEmpty(),
        ).isEmpty()
        compose.onNodeWithTag("reset.commit.action").assertIsNotEnabled()
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<ResetExpired>()).isNotEqualTo(true)
    }

    /** ResetExpired.md:17 — Sign in opens SignIn. */
    @Test
    fun `reset_expired_sign_in_opens_sign_in`() {
        openSpentResetLink()
        compose.onNodeWithTag("reset.onward").performScrollTo().performClick()
        onRoute { it.hasRoute<Login>() }
        assertThat(navController.previousBackStackEntry?.destination?.hasRoute<ResetExpired>()).isNotEqualTo(true)
    }

    /**
     * ResetExpired.md:21 — system Back leaves to wherever the mail link was
     * opened from: the screen goes and the task moves back (the platform's
     * `moveTaskToBack`), as ResetNew's landing does.
     */
    @Test
    fun `system_back_on_reset_expired_leaves_the_landing`() {
        openSpentResetLink()
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ResetExpired>() != true
        }
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<PasswordReset>()).isNotEqualTo(true)
        assertThat(compose.activity.isFinishing).isFalse()
    }

    /** Reset.md:3 — the header's back arrow opens SignIn, also from a dead link's request. */
    @Test
    fun `the_reset_requests_back_arrow_opens_sign_in`() {
        openSpentResetLink()
        compose.onNodeWithTag("reset.again").performScrollTo().performClick()
        waitForTag("reset.header.back")
        compose.onNodeWithTag("reset.header.back").performClick()
        onRoute { it.hasRoute<Login>() }
    }

    /** Reset.md:1, :11 — Forgot password? opens Reset; a press answers with the status line. */
    @Test
    fun `forgot_password_opens_reset_whose_request_answers_with_the_status_line`() {
        render()
        waitForTag("login_forgot")
        compose.onNodeWithTag("login_forgot").performScrollTo().performClick()
        onRoute { it.hasRoute<PasswordReset>() }
        waitForTag("reset.email.input")
        compose.onNodeWithTag("reset.email.input").performTextInput("someone@example.com")
        compose.onNodeWithTag("reset.commit.action").performScrollTo().performClick()
        waitForTag(com.cogra.feature.auth.RESET_STATUS_TAG)
        assertThat(account.requestedEmails).containsExactly("someone@example.com")
    }

    /** ChangeEmailLinkedSignedOut.md: Sign in holds the link; the side applies once signed in. */
    @Test
    fun `signed_out_landing_signs_in_then_applies_the_side`() {
        settings.linkCheck = com.cogra.domain.Outcome.Success(
            com.cogra.domain.settings.EmailChangeLinkCheck(
                "sol@ferreira.studio",
                com.cogra.domain.settings.EmailChangeLinkState.PENDING,
            ),
        )
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/email-change?token=held-token"))
        waitForTag("changeEmail.onward")
        // Nothing applies before sign-in.
        assertThat(settings.confirmedTokens).isEmpty()

        compose.onNodeWithTag("changeEmail.onward").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
        account.profile = member()
        signIn()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<ChangeEmailLinked>() == true
        }
        waitForTag("changeEmail.onward")
        assertThat(settings.confirmedTokens).containsExactly("held-token")
    }

    /** ChangeEmailLinkedSignedOut.md: a dead link's Sign in NEVER holds the link. */
    @Test
    fun `signed_out_dead_link_sign_in_never_holds_the_link`() {
        settings.linkCheck = com.cogra.domain.Outcome.Success(
            com.cogra.domain.settings.EmailChangeLinkCheck(
                "sol@ferreira.studio",
                com.cogra.domain.settings.EmailChangeLinkState.EXPIRED,
            ),
        )
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/email-change?token=dead-token"))
        waitForTag("changeEmail.onward")

        compose.onNodeWithTag("changeEmail.onward").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
        account.profile = member()
        signIn()
        // Signed in, the reader lands home — never back on the dead link.
        waitFor(barSlot("profile"))
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ChangeEmailLinked>()).isFalse()
        assertThat(settings.confirmedTokens).isEmpty()
    }

    /** A phone with no lock: the one unlock a test can answer without the system's own prompt. */
    private fun withoutAScreenLock() =
        Shadow.extract<ShadowBiometricManager>(compose.activity.getSystemService(BiometricManager::class.java))
            .setCanAuthenticate(false)

    /** Settings from the profile's gear, this phone holding a key or not. */
    private fun openSettings(holdsKey: Boolean) {
        withoutAScreenLock()
        signIn()
        if (holdsKey) identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()

        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        compose.onNodeWithTag("profile.band.gear").performClick()
        compose.waitForIdle()
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isEmpty()
        waitForTag("settings.backup.key")
    }

    private inline fun <reified T : Any> standsAt() =
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<T>()).isTrue()

    /** YourKey.md:3, :33 and Settings.md:79: the phone asks over Settings, and the page opens with the key shown. */
    @Test
    fun theYourKeyRowAsksFirstAndOpensTheKeyOnceItPasses() {
        openSettings(holdsKey = true)
        compose.onNodeWithTag("settings.backup.key").performScrollTo().performClick()
        waitForTag("key_gate_continue")
        standsAt<Settings>()

        compose.onNodeWithTag("key_gate_continue").performClick()
        waitForTag("yourKey.exportCard.pem.value")
        standsAt<KeyExport>()
        compose.onNodeWithTag("key_export_reveal").assertDoesNotExist()

        compose.onNodeWithTag("yourKey.header.back").performClick()
        compose.waitForIdle()
        standsAt<Settings>()
    }

    /** Settings.md:85: with the key elsewhere the page opens and NEVER an unlock is asked for. */
    @Test
    fun theYourKeyRowAsksNothingWhereThisPhoneHoldsNoKey() {
        openSettings(holdsKey = false)
        compose.onNodeWithTag("settings.backup.key").performScrollTo().performClick()
        waitForTag("yourKey.notice")
        standsAt<KeyExport>()
        compose.onNodeWithTag("key_gate_no_lock").assertDoesNotExist()
        compose.onNodeWithTag("key_export_reveal").assertDoesNotExist()
    }

    /** The backup page's way to the key asks as the row does, and the arrow says and does "Back to settings". */
    @Test
    fun theBackupPagesWayToTheKeyAsksFirstAndLeadsBackToSettings() {
        openSettings(holdsKey = true)
        compose.onNodeWithTag("settings.backup.recovery").performScrollTo().performClick()
        waitForTag("settings_export_key")
        compose.onNodeWithTag("settings_export_key").performScrollTo().performClick()
        waitForTag("key_gate_continue")
        standsAt<SettingsBackup>()

        compose.onNodeWithTag("key_gate_continue").performClick()
        waitForTag("yourKey.exportCard.pem.value")
        compose.onNodeWithTag("yourKey.header.back").performClick()
        compose.waitForIdle()
        standsAt<Settings>()
    }

    /** A page that opens with no unlock passed before it (the system brought it back) shows nothing by itself. */
    @Test
    fun yourKeyOpenedWithoutAnUnlockShowsNoKey() {
        openSettings(holdsKey = true)
        compose.runOnUiThread { navController.navigate(KeyExport) }
        waitForTag("key_export_reveal")
        compose.onNodeWithTag("yourKey.exportCard.pem").assertDoesNotExist()
        compose.onNodeWithTag("key_export_reveal").performClick()
        waitForTag("key_gate_continue")
        compose.onNodeWithTag("yourKey.exportCard.pem").assertDoesNotExist()
    }

    @Test
    fun anApplicantLandsInTheShellWithTheWaitingCard() {
        // Registration returned an ordinary session: the applicant is
        // simply signed in, and the feed tab is the root — never a
        // wall; the application rides along as shell banners.
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = true)
        invites.myApplication = com.cogra.domain.Outcome.Success(waitingOnMira())
        render()

        waitForTag("feed.application")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
        // Only acting is gated: the bar stays, the shell stays open.
        assertThat(compose.onAllNodes(isBottomBar()).fetchSemanticsNodes()).isNotEmpty()
    }

    @Test
    fun anApplicantReachesSettingsAndSignsOut() {
        // The applicant is an ordinary logged-in account (auth.md
        // "Application"): account management is never gated.
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = true)
        render()

        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        compose.onNodeWithTag("profile.band.gear").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Settings>()).isTrue()

        compose.onNodeWithTag("settings.leaving.leave").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
    }

    @Test
    fun theCeremonyCardRunsTheKeyCeremonyAndReturns() {
        signIn()
        identity.seed = null
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = false)
        render()

        // The missing key proof surfaces as a card; take it.
        waitForTag("home_create_key")
        compose.onNodeWithTag("home_create_key").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<KeyCeremony>()).isTrue()

        // Accept the backup: the code shows once, and nothing exists yet
        // (RecoveryCode.md:47; KeyCeremony.md "no key exists until the
        // typed-back code confirms").
        compose.onNodeWithTag("backup_accept").performClick()
        waitForTag("recovery_code")
        assertThat(identity.seed).isNull()
        assertThat(onboarding.attachedKeys).isEmpty()
        assertThat(account.uploadedBackup).isNull()

        // Confirming the code — by typing it back — keeps, attaches and
        // uploads at that moment (RecoveryCode.md:33), then pops into the Home shell.
        val shown = compose.onNodeWithTag("recovery_code")
            .fetchSemanticsNode()
            .config[SemanticsProperties.Text]
            .single()
            .text
        compose.onNodeWithTag("recovery_code_typed_back").performTextInput(shown)
        compose.onNodeWithTag("recovery_code_saved").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }
        assertThat(identity.seed).isNotNull()
        // One key: the kicked poll's repair attach may send the same one
        // again, since this fake's status still reads it unattached.
        assertThat(onboarding.attachedKeys.toSet()).hasSize(1)
        assertThat(account.uploadedBackup).isNotNull()
        // Where the ceremony began, on the shell's own snackbar.
        waitForText("Key made and backed up.")
    }

    // Cold-start deep links ride the same NavController.handleDeepLink
    // call the framework makes on the launch intent at graph-set time;
    // the tests invoke it directly because replacing the scenario's
    // launch intent deadlocks ActivityScenario.close under Robolectric.
    // The true launch-intent plumbing is covered by the on-device link
    // check (hand-test notes).

    /** The invite check's answer for a live link: usable, from @mira. */
    private fun liveInvite() {
        onboarding.inviteCheck = Outcome.Success(InviteCheck(true, "mira", Instant.MAX))
    }

    private fun currentJoin(): Join? =
        navController.currentBackStackEntry
            ?.takeIf { it.destination.hasRoute<Join>() }
            ?.toRoute<Join>()

    @Test
    fun aLiveJoinDeepLinkOpensTheFormHoldingTheLinkAndItsInviter() {
        // Join.md:3 — a live link checks out at the door and Join opens holding it.
        liveInvite()
        render()
        val handled = navController.handleDeepLink(joinIntent("/join/$inviteId"))
        compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
        assertThat(handled).isTrue()
        assertThat(currentJoin()).isEqualTo(Join(inviteId, "mira"))
        // The door checked exactly the linked id, and left the stack for the form.
        assertThat(onboarding.checkedInviteIds).containsExactly(inviteId)
        assertThat(navController.currentBackStack.value.any { it.destination.hasRoute<InviteEntry>() }).isFalse()
    }

    @Test
    fun aDeadJoinDeepLinkLeavesTheLandingUnderOneSnackbarAndNeverTheInvalidDoor() {
        // JoinInvalid.md:9 — the landing stands unchanged AND the snackbar
        // reads This invite link has expired. once AND NEVER JoinInvalid opens.
        render()
        navController.handleDeepLink(joinIntent("/join/$inviteId"))
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasText("This invite link has expired.")).fetchSemanticsNodes().isNotEmpty()
        }
        assertThat(currentInviteEntry()).isNull()
        // The door wears one set of names in both readings: its title tells the unusable one.
        val unusable = compose.activity.getString(com.cogra.feature.onboarding.R.string.invite_invalid_title)
        assertThat(compose.onAllNodes(hasText(unusable)).fetchSemanticsNodes()).isEmpty()
        assertThat(compose.onAllNodes(hasText("This invite link has expired.")).fetchSemanticsNodes()).hasSize(1)
    }

    @Test
    fun aBareJoinLinkLandsOnTheEntryWithNoId() {
        // /join with no id segment must not forward a phantom id
        // (the old parse forwarded the literal "join").
        render()
        val handled = navController.handleDeepLink(joinIntent("/join"))
        compose.waitForIdle()
        assertThat(handled).isTrue()
        assertThat(currentInviteEntry()?.inviteId).isNull()
        assertThat(onboarding.checkedInviteIds).isEmpty()
    }

    @Test
    fun aWarmStartJoinLinkReachesTheForm() {
        // singleTask delivers a link tap on a running app via
        // onNewIntent; the graph opens it on top of what stands.
        liveInvite()
        render()
        compose.runOnUiThread { compose.activity.dispatchNewIntent(joinIntent("/join/$inviteId")) }
        compose.waitForIdle()
        compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
        assertThat(currentJoin()?.inviteId).isEqualTo(inviteId)
    }

    @Test
    fun aSignedInSessionOpensALiveJoinLinkAsALayerAndBackClosesItUntouched() {
        // Join.md:7 — a live invite link opened signed in opens Join holding the
        // link as a layer over the signed-in state; Join.md:17 — the back arrow
        // closes the layer onto the signed-in state, untouched.
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        liveInvite()
        render()
        waitFor(isBottomBar())

        compose.runOnUiThread { compose.activity.dispatchNewIntent(joinIntent("/join/$inviteId")) }
        compose.waitForIdle()
        compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
        waitForTag("join.header.back")
        compose.onNodeWithTag("join.header.back").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }
        waitFor(isBottomBar())
    }

    @Test
    fun aPastedLinkOpensTheFormWhoseQuestionMarkAndArrowWalkBackToTheDoor() {
        // InviteEntry.md: the link checks out -> Join opens holding it;
        // Join.md:21 — the "?" opens About with a plain Back; Join.md:23 —
        // About's back brings the form back with every field as it was left;
        // Join.md:13 — the arrow, the link pasted at the door, opens InviteEntry.
        liveInvite()
        render()
        compose.runOnUiThread { navController.navigate(InviteEntry()) }
        waitForTag("inviteEntry.link.input")
        compose.onNodeWithTag("inviteEntry.link.input").performTextInput(inviteId)
        compose.onNodeWithTag("inviteEntry.commit.action").performScrollTo().performClick()
        compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").performTextInput("noor")

        compose.onNodeWithTag("join.header.help").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<About>() == true
        }
        assertThat(navController.currentBackStackEntry?.toRoute<About>()?.plainBack).isTrue()
        waitForTag("about.header.back")
        compose.onNodeWithTag("about.header.back").assertContentDescriptionEquals("Back").performClick()

        compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
        waitForTag("join.handle.input")
        compose.onNodeWithTag("join.handle.input").assertTextEquals("noor")
        compose.onNodeWithTag("join.header.back").performClick()
        compose.waitUntil(timeoutMillis = 30_000) { currentInviteEntry() != null }
    }

    // Native graphics: a door is pressed where its words stand, and they need a width.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun theJoinFormsLegalDoorsOpenOverItAndLeaveEveryFieldAsTyped() {
        // Join.md:107, 109: a plain Back, and every field as it was left on the
        // way back, both passwords among them.
        liveInvite()
        render()
        compose.runOnUiThread { navController.navigate(Join(inviteId, "mira", "Mira Voss")) }
        waitForTag("join.handle.input")
        val typed = mapOf(
            "join.handle" to "noor",
            "join.email" to "noor@fieldmail.org",
            "join.password" to "fielddayfield",
            "join.confirm" to "fielddayfeld",
        )
        typed.forEach { (field, words) ->
            compose.onNodeWithTag("$field.input").performScrollTo().performTextInput(words)
        }
        // A masked field reads as dots; the reveals show what each one holds.
        compose.onNodeWithTag("join.password.reveal").performScrollTo().performClick()
        compose.onNodeWithTag("join.confirm.reveal").performScrollTo().performClick()

        for ((door, page) in listOf("join.terms.open" to "terms", "join.privacy.open" to "privacy")) {
            compose.onNodeWithTag(door, useUnmergedTree = true).performScrollTo().performClick()
            waitForTag("$page.text")
            assertThat(currentJoin()).isNull()
            compose.onNodeWithTag("$page.header.back").assertContentDescriptionEquals("Back").performClick()
            compose.waitUntil(timeoutMillis = 30_000) { currentJoin() != null }
            waitForTag("join.handle.input")
            typed.forEach { (field, words) -> compose.onNodeWithTag("$field.input").assertTextEquals(words) }
        }
        assertThat(legal.reads).containsExactly(LegalDocumentKind.TERMS, LegalDocumentKind.PRIVACY_POLICY).inOrder()
    }

    @Test
    fun settingsLegalRowsOpenTheirPagesAndBackReturnsToSettings() {
        // Terms.md, Privacy.md: from Settings the arrow reads Back to settings.
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.runOnUiThread { navController.navigate(Settings) }
        waitForTag("settings.header")

        val rows = listOf(
            "settings.about.privacy" to "privacy",
            "settings.about.terms" to "terms",
            "settings.about.imprint" to "imprint",
        )
        for ((row, page) in rows) {
            compose.onNodeWithTag(row).performScrollTo().performClick()
            waitForTag("$page.text")
            compose.onNodeWithTag("$page.header.back")
                .assertContentDescriptionEquals("Back to settings")
                .performClick()
            compose.waitUntil(timeoutMillis = 30_000) {
                navController.currentBackStackEntry?.destination?.hasRoute<Settings>() == true
            }
            waitForTag("settings.header")
        }
    }

    // Imprint.md:21, :23; Join.md:135; SignIn.md:103.
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Test
    fun theFootLinesDoorsOpenOverAFormAndLeaveItAsTyped() {
        render()
        waitForTag("login_email")
        val typed = mapOf("login_email" to "noor@fieldmail.org", "signIn.password.input" to "fielddayfield")
        typed.forEach { (field, words) -> compose.onNodeWithTag(field).performScrollTo().performTextInput(words) }
        compose.onNodeWithTag("signIn.password.reveal").performScrollTo().performClick()
        for (page in listOf("imprint", "privacy", "terms")) {
            compose.onNodeWithTag("signIn.legal.$page").performScrollTo().performClick()
            waitForTag("$page.text")
            compose.onNodeWithTag("$page.header.back").assertContentDescriptionEquals("Back").performClick()
            compose.waitUntil(timeoutMillis = 30_000) {
                navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
            }
            waitForTag("login_email")
            typed.forEach { (field, words) -> compose.onNodeWithTag(field).assertTextEquals(words) }
        }
        assertThat(navController.previousBackStackEntry).isNull()
    }

    // Terms.md:61: the pages open over one another, and each Back returns the one before.
    @Test
    fun aLegalPagesOwnDoorsOpenTheOthersOverIt() {
        render()
        waitForTag("signIn.legal")
        compose.onNodeWithTag("signIn.legal.terms").performScrollTo().performClick()
        waitForTag("terms.legal.imprint")
        compose.onNodeWithTag("terms.legal.imprint").performScrollTo().performClick()
        waitForTag("imprint.text")
        compose.onNodeWithTag("imprint.header.back").assertContentDescriptionEquals("Back").performClick()
        waitForTag("terms.text")
        compose.onNodeWithTag("terms.header.back").performClick()
        waitForTag("signIn.legal")
    }

    // Two presses in one go open one page.
    @Test
    fun aSecondPressWhileAPageOpensOpensNothingMore() {
        render()
        waitForTag("signIn.legal")
        val imprint = compose.onNodeWithTag("signIn.legal.imprint").performScrollTo()
        val press = checkNotNull(imprint.fetchSemanticsNode().config[SemanticsActions.OnClick].action)
        compose.runOnUiThread {
            press()
            press()
        }
        waitForTag("imprint.text")
        compose.onNodeWithTag("imprint.header.back").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
    }

    // Terms.md:55, :77; Privacy.md:55, :79 (jakob 2026-12-23, M6).
    @Test
    fun oneLegalPageOpensOverTheOtherWithAPlainBackToIt() {
        legal.answer = { kind ->
            val other = if (kind == LegalDocumentKind.TERMS) "/privacy" else "/terms"
            Outcome.Success(listOf(LegalText("en", "[Read on]($other) there.")))
        }
        render()
        compose.runOnUiThread { navController.navigate(Terms(LegalDoor.JOIN)) }
        waitForTag("terms.text")
        compose.onNode(hasText("Read on there."), useUnmergedTree = true).performFirstLinkClick()
        waitForTag("privacy.text")
        compose.onNodeWithTag("privacy.header.back").assertContentDescriptionEquals("Back").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Terms>() == true
        }
        // The page as it was left: read once.
        waitForTag("terms.text")
        assertThat(legal.reads).containsExactly(LegalDocumentKind.TERMS, LegalDocumentKind.PRIVACY_POLICY).inOrder()
    }

    /** A legal page with nothing beneath it, as an address opens one. */
    private fun openLegalPageAlone() {
        compose.runOnUiThread {
            navController.navigate(PrivacyPolicy(LegalDoor.LEGAL_PAGE)) { popUpTo(0) { inclusive = true } }
        }
        waitForTag("privacy.text")
        assertThat(navController.previousBackStackEntry).isNull()
        compose.onNodeWithTag("privacy.header.back").performClick()
    }

    // Terms.md:81, Privacy.md:83 (jakob 2026-12-23, M9).
    @Test
    fun aLegalPageAloneGoesBackToTheLandingSignedOut() {
        render()
        openLegalPageAlone()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
        assertThat(navController.previousBackStackEntry).isNull()
    }

    @Test
    fun aLegalPageAloneGoesBackToTheFeedSignedIn() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(isBottomBar())
        openLegalPageAlone()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }
    }

    @Test
    fun aSignedInSessionHearsADeadJoinLinkAndStaysWhereItWas() {
        // JoinInvalid.md:11 — the reader stays where they were AND the snackbar
        // reads This invite link has expired. AND NEVER anything else moves.
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(isBottomBar())

        compose.runOnUiThread { compose.activity.dispatchNewIntent(joinIntent("/join/$inviteId")) }
        compose.waitForIdle()
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodes(hasText("This invite link has expired.")).fetchSemanticsNodes().isNotEmpty()
        }
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun aDeepLinkedInviteDoesNotResurrectAfterSignOut() {
        // The deep-linked id must not be retained anywhere: signing in
        // and back out lands on a clean entry.
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        navController.handleDeepLink(joinIntent("/join/$inviteId"))
        compose.waitUntil(timeoutMillis = 30_000) {
            onboarding.checkedInviteIds.isNotEmpty()
        }

        signIn()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }

        runBlocking { tokens.clear() }
        // Signing out lands on the clean login root — the deep-linked
        // invite entry is gone from the stack entirely.
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
    }

    // -- The stance control inside the real shell (design.md §8.3) --
    //
    // These exist because the component-level tests all passed while the
    // device did the opposite. A stance control is a leaf buried in a
    // feed card: it confirms through the shell's snackbar host, its
    // touches land on a card that navigates, and its pad is a window of
    // its own. None of that is visible until the whole frame is real, so
    // these drive the real graph, the real scaffold and the real
    // ViewModels.

    /** A signed-in reader on a feed with one post, past the first open's coaching. */
    private fun feedWithAPost() {
        signIn()
        identity.seed = actor.seed()
        identity.stancePadTaught = true
        account.profile = member()
        content.listing = listOf(com.cogra.domain.testing.testPost("p1"))
        content.details["p1"] = com.cogra.domain.PostDetail(
            post = com.cogra.domain.testing.testPost("p1"),
            comments = com.cogra.domain.Page(emptyList(), endCursor = null, hasNextPage = false),
        )
        render()
        waitForTag("feed.card:p1")
    }

    private fun stanceTarget() =
        compose.onNodeWithTag("feed.card.actionRow.stance.anchor", useUnmergedTree = true)

    private fun keepAPick() = runBlocking {
        keptPicks.keep(
            com.cogra.domain.stance.StanceTarget.Node("p1"),
            StancePair(0.3, 0.2),
            com.cogra.domain.stance.KeptFamily.OPINION,
            com.cogra.domain.stance.StanceKind.POST,
        )
    }

    @Test
    fun padPendingReview11_aKeptPicksFaceWithTheKeyHereOpensTheReview() {
        // The face's tap opens the kept picks' review, never a pad, never the key notice.
        keepAPick()
        feedWithAPost()
        // The card's opener merges its body, so the line is read off the unmerged tree.
        waitFor(hasTestTag("feed.card.actionRow.stance.pending"), unmerged = true)

        stanceTarget().performClick()
        compose.waitForIdle()

        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<KeptPicks>()).isTrue()
        waitForTag("keptPicks.header")
        // The header back closes the review to where it was opened from, every pick kept.
        compose.onNodeWithTag("keptPicks.header.back").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
        assertThat(keptPicks.picks.value).hasSize(1)
    }

    @Test
    fun feed9_theDidntSignDoorStandsOverARowAndReviewOpensThePage() {
        // Feed.md:3, :9; DidntSign.md:65. The row is seeded as a closed profile
        // change that did not sign, its content the profile change feeder's own.
        runBlocking {
            didntSign.add(
                "u1",
                com.cogra.domain.didntsign.NewDidntSignRow(
                    com.cogra.domain.didntsign.DidntSignKind.PROFILE_CHANGE,
                    "Jakob",
                    com.cogra.domain.didntsign.DidntSignMark.Person("jakob", null),
                    pressedAt = System.currentTimeMillis(),
                    retry = com.cogra.domain.didntsign.DidntSignRetry.Unstaged(
                        com.cogra.feature.profile.ProfileChangeKept(
                            pictureOnly = false,
                            profileId = "u1",
                            sent = com.cogra.domain.signing.SentProfile("Jakob", "Hello", null),
                            picture = null,
                            asset = null,
                        ).content(),
                    ),
                ),
                com.cogra.domain.didntsign.DidntSignState.FAILED,
                null,
            )
        }
        didntSign.signedIn.value = "u1"
        feedWithAPost()
        waitForTag("feed.didntSign")
        compose.onNodeWithTag("feed.didntSign.title", useUnmergedTree = true).assertTextEquals("1 thing didn't sign.")

        compose.onNodeWithTag("feed.didntSign.review", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<DidntSign>()).isTrue()
        waitForTag("didntSign.header")
        // The page shows the row the door counted, with its Retry: the profile
        // change feeder is registered in the app's seam (A-DS3).
        waitForTag("didntSign.unsigned:1")
        compose.onNodeWithTag("didntSign.unsigned.name", useUnmergedTree = true).assertTextEquals("Jakob")
        compose.onNodeWithTag("didntSign.unsigned.kind", useUnmergedTree = true)
            .assertTextEquals("Profile change · now")
        compose.onNodeWithTag("didntSign.unsigned.retry", useUnmergedTree = true).assertExists()

        // The header back closes the page onto the feed, and no row is dropped.
        compose.onNodeWithTag("didntSign.header.back").performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
        assertThat(runBlocking { didntSign.entries("u1") }).hasSize(1)
    }

    @Test
    fun feed10_theRefusedPicturesRowOpensEditProfileAndStays() {
        // DidntSign.md:51, :53: no Retry; a tap on the row opens Edit profile.
        runBlocking {
            didntSign.add(
                "u1",
                com.cogra.domain.didntsign.NewDidntSignRow(
                    com.cogra.domain.didntsign.DidntSignKind.PROFILE_CHANGE,
                    "Jakob",
                    com.cogra.domain.didntsign.DidntSignMark.Person("jakob", null),
                    pressedAt = System.currentTimeMillis(),
                    retry = com.cogra.domain.didntsign.DidntSignRetry.None,
                ),
                com.cogra.domain.didntsign.DidntSignState.PICTURE_REFUSED,
                null,
            )
        }
        didntSign.signedIn.value = "u1"
        feedWithAPost()
        waitForTag("feed.didntSign")
        compose.onNodeWithTag("feed.didntSign.review", useUnmergedTree = true).performClick()
        waitForTag("didntSign.unsigned:1")
        compose.onNodeWithTag("didntSign.unsigned.state", useUnmergedTree = true)
            .assertTextEquals("One picture didn't upload.")
        compose.onNodeWithTag("didntSign.unsigned.name", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<ProfileEdit>()).isTrue()
        assertThat(runBlocking { didntSign.entries("u1") }).hasSize(1)
    }

    @Test
    fun settings83_theKeyBackupGroupsRowReopensTheReview() {
        keepAPick()
        signIn()
        identity.seed = actor.seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.band.gear")
        compose.onNodeWithTag("profile.band.gear").performClick()
        waitForTag("settings.backup.kept")

        compose.onNodeWithTag("settings.backup.kept").performScrollTo().performClick()
        compose.waitForIdle()

        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<KeptPicks>()).isTrue()
    }

    @Test
    fun aSignedStanceConfirmsOnTheShellsOwnSnackbar() {
        // The confirmation was silent on the device while six component
        // tests said otherwise: the shell published one host and drew
        // another, and nothing composed both until here.
        // The hold is the gesture that signs (stance-control.md "The
        // gesture"), and its lift must not open the post either.
        feedWithAPost()

        stanceTarget().performTouchInput { longClick() }

        waitForTag("shell_snackbar")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun tappingAStanceTargetOpensThePadAndNeverThePost() {
        // The reported leak's shape: touch the face, let go, and the post
        // detail opened underneath the pad that should have parked.
        feedWithAPost()

        stanceTarget().performClick()
        waitForTag("feed_post_p1_stance_pad")

        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    @Test
    fun aParkedPadNeverFollowsTheReaderOffTheScreen() {
        // The pad is a window of its own, so an open one drew over
        // whatever the app navigated to next, and was still standing on
        // the way back. Leaving the screen dismisses it and stages
        // nothing (design.md §8.3).
        feedWithAPost()
        stanceTarget().performClick()
        waitForTag("feed_post_p1_stance_pad")

        compose.onNodeWithTag("feed.card:p1").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<PostDetail>() == true
        }

        // Not over the detail screen...
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithTag("feed_post_p1_stance_pad").fetchSemanticsNodes().isEmpty()
        }

        // ...and not waiting for the reader when they come back.
        navController.popBackStack()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }
        waitForTag("feed.card:p1")
        assertThat(
            compose.onAllNodesWithTag("feed_post_p1_stance_pad").fetchSemanticsNodes(),
        ).isEmpty()
    }

    @Test
    fun anUnauthoredTargetWearsAMutedFaceRatherThanTheWordStance() {
        feedWithAPost()

        compose.onNodeWithTag("feed.card.actionRow.stance.anchor.face", useUnmergedTree = true)
            .assertExists()
        assertThat(
            compose.onAllNodesWithText("Stance", useUnmergedTree = true).fetchSemanticsNodes(),
        ).isEmpty()
    }

    // ── The ask link's landing (VouchAsk.md) and Invites' doors (Invites.md:95-97) ──

    private val askLinkId = "5d9e7a41-b062-4c38-8e5f-1a4703cbd926"

    private fun waitingOnMira() = com.cogra.domain.invites.MyApplication(
        askLink = askLinkId,
        application = com.cogra.domain.invites.ApplicantApplication(
            id = "application-1",
            approvedAt = null,
            rejectedAt = null,
            landedAt = null,
            approver = com.cogra.domain.ActorRef("actor-mira", "mira"),
        ),
    )

    private fun askFrom(
        handle: String,
        reason: com.cogra.domain.invites.AskLinkUnusableReason? = null,
    ) = com.cogra.domain.invites.AskLinkCheck(usable = reason == null, applicantHandle = handle, reason = reason)

    private fun waitForText(text: String) {
        compose.waitUntil(timeoutMillis = 30_000) {
            compose.onAllNodesWithText(text, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    /** VouchAsk.md:11 — a member meets the ask, a root-level landing no tab owns. */
    @Test
    fun `an_ask_link_lands_a_member_on_the_ask`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        invites.askLinks[askLinkId] = askFrom("noor")
        render()
        waitFor(barSlot("profile"))

        assertThat(navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))).isTrue()
        waitForTag("vouchAsk.ask.title")
        compose.onNodeWithTag("vouchAsk.ask.title").assertTextEquals("@noor is asking to be vouched in")
        val landing = navController.currentBackStackEntry?.destination
        assertThat(landing?.hasRoute<VouchAsk>()).isTrue()
        assertThat(landing.tab()).isNull()
        // Nothing is staged by the opening.
        assertThat(invites.staged).isEmpty()
    }

    /** VouchAsk.md:17 — a member already holding the asker meets Invites, at that row. */
    @Test
    fun `an_ask_already_in_my_queue_opens_invites_with_its_line`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        invites.askLinks[askLinkId] =
            askFrom("noor", com.cogra.domain.invites.AskLinkUnusableReason.WAITING_ON_VIEWER)
        invites.queue += com.cogra.domain.invites.ApplicationInfo(
            id = "application-noor",
            handle = "noor",
            emailVerified = true,
            keyAttached = true,
            createdAt = Instant.EPOCH,
        )
        render()
        waitFor(barSlot("profile"))

        navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Invites>() == true
        }
        waitForText("@noor is already waiting in your invites.")
        waitForTag("invites.application:application-noor")
        // A link opened the page, so the arrow names no origin (Invites.md:153).
        compose.onNodeWithContentDescription("Back").assertExists()
    }

    /** VouchAsk.md:13 — an applicant lands where app-open lands for them, with their line. */
    @Test
    fun `an_applicant_opening_an_ask_link_lands_on_the_feed_with_its_line`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = true)
        invites.askLinks[askLinkId] = askFrom("noor")
        render()
        waitFor(barSlot("profile"))

        navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))
        waitForText("You can vouch once you're in.")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    /** VouchAsk.md:15 — the asker's own link lands at app-open with its line. */
    @Test
    fun `the_askers_own_link_lands_on_the_feed_with_its_line`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = true)
        invites.myApplication = com.cogra.domain.Outcome.Success(waitingOnMira())
        invites.askLinks[askLinkId] = askFrom("joiner")
        render()
        waitFor(barSlot("profile"))

        navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))
        waitForText("That's your own ask link — send it to someone who's already in.")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Feed>()).isTrue()
    }

    /** VouchAskInvalid.md:3 — an id resolving to nobody, signed out as well. */
    @Test
    fun `an_ask_link_naming_nobody_is_the_invalid_page`() {
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))
        waitForTag("vouchAsk.title")
        compose.onNodeWithTag("vouchAsk.title").assertTextEquals("This ask link doesn't work")
    }

    /** VouchAsk.md:21-23 — a guest meets the gate, and a sign-in from it brings the ask back. */
    @Test
    fun `a_guest_signing_in_from_the_ask_comes_back_to_it`() {
        invites.askLinks[askLinkId] = askFrom("noor")
        render()
        waitForTag("login_email")
        navController.handleDeepLink(joinIntent("/vouch/$askLinkId"))
        waitForTag("vouchAsk.ask.stance.anchor")
        compose.onNodeWithTag("vouchAsk.ask.stance.anchor").performClick()
        waitForTag("join_prompt")
        // Nothing is staged or signed by a guest's tap.
        assertThat(invites.staged).isEmpty()
        compose.onNodeWithTag("join_prompt_signin").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Login>() == true
        }
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        signIn()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<VouchAsk>() == true
        }
        waitForTag("vouchAsk.ask.title")
    }

    /** Invites.md:151 — the own profile's door names the profile, and the arrow returns there. */
    @Test
    fun `invites_opened_from_the_own_profile_names_it`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.onNode(barSlot("profile")).performClick()
        waitForTag("profile.identity.actionRow.invites")
        compose.onNodeWithTag("profile.identity.actionRow.invites").performScrollTo().performClick()
        waitForTag("invites.header")
        compose.onNodeWithContentDescription("Back to your profile").performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Profile>() == true
        }
    }

    /** Invites.md:151 — the back arrow names the door Invites came through. */
    @Test
    fun `invites_opened_from_notifications_names_its_door`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        render()
        waitFor(barSlot("profile"))
        compose.runOnUiThread { navController.navigate(Invites(from = "notifications")) }
        waitForTag("invites.header")
        compose.onNodeWithContentDescription("Back to Notifications").assertExists()
    }

    /** Invites.md:23 — a person let in opens their profile, whose back arrow reads Back to Invites. */
    @Test
    fun `a_person_let_in_opens_their_profile_back_to_invites`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = member()
        invites.people += com.cogra.domain.invites.LetInPerson(
            id = "nadia-1",
            door = "nadia",
            name = "Nadia Rahimi",
            monogram = "Nadia Rahimi",
            avatarUrl = null,
            redacted = false,
            vouchedAt = java.time.Instant.parse("2026-11-10T09:00:00Z"),
        )
        profiles.others["nadia"] = com.cogra.domain.testing.testProfile(id = "nadia-1", handle = "nadia")
        render()
        waitFor(barSlot("profile"))
        compose.runOnUiThread { navController.navigate(Invites()) }
        waitForTag("invites.person:nadia-1")
        compose.onNodeWithTag("invites_person_nadia-1_open", useUnmergedTree = true).performClick()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Profile>() == true
        }
        val entry = navController.currentBackStackEntry
        assertThat(entry?.toRoute<Profile>()?.handle).isEqualTo("nadia")
        assertThat(entry?.toRoute<Profile>()?.from).isEqualTo(com.cogra.feature.profile.INVITES_ORIGIN)
        waitFor(hasContentDescription("Back to Invites"))

        // The way back is Invites, its own arrow as it was (Invites.md:95).
        compose.runOnUiThread { navController.navigateUp() }
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Invites>() == true
        }
    }

    /** ProfileApplicant.md:18 — Invites never stands for a reader who is not a member. */
    @Test
    fun `invites_never_stands_for_an_applicant`() {
        signIn()
        identity.seed = ActorKey.generate().seed()
        account.profile = applicant()
        onboarding.status = applicantStatus(keyAttached = true)
        render()
        waitFor(barSlot("profile"))
        compose.runOnUiThread { navController.navigate(Invites()) }
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Invites>() == false
        }
    }
}

/** Partway through a back gesture, the preview standing. */
private const val GESTURE_MIDWAY = 0.4f
