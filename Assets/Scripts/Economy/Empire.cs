using System;
using System.Collections.Generic;

namespace Blackout.Economy
{
    public sealed class ActiveJob
    {
        public string Contract;
        public long Price, EndsAt;
    }

    public sealed class ActiveDisaster
    {
        public string Type, Stage;      // Stage: 피해를 입은 구역의 스테이지 id
        public long StartedAt, DispatchEndsAt;
    }

    /// <summary>한 시간 동안의 전력 수급과 돈의 흐름.</summary>
    public sealed class PowerFlow
    {
        public double Demand, Generation, Import, Export;
        public double Sales, ImportCost, FuelCost, ExportIncome, Salaries;
        public double RenewableShare;
        public long Net { get { return (long)Math.Floor(Math.Max(0, Sales + ExportIncome - ImportCost - FuelCost - Salaries)); } }
    }

    public sealed class RankRow
    {
        public string Name;
        public long Score;
        public bool Player;
    }

    /// <summary>
    /// 회사 경영 전체: 직원·장비, 연구, 발전소, 공사 입찰, 재난, 일일 임무·업적·시즌, 통계, 상점.
    /// 화면과 무관한 규칙만 담는다. 시간은 항상 바깥에서 유닉스 초로 넘겨받는다.
    /// </summary>
    public sealed class Empire
    {
        public readonly Dictionary<string, int> Levels = new Dictionary<string, int>();
        public readonly HashSet<string> Researched = new HashSet<string>();
        public string ActiveResearch = "";
        public long ResearchEndsAt;
        public readonly Dictionary<string, string> Plants = new Dictionary<string, string>();     // 부지 id → 발전소 id
        public readonly List<ActiveJob> Jobs = new List<ActiveJob>();
        public long OfferCycle = -1;
        public readonly HashSet<string> OfferUsed = new HashSet<string>();
        public int Reputation = 10;
        public readonly Dictionary<string, long> Stats = new Dictionary<string, long>();
        public string MissionDate = "";
        public readonly Dictionary<string, long> MissionBase = new Dictionary<string, long>();
        public readonly HashSet<string> MissionClaimed = new HashSet<string>();
        public readonly HashSet<string> AchievementClaimed = new HashSet<string>();
        public long SeasonIndex = -1;
        public int SeasonXp;
        public readonly HashSet<int> SeasonFreeClaimed = new HashSet<int>();
        public readonly HashSet<int> SeasonPremiumClaimed = new HashSet<int>();
        public ActiveDisaster Disaster;
        public long LastDisasterAt;
        public int DisasterSeq;
        public readonly HashSet<string> Cities = new HashSet<string> { "wonju" };
        public readonly HashSet<string> Transactions = new HashSet<string>();                    // 이미 지급한 결제 건
        public long LastInterstitialAt;
        public int ClearsSinceInterstitial;
        public long LastCollectAt;                                                                // 마지막으로 수익을 받은 시각

        // ── 효과 합산 ───────────────────────────────────────────────────────────
        public int Level(string id)
        {
            int level;
            return Levels.TryGetValue(id, out level) ? level : 0;
        }

        /// <summary>직원·장비·연구가 주는 효과의 합. 비용 계열은 음수(할인), 수익 계열은 양수다.</summary>
        public double Mod(EmpireCatalog cat, string effect)
        {
            double total = 0;
            foreach (UpgradeDef u in cat.Upgrades)
                if (u.Effect == effect) total += u.Per * Level(u.Id);
            foreach (ResearchDef r in cat.Research)
                if (r.Effect == effect && Researched.Contains(r.Id)) total += r.Value;
            return total;
        }

        /// <summary>비용에 곱하는 값. 할인이 쌓여도 절반 아래로는 내려가지 않는다.</summary>
        public double CostFactor(EmpireCatalog cat, string effect) { return Math.Max(0.5, 1 + Mod(cat, effect)); }

        public long Stat(string key)
        {
            long v;
            return Stats.TryGetValue(key, out v) ? v : 0;
        }

