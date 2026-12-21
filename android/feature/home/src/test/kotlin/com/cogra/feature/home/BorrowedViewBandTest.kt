package com.cogra.feature.home

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.test.core.app.ApplicationProvider
import com.cogra.core.designsystem.BannerInset
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import com.cogra.core.designsystem.R as DesignSystemR

/**
 * Which reading of the borrowed-view band a given reader sees
 * (`design/readme.md` §13). The copy is read out of the resources rather
 * than transcribed here: what these pin is which of the ruled readings
 * shows, not the words themselves — those are pinned once, in the design
 * system's own atom test.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h914dp")
class BorrowedViewBandTest {

    private companion object {
        val STRIP = 411.dp
    }

    @get:Rule
    val compose = createComposeRule()

    private val context: Context = ApplicationProvider.getApplicationContext()

    private val vantage = ActorRef(id = "a1", handle = "genesis_mod", displayName = "Genesis Moderator")

    private fun render(
        state: BorrowedViewUiState,
        onSignInOrJoin: () -> Unit = {},
    ) {
        compose.setContent { BorrowedViewBanner(state, onSignInOrJoin) }
    }

    /**
     * The guest reading invites and carries the shell's one
     * sign-in-or-join entry — the band subsumes the guest notice.
     */
    @Test
    fun aSignedOutReaderIsToldWhoseViewTheyBrowseFromAndOfferedTheWayIn() {
        var joining = false
        render(
            BorrowedViewUiState(
                loading = false,
                vantage = vantage,
                reading = BorrowedViewReading.JOIN,
            ),
            onSignInOrJoin = { joining = true },
        )

        compose.onNodeWithTag("feed.borrowedViewBand.line").assertTextEquals(
            context.getString(DesignSystemR.string.borrowed_view_join, "genesis_mod"),
        )
        compose.onNodeWithTag("feed.borrowedViewBand.action").performClick()
        assertThat(joining).isTrue()
    }

    /**
     * An applicant borrows the same way but can do nothing about it, so
     * their line says what is already under way and the action drops.
     * The band must be there from the moment the account exists — before
     * the email is verified, before the application lands — which is the
     * state a fresh account is in and the defect this pins.
     */
    @Test
    fun anApplicantSeesTheirInvitersViewNamedWithNoActionBeside() {
        render(
            BorrowedViewUiState(
                loading = false,
                vantage = ActorRef(id = "a2", handle = "mira", displayName = "Mira Voss"),
                reading = BorrowedViewReading.APPLICANT,
            ),
        )

        compose.onNodeWithTag("home_borrowed_view_line").assertTextEquals(
            context.getString(DesignSystemR.string.borrowed_view_applicant, "mira"),
        )
        compose.onNodeWithTag("home_borrowed_view_action").assertDoesNotExist()
    }

    /**
     * Landing grants membership; the member's first signed opinion, toward
     * anyone, is what gives them a view of their own (VouchBack.md:13,
     * :21). Until then the band names the vantage and asks for nothing
     * (:17) — and it is the registered band, wearing the board's paths.
     */
    @Test
    fun theLandedMembersBandSaysTheFirstOpinionStartsTheirOwn() {
        render(
            BorrowedViewUiState(
                loading = false,
                vantage = ActorRef(id = "a2", handle = "mira", displayName = "Mira Voss"),
                reading = BorrowedViewReading.MEMBER,
            ),
        )

        compose.onNodeWithTag("feed.borrowedViewBand.line").assertTextEquals(
            "Browsing from @mira's view — your first opinion starts your own.",
        )
        compose.onNodeWithTag("feed.borrowedViewBand").assertExists()
        compose.onNodeWithTag("feed.borrowedViewBand.avatar", useUnmergedTree = true).assertExists()
        // The member's band carries no action.
        compose.onNodeWithTag("feed.borrowedViewBand.action").assertDoesNotExist()
    }

    private fun inTheBannerStrip(state: BorrowedViewUiState) {
        compose.setContent {
            Box(Modifier.width(STRIP).padding(horizontal = BannerInset)) { BorrowedViewBanner(state) {} }
        }
    }

    /**
     * FeedBare draws the guest's band edge to edge, its avatar on the 24
     * gutter and its `sm` text button 32 tall, so the band stands 44.
     */
    @Test
    fun theGuestsBandEscapesTheStripAndStandsAsFeedBareDrawsIt() {
        inTheBannerStrip(BorrowedViewUiState(loading = false, vantage = vantage, reading = BorrowedViewReading.JOIN))
        val band = compose.onNodeWithTag("feed.borrowedViewBand").getUnclippedBoundsInRoot()
        assertThat(band.left).isEqualTo(0.dp)
        assertThat(band.right).isEqualTo(STRIP)
        val avatar = compose.onNodeWithTag("feed.borrowedViewBand.avatar", useUnmergedTree = true)
            .getUnclippedBoundsInRoot()
        assertThat(avatar.left).isEqualTo(24.dp)
        compose.onNodeWithTag("feed.borrowedViewBand.action", useUnmergedTree = true).assertHeightIsEqualTo(32.dp)
        // The row is the taller of its line and the 32 action, and the band's
        // 12 under it: 44 on FeedBare, whose line wraps to 32 (text widths are
        // the emulator's to measure, not Robolectric's).
        val line = compose.onNodeWithTag("feed.borrowedViewBand.line").getUnclippedBoundsInRoot()
        assertThat(band.height).isEqualTo(maxOf(line.height, 32.dp) + 12.dp)
    }

    /** VouchBack.jsx draws the member's band as FeedBare draws the guest's: edge to edge, the avatar 24 in. */
    @Test
    fun theMembersBandEscapesTheStripAsVouchBackDrawsIt() {
        inTheBannerStrip(
            BorrowedViewUiState(
                loading = false,
                vantage = ActorRef(id = "a2", handle = "mira", displayName = "Mira Voss"),
                reading = BorrowedViewReading.MEMBER,
            ),
        )
        val avatar = compose.onNodeWithTag("feed.borrowedViewBand.avatar", useUnmergedTree = true)
            .getUnclippedBoundsInRoot()
        assertThat(avatar.left).isEqualTo(24.dp)
        val band = compose.onNodeWithTag("feed.borrowedViewBand").getUnclippedBoundsInRoot()
        assertThat(band.left).isEqualTo(0.dp)
        assertThat(band.right).isEqualTo(STRIP)
    }

    /**
     * A null vantage is the contract saying this reader's view is their
     * own — the landed member — and the band leaving is the rule, not a
     * gap in the data.
     */
    @Test
    fun aReaderWithTheirOwnViewGetsNoBand() {
        render(
            BorrowedViewUiState(
                loading = false,
                vantage = null,
                reading = BorrowedViewReading.MEMBER,
            ),
        )

        compose.onNodeWithTag("home_borrowed_view").assertDoesNotExist()
    }

    /** Nothing is named while the read is still out. */
    @Test
    fun nothingShowsWhileTheVantageIsStillLoading() {
        render(BorrowedViewUiState(loading = true, vantage = vantage))

        compose.onNodeWithTag("home_borrowed_view").assertDoesNotExist()
    }

    // The wording follows the reader's own state; the vantage says only
    // whose view it is. An unknown state takes the weaker claim.
    @Test
    fun theReadingFollowsTheSessionAndTheAccountState() {
        assertThat(readingFor(signedIn = false, accountState = null))
            .isEqualTo(BorrowedViewReading.JOIN)
        assertThat(readingFor(signedIn = false, accountState = AccountState.MEMBER))
            .isEqualTo(BorrowedViewReading.JOIN)
        assertThat(readingFor(signedIn = true, accountState = AccountState.APPLICANT))
            .isEqualTo(BorrowedViewReading.APPLICANT)
        assertThat(readingFor(signedIn = true, accountState = AccountState.MEMBER))
            .isEqualTo(BorrowedViewReading.MEMBER)
        assertThat(readingFor(signedIn = true, accountState = null))
            .isEqualTo(BorrowedViewReading.APPLICANT)
        assertThat(readingFor(signedIn = true, accountState = AccountState.UNKNOWN))
            .isEqualTo(BorrowedViewReading.APPLICANT)
    }
}
