using System.Security.AccessControl;
using System.Security.Principal;
using Guard.Core;
using Guard.Database;

namespace Guard.FileProtection;

public sealed class ProtectOptions
{
    /// <summary>차단을 적용할 대상 SID (기본: Everyone). </summary>
    public List<string> TargetSids { get; set; } = new() { Sids.Everyone };
    public AccessPolicy Policy { get; set; } = AccessPolicy.BlockAll;
    /// <summary>상위 폴더에 "하위 삭제" 거부를 걸어 이름변경·이동·삭제까지 막는다.</summary>
    public bool StrongParent { get; set; }
    /// <summary>실패 접근 감사(SACL) 추가.</summary>
    public bool Audit { get; set; } = true;

    public static ProtectOptions From(GuardSettings s, AccessPolicy policy)
    {
        var o = new ProtectOptions { Policy = policy, StrongParent = s.IsOn(GuardSettings.FeatDelete), Audit = s.Audit.UseOsObjectAudit };
        if (!s.Accounts.AllUsers && s.Accounts.Sids.Count > 0)
        {
            o.TargetSids = s.Accounts.Sids.ToList();
            if (s.Accounts.AlwaysBlockNetwork) o.TargetSids.Add(Sids.Network);
        }
        return o;
    }
}

public static class Sids
{
    public const string Everyone = "S-1-1-0";
    public const string Network = "S-1-5-2";
    public const string OwnerRights = "S-1-3-4";
    public const string System = "S-1-5-18";
    public const string Administrators = "S-1-5-32-544";
}

/// <summary>
/// NTFS ACL 기반 보호 엔진.
/// - 원래 보안 설명자(SDDL)를 DB와 JSON 파일 두 곳에 백업
/// - 소유자를 SYSTEM 으로 바꾸고 대상 계정에 거부(Deny) ACE 추가 → 소유자 권한으로 ACL을 되돌리는 우회 차단
/// - 적용 직후 다시 읽어 검증, 실패 시 즉시 원상 복구(롤백)
/// - 파일 내용은 절대 건드리지 않음 (권한 정보만 변경)
/// </summary>
public sealed class AclProtector
{
    // FileSystemRights 비트
    const int ReadData = 0x1, WriteData = 0x2, AppendData = 0x4, ReadEA = 0x8, WriteEA = 0x10, Execute = 0x20, DeleteChild = 0x40,
              WriteAttributes = 0x100, Delete = 0x10000, ReadControl = 0x20000, WriteDac = 0x40000, WriteOwner = 0x80000;

    public const int FileBlockMask = ReadData | WriteData | AppendData | ReadEA | WriteEA | Execute | WriteAttributes | Delete | WriteDac | WriteOwner;
    public const int FileReadOnlyMask = WriteData | AppendData | WriteEA | WriteAttributes | Delete | WriteDac | WriteOwner;
    public const int ProgramMask = ReadData | Execute | WriteData | AppendData | Delete | WriteDac | WriteOwner;
    public const int DirBlockMask = ReadData | Execute | WriteData | AppendData | ReadEA | WriteEA | DeleteChild | WriteAttributes | Delete | WriteDac | WriteOwner;
    public const int DirReadOnlyMask = WriteData | AppendData | WriteEA | DeleteChild | WriteAttributes | Delete | WriteDac | WriteOwner;
    public const int ParentMask = DeleteChild;
    const int AuditMask = ReadData | WriteData | AppendData | Execute | Delete | WriteDac | WriteOwner;

    static readonly int[] OurMasks = { FileBlockMask, FileReadOnlyMask, ProgramMask, DirBlockMask, DirReadOnlyMask };

    readonly GuardStore _store;
    static bool _privilegesEnabled;
    public static List<string> MissingPrivileges { get; private set; } = new();

    public AclProtector(GuardStore store)
    {
        _store = store;
        EnsurePrivileges();
    }

    public static void EnsurePrivileges()
    {
        if (_privilegesEnabled || !OperatingSystem.IsWindows()) return;
        MissingPrivileges = Win32.EnablePrivileges("SeBackupPrivilege", "SeRestorePrivilege", "SeTakeOwnershipPrivilege", "SeSecurityPrivilege");
        _privilegesEnabled = true;
    }

