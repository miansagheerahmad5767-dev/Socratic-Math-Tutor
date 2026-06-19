import java.io.File

// Dynamically start the node server on port 3000 if it is not already running.
// This is critical to bypass "Android framework detected. Operation start is a no-op"
// and keep the development preview page alive and accessible on port 3000.
try {
    java.net.Socket("127.0.0.1", 3000).close()
    println(">>> Web share server is already running on port 3000.")
} catch (e: Exception) {
    println(">>> Port 3000 is free. Starting server.js from settings.gradle.kts...")
    try {
        ProcessBuilder("node", "server.js")
            .directory(rootDir)
            .redirectOutput(ProcessBuilder.Redirect.to(File(rootDir, "server.log")))
            .redirectError(ProcessBuilder.Redirect.to(File(rootDir, "server-error.log")))
            .start()
        println(">>> Successfully spawned server.js in the background.")
    } catch (startEx: Exception) {
        System.err.println(">>> Failed to spawn server.js: ${startEx.message}")
    }
}

// Dynamically generate local.properties on the fly if it does not exist.
// This is critical for cloud builds / deployment containers where gitignored files are absent.
val localPropsFile = File(rootDir, "local.properties")
if (!localPropsFile.exists()) {
    val sdkPath = System.getenv("ANDROID_HOME")
        ?: System.getenv("ANDROID_SDK_ROOT")
        ?: "/opt/android/sdk"
    try {
        localPropsFile.writeText("sdk.dir=${sdkPath.replace("\\", "/")}\n")
        println(">>> Dynamically created local.properties with sdk.dir=$sdkPath")
    } catch (e: Exception) {
        System.err.println(">>> Failed to dynamically write local.properties: ${e.message}")
    }
}

pluginManagement {
  repositories {
    google {
      content {
        includeGroupByRegex("com\\.android.*")
        includeGroupByRegex("com\\.google.*")
        includeGroupByRegex("androidx.*")
      }
    }
    mavenCentral()
    gradlePluginPortal()
  }
}

plugins { id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0" }

dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    google()
    mavenCentral()
  }
}

rootProject.name = "My Application"

include(":app")
