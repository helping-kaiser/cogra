// A topic as `TagCardFields` answers it, the feed's cards and History alike.

package com.cogra.network

private fun moderated(value: String?, status: String) =
    """{"__typename":"ModeratedText","value":${value?.let { "\"$it\"" }},"status":"$status"}"""

private fun author(handle: String) = """{"__typename":"User","id":"u-$handle","handle":"$handle"}"""

/** A tagged post; a [removed] one answers its words as redacted. */
internal fun taggedPostJson(
    id: String,
    title: String,
    handle: String,
    removed: Boolean = false,
    attachments: String = "",
): String {
    val status = if (removed) "REDACTED" else "NORMAL"
    return """{"__typename":"TaggedContent","node":{"__typename":"Post","id":"$id",
        "title":${moderated(title.takeUnless { removed }, status)},
        "content":${moderated("words".takeUnless { removed }, status)},
        "attachments":[$attachments],"author":${author(handle)},"createdAt":"2026-10-04T07:00:00Z"}}"""
}

/** A tagged comment; a [removed] one answers its words as redacted. */
internal fun taggedCommentJson(id: String, words: String, handle: String, removed: Boolean = false): String {
    val status = if (removed) "REDACTED" else "NORMAL"
    return """{"__typename":"TaggedContent","node":{"__typename":"Comment","id":"$id",
        "content":${moderated(words.takeUnless { removed }, status)},
        "author":${author(handle)},"createdAt":"2026-10-01T07:00:00Z"}}"""
}

/** A tagged profile, which only a record made outside CoGra can make. */
internal const val TAGGED_USER_JSON = """{"__typename":"TaggedContent","node":{"__typename":"User"}}"""

/** A topic: the newest [rows], and the server's [count] and [newest] over the whole tag. */
internal fun tagCardJson(name: String, count: Int, newest: String?, rows: List<String>): String =
    """{"__typename":"Hashtag","id":"h1","name":${moderated(name, "NORMAL")},
        "taggedContent":[${rows.joinToString(",")}],
        "taggedContentCount":$count,"newestUnremovedContent":$newest}"""
