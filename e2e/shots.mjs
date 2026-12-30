// Screenshots of a bot-played game: loads each state from a states.js file (made by scripts/monkey.ts with DUMP=…)
// into the built game (dist/index.html) and photographs every screen and tab of the last one: Spanish in the night
// theme, English in the day theme.
// Usage: node e2e/shots.mjs [states.js] [out dir]   (defaults: e2e/states.js, shots/)
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const statesFile = resolve(process.argv[2] ?? "e2e/states.js"),
  out = resolve(process.argv[3] ?? "shots");
const src = readFileSync(statesFile, "utf8");
const STATES = JSON.parse(src.slice(src.indexOf("["), src.lastIndexOf("]") + 1));
const SCREENS = [
  "overview",
  "mail",
  "work",
  "products",
  "research",
  "team",
  "company",
  "finance",
  "world",
  "life",
  "career",
  "countries",
  "industries",
  "engine",
];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const wait = (ms) => page.waitForTimeout(ms);
const errors = [],
  skipped = [];
page.on("pageerror", (e) => errors.push(e.message));
const safe = (t) =>
  t
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
let n = 0;
// the last state is the end of the longest game; the first is a fresh game (pre-company screens)
// the end of the last game played; each language in one theme (Spanish dark, English light) keeps it small
const pickStates = [STATES[STATES.length - 1]];
for (const [si, json] of pickStates.entries()) {
  for (const [lang, theme] of [
    ["es", "dark"],
    ["en", "light"],
  ]) {
    await page.goto(`file://${resolve("dist/index.html")}?fresh&debug#overview`);
    await page.evaluate(
      ([l, t]) => {
        localStorage.setItem("sf.lang", l);
        localStorage.setItem("sf.theme", t);
      },
      [lang, theme],
    );
    await page.goto(`file://${resolve("dist/index.html")}?debug#overview`);
    await wait(300);
    await page.evaluate((j) => window.__sf.load(j), json);
    // time stands still while the pictures are taken, so every screen shows the same day
    await page.evaluate(() => window.__sf.act({ t: "speed", v: 0 }));
    await wait(300);
    for (const sc of SCREENS) {
      await page.evaluate((h) => {
        location.hash = h;
      }, `#${sc}`);
      await wait(150);
      const tag = `${si === 0 ? "end" : si}-${lang}-${theme}-${sc}`;
      await page.keyboard.press("Escape");
      await page.screenshot({ path: `${out}/${tag}.jpg`, type: "jpeg", quality: 70 });
      n++;
      const tabs = await page.locator('[role="tab"]').count();
      for (let i = 1; i < tabs; i++) {
        const tab = page.locator('[role="tab"]').nth(i);
        if (!(await tab.count())) break;
        const label = safe((await tab.textContent()) ?? String(i));
        // a pop-up (an event, a meeting) can cover the tabs: close it, and skip a tab that still can't be clicked
        await page.keyboard.press("Escape");
        try {
          await tab.click({ timeout: 3000 });
        } catch {
          skipped.push(`${tag} tab ${i} (${label})`);
          continue;
        }
        await wait(80);
        await page.screenshot({ path: `${out}/${tag}-${String(i).padStart(2, "0")}-${label}.jpg`, type: "jpeg", quality: 70 });
        n++;
      }
    }
  }
}
await browser.close();
console.log(`${n} screenshots in ${out}${errors.length ? `; page errors: ${errors.slice(0, 3).join(" | ")}` : ""}`);
// a tab that couldn't be opened (a dialog in the way) is a failure, not a quiet gap in the pictures
if (skipped.length) {
  console.log(`SKIPPED ${skipped.length} tabs:\n${skipped.join("\n")}`);
  process.exitCode = 1;
}
