using System;
using System.Collections.Generic;

namespace Blackout.PowerGrid
{
    public enum GridError
    {
        None,
        UnknownNode,
        UnknownLine,
        SameNode,
        NotEquipped,        // 빈 자리에는 선을 걸 수 없다
        Duplicate,          // 같은 전압의 선로가 이미 있다
        TooLong,            // 경간이 너무 길다
        LevelMismatch,      // 그 설비는 이 전압의 선을 받을 수 없다
        LoadAlreadyConnected, // 건물 인입선은 하나뿐이다
        NoBudget,
        NoStock,
        Blocked,            // 이 구간은 연결할 수 없다
        NotAllowed,         // 이 스테이지에서 쓸 수 없는 자재
        FixedCannotRemove,
        NoSwitch,
        NotFaulted,
        NotSlot,
        SlotOccupied,
        SlotEmpty,
        HasLines,           // 선이 걸려 있어 철거할 수 없다
    }

    public struct ActionResult
    {
        public bool Ok;
        public GridError Error;
        public string Id;       // 새로 만든 선로 id 등
        public int Cost;

        public static ActionResult Fail(GridError error) { return new ActionResult { Ok = false, Error = error }; }
        public static ActionResult Success(string id, int cost) { return new ActionResult { Ok = true, Id = id, Cost = cost }; }
    }

    /// <summary>스테이지 한 판의 결과.</summary>
    public sealed class StageOutcome
    {
        public bool Success;
        public bool TimedOut;
        public int Stars;
        public int Spent;
        public double WireUsed;
        public double Seconds;
        public bool SavingMet;
        public readonly List<bool> BonusMet = new List<bool>();
    }

    /// <summary>
    /// 퍼즐 한 판의 상태와 규칙. 화면 쪽은 이 클래스의 명령만 호출하고, 비용·자재·연결 가능 여부는 모두 여기서 판정한다.
    /// </summary>
    public sealed class PuzzleSession
    {
        public readonly LevelDef Level;
        public readonly GridCatalog Catalog;
        public readonly List<GridNode> Nodes = new List<GridNode>();
        public readonly List<GridLine> Lines = new List<GridLine>();
        public int Spent { get; private set; }
        public int RepairCount { get; private set; }
        public int ActionCount { get; private set; }

        readonly Dictionary<string, GridNode> nodeById = new Dictionary<string, GridNode>();
        readonly Stack<Snapshot> history = new Stack<Snapshot>();
        int nextLine = 1;

        sealed class Snapshot
        {
            public List<GridNode> Nodes = new List<GridNode>();
            public List<GridLine> Lines = new List<GridLine>();
            public int Spent, RepairCount, NextLine;
        }

        public PuzzleSession(LevelDef level, GridCatalog catalog)
        {
            Level = level;
            Catalog = catalog;
            foreach (GridNode n in level.Nodes) Nodes.Add(n.Clone());
            foreach (GridLine l in level.Lines) Lines.Add(l.Clone());
            Reindex();
            foreach (GridLine l in Lines) l.Length = Distance(nodeById[l.A], nodeById[l.B]);
        }

        void Reindex()
        {
            nodeById.Clear();
            foreach (GridNode n in Nodes) nodeById[n.Id] = n;
        }

        public int Remaining { get { return Level.Budget - Spent; } }
        public bool CanUndo { get { return history.Count > 0; } }

        public GridNode Node(string id)
        {
            GridNode n;
            return id != null && nodeById.TryGetValue(id, out n) ? n : null;
        }

        public GridLine Line(string id)
        {
            foreach (GridLine l in Lines) if (l.Id == id) return l;
            return null;
        }

        public static float Distance(GridNode a, GridNode b)
        {
            double dx = a.X - b.X, dz = a.Z - b.Z;
            return (float)Math.Sqrt(dx * dx + dz * dz);
        }

        // ── 자재 ────────────────────────────────────────────────────────────────
        /// <summary>플레이어가 쓴 자재량. 전선은 미터, 설비는 개수.</summary>
        public double Used(string item)
        {
            double used = 0;
            foreach (GridLine l in Lines) if (!l.Fixed && l.Wire == item) used += l.Length;
            foreach (GridNode n in Nodes) if (n.IsSlot && n.Equip == item) used += 1;
            return used;
        }

        /// <summary>남은 자재. 한도가 없으면 무한대.</summary>
        public double StockLeft(string item)
        {
            double limit;
            return Level.Stock.TryGetValue(item, out limit) ? limit - Used(item) : double.PositiveInfinity;
        }

        public double WireUsed()
        {
            double used = 0;
            foreach (GridLine l in Lines) if (!l.Fixed) used += l.Length;
            return used;
        }

        // ── 명령 ────────────────────────────────────────────────────────────────
        bool Accepts(GridNode n, VoltageLevel level)
        {
            switch (n.Kind)
            {
                case NodeKind.Pole:
                case NodeKind.Transformer: return true;
                case NodeKind.Source:
                case NodeKind.Load: return n.Level == level;
                default: return false;
            }
        }

