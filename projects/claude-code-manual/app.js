/* Claude Code CLI Manual — static single-page app over the generated data pack (./data).
   Data: pipeline/extract.py (claude --help + official docs), pipeline/build.py (Korean notes, cards checked
   against the reference). Nothing about the CLI is hard-coded here. */
(() => {
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const view = $("#view");
const searchInput = $("#searchInput");
const RISK = { read: "조회", modify: "변경", danger: "위험" };
const TITLE = "Claude Code CLI Manual — 한국어 레퍼런스";
const LOG_URL = "https://code.claude.com/docs/en/changelog#";

let S = null;
const SEC = {};               // section id -> { id, title, blurb, groups, items }
const cmds = new Map();       // "mcp add" -> command entry ("" is the root)
const flagsOf = new Map();    // "mcp add" -> [flag entries]
const byId = new Map();       // "settings:model" -> entry
const xref = new Map();       // name as written in notes -> href

/* ---------- helpers ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const getJSON = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); });
const terms = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const cmdHref = (path, flag) => `#/c${path ? "/" + path.split(" ").map(encodeURIComponent).join("/") : ""}${flag ? `?f=${encodeURIComponent(flag)}` : ""}`;
const itemHref = (sec, id) => `#/s/${sec}?id=${encodeURIComponent(id)}`;
const hrefOf = (it) => (it._sec !== "cli" ? itemHref(it._sec, it.id) : it.kind === "cmd" ? cmdHref(it.id.slice(4)) : cmdHref(it.cmd || "", it.n));
const ext = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);

/* Korean notes use `code` and **bold** only. A code span that names another entry becomes a link to it. */
function rich(text, self) {
  const out = [];
  String(text || "").split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach((part) => {
    if (part.startsWith("`") && part.length > 2) {
      const body = part.slice(1, -1);
      const key = body.split(/[ =(<[]/)[0];
      const href = xref.get(body) || xref.get(key);
      const code = h("code", {}, body);
      out.push(href && href !== self ? h("a", { class: "xref", href }, code) : code);
    } else if (part.startsWith("**") && part.length > 4) out.push(h("strong", {}, part.slice(2, -2)));
    else if (part) out.push(part);
  });
  return out;
}
async function copyText(text, button) {
  const status = $("#copyStatus");
  try {
    await navigator.clipboard.writeText(text);
    if (button) { const old = button.textContent; button.textContent = "복사됨"; setTimeout(() => { button.textContent = old; }, 1500); }
    status.textContent = "복사되었습니다.";
  } catch {
    status.textContent = "클립보드에 접근할 수 없습니다. 직접 선택해 복사하세요.";
  }
}
function codeLine(text) {
  const btn = h("button", { class: "copy-button", type: "button" }, "복사");
  btn.addEventListener("click", () => copyText(text, btn));
  return h("div", { class: "command-line copyable" }, h("code", {}, text), btn);
}
function logNote(log) {
  if (!log) return null;
  const links = log.last.map((v, i) => [i ? ", " : "", ext(LOG_URL + v.replace(/\./g, "-"), v)]);
  return h("span", { title: "공식 변경 이력에서 이 이름이 언급된 버전" }, "변경 이력 언급 ", links,
    log.n > log.last.length ? [` 외 ${log.n - log.last.length}개 · 가장 이른 언급 `, ext(LOG_URL + log.first.replace(/\./g, "-"), log.first)] : null);
}

/* ---------- routing ---------- */
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || "home", args: parts.slice(1), q: new URLSearchParams(query) };
}
function render() {
  const route = parseRoute();
  const nav = route.name === "s" ? route.args[0] : { home: "home", c: "cli", cli: "cli", x: "x", j: "j", about: "about", log: "about" }[route.name] || "home";
  $$(".topnav a").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === nav));
  renderSidebar(route);
  if (route.name !== "home") searchInput.value = "";
  else if (document.activeElement !== searchInput) searchInput.value = route.q.get("q") || "";
  view.replaceChildren();
  document.title = TITLE;
  try {
    if (route.name === "c") viewCommand(route.args.join(" "), route.q.get("f"));
    else if (route.name === "cli") viewCommands();
    else if (route.name === "s" && route.args[0] === "cli") viewCommands();
    else if (route.name === "s") viewSection(route);
    else if (route.name === "x") viewExplain(route.q.get("q") || "");
    else if (route.name === "j") viewJson();
    else if (route.name === "log") viewLog();
    else if (route.name === "about") viewAbout();
    else viewHome(route);
  } catch (err) {
    view.replaceChildren(h("div", { class: "notice warn" }, `화면을 그리지 못했습니다: ${err.message}`));
  }
}

/* ---------- sidebar ---------- */
function renderSidebar(route) {
  const cat = route.name === "home" ? (route.q.get("cat") || "") : null;
  const counts = new Map();
  S.cards.forEach((c) => counts.set(c.category, (counts.get(c.category) || 0) + 1));
  const item = (label, count, href, active) => h("a", { class: "category-pill" + (active ? " is-active" : ""), href }, label, h("span", {}, String(count)));
  const cur = route.name === "s" ? route.args[0] : ["c", "cli"].includes(route.name) ? "cli" : null;
  $("#sideNav").replaceChildren(
    item("전체 작업 카드", S.cards.length, "#/", cat === ""),
    ...S.categories.filter((c) => counts.get(c.id)).map((c) => item(c.label, counts.get(c.id), `#/?cat=${c.id}`, cat === c.id)),
    h("div", { class: "side-sep" }, "레퍼런스"),
    ...S.sections.map((s) => item(s.title, s.count, s.id === "cli" ? "#/cli" : `#/s/${s.id}`, cur === s.id)),
    h("div", { class: "side-sep" }, "도구"),
    item("명령줄 해설", "→", "#/x", route.name === "x"),
    item("설정 파일 해설", "→", "#/j", route.name === "j"),
    item("버전별 변경 이력", S.meta.counts.versions, "#/log", route.name === "log"));
  const m = S.meta;
  $("#sideNote").replaceChildren(
    h("strong", {}, "기준 버전"),
    h("p", {}, `도움말 ${m.help_version} · 문서 ${m.docs_version}`),
    h("p", {}, `항목 ${m.counts.total.toLocaleString()}개 · ${m.generated} 생성`),
    h("a", { href: "#/about" }, "출처와 한계 →"));
}

