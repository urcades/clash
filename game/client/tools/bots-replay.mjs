// Performance pass, slice 1: the bots' host played again from a recording,
// exactly, to show that the host with no screen sends what it sent with one
// (docs/superpowers/specs/2026-12-10-performance-pass-design.md, section 8).
//
// Record a stretch of a real match (the server passes its environment to
// the helper, so start it with):
//
//   BOTS_RECORD=/tmp/rec.jsonl PORT=8097 DM_AIDS=1 cargo run -p duel
//
// then play it again, once each way, and compare what the page sent:
//
//   node game/client/tools/bots-replay.mjs /tmp/rec.jsonl --headless 1 > a.txt
//   node game/client/tools/bots-replay.mjs /tmp/rec.jsonl --headless 0 > b.txt
//   cmp a.txt b.txt
//
// The page runs as bots.mjs runs it (the same stand-ins), but on a clock that
// moves only as the recording says: each frame at its recorded time, each
// message and each fetch's answer where it came, timers on that clock. Each
// place that draws a random number (by the names of the functions calling
// it) draws from its own seeded stream, so a part the headless page skips
// (the blown leaves) takes no numbers from the minds. Out: each line sent,
// one a line, after the number of the frame it was sent in.
//
// Options: --game <file> (default: the page's files as game/src/page.rs
// lists them, from this checkout); --headless 0|1 (default 1); --hole
// fresh|cached (default cached: bots.mjs's); --frames N (stop after N).
// --context own|this (default own: a vm context of its own; this: node's
// own, as bots.mjs now runs it).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const warn = console.error.bind(console); // (the page's console may take node's place: --context this)
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const recFile = args[0];
if (!recFile || recFile.startsWith("--")) { console.error("usage: bots-replay.mjs <recording> [--headless 0|1] [--hole fresh|cached] [--game file] [--frames N] [--context own|this]"); process.exit(2); }
const headless = opt("headless", "1") === "1", freshHoles = opt("hole", "cached") === "fresh", maxFrames = Number(opt("frames", "Infinity"));
const here = path.dirname(fileURLToPath(import.meta.url)), gameDir = path.resolve(here, "../..");

// The modules whose frames are not part of a random stream's key (below):
// the shared core's and the minds' it now runs. A mind's draw is keyed by
// whoever asked the mind, the same whether the mind is JavaScript or the
// core's (whose own helpers differ), so a tree before a port and after it
// draw the same numbers. Run both trees with this same tool.
const UNKEYED = ["core.js", "cower.js", "weather-mind.js", "senses.js", "mind.js", "ward.js", "pace.js", "archer.js", "gunner.js", "thrower.js", "gear.js", "blade.js", "feet.js"];
// [first, last] line in game.js of each UNKEYED file (filled by gameScript)
const unkeyed = [];

