#!/usr/bin/env bash
# Release build gate: succeeds only when this folder is a clean checkout of the exact release tag.
# Usage: bash android/tools/check-clean-tag.sh vX.Y.Z      (build-apk.sh runs it when SC_RELEASE_TAG=vX.Y.Z)
# Refuses when:
#   - the tag is missing, is not an annotated tag, or HEAD is not the commit it points to
#   - origin does not have the same tag on the same commit (a local-only or moved tag)
#   - there is any change or untracked file, or an ignored file that is not on the short list of expected build leftovers
#   - the tag, app/app.json and app/src/version.ts do not all name the same version and versionCode
# Prints reasons and paths only. Reads nothing secret, changes nothing.
set -euo pipefail
TAG=${1:-}
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: check-clean-tag.sh vX.Y.Z" >&2; exit 2; }
D=$(cd "$(dirname "$0")/.." && pwd)
ROOT=$(git -C "$D" rev-parse --show-toplevel 2>/dev/null) || { echo "REFUSING: not a git checkout. Build from a clean clone of the tag." >&2; exit 1; }
g() { git -C "$ROOT" "$@"; }
fail() { echo "REFUSING (release build): $1" >&2; exit 1; }

[ "$(g cat-file -t "refs/tags/$TAG" 2>/dev/null || true)" = tag ] || fail "$TAG is not an annotated tag in this checkout"
TAGC=$(g rev-parse "refs/tags/$TAG^{commit}"); HEADC=$(g rev-parse HEAD)
[ "$TAGC" = "$HEADC" ] || fail "HEAD (${HEADC:0:7}) is not the commit $TAG points to (${TAGC:0:7}); check out the tag"

REMOTE=$(g ls-remote --tags origin "refs/tags/$TAG" "refs/tags/$TAG^{}" 2>/dev/null) || fail "could not read tags from origin"
REMC=$(printf '%s\n' "$REMOTE" | awk -v t="refs/tags/$TAG^{}" '$2==t{print $1}')
[ -n "$REMC" ] || fail "origin has no annotated tag $TAG"
[ "$REMC" = "$TAGC" ] || fail "origin's $TAG points to a different commit (${REMC:0:7}) than this checkout (${TAGC:0:7})"

[ -z "$(g status --porcelain --untracked-files=all)" ] || { g status --porcelain --untracked-files=all | sed 's/^/  /' >&2; fail "the working tree is not clean (changes or untracked files above)"; }
# Ignored files are fine only when they are normal build leftovers.
BAD=$(g ls-files --others --ignored --exclude-standard --directory | grep -vE '(^|/)node_modules/$|^android/dist/$|^android/app/\.expo/$|^android/app/android/$|^android/app/src/channel\.ts$|^android/app/src/channel\.generated\.json$|^config\.local\.json$|^(android/)?keys/$' || true)
[ -z "$BAD" ] || { printf '%s\n' "$BAD" | sed 's/^/  ignored: /' >&2; fail "ignored files that are not expected build leftovers (use a fresh clone of the tag)"; }

V=${TAG#v}
AJ=$(cd "$D/app" && node -e "const a=require('./app.json').expo;console.log(a.version+':'+a.android.versionCode)")
VT=$(sed -n "s/.*VERSION_NAME = '\([^']*\)'.*/\1/p" "$D/app/src/version.ts" | head -1):$(sed -n 's/.*VERSION_CODE = \([0-9][0-9]*\).*/\1/p' "$D/app/src/version.ts" | head -1)
[ "${AJ%%:*}" = "$V" ] || fail "app.json version ${AJ%%:*} does not match tag $TAG"
[ "$AJ" = "$VT" ] || fail "app.json ($AJ) and src/version.ts ($VT) disagree"
echo "release build gate OK: clean checkout of $TAG (${HEADC:0:7})" >&2
