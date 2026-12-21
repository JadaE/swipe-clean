#!/usr/bin/env bash
# Compiles and runs the thumbnail-cache Kotlin tests on the box (no Android SDK needed: ThumbCache.kt is pure JVM).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); SRC=$HERE/../../modules/swipeclean-media/android/src/main/java/expo/modules/swipecleanmedia
JH=${JAVA_HOME:-$HOME/jdk17}
KC=$(ls "$HOME"/.gradle/wrapper/dists/gradle-*-bin/*/gradle-*/lib/kotlin-compiler-embeddable-*.jar 2>/dev/null | head -1)
[ -n "$KC" ] || { echo "Kotlin compiler jar not found in the Gradle wrapper cache" >&2; exit 1; }
LIB=$(dirname "$KC"); STD=$LIB/kotlin-stdlib-2.0.21.jar
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
"$JH/bin/java" -cp "$LIB/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -cp "$STD" -d "$OUT" "$SRC/ThumbCache.kt" "$HERE/ThumbCacheTest.kt" > "$OUT/compile.log" 2>&1 || { cat "$OUT/compile.log"; exit 1; }
[ -f "$OUT/ThumbCacheTestKt.class" ] || { cat "$OUT/compile.log"; echo "Kotlin compile failed" >&2; exit 1; }
"$JH/bin/java" -cp "$OUT:$STD" ThumbCacheTestKt