/* ---------- search ---------- */
function hay(it) {
  if (!it._hay) it._hay = [it.n, it.sig, it.t, it.ko, it.fix, it.help, it.g, it.usage, (it.msgs || []).join(" "), (it.long || []).join(" "), (it.short || []).join(" "),
    (it.alias || []).join(" "), it.kind === "flag" ? `claude ${it.cmd}` : ""].filter(Boolean).join(" ").toLowerCase();
  return it._hay;
}
function score(it, ts, q) {
  const name = it.n.toLowerCase();
  if (name === q || (it.long || []).concat(it.short || []).includes(q)) return 0;
  if (name.startsWith(q)) return 1;
  if (ts.every((t) => name.includes(t))) return 2;
  if ((it.t || "").toLowerCase().includes(q) || (it.msgs || []).some((m) => m.toLowerCase().includes(q))) return 3;
  return 4;
}
function searchSection(sec, q) {
  const ts = terms(q), lower = q.toLowerCase();
  return SEC[sec].items.filter((it) => ts.every((t) => hay(it).includes(t)))
    .map((it) => [score(it, ts, lower), it]).sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length).map((x) => x[1]);
}

/* ---------- reference rows ---------- */
function badges(it) {
  const out = [];
  const add = (cls, text, title) => out.push(h("span", { class: `badge ${cls}`, title }, text));
  if (it._sec === "slash" && it.g !== "내장 명령") add("b-kind", it.g);
  if (it._sec === "settings" && it.scope) add("", it.scope, "이 키를 둘 수 있는 설정 파일 범위");
  if (it._sec === "tools") add(it.g === "권한 필요" ? "b-warn" : "", it.g);
  if (it._sec === "files" && it.commit) add("b-ko", "git에 커밋", "팀과 공유하도록 저장소에 커밋하는 파일");
  if (it.kind === "action") add(it.def && it.def !== "(unbound)" ? "b-ko" : "", it.def && it.def !== "(unbound)" ? it.def : "기본 키 없음", "기본 단축키");
  if (it.kind === "flag" && it.src === "docs") add("b-src", "문서에만 있음", `claude --help (${S.meta.help_version}) 에는 나오지 않고 공식 문서에만 있는 플래그`);
  if (it.kind === "flag" && it.src === "help") add("b-src", "도움말에만 있음", "claude --help 에는 나오지만 공식 CLI 문서 표에는 없는 플래그");
  if (it.kind === "cmd" && it.src === "docs") add("b-src", "문서에만 있음", `claude --help (${S.meta.help_version}) 의 명령 목록에는 없고 공식 문서에만 있는 명령`);
  if (it.stale) add("b-warn", "원문 변경됨", "이 설명을 쓴 뒤 공식 원문이 바뀌었습니다. 공식 문서를 함께 확인하세요.");
  return out;
}
function refRow(it, opts = {}) {
  const self = hrefOf(it);
  const facts = [];
  const fact = (k, v) => { if (v && (!Array.isArray(v) || v.length)) facts.push(h("dt", {}, k), h("dd", {}, v)); };
  if (it._sec === "settings") { fact("타입", rich(it.type, self)); fact("기본값", rich(it.def, self)); }
  if (it.kind === "flag") {
    fact("받는 값", it.choices && it.choices.map((c, i) => [i ? " · " : "", h("code", {}, c)]));
    fact("기본값", it.def && h("code", {}, it.def));
  }
  if (it.matchers) fact("매처 값", it.matchers.map((c, i) => [i ? " · " : "", h("code", {}, c)]));
  if (it.fields) fact("필드", it.fields.map((c, i) => [i ? " · " : "", h("code", {}, c)]));
  if (it.alias) fact("별칭", it.alias.map((c, i) => [i ? " · " : "", h("code", {}, c)]));
  const label = it.kind === "flag" ? [...(it.short || []), ...(it.long || [])].join(", ") + (it.arg ? " " + it.arg : "") : it.t ? it.t : it.sig || it.n;
  const sub = it.t ? it.n : it.kind === "flag" && opts.showCmd ? `claude ${it.cmd}`.trim() : it._sec === "docs" ? null : null;
  const example = it.ex && typeof it.ex === "string" ? (it._sec === "settings" ? h("div", { class: "ref-ex" }, h("pre", {}, it.ex)) : h("div", { class: "ref-ex" }, codeLine(it.ex))) : null;
  return h("article", { class: "ref-row", id: opts.anchor || null, "data-id": it.id },
    h("div", { class: "ref-term" },
      h("div", { class: "ref-name" }, opts.link ? h("a", { href: self }, label) : label),
      sub ? h("span", { class: "ref-sub mono" }, sub) : null,
      opts.pick ? h("div", { class: "opt-flags" }, h("button", { class: "opt-flag", type: "button", "data-flag": it.n, title: "조합에 추가", onclick: () => opts.pick(it) }, "조합에 추가")) : null,
      h("div", { class: "ref-badges" }, badges(it), opts.showSec ? h("span", { class: "badge" }, SEC[it._sec].title) : null)),
    h("div", { class: "ref-body" },
      it.msgs && it.msgs.length ? h("div", { class: "msg-list" }, it.msgs.slice(0, 6).map((m) => h("code", {}, m)), it.msgs.length > 6 ? h("small", { class: "muted" }, `외 ${it.msgs.length - 6}개 메시지`) : null) : null,
      it.ko ? h("p", {}, rich(it.ko, self)) : h("p", { class: "muted" }, "한국어 설명이 아직 없습니다. 아래 공식 문서를 확인하세요."),
      it.fix ? h("div", { class: "ref-fix" }, h("strong", {}, "조치"), rich(it.fix, self)) : null,
      it.help && it.kind ? h("p", { class: "ref-help", lang: "en", title: "claude --help 원문" }, it.help) : null,
      facts.length ? h("dl", { class: "ref-facts" }, facts) : null,
      example,
      h("div", { class: "ref-foot" }, it.u ? ext(it.u, "공식 문서 ↗") : null, logNote(it.log))));
}
function refList(items, opts) { return h("div", { class: "ref-list" }, items.map((it) => refRow(it, opts))); }

