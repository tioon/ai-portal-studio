"""Turn the official, generated CLI reference pages into data/cli/<tool>.json.

Sources (all generated upstream from the tools' own flag definitions):
  kubernetes/website  kubectl, kubeadm, kubelet, kube-apiserver, kube-controller-manager, kube-scheduler, kube-proxy
  helm/helm-www       helm
Each flag row is [long, short, type, default, usage, deprecated].
"""
import html, json, os, re, sys
from pathlib import Path
from versions import K8S, TOOLS

CACHE = Path(os.environ.get("KOM_CACHE", Path.home() / ".cache/k8s-ops-manual"))
OUT = Path(__file__).resolve().parent.parent / "data"
WEB = CACHE / "src/website/content/en/docs/reference"

HEAD_RE = re.compile(r'^(?:##\s*\{\{%\s*heading\s+"(\w+)"\s*%\}\}|###\s+(.+?))\s*$', re.M)
ROW_RE = re.compile(r'<td colspan="2">(.*?)</td>\s*</tr>\s*<tr>\s*<td></td><td[^>]*>(.*?)</td>', re.S)
FLAG_HEAD = re.compile(r"^(?:(-\w), )?(--[\w.\-]+)(?:\s+(?!Default:)(.*?))?(?:\s+Default:\s*(.*))?$", re.S)
COBRA_LINE = re.compile(r"^\s{2,}(?:(-\w), )?(--[\w.\-]+)(?:[ =](\S+))?(?:\s{2,}(.*))?$")
KINDS = {"synopsis": "synopsis", "examples": "examples", "options": "options", "parentoptions": "inherited",
         "Synopsis": "synopsis", "Examples": "examples", "Options": "options",
         "Options inherited from parent commands": "inherited", "SEE ALSO": "seealso", "seealso": "seealso"}


def text_of(fragment):
    t = re.sub(r"<br\s*/?>", "\n", fragment)
    t = re.sub(r"</p>\s*<p>", "\n\n", t)
    t = re.sub(r"<[^>]+>", "", t)
    return html.unescape(t).replace("\xa0", " ").strip()


def split_sections(md):
    """-> (preamble, {kind: body})"""
    md = re.sub(r"<!--.*?-->", "", md, flags=re.S)
    marks = [(m.start(), m.end(), KINDS.get(m.group(1) or m.group(2))) for m in HEAD_RE.finditer(md)]
    marks = [m for m in marks if m[2]]
    pre = md[: marks[0][0]] if marks else md
    out = {}
    for i, (s, e, kind) in enumerate(marks):
        out[kind] = md[e: marks[i + 1][0] if i + 1 < len(marks) else len(md)]
    return pre, out


def table_flags(body):
    flags = []
    for head, desc in ROW_RE.findall(body or ""):
        h = text_of(head)
        m = FLAG_HEAD.match(re.sub(r"\s{3,}Default:", " Default:", h))
        if not m:
            raise ValueError(f"unparsed flag header: {h!r}")
        short, long, typ, default = m.groups()
        usage = text_of(desc)
        flags.append([long, short or "", (typ or "").strip(), (default or "").strip(), usage, int("DEPRECATED" in usage)])
    return flags


def cobra_flags(body):
    m = re.search(r"```\n(.*?)```", body or "", re.S)
    flags = []
    for line in (m.group(1).splitlines() if m else []):
        if not line.strip():
            continue
        fm = COBRA_LINE.match(line)
        if not fm:
            if flags:  # continuation of a wrapped usage text
                flags[-1][4] += "\n" + line.strip()
                continue
            raise ValueError(f"unparsed cobra flag line: {line!r}")
        short, long, typ, usage = fm.groups()
        usage = usage or ""
        dm = re.search(r"\s*\(default (.*)\)$", usage)
        default = dm.group(1) if dm else ""
        flags.append([long, short or "", typ or "", default, usage, int("deprecated" in usage.lower())])
    return flags


def synopsis(body):
    """-> (long text, usage line)"""
    body = body or ""
    blocks = re.findall(r"```\n(.*?)```", body, re.S)
    usage = blocks[-1].strip() if blocks else ""
    long = body[: body.rfind("```\n" + blocks[-1])] if blocks else body
    long = re.sub(r"```\n(.*?)```", lambda m: m.group(1), long, flags=re.S)
    long = "\n".join(l.rstrip() for l in html.unescape(long).strip().splitlines())
    return re.sub(r"\n{3,}", "\n\n", long), usage


def examples(body):
    """kubectl/kubeadm style: '# comment' lines followed by the command lines."""
    m = re.search(r"```\n(.*?)```", body or "", re.S)
    if not m:
        return []
    out, label, code = [], [], []

    def flush():
        if code:
            out.append([" ".join(label), "\n".join(code)])
    lines = m.group(1).splitlines()
    indent = min((len(l) - len(l.lstrip()) for l in lines if l.strip()), default=0)
    heredoc = None
    for raw in lines:
        line = raw[indent:] if raw.strip() else ""
        if heredoc:
            code.append(line)
            if line.strip() == heredoc:
                heredoc = None
            continue
        if line.startswith("#") and not line.startswith("#!"):
            if code:
                flush(); label, code = [], []
            label.append(line.lstrip("# ").strip())
        elif line.strip():
            code.append(line)
            hm = re.search(r"<<-?\s*['\"]?(\w+)['\"]?", line)
            if hm:
                heredoc = hm.group(1)
        elif code:
            flush(); label, code = [], []
    flush()
    return out


