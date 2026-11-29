using System.Buffers.Binary;
using System.Numerics;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;

namespace Guard.Encryption;

/// <summary>BLAKE2b (RFC 7693) — Argon2 내부 해시용.</summary>
public sealed class Blake2b
{
    static readonly ulong[] IV =
    {
        0x6a09e667f3bcc908UL, 0xbb67ae8584caa73bUL, 0x3c6ef372fe94f82bUL, 0xa54ff53a5f1d36f1UL,
        0x510e527fade682d1UL, 0x9b05688c2b3e6c1fUL, 0x1f83d9abfb41bd6bUL, 0x5be0cd19137e2179UL,
    };
    static readonly byte[,] Sigma =
    {
        { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 }, { 14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3 },
        { 11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4 }, { 7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8 },
        { 9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13 }, { 2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9 },
        { 12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11 }, { 13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10 },
        { 6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5 }, { 10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0 },
        { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 }, { 14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3 },
    };

    readonly ulong[] _h = new ulong[8];
    readonly byte[] _buf = new byte[128];
    int _bufLen;
    ulong _t0, _t1;
    readonly int _outLen;

    public Blake2b(int outLen, ReadOnlySpan<byte> key = default)
    {
        if (outLen is < 1 or > 64) throw new ArgumentOutOfRangeException(nameof(outLen));
        _outLen = outLen;
        Array.Copy(IV, _h, 8);
        _h[0] ^= 0x01010000UL ^ ((ulong)key.Length << 8) ^ (ulong)outLen;
        if (key.Length > 0) { key.CopyTo(_buf); _bufLen = 128; }
    }

    public void Update(ReadOnlySpan<byte> data)
    {
        while (data.Length > 0)
        {
            if (_bufLen == 128) { Increment(128); Compress(_buf, false); _bufLen = 0; }
            int n = Math.Min(128 - _bufLen, data.Length);
            data[..n].CopyTo(_buf.AsSpan(_bufLen));
            _bufLen += n; data = data[n..];
        }
    }

    public void UpdateLe32(uint v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteUInt32LittleEndian(b, v); Update(b); }

    public byte[] Final()
    {
        Increment((ulong)_bufLen);
        Array.Clear(_buf, _bufLen, 128 - _bufLen);
        Compress(_buf, true);
        var full = new byte[64];
        for (int i = 0; i < 8; i++) BinaryPrimitives.WriteUInt64LittleEndian(full.AsSpan(i * 8), _h[i]);
        return full.AsSpan(0, _outLen).ToArray();
    }

    void Increment(ulong n) { _t0 += n; if (_t0 < n) _t1++; }

    void Compress(byte[] block, bool last)
    {
        Span<ulong> m = stackalloc ulong[16];
        Span<ulong> v = stackalloc ulong[16];
        for (int i = 0; i < 16; i++) m[i] = BinaryPrimitives.ReadUInt64LittleEndian(block.AsSpan(i * 8));
        for (int i = 0; i < 8; i++) { v[i] = _h[i]; v[i + 8] = IV[i]; }
        v[12] ^= _t0; v[13] ^= _t1;
        if (last) v[14] = ~v[14];
        for (int r = 0; r < 12; r++)
        {
            G(v, 0, 4, 8, 12, m[Sigma[r, 0]], m[Sigma[r, 1]]);
            G(v, 1, 5, 9, 13, m[Sigma[r, 2]], m[Sigma[r, 3]]);
            G(v, 2, 6, 10, 14, m[Sigma[r, 4]], m[Sigma[r, 5]]);
            G(v, 3, 7, 11, 15, m[Sigma[r, 6]], m[Sigma[r, 7]]);
            G(v, 0, 5, 10, 15, m[Sigma[r, 8]], m[Sigma[r, 9]]);
            G(v, 1, 6, 11, 12, m[Sigma[r, 10]], m[Sigma[r, 11]]);
            G(v, 2, 7, 8, 13, m[Sigma[r, 12]], m[Sigma[r, 13]]);
            G(v, 3, 4, 9, 14, m[Sigma[r, 14]], m[Sigma[r, 15]]);
        }
        for (int i = 0; i < 8; i++) _h[i] ^= v[i] ^ v[i + 8];
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    static void G(Span<ulong> v, int a, int b, int c, int d, ulong x, ulong y)
    {
        v[a] = v[a] + v[b] + x; v[d] = BitOperations.RotateRight(v[d] ^ v[a], 32);
        v[c] = v[c] + v[d]; v[b] = BitOperations.RotateRight(v[b] ^ v[c], 24);
        v[a] = v[a] + v[b] + y; v[d] = BitOperations.RotateRight(v[d] ^ v[a], 16);
        v[c] = v[c] + v[d]; v[b] = BitOperations.RotateRight(v[b] ^ v[c], 63);
    }

    public static byte[] Hash(int outLen, params byte[][] parts)
    {
        var b = new Blake2b(outLen);
        foreach (var p in parts) b.Update(p);
        return b.Final();
    }
}

/// <summary>
/// Argon2id (RFC 9106, 버전 0x13) 순수 C# 구현. RFC 테스트 벡터로 검증된다 (Guard.Tests).
/// </summary>
public static class Argon2id
{
    const int BlockWords = 128;
    const int SyncPoints = 4;

