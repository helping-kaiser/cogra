// The module's Hilt wiring: the Apollo client (endpoint supplied by the
// app module via the qualifier), the encrypted DataStore layer, and the
// repository/store bindings for core:domain's interfaces.

package com.cogra.network.di

import android.content.Context
import android.os.SystemClock
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStoreFile
import com.apollographql.apollo.ApolloClient
import com.cogra.domain.compose.ComposeDraftStore
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.domain.compose.SealedDraftStore
import com.cogra.domain.deletion.AccountDeletionRepository
import com.cogra.domain.feed.CommittedFilterStore
import com.cogra.domain.feed.FeedRepository
import com.cogra.domain.feed.ReaderDefaultStore
import com.cogra.domain.freeze.AccountFreezeStore
import com.cogra.domain.history.SeenHistorySource
import com.cogra.domain.history.SeenRecordStore
import com.cogra.domain.history.HistoryRepository
import com.cogra.domain.history.ViewHistoryRepository
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.BorrowedStanceRepository
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.OnboardingRepository
import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.repo.StanceRepository
import com.cogra.domain.repo.ReferenceRepository
import com.cogra.domain.references.CitedByRepository
import com.cogra.domain.stance.NodeOpinionsRepository
import com.cogra.domain.repo.TopicRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.release.AnnouncedReleaseStore
import com.cogra.domain.release.ReleaseRegistry
import com.cogra.domain.removal.RemovalRepository
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.KeptPreviewRepository
import com.cogra.domain.report.ReportRepository
import com.cogra.domain.hidden.HiddenRepository
import com.cogra.domain.invites.InvitesRepository
import com.cogra.domain.notifications.NotificationsRepository
import com.cogra.domain.saved.SavedRepository
import com.cogra.domain.score.TraceRepository
import com.cogra.domain.search.ExploreDeviceStore
import com.cogra.domain.search.SearchRepository
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.intro.IntroRepository
import com.cogra.domain.signing.CarriedLandingGate
import com.cogra.domain.store.DeviceData
import com.cogra.domain.store.DevicePreferences
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.StorageHealth
import com.cogra.domain.store.TokenStore
import com.cogra.domain.topics.HeldTopicsRepository
import com.cogra.network.RequestBound
import com.cogra.network.auth.AccountFreezeInterceptor
import com.cogra.network.auth.BearerInterceptor
import com.cogra.network.requestBound
import com.cogra.network.auth.ElapsedClock
import com.cogra.network.auth.FreezeHearing
import com.cogra.network.auth.SessionGate
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.AccountDeletionRepositoryImpl
import com.cogra.network.repo.AccountRepositoryImpl
import com.cogra.network.repo.BorrowedStanceRepositoryImpl
import com.cogra.network.repo.ContentRepositoryImpl
import com.cogra.network.repo.DeviceLockRepositoryImpl
import com.cogra.network.repo.LegalDocumentRepositoryImpl
import com.cogra.network.repo.MediaRepositoryImpl
import com.cogra.network.repo.PartUploader
import com.cogra.network.repo.ProfileRepositoryImpl
import com.cogra.network.repo.OnboardingRepositoryImpl
import com.cogra.network.repo.SessionRepositoryImpl
import com.cogra.network.repo.SettingsRepositoryImpl
import com.cogra.network.repo.IntroRepositoryImpl
import com.cogra.network.repo.StanceRepositoryImpl
import com.cogra.network.repo.ReferenceRepositoryImpl
import com.cogra.network.repo.CitedByRepositoryImpl
import com.cogra.network.repo.NodeOpinionsRepositoryImpl
import com.cogra.network.repo.ReleaseRegistryImpl
import com.cogra.network.repo.RemovalRepositoryImpl
import com.cogra.network.repo.KeptPreviewRepositoryImpl
import com.cogra.network.repo.ReportRepositoryImpl
import com.cogra.network.repo.HiddenRepositoryImpl
import com.cogra.network.repo.InvitesRepositoryImpl
import com.cogra.network.repo.NotificationsRepositoryImpl
import com.cogra.network.repo.HeldTopicsRepositoryImpl
import com.cogra.network.repo.SavedRepositoryImpl
import com.cogra.network.repo.SearchRepositoryImpl
import com.cogra.network.repo.TopicRepositoryImpl
import com.cogra.network.repo.HistoryRepositoryImpl
import com.cogra.network.repo.ViewHistoryRepositoryImpl
import com.cogra.network.repo.FeedRepositoryImpl
import com.cogra.network.repo.TraceRepositoryImpl
import com.cogra.network.store.AccountFreezeStoreImpl
import com.cogra.network.store.CommittedFilterStoreImpl
import com.cogra.network.store.KeptPickStoreImpl
import com.cogra.network.store.DidntSignStoreImpl
import com.cogra.network.store.ReaderDefaultStoreImpl
import com.cogra.network.store.ExploreDeviceStoreImpl
import com.cogra.network.store.SeenRecordStoreImpl
import com.cogra.network.repo.WriteRepositoryImpl
import com.cogra.network.repo.ViewerStagedWritesRepositoryImpl
import com.cogra.network.store.ComposeDraftStoreImpl
import com.cogra.network.store.SealedDraftStoreImpl
import com.cogra.network.store.DeviceDataImpl
import com.cogra.network.store.AnnouncedReleaseStoreImpl
import com.cogra.network.store.DevicePreferencesImpl
import com.cogra.network.store.EncryptedStore
import com.cogra.network.store.IdentityStoreImpl
import com.cogra.network.store.LockCustodyStoreImpl
import com.cogra.network.store.StorageHealthImpl
import com.cogra.network.store.StoreCipher
import com.cogra.network.store.TinkStoreCipher
import com.cogra.network.store.TokenStoreImpl
import com.cogra.network.store.secureDataStore
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Provider
import javax.inject.Qualifier
import javax.inject.Singleton

