using System.Collections.Generic;
using UnityEngine;

namespace Blackout.City
{
    /// <summary>모델을 불러와 복제해 준다. 모든 모델은 도시 재질 하나를 쓴다.</summary>
    public static class ModelLibrary
    {
        static readonly Dictionary<string, GameObject> cache = new Dictionary<string, GameObject>();
        public static Material City, Wire, Glow;

        public static void Init()
        {
            City = Resources.Load<Material>("Materials/BO_City");
            Wire = Resources.Load<Material>("Materials/BO_Wire");
            Glow = Resources.Load<Material>("Materials/BO_Glow");
            if (City == null || Wire == null || Glow == null) Debug.LogError("[model] 재질을 찾지 못했습니다.");
        }

        public static GameObject Prefab(string name)
        {
            GameObject prefab;
            if (cache.TryGetValue(name, out prefab)) return prefab;
            prefab = Resources.Load<GameObject>("Models/" + name);
            if (prefab == null) Debug.LogError("[model] 모델 없음: " + name);
            cache[name] = prefab;
            return prefab;
        }

        public static BoModel Spawn(string name, Vector3 position, float yaw, Transform parent)
        {
            GameObject prefab = Prefab(name);
            if (prefab == null) return null;
            GameObject go = Object.Instantiate(prefab, position, Quaternion.Euler(0f, yaw, 0f), parent);
            go.name = name;
            foreach (MeshRenderer r in go.GetComponentsInChildren<MeshRenderer>(true)) r.sharedMaterial = City;
            return go.GetComponent<BoModel>();
        }

        /// <summary>바닥에 눕힌 빛 판(가로등 불빛, 표시 고리).</summary>
        public static MeshRenderer GlowQuad(Vector3 position, float size, Color tint, float intensity, bool usePower, bool ring, Transform parent)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Quad);
            Object.Destroy(go.GetComponent<Collider>());
            go.name = "Glow";
            go.transform.SetParent(parent, false);
            go.transform.position = position;
            go.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            go.transform.localScale = new Vector3(size, size, 1f);
            var r = go.GetComponent<MeshRenderer>();
            r.sharedMaterial = Glow;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            r.receiveShadows = false;
            var block = new MaterialPropertyBlock();
            block.SetColor("_Tint", tint);
            block.SetFloat("_Intensity", intensity);
            block.SetFloat("_UsePower", usePower ? 1f : 0f);
            block.SetFloat("_Shape", ring ? 1f : 0f);
            r.SetPropertyBlock(block);
            return r;
        }
    }
}