        public void Count(string key, long amount = 1)
        {
            if (amount <= 0) return;
            Stats[key] = Stat(key) + amount;
        }

        // ── 직원·장비 ───────────────────────────────────────────────────────────
        public bool CanUpgrade(UpgradeDef def, Company company)
        {
            int level = Level(def.Id);
            return level < def.Max && company.Money >= def.CostAt(level);
        }

        public bool Upgrade(UpgradeDef def, Company company, long now)
        {
            int level = Level(def.Id);
            if (level >= def.Max) return false;
            if (!company.Spend(def.CostAt(level), def.Kind == "staff" ? "ledger.staff" : "ledger.equip", now)) return false;
            Levels[def.Id] = level + 1;
            Count("upgrades");
            return true;
        }

        public double SalaryPerHour(EmpireCatalog cat)
        {
            double total = 0;
            foreach (UpgradeDef u in cat.Upgrades) total += u.Salary * Level(u.Id);
            return total;
        }

        // ── 연구 ────────────────────────────────────────────────────────────────
        public bool CanStartResearch(ResearchDef def, Company company)
        {
            if (def == null || Researched.Contains(def.Id) || ActiveResearch.Length > 0) return false;
            if (def.Requires.Length > 0 && !Researched.Contains(def.Requires)) return false;
            return company.Level >= def.Level && company.Money >= def.Cost;
        }

        public bool StartResearch(ResearchDef def, Company company, long now)
        {
            if (!CanStartResearch(def, company)) return false;
            if (!company.Spend(def.Cost, "ledger.research", now)) return false;
            ActiveResearch = def.Id;
            ResearchEndsAt = now + def.Minutes * 60L;
            return true;
        }

        /// <summary>진행 중인 연구가 끝났으면 완료 처리하고 그 id 를 돌려준다.</summary>
        public string TickResearch(long now)
        {
            if (ActiveResearch.Length == 0 || now < ResearchEndsAt) return null;
            string done = ActiveResearch;
            Researched.Add(done);
            ActiveResearch = "";
            ResearchEndsAt = 0;
            Count("researchDone");
            return done;
        }

        // ── 발전소와 전력 수급 ──────────────────────────────────────────────────
        public bool CanBuildPlant(EmpireCatalog cat, PlantDef def, string site, string siteKind, Company company)
        {
            if (def == null || Plants.ContainsKey(site) || def.Site != siteKind) return false;
            if (def.Requires.Length > 0 && !Researched.Contains(def.Requires)) return false;
            return company.Money >= def.Cost;
        }

        public bool BuildPlant(EmpireCatalog cat, PlantDef def, string site, string siteKind, Company company, long now)
        {
            if (!CanBuildPlant(cat, def, site, siteKind, company)) return false;
            if (!company.Spend(def.Cost, "ledger.plant", now)) return false;
            Plants[site] = def.Id;
            Count("plantsBuilt");
            return true;
        }

        /// <summary>발전소를 철거한다. 건설비의 30%를 돌려받는다.</summary>
        public bool RemovePlant(EmpireCatalog cat, string site, Company company, long now)
        {
            string id;
            if (!Plants.TryGetValue(site, out id)) return false;
            PlantDef def = cat.Plant(id);
            Plants.Remove(site);
            if (def != null) company.Earn((long)(def.Cost * 0.3), "ledger.plant", now);
            return true;
        }

        /// <summary>발전소 한 곳의 평균 출력(kW). 날씨·시간에 따른 변동은 평균 이용률로 반영한다.</summary>
        public double PlantOutput(EmpireCatalog cat, PlantDef def)
        {
            if (def == null || def.Kw <= 0) return 0;
            double factor = def.Factor;
            if (def.Boost.Length > 0) factor *= 1 + Mod(cat, def.Boost);
            if (def.Renewable && def.Fuel <= 0 && def.Boost.Length > 0)
            {
                int ess = 0;
                foreach (string p in Plants.Values) if (p == "plant.ess") ess++;
                factor *= 1 + cat.EssBoost * Math.Min(2, ess);      // 저장장치가 남는 전기를 모아 쓰게 해 준다
            }
            return def.Kw * Math.Min(1.0, factor);
        }