    static int MaskFor(ItemKind kind, AccessPolicy policy, bool isDir) => kind switch
    {
        ItemKind.Program => ProgramMask,
        _ when isDir => policy == AccessPolicy.ReadOnly ? DirReadOnlyMask : DirBlockMask,
        _ => policy == AccessPolicy.ReadOnly ? FileReadOnlyMask : FileBlockMask,
    };

    /// <summary>등록 전 사전 점검 (충돌 검사).</summary>
    public static string? Precheck(string path, ItemKind kind)
    {
        var reject = SystemPathGuard.Reject(path, kind);
        if (reject != null) return reject;
        if (path.StartsWith(@"\\")) return "네트워크 경로는 이 PC에서 직접 보호할 수 없습니다. 공유 폴더가 있는 PC에 설치하세요. (이 PC의 공유 폴더로 들어오는 접근은 자동 차단됩니다)";
        bool isDir = kind is ItemKind.Folder or ItemKind.Drive or ItemKind.ExtensionScope;
        if (isDir ? !Directory.Exists(path) : !File.Exists(path)) return "대상이 존재하지 않습니다: " + path;
        var fs = SecurityIo.FileSystemName(path);
        if (fs != null && !fs.Equals("NTFS", StringComparison.OrdinalIgnoreCase) && !fs.Equals("ReFS", StringComparison.OrdinalIgnoreCase))
            return $"{fs} 파일 시스템은 권한(ACL)을 지원하지 않아 보호할 수 없습니다. NTFS 드라이브만 지원합니다. (USB는 'USB 보호' 기능 사용)";
        if (kind == ItemKind.Program && !path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return "실행 파일(.exe)만 등록할 수 있습니다.";
        return null;
    }

    /// <summary>현재 경로 확인 — 보호 중 이름이 바뀌었으면 파일 식별자로 추적.</summary>
    public string? Resolve(ProtectedItem item)
    {
        bool isDir = item.Kind is ItemKind.Folder or ItemKind.Drive;
        if (isDir ? Directory.Exists(item.Path) : File.Exists(item.Path)) return item.Path;
        if (item.FileId == null) return null;
        var found = SecurityIo.FindPathById(item.FileId, item.Path);
        if (found == null) return null;
        _store.RenameBackup(item.Path, found);
        item.Note = $"경로 추적: {item.Path} → {found}";
        item.Path = found;
        return found;
    }

    public string? Protect(ProtectedItem item, ProtectOptions opt)
    {
        var path = Resolve(item);
        if (path == null) return "대상을 찾을 수 없습니다: " + item.Path;
        bool isDir = item.Kind is ItemKind.Folder or ItemKind.Drive;
        string original;
        try { original = SecurityIo.ReadSddl(path); }
        catch (Exception ex) { return "권한 정보를 읽을 수 없습니다: " + ex.Message; }

        // 1) 원본 권한 백업 (최초 1회 — 이미 보호된 상태의 권한을 원본으로 덮어쓰지 않음)
        var backup = _store.GetBackup(path);
        if (backup == null && !HasOurAces(original, isDir))
        {
            backup = new AclBackup { Path = path, ItemId = item.Id, Sddl = original, IsDirectory = isDir, TakenAt = DateTime.Now };
            _store.SaveBackup(backup);
            WriteBackupFile(backup);
        }

        // 2) 새 보안 설명자 구성
        string target;
        try { target = BuildProtected(original, isDir, MaskFor(item.Kind, opt.Policy, isDir), opt.TargetSids); }
        catch (Exception ex) { return "권한 구성 실패: " + ex.Message; }

        // 3) 적용 + 검증, 실패 시 롤백
        try
        {
            SecurityIo.WriteSddl(path, target);
            if (isDir)
            {
                SecurityIo.PropagateDacl(path, target);
                ReinheritChildren(path, expectDeny: true);
            }
            var after = SecurityIo.ReadSddl(path);
            if (!HasOurAces(after, isDir)) throw new InvalidOperationException("적용 후 검증 실패 (거부 규칙이 확인되지 않음)");
        }
        catch (Exception ex)
        {
            try { SecurityIo.WriteSddl(path, backup?.Sddl ?? original); } catch { }
            return "보호 적용 실패 — 원래 권한으로 복구했습니다: " + ex.Message;
        }

        // 4) 실패 접근 감사 (선택)
        if (opt.Audit) TrySetAudit(path, isDir, true);

        // 5) 상위 폴더 이름변경·이동·삭제 강력 차단 (선택)
        if (opt.StrongParent && item.Kind is ItemKind.File or ItemKind.Program)
        {
            var parent = Path.GetDirectoryName(path);
            if (parent != null && SystemPathGuard.Reject(parent, ItemKind.Folder) == null) AddParentDeny(parent, opt.TargetSids);
        }
        return null;
    }

    public string? Unprotect(ProtectedItem item)
    {
        var path = Resolve(item);
        if (path == null)
        {
            // 파일이 이미 삭제됐거나 다른 볼륨으로 사라짐 — 백업 정리만
            _store.DeleteBackup(item.Path);
            return null;
        }
        bool isDir = item.Kind is ItemKind.Folder or ItemKind.Drive;
        TrySetAudit(path, isDir, false);
        var backup = _store.GetBackup(path) ?? ReadBackupFile(path);
        try
        {
            string restore;
            if (backup != null) restore = backup.Sddl;
            else
            {
                // 백업이 없으면 우리가 넣은 규칙만 제거하고 소유자를 Administrators 로 돌린다
                var cur = SecurityIo.ReadSddl(path);
                restore = StripOurAces(cur, isDir, Sids.Administrators);
            }
            SecurityIo.WriteSddl(path, restore);
            if (isDir)
            {
                SecurityIo.PropagateDacl(path, restore);
                ReinheritChildren(path, expectDeny: false);
            }
            var after = SecurityIo.ReadSddl(path);
            if (HasOurAces(after, isDir))
            {
                // 백업 자체에 우리 규칙이 섞여 있던 경우 대비: 규칙만 제거
                SecurityIo.WriteSddl(path, StripOurAces(after, isDir, null));
            }
            _store.DeleteBackup(path);
            DeleteBackupFile(path);
            return null;
        }
        catch (Exception ex) { return "보호 해제 실패: " + ex.Message; }
    }

    public bool IsApplied(ProtectedItem item)
    {
        try
        {
            var path = Resolve(item);
            if (path == null) return false;
            return HasOurAces(SecurityIo.ReadSddl(path), item.Kind is ItemKind.Folder or ItemKind.Drive);
        }
        catch { return false; }
    }

    // ---------- SDDL 조작 ----------

    static string BuildProtected(string sddl, bool isDir, int mask, List<string> sids)
    {
        var raw = new RawSecurityDescriptor(StripOurAces(sddl, isDir, null));
        var dacl = raw.DiscretionaryAcl ?? new RawAcl(GenericAcl.AclRevision, 1);
        raw.Owner = new SecurityIdentifier(Sids.System);
        var inherit = isDir ? AceFlags.ContainerInherit | AceFlags.ObjectInherit : AceFlags.None;
        // 거부 ACE 는 맨 앞 (명시적 거부가 허용보다 먼저 평가됨)
        foreach (var sid in sids.Distinct())
            dacl.InsertAce(0, new CommonAce(inherit, AceQualifier.AccessDenied, mask, new SecurityIdentifier(sid), false, null));
        if (isDir)
        {
            // 하위 항목 소유자(사용자)가 암묵적 권한(WRITE_DAC)으로 상속 거부를 풀지 못하게 OWNER RIGHTS 를 읽기 권한으로 제한
            int idx = CountExplicitDenies(dacl);
            dacl.InsertAce(idx, new CommonAce(AceFlags.ContainerInherit | AceFlags.ObjectInherit | AceFlags.InheritOnly, AceQualifier.AccessAllowed, ReadControl, new SecurityIdentifier(Sids.OwnerRights), false, null));
        }
        raw.DiscretionaryAcl = dacl;
        raw.SetFlags(raw.ControlFlags | ControlFlags.DiscretionaryAclPresent);
        return raw.GetSddlForm(AccessControlSections.Owner | AccessControlSections.Group | AccessControlSections.Access);
    }

    static int CountExplicitDenies(RawAcl acl)
    {
        int i = 0;
        while (i < acl.Count && acl[i] is CommonAce a && a.AceQualifier == AceQualifier.AccessDenied && (a.AceFlags & AceFlags.Inherited) == 0) i++;
        return i;
    }

    static bool IsOurAce(GenericAce ace, bool explicitOnly = true)
    {
        if (ace is not CommonAce c) return false;
        if (explicitOnly && (c.AceFlags & AceFlags.Inherited) != 0) return false;
        if (c.AceQualifier == AceQualifier.AccessDenied && OurMasks.Contains(c.AccessMask)) return true;
        if (c.AceQualifier == AceQualifier.AccessAllowed && c.SecurityIdentifier.Value == Sids.OwnerRights && c.AccessMask == ReadControl && (c.AceFlags & AceFlags.InheritOnly) != 0) return true;
        return false;
    }

    public static bool HasOurAces(string sddl, bool isDir)
    {
        var raw = new RawSecurityDescriptor(sddl);
        if (raw.DiscretionaryAcl == null) return false;
        foreach (GenericAce a in raw.DiscretionaryAcl) if (IsOurAce(a) && ((CommonAce)a).AceQualifier == AceQualifier.AccessDenied) return true;
        return false;
    }

    static bool HasInheritedDeny(string sddl)
    {
        var raw = new RawSecurityDescriptor(sddl);
        if (raw.DiscretionaryAcl == null) return false;
        foreach (GenericAce a in raw.DiscretionaryAcl)
            if (a is CommonAce c && (c.AceFlags & AceFlags.Inherited) != 0 && c.AceQualifier == AceQualifier.AccessDenied && OurMasks.Contains(c.AccessMask)) return true;
        return false;
    }

    static string StripOurAces(string sddl, bool isDir, string? newOwner)
    {
        var raw = new RawSecurityDescriptor(sddl);
        if (raw.DiscretionaryAcl != null)
            for (int i = raw.DiscretionaryAcl.Count - 1; i >= 0; i--)
                if (IsOurAce(raw.DiscretionaryAcl[i])) raw.DiscretionaryAcl.RemoveAce(i);
        if (newOwner != null) raw.Owner = new SecurityIdentifier(newOwner);
        return raw.GetSddlForm(AccessControlSections.Owner | AccessControlSections.Group | AccessControlSections.Access);
    }

    /// <summary>상속 재계산: 하위 항목의 명시적 ACE 만 남기고 DACL 을 다시 기록 → 시스템이 상위 폴더 기준으로 상속 ACE 를 재구성.</summary>
    static void ReinheritChildren(string dir, bool expectDeny)
    {
        var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint, ReturnSpecialDirectories = false };
        IEnumerable<string> entries;
        try { entries = Directory.EnumerateFileSystemEntries(dir, "*", opts); } catch { return; }
        foreach (var child in entries)
        {
            try
            {
                var sddl = SecurityIo.ReadSddl(child);
                bool has = HasInheritedDeny(sddl);
                if (has == expectDeny) continue;
                var raw = new RawSecurityDescriptor(sddl);
                if ((raw.ControlFlags & ControlFlags.DiscretionaryAclProtected) != 0) continue; // 상속 차단된 항목은 원래 상태 유지
                if (raw.DiscretionaryAcl != null)
                    for (int i = raw.DiscretionaryAcl.Count - 1; i >= 0; i--)
                        if ((raw.DiscretionaryAcl[i].AceFlags & AceFlags.Inherited) != 0) raw.DiscretionaryAcl.RemoveAce(i);
                SecurityIo.WriteSddl(child, raw.GetSddlForm(AccessControlSections.Access), includeOwner: false);
            }
            catch { /* 개별 항목 실패는 무시하고 계속 */ }
        }
    }

