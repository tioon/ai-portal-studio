#!/usr/bin/env python3
"""Build the published data pack from the extracted entries and the Korean notes.

The official English text stays in the cache. Published per entry: name, syntax, facts parsed from the
official text (choices, defaults, scope, examples), the Korean note, and a link to the official page.
Exit code 1 when an entry has no Korean note or a card uses a flag that is not in the reference.
"""
import datetime, json, os, re, shlex, sys
from pathlib import Path

CACHE = Path(os.environ.get("CCM_CACHE", Path.home() / ".cache/claude-code-manual"))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DROP = {"en", "h", "type_en", "def_en", "min"}
SECTIONS = [
    ("cli", "명령·플래그", "셸에서 치는 claude 명령과 플래그"),
    ("slash", "슬래시 명령", "세션 안에서 / 로 시작하는 명령"),
    ("settings", "설정", "settings.json 에 쓰는 키"),
    ("env", "환경 변수", "동작을 바꾸는 환경 변수"),
    ("tools", "도구", "Claude 가 쓰는 내장 도구 (권한 규칙에 쓰는 이름)"),
    ("keys", "단축키", "키보드 단축키, vim 모드, 바꿀 수 있는 액션"),
    ("hooks", "훅", "훅 이벤트와 설정 필드"),
    ("perm", "권한", "권한 모드, 규칙 문법, 샌드박스"),
    ("files", "파일·폴더", ".claude 폴더와 설정 파일의 역할"),
    ("errors", "오류 메시지", "오류 메시지별 원인과 조치"),
    ("glossary", "용어", "Claude Code 용어집"),
    ("docs", "공식 문서", "CLI 관련 공식 문서 색인"),
]
GROUP_KO = {
    "builtin": "내장 명령", "skill": "번들 스킬", "workflow": "번들 워크플로",
    "Model and responses": "모델과 응답", "Permission settings": "권한", "Sandbox settings": "샌드박스",
    "Memory and context": "메모리와 컨텍스트", "Interface and terminal": "화면과 터미널", "Git and attribution": "Git과 서명",
    "Hooks and automation": "훅과 자동화", "Plugins and skills": "플러그인과 스킬", "MCP": "MCP",
    "Agents, sessions, and worktrees": "에이전트·세션·워크트리", "Remote, desktop, and notifications": "원격·데스크톱·알림",
    "Authentication and providers": "인증과 제공자", "Updates and versioning": "업데이트와 버전", "Tools": "도구",
    "Privacy and telemetry": "개인정보와 텔레메트리", "Enterprise and managed settings": "엔터프라이즈·관리형 설정",
    "Global config settings": "전역 설정 (~/.claude.json)",
    "General controls": "기본 조작", "Text editing": "텍스트 편집", "Theme and display": "테마와 화면", "Multiline input": "여러 줄 입력",
    "Quick commands": "빠른 입력", "Transcript viewer": "대화 기록 보기", "Voice input": "음성 입력", "Mode switching": "vim: 모드 전환",
    "Navigation (NORMAL mode)": "vim: 이동 (NORMAL)", "Editing (NORMAL mode)": "vim: 편집 (NORMAL)",
    "Text objects (NORMAL mode)": "vim: 텍스트 객체 (NORMAL)", "Visual mode": "vim: 비주얼 모드", "Contexts": "키 바인딩 컨텍스트",
    "Reserved shortcuts": "바꿀 수 없는 단축키",
    "Common input fields": "공통 입력 필드", "Hook locations": "훅을 두는 곳", "Command hook fields": "command 훅 필드",
    "Common fields": "핸들러 공통 필드", "JSON output": "JSON 출력 필드", "HTTP hook fields": "http 훅 필드",
    "MCP tool hook fields": "mcp_tool 훅 필드", "Prompt and agent hook fields": "prompt·agent 훅 필드",
    "Tool-specific permission rules": "도구별 권한 규칙", "Permission rule syntax": "권한 규칙 문법",
    "Extend permissions with hooks": "훅으로 권한 확장", "Working directories": "작업 디렉터리",
    "Project allow rules and workspace trust": "프로젝트 허용 규칙과 폴더 신뢰", "Permission system": "권한 체계",
    "Project and global": "프로젝트·전역 공통", "Global only": "전역 전용 (~/.claude)", "Project only": "프로젝트 전용",
    "Command-line errors": "명령줄 오류", "Authentication errors": "인증 오류", "Tool errors": "도구 오류", "Request errors": "요청 오류",
    "Configuration warnings": "설정 경고", "Background session errors": "백그라운드 세션 오류",
    "Network and connection errors": "네트워크·연결 오류", "Plugin errors": "플러그인 오류", "Server errors": "서버 오류",
    "Usage limits": "사용량 한도", "Wrapper and IDE errors": "래퍼·IDE 오류", "Session saving warnings": "세션 저장 경고",
    "Automatic retries": "자동 재시도", "Rewind warnings and errors": "되감기 경고·오류",
    "Getting started": "시작하기", "Build with Claude Code": "Claude Code로 만들기", "Plugins": "플러그인",
    "Administration": "관리", "Configuration": "구성", "Reference": "레퍼런스",
}


