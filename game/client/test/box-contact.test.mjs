import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

// Every weapon but the broadsword is tested against a voxel the way the
// server tests it (game/src/strike.rs `meetings_in`): the weapon segment
// against the voxel's cube grown by a zone's half thickness, in the
// voxel's bone frame. The expected answers come from `serverMeets` below,
// a plain transcription of the server's rule in millimetres, written apart
// from cut.js.

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "weapons.js"]);
const { Rig, Voxels, Cut, Attack } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL_MM = fixture.voxel_mm;

// The rows as the server seeds them (game/src/arms.rs).
const zone = (from_mm, to_mm, contact, half_thickness_mm, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area: 100, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, blade_mm: length_mm, length_mm, hands, zones,
});
const ROWS = {
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12), zone(520, 700, "blunt", 45)]),
  "morning-star": row(120, 850, 1, [zone(0, 660, "blunt", 12), zone(660, 850, "blunt", 50, { spikes: 3 })]),
  spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15), zone(1800, 2100, "piercing", 6, { pointed: true })]),
  dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, { pointed: true })]),
  gloves: row(0, 110, 2, [zone(0, 110, "blunt", 42, { soft: true })]),
  // the shields (stage 3D-3): against a body, the segment from the outline's
  // low end to its high end with the plate's half thickness, as any zone
  "round-shield": row(0, 600, 1, [zone(0, 600, "blunt", 7)]),
  "kite-shield": row(0, 1100, 1, [zone(0, 1100, "blunt", 5)]),
  buckler: row(0, 320, 1, [zone(0, 320, "blunt", 2)]), // (stage 3D-3b)
};
const SWORD = row(120, 900, 1, [zone(0, 900, "edged", 2)]);

// The server's rule, in mm. `a`, `b`: the weapon's base and tip (world);
// `c`: the voxel's centre (world); `m`: its bone's rotation as columns
// [x axis, y axis, z axis] (world); `thrusting`: whether the point's travel
// there is within strike.thrust_cos of the axis. The zone index that meets
// it, or −1.
function serverMeets(weapon, a, b, c, m, thrusting = false) {
  const local = (p) => [0, 1, 2].map((k) => m[k][0] * (p[0] - c[0]) + m[k][1] * (p[1] - c[1]) + m[k][2] * (p[2] - c[2]));
  const la = local(a), lb = local(b);
  const clipSeg = (g) => {
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const d = lb[i] - la[i];
      if (d === 0) {
        if (la[i] < -g || la[i] > g) return null;
      } else {
        const u = (-g - la[i]) / d, w = (g - la[i]) / d;
        t0 = Math.max(t0, Math.min(u, w));
        t1 = Math.min(t1, Math.max(u, w));
        if (t0 > t1) return null;
      }
    }
    return [t0, t1];
  };
  const zoneIndexAt = (mm) => {
    const i = weapon.zones.findIndex((z) => z.from_mm <= mm && mm < z.to_mm);
    if (i >= 0) return i;
    return mm === weapon.zones[weapon.zones.length - 1].to_mm ? weapon.zones.length - 1 : -1;
  };
  const growOf = (z) => VOXEL_MM / 2 + Math.max(0, z.half_thickness_mm);
  const grow = Math.max(VOXEL_MM / 2, ...weapon.zones.map(growOf));
  const along = (t) => Math.round(t * weapon.length_mm);
  let span = clipSeg(grow);
  if (!span) return -1;
  let zi = zoneIndexAt(along((span[0] + span[1]) / 2));
  if (zi < 0) return -1;
  let g = growOf(weapon.zones[zi]);
  if (g < grow) {
    span = clipSeg(g);
    if (!span) return -1;
    const other = zoneIndexAt(along((span[0] + span[1]) / 2));
    if (other >= 0 && other !== zi) {
      zi = other;
      g = growOf(weapon.zones[zi]);
      if (!clipSeg(g)) return -1;
    }
  }
  // the contact: a piercing zone pierces when thrusting (else is blunt), a
  // pointed one too (else keeps its own); piercing needs the centre within
  // the grown half thickness of the axis
  const z = weapon.zones[zi];
  const pierces = z.contact === "piercing" ? thrusting : thrusting && z.pointed;
  if (pierces) {
    const d = lb.map((v, k) => v - la[k]), len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = Math.max(0, Math.min(1, len2 > 0 ? -(la[0] * d[0] + la[1] * d[1] + la[2] * d[2]) / len2 : 0));
    if (Math.hypot(la[0] + t * d[0], la[1] + t * d[1], la[2] + t * d[2]) > g) return -1;
  }
  return zi;
}

