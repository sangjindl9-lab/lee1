using System.Collections;
using System.IO;
using UnityEngine;

namespace Blackout
{
    /// <summary>
    /// 자동 촬영. "-boshots 폴더" 인자로 실행하면 게임을 스스로 진행하면서 장면마다 화면을 저장하고 끝낸다.
    /// 빌드가 실제로 실행되는지, 화면이 어떻게 보이는지 서버에서 확인하는 용도다.
    /// </summary>
    public sealed class ShotDirector : MonoBehaviour
    {
        GameApp app;
        string dir;
        int index;

        public void Begin(GameApp gameApp, string directory)
        {
            app = gameApp;
            dir = directory;
            Directory.CreateDirectory(dir);
            Time.captureFramerate = 30;
            StartCoroutine(Guarded());
        }

        IEnumerator Guarded()
        {
            yield return Run();
            Debug.Log("[shots] 완료: " + index + "장");
            Application.Quit(0);
        }

        IEnumerator Shot(string shotName)
        {
            yield return null;
            yield return new WaitForEndOfFrame();
            string path = Path.Combine(dir, index.ToString("00") + "_" + shotName + ".png");
            ScreenCapture.CaptureScreenshot(path);
            Debug.Log("[shots] " + path + " (" + Time.realtimeSinceStartup.ToString("0") + "초, " + Time.frameCount + "프레임)");
            index++;
            yield return null;
            yield return null;
        }

        IEnumerator Run()
        {
            for (int i = 0; i < 20; i++) yield return null;
            yield return Shot("smoke");
        }
    }
}
