/* Kubernetes Ops Manual — static single-page app over the generated data pack (./data).
   Data: pipeline/build_cli.py (official generated CLI reference), pipeline/build_api.py (OpenAPI v3 + CRDs),
         pipeline/build_site.py (Korean cards and notes, validated against the reference). Nothing is hard-coded here. */
(() => {
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const view = $("#view");
const searchInput = $("#searchInput");
const GROUPS = { client: "클라이언트", cluster: "클러스터 구성", component: "컴포넌트", tool: "주변 도구" };
const RISK = { read: "조회", modify: "변경", danger: "위험" };

let S = null, CLI = null, RES = null, FIELDS = null;
const cmdIndex = new Map();   // "kubectl get" -> { tool, row }
const kinds = [];             // { pack, row, href, key }
const kindByName = new Map(); // lower-cased kind / plural / short name -> kind entry
const cache = new Map();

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
function getJSON(url) {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); }));
  return cache.get(url);
}
const cmdHref = (path) => `#/c/${path.split(" ").map(encodeURIComponent).join("/")}`;
const kindHref = (pack, row) => `#/r/${pack}/${encodeURIComponent(row[0] || "core")}/${row[1]}/${row[2]}`;
const apiVersion = (row) => (row[0] ? `${row[0]}/${row[1]}` : row[1]);
const terms = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
const ghUrl = (s, path) => `https://github.com/${s.repo}/tree/${s.commit}/${path || s.path || ""}`;

async function copyText(text, button) {
  const status = $("#copyStatus");
  try {
    await navigator.clipboard.writeText(text);
    if (button) { const old = button.textContent; button.textContent = "복사됨"; setTimeout(() => { button.textContent = old; }, 1500); }
    status.textContent = "복사되었습니다.";
  } catch {
    status.textContent = "클립보드에 접근할 수 없습니다. 직접 선택해 복사하세요.";
    if (button) { button.textContent = "직접 선택"; setTimeout(() => { button.textContent = "복사"; }, 1800); }
  }
}
function codeLine(text) {
  const btn = h("button", { class: "copy-button", type: "button" }, "복사");
  btn.addEventListener("click", () => copyText(text, btn));
  return h("div", { class: "command-line copyable" }, h("code", {}, text), btn);
}
function clampText(text, cls) {
  const p = h("p", { class: `${cls} clampable` }, text);
  if (text.length > 220) { p.classList.add("is-clamped"); p.title = "눌러서 전체 보기"; p.addEventListener("click", () => p.classList.toggle("is-clamped")); }
  return p;
}

/* ---------- routing ---------- */
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || "home", args: parts.slice(1), q: new URLSearchParams(query) };
}
async function render() {
  const route = parseRoute();
  const nav = { home: "home", c: "cli", cli: "cli", r: "res", res: "res", f: "f", x: "x", y: "y", about: "about" }[route.name] || "home";
  $$(".topnav a").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === nav));
  renderSidebar(route);
  if (route.name !== "home") searchInput.value = "";
  else if (document.activeElement !== searchInput) searchInput.value = route.q.get("q") || "";
  view.replaceChildren();
  document.title = "Kubernetes Ops Manual — 운영 레퍼런스";
  try {
    if (route.name === "c") await viewCommand(route.args.join(" "));
    else if (route.name === "cli") viewTools(route.args[0]);
    else if (route.name === "r") await viewKind(route);
    else if (route.name === "res") viewKinds(route);
    else if (route.name === "f") await viewFields(route.q.get("q") || "");
    else if (route.name === "x") await viewExplain(route.q.get("q") || "");
    else if (route.name === "y") await viewYaml();
    else if (route.name === "about") viewAbout();
    else await viewHome(route);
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
  const curTool = route.name === "c" ? route.args[0] : route.name === "cli" ? route.args[0] : null;
  const curPack = route.name === "r" ? route.args[0] : route.name === "res" ? (route.q.get("p") || "") : null;
  $("#sideNav").replaceChildren(
    item("전체 운영 카드", S.cards.length, "#/", cat === ""),
    ...S.categories.filter((c) => counts.get(c.id)).map((c) => item(c.label, counts.get(c.id), `#/?cat=${c.id}`, cat === c.id)),
    h("div", { class: "side-sep" }, "명령어 레퍼런스"),
    ...CLI.map((t) => item(t.title, t.rows.length > 1 ? t.rows.length : `플래그 ${t.rows[0][2]}`, t.rows.length > 1 ? `#/cli/${t.tool}` : cmdHref(t.tool), curTool === t.tool)),
    h("div", { class: "side-sep" }, "API 리소스"),
    ...RES.map((p) => item(p.id === "core" ? "Kubernetes 기본" : p.title, p.rows.length, `#/res?p=${p.id}`, curPack === p.id)));
  const m = S.meta;
  $("#sideNote").replaceChildren(h("strong", {}, "데이터팩"), h("br"), `Kubernetes ${m.k8s}`, h("br"),
    `명령 ${m.counts.commands} · 플래그 ${m.counts.flags.toLocaleString()}`, h("br"), `리소스 ${m.counts.kinds}종`, h("br"),
    `생성일 ${m.generated}`, h("br"), h("a", { href: "#/about" }, "출처와 한계 보기"));
}

/* ---------- search ---------- */
function searchCommands(q, limit = 60) {
  const ts = terms(q);
  if (!ts.length) return [];
  const out = [];
  for (const [path, { tool, row }] of cmdIndex) {
    const name = path.toLowerCase(), last = name.split(" ").pop();
    const desc = `${row[1]} ${S.ko.short[path] || ""}`.toLowerCase();
    let score = 0, ok = true;
    for (const t of ts) {
      if (last === t || name === t) score += 100;
      else if (name.split(" ").includes(t)) score += 70;
      else if (name.includes(t)) score += 40;
      else if (desc.includes(t)) score += 8;
      else { ok = false; break; }
    }
    if (!ok) continue;
    score -= name.split(" ").length * 3 + (tool.tool === "kubectl" ? 0 : 5);
    out.push([score, path, tool, row]);
  }
  out.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
  return out.slice(0, limit);
}
function searchKinds(q, limit = 40) {
  const ts = terms(q);
  if (!ts.length) return [];
  const out = [];
  for (const k of kinds) {
    const r = k.row, name = r[2].toLowerCase(), names = [name, r[3], ...(r[7] || [])];
    const desc = `${r[0]} ${r[5]} ${S.ko.kinds[r[2]] || ""}`.toLowerCase();
    let score = 0, ok = true;
    for (const t of ts) {
      if (names.includes(t) || names.includes(t.replace(/s$/, ""))) score += 100;
      else if (name.startsWith(t)) score += 60;
      else if (name.includes(t)) score += 35;
      else if (desc.includes(t)) score += 6;
      else { ok = false; break; }
    }
    if (ok) out.push([score - (k.pack.id === "core" ? 0 : 4) - (/alpha|beta/.test(r[1]) ? 6 : 0), k]);
  }
  out.sort((a, b) => b[0] - a[0] || (a[1].row[2] < b[1].row[2] ? -1 : 1));
  return out.slice(0, limit).map((x) => x[1]);
}
function cardHay(c) {
  if (!c._hay) c._hay = [c.title, c.summary, c.command, ...(c.keywords || []), ...c.options.map((o) => `${o.flag} ${o.desc}`),
    ...c.examples.map((e) => `${e.label} ${e.code}`), ...c.warnings, S.categories.find((x) => x.id === c.category)?.label || ""].join(" ").toLowerCase();
  return c._hay;
}
function commandRow(path, tool, row) {
  const depth = path.split(" ").length - 1;
  const ko = S.ko.short[path];
  return h("a", { class: "cmd-row", href: cmdHref(path) },
    h("span", { class: "cmd-name", style: `padding-left:${Math.max(0, depth - 1) * 14}px` }, path),
    h("span", { class: "cmd-desc" }, ko || row[1] || "—", ko ? h("small", { class: "en" }, row[1]) : null),
    h("span", { class: "cmd-meta" }, row[3] ? h("span", { class: "badge b-ex" }, `예시 ${row[3]}`) : null,
      tool.partial ? h("span", { class: "badge b-warn", title: "바이너리가 아니라 공식 문서에서 수집" }, "문서 기준") : null, h("span", { class: "badge" }, `${tool.title} ${tool.version}`), h("span", { class: "nopt" }, row[2] ? `플래그 ${row[2]}` : "")));
}
function kindRow(k) {
  const r = k.row, ko = S.ko.kinds[r[2]];
  return h("a", { class: "cmd-row", href: k.href },
    h("span", { class: "cmd-name" }, r[2], h("small", {}, apiVersion(r))),
    h("span", { class: "cmd-desc" }, ko || r[5] || "—", ko ? h("small", { class: "en" }, r[5]) : null),
    h("span", { class: "cmd-meta" }, r[8] ? h("span", { class: "badge b-warn" }, "deprecated") : null,
      (r[7] || []).length ? h("span", { class: "badge" }, r[7].join(", ")) : null,
      h("span", { class: "badge" }, !r[3] ? "설정 파일" : r[4] ? "네임스페이스" : "클러스터"), k.pack.id !== "core" ? h("span", { class: "badge b-ko" }, k.pack.title) : null,
      h("span", { class: "nopt" }, `필드 ${r[6].toLocaleString()}`)));
}

