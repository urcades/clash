// Two to six stationary clients against a disposable Linux server. Run via shellshock.sh.
// CPU and bot thread counters come from the server process, excluding this client.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { getPriority, setPriority } from "node:os";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const pid = process.env.SERVER_PID, bots = +process.env.BOTS, kind = +process.env.KIND;
const directory = `/proc/${pid}/task/`;
function usage() {
  const bot = {}, runQueue = {};
  const ticks = readFileSync(`/proc/${pid}/stat`, "utf8").split(" ");
  for (const tid of readdirSync(directory)) {
    const path = directory + tid + "/";
    try {
      const [cpu, waiting] = readFileSync(path + "schedstat", "utf8").trim().split(/\s+/).map(Number);
      runQueue[tid] = waiting / 1e6;
      if (readFileSync(path + "comm", "utf8").startsWith("bots ")) bot[tid] = cpu / 1e6;
    } catch (e) {
      if (e.code !== "ENOENT") throw e; // A thread exited during sampling.
    }
  }
  return { cpu: Number(ticks[13]) + Number(ticks[14]), bot, runQueue, at: performance.now() };
}
// Optional loopback scheduling probe. Lower only the dedicated bot simulation
// threads, never the server handling their inputs or the reader threads.
function botPriority(nice, apply = false) {
  const hosts = readdirSync(directory).filter(id => {
    try { return /^bots [0-9]+$/.test(readFileSync(directory + id + "/comm", "utf8").trim()); }
    catch (e) { if (e.code !== "ENOENT") throw e; return false; }
  }).map(Number);
  assert.ok(hosts.length > 0);
  for (const tid of hosts) {
    if (apply && nice) setPriority(tid, nice);
    assert.equal(getPriority(tid), nice);
  }
  return hosts.join(",");
}
// Optional shared cgroup v2 counter. It includes other tasks in this
// environment, so do not attribute the whole interval to this match.
function throttleCount() {
  try {
    const text = readFileSync("/sys/fs/cgroup/cpu.stat", "utf8");
    const count = /^nr_throttled (\d+)$/m.exec(text);
    if (count) return +count[1];
  } catch (e) {
    if (e.code !== "ENOENT" && e.code !== "EACCES") throw e;
  }
}
let weather;
globalThis.window = globalThis;
await import("../../game/client/dm.js");
await import("../../game/client/net.js");
const { Dm, Net } = window;
const humans = Number(process.env.HUMANS || 2), expected = humans + bots;
assert.ok(Number.isInteger(humans) && humans >= 2 && expected <= 6, "use 2 to 6 humans and at most six players total");
const port = Number(process.env.PORT || 8090);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const host = "127.0.0.1:" + port;
const now = () => performance.now();
const ms = n => Math.round(n * 10) / 10;
const windowMs = +(process.env.WINDOW_MS || 5500);
const players = [], errors = [], poses = [], fired = [], shot = [];
const triggers = new Map(), contacts = new Map();
const triggerTimes = new Map(), confirmation = [];
const lastAnswered = { fired: -Infinity, shot: -Infinity };
const trace = process.env.CLASH_TRACE_ROUNDS === "1" ? new Map() : null;
const us = ms => Math.round(ms * 1000);
let start, lastPose, changed = 0;
const botIds = new Set(), lastBotPose = new Map(), botGaps = [];
let firstContact, firstChangeMs;
let initialFloorBytes, initialArrows, floorBytes = 0, floorCount = 0, ammoBytes = 0, ammoCount = 0;
const cadence = Number(process.env.CADENCE_MS || 0);
assert.ok(Number.isInteger(cadence) && (cadence === 0 || cadence >= 83));

// Positive control for a refused second trigger. Only the disposable
// tracing client can introduce a one-off pause before the first send.
const firstDelay = Number(process.env.CLASH_FIRST_SEND_PAUSE_MS || 0);
assert.ok(Number.isInteger(firstDelay) && (firstDelay === 0 ||
  (trace && firstDelay > 0 && firstDelay < cadence)));

