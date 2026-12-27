// [#321] Browser check for the experimental worker dashboard: real inline Worker in the single-file build,
// compact projections, commands, checkpoint persistence/reload, language forwarding, sync fallback and hosted launch.
// Run after `npm run build`: node e2e/worker.mjs
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const CHROMES = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
];
const chrome = CHROMES.find((c) => c && existsSync(c));
if (!chrome) {
  console.error("Chrome not found: set CHROME=/path/to/chrome");
  process.exit(2);
}
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const fileUrl = "file://" + resolve("dist/index.html");
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });

async function workerContext(url, init) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(init);
  await page.goto(url);
  return { context, page, errors };
}
try {
  // 1) Standalone file build: worker dashboard, actions, tick via projection, save/reload, people/jobs projections, language.
  {
    const { context, page, errors } = await workerContext(`${fileUrl}?fresh&debug#overview`, () => {
      try {
        localStorage.setItem("sf.engine", "worker");
      } catch {}
    });
    await page.getByText("Experimental engine pilot").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Advance one day" }).waitFor({ timeout: 15000 });
    const firstDay = await page.locator(".ktile b").first().innerText();
    assert(firstDay === "0", `expected day 0 projection, got ${firstDay}`);
    await page.getByRole("button", { name: "Advance one day" }).click();
    await page.waitForFunction(() => document.querySelector(".ktile b")?.textContent === "1");

    // Leaving the page persists the latest acknowledged daily checkpoint without waiting for the worker response.
    await page.goto(`${fileUrl}?debug#overview`);
    await page.locator(".ktile b").first().waitFor({ timeout: 15000 });
    const pagehideDay = await page.evaluate(() => Number(document.querySelector(".ktile b")?.textContent));
    assert(pagehideDay === 1, `page-exit checkpoint restored day ${pagehideDay}, expected 1`);

    await page.getByRole("button", { name: "30×" }).click();
    await page.waitForFunction(() => Number(document.querySelector(".ktile b")?.textContent) >= 2, null, { timeout: 15000 });
    await page.getByRole("button", { name: "Pause" }).click();
    const pausedDay = await page.evaluate(() => Number(document.querySelector(".ktile b")?.textContent));
    await page.waitForTimeout(500);
    const stillDay = await page.evaluate(() => Number(document.querySelector(".ktile b")?.textContent));
    assert(pausedDay >= 2 && stillDay === pausedDay, `pause did not stop the worker (${pausedDay} -> ${stillDay})`);

    await page.getByRole("button", { name: "Save now" }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("stackforge.v2.meta") ?? "{}")["stackforge.v2.save"]?.day >= 2, null, {
      timeout: 10000,
    });

    await page.getByRole("tab", { name: "People" }).click();
    await page.getByRole("table").waitFor({ timeout: 10000 });
    const rows = await page.locator("tbody tr").count();
    assert(rows >= 1, "people projection has no rows");
    await page.getByRole("searchbox", { name: "Search people" }).fill("zzzz-no-match");
    await page.getByText("No people match that search.").waitFor({ timeout: 10000 });
    await page.getByRole("searchbox", { name: "Search people" }).fill("");

    await page.getByRole("tab", { name: "Finance" }).click();
    await page.getByRole("heading", { name: "Closed months" }).waitFor({ timeout: 10000 });
    await page.getByRole("img", { name: /Cash and MRR over the last/ }).waitFor({ timeout: 10000 });
    await page.getByText("No month has closed yet").waitFor({ timeout: 10000 });

    await page.getByRole("tab", { name: "Products" }).click();
    await page.getByRole("searchbox", { name: "Search products" }).waitFor({ timeout: 10000 });
    await page.getByText("No products yet.").waitFor({ timeout: 10000 });

    await page.getByRole("tab", { name: "Teams" }).click();
    await page.getByRole("searchbox", { name: "Search teams" }).waitFor({ timeout: 10000 });
    await page.getByRole("table").waitFor({ timeout: 10000 });
    const teamRows = await page.locator("tbody tr").count();
    assert(teamRows >= 1, "teams projection has no rows");
    await page.getByRole("searchbox", { name: "Search teams" }).fill("zzzz-no-match");
    await page.getByText("No teams match that search.").waitFor({ timeout: 10000 });
    await page.getByRole("searchbox", { name: "Search teams" }).fill("");

    await page.getByRole("tab", { name: "Jobs" }).click();
    await page.getByText("Open positions", { exact: true }).waitFor({ timeout: 10000 });

    // The worker dashboard follows the same WCAG 2.2 A/AA checks as the main shell.
    await page.addScriptTag({ path: resolve("node_modules/axe-core/axe.min.js") });
    const axe = await page.evaluate(async () => {
      const r = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] },
      });
      return r.violations.map((v) => v.id);
    });
    assert(!axe.length, `worker dashboard accessibility violations: ${axe.join(", ")}`);

    await page.getByTitle("Español").click();
    await page.getByRole("banner").getByRole("button", { name: "Volver al hilo principal" }).waitFor({ timeout: 10000 });
    assert((await page.evaluate(() => document.documentElement.lang)) === "es", "language did not reach the page");

    // Reload without ?fresh: the worker restores the saved checkpoint from the main-thread save adapter.
    await page.goto(`${fileUrl}?debug#overview`);
    await page.locator(".ktile b").first().waitFor({ timeout: 15000 });
    await page.getByRole("banner").getByRole("button", { name: "Volver al hilo principal" }).waitFor({ timeout: 15000 });
    const restoredDay = await page.evaluate(() => Number(document.querySelector(".ktile b")?.textContent));
    assert(restoredDay === pausedDay, `reload restored day ${restoredDay}, expected ${pausedDay}`);

    await page.getByRole("banner").getByRole("button", { name: "Volver al hilo principal" }).click();
    await page.locator("nav.nav").waitFor({ timeout: 10000 });
    assert(!(await page.locator(".worker-pilot").count()), "worker dashboard should be closed");
    const syncDay = await page.evaluate(() => window.__sf.S().day);
    assert(syncDay === pausedDay, `handoff to the main thread was day ${syncDay}, expected ${pausedDay}`);
    assert(!errors.length, `page errors: ${errors.join(" | ")}`);
    await context.close();
    console.log("file worker dashboard, projections, checkpoint reload, language and sync handoff: OK");
  }

  // 2) Synchronous fallback when Worker is unavailable, even with the worker preference saved.
  {
    const { context, page, errors } = await workerContext(`${fileUrl}?fresh&debug#overview`, () => {
      try {
        localStorage.setItem("sf.engine", "worker");
      } catch {}
      Object.defineProperty(window, "Worker", { value: undefined, configurable: true });
    });
    await page.getByRole("heading", { name: "Company command" }).waitFor({ timeout: 10000 });
    assert(!(await page.getByText("Experimental engine pilot").count()), "worker screen should fall back to sync");
    assert(!errors.length, `fallback page errors: ${errors.join(" | ")}`);
    await context.close();
    console.log("worker-unavailable synchronous fallback: OK");
  }

  // 3) Hosted static launch: the built directory is served over HTTP (as on GitHub Pages).
  {
    const dist = resolve("dist");
    const server = createServer((req, res) => {
      const path = (req.url ?? "/").split("?")[0];
      const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
      if (!file.startsWith(dist) || !existsSync(file)) {
        res.writeHead(404);
        res.end("missing");
        return;
      }
      res.writeHead(200, { "content-type": file.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream" });
      res.end(readFileSync(file));
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    const port = server.address().port;
    const { context, page, errors } = await workerContext(`http://127.0.0.1:${port}/index.html?fresh&debug#overview`, () => {
      try {
        localStorage.setItem("sf.engine", "worker");
      } catch {}
    });
    await page.getByRole("button", { name: "Advance one day" }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Advance one day" }).click();
    await page.waitForFunction(() => document.querySelector(".ktile b")?.textContent === "1");
    assert(!errors.length, `hosted page errors: ${errors.join(" | ")}`);
    await context.close();
    server.close();
    console.log("hosted static worker launch: OK");
  }
  await browser.close();
  console.log("NO ERRORS");
} catch (e) {
  await browser.close();
  console.error(e);
  process.exit(1);
}
