"""Read proportional memory of a same-user Linux process tree; no modifications."""
import argparse
import json
from pathlib import Path
import os

def sample(root, proc=Path("/proc")):
    parents={}
    for entry in proc.iterdir():
        if not entry.name.isdecimal():
            continue
        try:
            if entry.stat().st_uid != os.getuid():
                continue
            stat=(entry/"stat").read_text().rsplit(")",1)[1].split()
            parents[int(entry.name)]=int(stat[1])
        except (OSError,ValueError,IndexError):
            continue
    if root not in parents:
        raise ValueError("Proceso inexistente o de otro usuario")
    selected={root}
    while True:
        expanded=selected|{pid for pid,parent in parents.items() if parent in selected}
        if expanded==selected:
            break
        selected=expanded
    total=0
    missing=[]
    details=[]
    for pid in sorted(selected):
        try:
            line=next(x for x in (proc/str(pid)/"smaps_rollup").read_text().splitlines() if x.startswith("Pss:"))
            amount=int(line.split()[1])
            name=(proc/str(pid)/"comm").read_text().strip()
            total+=amount
            details.append({"pid":pid,"name":name,"pss_kib":amount})
        except (OSError,StopIteration,ValueError):
            missing.append(pid)
    return {"schema":"fp360.app-memory.v1","pid":root,"processes":len(selected),"pss_kib":total,"complete":not missing,"missing":missing,"details":details}
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("pid",type=int)
    args=parser.parse_args()
    if args.pid<=0 or os.getuid()==0:
        parser.error("Use PID positivo como usuario normal")
    print(json.dumps(sample(args.pid)))
