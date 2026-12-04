"""Download the pinned reference text (generated CLI docs, OpenAPI specs, CRD manifests) into the cache."""
import json, os, re, subprocess, sys, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from versions import SOURCES, CRDS

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))


def gh(path, jq):
    return subprocess.run(["gh", "api", path, "--jq", jq], check=True, capture_output=True, text=True).stdout


def pull(key, repo, ref, pattern):
    sha = gh(f"repos/{repo}/commits/{urllib.parse.quote(ref, safe='')}", ".sha").strip()
    tree = gh(f"repos/{repo}/git/trees/{sha}?recursive=1", '.tree[] | select(.type=="blob") | .path').splitlines()
    paths = [p for p in tree if re.search(pattern, p)]
    root = CACHE / "src" / key

    def one(p):
        dest = root / p
        if dest.exists() and dest.stat().st_size:
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        url = f"https://raw.githubusercontent.com/{repo}/{sha}/{urllib.parse.quote(p)}"
        subprocess.run(["curl", "-fsSL", "--retry", "4", "-o", str(dest), url], check=True)

    with ThreadPoolExecutor(12) as ex:
        list(ex.map(one, paths))
    print(f"{key:20} {repo}@{ref} {sha[:10]} {len(paths)} files")
    return {"repo": repo, "ref": ref, "commit": sha, "files": sorted(paths)}


def main():
    only = set(sys.argv[1:])
    f = CACHE / "sources.json"
    out = json.loads(f.read_text()) if f.exists() else {}
    for key, (repo, ref, pat) in SOURCES.items():
        if not only or key in only:
            out[key] = pull(key, repo, ref, pat)
    for key, (title, repo, ref, pat) in CRDS.items():
        if not only or key in only:
            out["crd:" + key] = {**pull("crd-" + key, repo, ref, pat), "title": title}
    f.write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
