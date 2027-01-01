"""모델을 만들어 Unity 용 .bomesh 로 내보내고, 확인용 렌더와 .blend 원본을 만든다.

사용:
  python3 tools/art/build.py                    전부 내보내기
  python3 tools/art/build.py house_a villa      일부만
  python3 tools/art/build.py --preview out.png [--day] [--lod 1] [이름…]   확인용 렌더(내보내기 없음)
  python3 tools/art/build.py --blend            모델마다 .blend 원본도 저장(tools/art/_work/blend)
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import kit                                           # noqa: E402
import models_buildings                              # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
REG = {}
REG.update(models_buildings.REGISTRY)
for extra in ("models_power", "models_city"):
    try:
        mod = __import__(extra)
        REG.update(mod.REGISTRY)
    except ImportError:
        pass


def make(name, lods=(0, 1, 2), rays=(20, 12, 8)):
    fn, category, meta = REG[name]
    m = kit.Model(name, category)
    m.meta.update(meta)
    for lod in lods:
        parts = fn(m, lod)
        kit.bake_ao(parts, ground=meta.get("ground", True), rays=rays[min(lod, 2)], reach=meta.get("aoReach", 3.0))
        m.add_lod(parts)
    return m


def export(names):
    index = {}
    for name in names:
        t = time.time()
        m = make(name)
        path = os.path.join(ROOT, "Assets", "Art", m.category, "Resources", "Models", name + ".bomesh")
        kit.write_bomesh(m, path)
        tris = kit.stats(m)
        index[name] = {"category": m.category, "tris": tris, "meta": m.meta, "anchors": m.anchors, "bytes": os.path.getsize(path)}
        print("%-18s %-12s tris %s  %.1fs" % (name, m.category, tris, time.time() - t), flush=True)
    return index


# ── 확인용 렌더 ────────────────────────────────────────────────────────────────
def preview_material(night):
    import bpy
    mat = bpy.data.materials.new("BO_Preview")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    out = N("ShaderNodeOutputMaterial")
    bsdf = N("ShaderNodeBsdfPrincipled")
    tex = N("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(ROOT, "Assets", "Art", "Textures", "BO_Atlas.png"))
    uv0 = N("ShaderNodeUVMap"); uv0.uv_map = "UVMap"
    uv1 = N("ShaderNodeUVMap"); uv1.uv_map = "UV1"
    uv2 = N("ShaderNodeUVMap"); uv2.uv_map = "UV2"
    col = N("ShaderNodeVertexColor"); col.layer_name = "Col"
    L = nt.links.new
    L(uv0.outputs["UV"], tex.inputs["Vector"])

    def math_node(op, a, b=None, clamp=False):
        n = N("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                L(v, n.inputs[i])
        return n.outputs[0]

    def mix_rgb(kind, a, b, fac=1.0):
        n = N("ShaderNodeMixRGB"); n.blend_type = kind
        if isinstance(fac, (int, float)):
            n.inputs[0].default_value = fac
        else:
            L(fac, n.inputs[0])
        for i, v in ((1, a), (2, b)):
            if isinstance(v, tuple):
                n.inputs[i].default_value = v
            else:
                L(v, n.inputs[i])
        return n.outputs[0]

    base = mix_rgb("MULTIPLY", tex.outputs["Color"], col.outputs["Color"])
    ao = math_node("POWER", col.outputs["Alpha"], 1.3)
    aorgb = N("ShaderNodeCombineColor"); L(ao, aorgb.inputs[0]); L(ao, aorgb.inputs[1]); L(ao, aorgb.inputs[2])
    base = mix_rgb("MULTIPLY", base, aorgb.outputs[0])
    L(base, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.75
    s1 = N("ShaderNodeSeparateXYZ"); L(uv1.outputs["UV"], s1.inputs[0])
    s2 = N("ShaderNodeSeparateXYZ"); L(uv2.outputs["UV"], s2.inputs[0])
    seed, kind = s1.outputs[0], s1.outputs[1]
    is_win = math_node("MULTIPLY", math_node("GREATER_THAN", kind, 0.12), math_node("LESS_THAN", kind, 0.37))
    is_light = math_node("MULTIPLY", math_node("GREATER_THAN", kind, 0.37), math_node("LESS_THAN", kind, 0.62))
    is_beacon = math_node("GREATER_THAN", kind, 0.62)
    lit = math_node("LESS_THAN", math_node("FRACT", math_node("MULTIPLY", seed, 7.31)), 0.62 if night else 0.0)
    warm = mix_rgb("MIX", (1.0, 0.62, 0.28, 1), (0.75, 0.86, 1.0, 1), math_node("GREATER_THAN", math_node("FRACT", math_node("MULTIPLY", seed, 3.7)), 0.8))
    fade = math_node("ADD", 0.55, math_node("MULTIPLY", s2.outputs[1], 0.6))
    win_e = math_node("MULTIPLY", math_node("MULTIPLY", is_win, lit), math_node("MULTIPLY", fade, 5.0))
    light_e = math_node("MULTIPLY", is_light, math_node("MULTIPLY", s2.outputs[0], 6.0 if night else 0.0))
    beacon_e = math_node("MULTIPLY", is_beacon, 8.0)
    emis_col = mix_rgb("MIX", base, warm, is_win)
    strength = math_node("ADD", math_node("ADD", win_e, light_e), beacon_e)
    L(emis_col, bsdf.inputs["Emission Color"])
    L(strength, bsdf.inputs["Emission Strength"])
    L(bsdf.outputs[0], out.inputs[0])
    return mat


def render(names, out_path, night=True, lod=0, res=(1280, 720), samples=24, layout=None, cam=None):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = preview_material(night)
    x = 0.0
    zmax = 0.0
    placed = []
    for i, name in enumerate(names):
        m = make(name, lods=(lod,), rays=(16, 12, 8))
        w, d = m.meta.get("lot", (12, 12))
        if layout:
            loc, rot = layout[i]
        else:
            loc, rot = (x + w / 2, 0, 0), 0
            x += w + 3
        for obj in kit.to_blender(m, 0, loc, rot):
            obj.data.materials.append(mat)
        zmax = max(zmax, m.meta.get("height", 8))
        placed.append((loc, w, d))
    total = x - 3 if not layout else 0
    # 바닥
    import bmesh
    me = bpy.data.meshes.new("ground")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=600)
    bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("ground", me)
    scene.collection.objects.link(g)
    gm = bpy.data.materials.new("ground"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.10, 0.11, 1) if night else (0.25, 0.27, 0.28, 1)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    g.data.materials.append(gm)
    g.location = (0, 0, -0.01)
    # 조명
    world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.05, 0.09, 0.16, 1) if night else (0.55, 0.70, 0.95, 1)
    bg.inputs[1].default_value = 0.35 if night else 1.0
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 0.5 if night else 4.0
    sun.color = (0.62, 0.72, 1.0) if night else (1.0, 0.96, 0.88)
    sun.angle = math.radians(3)
    so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(52), 0, math.radians(-40))
    # 카메라(아이소메트릭에 가까운 좁은 화각)
    cd = bpy.data.cameras.new("cam"); co = bpy.data.objects.new("cam", cd); scene.collection.objects.link(co); scene.camera = co
    if cam:
        target, dist, elev, azim, fov = cam
    else:
        target, dist, elev, azim, fov = (total / 2, 0, zmax * 0.35), max(total, zmax * 2) * 2.1 + 30, 33, -38, 22
    cd.lens_unit = "FOV"; cd.angle = math.radians(fov); cd.clip_end = 5000
    e, a = math.radians(elev), math.radians(azim)
    co.location = (target[0] + dist * math.cos(e) * math.sin(a), target[1] - dist * math.cos(e) * math.cos(a), target[2] + dist * math.sin(e))
    direction = [target[i] - co.location[i] for i in range(3)]
    from mathutils import Vector
    co.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.filepath = out_path
    scene.view_settings.view_transform = "Filmic" if "Filmic" in [v.name for v in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items] else "AgX"
    scene.view_settings.exposure = 0.6 if night else 0.0
    bpy.ops.render.render(write_still=True)


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    if "--preview" in argv:
        out = argv[argv.index("--preview") + 1]
        args = [a for a in args if a != out]
        lod = int(argv[argv.index("--lod") + 1]) if "--lod" in argv else 0
        args = [a for a in args if not a.isdigit()]
        render(args or sorted(REG), out, night="--day" not in argv, lod=lod)
        return
    names = args or sorted(REG)
    index = export(names)
    path = os.path.join(os.path.dirname(__file__), "models.json")
    old = {}
    if os.path.exists(path) and args:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    old.update(index)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(old, f, ensure_ascii=False, indent=1, sort_keys=True)
    print("models:", len(old), "total LOD0 tris:", sum(v["tris"][0] for v in old.values()))


if __name__ == "__main__":
    main(sys.argv[1:])
