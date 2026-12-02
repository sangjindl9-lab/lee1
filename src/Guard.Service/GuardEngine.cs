using System.Collections.Concurrent;
using System.Security.Principal;
using Guard.ApplicationControl;
using Guard.Audit;
using Guard.Authentication;
using Guard.Core;
using Guard.Database;
using Guard.DeviceControl;
using Guard.DocumentProtection;
using Guard.ExcelProtection;
using Guard.FileProtection;
using Guard.Recovery;
using Microsoft.Win32;

namespace Guard.Service;

/// <summary>
/// 보호 엔진 총괄: 설정·상태 관리, 정책 적용/해제, 자동 보호 조건, 임시 해제 타이머, USB·감사 로그 감시.
/// </summary>
public sealed class GuardEngine
{
    public GuardStore Store { get; }
    public AuthService Auth { get; }
    public AuditLog Audit { get; }
    public AclProtector Acl { get; }
    public RecoveryManager Recovery { get; }
    public DeviceMonitor Devices { get; }

    readonly IProtectionPolicy[] _policies = { new ExcelPolicy(), new ProgramPolicy(), new DocumentPolicy() };
    readonly SemaphoreSlim _applyLock = new(1, 1);
    readonly OsAccessAuditReader _osAudit = new();
    readonly ConcurrentDictionary<string, FileSystemWatcher> _watchers = new(StringComparer.OrdinalIgnoreCase);
    readonly ConcurrentQueue<(long scopeId, string path)> _newFiles = new();
    CancellationTokenSource _cts = new();
    PipeServer? _pipe;

    GuardSettings _settings;
    ProtectionState _state;
    public ApplyReport LastReport { get; private set; } = new();
    DateTime _lastIdleTrigger = DateTime.MinValue;
    string? _scheduleWindowKey;
    bool _allowedUsbPresent;

    public GuardEngine()
    {
        GuardPaths.Ensure();
        HardenDataDir();
        Store = new GuardStore(GuardPaths.Database);
        _settings = Store.LoadSettings();
        _state = Store.LoadState();
        Audit = new AuditLog(Store);
        Auth = new AuthService(Store, () => _settings.Auth);
        Auth.Audit += (result, detail, user) => Audit.Write(new AuditEntry { Type = "auth", Result = result, Detail = detail, User = user });
        Acl = new AclProtector(Store);
        Recovery = new RecoveryManager(Store, Acl);
        Devices = new DeviceMonitor(Audit);
        Devices.Changed += (_, _) => _ = ApplyAsync("저장장치 변경");
        if (long.TryParse(Store.GetValue("os_audit_last"), out var last)) _osAudit.LastRecordId = last;
    }

    public GuardSettings Settings => _settings;
    public ProtectionState State => _state;

    /// <summary>데이터 폴더(DB·키·백업)는 SYSTEM 과 Administrators 만 접근.</summary>
    static void HardenDataDir()
    {
        try
        {
            var di = new DirectoryInfo(GuardPaths.DataDir);
            // 이미 잠겨 있으면 건너뜀 (하위 파일이 많을 때 시작이 느려지지 않도록)
            if (System.IO.FileSystemAclExtensions.GetAccessControl(di).AreAccessRulesProtected) return;
            var sec = new System.Security.AccessControl.DirectorySecurity();
            sec.SetAccessRuleProtection(true, false);
            var inh = System.Security.AccessControl.InheritanceFlags.ContainerInherit | System.Security.AccessControl.InheritanceFlags.ObjectInherit;
            sec.AddAccessRule(new(new SecurityIdentifier(Sids.System), System.Security.AccessControl.FileSystemRights.FullControl, inh, System.Security.AccessControl.PropagationFlags.None, System.Security.AccessControl.AccessControlType.Allow));
            sec.AddAccessRule(new(new SecurityIdentifier(Sids.Administrators), System.Security.AccessControl.FileSystemRights.FullControl, inh, System.Security.AccessControl.PropagationFlags.None, System.Security.AccessControl.AccessControlType.Allow));
            System.IO.FileSystemAclExtensions.SetAccessControl(di, sec);
        }
        catch (Exception ex) { Log.Error("데이터 폴더 권한 설정 실패", ex); }
    }