/* ---------- home ---------- */
function viewHome(route) {
  const q = (route.q.get("q") || "").trim(), cat = route.q.get("cat") || "", only = route.q.get("id") || "";
  const m = S.meta;
  if (!q && !cat && !only) {
    view.append(h("section", { class: "intro" },
      h("h1", {}, "Claude Code CLI 레퍼런스"),
      h("p", { class: "lede" }, "터미널에서 쓰는 Claude Code의 명령, 플래그, 슬래시 명령, 설정, 환경 변수, 오류 메시지를 한국어로 정리했습니다. 검색하거나 아래에서 고르세요."),
      h("p", { class: "scope-note" }, `항목 ${m.counts.total.toLocaleString()}개 · 작업 카드 ${m.counts.cards}개`,
        h("span", {}, `claude --help ${m.help_version} · 공식 문서 ${m.docs_version} (${m.docs_fetched} 수집)`))),
      h("div", { class: "sec-grid" }, S.sections.map((s) => h("a", { class: "sec-card", href: s.id === "cli" ? "#/cli" : `#/s/${s.id}` },
        h("strong", {}, s.title, h("span", {}, String(s.count))), h("small", {}, s.blurb)))));
  }
  if (q) {
    let total = 0;
    const blocks = S.sections.map((s) => {
      const hits = searchSection(s.id, q);
      total += hits.length;
      if (!hits.length) return null;
      const more = s.id === "cli" ? null : `#/s/${s.id}?q=${encodeURIComponent(q)}`;
      return h("section", { class: "result-block" },
        h("div", { class: "section-head" }, h("h2", {}, s.title), h("span", { class: "result-count" }, `${hits.length}개`)),
        refList(hits.slice(0, 6), { link: true, showCmd: true }),
        hits.length > 6 && more ? h("a", { class: "more-link", href: more }, `${s.title}에서 ${hits.length}개 모두 보기 →`) : null,
        hits.length > 6 && !more ? h("p", { class: "muted small" }, `상위 6개만 표시했습니다. 검색어를 더 구체적으로 적어 보세요.`) : null);
    }).filter(Boolean);
    view.append(h("div", { class: "section-head" }, h("h2", {}, `'${q}' 검색 결과`), h("span", { class: "result-count" }, `레퍼런스 ${total}개`)), ...blocks);
    if (!total) view.append(h("p", { class: "empty" }, "레퍼런스에서 일치하는 항목이 없습니다. 영어 이름(예: resume, sandbox)으로도 찾아보세요."));
  }
  const ts = terms(q);
  const cardHay = (c) => (c._hay ||= [c.title, c.summary, c.command, ...c.options.map((o) => `${o.flag} ${o.desc}`), ...c.examples.map((e) => `${e.label} ${e.code}`), ...c.warnings].join(" ").toLowerCase());
  const cards = S.cards.filter((c) => (!only || c.id === only) && (!cat || c.category === cat) && ts.every((t) => cardHay(c).includes(t)));
  const title = cat ? S.categories.find((c) => c.id === cat)?.label : "작업 카드";
  const wrap = h("section", {}, h("div", { class: "section-head list-heading" }, h("div", {}, h("h2", {}, title), h("span", { class: "result-count" }, `${cards.length}개`)),
    (q || cat || only) ? h("a", { class: "button", href: "#/" }, "초기화") : null));
  if (!cards.length) wrap.append(h("p", { class: "empty" }, "일치하는 작업 카드가 없습니다."));
  S.categories.forEach((c) => {
    const items = cards.filter((x) => x.category === c.id);
    if (items.length) wrap.append(h("section", { class: "command-section" },
      h("div", { class: "command-section-head" }, h("h3", {}, c.label), h("span", { class: "result-count" }, `${items.length}개`)), h("div", {}, items.map((x) => renderCard(x, !!only)))));
  });
  view.append(wrap);
}
function refLink(ref) {
  const it = byId.get(ref);
  if (!it) return null;
  return h("a", { class: "man-link", href: hrefOf(it) }, h("span", { class: "mono" }, it.kind === "flag" ? it.n : it.t || it.n), h("span", { "aria-hidden": "true" }, " →"));
}
function renderCard(card, open) {
  const inside = card.command.startsWith("/");
  return h("article", { class: "command-card", id: `card-${card.id}` },
    h("div", { class: "card-head" }, h("div", {}, h("h3", {}, card.title, h("span", { class: `badge risk-${card.risk}` }, RISK[card.risk] || card.risk)), h("p", { class: "summary" }, card.summary))),
    codeLine(card.command),
    h("div", { class: "man-links" }, inside ? null : h("a", { class: "man-link", href: `#/x?q=${encodeURIComponent(card.command)}` }, "이 명령 풀어 보기", h("span", { "aria-hidden": "true" }, " →")), card.refs.map(refLink)),
    h("details", { class: "command-details", open },
      h("summary", {}, "옵션 · 예시 · 주의사항"),
      h("div", { class: "details-grid" },
        card.options.length ? h("div", { class: "detail-block" }, h("div", { class: "block-head" }, h("strong", {}, inside ? "관련 명령" : "자주 쓰는 옵션")),
          h("div", { class: "option-list" }, card.options.map((o) => h("div", { class: "option-item" }, h("strong", {}, o.flag),
            h("span", {}, o.desc, o.ok ? h("span", { class: "verified", title: "레퍼런스의 플래그 목록에서 확인됨" }, "레퍼런스 확인") : null))))) : null,
        card.examples.length ? h("div", { class: "detail-block" }, h("div", { class: "block-head" }, h("strong", {}, "예시")),
          h("div", { class: "example-list" }, card.examples.map((e) => h("div", { class: "example-item" }, h("strong", {}, e.label), codeLine(e.code))))) : null,
        card.warnings.length ? h("div", { class: "detail-block detail-wide warning-block" }, h("div", { class: "block-head" }, h("strong", {}, "주의점")), h("ul", { class: "warning-list" }, card.warnings.map((w) => h("li", {}, w)))) : null)));
}

