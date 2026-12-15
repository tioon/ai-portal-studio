#!/usr/bin/env python3
"""Download the official Claude Code docs (markdown) into the local cache.

Source: https://code.claude.com/docs/llms.txt and every page it lists.
The pages stay in the cache: the site publishes names, syntax and Korean notes, not the official text.
Output: $CCM_CACHE/docs/en/**.md, $CCM_CACHE/docs/sources.json
"""
import datetime, hashlib, json, os, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CACHE = Path(os.environ.get("CCM_CACHE", Path.home() / ".cache/claude-code-manual"))
BASE = "https://code.claude.com/docs/"
UA = {"User-Agent": "docs-fetch"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def main():
    out = CACHE / "docs"
    (out / "en").mkdir(parents=True, exist_ok=True)
    index = get(BASE + "llms.txt")
    (out / "llms.txt").write_bytes(index)
    slugs = sorted(set(re.findall(r"docs/en/([^)\s]+\.md)", index.decode())))

    def one(slug):
        data = get(BASE + "en/" + slug)
        path = out / "en" / slug
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return slug, hashlib.sha256(data).hexdigest()

    with ThreadPoolExecutor(6) as pool:
        files = dict(pool.map(one, slugs))
    meta = {"base": BASE, "fetched": datetime.date.today().isoformat(), "files": files}
    (out / "sources.json").write_text(json.dumps(meta, indent=1))
    print(f"{len(files)} pages -> {out}")


if __name__ == "__main__":
    sys.exit(main())
