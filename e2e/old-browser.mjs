// [#400] A browser that can't run the kernel says so, offers the saved game as a download and writes nothing.
// Run after `npm run build`: node e2e/old-browser.mjs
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
const url = "file://" + resolve("dist/index.html");
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole("button").first().waitFor();
  await page.goto(`${url}?debug#overview`);
  await page.waitForFunction(() => !!window.__sf);
  await page.evaluate(() => {
    __sf.days(3);
    __sf.save();
  });
  const saved = await page.evaluate(() => __sf.raw());
  assert(saved, "the game wasn't saved");

  const old = await context.newPage();
  await old.addInitScript(() => {
    WebAssembly.instantiate = () => Promise.reject(new Error("no SIMD"));
  });
  await old.goto(url);
  await old.getByRole("heading", { name: "Your browser is too old for Stackforge" }).waitFor();
  const [file] = await Promise.all([old.waitForEvent("download"), old.getByRole("button", { name: "Download your save" }).click()]);
  assert(/^stackforge-.*\.json$/.test(file.suggestedFilename()), `downloaded as ${file.suggestedFilename()}`);
  await old.close();
  const still = await context.newPage();
  await still.goto(`${url}?debug#overview`);
  await still.waitForFunction(() => !!window.__sf);
  assert((await still.evaluate(() => __sf.S().day)) >= 3, "the saved game changed");
  console.log("NO ERRORS");
} finally {
  await browser.close();
}