/** The GraphQL endpoint URL — provided by the app module (build config). */
@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class GraphqlEndpoint

@Module
@InstallIn(SingletonComponent::class)
internal object NetworkProvidesModule {

    /**
     * The refresh retry's clock: `elapsedRealtime` counts deep sleep and is
     * monotonic (SystemClock docs), so a device that dozes in the backoff
     * counts the doze and a changed wall clock moves nothing.
     */
    @Provides
    fun elapsedClock(): ElapsedClock = ElapsedClock(SystemClock::elapsedRealtime)

    /** The one request bound both HTTP paths take (RequestBound.kt). */
    @Provides
    fun requestBound(): RequestBound = RequestBound()

    @Provides
    @Singleton
    fun apolloClient(
        @GraphqlEndpoint endpoint: String,
        gate: SessionGate,
        bound: RequestBound,
        tokens: TokenStore,
        hearing: FreezeHearing,
    ): ApolloClient =
        ApolloClient.Builder()
            .serverUrl(endpoint)
            .requestBound(bound)
            .addHttpInterceptor(BearerInterceptor(gate))
            .addInterceptor(AccountFreezeInterceptor(tokens, hearing))
            .build()

    /**
     * The resumable upload's part sender.
     *
     * It takes the GraphQL endpoint because the part route is served by
     * the same app — a second origin setting could only ever disagree
     * with the first.
     */
    @Provides
    @Singleton
    fun partUploader(
        tokens: TokenStore,
        refresher: Provider<SessionRefresher>,
        @GraphqlEndpoint endpoint: String,
        bound: RequestBound,
        hearing: FreezeHearing,
    ): PartUploader = PartUploader(tokens, refresher, endpoint, bound, hearing = hearing)

    @Provides
    @Singleton
    fun dataStore(@ApplicationContext context: Context): DataStore<Preferences> =
        secureDataStore {
            context.preferencesDataStoreFile("cogra_secure")
        }

    @Provides
    @Singleton
    fun storeCipher(@ApplicationContext context: Context): StoreCipher = TinkStoreCipher(context)

    @Provides
    @Singleton
    fun encryptedStore(dataStore: DataStore<Preferences>, cipher: StoreCipher): EncryptedStore =
        EncryptedStore(dataStore, cipher)

    /**
     * THE CARRIED LANDING GATE (PR-89(iii)'s precondition seam, Carried.kt):
     * what the landing confirms before a carried batch signs. Ready until the
     * verified media move is wired in here.
     */
    @Provides
    fun carriedLandingGate(): CarriedLandingGate = CarriedLandingGate.AlwaysReady
}

// Public, not internal: test code replaces this module wholesale via
// @TestInstallIn, which needs to name the class.
@Module
@InstallIn(SingletonComponent::class)
abstract class NetworkBindsModule {

    @Binds
    abstract fun tokenStore(impl: TokenStoreImpl): TokenStore

    @Binds
    abstract fun identityStore(impl: IdentityStoreImpl): IdentityStore

    @Binds
    abstract fun lockCustodyStore(impl: LockCustodyStoreImpl): LockCustodyStore

    @Binds
    abstract fun deviceLockRepository(impl: DeviceLockRepositoryImpl): DeviceLockRepository

    @Binds
    abstract fun storageHealth(impl: StorageHealthImpl): StorageHealth

    @Binds
    abstract fun onboardingRepository(impl: OnboardingRepositoryImpl): OnboardingRepository

    @Binds
    abstract fun sessionRepository(impl: SessionRepositoryImpl): SessionRepository

    @Binds
    abstract fun writeRepository(impl: WriteRepositoryImpl): WriteRepository

