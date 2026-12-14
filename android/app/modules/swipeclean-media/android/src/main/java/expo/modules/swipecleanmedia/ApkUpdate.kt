package expo.modules.swipecleanmedia

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** FileProvider that lets Android's installer read the one verified update file (see res/xml/swipeclean_update_paths.xml). */
class SwipeCleanUpdateProvider : FileProvider()

/**
 * In-app update: download the .apk over https into Swipe Clean's own cache, hash it while it downloads, and keep it only if
 * its SHA-256 equals the one the release published AND it is this same app (package name and signing certificate).
 * Anything else is deleted. Only a kept file can be handed to Android's installer, which still asks the user to confirm.
 * The link and the expected hash come from JS (src/installer.ts, which checks them first); no address is stored here.
 * Touches nothing but its own cache folder. Never reads photos.
 */
object ApkUpdate {
  private const val TAG = "SwipeCleanUpdate"
  private const val MAX_BYTES = 300L * 1024 * 1024
  private val HEX64 = Regex("^[0-9a-f]{64}$")

  private fun dir(ctx: Context) = File(ctx.cacheDir, "sc-update").apply { mkdirs() }
  private fun verified(ctx: Context) = File(dir(ctx), "update-verified.apk")
  fun authority(ctx: Context) = ctx.packageName + ".swipeclean.updates"

  /** Removes any earlier download (also called when the app starts, so a used or abandoned update never lingers). */
  fun clear(ctx: Context) { dir(ctx).listFiles()?.forEach { it.delete() } }

  private fun hexToBytes(h: String) = ByteArray(32) { i -> h.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

  /** "ok" | "hash_mismatch" | "cert_mismatch" | "incomplete" | "failed". Only "ok" leaves a file behind. */
  fun download(ctx: Context, url: String, expectedSha256: String): String {
    val want = expectedSha256.trim().lowercase()
    if (!HEX64.matches(want)) return "failed"
    val u = try { URL(url) } catch (e: Exception) { return "failed" }
    if (u.protocol != "https") return "failed"
    clear(ctx)
    val tmp = File(dir(ctx), "update-download.part")
    var conn: HttpURLConnection? = null
    var keep = false
    try {
      conn = u.openConnection() as HttpURLConnection
      conn.requestMethod = "GET"; conn.connectTimeout = 15000; conn.readTimeout = 60000
      conn.setRequestProperty("Accept-Encoding", "identity") // exact bytes, so Content-Length means the file size
      if (conn.responseCode != 200 || conn.url.protocol != "https") return "failed"
      val len = conn.contentLengthLong
      if (len > MAX_BYTES) return "failed"
      val md = MessageDigest.getInstance("SHA-256")
      var total = 0L
      try {
        conn.inputStream.use { inp -> FileOutputStream(tmp).use { out ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = inp.read(buf); if (n < 0) break
            total += n; if (total > MAX_BYTES) return "failed"
            md.update(buf, 0, n); out.write(buf, 0, n)
          }
        } }
      } catch (e: java.io.IOException) { Log.w(TAG, "apk_download_incomplete"); return "incomplete" }
      if (total == 0L || (len >= 0 && total != len)) { Log.w(TAG, "apk_download_incomplete"); return "incomplete" }
      val got = md.digest()
      if (!MessageDigest.isEqual(got, hexToBytes(want))) { Log.w(TAG, "apk_hash_mismatch expected=" + want.take(8) + " got=" + hex(got).take(8)); return "hash_mismatch" }
      if (!sameApp(ctx, tmp)) { Log.w(TAG, "apk_cert_mismatch"); return "cert_mismatch" }
      keep = tmp.renameTo(verified(ctx))
      if (keep) Log.i(TAG, "apk_hash_ok")
      return if (keep) "ok" else "failed"
    } catch (e: Exception) {
      Log.w(TAG, "apk_download_failed")
      return "failed"
    } finally {
      conn?.disconnect()
      if (!keep) { tmp.delete(); verified(ctx).delete() }
    }
  }

  /** Same package name as this app, and signed by the same certificate(s) as the installed app. */
  @Suppress("DEPRECATION")
  private fun sameApp(ctx: Context, apk: File): Boolean {
    val pm = ctx.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val archive = pm.getPackageArchiveInfo(apk.absolutePath, flags) ?: return false
    if (archive.packageName != ctx.packageName) return false
    val mine = certs(pm.getPackageInfo(ctx.packageName, flags))
    val theirs = certs(archive)
    return theirs.isNotEmpty() && theirs == mine
  }

  @Suppress("DEPRECATION")
  private fun certs(pi: PackageInfo): Set<String> {
    val sigs = if (Build.VERSION.SDK_INT >= 28) pi.signingInfo?.apkContentsSigners else pi.signatures
    return sigs?.map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }?.toSet() ?: emptySet()
  }

  /** "started" | "needs_permission" | "failed". Installs only the file download() kept. */
  fun install(ctx: Context): String {
    val f = verified(ctx)
    if (!f.isFile || f.length() == 0L) return "failed"
    if (Build.VERSION.SDK_INT >= 26 && !ctx.packageManager.canRequestPackageInstalls()) {
      ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return "needs_permission"
    }
    val uri = FileProvider.getUriForFile(ctx, authority(ctx), f)
    ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    return "started"
  }
}
