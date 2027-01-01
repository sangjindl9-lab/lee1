using System;
using UnityEditor;
using UnityEngine;

namespace Blackout.EditorTools
{
    /// <summary>
    /// 실행 중 코드가 쓰는 재질을 에셋으로 만들어 둔다.
    /// 재질 에셋이 빌드에 있어야 셰이더와 필요한 셰이더 변형이 함께 들어간다.
    /// </summary>
    public static class MaterialFactory
    {
        const string Dir = "Assets/Resources/Materials/";

        public static void Build()
        {
            var atlas = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Art/Textures/BO_Atlas.png");
            var mask = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Art/Textures/BO_AtlasMask.png");
            if (atlas == null || mask == null) throw new Exception("아틀라스 텍스처를 찾지 못했습니다. tools/art/atlas.py 를 실행하세요.");

            Make("BO_City", "Blackout/CityLit", m =>
            {
                m.SetTexture("_BaseMap", atlas);
                m.SetTexture("_MaskMap", mask);
            });
            Make("BO_Wire", "Blackout/Wire", null);
            Make("BO_Glow", "Blackout/Glow", null);
            Make("BO_Particle", "Blackout/Particle", null);
            Make("BO_Sky", "Blackout/Sky", null);
            Make("BO_Lit", "Universal Render Pipeline/Lit", m =>
            {
                m.SetColor("_BaseColor", Color.white);
                m.SetFloat("_Smoothness", 0.25f);
            });
        }

        public static Material Make(string name, string shaderName, Action<Material> setup)
        {
            string path = Dir + name + ".mat";
            Shader shader = Shader.Find(shaderName);
            if (shader == null) throw new Exception("셰이더를 찾지 못했습니다: " + shaderName);
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null)
            {
                m = new Material(shader);
                AssetDatabase.CreateAsset(m, path);
            }
            else if (m.shader != shader) m.shader = shader;
            m.enableInstancing = true;
            if (setup != null) setup(m);
            EditorUtility.SetDirty(m);
            return m;
        }
    }

    /// <summary>텍스처 가져오기 설정. 아틀라스는 가로로만 반복하고, 마스크는 색 보정 없이 읽는다.</summary>
    public sealed class BlackoutTexturePostprocessor : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            if (!assetPath.StartsWith("Assets/Art/Textures/", StringComparison.Ordinal)) return;
            var importer = (TextureImporter)assetImporter;
            importer.mipmapEnabled = true;
            importer.wrapModeU = TextureWrapMode.Repeat;
            importer.wrapModeV = TextureWrapMode.Clamp;
            importer.anisoLevel = 4;
            importer.filterMode = FilterMode.Trilinear;
            importer.maxTextureSize = 2048;
            importer.sRGBTexture = !assetPath.Contains("Mask");
            importer.alphaSource = assetPath.Contains("Mask") ? TextureImporterAlphaSource.FromInput : TextureImporterAlphaSource.None;
        }

        /// <summary>배경음악·환경음은 압축한 채로 메모리에 두고 재생한다(용량과 메모리 절약).</summary>
        void OnPreprocessAudio()
        {
            if (!assetPath.StartsWith("Assets/Audio/", StringComparison.Ordinal)) return;
            var importer = (AudioImporter)assetImporter;
            AudioImporterSampleSettings settings = importer.defaultSampleSettings;
            settings.loadType = AudioClipLoadType.CompressedInMemory;
            settings.compressionFormat = AudioCompressionFormat.Vorbis;
            settings.quality = 0.45f;
            importer.defaultSampleSettings = settings;
            importer.loadInBackground = true;
        }
    }
}
