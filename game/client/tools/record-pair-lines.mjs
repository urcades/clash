// Records strike lines with two items held (stage 3D-1, Task 8), as main.js
// builds them in play, for the server's tests of a pair (game/src/strike.rs
// `a_recorded_*` and `the_server_places_a_pair_where_the_browser_does`):
//
//   node game/client/tools/record-pair-lines.mjs > game/client/test/fixtures/pair-lines.json
//
// A new fixture: recorded once; never re-recorded or edited after the tests
// that read it are committed (a pin from here on).
//
// The scenes (modelled on record-clash-lines.mjs and, for the guard, on
// record-guard-lines.mjs): both bodies standing still (the strike's speed is
// 0), at full wind (no `b` tail), the clone at Clone.HOME facing −z, the
// player in front of it facing it, posed every frame at 60 a second by the
// game's own code. The attacker's swing is begun as main.js begins a press
// (Weapons.pressed for the pressed hand, then Bout.begin with the plain
// standing variant of its style; the player aimed level, the clone at a
// height), let go at once. A player holding two is posed as main.js poses
// it (each item carried at its side, Attack.carry paired, then the swing on
// its own arm, Hands.poseFists); one guarding with two as main.js poses its
// guard (the pair carried, then Attack.guard on the arm Guard.hand picks);
// the clone as main.js poses it (Clone.finish with the arms rows). On each
// frame from the swing's start the contact test is main.js's cutFrame
// (Bout.firstTouch against the struck body and its held items, Bout.solids;
// the last stretch, Bout.lastTouch); the first contact's line is
// Bout.strikeLine's with the struck body as its foe (its body, its solids,
// Bout.weaponState with the holds) and the holds (the `h` tail).
//
// The scenes:
//   pair|<hand>|<kind>   the player, sword right and dagger left, throws that
//                        hand's light or heavy at the clone (its sword
//                        alone) from 0.85 of that item's reach (Mind's
//                        stand-off, guard-scene's standOff), level;
//   off-hand|<config>    the player's sword light (sword alone) at the clone
//                        holding sword right and dagger left, the first
//                        configuration tried (the clone's turn from facing
//                        the player, the movement keys, the distance, the
//                        aim) in which the contact test meets the dagger
//                        first: facing, none does (the dagger hangs at the
//                        hip under the hand, and flesh is met first);
//                        turned 1.2 rad, a low thrust does;
//   pin|<dist>           the same blow from the pinned distances 1.0 to
//                        1.3 m, facing, level (what it meets is recorded
//                        either way);
//   guard|<item>|<cfg>   the clone's sword light at the player guarding
//                        (middle, fully risen) with sword right and dagger
//                        left, placed on each item: the first turn of the
//                        player, variant, distance and height tried at
//                        which it meets that item first (the dagger, like
//                        the clone's, only side-on);
//   punch|<kind>         the player, sword in its right, punches with its
//                        empty left (the left button: one arm), at the
//                        clone's chest.
//
// Each entry keeps the line, which item the contact test met first
// (`met`: "<hand> <weapon>" or "body"), the struck body's solids as the
// browser placed them (`solids`: "<hand> <weapon> bx by bz tx ty tz;…" in
// mm), and, for a pair held by the attacker, the attacker's pose as a
// strike line's one target (`pose_line`, never sent) with its solids
// (`own_solids`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ARMS } from "./record-clash-lines.mjs";
import { standOff } from "./guard-scene.mjs";
import { load } from "../test/load.mjs";

load(["guard.js"]);
const { Rig, Motion, Attack, Bout, Cut, Net, Voxels, Weapons, Clone, Hands, Guard } = window;

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const poses = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const VOXEL_MM = poses.voxel_mm, SKIN = Rig.skin(rig, VOXEL_MM);
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const T0 = 1000; // ms: when the swing is begun
const ALL = { left: true, right: true };

const BODY_SET = (() => {
  const bytes = fs.readFileSync(path.join(client, "test/fixtures/clone.bin"));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
})();
const RIGID = Cut.rigid(BODY_SET, SKIN, VOXEL_MM / 1000);

