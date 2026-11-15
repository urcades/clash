// Records the clone's strike lines into the player's guard as it rises,
// as main.js builds them in play, for the server's calibration tests of
// the parry (game/src/strike.rs `owner_example_*` of stage 3B-3, Task 4):
//
//   node game/client/tools/record-parry-lines.mjs > game/client/test/fixtures/parry-lines.json
//
// A new fixture: recorded once; never re-recorded or edited after the
// tests that read it are committed (a pin from here on).
//
// The scene is record-guard-lines.mjs's (tools/guard-scene.mjs): both
// bodies standing still, the clone at Clone.HOME facing −z, the player in
// front of it facing it at the clone's mind's stand-off for the weapon it
// swings, posed as main.js poses it; the clone's swing begun as main.js's
// cloneSwing begins it, let go at once or after 510 ‰ of the charge time
// past its windup (`L`), posed every frame at 60 a second by Clone.finish,
// the contact test main.js's cutFrame, the line Bout.strikeLine's. The one
// difference: the player's guard is posed as it is RISE ms into its rise
// (Guard.weight at that time with guard.raise_ms 120: 2, 4, 6 and 8 frames
// of 60 a second), for the whole blow: a press RISE ms before the strike
// line goes. Each entry keeps the line, the guard's weapon and level, the
// rise in ms, the meeting's place along the swing (`u`), and whether the
// contact test met the guarding weapon first.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GUARDS, guardingPlayer, standOff, aimFor, LEVEL_OF } from "./guard-scene.mjs";
import { ARMS } from "./record-clash-lines.mjs";
import { load } from "../test/load.mjs";

load(["guard.js"]);
const { Attack, Bout, Cut, Weapons, Clone, Motion, Rig, Guard } = window;
const fixture = (await import("node:fs")).readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8");
const { anatomy, voxel_mm: VOXEL_MM } = JSON.parse(fixture);
const rig = Rig.build(anatomy, VOXEL_MM);
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const HALF = 0.51; // of the charge time held past the windup: `L`'s 510 ‰
const RAISE_MS = 120; // guard.raise_ms

// The guards: the name the tests read, the guard (guard-scene's GUARDS).
export const GUARD_WEAPONS = {
  sword: GUARDS.sword,
  "sword-2h": GUARDS["sword (two hands)"],
  dagger: GUARDS.dagger,
  spear: GUARDS.spear,
  gloves: GUARDS.gloves,
  mace: GUARDS.mace,
};
// The clone's blows: its weapon and attack.
export const BLOWS = { "sword-light": ["broadsword", "light"], "sword-heavy": ["broadsword", "heavy"], "mace-heavy": ["mace", "heavy"] };
export const CHARGES = { 0: 0, 510: HALF };
export const AIMS = { head: "high", chest: "middle" }; // guard-scene's aimFor names
export const LEVELS = ["middle", "high"];
export const RISES = [33, 67, 100, 133]; // ms into the rise: 2, 4, 6, 8 frames

// How far the guard has risen `ms` after its press (Guard.weight).
export function riseWeight(ms) {
  const g = Guard.create(PLAYER);
  g.up = true;
  g.u0 = 0;
  g.t0 = 0;
  return Guard.weight(g, ms, RAISE_MS);
}

const holdsOf = (body, weapon, hands) => {
  const h = new Map();
  for (const hand of hands) h.set(`${body}:${hand === "right" ? 1 : 0}`, { item: 9, weapon });
  return h;
};
const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });

