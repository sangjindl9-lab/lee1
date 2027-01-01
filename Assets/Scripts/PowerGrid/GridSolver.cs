using System;
using System.Collections.Generic;

namespace Blackout.PowerGrid
{
    public enum LoadStatus
    {
        Powered,
        Disconnected,   // 전원까지 이어진 길이 없다(미연결·단선)
        Fault,          // 고장 선로가 붙어 있어 보호장치가 그 구간을 끊었다
        Shortage,       // 이어져 있지만 전원 용량이 모자란다
        Overload,       // 이어져 있고 전원도 남지만 전선·변압기 용량이 막는다
    }

    /// <summary>전력 공급 테스트 결과.</summary>
    public sealed class GridReport
    {
        public readonly Dictionary<string, LoadStatus> Loads = new Dictionary<string, LoadStatus>();
        public readonly Dictionary<string, double> LineFlow = new Dictionary<string, double>();   // kW
        public readonly Dictionary<string, double> LineUtil = new Dictionary<string, double>();   // 0~1
        public readonly Dictionary<string, double> NodeFlow = new Dictionary<string, double>();   // 변압기 통과량·전원 출력
        public readonly List<string> Bottlenecks = new List<string>();        // 공급을 막는 선로·변압기 id
        public readonly List<string> ExhaustedSources = new List<string>();   // 용량을 다 쓴 전원 id
        public readonly List<string> TrippedLines = new List<string>();       // 살아 있는 고장 선로
        public readonly HashSet<string> LiveLines = new HashSet<string>();    // 전기가 들어온 선로
        public readonly Dictionary<string, double> EnergizeDistance = new Dictionary<string, double>(); // 전원에서 설비까지 선로 길이(m)
        public double TotalDemand, Served, TotalCapacity, MaxUtil;
        public int LoadCount, PoweredCount;
        public bool AllRequiredPowered, AllPowered;

        public LoadStatus StatusOf(string loadId)
        {
            LoadStatus s;
            return Loads.TryGetValue(loadId, out s) ? s : LoadStatus.Disconnected;
        }
    }

    /// <summary>
    /// 단순화한 전력 공급 계산. 설비를 꼭짓점, 선로·변압기를 용량 있는 간선으로 보고
    /// 우선순위가 높은 부하부터 수요 전체를 보낼 수 있는지 최대 유량으로 판정한다.
    /// 부하는 전부 받거나 전혀 못 받는다(부분 공급 없음).
    /// </summary>
    public static class GridSolver
    {
        const double Eps = 1e-6;

        sealed class Net
        {
            public int V;
            public readonly List<int> To = new List<int>();
            public readonly List<double> Cap = new List<double>();
            public readonly List<double> Base = new List<double>();
            public readonly List<string> Owner = new List<string>();
            public readonly List<bool> Undirected = new List<bool>();
            public List<int>[] Adj;

            public int Add(int u, int v, double cap, bool undirected, string owner)
            {
                int e = To.Count;
                To.Add(v); Cap.Add(cap); Base.Add(cap); Owner.Add(owner); Undirected.Add(undirected);
                To.Add(u); Cap.Add(undirected ? cap : 0); Base.Add(undirected ? cap : 0); Owner.Add(owner); Undirected.Add(undirected);
                Adj[u].Add(e);
                Adj[v].Add(e + 1);
                return e;
            }

            /// <summary>s에서 t로 limit까지 밀어 넣고 실제로 보낸 양을 돌려준다.</summary>
            public double Push(int s, int t, double limit)
            {
                double pushed = 0;
                var prev = new int[V];
                var queue = new Queue<int>();
                while (pushed < limit - Eps)
                {
                    for (int i = 0; i < V; i++) prev[i] = -1;
                    prev[s] = -2;
                    queue.Clear();
                    queue.Enqueue(s);
                    while (queue.Count > 0 && prev[t] == -1)
                    {
                        int u = queue.Dequeue();
                        if (u == t) break;
                        foreach (int e in Adj[u])
                        {
                            int v = To[e];
                            if (prev[v] != -1 || Cap[e] <= Eps) continue;
                            prev[v] = e;
                            queue.Enqueue(v);
                        }
                    }
                    if (prev[t] == -1) break;
                    double f = limit - pushed;
                    for (int v = t; v != s; v = To[prev[v] ^ 1]) f = Math.Min(f, Cap[prev[v]]);
                    for (int v = t; v != s; v = To[prev[v] ^ 1])
                    {
                        Cap[prev[v]] -= f;
                        Cap[prev[v] ^ 1] += f;
                    }
                    pushed += f;
                }
                return pushed;
            }

