package kr.eumsoft.filemanager2.data

import kr.eumsoft.filemanager2.tr
import kr.eumsoft.filemanager2.trf

import android.content.Context
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.nio.charset.Charset
import java.nio.file.Files
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

data class FItem(
    val path: String,
    val name: String,
    val isDir: Boolean,
    val size: Long,
    val modified: Long,
    val childCount: Int = -1,
) {
    val ext: String get() = name.substringAfterLast('.', "").lowercase()
    val file: File get() = File(path)
    val hidden: Boolean get() = name.startsWith(".")
}

fun File.toItem(countChildren: Boolean = true): FItem = FItem(
    path = absolutePath,
    name = name,
    isDir = isDirectory,
    size = if (isDirectory) 0L else length(),
    modified = lastModified(),
    childCount = if (isDirectory && countChildren) (list()?.size ?: 0) else -1,
)

enum class FileType { FOLDER, IMAGE, VIDEO, AUDIO, PDF, DOC, SHEET, SLIDE, TEXT, CODE, ARCHIVE, APK, OTHER }

object FileTypes {
    val image = setOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "heif")
    val video = setOf("mp4", "mkv", "avi", "mov", "wmv", "3gp", "webm", "flv", "m4v", "ts")
    val audio = setOf("mp3", "wav", "flac", "aac", "m4a", "ogg", "wma", "opus", "amr", "mid", "midi")
    val pdf = setOf("pdf")
    val doc = setOf("doc", "docx", "hwp", "hwpx", "odt", "rtf")
    val sheet = setOf("xls", "xlsx", "csv", "ods", "cell")
    val slide = setOf("ppt", "pptx", "odp", "show")
    val text = setOf("txt", "md", "log", "ini", "cfg", "conf", "json", "xml", "yaml", "yml", "properties", "srt", "smi")
    val code = setOf("java", "kt", "js", "html", "htm", "css", "py", "c", "cpp", "h", "sh", "gradle", "kts", "sql")
    val archive = setOf("zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "alz", "egg")
    val apk = setOf("apk", "apks", "xapk")

    fun of(item: FItem): FileType = if (item.isDir) FileType.FOLDER else ofExt(item.ext)

    fun ofExt(e: String): FileType = when (e) {
        in image -> FileType.IMAGE
        in video -> FileType.VIDEO
        in audio -> FileType.AUDIO
        in pdf -> FileType.PDF
        in doc -> FileType.DOC
        in sheet -> FileType.SHEET
        in slide -> FileType.SLIDE
        in text -> FileType.TEXT
        in code -> FileType.CODE
        in archive -> FileType.ARCHIVE
        in apk -> FileType.APK
        else -> FileType.OTHER
    }

    fun isImage(name: String) = name.substringAfterLast('.', "").lowercase() in image

    fun mime(f: File): String {
        val e = f.extension.lowercase()
        return when (e) {
            "apk" -> "application/vnd.android.package-archive"
            "hwp" -> "application/x-hwp"
            "hwpx" -> "application/haansofthwpx"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(e) ?: "*/*"
        }
    }
}

enum class Category(private val ko: String) {
    IMAGES("이미지"), VIDEOS("동영상"), AUDIO("오디오"), DOCS("문서"),
    DOWNLOADS("다운로드"), APKS("설치 파일"), ARCHIVES("압축 파일"), RECENT("최근 파일");
    val label: String get() = tr(ko)
}

enum class SortMode(private val ko: String) { NAME("이름"), DATE("수정한 날짜"), SIZE("크기"), TYPE("종류");
    val label: String get() = tr(ko)
}

/** 검색 결과 유형 필터 */
enum class SearchKind(private val ko: String) {
    ALL("전체"), IMAGE("사진"), VIDEO("동영상"), DOC("문서"), ARCHIVE("압축"), APK("설치 파일");
    val label: String get() = tr(ko)
}

/** 검색 결과를 유형별로 걸러 준다. */
fun filterSearch(list: List<FItem>, kind: SearchKind): List<FItem> = when (kind) {
    SearchKind.ALL -> list
    SearchKind.IMAGE -> list.filter { FileTypes.of(it) == FileType.IMAGE }
    SearchKind.VIDEO -> list.filter { FileTypes.of(it) == FileType.VIDEO }
    SearchKind.DOC -> list.filter {
        FileTypes.of(it) in setOf(FileType.PDF, FileType.DOC, FileType.SHEET, FileType.SLIDE, FileType.TEXT, FileType.CODE)
    }
    SearchKind.ARCHIVE -> list.filter { FileTypes.of(it) == FileType.ARCHIVE }
    SearchKind.APK -> list.filter { FileTypes.of(it) == FileType.APK }
}