/* ---------- generic section ---------- */
function viewSection(route) {
  const sec = SEC[route.args[0]];
  if (!sec) { view.append(h("div", { class: "notice warn" }, "없는 분야입니다.")); return; }
  const group = route.q.get("g") || "", target = route.q.get("id") || "";
  document.title = `${sec.title} — Claude Code CLI Manual`;
  const counts = new Map();
  sec.items.forEach((it) => counts.set(it.g, (counts.get(it.g) || 0) + 1));
  const filter = h("input", { type: "search", class: "opt-filter", placeholder: `${sec.title} 안에서 찾기`, "aria-label": "필터", spellcheck: "false", value: route.q.get("q") || "" });
  const count = h("span", { class: "result-count" });
  const body = h("div", {});
  const draw = () => {
    const q = filter.value.trim();
    let items = q ? searchSection(sec.id, q) : sec.items;
    if (group) items = items.filter((it) => it.g === group);
    count.textContent = `${items.length.toLocaleString()} / ${sec.items.length.toLocaleString()}개`;
    body.replaceChildren();
    if (!items.length) { body.append(h("p", { class: "empty" }, "일치하는 항목이 없습니다.")); return; }
    if (q || group) { body.append(refList(items)); return; }
    sec.groups.forEach((g) => {
      const part = items.filter((it) => it.g === g);
      if (part.length) body.append(sec.groups.length > 1 ? h("h3", { class: "group-head" }, g, h("span", { class: "result-count" }, ` ${part.length}개`)) : null, refList(part));
    });
  };
  filter.addEventListener("input", debounce(draw, 120));
  view.append(
    h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), ` / ${sec.title}`),
    h("section", { class: "intro" }, h("h1", {}, sec.title), h("p", { class: "lede" }, sec.blurb)),
    sec.groups.length > 1 ? h("nav", { class: "group-chips", "aria-label": "분류" },
      h("a", { href: `#/s/${sec.id}`, class: group ? "" : "is-active" }, "전체", h("span", {}, String(sec.items.length))),
      sec.groups.map((g) => h("a", { href: `#/s/${sec.id}?g=${encodeURIComponent(g)}`, class: g === group ? "is-active" : "" }, g, h("span", {}, String(counts.get(g)))))) : null,
    h("div", { class: "opt-tools" }, filter, count), body);
  draw();
  if (target) requestAnimationFrame(() => {
    const el = $$(".ref-row", body).find((r) => r.dataset.id === target);
    if (el) { el.classList.add("is-target"); el.scrollIntoView({ block: "center" }); }
  });
}

/* ---------- commands ---------- */
function cmdRow(c) {
  const path = c.id.slice(4), n = (flagsOf.get(path) || []).length;
  return h("a", { class: "cmd-row", href: cmdHref(path) },
    h("span", { class: "cmd-name", style: `padding-left:${Math.max(0, path.split(" ").length - 1) * 14}px` }, c.n),
    h("span", { class: "cmd-desc" }, c.ko ? rich(c.ko.split(/(?<=[.다])\s/)[0]) : c.help || "—"),
    h("span", { class: "cmd-meta" }, c.src === "docs" ? h("span", { class: "badge b-src" }, "문서에만 있음") : null, h("span", { class: "nopt" }, n ? `플래그 ${n}` : "")));
}
function viewCommands() {
  const all = SEC.cli.items.filter((i) => i.kind === "cmd");
  document.title = `명령·플래그 — Claude Code CLI Manual`;
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), " / 명령·플래그"),
    h("section", { class: "intro" }, h("h1", {}, "명령·플래그"),
      h("p", { class: "lede" }, `셸에서 치는 claude 명령 ${all.length}개와 플래그 ${SEC.cli.items.length - all.length}개입니다. 설치된 claude ${S.meta.help_version} 의 --help 출력과 공식 문서를 합쳤습니다.`)),
    h("section", { class: "result-block" }, h("div", { class: "cmd-list" }, all.map(cmdRow))));
}
function viewCommand(path, focus) {
  const cmd = cmds.get(path);
  if (!cmd) { view.append(h("div", { class: "notice warn" }, `'claude ${path}' 은 레퍼런스에 없는 명령입니다. `, h("a", { href: "#/cli" }, "명령 목록"), "에서 찾아보세요.")); return; }
  const flags = flagsOf.get(path) || [];
  const subs = [...cmds.values()].filter((c) => { const p = c.id.slice(4); return p && p !== path && (path ? p.startsWith(path + " ") : true) && p.split(" ").length === (path ? path.split(" ").length + 1 : 1); });
  const parts = path ? path.split(" ") : [];
  document.title = `${cmd.n} — Claude Code CLI Manual`;
  view.append(
    h("div", { class: "breadcrumb" }, h("a", { href: "#/cli" }, "명령·플래그"), " / ", path ? h("a", { href: cmdHref("") }, "claude") : "claude",
      parts.map((p, i) => [" ", i < parts.length - 1 && cmds.has(parts.slice(0, i + 1).join(" ")) ? h("a", { href: cmdHref(parts.slice(0, i + 1).join(" ")) }, p) : p])),
    h("section", { class: "intro cmd-intro" }, h("h1", { class: "mono" }, cmd.n),
      h("p", { class: "lede" }, cmd.ko ? rich(cmd.ko, cmdHref(path)) : cmd.help || ""),
      cmd.help && cmd.ko ? h("p", { class: "muted en-line", lang: "en" }, cmd.help) : null,
      h("div", { class: "ref-badges" }, badges(cmd), cmd.alias ? h("span", { class: "badge" }, `별칭: ${cmd.alias.join(", ")}`) : null),
      h("div", { class: "ref-foot" }, ext(cmd.u, "공식 문서 ↗"))));
  view.append(h("section", { class: "block", id: "synopsis" }, h("h2", {}, "사용 형식"), codeLine(cmd.usage || cmd.n),
    cmd.args ? h("dl", { class: "ref-facts" }, cmd.args.map((a) => [h("dt", {}, h("code", {}, a.sig)), h("dd", { lang: "en" }, a.text)])) : null,
    cmd.forms && cmd.forms.length > 1 ? h("div", {}, h("p", { class: "muted small" }, "공식 문서에 실린 사용 형태"), cmd.forms.map(([form, ex]) => codeLine(ex || form))) : null));
  if (cmd.ex && cmd.ex.length) view.append(h("section", { class: "block", id: "examples" },
    h("div", { class: "section-head" }, h("h2", {}, "예시"), h("span", { class: "result-count" }, `${cmd.ex.length}개 · 도움말·공식 문서에 실린 예시`)),
    cmd.ex.map(([code, label]) => h("div", { class: "example-item" }, label ? h("strong", { lang: "en" }, label) : null, codeLine(code)))));
  if (subs.length) view.append(h("section", { class: "block", id: "subcommands" },
    h("div", { class: "section-head" }, h("h2", {}, "하위 명령"), h("span", { class: "result-count" }, `${subs.length}개`)), h("div", { class: "cmd-list" }, subs.map(cmdRow))));

  const picked = [];
  const builderCode = h("code", {}, cmd.n);
  const builder = h("div", { class: "builder copyable" }, h("span", { class: "builder-label" }, "조합"), builderCode,
    h("button", { class: "copy-button", type: "button", onclick: (e) => copyText(builderCode.textContent, e.currentTarget) }, "복사"),
    h("button", { class: "copy-button", type: "button", onclick: () => { picked.length = 0; sync(); } }, "비우기"));
  function sync() {
    builderCode.textContent = [cmd.n, ...picked.map((f) => (f.arg ? `${f.n} ${f.arg}` : f.n))].join(" ");
    builder.classList.toggle("has-items", picked.length > 0);
    $$(".opt-flag", view).forEach((b) => b.classList.toggle("is-picked", picked.some((f) => f.n === b.dataset.flag)));
  }
  const pick = (f) => { const i = picked.indexOf(f); if (i >= 0) picked.splice(i, 1); else picked.push(f); sync(); };
  const filter = h("input", { type: "search", class: "opt-filter", placeholder: "플래그 필터 — 예: resume, 권한, json", "aria-label": "플래그 필터", spellcheck: "false" });
  const count = h("span", { class: "result-count" });
  const rows = flags.map((f) => ({ f, el: refRow(f, { pick }) }));
  const apply = () => {
    const ts = terms(filter.value);
    let n = 0;
    rows.forEach((r) => { const ok = ts.every((t) => hay(r.f).includes(t)); r.el.hidden = !ok; n += ok; });
    count.textContent = ts.length ? `${n} / ${flags.length}개` : `${flags.length}개`;
  };
  filter.addEventListener("input", apply);
  view.append(h("section", { class: "block", id: "options" }, h("div", { class: "section-head" }, h("h2", {}, "플래그"), count),
    flags.length ? [h("div", { class: "opt-tools" }, filter), builder, h("div", { class: "ref-list" }, rows.map((r) => r.el))]
      : h("div", { class: "notice" }, cmd.src === "docs" ? `이 명령은 claude --help (${S.meta.help_version}) 의 목록에 없어 플래그를 수집하지 못했습니다. 공식 문서를 확인하세요.` : "이 명령에는 --help 외의 플래그가 없습니다.")));
  apply();
  if (focus) requestAnimationFrame(() => {
    const r = rows.find((x) => x.f.n === focus || (x.f.long || []).includes(focus) || (x.f.short || []).includes(focus));
    if (r) { r.el.classList.add("is-target"); r.el.scrollIntoView({ block: "center" }); }
  });
}

