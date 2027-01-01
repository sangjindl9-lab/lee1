using System.Collections.Generic;
using Blackout.City;
using Blackout.PowerGrid;
using UnityEngine;

namespace Blackout.Construction
{
    /// <summary>화면에 띄울 설비 이름표 하나.</summary>
    public sealed class GridLabel
    {
        public string Id;
        public Vector3 World;
        public string Text;
        public Color Color;
        public string Icon;
    }

    /// <summary>
    /// 퍼즐 한 판의 전력망을 3D 로 보여 준다: 전주·변압기·빈 자리 모델, 처진 전선, 상태 고리.
    /// 규칙 판정은 PuzzleSession 이 하고, 여기서는 그 상태를 그리기만 한다.
    /// </summary>
    public sealed class GridView : MonoBehaviour
    {
        public static readonly Color Cyan = new Color(0.157f, 0.843f, 1f);
        public static readonly Color Amber = new Color(1f, 0.71f, 0.18f);
        public static readonly Color Green = new Color(0.208f, 0.839f, 0.608f);
        public static readonly Color Red = new Color(1f, 0.325f, 0.325f);
        static readonly Color WireDark = new Color(0.05f, 0.055f, 0.065f);
        static readonly Color WireNew = new Color(0.10f, 0.13f, 0.16f);

        PuzzleSession session;
        CityView city;
        GridCatalog catalog;
        GridReport report;

        sealed class NodeVis
        {
            public BoModel Model;          // 전주·변압기 등(건물은 도시에 이미 있다)
            public MeshRenderer Ring;
            public string Shown;           // 지금 보여 주는 모델 이름
            public Vector3 Base;
        }

        readonly Dictionary<string, NodeVis> nodes = new Dictionary<string, NodeVis>();
        readonly Dictionary<string, MeshRenderer> wires = new Dictionary<string, MeshRenderer>();
        readonly Dictionary<string, string> wireKey = new Dictionary<string, string>();
        MeshRenderer preview;
        public readonly List<GridLabel> Labels = new List<GridLabel>();
        public string Selected;

        public static GridView Create(PuzzleSession session, CityView city)
        {
            var go = new GameObject("Grid");
            var view = go.AddComponent<GridView>();
            view.session = session;
            view.city = city;
            view.catalog = session.Catalog;
            view.Refresh();
            return view;
        }

        public void SetReport(GridReport r) { report = r; Refresh(); }
        public GridReport Report { get { return report; } }

        static string ModelFor(GridNode n)
        {
            switch (n.Kind)
            {
                case NodeKind.Slot: return "slot";
                case NodeKind.Pole: return "pole";
                case NodeKind.Transformer: return n.Equip == "tx300" ? "pole_tx300" : n.Equip == "tx100" ? "pole_tx100" : "pole_tx50";
                case NodeKind.Source: return n.Equip == "gen100" ? "generator" : "pole";
                default: return null;
            }
        }

        public Vector3 BasePoint(GridNode n) { return new Vector3(n.X, 0f, n.Z); }

        /// <summary>설비에서 전선이 걸리는 점들. 특고압은 3가닥, 저압은 2가닥.</summary>
        void AttachPoints(GridNode n, VoltageLevel level, List<Vector3> into)
        {
            into.Clear();
            NodeVis vis;
            nodes.TryGetValue(n.Id, out vis);
            if (n.Kind == NodeKind.Load)
            {
                BoModel building;
                Vector3 p = city.Buildings.TryGetValue(n.Building ?? "", out building) ? building.Anchor("service", 3f) : new Vector3(n.X, 3f, n.Z);
                p.x = n.X; p.z = n.Z;
                int count = level == VoltageLevel.MV ? 3 : 2;
                for (int i = 0; i < count; i++) into.Add(p + new Vector3(0f, i * 0.12f, 0f));
                return;
            }
            BoModel model = vis != null ? vis.Model : null;
            if (model == null) { into.Add(new Vector3(n.X, 1f, n.Z)); return; }
            if (level == VoltageLevel.MV)
                for (int i = 0; i < 3; i++) into.Add(model.Anchor(model.HasAnchor("mv" + i) ? "mv" + i : (model.HasAnchor("mv0") ? "mv0" : "top"), 2f) + (model.HasAnchor("mv" + i) ? Vector3.zero : new Vector3(0f, i * 0.15f, 0f)));
            else
                for (int i = 0; i < 2; i++) into.Add(model.Anchor(model.HasAnchor("lv" + (i * 2)) ? "lv" + (i * 2) : (model.HasAnchor("lv0") ? "lv0" : "top"), 2f) + (model.HasAnchor("lv" + (i * 2)) ? Vector3.zero : new Vector3(0f, i * 0.15f, 0f)));
        }