/** 저장공간 종류별 사용량 (용량 큰 순) */
data class TypeUsage(val type: FileType, val size: Long, val count: Int) {
    val label: String get() = when (type) {
        FileType.IMAGE -> tr("사진")
        FileType.VIDEO -> tr("동영상")
        FileType.AUDIO -> tr("오디오")
        FileType.PDF, FileType.DOC, FileType.SHEET, FileType.SLIDE -> tr("문서")
        FileType.ARCHIVE -> tr("압축 파일")
        FileType.APK -> tr("설치 파일")
        FileType.TEXT, FileType.CODE -> tr("텍스트·코드")
        else -> tr("기타")
    }
}

data class Volume(val name: String, val path: String, val total: Long, val free: Long, val removable: Boolean) {
    val used: Long get() = total - free
    val ratio: Float get() = if (total > 0) used.toFloat() / total else 0f
}

fun Long.fmtSize(): String {
    if (this < 1024) return "$this B"
    val units = arrayOf("KB", "MB", "GB", "TB")
    var v = this / 1024.0
    var i = 0
    while (v >= 1024 && i < units.size - 1) { v /= 1024; i++ }
    return if (v >= 100) String.format(Locale.US, "%.0f %s", v, units[i]) else String.format(Locale.US, "%.1f %s", v, units[i])
}

private val dateFmt = SimpleDateFormat("yyyy.MM.dd HH:mm", Locale.KOREA)
fun Long.fmtDate(): String = dateFmt.format(Date(this))

fun sortItems(list: List<FItem>, mode: SortMode, asc: Boolean): List<FItem> {
    val cmp: Comparator<FItem> = when (mode) {
        SortMode.NAME -> compareBy { it.name.lowercase() }
        SortMode.DATE -> compareBy { it.modified }
        SortMode.SIZE -> compareBy<FItem> { if (it.isDir) it.childCount.toLong() else it.size }
        SortMode.TYPE -> compareBy<FItem> { it.ext }.thenBy { it.name.lowercase() }
    }
    val ordered = if (asc) cmp else cmp.reversed()
    return list.sortedWith(compareBy<FItem> { !it.isDir }.then(ordered))
}

object FileOps {
    val root: File get() = Environment.getExternalStorageDirectory()

    fun volumes(ctx: Context): List<Volume> {
        val out = mutableListOf<Volume>()
        runCatching { out += vol(tr("내부 저장소"), root, false) }
        runCatching {
            ctx.getExternalFilesDirs(null).drop(1).filterNotNull().forEach { d ->
                val r = File(d.absolutePath.substringBefore("/Android/"))
                if (r.exists()) out += vol(tr("SD 카드"), r, true)
            }
        }
        return out
    }

    private fun vol(name: String, f: File, removable: Boolean): Volume {
        val s = StatFs(f.path)
        return Volume(name, f.absolutePath, s.totalBytes, s.availableBytes, removable)
    }

    fun list(dir: File, showHidden: Boolean): List<FItem> =
        (dir.listFiles() ?: emptyArray())
            .filter { showHidden || !it.name.startsWith(".") }
            .map { it.toItem() }

    fun uniqueTarget(dir: File, name: String): File {
        var t = File(dir, name)
        if (!t.exists()) return t
        val dot = name.lastIndexOf('.')
        val base = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        var i = 1
        while (t.exists()) { t = File(dir, "$base ($i)$ext"); i++ }
        return t
    }

    fun copy(src: File, destDir: File): File {
        val target = uniqueTarget(destDir, src.name)
        if (src.isDirectory) src.copyRecursively(target, overwrite = false)
        else src.copyTo(target, overwrite = false)
        target.setLastModified(src.lastModified())
        return target
    }

    fun move(src: File, destDir: File): File {
        if (src.parentFile?.absolutePath == destDir.absolutePath) return src
        val target = uniqueTarget(destDir, src.name)
        moveTo(src, target)
        return target
    }

    fun moveTo(src: File, target: File) {
        if (src.renameTo(target)) return
        if (src.isDirectory) src.copyRecursively(target, overwrite = false) else src.copyTo(target, overwrite = false)
        if (!src.deleteRecursively()) throw IOException(trf("원본을 지우지 못했습니다: {0}", (src.name)))
    }

