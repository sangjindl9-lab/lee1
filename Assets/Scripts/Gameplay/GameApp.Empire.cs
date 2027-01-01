using System;
using System.Collections.Generic;
using Blackout.City;
using Blackout.Economy;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.Services;
using UnityEngine;
using UnityEngine.InputSystem;
using Touch = UnityEngine.InputSystem.EnhancedTouch.Touch;

namespace Blackout
{
    /// <summary>경영·발전·재난·임무·상점·도시 전환 등 퍼즐 바깥의 흐름.</summary>
    public sealed partial class GameApp
    {
        public IAdService Ads { get; private set; }
        public IStoreService Store { get; private set; }
        public Weather Sky { get; private set; }
        public bool NoAds { get { return Store != null && Store.Owns("iap.noads"); } }
        public bool HasSeasonPass { get { return Store != null && Store.Owns("iap.season"); } }
        /// <summary>재난 구역을 직접 복구하려고 들어간 퍼즐인가.</summary>
        bool repairingDisaster;
        float empireTimer;
        /// <summary>최근 0.5초 평균 초당 프레임 수(성능 표시를 켰을 때만 갱신).</summary>
        public float LastFps;
        int tutorialStep = -1;
        Color Amber { get { return Blackout.UI.Ui.Amber; } }
        Color Green { get { return Blackout.UI.Ui.Green; } }
        Color Red { get { return Blackout.UI.Ui.Red; } }
        EmpireCatalog Balance { get { return Data.Balance; } }
        Empire Emp { get { return Data.State.Empire; } }
        Company Co { get { return Data.State.Company; } }
        string T(string key, params object[] args) { return Data.Loc.T(key, args); }

        void InitServices()
        {
            if (BuildInfo.TestServices)
            {
                var ads = new TestAds();
                ads.Present = (seconds, skippable, done) => Ui.ShowTestAd(seconds, skippable, done);
                Ads = ads;
                var consumables = new List<string>();
                foreach (ShopDef p in Balance.Iap) if (p.Kind == "gems") consumables.Add(p.Id);
                var store = new TestStore(consumables);
                store.Confirm = (product, price, done) => Ui.ConfirmTestPurchase(product, price, done);
                Store = store;
            }
            else { Ads = new NoAds(); Store = new NoStore(); }
            Telemetry.Consent = Data.State.Settings.AnalyticsConsent == "granted";
            Sky = Weather.Create(Rig.Cam);
            ApplyWeather();
        }

        // ── 도시 상태를 화면에 반영 ─────────────────────────────────────────────
        /// <summary>지금 도시의 구역 전력·발전소 모델·날씨를 저장 상태에 맞춘다.</summary>
        public void SyncCity()
        {
            foreach (LevelDef level in Data.Levels)
            {
                bool down = Emp.Disaster != null && Emp.Disaster.Stage == level.Id;
                City.Power.Set(level.District, Data.State.Progress.Cleared(level.Id) && !down ? 1f : 0f);
            }
            foreach (CityView.Site site in City.Sites)
            {
                string plant;
                PlantDef def = Emp.Plants.TryGetValue(Data.CurrentCity + "/" + site.Id, out plant) ? Balance.Plant(plant) : null;
                City.SetPlant(site.Id, def != null ? def.Model : null);
            }
            ApplyWeather();
        }

        void ApplyWeather()
        {
            if (Sky == null) return;
            DisasterDef def = Emp.Disaster != null && GameData.CityOf(Emp.Disaster.Stage) == Data.CurrentCity ? Balance.Disaster(Emp.Disaster.Type) : null;
            string weather = def != null ? def.Weather : "none";
            if (Sky.Current != weather) Sky.Set(weather);
            Rig.Storm = weather == "none" ? 0f : 1f;
            Rig.SetTime(Rig.Night);
        }

        /// <summary>도시를 바꾼다. 3D 도시를 새로 조립한다.</summary>
        public void SwitchCity(string cityId)
        {
            Ui.CloseSheet();
            if (!Data.Cities.ContainsKey(cityId) || !Emp.Cities.Contains(cityId) || cityId == Data.CurrentCity) return;
            if (Puzzle != null) { Puzzle.End(); Puzzle = null; }
            Data.State.CurrentCity = cityId;
            Destroy(City.gameObject);
            City = CityView.Create(Data.City);
            Cam.Limits = Rect.MinMaxRect(City.Bounds.xMin + 10f, City.Bounds.yMin + 10f, City.Bounds.xMax - 10f, City.Bounds.yMax - 10f);
            SyncCity();
            Data.Save();
            Ui.CloseSheet();
            BackToCity();
            Telemetry.Track("city_switch", "city", cityId);
        }

