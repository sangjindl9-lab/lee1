using System;
using System.Collections.Generic;
using Blackout.Economy;
using Blackout.Missions;

namespace Blackout.SaveSystem
{
    public sealed class Settings
    {
        public string Language = "";         // 비어 있으면 기기 언어를 따른다
        public double Music = 0.7, Sfx = 0.9, Ambient = 0.6;
        public bool Haptics = true;
        public string Graphics = "auto";     // auto, low, medium, high, ultra
        public bool ReduceMotion;
        public bool Rotate90;                // 카메라를 90도 단위로만 회전
        public bool BatterySaver;
        public bool ShowFps;                 // 화면 구석에 초당 프레임 수를 표시
        public string AnalyticsConsent = "unknown";   // unknown, granted, denied
        public string AdsConsent = "unknown";
    }

    /// <summary>저장되는 게임 상태 전체.</summary>
    public sealed class GameState
    {
        public const int CurrentVersion = 3;
        public int Version = CurrentVersion;
        public long CreatedAt;
        public long LastSeen;                // 마지막으로 게임을 본 시각(유닉스 초) — 오프라인 수익 계산용
        public bool TutorialDone;
        public bool LanguageChosen;
        public string CurrentCity = "wonju";
        public readonly Settings Settings = new Settings();
        public readonly Company Company = new Company();
        public readonly GameProgress Progress = new GameProgress();
        public Empire Empire = new Empire();

        public Dictionary<string, object> ToJson()
        {
            var stages = new Dictionary<string, object>();
            foreach (KeyValuePair<string, StageRecord> kv in Progress.Stages)
                stages[kv.Key] = new Dictionary<string, object> { { "stars", kv.Value.Stars }, { "best", kv.Value.BestSpent }, { "clears", kv.Value.Clears } };
            var ledger = new List<object>();
            foreach (LedgerEntry e in Company.Ledger)
                ledger.Add(new Dictionary<string, object> { { "t", e.Time }, { "r", e.Reason }, { "a", e.Amount } });
            return new Dictionary<string, object>
            {
                { "version", Version },
                { "createdAt", CreatedAt },
                { "lastSeen", LastSeen },
                { "tutorialDone", TutorialDone },
                { "languageChosen", LanguageChosen },
                { "city", CurrentCity },
                { "settings", new Dictionary<string, object>
                    {
                        { "language", Settings.Language }, { "music", Settings.Music }, { "sfx", Settings.Sfx }, { "ambient", Settings.Ambient },
                        { "haptics", Settings.Haptics }, { "graphics", Settings.Graphics }, { "reduceMotion", Settings.ReduceMotion },
                        { "rotate90", Settings.Rotate90 }, { "batterySaver", Settings.BatterySaver }, { "showFps", Settings.ShowFps },
                        { "analyticsConsent", Settings.AnalyticsConsent }, { "adsConsent", Settings.AdsConsent },
                    } },
                { "company", new Dictionary<string, object> { { "money", Company.Money }, { "gems", Company.Gems }, { "xp", Company.Xp }, { "ledger", ledger } } },
                { "progress", new Dictionary<string, object> { { "stages", stages }, { "dailyDay", Progress.DailyDay }, { "lastDaily", Progress.LastDailyDate } } },
                { "empire", Empire.ToJson() },
            };
        }

