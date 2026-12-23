// The nav-test DI graph: core:network's bindings replaced wholesale
// with core:domain's in-memory fakes, so the real destinations and
// their real Hilt ViewModels run against scriptable state. The
// dormant NetworkProvidesModule stays installed — its providers
// (Apollo, DataStore, Tink) are lazy and nothing in the fake graph
// requests them.

package com.cogra.app.di

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.AttachmentClaim
import com.cogra.domain.CommentForEdit
import com.cogra.domain.CommentPage
import com.cogra.domain.FieldStatus
import com.cogra.domain.HashtagView
import com.cogra.domain.InviteCheck
import com.cogra.domain.LicenseChoice
import com.cogra.domain.MediaAssetView
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.PostDetail
import com.cogra.domain.PostView
import com.cogra.domain.PreparedContentView
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileComment
import com.cogra.domain.ProfileFigures
import com.cogra.domain.ProfileView
import com.cogra.domain.RecordRow
import com.cogra.domain.ReferenceCandidateView
import com.cogra.domain.SelfMarkView
import com.cogra.domain.SessionInfo
import com.cogra.domain.TaggedContentView
import com.cogra.domain.UserProfile
import com.cogra.domain.compose.ComposeDraftStore
import com.cogra.domain.compose.SealedDraftStore
import com.cogra.domain.deletion.AccountDeletionRepository
import com.cogra.domain.feed.CommittedFilterStore
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.feed.FeedRankArgs
import com.cogra.domain.feed.FeedRanking
import com.cogra.domain.feed.FeedRepository
import com.cogra.domain.feed.RankedEntry
import com.cogra.domain.feed.ReaderDefaultStore
import com.cogra.domain.feed.SettlingRow
import com.cogra.domain.freeze.AccountFreezeStore
import com.cogra.domain.hidden.HiddenRepository
import com.cogra.domain.history.HistoryRepository
import com.cogra.domain.history.SeenHistorySource
import com.cogra.domain.history.SeenRecordStore
import com.cogra.domain.history.ViewHistoryRepository
import com.cogra.domain.intro.IntroAccount
import com.cogra.domain.intro.IntroRepository
import com.cogra.domain.invites.InvitesRepository
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.notifications.NotificationsRepository
import com.cogra.domain.references.CitedByRepository
import com.cogra.domain.references.CitingArtifact
import com.cogra.domain.references.CitingView
import com.cogra.domain.references.ReferenceClaim
import com.cogra.domain.release.AnnouncedReleaseStore
import com.cogra.domain.release.ReleaseRegistry
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.BorrowedStanceRepository
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.repo.OnboardingRepository
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.ReferenceRepository
import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.repo.StanceRepository
import com.cogra.domain.repo.TopicRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.removal.RemovalRepository
import com.cogra.domain.stance.HeldOpinion
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.domain.stance.KeptPreviewRepository
import com.cogra.domain.stance.NodeOpinionsRepository
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.report.ReportRepository
import com.cogra.domain.saved.SavedRepository
import com.cogra.domain.score.TraceRepository
import com.cogra.domain.search.ExploreDeviceStore
import com.cogra.domain.search.SearchRepository
import com.cogra.domain.settings.AccountEmail
import com.cogra.domain.settings.EmailChangeLinkCheck
import com.cogra.domain.settings.PendingEmailChange
import com.cogra.domain.settings.SettingsAccount
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.node
import com.cogra.domain.signing.referenceClaim
import com.cogra.domain.signing.tagClaim
import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceProjection
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.store.DeviceData
import com.cogra.domain.store.DevicePreferences
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.StorageHealth
import com.cogra.domain.store.TokenStore
import com.cogra.domain.testing.FakeBorrowedStanceRepository
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeDevicePreferences
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeSeenRecordStore
import com.cogra.domain.testing.FakeStorageHealth
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FakeTraceRepository
import com.cogra.domain.testing.InMemoryAccountFreezeStore
import com.cogra.domain.testing.InMemoryAnnouncedReleaseStore
import com.cogra.domain.testing.InMemoryCommittedFilterStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedViewerStagedWrites
import com.cogra.domain.testing.ScriptedKeptPreviewRepository
import com.cogra.domain.testing.InMemoryComposeDraftStore
import com.cogra.domain.testing.InMemoryReaderDefaultStore
import com.cogra.domain.testing.InMemorySealedDraftStore
import com.cogra.domain.testing.RecordingHiddenRepository
import com.cogra.domain.testing.RecordingNotificationsRepository
import com.cogra.domain.testing.RecordingReportRepository
import com.cogra.domain.testing.RecordingSavedRepository
import com.cogra.domain.testing.RecordingViewHistoryRepository
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.cogra.domain.testing.ScriptedHeldTopicsRepository
import com.cogra.domain.testing.ScriptedHistoryRepository
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.cogra.domain.testing.ScriptedReleaseRegistry
import com.cogra.domain.testing.ScriptedRemovalRepository
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.ScriptedSeenHistory
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingSessionRepository
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.cogra.domain.testing.ThrowingStanceRepository
import com.cogra.domain.testing.ThrowingTopicRepository
import com.cogra.domain.testing.testGraphId
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.topics.HeldTopicsRepository
import com.cogra.domain.topics.TagClaim
import com.cogra.network.di.NetworkBindsModule
import dagger.Module
import dagger.Provides
import dagger.hilt.components.SingletonComponent
import dagger.hilt.testing.TestInstallIn
import java.time.Instant
import javax.inject.Singleton

