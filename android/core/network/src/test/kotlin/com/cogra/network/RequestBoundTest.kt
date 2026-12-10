package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.exception.ApolloNetworkException
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.media.PartFailure
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.graphql.MeQuery
import com.cogra.network.graphql.SendReportMutation
import com.cogra.network.repo.MediaRepositoryImpl
import com.cogra.network.repo.PartUploader
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.inject.Provider
import kotlin.concurrent.thread
import kotlin.random.Random

/**
 * The request bound (r86 item 17): a request that stops moving ends as the
 * failure a dropped connection gives, sent once, while a slow request that
 * keeps moving is never cut.
 *
 * The server is a raw socket rather than MockWebServer: the cases are a
 * server that never answers and one that never reads, and the legacy
 * mockwebserver package cannot stage either deterministically. The bound
 * is shortened so each case costs well under a second of waiting.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class RequestBoundTest {

    @get:Rule
    val temp = TemporaryFolder()

    private val bound = RequestBound(
        idleMs = IDLE_MS,
        mailWaitMs = MAIL_WAIT_MS,
        uploadFloorBytesPerSecond = FLOOR_BYTES_PER_SECOND,
    )

    private val servers = mutableListOf<ScriptedServer>()
    private val clients = mutableListOf<ApolloClient>()

    @After
    fun tearDown() {
        clients.forEach { it.close() }
        servers.forEach { it.close() }
    }

    // -- the figures ---------------------------------------------------

    @Test
    fun theFiguresAreAThirtySecondIdleBoundAndNoCallTimeout() {
        val client = RequestBound().okHttpClient()

        assertThat(client.connectTimeoutMillis).isEqualTo(30_000)
        assertThat(client.readTimeoutMillis).isEqualTo(30_000)
        assertThat(client.writeTimeoutMillis).isEqualTo(30_000)
        assertThat(client.callTimeoutMillis).isEqualTo(0)
        assertThat(client.retryOnConnectionFailure).isTrue()
    }

    @Test
    fun theAnswerWaitAfterAnUploadAllowsItsBytesToDrainAtEightKilobitsASecond() {
        val figures = RequestBound()

        assertThat(figures.mailWaitMs).isEqualTo(90_000)
        assertThat(figures.answerWaitAfterSendMs(0)).isEqualTo(30_000)
        // jakob's 1.6.18 avatar: 109,088 bytes need 109 s at 1,000 B/s.
        assertThat(figures.answerWaitAfterSendMs(109_088)).isEqualTo(139_088)
        // In flight is capped at 256 KiB, so no wait after the last byte
        // passes about five minutes, however large the body.
        assertThat(figures.uploadInFlightCapBytes).isEqualTo(262_144)
        assertThat(figures.answerWaitAfterSendMs(100L * 1024 * 1024)).isEqualTo(30_000 + 262_144)
        assertThat(figures.answerWaitAfterSendMs(Long.MAX_VALUE)).isAtMost(5L * 60 * 1000)
    }

    @Test
    fun everyOperationThatSendsMailBeforeAnsweringIsNamed() {
        assertThat(RequestBound.MAIL_OPERATIONS).containsExactly(
            "Register",
            "ResendVerificationEmail",
            "RequestPasswordReset",
            "RequestEmailChange",
            "ResendEmailChange",
            "SendReport",
            "UploadKeyBackup",
            "RequestAccountDeletion",
        )
    }

    // -- GraphQL operations ---------------------------------------------

    @Test
    fun anOperationThatNeverAnswersFailsAsNoAnswerOnceTheBoundRunsOut() = runTest {
        val server = server(ScriptedServer.Script(answer = null))
        val started = System.nanoTime()

        val outcome = apollo(server).query(MeQuery()).fetch()

        assertNoAnswer(outcome, started, atLeastMs = IDLE_MS)
        assertThat(server.connections.get()).isEqualTo(1)
    }

    @Test
    fun anAnswerThatArrivesInsideTheBoundIsRead() = runTest {
        val server = server(ScriptedServer.Script(answer = ERRORS_ARRAY, answerDelayMs = IDLE_MS / 2))

        val response = apollo(server).query(MeQuery()).execute()

        assertThat(response.exception).isNull()
        assertThat(response.errors).isNotEmpty()
    }

    @Test
    fun anOperationThatSendsMailWaitsTheMailBoundAndTheMarkNeverLeaves() = runTest {
        val server = server(ScriptedServer.Script(answer = ERRORS_ARRAY, answerDelayMs = IDLE_MS * 2))

        val mail = apollo(server).mutation(SendReportMutation(target = REPORT_TARGET)).execute()
        val plain = apollo(server).query(MeQuery()).execute()

        assertThat(mail.exception).isNull()
        assertThat(plain.exception).isInstanceOf(ApolloNetworkException::class.java)
        assertThat(server.heads.first()).doesNotContain(ANSWER_WAIT_HEADER)
    }

    // -- the single-shot upload -------------------------------------------

    @Test
    fun anUploadThatNeverAnswersFailsAsNoAnswerAndIsNotSentAgain() = runTest {
        val server = server(ScriptedServer.Script(answer = null))
        val picture = picture(16 * 1024)
        val started = System.nanoTime()

        val outcome = media(server).uploadMedia(picture)

        assertNoAnswer(outcome, started, atLeastMs = bound.answerWaitAfterSendMs(picture.bytes.size.toLong()))
        // The once-more resend heals a dead pooled connection; a timeout is
        // the bound's "no answer", and only Retry sends that again.
        assertThat(server.connections.get()).isEqualTo(1)
    }

    @Test
    fun aSlowUploadThatKeepsMovingIsNotCut() = runTest {
        // 64 KiB read at 4 KiB per 100 ms: about 1.6 s, four times the idle bound.
        val server = server(
            ScriptedServer.Script(answer = ERRORS_ARRAY, readBytesPerTick = 4 * 1024, tickMs = 100),
        )

        val outcome = media(server).uploadMedia(picture(64 * 1024))

        // The scripted answer is an errors array: the server's word, not a cut.
        assertThat(outcome).isInstanceOf(Outcome.Failed::class.java)
        assertThat((outcome as Outcome.Failed).cause).isNotInstanceOf(ApolloNetworkException::class.java)
        assertThat(server.connections.get()).isEqualTo(1)
    }

    // -- the resumable part route ----------------------------------------

    @Test
    fun aPartWhoseAnswerNeverComesEndsAsATransportFault() = runTest {
        val server = server(ScriptedServer.Script(answer = null))

        val failure = parts(server).sendAll("u1", file(1024), 1024, 1) {}

        assertThat(failure).isEqualTo(PartFailure.TRANSPORT)
    }

    @Test(timeout = 30_000)
    fun aPartTheServerStopsReadingIsCutByTheWriteBound() = runTest {
        // The server never reads, so the socket buffers fill and the write
        // blocks: the platform client has no write timeout of its own.
        val server = server(ScriptedServer.Script(answer = null, readBody = false))
        val size = 16 * 1024 * 1024

        val failure = parts(server).sendAll("u1", file(size), size, 1) {}

        assertThat(failure).isEqualTo(PartFailure.TRANSPORT)
    }

    @Test
    fun aSlowPartThatKeepsMovingIsNotCut() = runTest {
        val server = server(
            ScriptedServer.Script(answer = PART_ANSWER, readBytesPerTick = 4 * 1024, tickMs = 100),
        )

        val failure = parts(server).sendAll("u1", file(64 * 1024), 64 * 1024, 1) {}

        assertThat(failure).isNull()
        assertThat(server.connections.get()).isEqualTo(1)
    }

    // -- helpers ----------------------------------------------------------

    private fun assertNoAnswer(outcome: Outcome<*>, startedNanos: Long, atLeastMs: Long) {
        val elapsedMs = (System.nanoTime() - startedNanos) / NANOS_PER_MILLI
        assertThat(outcome).isInstanceOf(Outcome.Failed::class.java)
        val cause = (outcome as Outcome.Failed).cause
        // The same shape a dropped connection takes: Apollo's network
        // exception over an IOException, so every caller reads it as offline.
        assertThat(cause).isInstanceOf(ApolloNetworkException::class.java)
        assertThat((cause as ApolloNetworkException).platformCause).isInstanceOf(SocketTimeoutException::class.java)
        assertThat(elapsedMs).isAtLeast(atLeastMs - TOLERANCE_MS)
        assertThat(elapsedMs).isLessThan(atLeastMs + SLACK_MS)
    }

    private fun server(script: ScriptedServer.Script) = ScriptedServer(script).also { servers += it }

    private fun apollo(server: ScriptedServer): ApolloClient =
        ApolloClient.Builder().serverUrl(server.url).requestBound(bound).build().also { clients += it }

    private fun TestScope.media(server: ScriptedServer): MediaRepositoryImpl {
        val tokens = FakeTokenStore()
        val client = apollo(server)
        val refresher = SessionRefresher(tokens, EndLocalSession(FakeLockCustodyStore(), tokens)) { client }
        return MediaRepositoryImpl(client, AuthGuard(tokens, refresher), parts(server, tokens))
    }

    private fun TestScope.parts(
        server: ScriptedServer,
        tokens: FakeTokenStore = FakeTokenStore(),
    ): PartUploader {
        tokens.tokens.value = AuthTokens("access", "refresh", "acct")
        return PartUploader(
            tokens = tokens,
            refresher = Provider { error("no part is refused here") },
            endpoint = server.url,
            bound = bound,
            random = Random(1),
            io = UnconfinedTestDispatcher(testScheduler),
        )
    }

    private fun picture(bytes: Int) = ProcessedPicture(ByteArray(bytes) { it.toByte() }, 100, 100)

    private fun file(bytes: Int): File = temp.newFile().apply { writeBytes(ByteArray(bytes) { it.toByte() }) }

    private companion object {
        const val IDLE_MS = 400L
        const val MAIL_WAIT_MS = 2_000L
        const val FLOOR_BYTES_PER_SECOND = 16_384L
        const val TOLERANCE_MS = 50L
        const val SLACK_MS = 5_000L
        const val NANOS_PER_MILLI = 1_000_000L
        const val ERRORS_ARRAY = """{"errors":[{"message":"scripted"}]}"""
        const val REPORT_TARGET = "00000000-0000-0000-0000-000000000001"
        const val PART_ANSWER = """{"partNumber":1,"receivedParts":[1],"partCount":1}"""
    }
}

/**
 * An HTTP/1.1 server driven by a [Script]: it reads each request (slowly,
 * not at all, or whole), then answers, answers late, or never answers.
 */
