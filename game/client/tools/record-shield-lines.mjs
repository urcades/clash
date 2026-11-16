// Records strike lines that meet a shield, or pass one, as main.js builds
// them in play (stage 3D-3, Task 10), for the server's shield examples
// (game/src/strike.rs `shield_example_*`) and its calibration of the bite,
// the punch-through and the rise:
//
//   node game/client/tools/record-shield-lines.mjs > game/client/test/fixtures/shield-lines.json
//
// A new fixture: recorded once; never re-recorded or edited after the tests
// that read it are committed (a pin from then on;
// test/shield-lines.test.mjs checks it is current).
//
// Modelled on record-weight-lines.mjs: both bodies standing still (the
// strike's speed is 0), at full wind (no `b` tail), the clone at Clone.HOME
// facing −z (yaw 0), the attacker's foe `dist` m in front of it facing it
// (yaw π, turned `turn` radians more), moved `side` m along x (+x the
// clone's right as it faces −z, its sword side), with the real `arms` rows (record-clash-lines.mjs's ARMS).
// Each body holds what the scene says (item ids as the server's spawn:
// 1 the player's sword, 2 the clone's, 3 the mace, 5 the spear, 8 the round
// shield, 9 the kite, 10 the buckler) and is posed every frame at 60 a second by the game's
// own code as main.js poses the clone (Clone.finish with the arms rows: a
// pair carried each at its side; the guard of every guarding hand, Guard.hand
// and Guard.raised, at its level, fully risen; beside a swing of a hand that
// does not lower it, Guard.drawn and Guard.swingLowers). The attacker's swing
// is begun as main.js begins it (Bout.begin with the plain standing variant
// of its style, aimed at `height` m above its feet: the overhead view's
// hovered height), let go after `charge` × the charge time past its windup
// (a click when 0). On each frame of its active stage the contact test is
// main.js's cutFrame (Bout.firstTouch against the struck body and its held
// solids, plates and blades; the last stretch, Bout.lastTouch), and the
// first contact's line is Bout.strikeLine's with the struck body as its foe
// (its body, its solids, Bout.weaponState with the holds and its swinging
// item's travel) and the holds.
//
// Each entry keeps the line, whose it is (`by`), when (`ms` after the
// attacker's swing began; `u` of the active stage), which of the struck
// body's solids the contact test met first (`met`: "<hand> <weapon>", or
// "flesh"), the body part nearest the blade at that contact (`nearest`: for
// a "flesh" entry the part the blow lands on; for a plate's, the part beside
// or behind the plate), the struck body's guard level (`level`: Guard.aim's
// of its look, as main.js aims the clone's guard; null when its guard is
// down) and every plate the struck body holds as the browser places it in
// that pose (`plates`: hand, weapon, corners in world mm to a tenth, the
// middle plane's).
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { ARMS } from "./record-clash-lines.mjs";
import { load } from "../test/load.mjs";

load(["wind.js", "guard.js"]);
const { Rig, Motion, Attack, Voxels, Net, Cut, Weapons, Clone, Bout, Guard } = globalThis;

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const poses = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const skin = Rig.skin(rig, poses.voxel_mm);
const VOXEL_MM = poses.voxel_mm;
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const T0 = 1000; // ms: when the attacker's swing is begun
const LEAD_MS = 200; // both posed this long before it

// What a hand holds: [weapon, item id, hands held in (2: the spear)].
const SWORD1 = ["broadsword", 1], SWORD2 = ["broadsword", 2], MACE = ["mace", 3], SPEAR = ["spear", 5];
const ROUND = ["round-shield", 8], KITE = ["kite-shield", 9], BUCKLER = ["buckler", 10];

