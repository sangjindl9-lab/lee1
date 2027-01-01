using System.Collections.Generic;
using Blackout.Construction;
using UnityEngine;

namespace Blackout.City
{
    /// <summary>도시 데이터로 3D 도시를 조립한다: 바닥, 건물, 가로 시설물, 간선 전주, 차량·보행자·열차.</summary>
    public sealed class CityView : MonoBehaviour
    {
        public PowerMap Power { get; private set; }
        public readonly Dictionary<string, BoModel> Buildings = new Dictionary<string, BoModel>();
        public Rect Bounds { get; private set; }
        public Vector3 SubstationExit { get; private set; }

        sealed class Mover { public Transform T; public Vector3 A, B; public float Pos, Speed, Length, Bob; public bool PingPong; }
        readonly List<Mover> movers = new List<Mover>();
        readonly List<Transform> rotors = new List<Transform>();
        static readonly Color Cyan = new Color(0.157f, 0.843f, 1f);
        static readonly Color WireDark = new Color(0.05f, 0.055f, 0.065f);

        public static CityView Create(Dictionary<string, object> city)
        {
            var go = new GameObject("City");
            var view = go.AddComponent<CityView>();
            view.Build(city);
            return view;
        }

        void Build(Dictionary<string, object> city)
        {
            List<object> b = city.Arr("bounds");
            Bounds = Rect.MinMaxRect((float)(double)b[0], (float)(double)b[1], (float)(double)b[2], (float)(double)b[3]);
            Power = new PowerMap(Bounds.xMin - 40f, Bounds.yMin - 40f, Bounds.xMax + 40f, Bounds.yMax + 40f);
            foreach (object d in city.Arr("districts"))
            {
                var district = (Dictionary<string, object>)d;
                List<object> r = district.Arr("rect");
                Power.AddDistrict(district.Str("id"), (float)(double)r[0], (float)(double)r[1], (float)(double)r[2], (float)(double)r[3]);
            }
            Power.Set("grid", 1f);       // 변전소와 발전 설비는 늘 살아 있다

            BoModel ground = ModelLibrary.Spawn(city.Str("ground", "wonju_ground"), Vector3.zero, 0f, transform);
            if (ground != null) foreach (MeshRenderer r in ground.GetComponentsInChildren<MeshRenderer>()) r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            var warm = new Color(1f, 0.78f, 0.48f);
            foreach (object item in city.Arr("instances"))
            {
                var inst = (Dictionary<string, object>)item;
                string modelName = inst.Str("model");
                var pos = new Vector3((float)inst.Num("x"), 0f, (float)inst.Num("z"));
                BoModel model = ModelLibrary.Spawn(modelName, pos, (float)inst.Num("rot"), transform);
                if (model == null) continue;
                Buildings[inst.Str("id")] = model;
                if (modelName == "street_lamp")
                    ModelLibrary.GlowQuad(model.Anchor("glow") + Vector3.up * 0.22f, 15f, warm, 0.55f, true, false, model.transform);
                if (modelName == "wind") { Transform rotor = model.Part("rotor"); if (rotor != null) rotors.Add(rotor); }
                if (modelName == "substation") SubstationExit = model.Anchor("feeder1", 11f);
            }
            BuildFeeder();
            BuildTraffic(city);
        }

        /// <summary>변전소에서 큰길을 따라 이어지는 간선(장식). 정전 구역 앞까지는 전기가 흐른다.</summary>
        void BuildFeeder()
        {
            var poles = new List<BoModel>();
            for (float x = 226f; x >= -250f; x -= 42f)
            {
                if (Mathf.Abs(x + 150f) < 9f || Mathf.Abs(x + 30f) < 9f || Mathf.Abs(x - 90f) < 9f || Mathf.Abs(x - 200f) < 9f) x -= 8f;
                poles.Add(ModelLibrary.Spawn("pole", new Vector3(x, 0f, 9.4f), 90f, transform));
            }
            BoModel sub;
            Vector3[] start = null;
            if (Buildings.TryGetValue("substation", out sub))
                start = new[] { sub.Anchor("feeder1", 11f) + new Vector3(0f, 0f, -0.95f), sub.Anchor("feeder1", 11f), sub.Anchor("feeder1", 11f) + new Vector3(0f, 0f, 0.95f) };
            Vector3[] prev = start;
            foreach (BoModel pole in poles)
            {
                if (pole == null) continue;
                var tops = new[] { pole.Anchor("mv0", 12f), pole.Anchor("mv1", 12f), pole.Anchor("mv2", 12f) };
                if (prev != null)
                {
                    MeshRenderer r = WireBuilder.Create("FeederWire", prev, tops, 1.1f, 0.035f, ModelLibrary.Wire, transform);
                    WireBuilder.SetFlow(r, 1f, Cyan, WireDark);
                }
                prev = tops;
            }
        }