/* ---------- home ---------- */
async function viewHome(route) {
  const q = (route.q.get("q") || "").trim(), cat = route.q.get("cat") || "", scen = route.q.get("s") || "", only = route.q.get("id") || "";
  const m = S.meta;
  if (!q && !cat && !scen && !only) {
    view.append(h("section", { class: "intro" },
      h("h1", {}, "쿠버네티스 운영 레퍼런스"),
      h("p", { class: "lede" }, `Kubernetes ${m.k8s} 공식 레퍼런스에서 뽑은 명령·플래그·리소스 필드입니다. 검색하거나 아래 카드에서 시작하세요.`),
      h("p", { class: "scope-note" }, `명령 ${m.counts.commands}개 · 플래그 ${m.counts.flags.toLocaleString()}개 · 리소스 ${m.counts.kinds}종 · 운영 카드 ${m.counts.cards}개`,
        h("span", {}, `${m.as_of} 기준 최신 릴리스 · ${m.generated} 생성`))));
  }
  view.append(h("div", { class: "quick-access" }, h("span", {}, "빠른 점검"),
    h("div", { class: "scenario-grid" }, S.scenarios.map((s) =>
      h("a", { class: "scenario-card" + (scen === s.id ? " is-active" : ""), href: scen === s.id ? "#/" : `#/?s=${s.id}`, title: s.note }, s.label)))));

  if (q) {
    const cmds = searchCommands(q), ks = searchKinds(q);
    const block = (title, n, body, empty) => h("section", { class: "result-block" },
      h("div", { class: "section-head" }, h("h2", {}, title), h("span", { class: "result-count" }, `${n}개`)), n ? body : h("p", { class: "empty" }, empty));
    view.append(block("명령어", cmds.length, h("div", { class: "cmd-list" }, cmds.map(([, p, t, r]) => commandRow(p, t, r))), "일치하는 명령이 없습니다."));
    view.append(block("API 리소스", ks.length, h("div", { class: "cmd-list" }, ks.map(kindRow)), "일치하는 리소스가 없습니다."));
    const fbox = h("section", { class: "result-block" }, h("div", { class: "section-head" }, h("h2", {}, "필드")), h("p", { class: "muted" }, "필드 색인을 불러오는 중…"));
    view.append(fbox);
    loadFields().then(() => {
      if ((parseRoute().q.get("q") || "").trim() !== q) return;
      const ts = terms(q);
      const names = Object.keys(FIELDS).filter((n) => ts.every((t) => n.toLowerCase().includes(t)))
        .sort((a, b) => (a.toLowerCase() === ts[0] ? -1 : 0) - (b.toLowerCase() === ts[0] ? -1 : 0) || a.length - b.length).slice(0, 24);
      fbox.replaceChildren(h("div", { class: "section-head" }, h("h2", {}, "필드"), h("span", { class: "result-count" }, `${names.length}개 이름`)),
        names.length ? h("div", { class: "chip-list" }, names.map((n) => h("a", { class: "field-chip", href: `#/f?q=${encodeURIComponent(n)}` }, n, h("span", {}, String(FIELDS[n].length)))))
          : h("p", { class: "empty" }, "이 이름을 가진 필드가 없습니다."));
    });
  }

  const ts = terms(q);
  const scenario = S.scenarios.find((s) => s.id === scen);
  let cards = S.cards.filter((c) => (!only || c.id === only) && (!cat || c.category === cat) && (!scenario || scenario.ids.includes(c.id)) && ts.every((t) => cardHay(c).includes(t)));
  if (scenario) cards = scenario.ids.map((id) => cards.find((c) => c.id === id)).filter(Boolean);
  const title = only ? "운영 카드" : scenario ? `${scenario.label} — ${scenario.note}` : cat ? S.categories.find((c) => c.id === cat)?.label : q ? "운영 카드" : "운영 카드 전체";
  const wrap = h("section", {}, h("div", { class: "section-head list-heading" }, h("div", {}, h("h2", {}, title), h("span", { class: "result-count" }, `${cards.length}개`)),
    (q || cat || scen || only) ? h("a", { class: "button", href: "#/" }, "초기화") : null));
  if (!cards.length) wrap.append(h("p", { class: "empty" }, "일치하는 운영 카드가 없습니다."));
  if (scenario || only) wrap.append(h("div", {}, cards.map((c) => renderCard(c, !!only))));
  else S.categories.forEach((c) => {
    const items = cards.filter((x) => x.category === c.id);
    if (items.length) wrap.append(h("section", { class: "command-section" },
      h("div", { class: "command-section-head" }, h("h3", {}, c.label), h("span", { class: "result-count" }, `${items.length}개`)), h("div", {}, items.map((x) => renderCard(x, false)))));
  });
  view.append(wrap);
}
function renderCard(card, open) {
  const links = card.cmds.map((p) => h("a", { class: "man-link", href: cmdHref(p) }, h("span", { class: "mono" }, p), " 전체 플래그", h("span", { "aria-hidden": "true" }, " →")));
  const related = (card.related || []).map((id) => S.cards.find((c) => c.id === id)).filter(Boolean).map((c) => h("a", { href: `#/?id=${c.id}` }, c.title));
  return h("article", { class: "command-card", id: `card-${card.id}` },
    h("div", { class: "card-head" }, h("div", {}, h("h3", {}, card.title, h("span", { class: `badge risk-${card.risk}` }, RISK[card.risk] || card.risk)), h("p", { class: "summary" }, card.summary))),
    codeLine(card.command),
    links.length ? h("div", { class: "man-links" }, links) : h("p", { class: "muted small-note" }, "이 카드의 도구는 데이터팩 수집 범위 밖입니다. 플래그는 공식 레퍼런스와 대조되지 않았습니다."),
    h("details", { class: "command-details", open },
      h("summary", {}, "자주 쓰는 옵션 · 예시 · 주의사항"),
      h("div", { class: "details-grid" },
        card.options.length ? h("div", { class: "detail-block" }, h("div", { class: "block-head" }, h("strong", {}, "자주 쓰는 옵션")),
          h("div", { class: "option-list" }, card.options.map((o) => h("div", { class: "option-item" }, h("strong", {}, o.flag),
            h("span", {}, o.desc, o.ok ? h("span", { class: "verified", title: "공식 레퍼런스의 플래그 목록에서 확인됨" }, "레퍼런스 확인") : null))))) : null,
        h("div", { class: "detail-block" }, h("div", { class: "block-head" }, h("strong", {}, "실전 예시")),
          h("div", { class: "example-list" }, card.examples.map((e) => h("div", { class: "example-item" }, h("strong", {}, e.label), codeLine(e.code))))),
        card.warnings.length ? h("div", { class: "detail-block detail-wide warning-block" }, h("div", { class: "block-head" }, h("strong", {}, "주의점")), h("ul", { class: "warning-list" }, card.warnings.map((w) => h("li", {}, w)))) : null,
        related.length ? h("div", { class: "detail-block detail-wide related" }, h("strong", {}, "함께 보는 카드 "), related) : null)));
}

