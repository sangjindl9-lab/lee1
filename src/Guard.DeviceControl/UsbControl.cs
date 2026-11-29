using System.Runtime.InteropServices;
using System.Text;
using Guard.Audit;
using Guard.Core;
using Microsoft.Win32;

namespace Guard.DeviceControl;

/// <summary>
/// 이동식 저장장치 접근 정책 — Windows 공식 그룹 정책 레지스트리(RemovableStorageDevices) 사용.
/// 키보드·마우스 등 입력장치는 저장장치 클래스가 아니므로 영향을 받지 않는다.
/// </summary>
public static class UsbPolicy
{
    const string Root = @"SOFTWARE\Policies\Microsoft\Windows\RemovableStorageDevices";
    // 이동식 디스크, WPD(휴대폰·카메라 MTP) 2종, CD/DVD
    static readonly string[] Classes =
    {
        "{53f5630d-b6bf-11d0-94f2-00a0c91efb8b}", "{6AC27878-A6FA-4155-BA85-F98F491D4F33}", "{F33FDC04-D1AC-4E8E-9A30-19BBD4B108AE}",
    };

    public static void Apply(UsbMode mode)
    {
        foreach (var c in Classes)
        {
            using var k = Registry.LocalMachine.CreateSubKey(Root + "\\" + c, true);
            if (mode == UsbMode.Allow) { k.DeleteValue("Deny_Read", false); k.DeleteValue("Deny_Write", false); }
            else
            {
                k.SetValue("Deny_Write", 1, RegistryValueKind.DWord);
                if (mode == UsbMode.Block) k.SetValue("Deny_Read", 1, RegistryValueKind.DWord); else k.DeleteValue("Deny_Read", false);
            }
        }
    }

    public static UsbMode Current()
    {
        using var k = Registry.LocalMachine.OpenSubKey(Root + "\\" + Classes[0]);
        if (k == null) return UsbMode.Allow;
        bool r = k.GetValue("Deny_Read") is int a && a == 1, w = k.GetValue("Deny_Write") is int b && b == 1;
        return r ? UsbMode.Block : w ? UsbMode.ReadOnly : UsbMode.Allow;
    }
}

/// <summary>USB 저장장치 연결·분리 감지 및 기록 (3초 주기 볼륨 확인).</summary>
public sealed class DeviceMonitor
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern bool GetVolumeInformationW(string root, StringBuilder name, int nameLen, out uint serial, out uint maxComp, out uint flags, StringBuilder fs, int fsLen);

    public sealed record VolumeInfo(string Root, string Label, string Serial, string FileSystem, long SizeBytes, DriveType Type);

    readonly AuditLog _audit;
    Dictionary<string, VolumeInfo> _known = new();
    public event Action<VolumeInfo, bool>? Changed; // bool = 연결됨

    public DeviceMonitor(AuditLog audit) { _audit = audit; _known = Snapshot(); }

    public static Dictionary<string, VolumeInfo> Snapshot()
    {
        var d = new Dictionary<string, VolumeInfo>(StringComparer.OrdinalIgnoreCase);
        foreach (var di in DriveInfo.GetDrives())
        {
            if (di.DriveType != DriveType.Removable && !(di.DriveType == DriveType.Fixed && !IsSystemDrive(di.Name) && IsLikelyExternal(di.Name))) continue;
            var name = new StringBuilder(261); var fs = new StringBuilder(261);
            string serial = GetVolumeInformationW(di.Name, name, 261, out var s, out _, out _, fs, 261) ? s.ToString("X8") : "";
            long size = 0; try { if (di.IsReady) size = di.TotalSize; } catch { }
            d[di.Name] = new VolumeInfo(di.Name, name.ToString(), serial, fs.ToString(), size, di.DriveType);
        }
        return d;
    }

    static bool IsSystemDrive(string root) => root.StartsWith(Path.GetPathRoot(Environment.SystemDirectory) ?? "C:", StringComparison.OrdinalIgnoreCase);

    /// <summary>USB 버스로 연결된 고정 디스크(외장하드) 판별 — IOCTL_STORAGE_QUERY_PROPERTY.</summary>
    public static bool IsLikelyExternal(string root) => BusType(root) == 7; // BusTypeUsb

    [StructLayout(LayoutKind.Sequential)] struct STORAGE_PROPERTY_QUERY { public int PropertyId; public int QueryType; public byte Additional; }
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string n, uint a, uint s, IntPtr sa, uint d, uint f, IntPtr t);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(Microsoft.Win32.SafeHandles.SafeFileHandle h, uint code, ref STORAGE_PROPERTY_QUERY inBuf, int inSize, byte[] outBuf, int outSize, out int ret, IntPtr ov);

    public static int BusType(string root)
    {
        try
        {
            using var h = CreateFileW(@"\\.\" + root.TrimEnd('\\'), 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
            if (h.IsInvalid) return -1;
            var q = new STORAGE_PROPERTY_QUERY();
            var buf = new byte[1024];
            if (!DeviceIoControl(h, 0x2D1400, ref q, Marshal.SizeOf<STORAGE_PROPERTY_QUERY>(), buf, buf.Length, out _, IntPtr.Zero)) return -1;
            return BitConverter.ToInt32(buf, 28); // STORAGE_DEVICE_DESCRIPTOR.BusType
        }
        catch { return -1; }
    }

    public void Poll(bool logEnabled, DeviceSettings settings)
    {
        var now = Snapshot();
        foreach (var (k, v) in now)
            if (!_known.ContainsKey(k))
            {
                bool allowed = settings.Allowed.Any(a => a.VolumeSerial.Equals(v.Serial, StringComparison.OrdinalIgnoreCase));
                if (logEnabled) _audit.Write(new AuditEntry { Type = "device", Path = v.Root, Result = allowed ? "허용" : settings.Mode == UsbMode.Allow ? "허용" : settings.Mode == UsbMode.ReadOnly ? "읽기전용" : "차단",
                    Detail = $"{(v.Type == DriveType.Fixed ? "외장하드" : "USB 저장장치")} 연결: {v.Label} [{v.FileSystem}] 일련번호 {v.Serial}, {v.SizeBytes / 1_000_000_000.0:0.#} GB{(allowed ? " (허용 장치)" : "")}" });
                Changed?.Invoke(v, true);
            }
        foreach (var (k, v) in _known)
            if (!now.ContainsKey(k))
            {
                if (logEnabled) _audit.Write(new AuditEntry { Type = "device", Path = v.Root, Result = "정보", Detail = $"저장장치 분리: {v.Label} 일련번호 {v.Serial}" });
                Changed?.Invoke(v, false);
            }
        _known = now;
    }

    public IReadOnlyCollection<VolumeInfo> Connected => _known.Values;
}