async function seat(name) {
  const who = process.env.FIXED_SEATS === "1" ? name : name + Date.now();
  const url = "http://" + host + Dm.joinUrl({ name, gunsKit: 5 }, who, true);
  const signal = AbortSignal.timeout(15000);
  let retry = 100;
  for (;;) {
    const res = await fetch(url, { signal, redirect: "error" });
    const body = await res.text();
    const wait = body.startsWith("dm wait:");
    if (wait) {
      await sleep(retry, undefined, { signal });
      retry = Math.min(1000, 2 * retry);
      continue;
    }
    assert.ok(res.ok, body);
    const p = Dm.joined(body);
    assert.ok(p, body);
    const foot = p.pos.map(x => Math.round(x * 1000));
    return { who, id: p.id, foot, pose: [...foot, Math.round(p.yaw * 1000), ...Array(38).fill(0)] };
  }
}

const names = ["first", "second", "third", "fourth", "fifth", "sixth"];
const initial = await Promise.all(names.slice(0, humans).map(name => seat(name)));
const [shooter, target] = initial;
// For a quiet compatibility check, collect both negotiated formats from
// one match. Leave the timed launcher on the normal client path.
const checkFloor = process.env.CHECK_FLOOR === "1";
function connect(p) {
  players.push(p);
  const layout = checkFloor && p === target ? "" : "&quivers=1";
  const ws = p.ws = new WebSocket("ws://" + host + "/ws?dm=" + p.who + "&mode=guns&vox=1" + layout);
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
        if (bots) for (const { body } of Dm.decode(view).bodies) {
          if (!botIds.has(body)) continue;
          if (lastBotPose.has(body)) botGaps.push(t - lastBotPose.get(body));
          lastBotPose.set(body, t);
        }
      }
      if ((view.getUint8(0) & 127) === 2 && view.getUint32(1, true) === target.id) {
        if (p === target) changed++;
        // Changes carry a body ID, not a round ID. With bots, another
        // attacker can also cause this first visible state update.
        if (p === shooter && firstContact !== undefined) firstChangeMs ??= t - firstContact;
      }
      return;
    }
    const [kind, line] = data.split("\n", 2);
    if (p === shooter && kind === "weather") weather = line;
    if (kind === "dm-ping") ws.send("dm-pong " + line);
    if (kind === "error") {
      errors.push(data.trim());
      if (trace && p === shooter) {
        // Only attribute errors naming an item. Other errors stay in the
        // ordinary run report, never guessed from the next pending ID.
        const match = /^(?:fire: body (\d+): round (\d+):|shot: arrow (\d+)\b)/.exec(line);
        if (match && (!match[1] || +match[1] === p.id)) {
          const sample = trace.get(+(match[2] || match[3]));
          const name = match[2] ? "fire" : "shot";
          if (sample) {
            sample[name + "_error"] = line;
            sample[name + "_error_us"] = us(t - start);
          }
        }
      }
    }
    if (kind === "floor") {
      p.ready ??= t;
      if (checkFloor && start === undefined) p.floor = data;
    }
    if (p !== shooter) return;
    if (kind === "dm") {
      const { roster } = Net.decode(data);
      p.roster = [...roster.values()];
      botIds.clear();
      for (const [id, name] of roster) if (/^Bot \d+$/.test(name)) botIds.add(id);
    }
    // Count application bytes on one connection, before WebSocket compression.
    if (kind === "floor" && start === undefined) {
      p.arrows = Net.decode(data).arrows;
      initialFloorBytes ??= Buffer.byteLength(data);
      initialArrows ??= p.arrows.size;
    }
    if (measuring && kind === "floor") { floorBytes += Buffer.byteLength(data); floorCount++; }
    if (measuring && kind === "arrows~") { ammoBytes += Buffer.byteLength(data); ammoCount++; }
    if (kind === "holds") {
      p.gun = data.split("\n").map(s => s.split(" ")).find(a => +a[0] === p.id && a[3] === "rifle")?.[2];
    }
    if (measuring && (kind === "fired" || kind === "shot")) {
      const id = +line.split(" ", 1)[0];
      const sent = kind === "fired" ? triggers : contacts;
      if (sent.has(id)) {
        // A missing reply is not a reversal. A later reply to an earlier
        // request still trips this check even if other replies were lost.
        if (sent.get(id) < lastAnswered[kind]) errors.push("out-of-order " + kind);
        lastAnswered[kind] = Math.max(lastAnswered[kind], sent.get(id));
        if (trace) trace.get(id)[kind + "_us"] = us(t - start);
        (kind === "fired" ? fired : shot).push(t - sent.get(id));
        if (kind === "shot") confirmation.push(t - triggerTimes.get(id));
        sent.delete(id);
      }
    }
  };
}

