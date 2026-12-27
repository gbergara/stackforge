// [#321] Browser and WebKit/Safari baseline on the public fixtures: tick times, month/quarter-end spikes,
// save latency, main-thread long tasks, input-to-paint and JS heap, on the real single-file build.
// Usage: npm run build && npx vite-node scripts/perfBrowser.ts [sizes=300,1000] [days=90] [browsers=chromium,webkit] [mode=sync|worker]
// `mode=worker` (or SF_ENGINE=worker) drives the real worker mode via localStorage sf.engine=worker and measures main-thread
// responsiveness while the worker advances days.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium, webkit } from "playwright";
import { fixture } from "./perfFixture";
import { serialize } from "../src/engine";

const sizes = (process.argv[2] ?? "300,1000").split(",").map(Number);
const days = Number(process.argv[3] ?? 90);
const wanted = (process.argv[4] ?? "chromium,webkit").split(",");
const mode = (process.argv[5] ?? process.env.SF_ENGINE ?? "sync") as "sync" | "worker";
if (mode !== "sync" && mode !== "worker") {
  console.error("mode must be sync or worker");
  process.exit(2);
}
const file = resolve("dist/index.html");
if (!existsSync(file)) {
  console.error("dist/index.html not found: run npm run build first");
  process.exit(2);
}
const htmlBytes = readFileSync(file);
const bundle = { rawBytes: htmlBytes.length, gzipBytes: gzipSync(htmlBytes, { level: 9 }).length };
const url = "file://" + file + "?fresh&debug#overview";

const pct = (a: number[], p: number) => {
  if (!a.length) return null;
  const b = [...a].sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.ceil((p / 100) * b.length) - 1)];
};
const round = (n: number | null) => (n == null ? null : +n.toFixed(2));
const stats = (a: number[]) => ({
  n: a.length,
  mean: round(a.length ? a.reduce((x, y) => x + y, 0) / a.length : null),
  p95: round(pct(a, 95)),
  max: round(a.length ? Math.max(...a) : null),
});
type SfDebug = {
  load: (s: string) => void;
  act: (a: object) => string;
  days: (n: number) => void;
  S: () => { day: number; start: string };
  save: () => boolean;
  mode: () => string;
  loadWorker: (json: string) => Promise<boolean>;
  workerTick: () => Promise<void>;
  workerCommand: (a: object) => Promise<string>;
  workerSnapshot: (reason?: string) => Promise<boolean>;
};
const installProbes = () => {
  const w = window as unknown as {
    __sf: SfDebug;
    __long: number[];
    __ip: number[];
    __tick: number[];
    __loopDone: Promise<void> | null;
    __loopResult: Record<string, unknown> | null;
  };
  w.__long = [];
  w.__ip = [];
  w.__tick = [];
  w.__loopDone = null;
  w.__loopResult = null;
  try {
    const longObs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(e.duration);
    });
    longObs.observe({ entryTypes: ["longtask"] });
    (w as unknown as { __longObs?: PerformanceObserver }).__longObs = longObs;
  } catch {}
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target as Element | null;
      if (!el?.closest('[aria-label="Game speed"] button, [aria-label="Time speed"] button')) return;
      const t0 = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => w.__ip.push(performance.now() - t0)));
    },
    true,
  );
};