        public static GameState FromJson(Dictionary<string, object> o)
        {
            o = Migrations.Upgrade(o);
            var s = new GameState
            {
                Version = CurrentVersion,
                CreatedAt = o.Long("createdAt"),
                LastSeen = o.Long("lastSeen"),
                TutorialDone = o.Bool("tutorialDone"),
                LanguageChosen = o.Bool("languageChosen"),
                CurrentCity = o.Str("city", "wonju"),
            };
            Dictionary<string, object> set = o.Obj("settings");
            if (set != null)
            {
                s.Settings.Language = set.Str("language", "");
                s.Settings.Music = Clamp01(set.Num("music", 0.7));
                s.Settings.Sfx = Clamp01(set.Num("sfx", 0.9));
                s.Settings.Ambient = Clamp01(set.Num("ambient", 0.6));
                s.Settings.Haptics = set.Bool("haptics", true);
                s.Settings.Graphics = set.Str("graphics", "auto");
                s.Settings.ReduceMotion = set.Bool("reduceMotion");
                s.Settings.Rotate90 = set.Bool("rotate90");
                s.Settings.BatterySaver = set.Bool("batterySaver");
                s.Settings.ShowFps = set.Bool("showFps");
                s.Settings.AnalyticsConsent = set.Str("analyticsConsent", "unknown");
                s.Settings.AdsConsent = set.Str("adsConsent", "unknown");
            }
            Dictionary<string, object> company = o.Obj("company");
            if (company != null)
            {
                s.Company.Money = Math.Max(0, company.Long("money", 500));
                s.Company.Gems = Math.Max(0, company.Long("gems"));
                s.Company.Xp = Math.Max(0, company.Int("xp"));
                foreach (object item in company.Arr("ledger"))
                {
                    var e = (Dictionary<string, object>)item;
                    s.Company.Ledger.Add(new LedgerEntry { Time = e.Long("t"), Reason = e.Str("r", ""), Amount = e.Long("a") });
                }
            }
            Dictionary<string, object> progress = o.Obj("progress");
            if (progress != null)
            {
                s.Progress.DailyDay = Math.Max(0, progress.Int("dailyDay")) % GameProgress.DailyMoney.Length;
                s.Progress.LastDailyDate = progress.Str("lastDaily", "");
                Dictionary<string, object> stages = progress.Obj("stages");
                if (stages != null)
                    foreach (KeyValuePair<string, object> kv in stages)
                    {
                        var r = (Dictionary<string, object>)kv.Value;
                        s.Progress.Stages[kv.Key] = new StageRecord
                        {
                            Stars = Math.Max(0, Math.Min(3, r.Int("stars"))),
                            BestSpent = r.Int("best", -1),
                            Clears = Math.Max(0, r.Int("clears")),
                        };
                    }
            }
            s.Empire = Empire.FromJson(o.Obj("empire"));
            return s;
        }

        static double Clamp01(double v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
    }

    /// <summary>이전 버전 저장 데이터를 현재 구조로 올린다. 버전마다 한 단계씩 적용한다.</summary>
    public static class Migrations
    {
        public static Dictionary<string, object> Upgrade(Dictionary<string, object> o)
        {
            int version = o.Int("version", 1);
            if (version > GameState.CurrentVersion) throw new FormatException("더 새로운 버전의 저장 데이터입니다: " + version);
            if (version < 2)
            {
                // v1: 자금이 최상위 "money" 에 있었고 설정 묶음이 없었다.
                var company = o.Obj("company") ?? new Dictionary<string, object>();
                if (o.ContainsKey("money")) { company["money"] = o["money"]; o.Remove("money"); }
                o["company"] = company;
                if (o.Obj("settings") == null)
                    o["settings"] = new Dictionary<string, object> { { "language", o.Str("language", "") } };
                o.Remove("language");
                version = 2;
            }
            if (version < 3)
            {
                // v2: 경영(직원·연구·발전소·통계)이 없었다. 이미 딴 별과 복구 횟수를 통계로 옮겨 업적·순위가 0 에서 시작하지 않게 한다.
                long stars = 0, cleared = 0;
                Dictionary<string, object> progress = o.Obj("progress");
                Dictionary<string, object> stages = progress != null ? progress.Obj("stages") : null;
                if (stages != null)
                    foreach (KeyValuePair<string, object> kv in stages)
                    {
                        var r = kv.Value as Dictionary<string, object>;
                        int st = r.Int("stars");
                        if (st > 0) { stars += st; cleared++; }
                    }
                if (o.Obj("empire") == null)
                    o["empire"] = new Dictionary<string, object> { { "stats", new Dictionary<string, object> { { "starsEarned", (double)stars }, { "stagesCleared", (double)cleared } } } };
                version = 3;
            }
            o["version"] = version;
            return o;
        }
    }
}
