using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.UIElements;

namespace Blackout.EditorTools
{
    /// <summary>
    /// 에디터 자동화. 렌더 파이프라인·UI 패널·씬·플레이어 설정을 코드로 만들고 빌드한다.
    /// GitHub Actions(GameCI)에서 -executeMethod 로 호출하므로, 에디터를 열지 않아도 같은 결과가 나온다.
    /// </summary>
    public static class BuildScript
    {
        public const string ScenePath = "Assets/Scenes/Boot.unity";
        const string SettingsDir = "Assets/Settings";
        const string RendererPath = SettingsDir + "/BO_Renderer.asset";
        const string PipelinePath = SettingsDir + "/BO_URP.asset";
        const string PanelPath = "Assets/Resources/UI/BlackoutPanel.asset";
        const string ThemePath = "Assets/UI/Panels/BlackoutTheme.tss";

        [MenuItem("BLACKOUT/프로젝트 준비 (설정·재질·씬 생성)")]
        public static void Prepare()
        {
            foreach (string dir in new[] { SettingsDir, "Assets/Scenes", "Assets/Resources/UI", "Assets/Resources/Materials" })
                Directory.CreateDirectory(dir);
            AssetDatabase.Refresh();

            SetupInput();
            SetupUrp();
            SetupGraphics();
            SetupUi();
            MaterialFactory.Build();
            SetupScene();
            SetupPlayer();
            AssetDatabase.SaveAssets();
            Debug.Log("[bootstrap] 준비 완료");
        }

        // ── 입력: 새 Input System만 사용 ──────────────────────────────────────────
        static void SetupInput()
        {
            UnityEngine.Object[] assets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (assets == null || assets.Length == 0) { Debug.LogWarning("[bootstrap] ProjectSettings를 찾지 못했습니다."); return; }
            var so = new SerializedObject(assets[0]);
            SerializedProperty handler = so.FindProperty("activeInputHandler");
            if (handler == null) { Debug.LogWarning("[bootstrap] activeInputHandler 속성이 없습니다."); return; }
            if (handler.intValue != 1)
            {
                handler.intValue = 1; // 0 구형, 1 Input System, 2 둘 다
                so.ApplyModifiedPropertiesWithoutUndo();
            }
        }

        // ── URP 파이프라인 에셋 ──────────────────────────────────────────────────
        static void SetupUrp()
        {
            var rendererData = AssetDatabase.LoadAssetAtPath<UniversalRendererData>(RendererPath);
            if (rendererData == null)
            {
                rendererData = ScriptableObject.CreateInstance<UniversalRendererData>();
                rendererData.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>(
                    "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset");
                AssetDatabase.CreateAsset(rendererData, RendererPath);
            }
            if (rendererData.postProcessData == null)
                throw new Exception("URP PostProcessData를 찾지 못했습니다. 후처리(블룸 등)가 동작하지 않습니다.");

            var urp = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(PipelinePath);
            if (urp == null)
            {
                urp = UniversalRenderPipelineAsset.Create(rendererData);
                AssetDatabase.CreateAsset(urp, PipelinePath);
            }

            urp.supportsHDR = true;
            urp.msaaSampleCount = 4;
            urp.renderScale = 1f;
            urp.shadowDistance = 140f;
            urp.shadowCascadeCount = 2;
            urp.mainLightShadowmapResolution = 2048;
            urp.maxAdditionalLightsCount = 4;
            urp.supportsCameraDepthTexture = true;
            urp.colorGradingMode = ColorGradingMode.HighDynamicRange;
            urp.useSRPBatcher = true;

            var so = new SerializedObject(urp);
            SetBool(so, "m_SoftShadowsSupported", true);
            SetBool(so, "m_MainLightShadowsSupported", true);
            SetBool(so, "m_AdditionalLightShadowsSupported", false);
            so.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(urp);

            GraphicsSettings.defaultRenderPipeline = urp;
            int current = QualitySettings.GetQualityLevel();
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = urp;
            }
            QualitySettings.SetQualityLevel(current, false);