    void AddParentDeny(string parent, List<string> sids)
    {
        try
        {
            var cur = SecurityIo.ReadSddl(parent);
            var raw = new RawSecurityDescriptor(cur);
            var dacl = raw.DiscretionaryAcl ?? new RawAcl(GenericAcl.AclRevision, 1);
            foreach (var sid in sids.Distinct())
            {
                bool exists = dacl.Cast<GenericAce>().Any(a => a is CommonAce c && c.AceQualifier == AceQualifier.AccessDenied && c.AccessMask == ParentMask && c.SecurityIdentifier.Value == sid && (c.AceFlags & AceFlags.Inherited) == 0);
                if (!exists) dacl.InsertAce(0, new CommonAce(AceFlags.None, AceQualifier.AccessDenied, ParentMask, new SecurityIdentifier(sid), false, null));
            }
            raw.DiscretionaryAcl = dacl;
            SecurityIo.WriteSddl(parent, raw.GetSddlForm(AccessControlSections.Access), includeOwner: false);
            _store.SetValue("parent:" + parent.ToLowerInvariant(), "1");
        }
        catch { }
    }

    /// <summary>상위 폴더 강력 차단 해제 (해당 폴더에 더 이상 보호 파일이 없을 때 서비스가 호출).</summary>
    public void RemoveParentDeny(string parent)
    {
        try
        {
            if (!Directory.Exists(parent)) return;
            var raw = new RawSecurityDescriptor(SecurityIo.ReadSddl(parent));
            if (raw.DiscretionaryAcl == null) return;
            bool changed = false;
            for (int i = raw.DiscretionaryAcl.Count - 1; i >= 0; i--)
                if (raw.DiscretionaryAcl[i] is CommonAce c && c.AceQualifier == AceQualifier.AccessDenied && c.AccessMask == ParentMask && (c.AceFlags & AceFlags.Inherited) == 0)
                { raw.DiscretionaryAcl.RemoveAce(i); changed = true; }
            if (changed) SecurityIo.WriteSddl(parent, raw.GetSddlForm(AccessControlSections.Access), includeOwner: false);
            _store.SetValue("parent:" + parent.ToLowerInvariant(), "0");
        }
        catch { }
    }