/** Scriptable account state: tests set the profile and backup blob. */
class ScriptedAccountRepository : ThrowingAccountRepository() {
    var profile: UserProfile? = null
    var backupBlob: ByteArray? = null
    var uploadedBackup: ByteArray? = null

    /** Whose view the band names; every viewer in these tests borrows one. */
    var vantage: ActorRef? = ActorRef(id = "genesis-id", handle = "genesis_mod")

    override suspend fun me(): Outcome<UserProfile?> = Outcome.Success(profile)

    override suspend fun borrowedView(): Outcome<ActorRef?> = Outcome.Success(vantage)

    override suspend fun keyBackup(): Outcome<ByteArray?> = Outcome.Success(backupBlob)

    override suspend fun keyBackupChallenge(): Outcome<ByteArray> = Outcome.Success(ByteArray(32) { 0x71 })

    override suspend fun uploadKeyBackup(
        blob: ByteArray,
        challenge: ByteArray,
        signature: ByteArray,
    ): Outcome<Unit> {
        uploadedBackup = blob
        return Outcome.Success(Unit)
    }

    override suspend fun changeHandle(handle: String): Outcome<Unit> {
        profile = profile?.copy(handle = handle)
        return Outcome.Success(Unit)
    }

    /** What the reset link's read-only check answers; live by default. */
    var resetLinkCheck: Outcome<Boolean> = Outcome.Success(true)

    override suspend fun passwordResetLinkCheck(token: String): Outcome<Boolean> = resetLinkCheck

    /** How the reset's request step answers, and the addresses it was sent. */
    var requestOutcome: Outcome<Unit> = Outcome.Success(Unit)
    val requestedEmails = mutableListOf<String>()

    override suspend fun requestPasswordReset(email: String): Outcome<Unit> {
        requestedEmails += email
        return requestOutcome
    }

    /** How the reset's new-password step answers, and the tokens it was sent with. */
    var resetOutcome: Outcome<Unit> = Outcome.Success(Unit)
    val resetTokens = mutableListOf<String>()

    override suspend fun confirmPasswordReset(resetToken: String, newPassword: String): Outcome<Unit> {
        resetTokens += resetToken
        return resetOutcome
    }
}

/**
 * Scriptable feed state: tests set the listing and detail pages.
 * `preparePost` answers with the node the post will serve under and no
 * writes — the signer completes trivially, which is the point:
 * navigation tests exercise the flow, not the crypto.
 */
class ScriptedContentRepository : ThrowingContentRepository() {
    var listing: List<PostView> = emptyList()
    var details: MutableMap<String, PostDetail> = mutableMapOf()
    var preparedNode: String = "p-new"

    /**
     * The entry the server starts serving once the write is prepared,
     * so a re-read of the listing differs from the one before it — how
     * a test tells a refreshed feed from a stale one.
     */
    var pendingAfterPrepare: PostView? = null

    override suspend fun preparePost(
        title: String?,
        description: String?,
        content: String?,
        license: LicenseChoice,
        tags: List<TagClaim>,
        references: List<ReferenceClaim>,
        attachments: List<AttachmentClaim>,
        sensitive: Boolean,
        sensitiveReason: String?,
        pDirected: Double,
    ): Outcome<PreparedContentView> {
        pendingAfterPrepare?.let { listing = listOf(it) + listing }
        return Outcome.Success(PreparedContentView(preparedNode, emptyList()))
    }

    override suspend fun post(
        id: String,
        commentsFirst: Int,
        commentsAfter: String?,
        includePending: Boolean,
    ): Outcome<PostDetail?> = Outcome.Success(details[id])

    /** Comment ids that resolve to nothing (`CommentNotFound`); every other comment answers its parent. */
    val missingComments: MutableSet<String> = mutableSetOf()

    override suspend fun commentAnswers(commentId: String): Outcome<String?> =
        if (commentId in missingComments) Outcome.Success(null) else super.commentAnswers(commentId)

    /** A comment as its edit reads it on open: the one a scripted post's thread holds. */
    override suspend fun commentForEdit(id: String): Outcome<CommentForEdit?> = Outcome.Success(
        details.values.flatMap { it.comments.items }.firstOrNull { it.id == id }
            ?.let { CommentForEdit(it, SelfMarkView(sensitive = false, reason = null)) },
    )

    /** The post's own sensitive mark, as the post edit reads it on open: none, unless a test scripts one. */
    override suspend fun postSelfMark(id: String): Outcome<SelfMarkView?> = Outcome.Success(null)