/* ---------- command reference ---------- */
function viewTools(name) {
  const list = name ? CLI.filter((t) => t.tool === name) : CLI;
  if (!list.length) { view.append(h("div", { class: "notice warn" }, `'${name}' 은 데이터팩에 없는 도구입니다.`)); return; }
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/cli" }, "명령어"), name ? ` / ${list[0].title}` : ""),
    h("section", { class: "intro" }, h("h1", {}, name ? `${list[0].title} ${list[0].version}` : "명령어 레퍼런스"),
      h("p", { class: "lede" }, name ? `${list[0].rows.length}개 명령. 줄을 누르면 모든 플래그와 공식 예시가 나옵니다.` : "각 도구의 공식 레퍼런스(바이너리의 플래그 정의에서 자동 생성된 문서)를 그대로 옮긴 것입니다.")));
  for (const t of list) {
    const rows = name ? t.rows : t.rows.filter((r) => r[0].split(" ").length <= 2);
    view.append(h("section", { class: "result-block" },
      h("div", { class: "section-head" }, h("h2", {}, name ? "전체 명령" : h("a", { href: t.rows.length > 1 ? `#/cli/${t.tool}` : cmdHref(t.tool) }, `${t.title} ${t.version}`)),
        h("span", { class: "result-count" }, `${GROUPS[t.group]} · 명령 ${t.rows.length}개 · 플래그 ${t.rows.reduce((a, r) => a + r[2], 0).toLocaleString()}개`)),
      h("div", { class: "cmd-list" }, rows.map((r) => commandRow(r[0], t, r))),
      !name && rows.length < t.rows.length ? h("a", { class: "button", href: `#/cli/${t.tool}` }, `하위 명령까지 ${t.rows.length}개 모두 보기`) : null));
  }
}
function flagLabel(f) { return `${f[1] ? f[1] + ", " : ""}${f[0]}${f[2] ? " " + f[2] : ""}`; }
function flagTable(flags, onPick) {
  const items = [];
  const list = h("div", { class: "opt-table" }, flags.map((f) => {
    const ko = S.ko.usage[f[4]];
    const el = h("div", { class: "opt-row" + (ko ? " has-ko" : "") },
      h("div", { class: "opt-term" }, h("div", { class: "opt-label" }, flagLabel(f)),
        h("div", { class: "opt-flags" }, onPick ? h("button", { class: "opt-flag", type: "button", "data-flag": f[0], title: "조합에 추가", onclick: () => onPick(f) }, f[0]) : null,
          f[3] ? h("span", { class: "opt-default" }, `기본값 ${f[3]}`) : null, f[5] ? h("span", { class: "badge b-warn" }, "deprecated") : null)),
      h("div", { class: "opt-desc" }, ko ? h("p", { class: "ko-hint" }, ko) : null, clampText(f[4], "orig")));
    items.push({ el, hay: `${flagLabel(f)} ${f[4]} ${ko || ""}`.toLowerCase() });
    return el;
  }));
  return { list, items };
}
async function viewCommand(path) {
  const hit = cmdIndex.get(path);
  if (!hit) { view.append(h("div", { class: "notice warn" }, `'${path}' 은 데이터팩에 없는 명령입니다. `, h("a", { href: "#/cli" }, "명령어 목록"), "에서 찾아보세요.")); return; }
  const tool = await getJSON(`./data/cli/${hit.tool.tool}.json`);
  const cmd = tool.cmds.find((c) => c.p === path);
  const parts = path.split(" ");
  const ko = S.ko.short[path];
  document.title = `${path} — Kubernetes Ops Manual`;
  view.append(
    h("div", { class: "breadcrumb" }, h("a", { href: "#/cli" }, "명령어"), " / ",
      parts.map((p, i) => [i ? " " : "", i < parts.length - 1 ? h("a", { href: i === 0 && tool.cmds.length > 1 ? `#/cli/${tool.tool}` : cmdHref(parts.slice(0, i + 1).join(" ")) }, p) : p])),
    h("section", { class: "intro cmd-intro" }, h("h1", { class: "mono" }, path),
      h("p", { class: "lede" }, ko || cmd.s), ko ? h("p", { class: "muted en-line" }, cmd.s) : null,
      h("dl", { class: "prov" }, h("dt", { class: "is-shown" }, `${tool.title} ${tool.version}`),
        h("dd", {}, tool.note ? "공식 저장소 문서 · " : tool.source.how ? `${tool.source.how} · ` : "공식 레퍼런스 원문 · ", h("a", { href: ghUrl(tool.source), target: "_blank", rel: "noopener" }, `${tool.source.repo}@${tool.source.commit.slice(0, 10)} ↗`)))),
    tool.note ? h("div", { class: "notice warn" }, tool.note) : null);

  const picked = [];
  const builderCode = h("code", {}, path);
  const builder = h("div", { class: "builder copyable" }, h("span", { class: "builder-label" }, "조합"), builderCode,
    h("button", { class: "copy-button", type: "button", onclick: (e) => copyText(builderCode.textContent, e.currentTarget) }, "복사"),
    h("button", { class: "copy-button", type: "button", onclick: () => { picked.length = 0; sync(); } }, "비우기"));
  function sync() {
    builderCode.textContent = [path, ...picked.map((f) => (f[2] ? `${f[0]}=<${f[2].replace(/\[.*$/, "")}>` : f[0]))].join(" ");
    builder.classList.toggle("has-items", picked.length > 0);
    $$(".opt-flag", view).forEach((b) => b.classList.toggle("is-picked", picked.some((f) => f[0] === b.dataset.flag)));
  }
  const pick = (f) => { const i = picked.findIndex((x) => x[0] === f[0]); if (i >= 0) picked.splice(i, 1); else picked.push(f); sync(); };

  const inherited = cmd.i.map((i) => tool.pool[i]);
  const jump = h("nav", { class: "jump", "aria-label": "이 페이지에서" },
    h("a", { href: "#synopsis", "data-jump": "synopsis" }, "사용 형식"),
    cmd.ex.length ? h("a", { href: "#examples", "data-jump": "examples" }, `예시 ${cmd.ex.length}`) : null,
    h("a", { href: "#options", "data-jump": "options" }, `플래그 ${cmd.f.length}`),
    inherited.length ? h("a", { href: "#inherited", "data-jump": "inherited" }, `공통 플래그 ${inherited.length}`) : null,
    cmd.sub.length ? h("a", { href: "#subcommands", "data-jump": "subcommands" }, `하위 명령 ${cmd.sub.length}`) : null);
  jump.addEventListener("click", (e) => { const a = e.target.closest("a[data-jump]"); if (!a) return; e.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); });
  view.append(jump);

  view.append(h("section", { class: "block", id: "synopsis" }, h("h2", {}, "사용 형식"), codeLine(cmd.u || path),
    cmd.l ? h("details", { class: "man-sec", open: cmd.l.length < 900 }, h("summary", {}, "설명 원문"), h("div", { class: "long-text" }, cmd.l)) : null));

  if (cmd.ex.length) view.append(h("section", { class: "block", id: "examples" },
    h("div", { class: "section-head" }, h("h2", {}, "예시"), h("span", { class: "result-count" }, `${cmd.ex.length}개 · 공식 레퍼런스에 실린 예시`)),
    cmd.ex.map(([label, code], i) => h("div", { class: "example-item" }, h("strong", {}, h("span", { class: "ex-num" }, String(i + 1)), label || "예시"), codeLine(code)))));

  if (cmd.sub.length) view.append(h("section", { class: "block", id: "subcommands" },
    h("div", { class: "section-head" }, h("h2", {}, "하위 명령"), h("span", { class: "result-count" }, `${cmd.sub.length}개`)),
    h("div", { class: "cmd-list" }, cmd.sub.map((p) => commandRow(p, hit.tool, cmdIndex.get(p).row)))));

  const own = flagTable(cmd.f, pick);
  const filter = h("input", { type: "search", class: "opt-filter", placeholder: "플래그 필터 — 예: -o, selector, 네임스페이스", "aria-label": "플래그 필터", spellcheck: "false" });
  const count = h("span", { class: "result-count" });
  const inh = inherited.length ? flagTable(inherited, pick) : null;
  const inhBox = inh ? h("details", { class: "man-sec", id: "inherited" }, h("summary", {}, `상위 명령에서 물려받는 공통 플래그 ${inherited.length}개`), inh.list) : null;
  const apply = () => {
    const ts = terms(filter.value);
    let n = 0;
    own.items.forEach((it) => { const ok = ts.every((t) => it.hay.includes(t)); it.el.hidden = !ok; if (ok) n += 1; });
    let m = 0;
    (inh?.items || []).forEach((it) => { const ok = ts.every((t) => it.hay.includes(t)); it.el.hidden = !ok; if (ok) m += 1; });
    if (inhBox && ts.length) inhBox.open = m > 0;
    count.textContent = ts.length ? `${n} / ${cmd.f.length}개${inh ? ` · 공통 ${m}개` : ""}` : `${cmd.f.length}개 · 공식 레퍼런스 원문`;
  };
  filter.addEventListener("input", apply);
  view.append(h("section", { class: "block", id: "options" }, h("div", { class: "section-head" }, h("h2", {}, "전체 플래그"), count),
    cmd.f.length ? [h("div", { class: "opt-tools" }, filter), builder, own.list] : h("div", { class: "notice" }, tool.note ? `공식 문서에 이 명령의 플래그 목록이 없습니다. 서버에서 ${path} --help 로 확인하세요.` : "이 명령에만 있는 플래그는 없습니다."), inhBox));
  apply();
}

