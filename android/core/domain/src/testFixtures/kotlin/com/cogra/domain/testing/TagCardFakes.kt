// The tag card's topic as a test states it: how many things the tag carries,
// the newest of them that still stands, and the newest few it marks.

package com.cogra.domain.testing

import com.cogra.domain.history.TagCardTopic
import com.cogra.domain.history.TaggedGlimpse
import com.cogra.domain.removal.REMOVED_BY_AUTHOR
import java.time.Instant

/** One thing a tag carries. */
data class TestTagged(
    val id: String,
    val title: String,
    val handle: String,
    val createdAt: Instant,
    val comment: Boolean = false,
    val removed: Boolean = false,
)

/**
 * A topic whose [rows] are the newest things carrying it. [count] and
 * [newest] are the server's word on the whole tag, which more things may
 * carry than the rows show; left out, the rows are the whole tag.
 */
@Suppress("UNUSED_PARAMETER", "UnusedParameter")
fun testTagCardTopic(
    name: String,
    rows: List<TestTagged> = emptyList(),
    count: Int = rows.size,
    newest: TestTagged? = rows.firstOrNull { !it.removed },
    allRemoved: Boolean = count > 0 && newest == null,
): TagCardTopic = TagCardTopic(
    id = "h1",
    name = testModeratedField(name),
    tagged = rows.map {
        TaggedGlimpse(
            id = it.id,
            comment = it.comment,
            title = if (it.removed) REMOVED_BY_AUTHOR else it.title,
            coverUrl = null,
            removed = it.removed,
            authorHandle = it.handle,
            createdAt = it.createdAt,
        )
    },
)

/** How many things carry the tag, as far as the three rows say it. */
val TagCardTopic.count: Int get() = tagged.size

/** The newest thing that still stands, as far as the three rows say it. */
val TagCardTopic.newest: TaggedGlimpse? get() = tagged.firstOrNull { !it.removed }

/** Whether everything carrying the tag was removed, as far as the three rows say it. */
val TagCardTopic.allRemoved: Boolean get() = tagged.isNotEmpty() && newest == null