/* ---------- explain a command line ---------- */
function tokenize(line) {
  const out = [];
  let cur = "", quote = "", has = false;
  const push = () => { if (has) out.push({ t: cur }); cur = ""; has = false; };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) { if (ch === quote) quote = ""; else if (ch === "\\" && quote === '"' && i + 1 < line.length) cur += line[++i]; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; has = true; continue; }
    if (ch === "\\" && i + 1 < line.length) { if (line[i + 1] !== "\n") cur += line[i + 1]; i += 1; has = true; continue; }
    if (/\s/.test(ch)) { push(); continue; }
    const two = line.slice(i, i + 2);
    if (two === "&&" || two === "||") { push(); out.push({ op: two }); i += 1; continue; }
    if (ch === "|" || ch === ";") { push(); out.push({ op: ch }); continue; }
    cur += ch; has = true;
  }
  push();
  return out;
}
const OPS = { "|": "앞 명령의 출력을 뒤 명령의 입력으로 연결", "&&": "앞 명령이 성공하면 뒤 명령 실행", "||": "앞 명령이 실패하면 뒤 명령 실행", ";": "이어서 실행" };
function findFlag(path, name) {
  return (flagsOf.get(path) || []).find((f) => (f.long || []).includes(name) || (f.short || []).includes(name));
}
function explainSegment(toks) {
  const rows = [];
  let i = 0;
  while (i < toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i])) {
    const name = toks[i].split("=")[0], it = byId.get(`env:${name}`);
    rows.push(it ? { tok: toks[i], text: rich(it.ko), href: hrefOf(it), tag: "환경 변수" } : { tok: toks[i], miss: "환경 변수 지정 — 레퍼런스의 환경 변수 목록에 없는 이름입니다." });
    i += 1;
  }
  if (toks[i] !== "claude") {
    if (i < toks.length) rows.push({ tok: toks.slice(i).join(" "), text: "Claude Code 명령이 아닙니다. 이 해설은 claude 로 시작하는 부분만 풀어 줍니다.", plain: true });
    return rows;
  }
  let path = "", descend = true;
  rows.push({ tok: "claude", text: rich(cmds.get("").ko || "Claude Code 실행"), href: cmdHref("") });
  i += 1;
  let positional = 0;
  for (; i < toks.length; i += 1) {
    const t = toks[i];
    if (t === "--") { rows.push({ tok: "--", text: "여기서부터는 옵션으로 해석하지 않습니다. 뒤의 내용은 그대로 인자로 넘어갑니다.", plain: true }); rows.push({ tok: toks.slice(i + 1).join(" "), text: "인자", plain: true }); break; }
    if (t.startsWith("-") && t.length > 1) {
      const [name, inline] = t.includes("=") ? [t.slice(0, t.indexOf("=")), t.slice(t.indexOf("=") + 1)] : [t, null];
      let f = findFlag(path, name);
      if (!f && /^-[A-Za-z]{2,}$/.test(name)) {
        const each = name.slice(1).split("").map((c) => findFlag(path, "-" + c));
        if (each.every(Boolean)) { each.forEach((x, k) => rows.push({ tok: k ? `(-${name[k + 1]})` : `${name} → -${name[1]}`, text: rich(x.ko), href: hrefOf(x) })); continue; }
      }
      if (!f) { rows.push({ tok: t, miss: `'${("claude " + path).trim()}' 의 플래그 목록에 없습니다. 오타이거나, 이 버전(${S.meta.help_version})에 없는 플래그일 수 있습니다.` }); continue; }
      let value = inline;
      const arg = f.arg || "";
      if (value == null && arg) {
        const variadic = arg.includes("...");
        const takes = () => i + 1 < toks.length && (arg.startsWith("<") ? true : !toks[i + 1].startsWith("-"));
        if (variadic) { const vals = []; while (i + 1 < toks.length && !toks[i + 1].startsWith("-")) vals.push(toks[++i]); value = vals.length ? vals.join(" ") : null; }
        else if (takes()) value = toks[++i];
      }
      const bad = value != null && f.choices && !value.split(",").every((v) => f.choices.includes(v)) ? ` — claude --help 의 허용 값 목록(${f.choices.join(", ")})에 없는 값입니다. 공식 문서도 확인하세요.` : "";
      rows.push({ tok: value != null && inline == null ? `${t} ${value}` : t, text: [rich(f.ko || f.help), bad ? h("strong", { class: "warn-text" }, bad) : null], href: hrefOf(f), warn: !!bad,
        note: arg.startsWith("<") && value == null ? "값이 필요한 플래그인데 값이 없습니다." : null });
      continue;
    }
    const child = (path + " " + t).trim();
    const resolved = cmds.has(child) ? child : [...cmds.keys()].find((p) => p && (path ? p.startsWith(path + " ") : !p.includes(" ")) && p.split(" ").length === child.split(" ").length && (cmds.get(p).alias || []).includes(t));
    if (descend && resolved) { path = resolved; rows.push({ tok: t, text: rich(cmds.get(path).ko || cmds.get(path).help), href: cmdHref(path), tag: "하위 명령" }); continue; }
    descend = false;
    positional += 1;
    rows.push({ tok: t, text: path ? `인자 — 사용 형식: ${cmds.get(path).usage || ""}` : positional === 1 ? "프롬프트 — Claude에게 보낼 첫 메시지입니다." : "추가 인자", plain: true });
  }
  return rows;
}
function exRows(rows) {
  return h("div", { class: "ex-seg" }, rows.map((r) => h("div", { class: "ex-row" + (r.miss || r.warn ? " miss" : "") + (r.indent ? ` ex-indent-${r.indent}` : "") },
    r.href ? h("a", { class: "ex-tok", href: r.href }, r.tok) : h("code", { class: "ex-tok" }, r.tok),
    h("div", { class: "ex-label" }, r.tag ? h("span", { class: "badge" }, r.tag) : null, " ", r.miss || r.text, r.note ? h("small", { class: "en" }, r.note) : null))));
}
function viewExplain(q) {
  const input = h("textarea", { class: "explain-input", rows: "2", placeholder: 'claude -p "explain this function" --output-format json', "aria-label": "명령줄", spellcheck: "false" }, q);
  const run = () => { location.hash = `#/x?q=${encodeURIComponent(input.value.trim())}`; };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } });
  document.title = `명령줄 해설 — Claude Code CLI Manual`;
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), " / 명령줄 해설"),
    h("section", { class: "intro" }, h("h1", {}, "명령줄 해설"), h("p", { class: "lede" }, "claude 로 시작하는 명령을 붙여 넣으면 하위 명령, 플래그, 값을 레퍼런스와 대조해 풀어 줍니다.")),
    h("div", { class: "explain-form" }, input, h("button", { class: "button", type: "button", onclick: run }, "해설")));
  if (!q) {
    view.append(h("p", { class: "muted" }, "예시: ", ['cat logs.txt | claude -p "explain these errors" --output-format json', "claude -c --fork-session --permission-mode plan", "claude mcp add --transport http sentry https://mcp.sentry.dev/mcp", 'ANTHROPIC_MODEL=opus claude --allowedTools "Bash(git *)" Edit -w feature']
      .map((x) => h("a", { class: "field-chip", href: `#/x?q=${encodeURIComponent(x)}` }, x))));
    return;
  }
  const segs = [[]];
  tokenize(q).forEach((t) => { if (t.op) segs.push(t.op, []); else segs[segs.length - 1].push(t.t); });
  for (const seg of segs) {
    if (typeof seg === "string") { view.append(h("div", { class: "ex-op" }, h("code", {}, seg), OPS[seg])); continue; }
    if (seg.length) view.append(exRows(explainSegment(seg)));
  }
  view.append(h("p", { class: "muted small" }, `플래그 목록(claude ${S.meta.help_version} 도움말 + 공식 문서)과 글자 그대로 대조한 결과입니다. 셸 변수·확장, 세션 이름이나 파일의 실제 존재 여부는 확인하지 않습니다.`));
}

