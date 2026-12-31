"""Extract the stat blocks of SRD 5.2.1 (CC-BY-4.0) from the PDF.

Usage: python3 extract.py SRD_CC_v5.2.1.pdf OUTDIR
Writes OUTDIR/monsters.txt (column-ordered text of document pages 257 to 364) and OUTDIR/blocks.json.
Needs pdftotext (poppler). Run structure.py next.
"""
import subprocess,sys,os
pdf=sys.argv[1]
outdir=sys.argv[2]
os.makedirs(outdir,exist_ok=True)
out=[]
for p in range(257,365):
    for x in (0,297):
        t=subprocess.run(["pdftotext","-f",str(p),"-l",str(p),"-x",str(x),"-y","0","-W","297","-H","783","-layout",pdf,"-"],capture_output=True,text=True).stdout
        out.append(f"\n#### PAGE {p} COL {x}\n"+t)
open(os.path.join(outdir,"monsters.txt"),"w").write("".join(out))

import re, json, os, sys
lines = open(os.path.join(outdir,"monsters.txt")).read().split("\n")
clean=[]
for l in lines:
    if re.match(r"^\s*\d{3}\s+System Reference Document", l) or l.startswith("####"):
        continue
    clean.append(l.strip())
SIZE = r"(Tiny|Small|Medium|Large|Huge|Gargantuan)"
size_re = re.compile(rf"^{SIZE}( or {SIZE})? [A-Z][\w ]*(\([^)]*\))?, [A-Z][\w ]*$|^{SIZE}( or {SIZE})? [A-Z].*,\s*(Unaligned|Lawful|Neutral|Chaotic|Any|Evil|Good).*$")
starts=[]
for i,l in enumerate(clean):
    if size_re.match(l) and i+1 < len(clean):
        # AC must appear within next 3 lines
        if any(re.match(r"^AC \d+", clean[j]) for j in range(i+1,min(i+4,len(clean)))):
            starts.append(i)
blocks=[]
for k,s in enumerate(starts):
    e = starts[k+1] if k+1<len(starts) else len(clean)
    # name is line before size (skip blank)
    j=s-1
    while j>=0 and clean[j]=="": j-=1
    name=clean[j]
    blocks.append((name,clean[s:e-1 if False else e]))
print(len(blocks))
out=[]
for name,bl in blocks:
    text="\n".join(bl)
    m=re.search(r"CR (\d+(?:/\d+)?) \((?:XP )?([\d,]+)(?: XP)?(?:, or ([\d,]+) in lair)?; PB \+(\d)\)",text)
    if not m: 
        print("NO CR",name); continue
    # trim body after CR line to the next block's name artefact: the block text also includes next name line (last non-empty line before next start) - remove trailing name
    out.append(dict(name=name,text=text,cr=m.group(1),xp=int(m.group(2).replace(",","")),xp_lair=int(m.group(3).replace(",","")) if m.group(3) else None,pb=int(m.group(4))))
json.dump(out,open(os.path.join(outdir,"blocks.json"),"w"),indent=1)
print(len(out))
import collections
print([o["name"] for o in out][:40])
