using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Blackout.SaveSystem
{
    public enum LoadSource { None, Main, Backup }

    /// <summary>
    /// 저장 파일 읽기·쓰기. 내용의 해시를 함께 적어 손상을 알아채고, 임시 파일에 쓴 뒤 바꿔치기해서
    /// 저장 도중 앱이 꺼져도 이전 파일이 남게 한다. 직전 저장본은 .bak 으로 보관한다.
    /// </summary>
    public static class SaveCodec
    {
        public static string Encode(GameState state)
        {
            string payload = Json.Write(state.ToJson());
            var envelope = new Dictionary<string, object> { { "format", "blackout-save" }, { "hash", Hash(payload) }, { "payload", payload } };
            return Json.Write(envelope);
        }

        /// <summary>손상됐거나 형식이 다르면 null.</summary>
        public static GameState Decode(string text)
        {
            try
            {
                Dictionary<string, object> envelope = Json.ParseObject(text);
                if (envelope.Str("format") != "blackout-save") return null;
                string payload = envelope.Str("payload");
                if (payload == null || envelope.Str("hash") != Hash(payload)) return null;
                return GameState.FromJson(Json.ParseObject(payload));
            }
            catch (Exception)
            {
                return null;
            }
        }

        static string Hash(string text)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes("bo1:" + text));
                var sb = new StringBuilder();
                foreach (byte b in bytes) sb.Append(b.ToString("x2"));
                return sb.ToString();
            }
        }

        public static void Save(string path, GameState state)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string temp = path + ".tmp", backup = path + ".bak";
            File.WriteAllText(temp, Encode(state), new UTF8Encoding(false));
            if (File.Exists(path))
            {
                // 지금 파일이 멀쩡할 때만 백업으로 넘긴다(손상본이 좋은 백업을 덮지 않게).
                if (Decode(SafeRead(path)) != null) File.Copy(path, backup, true);
                File.Delete(path);
            }
            File.Move(temp, path);
        }

        /// <summary>본 파일이 손상됐으면 백업에서 복구한다.</summary>
        public static GameState Load(string path, out LoadSource source)
        {
            source = LoadSource.None;
            GameState state = File.Exists(path) ? Decode(SafeRead(path)) : null;
            if (state != null) { source = LoadSource.Main; return state; }
            string backup = path + ".bak";
            state = File.Exists(backup) ? Decode(SafeRead(backup)) : null;
            if (state != null) { source = LoadSource.Backup; return state; }
            // 저장 도중 꺼져서 임시 파일만 남은 경우
            string temp = path + ".tmp";
            state = File.Exists(temp) ? Decode(SafeRead(temp)) : null;
            if (state != null) source = LoadSource.Backup;
            return state;
        }

        public static bool Exists(string path)
        {
            return File.Exists(path) || File.Exists(path + ".bak");
        }

        public static void Delete(string path)
        {
            foreach (string p in new[] { path, path + ".bak", path + ".tmp" })
                if (File.Exists(p)) File.Delete(p);
        }

        static string SafeRead(string path)
        {
            try { return File.ReadAllText(path, Encoding.UTF8); }
            catch (Exception) { return null; }
        }
    }
}
