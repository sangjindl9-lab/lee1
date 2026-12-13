package kr.eumsoft.filemanager2.ui

import kr.eumsoft.filemanager2.tr
import kr.eumsoft.filemanager2.trf

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kr.eumsoft.filemanager2.AppVM
import java.io.File

/** 설치된 앱 하나 */
data class InstalledApp(
    val pkg: String, val label: String, val size: Long, val installed: Long, val updated: Long,
    val version: String, val icon: ImageBitmap?,
)

private enum class AppSort(private val ko: String) { Name("이름"), Size("크기"), Date("설치일");
    val label: String get() = tr(ko)
}

/** 휴대폰에 설치된 앱(사용자가 설치한 앱) 목록. 시스템 앱은 지울 수 없어 빼고 보여줍니다. */
private fun loadApps(ctx: Context): List<InstalledApp> {
    val pm = ctx.packageManager
    // 실행 아이콘이 있는 앱만 (QUERY_ALL_PACKAGES 없이 <queries>의 런처 인텐트로 조회)
    val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val pkgs = pm.queryIntentActivities(launch, 0).map { it.activityInfo.packageName }.toSet()
    return pkgs.mapNotNull { p ->
        if (p == ctx.packageName) return@mapNotNull null
        val pi = runCatching { pm.getPackageInfo(p, 0) }.getOrNull() ?: return@mapNotNull null
        val ai = pi.applicationInfo ?: return@mapNotNull null
        val system = ai.flags and ApplicationInfo.FLAG_SYSTEM != 0 && ai.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP == 0
        if (system) return@mapNotNull null
        val apkSize = runCatching { File(ai.sourceDir).length() + (ai.splitSourceDirs?.sumOf { File(it).length() } ?: 0L) }.getOrDefault(0L)
        val icon = runCatching {
            val d = pm.getApplicationIcon(ai)
            val bmp = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp); d.setBounds(0, 0, 96, 96); d.draw(c); bmp.asImageBitmap()
        }.getOrNull()
        InstalledApp(p, pm.getApplicationLabel(ai).toString(), apkSize, pi.firstInstallTime, pi.lastUpdateTime, pi.versionName ?: "", icon)
    }
}

private fun isInstalled(ctx: Context, pkg: String) =
    runCatching { ctx.packageManager.getPackageInfo(pkg, 0); true }.getOrDefault(false)

