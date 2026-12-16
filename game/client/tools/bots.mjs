// Deathmatch, slice 4: the bots' host (docs/superpowers/specs/
// 2026-12-09-deathmatch-design.md, sections 6 and 7; the server's
// game/src/bots.rs starts it, game/src/dm.rs seats the bots).
//
// The page's own script, fetched from the server (`/game.js`: the same
// files a browser loads, main.js among them), run in node with no window:
// a stand-in document, canvas and storage, nothing drawn and nothing heard.
// It opens `/?dm&host=<key>`: no seat of its own (its player a ghost off the
// island), one socket that plays every bot the match seats (`dm-bots`), each
// an npc driven by the clone's mind with a foe of its choosing (Target),
// speaking the lines a page speaks: `dm-at <body> <pose>`, strike lines,
// `poise`, `stance`, and the rest. Its blows are found against the bodies as
// it sees them and judged by the server as any page's.
//
//   DM_URL=http://127.0.0.1:8097 DM_KEY=<key> node game/client/tools/bots.mjs
//
// It ends when the server is gone (its parent dead, or nothing heard for
// SILENT_MS), and when the page asks to load again (the server starts it
// anew).
import vm from "node:vm";

const base = process.env.DM_URL || "http://127.0.0.1:8090";
const key = process.env.DM_KEY || "";
const part = Number(process.env.DM_PART) || 0; // (bots over both cores: which of the helpers this is; it plays its share of the bots)
const SILENT_MS = 20000; // nothing from the server this long: it is gone
// (snappier hits) the bots give way to the server: on a busy box the server's
// own threads (judging hits, sending deaths) come first, the bots' frames
// after (BOTS_NICE, 10; 0 leaves it as it was)
try { (await import("node:os")).setPriority(Number(process.env.BOTS_NICE ?? 10)); } catch (e) { console.error("bots: could not lower the helper's priority:", e.message); }
const FRAME_MS = Number(process.env.BOTS_FRAME_MS) || 50; // a frame every this many ms, on a fixed schedule (20 a second, evenly: what the bots really ran at when it was 33 and the work came on top, about 18, unevenly; 30 costs about twice the CPU)
const out = console.log.bind(console); // (the page's console is put in its place below)
const say = (...a) => out(part ? `bots ${part}:` : "bots:", ...a);

if (typeof WebSocket === "undefined") {
  say("this node has no WebSocket (node 22, or 20 with --experimental-websocket)");
  process.exit(2);
}

