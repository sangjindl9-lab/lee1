using System;
using System.Collections;
using System.Collections.Generic;
using Blackout.CameraControl;
using Blackout.City;
using Blackout.Construction;
using Blackout.PowerGrid;
using UnityEngine;
using UnityEngine.InputSystem;
using Touch = UnityEngine.InputSystem.EnhancedTouch.Touch;

namespace Blackout
{
    /// <summary>
    /// 전력 복구 퍼즐 한 판의 진행. 손가락으로 설비에서 설비로 끌어 전선을 잇고, 빈 자리·선로를 눌러 설치·개폐·수리한다.
    /// 규칙은 PuzzleSession 이 판정하고 여기서는 입력과 연출만 맡는다.
    /// </summary>
    public sealed class PuzzleController : MonoBehaviour
    {
        public PuzzleSession Session { get; private set; }
        public GridView View { get; private set; }
        public LevelDef Level { get; private set; }
        public string Wire = "lv";
        public double Seconds { get; private set; }
        public bool Finished { get; private set; }
        public bool Restoring { get; private set; }
        public StageOutcome LastOutcome { get; private set; }
        /// <summary>제한 시간(초). 장비 효과로 스테이지 기본값보다 늘어날 수 있다. 0 이면 제한 없음.</summary>
        public double TimeLimit;
        public bool SkipRequested;

        public event Action Changed;                       // 상태가 바뀌어 화면을 다시 그려야 할 때
        public event Action<GridError> Rejected;           // 규칙 위반
        public event Action<string> SlotTapped;            // 빈 자리 또는 설치한 설비를 눌렀을 때
        public event Action<string> LineTapped;
        public event Action<StageOutcome> Completed;       // 복구 연출까지 끝났을 때
        public event Action TimedOut;

        GameApp app;
        CameraRig cam;
        CityView city;
        string dragFrom;
        bool pressed, moved;
        Vector2 pressPos;
        float pickRadius;

        public static PuzzleController Begin(GameApp app, LevelDef level)
        {
            var go = new GameObject("Puzzle");
            var pc = go.AddComponent<PuzzleController>();
            pc.app = app;
            pc.cam = app.Cam;
            pc.city = app.City;
            pc.Level = level;
            pc.Session = new PuzzleSession(level, app.Data.StageCatalog());
            pc.TimeLimit = level.TimeLimit * (1 + app.Data.Empire.Mod(app.Data.Balance, "timeLimit"));
            pc.View = GridView.Create(pc.Session, app.City);
            pc.View.transform.SetParent(go.transform, false);
            if (level.AllowedWires.Count > 0) pc.Wire = level.AllowedWires[0];
            pc.pickRadius = Mathf.Max(48f, Screen.dpi > 0 ? Screen.dpi * 0.28f : 60f);
            return pc;
        }

        public void End()
        {
            cam.Busy = false;
            Destroy(gameObject);
        }

        void Notify() { View.Refresh(); if (Changed != null) Changed(); }

        /// <summary>끌어 이은 두 설비에 맞는 전선을 고른다. 지금 고른 전선이 전압 때문에 안 되면 맞는 전선으로 바꿔 준다.</summary>
        string ResolveWire(string a, string b)
        {
            ActionResult r = Session.CheckLine(a, b, Wire);
            if (r.Ok || (r.Error != GridError.LevelMismatch && r.Error != GridError.NotAllowed)) return Wire;
            IList<string> options = Level.AllowedWires.Count > 0 ? (IList<string>)Level.AllowedWires : new List<string> { "lv", "lvh", "mv" };
            foreach (string w in options)
            {
                ActionResult c = Session.CheckLine(a, b, w);
                if (c.Ok || (c.Error != GridError.LevelMismatch && c.Error != GridError.NotAllowed)) return w;
            }
            return Wire;
        }

        void Invalidate()
        {
            if (View.Report != null) View.SetReport(null);
        }

        public bool Connect(string a, string b)
        {
            string wire = ResolveWire(a, b);
            ActionResult r = Session.BuildLine(a, b, wire);
            if (!r.Ok) { Sfx.Play("error"); if (Rejected != null) Rejected(r.Error); return false; }
            Sfx.Play("connect"); Sfx.Buzz();
            Invalidate(); Notify();
            return true;
        }