    /**
     * The thread, read on its own — what the comments sheet asks for on
     * either surface it stands over. Scripted from the same [details]
     * the post read serves, so a test scripts one post and gets both.
     */
    override suspend fun comments(
        postId: String,
        first: Int,
        after: String?,
        includePending: Boolean,
    ): Outcome<CommentPage?> = Outcome.Success(
        details[postId]?.let { CommentPage(it.comments, total = it.comments.items.size) },
    )
}

/** Scriptable profile surface: the viewer's own, others by handle,
 * and the chronicle rows. prepareProfileUpdate applies the edit and
 * returns no writes — the signer completes trivially, which is the
 * point: navigation tests exercise the flow, not the crypto. */
class ScriptedProfileRepository : ThrowingProfileRepository() {
    var profile: ProfileView? = null
    var others: MutableMap<String, ProfileView> = mutableMapOf()
    var records: List<RecordRow> = emptyList()
    val updates = mutableListOf<Triple<String, String?, String?>>()

    /** The header's figures, by actor id; an unscripted one draws no figures (and so no door). */
    var figures: MutableMap<String, ProfileFigures> = mutableMapOf()

    /** The opinions page's sets, by actor id and direction; unscripted reads empty. */
    var opinions: MutableMap<Pair<String, OpinionDirection>, List<HeldOpinion>> = mutableMapOf()

    override suspend fun figures(actorId: String): Outcome<ProfileFigures> =
        figures[actorId]?.let { Outcome.Success(it) } ?: super.figures(actorId)

    override suspend fun opinions(actorId: String, direction: OpinionDirection): Outcome<List<HeldOpinion>> =
        Outcome.Success(opinions[actorId to direction].orEmpty())

    override suspend fun myProfile(): Outcome<ProfileView?> = Outcome.Success(profile)

    override suspend fun profileByHandle(handle: String): Outcome<ProfileView?> =
        Outcome.Success(others[handle] ?: profile?.takeIf { it.handle == handle })

    override suspend fun chronicle(
        authorId: String,
        first: Int,
        after: String?,
    ): Outcome<Page<RecordRow>> = Outcome.Success(Page(records, endCursor = null, hasNextPage = false))

    /** The posts view's cards, by author id; unscripted reads empty. */
    var posts: MutableMap<String, List<PostView>> = mutableMapOf()

    /** The comments view's cards, by author id; unscripted reads empty. */
    var comments: MutableMap<String, List<ProfileComment>> = mutableMapOf()

    override suspend fun profilePosts(authorId: String, after: String?): Outcome<Page<PostView>> =
        Outcome.Success(Page(posts[authorId].orEmpty(), endCursor = null, hasNextPage = false))

    override suspend fun profileComments(authorId: String, after: String?): Outcome<Page<ProfileComment>> =
        Outcome.Success(Page(comments[authorId].orEmpty(), endCursor = null, hasNextPage = false))

    override suspend fun prepareProfileUpdate(
        displayName: String,
        bio: String?,
        websiteUrl: String?,
        avatar: MediaFieldUpdate,
    ): Outcome<List<PreparedWriteView>> {
        updates += Triple(displayName, bio, websiteUrl)
        profile = profile?.copy(
            displayName = testModeratedField(displayName),
            bio = testModeratedField(bio),
            websiteUrl = testModeratedField(websiteUrl),
            // A signed edit is a NEW profile version, served at once and
            // dated by its signature.
            updatedAt = profile?.updatedAt?.plusSeconds(1) ?: Instant.EPOCH.plusSeconds(1),
        )
        return Outcome.Success(emptyList())
    }
}

/** Sessions enough for the Settings destination to render and sign out. */
class ScriptedSessionRepository : ThrowingSessionRepository() {
    override suspend fun revokeSession(id: String?): Outcome<Unit> = Outcome.Success(Unit)
}

/**
 * The Settings read, derived from the scripted account so a test that
 * sets a profile gets a page that agrees with it; the rest is scriptable.
 */
class ScriptedSettingsRepository(private val accounts: ScriptedAccountRepository) : ThrowingSettingsRepository() {
    var email: String = "sol@solferreira.art"
    var actorPubkey: String? = "cGs="
    var keyBackupCreatedAt: Instant? = null
    var pending: PendingEmailChange? = null
    var defaultLicense: LicenseChoice? = null
    var linkCheck: Outcome<EmailChangeLinkCheck?> = Outcome.Success(null)
    var confirm: Outcome<AccountEmail> = Outcome.Success(AccountEmail(email, null))
    val confirmedTokens = mutableListOf<String>()
    var sessions: List<SessionInfo> =
        listOf(SessionInfo("s1", "Pixel 6", Instant.EPOCH, null, isCurrent = true))

