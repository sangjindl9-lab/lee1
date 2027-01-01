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
        // 이 값은 ProjectSettings/ProjectSettings.asset 에 미리 적어 둔다. 에디터가 켜진 뒤에 바꾸면
        // 에디터와 플레이어의 스크립트 구조가 달라져 빌드가 실패한다. 여기서는 확인만 한다.
        static void SetupInput()
        {
            UnityEngine.Object[] assets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (assets == null || assets.Length == 0) { Debug.LogWarning("[bootstrap] ProjectSettings를 찾지 못했습니다."); return; }
            SerializedProperty handler = new SerializedObject(assets[0]).FindProperty("activeInputHandler");
            if (handler == null || handler.intValue != 1)
                throw new Exception("activeInputHandler 가 1(Input System)이 아닙니다. ProjectSettings.asset 을 확인하세요.");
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
        /// <summary>
        /// Project Settings > UI Toolkit > "Enable Advanced Text Generator" 를 켠다.
        /// 이 설정이 꺼져 있으면 아랍어 글자 이음·오른쪽→왼쪽 배치, 힌디어 결합 문자, 태국어 성조 부호가 제대로 나오지 않는다.
        /// 공개 API 가 없어 에디터 내부 설정 클래스를 이름으로 찾아 쓴다.
        /// </summary>
        static void EnableAdvancedText()
        {
            Type settings = null;
            foreach (System.Reflection.Assembly a in AppDomain.CurrentDomain.GetAssemblies())
            {
                settings = a.GetType("UnityEditor.UIElements.UIToolkitProjectSettings");
                if (settings != null) break;
            }
            if (settings == null) throw new Exception("UIToolkitProjectSettings 를 찾지 못했습니다. 유니티 버전이 바뀌었는지 확인하세요.");
            var prop = settings.GetProperty("enableAdvancedText", System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic);
            if (prop == null) throw new Exception("enableAdvancedText 설정을 찾지 못했습니다.");
            prop.SetValue(null, true);
            Debug.Log("[bootstrap] 고급 텍스트 엔진 설정: " + prop.GetValue(null));
        }

        /// <summary>패널 설정에 ICU 데이터(양방향·줄바꿈 규칙)를 붙인다. 빌드에 이 데이터가 들어가야 실행 중에 고급 텍스트 엔진이 돈다.</summary>
        static void AssignIcu(PanelSettings panel)
        {
            const System.Reflection.BindingFlags flags = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic;
            var assign = typeof(PanelSettings).GetMethod("AssignICUData", flags);
            if (assign != null) assign.Invoke(panel, null);
            var field = typeof(PanelSettings).GetField("m_ICUDataAsset", flags);
            if (field == null) throw new Exception("PanelSettings.m_ICUDataAsset 를 찾지 못했습니다.");
            var icu = field.GetValue(panel) as TextAsset;
            if (icu == null)
            {
                icu = AssetDatabase.GetBuiltinExtraResource<TextAsset>("icudt73l.bytes");
                field.SetValue(panel, icu);
            }
            if (icu == null) throw new Exception("ICU 데이터(icudt73l)를 찾지 못했습니다.");
            Debug.Log("[bootstrap] ICU 데이터 연결: " + icu.name + " " + icu.bytes.Length + "바이트");
        }

        static void SetupUi()
        {
            EnableAdvancedText();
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
            AssignIcu(panel);
            EditorUtility.SetDirty(panel);
            AssetDatabase.SaveAssets();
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
            PlayerSettings.bundleVersion = BuildInfo.Version;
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
            PlayerSettings.Android.bundleVersionCode = BuildInfo.VersionCode;
            PlayerSettings.iOS.buildNumber = BuildInfo.VersionCode.ToString();
            PlayerSettings.iOS.targetOSVersionString = "15.0";
            PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.iOS, ManagedStrippingLevel.Low);
            PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.Android, ManagedStrippingLevel.Low);
        }

        // ── 빌드 진입점 ──────────────────────────────────────────────────────────
        public static void BuildAndroid() { EditorUserBuildSettings.buildAppBundle = false; Build(BuildTarget.Android, "build/Android/Blackout.apk"); }

        /// <summary>
        /// 스토어 제출용 AAB. 테스트 광고·테스트 결제가 빠진 출시 구성(BLACKOUT_RELEASE)으로 만든다.
        /// 업로드 키 인자(-androidKeystoreName/-androidKeystorePass/-androidKeyaliasName/-androidKeyaliasPass)가 있으면 그 키로,
        /// 없으면 디버그 키로 서명한다. 디버그 키로 서명한 AAB 는 Play Console 에 올릴 수 없다(구성 확인용).
        /// </summary>
        public static void BuildAndroidAab()
        {
            EditorUserBuildSettings.buildAppBundle = true;
            string keystore = Arg("-androidKeystoreName"), storePass = Arg("-androidKeystorePass"), alias = Arg("-androidKeyaliasName"), aliasPass = Arg("-androidKeyaliasPass");
            bool signed = !string.IsNullOrEmpty(keystore) && File.Exists(keystore) && !string.IsNullOrEmpty(storePass) && !string.IsNullOrEmpty(alias);
            PlayerSettings.Android.useCustomKeystore = signed;
            if (signed)
            {
                PlayerSettings.Android.keystoreName = Path.GetFullPath(keystore);
                PlayerSettings.Android.keystorePass = storePass;
                PlayerSettings.Android.keyaliasName = alias;
                PlayerSettings.Android.keyaliasPass = string.IsNullOrEmpty(aliasPass) ? storePass : aliasPass;
            }
            Debug.Log("AAB 서명: " + (signed ? "업로드 키(" + alias + ")" : "디버그 키 — Play Console 업로드 불가, 구성 확인용"));
            Build(BuildTarget.Android, "build/AndroidAab/Blackout.aab", new[] { "BLACKOUT_RELEASE" });
        }

        /// <summary>iOS: Xcode 프로젝트를 내보낸다. 기기용 앱(.ipa)은 맥의 Xcode 와 Apple 배포 인증서로 이 프로젝트를 빌드해야 만들어진다.</summary>
        public static void BuildIos() { Build(BuildTarget.iOS, "build/iOS/Blackout", new[] { "BLACKOUT_RELEASE" }); }
        public static void BuildLinux() { Build(BuildTarget.StandaloneLinux64, "build/StandaloneLinux64/Blackout"); }
        public static void BuildWindows() { Build(BuildTarget.StandaloneWindows64, "build/StandaloneWindows64/Blackout.exe"); }

        static void Build(BuildTarget target, string defaultPath, string[] defines = null)
        {
            Prepare();
            string path = Arg("-customBuildPath") ?? defaultPath;
            // 자동 빌드 도구가 .apk 이름을 넘겨도 AAB 를 만들 때는 확장자를 맞춘다
            if (target == BuildTarget.Android && EditorUserBuildSettings.buildAppBundle) path = Path.ChangeExtension(path, ".aab");
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            var options = new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = path,
                target = target,
                options = BuildOptions.None,
                extraScriptingDefines = defines ?? new string[0]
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
