namespace Blackout
{
    /// <summary>게임 버전. 저장 데이터와 화면 표시에 함께 쓴다.</summary>
    public static class BuildInfo
    {
        public const string Version = "0.2.0";
        /// <summary>스토어에 올릴 때마다 1씩 올리는 번호(Android versionCode, iOS build number).</summary>
        public const int VersionCode = 2;
        /// <summary>
        /// 테스트용 광고·결제 제공자를 쓰는 빌드인가. 출시 빌드는 BLACKOUT_RELEASE 를 정의해 끈다
        /// (그러면 실제 광고·결제 SDK 를 붙이기 전까지 광고 버튼과 결제 상품이 화면에 나오지 않는다).
        /// </summary>
#if BLACKOUT_RELEASE
        public const bool TestServices = false;
#else
        public const bool TestServices = true;
#endif
        public const string Title = "BLACKOUT : Power Empire";
        public const string SupportEmail = "pm999@naver.com";
    }
}