// Anything asked of it is nothing: a call, a property, a number (0), a list
// (empty). Stands in for WebGL, the 2D canvas and audio. (Performance pass,
// slice 1: one, made once, answering with itself; it was two new Proxies
// at every touch. `BOTS_HOLE=fresh`: the old way, for comparisons.)
const HOLE = (() => {
  const toZero = () => 0, none = function* () {};
  const h = new Proxy(function () {}, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return toZero;
      if (k === "then") return undefined;
      if (k === "length") return 0;
      if (k === Symbol.iterator) return none;
      return h;
    },
    apply: () => h,
    construct: () => h,
    set: () => true,
  });
  return h;
})();
function freshHole() {
  const f = function () {};
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === "then") return undefined;
      if (k === "length") return 0;
      if (k === Symbol.iterator) return function* () {};
      return freshHole();
    },
    apply: () => freshHole(),
    construct: () => freshHole(),
    set: () => true,
  });
}
const hole = process.env.BOTS_HOLE === "fresh" ? freshHole : () => HOLE;
// An object that keeps what is set on it and is a hole for the rest.
function thing(init = {}) {
  return new Proxy({ ...init }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === "then") return undefined;
      return hole();
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const element = () => thing({
  style: thing(), width: 800, height: 600, clientWidth: 800, clientHeight: 600, textContent: "",
  addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, after() {}, focus() {}, setAttribute() {},
  getContext: () => hole(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
});

// (performance pass, slice 1) `BOTS_RECORD=<file>`: everything the page is
// given (each frame's time, each message, each fetch's answer) written
// there a line each, for tools/bots-replay.mjs to play again exactly.
// (bots over both cores: helper n > 0 writes `<file>.<n>`)
const record = process.env.BOTS_RECORD ? (await import("node:fs")).createWriteStream(part ? `${process.env.BOTS_RECORD}.${part}` : process.env.BOTS_RECORD) : null;
const note = (e) => record && record.write(JSON.stringify({ t: performance.now(), ...e }) + "\n");
const bytes = (d) => (typeof d === "string" ? { text: d } : { b64: Buffer.from(d).toString("base64") });

let heard = Date.now(), frames = 0, frameDue = 0;
async function main() {
  const res = await fetch(`${base}/game.js`);
  if (!res.ok) throw new Error(`/game.js: ${res.status}`);
  const script = await res.text();
  const url = new URL(`${base}/?dm&host=${key}${part ? `&part=${part}` : ""}${process.env.DM_MODE === "guns" ? "&guns" : ""}${process.env.DM_WARMCHECK ? "&warmcheck" : ""}${process.env.DM_HITSCHECK ? "&hitscheck" : ""}`); // (rules as data, slice 4: DM_WARMCHECK=1, the warmth's check mode) (instant hits, slice 2: DM_HITSCHECK=1, the bots' blows timed from contact to feedback, logged each 10 s)
  const store = new Map();
  // (each socket it opens is watched: a message is the server alive)
  let sockets = 0;
  class Socket extends WebSocket {
    constructor(u) {
      super(u);
      const n = sockets++;
      note({ k: "socket", n, url: String(u) });
      this.addEventListener("message", (e) => { heard = Date.now(); note({ k: "msg", n, ...bytes(e.data) }); });
      if (record) for (const k of ["open", "close", "error"]) this.addEventListener(k, () => note({ k, n }));
    }
    send(line) { note({ k: "sent", line }); return super.send(line); }
  }
  const nodeFetch = fetch;
  const pageFetch = (p, o) => nodeFetch(new URL(p, base), o).then(async (r) => {
    if (!record) return r;
    const body = Buffer.from(await r.arrayBuffer());
    note({ k: "fetch", url: String(p), status: r.status, type: r.headers.get("content-type"), b64: body.toString("base64") });
    return new Response(body, { status: r.status, headers: r.headers });
  });
  const g = {
    console: { log: (...a) => say(...a), info: () => {}, debug: () => {}, warn: (...a) => say("warn:", ...a), error: (...a) => say("error:", ...a) },
    setTimeout, clearTimeout, setInterval, clearInterval, performance, URL, URLSearchParams, TextDecoder, TextEncoder, crypto, queueMicrotask,
    WebSocket: Socket, fetch: pageFetch,
    location: { href: url.href, search: url.search, protocol: url.protocol, host: url.host, hostname: url.hostname, reload() { say("asked to load again: starting anew"); process.exit(3); } },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: thing({ getElementById: () => element(), createElement: () => element(), body: element(), querySelector: () => null, addEventListener() {}, exitPointerLock() {}, hidden: true }),
    navigator: thing({}), devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
    addEventListener() {}, removeEventListener() {},
    // (on a fixed schedule: a frame's own work no longer adds to the wait,
    // which made the bots move about 18 times a second, unevenly, not 30)
    requestAnimationFrame: (f) => {
      const now = performance.now();
      frameDue = Math.max(frameDue + FRAME_MS, now);
      return setTimeout(() => { const t = performance.now(); note({ k: "frame" }); frames++; f(t); }, frameDue - now);
    },
    Worker: function () { return { postMessage() {}, terminate() {}, addEventListener() {}, onmessage: null }; },
    AudioContext: function () { return hole(); },
  };
  // (performance pass, slice 1) no screen: the page draws nothing and makes
  // nothing for looks (main.js's HEADLESS). `BOTS_SCREEN=1`: as before.
  g.duelHeadless = process.env.BOTS_SCREEN !== "1";
  note({ k: "start", url: url.href, headless: g.duelHeadless, date: Date.now() });
  // (bots' cost) The page runs in node's own context, its stand-ins put on
  // node's global: the page's every global name (Math, Nav, Grid, Voxels,
  // ...) is then an ordinary global's read. In a context of its own
  // (vm.createContext) each such read went through the context's C++
  // interceptor, 50 to 200 times slower (tools: the helper's CPU a frame).
  // The same script, the same stand-ins. `BOTS_VM=1`: its own context, as
  // before, for comparisons.
  if (process.env.BOTS_VM === "1") {
    g.window = g; g.globalThis = g; g.self = g;
    vm.runInContext(script, vm.createContext(g), { filename: "game.js" });
  } else {
    for (const [k, v] of Object.entries(g)) Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true, enumerable: true });
    globalThis.window = globalThis; globalThis.self = globalThis;
    vm.runInThisContext(script, { filename: "game.js" });
  }
  const page = process.env.BOTS_VM === "1" ? g : globalThis; // (where the page's window is)
  say(`playing the match's bots at ${base}`);
  // (SIGUSR2: each bot's body as driven, for a look inside)
  process.on("SIGUSR2", () => { for (const n of page.duelNpcs()) if (!n.puppet) say(JSON.stringify({ ...n, body: page.duelNpcBody(n.id) })); });
  // (a line a minute: each bot, where it is, what it does, whom it fights;
  // performance pass, slice 1: and the helper's frames, CPU and memory)
  let cpu = process.cpuUsage(), counted = 0;
  setInterval(() => {
    const used = process.cpuUsage(cpu), n = frames - counted;
    cpu = process.cpuUsage(); counted = frames;
    say(`${n} frames in the minute, ${n ? ((used.user + used.system) / 1000 / n).toFixed(1) : "-"} ms of CPU a frame, ${Math.round(process.memoryUsage().rss / 1048576)} MB${page.duelHeadless ? "" : " (with a screen)"}`);
    if (typeof page.duelNpcs !== "function") return;
    const rows = page.duelNpcs().filter((n) => !n.puppet).map((n) => `${n.id}${n.dead ? " dead" : ""} ${n.mode || "-"} foe ${n.foe ?? "-"} at ${n.pos.map((v) => v.toFixed(1)).join(",")}`);
    if (rows.length) say(rows.join(" | "));
  }, 60000);
}

// (gone: its parent is no more, or the server has said nothing a while)
const parent = process.ppid;
setInterval(() => {
  if (process.ppid !== parent) { say("the server is gone"); process.exit(0); }
  if (Date.now() - heard > SILENT_MS) { say("the server is silent"); process.exit(4); }
}, 2000);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
main().catch((e) => { say("could not start:", e.message); process.exit(1); });
