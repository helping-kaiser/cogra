package com.cogra.feature.profile

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import com.cogra.core.designsystem.DataNode
import com.cogra.domain.AccountRemoval
import com.cogra.domain.AccountRemovalAgent
import com.cogra.domain.ActFamily
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.ProfileFigures
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordOpinion
import com.cogra.domain.RecordRow
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Duration
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class ProfileScreensTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-10-22T12:00:00Z")

    /** One stance slot the screen filled: its target, the target's words, its node. */
    private data class Slot(val target: String, val label: String, val node: String)

    private fun render(
        state: ProfileUiState,
        onEdit: () -> Unit = {},
        onOpenInvites: () -> Unit = {},
        onOpenSettings: () -> Unit = {},
        onOpenPost: (String) -> Unit = {},
        onTabChange: (ProfileTab) -> Unit = {},
        onLoadMore: () -> Unit = {},
        onBack: (() -> Unit)? = null,
        onStance: (Slot) -> Unit = {},
        profileSavedResult: Boolean = false,
        onProfileSavedResultConsumed: () -> Unit = {},
        onRetry: () -> Unit = {},
        onChats: (() -> Unit)? = null,
        onMessage: () -> Unit = {},
        onRequireAccount: (() -> Unit)? = null,
        backDescription: String? = null,
        onOpenHistory: () -> Unit = {},
        onOpenOpinions: (OpinionDirection) -> Unit = {},
        onMention: (String) -> Unit = {},
    ) {
        compose.setContent {
            ProfileScreen(
                stanceControl = { target, label, node -> onStance(Slot(target, label, node.tag)) },
                state = state,
                profileSavedResult = profileSavedResult,
                onProfileSavedResultConsumed = onProfileSavedResultConsumed,
                onTabChange = onTabChange,
                onLoadMore = onLoadMore,
                onRetry = onRetry,
                onEdit = onEdit,
                onOpenSettings = onOpenSettings,
                onOpenInvites = onOpenInvites,
                onOpenPost = onOpenPost,
                onBack = onBack,
                onChats = onChats,
                onMessage = onMessage,
                onRequireAccount = onRequireAccount,
                backDescription = backDescription,
                onOpenHistory = onOpenHistory,
                onOpenOpinions = onOpenOpinions,
                onMention = onMention,
                now = now,
            )
        }
    }

    /**
     * A profile standing on Everything: this class draws the chronicle. The
     * landing (Posts lit) is the ViewModel's, pinned in `ProfileLandingTest`.
     */
    private fun loaded(own: Boolean = false, applicant: Boolean = false) = ProfileUiState(
        loading = false,
        tab = ProfileTab.EVERYTHING,
        profile = testProfile(
            id = "u1",
            handle = "ada",
            displayName = "Ada L",
            bio = "Curious.",
            websiteUrl = "https://ada.example",
        ),
        own = own,
        applicant = applicant,
    )

    private fun deleted(removal: AccountRemoval? = null) = ProfileUiState(
        loading = false,
        tab = ProfileTab.EVERYTHING,
        profile = testProfile(id = "u9", handle = "x7q").copy(
            displayName = ModeratedField(null, FieldStatus.REDACTED),
            bio = ModeratedField(null, FieldStatus.REDACTED),
            websiteUrl = ModeratedField(null, FieldStatus.REDACTED),
            removal = removal,
        ),
    )

    private fun act(family: ActFamily = ActFamily.PUBLISH) = RecordRow("r", family, true, "x", null)

    private val id = DataNode("profile") / "identity"
    private val row = id / "actionRow"

    // ProfileOwnMenu.md: the own ⋮'s History row opens History — no longer
    // inert once History is built (H3).
    @Test
    fun theOwnMenusHistoryRowOpensHistory() {
        var opened = 0
        render(loaded(own = true), onOpenHistory = { opened++ })
        compose.onNodeWithTag((row / "menu").tag).performScrollTo().performClick()
        compose.onNodeWithTag("profile.menuSheet.history").performClick()
        assertThat(opened).isEqualTo(1)
    }

    // A change taken reads the seal's line (ProfileEditSeal.md:45, AvatarSeal.md:37).
    @Test
    fun aSavedEditConfirmsOnTheProfilesOwnSnackbar() {
        render(loaded(own = true), profileSavedResult = true)
        compose.onNodeWithTag("profile.snackbar.message")
            .assertTextEquals("Signed — your profile shows it now, still settling.")
    }

    @Test
    fun theSavedResultIsConsumedOnlyAfterTheSnackbarHasRun() {
        // Consuming first flips the effect's key and cancels the
        // suspending show, so the confirmation died in the frame it was
        // posted (HT-8). The whole bug is the ordering, and only a
        // round-tripping consume can see it.
        var consumed = false
        render(
            loaded(own = true),
            profileSavedResult = true,
            onProfileSavedResultConsumed = { consumed = true },
        )
        assertThat(consumed).isFalse()
        compose.mainClock.advanceTimeBy(10_000)
        assertThat(consumed).isTrue()
    }

    // design/readme.md, "The pull-down lives on every full-screen
    // scrolling root" (ruled 2026-09-10): the loaded chronicle renders
    // underneath the PullToRefreshBox, and the pull is not fired by it.
    @Test
    fun theLoadedChronicleRendersUnderThePullToRefreshWrapper() {
        var retried = false
        render(loaded(), onRetry = { retried = true })
        compose.onNodeWithTag("profile.chronicle").assertExists()
        assertThat(retried).isFalse()
    }

    // ProfileHeader.jsx: the compact header, every part on its registered path.
    @Test
    fun theOwnHeaderRendersItsFieldsWithTheHandle() {
        render(loaded(own = true))
        compose.onNodeWithTag((id / "avatar").tag).assertExists()
        compose.onNodeWithTag((id / "name").tag).assertTextEquals("Ada L")
        compose.onNodeWithTag((id / "handle").tag).assertTextEquals("@ada")
        compose.onNodeWithTag((id / "bio").tag).assertTextEquals("Curious.")
        compose.onNodeWithTag((id / "website").tag).assertTextEquals("https://ada.example")
    }

    // `showHandle={false}` on a drill-in: its bar is already titled @handle.
    @Test
    fun aDrillInsHeaderLeavesTheHandleToItsBar() {
        render(loaded(), onBack = {})
        compose.onNodeWithTag((id / "handle").tag).assertDoesNotExist()
        compose.onNodeWithTag("profile.header.title").assertTextEquals("@ada")
    }

    // ProfileOther.md:75: an entry with no history behind it reads `Back to feed`.
    @Test
    fun theWayBackReadsBackToFeedWhenNoOriginIsKnown() {
        render(loaded(), onBack = {})
        compose.onNode(hasContentDescription("Back to feed")).assertExists()
    }

    @Test
    fun theWayBackNamesTheOriginItIsGiven() {
        render(loaded(), onBack = {}, backDescription = "Back to the post")
        compose.onNode(hasContentDescription("Back to the post")).assertExists()
    }

    @Test
    fun anotherActorsProfileCarriesNoOwnAffordances() {
        render(loaded(own = false), onBack = {})
        compose.onNodeWithTag((row / "edit").tag).assertDoesNotExist()
        compose.onNodeWithTag((row / "invites").tag).assertDoesNotExist()
        compose.onNodeWithTag("profile.band.gear").assertDoesNotExist()
    }

    // ProfileOther.md:11: the opinion on the person, worn wide, named by the
    // person's handle (impl debt item 5) — then Message, then the ⋮.
    @Test
    fun anotherActorsRowCarriesTheWideOpinionMessageAndTheMenu() {
        val slots = mutableListOf<Slot>()
        render(loaded(own = false), onBack = {}, onStance = { slots += it })
        assertThat(slots.distinct()).containsExactly(Slot("u1", "@ada", (row / "stance").tag))
        compose.onNodeWithTag((row / "message").tag).assertExists()
        compose.onNodeWithTag((row / "menu").tag).assertExists()
    }

    @Test
    fun messageOpensTheChatsComingSoon() {
        var messaged = false
        render(loaded(own = false), onBack = {}, onMessage = { messaged = true })
        compose.onNodeWithTag((row / "message").tag).performClick()
        assertThat(messaged).isTrue()
    }

    // ProfileOther.md:53: a guest's Message opens the gate, never the chats.
    @Test
    fun aGuestsMessageOpensTheGate() {
        var messaged = false
        var gated = false
        render(
            loaded(own = false),
            onBack = {},
            onMessage = { messaged = true },
            onRequireAccount = { gated = true },
        )
        compose.onNodeWithTag((row / "message").tag).performClick()
        assertThat(gated).isTrue()
        assertThat(messaged).isFalse()
    }

    @Test
    fun theOwnProfileCarriesNoStanceControl() {
        val slots = mutableListOf<Slot>()
        render(loaded(own = true), onStance = { slots += it })
        assertThat(slots).isEmpty()
    }

    // Profile.md:3, :37, :39: the band's gear, then chats.
    @Test
    fun theOwnRootsBandOffersTheGearAndChats() {
        var settings = false
        var chats = false
        render(loaded(own = true), onOpenSettings = { settings = true }, onChats = { chats = true })
        compose.onNodeWithTag("profile.band.gear").performClick()
        compose.onNodeWithTag("profile.band.chats").performClick()
        assertThat(settings).isTrue()
        assertThat(chats).isTrue()
    }

    @Test
    fun theOwnProfileOffersEditAndInvites() {
        var edited = false
        var invites = false
        render(loaded(own = true), onEdit = { edited = true }, onOpenInvites = { invites = true })
        compose.onNodeWithTag((row / "edit").tag).performScrollTo().performClick()
        assertThat(edited).isTrue()
        compose.onNodeWithTag((row / "invites").tag).performScrollTo().performClick()
        assertThat(invites).isTrue()
        compose.onNodeWithTag((row / "message").tag).assertDoesNotExist()
    }

    // ProfileApplicant.md:16-18: locked, still tappable, and the tap says so.
    @Test
    fun anApplicantsInvitesTapExplainsInsteadOfNavigating() {
        var invites = false
        render(loaded(own = true, applicant = true), onOpenInvites = { invites = true })
        compose.onNodeWithTag((row / "invites").tag).performScrollTo().performClick()
        assertThat(invites).isFalse()
        compose.onNodeWithTag("profile.snackbar.message").assertTextEquals("You can invite once you're in.")
    }

    // ProfileMenu.md:17 — another person's ⋮ `Mention in a new post` opens the
    // wizard with that person staged (jakob's round-2 hand test: it only closed the sheet).
    @Test
    fun mentionOnAnothersMenuOpensTheWizardWithThePerson() {
        val mentioned = mutableListOf<String>()
        render(loaded(), onMention = { mentioned += it })
        compose.onNodeWithTag((row / "menu").tag).performScrollTo().performClick()
        compose.onNodeWithTag("profile.menuSheet.mention").performClick()
        assertThat(mentioned).containsExactly("u1")
    }

    // ProfileMenu.md:19 — an applicant is told, and the wizard never opens.
    @Test
    fun anApplicantsMentionExplainsInsteadOfOpeningTheWizard() {
        val mentioned = mutableListOf<String>()
        render(loaded(applicant = true), onMention = { mentioned += it })
        compose.onNodeWithTag((row / "menu").tag).performScrollTo().performClick()
        compose.onNodeWithTag("profile.menuSheet.mention").performClick()
        assertThat(mentioned).isEmpty()
        compose.onNodeWithTag("profile.snackbar.message").assertTextEquals("You can post once you're in.")
    }

    // ProfileApplicant.md:22: the applicant's empty chronicle says what fills it.
    @Test
    fun anApplicantsEmptyChronicleSaysWhenItFills() {
        render(loaded(own = true, applicant = true))
        compose.onNodeWithTag("profile.chronicle.empty")
            .assert(hasText("Nothing here yet. Your posts and opinions show up here once you're in."))
    }

    // ProfileHeader (Q35 closed toward the drawn figures): three figures, each
    // labelled, never merged — `Opinions received` · `Opinions given` on every profile.
    @Test
    fun anothersHeaderCarriesItsThreeFiguresLabelled() {
        render(loaded().copy(figures = ProfileFigures(posts = 12, opinionsOn = 48, opinionsBy = 7)))
        val figures = DataNode("profile") / "identity" / "figures"
        for ((node, value, label) in listOf(
            Triple("posts", "12", "Posts"),
            Triple("stancesOn", "48", "Opinions received"),
            Triple("stancesTaken", "7", "Opinions given"),
        )) {
            compose.onNodeWithTag((figures / node / "value").tag, useUnmergedTree = true).assertTextEquals(value)
            compose.onNodeWithTag((figures / node / "label").tag, useUnmergedTree = true).assertTextEquals(label)
        }
    }

    // Profile.md:11 — one's own figures read the same words, never a `you` pair.
    @Test
    fun onesOwnFiguresReadTheSameWords() {
        render(loaded(own = true).copy(figures = ProfileFigures(posts = 5, opinionsOn = 9, opinionsBy = 4)))
        val figures = DataNode("profile") / "identity" / "figures"
        compose.onNodeWithTag((figures / "stancesOn" / "label").tag, useUnmergedTree = true)
            .assertTextEquals("Opinions received")
        compose.onNodeWithTag((figures / "stancesTaken" / "label").tag, useUnmergedTree = true)
            .assertTextEquals("Opinions given")
    }

    // Profile.md:13, ProfileOther.md:9, ProfileDeleted.md:29 — the two opinion
    // figures are two doors and Posts is none; each door is spoken as its
    // figure's number and visible words and nothing more (copy-voice.md, *The
    // profile's figures, spoken*); Received opens on ON, Given on BY (Profile.md:67,
    // :69; ProfileOther.md:79, :81; ProfileDeleted.md:57, :59).
    private fun assertTwoDoors(state: ProfileUiState, received: String, given: String, onBack: (() -> Unit)? = null) {
        val opened = mutableListOf<OpinionDirection>()
        render(state, onBack = onBack, onOpenOpinions = { opened += it })
        val figures = id / "figures"
        compose.onNodeWithTag((figures / "stancesOn").tag)
            .assertContentDescriptionEquals(received)
            .assertHasClickAction()
            .performScrollTo()
            .performClick()
        compose.onNodeWithTag((figures / "stancesTaken").tag)
            .assertContentDescriptionEquals(given)
            .assertHasClickAction()
            .performClick()
        assertThat(opened).containsExactly(OpinionDirection.ON, OpinionDirection.BY).inOrder()
        // The row is no target, and Posts is no door.
        compose.onNodeWithTag(figures.tag).assertHasNoClickAction()
        compose.onNodeWithTag((figures / "posts").tag).assertHasNoClickAction().performClick()
        assertThat(opened).hasSize(2)
    }

    @Test
    fun anothersOpinionFiguresAreTwoDoorsEachSpokenAsItsNumberAndWords() = assertTwoDoors(
        loaded().copy(figures = ProfileFigures(posts = 12, opinionsOn = 48, opinionsBy = 7)),
        received = "48 Opinions received",
        given = "7 Opinions given",
    )

    @Test
    fun onesOwnOpinionFiguresAreTwoDoorsInTheSameWords() = assertTwoDoors(
        loaded(own = true).copy(figures = ProfileFigures(posts = 5, opinionsOn = 9, opinionsBy = 4)),
        received = "9 Opinions received",
        given = "4 Opinions given",
    )

    @Test
    fun aDeletedAccountsOpinionFiguresAreTwoDoorsToo() = assertTwoDoors(
        deleted().copy(figures = ProfileFigures(posts = 2, opinionsOn = 3, opinionsBy = 1)),
        received = "3 Opinions received",
        given = "1 Opinions given",
        onBack = {},
    )

    // A count the server did not serve is no figure at all, never a false zero.
    @Test
    fun anUnservedFigureIsNotDrawn() {
        render(loaded().copy(figures = ProfileFigures(posts = 3, opinionsOn = null, opinionsBy = null)))
        val figures = DataNode("profile") / "identity" / "figures"
        compose.onNodeWithTag((figures / "posts" / "value").tag, useUnmergedTree = true).assertTextEquals("3")
        compose.onNodeWithTag((figures / "stancesOn").tag, useUnmergedTree = true).assertDoesNotExist()
    }

    // Profile.md (round 22): a tab with nothing in it reads Nothing here yet.
    // below the tab row, the line alone, at `EmptyState`.
    @Test
    fun aMembersEmptyChronicleReadsNothingHereYetAlone() {
        render(loaded())
        compose.onNodeWithTag("profile.chronicle.empty").assert(hasText("Nothing here yet."))
        compose.onNodeWithTag("profile.chronicle.empty.title", useUnmergedTree = true).assertExists()
    }

    // ProfileDeleted.md: the reserved disc, `Deleted account`, no handle
    // anywhere, the mark in the bio's place, no Message, and the anchor
    // names `this account`.
    @Test
    fun aDeletedAccountKeepsTheShellsAndDropsThePerson() {
        val slots = mutableListOf<Slot>()
        render(deleted(), onBack = {}, onStance = { slots += it })
        compose.onNodeWithTag((id / "name").tag).assertTextEquals("Deleted account")
        compose.onNodeWithTag((id / "handle").tag).assertDoesNotExist()
        compose.onNodeWithTag("profile.header.title").assertDoesNotExist()
        compose.onNodeWithTag((id / "removalMark" / "detail").tag).assertTextEquals(ACCOUNT_GONE)
        compose.onNodeWithTag((row / "message").tag).assertDoesNotExist()
        assertThat(slots.distinct().map { it.label }).containsExactly("this account")
    }

    // ProfileDeleted.md:19 — the person's own deletion, with its moment.
    @Test
    fun theHoldersMarkReadsItsLineAndTheMomentOfTheDeletion() {
        render(deleted(AccountRemoval(now.minus(Duration.ofDays(3)), AccountRemovalAgent.HOLDER)), onBack = {})
        compose.onNodeWithTag((id / "removalMark" / "line").tag)
            .assertTextEquals("Deleted by the person whose account it was")
        compose.onNodeWithTag((id / "removalMark" / "detail").tag).assertTextEquals(ACCOUNT_GONE)
        compose.onNodeWithTag((id / "removalMark" / "when").tag).assertTextEquals("3d")
    }

    // ProfileDeleted.md:93 — CoGra's deletion, over the same sentence, with its moment.
    @Test
    fun cograsDeletionReadsThePlatformsLineAndTheMoment() {
        render(deleted(AccountRemoval(now.minus(Duration.ofDays(3)), AccountRemovalAgent.PLATFORM)), onBack = {})
        compose.onNodeWithTag((id / "removalMark" / "line").tag)
            .assertTextEquals("Deleted under the platform's rules")
        compose.onNodeWithTag((id / "removalMark" / "detail").tag).assertTextEquals(ACCOUNT_GONE)
        compose.onNodeWithTag((id / "removalMark" / "when").tag).assertTextEquals("3d")
    }

    // ProfileDeleted.md:101 (jakob 2026-12-23, record 139, point 3) — until the server says
    // who deleted the account, the mark is its body alone: no line, no moment. The
    // redacted name by itself names nobody.
    @Test
    fun aMarkWithNoRemovalServedReadsItsBodyAlone() = assertBodyAlone(deleted(removal = null))

    // The same for an agent this build cannot name.
    @Test
    fun anUnknownAgentsMarkReadsItsBodyAlone() =
        assertBodyAlone(deleted(AccountRemoval(now.minus(Duration.ofDays(3)), AccountRemovalAgent.UNKNOWN)))

    private fun assertBodyAlone(state: ProfileUiState) {
        render(state, onBack = {})
        compose.onNodeWithTag((id / "removalMark" / "line").tag).assertDoesNotExist()
        compose.onNodeWithTag((id / "removalMark" / "detail").tag).assertTextEquals(ACCOUNT_GONE)
        compose.onNodeWithTag((id / "removalMark" / "when").tag).assertDoesNotExist()
    }

    @Test
    fun theChronicleRendersActsAndOpensThePost() {
        var opened: String? = null
        render(
            loaded().copy(
                rows = listOf(
                    RecordRow(
                        id = "act:a:1:publish",
                        family = ActFamily.PUBLISH,
                        genesis = true,
                        snippet = "Hello world",
                        link = RecordLink.ToPost("p1"),
                        landedAt = now.minus(Duration.ofDays(3)),
                    ),
                ),
            ),
            onOpenPost = { opened = it },
        )
        compose.onNodeWithTag("profile.chronicle.act.title", useUnmergedTree = true)
            .assertTextEquals("Published a post")
        compose.onNodeWithTag("profile.chronicle.act.trailing", useUnmergedTree = true).assertTextEquals("3d")
        compose.onNodeWithTag("chronicle_row_open", useUnmergedTree = true).performScrollTo().performClick()
        assertThat(opened).isEqualTo("p1")
    }

    // `Gave an opinion` with `on @mira` and the record's own face.
    @Test
    fun anOpinionActReadsItsVerbAndPerson() {
        render(
            loaded().copy(
                rows = listOf(
                    RecordRow(
                        id = "act:o",
                        family = ActFamily.OPINION,
                        genesis = true,
                        snippet = null,
                        link = null,
                        opinion = RecordOpinion(0.4, 0.5, severed = false),
                        targetHandle = "mira",
                    ),
                ),
            ),
        )
        compose.onNodeWithTag("profile.chronicle.act.title", useUnmergedTree = true)
            .assertTextEquals("Gave an opinion")
        compose.onNodeWithTag("profile.chronicle.act.aside", useUnmergedTree = true).assertTextEquals("on @mira")
    }

    // Profile.md:73 — standing on Everything, the Posts tab switches; the
    // chronicle's explainer stands on Everything. The landing is ProfileLandingTest's.
    @Test
    fun theTabRowOnEverythingSwitchesToPosts() {
        var picked: ProfileTab? = null
        render(loaded(), onTabChange = { picked = it })
        compose.onNodeWithTag("profile.tabRow.everythingTab").assertIsSelected()
        compose.onNodeWithTag("profile.tabRow.postsTab").performScrollTo().performClick()
        assertThat(picked).isEqualTo(ProfileTab.POSTS)
        compose.onNode(hasContentDescription("What the chronicle shows")).assertExists()
    }

    // Profile.md:33: `Loading…` only once the next page is 200ms late.
    @Test
    fun theNextPagesLoadingLineWaits200ms() {
        compose.mainClock.autoAdvance = false
        render(loaded().copy(rowsLoading = true, rows = listOf(act())))
        compose.mainClock.advanceTimeBy(LOADING_AFTER_MS / 2)
        compose.onNodeWithTag("profile_rows_loading").assertDoesNotExist()
        compose.mainClock.advanceTimeBy(LOADING_AFTER_MS)
        compose.onNodeWithTag("profile_rows_loading").assertExists()
    }

    // Profile.md:35: the quiet line and Retry, which asks for the page again.
    @Test
    fun aFailedPageOffersRetry() {
        var asked = false
        render(loaded().copy(pageFailed = true, rows = listOf(act())), onLoadMore = { asked = true })
        compose.onNodeWithTag("profile_rows_failed").assertTextEquals("Couldn't load more")
        compose.onNodeWithTag("profile_rows_retry").performScrollTo().performClick()
        assertThat(asked).isTrue()
    }

    @Test
    fun anUnknownProfileShowsNotFound() {
        render(ProfileUiState(loading = false, notFound = true))
        compose.onNodeWithTag("profile_not_found").assertExists()
    }

    @Test
    fun aTransportFaultWithNothingLoadedOffersRetry() {
        render(ProfileUiState(loading = false, transportFailed = true))
        compose.onNodeWithTag("profile_transport_error").assertExists()
        compose.onNodeWithTag("profile_retry").assertExists()
    }

    @Test
    fun aDrillInProfileCarriesTheBackArrow() {
        render(loaded(), onBack = {})
        compose.onNodeWithTag("profile.header.back").assertExists()
    }

    // The verbs, as a matrix (copy-voice.md "Carried over").
    @Test
    fun theVerbsAreTheBlessedOnes() {
        fun verb(family: ActFamily, genesis: Boolean = true, own: Boolean = false) =
            verbOf(RecordRow("r", family, genesis, null, null), own)
        assertThat(verb(ActFamily.PUBLISH)).isEqualTo(R.string.chronicle_published)
        assertThat(verb(ActFamily.PUBLISH, genesis = false)).isEqualTo(R.string.chronicle_edited_post)
        assertThat(verb(ActFamily.REVIEW)).isEqualTo(R.string.chronicle_commented)
        assertThat(verb(ActFamily.REGISTRATION, own = true)).isEqualTo(R.string.chronicle_profile_yours)
        assertThat(verb(ActFamily.REGISTRATION, own = false)).isEqualTo(R.string.chronicle_profile_theirs)
        assertThat(verb(ActFamily.OPINION)).isEqualTo(R.string.chronicle_opinion)
        assertThat(verb(ActFamily.AFFINITY)).isEqualTo(R.string.chronicle_opinion)
    }

    // -- The edit form --

    private fun renderEdit(
        state: ProfileEditUiState,
        onSubmit: () -> Unit = {},
    ) {
        compose.setContent {
            ProfileEditScreen(
                state = state,
                actions = ProfileEditFormActions(
                    onDisplayNameChange = {},
                    onBioChange = {},
                    onWebsiteChange = {},
                    onPickAvatar = {},
                    onClearAvatar = {},
                    onSubmit = onSubmit,
                    onRetry = {},
                    onBack = {},
                ),
            )
        }
    }

    @Test
    fun theEditFormRendersItsFields() {
        renderEdit(ProfileEditUiState(loading = false, displayName = "Ada", bio = "Hi"))
        compose.onNodeWithTag("profileEdit.name.input").assertExists()
        compose.onNodeWithTag("profileEdit.bio.input").assertExists()
        compose.onNodeWithTag("profileEdit.website.input").assertExists()
        compose.onNodeWithTag("profileEdit.save").assertExists()
    }

    // design/readme.md "Browse collapses, task pins" (backlog item 98): an
    // edit stage pins its top, so the way back never leaves mid-task.
    @Test
    @Config(qualifiers = "w360dp-h480dp")
    fun theEditsTopStaysOnScreenAsTheFormScrolls() {
        renderEdit(ProfileEditUiState(loading = false, displayName = "Ada", bio = "Hi\n".repeat(30)))
        repeat(3) { compose.onRoot().performTouchInput { swipeUp() } }
        compose.waitForIdle()
        compose.onNodeWithTag("profileEdit.header.back").assertIsDisplayed()
    }

    @Test
    fun theEmptyNameErrorRenders() {
        renderEdit(ProfileEditUiState(loading = false, emptyName = true))
        compose.onNodeWithTag("profileEdit.name.input").assertExists()
        // The supporting text rides the field's semantics; the save
        // still submits (the refusal is the ViewModel's).
    }

    @Test
    fun theEditTransportFaultOffersRetry() {
        renderEdit(ProfileEditUiState(loading = false, transportFailed = true))
        compose.onNodeWithTag("profile_edit_transport_error").assertExists()
        compose.onNodeWithTag("profile_edit_retry").assertExists()
    }

    // -- The ruled field atom (CograTextField) the three fields now share --
    //
    // Each cap is the server's own (crates/api/src/profile.rs:27,30,35,
    // mirrored at core/domain/src/main/kotlin/com/cogra/domain/content/
    // TextLimits.kt:33-40): display name 50, bio 500, website URL 2048. The
    // late-counter window is `max(20, round(cap / 10))`
    // (design/components/forms/TextField.jsx:32-93).

    @Test
    fun theDisplayNameCounterAppearsNearItsCap() {
        // Cap 50, window max(20, 5) = 20 -> the counter appears at 30 chars.
        renderEdit(ProfileEditUiState(loading = false, displayName = "a".repeat(30)))
        compose.onNodeWithTag("profile_edit_display_name_count").assertTextEquals("20 left")
    }

    @Test
    fun aDisplayNameOverItsCapDisablesSave() {
        renderEdit(ProfileEditUiState(loading = false, displayName = "a".repeat(51)))
        compose.onNodeWithTag("profile_edit_display_name_count").assertTextEquals("1 over")
        compose.onNodeWithTag("profileEdit.name.support")
            .assertTextEquals(overCapLine("A display name"))
        compose.onNodeWithTag("profileEdit.save").assertIsNotEnabled()
    }

    @Test
    fun theBioCounterAppearsNearItsCap() {
        // Cap 500, window max(20, 50) = 50 -> the counter appears at 450 chars.
        renderEdit(ProfileEditUiState(loading = false, bio = "a".repeat(450)))
        compose.onNodeWithTag("profile_edit_bio_count").assertTextEquals("50 left")
    }

    @Test
    fun aBioOverItsCapDisablesSave() {
        renderEdit(ProfileEditUiState(loading = false, bio = "a".repeat(501)))
        compose.onNodeWithTag("profile_edit_bio_count").assertTextEquals("1 over")
        compose.onNodeWithTag("profileEdit.bio.support")
            .assertTextEquals(overCapLine("A bio"))
        compose.onNodeWithTag("profileEdit.save").assertIsNotEnabled()
    }

    @Test
    fun theWebsiteUrlCounterAppearsNearItsCap() {
        // Cap 2048, window max(20, 205) = 205 -> the counter appears at 1843.
        renderEdit(ProfileEditUiState(loading = false, websiteUrl = "a".repeat(1843)))
        compose.onNodeWithTag("profile_edit_website_count").assertTextEquals("205 left")
    }

    @Test
    fun aWebsiteUrlOverItsCapDisablesSave() {
        renderEdit(ProfileEditUiState(loading = false, websiteUrl = "a".repeat(2049)))
        compose.onNodeWithTag("profile_edit_website_count").assertTextEquals("1 over")
        compose.onNodeWithTag("profileEdit.website.support")
            .assertTextEquals(overCapLine("A website address"))
        compose.onNodeWithTag("profileEdit.save").assertIsNotEnabled()
    }
}

/** What every deleted account's mark reads under its line (ProfileDeleted.md:19). */
private const val ACCOUNT_GONE =
    "Their name and profile are gone. What they signed stays on the graph and still credits them."

/**
 * A profile field's over-cap refusal as copy-voice words it ("Every over-cap
 * refusal is one construction": `A display name is at most 50 characters.`),
 * read from the file, never retyped.
 */
private fun overCapLine(subject: String): String =
    Regex("""`($subject is at most [\d,]+\s+characters\.)`""")
        .find(File("../../../design/guidelines/copy-voice.md").readText())!!
        .groupValues[1].replace(Regex("""\s+"""), " ")