// The sphere the client used before: each zone's stretch within (voxel / 2
// + half thickness) × √3 of the centre.
function oldSphereMeets(weapon, a, b, c) {
  const len = weapon.length_mm;
  return weapon.zones.some((z, i) => {
    const from = i === 0 ? 0 : z.from_mm / len, to = i === weapon.zones.length - 1 ? 1 : z.to_mm / len;
    const p = a.map((v, k) => v + (b[k] - v) * from), q = a.map((v, k) => v + (b[k] - v) * to);
    const d = q.map((v, k) => v - p[k]), w = c.map((v, k) => v - p[k]), len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = Math.max(0, Math.min(1, len2 > 0 ? (w[0] * d[0] + w[1] * d[1] + w[2] * d[2]) / len2 : 0));
    return Math.hypot(w[0] - t * d[0], w[1] - t * d[1], w[2] - t * d[2]) < (VOXEL_MM / 2 + z.half_thickness_mm) * Math.sqrt(3);
  });
}

let seed = 11;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
// A random rotation, as its three axes (columns).
function rotation() {
  const x = unit([random() - 0.5, random() - 0.5, random() - 0.5]);
  const y = unit(cross(unit([random() - 0.5, random() - 0.5, random() - 0.5]), x));
  return [x, y, cross(x, y)];
}
const toWorld = (m, l) => [0, 1, 2].map((r) => m[0][r] * l[0] + m[1][r] * l[1] + m[2][r] * l[2]);

// The client's answer for one voxel (centre `c` mm, axes `m`) and a weapon
// a→b (mm): through a placed body of one voxel, as main.js gives it.
function clientMeets(reach, a, b, c, m) { // (reach made with the thrust or not)
  const body = { world: Float64Array.from(c.map((v) => v / 1000)), count: 1, bone: [0], axes: Float64Array.from([...m[0], ...m[1], ...m[2]]) };
  const blade = { base: a.map((v) => v / 1000), tip: b.map((v) => v / 1000) };
  const touched = Cut.touches(blade, body, reach);
  const zi = Cut.meetZone(blade.base, blade.tip, body.world[0], body.world[1], body.world[2], body.axes, 0, reach);
  assert.equal(touched, zi >= 0);
  // the preview, the contact span and the reveal agree with the trigger
  assert.equal(Cut.preview([blade], body, reach).first >= 0, touched);
  assert.equal(Cut.contactSpan(blade, body, 1, reach) !== null, touched);
  const q = Cut.pending();
  Cut.hold(q, [{ id: 1 }]);
  assert.equal(Cut.release(q, blade, () => body, reach).length, touched ? 1 : 0);
  return zi;
}

// A weapon lying across the voxel at (centre `c`, axes `m`): its point
// `alongMm` from the base passes through the voxel-local point `offset`
// (mm), running along the local direction `dir` (perpendicular to offset).
function across(weapon, c, m, alongMm, offset, dir) {
  const p = toWorld(m, offset).map((v, k) => v + c[k]), d = unit(toWorld(m, dir));
  const a = p.map((v, k) => v - d[k] * alongMm), b = a.map((v, k) => v + d[k] * weapon.length_mm);
  return { a, b };
}