def group_ko(name):
    if name in GROUP_KO:
        return GROUP_KO[name]
    m = re.match(r"^(.*) actions$", name)
    return f"액션: {m.group(1)}" if m else name


def load(sec):
    return json.loads((CACHE / "work" / f"{sec}.json").read_text())


def mentions(log, pattern):
    hits = [v["v"] for v in log if pattern.search(v["text"])]
    if not hits:
        return None
    return {"n": len(hits), "last": hits[:5], "first": hits[-1]}


def mention_pattern(sec, item):
    name = item["n"]
    if sec == "cli":
        if item["kind"] != "flag" or not name.startswith("--"):
            return None
        return re.compile(r"`" + re.escape(name) + r"[`= \[<]")
    if sec == "slash":
        return re.compile(r"`" + re.escape(name) + r"[` ]")
    if sec in ("settings", "env"):
        return re.compile(r"`" + re.escape(name) + r"[`.=:]")
    if sec == "hooks" and item.get("kind") == "event":
        return re.compile(r"`" + re.escape(name) + r"`")
    return None


class Cli:
    """Resolve a `claude ...` command line against the reference (same rules as the page's explainer)."""

    def __init__(self, items):
        self.cmds = {i["id"][4:]: i for i in items if i["kind"] == "cmd"}
        self.flags = {}
        for i in items:
            if i["kind"] == "flag":
                for name in i["long"] + i["short"]:
                    self.flags[(i["cmd"], name)] = i
        self.alias = {}
        for path, c in self.cmds.items():
            parent = path.rsplit(" ", 1)[0] if " " in path else ""
            for a in c.get("alias", []):
                self.alias[(parent, a)] = path

    def check(self, line):
        """Return the list of unknown flags in one command line (pipes and env prefixes allowed)."""
        bad = []
        try:
            toks = shlex.split(line, posix=True)
        except ValueError:
            return [f"unparsable: {line}"]
        i = 0
        while i < len(toks):
            if toks[i] != "claude":
                i += 1
                continue
            i += 1
            path, can_descend = "", True
            while i < len(toks) and toks[i] not in ("|", "&&", "||", ";", ">", "<", ">>"):
                t = toks[i]
                if t == "--":
                    break
                if t.startswith("-") and len(t) > 1:
                    name = t.split("=", 1)[0]
                    flag = self.flags.get((path, name)) or (self.flags.get(("", name)) if path in ("", "agents") else None)
                    if not flag:
                        bad.append(f"{('claude ' + path).strip()} {name}")
                    elif "=" not in t and flag["arg"].startswith("<") and i + 1 < len(toks):
                        i += 1
                elif can_descend:
                    child = (path + " " + t).strip()
                    child = self.alias.get((path, t), child)
                    if child in self.cmds:
                        path = child
                    else:
                        can_descend = False
                i += 1
        return bad