    @Binds
    abstract fun accountRepository(impl: AccountRepositoryImpl): AccountRepository

    @Binds
    abstract fun contentRepository(impl: ContentRepositoryImpl): ContentRepository

    @Binds
    abstract fun profileRepository(impl: ProfileRepositoryImpl): ProfileRepository

    @Binds
    abstract fun stanceRepository(impl: StanceRepositoryImpl): StanceRepository

    @Binds
    abstract fun borrowedStanceRepository(impl: BorrowedStanceRepositoryImpl): BorrowedStanceRepository

    @Binds
    abstract fun topicRepository(impl: TopicRepositoryImpl): TopicRepository

    @Binds
    abstract fun referenceRepository(impl: ReferenceRepositoryImpl): ReferenceRepository

    @Binds
    abstract fun citedByRepository(impl: CitedByRepositoryImpl): CitedByRepository

    @Binds
    abstract fun nodeOpinionsRepository(impl: NodeOpinionsRepositoryImpl): NodeOpinionsRepository

    @Binds
    abstract fun mediaRepository(impl: MediaRepositoryImpl): MediaRepository

    @Binds
    abstract fun composeDraftStore(impl: ComposeDraftStoreImpl): ComposeDraftStore

    @Binds
    abstract fun sealedDraftStore(impl: SealedDraftStoreImpl): SealedDraftStore

    @Binds
    abstract fun settingsRepository(impl: SettingsRepositoryImpl): SettingsRepository

    @Binds
    abstract fun introRepository(impl: IntroRepositoryImpl): IntroRepository

    @Binds
    abstract fun devicePreferences(impl: DevicePreferencesImpl): DevicePreferences

    @Binds
    abstract fun deviceData(impl: DeviceDataImpl): DeviceData

    @Binds
    abstract fun viewHistoryRepository(impl: ViewHistoryRepositoryImpl): ViewHistoryRepository

    @Binds
    abstract fun seenHistorySource(impl: ViewHistoryRepositoryImpl): SeenHistorySource

    @Binds
    abstract fun historyRepository(impl: HistoryRepositoryImpl): HistoryRepository

    @Binds
    abstract fun reportRepository(impl: ReportRepositoryImpl): ReportRepository

    @Binds
    abstract fun removalRepository(impl: RemovalRepositoryImpl): RemovalRepository

    @Binds
    abstract fun savedRepository(impl: SavedRepositoryImpl): SavedRepository

    @Binds
    abstract fun invitesRepository(impl: InvitesRepositoryImpl): InvitesRepository

    @Binds
    abstract fun notificationsRepository(impl: NotificationsRepositoryImpl): NotificationsRepository

    @Binds
    abstract fun hiddenRepository(impl: HiddenRepositoryImpl): HiddenRepository

    @Binds
    abstract fun seenRecordStore(impl: SeenRecordStoreImpl): SeenRecordStore

    @Binds
    abstract fun feedRepository(impl: FeedRepositoryImpl): FeedRepository

    @Binds
    abstract fun traceRepository(impl: TraceRepositoryImpl): TraceRepository

    @Binds
    abstract fun readerDefaultStore(impl: ReaderDefaultStoreImpl): ReaderDefaultStore

    @Binds
    abstract fun accountFreezeStore(impl: AccountFreezeStoreImpl): AccountFreezeStore

    @Binds
    abstract fun committedFilterStore(impl: CommittedFilterStoreImpl): CommittedFilterStore

    @Binds
    abstract fun keptPickStore(impl: KeptPickStoreImpl): KeptPickStore

    @Binds
    abstract fun didntSignStore(impl: DidntSignStoreImpl): DidntSignStore

    @Binds
    abstract fun viewerStagedWritesRepository(impl: ViewerStagedWritesRepositoryImpl): ViewerStagedWritesRepository

    @Binds
    abstract fun keptPreviewRepository(impl: KeptPreviewRepositoryImpl): KeptPreviewRepository

    @Binds
    abstract fun accountDeletionRepository(impl: AccountDeletionRepositoryImpl): AccountDeletionRepository

    @Binds
    abstract fun releaseRegistry(impl: ReleaseRegistryImpl): ReleaseRegistry

    @Binds
    abstract fun legalDocumentRepository(impl: LegalDocumentRepositoryImpl): LegalDocumentRepository

    @Binds
    abstract fun announcedReleaseStore(impl: AnnouncedReleaseStoreImpl): AnnouncedReleaseStore

    @Binds
    abstract fun searchRepository(impl: SearchRepositoryImpl): SearchRepository

    @Binds
    abstract fun heldTopicsRepository(impl: HeldTopicsRepositoryImpl): HeldTopicsRepository

    @Binds
    abstract fun exploreDeviceStore(impl: ExploreDeviceStoreImpl): ExploreDeviceStore
}
