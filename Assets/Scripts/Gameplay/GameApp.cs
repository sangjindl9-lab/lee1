using System.Collections.Generic;
using System;
using System.Collections;
using Blackout.CameraControl;
using Blackout.City;
using Blackout.Economy;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.SaveSystem;
using Blackout.UI;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;
using Touch = UnityEngine.InputSystem.EnhancedTouch.Touch;

namespace Blackout
{
    /// <summary>게임 전체를 조립하고 화면 흐름(로고 → 타이틀 → 도시 → 퍼즐 → 결과)을 맡는 최상위 객체.</summary>
    public sealed partial class GameApp : MonoBehaviour
    {
        public GameData Data { get; private set; }
        public RenderRig Rig { get; private set; }
        public CityView City { get; private set; }
        public CameraRig Cam { get; private set; }
        public GameUi Ui { get; private set; }
        public PuzzleController Puzzle { get; private set; }
        UiRoot uiRoot;
        public UnityEngine.UIElements.VisualElement UiRootElement { get { return uiRoot.Root; } }
        public bool OnTitle { get { return titleOrbit; } }
        int hintIndex;
        bool titleOrbit;
        float timeGoal = 1f;
        bool scripted;

        void Awake()
        {
            Application.targetFrameRate = 60;
            QualitySettings.vSyncCount = 0;
            Data = new GameData();
            Data.LoadStatic();
            Data.LoadOrCreate();

            ModelLibrary.Init();
            Rig = RenderRig.Create();
            City = CityView.Create(Data.City);
            Cam = gameObject.AddComponent<CameraRig>();
            Cam.Cam = Rig.Cam;
            Cam.OverUi = OverUi;
            Cam.Limits = Rect.MinMaxRect(City.Bounds.xMin + 10f, City.Bounds.yMin + 10f, City.Bounds.xMax - 10f, City.Bounds.yMax - 10f);
            OverviewSnap();

            Sfx.Create(transform);
            uiRoot = UiRoot.Create();
            Blackout.UI.Ui.ClickSound = () => Sfx.Play("click");
            Ui = new GameUi(this, uiRoot.Root);
            InitServices();
            SyncCity();
            ApplySettings();
            Debug.Log("[bo] 시작. 마우스=" + (Mouse.current != null) + ", 그래픽=" + SystemInfo.graphicsDeviceType + ", 저장=" + Data.LoadedFrom
                + ", 언어=" + Data.Loc.Code + ", 건물=" + City.Buildings.Count);

            string shots = Arg("-boshots");
            if (shots != null) { scripted = true; gameObject.AddComponent<ShotDirector>().Begin(this, shots); }
            else StartCoroutine(Intro());
        }

        IEnumerator Intro()
        {
            Ui.ShowLogo();
            yield return new WaitForSeconds(1.5f);
            if (!Data.State.LanguageChosen) Ui.ShowLanguageSelect(true);
            else ShowTitle();
        }

        public void AfterLanguageChosen() { ShowTitle(); }

        public void ShowTitle()
        {
            titleOrbit = true;
            Cam.InputEnabled = false;
            Ui.ShowTitle();
        }

        // ── 게임 시작 ───────────────────────────────────────────────────────────
        public void NewGame()
        {
            Data.DeleteSave();
            Data.NewGame(true);
            RebuildCityIfNeeded();
            SyncCity();
            Data.Save();
            Services.Telemetry.Track("game_start");
            EnterCity(false);
        }

        public void ContinueGame() { EnterCity(true); }

