using System.Collections.Generic;
using UnityEngine;

namespace Blackout.Services
{
    /// <summary>
    /// 게임 분석 이벤트. 지금은 어디로도 보내지 않고 기기 안에서 최근 기록만 남긴다(전송 SDK 없음).
    /// 사용자가 분석에 동의한 경우에만 기록한다. 전송을 붙일 때는 Sink 에 함수를 넣는다.
    /// 이벤트 목록: game_start, stage_start, stage_clear, stage_fail, upgrade, research, plant_build, bid, disaster, income_collect, ad, purchase, city_unlock
    /// </summary>
    public static class Telemetry
    {
        public static bool Consent;
        public static System.Action<string, Dictionary<string, object>> Sink;
        public static readonly List<string> Recent = new List<string>();
        const int Limit = 200;

        public static void Track(string name, params object[] pairs)
        {
            if (!Consent) return;
            var data = new Dictionary<string, object>();
            for (int i = 0; i + 1 < pairs.Length; i += 2) data[pairs[i].ToString()] = pairs[i + 1];
            string line = name;
            foreach (KeyValuePair<string, object> kv in data) line += " " + kv.Key + "=" + kv.Value;
            Recent.Add(line);
            if (Recent.Count > Limit) Recent.RemoveAt(0);
            if (Sink != null) Sink(name, data);
        }
    }
}