@Composable
fun AppsScreen(vm: AppVM) {
    val ctx = LocalContext.current
    var apps by remember { mutableStateOf<List<InstalledApp>?>(null) }
    var reloadKey by remember { mutableIntStateOf(0) }
    var query by remember { mutableStateOf("") }
    var sort by remember { mutableStateOf(AppSort.Name) }
    var selected by remember { mutableStateOf(setOf<String>()) }
    var confirm by remember { mutableStateOf(false) }
    // 지우는 중: 남은 목록, 처리 결과
    var queue by remember { mutableStateOf(listOf<InstalledApp>()) }
    var removed by remember { mutableStateOf(listOf<String>()) }
    var kept by remember { mutableStateOf(listOf<String>()) }
    var running by remember { mutableStateOf(false) }
    var summary by remember { mutableStateOf<Pair<List<String>, List<String>>?>(null) }

    LaunchedEffect(reloadKey) { apps = null; apps = withContext(Dispatchers.IO) { loadApps(ctx) } }

    // 안드로이드 규칙상 앱 삭제는 휴대폰이 한 개씩 확인 창을 띄웁니다. 처음 한 번만 우리 앱에서 묻고, 이어서 차례대로 띄웁니다.
    lateinit var next: () -> Unit
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val cur = queue.firstOrNull() ?: return@rememberLauncherForActivityResult
        if (isInstalled(ctx, cur.pkg)) kept = kept + cur.label else removed = removed + cur.label
        queue = queue.drop(1)
        next()
    }
    next = {
        val cur = queue.firstOrNull()
        if (cur == null) {
            running = false
            summary = removed to kept
            selected = emptySet()
            reloadKey++
        } else {
            @Suppress("DEPRECATION")
            val i = Intent(Intent.ACTION_UNINSTALL_PACKAGE, Uri.parse("package:${cur.pkg}")).putExtra(Intent.EXTRA_RETURN_RESULT, true)
            runCatching { launcher.launch(i) }.onFailure {
                kept = kept + cur.label; queue = queue.drop(1); next()
            }
        }
    }

    val shown = (apps ?: emptyList())
        .filter { query.isBlank() || it.label.contains(query, true) || it.pkg.contains(query, true) }
        .let { l -> when (sort) { AppSort.Name -> l.sortedBy { it.label.lowercase() }; AppSort.Size -> l.sortedByDescending { it.size }; AppSort.Date -> l.sortedByDescending { it.installed } } }
    val selApps = (apps ?: emptyList()).filter { it.pkg in selected }

    Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = { SimpleTopBar(tr("앱 관리"), { vm.pop() }) },
        bottomBar = {
            if (selected.isNotEmpty()) Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(trf("{0}개 선택 · {1}", (selected.size), (fmtBytes(selApps.sumOf { it.size }))), Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                TextButton(onClick = { selected = emptySet() }) { Text(tr("선택 해제")) }
                Button(onClick = { confirm = true }, enabled = !running, colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) { Text(tr("삭제")) }
            }
        }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize()) {
            OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), placeholder = { Text(tr("앱 이름 검색")) }, singleLine = true, shape = RoundedCornerShape(14.dp))
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                AppSort.entries.forEach { s -> FilterChip(selected = sort == s, onClick = { sort = s }, label = { Text(s.label) }) }
                Spacer(Modifier.weight(1f))
                if (shown.isNotEmpty()) TextButton(onClick = {
                    selected = if (shown.all { it.pkg in selected }) selected - shown.map { it.pkg }.toSet() else selected + shown.map { it.pkg }
                }) { Text(if (shown.isNotEmpty() && shown.all { it.pkg in selected }) tr("전체 해제") else tr("전체 선택")) }
            }
            when {
                apps == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                shown.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(if (query.isBlank()) tr("설치한 앱이 없습니다") else tr("검색 결과가 없습니다"), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                else -> LazyColumn(contentPadding = PaddingValues(bottom = 16.dp)) {
                    item { Text(trf("내가 설치한 앱 {0}개 (시스템 앱은 지울 수 없어 표시하지 않습니다)", (apps!!.size)), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp)) }
                    items(shown, key = { it.pkg }) { a ->
                        val on = a.pkg in selected
                        Row(Modifier.fillMaxWidth().clickable { selected = if (on) selected - a.pkg else selected + a.pkg }.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(on, { selected = if (on) selected - a.pkg else selected + a.pkg })
                            if (a.icon != null) Image(a.icon, null, Modifier.size(40.dp)) else Spacer(Modifier.size(40.dp))
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(a.label, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(trf("{0} · {1} 설치{2}", (fmtBytes(a.size)), (fmtDate(a.installed)), (if (a.version.isNotBlank()) " · v" + a.version else "")), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(onClick = {
                                runCatching { ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${a.pkg}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                            }) { Text(tr("정보")) }
                        }
                    }
                }
            }
        }
    }

    if (confirm) AlertDialog(onDismissRequest = { confirm = false },
        title = { Text(trf("앱 {0}개를 삭제할까요?", (selApps.size))) },
        text = {
            Column {
                Text(selApps.take(8).joinToString("\n") { "• " + it.label } + if (selApps.size > 8) trf("\n외 {0}개", (selApps.size - 8)) else "")
                Spacer(Modifier.height(10.dp))
                Text(tr("앱과 앱 데이터가 함께 지워집니다. 안드로이드 보안 규칙상 휴대폰이 앱마다 '제거' 확인 창을 띄우니, 이어서 나오는 창에서 확인을 눌러 주세요."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = { TextButton(onClick = {
            confirm = false
            removed = emptyList(); kept = emptyList()
            queue = selApps; running = true; next()
        }) { Text(tr("삭제"), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text(tr("취소")) } })

    if (running) AlertDialog(onDismissRequest = {}, title = { Text(tr("앱 삭제 중")) },
        text = { Text("${removed.size + kept.size + 1} / ${removed.size + kept.size + queue.size} · ${queue.firstOrNull()?.label ?: ""}") },
        confirmButton = { TextButton(onClick = { queue = emptyList(); running = false; summary = removed to kept; selected = emptySet(); reloadKey++ }) { Text(tr("남은 앱 중지")) } })

    summary?.let { (ok, no) ->
        AlertDialog(onDismissRequest = { summary = null }, title = { Text(tr("삭제 결과")) },
            text = { Text(buildString {
                append(trf("삭제됨 {0}개", (ok.size)))
                if (ok.isNotEmpty()) append("\n" + ok.joinToString(", "))
                if (no.isNotEmpty()) append(trf("\n\n취소·실패 {0}개\n", (no.size)) + no.joinToString(", "))
            }) },
            confirmButton = { TextButton(onClick = { summary = null }) { Text(tr("확인")) } })
    }
}

private fun fmtBytes(b: Long): String = when {
    b >= 1L shl 30 -> "%.1fGB".format(b / (1L shl 30).toDouble())
    b >= 1L shl 20 -> "%.1fMB".format(b / (1L shl 20).toDouble())
    b >= 1L shl 10 -> "%dKB".format(b / (1L shl 10))
    else -> "${b}B"
}
private fun fmtDate(t: Long): String = java.text.SimpleDateFormat("yyyy.MM.dd", java.util.Locale.KOREA).format(java.util.Date(t))
