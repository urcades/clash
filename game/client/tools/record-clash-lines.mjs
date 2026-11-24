// Records the player's strike lines into the clone's weapon, carried or
// swinging, as main.js builds them in play, for the server's calibration
// tests of weapons clash (game/src/strike.rs `owner_example_*`, stage 3B-1
// Task 5):
//
//   node game/client/tools/record-clash-lines.mjs > game/client/test/fixtures/clash-lines.json
//
// A new fixture: record it once; never re-record or edit it after the
// tests that read it are committed.
//
// The scene: both bodies standing still (the strike's speed is 0), the
// clone at Clone.HOME facing −z (yaw 0), the player `dist` m in front of
// it facing it (yaw π), with the real `arms` rows (game/src/arms.rs). The
// player's swing is begun as main.js's makeSwing begins it (Bout.begin with
// a level first-person aim and the plain standing variant), let go after
// `charge` × the charge time past its windup (a click when 0); the clone's
// as main.js's cloneSwing begins it (Bout.begin aimed at the player's
// chest), begun `clone.at` ms after the player's, let go likewise, or none
// (it carries its weapon). Both are posed every frame at 60 fps (the player
// by Attack.apply, the clone by Clone.finish, as the frame poses them); on
// each frame of the player's active stage the contact test is main.js's
// cutFrame (Bout.firstTouch against the clone's placed body and its held
// weapons, Bout.solids), and the first contact's line is Bout.strikeLine's
// with the clone as its foe (its body, its solids, Bout.weaponState: the
// tail). Each case records that line and what it was made from.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../test/load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "overhead.js", "voxels.js", "net.js", "cut.js", "weapons.js", "pieces.js", "hands.js", "clone.js", "mortal.js", "bout.js"]);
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

