using UnityEngine;

namespace Blackout.City
{
    /// <summary>비·눈 입자와 하늘. 입자는 카메라가 보는 곳 위에서 떨어진다.</summary>
    public sealed class Weather : MonoBehaviour
    {
        public string Current { get; private set; }
        ParticleSystem rain, snow;
        /// <summary>카메라가 보고 있는 땅 위의 점. 입자는 이 위에서 떨어진다.</summary>
        public Vector3 Focus;
        MeshRenderer sky;
        MaterialPropertyBlock skyBlock;

        public static Weather Create(Camera cam)
        {
            var go = new GameObject("Weather");
            var w = go.AddComponent<Weather>();
            w.rain = w.Make("Rain", 1f, new Color(0.72f, 0.84f, 1f, 0.55f), 900f, 1.1f, 0.05f, 2.6f, -70f);
            w.snow = w.Make("Snow", 0f, new Color(1f, 1f, 1f, 0.9f), 380f, 7f, 0.55f, 0.55f, -9f);
            w.BuildSky(cam);
            w.Set("none");
            return w;
        }

        ParticleSystem Make(string label, float shape, Color tint, float rate, float life, float size, float stretch, float fall)
        {
            var go = new GameObject(label);
            go.transform.SetParent(transform, false);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            ParticleSystem.MainModule main = ps.main;
            main.loop = true; main.playOnAwake = false;
            main.startLifetime = life; main.startSpeed = 0f; main.startSize = size;
            main.maxParticles = 4000; main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.startColor = Color.white;
            ParticleSystem.EmissionModule emission = ps.emission;
            emission.rateOverTime = rate;
            ParticleSystem.ShapeModule box = ps.shape;
            box.shapeType = ParticleSystemShapeType.Box;
            box.scale = new Vector3(260f, 1f, 260f);
            ParticleSystem.VelocityOverLifetimeModule vel = ps.velocityOverLifetime;
            vel.enabled = true; vel.space = ParticleSystemSimulationSpace.World;
            vel.x = new ParticleSystem.MinMaxCurve(shape > 0.5f ? -14f : -2f, shape > 0.5f ? -10f : 2f);
            vel.y = new ParticleSystem.MinMaxCurve(fall * 1.1f, fall * 0.9f);
            vel.z = new ParticleSystem.MinMaxCurve(-1.5f, 1.5f);
            var renderer = go.GetComponent<ParticleSystemRenderer>();
            Material template = Resources.Load<Material>("Materials/BO_Particle");
            if (template != null)
            {
                var mat = new Material(template);
                mat.SetColor("_Tint", tint); mat.SetFloat("_Shape", shape);
                renderer.sharedMaterial = mat;
            }
            renderer.renderMode = shape > 0.5f ? ParticleSystemRenderMode.Stretch : ParticleSystemRenderMode.Billboard;
            renderer.velocityScale = shape > 0.5f ? 0.035f : 0f;
            renderer.lengthScale = stretch;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            return ps;
        }

        void BuildSky(Camera cam)
        {
            Material template = Resources.Load<Material>("Materials/BO_Sky");
            if (template == null) return;
            var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            Destroy(go.GetComponent<Collider>());
            go.name = "Sky";
            go.transform.SetParent(cam.transform, false);
            go.transform.localScale = Vector3.one * 2000f;
            sky = go.GetComponent<MeshRenderer>();
            sky.sharedMaterial = template;
            sky.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            sky.receiveShadows = false;
            skyBlock = new MaterialPropertyBlock();
        }

        /// <summary>하늘 색을 시간대에 맞춘다(night 0 = 낮, 1 = 밤). 날씨가 나쁘면 흐리게.</summary>
        public void SetSky(float night, Color fog)
        {
            if (sky == null) return;
            bool bad = Current == "rain" || Current == "snow";
            Color zenith = Color.Lerp(new Color(0.20f, 0.42f, 0.78f), new Color(0.004f, 0.012f, 0.04f), night);
            if (bad) zenith = Color.Lerp(zenith, fog, 0.7f);
            skyBlock.SetColor("_Horizon", fog);
            skyBlock.SetColor("_Zenith", zenith);
            skyBlock.SetFloat("_Stars", bad ? 0f : Mathf.Clamp01((night - 0.5f) * 2.5f) * 1.4f);
            sky.SetPropertyBlock(skyBlock);
        }

        /// <summary>날씨를 바꾼다: "rain", "snow", 그 밖에는 맑음.</summary>
        public void Set(string kind)
        {
            Current = kind == "rain" || kind == "snow" ? kind : "none";
            Toggle(rain, Current == "rain");
            Toggle(snow, Current == "snow");
        }

        static void Toggle(ParticleSystem ps, bool on)
        {
            if (on && !ps.isPlaying) { ps.Play(true); ps.Simulate(3f, true, false); ps.Play(true); }
            if (!on && ps.isPlaying) ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        }

        void LateUpdate()
        {
            Vector3 p = Focus;
            if (sky != null) sky.transform.rotation = Quaternion.identity;
            rain.transform.position = new Vector3(p.x + 40f, 75f, p.z);
            snow.transform.position = new Vector3(p.x, 60f, p.z);
        }
    }
}