test("zoned_weapons_meet_a_voxel_where_the_server_does_at_faces_edges_and_corners", () => {
  let disagreements = 0;
  for (const [id, weapon] of Object.entries(ROWS)) for (const thrusting of [false, true]) {
    const reach = Cut.reach(weapon, VOXEL_MM, thrusting);
    assert.equal(reach.box, true, `${id}: the server's box`);
    for (const [zi, z] of weapon.zones.entries()) {
      const g = VOXEL_MM / 2 + z.half_thickness_mm, mid = (z.from_mm + z.to_mm) / 2;
      // just inside and just outside the grown cube on a face, an edge and
      // near a corner; the old sphere (radius g × √3) takes them all
      const placements = [
        ["face in", [0.97 * g, 0, 0], [0, 0, 1]], ["face out", [1.08 * g, 0, 0], [0, 0, 1]], ["face far", [1.6 * g, 0.1 * g, 0], [0, 0, 1]],
        ["edge in", [0.95 * g, 0.95 * g, 0], [0, 0, 1]], ["edge out", [1.05 * g, 1.05 * g, 0], [0, 0, 1]], ["edge far", [1.2 * g, 1.1 * g, 0], [0, 0, 1]],
        ["corner in", [0.9 * g, 0.9 * g, 0.9 * g], unit([1, -1, 0])], ["corner out", [0.9 * g, 0.9 * g, 1.05 * g], unit([1, -1, 0])],
        ["corner far", [0.95 * g, 1.05 * g, 1.1 * g], unit([1, -1, 0])],
      ];
      for (let trial = 0; trial < 6; trial++) {
        const m = trial === 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : rotation(), c = [random() * 4000 - 2000, random() * 2000, random() * 4000 - 2000];
        for (const [what, offset, dir] of placements) {
          const { a, b } = across(weapon, c, m, mid, offset, dir);
          const want = serverMeets(weapon, a, b, c, m, thrusting), got = clientMeets(reach, a, b, c, m);
          assert.equal(got, want, `${id} zone ${zi} ${what} (rotation ${trial}, thrusting ${thrusting}): client ${got}, server ${want}`);
          const point = thrusting && (z.contact === "piercing" || z.pointed);
          if (what.endsWith("in") && !point) assert.equal(want, zi, `${id} zone ${zi} ${what}: met`);
          if (what.endsWith("out") || what.endsWith("far")) {
            assert.equal(want, -1, `${id} zone ${zi} ${what}: missed`);
            if (oldSphereMeets(weapon, a, b, c)) disagreements++;
          }
        }
      }
    }
  }
  // the placements are where the old sphere promised a hit the server
  // does not give
 assert.ok(disagreements >= 2 * 5 * 6 * 4, `${disagreements} placements where the sphere and the box disagree`);
});

test("zoned_weapons_meet_random_voxels_where_the_server_does", () => {
  // anywhere near the voxel, at any angle, across zone boundaries too
  for (const [id, weapon] of Object.entries(ROWS)) for (const thrusting of [false, true]) {
    const reach = Cut.reach(weapon, VOXEL_MM, thrusting), most = Math.max(...weapon.zones.map((z) => z.half_thickness_mm)) + VOXEL_MM / 2;
    let met = 0, sphereOnly = 0;
    for (let trial = 0; trial < 3000; trial++) {
      const m = rotation(), c = [random() * 1000, random() * 1000, random() * 1000];
      const alongMm = random() < 0.4 ? weapon.zones[Math.floor(random() * weapon.zones.length)].from_mm + (random() - 0.5) * 2 * most : random() * weapon.length_mm;
      const offset = [(random() - 0.5) * 4 * most, (random() - 0.5) * 4 * most, (random() - 0.5) * 4 * most];
      const dir = unit(cross(offset, [random() - 0.5, random() - 0.5, random() - 0.5]));
      const { a, b } = across(weapon, c, m, alongMm, offset, random() < 0.8 ? dir : unit([random() - 0.5, random() - 0.5, random() - 0.5]));
      const want = serverMeets(weapon, a, b, c, m, thrusting), got = clientMeets(reach, a, b, c, m);
      assert.equal(got, want, `${id} trial ${trial} (thrusting ${thrusting}): client ${got}, server ${want}`);
      if (want >= 0) met++;
      else if (oldSphereMeets(weapon, a, b, c)) sphereOnly++;
    }
    assert.ok(met > 150 && sphereOnly > 100, `${id} thrusting ${thrusting}: both cases tried (${met} met, ${sphereOnly} the sphere's only)`);
  }
});

