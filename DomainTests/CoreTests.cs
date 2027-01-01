using System;
using System.Collections.Generic;
using System.IO;
using Blackout.Economy;
using Blackout.Localization;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.SaveSystem;

namespace Blackout.Tests
{
    public static class CoreTests
    {
        static readonly GridCatalog Cat = GridCatalog.Default();

        // 테스트용 스테이지를 JSON 으로 만들어 실제 읽기 코드까지 함께 검증한다.
        static PuzzleSession Session(string nodes, string lines, int budget = 100000, string extra = "")
        {
            string json = "{\"id\":\"t\",\"budget\":" + budget + ",\"nodes\":[" + nodes + "],\"lines\":[" + lines + "]" + extra + "}";
            return new PuzzleSession(LevelDef.FromJson(json, Cat), Cat);
        }

        static string Src(string id, double x, double z, double cap, string level = "mv")
        { return "{\"id\":\"" + id + "\",\"kind\":\"source\",\"x\":" + x + ",\"z\":" + z + ",\"cap\":" + cap + ",\"level\":\"" + level + "\"}"; }
        static string Tx(string id, double x, double z, string equip = "tx50")
        { return "{\"id\":\"" + id + "\",\"kind\":\"transformer\",\"x\":" + x + ",\"z\":" + z + ",\"equip\":\"" + equip + "\"}"; }
        static string Pole(string id, double x, double z)
        { return "{\"id\":\"" + id + "\",\"kind\":\"pole\",\"x\":" + x + ",\"z\":" + z + "}"; }
        static string Slot(string id, double x, double z)
        { return "{\"id\":\"" + id + "\",\"kind\":\"slot\",\"x\":" + x + ",\"z\":" + z + "}"; }
        static string Load(string id, double x, double z, double demand, bool required = true, int priority = 0, string level = "lv")
        { return "{\"id\":\"" + id + "\",\"kind\":\"load\",\"x\":" + x + ",\"z\":" + z + ",\"demand\":" + demand + ",\"required\":" + (required ? "true" : "false") + ",\"priority\":" + priority + ",\"level\":\"" + level + "\"}"; }
        static string Ln(string id, string a, string b, string wire, string state = "ok", string sw = "none")
        { return "{\"id\":\"" + id + "\",\"a\":\"" + a + "\",\"b\":\"" + b + "\",\"wire\":\"" + wire + "\",\"state\":\"" + state + "\",\"switch\":\"" + sw + "\"}"; }

        public static void Run()
        {
            JsonTests();
            SolverTests();
            SessionTests();
            StarTests();
            ProgressTests();
            SaveTests();
            LocalizationTests();
        }

        static void JsonTests()
        {
            T.Section("JSON 읽기·쓰기");
            var o = Json.ParseObject("{\"a\":1,\"b\":[true,false,null,\"x\\n\\u00e9\"],\"c\":{\"d\":-2.5e1},\"한글\":\"값\"}");
            T.Eq(o.Int("a"), 1, "정수");
            T.Eq(o.Arr("b").Count, 4, "배열 길이");
            T.Eq((string)o.Arr("b")[3], "x\né", "이스케이프");
            T.Near(o.Obj("c").Num("d"), -25, "지수 표기");
            T.Eq(o.Str("한글"), "값", "유니코드 키");
            string again = Json.Write(Json.Parse(Json.Write(o)));
            T.Eq(again, Json.Write(o), "다시 써도 같음");
            bool threw = false;
            try { Json.Parse("{\"a\":}"); } catch (FormatException) { threw = true; }
            T.Check(threw, "잘못된 JSON 은 오류");
            threw = false;
            try { Json.Parse("[1,2] x"); } catch (FormatException) { threw = true; }
            T.Check(threw, "뒤에 남은 글자는 오류");
        }

