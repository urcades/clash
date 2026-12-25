// What a frame costs a real graphics card, and what of it: the game in
// headless Chrome, one frame drawn again and again, each way below.
//
//   node tools/gpu-cost.mjs [url] [chrome] [width] [height] [dpr]
//
// url: a page of a running server (default the town, on port 8080). Prints
// the milliseconds a frame takes, the frames a second the page then runs at,
// and on a Mac what the graphics card and the battery say meanwhile. Needs
// Node 22 or later and nothing installed.
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mac = process.platform === "darwin";
const [url = "http://localhost:8080/?tower=1&new=1", chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", w = 1728, h = 1000, dpr = 2] = process.argv.slice(2);
const DRAWS = Number(process.env.DRAWS || 20), WATCH_S = Number(process.env.WATCH_S || 12), DRAW_S = 60;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "gpu-cost-")), port = 9300 + Math.floor(Math.random() * 600);
const browser = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${w},${h}`, `--force-device-scale-factor=${dpr}`, "--mute-audio", "--no-first-run", ...(process.env.CHROME_ARGS || "").split(" ").filter(Boolean), "about:blank"], { stdio: "ignore" });

// (before the page's own script: its draw kept, to be called by hand, and
// `__skip` to leave the drawing out while the page gets ready)
const HOOK = `{ let R; Object.defineProperty(window, "Render", { configurable: true, get: () => R, set: (v) => { const draw = v.draw; window.__draw = draw; v.draw = (r, f) => { window.__last = [r, f]; if (!window.__skip) draw(r, f); }; R = v; } }); window.__skip = true; }`;

try {
  let page;
  for (let i = 0; i < 100 && !page; i++) { await wait(200); try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { /* (not up yet) */ } }
  const ws = new WebSocket(page.webSocketDebuggerUrl), asked = new Map();
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (asked.has(m.id)) { asked.get(m.id)(m); asked.delete(m.id); } };
  let id = 0;
  const cdp = (method, params = {}) => new Promise((r, no) => { asked.set(++id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : r(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (code) => { const r = await cdp("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await cdp("Page.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: Number(w), height: Number(h), deviceScaleFactor: Number(dpr), mobile: false });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  await cdp("Page.navigate", { url });
  // through the start screens (Enter takes each as it is), then a while for the place
  for (let i = 0; i < DRAW_S / 2; i++) {
    await wait(2000);
    if (i < 10) for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
    if (i >= 12 && (await run("return !!window.__last"))) break;
  }
  console.log(await run(`const c = __last[0].gl, x = c.getExtension("WEBGL_debug_renderer_info"); return x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : "?"`));
  const frame = (mode, change) => run(`
    Power.setMode("${mode}");
    const [r, f0] = __last, f = { ...f0 }, gl = r.gl, px = new Uint8Array(4), done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const most = Power.most; ${change};
    try { __draw(r, f); __draw(r, f); done(); const t = performance.now(); for (let i = 0; i < ${DRAWS}; i++) __draw(r, f); const page = performance.now() - t; done(); return [(performance.now() - t) / ${DRAWS}, page / ${DRAWS}, gl.drawingBufferWidth + "x" + gl.drawingBufferHeight]; }
    finally { Power.most = most; }`);
  for (const [name, mode, change] of [
    ["full", "full", ""], ["cool", "cool", ""],
    ["cool, no painted filter", "cool", "f.paint = { look: true, filter: false }"],
    ["cool, no air", "cool", "f.air = null"],
    ["cool, no far land or clouds", "cool", "f.vista = null"],
    ["cool, no lamps", "cool", "f.flameLights = null"],
    ["cool, no bodies", "cool", "f.bodies = []"],
    ["a tenth of the pixels a side (what is not pixels)", "cool", "Power.most = () => 0.15"],
    ["full again", "full", ""], ["cool again", "cool", ""],
  ]) { const [ms, page, size] = await frame(mode, change); console.log(`${name.padEnd(50)} ${ms.toFixed(2)} ms a frame (${page.toFixed(2)} on the page) at ${size}`); }

  // the page let run as it does: what it takes of the machine
  const sh = (c) => { try { return execSync(c, { encoding: "utf8", maxBuffer: 1 << 26 }); } catch { return ""; } };
  const busy = () => Number((sh("ioreg -r -d 1 -c IOAccelerator").match(/"Device Utilization %"=(\d+)/) || [])[1]);
  const watts = () => { const m = sh("ioreg -r -c AppleSmartBattery -w0").match(/"SystemLoad"=(\d+)/); return m ? Number(m[1]) / 1000 : NaN; };
  const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? (b.reduce((x, y) => x + y, 0) / b.length).toFixed(1) : "?"; };
  for (const [name, mode, focus, skip] of [["nothing drawn", "cool", true, true], ["full", "full", true, false], ["cool", "cool", true, false], ["cool, window behind", "cool", false, false], ["full again", "full", true, false], ["cool again", "cool", true, false]]) {
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: focus });
    await run(`Power.setMode("${mode}"); window.__skip = ${skip}; document.hasFocus = () => ${focus}; await new Promise((r) => setTimeout(r, 3000))`);
    const g = [], b = [], n = run(`let n = 0; const d = Render.draw; Render.draw = (r, f) => { n++; d(r, f); }; const t = performance.now(); await new Promise((r) => setTimeout(r, ${WATCH_S * 1000})); Render.draw = d; return (n * 1000) / (performance.now() - t)`);
    for (let i = 0; i < WATCH_S - 1; i++) { await wait(900); if (mac) { g.push(busy()); b.push(watts()); } }
    console.log(`${name.padEnd(22)} ${(await n).toFixed(1)} frames a second, graphics card ${mean(g)}% busy, whole machine ${mean(b)} W`);
  }
  ws.close();
} finally {
  browser.kill();
  await wait(500);
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* (the system's own to clear) */ }
}
