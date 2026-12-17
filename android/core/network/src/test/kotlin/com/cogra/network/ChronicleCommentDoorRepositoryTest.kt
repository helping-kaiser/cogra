// A TAG OR A CITATION OF A COMMENT OPENS THE COMMENT IN ITS THREAD, LANDED ON
// (Profile.md:85, ProfileOther.md:93; web #875): the row's door names the
// comment and the post whose thread holds it — the tagged comment is the
// record's target, the cited one its terminal. A removed one lands the same
// way, standing as its mark (:87). Commented and Edited a comment land on their
// comment too (:91, :95); every other act keeps its post's door, and a
// comment answering a comment — whose post this read does not carry — stays
// inert (Profile.md:37).

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordRow
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.saved.REMOVED_BY_AUTHOR
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.ProfileRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class ChronicleCommentDoorRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient
    private val tokenStore = FakeTokenStore()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        client = ApolloClient.Builder().serverUrl(server.url("/graphql").toString()).build()
    }

    @After
    fun tearDown() {
        client.close()
        server.shutdown()
    }

    private fun repo(): ProfileRepositoryImpl {
        val guard = AuthGuard(
            tokenStore,
            SessionRefresher(tokenStore, EndLocalSession(FakeLockCustodyStore(), tokenStore), Provider { client }),
        )
        return ProfileRepositoryImpl(client, guard)
    }

    /** The rows one chronicle page of [nodes] reads, in order. */
    private suspend fun rows(vararg nodes: String): List<RecordRow> {
        val body = """{"data":{"user":{"__typename":"User","id":"u2","chronicle":{
           "__typename":"ChronicleEntryConnection","edges":[${nodes.joinToString(",") { "{\"node\":$it}" }}],
           "pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":null}}}}}"""
        server.enqueue(MockResponse().setBody(body).addHeader("Content-Type", "application/json"))
        return (repo().chronicle("u2", 20, null) as Outcome.Success).value.items
    }

    private fun post(id: String) = """
        {"__typename":"Post","id":"$id","title":{"value":"Post $id"},"content":{"value":"words of $id"},
         "removal":null}
    """.trimIndent()

    /** A comment as a record's leg reads it: on post [onPost], or on a comment (null), which carries no post id. */
    private fun comment(id: String, onPost: String?, removed: Boolean = false): String {
        val target = if (onPost == null) """{"__typename":"Comment"}""" else """{"__typename":"Post","id":"$onPost"}"""
        val removal = if (removed) """{"__typename":"Removal","at":"2026-11-23T09:00:00Z","by":"AUTHOR"}""" else "null"
        val words = if (removed) "null" else "\"words of $id\""
        return """
            {"__typename":"Comment","id":"$id","content":{"value":$words},"removal":$removal,"target":$target}
        """.trimIndent()
    }

    private fun record(id: String, family: String, act: String, target: String, terminal: String = "null") = """
        {"__typename":"Record","id":"$id","family":"$family","act":"$act",
         "targetId":"t","terminalId":null,"landedAt":"2026-11-20T10:00:00Z",
         "pDirected":0.4,"pInterest":0.3,"severed":false,"topic":null,
         "target":$target,"terminal":$terminal}
    """.trimIndent()

    @Test
    fun aTagOrACitationOfACommentLandsOnTheComment() = runTest {
        val (tagged, cited) = rows(
            record("r1", "TAG", "ORDINARY", target = comment("c1", onPost = "p1")),
            record("r2", "REFERENCE", "ORDINARY", target = post("p2"), terminal = comment("c2", onPost = "p1")),
        )

        assertThat(tagged.link).isEqualTo(RecordLink.ToComment("p1", "c1"))
        assertThat(cited.link).isEqualTo(RecordLink.ToComment("p1", "c2"))
    }

    @Test
    fun aRemovedCommentsTagLandsTheSameWayStandingAsItsMark() = runTest {
        val row = rows(record("r1", "TAG", "ORDINARY", target = comment("c3", onPost = "p1", removed = true))).single()

        assertThat(row.snippet).isEqualTo(REMOVED_BY_AUTHOR)
        assertThat(row.link).isEqualTo(RecordLink.ToComment("p1", "c3"))
    }

    // Profile.md:91, :95 (jakob 2026-12-09, 2026-12-11): Commented, and Edited a
    // comment, open the post's detail with its comments sheet landed on that comment.
    @Test
    fun aCommentAndItsEditLandOnTheComment() = runTest {
        val (commented, edited) = rows(
            record("r1", "REVIEW", "GENESIS", target = post("p1"), terminal = comment("c4", onPost = "p1")),
            record("r2", "REVIEW", "ORDINARY", target = post("p1"), terminal = comment("c4", onPost = "p1")),
        )

        assertThat(commented.link).isEqualTo(RecordLink.ToComment("p1", "c4"))
        assertThat(edited.link).isEqualTo(RecordLink.ToComment("p1", "c4"))
    }

    // ProfileOther.md:103, ProfileOtherHeld.md:65 (round 88, H5): a card whose
    // post or comment was removed opens where the card opens for the act —
    // the removal never takes the door away.
    @Test
    fun aRemovedThingsCardOpensWhereItsActOpens() = runTest {
        val removedPost = """
            {"__typename":"Post","id":"p6","title":{"value":null},"content":{"value":null},
             "removal":{"__typename":"Removal","at":"2026-11-23T09:00:00Z","by":"AUTHOR"}}
        """.trimIndent()
        val removedComment = comment("c6", onPost = "p1", removed = true)
        val (published, commented) = rows(
            record("r1", "PUBLISH", "GENESIS", target = removedPost),
            record("r2", "REVIEW", "GENESIS", target = post("p1"), terminal = removedComment),
        )

        assertThat(published.link).isEqualTo(RecordLink.ToPost("p6"))
        assertThat(commented.link).isEqualTo(RecordLink.ToComment("p1", "c6"))
    }

    // Profile.md:85, :93: a published post and its edit open the post; a tag of
    // a post its post, an opinion on a comment its post (ruled by no line).
    @Test
    fun everyOtherActKeepsItsPostsDoor() = runTest {
        val (published, edited, taggedPost, opinion) = rows(
            record("r1", "PUBLISH", "GENESIS", target = post("p1")),
            record("r2", "PUBLISH", "ORDINARY", target = post("p1")),
            record("r3", "TAG", "ORDINARY", target = post("p1")),
            record("r4", "OPINION", "ORDINARY", target = comment("c5", onPost = "p1")),
        )

        assertThat(published.link).isEqualTo(RecordLink.ToPost("p1"))
        assertThat(edited.link).isEqualTo(RecordLink.ToPost("p1"))
        assertThat(taggedPost.link).isEqualTo(RecordLink.ToPost("p1"))
        assertThat(opinion.link).isEqualTo(RecordLink.ToPost("p1"))
    }

    // A reply's root post is not in this read (a backend change, out of this
    // client's reach): its tag or citation row stays inert, never a wrong door.
    @Test
    fun aTagOrACitationOfAReplyStaysInert() = runTest {
        val (tagged, cited) = rows(
            record("r1", "TAG", "ORDINARY", target = comment("c6", onPost = null)),
            record("r2", "REFERENCE", "ORDINARY", target = post("p2"), terminal = comment("c7", onPost = null)),
        )

        assertThat(tagged.link).isNull()
        assertThat(cited.link).isNull()
    }
}