        static void SolverTests()
        {
            T.Section("발전량·소비량 계산과 연결 판정");
            var s = Session(
                Src("src", 0, 0, 500) + "," + Tx("tx", 50, 0) + "," + Load("h1", 60, 10, 5) + "," + Load("h2", 60, -10, 5) + "," + Load("h3", 80, 0, 5),
                Ln("m1", "src", "tx", "mv") + "," + Ln("a", "tx", "h1", "lv") + "," + Ln("b", "tx", "h2", "lv"));
            GridReport r = s.Test();
            T.Eq(r.StatusOf("h1"), LoadStatus.Powered, "연결된 주택 공급");
            T.Eq(r.StatusOf("h3"), LoadStatus.Disconnected, "선이 없는 주택은 미연결");
            T.Check(!r.AllRequiredPowered, "필수 부하가 남으면 실패");
            T.Near(r.TotalDemand, 15, "총 수요");
            T.Near(r.Served, 10, "공급량");
            T.Near(r.LineFlow["m1"], 10, "특고압 선로 통과 전력");
            T.Near(r.NodeFlow["tx"], 10, "변압기 통과 전력");
            T.Near(r.NodeFlow["src"], 10, "전원 출력");
            T.Near(r.LineUtil["a"], 5.0 / 60, "저압선 이용률");
            T.Check(s.BuildLine("tx", "h3", "lv").Ok, "세 번째 주택 연결");
            r = s.Test();
            T.Check(r.AllRequiredPowered && r.AllPowered, "모두 연결하면 성공");
            T.Check(r.EnergizeDistance["h3"] > r.EnergizeDistance["tx"], "전원에서 먼 설비일수록 거리가 길다");
            T.Near(r.EnergizeDistance["tx"], 50, "변압기까지 거리");
            T.Check(r.LiveLines.Contains("m1") && r.LiveLines.Contains("a"), "전기가 들어온 선로 목록");

            T.Section("과부하 판정");
            // 변압기 50kW 에 10kW 주택 6채 → 5채만 공급, 병목은 변압기
            string nodes = Src("src", 0, 0, 500) + "," + Tx("tx", 30, 0);
            string lines = Ln("m1", "src", "tx", "mv");
            for (int i = 1; i <= 6; i++) { nodes += "," + Load("h" + i, 40 + i, 5, 10, true, i == 6 ? 5 : 0); lines += "," + Ln("l" + i, "tx", "h" + i, "lv"); }
            r = Session(nodes, lines).Test();
            T.Eq(r.PoweredCount, 5, "용량만큼만 공급");
            T.Eq(r.StatusOf("h6"), LoadStatus.Powered, "우선순위 높은 부하가 먼저");
            T.Eq(r.StatusOf("h5"), LoadStatus.Overload, "마지막 부하는 과부하로 탈락");
            T.Check(r.Bottlenecks.Contains("tx"), "병목으로 변압기를 지목");
            T.Near(r.MaxUtil, 1.0, "변압기 이용률 100%");

            // 저압선 60kW 한 가닥에 10kW 7채 → 6채만 공급, 병목은 그 선로
            nodes = Src("src", 0, 0, 500) + "," + Tx("tx", 30, 0, "tx100") + "," + Pole("p", 60, 0);
            lines = Ln("m1", "src", "tx", "mv") + "," + Ln("trunk", "tx", "p", "lv");
            for (int i = 1; i <= 7; i++) { nodes += "," + Load("h" + i, 65 + i, 5, 10); lines += "," + Ln("l" + i, "p", "h" + i, "lv"); }
            r = Session(nodes, lines).Test();
            T.Eq(r.PoweredCount, 6, "선로 용량만큼만 공급");
            T.Check(r.Bottlenecks.Contains("trunk") && !r.Bottlenecks.Contains("tx"), "병목으로 간선을 지목");
            T.Eq(r.StatusOf("h7"), LoadStatus.Overload, "선로 과부하");

            // 같은 구성에서 굵은 전선으로 바꾸면 해결
            r = Session(nodes, lines.Replace(Ln("trunk", "tx", "p", "lv"), Ln("trunk", "tx", "p", "lvh"))).Test();
            T.Check(r.AllPowered, "굵은 전선이면 모두 공급");

            // 두 갈래로 나눠 보내기(망 구조): 60 + 60 경로로 100kW
            nodes = Src("src", 0, 0, 500) + "," + Tx("tx", 30, 0, "tx300") + "," + Pole("pa", 50, 15) + "," + Pole("pb", 50, -15) + "," + Pole("pc", 70, 0) + "," + Load("big", 90, 0, 100);
            lines = Ln("m1", "src", "tx", "mv") + "," + Ln("a1", "tx", "pa", "lv") + "," + Ln("a2", "pa", "pc", "lv") + "," + Ln("b1", "tx", "pb", "lv") + "," + Ln("b2", "pb", "pc", "lv") + "," + Ln("svc", "pc", "big", "lvh");
            r = Session(nodes, lines).Test();
            T.Check(r.AllPowered, "두 경로로 나눠 공급");
            T.Near(r.LineFlow["a1"] + r.LineFlow["b1"], 100, "두 경로 합계가 수요와 같음");
            T.Check(r.LineFlow["a1"] <= 60 + 1e-6 && r.LineFlow["b1"] <= 60 + 1e-6, "각 경로가 허용 용량 이내");

            T.Section("공급 부족 판정");
            nodes = Src("gen", 0, 0, 20, "lv") + "," + Load("h1", 10, 0, 10) + "," + Load("h2", 0, 10, 10) + "," + Load("h3", -10, 0, 10, false);
            lines = Ln("a", "gen", "h1", "lv") + "," + Ln("b", "gen", "h2", "lv") + "," + Ln("c", "gen", "h3", "lv");
            r = Session(nodes, lines).Test();
            T.Eq(r.PoweredCount, 2, "발전 용량만큼만 공급");
            T.Eq(r.StatusOf("h3"), LoadStatus.Shortage, "선택 부하는 공급 부족으로 탈락");
            T.Check(r.ExhaustedSources.Contains("gen"), "용량을 다 쓴 전원 표시");
            T.Check(r.AllRequiredPowered && !r.AllPowered, "필수 부하만 충족");
            T.Near(r.TotalCapacity, 20, "총 발전 용량");

            T.Section("단선 복구와 고장 구간 분리");
            // 전원A - p1 =(고장, 개폐기)= p2 - tx - 주택,  전원B -(연계 개폐기 열림)- p2
            nodes = Src("A", 0, 0, 500) + "," + Pole("p1", 40, 0) + "," + Pole("p2", 80, 0) + "," + Tx("tx", 120, 0) + "," + Load("h", 130, 5, 8) + "," + Src("B", 80, 50, 500);
            lines = Ln("f0", "A", "p1", "mv") + "," + Ln("bad", "p1", "p2", "mv", "fault", "closed") + "," + Ln("f2", "p2", "tx", "mv") + "," + Ln("tie", "B", "p2", "mv", "ok", "open") + "," + Ln("svc", "tx", "h", "lv");
            s = Session(nodes, lines);
            r = s.Test();
            T.Eq(r.StatusOf("h"), LoadStatus.Fault, "고장 선로가 살아 있으면 보호장치가 구간을 끊음");
            T.Check(r.TrippedLines.Contains("bad"), "고장 선로 표시");
            T.Check(s.ToggleSwitch("bad").Ok, "고장 구간 개폐기 개방");
            r = s.Test();
            T.Eq(r.StatusOf("h"), LoadStatus.Disconnected, "분리만 하면 정전 구간은 아직 미연결");
            T.Check(s.ToggleSwitch("tie").Ok, "연계 개폐기 투입");
            r = s.Test();
            T.Eq(r.StatusOf("h"), LoadStatus.Powered, "예비 전력망으로 재공급");
            T.Near(r.NodeFlow["B"], 8, "예비 전원이 공급");
            T.Near(r.NodeFlow["A"], 0, "원래 전원은 공급하지 않음");
            // 수리로도 해결 가능
            s = Session(nodes, lines);
            T.Check(s.Repair("bad").Ok, "고장 선로 수리");
            T.Eq(s.Test().StatusOf("h"), LoadStatus.Powered, "수리하면 원래 경로로 공급");
            T.Eq(s.Spent, Cat.RepairCost(40), "수리비 계산");
            T.Eq(s.Repair("bad").Error, GridError.NotFaulted, "멀쩡한 선로는 수리 불가");
            // 저압 쪽 고장은 그 변압기 아래만 끊는다
            nodes = Src("A", 0, 0, 500) + "," + Tx("t1", 30, 0) + "," + Tx("t2", 30, 30) + "," + Load("h1", 40, 0, 5) + "," + Load("h2", 40, 30, 5) + "," + Pole("p", 50, 10);
            lines = Ln("m1", "A", "t1", "mv") + "," + Ln("m2", "A", "t2", "mv") + "," + Ln("s1", "t1", "h1", "lv") + "," + Ln("s2", "t2", "h2", "lv") + "," + Ln("badlv", "t1", "p", "lv", "fault");
            r = Session(nodes, lines).Test();
            T.Eq(r.StatusOf("h1"), LoadStatus.Fault, "저압 고장은 같은 변압기 아래를 끊음");
            T.Eq(r.StatusOf("h2"), LoadStatus.Powered, "다른 변압기 쪽은 영향 없음");
        }

