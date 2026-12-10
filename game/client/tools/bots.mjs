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
const SILENT_MS = 20000; // nothing from the server this long: it is gone
const FRAME_MS = 33; // a frame every this many ms (the page's ~30 a second)
const say = (...a) => console.log("bots:", ...a);

if (typeof WebSocket === "undefined") {
  say("this node has no WebSocket (node 22, or 20 with --experimental-websocket)");
  process.exit(2);
}

// Anything asked of it is nothing: a call, a property, a number (0), a list
// (empty). Stands in for WebGL, the 2D canvas and audio.
function hole() {
  const f = function () {};
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === "then") return undefined;
      if (k === "length") return 0;
      if (k === Symbol.iterator) return function* () {};
      return hole();
    },
    apply: () => hole(),
    construct: () => hole(),
    set: () => true,
  });
}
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

let heard = Date.now();
async function main() {
  const res = await fetch(`${base}/game.js`);
  if (!res.ok) throw new Error(`/game.js: ${res.status}`);
  const script = await res.text();
  const url = new URL(`${base}/?dm&host=${key}`);
  const store = new Map();
  // (each socket it opens is watched: a message is the server alive)
  class Socket extends WebSocket {
    constructor(u) {
      super(u);
      this.addEventListener("message", () => { heard = Date.now(); });
    }
  }
  const g = {
    console: { log: (...a) => say(...a), info: () => {}, debug: () => {}, warn: (...a) => say("warn:", ...a), error: (...a) => say("error:", ...a) },
    setTimeout, clearTimeout, setInterval, clearInterval, performance, URL, URLSearchParams, TextDecoder, TextEncoder, crypto, queueMicrotask,
    WebSocket: Socket, fetch: (p, o) => fetch(new URL(p, base), o),
    location: { href: url.href, search: url.search, protocol: url.protocol, host: url.host, hostname: url.hostname, reload() { say("asked to load again: starting anew"); process.exit(3); } },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: thing({ getElementById: () => element(), createElement: () => element(), body: element(), querySelector: () => null, addEventListener() {}, exitPointerLock() {}, hidden: true }),
    navigator: thing({}), devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), FRAME_MS),
    Worker: function () { return { postMessage() {}, terminate() {}, addEventListener() {}, onmessage: null }; },
    AudioContext: function () { return hole(); },
  };
  g.window = g; g.globalThis = g; g.self = g;
  vm.runInContext(script, vm.createContext(g), { filename: "game.js" });
  say(`playing the match's bots at ${base}`);
  // (SIGUSR2: each bot's body as driven, for a look inside)
  process.on("SIGUSR2", () => { for (const n of g.duelNpcs()) if (!n.puppet) say(JSON.stringify({ ...n, body: g.duelNpcBody(n.id) })); });
  // (a line a minute: each bot, where it is, what it does, whom it fights)
  setInterval(() => {
    if (typeof g.duelNpcs !== "function") return;
    const rows = g.duelNpcs().filter((n) => !n.puppet).map((n) => `${n.id}${n.dead ? " dead" : ""} ${n.mode || "-"} foe ${n.foe ?? "-"} at ${n.pos.map((v) => v.toFixed(1)).join(",")}`);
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