        /// <summary>선을 걸 수 있는지만 검사한다(화면에서 끌어다 놓기 전 미리보기용).</summary>
        public ActionResult CheckLine(string a, string b, string wire)
        {
            GridNode na = Node(a), nb = Node(b);
            if (na == null || nb == null) return ActionResult.Fail(GridError.UnknownNode);
            if (a == b) return ActionResult.Fail(GridError.SameNode);
            WireType type;
            if (!Catalog.Wires.TryGetValue(wire ?? "", out type)) return ActionResult.Fail(GridError.NotAllowed);
            if (Level.AllowedWires.Count > 0 && !Level.AllowedWires.Contains(wire)) return ActionResult.Fail(GridError.NotAllowed);
            if (na.Kind == NodeKind.Slot || nb.Kind == NodeKind.Slot) return ActionResult.Fail(GridError.NotEquipped);
            if (!Accepts(na, type.Level) || !Accepts(nb, type.Level)) return ActionResult.Fail(GridError.LevelMismatch);
            if (Level.Blocked.Contains(LevelDef.PairKey(a, b))) return ActionResult.Fail(GridError.Blocked);
            foreach (GridLine l in Lines)
            {
                bool samePair = (l.A == a && l.B == b) || (l.A == b && l.B == a);
                if (samePair && Catalog.Wires[l.Wire].Level == type.Level) return ActionResult.Fail(GridError.Duplicate);
                if (na.Kind == NodeKind.Load && (l.A == a || l.B == a)) return ActionResult.Fail(GridError.LoadAlreadyConnected);
                if (nb.Kind == NodeKind.Load && (l.A == b || l.B == b)) return ActionResult.Fail(GridError.LoadAlreadyConnected);
            }
            float length = Distance(na, nb);
            if (length > type.MaxSpan + 0.01f) return ActionResult.Fail(GridError.TooLong);
            if (length > StockLeft(wire) + 0.01) return ActionResult.Fail(GridError.NoStock);
            int cost = Catalog.LineCost(wire, length);
            if (cost > Remaining) return ActionResult.Fail(GridError.NoBudget);
            return ActionResult.Success(null, cost);
        }

        public ActionResult BuildLine(string a, string b, string wire)
        {
            ActionResult check = CheckLine(a, b, wire);
            if (!check.Ok) return check;
            Save();
            var line = new GridLine
            {
                Id = "p" + (nextLine++),
                A = a, B = b, Wire = wire,
                State = LineState.Ok,
                Switch = SwitchState.None,
                Fixed = false,
                Length = Distance(Node(a), Node(b)),
            };
            Lines.Add(line);
            Spent += check.Cost;
            return ActionResult.Success(line.Id, check.Cost);
        }

        public ActionResult RemoveLine(string lineId)
        {
            GridLine line = Line(lineId);
            if (line == null) return ActionResult.Fail(GridError.UnknownLine);
            if (line.Fixed) return ActionResult.Fail(GridError.FixedCannotRemove);
            Save();
            int refund = Catalog.LineCost(line.Wire, line.Length);
            Lines.Remove(line);
            Spent -= refund;
            return ActionResult.Success(lineId, -refund);
        }

        public ActionResult CheckEquip(string slotId, string equip)
        {
            GridNode slot = Node(slotId);
            if (slot == null) return ActionResult.Fail(GridError.UnknownNode);
            if (!slot.IsSlot) return ActionResult.Fail(GridError.NotSlot);
            if (slot.Equip != null) return ActionResult.Fail(GridError.SlotOccupied);
            EquipType type;
            if (!Catalog.Equips.TryGetValue(equip ?? "", out type)) return ActionResult.Fail(GridError.NotAllowed);
            if (Level.AllowedEquips.Count > 0 && !Level.AllowedEquips.Contains(equip)) return ActionResult.Fail(GridError.NotAllowed);
            if (StockLeft(equip) < 1) return ActionResult.Fail(GridError.NoStock);
            if (type.Cost > Remaining) return ActionResult.Fail(GridError.NoBudget);
            return ActionResult.Success(slotId, type.Cost);
        }

        /// <summary>빈 자리에 전주·변압기·발전기를 설치한다.</summary>
        public ActionResult Equip(string slotId, string equip)
        {
            ActionResult check = CheckEquip(slotId, equip);
            if (!check.Ok) return check;
            Save();
            GridNode slot = Node(slotId);
            EquipType type = Catalog.Equips[equip];
            slot.Equip = equip;
            slot.Kind = type.Kind;
            slot.Capacity = type.Capacity;
            slot.Level = type.Level;
            Spent += type.Cost;
            return ActionResult.Success(slotId, type.Cost);
        }

