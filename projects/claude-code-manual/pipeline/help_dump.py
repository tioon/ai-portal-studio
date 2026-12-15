#!/usr/bin/env python3
"""Run `claude ... --help` over every subcommand of the installed CLI and save the raw text.

Only --help is ever passed, so nothing is started or changed.
Output: $CCM_CACHE/help/pages.json  {"version": "...", "pages": {"": text, "mcp": text, "mcp add": text, ...}}
"""
import json, os, re, subprocess, sys, tempfile
from pathlib import Path

CACHE = Path(os.environ.get("CCM_CACHE", Path.home() / ".cache/claude-code-manual"))
BIN = os.environ.get("CLAUDE_BIN", "claude")
CHILD = re.compile(r"^  ([a-z][\w-]*)((?:\|[\w-]+)*)(?: [\[<][^ ].*?)?(?:\s{2,}\S.*)?$")


def run(args, cwd):
    env = dict(os.environ, NO_COLOR="1", COLUMNS="100000")
    r = subprocess.run([BIN, *args], capture_output=True, text=True, timeout=60, cwd=cwd, env=env)
    return (r.stdout or r.stderr).strip()


def children(text):
    out, on = [], False
    for line in text.splitlines():
        if line.strip() == "Commands:":
            on = True
            continue
        if on:
            if line and not line.startswith(" "):
                break
            m = CHILD.match(line)
            if m and m.group(1) != "help":
                out.append(m.group(1))
    return out


def main():
    with tempfile.TemporaryDirectory() as cwd:
        version = run(["--version"], cwd).split()[0]
        pages, queue = {}, [[]]
        while queue:
            path = queue.pop(0)
            text = run([*path, "--help"], cwd)
            # a subcommand that ignores --help prints the root page again: keep the parent's row only
            if path and text == pages[""]:
                continue
            pages[" ".join(path)] = text
            if len(path) < 4:
                queue += [[*path, c] for c in children(text)]
    out = CACHE / "help"
    out.mkdir(parents=True, exist_ok=True)
    (out / "pages.json").write_text(json.dumps({"version": version, "pages": pages}, ensure_ascii=False, indent=1))
    print(f"claude {version}: {len(pages)} help pages")


if __name__ == "__main__":
    sys.exit(main())