private class ScriptedServer(private val script: Script) : AutoCloseable {

    data class Script(
        /** The JSON body to answer with; null never answers. */
        val answer: String?,
        val answerDelayMs: Long = 0,
        /** False leaves the body unread, so the sender's buffers fill. */
        val readBody: Boolean = true,
        val readBytesPerTick: Int = Int.MAX_VALUE,
        val tickMs: Long = 0,
    )

    private val socket = ServerSocket(0, 0, InetAddress.getLoopbackAddress()).apply {
        // A small window, so a server that stops reading stops the sender
        // soon. Only then: on loopback a window this small stalls even a
        // reading server for longer than the shortened bound (the sender's
        // zero-window probes back off), which models no real link.
        if (!script.readBody) receiveBufferSize = 4 * 1024
    }
    private val open = CopyOnWriteArrayList<Socket>()
    val connections = AtomicInteger()
    val heads = CopyOnWriteArrayList<String>()
    val url = "http://${socket.inetAddress.hostAddress}:${socket.localPort}/graphql"

    init {
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                val connection = runCatching { socket.accept() }.getOrNull() ?: break
                connections.incrementAndGet()
                open += connection
                thread(isDaemon = true) { runCatching { serve(connection) } }
            }
        }
    }

    private fun serve(connection: Socket) {
        val input = connection.getInputStream()
        while (true) {
            val head = readHead(input) ?: return
            heads += head
            val length = Regex("(?im)^content-length:\\s*(\\d+)").find(head)?.groupValues?.get(1)?.toInt() ?: 0
            if (!script.readBody) {
                Thread.sleep(Long.MAX_VALUE)
            }
            readSlowly(input, length)
            val answer = script.answer ?: run {
                Thread.sleep(Long.MAX_VALUE)
                return
            }
            if (script.answerDelayMs > 0) Thread.sleep(script.answerDelayMs)
            val body = answer.toByteArray()
            connection.getOutputStream().apply {
                write(
                    (
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n" +
                            "Content-Length: ${body.size}\r\n\r\n"
                        ).toByteArray(),
                )
                write(body)
                flush()
            }
        }
    }

    private fun readHead(input: InputStream): String? {
        val head = StringBuilder()
        while (!head.endsWith("\r\n\r\n")) {
            val next = input.read()
            if (next < 0) return null
            head.append(next.toChar())
        }
        return head.toString()
    }

    private fun readSlowly(input: InputStream, length: Int) {
        var left = length
        val buffer = ByteArray(minOf(script.readBytesPerTick, 64 * 1024))
        while (left > 0) {
            var tick = minOf(left, script.readBytesPerTick)
            while (tick > 0) {
                val read = input.read(buffer, 0, minOf(tick, buffer.size))
                if (read < 0) return
                tick -= read
                left -= read
            }
            if (script.tickMs > 0) Thread.sleep(script.tickMs)
        }
    }

    override fun close() {
        socket.close()
        open.forEach { runCatching { it.close() } }
    }
}