        public ActionResult Unequip(string slotId)
        {
            GridNode slot = Node(slotId);
            if (slot == null) return ActionResult.Fail(GridError.UnknownNode);
            if (!slot.IsSlot) return ActionResult.Fail(GridError.FixedCannotRemove);
            if (slot.Equip == null) return ActionResult.Fail(GridError.SlotEmpty);
            foreach (GridLine l in Lines) if (l.A == slotId || l.B == slotId) return ActionResult.Fail(GridError.HasLines);
            Save();
            int refund = Catalog.Equips[slot.Equip].Cost;
            slot.Equip = null;
            slot.Kind = NodeKind.Slot;
            slot.Capacity = 0;
            Spent -= refund;
            return ActionResult.Success(slotId, -refund);
        }

        /// <summary>개폐기를 열거나 닫는다. 비용은 없다.</summary>
        public ActionResult ToggleSwitch(string lineId)
        {
            GridLine line = Line(lineId);
            if (line == null) return ActionResult.Fail(GridError.UnknownLine);
            if (line.Switch == SwitchState.None) return ActionResult.Fail(GridError.NoSwitch);
            Save();
            line.Switch = line.Switch == SwitchState.Closed ? SwitchState.Open : SwitchState.Closed;
            return ActionResult.Success(lineId, 0);
        }

        /// <summary>고장 선로를 수리한다.</summary>
        public ActionResult Repair(string lineId)
        {
            GridLine line = Line(lineId);
            if (line == null) return ActionResult.Fail(GridError.UnknownLine);
            if (line.State != LineState.Fault) return ActionResult.Fail(GridError.NotFaulted);
            int cost = Catalog.RepairCost(line.Length);
            if (cost > Remaining) return ActionResult.Fail(GridError.NoBudget);
            Save();
            line.State = LineState.Ok;
            line.Repaired = true;
            Spent += cost;
            RepairCount++;
            return ActionResult.Success(lineId, cost);
        }

        void Save()
        {
            var snap = new Snapshot { Spent = Spent, RepairCount = RepairCount, NextLine = nextLine };
            foreach (GridNode n in Nodes) snap.Nodes.Add(n.Clone());
            foreach (GridLine l in Lines) snap.Lines.Add(l.Clone());
            history.Push(snap);
            ActionCount++;
        }

        public bool Undo()
        {
            if (history.Count == 0) return false;
            Snapshot snap = history.Pop();
            Nodes.Clear(); Nodes.AddRange(snap.Nodes);
            Lines.Clear(); Lines.AddRange(snap.Lines);
            Spent = snap.Spent;
            RepairCount = snap.RepairCount;
            nextLine = snap.NextLine;
            Reindex();
            return true;
        }

        /// <summary>데이터로 적은 명령 하나를 실행한다(기준 해답 재생, 힌트용).</summary>
        public ActionResult Apply(Dictionary<string, object> op)
        {
            switch (op.Str("op"))
            {
                case "line": return BuildLine(op.Str("a"), op.Str("b"), op.Str("wire", "lv"));
                case "equip": return Equip(op.Str("slot"), op.Str("equip"));
                case "switch": return ToggleSwitch(op.Str("line"));
                case "repair": return Repair(op.Str("line"));
                default: return ActionResult.Fail(GridError.NotAllowed);
            }
        }

        // ── 판정 ────────────────────────────────────────────────────────────────
        public GridReport Test()
        {
            return GridSolver.Solve(Nodes, Lines, Catalog);
        }

        bool Met(StarGoal goal, GridReport report, double seconds)
        {
            if (goal == null) return true;
            switch (goal.Type)
            {
                case "budget": return Spent <= goal.Max;
                case "wire": return WireUsed() <= goal.Max + 0.01;
                case "optional": return report.AllPowered;
                case "maxUtil": return report.MaxUtil <= goal.Max + 1e-6;
                case "time": return seconds <= goal.Max;
                case "noRepair": return RepairCount == 0;
                default: return false;
            }
        }

        /// <summary>별 1개: 필수 목표 달성. 별 2개: 절감 목표. 별 3개: 추가 목표 전부.</summary>
        public StageOutcome Evaluate(GridReport report, double seconds) { return Evaluate(report, seconds, Level.TimeLimit); }

        /// <summary>timeLimit: 장비 효과로 늘어난 제한 시간(초). 0 이면 제한 없음.</summary>
        public StageOutcome Evaluate(GridReport report, double seconds, double timeLimit)
        {
            var outcome = new StageOutcome { Spent = Spent, WireUsed = WireUsed(), Seconds = seconds };
            outcome.TimedOut = timeLimit > 0 && seconds > timeLimit;
            outcome.Success = report.AllRequiredPowered && !outcome.TimedOut;
            outcome.SavingMet = Met(Level.Saving, report, seconds);
            bool allBonus = true;
            foreach (StarGoal g in Level.Bonus)
            {
                bool met = Met(g, report, seconds);
                outcome.BonusMet.Add(met);
                allBonus &= met;
            }
            if (outcome.Success)
            {
                outcome.Stars = 1;
                if (outcome.SavingMet) outcome.Stars = 2;
                if (outcome.SavingMet && allBonus) outcome.Stars = 3;
            }
            return outcome;
        }
    }
}