/* ---------- explain settings.json ---------- */
const SAMPLE_JSON = `{
  "model": "opus",
  "permissions": {
    "allow": ["Bash(npm run test *)", "Read(~/.zshrc)"],
    "deny": ["Read(./.env)"],
    "defaultMode": "acceptEdits"
  },
  "env": { "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1" },
  "hooks": {
    "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "./check.sh" }] }]
  },
  "includeCoAuthoredBy": false
}`;
let jsonText = "";
function explainSettings(doc) {
  const rows = [];
  const stats = { known: 0, unknown: 0 };
  const show = (v) => { const s = JSON.stringify(v); return s.length > 60 ? s.slice(0, 57) + "…" : s; };
  const walk = (obj, prefix, depth) => {
    for (const [key, value] of Object.entries(obj)) {
      const id = prefix ? `${prefix}.${key}` : key;
      const it = byId.get(`settings:${id}`);
      const isObj = value && typeof value === "object" && !Array.isArray(value);
      if (it) { stats.known += 1; rows.push({ tok: isObj ? key : `${key}: ${show(value)}`, text: rich(it.ko), href: hrefOf(it), indent: depth }); }
      else if (prefix === "env") {
        const e = byId.get(`env:${key}`);
        rows.push(e ? { tok: `${key}: ${show(value)}`, text: rich(e.ko), href: hrefOf(e), indent: depth, tag: "환경 변수" } : { tok: key, miss: "레퍼런스의 환경 변수 목록에 없는 이름입니다. (직접 정의한 변수일 수 있습니다.)", indent: depth });
        continue;
      } else if (prefix === "hooks") {
        const e = byId.get(`hooks:${key}`);
        rows.push(e ? { tok: key, text: rich(e.ko), href: hrefOf(e), indent: depth, tag: "훅 이벤트" } : { tok: key, miss: "레퍼런스에 없는 훅 이벤트 이름입니다.", indent: depth });
        (Array.isArray(value) ? value : []).forEach((group) => {
          if (group && group.matcher != null) rows.push({ tok: `matcher: ${show(group.matcher)}`, text: "이 값과 일치할 때만 아래 훅이 실행됩니다.", plain: true, indent: depth + 1 });
          (group && Array.isArray(group.hooks) ? group.hooks : []).forEach((hk) => rows.push({ tok: `type: ${show(hk.type)}`, text: hk.command ? `실행: ${hk.command}` : hk.url ? `요청: ${hk.url}` : "훅 핸들러", plain: true, indent: depth + 1 }));
        });
        continue;
      } else if (!prefix || !byId.get(`settings:${prefix}`)) { stats.unknown += 1; rows.push({ tok: key, miss: "레퍼런스에 없는 설정 키입니다. 오타이거나, 이름이 바뀌었거나, 문서에 실리지 않은 키일 수 있습니다.", indent: depth }); continue; }
      else { rows.push({ tok: `${key}: ${show(value)}`, text: "상위 키의 값입니다.", plain: true, indent: depth }); continue; }
      if (/^permissions\.(allow|ask|deny)$/.test(id) && Array.isArray(value)) {
        value.forEach((rule) => {
          const name = String(rule).split("(")[0];
          const tool = byId.get(`tools:${name}`);
          rows.push(tool ? { tok: String(rule), text: rich(tool.ko), href: hrefOf(tool), indent: depth + 1, tag: "도구" }
            : name.startsWith("mcp__") ? { tok: String(rule), text: "MCP 서버가 제공하는 도구에 대한 규칙입니다.", plain: true, indent: depth + 1 }
            : { tok: String(rule), miss: "도구 목록에 없는 이름으로 시작하는 규칙입니다.", indent: depth + 1 });
        });
      } else if (isObj && (id === "env" || id === "hooks" || [...byId.keys()].some((k) => k.startsWith(`settings:${id}.`)))) walk(value, id, depth + 1);
    }
  };
  walk(doc, "", 0);
  return { rows, stats };
}
function viewJson() {
  const input = h("textarea", { class: "json-input", "aria-label": "settings.json 내용", spellcheck: "false", placeholder: "settings.json 내용을 붙여 넣으세요" }, jsonText);
  const out = h("div", {});
  const run = () => {
    jsonText = input.value;
    out.replaceChildren();
    if (!jsonText.trim()) return;
    let doc;
    try { doc = JSON.parse(jsonText); } catch (err) { out.append(h("div", { class: "notice warn" }, `JSON 문법 오류: ${err.message}`)); return; }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) { out.append(h("div", { class: "notice warn" }, "최상위가 객체({ ... })여야 합니다.")); return; }
    const { rows, stats } = explainSettings(doc);
    out.append(h("p", { class: "result-count" }, `확인된 키 ${stats.known}개 · 레퍼런스에 없는 키 ${stats.unknown}개`), exRows(rows));
  };
  document.title = `설정 파일 해설 — Claude Code CLI Manual`;
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), " / 설정 파일 해설"),
    h("section", { class: "intro" }, h("h1", {}, "설정 파일 해설"), h("p", { class: "lede" }, "settings.json 을 붙여 넣으면 키마다 무엇을 하는지 풀어 주고, 레퍼런스에 없는 키를 표시합니다. 입력한 내용은 브라우저 밖으로 나가지 않습니다.")),
    input,
    h("div", { class: "explain-form" }, h("button", { class: "button", type: "button", onclick: run }, "해설"),
      h("button", { class: "button", type: "button", onclick: () => { input.value = SAMPLE_JSON; run(); } }, "예시 넣기")),
    out);
  if (jsonText) run();
}

