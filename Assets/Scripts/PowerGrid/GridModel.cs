using System;
using System.Collections.Generic;

namespace Blackout.PowerGrid
{
    // 이 전력망 모델은 게임용으로 단순화한 것이다. 실제 전기설비 설계나 안전 판단에 쓰지 않는다.

    public enum NodeKind { Source, Pole, Transformer, Load, Slot }

    /// <summary>전압 등급. 특고압(배전선로)과 저압(수용가 인입) 두 단계만 둔다.</summary>
    public enum VoltageLevel { MV = 0, LV = 1 }

    public enum LineState { Ok, Fault }
    public enum SwitchState { None, Closed, Open }

    /// <summary>전력망의 설비 하나. 전주·변압기는 특고압 모선과 저압 모선을 따로 가진다.</summary>
    public sealed class GridNode
    {
        public string Id;
        public NodeKind Kind;
        public float X, Z;
        public double Capacity;          // 전원: 최대 공급량(kW), 변압기: 용량(kW)
        public VoltageLevel Level;       // 전원이 붙는 전압, 또는 부하가 받는 전압
        public double Demand;            // 부하 수요(kW)
        public bool Required = true;     // 필수 복구 대상인가
        public int Priority;             // 공급 우선순위(클수록 먼저)
        public string Building;          // 도시 배치에서 이 부하에 해당하는 건물 id
        public string Equip;             // 설치된 설비 종류(pole, tx50 …). 빈 슬롯이면 null
        public bool Fixed = true;        // 처음부터 있던 설비(철거 불가)
        public bool IsSlot;              // 플레이어가 설비를 놓을 수 있는 자리

        public GridNode Clone() { return (GridNode)MemberwiseClone(); }
    }

    /// <summary>두 설비를 잇는 선로.</summary>
    public sealed class GridLine
    {
        public string Id;
        public string A, B;
        public string Wire;              // 전선 종류 id
        public LineState State;
        public SwitchState Switch;
        public bool Fixed;               // 처음부터 있던 선로(철거 불가)
        public bool Repaired;            // 플레이어가 수리했는가
        public float Length;

        public bool InService { get { return Switch != SwitchState.Open; } }
        public GridLine Clone() { return (GridLine)MemberwiseClone(); }
    }

    public sealed class WireType
    {
        public string Id;
        public VoltageLevel Level;
        public double Capacity;          // 허용 공급량(kW)
        public double CostPerMeter;
        public float MaxSpan;            // 한 경간 최대 길이(m)
    }

    public sealed class EquipType
    {
        public string Id;
        public NodeKind Kind;
        public double Capacity;
        public int Cost;
        public VoltageLevel Level;       // 발전기가 붙는 전압
    }

    /// <summary>전선·설비의 성능과 가격표. 게임 밸런스 데이터다.</summary>
    public sealed class GridCatalog
    {
        public readonly Dictionary<string, WireType> Wires = new Dictionary<string, WireType>();
        public readonly Dictionary<string, EquipType> Equips = new Dictionary<string, EquipType>();
        public int RepairBase = 180;
        public double RepairPerMeter = 6;

        public static GridCatalog Default()
        {
            var c = new GridCatalog();
            c.AddWire("lv", VoltageLevel.LV, 60, 12, 40f);
            c.AddWire("lvh", VoltageLevel.LV, 150, 24, 40f);
            c.AddWire("mv", VoltageLevel.MV, 2000, 30, 65f);
            c.AddEquip("pole", NodeKind.Pole, 0, 150, VoltageLevel.MV);
            c.AddEquip("tx50", NodeKind.Transformer, 50, 600, VoltageLevel.MV);
            c.AddEquip("tx100", NodeKind.Transformer, 100, 1000, VoltageLevel.MV);
            c.AddEquip("tx300", NodeKind.Transformer, 300, 2400, VoltageLevel.MV);
            c.AddEquip("gen100", NodeKind.Source, 100, 1500, VoltageLevel.LV);
            return c;
        }