def front(md, key):
    m = re.search(rf"^{key}:\s*(?:>-\s*\n\s+)?(.*)$", md, re.M)
    return m.group(1).strip().strip('"') if m else ""


def k8s_page(path, name):
    md = path.read_text()
    pre, sec = split_sections(md)
    long, usage = synopsis(sec.get("synopsis"))
    short = front(md, "description")
    if not short:
        body = re.sub(r"^---.*?---", "", re.sub(r"<!--.*?-->", "", pre, flags=re.S), flags=re.S).strip()
        short = body.splitlines()[0].strip() if body else ""
    if not short and long:
        short = re.split(r"(?<=[.!?])\s", long.replace("\n", " "), 1)[0]
    return {"p": name, "s": short, "l": long, "u": usage, "ex": examples(sec.get("examples")),
            "f": table_flags(sec.get("options")), "i": table_flags(sec.get("inherited"))}


def helm_page(path, name):
    md = path.read_text()
    pre, sec = split_sections(md)
    body = re.sub(r"^---.*?---", "", pre, flags=re.S).strip()
    long, usage = synopsis(sec.get("synopsis"))
    return {"p": name, "s": body.splitlines()[0].strip() if body else "", "l": long, "u": usage, "ex": examples(sec.get("examples")),
            "f": cobra_flags(sec.get("options")), "i": cobra_flags(sec.get("inherited"))}


def name_of(path, root):
    stem = path.parent.name if path.name == "_index.md" else path.stem
    return stem.replace("_", " ") if stem.startswith(root) else None


def pool(cmds):
    """Inherited flags repeat on every page: store each distinct row once."""
    rows, index = [], {}
    for c in cmds:
        ids = []
        for f in c["i"]:
            key = json.dumps(f)
            if key not in index:
                index[key] = len(rows); rows.append(f)
            ids.append(index[key])
        c["i"] = ids
    return rows


def etcd_readme(path, root):
    """etcdctl / etcdutl README: '### NAME [options] <args>' sections with '#### Options' bullet lists."""
    md = path.read_text()
    md = md.split("\n## Exit codes")[0]
    intro = re.search(rf"^`{root}` is (.*?)$", md, re.M)
    cmds = [{"p": root, "s": re.sub(r"\[([^\]]+)\]\[[^\]]*\]", r"\1", f"{root} is {intro.group(1)}") if intro else "", "l": "", "u": f"{root} [command] [flags]", "ex": [], "f": [], "i": []}]
    for chunk in re.split(r"^### ", md, flags=re.M)[1:]:
        head, _, body = chunk.partition("\n")
        head = head.replace("\\", "").strip()
        m = re.match(r"[A-Z][A-Z-]*(?: [A-Z][A-Z-]*)*(?= |$)", head)
        if not m:
            continue
        name = m.group(0).lower()
        parts = re.split(r"^#### ", body.split("\n## ")[0], flags=re.M)
        sec = {x.split("\n", 1)[0].strip().lower(): x.split("\n", 1)[1] if "\n" in x else "" for x in parts[1:]}
        long = parts[0].strip()
        flags = []
        for fm in re.finditer(r"^- (-{0,2}[\w-]+) -- (.*?)(?=^- |\Z)", sec.get("options", ""), re.S | re.M):
            flags.append(["--" + fm.group(1).lstrip("-"), "", "", "", " ".join(fm.group(2).split()), 0])
        ex = [["", re.sub(r"^\./", "", b.strip(), flags=re.M)] for b in re.findall(r"```(?:bash|sh)?\n(.*?)```", sec.get("examples", "") + sec.get("example", ""), re.S)]
        cmds.append({"p": f"{root} {name}", "s": re.split(r"(?<=[.!?])\s", long.replace("\n", " "), 1)[0] if long else "", "l": long,
                     "u": f"{root} {name}{head[len(m.group(0)):]}", "ex": ex, "f": flags, "i": []})
    return cmds


