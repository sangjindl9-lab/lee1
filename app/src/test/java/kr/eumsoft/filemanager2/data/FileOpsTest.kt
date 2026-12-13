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
    fun koLocale() { java.util.Locale.setDefault(java.util.Locale.KOREAN) }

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
    fun `folder with only hidden files is never treated as empty`() {
        val root = File(base, "storage").apply { mkdirs() }
        File(root, "카메라").mkdirs(); File(root, "카메라/.nomedia").writeText("")
        File(root, "동영상").mkdirs(); File(root, "동영상/.nomedia").writeText(""); File(root, "동영상/.thumb").writeText("t")
        File(root, "숨김만든폴더/하위").mkdirs()
        File(root, "진짜빈").mkdirs()

        val found = FileOps.emptyFolders(root, showHidden = false).map { it.name }
        assertFalse(found.contains("카메라"))
        assertFalse(found.contains("동영상"))
        assertFalse(found.contains("숨김만든폴더"))
        assertTrue(found.contains("진짜빈"))

        // 숨김 항목을 보이게 해도 숨김 파일이 든 폴더는 빈 폴더가 아니다.
        val withHidden = FileOps.emptyFolders(root, showHidden = true).map { it.name }
        assertFalse(withHidden.contains("카메라"))
        assertFalse(withHidden.contains("동영상"))
        assertTrue(withHidden.contains("진짜빈"))
    }

    @Test
    fun `deleteIfEmpty refuses a folder that gained files after the scan`() {
        val root = File(base, "storage").apply { mkdirs() }
        val scanned = File(root, "다운로드").apply { mkdirs() }
        assertTrue(FileOps.emptyFolders(root, showHidden = false).contains(scanned))

        // 검사 뒤에 새 파일이 들어온 경우 — 지우지 않고 파일을 그대로 남긴다.
        File(scanned, "중요.pdf").writeText("계약서")
        assertFalse(FileOps.deleteIfEmpty(scanned))
        assertTrue(scanned.exists())
        assertEquals("계약서", File(scanned, "중요.pdf").readText())

        // 검사 뒤 숨김 파일이 들어온 경우 — 영구 삭제하지 않는다.
        val hiddenGain = File(root, "갤러리").apply { mkdirs() }
        File(hiddenGain, ".nomedia").writeText("")
        assertFalse(FileOps.deleteIfEmpty(hiddenGain))
        assertTrue(File(hiddenGain, ".nomedia").exists())

        // 검사 뒤 하위 폴더가 들어온 경우 — 폴더와 내용을 그대로 남긴다.
        val dirGain = File(root, "문서함").apply { mkdirs() }
        File(dirGain, "새폴더/메모.txt").apply { parentFile?.mkdirs(); writeText("내용") }
        assertFalse(FileOps.deleteIfEmpty(dirGain))
        assertEquals("내용", File(dirGain, "새폴더/메모.txt").readText())

        // 파일이 아닌 대상은 건드리지 않는다.
        val notEmptyFile = File(root, "파일.txt").apply { writeText("x") }
        assertFalse(FileOps.deleteIfEmpty(notEmptyFile))
        assertTrue(notEmptyFile.exists())

        // 여전히 완전히 빈 폴더만 지운다.
        val trulyEmpty = File(root, "완전빈").apply { mkdirs() }
        assertTrue(FileOps.deleteIfEmpty(trulyEmpty))
        assertFalse(trulyEmpty.exists())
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
