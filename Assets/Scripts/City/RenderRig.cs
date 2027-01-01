using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Blackout.City
{
    /// <summary>카메라·주광·후처리를 한곳에서 만든다. 시간대(낮~밤)에 따라 분위기를 바꾸는 창구다.</summary>
    public sealed class RenderRig : MonoBehaviour
    {
        public Camera Cam { get; private set; }
        public Light Sun { get; private set; }
        public Bloom Bloom { get; private set; }
        public ColorAdjustments Grade { get; private set; }
        public Vignette Vignette { get; private set; }
        public float Night { get; private set; }
        /// <summary>궂은 날씨 정도(0 맑음 ~ 1 폭풍). 해가 약해지고 안개가 가까워진다.</summary>
        public float Storm;

        public static RenderRig Create()
        {
            var go = new GameObject("RenderRig");
            var rig = go.AddComponent<RenderRig>();
            rig.Build();
            return rig;
        }

        void Build()
        {
            var camGo = new GameObject("MainCamera");
            camGo.tag = "MainCamera";
            camGo.transform.SetParent(transform, false);
            Cam = camGo.AddComponent<Camera>();
            Cam.clearFlags = CameraClearFlags.SolidColor;
            Cam.fieldOfView = 24f;
            Cam.allowHDR = true;
            camGo.AddComponent<AudioListener>();
            UniversalAdditionalCameraData data = Cam.GetUniversalAdditionalCameraData();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
            data.renderShadows = true;

            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.shadows = LightShadows.Soft;
            Sun.shadowStrength = 0.8f;

            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;

            var volGo = new GameObject("PostFx");
            volGo.transform.SetParent(transform, false);
            var volume = volGo.AddComponent<Volume>();
            volume.isGlobal = true;
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            volume.profile = profile;

            Bloom = profile.Add<Bloom>(true);
            Bloom.threshold.Override(1.0f);
            Bloom.intensity.Override(0.9f);
            Bloom.scatter.Override(0.68f);

            var tone = profile.Add<Tonemapping>(true);
            tone.mode.Override(TonemappingMode.ACES);

            Grade = profile.Add<ColorAdjustments>(true);
            Grade.contrast.Override(10f);
            Grade.saturation.Override(8f);

            Vignette = profile.Add<Vignette>(true);
            Vignette.intensity.Override(0.26f);
            Vignette.smoothness.Override(0.5f);
            SetTime(1f);
        }

        /// <summary>night 0 = 한낮, 1 = 밤. 해의 방향·색, 하늘빛, 안개, 노출을 함께 바꾼다.</summary>
        public void SetTime(float night)
        {
            Night = Mathf.Clamp01(night);
            float n = Night;
            Sun.transform.rotation = Quaternion.Euler(Mathf.Lerp(52f, 38f, n), Mathf.Lerp(-40f, 145f, n), 0f);
            Sun.color = Color.Lerp(new Color(1f, 0.95f, 0.86f), new Color(0.52f, 0.66f, 1f), n);
            Sun.intensity = Mathf.Lerp(1.35f, 1.05f, n) * Mathf.Lerp(1f, 0.55f, Storm);
            RenderSettings.ambientSkyColor = Color.Lerp(new Color(0.62f, 0.72f, 0.86f), new Color(0.22f, 0.30f, 0.48f), n);
            RenderSettings.ambientEquatorColor = Color.Lerp(new Color(0.48f, 0.50f, 0.52f), new Color(0.15f, 0.20f, 0.32f), n);
            RenderSettings.ambientGroundColor = Color.Lerp(new Color(0.30f, 0.29f, 0.27f), new Color(0.07f, 0.09f, 0.14f), n);
            Color sky = Color.Lerp(new Color(0.56f, 0.72f, 0.90f), new Color(0.03f, 0.06f, 0.11f), n);
            sky = Color.Lerp(sky, Color.Lerp(new Color(0.46f, 0.50f, 0.55f), new Color(0.05f, 0.07f, 0.10f), n), Storm);
            Cam.backgroundColor = sky;
            RenderSettings.fogColor = sky;
            RenderSettings.fogStartDistance = Mathf.Lerp(Mathf.Lerp(500f, 380f, n), 140f, Storm);
            RenderSettings.fogEndDistance = Mathf.Lerp(Mathf.Lerp(2400f, 1500f, n), 820f, Storm);
            Grade.postExposure.Override(Mathf.Lerp(0f, 0.75f, n));
            Shader.SetGlobalFloat("_BO_Night", Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.35f, 0.75f, n)));
        }

        /// <summary>그래픽 품질. auto 는 기기 성능을 보고 고른다.</summary>
        public void SetQuality(string level)
        {
            if (level == "auto")
            {
                int mem = SystemInfo.systemMemorySize, cores = SystemInfo.processorCount;
                level = mem < 3500 || cores < 6 ? "low" : mem < 6500 ? "medium" : "high";
                if (!Application.isMobilePlatform) level = "high";
            }
            UniversalRenderPipelineAsset urp = UniversalRenderPipeline.asset;
            if (urp == null) return;
            switch (level)
            {
                case "low": urp.renderScale = 0.7f; urp.shadowDistance = 0f; urp.msaaSampleCount = 1; Bloom.highQualityFiltering.Override(false); QualitySettings.lodBias = 0.7f; break;
                case "medium": urp.renderScale = 0.85f; urp.shadowDistance = 260f; urp.msaaSampleCount = 1; Bloom.highQualityFiltering.Override(false); QualitySettings.lodBias = 1f; break;
                case "ultra": urp.renderScale = 1f; urp.shadowDistance = 900f; urp.msaaSampleCount = 4; Bloom.highQualityFiltering.Override(true); QualitySettings.lodBias = 2.2f; break;
                default: urp.renderScale = 1f; urp.shadowDistance = 520f; urp.msaaSampleCount = 2; Bloom.highQualityFiltering.Override(true); QualitySettings.lodBias = 1.5f; break;
            }
        }
    }
}
