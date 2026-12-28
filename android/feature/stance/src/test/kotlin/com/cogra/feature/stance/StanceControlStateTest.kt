package com.cogra.feature.stance

import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.stance.localLanding
import com.google.common.truth.Truth.assertThat
import org.junit.Test

/**
 * The holder's state as the control reads it — the landing's `empty` is the
 * trigger split's own reading (round 20, seam 245 ask 20), so the line under
 * the pick and the ask Set raises can never disagree.
 */
class StanceControlStateTest {

    private fun landingOver(records: Int, severed: Boolean) = TargetStance(
        pad = PadMode.STICKY,
        pick = StancePair.Origin,
        standingRaw = StancePair.Origin,
        standingRecords = records,
        standingSevered = severed,
        landing = localLanding(StancePair.Origin, StancePair.Origin),
    ).toControlState(coaching = false, inputMode = StanceInputMode.PAD).landing

    @Test
    fun aZeroLandingWithNoRecordIsTheEmptySigns() {
        assertThat(landingOver(records = 0, severed = false)?.empty).isTrue()
    }

    @Test
    fun aZeroLandingOverAWalkedBackBundleIsTheEmptySigns() {
        assertThat(landingOver(records = 2, severed = true)?.empty).isTrue()
    }

    // PadFailed.md:5, SeveranceConfirm.md:35, EmptySignConfirm.md:37: which of
    // the two lines stands is the holder's to know and the control's to say.
    @Test
    fun anAnsweredRefusalReachesThePadAndBothItsDialogs() {
        val quote = SeveranceQuote(
            target = StanceTarget.Node("post-1"),
            standing = StancePair(0.5, 0.5),
            raw = StancePair(0.5, 0.5),
            records = 1,
            alreadySevered = false,
            bundleRecords = 1,
        )
        val control = TargetStance(
            failed = true,
            refused = true,
            severance = SeveranceState(quote, fromPick = false, failed = true, refused = true),
            emptySign = EmptySignState(failed = true, refused = true),
        ).toControlState(coaching = false, inputMode = StanceInputMode.PAD)
        assertThat(control.refused).isTrue()
        assertThat(control.severance?.refused).isTrue()
        assertThat(control.emptySign?.refused).isTrue()
    }

    // PadStanding.md (round 21): over the standing an empty sign left, a (0, 0)
    // landing is the walk-back's again — that record stands.
    @Test
    fun aZeroLandingOverAnEmptySignsStandingIsTheWalkBacks() {
        val landing = landingOver(records = 1, severed = false)
        assertThat(landing?.empty).isFalse()
        assertThat(landing?.severance).isTrue()
    }
}
