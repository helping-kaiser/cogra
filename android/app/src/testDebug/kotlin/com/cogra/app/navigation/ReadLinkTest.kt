// The claimed link read into the screen it opens (ReadLink.kt; auth.md
// "Link URLs"), and an `http://` link of the claimed host moved onto the web
// origin. `android.net.Uri` is a framework class, so this runs under
// Robolectric.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ReadLinkTest {

    private val origin = "https://cogra.example"

    private fun read(address: String) = readLinkOf(Uri.parse(address), origin)

    @Test
    fun aPostLinkReadsAsThePost() {
        assertThat(read("$origin/posts/p1")).isEqualTo(ReadLink.Post("p1"))
    }

    @Test
    fun aCommentLinkReadsAsThePostLandedOnTheComment() {
        assertThat(read("$origin/posts/p1?comment=c1")).isEqualTo(ReadLink.Post("p1", commentId = "c1"))
    }

    /** A shared link never carries an author's landing or an in-app origin as meaning. */
    @Test
    fun theWebsInAppParametersAreNotRead() {
        assertThat(read("$origin/posts/p1?published=1&edited=1&reply=1&from=saved"))
            .isEqualTo(ReadLink.Post("p1"))
        assertThat(read("$origin/posts/p1?comment=")).isEqualTo(ReadLink.Post("p1"))
    }

    @Test
    fun aProfileLinkReadsAsTheHandle() {
        assertThat(read("$origin/u/mira")).isEqualTo(ReadLink.Person("mira"))
    }

    @Test
    fun theOpinionsAddressReadsItsSide() {
        assertThat(read("$origin/u/mira/opinions")).isEqualTo(ReadLink.Opinions("mira", given = false))
        assertThat(read("$origin/u/mira/opinions?tab=by")).isEqualTo(ReadLink.Opinions("mira", given = true))
    }

    @Test
    fun aTagLinkReadsAsTheName() {
        assertThat(read("$origin/topics/tide.pools")).isEqualTo(ReadLink.Tag("tide.pools"))
    }

    /**
     * The web writes a tag name through `encodeURIComponent`, this app writes
     * it bare: both read the same name, a space and a non-ASCII letter included
     * (legal names hold neither, hashtag.md "Legality", but the reading never
     * depends on that).
     */
    @Test
    fun aTagNameReadsTheSameEncodedOrBare() {
        assertThat(read("$origin/topics/sea%20salt")).isEqualTo(ReadLink.Tag("sea salt"))
        assertThat(read("$origin/topics/caf%C3%A9")).isEqualTo(ReadLink.Tag("café"))
        assertThat(read("$origin/topics/café")).isEqualTo(ReadLink.Tag("café"))
        assertThat(read("$origin/topics/tide-pools")).isEqualTo(read("$origin/topics/tide%2Dpools"))
    }

    /** What this client draws no screen for reads as nothing: the bare prefixes, deeper paths, other hosts. */
    @Test
    fun anAddressWithNoScreenReadsAsNothing() {
        assertThat(read("$origin/posts/")).isNull()
        assertThat(read("$origin/posts/p1/extra")).isNull()
        assertThat(read("$origin/u/mira/other")).isNull()
        assertThat(read("$origin/topics")).isNull()
        assertThat(read("$origin/join/abc")).isNull()
        assertThat(read("$origin/verify?token=t")).isNull()
        assertThat(read("https://elsewhere.example/posts/p1")).isNull()
    }

    @Test
    fun anHttpLinkOfTheHostMovesOntoTheOriginKeepingPathAndQuery() {
        val moved = Intent(Intent.ACTION_VIEW, Uri.parse("http://cogra.example/posts/p1?comment=c%201#x"))
            .onWebOrigin(origin)
        assertThat(moved.data.toString()).isEqualTo("https://cogra.example/posts/p1?comment=c%201#x")
        assertThat(moved.action).isEqualTo(Intent.ACTION_VIEW)
    }

    @Test
    fun aPortVariantOfTheHostMovesOntoTheOrigin() {
        val moved = Intent(Intent.ACTION_VIEW, Uri.parse("https://cogra.example:8443/u/mira")).onWebOrigin(origin)
        assertThat(moved.data.toString()).isEqualTo("https://cogra.example/u/mira")
    }

    @Test
    fun anOriginLinkAndAnotherHostsLinkStandAsTheyCame() {
        val own = Intent(Intent.ACTION_VIEW, Uri.parse("https://cogra.example/posts/p1"))
        assertThat(own.onWebOrigin(origin)).isSameInstanceAs(own)
        val other = Intent(Intent.ACTION_VIEW, Uri.parse("http://elsewhere.example/posts/p1"))
        assertThat(other.onWebOrigin(origin)).isSameInstanceAs(other)
        val none = Intent(Intent.ACTION_MAIN)
        assertThat(none.onWebOrigin(origin)).isSameInstanceAs(none)
    }
}
