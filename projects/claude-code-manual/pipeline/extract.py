#!/usr/bin/env python3
"""Turn the cached `claude --help` pages and official docs into reference entries.

Every entry has: id, n (name), g (group), u (official URL), en (official text, cache only).
Output: $CCM_CACHE/work/<section>.json  (input for the Korean notes and for build.py)
"""
import hashlib, json, os, re, sys
from pathlib import Path

CACHE = Path(os.environ.get("CCM_CACHE", Path.home() / ".cache/claude-code-manual"))
DOCS = CACHE / "docs" / "en"
URL = "https://code.claude.com/docs/en/"

# pages about other products (IDE extensions, desktop app, SDK, GitHub apps): outside "CLI only"
NON_CLI = re.compile(
    r"^(agent-sdk/|vs-code|desktop|jetbrains|mobile|claude-tag|code-review(?!-local)|pr-steward|approvals|"
    r"claude-ship|github-actions|gitlab-ci-cd|github-enterprise-server|champion-kit|legal-and-compliance)"
)


def page(slug):
    text = (DOCS / f"{slug}.md").read_text()
    return text.split("\n# ", 1)[-1] if "\n# " in text else text


def slugify(heading):
    s = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", heading).lower()
    s = re.sub(r"[`*]", "", s)
    s = re.sub(r"[^a-z0-9 _-]+", " ", s).strip()
    return re.sub(r"\s+", "-", s)


def sha(text):
    return hashlib.sha1(text.encode()).hexdigest()[:10]


def cells(line):
    parts = re.split(r"(?<!\\)\|", line.strip().strip("|"))
    return [p.strip().replace("\\|", "|") for p in parts]


def tables(md):
    """Yield (heading_path, header_cells, rows) for every markdown table."""
    heads, lines, i = {}, md.split("\n"), 0
    while i < len(lines):
        line = lines[i]
        m = re.match(r"^(#{2,4}) (.+)$", line)
        if m:
            level = len(m.group(1))
            heads = {k: v for k, v in heads.items() if k < level}
            heads[level] = m.group(2).strip()
        if line.startswith("|") and i + 1 < len(lines) and re.match(r"^\|\s*:?-", lines[i + 1]):
            header, rows, i = cells(line), [], i + 2
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(cells(lines[i]))
                i += 1
            yield [heads[k] for k in sorted(heads)], header, rows
            continue
        i += 1


def sections(md, level):
    """Yield (parent_heading, heading, body) for headings of `level`; parent is the nearest higher heading."""
    mark, parent, out, cur = "#" * level + " ", "", [], None
    fence = False
    for line in md.split("\n"):
        if line.lstrip("> ").startswith("```"):
            fence = not fence
        if not fence:
            m = re.match(r"^(#{2,6}) (.+)$", line)
            if m and len(m.group(1)) < level:
                parent = m.group(2).strip() if len(m.group(1)) == level - 1 else parent
                cur = None
                continue
            if line.startswith(mark):
                cur = [parent, line[len(mark):].strip(), []]
                out.append(cur)
                continue
        if cur:
            cur[2].append(line)
    return [(p, h, "\n".join(b).strip()) for p, h, b in out]


def code(text):
    """First backticked span, or the text without markdown link syntax."""
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    m = re.search(r"`([^`]+)`", text)
    return m.group(1) if m else text.strip()


def plain(text):
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    return re.sub(r"[`*]", "", text).strip()


def min_version(text):
    found = re.findall(r"[Rr]equires Claude Code v(\d+\.\d+\.\d+)", text)
    return max(found, key=lambda v: tuple(map(int, v.split(".")))) if found else ""


# ---------------------------------------------------------------- CLI: commands and flags

OPT = re.compile(r"^  (-[^\s,]+(?:, -[^\s,]+)*)(?: ([<\[][^ ]*(?: [^ ]+)*?[>\]]))?(?:\s{2,}(.*))?$")


