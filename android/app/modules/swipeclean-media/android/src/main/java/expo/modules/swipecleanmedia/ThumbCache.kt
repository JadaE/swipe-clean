package expo.modules.swipecleanmedia

import java.io.File
import java.security.MessageDigest

/**
 * Thumbnail cache file names and pruning. Pure JVM code (no Android classes) so it can be unit-tested on the box.
 *
 * Old scheme: "t" + uri.hashCode() (32-bit) + "_" + size + ".jpg". Two different items can share a 32-bit hash
 * (~10% chance of at least one colliding pair in a 30,000-item library), and a collision served the OTHER item's
 * cached thumbnail. New scheme: kind (i = image, v = video) + MediaStore id + size + the item's date_modified, so
 * every item/size/version has its own file and an edited item gets a fresh thumbnail.
 */
object ThumbCache {
  private val NEW_NAME = Regex("""^t_(?:[iv][0-9]+|h[0-9a-f]{32})_[0-9]+_[0-9]+\.jpg$""")

  /** MediaStore kind + id from a content URI, or null if the URI doesn't end in a numeric id. */
  fun keyFor(uri: String): String? {
    val path = uri.substringBefore('?').substringBefore('#')
    val last = path.substringAfterLast('/')
    if (last.isEmpty() || !last.all { it in '0'..'9' } || last.length > 19) return null
    val id = last.toLongOrNull() ?: return null
    val kind = if (path.contains("/video/") || path.contains("/videos/")) "v" else "i"
    return kind + id
  }

  fun cacheName(uri: String, size: Int, modified: Long): String {
    val key = keyFor(uri) ?: ("h" + sha128(uri))
    return "t_" + key + "_" + size + "_" + (if (modified < 0) 0 else modified) + ".jpg"
  }

  fun isNewName(name: String) = NEW_NAME.matches(name)

  private fun sha128(s: String): String =
    MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).take(16).joinToString("") { "%02x".format(it) }

  /**
   * Cache-only cleanup (never touches photos or videos): deletes files left by the old naming scheme and unfinished
   * writes, then, if the cache is over [maxBytes], deletes least-recently-used files until it is at or under [targetBytes].
   * Returns the number of files deleted.
   */
  fun prune(dir: File, maxBytes: Long, targetBytes: Long, now: Long = System.currentTimeMillis()): Int {
    val files = dir.listFiles() ?: return 0
    var deleted = 0
    val keep = ArrayList<File>()
    for (f in files) {
      if (!f.isFile) continue
      val stale = !isNewName(f.name)
      // unfinished writes older than an hour (a fresh one may be in progress)
      val oldPart = f.name.endsWith(".part") && now - f.lastModified() > 3600_000
      if ((stale && !f.name.endsWith(".part")) || oldPart) { if (f.delete()) deleted++; continue }
      if (f.name.endsWith(".part")) continue
      keep += f
    }
    var total = keep.sumOf { it.length() }
    if (total > maxBytes) {
      for (f in keep.sortedBy { it.lastModified() }) {
        if (total <= targetBytes) break
        val len = f.length()
        if (f.delete()) { total -= len; deleted++ }
      }
    }
    return deleted
  }
}