        static void SessionTests()
        {
            T.Section("연결 규칙·자재·예산");
            var s = Session(
                Src("src", 0, 0, 500) + "," + Tx("tx", 30, 0) + "," + Load("h1", 50, 0, 5) + "," + Load("far", 100, 0, 5) + "," + Slot("s1", 70, 0) + "," + Load("fac", 30, 40, 80, true, 0, "mv"),
                Ln("m1", "src", "tx", "mv"), 700, ",\"stock\":{\"lv\":45}");
            T.Eq(s.BuildLine("tx", "far", "lv").Error, GridError.TooLong, "경간 초과");
            T.Eq(s.BuildLine("tx", "tx", "lv").Error, GridError.SameNode, "같은 설비끼리 연결 불가");
            T.Eq(s.BuildLine("tx", "nope", "lv").Error, GridError.UnknownNode, "없는 설비");
            T.Eq(s.BuildLine("tx", "s1", "lv").Error, GridError.NotEquipped, "빈 자리에는 연결 불가");
            T.Eq(s.BuildLine("src", "h1", "lv").Error, GridError.LevelMismatch, "특고압 전원에 저압선 불가");
            T.Eq(s.BuildLine("tx", "h1", "mv").Error, GridError.LevelMismatch, "저압 수용가에 특고압선 불가");
            T.Eq(s.BuildLine("tx", "fac", "lv").Error, GridError.LevelMismatch, "특고압 수용가에 저압선 불가");
            ActionResult a = s.BuildLine("tx", "h1", "lv");
            T.Check(a.Ok, "정상 연결");
            T.Eq(a.Cost, 240, "선로 비용 = 길이 × 단가");
            T.Eq(s.Spent, 240, "지출 합계");
            T.Eq(s.BuildLine("h1", "tx", "lv").Error, GridError.Duplicate, "같은 선로 중복 불가");
            T.Check(s.Equip("s1", "pole").Ok, "빈 자리에 전주 설치");
            T.Eq(s.Spent, 390, "전주 비용 반영");
            T.Eq(s.Equip("s1", "pole").Error, GridError.SlotOccupied, "이미 설치된 자리");
            T.Eq(s.BuildLine("s1", "h1", "lv").Error, GridError.LoadAlreadyConnected, "건물 인입선은 하나");
            T.Eq(s.BuildLine("s1", "far", "lv").Error, GridError.NoStock, "전선 재고 부족(45m 중 20m 사용, 30m 필요)");
            T.Eq(s.BuildLine("tx", "fac", "mv").Error, GridError.NoBudget, "예산 부족");
            T.Near(s.Used("lv"), 20, "전선 사용량");
            T.Eq(s.Unequip("tx").Error, GridError.FixedCannotRemove, "기존 설비는 철거 불가");
            T.Eq(s.RemoveLine("m1").Error, GridError.FixedCannotRemove, "기존 선로는 철거 불가");
            T.Check(s.RemoveLine(a.Id).Ok, "내가 놓은 선로 철거");
            T.Eq(s.Spent, 150, "철거하면 전액 환급");
            T.Check(s.Undo(), "되돌리기");
            T.Eq(s.Spent, 390, "되돌리면 지출도 복원");
            T.Eq(s.Lines.Count, 2, "되돌리면 선로도 복원");
            T.Check(s.Undo() && s.Undo() && !s.Undo(), "처음 상태까지 되돌리기");
            T.Eq(s.Spent, 0, "처음 상태의 지출은 0");
            T.Eq(s.Node("s1").Kind, NodeKind.Slot, "전주를 되돌리면 빈 자리");
            T.Eq(s.ToggleSwitch("m1").Error, GridError.NoSwitch, "개폐기 없는 선로");

            s = Session(Src("src", 0, 0, 500) + "," + Slot("s1", 30, 0) + "," + Load("h1", 50, 0, 5), "", 5000, ",\"wires\":[\"lv\",\"mv\"],\"equips\":[\"tx50\"]");
            T.Eq(s.Equip("s1", "tx100").Error, GridError.NotAllowed, "이 스테이지에 없는 설비");
            T.Eq(s.BuildLine("src", "s1", "lvh").Error, GridError.NotAllowed, "이 스테이지에 없는 전선");
            T.Check(s.Equip("s1", "tx50").Ok && s.BuildLine("src", "s1", "mv").Ok && s.BuildLine("s1", "h1", "lv").Ok, "변압기 설치 후 연결");
            T.Check(s.Test().AllPowered, "설치한 변압기로 공급");
            T.Eq(s.Unequip("s1").Error, GridError.HasLines, "선이 걸린 설비는 철거 불가");
            T.Eq(s.Apply(Json.ParseObject("{\"op\":\"line\",\"a\":\"src\",\"b\":\"h1\",\"wire\":\"lv\"}")).Error, GridError.LevelMismatch, "데이터 명령도 같은 규칙");
        }