def parse_help(text):
    """Commander-style help page -> usage, description, arguments, options, subcommands, examples."""
    out = {"usage": "", "desc": "", "args": [], "opts": [], "subs": [], "ex": []}
    block, cur, desc, lines = "head", None, [], text.split("\n")
    for line in lines:
        if line.startswith("Usage:"):
            out["usage"] = line[6:].strip()
            continue
        m = re.match(r"^(Arguments|Options|Commands|Examples):\s*$", line)
        if m:
            block, cur = m.group(1), None
            continue
        if block == "head":
            desc.append(line.strip())
            m = re.match(r"^\s+(--[\w-]+(?: <[^>]+>)?)\s{2,}(.+)$", line)
            if m:  # hand-written usage pages (rm, attach, ...) list flags inline
                names, _, arg = m.group(1).partition(" ")
                out["opts"].append({"names": [names], "arg": arg, "text": m.group(2).strip()})
                desc.pop()
        elif block == "Examples":
            out["ex"].append(line[2:] if line.startswith("  ") else line)
        elif block == "Options":
            m = OPT.match(line)
            if m:
                cur = {"names": m.group(1).split(", "), "arg": m.group(2) or "", "text": m.group(3) or ""}
                out["opts"].append(cur)
            elif cur and line.strip():
                cur["text"] = (cur["text"] + " " + line.strip()).strip()
        elif block in ("Arguments", "Commands"):
            m = re.match(r"^  (\S.*?)(?:\s{2,}(.*))?$", line)
            if m and not line.startswith("   "):
                cur = {"sig": m.group(1), "text": m.group(2) or ""}
                out["args" if block == "Arguments" else "subs"].append(cur)
            elif cur and line.strip():
                cur["text"] = (cur["text"] + " " + line.strip()).strip()
    out["desc"] = " ".join(d for d in desc if d).strip()
    examples, pending = [], ""
    for line in out["ex"]:
        line = line.strip()
        if line.startswith("#"):
            pending = line.lstrip("# ").rstrip(":")
        elif line:
            examples.append([line, pending])
            pending = ""
    out["ex"] = examples
    return out


def flag_facts(text):
    facts = {}
    m = re.search(r"\(choices: ([^)]*)\)", text)
    if m:
        facts["choices"] = re.findall(r'"([^"]*)"', m.group(1))
    m = re.search(r"\(default: ([^)]*)\)", text) or re.search(r"default: ((?:\"[^\"]*\"|\S+?))[,)]", text)
    if m:
        facts["def"] = m.group(1).strip().strip('"')
    return facts


