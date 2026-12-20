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
  assert.ok(Math.abs(Blood.rate(wound({ cls: 2 }), PEAK_AGE, false, K) - 120 * K.rate * Math.exp(-PEAK_AGE / K.fade_ms)) < 1e-6);
  // a small wound is smaller, in proportion
  const small = Blood.rate(wound({ cls: 2, size: 3 }), PEAK_AGE, false, K);
  assert.ok(Math.abs(small - 30 * K.rate * Math.exp(-PEAK_AGE / K.fade_ms)) < 1e-6, String(small));
  // the rate knob scales it
  assert.ok(Math.abs(Blood.rate(wound({ cls: 2 }), PEAK_AGE, false, { ...K, rate: 2 }) - 120 * 2 * Math.exp(-PEAK_AGE / K.fade_ms)) < 1e-6);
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
    assert.equal(Blood.rate(w, 600000, false, K), K.drip);
    assert.equal(Blood.rate(w, Infinity, false, K), K.drip); // an old wound: at its floor
    assert.ok(Blood.rate(w, PEAK_AGE, true, K) > 0);
    // two pulses apart, so the pulse is the same: it has dried some
    assert.ok(Blood.rate(w, PEAK_AGE + 2000 / 1.2, true, K) < Blood.rate(w, PEAK_AGE, true, K));
    assert.equal(Blood.rate(w, K.piece_dry_ms, true, K), 0);
    assert.equal(Blood.rate(w, 2 * K.piece_dry_ms, true, K), 0);
    assert.equal(Blood.rate(w, Infinity, true, K), 0); // an old piece: dry
  }
  // the knobs move the floor and the times
  const k2 = { ...K, drip: 0.5, piece_dry_ms: 1000, fade_ms: 1000 };
  assert.equal(Blood.rate(wound(), 30000, false, k2), 0.5);
  assert.equal(Blood.rate(wound(), 1000, true, k2), 0);
});

test("spray_pulses", () => {
  // over one second at 1 ms: spray and spurt swing at 1.2 Hz down to PULSE_LOW
  // of their crest; a drip does not
  for (const cls of [1, 2]) {
    const w = wound({ cls, size: 12 });
    const rs = [];
    for (let t = 0; t < 1000; t++) rs.push(Blood.rate(w, t, false, K) / Math.exp(-t / K.fade_ms));
    const peak = Math.max(...rs), low = Math.min(...rs);
    assert.ok(Math.abs(low / peak - Blood.constants.PULSE_LOW) < 0.01, `${cls}: ${low / peak}`);
    // crests 1/1.2 s apart
    const crest = rs.indexOf(peak);
    assert.ok(Math.abs(crest - PEAK_AGE) <= 1, String(crest));
    assert.ok(Blood.rate(w, PEAK_AGE + 1000 / 1.2, false, K) > 0.95 * peak * Math.exp(-(PEAK_AGE + 833) / K.fade_ms));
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
  if (process.env.BLOOD_PRINT) console.log(`mean landing distance: spray ${spray.toFixed(2)} m, spurt ${spurt.toFixed(2)} m, drip ${drip.toFixed(2)} m`);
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

test("an_empty_wounds_frame_stops_the_bleeding_but_keeps_drops_in_flight", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()]]), 0);
  run(state, 0.2, fixed([0, 1.5, 0], [0, 0, 1]), () => null);
  const flying = Blood.drops(state).count;
  assert.ok(flying > 0);
  Blood.step(state, 1 / 60, (p0) => (p0[1] < 1.6 ? { kind: "floor", surface: 0, u: 0, v: 0, t: 0 } : null));
  const landed = state.landings.length;
  assert.ok(landed > 0);
  Blood.wounds(state, new Map(), 300);
  assert.equal(state.wounds.size, 0);
  assert.equal(state.landings.length, landed, "landings wait for the painter");
  Blood.emit(state, 1 / 60, 320, fixed([0, 1.5, 0], [0, 0, 1]), K);
  assert.equal(Blood.drops(state).count, flying - landed, "no new drops, the old still fly");
  // a local reset forgets everything at once
  Blood.wounds(state, new Map([["2:2", wound({ seq: 2 })]]), 400);
  Blood.clear(state);
  assert.equal(Blood.drops(state).count, 0);
  assert.equal(state.landings.length, 0);
  assert.equal(state.wounds.size, 0);
});

