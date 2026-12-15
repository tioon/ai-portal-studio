#!/usr/bin/env python3
"""Copy drafted Korean notes from the work cache into content/ko/<section>.json.

Each note is stored with the hash of the official text it was written from, so build.py can
tell which notes need another look after the official text changes.
Input: $CCM_CACHE/ko/out/<section>-NN.json   Output: ../content/ko/<section>.json
"""
import glob, json, os, sys
from pathlib import Path

CACHE = Path(os.environ.get("CCM_CACHE", Path.home() / ".cache/claude-code-manual"))
ROOT = Path(__file__).resolve().parent.parent


def main():
    for work in sorted((CACHE / "work").glob("*.json")):
        sec = work.stem
        if sec == "changelog":
            continue
        hashes = {i["id"]: i["h"] for i in json.loads(work.read_text())["items"]}
        dest = ROOT / "content" / "ko" / f"{sec}.json"
        notes = json.loads(dest.read_text()) if dest.exists() else {}
        new = 0
        for path in sorted(glob.glob(str(CACHE / "ko" / "out" / f"{sec}-*.json"))):
            for key, val in json.loads(Path(path).read_text()).items():
                if key not in hashes or not isinstance(val, dict) or not str(val.get("ko", "")).strip():
                    continue
                entry = {k: v.strip() for k, v in val.items() if isinstance(v, str)}
                old = notes.get(key)
                # content/ko is the reviewed copy: a draft only fills a gap or replaces a note whose source text changed
                if not old or old["h"] != hashes[key]:
                    notes[key] = {"h": hashes[key], **entry}
                    new += 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(notes, ensure_ascii=False, indent=1, sort_keys=True) + "\n")
        print(f"{sec:9} {len(notes):5}/{len(hashes)} notes ({new} new or changed)")


if __name__ == "__main__":
    sys.exit(main())
