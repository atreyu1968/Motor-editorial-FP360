"""Render pilot documents and produce evidence for human review, not a visual certification."""
from pathlib import Path, PurePosixPath
import json, io, zipfile, subprocess, tempfile, hashlib, sys, re
import fitz
from PIL import Image, ImageOps, ImageDraw

SRC=Path("audit-output")
OUT=Path("visual-output")
OUT.mkdir(exist_ok=True)
report={"status":"FAIL","documents":[],"issues":[],"limitations":[
    "Synthetic originals and curricular criteria, not official teaching materials.",
    "LibreOffice rendering is not Microsoft Office rendering.",
    "Automatic bounding-box and text checks do not certify visual quality.",
    "Human inspection of all rendered pages is pending."
]}
thumbs=[]
def issue(file,detail):
    report["issues"].append({"file":file,"detail":detail})
def slug(s):
    return re.sub(r"[^a-zA-Z0-9_-]","_",s)[:150]
def checked_entries(z):
    seen=set()
    for i in z.infolist():
        p=PurePosixPath(i.filename)
        if p.is_absolute() or ".." in p.parts or "\\" in i.filename or i.filename in seen:
            raise ValueError("Unsafe/duplicate ZIP entry: "+i.filename)
        seen.add(i.filename)
    if sum(i.file_size for i in z.infolist())>100*1024*1024:
        raise ValueError("Expanded ZIP exceeds 100 MiB")
def render_pdf(data,label,kind,expect_marker=False,expect_table=False,exercise=False):
    key=slug(label)
    folder=OUT/"pages"/key
    folder.mkdir(parents=True,exist_ok=True)
    entry={"file":label,"kind":kind,"sha256":hashlib.sha256(data).hexdigest(),"pages":[]}
    all_text=[]
    with fitz.open(stream=data,filetype="pdf") as doc:
        if not len(doc): issue(label,"No pages")
        if len(doc)>200: raise ValueError("Too many pages")
        for i,p in enumerate(doc):
            text=p.get_text()
            all_text.append(text)
            pix=p.get_pixmap(matrix=fitz.Matrix(1.35,1.35),alpha=False)
            image=Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
            name=f"page-{i+1:03}.png"
            image.save(folder/name)
            thumbs.append((label+f" | {i+1}",image.copy()))
            spans=[s for b in p.get_text("dict")["blocks"] if b.get("type")==0 for l in b["lines"] for s in l["spans"] if s["text"].strip()]
            outside=[s["text"][:80] for s in spans if not fitz.Rect(-1,-1,p.rect.width+1,p.rect.height+1).contains(fitz.Rect(s["bbox"]))]
            if outside: issue(label,f"Page {i+1}: text outside page: "+str(outside[:3]))
            if not spans and kind!="infographic-pdf": issue(label,f"Page {i+1}: no extractable text")
            if ImageOps.grayscale(image).getextrema()[0]>=250: issue(label,f"Page {i+1}: blank rendered page")
            # Native A4 PDF: page 1 is full bleed; body text must not cross side margins.
            if kind=="native-pdf":
                if abs(p.rect.width-595.28)>2 or abs(p.rect.height-841.89)>2: issue(label,f"Page {i+1}: not A4")
                if i:
                    mm=72/25.4
                    body=[s for s in spans if s["bbox"][1]>20*mm and s["bbox"][3]<280*mm]
                    bad=[s["text"][:80] for s in body if s["bbox"][0]<19.5*mm or s["bbox"][2]>190.5*mm]
                    if bad: issue(label,f"Page {i+1}: body outside horizontal margins: "+str(bad[:3]))
            if kind=="office-pptx" and abs(p.rect.width/p.rect.height-16/9)>.015: issue(label,f"Page {i+1}: slide is not 16:9")
            entry["pages"].append({"page":i+1,"width_pt":round(p.rect.width,2),"height_pt":round(p.rect.height,2),"text_spans":len(spans),"image":str((folder/name).relative_to(OUT))})
    full=" ".join(" ".join(all_text).split())
    if kind!="infographic-pdf":
        if "PILOTO" not in full: issue(label,"Missing pilot identification")
        if expect_marker and "MARCADOR_RESERVADO_PILOTO" not in full: issue(label,"Missing reserved marker")
        if not expect_marker and "MARCADOR_RESERVADO_PILOTO" in full: issue(label,"Reserved marker in student document")
        if expect_table:
            for token in ("1.200,00","84,00","1.284,00"):
                if token not in full: issue(label,"Missing table value: "+token)
        if exercise and any(s in full for s in ("1.200 euros","84 euros","1.284 euros")): issue(label,"Exercise reveals calculated amounts")
    report["documents"].append(entry)
