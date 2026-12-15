// The trace's words and figures, read off one answer (FeedEntry.md,
// RankPath.md, RankHop.md, RankRecords.md; copy-voice, *The score drill-down*).
// Names follow the packet's test list (score-readout §9); the web's twin is
// `trace-model.test.ts`, and both say the same words.

package com.cogra.domain.score

import com.cogra.domain.testing.TraceCast
import com.cogra.domain.testing.TraceCast.MIRA
import com.cogra.domain.testing.TraceCast.NOW
import com.cogra.domain.testing.TraceCast.POST_CREATED
import com.cogra.domain.testing.TraceCast.SOL
import com.cogra.domain.testing.TraceCast.borrowedAnswer
import com.cogra.domain.testing.TraceCast.clippedAnswer
import com.cogra.domain.testing.TraceCast.ownAnswer
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class TraceWordsTest {

    private val own = TraceContext(
        viewer = SOL.id,
        borrowed = false,
        named = TraceCast.NAMED,
        targetKind = TraceThingKind.POST,
        targetCreatedAt = POST_CREATED,
        now = NOW,
    )
    private val borrowed = own.copy(viewer = MIRA.id, borrowed = true)

    private fun cents(value: String): Long = roundCents(value.replace("−", "-").toDouble())

    private fun LevelOne.sum(): Long = drawn.sumOf { cents(it.value) } + (more?.let { cents(it.value) } ?: 0L)

    // ── Level one ────────────────────────────────────────────────────────

    @Test
    fun `the strongest four stand drawn and the rest ride one quiet row`() {
        val level = ownAnswer().levelOne(unfolded = false)
        assertThat(level.drawn.map { it.value }).containsExactly("+6.80", "+4.20", "+2.60", "+1.10").inOrder()
        assertThat(level.more).isEqualTo(MorePaths(2, "+0.50"))
        assertThat(morePathsLabel(2)).isEqualTo("2 more paths")
        assertThat(morePathsLabel(1)).isEqualTo("1 more path")
    }

    @Test
    fun `the drawn paths and the quiet row add up to the trace's own score, folded or not`() {
        assertThat(ownAnswer().levelOne(unfolded = false).sum()).isEqualTo(1520L)
        val unfolded = ownAnswer().levelOne(unfolded = true)
        assertThat(unfolded.more).isNull()
        assertThat(unfolded.drawn).hasSize(6)
        assertThat(unfolded.sum()).isEqualTo(1520L)
    }

    @Test
    fun `a trace whose figure differs from the card's sums to its own figure`() {
        // The card wore 15.20 from the feed fetch; the live paths sum to 14.70.
        val base = ownAnswer()
        val live = TraceAnswer(14.7, base.paths.mapIndexed { i, p -> if (i == 0) p.copy(contribution = 6.3) else p })
        assertThat(live.levelOne(unfolded = false).sum()).isEqualTo(1470L)
    }

    @Test
    fun `the paths stand in extraction order, never re-sorted`() {
        val base = ownAnswer().paths
        val answer = TraceAnswer(1.0, listOf(base[0].copy(contribution = -0.5), base[1].copy(contribution = 1.5)))
        assertThat(answer.levelOne(unfolded = false).drawn.map { it.value }).containsExactly("−0.50", "+1.50").inOrder()
    }

    @Test
    fun `a path reads the same value on the list and on its own level`() {
        assertThat(ownAnswer().pathValue(0)).isEqualTo("+6.80")
        assertThat(ownAnswer().pathValue(5)).isEqualTo("+0.20")
    }

    @Test
    fun `the note names the view the paths start from`() {
        assertThat(levelOneNote(own, null)).isEqualTo("Every path here starts with an opinion you gave.")
        assertThat(levelOneNote(borrowed, "mira")).isEqualTo("Every path here starts with an opinion @mira gave.")
    }

    // ── A path's trace ───────────────────────────────────────────────────

    @Test
    fun `the path trace speaks you, then the handle, then what reached you`() {
        val ada = ownAnswer().paths[0]
        assertThat(spokenTrace(ada, own)).isEqualTo("You, then @ada, then what reached you")
        assertThat(throughLine(ada, own)).isEqualTo("Through @ada")
        assertThat(pathPeople(ada).map { it?.handle }).containsExactly("sol", "ada").inOrder()
    }

    @Test
    fun `a multi-hop trace speaks several steps`() {
        val kelWren = ownAnswer().paths[3]
        assertThat(spokenTrace(kelWren, own)).isEqualTo("You, then several steps, then what reached you")
        assertThat(throughLine(kelWren, own)).isEqualTo("Through @kel and @wren")
    }

    @Test
    fun `a borrowed trace leads with the lender's handle, never You`() {
        assertThat(spokenTrace(borrowedAnswer().paths[0], borrowed))
            .isEqualTo("@mira, then @ada, then what reached you")
    }

    // ── Level two ────────────────────────────────────────────────────────

    @Test
    fun `each family reads its drawn step title, naming no giver — opinion and publish`() {
        val ada = ownAnswer().paths[0]
        val steps = ada.steps()
        assertThat(steps).hasSize(2)
        assertThat(stepTitle(ada, steps[0], own)).isEqualTo("Your opinion of @ada")
        // RankPath.md:21-25: a step another person gave names no giver.
        assertThat(stepTitle(ada, steps[1], own)).isEqualTo("Published it")
    }

    @Test
    fun `a borrowed step reads in the other person's form, naming no giver`() {
        val lent = borrowedAnswer().paths[0]
        assertThat(stepTitle(lent, lent.steps()[0], borrowed)).isEqualTo("Opinion of @ada")
    }

    @Test
    fun `the second line counts the opinions behind it, and the author's publish says whose rides the post`() {
        val ada = ownAnswer().paths[0]
        val steps = ada.steps()
        assertThat(stepSecondLine(ada, steps[0], own)).isEqualTo("2 opinions behind it")
        assertThat(stepSecondLine(ada, steps[1], own)).isEqualTo("@ada's own opinion rides the post")
    }

    @Test
    fun `the author's publish is a step aged as the post, and the path's newest age is its last step's`() {
        val ada = ownAnswer().paths[0]
        assertThat(stepAge(ada, ada.steps()[1], own)).isEqualTo("2h")
        assertThat(pathNewest(ada, own)).isEqualTo("2h")
        assertThat(stepAge(ada, ada.steps()[0], own)).isEqualTo("8d")
    }

    @Test
    fun `a two-legged record reads as one step naming what it passed`() {
        val review = TraceCast.reviewPath()
        val steps = review.steps()
        assertThat(steps).hasSize(2)
        assertThat(steps[1].through).containsExactly(2)
        assertThat(stepTitle(review, steps[1], own)).isEqualTo("Replied to it")
        assertThat(stepNoteTitle(review, steps[1], own)).isEqualTo("@ada replied to it")
    }

    @Test
    fun `a T-leg hop shows the T leg's pair, not the actor's`() {
        val review = TraceCast.reviewPath()
        val pairs = memberPairs(review, review.steps()[1]).map { it.pDirected to it.pInterest }
        assertThat(pairs).containsExactly(0.3 to 0.1)
    }

    // ── Level three ──────────────────────────────────────────────────────

    @Test
    fun `the note names the step by its giver alone, by handle`() {
        val ada = ownAnswer().paths[0]
        val steps = ada.steps()
        // RankHop.md:7, :11 and the board's `feedEntry.note`: no place clause.
        assertThat(stepNoteTitle(ada, steps[0], own)).isEqualTo("Your opinion of @ada")
        assertThat(stepNoteTitle(ada, steps[1], own)).isEqualTo("@ada published it")
        val lent = borrowedAnswer().paths[0]
        assertThat(stepNoteTitle(lent, lent.steps()[0], borrowed)).isEqualTo("@mira's opinion of @ada")
    }

    // RankHop.md:11 (jakob 2026-12-07, point 6 (a)): the reader's own step of
    // another family in the reader's own voice, in their own feed.
    @Test
    fun `the reader's own step of another family reads in the reader's voice`() {
        val asAda = own.copy(viewer = TraceCast.ADA.id)
        val ada = ownAnswer().paths[0]
        assertThat(stepNoteTitle(ada, ada.steps()[1], asAda)).isEqualTo("You published it")
        assertThat(stepTitle(ada, ada.steps()[1], asAda)).isEqualTo("Published it")
        val review = TraceCast.reviewPath()
        assertThat(stepNoteTitle(review, review.steps()[1], asAda)).isEqualTo("You replied to it")
        val comment = asAda.copy(targetKind = TraceThingKind.COMMENT)
        assertThat(stepNoteTitle(ada, ada.steps()[1], comment)).isEqualTo("You wrote it")
        assertThat(stepTitle(ada, ada.steps()[1], comment)).isEqualTo("Wrote it")
        val feeling = ada.family(0, TraceFamily.AFFINITY)
        assertThat(stepNoteTitle(feeling, feeling.steps()[0], own)).isEqualTo("How you feel about @ada")
        // …and never under a borrowed view, where every step is another's (RankPath.md:37).
        assertThat(stepNoteTitle(ada, ada.steps()[1], asAda.copy(borrowed = true))).isEqualTo("@ada published it")
    }

    // RankHop.md:13: a giver whose account is gone stands in the note as `a
    // deleted account`, capitalised at its head; the row still names no giver.
    @Test
    fun `a deleted giver reads a deleted account in the notes`() {
        val ada = ownAnswer().paths[0]
        val gonePublisher = ada.authorGone(1)
        assertThat(stepNoteTitle(gonePublisher, gonePublisher.steps()[1], own))
            .isEqualTo("A deleted account published it")
        assertThat(stepTitle(gonePublisher, gonePublisher.steps()[1], own)).isEqualTo("Published it")

        val lent = borrowedAnswer().paths[0].authorGone(0)
        val opinion = lent.steps()[0]
        assertThat(stepNoteTitle(lent, opinion, borrowed)).isEqualTo("A deleted account's opinion of @ada")
        assertThat(foldNote(lent, opinion, borrowed))
            .isEqualTo(
                "A deleted account has given @ada two opinions. They add up to one, and that one is what carries.",
            )
        assertThat(recordsNote(stepNoteTitle(lent, opinion, borrowed), 2))
            .isEqualTo("The two records behind a deleted account's opinion of @ada.")

        val feeling = lent.family(0, TraceFamily.AFFINITY)
        assertThat(stepNoteTitle(feeling, feeling.steps()[0], borrowed))
            .isEqualTo("How a deleted account feels about @ada")
    }

    @Test
    fun `the fold's note reads in the reader's own word`() {
        val ada = ownAnswer().paths[0]
        // RankHop.md:17 and the board's `feedEntry.foldNote`: no pad clause.
        assertThat(foldNote(ada, ada.steps()[0], own))
            .isEqualTo("You have given @ada two opinions. They add up to one, and that one is what carries.")
    }

    @Test
    fun `another person's fold note names them and leaves the pad out`() {
        val lent = borrowedAnswer().paths[0]
        assertThat(foldNote(lent, lent.steps()[0], borrowed))
            .isEqualTo("@mira has given @ada two opinions. They add up to one, and that one is what carries.")
    }

    @Test
    fun `a clipped step says it carries the limit`() {
        val clipped = clippedAnswer().paths[0]
        val step = clipped.steps()[0]
        assertThat(memberSum(clipped, step).clipped).isTrue()
        assertThat(foldNote(clipped, step, own))
            .endsWith(" Added up, they go past the limit an opinion can reach, so the step carries the limit.")
        val ada = ownAnswer().paths[0]
        assertThat(memberSum(ada, ada.steps()[0]).clipped).isFalse()
    }

    // ── Level four ───────────────────────────────────────────────────────

    @Test
    fun `the records open under the line naming their step`() {
        assertThat(recordsNote("Your opinion of @ada", 2)).isEqualTo("The two records behind your opinion of @ada.")
        assertThat(recordsNote("@mira's opinion of @ada", 2))
            .isEqualTo("The two records behind @mira's opinion of @ada.")
        assertThat(recordsNote("Your opinion of @ada", 1)).isEqualTo("The record behind your opinion of @ada.")
    }

    // RankRecords.md:3-5 (jakob 2026-12-07, point 7 (a)): an opinion's records
    // alone open under a line; a publish, comment, citation or tag has none.
    @Test
    fun `only an opinion's records open under a line`() {
        val ada = ownAnswer().paths[0]
        assertThat(recordsLineStands(ada.steps()[0])).isTrue()
        assertThat(recordsLineStands(ada.steps()[1])).isFalse()
        val review = TraceCast.reviewPath()
        assertThat(recordsLineStands(review.steps()[1])).isFalse()
        listOf(TraceFamily.REFERENCE, TraceFamily.TAG).forEach { family ->
            assertThat(recordsLineStands(ada.family(1, family).steps()[1])).isFalse()
        }
        assertThat(recordsLineStands(ada.family(0, TraceFamily.AFFINITY).steps()[0])).isTrue()
    }

    // RankRecords.md:9, :21-25; copy-voice *The records' own words*.
    @Test
    fun `the records stand oldest first, each naming the act it was`() {
        val ada = ownAnswer().paths[0]
        val step = ada.steps()[0]
        assertThat(memberPairs(ada, step).map { it.record.id })
            .containsExactly("act:u-sol:1:opinion:u-ada", "act:u-sol:0:opinion:u-ada").inOrder()
        assertThat(recordTitles(ada, step, own))
            .containsExactly("Your first opinion of @ada", "You added to your opinion of @ada").inOrder()
        val lent = borrowedAnswer().paths[0]
        assertThat(recordTitles(lent, lent.steps()[0], borrowed))
            .containsExactly("First opinion of @ada", "Added to the opinion of @ada").inOrder()
    }

    @Test
    fun `the only record behind a step reads the step's own title`() {
        val ada = ownAnswer().paths[0]
        assertThat(recordTitles(ada, ada.steps()[1], own)).containsExactly("Published it")
    }

    @Test
    fun `a walk-back and the vouch name themselves`() {
        val ada = ownAnswer().paths[0]
        val acted = ada.records(0) { r ->
            if (r.id.contains(":0:")) r.copy(act = TraceAct.WALK_BACK) else r.copy(act = TraceAct.VOUCH)
        }
        assertThat(recordTitles(acted, acted.steps()[0], own))
            .containsExactly("You vouched for @ada", "You walked back your opinion of @ada").inOrder()
        val lent = borrowedAnswer().paths[0].records(0) { r ->
            if (r.id.contains(":0:")) r.copy(act = TraceAct.WALK_BACK) else r.copy(act = TraceAct.VOUCH)
        }
        assertThat(recordTitles(lent, lent.steps()[0], borrowed))
            .containsExactly("Vouched for @ada", "Walked back the opinion of @ada").inOrder()
    }

    @Test
    fun `a feeling's records read the pad's register`() {
        val feeling = ownAnswer().paths[0].family(0, TraceFamily.AFFINITY)
        val words = recordTitles(feeling, feeling.steps()[0], own)
        assertThat(words[0]).startsWith("How you first felt about ")
        assertThat(words[1]).startsWith("You added to how you feel about ")
        val theirs = borrowedAnswer().paths[0].family(0, TraceFamily.AFFINITY)
        val other = recordTitles(theirs, theirs.steps()[0], borrowed)
        assertThat(other[0]).startsWith("How they first felt about ")
        assertThat(other[1]).startsWith("Added to how they feel about ")
    }

    @Test
    fun `an edit reads Edited it and every tag record reads alike`() {
        val ada = ownAnswer().paths[0]
        val edited = ada.withSecondRecord(1)
        assertThat(recordTitles(edited, edited.steps()[1], own)).containsExactly("Published it", "Edited it").inOrder()
        val tagged = edited.family(1, TraceFamily.TAG)
        val tags = recordTitles(tagged, tagged.steps()[1], own)
        assertThat(tags).hasSize(2)
        assertThat(tags[0]).isEqualTo(tags[1])
        assertThat(tags[0]).isEqualTo(stepTitle(tagged, tagged.steps()[1], own))
    }

    // RankRecords.md:25 (jakob 2026-12-11): an un-tag reads Un-tagged it #saltmaps —
    // a tag record re-tagged at (0, 0) on the leg it crosses (hashtag.md §4); a tag
    // at zero on one parameter only is still a tag.
    @Test
    fun `a tag record at (0, 0) is the un-tag and one at zero on one parameter is a tag`() {
        val tagged = ownAnswer().paths[0].withSecondRecord(1).family(1, TraceFamily.TAG)
        val title = stepTitle(tagged, tagged.steps()[1], own)
        assertThat(title).startsWith("Tagged ")
        fun later(p: Double, i: Double) = tagged.records(1) { r ->
            if (r.id.endsWith(":edit")) r.copy(legs = r.legs.map { it.copy(pDirected = p, pInterest = i) }) else r
        }
        val withdrawn = later(0.0, 0.0)
        assertThat(recordTitles(withdrawn, withdrawn.steps()[1], own))
            .containsExactly(title, "Un-tagged " + title.removePrefix("Tagged ")).inOrder()
        val half = later(0.0, 0.4)
        assertThat(recordTitles(half, half.steps()[1], own)).containsExactly(title, title)
    }

    @Test
    fun `a citation's later record adds to it and its withdrawal withdraws it`() {
        val cited = ownAnswer().paths[0].withSecondRecord(1).family(1, TraceFamily.REFERENCE)
        val words = recordTitles(cited, cited.steps()[1], own)
        assertThat(words[0]).isEqualTo(stepTitle(cited, cited.steps()[1], own))
        assertThat(words[1]).startsWith("Added to the citation")
        val withdrawn = cited.records(1) { r -> if (r.id.endsWith(":edit")) r.copy(act = TraceAct.WITHDRAWAL) else r }
        assertThat(recordTitles(withdrawn, withdrawn.steps()[1], own)[1]).startsWith("Withdrew the citation")
    }

    @Test
    fun `the records' pairs add up to the step's pair`() {
        val ada = ownAnswer().paths[0]
        val first = ada.steps()[0]
        val sum = memberSum(ada, first)
        assertThat(sum.pDirected).isWithin(1e-9).of(first.carrying.pDirected)
        assertThat(sum.pInterest).isWithin(1e-9).of(first.carrying.pInterest)
    }

    @Test
    fun `a record older than thirty days wears a date`() {
        val records = ownAnswer().paths[0].hops[0].records
        assertThat(recordAge(records[0], NOW)).isEqualTo("8d")
        assertThat(recordAge(records[1], NOW)).matches("\\d\\d\\.\\d\\d\\.\\d{4}")
    }

    @Test
    fun `the floor's lines are the drawn ones`() {
        assertThat(CLIPPED_RECORDS)
            .isEqualTo("Added up, these go past the limit an opinion can reach, so the step carries the limit.")
        assertThat(PUBLIC_SUM_LINE)
            .isEqualTo("These records are public. Anyone can run the same sum and land on the same number.")
    }

    /** The path with hop [hop]'s records left with no author: the giver's account is gone. */
    private fun TracePath.authorGone(hop: Int): TracePath = records(hop) { it.copy(author = null) }

    /** The path with hop [hop]'s records of [family]. */
    private fun TracePath.family(hop: Int, family: TraceFamily): TracePath = records(hop) { it.copy(family = family) }

    /** The path with a later record added to hop [hop], landed an hour after its first. */
    private fun TracePath.withSecondRecord(hop: Int): TracePath = copy(
        hops = hops.mapIndexed { i, h ->
            if (i != hop) return@mapIndexed h
            val first = h.records.first()
            val later = first.copy(id = "${first.id}:edit", landedAt = first.landedAt.plusSeconds(3600))
            h.copy(records = h.records + later)
        },
    )

    private fun TracePath.records(hop: Int, change: (TraceRecord) -> TraceRecord): TracePath =
        copy(hops = hops.mapIndexed { i, h -> if (i == hop) h.copy(records = h.records.map(change)) else h })
}