        /// <summary>세션 상태에 맞춰 모델·전선·고리·이름표를 다시 맞춘다.</summary>
        public void Refresh()
        {
            // 설비 모델
            var alive = new HashSet<string>();
            foreach (GridNode n in session.Nodes)
            {
                alive.Add(n.Id);
                NodeVis vis;
                if (!nodes.TryGetValue(n.Id, out vis)) { vis = new NodeVis { Base = BasePoint(n) }; nodes[n.Id] = vis; }
                string want = ModelFor(n);
                if (vis.Shown != want)
                {
                    if (vis.Model != null) Destroy(vis.Model.gameObject);
                    vis.Model = want != null ? ModelLibrary.Spawn(want, vis.Base, FacingYaw(n), transform) : null;
                    vis.Shown = want;
                }
                if (vis.Ring == null)
                    vis.Ring = ModelLibrary.GlowQuad(vis.Base + Vector3.up * 0.3f, n.Kind == NodeKind.Load ? 9f : 6f, Cyan, 1f, false, true, transform);
                PaintRing(n, vis);
            }

            // 전선
            var liveWires = new HashSet<string>();
            var from = new List<Vector3>(); var to = new List<Vector3>();
            foreach (GridLine l in session.Lines)
            {
                liveWires.Add(l.Id);
                GridNode a = session.Node(l.A), b = session.Node(l.B);
                WireType type = catalog.Wires[l.Wire];
                string key = l.A + ">" + l.B + ":" + l.Wire + ":" + ModelFor(a) + ":" + ModelFor(b);
                MeshRenderer r;
                if (!wires.TryGetValue(l.Id, out r) || wireKey[l.Id] != key)
                {
                    if (r != null) Destroy(r.gameObject);
                    AttachPoints(a, type.Level, from);
                    AttachPoints(b, type.Level, to);
                    float radius = type.Level == VoltageLevel.MV ? 0.045f : (l.Wire == "lvh" ? 0.05f : 0.035f);
                    r = WireBuilder.Create("Wire_" + l.Id, new List<Vector3>(from), new List<Vector3>(to), Mathf.Clamp(l.Length * 0.035f, 0.25f, 1.6f), radius, ModelLibrary.Wire, transform);
                    wires[l.Id] = r;
                    wireKey[l.Id] = key;
                }
                PaintWire(l, r);
            }
            var dead = new List<string>();
            foreach (string id in wires.Keys) if (!liveWires.Contains(id)) dead.Add(id);
            foreach (string id in dead) { Destroy(wires[id].gameObject); wires.Remove(id); wireKey.Remove(id); }
            BuildLabels();
        }

        float FacingYaw(GridNode n)
        {
            // 전주의 완금이 가장 가까운 선로와 직각이 되게 돌린다
            foreach (GridLine l in session.Lines)
            {
                string other = l.A == n.Id ? l.B : l.B == n.Id ? l.A : null;
                if (other == null) continue;
                GridNode o = session.Node(other);
                return Mathf.Atan2(o.X - n.X, o.Z - n.Z) * Mathf.Rad2Deg + 90f;
            }
            return 0f;
        }

        void PaintRing(GridNode n, NodeVis vis)
        {
            Color c; float intensity = 0.9f;
            float pulse = 0.75f + 0.25f * Mathf.Sin(Time.time * 4f);
            if (n.Kind == NodeKind.Load)
            {
                LoadStatus status = report != null ? report.StatusOf(n.Id) : LoadStatus.Disconnected;
                bool connected = false;
                foreach (GridLine l in session.Lines) if (l.A == n.Id || l.B == n.Id) connected = true;
                if (report != null && status == LoadStatus.Powered) { c = Green; intensity = 1.1f; }
                else if (report != null && connected) { c = Red; intensity = 1.3f * pulse; }
                else { c = n.Required ? Amber : new Color(0.6f, 0.65f, 0.7f); intensity = connected ? 0.5f : 0.9f * pulse; }
            }
            else if (n.Kind == NodeKind.Slot) { c = Amber; intensity = 1.2f * pulse; }
            else if (n.Kind == NodeKind.Source) { c = Cyan; intensity = 1.4f; }
            else { c = new Color(0.55f, 0.75f, 0.9f); intensity = 0.55f; }
            if (Selected == n.Id) { c = Color.white; intensity = 2.2f; }
            var block = new MaterialPropertyBlock();
            block.SetColor("_Tint", c);
            block.SetFloat("_Intensity", intensity);
            block.SetFloat("_UsePower", 0f);
            block.SetFloat("_Shape", 1f);
            vis.Ring.SetPropertyBlock(block);
        }