// The `arms` frame as game/src/arms.rs seeds it (the rows the server
// places weapons and sums clashes with; from stage 3D-2 each row's parts
// and the item materials, never a weight).
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...flags,
});
// A part (stage 3D-2, plan call 2): weight only, never a solid; from..to mm
// along the weapon from its base (negative behind it), its cross-section
// width × thickness, its material (a row of `materials`). No weight is
// typed: Weapons.weight works it out, as the server does.
const part = (name, from_mm, to_mm, width_mm, thickness_mm, material) => ({ name, from_mm, to_mm, width_mm, thickness_mm, material });
const row = (grip_mm, length_mm, hands, speed_pm, zones, parts = []) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, speed_pm, zones, parts,
});
// The item materials (plan call 1): density kg/m³, then the tissues' units.
// A plate (stage 3D-3): a shield's convex outline ([across, along] mm,
// counter-clockwise), its half thickness, its face's material, the row's
// parry window and where the palm holds it ([across, along]; the round and
// the kite 110 mm across from the middle, the buckler at it, stage 3D-3b).
const plate = (r, outline, half_thickness_mm, face, parry_ms, hold = [-110, 0]) => ({ ...r, parry_ms, plate: { outline, half_thickness_mm, hold, face } });
const material = (density, shear_y, shear_f, impact_y, impact_f, absorb_pm) => ({ density, shear_y, shear_f, impact_y, impact_f, absorb_pm });
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
export const ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, 1000, [zone(0, 900, "edged", 2, 45)],
      [part("pommel", -150, -120, 28, 28, "steel"), part("grip", -120, -10, 30, 24, "wood"), part("guard", -10, 0, 160, 10, "steel"), part("blade", 0, 900, 38, 3, "steel")]),
    dagger: row(100, 280, 1, 200, [zone(0, 280, "edged", 2, 25, { pointed: true, pierce_pm: 590 })],
      [part("pommel", -118, -100, 22, 22, "steel"), part("grip", -100, -8, 26, 20, "wood"), part("guard", -8, 0, 70, 8, "steel"), part("blade", 0, 280, 26, 3, "steel")]),
    spear: row(800, 1600, 2, 250, [zone(0, 1300, "blunt", 15, 2000), zone(1300, 1600, "piercing", 6, 1900, { pointed: true })],
      [part("shaft", -800, 1300, 28, 28, "wood"), part("head", 1300, 1600, 32, 5, "steel")]),
    "spear-1h": row(1200, 1200, 1, 250, [zone(0, 900, "blunt", 15, 2000), zone(900, 1200, "piercing", 6, 1900, { pointed: true })],
      [part("shaft", -1200, 900, 28, 28, "wood"), part("head", 900, 1200, 32, 5, "steel")]),
    mace: row(120, 700, 1, 250, [zone(0, 520, "blunt", 12, 1900), zone(520, 700, "blunt", 45, 1700)],
      [part("haft", -160, 520, 26, 26, "wood"), part("head", 520, 700, 29, 29, "iron")]),
    "morning-star": row(120, 850, 1, 250, [zone(0, 660, "blunt", 12, 1900), zone(660, 850, "blunt", 50, 1850, { spikes: 3 })],
      [part("haft", -160, 660, 26, 26, "wood"), part("head", 660, 850, 29, 29, "iron")]),
    gloves: row(0, 110, 2, 150, [zone(0, 110, "blunt", 42, 300, { soft: true })],
      [part("shell", -80, 110, 100, 8, "leather"), part("padding", 0, 110, 90, 60, "padding")]), // one glove
    fist: row(0, 90, 1, 150, [zone(0, 90, "blunt", 38, 300, { soft: true })]),
    // the shields (stage 3D-3): a small round wooden board, a 16-sided
    // figure inside a 300 mm circle; a tall kite, point down, a wooden board
    // with an iron face over it; (stage 3D-3b) the buckler, a 16-sided
    // figure inside a 160 mm circle held at its middle, which parries (the
    // round shield's window gone)
    "round-shield": plate(row(0, 600, 1, 150, [zone(0, 600, "blunt", 7, 1900)], [part("board", 0, 600, 459, 15, "wood")]),
      [[300, 0], [277, 114], [212, 212], [114, 277], [0, 300], [-114, 277], [-212, 212], [-277, 114], [-300, 0], [-277, -114], [-212, -212], [-114, -277], [0, -300], [114, -277], [212, -212], [277, -114]], 7, "wood", 0),
    "kite-shield": plate(row(0, 1100, 1, 100, [zone(0, 1100, "blunt", 5, 1900)], [part("board", 0, 1100, 402, 10, "wood"), part("face", 0, 1100, 295, 1, "iron")]),
      [[0, -700], [220, -250], [300, 150], [240, 400], [-240, 400], [-300, 150], [-220, -250]], 5, "iron", 0),
    buckler: plate(row(0, 320, 1, 150, [zone(0, 320, "blunt", 2, 1900)], [part("board", 0, 320, 243, 5, "wood")]),
      [[160, 0], [147, 61], [113, 113], [61, 147], [0, 160], [-61, 147], [-113, 113], [-147, 61], [-160, 0], [-147, -61], [-113, -113], [-61, -147], [0, -160], [61, -147], [113, -113], [147, -61]], 2, "wood", 400, [0, 0]),
  },
  attacks: {
    "broadsword/light": attack(88, 180, 160, 260), "broadsword/heavy": attack(500, 420, 200, 480),
    "dagger/light": attack(80, 120, 110, 180), "dagger/heavy": attack(220, 280, 140, 320),
    "spear/light": attack(80, 220, 180, 300), "spear/heavy": attack(90, 460, 220, 520),
    "mace/light": attack(140, 260, 180, 340), "mace/heavy": attack(785, 520, 220, 600),
    "morning-star/light": attack(160, 300, 190, 380), "morning-star/heavy": attack(780, 580, 230, 660),
    "gloves/light": attack(100, 100, 120, 160), "gloves/heavy": attack(230, 220, 140, 260),
    "fist/light": attack(60, 100, 120, 160), "fist/heavy": attack(120, 220, 140, 260),
    "broadsword/light-2h": attack(117, 150, 133, 433), "broadsword/heavy-2h": attack(667, 350, 167, 800),
    "mace/light-2h": attack(187, 217, 150, 567), "mace/heavy-2h": attack(1047, 433, 183, 1000),
    "morning-star/light-2h": attack(213, 250, 158, 633), "morning-star/heavy-2h": attack(1040, 483, 192, 1100),
    "spear/light-1h": attack(60, 183, 150, 240), "spear/heavy-1h": attack(68, 383, 183, 416),
    "round-shield/light": attack(110, 160, 140, 300), "round-shield/heavy": attack(200, 300, 160, 420),
    "kite-shield/light": attack(150, 220, 160, 380), "kite-shield/heavy": attack(240, 380, 180, 520),
    "buckler/light": attack(90, 130, 120, 240), "buckler/heavy": attack(160, 240, 140, 340),
  },
  materials: {
    steel: material(7850, 400, 600, 300, 500, 50),
    iron: material(7700, 320, 480, 240, 420, 60),
    wood: material(700, 60, 95, 30, 85, 300), // (impact 30: items as matter, slice 2a, as the server's)
    leather: material(900, 30, 55, 25, 75, 400),
    padding: material(250, 12, 28, 30, 95, 700),
  },
};

