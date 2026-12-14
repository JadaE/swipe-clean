import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as H from '../src/apkIntegrity';
import { runUpdate, isInstallable, MSG, Native, DownloadResult, InstallResult } from '../src/installer';
import type { UpdateInfo } from '../src/release';
let n = 0; const t = (name: string, f: () => void | Promise<void>) => { pending.push((async () => { await f(); n++; console.log('PASS', name); })()); };
const pending: Promise<void>[] = [];
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'; // known SHA-256 of "abc"
const OTHER = sha('something else');

t('known hash vector', () => { assert.equal(sha('abc'), ABC); });
t('parseSha256: bare hex, any case, trimmed', () => {
  assert.equal(H.parseSha256(ABC), ABC); assert.equal(H.parseSha256('  ' + ABC.toUpperCase() + '\n'), ABC);
});
t('parseSha256: sha256sum lines ("  " and " *" forms)', () => {
  assert.equal(H.parseSha256(ABC + '  SwipeClean-v0.0.11.apk\n'), ABC);
  assert.equal(H.parseSha256(ABC + ' *SwipeClean-v0.0.11.apk'), ABC);
  assert.equal(H.parseSha256(ABC + '  a.apk\n' + ABC.toUpperCase() + '  a.apk\n'), ABC);
});
t('parseSha256: rejects empty, wrong length, non-hex, a line with no hex, and two different hashes', () => {
  for (const bad of ['', '  \n', ABC.slice(1), ABC + '0', 'g' + ABC.slice(1), 'SwipeClean.apk', 'sha256: ' + ABC, ABC + '  a.apk\n' + OTHER + '  a.apk', null, undefined, 7, {}])
    assert.equal(H.parseSha256(bad as any), null, String(bad));
});
t('timingSafeEqualHex', () => {
  assert.ok(H.timingSafeEqualHex(ABC, ABC)); assert.ok(!H.timingSafeEqualHex(ABC, OTHER));
  assert.ok(!H.timingSafeEqualHex(ABC, ABC.slice(1))); assert.ok(!H.timingSafeEqualHex(ABC, ABC.slice(0, 63) + 'x'));
  assert.ok(!H.timingSafeEqualHex(ABC, ABC.toUpperCase())); // callers lowercase first
  assert.ok(!H.timingSafeEqualHex('', ''));
  const flipped = ABC.slice(0, 63) + (ABC[63] === '0' ? '1' : '0'); assert.ok(!H.timingSafeEqualHex(ABC, flipped)); // last-character difference
});
t('readDigest: sha256 digest, none, other algorithm, malformed', () => {
  assert.deepEqual(H.readDigest('sha256:' + ABC), { hash: ABC, bad: false });
  assert.deepEqual(H.readDigest('SHA256:' + ABC.toUpperCase()), { hash: ABC, bad: false });
  for (const none of [undefined, null, '']) assert.deepEqual(H.readDigest(none), { hash: null, bad: false });
  assert.deepEqual(H.readDigest('sha512:' + 'a'.repeat(128)), { hash: null, bad: false });
  for (const bad of ['sha256:', 'sha256:abc', 'sha256:' + ABC + 'x', ABC, 5]) assert.equal(H.readDigest(bad as any).bad, true, String(bad));
});
t('readBodyHashes: finds the sha256 line, strips it from the notes, flags a malformed one', () => {
  const r = H.readBodyHashes('Calendar cleanups.\nsha256: ' + ABC + '\nMore notes');
  assert.deepEqual(r.hashes, [ABC]); assert.equal(r.bad, false); assert.equal(r.notes, 'Calendar cleanups.\nMore notes');
  assert.deepEqual(H.readBodyHashes('SHA256: ' + ABC.toUpperCase() + '\r\n').hashes, [ABC]);
  assert.equal(H.readBodyHashes('sha256: 1234').bad, true);
  assert.equal(H.readBodyHashes('sha256: ' + ABC + ' extra').bad, true);
  assert.deepEqual(H.readBodyHashes('no hash here'), { hashes: [], bad: false, notes: 'no hash here' });
  assert.deepEqual(H.readBodyHashes(null), { hashes: [], bad: false, notes: '' });
});
t('agreeOnHash: needs one, all must agree', () => {
  assert.equal(H.agreeOnHash([ABC]), ABC); assert.equal(H.agreeOnHash([null, ABC, ABC]), ABC);
  assert.equal(H.agreeOnHash([]), null); assert.equal(H.agreeOnHash([null]), null); assert.equal(H.agreeOnHash([ABC, OTHER]), null);
});

