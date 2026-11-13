import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["blood.js"]);
const { Blood } = window;

const K = Blood.knobs(); // the brief's defaults
const wound = (over = {}) => ({
  body: 2, seq: 1, part: 1, cell: [0, 0, 0], out: [0, 0, 1000], size: 12, cls: 2, severed: false, atMs: 5000, ...over,
});
const PEAK_AGE = 1000 / (4 * 1.2); // ms: the first crest of the 1.2 Hz pulse

// A placeWound that puts every wound at `at`, facing `dir`, still.
const fixed = (at, dir, vel = [0, 0, 0]) => () => ({ p: at.slice(), d: dir.slice(), v: vel.slice() });

// Runs a state for `seconds` at 60 fps from `t0` ms: steps the drops
// against `hit`, then emits. Returns every landing.
function run(state, seconds, place, hit, knobs = K, t0 = 0) {
  const dt = 1 / 60, out = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const now = t0 + i * dt * 1000;
    out.push(...Blood.step(state, dt, hit));
    Blood.emit(state, dt, now, place, knobs);
  }
  return out;
}
// Steps until no drop is left (at most 4 s), collecting landings.
function settle(state, hit) {
  const out = [];
  for (let i = 0; i < 240 && Blood.drops(state).count; i++) out.push(...Blood.step(state, 1 / 60, hit));
  return out;
}

test("a_spray_starts_higher_than_a_spurt_than_a_drip", () => {
  for (const age of [0, PEAK_AGE]) {
    const drip = Blood.rate(wound({ cls: 0 }), age, false, K);
    const spurt = Blood.rate(wound({ cls: 1 }), age, false, K);
    const spray = Blood.rate(wound({ cls: 2 }), age, false, K);
    assert.ok(spray > spurt && spurt > drip, `${age}: ${spray} ${spurt} ${drip}`);
  }
  // at the crest: the class peaks × size, here full size
  assert.ok(Math.abs(Blood.rate(wound({ cls: 2 }), PEAK_AGE, false, K) - 120 * Math.exp(-PEAK_AGE / 6000)) < 1e-6);
  // a small wound is smaller, in proportion
  const small = Blood.rate(wound({ cls: 2, size: 3 }), PEAK_AGE, false, K);
  assert.ok(Math.abs(small - 30 * Math.exp(-PEAK_AGE / 6000)) < 1e-6, String(small));
  // the rate knob scales it
  assert.ok(Math.abs(Blood.rate(wound({ cls: 2 }), PEAK_AGE, false, { ...K, rate: 2 }) - 240 * Math.exp(-PEAK_AGE / 6000)) < 1e-6);
});

test("rate_falls_to_the_drip_floor_on_a_body_and_to_zero_on_a_piece", () => {
  for (const cls of [0, 1, 2]) {
    const w = wound({ cls });
    // the envelope (sampled at the crests) never rises
    let last = Infinity;
    for (let k = 0; k < 60; k++) {
      const age = PEAK_AGE + (k * 1000) / 1.2;
      const r = Blood.rate(w, age, false, K);
      assert.ok(r <= last + 1e-9, `class ${cls} at ${age}`);
      last = r;
    }
    assert.equal(Blood.rate(w, 60000, false, K), 1.5);
    assert.equal(Blood.rate(w, Infinity, false, K), 1.5); // an old wound: at its floor
    assert.ok(Blood.rate(w, PEAK_AGE, true, K) > 0);
    assert.ok(Blood.rate(w, 3000, true, K) < Blood.rate(w, 1000, true, K) || cls > 0);
    assert.equal(Blood.rate(w, 4000, true, K), 0);
    assert.equal(Blood.rate(w, 9000, true, K), 0);
    assert.equal(Blood.rate(w, Infinity, true, K), 0); // an old piece: dry
  }
  // the knobs move the floor and the times
  const k2 = { ...K, drip: 0.5, piece_dry_ms: 1000, fade_ms: 1000 };
  assert.equal(Blood.rate(wound(), 30000, false, k2), 0.5);
  assert.equal(Blood.rate(wound(), 1000, true, k2), 0);
});