        public void UnlockCity(CityDef city)
        {
            if (!Emp.UnlockCity(city, Co, Data.StarsIn(city.Requires), GameData.Now)) { Ui.Toast(T("toast.cannot"), Red); Sfx.Play("error"); return; }
            Sfx.Play("success");
            Data.Save();
            Telemetry.Track("city_unlock", "city", city.Id);
            SwitchCity(city.Id);
        }

        // ── 매초 갱신 ───────────────────────────────────────────────────────────
        void EmpireUpdate()
        {
            if (Sky != null) { Sky.Focus = Cam.Target; Sky.SetSky(Rig.Night, RenderSettings.fogColor); }
            Sfx.Music(Puzzle != null ? "puzzle" : "city");
            Sfx.Rain(Sky != null && Sky.Current == "rain");
            if (titleOrbit || Data.State == null) return;
            empireTimer += Time.unscaledDeltaTime;
            if (empireTimer < 1f) return;
            empireTimer -= 1f;
            Emp.Stats["playSeconds"] = Emp.Stat("playSeconds") + 1;
            long now = GameData.Now;
            Emp.SyncSeason(Balance, now);
            string done = Emp.TickResearch(now);
            if (done != null)
            {
                Sfx.Play("success");
                Ui.Toast(T("toast.research_done", T(done)), Green);
                Data.Save();
                Ui.Reopen();
            }
            if (Emp.TickDisaster(now)) DisasterResolved(false);
            if (Puzzle == null && Data.State.TutorialDone && !scripted)
            {
                ActiveDisaster started = Emp.MaybeStartDisaster(Balance, now, Data.ClearedStages(), Data.State.CreatedAt);
                if (started != null) DisasterStarted();
            }
            Ui.RefreshLive();
        }

        // ── 수익 ────────────────────────────────────────────────────────────────
        public void CollectIncome(bool doubled)
        {
            if (doubled && Ads.Available)
            {
                Ads.ShowRewarded("income", result =>
                {
                    if (result == AdResult.Completed) { Emp.Count("adsWatched"); FinishCollect(2); }
                    else Ui.Toast(T("toast.ad_failed"), Red);
                });
                return;
            }
            FinishCollect(1);
        }

        void FinishCollect(double multiplier)
        {
            long got = Data.CollectIncome(multiplier);
            if (got <= 0) return;
            Sfx.Play("coin");
            Data.Save();
            Ui.Toast("+" + Data.Loc.Number(got), Amber);
            Telemetry.Track("income_collect", "amount", got, "x", multiplier);
            if (Puzzle == null) Ui.ShowCityHud();
        }

        // ── 직원·장비·연구 ──────────────────────────────────────────────────────
        public void Upgrade(UpgradeDef def)
        {
            if (!Emp.Upgrade(def, Co, GameData.Now)) { Ui.Toast(T("toast.no_money"), Red); Sfx.Play("error"); return; }
            Sfx.Play("coin");
            Data.Save();
            Telemetry.Track("upgrade", "id", def.Id, "level", Emp.Level(def.Id));
            Ui.Reopen();
        }

        public void StartResearch(ResearchDef def)
        {
            if (!Emp.StartResearch(def, Co, GameData.Now)) { Ui.Toast(T("toast.cannot"), Red); Sfx.Play("error"); return; }
            Sfx.Play("connect");
            Data.Save();
            Telemetry.Track("research", "id", def.Id);
            Ui.Reopen();
        }

        /// <summary>광고를 보고 진행 중인 연구 시간을 30분 줄인다.</summary>
        public void SpeedResearchWithAd()
        {
            if (Emp.ActiveResearch.Length == 0 || !Ads.Available) return;
            Ads.ShowRewarded("research", result =>
            {
                if (result != AdResult.Completed) { Ui.Toast(T("toast.ad_failed"), Red); return; }
                Emp.Count("adsWatched");
                Emp.ResearchEndsAt -= 30 * 60;
                Data.Save();
                Ui.Reopen();
            });
        }

