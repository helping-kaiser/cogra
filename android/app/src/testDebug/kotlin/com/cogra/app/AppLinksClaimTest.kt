// What the App Links filter claims (AndroidManifest.xml; auth.md "Link URLs";
// jakob 2026-12-17: the app claims the link kinds that travel, by their
// listed paths, and nothing else of the host). Resolved the way the platform
// resolves a tapped link — a VIEW intent in the BROWSABLE category matched
// against the merged manifest's filters.

package com.cogra.app

import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class AppLinksClaimTest {

    private val host = Uri.parse(BuildConfig.WEB_ORIGIN).host

    private fun opensTheApp(scheme: String, path: String): Boolean {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("$scheme://$host$path"))
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .setPackage(context.packageName)
        return context.packageManager.queryIntentActivities(intent, 0)
            .any { it.activityInfo.name == MainActivity::class.java.name }
    }

    /** Every travelling kind, on both schemes (developer.android.com/training/app-links/add-applinks). */
    @Test
    fun everyLinkKindThatTravelsOpensTheApp() {
        val travelling = listOf(
            "/join/0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901",
            "/vouch/0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901",
            "/verify?token=t",
            "/email-change?token=t",
            "/delete-account?token=t",
            "/reset?token=t",
            "/posts/p1",
            "/posts/p1?comment=c1",
            "/u/mira",
            "/topics/tidepools",
        )
        for (scheme in listOf("https", "http")) {
            for (path in travelling) {
                assertWithMessage("$scheme $path").that(opensTheApp(scheme, path)).isTrue()
            }
        }
    }

    /** The web's in-app pages and its assets stay the browser's: no whole-host claim. */
    @Test
    fun nothingElseOfTheHostOpensTheApp() {
        val webOnly = listOf(
            "/",
            "/feed",
            "/explore",
            "/trace/p1",
            "/reel/p1",
            "/settings",
            "/compose",
            "/posts",
            "/u",
            "/topics",
            "/verify/extra",
            "/media/a.jpg",
            "/downloads/cogra.apk",
            "/.well-known/assetlinks.json",
            "/manifest.webmanifest",
        )
        for (path in webOnly) {
            assertWithMessage(path).that(opensTheApp("https", path)).isFalse()
        }
    }
}
