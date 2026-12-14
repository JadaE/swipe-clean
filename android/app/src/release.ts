// Pure helpers for the update check (no React Native imports, so tests can run them in Node).
import { agreeOnHash, readBodyHashes, readDigest } from './apkIntegrity';
export const REPO = 'JadaE/swipe-clean';
export const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
export const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
/** sha256 is the APK's SHA-256 (64 lowercase hex), or null when the channel did not publish one that can be trusted; apkUrl is null when there is no APK link.
 *  An update with a null apkUrl or sha256 is only announced, never downloaded or installed (see installer.ts). */
export type UpdateInfo = { versionName: string; apkUrl: string | null; sha256: string | null; notes: string };

/** "v0.0.7" / "0.0.7" -> [0,0,7]; anything else -> null. */
export function parseVersion(v: unknown): number[] | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** a > b ? */
export function newerThan(a: number[], b: number[]) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
/** Turns a GitHub "latest release" JSON object into UpdateInfo, or null if it is not a usable, safe release.
 *  The APK's SHA-256 comes from GitHub's own digest on the .apk asset and/or a "sha256: <hex>" line in the release notes.
 *  Every hash that is given must agree; none, a malformed one, or a disagreement -> sha256 null (announced, never installed).
 *  The release page is never used as a download link. */
export function parseRelease(j: any): UpdateInfo | null {
  if (!j || j.draft || j.prerelease) return null;
  const v = parseVersion(j.tag_name); if (!v) return null;
  const apk = Array.isArray(j.assets) ? j.assets.find((a: any) => a && typeof a.name === 'string' && /\.apk$/i.test(a.name)
    && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(DOWNLOAD_PREFIX)) : null;
  const body = readBodyHashes(j.body);
  const digest = readDigest(apk ? apk.digest : undefined);
  const sha256 = apk && !body.bad && !digest.bad ? agreeOnHash([digest.hash, ...body.hashes]) : null;
  return { versionName: v.join('.'), apkUrl: apk ? apk.browser_download_url : null, sha256, notes: body.notes.slice(0, 400) };
}
/** Anonymous GET of JSON with a 10s timeout. Not-OK or empty -> null. loud=true rethrows network errors. */
export async function fetchUpdateJson(url: string, accept: string, loud = false): Promise<any | null> {
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 10000) : null;
    try {
      const r = await fetch(url, { method: 'GET', headers: { Accept: accept }, signal: ctl?.signal });
      if (!r.ok) return null; // 404 / 403 / etc: treat as "nothing new"
      return await r.json();
    } finally { if (t) clearTimeout(t); }
  } catch (e) { if (loud) throw e; return null; } // offline / timeout / bad JSON
}