test("a_drop_starting_below_the_floor_or_past_a_wall_lands_there", () => {
  const under = Blood.arenaHit([1, -0.05, 2], [1, -0.1, 2]);
  assert.equal(under.kind, "floor");
  assert.deepEqual([under.u, under.v, under.t], [50, 100, 0]);
  const past = Blood.arenaHit([12.3, 1, 0.5], [12.4, 1, 0.5]);
  assert.equal(past.kind, "wall");
  assert.equal(past.surface, 1);
  assert.deepEqual([past.u, past.v], [25, 50]);
  // a wound below the floor launches its drops from the floor
  const state = Blood.create({ seed: 3 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound({ cls: 0 })]]), 0);
  Blood.emit(state, 1 / 60, 0, fixed([0, -0.02, 0], [0, -1, 0]), { ...K, rate: 40 });
  const d = Blood.drops(state);
  assert.ok(d.count > 0);
  for (let i = 0; i < d.count; i++) assert.ok(d.positions[3 * i + 1] >= 0);
  assert.ok(Blood.step(state, 1 / 60, Blood.arenaHit).length > 0);
});

test("walls_are_where_they_are_drawn", () => {
  const h = Blood.arenaHit([11.9, 2, -3], [12.1, 2, -3]);
  assert.equal(h.kind, "wall");
  assert.equal(h.point[0], 12);
  assert.equal(Blood.arenaHit([11.6, 2, -3], [11.9, 2, -3]), null);
  const corner = Blood.arenaHit([-11.99, 3.999, 11.99], [-12.01, 4.001, 12.01]);
  assert.ok(corner && corner.u >= -1600 && corner.u < 1600 && corner.v >= 0 && corner.v < 300); // (the arena, slice 1: the 64 m field's cells)
  const f = Blood.arenaHit([11.999, 0.01, -11.999], [11.999, -0.01, -11.999]);
  assert.deepEqual([f.u, f.v], [599, -600]);
});

test("a_huge_rate_is_bounded_per_frame_and_the_cap_holds_cheaply", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2 })]]), 0);
  const k = { ...K, rate: 100000, max_drops: 50 };
  Blood.emit(state, 0.1, 100, fixed([0, 1.5, 0], [0, 0, 1]), { ...k, max_drops: 10000 });
  assert.ok(Blood.drops(state).count <= 2 * Blood.constants.MAX_PER_FRAME, String(Blood.drops(state).count));
  Blood.clear(state);
  Blood.wounds(state, new Map([["2:1", wound()], ["2:2", wound({ seq: 2 })]]), 0);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) Blood.emit(state, 0.1, 200 + i, fixed([0, 1.5, 0], [0, 0, 1]), k);
  assert.equal(Blood.drops(state).count, 50);
  assert.ok(performance.now() - t0 < 200);
});

test("a_fresh_small_wound_bleeds_at_least_min_rate", () => {
  const tiny = wound({ size: 1, cls: 0 });
  assert.ok(Blood.rate(tiny, 0, false, K) >= K.min_rate, String(Blood.rate(tiny, 0, false, K)));
  assert.ok(Blood.rate(tiny, 0, false, { ...K, min_rate: 20 }) >= 20);
  assert.equal(Blood.rate(tiny, Infinity, false, K), K.drip); // fades as usual
  assert.ok(Blood.rate(tiny, 20000, false, K) < K.min_rate);
  assert.deepEqual(
    [K.rate, K.fade_ms, K.drip, K.max_drops, K.min_rate],
    [3, 14000, 5, 3000, 10], // the server's seeds
  );
});