/* ---------- changelog ---------- */
let LOG = null;
function viewLog() {
  document.title = `버전별 변경 이력 — Claude Code CLI Manual`;
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), " / 버전별 변경 이력"),
    h("section", { class: "intro" }, h("h1", {}, "버전별 변경 이력"),
      h("p", { class: "lede" }, "공식 변경 이력의 버전 목록입니다. 버전을 누르면 공식 문서의 해당 버전 항목으로 갑니다. 각 플래그·설정·환경 변수 항목에는 그 이름이 언급된 버전이 따로 표시됩니다.")));
  const box = h("div", {}, h("p", { class: "loading" }, "불러오는 중…"));
  view.append(box);
  (LOG ? Promise.resolve(LOG) : getJSON("./data/changelog.json").then((d) => (LOG = d))).then((log) => {
    const KEYS = [["added", "추가"], ["changed", "변경"], ["improvements", "개선"], ["fixed", "수정"], ["bug fixes", "버그 수정"]];
    const num = (n, k) => (n[k] ? String(n[k]) : "");
    box.replaceChildren(h("div", { style: "overflow-x:auto" }, h("table", { class: "log-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "버전"), h("th", {}, "날짜"), KEYS.map(([, ko]) => h("th", {}, ko)), h("th", {}, "기타"))),
      h("tbody", {}, log.map(([v, date, n]) => {
        const other = Object.entries(n).filter(([k]) => !KEYS.some(([key]) => key === k)).reduce((a, [, c]) => a + c, 0);
        return h("tr", {}, h("td", {}, ext(LOG_URL + v.replace(/\./g, "-"), v), v === S.meta.help_version ? h("span", { class: "badge b-ko", style: "margin-left:6px" }, "도움말 기준") : null),
          h("td", { class: "num" }, date), KEYS.map(([k]) => h("td", { class: "num" }, num(n, k))), h("td", { class: "num" }, other ? String(other) : ""));
      })))));
  });
}