// ---- installer: order of steps, with the native side stubbed (it models the real contract: delete on mismatch, never install a bad file) ----
const APK = 'https://example.test/releases/download/v1/app.apk';
const upd = (o: Partial<UpdateInfo> = {}): UpdateInfo => ({ versionName: '0.0.11', apkUrl: APK, sha256: ABC, notes: '', ...o });
const stub = (file: Buffer | null, opts: { cert?: boolean; throws?: boolean; install?: InstallResult } = {}) => {
  const calls: string[] = []; let kept = false;
  const native: Native = {
    async downloadApk(url: string, expected: string): Promise<DownloadResult> {
      calls.push('download:' + url); kept = false;
      if (opts.throws) throw new Error('boom');
      if (!file) return 'incomplete';
      if (!H.timingSafeEqualHex(sha(file), expected)) return 'hash_mismatch'; // file deleted
      if (opts.cert === false) return 'cert_mismatch';
      kept = true; return 'ok';
    },
    async installApk(): Promise<InstallResult> { calls.push('install'); return kept ? (opts.install ?? 'started') : 'failed'; }
  };
  return { native, calls };
};
const allow = (u: string) => u.startsWith('https://example.test/releases/download/');

t('match: downloads, then installs', async () => {
  const s = stub(Buffer.from('abc')); const r = await runUpdate(upd(), { native: s.native, allowed: allow });
  assert.deepEqual(s.calls, ['download:' + APK, 'install']); assert.equal(r.ok, true);
});
t('mismatch: the installer is never called, neutral message', async () => {
  const s = stub(Buffer.from('abd')); const r = await runUpdate(upd(), { native: s.native, allowed: allow });
  assert.deepEqual(s.calls, ['download:' + APK]); assert.equal(r.ok, false); assert.equal(r.message, MSG.checkFailed);
  assert.ok(/not installed/.test(r.message));
});
t('uppercase hash from a channel still matches once parsed', async () => {
  const s = stub(Buffer.from('abc')); const r = await runUpdate(upd({ sha256: H.parseSha256(ABC.toUpperCase()) }), { native: s.native, allowed: allow });
  assert.equal(r.ok, true);
});
t('wrong package / certificate: discarded, no install', async () => {
  const s = stub(Buffer.from('abc'), { cert: false }); const r = await runUpdate(upd(), { native: s.native, allowed: allow });
  assert.deepEqual(s.calls, ['download:' + APK]); assert.equal(r.message, MSG.checkFailed);
});
t('partial download or thrown error: no install, retryable message', async () => {
  for (const s of [stub(null), stub(Buffer.from('abc'), { throws: true })]) {
    const r = await runUpdate(upd(), { native: s.native, allowed: allow });
    assert.deepEqual(s.calls, ['download:' + APK]); assert.equal(r.ok, false); assert.equal(r.message, MSG.downloadFailed);
  }
});
t('missing, malformed or absent hash/link: nothing is downloaded (fail closed)', async () => {
  for (const u of [upd({ sha256: null }), upd({ sha256: ABC.slice(1) }), upd({ sha256: ABC.toUpperCase() }), upd({ apkUrl: null }), upd({ apkUrl: '' })]) {
    const s = stub(Buffer.from('abc')); const r = await runUpdate(u, { native: s.native, allowed: allow });
    assert.deepEqual(s.calls, []); assert.equal(r.ok, false); assert.equal(r.message, MSG.unverified);
  }
});
t('a link outside the flavor\u2019s allowed site is never downloaded', async () => {
  const s = stub(Buffer.from('abc')); const r = await runUpdate(upd({ apkUrl: 'https://evil.example/x.apk' }), { native: s.native, allowed: allow });
  assert.deepEqual(s.calls, []); assert.equal(r.message, MSG.unverified);
});
t('no native module (tests / non-Android): does nothing', async () => {
  const r = await runUpdate(upd(), { native: null, allowed: allow }); assert.equal(r.ok, false); assert.equal(r.message, MSG.unavailable);
});
t('"allow installs" screen: reported, nothing else happens', async () => {
  const s = stub(Buffer.from('abc'), { install: 'needs_permission' }); const r = await runUpdate(upd(), { native: s.native, allowed: allow });
  assert.equal(r.ok, false); assert.equal(r.message, MSG.needsPermission);
});
t('isInstallable needs both a link and a clean hash', () => {
  assert.ok(isInstallable(upd())); assert.ok(!isInstallable(null)); assert.ok(!isInstallable(upd({ sha256: null }))); assert.ok(!isInstallable(upd({ apkUrl: null })));
});
t('messages are neutral (no pre-selected or suggested deletions, no shouting)', () => {
  for (const m of Object.values(MSG)) assert.ok(!/delete|remove|!/i.test(m.replace('was discarded', '')), m);
});
Promise.all(pending).then(() => console.log(n + ' apk integrity tests passed')).catch(e => { console.error(e); process.exit(1); });
