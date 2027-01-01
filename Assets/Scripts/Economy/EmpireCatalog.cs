using System;
using System.Collections.Generic;

namespace Blackout.Economy
{
    /// <summary>직원·장비(여러 단계로 올리는 것). 단계마다 효과가 더해지고 직원은 시간당 인건비가 든다.</summary>
    public sealed class UpgradeDef
    {
        public string Id, Kind, Effect;
        public int Max;
        public long Cost;
        public double Growth, Per, Salary;

        /// <summary>level 단계에서 다음 단계로 올리는 비용.</summary>
        public long CostAt(int level) { return (long)Math.Round(Cost * Math.Pow(Growth, level) / 10.0) * 10; }
    }

    public sealed class ResearchDef
    {
        public string Id, Requires, Effect;
        public long Cost;
        public int Minutes, Level;
        public double Value;
    }

    public sealed class PlantDef
    {
        public string Id, Site, Requires, Boost, Model;
        public long Cost;
        public double Kw, Factor, Fuel;
        public bool Renewable;
    }

    public sealed class ContractDef
    {
        public string Id;
        public long Estimate;
        public int Minutes, Level;
    }

    public sealed class GoalDef
    {
        public string Id, Stat;
        public long Target, Money, Gems;
        public int Xp;
    }

    public sealed class DisasterDef
    {
        public string Id, Weather;
        public int Minutes;
        public double Cost;
    }

    public sealed class ShopDef
    {
        public string Id, Kind;
        public long Gems, Value;
    }

    public sealed class CityDef
    {
        public string Id, Requires;
        public int Stars, Level;
        public long Cost;
    }

    public sealed class RivalDef
    {
        public string Name;
        public double Base, PerDay;
    }

    public sealed class SeasonReward
    {
        public long Money, Gems;
    }

    /// <summary>경영·발전·임무·상점의 균형 값. Assets/Data/Balance/Resources/Balance/empire.json 에서 읽는다.</summary>
    public sealed class EmpireCatalog
    {
        public double ImportPrice = 0.25, ExportPrice = 0.08, ExportLimitKw = 1500, EssBoost = 0.25, JobCostShare = 0.6;
        public int OfferPeriodMinutes = 240, DisasterCooldownMinutes = 45, SeasonDays = 28, SeasonTierXp = 100;
        public int[] JobSlotsByTier = { 1, 1, 2, 2, 3, 3 };
        public int[] BidPercents = { 85, 95, 105, 115 };
        public readonly List<UpgradeDef> Upgrades = new List<UpgradeDef>();
        public readonly List<ResearchDef> Research = new List<ResearchDef>();
        public readonly List<PlantDef> Plants = new List<PlantDef>();
        public readonly List<ContractDef> Contracts = new List<ContractDef>();
        public readonly List<GoalDef> Missions = new List<GoalDef>();
        public readonly List<GoalDef> Achievements = new List<GoalDef>();
        public readonly List<DisasterDef> Disasters = new List<DisasterDef>();
        public readonly List<ShopDef> Shop = new List<ShopDef>();
        public readonly List<ShopDef> Iap = new List<ShopDef>();
        public readonly List<CityDef> Cities = new List<CityDef>();
        public readonly List<RivalDef> Rivals = new List<RivalDef>();
        public readonly List<SeasonReward> SeasonFree = new List<SeasonReward>();
        public readonly List<SeasonReward> SeasonPremium = new List<SeasonReward>();

        public UpgradeDef Upgrade(string id) { return Upgrades.Find(u => u.Id == id); }
        public ResearchDef Find(string id) { return Research.Find(r => r.Id == id); }
        public PlantDef Plant(string id) { return Plants.Find(p => p.Id == id); }
        public ContractDef Contract(string id) { return Contracts.Find(c => c.Id == id); }
        public DisasterDef Disaster(string id) { return Disasters.Find(d => d.Id == id); }
        public CityDef City(string id) { return Cities.Find(c => c.Id == id); }

        static IEnumerable<Dictionary<string, object>> Each(Dictionary<string, object> o, string key)
        {
            foreach (object item in o.Arr(key)) yield return (Dictionary<string, object>)item;
        }

        static int[] Ints(Dictionary<string, object> o, string key, int[] fallback)
        {
            List<object> list = o.Arr(key);
            if (list.Count == 0) return fallback;
            var result = new int[list.Count];
            for (int i = 0; i < list.Count; i++) result[i] = (int)Convert.ToDouble(list[i], System.Globalization.CultureInfo.InvariantCulture);
            return result;
        }