            public bool[] Reach(int s)
            {
                var seen = new bool[V];
                var queue = new Queue<int>();
                seen[s] = true;
                queue.Enqueue(s);
                while (queue.Count > 0)
                {
                    int u = queue.Dequeue();
                    foreach (int e in Adj[u])
                    {
                        int v = To[e];
                        if (seen[v] || Cap[e] <= Eps) continue;
                        seen[v] = true;
                        queue.Enqueue(v);
                    }
                }
                return seen;
            }
        }

        static int Find(int[] parent, int x)
        {
            while (parent[x] != x) { parent[x] = parent[parent[x]]; x = parent[x]; }
            return x;
        }

        static bool Active(GridNode n) { return n.Kind != NodeKind.Slot; }

        /// <summary>고장 선로까지 멀쩡하다고 쳤을 때 어떤 전원에서든 target 에 닿는가.</summary>
        static bool ReachableIgnoringFaults(IList<GridNode> nodes, IList<GridLine> lines, GridCatalog catalog, Dictionary<string, int> index, int target)
        {
            int n = nodes.Count;
            var seen = new bool[2 * n];
            var queue = new Queue<int>();
            for (int i = 0; i < n; i++)
                if (nodes[i].Kind == NodeKind.Source) { int s = 2 * i + (int)nodes[i].Level; seen[s] = true; queue.Enqueue(s); }
            while (queue.Count > 0)
            {
                int u = queue.Dequeue();
                if (u == target) return true;
                int node = u / 2, level = u % 2;
                if (level == 0 && nodes[node].Kind == NodeKind.Transformer && !seen[u + 1]) { seen[u + 1] = true; queue.Enqueue(u + 1); }
                foreach (GridLine l in lines)
                {
                    if (!l.InService || (int)catalog.Wires[l.Wire].Level != level) continue;
                    int a = index[l.A], b = index[l.B];
                    int other = a == node ? b : b == node ? a : -1;
                    if (other < 0) continue;
                    int w = 2 * other + level;
                    if (!seen[w]) { seen[w] = true; queue.Enqueue(w); }
                }
            }
            return false;
        }

