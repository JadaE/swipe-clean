// Download -> verify -> install, with the native pieces injected so the order of steps can be tested in Node.
// Fail closed: an update with no verified hash, or a link outside this flavor's own update site, is never downloaded.
import type { UpdateInfo } from './release';
import { parseSha256 } from './apkIntegrity';

export type DownloadResult = 'ok' | 'hash_mismatch' | 'cert_mismatch' | 'incomplete' | 'failed';
export type InstallResult = 'started' | 'needs_permission' | 'failed';
export type Native = {
  downloadApk(url: string, sha256: string): Promise<DownloadResult>; // writes only Swipe Clean's own cache; deletes the file unless it matches
  installApk(): Promise<InstallResult>;                              // opens Android's installer for that one verified file
};
export type Outcome = { ok: boolean; message: string };

export const MSG = {
  unverified: 'This update couldn’t be verified, so it wasn’t downloaded. Try again later.',
  checkFailed: 'This update failed a security check and was discarded. It was not installed.',
  downloadFailed: 'Download failed. Check your connection and try again.',
  needsPermission: 'To install updates, allow Swipe Clean in the Android screen that just opened, then tap Download again.',
  unavailable: 'Updating from inside the app isn’t available on this phone.',
  started: 'Verified. Android will ask you to confirm the install.'
};

export const isInstallable = (u: UpdateInfo | null): u is UpdateInfo & { apkUrl: string; sha256: string } =>
  !!u && typeof u.apkUrl === 'string' && u.apkUrl.length > 0 && typeof u.sha256 === 'string' && parseSha256(u.sha256) === u.sha256;

export async function runUpdate(u: UpdateInfo, deps: { native: Native | null; allowed: (url: string) => boolean }): Promise<Outcome> {
  if (!isInstallable(u) || !deps.allowed(u.apkUrl)) return { ok: false, message: MSG.unverified };
  if (!deps.native) return { ok: false, message: MSG.unavailable };
  let d: DownloadResult;
  try { d = await deps.native.downloadApk(u.apkUrl, u.sha256); } catch { d = 'failed'; }
  if (d === 'hash_mismatch' || d === 'cert_mismatch') return { ok: false, message: MSG.checkFailed };
  if (d !== 'ok') return { ok: false, message: MSG.downloadFailed };
  let i: InstallResult;
  try { i = await deps.native.installApk(); } catch { i = 'failed'; }
  if (i === 'needs_permission') return { ok: false, message: MSG.needsPermission };
  if (i !== 'started') return { ok: false, message: MSG.downloadFailed };
  return { ok: true, message: MSG.started };
}