    public static byte[] Hash(byte[] password, byte[] salt, int iterations, int memoryKiB, int parallelism, int tagLength,
        byte[]? secret = null, byte[]? associated = null)
    {
        if (iterations < 1 || parallelism < 1 || memoryKiB < 8 * parallelism || tagLength < 4) throw new ArgumentException("잘못된 Argon2 매개변수");
        secret ??= Array.Empty<byte>(); associated ??= Array.Empty<byte>();

        // H0
        var h = new Blake2b(64);
        h.UpdateLe32((uint)parallelism); h.UpdateLe32((uint)tagLength); h.UpdateLe32((uint)memoryKiB); h.UpdateLe32((uint)iterations);
        h.UpdateLe32(0x13); h.UpdateLe32(2);
        h.UpdateLe32((uint)password.Length); h.Update(password);
        h.UpdateLe32((uint)salt.Length); h.Update(salt);
        h.UpdateLe32((uint)secret.Length); h.Update(secret);
        h.UpdateLe32((uint)associated.Length); h.Update(associated);
        var h0 = h.Final();

        int segLen = memoryKiB / (SyncPoints * parallelism);
        int laneLen = segLen * SyncPoints;
        int blocks = laneLen * parallelism;
        var mem = new ulong[(long)blocks * BlockWords];

        var tmp = new byte[72];
        h0.CopyTo(tmp, 0);
        for (int l = 0; l < parallelism; l++)
        {
            for (uint j = 0; j < 2; j++)
            {
                BinaryPrimitives.WriteUInt32LittleEndian(tmp.AsSpan(64), j);
                BinaryPrimitives.WriteUInt32LittleEndian(tmp.AsSpan(68), (uint)l);
                var blk = HPrime(1024, tmp);
                long off = ((long)l * laneLen + j) * BlockWords;
                for (int w = 0; w < BlockWords; w++) mem[off + w] = BinaryPrimitives.ReadUInt64LittleEndian(blk.AsSpan(w * 8));
            }
        }

        for (int pass = 0; pass < iterations; pass++)
            for (int slice = 0; slice < SyncPoints; slice++)
            {
                int ps = pass, sl = slice;
                if (parallelism == 1) FillSegment(mem, ps, 0, sl, segLen, laneLen, parallelism, blocks, iterations);
                else Parallel.For(0, parallelism, lane => FillSegment(mem, ps, lane, sl, segLen, laneLen, parallelism, blocks, iterations));
            }

        var final = new ulong[BlockWords];
        for (int l = 0; l < parallelism; l++)
        {
            long off = ((long)l * laneLen + laneLen - 1) * BlockWords;
            for (int w = 0; w < BlockWords; w++) final[w] ^= mem[off + w];
        }
        var fb = new byte[1024];
        for (int w = 0; w < BlockWords; w++) BinaryPrimitives.WriteUInt64LittleEndian(fb.AsSpan(w * 8), final[w]);
        Array.Clear(mem);
        return HPrime(tagLength, fb);
    }