        /// <summary>
        /// 수요(kW)와 전력 판매 수익으로 한 시간의 돈 흐름을 계산한다.
        /// 모자라는 전기는 전국 전력망에서 사 오고, 남는 전기는 한도 안에서 판다.
        /// </summary>
        public PowerFlow Flow(EmpireCatalog cat, double demandKw, double salesPerHour)
        {
            var f = new PowerFlow { Demand = Math.Max(0, demandKw) };
            double renewable = 0, fuel = 0;
            foreach (string id in Plants.Values)
            {
                PlantDef def = cat.Plant(id);
                double kw = PlantOutput(cat, def);
                f.Generation += kw;
                if (def != null && def.Renewable) renewable += kw;
                if (def != null) fuel += kw * def.Fuel;
            }
            double used = Math.Min(f.Generation, f.Demand);
            f.Import = f.Demand - used;
            f.Export = Math.Min(cat.ExportLimitKw, f.Generation - used);
            f.Sales = salesPerHour * (1 + Mod(cat, "income"));
            f.ImportCost = f.Import * cat.ImportPrice;
            f.FuelCost = fuel;
            f.ExportIncome = f.Export * cat.ExportPrice;
            f.Salaries = SalaryPerHour(cat);
            f.RenewableShare = f.Generation > 0 ? renewable / f.Generation : 0;
            return f;
        }

        public double OfflineCapHours(EmpireCatalog cat) { return OfflineIncome.CapHours + Mod(cat, "offlineHours"); }

        /// <summary>아직 받지 않은 수익. 게임을 켜 두든 꺼 두든 같은 규칙으로 쌓이고, 정해진 시간까지만 쌓인다.</summary>
        public long PendingIncome(EmpireCatalog cat, long netPerHour, long now)
        {
            if (LastCollectAt <= 0 || now <= LastCollectAt || netPerHour <= 0) return 0;      // 시계를 뒤로 돌린 경우도 0
            double hours = Math.Min(OfflineCapHours(cat), (now - LastCollectAt) / 3600.0);
            return (long)Math.Floor(netPerHour * hours);
        }

        /// <summary>쌓인 수익을 받는다. multiplier 는 보상형 광고를 본 경우의 배수다.</summary>
        public long CollectIncome(EmpireCatalog cat, long netPerHour, Company company, long now, double multiplier = 1)
        {
            long amount = (long)Math.Floor(PendingIncome(cat, netPerHour, now) * Math.Max(1, multiplier));
            LastCollectAt = now;
            if (amount <= 0) return 0;
            company.Earn(amount, "ledger.offline", now);
            Count("incomeCollected", amount);
            Count("moneyEarned", amount);
            return amount;
        }

        // ── 공사 입찰 ───────────────────────────────────────────────────────────
        static uint Hash(long a, long b, string s)
        {
            unchecked
            {
                uint h = 2166136261;
                h = (h ^ (uint)a) * 16777619; h = (h ^ (uint)(a >> 32)) * 16777619;
                h = (h ^ (uint)b) * 16777619; h = (h ^ (uint)(b >> 32)) * 16777619;
                if (s != null) foreach (char ch in s) h = (h ^ ch) * 16777619;
                h ^= h >> 15; h *= 2246822519; h ^= h >> 13;
                return h;
            }
        }

        public long CurrentCycle(EmpireCatalog cat, long now) { return now / (cat.OfferPeriodMinutes * 60L); }

        public long NextOffersAt(EmpireCatalog cat, long now) { return (CurrentCycle(cat, now) + 1) * cat.OfferPeriodMinutes * 60L; }

