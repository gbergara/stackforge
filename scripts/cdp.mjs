// Runs an async expression in a page through Chrome's DevTools protocol and prints the result.
// usage: node scripts/cdp.mjs <url> <file-with-async-function-body>
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const [url, file] = process.argv.slice(2),
  body = readFileSync(file, "utf8");
const dir = process.env.CDP_PROFILE;
const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  [
    "--headless=new",
    "--disable-gpu",
    `--user-data-dir=${dir}`,
    "--remote-debugging-port=9339",
    "--allow-file-access-from-files",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50 && !ws; i++) {
  await sleep(200);
  try {
    const t = await (await fetch("http://127.0.0.1:9339/json")).json();
    const p = t.find((x) => x.type === "page");
    if (p) ws = new WebSocket(p.webSocketDebuggerUrl);
  } catch {}
}
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) {
    pend.get(d.id)(d);
    pend.delete(d.id);
  }
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
if (process.env.SHOT) await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
await sleep(3000);
const r = await send("Runtime.evaluate", {
  expression: `(async () => { ${body} })()`,
  awaitPromise: true,
  returnByValue: true,
  timeout: 60000,
});
console.log(r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails ?? r.result));
// SHOT=file.png also saves a screenshot after the expression ran
if (process.env.SHOT) {
  const sh = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(process.env.SHOT, Buffer.from(sh.result.data, "base64"));
}
chrome.kill();
process.exit(0);
