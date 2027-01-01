using System.Collections;
using System.Collections.Generic;
using System.IO;
using Blackout.Localization;
using Blackout.PowerGrid;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityEngine.UIElements;

namespace Blackout
{
    /// <summary>
    /// 자동 촬영. "-boshots 폴더" 인자로 실행하면 게임을 처음부터 스스로 진행하면서 장면마다 화면을 저장하고 끝낸다.
    /// 빌드가 실제로 실행되는지, 화면이 어떻게 보이는지, 20개 언어가 제대로 나오는지 서버에서 확인하는 용도다.
    /// </summary>
    public sealed partial class ShotDirector : MonoBehaviour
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

        // ── 입력 자체 점검: 진짜 마우스 이벤트를 흘려 넣어 버튼·끌기가 실제 입력 경로로 반응하는지 본다 ──
        IEnumerator Mouse(Vector2 screen, bool pressed)
        {
            var state = new MouseState { position = screen };
            if (pressed) state = state.WithButton(UnityEngine.InputSystem.LowLevel.MouseButton.Left, true);
            InputSystem.QueueStateEvent(UnityEngine.InputSystem.Mouse.current, state);
            yield return null;
        }

        IEnumerator Click(Vector2 screen)
        {
            yield return Mouse(screen, false);
            yield return Mouse(screen, true);
            yield return null;
            yield return Mouse(screen, false);
            yield return null;
            yield return null;
        }

        IEnumerator Drag(Vector2 from, Vector2 to)
        {
            yield return Mouse(from, false);
            yield return Mouse(from, true);
            for (int i = 1; i <= 10; i++) yield return Mouse(Vector2.Lerp(from, to, i / 10f), true);
            yield return null;
            yield return Mouse(to, false);
            yield return null;
            yield return null;
        }

        Touchscreen touchDevice;

        IEnumerator TouchAt(Vector2 screen, UnityEngine.InputSystem.TouchPhase phase)
        {
            if (touchDevice == null) touchDevice = InputSystem.AddDevice<Touchscreen>();
            InputSystem.QueueStateEvent(touchDevice, new TouchState { touchId = 5, phase = phase, position = screen });
            yield return null;
        }

        /// <summary>손가락 두 개를 같은 프레임에 움직인다(벌리기·오므리기 확인용).</summary>
        IEnumerator TwoTouches(Vector2 a, Vector2 b, UnityEngine.InputSystem.TouchPhase phase)
        {
            if (touchDevice == null) touchDevice = InputSystem.AddDevice<Touchscreen>();
            InputSystem.QueueStateEvent(touchDevice, new TouchState { touchId = 6, phase = phase, position = a });
            InputSystem.QueueStateEvent(touchDevice, new TouchState { touchId = 7, phase = phase, position = b });
            yield return null;
        }

        IEnumerator TouchDrag(Vector2 from, Vector2 to)
        {
            yield return TouchAt(from, UnityEngine.InputSystem.TouchPhase.Began);
            for (int i = 1; i <= 10; i++) yield return TouchAt(Vector2.Lerp(from, to, i / 10f), UnityEngine.InputSystem.TouchPhase.Moved);
            yield return TouchAt(to, UnityEngine.InputSystem.TouchPhase.Ended);
            yield return null;
            yield return null;
        }

        IEnumerator TouchTap(Vector2 screen)
        {
            yield return TouchAt(screen, UnityEngine.InputSystem.TouchPhase.Began);
            yield return null;
            yield return TouchAt(screen, UnityEngine.InputSystem.TouchPhase.Ended);
            yield return null;
            yield return null;
        }

        /// <summary>글자가 text 인 버튼의 화면 좌표(왼쪽 아래 원점). 없으면 null.</summary>
        Vector2? ButtonCenter(string text)
        {
            VisualElement root = app.UiRootElement;
            foreach (Button b in root.Query<Button>().ToList())
            {
                bool match = false;
                foreach (Label l in b.Query<Label>().ToList()) if (l.text == text) match = true;
                if (!match) continue;
                Rect r = b.worldBound;
                float sx = Screen.width / root.worldBound.width, sy = Screen.height / root.worldBound.height;
                return new Vector2(r.center.x * sx, Screen.height - r.center.y * sy);
            }
            return null;
        }

        Vector2 NodeScreen(string id)
        {
            Vector3 top = app.Puzzle.View.NodeTop(id);
            Vector3 sp = app.Cam.Cam.WorldToScreenPoint(new Vector3(top.x, Mathf.Min(top.y, 3f), top.z));
            return new Vector2(sp.x, sp.y);
        }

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
            // 서버의 가상 화면에는 창 초점이 없을 수 있다. 입력 시스템이 초점과 상관없이 이벤트를 받도록 한다(자동 촬영 때만).
            InputSystem.settings.backgroundBehavior = InputSettings.BackgroundBehavior.IgnoreFocus;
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

