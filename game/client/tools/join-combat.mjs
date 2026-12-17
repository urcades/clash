// Node 24. Start a fresh disposable local Shellshock server for each run.
// PORT=8094 node game/client/tools/join-combat.mjs [--old] [--fourth] [--no-join]
// --old expects a45529a's five-bot default and mimics its browser retry.
// Neither version writes tuning. Use --fourth to start with three humans,
// or --no-join to measure the same burst with no arriving player.
// --plain keeps the current join policy while disabling packed voxels.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

globalThis.window = globalThis;
await import("../dm.js");
await import("../net.js");
const { Dm, Net } = window;
const flags = process.argv.slice(2);
for (const flag of flags) assert.ok(["--old", "--fourth", "--no-join", "--plain"].includes(flag), flag);
const old = flags.includes("--old"), control = flags.includes("--no-join");
const packed = !old && !flags.includes("--plain");
const humans = flags.includes("--fourth") ? 3 : 2;
const expected = Math.min(6, humans + (old ? 5 : 3));
const port = Number(process.env.PORT || 8090);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const host = "127.0.0.1:" + port;
const now = () => performance.now();
const ms = n => Math.round(n * 10) / 10;
const windowMs = 6000;
const players = [], errors = [], attempts = [], poses = [], fired = [], shot = [];
const triggers = new Map(), contacts = new Map();
let start, lastPose, changed = 0;

async function seat(name, log = false) {
  const who = name + Date.now();
  const url = "http://" + host + Dm.joinUrl({ name, gunsKit: 5 }, who, true);
  const signal = AbortSignal.timeout(15000);
  let retry = old ? 3000 : 100;
  for (;;) {
    const t = now();
    const res = await fetch(url, { signal, redirect: "error" });
    const body = await res.text();
    const wait = body.startsWith("dm wait:");
    if (log) attempts.push({ status: wait ? "wait" : res.status, ms: ms(now() - t) });
    if (wait) {
      await sleep(retry, undefined, { signal });
      if (!old) retry = Math.min(1000, 2 * retry);
      continue;
    }
    assert.ok(res.ok, body);
    const p = Dm.joined(body);
    assert.ok(p, body);
    const foot = p.pos.map(x => Math.round(x * 1000));
    return { who, id: p.id, foot, pose: [...foot, Math.round(p.yaw * 1000), ...Array(38).fill(0)] };
  }
}

const initial = await Promise.all(["first", "second", "third"].slice(0, humans).map(name => seat(name)));
const [shooter, target] = initial;
function connect(p) {
  players.push(p);
  const ws = p.ws = new WebSocket("ws://" + host + "/ws?dm=" + p.who + "&mode=guns" + (packed ? "&vox=1" : ""));
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    ws.send("arrows~");
    ws.send("items");
    const pose = "dm-at " + p.pose.join(" ");
    p.timer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(pose); }, 33);
  };
  ws.onerror = () => errors.push("socket error for " + p.who);
  ws.onmessage = ({ data }) => {
    const t = now();
    const measuring = start !== undefined && t - start <= windowMs;
    if (typeof data !== "string") {
      if (!measuring) return;
      const view = new DataView(data);
      if (p === shooter && view.getUint8(0) === 7) {
        if (lastPose !== undefined) poses.push(t - lastPose);
        lastPose = t;
      }
      if (p === target && (view.getUint8(0) & 127) === 2 && view.getUint32(1, true) === target.id) changed++;
      return;
    }
    const [kind, line] = data.split("\n", 2);
    if (kind === "dm-ping") ws.send("dm-pong " + line);
    if (kind === "error") errors.push(data.trim());
    if (kind === "floor") p.ready ??= t;
    if (p !== shooter) return;
    if (kind === "dm") p.roster = [...Net.decode(data).roster.values()];
    if (kind === "floor" && start === undefined) p.arrows = Net.decode(data).arrows;
    if (kind === "holds") {
      p.gun = data.split("\n").map(s => s.split(" ")).find(a => +a[0] === p.id && a[3] === "rifle")?.[2];
    }
    if (measuring && (kind === "fired" || kind === "shot")) {
      const id = +line.split(" ", 1)[0];
      const sent = kind === "fired" ? triggers : contacts;
      if (sent.has(id)) {
        (kind === "fired" ? fired : shot).push(t - sent.get(id));
        sent.delete(id);
      }
    }
  };
}

