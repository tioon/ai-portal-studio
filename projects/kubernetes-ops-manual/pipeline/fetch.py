"""Download the pinned client binaries, verify SHA-256 against the publisher's checksum file, unpack."""
import hashlib, json, os, subprocess, sys, urllib.request
from pathlib import Path
from versions import TOOLS

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))


def get(url, dest):
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".part")
        subprocess.run(["curl", "-fsSL", "--retry", "3", "-o", str(tmp), url], check=True)
        tmp.rename(dest)
    return dest


def main():
    out = {}
    for name, (ver, url, sumurl, inner) in TOOLS.items():
        d = CACHE / "tools" / name / ver
        fname = url.rsplit("/", 1)[1]
        arc = get(url, d / fname)
        sums = get(sumurl, d / "checksum.txt").read_text()
        digest = hashlib.sha256(arc.read_bytes()).hexdigest()
        if digest not in sums:
            sys.exit(f"{name}: sha256 {digest} not in {sumurl}")
        ex = d / "x"
        if not ex.exists():
            ex.mkdir()
            if fname.endswith((".tar.gz", ".zip")):
                subprocess.run(["bsdtar", "-xf", str(arc), "-C", str(ex)], check=True)
            else:
                (ex / name).write_bytes(arc.read_bytes())
        for p in ex.rglob("*"):
            if p.is_file() and p.suffix == "":
                p.chmod(0o755)
        out[name] = {"version": ver, "url": url, "sha256": digest, "dir": str(ex)}
        print(name, ver, digest[:16], "ok")
    (CACHE / "tools.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
