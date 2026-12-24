// The tag card's topic as a test states it: how many things the tag carries,
// the newest of them that still stands, and the newest few it marks.

package com.cogra.domain.testing

import com.cogra.domain.history.TagCardTopic
import com.cogra.domain.history.TaggedGlimpse
import com.cogra.domain.history.TaggedMark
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
fun testTagCardTopic(
    name: String,
    rows: List<TestTagged> = emptyList(),
    count: Int = rows.size,
    newest: TestTagged? = rows.firstOrNull { !it.removed },
    allRemoved: Boolean = count > 0 && newest == null,
): TagCardTopic = TagCardTopic(
    id = "h1",
    name = testModeratedField(name),
    count = count,
    newest = newest?.let { TaggedGlimpse(it.id, it.comment, it.title, null, it.handle, it.createdAt) },
    allRemoved = allRemoved,
    tagged = rows.map { TaggedMark(it.id, it.comment, coverUrl = null, removed = it.removed) },
)