// main.js's placeBody: the body placed with `bones`, its bounding sphere.
function placeBody(v, bones) {
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  v.centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  v.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + half * Math.sqrt(3);
  v.top = hi[1] + half;
  v.placed = v.rigid.count > 0 && Number.isFinite(v.radius);
}

// A holds map (Net's): body → [[hand, item, weapon], …].
function holdsOf(spec) {
  const h = new Map();
  for (const [body, list] of spec) for (const [hand, item, weapon] of list) h.set(`${body}:${hand === "right" ? 1 : 0}`, { item, weapon });
  return h;
}
const SWORD_R = (item) => ["right", item, "broadsword"];
const DAGGER_L = ["left", 6, "dagger"];

const standing = () => ({ speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], posture: null, hands: [true, true] });
const rootAt = (z, yaw) => ({ pos: [0, 0, z], yaw, pitch: 0, roll: 0, lift: 0 });

// main.js's carriedBy: what `body` carries (in `hand`, 3D-1), in its grip.
function carriedBy(holds, body, hand) {
  let held = Weapons.held(holds, body);
  if (hand) {
    const e = Weapons.heldIn(holds, body, hand, ARMS);
    held = e ? { id: e.item, weapon: e.weapon, hands: e.grip, hand: e.hand } : null;
  }
  const own = held && ARMS.weapons[held.weapon];
  if (!own) return null;
  const h = hand ? Weapons.swingFor(ARMS, holds, body, "light", held.hand) : Weapons.swingFor(ARMS, holds, body, "light");
  return { held, row: h && !h.bare ? h.row : own, grip: held.hands, hand: held.hand };
}

// The player as main.js poses it at `t` with `swing` running (or null):
// a pair each carried at its side (Attack.carry, paired), then the swing on
// its own arm (Hands.poseFists, with the swinging hand's item, or the
// carried item a one-arm punch keeps); the limits.
function posePlayer(holds, swing, t, kept) {
  const angles = Motion.angles(rig, standing());
  const pair = Weapons.pair(holds, PLAYER);
  if (pair) for (const e of Weapons.items(holds, PLAYER, ARMS)) Attack.carry(rig, angles, Attack.rowFor(ARMS.weapons, e.weapon, e.grip), e.hand, e.grip, true);
  const c = pair ? carriedBy(holds, PLAYER, swing ? swing.hand : Guard.hand(ARMS, holds, PLAYER)) : Hands.swingCarried(carriedBy(holds, PLAYER), swing);
  if (!pair || swing) Hands.poseFists(rig, angles, swing, t, c ? c.row : null, c ? c.held.hand : undefined, c ? c.grip : undefined, kept, [true, true], false);
  return Rig.clamp(rig, angles);
}

// The player guarding (fully risen, at `aim`) as main.js poses it: the
// pair carried, then the guard on the arm of the item Guard.hand picks.
function poseGuarding(holds, aim) {
  const angles = Motion.angles(rig, standing());
  for (const e of Weapons.items(holds, PLAYER, ARMS)) Attack.carry(rig, angles, Attack.rowFor(ARMS.weapons, e.weapon, e.grip), e.hand, e.grip, true);
  const c = carriedBy(holds, PLAYER, Guard.hand(ARMS, holds, PLAYER));
  Attack.guard(rig, angles, c.row, c.held.hand, c.grip, aim, 1);
  return Rig.clamp(rig, angles);
}

// The clone as main.js poses it (Clone.finish with the arms rows): its
// weapon hand's item carried (a pair at its sides), or `swing` running.
function poseClone(holds, swing, t, state) {
  const w = Clone.weapon(holds, CLONE), c = w ? carriedBy(holds, CLONE, Weapons.pair(holds, CLONE) ? w.hand : undefined) : null;
  return Clone.finish(rig, state, Motion.angles(rig, state, Rig.zero(rig)), holds, null, t, c ? c.row : null, false, c ? c.grip : undefined, swing, CLONE, ARMS);
}