/* ---------- API resources ---------- */
function viewKinds(route) {
  const pid = route.q.get("p") || "";
  const packs = pid ? RES.filter((p) => p.id === pid) : RES;
  view.append(h("div", { class: "breadcrumb" }, h("a", { href: "#/res" }, "API 리소스"), pid && packs[0] ? ` / ${packs[0].title}` : ""),
    h("section", { class: "intro" }, h("h1", {}, pid && packs[0] ? packs[0].title : "API 리소스"),
      h("p", { class: "lede" }, "매니페스트(YAML)에 쓸 수 있는 모든 필드입니다. 기본 리소스는 Kubernetes가 공개한 OpenAPI 스펙에서, CRD는 각 프로젝트가 배포하는 CRD 매니페스트에서 가져왔습니다.")));
  for (const p of packs) {
    const groups = new Map();
    kinds.filter((k) => k.pack === p).forEach((k) => { const g = k.row[0] || "core"; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); });
    view.append(h("section", { class: "result-block" },
      h("div", { class: "section-head" }, h("h2", {}, pid ? "리소스 종류" : h("a", { href: `#/res?p=${p.id}` }, p.title)),
        h("span", { class: "result-count" }, `${p.rows.length}종 · `, h("a", { href: ghUrl(p), target: "_blank", rel: "noopener" }, `${p.repo}@${p.ref} ↗`))),
      [...groups].map(([g, ks]) => [h("h3", { class: "opt-group" }, g === "core" ? "core (v1)" : g), h("div", { class: "cmd-list" }, ks.map(kindRow))])));
  }
}
function childrenOf(node, defs) { return node.p || (node.r && defs[node.r] && defs[node.r].p) || null; }
function fieldRow(name, node, defs, path, kindWord) {
  const kids = childrenOf(node, defs);
  const full = path ? `${path}.${name}` : name;
  const box = h("div", { class: "f-kids", hidden: true });
  const toggle = kids ? h("button", { class: "f-toggle", type: "button", "aria-expanded": "false", "aria-label": `${name} 펼치기` }, "▸") : h("span", { class: "f-toggle is-leaf", "aria-hidden": "true" }, "·");
  const open = (state) => {
    if (!kids) return;
    if (!box.childElementCount) box.append(...Object.entries(kids).map(([k, c]) => fieldRow(k, c, defs, full, kindWord)));
    box.hidden = state == null ? !box.hidden : !state;
    toggle.textContent = box.hidden ? "▸" : "▾"; toggle.setAttribute("aria-expanded", String(!box.hidden));
  };
  if (kids) toggle.addEventListener("click", () => open());
  const refDesc = !node.d && node.r && defs[node.r] ? defs[node.r].d : "";
  const row = h("div", { class: "f-row", "data-name": name },
    h("div", { class: "f-head" }, toggle,
      h("code", { class: "f-name" + (kids ? " has-kids" : ""), onclick: () => open() }, name),
      h("span", { class: "f-type" }, node.t), node.q ? h("span", { class: "badge b-req" }, "필수") : null,
      kids ? h("span", { class: "f-count" }, `하위 ${Object.keys(kids).length}`) : null,
      kindWord ? h("button", { class: "f-copy", type: "button", title: "kubectl explain 명령 복사", onclick: (e) => copyText(`kubectl explain ${kindWord}.${full}`, e.currentTarget) }, "explain") : null),
    (node.d || refDesc) ? clampText(node.d || refDesc, "f-desc") : null,
    node.e ? h("p", { class: "f-enum" }, "허용 값: ", node.e.map((v) => h("code", {}, String(v)))) : null,
    node.x != null ? h("p", { class: "f-enum" }, "기본값: ", h("code", {}, typeof node.x === "object" ? JSON.stringify(node.x) : String(node.x))) : null,
    box);
  row._open = open;
  return row;
}
function flatten(doc) {
  const out = [], seen = new Set([doc.root]);
  const queue = [[doc.defs[doc.root].p || {}, ""]];
  const walk = (kids, base) => {
    for (const [name, node] of Object.entries(kids)) {
      const full = base ? `${base}.${name}` : name;
      out.push([full, name, node]);
      if (node.p) walk(node.p, full);
      else if (node.r && doc.defs[node.r] && !seen.has(node.r)) { seen.add(node.r); queue.push([doc.defs[node.r].p || {}, full]); }
    }
  };
  while (queue.length) { const [kids, base] = queue.shift(); walk(kids, base); }
  return out;
}
async function viewKind(route) {
  const [packId, group, version, kind] = route.args;
  const k = kinds.find((x) => x.pack.id === packId && (x.row[0] || "core") === group && x.row[1] === version && x.row[2] === kind);
  if (!k) { view.append(h("div", { class: "notice warn" }, "데이터팩에 없는 리소스입니다. ", h("a", { href: "#/res" }, "리소스 목록"), "에서 찾아보세요.")); return; }
  const doc = await getJSON(`./data/res/${packId}/${encodeURIComponent(group)}/${version}/${kind}.json`);
  const r = k.row, ko = S.ko.kinds[kind], kindWord = r[3];
  const others = kinds.filter((x) => x.row[2] === kind && x.row[0] === r[0] && x !== k);
  document.title = `${kind} (${apiVersion(r)}) — Kubernetes Ops Manual`;
  view.append(
    h("div", { class: "breadcrumb" }, h("a", { href: "#/res" }, "API 리소스"), " / ", h("a", { href: `#/res?p=${packId}` }, k.pack.title), ` / ${kind}`),
    h("section", { class: "intro cmd-intro" }, h("h1", { class: "mono" }, kind, h("small", {}, apiVersion(r))),
      ko ? h("p", { class: "lede" }, ko) : null, h("p", { class: ko ? "muted en-line" : "lede" }, doc.desc || ""),
      h("dl", { class: "prov" },
        !r[3] ? [h("dt", { class: "is-shown" }, "종류"), h("dd", {}, "클러스터에 만드는 리소스가 아니라 설정 파일에 쓰는 형식입니다 (kubelet --config, kubeadm --config 등).")] : null,
        r[3] ? h("dt", { class: "is-shown" }, "리소스") : null, !r[3] ? null : h("dd", {}, h("code", {}, r[3]), (r[7] || []).length ? ` (줄임 ${r[7].join(", ")})` : "", ` · ${r[4] ? "네임스페이스 범위" : "클러스터 범위"}`,
          doc.sub && doc.sub.length ? ` · 하위 리소스 ${doc.sub.join(", ")}` : "", doc.deprecated ? " · deprecated 버전" : ""),
        others.length ? [h("dt", {}, "다른 버전"), h("dd", {}, others.map((o) => [h("a", { href: o.href }, apiVersion(o.row)), " "]))] : null,
        h("dt", {}, "출처"), h("dd", {}, h("a", { href: ghUrl(k.pack), target: "_blank", rel: "noopener" }, `${k.pack.repo}@${k.pack.ref} ↗`), k.pack.id === "core" ? " · OpenAPI v3 스펙" : k.pack.id === "config" ? " · 설정 API 레퍼런스" : " · CRD 매니페스트"))));

  view.append(h("section", { class: "block" }, h("h2", {}, r[3] ? "바로 쓰는 명령" : "파일 머리말"),
    !r[3] ? [] : [`kubectl get ${kindWord}${r[4] ? " -A" : ""}`, `kubectl describe ${kindWord} <name>${r[4] ? " -n <namespace>" : ""}`, `kubectl explain ${kindWord} --recursive`].map(codeLine),
    h("pre", { class: "yaml-head" }, `apiVersion: ${apiVersion(r)}\nkind: ${kind}`)));

  const top = doc.defs[doc.root].p || {};
  const tree = h("div", { class: "f-tree" }, Object.entries(top).map(([name, node]) => fieldRow(name, node, doc.defs, "", kindWord)));
  const flat = h("div", { class: "f-tree f-flat", hidden: true });
  const count = h("span", { class: "result-count" }, `${r[6].toLocaleString()}개 필드 · 이름을 누르면 펼쳐집니다`);
  const filter = h("input", { type: "search", class: "opt-filter", placeholder: "이 리소스의 필드 찾기 — 예: image, tolerations, replicas", "aria-label": "필드 필터", spellcheck: "false" });
  let all = null;
  filter.addEventListener("input", () => {
    const ts = terms(filter.value);
    tree.hidden = ts.length > 0; flat.hidden = !ts.length;
    if (!ts.length) { count.textContent = `${r[6].toLocaleString()}개 필드 · 이름을 누르면 펼쳐집니다`; return; }
    all = all || flatten(doc);
    const hits = all.filter(([full, , node]) => { const hay = `${full} ${node.d || ""}`.toLowerCase(); return ts.every((t) => hay.includes(t)); })
      .sort((a, b) => (ts.every((t) => b[1].toLowerCase().includes(t)) - ts.every((t) => a[1].toLowerCase().includes(t))) || a[0].length - b[0].length);
    count.textContent = `${hits.length}개 일치${hits.length > 150 ? " · 앞 150개만 표시" : ""}`;
    flat.replaceChildren(...hits.slice(0, 150).map(([full, name, node]) => {
      const base = full.slice(0, full.length - name.length).replace(/\.$/, "");
      const row = fieldRow(name, node, doc.defs, base, kindWord);
      row.prepend(h("div", { class: "f-path" }, base || "(최상위)"));
      return row;
    }));
  });
  view.append(h("section", { class: "block", id: "fields" }, h("div", { class: "section-head" }, h("h2", {}, "전체 필드"), count),
    h("div", { class: "opt-tools" }, filter,
      h("button", { class: "button", type: "button", onclick: () => $$(":scope > .f-row", tree).forEach((x) => x._open(true)) }, "한 단계 펼치기"),
      h("button", { class: "button", type: "button", onclick: () => $$(".f-row", tree).forEach((x) => x._open(false)) }, "모두 접기")),
    tree, flat));
  const specRow = $$(":scope > .f-row", tree).find((x) => x.dataset.name === "spec");
  if (specRow) specRow._open(true);
  const want = route.q.get("f");
  if (want) {
    let scope = tree, last = null;
    for (const seg of want.split(".")) {
      const row = $$(":scope > .f-row", scope).find((x) => x.dataset.name === seg);
      if (!row) break;
      row._open(true); last = row; scope = $(":scope > .f-kids", row);
    }
    if (last) { last.classList.add("is-target"); setTimeout(() => last.scrollIntoView({ block: "center" }), 60); }
  }
}

