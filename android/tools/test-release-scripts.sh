#!/usr/bin/env bash
# Offline tests for tools/check-clean-tag.sh (release build gate) and tools/gh-release.sh (publishes the store APK with its sha256).
# Everything happens in a temp folder with fake git remotes and fake gh/curl/aapt programs. Nothing touches the network or the real repo.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
pass=0; failn=0
ok() { pass=$((pass+1)); echo "PASS $1"; }
bad() { failn=$((failn+1)); echo "FAIL $1"; }
expect_ok() { local n=$1; shift; if "$@" >"$W/out" 2>&1; then ok "$n"; else bad "$n"; sed 's/^/   /' "$W/out"; fi; }
expect_refuse() { local n=$1 pat=$2; shift 2; if "$@" >"$W/out" 2>&1; then bad "$n (should have refused)"; else if grep -q -- "$pat" "$W/out"; then ok "$n"; else bad "$n (wrong reason)"; sed 's/^/   /' "$W/out"; fi; fi; }

# ---------- check-clean-tag.sh ----------
mk() { # fresh repo with origin; version 1.2.3, tag v1.2.3
  cd "$W"; rm -rf "$W/r" "$W/o.git"; git init -q --bare "$W/o.git"; git init -q "$W/r"; cd "$W/r"
  git config user.email t@example.test; git config user.name t
  mkdir -p android/tools android/app/src; cp "$HERE/check-clean-tag.sh" android/tools/
  echo '{"expo":{"version":"1.2.3","android":{"versionCode":5}}}' > android/app/app.json
  echo "export const VERSION_NAME = '1.2.3'; export const VERSION_CODE = 5;" > android/app/src/version.ts
  printf 'node_modules/\nandroid/dist/\nandroid/app/src/channel.ts\n*.stray.ts\n' > .gitignore
  git add -A; git commit -qm init; git tag -a v1.2.3 -m v1.2.3; git remote add origin "$W/o.git"; git push -q origin HEAD:refs/heads/main --tags 2>/dev/null
}
GATE() { bash "$W/r/android/tools/check-clean-tag.sh" "$@"; }
mk; expect_ok "gate: clean checkout of the tag passes" GATE v1.2.3
mkdir -p android/app/node_modules/x android/dist; echo x > android/app/node_modules/x/i.js; echo x > android/dist/a.apk; echo x > android/app/src/channel.ts
expect_ok "gate: normal build leftovers (node_modules, dist, channel.ts) are fine" GATE v1.2.3
echo x > new.txt; expect_refuse "gate: untracked file" "not clean" GATE v1.2.3; rm new.txt
echo '// edit' >> android/app/src/version.ts; expect_refuse "gate: modified tracked file" "not clean" GATE v1.2.3; git checkout -q android/app/src/version.ts
echo x > android/app/src/sneaky.stray.ts; expect_refuse "gate: ignored file that is not an expected leftover" "ignored files" GATE v1.2.3; rm android/app/src/sneaky.stray.ts
echo y > y.txt; git add y.txt; git commit -qm more; expect_refuse "gate: HEAD is ahead of the tag" "not the commit" GATE v1.2.3
git checkout -q v1.2.3 2>/dev/null; expect_ok "gate: detached HEAD at the tag passes" GATE v1.2.3
git tag v1.2.4; expect_refuse "gate: lightweight tag" "not an annotated tag" GATE v1.2.4
git tag -a v1.2.5 -m x; expect_refuse "gate: tag that is not on origin" "origin has no annotated tag" GATE v1.2.5
git push -q origin v1.2.5 2>/dev/null; expect_refuse "gate: tag and app.json disagree on the version" "does not match tag" GATE v1.2.5
git commit -q --allow-empty -m moved; git tag -a -f v1.2.3 -m moved HEAD >/dev/null 2>&1; expect_refuse "gate: local tag moved off origin's" "different commit" GATE v1.2.3
expect_refuse "gate: bad argument" "usage" GATE latest
mk; echo "export const VERSION_NAME = '1.2.3'; export const VERSION_CODE = 6;" > android/app/src/version.ts; git commit -qam v; git tag -d v1.2.3 >/dev/null; git tag -a v1.2.3 -m again; git push -q -f origin v1.2.3 2>/dev/null
expect_refuse "gate: app.json and version.ts disagree on versionCode" "disagree" GATE v1.2.3