// A press's swing for fighter `f` (main.js's makeSwing / cloneSwing):
// Weapons.pressed for `hand`, the plain standing variant (`axes`: the
// movement keys' { fwd, side }), Bout.begin aimed by `aim`, let go at once.
function pressSwing(f, holds, kind, hand, aim, axes = { fwd: 0, side: 0 }) {
  const o = Weapons.pressed(ARMS, holds, f.id, kind, hand, ALL);
  if (!o) throw new Error(`${f.id}: no ${kind} from the ${hand} hand`);
  const variant = Attack.variant({ ...axes, ground: true, boost: false }, Attack.style(o.held.row, o.held.grip), kind);
  const s = Bout.begin(f, o.held, kind, variant, T0, CHARGING, aim, rig, o.grasp);
  if (!s) throw new Error(`${f.id}: no ${kind} swing`);
  s.model = o.held.weapon;
  Attack.release(s, T0 + 1);
  f.swing = s;
  return s;
}

const mm = (v) => Math.round(v * 1000);
// Solids as "<hand> <weapon> bx by bz tx ty tz" (mm), joined by ";".
const solidText = (wielded, solids) => solids.map((s, i) => [wielded[i].hand, wielded[i].weapon, ...s.base.map(mm), ...s.tip.map(mm)].join(" ")).join(";");