def cli():
    helps = json.loads((CACHE / "help" / "pages.json").read_text())
    cmds = {}
    for path, text in helps["pages"].items():
        h = parse_help(text)
        cmds[path] = {
            "path": path, "usage": h["usage"], "help": h["desc"], "args": h["args"], "ex": h["ex"],
            "alias": [], "flags": {}, "forms": [], "src": "help", "docs": "",
        }
        for o in h["opts"]:
            longs = [n for n in o["names"] if n.startswith("--")]
            shorts = [n for n in o["names"] if not n.startswith("--")]
            key = longs[-1] if longs else shorts[0]
            if key == "--help":
                continue
            cmds[path]["flags"][key] = {
                "long": longs, "short": shorts, "arg": o["arg"], "help": o["text"], "docs": "", "ex": "",
                "src": "help", **flag_facts(o["text"]),
            }
    # subcommand one-liners and aliases come from the parent's Commands block
    for path, text in helps["pages"].items():
        for sub in parse_help(text)["subs"]:
            names = sub["sig"].split(" ")[0].split("|")
            child = (path + " " + names[0]).strip()
            if names[0] == "help":
                continue
            if child not in cmds:  # listed by the parent but answers --help with the root page
                cmds[child] = {"path": child, "usage": "claude " + (path + " " + sub["sig"]).strip(), "help": "",
                               "args": [], "ex": [], "alias": [], "flags": {}, "forms": [], "src": "help", "docs": ""}
            cmds[child]["alias"] = names[1:]
            cmds[child]["help"] = cmds[child]["help"] or sub["text"]
            cmds[child]["line"] = sub["text"]

    def ensure(path):
        if path not in cmds:
            cmds[path] = {"path": path, "usage": "claude " + path, "help": "", "args": [], "ex": [], "alias": [],
                          "flags": {}, "forms": [], "src": "docs", "docs": ""}
        return cmds[path]

    md = page("cli-reference")
    for heads, header, rows in tables(md):
        if header[0] == "Command":
            for cell, desc, example in rows:
                form = code(cell)
                words = []
                for w in (form.split()[1:] if form.startswith("claude") else []):
                    if not re.match(r"^[a-z][\w-]*$", w):
                        break
                    words.append(w)
                cmd = ensure(" ".join(words))
                cmd["forms"].append({"form": form, "docs": desc, "ex": code(example) if "`" in example else ""})
                if cmd["src"] == "help":
                    cmd["src"] = "both"
        elif header[0] == "Flag":
            for cell, desc, example in rows:
                names = re.findall(r"`([^`]+)`", cell)
                longs = [n.split()[0] for n in names if n.startswith("--")]
                shorts = [n.split()[0] for n in names if re.match(r"^-[^-]", n)]
                arg = next((n.split(" ", 1)[1] for n in names if " " in n), "")
                root = cmds[""]["flags"]
                key = next((k for k in longs if k in root), None) or next(
                    (k for k, f in root.items() if set(f["long"]) & set(longs) or (shorts and set(f["short"]) & set(shorts))), None)
                if key is None:
                    key = longs[0] if longs else shorts[0]
                    root[key] = {"long": longs, "short": shorts, "arg": arg, "help": "", "docs": "", "ex": "", "src": "docs"}
                flag = root[key]
                flag["docs"] = (flag["docs"] + "\n\n" + desc).strip()
                flag["ex"] = flag["ex"] or (code(example) if "`" in example else "")
                if flag["src"] == "help":
                    flag["src"] = "both"

    md = page("plugins/cli-reference")
    for parent, heading, body in sections(md, 3):
        if not heading.startswith("plugin "):
            continue
        cmd = ensure(heading)
        cmd["docs"] = body.split("\n\n")[0]
        cmd["anchor"] = "plugins/cli-reference#" + slugify(heading)
        if cmd["src"] == "help":
            cmd["src"] = "both"
        for _, header, rows in tables(body):
            if header[0] not in ("Flag", "Option"):
                continue
            for row in rows:
                names = [n.strip() for n in code(row[0]).split(",")]
                longs = [n.split()[0] for n in names if n.startswith("--")]
                shorts = [n.split()[0] for n in names if re.match(r"^-[^-]", n)]
                if not longs and not shorts:
                    continue
                key = next((k for k in longs if k in cmd["flags"]), longs[0] if longs else shorts[0])
                flag = cmd["flags"].setdefault(key, {"long": longs, "short": shorts, "arg": "", "help": "", "docs": "",
                                                     "ex": "", "src": "docs"})
                arg = next((n.split(" ", 1)[1] for n in names if " " in n), "")
                flag["arg"] = flag["arg"] or arg
                flag["docs"] = row[1]
                if flag["src"] == "help":
                    flag["src"] = "both"
        m = re.search(r"```bash[^\n]*\n(.*?)```", body, re.S)
        if m and not cmd["ex"]:
            cmd["ex"] = [[line.strip(), ""] for line in m.group(1).strip().split("\n") if line.startswith("claude ")][:4]

    entries = []
    for path in sorted(cmds):
        c = cmds[path]
        en = "\n\n".join(x for x in [c["help"], c["docs"], *[f"`{f['form']}`: {f['docs']}" for f in c["forms"]]] if x)
        entries.append({
            "id": "cmd:" + path, "kind": "cmd", "n": ("claude " + path).strip(), "g": path.split(" ")[0] if path else "claude",
            "usage": c["usage"], "alias": c["alias"], "args": c["args"], "ex": c["ex"],
            "forms": [[f["form"], f["ex"]] for f in c["forms"]], "src": c["src"], "help": c.get("line") or c["help"],
            "u": URL + c.get("anchor", "cli-reference#cli-commands"), "en": en, "min": min_version(en),
        })
        for key in sorted(c["flags"]):
            f = c["flags"][key]
            en = "\n\n".join(x for x in [f["help"], f["docs"]] if x)
            entries.append({
                "id": f"flag:{path}:{key}", "kind": "flag", "n": key, "cmd": path, "g": path.split(" ")[0] if path else "claude",
                "long": f["long"], "short": f["short"], "arg": f["arg"], "choices": f.get("choices", []),
                "def": f.get("def", ""), "ex": f["ex"], "src": f["src"], "help": f["help"],
                "u": URL + (c.get("anchor") or "cli-reference#cli-flags"), "en": en, "min": min_version(en),
            })
    return {"id": "cli", "version": helps["version"], "items": entries}