# ---------- gh-release.sh ----------
cd "$W"; mkdir -p bin; : > "$W/gh.log"
cat > bin/aapt <<'EOS'
#!/usr/bin/env bash
echo "package: name='$FAKE_PKG' versionCode='7' versionName='$FAKE_VER' platformBuildVersionName='15'"
EOS
cat > bin/gh <<'EOS'
#!/usr/bin/env bash
echo "gh $*" >> "$W/gh.log"
if [ "$1" = release ]; then
  cp "$4" "$W/apk.out"; cp "$5" "$W/side.out"
  while [ $# -gt 0 ]; do [ "$1" = --notes-file ] && cp "$2" "$W/notes.out"; shift; done
fi
if [ "$1" = api ]; then echo "$FAKE_DIGEST"; fi
EOS
cat > bin/curl <<'EOS'
#!/usr/bin/env bash
cat "$FAKE_DL"
EOS
chmod +x bin/*; export W
printf 'apk-bytes' > SwipeClean-v0.0.11.apk; printf 'other-bytes' > other.apk; printf 'Fixes.\nsha256: %s\n' "$(printf 'a%.0s' {1..64})" > notes.md
HEX=$(sha256sum -b SwipeClean-v0.0.11.apk | awk '{print $1}')
GH() { PATH="$W/bin:$PATH" AAPT="$W/bin/aapt" FAKE_PKG=${PKG:-com.jcaipps.swipeclean} FAKE_VER=${VER:-0.0.11} FAKE_DIGEST="${DIG-sha256:$HEX}" FAKE_DL="${DL:-$W/SwipeClean-v0.0.11.apk}" bash "$HERE/gh-release.sh" "$@"; }
DRY_RUN=1 expect_ok "release: dry run passes for the store APK" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
[ ! -s "$W/gh.log" ] && ok "release: dry run never calls gh" || bad "release: dry run never calls gh"
expect_ok "release: publishes the APK with the sidecar and the hash line" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
[ "$(tail -1 "$W/notes.out")" = "sha256: $HEX" ] && ok "release: notes end with the real sha256 line" || bad "release: notes end with the real sha256 line"
[ "$(grep -c '^sha256:' "$W/notes.out")" = 1 ] && ok "release: an old sha256 line in the notes is replaced, not duplicated" || bad "release: old sha256 line replaced"
[ "$(cat "$W/side.out")" = "$HEX  SwipeClean-v0.0.11.apk" ] && ok "release: sidecar is a sha256sum line" || bad "release: sidecar is a sha256sum line"
DIG=sha256:$(printf 'b%.0s' {1..64}) expect_refuse "release: GitHub digest differs" "MISMATCH" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
DL="$W/other.apk" expect_refuse "release: downloaded bytes differ" "MISMATCH" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
DIG= expect_ok "release: GitHub reports no digest, the download is still checked" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
PKG=com.jada.swipeclean DRY_RUN=1 expect_refuse "release: the personal APK is refused" "not the store APK" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
VER=0.0.12 DRY_RUN=1 expect_refuse "release: APK version must match the tag" "does not match" GH v0.0.11 SwipeClean-v0.0.11.apk notes.md
DRY_RUN=1 expect_refuse "release: file name must match the tag" "must be named" GH v0.0.12 SwipeClean-v0.0.11.apk notes.md
DRY_RUN=1 expect_refuse "release: cannot check the package -> refuses" "cannot check" env AAPT=/nonexistent PATH="$W/bin:$PATH" bash "$HERE/gh-release.sh" v0.0.11 SwipeClean-v0.0.11.apk notes.md
expect_refuse "release: usage" "usage" GH v0.0.11

echo "release scripts: $pass passed, $failn failed"; [ "$failn" = 0 ]
