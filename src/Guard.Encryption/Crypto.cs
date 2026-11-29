using System.Buffers.Binary;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Guard.Encryption;

/// <summary>AES-256-GCM 키 감싸기 (마스터키 ↔ 비밀번호/복구키 유도키).</summary>
public static class KeyWrap
{
    // 형식: [salt 16][nonce 12][tag 16][ciphertext 32]
    public static byte[] Wrap(byte[] masterKey, string secret)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var kek = PasswordHasher.DeriveKey(secret, salt);
        var nonce = RandomNumberGenerator.GetBytes(12);
        var ct = new byte[masterKey.Length]; var tag = new byte[16];
        using (var g = new AesGcm(kek, 16)) g.Encrypt(nonce, masterKey, ct, tag, Encoding.ASCII.GetBytes("EUMGUARD-MK"));
        CryptographicOperations.ZeroMemory(kek);
        return salt.Concat(nonce).Concat(tag).Concat(ct).ToArray();
    }

    public static byte[]? Unwrap(byte[] wrapped, string secret)
    {
        if (wrapped.Length < 44) return null;
        var salt = wrapped[..16]; var nonce = wrapped[16..28]; var tag = wrapped[28..44]; var ct = wrapped[44..];
        var kek = PasswordHasher.DeriveKey(secret, salt);
        var pt = new byte[ct.Length];
        try { using var g = new AesGcm(kek, 16); g.Decrypt(nonce, ct, tag, pt, Encoding.ASCII.GetBytes("EUMGUARD-MK")); return pt; }
        catch (CryptographicException) { return null; }
        finally { CryptographicOperations.ZeroMemory(kek); }
    }
}

/// <summary>Windows DPAPI (CryptProtectData) — 외부 패키지 없이 P/Invoke.</summary>
public static class Dpapi
{
    [StructLayout(LayoutKind.Sequential)] struct BLOB { public int cb; public IntPtr pb; }
    const int CRYPTPROTECT_UI_FORBIDDEN = 0x1, CRYPTPROTECT_LOCAL_MACHINE = 0x4;

    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CryptProtectData(ref BLOB dataIn, string? desc, ref BLOB entropy, IntPtr reserved, IntPtr prompt, int flags, out BLOB dataOut);
    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CryptUnprotectData(ref BLOB dataIn, IntPtr desc, ref BLOB entropy, IntPtr reserved, IntPtr prompt, int flags, out BLOB dataOut);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr h);

    static readonly byte[] Entropy = Encoding.ASCII.GetBytes("EumPcGuard.v2.dpapi");

    public static byte[] Protect(byte[] data, bool machine = true) => Run(data, true, machine);
    public static byte[] Unprotect(byte[] data, bool machine = true) => Run(data, false, machine);

    static byte[] Run(byte[] data, bool protect, bool machine)
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("DPAPI는 Windows 전용입니다.");
        var hIn = GCHandle.Alloc(data, GCHandleType.Pinned); var hEnt = GCHandle.Alloc(Entropy, GCHandleType.Pinned);
        try
        {
            var inB = new BLOB { cb = data.Length, pb = hIn.AddrOfPinnedObject() };
            var ent = new BLOB { cb = Entropy.Length, pb = hEnt.AddrOfPinnedObject() };
            int flags = CRYPTPROTECT_UI_FORBIDDEN | (machine ? CRYPTPROTECT_LOCAL_MACHINE : 0);
            bool ok = protect ? CryptProtectData(ref inB, "EumPcGuard", ref ent, IntPtr.Zero, IntPtr.Zero, flags, out var outB)
                              : CryptUnprotectData(ref inB, IntPtr.Zero, ref ent, IntPtr.Zero, IntPtr.Zero, flags, out outB);
            if (!ok) throw new CryptographicException($"DPAPI 실패 (0x{Marshal.GetLastWin32Error():X})");
            var r = new byte[outB.cb]; Marshal.Copy(outB.pb, r, 0, outB.cb); LocalFree(outB.pb); return r;
        }
        finally { hIn.Free(); hEnt.Free(); }
    }
}

/// <summary>
/// 암호화 저장소 파일 형식 (스트리밍 AES-256-GCM, 1 MiB 청크).
/// [magic "EUMV2"][fileKeyWrapNonce 12][fileKeyTag 16][encFileKey 32][baseNonce 8][chunkSize 4][originalLength 8][청크 반복: tag16 + ct]
/// 파일마다 무작위 파일키를 만들고 마스터키로 감싼다. 청크 번호·마지막 여부를 인증 데이터로 묶어 순서 변경·잘라내기를 탐지한다.
/// </summary>
public static class VaultCipher
{
    static readonly byte[] Magic = Encoding.ASCII.GetBytes("EUMV2");
    public const int ChunkSize = 1 << 20;