# ---------------------------------------------------------------- table-driven sections

def slash():
    items = []
    for heads, header, rows in tables(page("commands")):
        if header[0] != "Command" or "All commands" not in heads:
            continue
        for cell, desc in rows:
            sig = code(cell)
            kind = "skill" if desc.startswith("**[Skill]") else "workflow" if desc.startswith("**[Workflow]") else "builtin"
            items.append({"id": sig.split()[0], "n": sig.split()[0], "sig": sig, "g": kind,
                          "u": URL + "commands#all-commands", "en": desc, "min": min_version(desc)})
    return {"id": "slash", "items": items}


def settings():
    md = page("settings-reference")
    index = {}
    for heads, header, rows in tables(md):
        if header[:2] == ["Key", "Description"] and len(header) == 4:
            for key, desc, topic, scope in rows:
                index[code(key)] = (desc, topic, plain(scope))
    items = []
    for parent, heading, body in sections(md, 3):
        key = code(heading)
        if "`" not in heading:
            continue
        desc, topic, scope = index.get(key, ("", parent, ""))
        fields = {}
        for name in ("Scope", "Type", "Default"):
            m = re.search(rf"^\* \*\*{name}\*\*: (.*(?:\n  .*)*)", body, re.M)
            fields[name] = m.group(1).strip() if m else ""
        m = re.search(r"```json[^\n]*\n(.*?)```", body, re.S)
        items.append({"id": key, "n": key, "g": topic or parent, "scope": scope or plain(fields["Scope"]),
                      "ex": m.group(1).strip() if m else "", "u": URL + "settings-reference#" + slugify(heading),
                      "en": body, "type_en": fields["Type"], "def_en": fields["Default"], "min": min_version(body)})
    return {"id": "settings", "items": items}


def env():
    items = []
    for heads, header, rows in tables(page("env-vars")):
        if header == ["Variable", "Purpose"]:
            for cell, desc in rows:
                name = code(cell)
                group = ("ANTHROPIC" if name.startswith("ANTHROPIC") else "CLAUDE_CODE" if name.startswith("CLAUDE_CODE")
                         else "CLAUDE" if name.startswith("CLAUDE") else "MCP" if "MCP" in name
                         else "OTEL" if name.startswith("OTEL") else "기타")
                items.append({"id": name, "n": name, "g": group, "u": URL + "env-vars#variables", "en": desc,
                              "min": min_version(desc)})
    return {"id": "env", "items": items}


def tools():
    md, items = page("tools-reference"), []
    anchors = {slugify(h) for _, h, _ in sections(md, 2)}
    for heads, header, rows in tables(md):
        if header[:2] == ["Tool", "Description"]:
            for name, desc, perm in rows:
                name = code(name)
                own = next((a for a in anchors if a.startswith(name.lower() + "-tool")), "")
                items.append({"id": name, "n": name, "g": "권한 필요" if perm.strip().startswith("Yes") else "권한 불필요",
                              "perm": perm.strip(), "u": URL + "tools-reference#" + own, "en": desc + "\n\nPermission required: " + perm,
                              "min": min_version(desc)})
    return {"id": "tools", "items": items}