        /// <summary>지금 입찰할 수 있는 공사 3건. 일정 시간마다 바뀌고, 이미 입찰한 건은 빠진다.</summary>
        public List<ContractDef> Offers(EmpireCatalog cat, long now, int companyLevel, long seed)
        {
            long cycle = CurrentCycle(cat, now);
            if (cycle != OfferCycle) { OfferCycle = cycle; OfferUsed.Clear(); }
            var pool = cat.Contracts.FindAll(c => c.Level <= companyLevel);
            var picked = new List<ContractDef>();
            int guard = 0;
            while (picked.Count < Math.Min(3, pool.Count) && guard < 64)
            {
                ContractDef c = pool[(int)(Hash(seed, cycle, "offer" + guard) % (uint)pool.Count)];
                guard++;
                if (!picked.Contains(c)) picked.Add(c);
            }
            picked.RemoveAll(c => OfferUsed.Contains(c.Id));
            return picked;
        }

        public int JobSlots(EmpireCatalog cat, int tier) { return cat.JobSlotsByTier[Math.Max(0, Math.Min(cat.JobSlotsByTier.Length - 1, tier - 1))]; }

        public double WinChance(EmpireCatalog cat, int percent)
        {
            double p = 0.55 - (percent - 100) * 0.02 + Reputation * 0.003 + Mod(cat, "bidChance");
            return Math.Max(0.05, Math.Min(0.95, p));
        }

        public long JobCost(EmpireCatalog cat, ContractDef c) { return (long)Math.Round(c.Estimate * cat.JobCostShare); }

        public long BidPrice(ContractDef c, int percent) { return (long)Math.Round(c.Estimate * percent / 100.0); }

        /// <summary>
        /// 입찰한다. 결과는 저장 데이터의 씨앗과 공사·회차로 정해져서 같은 조건이면 늘 같다(다시 시도해 결과를 바꿀 수 없다).
        /// 낙찰되면 공사비를 먼저 내고 공사가 시작된다. 0 = 할 수 없음, 1 = 낙찰, 2 = 탈락.
        /// </summary>
        public int Bid(EmpireCatalog cat, ContractDef c, int percent, Company company, long now, long seed)
        {
            if (c == null || OfferUsed.Contains(c.Id)) return 0;
            if (Jobs.Count >= JobSlots(cat, company.Tier)) return 0;
            long cost = JobCost(cat, c);
            if (company.Money < cost) return 0;
            OfferUsed.Add(c.Id);
            Count("bidsPlaced");
            double roll = Hash(seed, CurrentCycle(cat, now), "bid" + c.Id) / 4294967296.0;
            if (roll >= WinChance(cat, percent)) return 2;
            company.Spend(cost, "ledger.jobcost", now);
            Jobs.Add(new ActiveJob { Contract = c.Id, Price = BidPrice(c, percent), EndsAt = now + c.Minutes * 60L });
            Count("bidsWon");
            return 1;
        }

        /// <summary>끝난 공사의 대금을 받는다. 받은 금액의 합을 돌려준다.</summary>
        public long CollectJobs(EmpireCatalog cat, Company company, long now)
        {
            long total = 0;
            for (int i = Jobs.Count - 1; i >= 0; i--)
            {
                if (Jobs[i].EndsAt > now) continue;
                long pay = (long)Math.Round(Jobs[i].Price * (1 + Mod(cat, "reward")));
                company.Earn(pay, "ledger.job", now);
                total += pay;
                Jobs.RemoveAt(i);
                Count("jobsDone");
                Reputation = Math.Min(100, Reputation + 2);
            }
            if (total > 0) Count("moneyEarned", total);
            return total;
        }

