using System;
using System.Collections.Generic;
using System.IO;
using Blackout.Localization;
using Blackout.PowerGrid;
using Blackout.SaveSystem;
using UnityEngine;

namespace Blackout
{
    /// <summary>게임 데이터(스테이지·도시·언어팩)와 저장 파일을 읽고 쓴다.</summary>
    public sealed class GameData
    {
        public readonly GridCatalog Catalog = GridCatalog.Default();
        public readonly List<LevelDef> Levels = new List<LevelDef>();
        public readonly Localizer Loc = new Localizer();
        public readonly Dictionary<string, LanguagePack> Packs = new Dictionary<string, LanguagePack>();
        public Dictionary<string, object> City;
        public GameState State;
        public LoadSource LoadedFrom = LoadSource.None;

        string SavePath { get { return Path.Combine(Application.persistentDataPath, "blackout-save.json"); } }
        public bool HasSave { get { return SaveCodec.Exists(SavePath); } }
        public static long Now { get { return DateTimeOffset.UtcNow.ToUnixTimeSeconds(); } }
        public static string Today { get { return DateTime.Now.ToString("yyyy-MM-dd"); } }

        public void LoadStatic()
        {
            foreach (string code in Localizer.Supported)
            {
                var asset = Resources.Load<TextAsset>("Languages/" + code);
                if (asset == null) { Debug.LogError("[data] 언어팩 없음: " + code); continue; }
                try { Packs[code] = LanguagePack.FromJson(asset.text); }
                catch (Exception e) { Debug.LogError("[data] 언어팩 오류 " + code + ": " + e.Message); }
            }
            LanguagePack fallback;
            if (Packs.TryGetValue(Localizer.FallbackCode, out fallback)) Loc.SetFallback(fallback);

            var cityAsset = Resources.Load<TextAsset>("Cities/wonju");
            City = Json.ParseObject(cityAsset.text);
            foreach (object id in City.Arr("stages"))
            {
                var asset = Resources.Load<TextAsset>("Levels/" + (string)id);
                if (asset == null) { Debug.LogError("[data] 스테이지 없음: " + id); continue; }
                Levels.Add(LevelDef.FromJson(asset.text, Catalog));
            }
            Debug.Log("[data] 언어 " + Packs.Count + "개, 스테이지 " + Levels.Count + "개");
        }

        /// <summary>저장 파일을 읽는다. 없거나 모두 손상됐으면 새 게임 상태를 만든다.</summary>
        public void LoadOrCreate()
        {
            try { State = SaveCodec.Load(SavePath, out LoadedFrom); }
            catch (Exception e) { Debug.LogError("[data] 저장 파일 읽기 실패: " + e.Message); State = null; }
            if (State == null) NewGame(true);
            ApplyLanguage();
        }

        public void NewGame(bool keepSettings)
        {
            GameState old = State;
            State = new GameState { CreatedAt = Now, LastSeen = Now };
            if (keepSettings && old != null)
            {
                State.Settings.Language = old.Settings.Language;
                State.Settings.Music = old.Settings.Music; State.Settings.Sfx = old.Settings.Sfx; State.Settings.Ambient = old.Settings.Ambient;
                State.Settings.Haptics = old.Settings.Haptics; State.Settings.Graphics = old.Settings.Graphics;
                State.Settings.ReduceMotion = old.Settings.ReduceMotion; State.Settings.Rotate90 = old.Settings.Rotate90;
                State.LanguageChosen = old.LanguageChosen;
            }
        }

        public void Save()
        {
            if (State == null) return;
            State.LastSeen = Now;
            try { SaveCodec.Save(SavePath, State); }
            catch (Exception e) { Debug.LogError("[data] 저장 실패: " + e.Message); }
        }

        public void DeleteSave()
        {
            try { SaveCodec.Delete(SavePath); } catch (Exception e) { Debug.LogError("[data] 삭제 실패: " + e.Message); }
        }

        /// <summary>설정에 언어가 없으면 기기 언어를 따른다. 지원하지 않는 언어면 영어.</summary>
        public void ApplyLanguage()
        {
            string code = State.Settings.Language;
            if (string.IsNullOrEmpty(code)) code = Localizer.Match(DeviceLanguage());
            SetLanguage(code, false);
        }

        public void SetLanguage(string code, bool remember)
        {
            LanguagePack pack;
            if (!Packs.TryGetValue(code, out pack) && !Packs.TryGetValue(Localizer.FallbackCode, out pack)) return;
            if (remember) { State.Settings.Language = pack.Code; State.LanguageChosen = true; }
            Loc.SetLanguage(pack);
        }

        static string DeviceLanguage()
        {
            switch (Application.systemLanguage)
            {
                case SystemLanguage.Korean: return "ko";
                case SystemLanguage.Japanese: return "ja";
                case SystemLanguage.ChineseSimplified: return "zh-Hans";
                case SystemLanguage.ChineseTraditional: return "zh-Hant";
                case SystemLanguage.Chinese: return "zh-Hans";
                case SystemLanguage.Spanish: return "es";
                case SystemLanguage.French: return "fr";
                case SystemLanguage.German: return "de";
                case SystemLanguage.Portuguese: return "pt-BR";
                case SystemLanguage.Italian: return "it";
                case SystemLanguage.Russian: return "ru";
                case SystemLanguage.Arabic: return "ar";
                case SystemLanguage.Indonesian: return "id";
                case SystemLanguage.Vietnamese: return "vi";
                case SystemLanguage.Thai: return "th";
                case SystemLanguage.Turkish: return "tr";
                case SystemLanguage.Polish: return "pl";
                case SystemLanguage.Hindi: return "hi";
                default:
                    // 말레이어·필리핀어처럼 SystemLanguage 에 없는 언어는 기기 문화권 이름으로 가린다
                    try { return System.Globalization.CultureInfo.CurrentUICulture.Name; } catch (Exception) { return "en"; }
            }
        }

        public LevelDef Level(string id)
        {
            foreach (LevelDef l in Levels) if (l.Id == id) return l;
            return null;
        }

        public bool Unlocked(LevelDef level)
        {
            if (level.Index <= 1) return true;
            foreach (LevelDef l in Levels) if (l.Index == level.Index - 1) return State.Progress.Cleared(l.Id);
            return true;
        }

        public LevelDef NextLevel()
        {
            foreach (LevelDef l in Levels) if (!State.Progress.Cleared(l.Id)) return l;
            return null;
        }
    }
}
