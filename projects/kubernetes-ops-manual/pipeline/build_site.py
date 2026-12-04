"""Link the hand-written Korean layer to the generated reference and write data/site.json.

content/cards.json        operations cards (Korean). Every flag they mention is checked against the reference.
content/ko/short.json     {"kubectl get": "한국어 한 줄"}            - command must exist
content/ko/usage.json     {"<official English usage text>": "한국어"} - text must exist verbatim in the reference
content/ko/kinds.json     {"Deployment": "한국어 한 줄"}             - kind must exist
Entries that do not match the reference are dropped and reported, never shown.
"""
import datetime, json, os, re, shlex, sys
from pathlib import Path
from versions import AS_OF, K8S, TOOLS, CRDS

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data"
CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))
FLAG = re.compile(r"^(--[A-Za-z][\w.\-]*|-[A-Za-z])(?:=.*)?$")


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def main():
    tools = {}
    for f in sorted((OUT / "cli").glob("*.json")):
        t = json.loads(f.read_text())
        tools[t["tool"]] = {c["p"]: {x[0] for x in c["f"]} | {x[1] for x in c["f"] if x[1]} |
                            {t["pool"][i][0] for i in c["i"]} | {t["pool"][i][1] for i in c["i"] if t["pool"][i][1]}
                            for c in t["cmds"]}
    partial = {t["tool"] for t in json.loads((OUT / "cli-index.json").read_text()) if t.get("partial")}
    usages = set()
    for f in sorted((OUT / "cli").glob("*.json")):
        t = json.loads(f.read_text())
        usages |= {x[4] for c in t["cmds"] for x in c["f"]} | {x[4] for x in t["pool"]}
    res = json.loads((OUT / "res-index.json").read_text())
    kinds = {r[2] for p in res for r in p["rows"]}

    def resolve(tokens):
        """tokens of one simple command -> (command path or None, flags used)"""
        if not tokens or tokens[0] not in tools:
            return None, []
        cmds = tools[tokens[0]]
        path, i = tokens[0], 1
        while i < len(tokens) and f"{path} {tokens[i]}" in cmds:
            path = f"{path} {tokens[i]}"; i += 1
        flags = []
        for tok in tokens[i:]:
            if tok == "--":
                break
            m = FLAG.match(tok)
            if m:
                flags.append(m.group(1))
        return path, flags

    def segments(line):
        try:
            toks = shlex.split(line, comments=False, posix=True)
        except ValueError:
            toks = line.split()
        seg, out = [], []
        for t in toks:
            if t in ("|", "&&", "||", ";"):
                out.append(seg); seg = []
            else:
                seg.append(t)
        out.append(seg)
        return [s[1:] if s and s[0] == "sudo" else s for s in out if s]

    src = load(ROOT / "content/cards.json", {"categories": [], "scenarios": [], "cards": []})
    confirmed, unconfirmed, outside = 0, [], set()
    for card in src["cards"]:
        primary, bad = [], []
        lines = [card["command"]] + [e["code"] for e in card.get("examples", [])]
        for line in lines:
            for seg in segments(line.replace("\\\n", " ")):
                path, flags = resolve(seg)
                if path is None:
                    if seg[0] in ("crictl", "etcdctl", "etcdutl", "kustomize", "minikube", "kind", "ctr", "nerdctl"):
                        outside.add(seg[0])
                    continue
                if path not in primary:
                    primary.append(path)
                for fl in ([] if seg[0] in partial else flags):
                    if fl in tools[seg[0]][path]:
                        confirmed += 1
                    else:
                        bad.append(f"{path} {fl}")
        allflags = set().union(*(tools[p.split()[0]][p] for p in primary)) if primary else set()
        for o in card.get("options", []):
            fl = [m.group(1) for m in (FLAG.match(t) for t in o["flag"].split()) if m]
            if fl and primary and not any(p.split()[0] in partial for p in primary):
                o["ok"] = all(x in allflags for x in fl)
                if o["ok"]:
                    confirmed += len(fl)
                else:
                    bad += [f"{primary[0]} {x}" for x in fl if x not in allflags]
        card["cmds"] = primary
        if bad:
            card["unconfirmed"] = sorted(set(bad))
            unconfirmed += [f"{card['id']}: {b}" for b in sorted(set(bad))]

    dropped = []
    short = {k: v for k, v in load(ROOT / "content/ko/short.json", {}).items() if any(k in c for c in tools.values()) or dropped.append(f"short: {k}")}
    usage = {k: v for k, v in load(ROOT / "content/ko/usage.json", {}).items() if k in usages or dropped.append(f"usage: {k[:60]}")}
    kind = {k: v for k, v in load(ROOT / "content/ko/kinds.json", {}).items() if k in kinds or dropped.append(f"kind: {k}")}

    sources = load(CACHE / "sources.json", {})
    cli = json.loads((OUT / "cli-index.json").read_text())
    meta = {
        "generated": datetime.date.today().isoformat(), "as_of": AS_OF, "k8s": K8S,
        "versions": {"kubernetes": K8S, "helm": TOOLS["helm"][0], **{k: v[2] for k, v in CRDS.items()}},
        "sources": {k: {"repo": v["repo"], "ref": v["ref"], "commit": v["commit"], "files": len(v["files"])} for k, v in sources.items()},
        "counts": {"commands": sum(len(t["rows"]) for t in cli), "flags": sum(r[2] for t in cli for r in t["rows"]),
                   "examples": sum(r[3] for t in cli for r in t["rows"]),
                   "kinds": sum(len(p["rows"]) for p in res), "fields": sum(r[6] for p in res for r in p["rows"]),
                   "cards": len(src["cards"]), "ko_short": len(short), "ko_usage": len(usage), "ko_kinds": len(kind),
                   "usage_texts": len(usages), "card_flags_confirmed": confirmed},
        "card_flags_unconfirmed": unconfirmed, "cards_outside_pack": sorted(outside), "ko_dropped": dropped,
    }
    site = {"meta": meta, "categories": src["categories"], "scenarios": src["scenarios"], "cards": src["cards"],
            "ko": {"short": short, "usage": usage, "kinds": kind}}
    (OUT / "site.json").write_text(json.dumps(site, ensure_ascii=False, separators=(",", ":")))
    print(json.dumps(meta["counts"], ensure_ascii=False))
    print(f"card flags unconfirmed: {len(unconfirmed)}; tools outside the pack: {sorted(outside)}; ko dropped: {len(dropped)}")
    for u in unconfirmed + dropped:
        print("  ", u)
    return 1 if dropped else 0


if __name__ == "__main__":
    sys.exit(main())
