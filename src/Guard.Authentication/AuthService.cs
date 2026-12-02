using System.Collections.Concurrent;
using System.Security.Cryptography;
using Guard.Core;
using Guard.Database;
using Guard.Encryption;

namespace Guard.Authentication;

public sealed class AuthSession
{
    public string Token { get; init; } = "";
    public string UserName { get; init; } = "";
    public int ClientSessionId { get; init; }
    public DateTime LastUse { get; set; }
    public byte[]? MasterKey { get; set; }
}

public sealed class LoginResult
{
    public bool Ok { get; set; }
    public string? Token { get; set; }
    public string? Error { get; set; }
    public int RemainingAttempts { get; set; }
    public DateTime? LockedUntil { get; set; }
    /// <summary>최초 설치 직후 1회만 내려주는 복구키 (사용자가 기록해야 함).</summary>
    public string? RecoveryKeyToShow { get; set; }
    /// <summary>예전 버전의 공용 초기 비밀번호를 그대로 쓰는 경우 — 즉시 변경해야 함.</summary>
    public bool MustChangePassword { get; set; }
}

/// <summary>
/// 관리자 인증: Argon2id 해시 저장(평문 저장 안 함), 실패 횟수 제한·잠금, 세션 자동 만료, 비상 복구키.
/// </summary>
public sealed class AuthService
{
    /// <summary>최초 설정 화면에 미리 채워 두는 관리자 아이디 (설정 시 바꿀 수 있음).</summary>
    public const string DefaultUser = "admin";

    /// <summary>
    /// 이전 버전이 모든 설치에 똑같이 넣던 초기 비밀번호의 SHA-256 (평문은 소스에 두지 않음).
    /// 이 비밀번호로 로그인하면 바로 변경하도록 강제한다.
    /// </summary>
    const string LegacySharedPasswordSha256 = "8E64233259E9C2D2FB9ACB94BF99405AC514CA4601FE87571F7DE45CCC7CBE40";

    readonly GuardStore _store;
    readonly Func<AuthSettings> _settings;
    readonly ConcurrentDictionary<string, AuthSession> _sessions = new();
    readonly object _lock = new();
    int _recoveryFailures;

    public event Action<string, string, string?>? Audit; // result, detail, user

    public AuthService(GuardStore store, Func<AuthSettings> settings)
    {
        _store = store; _settings = settings;
    }

    public bool IsInitialized => _store.GetCredential() != null;

    /// <summary>관리자 계정이 아직 없어 최초 설정이 필요한 상태.</summary>
    public bool NeedsSetup => !IsInitialized;

    /// <summary>
    /// 최초 설정: 설치한 사람이 직접 정한 아이디·비밀번호로 관리자 계정·마스터키·복구키를 만든다.
    /// 공용 기본 비밀번호는 더 이상 없다. 이미 설정된 PC에서는 거부한다.
    /// </summary>
    public LoginResult Setup(string user, string password, int clientSessionId)
    {
        lock (_lock)
        {
            if (_store.GetCredential() != null) return new LoginResult { Error = "이미 관리자 계정이 설정되어 있습니다." };
            var name = (user ?? "").Trim();
            if (name.Length < 3) return new LoginResult { Error = "아이디는 3자 이상이어야 합니다." };
            var err = PasswordPolicy(password);
            if (err != null) return new LoginResult { Error = err };

            var mk = RandomNumberGenerator.GetBytes(32);
            var rk = Hashing.NewRecoveryKey();
            var rkNorm = Hashing.NormalizeRecoveryKey(rk);
            _store.SaveCredential(new CredentialRecord
            {
                UserName = name,
                PasswordHash = PasswordHasher.Hash(password),
                RecoveryHash = PasswordHasher.Hash(rkNorm),
                MasterKeyByPassword = KeyWrap.Wrap(mk, password),
                MasterKeyByRecovery = KeyWrap.Wrap(mk, rkNorm),
                ChangedAt = DateTime.Now,
                MustShowRecovery = false,
            });
            var token = NewToken();
            _sessions[token] = new AuthSession { Token = token, UserName = name, ClientSessionId = clientSessionId, LastUse = DateTime.Now, MasterKey = mk };
            Audit?.Invoke("성공", "최초 설정 — 관리자 계정과 비상 복구키 생성", name);
            return new LoginResult { Ok = true, Token = token, RecoveryKeyToShow = rk };
        }
    }