    override suspend fun settingsAccount(): Outcome<SettingsAccount?> {
        val profile = accounts.profile ?: return Outcome.Success(null)
        return Outcome.Success(
            SettingsAccount(
                id = profile.id,
                handle = profile.handle,
                email = email,
                emailVerified = profile.accountState == AccountState.MEMBER,
                accountState = profile.accountState,
                actorPubkey = actorPubkey,
                passwordChangedAt = Instant.EPOCH,
                keyBackupCreatedAt = keyBackupCreatedAt,
                pendingEmailChange = pending,
                defaultLicense = defaultLicense,
                sessions = sessions,
            ),
        )
    }

    override suspend fun defaultLicense(): Outcome<LicenseChoice?> = Outcome.Success(defaultLicense)

    override suspend fun setDefaultLicense(license: LicenseChoice?): Outcome<LicenseChoice?> {
        defaultLicense = license
        return Outcome.Success(license)
    }

    /** What each save of `Always unveil` answers; a test may hold it open. */
    var unveilSave: suspend (Boolean) -> Outcome<Int?> = { on -> Outcome.Success(if (on) 0 else null) }
    val unveilSaves = mutableListOf<Boolean>()

    override suspend fun setAlwaysUnveil(on: Boolean): Outcome<Int?> {
        unveilSaves += on
        return unveilSave(on)
    }

    override suspend fun confirmEmailChange(code: String): Outcome<AccountEmail> {
        confirmedTokens += code
        return confirm
    }

    override suspend fun emailChangeLinkCheck(token: String): Outcome<EmailChangeLinkCheck?> = linkCheck
}

/**
 * Scriptable intro state. Seen by default, so a test that does not
 * script it never meets the intro over its feed.
 */
class ScriptedIntroRepository : IntroRepository {
    var account: IntroAccount? = IntroAccount(hasSeen = true, inviter = null)
    var marks: Int = 0

    override suspend fun introAccount(): Outcome<IntroAccount?> = Outcome.Success(account)

    override suspend fun markIntroSeen(): Outcome<Unit> {
        marks += 1
        account = account?.copy(hasSeen = true)
        return Outcome.Success(Unit)
    }
}

/** Scriptable applicant state: tests set the me-driven status. */
class ScriptedOnboardingRepository : ThrowingOnboardingRepository() {
    var status: ApplicationStatus = ApplicationStatus(AccountState.APPLICANT, null, null, null)
    val attachedKeys = mutableListOf<String>()
    var inviteCheck: Outcome<InviteCheck?> = Outcome.Success(null)
    val checkedInviteIds = mutableListOf<String>()

    /** The verification link's answer; every token sent is kept, in order. */
    var verifyOutcome: Outcome<Unit> = Outcome.Success(Unit)
    val verifiedTokens = mutableListOf<String>()

    override suspend fun applicationStatus(): Outcome<ApplicationStatus> = Outcome.Success(status)

    override suspend fun verifyEmail(verificationToken: String): Outcome<Unit> {
        verifiedTokens += verificationToken
        return verifyOutcome
    }

    override suspend fun checkInviteLink(id: String): Outcome<InviteCheck?> {
        checkedInviteIds += id
        return inviteCheck
    }

    override suspend fun attachActorKey(actorPubkeyBase64: String, realizationAddress: String): Outcome<Unit> {
        attachedKeys += actorPubkeyBase64
        return Outcome.Success(Unit)
    }
}

/**
 * Every screen that renders content renders stance controls with it, so
 * the nav graph needs a stance read side that answers rather than
 * throws. It reports an unauthored bundle by default: the control shows,
 * and nothing about it is scripted unless a test asks.
 *
 * The staging leg goes through the real [WriteRepository], exactly as
 * the production repository does, so a test that commits a stance runs
 * the whole signing chain rather than a shortcut around it.
 */
class ScriptedStanceRepository(private val writes: WriteRepository) : ThrowingStanceRepository() {
    var net = StancePair.Origin
    var raw: StancePair? = null
    var records = 0
    var severed = false

    override suspend fun prepareStance(
        target: StanceTarget,
        pick: StancePair,
    ): Outcome<List<PreparedWriteView>> = when (target) {
        is StanceTarget.Node -> writes.prepareStance(target.id, pick.pDirected, pick.pInterest)
        is StanceTarget.Topic -> writes.prepareTopicStance(target.name, pick.pDirected, pick.pInterest)
    }

    override suspend fun standing(target: StanceTarget, includePending: Boolean): Outcome<StanceStanding> =
        Outcome.Success(
            StanceStanding(target, net, raw ?: net, records, includePending = includePending, severed = severed),
        )

    override suspend fun projection(
        target: StanceTarget,
        pick: StancePair,
        includePending: Boolean,
    ): Outcome<StanceProjection> = Outcome.Success(
        StanceProjection(
            pick = pick,
            net = pick,
            inertDirected = pick.pDirected == 0.0,
            inertInterest = pick.pInterest == 0.0,
            severance = pick == StancePair.Origin,
        ),
    )