// Synthetic nine-sample contact path after 850 m/s flight.
// Contact latency starts when we submit the path, after the flight.
async function shoot(round, i) {
  const from = shooter.foot.map((x, k) => k === 1 ? x + 1250 : x);
  const aim = target.foot.map((x, k) => k === 1 ? x + Number(process.env.HEIGHT_MM || 1050) + i * 15 : x);
  const d = aim.map((x, k) => x - from[k]), distance = Math.hypot(...d);
  const unit = d.map(x => x / distance);
  const sent = now();
  triggers.set(round, sent);
  triggerTimes.set(round, sent);
  const fire = ["fire", shooter.id, round, ...from, ...unit.map(v => Math.round(v * 1000)), 0, 0, 0].join(" ");
  if (trace) {
    if (i === 0 && firstDelay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, firstDelay);
    const bufferedBefore = shooter.ws.bufferedAmount;
    const send = now();
    shooter.ws.send(fire);
    const end = now();
    trace.set(round, {
      body: shooter.id, round, trigger_us: us(sent - start), send_us: us(send - start),
      send_end_us: us(end - start), buffered_before: bufferedBefore, buffered_after: shooter.ws.bufferedAmount,
    });
  } else shooter.ws.send(fire);
  await sleep(Math.ceil(distance / 850));
  const at = mm => aim.map((x, k) => Math.round(x + unit[k] * mm));
  const path = [];
  for (let j = -4; j <= 4; j++) path.push(...at(j * 100 - 15), ...at(j * 100));
  const contact = now();
  firstContact ??= contact;
  contacts.set(round, contact);
  if (trace) trace.get(round).contact_us = us(contact - start);
  shooter.ws.send(["shot", round, shooter.id, "rifle-round", "shot", "point", 0, 0, 1, 9, ...path, 1, target.id, "A", ...target.pose].join(" "));
}

function summary(samples) {
  samples = [...samples].sort((a, b) => a - b);
  const pct = q => samples.length ? ms(samples[Math.ceil(samples.length * q) - 1]) : null;
  return { n: samples.length, p50: pct(.5), p95: pct(.95), max: pct(1) };
}