    static bool IsLegacySharedPassword(string password) =>
        string.Equals(Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(password ?? ""))), LegacySharedPasswordSha256, StringComparison.OrdinalIgnoreCase);

    public DateTime? LockedUntil => _store.GetCredential()?.LockedUntil is { } d && d > DateTime.Now ? d : null;

    public LoginResult Login(string user, string password, int clientSessionId)
    {
        lock (_lock)
        {
            var s = _settings();
            var c = _store.GetCredential();
            if (c == null) return new LoginResult { Error = "초기화되지 않았습니다." };
            if (c.LockedUntil is { } lu && lu > DateTime.Now)
                return new LoginResult { Error = $"인증 실패가 {s.MaxFailures}회를 넘어 {lu:HH:mm:ss}까지 재시도가 제한됩니다.", LockedUntil = lu };

            bool ok = string.Equals(user?.Trim(), c.UserName, StringComparison.OrdinalIgnoreCase) && PasswordHasher.Verify(password, c.PasswordHash);
            if (!ok)
            {
                c.Failed++;
                string msg;
                if (c.Failed >= s.MaxFailures)
                {
                    c.LockedUntil = DateTime.Now.AddMinutes(s.LockoutMinutes);
                    c.Failed = 0;
                    msg = $"인증 {s.MaxFailures}회 실패 — {s.LockoutMinutes}분간 재시도가 제한됩니다.";
                }
                else msg = $"아이디 또는 비밀번호가 올바르지 않습니다. (남은 시도 {s.MaxFailures - c.Failed}회)";
                _store.SaveCredential(c);
                Audit?.Invoke("실패", "관리자 인증 실패", user);
                return new LoginResult { Error = msg, RemainingAttempts = Math.Max(0, s.MaxFailures - c.Failed), LockedUntil = c.LockedUntil };
            }

            c.Failed = 0; c.LockedUntil = null;
            var mk = c.MasterKeyByPassword == null ? null : KeyWrap.Unwrap(c.MasterKeyByPassword, password);
            string? showRk = null;
            if (c.MustShowRecovery)
            {
                showRk = ReadPendingRecoveryKey();
                c.MustShowRecovery = false;
                _store.SetValue("pending_rk", "");
                _store.SetValue("pending_rk_plain_test", "");
            }
            _store.SaveCredential(c);
            var token = NewToken();
            _sessions[token] = new AuthSession { Token = token, UserName = c.UserName, ClientSessionId = clientSessionId, LastUse = DateTime.Now, MasterKey = mk };
            Audit?.Invoke("성공", "관리자 인증 성공", c.UserName);
            return new LoginResult { Ok = true, Token = token, RecoveryKeyToShow = showRk, MustChangePassword = IsLegacySharedPassword(password) };
        }
    }

    string? ReadPendingRecoveryKey()
    {
        try
        {
            var enc = _store.GetValue("pending_rk");
            if (!string.IsNullOrEmpty(enc) && OperatingSystem.IsWindows())
                return System.Text.Encoding.UTF8.GetString(Dpapi.Unprotect(Convert.FromBase64String(enc)));
            var plain = _store.GetValue("pending_rk_plain_test");
            return string.IsNullOrEmpty(plain) ? null : plain;
        }
        catch { return null; }
    }

    public AuthSession? Validate(string? token, int clientSessionId)
    {
        if (string.IsNullOrEmpty(token) || !_sessions.TryGetValue(token, out var s)) return null;
        var timeout = TimeSpan.FromMinutes(Math.Max(1, _settings().SessionMinutes));
        if (DateTime.Now - s.LastUse > timeout || s.ClientSessionId != clientSessionId)
        {
            Logout(token);
            return null;
        }
        s.LastUse = DateTime.Now;
        return s;
    }

    public void Logout(string? token)
    {
        if (token != null && _sessions.TryRemove(token, out var s) && s.MasterKey != null) CryptographicOperations.ZeroMemory(s.MasterKey);
    }

    public void LogoutAll()
    {
        foreach (var k in _sessions.Keys.ToList()) Logout(k);
    }

    public string? ChangePassword(AuthSession session, string currentPassword, string newUser, string newPassword)
    {
        lock (_lock)
        {
            var err = PasswordPolicy(newPassword);
            if (err != null) return err;
            if (IsLegacySharedPassword(newPassword)) return "예전 공용 초기 비밀번호는 쓸 수 없습니다. 다른 비밀번호를 정하세요.";
            if (string.IsNullOrWhiteSpace(newUser) || newUser.Trim().Length < 3) return "아이디는 3자 이상이어야 합니다.";
            var c = _store.GetCredential()!;
            if (!PasswordHasher.Verify(currentPassword, c.PasswordHash)) { Audit?.Invoke("실패", "비밀번호 변경 — 현재 비밀번호 불일치", session.UserName); return "현재 비밀번호가 올바르지 않습니다."; }
            var mk = session.MasterKey ?? (c.MasterKeyByPassword == null ? null : KeyWrap.Unwrap(c.MasterKeyByPassword, currentPassword));
            if (mk == null) return "암호화 키를 확인할 수 없습니다.";
            c.UserName = newUser.Trim();
            c.PasswordHash = PasswordHasher.Hash(newPassword);
            c.MasterKeyByPassword = KeyWrap.Wrap(mk, newPassword);
            c.ChangedAt = DateTime.Now;
            _store.SaveCredential(c);
            Audit?.Invoke("성공", "관리자 아이디·비밀번호 변경", c.UserName);
            return null;
        }
    }

    public (string? key, string? error) RegenerateRecoveryKey(AuthSession session)
    {
        lock (_lock)
        {
            if (session.MasterKey == null) return (null, "암호화 키가 없습니다. 다시 로그인하세요.");
            var c = _store.GetCredential()!;
            var rk = Hashing.NewRecoveryKey(); var norm = Hashing.NormalizeRecoveryKey(rk);
            c.RecoveryHash = PasswordHasher.Hash(norm);
            c.MasterKeyByRecovery = KeyWrap.Wrap(session.MasterKey, norm);
            _store.SaveCredential(c);
            Audit?.Invoke("성공", "비상 복구키 재발급", session.UserName);
            return (rk, null);
        }
    }

    /// <summary>비밀번호 분실 시: 복구키로 새 비밀번호 설정 (저장소 데이터 유지).</summary>
    public string? RecoverWithKey(string recoveryKey, string newPassword)
    {
        lock (_lock)
        {
            var c = _store.GetCredential();
            if (c == null) return "초기화되지 않았습니다.";
            // 복구키(150비트)는 무차별 대입이 불가능하므로 비밀번호 잠금 중에도 사용 가능. 단, 복구키 자체의 연속 실패는 따로 제한.
            if (c.LockedUntil is { } lu && lu > DateTime.Now && _recoveryFailures >= 10) return $"{lu:HH:mm:ss}까지 재시도가 제한됩니다.";
            var norm = Hashing.NormalizeRecoveryKey(recoveryKey);
            if (!PasswordHasher.Verify(norm, c.RecoveryHash))
            {
                c.Failed++; _recoveryFailures++;
                var s = _settings();
                if (c.Failed >= s.MaxFailures) { c.LockedUntil = DateTime.Now.AddMinutes(s.LockoutMinutes); c.Failed = 0; }
                _store.SaveCredential(c);
                Audit?.Invoke("실패", "복구키 인증 실패", null);
                return "복구키가 올바르지 않습니다.";
            }
            var err = PasswordPolicy(newPassword);
            if (err != null) return err;
            if (IsLegacySharedPassword(newPassword)) return "예전 공용 초기 비밀번호는 쓸 수 없습니다. 다른 비밀번호를 정하세요.";
            var mk = c.MasterKeyByRecovery == null ? null : KeyWrap.Unwrap(c.MasterKeyByRecovery, norm);
            c.PasswordHash = PasswordHasher.Hash(newPassword);
            if (mk != null) c.MasterKeyByPassword = KeyWrap.Wrap(mk, newPassword);
            c.Failed = 0; c.LockedUntil = null; c.ChangedAt = DateTime.Now; _recoveryFailures = 0;
            _store.SaveCredential(c);
            LogoutAll();
            Audit?.Invoke("성공", "복구키로 비밀번호 재설정", c.UserName);
            return null;
        }
    }

    public static string? PasswordPolicy(string pw) => PasswordRules.Check(pw);

    static string NewToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
}
