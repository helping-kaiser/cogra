// A STEP'S WORDS, FAMILY BY FAMILY (RankPath.md:21-37; RankHop.md:7-13;
// copy-voice "A step in words, every family"): the row's title names no giver
// ([stepTitle]); the step's note and the records' line name the giver by
// handle, the reader in their own voice, a deleted account as `a deleted
// account` ([stepNoteTitle]). See `TraceTitles.kt`.

package com.cogra.domain.score

/**
 * The giver as a note names them (RankHop.md:13; copy-voice "A step in words,
 * every family"): `@ada`, or, where the account is gone, `a deleted account` —
 * the naming a removed or deleted thing's author takes — capitalised at the
 * head of the note.
 */
internal fun noteSubject(person: TracePerson?, head: Boolean = true): String = when {
    person != null -> "@${person.handle}"
    head -> "A deleted account"
    else -> "a deleted account"
}

/**
 * The step as its note names it where it stands alone (RankHop.md:7-13; the
 * records' line, RankRecords.md:3): by its giver, by handle — `@ada's opinion
 * of @tobias`, `@ada published it`, `How @ada feels about #saltmaps`; the
 * reader's own in their own voice, `Your opinion of @ada`, `You published it`,
 * `How you feel about #saltmaps`; a giver whose account is gone as `A deleted
 * account published it`.
 */
fun stepNoteTitle(path: TracePath, step: TraceStep, context: TraceContext): String {
    val giver = giverOf(step, path)
    val own = context.isOwn(giver)
    return familyTitle(step, own, who = if (own) "You" else noteSubject(giver), path, context)
}

/**
 * The family's drawn words, with [who] in front for a note, none for a row
 * ([who] null); any family the boards draw no title for reads as the opinion
 * it carries.
 */
internal fun familyTitle(step: TraceStep, own: Boolean, who: String?, path: TracePath, context: TraceContext): String {
    val thing = thingName(path, step.to, context)
    return when (val family = step.family()) {
        TraceFamily.AFFINITY -> feelingTitle(own, who, thing)
        TraceFamily.PUBLISH, TraceFamily.REVIEW, TraceFamily.REFERENCE, TraceFamily.TAG -> {
            val carrier = step.through.firstOrNull()?.let { thingName(path, it, context) }
            val wrote = thing == "it" && context.targetKind == TraceThingKind.COMMENT
            val act = actWords(family, thing, carrier, wrote)
            if (who == null) act.replaceFirstChar(Char::uppercaseChar) else "$who $act"
        }
        else -> when {
            own -> "Your opinion of $thing"
            who == null -> "Opinion of $thing"
            else -> "$who's opinion of $thing"
        }
    }
}

/** A feeling about a topic, the pad's own register (RankPath.md:33): never the word *Affinity*. */
private fun feelingTitle(own: Boolean, who: String?, thing: String): String = when {
    own -> "How you feel about $thing"
    who == null -> "How they feel about $thing"
    else -> "How ${midSentence(who)} feels about $thing"
}

/**
 * An act's words after its giver: `published it`, and `wrote it` for a comment
 * reached through its own writing (RankPath.md:25).
 */
private fun actWords(family: TraceFamily, thing: String, carrier: String?, wrote: Boolean): String = when (family) {
    TraceFamily.PUBLISH -> if (wrote) "wrote it" else "published $thing"
    TraceFamily.REVIEW -> "replied to $thing"
    TraceFamily.REFERENCE -> if (carrier == null) "cited $thing" else "cited $thing in $carrier"
    else -> if (carrier == null) "tagged $thing" else "tagged $thing $carrier"
}

/** A note's subject inside its sentence: `a deleted account` is capitalised only at the head. */
private fun midSentence(who: String): String = if (who == noteSubject(null)) noteSubject(null, head = false) else who

