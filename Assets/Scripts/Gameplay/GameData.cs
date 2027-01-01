using System;
using System.Collections.Generic;
using System.IO;
using Blackout.Economy;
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
        public EmpireCatalog Balance = new EmpireCatalog();
        /// <summary>도시 id → 도시 데이터, 그 도시의 스테이지.</summary>
        public readonly Dictionary<string, Dictionary<string, object>> Cities = new Dictionary<string, Dictionary<string, object>>();
        public readonly Dictionary<string, List<LevelDef>> CityLevels = new Dictionary<string, List<LevelDef>>();
        public readonly List<LevelDef> AllLevels = new List<LevelDef>();
        public const string FirstCity = "wonju";
        public string CurrentCity { get { return State != null && Cities.ContainsKey(State.CurrentCity) ? State.CurrentCity : FirstCity; } }
        /// <summary>지금 보고 있는 도시의 스테이지.</summary>
        public List<LevelDef> Levels { get { return CityLevels[CurrentCity]; } }
        public Dictionary<string, object> City { get { return Cities[CurrentCity]; } }
        public Empire Empire { get { return State.Empire; } }
        public readonly Localizer Loc = new Localizer();
        public readonly Dictionary<string, LanguagePack> Packs = new Dictionary<string, LanguagePack>();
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

            var balance = Resources.Load<TextAsset>("Balance/empire");
            if (balance != null) Balance = EmpireCatalog.FromJson(balance.text);
            else Debug.LogError("[data] 균형 데이터 없음");
            var ids = new List<string> { FirstCity };
            foreach (CityDef def in Balance.Cities) if (!ids.Contains(def.Id)) ids.Add(def.Id);
            foreach (string cityId in ids)
            {
                var cityAsset = Resources.Load<TextAsset>("Cities/" + cityId);
                if (cityAsset == null) { Debug.LogWarning("[data] 도시 데이터 없음: " + cityId); continue; }
                Dictionary<string, object> city = Json.ParseObject(cityAsset.text);
                var levels = new List<LevelDef>();
                foreach (object id in city.Arr("stages"))
                {
                    var asset = Resources.Load<TextAsset>("Levels/" + (string)id);
                    if (asset == null) { Debug.LogError("[data] 스테이지 없음: " + id); continue; }
                    levels.Add(LevelDef.FromJson(asset.text, Catalog));
                }
                Cities[cityId] = city;
                CityLevels[cityId] = levels;
                AllLevels.AddRange(levels);
            }
            Debug.Log("[data] 언어 " + Packs.Count + "개, 도시 " + Cities.Count + "개, 스테이지 " + AllLevels.Count + "개");
        }

        /// <summary>저장 파일을 읽는다. 없거나 모두 손상됐으면 새 게임 상태를 만든다.</summary>
        public void LoadOrCreate()
        {
            try { State = SaveCodec.Load(SavePath, out LoadedFrom); }
            catch (Exception e) { Debug.LogError("[data] 저장 파일 읽기 실패: " + e.Message); State = null; }
            if (State == null) NewGame(true);
            if (State.Empire.LastCollectAt <= 0) State.Empire.LastCollectAt = State.LastSeen > 0 ? State.LastSeen : Now;
            if (!Cities.ContainsKey(State.CurrentCity)) State.CurrentCity = FirstCity;
            ApplyLanguage();
        }

        public void NewGame(bool keepSettings)
        {
            GameState old = State;
            State = new GameState { CreatedAt = Now, LastSeen = Now };
            State.Empire.LastCollectAt = Now;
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
            foreach (LevelDef l in AllLevels) if (l.Id == id) return l;
            return null;
        }

        /// <summary>스테이지 id("wonju-03")에서 도시 id 를 얻는다.</summary>
        public static string CityOf(string stageId)
        {
            int dash = stageId.LastIndexOf('-');
            return dash > 0 ? stageId.Substring(0, dash) : FirstCity;
        }

        // ── 경영과 연결되는 계산 ────────────────────────────────────────────────
        /// <summary>직원·장비·연구의 할인을 반영한 퍼즐 단가표.</summary>
        public GridCatalog StageCatalog()
        {
            Empire e = State.Empire;
            return Catalog.Scaled(e.CostFactor(Balance, "wireCost"), e.CostFactor(Balance, "mvCost"), e.CostFactor(Balance, "equipCost"), e.CostFactor(Balance, "repairCost"));
        }

        string DisasterStage { get { return State.Empire.Disaster != null ? State.Empire.Disaster.Stage : null; } }

        /// <summary>복구해서 전기를 쓰고 있는 건물들의 수요 합(kW). 재난으로 꺼진 구역은 뺀다.</summary>
        public double DemandKw()
        {
            double use = 0;
            foreach (LevelDef level in AllLevels)
            {
                if (!State.Progress.Cleared(level.Id) || level.Id == DisasterStage) continue;
                foreach (GridNode n in level.Nodes) if (n.Kind == NodeKind.Load) use += n.Demand;
            }
            return use;
        }

        public PowerFlow Flow()
        {
            return State.Empire.Flow(Balance, DemandKw(), State.Progress.IncomePerHour(AllLevels, DisasterStage));
        }

        public long PendingIncome() { return State.Empire.PendingIncome(Balance, Flow().Net, Now); }

        public long CollectIncome(double multiplier = 1)
        {
            return State.Empire.CollectIncome(Balance, Flow().Net, State.Company, Now, multiplier);
        }

        public int StarsIn(string cityId)
        {
            int total = 0;
            List<LevelDef> levels;
            if (CityLevels.TryGetValue(cityId, out levels)) foreach (LevelDef l in levels) total += State.Progress.Stars(l.Id);
            return total;
        }

        public List<string> ClearedStages()
        {
            var list = new List<string>();
            foreach (LevelDef l in AllLevels) if (State.Progress.Cleared(l.Id)) list.Add(l.Id);
            return list;
        }

        /// <summary>저장 데이터를 글자로 내보낸다(기기를 바꿀 때 옮기는 용도).</summary>
        public string ExportSave() { return Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(SaveCodec.Encode(State))); }

        /// <summary>내보낸 글자를 읽어 지금 상태를 바꾼다. 형식이 틀리거나 손상됐으면 false.</summary>
        public bool ImportSave(string text)
        {
            try
            {
                GameState loaded = SaveCodec.Decode(System.Text.Encoding.UTF8.GetString(Convert.FromBase64String((text ?? "").Trim())));
                if (loaded == null) return false;
                State = loaded;
                ApplyLanguage();
                Save();
                return true;
            }
            catch (Exception) { return false; }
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
