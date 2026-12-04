"""Turn the published OpenAPI v3 specs and CRD manifests into per-kind field trees.

data/res/<pack>/<group>/<version>/<Kind>.json
    {gvk, desc, scope, plural, verbs, root, defs: {name: {d, p: {field: node}}}}
    node = {t: type text, d: description, q: 1 if required, r: def name (object reference),
            p: {...} inline children (CRDs), e: [enum values], x: default}
data/res-index.json   packs and kinds
data/fields.json      every field name -> where it lives (for field search)
"""
import json, os, re, sys
from collections import deque
from pathlib import Path
import yaml
from versions import K8S, CRDS

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))
OUT = Path(__file__).resolve().parent.parent / "data"
PRE = "#/components/schemas/"


class Loader(yaml.SafeLoader):
    """SafeLoader without the YAML 1.1 '=' value tag, which CRD enum lists use as a plain string."""


Loader.yaml_implicit_resolvers = {k: [(t, r) for t, r in v if t != "tag:yaml.org,2002:value"]
                                  for k, v in yaml.SafeLoader.yaml_implicit_resolvers.items()}


def short(name):
    return name.rsplit(".", 1)[-1]


def ref_of(s):
    if "$ref" in s:
        return s["$ref"][len(PRE):]
    for key in ("allOf", "anyOf", "oneOf"):
        if key in s and len(s[key]) == 1 and "$ref" in s[key][0]:
            return s[key][0]["$ref"][len(PRE):]
    return None


def node(s, required, defs_used):
    """OpenAPI property schema -> compact node."""
    n = {}
    r = ref_of(s)
    if r:
        n["t"], n["r"] = short(r), r
        defs_used.add(r)
    elif s.get("type") == "array":
        it = node(s.get("items", {}), False, defs_used)
        n["t"] = f"[]{it['t']}"
        for k in ("r", "p"):
            if k in it:
                n[k] = it[k]
    elif s.get("type") == "object" or "properties" in s or "additionalProperties" in s:
        if "properties" in s:
            n["t"] = "object"
            req = set(s.get("required", []))
            n["p"] = {k: node(v, k in req, defs_used) for k, v in s["properties"].items()}
        elif isinstance(s.get("additionalProperties"), dict):
            it = node(s["additionalProperties"], False, defs_used)
            n["t"] = f"map[string]{it['t']}"
            for k in ("r", "p"):
                if k in it:
                    n[k] = it[k]
        else:
            n["t"] = "object"
    else:
        t = s.get("type") or ("int-or-string" if s.get("x-kubernetes-int-or-string") else "any")
        n["t"] = f"{t} ({s['format']})" if s.get("format") and s["format"] not in ("int32", "int64", "double") else t
    if s.get("description"):
        n["d"] = s["description"].strip()
    if required:
        n["q"] = 1
    if s.get("enum"):
        n["e"] = s["enum"]
    if "default" in s and s["default"] not in ({}, [], "", None):
        n["x"] = s["default"]
    return n


def walk(n, path, visit):
    for k, c in (n.get("p") or {}).items():
        sub = f"{path}.{k}" if path else k
        visit(sub, k, c)
        walk(c, sub, visit)


def builtin():
    spec_dir = CACHE / "src/openapi/api/openapi-spec/v3"
    kinds = {}
    for f in sorted(spec_dir.glob("*.json")):
        doc = json.loads(f.read_text())
        schemas = doc.get("components", {}).get("schemas", {})
        res = {}
        for path, ops in doc.get("paths", {}).items():
            parts = path.strip("/").split("/")
            for verb, op in ops.items():
                if not isinstance(op, dict) or "x-kubernetes-group-version-kind" not in op:
                    continue
                g = op["x-kubernetes-group-version-kind"]
                key = (g["group"], g["version"], g["kind"])
                if "{name}" in parts and parts[-1] != "{name}":
                    continue  # subresource (status, scale, log, ...) reported under the parent below
                plural = parts[parts.index("{name}") - 1] if "{name}" in parts else parts[-1]
                r = res.setdefault(key, {"plural": plural, "ns": False, "verbs": set(), "sub": set()})
                r["ns"] = r["ns"] or "{namespace}" in parts
                r["verbs"].add(op.get("x-kubernetes-action", verb))
        for path in doc.get("paths", {}):
            parts = path.strip("/").split("/")
            if "{name}" in parts and parts[-1] != "{name}" and "watch" not in parts and not parts[-1].startswith("{"):
                plural = parts[parts.index("{name}") - 1]
                for r in res.values():
                    if r["plural"] == plural:
                        r["sub"].add(parts[-1])
        for name, s in schemas.items():
            for g in s.get("x-kubernetes-group-version-kind", []):
                key = (g["group"], g["version"], g["kind"])
                if key in res and key not in kinds and "properties" in s:
                    kinds[key] = (name, schemas, res[key])
    out = []
    for (group, version, kind), (root, schemas, r) in sorted(kinds.items()):
        if kind.endswith("List") or kind in ("DeleteOptions", "WatchEvent", "Status"):
            continue
        defs, todo = {}, deque([root])
        while todo:
            name = todo.popleft()
            if name in defs or name not in schemas:
                continue
            used = set()
            s = schemas[name]
            n = node({"type": "object", "properties": s.get("properties", {}), "required": s.get("required", [])}, False, used) \
                if "properties" in s else node(s, False, used)
            d = {"d": (s.get("description") or "").strip(), "t": n["t"]}
            if "p" in n:
                d["p"] = n["p"]
            defs[name] = d
            todo.extend(sorted(used))
        out.append({"pack": "core", "gvk": [group, version, kind], "desc": defs[root]["d"], "scope": "Namespaced" if r["ns"] else "Cluster",
                    "plural": r["plural"], "verbs": sorted(r["verbs"]), "sub": sorted(r["sub"]), "root": root, "defs": defs})
    return out


