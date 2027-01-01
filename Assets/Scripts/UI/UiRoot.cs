using System;
using System.Reflection;
using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout.UI
{
    /// <summary>UI Toolkit 패널 하나를 만들고 화면 전체를 덮는 뿌리 요소를 제공한다.</summary>
    public sealed class UiRoot : MonoBehaviour
    {
        public VisualElement Root { get; private set; }
        public PanelSettings Panel { get; private set; }
        /// <summary>고급 텍스트 엔진(글자 이음·양방향 배치)이 실제로 켜져 있는가.</summary>
        public static bool AdvancedText { get; private set; }
        bool landscape;

        public static UiRoot Create()
        {
            var go = new GameObject("UI");
            go.SetActive(false);
            var ui = go.AddComponent<UiRoot>();
            var doc = go.AddComponent<UIDocument>();
            ui.Panel = Resources.Load<PanelSettings>("UI/BlackoutPanel");
            if (ui.Panel == null) Debug.LogError("[ui] 패널 설정을 찾지 못했습니다.");
            AdvancedText = EnsureAdvancedText(ui.Panel);
            ui.ApplyOrientation(true);
            doc.panelSettings = ui.Panel;
            go.SetActive(true);

            FontLibrary.Init();
            ui.Root = doc.rootVisualElement;
            ui.Root.style.flexGrow = 1;
            ui.Root.pickingMode = PickingMode.Ignore;
            ui.Root.style.unityFontDefinition = new StyleFontDefinition(FontLibrary.Body("ko"));
            ui.Root.style.unityTextGenerator = AdvancedText ? TextGeneratorType.Advanced : TextGeneratorType.Standard;
            ui.Root.style.color = new Color(0.93f, 0.96f, 0.98f);
            ui.Root.style.fontSize = 36;
            return ui;
        }

        /// <summary>
        /// 고급 텍스트 엔진을 쓸 수 있는지 확인한다. 엔진은 (1) 프로젝트 설정이 켜져 있고 (2) 패널에 ICU 데이터가 붙어 있어야 돈다.
        /// 빌드에 ICU 데이터는 들어 있는데 엔진 쪽 스위치만 꺼져 있으면 여기서 켠다(공개 API 가 없어 내부 필드를 쓴다).
        /// </summary>
        static bool EnsureAdvancedText(PanelSettings panel)
        {
            try
            {
                const BindingFlags any = BindingFlags.Static | BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
                FieldInfo icuField = typeof(PanelSettings).GetField("m_ICUDataAsset", any);
                var icu = icuField != null && panel != null ? icuField.GetValue(panel) as TextAsset : null;
                Type utilities = typeof(VisualElement).Assembly.GetType("UnityEngine.UIElements.TextUtilities");
                FieldInfo gate = utilities != null ? utilities.GetField("IsAdvancedTextEnabled", any) : null;
                var current = gate != null ? gate.GetValue(null) as Func<bool> : null;
                bool engine = current != null && current();
                bool forced = false;
                if (!engine && icu != null && gate != null)
                {
                    gate.SetValue(null, (Func<bool>)(() => true));
                    forced = true;
                }
                bool ok = icu != null && (engine || forced);
                Debug.Log("[ui] 고급 텍스트 엔진: ICU=" + (icu != null ? icu.bytes.Length + "바이트" : "없음") + ", 엔진 스위치=" + (current == null ? "비어 있음" : engine.ToString())
                    + ", 직접 켬=" + forced + ", 결과=" + (ok ? "사용" : "사용 못 함"));
                return ok;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[ui] 고급 텍스트 엔진 확인 실패: " + e.Message);
                return false;
            }
        }

        /// <summary>세로 화면은 폭 1080, 가로 화면은 높이 1440 을 기준으로 맞춘다. 가로에서는 위아래가 좁아 UI 를 조금 작게 그린다.</summary>
        void ApplyOrientation(bool force)
        {
            bool wide = Screen.width > Screen.height;
            if (!force && wide == landscape) return;
            landscape = wide;
            if (Panel == null) return;
            Panel.referenceResolution = wide ? new Vector2Int(2560, 1440) : new Vector2Int(1080, 1920);
            Panel.match = wide ? 1f : 0f;
        }

        void Update() { ApplyOrientation(false); }
    }
}
