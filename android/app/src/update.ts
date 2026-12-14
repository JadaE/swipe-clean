// Shared helpers around the flavor's fetchLatest (channel.store.ts or channel.personal.ts,
// copied to the gitignored channel.ts by tools/gen-channel.sh from SC_FLAVOR).
// The only network calls in the app are that update check, at most once a day (or when you tap
// "Check for updates"), and the update file itself when you tap Download. No account, no token, and it never
// sends anything about your photos. Offline or any error: the check quietly reports "no update".
// Download: the app fetches the .apk itself, checks its SHA-256 against the one the release published, and only then
// opens Android's installer (installer.ts). Without a matching hash nothing is installed.
import { VERSION_NAME } from './version';
import { parseVersion, newerThan, UpdateInfo } from './release';
import { fetchLatest, isAllowedApkUrl } from './channel';
import { runUpdate, isInstallable, Outcome, Native } from './installer';
import { native } from './media';
export type { UpdateInfo, Outcome };
export { fetchLatest, isInstallable };
export const isNewer = (u: UpdateInfo | null, current = VERSION_NAME) => {
  const a = u && parseVersion(u.versionName), b = parseVersion(current);
  return !!a && !!b && newerThan(a, b);
};
export const downloadAndInstall = (u: UpdateInfo): Promise<Outcome> =>
  runUpdate(u, { native: native as unknown as Native | null, allowed: isAllowedApkUrl });