        public bool Do(ActionResult r, string sound)
        {
            if (!r.Ok) { Sfx.Play("error"); if (Rejected != null) Rejected(r.Error); return false; }
            Sfx.Play(sound);
            Invalidate(); Notify();
            return true;
        }

        public void Equip(string slot, string equip) { Do(Session.Equip(slot, equip), "connect"); }
        public void Unequip(string slot) { Do(Session.Unequip(slot), "switch"); }
        public void RemoveLine(string line) { Do(Session.RemoveLine(line), "switch"); }
        public void ToggleSwitch(string line) { Do(Session.ToggleSwitch(line), "switch"); }
        public void Repair(string line) { Do(Session.Repair(line), "connect"); }
        /// <summary>자동 점검용: 경과 시간을 앞으로 돌린다(시간 초과 화면 확인).</summary>
        public void DebugAdvance(double seconds) { Seconds += seconds; }
        public void Undo() { if (Session.Undo()) { Sfx.Play("click"); Invalidate(); Notify(); } }

        /// <summary>전력 공급 테스트: 결과를 화면에 표시하고 성공 여부를 돌려준다.</summary>
        public StageOutcome Test()
        {
            GridReport report = Session.Test();
            View.SetReport(report);
            LastOutcome = Session.Evaluate(report, Seconds, TimeLimit);
            Sfx.Play(LastOutcome.Success ? "connect" : "error");
            if (Changed != null) Changed();
            return LastOutcome;
        }

        void Update()
        {
            if (Finished || Restoring) return;
            Seconds += Time.deltaTime;
            if (TimeLimit > 0 && Seconds > TimeLimit)
            {
                Finished = true;
                Sfx.Play("fail");
                if (TimedOut != null) TimedOut();
                return;
            }
            if (!app.WorldInput) { pressed = false; cam.Busy = false; return; }
            Pointer();
        }

        void Pointer()
        {
            bool down, held;
            Vector2 pos;
            var touches = Touch.activeTouches;
            if (touches.Count == 1)
            {
                pos = touches[0].screenPosition;
                UnityEngine.InputSystem.TouchPhase phase = touches[0].phase;
                down = phase == UnityEngine.InputSystem.TouchPhase.Began;
                // 손가락을 뗀 프레임에는 '뗐다'로 처리해야 그 자리에서 전선이 이어진다(다음 프레임에는 터치 정보가 사라진다)
                held = phase != UnityEngine.InputSystem.TouchPhase.Ended && phase != UnityEngine.InputSystem.TouchPhase.Canceled;
            }
            else if (touches.Count == 0 && Mouse.current != null)
            {
                pos = Mouse.current.position.ReadValue();
                down = Mouse.current.leftButton.wasPressedThisFrame;
                held = Mouse.current.leftButton.isPressed;
            }
            else { CancelDrag(); return; }

            if (down)
            {
                if (app.OverUi(pos)) { pressed = false; return; }
                pressed = true; moved = false; pressPos = pos;
                string node = View.PickNode(cam.Cam, pos, pickRadius);
                GridNode n = Session.Node(node);
                if (n != null && n.Kind != NodeKind.Slot)
                {
                    dragFrom = node;
                    cam.Busy = true;
                    View.Selected = node;
                }
            }
            if (!pressed) return;
            if ((pos - pressPos).magnitude > 14f) moved = true;

            if (held)
            {
                if (dragFrom != null && moved)
                {
                    string over = View.PickNode(cam.Cam, pos, pickRadius);
                    Vector3 target;
                    bool valid = false;
                    if (over != null && over != dragFrom)
                    {
                        target = View.NodeTop(over);
                        valid = Session.CheckLine(dragFrom, over, ResolveWire(dragFrom, over)).Ok;
                    }
                    else if (!cam.GroundPoint(pos, out target)) target = View.NodeTop(dragFrom);
                    else target += Vector3.up * 2f;
                    View.ShowPreview(dragFrom, target, valid);
                }
                return;
            }

            // 손을 뗐다
            pressed = false;
            View.HidePreview();
            cam.Busy = false;
            if (dragFrom != null && moved)
            {
                string over = View.PickNode(cam.Cam, pos, pickRadius);
                if (over != null && over != dragFrom) Connect(dragFrom, over);
                dragFrom = null;
                View.Selected = null;
                return;
            }
            dragFrom = null;
            if (moved || cam.Dragged) { View.Selected = null; return; }

            // 제자리에서 눌렀다 뗀 경우: 빈 자리·설치한 설비·선로를 고른다
            string tapped = View.PickNode(cam.Cam, pos, pickRadius);
            GridNode tn = Session.Node(tapped);
            if (tn != null && tn.IsSlot)
            {
                View.Selected = tapped;
                Sfx.Play("click");
                if (SlotTapped != null) SlotTapped(tapped);
                return;
            }
            string line = tn == null ? View.PickLine(cam.Cam, pos, pickRadius * 0.8f) : null;
            if (line != null)
            {
                View.Selected = line;
                View.Refresh();
                Sfx.Play("click");
                if (LineTapped != null) LineTapped(line);
                return;
            }
            View.Selected = null;
        }

