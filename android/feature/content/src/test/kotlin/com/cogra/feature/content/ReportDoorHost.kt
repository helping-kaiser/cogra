package com.cogra.feature.content

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import org.junit.rules.TestRule

/** The stand-in report page's tag: what the door opened. */
internal const val REPORT_PAGE = "report_page"

/**
 * A seal and the report page on one real NavHost, as the app arranges them
 * (TaskDestinations: the report pushed over the seal's entry). [seal] builds
 * its ViewModel with `viewModel { }` inside the entry, so the instance lives
 * in that entry's store exactly as `hiltViewModel()` does in the app — what
 * Back has to return to is what the entry kept.
 */
@Composable
internal fun ReportDoorHost(nav: NavHostController, seal: @Composable (onReport: () -> Unit) -> Unit) {
    NavHost(navController = nav, startDestination = "seal") {
        composable("seal") { seal { nav.navigate("report") } }
        composable("report") { Box(Modifier.fillMaxSize().testTag(REPORT_PAGE)) }
    }
}

/** The system's Back, as the platform delivers it. */
internal fun <R : TestRule> AndroidComposeTestRule<R, ComponentActivity>.pressSystemBack() {
    runOnUiThread { activity.onBackPressedDispatcher.onBackPressed() }
    waitForIdle()
}