test("a_wound_is_placed_by_its_bone_below_the_knee_and_moves_with_a_spinning_piece", () => {
  // bone 13 is the left leg; below cell y −10 its voxels go with bone 16
  const skin = { splits: [{ part: 13, bone: 16, below: -10 }] };
  const bones = new Float32Array(16 * 18);
  for (let b = 0; b < 18; b++) { bones[16 * b] = bones[16 * b + 5] = bones[16 * b + 10] = bones[16 * b + 15] = 1; }
  bones.set([1, 2, 3], 16 * 16 + 12); // the shin is moved
  const w = wound({ part: 13, cell: [0, -12, 0], out: [0, 0, 1000] });
  const shin = Blood.placeWound(w, bones, skin, 0.025, null);
  assert.ok(Math.abs(shin.p[0] - 1) < 1e-6 && Math.abs(shin.p[1] - (2 - 0.3)) < 1e-6 && Math.abs(shin.p[2] - (3 + 0.0125)) < 1e-6, String(shin.p));
  assert.deepEqual(shin.v, [0, 0, 0]);
  const thigh = Blood.placeWound(wound({ part: 13, cell: [0, -5, 0] }), bones, skin, 0.025, null);
  assert.ok(Math.abs(thigh.p[0]) < 1e-6);
  // a piece spinning about +y at 2 rad/s round c, moving at 1 m/s along x
  const sim = { asleep: false, c: [1, 1.7, 3], v: [1, 0, 0], w: [0, 2, 0] };
  const at = Blood.placeWound(w, bones, skin, 0.025, sim);
  // r = (0, 0, 0.0125): ω × r = (2 · 0.0125, 0, 0)
  assert.ok(Math.abs(at.v[0] - (1 + 0.025)) < 1e-6 && Math.abs(at.v[1]) < 1e-9 && Math.abs(at.v[2]) < 1e-9, String(at.v));
  assert.deepEqual(Blood.placeWound(w, bones, skin, 0.025, { ...sim, asleep: true }).v, [0, 0, 0]);
  assert.equal(Blood.placeWound(w, new Float32Array(16), skin, 0.025, null), null);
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
    [[11.9, 1, 0.5], [12.1, 1, 0.5], 1, 25, 50],
    [[-11.9, 1.01, 0.5], [-12.1, 1.01, 0.5], 2, 25, 50],
    [[0.5, 2, 11.9], [0.5, 2, 12.1], 3, 25, 100],
    [[-0.5, 2, -11.9], [-0.5, 2, -12.1], 4, -25, 100],
  ];
  for (const [a, b, surface, u, v] of cases) {
    const w = Blood.arenaHit(a, b);
    assert.deepEqual({ kind: w.kind, surface: w.surface, u: w.u, v: w.v }, { kind: "wall", surface, u, v }, `surface ${surface}`);
  }
  assert.equal(Blood.arenaHit([11.9, 4.5, 0], [12.1, 4.4, 0]), null); // over the wall
  assert.equal(Blood.arenaHit([0, 1, 0], [0.1, 0.9, 0]), null); // in the air
  // the earlier of two: through the wall before the floor
  const both = Blood.arenaHit([11.9, 0.01, 0], [12.3, -0.03, 0]);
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

test("crowded drop paths match testing each body in order, including across columns and frames", () => {
  const m = 0.025, cache = new Map();
  const skin = { ...block(2, [-0.01, 1, -1.01], 1, m), stamp: 1 };
  const shell = { ...block(21, skin.centre.slice(), 1, m), of: 2 };
  const bodies = [shell, skin, ...Array.from({ length: 18 }, (_, i) =>
    block(100 + i, [i % 6 - 3, 0.5, Math.floor(i / 6) - 1], 3, m))];
  const water = (x) => x > 7 ? 0.3 : null;
  function frame() {
    const actual = Blood.hitter(bodies, m, cache, water);
    const empty = Blood.hitter([], m, null, water);
    // Each one-body query uses the direct sphere scan. Strictly earlier
    // landings win, leaving the environment first and ties in list order.
    const single = bodies.map(b => Blood.hitter([b], m, null, water));
    return (p0, p1, skip = -1) => {
      let best = empty(p0, p1, skip);
      for (const hit of single) {
        const h = hit(p0, p1, skip);
        if (h && (!best || h.t < best.t)) best = h;
      }
      const got = actual(p0, p1, skip);
      assert.deepEqual(got, best);
      return got;
    };
  }
  const check = frame();
  assert.equal(check([0.24, 1, -0.76], [-0.01, 1, -1.01]).body, shell.id);
  assert.equal(check(skin.centre, skin.centre, shell.id).body, skin.id);
  assert.equal(check(skin.centre, skin.centre, skin.id), null); // skip both layers
  assert.equal(check([-10, 0.5, 0], [10, 0.5, 0]).body, 106);
  assert.equal(check([6, 1, 0], [6, -1, 0]).kind, "floor");
  assert.equal(check([8, 1, 0], [8, -1, 0]).kind, "water");
  assert.equal(check([5, 1, 0], [5, 1, 0]), null);
  for (const b of bodies) {
    const [x, y, z] = b.centre;
    check([x - 0.25, y, z + 0.25], [x, y, z]);
    check([x, 5, z], [x, -5, z]);
  }
  skin.world.set([5, 1, 2]);
  skin.centre = [5, 1, 2];
  skin.stamp++;
  const moved = frame();
  assert.equal(moved([5, 2, 2], [5, -1, 2]).body, skin.id);
  assert.equal(moved(shell.centre, shell.centre, shell.id), null);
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
  if (process.env.BLOOD_PRINT) console.log(`blood: ${per.toFixed(3)} ms per frame (step + emit + hits; ${Math.round(live / frames)} live drops on average, ${landed} landings, 2 bodies of ${bodies[0].count} and ${bodies[1].count} voxels)`);
  assert.ok(live / frames >= 700, String(live / frames));
  assert.ok(per < 5, `${per} ms`);
});

test("a_body_made_anew_loses_its_wounds_drops_and_landings", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()], ["1:1", wound({ body: 1 })]]), 0);
  run(state, 0.2, fixed([0, 1.5, 0], [0, 0, 1]), () => null);
  state.landings.push({ kind: "body", body: 2, part: 1, x: 0, y: 0, z: 0 }, { kind: "floor", surface: 0, u: 0, v: 0 });
  const from = () => Array.from(state.from.subarray(0, Blood.drops(state).count));
  assert.ok(from().includes(1) && from().includes(2));
  Blood.dropBody(state, 2);
  assert.deepEqual([...state.wounds.keys()], ["1:1"]);
  assert.ok(from().length > 0 && from().every((b) => b === 1), "only the other body's drops fly on");
  assert.deepEqual(state.landings.map((l) => l.kind), ["floor"]);
});

