using UnityEngine;

namespace Blackout
{
    /// <summary>진입점. 씬은 비어 있고, 실행되면 코드가 게임 전체를 조립한다.</summary>
    public static class Boot
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Start()
        {
            var go = new GameObject("BlackoutApp");
            Object.DontDestroyOnLoad(go);
            go.AddComponent<GameApp>();
        }
    }
}
