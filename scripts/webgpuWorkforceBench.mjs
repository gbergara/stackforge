// [#321] WebGPU challenger benchmark for the same active-row salary + grouped team scan.
// Usage: node scripts/webgpuWorkforceBench.mjs [rows list] [groups]
// Needs a WebGPU browser on a secure context (served over localhost). Uses installed Chrome by default.
import http from "node:http";
import { existsSync } from "node:fs";
import { chromium } from "playwright";

const sizes = (process.argv[2] ?? "1000000,5000000,20000000").split(",").map(Number);
const groups = Number(process.argv[3] ?? 5000);
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(chrome)) throw new Error("Chrome with WebGPU not found; set CHROME");
const html = `<!doctype html><meta charset="utf-8"><body><script type="module">
const sizes=${JSON.stringify(sizes)}, groups=${groups};
const wgslSalary=\`
struct Params { len: u32, wg: u32 };
@group(0) @binding(0) var<storage, read> data: array<u32>;
@group(0) @binding(1) var<storage, read_write> partials: array<u32>;
@group(0) @binding(2) var<uniform> p: Params;
var<workgroup> sc: array<u32, 256>;
var<workgroup> ss: array<u32, 256>;
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid3: vec3<u32>) {
  let lid = lid3.x;
  var c = 0u; var s = 0u;
  var i = wid.x * 256u + lid;
  let stride = p.wg * 256u;
  loop {
    if (i >= p.len) { break; }
    let w = data[2u * i];
    if ((w & 0x80000000u) == 0u) { c = c + 1u; s = s + (w & 0x7fffffffu); }
    i = i + stride;
  }
  sc[lid] = c; ss[lid] = s;
  workgroupBarrier();
  var off = 128u;
  loop {
    if (off == 0u) { break; }
    if (lid < off) { sc[lid] = sc[lid] + sc[lid + off]; ss[lid] = ss[lid] + ss[lid + off]; }
    workgroupBarrier();
    off = off >> 1u;
  }
  if (lid == 0u) { partials[wid.x * 2u] = sc[0]; partials[wid.x * 2u + 1u] = ss[0]; }
}\`;
const wgslGroup=\`
struct Params { len: u32, wg: u32 };
@group(0) @binding(0) var<storage, read> data: array<u32>;
@group(0) @binding(1) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> p: Params;
@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid3: vec3<u32>) {
  var i = wid.x * 256u + lid3.x;
  let stride = p.wg * 256u;
  loop {
    if (i >= p.len) { break; }
    let w = data[2u * i];
    if ((w & 0x80000000u) == 0u) {
      let g = data[2u * i + 1u];
      atomicAdd(&counts[g], 1u);
      atomicAdd(&sums[g], w & 0x7fffffffu);
    }
    i = i + stride;
  }
}\`;
async function run(n) {
  if (!navigator.gpu) throw new Error("navigator.gpu unavailable");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  const tGen = performance.now();
  const data = new Uint32Array(n * 2);
  const expCount = new Int32Array(groups), expSal = new Float64Array(groups);
  let expN = 0, expSum = 0;
  for (let i = 0; i < n; i++) {
    const active = i % 100 !== 0; // 1% holes, same benchmark pattern
    const salary = 1500 + ((Math.imul(i + 1, 2654435761) >>> 0) % 6000);
    const team = i % groups;
    data[2 * i] = salary | (active ? 0 : 0x80000000);
    data[2 * i + 1] = team;
    if (active) { expN++; expSum += salary; expCount[team]++; expSal[team] += salary; }
  }
  const genMs = performance.now() - tGen;
  const tUp = performance.now();
  const input = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(input, 0, data);
  const wg = Math.min(2048, Math.max(1, Math.ceil(n / 256)));
  const paramsData = new Uint32Array([n, wg]);
  const params = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(params, 0, paramsData);
  const partBytes = wg * 8;
  const partials = device.createBuffer({ size: partBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readP = device.createBuffer({ size: partBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const cntBytes = groups * 4, salBytes = groups * 4;
  const counts = device.createBuffer({ size: cntBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const sums = device.createBuffer({ size: salBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const readC = device.createBuffer({ size: cntBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const readS = device.createBuffer({ size: salBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const modS = device.createShaderModule({ code: wgslSalary });
  const modG = device.createShaderModule({ code: wgslGroup });
  const pipeS = await device.createComputePipelineAsync({ layout: "auto", compute: { module: modS, entryPoint: "main" } });
  const pipeG = await device.createComputePipelineAsync({ layout: "auto", compute: { module: modG, entryPoint: "main" } });
  const bindS = device.createBindGroup({ layout: pipeS.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: partials } }, { binding: 2, resource: { buffer: params } } ] });
  const bindG = device.createBindGroup({ layout: pipeG.getBindGroupLayout(0), entries: [
    { binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: counts } },
    { binding: 2, resource: { buffer: sums } }, { binding: 3, resource: { buffer: params } } ] });
  const upMs = performance.now() - tUp;
  async function salaryOnce() {
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeS); pass.setBindGroup(0, bindS); pass.dispatchWorkgroups(wg); pass.end();
    enc.copyBufferToBuffer(partials, 0, readP, 0, partBytes);
    device.queue.submit([enc.finish()]);
    await readP.mapAsync(GPUMapMode.READ);
    const u = new Uint32Array(readP.getMappedRange().slice(0));
    readP.unmap();
    let c = 0, s = 0; for (let i = 0; i < wg; i++) { c += u[2 * i]; s += u[2 * i + 1]; }
    return [c, s];
  }
  async function groupOnce() {
    const enc = device.createCommandEncoder();
    enc.clearBuffer(counts); enc.clearBuffer(sums);
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeG); pass.setBindGroup(0, bindG); pass.dispatchWorkgroups(wg); pass.end();
    enc.copyBufferToBuffer(counts, 0, readC, 0, cntBytes);
    enc.copyBufferToBuffer(sums, 0, readS, 0, salBytes);
    device.queue.submit([enc.finish()]);
    await readC.mapAsync(GPUMapMode.READ); await readS.mapAsync(GPUMapMode.READ);
    const c = new Uint32Array(readC.getMappedRange().slice(0));
    const s = new Uint32Array(readS.getMappedRange().slice(0));
    readC.unmap(); readS.unmap();
    return [c, s];
  }
  let sr = await salaryOnce(), gr = await groupOnce();
  let ok = sr[0] === expN && sr[1] === expSum;
  for (let g = 0; g < groups; g++) if (gr[0][g] !== expCount[g] || gr[1][g] !== expSal[g]) { ok = false; break; }
  const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const reps = n <= 1e6 ? 20 : n <= 5e6 ? 10 : 5;
  const st = [], gt = [];
  for (let i = 0; i < reps; i++) { let t = performance.now(); await salaryOnce(); st.push(performance.now() - t); }
  for (let i = 0; i < reps; i++) { let t = performance.now(); await groupOnce(); gt.push(performance.now() - t); }
  return { rows: n, groups, genMs: +genMs.toFixed(1), uploadMs: +upMs.toFixed(1), workgroups: wg,
    gpuSalaryMs: +median(st).toFixed(3), gpuTeamMs: +median(gt).toFixed(3),
    adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null,
    parity: ok ? "exact" : "MISMATCH", checksum: { count: expN, salary: expSum } };
}
const out = [];
for (const n of sizes) out.push(await run(n));
window.RESULT = out;
</script>`;
const server = http.createServer((_req, res) => {
  res.setHeader("content-type", "text/html");
  res.end(html);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const browser = await chromium.launch({ executablePath: chrome, headless: true });
for (const n of sizes) {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/?n=${n}`);
  await page.waitForFunction(() => window.RESULT !== undefined, null, { timeout: 180000 });
  const result = await page.evaluate(() => window.RESULT);
  console.log(JSON.stringify(result.find((r) => r.rows === n)));
  await page.close();
}
await browser.close();
server.close();
