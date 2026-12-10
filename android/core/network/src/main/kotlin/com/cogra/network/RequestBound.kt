// The request bound: how long the app waits on a request that has stopped
// moving before it counts as "no answer reaches the device". Every figure
// lives here; the GraphQL client and the part uploader both take it.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.ApolloRequest
import com.apollographql.apollo.api.ApolloResponse
import com.apollographql.apollo.api.Operation
import com.apollographql.apollo.interceptor.ApolloInterceptor
import com.apollographql.apollo.interceptor.ApolloInterceptorChain
import com.apollographql.apollo.network.okHttpClient
import kotlinx.coroutines.flow.Flow
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import okio.BufferedSink
import java.util.concurrent.TimeUnit

/**
 * A request that gets no answer within the client's set time reads as no
 * answer at all (r86 item 17; `NetworkError.md`): it fails the way a dropped
 * connection fails, and nothing re-sends it — Retry stays the only re-send.
 *
 * **Idle, never total.** Every figure bounds a stretch with no byte moving
 * (OkHttp's connect, read and write timeouts each bound one I/O operation;
 * its call timeout, which spans the whole call, stays off). A slow link that
 * keeps moving is never cut: a picture under a GPRS throttle legitimately
 * takes minutes.
 *
 * **Two waits are longer, for a named reason each.**
 * - After an upload's last byte is written, the bytes may still sit in the
 *   socket's send buffer and the network's queues, so the answer's clock
 *   only starts once they could have drained: [answerWaitAfterSendMs].
 * - The [MAIL_OPERATIONS] send mail before they answer, each delivery
 *   bounded by the server's `SMTP_TIMEOUT_SECS` (30 s by default), two in
 *   an email change: [mailWaitMs].
 *
 * The figures match the web client's (`web/src/lib/api/bounded-fetch.ts`).
 */
data class RequestBound(
    val idleMs: Long = IDLE_MS,
    val mailWaitMs: Long = MAIL_WAIT_MS,
    val uploadFloorBytesPerSecond: Long = UPLOAD_FLOOR_BYTES_PER_SECOND,
    val uploadInFlightCapBytes: Long = UPLOAD_IN_FLIGHT_CAP_BYTES,
) {

    /**
     * The wait for the answer once an upload of [bytes] has been written:
     * the idle bound plus the time the bytes still in flight need at the
     * slowest rate we serve (8 kbit/s). In flight is never more than the
     * body, and never more than a slow link's send buffer holds: on such a
     * link the buffer stays near its small default, so the cap keeps a lost
     * answer from standing longer than about five minutes.
     */
    fun answerWaitAfterSendMs(bytes: Long): Long {
        val inFlight = bytes.coerceIn(0, uploadInFlightCapBytes)
        return idleMs + inFlight * MILLIS_PER_SECOND / uploadFloorBytesPerSecond
    }

    /** The HTTP client every GraphQL operation rides. */
    fun okHttpClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(idleMs, TimeUnit.MILLISECONDS)
        .readTimeout(idleMs, TimeUnit.MILLISECONDS)
        .writeTimeout(idleMs, TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .addInterceptor(AnswerWait(this))
        .build()

    companion object {
        const val IDLE_MS = 30_000L
        const val MAIL_WAIT_MS = 90_000L
        const val UPLOAD_FLOOR_BYTES_PER_SECOND = 1_000L
        const val UPLOAD_IN_FLIGHT_CAP_BYTES = 256L * 1024

        /**
         * The most an upload hands the socket at once. The write bound
         * counts per write, so a whole picture in one write would have to
         * cross within the bound; a slice crosses a GPRS link in seconds.
         */
        const val WRITE_SLICE_BYTES = 8 * 1024

        /** The operations whose resolver sends mail before it answers. */
        val MAIL_OPERATIONS = setOf(
            "Register",
            "ResendVerificationEmail",
            "RequestPasswordReset",
            "RequestEmailChange",
            "ResendEmailChange",
            "SendReport",
            "UploadKeyBackup",
            "RequestAccountDeletion",
        )

        private const val MILLIS_PER_SECOND = 1_000L
    }
}

/** Writes [bytes] into [sink] in [RequestBound.WRITE_SLICE_BYTES] slices. */
fun writeInSlices(sink: BufferedSink, bytes: ByteArray) {
    var offset = 0
    while (offset < bytes.size) {
        val length = minOf(RequestBound.WRITE_SLICE_BYTES, bytes.size - offset)
        sink.write(bytes, offset, length)
        offset += length
    }
}

/** The GraphQL client under [bound]: its HTTP client and the mail operations' mark. */
fun ApolloClient.Builder.requestBound(bound: RequestBound): ApolloClient.Builder =
    okHttpClient(bound.okHttpClient()).addInterceptor(MailWaitMark)

/**
 * The header that carries "this operation sends mail" from Apollo, which
 * knows the operation, to OkHttp, which owns the timeouts. [AnswerWait]
 * removes it, so it never leaves the device.
 */
internal const val ANSWER_WAIT_HEADER = "X-Cogra-Answer-Wait"
internal const val ANSWER_WAIT_MAIL = "mail"

private object MailWaitMark : ApolloInterceptor {
    override fun <D : Operation.Data> intercept(
        request: ApolloRequest<D>,
        chain: ApolloInterceptorChain,
    ): Flow<ApolloResponse<D>> = chain.proceed(
        if (request.operation.name() in RequestBound.MAIL_OPERATIONS) {
            request.newBuilder().addHttpHeader(ANSWER_WAIT_HEADER, ANSWER_WAIT_MAIL).build()
        } else {
            request
        },
    )
}

/**
 * Lengthens the answer's wait where [RequestBound] names a reason, through
 * OkHttp's per-call `Chain.withReadTimeout` (an application interceptor is
 * where OkHttp allows it). The write and connect bounds never change.
 */
private class AnswerWait(private val bound: RequestBound) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val marked = chain.request()
        val mail = marked.header(ANSWER_WAIT_HEADER) == ANSWER_WAIT_MAIL
        val request = marked.newBuilder().removeHeader(ANSWER_WAIT_HEADER).build()
        val uploadBytes = request.body?.takeIf { it.contentType()?.type == MULTIPART }?.contentLength()
        val waitMs = maxOf(
            bound.idleMs,
            if (mail) bound.mailWaitMs else 0L,
            if (uploadBytes != null) bound.answerWaitAfterSendMs(uploadBytes) else 0L,
        )
        return if (waitMs == bound.idleMs) {
            chain.proceed(request)
        } else {
            chain.withReadTimeout(waitMs.toInt(), TimeUnit.MILLISECONDS).proceed(request)
        }
    }

    private companion object {
        const val MULTIPART = "multipart"
    }
}