        public static EmpireCatalog FromJson(string text)
        {
            Dictionary<string, object> o = Json.ParseObject(text);
            var c = new EmpireCatalog();
            c.ImportPrice = o.Num("importPrice", c.ImportPrice);
            c.ExportPrice = o.Num("exportPrice", c.ExportPrice);
            c.ExportLimitKw = o.Num("exportLimitKw", c.ExportLimitKw);
            c.EssBoost = o.Num("essBoost", c.EssBoost);
            c.JobCostShare = o.Num("jobCostShare", c.JobCostShare);
            c.OfferPeriodMinutes = o.Int("offerPeriodMinutes", c.OfferPeriodMinutes);
            c.DisasterCooldownMinutes = o.Int("disasterCooldownMinutes", c.DisasterCooldownMinutes);
            c.SeasonDays = o.Int("seasonDays", c.SeasonDays);
            c.SeasonTierXp = o.Int("seasonTierXp", c.SeasonTierXp);
            c.JobSlotsByTier = Ints(o, "jobSlotsByTier", c.JobSlotsByTier);
            c.BidPercents = Ints(o, "bidPercents", c.BidPercents);
            foreach (var u in Each(o, "upgrades"))
                c.Upgrades.Add(new UpgradeDef { Id = u.Str("id"), Kind = u.Str("kind"), Max = u.Int("max"), Cost = u.Long("cost"), Growth = u.Num("growth", 1.5), Effect = u.Str("effect"), Per = u.Num("per"), Salary = u.Num("salary") });
            foreach (var r in Each(o, "research"))
                c.Research.Add(new ResearchDef { Id = r.Str("id"), Cost = r.Long("cost"), Minutes = r.Int("minutes"), Requires = r.Str("requires", ""), Effect = r.Str("effect"), Value = r.Num("value"), Level = r.Int("level", 1) });
            foreach (var p in Each(o, "plants"))
                c.Plants.Add(new PlantDef { Id = p.Str("id"), Cost = p.Long("cost"), Kw = p.Num("kw"), Factor = p.Num("factor"), Fuel = p.Num("fuel"), Site = p.Str("site", "field"), Requires = p.Str("requires", ""), Renewable = p.Bool("renewable"), Boost = p.Str("boost", ""), Model = p.Str("model", "") });
            foreach (var k in Each(o, "contracts"))
                c.Contracts.Add(new ContractDef { Id = k.Str("id"), Estimate = k.Long("estimate"), Minutes = k.Int("minutes"), Level = k.Int("level", 1) });
            foreach (var m in Each(o, "missions"))
                c.Missions.Add(new GoalDef { Id = m.Str("id"), Stat = m.Str("stat"), Target = m.Long("target"), Money = m.Long("money"), Xp = m.Int("xp") });
            foreach (var a in Each(o, "achievements"))
                c.Achievements.Add(new GoalDef { Id = a.Str("id"), Stat = a.Str("stat"), Target = a.Long("target"), Gems = a.Long("gems") });
            foreach (var d in Each(o, "disasters"))
                c.Disasters.Add(new DisasterDef { Id = d.Str("id"), Weather = d.Str("weather", "none"), Minutes = d.Int("minutes"), Cost = d.Num("cost") });
            foreach (var s in Each(o, "shop"))
                c.Shop.Add(new ShopDef { Id = s.Str("id"), Kind = s.Str("kind"), Gems = s.Long("gems"), Value = s.Long("value") });
            foreach (var s in Each(o, "iap"))
                c.Iap.Add(new ShopDef { Id = s.Str("id"), Kind = s.Str("kind"), Value = s.Long("value") });
            foreach (var t in Each(o, "cities"))
                c.Cities.Add(new CityDef { Id = t.Str("id"), Requires = t.Str("requires", ""), Stars = t.Int("stars"), Cost = t.Long("cost"), Level = t.Int("level", 1) });
            foreach (var r in Each(o, "rivals"))
                c.Rivals.Add(new RivalDef { Name = r.Str("name"), Base = r.Num("base"), PerDay = r.Num("perDay") });
            foreach (var r in Each(o, "seasonFree")) c.SeasonFree.Add(new SeasonReward { Money = r.Long("money"), Gems = r.Long("gems") });
            foreach (var r in Each(o, "seasonPremium")) c.SeasonPremium.Add(new SeasonReward { Money = r.Long("money"), Gems = r.Long("gems") });
            return c;
        }
    }
}