        static void StarTests()
        {
            T.Section("스테이지 성공·실패와 별점");
            string extra = ",\"timeLimit\":60,\"stars\":{\"saving\":{\"type\":\"budget\",\"max\":300},\"bonus\":[{\"type\":\"optional\"},{\"type\":\"maxUtil\",\"max\":0.5}]}";
            string nodes = Src("gen", 0, 0, 100, "lv") + "," + Pole("p", 15, 0) + "," + Load("h1", 25, 0, 10) + "," + Load("h2", 15, 15, 10, false);
            var s = Session(nodes, "", 2000, extra);
            StageOutcome o = s.Evaluate(s.Test(), 10);
            T.Check(!o.Success && o.Stars == 0, "아무것도 안 하면 실패");
            s.BuildLine("gen", "p", "lvh"); s.BuildLine("p", "h1", "lv");
            o = s.Evaluate(s.Test(), 10);
            T.Check(o.Success, "필수 부하 공급 시 성공");
            T.Eq(s.Spent, 480, "지출");
            T.Eq(o.Stars, 1, "예산 초과면 별 1개");
            s.Undo(); s.Undo();
            s.BuildLine("gen", "h1", "lv");
            o = s.Evaluate(s.Test(), 10);
            T.Eq(o.Stars, 2, "예산 절감하면 별 2개(선택 부하 미공급)");
            T.Check(o.SavingMet && !o.BonusMet[0] && o.BonusMet[1], "조건별 달성 여부");
            var s2 = Session(nodes, "", 2000, extra.Replace("\"max\":300", "\"max\":700"));
            s2.BuildLine("gen", "h1", "lv"); s2.BuildLine("gen", "p", "lv"); s2.BuildLine("p", "h2", "lv");
            o = s2.Evaluate(s2.Test(), 10);
            T.Eq(o.Stars, 3, "추가 목표까지 달성하면 별 3개");
            o = s2.Evaluate(s2.Test(), 61);
            T.Check(!o.Success && o.TimedOut && o.Stars == 0, "제한 시간 초과는 실패");
        }

