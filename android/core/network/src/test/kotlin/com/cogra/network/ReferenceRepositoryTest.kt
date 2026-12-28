// The reference repository against a MockWebServer through the real
// generated Apollo client: the finder's lookup and its polymorphic
// candidate mapping, the standalone citation with its two parameters,
// and the withdrawal whose batch length is the gesture's cost.

package com.cogra.network

import com.cogra.domain.Outcome
import com.cogra.domain.ReferenceContentKind
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.references.REFERENCE_DEFAULT_RELEVANCE
import com.cogra.domain.references.REFERENCE_DEFAULT_SUPPORT
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.ReferenceRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

class ReferenceRepositoryTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = ReferenceRepositoryImpl(api.client, api.guard())

    @Test
    fun theFinderMapsAProfileCandidateToAMention() = runTest {
        api.enqueue(
            """{"data":{"referenceCandidates":[{"__typename":"ReferenceCandidate",
            "target":{"__typename":"User","id":"u1","handle":"ada",
            "displayName":{"__typename":"ModeratedText","value":"Ada"}},
            "targetId":"u1"}]}}""",
        )
        val outcome = repo().referenceCandidates("@ada")
        val candidate = (outcome as Outcome.Success).value.single()
        assertThat(candidate.targetId).isEqualTo("u1")
        assertThat(candidate.target)
            .isEqualTo(ReferenceTargetView.Profile("u1", "ada", "Ada"))
    }

    @Test
    fun theFinderMapsAPostCandidateWithItsAuthorAndTitle() = runTest {
        api.enqueue(
            """{"data":{"referenceCandidates":[{"__typename":"ReferenceCandidate",
            "target":{"__typename":"Post","id":"p1",
            "title":{"__typename":"ModeratedText","value":"On latency","status":"VISIBLE"},
            "content":{"__typename":"ModeratedText","value":"Body","status":"VISIBLE"},
            "author":{"__typename":"User","id":"u1","handle":"ada",
            "displayName":{"__typename":"ModeratedText","value":"Ada"}},
            "createdAt":"2026-10-25T10:00:00Z","attachmentsStatus":"NORMAL","attachments":[]},
            "targetId":"p1"}]}}""",
        )
        val outcome = repo().referenceCandidates("p1")
        val target = (outcome as Outcome.Success).value.single().target
        assertThat(target).isInstanceOf(ReferenceTargetView.Content::class.java)
        val content = target as ReferenceTargetView.Content
        assertThat(content.kind).isEqualTo(ReferenceContentKind.POST)
        assertThat(content.title).isEqualTo("On latency")
        assertThat(content.authorHandle).isEqualTo("ada")
    }

    /**
     * A comment is read inside the post that carries it and has no
     * permalink, so the candidate carries that post walked up from the
     * comment's own target.
     */
    @Test
    fun aCommentCandidateCarriesThePostThatContainsIt() = runTest {
        api.enqueue(
            """{"data":{"referenceCandidates":[{"__typename":"ReferenceCandidate",
            "target":{"__typename":"Comment","id":"c1",
            "content":{"__typename":"ModeratedText","value":"A remark","status":"VISIBLE"},
            "author":{"__typename":"User","id":"u1","handle":"ada",
            "displayName":{"__typename":"ModeratedText","value":"Ada"}},
            "target":{"__typename":"Post","id":"p1"},"createdAt":"2026-10-25T10:00:00Z"},
            "targetId":"c1"}]}}""",
        )
        val outcome = repo().referenceCandidates("c1")
        val content =
            (outcome as Outcome.Success).value.single().target as ReferenceTargetView.Content
        assertThat(content.kind).isEqualTo(ReferenceContentKind.COMMENT)
        assertThat(content.containingPostId).isEqualTo("p1")
    }

    /** A reply to a reply: the walk goes one level further. */
    @Test
    fun aNestedCommentCandidateWalksTwoLevelsToItsPost() = runTest {
        api.enqueue(
            """{"data":{"referenceCandidates":[{"__typename":"ReferenceCandidate",
            "target":{"__typename":"Comment","id":"c2",
            "content":{"__typename":"ModeratedText","value":"A reply","status":"VISIBLE"},
            "author":null,
            "target":{"__typename":"Comment","id":"c1",
            "target":{"__typename":"Post","id":"p1"}},"createdAt":"2026-10-25T10:00:00Z"},
            "targetId":"c2"}]}}""",
        )
        val outcome = repo().referenceCandidates("c2")
        val content =
            (outcome as Outcome.Success).value.single().target as ReferenceTargetView.Content
        assertThat(content.containingPostId).isEqualTo("p1")
    }

    /**
     * An unresolvable query is an empty list, never a refusal: the
     * finder runs on every keystroke, so most of what it is asked is a
     * prefix of something still being typed.
     */
    @Test
    fun anUnresolvableFinderQueryIsAnEmptyListNotARefusal() = runTest {
        api.enqueue("""{"data":{"referenceCandidates":[]}}""")
        val outcome = repo().referenceCandidates("ad")
        assertThat((outcome as Outcome.Success).value).isEmpty()
    }

    private fun postCandidate(attachmentsStatus: String, attachments: String) =
        """{"data":{"referenceCandidates":[{"__typename":"ReferenceCandidate",
        "target":{"__typename":"Post","id":"p1",
        "title":{"__typename":"ModeratedText","value":"Salt maps","status":"VISIBLE"},
        "content":{"__typename":"ModeratedText","value":null,"status":"VISIBLE"},
        "author":{"__typename":"User","id":"u1","handle":"sol",
        "displayName":{"__typename":"ModeratedText","value":"Sol"}},
        "createdAt":"2026-10-25T10:00:00Z","attachmentsStatus":"$attachmentsStatus",
        "attachments":$attachments},
        "targetId":"p1"}]}}"""

    /** ReferencePicker.jsx: the picker row reads the post's age and wears its cover. */
    @Test
    fun thePickerReadsAPostsAgeAndItsPictureAsTheCover() = runTest {
        api.enqueue(
            postCandidate(
                "NORMAL",
                """[{"__typename":"MediaAttachment","id":"m1","url":"https://media/p.webp",
                "status":"NORMAL","mimeType":"image/webp","coverMedia":null}]""",
            ),
        )
        val content = (repo().referenceCandidates("salt") as Outcome.Success).value.single().target
            as ReferenceTargetView.Content
        assertThat(content.createdAt).isEqualTo(java.time.Instant.parse("2026-10-25T10:00:00Z"))
        assertThat(content.coverUrl).isEqualTo("https://media/p.webp")
    }

    @Test
    fun aClipsStillIsItsCoverAndAVeiledGalleryHasNone() = runTest {
        api.enqueue(
            postCandidate(
                "NORMAL",
                """[{"__typename":"MediaAttachment","id":"m1","url":"https://media/c.mp4",
                "status":"NORMAL","mimeType":"video/mp4",
                "coverMedia":{"__typename":"MediaAttachment","url":"https://media/c.webp","status":"NORMAL"}}]""",
            ),
        )
        val clip = (repo().referenceCandidates("salt") as Outcome.Success).value.single().target
            as ReferenceTargetView.Content
        assertThat(clip.coverUrl).isEqualTo("https://media/c.webp")

        api.enqueue(
            postCandidate(
                "SENSITIVE",
                """[{"__typename":"MediaAttachment","id":"m1","url":"https://media/p.webp",
                "status":"NORMAL","mimeType":"image/webp","coverMedia":null}]""",
            ),
        )
        val veiled = (repo().referenceCandidates("salt") as Outcome.Success).value.single().target
            as ReferenceTargetView.Content
        assertThat(veiled.coverUrl).isNull()
    }

    /** ReferencePicker.md: Done re-queries "with the staged kinds"; none narrows nothing. */
    @Test
    fun theFiltersKindsRideTheWireAndNoneSendsNone() = runTest {
        api.enqueue("""{"data":{"referenceCandidates":[]}}""")
        repo().referenceCandidates("salt", kinds = setOf(FeedKind.PROFILE, FeedKind.POST))
        assertThat(api.server.takeRequest().body.readUtf8()).contains("\"kinds\":[\"POST\",\"USER\"]")

        api.enqueue("""{"data":{"referenceCandidates":[]}}""")
        repo().referenceCandidates("salt")
        assertThat(api.server.takeRequest().body.readUtf8()).doesNotContain("\"kinds\"")
    }

    @Test
    fun prepareReferenceSendsTheArtifactAndTargetOnTheWire() = runTest {
        api.enqueue(
            """{"data":{"prepareReference":{"__typename":"PreparePayload",
            "writes":[],"userErrors":[]}}}""",
        )
        // Untouched sliders still state their pre-fill: both values are
        // required on the wire and the server fills nothing in.
        repo().prepareReference(
            artifact = "p1",
            target = "u1",
            relevance = REFERENCE_DEFAULT_RELEVANCE,
            support = REFERENCE_DEFAULT_SUPPORT,
        )
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"artifact\":\"p1\"")
        assertThat(body).contains("\"target\":\"u1\"")
        assertThat(body).contains("\"relevance\":0.1")
        assertThat(body).contains("\"support\":0.1")
    }

    @Test
    fun prepareReferenceCarriesBothParametersWhenTheSlidersWereUsed() = runTest {
        api.enqueue(
            """{"data":{"prepareReference":{"__typename":"PreparePayload",
            "writes":[],"userErrors":[]}}}""",
        )
        repo().prepareReference(artifact = "p1", target = "u1", relevance = 0.8, support = -0.3)
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"relevance\":0.8")
        assertThat(body).contains("\"support\":-0.3")
    }

    /**
     * The withdrawal's batch length is the gesture's cost — a citation
     * revised upward several times needs more than one counter-record
     * to walk back, which is why the server assembles it.
     */
    @Test
    fun aWithdrawalReturnsEveryCounterRecordTheBundleNeeds() = runTest {
        api.enqueue(
            """{"data":{"prepareReferenceWithdrawal":{"__typename":"PreparePayload","writes":[
            {"__typename":"PreparedWrite","id":"w1","family":"REFERENCE",
             "canonicalProposal":"AA==","gcAfterEpochs":10},
            {"__typename":"PreparedWrite","id":"w2","family":"REFERENCE",
             "canonicalProposal":"AA==","gcAfterEpochs":10},
            {"__typename":"PreparedWrite","id":"w3","family":"REFERENCE",
             "canonicalProposal":"AA==","gcAfterEpochs":10}],"userErrors":[]}}}""",
        )
        val outcome = repo().prepareReferenceWithdrawal(artifact = "p1", target = "u1")
        assertThat((outcome as Outcome.Success).value).hasSize(3)
    }

    // -- A card's citations, read by id when its sheet opens (api-spec.md "Query budgets") --

    private fun claimJson(handle: String) =
        """{"__typename":"ReferenceClaim",
            "target":{"__typename":"User","id":"user-$handle","handle":"$handle",
            "displayName":{"__typename":"ModeratedText","value":null}},
            "targetId":"l1-$handle","relevance":0.1,"support":0.2,"withdrawalCost":1,
            "rawRelevance":0.1,"rawSupport":0.2,"pending":false}"""

    @Test
    fun aPostsCitationsAreReadByItsId() = runTest {
        api.enqueue(
            """{"data":{"post":{"__typename":"Post","id":"p1",
            "references":[${claimJson("ada")},${claimJson("mira")},${claimJson("sol")}]}}}""",
        )
        val rows = (repo().referencesOf(ReferenceContentKind.POST, "p1") as Outcome.Success).value
        assertThat(rows?.map { it.targetId }).containsExactly("l1-ada", "l1-mira", "l1-sol").inOrder()
        assertThat(rows?.first()?.target).isEqualTo(ReferenceTargetView.Profile("user-ada", "ada", null))
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"operationName\":\"PostReferences\"")
        assertThat(body).contains("\"id\":\"p1\"")
    }

    @Test
    fun aCommentsCitationsAreReadByItsId() = runTest {
        api.enqueue("""{"data":{"comment":{"__typename":"Comment","id":"c1","references":[${claimJson("ada")}]}}}""")
        val rows = (repo().referencesOf(ReferenceContentKind.COMMENT, "c1") as Outcome.Success).value
        assertThat(rows?.single()?.targetId).isEqualTo("l1-ada")
        assertThat(api.server.takeRequest().body.readUtf8()).contains("\"operationName\":\"CommentReferences\"")
    }

    @Test
    fun aNodeGoneSinceTheCardWasDrawnIsNull() = runTest {
        api.enqueue("""{"data":{"post":null}}""")
        assertThat((repo().referencesOf(ReferenceContentKind.POST, "gone") as Outcome.Success).value).isNull()
    }
}
