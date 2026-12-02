using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json.Nodes;
using Guard.Audit;
using Guard.Authentication;
using Guard.Core;
using Guard.DeviceControl;
using Guard.Encryption;
using Guard.ExcelProtection;
using Guard.FileProtection;
using Guard.Recovery;

namespace Guard.Service;

/// <summary>
/// 관리자 UI ↔ 서비스 통신 (접근 권한이 제한된 Named Pipe).
/// - 원격(NETWORK) 접속 거부, 로컬 로그인 사용자만 연결
/// - 설치 환경에서는 같은 폴더의 EumPcGuard.exe 만 허용 (클라이언트 이미지 경로 검증)
/// - 보호 해제·설정 변경 등은 세션 토큰(관리자 인증) + 같은 Windows 세션에서만 허용
/// </summary>
public sealed class PipeServer
{
    readonly GuardEngine _e;
    public static bool StrictClient { get; set; } = true;

    public PipeServer(GuardEngine engine) { _e = engine; }

    public void Start(CancellationToken ct)
    {
        for (int i = 0; i < 4; i++) _ = Task.Run(() => AcceptLoop(ct));
    }

    static PipeSecurity Security()
    {
        var ps = new PipeSecurity();
        ps.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        ps.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        ps.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        ps.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        return ps;
    }

