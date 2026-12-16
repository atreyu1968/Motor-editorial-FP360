#!/usr/bin/env python3
"""Build a bundled, offline ADG curriculum from official legislation.
Never infer missing RA/CE. A missing required module prevents publication.
The source is the consolidated BOE text, not a local teaching programme.
"""
import argparse, datetime, hashlib, json, re, urllib.request
from html.parser import HTMLParser
from pathlib import Path

BOE="https://www.boe.es/buscar/act.php?id="
CANARIAS="https://www.gobiernodecanarias.org/educacion/web/formacion_profesional/ensenanzas/implantacion_curriculos/imolantacion-curriculos-lomloe-looifp/"
SOURCES={
 "gb":"BOE-A-2014-2360","gm":"BOE-A-2009-19148",
 "af":"BOE-A-2011-19533","ad":"BOE-A-2011-19531",
 "common":"BOE-A-2023-16889","gbproject":"BOE-A-2024-10683","gmproject":"BOE-A-2024-10684",
 "can2025":"https://www.gobiernodecanarias.org/boc/2025/091/1728.html",
 "can2026":"https://www.gobiernodecanarias.org/boc/2026/043/703.html",
 "opt2025":"BOE-A-2025-14430",
}
# Current professional modules. General education areas of GB and optatives
# require separate curricular structures; they are not fabricated as RA.
COMMON_GM=[("0156","common"),("1664","common"),("1709","common"),("1710","common"),("1708","common"),("1713","can2025")]
COMMON_GS=[("0179","common"),("1665","common"),("1709","common"),("1710","common"),("1708","common")]
CYCLES=[
 ("gb","CFGB Servicios Administrativos",[(f"{n:04d}","gb") for n in range(3001,3007)]+[("3159","can2025"),("3160","can2025")]),
 ("gm","CFGM Gestión Administrativa",[(f"{n:04d}","gm") for n in [437,438,439,440,441,442,443,446,448]]+COMMON_GM),
 ("af","CFGS Administración y Finanzas",[(f"{n:04d}","af") for n in range(647,658)]+COMMON_GS),
 ("ad","CFGS Asistencia a la Dirección",[(f"{n:04d}","ad") for n in [647,648,649,650,651,661,662,663,664,180]]+COMMON_GS),
]
# Reference distribution: Resolution of 30 October 2024 (BOC 13 November).
# Annual module hours are not unit hours; subsequent amendments must be checked.
DISTRIBUTION={
 "gb": [{3001:236,3003:236,3006:66},{3002:302,3005:66,3004:203,3159:66,3160:66}],
 "gm": [{437:173,438:173,439:96,440:206,441:96,156:96,1664:64,1709:96},{442:170,443:202,446:170,448:170,1708:32,1710:96,1713:64}],
 "af": [{647:138,648:64,649:170,650:202,651:170,179:96,1665:64,1709:96},{652:138,653:138,654:138,655:138,656:160,1708:32,1710:96,657:64}],
 "ad": [{647:138,648:64,649:170,650:202,651:170,179:96,1665:64,1709:96},{661:205,662:238,663:173,180:96,1708:32,1710:96,664:64}],
}
class Blocks(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True); self.tag=None; self.buf=[]; self.rows=[]
 def handle_starttag(self,tag,attrs):
  if tag in {"p","h2","h3","h4","h5","h6"}:
   if self.tag: self.flush()
   self.tag=tag;self.buf=[]
  elif tag=="br" and self.tag:self.buf.append(" ")
 def handle_data(self,data):
  if self.tag:self.buf.append(data)
 def handle_endtag(self,tag):
  if tag==self.tag:self.flush()
 def flush(self):
  t=" ".join("".join(self.buf).split())
  if t:
   # Some legacy BOE pages combine module title and code in one paragraph.
   pair=re.match(r"^(M[oó]dulo profesional\s*:.*?)\s+(C[oó]digo\s*:\s*\d{4}\.?)$",t,re.I)
   if pair:self.rows.extend(pair.groups())
   else:self.rows.append(t)
  self.tag=None;self.buf=[]

