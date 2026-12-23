// Opens an e2e page (default e2e/sweep.html; or e.g. `node e2e/sweep.mjs a11y.html`) in headless Chrome and fails unless it reports NO ERRORS.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
const url = "file://" + resolve("e2e", process.argv[2] ?? "sweep.html") + (process.argv[3] ?? "");
// Chrome sometimes exits non-zero after it has written the page; use what it wrote (the page itself must still say NO ERRORS)
let dom;
try {
  dom = execFileSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--allow-file-access-from-files",
      "--virtual-time-budget=240000",
      "--dump-dom",
      url,
    ],
    { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", maxBuffer: 64 << 20, timeout: 15 * 60e3 },
  );
} catch (e) {
  dom = String(e.stdout ?? "");
  if (!/<pre id="out">/.test(dom)) throw e;
  console.error("note: Chrome exited with " + (e.status ?? e.signal) + " after writing the page");
}
const out = (dom.match(/<pre id="out">([\s\S]*?)<\/pre>/)?.[1] ?? "no output")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&amp;/g, "&");
console.log(out);
process.exit(/NO ERRORS/.test(out) ? 0 : 1);
