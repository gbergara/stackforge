// Opens an e2e page (default e2e/sweep.html; or e.g. `node e2e/sweep.mjs a11y.html`) in headless Chrome and fails unless it reports NO ERRORS.
import { existsSync } from "node:fs";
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
// on a real clock: a simulated one (`--virtual-time-budget`) can run out while the rules start in the background
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on("pageerror", (e) => console.error("page error: " + e.message));
  await page.goto("file://" + resolve("e2e", process.argv[2] ?? "sweep.html") + (process.argv[3] ?? ""));
  // a page writes what it found once, at the end
  const done = () => {
    const text = document.getElementById("out").textContent;
    return !text.startsWith("running") && text;
  };
  const out = await (await page.waitForFunction(done, null, { timeout: 15 * 60e3 })).jsonValue();
  console.log(out);
  process.exitCode = /NO ERRORS/.test(out) ? 0 : 1;
} finally {
  await browser.close();
}
