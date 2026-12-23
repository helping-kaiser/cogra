// Settings: sessions, the key-backup surface (enable late, replace the
// code), key export, credentials, and sign-out (auth.md).

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    id("cogra.android.module")
}

android {
    namespace = "com.cogra.feature.settings"

    buildFeatures {
        compose = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }
}

// AboutBoardTest reads the About topics from `About.jsx` at test time, and
// KeyAbsentNoticeTest the registered paths from `nodes.json`, so each file
// is declared as an input (Gradle user manual, "Incremental build") —
// undeclared, an edit there would reuse a stale pass. The relative paths rest
// on `workingDir`.
tasks.withType<Test>().configureEach {
    workingDir = projectDir
    inputs.file(file("../../../design/designs/canonical/screens/About.jsx"))
        .withPropertyName("aboutBoard")
        .withPathSensitivity(PathSensitivity.NONE)
    inputs.file(file("../../../design/designs/canonical/nodes.json"))
        .withPropertyName("nodeRegistry")
        .withPathSensitivity(PathSensitivity.NONE)
}

dependencies {
    implementation(project(":core:designsystem"))
    implementation(project(":core:domain"))
    // The hide row's words and snackbar, which Hidden accounts' unhide shares.
    implementation(project(":feature:saved"))
    // What your feed shows opens the feed's own filter sheet (SettingsReading.md).
    implementation(project(":feature:feedfilter"))

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    // LocalActivity: the export window is FLAG_SECURE.
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
    testImplementation(testFixtures(project(":core:domain")))
    testImplementation(libs.truth)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.turbine)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.androidx.compose.ui.test.manifest)
}
