// The resumable upload path (api-spec.md "Resuming a large upload"):
// begin, then one PUT per part, then complete — so a dropped connection
// costs one part rather than the file.

package com.cogra.network.repo

import com.cogra.domain.CograLog
import com.cogra.domain.faultClasses
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.media.PartFailure
import com.cogra.domain.media.UploadProgress
import com.cogra.domain.media.UploadRetry
import com.cogra.domain.store.TokenStore
import com.cogra.network.ACCOUNT_FROZEN
import com.cogra.network.RequestBound
import com.cogra.network.auth.FreezeHearing
import com.cogra.network.auth.SessionRefresher
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URI
import java.util.concurrent.TimeUnit
import javax.inject.Provider
import kotlin.random.Random
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okio.AsyncTimeout

/**
 * Sends one file's parts, retrying each on its own.
 *
 * **The whole point is that a part is the unit of failure.** A ninety
 * megabyte video used to ride one long POST, so a connection that
 * blinked anywhere in it lost everything and the retry started from
 * zero. Here a part number names a position rather than an attempt —
 * "re-sending a part replaces it" — so a blip costs one part and the
 * upload carries on without the author being told anything happened.
 *
 * **On `HttpURLConnection` rather than OkHttp.** Apollo speaks GraphQL
 * over its own engine and exposes no call factory, so this would have
 * meant a second HTTP client on the app's classpath — and OkHttp 5's
 * Android artifact requires `compileSdk 37`, which AGP 8.13.2 cannot
 * compile against (the same wall the catalog already records for Coil).
 * The platform's own client is what Android documents for a plain
 * request, and a raw PUT of a byte array under one header is exactly
 * the case it covers. The retry schedule is ours either way.
 *
 * Failure surfaces only when a part has spent its whole retry budget.
 */