/* ---------- field search ---------- */
function loadFields() { return getJSON("./data/fields.json").then((f) => { FIELDS = f; return f; }); }
async function viewFields(q) {
  const input = h("input", { type: "search", class: "explain-input", value: q, placeholder: "필드 이름 — 예: terminationGracePeriodSeconds, nodeSelector, runtimeClassName", "aria-label": "필드 이름", spellcheck: "false" });
  const run = () => { location.hash = `#/f?q=${encodeURIComponent(input.value.trim())}`; };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  view.append(h("div", { class: "breadcrumb" }, "필드 검색"),
    h("section", { class: "intro" }, h("h1", {}, "필드 검색"), h("p", { class: "lede" }, "필드 이름을 넣으면 어느 리소스의 어느 경로에 있는지 찾아 줍니다.")),
    h("div", { class: "explain-form" }, input, h("button", { class: "button", type: "button", onclick: run }, "찾기")));
  if (!q) return;
  await loadFields();
  const ts = terms(q);
  const names = Object.keys(FIELDS).filter((n) => ts.every((t) => n.toLowerCase().includes(t)))
    .sort((a, b) => (b.toLowerCase() === q.toLowerCase()) - (a.toLowerCase() === q.toLowerCase()) || a.length - b.length);
  if (!names.length) { view.append(h("p", { class: "empty" }, `'${q}' 가 들어간 필드 이름이 없습니다.`)); return; }
  if (names.length > 1) view.append(h("div", { class: "chip-list" }, names.slice(0, 40).map((n) => h("a", { class: "field-chip" + (n === names[0] ? " is-active" : ""), href: `#/f?q=${encodeURIComponent(n)}` }, n, h("span", {}, String(FIELDS[n].length))))));
  const name = names[0], hits = FIELDS[name];
  const byPack = new Map();
  hits.forEach((x) => { if (!byPack.has(x[0])) byPack.set(x[0], []); byPack.get(x[0]).push(x); });
  view.append(h("div", { class: "section-head" }, h("h2", { class: "mono" }, name), h("span", { class: "result-count" }, `${hits.length}곳`)));
  for (const [pi, list] of byPack) {
    const pack = RES[pi];
    view.append(h("section", { class: "result-block" }, h("h3", { class: "opt-group" }, pack.title),
      h("div", { class: "cmd-list" }, list.slice(0, 200).map(([, ki, path, type]) => {
        const row = pack.rows[ki];
        return h("a", { class: "cmd-row", href: `${kindHref(pack.id, row)}?f=${encodeURIComponent(path)}` },
          h("span", { class: "cmd-name" }, row[2], h("small", {}, apiVersion(row))), h("span", { class: "cmd-desc mono" }, path), h("span", { class: "cmd-meta" }, h("span", { class: "badge" }, type)));
      }))));
  }
  view.append(h("p", { class: "muted small" }, "같은 타입이 한 리소스 안에서 여러 번 쓰이면(예: containers 와 initContainers) 가장 짧은 경로 하나만 색인합니다."));
}

