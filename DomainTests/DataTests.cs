using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Blackout.Localization;
using Blackout.PowerGrid;

namespace Blackout.Tests
{
    /// <summary>실제 게임 데이터(스테이지·언어팩) 검증. 스테이지마다 기준 해답을 재생해 풀 수 있는지 확인한다.</summary>
    public static class DataTests
    {
        public static void Run(string root)
        {
            Levels(root);
            Languages(root);
        }

        static void Levels(string root)
        {
            T.Section("스테이지 데이터와 해결 가능성");
            string dir = Path.Combine(root, "Assets", "Data", "Levels", "Resources", "Levels");
            GridCatalog cat = GridCatalog.Default();
            string[] files = Directory.Exists(dir) ? Directory.GetFiles(dir, "*.json") : new string[0];
            Array.Sort(files, string.CompareOrdinal);
            T.Check(files.Length >= 10, "스테이지 10개 이상 (" + files.Length + ")");
            var report = new StringBuilder();
            report.AppendLine("| 스테이지 | 부하(필수/전체) | 예산 | 기준 해답 비용 | 별 | 다른 해답 | 빈 상태 |");
            report.AppendLine("|---|---|---|---|---|---|---|");
            foreach (string file in files)
            {
                LevelDef level = LevelDef.FromJson(File.ReadAllText(file), cat);
                string id = level.Id;
                T.Eq(Path.GetFileNameWithoutExtension(file), id, id + ": 파일 이름과 id 일치");
                int loads = 0, required = 0;
                foreach (GridNode n in level.Nodes) if (n.Kind == NodeKind.Load) { loads++; if (n.Required) required++; }
                T.Check(required > 0, id + ": 필수 부하가 있음");
                T.Check(level.Solutions.Count >= 1, id + ": 기준 해답이 있음");
                T.Check(level.RewardMoney > 0 && level.IncomePerHour > 0, id + ": 보상이 있음");

                var empty = new PuzzleSession(level, cat);
                StageOutcome none = empty.Evaluate(empty.Test(), 0);
                T.Check(!none.Success, id + ": 아무것도 안 하면 실패해야 함");

                var costs = new List<int>();
                int firstStars = 0;
                for (int k = 0; k < level.Solutions.Count; k++)
                {
                    var session = new PuzzleSession(level, cat);
                    bool ok = true;
                    foreach (Dictionary<string, object> op in level.Solutions[k])
                    {
                        ActionResult r = session.Apply(op);
                        if (!r.Ok) { ok = false; T.Check(false, id + " 해답 " + k + ": 명령 거부 " + Json.Write(op) + " → " + r.Error); break; }
                    }
                    if (!ok) continue;
                    GridReport rep = session.Test();
                    StageOutcome o = session.Evaluate(rep, 1);
                    T.Check(o.Success, id + " 해답 " + k + ": 필수 부하 전부 공급");
                    T.Check(session.Spent <= level.Budget, id + " 해답 " + k + ": 예산 이내 (" + session.Spent + "/" + level.Budget + ")");
                    if (k == 0) { firstStars = o.Stars; T.Eq(o.Stars, 3, id + ": 기준 해답은 별 3개"); }
                    costs.Add(session.Spent);
                }
                if (level.Solutions.Count > 0 && costs.Count > 0)
                    report.AppendLine("| " + id + " | " + required + "/" + loads + " | " + level.Budget + " | " + costs[0] + " | " + firstStars + " | "
                        + (level.Solutions.Count > 1 ? (level.Solutions.Count - 1) + "개" : "-") + " | 실패(정상) |");
            }
            WriteGenerated(root, "levels.md", report.ToString());
        }