test("spray_pulses", () => {
  // over one second at 1 ms: spray and spurt swing at 1.2 Hz down to 0.35
  // of their crest; a drip does not
  for (const cls of [1, 2]) {
    const w = wound({ cls, size: 12 });
    const rs = [];
    for (let t = 0; t < 1000; t++) rs.push(Blood.rate(w, t, false, K) / Math.exp(-t / 6000));
    const peak = Math.max(...rs), low = Math.min(...rs);
    assert.ok(Math.abs(low / peak - 0.35) < 0.01, `${cls}: ${low / peak}`);
    // crests 1/1.2 s apart
    const crest = rs.indexOf(peak);
    assert.ok(Math.abs(crest - PEAK_AGE) <= 1, String(crest));
    assert.ok(Blood.rate(w, PEAK_AGE + 1000 / 1.2, false, K) > 0.95 * peak * Math.exp(-(PEAK_AGE + 833) / 6000));
  }
  const drip = wound({ cls: 0 });
  let last = Infinity;
  for (let t = 0; t < 1000; t += 10) {
    const r = Blood.rate(drip, t, false, K);
    assert.ok(r <= last);
    last = r;
  }
});

test("drops_fall_and_land_on_the_floor", () => {
  const state = Blood.create({ seed: 7 });
  Blood.wounds(state, new Map([["2:1", wound({ cls: 1 })]]), 0); // the first frame: old
  Blood.wounds(state, new Map([["2:1", wound({ cls: 1 }), ], ["2:2", wound({ cls: 1, seq: 2 })]]), 0);
  const place = fixed([0, 1, 0], [0, 0, 1]);
  const landings = run(state, 0.5, place, Blood.arenaHit);
  assert.ok(Blood.drops(state).count > 0, "drops in the air");
  landings.push(...settle(state, Blood.arenaHit));
  assert.equal(Blood.drops(state).count, 0, "every drop landed");
  assert.ok(landings.length > 10, String(landings.length));
  for (const l of landings) {
    assert.equal(l.kind, "floor");
    assert.equal(l.surface, 0);
    assert.ok(Math.abs(l.point[1]) <= 0.001, String(l.point));
    assert.equal(l.u, Math.floor((l.point[0] * 1000) / 20));
    assert.equal(l.v, Math.floor((l.point[2] * 1000) / 20));
  }
  // they are queued for the painter, and handed out once
  assert.equal(Blood.takeLandings(state).length, landings.length);
  assert.equal(Blood.takeLandings(state).length, 0);
});

test("a_spray_reaches_further_than_a_drip", () => {
  const mean = (cls) => {
    const state = Blood.create({ seed: 3 });
    Blood.wounds(state, new Map(), 0);
    Blood.wounds(state, new Map([["2:1", wound({ cls })]]), 0);
    const at = [0, 1.5, 0]; // neck height, facing +z
    const landings = run(state, 1, fixed(at, [0, 0, 1]), Blood.arenaHit);
    landings.push(...settle(state, Blood.arenaHit));
    assert.ok(landings.length > 3, `class ${cls}: ${landings.length}`);
    return landings.reduce((s, l) => s + Math.hypot(l.point[0] - at[0], l.point[2] - at[2]), 0) / landings.length;
  };
  const spray = mean(2), spurt = mean(1), drip = mean(0);
  console.log(`mean landing distance: spray ${spray.toFixed(2)} m, spurt ${spurt.toFixed(2)} m, drip ${drip.toFixed(2)} m`);
  assert.ok(spray > 1.0, String(spray));
  assert.ok(drip < 0.3, String(drip));
  assert.ok(spray > spurt && spurt > drip);
});

test("the_drop_cap_holds", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound({ size: 40 })], ["2:2", wound({ seq: 2, size: 40 })]]), 0);
  const knobs = { ...K, max_drops: 50 };
  const never = () => null;
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    Blood.step(state, 1 / 60, never);
    Blood.emit(state, 1 / 60, (i * 1000) / 60, fixed([0, 1.5, 0], [0, 0, 1]), knobs);
    peak = Math.max(peak, Blood.drops(state).count);
  }
  assert.equal(peak, 50);
  // the oldest went: every drop left is younger than the 50th newest could be
  const { ages, count } = Blood.drops(state);
  const oldest = Math.max(...Array.from(ages.subarray(0, count)));
  assert.ok(oldest < 0.4, `oldest left ${oldest} s`); // 240/s: 50 drops are about 0.2 s of output
  // and none outlives 3 s even when nothing is hit
  for (let i = 0; i < 200; i++) Blood.step(state, 1 / 60, never);
  assert.equal(Blood.drops(state).count, 0);
});

