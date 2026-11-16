// Records strike lines that meet a weapon, with the struck weapon's travel
// (stage 3D-2, Task 6, planning call 7), as main.js builds them in play,
// for the server's calibration of the clash by weight (Task 7):
//
//   node game/client/tools/record-weight-lines.mjs > game/client/test/fixtures/weight-lines.json
//
// A new fixture: recorded once; never re-recorded or edited after the tests
// that read it are committed (a pin from then on).
//
// Modelled on record-clash-lines.mjs: both bodies standing still (the
// strike's speed is 0), at full wind (no `b` tail), the clone at Clone.HOME
// facing −z (yaw 0), the player `dist` m in front of it facing it (yaw π),
// with the real `arms` rows (record-clash-lines.mjs's ARMS: parts, never a
// weight). Each swing is begun as main.js begins it (Bout.begin with the
// plain standing variant of its style; the player aimed level, the clone at
// the player's chest), let go after `charge` × the charge time past its
// windup (a click when 0). Both are posed every frame at 60 a second by the
// game's own code (the player by Attack.apply, the clone by Clone.finish).
// Every frame the struck body's held solids (Bout.solids) are followed by
// Bout.track, as main.js's trackHeld follows them, so its weapon's travel
// is its pose a frame apart. On each frame of the attacker's active stage
// the contact test is main.js's cutFrame (Bout.firstTouch against the
// struck body and its held weapons; the last stretch, Bout.lastTouch), and
// the first contact's line is Bout.strikeLine's with the struck body as
// its foe (its body, its solids, Bout.weaponState with the holds and its
// swinging item's travel, Bout.swingTravel: the `V` entry in its active
// stage, `S` in its windup or hold, nothing while carried) and the holds.
//
// The scenes (the clone's weapon is given by the scene, as the 3B
// recorders give it: no key gives the clone a mace). `by` says whose line
// it is: the player's into the clone, or the clone's own line for the same
// meeting into the player (the player's body placed with the clone's
// voxels: both bodies spawn the same).
//
// Each entry keeps the line, whose it is (`by`), when (`ms` after the
// player's swing began; `u` of the active stage), the struck weapon's stage
// (`struck_stage`: "windup", "hold", "active", "recover" or "carried") and
// its state as the tail says it (`struck`), and which the browser's contact
// test met first (`met`: "<hand> <weapon>" of the struck body's items, or
// "body").
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { ARMS } from "./record-clash-lines.mjs";

const { Rig, Motion, Attack, Voxels, Net, Cut, Weapons, Clone, Bout } = globalThis;

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const poses = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const skin = Rig.skin(rig, poses.voxel_mm);
const VOXEL_MM = poses.voxel_mm;
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const T0 = 1000; // ms: when the player's swing is begun
const HALF = 0.51; // of the charge time held past the windup: `L`'s 510 ‰
const LEAD_MS = 200; // both posed this long before the first swing begins