        void EnterCity(bool resumed)
        {
            titleOrbit = false;
            Cam.InputEnabled = true;
            BackToCity();
            if (resumed)
            {
                // 자리를 비운 동안 쌓인 수익을 알려 준다. 받는 것은 메인 화면의 '수익 받기'로 한다(광고를 보면 두 배)
                long income = Data.PendingIncome();
                if (income > 0 && Data.State.TutorialDone)
                    Ui.ShowNotice(Data.Loc.T("offline.title"), "+" + Data.Loc.Number(income), "coin", Blackout.UI.Ui.Amber);
                else if (Data.LoadedFrom == LoadSource.Backup)
                    Ui.ShowNotice(Data.Loc.T("settings.save"), Data.Loc.T("save.recovered"), "save", Blackout.UI.Ui.Amber);
            }
            Data.Save();
        }

        public void BackToCity()
        {
            if (Puzzle != null) { Puzzle.End(); Puzzle = null; }
            repairingDisaster = false;
            SyncCity();
            Ui.UpdateLabels(null, Rig.Cam);
            Ui.ShowCityHud();
            LevelDef next = Data.NextLevel();
            if (next != null && City.Power.HasDistrict(next.District))
            {
                Rect r = City.Power.DistrictRect(next.District);
                Cam.Focus(new Vector3(r.center.x, 0f, r.center.y), 330f, 38f, 40f, scripted ? 0.05f : 1.2f);
            }
            else OverviewCamera();
        }

        /// <summary>저장 상태의 도시와 화면의 도시가 다르면(새 게임·삭제 뒤) 3D 도시를 다시 만든다.</summary>
        void RebuildCityIfNeeded()
        {
            if (City != null && City.CityId == Data.CurrentCity) return;
            if (City != null) Destroy(City.gameObject);
            City = CityView.Create(Data.City);
            Cam.Limits = Rect.MinMaxRect(City.Bounds.xMin + 10f, City.Bounds.yMin + 10f, City.Bounds.xMax - 10f, City.Bounds.yMax - 10f);
        }

        void ResetDistrict(LevelDef level)
        {
            City.Power.Set(level.District, Data.State.Progress.Cleared(level.Id) ? 1f : 0f);
        }

        void OverviewSnap() { Cam.Snap(new Vector3(10f, 0f, -10f), 640f, 38f, 42f); }
        public void OverviewCamera() { Cam.Focus(new Vector3(10f, 0f, -10f), 640f, 38f, 42f, scripted ? 0.05f : 1.2f); }

        public void CycleTime()
        {
            timeGoal = timeGoal > 0.75f ? 0.5f : timeGoal > 0.25f ? 0f : 1f;
            if (scripted || Data.State.Settings.ReduceMotion) Rig.SetTime(timeGoal);
        }

        public void PhotoMode() { Ui.SetHidden(true); }

        // ── 스테이지 ────────────────────────────────────────────────────────────
        public void StartStage(LevelDef level)
        {
            if (Puzzle != null) { ResetDistrict(Puzzle.Level); Puzzle.End(); }
            repairingDisaster = false;
            Services.Telemetry.Track("stage_start", "id", level.Id);
            City.Power.Set(level.District, 0f);
            Puzzle = PuzzleController.Begin(this, level);
            hintIndex = 0;
            PuzzleController pc = Puzzle;
            pc.Changed += () => Ui.ShowPuzzleHud(pc, CurrentHint());
            pc.Rejected += error =>
            {
                string key = "err." + error;
                Ui.Toast(Data.Loc.Has(key) ? Data.Loc.T(key) : Data.Loc.T("err.Other"), Blackout.UI.Ui.Red);
            };
            pc.SlotTapped += slot => Ui.ShowSlotMenu(pc, slot);
            pc.LineTapped += line => Ui.ShowLineMenu(pc, line);
            pc.Completed += outcome => FinishStage(pc, outcome);
            pc.TimedOut += () => FinishStage(pc, new StageOutcome { Success = false, TimedOut = true, Spent = pc.Session.Spent, Seconds = pc.Seconds });
            FramePuzzle(scripted ? 0.05f : 1.0f);
            Ui.ShowPuzzleHud(pc, CurrentHint());
        }