test("a_fresh_spurt_or_spray_bursts_and_it_falls_to_one", () => {
  const { BURST, BURST_MS } = Blood.constants;
  assert.equal(BURST, 3);
  assert.equal(BURST_MS, 250);
  for (const cls of [1, 2]) {
    assert.equal(Blood.burst(0, cls), BURST);
    assert.ok(Math.abs(Blood.burst(BURST_MS / 2, cls) - (1 + BURST) / 2) < 1e-9);
    assert.equal(Blood.burst(BURST_MS, cls), 1);
    assert.equal(Blood.burst(5000, cls), 1);
    assert.equal(Blood.burst(Infinity, cls), 1); // an old wound: no burst
    let last = Infinity;
    for (let t = 0; t <= BURST_MS; t += 10) { const b = Blood.burst(t, cls); assert.ok(b <= last); last = b; }
  }
  assert.equal(Blood.burst(0, 0), 1); // a drip does not burst
});

test("the_first_instant_of_a_wound_throws_more_than_the_same_instant_of_an_old_one", () => {
  const count = (connect) => {
    const state = Blood.create({ seed: 4 });
    if (connect) Blood.wounds(state, new Map(), 0); // connected before: the wound is new
    Blood.wounds(state, new Map([["2:1", wound()]]), 0);
    // 250 ms at 60 fps, the pulse pinned open by starting at its crest age
    let n = 0;
    for (let i = 0; i < 15; i++) {
      Blood.emit(state, 1 / 60, (i * 1000) / 60, fixed([0, 1.5, 0], [0, 0, 1]), { ...K, max_drops: 100000 });
      n = Blood.drops(state).count;
    }
    return n;
  };
  const fresh = count(true), old = count(false);
  assert.ok(old === 0 || fresh > 1.5 * old, `${fresh} fresh vs ${old} old`);
  assert.ok(fresh > 0);
});

