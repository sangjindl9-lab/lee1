using System.Collections;
using System.Collections.Generic;
using System.IO;
using Blackout.Localization;
using Blackout.PowerGrid;
using UnityEngine;

namespace Blackout
{
    /// <summary>
    /// 자동 촬영. "-boshots 폴더" 인자로 실행하면 게임을 처음부터 스스로 진행하면서 장면마다 화면을 저장하고 끝낸다.
    /// 빌드가 실제로 실행되는지, 화면이 어떻게 보이는지, 20개 언어가 제대로 나오는지 서버에서 확인하는 용도다.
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
            Debug.Log("[shots] 완료: " + index + "장, 번역 누락 " + app.Data.Loc.Missing.Count + "건");
            foreach (string m in app.Data.Loc.Missing) Debug.Log("[shots] 누락 키 " + m);
            Application.Quit(0);
        }

        IEnumerator Shot(string shotName)
        {
            yield return null;
            yield return null;
            yield return new WaitForEndOfFrame();
            string path = Path.Combine(dir, index.ToString("00") + "_" + shotName + ".png");
            ScreenCapture.CaptureScreenshot(path);
            Debug.Log("[shots] " + path + " (" + Time.realtimeSinceStartup.ToString("0") + "초)");
            index++;
            yield return null;
            yield return null;
        }

        IEnumerator Frames(int n) { for (int i = 0; i < n; i++) yield return null; }

        void Solve(LevelDef level, int solution)
        {
            foreach (Dictionary<string, object> op in level.Solutions[solution])
            {
                ActionResult r = app.Puzzle.Session.Apply(op);
                if (!r.Ok) Debug.LogError("[shots] 해답 명령 실패 " + level.Id + ": " + Json.Write(op) + " → " + r.Error);
            }
            app.Puzzle.View.Refresh();
        }

        IEnumerator Run()
        {
            app.Data.NewGame(false);
            app.Data.SetLanguage("ko", true);
            yield return Frames(10);
            app.Ui.ShowLogo();
            yield return Shot("logo");
            app.Ui.ShowLanguageSelect(true);
            yield return Shot("language_select");
            app.Ui.Clear();
            app.ShowTitle();
            yield return Frames(6);
            yield return Shot("title");

            // 정전된 도시
            app.NewGame();
            yield return Frames(8);
            yield return Shot("city_blackout");
            app.OverviewCamera();
            yield return Frames(8);
            yield return Shot("city_blackout_overview");
            app.Ui.ShowStageSelect();
            yield return Shot("stage_select");
            app.Ui.CloseSheet();

            // 1 스테이지: 빈 상태 → 잘못된 테스트 → 해답 → 테스트 성공 → 복구 연출 → 결과
            LevelDef first = app.Data.Levels[0];
            app.StartStage(first);
            yield return Frames(10);
            yield return Shot("stage1_start");
            app.Puzzle.Connect("tx", "h1");
            app.Puzzle.Test();
            yield return Frames(4);
            yield return Shot("stage1_test_fail");
            app.Puzzle.Connect("tx", "h2");
            app.Puzzle.Connect("tx", "h3");
            app.Puzzle.Test();
            yield return Frames(4);
            yield return Shot("stage1_test_ok");
            app.RestoreStage(false);
            yield return Frames(45);
            yield return Shot("stage1_restore_a");
            yield return Frames(40);
            yield return Shot("stage1_restore_b");
            int guard = 0;
            while (app.Puzzle != null && !app.Puzzle.Finished && guard++ < 400) yield return null;
            yield return Frames(6);
            yield return Shot("stage1_result");

            // 나머지 스테이지는 기준 해답으로 풀어 도시를 밝힌다. 몇 곳은 화면을 남긴다
            for (int i = 1; i < app.Data.Levels.Count; i++)
            {
                LevelDef level = app.Data.Levels[i];
                app.StartStage(level);
                yield return Frames(6);
                if (i == 3 || i == 6 || i == 8) yield return Shot("stage" + level.Index + "_start");
                Solve(level, 0);
                app.Puzzle.Test();
                yield return Frames(4);
                if (i == 3 || i == 5 || i == 6 || i == 8 || i == 9) yield return Shot("stage" + level.Index + "_solved");
                app.RestoreStage(true);
                guard = 0;
                while (app.Puzzle != null && !app.Puzzle.Finished && guard++ < 200) yield return null;
                yield return Frames(3);
                if (i == 9) yield return Shot("stage10_result");
            }

            app.BackToCity();
            yield return Frames(8);
            yield return Shot("city_restored_district");
            app.OverviewCamera();
            yield return Frames(8);
            yield return Shot("city_restored_overview");
            app.Ui.SetHidden(true);
            app.Cam.Snap(new Vector3(120f, 0f, 30f), 260f, 52f, 30f);
            yield return Frames(4);
            yield return Shot("city_night_downtown");
            app.Cam.Snap(new Vector3(-200f, 0f, -60f), 150f, 30f, 34f);
            yield return Frames(4);
            yield return Shot("city_night_village");
            app.Cam.Snap(new Vector3(300f, 0f, 40f), 240f, -40f, 30f);
            yield return Frames(4);
            yield return Shot("city_substation");
            app.CycleTime(); app.CycleTime();
            app.Cam.Snap(new Vector3(20f, 0f, 0f), 560f, 38f, 42f);
            yield return Frames(4);
            yield return Shot("city_day_overview");
            app.Cam.Snap(new Vector3(30f, 0f, 40f), 200f, 30f, 36f);
            yield return Frames(4);
            yield return Shot("city_day_hospital");
            app.CycleTime();
            app.Ui.SetHidden(false);
            app.OverviewCamera();
            yield return Frames(6);

            app.Ui.ShowCompany();
            yield return Shot("company");
            app.Ui.ShowSettings();
            yield return Shot("settings");
            app.Ui.ShowDaily();
            yield return Shot("daily");
            app.Ui.CloseSheet();

            // 20개 언어: 메인 화면과 스테이지 목록
            foreach (string code in Localizer.Supported)
            {
                app.Data.SetLanguage(code, true);
                app.Ui.ShowCityHud();
                app.Ui.ShowStageSelect();
                yield return Shot("lang_" + code);
                app.Ui.CloseSheet();
            }
            app.Data.SetLanguage("ar", true);
            app.StartStage(app.Data.Levels[5]);
            yield return Frames(6);
            yield return Shot("lang_ar_puzzle_rtl");
            app.Data.SetLanguage("ko", true);
            app.BackToCity();
        }
    }
}