            // 정전된 도시. '새 게임' 버튼을 마우스 이벤트로 눌러 본다
            if (UnityEngine.InputSystem.Mouse.current != null)
            {
                float waitStart = Time.realtimeSinceStartup;
                while (!Application.isFocused && Time.realtimeSinceStartup - waitStart < 10f) yield return null;
                Vector2? pos = ButtonCenter(app.Data.Loc.T("title.new"));
                if (pos.HasValue) yield return Click(pos.Value);
                yield return Frames(4);
                Debug.Log("[input] 창 초점=" + Application.isFocused + ", 타이틀 '새 게임' 버튼 클릭(" + pos + ") → " + (app.OnTitle ? "반응 없음" : "반응함"));
            }
            if (app.OnTitle) app.NewGame();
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
            app.TutorialInShots = true;            // 첫 스테이지는 튜토리얼 안내가 보이는 상태로 찍는다
            app.StartStage(first);
            yield return Frames(10);
            yield return Shot("stage1_start");
            // 변압기에서 집까지 마우스로 끌어 전선을 이어 본다
            int linesBefore = app.Puzzle.Session.Lines.Count;
            if (UnityEngine.InputSystem.Mouse.current != null) yield return Drag(NodeScreen("tx"), NodeScreen("h1"));
            bool dragged = app.Puzzle.Session.Lines.Count > linesBefore;
            Debug.Log("[input] 전선 끌기(변압기→집) → " + (dragged ? "연결됨" : "연결 안 됨"));
            if (!dragged) app.Puzzle.Connect("tx", "h1");
            // '공급 테스트' 버튼도 마우스로 누른다
            yield return Frames(3);
            Vector2? testPos = ButtonCenter(app.Data.Loc.T("puzzle.test"));
            bool tested = false;
            if (testPos.HasValue && UnityEngine.InputSystem.Mouse.current != null)
            {
                yield return Click(testPos.Value);
                tested = app.Puzzle.LastOutcome != null;
            }
            Debug.Log("[input] '공급 테스트' 버튼 클릭(" + testPos + ") → " + (tested ? "반응함" : "반응 없음"));
            if (!tested) app.Puzzle.Test();
            yield return Frames(4);
            yield return Shot("stage1_test_fail");
            // 같은 조작을 터치(손가락)로도 해 본다: 끌어서 잇기, 버튼 누르기
            linesBefore = app.Puzzle.Session.Lines.Count;
            yield return TouchDrag(NodeScreen("tx"), NodeScreen("h2"));
            bool touchDragged = app.Puzzle.Session.Lines.Count > linesBefore;
            Debug.Log("[input] 터치로 전선 끌기(변압기→집) → " + (touchDragged ? "연결됨" : "연결 안 됨"));
            if (!touchDragged) app.Puzzle.Connect("tx", "h2");
            app.Puzzle.Connect("tx", "h3");
            yield return Frames(3);
            var previous = app.Puzzle.LastOutcome;
            Vector2? touchTest = ButtonCenter(app.Data.Loc.T("puzzle.test"));
            if (touchTest.HasValue) yield return TouchTap(touchTest.Value);
            bool touchTested = app.Puzzle.LastOutcome != previous;
            Debug.Log("[input] 터치로 '공급 테스트' 버튼 누르기(" + touchTest + ") → " + (touchTested ? "반응함" : "반응 없음"));
            if (!touchTested) app.Puzzle.Test();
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
            app.TutorialInShots = false;
            app.Data.State.TutorialDone = true;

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
            app.Cam.Snap(new Vector3(-205f, 0f, -62f), 210f, 24f, 36f);
            yield return Frames(4);
            yield return Shot("city_night_village");
            app.Cam.Snap(new Vector3(338f, 0f, 70f), 300f, 38f, 38f);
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
            yield return EmpireShots();

            // 20개 언어: 메인 화면과 스테이지 목록
            foreach (string code in Localizer.Supported)
            {
                app.Data.SetLanguage(code, true);
                app.Ui.ShowCityHud();
                app.Ui.ShowStageSelect();
                yield return Shot("lang_" + code);
                app.Ui.ShowManage(4);
                yield return Shot("lang_" + code + "_bids");
                app.Ui.CloseSheet();
            }
            app.Data.SetLanguage("ar", true);
            app.StartStage(app.Data.Levels[5]);
            yield return Frames(6);
            yield return Shot("lang_ar_puzzle_rtl");
            app.BackToCity();
            app.Ui.ShowSettings();
            yield return Shot("lang_ar_settings");
            app.Ui.CloseSheet();
            yield return TextLab();

