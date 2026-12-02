// 코드 따기 Android app: a WebView around the single-file web app.
// The web app is copied in at build time from ../dist/chord-finder.html
// (run `npm run build` in the repository root first; the build checks).

plugins {
    id("com.android.application")
}

val webApp = rootProject.file("../dist/chord-finder.html")
val generatedAssets = layout.buildDirectory.dir("generated/web-assets")

val copyWebApp by tasks.registering(Copy::class) {
    doFirst { check(webApp.exists()) { "Missing ${webApp}: run `npm run build` in the repository root" } }
    from(webApp) { rename { "index.html" } }
    into(generatedAssets.map { it.dir("www") })
}

android {
    namespace = "com.chordfinder.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.chordfinder.app"
        minSdk = 29 // Android 10: MediaStore saving without storage permissions
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    // A real key can be supplied through environment variables; otherwise the
    // release build is signed with this machine's debug key (fine for sideloading,
    // but a build from another machine cannot update it in place).
    val keystore = System.getenv("CF_KEYSTORE")
    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = System.getenv("CF_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("CF_KEY_ALIAS") ?: "chordfinder"
                keyPassword = System.getenv("CF_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // Shrinks the APK; the default rules keep @JavascriptInterface methods.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(generatedAssets)
}

tasks.named("preBuild") { dependsOn(copyWebApp) }

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