        /// <summary>스테이지의 전원·전주·건물이 위아래 UI 에 가리지 않고 한 화면에 들어오게 카메라를 맞춘다.</summary>
        public void FramePuzzle(float duration)
        {
            if (Puzzle == null) return;
            var points = new List<Vector3>();
            foreach (GridNode n in Puzzle.Session.Nodes)
            {
                points.Add(new Vector3(n.X, 0f, n.Z));
                points.Add(new Vector3(n.X, n.Kind == NodeKind.Load ? 9f : 13f, n.Z));
            }
            bool wide = Screen.width > Screen.height;       // 가로 화면은 아래쪽 UI 가 화면을 더 많이 가린다
            Cam.Frame(points, 38f, 48f, wide ? new Vector4(0.06f, 0.06f, 0.16f, 0.36f) : new Vector4(0.07f, 0.07f, 0.17f, 0.22f), duration);
        }

        string CurrentHint()
        {
            if (Puzzle == null || Puzzle.Level.Hints.Count == 0) return null;
            return Puzzle.Level.Hints[hintIndex % Puzzle.Level.Hints.Count];
        }

        public void NextHint()
        {
            if (Puzzle == null) return;
            hintIndex++;
            if (Puzzle.View.Report != null) Puzzle.View.SetReport(null);
            Ui.ShowPuzzleHud(Puzzle, CurrentHint());
        }

        public void RestoreStage(bool skip)
        {
            if (Puzzle == null) return;
            PuzzleController pc = Puzzle;
            Ui.UpdateLabels(null, Rig.Cam);
            Ui.ShowSkip(() => pc.SkipRequested = true);
            pc.Restore(skip);
        }

        void FinishStage(PuzzleController pc, StageOutcome outcome)
        {
            int buildings = 0;
            foreach (GridNode n in pc.Session.Nodes) if (n.Kind == NodeKind.Load) buildings++;
            StageReward reward = Data.State.Progress.Complete(pc.Level, outcome, Data.State.Company, GameData.Now, Data.State.Empire, Data.Balance, outcome.WireUsed, buildings);
            if (outcome.Success && Data.State.Empire.Disaster != null && Data.State.Empire.Disaster.Stage == pc.Level.Id)
            {
                Data.State.Empire.ResolveDisaster(GameData.Now);      // 재난 구역을 직접 복구했다
                ApplyWeather();
            }
            repairingDisaster = false;
            Services.Telemetry.Track(outcome.Success ? "stage_clear" : "stage_fail", "id", pc.Level.Id, "stars", outcome.Stars, "spent", outcome.Spent);
            Data.Save();
            LevelDef next = null;
            foreach (LevelDef l in Data.Levels) if (l.Index == pc.Level.Index + 1) next = l;
            Ui.UpdateLabels(null, Rig.Cam);
            Ui.ShowResult(pc, outcome, reward, next != null);
            Debug.Log("[bo] 스테이지 " + pc.Level.Id + " 결과: 성공=" + outcome.Success + ", 별=" + outcome.Stars + ", 지출=" + outcome.Spent + ", 보상=" + reward.Money);
        }

        public void ExitStage()
        {
            if (Puzzle != null && Puzzle.Finished) MaybeInterstitial(BackToCity);
            else BackToCity();
        }

        public void RetryStage()
        {
            if (Puzzle == null) return;
            StartStage(Puzzle.Level);
        }

        public void NextStage()
        {
            if (Puzzle == null) { BackToCity(); return; }
            LevelDef next = null;
            foreach (LevelDef l in Data.Levels) if (l.Index == Puzzle.Level.Index + 1) next = l;
            if (next == null) { BackToCity(); return; }
            MaybeInterstitial(() =>
            {
                if (Puzzle != null) { Puzzle.End(); Puzzle = null; }
                SyncCity();
                StartStage(next);
            });
        }

