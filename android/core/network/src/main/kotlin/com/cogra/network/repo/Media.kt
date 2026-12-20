// The media surface over the real contract (api-spec.md `uploadMedia`;
// roadmap "Slice 2.5.1"): one asset per call, the binary riding the
// GraphQL multipart request.

package com.cogra.network.repo

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.DefaultUpload
import com.apollographql.apollo.api.Optional
import com.apollographql.apollo.exception.ApolloNetworkException
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.map
import com.cogra.domain.media.MediaDestination
import com.cogra.domain.media.MediaReadiness
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.PartFailure
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.media.ProcessedVideo
import com.cogra.domain.media.PublishedPlacement
import com.cogra.domain.media.RESUMABLE_THRESHOLD_BYTES
import com.cogra.domain.media.UploadEchoMismatchException
import com.cogra.domain.media.UploadProgress
import com.cogra.network.auth.AuthGuard
import com.cogra.network.fetch
import com.cogra.network.graphql.AbortMediaUploadMutation
import com.cogra.network.graphql.BeginMediaUploadMutation
import com.cogra.network.graphql.CompleteMediaUploadMutation
import com.cogra.network.graphql.MediaAttachmentQuery
import com.cogra.network.graphql.OwnPublishedPlacementQuery
import com.cogra.network.graphql.UploadMediaMutation
import com.cogra.network.graphql.type.MediaScale
import com.cogra.network.graphql.type.MediaUploadKind
import com.cogra.network.graphql.type.UploadMediaInput
import com.cogra.network.payloadOutcome
import com.cogra.network.rateLimitedRefusal
import com.cogra.network.writeInSlices
import com.cogra.network.toDomain
import kotlinx.coroutines.CancellationException
import okio.source
import java.io.File
import java.io.InterruptedIOException
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

/** What a still sends, always — clients re-encode to WebP (D9, D11). */
private const val UPLOAD_MIME = "image/webp"

/**
 * The extension the server sees. The stored format is decided by the
 * bytes, not by this name, but a multipart part with no filename is
 * awkward for intermediaries to log, and the honest one costs nothing.
 */
private const val UPLOAD_FILENAME = "upload.webp"

/** What a clip sends — the one accepted moving format (rulings 2026-09-02). */
private const val VIDEO_MIME = "video/mp4"

private const val VIDEO_FILENAME = "upload.mp4"

