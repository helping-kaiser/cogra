package com.cogra.feature.profile

import com.cogra.domain.MediaAssetView
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileView
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

/**
 * The reader's own profile, scripted: what it reads as, what a prepared change
 * answers, and what was last sent. [onPrepared] hears every staged batch.
 */
class ScriptedProfiles(
    private val sealer: SealingWriteRepository,
    profile: ProfileView =
        testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "Old bio"),
    private val onPrepared: (List<PreparedWriteView>) -> Unit = {},
) : ThrowingProfileRepository() {
    var mine: Outcome<ProfileView?> = Outcome.Success(profile)
    var prepareOutcome: Outcome<List<PreparedWriteView>>? = null
    var lastUpdate: Triple<String, String?, String?>? = null
    var lastAvatar: MediaFieldUpdate? = null
    var prepareCalls = 0

    override suspend fun myProfile(): Outcome<ProfileView?> = mine

    /** Where the last change stands, one answer per read; empty means landed. */
    val standings = ArrayDeque<Outcome<Boolean?>>()
    var standingReads = 0

    override suspend fun myProfileLanded(): Outcome<Boolean?> {
        standingReads += 1
        return standings.removeFirstOrNull() ?: Outcome.Success(true)
    }

    /** The prepare hangs until the test lets it through: a change still signing. */
    var prepareGate: CompletableDeferred<Unit>? = null

    override suspend fun prepareProfileUpdate(
        displayName: String,
        bio: String?,
        websiteUrl: String?,
        avatar: MediaFieldUpdate,
    ): Outcome<List<PreparedWriteView>> {
        prepareCalls += 1
        prepareGate?.await()
        lastUpdate = Triple(displayName, bio, websiteUrl)
        lastAvatar = avatar
        val outcome = prepareOutcome ?: Outcome.Success(
            sealer.stageFaithful(
                faithfulProfileUpdate(TEST_PROFILE_ID, SentProfile(displayName, bio, websiteUrl, avatar)),
            ),
        )
        if (outcome is Outcome.Success) onPrepared(outcome.value)
        return outcome
    }
}

/** The upload half of the avatar path, scripted per test. */
class ScriptedMedia : ThrowingMediaRepository() {
    var outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))
    var calls = 0

    /** The upload hangs until the test lets it through. */
    var gate: CompletableDeferred<Unit>? = null

    /** How many held uploads were aborted: their coroutine cancelled, as Apollo hears it. */
    var aborted = 0

    /** An aborted upload answers all the same: the answer that was already on its way. */
    var answersLate = false

    override suspend fun uploadMedia(
        picture: ProcessedPicture,
    ): Outcome<MediaAssetView> {
        calls += 1
        val held = gate ?: return outcome
        val answer = outcome
        try {
            held.await()
        } catch (cancelled: CancellationException) {
            aborted += 1
            if (!answersLate) throw cancelled
            withContext(NonCancellable) { held.await() }
            return answer
        }
        return outcome
    }
}

/** The pipeline, scripted: null is "these bytes are not a picture". */
class ScriptedProcessor : ThrowingMediaProcessor() {
    var processed: ProcessedPicture? = ProcessedPicture(ByteArray(4), 100, 100)
    var lastCrop: CropSpec? = null

    /** The framing hangs until the test lets it through: a picture not framed yet. */
    var gate: CompletableDeferred<Unit>? = null

    override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? {
        lastCrop = crop
        gate?.await()
        return processed
    }
}