    static void FillSegment(ulong[] mem, int pass, int lane, int slice, int segLen, int laneLen, int lanes, int totalBlocks, int passes)
    {
        bool dataIndependent = pass == 0 && slice < SyncPoints / 2;
        var address = new ulong[BlockWords];
        var input = new ulong[BlockWords];
        var zero = new ulong[BlockWords];
        var scratch = new ulong[BlockWords];
        if (dataIndependent)
        {
            input[0] = (ulong)pass; input[1] = (ulong)lane; input[2] = (ulong)slice; input[3] = (ulong)totalBlocks;
            input[4] = (ulong)passes; input[5] = 2; // Argon2id
        }
        int start = 0;
        if (pass == 0 && slice == 0)
        {
            start = 2;
            if (dataIndependent) NextAddresses(address, input, zero, scratch);
        }

        int curr = lane * laneLen + slice * segLen + start;
        int prev = curr % laneLen == 0 ? curr + laneLen - 1 : curr - 1;

        for (int i = start; i < segLen; i++, curr++, prev++)
        {
            if (curr % laneLen == 1) prev = curr - 1;
            ulong rand;
            if (dataIndependent)
            {
                if (i % BlockWords == 0) NextAddresses(address, input, zero, scratch);
                rand = address[i % BlockWords];
            }
            else rand = mem[(long)prev * BlockWords];

            int refLane = (pass == 0 && slice == 0) ? lane : (int)((rand >> 32) % (ulong)lanes);
            bool sameLane = refLane == lane;
            int refIndex = IndexAlpha(pass, slice, i, segLen, laneLen, (uint)rand, sameLane);
            long refBlock = (long)refLane * laneLen + refIndex;

            FillBlock(mem, prev * (long)BlockWords, refBlock * BlockWords, curr * (long)BlockWords, pass != 0, scratch);
        }
    }

    static int IndexAlpha(int pass, int slice, int index, int segLen, int laneLen, uint pseudoRand, bool sameLane)
    {
        long refAreaSize;
        if (pass == 0)
        {
            if (slice == 0) refAreaSize = index - 1;
            else if (sameLane) refAreaSize = slice * segLen + index - 1;
            else refAreaSize = slice * segLen + (index == 0 ? -1 : 0);
        }
        else
        {
            if (sameLane) refAreaSize = laneLen - segLen + index - 1;
            else refAreaSize = laneLen - segLen + (index == 0 ? -1 : 0);
        }
        ulong rel = pseudoRand;
        rel = (rel * rel) >> 32;
        rel = (ulong)refAreaSize - 1 - (((ulong)refAreaSize * rel) >> 32);
        long startPos = 0;
        if (pass != 0) startPos = slice == SyncPoints - 1 ? 0 : (slice + 1) * segLen;
        return (int)((startPos + (long)rel) % laneLen);
    }

    static void NextAddresses(ulong[] address, ulong[] input, ulong[] zero, ulong[] scratch)
    {
        input[6]++;
        Compress(zero, 0, input, 0, address, 0, false, scratch);
        Compress(zero, 0, address, 0, address, 0, false, scratch);
    }

    static void FillBlock(ulong[] mem, long prevOff, long refOff, long nextOff, bool withXor, ulong[] scratch)
        => Compress(mem, prevOff, mem, refOff, mem, nextOff, withXor, scratch);

    /// <summary>G 압축 함수: next = P(prev ⊕ ref) ⊕ (prev ⊕ ref) [⊕ next]</summary>
    static void Compress(ulong[] a, long aOff, ulong[] b, long bOff, ulong[] dst, long dOff, bool withXor, ulong[] scratch)
    {
        Span<ulong> r = stackalloc ulong[BlockWords];
        for (int i = 0; i < BlockWords; i++) r[i] = a[aOff + i] ^ b[bOff + i];
        for (int i = 0; i < BlockWords; i++) scratch[i] = withXor ? r[i] ^ dst[dOff + i] : r[i];

        for (int i = 0; i < 8; i++)
        {
            int o = 16 * i;
            P(r, o, o + 1, o + 2, o + 3, o + 4, o + 5, o + 6, o + 7, o + 8, o + 9, o + 10, o + 11, o + 12, o + 13, o + 14, o + 15);
        }
        for (int i = 0; i < 8; i++)
        {
            int o = 2 * i;
            P(r, o, o + 1, o + 16, o + 17, o + 32, o + 33, o + 48, o + 49, o + 64, o + 65, o + 80, o + 81, o + 96, o + 97, o + 112, o + 113);
        }
        for (int i = 0; i < BlockWords; i++) dst[dOff + i] = scratch[i] ^ r[i];
    }