    public void Start()
    {
        Log.Info($"{GuardInfo.ProductName} {GuardInfo.Version} 서비스 시작");
        if (AclProtector.MissingPrivileges.Count > 0) Log.Error("특권 활성화 실패: " + string.Join(",", AclProtector.MissingPrivileges));
        Audit.Info("system", "보호 서비스 시작 (Windows 부팅 또는 서비스 재시작)");

        // 서비스는 즉시 "실행 중"을 알리고(설치 프로그램·SCM 대기 방지), 무거운 초기화는 백그라운드에서 수행
        _pipe = new PipeServer(this);
        _pipe.Start(_cts.Token);
        _ = Task.Run(() => BackgroundInit(_cts.Token));
    }

    void BackgroundInit(CancellationToken ct)
    {
        try
        {
            if (Auth.NeedsSetup) Audit.Info("system", "최초 설치 — 관리자 계정이 아직 없습니다. 관리자 화면에서 아이디·비밀번호를 직접 정해 주세요.");

            if (_settings.Audit.UseOsObjectAudit && OperatingSystem.IsWindows() && !AuditPolicy.IsFileSystemFailureAuditEnabled())
            {
                var (ok, _) = AuditPolicy.EnableFileSystemFailureAudit();
                Log.Info("파일 시스템 실패 감사 사용: " + ok);
            }

            // 재부팅·업그레이드 후 실제 디스크 상태와 DB 동기화 (정책 적용과 겹치지 않게 잠금)
            _applyLock.Wait(ct);
            try
            {
                foreach (var it in Store.Items().Where(i => i.Kind != ItemKind.ExtensionScope))
                {
                    if (ct.IsCancellationRequested) return;
                    bool real = Acl.IsApplied(it);
                    if (real != it.Applied) { it.Applied = real; Store.UpdateItem(it); }
                }
            }
            finally { _applyLock.Release(); }

            if (_settings.IsOn(GuardSettings.FeatAuto) && _settings.AutoProtect.OnBoot) Activate("Windows 부팅 시 자동 보호", log: true);
            else _ = ApplyAsync("서비스 시작 — 마지막 보호 정책 복원");

            RefreshWatchers();
            _ = Task.Run(() => Loop(ct));
            Log.Info("초기화 완료");
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Error("백그라운드 초기화 오류", ex); }
    }

    public void Stop(bool shutdown)
    {
        Audit.Info("system", shutdown ? "Windows 종료 — 보호 정책은 디스크에 유지됩니다." : "보호 서비스 중지 — 이미 적용된 파일 권한은 계속 유지됩니다.");
        _cts.Cancel();
        foreach (var w in _watchers.Values) w.Dispose();
        Auth.LogoutAll();
        Store.SaveState(_state);
    }

    // ---------------- 상태 변경 ----------------

    public void Activate(string reason, bool log = true)
    {
        _state.Active = true;
        _state.TempUnlockUntil = null; _state.TempUnlockManual = false; _state.TempUnlockScope.Clear();
        SaveState(reason);
        if (log) Audit.Write(new AuditEntry { Type = "mode", Result = "정보", Detail = "보호 모드 활성화 — " + reason });
        _ = ApplyAsync(reason);
    }

    public void Deactivate(string user)
    {
        _state.Active = false;
        _state.TempUnlockUntil = null; _state.TempUnlockManual = false; _state.TempUnlockScope.Clear();
        SaveState("관리자 보호 해제");
        Audit.Write(new AuditEntry { Type = "mode", User = user, Result = "정보", Detail = "보호 모드 해제 (정상 모드)" });
        _ = ApplyAsync("보호 해제");
    }

    public void TempUnlock(int minutes, List<string> scope, string user)
    {
        _state.TempUnlockManual = minutes <= 0;
        _state.TempUnlockUntil = minutes > 0 ? DateTime.Now.AddMinutes(minutes) : null;
        _state.TempUnlockScope = scope.Count == 0 ? new List<string> { "all" } : scope;
        SaveState("임시 해제");
        var what = string.Join(", ", _state.TempUnlockScope.Select(s => s switch { "all" => "전체", "excel" => "엑셀 문서", "docs" => "업무 문서", "programs" => "프로그램", "usb" => "USB", _ => s }));
        Audit.Write(new AuditEntry { Type = "mode", User = user, Result = "정보", Detail = minutes > 0 ? $"임시 해제 {minutes}분 ({what})" : $"임시 해제 — 수동 재활성화까지 ({what})" });
        _ = ApplyAsync("임시 해제");
    }

