"""Turn OUTDIR/blocks.json into OUTDIR/structured.json: one record per stat block with
name, cr, xp, xp_lair, pb, ac, hp, defenses and the action lists as {name, desc}.

Usage: python3 structure.py OUTDIR
"""
import re, json, os, sys
outdir=sys.argv[1]
blocks=json.load(open(os.path.join(outdir,"blocks.json")))
DAMAGE_TYPES = {"Acid","Bludgeoning","Cold","Fire","Force","Lightning","Necrotic","Piercing","Poison","Psychic","Radiant","Slashing","Thunder"}
HEAD = ["Traits","Actions","Bonus Actions","Reactions","Legendary Actions","Lair Actions"]
def dehyph(t):
    return re.sub(r"(\w)-\n(\w)", r"\1\2", t)
def split_entries(lines):
    """lines of a section -> list of (name, desc). Entry starts at a line 'Name. ' / 'Name (cost). ' where Name is Capitalised words and previous line ended a sentence or is first."""
    entries=[]
    cur=None
    for l in lines:
        if not l: continue
        m=re.match(r"^([A-Z][A-Za-z'’ /\-]{0,40}?(?: \([^)]{1,40}\))?)\. (.*)$",l)
        prev_end = cur is None or re.search(r"[.!?:)]$",cur[1].rstrip()) is not None
        is_start = bool(m) and prev_end and not re.match(r"^(Hit|Failure|Success|Miss|Hit or Miss|Failure or Success)\b",m.group(1)) and not m.group(1).split(" ")[0] in ("The",) and not re.search(r"\b(damage|Damage)$",m.group(1)) and m.group(1).split(" ")[0] not in DAMAGE_TYPES 
        if is_start:
            cur=[m.group(1),m.group(2)]
            entries.append(cur)
        elif cur is not None:
            cur[1]=cur[1]+"\n"+l
        else:
            cur=["",l]; entries.append(cur)
    return [dict(name=n,desc=dehyph(d).replace("\n"," ")) for n,d in entries]
res=[]
for bi,b in enumerate(blocks):
    nxt=blocks[bi+1]["name"] if bi+1<len(blocks) else None
    if nxt:
        t=b["text"].rstrip()
        while t.endswith(nxt): t=t[:-len(nxt)].rstrip()
        b=dict(b,text=t)
    L=[x for x in b["text"].split("\n")]
    ac=int(re.search(r"^AC (\d+)",b["text"],re.M).group(1))
    hp=int(re.search(r"^HP (\d+)",b["text"],re.M).group(1))
    # sections
    sec={}
    cur=None
    pre=[]
    for l in L:
        if l in HEAD:
            cur=l; sec[cur]=[]; continue
        if cur is None: pre.append(l)
        else: sec[cur].append(l)
    # truncate the last section at trailing next-name noise: cut lines after last blank gap followed by a 'Name' alone? keep
    pretext=dehyph("\n".join(pre))
    def field(label):
        m=re.search(rf"^{label} (.*?)(?=^\S[^\n]*? \S|\Z)",pretext,re.M|re.S)
        return None
    def get(label):
        # value runs until the next known label line
        labels=["Skills","Vulnerabilities","Resistances","Immunities","Senses","Languages","CR","Gear","Saving"]
        m=re.search(rf"^{label} (.*)$",pretext,re.M)
        if not m: return ""
        i=m.start()
        rest=pretext[m.end():].split("\n")[1:]
        val=m.group(1)
        for r in rest:
            if re.match(r"^(Skills|Vulnerabilities|Resistances|Immunities|Senses|Languages|CR|Gear|Speed|AC|HP|Str|Int|MOD)\b",r) or r=="" : break
            val+=" "+r.strip()
        return val.replace("\n"," ")
    d=dict(name=b["name"],cr=b["cr"],xp=b["xp"],xp_lair=b["xp_lair"],pb=b["pb"],ac=ac,hp=hp,
           vulnerabilities=get("Vulnerabilities"),resistances=get("Resistances"),immunities=get("Immunities"),
           size_type=[l for l in L if re.match(rf"^{'(Tiny|Small|Medium|Large|Huge|Gargantuan)'}",l)][0])
    for h,key in [("Traits","traits"),("Actions","actions"),("Bonus Actions","bonus_actions"),("Reactions","reactions"),("Legendary Actions","legendary_actions"),("Lair Actions","lair_actions")]:
        ents=split_entries(sec.get(h,[]))
        d[key]=ents
    # save mods
    d["stats_raw"]="\n".join(l for l in pre if re.match(r"^(Str|Int)",l))
    res.append(d)
json.dump(res,open(os.path.join(outdir,"structured.json"),"w"),indent=1,ensure_ascii=False)
print(len(res))
