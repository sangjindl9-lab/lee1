using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Blackout.City;
using UnityEditor.AssetImporters;
using UnityEngine;
using UnityEngine.Rendering;

namespace Blackout.EditorTools
{
    /// <summary>
    /// .bomesh 가져오기. tools/art 의 Blender 파이프라인이 내보낸 메시(위치·법선·정점 색·UV 3벌·LOD·부착점)를
    /// LODGroup 이 달린 게임 오브젝트로 만든다. FBX 를 거치지 않아 좌표축·색 공간·UV 채널이 어긋날 일이 없다.
    /// </summary>
    [ScriptedImporter(3, "bomesh")]
    public sealed class BoMeshImporter : ScriptedImporter
    {
        public override void OnImportAsset(AssetImportContext ctx)
        {
            byte[] bytes = File.ReadAllBytes(ctx.assetPath);
            if (bytes.Length < 8 || bytes[0] != 'B' || bytes[1] != 'O' || bytes[2] != 'M' || bytes[3] != '1')
                throw new Exception("bomesh 형식이 아닙니다: " + ctx.assetPath);
            int headLength = BitConverter.ToInt32(bytes, 4);
            string headText = Encoding.UTF8.GetString(bytes, 8, headLength);
            Dictionary<string, object> head = Json.ParseObject(headText);
            int dataStart = 8 + headLength;

            string modelName = head.Str("name", Path.GetFileNameWithoutExtension(ctx.assetPath));
            var root = new GameObject(modelName);
            var info = root.AddComponent<BoModel>();
            info.Category = head.Str("category", "");
            info.MetaJson = Json.Write(head.Obj("meta") ?? new Dictionary<string, object>());
            var anchorNames = new List<string>();
            var anchorPoints = new List<Vector3>();
            foreach (object a in head.Arr("anchors"))
            {
                var anchor = (Dictionary<string, object>)a;
                List<object> pos = anchor.Arr("pos");
                anchorNames.Add(anchor.Str("name"));
                anchorPoints.Add(new Vector3((float)(double)pos[0], (float)(double)pos[1], (float)(double)pos[2]));
            }
            info.AnchorNames = anchorNames.ToArray();
            info.AnchorPoints = anchorPoints.ToArray();

            List<object> screens = head.Arr("lodScreen");
            int lodCount = Mathf.Max(1, screens.Count);
            var lodRenderers = new List<Renderer>[lodCount];
            for (int i = 0; i < lodCount; i++) lodRenderers[i] = new List<Renderer>();
            var partNames = new List<string>();
            var partRoots = new List<Transform>();

            foreach (object p in head.Arr("parts"))
            {
                var part = (Dictionary<string, object>)p;
                string partName = part.Str("name", "part");
                List<object> pivot = part.Arr("pivot");
                var partGo = new GameObject(partName);
                partGo.transform.SetParent(root.transform, false);
                partGo.transform.localPosition = new Vector3((float)(double)pivot[0], (float)(double)pivot[1], (float)(double)pivot[2]);
                partNames.Add(partName);
                partRoots.Add(partGo.transform);

                List<object> lods = part.Arr("lods");
                for (int li = 0; li < lods.Count && li < lodCount; li++)
                {
                    var lod = lods[li] as Dictionary<string, object>;
                    if (lod == null) continue;
                    Mesh mesh = ReadMesh(bytes, dataStart + lod.Int("offset"), lod.Int("verts"), lod.Int("indices"));
                    mesh.name = modelName + "_" + partName + "_LOD" + li;
                    ctx.AddObjectToAsset(mesh.name, mesh);
                    var go = new GameObject(partName + "_LOD" + li);
                    go.transform.SetParent(partGo.transform, false);
                    go.AddComponent<MeshFilter>().sharedMesh = mesh;
                    var renderer = go.AddComponent<MeshRenderer>();
                    renderer.shadowCastingMode = li == 0 || lodCount == 1 ? ShadowCastingMode.On : (li == 1 ? ShadowCastingMode.On : ShadowCastingMode.Off);
                    lodRenderers[li].Add(renderer);
                }
            }
            info.PartNames = partNames.ToArray();
            info.PartRoots = partRoots.ToArray();

            if (lodCount > 1)
            {
                var group = root.AddComponent<LODGroup>();
                var list = new LOD[lodCount];
                for (int i = 0; i < lodCount; i++)
                {
                    float height = i < lodCount - 1 ? (float)(double)screens[i] : 0.004f;
                    list[i] = new LOD(height, lodRenderers[i].ToArray());
                }
                group.SetLODs(list);
                group.RecalculateBounds();
            }

            ctx.AddObjectToAsset("root", root);
            ctx.SetMainObject(root);
        }

        static Mesh ReadMesh(byte[] bytes, int offset, int verts, int indices)
        {
            var positions = new Vector3[verts];
            var normals = new Vector3[verts];
            var colors = new Color32[verts];
            var uv0 = new Vector2[verts];
            var uv1 = new Vector2[verts];
            var uv2 = new Vector2[verts];
            var triangles = new int[indices];
            int o = offset;
            for (int i = 0; i < verts; i++, o += 12) positions[i] = new Vector3(BitConverter.ToSingle(bytes, o), BitConverter.ToSingle(bytes, o + 4), BitConverter.ToSingle(bytes, o + 8));
            for (int i = 0; i < verts; i++, o += 12) normals[i] = new Vector3(BitConverter.ToSingle(bytes, o), BitConverter.ToSingle(bytes, o + 4), BitConverter.ToSingle(bytes, o + 8));
            for (int i = 0; i < verts; i++, o += 4) colors[i] = new Color32(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
            for (int i = 0; i < verts; i++, o += 8) uv0[i] = new Vector2(BitConverter.ToSingle(bytes, o), BitConverter.ToSingle(bytes, o + 4));
            for (int i = 0; i < verts; i++, o += 8) uv1[i] = new Vector2(BitConverter.ToSingle(bytes, o), BitConverter.ToSingle(bytes, o + 4));
            for (int i = 0; i < verts; i++, o += 8) uv2[i] = new Vector2(BitConverter.ToSingle(bytes, o), BitConverter.ToSingle(bytes, o + 4));
            for (int i = 0; i < indices; i++, o += 4) triangles[i] = BitConverter.ToInt32(bytes, o);

            var mesh = new Mesh();
            if (verts > 65000) mesh.indexFormat = IndexFormat.UInt32;
            mesh.vertices = positions;
            mesh.normals = normals;
            mesh.colors32 = colors;
            mesh.uv = uv0;
            mesh.uv2 = uv1;
            mesh.uv3 = uv2;
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
