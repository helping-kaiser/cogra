package com.cogra.feature.content

import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.testing.testPost
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The post detail's way back names its origin by the table in
 * `design/readme.md` (PostDetail.md:75): from the feed and from a link, which
 * name none, it reads `Back to feed`.
 */
@RunWith(RobolectricTestRunner::class)
class DetailBackLabelTest {

    @get:Rule
    val compose = createComposeRule()

    private fun arrowReads(label: String, from: String? = null) {
        compose.setContent {
            PostDetailScreen(
                state = PostDetailUiState(loading = false, post = testPost("p1")),
                viewerId = null,
                onRefresh = {},
                onReveal = { _, _ -> },
                onEdit = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = {},
                commentsSheet = {},
                backDescription = postOriginBack(from),
            )
        }
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals(label)
    }

    // "the feed, in any of its states | `Back to feed`", "nowhere — a link | `Back to feed`"
    @Test
    fun aPostWithNoOriginNamedReadsBackToFeed() = arrowReads("Back to feed")

    // PostDetail.md:81, ComposeDetailsReused.md:19.
    @Test
    fun aPostOpenedFromTheComposersMarkerReadsBackToYourDraft() = arrowReads("Back to your draft", POST_FROM_DRAFT)

    @Test
    fun aNamedOriginWins() = arrowReads("Back to Saved", from = "saved")
}
