// A network probe for the deathmatch: joins a match as a player who stands
// still (named "probe"; the bots will kill it, and it counts on the board),
// and measures what a page of the match is sent and how late.
//
//   node tools/netprobe.mjs [base url or port] [guns|melee] [seconds]
//   node tools/netprobe.mjs https://clash-49axq.bog.run guns 30
//
// (node 22 or newer: its own WebSocket and fetch.) It prints, after 8 s of
// setup: each kind of message a second and its bytes; how often each other
// body's pose comes and the gaps between; how long its own pose takes to
// come back in the relay (up, the server's relay, down); how long a line
// the server only reads takes to be answered (`life`: the connection's
// thread and nothing else); and how late the others' poses are against the
// best seen (the queueing on the way, whatever the clocks say).
//
// With the server run under `CLASH_STATS=1`, its own lines every ten
// seconds say the rest: `shots: waited … judged …` (how long a shot's
// line waited before it was looked at, and its transaction), `stats: relay
// …`. tools/netprobe-starved.sh runs both on a box held to a share of a core.
const where = process.argv[2] || "8097";
const base = /^\d+$/.test(where) ? `http://127.0.0.1:${where}` : where.replace(/\/$/, "");
const wsBase = base.replace(/^http/, "ws");
const guns = (process.argv[3] || "guns") === "guns", secs = Number(process.argv[4] || 30);
const who = "probe" + Math.floor(Math.random() * 1e6).toString(36);
const mode = guns ? "&mode=guns" : "";
const r = await fetch(`${base}/dm/join?who=${who}&name=probe&body=slight&form=0&kit=${guns ? 5 : 4}${mode}${guns ? "&armour=" : ""}`);
const text = await r.text();
console.log("join:", r.status, text.trim().replace("\n", " | "));
const n = text.split("\n")[1].trim().split(/\s+/).map(Number);
const [id, x, y, z, yaw] = n;
const ws = new WebSocket(`${wsBase}/ws?dm=${who}${mode}`);
ws.binaryType = "arraybuffer";
const kinds = new Map(); // kind → { n, bytes }
const tally = (k, b) => { const e = kinds.get(k) || { n: 0, bytes: 0 }; e.n++; e.bytes += b; kinds.set(k, e); };
const t0 = performance.now();
let firstDone = null, settle = null;
const poseArr = new Map(); // body → [arrival ms]
const poseT = new Map(); // body → [server t]
let open = false; const echoSent = new Map(), echo = [], lifeLat = []; let minD = Infinity, lifeAt = null; const lateBy = []; let seq = 0;
ws.onopen = () => { open = true; };
ws.onmessage = (e) => {
  const now = performance.now();
  if (typeof e.data === "string") {
    const cut = e.data.indexOf("\n"), kind = cut < 0 ? e.data.split(" ")[0] : e.data.slice(0, cut);
    tally((settle ? "" : "setup:") + kind, e.data.length);
    if (kind === "dm-ping") ws.send(`dm-pong ${e.data.slice(cut + 1).trim()}`);
    if (kind === "error" && settle) console.log("error:", e.data.slice(0, 200).replace(/\n/g, " | "));
    if (kind.startsWith("life") && lifeAt !== null) { lifeLat.push(now - lifeAt); lifeAt = null; }
    if (kind === "dm") { if (!firstDone) { firstDone = now; } }
  } else {
    const v = new DataView(e.data), k = v.getUint8(0);
    tally((settle ? "" : "setup:") + "bin" + k, e.data.byteLength);
    if (k === 7 && settle) {
      const count = v.getUint8(1), each = 1 + 4 + 12 + 2 * 39;
      for (let i = 0; i < count; i++) {
        const o = 2 + i * each, b = v.getUint8(o), t = v.getUint32(o + 1, true);
        if (b === id) { const yw = v.getInt16(o + 17, true); const sent = echoSent.get(yw); if (sent !== undefined) { echo.push(now - sent); echoSent.delete(yw); } continue; }
        const d = now - t; if (d < minD) minD = d; lateBy.push(d);
        if (!poseArr.has(b)) { poseArr.set(b, []); poseT.set(b, []); }
        poseArr.get(b).push(now); poseT.get(b).push(t);
      }
    }
  }
};
// stand still, reporting at 30 Hz
const iv = setInterval(() => { if (!(open && ws.readyState === 1)) return; seq = (seq + 1) % 3000; const yw = seq - 1500; echoSent.set(yw, performance.now()); ws.send(`dm-at ${[x, y, z, yw, 0, 0, 0, ...new Array(35).fill(0)].join(" ")}`); }, 33);
const iv2 = setInterval(() => { if (open && ws.readyState === 1 && lifeAt === null && settle) { lifeAt = performance.now(); ws.send("life"); } }, 250);
setTimeout(() => { settle = performance.now(); console.log(`setup ${((settle - t0) / 1000).toFixed(1)} s`); }, 8000);
const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN;
setTimeout(() => {
  clearInterval(iv);
  const dur = (performance.now() - settle) / 1000;
  console.log(`\n== ${dur.toFixed(1)} s of play, by kind (per second) ==`);
  let total = 0, setupTotal = 0;
  for (const [k, e] of [...kinds].sort((a, b) => b[1].bytes - a[1].bytes)) {
    if (k.startsWith("setup:")) { setupTotal += e.bytes; continue; }
    total += e.bytes;
    console.log(`${k.padEnd(14)} ${(e.n / dur).toFixed(1).padStart(7)} msg/s ${(e.bytes / dur / 1024).toFixed(1).padStart(8)} KB/s  avg ${(e.bytes / e.n).toFixed(0)} B`);
  }
  console.log(`total ${(total / dur / 1024).toFixed(1)} KB/s uncompressed; setup ${(setupTotal / 1024 / 1024).toFixed(2)} MB`);
  for (const [k, e] of [...kinds].sort((a, b) => b[1].bytes - a[1].bytes).filter(([k]) => k.startsWith("setup:")).slice(0, 8)) console.log(`  ${k.padEnd(20)} n=${e.n} ${(e.bytes / 1024).toFixed(0)} KB`);
  console.log("\n== other bodies' poses: arrival gap (ms) and server-time step (ms) ==");
  for (const [b, arr] of poseArr) {
    const gaps = arr.slice(1).map((t, i) => t - arr[i]), steps = poseT.get(b).slice(1).map((t, i) => t - poseT.get(b)[i]);
    console.log(`body ${b}: ${(arr.length / dur).toFixed(1)} Hz · gap p50 ${pct(gaps, 0.5).toFixed(0)} p95 ${pct(gaps, 0.95).toFixed(0)} max ${Math.max(...gaps).toFixed(0)} · step p50 ${pct(steps, 0.5)} p95 ${pct(steps, 0.95)} max ${Math.max(...steps)}`);
  }
  const q = (a) => `p50 ${pct(a, 0.5).toFixed(0)} p95 ${pct(a, 0.95).toFixed(0)} max ${Math.max(...a).toFixed(0)} (n=${a.length})`;
  console.log(`\nmy pose echoed back (up + relay + down): ${q(echo)} ms; never echoed: ${echoSent.size}`);
  console.log(`a read-only line answered ("life"): ${q(lifeLat)} ms`);
  console.log(`others' poses late by (vs the best seen): ${q(lateBy.map((d) => d - minD))} ms`);
  ws.close();
  setTimeout(() => process.exit(0), 200);
}, 8000 + secs * 1000);