        static void ProgressTests()
        {
            T.Section("자금 계산과 중복 보상 방지");
            var level = LevelDef.FromJson("{\"id\":\"w1\",\"budget\":1,\"nodes\":[],\"lines\":[],\"reward\":{\"money\":1000,\"xp\":40,\"incomePerHour\":120}}", Cat);
            var company = new Company();
            var progress = new GameProgress();
            long start = company.Money;
            StageReward rw = progress.Complete(level, new StageOutcome { Success = false }, company, 1);
            T.Eq(company.Money, start, "실패하면 보상 없음");
            rw = progress.Complete(level, new StageOutcome { Success = true, Stars = 1, Spent = 500 }, company, 2);
            T.Check(rw.FirstClear && rw.Money == 1000, "첫 복구는 공사대금 전액");
            T.Eq(company.Money, start + 1000, "자금 반영");
            rw = progress.Complete(level, new StageOutcome { Success = true, Stars = 1, Spent = 500 }, company, 3);
            T.Eq(rw.Money, 100L, "같은 별로 다시 깨면 유지보수 대금 10%만");
            rw = progress.Complete(level, new StageOutcome { Success = true, Stars = 3, Spent = 300 }, company, 4);
            T.Eq(rw.Money, 100L + 500L, "새로 딴 별 2개만큼만 추가 지급");
            rw = progress.Complete(level, new StageOutcome { Success = true, Stars = 3, Spent = 300 }, company, 5);
            T.Eq(rw.Money, 100L, "이미 받은 별 보상은 다시 주지 않음");
            T.Eq(progress.Stars("w1"), 3, "최고 별 기록");
            T.Eq(progress.Record("w1").BestSpent, 300, "최소 지출 기록");
            T.Eq(progress.IncomePerHour(new[] { level }), 144L, "시간당 수익(별 3개 보정)");
            T.Check(!company.Spend(company.Money + 1, "x", 6), "자금보다 큰 지출은 거부");
            long before = company.Money;
            T.Check(company.Spend(300, "x", 7) && company.Money == before - 300, "지출 반영");
            long sum = 500;
            foreach (LedgerEntry e in company.Ledger) sum += e.Amount;
            T.Eq(sum, company.Money, "장부 합계 = 보유 자금");
            company.Xp = Company.XpForLevel(5);
            T.Check(company.Level == 5 && company.Tier == 2, "경험치에 따른 레벨과 회사 단계");

            T.Section("출석 보상");
            T.Eq(progress.ClaimDaily("2027-01-02", company, 8), 200L, "첫날 보상");
            T.Eq(progress.ClaimDaily("2027-01-02", company, 9), 0L, "같은 날 두 번 받을 수 없음");
            T.Eq(progress.ClaimDaily("2027-01-05", company, 10), 300L, "며칠 건너뛰어도 다음 칸부터 이어짐");

            T.Section("오프라인 보상");
            double hours;
            T.Eq(OfflineIncome.Compute(120, 1000, 1000 + 1800, out hours), 60L, "30분 수익");
            T.Eq(OfflineIncome.Compute(120, 1000, 1000 + 3600 * 30, out hours), 480L, "최대 4시간까지만 누적");
            T.Near(hours, 4, "누적 시간 상한");
            T.Eq(OfflineIncome.Compute(120, 5000, 1000, out hours), 0L, "시계를 되돌리면 0");
            T.Eq(OfflineIncome.Compute(120, 0, 99999, out hours), 0L, "처음 실행은 0");
        }