        // ── 발전소 ──────────────────────────────────────────────────────────────
        public void BuildPlant(CityView.Site site, PlantDef def)
        {
            string key = Data.CurrentCity + "/" + site.Id;
            if (!Emp.BuildPlant(Balance, def, key, site.Kind, Co, GameData.Now)) { Ui.Toast(T("toast.cannot"), Red); Sfx.Play("error"); return; }
            Sfx.Play("success");
            City.SetPlant(site.Id, def.Model);
            Data.Save();
            Telemetry.Track("plant_build", "id", def.Id);
            Ui.CloseSheet();
            Cam.Focus(site.Position, 170f, Cam.Yaw, 40f, scripted ? 0.05f : 1f);
            Ui.ShowCityHud();
        }

        public void RemovePlant(CityView.Site site)
        {
            if (!Emp.RemovePlant(Balance, Data.CurrentCity + "/" + site.Id, Co, GameData.Now)) return;
            City.SetPlant(site.Id, null);
            Data.Save();
            Ui.CloseSheet();
            Ui.ShowCityHud();
        }

        public void FocusSite(CityView.Site site)
        {
            Ui.CloseSheet();
            Cam.Focus(site.Position, 170f, Cam.Yaw, 40f, scripted ? 0.05f : 1f);
        }

        // ── 공사 입찰 ───────────────────────────────────────────────────────────
        public void Bid(ContractDef contract, int percent)
        {
            int result = Emp.Bid(Balance, contract, percent, Co, GameData.Now, Data.State.CreatedAt);
            if (result == 0) { Ui.Toast(T("toast.cannot"), Red); Sfx.Play("error"); return; }
            Sfx.Play(result == 1 ? "success" : "error");
            Ui.Toast(T(result == 1 ? "toast.bid_won" : "toast.bid_lost"), result == 1 ? Green : Red);
            Data.Save();
            Telemetry.Track("bid", "id", contract.Id, "percent", percent, "won", result == 1);
            Ui.Reopen();
        }

        public void CollectJobs()
        {
            long got = Emp.CollectJobs(Balance, Co, GameData.Now);
            if (got <= 0) return;
            Sfx.Play("coin");
            Ui.Toast("+" + Data.Loc.Number(got), Amber);
            Data.Save();
            Ui.Reopen();
        }

        // ── 재난 ────────────────────────────────────────────────────────────────
        void DisasterStarted()
        {
            Sfx.Play("error");
            SyncCity();
            Data.Save();
            Telemetry.Track("disaster", "type", Emp.Disaster.Type, "stage", Emp.Disaster.Stage);
            if (Puzzle == null && !Ui.SheetOpen) { Ui.ShowCityHud(); Ui.ShowDisaster(); }
        }

        void DisasterResolved(bool byHand)
        {
            Sfx.Play("success");
            SyncCity();
            Data.Save();
            Ui.Toast(T("toast.disaster_done"), Green);
            if (Puzzle == null) Ui.ShowCityHud();
        }

        /// <summary>억지로 재난을 일으킨다(자동 촬영과 시험용).</summary>
        public void ForceDisaster(string type, string stageId)
        {
            Emp.Disaster = new ActiveDisaster { Type = type, Stage = stageId, StartedAt = GameData.Now };
            DisasterStarted();
        }

        public LevelDef DisasterLevel { get { return Emp.Disaster != null ? Data.Level(Emp.Disaster.Stage) : null; } }

        public void Dispatch()
        {
            LevelDef level = DisasterLevel;
            if (level == null) return;
            if (!Emp.Dispatch(Balance, level.RewardMoney, Co, GameData.Now)) { Ui.Toast(T("toast.no_money"), Red); Sfx.Play("error"); return; }
            Sfx.Play("connect");
            Data.Save();
            Ui.ShowCityHud();
            Ui.ShowDisaster();
        }

        /// <summary>재난 구역에 직접 들어가 퍼즐로 복구한다.</summary>
        public void RepairDisasterByHand()
        {
            LevelDef level = DisasterLevel;
            if (level == null) return;
            if (GameData.CityOf(level.Id) != Data.CurrentCity) SwitchCity(GameData.CityOf(level.Id));
            Ui.CloseSheet();
            StartStage(level);
            repairingDisaster = true;
        }

