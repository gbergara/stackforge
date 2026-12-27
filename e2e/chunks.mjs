// [#321] Browser check for the Stage 3 chunked-save prototype over real IndexedDB: revision CAS under concurrent
// writes, delta reuse, interrupted writes, streamed archive copy, and persistence across reload.
// Run after `npm run build`: node e2e/chunks.mjs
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
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const fileUrl = "file://" + resolve("dist/index.html");
const browser = await chromium.launch({ executablePath: chrome, args: ["--allow-file-access-from-files"] });
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const db = `stackforge-chunks-e2e-${Date.now()}`;
try {
  await page.goto(`${fileUrl}?fresh&debug#overview`);
  await page.waitForFunction(() => !!window.__sf?.chunks, null, { timeout: 30000 });
  const out = await page.evaluate(async (db) => {
    const c = window.__sf.chunks;
    const enc = new TextEncoder();
    const backend = await c.open(db);
    const snap = (day, chunks) => ({
      gameId: "g1",
      day,
      meta: { name: "ChunkCo", yr: 1996 },
      chunks: Object.fromEntries(Object.entries(chunks).map(([k, v]) => [k, enc.encode(v)])),
    });
    const first = await c.write(backend, snap(10, { role: "r0", salary: "s0", team: "t0" }));
    const read1 = await c.read(backend, "g1");
    const delta = await c.write(backend, snap(11, { role: "r0", salary: "s1-changed", team: "t0" }));
    const read2 = await c.read(backend, "g1");
    // Concurrent writers both see revision 2; IndexedDB CAS must accept exactly one revision 3.
    const [wa, wb] = await Promise.all([
      c.write(backend, snap(12, { role: "A", salary: "A2", team: "A3" })),
      c.write(backend, snap(13, { role: "B", salary: "B2", team: "B3" })),
    ]);
    const winner = wa.committed ? { tag: "A", value: "A2" } : { tag: "B", value: "B2" };
    const manifest3 = await backend.getManifest("g1");
    const read3 = await c.read(backend, "g1");
    const winnerManifest = (wa.committed ? wa : wb).manifest;
    // Interrupted write: fail after the first chunk; committed manifest stays revision 3.
    let puts = 0;
    const broken = {
      getManifest: backend.getManifest.bind(backend),
      getChunk: backend.getChunk.bind(backend),
      commitManifest: backend.commitManifest.bind(backend),
      putChunk: async (gameId, hash, bytes) => {
        if (++puts === 2) throw new Error("injected disk full");
        await backend.putChunk(gameId, hash, bytes);
      },
    };
    let interrupted = "";
    try {
      await c.write(broken, snap(14, { role: "X", salary: "X2", team: "X3" }));
    } catch (e) {
      interrupted = String(e.message ?? e);
    }
    const readAfterInterrupt = await c.read(backend, "g1");
    // Streamed archive to a second game/database.
    const frames = [];
    for await (const f of c.export(backend, "g1")) frames.push(f);
    const backend2 = await c.open(db + "-copy");
    async function* stream() {
      for (const f of frames) yield f;
    }
    const imported = await c.import(stream(), backend2, { gameId: "copy" });
    const copy = await c.read(backend2, "copy");
    let overwrite = "";
    try {
      await c.import(stream(), backend2, { gameId: "copy" });
    } catch (e) {
      overwrite = String(e.message ?? e);
    }
    // Separate game in the same backend stays isolated.
    const other = await c.write(backend, { ...snap(99, { role: "O", salary: "O2", team: "O3" }), gameId: "g2" });
    const readG2 = await c.read(backend, "g2");
    const dec = new TextDecoder();
    const result = {
      first: { committed: first.committed, written: first.written, reused: first.reused },
      read1: { day: read1.snapshot.day, salary: dec.decode(read1.snapshot.chunks.salary) },
      delta: { committed: delta.committed, written: delta.written, reused: delta.reused },
      read2: { day: read2.snapshot.day, salary: dec.decode(read2.snapshot.chunks.salary) },
      concurrent: { a: wa.committed, b: wb.committed, revision: manifest3.revision },
      winner: { tag: winner.tag, value: read3.snapshot.chunks.salary ? dec.decode(read3.snapshot.chunks.salary) : "" },
      winnerMatches: manifest3.checksum === winnerManifest.checksum,
      interrupted,
      afterInterrupt: {
        revision: (await backend.getManifest("g1")).revision,
        salary: dec.decode(readAfterInterrupt.snapshot.chunks.salary),
      },
      archive: {
        frames: frames.length,
        importedRevision: imported.revision,
        day: copy.snapshot.day,
        salary: dec.decode(copy.snapshot.chunks.salary),
        overwrite,
      },
      otherGame: { committed: other.committed, salary: dec.decode(readG2.snapshot.chunks.salary) },
    };
    backend.close();
    backend2.close();
    return result;
  }, db);
  assert(out.first.committed && out.first.written === 3 && out.first.reused === 0, `first save: ${JSON.stringify(out.first)}`);
  assert(out.read1.day === 10 && out.read1.salary === "s0", `read1: ${JSON.stringify(out.read1)}`);
  assert(out.delta.committed && out.delta.written === 1 && out.delta.reused === 2, `delta save: ${JSON.stringify(out.delta)}`);
  assert(out.read2.day === 11 && out.read2.salary === "s1-changed", `read2: ${JSON.stringify(out.read2)}`);
  assert(out.concurrent.a !== out.concurrent.b && out.concurrent.revision === 3, `concurrent CAS: ${JSON.stringify(out.concurrent)}`);
  assert(out.winnerMatches && out.winner.value === out.winner.tag + "2", `winner manifest mismatch: ${JSON.stringify(out.winner)}`);
  assert(/injected disk full/.test(out.interrupted), `interrupted write did not throw: ${out.interrupted}`);
  assert(out.afterInterrupt.revision === 3 && out.afterInterrupt.salary === out.winner.value, `interrupted write changed manifest`);
  assert(
    out.archive.frames === 4 && out.archive.importedRevision === 1 && out.archive.day === 13 - (out.winner.tag === "A" ? 1 : 0),
    `archive copy: ${JSON.stringify(out.archive)}`,
  );
  assert(out.archive.salary === out.winner.value && /already has a save/.test(out.archive.overwrite), `archive overwrite/contents`);
  assert(out.otherGame.committed && out.otherGame.salary === "O2", `game isolation`);
  // Reload the page in the same browser context: IndexedDB persists with revision 3.
  await page.reload();
  await page.waitForFunction(() => !!window.__sf?.chunks, null, { timeout: 30000 });
  const reloaded = await page.evaluate(async (db) => {
    const backend = await window.__sf.chunks.open(db);
    const r = await window.__sf.chunks.read(backend, "g1");
    const m = await backend.getManifest("g1");
    backend.close();
    return { day: r.snapshot.day, revision: m.revision, salary: new TextDecoder().decode(r.snapshot.chunks.salary) };
  }, db);
  assert(
    reloaded.revision === 3 && reloaded.day === 13 - (out.winner.tag === "A" ? 1 : 0) && reloaded.salary === out.winner.value,
    `reload: ${JSON.stringify(reloaded)}`,
  );
  assert(!errors.length, `page errors: ${errors.join(" | ")}`);
  console.log("IndexedDB chunk backend: delta, CAS, interrupted write, archive copy, isolation and reload: OK");
  await browser.close();
  console.log("NO ERRORS");
} catch (e) {
  await browser.close();
  console.error(e);
  process.exit(1);
}
