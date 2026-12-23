import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    id("cogra.android.module")
}

// Gradle exposes gradle.properties and -P as project properties, but
// reads local.properties only for the SDK location — so the file
// android/README.md points hand testers at has to be loaded by hand.
// A -P on the command line still wins.
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

fun configured(name: String, default: String): String {
    val fromFile: String? = localProperties.getProperty(name)
    return (findProperty(name) as String?) ?: fromFile ?: default
}

// The backend endpoint (android/README.md "Pointing the app at a
// backend"): `cogra.graphqlUrl` from local.properties or -P, defaulting
// to the emulator's host loopback.
val graphqlUrl: String = configured("cogra.graphqlUrl", "http://10.0.2.2:8080/graphql")

// The per-environment web origin behind every shareable link (auth.md
// "Link URLs"); its host doubles as the App Links host.
val webOrigin: String = configured("cogra.webOrigin", "https://cogra.example")
// The App Links host is the origin's host alone. A port belongs in the
// intent filter's own `android:port`, and leaving that out matches any port —
// which is what a dev origin on :3000 needs.
val webHost: String =
    webOrigin.substringAfter("://").substringBefore("/").substringBefore(":")

// Release signing, as developer.android.com/studio/publish/app-signing
// documents under "Remove signing information from your build files": the four
// values sit in a keystore.properties file, whose path `cogra.keystoreProperties`
// gives. Unset, the release build is unsigned. The messages name what is
// missing and never a path or a value.
val keystoreProperties: Properties? =
    configured("cogra.keystoreProperties", "").takeIf { it.isNotBlank() }?.let { path ->
        val file = rootProject.file(path)
        if (!file.isFile) throw GradleException("cogra.keystoreProperties does not point at a file.")
        val properties = Properties().apply { file.inputStream().use { load(it) } }
        val missing = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
            .filter { properties.getProperty(it).isNullOrBlank() }
        if (missing.isNotEmpty()) {
            throw GradleException("The file cogra.keystoreProperties points at lacks: ${missing.joinToString()}.")
        }
        properties
    }

// The debug build's identity: today's date and the checkout's short commit, so
// two installs of the app are told apart in App info and the installer. Both
// come through Gradle's `providers.exec`, so the configuration cache re-reads
// them rather than freezing a stale stamp; `safe.directory` is passed on the
// command line because the checkout is owned by the host. A tree with no git
// answer stamps "nogit" rather than failing the build.
val debugStamp: String = run {
    val date = providers.exec { commandLine("date", "+%Y%m%d") }.standardOutput.asText.get().trim()
    val commit = providers.exec {
        commandLine("git", "-c", "safe.directory=*", "rev-parse", "--short=8", "HEAD")
        isIgnoreExitValue = true
    }.standardOutput.asText.get().trim().ifEmpty { "nogit" }
    "-debug-$date-$commit"
}

// The dev machine's mkcert root CA, staged as a gitignored raw resource by
// `scripts/stamp-net.sh` so a guest's debug app trusts the https web origin it
// talks GraphQL to (development.md "Reaching the web dev server from the
// phone"). Staged: the debug variant gains the source set whose
// network_security_config.xml names that CA as a debug-only trust anchor.
// Absent (CI, a fresh clone): the directory is not a source set at all, and
// the debug build keeps main's config — `make guest-apk` is what demands the
// CA, with the command that produces it.
val devCaRes: File = file("src/devCa/res")
val devCaStaged: Boolean = devCaRes.resolve("raw/cogra_dev_ca.pem").exists()

