// The topic screen (hashtag.md; roadmap "Slice 2.3"): a topic's name,
// its follow control, and the content currently tagged with it. Its
// own module because a topic is reachable from a chip anywhere — feed
// cards, post/comment detail, the composer — and D20 calls for the
// same reuse-driven split slice 2.2 gave the stance control.

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    id("cogra.android.module")
}

android {
    namespace = "com.cogra.feature.topics"

    buildFeatures {
        compose = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }
}

// SignedOutDoorsTest reads the boards' registered names from the repo root at
// test time (Gradle user manual, "Incremental build"): undeclared, a registry
// edit would reuse a stale pass. The relative path rests on `workingDir`.
tasks.withType<Test>().configureEach {
    workingDir = projectDir
    inputs.file(file("../../../design/designs/canonical/nodes.json"))
        .withPropertyName("designNodes")
        .withPathSensitivity(PathSensitivity.NONE)
}

dependencies {
    implementation(project(":core:designsystem"))
    implementation(project(":core:domain"))
    // The cards' menus save and hide through the app's one Saved host (TagPageMenu.md:7).
    implementation(project(":feature:saved"))

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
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
