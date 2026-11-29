using System.IO.Pipes;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Guard.Core;

public sealed class IpcRequest
{
    public string Cmd { get; set; } = "";
    public string? Token { get; set; }
    public JsonObject? Args { get; set; }
}

public sealed class IpcResponse
{
    public bool Ok { get; set; }
    public string? Error { get; set; }
    public JsonNode? Data { get; set; }

    public static IpcResponse Success(object? data = null) => new() { Ok = true, Data = data == null ? null : JsonSerializer.SerializeToNode(data, Json.Options) };
    public static IpcResponse Fail(string error) => new() { Ok = false, Error = error };
    public T? As<T>() => Data == null ? default : Data.Deserialize<T>(Json.Options);
}

public static class IpcFraming
{
    public const int MaxMessage = 16 * 1024 * 1024;

    public static async Task WriteAsync(Stream s, string json, CancellationToken ct = default)
    {
        var bytes = Encoding.UTF8.GetBytes(json);
        var len = BitConverter.GetBytes(bytes.Length);
        await s.WriteAsync(len, ct);
        await s.WriteAsync(bytes, ct);
        await s.FlushAsync(ct);
    }

    public static async Task<string?> ReadAsync(Stream s, CancellationToken ct = default)
    {
        var len = new byte[4];
        if (!await ReadExact(s, len, ct)) return null;
        int n = BitConverter.ToInt32(len);
        if (n < 0 || n > MaxMessage) throw new InvalidDataException("메시지 크기 초과");
        var buf = new byte[n];
        if (!await ReadExact(s, buf, ct)) return null;
        return Encoding.UTF8.GetString(buf);
    }

    static async Task<bool> ReadExact(Stream s, byte[] buf, CancellationToken ct)
    {
        int off = 0;
        while (off < buf.Length)
        {
            int r = await s.ReadAsync(buf.AsMemory(off), ct);
            if (r == 0) return false;
            off += r;
        }
        return true;
    }
}

/// <summary>관리자 UI → 서비스 Named Pipe 클라이언트.</summary>
public sealed class GuardClient
{
    public string? Token { get; set; }

    public async Task<IpcResponse> SendAsync(string cmd, object? args = null, int timeoutMs = 120_000)
    {
        using var cts = new CancellationTokenSource(timeoutMs);
        try
        {
            await using var pipe = new NamedPipeClientStream(".", GuardInfo.PipeName, PipeDirection.InOut,
                PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
            await pipe.ConnectAsync(5000, cts.Token);
            var req = new IpcRequest
            {
                Cmd = cmd,
                Token = Token,
                Args = args == null ? null : JsonSerializer.SerializeToNode(args, Json.Options) as JsonObject,
            };
            await IpcFraming.WriteAsync(pipe, Json.Serialize(req), cts.Token);
            var resp = await IpcFraming.ReadAsync(pipe, cts.Token);
            if (resp == null) return IpcResponse.Fail("서비스 응답 없음");
            return Json.Deserialize<IpcResponse>(resp) ?? IpcResponse.Fail("응답 해석 실패");
        }
        catch (TimeoutException) { return IpcResponse.Fail("보호 서비스에 연결할 수 없습니다. (서비스 중지 상태)"); }
        catch (OperationCanceledException) { return IpcResponse.Fail("보호 서비스 응답 시간 초과"); }
        catch (Exception ex) { return IpcResponse.Fail("서비스 통신 오류: " + ex.Message); }
    }
}

public static class ArgExt
{
    public static string? Str(this JsonObject? o, string k) => o != null && o.TryGetPropertyValue(k, out var v) && v != null ? v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : v.ToJsonString() : null;
    public static int Int(this JsonObject? o, string k, int def = 0) => o != null && o.TryGetPropertyValue(k, out var v) && v != null && v.GetValueKind() == JsonValueKind.Number ? v.GetValue<int>() : def;
    public static long Long(this JsonObject? o, string k, long def = 0) => o != null && o.TryGetPropertyValue(k, out var v) && v != null && v.GetValueKind() == JsonValueKind.Number ? v.GetValue<long>() : def;
    public static bool Bool(this JsonObject? o, string k, bool def = false) => o != null && o.TryGetPropertyValue(k, out var v) && v != null && (v.GetValueKind() is JsonValueKind.True or JsonValueKind.False) ? v.GetValue<bool>() : def;
    public static T? Obj<T>(this JsonObject? o, string k) => o != null && o.TryGetPropertyValue(k, out var v) && v != null ? v.Deserialize<T>(Json.Options) : default;
}