android {
    namespace = "com.cogra.app"

    defaultConfig {
        applicationId = "com.cogra.app"
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = configured("cogra.versionCode", "1").toInt()
        versionName = configured("cogra.versionName", "0.1.0")
        buildConfigField("String", "GRAPHQL_URL", "\"$graphqlUrl\"")
        buildConfigField("String", "WEB_ORIGIN", "\"$webOrigin\"")
        manifestPlaceholders["cograWebHost"] = webHost
    }

    sourceSets {
        if (devCaStaged) {
            getByName("debug").res.srcDir(devCaRes)
        }
    }

    signingConfigs {
        keystoreProperties?.let {
            create("release") {
                storeFile = file(it.getProperty("storeFile"))
                storePassword = it.getProperty("storePassword")
                keyAlias = it.getProperty("keyAlias")
                keyPassword = it.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            versionNameSuffix = debugStamp
        }
        release {
            signingConfig = signingConfigs.findByName("release")
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }
}

// `design/tokens.json` (the token contract) and `design/tokens/scheme.json`
// (the generated scheme, for the seed) are read at test time rather than
// compiled in, so they belong to no source set and Gradle cannot see
// them. Undeclared, the up-to-date check and the build cache both hand
// back a pass computed against the previous palette — a palette edit
// would report green without ColorSchemeTest running. Declaring a
// runtime-read file as a task input is Gradle's own answer (user manual,
// "Incremental build"); `workingDir` is stated because the test names
// the files by a path relative to this module.
tasks.withType<Test>().configureEach {
    workingDir = projectDir
    inputs.file(file("../../design/tokens.json"))
        .withPropertyName("designTokens")
        .withPathSensitivity(PathSensitivity.NONE)
    inputs.file(file("../../design/tokens/scheme.json"))
        .withPropertyName("designScheme")
        .withPathSensitivity(PathSensitivity.NONE)
    // JoinPromptLegalDoorsTest and LegalDoorsKeyPlacesTest read the design's registry.
    inputs.file(file("../../design/designs/canonical/nodes.json"))
        .withPropertyName("designNodes")
        .withPathSensitivity(PathSensitivity.NONE)
    // SystemBarOwnershipTest reads every module's production sources to pin
    // the single owner of the system-bar appearance; declared for the same
    // reason as the token files above.
    inputs.files(
        fileTree("..") {
            include("*/src/main/**/*.kt", "*/*/src/main/**/*.kt")
            include("*/src/main/res/**/*.xml", "*/*/src/main/res/**/*.xml")
            exclude("**/build/**")
        },
    )
        .withPropertyName("systemBarSources")
        .withPathSensitivity(PathSensitivity.RELATIVE)
}

dependencies {
    implementation(project(":core:network"))
    implementation(project(":core:designsystem"))
    // The on-device image pipeline's Hilt binding: the wizard and the
    // profile form both inject `MediaProcessor`, and this module is
    // where the platform implementation is provided.
    implementation(project(":core:media"))
    implementation(project(":feature:auth"))
    implementation(project(":feature:content"))
    implementation(project(":feature:explore"))
    implementation(project(":feature:onboarding"))
    implementation(project(":feature:home"))
    implementation(project(":feature:invites"))
    implementation(project(":feature:legal"))
    implementation(project(":feature:profile"))
    implementation(project(":feature:saved"))
    implementation(project(":feature:notifications"))
    implementation(project(":feature:settings"))
    implementation(project(":feature:stance"))
    implementation(project(":feature:topics"))

    // The shell owns Coil's singleton loader, and a video tile draws a
    // frame of itself only if the decoder is registered on it.
    implementation(libs.coil.video)

    implementation(libs.androidx.navigation.compose)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.androidx.lifecycle.runtime.compose)
    // ProcessLifecycleOwner: the shell hands the video stage the one
    // lifecycle whose scope matches it — the process, not a screen.
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.hilt.navigation.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    // MainActivity is a FragmentActivity — BiometricPrompt's contract.
    implementation(libs.androidx.fragment)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    testImplementation(libs.junit)
    testImplementation(libs.truth)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.androidx.navigation.testing)
    testImplementation(libs.hilt.android.testing)
    kspTest(libs.hilt.compiler)
    testImplementation(testFixtures(project(":core:domain")))
}