        public static GridReport Solve(IList<GridNode> nodes, IList<GridLine> lines, GridCatalog catalog)
        {
            var report = new GridReport();
            int n = nodes.Count;
            var index = new Dictionary<string, int>();
            for (int i = 0; i < n; i++) index[nodes[i].Id] = i;
            int S = 2 * n, T = 2 * n + 1;

            // 1) 같은 전압의 선로로 이어진 구간을 묶고, 고장 선로가 살아 있는 구간은 보호장치가 끊은 것으로 본다.
            var parent = new int[2 * n];
            for (int i = 0; i < parent.Length; i++) parent[i] = i;
            foreach (GridLine l in lines)
            {
                if (!l.InService) continue;
                int lv = (int)catalog.Wires[l.Wire].Level;
                parent[Find(parent, 2 * index[l.A] + lv)] = Find(parent, 2 * index[l.B] + lv);
            }
            var zoneFault = new bool[2 * n];
            foreach (GridLine l in lines)
            {
                if (!l.InService || l.State != LineState.Fault) continue;
                zoneFault[Find(parent, 2 * index[l.A] + (int)catalog.Wires[l.Wire].Level)] = true;
                report.TrippedLines.Add(l.Id);
            }
            var dead = new bool[2 * n];
            for (int v = 0; v < 2 * n; v++) dead[v] = zoneFault[Find(parent, v)];

            // 2) 유량 그래프
            var net = new Net { V = 2 * n + 2 };
            net.Adj = new List<int>[net.V];
            for (int i = 0; i < net.V; i++) net.Adj[i] = new List<int>();
            var structure = new List<int>[2 * n];       // 용량을 무시한 연결 관계(전원 → 부하 방향)
            var structureBack = new List<int>[2 * n];
            var structureLen = new List<double>[2 * n];
            for (int i = 0; i < 2 * n; i++) { structure[i] = new List<int>(); structureBack[i] = new List<int>(); structureLen[i] = new List<double>(); }

            var lineEdge = new Dictionary<string, int>();
            foreach (GridLine l in lines)
            {
                if (!l.InService || l.State == LineState.Fault) continue;
                WireType wire = catalog.Wires[l.Wire];
                int a = 2 * index[l.A] + (int)wire.Level, b = 2 * index[l.B] + (int)wire.Level;
                if (dead[a] || dead[b]) continue;
                lineEdge[l.Id] = net.Add(a, b, wire.Capacity, true, l.Id);
                structure[a].Add(b); structureLen[a].Add(l.Length); structureBack[b].Add(a);
                structure[b].Add(a); structureLen[b].Add(l.Length); structureBack[a].Add(b);
            }

            var nodeEdge = new Dictionary<string, int>();
            var loadEdge = new Dictionary<string, int>();
            var sourceVertices = new List<int>();
            for (int i = 0; i < n; i++)
            {
                GridNode node = nodes[i];
                if (!Active(node)) continue;
                int mv = 2 * i, lv = 2 * i + 1;
                if (node.Kind == NodeKind.Transformer)
                {
                    if (dead[mv] || dead[lv]) continue;
                    nodeEdge[node.Id] = net.Add(mv, lv, node.Capacity, false, node.Id);
                    structure[mv].Add(lv); structureLen[mv].Add(0); structureBack[lv].Add(mv);
                }
                else if (node.Kind == NodeKind.Source)
                {
                    int v = 2 * i + (int)node.Level;
                    report.TotalCapacity += node.Capacity;
                    if (dead[v]) continue;
                    nodeEdge[node.Id] = net.Add(S, v, node.Capacity, false, node.Id);
                    sourceVertices.Add(v);
                }
                else if (node.Kind == NodeKind.Load)
                {
                    int v = 2 * i + (int)node.Level;
                    loadEdge[node.Id] = net.Add(v, T, 0, false, null);
                }
            }

            // 3) 우선순위 순서로 부하를 하나씩 넣어 본다.
            var order = new List<int>();
            for (int i = 0; i < n; i++) if (nodes[i].Kind == NodeKind.Load) order.Add(i);
            order.Sort((x, y) =>
            {
                if (nodes[x].Required != nodes[y].Required) return nodes[x].Required ? -1 : 1;
                if (nodes[x].Priority != nodes[y].Priority) return nodes[y].Priority.CompareTo(nodes[x].Priority);
                return x.CompareTo(y);
            });

            var pending = new List<int>();
            foreach (int i in order)
            {
                GridNode load = nodes[i];
                report.LoadCount++;
                report.TotalDemand += load.Demand;
                int v = 2 * i + (int)load.Level;
                if (dead[v]) { report.Loads[load.Id] = LoadStatus.Fault; continue; }
                int e = loadEdge[load.Id];
                double[] snapshot = net.Cap.ToArray();
                net.Cap[e] = load.Demand;
                double pushed = net.Push(S, T, load.Demand);
                if (pushed >= load.Demand - Eps)
                {
                    report.Loads[load.Id] = LoadStatus.Powered;
                    report.PoweredCount++;
                    report.Served += load.Demand;
                }
                else
                {
                    for (int k = 0; k < snapshot.Length; k++) net.Cap[k] = snapshot[k];
                    pending.Add(i);
                }
            }

            // 4) 전원에서 닿는 범위(용량 무시)와 거리
            var dist = new double[2 * n];
            for (int i = 0; i < dist.Length; i++) dist[i] = double.PositiveInfinity;
            var open = new List<int>();
            foreach (int s in sourceVertices) { dist[s] = 0; open.Add(s); }
            while (open.Count > 0)
            {
                int best = 0;
                for (int k = 1; k < open.Count; k++) if (dist[open[k]] < dist[open[best]]) best = k;
                int u = open[best];
                open.RemoveAt(best);
                for (int k = 0; k < structure[u].Count; k++)
                {
                    int v = structure[u][k];
                    double d = dist[u] + structureLen[u][k];
                    if (d + Eps < dist[v])
                    {
                        dist[v] = d;
                        if (!open.Contains(v)) open.Add(v);
                    }
                }
            }
            for (int i = 0; i < n; i++)
            {
                if (!Active(nodes[i])) continue;
                double d = Math.Min(dist[2 * i], dist[2 * i + 1]);
                if (nodes[i].Kind == NodeKind.Load || nodes[i].Kind == NodeKind.Source) d = dist[2 * i + (int)nodes[i].Level];
                if (!double.IsInfinity(d)) report.EnergizeDistance[nodes[i].Id] = d;
            }
            foreach (GridLine l in lines)
            {
                if (!lineEdge.ContainsKey(l.Id)) continue;
                int lv = (int)catalog.Wires[l.Wire].Level;
                if (!double.IsInfinity(dist[2 * index[l.A] + lv]) && !double.IsInfinity(dist[2 * index[l.B] + lv])) report.LiveLines.Add(l.Id);
            }

            // 5) 공급하지 못한 부하의 원인을 가린다.
            var bottleneckSet = new HashSet<string>();
            var exhaustedSet = new HashSet<string>();
            foreach (int i in pending)
            {
                GridNode load = nodes[i];
                int v = 2 * i + (int)load.Level;
                if (double.IsInfinity(dist[v]))
                {
                    // 길은 있는데 중간 구간이 고장으로 끊겼다면 '고장', 길 자체가 없으면 '미연결'
                    report.Loads[load.Id] = ReachableIgnoringFaults(nodes, lines, catalog, index, v) ? LoadStatus.Fault : LoadStatus.Disconnected;
                    continue;
                }

                // 이 부하로 이어지는 전원들의 남은 용량
                double spare = 0;
                var seen = new bool[2 * n];
                var stack = new Stack<int>();
                seen[v] = true;
                stack.Push(v);
                var feeders = new List<int>();
                while (stack.Count > 0)
                {
                    int u = stack.Pop();
                    foreach (int w in structureBack[u]) if (!seen[w]) { seen[w] = true; stack.Push(w); }
                }
                for (int k = 0; k < n; k++)
                {
                    if (nodes[k].Kind != NodeKind.Source || !nodeEdge.ContainsKey(nodes[k].Id)) continue;
                    if (!seen[2 * k + (int)nodes[k].Level]) continue;
                    feeders.Add(k);
                    spare += net.Cap[nodeEdge[nodes[k].Id]];
                }
                bool shortage = spare < load.Demand - Eps;
                report.Loads[load.Id] = shortage ? LoadStatus.Shortage : LoadStatus.Overload;

                // 병목: 이 부하에 보낼 수 있는 만큼 보낸 뒤 포화된 절단면의 선로·변압기
                double[] snapshot = net.Cap.ToArray();
                int e = loadEdge[load.Id];
                net.Cap[e] = load.Demand;
                net.Push(S, T, load.Demand);
                bool[] reach = net.Reach(S);
                for (int k = 0; k < net.To.Count; k++)
                {
                    int from = net.To[k ^ 1], to = net.To[k];
                    if (!reach[from] || reach[to] || net.Owner[k] == null || net.Base[k] <= Eps) continue;
                    if (from == S) exhaustedSet.Add(net.Owner[k]);
                    else bottleneckSet.Add(net.Owner[k]);
                }
                for (int k = 0; k < snapshot.Length; k++) net.Cap[k] = snapshot[k];
            }
            report.Bottlenecks.AddRange(bottleneckSet);
            report.Bottlenecks.Sort(string.CompareOrdinal);
            report.ExhaustedSources.AddRange(exhaustedSet);
            report.ExhaustedSources.Sort(string.CompareOrdinal);

            // 6) 선로·설비별 통과 전력
            foreach (KeyValuePair<string, int> kv in lineEdge)
            {
                double cap = net.Base[kv.Value];
                double flow = Math.Abs(cap - net.Cap[kv.Value]);
                if (flow < Eps) flow = 0;
                report.LineFlow[kv.Key] = flow;
                double util = cap > Eps ? flow / cap : 0;
                report.LineUtil[kv.Key] = util;
                if (util > report.MaxUtil) report.MaxUtil = util;
            }
            foreach (KeyValuePair<string, int> kv in nodeEdge)
            {
                double flow = net.Cap[kv.Value ^ 1];
                report.NodeFlow[kv.Key] = flow < Eps ? 0 : flow;
                // 변압기 부하율도 최대 이용률에 넣는다(전원은 제외)
                if (net.To[kv.Value ^ 1] != S && net.Base[kv.Value] > Eps)
                    report.MaxUtil = Math.Max(report.MaxUtil, flow / net.Base[kv.Value]);
            }

            report.AllPowered = report.PoweredCount == report.LoadCount;
            report.AllRequiredPowered = true;
            foreach (GridNode node in nodes)
                if (node.Kind == NodeKind.Load && node.Required && report.StatusOf(node.Id) != LoadStatus.Powered) report.AllRequiredPowered = false;
            return report;
        }
    }
}