def keys():
    items, md = [], page("interactive-mode")
    for heads, header, rows in tables(md):
        if header[0] not in ("Shortcut", "Command") or len(heads) < 2:
            continue
        if heads[0] not in ("Keyboard shortcuts", "Vim editor mode"):
            continue
        for row in rows:
            name = plain(row[0])
            items.append({"id": f"{heads[-1]}|{name}", "n": name, "g": heads[-1], "kind": "key",
                          "u": URL + "interactive-mode#" + slugify(heads[-1]), "en": " — ".join(row[1:])})
    md = page("keybindings")
    for heads, header, rows in tables(md):
        if header[:2] == ["Action", "Default"]:
            for action, default, desc in rows:
                items.append({"id": code(action), "n": code(action), "g": heads[-1], "kind": "action", "def": plain(default),
                              "u": URL + "keybindings#" + slugify(heads[-1]), "en": desc})
        elif header == ["Context", "Description"]:
            for ctx, desc in rows:
                items.append({"id": "context|" + code(ctx), "n": code(ctx), "g": "Contexts", "kind": "context",
                              "u": URL + "keybindings#contexts", "en": desc})
        elif header == ["Shortcut", "Reason"]:
            for key, desc in rows:
                items.append({"id": "reserved|" + plain(key), "n": plain(key), "g": "Reserved shortcuts", "kind": "key",
                              "u": URL + "keybindings#reserved-shortcuts", "en": desc})
    return {"id": "keys", "items": items}


def hooks():
    md, items = page("hooks"), []
    for parent, heading, body in sections(md, 3):
        if parent != "Hook events":
            continue
        matchers = []
        for _, header, rows in tables(body):
            if header[0] == "Matcher":
                matchers = [code(r[0]) for r in rows]
                break
        items.append({"id": heading, "n": heading, "g": "이벤트", "kind": "event", "matchers": matchers,
                      "u": URL + "hooks#" + slugify(heading), "en": body})
    for heads, header, rows in tables(md):
        if not heads or heads[0] not in ("Configuration", "Hook input and output"):
            continue
        if header[0] not in ("Field", "Location", "Exit code", "Type") or not rows:
            continue
        for row in rows:
            name = code(row[0])
            items.append({"id": f"{heads[-1]}|{name}", "n": name, "g": heads[-1], "kind": "field",
                          "u": URL + "hooks#" + slugify(heads[-1]), "en": " — ".join(row[1:])})
    return {"id": "hooks", "items": items}


def topics(slug, levels, group):
    md, items = page(slug), []
    for level in levels:
        for parent, heading, body in sections(md, level):
            if heading in ("See also", "Related resources", "Next steps", "Example configurations") or len(body) < 80:
                continue
            body = re.split(r"\n#{2,4} ", body)[0] if level == 2 else body
            if len(body) < 80:
                continue
            items.append({"id": f"{slug}#{slugify(heading)}", "n": plain(heading), "g": group if level == 2 else plain(parent) or group,
                          "u": URL + slug + "#" + slugify(heading), "en": body})
    return items


def perm():
    items = []
    for heads, header, rows in tables(page("permission-modes")):
        if header[0] == "Mode" and heads[-1] == "Available modes":
            for mode, runs, best in rows:
                items.append({"id": "mode|" + code(mode), "n": code(mode), "g": "권한 모드", "kind": "mode",
                              "u": URL + "permission-modes#available-modes",
                              "en": f"What runs without asking: {runs}\n\nBest for: {best}"})
    items += topics("permissions", (2, 3), "권한 규칙")
    items += topics("permission-modes", (2,), "권한 모드 동작")
    items += topics("sandboxing", (2,), "샌드박스")
    return {"id": "perm", "items": items}


def files():
    items = []
    for heads, header, rows in tables(page("claude-directory")):
        if header[0] != "File":
            continue
        for row in rows:
            name = code(row[0])
            if heads[-1] == "File reference":
                items.append({"id": name, "n": name, "g": plain(row[1]), "commit": bool(row[2].strip()),
                              "u": URL + "claude-directory#file-reference", "en": row[3]})
            elif heads[-1] == "Frontmatter fields by file":
                items.append({"id": "frontmatter|" + name, "n": name, "g": "프런트매터 필드",
                              "fields": re.findall(r"`([^`]+)`", row[1]), "u": URL + "claude-directory#frontmatter-fields-by-file",
                              "en": row[1]})
    return {"id": "files", "items": items}


