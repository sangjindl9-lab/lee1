using System;
using System.Collections.Generic;
using UnityEngine;

namespace Blackout.Services
{
    public sealed class PurchaseResult
    {
        public bool Success;
        public string ProductId, TransactionId, Error;
    }

    /// <summary>
    /// 결제 창구. 게임 코드는 이 인터페이스만 쓴다.
    /// - 가격은 게임이 정하지 않고 스토어가 알려 준 문자열을 그대로 보여 준다.
    /// - 광고 제거·시즌 이용권 같은 권한은 저장 파일에 적지 않고, 실행할 때마다 스토어가 알려 주는 보유 목록(Owns)으로 판단한다.
    /// - 쓸 수 없는 빌드에서는 Available 이 false 이고, 상점은 결제 상품을 보여 주지 않는다.
    /// </summary>
    public interface IStoreService
    {
        bool Available { get; }
        bool IsTest { get; }
        string Price(string productId);
        bool Owns(string productId);
        void Purchase(string productId, Action<PurchaseResult> done);
        /// <summary>이전에 산 비소모성 상품을 스토어에서 다시 확인한다.</summary>
        void Restore(Action<List<string>> done);
    }

    /// <summary>결제 없음. 스토어 등록과 결제 SDK 연동 전까지 쓰인다.</summary>
    public sealed class NoStore : IStoreService
    {
        public bool Available { get { return false; } }
        public bool IsTest { get { return false; } }
        public string Price(string productId) { return ""; }
        public bool Owns(string productId) { return false; }
        public void Purchase(string productId, Action<PurchaseResult> done) { if (done != null) done(new PurchaseResult { ProductId = productId, Error = "unavailable" }); }
        public void Restore(Action<List<string>> done) { if (done != null) done(new List<string>()); }
    }

    /// <summary>
    /// 개발용 테스트 결제. 실제 돈이 나가지 않으며, 결제 확인 창에 "테스트 결제"라고 분명히 표시한다.
    /// 보유 목록은 저장 파일과 별개인 곳(PlayerPrefs)에 두어 "스토어 계정" 역할을 흉내 낸다 —
    /// 저장 파일을 지워도 복원으로 되찾을 수 있는지, 같은 결제 건이 두 번 지급되지 않는지 확인하려는 용도다.
    /// </summary>
    public sealed class TestStore : IStoreService
    {
        const string Key = "blackout.teststore.owned";
        readonly HashSet<string> owned = new HashSet<string>();
        readonly HashSet<string> consumable;
        /// <summary>결제 확인 창을 띄우는 함수(상품, 가격, 확인했을 때).</summary>
        public Action<string, string, Action<bool>> Confirm;
        public bool FailNext;

        public TestStore(IEnumerable<string> consumableIds)
        {
            consumable = new HashSet<string>(consumableIds);
            foreach (string id in PlayerPrefs.GetString(Key, "").Split(',')) if (id.Length > 0) owned.Add(id);
        }

        public bool Available { get { return true; } }
        public bool IsTest { get { return true; } }

        public string Price(string productId)
        {
            switch (productId)
            {
                case "iap.gems_s": return "TEST 1.99";
                case "iap.gems_m": return "TEST 8.99";
                case "iap.gems_l": return "TEST 17.99";
                case "iap.noads": return "TEST 3.99";
                case "iap.season": return "TEST 4.99";
            }
            return "TEST";
        }

        public bool Owns(string productId) { return owned.Contains(productId); }

        public void Purchase(string productId, Action<PurchaseResult> done)
        {
            if (!consumable.Contains(productId) && owned.Contains(productId))
            {
                if (done != null) done(new PurchaseResult { ProductId = productId, Error = "owned" });
                return;
            }
            Action<bool> finish = ok =>
            {
                if (!ok || FailNext)
                {
                    FailNext = false;
                    if (done != null) done(new PurchaseResult { ProductId = productId, Error = ok ? "failed" : "cancelled" });
                    return;
                }
                if (!consumable.Contains(productId)) { owned.Add(productId); Persist(); }
                if (done != null) done(new PurchaseResult { Success = true, ProductId = productId, TransactionId = "test-" + Guid.NewGuid().ToString("N") });
            };
            if (Confirm != null) Confirm(productId, Price(productId), finish);
            else finish(true);
        }

        public void Restore(Action<List<string>> done) { if (done != null) done(new List<string>(owned)); }

        /// <summary>테스트 계정의 보유 목록을 비운다(복원 시험을 처음부터 다시 할 때).</summary>
        public void Reset() { owned.Clear(); Persist(); }

        void Persist()
        {
            PlayerPrefs.SetString(Key, string.Join(",", new List<string>(owned).ToArray()));
            PlayerPrefs.Save();
        }
    }
}
