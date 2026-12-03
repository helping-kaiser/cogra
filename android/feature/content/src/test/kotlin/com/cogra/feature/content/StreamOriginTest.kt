package com.cogra.feature.content

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/**
 * The route carries where the stream was opened from as a token, and the
 * token names the list again (`Reel.md:111`); one no origin carries names the
 * feed, the stream's home root (`Reel.md:23`).
 */
class StreamOriginTest {

    @Test
    fun everyOriginsTokenNamesItAgain() {
        listOf(
            StreamOrigin.Feed,
            StreamOrigin.Saved,
            StreamOrigin.History,
            StreamOrigin.Profile(own = false),
            StreamOrigin.Profile(own = true),
            StreamOrigin.Tag("coastroad"),
            StreamOrigin.Tag("tag:with-colon"),
        ).forEach { origin -> assertThat(StreamOrigin.of(origin.token)).isEqualTo(origin) }
    }

    @Test
    fun theOriginsTokensAreDistinct() {
        val tokens = listOf(
            StreamOrigin.Feed,
            StreamOrigin.Saved,
            StreamOrigin.History,
            StreamOrigin.Profile(own = false),
            StreamOrigin.Profile(own = true),
            StreamOrigin.Tag("feed"),
        ).map { it.token }

        assertThat(tokens).containsNoDuplicates()
    }

    @Test
    fun aTokenNoOriginCarriesNamesTheFeed() {
        assertThat(StreamOrigin.of("somewhere")).isEqualTo(StreamOrigin.Feed)
    }
}
