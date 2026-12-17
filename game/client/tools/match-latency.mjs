// Node 24. Run against a fresh, disposable local server. Two stationary
// clients and the real bots. Measures protocol latency, not rendering time.
// Use --legacy to compare an older build, --melee for pose delivery only.
// --no-bots writes dm.bots=0 to this local match. Use a disposable store.
// --no-bots --vox compares a patched shooter with a full-update target
// in the same burst, then checks reconstructed armour against a new snapshot.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { load } from "../test/load.mjs";

const { Net, Dm, Gun } = load(["dm.js", "net.js", "gun.js"]);
const guns = !process.argv.includes("--melee"), delta = !process.argv.includes("--legacy");
const noBots = process.argv.includes("--no-bots");
const host = "127.0.0.1:" + (process.env.PORT || 8090);
const vox = process.argv.includes("--vox");
if (vox) assert.ok(guns && noBots && delta, "use --vox with --no-bots on a current Shellshock server");
const now = () => performance.now();
const times = { warmup: [], poses: [], fired: [], inventory: [], shot: [] };
const fired = new Map(), ammo = new Map(), hits = new Map(), errors = [];
let bytes = 0, patches = 0, measuring = false, lastPose, changed = 0;

async function seat(name) {
  const who = name + Date.now();
  let res, text;
  const deadline = now() + 12000;
  do {
    res = await fetch("http://" + host + Dm.joinUrl({ name, kit: 4, gunsKit: 5 }, who, guns));
    text = await res.text();
    if (!text.startsWith("dm wait:")) break;
    await sleep(300);
  } while (now() < deadline);
  assert.ok(res.ok, text);
  const player = Dm.joined(text);
  assert.ok(player);
  const foot = player.pos.map(v => Math.round(v * 1000));
  return { who, id: player.id, foot, pose: [...foot, Math.round(player.yaw * 1000), ...Array(38).fill(0)] };
}

const [shooter, target] = await Promise.all([seat("first"), seat("second")]);
function record(map, id, bucket) {
  if (map.has(id)) {
    times[bucket].push(now() - map.get(id));
    map.delete(id);
  }
}
// Count incoming binary payloads on each socket between warmup and
// resync. WebSocket compression and headers are outside this measurement.
// The same shots damage the same target on both streams.
const items = new Map(), patched = new Set(), armour = new Set();
let checking = false;
function trackVoxels(p, data, kind) {
  if (measuring) {
    const row = p.byKind[kind] ??= { frames: 0, bytes: 0, armourBytes: 0 };
    row.frames++;
    row.bytes += data.byteLength;
  }
  if (![5, 133, 136, 9].includes(kind)) return;
  const msg = Net.decode(data);
  assert.ok(msg, `could not decode binary kind ${kind}`);
  if (measuring && armour.has(msg.item)) p.byKind[kind].armourBytes += data.byteLength;
  if (p === target) {
    assert.equal(kind, 5, "plain target received a negotiated item frame");
    return;
  }
  if (msg.type === "itemPatch") {
    const prev = items.get(msg.item);
    assert.ok(prev, `missing item ${msg.item} baseline`);
    const next = Net.applyItemPatch(prev, msg);
    assert.ok(next, `item ${msg.item} patch does not match epoch ${prev.epoch}`);
    items.set(msg.item, next);
    if (measuring && armour.has(msg.item)) patched.add(msg.item);
  } else {
    assert.equal(msg.type, "itemVoxels");
    // Only verify items whose final state came from a patch. A later full
    // frame could conceal a bad reconstruction.
    if (measuring) patched.delete(msg.item);
    items.set(msg.item, { cells: msg.voxels, keys: msg.keys, epoch: msg.epoch });
    if (checking) shooter.fresh.add(msg.item);
  }
}

function connect(p) {
  p.byKind = {};
  const mode = (guns ? "&mode=guns" : "") + (vox && p === shooter ? "&vox=1" : "");
  const ws = p.ws = new WebSocket("ws://" + host + "/ws?dm=" + p.who + mode);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    if (p === shooter && noBots) ws.send("set dm.bots 0");
    if (delta) ws.send("arrows~");
    ws.send("items");
    p.timer = setInterval(() => ws.send("dm-at " + p.pose.join(" ")), 33);
  };
  ws.onmessage = ({ data }) => {
    if (typeof data !== "string") {
      const v = new DataView(data);
      if (vox) trackVoxels(p, data, v.getUint8(0));
      if (p === shooter && v.getUint8(0) === 7) {
        const t = now();
        if (lastPose) (measuring ? times.poses : times.warmup).push(t - lastPose);
        lastPose = t;
      }
      if (measuring && p === target && v.getUint8(0) === 2 && v.getUint32(1, true) === target.id) changed++;
      return;
    }
    const kind = data.split("\n", 1)[0];
    if (kind === "dm") p.roster = data.trim().split("\n").slice(1);
    if (kind === "dm-ping") ws.send("dm-pong " + data.split("\n")[1]);
    if (kind === "error") errors.push(data.trim());
    if (kind === "floor") p.ready = true;
    if (p !== shooter) return;
    if (kind === "holds") {
      p.gun = data.split("\n").map(s => s.split(" ")).find(a => +a[0] === p.id && a[3] === "rifle")?.[2];
    }
    if (kind === "fired" || kind === "shot") record(kind === "shot" ? hits : fired, +data.split(/\s+/)[1], kind);
    if (kind !== "floor" && kind !== "arrows~") return;
    const msg = Net.decode(data);
    if (measuring) {
      bytes += Buffer.byteLength(data);
      if (msg.type === "ammo") patches++;
    }
    for (const [id, a] of msg.arrows) {
      if (a.kind === "flying") record(ammo, id, "inventory");
    }
    if (kind === "floor") {
      p.arrows = msg.arrows;
      if (vox && !measuring && !checking) {
        armour.clear();
        for (const { item } of msg.armour.get(target.id) || []) armour.add(item);
      }
      p.resync?.();
    } else {
      Gun.applyAmmo(p.arrows, new Map(), msg);
    }
  };
}