/* ---------- explain a command line ---------- */
function tokenize(line) {
  const out = []; let cur = "", q = null, any = false;
  const push = () => { if (cur || any) out.push({ t: cur }); cur = ""; any = false; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; else cur += c; continue; }
    if (c === "'" || c === '"') { q = c; any = true; continue; }
    if (c === "\\" && i + 1 < line.length) { if (line[i + 1] !== "\n") cur += line[i + 1]; i++; continue; }
    if (/\s/.test(c)) { push(); continue; }
    const two = line.slice(i, i + 2);
    if (two === "&&" || two === "||") { push(); out.push({ op: two }); i++; continue; }
    if (c === "|" || c === ";") { push(); out.push({ op: c }); continue; }
    cur += c;
  }
  push();
  return out;
}
const OPS = { "|": "앞 명령의 출력을 뒤 명령의 입력으로 연결", "&&": "앞 명령이 성공하면 뒤 명령 실행", "||": "앞 명령이 실패하면 뒤 명령 실행", ";": "이어서 실행" };
async function explainSegment(toks) {
  const rows = [];
  let i = 0;
  if (toks[0] === "sudo") rows.push({ tok: toks[i++], text: "관리자 권한으로 실행" });
  const name = toks[i];
  const meta = CLI.find((t) => t.tool === name);
  if (!meta) { rows.push({ tok: toks.slice(i).join(" "), miss: "이 도구는 데이터팩에 없습니다." }); return rows; }
  const tool = await getJSON(`./data/cli/${name}.json`);
  let path = name; i++;
  while (i < toks.length && cmdIndex.has(`${path} ${toks[i]}`)) { path = `${path} ${toks[i]}`; i++; }
  const cmd = tool.cmds.find((c) => c.p === path);
  rows.push({ tok: path, href: cmdHref(path), text: S.ko.short[path] || cmd.s });
  const flags = new Map();
  [...cmd.f, ...cmd.i.map((x) => tool.pool[x])].forEach((f) => { flags.set(f[0], f); if (f[1]) flags.set(f[1], f); });
  for (; i < toks.length; i++) {
    const tok = toks[i];
    if (tok === "--") { rows.push({ tok: toks.slice(i).join(" "), text: "-- 뒤는 플래그로 해석하지 않고 그대로 넘깁니다 (컨테이너 안에서 실행할 명령 등)." }); break; }
    const m = /^(--[\w.\-]+|-[A-Za-z])(=(.*))?$/.exec(tok);
    if (m) {
      const f = flags.get(m[1]);
      let shown = tok;
      if (f && f[2] && m[2] == null && i + 1 < toks.length && !toks[i + 1].startsWith("-")) shown = `${tok} ${toks[++i]}`;
      rows.push(f ? { tok: shown, text: S.ko.usage[f[4]] || f[4], en: S.ko.usage[f[4]] ? f[4] : null } : { tok: shown, miss: `${path} 의 플래그 목록에 없습니다. 오타이거나 이 버전에서 없어진 플래그일 수 있습니다.` });
    } else {
      const k = name === "kubectl" ? kindByName.get(tok.split("/")[0].split(".")[0].toLowerCase()) : null;
      rows.push(k ? { tok, href: k.href, text: `${k.row[2]} (${apiVersion(k.row)}) 리소스${tok.includes("/") ? ` · 이름 ${tok.split("/")[1]}` : ""}` } : { tok, text: "인자 (이름·값)" });
    }
  }
  return rows;
}
async function viewExplain(q) {
  const input = h("textarea", { class: "explain-input", rows: "2", placeholder: "kubectl rollout restart deployment/api -n prod", "aria-label": "명령줄", spellcheck: "false" }, q);
  const run = () => { location.hash = `#/x?q=${encodeURIComponent(input.value.trim())}`; };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } });
  view.append(h("div", { class: "breadcrumb" }, "명령줄 해설"),
    h("section", { class: "intro" }, h("h1", {}, "명령줄 해설"), h("p", { class: "lede" }, "kubectl · helm · kubeadm · crictl · etcdctl · kustomize · nerdctl 명령을 붙여 넣으면 하위 명령과 플래그를 레퍼런스와 대조해 풀어 줍니다.")),
    h("div", { class: "explain-form" }, input, h("button", { class: "button", type: "button", onclick: run }, "해설")));
  if (!q) {
    view.append(h("p", { class: "muted" }, "예시: ", ["kubectl get pods -A -o wide --field-selector status.phase!=Running", "kubectl drain node-1 --ignore-daemonsets --delete-emptydir-data", "helm upgrade --install api ./chart -n prod -f values.yaml --wait"]
      .map((x) => h("a", { class: "field-chip", href: `#/x?q=${encodeURIComponent(x)}` }, x))));
    return;
  }
  const segs = [[]];
  tokenize(q).forEach((t) => { if (t.op) segs.push(t.op, []); else segs[segs.length - 1].push(t.t); });
  for (const seg of segs) {
    if (typeof seg === "string") { view.append(h("div", { class: "ex-op" }, h("code", {}, seg), OPS[seg])); continue; }
    if (!seg.length) continue;
    const rows = await explainSegment(seg);
    view.append(h("div", { class: "ex-seg" }, rows.map((r) => h("div", { class: "ex-row" + (r.miss ? " miss" : "") },
      r.href ? h("a", { class: "ex-tok", href: r.href }, r.tok) : h("code", { class: "ex-tok" }, r.tok),
      h("div", { class: "ex-label" }, r.miss || r.text, r.en ? h("small", { class: "en" }, r.en) : null)))));
  }
  view.append(h("p", { class: "muted small" }, "플래그 목록과 글자 그대로 대조한 결과입니다. 플러그인, 셸 변수·확장, 리소스 이름의 실제 존재 여부는 확인하지 않습니다."));
}

/* ---------- explain a manifest ---------- */
const SAMPLE_YAML = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: prod
spec:
  replicas: 3
  selector:
    matchLabels: { app: web }
  template:
    metadata:
      labels: { app: web }
    spec:
      containers:
        - name: web
          image: nginx:1.29
          imagePullPolicy: IfNotPresent
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limit: { memory: 256Mi }
          livenessProbe:
            httpGet: { path: /healthz, port: 80 }
