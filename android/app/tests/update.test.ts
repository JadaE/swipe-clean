import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../src/release';
import { parseChannelFile } from '../src/channel.personal';
import { VERSION_NAME } from '../src/version';
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('PASS', name); };
const H1 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', H2 = 'f'.repeat(64);
const rel = (o: any = {}) => ({ tag_name: 'v0.0.8', draft: false, prerelease: false, html_url: `${R.RELEASES_PAGE}/tag/v0.0.8`, body: 'notes',
  assets: [{ name: 'SwipeClean-v0.0.8.apk', browser_download_url: `https://github.com/${R.REPO}/releases/download/v0.0.8/SwipeClean-v0.0.8.apk`, digest: 'sha256:' + H1 }], ...o });
const asset = (o: any = {}) => ({ name: 'SwipeClean-v0.0.8.apk', browser_download_url: `https://github.com/${R.REPO}/releases/download/v0.0.8/SwipeClean-v0.0.8.apk`, ...o });

t('checks the public GitHub latest-release API, with no here.now link', () => {
  assert.equal(R.LATEST_URL, 'https://api.github.com/repos/JadaE/swipe-clean/releases/latest');
  assert.ok(!/here\.now/.test(R.LATEST_URL + R.RELEASES_PAGE));
});
t('parses tags with or without a leading v, rejects junk', () => {
  assert.deepEqual(R.parseVersion('v0.0.7'), [0, 0, 7]); assert.deepEqual(R.parseVersion('1.2.3'), [1, 2, 3]);
  for (const j of ['', 'v1.2', 'latest', 'v1.2.3-beta', null, 7]) assert.equal(R.parseVersion(j as any), null);
});
t('compares versions numerically', () => {
  assert.ok(R.newerThan([0, 0, 10], [0, 0, 9])); assert.ok(R.newerThan([0, 1, 0], [0, 0, 99]));
  assert.ok(!R.newerThan([0, 0, 7], [0, 0, 7])); assert.ok(!R.newerThan([0, 0, 6], [0, 0, 7]));
});
t('a release links straight to its .apk asset', () => {
  const u = R.parseRelease(rel())!; assert.equal(u.versionName, '0.0.8'); assert.ok(u.apkUrl.endsWith('/releases/download/v0.0.8/SwipeClean-v0.0.8.apk'));
});
t('no apk asset: announced, but no link and no hash, so never installable (the release page is not a download link)', () => {
  const u = R.parseRelease(rel({ assets: [] }))!; assert.equal(u.apkUrl, null); assert.equal(u.sha256, null);
});
t('store hash: GitHub asset digest, or a sha256 line in the notes (stripped from the notes)', () => {
  assert.equal(R.parseRelease(rel())!.sha256, H1);
  const body = R.parseRelease(rel({ assets: [asset()], body: 'Fixes.\nsha256: ' + H1.toUpperCase() }))!;
  assert.equal(body.sha256, H1); assert.equal(body.notes, 'Fixes.');
  assert.equal(R.parseRelease(rel({ assets: [asset({ digest: 'sha256:' + H1 })], body: 'sha256: ' + H1 }))!.sha256, H1);
});
t('store hash fails closed: none, malformed, or two sources that disagree', () => {
  for (const j of [rel({ assets: [asset()], body: 'notes' }), rel({ assets: [asset({ digest: null })], body: '' }),
    rel({ assets: [asset({ digest: 'sha256:abc' })] }), rel({ assets: [asset({ digest: 'sha256:' + H1 })], body: 'sha256: ' + H2 }),
    rel({ assets: [asset({ digest: 'sha256:' + H1 })], body: 'sha256: nothex' }), rel({ assets: [asset()], body: 'sha256: ' + H1 + '\nsha256: ' + H2 })])
    assert.equal(R.parseRelease(j)!.sha256, null);
});
t('store hash is taken from the .apk asset only, not another file in the release', () => {
  const j = rel({ assets: [{ name: 'notes.txt', browser_download_url: `https://github.com/${R.REPO}/releases/download/v0.0.8/notes.txt`, digest: 'sha256:' + H1 }, asset()], body: '' });
  assert.equal(R.parseRelease(j)!.sha256, null);
});
t('links outside this repo are never used', () => {
  const u = R.parseRelease(rel({ html_url: 'https://evil.example/x', assets: [{ name: 'x.apk', browser_download_url: 'https://evil.example/x.apk' }] }))!;
  assert.equal(u.apkUrl, null); assert.equal(u.sha256, null);
});
t('drafts, prereleases, bad tags and junk give no update', () => {
  for (const j of [null, undefined, {}, 'x', rel({ draft: true }), rel({ prerelease: true }), rel({ tag_name: 'nightly' })]) assert.equal(R.parseRelease(j), null);
});
t('the current version is a valid x.y.z', () => { assert.ok(R.parseVersion(VERSION_NAME)); });
t('personal build: private version file must link to the same site', () => {
  const site = 'https://example-site.here.now/';
  const ok = parseChannelFile({ versionCode: 9, versionName: '0.0.9', apkUrl: site + 'x/SwipeClean-v0.0.9.apk', sha256: H1, notes: 'n' }, site)!;
  assert.equal(ok.versionName, '0.0.9'); assert.equal(ok.sha256, H1);
  for (const j of [null, {}, { versionCode: 9, versionName: '0.0.9', apkUrl: 'https://evil.example/x.apk' }, { versionCode: '9', versionName: '0.0.9', apkUrl: site + 'a.apk' }, { versionCode: 9, versionName: 'x', apkUrl: site + 'a.apk' }])
    assert.equal(parseChannelFile(j, site), null);
});
t('personal build: version.json sha256 is required for an install (missing, malformed or wrong type -> announced only)', () => {
  const site = 'https://example-site.here.now/'; const base = { versionCode: 9, versionName: '0.0.9', apkUrl: site + 'x/a.apk', notes: 'n' };
  assert.equal(parseChannelFile({ ...base, sha256: H1.toUpperCase() }, site)!.sha256, H1);
  for (const sha256 of [undefined, '', 'abc', H1 + '0', 5, null, H1 + '  a.apk\n' + H2 + '  a.apk']) assert.equal(parseChannelFile({ ...base, sha256 }, site)!.sha256, null);
  assert.equal(parseChannelFile({ ...base, sha256: H1, apkUrl: 'https://evil.example/a.apk' }, site), null);
});
t('store build only downloads from this repo\u2019s own release assets', () => {
  const store = fs.readFileSync(__dirname + '/../src/channel.store.ts', 'utf8');
  assert.ok(store.includes('isAllowedApkUrl = (u: string) => u.startsWith(DOWNLOAD_PREFIX)'));
  assert.equal(R.DOWNLOAD_PREFIX, 'https://github.com/JadaE/swipe-clean/releases/download/');
});
t('store build compiles in no private update channel', () => {
  const g = JSON.parse(fs.readFileSync(__dirname + '/../src/channel.generated.json', 'utf8'));
  if (process.env.SC_FLAVOR !== 'personal') assert.deepEqual(g, {});
});
const PRIVATE_IDS = ['privateSlug', 'privateUpdatePath', 'PRIVATE_SITE', 'PRIVATE_UPDATE_URL', 'updateChannelPath'];
const assertStoreClean = (src: string, label: string) => {
  assert.ok(!/here\.now/.test(src), label + ' contains here.now');
  for (const id of PRIVATE_IDS) assert.ok(!src.includes(id), label + ' contains ' + id);
};
t('store channel module has no here.now string or private identifier names', () => {
  if (process.env.SC_FLAVOR === 'personal') return;
  const store = fs.readFileSync(__dirname + '/../src/channel.store.ts', 'utf8');
  const generated = fs.readFileSync(__dirname + '/../src/channel.ts', 'utf8');
  assert.equal(generated, store);
  assertStoreClean(store, 'channel.store.ts');
  assertStoreClean(generated, 'channel.ts');
  assertStoreClean(fs.readFileSync(__dirname + '/../src/update.ts', 'utf8'), 'update.ts');
  assertStoreClean(fs.readFileSync(__dirname + '/../src/release.ts', 'utf8'), 'release.ts');
  assertStoreClean(fs.readFileSync(__dirname + '/../src/apkIntegrity.ts', 'utf8'), 'apkIntegrity.ts');
  assertStoreClean(fs.readFileSync(__dirname + '/../src/installer.ts', 'utf8'), 'installer.ts');
  assertStoreClean(fs.readFileSync(__dirname + '/../modules/swipeclean-media/android/src/main/java/expo/modules/swipecleanmedia/ApkUpdate.kt', 'utf8'), 'ApkUpdate.kt');
});
console.log(`update: ${n} passed`);