def errors():
    md, items = page("errors"), []
    messages = {}
    for heads, header, rows in tables(md):
        if header == ["Message", "Section"]:
            for msg, where in rows:
                found = re.findall(r"`([^`]+)`", msg)
                if any(f != f.strip() or len(f) < 4 for f in found):  # placeholders inside one message
                    found = [plain(msg)]
                for anchor in re.findall(r"\]\(#([^)]+)\)", where):
                    messages.setdefault(anchor, []).extend(found)
    for parent, heading, body in sections(md, 3):
        if parent in ("Find your error", ""):
            continue
        anchor = slugify(heading)
        items.append({"id": anchor, "n": plain(heading), "g": parent, "msgs": messages.get(anchor, []),
                      "u": URL + "errors#" + anchor, "en": body})
    return {"id": "errors", "items": items}


def glossary():
    items = []
    for parent, heading, body in sections(page("glossary"), 3):
        more = re.search(r"Learn more: \[[^\]]*\]\(([^)]+)\)", body)
        items.append({"id": slugify(heading), "n": plain(heading), "g": parent,
                      "u": URL + "glossary#" + slugify(heading), "more": more.group(1).replace(".md", "") if more else "",
                      "en": body})
    return {"id": "glossary", "items": items}


def docs():
    items, heads = [], {}
    for line in (CACHE / "docs" / "llms.txt").read_text().split("\n"):
        m = re.match(r"^(#{2,5}) (.+)$", line)
        if m:
            heads = {k: v for k, v in heads.items() if k < len(m.group(1))}
            heads[len(m.group(1))] = m.group(2)
        m = re.match(r"^- \[(.+?)\]\(https://code\.claude\.com/docs/en/(.+?)\.md\)(?:: (.*))?$", line)
        if m and not NON_CLI.match(m.group(2)):
            group = [heads[k] for k in sorted(heads)]
            items.append({"id": m.group(2), "n": m.group(1), "g": group[0] if group else "", "sub": group[-1] if group else "",
                          "u": URL + m.group(2), "en": m.group(3) or m.group(1)})
    return {"id": "docs", "items": items}


def changelog():
    md, out, cur = page("changelog"), [], None
    for line in md.split("\n"):
        m = re.match(r"^\*\*(\d+\.\d+\.\d+)\*\*$", line)
        if m:
            cur = {"v": m.group(1), "date": "", "text": [], "n": {}}
            out.append(cur)
            continue
        if not cur:
            continue
        if not cur["date"] and re.match(r"^[A-Z][a-z]+ \d{1,2}, \d{4}$", line.strip()):
            cur["date"] = line.strip()
        m = re.match(r"^\*\*(?:\d+ )?([A-Za-z ]+)\*\*$", line.strip())
        if m:
            cur["sec"] = m.group(1).strip().lower()
        elif line.startswith("* "):
            sec = cur.get("sec", "other")
            cur["n"][sec] = cur["n"].get(sec, 0) + 1
            cur["text"].append(line)
    for v in out:
        v["text"] = "\n".join(v["text"])
        v.pop("sec", None)
    return out


def main():
    work = CACHE / "work"
    work.mkdir(parents=True, exist_ok=True)
    total = 0
    for fn in (cli, slash, settings, env, tools, keys, hooks, perm, files, errors, glossary, docs):
        sec = fn()
        seen = {}
        for item in sec["items"]:
            item["h"] = sha(item["en"])
            seen[item["id"]] = seen.get(item["id"], 0) + 1
            if seen[item["id"]] > 1:  # the same name listed twice (e.g. one command row per platform)
                item["id"] += f"~{seen[item['id']]}"
        (work / f"{sec['id']}.json").write_text(json.dumps(sec, ensure_ascii=False, indent=1))
        chars = sum(len(i["en"]) for i in sec["items"])
        total += len(sec["items"])
        print(f"{sec['id']:9} {len(sec['items']):5} entries  {chars // 1000:5}k chars")
    log = changelog()
    (work / "changelog.json").write_text(json.dumps(log, ensure_ascii=False))
    print(f"changelog {len(log):5} versions, newest {log[0]['v']} ({log[0]['date']})")
    print(f"total     {total:5} entries")


if __name__ == "__main__":
    sys.exit(main())
