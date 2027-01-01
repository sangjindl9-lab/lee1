using System;
using System.Collections.Generic;
using System.IO;
using Blackout.Economy;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.SaveSystem;

namespace Blackout.Tests
{
    /// <summary>경영(직원·장비·연구·발전소·입찰·재난·임무·업적·시즌·순위·상점) 규칙 검증.</summary>
    public static class EmpireTests
    {
        public static void Run(string root)
        {
            EmpireCatalog cat = EmpireCatalog.FromJson(File.ReadAllText(Path.Combine(root, "Assets", "Data", "Balance", "Resources", "Balance", "empire.json")));
            const long seed = 1_700_000_000;
            long now = seed + 100;

            T.Section("직원·장비 성장");
            var e = new Empire();
            var co = new Company { Money = 1000000 };
            UpgradeDef lineman = cat.Upgrade("staff.lineman");
            T.Eq(lineman.CostAt(0), 800L, "첫 고용 비용");
            T.Check(lineman.CostAt(1) > lineman.CostAt(0), "단계가 오를수록 비싸짐");
            long before = co.Money;
            T.Check(e.Upgrade(lineman, co, now) && e.Level("staff.lineman") == 1 && co.Money == before - 800, "고용하면 자금 차감");
            T.Near(e.Mod(cat, "wireCost"), -0.02, "전기원 1단계: 전선 비용 2% 할인");
            T.Near(e.SalaryPerHour(cat), 6, "인건비 발생");
            for (int i = 0; i < 20; i++) e.Upgrade(lineman, co, now);
            T.Eq(e.Level("staff.lineman"), lineman.Max, "최대 단계에서 멈춤");
            var poor = new Company { Money = 10 };
            T.Check(!new Empire().Upgrade(lineman, poor, now) && poor.Money == 10, "자금이 모자라면 고용 불가");
            GridCatalog scaled = GridCatalog.Default().Scaled(e.CostFactor(cat, "wireCost"), e.CostFactor(cat, "mvCost"), e.CostFactor(cat, "equipCost"), e.CostFactor(cat, "repairCost"));
            T.Check(scaled.LineCost("lv", 100) < GridCatalog.Default().LineCost("lv", 100), "할인된 단가가 퍼즐 비용에 반영됨");
            T.Eq(scaled.Wires["lv"].Capacity, GridCatalog.Default().Wires["lv"].Capacity, "용량은 그대로");
            T.Check(e.CostFactor(cat, "wireCost") >= 0.5, "할인 하한 50%");

            T.Section("연구");
            e = new Empire(); co = new Company { Money = 100000, Xp = Company.XpForLevel(10) };
            ResearchDef wire = cat.Find("research.wire"), equip = cat.Find("research.equip");
            T.Check(!e.CanStartResearch(equip, co), "선행 연구가 없으면 시작 불가");
            T.Check(e.StartResearch(wire, co, now) && e.ActiveResearch == wire.Id, "연구 시작");
            T.Check(!e.StartResearch(cat.Find("research.meter"), co, now), "한 번에 하나만");
            T.Check(e.TickResearch(now + 60) == null, "시간이 안 됐으면 미완료");
            T.Eq(e.TickResearch(now + wire.Minutes * 60), wire.Id, "시간이 되면 완료");
            T.Near(e.Mod(cat, "wireCost"), -0.05, "연구 효과 적용");
            T.Check(e.CanStartResearch(equip, co), "선행 연구 완료 후 다음 연구 가능");
            var low = new Company { Money = 100000 };
            T.Check(!new Empire().CanStartResearch(cat.Find("research.hv"), low), "회사 레벨 조건");

            T.Section("발전소와 전력 수급");
            e = new Empire(); co = new Company { Money = 100000 };
            PowerFlow f0 = e.Flow(cat, 2000, 3000);
            T.Near(f0.Import, 2000, "발전소가 없으면 전량 구매");
            T.Near(f0.ImportCost, 2000 * cat.ImportPrice, "구매 비용");
            T.Eq(f0.Net, (long)(3000 - 2000 * cat.ImportPrice), "순수익 = 판매 − 구매");
            PlantDef solar = cat.Plant("plant.solar"), thermal = cat.Plant("plant.thermal"), hydro = cat.Plant("plant.hydro"), ess = cat.Plant("plant.ess");
            T.Check(e.BuildPlant(cat, thermal, "s1", "field", co, now), "화력 건설");
            T.Check(!e.BuildPlant(cat, solar, "s1", "field", co, now), "같은 부지에 두 번 지을 수 없음");
            T.Check(!e.BuildPlant(cat, hydro, "s2", "field", co, now), "수력은 강 부지에만");
            T.Check(e.BuildPlant(cat, hydro, "r1", "river", co, now), "강 부지에 수력 건설");
            T.Check(!e.BuildPlant(cat, ess, "s3", "field", co, now), "저장장치는 연구 후에");
            PowerFlow f1 = e.Flow(cat, 2000, 3000);
            T.Near(f1.Generation, 800 * 0.9 + 600 * 0.7, "평균 출력 합계");
            T.Near(f1.Import, 2000 - f1.Generation, "부족분만 구매");
            T.Check(f1.FuelCost > 0 && f1.Net > f0.Net, "연료비를 내고도 순수익 증가");
            PowerFlow f2 = e.Flow(cat, 500, 800);
            T.Near(f2.Import, 0, "수요보다 많이 만들면 구매 없음");
            T.Near(f2.Export, Math.Min(cat.ExportLimitKw, f2.Generation - 500), "남는 전기는 한도 안에서 판매");
            T.Check(f2.RenewableShare > 0 && f2.RenewableShare < 1, "재생에너지 비율");
            e.BuildPlant(cat, solar, "s4", "field", co, now);
            double plain = e.PlantOutput(cat, solar);
            e.Researched.Add("research.ess"); e.BuildPlant(cat, ess, "s5", "field", co, now);
            T.Check(e.PlantOutput(cat, solar) > plain, "저장장치가 태양광 이용률을 높임");
            long refundBefore = co.Money;
            T.Check(e.RemovePlant(cat, "s1", co, now) && co.Money == refundBefore + (long)(thermal.Cost * 0.3) && !e.Plants.ContainsKey("s1"), "철거하면 30% 환급");
            var heavy = new Empire(); var c2 = new Company { Money = 1000000 };
            foreach (UpgradeDef u in cat.Upgrades) for (int i = 0; i < u.Max; i++) heavy.Upgrade(u, c2, now);
            T.Check(heavy.Flow(cat, 0, 10).Net == 0, "인건비가 수익보다 커도 순수익은 0 아래로 내려가지 않음");

            T.Section("수익 적립과 수령");
            e = new Empire(); co = new Company { Money = 0 };
            T.Eq(e.PendingIncome(cat, 1200, now), 0L, "받기 시작 전에는 0");
            e.LastCollectAt = now;
            T.Eq(e.PendingIncome(cat, 1200, now + 1800), 600L, "30분이면 절반");
            T.Eq(e.PendingIncome(cat, 1200, now + 3600 * 50), 4800L, "기본 4시간까지만 쌓임");
            T.Eq(e.PendingIncome(cat, 1200, now - 500), 0L, "시계를 뒤로 돌리면 0");
            T.Eq(e.CollectIncome(cat, 1200, co, now + 1800), 600L, "받으면 자금에 더해짐");
            T.Check(co.Money == 600 && e.PendingIncome(cat, 1200, now + 1800) == 0 && e.Stat("incomeCollected") == 600, "받은 뒤에는 다시 0 부터");
            T.Eq(e.CollectIncome(cat, 1200, co, now + 1800 + 3600, 2), 2400L, "광고를 보면 두 배");
            var truck = new Empire { LastCollectAt = now }; var tc0 = new Company { Money = 100000 };
            truck.Upgrade(cat.Upgrade("equip.gentruck"), tc0, now);
            T.Eq(truck.PendingIncome(cat, 1200, now + 3600 * 50), 6000L, "발전차 1단계: 5시간까지 쌓임");

            T.Section("공사 입찰");
            e = new Empire(); co = new Company { Money = 50000, Xp = Company.XpForLevel(6) };
            List<ContractDef> offers = e.Offers(cat, now, co.Level, seed);
            T.Eq(offers.Count, 3, "입찰 가능한 공사 3건");
            T.Check(offers.TrueForAll(c => c.Level <= co.Level), "회사 레벨에 맞는 공사만");
            List<ContractDef> again = e.Offers(cat, now + 60, co.Level, seed);
            T.Check(again.Count == 3 && again[0].Id == offers[0].Id, "같은 회차에는 같은 목록");
            T.Check(e.WinChance(cat, 85) > e.WinChance(cat, 115), "싸게 쓸수록 낙찰 확률이 높음");
            int won = 0, lost = 0; long profit = 0;
            for (int cycle = 0; cycle < 60; cycle++)
            {
                long t = now + cycle * cat.OfferPeriodMinutes * 60L;
                var trial = new Empire(); var tc = new Company { Money = 50000, Xp = Company.XpForLevel(6) };
                ContractDef c = trial.Offers(cat, t, tc.Level, seed)[0];
                int r = trial.Bid(cat, c, 95, tc, t, seed);
                if (r == 1)
                {
                    won++;
                    T.Check(tc.Money == 50000 - trial.JobCost(cat, c), "낙찰되면 공사비 선지급");
                    T.Eq(trial.CollectJobs(cat, tc, t + 10), 0L, "공사가 끝나기 전에는 대금 없음");
                    long got = trial.CollectJobs(cat, tc, t + c.Minutes * 60);
                    T.Eq(got, trial.BidPrice(c, 95), "공사가 끝나면 입찰가만큼 수령");
                    profit += got - trial.JobCost(cat, c);
                    T.Eq(trial.Bid(cat, c, 95, tc, t, seed), 0, "같은 공사에 다시 입찰 불가");
                }
                else if (r == 2) { lost++; T.Eq(tc.Money, 50000L, "탈락하면 비용 없음"); }
                var same = new Empire(); var sc = new Company { Money = 50000, Xp = Company.XpForLevel(6) };
                same.Offers(cat, t, sc.Level, seed);
                T.Eq(same.Bid(cat, c, 95, sc, t, seed), r, "같은 조건이면 결과가 같음(재시도로 바꿀 수 없음)");
            }
            T.Check(won > 20 && lost > 5, "낙찰과 탈락이 모두 나옴 (낙찰 " + won + ", 탈락 " + lost + ")");
            T.Check(profit > 0, "낙찰 공사는 이익이 남음");
            e = new Empire(); co = new Company { Money = 50000 };
            ContractDef first = e.Offers(cat, now, 1, seed)[0];
            var broke = new Company { Money = 0 };
            T.Eq(e.Bid(cat, first, 85, broke, now, seed), 0, "공사비가 없으면 입찰 불가");

            T.Section("재난과 긴급 출동");
            e = new Empire(); co = new Company { Money = 50000 };
            var cleared = new List<string> { "wonju-01", "wonju-02", "wonju-03" };
            T.Check(e.MaybeStartDisaster(cat, seed + 60, cleared, seed) == null, "시작 직후에는 재난 없음");
            T.Check(e.MaybeStartDisaster(cat, seed + 99999, new List<string> { "wonju-01" }, seed) == null, "복구 구역이 하나뿐이면 재난 없음");
            long dt = seed + cat.DisasterCooldownMinutes * 60 + 10;
            ActiveDisaster d = e.MaybeStartDisaster(cat, dt, cleared, seed);
            T.Check(d != null && cleared.Contains(d.Stage) && cat.Disaster(d.Type) != null, "조건이 되면 복구된 구역 중 하나에 재난");
            T.Check(e.MaybeStartDisaster(cat, dt + 99999, cleared, seed) == null, "진행 중에는 새 재난 없음");
            long cost = e.DispatchCost(cat, 3000);
            T.Check(cost > 0 && e.Dispatch(cat, 3000, co, dt) && co.Money == 50000 - cost, "출동 비용 차감");
            T.Check(!e.Dispatch(cat, 3000, co, dt), "이미 출동 중이면 다시 못 보냄");
            T.Check(!e.TickDisaster(dt + 5) && e.Disaster != null, "복구반이 일하는 중");
            int rep = e.Reputation;
            T.Check(e.TickDisaster(dt + e.DispatchSeconds(cat) + 999) && e.Disaster == null, "시간이 지나면 복구 완료");
            T.Check(e.Reputation > rep && e.Stat("disastersResolved") == 1, "복구하면 평판과 통계 증가");
            T.Check(e.MaybeStartDisaster(cat, dt + e.DispatchSeconds(cat) + 1000, cleared, seed) == null, "복구 직후에는 쉬는 시간");
            var fast = new Empire(); fast.Researched.Add("research.auto");
            fast.Disaster = new ActiveDisaster { Type = d.Type, Stage = d.Stage };
            e.Disaster = new ActiveDisaster { Type = d.Type, Stage = d.Stage };
            T.Check(fast.DispatchSeconds(cat) < e.DispatchSeconds(cat), "배전 자동화 연구가 출동 시간을 줄임");
            e.ResolveDisaster(dt); T.Check(e.Disaster == null, "직접 복구로도 끝낼 수 있음");

            T.Section("일일 임무·업적·시즌");
            e = new Empire(); co = new Company();
            List<GoalDef> today = e.TodayMissions(cat, "2027-01-02");
            T.Eq(today.Count, 3, "하루 임무 3개");
            GoalDef m = today[0];
            T.Check(!e.ClaimMission(m, co, now), "달성 전에는 보상 없음");
            e.Count(m.Stat, m.Target);
            T.Eq(e.MissionProgress(m), m.Target, "진행도 집계");
            long money = co.Money;
            T.Check(e.ClaimMission(m, co, now) && co.Money == money + m.Money && e.SeasonXp == m.Xp, "보상과 시즌 점수 지급");
            T.Check(!e.ClaimMission(m, co, now), "같은 임무 보상은 한 번만");
            List<GoalDef> next = e.TodayMissions(cat, "2027-01-03");
            T.Check(e.MissionClaimed.Count == 0 && e.MissionProgress(next[0]) == 0, "날이 바뀌면 진행도 초기화(누적 통계는 유지)");
            GoalDef ach = cat.Achievements.Find(a => a.Id == "ach.first");
            T.Check(!e.AchievementReady(ach), "조건 전에는 업적 미달성");
            e.Count("stagesCleared");
            long gems = co.Gems;
            T.Check(e.ClaimAchievement(ach, co) && co.Gems == gems + ach.Gems && !e.ClaimAchievement(ach, co), "업적 보상은 한 번만");
            e.SyncSeason(cat, now);
            long season = e.SeasonIndex;
            e.AddSeasonXp(250);
            T.Eq(e.SeasonTier(cat), 2, "시즌 점수 100마다 한 단계");
            T.Check(e.ClaimSeason(cat, 1, false, false, co, now) && !e.ClaimSeason(cat, 1, false, false, co, now), "무료 보상은 한 번만");
            T.Check(!e.ClaimSeason(cat, 3, false, false, co, now), "도달하지 못한 단계는 받을 수 없음");
            T.Check(!e.ClaimSeason(cat, 1, true, false, co, now), "이용권이 없으면 추가 보상 불가");
            T.Check(e.ClaimSeason(cat, 1, true, true, co, now), "이용권이 있으면 추가 보상 가능");
            e.SyncSeason(cat, now + cat.SeasonDays * 86400L);
            T.Check(e.SeasonIndex == season + 1 && e.SeasonXp == 0 && e.SeasonFreeClaimed.Count == 0, "시즌이 바뀌면 초기화");

            T.Section("순위·도시 개방·상점·결제 지급");
            e = new Empire(); co = new Company();
            List<RankRow> rank = e.Ranking(cat, co, seed, seed, "ME");
            T.Eq(rank.Count, cat.Rivals.Count + 1, "경쟁 회사 + 내 회사");
            T.Check(rank[rank.Count - 1].Player, "처음에는 최하위");
            e.Count("moneyEarned", 10_000_000);
            T.Check(e.Ranking(cat, co, seed, seed, "ME")[0].Player, "실적이 쌓이면 1위");
            T.Check(e.Ranking(cat, co, seed + 86400L * 3000, seed, "ME")[0].Player == false, "경쟁 회사도 시간이 지나면 성장");
            CityDef city = cat.City("hanseong");
            co = new Company { Money = 100000, Xp = Company.XpForLevel(10) };
            T.Check(!e.UnlockCity(city, co, city.Stars - 1, now), "별이 모자라면 도시 개방 불가");
            T.Check(e.UnlockCity(city, co, city.Stars, now) && e.Cities.Contains("hanseong") && co.Money == 100000 - city.Cost, "조건을 채우면 개방");
            T.Check(!e.UnlockCity(city, co, 99, now), "이미 연 도시는 다시 열 수 없음");
            co.Gems = 12;
            ShopDef cash = cat.Shop.Find(s => s.Id == "shop.cash_s"), skip = cat.Shop.Find(s => s.Id == "shop.research");
            long m0 = co.Money;
            T.Check(e.BuyWithGems(cash, co, now) && co.Gems == 2 && co.Money == m0 + cash.Value, "다이아로 자금 구매");
            T.Check(!e.BuyWithGems(cash, co, now), "다이아가 모자라면 구매 불가");
            co.Gems = 100;
            T.Check(!e.BuyWithGems(skip, co, now) && co.Gems == 100, "끝낼 연구가 없으면 다이아를 쓰지 않음");
            ShopDef pack = cat.Iap.Find(s => s.Id == "iap.gems_s");
            T.Check(e.GrantPurchase(pack, "tx-1", co) && co.Gems == 100 + pack.Value, "결제 건 지급");
            T.Check(!e.GrantPurchase(pack, "tx-1", co) && co.Gems == 100 + pack.Value, "같은 결제 건은 다시 지급하지 않음");
            T.Check(!e.GrantPurchase(pack, "", co), "결제 번호가 없으면 지급하지 않음");
            T.Check(!e.InterstitialDue(now, false, true), "복구 횟수가 모자라면 전면 광고 없음");
            e.ClearsSinceInterstitial = 3;
            T.Check(e.InterstitialDue(now, false, true) && !e.InterstitialDue(now, true, true) && !e.InterstitialDue(now, false, false), "광고 제거 구매자와 튜토리얼 중에는 전면 광고 없음");
            e.InterstitialShown(now); e.ClearsSinceInterstitial = 3;
            T.Check(!e.InterstitialDue(now + 60, false, true) && e.InterstitialDue(now + 200, false, true), "전면 광고 사이 최소 3분");

            T.Section("경영 데이터 저장·보상 연동");
            var state = new GameState { CreatedAt = seed, LastSeen = now };
            state.Company.Money = 90000; state.Company.Xp = Company.XpForLevel(8);
            Empire em = state.Empire;
            em.Upgrade(cat.Upgrade("staff.manager"), state.Company, now);
            em.Upgrade(cat.Upgrade("equip.thermal"), state.Company, now);
            em.StartResearch(cat.Find("research.wire"), state.Company, now);
            em.BuildPlant(cat, solar, "wonju/p1", "field", state.Company, now);
            em.Bid(cat, em.Offers(cat, now, state.Company.Level, seed)[0], 85, state.Company, now, seed);
            em.TodayMissions(cat, "2027-01-02"); em.SyncSeason(cat, now); em.AddSeasonXp(40);
            em.Disaster = new ActiveDisaster { Type = "disaster.snow", Stage = "wonju-02", StartedAt = now };
            em.Transactions.Add("tx-9"); em.Cities.Add("hanseong");
            string text = SaveCodec.Encode(state);
            GameState back = SaveCodec.Decode(text);
            T.Check(back != null && SaveCodec.Encode(back) == text, "저장 후 불러오면 같은 내용");
            T.Check(back.Empire.Level("staff.manager") == 1 && back.Empire.ActiveResearch == "research.wire" && back.Empire.Plants["wonju/p1"] == "plant.solar"
                && back.Empire.Disaster != null && back.Empire.Disaster.Stage == "wonju-02" && back.Empire.Cities.Contains("hanseong") && back.Empire.Transactions.Contains("tx-9")
                && back.Empire.SeasonXp == 40 && back.Empire.Jobs.Count == em.Jobs.Count, "경영 상태 보존");
            var v2 = Json.ParseObject("{\"version\":2,\"company\":{\"money\":700},\"progress\":{\"stages\":{\"wonju-01\":{\"stars\":3,\"best\":10,\"clears\":2},\"wonju-02\":{\"stars\":2,\"best\":10,\"clears\":1}}}}");
            GameState up = GameState.FromJson(v2);
            T.Check(up.Version == GameState.CurrentVersion && up.Empire.Stat("starsEarned") == 5 && up.Empire.Stat("stagesCleared") == 2 && up.Empire.Cities.Contains("wonju"), "이전 버전 저장 데이터에 경영 기록을 채워 넣음");

            var level = LevelDef.FromJson("{\"id\":\"t\",\"budget\":1000,\"reward\":{\"money\":1000,\"xp\":100,\"incomePerHour\":50},\"nodes\":[],\"lines\":[]}", GridCatalog.Default());
            var outcome = new StageOutcome { Success = true, Stars = 2, Spent = 100 };
            var plainProgress = new GameProgress(); var plainCo = new Company();
            StageReward baseReward = plainProgress.Complete(level, outcome, plainCo, now);
            var boosted = new Empire(); var bc = new Company { Money = 100000 };
            boosted.Upgrade(cat.Upgrade("staff.manager"), bc, now); boosted.Upgrade(cat.Upgrade("equip.thermal"), bc, now);
            var bp = new GameProgress();
            StageReward br = bp.Complete(level, outcome, bc, now, boosted, cat, 123.4, 4);
            T.Check(br.Money > baseReward.Money && br.Xp > baseReward.Xp, "영업 관리자·열화상 카메라가 공사대금과 경험치를 올림");
            T.Check(boosted.Stat("stagesCleared") == 1 && boosted.Stat("starsEarned") == 2 && boosted.Stat("wireMeters") == 123 && boosted.Stat("buildingsRestored") == 4 && boosted.SeasonXp == 20, "복구 통계·시즌 점수 집계");
            bp.Complete(level, outcome, bc, now, boosted, cat, 10, 4);
            T.Check(boosted.Stat("starsEarned") == 2 && boosted.Stat("buildingsRestored") == 4 && boosted.Stat("stagesCleared") == 2, "다시 깨도 별·건물 수는 중복 집계하지 않음");
        }
    }
}