        // ── 재난 ────────────────────────────────────────────────────────────────
        /// <summary>조건이 되면 재난을 일으킨다. 복구한 구역이 둘 이상이고 지난 재난에서 충분히 시간이 지나야 한다.</summary>
        public ActiveDisaster MaybeStartDisaster(EmpireCatalog cat, long now, IList<string> clearedStages, long seed)
        {
            if (Disaster != null || clearedStages == null || clearedStages.Count < 2 || cat.Disasters.Count == 0) return null;
            if (LastDisasterAt == 0) LastDisasterAt = seed;
            if (now - LastDisasterAt < cat.DisasterCooldownMinutes * 60L) return null;
            DisasterSeq++;
            DisasterDef def = cat.Disasters[(int)(Hash(seed, DisasterSeq, "type") % (uint)cat.Disasters.Count)];
            string stage = clearedStages[(int)(Hash(seed, DisasterSeq, "where") % (uint)clearedStages.Count)];
            Disaster = new ActiveDisaster { Type = def.Id, Stage = stage, StartedAt = now };
            LastDisasterAt = now;
            return Disaster;
        }

        public long DispatchCost(EmpireCatalog cat, long stageReward)
        {
            DisasterDef def = Disaster != null ? cat.Disaster(Disaster.Type) : null;
            return def == null ? 0 : (long)Math.Round(stageReward * def.Cost * 0.3 / 10.0) * 10;
        }

        public long DispatchSeconds(EmpireCatalog cat)
        {
            DisasterDef def = Disaster != null ? cat.Disaster(Disaster.Type) : null;
            return def == null ? 0 : (long)Math.Round(def.Minutes * 60 * CostFactor(cat, "dispatchTime"));
        }

        /// <summary>복구반을 보낸다. 비용을 내고 정해진 시간이 지나면 복구된다.</summary>
        public bool Dispatch(EmpireCatalog cat, long stageReward, Company company, long now)
        {
            if (Disaster == null || Disaster.DispatchEndsAt > 0) return false;
            if (!company.Spend(DispatchCost(cat, stageReward), "ledger.dispatch", now)) return false;
            Disaster.DispatchEndsAt = now + DispatchSeconds(cat);
            return true;
        }

        /// <summary>복구반이 일을 마쳤으면 재난을 끝낸다. 끝났으면 true.</summary>
        public bool TickDisaster(long now)
        {
            if (Disaster == null || Disaster.DispatchEndsAt == 0 || now < Disaster.DispatchEndsAt) return false;
            ResolveDisaster(now);
            return true;
        }

        /// <summary>재난을 끝낸다(복구반 완료 또는 플레이어가 직접 복구).</summary>
        public void ResolveDisaster(long now)
        {
            if (Disaster == null) return;
            Disaster = null;
            LastDisasterAt = now;
            Count("disastersResolved");
            Reputation = Math.Min(100, Reputation + 3);
            AddSeasonXp(15);
        }

        // ── 일일 임무 · 업적 ────────────────────────────────────────────────────
        /// <summary>오늘의 임무 3개. 날짜가 바뀌면 진행도를 새로 센다.</summary>
        public List<GoalDef> TodayMissions(EmpireCatalog cat, string today)
        {
            if (MissionDate != today)
            {
                MissionDate = today;
                MissionClaimed.Clear();
                MissionBase.Clear();
                foreach (GoalDef m in cat.Missions) MissionBase[m.Stat] = Stat(m.Stat);
            }
            var picked = new List<GoalDef>();
            int guard = 0;
            while (picked.Count < Math.Min(3, cat.Missions.Count) && guard < 64)
            {
                GoalDef m = cat.Missions[(int)(Hash(0, 0, today + guard) % (uint)cat.Missions.Count)];
                guard++;
                if (!picked.Contains(m)) picked.Add(m);
            }
            return picked;
        }

        public long MissionProgress(GoalDef m)
        {
            long start;
            MissionBase.TryGetValue(m.Stat, out start);
            return Math.Max(0, Math.Min(m.Target, Stat(m.Stat) - start));
        }

        public bool ClaimMission(GoalDef m, Company company, long now)
        {
            if (m == null || MissionClaimed.Contains(m.Id) || MissionProgress(m) < m.Target) return false;
            MissionClaimed.Add(m.Id);
            company.Earn(m.Money, "ledger.mission", now);
            AddSeasonXp(m.Xp);
            return true;
        }