        void CancelDrag()
        {
            pressed = false; dragFrom = null;
            View.HidePreview();
            cam.Busy = false;
        }

        // ── 복구 연출 ───────────────────────────────────────────────────────────
        /// <summary>테스트에 성공한 뒤 호출한다. 전원에서 먼 곳일수록 늦게 불이 들어오고, 끝나면 Completed 를 알린다.</summary>
        public void Restore(bool skip)
        {
            if (Restoring || Finished) return;
            StartCoroutine(RestoreRoutine(skip));
        }

        IEnumerator RestoreRoutine(bool skip)
        {
            Restoring = true;
            cam.InputEnabled = false;
            View.HidePreview();
            GridReport report = Session.Test();
            View.SetReport(report);
            StageOutcome outcome = Session.Evaluate(report, Seconds, TimeLimit);
            LastOutcome = outcome;

            Rect rect = city.Power.DistrictRect(Level.District);
            // 물결의 시작점: 전기가 나오는 전원
            Vector2 origin = rect.center;
            foreach (GridNode n in Session.Nodes)
                if (n.Kind == NodeKind.Source) { origin = new Vector2(n.X, n.Z); break; }
            float maxDist = 0f;
            foreach (Vector2 corner in new[] { new Vector2(rect.xMin, rect.yMin), new Vector2(rect.xMax, rect.yMin), new Vector2(rect.xMin, rect.yMax), new Vector2(rect.xMax, rect.yMax) })
                maxDist = Mathf.Max(maxDist, Vector2.Distance(origin, corner));

            var center = new Vector3(rect.center.x, 0f, rect.center.y);
            float size = Mathf.Max(rect.width, rect.height);
            if (skip || app.Data.State.Settings.ReduceMotion)
            {
                city.Power.Set(Level.District, 1f);
                Sfx.Play("success");
            }
            else
            {
                // 1) 스위치 투입  2) 빛이 전선을 따라 번지며 창문·가로등이 차례로 켜진다  3) 카메라가 물러나며 야경을 보여 준다
                Sfx.Play("switch");
                cam.Focus(new Vector3(origin.x, 0f, origin.y), Mathf.Max(70f, size * 0.9f), cam.Yaw + 12f, 38f, 0.7f);
                yield return new WaitForSeconds(0.75f);
                Sfx.Play("power");
                cam.Focus(center, size * 2.1f, cam.Yaw + 28f, 34f, 3.6f);
                float duration = 3.2f, t = 0f;
                float bloom = app.Rig.Bloom.intensity.value;
                while (t < duration && !SkipRequested)
                {
                    t += Time.deltaTime;
                    float k = Mathf.Clamp01(t / duration);
                    float eased = 1f - (1f - k) * (1f - k);
                    city.Power.SetWave(Level.District, origin, eased * (maxDist + 40f), 38f);
                    app.Rig.Bloom.intensity.Override(bloom + Mathf.Sin(k * Mathf.PI) * 0.9f);
                    Sfx.Hum(k);
                    yield return null;
                }
                app.Rig.Bloom.intensity.Override(bloom);
                city.Power.Set(Level.District, 1f);
                Sfx.Play("success"); Sfx.Buzz();
                if (!SkipRequested) yield return new WaitForSeconds(0.9f);
            }
            Sfx.Hum(0f);
            Finished = true;
            Restoring = false;
            cam.InputEnabled = true;
            if (Completed != null) Completed(outcome);
        }
    }
}