        static void SaveTests()
        {
            T.Section("저장 및 불러오기");
            var state = new GameState { CreatedAt = 100, LastSeen = 200, TutorialDone = true, LanguageChosen = true };
            state.Settings.Language = "ja"; state.Settings.Music = 0.25; state.Settings.Haptics = false; state.Settings.Graphics = "high";
            state.Company.Earn(1234, "ledger.contract", 150);
            state.Company.Xp = 77;
            state.Progress.Stages["wonju-01"] = new StageRecord { Stars = 2, BestSpent = 321, Clears = 4 };
            state.Progress.ClaimDaily("2027-01-02", state.Company, 160);
            string text = SaveCodec.Encode(state);
            GameState back = SaveCodec.Decode(text);
            T.Check(back != null, "읽기 성공");
            T.Eq(SaveCodec.Encode(back), text, "불러온 뒤 다시 저장하면 같은 내용");
            T.Check(back.Settings.Language == "ja" && back.Company.Money == state.Company.Money && back.Progress.Stars("wonju-01") == 2, "값 보존");
            T.Eq(back.Company.Ledger.Count, 2, "장부 보존");

            T.Section("저장 파일 손상 복구");
            string tampered = text.Replace("\\\"money\\\":1934", "\\\"money\\\":999999");
            T.Check(tampered != text && SaveCodec.Decode(tampered) == null, "내용을 고치면 해시 불일치로 거부");
            T.Check(SaveCodec.Decode("garbage") == null && SaveCodec.Decode("") == null && SaveCodec.Decode(null) == null, "깨진 파일은 거부");
            string dir = Path.Combine(Path.GetTempPath(), "blackout-test-" + Guid.NewGuid().ToString("N"));
            string path = Path.Combine(dir, "save.json");
            LoadSource source;
            T.Check(SaveCodec.Load(path, out source) == null && source == LoadSource.None, "파일이 없으면 null");
            SaveCodec.Save(path, state);
            state.Company.Earn(1, "x", 170);
            SaveCodec.Save(path, state);
            T.Check(File.Exists(path + ".bak") && !File.Exists(path + ".tmp"), "이전 저장본을 백업으로 보관, 임시 파일 정리");
            GameState loaded = SaveCodec.Load(path, out source);
            T.Check(source == LoadSource.Main && loaded.Company.Money == state.Company.Money, "정상 파일 읽기");
            File.WriteAllText(path, "{ broken");
            loaded = SaveCodec.Load(path, out source);
            T.Check(source == LoadSource.Backup && loaded != null && loaded.Company.Money == state.Company.Money - 1, "손상되면 백업에서 복구");
            SaveCodec.Save(path, state);
            T.Check(SaveCodec.Decode(File.ReadAllText(path + ".bak")) != null, "손상본이 좋은 백업을 덮어쓰지 않음");
            // 저장 도중 강제 종료: 임시 파일만 남은 상황
            SaveCodec.Delete(path);
            File.WriteAllText(path + ".tmp", SaveCodec.Encode(state));
            loaded = SaveCodec.Load(path, out source);
            T.Check(loaded != null, "강제 종료로 임시 파일만 남아도 복구");
            SaveCodec.Delete(path);
            T.Check(!SaveCodec.Exists(path), "저장 데이터 삭제");
            Directory.Delete(dir, true);

            T.Section("저장 데이터 버전 이전");
            var v1 = Json.ParseObject("{\"version\":1,\"money\":4321,\"language\":\"de\",\"progress\":{\"stages\":{\"wonju-01\":{\"stars\":3,\"best\":10,\"clears\":1}}}}");
            GameState up = GameState.FromJson(v1);
            T.Check(up.Company.Money == 4321 && up.Settings.Language == "de" && up.Progress.Stars("wonju-01") == 3 && up.Version == GameState.CurrentVersion, "v1 → 현재 버전");
            bool threw = false;
            try { GameState.FromJson(Json.ParseObject("{\"version\":999}")); } catch (FormatException) { threw = true; }
            T.Check(threw, "더 새로운 버전의 저장 데이터는 거부");
        }