    void SaveState(string reason)
    {
        _state.LastChange = DateTime.Now; _state.LastReason = reason;
        Store.SaveState(_state);
    }

    public void UpdateSettings(GuardSettings s, string user)
    {
        _settings = s;
        Store.SaveSettings(s);
        Audit.Write(new AuditEntry { Type = "policy", User = user, Result = "정보", Detail = "보호 정책·설정 변경" });
        RefreshWatchers();
        _ = ApplyAsync("설정 변경");
    }

    // ---------------- 항목 관리 ----------------

    public sealed record AddResult(string Path, bool Ok, string Message, long Id);

    public List<AddResult> AddItems(List<string> paths, ItemKind kind, string? category, AccessPolicy policy, string user)
    {
        var results = new List<AddResult>();
        foreach (var raw in paths)
        {
            var path = raw.Trim().Trim('"');
            try
            {
                if (kind is ItemKind.Drive && path.Length == 2 && path[1] == ':') path += "\\";
                if (kind != ItemKind.Drive) { path = Path.GetFullPath(path); if (path.Length > 3) path = path.TrimEnd('\\'); }
                var err = AclProtector.Precheck(path, kind);
                if (err != null) { results.Add(new(path, false, err, 0)); continue; }
                if (Store.ItemByPath(path, kind) != null) { results.Add(new(path, false, "이미 등록된 항목입니다.", 0)); continue; }

                var cat = category ?? kind switch
                {
                    ItemKind.Program => Categories.Program,
                    ItemKind.Folder => Categories.Folder,
                    ItemKind.Drive => Categories.Drive,
                    _ => DocumentPolicy.Classify(path, _settings),
                };
                var item = new ProtectedItem { Path = path, Kind = kind, Category = cat, Policy = policy };
                if (kind is ItemKind.File or ItemKind.Program)
                {
                    item.FileId = SecurityIo.GetFileId(path);
                    item.Size = new FileInfo(path).Length;
                    item.Sha256 = AclProtector.Sha256(path);
                }
                item.Id = Store.AddItem(item);
                int children = 0;
                if (kind == ItemKind.ExtensionScope) children = ExpandScope(item);
                results.Add(new(path, true, kind == ItemKind.ExtensionScope ? $"등록 완료 — 대상 파일 {children}개" : "등록 완료", item.Id));
                Audit.Write(new AuditEntry { Type = "policy", User = user, Path = path, Category = cat, Result = "정보", Detail = $"보호 대상 등록 ({KindName(kind)})" });
            }
            catch (Exception ex) { results.Add(new(path, false, ex.Message, 0)); }
        }
        RefreshWatchers();
        _ = ApplyAsync("보호 대상 추가");
        return results;
    }

    static string KindName(ItemKind k) => k switch { ItemKind.File => "파일", ItemKind.Folder => "폴더", ItemKind.Drive => "드라이브", ItemKind.Program => "프로그램", ItemKind.ExtensionScope => "확장자 범위", _ => k.ToString() };

    int ExpandScope(ProtectedItem scope)
    {
        var exts = scope.Category == Categories.Excel ? _settings.Extensions[Categories.Excel]
                 : _settings.Extensions.TryGetValue(scope.Category, out var e) ? e : new List<string>();
        int n = 0;
        foreach (var f in PolicyEval.ExpandScope(scope.Path, exts))
        {
            if (Store.ItemByPath(f, ItemKind.File) != null) continue;
            AddChild(scope, f); n++;
        }
        return n;
    }

    void AddChild(ProtectedItem scope, string f)
    {
        var child = new ProtectedItem { Path = f, Kind = ItemKind.File, Category = scope.Category, Policy = scope.Policy, ParentId = scope.Id, FileId = SecurityIo.GetFileId(f) };
        try { child.Size = new FileInfo(f).Length; } catch { }
        child.Sha256 = AclProtector.Sha256(f);
        Store.AddItem(child);
    }

