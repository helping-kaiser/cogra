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