    fun rename(src: File, newName: String): File {
        val t = File(src.parentFile, newName)
        if (t.exists()) throw IOException(tr("같은 이름이 이미 있습니다"))
        if (!src.renameTo(t)) throw IOException(tr("이름을 바꾸지 못했습니다"))
        return t
    }

    fun newFolder(dir: File, name: String): File {
        val f = File(dir, name)
        if (f.exists()) throw IOException(tr("같은 이름이 이미 있습니다"))
        if (!f.mkdirs()) throw IOException(tr("폴더를 만들지 못했습니다"))
        return f
    }

    fun newFile(dir: File, name: String): File {
        val f = File(dir, name)
        if (f.exists()) throw IOException(tr("같은 이름이 이미 있습니다"))
        if (!f.createNewFile()) throw IOException(tr("파일을 만들지 못했습니다"))
        return f
    }

    fun zip(files: List<File>, out: File) {
        ZipOutputStream(BufferedOutputStream(FileOutputStream(out))).use { zos ->
            for (f in files) {
                val base = f.parentFile ?: continue
                f.walkTopDown().forEach { x ->
                    if (x.absolutePath == out.absolutePath) return@forEach
                    val rel = x.relativeTo(base).path.replace('\\', '/')
                    if (x.isDirectory) {
                        zos.putNextEntry(ZipEntry("$rel/")); zos.closeEntry()
                    } else {
                        zos.putNextEntry(ZipEntry(rel).apply { time = x.lastModified() })
                        x.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                    }
                }
            }
        }
    }

    fun unzip(zip: File, destDir: File): File {
        val dest = uniqueTarget(destDir, zip.nameWithoutExtension)
        dest.mkdirs()
        try {
            unzipWith(zip, dest, Charsets.UTF_8)
        } catch (e: IllegalArgumentException) {
            unzipWith(zip, dest, Charset.forName("CP949"))
        }
        return dest
    }

    private fun unzipWith(zip: File, dest: File, cs: Charset) {
        val canon = dest.canonicalPath
        ZipInputStream(BufferedInputStream(FileInputStream(zip)), cs).use { zis ->
            var e = zis.nextEntry
            while (e != null) {
                val out = File(dest, e.name)
                val cp = out.canonicalPath
                if (cp != canon && !cp.startsWith(canon + File.separator)) throw IOException(tr("잘못된 압축 경로"))
                if (e.isDirectory) out.mkdirs() else {
                    out.parentFile?.mkdirs()
                    FileOutputStream(out).use { zis.copyTo(it) }
                    if (e.time > 0) out.setLastModified(e.time)
                }
                e = zis.nextEntry
            }
        }
    }

    fun search(rootDir: File, q: String, showHidden: Boolean, limit: Int = 500): List<FItem> {
        val query = q.trim().lowercase()
        if (query.isEmpty()) return emptyList()
        return rootDir.walkTopDown()
            .onEnter { d -> (showHidden || !d.name.startsWith(".") || d == rootDir) && !d.absolutePath.endsWith("/Android/data") && !d.absolutePath.endsWith("/Android/obb") }
            .filter { it != rootDir && it.name.lowercase().contains(query) && (showHidden || !it.name.startsWith(".")) }
            .take(limit)
            .map { it.toItem() }
            .toList()
    }

    fun dirSize(f: File): Long = if (f.isFile) f.length() else f.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    /**
     * 안이 완전히 빈 폴더를 찾는다. (파일도 하위 폴더도 없는 폴더만)
     *
     * 빈 폴더 판정에는 숨김 파일·숨김 폴더를 포함한 모든 엔트리를 센다. 예전에는 숨김 항목을
     * 빈 폴더 판정에서 빼 두어 `.nomedia` 같은 숨김 파일만 있는 폴더를 빈 폴더로 잘못 보여 주었고,
     * 그 폴더를 지우면 숨김 파일까지 함께 사라졌다. `showHidden` 은 목록에 숨김 폴더를 보여 줄지의
     * 여부일 뿐, 어떤 폴더가 비었는지를 바꾸지 않는다.
     *
     * 깊은 폴더부터 정렬해 두어 지우면 상위 폴더가 새로 비는 경우를 사용자가 이어서 정리하기 쉽게 한다.
     */
    fun emptyFolders(rootDir: File = root, showHidden: Boolean = false, limit: Int = 3000): List<File> {
        val out = ArrayList<File>()
        fun skip(d: File): Boolean =
            d.absolutePath.endsWith("/Android/data") || d.absolutePath.endsWith("/Android/obb")

        fun walk(d: File) {
            if (out.size >= limit) return
            val children = d.listFiles() ?: return
            // 숨김 항목까지 포함해 하나라도 들어 있으면 빈 폴더가 아니다.
            val empty = children.isEmpty()
            if (!empty) {
                for (c in children) {
                    if (c.isDirectory && !skip(c) && (showHidden || !c.name.startsWith("."))) walk(c)
                }
            }
            if (empty && d.absolutePath != rootDir.absolutePath && (showHidden || !d.name.startsWith("."))) out += d
        }
        walk(rootDir)
        return out.sortedByDescending { it.absolutePath.count { ch -> ch == '/' } }
    }

