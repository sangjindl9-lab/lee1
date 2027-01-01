"""유니티 없이 하는 의미 검사(개발 보조 도구, dotnet SDK 필요): 유니티 형식을 빈 껍데기로 대신 세우고, 내 형식끼리의 이름·인자 오류만 골라 낸다."""
import glob, os, re, subprocess, sys
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
STUBS = "/tmp/semcheck/Stubs.cs"
os.makedirs("/tmp/semcheck", exist_ok=True)
CSC = sorted(glob.glob("/usr/lib/dotnet/sdk/*/Roslyn/bincore/csc.dll"))[0]
REF = sorted(glob.glob("/usr/lib/dotnet/packs/Microsoft.NETCore.App.Ref/*/ref/net*"))[-1]
refs = ["-r:" + f for f in glob.glob(REF + "/*.dll")]
files = [f for d in ("Assets/Scripts", "Assets/Editor") for f in glob.glob(os.path.join(ROOT, d, "**/*.cs"), recursive=True)]
files = [f for f in files if os.path.basename(f) not in ("Boot.cs", "BoMeshImporter.cs")]
src = "\n".join(open(f, encoding="utf-8").read() for f in files)
namespaces = sorted(set(re.findall(r"^using ((?:UnityEngine|UnityEditor|Unity|TMPro)[\w.]*);", src, re.M)))
STRUCTS = {"Color", "Color32", "Vector2", "Vector3", "Vector4", "Vector2Int", "Rect", "Quaternion", "Bounds", "Matrix4x4", "Ray", "Length", "StyleLength", "Plane", "RaycastHit", "MouseState", "TouchState", "Keyframe", "Angle", "BuildPlayerOptions", "AudioImporterSampleSettings"}
stubs = set()
nested = set()
def compile_all():
    body = "".join("namespace %s { class __stub%d {} }\n" % (n, i) for i, n in enumerate(namespaces))
    body += "".join("namespace %s { public class %s {} }\n" % (n, x) for n, x in sorted(nested))
    for s in sorted(stubs):
        if s.endswith("Attribute"): body += "public class %s : System.Attribute { public %s(params object[] a) {} }\n" % (s, s)
        elif s in STRUCTS: body += "public struct %s {}\n" % s
        else: body += "public class %s {}\n" % s
    open(STUBS, "w").write(body)
    out = subprocess.run(["dotnet", CSC, "-nologo", "-nostdlib", "-target:library", "-langversion:9", "-nowarn:CS0169,CS0649,CS0414,CS0219,CS0168", "-out:/tmp/semcheck/x.dll"] + refs + files + [STUBS], capture_output=True, text=True)
    return out.stdout + out.stderr
for _ in range(12):
    text = compile_all()
    missing = set(re.findall(r"error CS0246: The type or namespace name '(\w+)'", text)) | set(re.findall(r"error CS0103: The name '([A-Z]\w+)' does not exist", text))
    missing -= stubs
    more = set((n, x) for x, n in re.findall(r"error CS0234: The type or namespace name '(\w+)' does not exist in the namespace '([\w.]+)'", text)) - nested
    nested |= more
    # 특성으로 쓰인 이름은 XAttribute 로 세운다
    attr = {m for m in missing if m.endswith("Attribute")}
    missing = {m for m in missing if m + "Attribute" not in attr} | attr
    if not missing and not more: break
    stubs |= missing
names = stubs | {"__stub"} | {x for n, x in nested}
keep = []
for line in text.splitlines():
    if "error CS" not in line: continue
    msg = line.split("error ", 1)[1]
    quoted = re.findall(r"'([^']+)'", msg)
    if any(re.split(r"[.<(\[?]", q)[0] in names or any(p in names for p in re.findall(r"\w+", q)) for q in quoted[:1]) : continue
    if re.search(r"CS(0246|0234|1729|0117|0019|0023|0029|0266|1503|1502|0030|0039|0037|0118|0119|1955|0021|0200|0070|0079|0428|8121|0173|0034|1061)\b", msg) and any(p in names for q in quoted for p in re.findall(r"\w+", q)): continue
    keep.append(line.replace(ROOT + "/", ""))
print("stubs:", len(stubs), "errors kept:", len(keep))
for k in keep[:int(sys.argv[1]) if len(sys.argv) > 1 else 80]: print(k)