            // URP 전역 설정 에셋이 없으면 빌드 검증에서 실패할 수 있어 미리 만든다(내부 메서드라 리플렉션으로 호출).
            try
            {
                Type settingsType = typeof(UniversalRenderPipelineAsset).Assembly.GetType(
                    "UnityEngine.Rendering.Universal.UniversalRenderPipelineGlobalSettings");
                MethodInfo ensure = settingsType == null ? null : settingsType.GetMethod(
                    "Ensure", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic);
                if (ensure != null)
                {
                    ParameterInfo[] ps = ensure.GetParameters();
                    var args = new object[ps.Length];
                    for (int i = 0; i < ps.Length; i++)
                        args[i] = ps[i].HasDefaultValue ? ps[i].DefaultValue : (ps[i].ParameterType == typeof(bool) ? (object)true : null);
                    ensure.Invoke(null, args);
                }
                else Debug.LogWarning("[bootstrap] URP 전역 설정 Ensure 메서드를 찾지 못했습니다.");
            }
            catch (Exception e) { Debug.LogWarning("[bootstrap] URP 전역 설정 생성 경고: " + e.Message); }
        }

        // ── 안개 셰이더가 빌드에서 빠지지 않게 한다 ─────────────────────────────────
        static void SetupGraphics()
        {
            var so = new SerializedObject(GraphicsSettings.GetGraphicsSettings());
            SetInt(so, "m_FogStripping", 1); // 1 = 직접 지정
            SetBool(so, "m_FogKeepLinear", true);
            SetBool(so, "m_FogKeepExp", false);
            SetBool(so, "m_FogKeepExp2", true);
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        // ── UI Toolkit 패널 설정 ─────────────────────────────────────────────────
        static void SetupUi()
        {
            var panel = AssetDatabase.LoadAssetAtPath<PanelSettings>(PanelPath);
            if (panel == null)
            {
                panel = ScriptableObject.CreateInstance<PanelSettings>();
                AssetDatabase.CreateAsset(panel, PanelPath);
            }
            var theme = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(ThemePath);
            if (theme == null) throw new Exception("UI 테마를 찾지 못했습니다: " + ThemePath);
            panel.themeStyleSheet = theme;
            panel.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panel.referenceResolution = new Vector2Int(1080, 1920);
            panel.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
            panel.match = 0f;
            panel.sortingOrder = 10;
            EditorUtility.SetDirty(panel);
        }

        static void SetupScene()
        {
            if (!File.Exists(ScenePath))
            {
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                // 씬에 안개를 켜 두어야 안개 셰이더 변형이 빌드에 남는다. 실제 값은 실행 중 코드가 정한다.
                RenderSettings.fog = true;
                RenderSettings.fogMode = FogMode.Linear;
                EditorSceneManager.SaveScene(scene, ScenePath);
            }
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        }

        static void SetupPlayer()
        {
            PlayerSettings.companyName = "EumSoft";
            PlayerSettings.productName = "BLACKOUT Power Empire";
            PlayerSettings.bundleVersion = "0.1.0";
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.runInBackground = true;
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToPortrait = true;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, "kr.eumsoft.blackout");
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.iOS, "kr.eumsoft.blackout");
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel26;
            PlayerSettings.Android.bundleVersionCode = 1;
            PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.Android, ManagedStrippingLevel.Low);
        }

        // ── 빌드 진입점 ──────────────────────────────────────────────────────────
        public static void BuildAndroid() { Build(BuildTarget.Android, "build/Android/Blackout.apk"); }
        public static void BuildLinux() { Build(BuildTarget.StandaloneLinux64, "build/StandaloneLinux64/Blackout"); }
        public static void BuildWindows() { Build(BuildTarget.StandaloneWindows64, "build/StandaloneWindows64/Blackout.exe"); }

        static void Build(BuildTarget target, string defaultPath)
        {
            Prepare();
            string path = Arg("-customBuildPath") ?? defaultPath;
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            var options = new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = path,
                target = target,
                options = BuildOptions.None
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result != BuildResult.Succeeded)
            {
                Debug.LogError("빌드 실패: " + report.summary.result + ", 오류 " + report.summary.totalErrors + "건");
                if (Application.isBatchMode) EditorApplication.Exit(1);
                return;
            }
            Debug.Log("빌드 성공: " + path + " (" + report.summary.totalSize + " bytes)");
        }

        static string Arg(string name)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }

        static void SetBool(SerializedObject so, string name, bool value)
        {
            SerializedProperty p = so.FindProperty(name);
            if (p == null) { Debug.LogWarning("[bootstrap] 속성 없음: " + name); return; }
            p.boolValue = value;
        }

        static void SetInt(SerializedObject so, string name, int value)
        {
            SerializedProperty p = so.FindProperty(name);
            if (p == null) { Debug.LogWarning("[bootstrap] 속성 없음: " + name); return; }
            p.intValue = value;
        }
    }
}