    override suspend fun severanceQuote(target: StanceTarget, includePending: Boolean): Outcome<SeveranceQuote> =
        Outcome.Success(
            SeveranceQuote(
                target = target,
                standing = net,
                raw = raw ?: net,
                records = records,
                alreadySevered = records == 0 || severed,
                bundleRecords = records,
            ),
        )
}

/**
 * A topic surface enough for the nav graph to render: an empty topic
 * (no content, unfollowed) unless a test scripts otherwise. The follow
 * leg goes through the real [WriteRepository], the same as
 * [ScriptedStanceRepository], so a test that commits a follow runs the
 * whole signing chain.
 */
class ScriptedTopicRepository(private val writes: WriteRepository) : ThrowingTopicRepository() {
    var hashtags: MutableMap<String, HashtagView> = mutableMapOf()
    var content: MutableMap<String, List<TaggedContentView>> = mutableMapOf()

    override suspend fun hashtag(name: String): Outcome<HashtagView?> =
        Outcome.Success(hashtags[name] ?: HashtagView(id = "hashtag-$name", name = testModeratedField(name)))

    override suspend fun taggedContent(
        name: String,
        limit: Int?,
        includePending: Boolean,
    ): Outcome<List<TaggedContentView>> = Outcome.Success(content[name].orEmpty())

    override suspend fun prepareTag(
        target: String,
        name: String,
        pDirected: Double,
        pInterest: Double,
    ): Outcome<List<PreparedWriteView>> = Outcome.Success(
        faithful(writes).stageFaithful(
            Expectation(listOf(tagClaim(node(testGraphId(target)), name, pDirected, pInterest))),
        ),
    )
}

/** The bound write repository, as the faithful prepare it is in this suite. */
private fun faithful(writes: WriteRepository): SealingWriteRepository = writes as SealingWriteRepository

/**
 * Scriptable reference surface: what the finder offers, and staged
 * citations that complete trivially. A withdrawal's batch length is
 * scriptable, since quoting that count is the gesture's whole point
 * (D11).
 */
class ScriptedReferenceRepository(private val writes: WriteRepository) : ThrowingReferenceRepository() {
    var candidates: MutableMap<String, List<ReferenceCandidateView>> = mutableMapOf()
    var withdrawalRecords = 1

    override suspend fun referenceCandidates(
        query: String,
        limit: Int?,
        kinds: Set<FeedKind>,
    ): Outcome<List<ReferenceCandidateView>> = Outcome.Success(candidates[query].orEmpty())

    override suspend fun prepareReference(
        artifact: String,
        target: String,
        relevance: Double,
        support: Double,
    ): Outcome<List<PreparedWriteView>> = Outcome.Success(
        faithful(writes).stageFaithful(
            Expectation(listOf(referenceClaim(node(testGraphId(artifact)), testGraphId(target), relevance, support))),
        ),
    )

    override suspend fun prepareReferenceWithdrawal(
        artifact: String,
        target: String,
    ): Outcome<List<PreparedWriteView>> {
        val staged = mutableListOf<PreparedWriteView>()
        repeat(withdrawalRecords) {
            when (val outcome = writes.prepareStance(target, 0.0, 0.0)) {
                is Outcome.Success -> staged += outcome.value
                else -> return outcome
            }
        }
        return Outcome.Success(staged)
    }
}

/**
 * The upload verb, scripted: one asset in, one id out. Nothing in the
 * navigation suite drives a real picker, so the interesting scripting
 * lives in the wizard's own ViewModel tests.
 */
class ScriptedMediaRepository : ThrowingMediaRepository() {
    var outcome: Outcome<MediaAssetView> = Outcome.Success(
        MediaAssetView("m1", "https://media/m1", null, FieldStatus.NORMAL, 1f),
    )

    override suspend fun uploadMedia(
        picture: ProcessedPicture,
    ): Outcome<MediaAssetView> = outcome
}

/**
 * The ranked feed over the scripted listing, so every test that scripts
 * `content.listing` scripts the feed too: the listing's order is the pod's
 * RANKED order and its NEWEST order alike, a landed post is an entry, and a
 * pending one is a settling row woven at its own place. A window hydrates
 * from the listing as it stands when asked.
 */
class ListingFeedRepository(private val content: ScriptedContentRepository) : FeedRepository {
    override suspend fun ranking(viewer: String, args: FeedRankArgs): Outcome<FeedRanking?> {
        val listing = content.listing
        val landed = listing.filterNot { it.landing.isPending }
        return Outcome.Success(
            FeedRanking(
                asOfEpoch = 1,
                entries = landed.mapIndexed { i, post -> RankedEntry(post.id, FeedKind.POST, 1.0, null, i) },
                settling = listing.withIndex()
                    .filter { it.value.landing.isPending }
                    .map { (at, post) -> SettlingRow(post.id, FeedKind.POST, null, at, at) },
            ),
        )
    }

    override suspend fun window(ids: List<String>): Outcome<List<PostView>> {
        val byId = content.listing.associateBy { it.id }
        return Outcome.Success(ids.mapNotNull { byId[it] })
    }