    public string? RemoveItem(long id, string user)
    {
        var item = Store.Item(id);
        if (item == null) return "항목이 없습니다.";
        var targets = item.Kind == ItemKind.ExtensionScope ? Store.Children(id) : new List<ProtectedItem> { item };
        var errors = new List<string>();
        _applyLock.Wait();
        try
        {
            foreach (var t in targets.Where(t => t.Applied || Acl.IsApplied(t)))
            {
                var err = Acl.Unprotect(t);
                if (err != null) errors.Add($"{t.Path}: {err}");
                else VerifyIntegrity(t);
            }
            if (errors.Count > 0) return "일부 항목의 권한 복원에 실패해 등록을 유지합니다: " + string.Join(" / ", errors.Take(3));
            Store.DeleteItem(id);
            CleanupParents();
        }
        finally { _applyLock.Release(); }
        Audit.Write(new AuditEntry { Type = "policy", User = user, Path = item.Path, Category = item.Category, Result = "정보", Detail = "보호 대상 삭제 — 원래 권한 복원" });
        RefreshWatchers();
        return null;
    }

    /// <summary>보호 해제 직후 SHA-256 비교 — 보호 전후 내용이 같아야 한다.</summary>
    void VerifyIntegrity(ProtectedItem t)
    {
        if (t.Kind != ItemKind.File || t.Sha256 == null) return;
        var now = AclProtector.Sha256(t.Path);
        if (now == null) return;
        if (now != t.Sha256)
            Audit.Write(new AuditEntry { Type = "system", Path = t.Path, Result = "경고", Detail = "보호 전후 해시가 다릅니다 — 보호 등록 이후 파일 내용이 바뀌었습니다 (보호 해제 중 수정되었을 수 있음)." });
    }

    // ---------------- 정책 적용 ----------------

    public Task<ApplyReport> ApplyAsync(string reason) => Task.Run(() => Apply(reason));

    public ApplyReport Apply(string reason)
    {
        _applyLock.Wait();
        try { return ApplyCore(reason); }
        catch (Exception ex) { Log.Error("정책 적용 오류", ex); var r = new ApplyReport(); r.Errors.Add(ex.Message); LastReport = r; return r; }
        finally { _applyLock.Release(); }
    }

    ApplyReport ApplyCore(string reason)
    {
        var rep = new ApplyReport();
        var s = _settings; var st = _state; var now = DateTime.Now;

        EnsureExcelExecutableItem(s);

        // 새로 생긴 파일 (범위 + "새 파일도 보호")
        while (_newFiles.TryDequeue(out var nf))
        {
            var scope = Store.Item(nf.scopeId);
            if (scope != null && File.Exists(nf.path) && Store.ItemByPath(nf.path, ItemKind.File) == null)
            {
                AddChild(scope, nf.path);
                Audit.Write(new AuditEntry { Type = "policy", Path = nf.path, Category = scope.Category, Result = "정보", Detail = "보호 범위 안에 새로 생긴 파일 자동 등록" });
            }
        }

        var items = Store.Items().Where(i => i.Kind != ItemKind.ExtensionScope).ToList();
        var scopes = Store.Items().Where(i => i.Kind == ItemKind.ExtensionScope).ToDictionary(i => i.Id);
        rep.Total = items.Count;

        // 보호 적용 대상 중 지금 열려 있는 파일 확인 (Restart Manager)
        var toApply = new List<(ProtectedItem item, IProtectionPolicy pol)>();
        var toRemove = new List<ProtectedItem>();
        foreach (var it in items)
        {
            var pol = _policies.First(p => p.Handles(it));
            bool want = PolicyEval.ShouldApply(pol, it, s, st, now) && (it.ParentId == null || scopes.ContainsKey(it.ParentId.Value));
            if (want && !it.Applied) toApply.Add((it, pol));
            else if (!want && it.Applied) toRemove.Add(it);
            else rep.Skipped++;
        }

        var openFiles = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        var fileTargets = toApply.Where(x => x.item.Kind == ItemKind.File).Select(x => x.item.Path).Where(File.Exists).ToList();
        if (fileTargets.Count > 0 && OperatingSystem.IsWindows())
            try { openFiles = RestartManager.WhoHas(fileTargets); } catch (Exception ex) { Log.Error("열린 파일 확인 실패", ex); }

        foreach (var it in toRemove)
        {
            var err = Acl.Unprotect(it);
            if (err == null) { it.Applied = false; it.LastError = null; rep.Removed++; VerifyIntegrity(it); }
            else { it.LastError = err; rep.Errors.Add($"{it.Path}: {err}"); }
            Store.UpdateItem(it);
        }

        foreach (var (it, pol) in toApply)
        {
            if (openFiles.TryGetValue(it.Path, out var procs))
            {
                rep.InUse.Add($"{it.Path} — {string.Join(", ", procs)}");
                it.LastError = "열려 있음 — 문서를 저장하고 닫으면 자동으로 보호됩니다.";
                Store.UpdateItem(it);
                continue;
            }
            var opt = ProtectOptions.From(s, pol.EffectivePolicy(it, s));
            var err = Acl.Protect(it, opt);
            if (err == null) { it.Applied = true; it.LastError = null; rep.Applied++; }
            else { it.LastError = err; rep.Errors.Add($"{it.Path}: {err}"); }
            Store.UpdateItem(it);
        }

        CleanupParents();
        ApplyDevicePolicies(s, st, now, rep);
        LastReport = rep;
        if (toApply.Count + toRemove.Count > 0 || rep.Errors.Count > 0)
            Log.Info($"정책 적용({reason}): 적용 {rep.Applied}, 해제 {rep.Removed}, 열림 {rep.InUse.Count}, 오류 {rep.Errors.Count}");
        return rep;
    }