    async Task AcceptLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            NamedPipeServerStream? pipe = null;
            try
            {
                pipe = OperatingSystem.IsWindows()
                    ? NamedPipeServerStreamAcl.Create(GuardInfo.PipeName, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, Security())
                    : new NamedPipeServerStream(GuardInfo.PipeName, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                await pipe.WaitForConnectionAsync(ct);
                var p = pipe; pipe = null;
                _ = Task.Run(() => Serve(p, ct));
            }
            catch (OperationCanceledException) { pipe?.Dispose(); break; }
            catch (Exception ex) { Log.Error("파이프 대기 오류", ex); pipe?.Dispose(); await Task.Delay(1000, ct).ContinueWith(_ => { }); }
        }
    }

    sealed class Caller
    {
        public int Pid; public int SessionId; public string? User; public string? Image;
    }

    async Task Serve(NamedPipeServerStream pipe, CancellationToken ct)
    {
        using (pipe)
        {
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromMinutes(10));
                var caller = Identify(pipe);
                var raw = await IpcFraming.ReadAsync(pipe, timeout.Token);
                if (raw == null) return;
                IpcResponse resp;
                if (StrictClient && OperatingSystem.IsWindows() && !IsTrustedClient(caller)) resp = IpcResponse.Fail("허용되지 않은 프로그램의 요청입니다.");
                else
                {
                    var req = Json.Deserialize<IpcRequest>(raw) ?? new IpcRequest();
                    try { resp = await Handle(req, caller); }
                    catch (Exception ex) { Log.Error("요청 처리 오류: " + req.Cmd, ex); resp = IpcResponse.Fail(ex.Message); }
                }
                await IpcFraming.WriteAsync(pipe, Json.Serialize(resp), timeout.Token);
            }
            catch (Exception ex) when (ex is IOException or OperationCanceledException) { }
            catch (Exception ex) { Log.Error("파이프 처리 오류", ex); }
        }
    }

    static Caller Identify(NamedPipeServerStream pipe)
    {
        var c = new Caller();
        if (!OperatingSystem.IsWindows()) return c;
        c.Pid = WinSession.ClientPid(pipe.SafePipeHandle.DangerousGetHandle());
        c.SessionId = c.Pid > 0 ? WinSession.SessionOf(c.Pid) : -1;
        c.Image = c.Pid > 0 ? WinSession.ImagePath(c.Pid) : null;
        try { pipe.RunAsClient(() => { c.User = WindowsIdentity.GetCurrent(TokenAccessLevels.Query).Name; }); } catch { }
        return c;
    }

    static bool IsTrustedClient(Caller c)
    {
        if (c.Image == null) return false;
        var expected = Path.Combine(AppContext.BaseDirectory, "EumPcGuard.exe");
        return string.Equals(Path.GetFullPath(c.Image), Path.GetFullPath(expected), StringComparison.OrdinalIgnoreCase);
    }

    async Task<IpcResponse> Handle(IpcRequest req, Caller caller)
    {
        var a = req.Args;
        var session = _e.Auth.Validate(req.Token, caller.SessionId);

        // ---- 인증 없이 가능한 요청 (보호를 "강화"하는 방향만) ----
        switch (req.Cmd)
        {
            case "status": return IpcResponse.Success(_e.Status(session != null));
            case "activate":
                _e.Auth.Logout(req.Token);
                _e.Activate(a.Str("reason") ?? "관리자 단축키·수동 보호", log: true);
                return IpcResponse.Success();
            case "heartbeat": _e.OnHeartbeat(a.Int("idleSeconds")); return IpcResponse.Success(_e.Status(session != null));
            case "login":
            {
                var r = _e.Auth.Login(a.Str("user") ?? "", a.Str("password") ?? "", caller.SessionId);
                if (r.Ok) _e.Audit.Write(new AuditEntry { Type = "auth", User = caller.User, Result = "정보", Detail = $"관리자 화면 접속 ({a.Str("user")})" });
                return r.Ok ? IpcResponse.Success(r) : new IpcResponse { Ok = false, Error = r.Error, Data = JsonNodeOf(r) };
            }
            case "setup":
            {
                // 관리자 계정이 하나도 없을 때만 허용 (이미 설정된 PC에서는 AuthService 가 거부)
                var r = _e.Auth.Setup(a.Str("user") ?? "", a.Str("password") ?? "", caller.SessionId);
                if (r.Ok) _e.Audit.Write(new AuditEntry { Type = "auth", User = caller.User, Result = "정보", Detail = $"최초 관리자 계정 설정 ({a.Str("user")})" });
                return r.Ok ? IpcResponse.Success(r) : new IpcResponse { Ok = false, Error = r.Error, Data = JsonNodeOf(r) };
            }
            case "recover":
            {
                var err = _e.Auth.RecoverWithKey(a.Str("key") ?? "", a.Str("newPassword") ?? "");
                return err == null ? IpcResponse.Success() : IpcResponse.Fail(err);
            }
            case "logout": _e.Auth.Logout(req.Token); return IpcResponse.Success();
        }

        if (session == null) return IpcResponse.Fail("AUTH_REQUIRED");
        var user = session.UserName;

        switch (req.Cmd)
        {
            case "deactivate": _e.Deactivate(user); return IpcResponse.Success();
            case "tempUnlock":
                _e.TempUnlock(a.Int("minutes"), a.Obj<List<string>>("scope") ?? new List<string> { "all" }, user);
                return IpcResponse.Success();
            case "endTempUnlock": _e.Activate("관리자 수동 재활성화"); return IpcResponse.Success();
            case "apply": return IpcResponse.Success(await _e.ApplyAsync("관리자 즉시 적용"));
            case "report": return IpcResponse.Success(_e.LastReport);

            case "getSettings": return IpcResponse.Success(_e.Settings);
            case "saveSettings":
            {
                var s = a.Obj<GuardSettings>("settings");
                if (s == null) return IpcResponse.Fail("설정 형식 오류");
                if (s.Auth.MaxFailures is < 3 or > 20) return IpcResponse.Fail("인증 실패 제한은 3~20회로 설정하세요.");
                if (s.Auth.LockoutMinutes is < 1 or > 1440) return IpcResponse.Fail("잠금 시간은 1~1440분으로 설정하세요.");
                if (s.Auth.SessionMinutes is < 1 or > 240) return IpcResponse.Fail("세션 만료는 1~240분으로 설정하세요.");
                _e.UpdateSettings(s, user);
                return IpcResponse.Success();
            }

            case "items":
            {
                var all = _e.Store.Items();
                var top = all.Where(i => i.ParentId == null).Select(i => new
                {
                    item = i,
                    children = all.Count(c => c.ParentId == i.Id),
                    appliedChildren = all.Count(c => c.ParentId == i.Id && c.Applied),
                    errorChildren = all.Count(c => c.ParentId == i.Id && c.LastError != null),
                }).ToList();
                return IpcResponse.Success(top);
            }
            case "children": return IpcResponse.Success(_e.Store.Children(a.Long("id")));
            case "addItems":
                return IpcResponse.Success(_e.AddItems(a.Obj<List<string>>("paths") ?? new(), a.Obj<ItemKind>("kind"), a.Str("category"), a.Obj<AccessPolicy>("policy"), user));
            case "removeItem":
            {
                var err = _e.RemoveItem(a.Long("id"), user);
                return err == null ? IpcResponse.Success() : IpcResponse.Fail(err);
            }
            case "setPolicy":
            {
                var it = _e.Store.Item(a.Long("id"));
                if (it == null) return IpcResponse.Fail("항목 없음");
                var pol = a.Obj<AccessPolicy>("policy");
                var targets = new List<ProtectedItem> { it };
                targets.AddRange(_e.Store.Children(it.Id));
                foreach (var t in targets)
                {
                    if (t.Applied) { _e.Acl.Unprotect(t); t.Applied = false; }
                    t.Policy = pol; _e.Store.UpdateItem(t);
                }
                _ = _e.ApplyAsync("접근 정책 변경");
                return IpcResponse.Success();
            }
            case "rescan":
            {
                var it = _e.Store.Item(a.Long("id"));
                if (it == null || it.Kind != ItemKind.ExtensionScope) return IpcResponse.Fail("확장자 범위 항목이 아닙니다.");
                var exts = _e.Settings.Extensions.TryGetValue(it.Category, out var e) ? e : new();
                int n = 0;
                foreach (var f in PolicyEval.ExpandScope(it.Path, exts))
                    if (_e.Store.ItemByPath(f, ItemKind.File) == null)
                    {
                        _e.Store.AddItem(new ProtectedItem { Path = f, Kind = ItemKind.File, Category = it.Category, Policy = it.Policy, ParentId = it.Id, FileId = SecurityIo.GetFileId(f), Sha256 = AclProtector.Sha256(f) });
                        n++;
                    }
                _ = _e.ApplyAsync("범위 다시 검색");
                return IpcResponse.Success(n);
            }
            case "inUse":
            {
                var files = _e.Store.Items().Where(i => i.Kind == ItemKind.File && i.Category == (a.Str("category") ?? i.Category)).Select(i => i.Path).Where(File.Exists).ToList();
                var map = OperatingSystem.IsWindows() ? RestartManager.WhoHas(files) : new();
                return IpcResponse.Success(map.Select(kv => new InUseFile { Path = kv.Key, Processes = kv.Value }).ToList());
            }
            case "exposure":
            {
                var paths = _e.Store.Items().Where(i => i.Category == Categories.Excel && i.Kind == ItemKind.File).Select(i => i.Path).ToList();
                var res = ExposureScanner.Scan(paths);
                var apps = ExcelLocator.RunningSpreadsheetApps();
                res.Insert(0, new CheckResult { Name = "실행 중인 스프레드시트 프로그램", Level = apps.Count > 0 ? "warn" : "ok", Detail = apps.Count > 0 ? string.Join(", ", apps) : "없음" });
                return IpcResponse.Success(res);
            }
            case "excelExe": return IpcResponse.Success(ExcelLocator.FindExcelExe());
            case "autoRegisterExcel": return IpcResponse.Success(_e.AutoRegisterExcel(user));

            case "changePassword":
            {
                var err = _e.Auth.ChangePassword(session, a.Str("current") ?? "", a.Str("newUser") ?? session.UserName, a.Str("newPassword") ?? "");
                if (err == null)
                {
                    var s = _e.Settings.Clone(); s.Auth.AdminUserName = a.Str("newUser") ?? s.Auth.AdminUserName; _e.UpdateSettings(s, user);
                }
                return err == null ? IpcResponse.Success() : IpcResponse.Fail(err);
            }
            case "regenRecovery":
            {
                var (key, err) = _e.Auth.RegenerateRecoveryKey(session);
                return err == null ? IpcResponse.Success(key) : IpcResponse.Fail(err);
            }

            case "audit": return IpcResponse.Success(_e.Audit.Query(a.Obj<AuditQuery>("query") ?? new AuditQuery()));
            case "auditNote":
                _e.Audit.Write(new AuditEntry { Type = "system", User = user, Result = "정보", Detail = a.Str("detail") });
                return IpcResponse.Success();

            case "vaultList": return IpcResponse.Success(_e.Store.VaultEntries());
            case "vaultAdd": return VaultAdd(session, a, user);
            case "vaultExtract": return VaultExtract(session, a, user);
            case "vaultDelete":
            {
                var id = a.Str("id") ?? "";
                var v = _e.Store.Vault(id);
                if (v == null) return IpcResponse.Fail("항목 없음");
                File.Delete(Path.Combine(GuardPaths.VaultDir, id + ".eumv"));
                _e.Store.DeleteVault(id);
                _e.Audit.Write(new AuditEntry { Type = "vault", User = user, Path = v.OriginalPath, Result = "정보", Detail = "암호화 저장소 항목 삭제" });
                return IpcResponse.Success();
            }

            case "backupExport":
            {
                var path = a.Str("path") ?? "";
                _e.Recovery.ExportToFile(path);
                return IpcResponse.Success();
            }
            case "backupImport":
            {
                var pkg = Json.Deserialize<BackupPackage>(File.ReadAllText(a.Str("path") ?? ""));
                if (pkg == null) return IpcResponse.Fail("백업 파일을 읽을 수 없습니다.");
                var (n, err) = _e.Recovery.Import(pkg, a.Bool("replaceSettings"));
                if (err != null) return IpcResponse.Fail(err);
                _e.UpdateSettings(_e.Store.LoadSettings(), user);
                return IpcResponse.Success(n);
            }
            case "restoreAll":
            {
                _e.Deactivate(user);
                var rep = _e.Recovery.RestoreAll();
                _e.Audit.Write(new AuditEntry { Type = "system", User = user, Result = rep.Failed == 0 ? "성공" : "경고", Detail = $"전체 권한 원상 복구: 복원 {rep.Restored}, 실패 {rep.Failed}" });
                return IpcResponse.Success(rep);
            }

            case "systemCheck": return IpcResponse.Success(SystemChecks.Run(_e));
            case "accounts": return IpcResponse.Success(_e.LocalAccounts());
            case "devices":
                return IpcResponse.Success(new { connected = _e.Devices.Connected, mode = OperatingSystem.IsWindows() ? UsbPolicy.Current() : UsbMode.Allow });
        }
        return IpcResponse.Fail("알 수 없는 명령: " + req.Cmd);
    }

    IpcResponse VaultAdd(AuthSession session, JsonObject? a, string user)
    {
        if (session.MasterKey == null) return IpcResponse.Fail("암호화 키가 없습니다. 다시 로그인하세요.");
        var src = a.Str("path") ?? "";
        if (!File.Exists(src)) return IpcResponse.Fail("파일이 없습니다.");
        var reg = _e.Store.Items().FirstOrDefault(i => i.Applied && i.Path.Equals(src, StringComparison.OrdinalIgnoreCase));
        if (reg != null) return IpcResponse.Fail("보호 적용 중인 파일입니다. 먼저 보호를 임시 해제하거나 목록에서 빼 주세요.");
        var id = Guid.NewGuid().ToString("N");
        var dest = Path.Combine(GuardPaths.VaultDir, id + ".eumv");
        string hashIn;
        using (var fs = File.OpenRead(src)) hashIn = Hashing.Sha256File(fs);
        var hashEnc = VaultCipher.EncryptFile(src, dest, session.MasterKey);
        // 검증: 임시로 복호화해 해시 비교
        var check = Path.Combine(GuardPaths.VaultDir, id + ".verify");
        string hashOut;
        try { hashOut = VaultCipher.DecryptFile(dest, check, session.MasterKey); }
        finally { try { File.Delete(check); } catch { } }
        if (hashIn != hashEnc || hashIn != hashOut) { File.Delete(dest); return IpcResponse.Fail("암호화 검증 실패 — 원본은 그대로 두었습니다."); }
        var entry = new VaultEntry { Id = id, OriginalPath = src, FileName = Path.GetFileName(src), Size = new FileInfo(src).Length, Sha256 = hashIn, StoredAt = DateTime.Now };
        _e.Store.AddVault(entry);
        string note = "원본 유지";
        if (a.Bool("removeOriginal"))
        {
            try { File.Delete(src); note = "검증 후 원본 삭제(사용자 선택)"; }
            catch (Exception ex) { note = "원본 삭제 실패: " + ex.Message; }
        }
        _e.Audit.Write(new AuditEntry { Type = "vault", User = user, Path = src, Extension = Path.GetExtension(src), Result = "성공", Detail = "암호화 저장소에 보관 — " + note });
        return IpcResponse.Success(entry);
    }

    IpcResponse VaultExtract(AuthSession session, JsonObject? a, string user)
    {
        if (session.MasterKey == null) return IpcResponse.Fail("암호화 키가 없습니다. 다시 로그인하세요.");
        var v = _e.Store.Vault(a.Str("id") ?? "");
        if (v == null) return IpcResponse.Fail("항목 없음");
        var dir = a.Str("destDir") ?? Path.GetDirectoryName(v.OriginalPath)!;
        var dest = Path.Combine(dir, v.FileName);
        if (File.Exists(dest)) dest = Path.Combine(dir, Path.GetFileNameWithoutExtension(v.FileName) + $" (복원 {DateTime.Now:yyyyMMdd-HHmmss})" + Path.GetExtension(v.FileName));
        var hash = VaultCipher.DecryptFile(Path.Combine(GuardPaths.VaultDir, v.Id + ".eumv"), dest, session.MasterKey);
        if (hash != v.Sha256) { File.Delete(dest); return IpcResponse.Fail("무결성 검증 실패 (SHA-256 불일치) — 복원 파일을 삭제했습니다."); }
        _e.Audit.Write(new AuditEntry { Type = "vault", User = user, Path = dest, Result = "성공", Detail = "암호화 저장소에서 꺼냄 (SHA-256 일치)" });
        return IpcResponse.Success(dest);
    }

    static JsonNode? JsonNodeOf(object o) => System.Text.Json.JsonSerializer.SerializeToNode(o, Json.Options);
}