        public void FocusDisaster()
        {
            LevelDef level = DisasterLevel;
            if (level == null || GameData.CityOf(level.Id) != Data.CurrentCity || !City.Power.HasDistrict(level.District)) return;
            Rect r = City.Power.DistrictRect(level.District);
            Cam.Focus(new Vector3(r.center.x, 0f, r.center.y), 300f, Cam.Yaw, 40f, scripted ? 0.05f : 1f);
        }

        // ── 임무·업적·시즌 ──────────────────────────────────────────────────────
        public void ClaimMission(GoalDef mission)
        {
            if (!Emp.ClaimMission(mission, Co, GameData.Now)) return;
            Sfx.Play("coin");
            Ui.Toast("+" + Data.Loc.Number(mission.Money), Amber);
            Data.Save();
            Ui.Reopen();
        }

        public void ClaimAchievement(GoalDef achievement)
        {
            if (!Emp.ClaimAchievement(achievement, Co)) return;
            Sfx.Play("success");
            Data.Save();
            Ui.Reopen();
        }

        public void ClaimSeason(int tier, bool premium)
        {
            if (!Emp.ClaimSeason(Balance, tier, premium, HasSeasonPass, Co, GameData.Now)) return;
            Sfx.Play("coin");
            Data.Save();
            Ui.Reopen();
        }

        // ── 상점 ────────────────────────────────────────────────────────────────
        public void BuyWithGems(ShopDef item)
        {
            if (!Emp.BuyWithGems(item, Co, GameData.Now)) { Ui.Toast(T("toast.cannot"), Red); Sfx.Play("error"); return; }
            Sfx.Play("coin");
            Data.Save();
            Ui.Reopen();
        }

        /// <summary>
        /// 결제 상품을 산다. 지급은 스토어가 성공을 알려 준 뒤에만 하고, 같은 결제 건은 한 번만 지급한다.
        /// 광고 제거·시즌 이용권은 저장 파일에 적지 않고 스토어의 보유 목록으로 판단한다.
        /// </summary>
        public void BuyProduct(ShopDef product)
        {
            if (!Store.Available) return;
            Store.Purchase(product.Id, result =>
            {
                if (!result.Success)
                {
                    if (result.Error != "cancelled") Ui.Toast(T("toast.purchase_failed"), Red);
                    return;
                }
                if (product.Kind == "gems") Emp.GrantPurchase(product, result.TransactionId, Co);
                Sfx.Play("success");
                Data.Save();
                Telemetry.Track("purchase", "id", product.Id);
                Ui.Toast(T("toast.purchase_done"), Green);
                Ui.Reopen();
            });
        }

        public void RestorePurchases()
        {
            if (!Store.Available) return;
            Store.Restore(owned =>
            {
                Ui.Toast(T("toast.restored", owned.Count), Green);
                Ui.Reopen();
            });
        }

        /// <summary>복구를 마친 뒤 조건이 되면 전면 광고를 보여 주고 이어서 next 를 실행한다.</summary>
        void MaybeInterstitial(Action next)
        {
            if (Ads.Available && Emp.InterstitialDue(GameData.Now, NoAds, Data.State.TutorialDone))
            {
                Emp.InterstitialShown(GameData.Now);
                Ads.ShowInterstitial("stage", next);
                return;
            }
            next();
        }

        /// <summary>결과 화면에서 광고를 보고 공사대금을 절반 더 받는다(한 판에 한 번).</summary>
        public void BonusRewardWithAd(long baseMoney, Action done)
        {
            if (!Ads.Available || baseMoney <= 0) return;
            Ads.ShowRewarded("result", result =>
            {
                if (result != AdResult.Completed) { Ui.Toast(T("toast.ad_failed"), Red); return; }
                long bonus = baseMoney / 2;
                Emp.Count("adsWatched");
                Co.Earn(bonus, "ledger.ad", GameData.Now);
                Emp.Count("moneyEarned", bonus);
                Sfx.Play("coin");
                Data.Save();
                Ui.Toast("+" + Data.Loc.Number(bonus), Amber);
                if (done != null) done();
            });
        }

        // ── 저장 데이터 관리 ────────────────────────────────────────────────────
        public void SaveNow()
        {
            Data.Save();
            Sfx.Play("click");
            Ui.Toast(T("toast.saved"), Green);
        }

        public void ExportSave()
        {
            GUIUtility.systemCopyBuffer = Data.ExportSave();
            Ui.Toast(T("toast.exported"), Green);
        }

