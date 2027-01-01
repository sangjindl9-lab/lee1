using System;
using System.Collections.Generic;

namespace Blackout.Economy
{
    public sealed class LedgerEntry
    {
        public long Time;       // 유닉스 초
        public string Reason;   // 번역 키
        public long Amount;     // 수입은 양수, 지출은 음수
    }

    /// <summary>플레이어의 전력 복구회사. 자금·경험치·성장 단계와 수입·지출 기록을 가진다.</summary>
    public sealed class Company
    {
        public const int LedgerLimit = 60;
        public long Money = 500;
        public long Gems;
        public int Xp;
        public readonly List<LedgerEntry> Ledger = new List<LedgerEntry>();

        /// <summary>레벨 n에 도달하는 데 필요한 누적 경험치: 50·n·(n-1).</summary>
        public static int XpForLevel(int level) { return 50 * level * (level - 1); }

        public int Level
        {
            get
            {
                int level = 1;
                while (level < 99 && Xp >= XpForLevel(level + 1)) level++;
                return level;
            }
        }

        /// <summary>회사 성장 단계(1 개인 수리업체 … 6 글로벌 에너지 그룹).</summary>
        public int Tier
        {
            get
            {
                int level = Level;
                if (level >= 50) return 6;
                if (level >= 35) return 5;
                if (level >= 20) return 4;
                if (level >= 10) return 3;
                if (level >= 5) return 2;
                return 1;
            }
        }

        public void Earn(long amount, string reason, long now)
        {
            if (amount <= 0) return;
            Money += amount;
            Record(amount, reason, now);
        }

        /// <summary>자금이 모자라면 아무것도 하지 않고 false 를 돌려준다.</summary>
        public bool Spend(long amount, string reason, long now)
        {
            if (amount < 0 || amount > Money) return false;
            Money -= amount;
            if (amount > 0) Record(-amount, reason, now);
            return true;
        }

        void Record(long amount, string reason, long now)
        {
            Ledger.Add(new LedgerEntry { Time = now, Reason = reason, Amount = amount });
            if (Ledger.Count > LedgerLimit) Ledger.RemoveRange(0, Ledger.Count - LedgerLimit);
        }
    }

    /// <summary>게임을 꺼 둔 동안 쌓이는 수익. 정해진 시간까지만 쌓인다.</summary>
    public static class OfflineIncome
    {
        public const double CapHours = 4;

        public static long Compute(long incomePerHour, long lastSeen, long now, out double hours)
        {
            hours = 0;
            if (lastSeen <= 0 || now <= lastSeen || incomePerHour <= 0) return 0;   // 시계를 뒤로 돌린 경우도 0
            hours = Math.Min(CapHours, (now - lastSeen) / 3600.0);
            return (long)Math.Floor(incomePerHour * hours);
        }
    }
}