    public List<string> ParentsWithDeny() =>
        _store.Db.Query("SELECT key FROM kv WHERE key LIKE 'parent:%' AND value='1'").Select(r => r.S("key")!.Substring(7)).ToList();

    static void TrySetAudit(string path, bool isDir, bool add)
    {
        try
        {
            var raw = new RawSecurityDescriptor(SecurityIo.ReadSddl(path, includeSacl: true));
            var sacl = raw.SystemAcl ?? new RawAcl(GenericAcl.AclRevision, 1);
            for (int i = sacl.Count - 1; i >= 0; i--)
                if (sacl[i] is CommonAce c && c.AceQualifier == AceQualifier.SystemAudit && c.AccessMask == AuditMask && c.SecurityIdentifier.Value == Sids.Everyone && (c.AceFlags & AceFlags.Inherited) == 0)
                    sacl.RemoveAce(i);
            if (add)
            {
                var flags = AceFlags.FailedAccess | (isDir ? AceFlags.ContainerInherit | AceFlags.ObjectInherit : AceFlags.None);
                sacl.InsertAce(0, new CommonAce(flags, AceQualifier.SystemAudit, AuditMask, new SecurityIdentifier(Sids.Everyone), false, null));
            }
            raw.SystemAcl = sacl;
            raw.SetFlags(raw.ControlFlags | ControlFlags.SystemAclPresent);
            SecurityIo.WriteSacl(path, raw.GetSddlForm(AccessControlSections.Audit));
        }
        catch { /* 감사 설정 실패는 보호 자체에 영향 없음 */ }
    }