test("a_thrusting_point_keeps_to_the_axis_and_a_swung_one_does_not", () => {
  // a dagger stab past a voxel's cube corner, its centre 15 mm off the
  // axis (the grown half size is 12 mm): the cube is met, the axis rule
  // refuses it; swung across (a slash) the edge meets it
  const dagger = ROWS.dagger, m = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], c = [0, 1000, 0];
  const g = VOXEL_MM / 2 + 2, off = [0.85 * g, 0.85 * g, 0], dir = unit([1, -1, 0.3]);
  const { a, b } = across(dagger, c, m, 200, off, unit(cross(off, cross(dir, off))));
  assert.equal(serverMeets(dagger, a, b, c, m, true), -1);
  assert.equal(serverMeets(dagger, a, b, c, m, false), 0);
  assert.equal(clientMeets(Cut.reach(dagger, VOXEL_MM, true), a, b, c, m), -1, "a stab: the axis rule");
  assert.equal(clientMeets(Cut.reach(dagger, VOXEL_MM, false), a, b, c, m), 0, "a slash: the edge");
  // the spear's head swung across (never in play: it only thrusts) is
  // blunt, with no axis rule
  const spear = ROWS.spear, s = across(spear, c, m, 1950, [0.85 * (VOXEL_MM / 2 + 6), 0.85 * (VOXEL_MM / 2 + 6), 0], unit(cross(off, cross(dir, off))));
  assert.equal(clientMeets(Cut.reach(spear, VOXEL_MM, false), s.a, s.b, c, m), serverMeets(spear, s.a, s.b, c, m, false));
  assert.equal(clientMeets(Cut.reach(spear, VOXEL_MM, true), s.a, s.b, c, m), serverMeets(spear, s.a, s.b, c, m, true));
  // a thrust is a spear swing, a dagger stab or lunge, a punch
  const swing = (row, kind, variant) => Attack.wield(Attack.start({ windup_ms: 100, active_ms: 100, recover_ms: 100 }, kind, variant, 0, { pitch: 0 }), row);
  assert.equal(Attack.drivesIn(swing(dagger, "heavy", "stab"), dagger), true);
  assert.equal(Attack.drivesIn(swing(dagger, "light", "lunge"), dagger), true);
  // (the dagger only stabs: every one of its attacks drives in)
  assert.equal(Attack.drivesIn(swing(dagger, "light", "hook-stab-left"), dagger), true);
  assert.equal(Attack.drivesIn(swing(spear, "light", "thrust"), spear), true);
});

