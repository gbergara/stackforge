// [#187] Release channel switch (stable / latest), root→/latest/ redirect for players who chose latest, and
// the newer-save guard in the real built single page served over HTTP.
// Run after `npm run build`: node e2e/version.mjs
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { injectVersions, stagePages, supportsChannels } from "../scripts/stagePages.mjs";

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
const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
const [maj, min, patch] = pkg.version.split(".").map(Number);
const stable = pkg.version,
  latest = `${maj}.${min}.${patch + 1}`;
const html = readFileSync(resolve("dist/index.html"), "utf8");
const rootHtml = injectVersions(html, { stable, latest });

// The deployment staging puts a channel-aware stable build at / and the newest build at /latest/; an old stable
// release without the version switch is skipped so / keeps serving the latest build instead.
{
  const dir = mkdtempSync(join(tmpdir(), "sf-pages-"));
  try {
    const oldStable = "<html><head></head><body>old release</body></html>";
    assert(!supportsChannels(oldStable) && supportsChannels(html), "channel-support detection failed");
    const old = stagePages({ latestHtml: html, stableHtml: oldStable, stable: "0.83.0", latest, outDir: dir });
    assert(old.stable === null, "old stable without version switch must not be served at /");
    assert(readFileSync(join(dir, "index.html"), "utf8").includes(`"stable":null`), "old-stable fallback did not inject stable:null");
    const current = stagePages({ latestHtml: html, stableHtml: html, stable, latest, outDir: dir });
    assert(current.stable === stable, "channel-aware stable was not served at /");
    assert(readFileSync(join(dir, "index.html"), "utf8").includes(`"stable":"${stable}"`), "root did not get the stable versions");
    assert(
      readFileSync(join(dir, "latest/index.html"), "utf8").includes(`"latest":"${latest}"`),
      "latest/ did not get the latest versions",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const server = createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  const body = path === "/" || path === "/index.html" || path === "/latest/" || path === "/latest/index.html" ? rootHtml : null;
  if (body == null) {
    res.writeHead(404);
    res.end("missing");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: chrome });
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text());
  });
};