        void AddWire(string id, VoltageLevel level, double capacity, double cost, float span)
        {
            Wires[id] = new WireType { Id = id, Level = level, Capacity = capacity, CostPerMeter = cost, MaxSpan = span };
        }

        void AddEquip(string id, NodeKind kind, double capacity, int cost, VoltageLevel level)
        {
            Equips[id] = new EquipType { Id = id, Kind = kind, Capacity = capacity, Cost = cost, Level = level };
        }

        /// <summary>회사의 직원·장비·연구 효과로 단가를 낮춘 사본을 만든다. 용량과 길이 제한은 그대로다.</summary>
        public GridCatalog Scaled(double wire, double mv, double equip, double repair)
        {
            var c = new GridCatalog { RepairBase = (int)Math.Ceiling(RepairBase * repair), RepairPerMeter = RepairPerMeter * repair };
            foreach (WireType w in Wires.Values)
                c.Wires[w.Id] = new WireType { Id = w.Id, Level = w.Level, Capacity = w.Capacity, CostPerMeter = w.CostPerMeter * wire * (w.Level == VoltageLevel.MV ? mv : 1), MaxSpan = w.MaxSpan };
            foreach (EquipType e in Equips.Values)
                c.Equips[e.Id] = new EquipType { Id = e.Id, Kind = e.Kind, Capacity = e.Capacity, Cost = (int)Math.Ceiling(e.Cost * equip), Level = e.Level };
            return c;
        }

        public int LineCost(string wire, float length)
        {
            return (int)Math.Ceiling(Wires[wire].CostPerMeter * length);
        }

        public int RepairCost(float length)
        {
            return RepairBase + (int)Math.Ceiling(RepairPerMeter * length);
        }
    }

    /// <summary>별점 조건 하나.</summary>
    public sealed class StarGoal
    {
        public string Type;              // budget, wire, optional, maxUtil, time, noRepair
        public double Max;
    }

    /// <summary>스테이지 정의. Assets/Data/Levels 의 JSON 한 파일에 해당한다.</summary>
    public sealed class LevelDef
    {
        public string Id;
        public string City;
        public int Index;
        public string District;
        public int Budget;
        public double TimeLimit;         // 0이면 제한 없음(초)
        public int RewardMoney;
        public int RewardXp;
        public int IncomePerHour;        // 복구 후 이 구역이 벌어 주는 시간당 수익
        public readonly Dictionary<string, double> Stock = new Dictionary<string, double>();   // 자재 한도(없으면 무제한)
        public readonly List<string> AllowedWires = new List<string>();
        public readonly List<string> AllowedEquips = new List<string>();
        public readonly List<GridNode> Nodes = new List<GridNode>();
        public readonly List<GridLine> Lines = new List<GridLine>();
        public readonly HashSet<string> Blocked = new HashSet<string>();                        // 연결 금지 쌍 "a|b"
        public StarGoal Saving;
        public readonly List<StarGoal> Bonus = new List<StarGoal>();
        public readonly List<List<Dictionary<string, object>>> Solutions = new List<List<Dictionary<string, object>>>();
        public readonly List<string> Hints = new List<string>();                                // 번역 키

        public static string PairKey(string a, string b)
        {
            return string.CompareOrdinal(a, b) <= 0 ? a + "|" + b : b + "|" + a;
        }