def crds(key):
    out = []
    for f in sorted((CACHE / "src" / f"crd-{key}").rglob("*.yaml")):
        for doc in yaml.load_all(f.read_text(), Loader=Loader):
            if not isinstance(doc, dict) or doc.get("kind") != "CustomResourceDefinition":
                continue
            spec = doc["spec"]
            for v in spec["versions"]:
                if not v.get("served", True) or "schema" not in v:
                    continue
                s = v["schema"]["openAPIV3Schema"]
                n = node(s, False, set())
                kind = spec["names"]["kind"]
                defs = {kind: {"d": (s.get("description") or "").strip(), "t": "object", "p": n.get("p", {})}}
                out.append({"pack": key, "gvk": [spec["group"], v["name"], kind], "desc": defs[kind]["d"], "scope": spec["scope"],
                            "plural": spec["names"]["plural"], "short": spec["names"].get("shortNames", []),
                            "storage": bool(v.get("storage")), "deprecated": bool(v.get("deprecated")),
                            "cols": [c["name"] for c in v.get("additionalPrinterColumns", [])], "root": kind, "defs": defs})
    return out


def first_sentence(text):
    t = " ".join((text or "").split())
    m = re.match(r"(.{20,}?[.!?])(\s|$)", t)
    return (m.group(1) if m else t)[:240]


def main():
    src = json.loads((CACHE / "sources.json").read_text())
    packs = [{"id": "core", "title": f"Kubernetes {K8S}", "repo": "kubernetes/kubernetes", "ref": K8S,
              "commit": src["openapi"]["commit"], "path": "api/openapi-spec/v3", "kinds": builtin()}]
    for key, (title, repo, ref, _) in CRDS.items():
        packs.append({"id": key, "title": title, "repo": repo, "ref": ref, "commit": src["crd:" + key]["commit"],
                      "files": src["crd:" + key]["files"], "kinds": crds(key)})
    from build_config import config_kinds
    packs.append({"id": "config", "title": "설정 파일", "repo": "kubernetes/website", "ref": K8S, "commit": src["website"]["commit"],
                  "path": "content/en/docs/reference/config-api", "kinds": [k for k in config_kinds() if not k["gvk"][2].endswith("List")]})
    fields = {}   # name -> [[packIdx, kindIdx, path, type]]
    index = []
    total = 0
    for pi, pack in enumerate(packs):
        rows = []
        for ki, k in enumerate(pack["kinds"]):
            group, version, kind = k["gvk"]
            d = OUT / "res" / pack["id"] / (group or "core") / version
            d.mkdir(parents=True, exist_ok=True)
            (d / f"{kind}.json").write_text(json.dumps(k, ensure_ascii=False, separators=(",", ":")))
            defs = k["defs"]
            # shortest path from the kind root to each definition, then every field once per definition
            paths, todo = {k["root"]: ""}, deque([k["root"]])
            count = 0

            def visit(path, name, c, base=None):
                nonlocal count
                count += 1
                full = f"{base}.{path}" if base else path
                if full.startswith(("status", "metadata.managedFields")) and pack["id"] == "core" and name not in ("phase", "conditions"):
                    pass
                fields.setdefault(name, []).append([pi, ki, full, c["t"]])
                r = c.get("r")
                if r and r in defs and r not in paths:
                    paths[r] = full
                    todo.append(r)
            while todo:
                name = todo.popleft()
                base = paths[name]
                for fname, c in (defs[name].get("p") or {}).items():
                    visit(fname, fname, c, base)
                    walk(c, f"{base}.{fname}" if base else fname, lambda p, n, cc: visit(p, n, cc))
            total += count
            rows.append([group, version, kind, k["plural"], int(k["scope"] == "Namespaced"), first_sentence(k["desc"]), count,
                         k.get("short", []), int(k.get("deprecated", False))])
        meta = {x: pack[x] for x in pack if x != "kinds"}
        index.append({**meta, "rows": rows})
        print(f"{pack['id']:20} {pack['ref']:10} {len(rows):4} kinds")
    (OUT / "res-index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    (OUT / "fields.json").write_text(json.dumps(fields, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(fields)} distinct field names, {total} field paths, fields.json {(OUT / 'fields.json').stat().st_size // 1024} KB")


if __name__ == "__main__":
    sys.exit(main())
