// What each raised guard really covers (fix-ups 3, call 4): for each guard
// family the player may raise (Attack.guardFamily's, the one-handed blade's
// left-hand keys, each shield's row), at each of the look's levels
// Blade.COVER_LEVELS, and each class of the clone's blow (Blade.blowClass:
// "cut" the diagonal slash from high on the left, "sweep" and "backhand"
// the level cuts from either side, "thrust" the straight ones), the aim
// heights (m above the player's feet) at which the blow meets the guarding
// item before flesh: tools/guard-scene.mjs's `blowOn` (the browser's own
// contact code, frame by frame, as the server's guard examples are
// judged), the clone's broadsword thrown light at its stand-off, the
// player standing and facing it, aimed at its middle line. A height counts
// as covered when at least half of the frame phases meet the item first.
// Prints Blade.COVER as the source has it:
//
//   node game/client/tools/guard-cover.mjs
//
// test/guard-cover.test.mjs measures some rows again against Blade.COVER.
import { GUARDS, standOff, blowOn, guardingPlayer } from "./guard-scene.mjs";

// the look's levels measured (Blade.COVER_LEVELS)
export const LEVELS = [-1, -0.5, 0, 0.5, 1];

// the guards measured: Blade.COVER's names → guard-scene's guards
export const FAMILIES = {
  blade: GUARDS.sword,
  "blade|left": GUARDS["sword (left hand)"],
  blade2: GUARDS["sword (two hands)"],
  spear: GUARDS.spear,
  spear1: GUARDS["spear (one hand)"],
  short: GUARDS.dagger,
  fists: GUARDS.gloves,
  "round-shield": { weapon: "round-shield", hands: ["left"], grip: 1, hand: "left" },
  "kite-shield": { weapon: "kite-shield", hands: ["left"], grip: 1, hand: "left" },
  buckler: { weapon: "buckler", hands: ["left"], grip: 1, hand: "left" },
};
// each class's blow, as the broadsword throws it
export const CLASSES = { cut: "slash", sweep: "sweep", backhand: "backhand", thrust: "stab" };
// the aim heights tried (m)
export const STEP = 0.05, LOW = 0.1, HIGH = 1.85;

// The covered aim heights of `family` at `level` against `cls`: a list of
// [lo, hi] (m, the first and last height of each run of covered heights).
export function measure(family, level, cls, dist = standOff("broadsword")) {
  const p = guardingPlayer(FAMILIES[family], { level, side: 0 }, dist), out = [];
  let run = null;
  for (let i = 0; LOW + i * STEP <= HIGH + 1e-9; i++) {
    const h = +(LOW + i * STEP).toFixed(2), rs = blowOn(p, "light", h, { variant: CLASSES[cls] });
    const met = rs.filter((r) => r.at === "weapon").length >= rs.length / 2;
    if (met) { if (run) run[1] = h; else out.push((run = [h, h])); } else run = null;
  }
  return out;
}

export function table() {
  const dist = standOff("broadsword"), out = {};
  for (const f of Object.keys(FAMILIES)) {
    out[f] = {};
    for (const c of Object.keys(CLASSES)) out[f][c] = LEVELS.map((l) => measure(f, l, c, dist));
  }
  return out;
}

export function format(t) {
  const lines = ["  const COVER = {"];
  for (const [f, cs] of Object.entries(t)) {
    lines.push(`    ${/^[a-z0-9]+$/.test(f) ? f : JSON.stringify(f)}: {`);
    for (const [c, rows] of Object.entries(cs)) lines.push(`      ${c}: ${JSON.stringify(rows)},`);
    lines.push("    },");
  }
  lines.push("  };");
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(format(table()));
