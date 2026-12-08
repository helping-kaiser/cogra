// A STEP'S WORDS (RankPath.md:7-31): its title per family and giver, in the
// second person for the reader's own steps in their own view and the third
// person for everyone else's, and its age on the ladder. See `TraceSteps.kt`.

package com.cogra.domain.score

import com.cogra.domain.ageLadder
import java.time.Instant

/** The giver of a step: the author of the records its carrying hop folds. */
internal fun giverOf(step: TraceStep, path: TracePath): TracePerson? =
    step.carrying.records.firstOrNull()?.author
        ?: step.hops.first().records.firstOrNull()?.author
        ?: personAt(path, step.from)

/** Whether [giver] is the view's own — the reader's, in their own view. */
internal fun TraceContext.isOwn(giver: TracePerson?): Boolean = !borrowed && giver != null && giver.id == viewer

/** A person as a subject: `@ada`, or `Deleted account` where none fronts it (SR-G12). */
internal fun handleOf(person: TracePerson?): String = if (person == null) "Deleted account" else "@${person.handle}"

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
 * A thing as a step names it (RankPath.md:15): the reached thing `it`, another
 * post by its title, a comment by its author's handle, a person by their
 * handle, a topic by its `#name`.
 */
internal fun thingName(path: TracePath, index: Int, context: TraceContext): String {
    if (index == path.nodes.size - 1) return "it"
    val node = path.nodes[index]
    return when {
        node.isTopic() -> if (node.graphId.startsWith("name:")) "#${node.graphId.removePrefix("name:")}" else "a tag"
        node.isPerson() -> personAt(path, index)?.let { "@${it.handle}" } ?: "someone"
        else -> namedNode(node, context)
    }
}

/** A post or a comment by what the open's names read; one CoGra carries no row for, by what it is (SR-G4). */
private fun namedNode(node: TraceNode, context: TraceContext): String =
    when (val named = node.id?.let(context.named::get)) {
        is TraceNamed.Post -> when {
            !named.title.isNullOrEmpty() -> "\"${named.title}\""
            named.authorHandle != null -> "@${named.authorHandle}'s post"
            else -> "a post"
        }
        is TraceNamed.Comment -> named.authorHandle?.let { "@$it" } ?: "a comment"
        null -> when (node.kind) {
            TraceNodeKind.POST -> "a post"
            TraceNodeKind.COMMENT -> "a comment"
            else -> "a thing"
        }
    }

internal fun TraceStep.family(): TraceFamily? =
    carrying.records.firstOrNull()?.family ?: hops.first().records.firstOrNull()?.family

/**
 * A step's row title (RankPath.md:21-37): it names NO GIVER, the faces above
 * the steps saying who gave it — `Published it`, `Opinion of @tobias`, `How
 * they feel about #saltmaps`; the reader's own steps keep `Your` / `you` in
 * their own view, and under a borrowed view every step takes the other
 * person's form. A record says what it is in these same words
 * (RankRecords.md:15).
 */
fun stepTitle(path: TracePath, step: TraceStep, context: TraceContext): String =
    familyTitle(step, own = context.isOwn(giverOf(step, path)), who = null, path, context)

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
private fun familyTitle(step: TraceStep, own: Boolean, who: String?, path: TracePath, context: TraceContext): String {
    val thing = thingName(path, step.to, context)
    val carrier = step.through.firstOrNull()?.let { thingName(path, it, context) }
    val wrote = thing == "it" && context.targetKind == TraceThingKind.COMMENT
    val act = when (step.family()) {
        TraceFamily.AFFINITY -> return when {
            own -> "How you feel about $thing"
            who == null -> "How they feel about $thing"
            else -> "How ${midSentence(who)} feels about $thing"
        }
        // A comment reached through its own writing reads `Wrote it` (RankPath.md:25).
        TraceFamily.PUBLISH -> if (wrote) "wrote it" else "published $thing"
        TraceFamily.REVIEW -> "replied to $thing"
        TraceFamily.REFERENCE -> if (carrier == null) "cited $thing" else "cited $thing in $carrier"
        TraceFamily.TAG -> if (carrier == null) "tagged $thing" else "tagged $thing $carrier"
        else -> return when {
            own -> "Your opinion of $thing"
            who == null -> "Opinion of $thing"
            else -> "$who's opinion of $thing"
        }
    }
    return if (who == null) act.replaceFirstChar(Char::uppercaseChar) else "$who $act"
}

/** A note's subject inside its sentence: `a deleted account` is capitalised only at the head. */
private fun midSentence(who: String): String = if (who == noteSubject(null)) noteSubject(null, head = false) else who

internal fun newestLanding(records: List<TraceRecord>): Instant? = records.maxOfOrNull { it.landedAt }

internal fun isOwnPublishOfTarget(path: TracePath, step: TraceStep): Boolean =
    step.family() == TraceFamily.PUBLISH && step.to == path.nodes.size - 1

/**
 * A step's age (RankPath.md:7-11): its newest record's landing on the ladder;
 * an author's publish of the reached thing is aged as the thing itself.
 */
fun stepAge(path: TracePath, step: TraceStep, context: TraceContext): String {
    val at = if (isOwnPublishOfTarget(path, step) && context.targetCreatedAt != null) {
        context.targetCreatedAt
    } else {
        newestLanding(step.carrying.records)
    }
    return at?.let { ageLadder(it, context.now) }.orEmpty()
}