/**
 * THE RECORDS' OWN WORDS (RankRecords.md:21-25; copy-voice *The records' own
 * words*), one per [memberPairs] row, oldest first. The only record behind a
 * step reads the step's own title; where two or more stand, each names the act
 * it was — the first, a later one, a walk-back, the vouch, an edit or a
 * withdrawal — in the step's voice: the second person for the reader's own step
 * in their own view, the other form for another's and under a borrowed view.
 * Every tag record reads the step's `Tagged it #saltmaps`, and a tag record
 * whose pair on the crossed leg is `(0, 0)` is the un-tag, `Un-tagged it
 * #saltmaps` (RankRecords.md:25; hashtag.md §4: "Un-tagging is re-tagging at
 * `(r, c) = (0, 0)`"); a tag at zero on one parameter only is still a tag.
 */
fun recordTitles(path: TracePath, step: TraceStep, context: TraceContext): List<String> {
    val pairs = memberPairs(path, step)
    val records = pairs.map { it.record }
    val title = stepTitle(path, step, context)
    if (records.size < 2) return records.map { title }
    val own = context.isOwn(giverOf(step, path))
    val thing = thingName(path, step.to, context)
    val carrier = step.through.firstOrNull()?.let { thingName(path, it, context) }
    return records.mapIndexed { index, record ->
        val place = when {
            record.act == TraceAct.VOUCH -> RecordPlace.VOUCH
            record.act == TraceAct.WALK_BACK -> RecordPlace.WALK_BACK
            record.act == TraceAct.WITHDRAWAL -> RecordPlace.WITHDRAWAL
            index == 0 -> RecordPlace.FIRST
            else -> RecordPlace.LATER
        }
        if (step.family() == TraceFamily.TAG && pairs[index].isUntag()) {
            listOfNotNull("Un-tagged $thing", carrier).joinToString(" ")
        } else {
            recordWords(step.family(), place, own, thing, carrier) ?: title
        }
    }
}

/** A tag record re-tagged at `(0, 0)` on the leg it crosses: the withdrawal (hashtag.md §4). */
private fun MemberPair.isUntag(): Boolean = record.legs.isNotEmpty() && pDirected == 0.0 && pInterest == 0.0

/** A record's place among its step's records. */
private enum class RecordPlace { FIRST, LATER, WALK_BACK, WITHDRAWAL, VOUCH }

/** The word table's cell for [place], or null where the step's own title stands. */
private fun recordWords(
    family: TraceFamily?,
    place: RecordPlace,
    own: Boolean,
    thing: String,
    carrier: String?,
): String? =
    when (family) {
        TraceFamily.AFFINITY -> feelingRecord(place, own, thing)
        // `Published it` / `Wrote it` and `Replied to it` keep their title for the first record.
        TraceFamily.PUBLISH -> if (place == RecordPlace.FIRST) null else "Edited it"
        TraceFamily.REVIEW -> if (place == RecordPlace.FIRST) null else "Edited the reply to $thing"
        TraceFamily.REFERENCE -> {
            val where = carrier?.let { " in $it" }.orEmpty()
            when (place) {
                RecordPlace.WITHDRAWAL -> "Withdrew the citation$where"
                RecordPlace.FIRST -> null
                else -> "Added to the citation$where"
            }
        }
        TraceFamily.TAG -> null
        else -> opinionRecord(place, own, thing)
    }

private fun opinionRecord(place: RecordPlace, own: Boolean, thing: String): String = when (place) {
    RecordPlace.VOUCH -> if (own) "You vouched for $thing" else "Vouched for $thing"
    RecordPlace.WALK_BACK -> if (own) "You walked back your opinion of $thing" else "Walked back the opinion of $thing"
    RecordPlace.FIRST -> if (own) "Your first opinion of $thing" else "First opinion of $thing"
    else -> if (own) "You added to your opinion of $thing" else "Added to the opinion of $thing"
}

private fun feelingRecord(place: RecordPlace, own: Boolean, thing: String): String = when (place) {
    RecordPlace.WALK_BACK ->
        if (own) "You walked back how you feel about $thing" else "Walked back how they feel about $thing"
    RecordPlace.FIRST -> if (own) "How you first felt about $thing" else "How they first felt about $thing"
    else -> if (own) "You added to how you feel about $thing" else "Added to how they feel about $thing"
}