        static LanguagePack Pack(string code, string strings)
        {
            return LanguagePack.FromJson("{\"meta\":{\"code\":\"" + code + "\",\"name\":\"n\",\"english\":\"e\"},\"strings\":{" + strings + "}}");
        }

        static void LocalizationTests()
        {
            T.Section("복수형·변수 삽입·숫자 표기");
            string[][] cases =
            {
                new[] { "en", "1", "one" }, new[] { "en", "0", "other" }, new[] { "en", "2", "other" },
                new[] { "fr", "0", "one" }, new[] { "fr", "1", "one" }, new[] { "fr", "2", "other" },
                new[] { "pt-BR", "1", "one" }, new[] { "hi", "0", "one" }, new[] { "hi", "5", "other" },
                new[] { "ru", "1", "one" }, new[] { "ru", "2", "few" }, new[] { "ru", "5", "many" }, new[] { "ru", "11", "many" }, new[] { "ru", "21", "one" }, new[] { "ru", "112", "many" }, new[] { "ru", "104", "few" },
                new[] { "pl", "1", "one" }, new[] { "pl", "2", "few" }, new[] { "pl", "5", "many" }, new[] { "pl", "22", "few" }, new[] { "pl", "112", "many" }, new[] { "pl", "21", "many" },
                new[] { "ar", "0", "zero" }, new[] { "ar", "1", "one" }, new[] { "ar", "2", "two" }, new[] { "ar", "3", "few" }, new[] { "ar", "11", "many" }, new[] { "ar", "100", "other" }, new[] { "ar", "103", "few" },
                new[] { "fil", "1", "one" }, new[] { "fil", "4", "other" }, new[] { "fil", "5", "one" }, new[] { "fil", "16", "other" },
                new[] { "ko", "1", "other" }, new[] { "ja", "3", "other" }, new[] { "zh-Hans", "1", "other" }, new[] { "vi", "1", "other" }, new[] { "th", "1", "other" }, new[] { "id", "1", "other" }, new[] { "ms", "1", "other" },
                new[] { "de", "1", "one" }, new[] { "it", "2", "other" }, new[] { "es", "1", "one" }, new[] { "tr", "2", "other" },
            };
            foreach (string[] c in cases) T.Eq(PluralRules.Category(c[0], long.Parse(c[1])), c[2], "복수형 " + c[0] + " " + c[1]);

            var loc = new Localizer();
            LanguagePack en = Pack("en", "\"hello\":\"Hello {0}, you have {1}\",\"named\":\"{city} restored\",\"only.en\":\"English only\",\"houses\":{\"one\":\"{n} house\",\"other\":\"{n} houses\"}");
            LanguagePack ru = Pack("ru", "\"hello\":\"Привет {0}: {1}\",\"houses\":{\"one\":\"{n} дом\",\"few\":\"{n} дома\",\"many\":\"{n} домов\",\"other\":\"{n} дома\"}");
            loc.SetFallback(en);
            int changed = 0;
            loc.Changed += () => changed++;
            loc.SetLanguage(en);
            T.Eq(loc.T("hello", "Kim", 3), "Hello Kim, you have 3", "순서 변수");
            T.Eq(loc.T("named", new Dictionary<string, string> { { "city", "Wonju" } }), "Wonju restored", "이름 변수");
            T.Eq(loc.Plural("houses", 1), "1 house", "영어 단수");
            T.Eq(loc.Plural("houses", 1200), "1,200 houses", "영어 복수와 자릿수 구분");
            loc.SetLanguage(ru);
            T.Eq(changed, 2, "언어 변경 알림(재시작 없이 즉시 적용)");
            T.Eq(loc.Plural("houses", 3), "3 дома", "러시아어 few");
            T.Eq(loc.Plural("houses", 5), "5 домов", "러시아어 many");
            T.Eq(loc.T("only.en"), "English only", "번역이 없으면 영어로");
            T.Check(loc.Missing.Contains("ru:only.en"), "누락 키 기록");
            T.Eq(loc.T("no.such.key"), "no.such.key", "어디에도 없으면 키 그대로");
            T.Eq(loc.Number(1234567), "1\u00A0234\u00A0567", "러시아어 자릿수 구분");

            string Num(string code, long n) { loc.SetLanguage(Pack(code, "")); return loc.Number(n); }
            string Cmp(string code, double n) { loc.SetLanguage(Pack(code, "")); return loc.Compact(n); }
            T.Eq(Num("ko", 1234567), "1,234,567", "한국어 숫자");
            T.Eq(Num("de", 1234567), "1.234.567", "독일어 숫자");
            T.Eq(Num("fr", 1234567), "1\u202F234\u202F567", "프랑스어 숫자");
            T.Eq(Num("hi", 1234567), "12,34,567", "힌디어 인도식 묶음");
            T.Eq(Num("hi", 123), "123", "힌디어 작은 수");
            T.Eq(Num("en", -1000), "-1,000", "음수");
            T.Eq(Cmp("ko", 9999), "9,999", "한국어 만 미만");
            T.Eq(Cmp("ko", 12345), "1.2만", "한국어 만 단위");
            T.Eq(Cmp("ko", 123456789), "1.2억", "한국어 억 단위");
            T.Eq(Cmp("ja", 50000), "5万", "일본어 만 단위");
            T.Eq(Cmp("zh-Hant", 250000), "25萬", "번체 만 단위");
            T.Eq(Cmp("en", 9999), "9,999", "영어 1만 미만은 그대로");
            T.Eq(Cmp("en", 12345), "12.3K", "영어 천 단위");
            T.Eq(Cmp("en", 2500000), "2.5M", "영어 백만 단위");
            T.Eq(Cmp("de", 12345), "12,3K", "독일어 소수점은 쉼표");
            loc.SetLanguage(Pack("tr", "")); T.Eq(loc.Percent(0.85), "%85", "튀르키예어 퍼센트");
            loc.SetLanguage(Pack("fr", "")); T.Eq(loc.Percent(0.85), "85\u00A0%", "프랑스어 퍼센트");
            loc.SetLanguage(Pack("ko", "")); T.Eq(loc.Percent(0.85), "85%", "한국어 퍼센트");
            T.Eq(loc.Decimal(3.14159, 2), "3.14", "소수");

            T.Section("기기 언어 감지");
            string[][] tags =
            {
                new[] { "ko-KR", "ko" }, new[] { "en-US", "en" }, new[] { "ja", "ja" }, new[] { "zh-CN", "zh-Hans" }, new[] { "zh-TW", "zh-Hant" }, new[] { "zh-Hant-HK", "zh-Hant" },
                new[] { "zh_Hans_CN", "zh-Hans" }, new[] { "pt-PT", "pt-BR" }, new[] { "pt-BR", "pt-BR" }, new[] { "tl-PH", "fil" }, new[] { "fil", "fil" }, new[] { "in-ID", "id" },
                new[] { "es-MX", "es" }, new[] { "ar-SA", "ar" }, new[] { "hi-IN", "hi" }, new[] { "sv-SE", "en" }, new[] { "", "en" }, new[] { "ms-MY", "ms" }, new[] { "vi-VN", "vi" },
            };
            foreach (string[] t in tags) T.Eq(Localizer.Match(t[0]), t[1], "언어 표기 " + t[0]);
            T.Eq(Localizer.Supported.Length, 20, "지원 언어 20개");

            T.Section("번역 누락·잘림 자동 검사");
            LanguagePack b = Pack("ko", "\"btn.ok\":\"확인\",\"msg\":\"{0}개 복구\",\"x\":\"가\"");
            LanguagePack bad = Pack("de", "\"btn.ok\":\"Bestätigen und fortfahren bitte\",\"msg\":\"wiederhergestellt\",\"extra\":\"?\"");
            List<LocaleIssue> issues = LocaleAudit.Run(b, new[] { bad });
            T.Eq(LocaleAudit.Count(issues, "de", "missing"), 1, "누락 감지");
            T.Eq(LocaleAudit.Count(issues, "de", "extra"), 1, "남는 키 감지");
            T.Eq(LocaleAudit.Count(issues, "de", "placeholder"), 1, "변수 자리 불일치 감지");
            T.Eq(LocaleAudit.Count(issues, "de", "overflow"), 1, "버튼 문구 잘림 위험 감지");
            T.Near(LocaleAudit.Width("가나다"), 3, "한글 폭");
            T.Check(LocaleAudit.Width("กู้คืน") < 3.0, "태국어 결합 부호는 폭 0");
        }
    }
}