// The page's script: as the server joins it (page.rs's FILES, "\n" between).
function gameScript() {
  const g = opt("game", null);
  if (g) { warn("bots-replay: --game: random streams keyed by every frame"); return fs.readFileSync(g, "utf8"); }
  const rs = fs.readFileSync(path.join(gameDir, "src/page.rs"), "utf8");
  const files = rs.slice(rs.indexOf("const FILES"), rs.indexOf("];", rs.indexOf("const FILES"))).match(/include_str!\("[^"]+"\)/g).map((m) => /"([^"]+)"/.exec(m)[1]);
  // (Rust core, slice 1: the core ahead of it, as page.rs sends it)
  const wasm = path.join(gameDir, "client/core.wasm");
  const core = fs.existsSync(wasm) ? `window.CORE_WASM = "${fs.readFileSync(wasm).toString("base64")}";\n` : "";
  const texts = files.map((f) => fs.readFileSync(path.join(gameDir, "src", f), "utf8"));
  let line = core ? 2 : 1; // (the core's one line first)
  files.forEach((f, i) => {
    const n = texts[i].split("\n").length;
    if (UNKEYED.includes(path.basename(f))) unkeyed.push([line, line + n - 1]);
    line += n;
  });
  return core + texts.join("\n");
}

const events = fs.readFileSync(recFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const start = events.find((e) => e.k === "start");
if (!start) throw new Error("the recording has no start");

// ---- the clock, and timers on it ----
let clock = start.t;
const timers = new Map();
let timerSeq = 1;
const addTimer = (fn, ms, args, every) => { const id = timerSeq++; timers.set(id, { fn, due: clock + Math.max(0, Number(ms) || 0), args, every: every ? Math.max(1, Number(ms) || 0) : 0, seq: id }); return id; };
const clearTimer = (id) => timers.delete(id);
function runTimers() {
  for (;;) {
    let next = null;
    for (const [id, t] of timers) if (t.due <= clock && (!next || t.due < next[1].due || (t.due === next[1].due && t.seq < next[1].seq))) next = [id, t];
    if (!next) return;
    const [id, t] = next;
    if (t.every) { t.due += t.every; t.seq = timerSeq++; } else timers.delete(id);
    try { t.fn(...(t.args || [])); } catch (e) { warn("timer:", e); }
  }
}
const perf = { now: () => clock, timeOrigin: 0, mark() {}, measure() {} };
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(start.date + (clock - start.t)); }
  static now() { return start.date + (clock - start.t); }
}

// ---- the stand-ins (bots.mjs's) ----
const HOLE = (() => {
  const toZero = () => 0, none = function* () {};
  const h = new Proxy(function () {}, { get(t, k) { if (k === Symbol.toPrimitive) return toZero; if (k === "then") return undefined; if (k === "length") return 0; if (k === Symbol.iterator) return none; return h; }, apply: () => h, construct: () => h, set: () => true });
  return h;
})();
function freshHole() {
  return new Proxy(function () {}, { get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === "then") return undefined; if (k === "length") return 0; if (k === Symbol.iterator) return function* () {}; return freshHole(); }, apply: () => freshHole(), construct: () => freshHole(), set: () => true });
}
const hole = freshHoles ? freshHole : () => HOLE;
function thing(init = {}) {
  return new Proxy({ ...init }, { get(t, k) { if (k in t) return t[k]; if (k === Symbol.toPrimitive) return () => 0; if (k === "then") return undefined; return hole(); }, set(t, k, v) { t[k] = v; return true; } });
}
const element = () => thing({
  style: thing(), width: 800, height: 600, clientWidth: 800, clientHeight: 600, textContent: "",
  addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, after() {}, focus() {}, setAttribute() {},
  getContext: () => hole(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
});

// ---- the socket and fetch, fed from the recording ----
const sockets = [];
let frameNo = 0;
const out = [];
class Socket {
  constructor(url) { this.url = String(url); this.readyState = 0; this.binaryType = "blob"; this.listeners = new Map(); sockets.push(this); }
  addEventListener(k, f) { if (!this.listeners.has(k)) this.listeners.set(k, []); this.listeners.get(k).push(f); }
  removeEventListener(k, f) { const l = this.listeners.get(k); if (l) this.listeners.set(k, l.filter((x) => x !== f)); }
  fire(k, e) { if (k === "open") this.readyState = 1; if (k === "close") this.readyState = 3; const on = this[`on${k}`]; if (on) on.call(this, e); for (const f of this.listeners.get(k) || []) f.call(this, e); }
  send(line) { if (this.readyState !== 1) throw new Error("not open"); out.push(`${frameNo} ${line}`); }
  close() { this.readyState = 3; }
}
Socket.CONNECTING = 0; Socket.OPEN = 1; Socket.CLOSING = 2; Socket.CLOSED = 3;
const fetchWaiting = new Map(); // url → [resolve]
const fetchReady = new Map(); // url → [response] (answered before asked: the page asked earlier than recorded)
function pageFetch(p) {
  const url = String(p);
  const ready = fetchReady.get(url);
  if (ready && ready.length) return Promise.resolve(ready.shift());
  return new Promise((resolve) => { if (!fetchWaiting.has(url)) fetchWaiting.set(url, []); fetchWaiting.get(url).push(resolve); });
}
function answer(e) {
  const r = new Response(Buffer.from(e.b64, "base64"), { status: e.status, headers: e.type ? { "content-type": e.type } : {} });
  const w = fetchWaiting.get(e.url);
  if (w && w.length) w.shift()(r);
  else { if (!fetchReady.has(e.url)) fetchReady.set(e.url, []); fetchReady.get(e.url).push(r); }
}

// ---- the page ----
const url = new URL(start.url);
const store = new Map();
const raf = [];
const g = {
  console: { log: () => {}, info: () => {}, debug: () => {}, warn: () => {}, error: () => {} },
  setTimeout: (f, ms, ...a) => addTimer(f, ms, a, false), clearTimeout: clearTimer, setInterval: (f, ms, ...a) => addTimer(f, ms, a, true), clearInterval: clearTimer,
  performance: perf, URL, URLSearchParams, TextDecoder, TextEncoder, crypto, queueMicrotask,
  WebSocket: Socket, fetch: pageFetch,
  location: { href: url.href, search: url.search, protocol: url.protocol, host: url.host, hostname: url.hostname, reload() { stopped = "asked to load again"; } },
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  document: thing({ getElementById: () => element(), createElement: () => element(), body: element(), querySelector: () => null, addEventListener() {}, exitPointerLock() {}, hidden: true }),
  navigator: thing({}), devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
  addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: (f) => { raf.push(f); return raf.length; },
  Worker: function () { return { postMessage() {}, terminate() {}, addEventListener() {}, onmessage: null }; },
  AudioContext: function () { return hole(); },
  Date: FakeDate,
};
g.duelHeadless = headless;
let stopped = null;
// (bots' cost) --context this (bots.mjs's way now: the page in node's own
// context, the stand-ins on node's global) or own (default; bots.mjs's
// BOTS_VM=1: a context of its own, every global read through its
// interceptor). The lines sent are the same; the CPU is not.
const own = opt("context", "own") !== "this";
if (own) { g.window = g; g.globalThis = g; g.self = g; }
else { for (const [k, v] of Object.entries(g)) Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true, enumerable: true }); globalThis.window = globalThis; globalThis.self = globalThis; }
const ctx = own ? vm.createContext(g) : null;
const inPage = (code, o) => (own ? vm.runInContext(code, ctx, o) : vm.runInThisContext(code, o));
// each place that draws a random number its own stream, by the names of the
// functions on the stack (positions left out: the same place in two
// versions of a file)
Error.stackTraceLimit = 64;
const streams = new Map(), drawn = new Map();
function seeded(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  let s = h >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
// (frames in the core's module and in UNKEYED files are not part of a
// stream's key)
const inCore = (l) => {
  if (l.includes("wasm") || (l.includes("bots-replay.mjs") && /at (?:Object\.)?think /.test(l))) return true; // (--think's wrapper is no part of a key)
  const m = /game\.js:(\d+):/.exec(l);
  return !!m && unkeyed.some(([a, b]) => +m[1] >= a && +m[1] <= b);
};
inPage("Math").random = function random() {
  const lines = new Error().stack.split("\n").slice(2).filter((l) => !inCore(l));
  const key = lines.map((l) => { const m = /^\s*at (?:async )?([^ (]+)(?: \(|$| \[)/.exec(l); return m && !m[1].includes(":") ? m[1] : "?"; }).join("<");
  let f = streams.get(key);
  if (!f) streams.set(key, (f = seeded(key)));
  drawn.set(key, (drawn.get(key) || 0) + 1);
  const x = f();
  if (process.env.BOTS_KEYS) process.stderr.write(`draw ${key} ${x}\n`);
  return x;
};
const script = gameScript();
const cpu0 = process.cpuUsage();
// (Rust core, slice 6: --plain, the bots see the plain view the server's
// own bots see: main.js's window.duelPlainView)
if (args.includes("--plain")) (own ? g : globalThis).duelPlainView = true;
inPage(script, { filename: "game.js" });
// (and the place's map grown whole when made, as the server's bots grow it,
// not a few ms a frame)
if (args.includes("--plain")) {
  const N = (own ? g : globalThis).Nav, create0 = N.create;
  N.create = function create(b, o) { const nav = create0(b, o); N.grow(nav); return nav; };
}

// (Rust core, slice 6: --dump <file>, each bot's state after each frame,
// one JSON line a frame, for the native host's port: src/bin/replay.rs
// --dump writes the same)
const dumpTo = opt("dump", null), dumped = [];
const r6 = (v) => (typeof v === "number" ? (Number.isFinite(v) ? +v.toPrecision(12) : String(v)) : v);
function dumpFrame() {
  const npcs = (own ? g : globalThis).duelBotRecords?.();
  const o = { f: frameNo, n: [] };
  if (npcs) for (const n of npcs.values()) if (!n.puppet && n.state && n.state.pos) o.n.push({ id: n.id, pos: Array.from(n.state.pos, r6), yaw: r6(n.state.yaw), known: !!n.state.known, foe: n.foe ?? null, v: r6(n.state.v || 0), speed: r6(n.state.speed || 0), posture: n.state.posture || 0, dash: !!n.state.dash, drop: r6((n.crouch && n.crouch.drop) || 0), wind: r6(n.wind ? n.wind.wind : 0) });
  dumped.push(JSON.stringify(o));
}
// (--think <file>: the arguments of every Core.think, one JSON line each,
// [frame, front, back, answer] with functions left out: replay.rs --think the same)
const thinkTo = opt("think", null), thought = [];
const jr = (k, v) => (typeof v === "function" ? undefined : typeof v === "number" ? r6(v) : v instanceof Set ? [...v] : v instanceof Map ? [...v] : v);
if (thinkTo) {
  const C = (own ? g : globalThis).Core, think0 = C.think;
  C.think = function think(a, b, rng) { if (process.env.BOTS_KEYS) process.stderr.write("think\n"); const args = JSON.stringify([frameNo, a, b], jr); const out = think0.call(this, a, b, rng); thought.push(`${args.slice(0, -1)},${JSON.stringify(out, jr)}]`); return out; };
}
// (debugging: BOTS_WRAP=Module.fn[,..] logs each call's arguments and answer, with the frame, to stderr)
if (process.env.BOTS_WRAP) for (const name of process.env.BOTS_WRAP.split(",")) {
  const [mod, fn] = name.split("."), M = (own ? g : globalThis)[mod], f0 = M && M[fn];
  if (typeof f0 !== "function") { process.stderr.write(`no ${name}\n`); continue; }
  M[fn] = function wrapped(...a) { const out = f0.apply(this, a); try { process.stderr.write(`${name} ${frameNo} ${JSON.stringify(a, jr)} -> ${JSON.stringify(out, jr)}\n`); } catch (e) { process.stderr.write(`${name} ${frameNo} (unprintable)\n`); } return out; };
}
const flush = () => new Promise((r) => setImmediate(r));
let frames = 0;
for (const e of events) {
  if (stopped || frames >= maxFrames) break;
  if (e.t !== undefined && e.t > clock) clock = e.t;
  runTimers();
  if (e.k === "frame") {
    const due = raf.splice(0);
    frameNo = ++frames;
    for (const f of due) { try { f(clock); } catch (err) { warn("frame:", err); } }
    if (dumpTo) dumpFrame();
  } else if (e.k === "socket") {
    // (the recording's socket n is the page's n-th: opened by then, as it was)
  } else if (e.k === "open" || e.k === "close" || e.k === "error") {
    const s = sockets[e.n];
    if (s) s.fire(e.k, {});
  } else if (e.k === "msg") {
    const s = sockets[e.n];
    if (!s) continue;
    const data = e.text !== undefined ? e.text : (() => { const b = Buffer.from(e.b64, "base64"); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); })();
    s.fire("message", { data });
  } else if (e.k === "fetch") answer(e);
  await flush();
}
process.stdout.write(out.join("\n") + "\n");
if (dumpTo) fs.writeFileSync(dumpTo, dumped.join("\n") + "\n");
if (thinkTo) fs.writeFileSync(thinkTo, thought.join("\n") + "\n");
// (Rust core, slice 6: --keys, each random stream's key and how many it drew, for the native host's port)
if (args.includes("--keys")) for (const [k, n] of drawn) warn(`key ${n} ${k}`);
const used = process.cpuUsage(cpu0);
warn(`replayed ${frames} frames, ${out.length} lines sent, ${streams.size} random streams${stopped ? `; stopped: ${stopped}` : ""}; ${((used.user + used.system) / 1e6).toFixed(1)} s of CPU (${own ? "own context" : "node's context"})`);