    // The scripted listing carries posts only.
    override suspend fun cards(ids: List<String>): Outcome<List<FeedCard>> = Outcome.Success(emptyList())
}

/** The wizard's local draft, in memory (the shared fixture, under the name the app tests use). */
class FakeComposeDraftStore : InMemoryComposeDraftStore()

@Module
@TestInstallIn(
    components = [SingletonComponent::class],
    replaces = [NetworkBindsModule::class],
)
object FakeBindingsModule {

    @Provides
    @Singleton
    fun fakeTokenStore(): FakeTokenStore = FakeTokenStore()

    @Provides
    fun tokenStore(fake: FakeTokenStore): TokenStore = fake

    @Provides
    @Singleton
    fun fakeIdentityStore(): FakeIdentityStore = FakeIdentityStore()

    @Provides
    fun identityStore(fake: FakeIdentityStore): IdentityStore = fake

    @Provides
    @Singleton
    fun fakeLockCustodyStore(): FakeLockCustodyStore = FakeLockCustodyStore()

    @Provides
    fun lockCustodyStore(fake: FakeLockCustodyStore): LockCustodyStore = fake

    @Provides
    @Singleton
    fun fakeDeviceLockRepository(): FakeDeviceLockRepository = FakeDeviceLockRepository()

    @Provides
    fun deviceLockRepository(fake: FakeDeviceLockRepository): DeviceLockRepository = fake

    @Provides
    @Singleton
    fun fakeStorageHealth(): FakeStorageHealth = FakeStorageHealth()

    @Provides
    fun storageHealth(fake: FakeStorageHealth): StorageHealth = fake

    @Provides
    @Singleton
    fun scriptedAccountRepository(): ScriptedAccountRepository = ScriptedAccountRepository()

    @Provides
    fun accountRepository(fake: ScriptedAccountRepository): AccountRepository = fake

    @Provides
    @Singleton
    fun scriptedOnboardingRepository(): ScriptedOnboardingRepository = ScriptedOnboardingRepository()

    @Provides
    fun onboardingRepository(fake: ScriptedOnboardingRepository): OnboardingRepository = fake

    @Provides
    @Singleton
    fun scriptedIntroRepository(): ScriptedIntroRepository = ScriptedIntroRepository()

    @Provides
    fun introRepository(fake: ScriptedIntroRepository): IntroRepository = fake

    @Provides
    @Singleton
    fun sessionRepository(): SessionRepository = ScriptedSessionRepository()

    /**
     * The actor the sealing write repository signs as. A test that wants
     * a write to land seeds the identity store from this same key, so
     * the device's signature and the host's expectation agree.
     */
    @Provides
    @Singleton
    fun signingActor(): ActorKey = ActorKey.generate()

    @Provides
    @Singleton
    fun writeRepository(actor: ActorKey): WriteRepository = SealingWriteRepository(actor)

    @Provides
    @Singleton
    fun scriptedContentRepository(): ScriptedContentRepository = ScriptedContentRepository()

    @Provides
    fun contentRepository(fake: ScriptedContentRepository): ContentRepository = fake

    @Provides
    @Singleton
    fun scriptedProfileRepository(): ScriptedProfileRepository = ScriptedProfileRepository()

    @Provides
    fun profileRepository(fake: ScriptedProfileRepository): ProfileRepository = fake

    @Provides
    @Singleton
    fun scriptedStanceRepository(writes: WriteRepository): ScriptedStanceRepository =
        ScriptedStanceRepository(writes)

    @Provides
    fun stanceRepository(fake: ScriptedStanceRepository): StanceRepository = fake

    @Provides
    @Singleton
    fun fakeBorrowedStanceRepository(): FakeBorrowedStanceRepository = FakeBorrowedStanceRepository()

    @Provides
    fun borrowedStanceRepository(fake: FakeBorrowedStanceRepository): BorrowedStanceRepository = fake

    @Provides
    @Singleton
    fun scriptedTopicRepository(writes: WriteRepository): ScriptedTopicRepository =
        ScriptedTopicRepository(writes)

    @Provides
    fun topicRepository(fake: ScriptedTopicRepository): TopicRepository = fake

    @Provides
    @Singleton
    fun scriptedReferenceRepository(writes: WriteRepository): ScriptedReferenceRepository =
        ScriptedReferenceRepository(writes)

    @Provides
    fun referenceRepository(fake: ScriptedReferenceRepository): ReferenceRepository = fake

    @Provides
    @Singleton
    fun scriptedMediaRepository(): ScriptedMediaRepository = ScriptedMediaRepository()

    @Provides
    fun mediaRepository(fake: ScriptedMediaRepository): MediaRepository = fake

    @Provides
    @Singleton
    fun fakeComposeDraftStore(): FakeComposeDraftStore = FakeComposeDraftStore()

    @Provides
    fun composeDraftStore(fake: FakeComposeDraftStore): ComposeDraftStore = fake