@Singleton
class MediaRepositoryImpl @Inject constructor(
    private val client: ApolloClient,
    private val guard: AuthGuard,
    private val parts: PartUploader,
) : MediaRepository {

    /**
     * Where a file stops going in one request.
     *
     * A field rather than the constant inline so the suites can put the
     * boundary within reach of a test-sized file — eight mebibytes of
     * bytes per case would be the slowest thing in the build.
     */
    internal var resumableThresholdBytes: Long = RESUMABLE_THRESHOLD_BYTES

    override suspend fun uploadMedia(
        picture: ProcessedPicture,
    ): Outcome<MediaAssetView> = resentOnceIfLostInTransport { sendPicture(picture) }
        .echoing(uploadDigestOf(picture.bytes))

    private suspend fun sendPicture(
        picture: ProcessedPicture,
    ): Outcome<MediaAssetView> = guard.run {
        // `DefaultUpload` is Apollo's multiplatform upload body; the
        // Gradle side maps the `Upload` scalar onto it via
        // `mapScalarToUpload`, so the multipart `map`/`variables` parts
        // are assembled by the runtime rather than by hand
        // (apollographql.com/docs/kotlin/advanced/upload).
        //
        // The content lambda writes the bytes already in memory: the
        // pipeline downscaled them to at most 1080px before this point,
        // so the largest thing crossing here is a few hundred KiB. It
        // writes them in slices so the write bound counts a slice, not
        // the picture (RequestBound.kt).
        val upload = DefaultUpload.Builder()
            .fileName(UPLOAD_FILENAME)
            .contentType(UPLOAD_MIME)
            .contentLength(picture.bytes.size.toLong())
            .content { sink -> writeInSlices(sink, picture.bytes) }
            .build()

        client.mutation(
            UploadMediaMutation(UploadMediaInput(file = upload)),
        ).payloadOutcome({ it.uploadMedia.userErrors.map { e -> e.userErrorFields } }) { data ->
            // A null asset beside empty userErrors is a server fault,
            // which is what `payload` turns it into — never a success
            // carrying nothing.
            data.uploadMedia.media?.toDomain()
        }
    }

    /**
     * A clip goes up in parts.
     *
     * Every video clears the threshold, so this is the resumable path
     * in practice — and it is the whole reason the path exists: a
     * ninety megabyte upload in one request dies outright when the
     * connection blinks, and the retry starts from zero. A small file
     * still takes the single-shot route, where resumability would buy
     * a round trip and nothing else.
     */
    override suspend fun uploadVideo(
        video: ProcessedVideo,
        destination: MediaDestination,
        onProgress: (UploadProgress) -> Unit,
    ): Outcome<MediaAssetView> {
        val file = File(video.path)
        val scale = destination.toScale()
        val device = uploadDigestOf(file)
        if (video.byteCount < resumableThresholdBytes) {
            return resentOnceIfLostInTransport { sendWhole(file, video.byteCount, scale) }.echoing(device)
        }
        return sendInParts(file, video.byteCount, scale, onProgress).echoing(device)
    }

    /**
     * The single-shot route, for a file small enough not to need the
     * other one.
     *
     * The bytes stream off disk rather than through a `ByteArray`:
     * Apollo hands this lambda the sink it is writing the multipart
     * body into, so the file never has to exist in memory.
     */
    private suspend fun sendWhole(
        file: File,
        byteCount: Long,
        scale: MediaScale,
    ): Outcome<MediaAssetView> = guard.run {
        val upload = DefaultUpload.Builder()
            .fileName(VIDEO_FILENAME)
            .contentType(VIDEO_MIME)
            .contentLength(byteCount)
            .content { sink -> file.source().use { sink.writeAll(it) } }
            .build()

        client.mutation(
            UploadMediaMutation(UploadMediaInput(file = upload, scale = Optional.present(scale))),
        ).payloadOutcome({ it.uploadMedia.userErrors.map { e -> e.userErrorFields } }) { data ->
            data.uploadMedia.media?.toDomain()
        }
    }

    /**
     * Begin, parts, complete.
     *
     * Each step is guarded on its own rather than the whole flow:
     * `AuthGuard` replays the block it wraps, and a refresh landing
     * mid-upload must not re-send a file that is most of the way up.
     */
    private suspend fun sendInParts(
        file: File,
        byteCount: Long,
        scale: MediaScale,
        onProgress: (UploadProgress) -> Unit,
    ): Outcome<MediaAssetView> {
        val session = guard.run {
            client.mutation(
                BeginMediaUploadMutation(
                    declaredBytes = byteCount.toInt(),
                    kind = MediaUploadKind.VIDEO,
                    scale = scale,
                ),
            ).payloadOutcome({ it.beginMediaUpload.userErrors.map { e -> e.userErrorFields } }) { data ->
                data.beginMediaUpload.upload
            }
        }
        if (session !is Outcome.Success) return session.mapFailure()

        val opened = session.value
        val failure = parts.sendAll(
            uploadId = opened.id.toString(),
            file = file,
            partSizeBytes = opened.partSizeBytes,
            partCount = opened.partCount,
            onProgress = onProgress,
        )
        // A refused part is a business answer in the `Outcome`
        // vocabulary, not a fault — telling the author to check their
        // connection about it is advice that cannot help. The part
        // route answers with a status and no `userErrors` payload, so
        // the refusal carries no server words and the composer falls
        // back to its own copy. A part the rate limit kept turning away is
        // the same RATE_LIMITED refusal the single-request route answers
        // (`fetch`), so every host reads one code whichever route a file took.
        when (failure) {
            null -> Unit
            PartFailure.REFUSED -> return Outcome.Refused(emptyList())
            PartFailure.LIMITED -> return rateLimitedRefusal()
            PartFailure.UNREADABLE, PartFailure.TRANSPORT, PartFailure.UNAUTHENTICATED ->
                return Outcome.Failed(IllegalStateException("upload stopped: $failure"))
        }

        // Completion is idempotent by contract, so a lost reply is
        // worth asking again for: the session remembers the asset it
        // made and hands back the same one.
        return guard.run {
            client.mutation(
                CompleteMediaUploadMutation(
                    uploadId = opened.id,
                ),
            ).payloadOutcome({ it.completeMediaUpload.userErrors.map { e -> e.userErrorFields } }) { data ->
                data.completeMediaUpload.media?.toDomain()
            }
        }
    }

    override suspend fun abortUpload(uploadId: String) {
        // Fire and forget: a discarded composer is not waiting to hear
        // whether the store let go, and the sweep would do it anyway.
        runCatching {
            client.mutation(AbortMediaUploadMutation(uploadId = uploadId)).execute()
        }.onFailure { if (it is CancellationException) throw it }
    }

    override suspend fun mediaAttachment(id: String): Outcome<MediaReadiness?> = guard.run {
        client.query(MediaAttachmentQuery(id = id)).fetch().map { it.mediaAttachment?.toDomain() }
    }

    // The marker asks with every landed upload on the stage; none asks nothing
    // (the server answers null for an empty list too). A gallery holds ten,
    // and more is BAD_INPUT, so the ask never names more than a post carries.
    override suspend fun ownPublishedPlacement(mediaIds: List<String>): Outcome<PublishedPlacement?> {
        if (mediaIds.isEmpty()) return Outcome.Success(null)
        return guard.run {
            client.query(OwnPublishedPlacementQuery(mediaIds = mediaIds.take(MAX_GALLERY_IDS)))
                .fetch()
                .map { data -> data.ownPublishedPlacement?.let { PublishedPlacement(it.id, it.createdAt) } }
        }
    }
}