        public static LevelDef FromJson(string json, GridCatalog catalog)
        {
            Dictionary<string, object> o = Json.ParseObject(json);
            var def = new LevelDef
            {
                Id = o.Str("id"),
                City = o.Str("city"),
                Index = o.Int("index"),
                District = o.Str("district"),
                Budget = o.Int("budget"),
                TimeLimit = o.Num("timeLimit"),
            };
            if (string.IsNullOrEmpty(def.Id)) throw new FormatException("스테이지 id가 없습니다.");

            Dictionary<string, object> reward = o.Obj("reward");
            def.RewardMoney = reward.Int("money");
            def.RewardXp = reward.Int("xp");
            def.IncomePerHour = reward.Int("incomePerHour");

            Dictionary<string, object> stock = o.Obj("stock");
            if (stock != null) foreach (KeyValuePair<string, object> kv in stock) def.Stock[kv.Key] = (double)kv.Value;
            foreach (object w in o.Arr("wires")) def.AllowedWires.Add((string)w);
            foreach (object e in o.Arr("equips")) def.AllowedEquips.Add((string)e);
            foreach (object h in o.Arr("hints")) def.Hints.Add((string)h);
            foreach (object b in o.Arr("blocked"))
            {
                var pair = (List<object>)b;
                def.Blocked.Add(PairKey((string)pair[0], (string)pair[1]));
            }

            var ids = new HashSet<string>();
            foreach (object item in o.Arr("nodes"))
            {
                var n = (Dictionary<string, object>)item;
                var node = new GridNode
                {
                    Id = n.Str("id"),
                    X = (float)n.Num("x"),
                    Z = (float)n.Num("z"),
                    Capacity = n.Num("cap"),
                    Demand = n.Num("demand"),
                    Required = n.Bool("required", true),
                    Priority = n.Int("priority"),
                    Building = n.Str("building"),
                };
                string kind = n.Str("kind");
                string level = n.Str("level");
                switch (kind)
                {
                    case "source":
                        node.Kind = NodeKind.Source;
                        node.Level = level == "lv" ? VoltageLevel.LV : VoltageLevel.MV;
                        break;
                    case "pole": node.Kind = NodeKind.Pole; node.Equip = "pole"; break;
                    case "transformer": node.Kind = NodeKind.Transformer; node.Equip = n.Str("equip", "tx50"); break;
                    case "load":
                        node.Kind = NodeKind.Load;
                        node.Level = level == "mv" ? VoltageLevel.MV : VoltageLevel.LV;
                        break;
                    case "slot": node.Kind = NodeKind.Slot; node.IsSlot = true; node.Fixed = false; break;
                    default: throw new FormatException(def.Id + ": 알 수 없는 설비 종류 " + kind);
                }
                if (node.Kind == NodeKind.Transformer && node.Capacity <= 0) node.Capacity = catalog.Equips[node.Equip].Capacity;
                if (string.IsNullOrEmpty(node.Id) || !ids.Add(node.Id)) throw new FormatException(def.Id + ": 설비 id 중복 또는 누락 " + node.Id);
                def.Nodes.Add(node);
            }

            foreach (object item in o.Arr("lines"))
            {
                var l = (Dictionary<string, object>)item;
                var line = new GridLine
                {
                    Id = l.Str("id"),
                    A = l.Str("a"),
                    B = l.Str("b"),
                    Wire = l.Str("wire", "lv"),
                    State = l.Str("state") == "fault" ? LineState.Fault : LineState.Ok,
                    Fixed = true,
                };
                string sw = l.Str("switch");
                line.Switch = sw == "closed" ? SwitchState.Closed : sw == "open" ? SwitchState.Open : SwitchState.None;
                if (!ids.Contains(line.A) || !ids.Contains(line.B)) throw new FormatException(def.Id + ": 선로 " + line.Id + " 의 끝점이 없습니다.");
                if (!catalog.Wires.ContainsKey(line.Wire)) throw new FormatException(def.Id + ": 알 수 없는 전선 " + line.Wire);
                def.Lines.Add(line);
            }

            Dictionary<string, object> stars = o.Obj("stars");
            if (stars != null)
            {
                def.Saving = ReadGoal(stars.Obj("saving"));
                foreach (object g in stars.Arr("bonus")) def.Bonus.Add(ReadGoal((Dictionary<string, object>)g));
            }

            foreach (object s in o.Arr("solutions"))
            {
                var ops = new List<Dictionary<string, object>>();
                foreach (object op in (List<object>)s) ops.Add((Dictionary<string, object>)op);
                def.Solutions.Add(ops);
            }
            return def;
        }

        static StarGoal ReadGoal(Dictionary<string, object> g)
        {
            if (g == null) return null;
            return new StarGoal { Type = g.Str("type"), Max = g.Num("max") };
        }
    }
}
