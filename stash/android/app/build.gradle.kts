plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "fyi.illo.stash"
    compileSdk = 35

    defaultConfig {
        applicationId = "fyi.illo.stash"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
}

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.10.1")
}