    public static string EncryptFile(string source, string dest, byte[] masterKey)
    {
        var fileKey = RandomNumberGenerator.GetBytes(32);
        var wrapNonce = RandomNumberGenerator.GetBytes(12);
        var encKey = new byte[32]; var keyTag = new byte[16];
        using (var g = new AesGcm(masterKey, 16)) g.Encrypt(wrapNonce, fileKey, encKey, keyTag, Magic);
        var baseNonce = RandomNumberGenerator.GetBytes(8);

        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        using var input = OpenRead(source);
        long length = input.Length;
        var tmp = dest + ".tmp";
        using (var output = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            output.Write(Magic); output.Write(wrapNonce); output.Write(keyTag); output.Write(encKey); output.Write(baseNonce);
            Span<byte> hdr = stackalloc byte[12];
            BinaryPrimitives.WriteInt32LittleEndian(hdr, ChunkSize); BinaryPrimitives.WriteInt64LittleEndian(hdr[4..], length);
            output.Write(hdr);

            using var gcm = new AesGcm(fileKey, 16);
            var buf = new byte[ChunkSize]; var ct = new byte[ChunkSize]; var tag = new byte[16];
            long done = 0; uint index = 0;
            do
            {
                int n = ReadFull(input, buf);
                done += n;
                bool last = done >= length;
                sha.AppendData(buf, 0, n);
                gcm.Encrypt(ChunkNonce(baseNonce, index), buf.AsSpan(0, n), ct.AsSpan(0, n), tag, ChunkAad(index, last));
                output.Write(tag); output.Write(ct, 0, n);
                index++;
                if (last) break;
            } while (true);
            output.Flush(true);
        }
        File.Move(tmp, dest, true);
        CryptographicOperations.ZeroMemory(fileKey);
        return Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant();
    }

    public static string DecryptFile(string source, string dest, byte[] masterKey)
    {
        using var input = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read);
        var magic = new byte[5]; ReadFull(input, magic);
        if (!magic.SequenceEqual(Magic)) throw new InvalidDataException("저장소 파일 형식이 아닙니다.");
        var wrapNonce = new byte[12]; var keyTag = new byte[16]; var encKey = new byte[32]; var baseNonce = new byte[8]; var hdr = new byte[12];
        ReadFull(input, wrapNonce); ReadFull(input, keyTag); ReadFull(input, encKey); ReadFull(input, baseNonce); ReadFull(input, hdr);
        int chunk = BinaryPrimitives.ReadInt32LittleEndian(hdr); long length = BinaryPrimitives.ReadInt64LittleEndian(hdr.AsSpan(4));
        if (chunk is <= 0 or > 64 << 20) throw new InvalidDataException("손상된 헤더");
        var fileKey = new byte[32];
        using (var g = new AesGcm(masterKey, 16)) g.Decrypt(wrapNonce, encKey, keyTag, fileKey, Magic);

        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var tmp = dest + ".eumtmp";
        try
        {
            using (var output = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
            using (var gcm = new AesGcm(fileKey, 16))
            {
                var tag = new byte[16]; var ct = new byte[chunk]; var pt = new byte[chunk];
                long done = 0; uint index = 0;
                do
                {
                    int want = (int)Math.Min(chunk, length - done);
                    if (ReadFull(input, tag) != 16 || ReadFull(input, ct.AsSpan(0, want)) != want) throw new InvalidDataException("저장소 파일이 잘렸습니다.");
                    done += want;
                    bool last = done >= length;
                    gcm.Decrypt(ChunkNonce(baseNonce, index), ct.AsSpan(0, want), tag, pt.AsSpan(0, want), ChunkAad(index, last));
                    sha.AppendData(pt, 0, want);
                    output.Write(pt, 0, want);
                    index++;
                    if (last) break;
                } while (true);
                output.Flush(true);
            }
            if (File.Exists(dest)) throw new IOException("같은 이름의 파일이 이미 있습니다: " + dest);
            File.Move(tmp, dest);
        }
        catch { try { File.Delete(tmp); } catch { } throw; }
        finally { CryptographicOperations.ZeroMemory(fileKey); }
        return Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant();
    }

    static FileStream OpenRead(string path) => new(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16, FileOptions.SequentialScan);

    static byte[] ChunkNonce(byte[] baseNonce, uint index)
    {
        var n = new byte[12]; baseNonce.CopyTo(n, 0); BinaryPrimitives.WriteUInt32BigEndian(n.AsSpan(8), index); return n;
    }
    static byte[] ChunkAad(uint index, bool last)
    {
        var a = new byte[5]; BinaryPrimitives.WriteUInt32LittleEndian(a, index); a[4] = last ? (byte)1 : (byte)0; return a;
    }
    static int ReadFull(Stream s, Span<byte> buf)
    {
        int off = 0;
        while (off < buf.Length) { int r = s.Read(buf[off..]); if (r == 0) break; off += r; }
        return off;
    }
    static int ReadFull(Stream s, byte[] buf) => ReadFull(s, buf.AsSpan());
}

public static class Hashing
{
    public static string Sha256File(Stream s)
    {
        using var sha = SHA256.Create();
        return Convert.ToHexString(sha.ComputeHash(s)).ToLowerInvariant();
    }

    /// <summary>사람이 받아 적기 쉬운 복구키: XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX (Crockford Base32, 150비트).</summary>
    public static string NewRecoveryKey()
    {
        const string alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
        var sb = new StringBuilder();
        for (int g = 0; g < 6; g++)
        {
            if (g > 0) sb.Append('-');
            for (int i = 0; i < 5; i++) sb.Append(alphabet[RandomNumberGenerator.GetInt32(32)]);
        }
        return sb.ToString();
    }

    public static string NormalizeRecoveryKey(string k) => new string(k.ToUpperInvariant().Where(char.IsLetterOrDigit).ToArray())
        .Replace('O', '0').Replace('I', '1').Replace('L', '1');
}
