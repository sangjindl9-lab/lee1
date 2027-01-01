using System;
using UnityEngine;

namespace Blackout.Services
{
    public enum AdResult { Completed, Failed, Skipped }

    /// <summary>
    /// 광고 창구. 게임 코드는 이 인터페이스만 쓴다.
    /// 실제 광고 SDK(AdMob 등)는 이 인터페이스를 구현한 어댑터로 붙인다(Docs/MONETIZATION_GUIDE.md).
    /// 광고를 쓸 수 없는 빌드에서는 Available 이 false 이고, 화면은 광고 버튼을 아예 보여 주지 않는다.
    /// </summary>
    public interface IAdService
    {
        bool Available { get; }
        /// <summary>테스트용 제공자인가(화면에 "테스트" 표시를 붙인다).</summary>
        bool IsTest { get; }
        void ShowRewarded(string placement, Action<AdResult> done);
        void ShowInterstitial(string placement, Action done);
    }

    /// <summary>광고 없음. 출시 빌드에서 광고 SDK 를 붙이기 전까지 쓰인다.</summary>
    public sealed class NoAds : IAdService
    {
        public bool Available { get { return false; } }
        public bool IsTest { get { return false; } }
        public void ShowRewarded(string placement, Action<AdResult> done) { if (done != null) done(AdResult.Failed); }
        public void ShowInterstitial(string placement, Action done) { if (done != null) done(); }
    }

    /// <summary>
    /// 개발용 테스트 광고. 실제 광고 대신 "테스트 광고" 화면을 몇 초 보여 주고 끝낸다.
    /// 보상 지급·실패 처리·전면 광고 간격 같은 게임 쪽 흐름을 기기나 광고 계정 없이 확인하려는 용도다.
    /// </summary>
    public sealed class TestAds : IAdService
    {
        /// <summary>화면에 테스트 광고를 띄우는 함수(초, 건너뛸 수 있는가, 끝났을 때).</summary>
        public Action<float, bool, Action<bool>> Present;
        /// <summary>다음 광고를 실패시킨다(광고 실패 처리 확인용).</summary>
        public bool FailNext;
        public int Shown, Failed;

        public bool Available { get { return true; } }
        public bool IsTest { get { return true; } }

        public void ShowRewarded(string placement, Action<AdResult> done)
        {
            if (FailNext || Present == null)
            {
                FailNext = false; Failed++;
                Debug.Log("[ads] 테스트 광고 실패: " + placement);
                if (done != null) done(AdResult.Failed);
                return;
            }
            Shown++;
            Present(3f, true, finished => { if (done != null) done(finished ? AdResult.Completed : AdResult.Skipped); });
        }

        public void ShowInterstitial(string placement, Action done)
        {
            if (Present == null) { if (done != null) done(); return; }
            Shown++;
            Present(2f, true, finished => { if (done != null) done(); });
        }
    }
}
