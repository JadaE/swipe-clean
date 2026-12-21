// Regression tests for thumbnail cache naming (JC-413 item 1) and pruning (item 5).
// Run: bash tests/kotlin/run.sh   (compiles ThumbCache.kt + this file with the Kotlin compiler bundled in Gradle)
import expo.modules.swipecleanmedia.ThumbCache
import java.io.File
import java.nio.file.Files

var n = 0
fun check(name: String, ok: Boolean) { if (!ok) { println("FAIL $name"); kotlin.system.exitProcess(1) }; n++; println("PASS $name") }

fun main() {
  val img = "content://media/external/images/media/"
  val vid = "content://media/external/video/media/"

  check("image URI -> i + id + size + modified", ThumbCache.cacheName(img + "123", 1280, 1700) == "t_i123_1280_1700.jpg")
  check("video URI -> v + id", ThumbCache.cacheName(vid + "123", 720, 5) == "t_v123_720_5.jpg")
  check("same id, photo vs video differ", ThumbCache.cacheName(img + "7", 360, 1) != ThumbCache.cacheName(vid + "7", 360, 1))
  check("edited item (new date_modified) gets a new file", ThumbCache.cacheName(img + "7", 360, 1) != ThumbCache.cacheName(img + "7", 360, 2))
  check("different sizes get different files", ThumbCache.cacheName(img + "7", 200, 1) != ThumbCache.cacheName(img + "7", 360, 1))
  check("query string / fragment ignored", ThumbCache.cacheName(img + "7?x=1", 360, 1) == ThumbCache.cacheName(img + "7#f", 360, 1))
  check("negative modified treated as 0", ThumbCache.cacheName(img + "7", 360, -4) == "t_i7_360_0.jpg")
  check("large 64-bit id kept exactly", ThumbCache.cacheName(img + "9223372036854775807", 360, 1) == "t_i9223372036854775807_360_1.jpg")

  // Two real-shaped URIs whose Java String.hashCode() is equal (same volume can't collide below ~10^8 ids, but the
  // external_primary volume prefix does collide with external): the old scheme gave them the same cache file.
  val a: String = "content://media/external_primary/images/media/100052"
  val b: String = "content://media/external/images/media/5803900"
  check("the pair really collides under the old 32-bit hashCode scheme", a.hashCode() == b.hashCode())
  check("colliding pair gets two different new cache names", ThumbCache.cacheName(a, 360, 1) != ThumbCache.cacheName(b, 360, 1))
  println("  collision pair: " + a + " / " + b + " (hashCode " + a.hashCode() + ")")

  val names = HashSet<String>()
  for (k in 1..30000) names += ThumbCache.cacheName(img + k, 360, 100)
  check("30,000 items -> 30,000 distinct names", names.size == 30000)

  val x = ThumbCache.cacheName("content://other/abc", 360, 1)
  check("non-numeric URI uses hash fallback with new prefix", ThumbCache.isNewName(x) && x.startsWith("t_h"))
  check("hash fallback stable", x == ThumbCache.cacheName("content://other/abc", 360, 1))
  check("hash fallback differs per URI", x != ThumbCache.cacheName("content://other/abd", 360, 1))
  check("path traversal characters never reach the file name", !ThumbCache.cacheName("content://x/../../etc/passwd", 360, 1).contains("/") && ThumbCache.cacheName("../..", 1, 1).matches(Regex("[A-Za-z0-9_.]+")))

  check("old name t<hash>_<size>.jpg is legacy", !ThumbCache.isNewName("t1a2b3c_360.jpg") && !ThumbCache.isNewName("t-ff00_200.jpg"))
  check("new names recognised", ThumbCache.isNewName("t_i1_360_0.jpg") && ThumbCache.isNewName(x))

  val dir = Files.createTempDirectory("scthumbs").toFile()
  fun mk(name: String, bytes: Int, mtime: Long): File { val f = File(dir, name); f.writeBytes(ByteArray(bytes)); f.setLastModified(mtime); return f }
  val now = 10_000_000_000L
  mk("t1a2b3c_360.jpg", 10, now - 5000)
  mk("t-ff00_200.jpg", 10, now - 5000)
  val fresh = mk("t_i1_360_5.jpg.12.part", 10, now - 1000)
  val oldPart = mk("t_i2_360_5.jpg.12.part", 10, now - 7200_000)
  val keepA = mk("t_i3_360_5.jpg", 100, now - 3000)
  val keepB = mk("t_i4_360_5.jpg", 100, now - 1000)
  var d = ThumbCache.prune(dir, 1000, 800, now)
  check("prune deletes legacy files", !File(dir, "t1a2b3c_360.jpg").exists() && !File(dir, "t-ff00_200.jpg").exists())
  check("prune keeps a fresh .part, deletes an old one", fresh.exists() && !oldPart.exists())
  check("prune under the cap keeps new files", keepA.exists() && keepB.exists() && d == 3)

  val dir2 = Files.createTempDirectory("scthumbs2").toFile()
  val fs = (1..10).map { k -> File(dir2, "t_i" + k + "_360_1.jpg").also { it.writeBytes(ByteArray(100)); it.setLastModified(now - (11 - k) * 1000L) } }
  d = ThumbCache.prune(dir2, 500, 300, now)
  check("over cap: pruned down to target", d == 7 && dir2.listFiles()!!.sumOf { it.length() } <= 300)
  check("over cap: newest kept, oldest gone", fs[9].exists() && fs[8].exists() && fs[7].exists() && !fs[0].exists() && !fs[6].exists())
  d = ThumbCache.prune(dir2, 500, 300, now)
  check("under cap: nothing evicted", d == 0)
  check("missing dir is harmless", ThumbCache.prune(File(dir2, "nope"), 1, 1, now) == 0)
  dir.deleteRecursively(); dir2.deleteRecursively()
  println("$n passed")
}