    @Provides
    @Singleton
    fun fakeSealedDraftStore(drafts: FakeComposeDraftStore): InMemorySealedDraftStore =
        InMemorySealedDraftStore(drafts)

    @Provides
    fun sealedDraftStore(fake: InMemorySealedDraftStore): SealedDraftStore = fake

    @Provides
    @Singleton
    fun scriptedSettingsRepository(accounts: ScriptedAccountRepository): ScriptedSettingsRepository =
        ScriptedSettingsRepository(accounts)

    @Provides
    fun settingsRepository(fake: ScriptedSettingsRepository): SettingsRepository = fake

    @Provides
    @Singleton
    fun fakeDevicePreferences(): FakeDevicePreferences = FakeDevicePreferences()

    @Provides
    fun devicePreferences(fake: FakeDevicePreferences): DevicePreferences = fake

    @Provides
    @Singleton
    fun fakeDeviceData(
        tokens: FakeTokenStore,
        identity: FakeIdentityStore,
        preferences: FakeDevicePreferences,
    ): FakeDeviceData = FakeDeviceData(tokens, identity, preferences)

    @Provides
    fun deviceData(fake: FakeDeviceData): DeviceData = fake

    // Seeing answers success: the navigation tests render the feed signed
    // in, and the seen tracker writes behind every screenful.
    @Provides
    @Singleton
    fun recordingViewHistoryRepository(): RecordingViewHistoryRepository = RecordingViewHistoryRepository()

    @Provides
    fun viewHistoryRepository(fake: RecordingViewHistoryRepository): ViewHistoryRepository = fake

    // A report answers sent: the navigation tests that reach a menu's
    // Report row read the confirm's aftermath, not the mail.
    @Provides
    @Singleton
    fun recordingReportRepository(): RecordingReportRepository = RecordingReportRepository()

    @Provides
    fun reportRepository(fake: RecordingReportRepository): ReportRepository = fake

    // A removal is taken unless a test scripts otherwise.
    @Provides
    @Singleton
    fun scriptedRemovalRepository(): ScriptedRemovalRepository = ScriptedRemovalRepository()

    @Provides
    fun removalRepository(fake: ScriptedRemovalRepository): RemovalRepository = fake

    // Saving answers kept, and the Saved list reads empty unless a test
    // scripts a page.
    @Provides
    @Singleton
    fun recordingSavedRepository(): RecordingSavedRepository = RecordingSavedRepository()

    @Provides
    fun savedRepository(fake: RecordingSavedRepository): SavedRepository = fake

    // Invites reads an empty queue and no links unless a test scripts them;
    // an approval stages its vouch through the sealing write repository.
    @Provides
    @Singleton
    fun scriptedInvitesRepository(writes: WriteRepository): ScriptedInvitesRepository =
        ScriptedInvitesRepository(writes as? SealingWriteRepository)

    @Provides
    fun invitesRepository(fake: ScriptedInvitesRepository): InvitesRepository = fake

    // History reads empty unless a test scripts a page.
    @Provides
    @Singleton
    fun scriptedHistoryRepository(): ScriptedHistoryRepository = ScriptedHistoryRepository()

    @Provides
    fun historyRepository(fake: ScriptedHistoryRepository): HistoryRepository = fake

    // Explore: every search reads empty, no topic is held, and the device
    // keeps recents and filters in memory, unless a test scripts them.
    @Provides
    @Singleton
    fun scriptedSearchRepository(): ScriptedSearchRepository = ScriptedSearchRepository()

    @Provides
    fun searchRepository(fake: ScriptedSearchRepository): SearchRepository = fake

    @Provides
    @Singleton
    fun scriptedHeldTopicsRepository(): ScriptedHeldTopicsRepository = ScriptedHeldTopicsRepository()

    @Provides
    fun heldTopicsRepository(fake: ScriptedHeldTopicsRepository): HeldTopicsRepository = fake

    @Provides
    @Singleton
    fun fakeExploreDeviceStore(): FakeExploreDeviceStore = FakeExploreDeviceStore()

    @Provides
    fun exploreDeviceStore(fake: FakeExploreDeviceStore): ExploreDeviceStore = fake

    // The notification list reads empty and the bell quiet unless a test
    // scripts them.
    @Provides
    @Singleton
    fun recordingNotificationsRepository(): RecordingNotificationsRepository = RecordingNotificationsRepository()

    @Provides
    fun notificationsRepository(fake: RecordingNotificationsRepository): NotificationsRepository = fake

    // Hiding answers hidden, and the hidden set reads empty unless a test
    // scripts one.
    @Provides
    @Singleton
    fun recordingHiddenRepository(): RecordingHiddenRepository = RecordingHiddenRepository()

    @Provides
    fun hiddenRepository(fake: RecordingHiddenRepository): HiddenRepository = fake

    // The seen record's sync reads an empty server list by default, and
    // the record itself rests in memory for the test process.
    @Provides
    @Singleton
    fun scriptedSeenHistory(): ScriptedSeenHistory = ScriptedSeenHistory()

