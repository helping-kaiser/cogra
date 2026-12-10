// THE READER'S OWN CARDS JOIN THE SEEN RECORD AS ANY OTHERS DO (History.md:5,
// :7): an own post wholly in view is reported seen, landed or still settling —
// no author filter stands between the list and History. The view model's half
// is `FeedViewModelTest.theReadersOwnCardsGoOutAsAnyOthers`, the profile's
// `ProfileOwnCardsSeenTest`. web's twin defect: ht-a 1.3.15.

package com.cogra.feature.content

import androidx.compose.ui.test.junit4.createComposeRule
import com.cogra.domain.ActorRef
import com.cogra.domain.Landing
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h2400dp")
class OwnCardsSeenTest {

    @get:Rule
    val compose = createComposeRule()

    private val me = ActorRef("u1", "me")
    private val reported = mutableListOf<String>()

    @Test
    fun theReadersOwnPostsLandedAndSettlingAreReportedSeen() {
        val posts = listOf(
            testPost("own-landed", author = me),
            testPost("own-settling", author = me, landing = Landing.Pending),
            testPost("other", author = ActorRef("u2", "ada")),
        )
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false, posts = posts),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                viewerId = me.id,
                onCardsSeen = { reported += it },
            )
        }
        compose.waitForIdle()

        assertThat(reported.distinct()).containsExactly("own-landed", "own-settling", "other").inOrder()
    }
}