        public bool AchievementReady(GoalDef a) { return !AchievementClaimed.Contains(a.Id) && Stat(a.Stat) >= a.Target; }

        public bool ClaimAchievement(GoalDef a, Company company)
        {
            if (a == null || !AchievementReady(a)) return false;
            AchievementClaimed.Add(a.Id);
            company.Gems += a.Gems;
            return true;
        }

        // ── 시즌 ────────────────────────────────────────────────────────────────
        /// <summary>시즌이 바뀌었으면 점수와 수령 기록을 비운다.</summary>
        public void SyncSeason(EmpireCatalog cat, long now)
        {
            long index = now / (cat.SeasonDays * 86400L);
            if (index == SeasonIndex) return;
            SeasonIndex = index;
            SeasonXp = 0;
            SeasonFreeClaimed.Clear();
            SeasonPremiumClaimed.Clear();
        }

        public long SeasonEndsAt(EmpireCatalog cat) { return (SeasonIndex + 1) * cat.SeasonDays * 86400L; }

        public void AddSeasonXp(int xp) { if (xp > 0) SeasonXp += xp; }

        public int SeasonTier(EmpireCatalog cat) { return Math.Min(cat.SeasonFree.Count, SeasonXp / Math.Max(1, cat.SeasonTierXp)); }

        /// <summary>시즌 보상을 받는다. premium 보상은 시즌 이용권이 있어야 한다(hasPass 는 결제 스토어가 알려 준다).</summary>
        public bool ClaimSeason(EmpireCatalog cat, int tier, bool premium, bool hasPass, Company company, long now)
        {
            List<SeasonReward> track = premium ? cat.SeasonPremium : cat.SeasonFree;
            HashSet<int> claimed = premium ? SeasonPremiumClaimed : SeasonFreeClaimed;
            if (tier < 1 || tier > track.Count || tier > SeasonTier(cat) || claimed.Contains(tier)) return false;
            if (premium && !hasPass) return false;
            claimed.Add(tier);
            SeasonReward r = track[tier - 1];
            if (r.Money > 0) company.Earn(r.Money, "ledger.season", now);
            company.Gems += r.Gems;
            return true;
        }

        // ── 순위(가상의 경쟁 회사) ──────────────────────────────────────────────
        public long Score(Company company) { return Stat("moneyEarned") + Stat("starsEarned") * 500 + company.Level * 1000L; }

        public List<RankRow> Ranking(EmpireCatalog cat, Company company, long now, long createdAt, string playerName)
        {
            double days = Math.Max(0, now - createdAt) / 86400.0;
            var rows = new List<RankRow>();
            foreach (RivalDef r in cat.Rivals) rows.Add(new RankRow { Name = r.Name, Score = (long)(r.Base + r.PerDay * days) });
            rows.Add(new RankRow { Name = playerName, Score = Score(company), Player = true });
            rows.Sort((a, b) => b.Score != a.Score ? b.Score.CompareTo(a.Score) : (a.Player ? -1 : 1));
            return rows;
        }

        // ── 도시 ────────────────────────────────────────────────────────────────
        public bool CanUnlockCity(CityDef city, Company company, int starsInRequiredCity)
        {
            if (city == null || Cities.Contains(city.Id)) return false;
            if (city.Requires.Length > 0 && !Cities.Contains(city.Requires)) return false;
            return starsInRequiredCity >= city.Stars && company.Level >= city.Level && company.Money >= city.Cost;
        }

        public bool UnlockCity(CityDef city, Company company, int starsInRequiredCity, long now)
        {
            if (!CanUnlockCity(city, company, starsInRequiredCity)) return false;
            if (!company.Spend(city.Cost, "ledger.city", now)) return false;
            Cities.Add(city.Id);
            Stats["citiesUnlocked"] = Cities.Count;
            return true;
        }

