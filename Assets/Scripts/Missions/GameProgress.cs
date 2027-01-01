using System;
using System.Collections.Generic;
using Blackout.Economy;
using Blackout.PowerGrid;

namespace Blackout.Missions
{
    public sealed class StageRecord
    {
        public int Stars;
        public int BestSpent = -1;
        public int Clears;
    }

    public sealed class StageReward
    {
        public long Money;
        public int Xp;
        public bool FirstClear;
        public int NewStars;
    }

    /// <summary>스테이지 진행도와 보상. 같은 보상을 두 번 주지 않는 규칙이 여기 있다.</summary>
    public sealed class GameProgress
    {
        public readonly Dictionary<string, StageRecord> Stages = new Dictionary<string, StageRecord>();
        public int DailyDay;                 // 다음에 받을 출석 보상 칸(0~6)
        public string LastDailyDate = "";    // 마지막으로 받은 날짜(yyyy-MM-dd, 기기 현지 시각)
        public static readonly int[] DailyMoney = { 200, 300, 400, 500, 700, 900, 1500 };

        public StageRecord Record(string stageId)
        {
            StageRecord r;
            return Stages.TryGetValue(stageId, out r) ? r : null;
        }

        public int Stars(string stageId)
        {
            StageRecord r = Record(stageId);
            return r == null ? 0 : r.Stars;
        }

        public bool Cleared(string stageId) { return Stars(stageId) > 0; }

        public int TotalStars()
        {
            int total = 0;
            foreach (StageRecord r in Stages.Values) total += r.Stars;
            return total;
        }

        /// <summary>
        /// 첫 복구는 공사대금 전액, 새로 딴 별 하나마다 25%를 더 준다. 이미 받은 별은 다시 주지 않고,
        /// 다시 깨면 유지보수 대금으로 10%만 준다.
        /// </summary>
        public StageReward Complete(LevelDef level, StageOutcome outcome, Company company, long now)
        {
            return Complete(level, outcome, company, now, null, null, 0, 0);
        }

        /// <summary>경영 효과(공사대금·경험치 보너스)를 반영하고 통계·시즌 점수를 함께 올린다.</summary>
        public StageReward Complete(LevelDef level, StageOutcome outcome, Company company, long now, Empire empire, EmpireCatalog cat, double wireMeters, int buildings)
        {
            var reward = new StageReward();
            if (!outcome.Success) return reward;
            StageRecord record = Record(level.Id);
            if (record == null) { record = new StageRecord(); Stages[level.Id] = record; }

            reward.FirstClear = record.Clears == 0;
            reward.NewStars = Math.Max(0, outcome.Stars - record.Stars);
            if (reward.FirstClear)
            {
                reward.Money = level.RewardMoney;
                reward.Xp = level.RewardXp;
                reward.Money += (long)Math.Round(level.RewardMoney * 0.25 * Math.Max(0, outcome.Stars - 1));
                reward.Xp += level.RewardXp / 4 * Math.Max(0, outcome.Stars - 1);
            }
            else
            {
                reward.Money = (long)Math.Round(level.RewardMoney * 0.10) + (long)Math.Round(level.RewardMoney * 0.25 * reward.NewStars);
                reward.Xp = level.RewardXp / 4 * reward.NewStars;
            }

            if (empire != null && cat != null)
            {
                reward.Money = (long)Math.Round(reward.Money * (1 + empire.Mod(cat, "reward")));
                reward.Xp = (int)Math.Round(reward.Xp * (1 + empire.Mod(cat, "xp")));
                empire.Count("stagesCleared");
                empire.Count("starsEarned", reward.NewStars);
                empire.Count("moneyEarned", reward.Money);
                empire.Count("wireMeters", (long)Math.Round(wireMeters));
                if (reward.FirstClear) empire.Count("buildingsRestored", buildings);
                empire.AddSeasonXp(reward.FirstClear ? 20 : 5);
                empire.ClearsSinceInterstitial++;
            }
            record.Clears++;
            if (outcome.Stars > record.Stars) record.Stars = outcome.Stars;
            if (record.BestSpent < 0 || outcome.Spent < record.BestSpent) record.BestSpent = outcome.Spent;
            company.Earn(reward.Money, "ledger.contract", now);
            company.Xp += reward.Xp;
            return reward;
        }

        /// <summary>복구한 구역이 벌어 주는 시간당 전력 판매 수익. 별이 많을수록 조금 더 번다.</summary>
        public long IncomePerHour(IEnumerable<LevelDef> levels, string except = null)
        {
            double total = 0;
            foreach (LevelDef level in levels)
            {
                if (level.Id == except) continue;
                int stars = Stars(level.Id);
                if (stars > 0) total += level.IncomePerHour * (1 + 0.1 * (stars - 1));
            }
            return (long)Math.Round(total);
        }

        public bool CanClaimDaily(string today) { return LastDailyDate != today; }

        /// <summary>출석 보상. 하루 한 번만 받고, 하루를 건너뛰어도 칸이 초기화되지 않는다.</summary>
        public long ClaimDaily(string today, Company company, long now)
        {
            if (!CanClaimDaily(today)) return 0;
            long money = DailyMoney[DailyDay % DailyMoney.Length];
            DailyDay = (DailyDay + 1) % DailyMoney.Length;
            LastDailyDate = today;
            company.Earn(money, "ledger.daily", now);
            return money;
        }
    }
}