test("a_hooking_stab_is_judged_per_sample_as_the_server_judges_it", () => {
  // The dagger's hook-stab sweeps in an arc before it drives in: there its
  // point does not travel along the blade, and the server meets as an edge
  // (strike.rs: per instant, |cos| between the axis and the point's travel
  // since the latest instant at least a quarter voxel back, against
  // strike.thrust_cos 0.82). The client marks each sample so
  // (Cut.markThrust) and its preview meets what the server's rule meets,
  // sample by sample: a block 0.5 m ahead in the arc (an edge) and one
  // further on where it drives in (a thrust). The flags here are worked
  // out apart from cut.js, from the travel of the blade's middle.
  const dagger = ROWS.dagger, I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const base = window.Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
  const s = Attack.wield(Attack.start({ windup_ms: 120, active_ms: 110, recover_ms: 180 }, "light", "hook-stab-right", 0, { pitch: 0 }), dagger);
  const path = Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, base, dagger, s, 0, 21);
  const mid = (o) => o.base.map((v, k) => (v + o.tip[k]) / 2);
  const flags = path.map((o, k) => {
    let d = null;
    for (let j = k - 1; j >= 0 && !d; j--) { const e = mid(o).map((v, i) => v - mid(path[j])[i]); if (Math.hypot(...e) >= VOXEL_MM / 4000) d = e; }
    for (let j = k + 1; j < path.length && !d; j++) { const e = mid(path[j]).map((v, i) => v - mid(o)[i]); if (Math.hypot(...e) >= VOXEL_MM / 4000) d = e; }
    const ax = o.tip.map((v, i) => v - o.base[i]);
    return !!d && Math.abs(dot(d, ax)) / (Math.hypot(...d) * Math.hypot(...ax)) >= 0.82;
  });
  const reach = Cut.reach(dagger, VOXEL_MM, true), marked = Cut.markThrust(path.map((o) => ({ ...o })), reach, 0.82, VOXEL_MM);
  assert.deepEqual(marked.map((o) => o.thrust), flags, "the client's flags are the server's");
  assert.ok(!flags[2] && flags[flags.length - 1], "the arc is an edge, the drive a thrust");
  // a 5 x 5 x 3 block of voxels centred on the point at sample k
  const blockAt = (k) => {
    const c = path[k].tip, pts = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let l = -1; l <= 1; l++) pts.push(c[0] + i * 0.02, c[1] + j * 0.02, c[2] + l * 0.02);
    return { count: pts.length / 3, world: Float64Array.from(pts) };
  };
  // the server's rule over the same instants (the client's steps), each
  // judged with its sample's flag: the voxels met, in order of first meeting
  const serverHits = (body) => {
    const met = new Set(), order = [];
    const meetAll = (a, b, th) => {
      for (let i = 0; i < body.count; i++) {
        if (met.has(i)) continue;
        const c = [0, 1, 2].map((k) => body.world[3 * i + k] * 1000);
        if (serverMeets(dagger, a.map((v) => v * 1000), b.map((v) => v * 1000), c, I, th) >= 0) { met.add(i); order.push(i); }
      }
    };
    meetAll(path[0].base, path[0].tip, flags[0]);
    for (let k = 1; k < path.length; k++) {
      const f = path[k - 1], t = path[k], n = Math.min(64, Math.max(1, Math.ceil(Math.max(Math.hypot(...t.base.map((v, i) => v - f.base[i])), Math.hypot(...t.tip.map((v, i) => v - f.tip[i]))) / reach.step)));
      for (let j = 1; j <= n; j++) {
        const lerp = (p, q) => p.map((v, i) => v + (q[i] - v) * (j / n));
        meetAll(lerp(f.base, t.base), lerp(f.tip, t.tip), flags[k]);
      }
    }
    return new Set(order);
  };
  for (const [k, what] of [[2, "in the arc (an edge)"], [19, "driving in (a thrust)"]]) {
    const body = blockAt(k), mine = new Set(Cut.preview(marked, body, reach, 1000).hits), theirs = serverHits(body);
    assert.ok(theirs.size > 0, `${what}: the server meets the block`);
    assert.deepEqual([...mine].sort((a, b) => a - b), [...theirs].sort((a, b) => a - b), `${what}: the client meets what the server meets`);
  }
  // in the arc the point is 0.5 m out: where a clone at the dagger's
  // working distance stands
  assert.ok(Math.hypot(path[2].tip[0], path[2].tip[2]) > 0.45);
  // a thrusting flag of false at the first sample is not backed out of the skin
  const inside = blockAt(0);
  assert.equal(Cut.fromSkin(marked, [inside], reach), marked);
});

test("the_sword_keeps_its_sphere", () => {
  // a number, as pinned in sword-contact.json; a row without zones too
  assert.equal(typeof Cut.reach(SWORD, VOXEL_MM), "number");
  assert.equal(typeof Cut.reach({ contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2 }, VOXEL_MM), "number");
  for (const id of Object.keys(ROWS)) assert.equal(typeof Cut.reach(ROWS[id], VOXEL_MM), "object", id);
});

// fixtures/clone.bin: the clone as a fresh arena spawns it (see cut.test.mjs).
function fixtureClone() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = window.Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}