            // 화면 비율: 태블릿 세로, 가로 화면
            app.Data.SetLanguage("ko", true);
            foreach (int[] size in new[] { new[] { 1200, 1600 }, new[] { 1600, 900 }, new[] { 900, 1640 }, new[] { 1768, 2208 } })
            {
                Screen.SetResolution(size[0], size[1], false);
                yield return Frames(12);
                app.Ui.ShowCityHud();
                app.OverviewCamera();
                yield return Frames(6);
                yield return Shot("screen_" + size[0] + "x" + size[1] + "_city");
                app.StartStage(app.Data.Levels[3]);
                yield return Frames(6);
                yield return Shot("screen_" + size[0] + "x" + size[1] + "_puzzle");
                app.BackToCity();
            }
        }

        /// <summary>
        /// 글자 방향 시험판. 같은 아랍어 문장을 여러 방식으로 그려, 이 유니티 버전에서 어떤 방식이 올바른지 눈으로 확인한다.
        /// A 그대로 · B 앞에 RLM · C RLE…PDF 로 감싸기 · D RLI…PDI 로 감싸기 · E languageDirection=RTL
        /// </summary>
        IEnumerator TextLab()
        {
            app.Ui.SetHidden(true);
            var panel = new UnityEngine.UIElements.VisualElement();
            panel.style.position = UnityEngine.UIElements.Position.Absolute;
            panel.style.left = 0; panel.style.right = 0; panel.style.top = 0; panel.style.bottom = 0;
            panel.style.backgroundColor = new Color(0.03f, 0.08f, 0.13f, 1f);
            panel.style.paddingLeft = 40; panel.style.paddingRight = 40; panel.style.paddingTop = 40;
            var state = new UnityEngine.UIElements.Label("advanced text = " + Blackout.UI.UiRoot.AdvancedText);
            state.style.fontSize = 34; state.style.color = new Color(0.16f, 0.84f, 1f); state.style.marginBottom = 10;
            panel.Add(state);
            foreach (string extra in new[] { "\u0939\u093f\u0928\u094d\u0926\u0940: \u092c\u093f\u091c\u0932\u0940 \u092c\u0939\u093e\u0932 \u0915\u0930\u0947\u0902 \u00b7 \u091f\u094d\u0930\u093e\u0902\u0938\u092b\u093c\u0949\u0930\u094d\u092e\u0930",
                                             "\u0e44\u0e17\u0e22: \u0e01\u0e39\u0e49\u0e44\u0e1f\u0e2a\u0e33\u0e40\u0e23\u0e47\u0e08 \u00b7 \u0e2b\u0e21\u0e49\u0e2d\u0e41\u0e1b\u0e25\u0e07 \u00b7 \u0e17\u0e35\u0e48\u0e19\u0e35\u0e48" })
            {
                var line = new UnityEngine.UIElements.Label(extra);
                line.style.fontSize = 44; line.style.color = Color.white; line.style.marginBottom = 6;
                panel.Add(line);
            }
            string[] samples =
            {
                "6. \u0645\u062c\u0645\u0639 \u0633\u0643\u0646\u064a \u062c\u062f\u064a\u062f",
                "\u0623\u0646\u0641\u0642 6,750 \u0623\u0648 \u0623\u0642\u0644.",
                "\u0623\u0639\u062f \u0627\u0644\u062a\u064a\u0627\u0631 \u0625\u0644\u0649 \u062c\u0645\u064a\u0639 \u0627\u0644\u0623\u062d\u064a\u0627\u0621 100%",
                "2,010 kW",
            };
            string[] tags = { "A", "B", "C", "D", "E" };
            for (int v = 0; v < tags.Length; v++)
            {
                foreach (string sample in samples)
                {
                    string text = sample;
                    if (v == 1) text = "\u200f" + sample;
                    if (v == 2) text = "\u202b" + sample + "\u202c";
                    if (v == 3) text = "\u2067" + sample + "\u2069";
                    var row = new UnityEngine.UIElements.VisualElement();
                    row.style.flexDirection = UnityEngine.UIElements.FlexDirection.Row;
                    row.style.marginBottom = 6;
                    var tag = new UnityEngine.UIElements.Label(tags[v]);
                    tag.style.width = 60; tag.style.fontSize = 40; tag.style.color = new Color(1f, 0.71f, 0.18f);
                    var label = new UnityEngine.UIElements.Label(text);
                    label.style.flexGrow = 1; label.style.fontSize = 44; label.style.color = Color.white;
                    label.style.unityTextAlign = TextAnchor.UpperRight;
                    label.style.borderBottomWidth = 1; label.style.borderBottomColor = new Color(1f, 1f, 1f, 0.15f);
                    if (v == 4) label.languageDirection = UnityEngine.UIElements.LanguageDirection.RTL;
                    row.Add(tag); row.Add(label);
                    panel.Add(row);
                }
            }
            app.UiRootElement.Add(panel);
            yield return Frames(6);
            yield return Shot("text_lab_arabic");
            panel.RemoveFromHierarchy();
            app.Ui.SetHidden(false);
        }
    }
}