const SWORD = { weapon: "broadsword", hands: ["right"] };
const MACE = { weapon: "mace", hands: ["right"] };
const DAGGER = { weapon: "dagger", hands: ["right"] };
const SPEAR = { weapon: "spear", hands: ["right", "left"] };
// The scenes: `player` and `clone` each a weapon, the hands holding it,
// and (a swing) its kind, its charge (0..1 of the charge time held past the
// windup) and, the clone's, `at`: begun this many ms after the player's.
// No kind: it carries its weapon. `by`: whose line is recorded. Each `at`
// was found by trying offsets 20 ms apart until the contact test met the
// struck weapon first in the stage the scene's name says (the 3B scenes'
// `at` where they already did).
export const SCENES = [
  // the player's fully charged spear thrust into the clone's mace heavy,
  // the mace uncharged and half charged; and the clone's line for each
  { name: "spear-charged-into-mace-heavy-0", by: "player", dist: 1.8, player: { ...SPEAR, kind: "light", charge: 1 }, clone: { ...MACE, kind: "heavy", charge: 0, at: 500 } },
  { name: "spear-charged-into-mace-heavy-510", by: "player", dist: 1.8, player: { ...SPEAR, kind: "light", charge: 1 }, clone: { ...MACE, kind: "heavy", charge: HALF, at: 40 } },
  { name: "clone|spear-charged-into-mace-heavy-0", by: "clone", dist: 1.8, player: { ...SPEAR, kind: "light", charge: 1 }, clone: { ...MACE, kind: "heavy", charge: 0, at: 500 } },
  { name: "clone|spear-charged-into-mace-heavy-510", by: "clone", dist: 1.8, player: { ...SPEAR, kind: "light", charge: 1 }, clone: { ...MACE, kind: "heavy", charge: HALF, at: 40 } },
  // the player's dagger light and heavy into the same mace heavy
  { name: "dagger-light-into-mace-heavy-0", by: "player", dist: 1.25, player: { ...DAGGER, kind: "light", charge: 0 }, clone: { ...MACE, kind: "heavy", charge: 0, at: -500 } },
  { name: "dagger-light-into-mace-heavy-510", by: "player", dist: 1.25, player: { ...DAGGER, kind: "light", charge: 0 }, clone: { ...MACE, kind: "heavy", charge: HALF, at: -960 } },
  { name: "dagger-heavy-into-mace-heavy-0", by: "player", dist: 1.25, player: { ...DAGGER, kind: "heavy", charge: 0 }, clone: { ...MACE, kind: "heavy", charge: 0, at: -340 } },
  { name: "dagger-heavy-into-mace-heavy-510", by: "player", dist: 1.25, player: { ...DAGGER, kind: "heavy", charge: 0 }, clone: { ...MACE, kind: "heavy", charge: HALF, at: -780 } },
  // the player's sword light into the clone's dagger and spear, each in
  // its windup (an `S` entry) and in its active stage
  { name: "sword-light-into-dagger-windup", by: "player", dist: 1.6, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...DAGGER, kind: "light", charge: 0, at: 260 } },
  { name: "sword-light-into-dagger-active", by: "player", dist: 1.6, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...DAGGER, kind: "light", charge: 0, at: 60 } },
  { name: "sword-light-into-spear-windup", by: "player", dist: 1.6, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...SPEAR, kind: "light", charge: 0, at: 150 } },
  { name: "sword-light-into-spear-active", by: "player", dist: 1.6, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...SPEAR, kind: "light", charge: 0, at: -40 } },
  // two equal sword lights; and the clone's line for that meeting
  { name: "sword-light-into-sword-light", by: "player", dist: 1.9, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...SWORD, kind: "light", charge: 0, at: 40 } },
  { name: "clone|sword-light-into-sword-light", by: "clone", dist: 1.9, player: { ...SWORD, kind: "light", charge: 0 }, clone: { ...SWORD, kind: "light", charge: 0, at: 40 } },
  // the player's sword light and heavy through the clone's carried sword,
  // and the same two cuts by the player's mace
  { name: "sword-light-through-carried-sword", by: "player", dist: 1.6, player: { ...SWORD, kind: "light", charge: 0 }, clone: SWORD },
  { name: "sword-heavy-through-carried-sword", by: "player", dist: 1.6, player: { ...SWORD, kind: "heavy", charge: 0 }, clone: SWORD },
  { name: "mace-light-through-carried-sword", by: "player", dist: 1.4, player: { ...MACE, kind: "light", charge: 0 }, clone: SWORD },
  { name: "mace-heavy-through-carried-sword", by: "player", dist: 1.4, player: { ...MACE, kind: "heavy", charge: 0 }, clone: SWORD },
  // the clone's sword light into the player's sword heavy in its active
  // stage (a heavy struck while it travels)
  { name: "clone|sword-light-into-active-sword-heavy", by: "clone", dist: 1.9, player: { ...SWORD, kind: "heavy", charge: 0 }, clone: { ...SWORD, kind: "light", charge: 0, at: 260 } },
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

