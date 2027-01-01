using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Blackout.City
{
    /// <summary>카메라·주광·후처리를 한곳에서 만든다. 시간대와 정전 상태에 따라 분위기를 바꾸는 창구다.</summary>
    public sealed class RenderRig : MonoBehaviour
    {
        public Camera Cam { get; private set; }
        public Light Sun { get; private set; }
        public Bloom Bloom { get; private set; }
        public ColorAdjustments Grade { get; private set; }
        public Vignette Vignette { get; private set; }
        public DepthOfField Dof { get; private set; }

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
            Cam.backgroundColor = new Color(0.031f, 0.078f, 0.129f);
            Cam.fieldOfView = 24f;
            Cam.nearClipPlane = 1f;
            Cam.farClipPlane = 900f;
            Cam.allowHDR = true;
            camGo.AddComponent<AudioListener>();
            UniversalAdditionalCameraData data = Cam.GetUniversalAdditionalCameraData();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
            data.renderShadows = true;

            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            sunGo.transform.rotation = Quaternion.Euler(42f, -35f, 0f);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.shadows = LightShadows.Soft;
            Sun.shadowStrength = 0.85f;
            Sun.color = new Color(0.62f, 0.72f, 1f);
            Sun.intensity = 0.55f;

            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.10f, 0.14f, 0.22f);
            RenderSettings.ambientEquatorColor = new Color(0.07f, 0.09f, 0.14f);
            RenderSettings.ambientGroundColor = new Color(0.03f, 0.04f, 0.06f);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = Cam.backgroundColor;
            RenderSettings.fogStartDistance = 160f;
            RenderSettings.fogEndDistance = 520f;

            var volGo = new GameObject("PostFx");
            volGo.transform.SetParent(transform, false);
            var volume = volGo.AddComponent<Volume>();
            volume.isGlobal = true;
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            volume.profile = profile;

            Bloom = profile.Add<Bloom>(true);
            Bloom.threshold.Override(0.95f);
            Bloom.intensity.Override(1.1f);
            Bloom.scatter.Override(0.72f);

            var tone = profile.Add<Tonemapping>(true);
            tone.mode.Override(TonemappingMode.ACES);

            Grade = profile.Add<ColorAdjustments>(true);
            Grade.postExposure.Override(0.15f);
            Grade.contrast.Override(12f);
            Grade.saturation.Override(6f);

            Vignette = profile.Add<Vignette>(true);
            Vignette.intensity.Override(0.28f);
            Vignette.smoothness.Override(0.45f);

            Dof = profile.Add<DepthOfField>(true);
            Dof.mode.Override(DepthOfFieldMode.Off);
        }
    }
}
