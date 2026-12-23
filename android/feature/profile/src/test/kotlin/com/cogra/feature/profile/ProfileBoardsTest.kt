// Every path the registry names for the opinions page and a deleted account's
// profile (ProfileStances, ProfileDeleted), each drawn in its own states.

package com.cogra.feature.profile

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import com.cogra.core.designsystem.LocalShowExactValues
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.crypto.Family
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.ProfileFigures
import com.cogra.domain.RecordOpinion
import com.cogra.domain.RecordRow
import com.cogra.domain.stance.HeldOpinion
import com.cogra.domain.stance.OpinionDirection
import com.cogra.domain.stance.OpinionHolder
import com.cogra.domain.stance.StancePair
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.Duration
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class ProfileBoardsTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-10-22T12:00:00Z")
    private var stand by mutableIntStateOf(0)

    /** Each path [board] registers stands in one of [stands], but for those whose name [drawnElsewhere] answers to. */
    private fun everyPathStands(
        board: String,
        drawnElsewhere: (String) -> Boolean,
        vararg stands: @Composable () -> Unit,
    ) {
        compose.setContent {
            CompositionLocalProvider(
                LocalLegalDoors provides LegalDoorsHost(signedOut = true) {},
                LocalShowExactValues provides true,
            ) { key(stand) { stands[stand]() } }
        }
        val worn = stands.indices.flatMap {
            stand = it
            compose.waitForIdle()
            compose.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
                .fetchSemanticsNodes()
                .mapNotNull { node -> node.config.getOrNull(SemanticsProperties.TestTag)?.substringBefore(':') }
        }.toSet()
        val registered = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes").keys().asSequence()
            .filterNot(drawnElsewhere).toSet()
        assertThat(registered).isNotEmpty()
        assertThat(registered - worn).isEmpty()
    }

    private fun opinions(rows: List<HeldOpinion>, direction: OpinionDirection): @Composable () -> Unit = {
        ProfileStancesScreen(
            state = ProfileStancesUiState(
                loading = false,
                profile = testProfile(id = "u1", handle = "ada"),
                direction = direction,
                rows = rows,
            ),
            onBack = {},
            onDirection = {},
            onRefresh = {},
            onOpenPerson = {},
        )
    }

    private fun held(id: String, redacted: Boolean) = HeldOpinion(
        holderId = "addr-$id",
        holder = OpinionHolder(id, id, null, null, redacted = redacted),
        pair = StancePair(0.4, 0.5),
        severed = false,
    )

    @Test
    fun theOpinionsPage() = everyPathStands(
        "ProfileStances",
        { it.startsWith("profileStances.bottomBar") },
        opinions(listOf(held("mira", redacted = false), held("gone", redacted = true)), OpinionDirection.ON),
        opinions(emptyList(), OpinionDirection.BY),
    )

    private val acts = listOf(
        RecordRow("r1", Family.PUBLISH, true, "Hello", null, landedAt = now.minus(Duration.ofDays(9))),
        RecordRow(
            id = "r2",
            family = Family.OPINION,
            genesis = true,
            snippet = null,
            link = null,
            landedAt = now.minus(Duration.ofDays(14)),
            opinion = RecordOpinion(0.5, 0.3, severed = false),
            targetHandle = "sol",
        ),
    )

    private fun deleted(tab: ProfileTab): @Composable () -> Unit = {
        ProfileScreen(
            state = ProfileUiState(
                loading = false,
                tab = tab,
                profile = testProfile(id = "u9", handle = "x7q")
                    .copy(displayName = ModeratedField(null, FieldStatus.REDACTED)),
                figures = ProfileFigures(posts = 7, opinionsOn = 6, opinionsBy = 6),
                posts = listOf(testPost("p1")),
                rows = acts,
            ),
            stanceControl = { _, _, node -> Text("opinion", Modifier.dataNode(node)) },
            profileSavedResult = false,
            onProfileSavedResultConsumed = {},
            onTabChange = {},
            onLoadMore = {},
            onRetry = {},
            onEdit = {},
            onOpenSettings = {},
            onOpenInvites = {},
            onOpenPost = {},
            onBack = {},
            cardsHost = { _, content ->
                content(
                    ProfileCards(
                        post = { post, node -> Text(post.id, Modifier.dataNode(node.keyed(post.id))) },
                        comment = { _, _, _, _ -> },
                    ),
                )
            },
            now = now,
        )
    }

    @Test
    fun aDeletedAccountsProfile() = everyPathStands(
        "ProfileDeleted",
        { path -> NOT_THIS_SCREENS.any(path::startsWith) },
        deleted(ProfileTab.POSTS),
        deleted(ProfileTab.EVERYTHING),
    )

    private companion object {
        val NOT_THIS_SCREENS = listOf(
            // The shell's.
            "profile.bottomBar",
            // The feed's own card and the opinion control, each drawn by its own module.
            "profile.posts.card.",
            "profile.identity.actionRow.stance.",
            // The moment an account went is on no read.
            "profile.identity.removalMark.when",
        )
    }
}