try {
  // 1) Default stable root; the Version setting switches to /latest/ by keyboard, then back in Spanish dark theme.
  {
    const context = await browser.newContext({ viewport: { width: 1288, height: 900 } });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${base}/?fresh&debug#overview`);
    await page.locator("#save-menu").waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !!window.__sf);
    assert(new URL(page.url()).pathname === "/", `default channel should be stable root, got ${page.url()}`);
    await page.locator("#save-menu").click();
    const menu = page.locator(".modal[role=dialog]");
    await menu.waitFor();
    const pick = menu.locator(".verpick");
    const buttons = pick.locator("button");
    assert((await buttons.count()) === 2, "expected stable and latest buttons in the game menu");
    assert((await buttons.nth(0).getAttribute("aria-pressed")) === "true", "stable should be selected on /");
    assert((await buttons.nth(1).getAttribute("aria-pressed")) === "false", "latest should not be selected on /");
    assert(new RegExp(`^stable v${stable.replace(/\./g, "\\.")}$`).test(await buttons.nth(0).innerText()), "stable version label");
    assert((await buttons.nth(1).innerText()) === `latest v${latest}`, "latest version label");
    await buttons.nth(1).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => u.pathname === "/latest/", { timeout: 20000 });
    await page.locator("#save-menu").waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !!window.__sf);
    assert((await page.evaluate(() => localStorage.getItem("sf.channel"))) === "latest", "latest choice not remembered");
    await page.locator("#save-menu").click();
    const menu2 = page.locator(".modal[role=dialog]");
    await menu2.waitFor();
    const pick2 = menu2.locator(".verpick button");
    assert((await pick2.nth(1).getAttribute("aria-pressed")) === "true", "latest should be selected on /latest/");
    await menu2.getByRole("button", { name: "Night mode" }).click();
    await menu2.locator('button[title="Español"]').click();
    await page.waitForFunction(() => document.documentElement.lang === "es");
    assert((await page.evaluate(() => document.documentElement.dataset.theme)) === "dark", "night theme did not apply");
    const es0 = await pick2.nth(0).innerText(),
      es1 = await pick2.nth(1).innerText();
    assert(es0.startsWith("estable v") && es1.startsWith("última v"), `Spanish version labels: ${es0} / ${es1}`);
    assert((await pick2.nth(1).getAttribute("aria-pressed")) === "true", "latest should stay selected in Spanish");
    await pick2.nth(0).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => u.pathname === "/" && u.search === "?fresh&debug" && u.hash === "#overview", { timeout: 20000 });
    assert((await page.evaluate(() => localStorage.getItem("sf.channel"))) === "stable", "stable choice not remembered");
    await context.close();
  }

  // 2) A player who chose latest and lands on the root is sent to /latest/ before booting.
  {
    const context = await browser.newContext({ viewport: { width: 1288, height: 900 } });
    await context.addInitScript(() => {
      try {
        localStorage.setItem("sf.channel", "latest");
      } catch {}
    });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${base}/?fresh&debug#team`);
    await page.waitForURL((u) => u.pathname === "/latest/", { timeout: 20000 });
    await page.locator("#save-menu").waitFor({ timeout: 20000 });
    assert(new URL(page.url()).search === "?fresh&debug" && new URL(page.url()).hash === "#team", "redirect lost query or hash");
    await context.close();
  }

  // 3) A save from a newer build is warned about and stays untouched; a copy opens as a new game.
  {
    const context = await browser.newContext({ viewport: { width: 1288, height: 900 } });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${base}/?fresh&debug#overview`);
    await page.locator("#save-menu").waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !!window.__sf);
    const raw = await page.evaluate(() => {
      const g = window.__sf.S();
      const future = { ...g, gameId: "future-game", day: (g.day ?? 0) + 50, app: "999.99.99" };
      const data = JSON.stringify(future);
      localStorage.setItem("stackforge.v2.autosave", data);
      localStorage.setItem(
        "stackforge.v2.meta",
        JSON.stringify({
          "stackforge.v2.autosave": {
            gameId: "future-game",
            day: future.day,
            name: future.company?.name ?? "Freelancer",
            at: 1700000000000,
            app: "999.99.99",
          },
        }),
      );
      localStorage.setItem("sf.lang", "en");
      sessionStorage.clear();
      return data;
    });
    const metaBefore = await page.evaluate(() => localStorage.getItem("stackforge.v2.meta"));
    await page.goto(`${base}/?debug#overview`);
    const dialog = page.locator(".modal[role=dialog][aria-labelledby=newer-save-title]");
    await dialog.waitFor({ timeout: 20000 });
    assert((await dialog.innerText()).includes("v999.99.99"), "newer-save prompt does not name the newer version");
    assert((await dialog.getByRole("button", { name: `Switch to latest (v${latest})` }).count()) === 1, "missing switch-to-latest action");
    assert((await page.evaluate(() => localStorage.getItem("stackforge.v2.autosave"))) === raw, "newer save bytes changed after boot");
    assert(
      (await page.evaluate(() => localStorage.getItem("stackforge.v2.meta"))) === metaBefore,
      "newer save metadata changed after boot",
    );
    await dialog.getByRole("button", { name: "Load a copy as a new game" }).click();
    await dialog.waitFor({ state: "detached", timeout: 20000 });
    const copyId = await page.evaluate(() => window.__sf.S().gameId);
    assert(copyId !== "future-game" && copyId.startsWith("future-game-copy-"), `copy id was ${copyId}`);
    await page.waitForTimeout(900);
    assert((await page.evaluate(() => localStorage.getItem("stackforge.v2.autosave"))) === raw, "newer save overwritten by autosave");
    assert(
      (await page.evaluate(() => localStorage.getItem("stackforge.v2.meta"))) === metaBefore,
      "newer save metadata overwritten by autosave",
    );
    // Reloading auto-loads the copy from the browser database without prompting again; the newer save stays untouched.
    await page.reload();
    await page.locator("#save-menu").waitFor({ timeout: 20000 });
    await page.waitForFunction(() => !!window.__sf);
    assert((await page.evaluate(() => window.__sf.S().gameId)) === copyId, "reload did not restore the copy of the newer save");
    assert((await page.locator(".modal[aria-labelledby=newer-save-title]").count()) === 0, "copy reload prompted again");
    assert((await page.evaluate(() => localStorage.getItem("stackforge.v2.autosave"))) === raw, "newer save overwritten on reload");
    await context.close();
  }
  assert(errors.length === 0, `page errors: ${errors.join(" | ")}`);
  console.log("version channels, root redirect and newer-save guard: OK");
  console.log("NO ERRORS");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