`;
let yamlText = "";
function loadYamlLib() {
  if (window.jsyaml) return Promise.resolve(window.jsyaml);
  if (!cache.has("jsyaml")) cache.set("jsyaml", new Promise((res, rej) => {
    const el = h("script", { src: "./vendor/js-yaml.min.js" });
    el.onload = () => res(window.jsyaml); el.onerror = () => rej(new Error("YAML 파서를 불러오지 못했습니다."));
    document.head.append(el);
  }));
  return cache.get("jsyaml");
}
const kindOfValue = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? "object" : Number.isInteger(v) ? "integer" : typeof v);
function expectedKind(node, defs) {
  const t = node.t || "";
  if (t.startsWith("[]")) return "array";
  if (t.startsWith("map[")) return "object";
  if (childrenOf(node, defs)) return "object";
  return { string: "string", integer: "integer", boolean: "boolean", bool: "boolean", int32: "integer", int64: "integer", number: "number" }[t.split(" ")[0]] || null;
}
function explainValue(key, value, node, defs, stats) {
  const actual = kindOfValue(value);
  const kids = node ? childrenOf(node, defs) : null;
  const want = node ? expectedKind(node, defs) : null;
  const isList = node && (node.t || "").startsWith("[]");
  const isMap = node && (node.t || "").startsWith("map[");
  const problems = [];
  if (!node) { problems.push("스키마에 없는 필드입니다. 오타이거나 이 버전에 없는 필드일 수 있습니다."); stats.unknown += 1; }
  else if (want && actual !== "null" && want !== actual && !(want === "number" && actual === "integer")) { problems.push(`타입이 다릅니다: ${node.t} 자리에 ${actual} 값`); stats.type += 1; }
  stats.fields += 1;
  const box = h("div", { class: "f-kids" });
  const childRows = (obj) => {
    if (!kids || isMap) return;   // free-form map or scalar: nothing to check below
    const missing = Object.entries(kids).filter(([k, c]) => c.q && !(k in obj)).map(([k]) => k);
    if (missing.length) { problems.push(`필수 필드가 없습니다: ${missing.join(", ")}`); stats.missing += missing.length; }
    for (const [k, v] of Object.entries(obj)) box.append(explainValue(k, v, kids[k] || null, defs, stats));
  };
  if (isList && actual === "array") value.forEach((item, i) => { if (kindOfValue(item) === "object" && kids) { const sub = h("div", { class: "f-row y-item" }, h("div", { class: "f-path" }, `${key}[${i}]`)); const hold = h("div", { class: "f-kids" }); const save = box; sub.append(hold); const before = box.childElementCount; childRowsInto(item, hold); save.append(sub); void before; } });
  else if (actual === "object" && node) childRows(value);
  function childRowsInto(obj, target) {
    const missing = Object.entries(kids).filter(([k, c]) => c.q && !(k in obj)).map(([k]) => k);
    if (missing.length) { target.append(h("p", { class: "y-problem" }, `필수 필드가 없습니다: ${missing.join(", ")}`)); stats.missing += missing.length; }
    for (const [k, v] of Object.entries(obj)) target.append(explainValue(k, v, kids[k] || null, defs, stats));
  }
  const shown = actual === "object" ? (isMap || !kids ? JSON.stringify(value) : "") : actual === "array" ? (kids ? `${value.length}개 항목` : JSON.stringify(value)) : String(value);
  const desc = node && (node.d || (node.r && defs[node.r] ? defs[node.r].d : ""));
  return h("div", { class: "f-row" + (problems.length ? " y-bad" : "") },
    h("div", { class: "f-head" }, h("code", { class: "f-name" }, key), shown ? h("code", { class: "y-value" }, shown.length > 90 ? shown.slice(0, 90) + "…" : shown) : null,
      node ? h("span", { class: "f-type" }, node.t) : null, node && node.q ? h("span", { class: "badge b-req" }, "필수") : null),
    problems.map((x) => h("p", { class: "y-problem" }, x)),
    desc ? clampText(desc, "f-desc") : null,
    node && node.e ? h("p", { class: "f-enum" }, "허용 값: ", node.e.map((v) => h("code", {}, String(v)))) : null,
    box.childElementCount ? box : null);
}
async function viewYaml() {
  const input = h("textarea", { class: "explain-input y-input", rows: "12", placeholder: "매니페스트(YAML)를 붙여 넣으세요. 여러 문서는 --- 로 구분합니다.", "aria-label": "매니페스트", spellcheck: "false" }, yamlText);
  const out = h("div", {});
  const run = async () => {
    yamlText = input.value;
    out.replaceChildren();
    if (!yamlText.trim()) return;
    let docs;
    try { docs = (await loadYamlLib()).loadAll(yamlText).filter((d) => d != null); }
    catch (err) { out.append(h("div", { class: "notice warn" }, `YAML 문법 오류: ${err.message}`)); return; }
    for (const obj of docs) {
      if (kindOfValue(obj) !== "object" || !obj.kind || !obj.apiVersion) { out.append(h("div", { class: "notice warn" }, "apiVersion 과 kind 가 있는 객체가 아닙니다.")); continue; }
      const [g, v] = String(obj.apiVersion).includes("/") ? String(obj.apiVersion).split("/") : ["", String(obj.apiVersion)];
      const k = kinds.find((x) => x.row[2] === obj.kind && x.row[0] === g && x.row[1] === v);
      const title = `${obj.kind} (${obj.apiVersion})${obj.metadata && obj.metadata.name ? " · " + obj.metadata.name : ""}`;
      if (!k) {
        const near = kinds.filter((x) => x.row[2] === obj.kind);
        out.append(h("section", { class: "block" }, h("h2", {}, title), h("div", { class: "notice warn" }, "이 apiVersion · kind 조합은 데이터팩에 없습니다. ",
          near.length ? ["같은 kind 의 다른 버전: ", near.map((x) => [h("a", { href: x.href }, apiVersion(x.row)), " "])] : "데이터팩에 없는 CRD 이거나 kind 오타일 수 있습니다.")));
        continue;
      }
      const doc = await getJSON(`./data/res/${k.pack.id}/${encodeURIComponent(k.row[0] || "core")}/${k.row[1]}/${k.row[2]}.json`);
      const stats = { fields: 0, unknown: 0, missing: 0, type: 0 };
      const top = doc.defs[doc.root].p || {};
      const tree = h("div", { class: "f-tree" }, Object.entries(obj).map(([key, val]) => explainValue(key, val, top[key] || null, doc.defs, stats)));
      const bad = stats.unknown + stats.missing + stats.type;
      out.append(h("section", { class: "block" },
        h("div", { class: "section-head" }, h("h2", {}, h("a", { href: k.href }, title)), h("span", { class: "result-count" }, `필드 ${stats.fields}개`)),
        h("div", { class: "notice" + (bad ? " warn" : "") }, bad ? `확인할 곳 ${bad}개 — 스키마에 없는 필드 ${stats.unknown}, 빠진 필수 필드 ${stats.missing}, 타입 불일치 ${stats.type}` : "스키마와 맞지 않는 곳을 찾지 못했습니다."),
        tree));
    }
  };
  view.append(h("div", { class: "breadcrumb" }, "YAML 해설"),
    h("section", { class: "intro" }, h("h1", {}, "YAML 해설"), h("p", { class: "lede" }, "매니페스트를 붙여 넣으면 필드마다 공식 설명을 붙이고, 스키마에 없는 필드·빠진 필수 필드·타입 불일치를 찾아 줍니다. 내용은 브라우저 안에서만 처리되고 어디로도 전송되지 않습니다.")),
    input, h("div", { class: "opt-tools y-tools" }, h("button", { class: "button", type: "button", onclick: run }, "해설"),
      h("button", { class: "button", type: "button", onclick: () => { input.value = SAMPLE_YAML; run(); } }, "예시 넣기"),
      h("button", { class: "button", type: "button", onclick: () => { input.value = ""; yamlText = ""; out.replaceChildren(); } }, "비우기")),
    out,
    h("p", { class: "muted small" }, "API 서버의 검증을 대신하지 않습니다. 값의 범위·형식, 필드 사이의 제약, 어드미션 정책은 확인하지 않습니다. 최종 확인은 kubectl apply --dry-run=server 입니다."));
  if (yamlText) run();
}

/* ---------- about ---------- */
function viewAbout() {
  const m = S.meta, c = m.counts;
  const li = (...x) => h("li", {}, ...x);
  const src = (key) => { const s = m.sources[key]; return s ? h("a", { href: `https://github.com/${s.repo}/tree/${s.commit}`, target: "_blank", rel: "noopener" }, `${s.repo}@${s.ref.length > 20 ? s.commit.slice(0, 10) : s.ref}`) : key; };
  view.append(
    h("div", { class: "breadcrumb" }, "문서 / 데이터 출처"),
    h("section", { class: "intro" }, h("h1", {}, "데이터 출처와 한계"), h("p", { class: "lede" }, `${m.as_of} 시점의 최신 안정 릴리스를 기준으로, 각 프로젝트가 공개한 원본에서 기계적으로 뽑은 데이터입니다.`)),
    h("section", { class: "block prose" }, h("h2", {}, "어디서 가져왔나"),
      h("ul", {},
        li(h("strong", {}, `kubectl · kubeadm · kubelet · kube-apiserver 등 (${m.k8s})`), " — ", src("website"), ` 의 자동 생성 레퍼런스 ${m.sources.website.files}개 파일. 이 문서들은 각 바이너리의 플래그 정의에서 Kubernetes 프로젝트가 직접 생성합니다.`),
        li(h("strong", {}, `Helm ${m.versions.helm}`), " — ", src("helm"), " 의 명령 레퍼런스(역시 바이너리에서 자동 생성)."),
        li(h("strong", {}, "etcdctl · etcdutl · crictl · kustomize"), " — 각 프로젝트가 배포한 공식 바이너리를 SHA-256으로 검증한 뒤, 모든 하위 명령에 --help 를 실행해 얻은 출력입니다. macOS(arm64)용 바이너리에서 뽑았으므로 리눅스 전용 플래그가 있다면 빠질 수 있습니다."),
        li(h("strong", {}, "nerdctl"), " — ", src("nerdctl"), " 의 명령 레퍼런스 문서. 리눅스용 바이너리만 배포되어 실행하지 못했습니다."),
        li(h("strong", {}, "API 리소스"), " — ", src("openapi"), " 의 OpenAPI v3 스펙. API 서버가 실제로 검증에 쓰는 것과 같은 스키마입니다."),
        li(h("strong", {}, "설정 파일"), " — KubeletConfiguration, kubeadm 설정, kubeconfig 등은 같은 website 저장소의 설정 API 레퍼런스(자동 생성)에서 가져왔습니다."),
        li(h("strong", {}, "CRD"), " — ", RES.filter((p) => p.id !== "core" && p.id !== "config").map((p, i) => [i ? ", " : "", h("a", { href: ghUrl(p), target: "_blank", rel: "noopener" }, `${p.title} ${p.ref}`)]), " 의 CRD 매니페스트."),
        li("모든 원본은 릴리스 태그 또는 커밋 해시로 고정했습니다. 각 페이지의 출처 링크가 그 커밋을 가리킵니다."))),
    h("section", { class: "block prose" }, h("h2", {}, "숫자"),
      h("ul", {},
        li(`명령 ${c.commands}개 · 플래그 ${c.flags.toLocaleString()}개 · 공식 예시 ${c.examples}개`),
        li(`리소스 ${c.kinds}종 · 필드 경로 ${c.fields.toLocaleString()}개`),
        li(`운영 카드 ${c.cards}개가 쓰는 플래그 ${c.card_flags_confirmed}개를 레퍼런스에서 확인. 확인하지 못한 것 ${m.card_flags_unconfirmed.length}개.`),
        li(`한국어 설명: 명령 ${c.ko_short}개, 플래그 설명 ${c.ko_usage}종(전체 ${c.usage_texts.toLocaleString()}종 중), 리소스 ${c.ko_kinds}종. 나머지는 영어 원문만 보입니다.`))),
    h("section", { class: "block prose" }, h("h2", {}, "한계"),
      h("ul", {},
        li("패치 버전: 레퍼런스 문서는 마이너 버전(1.37) 단위로 생성됩니다. 패치 릴리스 사이에 플래그가 바뀌는 일은 드물지만, 최종 확인은 서버의 --help 입니다."),
        li(`문서 기준: ${CLI.filter((t) => t.partial).map((t) => t.title).join(", ")} 는 바이너리가 아니라 공식 저장소의 문서에서 가져왔습니다. 문서에 없는 플래그는 빠져 있을 수 있습니다.`),
        li(`수집 범위 밖: ${m.cards_outside_pack.join(", ")} 는 운영 카드에만 있습니다.`),
        li("kubectl 플러그인(krew), 클라우드 벤더 CLI, OpenShift oc 는 포함하지 않습니다."),
        li("CRD는 위에 적은 프로젝트·버전의 것만 있습니다. 클러스터에 실제 설치된 버전은 kubectl get crd 로 확인하세요."),
        li("리소스 종류의 줄임 이름(po, deploy 등)은 OpenAPI 스펙에 없어서 기본 리소스에는 표시되지 않습니다. kubectl api-resources 로 확인할 수 있습니다."),
        li("한국어 문장은 직접 쓴 요약입니다. 공식 번역이 아니며, 원문과 다르면 원문이 맞습니다."))));
}