test("emission_is_deterministic_with_a_seeded_generator", () => {
  const go = (seed) => {
    const state = Blood.create({ seed });
    Blood.wounds(state, new Map(), 0);
    Blood.wounds(state, new Map([["2:1", wound()], ["1001:1", wound({ body: 1001, cls: 0 })]]), 0);
    run(state, 0.3, fixed([0, 1.5, 0], [0, 0, 1]), Blood.arenaHit);
    const d = Blood.drops(state);
    return Array.from(d.positions.subarray(0, 3 * d.count));
  };
  const a = go(42), b = go(42), c = go(43);
  assert.ok(a.length > 30);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("wounds_seen_at_connect_are_old_new_ones_fresh_and_a_bigger_merge_renews", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map([["2:1", wound()]]), 1000);
  assert.equal(Blood.ageOf(state, "2:1", 5000), Infinity); // already at its floor
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2 })]]), 2000);
  assert.equal(Blood.ageOf(state, "2:2", 2500), 500);
  // merged: a new at_ms and more voxels restart it; a new at_ms alone does not
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2, atMs: 9000, size: 20 })]]), 3000);
  assert.equal(Blood.ageOf(state, "2:2", 3100), 100);
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2, atMs: 9500, size: 20 })]]), 4000);
  assert.equal(Blood.ageOf(state, "2:2", 4100), 1100);
  // a server echo of the same row leaves it
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2, atMs: 9500, size: 20 })]]), 4500);
  assert.equal(Blood.ageOf(state, "2:2", 4600), 1600);
  // after a reconnect, the first frame's wounds are old again
  Blood.disconnected(state);
  Blood.wounds(state, new Map([["2:3", wound({ seq: 3 })]]), 6000);
  assert.equal(Blood.ageOf(state, "2:3", 6100), Infinity);
  assert.equal(Blood.ageOf(state, "2:2", 6100), null); // gone
});

test("an_empty_wounds_frame_clears_the_drops", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()]]), 0);
  run(state, 0.2, fixed([0, 1.5, 0], [0, 0, 1]), () => null);
  assert.ok(Blood.drops(state).count > 0);
  Blood.wounds(state, new Map(), 300);
  assert.equal(Blood.drops(state).count, 0);
});

test("a_wound_not_drawn_does_not_bleed_and_does_not_save_up", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()]]), 0);
  run(state, 0.5, () => null, () => null);
  assert.equal(Blood.drops(state).count, 0);
  Blood.emit(state, 1 / 60, 520, fixed([0, 1.5, 0], [0, 0, 1]), K);
  assert.ok(Blood.drops(state).count <= 3, String(Blood.drops(state).count));
});

test("a_drop_carries_its_body_velocity_and_skips_its_own_body_at_first", () => {
  const state = Blood.create({ seed: 5 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["1001:1", wound({ body: 1001, cls: 0 })]]), 0);
  Blood.emit(state, 1 / 60, 0, fixed([0, 1, 0], [0, 1, 0], [3, 0, 0]), { ...K, rate: 40 });
  const d = Blood.drops(state);
  assert.ok(d.count > 0);
  // a drip leaves at about 0.4 m/s along +y: the 3 m/s sideways is the body's
  for (let i = 0; i < d.count; i++) assert.ok(d.velocities[3 * i] > 2.5, String(d.velocities[3 * i]));
  const seen = [];
  const spy = (p0, p1, skip) => { seen.push(skip); return null; };
  for (let i = 0; i < 6; i++) Blood.step(state, 1 / 60, spy);
  assert.equal(seen[0], 1001); // young: its own body is not hit
  assert.equal(seen[seen.length - 1], -1); // after 60 ms it may be
});

test("the_arena_says_which_surface_and_cell", () => {
  const f = Blood.arenaHit([1.234, 0.1, -2.5], [1.234, -0.1, -2.5]);
  assert.deepEqual({ kind: f.kind, surface: f.surface, u: f.u, v: f.v }, { kind: "floor", surface: 0, u: 61, v: -125 });
  assert.equal(f.point[1], 0);
  const cases = [
    [[11.5, 1, 0.5], [11.7, 1, 0.5], 1, 25, 50],
    [[-11.5, 1.01, 0.5], [-11.7, 1.01, 0.5], 2, 25, 50],
    [[0.5, 2, 11.5], [0.5, 2, 11.7], 3, 25, 100],
    [[-0.5, 2, -11.5], [-0.5, 2, -11.7], 4, -25, 100],
  ];
  for (const [a, b, surface, u, v] of cases) {
    const w = Blood.arenaHit(a, b);
    assert.deepEqual({ kind: w.kind, surface: w.surface, u: w.u, v: w.v }, { kind: "wall", surface, u, v }, `surface ${surface}`);
  }
  assert.equal(Blood.arenaHit([11.5, 4.5, 0], [11.7, 4.4, 0]), null); // over the wall
  assert.equal(Blood.arenaHit([0, 1, 0], [0.1, 0.9, 0]), null); // in the air
  // the earlier of two: through the wall before the floor
  const both = Blood.arenaHit([11.5, 0.01, 0], [11.9, -0.03, 0]);
  assert.equal(both.kind, "wall");
});