        void PaintWire(GridLine l, MeshRenderer r)
        {
            if (l.State == LineState.Fault && l.InService) { WireBuilder.SetFlow(r, 0.7f + 0.3f * Mathf.Sin(Time.time * 9f), Red, new Color(0.25f, 0.05f, 0.05f)); return; }
            if (!l.InService) { WireBuilder.SetFlow(r, 0.12f, Amber, new Color(0.16f, 0.13f, 0.08f)); return; }
            Color wire = l.Fixed ? WireDark : WireNew;
            if (report != null && report.LiveLines.Contains(l.Id))
            {
                double util;
                report.LineUtil.TryGetValue(l.Id, out util);
                bool bottleneck = report.Bottlenecks.Contains(l.Id);
                Color flow = bottleneck ? Red : util > 0.85 ? Amber : Cyan;
                WireBuilder.SetFlow(r, 0.55f + 0.45f * (float)util, flow, wire);
            }
            else WireBuilder.SetFlow(r, Selected == l.Id ? 0.5f : 0f, Cyan, wire);
        }

        void LateUpdate()
        {
            // 깜빡이는 고리와 고장 선로는 매 프레임 다시 칠한다
            foreach (GridNode n in session.Nodes)
            {
                NodeVis vis;
                if (nodes.TryGetValue(n.Id, out vis) && vis.Ring != null) PaintRing(n, vis);
            }
            foreach (GridLine l in session.Lines)
            {
                MeshRenderer r;
                if (l.State == LineState.Fault && l.InService && wires.TryGetValue(l.Id, out r)) PaintWire(l, r);
            }
        }

        void BuildLabels()
        {
            Labels.Clear();
            foreach (GridNode n in session.Nodes)
            {
                var label = new GridLabel { Id = n.Id };
                NodeVis vis;
                nodes.TryGetValue(n.Id, out vis);
                float h = 4f;
                if (vis != null && vis.Model != null) h = vis.Model.Anchor("top", 4f).y + 1.5f;
                label.World = new Vector3(n.X, h, n.Z);
                if (n.Kind == NodeKind.Load)
                {
                    BoModel building;
                    if (city.Buildings.TryGetValue(n.Building ?? "", out building)) label.World = new Vector3(n.X, building.Anchor("service", 3f).y + 2.5f, n.Z);
                    LoadStatus s = report != null ? report.StatusOf(n.Id) : LoadStatus.Disconnected;
                    label.Text = Blackout.UI.Ui.Ltr(n.Demand.ToString("0") + " kW");
                    label.Icon = report == null ? (n.Level == VoltageLevel.MV ? "mv" : "home") : s == LoadStatus.Powered ? "check" : "warning";
                    label.Color = report == null ? (n.Required ? Amber : new Color(0.7f, 0.75f, 0.8f)) : s == LoadStatus.Powered ? Green : Red;
                }
                else if (n.Kind == NodeKind.Transformer)
                {
                    double flow = 0;
                    if (report != null) report.NodeFlow.TryGetValue(n.Id, out flow);
                    label.Text = Blackout.UI.Ui.Ltr(report != null ? flow.ToString("0") + " / " + n.Capacity.ToString("0") + " kW" : n.Capacity.ToString("0") + " kW");
                    label.Icon = "transformer";
                    label.Color = report != null && report.Bottlenecks.Contains(n.Id) ? Red : new Color(0.75f, 0.85f, 0.95f);
                }
                else if (n.Kind == NodeKind.Source)
                {
                    double flow = 0;
                    if (report != null) report.NodeFlow.TryGetValue(n.Id, out flow);
                    label.Text = Blackout.UI.Ui.Ltr(report != null ? flow.ToString("0") + " / " + n.Capacity.ToString("0") + " kW" : n.Capacity.ToString("0") + " kW");
                    label.Icon = "bolt";
                    label.Color = report != null && report.ExhaustedSources.Contains(n.Id) ? Red : Cyan;
                }
                else if (n.Kind == NodeKind.Slot) { label.Text = ""; label.Icon = "plus"; label.Color = Amber; }
                else continue;
                Labels.Add(label);
            }
            foreach (GridLine l in session.Lines)
            {
                bool special = l.Switch != SwitchState.None || l.State == LineState.Fault;
                if (!special) continue;
                GridNode a = session.Node(l.A), b = session.Node(l.B);
                var label = new GridLabel { Id = "line:" + l.Id, World = new Vector3((a.X + b.X) * 0.5f, 9f, (a.Z + b.Z) * 0.5f) };
                if (l.State == LineState.Fault) { label.Icon = "warning"; label.Color = Red; label.Text = ""; }
                else { label.Icon = "switch"; label.Color = l.Switch == SwitchState.Open ? Amber : Green; label.Text = ""; }
                Labels.Add(label);
            }
        }

