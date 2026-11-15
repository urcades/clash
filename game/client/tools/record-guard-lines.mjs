// Records the clone's strike lines into the player's held guard, as
// main.js builds them in play, for the server's calibration tests of the
// guard (game/src/strike.rs `owner_example_*` of stage 3B-2, Task 6):
//
//   node game/client/tools/record-guard-lines.mjs > game/client/test/fixtures/guard-lines.json
//   node game/client/tools/record-guard-lines.mjs --gloves > game/client/test/fixtures/guard-lines-gloves.json
//
// A new fixture: recorded once; never re-recorded or edited after the
// tests that read it are committed (a pin from here on).
//
// The scene (tools/guard-scene.mjs): both bodies standing still (the
// strike's speed is 0), the clone at Clone.HOME facing −z, the player in
// front of it facing it, at the clone's mind's stand-off for the weapon it
// swings (Mind.STAND_OFF, 0.85, of its reach, as Mind.decide places it),
// the player posed as main.js poses it (the carried pose, `Attack.guard`
// at full weight at the guard's level, the limits, the second hand). The
// clone's swing is begun as main.js's cloneSwing begins it (Bout.begin,
// the plain standing variant of its style, aimed at the height asked),
// let go at once (a click: uncharged) or after 510 ‰ of the charge time
// past its windup (what `L` gives), and posed every frame at 60 a second
// by Clone.finish. On each frame of its active stage, and on the last
// stretch after it, the contact test is main.js's cutFrame (Bout.firstTouch
// against the player's placed body and its held weapons, Bout.solids;
// Bout.lastTouch); the first contact's line is Bout.strikeLine's with the
// player as its foe (its body, its solids, its weapon carried: "C"). Each
// entry keeps the line, the guard's weapon and level, the blow, and
// whether the contact test met the guarding weapon first.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GUARDS, guardingPlayer, standOff, aimFor, LEVEL_OF } from "./guard-scene.mjs";
import { ARMS } from "./record-clash-lines.mjs";

const { Attack, Bout, Cut, Weapons, Clone, Motion, Rig } = window;
const fixture = (await import("node:fs")).readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8");
const { anatomy, voxel_mm: VOXEL_MM } = JSON.parse(fixture);
const rig = Rig.build(anatomy, VOXEL_MM);
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const HALF = 0.51; // of the charge time held past the windup: `L`'s 510 ‰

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
// (the mace's light beside the brief's three: the gloves' example, E4,
// asks what a mace light does on a glove)
export const BLOWS = { "sword-light": ["broadsword", "light"], "sword-heavy": ["broadsword", "heavy"], "mace-light": ["mace", "light"], "mace-heavy": ["mace", "heavy"] };
export const CHARGES = { 0: 0, 510: HALF };
export const AIMS = { head: "high", chest: "middle", legs: "low" }; // guard-scene's aimFor names
export const LEVELS = ["high", "middle", "low"];

const holdsOf = (body, weapon, hands) => {
  const h = new Map();
  for (const hand of hands) h.set(`${body}:${hand === "right" ? 1 : 0}`, { item: 9, weapon });
  return h;
};
const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });

// One entry: the clone's `blow` charged `charge` (thousandths) aimed at
// `aim` on the player guarding with `guard` at `level`: the line of the
// first contact and what it met first, or { line: null } when it touches
// nothing.
// (`at`: { dist, height } in place of the stand-off and the aim's height:
// the gloves' cases below.)
export function run(guard, level, blow, charge, aim, at = {}) {
  const [weapon, kind] = BLOWS[blow];
  const dist = at.dist || standOff(weapon);
  const p = guardingPlayer(GUARD_WEAPONS[guard], { level: LEVEL_OF[level], side: 0 }, dist);
  const holds = new Map([...holdsOf(CLONE, weapon, ["right"]), ...holdsOf(PLAYER, GUARD_WEAPONS[guard].weapon, GUARD_WEAPONS[guard].hands)]);
  const held = Weapons.swingFor(ARMS, holds, CLONE, kind), row = held.row;
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(row, held.grip), kind);
  const f = Bout.fighter(CLONE, PLAYER), fp = Bout.fighter(PLAYER, CLONE);
  const now = 1000, height = at.height || aimFor(AIMS[aim], p);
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
  const out = (t, u, angles, w, g) => {
    f.angles = angles;
    const sl = Bout.strikeLine(f, env, t, row, u, false);
    return { line: sl ? sl.line : null, u: Math.round(u * 1000) / 1000, weapon_first: !!w && (g < 0 || w <= g), dist: Math.round(dist * 1000) / 1000, height: Math.round(height * 1000) / 1000 };
  };
  const start = Attack.activeEnd(swing) - swing.active;
  let prev = null, prevU = 0;
  for (let t = start; t < start + 2000; t += FRAME_MS) {
    const ph = Attack.phase(swing, t), angles = pose(t);
    if (ph.stage === "windup" || ph.stage === "hold") continue;
    if (ph.stage !== "active") {
      // the last stretch, as cutFrame runs it once the active stage ends
      if (!prev) return { line: null };
      const end = Attack.path(rig, root, angles, row, swing, 1, 1)[0];
      const gb = Bout.lastTouch(prev, prevU, end, bodies, reach);
      const wt = Bout.weaponTouch(prev, end, p.solids, row), gw = wt ? prevU + (1 - prevU) * wt.u : -1;
      if (gb < 0 && gw < 0) return { line: null };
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
  return { line: null };
}

// Every entry, keyed `guard|level|blow|charge|aim`.
export function record() {
  const all = {};
  for (const guard of Object.keys(GUARD_WEAPONS)) for (const level of LEVELS) for (const blow of Object.keys(BLOWS))
    for (const charge of Object.keys(CHARGES)) for (const aim of Object.keys(AIMS)) all[`${guard}|${level}|${blow}|${charge}|${aim}`] = run(guard, level, blow, Number(charge), aim);
  return all;
}

// The gloves' cases (fixtures/guard-lines-gloves.json, `--gloves`): the
// recorded blows above never meet a glove first with a light (the slash
// comes down the left side past the forearm), so these are aimed where a
// light does meet a glove first in the browser's contact test (found by
// trying heights 1.0-1.8 m and the stand-off to 0.2 m further): the light,
// and the sword's heavy along the same aim. Keyed
// `gloves|level|blow|charge|height_mm@dist_mm`.
export const GLOVE_CASES = [
  ["low", "sword-light", 1650, 0], ["low", "sword-heavy", 1650, 0],
  ["low", "sword-light", 1500, 100], ["low", "sword-heavy", 1500, 100],
  ["low", "mace-light", 1800, 100], ["middle", "mace-light", 1800, 200],
];
export function recordGloves() {
  const all = {};
  for (const [level, blow, h, further] of GLOVE_CASES) {
    const dist = Math.round((standOff(BLOWS[blow][0]) + further / 1000) * 1000) / 1000;
    all[`gloves|${level}|${blow}|0|${h}@${Math.round(dist * 1000)}`] = run("gloves", level, blow, 0, "chest", { dist, height: h / 1000 });
  }
  return all;
}

// The file's text: one entry a line, so the server's tests read it by its
// key (test/guard-lines.test.mjs checks the committed files against it).
export function format(all) {
  const keys = Object.keys(all);
  return "{\n" + keys.map((k, i) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}${i < keys.length - 1 ? "," : ""}`).join("\n") + "\n}\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.stdout.write(format(process.argv.includes("--gloves") ? recordGloves() : record()));
}