    void EnsureExcelExecutableItem(GuardSettings s)
    {
        if (!s.Excel.BlockExcelExecutable) return;
        var exe = ExcelLocator.FindExcelExe();
        if (exe == null || Store.ItemByPath(exe, ItemKind.Program) != null) return;
        Store.AddItem(new ProtectedItem { Path = exe, Kind = ItemKind.Program, Category = Categories.Excel, FileId = SecurityIo.GetFileId(exe), Note = "엑셀 실행 차단 (자동 등록)" });
    }

    void CleanupParents()
    {
        var applied = Store.Items().Where(i => i.Applied && i.Kind is ItemKind.File or ItemKind.Program).Select(i => Path.GetDirectoryName(i.Path)?.ToLowerInvariant()).ToHashSet();
        foreach (var p in Acl.ParentsWithDeny())
            if (!_settings.IsOn(GuardSettings.FeatDelete) || !applied.Contains(p)) Acl.RemoveParentDeny(p);
    }

    void ApplyDevicePolicies(GuardSettings s, ProtectionState st, DateTime now, ApplyReport rep)
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            bool tempUsb = (st.TempUnlockManual || st.TempUnlockUntil > now) && (st.TempUnlockScope.Contains("all") || st.TempUnlockScope.Contains("usb"));
            _allowedUsbPresent = Devices.Connected.Any(v => s.Device.Allowed.Any(a => a.VolumeSerial.Equals(v.Serial, StringComparison.OrdinalIgnoreCase)));
            var mode = UsbMode.Allow;
            if (st.Active && !tempUsb && !_allowedUsbPresent)
            {
                if (s.IsOn(GuardSettings.FeatUsb)) mode = s.Device.Mode;
                if (s.IsOn(GuardSettings.FeatCopy) && mode == UsbMode.Allow) mode = UsbMode.ReadOnly; // 외부 복사 제한 = USB 쓰기 금지
            }
            if (UsbPolicy.Current() != mode) UsbPolicy.Apply(mode);