class PartUploader(
    private val tokens: TokenStore,
    // Provider, as the gate holds it: the refresher calls the client, so
    // reaching for it only when a part is refused keeps construction acyclic.
    private val refresher: Provider<SessionRefresher>,
    private val endpoint: String,
    private val bound: RequestBound = RequestBound(),
    private val random: Random = Random.Default,
    // Injected so the suites drive the backoff on a virtual clock
    // instead of waiting out the real one.
    private val io: CoroutineDispatcher = Dispatchers.IO,
    /** Learns a freeze from a part refused for one; the GraphQL answers record their own. */
    private val hearing: FreezeHearing? = null,
) {

    /**
     * Sends every part of [file] for [uploadId], reporting after each.
     *
     * Parts go one at a time. The contract allows two or three at once
     * and it would be faster, but the failure this exists to fix is a
     * network that went away — where concurrency multiplies the
     * attempts spent against a dead link rather than the bytes moved.
     * Sequential also makes progress monotonic, which is what the ring
     * in front of the author is showing.
     *
     * Answers null on success, or what went wrong when a part has
     * exhausted its attempts — as a value, so the repository above can
     * tell a refusal from a fault instead of reading a sentence.
     */
    suspend fun sendAll(
        uploadId: String,
        file: File,
        partSizeBytes: Int,
        partCount: Int,
        onProgress: (UploadProgress) -> Unit,
    ): PartFailure? = withContext(io) {
        onProgress(UploadProgress(uploadId, sentParts = 0, partCount = partCount))
        RandomAccessFile(file, "r").use { source ->
            for (partNumber in 1..partCount) {
                val offset = (partNumber - 1).toLong() * partSizeBytes
                // Every part but the last is exactly the dictated size;
                // the last is whatever remains. A part of any other size
                // is refused at the route, not discovered at assembly.
                val length = minOf(partSizeBytes.toLong(), file.length() - offset).toInt()
                if (length <= 0) return@withContext PartFailure.UNREADABLE
                val bytes = ByteArray(length)
                source.seek(offset)
                source.readFully(bytes)

                val failure = sendOne(uploadId, partNumber, bytes)
                if (failure != null) return@withContext failure
                onProgress(UploadProgress(uploadId, sentParts = partNumber, partCount = partCount))
            }
        }
        null
    }

    /**
     * One part, retried until it lands or the budget runs out.
     *
     * A transport fault is worth trying again; a refusal is an answer
     * and is not. The server speaks the same vocabulary here as it does
     * over GraphQL, so a 4xx that is not an expired token means the
     * request was wrong and repeating it would only be slower.
     */
    private suspend fun sendOne(uploadId: String, partNumber: Int, bytes: ByteArray): PartFailure? {
        var attempt = 1
        var refreshed = false
        // The wait the rate limit named for the next send, when it named one.
        var named: Long? = null
        while (true) {
            val wait = waitBefore(attempt, named)
            named = null
            if (wait > 0) delay(wait)

            when (val result = attemptPart(uploadId, partNumber, bytes)) {
                PartResult.Sent -> return null
                PartResult.Refused -> return PartFailure.REFUSED
                // The token could not be read, so every further attempt
                // would repeat the same local failure against a working
                // connection. Spending the budget on it only delays a
                // message that was already going to be wrong.
                PartResult.NoToken -> return PartFailure.TRANSPORT
                // The part route sits outside the GraphQL client, so
                // nothing else rotates an access token that expired
                // mid-upload (they live fifteen minutes; a long clip does
                // not). Rotate once and replay the same attempt; a 401
                // that outlives a rotation is the session's answer, not
                // the network's, and repeating it cannot change it.
                is PartResult.Unauthorized -> {
                    if (refreshed || !refresher.get().refresh(result.access)) {
                        return PartFailure.UNAUTHENTICATED
                    }
                    refreshed = true
                    continue
                }
                PartResult.Transient ->
                    if (!UploadRetry.retryable(attempt)) return PartFailure.TRANSPORT
                // THE ATTEMPT RATE LIMIT (api-spec.md "Every operation is charged an
                // attempt first"): the server stored nothing, and a unit frees within
                // a second, so the SAME part is sent again — after the wait a
                // `Retry-After` names, else the backoff — within the same bound a
                // dropped link gets. Past it, or past a wait over the cap, the upload
                // ends LIMITED, which every host reads as `Limit reached for now.`
                // (ComposeUploading.md:37). web's twin is `part-uploader.ts`'s 429
                // branch (PR #932) and its `limited` end.
                is PartResult.Limited -> named = limitedWait(result, attempt) ?: return PartFailure.LIMITED
            }
            attempt += 1
        }
    }

    /** The wait before [attempt]: the one the rate limit named, else the backoff. */
    private fun waitBefore(attempt: Int, named: Long?): Long =
        named?.takeIf { it != NO_NAMED_WAIT } ?: UploadRetry.delayMs(attempt, random.nextDouble())

    /**
     * The wait before the next send of a part the rate limit turned away: the
     * one it named, or the backoff ([NO_NAMED_WAIT]); null when the bound is spent
     * or the named wait is over the cap.
     */
    private fun limitedWait(result: PartResult.Limited, attempt: Int): Long? {
        val after = result.retryAfterMs
        if (!UploadRetry.retryable(attempt)) return null
        if (after != null && after > MAX_RETRY_AFTER_MS) return null
        return after ?: NO_NAMED_WAIT
    }

    private sealed interface PartResult {
        data object Sent : PartResult

        data object Refused : PartResult

        data object Transient : PartResult

        /** The rate limit turned the part away; [retryAfterMs] is the wait it named, if any. */
        data class Limited(val retryAfterMs: Long?) : PartResult

        data object NoToken : PartResult

        /** The store would not accept [access], the bearer this attempt carried. */
        data class Unauthorized(val access: String) : PartResult
    }

    /**
     * One attempt, suspending rather than blocking.
     *
     * The token read is a `suspend` call and this runs inside
     * `withContext(io)`, so it is simply awaited — blocking a
     * dispatcher thread on `runBlocking` to reach it was a workaround
     * for a `suspend` this function could always have been.
     */
    private suspend fun attemptPart(uploadId: String, partNumber: Int, bytes: ByteArray): PartResult {
        // Never send this unauthenticated: the store answers 401, the
        // loop reads that as transient, and six attempts later the
        // author is told the network is at fault when the fault was
        // reading our own token store.
        val session = runCatching { tokens.current() }
            // The read suspends, so the caller leaving cancels it: that is
            // the upload stopping, not a store that cannot be read.
            .onFailure { if (it is CancellationException) throw it }
            .getOrElse { failure ->
                CograLog.w(TAG, failure) { "could not read the access token for part $partNumber" }
                return PartResult.NoToken
            }
            ?: run {
                CograLog.w(TAG) { "no access token held for part $partNumber" }
                return PartResult.NoToken
            }
        val access = session.accessToken
        val departure = hearing?.leaving() ?: 0L
        val connection = runCatching {
            URI(partUrl(uploadId, partNumber)).toURL().openConnection() as HttpURLConnection
        }.getOrElse { failure ->
            CograLog.w(TAG) { "no connection opened for part $partNumber: ${failure.faultClasses()}" }
            return PartResult.Transient
        }

        return try {
            connection.requestMethod = "PUT"
            connection.doOutput = true
            // The platform client has a connect and a read timeout and no
            // write timeout; the write's bound is writeMovingOrCut's.
            connection.connectTimeout = bound.idleMs.toInt()
            connection.readTimeout = bound.answerWaitAfterSendMs(bytes.size.toLong()).toInt()
            connection.setFixedLengthStreamingMode(bytes.size)
            connection.setRequestProperty("Authorization", "Bearer $access")
            connection.setRequestProperty("Content-Type", OCTET_STREAM)
            writeMovingOrCut(connection, bytes)

            when (val code = connection.responseCode) {
                in 200..299 -> PartResult.Sent
                UNAUTHORIZED -> PartResult.Unauthorized(access)
                TOO_MANY_REQUESTS ->
                    PartResult.Limited(retryAfterMs(connection.getHeaderField(RETRY_AFTER), System.currentTimeMillis()))
                // Anything else below 500 is an answer about the
                // request, and repeating it changes nothing.
                in 400..499 -> refused(connection, code, session.accountId, departure)
                else -> if (code >= SERVER_ERROR) PartResult.Transient else PartResult.Refused
            }
        } catch (e: IOException) {
            // The case this class exists for: the connection went away.
            CograLog.w(TAG) { "part $partNumber was lost on the way: ${e.faultClasses()}" }
            PartResult.Transient
        } finally {
            connection.disconnect()
        }
    }

    /** The route's refusal; one for a frozen account names the freeze in its body (api-spec.md). */
    private suspend fun refused(
        connection: HttpURLConnection,
        code: Int,
        account: String,
        departure: Long,
    ): PartResult {
        if (code == HttpURLConnection.HTTP_FORBIDDEN && hearing != null) {
            val body = runCatching { connection.errorStream?.use { it.readBytes().decodeToString() } }.getOrNull()
            freezeOf(body)?.let { hearing.heard(departure, account, it) }
        }
        return PartResult.Refused
    }

    /**
     * Writes the part a slice at a time; a slice that moves no byte for the
     * idle bound disconnects the request, which fails the write.
     *
     * Okio's `AsyncTimeout` is the watchdog OkHttp's own write timeout runs
     * on: one shared thread calls `timedOut` when a section outlives its
     * timeout. Small slices keep "moving" honest: a slow link finishes a
     * slice long before the bound, a dead one never does.
     */
    private fun writeMovingOrCut(connection: HttpURLConnection, bytes: ByteArray) {
        val watchdog = object : AsyncTimeout() {
            override fun timedOut() = connection.disconnect()
        }
        watchdog.timeout(bound.idleMs, TimeUnit.MILLISECONDS)
        val out = watched(watchdog) { connection.outputStream }
        var offset = 0
        while (offset < bytes.size) {
            val length = minOf(RequestBound.WRITE_SLICE_BYTES, bytes.size - offset)
            watched(watchdog) { out.write(bytes, offset, length) }
            offset += length
        }
        watched(watchdog) { out.close() }
    }

    private fun <T> watched(watchdog: AsyncTimeout, step: () -> T): T {
        watchdog.enter()
        val result = runCatching(step)
        if (watchdog.exit()) throw SocketTimeoutException("no byte moved for ${bound.idleMs} ms")
        return result.getOrThrow()
    }

    /**
     * `PUT /media/uploads/{id}/parts/{n}` on the API's own origin.
     *
     * Derived from the GraphQL endpoint rather than configured
     * separately: the part route is served by the same Axum app, so a
     * second setting could only ever disagree with the first.
     */
    private fun partUrl(uploadId: String, partNumber: Int): String {
        val origin = URI(endpoint).let { "${it.scheme}://${it.authority}" }
        return "$origin/media/uploads/$uploadId/parts/$partNumber"
    }

    private companion object {
        const val OCTET_STREAM = "application/octet-stream"

        const val UNAUTHORIZED = 401
        const val TOO_MANY_REQUESTS = 429
        const val RETRY_AFTER = "Retry-After"

        /** A named wait longer than this gives up at once (web's `MAX_RETRY_AFTER_MS`). */
        const val MAX_RETRY_AFTER_MS = 30_000L

        /** A 429 that named no wait: the next send takes the backoff. */
        const val NO_NAMED_WAIT = -1L
        const val SERVER_ERROR = 500

        const val TAG = "PartUploader"
    }
}

