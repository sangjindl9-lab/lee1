package kr.eumsoft.filemanager2.data

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

class FileOpsTest {

    private lateinit var base: File

    @Before
    fun setUp() {
        base = Files.createTempDirectory("fm2-test").toFile()
    }

    @After
    fun tearDown() {
        base.deleteRecursively()
    }

    private fun file(path: String, content: String = "x", modified: Long = 0L): File {
        val f = File(base, path)
        f.parentFile?.mkdirs()
        f.writeText(content)
        if (modified > 0) f.setLastModified(modified)
        return f
    }

    @Test
    fun `fmtSize shows readable units`() {
        assertEquals("0 B", 0L.fmtSize())
        assertEquals("1023 B", 1023L.fmtSize())
        assertEquals("1.0 KB", 1024L.fmtSize())
        assertEquals("1.5 MB", (1024L * 1024 * 3 / 2).fmtSize())
        assertEquals("2.0 GB", (1024L * 1024 * 1024 * 2).fmtSize())
    }

    @Test
    fun `sortItems keeps folders first and honours direction`() {
        val list = listOf(
            FItem("/b.txt", "b.txt", false, 20, 200),
            FItem("/a.txt", "a.txt", false, 10, 100),
            FItem("/zdir", "zdir", true, 0, 300, 2),
            FItem("/adir", "adir", true, 0, 400, 1),
        )
        val byName = sortItems(list, SortMode.NAME, true).map { it.name }
        assertEquals(listOf("adir", "zdir", "a.txt", "b.txt"), byName)

        val byNameDesc = sortItems(list, SortMode.NAME, false).map { it.name }
        assertEquals(listOf("zdir", "adir", "b.txt", "a.txt"), byNameDesc)

        val bySizeDesc = sortItems(list, SortMode.SIZE, false).map { it.name }
        assertTrue(bySizeDesc.indexOf("b.txt") < bySizeDesc.indexOf("a.txt"))
        assertTrue(bySizeDesc.indexOf("zdir") < bySizeDesc.indexOf("adir"))

        val byDateAsc = sortItems(list, SortMode.DATE, true).map { it.name }
        assertTrue(byDateAsc.indexOf("a.txt") < byDateAsc.indexOf("b.txt"))
    }

    @Test
    fun `uniqueTarget adds a counter instead of overwriting`() {
        val dir = File(base, "out").apply { mkdirs() }
        File(dir, "보고서.pdf").writeText("first")
        val second = FileOps.uniqueTarget(dir, "보고서.pdf")
        assertEquals("보고서 (1).pdf", second.name)
        second.writeText("second")
        val third = FileOps.uniqueTarget(dir, "보고서.pdf")
        assertEquals("보고서 (2).pdf", third.name)
        assertEquals("first", File(dir, "보고서.pdf").readText())
    }

    @Test
    fun `emptyFolders finds only folders with nothing inside`() {
        val root = File(base, "storage").apply { mkdirs() }
        File(root, "사진").mkdirs(); File(root, "사진/p.jpg").writeText("img")
        File(root, "빈폴더").mkdirs()
        File(root, "상위/하위빈").mkdirs()
        File(root, "문서").mkdirs(); File(root, "문서/메모.txt").writeText("memo")
        File(root, ".숨김빈").mkdirs()

        val found = FileOps.emptyFolders(root, showHidden = false).map { it.absolutePath.removePrefix(root.absolutePath + "/") }
        assertTrue(found.contains("빈폴더"))
        assertTrue(found.contains("상위/하위빈"))
        assertFalse(found.contains("사진"))
        assertFalse(found.contains("문서"))
        assertFalse(found.contains(".숨김빈"))

        val withHidden = FileOps.emptyFolders(root, showHidden = true).map { it.name }
        assertTrue(withHidden.contains(".숨김빈"))

        // 깊은 폴더가 먼저 오도록 정렬
        assertEquals("상위/하위빈", found.first())
    }

    @Test
    fun `zip and unzip round trip keeps korean names and content`() {
        val dir = File(base, "작업").apply { mkdirs() }
        val a = File(dir, "견적서 2026.txt").apply { writeText("견적 내용") }
        File(dir, "현장사진").mkdirs()
        val b = File(dir, "현장사진/사진1.txt").apply { writeText("사진 내용") }

        val zip = File(base, "묶음.zip")
        FileOps.zip(listOf(a, File(dir, "현장사진")), zip)
        assertTrue(zip.length() > 0)

        val outDir = File(base, "풀기").apply { mkdirs() }
        val unzipped = FileOps.unzip(zip, outDir)
        assertEquals("묶음", unzipped.name)
        assertEquals("견적 내용", File(unzipped, "견적서 2026.txt").readText())
        assertEquals("사진 내용", File(unzipped, "현장사진/사진1.txt").readText())
        assertTrue(b.exists())
    }

    @Test
    fun `search filter narrows results by type`() {
        val list = listOf(
            FItem("/a/사진.jpg", "사진.jpg", false, 1, 1),
            FItem("/a/영상.mp4", "영상.mp4", false, 1, 1),
            FItem("/a/문서.hwp", "문서.hwp", false, 1, 1),
            FItem("/a/자료.pdf", "자료.pdf", false, 1, 1),
            FItem("/a/백업.zip", "백업.zip", false, 1, 1),
            FItem("/a/앱.apk", "앱.apk", false, 1, 1),
        )
        assertEquals(list.size, filterSearch(list, SearchKind.ALL).size)
        assertEquals(listOf("사진.jpg"), filterSearch(list, SearchKind.IMAGE).map { it.name })
        assertEquals(listOf("영상.mp4"), filterSearch(list, SearchKind.VIDEO).map { it.name })
        assertEquals(listOf("문서.hwp", "자료.pdf"), filterSearch(list, SearchKind.DOC).map { it.name })
        assertEquals(listOf("백업.zip"), filterSearch(list, SearchKind.ARCHIVE).map { it.name })
        assertEquals(listOf("앱.apk"), filterSearch(list, SearchKind.APK).map { it.name })
    }

    @Test
    fun `file type mapping covers common extensions`() {
        assertEquals(FileType.IMAGE, FileTypes.ofExt("heic"))
        assertEquals(FileType.VIDEO, FileTypes.ofExt("mkv"))
        assertEquals(FileType.AUDIO, FileTypes.ofExt("flac"))
        assertEquals(FileType.DOC, FileTypes.ofExt("hwpx"))
        assertEquals(FileType.ARCHIVE, FileTypes.ofExt("alz"))
        assertEquals(FileType.APK, FileTypes.ofExt("apks"))
        assertEquals(FileType.OTHER, FileTypes.ofExt(""))
    }

    @Test
    fun `type usage merges document family and sorts by size`() {
        val usage = listOf(
            TypeUsage(FileType.PDF, 300, 2),
            TypeUsage(FileType.IMAGE, 500, 5),
            TypeUsage(FileType.VIDEO, 900, 1),
        ).sortedByDescending { it.size }
        assertEquals(listOf("동영상", "사진", "문서"), usage.map { it.label })
    }
}
