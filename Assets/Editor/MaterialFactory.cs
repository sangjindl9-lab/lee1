using System;
using UnityEditor;
using UnityEngine;

namespace Blackout.EditorTools
{
    /// <summary>
    /// 실행 중 코드가 쓰는 재질을 에셋으로 만들어 둔다.
    /// 재질 에셋이 빌드에 있어야 URP 셰이더와 필요한 셰이더 변형(발광 등)이 함께 들어간다.
    /// </summary>
    public static class MaterialFactory
    {
        const string Dir = "Assets/Resources/Materials/";
        const string LitShader = "Universal Render Pipeline/Lit";

        public static void Build()
        {
            Make("BO_Lit", m =>
            {
                m.SetColor("_BaseColor", Color.white);
                m.SetFloat("_Smoothness", 0.25f);
            });
            Make("BO_Emissive", m =>
            {
                m.SetColor("_BaseColor", new Color(0.05f, 0.06f, 0.08f));
                m.SetFloat("_Smoothness", 0.6f);
                EnableEmission(m, Color.white);
            });
        }

        public static Material Make(string name, Action<Material> setup)
        {
            string path = Dir + name + ".mat";
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null)
            {
                Shader shader = Shader.Find(LitShader);
                if (shader == null) throw new Exception("셰이더를 찾지 못했습니다: " + LitShader);
                m = new Material(shader);
                AssetDatabase.CreateAsset(m, path);
            }
            m.enableInstancing = true;
            setup?.Invoke(m);
            EditorUtility.SetDirty(m);
            return m;
        }

        /// <summary>발광 변형을 켠다. 색이 검정이면 URP가 변형을 꺼 버리므로 에셋에는 밝은 값을 넣고 실행 중에 조절한다.</summary>
        public static void EnableEmission(Material m, Color color)
        {
            m.EnableKeyword("_EMISSION");
            m.SetColor("_EmissionColor", color);
            m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
        }
    }
}