// Body `id` holds `weapon` in `hands` (item `item`).
const holdsOf = (id, weapon, hands, item) => hands.map((hand) => [`${id}:${hand === "right" ? 1 : 0}`, { item, weapon }]);
const standing = () => ({ speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const plainVariant = (held, kind) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind);

// A swing as Bout.begin begins it for fighter `f` at `t0`, aimed by `aim`,
// let go after `charge` of the charge time past its windup.
function swingOf(f, holds, id, spec, t0, aim) {
  const held = Weapons.swingFor(ARMS, holds, id, spec.kind);
  const s = Bout.begin(f, held, spec.kind, plainVariant(held, spec.kind), t0, CHARGING, aim, rig);
  if (!s) throw new Error(`${id}: no ${spec.kind} swing`);
  s.model = held.weapon;
  s.id = id;
  Attack.release(s, spec.charge > 0 ? t0 + s.windup + spec.charge * CHARGING.chargeMs : t0 + 1);
  return s;
}
// A swing's stage at `t`, "carried" before it begins or with none.
const stageOf = (s, t) => (s && t >= s.t0 ? Attack.phase(s, t).stage : "carried");
const running = (s, t) => (s && t >= s.t0 && Attack.phase(s, t).stage !== "done" ? s : null);
const stateWord = (st) => (st === "C" ? "C" : st.travel ? `V ${st.hand} ${st.attack} ${st.chargePm}` : st.hand ? `H ${st.hand} ${st.attack} ${st.chargePm}` : `S ${st.attack} ${st.chargePm}`);

// One scene: the attacker's first contact's line and its record; null when
// its active stage touches nothing.
export function run(c) {
  const z = Clone.HOME[2] - c.dist;
  const proot = { pos: [0, 0, z], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const croot = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const holds = new Map([...holdsOf(PLAYER, c.player.weapon, c.player.hands, 7), ...holdsOf(CLONE, c.clone.weapon, c.clone.hands, 8)]);
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fp.position = proot.pos.slice();
  fc.position = croot.pos.slice();
  const pheld = Weapons.swingFor(ARMS, holds, PLAYER, c.player.kind || "light");
  const cheld = Weapons.swingFor(ARMS, holds, CLONE, c.clone.kind || "light");
  // the player's chest (as main.js's playerAim: its waist joint to its neck's)
  const pb0 = Rig.matrices(rig, proot, Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), null, T0, pheld.row, pheld.hand, pheld.grip)));
  const ti = rig.parts.findIndex((q) => q.id === "torso"), ni = rig.parts.findIndex((q) => q.id === "neck");
  const chest = (pb0[16 * ti + 13] + pb0[16 * ni + 13]) / 2;
  const ps = c.player.kind ? swingOf(fp, holds, PLAYER, c.player, T0, { over: false, pitch: 0, hover: null, feet: 0 }) : null;
  const cs = c.clone.kind ? swingOf(fc, holds, CLONE, c.clone, T0 + c.clone.at, { height: chest, feet: 0 }) : null;
  const cstate = { ...croot, ...standing(), t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], posture: null, hands: [true, true] };
  const byPlayer = c.by === "player";
  const att = byPlayer ? fp : fc, def = byPlayer ? fc : fp, as = byPlayer ? ps : cs, ds = byPlayer ? cs : ps;
  const aheld = byPlayer ? pheld : cheld;
  if (!as) throw new Error(`${c.name}: the attacker does not swing`);
  const body = { id: def.id, rigid: RIGID, placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const weapon = aheld.row, reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(as, weapon));
  const tracker = Bout.tracker();
  let prev = null, prevU = 0;
  for (let t = Math.min(T0, cs ? cs.t0 : T0) - LEAD_MS; t < T0 + 4000; t += FRAME_MS) {
    // both bodies as the frame poses them
    fp.swing = running(ps, t);
    fc.swing = running(cs, t);
    const pa = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), fp.swing, t, pheld.row, pheld.hand, pheld.grip));
    const pbones = Rig.matrices(rig, proot, pa);
    const ca = Clone.finish(rig, cstate, Motion.angles(rig, cstate, Rig.zero(rig)), holds, null, t, cheld.row, cheld.grip >= 2, cheld.grip, fc.swing);
    const cr = { ...croot, lift: ca.lift || 0 }, cbones = Rig.matrices(rig, cr, ca);
    fp.root = proot; fp.angles = pa; fp.bones = pbones;
    fc.root = cr; fc.angles = ca; fc.bones = cbones;
    // the struck body placed, its held solids followed (main.js's trackHeld)
    placeBody(body, def.bones);
    const solids = Bout.solids(def, rig, def.bones, Bout.wielded(ARMS, holds, def.id));
    const travels = Bout.track(tracker, solids, t);
    if (t < as.t0) continue;
    const ph = Attack.phase(as, t);
    if (ph.stage === "done") return null;
    let u = -1, blade = null, w = null;
    if (ph.stage === "active") {
      blade = Attack.blade(rig, att.bones, weapon, aheld.hand);
      const g0 = Bout.firstTouch(prev, blade, [body], reach, solids, weapon);
      if (g0 >= 0) {
        u = prev ? prevU + (ph.u - prevU) * g0 : ph.u;
        w = Bout.weaponTouch(prev, blade, solids, weapon);
        if (w && w.u !== g0) w = null;
      }
    } else if (ph.stage === "recover" && prev) {
      const end = Attack.path(rig, att.root, att.angles, weapon, as, 1, 1)[0];
      u = Bout.lastTouch(prev, prevU, end, [body], reach, solids, weapon);
      if (u >= 0) {
        const ww = Bout.weaponTouch(prev, end, solids, weapon);
        w = ww && Math.abs(prevU + (1 - prevU) * ww.u - u) < 1e-12 ? ww : null;
      }
      if (u < 0) return null;
    } else if (ph.stage === "recover") return null;
    if (u >= 0) {
      const state = Bout.weaponState(def, t, holds, Bout.swingTravel(ARMS, holds, def, travels));
      const target = byPlayer ? () => Clone.target(cstate, ca, cr) : () => Clone.target(cstate, pa, proot, PLAYER);
      const env = {
        rig, bodies: [body], target: (v) => (v.id === def.id ? target() : null),
        voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body, solids, state }, holds,
      };
      const out = Bout.strikeLine(att, env, t, weapon, u, ph.stage === "active" && !prev);
      if (!out) return null;
      const items = Bout.wielded(ARMS, holds, def.id);
      return {
        by: c.by, line: out.line, ms: Math.round(t - T0), u: Math.round(u * 1000) / 1000,
        struck_stage: stageOf(ds, t), struck: stateWord(state),
        met: w ? `${items[w.solid].hand} ${(def.id === PLAYER ? c.player : c.clone).weapon}` : "body",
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
export const format = (all) => JSON.stringify(all, null, 1) + "\n";

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(format(record()));
