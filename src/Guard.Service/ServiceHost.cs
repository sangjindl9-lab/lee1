using System.Runtime.InteropServices;
using System.Text;

namespace Guard.Service;

/// <summary>
/// Win32 서비스 호스트 (System.ServiceProcess 패키지 없이 직접 구현).
/// 세션 변경(로그인·로그오프·잠금)과 전원 이벤트(절전·복귀)를 받기 위해 HandlerEx 를 사용한다.
/// </summary>
public static class ServiceHost
{
    delegate void ServiceMainProc(int argc, IntPtr argv);
    delegate int HandlerEx(int control, int eventType, IntPtr eventData, IntPtr context);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SERVICE_TABLE_ENTRY { public string? Name; public ServiceMainProc? Proc; }

    [StructLayout(LayoutKind.Sequential)]
    struct SERVICE_STATUS { public int Type, State, Accepted, Win32Exit, SvcExit, CheckPoint, WaitHint; }

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool StartServiceCtrlDispatcherW([In] SERVICE_TABLE_ENTRY[] table);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr RegisterServiceCtrlHandlerExW(string name, HandlerEx handler, IntPtr ctx);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool SetServiceStatus(IntPtr h, ref SERVICE_STATUS s);

    const int OWN_PROCESS = 0x10, STOPPED = 1, START_PENDING = 2, STOP_PENDING = 3, RUNNING = 4;
    const int ACCEPT_STOP = 1, ACCEPT_SHUTDOWN = 4, ACCEPT_POWER = 0x40, ACCEPT_SESSION = 0x80;
    const int CTRL_STOP = 1, CTRL_INTERROGATE = 4, CTRL_SHUTDOWN = 5, CTRL_POWER = 0x0D, CTRL_SESSION = 0x0E;

    static IntPtr _handle;
    static SERVICE_STATUS _status;
    static ServiceMainProc? _main;
    static HandlerEx? _handler;
    static GuardEngine? _engine;
    static readonly ManualResetEventSlim _stopped = new(false);
    static string _name = "";

    public static bool Run(string name, Func<GuardEngine> factory)
    {
        _name = name;
        _main = (argc, argv) =>
        {
            _handler = Handler;
            _handle = RegisterServiceCtrlHandlerExW(_name, _handler, IntPtr.Zero);
            Set(START_PENDING, 30000);
            try
            {
                _engine = factory();
                _engine.Start();
                Set(RUNNING);
            }
            catch (Exception ex)
            {
                Log.Error("서비스 시작 실패", ex);
                _status.Win32Exit = 1064;
                Set(STOPPED);
                return;
            }
            _stopped.Wait();
            Set(STOPPED);
        };
        var table = new[] { new SERVICE_TABLE_ENTRY { Name = name, Proc = _main }, new SERVICE_TABLE_ENTRY() };
        return StartServiceCtrlDispatcherW(table);
    }

    static void Set(int state, int waitHint = 0)
    {
        _status.Type = OWN_PROCESS;
        _status.State = state;
        _status.Accepted = state == RUNNING ? ACCEPT_STOP | ACCEPT_SHUTDOWN | ACCEPT_POWER | ACCEPT_SESSION : 0;
        _status.WaitHint = waitHint;
        _status.CheckPoint = state is START_PENDING or STOP_PENDING ? _status.CheckPoint + 1 : 0;
        SetServiceStatus(_handle, ref _status);
    }

    static int Handler(int control, int eventType, IntPtr eventData, IntPtr ctx)
    {
        try
        {
            switch (control)
            {
                case CTRL_STOP:
                case CTRL_SHUTDOWN:
                    Set(STOP_PENDING, 20000);
                    Task.Run(() =>
                    {
                        try { _engine?.Stop(control == CTRL_SHUTDOWN); } catch (Exception ex) { Log.Error("중지 오류", ex); }
                        _stopped.Set();
                    });
                    return 0;
                case CTRL_SESSION:
                    int sid = eventData != IntPtr.Zero ? Marshal.ReadInt32(eventData, 4) : -1;
                    _engine?.OnSessionChange(eventType, sid);
                    return 0;
                case CTRL_POWER:
                    _engine?.OnPowerEvent(eventType);
                    return 0;
                case CTRL_INTERROGATE:
                    return 0;
            }
        }
        catch (Exception ex) { Log.Error("제어 처리 오류", ex); }
        return 120; // ERROR_CALL_NOT_IMPLEMENTED
    }
}

/// <summary>Windows 터미널 서비스 세션 정보.</summary>
public static class WinSession
{
    [DllImport("wtsapi32.dll", SetLastError = true)]
    static extern bool WTSQuerySessionInformationW(IntPtr server, int sessionId, int infoClass, out IntPtr buffer, out int bytes);
    [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr p);
    [DllImport("kernel32.dll")] public static extern bool ProcessIdToSessionId(int pid, out int sessionId);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetNamedPipeClientProcessId(IntPtr pipe, out int pid);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, int flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    public static string? UserName(int sessionId)
    {
        string? Q(int cls)
        {
            if (!WTSQuerySessionInformationW(IntPtr.Zero, sessionId, cls, out var buf, out _)) return null;
            try { return Marshal.PtrToStringUni(buf); } finally { WTSFreeMemory(buf); }
        }
        var user = Q(5); var domain = Q(7);
        if (string.IsNullOrEmpty(user)) return null;
        return string.IsNullOrEmpty(domain) ? user : domain + "\\" + user;
    }

    public static int ClientPid(IntPtr pipeHandle) => GetNamedPipeClientProcessId(pipeHandle, out var pid) ? pid : -1;

    public static int SessionOf(int pid) => ProcessIdToSessionId(pid, out var s) ? s : -1;

    public static string? ImagePath(int pid)
    {
        var h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (h == IntPtr.Zero) return null;
        try
        {
            var sb = new StringBuilder(1024); int size = sb.Capacity;
            return QueryFullProcessImageNameW(h, 0, sb, ref size) ? sb.ToString() : null;
        }
        finally { CloseHandle(h); }
    }
}

public static class Log
{
    static readonly object L = new();
    public static void Info(string m) => Write("INFO", m);
    public static void Error(string m, Exception? ex = null) => Write("ERROR", m + (ex == null ? "" : " — " + ex));
    static void Write(string level, string m)
    {
        try
        {
            lock (L)
            {
                Directory.CreateDirectory(Guard.Core.GuardPaths.LogDir);
                var f = Path.Combine(Guard.Core.GuardPaths.LogDir, $"service-{DateTime.Now:yyyyMM}.log");
                File.AppendAllText(f, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level}] {m}{Environment.NewLine}");
            }
            if (Environment.UserInteractive) Console.WriteLine($"[{level}] {m}");
        }
        catch { }
    }
}