        void BuildTraffic(Dictionary<string, object> city)
        {
            string[] cars = { "car_white", "car_black", "car_blue", "car_red", "car_gray", "taxi", "van_white", "bus" };
            string[] people = { "person_a", "person_b", "person_c", "worker" };
            var rng = new System.Random(11);
            foreach (object item in city.Arr("roads"))
            {
                var road = (Dictionary<string, object>)item;
                List<object> a = road.Arr("a"), b = road.Arr("b");
                var pa = new Vector3((float)(double)a[0], 0.03f, (float)(double)a[1]);
                var pb = new Vector3((float)(double)b[0], 0.03f, (float)(double)b[1]);
                float width = (float)road.Num("width", 10);
                Vector3 dir = (pb - pa).normalized;
                Vector3 side = Vector3.Cross(Vector3.up, dir);
                float length = Vector3.Distance(pa, pb);
                int count = road.Str("name") == "avenue" ? 6 : 2;
                for (int i = 0; i < count; i++)
                {
                    bool forward = i % 2 == 0;
                    Vector3 offset = side * (forward ? -1f : 1f) * (width * 0.25f);
                    string name = cars[rng.Next(cars.Length)];
                    BoModel car = ModelLibrary.Spawn(name, pa, 0f, transform);
                    if (car == null) continue;
                    movers.Add(new Mover { T = car.transform, A = (forward ? pa : pb) + offset, B = (forward ? pb : pa) + offset, Length = length, Pos = (float)rng.NextDouble() * length, Speed = 7f + (float)rng.NextDouble() * 5f });
                }
                for (int i = 0; i < 2; i++)                       // 인도를 걷는 사람
                {
                    Vector3 offset = side * (i == 0 ? -1f : 1f) * (width * 0.5f + 1.3f) + Vector3.up * 0.12f;
                    BoModel person = ModelLibrary.Spawn(people[rng.Next(people.Length)], pa, 0f, transform);
                    if (person == null) continue;
                    movers.Add(new Mover { T = person.transform, A = pa + offset, B = pb + offset, Length = length, Pos = (float)rng.NextDouble() * length, Speed = 1.1f + (float)rng.NextDouble() * 0.5f, Bob = 0.05f, PingPong = true });
                }
            }
            Dictionary<string, object> rail = city.Obj("rail");
            if (rail != null)
            {
                float z = (float)(double)rail.Arr("z")[0], x0 = (float)rail.Num("x0") - 80f, x1 = (float)rail.Num("x1") + 80f;
                for (int i = 0; i < 4; i++)
                {
                    BoModel carriage = ModelLibrary.Spawn(i == 0 ? "train_loco" : "train_car", Vector3.zero, 0f, transform);
                    if (carriage == null) continue;
                    movers.Add(new Mover { T = carriage.transform, A = new Vector3(x1, 0.42f, z), B = new Vector3(x0, 0.42f, z), Length = x1 - x0, Pos = -i * 20.6f, Speed = 16f });
                }
            }
        }

        void Update()
        {
            float dt = Time.deltaTime;
            foreach (Mover m in movers)
            {
                m.Pos += m.Speed * dt;
                if (m.Pos > m.Length)
                {
                    if (m.PingPong) { Vector3 t = m.A; m.A = m.B; m.B = t; m.Pos = 0f; }
                    else m.Pos -= m.Length + 40f;
                }
                float k = Mathf.Clamp01(m.Pos / m.Length);
                Vector3 p = Vector3.Lerp(m.A, m.B, k);
                if (m.Bob > 0f) p.y += Mathf.Abs(Mathf.Sin(Time.time * 7f + m.Length)) * m.Bob;
                m.T.position = p;
                Vector3 dir = m.B - m.A;
                // 차량 모델은 앞이 -z 를 본다
                if (dir.sqrMagnitude > 0.01f) m.T.rotation = Quaternion.LookRotation(-dir.normalized, Vector3.up);
                m.T.gameObject.SetActive(m.Pos >= 0f);
            }
            foreach (Transform rotor in rotors) rotor.Rotate(0f, 0f, 40f * dt, Space.Self);
        }
    }
}