        public void ImportSave()
        {
            if (!Data.ImportSave(GUIUtility.systemCopyBuffer)) { Ui.Toast(T("toast.import_failed"), Red); Sfx.Play("error"); return; }
            if (!Data.Cities.ContainsKey(Data.State.CurrentCity)) Data.State.CurrentCity = GameData.FirstCity;
            Destroy(City.gameObject);
            City = CityView.Create(Data.City);
            SyncCity();
            Ui.CloseSheet();
            BackToCity();
            Ui.Toast(T("toast.imported"), Green);
        }

        // ── 튜토리얼 ────────────────────────────────────────────────────────────
        /// <summary>첫 스테이지에서 단계별로 할 일을 알려 준다. 플레이어가 해당 행동을 하면 다음으로 넘어간다.</summary>
        void TutorialUpdate()
        {
            if (Data.State.TutorialDone || (scripted && !TutorialInShots)) { if (tutorialStep >= 0) { tutorialStep = -1; Ui.HideCoach(); } return; }
            int step = -1;
            if (Puzzle != null && Puzzle.Level.Index == 1 && Puzzle.Level.City == GameData.FirstCity)
            {
                int built = 0, loads = 0;
                foreach (GridLine l in Puzzle.Session.Lines) if (!l.Fixed) built++;
                foreach (GridNode n in Puzzle.Session.Nodes) if (n.Kind == NodeKind.Load) loads++;
                if (Puzzle.Finished) step = -1;
                else if (Puzzle.Restoring) step = -1;
                else if (built == 0) step = 0;
                else if (built < loads) step = 1;
                else if (Puzzle.LastOutcome == null || !Puzzle.LastOutcome.Success) step = 2;
                else step = 3;
            }
            else if (Puzzle == null && !titleOrbit && Data.State.Progress.Stages.Count == 0 && !Ui.SheetOpen) step = 4;
            else if (Puzzle == null && !titleOrbit && Data.State.Progress.Stages.Count > 0)
            {
                // 첫 복구를 마치고 도시로 돌아왔다: 안내를 끝낸다
                Data.State.TutorialDone = true;
                Data.Save();
                Ui.ShowNotice(T("tutorial.done_title"), T("tutorial.done_body"), "company", Blackout.UI.Ui.Cyan);
            }
            if (step == tutorialStep) return;
            tutorialStep = step;
            if (step < 0) Ui.HideCoach();
            else Ui.ShowCoach(step + 1, 5, T("tutorial.step" + (step + 1), T(step == 3 ? "puzzle.restore" : "tab.restore")));
        }

        /// <summary>자동 촬영 중에도 안내를 보이게 할지(튜토리얼 장면을 찍을 때만 켠다).</summary>
        public bool TutorialInShots;

        // ── 도시 화면에서 건물·부지 누르기 ──────────────────────────────────────
        Vector2 tapStart;
        bool tapTracking;

        void CityTapUpdate()
        {
            if (Puzzle != null || titleOrbit || Ui.Hidden || Ui.SheetOpen) { tapTracking = false; return; }
            bool down = false, up = false;
            Vector2 pos = Vector2.zero;
            var touches = Touch.activeTouches;
            if (touches.Count == 1)
            {
                pos = touches[0].screenPosition;
                down = touches[0].phase == UnityEngine.InputSystem.TouchPhase.Began;
                up = touches[0].phase == UnityEngine.InputSystem.TouchPhase.Ended;
            }
            else if (touches.Count == 0 && Mouse.current != null)
            {
                pos = Mouse.current.position.ReadValue();
                down = Mouse.current.leftButton.wasPressedThisFrame;
                up = Mouse.current.leftButton.wasReleasedThisFrame;
            }
            if (down) { tapTracking = !OverUi(pos); tapStart = pos; }
            if (!up || !tapTracking) return;
            tapTracking = false;
            if ((pos - tapStart).magnitude > 16f || Cam.Dragged) return;
            float radius = Mathf.Max(54f, Screen.dpi > 0 ? Screen.dpi * 0.3f : 64f);
            CityView.Site site = City.PickSite(Rig.Cam, pos, radius);
            if (site != null) { Sfx.Play("click"); Ui.ShowSite(site); return; }
            string building = City.PickBuilding(Rig.Cam, pos, radius);
            if (building != null) { Sfx.Play("click"); Ui.ShowBuilding(building); }
        }
    }
}