CODE=re.compile(r"^C[oó]digo\s*:\s*((?:CAN-)?\d{4})\.?$",re.I)
TITLE=re.compile(r"^M[oó]dulo profesional\s*:\s*(.+?)\.?$",re.I)
RA=re.compile(r"^(\d{1,2})(?:\.|(?=\s))\s*(.+)")
CE=re.compile(r"^([a-zñ])\)\s*(.+)",re.I)
RA_HEADER=re.compile(r"^Resultados de aprendizaje y criterios de evaluaci[oó]n[.:]?$",re.I)
CE_HEADER=re.compile(r"\s*Criterios de evaluaci[oó]n\s*[.:]?\s*$",re.I)
STOP=re.compile(r"^(?:CURR[IÍ]CULO B[AÁ]SICO DEL M[ÓO]DULO|\d{1,2}\.\s+.+\(\d{4}\)\.?$|Duraci[oó]n\s*:|Contenidos(?:\s+b[aá]sicos)?\s*[:.]?$|Orientaciones pedag[oó]gicas|M[oó]dulo profesional\s*:|Equivalencia en cr[eé]ditos|ANEXO\b|Espacios y equipamientos)",re.I)
def parse_module(rows,code):
 if code=="PSL":
  # This regional module is published without a numeric code in Annex V.
  idx=next(i for i,t in enumerate(rows) if TITLE.fullmatch(t) and TITLE.fullmatch(t)[1].lower()=="prevención y salud laboral")
  end=next((i for i in range(idx+1,len(rows)) if STOP.match(rows[i]) and rows[i].upper().startswith("CURRÍCULO BÁSICO DEL")),len(rows))
  rows=rows[idx:end];rows.insert(1,"Código: PSL")
 candidates=[]
 for i,s in enumerate(rows):
  c=CODE.fullmatch(s)
  if (not c or c[1]!=code) and not (code=="PSL" and s=="Código: PSL"):continue
  title=next((TITLE.fullmatch(x)[1] for x in reversed(rows[max(0,i-8):i]) if TITLE.fullmatch(x)),None)
  if not title and code in {"3160","1713"}:title={"3160":"Proyecto intermodular de aprendizaje colaborativo","1713":"Proyecto intermodular"}[code]
  if not title:continue
  head=next((j for j in range(i+1,min(i+30,len(rows))) if RA_HEADER.fullmatch(rows[j])),None)
  if head is None:continue
  outcomes=[];contents=[];end=head+1
  for j in range(head+1,len(rows)):
   line=rows[j];end=j
   if STOP.match(line) or CODE.fullmatch(line):break
   r=RA.fullmatch(line);c=CE.fullmatch(line)
   if r:
    if int(r[1])!=len(outcomes)+1:raise ValueError(f"{code}: secuencia RA no consecutiva")
    outcomes.append({"id":"RA"+r[1],"text":CE_HEADER.sub("",r[2]).strip(),"criteria":[]})
   elif c and outcomes:
    r=outcomes[-1];cid=r["id"]+"."+c[1].lower()
    # RD 499/2024 prints two a) criteria in RA5 of 1713. Keep both
    # literal texts; suffix the second identifier solely for internal selection.
    if code=="1713" and cid=="RA5.a" and any(x["id"]==cid for x in r["criteria"]) and c[2].startswith("Se ha transmitido información verbal"):
     cid="RA5.a-2"
    r["criteria"].append({"id":cid,"text":c[2].strip()})
   elif CE_HEADER.fullmatch(line) or not outcomes:continue
   elif line.startswith(("- ","– ","• ")) and outcomes[-1]["criteria"]:
    outcomes[-1]["criteria"][-1]["text"]+=" "+line
   else:
    # Unknown block after RA is not silently discarded: stop only if final RA has CE,
    # and fail when another numbered result/criterion follows before a known boundary.
    if outcomes[-1]["criteria"]:
     following=rows[j+1:j+4]
     if any(RA.fullmatch(x) or CE.fullmatch(x) for x in following):raise ValueError(f"{code}: bloque inesperado dentro de RA/CE: {line[:100]}")
     break
    raise ValueError(f"{code}: texto inesperado antes de CE: {line[:100]}")
  if not outcomes or any(not r["criteria"] for r in outcomes):continue
  if len(outcomes)>30 or any(len(r["criteria"])>30 for r in outcomes):raise ValueError(f"{code}: tamaño incompatible")
  if len({c["id"] for r in outcomes for c in r["criteria"]})!=sum(len(r["criteria"]) for r in outcomes):raise ValueError(f"{code}: CE duplicados")
  # Contents, when present in the official module, are kept as separate blocks.
  start=next((j for j in range(end,min(end+8,len(rows))) if re.match(r"^Contenidos(?:\s+b[aá]sicos)?\s*[:.]?$",rows[j],re.I)),None)
  if start is not None:
   for line in rows[start+1:]:
    if STOP.match(line) or CODE.fullmatch(line):break
    contents.append(line)
  candidates.append({"code":code,"title":title,"outcomes":outcomes,"contents":contents})
 if not candidates:raise ValueError(f"{code}: no se localizaron RA/CE en la fuente oficial")
 # Repeated modules in GB must have identical outcomes or require review.
 first=candidates[0]
 if any(x["outcomes"]!=first["outcomes"] for x in candidates[1:]):raise ValueError(f"{code}: versiones curriculares distintas en la fuente")
 return first