try {
  initial.forEach(connect);
  const warmup = now();
  while (initial.some(p => !p.ready) || shooter.roster?.length !== expected || now() - warmup < Number(process.env.WARMUP_MS || 3800)) {
    assert.ok(now() - warmup < 30000, "waiting for inventories and roster " + JSON.stringify(shooter.roster));
    await sleep(25);
  }
  if (checkFloor) {
    assert.ok(!bots && process.env.QUIET === "1", "check inventories in a quiet match without bots");
    assert.deepEqual(Net.decode(shooter.floor), Net.decode(target.floor));
    assert.ok(shooter.floor.length < target.floor.length, "compact inventory expected");
    for (const [p, name] of [[shooter, "compact"], [target, "legacy"]]) {
      writeFileSync(process.env.FLOOR_DIR + "/" + name + ".txt", p.floor, { flag: "wx" });
    }
  }
  const roster = shooter.roster;
  // volley.py retains the first assertion line even when setup fails before
  // there is a JSON result. Distinguish a missing bot from missing ammunition.
  const present = roster.filter(name => /^Bot \d+$/.test(name)).length;
  assert.equal(present, expected - humans, `expected ${expected - humans} bots, found ${present}`);
  const rounds = [...shooter.arrows].filter(([, a]) => a.kind === "quiver" && a.bow === +shooter.gun && a.slot < 30)
    .sort((a, b) => a[1].slot - b[1].slot).slice(0, 12);
  assert.equal(rounds.length, 12, `expected 12 rounds for rifle ${shooter.gun}, found ${rounds.length}`);
  assert.equal(Number(weather.split(" ")[0]),kind,weather);
  const nice = process.env.BOT_NICE;
  const hosts = nice === undefined ? null : botPriority(+nice, true);
  const throttled = throttleCount();
  const u = usage();
  start = now();
  const pending = [];
  for (const [i, [round]] of (process.env.QUIET === "1" ? [] : rounds).entries()) {
    const t = now();
    // Preserve the historical serial flight by default. An explicit cadence
    // can put a second round in the air before the first has landed.
    if (cadence) pending.push(shoot(round, i));
    else await shoot(round, i);
    await sleep(Math.max(0, (cadence || 110) - (now() - t)));
  }
  await Promise.all(pending);
  await sleep(Math.max(0, windowMs - (now() - start)));
  const v = usage(), elapsed = v.at - u.at;
  if (hosts !== null) assert.equal(botPriority(+nice), hosts);
  const after = throttleCount();
  const triggersAt = [...triggerTimes.values()];
  const gaps = triggersAt.slice(1).map((t, i) => t - triggersAt[i]);
  const botMs = Object.keys(v.bot).map(t => v.bot[t] - (u.bot[t] || 0));
  // Linux counts time runnable but waiting for a CPU, separately for
  // each task. Only compare threads present at both observation points.
  const queueMs = Object.keys(v.runQueue).filter(t => t in u.runQueue)
    .map(t => v.runQueue[t] - u.runQueue[t]);
  const cpuPct = (v.cpu - u.cpu) * 100000 / (+process.env.HZ * elapsed);
  console.log(JSON.stringify({
    humans, bots, kind, weather, cpuPct, botMs, wallMs: elapsed, height: +process.env.HEIGHT_MM,
    triggerGapMs: summary(gaps), secondTriggerGapMs: gaps[0],
    firstSendPauseMs: firstDelay || undefined,
    roundTrace: trace ? [...trace.values()] : undefined,
    throttleCount: after === undefined || throttled === undefined ? undefined : after - throttled,
    runQueue: { totalMs: queueMs.reduce((a, b) => a + b, 0), ...summary(queueMs) },
    startPoses: initial.map(p => [p.id, ...p.pose.slice(0, 4)]),
    botPoseGapMs: summary(botGaps), botBodies: lastBotPose.size,
    initialFloorBytes, initialArrows, floorBytes, floorCount, ammoBytes, ammoCount,
    roster, errors: errors.slice(0, 4), changed, firstChangeMs, fired, shot, confirmation,
    shotMs: summary(shot), confirmationMs: summary(confirmation), firedMs: summary(fired), poseGapMs: summary(poses),
  }));
  assert.deepEqual(errors, []);
  assert.ok(poses.length > 30 && (process.env.QUIET === "1" || changed > 0), "missing poses or target voxel changes");
  assert.equal(fired.length, process.env.QUIET === "1" ? 0 : 12);
  assert.equal(shot.length, process.env.QUIET === "1" ? 0 : 12);
  assert.ok(confirmation.every(Number.isFinite));
} finally {
  for (const p of players) {
    clearInterval(p.timer);
    p.ws.close();
  }
}