// The first contact of attacker `a`'s running swing with body `d` (each
// { id, fighter, root, pose(t), state: its Clone.target state }): the line
// and what it met, or null when it touches nothing.
function contact(holds, a, d) {
  const swing = a.fighter.swing, row = swing.row, hand = swing.hand;
  const body = { id: d.id, rigid: RIGID, placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const reach = Cut.reach(row, VOXEL_MM, Attack.drivesIn(swing, row));
  const wielded = Bout.wielded(ARMS, holds, d.id), names = Weapons.items(holds, d.id, ARMS); // (one entry each, in the same order)
  wielded.forEach((w, i) => { w.weapon = names[i].weapon; });
  let prev = null, prevU = 0;
  for (let t = T0; t < T0 + 4000; t += FRAME_MS) {
    const da = d.pose(t), dbones = Rig.matrices(rig, d.root, da);
    placeBody(body, dbones);
    const solids = Bout.solids(d.fighter, rig, dbones, wielded);
    const ph = Attack.phase(swing, t), aa = a.pose(t);
    if (ph.stage === "windup" || ph.stage === "hold") continue;
    const abones = Rig.matrices(rig, a.root, aa);
    let u, w, gb;
    if (ph.stage === "active") {
      const blade = Attack.blade(rig, abones, row, hand);
      // (slice 7b: a weapon met only if the sent path meets it too, as main.js's cutFrame)
      const at = (x) => (prev ? prevU + (ph.u - prevU) * x : ph.u);
      const arc = (x) => Attack.path(rig, a.root, aa, row, swing, at(x), PATH_SAMPLES);
      const g0 = Bout.firstTouch(prev, blade, [body], reach, solids, row, arc);
      if (g0 < 0) { prev = blade; prevU = ph.u; continue; }
      u = at(g0);
      const wt = Bout.weaponOn(prev, blade, solids, row, arc);
      w = wt && { u: at(wt.u), solid: wt.solid };
      const g = Bout.firstTouch(prev, blade, [body], reach);
      gb = g >= 0 ? at(g) : -1;
    } else {
      // the last stretch, as cutFrame runs it once the active stage ends
      if (!prev) return null;
      const end = Attack.path(rig, a.root, aa, row, swing, 1, 1)[0];
      gb = Bout.lastTouch(prev, prevU, end, [body], reach);
      const wt = Bout.weaponOn(prev, end, solids, row, (x) => Attack.path(rig, a.root, aa, row, swing, prevU + (1 - prevU) * x, PATH_SAMPLES));
      w = wt && { u: prevU + (1 - prevU) * wt.u, solid: wt.solid };
      if (gb < 0 && !w) return null;
      u = w && (gb < 0 || w.u <= gb) ? w.u : gb;
    }
    a.fighter.root = a.root;
    a.fighter.angles = aa;
    const env = {
      rig, bodies: [body], target: (v) => (v.id === d.id ? Clone.target(d.state, da, d.root, d.id) : null),
      voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES,
      foe: { body, solids, state: Bout.weaponState(d.fighter, t, holds) }, holds,
    };
    const out = Bout.strikeLine(a.fighter, env, t, row, u, !prev);
    if (!out) return null;
    const first = !!w && (gb < 0 || w.u <= gb);
    const entry = {
      line: out.line, u: Math.round(u * 1000) / 1000, ms: Math.round(t - T0),
      met: first ? `${wielded[w.solid].hand} ${wielded[w.solid].weapon}` : "body",
      solids: solidText(wielded, solids),
    };
    if (Weapons.pair(holds, a.id)) {
      // the attacker's pose, as a strike line's one target (never sent)
      const own = Bout.wielded(ARMS, holds, a.id), ownNames = Weapons.items(holds, a.id, ARMS);
      own.forEach((w, i) => { w.weapon = ownNames[i].weapon; });
      const t0 = Clone.target(a.state, aa, a.root, a.id);
      entry.pose_line = Cut.request(d.id, "broadsword", "light", "slash", 0, 0, 100, [{ base: [0, 0, 0], tip: [0, 0, 1] }, { base: [0, 0, 0], tip: [0, 0, 1] }], [t0], null, null);
      entry.own_solids = solidText(own, Bout.solids(a.fighter, rig, abones, own));
    }
    return entry;
  }
  return null;
}

// The player (`holds`, swinging `kind` from `hand`, `axes`, `pitch`)
// `dist` m in front of the clone: its first contact.
function playerStrike(holds, kind, hand, dist, { axes, pitch = 0, x = 0, height, turn = 0 } = {}) {
  // (`turn`: the clone turned that far from facing the player, radians; its left side toward the player when positive)
  // (`height`: aimed at that height above the feet, as the overhead view aims, in place of the level `pitch`)
  // (`x`: the player stood that far along x, still facing the clone's centre)
  const proot = rootAt(Clone.HOME[2] - dist, Math.PI), croot = { ...rootAt(0, 0), pos: Clone.HOME.slice() };
  if (x) { proot.pos = [Clone.HOME[0] + x, 0, Clone.HOME[2] - dist]; proot.yaw = Math.atan2(x, -dist); }
  croot.yaw = turn;
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fp.position = proot.pos.slice();
  pressSwing(fp, holds, kind, hand, height ? { height, feet: 0 } : { over: false, pitch, hover: null, feet: 0 }, axes);
  const kept = {}, cstate = standingPose(croot);
  return contact(holds,
    { id: PLAYER, fighter: fp, root: proot, state: standingPose(proot), pose: (t) => posePlayer(holds, Attack.phase(fp.swing, t).stage === "done" ? null : fp.swing, t, kept) },
    { id: CLONE, fighter: fc, root: croot, state: cstate, pose: (t) => poseClone(holds, null, t, cstate) });
}

// The clone's sword light aimed at `height` m from `dist` m at the player
// guarding with `holds` (middle, fully risen): its first contact.
// (`turn`: the player turned that far from facing the clone, radians;
// `axes`: the clone's variant, as the movement keys would choose it)
function cloneStrike(holds, dist, height, { turn = 0, axes } = {}) {
  const proot = rootAt(Clone.HOME[2] - dist, Math.PI + turn), croot = { ...rootAt(0, 0), pos: Clone.HOME.slice() };
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fc.position = croot.pos.slice();
  pressSwing(fc, holds, "light", Clone.weapon(holds, CLONE).hand, { height, feet: 0 }, axes);
  const angles = poseGuarding(holds, { level: 0, side: 0 }), cstate = standingPose(croot);
  return contact(holds,
    { id: CLONE, fighter: fc, root: croot, state: cstate, pose: (t) => poseClone(holds, Attack.phase(fc.swing, t).stage === "done" ? null : fc.swing, t, cstate) },
    { id: PLAYER, fighter: fp, root: proot, state: standingPose(proot), pose: () => angles });
}

const round = (x) => Math.round(x * 1000) / 1000;
const AXES = [[0, 0], [0, 1], [0, -1], [1, 0], [1, 1], [1, -1], [-1, 0]];

// (the scenes, for trying other configurations by hand)
export { playerStrike, cloneStrike, holdsOf, SWORD_R, DAGGER_L, PLAYER, CLONE };
export function record() {
  const out = {};
  // the pair's own blows: each hand's light and heavy
  const pair = holdsOf([[PLAYER, [SWORD_R(1), DAGGER_L]], [CLONE, [SWORD_R(2)]]]);
  for (const [hand, weapon] of [["left", "dagger"], ["right", "broadsword"]]) for (const kind of ["light", "heavy"]) {
    const dist = round(standOff(weapon));
    const e = playerStrike(pair, kind, hand, dist);
    if (!e) throw new Error(`pair ${hand} ${kind}: no contact at ${dist}`);
    out[`pair|${hand}|${kind}`] = { dist, ...e };
  }
  // the clone's carried dagger: a sword light that meets it first. Facing
  // the clone, none of the blows tried does (the dagger hangs at the hip
  // under its hand, and flesh is met first); turned side-on
  // a low thrust does. The first configuration (the clone's turn, the
  // movement keys, the distance, the aim) that does is recorded.
  const clonePair = holdsOf([[PLAYER, [SWORD_R(1)]], [CLONE, [SWORD_R(2), DAGGER_L]]]);
  let found = null;
  search: for (const turn of [0, -0.4, -0.8, -1.2, -1.57]) for (const [fwd, side] of AXES) for (let d = 80; d <= 160; d += 5) for (const aim of [{ pitch: 0 }, { height: 0.5 }, { height: 0.7 }, { height: 0.9 }]) {
    const e = playerStrike(clonePair, "light", "right", d / 100, { axes: { fwd, side }, turn, ...aim });
    if (e && e.met === "left dagger") {
      found = { key: `off-hand|${turn}|${fwd} ${side}|${d / 100}|${aim.height ? `h${aim.height}` : `p${aim.pitch}`}`, e: { dist: d / 100, turn, fwd, side, ...aim, ...e } };
      break search;
    }
  }
  if (!found) throw new Error("no sword light meets the clone's dagger first");
  out[found.key] = found.e;
  // the pinned distances, level
  for (let d = 100; d <= 130; d += 5) {
    const e = playerStrike(clonePair, "light", "right", d / 100);
    out[`pin|${d / 100}`] = e ? { dist: d / 100, ...e } : { dist: d / 100, line: null };
  }
  // the clone's sword light on the pair's guard, on each item
  const guarding = holdsOf([[PLAYER, [SWORD_R(1), DAGGER_L]], [CLONE, [SWORD_R(2)]]]);
  // (facing the clone the guarding sword is met first; the dagger at the
  // hip only with the player turned side-on: the first turn, variant,
  // distance and height tried at which the blow meets that item first)
  for (const item of ["right broadsword", "left dagger"]) {
    let hit = null;
    const base = standOff("broadsword");
    look: for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.57, -1.57]) for (const [fwd, side] of AXES) for (let dd = -20; dd <= 40; dd += 5) for (let h = 40; h <= 180; h += 10) {
      const dist = round(base + dd / 100), e = cloneStrike(guarding, dist, h / 100, { turn, axes: { fwd, side } });
      if (e && e.met === item) { hit = { key: `guard|${item.split(" ")[1]}|${turn}|${fwd} ${side}|${h / 100}@${dist}`, e: { dist, height: h / 100, turn, fwd, side, ...e } }; break look; }
    }
    if (!hit) throw new Error(`no clone light meets the guarding pair's ${item} first`);
    out[hit.key] = hit.e;
  }
  // the one-arm punch: the left, beside a sword in the right
  const punch = holdsOf([[PLAYER, [SWORD_R(1)]], [CLONE, [SWORD_R(2)]]]);
  for (const kind of ["light", "heavy"]) {
    let e = null, dist = 0;
    for (let d = 50; d <= 90 && !e; d += 5) { dist = d / 100; e = playerStrike(punch, kind, "left", dist); }
    if (!e) throw new Error(`punch ${kind}: no contact`);
    out[`punch|${kind}`] = { dist, ...e };
  }
  return out;
}

// The file's text: one entry a line, so the server's tests read it by key.
export function format(all) {
  const keys = Object.keys(all);
  return "{\n" + keys.map((k, i) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}${i < keys.length - 1 ? "," : ""}`).join("\n") + "\n}\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(format(record()));
