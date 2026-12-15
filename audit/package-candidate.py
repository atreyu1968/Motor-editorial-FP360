"""Assemble only after all required CI jobs pass; no private data or raw executable."""
import hashlib, json, os, shutil
from pathlib import Path
VERSION="0.27.0"
def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))
def one(root, pattern):
    files=list(Path(root).rglob(pattern))
    if len(files)!=1: raise RuntimeError(f"Expected one {pattern}, found {len(files)}")
    return files[0]
pilot=read("candidate-input/pilot/resultado.json")
editorial=read("candidate-input/editorial/informe-editorial.json")
installer=read("candidate-input/install/instalacion.json")
if pilot.get("status")!="PASS" or editorial.get("status")!="PASS_AUTOMATED" or installer.get("status")!="PASS" or installer.get("current")!=VERSION:
    raise RuntimeError("Release gate not passed")
if installer["sqlite_before"]!=installer["sqlite_after"]:
    raise RuntimeError("SQLite fixture changed")
out=Path("candidate-output")
out.mkdir(exist_ok=False)
files=[(one("candidate-input/windows","*-setup.exe"),f"FP360-{VERSION}-Windows-setup.exe"),
       (one("candidate-input/windows","*.msi"),f"FP360-{VERSION}-Windows.msi"),
       (Path("docs/INSTALACION.md"),"INSTALACION.md"),
       (Path("docs/GUIA_DOCENTE.md"),"GUIA_DOCENTE.md"),
       (Path("candidate-input/install/instalacion.json"),"auditoria-instalacion.json")]
for src,name in files: shutil.copyfile(src,out/name)
manifest={"schema":"fp360.distribution.v1","version":VERSION,"commit":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],
          "status":"candidata-alpha-auditada","pilot":"PASS","editorial":"PASS_AUTOMATED","installation":"PASS",
          "editorial_pages":editorial.get("rendered_pages"),"limitations":["Instaladores sin firma digital verificada.","No validación humana integral, no ejecución WebView2 real, no Moodle ni API reales."],"files":[]}
for f in sorted(out.iterdir()):
    manifest["files"].append({"name":f.name,"size":f.stat().st_size,"sha256":hashlib.file_digest(f.open("rb"),"sha256").hexdigest()})
(out/"MANIFIESTO.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
(out/"SHA256SUMS.txt").write_text("".join(f"{r['sha256']}  {r['name']}\n" for r in manifest["files"]),encoding="utf-8")
print(json.dumps(manifest,ensure_ascii=False))
