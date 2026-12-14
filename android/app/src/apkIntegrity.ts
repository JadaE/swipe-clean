// Pure helpers for checking an update APK's SHA-256 (no React Native imports, so tests can run them in Node).
// The hash itself is computed on the phone, in native code, while the file downloads (see swipeclean-media).
const HEX64 = /^[0-9a-f]{64}$/;

/** A bare 64-hex SHA-256, or sha256sum lines ("<hex>  name" / "<hex> *name"). Lowercased. Empty, wrong length, non-hex, or two different hashes -> null. */
export function parseSha256(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  let found: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const hex = (line.trim().split(/\s+/)[0] || '').toLowerCase();
    if (!HEX64.test(hex) || (found !== null && found !== hex)) return null;
    found = hex;
  }
  return found;
}

/** Same hash? Both sides must be valid lowercase hex; compares all 64 characters without stopping at the first difference. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!HEX64.test(a) || !HEX64.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const bareHex = (s: string): string | null => { const h = parseSha256(s); return h && s.trim().toLowerCase() === h ? h : null; };

/** GitHub's own asset digest, "sha256:<hex>". No digest -> { hash: null }. Present but malformed -> bad. Other algorithms are ignored. */
export function readDigest(digest: unknown): { hash: string | null; bad: boolean } {
  if (digest === undefined || digest === null || digest === '') return { hash: null, bad: false };
  if (typeof digest !== 'string') return { hash: null, bad: true };
  const m = digest.match(/^\s*([a-z0-9-]+):(.*)$/i);
  if (!m) return { hash: null, bad: true };
  if (m[1].toLowerCase() !== 'sha256') return { hash: null, bad: false };
  const h = bareHex(m[2]);
  return h ? { hash: h, bad: false } : { hash: null, bad: true };
}

/** "sha256: <hex>" lines in release notes: the hashes found, whether any such line was malformed, and the notes without those lines. */
export function readBodyHashes(body: unknown): { hashes: string[]; bad: boolean; notes: string } {
  const hashes: string[] = []; let bad = false; const keep: string[] = [];
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*sha-?256\s*:\s*(.*)$/i);
    if (!m) { keep.push(line); continue; }
    const h = bareHex(m[1]);
    if (h) hashes.push(h); else bad = true;
  }
  return { hashes, bad, notes: keep.join('\n').trim() };
}

/** Fail closed: at least one hash, and every hash given must agree. Otherwise null (the update is not installable). */
export function agreeOnHash(hashes: (string | null)[]): string | null {
  const have = hashes.filter((h): h is string => !!h);
  if (!have.length) return null;
  return have.every(h => timingSafeEqualHex(h, have[0])) ? have[0] : null;
}
