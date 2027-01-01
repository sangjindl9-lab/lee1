using System;
using System.Collections;
using System.Collections.Generic;
using Blackout.City;
using Blackout.Economy;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.Services;
using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout
{
    /// <summary>경영·발전소·재난·상점·새 도시 화면을 찍고, 그 기능이 실제로 동작하는지 기록으로 남긴다.</summary>
    public sealed partial class ShotDirector
    {
        static void Check(string what, bool ok, string detail = "") { Debug.Log("[check] " + what + " → " + (ok ? "통과" : "실패") + (detail.Length > 0 ? " (" + detail + ")" : "")); }

        Vector2? ButtonByName(string buttonName)
        {
            VisualElement root = app.UiRootElement;
            Button b = root.Q<Button>(buttonName);
            if (b == null) return null;
            Rect r = b.worldBound;
            float sx = Screen.width / root.worldBound.width, sy = Screen.height / root.worldBound.height;
            return new Vector2(r.center.x * sx, Screen.height - r.center.y * sy);
        }

        /// <summary>글자가 prefix 로 시작하는 버튼.</summary>
        Vector2? ButtonStartingWith(string prefix)
        {
            VisualElement root = app.UiRootElement;
            foreach (Button b in root.Query<Button>().ToList())
                foreach (Label l in b.Query<Label>().ToList())
                    if (l.text.StartsWith(prefix, StringComparison.Ordinal))
                    {
                        Rect r = b.worldBound;
                        float sx = Screen.width / root.worldBound.width, sy = Screen.height / root.worldBound.height;
                        return new Vector2(r.center.x * sx, Screen.height - r.center.y * sy);
                    }
            return null;
        }

        IEnumerator ClickNamed(string buttonName)
        {
            yield return Frames(3);
            Vector2? pos = ButtonByName(buttonName);
            if (pos.HasValue) yield return Click(pos.Value);
            else Debug.Log("[check] 버튼 '" + buttonName + "' 을 찾지 못함");
            yield return Frames(3);
        }

        IEnumerator Until(Func<bool> done, float seconds)
        {
            float end = Time.realtimeSinceStartup + seconds;
            while (!done() && Time.realtimeSinceStartup < end) yield return null;
        }

        IEnumerator PlayStage(LevelDef level, string shotName)
        {
            app.StartStage(level);
            yield return Frames(6);
            if (shotName != null) yield return Shot(shotName + "_start");
            Solve(level, 0);
            app.Puzzle.Test();
            yield return Frames(4);
            if (shotName != null) yield return Shot(shotName + "_solved");
            app.RestoreStage(true);
            int guard = 0;
            while (app.Puzzle != null && !app.Puzzle.Finished && guard++ < 200) yield return null;
            yield return Frames(3);
        }

        IEnumerator EmpireShots()
        {
            EmpireCatalog cat = app.Data.Balance;
            Empire emp = app.Data.State.Empire;
            Company co = app.Data.State.Company;
            var ads = app.Ads as TestAds;
            var store = app.Store as TestStore;
            if (store != null) store.Reset();
            long now = GameData.Now;
            co.Earn(80000, "ledger.contract", now);

            // ── 수익 수령, 광고 실패, 광고 두 배 ──
            emp.LastCollectAt = now - 7200;
            app.Ui.ShowCityHud();
            yield return Frames(4);
            yield return Shot("hud_income");
            long pending = app.Data.PendingIncome(), before = co.Money;
            yield return ClickNamed("collect");
            // 누르기까지 몇 초 사이에도 수익이 쌓이므로 그만큼의 차이는 허용한다
            Check("수익 받기 버튼(마우스)", pending > 0 && co.Money - before >= pending && co.Money - before <= pending + 20, "받은 금액 " + (co.Money - before) + ", 누르기 전 표시 " + pending);
            if (ads != null)
            {
                emp.LastCollectAt = GameData.Now - 3600;
                before = co.Money; pending = app.Data.PendingIncome();
                ads.FailNext = true;
                app.CollectIncome(true);
                yield return Frames(3);
                Check("광고 실패 시 보상 없음", co.Money == before && ads.Failed == 1, "실패 " + ads.Failed + "회");
                yield return Shot("ad_failed_toast");
                app.CollectIncome(true);
                yield return null;
                yield return Shot("test_ad");
                yield return Until(() => co.Money != before, 8f);
                // 광고를 보는 몇 초 동안 쌓인 수익도 두 배로 들어오므로 그만큼의 차이는 허용한다
                Check("광고를 끝까지 보면 수익 두 배", co.Money - before >= pending * 2 && co.Money - before <= pending * 2 + 40, "받은 금액 " + (co.Money - before) + ", 광고 전 표시 " + pending);
            }

            // ── 경영: 직원·장비·연구·입찰 ──
            UpgradeDef lineman = cat.Upgrade("staff.lineman");
            app.Ui.ShowManage(1);
            yield return ClickNamed("upgrade-staff.lineman");
            Check("직원 교육 버튼(마우스)", emp.Level("staff.lineman") == 1, "단계 " + emp.Level("staff.lineman"));
            for (int i = 0; i < 3; i++) app.Upgrade(lineman);
            app.Upgrade(cat.Upgrade("staff.operator"));
            yield return Shot("manage_staff");
            app.Upgrade(cat.Upgrade("equip.bucket")); app.Upgrade(cat.Upgrade("equip.cable"));
            app.Ui.ShowManage(2);
            yield return Shot("manage_equip");
            app.StartResearch(cat.Research[0]);
            app.Ui.ShowManage(3);
            yield return Frames(3);
            yield return Shot("manage_research");
            Check("연구 시작", emp.ActiveResearch == cat.Research[0].Id, emp.ActiveResearch);
            emp.ResearchEndsAt = GameData.Now - 1;
            yield return Until(() => emp.ActiveResearch.Length == 0, 3f);
            Check("연구 완료 처리", emp.Researched.Contains(cat.Research[0].Id));
            app.Ui.ShowManage(4);
            yield return Frames(3);
            yield return Shot("manage_bids");
            List<ContractDef> offers = emp.Offers(cat, GameData.Now, co.Level, app.Data.State.CreatedAt);
            int won = 0, lost = 0;
            foreach (ContractDef offer in offers)
            {
                int jobs = emp.Jobs.Count;
                app.Bid(offer, cat.BidPercents[0]);
                if (emp.Jobs.Count > jobs) won++; else lost++;
            }
            Check("공사 입찰", won + lost == offers.Count && offers.Count > 0, "공고 " + offers.Count + "건, 낙찰 " + won + "건");
            foreach (ActiveJob job in emp.Jobs) job.EndsAt = GameData.Now - 1;
            app.Ui.ShowManage(4);
            yield return Frames(3);
            yield return Shot("manage_bids_done");
            before = co.Money;
            if (won > 0) yield return ClickNamed("jobs-collect");
            Check("공사 대금 받기", won == 0 || (co.Money > before && emp.Jobs.Count == 0), "+" + (co.Money - before));
            app.Ui.ShowManage(0);
            yield return Shot("manage_company");

            // ── 발전소 건설과 전력 수급 ──
            app.Ui.CloseSheet();
            string[] build = { "plant.solar", "plant.wind", "plant.thermal", "plant.solar" };
            int fieldIndex = 0;
            CityView.Site empty = null;
            foreach (CityView.Site site in app.City.Sites)
            {
                if (site.Kind == "river") { app.BuildPlant(site, cat.Plant("plant.hydro")); continue; }
                if (fieldIndex < build.Length) app.BuildPlant(site, cat.Plant(build[fieldIndex++]));
                else if (empty == null) empty = site;
            }
            PowerFlow flow = app.Data.Flow();
            Check("발전소 건설과 자체 발전", flow.Generation > 0 && emp.Plants.Count == 5, "발전 " + flow.Generation.ToString("0") + " kW, 수요 " + flow.Demand.ToString("0") + " kW, 순수익 " + flow.Net + "/h");
            app.Ui.ShowPower(0);
            yield return Shot("power_grid");
            app.Ui.ShowPower(1);
            yield return Shot("power_plants");
            if (empty != null) { app.Ui.ShowSite(empty); yield return Shot("site_build"); }
            app.Ui.ShowBuilding("hos");
            yield return Shot("building_info");
            app.Ui.CloseSheet();
            app.Ui.SetHidden(true);
            app.CycleTime(); app.CycleTime();
            app.Cam.Snap(new Vector3(336f, 0f, -70f), 210f, 30f, 38f);
            yield return Frames(4);
            yield return Shot("city_plants_day");
            app.Cam.Snap(new Vector3(262f, 0f, -150f), 150f, 60f, 34f);
            yield return Frames(4);
            yield return Shot("city_hydro_day");
            app.CycleTime();
            app.Ui.SetHidden(false);
            app.OverviewCamera();

            // ── 건물 누르기(마우스) ──
            app.Ui.ShowCityHud();
            app.Cam.Snap(new Vector3(30f, 0f, 32f), 220f, 38f, 40f);
            yield return Frames(4);
            CityView.Placed hospital;
            if (app.City.Info.TryGetValue("hos", out hospital))
            {
                Vector3 sp = app.Cam.Cam.WorldToScreenPoint(hospital.Position + new Vector3(0f, 8f, 0f));
                yield return Click(new Vector2(sp.x, sp.y));
                yield return Frames(3);
                Check("건물을 눌러 상세 정보 열기(마우스)", app.Ui.SheetOpen);
                app.Ui.CloseSheet();
            }

            // ── 재난: 긴급 출동과 직접 복구 ──
            app.ForceDisaster("disaster.typhoon", "wonju-04");
            yield return Frames(30);
            app.Cam.Snap(new Vector3(-90f, 0f, -60f), 300f, 38f, 40f);
            yield return Frames(20);
            yield return Shot("disaster_rain");
            Check("재난 발생 시 해당 구역 정전", emp.Disaster != null && app.Data.DemandKw() < flow.Demand, "공급 중 수요 " + app.Data.DemandKw().ToString("0") + " kW");
            app.Ui.ShowDisaster();
            yield return Shot("disaster_sheet");
            yield return ClickNamed("disaster-dispatch");
            Check("긴급 출동 버튼(마우스)", emp.Disaster != null && emp.Disaster.DispatchEndsAt > 0);
            app.Ui.ShowDisaster();
            yield return Shot("disaster_dispatch");
            if (emp.Disaster != null) emp.Disaster.DispatchEndsAt = GameData.Now - 1;
            yield return Until(() => emp.Disaster == null, 3f);
            Check("출동 완료 후 재공급", emp.Disaster == null && Math.Abs(app.Data.DemandKw() - flow.Demand) < 0.5);
            app.Ui.CloseSheet();
            app.ForceDisaster("disaster.snow", "wonju-02");
            yield return Frames(40);
            app.Cam.Snap(new Vector3(-205f, 0f, -62f), 230f, 24f, 38f);
            yield return Frames(20);
            yield return Shot("disaster_snow");
            app.RepairDisasterByHand();
            yield return Frames(6);
            if (app.Puzzle != null)
            {
                Solve(app.Puzzle.Level, 0);
                app.Puzzle.Test();
                app.RestoreStage(true);
                yield return Until(() => app.Puzzle == null || app.Puzzle.Finished, 8f);
                yield return Frames(3);
                app.BackToCity();
            }
            yield return Frames(6);
            Check("재난 구역 직접 복구", emp.Disaster == null && emp.Stat("disastersResolved") >= 2, "해결 " + emp.Stat("disastersResolved") + "건");

            // ── 임무·업적·시즌·통계·순위 ──
            string[] goalShots = { "goals_daily", "goals_achievements", "goals_season", "goals_stats", "goals_rank" };
            for (int i = 0; i < goalShots.Length; i++) { app.Ui.ShowGoals(i); yield return Frames(2); yield return Shot(goalShots[i]); }
            long gems = co.Gems;
            foreach (GoalDef a in cat.Achievements) if (emp.AchievementReady(a)) app.ClaimAchievement(a);
            Check("업적 보상 수령", co.Gems > gems, "보석 +" + (co.Gems - gems));
            gems = co.Gems;
            foreach (GoalDef a in cat.Achievements) app.ClaimAchievement(a);
            Check("업적 보상 중복 수령 방지", co.Gems == gems);
            before = co.Money;
            int claimed = 0;
            foreach (GoalDef m in emp.TodayMissions(cat, GameData.Today)) if (emp.MissionProgress(m) >= m.Target) { app.ClaimMission(m); claimed++; }
            Check("일일 임무 보상", claimed == 0 || co.Money > before, claimed + "건");
            app.ClaimSeason(1, false);
            app.Ui.ShowGoals(2);
            yield return Shot("goals_season_claimed");

            // ── 상점: 보석 구매, 테스트 결제(성공·실패·취소), 구매 복원 ──
            app.Ui.ShowShop();
            yield return Shot("shop");
            before = co.Money; gems = co.Gems;
            app.BuyWithGems(cat.Shop[0]);
            Check("보석으로 자금 구매", co.Money == before + cat.Shop[0].Value && co.Gems == gems - cat.Shop[0].Gems);
            if (store != null)
            {
                ShopDef pack = cat.Iap[0], noAds = cat.Iap.Find(p => p.Kind == "noads");
                gems = co.Gems;
                app.BuyProduct(pack);
                yield return Frames(4);
                yield return Shot("test_purchase");
                yield return ClickNamed("purchase-cancel");
                Check("결제 취소 시 지급 없음", co.Gems == gems);
                store.FailNext = true;
                app.BuyProduct(pack);
                yield return ClickNamed("purchase-ok");
                Check("결제 실패 시 지급 없음", co.Gems == gems);
                app.BuyProduct(pack);
                yield return ClickNamed("purchase-ok");
                Check("테스트 결제 성공 시 보석 지급", co.Gems == gems + pack.Value, "+" + (co.Gems - gems));
                int seenTransactions = emp.Transactions.Count;
                app.BuyProduct(noAds);
                yield return ClickNamed("purchase-ok");
                Check("광고 제거 보유 처리", app.NoAds && emp.Transactions.Count == seenTransactions);
                var relaunched = new TestStore(new string[0]);
                int restored = -1;
                relaunched.Restore(list => restored = list.Count);
                Check("구매 복원(다시 실행한 상점에서 보유 목록 확인)", restored == 1 && relaunched.Owns(noAds.Id), "복원 " + restored + "건");
                app.Ui.ShowShop();
                yield return Shot("shop_owned");
                store.Reset();
            }

            // ── 저장: 다시 불러오기, 내보내기·가져오기 ──
            app.SaveNow();
            long savedMoney = co.Money; int savedStars = app.Data.State.Progress.TotalStars();
            string code = app.Data.ExportSave();
            app.Data.LoadOrCreate();
            Check("저장 후 다시 불러오기(재실행 상황)", app.Data.State.Company.Money == savedMoney && app.Data.State.Progress.TotalStars() == savedStars && app.Data.State.Empire.Plants.Count == 5,
                "자금 " + app.Data.State.Company.Money + ", 별 " + app.Data.State.Progress.TotalStars());
            app.Data.State.Company.Money = 1;
            bool imported = app.Data.ImportSave(code);
            Check("저장 코드 가져오기", imported && app.Data.State.Company.Money == savedMoney);
            Check("잘못된 저장 코드 거부", !app.Data.ImportSave("not-a-save") && app.Data.State.Company.Money == savedMoney);
            emp = app.Data.State.Empire; co = app.Data.State.Company;
            app.SyncCity();
            app.Ui.ShowSaveData();
            yield return Shot("save_data");

            // ── 세계지도와 두 번째 도시 ──
            app.Ui.ShowWorld();
            yield return Shot("world_locked");
            CityDef second = cat.City("hanseong");
            if (second != null && app.Data.Cities.ContainsKey("hanseong"))
            {
                bool can = emp.CanUnlockCity(second, co, app.Data.StarsIn(second.Requires));
                if (can) yield return ClickNamed("city-unlock-hanseong");
                Check("새 도시 개방 조건(별·단계·자금)", emp.Cities.Contains("hanseong"), "별 " + app.Data.StarsIn(second.Requires) + "/" + second.Stars + ", 회사 단계 " + co.Level + "/" + second.Level);
                if (!emp.Cities.Contains("hanseong")) emp.Cities.Add("hanseong");
                app.Ui.ShowWorld();
                yield return Shot("world_open");
                app.SwitchCity("hanseong");
                yield return Frames(12);
                Check("도시 이동", app.Data.CurrentCity == "hanseong" && app.Data.Levels.Count == 6);
                yield return Shot("hanseong_blackout");
                app.Ui.ShowStageSelect();
                yield return Shot("hanseong_stages");
                app.Ui.CloseSheet();
                foreach (LevelDef level in app.Data.Levels) yield return PlayStage(level, "hanseong" + level.Index);
                app.BackToCity();
                yield return Frames(8);
                app.OverviewCamera();
                yield return Frames(8);
                yield return Shot("hanseong_restored");
                app.Ui.SetHidden(true);
                app.Cam.Snap(new Vector3(150f, 0f, 0f), 280f, 52f, 30f);
                yield return Frames(4);
                yield return Shot("hanseong_night_downtown");
                app.CycleTime(); app.CycleTime();
                app.Cam.Snap(new Vector3(0f, 0f, 0f), 580f, 38f, 42f);
                yield return Frames(4);
                yield return Shot("hanseong_day_overview");
                app.CycleTime();
                app.Ui.SetHidden(false);
                app.SwitchCity("wonju");
                yield return Frames(12);
                Check("첫 도시로 돌아오기", app.Data.CurrentCity == "wonju" && app.Data.StarsIn("wonju") == 30);
            }
            yield return ControlChecks();
            yield return PerfAndMemory();
            app.OverviewCamera();
            app.Ui.ShowCityHud();
            yield return Frames(6);
        }

        /// <summary>지난 판에서 확인하지 못한 조작: 빈 자리 설비 설치, 개폐기, 되돌리기, 시간 초과, 화면 끌기, 두 손가락 확대.</summary>
        IEnumerator ControlChecks()
        {
            // 빈 자리를 눌러 전주 세우기(3 스테이지)
            app.StartStage(app.Data.Level("wonju-03"));
            yield return Frames(8);
            yield return Click(NodeScreen("s1"));
            yield return Frames(4);
            Vector2? polePos = ButtonStartingWith(app.Data.Loc.T("eq.pole"));
            if (polePos.HasValue) yield return Click(polePos.Value);
            yield return Frames(4);
            GridNode slot = app.Puzzle.Session.Node("s1");
            Check("빈 자리를 눌러 전주 세우기(마우스)", slot != null && slot.Equip == "pole", "메뉴 버튼 " + (polePos.HasValue ? "찾음" : "못 찾음"));
            int history = app.Puzzle.Session.Spent;
            app.Puzzle.Undo();
            Check("되돌리기", app.Puzzle.Session.Spent < history || app.Puzzle.Session.Node("s1").Equip != "pole");
            app.BackToCity();

            // 선로를 눌러 개폐기 조작(7 스테이지)
            app.StartStage(app.Data.Level("wonju-07"));
            yield return Frames(8);
            Vector2 mid = (NodeScreen("k1") + NodeScreen("k2")) * 0.5f;
            yield return Click(mid);
            yield return Frames(4);
            Vector2? openPos = ButtonStartingWith(app.Data.Loc.T("line.open"));
            if (openPos.HasValue) yield return Click(openPos.Value);
            yield return Frames(4);
            GridLine bad = app.Puzzle.Session.Line("bad");
            Check("선로를 눌러 개폐기 열기(마우스)", bad != null && bad.Switch == SwitchState.Open, "메뉴 버튼 " + (openPos.HasValue ? "찾음" : "못 찾음"));
            app.BackToCity();

            // 제한 시간 초과(9 스테이지)
            LevelDef timed = app.Data.Level("wonju-09");
            app.StartStage(timed);
            yield return Frames(6);
            app.Puzzle.DebugAdvance(app.Puzzle.TimeLimit + 1);
            yield return Frames(6);
            yield return Shot("stage9_timeout");
            Check("제한 시간 초과 시 실패 처리", app.Puzzle == null || app.Puzzle.Finished || app.Ui.SheetOpen);
            app.BackToCity();
            yield return Frames(6);

            // 도시 화면: 끌어서 이동, 두 손가락으로 확대
            app.Ui.ShowCityHud();
            app.Cam.Snap(new Vector3(0f, 0f, 0f), 400f, 38f, 40f);
            yield return Frames(4);
            Vector3 target = app.Cam.Target;
            Vector2 c = new Vector2(Screen.width * 0.5f, Screen.height * 0.5f);
            yield return TouchDrag(c, c + new Vector2(160f, 60f));
            yield return Frames(4);
            Check("한 손가락으로 끌어 화면 이동(터치)", (app.Cam.Target - target).magnitude > 5f, "이동 " + (app.Cam.Target - target).magnitude.ToString("0") + " m");
            float distance = app.Cam.Distance;
            yield return TwoTouches(c + new Vector2(-60f, 0f), c + new Vector2(60f, 0f), UnityEngine.InputSystem.TouchPhase.Began);
            for (int i = 1; i <= 10; i++) yield return TwoTouches(c + new Vector2(-60f - i * 18f, 0f), c + new Vector2(60f + i * 18f, 0f), UnityEngine.InputSystem.TouchPhase.Moved);
            yield return TwoTouches(c + new Vector2(-240f, 0f), c + new Vector2(240f, 0f), UnityEngine.InputSystem.TouchPhase.Ended);
            yield return Frames(6);
            Check("두 손가락을 벌려 확대(터치)", app.Cam.Distance < distance - 5f, distance.ToString("0") + " → " + app.Cam.Distance.ToString("0") + " m");
        }

        /// <summary>성능 표시 화면과, 화면을 오래 오가도 메모리가 계속 늘지 않는지.</summary>
        IEnumerator PerfAndMemory()
        {
            app.Data.State.Settings.ShowFps = true;
            app.OverviewCamera();
            yield return Frames(60);
            yield return Shot("perf_overlay");
            Debug.Log("[perf] 이 서버(그래픽 카드 없는 소프트웨어 렌더러)에서의 값: " + app.LastFps.ToString("0.0") + " fps, " + Screen.width + "x" + Screen.height + " — 실제 휴대폰 성능이 아님");
            app.Data.State.Settings.ShowFps = false;
            GC.Collect();
            yield return Frames(3);
            long managed0 = GC.GetTotalMemory(false), native0 = UnityEngine.Profiling.Profiler.GetTotalAllocatedMemoryLong();
            LevelDef[] loop = { app.Data.Level("wonju-04"), app.Data.Level("wonju-10") };
            for (int i = 0; i < 40; i++)
            {
                app.StartStage(loop[i % 2]);
                yield return Frames(2);
                Solve(loop[i % 2], 0);
                app.Puzzle.Test();
                app.BackToCity();
                app.Ui.ShowManage(i % 5); app.Ui.ShowGoals(i % 5); app.Ui.ShowPower(i % 2); app.Ui.ShowShop(); app.Ui.ShowWorld(); app.Ui.CloseSheet();
                if (i % 10 == 9) { app.SwitchCity(app.Data.CurrentCity == "wonju" && app.Data.State.Empire.Cities.Contains("hanseong") ? "hanseong" : "wonju"); yield return Frames(3); }
                yield return null;
            }
            if (app.Data.CurrentCity != "wonju") { app.SwitchCity("wonju"); yield return Frames(3); }
            GC.Collect();
            yield return Frames(3);
            long managed1 = GC.GetTotalMemory(false), native1 = UnityEngine.Profiling.Profiler.GetTotalAllocatedMemoryLong();
            Debug.Log("[memory] 스테이지 40회·화면 240회·도시 이동 4회 반복: 관리 메모리 " + managed0 / 1048576 + " → " + managed1 / 1048576 + " MB, 전체 할당 " + native0 / 1048576 + " → " + native1 / 1048576 + " MB");
            Check("반복 플레이 뒤 메모리 증가 40MB 이내", native1 - native0 < 40L * 1048576, "+" + (native1 - native0) / 1048576 + " MB");
        }
    }
}
