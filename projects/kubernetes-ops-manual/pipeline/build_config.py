"""Configuration file types (KubeletConfiguration, kubeadm ClusterConfiguration, kubeconfig, ...) from the
generated config API reference in kubernetes/website -> the same kind/field shape build_api.py writes."""
import html, os, re
from collections import deque
from pathlib import Path

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))
DIR = CACHE / "src/website/content/en/docs/reference/config-api"
SEC = re.compile(r"^## `([^`]+)`\s+\{#[^}]+\}\s*$", re.M)
ROW = re.compile(r"<tr><td><code>([^<]+)</code>(\s*<B>\[Required\]</B>)?<br/>(.*?)</td>\s*<td>(.*?)</td>\s*</tr>", re.S)
EMBED = re.compile(r"\(Members of <code>([^<]+)</code> are embedded into this type\.\)")


def text(fragment):
    t = re.sub(r"</p>\s*<p>|<br\s*/?>|</li>\s*<li>", "\n", fragment)
    t = re.sub(r"<li>", "- ", t)
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"[ \t]*\n[ \t]*", "\n", html.unescape(t)).strip()


def parse(path):
    md = path.read_text()
    marks = list(SEC.finditer(md))
    defs, ids = {}, {}
    for i, m in enumerate(marks):
        body = md[m.end(): marks[i + 1].start() if i + 1 < len(marks) else len(md)]
        head, _, table = body.partition("<table")
        head = re.sub(r"\*\*Appears in:\*\*.*?(?=<p>|\Z)", "", head, flags=re.S)
        d = {"d": text(head), "t": "object", "p": {}, "_embed": []}
        for name, req, typ, desc in ROW.findall(table):
            if name in ("apiVersion", "kind") and "<p>" not in desc:
                ids.setdefault(m.group(1), {})[name] = text(desc)
                d["p"][name] = {"t": "string", "d": f"고정 값: {text(desc)}", "q": 1}
                continue
            em = EMBED.search(desc)
            if em:
                d["_embed"].append((name, em.group(1)))
                continue
            node = {"t": text(typ) or "object"}
            if text(desc):
                node["d"] = text(desc)
            if req:
                node["q"] = 1
            d["p"][name] = node
        defs[m.group(1)] = d
    for d in defs.values():           # inline embedded members
        for name, target in d.pop("_embed"):
            d["p"].update(defs.get(target, {}).get("p", {}))
    for d in defs.values():           # link local type references
        for node in d["p"].values():
            base = re.sub(r"^(\[\]|map\[string\])+", "", node["t"])
            if base in defs and defs[base]["p"]:
                node["r"] = base
    kinds = []
    for name, idv in ids.items():
        if "apiVersion" not in idv:
            continue
        group, _, version = idv["apiVersion"].rpartition("/")
        used, todo = {}, deque([name])
        while todo:
            n = todo.popleft()
            if n in used:
                continue
            used[n] = defs[n]
            todo.extend(c["r"] for c in defs[n]["p"].values() if "r" in c)
        kinds.append({"pack": "config", "gvk": [group, version, idv.get("kind", name)], "desc": defs[name]["d"], "scope": "File",
                      "plural": "", "file": path.name, "root": name, "defs": used})
    return kinds


def config_kinds():
    out = []
    for f in sorted(DIR.glob("*.md")):
        if f.name != "_index.md":
            out += parse(f)
    return out


if __name__ == "__main__":
    for k in config_kinds():
        print("/".join(k["gvk"]), len(k["defs"]), sum(len(d["p"]) for d in k["defs"].values()))