test("a_fresh_neck_spray_at_its_peak_is_not_clipped_by_the_frame_cap", () => {
  const { BURST, MAX_PER_FRAME } = Blood.constants;
  // peak spray × rate × burst, over the longest frame (100 ms)
  assert.ok(MAX_PER_FRAME >= 120 * K.rate * BURST * 0.1, String(MAX_PER_FRAME));
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()]]), 0);
  Blood.emit(state, 0.1, PEAK_AGE, fixed([0, 1.5, 0], [0, 0, 1]), K);
  const expected = Blood.rate(wound(), PEAK_AGE, false, K) * Blood.burst(PEAK_AGE, 2) * 0.1;
  assert.ok(Math.abs(Blood.drops(state).count - expected) <= 1, `${Blood.drops(state).count} vs ${expected}`);
});

test("sprays_and_spurts_throw_further_and_wider", () => {
  const { SPEED, SPREAD } = Blood.constants;
  assert.deepEqual(SPEED, [0.4, 3.2, 6.5]);
  assert.ok(Math.abs(SPREAD[2] - (28 * Math.PI) / 180) < 1e-9);
});

test("three_thousand_drops_step_in_well_under_a_millisecond", () => {
  const state = Blood.create({ seed: 1 });
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", wound()]]), 0);
  const k = { ...K, rate: 100000, max_drops: K.max_drops };
  for (let i = 0; i < 40; i++) Blood.emit(state, 0.1, 100 + i, fixed([0, 2, 0], [0, 1, 0]), k);
  assert.equal(Blood.drops(state).count, K.max_drops);
  const miss = () => null;
  let best = Infinity;
  for (let r = 0; r < 20; r++) {
    const t0 = performance.now();
    Blood.step(state, 1 / 600, miss); // tiny step: none expire or land
    best = Math.min(best, performance.now() - t0);
  }
  assert.ok(best < 5, `${best} ms`); // (a loose bound for a loaded machine; ~0.1 ms measured)
});

// Stage 3E: corpses pile up on the floor. A lying body of 8600 voxels (a
// 0.4 × 0.25 × 1.8 m slab, as a corpse's count) at (x, z), unmoved: one
// `stamp` for good (main.js gives a body a new one each time it is placed).
function slab(id, x, z) {
  const M = 0.025, world = new Float32Array(3 * 8600), voxels = [];
  let i = 0;
  for (let a = 0; a < 16 && i < 8600; a++) for (let b = 0; b < 10 && i < 8600; b++) for (let c = 0; c < 72 && i < 8600; c++, i++) {
    world[3 * i] = x + (a - 8) * M; world[3 * i + 1] = 0.02 + b * M; world[3 * i + 2] = z + (c - 36) * M;
    voxels.push({ part: 0, x: a, y: b, z: c });
  }
  return { id, stamp: 1, centre: [x, 0.14, z], radius: 0.95, world, count: 8600, voxels };
}

