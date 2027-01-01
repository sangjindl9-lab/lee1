using System;
using Blackout.City;
using Blackout.UI;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;

namespace Blackout
{
    /// <summary>게임 전체를 조립하고 화면 전환을 맡는 최상위 객체.</summary>
    public sealed class GameApp : MonoBehaviour
    {
        public RenderRig Rig { get; private set; }
        public UiRoot Ui { get; private set; }

        void Awake()
        {
            Application.targetFrameRate = 60;
            QualitySettings.vSyncCount = 0;
            Rig = RenderRig.Create();
            Ui = UiRoot.Create();
            BuildSmokeScene();
            BuildSmokeUi();
            Debug.Log("[bo] 시작. 입력 장치: 마우스=" + (Mouse.current != null) + ", 터치=" + (Touchscreen.current != null)
                + ", 그래픽=" + SystemInfo.graphicsDeviceType + ", 파이프라인=" + (UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline != null));

            string shots = Arg("-boshots");
            if (shots != null) gameObject.AddComponent<ShotDirector>().Begin(this, shots);
        }

        // 환경 검증용 임시 장면: URP 조명·그림자·발광·블룸이 실제로 동작하는지 본다.
        void BuildSmokeScene()
        {
            var lit = Resources.Load<Material>("Materials/BO_Lit");
            var emissive = Resources.Load<Material>("Materials/BO_Emissive");
            if (lit == null || emissive == null) Debug.LogError("[bo] 재질을 찾지 못했습니다.");

            GameObject ground = GameObject.CreatePrimitive(PrimitiveType.Cube);
            ground.transform.localScale = new Vector3(120f, 1f, 120f);
            ground.transform.position = new Vector3(0f, -0.5f, 0f);
            Paint(ground, lit, new Color(0.10f, 0.12f, 0.15f), Color.black);

            var rng = new System.Random(7);
            for (int x = -3; x <= 3; x++)
                for (int z = -3; z <= 3; z++)
                {
                    float h = 4f + (float)rng.NextDouble() * 18f;
                    GameObject b = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    b.transform.localScale = new Vector3(7f, h, 7f);
                    b.transform.position = new Vector3(x * 12f, h * 0.5f, z * 12f);
                    Paint(b, lit, new Color(0.20f, 0.23f, 0.28f), Color.black);

                    GameObject band = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    band.transform.localScale = new Vector3(7.1f, 0.5f, 7.1f);
                    band.transform.position = new Vector3(x * 12f, h * 0.7f, z * 12f);
                    bool on = (x + z) % 2 == 0;
                    Paint(band, emissive, new Color(0.05f, 0.06f, 0.08f), on ? new Color(1f, 0.71f, 0.18f) * 4f : Color.black);
                }

            Rig.Cam.transform.position = new Vector3(95f, 110f, -95f);
            Rig.Cam.transform.LookAt(new Vector3(0f, 4f, 0f));
        }

        static void Paint(GameObject go, Material material, Color baseColor, Color emission)
        {
            var r = go.GetComponent<MeshRenderer>();
            r.sharedMaterial = material;
            var block = new MaterialPropertyBlock();
            block.SetColor("_BaseColor", baseColor);
            block.SetColor("_EmissionColor", emission);
            r.SetPropertyBlock(block);
        }

        void BuildSmokeUi()
        {
            var column = new VisualElement();
            column.style.position = Position.Absolute;
            column.style.left = 40; column.style.right = 40; column.style.top = 60;
            column.pickingMode = PickingMode.Ignore;
            Ui.Root.Add(column);

            var title = new Label(BuildInfo.Title.ToUpperInvariant());
            title.style.unityFontDefinition = new StyleFontDefinition(FontLibrary.Display);
            title.style.fontSize = 84;
            title.style.color = new Color(0.157f, 0.843f, 1f);
            column.Add(title);

            string[] samples =
            {
                "한국어  블랙아웃 : 전력 제국 — 정전 복구 100%",
                "English  Restore power to 3 houses",
                "日本語  停電した街に電力を復旧する",
                "简体中文  为城市恢复供电",
                "繁體中文  為城市恢復供電",
                "العربية  أعد الكهرباء إلى المدينة 100%",
                "हिन्दी  शहर की बिजली बहाल करें",
                "ไทย  กู้คืนไฟฟ้าให้เมืองที่ไฟดับทั้งเมือง",
                "Русский  Восстановите электроснабжение",
                "Tiếng Việt  Khôi phục điện cho thành phố",
                "Türkçe  Şehrin elektriğini geri getirin",
                "Polski  Przywróć zasilanie w mieście",
            };
            foreach (string s in samples)
            {
                var label = new Label(s);
                label.style.fontSize = 40;
                label.style.marginTop = 10;
                label.style.whiteSpace = WhiteSpace.Normal;
                column.Add(label);
            }
        }

        public static string Arg(string name)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }
}
