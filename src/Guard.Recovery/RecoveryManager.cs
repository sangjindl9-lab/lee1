using Guard.Core;
using Guard.Database;
using Guard.FileProtection;

namespace Guard.Recovery;

public sealed class BackupPackage
{
    public string Product { get; set; } = GuardInfo.ProductName;
    public string Version { get; set; } = GuardInfo.Version;
    public DateTime CreatedAt { get; set; } = DateTime.Now;
    public string Machine { get; set; } = Environment.MachineName;
    public GuardSettings Settings { get; set; } = new();
    public List<ProtectedItem> Items { get; set; } = new();
    public List<AclBackup> AclBackups { get; set; } = new();
}

/// <summary>
/// 복구 기능: 모든 보호 해제 + 원래 권한 복원 (프로그램 제거·비상 복구), 설정 백업·복원.
/// </summary>
public sealed class RecoveryManager
{
    readonly GuardStore _store;
    readonly AclProtector _acl;

    public RecoveryManager(GuardStore store, AclProtector acl) { _store = store; _acl = acl; }

    public sealed class RestoreReport
    {
        public int Restored { get; set; }
        public int Failed { get; set; }
        public List<string> Errors { get; set; } = new();
    }

    /// <summary>등록 항목 + DB/JSON 이중 백업에 남은 모든 경로의 권한을 원래대로 되돌린다.</summary>
    public RestoreReport RestoreAll(Action<string>? progress = null)
    {
        var rep = new RestoreReport();
        var done = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // 하위(범위 확장 파일)부터, 그다음 폴더·드라이브
        foreach (var item in _store.Items().OrderByDescending(i => i.ParentId.HasValue).ThenBy(i => i.Kind == ItemKind.Folder || i.Kind == ItemKind.Drive))
        {
            if (item.Kind == ItemKind.ExtensionScope) continue;
            progress?.Invoke(item.Path);
            var err = _acl.Unprotect(item);
            if (err == null) { rep.Restored++; item.Applied = false; item.LastError = null; _store.UpdateItem(item); done.Add(item.Path); }
            else { rep.Failed++; rep.Errors.Add($"{item.Path}: {err}"); }
        }

        // 등록 목록에 없는 고아 백업 (DB 손상·중단된 작업 대비)
        var orphans = _store.AllBackups().Concat(AclProtector.AllBackupFiles()).Where(b => !done.Contains(b.Path)).GroupBy(b => b.Path, StringComparer.OrdinalIgnoreCase).Select(g => g.First());
        foreach (var b in orphans)
        {
            progress?.Invoke(b.Path);
            try
            {
                if (b.IsDirectory ? !Directory.Exists(b.Path) : !File.Exists(b.Path)) { _store.DeleteBackup(b.Path); continue; }
                var tmp = new ProtectedItem { Path = b.Path, Kind = b.IsDirectory ? ItemKind.Folder : ItemKind.File };
                var err = _acl.Unprotect(tmp);
                if (err == null) rep.Restored++; else { rep.Failed++; rep.Errors.Add($"{b.Path}: {err}"); }
            }
            catch (Exception ex) { rep.Failed++; rep.Errors.Add($"{b.Path}: {ex.Message}"); }
        }

        foreach (var p in _acl.ParentsWithDeny()) _acl.RemoveParentDeny(p);
        return rep;
    }

    public BackupPackage Export() => new()
    {
        Settings = _store.LoadSettings(),
        Items = _store.Items(includeChildren: false),
        AclBackups = _store.AllBackups(),
    };

    public void ExportToFile(string path) => File.WriteAllText(path, Json.Serialize(Export()));

    /// <summary>백업 파일에서 설정·보호 목록 가져오기 (권한 백업은 덮어쓰지 않고 없는 것만 추가).</summary>
    public (int items, string? error) Import(BackupPackage pkg, bool replaceSettings)
    {
        if (pkg.Product != GuardInfo.ProductName) return (0, "이음 PC가드 백업 파일이 아닙니다.");
        int added = 0;
        _store.Db.InTransaction(() =>
        {
            if (replaceSettings) _store.SaveSettings(pkg.Settings);
            foreach (var it in pkg.Items)
            {
                if (_store.ItemByPath(it.Path, it.Kind) != null) continue;
                it.Id = 0; it.Applied = false; it.ParentId = null;
                _store.AddItem(it); added++;
            }
            // 권한 백업은 같은 PC에서 만든 경우에만 (다른 PC의 계정 SID는 의미 없음)
            if (string.Equals(pkg.Machine, Environment.MachineName, StringComparison.OrdinalIgnoreCase))
                foreach (var b in pkg.AclBackups) _store.SaveBackup(b);
        });
        return (added, null);
    }
}
