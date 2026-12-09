// THE READER'S OWN CARDS JOIN THE SEEN RECORD AS ANY OTHERS DO (History.md:7,
// :11): on the own profile, a post still settling, a landed one and an own
// comment wholly in view are each reported seen — no author filter stands
// between the list and History. The feed's half is `OwnCardsSeenTest`.

package com.cogra.feature.profile

import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import com.cogra.core.designsystem.dataNode
import com.cogra.domain.ActorRef
import com.cogra.domain.Landing
import com.cogra.domain.ProfileComment
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ProfileOwnCardsSeenTest {

    @get:Rule
    val compose = createComposeRule()

    private val me = ActorRef("u1", "jakob")
    private val reported = mutableListOf<String>()

    /** The shell's cards, stood in: a line wearing the node the screen hands it. */
    private val cardsDrawn: ProfileCardsHost = { _, content ->
        content(
            ProfileCards(
                post = { post, node -> Text(post.id, Modifier.dataNode(node.keyed(post.id))) },
                comment = { listed, node, _, _ ->
                    Text(listed.comment.id, Modifier.dataNode(node.keyed(listed.comment.id)))
                },
            ),
        )
    }

    private fun render(state: ProfileUiState) {
        compose.setContent {
            ProfileScreen(
                state = state,
                profileSavedResult = false,
                onProfileSavedResultConsumed = {},
                onTabChange = {},
                onLoadMore = {},
                onRetryPage = {},
                onRetry = {},
                onEdit = {},
                onOpenSettings = {},
                onOpenInvites = {},
                onOpenPost = {},
                onBack = null,
                cardsHost = cardsDrawn,
                seen = ProfileSeen(onCardsSeen = { reported += it }),
                now = Instant.parse("2026-12-09T12:00:00Z"),
            )
        }
        compose.waitForIdle()
    }

    private fun own(tab: ProfileTab) = ProfileUiState(
        loading = false,
        profile = testProfile(id = me.id, handle = me.handle),
        own = true,
        tab = tab,
    )

    @Test
    fun theOwnProfilesPostsSettlingAndLandedAreReportedSeen() {
        render(
            own(ProfileTab.POSTS).copy(
                posts = listOf(
                    testPost("own-settling", author = me, landing = Landing.Pending),
                    testPost("own-landed", author = me),
                ),
            ),
        )
        assertThat(reported.distinct()).containsExactly("own-settling", "own-landed").inOrder()
    }

    @Test
    fun theOwnProfilesCommentsAreReportedSeen() {
        render(
            own(ProfileTab.COMMENTS).copy(
                comments = listOf(
                    ProfileComment(testComment("own-settling-c", author = me, landing = Landing.Pending), null, "p1"),
                    ProfileComment(testComment("own-landed-c", author = me), null, "p1"),
                ),
            ),
        )
        assertThat(reported.distinct()).containsExactly("own-settling-c", "own-landed-c").inOrder()
    }
}