    static void P(Span<ulong> v, int a0, int a1, int a2, int a3, int a4, int a5, int a6, int a7, int a8, int a9, int a10, int a11, int a12, int a13, int a14, int a15)
    {
        GB(v, a0, a4, a8, a12); GB(v, a1, a5, a9, a13); GB(v, a2, a6, a10, a14); GB(v, a3, a7, a11, a15);
        GB(v, a0, a5, a10, a15); GB(v, a1, a6, a11, a12); GB(v, a2, a7, a8, a13); GB(v, a3, a4, a9, a14);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    static ulong FBlaMka(ulong x, ulong y) => x + y + 2 * (x & 0xFFFFFFFFUL) * (y & 0xFFFFFFFFUL);

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    static void GB(Span<ulong> v, int a, int b, int c, int d)
    {
        v[a] = FBlaMka(v[a], v[b]); v[d] = BitOperations.RotateRight(v[d] ^ v[a], 32);
        v[c] = FBlaMka(v[c], v[d]); v[b] = BitOperations.RotateRight(v[b] ^ v[c], 24);
        v[a] = FBlaMka(v[a], v[b]); v[d] = BitOperations.RotateRight(v[d] ^ v[a], 16);
        v[c] = FBlaMka(v[c], v[d]); v[b] = BitOperations.RotateRight(v[b] ^ v[c], 63);
    }

    /// <summary>가변 길이 해시 H′</summary>
    static byte[] HPrime(int outLen, byte[] input)
    {
        var lenPrefix = new byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(lenPrefix, (uint)outLen);
        if (outLen <= 64) return Blake2b.Hash(outLen, lenPrefix, input);
        var output = new byte[outLen];
        int r = (outLen + 31) / 32 - 2;
        var v = Blake2b.Hash(64, lenPrefix, input);
        v.AsSpan(0, 32).CopyTo(output);
        int pos = 32;
        for (int i = 1; i < r; i++) { v = Blake2b.Hash(64, v); v.AsSpan(0, 32).CopyTo(output.AsSpan(pos)); pos += 32; }
        var last = Blake2b.Hash(outLen - 32 * r, v);
        last.CopyTo(output, pos);
        return output;
    }
}

/// <summary>비밀번호 해시 문자열 ($argon2id$v=19$m=…,t=…,p=…$salt$hash) 생성·검증.</summary>
public static class PasswordHasher
{
    public const int DefaultMemoryKiB = 65536, DefaultIterations = 3, DefaultParallelism = 4;

    public static string Hash(string password, int memoryKiB = DefaultMemoryKiB, int iterations = DefaultIterations, int parallelism = DefaultParallelism)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var tag = Argon2id.Hash(Encoding.UTF8.GetBytes(password), salt, iterations, memoryKiB, parallelism, 32);
        return $"$argon2id$v=19$m={memoryKiB},t={iterations},p={parallelism}${B64(salt)}${B64(tag)}";
    }

    public static bool Verify(string password, string encoded)
    {
        try
        {
            var parts = encoded.Split('$');
            if (parts.Length != 6 || parts[1] != "argon2id") return false;
            int m = 0, t = 0, p = 0;
            foreach (var kv in parts[3].Split(','))
            {
                var x = kv.Split('=');
                if (x[0] == "m") m = int.Parse(x[1]); else if (x[0] == "t") t = int.Parse(x[1]); else if (x[0] == "p") p = int.Parse(x[1]);
            }
            var salt = UnB64(parts[4]); var expected = UnB64(parts[5]);
            var tag = Argon2id.Hash(Encoding.UTF8.GetBytes(password), salt, t, m, p, expected.Length);
            return CryptographicOperations.FixedTimeEquals(tag, expected);
        }
        catch { return false; }
    }

    /// <summary>비밀번호에서 암호화 키(KEK) 유도 — 저장소 마스터키를 감싸는 데 사용.</summary>
    public static byte[] DeriveKey(string secret, byte[] salt) =>
        Argon2id.Hash(Encoding.UTF8.GetBytes(secret), salt, DefaultIterations, DefaultMemoryKiB, DefaultParallelism, 32);

    static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=');
    static byte[] UnB64(string s) { s = s.PadRight(s.Length + (4 - s.Length % 4) % 4, '='); return Convert.FromBase64String(s); }
}
