/* Browser checks for the Claude Code CLI Manual. Needs playwright-core and a Chrome binary.
   env: BASE (default http://localhost:4319/projects/claude-code-manual/), CHROME, OUT (json report path) */
const { chromium } = require("playwright-core");
const fs = require("fs");
const BASE = process.env.BASE || "http://localhost:4319/projects/claude-code-manual/";
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [], results = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  const go = async (hash) => { await page.goto(BASE + hash); await page.waitForFunction(() => !document.querySelector("#view .loading")); await page.waitForTimeout(120); };
  const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? " — " + detail : ""}`); };
  const count = (sel) => page.locator(sel).count();
  const text = (sel) => page.locator(sel).first().innerText();
  const meta = await (await page.request.get(BASE + "data/site.json")).json();
  const C = meta.meta.counts;

  await go("#/");
  check("home: one tile per section", (await count(".sec-card")) === meta.sections.length, await count(".sec-card"));
  check("home: every task card is drawn", (await count(".command-card")) === C.cards, await count(".command-card"));
  check("home: version chip shows the help version", (await text("#versionChip")).includes(meta.meta.help_version));
  check("sidebar: lists every section", (await count("#sideNav a")) >= meta.sections.length + 4);

  for (const [q, want] of [["--resume", "--resume"], ["/compact", "/compact"], ["permissions.allow", "permissions.allow"], ["ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY"], ["PreToolUse", "PreToolUse"]]) {
    await go("#/?q=" + encodeURIComponent(q));
    const names = await page.locator(".ref-name").allInnerTexts();
    check(`search '${q}' finds the exact entry`, names.some((n) => n.includes(want)), names.slice(0, 3).join(" | "));
  }
  for (const q of ["권한 모드", "워크트리", "샌드박스", "로그인", "컴팩션"]) {
    await go("#/?q=" + encodeURIComponent(q));
    check(`search '${q}' (Korean) returns entries`, (await count(".ref-row")) > 0, await count(".ref-row"));
  }
  await go("#/?q=zzzzqqq");
  check("search with no match says so", (await count(".empty")) >= 1);

  await go("#/cli");
  const nCmd = await count(".cmd-row");
  check("commands: list has every command", nCmd > 55, nCmd);
  await go("#/c");
  check("root command: flags listed", (await count("#options .ref-row")) > 80, await count("#options .ref-row"));
  check("root command: subcommands listed", (await count("#subcommands .cmd-row")) > 15, await count("#subcommands .cmd-row"));
  await page.fill(".opt-filter", "resume");
  await page.waitForTimeout(80);
  const vis = await page.locator("#options .ref-row:not([hidden])").count();
  check("root command: flag filter narrows the list", vis > 0 && vis < 30, vis);
  await go("#/c/mcp/add");
  check("mcp add: 8 flags", (await count("#options .ref-row")) === 8, await count("#options .ref-row"));
  check("mcp add: examples from the help page", (await count("#examples .example-item")) >= 5, await count("#examples .example-item"));
  await page.locator("#options .opt-flag").first().click();
  check("mcp add: builder adds a picked flag", (await text(".builder code")).includes("--"), await text(".builder code"));
  await go("#/c?f=--print");
  check("flag deep link highlights the flag", (await text(".ref-row.is-target .ref-name")).includes("--print"));
  await go("#/c/plugin/marketplace");
  check("nested command: subcommands", (await count("#subcommands .cmd-row")) === 4, await count("#subcommands .cmd-row"));
  await go("#/c/nope");
  check("unknown command: notice", (await count(".notice.warn")) === 1);

  for (const s of meta.sections.filter((x) => x.id !== "cli")) {
    await go("#/s/" + s.id);
    check(`section ${s.id}: all ${s.count} entries`, (await count(".ref-row")) === s.count, await count(".ref-row"));
  }
  await go("#/s/settings");
  await page.fill(".opt-filter", "sandbox");
  await page.waitForTimeout(250);
  const ns = await count(".ref-row");
  check("settings: filter narrows the list", ns > 5 && ns < 120, ns);
  await page.locator(".group-chips a").nth(1).click();
  await page.waitForTimeout(150);
  check("settings: group chip filters", (await count(".ref-row")) < 261 && (await count(".group-chips a.is-active")) === 1, await count(".ref-row"));
  await go("#/s/env?id=ANTHROPIC_API_KEY");
  check("entry deep link highlights the entry", (await text(".ref-row.is-target .ref-name")) === "ANTHROPIC_API_KEY");
  await go("#/s/settings?id=model");
  check("settings entry shows type, default and example", (await count(".ref-row.is-target .ref-facts dt")) >= 1 && (await count(".ref-row.is-target pre")) === 1);
  await go("#/s/errors");
  check("errors: entries carry a fix", (await count(".ref-fix")) > 250, await count(".ref-fix"));
  check("notes link to other entries", (await count(".ref-body a.xref")) > 20, await count(".ref-body a.xref"));
  const missing = await count(".ref-body p.muted");
  check("no entry without a Korean note (errors)", missing === 0, missing);

  const ex = async (q) => { await go("#/x?q=" + encodeURIComponent(q)); return { rows: await count(".ex-row"), miss: await count(".ex-row.miss"), toks: await page.locator(".ex-tok").allInnerTexts() }; };
  let r = await ex('cat logs.txt | claude -p "explain these errors" --output-format json');
  check("explain: pipe + print + output format, nothing unknown", r.miss === 0 && r.toks.includes("--output-format json") && r.toks.includes("explain these errors"), r.toks.join(" ¦ "));
  r = await ex("claude --bogus-flag");
  check("explain: unknown flag is flagged", r.miss === 1);
  r = await ex("claude --permission-mode yolo");
  check("explain: value outside the allowed list is flagged", r.miss === 1);
  r = await ex("claude --permission-mode=plan -c");
  check("explain: --flag=value form", r.miss === 0 && r.rows === 3, r.toks.join(" ¦ "));
  r = await ex("claude mcp add --transport http sentry https://mcp.sentry.dev/mcp");
  check("explain: subcommand flags and arguments", r.miss === 0 && r.toks.includes("--transport http") && r.toks.includes("add"), r.toks.join(" ¦ "));
  r = await ex('claude --allowedTools "Bash(git *)" Edit -w feature');
  check("explain: variadic flag takes several values", r.miss === 0 && r.toks.includes("--allowedTools Bash(git *) Edit") && r.toks.includes("-w feature"), r.toks.join(" ¦ "));
  r = await ex("ANTHROPIC_MODEL=opus claude plugins i foo@bar");
  check("explain: env prefix and command aliases", r.miss === 0 && r.toks.includes("plugins") && r.toks.includes("i"), r.toks.join(" ¦ "));
  r = await ex("claude mcp add my-server -e API_KEY=xxx -- node ./my-server.js");
  check("explain: -- ends option parsing", r.miss === 0 && r.toks.includes("node ./my-server.js"), r.toks.join(" ¦ "));
  r = await ex("kubectl get pods");
  check("explain: non-claude command is labelled, not failed", r.miss === 0 && r.rows === 1);

  await go("#/j");
  await page.locator("button", { hasText: "예시 넣기" }).click();
  await page.waitForTimeout(100);
  const toks = await page.locator(".ex-tok").allInnerTexts();
  check("settings file: sample is explained", toks.some((t) => t.startsWith("model")) && toks.includes("PreToolUse") && toks.some((t) => t.startsWith("Bash(npm")), toks.length);
  await page.fill(".json-input", '{"modle": "opus", "permissions": {"allow": ["Nope(x)"]}}');
  await page.locator("button", { hasText: /^해설$/ }).click();
  await page.waitForTimeout(100);
  check("settings file: misspelled key and unknown tool are flagged", (await count(".ex-row.miss")) === 2, await count(".ex-row.miss"));
  await page.fill(".json-input", "{bad");
  await page.locator("button", { hasText: /^해설$/ }).click();
  check("settings file: JSON syntax error is reported", (await count(".notice.warn")) === 1);

  await go("#/log");
  await page.waitForSelector(".log-table");
  check("changelog: every version listed", (await count(".log-table tbody tr")) === C.versions, await count(".log-table tbody tr"));
  await go("#/about");
  check("about: sources and limits", (await count(".prose li")) > 15);
  await go("#/?cat=mcp");
  check("card category filter", (await count(".command-card")) === 3, await count(".command-card"));
  check("cards: flags verified against the reference", (await count(".verified")) > 0);

  await page.setViewportSize({ width: 390, height: 800 });
  for (const hash of ["#/", "#/c", "#/s/settings", "#/x?q=claude%20-p%20hi"]) {
    await go(hash);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`mobile 390px: no sideways scroll on ${hash}`, over <= 1, over);
  }
  check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((x) => !x.ok);
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ base: BASE, checked: new Date().toISOString().slice(0, 10), passed: results.length - failed.length, total: results.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
