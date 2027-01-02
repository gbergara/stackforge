// [#415] An all-hands on stage from its page to Monday morning, on the built game: in the kitchen with the keyboard, in
// Spanish to a full balcony right after job cuts, and on a phone with reduced motion. axe-core checks each step.
// OUT=dir keeps screenshots, SLOW=1 watches it at its own pace. Run after `npm run build`: node e2e/all-hands.mjs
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
  { name: "kitchen", medals: true, n: 9, asks: "open", answers: ["straight", "pick", "honest", "pick", "promise", "change"], tired: true },
  {
    name: "atrium-es",
    medals: true,
    lang: "es",
    n: 90,
    cuts: 12,
    asks: "open",
    answers: ["hide", "pick", "dodge", "pick", "promise", "dinner"],
  },
  {
    name: "phone",
    n: 20,
    asks: "paper",
    answers: ["straight", "honest", "honest", "work"],
    size: { width: 400, height: 800 },
    still: true,
  },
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
    await page.evaluate(({ lang, n, cuts, tired }) => {
      const sf = window.__sf;
      if (lang) sf.lang(lang);
      sf.act({ t: "register", name: "Testco", form: "sole" });
      sf.days(95);
      const s = sf.S(),
        me = s.people[0],
        first = ["Ana", "Marta", "Joan", "Leo", "Nora", "Pau", "Iris", "Hugo", "Clara", "Omar", "Vera", "Nil"];
      s.cash = 3_000_000;
      for (let i = 0; i < n; i++) {
        const p = { ...structuredClone(me), id: `t${i}`, name: `${first[i % 12]} ${"ABCDEFGH"[Math.floor(i / 12)]}.`, founder: false };
        Object.assign(p, { role: "backend", hired: s.day - 80, salary: 1800, morale: 62, fatigue: tired && i === 2 ? 90 : 20 });
        s.people.push(p);
        s.teams[0].members.push(p.id);
      }
      if (cuts) s.layoffs = [{ d: s.day - 20, n: cuts, of: n + cuts }];
      sf.days(0);
      location.hash = "#company?company=allhands";
    }, run);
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
    const meeting = () => page.evaluate(() => window.__sf.S().meeting);
    const open = page.getByRole("button", { name: run.lang ? "Celebrar la reunión general" : "Hold the all-hands", exact: true });
    await shot("page");
    await open.focus({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await check("plan");
    await shot("0-plan");
    await page.locator(`input[name=asks]`).nth(["open", "paper", "none"].indexOf(run.asks)).check();
    if (run.medals) await page.locator("input[name=medals]").nth(1).check();
    await page.locator(".live-go .primary").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__sf.S().meeting);
    // whether somebody brings up what you leave out was settled on the way in; this run wants to see it
    if (run.cuts)
      await page.evaluate(() => {
        window.__sf.S().meeting.caught = true;
      });
    await page.locator(".live-stage canvas").waitFor();
    await page.waitForTimeout(2200);
    await shot("1-lights");
    // another tab's width of focus: Tab never leaves the show
    for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
    assert(await page.evaluate(() => !!document.activeElement.closest(".overlay.onstage")), "the focus left the dialog");
    for (const [i, k] of run.answers.entries()) {
      for (let n = 0; n < 200 && !(await page.locator(".live-picks button").count()); n++) {
        if (n % 3 === 0) await shot(`${i + 2}-before-${String(n).padStart(3, "0")}`);
        if (!slow) await page.evaluate(() => document.querySelector(".live-next")?.click());
        await page.waitForTimeout(slow ? 900 : 250);
      }
      assert(await page.locator(".live-picks button").count(), `${run.name}: no choice ${i + 1}`);
      await check(`choice ${i + 1}`);
      await shot(`${i + 2}-choice`);
      const all = { straight: 1, spin: 2, hide: 3, pick: 1, honest: 1, promise: 2, dodge: 3, change: 1, dinner: 2, work: 3 };
      await page.keyboard.press(String(all[k]));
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
    const m = await meeting(),
      wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      said = m.marks.map((x) => x.k);
    assert(m.at === "done" && Number.isFinite(m.score), `${run.name}: the all-hands didn't end`);
    for (const k of run.answers.filter((x) => x !== "pick" && x !== "hide")) assert(said.includes(k), `${run.name}: ${k} isn't in ${said}`);
    assert(!run.cuts || said.includes("caught"), `${run.name}: nobody noticed`);
    assert(wide <= 0, `${run.name}: ${wide}px too wide`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const vows = await page.evaluate(() => (window.__sf.S().vows ?? []).length),
      listed = await page.getByText(run.lang ? "Cúmplela antes del" : "Keep it by").count();
    assert(vows === listed, `${run.name}: ${vows} promises, ${listed} on the page`);
    await shot("x-page");
    assert(!errors.length, errors.join("; "));
    console.log(`all-hands, ${run.name}: ${m.score} out of 100, morale ${m.lift}, ${vows} promises`);
    await page.close();
  }
  console.log("NO ERRORS");
} finally {
  await browser.close();
}