/* ---------- boot ---------- */
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function boot() {
  try {
    [S, CLI, RES] = await Promise.all(["site", "cli-index", "res-index"].map((n) => getJSON(`./data/${n}.json`)));
  } catch (err) {
    view.replaceChildren(h("div", { class: "notice warn" }, "데이터팩을 불러오지 못했습니다. 파일로 직접 열었다면 로컬 서버를 띄워 주세요."));
    return;
  }
  CLI.forEach((t) => t.rows.forEach((row) => cmdIndex.set(row[0], { tool: t, row })));
  RES.forEach((pack) => pack.rows.forEach((row) => {
    const k = { pack, row, href: kindHref(pack.id, row) };
    kinds.push(k);
    for (const n of row[3] ? [row[2].toLowerCase(), row[3], row[3].replace(/s$/, ""), ...(row[7] || [])] : []) {
      const cur = kindByName.get(n);
      if (!cur || (/alpha|beta/.test(cur.row[1]) && !/alpha|beta/.test(row[1]))) kindByName.set(n, k);
    }
  }));
  $("#versionChip").textContent = `Kubernetes ${S.meta.k8s}`;
  $("#footer").replaceChildren(`실행 전 대상 클러스터(컨텍스트)와 네임스페이스를 확인하세요. 데이터팩 ${S.meta.generated} 생성 · `, h("a", { href: "#/about" }, "출처와 한계"));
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
  window.addEventListener("hashchange", () => { render().then(() => { const r = parseRoute(); if (!r.q.get("q") && !r.q.get("f")) window.scrollTo(0, 0); }); });
  const mq = window.matchMedia("(max-width: 720px)");
  const sync = () => { $(".navigation").open = !mq.matches; };
  sync(); mq.addEventListener("change", sync);
  render();
}
boot();
})();
