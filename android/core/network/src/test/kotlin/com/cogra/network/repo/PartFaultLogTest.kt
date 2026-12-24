// A part lost on the way is sent again and said to nobody; the log keeps why.
// The fault's class only: its message can carry the address, the token or the
// upload's id.

package com.cogra.network.repo

import com.cogra.domain.AuthTokens
import com.cogra.domain.CograLog
import com.cogra.domain.media.PartFailure
import com.cogra.domain.media.UploadRetry
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.net.InetAddress
import java.net.ServerSocket
import javax.inject.Provider

private const val SECRET = "topsecret"

class PartFaultLogTest {

    @get:Rule
    val temp = TemporaryFolder()

    private val tokens = FakeTokenStore()
    private val lines = mutableListOf<String>()

    @Before
    fun listen() {
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
    }

    @After
    fun tearDown() = CograLog.uninstall()

    private suspend fun TestScope.sendTo(endpoint: String): PartFailure? {
        tokens.save(AuthTokens(SECRET, SECRET, SECRET))
        val file = temp.newFile("$SECRET.mp4").apply { writeBytes(ByteArray(4)) }
        val uploader = PartUploader(
            tokens = tokens,
            refresher = Provider { error("nothing here is refreshed") },
            endpoint = endpoint,
            io = UnconfinedTestDispatcher(testScheduler),
        )
        return uploader.sendAll(SECRET, file, partSizeBytes = 4, partCount = 1) {}
    }

    @Test
    fun aPartLostOnTheWayIsWrittenDownOncePerSendByItsClassAlone() = runTest {
        // A port that was just free: nothing listens there.
        val port = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        assertThat(sendTo("http://127.0.0.1:$port/graphql")).isEqualTo(PartFailure.TRANSPORT)
        assertThat(lines.toSet()).containsExactly("part 1 was lost on the way: ConnectException")
        assertThat(UploadRetry.retryable(lines.size)).isFalse()
    }

    @Test
    fun anAddressThatOpensNoConnectionIsWrittenDownAlike() = runTest {
        assertThat(sendTo("$SECRET://127.0.0.1/graphql")).isEqualTo(PartFailure.TRANSPORT)
        assertThat(lines.toSet()).containsExactly("no connection opened for part 1: MalformedURLException")
    }
}
