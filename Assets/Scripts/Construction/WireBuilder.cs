using System.Collections.Generic;
using UnityEngine;

namespace Blackout.Construction
{
    /// <summary>두 점 사이에 자연스럽게 처진 전선 메시를 만든다. UV.x 는 전선을 따라 잰 거리(m)라서 빛이 일정한 속도로 흐른다.</summary>
    public static class WireBuilder
    {
        public static void Add(List<Vector3> verts, List<Vector3> normals, List<Vector2> uvs, List<int> tris, Vector3 a, Vector3 b, float sag, float radius, float uStart = 0f, int segments = 10, int sides = 5)
        {
            int baseIndex = verts.Count;
            float length = Vector3.Distance(a, b);
            Vector3 prev = a;
            float run = uStart;
            for (int i = 0; i <= segments; i++)
            {
                float t = i / (float)segments;
                Vector3 p = Vector3.Lerp(a, b, t);
                p.y -= sag * 4f * t * (1f - t);                    // 포물선으로 근사한 처짐
                float t2 = Mathf.Min(1f, t + 0.01f), t1 = Mathf.Max(0f, t - 0.01f);
                Vector3 p1 = Vector3.Lerp(a, b, t1); p1.y -= sag * 4f * t1 * (1f - t1);
                Vector3 p2 = Vector3.Lerp(a, b, t2); p2.y -= sag * 4f * t2 * (1f - t2);
                Vector3 forward = (p2 - p1).normalized;
                Vector3 side = Vector3.Cross(Vector3.up, forward);
                if (side.sqrMagnitude < 1e-6f) side = Vector3.right;
                side.Normalize();
                Vector3 up = Vector3.Cross(forward, side);
                if (i > 0) run += Vector3.Distance(prev, p);
                prev = p;
                for (int s = 0; s < sides; s++)
                {
                    float ang = s / (float)sides * Mathf.PI * 2f;
                    Vector3 n = side * Mathf.Cos(ang) + up * Mathf.Sin(ang);
                    verts.Add(p + n * radius);
                    normals.Add(n);
                    uvs.Add(new Vector2(run, s / (float)sides));
                }
            }
            for (int i = 0; i < segments; i++)
                for (int s = 0; s < sides; s++)
                {
                    int a0 = baseIndex + i * sides + s, a1 = baseIndex + i * sides + (s + 1) % sides;
                    int b0 = a0 + sides, b1 = a1 + sides;
                    tris.Add(a0); tris.Add(b0); tris.Add(a1);
                    tris.Add(a1); tris.Add(b0); tris.Add(b1);
                }
        }

        public static Mesh Build(List<Vector3> verts, List<Vector3> normals, List<Vector2> uvs, List<int> tris)
        {
            var mesh = new Mesh();
            mesh.SetVertices(verts);
            mesh.SetNormals(normals);
            mesh.SetUVs(0, uvs);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>여러 가닥(3상 등)을 한 오브젝트로 만든다.</summary>
        public static MeshRenderer Create(string name, IList<Vector3> from, IList<Vector3> to, float sag, float radius, Material material, Transform parent)
        {
            var verts = new List<Vector3>(); var normals = new List<Vector3>(); var uvs = new List<Vector2>(); var tris = new List<int>();
            for (int i = 0; i < from.Count && i < to.Count; i++) Add(verts, normals, uvs, tris, from[i], to[i], sag, radius);
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = Build(verts, normals, uvs, tris);
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return r;
        }

        public static void SetFlow(MeshRenderer r, float flow, Color color, Color wire)
        {
            if (r == null) return;
            var block = new MaterialPropertyBlock();
            block.SetFloat("_Flow", flow);
            block.SetColor("_FlowColor", color);
            block.SetColor("_Color", wire);
            block.SetFloat("_Dash", 7f);
            block.SetFloat("_Speed", 14f);
            block.SetFloat("_Glow", 5f);
            r.SetPropertyBlock(block);
        }
    }
}
