using System.Security.Cryptography;
using Guard.Audit;
using Guard.Authentication;
using Guard.Core;
using Guard.Database;
using Guard.Encryption;
using Guard.FileProtection;

// 자체 테스트 러너 (외부 패키지 없이 CI·로컬 모두 실행). Windows 전용 테스트는 Windows 에서만 실행.
int pass = 0, fail = 0, skip = 0;
var report = new List<string>();
void T(string name, Action body, bool windowsOnly = false)
{
    if (windowsOnly && !OperatingSystem.IsWindows()) { skip++; report.Add($"SKIP | {name} | Windows 전용"); return; }
    try { body(); pass++; report.Add($"PASS | {name}"); Console.WriteLine("  ✔ " + name); }
    catch (Exception ex)
    {
        fail++; report.Add($"FAIL | {name} | {ex.Message}"); Console.WriteLine("  ✘ " + name + " — " + ex.Message);
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") == "true") Console.WriteLine($"::error title=테스트 실패::{name} — {ex.GetType().Name}: {ex.Message.Replace('\n', ' ')} @ {ex.StackTrace?.Split('\n').FirstOrDefault()?.Trim()}");
    }
}
void Eq<TV>(TV a, TV b, string m = "") { if (!EqualityComparer<TV>.Default.Equals(a, b)) throw new Exception($"{m} 기대={b} 실제={a}"); }
void True(bool c, string m) { if (!c) throw new Exception(m); }
// Windows 는 DACL 을 다시 쓸 때 '자동 상속됨(AI)' 표시를 붙인다 — ACE 구성은 동일하므로 비교에서 제외
// 침입자 시뮬레이션: 특권이 꺼진 별도 PowerShell 프로세스에서 시도 (테스트 프로세스는 복원 특권이 켜져 있음)
bool Outsider(string script)
{
    var psi = new System.Diagnostics.ProcessStartInfo("powershell.exe", "-NoProfile -NonInteractive -Command \"$ErrorActionPreference='Stop'; try { " + script.Replace("\"", "\\\"") + "; exit 0 } catch { exit 5 }\"")
    { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
    string[] privs = { "SeBackupPrivilege", "SeRestorePrivilege", "SeTakeOwnershipPrivilege", "SeSecurityPrivilege" };
    Win32.SetPrivileges(false, privs); // 실제 사용자 프로세스처럼 특권이 꺼진 상태로 실행
    try
    {
        using var p = System.Diagnostics.Process.Start(psi)!;
        p.StandardOutput.ReadToEnd(); p.StandardError.ReadToEnd(); p.WaitForExit(60000);
        return p.ExitCode == 0; // true = 시도 성공(차단 안 됨)
    }
    finally { Win32.SetPrivileges(true, privs); }
}
string Norm(string sddl) => sddl.Replace("D:AI(", "D:(").Replace("D:PAI(", "D:P(");

// Windows: AppData 아래는 보호 제외 경로라 상위 폴더 차단이 적용되지 않으므로 드라이브 루트 아래 테스트 폴더 사용
var work = OperatingSystem.IsWindows()
    ? Path.Combine(Path.GetPathRoot(Environment.SystemDirectory)!, "EumGuardTest-" + Guid.NewGuid().ToString("N")[..8])
    : Path.Combine(Path.GetTempPath(), "eumguard-test-" + Guid.NewGuid().ToString("N")[..8]);
Directory.CreateDirectory(work);
Environment.SetEnvironmentVariable("EUMGUARD_DATA", Path.Combine(work, "data"));
Console.WriteLine("이음 PC가드 자동 테스트 — " + (OperatingSystem.IsWindows() ? "Windows" : "Linux(공통 로직만)"));

T("Argon2id RFC 9106 테스트 벡터", () =>
{
    var tag = Argon2id.Hash(Enumerable.Repeat((byte)1, 32).ToArray(), Enumerable.Repeat((byte)2, 16).ToArray(), 3, 32, 4, 32,
        Enumerable.Repeat((byte)3, 8).ToArray(), Enumerable.Repeat((byte)4, 12).ToArray());
    Eq(Convert.ToHexString(tag).ToLowerInvariant(), "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
});
T("BLAKE2b-512 'abc' 테스트 벡터", () =>
{
    var h = Blake2b.Hash(64, "abc"u8.ToArray());
    Eq(Convert.ToHexString(h)[..32].ToLowerInvariant(), "ba80a53f981c4d0d6a2797b69f12f6e9");
});
T("비밀번호 해시 — 평문 미저장·검증·오답 거부", () =>
{
    var h = PasswordHasher.Hash("Sample#Pass2026", 8192, 2, 2);
    True(!h.Contains("Sample#Pass"), "해시에 평문 포함");
    True(PasswordHasher.Verify("Sample#Pass2026", h), "정답 검증 실패");
    True(!PasswordHasher.Verify("Sample#Pass202", h), "오답 통과");
});
T("마스터키 감싸기/풀기 — 틀린 비밀번호는 실패", () =>
{
    var mk = RandomNumberGenerator.GetBytes(32);
    var w = KeyWrap.Wrap(mk, "pass-1234!");
    True(KeyWrap.Unwrap(w, "pass-1234!")!.SequenceEqual(mk), "풀기 실패");
    True(KeyWrap.Unwrap(w, "wrong") == null, "틀린 비밀번호로 풀림");
});
T("암호화 저장소 — 0B/1B/1MiB 경계/3.5MiB 왕복 + SHA-256 일치", () =>
{
    var mk = RandomNumberGenerator.GetBytes(32);
    foreach (var size in new[] { 0, 1, VaultCipher.ChunkSize, VaultCipher.ChunkSize * 3 + 524288 })
    {
        var src = Path.Combine(work, $"v{size}.xlsx"); var enc = src + ".eumv"; var dec = Path.Combine(work, $"d{size}.xlsx");
        File.WriteAllBytes(src, RandomNumberGenerator.GetBytes(size));
        var h1 = VaultCipher.EncryptFile(src, enc, mk);
        var h2 = VaultCipher.DecryptFile(enc, dec, mk);
        using var s = File.OpenRead(src);
        var h0 = Hashing.Sha256File(s);
        Eq(h1, h0, "암호화 해시"); Eq(h2, h0, "복호화 해시");
        True(File.ReadAllBytes(src).SequenceEqual(File.ReadAllBytes(dec)), "내용 불일치");
    }
});
T("암호화 저장소 — 변조·잘라내기 탐지", () =>
{
    var mk = RandomNumberGenerator.GetBytes(32);
    var src = Path.Combine(work, "t.bin"); File.WriteAllBytes(src, RandomNumberGenerator.GetBytes(2_500_000));
    var enc = src + ".eumv"; VaultCipher.EncryptFile(src, enc, mk);
    var bytes = File.ReadAllBytes(enc); bytes[200] ^= 1; File.WriteAllBytes(enc + "x", bytes);
    bool caught = false; try { VaultCipher.DecryptFile(enc + "x", Path.Combine(work, "t1.bin"), mk); } catch { caught = true; }
    True(caught, "변조 미탐지");
    File.WriteAllBytes(enc + "y", File.ReadAllBytes(enc)[..1_200_000]);
    caught = false; try { VaultCipher.DecryptFile(enc + "y", Path.Combine(work, "t2.bin"), mk); } catch { caught = true; }
    True(caught, "잘라내기 미탐지");
    True(!File.Exists(Path.Combine(work, "t1.bin")) && !File.Exists(Path.Combine(work, "t2.bin")), "실패 시 불완전 파일이 남음");
});
T("복구키 형식·정규화", () =>
{
    var k = Hashing.NewRecoveryKey();
    Eq(k.Length, 35); Eq(k.Count(c => c == '-'), 5);
    Eq(Hashing.NormalizeRecoveryKey(k.ToLowerInvariant()), Hashing.NormalizeRecoveryKey(k));
});

GuardStore? store = null;
T("SQLite DB 생성·설정 저장/불러오기", () =>
{
    store = new GuardStore(Path.Combine(work, "data", "guard.db"));
    var s = new GuardSettings(); s.Auth.SessionMinutes = 17; s.Features[Categories.Pdf] = false;
    store.SaveSettings(s);
    var l = store.LoadSettings();
    Eq(l.Auth.SessionMinutes, 17); Eq(l.IsOn(Categories.Pdf), false); Eq(l.IsOn(Categories.Excel), true);
    True(!l.Extensions[Categories.Excel].Contains(".csv"), "CSV 기본값은 꺼져 있어야 함");
});
T("보호 항목·권한 백업·접근 기록 CRUD", () =>
{
    var id = store!.AddItem(new ProtectedItem { Path = @"C:\업무\견적.xlsx", Kind = ItemKind.File, Category = Categories.Excel });
    Eq(store.ItemByPath(@"c:\업무\견적.XLSX", ItemKind.File)?.Id, id, "대소문자 무시 조회");
    store.SaveBackup(new AclBackup { Path = @"C:\업무\견적.xlsx", ItemId = id, Sddl = "O:BAG:SYD:(A;;FA;;;BA)", TakenAt = DateTime.Now });
    store.SaveBackup(new AclBackup { Path = @"C:\업무\견적.xlsx", ItemId = id, Sddl = "O:SYD:(D;;FA;;;WD)", TakenAt = DateTime.Now });
    Eq(store.GetBackup(@"C:\업무\견적.xlsx")!.Sddl, "O:BAG:SYD:(A;;FA;;;BA)", "원본 백업이 덮어써지면 안 됨");
    store.AddAudit(new AuditEntry { Type = "access", Path = @"C:\업무\견적.xlsx", Result = "차단", Category = Categories.Excel, Process = "EXCEL.EXE" });
    Eq(store.QueryAudit(new AuditQuery { Category = Categories.Excel }).Count, 1);
    Eq(store.QueryAudit(new AuditQuery { Text = "EXCEL" }).Count, 1);
});
T("관리자 인증 — 최초 설정(공용 기본 비밀번호 없음), 5회 실패 시 잠금, 복구키 재설정", () =>
{
    var settings = new AuthSettings { MaxFailures = 5, LockoutMinutes = 5 };
    var auth = new AuthService(store!, () => settings);
    True(auth.NeedsSetup, "설정 전에는 최초 설정이 필요해야 함");
    True(!auth.Login("admin", "anything#1", 1).Ok, "설정 전 로그인 통과");
    True(!auth.Setup("admin", "short", 1).Ok, "약한 비밀번호로 최초 설정 허용");
    var ok = auth.Setup("admin", "Setup#Pass2026", 1);
    True(ok.Ok, "최초 설정 실패: " + ok.Error);
    True(ok.RecoveryKeyToShow != null, "최초 설정 때 복구키가 표시되어야 함");
    True(!auth.NeedsSetup, "설정 후에도 최초 설정 상태");
    True(!auth.Setup("admin", "Other#Pass2026", 1).Ok, "이미 설정된 PC에서 다시 설정 허용");
    var rk = ok.RecoveryKeyToShow!;
    var again = auth.Login("admin", "Setup#Pass2026", 1);
    True(again.Ok && again.RecoveryKeyToShow == null, "복구키는 1회만 표시");
    True(!again.MustChangePassword, "직접 정한 비밀번호인데 변경 강제");
    True(auth.Validate(ok.Token, 2) == null, "다른 Windows 세션에서 토큰 사용 불가여야 함");
    for (int i = 0; i < 4; i++) True(!auth.Login("admin", "x", 1).Ok, "오답 통과");
    var fifth = auth.Login("admin", "x", 1);
    True(fifth.LockedUntil != null, "5회 실패 후 잠금되어야 함");
    True(!auth.Login("admin", "Setup#Pass2026", 1).Ok, "잠금 중 정답도 거부되어야 함");
    var err = auth.RecoverWithKey(rk, "NewPass#2026");
    Eq(err, null, "복구키 재설정");
    True(auth.Login("admin", "NewPass#2026", 1).Ok, "새 비밀번호 로그인");
});
T("세션 자동 만료", () =>
{
    var settings = new AuthSettings { SessionMinutes = 1 };
    var auth = new AuthService(store!, () => settings);
    var r = auth.Login("admin", "NewPass#2026", 3);
    var s = auth.Validate(r.Token, 3)!; s.LastUse = DateTime.Now.AddMinutes(-2);
    True(auth.Validate(r.Token, 3) == null, "만료된 세션이 유효함");
});
T("비밀번호 변경 후 저장소 키 유지", () =>
{
    var settings = new AuthSettings();
    var auth = new AuthService(store!, () => settings);
    var r = auth.Login("admin", "NewPass#2026", 1); var sess = auth.Validate(r.Token, 1)!;
    var mk = sess.MasterKey!.ToArray();
    Eq(auth.ChangePassword(sess, "NewPass#2026", "owner", "Owner#Pass2026"), null);
    var r2 = auth.Login("owner", "Owner#Pass2026", 1);
    True(auth.Validate(r2.Token, 1)!.MasterKey!.SequenceEqual(mk), "비밀번호 변경 후 마스터키가 달라짐 (저장소 접근 불가)");
});
T("비밀번호 정책", () =>
{
    True(AuthService.PasswordPolicy("short1!") != null, "짧은 비밀번호 허용");
    True(AuthService.PasswordPolicy("abcdefgh") != null, "한 종류 문자 허용");
    True(AuthService.PasswordPolicy("Owner#Pass2026") == null, "정상 비밀번호 거부");
});
T("시간대 자동 보호 (자정 넘김 포함)", () =>
{
    var w = new ScheduleWindow { Days = new() { 1, 2, 3, 4, 5 }, Start = "18:00", End = "09:00" };
    True(w.Contains(new DateTime(2026, 11, 30, 19, 0, 0)), "월 19시");
    True(w.Contains(new DateTime(2026, 12, 1, 8, 0, 0)), "화 08시 (월요일 밤 연속)");
    True(!w.Contains(new DateTime(2026, 11, 30, 12, 0, 0)), "월 12시");
    True(!w.Contains(new DateTime(2026, 11, 30, 8, 0, 0)), "월 08시 (일요일 밤 구간 아님)");
});
T("Windows 필수 경로 보호 거부", () =>
{
    True(SystemPathGuard.Reject(@"C:\Windows\System32\drivers", ItemKind.Folder) != null || !OperatingSystem.IsWindows(), "Windows 폴더 허용됨");
    True(SystemPathGuard.Reject(@"C:\pagefile.sys", ItemKind.File) != null, "pagefile 허용됨");
    True(SystemPathGuard.Reject(@"C:\Windows\explorer.exe", ItemKind.Program) != null, "explorer 실행 차단 허용됨");
}, windowsOnly: true);
T("임시 해제 범위 판정", () =>
{
    var it = new ProtectedItem { Id = 5, Category = Categories.Excel };
    var st = new ProtectionState { Active = true, TempUnlockUntil = DateTime.Now.AddMinutes(5), TempUnlockScope = new() { "excel" } };
    True(PolicyEval.IsTempUnlocked(it, st, "excel", DateTime.Now), "엑셀 범위 해제");
    True(!PolicyEval.IsTempUnlocked(it, st, "docs", DateTime.Now), "문서 범위는 유지");
    st.TempUnlockScope = new() { "item:5" };
    True(PolicyEval.IsTempUnlocked(it, st, "excel", DateTime.Now), "특정 파일 해제");
    True(!PolicyEval.IsTempUnlocked(it, st, "excel", DateTime.Now.AddMinutes(10)), "만료 후 복원");
});
T("접근 기록 내보내기 CSV·XLSX", () =>
{
    var rows = store!.QueryAudit(new AuditQuery());
    AuditExporter.ToCsv(rows, Path.Combine(work, "a.csv"));
    AuditExporter.ToXlsx(rows, Path.Combine(work, "a.xlsx"));
    True(File.ReadAllText(Path.Combine(work, "a.csv")).Contains("견적.xlsx"), "CSV 내용");
    using var z = System.IO.Compression.ZipFile.OpenRead(Path.Combine(work, "a.xlsx"));
    True(z.GetEntry("xl/worksheets/sheet1.xml") != null, "XLSX 구조");
});

// ---------------- Windows 실제 파일 권한 테스트 ----------------
T("[Windows] ACL 보호 적용 → 원본 해시 동일 → 해제 후 원래 권한·내용 복원", () =>
{
    AclProtector.EnsurePrivileges();
    if (AclProtector.MissingPrivileges.Count > 0) throw new Exception("관리자 권한으로 실행해야 합니다: " + string.Join(",", AclProtector.MissingPrivileges));
    var f = Path.Combine(work, "보호대상.xlsx");
    File.WriteAllBytes(f, RandomNumberGenerator.GetBytes(50_000));
    var before = SecurityIo.ReadSddl(f); var hash = AclProtector.Sha256(f);
    var acl = new AclProtector(store!);
    var item = new ProtectedItem { Path = f, Kind = ItemKind.File, Category = Categories.Excel, FileId = SecurityIo.GetFileId(f) };
    item.Id = store!.AddItem(item);
    Eq(acl.Protect(item, new ProtectOptions()), null, "보호 적용");
    True(AclProtector.HasOurAces(SecurityIo.ReadSddl(f), false), "거부 규칙 확인");
    bool denied = false; try { File.ReadAllBytes(f); } catch (UnauthorizedAccessException) { denied = true; }
    True(denied, "보호 중 읽기가 차단되지 않음");
    Eq(AclProtector.Sha256(f), hash, "보호 중 내용 변경됨");
    Eq(acl.Unprotect(item), null, "해제");
    Eq(Norm(SecurityIo.ReadSddl(f)), Norm(before), "원래 권한과 다름");
    Eq(Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(f))).ToLowerInvariant(), hash, "해제 후 내용 다름");
}, windowsOnly: true);
T("[Windows] 모든 접근 차단 — 복사·확장자 변경 우회 불가", () =>
{
    var f = Path.Combine(work, "우회.xlsx"); File.WriteAllText(f, "secret");
    var acl = new AclProtector(store!);
    var item = new ProtectedItem { Path = f, Kind = ItemKind.File, Category = Categories.Excel, FileId = SecurityIo.GetFileId(f) };
    item.Id = store!.AddItem(item);
    Eq(acl.Protect(item, new ProtectOptions { StrongParent = true }), null);
    True(!Outsider($"Copy-Item -LiteralPath '{f}' -Destination '{f}.copy.xlsx'"), "복사 차단 안 됨");
    True(!Outsider($"Rename-Item -LiteralPath '{f}' -NewName '우회.txt'") && File.Exists(f), "확장자 변경 차단 안 됨");
    True(!Outsider($"[IO.File]::ReadAllBytes('{f}') | Out-Null"), "읽기 차단 안 됨");
    True(!Outsider($"Remove-Item -LiteralPath '{f}' -Force") && File.Exists(f), "삭제 차단 안 됨");
    Eq(acl.Unprotect(item), null);
    acl.RemoveParentDeny(work);
    Eq(File.ReadAllText(f), "secret", "해제 후 내용");
}, windowsOnly: true);
T("[Windows] 이름·확장자 변경 후에도 파일 식별자로 추적", () =>
{
    var f = Path.Combine(work, "추적.xlsx"); File.WriteAllText(f, "x");
    var id = SecurityIo.GetFileId(f)!;
    var g = Path.Combine(work, "추적-바뀜.txt"); File.Move(f, g);
    var (found, err) = SecurityIo.FindPathByIdDetailed(id, g);
    Eq(found?.ToLowerInvariant(), Path.GetFullPath(g).ToLowerInvariant(), "추적 실패 (" + err + ", id=" + id + ")");
}, windowsOnly: true);
T("[Windows] 폴더 보호 → 하위 파일 상속 차단 → 해제 후 복원", () =>
{
    var d = Path.Combine(work, "업무폴더"); Directory.CreateDirectory(Path.Combine(d, "하위"));
    var f = Path.Combine(d, "하위", "doc.hwp"); File.WriteAllText(f, "hwp");
    var acl = new AclProtector(store!);
    var item = new ProtectedItem { Path = d, Kind = ItemKind.Folder, Category = Categories.Folder };
    item.Id = store!.AddItem(item);
    Eq(acl.Protect(item, new ProtectOptions()), null, "폴더 보호");
    bool denied = false; try { File.ReadAllText(f); } catch (UnauthorizedAccessException) { denied = true; }
    True(denied, "하위 파일 읽기 차단 안 됨");
    Eq(acl.Unprotect(item), null, "폴더 해제");
    Eq(File.ReadAllText(f), "hwp", "해제 후 읽기 실패");
}, windowsOnly: true);
T("[Windows] 열람만 허용 — 읽기 가능, 쓰기·삭제 차단", () =>
{
    var f = Path.Combine(work, "열람.xlsx"); File.WriteAllText(f, "ro");
    var acl = new AclProtector(store!);
    var item = new ProtectedItem { Path = f, Kind = ItemKind.File, Category = Categories.Excel, Policy = AccessPolicy.ReadOnly };
    item.Id = store!.AddItem(item);
    Eq(acl.Protect(item, new ProtectOptions { Policy = AccessPolicy.ReadOnly, StrongParent = true }), null);
    Eq(File.ReadAllText(f), "ro", "읽기 허용 안 됨");
    True(!Outsider($"Add-Content -LiteralPath '{f}' -Value x"), "쓰기 차단 안 됨");
    True(!Outsider($"Remove-Item -LiteralPath '{f}' -Force") && File.Exists(f), "삭제 차단 안 됨 — 상위 폴더: " + SecurityIo.ReadSddl(Path.GetDirectoryName(f)!));
    True(!Outsider($"Rename-Item -LiteralPath '{f}' -NewName '열람.bak'") && File.Exists(f), "이름 변경 차단 안 됨");
    True(Outsider($"Get-Content -LiteralPath '{f}' | Out-Null"), "다른 프로세스에서 열람 불가");
    Eq(acl.Unprotect(item), null);
    acl.RemoveParentDeny(Path.GetDirectoryName(f)!);
    File.Move(f, f + ".bak"); File.Delete(f + ".bak"); // 해제 후 정상 이름변경·삭제
}, windowsOnly: true);
T("[Windows] 비상 복구 — 등록 목록이 사라져도 JSON 백업으로 복원", () =>
{
    var f = Path.Combine(work, "고아.xlsx"); File.WriteAllText(f, "o");
    var before = SecurityIo.ReadSddl(f);
    var acl = new AclProtector(store!);
    var item = new ProtectedItem { Path = f, Kind = ItemKind.File, Category = Categories.Excel };
    item.Id = store!.AddItem(item);
    Eq(acl.Protect(item, new ProtectOptions()), null);
    store.DeleteItem(item.Id); store.DeleteBackup(f); // DB 손실 모의
    var rep = new Guard.Recovery.RecoveryManager(store, acl).RestoreAll();
    Eq(Norm(SecurityIo.ReadSddl(f)), Norm(before), "JSON 백업 복원 실패");
}, windowsOnly: true);

store?.Dispose();
try { Directory.Delete(work, true); } catch { }
Console.WriteLine($"\n결과: 통과 {pass} / 실패 {fail} / 건너뜀 {skip}");
if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") == "true") Console.WriteLine($"::notice title=테스트 결과::통과 {pass} / 실패 {fail} / 건너뜀 {skip}");
var outFile = Environment.GetEnvironmentVariable("EUMGUARD_TEST_REPORT");
if (!string.IsNullOrEmpty(outFile)) File.WriteAllLines(outFile, report);
return fail == 0 ? 0 : 1;