// Same synthetic contact path and 850 m/s flight as match-latency.mjs.
// Contact latency starts when we submit the path, after the flight.
async function shoot(round, i) {
  const from = shooter.foot.map((x, k) => k === 1 ? x + 1250 : x);
  const aim = target.foot.map((x, k) => k === 1 ? x + 1050 + i * 15 : x);
  const d = aim.map((x, k) => x - from[k]), distance = Math.hypot(...d);
  const unit = d.map(x => x / distance);
  triggers.set(round, now());
  shooter.ws.send(["fire", shooter.id, round, ...from, ...unit.map(v => Math.round(v * 1000)), 0, 0, 0].join(" "));
  await sleep(Math.ceil(distance / 850));
  const at = mm => aim.map((x, k) => Math.round(x + unit[k] * mm));
  const path = [];
  for (let j = -4; j <= 4; j++) path.push(...at(j * 100 - 15), ...at(j * 100));
  contacts.set(round, now());
  shooter.ws.send(["shot", round, shooter.id, "rifle-round", "shot", "point", 0, 0, 1, 9, ...path, 1, target.id, "A", ...target.pose].join(" "));
}

function summary(samples) {
  samples.sort((a, b) => a - b);
  const pct = q => samples.length ? ms(samples[Math.ceil(samples.length * q) - 1]) : null;
  return { n: samples.length, p50: pct(.5), p95: pct(.95), max: pct(1) };
}

try {
  initial.forEach(connect);
  const warmup = now();
  while (initial.some(p => !p.ready) || shooter.roster?.length !== expected || now() - warmup < 1000) {
    assert.ok(now() - warmup < 30000, "waiting for inventories and roster " + JSON.stringify(shooter.roster));
    await sleep(25);
  }
  const roster = shooter.roster;
  assert.equal(roster.filter(name => /^Bot \d+$/.test(name)).length, expected - humans);
  const rounds = [...shooter.arrows].filter(([, a]) => a.kind === "quiver" && a.bow === +shooter.gun && a.slot < 30)
    .sort((a, b) => a[1].slot - b[1].slot).slice(0, 12);
  assert.equal(rounds.length, 12);
  let joining, began, admissionMs, arrival;
  start = now();
  for (const [i, [round]] of rounds.entries()) {
    if (!control && i === 1) {
      began = now();
      joining = seat(humans === 2 ? "third" : "fourth", true).then(p => {
        admissionMs = ms(now() - began);
        arrival = p;
        connect(p);
      }).catch(e => errors.push(String(e)));
      await sleep(15);
    }
    const t = now();
    await shoot(round, i);
    await sleep(Math.max(0, 110 - (now() - t)));
  }
  await sleep(Math.max(0, windowMs - (now() - start)));
  // Continue waiting for a late admission without extending combat sampling.
  await joining;
  console.log(JSON.stringify({
    old, packed, control, humans, roster, windowMs, attempts, admissionMs,
    firstInventoryMs: arrival?.ready ? ms(arrival.ready - began) : null,
    poses: summary(poses), fired: summary(fired), shot: summary(shot), changed, errors,
  }));
  assert.deepEqual(errors, []);
  assert.ok(control || arrival?.ready, "new inventory missed the observation window");
  assert.ok(poses.length > 30 && changed > 0, "missing poses or target voxel changes");
  assert.equal(fired.length, 12);
  assert.equal(shot.length, 12);
} finally {
  for (const p of players) {
    clearInterval(p.timer);
    p.ws.close();
  }
}
