// Browser checks for the Kubernetes Ops Manual. Needs a local server on :4319 and playwright-core.
// CHROME=/path/to/chrome OUT=dir node browser_check.cjs   (exits non-zero on any failure)
const { chromium } = require("playwright-core"); const fs = require("fs");
const B = process.env.BASE || "http://localhost:4319/projects/kubernetes-ops-manual/";
const OUT = process.env.OUT || ".";
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errs = [], bad = [], checks = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("response", (r) => { if (r.status() >= 400) bad.push(r.status() + " " + r.url()); });
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, ...(detail !== undefined ? { detail } : {}) }); if (!pass) console.log("FAIL", name, detail); };
  const open = async (hsh, sel) => { await page.goto("about:blank"); await page.goto(B + hsh); if (sel) await page.waitForSelector(sel, { timeout: 15000 }); else await page.waitForTimeout(700); };
  const n = (sel) => page.locator(sel).count();
  const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

  await open("#/", ".command-card");
  ok("home: 94 operation cards", await n(".command-card") === 94, await n(".command-card"));
  ok("home: sidebar lists tools and packs", await n("#sideNav .category-pill") >= 33, await n("#sideNav .category-pill"));
  await shot("home");
  await page.fill("#searchInput", "drain"); await page.waitForSelector(".cmd-row");
  ok("search: kubectl drain ranks first", (await page.locator(".cmd-row .cmd-name").first().textContent()) === "kubectl drain");
  await page.fill("#searchInput", "deployment"); await page.waitForTimeout(600); await page.waitForSelector(".field-chip");
  ok("search: finds the Deployment kind", (await page.locator(".cmd-row .cmd-name").allTextContents()).includes("Deploymentapps/v1"));
  ok("search: finds field names", await n(".field-chip") >= 1);
  await page.fill("#searchInput", "zzzznothing"); await page.waitForTimeout(600);
  ok("search: empty state", await n(".cmd-row") === 0 && await n(".empty") >= 2);
  await open("#/?s=crashloop", ".command-card");
  ok("scenario: shows its mapped cards in order", await n(".command-card") === 7 && (await page.locator(".command-card h3").first().textContent()).startsWith("kubectl get pods"));

  await open("#/c/kubectl/rollout/status", ".opt-row");
  ok("rollout status: 8 own flags", await page.locator("#options > .opt-table .opt-row").count() === 8, await page.locator("#options > .opt-table .opt-row").count());
  ok("rollout status: inherited flags collapsed", await n("#inherited .opt-row") >= 30 && !(await page.locator("#inherited").getAttribute("open")));
  ok("rollout status: official example", (await page.locator("#examples .command-line code").first().textContent()) === "kubectl rollout status deployment/nginx");
  ok("rollout status: provenance pins a commit", await page.locator(".prov a[href*='github.com/kubernetes/website/tree/']").count() === 1);
  await page.click('#options .opt-flag[data-flag="--timeout"]'); await page.click('#options .opt-flag[data-flag="--watch"]');
  ok("builder: assembles flags with value placeholders", (await page.locator(".builder code").textContent()) === "kubectl rollout status --timeout=<duration> --watch");
  await page.fill(".opt-filter", "selector");
  ok("flag filter narrows rows", await page.locator("#options > .opt-table .opt-row:visible").count() === 1);
  await shot("command");
  await open("#/c/kubectl/get", ".opt-row");
  ok("kubectl get: many examples", await n("#examples .example-item") >= 10, await n("#examples .example-item"));
  await open("#/c/kubectl", ".cmd-row");
  ok("kubectl root: subcommands listed", await n("#subcommands .cmd-row") >= 40, await n("#subcommands .cmd-row"));
  await open("#/c/kubelet", ".opt-row");
  ok("kubelet: flags with deprecated marks", await n("#options .opt-row") >= 120 && await n("#options .b-warn") >= 50, [await n("#options .opt-row"), await n("#options .b-warn")]);
  await open("#/c/helm/upgrade", ".opt-row");
  ok("helm upgrade: flags and defaults", await n("#options > .opt-table .opt-row") >= 40 && await n("#options .opt-default") >= 5);
  await open("#/c/kubeadm/init", ".opt-row");
  ok("kubeadm init: flags", await n("#options > .opt-table .opt-row") >= 20);
  await open("#/cli", ".cmd-row");
  ok("tools page lists every tool", await n(".result-block") === 11, await n(".result-block"));
  await open("#/c/etcdctl/get", ".opt-row");
  ok("etcdctl get: documented options with a partial-coverage notice", await n("#options .opt-row") >= 10 && await n(".notice.warn") === 1);
  await open("#/c/crictl/ps", ".notice.warn");
  ok("crictl ps: says flags are not documented instead of claiming none", (await page.locator("#options .notice").textContent()).includes("--help"));
  await open("#/c/kubectl/nope", ".notice.warn");
  ok("unknown command: clear message", true);

  await open("#/r/core/apps/v1/Deployment", ".f-row");
  ok("Deployment: spec opened by default", await page.locator('.f-tree:not(.f-flat) > .f-row[data-name="spec"] > .f-kids > .f-row').count() === 8, await page.locator('.f-tree:not(.f-flat) > .f-row[data-name="spec"] > .f-kids > .f-row').count());
  await page.click('.f-row[data-name="template"] > .f-head .f-toggle');
  await page.click('.f-row[data-name="template"] > .f-kids > .f-row[data-name="spec"] > .f-head .f-toggle');
  ok("Deployment: expands down to containers", await page.locator('.f-row[data-name="containers"] .b-req').count() === 1);
  await page.fill("#fields .opt-filter", "tolerationSeconds");
  ok("Deployment: field filter finds a deep field", (await page.locator(".f-flat .f-path").first().textContent()) === "spec.template.spec.tolerations");
  await shot("kind");
  await open("#/r/core/core/v1/Pod?f=spec.containers.livenessProbe", ".f-row.is-target");
  ok("deep link expands to the field", (await page.locator(".f-row.is-target").getAttribute("data-name")) === "livenessProbe");
  await open("#/r/gpu-operator/nvidia.com/v1/ClusterPolicy", ".f-row");
  ok("CRD: ClusterPolicy spec fields", await page.locator('.f-row[data-name="spec"] > .f-kids > .f-row').count() >= 20, await page.locator('.f-row[data-name="spec"] > .f-kids > .f-row').count());
  await open("#/res", ".cmd-row");
  ok("resources: 9 packs", await n(".result-block") === 9, await n(".result-block"));
  await open("#/f?q=terminationGracePeriodSeconds", ".cmd-row");
  ok("field search: lists kinds with paths", await n(".cmd-row") >= 10 && await page.locator(".cmd-desc", { hasText: "spec.template.spec.terminationGracePeriodSeconds" }).count() >= 3);
  await page.locator(".cmd-row", { hasText: "StatefulSet" }).first().click(); await page.waitForSelector(".f-row.is-target");
  ok("field search: result opens the field in its kind", (await page.locator(".f-row.is-target").getAttribute("data-name")) === "terminationGracePeriodSeconds");

  await open("#/x?q=" + encodeURIComponent("kubectl get pods -A -o wide --bogus | grep x && helm upgrade --install api ./chart -n prod"), ".ex-seg");
  ok("explain: resolves commands, flags and resources", await page.locator("a.ex-tok", { hasText: "kubectl get" }).count() === 1 && await page.locator("a.ex-tok", { hasText: "helm upgrade" }).count() === 1 && await page.locator("a.ex-tok", { hasText: /^pods$/ }).count() === 1);
  ok("explain: flags unknown flag, takes flag values", await page.locator(".ex-row.miss", { hasText: "--bogus" }).count() === 1 && await page.locator(".ex-tok", { hasText: "-o wide" }).count() === 1 && await page.locator(".ex-tok", { hasText: "-n prod" }).count() === 1);
  await shot("explain");
  await open("#/about", ".prose");
  ok("about: sources and limits", await n(".prose li") >= 12);

  for (const [w, hsh, sel] of [[390, "#/", ".command-card"], [390, "#/c/kubectl/get", ".opt-row"], [390, "#/r/core/core/v1/Pod", ".f-row"], [320, "#/c/helm/install", ".opt-row"], [320, "#/r/core/apps/v1/Deployment?f=spec.template.spec.containers.resources", ".f-row.is-target"], [320, "#/f?q=image", ".cmd-row"]]) {
    await page.setViewportSize({ width: w, height: 800 }); await open(hsh, sel);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(`no horizontal overflow at ${w}px ${hsh}`, over <= 1, over);
    if (w === 390 && hsh.includes("Pod")) await shot("mobile-kind");
  }
  ok("no page errors", errs.length === 0, errs.slice(0, 5));
  ok("no failed requests", bad.length === 0, bad.slice(0, 5));
  await browser.close();
  const failed = checks.filter((c) => !c.pass);
  fs.writeFileSync(`${OUT}/browser-checks.json`, JSON.stringify({ base: B, passed: checks.length - failed.length, total: checks.length, checks }, null, 1));
  console.log(`${checks.length - failed.length}/${checks.length} passed`);
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