    // ---------- JSON 백업 파일 (DB 손상 대비 이중 백업) ----------
    static string BackupFile(string path)
    {
        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(path.ToLowerInvariant())))[..32];
        return Path.Combine(GuardPaths.AclBackupDir, hash + ".json");
    }
    static void WriteBackupFile(AclBackup b) { try { Directory.CreateDirectory(GuardPaths.AclBackupDir); File.WriteAllText(BackupFile(b.Path), Json.Serialize(b)); } catch { } }
    static AclBackup? ReadBackupFile(string path) { try { var f = BackupFile(path); return File.Exists(f) ? Json.Deserialize<AclBackup>(File.ReadAllText(f)) : null; } catch { return null; } }
    static void DeleteBackupFile(string path) { try { File.Delete(BackupFile(path)); } catch { } }

    public static List<AclBackup> AllBackupFiles()
    {
        var list = new List<AclBackup>();
        if (!Directory.Exists(GuardPaths.AclBackupDir)) return list;
        foreach (var f in Directory.GetFiles(GuardPaths.AclBackupDir, "*.json"))
            try { if (Json.Deserialize<AclBackup>(File.ReadAllText(f)) is { } b) list.Add(b); } catch { }
        return list;
    }

    /// <summary>파일 무결성 해시 (보호 중에도 백업 의미 체계로 읽음).</summary>
    public static string? Sha256(string path)
    {
        try { using var s = SecurityIo.OpenBackupRead(path); return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s)).ToLowerInvariant(); }
        catch
        {
            try { using var s = File.OpenRead(path); return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(s)).ToLowerInvariant(); }
            catch { return null; }
        }
    }
}