        // ── 고르기 ──────────────────────────────────────────────────────────────
        public string PickNode(Camera cam, Vector2 screen, float maxPixels)
        {
            string best = null;
            float bestDist = maxPixels;
            foreach (GridNode n in session.Nodes)
            {
                NodeVis vis;
                nodes.TryGetValue(n.Id, out vis);
                float top = vis != null && vis.Model != null ? Mathf.Min(6f, vis.Model.Anchor("top", 3f).y) : 3f;
                for (int k = 0; k < 3; k++)                       // 발밑·중간·위 세 점 중 가까운 곳
                {
                    Vector3 sp = cam.WorldToScreenPoint(new Vector3(n.X, top * k * 0.5f, n.Z));
                    if (sp.z <= 0f) continue;
                    float d = Vector2.Distance(screen, new Vector2(sp.x, sp.y));
                    if (d < bestDist) { bestDist = d; best = n.Id; }
                }
            }
            return best;
        }

        public string PickLine(Camera cam, Vector2 screen, float maxPixels)
        {
            string best = null;
            float bestDist = maxPixels;
            foreach (GridLine l in session.Lines)
            {
                GridNode a = session.Node(l.A), b = session.Node(l.B);
                for (int k = 1; k <= 3; k++)
                {
                    float t = k / 4f;
                    Vector3 sp = cam.WorldToScreenPoint(new Vector3(Mathf.Lerp(a.X, b.X, t), 8f, Mathf.Lerp(a.Z, b.Z, t)));
                    if (sp.z <= 0f) continue;
                    float d = Vector2.Distance(screen, new Vector2(sp.x, sp.y));
                    if (d < bestDist) { bestDist = d; best = l.Id; }
                }
            }
            return best;
        }

        // ── 끌어 잇는 중인 전선 미리보기 ────────────────────────────────────────
        public void ShowPreview(string fromId, Vector3 to, bool valid)
        {
            HidePreview();
            GridNode a = session.Node(fromId);
            if (a == null) return;
            var from = new List<Vector3>();
            AttachPoints(a, a.Kind == NodeKind.Load || a.Kind == NodeKind.Source ? a.Level : VoltageLevel.LV, from);
            var start = new List<Vector3> { from[0] };
            var end = new List<Vector3> { to };
            preview = WireBuilder.Create("Preview", start, end, 0.6f, 0.07f, ModelLibrary.Wire, transform);
            WireBuilder.SetFlow(preview, 1f, valid ? Cyan : Red, WireNew);
        }

        public void HidePreview()
        {
            if (preview != null) { Destroy(preview.gameObject); preview = null; }
        }

        public Vector3 NodeTop(string id)
        {
            GridNode n = session.Node(id);
            NodeVis vis;
            if (n == null) return Vector3.zero;
            if (n.Kind == NodeKind.Load)
            {
                BoModel building;
                return new Vector3(n.X, city.Buildings.TryGetValue(n.Building ?? "", out building) ? building.Anchor("service", 3f).y : 3f, n.Z);
            }
            return nodes.TryGetValue(id, out vis) && vis.Model != null ? vis.Model.Anchor("top", 4f) : new Vector3(n.X, 2f, n.Z);
        }
    }
}