def main():
    allow_missing = "--allow-missing" in sys.argv
    DATA.mkdir(exist_ok=True)
    log = json.loads((CACHE / "work" / "changelog.json").read_text())
    sources = json.loads((CACHE / "docs" / "sources.json").read_text())
    counts, missing, stale, orphans, index = {}, {}, {}, {}, []
    cli = None
    for sec, title, blurb in SECTIONS:
        src = load(sec)
        ko_path = ROOT / "content" / "ko" / f"{sec}.json"
        notes = json.loads(ko_path.read_text()) if ko_path.exists() else {}
        ids = {i["id"] for i in src["items"]}
        orphans[sec] = sorted(k for k in notes if k not in ids)
        items, groups = [], []
        for item in src["items"]:
            note = notes.get(item["id"])
            out = {k: v for k, v in item.items() if k not in DROP and v not in ("", [], None, False)}
            out["g"] = group_ko(item["g"])
            if out["g"] not in groups:
                groups.append(out["g"])
            if note:
                out.update({k: v for k, v in note.items() if k != "h" and v})
                if note["h"] != item["h"]:
                    out["stale"] = 1
                    stale.setdefault(sec, []).append(item["id"])
            else:
                missing.setdefault(sec, []).append(item["id"])
            pat = mention_pattern(sec, item)
            hit = mentions(log, pat) if pat else None
            if hit:
                out["log"] = hit
            items.append(out)
        if sec == "cli":
            cli = Cli(src["items"])
        counts[sec] = len(items)
        (DATA / f"{sec}.json").write_text(json.dumps(
            {"id": sec, "title": title, "blurb": blurb, "groups": groups, "items": items}, ensure_ascii=False, separators=(",", ":")))
        index.append({"id": sec, "title": title, "blurb": blurb, "count": len(items)})

    (DATA / "changelog.json").write_text(json.dumps(
        [[v["v"], v["date"], v["n"]] for v in log], ensure_ascii=False, separators=(",", ":")))

    cards_doc = json.loads((ROOT / "content" / "cards.json").read_text())
    unconfirmed, confirmed = [], 0
    names = {sec: {i["id"] for i in load(sec)["items"]} for sec, _, _ in SECTIONS}
    bad_refs = []
    for card in cards_doc["cards"]:
        lines = [card["command"], *[e["code"] for e in card.get("examples", [])]]
        for line in lines:
            for sub in line.split("\n"):
                found = cli.check(sub)
                unconfirmed += [f"{card['id']}: {b}" for b in found]
        for opt in card.get("options", []):
            path, _, flag = opt["flag"].rpartition(" ")
            path = path.replace("claude", "").strip()
            if opt["flag"].startswith(("-", "claude")) and flag.startswith("-"):
                ok = (path, flag) in cli.flags
                opt["ok"] = ok
                confirmed += ok
                if not ok:
                    unconfirmed.append(f"{card['id']}: option {opt['flag']}")
        for ref in card.get("refs", []):
            sec, _, rid = ref.partition(":")
            if rid not in names.get(sec, ()):
                bad_refs.append(f"{card['id']}: {ref}")

    help_version = load("cli")["version"]
    meta = {
        "generated": datetime.date.today().isoformat(),
        "help_version": help_version,
        "docs_version": log[0]["v"], "docs_date": log[0]["date"], "docs_fetched": sources["fetched"],
        "docs_pages": len(sources["files"]),
        "counts": {**counts, "total": sum(counts.values()), "versions": len(log), "cards": len(cards_doc["cards"]),
                   "card_flags_confirmed": confirmed},
        "missing_ko": {k: len(v) for k, v in missing.items()},
        "stale_ko": stale,
        "card_flags_unconfirmed": unconfirmed,
    }
    (DATA / "site.json").write_text(json.dumps(
        {"meta": meta, "sections": index, "categories": cards_doc["categories"], "cards": cards_doc["cards"]},
        ensure_ascii=False, separators=(",", ":")))

    print(f"help {help_version} · docs {log[0]['v']} · entries {meta['counts']['total']} · cards {len(cards_doc['cards'])}")
    for sec, ids in missing.items():
        print(f"  no Korean note: {sec} {len(ids)}  e.g. {ids[:3]}")
    for sec, ids in stale.items():
        print(f"  official text changed since the note was written: {sec} {len(ids)}  e.g. {ids[:3]}")
    for sec, ids in orphans.items():
        if ids:
            print(f"  notes for entries no longer in the reference: {sec} {len(ids)}  e.g. {ids[:3]}")
    for line in unconfirmed + bad_refs:
        print("  card:", line)
    size = sum(p.stat().st_size for p in DATA.glob("*.json"))
    print(f"data pack {size / 1e6:.2f} MB")
    return 1 if (missing and not allow_missing) or unconfirmed or bad_refs else 0


if __name__ == "__main__":
    sys.exit(main())