    /**
     * 안이 완전히 빈 폴더 하나만 지운다. 재귀 삭제는 절대 하지 않는다.
     *
     * 삭제 직전에 숨김 파일·숨김 폴더까지 포함해 안의 엔트리를 다시 세고, 0개일 때만 `delete()` 한다.
     * 폴더를 찾은 뒤에 파일이 새로 들어왔더라도 여기서 걸러지므로, 안에 무엇이든 하나라도 있으면
     * 지우지 않고 false 를 돌려준다. (`File.delete()` 자체도 비어 있지 않은 폴더는 지우지 못한다.)
     */
    fun deleteIfEmpty(dir: File): Boolean {
        if (!dir.exists() || !dir.isDirectory) return false
        if (Files.isSymbolicLink(dir.toPath())) return false
        val children = dir.listFiles() ?: return false
        if (children.isNotEmpty()) return false
        return dir.delete()
    }

    /** MediaStore를 한 번 훑어 종류별 용량을 합산한다. */
    fun typeUsage(ctx: Context, limit: Int = 60000): List<TypeUsage> {
        val sizes = HashMap<FileType, Long>()
        val counts = HashMap<FileType, Int>()
        val uri = MediaStore.Files.getContentUri("external")
        val proj = arrayOf(MediaStore.Files.FileColumns.DATA, MediaStore.Files.FileColumns.SIZE)
        ctx.contentResolver.query(uri, proj, "${MediaStore.Files.FileColumns.SIZE}>0", null, null)?.use { c ->
            val di = c.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DATA)
            val si = c.getColumnIndexOrThrow(MediaStore.Files.FileColumns.SIZE)
            var n = 0
            while (c.moveToNext() && n < limit) {
                val p = c.getString(di) ?: continue
                val sz = c.getLong(si)
                if (sz <= 0) continue
                n++
                val type = FileTypes.ofExt(p.substringAfterLast('.', "").lowercase())
                sizes[type] = (sizes[type] ?: 0L) + sz
                counts[type] = (counts[type] ?: 0) + 1
            }
        }
        // 보기 좋게 같은 계열(문서·텍스트)을 묶는다.
        val merged = LinkedHashMap<FileType, TypeUsage>()
        fun add(key: FileType, t: FileType) {
            val s = sizes[t] ?: return
            val c = counts[t] ?: 0
            val prev = merged[key]
            merged[key] = if (prev == null) TypeUsage(key, s, c) else TypeUsage(key, prev.size + s, prev.count + c)
        }
        add(FileType.IMAGE, FileType.IMAGE)
        add(FileType.VIDEO, FileType.VIDEO)
        add(FileType.AUDIO, FileType.AUDIO)
        listOf(FileType.PDF, FileType.DOC, FileType.SHEET, FileType.SLIDE).forEach { add(FileType.PDF, it) }
        listOf(FileType.TEXT, FileType.CODE).forEach { add(FileType.TEXT, it) }
        add(FileType.ARCHIVE, FileType.ARCHIVE)
        add(FileType.APK, FileType.APK)
        add(FileType.OTHER, FileType.OTHER)
        return merged.values.sortedByDescending { it.size }
    }

    fun countFiles(f: File): Int = f.walkTopDown().count { it.isFile }

    // ---- MediaStore 기반 카테고리 ----
    fun category(ctx: Context, cat: Category, showHidden: Boolean): List<FItem> {
        if (cat == Category.DOWNLOADS) {
            val d = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            return list(d, showHidden)
        }
        val col = MediaStore.Files.FileColumns.DATA
        val args = mutableListOf<String>()
        val sel: String = when (cat) {
            Category.IMAGES -> "${MediaStore.Files.FileColumns.MEDIA_TYPE}=${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE}"
            Category.VIDEOS -> "${MediaStore.Files.FileColumns.MEDIA_TYPE}=${MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO}"
            Category.AUDIO -> "${MediaStore.Files.FileColumns.MEDIA_TYPE}=${MediaStore.Files.FileColumns.MEDIA_TYPE_AUDIO}"
            Category.DOCS -> likeAny(col, FileTypes.pdf + FileTypes.doc + FileTypes.sheet + FileTypes.slide + setOf("txt"), args)
            Category.APKS -> likeAny(col, FileTypes.apk, args)
            Category.ARCHIVES -> likeAny(col, FileTypes.archive, args)
            Category.RECENT -> {
                args += ((System.currentTimeMillis() / 1000) - 30L * 24 * 3600).toString()
                "${MediaStore.Files.FileColumns.DATE_MODIFIED}>? AND ${MediaStore.Files.FileColumns.SIZE}>0"
            }
            Category.DOWNLOADS -> ""
        }
        val limit = if (cat == Category.RECENT) 300 else 5000
        return query(ctx, sel, args.toTypedArray(), "${MediaStore.Files.FileColumns.DATE_MODIFIED} DESC", limit, showHidden)
    }

    fun largestFiles(ctx: Context, limit: Int = 100): List<FItem> =
        query(ctx, "${MediaStore.Files.FileColumns.SIZE}>0", emptyArray(), "${MediaStore.Files.FileColumns.SIZE} DESC", limit, true)

    private fun likeAny(col: String, exts: Set<String>, args: MutableList<String>): String {
        exts.forEach { args += "%.$it" }
        return "(" + exts.joinToString(" OR ") { "$col LIKE ?" } + ")"
    }

    private fun query(ctx: Context, sel: String, args: Array<String>, order: String, limit: Int, showHidden: Boolean): List<FItem> {
        val out = ArrayList<FItem>()
        val uri = MediaStore.Files.getContentUri("external")
        val proj = arrayOf(MediaStore.Files.FileColumns.DATA)
        ctx.contentResolver.query(uri, proj, sel, args, order)?.use { c ->
            val i = c.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DATA)
            while (c.moveToNext() && out.size < limit) {
                val p = c.getString(i) ?: continue
                if (!showHidden && p.contains("/.")) continue
                val f = File(p)
                if (f.isFile) out += f.toItem()
            }
        }
        return out
    }
}

