using Guard.ApplicationControl;
using Guard.Authentication;
using Guard.Core;
using Guard.Database;
using Guard.DeviceControl;
using Guard.Encryption;
using Guard.FileProtection;
using Guard.Recovery;
using Guard.Service;

// 사용법:
//   (인수 없음)                       Windows 서비스로 실행 (SCM 이 호출)
//   --console                          콘솔에서 보호 엔진 실행 (개발·점검용)
//   --uninstall                        프로그램 제거 시: 모든 파일 권한·USB·MSI 정책 원상 복구 (MSI가 관리자 권한으로 호출)
//   --restore-all --key <복구키>       비상 복구: 모든 보호를 풀고 원래 권한으로 복원
//   --reset-password --key <복구키> --password <새 비밀번호>
var argv = args.Select(a => a.Trim()).ToList();
string? Arg(string name) { int i = argv.IndexOf(name); return i >= 0 && i + 1 < argv.Count ? argv[i + 1] : null; }

if (argv.Contains("--console"))
{
    PipeServer.StrictClient = false;
    var engine = new GuardEngine();
    engine.Start();
    Console.WriteLine("이음 PC가드 보호 엔진 실행 중 — Enter 를 누르면 종료합니다.");
    Console.ReadLine();
    engine.Stop(false);
    return 0;
}

if (argv.Contains("--uninstall") || argv.Contains("--restore-all"))
{
    GuardPaths.Ensure();
    using var store = new GuardStore(GuardPaths.Database);
    if (argv.Contains("--restore-all") && !argv.Contains("--uninstall"))
    {
        var cred = store.GetCredential();
        var key = Arg("--key");
        if (cred == null || key == null || !PasswordHasher.Verify(Hashing.NormalizeRecoveryKey(key), cred.RecoveryHash))
        {
            Console.Error.WriteLine("복구키가 올바르지 않습니다. (--key XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX)");
            return 2;
        }
    }
    var acl = new AclProtector(store);
    var rm = new RecoveryManager(store, acl);
    var st = store.LoadState(); st.Active = false; st.TempUnlockUntil = null; st.TempUnlockManual = false; store.SaveState(st);
    var rep = rm.RestoreAll(p => Console.WriteLine("복원: " + p));
    try { UsbPolicy.Apply(UsbMode.Allow); } catch (Exception ex) { Console.Error.WriteLine("USB 정책 복원 실패: " + ex.Message); }
    try { InstallerPolicy.Restore(); } catch (Exception ex) { Console.Error.WriteLine("MSI 정책 복원 실패: " + ex.Message); }
    store.AddAudit(new AuditEntry { Type = "system", Result = rep.Failed == 0 ? "성공" : "경고", Detail = (argv.Contains("--uninstall") ? "프로그램 제거 — " : "비상 복구 — ") + $"권한 복원 {rep.Restored}건, 실패 {rep.Failed}건" });
    foreach (var e in rep.Errors) Console.Error.WriteLine("실패: " + e);
    Console.WriteLine($"완료: 복원 {rep.Restored}건, 실패 {rep.Failed}건");
    // 제거 중에는 실패가 있어도 진행 (실패 목록은 로그에 남음)
    return argv.Contains("--uninstall") ? 0 : rep.Failed == 0 ? 0 : 1;
}

if (argv.Contains("--reset-password"))
{
    GuardPaths.Ensure();
    using var store = new GuardStore(GuardPaths.Database);
    var auth = new AuthService(store, () => store.LoadSettings().Auth);
    var err = auth.RecoverWithKey(Arg("--key") ?? "", Arg("--password") ?? "");
    Console.WriteLine(err ?? "비밀번호를 재설정했습니다.");
    return err == null ? 0 : 2;
}

if (!ServiceHost.Run(GuardInfo.ServiceName, () => new GuardEngine()))
{
    Console.WriteLine("이 프로그램은 Windows 서비스로 실행됩니다. 설치 프로그램으로 설치하거나 --console 로 실행하세요.");
    return 1;
}
return 0;