// The cases. `player`/`clone`: weapon, the hands holding it, and (a swing)
// its kind and charge (0..1, of the charge time held past the windup); the
// clone's `at`: its swing begun this many ms after the player's (no kind:
// it carries its weapon). `dist`: metres between them.
export const CASES = [
  // a fully charged spear thrust into the clone's mace swinging its heavy
  { name: "spear-charged-into-mace-heavy", dist: 1.8, player: { weapon: "spear", hands: ["right", "left"], kind: "light", charge: 1 }, clone: { weapon: "mace", hands: ["right"], kind: "heavy", charge: 0, at: 500 } },
  // a dagger's light (a stab) into the clone's mace swinging its heavy
  { name: "dagger-into-mace-heavy", dist: 1.25, player: { weapon: "dagger", hands: ["right"], kind: "light", charge: 0 }, clone: { weapon: "mace", hands: ["right"], kind: "heavy", charge: 0, at: -500 } },
  // a sword's light into the clone's carried sword
  { name: "sword-light-into-carried-sword", dist: 1.6, player: { weapon: "broadsword", hands: ["right"], kind: "light", charge: 0 }, clone: { weapon: "broadsword", hands: ["right"] } },
  // two equal sword lights meeting
  { name: "sword-light-into-sword-light", dist: 1.9, player: { weapon: "broadsword", hands: ["right"], kind: "light", charge: 0 }, clone: { weapon: "broadsword", hands: ["right"], kind: "light", charge: 0, at: 40 } },
];

function fixtureClone() {
  const bytes = fs.readFileSync(path.join(client, "test/fixtures/clone.bin"));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}
const CLONE_RIGID = Cut.rigid(fixtureClone(), skin, VOXEL_MM / 1000);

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

// A holds map: body `id` holds `weapon` in `hands`.
function holdsOf(id, weapon, hands, item) {
  const holds = new Map();
  for (const hand of hands) holds.set(`${id}:${hand === "right" ? 1 : 0}`, { item, weapon });
  return holds;
}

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
  return { s, held };
}

