plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.relife.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.relife.mobile"
        minSdk = 24
        targetSdk = 35
        versionCode = 3
        versionName = "1.2.0"
    }

    signingConfigs {
        create("release") {
            val keystorePath = System.getenv("RELIFE_MOBILE_KEYSTORE")
            if (!keystorePath.isNullOrBlank()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("RELIFE_MOBILE_KEYSTORE_PASS") ?: "relife2026"
                keyAlias = System.getenv("RELIFE_MOBILE_KEY_ALIAS") ?: "relife"
                keyPassword = System.getenv("RELIFE_MOBILE_KEY_PASS") ?: "relife2026"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            val hasCustomKeystore = !System.getenv("RELIFE_MOBILE_KEYSTORE").isNullOrBlank()
            signingConfig = if (hasCustomKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