/* ---------- about ---------- */
function viewAbout() {
  const m = S.meta, c = m.counts;
  const li = (...x) => h("li", {}, ...x);
  const missing = Object.values(m.missing_ko).reduce((a, b) => a + b, 0);
  const stale = Object.values(m.stale_ko).reduce((a, b) => a + b.length, 0);
  view.append(
    h("div", { class: "breadcrumb" }, h("a", { href: "#/" }, "시작"), " / 출처와 한계"),
    h("section", { class: "intro" }, h("h1", {}, "출처와 한계"), h("p", { class: "lede" }, "이 페이지는 Anthropic의 공식 자료가 아닙니다. 공식 도움말과 문서에서 이름·문법을 기계적으로 뽑고, 설명은 한국어로 다시 썼습니다.")),
    h("section", { class: "block prose" }, h("h2", {}, "어디서 가져왔나"),
      h("ul", {},
        li(h("strong", {}, `claude --help (${m.help_version})`), " — 이 페이지를 만든 컴퓨터에 설치된 Claude Code에서 모든 하위 명령에 --help 를 실행한 출력입니다. 명령과 플래그의 이름, 값 형식, 허용 값, 기본값이 여기서 나옵니다."),
        li(h("strong", {}, `공식 문서 (${m.docs_fetched} 수집, 변경 이력 최신 ${m.docs_version})`), " — ", ext("https://code.claude.com/docs/llms.txt", "code.claude.com/docs"), ` 의 문서 ${m.docs_pages}쪽. 슬래시 명령, 설정 키, 환경 변수, 도구, 단축키, 훅, 권한, 오류 메시지의 목록과 구조를 여기서 뽑았습니다.`),
        li(h("strong", {}, "한국어 설명"), " — 각 항목의 공식 원문을 읽고 한국어로 요약해 쓴 것입니다. 공식 번역이 아닙니다. 원문은 싣지 않았고, 항목마다 공식 문서의 해당 위치로 가는 링크를 달았습니다."),
        li(h("strong", {}, "변경 이력 언급"), " — 공식 변경 이력 ", h("a", { href: "#/log" }, `${c.versions}개 버전`), "의 본문에서 플래그·설정·환경 변수 이름이 백틱으로 적힌 버전을 찾은 것입니다. '처음 도입된 버전'이 아니라 '이름이 언급된 버전'입니다."))),
    h("section", { class: "block prose" }, h("h2", {}, "숫자"),
      h("ul", {},
        S.sections.map((s) => li(`${s.title} ${s.count.toLocaleString()}개`)),
        li(`작업 카드 ${c.cards}개 — 카드에 적힌 플래그 ${c.card_flags_confirmed}개와 모든 예시 명령을 레퍼런스와 대조했습니다. 확인하지 못한 것 ${m.card_flags_unconfirmed.length}개.`),
        li(`한국어 설명이 없는 항목 ${missing}개 · 설명을 쓴 뒤 원문이 바뀐 항목 ${stale}개`))),
    h("section", { class: "block prose" }, h("h2", {}, "한계"),
      h("ul", {},
        li(`버전 차이: 도움말은 ${m.help_version}, 문서는 수집 시점의 최신판 기준입니다. Claude Code는 며칠마다 새 버전이 나오므로 쓰는 버전과 다를 수 있습니다. 최종 확인은 claude --help 와 공식 문서입니다.`),
        li("'문서에만 있음' 표시: 공식 문서가 밝히듯 claude --help 는 모든 플래그를 보여 주지 않습니다. 이 표시가 있는 플래그·명령은 도움말로 확인하지 못한 것입니다."),
        li("범위: 터미널 CLI만 다룹니다. VS Code·JetBrains 확장, 데스크톱 앱, Agent SDK, GitHub 연동 제품(Code Review, PR Steward 등)의 문서는 뺐습니다."),
        li("요금제·플랫폼에 따라 보이지 않는 명령이 있습니다. 공식 문서도 모든 사용자에게 모든 명령이 보이지는 않는다고 적고 있습니다."),
        li("한국어 설명은 요약입니다. 세부 조건이 빠졌을 수 있으니 중요한 설정은 공식 문서 링크로 원문을 확인하세요. 원문과 다르면 원문이 맞습니다."))));
}

/* ---------- boot ---------- */
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function boot() {
  try {
    S = await getJSON("./data/site.json");
    const packs = await Promise.all(S.sections.map((s) => getJSON(`./data/${s.id}.json`)));
    packs.forEach((p) => { SEC[p.id] = p; });
  } catch (err) {
    view.replaceChildren(h("div", { class: "notice warn" }, "데이터팩을 불러오지 못했습니다. 파일로 직접 열었다면 로컬 서버를 띄워 주세요."));
    return;
  }
  for (const sec of Object.values(SEC)) for (const it of sec.items) {
    it._sec = sec.id;
    byId.set(`${sec.id}:${it.id}`, it);
  }
  for (const it of SEC.cli.items) {
    if (it.kind === "cmd") { cmds.set(it.id.slice(4), it); xref.set(it.n, hrefOf(it)); }
    else { if (!flagsOf.has(it.cmd || "")) flagsOf.set(it.cmd || "", []); flagsOf.get(it.cmd || "").push(it); it.cmd = it.cmd || ""; }
  }
  for (const it of flagsOf.get("") || []) [...(it.long || []), ...(it.short || [])].forEach((n) => xref.set(n, hrefOf(it)));
  for (const sec of ["slash", "settings", "env", "tools"]) for (const it of SEC[sec].items) if (!xref.has(it.n)) xref.set(it.n, hrefOf(it));
  for (const it of SEC.hooks.items) if (it.kind === "event" && !xref.has(it.n)) xref.set(it.n, hrefOf(it));
  $("#versionChip").textContent = `claude ${S.meta.help_version}`;
  $("#footer").replaceChildren(`비공식 한국어 레퍼런스 · 데이터팩 ${S.meta.generated} 생성 · `, h("a", { href: "#/about" }, "출처와 한계"));
  searchInput.addEventListener("input", debounce(() => {
    const q = searchInput.value.trim();
    const next = q ? `#/?q=${encodeURIComponent(q)}` : "#/";
    if (location.hash !== next) history.replaceState(null, "", next);
    render();
  }, 140));
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    if (e.key === "Escape" && document.activeElement === searchInput) { searchInput.value = ""; searchInput.dispatchEvent(new Event("input")); }
  });
  window.addEventListener("hashchange", () => { render(); const r = parseRoute(); if (!r.q.get("q") && !r.q.get("id") && !r.q.get("f")) window.scrollTo(0, 0); });
  const mq = window.matchMedia("(max-width: 720px)");
  const sync = () => { $(".navigation").open = !mq.matches; };
  sync(); mq.addEventListener("change", sync);
  render();
}
boot();
})();
