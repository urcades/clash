// The guard in the clone's blow's way (stage 3B-2, Task 5b; the scene
// test/guard-meets.test.mjs judges): a standing player holding a guard, the
// clone at its mind's stand-off for its sword (Mind.STAND_OFF of its reach,
// as Mind.decide places it), throwing its sword's light and heavy as
// main.js's cloneSwing begins them (the plain standing variant of its
// style). The middle guard is tried against the mind's own aim (the chest,
// Mind.aimAt); the high and low guards against aims this scene chooses (the
// head; 0.6 m). Frame by frame over the active stage, at the frame phases a
// 60 Hz game can produce, what the blade path meets first, the guarding
// weapon or flesh (and which part of it). `blowOn` rebuilds main.js's
// cutFrame loop (each active frame's Bout.firstTouch, here split into its
// two halves, the body's Cut.firstTouch and the weapon's Bout.weaponTouch,
// then the last stretch) from the same game functions; there is no shared
// function, so a change to cutFrame must be made here too.
import fs from "node:fs";
import { ARMS } from "./record-clash-lines.mjs"; // (loads the browser modules too)
import { load } from "../test/load.mjs";

load(["rack.js", "mind.js"]);
const { Rig, Motion, Attack, Bout, Cut, Net, Voxels, Weapons, Clone, Mind, Move } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL_MM = fixture.voxel_mm, SKIN = Rig.skin(rig, VOXEL_MM);
const PLAYER = 1, CLONE = 2;
const CHARGING = { chargeMs: 900, quicken: 0.25 };
const PHASES = [0, 4, 8, 12]; // ms into the active stage of the first frame
const FRAME_MS = 1000 / 60;
const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });
function holdsOf(body, weapon, hands) {
  const h = new Map();
  for (const hand of hands) h.set(`${body}:${hand === "right" ? 1 : 0}`, { item: 9, weapon });
  return h;
}
const BODY_SET = (() => {
  const bytes = fs.readFileSync(new URL("../test/fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
})();
// the player's body placed with `bones`, as main.js's placeBody places it
function bodyOf(id, bones) {
  const v = { id, rigid: Cut.rigid(BODY_SET, SKIN, VOXEL_MM / 1000), placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  v.centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  v.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + half * Math.sqrt(3);
  v.top = hi[1] + half;
  v.placed = true;
  return v;
}
const boneAt = (bones, id) => { const b = rig.parts.findIndex((p) => p.id === id); return [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]]; };

// The guards the player holds: the weapon (in the hands that hold it) and
// its grip.
export const GUARDS = {
  sword: { weapon: "broadsword", hands: ["right"], grip: 1 },
  mace: { weapon: "mace", hands: ["right"], grip: 1 },
  "sword (left hand)": { weapon: "broadsword", hands: ["left"], grip: 1, hand: "left" },
  "mace (left hand)": { weapon: "mace", hands: ["left"], grip: 1, hand: "left" },
  "sword (two hands)": { weapon: "broadsword", hands: ["right", "left"], grip: 2 },
  "mace (two hands)": { weapon: "mace", hands: ["right", "left"], grip: 2 },
  spear: { weapon: "spear", hands: ["right", "left"], grip: 2 },
  "spear (one hand)": { weapon: "spear", hands: ["right"], grip: 1 },
  gloves: { weapon: "gloves", hands: ["right", "left"], grip: 1 },
  dagger: { weapon: "dagger", hands: ["right"], grip: 1 },
};
// The player standing `dist` m in front of the clone (at Clone.HOME, facing
// −z), facing it, holding guard `g` at `aim` (fully risen) and posed as
// main.js poses it (the carried pose, the guard, the limits, the second
// hand): its placed body, the solids of what it holds, its chest and head.
// (`weight`: how far the guard has risen, Guard.weight's 0..1; fully
// risen when left out)
export function guardingPlayer(g, aim, dist, weight = 1) {
  const root = { pos: [0, 0, Clone.HOME[2] - dist], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const holds = holdsOf(PLAYER, g.weapon, g.hands), held = Weapons.swingFor(ARMS, holds, PLAYER, "light");
  const row = held.row, hand = g.hand || "right";
  const angles = Rig.zero(rig);
  Motion.angles(rig, standingPose(root), angles);
  Attack.apply(rig, angles, null, 1000, row, hand, g.grip);
  if (aim) Attack.guard(rig, angles, row, hand, g.grip, aim, weight);
  Rig.clamp(rig, angles);
  if (g.grip === 2 && Attack.style(row, 2) === "blade2") Attack.offHand(rig, angles, row);
  else if (g.grip === 2) Attack.twoHands(rig, angles, row);
  const bones = Rig.matrices(rig, root, angles);
  const solids = Bout.solids(Bout.fighter(PLAYER, CLONE), rig, bones, Bout.wielded(ARMS, holds, PLAYER));
  const chest = (boneAt(bones, "torso")[1] + boneAt(bones, "neck")[1]) / 2;
  return { root, angles, bones, body: bodyOf(PLAYER, bones), solids, chest, head: boneAt(bones, "head")[1] + 0.12 };
}
// Where the clone's mind stands it off a standing player holding nothing
// in its way (its goal's distance), with the clone's `weapon`.
export function standOff(weapon = "broadsword") {
  const holds = holdsOf(CLONE, weapon, ["right"]), held = Weapons.swingFor(ARMS, holds, CLONE, "light");
  const f = Bout.fighter(CLONE, PLAYER);
  const you = { pos: [0, 0, 0], posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8 };
  const view = Bout.view(f, true, { pos: [0, 0, 3], yaw: 0, posture: 0, caps: null, held, radius: Move.BODY_RADIUS }, you, [], rig);
  const d = Mind.decide(Mind.create(), view, { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 }, 0, () => 0.5);
  return Math.hypot(d.goal[0], d.goal[1]);
}
// The clone's `kind` swing (variant `variant`; absent: main.js's cloneSwing's)
// of `weapon`, aimed at `height` (m above its feet), held `holdMs` past its
// windup (0: let go at once), posed frame by frame as main.js poses it
// (Clone.finish), against player `p`: per frame phase, what it meets first:
// { at: "weapon" | "flesh" | "nothing", part (flesh: the body part nearest
// the blade there), u }.
export function blowOn(p, kind, height, { weapon = "broadsword", variant, holdMs = 0 } = {}) {
  const holds = holdsOf(CLONE, weapon, ["right"]), held = Weapons.swingFor(ARMS, holds, CLONE, kind);
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const v = variant || Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind);
  const f = Bout.fighter(CLONE, PLAYER);
  const now = 1000, swing = Bout.begin(f, held, kind, v, now, CHARGING, { height, feet: 0 }, rig);
  Attack.release(swing, now + 1 + swing.windup + holdMs);
  f.swing = swing;
  f.root = root;
  const s = standingPose(root);
  const pose = (t) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, t, held.row, held.grip === 2, held.grip, swing);
  const row = held.row, reach = Cut.reach(row, VOXEL_MM, Attack.drivesIn(swing, row));
  const bodies = Bout.placed([p.body], f, () => undefined);
  const start = Attack.activeEnd(swing) - swing.active;
  return PHASES.map((offset) => {
    let prev = null, prevU = 0;
    for (let t = start + offset; ; t += FRAME_MS) {
      const ph = Attack.phase(swing, t), angles = pose(t);
      let blade, g, w;
      if (ph.stage !== "active") {
        if (!prev) return { at: "nothing" };
        blade = Attack.path(rig, root, angles, row, swing, 1, 1)[0];
        g = Bout.lastTouch(prev, prevU, blade, bodies, reach);
        g = g >= 0 ? (g - prevU) / Math.max(1e-9, 1 - prevU) : -1;
        w = Bout.weaponTouch(prev, blade, p.solids, row);
        if (g < 0 && !w) return { at: "nothing" };
      } else {
        blade = Attack.blade(rig, Rig.matrices(rig, root, angles), row, swing.hand);
        g = Bout.firstTouch(prev, blade, bodies, reach);
        w = Bout.weaponTouch(prev, blade, p.solids, row);
      }
      if (g >= 0 || w) {
        const u = (x) => (prev ? prevU + ((ph.stage === "active" ? ph.u : 1) - prevU) * x : ph.u);
        if (w && (g < 0 || w.u <= g)) return { at: "weapon", u: u(w.u) };
        const k = prev ? g : 1, b = prev ? { base: lerp3(prev.base, blade.base, k), tip: lerp3(prev.tip, blade.tip, k) } : blade;
        return { at: "flesh", part: nearestPart(p, b), u: u(g) };
      }
      prev = blade;
      prevU = ph.u;
    }
  });
}
const lerp3 = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
// the body part whose voxel lies nearest the blade's centre line
function nearestPart(p, blade) {
  const w = Cut.place(p.body.rigid, p.bones), d = blade.tip.map((x, i) => x - blade.base[i]), dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  let best = Infinity, part = "?";
  for (let i = 0; i < p.body.rigid.count; i++) {
    const q = [w[3 * i], w[3 * i + 1], w[3 * i + 2]];
    const t = Math.max(0, Math.min(1, ((q[0] - blade.base[0]) * d[0] + (q[1] - blade.base[1]) * d[1] + (q[2] - blade.base[2]) * d[2]) / dd));
    const e = Math.hypot(q[0] - blade.base[0] - d[0] * t, q[1] - blade.base[1] - d[1] * t, q[2] - blade.base[2] - d[2] * t);
    if (e < best) { best = e; part = rig.parts[rig.bones[p.body.rigid.bone[i]].part].id; }
  }
  return part;
}

// The blows a guard level is meant for: the mind's own (at the chest) for
// the middle guard; at the head for the high; at the legs (0.6 m) for the
// low. Each the sword's light, its heavy let go at once, and its heavy
// held half its charge.
export const LEVEL_OF = { middle: 0, high: 1, low: -1 };
export const aimFor = (which, p) => (which === "middle" ? Mind.aimAt({ chest: p.chest, down: false }) : which === "high" ? p.head : 0.6);
export const BLOWS = [["light", 0], ["heavy", 0], ["heavy", CHARGING.chargeMs / 2]];
export function table(g, which, opts = {}) {
  const dist = opts.dist || standOff(), p = guardingPlayer(g, { level: LEVEL_OF[which], side: 0 }, dist), rows = [];
  for (const [kind, holdMs] of BLOWS) rows.push({ kind, holdMs, hits: blowOn(p, kind, aimFor(which, p), { holdMs, variant: opts.variant }) });
  return { dist, rows };
}
export const summary = (t) => t.rows.map((r) => `${r.kind}${r.holdMs ? "+held" : ""} ${r.hits.map((h) => (h.at === "weapon" ? "W" : h.at === "flesh" ? h.part : "-")).join("/")}`).join("; ");
export const weaponFirst = (t) => t.rows.every((r) => r.hits.every((h) => h.at === "weapon"));

export { rig, Attack, Bout, Rig, Motion, Clone };
