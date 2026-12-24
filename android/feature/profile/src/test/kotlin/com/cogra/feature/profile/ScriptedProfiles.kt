package com.cogra.feature.profile

import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileView
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.testProfile
import kotlinx.coroutines.CompletableDeferred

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

    /** The profile's read hangs until the test lets it through. */
    var mineGate: CompletableDeferred<Unit>? = null

    override suspend fun myProfile(): Outcome<ProfileView?> {
        mineGate?.await()
        return mine
    }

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