def office_pdf(data,label,ext):
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        f=tmp/("document."+ext)
        f.write_bytes(data)
        target=tmp/"converted"
        target.mkdir()
        run=subprocess.run(["libreoffice","-env:UserInstallation="+(tmp/"profile").as_uri(),"--headless","--convert-to","pdf","--outdir",str(target),str(f)],capture_output=True,text=True,timeout=90)
        pdf=target/"document.pdf"
        if run.returncode or not pdf.is_file(): raise RuntimeError("LibreOffice failed: "+run.stderr[-1000:])
        return pdf.read_bytes()
def sheets():
    for offset in range(0,len(thumbs),12):
        batch=thumbs[offset:offset+12]
        canvas=Image.new("RGB",(1200,4*310),"#e8edf1")
        draw=ImageDraw.Draw(canvas)
        for k,(label,image) in enumerate(batch):
            x=(k%3)*400;y=(k//3)*310
            thumb=ImageOps.contain(image,(380,272))
            canvas.paste(thumb,(x+(400-thumb.width)//2,y+5))
            draw.text((x+8,y+280),label.encode("ascii","replace").decode()[:61],fill="#103b62")
        canvas.save(OUT/f"contact-{offset//12+1:03}.png")
try:
    result=json.loads((SRC/"resultado.json").read_text(encoding="utf-8"))
    if result.get("status")!="PASS": raise ValueError("Pilot integration did not pass")
    for audience in ("alumnado","profesorado"):
        with zipfile.ZipFile(SRC/(audience+".zip")) as z:
            checked_entries(z)
            manifest=json.loads(z.read("MANIFIESTO.json"))
            if manifest["audience"]!=audience: raise ValueError("Audience mismatch")
            for f in manifest["entries"]:
                n=f["file"]
                raw=z.read(n)
                label=audience+"_"+n
                reserved=audience=="profesorado"
                task=f["resource"]
                exercise=task in ("activities","case")
                if n.endswith(".pdf"):
                    render_pdf(raw,label,"native-pdf",reserved,not exercise,exercise)
                elif n.endswith((".docx",".pptx")):
                    ext=n.rsplit(".",1)[1]
                    render_pdf(office_pdf(raw,label,ext),label,"office-"+ext,reserved,not exercise,exercise)
                elif task=="infographic":
                    with zipfile.ZipFile(io.BytesIO(raw)) as inf:
                        checked_entries(inf)
                        pdf_names=[p for p in inf.namelist() if p.endswith(".pdf")]
                        if len(pdf_names)!=1: raise ValueError("Missing infographic collection")
                        render_pdf(inf.read(pdf_names[0]),label+"_collection","infographic-pdf")
                        for p in sorted(n for n in inf.namelist() if n.startswith("PNG/") and n.endswith(".png")):
                            image=Image.open(io.BytesIO(inf.read(p))).convert("RGB")
                            if image.size!=(1920,1080): issue(label,p+": dimensions not 1920x1080")
                            if ImageOps.grayscale(image).getextrema()[0]>=250: issue(label,p+": blank infographic")
                            target=OUT/"infographics"/Path(p).name
                            target.parent.mkdir(exist_ok=True)
                            image.save(target)
                            thumbs.append((p,image.copy()))
    if not report["documents"]: raise ValueError("No documents audited")
    report["status"]="PASS_AUTOMATED" if not report["issues"] else "FAIL"
except Exception as e:
    issue("audit",str(e))
finally:
    sheets()
    report["rendered_pages"]=sum(len(d["pages"]) for d in report["documents"])
    (OUT/"informe-editorial.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({"status":report["status"],"documents":len(report["documents"]),"pages":report["rendered_pages"],"issues":report["issues"]},ensure_ascii=False,indent=2))
sys.exit(0 if report["status"]=="PASS_AUTOMATED" else 1)
