package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.network.okHttpClient
import com.cogra.domain.AuthTokens
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.MediaRepositoryImpl
import com.cogra.network.repo.PartUploader
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.Call
import okhttp3.EventListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger
import javax.inject.Provider

/**
 * CANCELLING AN UPLOAD CANCELS ITS HTTP CALL (ProfileEdit.md:117): the profile
 * edit aborts a picture's upload by cancelling the coroutine that waits on
 * [MediaRepositoryImpl.uploadMedia]. The request itself ends, over the app's own
 * HTTP client, and the one resend a lost upload gets never answers a cancellation.
 */
class MediaUploadAbortTest {

    private val server = MockWebServer()
    private val tokens = FakeTokenStore()

    /** The upload arrived whole at the server, which answers only once [release] opens. */
    private val received = CompletableDeferred<Unit>()
    private val release = CountDownLatch(1)

    private val started = AtomicInteger()
    private val cancelled = AtomicInteger()
    private val ended = CompletableDeferred<IOException?>()

    private val watching = object : EventListener() {
        override fun callStart(call: Call) {
            started.incrementAndGet()
        }

        override fun canceled(call: Call) {
            cancelled.incrementAndGet()
        }

        override fun callEnd(call: Call) {
            ended.complete(null)
        }

        override fun callFailed(call: Call, ioe: IOException) {
            ended.complete(ioe)
        }
    }

    private lateinit var client: ApolloClient

    @Before
    fun setUp() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                received.complete(Unit)
                release.await()
                return MockResponse().setBody("""{"data":null}""")
            }
        }
        server.start()
        client = ApolloClient.Builder()
            .serverUrl(server.url("/graphql").toString())
            .okHttpClient(RequestBound().okHttpClient().newBuilder().eventListener(watching).build())
            .build()
    }

    @After
    fun tearDown() {
        release.countDown()
        client.close()
        server.shutdown()
    }

    private fun repository(): MediaRepositoryImpl {
        val refresher = SessionRefresher(tokens, EndLocalSession(FakeLockCustodyStore(), tokens)) { client }
        val parts = PartUploader(
            tokens = tokens,
            refresher = Provider { refresher },
            endpoint = server.url("/graphql").toString(),
        )
        return MediaRepositoryImpl(client, AuthGuard(tokens, refresher), parts)
    }

    @Test
    fun aCancelledUploadCancelsItsHttpCallAndIsNeverSentAgain() = runBlocking {
        tokens.save(AuthTokens("access", "refresh", "acct"))
        val upload = launch { repository().uploadMedia(ProcessedPicture(ByteArray(48), 100, 100)) }
        withTimeout(WAIT_MS) { received.await() }
        assertThat(cancelled.get()).isEqualTo(0)

        withTimeout(WAIT_MS) { upload.cancelAndJoin() }

        // The call ends as a failure while the server still holds its answer.
        assertThat(withTimeout(WAIT_MS) { ended.await() }).isNotNull()
        assertThat(cancelled.get()).isEqualTo(1)
        assertThat(started.get()).isEqualTo(1)
    }

    private companion object {
        const val WAIT_MS = 10_000L
    }
}
