// The Terms and the Privacy Policy, read as pages (design/designs/canonical/
// behavior/Terms.md, Privacy.md). Its own module because two features open
// them, the join form and Settings, and neither depends on the other.

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    id("cogra.android.module")
}

android {
    namespace = "com.cogra.feature.legal"

    buildFeatures {
        compose = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }
}

// LegalBodyTest walks the registered paths in `nodes.json` at test time, so the
// file is declared as an input (Gradle user manual, "Incremental build"):
// undeclared, a registry edit would reuse a stale pass. The relative path rests
// on `workingDir`.
tasks.withType<Test>().configureEach {
    workingDir = projectDir
    inputs.file(file("../../../design/designs/canonical/nodes.json"))
        .withPropertyName("designNodes")
        .withPathSensitivity(PathSensitivity.NONE)
}

dependencies {
    implementation(project(":core:designsystem"))
    implementation(project(":core:domain"))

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
    implementation(libs.markdown.renderer)

    testImplementation(libs.junit)
    testImplementation(testFixtures(project(":core:domain")))
    testImplementation(libs.truth)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.androidx.compose.ui.test.manifest)
}