        static void Languages(string root)
        {
            T.Section("20개 언어팩");
            string dir = Path.Combine(root, "Assets", "Localization", "Languages", "Resources", "Languages");
            var packs = new Dictionary<string, LanguagePack>();
            foreach (string code in Localizer.Supported)
            {
                string path = Path.Combine(dir, code + ".json");
                if (!File.Exists(path)) { T.Check(false, code + ": 언어팩 파일 없음"); continue; }
                LanguagePack pack = LanguagePack.FromJson(File.ReadAllText(path));
                T.Eq(pack.Code, code, code + ": 코드 일치");
                T.Check(!string.IsNullOrEmpty(pack.NativeName), code + ": 언어 이름 있음");
                T.Eq(pack.Rtl, code == "ar", code + ": 쓰기 방향");
                packs[code] = pack;
            }
            if (!packs.ContainsKey("ko")) return;
            LanguagePack basePack = packs["ko"];
            T.Check(basePack.Strings.Count >= 120, "기준 언어 문구 수 (" + basePack.Strings.Count + ")");
            List<LocaleIssue> issues = LocaleAudit.Run(basePack, packs.Values);
            var sb = new StringBuilder();
            sb.AppendLine("| 언어 | 코드 | 문구 | 누락 | 빈 값 | 변수 불일치 | 복수형 누락 | 남는 키 | 잘림 위험 | 검수 상태 |");
            sb.AppendLine("|---|---|---|---|---|---|---|---|---|---|");
            foreach (string code in Localizer.Supported)
            {
                if (!packs.ContainsKey(code)) continue;
                LanguagePack p = packs[code];
                int missing = LocaleAudit.Count(issues, code, "missing"), empty = LocaleAudit.Count(issues, code, "empty"), ph = LocaleAudit.Count(issues, code, "placeholder"),
                    plural = LocaleAudit.Count(issues, code, "plural"), extra = LocaleAudit.Count(issues, code, "extra"), overflow = LocaleAudit.Count(issues, code, "overflow");
                T.Check(missing == 0 && empty == 0, code + ": 번역 누락 없음 (누락 " + missing + ", 빈 값 " + empty + ")");
                T.Check(ph == 0, code + ": 변수 자리 일치 (" + ph + ")");
                T.Check(plural == 0, code + ": 복수형 갈래 완비 (" + plural + ")");
                T.Check(extra == 0, code + ": 남는 키 없음 (" + extra + ")");
                sb.AppendLine("| " + p.NativeName + " | " + code + " | " + (p.Strings.Count + p.Plurals.Count) + " | " + missing + " | " + empty + " | " + ph + " | " + plural + " | " + extra + " | " + overflow
                    + " | " + (p.Review == "native" ? "원어민 검수" : p.Review == "author" ? "작성 언어" : p.Review == "terms" ? "초안 + 핵심 용어 현지 자료 대조(원어민 검수 필요)" : "기계번역 초안(검수 필요)") + " |");
            }
            sb.AppendLine();
            bool any = false;
            foreach (LocaleIssue i in issues)
            {
                if (i.Kind != "overflow") continue;
                if (!any) { sb.AppendLine("잘림 위험 문구(화면에서는 글자 크기를 자동으로 줄여 표시):"); sb.AppendLine(); any = true; }
                sb.AppendLine("- `" + i.Language + "` `" + i.Key + "` " + i.Detail);
            }
            WriteGenerated(root, "localization-audit.md", sb.ToString());

            // 스테이지·힌트가 쓰는 번역 키가 실제로 있는지
            var loc = new Localizer();
            loc.SetLanguage(basePack);
            string levels = Path.Combine(root, "Assets", "Data", "Levels", "Resources", "Levels");
            if (Directory.Exists(levels))
                foreach (string file in Directory.GetFiles(levels, "*.json"))
                {
                    LevelDef level = LevelDef.FromJson(File.ReadAllText(file), GridCatalog.Default());
                    T.Check(loc.Has("stage." + level.Id + ".title") && loc.Has("stage." + level.Id + ".brief"), level.Id + ": 제목·설명 번역 키");
                    foreach (string hint in level.Hints) T.Check(loc.Has(hint), level.Id + ": 힌트 키 " + hint);
                }
        }

        static void WriteGenerated(string root, string name, string text)
        {
            string dir = Path.Combine(root, "Docs", "generated");
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, name), text);
        }
    }
}
