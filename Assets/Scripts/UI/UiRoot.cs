using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout.UI
{
    /// <summary>UI Toolkit 패널 하나를 만들고 화면 전체를 덮는 뿌리 요소를 제공한다.</summary>
    public sealed class UiRoot : MonoBehaviour
    {
        public VisualElement Root { get; private set; }
        public PanelSettings Panel { get; private set; }

        public static UiRoot Create()
        {
            var go = new GameObject("UI");
            go.SetActive(false);
            var ui = go.AddComponent<UiRoot>();
            var doc = go.AddComponent<UIDocument>();
            ui.Panel = Resources.Load<PanelSettings>("UI/BlackoutPanel");
            if (ui.Panel == null) Debug.LogError("[ui] 패널 설정을 찾지 못했습니다.");
            doc.panelSettings = ui.Panel;
            go.SetActive(true);

            FontLibrary.Init();
            ui.Root = doc.rootVisualElement;
            ui.Root.style.flexGrow = 1;
            ui.Root.pickingMode = PickingMode.Ignore;
            ui.Root.style.unityFontDefinition = new StyleFontDefinition(FontLibrary.Body("ko"));
            ui.Root.style.unityTextGenerator = TextGeneratorType.Advanced;
            ui.Root.style.color = new Color(0.93f, 0.96f, 0.98f);
            ui.Root.style.fontSize = 36;
            return ui;
        }
    }
}