// The scenes: `by` the attacker ("player" or "clone"); `player` and `clone`
// what each holds ({ left, right, both }: a [weapon, item] each, `both` a
// two-handed hold); `guard` per body: its guard raised, toward the look's
// pitch in radians given (the level is Guard.aim's of it, as main.js
// derives the clone's; 0: level 0, Guard.LEVEL_RAD: the high guard), or
// absent: down and looking level;
// `swing` = { hand, kind, charge (0..1 of the charge time past the
// windup) }; `dist`, `side` the foe's place (see the header); `height` the
// aim. Each scene's place and aim were found by trying them until the
// contact test met what its name says first.
export const SCENES = [
  // 1. sword light and heavy at the chest of the clone, its round shield
  // raised (level 0), its sword in its right hand; the same on the kite
  ...["round", "kite"].flatMap((s) => ["light", "heavy"].map((kind) => ({
    name: `sword-${kind}-on-${s}`, by: "player", dist: 1.6, side: 0, height: 1.3,
    player: { right: SWORD1 }, clone: { left: s === "round" ? ROUND : KITE, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind, charge: 0 },
  }))),
  // 2. the mace's heavy on each raised shield
  ...["round", "kite"].map((s) => ({
    name: `mace-heavy-on-${s}`, by: "player", dist: 1.4, side: 0, height: 1.3,
    player: { right: MACE }, clone: { left: s === "round" ? ROUND : KITE, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "heavy", charge: 0 },
  })),
  // 3. a fully charged two-handed spear thrust at the middle of each
  // raised shield
  ...["round", "kite"].map((s) => ({
    name: `spear-charged-on-${s}`, by: "player", dist: 1.8, side: 0, height: 1.2,
    player: { both: SPEAR }, clone: { left: s === "round" ? ROUND : KITE, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "light", charge: 1 },
  })),
  // 4. a sword light at the clone's thigh under its round shield raised high
  // (the clone looking up by Guard.LEVEL_RAD: level 1)
  {
    name: "sword-light-under-high-round", by: "player", dist: 1.2, side: -0.2, height: 0.4,
    player: { right: SWORD1 }, clone: { left: ROUND, right: SWORD2 }, guard: { clone: Guard.LEVEL_RAD },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // and the same blow from the same place aimed at 1.6 m, the height the
  // high shield covers: it meets the plate (the contrast that shows the
  // shield, not the place, decides scene 4)
  {
    name: "sword-light-on-high-round", by: "player", dist: 1.2, side: -0.2, height: 1.6,
    player: { right: SWORD1 }, clone: { left: ROUND, right: SWORD2 }, guard: { clone: Guard.LEVEL_RAD },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 5. a spear thrust aimed 0.15 m outside the raised kite's edge at
  // shoulder height: from the clone's sword side, turned in toward it, its
  // point passing 0.157 m outside the plate's inner edge where it crosses
  // the plate's plane, into the upper right arm
  {
    name: "spear-past-the-kite", by: "player", dist: 1.6, side: 1, turn: -0.45, height: 1.45,
    player: { both: SPEAR }, clone: { left: KITE, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 6. a sword light at the clone's flank, its round shield hanging: from
  // its shield side and from its sword side (the player 1.2 m to that side,
  // level with it, turned to face it)
  {
    name: "sword-light-at-the-shield-flank", by: "player", dist: 0, side: -1.2, turn: Math.PI / 2, height: 1.2,
    player: { right: SWORD1 }, clone: { left: ROUND, right: SWORD2 }, guard: {},
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  {
    name: "sword-light-at-the-sword-flank", by: "player", dist: 0, side: 1.2, turn: -Math.PI / 2, height: 1.2,
    player: { right: SWORD1 }, clone: { left: ROUND, right: SWORD2 }, guard: {},
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 7. the player's sword light from behind its own raised kite (the kite
  // in its left hand, the sword in its right) at the clone holding its
  // sword alone; the line names hand 1
  {
    name: "sword-light-from-behind-the-kite", by: "player", dist: 1.2, side: 0, height: 1.3,
    player: { left: KITE, right: SWORD1 }, clone: { right: SWORD2 }, guard: { player: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 8. the clone's sword light on the player's raised round shield (the
  // parry scene: the server presses its guard 300 ms before the meeting),
  // and the same on the player's raised sword
  {
    name: "clone|sword-light-on-raised-round", by: "clone", dist: 1.4, side: 0, height: 1.1,
    player: { left: ROUND, right: SWORD1 }, clone: { right: SWORD2 }, guard: { player: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  {
    name: "clone|sword-light-on-raised-sword", by: "clone", dist: 1.4, side: 0, height: 1.1,
    player: { right: SWORD1 }, clone: { right: SWORD2 }, guard: { player: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 9. the player's shove and rim blow with each shield (in its left hand,
  // its sword in its right), the clone holding its sword: the shove at the
  // clone's chest (it lands on the torso, from 0.45 m); the rim blow aimed
  // at the chest lands on the clone's right forearm (coming down across
  // toward the shield's side, it meets the forearm before the chest from
  // wherever before the chest it starts); a shove at the clone's raised
  // sword guard, and the same body's sword light at that guard
  ...["round", "kite"].flatMap((s) => [["shove", "light", 0.45, 0, "chest"], ["rim", "heavy", 0.4, -0.1, "forearm"]].map(([what, kind, dist, side, at]) => ({
    name: `${what}-${s}-at-the-${at}`, by: "player", dist, side, height: 1.3,
    player: { left: s === "round" ? ROUND : KITE, right: SWORD1 }, clone: { right: SWORD2 }, guard: {},
    swing: { hand: "left", kind, charge: 0 },
  }))),
  {
    name: "shove-round-on-a-sword-guard", by: "player", dist: 0.7, side: -0.4, height: 1.3,
    player: { left: ROUND, right: SWORD1 }, clone: { right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "left", kind: "light", charge: 0 },
  },
  {
    name: "sword-light-on-a-sword-guard", by: "player", dist: 1.4, side: 0, height: 1.1,
    player: { left: ROUND, right: SWORD1 }, clone: { right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // 10. the clone holding both shields raised (the round in its left hand,
  // the kite in its right), a sword heavy on each
  {
    name: "sword-heavy-on-the-pair-round", by: "player", dist: 1.4, side: -0.2, height: 1.3,
    player: { right: SWORD1 }, clone: { left: ROUND, right: KITE }, guard: { clone: 0 },
    swing: { hand: "right", kind: "heavy", charge: 0 },
  },
  {
    name: "sword-heavy-on-the-pair-kite", by: "player", dist: 1.4, side: 0.4, height: 1.1,
    player: { right: SWORD1 }, clone: { left: ROUND, right: KITE }, guard: { clone: 0 },
    swing: { hand: "right", kind: "heavy", charge: 0 },
  },
  // 11 (stage 3D-3b). The buckler, each shaped as its 3D-3 neighbour, from
  // the same place: the sword light and heavy at the middle of the clone's
  // raised buckler (level 0), its sword in its right hand; the mace's heavy
  // on it; a fully charged two-handed spear thrust at its middle
  ...["light", "heavy"].map((kind) => ({
    name: `sword-${kind}-on-buckler`, by: "player", dist: 1.6, side: 0, height: 1.3,
    player: { right: SWORD1 }, clone: { left: BUCKLER, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind, charge: 0 },
  })),
  {
    name: "mace-heavy-on-buckler", by: "player", dist: 1.4, side: 0, height: 1.3,
    player: { right: MACE }, clone: { left: BUCKLER, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "heavy", charge: 0 },
  },
  {
    name: "spear-charged-on-buckler", by: "player", dist: 1.8, side: 0, height: 1.2,
    player: { both: SPEAR }, clone: { left: BUCKLER, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "light", charge: 1 },
  },
  // a sword light at the clone's thigh, its buckler raised at level 0 (from
  // scene 4's place): it passes under the small board and lands on flesh
  {
    name: "sword-light-under-the-buckler", by: "player", dist: 1.2, side: -0.2, height: 0.4,
    player: { right: SWORD1 }, clone: { left: BUCKLER, right: SWORD2 }, guard: { clone: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
  // the clone's sword light on the player's raised buckler (the parry
  // scene, as scene 8), aimed at 1.25 m: the buckler's middle (at 1.1 m,
  // scene 8's aim, it passes under the small board into the chest)
  {
    name: "clone|sword-light-on-raised-buckler", by: "clone", dist: 1.4, side: 0, height: 1.25,
    player: { left: BUCKLER, right: SWORD1 }, clone: { right: SWORD2 }, guard: { player: 0 },
    swing: { hand: "right", kind: "light", charge: 0 },
  },
];

function fixtureClone() {
  const bytes = fs.readFileSync(path.join(client, "test/fixtures/clone.bin"));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}
const RIGID = Cut.rigid(fixtureClone(), skin, VOXEL_MM / 1000);

// main.js's placeBody: the body placed with `bones`, its bounding sphere.
function placeBody(v, bones) {
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < v.rigid.count; i++) {
    const x = w[3 * i], y = w[3 * i + 1], z = w[3 * i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  v.centre = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  v.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + half * Math.sqrt(3);
  v.top = y1 + half;
  v.placed = v.rigid.count > 0 && Number.isFinite(v.radius);
}

// The holds map (Net's) for body `id` holding `h` ({ left, right, both }).
function holdsOf(id, h) {
  const out = [];
  if (h.both) for (const k of [0, 1]) out.push([`${id}:${k}`, { item: h.both[1], weapon: h.both[0] }]);
  if (h.left) out.push([`${id}:0`, { item: h.left[1], weapon: h.left[0] }]);
  if (h.right) out.push([`${id}:1`, { item: h.right[1], weapon: h.right[0] }]);
  return out;
}
const plainVariant = (held, kind) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind);

// main.js's carriedBy: what body `body` carries (in `hand`, of two).
function carriedBy(holds, body, hand) {
  let held = Weapons.held(holds, body);
  if (hand) {
    const e = Weapons.heldIn(holds, body, hand, ARMS);
    held = e ? { id: e.item, weapon: e.weapon, hands: e.grip, hand: e.hand } : null;
  }
  const own = held && ARMS.weapons[held.weapon];
  if (!own) return null;
  const h = hand ? Weapons.swingFor(ARMS, holds, body, "light", held.hand) : Weapons.swingFor(ARMS, holds, body, "light");
  const row = h && !h.bare ? h.row : own, grip = held.hands;
  return { held, row, grip, hand: held.hand, second: held.hands === 2 ? globalThis.Hands.secondHand(Attack.style(row, grip)) : null };
}

// The guard level main.js gives a body looking as `state` looks (its
// clone block: Guard.aim of the look's pitch and yaw, not the overhead view).
const levelOf = (state) => Guard.aim({ over: false, pitch: state.look.pitch, lookYaw: state.look.yaw, hover: null, feet: 0 }).level;

// Body `id`'s angles at `t` as main.js poses the clone (its block in
// main.js's frame: Guard.posed with Guard.aim of its look, Clone.finish with
// the arms rows): its swing `swing` (or none), its guard fully risen when
// `up` (else down).
function pose(id, state, holds, swing, up, t) {
  const pair = Weapons.pair(holds, id);
  const guardHand = Guard.hand(ARMS, holds, id);
  const cc = pair ? carriedBy(holds, id, swing ? swing.hand : Clone.weapon(holds, id, ARMS).hand) : carriedBy(holds, id);
  const sc = globalThis.Hands.swingCarried(cc, swing);
  const guards = up && guardHand ? carriedBy(holds, id, guardHand) : null;
  const guard = Guard.posed({
    aim: Guard.aim({ over: false, pitch: state.look.pitch, lookYaw: state.look.yaw, hover: null, feet: 0 }), weight: up ? 1 : 0, at: guards ? { hand: guardHand, row: guards.row, grip: guards.grip } : {},
    also: up ? Guard.raised(Guard.hands(ARMS, holds, id), (h) => carriedBy(holds, id, h), guardHand) : [],
    swinging: !!swing, pair, lowered: !!swing && Guard.swingLowers(ARMS, holds, id, swing.hand, false),
  });
  state.guard = guard;
  const angles = Motion.angles(rig, state, Rig.zero(rig));
  return Clone.finish(rig, state, angles, holds, null, t, sc ? sc.row : null, !!sc && !!sc.second, sc ? sc.grip : undefined, swing, id, ARMS);
}

// The body part whose voxel lies nearest the blade (`nearest`).
function nearestPart(bones, blade) {
  const w = Cut.place(RIGID, bones), d = blade.tip.map((x, i) => x - blade.base[i]), dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  let best = Infinity, part = "?";
  for (let i = 0; i < RIGID.count; i++) {
    const q = [w[3 * i], w[3 * i + 1], w[3 * i + 2]];
    const k = Math.max(0, Math.min(1, ((q[0] - blade.base[0]) * d[0] + (q[1] - blade.base[1]) * d[1] + (q[2] - blade.base[2]) * d[2]) / dd));
    const e = Math.hypot(q[0] - blade.base[0] - d[0] * k, q[1] - blade.base[1] - d[1] * k, q[2] - blade.base[2] - d[2] * k);
    if (e < best) { best = e; part = rig.parts[rig.bones[RIGID.bone[i]].part].id; }
  }
  return part;
}
const mm = (p) => p.map((x) => Math.round(x * 10000) / 10);

// One scene: the attacker's first contact's entry; null when its active
// stage touches nothing. With `own`, the entry says instead how many plates
// the attacker itself holds (`ownPlates`) and whether its blade, from the
// start of its active stage to that contact, met one of them
// (`ownTouched`: Bout.weaponTouch against the attacker's own plates).
export function run(c, debug = false, own = false) {
  const byPlayer = c.by === "player";
  const croot = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const pz = Clone.HOME[2] - c.dist;
  // (`turn`: the foe turned this many radians from facing straight along +z)
  const proot = { pos: [c.side, 0, pz], yaw: Math.PI + (c.turn || 0), pitch: 0, roll: 0, lift: 0 };
  const holds = new Map([...holdsOf(PLAYER, c.player), ...holdsOf(CLONE, c.clone)]);
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fp.position = proot.pos.slice();
  fc.position = croot.pos.slice();
  const att = byPlayer ? fp : fc, def = byPlayer ? fc : fp;
  const aroot = byPlayer ? proot : croot;
  const aheld = Weapons.swingFor(ARMS, holds, att.id, c.swing.kind, c.swing.hand);
  if (!aheld || aheld.hand !== c.swing.hand) throw new Error(`${c.name}: no ${c.swing.kind} swing in the ${c.swing.hand} hand`);
  const s = Bout.begin(att, aheld, c.swing.kind, plainVariant(aheld, c.swing.kind), T0, CHARGING, { height: c.height, feet: 0 }, rig);
  if (!s) throw new Error(`${c.name}: no swing`);
  s.model = aheld.weapon;
  s.id = att.id;
  Attack.release(s, c.swing.charge > 0 ? T0 + s.windup + c.swing.charge * CHARGING.chargeMs : T0 + 1);
  // (`guard`: whether each body's guard is up, and the pitch it looks at)
  const pitch = (id) => (id === PLAYER ? c.guard.player : c.guard.clone);
  const up = (id) => pitch(id) !== undefined;
  const states = new Map([[PLAYER, { ...proot, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: pitch(PLAYER) || 0 }, travel: [0, 1], posture: null, hands: [true, true] }],
    [CLONE, { ...croot, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: pitch(CLONE) || 0 }, travel: [0, 1], posture: null, hands: [true, true] }]]);
  const body = { id: def.id, rigid: RIGID, placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const weapon = aheld.row, reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(s, weapon));
  const tracker = Bout.tracker();
  let prev = null, prevU = 0, ownTouched = false, ownPlates = 0;
  for (let t = T0 - LEAD_MS; t < T0 + 4000; t += FRAME_MS) {
    att.swing = t >= s.t0 && Attack.phase(s, t).stage !== "done" ? s : null;
    for (const [f, root] of [[fp, proot], [fc, croot]]) {
      const a = pose(f.id, states.get(f.id), holds, f.swing, up(f.id), t);
      f.root = { ...root, lift: a.lift || 0 };
      f.angles = a;
      f.bones = Rig.matrices(rig, f.root, a);
    }
    placeBody(body, def.bones);
    const items = Bout.wielded(ARMS, holds, def.id);
    const solids = Bout.solids(def, rig, def.bones, items);
    const travels = Bout.track(tracker, solids, t);
    if (t < s.t0) continue;
    const ph = Attack.phase(s, t);
    if (ph.stage === "done") return null;
    let u = -1, blade = null, w = null;
    if (ph.stage === "active") {
      blade = Attack.blade(rig, att.bones, weapon, aheld.hand);
      if (own) {
        const mine = Bout.solids(att, rig, att.bones, Bout.wielded(ARMS, holds, att.id)).filter((so) => so.plate);
        ownPlates = mine.length;
        if (Bout.weaponTouch(prev, blade, mine, weapon)) ownTouched = true;
      }
      const g0 = Bout.firstTouch(prev, blade, [body], reach, solids, weapon);
      if (g0 >= 0) {
        u = prev ? prevU + (ph.u - prevU) * g0 : ph.u;
        w = Bout.weaponTouch(prev, blade, solids, weapon);
        if (w && w.u !== g0) w = null;
      }
    } else if (ph.stage === "recover" && prev) {
      const end = Attack.path(rig, att.root, att.angles, weapon, s, 1, 1)[0];
      u = Bout.lastTouch(prev, prevU, end, [body], reach, solids, weapon);
      blade = end;
      if (u >= 0) {
        const ww = Bout.weaponTouch(prev, end, solids, weapon);
        w = ww && Math.abs(prevU + (1 - prevU) * ww.u - u) < 1e-12 ? ww : null;
      }
      if (u < 0) return null;
    } else if (ph.stage === "recover") return null;
    if (u >= 0) {
      const state = Bout.weaponState(def, t, holds, Bout.swingTravel(ARMS, holds, def, travels));
      const ds = states.get(def.id);
      const env = {
        rig, bodies: [body], target: (v) => (v.id === def.id ? Clone.target(ds, def.angles, def.root, def.id) : null),
        voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body, solids, state }, holds,
      };
      const out = Bout.strikeLine(att, env, t, weapon, u, ph.stage === "active" && !prev);
      if (!out) return null;
      if (own) return { ownPlates, ownTouched };
      if (debug) return { met: w ? items[w.solid].hand : "flesh", part: nearestPart(def.bones, blade), ms: Math.round(t - T0), u: Math.round(u * 1000) / 1000, line: out.line };
      return {
        by: c.by, line: out.line, ms: Math.round(t - T0), u: Math.round(u * 1000) / 1000,
        met: w ? `${items[w.solid].hand} ${Weapons.heldIn(holds, def.id, items[w.solid].hand, ARMS).weapon}` : "flesh",
        nearest: nearestPart(def.bones, blade),
        level: up(def.id) ? levelOf(states.get(def.id)) : null,
        plates: solids.map((so, i) => (so.plate ? { hand: items[i].hand, weapon: Weapons.heldIn(holds, def.id, items[i].hand, ARMS).weapon, corners: so.plate.corners.map(mm) } : null)).filter(Boolean),
      };
    }
    prev = blade;
    prevU = ph.u;
  }
  return null;
}

export function record() {
  const out = {};
  for (const c of SCENES) {
    const r = run(c);
    if (!r) throw new Error(`${c.name}: no contact`);
    out[c.name] = r;
  }
  return out;
}
// The file's text: one entry a line, so the server's tests read it by its
// key (test/shield-lines.test.mjs checks the committed file against it).
export function format(all) {
  const keys = Object.keys(all);
  return "{\n" + keys.map((k, i) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}${i < keys.length - 1 ? "," : ""}`).join("\n") + "\n}\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(format(record()));