// Synthetic contact paths isolate authoritative strike processing from
// the browser's collision detection. Neither client moves from its spawn.
async function shoot(round, i) {
  const from = shooter.foot.map((x, k) => k === 1 ? x + 1250 : x);
  const aim = target.foot.map((x, k) => k === 1 ? x + 1050 + i * 15 : x);
  const d = aim.map((x, k) => x - from[k]), distance = Math.hypot(...d);
  const unit = d.map(x => x / distance);
  fired.set(round, now());
  ammo.set(round, now());
  shooter.ws.send(["fire", shooter.id, round, ...from, ...unit.map(v => Math.round(v * 1000)), 0, 0, 0].join(" "));
  await sleep(Math.ceil(distance / 850));
  const at = mm => aim.map((x, k) => Math.round(x + unit[k] * mm));
  const path = [];
  for (let j = -4; j <= 4; j++) path.push(...at(j * 100 - 15), ...at(j * 100));
  hits.set(round, now());
  shooter.ws.send(["shot", round, shooter.id, "rifle-round", "shot", "point", 0, 0, 1, 9, ...path, 1, target.id, "A", ...target.pose].join(" "));
}

try {
  connect(shooter);
  connect(target);
  const start = now();
  while (!shooter.ready || !target.ready || now() - start < 1500 ||
      (noBots && (shooter.roster?.length !== 2 || target.roster?.length !== 2))) {
    assert.ok(now() - start < 30000, "waiting for floor and roster");
    await sleep(25);
  }
  lastPose = undefined;
  measuring = true;
  if (guns) {
    const rounds = [...shooter.arrows].filter(([, a]) => a.kind === "quiver" && a.bow === +shooter.gun && a.slot < 30)
      .sort((a, b) => a[1].slot - b[1].slot).slice(0, 12);
    assert.equal(rounds.length, 12);
    for (const [i, [round]] of rounds.entries()) {
      const t = now();
      await shoot(round, i);
      await sleep(Math.max(0, 110 - (now() - t)));
    }
  }
  await sleep(1500);
  measuring = false;
  if (guns && noBots && delta) {
    // After the burst, compare the browser's reconstructed state with a
    // fresh server snapshot. Exclude this explicit resync from the metrics.
    const before = new Map(shooter.arrows);
    const expected = new Map();
    if (vox) {
      console.log("Binary payload bytes after decompression, excluding headers, initial sync and resync.");
      console.log("armourBytes counts items worn by the target at burst start.");
      console.log("shooter (vox=1)", shooter.byKind);
      console.log("target (full updates)", target.byKind);
      assert.ok(patched.size, "no target armour ended the burst with a patch");
      for (const id of patched) expected.set(id, items.get(id));
      shooter.fresh = new Set();
      checking = true;
    }
    const synced = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("inventory resync timed out")), 5000);
      shooter.resync = () => { clearTimeout(timer); resolve(); };
    });
    shooter.ws.send("items");
    await synced;
    assert.deepEqual(new Map(shooter.arrows), before);
    if (vox) {
      for (const [id, prior] of expected) {
        assert.ok(shooter.fresh.has(id), `item ${id} missing from resync`);
        const fresh = items.get(id);
        assert.deepEqual(prior.keys, fresh.keys, `voxel keys differ for armour ${id}`);
        assert.deepEqual(prior.cells, fresh.cells, `voxel cells differ for armour ${id}`);
      }
      console.log("Patched armour items matching resync:", expected.size);
    }
  }
  for (const [key, samples] of Object.entries(times)) {
    if (!samples.length) continue;
    samples.sort((a, b) => a - b);
    const pct = q => samples[Math.ceil(samples.length * q) - 1].toFixed(1);
    console.log(key, samples.length, "p50", pct(.5), "p95", pct(.95), "max", pct(1), "ms");
  }
  console.log({ bytes, patches, changed, errors });
  assert.ok(times.poses.length > 30);
  assert.deepEqual(errors, []);
  if (guns) {
    assert.equal(times.fired.length, 12);
    assert.equal(times.shot.length, 12);
    if (delta) assert.ok(patches > 0);
    assert.ok(changed > 0, "no voxel updates reached the target");
  }
} finally {
  for (const p of [shooter, target]) {
    clearInterval(p.timer);
    p.ws?.close();
  }
}
