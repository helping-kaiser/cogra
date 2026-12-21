package com.cogra.feature.content

import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** `reel.caption.pending` (Reel.md:71-75): what a pick kept on the clip's post waits on. */
class StreamPendingTest {

    /** :71 — kept with the key not on this device: `Waiting for your key`. */
    @Test
    fun aKeptPickWithTheKeyElsewhereWaitsForTheKey() {
        assertThat(streamPending(listOf(kept("p1")), "p1", keyHere = false)).isEqualTo(StreamPending.KEY)
    }

    /** :73 — kept with the key here: `Waiting for your review`. */
    @Test
    fun aKeptPickWithTheKeyHereWaitsForTheReview() {
        assertThat(streamPending(listOf(kept("p1")), "p1", keyHere = true)).isEqualTo(StreamPending.REVIEW)
    }

    /** :75 — no pick kept on this post: no line, whatever is kept elsewhere. */
    @Test
    fun noPickKeptOnThePostStandsNoLine() {
        assertThat(streamPending(listOf(kept("p2")), "p1", keyHere = false)).isNull()
        assertThat(streamPending(emptyList(), "p1", keyHere = true)).isNull()
        assertThat(streamPending(listOf(kept("p1", KeptFamily.APPROVAL)), "p1", keyHere = false)).isNull()
    }

    private fun kept(id: String, family: KeptFamily = KeptFamily.OPINION) = KeptPick(
        target = StanceTarget.Node(id),
        pick = StancePair(0.1, 0.1),
        family = family,
        kind = StanceKind.POST,
        keptAt = 0,
    )
}