/** A post's gallery cap (post.md §1), the most ids the marker's read accepts. */
private const val MAX_GALLERY_IDS = 10

/**
 * A single-shot upload, sent once more when the first try died in transport.
 *
 * Apollo hands OkHttp a multipart body marked one-shot (`isOneShot` is "the
 * body is an upload"), and OkHttp never replays a one-shot request once it
 * has started sending it (`RetryAndFollowUpInterceptor`). Every JSON request
 * is replayed on a fresh connection when the pooled one it was given turns
 * out dead; an upload is not, so the first request after the picker and the
 * crop sat idle — which is the upload — failed while every other one healed
 * silently, and the author's retry always worked (hand test, round 4).
 *
 * The resend is the one OkHttp would have made, and it is safe: the server
 * answers a retried upload of the same bytes by the same author with the row
 * it already holds (`store_asset`), so a first try that did arrive costs
 * nothing twice. Only a transport fault is resent — a refusal is an answer,
 * and a GraphQL error is the server's own word on the request.
 *
 * A timeout is never resent: it is the request bound's "no answer" (an
 * `InterruptedIOException`, which OkHttp itself does not replay once sending
 * began), and Retry is the only re-send of that (RequestBound.kt).
 */
private suspend fun resentOnceIfLostInTransport(
    send: suspend () -> Outcome<MediaAssetView>,
): Outcome<MediaAssetView> {
    val first = send()
    val cause = (first as? Outcome.Failed)?.cause as? ApolloNetworkException ?: return first
    return if (cause.platformCause is InterruptedIOException) first else send()
}

/**
 * The upload digest: SHA-256 over exactly the bytes about to be sent, after
 * the device's own strip and encode, as lowercase hex. The server keeps no
 * raw original, so this is the only trace of the author's bytes a re-encode
 * leaves (data-model.md "Media attachments").
 */
internal fun uploadDigestOf(bytes: ByteArray): String = MessageDigest.getInstance(SHA_256).digest(bytes).hex()

/** The same digest over a file, streamed: a clip never has to sit in memory. */
internal fun uploadDigestOf(file: File): String {
    val digest = MessageDigest.getInstance(SHA_256)
    file.inputStream().use { input ->
        val buffer = ByteArray(HASH_BUFFER_BYTES)
        var read = input.read(buffer)
        while (read >= 0) {
            digest.update(buffer, 0, read)
            read = input.read(buffer)
        }
    }
    return digest.digest().hex()
}

private const val SHA_256 = "SHA-256"
private const val HASH_BUFFER_BYTES = 64 * 1024

private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }

/**
 * Holds the server's echo to the device's own digest. A mismatch means the
 * bytes the server recorded are not the bytes this device sent — its strip
 * changed them, or something between the two did — and the asset is never
 * attached: the upload fails retryably. With the device strip a fixed point
 * of the server's, that is a defect report rather than a path.
 */
private fun Outcome<MediaAssetView>.echoing(device: String): Outcome<MediaAssetView> =
    when (this) {
        is Outcome.Success ->
            if (value.uploadDigest == device) {
                this
            } else {
                Outcome.Failed(UploadEchoMismatchException("the server recorded other bytes than were sent"))
            }
        is Outcome.Refused, is Outcome.Failed -> this
    }

/** The destination as the contract names it. */
private fun MediaDestination.toScale(): MediaScale = when (this) {
    MediaDestination.POST -> MediaScale.POST
    MediaDestination.COMMENT -> MediaScale.COMMENT
}

/** Carries a non-success across a change of value type. */
private fun <T, R> Outcome<T>.mapFailure(): Outcome<R> = when (this) {
    is Outcome.Success -> error("only a failure crosses here")
    is Outcome.Refused -> Outcome.Refused(errors)
    is Outcome.Failed -> Outcome.Failed(cause)
}
