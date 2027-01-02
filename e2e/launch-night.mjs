// [#414] A launch night from the product's page to the results, on the built game: with the keyboard, in Spanish, on a
// phone, with reduced motion, and through a crash. axe-core checks each step. OUT=dir keeps screenshots.
// Run after `npm run build`: node e2e/launch-night.mjs
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const chrome = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].find((c) => c && existsSync(c)),
  out = process.env.OUT,
  slow = !!process.env.SLOW;
if (!chrome) {
  console.error("Chrome not found: set CHROME=/path/to/chrome");
  process.exit(2);
}
if (out) mkdirSync(out, { recursive: true });
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const RUNS = [
  { name: "keyboard", works: true, picks: ["1", "1"], venue: 2, rep: 80 },
  { name: "crash-es", lang: "es", works: false, picks: ["3", "1", "2"], venue: 1, year: 2008 },
  { name: "phone", works: true, picks: ["2", "2"], venue: 0, size: { width: 400, height: 800 }, still: true },
];
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
try {
  for (const run of RUNS) {
    const page = await browser.newPage({
        viewport: run.size ?? { width: 1288, height: 800 },
        reducedMotion: run.still ? "reduce" : "no-preference",
      }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`file://${resolve("dist/index.html")}?fresh&debug#overview`);
    await page.waitForFunction(() => window.__sf?.rules());
    await page.evaluate(
      ({ lang, rep, year }) => {
        const sf = window.__sf;
        if (lang) sf.lang(lang);
        sf.act({ t: "register", name: "Testco", form: "sole" });
        sf.days(60);
        const s = sf.S();
        s.cash = 3_000_000;
        sf.act({ t: "buyGear", who: s.people[0].id, id: "sat110" });
        if (year) s.day += Math.round((year - 1996) * 365.25);
        s.rep = rep ?? 45;
        const stack = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
        sf.act({
          t: "newProduct",
          name: "Ledgerly",
          cat: "saas",
          model: "sub",
          stack,
          features: ["Invoicing", "Reports"],
          team: s.teams[0].id,
        });
        const p = sf.S().products[0];
        for (const f of p.features) if (f.origin === "mvp") f.status = "done";
        Object.assign(p, { tasks: null, stage: "beta", users: 400, betaDay: s.day - 40 });
        sf.days(1);
        location.hash = "#products";
      },
      { lang: run.lang, rep: run.rep, year: run.year },
    );
    await page.addScriptTag({ path: resolve("node_modules/axe-core/axe.min.js") });
    const shot = async (n) => out && page.screenshot({ path: `${out}/${run.name}-${n}.png` });
    const check = async (where) => {
      if (slow) return;
      await page.waitForTimeout(700); // a fade-in caught halfway has the wrong contrast
      const bad = await page.evaluate(async () => {
        const r = await window.axe.run(".overlay.onstage", {
          runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"],
        });
        return r.violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)} ${v.nodes[0].failureSummary}`);
      });
      assert(!bad.length, `${run.name}, ${where}: ${bad.join("\n")}`);
    };
    const night = () => page.evaluate(() => window.__sf.S().products[0].night);
    const open = page.getByRole("button", { name: run.lang ? "Noche de lanzamiento…" : "Launch night…" });
    await shot("product");
    await open.focus({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await check("plan");
    await shot("0-plan");
    await page.locator("input[name=venue]").nth(run.venue).check();
    await page.locator("input[name=demo]").first().check();
    await page.locator(".live-go .primary").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sf.S().products[0].night);
    // how the demo goes was settled on the way to the stage; these runs want to see both ways
    await page.evaluate((works) => Object.assign(window.__sf.S().products[0].night, { works, again: true }), run.works);
    await page.locator(".live-stage canvas").waitFor();
    await page.waitForTimeout(2200);
    await shot("1-lights");
    // another tab's width of focus: Tab never leaves the show
    for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
    assert(await page.evaluate(() => !!document.activeElement.closest(".overlay.onstage")), "the focus left the dialog");
    for (const [i, k] of run.picks.entries()) {
      for (let n = 0; n < 200 && !(await page.locator(".live-picks button").count()); n++) {
        if (n % 3 === 0) await shot(`${i + 2}-before-${String(n).padStart(3, "0")}`);
        if (!slow) await page.evaluate(() => document.querySelector(".live-next")?.click());
        await page.waitForTimeout(slow ? 900 : 250);
      }
      assert(await page.locator(".live-picks button").count(), `${run.name}: no choice ${i + 1}`);
      await check(`choice ${i + 1}`);
      await shot(`${i + 2}-choice`);
      await page.keyboard.press(k);
      await page.locator(".live-picks button").first().waitFor({ state: "detached" });
    }
    for (let n = 0; n < 200 && !(await page.locator(".live-sheet").count()); n++) {
      if (n % 3 === 0) await shot(`8-end-${String(n).padStart(3, "0")}`);
      if (!slow) await page.evaluate(() => document.querySelector(".live-next")?.click());
      await page.waitForTimeout(slow ? 900 : 250);
    }
    await page.locator(".live-sheet").waitFor();
    await check("results");
    await shot("9-results");
    const n = await night(),
      wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(n.at === "done" && n.signups > 0, `${run.name}: the night didn't end`);
    assert(!!n.crash === !run.works, `${run.name}: the demo went the other way`);
    assert(wide <= 0, `${run.name}: ${wide}px too wide`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert(await page.evaluate(() => window.__sf.S().products[0].stage === "live"), "not live");
    assert(!errors.length, errors.join("; "));
    console.log(`launch night, ${run.name}: ${n.score} out of 100, ${n.signups} signed up`);
    await page.close();
  }
  console.log("NO ERRORS");
} finally {
  await browser.close();
}