// One case: the line the player's first contact sends, and its record;
// null when the active stage touches nothing.
export function run(c) {
  const z = Clone.HOME[2] - c.dist;
  const proot = { pos: [0, 0, z], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const croot = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const pholds = holdsOf(PLAYER, c.player.weapon, c.player.hands, 7);
  const choldsMap = holdsOf(CLONE, c.clone.weapon, c.clone.hands, 8);
  const holds = new Map([...pholds, ...choldsMap]);
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fp.position = proot.pos.slice();
  const p = swingOf(fp, holds, PLAYER, c.player, T0, { over: false, pitch: 0, hover: null, feet: 0 });
  fp.swing = p.s;
  // the player's chest (as main.js's playerAim: its waist joint to its neck's)
  const pangles0 = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), null, T0, p.held.row, p.held.hand, p.held.grip));
  const pb = Rig.matrices(rig, proot, pangles0);
  const ti = rig.parts.findIndex((q) => q.id === "torso"), ni = rig.parts.findIndex((q) => q.id === "neck");
  const chest = (pb[16 * ti + 13] + pb[16 * ni + 13]) / 2;
  const cheld = Weapons.swingFor(ARMS, holds, CLONE, c.clone.kind || "light");
  let cs = null;
  if (c.clone.kind) {
    cs = swingOf(fc, holds, CLONE, c.clone, T0 + c.clone.at, { height: chest, feet: 0 }).s;
    fc.swing = cs;
  }
  const cbody = { id: CLONE, rigid: CLONE_RIGID, placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const cstate = { ...croot, ...standing(), t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], posture: null, hands: [true, true] };
  const weapon = p.held.row, reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(p.s, weapon));
  let prev = null, prevU = 0;
  for (let t = T0; t < T0 + 4000; t += FRAME_MS) {
    // the clone as the frame poses it
    const sc = cs && Attack.phase(cs, t).stage !== "done" ? cs : null;
    const ca = Clone.finish(rig, cstate, Motion.angles(rig, cstate, Rig.zero(rig)), holds, null, t, cheld.row, cheld.grip >= 2, cheld.grip, sc);
    const cbones = Rig.matrices(rig, { ...croot, lift: ca.lift || 0 }, ca);
    placeBody(cbody, cbones);
    fc.swing = sc;
    const solids = Bout.solids(fc, rig, cbones, Bout.wielded(ARMS, holds, CLONE));
    // the player as the frame poses it
    const ph = Attack.phase(p.s, t);
    if (ph.stage === "recover" || ph.stage === "done") return null;
    const pa = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), p.s, t, weapon, p.held.hand, p.held.grip));
    if (ph.stage !== "active") continue;
    fp.root = proot;
    fp.angles = pa;
    const blade = Attack.blade(rig, Rig.matrices(rig, proot, pa), weapon, p.held.hand);
    const g0 = Bout.firstTouch(prev, blade, [cbody], reach, solids, weapon);
    if (g0 >= 0) {
      const u = prev ? prevU + (ph.u - prevU) * g0 : ph.u;
      const state = Bout.weaponState(fc, t);
      const env = {
        rig, bodies: [cbody], target: (v) => (v.id === CLONE ? Clone.target(cstate, ca, { ...croot, lift: ca.lift || 0 }) : null),
        voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body: cbody, solids, state },
      };
      const out = Bout.strikeLine(fp, env, t, weapon, u, !prev);
      if (!out) return null;
      const w = Bout.weaponTouch(prev, blade, solids, weapon);
      return {
        line: out.line, u: Math.round(u * 1000) / 1000, ms: Math.round(t - T0),
        weapon_first: !!w && (g0 === w.u), clone: state === "C" ? "C" : `S ${state.attack} ${state.chargePm}`,
        clone_stage: cs ? Attack.phase(cs, t).stage : "carried",
      };
    }
    prev = blade;
    prevU = ph.u;
  }
  return null;
}

