"""Resolve content/ko/usage.src.txt (flag | start of official text | Korean) to content/ko/usage.json
keyed by the exact official usage text. A line that matches nothing in the reference is an error."""
import json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
pairs = set()
for f in sorted((ROOT / "data/cli").glob("*.json")):
    t = json.loads(f.read_text())
    pairs |= {(x[0], x[4]) for c in t["cmds"] for x in c["f"]} | {(x[0], x[4]) for x in t["pool"]}
out, bad = {}, []
for n, line in enumerate((ROOT / "content/ko/usage.src.txt").read_text().splitlines(), 1):
    if not line.strip() or line.startswith("#"):
        continue
    flag, start, ko = line.split("|", 2)
    hits = [u for f, u in pairs if f == flag and u.startswith(start)]
    if not hits:
        bad.append(f"line {n}: {flag} | {start[:50]}")
    for u in hits:
        if u in out and out[u] != ko:
            bad.append(f"line {n}: two notes for the same text ({flag})")
        out[u] = ko
texts = {u for _, u in pairs}
for f in sorted((ROOT / "content/ko/usage.d").glob("*.json")):   # bulk notes keyed by the exact official text
    for u, ko in json.loads(f.read_text()).items():
        if u not in texts:
            bad.append(f"{f.name}: text not in the reference: {u[:60]}")
        out.setdefault(u, ko)
(ROOT / "content/ko/usage.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True))
print(f"{len(out)} usage texts with a Korean note; {len(bad)} unmatched")
print("\n".join(bad))
sys.exit(1 if bad else 0)