// ---- 중복 파일 찾기 ----
object Duplicates {
    private const val MIN_SIZE = 1024L

    /** 같은 크기 → 같은 MD5 인 파일들을 묶어서 돌려줌. progress(현재, 전체) */
    fun find(showHidden: Boolean, trashDir: File, progress: (Int, Int) -> Unit): List<List<FItem>> {
        val root = FileOps.root
        val bySize = HashMap<Long, MutableList<File>>()
        root.walkTopDown()
            .onEnter { d ->
                d == root || ((showHidden || !d.name.startsWith(".")) &&
                    d.absolutePath != trashDir.absolutePath &&
                    !d.absolutePath.endsWith("/Android/data") && !d.absolutePath.endsWith("/Android/obb"))
            }
            .filter { it.isFile && (showHidden || !it.name.startsWith(".")) }
            .forEach { f ->
                val s = f.length()
                if (s >= MIN_SIZE) bySize.getOrPut(s) { mutableListOf() }.add(f)
            }
        val candidates = bySize.values.filter { it.size > 1 }
        val total = candidates.sumOf { it.size }
        var done = 0
        val groups = ArrayList<List<FItem>>()
        for (same in candidates) {
            val byHash = HashMap<String, MutableList<File>>()
            for (f in same) {
                val h = runCatching { md5(f) }.getOrNull()
                done++
                if (done % 5 == 0 || done == total) progress(done, total)
                if (h != null) byHash.getOrPut(h) { mutableListOf() }.add(f)
            }
            byHash.values.filter { it.size > 1 }.forEach { g ->
                groups += g.sortedBy { it.lastModified() }.map { it.toItem() }
            }
        }
        // 낭비 용량이 큰 묶음부터
        return groups.sortedByDescending { g -> g.first().size * (g.size - 1) }
    }

    private fun md5(f: File): String {
        val md = java.security.MessageDigest.getInstance("MD5")
        val buf = ByteArray(256 * 1024)
        FileInputStream(f).use { ins ->
            while (true) {
                val n = ins.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