const browserTypes = { chromium, webkit } as const;
console.log(JSON.stringify({ days, fixtureVersion: 1, bundle, mode }));
for (const name of wanted) {
  const type = browserTypes[name as keyof typeof browserTypes];
  if (!type) continue;
  let browser;
  try {
    browser = await type.launch();
  } catch (e) {
    console.log(JSON.stringify({ browser: name, unavailable: String((e as Error)?.message ?? e).split("\n")[0] }));
    continue;
  }
  try {
    for (const people of sizes) {
      const s = fixture(people);
      const state = serialize(s);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      if (mode === "worker")
        await page.addInitScript(() => {
          try {
            localStorage.setItem("sf.engine", "worker");
          } catch {}
        });
      await page.goto(url);
      await page.waitForFunction(() => !!(window as unknown as { __sf?: unknown }).__sf, null, { timeout: 30000 });
      await page.evaluate(installProbes);
      let out: Record<string, unknown>;
      let ip: number[] = [];
      if (mode === "sync") {
        const syncOut = await page.evaluate(
          async ({ json, days }) => {
            const w = window as unknown as { __sf: SfDebug };
            const sf = w.__sf;
            const t0 = performance.now();
            sf.load(json);
            const loadMs = performance.now() - t0;
            sf.act({ t: "speed", v: 0 });
            await new Promise((r) => setTimeout(r, 350));
            const all: number[] = [],
              normal: number[] = [],
              monthEnd: number[] = [],
              quarterEnd: number[] = [];
            const q = (d: Date) => Math.floor(d.getMonth() / 3);
            let prev = new Date(sf.S().start);
            for (let d = 0; d < days; d++) {
              const t = performance.now();
              sf.days(1);
              const ms = performance.now() - t;
              all.push(ms);
              const cur = new Date(new Date(sf.S().start).getTime() + sf.S().day * 864e5);
              const closedQuarter = q(cur) !== q(prev),
                closedMonth = cur.getMonth() !== prev.getMonth();
              if (closedQuarter) quarterEnd.push(ms);
              else if (closedMonth) monthEnd.push(ms);
              else normal.push(ms);
              prev = cur;
              await new Promise((r) => requestAnimationFrame(r));
            }
            const saveStart = performance.now();
            const saved = sf.save();
            const saveMs = performance.now() - saveStart;
            const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
            (w as unknown as { __longObs?: PerformanceObserver }).__longObs?.disconnect();
            return {
              loadMs: +loadMs.toFixed(2),
              tick: { all, normal, monthEnd, quarterEnd },
              saveMs: +saveMs.toFixed(2),
              saved,
              heapBytes: heap,
            };
          },
          { json: state, days },
        );
        const speedButtons = page.locator('[aria-label="Game speed"] button');
        const count = await speedButtons.count();
        if (count) {
          for (let i = 0; i < 12; i++) {
            await speedButtons.nth(1 + (i % 3)).click({ noWaitAfter: true });
            await page.waitForTimeout(40);
          }
          await page.waitForTimeout(120);
        }
        const probes = await page.evaluate(() => {
          const w = window as unknown as { __long?: number[]; __ip?: number[] };
          return { longTasks: w.__long ?? [], ip: w.__ip ?? [] };
        });
        out = { ...syncOut, longTasks: probes.longTasks };
        ip = probes.ip;
      } else {
        const started = await page.evaluate(
          async ({ json, days, start, startDay }) => {
            const w = window as unknown as {
              __sf: SfDebug;
              __tick: number[];
              __loopDone: Promise<void> | null;
              __loopResult: Record<string, unknown> | null;
            };
            const sf = w.__sf;
            await new Promise<void>((resolve, reject) => {
              const deadline = performance.now() + 20000;
              const poll = () => {
                if (sf.mode() === "worker" && document.querySelector(".worker-pilot .ktile b")) resolve();
                else if (performance.now() > deadline) reject(new Error("worker mode did not start"));
                else setTimeout(poll, 25);
              };
              poll();
            });
            const t0 = performance.now();
            const loaded = await sf.loadWorker(json);
            const loadMs = performance.now() - t0;
            await sf.workerCommand({ t: "speed", v: 0 });
            await new Promise((r) => setTimeout(r, 350));
            const all: number[] = [],
              normal: number[] = [],
              monthEnd: number[] = [],
              quarterEnd: number[] = [];
            const q = (d: Date) => Math.floor(d.getMonth() / 3);
            const base = new Date(start).getTime();
            let prev = new Date(base + startDay * 864e5);
            w.__loopDone = (async () => {
              for (let d = 0; d < days; d++) {
                const t = performance.now();
                await sf.workerTick();
                const ms = performance.now() - t;
                w.__tick.push(ms);
                all.push(ms);
                const cur = new Date(base + (startDay + d + 1) * 864e5);
                const closedQuarter = q(cur) !== q(prev),
                  closedMonth = cur.getMonth() !== prev.getMonth();
                if (closedQuarter) quarterEnd.push(ms);
                else if (closedMonth) monthEnd.push(ms);
                else normal.push(ms);
                prev = cur;
                await new Promise((r) => requestAnimationFrame(r));
              }
              const saveStart = performance.now();
              const saved = await sf.workerSnapshot("manual");
              const saveMs = performance.now() - saveStart;
              const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
              (w as unknown as { __longObs?: PerformanceObserver }).__longObs?.disconnect();
              w.__loopResult = {
                loadMs: +loadMs.toFixed(2),
                loaded,
                tick: { all, normal, monthEnd, quarterEnd },
                saveMs: +saveMs.toFixed(2),
                saved,
                heapBytes: heap,
              };
            })();
            return { started: true };
          },
          { json: state, days, start: s.start, startDay: s.day },
        );
        void started;
        const speedButtons = page.locator('[aria-label="Time speed"] button');
        for (let i = 0; i < 12; i++) {
          await speedButtons.nth(1 + (i % 3)).click({ noWaitAfter: true });
          await page.waitForTimeout(40);
        }
        await page.waitForTimeout(120);
        const probes = await page.evaluate(async () => {
          const w = window as unknown as {
            __loopDone: Promise<void> | null;
            __loopResult: Record<string, unknown> | null;
            __long?: number[];
            __ip?: number[];
            __tick?: number[];
          };
          await w.__loopDone;
          return {
            result: w.__loopResult,
            longTasks: w.__long ?? [],
            ip: w.__ip ?? [],
            tick: w.__tick ?? [],
          };
        });
        const res = probes.result as {
          loadMs: number;
          loaded: boolean;
          tick: { all: number[]; normal: number[]; monthEnd: number[]; quarterEnd: number[] };
          saveMs: number;
          saved: boolean;
          heapBytes: number | null;
        };
        out = { ...res, tick: { ...res.tick, all: probes.tick }, longTasks: probes.longTasks };
        ip = probes.ip;
      }
      const r = out as {
        loadMs: number;
        tick: { all: number[]; normal: number[]; monthEnd: number[]; quarterEnd: number[] };
        saveMs: number;
        saved: boolean;
        heapBytes: number | null;
        longTasks: number[];
      };
      const result = {
        browser: name,
        mode,
        people,
        stateKB: Math.round(state.length / 1024),
        loadMs: r.loadMs,
        tickAll: stats(r.tick.all),
        tickNormal: stats(r.tick.normal),
        monthEnd: stats(r.tick.monthEnd),
        quarterEnd: stats(r.tick.quarterEnd),
        saveMs: r.saveMs,
        saved: r.saved,
        heapMB: r.heapBytes == null ? null : +(r.heapBytes / 1e6).toFixed(1),
        longestMainTaskMs: round(r.longTasks.length ? Math.max(...r.longTasks) : null),
        longTasksOver50: r.longTasks.length,
        inputToPaint: stats(ip),
        errors,
      };
      console.log(JSON.stringify(result));
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