// A cube of voxels n wide, centred on `c` (metres), voxel `m` metres.
function block(id, c, n, m) {
  const world = [], voxels = [];
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    world.push(c[0] + (x - (n - 1) / 2) * m, c[1] + (y - (n - 1) / 2) * m, c[2] + (z - (n - 1) / 2) * m);
    voxels.push({ part: 3, x, y, z });
  }
  return { id, centre: c, radius: ((n * m) / 2) * Math.sqrt(3), world: new Float32Array(world), count: n * n * n, voxels };
}

test("a_drop_lands_on_the_first_voxel_of_a_body_it_meets", () => {
  const m = 0.025, body = block(2, [0, 1, 0], 8, m);
  const hit = Blood.hitter([body], m);
  // falling straight down onto the top face, over the voxel x 2, z 5
  const x = (2 - 3.5) * m, z = (5 - 3.5) * m;
  const h = hit([x, 1.2, z], [x, 1.05, z], -1);
  assert.equal(h.kind, "body");
  assert.deepEqual([h.body, h.part, h.x, h.y, h.z], [2, 3, 2, 7, 5]);
  assert.ok(Math.abs(h.point[1] - (1 + 3.5 * m)) < m, String(h.point));
  // its own body, while young, is passed through to the floor
  const own = hit([x, 1.2, z], [x, -0.1, z], 2);
  assert.equal(own.kind, "floor");
  // a miss
  assert.equal(hit([1, 1.2, 1], [1, 1.1, 1], -1), null);
});

test("a_wound_is_placed_by_its_bone", () => {
  // bone: turned 90° about y (x → −z), at (1, 2, 3)
  const bones = new Float32Array(16 * 2);
  bones.set([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 2, 3, 1], 16);
  const w = wound({ part: 1, cell: [4, 0, 0], out: [1000, 0, 0] });
  const { p, d } = Blood.woundPoint(w, bones, 1, 0.025);
  assert.ok(Math.abs(d[0]) < 1e-6 && Math.abs(d[2] + 1) < 1e-6, String(d));
  // the cell's centre, then half a voxel out to its surface
  assert.ok(Math.abs(p[0] - 1) < 1e-6 && Math.abs(p[1] - 2) < 1e-6 && Math.abs(p[2] - (3 - 0.1 - 0.0125)) < 1e-6, String(p));
  assert.equal(Blood.woundPoint(w, bones, 5, 0.025), null); // a bone with no matrix
});

test("eight_hundred_drops_cost_little", () => {
  const m = 0.025, bodies = [block(2, [0, 1, 0.3], 16, m), block(1001, [0.5, 0.1, 0], 6, m)];
  const state = Blood.create({ seed: 9 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map(Array.from({ length: 48 }, (_, i) => [`2:${i}`, wound({ seq: i, size: 40 })])), 0);
  const knobs = { ...K, max_drops: 800 };
  const place = fixed([0, 1.6, 0], [0, 0.9, 0.45]); // up and over the bodies: drops stay in the air about a second
  const hitOf = () => { const b = Blood.hitter(bodies, m); return (p0, p1, skip) => b(p0, p1, skip); };
  // warm up until the cap is reached
  for (let i = 0; i < 60; i++) {
    Blood.step(state, 1 / 60, hitOf());
    Blood.emit(state, 1 / 60, (i * 1000) / 60, place, knobs);
  }
  assert.ok(Blood.drops(state).count >= 700, String(Blood.drops(state).count));
  const frames = 300;
  let live = 0, landed = 0;
  const t0 = performance.now();
  for (let i = 60; i < 60 + frames; i++) {
    live += Blood.drops(state).count;
    landed += Blood.step(state, 1 / 60, hitOf()).length;
    Blood.emit(state, 1 / 60, (i * 1000) / 60, place, knobs);
  }
  const per = (performance.now() - t0) / frames;
  Blood.takeLandings(state);
  console.log(`blood: ${per.toFixed(3)} ms per frame (step + emit + hits; ${Math.round(live / frames)} live drops on average, ${landed} landings, 2 bodies of ${bodies[0].count} and ${bodies[1].count} voxels)`);
  assert.ok(live / frames >= 700, String(live / frames));
  assert.ok(per < 5, `${per} ms`);
});
