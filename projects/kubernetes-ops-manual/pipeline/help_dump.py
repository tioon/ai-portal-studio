"""Run `<tool> ... --help` over the verified official client binaries (fetch.py) and keep the raw text in the cache.
Nothing here contacts a cluster or a runtime: only help output is requested. build_cli.py parses the saved text."""
import json, os, re, subprocess, sys
from pathlib import Path
from versions import TOOLS

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))
BIN = {"etcdctl": ("etcd", "etcd-{v}-darwin-arm64/etcdctl"), "etcdutl": ("etcd", "etcd-{v}-darwin-arm64/etcdutl"),
       "crictl": ("crictl", "crictl"), "kustomize": ("kustomize", "kustomize")}
SECTION = re.compile(r"^(?:[A-Z][\w -]*[Cc]ommands|COMMANDS):?\s*$")


def run(binary, args):
    r = subprocess.run([str(binary), *args], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL)
    return r.stdout if r.stdout.strip() else r.stderr


def children(text):
    out, on = [], False
    for line in text.splitlines():
        if SECTION.match(line.strip()) and not line.startswith("   "):
            on = True
            continue
        if on:
            m = re.match(r"^\s{2,}([a-z][\w-]*)(?:,\s*[\w, -]+?)?\s+\S", line)
            if m:
                out.append(m.group(1))
            elif line.strip() and not line.startswith(" "):
                on = False
    return [c for c in out if c not in ("help", "h")]


def main():
    for tool, (pkg, rel) in BIN.items():
        ver = TOOLS[pkg][0]
        binary = CACHE / "tools" / pkg / ver / "x" / rel.format(v=ver)
        out = CACHE / "help" / tool
        out.mkdir(parents=True, exist_ok=True)
        pages, todo = {}, [[]]
        while todo:
            path = todo.pop(0)
            text = run(binary, [*path, "--help"])
            pages[" ".join([tool, *path])] = text
            if len(path) < 4:
                todo += [[*path, c] for c in children(text)]
        if tool == "etcdctl":
            pages[f"{tool} options"] = run(binary, ["options"])
        (out / "pages.json").write_text(json.dumps({"version": ver, "pages": pages}, indent=0))
        print(tool, ver, len(pages), "help pages")


if __name__ == "__main__":
    sys.exit(main())