        public void ClaimDaily()
        {
            long money = Data.State.Progress.ClaimDaily(GameData.Today, Data.State.Company, GameData.Now);
            if (money > 0)
            {
                Sfx.Play("coin");
                Data.Save();
                Ui.ShowCityHud();
                Ui.Toast("+" + Data.Loc.Number(money), Blackout.UI.Ui.Amber);
            }
        }

        public void DeleteSaveAndRestart()
        {
            if (Puzzle != null) { Puzzle.End(); Puzzle = null; }
            Data.DeleteSave();
            Data.NewGame(true);
            RebuildCityIfNeeded();
            SyncCity();
            Ui.CloseSheet();
            Ui.UpdateLabels(null, Rig.Cam);
            OverviewCamera();
            ShowTitle();
        }

        public void ApplySettings()
        {
            Settings s = Data.State.Settings;
            if (Sfx.I != null) { Sfx.I.Volume = (float)s.Sfx; Sfx.I.AmbientVolume = (float)s.Ambient; Sfx.I.MusicVolume = (float)s.Music; Sfx.I.Haptics = s.Haptics; }
            Services.Telemetry.Consent = s.AnalyticsConsent == "granted";
            Cam.Rotate90 = s.Rotate90;
            Rig.SetQuality(s.Graphics);
            if (Data.State.Progress.Stages.Count > 0 || Data.State.LanguageChosen) Data.Save();
        }

        // ── 입력 보조 ───────────────────────────────────────────────────────────
        /// <summary>화면 좌표가 UI 요소 위인가(월드 조작을 막기 위해).</summary>
        public bool OverUi(Vector2 screen)
        {
            if (uiRoot == null || uiRoot.Root.panel == null) return false;
            Vector2 p = RuntimePanelUtils.ScreenToPanel(uiRoot.Root.panel, new Vector2(screen.x, Screen.height - screen.y));
            return uiRoot.Root.panel.Pick(p) != null;
        }

        public bool WorldInput { get { return !Ui.SheetOpen && !Cam.Focusing && !Ui.Hidden; } }

        void Update()
        {
            if (titleOrbit && !Cam.Focusing) Cam.Snap(Cam.Target, Cam.Distance, Cam.Yaw + Time.deltaTime * 2.2f, Cam.Pitch);
            if (Mathf.Abs(Rig.Night - timeGoal) > 0.002f) Rig.SetTime(Mathf.MoveTowards(Rig.Night, timeGoal, Time.deltaTime * 0.45f));
            Cam.InputEnabled = !titleOrbit && !Ui.SheetOpen && (Puzzle == null || !Puzzle.Restoring);
            if (Ui.Hidden)
            {
                bool tap = (Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame) || (Touch.activeTouches.Count > 0 && Touch.activeTouches[0].phase == UnityEngine.InputSystem.TouchPhase.Ended && !Cam.Dragged);
                if (tap) Ui.SetHidden(false);
            }
            EmpireUpdate();
            TutorialUpdate();
            CityTapUpdate();
            // 화면 비율에 따라 UI 배율 기준을 바꾼다(세로 폰은 폭, 태블릿·가로는 높이)
            float aspect = Screen.width / (float)Mathf.Max(1, Screen.height);
            if (uiRoot.Panel != null) uiRoot.Panel.match = aspect > 0.7f ? 1f : 0f;
        }

        void LateUpdate()
        {
            Ui.Tick();
            Ui.TickPerf(Data.State.Settings.ShowFps);
            if (Puzzle != null && !Puzzle.Restoring && !Puzzle.Finished)
            {
                Ui.UpdatePuzzle(Puzzle);
                Ui.UpdateLabels(Puzzle.View.Labels, Rig.Cam);
            }
        }

        void OnApplicationPause(bool paused) { if (paused && Data != null && Data.State != null && Data.State.LanguageChosen) Data.Save(); }
        void OnApplicationQuit() { if (Data != null && Data.State != null && Data.State.LanguageChosen) Data.Save(); }

        public static string Arg(string name)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }
}