        // ── 상점 ────────────────────────────────────────────────────────────────
        /// <summary>다이아로 사는 물건. 쓸 데가 없는 상황(끝낼 연구가 없음 등)이면 사지 않는다.</summary>
        public bool BuyWithGems(ShopDef item, Company company, long now)
        {
            if (item == null || company.Gems < item.Gems) return false;
            switch (item.Kind)
            {
                case "money":
                    company.Gems -= item.Gems;
                    company.Earn(item.Value, "ledger.shop", now);
                    return true;
                case "finishResearch":
                    if (ActiveResearch.Length == 0) return false;
                    company.Gems -= item.Gems;
                    ResearchEndsAt = now;
                    return true;
                case "finishJobs":
                    if (Jobs.Count == 0) return false;
                    company.Gems -= item.Gems;
                    foreach (ActiveJob j in Jobs) j.EndsAt = now;
                    return true;
                case "finishDispatch":
                    if (Disaster == null || Disaster.DispatchEndsAt == 0) return false;
                    company.Gems -= item.Gems;
                    Disaster.DispatchEndsAt = now;
                    return true;
            }
            return false;
        }

        /// <summary>결제로 산 소모품(다이아 묶음)을 지급한다. 같은 결제 건은 한 번만 지급한다.</summary>
        public bool GrantPurchase(ShopDef product, string transactionId, Company company)
        {
            if (product == null || string.IsNullOrEmpty(transactionId) || Transactions.Contains(transactionId)) return false;
            Transactions.Add(transactionId);
            if (product.Kind == "gems") company.Gems += product.Value;
            return true;
        }

        /// <summary>전면 광고를 지금 보여도 되는가: 3번 복구할 때마다, 그리고 지난 광고에서 3분이 지나야 한다.</summary>
        public bool InterstitialDue(long now, bool noAds, bool tutorialDone)
        {
            if (noAds || !tutorialDone) return false;
            return ClearsSinceInterstitial >= 3 && now - LastInterstitialAt >= 180;
        }

        public void InterstitialShown(long now) { LastInterstitialAt = now; ClearsSinceInterstitial = 0; }

        // ── 저장 ────────────────────────────────────────────────────────────────
        /// <summary>집합을 저장용 목록으로 바꾼다. 같은 내용이면 늘 같은 순서가 되게 정렬한다.</summary>
        static List<object> Sorted<T>(IEnumerable<T> items)
        {
            var sorted = new List<T>(items);
            sorted.Sort();
            var list = new List<object>();
            foreach (T item in sorted) list.Add(item);
            return list;
        }

        public Dictionary<string, object> ToJson()
        {
            var levels = new Dictionary<string, object>();
            foreach (var kv in Levels) levels[kv.Key] = kv.Value;
            var plants = new Dictionary<string, object>();
            foreach (var kv in Plants) plants[kv.Key] = kv.Value;
            var stats = new Dictionary<string, object>();
            foreach (var kv in Stats) stats[kv.Key] = kv.Value;
            var missionBase = new Dictionary<string, object>();
            foreach (var kv in MissionBase) missionBase[kv.Key] = kv.Value;
            var jobs = new List<object>();
            foreach (ActiveJob j in Jobs) jobs.Add(new Dictionary<string, object> { { "c", j.Contract }, { "p", j.Price }, { "e", j.EndsAt } });
            var o = new Dictionary<string, object>
            {
                { "levels", levels }, { "researched", Sorted(Researched) }, { "activeResearch", ActiveResearch }, { "researchEndsAt", ResearchEndsAt },
                { "plants", plants }, { "jobs", jobs }, { "offerCycle", OfferCycle }, { "offerUsed", Sorted(OfferUsed) }, { "reputation", Reputation },
                { "stats", stats }, { "missionDate", MissionDate }, { "missionBase", missionBase }, { "missionClaimed", Sorted(MissionClaimed) },
                { "achievements", Sorted(AchievementClaimed) }, { "seasonIndex", SeasonIndex }, { "seasonXp", SeasonXp },
                { "seasonFree", Sorted(SeasonFreeClaimed) }, { "seasonPremium", Sorted(SeasonPremiumClaimed) },
                { "lastDisasterAt", LastDisasterAt }, { "disasterSeq", DisasterSeq }, { "cities", Sorted(Cities) }, { "transactions", Sorted(Transactions) },
                { "lastInterstitialAt", LastInterstitialAt }, { "clearsSinceInterstitial", ClearsSinceInterstitial }, { "lastCollectAt", LastCollectAt },
            };
            if (Disaster != null)
                o["disaster"] = new Dictionary<string, object> { { "type", Disaster.Type }, { "stage", Disaster.Stage }, { "startedAt", Disaster.StartedAt }, { "dispatchEndsAt", Disaster.DispatchEndsAt } };
            return o;
        }