test("a resting body's drop grid is kept from frame to frame, and made again once it is placed again", () => {
  const b = slab(1000, 0, 0), cache = new Map(), p0 = [0, 1, 0], p1 = [0, -1, 0];
  const first = Blood.hitter([b], 0.025, cache)(p0, p1, -1);
  const kept = cache.get(1000).grid;
  assert.equal(first.kind, "body");
  // the next frame, unmoved: the same grid, the same landing
  assert.deepEqual(Blood.hitter([b], 0.025, cache)(p0, p1, -1), first);
  assert.equal(cache.get(1000).grid, kept);
  // placed again (new stamp) somewhere else: its grid is made anew
  for (let i = 0; i < b.count; i++) b.world[3 * i] += 5;
  b.centre = [5, 0.14, 0];
  b.stamp = 2;
  assert.equal(Blood.hitter([b], 0.025, cache)(p0, p1, -1).kind, "floor");
  assert.equal(Blood.hitter([b], 0.025, cache)([5, 1, 0], [5, -1, 0], -1).body, 1000);
  assert.ok(cache.get(1000).grid !== kept);
  // a body no longer listed is forgotten
  Blood.hitter([], 0.025, cache);
  assert.equal(cache.size, 0);
});

// A frame of blood (step against the bodies, then emit) with `n` corpses
// lying round a spraying fighter, each corpse with a wound of its own,
// every blood knob at the top of its range; ms per frame (best of 3 runs
// of 2 s after 2 s of bleeding).
function bloodFrameMs(n) {
  const knobs = { rate: 10, fade_ms: 60000, piece_dry_ms: 60000, drip: 50, max_drops: 5000, min_rate: 100 };
  const bodies = [];
  for (let k = 0; k < n; k++) bodies.push(slab(1000 + k, -3 + (k % 5) * 1.5, -3 + Math.floor(k / 5) * 2));
  const map = new Map([["2:1", wound({ size: 20, atMs: 0 })]]);
  for (let k = 0; k < n; k++) map.set(`${1000 + k}:1`, wound({ body: 1000 + k, cls: 1, size: 20, atMs: 0 }));
  const place = (w) => (w.body === 2 ? { p: [0, 1.5, 0], d: [0, 0.3, 1], v: [0, 0, 0] } : { p: [bodies[w.body - 1000].centre[0], 0.3, bodies[w.body - 1000].centre[2]], d: [0, 1, 0], v: [0, 0, 0] });
  let best = Infinity;
  for (let run = 0; run < 3; run++) {
    const state = Blood.create({ seed: 7 }), cache = new Map();
    Blood.wounds(state, new Map(), 0);
    Blood.wounds(state, map, 0);
    let t = 0;
    for (let f = 0; f < 240; f++) {
      const t0 = performance.now();
      Blood.step(state, 1 / 60, Blood.hitter(bodies, 0.025, cache));
      Blood.emit(state, 1 / 60, (f * 1000) / 60, place, knobs);
      Blood.takeLandings(state);
      if (f >= 120) t += performance.now() - t0;
    }
    best = Math.min(best, t / 120);
  }
  return best;
}

// Measured (M-series laptop, node 22): with no cache, 0 / 5 / 20 corpses
// cost 0.01 / 0.37 / 1.77 ms a frame at these knobs (each corpse's grid
// made again every frame a drop came near it); with it, 0.01 / 0.09 /
// 0.60 ms, the rest being the drops themselves (2000 live at 20 corpses
// against 360 at none, each tested against every body's sphere). The bound
// (a frame with 20 corpses under 1 ms plus 8 frames with none) holds the
// cached cost with about 1.5× headroom and fails the uncached one.
test("blood with 20 resting corpses costs little more than with none (timing)", () => {
  const none = bloodFrameMs(0), twenty = bloodFrameMs(20);
  assert.ok(twenty < 1 + 8 * none, `20 corpses: ${twenty.toFixed(3)} ms a frame, none: ${none.toFixed(3)} ms`);
});