    @Provides
    fun seenHistorySource(fake: ScriptedSeenHistory): SeenHistorySource = fake

    @Provides
    @Singleton
    fun fakeSeenRecordStore(): FakeSeenRecordStore = FakeSeenRecordStore()

    @Provides
    fun seenRecordStore(fake: FakeSeenRecordStore): SeenRecordStore = fake

    // The ranked feed reads the same scripted listing the tests already set.
    @Provides
    @Singleton
    fun listingFeedRepository(content: ScriptedContentRepository): ListingFeedRepository =
        ListingFeedRepository(content)

    @Provides
    fun feedRepository(fake: ListingFeedRepository): FeedRepository = fake

    @Provides
    @Singleton
    fun fakeTraceRepository(): FakeTraceRepository = FakeTraceRepository()

    @Provides
    fun traceRepository(fake: FakeTraceRepository): TraceRepository = fake

    @Provides
    @Singleton
    fun inMemoryReaderDefaultStore(): InMemoryReaderDefaultStore = InMemoryReaderDefaultStore()

    @Provides
    fun readerDefaultStore(fake: InMemoryReaderDefaultStore): ReaderDefaultStore = fake

    @Provides
    @Singleton
    fun inMemoryAccountFreezeStore(): InMemoryAccountFreezeStore = InMemoryAccountFreezeStore()

    @Provides
    fun accountFreezeStore(fake: InMemoryAccountFreezeStore): AccountFreezeStore = fake

    @Provides
    @Singleton
    fun inMemoryCommittedFilterStore(): InMemoryCommittedFilterStore = InMemoryCommittedFilterStore()

    @Provides
    fun committedFilterStore(fake: InMemoryCommittedFilterStore): CommittedFilterStore = fake

    @Provides
    @Singleton
    fun inMemoryKeptPickStore(): InMemoryKeptPickStore = InMemoryKeptPickStore()

    @Provides
    fun keptPickStore(fake: InMemoryKeptPickStore): KeptPickStore = fake

    @Provides
    @Singleton
    fun inMemoryDidntSignStore(): InMemoryDidntSignStore = InMemoryDidntSignStore()

    @Provides
    fun didntSignStore(fake: InMemoryDidntSignStore): DidntSignStore = fake

    @Provides
    @Singleton
    fun scriptedViewerStagedWrites(): ScriptedViewerStagedWrites = ScriptedViewerStagedWrites()

    @Provides
    fun viewerStagedWritesRepository(fake: ScriptedViewerStagedWrites): ViewerStagedWritesRepository = fake

    @Provides
    @Singleton
    fun scriptedKeptPreviewRepository(): ScriptedKeptPreviewRepository = ScriptedKeptPreviewRepository()

    @Provides
    fun keptPreviewRepository(fake: ScriptedKeptPreviewRepository): KeptPreviewRepository = fake

    // Nothing cites anything, by default: a Cited by sheet opened in a nav
    // test reads its empty line, and no read leaves the JVM.
    @Provides
    fun citedByRepository(): CitedByRepository = object : CitedByRepository {
        override suspend fun citedBy(nodeId: String) = Outcome.Success(emptyList<CitingArtifact<CitingView>>())
    }

    // Nobody holds an opinion on anything, by default: an opinions sheet
    // opened in a nav test reads its empty line.
    @Provides
    fun nodeOpinionsRepository(): NodeOpinionsRepository = object : NodeOpinionsRepository {
        override suspend fun opinionsOn(nodeId: String) = Outcome.Success(emptyList<HeldOpinion>())
    }

    // A member with nothing standing, by default: no band, and the row opens
    // the request screen. Tests script the grace or the applicant's path.
    @Provides
    @Singleton
    fun scriptedAccountDeletionRepository(): ScriptedAccountDeletionRepository = ScriptedAccountDeletionRepository()

    @Provides
    fun accountDeletionRepository(fake: ScriptedAccountDeletionRepository): AccountDeletionRepository = fake

    // An empty registry by default: no feed announces a newer version unless
    // a test scripts one.
    @Provides
    @Singleton
    fun scriptedReleaseRegistry(): ScriptedReleaseRegistry = ScriptedReleaseRegistry()

    @Provides
    fun releaseRegistry(fake: ScriptedReleaseRegistry): ReleaseRegistry = fake

    @Provides
    @Singleton
    fun scriptedLegalDocumentRepository(): ScriptedLegalDocumentRepository = ScriptedLegalDocumentRepository()

    @Provides
    fun legalDocumentRepository(fake: ScriptedLegalDocumentRepository): LegalDocumentRepository = fake

    @Provides
    @Singleton
    fun inMemoryAnnouncedReleaseStore(): InMemoryAnnouncedReleaseStore = InMemoryAnnouncedReleaseStore()

    @Provides
    fun announcedReleaseStore(fake: InMemoryAnnouncedReleaseStore): AnnouncedReleaseStore = fake
}