def main():
 ap=argparse.ArgumentParser();ap.add_argument("--out",default="frontend/curriculum-adg.js");ap.add_argument("--cache",type=Path);args=ap.parse_args()
 pages={};provenance={}
 for key,ident in SOURCES.items():
  url=ident if ident.startswith("https://") else ("https://www.boe.es/buscar/doc.php?id="+ident if key in {"gb","gbproject","gmproject","opt2025"} else BOE+ident+"&tn=1")
  if args.cache:
   raw=(args.cache/((key if ident.startswith("https://") else ident)+".html")).read_bytes()
  else:
   req=urllib.request.Request(url,headers={"User-Agent":"MotorEditorialFP360/0.28 (public legislation curriculum catalogue)"})
   with urllib.request.urlopen(req,timeout=60) as r:raw=r.read(30*1024*1024+1)
  if len(raw)>30*1024*1024:raise ValueError("Fuente demasiado grande")
  parser=Blocks();parser.feed(raw.decode("utf-8-sig"));pages[key]=parser.rows
  if key=="gb":
   # Annex I only; the original contains thirteen other titles with repeated codes.
   cutoff=next((i for i,x in enumerate(pages[key]) if re.fullmatch(r"ANEXO II",x,re.I)),len(pages[key]))
   pages[key]=pages[key][:cutoff]
  provenance[key]={"url":url,"sha256":hashlib.sha256(raw).hexdigest()}
 cycles=[]
 for key,title,spec in CYCLES:
  modules=[]
  for code,source in spec:
   item=parse_module(pages[source],code);item["source"]=provenance[source]["url"]
   print(key,code,item["title"],len(item["outcomes"]),sum(len(r["criteria"]) for r in item["outcomes"]),flush=True)
   if code=="0441" and (len(item["outcomes"])!=5 or sum(len(r["criteria"]) for r in item["outcomes"])!=41):raise ValueError("0441: RA/CE no coinciden con la comprobación de referencia 5/41")
   for year,distribution in enumerate(DISTRIBUTION[key],1):
    if int(code) in distribution:
     item["year"]=f"{year}.º";item["hoursAnnual"]=distribution[int(code)]
   if "hoursAnnual" not in item:raise ValueError(f"{key}/{code}: falta distribución de referencia")
   if code=="1713" and any(c["id"]=="RA5.a-2" for r in item["outcomes"] for c in r["criteria"]):item["note"]="El BOE imprime dos criterios a) en RA5; RA5.a-2 identifica internamente el segundo sin alterar su texto."
   modules.append(item)
  # Regional optional modules: Annex II, III and IV, BOC 04/03/2026.
  if key=="gb":
   item=parse_module(pages["can2025"],"PSL")
   item.update(source=provenance["can2025"]["url"],year="1.º",hoursAnnual=33,note="PSL: identificador interno; el currículo autonómico no indica código numérico.")
   modules.append(item)
  else:
   existing={m["code"] for m in modules}
   for code,source,hours in [
     ("0652","af",[34,24,24,56]),("0653","af",[25,30,30,14,25,14]),
     ("0662","ad",[15,15,50,80,78]),("0663","ad",[30,51,35,35,20])]:
    if code in existing:continue
    item=parse_module(pages[source],code)
    if len(item["outcomes"])!=len(hours):raise ValueError(f"{code}: RA de optativa no coinciden con anexo II")
    item.update(code="CAN-"+code+"A",source=provenance[source]["url"],regionalSource=provenance["can2026"]["url"],year="2.º",hoursAnnual=96,optional=True,raHours=dict(zip([r["id"] for r in item["outcomes"]],hours)),note="Optativa de selección parcial de RA. Configurar 96 horas con los RA elegidos por el departamento; no impartir todos los RA de origen.")
    modules.append(item)
   if key in {"gm","ad"}:
    code={"gm":"1820","ad":"1822"}[key]
    item=parse_module(pages["opt2025"],code)
    item.update(code="CAN-"+code,source=provenance["opt2025"]["url"],regionalSource=provenance["can2026"]["url"],year="2.º",hoursAnnual=96,optional=True,note="Optativa completa de 96 horas en Canarias.")
    modules.append(item)
   code="CAN-1711" if key=="gm" else "CAN-1712"
   item=parse_module(pages["can2026"],code)
   item.update(source=provenance["can2026"]["url"],year="2.º",hoursAnnual=96,optional=True)
   modules.append(item)
  cycles.append({"id":key,"title":title,"modules":modules})
 catalog={"schema":"fp360.curriculum.adg.v1","family":"Administración y Gestión","retrieved":datetime.date.today().isoformat(),"scope":"Currículos básicos estatales y módulos autonómicos identificados; ámbitos generales de GB y optativas de diseño propio requieren programación específica","regional":CANARIAS,"sources":provenance,"cycles":cycles}
 out=Path(args.out);out.parent.mkdir(parents=True,exist_ok=True)
 out.write_text("window.FP360ADG="+json.dumps(catalog,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
 print("Catálogo:",len(cycles),"ciclos,",sum(len(c["modules"]) for c in cycles),"entradas de módulo")
if __name__=="__main__":main()