@Serializable
private data class PartRefusal(val code: String? = null, val accountFreeze: String? = null)

private val refusalJson = Json { ignoreUnknownKeys = true }

/** The freeze a part's 403 body names; null for any other refusal and a body that will not parse. */
internal fun freezeOf(body: String?): AccountFreeze? {
    val refusal = body?.let {
        try {
            refusalJson.decodeFromString<PartRefusal>(it)
        } catch (_: SerializationException) {
            null
        }
    }
    return if (refusal?.code == ACCOUNT_FROZEN) AccountFreeze.ofWire(refusal.accountFreeze) else null
}

/**
 * A `Retry-After` value as milliseconds from [nowMs] (RFC 9110 §10.2.3): a
 * count of delay-seconds or an HTTP-date; null when absent or unreadable, a
 * date already past reading as no wait.
 */
internal fun retryAfterMs(value: String?, nowMs: Long): Long? {
    val text = value?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    text.toLongOrNull()?.let { return if (it < 0) null else it * MS_PER_SECOND }
    val at = runCatching {
        java.time.ZonedDateTime.parse(text, java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME)
    }.getOrNull() ?: return null
    return (at.toInstant().toEpochMilli() - nowMs).coerceAtLeast(0L)
}

private const val MS_PER_SECOND = 1_000L
