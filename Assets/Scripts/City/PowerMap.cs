using System.Collections.Generic;
using UnityEngine;

namespace Blackout.City
{
    /// <summary>
    /// 도시 전체를 덮는 '전력 지도' 텍스처. 구역마다 전기가 들어온 정도(0~1)를 적어 두면
    /// 셰이더가 건물 위치로 읽어 창문·가로등·간판을 켠다. 복구 연출은 전원에서 먼 곳일수록 늦게 밝아지게 그린다.
    /// </summary>
    public sealed class PowerMap
    {
        public const int Size = 128;
        public readonly Texture2D Texture;
        readonly float x0, z0, width, height;
        readonly Color32[] pixels = new Color32[Size * Size];
        readonly Dictionary<string, Rect> districts = new Dictionary<string, Rect>();
        readonly Dictionary<string, float> power = new Dictionary<string, float>();

        public PowerMap(float minX, float minZ, float maxX, float maxZ)
        {
            x0 = minX; z0 = minZ; width = maxX - minX; height = maxZ - minZ;
            Texture = new Texture2D(Size, Size, TextureFormat.R8, false, true);
            Texture.wrapMode = TextureWrapMode.Clamp;
            Texture.filterMode = FilterMode.Point;
            Texture.name = "BO_PowerMap";
            Shader.SetGlobalTexture("_BO_PowerMap", Texture);
            Shader.SetGlobalVector("_BO_PowerRect", new Vector4(x0, z0, 1f / width, 1f / height));
            Apply();
        }

        public void AddDistrict(string id, float minX, float minZ, float maxX, float maxZ)
        {
            districts[id] = Rect.MinMaxRect(minX, minZ, maxX, maxZ);
            power[id] = 0f;
        }

        public bool HasDistrict(string id) { return districts.ContainsKey(id); }
        public Rect DistrictRect(string id) { return districts[id]; }
        public float Power(string id) { float v; return power.TryGetValue(id, out v) ? v : 0f; }

        /// <summary>구역 전체를 같은 값으로 채운다.</summary>
        public void Set(string id, float value)
        {
            if (!districts.ContainsKey(id)) return;
            power[id] = value;
            Fill(districts[id], (wx, wz) => value);
            Apply();
        }

        /// <summary>origin 에서 퍼져 나가는 물결: radius 안쪽은 켜지고 가장자리는 서서히 밝아진다.</summary>
        public void SetWave(string id, Vector2 origin, float radius, float softness)
        {
            if (!districts.ContainsKey(id)) return;
            Fill(districts[id], (wx, wz) => Mathf.Clamp01((radius - Vector2.Distance(origin, new Vector2(wx, wz))) / softness));
            Apply();
        }

        void Fill(Rect r, System.Func<float, float, float> value)
        {
            int ix0 = Mathf.Clamp(Mathf.FloorToInt((r.xMin - x0) / width * Size), 0, Size - 1);
            int ix1 = Mathf.Clamp(Mathf.CeilToInt((r.xMax - x0) / width * Size), 0, Size);
            int iz0 = Mathf.Clamp(Mathf.FloorToInt((r.yMin - z0) / height * Size), 0, Size - 1);
            int iz1 = Mathf.Clamp(Mathf.CeilToInt((r.yMax - z0) / height * Size), 0, Size);
            for (int z = iz0; z < iz1; z++)
                for (int x = ix0; x < ix1; x++)
                {
                    float wx = x0 + (x + 0.5f) / Size * width, wz = z0 + (z + 0.5f) / Size * height;
                    if (wx < r.xMin || wx > r.xMax || wz < r.yMin || wz > r.yMax) continue;
                    byte b = (byte)Mathf.RoundToInt(Mathf.Clamp01(value(wx, wz)) * 255f);
                    pixels[z * Size + x] = new Color32(b, b, b, 255);
                }
        }

        void Apply()
        {
            Texture.SetPixels32(pixels);
            Texture.Apply(false);
        }
    }
}