            bool msi = st.Active && s.IsOn(Categories.Program) && s.Programs.BlockMsiInstallers;
            if (msi != InstallerPolicy.IsBlocked()) InstallerPolicy.Apply(msi);
        }
        catch (Exception ex) { rep.Errors.Add("장치 정책: " + ex.Message); }
    }

    // ---------------- 자동 보호 이벤트 ----------------

    public void OnSessionChange(int eventType, int sessionId)
    {
        var user = OperatingSystem.IsWindows() ? WinSession.UserName(sessionId) : null;
        string? what = eventType switch { 5 => "Windows 로그인", 6 => "Windows 로그오프", 7 => "화면 잠금", 8 => "화면 잠금 해제", 1 => "콘솔 연결", 3 => "원격 연결", _ => null };
        if (what != null) Audit.Write(new AuditEntry { Type = "session", User = user, Result = "정보", Detail = what + $" (세션 {sessionId})" });
        if (!_settings.IsOn(GuardSettings.FeatAuto)) return;
        var a = _settings.AutoProtect;
        if (eventType == 5 && a.OnLogon) Activate("Windows 로그인 시 자동 보호");
        if (eventType == 7 && a.OnLock) Activate("화면 잠금 시 자동 보호");
        if (eventType == 6) Auth.LogoutAll();
    }

    public void OnPowerEvent(int eventType)
    {
        // 4 = PBT_APMSUSPEND, 7 = PBT_APMRESUMESUSPEND, 18 = PBT_APMRESUMEAUTOMATIC
        if (eventType == 4)
        {
            Audit.Info("system", "절전 모드 진입");
            Auth.LogoutAll();
            if (_settings.IsOn(GuardSettings.FeatAuto) && _settings.AutoProtect.OnSuspend)
            {
                _state.Active = true; _state.TempUnlockManual = false; _state.TempUnlockUntil = null; _state.TempUnlockScope.Clear();
                SaveState("절전 모드 진입 시 자동 보호");
                Apply("절전 진입"); // 절전 전에 동기 적용
            }
        }
        else if (eventType is 7 or 18)
        {
            Audit.Info("system", "절전 모드 복귀");
            if (_settings.IsOn(GuardSettings.FeatAuto) && _settings.AutoProtect.OnResume) Activate("절전 모드 복귀 시 자동 보호");
            else _ = ApplyAsync("절전 복귀 — 정책 재확인");
        }
    }

    /// <summary>관리자 UI(사용자 세션)가 보고하는 미사용 시간.</summary>
    public void OnHeartbeat(int idleSeconds)
    {
        var a = _settings.AutoProtect;
        if (!_settings.IsOn(GuardSettings.FeatAuto) || a.IdleMinutes <= 0) return;
        bool unlocked = !_state.Active || _state.TempUnlockManual || _state.TempUnlockUntil > DateTime.Now;
        if (unlocked && idleSeconds >= a.IdleMinutes * 60 && DateTime.Now - _lastIdleTrigger > TimeSpan.FromMinutes(1))
        {
            _lastIdleTrigger = DateTime.Now;
            Auth.LogoutAll();
            Activate($"{a.IdleMinutes}분 미사용 시 자동 보호");
        }
    }

    async Task Loop(CancellationToken ct)
    {
        int tick = 0;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(5000, ct);
                tick++;
                var now = DateTime.Now;

                // 임시 해제 만료 → 기존 정책 자동 복원
                if (_state.TempUnlockUntil is { } u && u <= now && !_state.TempUnlockManual)
                {
                    _state.TempUnlockUntil = null; _state.TempUnlockScope.Clear();
                    SaveState("임시 해제 시간 만료 — 보호 복원");
                    Audit.Write(new AuditEntry { Type = "mode", Result = "정보", Detail = "임시 해제 시간 만료 — 보호 정책 자동 복원" });
                    await ApplyAsync("임시 해제 만료");
                }

                // 지정 시간대
                if (_settings.IsOn(GuardSettings.FeatAuto))
                {
                    var win = _settings.AutoProtect.Schedules.Select((w, i) => (w, i)).FirstOrDefault(x => x.w.Contains(now));
                    var key = win.w == null ? null : $"{win.i}:{now:yyyyMMdd}";
                    if (key != null && key != _scheduleWindowKey)
                    {
                        _scheduleWindowKey = key;
                        if (!_state.Active || _state.TempUnlockUntil != null || _state.TempUnlockManual) Activate($"지정 시간대({win.w.Start}~{win.w.End}) 자동 보호");
                    }
                    if (key == null) _scheduleWindowKey = null;
                }

                // 열려 있어 보호하지 못한 문서 재시도 (30초)
                if (tick % 6 == 0 && (LastReport.InUse.Count > 0 || !_newFiles.IsEmpty)) await ApplyAsync("열린 문서 재확인");

                // USB 연결 감지
                if (OperatingSystem.IsWindows()) Devices.Poll(_settings.Device.LogDevices, _settings.Device);

                // Windows 보안 로그에서 차단된 접근 수집 (15초)
                if (tick % 3 == 0 && _settings.Audit.UseOsObjectAudit) CollectOsAudit();

                // 하루 한 번 오래된 기록 정리 + 주기 검증
                if (tick % 17280 == 1)
                {
                    Audit.Purge(_settings.Audit.RetentionDays);
                    VerifyAll();
                }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception ex) { Log.Error("감시 루프 오류", ex); }
        }
    }

    /// <summary>적용 상태 재검증 — 누군가 관리자 권한으로 권한을 바꿨다면 다시 적용.</summary>
    void VerifyAll()
    {
        bool changed = false;
        foreach (var it in Store.Items().Where(i => i.Applied && i.Kind != ItemKind.ExtensionScope))
            if (!Acl.IsApplied(it))
            {
                it.Applied = false; Store.UpdateItem(it); changed = true;
                Audit.Write(new AuditEntry { Type = "system", Path = it.Path, Category = it.Category, Result = "경고", Detail = "보호 권한이 외부에서 변경된 것을 발견 — 다시 적용합니다." });
            }
        if (changed) _ = ApplyAsync("변조 감지 재적용");
    }

    void CollectOsAudit()
    {
        var events = _osAudit.ReadNew();
        if (events.Count == 0) return;
        Store.SetValue("os_audit_last", _osAudit.LastRecordId.ToString());
        var items = Store.Items().Where(i => i.Kind != ItemKind.ExtensionScope).ToList();
        foreach (var e in events)
        {
            if (e.SystemNoise || string.IsNullOrEmpty(e.ObjectName)) continue;
            var match = items.FirstOrDefault(i => e.ObjectName.Equals(i.Path, StringComparison.OrdinalIgnoreCase)
                || (i.Kind is ItemKind.Folder or ItemKind.Drive && e.ObjectName.StartsWith(i.Path.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)));
            if (match == null) continue;
            Audit.Write(new AuditEntry
            {
                Time = e.Time, Type = "access", User = e.User, Path = e.ObjectName, Process = e.Process, Extension = Path.GetExtension(e.ObjectName).ToLowerInvariant(),
                Access = e.AccessMask, Result = "차단", Category = match.Category, Source = "os", Detail = "Windows 파일 권한에 의해 거부됨",
            });
        }
    }

    // ---------------- 새 파일 감시 ----------------

    void RefreshWatchers()
    {
        var wanted = Store.Items().Where(i => i.Kind == ItemKind.ExtensionScope &&
            (i.Category == Categories.Excel ? _settings.Excel.ProtectNewFiles : _settings.ProtectNewDocuments)).ToList();
        var keys = wanted.Select(w => w.Id + "|" + w.Path).ToHashSet();
        foreach (var k in _watchers.Keys.Where(k => !keys.Contains(k)).ToList())
            if (_watchers.TryRemove(k, out var w)) w.Dispose();
        foreach (var scope in wanted)
        {
            var key = scope.Id + "|" + scope.Path;
            if (_watchers.ContainsKey(key) || !Directory.Exists(scope.Path)) continue;
            try
            {
                var w = new FileSystemWatcher(scope.Path) { IncludeSubdirectories = true, NotifyFilter = NotifyFilters.FileName, InternalBufferSize = 64 * 1024 };
                long id = scope.Id; string cat = scope.Category;
                void Handle(string p)
                {
                    var exts = _settings.Extensions.TryGetValue(cat, out var e) ? e : new List<string>();
                    if (!exts.Contains(Path.GetExtension(p), StringComparer.OrdinalIgnoreCase) || Path.GetFileName(p).StartsWith("~$")) return;
                    if (!_state.Active) return; // 보호 중일 때 생긴 파일만 (정상 사용 중 만든 새 문서는 다음 등록 때)
                    _newFiles.Enqueue((id, p));
                }
                w.Created += (_, e) => Handle(e.FullPath);
                w.Renamed += (_, e) => Handle(e.FullPath);
                w.EnableRaisingEvents = true;
                _watchers[key] = w;
            }
            catch (Exception ex) { Log.Error("폴더 감시 실패: " + scope.Path, ex); }
        }
    }

    /// <summary>
    /// PC 전체 엑셀 자동 등록: 모든 사용자의 바탕화면·문서·다운로드·OneDrive 폴더와
    /// 시스템 드라이브가 아닌 NTFS 고정 드라이브 전체를 '엑셀 확장자 범위'로 등록한다.
    /// </summary>
    public List<AddResult> AutoRegisterExcel(string user)
    {
        var roots = new List<string>();
        var sysRoot = Path.GetPathRoot(Environment.SystemDirectory) ?? @"C:\";
        var usersDir = Path.Combine(sysRoot, "Users");
        if (Directory.Exists(usersDir))
            foreach (var prof in Directory.GetDirectories(usersDir))
            {
                var name = Path.GetFileName(prof);
                if (name is "Default" or "Default User" or "All Users" || name.StartsWith("defaultuser", StringComparison.OrdinalIgnoreCase)) continue;
                foreach (var sub in new[] { "Desktop", "Documents", "Downloads", "OneDrive", @"OneDrive\Desktop", @"OneDrive\Documents", "바탕 화면" })
                {
                    var d = Path.Combine(prof, sub);
                    if (Directory.Exists(d)) roots.Add(d);
                }
                foreach (var od in Directory.EnumerateDirectories(prof, "OneDrive - *")) roots.Add(od);
            }
        foreach (var di in DriveInfo.GetDrives())
        {
            try
            {
                if (!di.IsReady || di.DriveType != DriveType.Fixed) continue;
                if (di.Name.Equals(sysRoot, StringComparison.OrdinalIgnoreCase)) continue;
                if (di.DriveFormat is "NTFS" or "ReFS") roots.Add(di.Name);
            }
            catch { }
        }
        // 이미 등록된 범위의 하위 폴더는 제외 (OneDrive\Desktop 등 중복 방지)
        roots = roots.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        roots = roots.Where(r => !roots.Any(o => o != r && r.StartsWith(o.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))).ToList();
        roots = roots.Where(r => Store.ItemByPath(r.Length <= 3 ? r : Path.GetFullPath(r).TrimEnd('\\'), ItemKind.ExtensionScope) == null).ToList();
        if (roots.Count == 0) return new List<AddResult> { new("(없음)", false, "새로 등록할 폴더가 없습니다 — 이미 모두 등록되어 있습니다.", 0) };
        return AddItems(roots, ItemKind.ExtensionScope, Categories.Excel, _settings.Excel.DefaultPolicy, user);
    }

    // ---------------- 상태 정보 ----------------

    public StatusInfo Status(bool sessionValid)
    {
        var items = Store.Items().Where(i => i.Kind != ItemKind.ExtensionScope).ToList();
        return new StatusInfo
        {
            Version = GuardInfo.Version,
            Active = _state.Active,
            // 보호 대상이 하나도 없으면 '보호 완료'로 표시하지 않음
            Complete = items.Count > 0 && LastReport.Complete && items.All(i => !i.Applied || i.LastError == null),
            TempUnlockUntil = _state.TempUnlockUntil,
            TempUnlockManual = _state.TempUnlockManual,
            TempUnlockScope = _state.TempUnlockScope,
            ItemCount = items.Count,
            AppliedCount = items.Count(i => i.Applied),
            Pending = LastReport.InUse.Concat(LastReport.Errors).Take(20).ToList(),
            LastReason = _state.LastReason,
            LastChange = _state.LastChange,
            SessionValid = sessionValid,
            LockedUntil = Auth.LockedUntil,
            NeedsSetup = Auth.NeedsSetup,
            Hotkey = _settings.Auth.Hotkey,
            ShowTray = _settings.Ui.ShowTrayIcon,
            Theme = _settings.Ui.Theme,
            Language = _settings.Ui.Language,
            IdleMinutes = _settings.IsOn(GuardSettings.FeatAuto) ? _settings.AutoProtect.IdleMinutes : 0,
            RequireHello = _settings.Auth.RequireWindowsHello,
        };
    }

    public List<LocalAccount> LocalAccounts()
    {
        var list = new List<LocalAccount>();
        try
        {
            using var pl = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList");
            foreach (var sid in pl?.GetSubKeyNames() ?? Array.Empty<string>())
            {
                if (!sid.StartsWith("S-1-5-21-") && !sid.StartsWith("S-1-12-1-")) continue; // 로컬·도메인·Microsoft/Entra 계정
                string name;
                try { name = new SecurityIdentifier(sid).Translate(typeof(NTAccount)).Value; }
                catch { using var k = pl!.OpenSubKey(sid); name = Path.GetFileName(k?.GetValue("ProfileImagePath") as string ?? sid); }
                list.Add(new LocalAccount { Name = name, Sid = sid });
            }
        }
        catch { }
        return list;
    }
}
