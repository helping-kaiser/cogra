package com.cogra.domain.testing

import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

/** One upload at a time, scripted per test. */
class ScriptedMedia : ThrowingMediaRepository() {
    var outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))
    var calls = 0

    /** The upload hangs until the test lets it through. */
    var gate: CompletableDeferred<Unit>? = null

    /** How many held uploads were aborted: their coroutine cancelled, as Apollo hears it. */
    var aborted = 0

    /** An aborted upload answers all the same: the answer that was already on its way. */
    var answersLate = false

    override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> {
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
open class ScriptedProcessor : ThrowingMediaProcessor() {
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

/** The pipeline of a wizard that also asks a picture's shape: [ratio] answers, null for a file nothing decodes. */
class MeasuringProcessor : ScriptedProcessor() {
    var ratio: Float? = 1f

    override suspend fun aspectRatio(uri: String): Float? = ratio
}
