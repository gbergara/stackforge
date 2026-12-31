// [#400] If the rules stop, the screens wait for them to start again and come back, with the game as it was.
// Run after `npm run build`: node e2e/restart.mjs
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const chrome = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
].find((c) => c && existsSync(c));
if (!chrome) {
  console.error("Chrome not found: set CHROME=/path/to/chrome");
  process.exit(2);
}
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
try {
  const page = await browser.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`file://${resolve("dist/index.html")}?fresh&debug#overview`);
  await page.waitForFunction(() => window.__sf?.rules());
  await page.evaluate(() => {
    window.__sf.act({ t: "register", name: "Restart", form: "sole" });
    window.__sf.days(60);
  });
  // stopped, and at once on a screen that asks the rules something new
  const { day, stopped } = await page.evaluate(() => {
    window.__sf.act({ t: "unheardOf" });
    location.hash = "#finance?finance=eq";
    return { day: window.__sf.S().day, stopped: !window.__sf.rules() };
  });
  assert(stopped, "the rules didn't stop");
  await page.waitForFunction(() => window.__sf.rules());
  await page.getByText("Next round: Angel round").waitFor({ timeout: 10_000 });
  const after = await page.evaluate(() => {
    window.__sf.days(1);
    return window.__sf.S().day;
  });
  assert(after === day + 1, `day ${after} after day ${day}`);
  assert(!errors.length, errors.join("; "));
  console.log("restart: the screens came back, and the game goes on\nNO ERRORS");
} finally {
  await browser.close();
}