test("a_mace_low_sweep_the_server_would_miss_neither_triggers_nor_glows", () => {
  // the player at the origin facing −z; the clone 1 m ahead facing it, at
  // rest (the mace's natural distance: the review's phantom low sweeps)
  const body = Cut.rigid(fixtureClone(), skin, VOXEL_MM / 1000);
  Cut.place(body, Rig.matrices(rig, { pos: [0, 0, -1], yaw: Math.PI }, Rig.zero(rig)));
  const mace = ROWS.mace, reach = Cut.reach(mace, VOXEL_MM), def = { windup_ms: 260, active_ms: 180, recover_ms: 340 };
  const root = { pos: [0, 0, 0], yaw: 0 }, base = window.Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
  const centres = [], frames = [];
  for (let i = 0; i < body.count; i++) {
    centres.push([body.world[3 * i] * 1000, body.world[3 * i + 1] * 1000, body.world[3 * i + 2] * 1000]);
    const o = 9 * body.bone[i], ax = body.axes;
    frames.push([[ax[o], ax[o + 1], ax[o + 2]], [ax[o + 3], ax[o + 4], ax[o + 5]], [ax[o + 6], ax[o + 7], ax[o + 8]]]);
  }
  // the voxels within `r` mm of the segment a→b (a cheap cull)
  const within = (a, b, r) => {
    const d = b.map((v, k) => v - a[k]), len2 = dot(d, d), out = [];
    for (let i = 0; i < centres.length; i++) {
      const w = centres[i].map((v, k) => v - a[k]), t = Math.max(0, Math.min(1, dot(w, d) / len2));
      if (Math.hypot(w[0] - t * d[0], w[1] - t * d[1], w[2] - t * d[2]) < r) out.push(i);
    }
    return out;
  };
  // the weapon at every instant along `samples` (`per`: how many mm apart,
  // by the farther end's travel), in mm
  const instants = (samples, per) => {
    const mm = samples.map((s) => ({ a: s.base.map((v) => v * 1000), b: s.tip.map((v) => v * 1000) })), out = [mm[0]];
    for (let k = 1; k < mm.length; k++) {
      const p = mm[k - 1], q = mm[k], travel = Math.max(Math.hypot(...q.a.map((v, j) => v - p.a[j])), Math.hypot(...q.b.map((v, j) => v - p.b[j])));
      const n = Math.min(64, Math.max(1, Math.ceil(travel / per)));
      for (let j = 1; j <= n; j++) out.push({ a: p.a.map((v, i) => v + (q.a[i] - v) * (j / n)), b: p.b.map((v, i) => v + (q.b[i] - v) * (j / n)) });
    }
    return out;
  };
  // the server's instants are half a voxel apart
  const serverMeetsPath = (samples) => instants(samples, VOXEL_MM / 2).some(({ a, b }) => within(a, b, 120).some((i) => serverMeets(mace, a, b, centres[i], frames[i]) >= 0));
  const oldMeetsPath = (samples) => instants(samples, VOXEL_MM / 2).some(({ a, b }) => within(a, b, 120).some((i) => oldSphereMeets(mace, a, b, centres[i])));
  let phantoms = 0, fired = 0;
  // (the low sweeps pass just by the clone's shins: with no low-aim dip
  // that band is at about -0.11..-0.14 for the sweep and -0.13..-0.16 for
  // the backhand; it was at -0.5 while a low aim dipped the body)
  for (const [variant, pitch] of [["sweep", -0.13], ["backhand", -0.14], ["sweep", -0.1], ["sweep", 0], ["backhand", 0], ["slash", -0.4]]) {
    const swing = Attack.wield(Attack.start(def, "light", variant, 0, { pitch }), mace);
    const samples = Attack.path(rig, root, base, mace, swing, 0, 16);
    // the trigger, frame by frame (60 Hz), as cutFrame runs it
    // (and the server's rule over the same frames)
    let fires = false, prev = null;
    const frames60 = [];
    for (let t = swing.windup; t <= swing.windup + swing.active; t += 1000 / 60) {
      const u = Math.min(1, (t - swing.windup) / swing.active), blade = Attack.path(rig, root, base, mace, swing, u, 1)[0];
      if (!fires) fires = Cut.firstTouch(prev, blade, body, reach) >= 0;
      frames60.push(blade);
      prev = blade;
    }
    const what = `${variant} pitch ${pitch}`, server = serverMeetsPath(frames60);
    assert.equal(fires, server, `${what}: the client fires ${fires}, the server meets ${server}`);
    // the reticle's glow over its own samples
    const glow = Cut.landing(samples, body, reach).hits.length > 0, serverAim = serverMeetsPath(samples);
    assert.equal(glow, serverAim, `${what}: the reticle glows ${glow}, the server meets ${serverAim}`);
    if (fires) fired++;
    if (!server && oldMeetsPath(frames60)) phantoms++;
  }
  assert.ok(phantoms >= 2, `the old sphere's phantom low sweeps were tried (${phantoms})`);
  assert.ok(fired >= 2, `and real hits still fire (${fired})`);
});
