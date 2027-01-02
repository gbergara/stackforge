// [#339] Single-file payload and cold-start budget for the built game. Run after `npm run build`:
//   node scripts/bundleBudget.mjs
// Also runs inside `npm run e2e` (and so CI, Release and Stability). When an intentional feature grows the bundle,
// raise the matching budget in the same commit and say why.
// Baseline 2026-12-27 after #345: 5,733,010 B raw / 2,095,636 B gzip (level 9); cold start median ~1.3 s at 4x CPU
// throttle (Apple M1, headless Chrome, dist/index.html via file://). The 5 s cold-start budget leaves room for slower
// CI runners while still catching parse/boot regressions. Largest JS contributors measured with Rollup: the inline
// engine worker no longer bundles the Spanish locale (#345); main chunk still carries es.json (1.30 MB) and docs.ts
// (269 kB) plus @xyflow/react 321 kB.
// Raised 2026-12-29 (6.0/2.2 MB → 7.2/2.85 MB) for the living office (refs #325): the PixiJS renderer and three WebP
// images rendered in Blender (the sprite atlas and the title screen by night and by day, 452 kB before base64).
// Measured 6,863,949 B raw / 2,702,358 B gzip, cold start median 1.6 s: the renderer only runs when an office is shown.
// Raised 2026-12-30 (7.2/2.85 MB → 9.9/4.8 MB) for the rules on the Dzygar kernel (refs #321): 7 MB of WebAssembly with
// its tables, zipped and in base64. A day of a 300-person company, copied to the screens, takes 7 ms instead of 13 in
// Chrome, and 6 instead of 16 in Safari.
// Shrunk 2026-01-02 (8.57/4.58 MB → 7.69/4.26 MB, refs #363), same budget:
// - build-time locale tables with hashed keys and no identity entries: -168 kB gzip;
// - the app ships only women's first names (faces); local agency names and the full name lists stay in the rules:
//   -96 kB gzip;
// - office/room WebP recompressed (office alpha_q 75; rooms q70): -52 kB gzip;
// profile before: packed wasm 3.21 MB raw / 2.42 MB gzip, es.json 1.50 MB / 0.51 MB, docs 290 kB / 115 kB, names
// 272 kB / 128 kB, office.webp 338 kB.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const BUDGET = {
  rawBytes: 9_900_000, // 9.90 MB
  gzipBytes: 4_800_000, // 4.80 MB
  coldStartMs: 5_000, // median at 4x CPU throttle, 3 runs (generous ceiling for shared CI runners)
};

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

const file = resolve("dist/index.html");
if (!existsSync(file)) {
  console.error("dist/index.html not found: run `npm run build` first");
  process.exit(2);
}
const bytes = readFileSync(file);
const gz = gzipSync(bytes, { level: 9 }).length;
const failures = [];
const mb = (n) => `${(n / 1_000_000).toFixed(2)} MB`;
const pct = (n, cap) => `${((n / cap) * 100).toFixed(1)}% of budget`;

console.log(
  `payload: ${bytes.length} B (${mb(bytes.length)}, ${pct(bytes.length, BUDGET.rawBytes)}) raw, ${gz} B (${mb(gz)}, ${pct(gz, BUDGET.gzipBytes)}) gzip`,
);
if (bytes.length > BUDGET.rawBytes) failures.push(`raw payload ${bytes.length} B exceeds budget ${BUDGET.rawBytes} B`);
if (gz > BUDGET.gzipBytes) failures.push(`gzip payload ${gz} B exceeds budget ${BUDGET.gzipBytes} B`);

const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
try {
  const url = "file://" + file + "?fresh&debug#overview";
  const samples = [];
  for (let run = 0; run < 3; run++) {
    const context = await browser.newContext({ viewport: { width: 1288, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(url);
    await page.waitForFunction(() => !!window.__sf && !!document.querySelector("#root")?.children.length, null, { timeout: 20000 });
    samples.push(Math.round(await page.evaluate(() => performance.now())));
    if (errors.length) failures.push(`cold-start run ${run + 1} page errors: ${errors.join(" | ")}`);
    await context.close();
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(`cold start (4x CPU throttle): median ${median} ms, runs [${samples.join(", ")}] ms (${pct(median, BUDGET.coldStartMs)})`);
  if (median > BUDGET.coldStartMs) failures.push(`cold start median ${median} ms exceeds budget ${BUDGET.coldStartMs} ms`);
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(failures.map((f) => "BUDGET: " + f).join("\n"));
  process.exit(1);
}
console.log("WITHIN BUDGET");