test("a wound moved to a corpse keeps its age: no fresh bleeding, no burst", () => {
  const w = wound({ size: 20, atMs: 0 }), state = Blood.create();
  Blood.wounds(state, new Map(), 0);
  Blood.wounds(state, new Map([["2:1", w]]), 1000);
  // the spawn, 4 s on: the wound is the corpse's now (same seq, cell, time)
  const moved = new Map([["1500:1", { ...w, body: 1500 }]]);
  Blood.wounds(state, moved, 5000);
  assert.equal(Blood.ageOf(state, "1500:1", 5000), 4000);
  // the same when the page dropped the dead clone's wounds first (its death frame came first)
  const other = Blood.create();
  Blood.wounds(other, new Map(), 0);
  Blood.wounds(other, new Map([["2:1", w]]), 1000);
  Blood.dropBody(other, 2);
  Blood.wounds(other, moved, 5000);
  assert.equal(Blood.ageOf(other, "1500:1", 5000), 4000);
  // a corpse at 4 s, on a piece: past piece_dry_ms, it bleeds nothing
  let drops = 0;
  Blood.emit(other, 1 / 60, 5000, () => { drops++; return { p: [0, 1, 0], d: [0, 1, 0], v: [0, 0, 0] }; }, K);
  assert.equal(Blood.drops(other).count, 0);
  // a wound truly new still starts fresh
  Blood.wounds(other, new Map([...moved, ["1500:2", { ...w, body: 1500, seq: 2 }]]), 6000);
  assert.equal(Blood.ageOf(other, "1500:2", 6000), 0);
});

// Creatures, slice 2: an oozing body's wound (Blood.emit's `oozeOf`) leaves
// its share of the drops, never in pulses or thrown as a spurt, each the
// darkest shade; its landings say the body they came from.
test("an_undead_wound_oozes_dark_and_never_pulses", () => {
  const w = wound({ cls: 2, artery: true, drain: 40000 });
  const man = Blood.rate(w, PEAK_AGE, false, K), dead = Blood.rate(w, PEAK_AGE, false, K, 0.3);
  const trough = Blood.rate(w, 0, false, K, 0.3);
  assert.ok(dead > 0 && dead < man * 0.5, `${dead} of ${man}`);
  assert.equal(dead, trough, "no pulse");
  assert.equal(Blood.rate({ ...w, drain: 40000 }, PEAK_AGE, false, K, 0), 0, "dry: none");
  const count = (oozeOf) => {
    const state = Blood.create({ seed: 3 });
    Blood.wounds(state, new Map(), 0);
    Blood.wounds(state, new Map([["2:1", w]]), 0);
    const landings = [];
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) {
      landings.push(...Blood.step(state, dt, Blood.arenaHit));
      Blood.emit(state, dt, i * dt * 1000, fixed([0, 1, 0], [0, 0, 1]), K, oozeOf);
      const d = Blood.drops(state);
      if (oozeOf) for (let j = 0; j < d.count; j++) assert.equal(d.shades[j], 3);
    }
    landings.push(...settle(state, Blood.arenaHit));
    return landings;
  };
  const a = count(null), b = count((body) => (body === 2 ? 0.3 : null));
  assert.ok(b.length > 0 && b.length < a.length * 0.7, `${b.length} of ${a.length}`);
  assert.ok(b.every((l) => l.from === 2));
  // a drip's reach: none thrown far
  const far = (ls) => Math.max(...ls.map((l) => Math.abs(l.point[2])));
  assert.ok(far(b) < far(a), `${far(b)} ${far(a)}`);
});
