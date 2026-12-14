#!/usr/bin/env bash
# Publish the STORE APK as a public GitHub Release, with its SHA-256 where the app looks for it.
# Usage: bash android/tools/gh-release.sh vX.Y.Z path/to/SwipeClean-vX.Y.Z.apk notes.md      (DRY_RUN=1: check and print, publish nothing)
# What it does:
#   1. refuses unless the APK is the store build (package com.jcaipps.swipeclean), named SwipeClean-vX.Y.Z.apk, matching the tag
#   2. hashes the exact file (sha256sum -b) and writes SwipeClean-vX.Y.Z.apk.sha256 ("<hex>  <name>") for people to check by hand
#   3. creates the release with the APK + the .sha256 file, and puts "sha256: <hex>" as the last line of the notes
#   4. checks afterwards that GitHub's own digest for the APK (if it reports one) and the downloaded bytes both match
# The in-app updater fails closed without a matching hash, so a release made any other way is announced but not installable.
# It does NOT replace the release gate / sign-off (Review & Release runs those); the personal APK never goes on GitHub.
set -euo pipefail
TAG=${1:-}; APK=${2:-}; NOTES=${3:-}
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [ -f "$APK" ] && [ -f "$NOTES" ] || { echo "usage: gh-release.sh vX.Y.Z <apk> <notes.md>" >&2; exit 2; }
REPO=${SC_GH_REPO:-JadaE/swipe-clean}
NAME=$(basename "$APK"); [ "$NAME" = "SwipeClean-$TAG.apk" ] || { echo "REFUSING: the APK must be named SwipeClean-$TAG.apk" >&2; exit 1; }
AAPT=${AAPT:-${ANDROID_HOME:-$HOME/android-sdk}/build-tools/37.0.0/aapt}
if [ -x "$AAPT" ]; then
  BADGING=$("$AAPT" dump badging "$APK" 2>/dev/null | grep '^package:' | head -1 || true)
  PKG=$(printf '%s' "$BADGING" | sed -n "s/.*name='\([^']*\)'.*/\1/p"); VN=$(printf '%s' "$BADGING" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p")
  [ "$PKG" = com.jcaipps.swipeclean ] || { echo "REFUSING: this is not the store APK (only com.jcaipps.swipeclean goes on a public release)" >&2; exit 1; }
  [ "$VN" = "${TAG#v}" ] || { echo "REFUSING: the APK's version does not match $TAG" >&2; exit 1; }
elif [ "${SC_SKIP_APK_CHECK:-}" != 1 ]; then echo "REFUSING: cannot check the APK's package (aapt not found). Set AAPT=<path>." >&2; exit 1; fi
HEX=$(sha256sum -b "$APK" | awk '{print tolower($1)}')
[[ "$HEX" =~ ^[0-9a-f]{64}$ ]] || { echo "REFUSING: could not hash the APK" >&2; exit 1; }
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
SIDE="$OUT/$NAME.sha256"; printf '%s  %s\n' "$HEX" "$NAME" > "$SIDE"
BODY="$OUT/notes.md"; grep -viE '^[[:space:]]*sha-?256[[:space:]]*:' "$NOTES" > "$BODY" || true
printf '\nsha256: %s\n' "$HEX" >> "$BODY"
echo "tag $TAG  apk $NAME  sha256 ${HEX:0:16}... (the full hash goes in the notes and the .sha256 file)" >&2
if [ "${DRY_RUN:-}" = 1 ]; then echo "DRY RUN OK: would create $REPO release $TAG with $NAME + $NAME.sha256. Nothing published." >&2; exit 0; fi
gh release create "$TAG" "$APK" "$SIDE" --repo "$REPO" --verify-tag --title "Swipe Clean $TAG" --notes-file "$BODY"
DIG=$(gh api "repos/$REPO/releases/tags/$TAG" --jq ".assets[] | select(.name==\"$NAME\") | .digest // empty")
if [ -n "$DIG" ] && [ "$DIG" != "sha256:$HEX" ]; then echo "MISMATCH: GitHub reports a different digest for the APK. Delete the release and investigate." >&2; exit 1; fi
GOT=$(curl -fsSL "https://github.com/$REPO/releases/download/$TAG/$NAME" | sha256sum | awk '{print $1}')
[ "$GOT" = "$HEX" ] || { echo "MISMATCH: the published APK does not match the local file. Delete the release and investigate." >&2; exit 1; }
echo "published and verified: $TAG (download matches sha256 ${HEX:0:16}...)" >&2