// The clone's own line for the same meeting (Task 5 fix round 1): in a
// case's scene, the first contact of the clone's swing, its line built as
// main.js builds the clone's (Bout.strikeLine for the clone's fighter, the
// player as its foe: its body, its held weapons, its swing's state as the
// tail). Recorded by `--clone` into fixtures/clash-lines-clone.json:
//
//   node game/client/tools/record-clash-lines.mjs --clone > game/client/test/fixtures/clash-lines-clone.json
//
// (the player's body is placed with the clone's voxels: both bodies spawn
// the same.)
export const CLONE_CASES = ["spear-charged-into-mace-heavy"];
export function runClone(c) {
  const z = Clone.HOME[2] - c.dist;
  const proot = { pos: [0, 0, z], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const croot = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const holds = new Map([...holdsOf(PLAYER, c.player.weapon, c.player.hands, 7), ...holdsOf(CLONE, c.clone.weapon, c.clone.hands, 8)]);
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  const p = swingOf(fp, holds, PLAYER, c.player, T0, { over: false, pitch: 0, hover: null, feet: 0 });
  fp.swing = p.s;
  const pangles0 = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), null, T0, p.held.row, p.held.hand, p.held.grip));
  const pb = Rig.matrices(rig, proot, pangles0);
  const ti = rig.parts.findIndex((q) => q.id === "torso"), ni = rig.parts.findIndex((q) => q.id === "neck");
  const chest = (pb[16 * ti + 13] + pb[16 * ni + 13]) / 2;
  const cheld = Weapons.swingFor(ARMS, holds, CLONE, c.clone.kind);
  const cs = swingOf(fc, holds, CLONE, c.clone, T0 + c.clone.at, { height: chest, feet: 0 }).s;
  fc.swing = cs; fc.position = croot.pos.slice();
  const pbody = { id: PLAYER, rigid: CLONE_RIGID, placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const cstate = { ...croot, ...standing(), t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], posture: null, hands: [true, true] };
  const weapon = cheld.row, reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(cs, weapon));
  let prev = null, prevU = 0;
  for (let t = T0; t < T0 + 4000; t += FRAME_MS) {
    const pa = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), Attack.phase(p.s, t).stage === "done" ? null : p.s, t, p.held.row, p.held.hand, p.held.grip));
    const pbones = Rig.matrices(rig, proot, pa);
    placeBody(pbody, pbones);
    const solids = Bout.solids(fp, rig, pbones, Bout.wielded(ARMS, holds, PLAYER));
    const ph = Attack.phase(cs, t);
    if (ph.stage === "recover" || ph.stage === "done") return null;
    const ca = Clone.finish(rig, cstate, Motion.angles(rig, cstate, Rig.zero(rig)), holds, null, t, cheld.row, cheld.grip >= 2, cheld.grip, cs);
    if (ph.stage !== "active") continue;
    const cr = { ...croot, lift: ca.lift || 0 };
    fc.root = cr; fc.angles = ca;
    const blade = Attack.blade(rig, Rig.matrices(rig, cr, ca), weapon, cheld.hand);
    const g0 = Bout.firstTouch(prev, blade, [pbody], reach, solids, weapon);
    if (g0 >= 0) {
      const u = prev ? prevU + (ph.u - prevU) * g0 : ph.u;
      const state = Bout.weaponState(fp, t);
      const env = { rig, bodies: [pbody], target: (v) => (v.id === PLAYER ? Clone.target(cstate, pa, proot, PLAYER) : null), voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body: pbody, solids, state } };
      const out = Bout.strikeLine(fc, env, t, weapon, u, !prev);
      return out && { line: out.line, ms: Math.round(t - T0), weapon_first: !!Bout.weaponTouch(prev, blade, solids, weapon), player: state === "C" ? "C" : `S ${state.attack} ${state.chargePm}` };
    }
    prev = blade; prevU = ph.u;
  }
  return null;
}

export function recordClone() {
  const out = {};
  for (const name of CLONE_CASES) {
    const r = runClone(CASES.find((c) => c.name === name));
    if (!r) throw new Error(`${name}: no contact of the clone's`);
    out[name] = r;
  }
  return out;
}

export function record() {
  const out = {};
  for (const c of CASES) {
    const r = run(c);
    if (!r) throw new Error(`${c.name}: no contact`);
    out[c.name] = r;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(JSON.stringify(process.argv.includes("--clone") ? recordClone() : record(), null, 1) + "\n");