def crictl_doc(path):
    """crictl.md: command list, global options and worked examples. Per-command flags are not documented there."""
    md = path.read_text()
    usage = md.split("## Usage", 1)[1]
    glob = [[m.group(1), m.group(2) or "", "", "", " ".join(m.group(3).split()), 0]
            for m in re.finditer(r"^- `(--[\w-]+)`(?:, `(-\w)`)?: (.*?)(?=^- |^\n|\Z)", md.split("## Additional options", 1)[1].split("\n## ")[0], re.S | re.M)]
    ex_sec = md.split("\n## Examples", 1)[1].split("\n## ")[0]
    ex = []
    for part in re.split(r"^### ", ex_sec, flags=re.M)[1:]:
        title, _, body = part.partition("\n")
        for block in re.findall(r"```(?:sh|shell|bash|console)\n(.*?)```", body, re.S):
            if "crictl" in block:
                ex.append([title.strip(), block.strip()])
    cmds = [{"p": "crictl", "s": "CLI for CRI-compatible container runtimes", "l": "", "u": "crictl [global options] command [command options] [arguments...]",
             "ex": ex, "f": glob, "i": []}]
    for m in re.finditer(r"^- `([\w-]+)(?:, [^`]*)?`:? (.*)$", usage.split("`crictl` by default")[0], re.M):
        if m.group(1) != "help":
            cmds.append({"p": f"crictl {m.group(1)}", "s": m.group(2).strip(), "l": "", "u": f"crictl {m.group(1)} [command options] [arguments...]", "ex": [], "f": [], "i": []})
    cfg = md.split("COMMAND OPTIONS:", 1)[1].split("`crictl` OPTIONS:")[0]
    conf = next(c for c in cmds if c["p"] == "crictl config")
    conf["f"] = [[m.group(1), m.group(3) or "", m.group(2) or "", "", m.group(4).strip(), 0]
                 for m in re.finditer(r"^- `(--[\w-]+)(?: (\w+))?`(?:, `(-\w)`)?: (.*)$", cfg, re.M)]
    return cmds


def tool(name, title, group, version, source, cmds, note=""):
    cmds.sort(key=lambda c: c["p"])
    names = {c["p"] for c in cmds}
    for c in cmds:
        c["sub"] = sorted(n for n in names if n.startswith(c["p"] + " ") and n.count(" ") == c["p"].count(" ") + 1)
    doc = {"tool": name, "title": title, "group": group, "version": version, "source": source, "note": note,
           "pool": pool(cmds), "cmds": cmds}
    (OUT / "cli").mkdir(parents=True, exist_ok=True)
    (OUT / "cli" / f"{name}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    nflags = sum(len(c["f"]) for c in cmds)
    print(f"{name:26} {version:10} {len(cmds):4} commands {nflags:5} flags {sum(len(c['ex']) for c in cmds):4} examples")
    return {"tool": name, "title": title, "group": group, "version": version, "source": source, "note": note,
            "partial": bool(note),
            "rows": [[c["p"], c["s"], len(c["f"]), len(c["ex"])] for c in cmds]}


def main():
    src = json.loads((CACHE / "sources.json").read_text())
    web = {"repo": "kubernetes/website", "commit": src["website"]["commit"]}
    helm_src = {"repo": "helm/helm-www", "commit": src["helm"]["commit"]}
    tools = []

    def k8s_tree(root, base):
        cmds = []
        for p in sorted(base.rglob("*.md")):
            n = name_of(p, root)
            if n and not (p.name == "_index.md" and p.parent == base):
                cmds.append(k8s_page(p, n))
        return cmds

    tools.append(tool("kubectl", "kubectl", "client", K8S, {**web, "path": "content/en/docs/reference/kubectl/generated"},
                      k8s_tree("kubectl", WEB / "kubectl/generated")))
    tools.append(tool("kubeadm", "kubeadm", "cluster", K8S, {**web, "path": "content/en/docs/reference/setup-tools/kubeadm/generated"},
                      k8s_tree("kubeadm", WEB / "setup-tools/kubeadm/generated")))
    for comp in ["kubelet", "kube-apiserver", "kube-controller-manager", "kube-scheduler", "kube-proxy"]:
        p = WEB / "command-line-tools-reference" / f"{comp}.md"
        tools.append(tool(comp, comp, "component", K8S, {**web, "path": f"content/en/docs/reference/command-line-tools-reference/{comp}.md"},
                          [k8s_page(p, comp)]))
    hroot = CACHE / "src/helm/docs/helm"
    tools.append(tool("helm", "Helm", "tool", TOOLS["helm"][0], {**helm_src, "path": "docs/helm"},
                      [helm_page(p, p.stem.replace("_", " ")) for p in sorted(hroot.glob("helm*.md"))]))
    partial = ("이 도구는 플래그 목록을 자동 생성해 공개하지 않습니다. 아래는 공식 저장소의 문서(사람이 쓴 README)에 적힌 내용이며, "
               "문서에 없는 플래그는 빠져 있습니다. 전체 목록은 서버에서 --help 로 확인하세요.")
    for root in ("etcdctl", "etcdutl"):
        tools.append(tool(root, root, "tool", TOOLS["etcd"][0], {"repo": "etcd-io/etcd", "commit": src["etcd"]["commit"], "path": f"{root}/README.md"},
                          etcd_readme(CACHE / f"src/etcd/{root}/README.md", root), partial))
    tools.append(tool("crictl", "crictl", "tool", TOOLS["crictl"][0], {"repo": "kubernetes-sigs/cri-tools", "commit": src["crictl"]["commit"], "path": "docs/crictl.md"},
                      crictl_doc(CACHE / "src/crictl/docs/crictl.md"), partial))
    (OUT / "cli-index.json").write_text(json.dumps(tools, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    sys.exit(main())
