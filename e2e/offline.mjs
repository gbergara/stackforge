// [#336] Offline/self-contained check for the single-file build: opening dist/index.html online or offline must
// request nothing outside file:/data:, load the bundled fonts, and stay error-free in EN/ES and day/night.
// Run after `npm run build`: node e2e/offline.mjs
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
const external = (url) => !/^(file:|data:|blob:|about:)/.test(url);
const fileUrl = "file://" + resolve("dist/index.html");

const html = readFileSync(resolve("dist/index.html"), "utf8");
assert(!/fonts\.googleapis|fonts\.gstatic/.test(html), "dist/index.html still references Google Fonts");
assert(!/<link[^>]+href=["']https?:/i.test(html), "dist/index.html still links an external stylesheet or asset");
assert(!/claude-artifacts-manifest|name="claude:search"/.test(html), "dist/index.html still ships stale Claude artifact metadata");
assert(/<meta\s+name="description"\s+content="[^"]*1996/.test(html), "dist/index.html description does not state the 1996 start year");

const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });

async function check(offline) {
  const context = await browser.newContext({ viewport: { width: 1288, height: 900 } });
  await context.setOffline(offline);
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text());
  });
  await page.goto(`${fileUrl}?fresh&debug#overview`);
  await page.waitForFunction(() => !!window.__sf, null, { timeout: 20000 });

  const fonts = await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('500 16px "Chakra Petch"'),
      document.fonts.load('600 16px "Chakra Petch"'),
      document.fonts.load('700 16px "Chakra Petch"'),
      document.fonts.load('400 16px "IBM Plex Sans"'),
      document.fonts.load('500 16px "IBM Plex Sans"'),
      document.fonts.load('600 16px "IBM Plex Sans"'),
      document.fonts.load('400 16px "JetBrains Mono"'),
      document.fonts.load('600 16px "JetBrains Mono"'),
    ]);
    await document.fonts.ready;
    const loaded = new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/['"]/g, "")));
    return {
      families: [...loaded],
      body: getComputedStyle(document.body).fontFamily,
      status: document.fonts.status,
    };
  });
  for (const fam of ["Chakra Petch", "IBM Plex Sans", "JetBrains Mono"]) {
    assert(fonts.families.includes(fam), `font ${fam} was not loaded (loaded: ${fonts.families.join(", ") || "none"})`);
  }
  assert(/IBM Plex Sans/.test(fonts.body), `body font stack does not name IBM Plex Sans: ${fonts.body}`);

  for (const theme of ["dark", "light"]) {
    for (const lang of ["en", "es"]) {
      await page.evaluate(
        ([t, l]) => {
          localStorage.setItem("sf.theme", t);
          document.documentElement.dataset.theme = t;
          window.__sf.lang(l);
        },
        [theme, lang],
      );
      for (const screen of ["overview", "team", "products", "finance"]) {
        await page.evaluate((sc) => {
          location.hash = "#" + sc;
        }, screen);
        await page.waitForTimeout(120);
      }
    }
  }

  const externalRequests = requests.filter(external);
  assert(externalRequests.length === 0, `external requests made: ${externalRequests.join(", ")}`);
  assert(errors.length === 0, `page errors: ${errors.join(" | ")}`);
  await context.close();
  console.log(`offline=${offline}: zero external requests, 3 font families loaded, EN/ES day/night clean`);
}

try {
  await check(false);
  await check(true);
  await browser.close();
  console.log("NO ERRORS");
} catch (e) {
  await browser.close();
  console.error(e);
  process.exit(1);
}