// One entry: the clone's `blow` charged `charge` (thousandths) aimed at
// `aim` on the player guarding with `guard` at `level`, risen `rise` ms:
// the line of the first contact and what it met first, or { line: null }
// when it touches nothing. (record-guard-lines.mjs's run, the guard's
// weight added.)
export function run(guard, level, blow, charge, aim, rise) {
  const [weapon, kind] = BLOWS[blow];
  const dist = standOff(weapon);
  const p = guardingPlayer(GUARD_WEAPONS[guard], { level: LEVEL_OF[level], side: 0 }, dist, riseWeight(rise));
  const holds = new Map([...holdsOf(CLONE, weapon, ["right"]), ...holdsOf(PLAYER, GUARD_WEAPONS[guard].weapon, GUARD_WEAPONS[guard].hands)]);
  const held = Weapons.swingFor(ARMS, holds, CLONE, kind), row = held.row;
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(row, held.grip), kind);
  const f = Bout.fighter(CLONE, PLAYER), fp = Bout.fighter(PLAYER, CLONE);
  const now = 1000, height = aimFor(AIMS[aim], p);
  const swing = Bout.begin(f, held, kind, variant, now, CHARGING, { height, feet: 0 }, rig);
  swing.model = weapon;
  Attack.release(swing, CHARGES[charge] > 0 ? now + swing.windup + CHARGES[charge] * CHARGING.chargeMs : now + 1);
  f.swing = swing;
  f.root = root;
  f.position = root.pos.slice();
  const s = standingPose(root);
  const pose = (t) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, t, row, held.grip === 2, held.grip, swing);
  const reach = Cut.reach(row, VOXEL_MM, Attack.drivesIn(swing, row));
  const bodies = Bout.placed([p.body], f, () => undefined);
  const env = {
    rig, bodies, target: (v) => (v.id === PLAYER ? Clone.target(standingPose(p.root), p.angles, p.root, PLAYER) : null),
    voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body: p.body, solids: p.solids, state: Bout.weaponState(fp, now) },
  };
  const tag = { guard, level, rise_ms: rise };
  const out = (t, u, angles, w, g) => {
    f.angles = angles;
    const sl = Bout.strikeLine(f, env, t, row, u, false);
    return { line: sl ? sl.line : null, ...tag, u: Math.round(u * 1000) / 1000, weapon_first: !!w && (g < 0 || w <= g), dist: Math.round(dist * 1000) / 1000, height: Math.round(height * 1000) / 1000 };
  };
  const start = Attack.activeEnd(swing) - swing.active;
  let prev = null, prevU = 0;
  for (let t = start; t < start + 2000; t += FRAME_MS) {
    const ph = Attack.phase(swing, t), angles = pose(t);
    if (ph.stage === "windup" || ph.stage === "hold") continue;
    if (ph.stage !== "active") {
      // the last stretch, as cutFrame runs it once the active stage ends
      if (!prev) return { line: null, ...tag };
      const end = Attack.path(rig, root, angles, row, swing, 1, 1)[0];
      const gb = Bout.lastTouch(prev, prevU, end, bodies, reach);
      const wt = Bout.weaponTouch(prev, end, p.solids, row), gw = wt ? prevU + (1 - prevU) * wt.u : -1;
      if (gb < 0 && gw < 0) return { line: null, ...tag };
      const u = gw >= 0 && (gb < 0 || gw <= gb) ? gw : gb;
      return out(t, u, angles, gw >= 0 ? gw : null, gb);
    }
    const blade = Attack.blade(rig, Rig.matrices(rig, root, angles), row, swing.hand);
    const g0 = Bout.firstTouch(prev, blade, bodies, reach, p.solids, row);
    if (g0 >= 0) {
      const wt = Bout.weaponTouch(prev, blade, p.solids, row);
      const gb = Bout.firstTouch(prev, blade, bodies, reach);
      const at = (x) => (prev ? prevU + (ph.u - prevU) * x : ph.u);
      return out(t, at(g0), angles, wt ? at(wt.u) : null, gb >= 0 ? at(gb) : -1);
    }
    prev = blade;
    prevU = ph.u;
  }
  return { line: null, ...tag };
}

// Every entry, keyed `guard|level|blow|charge|aim|rise`.
export function record() {
  const all = {};
  for (const guard of Object.keys(GUARD_WEAPONS)) for (const level of LEVELS) for (const blow of Object.keys(BLOWS))
    for (const charge of Object.keys(CHARGES)) for (const aim of Object.keys(AIMS)) for (const rise of RISES)
      all[`${guard}|${level}|${blow}|${charge}|${aim}|${rise}`] = run(guard, level, blow, Number(charge), aim, rise);
  return all;
}

// The file's text: one entry a line, so the server's tests read it by its
// key (test/parry-lines.test.mjs checks the committed file against it).
export function format(all) {
  const keys = Object.keys(all);
  return "{\n" + keys.map((k, i) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}${i < keys.length - 1 ? "," : ""}`).join("\n") + "\n}\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.stdout.write(format(record()));
}