        public static Empire FromJson(Dictionary<string, object> o)
        {
            var e = new Empire();
            if (o == null) return e;
            Dictionary<string, object> d = o.Obj("levels");
            if (d != null) foreach (var kv in d) e.Levels[kv.Key] = Math.Max(0, (int)Convert.ToDouble(kv.Value));
            foreach (object s in o.Arr("researched")) e.Researched.Add((string)s);
            e.ActiveResearch = o.Str("activeResearch", "");
            e.ResearchEndsAt = o.Long("researchEndsAt");
            d = o.Obj("plants");
            if (d != null) foreach (var kv in d) e.Plants[kv.Key] = (string)kv.Value;
            foreach (object item in o.Arr("jobs"))
            {
                var j = (Dictionary<string, object>)item;
                e.Jobs.Add(new ActiveJob { Contract = j.Str("c", ""), Price = j.Long("p"), EndsAt = j.Long("e") });
            }
            e.OfferCycle = o.Long("offerCycle", -1);
            foreach (object s in o.Arr("offerUsed")) e.OfferUsed.Add((string)s);
            e.Reputation = Math.Max(0, Math.Min(100, o.Int("reputation", 10)));
            d = o.Obj("stats");
            if (d != null) foreach (var kv in d) e.Stats[kv.Key] = Math.Max(0, (long)Convert.ToDouble(kv.Value));
            e.MissionDate = o.Str("missionDate", "");
            d = o.Obj("missionBase");
            if (d != null) foreach (var kv in d) e.MissionBase[kv.Key] = (long)Convert.ToDouble(kv.Value);
            foreach (object s in o.Arr("missionClaimed")) e.MissionClaimed.Add((string)s);
            foreach (object s in o.Arr("achievements")) e.AchievementClaimed.Add((string)s);
            e.SeasonIndex = o.Long("seasonIndex", -1);
            e.SeasonXp = Math.Max(0, o.Int("seasonXp"));
            foreach (object s in o.Arr("seasonFree")) e.SeasonFreeClaimed.Add((int)Convert.ToDouble(s));
            foreach (object s in o.Arr("seasonPremium")) e.SeasonPremiumClaimed.Add((int)Convert.ToDouble(s));
            Dictionary<string, object> dis = o.Obj("disaster");
            if (dis != null) e.Disaster = new ActiveDisaster { Type = dis.Str("type", ""), Stage = dis.Str("stage", ""), StartedAt = dis.Long("startedAt"), DispatchEndsAt = dis.Long("dispatchEndsAt") };
            e.LastDisasterAt = o.Long("lastDisasterAt");
            e.DisasterSeq = o.Int("disasterSeq");
            e.Cities.Clear();
            foreach (object s in o.Arr("cities")) e.Cities.Add((string)s);
            if (e.Cities.Count == 0) e.Cities.Add("wonju");
            foreach (object s in o.Arr("transactions")) e.Transactions.Add((string)s);
            e.LastInterstitialAt = o.Long("lastInterstitialAt");
            e.ClearsSinceInterstitial = o.Int("clearsSinceInterstitial");
            e.LastCollectAt = o.Long("lastCollectAt");
            return e;
        }
    }
}
