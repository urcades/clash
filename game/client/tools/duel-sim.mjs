// A headless duel: the fighting clone's whole stack run frame by frame at
// 60 Hz against a scripted player, wired as main.js wires it (Bout.view ->
// Senses.perceive -> Feet.decide (Mind.decide inside, Pace.knobs) ->
// Senses.steer -> Ward.decide -> Pace.decide -> the attack gate), to measure
// how often it attacks, how many of its blows land, and why it holds back.
//
//   node game/client/tools/duel-sim.mjs [seconds] [seeds]   -> a table
//   import { simulate, LOADOUTS, SCENARIOS } from "./duel-sim.mjs"
//
// What is real: every layer of the clone's mind (mind, feet, senses, blade,
// ward, pace) with main.js's default knobs; its walk, turn, dash and run
// (Clone.step, Move's dash; out of its own swing it turns at the player's
// body's limit, Overhead's over_turn, as main.js tells it; the bodies held
// apart by their radii); its swings' rows and timings (Weapons.swingFor
// on the test arms, Wind.tired); its wind (Wind.spend / Wind.step, the
// costs, the rest and the regain, a guard's share); its guard's rise
// (Guard.raiseMs, Wind.raise) and the gate main.js puts on its attacks (no
// order while its guard is wanted: Guard.wants).
// What is modelled: the server and the cut. A blow "lands" when, over its
// active stage, the blade of the game's own swing path (Bout.trialPath: the
// variant and aim the order chose, posed from the clone's root as it is at
// that moment) touches the TRUE player's body (BODY: capsules for the
// torso, head, legs and arms of a 1.8 m body, turned as the player faces); "guarded" when the player's
// raised guard turns that class of blow at the height it was aimed (Blade.guarded:
// Blade.COVER, fix-ups 3; its broadsword's, or a kite shield's in `guardkite` and
// `rackguard`). The player is a
// scripted body (no rig, no voxels): its swing shows through Ward.seen as
// main.js's does; its own blows are not resolved. The clone's order starts
// its swing the same frame (main.js: a frame or so later). No noise: the
// clone hears nothing (it sees the player in every scenario but behind it).
// The live weapon (the force model, slice 1), as main.js has it: with no
// swing running (and the clone's guard down), each fighter's carried
// weapon trails its body's turning and its look's pitch (Live.step, its arm turned by it:
// Attack.lagArm, posed on the rig from the true root); when it meets the
// other's capsules with its head faster than Live.MIN_SPEED relative to
// that body, once per pass (Live.may), a live contact is counted, and it
// "hurts" when its momentum (Live.momentum) reaches skin's shear (20
// units; a blunt head skin's impact, 15). The clone is wary of the
// player's weapon (Live.wary: it creeps, Live.CREEP, and does not dash in).
// The player's own clicked blows are still not resolved.
// (items as matter, slice 3b) The player may wear a suit (`suit`, 0..4:
// none, cloth, mail, light plate, heavy plate; the `rackplate` and
// `rackheavy` scenarios wear light and heavy plate): the clone sees its
// pieces (look.suit, Blade.suitPieces, as the server dresses a body), and a
// blow that lands is judged against the piece over the part it met by the
// clone's own reading (Blade.through): one that would not get through is
// `turned` (told to the clone as landed, as the game tells it), not landed.
// (the armour stand, slice 2) The clone's own stand, where the game has it
// (Stand.mannequins: the +x wall about z = +4), full: with the `stand` knob
// on (clone.stand; 0 by default here, so every row is as before;
// DUEL_SIM_STAND=1 runs at 1000) a new clone starts bare and dresses there
// first (Dress, between Pace and Gear, as main.js wires it); its `don` is
// modelled as the server's take (the piece worn 100 ms later, what it wore
// of that kind hung back). What it wears weighs nothing here and turns
// nothing: the player's blows are not resolved.
// (the armour stand, slice 3) With the stand on, it goes back mid-fight
// (Dress: a reason and the time); `standswap`, `standstay` and `standlost`
// give it reasons (your mace; its helmet and cuirass destroyed: gone from
// what it wears, not hung back). The `back:` detail line counts its trips.
// The part met is the capsule's, by height (the torso's top the neck, its
// bottom the hips; an arm's upper half the upper arm; a leg's thigh, shin
// and foot); light plate's whole head counts as its open face. This is the
// clone's rule, not the server's sum.
// (the bow, slice 4: DUEL_SIM_BOW=clone | player | both runs bow duels,
// BOW_SCENARIOS (print with `bowPrint`): the clone with the bow (its broadsword
// stowed), the player with one (a scripted archer: still, drawing fully,
// aimed by the clone's own Archer.aim at the clone's true chest and pace
// with the same spread), or both. The Archer layer (archer.js) over Gear,
// as main.js wires it; its lines modelled as the server has them (the
// loose, the change-over, the fetch, the pull). Arrows fly by bow.js
// (Bow.fly: gravity and drag) against the target's capsules (BODY) and a
// raised shield (a round shield's board at the chest: an arrow through it
// is an arm hit behind it; the kite's stops it), and the room (Bow.meets,
// Bow.landing: they stay where they land, fetched by E). An arrow in a body
// lodges in its part (the clone limps by Lodged, cannot draw with one in an
// arm, and pulls by Archer). What is modelled: the wounds. A hit on the
// torso or the head "fells" (section 9: through the ribs into a lung, or
// the brain); the melee side "reaches" when it comes within 1.6 m of the
// archer (the clone: its first landed blow). Who wins: whichever comes
// first. Not the server's sum: armour is not judged here.)
// (throwing, slice 2: DUEL_SIM_THROW=clone | player | both runs throwing
// duels, THROW_SCENARIOS: the clone with a spear, a dagger beside its
// sword, or its sword with a mace stowed, against a player who keeps away
// (or runs, or stands); a scripted thrower (still, or backing away between
// throws: a full wind-up, aimed by the clone's own Archer.aim at the
// clone's true chest and its pace a person's reaction late, with the same
// spread, a fresh spear or dagger each THROWER_GAP_MS, THROWER_SUPPLY in
// all) against the clone's sword (and shield); or both. The Thrower layer
// (thrower.js) over the Archer, as main.js wires it; its wind-up and throw
// modelled as the server has them (the thing leaves its hands; the draw of
// what is stowed). Thrown things fly by throw.js (Throw.start: their shape,
// Bow.fly: gravity and their own drag) against the target's capsules (BODY:
// the tip, the middle and the butt of the thing swept along) and a raised
// shield (a point stays in it, anything else falls at its foot), and the
// room (Throw.meets, Throw.sticks: stuck, or lying where it met). What
// leads (Throw.variant): a point lodges in its part (a leg limps by Lodged,
// the clone pulls it by the Archer, into its free hands); an edge or a
// blunt face is a blow and falls at the body's feet. The wound stand-in is
// the bow's: a point in the torso or the head "fells". Things lying or
// stuck are floor items the clone may take up (its feet's ordinary re-arm).
// DUEL_SIM_THROWER=0 runs with the Thrower off, for a before/after.)
// (creatures, slice 5: DUEL_SIM_KIND=1 adds, after the orc rows, the woman
// and the rarer kinds whole, and CREATURE_ROWS: the design's undeadlegs,
// undeadhurt, headless, oil, jam and sink rows, each its kind's flags
// (Creature.mind, on its view and its hazard layer, as main.js) and
// stand-ins (simulate's `creature`). For the headless rows the player
// makes noise: its steps (each 0.6 m) and its swings, heard at
// Noise.KINDS' reaches (Senses.hear). Without DUEL_SIM_KIND every row is
// as before.)
import { rig, PLAYER, CLONE } from "./record-strike-lines.mjs";
import { ARMS as AUTHORED } from "./record-clash-lines.mjs";
import { derivedArms } from "./force-rows.mjs";
import { ALL_ARMS } from "./swing-physics.mjs";
import { load } from "../test/load.mjs";
import { lying, place as placeLying, bladeToLying, FALLS } from "./lying-body.mjs";

load(["creature.js", "nav.js", "overhead.js", "rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js", "senses.js", "guard.js", "ward.js", "pace.js", "gear.js", "live.js", "stand.js", "dress.js", "bow.js", "lodged.js", "archer.js", "throw.js", "thrower.js", "water.js", "fire.js", "mech.js", "hazard.js", "brink.js", "target.js", "down.js", "sky.js", "air.js", "sight.js", "fog.js", "cold.js", "weather-mind.js", "run-weather.js"]);
const { Sky, Air, Sight, WeatherMind, RunWeather } = globalThis;
const { Target } = globalThis;
const { Creature, Down, Water, Fire, Mech, Hazard, Brink, Bout, Feet, Mind, Move, Wind, Pace, Senses, Ward, Guard, Clone, Attack, Weapons, Blade, Crouch, Overhead, Gear, Rack, Live, Motion, Rig, Dress, Bow, Lodged, Archer, Throw, Thrower, Place, Nav } = globalThis;

// ---- (the arena, slice 3) the place: the arena's plan built once, and the
// clone's map of it (Nav), for the arena scenarios (ARENA_SCENARIOS); every
// other run plays in the old room as before ----
import fs from "node:fs";
let ARENA = null;
// (hazards, slice 5: the fire (none burning unless a scenario lights it),
// the mechanisms (Mech, stepped each frame as the page does) and the
// hazards the clone reads (Hazard); `fresh`: a place of its own, for a
// scenario that changes it (a rope cut, a portcullis dropped))
function buildArena(file = "place.txt") {
  const text = fs.readFileSync(new URL(`../../models/${file}`, import.meta.url), "utf8");
  const b = Place.build(Place.parse(text));
  return { b, nav: Nav.build(b, NAV_OPTS()), water: Water.make(b), fire: Fire.make(), mech: Mech.make(b), hazard: Hazard.make(b), changes: [] };
}
// (solid bodies, slice 5: `file` another place's plan, the hall's: kept apart)
const PLACES_BUILT = new Map();
export function arenaPlace(fresh = false, file = null) {
  if (file) { if (fresh || !PLACES_BUILT.has(file)) PLACES_BUILT.set(file, buildArena(file)); return PLACES_BUILT.get(file); }
  if (fresh) return buildArena();
  if (!ARENA) ARENA = buildArena();
  return ARENA;
}
// (hazards, slice 5) the place changed as the server would change it
// (`changes`: [block, level, drop mm], all of them, Place.apply), drawn
// nowhere, and the clone's map told (Nav.touch) and grown again at once:
// the sim's breaks reach the map as the page's do
function placeChanged(AR, list) {
  AR.changes.push(...list);
  const ch = Place.apply(AR.b, AR.changes);
  const box = Place.redraw(AR.b, ch).box;
  if (box) { Nav.touch(AR.nav, box[0] - 0.5, box[1] - 0.5, box[2] + 0.5, box[3] + 0.5); Nav.grow(AR.nav); }
  return box;
}
// (hazards, slice 5) a rope cut through (an edge met it: rope's matter
// row takes it in one blow): what it held falls as the server's settle
// drops it, straight down by the least gap; a swing's whole piece (and
// the rest of its rope) lands on what is under it. → when it lands (ms)
// and where (its box, m), or null
function cutRope(AR, rope, now) {
  const b = AR.b, i = rope.mech, d = b.plan.mechs[i], B = b.orig || b.blocks;
  const list = rope.blocks.map((id) => [id, 4, 0]);
  if (d.kind === "slide") {
    AR.mech.rows[i] = { from: Mech.pose(AR.mech, i, now), since: now, rate: 0, start: now, stop: Infinity, mode: Mech.FALL };
    placeChanged(AR, list);
    return null;
  }
  const mat = (id) => b.plan.materials[B[7 * id + 6]].name, cut = new Set(rope.blocks);
  const piece = [...b.mechBlocks[i]];
  for (let id = b.groundCount; id < b.count; id++) {
    const name = b.plan.parts[b.boxes[b.owner[id]].part].name;
    if (!cut.has(id) && mat(id) === "rope" && name.startsWith(`${d.name}-rope`) && !piece.includes(id)) piece.push(id);
  }
  let drop = Infinity, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const id of piece) {
    const o = 7 * id, x = (B[o] + B[o + 3]) / 2000, z = (B[o + 2] + B[o + 5]) / 2000, bottom = B[o + 1] / 1000;
    const g = Place.groundAt(b, x, z, bottom - 0.001);
    drop = Math.min(drop, bottom - (g === null ? b.field[1] : g));
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], B[o + a] / 1000); hi[a] = Math.max(hi[a], B[o + 3 + a] / 1000); }
  }
  b.mechLoose[i] = 1;
  const mm = Math.max(0, Math.round(drop * 1000));
  placeChanged(AR, list.concat(piece.map((id) => [id, 0, mm])));
  return { at: now + Math.sqrt((2 * drop) / 9.81) * 1000, box: [lo[0], lo[2], hi[0], hi[2]], drop };
}
const NAV_OPTS = () => ({ hull: 0.4, height: Move.C.HEIGHT, step: Move.C.STEP, jump: Move.C.JUMP_HEIGHT - 0.1, gravity: Move.C.sv_gravity, jumpSpeed: Move.C.JUMP_SPEED });
// (hazards, slice 2) the step in the arena takes the water's rule, as the
// page's: the plan's levels (the sluice open), both bodies floating
// (hazards, slice 5: `floats` false for a body its kit sinks)
const WET_OPTS = (AR, floats = true) => ({ ...NAV_OPTS(), water: (p) => Water.body(AR.water, p, Place.groundAt(AR.b, p[0], p[2], p[1] + 0.05), 0, { floats }) });
const SAFE_DROP = Nav.safeDrop(2400, 2); // (its legs whole: the fall.give_mm knob's default)

// ---- the live weapon (see the header) ----
const CARRIED = new Map(); // (row, grip, hand) -> the carried arm's angles, standing
function carriedAngles(row, grip, hand) {
  const key = `${Object.keys(ARMS.weapons).find((k) => ARMS.weapons[k] === row)}|${grip}|${hand}`;
  if (!CARRIED.has(key)) {
    const a = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    Attack.carry(rig, a, row, hand, grip);
    if (grip >= 2) Attack.twoHands(rig, a, row, {}, 0);
    CARRIED.set(key, Rig.clamp(rig, a));
  }
  return CARRIED.get(key);
}
// A fighter's live weapon record: { s (Live state), tr (Live.tracker), row, grip, hand, fig }.
const liveRec = () => ({ s: null, tr: Live.tracker(), row: null, fig: null });
// Its blade this frame (world), the weapon trailing `yaw` and the view's
// `pitch` (+ up; Live.aim) as main.js has it; null when `held` ({ row,
// grip, hand }) is not live or `idle` is false.
// (slice 5, as main.js: near a wall or the floor its arm holds it out,
// Live.against / Live.wallOf; a point driven in fast enough sticks,
// Live.sticks, held there until `L.stuck.until`: the clone pulls at once,
// Live.pullMs. `now` (ms) for the stuck weapon's time; `out` counts)
function liveBlade(L, held, pos, yaw, strength, idle, dt, pitch = 0, now = 0, out = null, pushPm = 1000) {
  const fig = idle && held && held.row ? Live.inertia(held.row, ARMS.materials) : null;
  if (!fig) { L.s = null; L.row = null; L.wall = null; L.stuck = null; L.prevTip = null; return null; }
  if (!L.s || L.row !== held.row) { L.s = Live.create(yaw, 0); L.row = held.row; L.wall = null; L.stuck = null; L.prevTip = null; }
  L.fig = fig;
  if (L.stuck && now >= L.stuck.until) L.stuck = null;
  let hit = null;
  if (L.stuck) { L.s.wy = L.s.wp = 0; L.s.ty = yaw; L.s.tp = Live.aim(pitch); }
  else {
    Live.step(L.s, { yaw, pitch: Live.aim(pitch) }, fig, Live.push(held.grip, strength, pushPm), dt, 0.4 + L.s.pitch);
    if (!SIM_NO_WALLS && L.wall) hit = Live.against(L.s, L.wall, pos);
  }
  const hand = held.grip >= 2 ? "right" : held.hand;
  const lag = Live.offset(L.s), a = {}, base = carriedAngles(held.row, held.grip, held.hand);
  for (const k in base) a[k] = base[k] instanceof Float64Array || Array.isArray(base[k]) ? Float64Array.from(base[k]) : base[k];
  Attack.lagArm(rig, a, hand, lag.yaw, lag.pitch);
  const bones = Rig.matrices(rig, { pos: pos.slice(), yaw, pitch: 0, roll: 0, lift: 0 }, a);
  const blade = Attack.blade(rig, bones, held.row, hand);
  if (!SIM_NO_WALLS && !L.stuck) {
    const si = rig.parts.findIndex((p) => p.id === (hand === "left" ? "upper-left-arm" : "upper-right-arm"));
    const sh = [bones[16 * si + 12], bones[16 * si + 13], bones[16 * si + 14]];
    const vel = L.prevTip && dt > 0 ? [0, 1, 2].map((k) => (blade.tip[k] - L.prevTip[k]) / dt) : [0, 0, 0], before = L.vel || vel;
    const was = L.wall;
    L.wall = Live.wallOf(L.s, blade, sh, yaw, pos);
    const inSpeed = L.wall ? Math.max(hit ? hit.speed : 0, before[0] * L.wall.normal[0] + before[1] * L.wall.normal[1] + before[2] * L.wall.normal[2]) : 0;
    if (L.wall && ((hit && hit.speed > 0) || (L.wall.depth > 0 && !(was && was.depth > 0))) && inSpeed >= Live.MIN_SPEED) {
      if (out) out.wallMet++;
      const d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), l = Math.hypot(...d), axis = d.map((x) => x / l);
      // (the arena, slice 4: by the met block's matter, as the page's; none in the old room)
      if (Live.sticks(held.row, L.wall.end, before, axis, L.wall.normal, Place.matterOf(Place.current(), L.wall.block))) {
        const along = before[0] * axis[0] + before[1] * axis[1] + before[2] * axis[2];
        L.stuck = { until: now + Live.pullMs(along, Live.push(held.grip, strength, pushPm)) };
        if (out) out.stuck++;
      }
    }
    L.vel = vel;
  }
  L.prevTip = blade.tip.slice();
  return blade;
}
// A live contact of `L`'s blade on the body at `pos` facing `yaw` (moved
// `moved` since the last frame): counted into `out` ({ n, hurt, moving }).
// (creatures, slice 1b: `skin`, the body's skin's shear and impact yield:
// a man's 20 and 15 (arms::MATERIALS), an orc's hide 32 and 22
// (creature::ORC_HIDE); `out.hurtMan` counts what would have hurt a man's)
function liveContact(L, blade, pos, yaw, now, dt, out, mover, skin = MAN_SKIN) {
  const tr = L.tr;
  if (!blade) { Live.keep(tr, null, null); return; }
  const rel = Live.relative(tr, L.row, blade, pos, dt);
  Live.keep(tr, blade, pos);
  if (!rel) return;
  const hit = bladeToBody(blade.base, blade.tip, [pos[0], pos[2]], [Math.cos(yaw), -Math.sin(yaw)]);
  if (!Live.may(tr, 1, hit.d <= 0, rel.speed, now)) return;
  Live.sent(tr, 1, now);
  const d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), l = Math.hypot(...d), axis = d.map((x) => x / l);
  const zones = L.row.zones || [], blunt = zones.length && zones[zones.length - 1].contact === "blunt";
  out.n++;
  const m = Live.momentum(L.fig, L.fig.head, rel.v, axis);
  if (m >= (blunt ? skin.impact : skin.shear)) out.hurt++;
  if (m >= (blunt ? MAN_SKIN.impact : MAN_SKIN.shear)) out.hurtMan = (out.hurtMan || 0) + 1;
  if (mover) out.moving++;
}

const MAN_SKIN = { shear: 20, impact: 15 }, ORC_HIDE = { shear: 32, impact: 22 };

// A meeting of the two live weapons (the force model, slice 3), as main.js
// and the server have it: between last frame's blades and this frame's
// (four steps), when the two come within TOUCH_M of each other, once per
// approach (Live.may on its own key), the one whose weapon closes faster
// there is the blow. The server's sum is modelled (clash::resolve with a
// carried weapon's hold: 11 thousandths a gram, ×1.3 in two hands, halved
// toward its tip; the blow the weight presented there × its speed, both
// in the clash's unit, g·mm/s ÷ 100): a blow that loses is stopped there,
// and its body contact this approach is not counted (the blade never gets
// there); either way both weapons take the exchange's impulse
// (Live.exchange, Live.knock) on their trailing states. Counted into
// `out` ({ n, stopped, through }). (Stats and builds, 1b: a record's
// `armPm`, its body's √ push per mille, scales its hold.)
const TOUCH_M = 0.035;
// (weather and light, slice L4: DUEL_SIM_LIGHT=day | night | dark | torch |
// fog | fognight runs every row under that light, the clone seeing the player
// by the one sight measure (Sight.seen, as main.js): the light on the player's
// chest (Sky.at's sun or moon, open sky, no shadows but in `dark`, where the
// moon is hidden; the player's torch in `torch`, a FireLight torch's light at
// its hand), the air between (Air.through: fog 0.8 in `fog`, 0.5 in
// `fognight`), at the default knobs. Unset: the light is a plain day and the
// air clear, so every row is as before. (Weather, slice 5: `fogbank` is fog
// 0.8 as the weather lays it (Fog: low over the ground at y 0, banks
// drifting through in a calm over a 40 m square, by the sim's clock).)
export const LIGHTS = {
  day: { hour: 12 }, night: { hour: 0 }, dark: { hour: 0, shadow: true },
  torch: { hour: 0, shadow: true, torch: "player" }, fog: { hour: 12, fog: 0.8 }, fognight: { hour: 0, fog: 0.5 },
  fogbank: { hour: 12, fog: 0.8, banks: true },
};
const SIM_LIGHT = typeof process !== "undefined" && process.env && LIGHTS[process.env.DUEL_SIM_LIGHT] ? LIGHTS[process.env.DUEL_SIM_LIGHT] : null;
// (weather, slice 6: DUEL_SIM_COLD=<chill per mille> runs every row with
// the clone that cold, held (as main.js: Cold.stages; its wind store
// Cold.shrink, a shiver's drain and lost regain Cold.windOf, its pace and
// stumbles Cold.pace). Unset: warm, every row as before.)
const SIM_COLD = typeof process !== "undefined" && process.env && Number(process.env.DUEL_SIM_COLD) > 0 ? Math.min(1000, Number(process.env.DUEL_SIM_COLD)) / 1000 : 0;
// (weather, slice 8: DUEL_SIM_WEATHER=ice | oil | trail | cold | fog | wind
// runs the clone's weather reading (WeatherMind) before and after (its
// knob clone.weather 0, then on) in that weather, as far as its choices
// need it, not the voxels: `grip` the hold under both bodies' feet (Move
// .grip's: ice 0.15, oil 0.3); `trail` the player's prints in the snow
// at night, the moon hidden, each 0.7 m it walks, seen by the one
// sight measure at the ground (Sight.seen, clone.sign_seen_pm) within
// clone.sign_mm, the player running off out of sight and standing;
// `chill` the clone held that cold (DUEL_SIM_COLD's); `light` a LIGHTS
// entry (fog: fogbank); `wind` [x, y, z] m/s blowing every flight (Bow
// .fly's air), the clone's aim leading it or not (with DUEL_SIM_BOW or
// DUEL_SIM_THROW: their tables, without the lead and with it).)
export const WEATHERS = {
  ice: { grip: 0.15, name: "ice", rows: ["still", "across", "walkaway", "swing"] },
  oil: { grip: 0.3, name: "oil", rows: ["still", "across", "walkaway", "swing"] },
  trail: { trail: true, light: "dark", rows: ["hide", "hidecross"] },
  cold: { chill: 0.6, rows: ["still", "across", "walkaway"] },
  fog: { light: "fogbank", rows: ["still@12", "across@12", "still@12:orc", "walkaway"] },
  wind: { wind: [8, 0, 0], rows: [] },
};
const SIM_WEATHER = typeof process !== "undefined" && process.env && WEATHERS[process.env.DUEL_SIM_WEATHER] ? WEATHERS[process.env.DUEL_SIM_WEATHER] : null;
// (weather, slice 9: DUEL_SIM_WEATHER=draw draws a run's weather and hour
// a seed, as the server does (RunWeather.draw, the weather.* knobs'
// defaults), and runs DRAW_ROWS in it as far as the clone's choices need
// it (drawnWeather): the hold underfoot (wet: move.WET_GRIP; snow:
// move.SNOW_GRIP), the air (fog by its density, laid in banks; falling
// snow as a fog of 0.3 of its strength, rain 0.15), the hour's light, the
// chill a body comes to in it (a guess from the cold's air: rain, snow,
// night), the wind blowing every flight; then the table per weather.)
const SIM_DRAW = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_WEATHER === "draw";
const DRAW_ROWS = ["still", "across", "walkaway"];
export function drawnWeather(seed) {
  const w = RunWeather.draw(BigInt(seed) * 7919n + 13n), s = (pm) => pm / 1000;
  const fog = w.fog ? s(w.fog) : w.snow ? 0.3 * s(w.snow) : w.rain ? 0.15 * s(w.rain) : 0;
  const hour = w.hourCm / 100, night = hour < 6 || hour >= 19;
  const speed = 14 * s(w.wind), a = (w.windDir * Math.PI) / 180;
  const chill = Math.min(0.9, (w.snow ? 0.25 + 0.35 * s(w.snow) : 0) + (w.rain ? 0.1 + 0.2 * s(w.rain) : 0) + (night ? 0.1 : 0) + 0.15 * s(w.wind));
  return {
    draw: w, words: RunWeather.name(w), kind: RunWeather.KINDS[w.kind], time: RunWeather.timeOf(w.hourCm),
    light: { hour, ...(fog > 0 ? { fog, banks: w.fog > 0 } : {}) },
    grip: w.rain ? 0.6 : w.snow ? 0.4 : 1, name: w.rain ? "wet" : w.snow ? "snow" : null,
    chill: chill > 0.05 ? chill : 0, wind: speed > 0.3 ? [speed * Math.cos(a), 0, speed * Math.sin(a)] : null, rows: DRAW_ROWS,
  };
}
const SIGN_STEP = 0.7; // m the player walks between prints (two strides)
const TORCH_LIGHT = [2.6, 2.6 * 0.56, 2.6 * 0.24], TORCH_REACH = 10; // (FireLight's TORCH: FLAME × its power)
// (DUEL_SIM_NO_MEETINGS=1: as before slice 3, the weapons pass through each other)
const SIM_UNBURDENED = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_UNBURDENED === "1";
const SIM_NO_MEETINGS = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_NO_MEETINGS === "1";
// (DUEL_SIM_NO_WALLS=1: as before slice 5, the weapons pass through the walls and the floor)
const SIM_NO_WALLS = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_NO_WALLS === "1";
function liveMeeting(A, aBlade, aPrev, B, bBlade, bPrev, now, dt, tr, out) {
  if (!aBlade || !bBlade || !aPrev || !bPrev || !A.s || !B.s) { Live.may(tr, "w", false, 0, now); return; }
  const lerp = (p, q, u) => [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * u);
  let hit = null;
  for (let i = 1; i <= 4 && !hit; i++) {
    const u = i / 4, a0 = lerp(aPrev.base, aBlade.base, u), a1 = lerp(aPrev.tip, aBlade.tip, u), b0 = lerp(bPrev.base, bBlade.base, u), b1 = lerp(bPrev.tip, bBlade.tip, u);
    const c = Live.closest(a0, a1, b0, b1);
    if (c.d <= TOUCH_M) hit = c;
  }
  if (!Live.may(tr, "w", !!hit, Infinity, now)) return;
  Live.sent(tr, "w", now);
  const vel = (blade, prev, t) => [0, 1, 2].map((k) => (lerp(blade.base, blade.tip, t)[k] - lerp(prev.base, prev.tip, t)[k]) / dt);
  const va = vel(aBlade, aPrev, hit.ta), vb = vel(bBlade, bPrev, hit.tb);
  // (the faster closing one strikes)
  const [S, sB, sP, sv, ts, D, dB, dv, td] = Math.hypot(...va) >= Math.hypot(...vb) ? [A, aBlade, aPrev, va, hit.ta, B, bBlade, vb, hit.tb] : [B, bBlade, bPrev, vb, hit.tb, A, aBlade, va, hit.ta];
  const rel = [0, 1, 2].map((k) => sv[k] - dv[k]), rl = Math.hypot(...rel);
  if (!(rl > 0)) return;
  const dir = rel.map((x) => x / rl);
  const lenOf = (L) => Number(L.row.length_mm ?? L.row.blade_mm) || 0;
  const rOf = (L, t) => (t * lenOf(L) - Live.handMm(L.row)) / 1000;
  const axisOf = (b) => { const d = [0, 1, 2].map((k) => b.tip[k] - b.base[k]), l = Math.hypot(...d) || 1; return d.map((x) => x / l); };
  const rs = rOf(S, ts), rd = rOf(D, td), ms = Live.presented(S.fig, rs), md = Live.presented(D.fig, rd);
  const u = sv[0] * dir[0] + sv[1] * dir[1] + sv[2] * dir[2], w = dv[0] * dir[0] + dv[1] * dir[1] + dv[2] * dir[2];
  // the server's sum (see above)
  const blow = ms * 1000 * Math.max(0, u) * 1000 / 100;
  const hold0 = Math.max(0, D.fig.mass * 1000 * 11 * (D.grip >= 2 ? 1.3 : 1) * (1 - 0.5 * td) - md * 1000 * w * 1000 / 100);
  const hold = D.armPm ? (hold0 * D.armPm) / 1000 : hold0;
  const stopped = Math.abs(blow - hold) <= 0.25 * Math.max(blow, hold) || blow < hold;
  out.n++;
  if (stopped) { out.stopped++; Live.sent(S.tr, 1, now); } else out.through++;
  const ex = Live.exchange({ m: ms, u }, { m: md, w });
  Live.knock(D.s, D.fig, rd, dir, ex.J, axisOf(dB));
  Live.knock(S.s, S.fig, rs, dir, -ex.J, axisOf(sB));
}

export const KNOBS = Object.freeze({
  light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 600, pauseMax: 1200, chargeMs: 900, walk: 2.8,
  cloneRest: Wind.DEFAULTS.clone_rest, cloneReady: Wind.DEFAULTS.clone_ready,
  mind: 1, skill: 5, bold: 0.4, fear: 0.6, fleeRun: 1, senses: 1, react: 1, eyeOut: (100 * Math.PI) / 180, eyeIn: (60 * Math.PI) / 180,
  memoryMs: 3000, hear: 1, blade: 1, read: 1, guard: 1, parry: 1, pace: 1, gear: 1, regearMs: 20000,
  armour: 1, unfitPm: 200, // (items as matter, slice 3b: clone.armour, clone.unfit_pm)
  pickMargin: 0.2, // (fix-ups, call 1: gear.pick_margin_pm)
  followMs: 400, // (fix-ups, 4.3: gear.follow_ms)
  // (the armour stand, slice 2: clone.stand; off here unless DUEL_SIM_STAND=1)
  stand: typeof process !== "undefined" && process.env && process.env.DUEL_SIM_STAND === "1" ? 1 : 0,
});
// The arms as the server serves them (the force model's slice 2: every
// clicked row derived from the weapon's matter, force-rows.mjs), from the
// recorders' authored copy; DUEL_SIM_AUTHORED=1 runs on the authored rows
// (as before slice 2), for a before/after.
// (slice 4: with every seeded weapon's row, swing-physics' copy, the
// recorders' eleven unchanged, so the katana, machete, zweihander and
// sledgehammer can be carried)
const EVERY = { ...AUTHORED, weapons: { ...ALL_ARMS.weapons, ...AUTHORED.weapons }, attacks: { ...ALL_ARMS.attacks, ...AUTHORED.attacks } };
const ARMS0 = process.env.DUEL_SIM_AUTHORED === "1" ? EVERY : derivedArms(EVERY);
// (the bow, slice 4: with DUEL_SIM_BOW, the bow and the arrow as the
// server seeds them (game/src/arms.rs: the stave 1.5 m, two hands, a light
// blunt stick swung; its `bows` row), else the arms exactly as before)
export const SIM_BOW = typeof process !== "undefined" && process.env && ["clone", "player", "both", "choose"].includes(process.env.DUEL_SIM_BOW) ? process.env.DUEL_SIM_BOW : null;
const BOW_ROW = { grip_mm: 60, contact: "blunt", half_thickness_mm: 12, contact_area: 1900, blade_mm: 750, length_mm: 750, hands: 2, speed_pm: 250,
  zones: [{ from_mm: 0, to_mm: 750, contact: "blunt", half_thickness_mm: 12, contact_area: 1900, pointed: false, soft: false, spikes: 0, pierce_pm: 1000 }],
  parts: [{ name: "lower limb", from_mm: -810, to_mm: -60, width_mm: 30, thickness_mm: 18, material: "wood" }, { name: "handle", from_mm: -60, to_mm: 0, width_mm: 32, thickness_mm: 24, material: "wood" }, { name: "upper limb", from_mm: 0, to_mm: 750, width_mm: 30, thickness_mm: 18, material: "wood" }] };
const ARMS1 = SIM_BOW ? { ...ARMS0, weapons: { ...ARMS0.weapons, bow: BOW_ROW }, attacks: { ...ARMS0.attacks, "bow/light": { base_momentum: 40, windup_ms: 200, active_ms: 160, recover_ms: 260 }, "bow/heavy": { base_momentum: 90, windup_ms: 380, active_ms: 190, recover_ms: 420 } }, bows: { bow: { draw_pm: 1000, speed_mm_s: 50000 } } } : ARMS0;
// (throwing, slice 2: with DUEL_SIM_THROW, the arms frame's `throws` (the
// server's arms::THROWS) and each row's weight (its parts' at the
// materials' densities, as the server works them out), else as before)
export const SIM_THROW = typeof process !== "undefined" && process.env && ["clone", "player", "both"].includes(process.env.DUEL_SIM_THROW) ? process.env.DUEL_SIM_THROW : null;
// (slice 3: and the bow, end over end; with DUEL_SIM_BOW the arms are
// weighed and carry these too, for the Thrower that throws its bow)
const THROWS = { dagger: "point", spear: "point", broadsword: "tumble", obsidian: "tumble", scimitar: "tumble", falchion: "tumble", machete: "tumble", katana: "tumble", rapier: "tumble", zweihander: "tumble", "executioners-sword": "tumble", mace: "tumble", "morning-star": "tumble", sledgehammer: "tumble", axe: "tumble", "round-shield": "flat", "kite-shield": "flat", buckler: "flat", bow: "tumble" };
function weighed(arms) {
  const density = (m) => Number(arms.materials && arms.materials[m] && arms.materials[m].density) || 0;
  const weapons = {};
  for (const [k, r] of Object.entries(arms.weapons)) {
    const parts = (r.parts || []).map((p) => ({ ...p, weight_g: Math.floor(((p.to_mm - p.from_mm) * p.width_mm * p.thickness_mm * density(p.material)) / 1e6) }));
    weapons[k] = { ...r, parts, weight_g: parts.reduce((x, p) => x + p.weight_g, 0) };
  }
  return { ...arms, weapons, throws: THROWS };
}
const ARMS = SIM_THROW || SIM_BOW ? weighed(ARMS1) : ARMS1;
// (the server's guard.open_ms: a guard a shove loads to its most is knocked
// open that long from the shove's touch; fix-ups 4.3, was 600 from the
// shove's end)
const SHOVE_OPEN_MS = 1050;
const RUN = 6.0, RAISE_MS = 120, RAISE_G = 2900, PARRY_WINDOW = 240, PARRY_REST = 300, CROUCH = { drop: 0.3, ms: 150 };

export const LOADOUTS = {
  sword: [["right", "broadsword"]],
  "sword+round": [["right", "broadsword"], ["left", "round-shield"]],
  "sword+buckler": [["right", "broadsword"], ["left", "buckler"]],
  dagger: [["right", "dagger"]],
  spear: [["right", "spear"], ["left", "spear"]],
  // (fix-ups, 4.4: the spear in one hand, the other free)
  "spear-1h": [["right", "spear"]],
  mace: [["right", "mace"]],
  gloves: [["right", "gloves"], ["left", "gloves"]],
  // (slice 4: the lightest and heaviest blades and the hammer)
  machete: [["right", "machete"]],
  katana: [["right", "katana"]],
  zweihander: [["right", "zweihander"], ["left", "zweihander"]],
  sledgehammer: [["right", "sledgehammer"], ["left", "sledgehammer"]],
};
// (the bow, slice 4: the clone with its bow in both hands, its broadsword stowed: BOW runs)
const BOW_LOADOUT = [["right", "bow"], ["left", "bow"]];

// (stats and builds, 1c) loadouts only a strong body may hold: a great
// weapon in one hand, alone or with a shield (Weapons.grips unlocks it for
// the clone's muscle). Not in the default table.
export const STRONG_LOADOUTS = {
  "zweihander-1h": [["right", "zweihander"]],
  "zweihander+round": [["right", "zweihander"], ["left", "round-shield"]],
  "executioner-1h": [["right", "executioners-sword"]],
  "executioner+round": [["right", "executioners-sword"], ["left", "round-shield"]],
};

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const yawFacing = (from, to) => Math.atan2(from[0] - to[0], from[2] - to[2]); // (from faces to)
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function holdsOf(mine, player = "broadsword") {
  // (one weapon named in both hands is one item held two-handed; the gloves are two)
  const m = new Map(), ids = new Map();
  let n = 10;
  for (const [hand, w] of mine) {
    const item = w === "gloves" ? n++ : ids.has(w) ? ids.get(w) : (ids.set(w, n), n++);
    m.set(`${CLONE}:${hand === "right" ? 1 : 0}`, { item, weapon: w });
  }
  m.set(`${PLAYER}:1`, { item: 90, weapon: player });
  return m;
}

// The player's scripts: each frame, where it stands and faces, its swing, its guard.
const TURN_RATE = 3; // rad/s a scripted player turns
const ORBIT_IN = 1; // m/s: the most a circling player steps in or out to keep its 2 m
function turnTo(P, want, dt) { P.yaw = wrap(P.yaw + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, wrap(want - P.yaw)))); }
// away from the clone at `speed`, back turned, sliding along the walls
function away(P, C, dt, speed0) {
  const speed = speed0 * SIM_PLAYER_PACE;
  turnTo(P, yawFacing(P.pos, C.pos) + Math.PI, dt);
  const f = [-Math.sin(P.yaw), -Math.cos(P.yaw)], lim = 10;
  P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + f[0] * speed * dt));
  P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + f[1] * speed * dt));
}
// sideways at `v`, facing the clone, turning back every 3 s
function strafe(P, C, t, dt, v0) {
  const v = v0 * SIM_PLAYER_PACE;
  turnTo(P, yawFacing(P.pos, C.pos), dt);
  const k = Math.floor(t / 3000) % 2 ? -1 : 1, R = [Math.cos(P.yaw), -Math.sin(P.yaw)], lim = 10;
  P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + k * R[0] * v * dt));
  P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + k * R[1] * v * dt));
}
// to `to` ([x, z]) at the walk, facing it, then facing the clone (slice 3)
function toward(P, C, to, dt) {
  const dx = to[0] - P.pos[0], dz = to[1] - P.pos[2], d = Math.hypot(dx, dz), v = Move.C.sv_maxspeed * Move.C.WALK * SIM_PLAYER_PACE;
  if (d < 0.1) return turnTo(P, yawFacing(P.pos, C.pos), dt);
  turnTo(P, yawFacing(P.pos, [to[0], 0, to[1]]), dt);
  const k = Math.min(d, v * dt) / d;
  P.pos[0] += dx * k; P.pos[2] += dz * k;
}
export const SCENARIOS = {
  still: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  away: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos) + Math.PI, dt),
  walkaway: (P, C, t, dt) => away(P, C, dt, 1.0),
  // (strafing at the player's walk, Move's sv_maxspeed × WALK, facing the clone, turning back every 3 s)
  across: (P, C, t, dt) => strafe(P, C, t, dt, Move.C.sv_maxspeed * Move.C.WALK),
  // (the same at half the walk)
  acrossSlow: (P, C, t, dt) => strafe(P, C, t, dt, Move.C.sv_maxspeed * Move.C.WALK / 2),
  // (orbiting the clone at its walk, facing it, steering back toward 2 m
  // from it at most ORBIT_IN m/s: a body walking round it, not glued to it)
  circling: (P, C, t, dt) => {
    const dx = P.pos[0] - C.pos[0], dz = P.pos[2] - C.pos[2], d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const v = Move.C.sv_maxspeed * Move.C.WALK * SIM_PLAYER_PACE, radial = Math.max(-ORBIT_IN, Math.min(ORBIT_IN, (2 - d) / Math.max(dt, 1e-3)));
    const tang = Math.sqrt(Math.max(0, v * v - radial * radial)), lim = 10;
    P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + (ux * radial - uz * tang) * dt));
    P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + (uz * radial + ux * tang) * dt));
    turnTo(P, yawFacing(P.pos, C.pos), dt);
  },
  // (running, sv_maxspeed, back turned)
  runaway: (P, C, t, dt) => away(P, C, dt, Move.C.sv_maxspeed),
  guard: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 0; },
  // (fix-ups 3: the same behind a kite shield, which turns every blow it
  // throws standing (Blade.COVER); with a low guard and with a high one)
  guardkite: (P, C, t, dt) => { P.shield = "kite-shield"; turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 0; },
  guardlow: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : -1; },
  guardhigh: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 1; },
  // (stage 3E-5, gear: the fight by the rack, the player between the
  // clone and the open floor; `rackguard` holds a middle guard the whole
  // time; `rackswap` takes up a spear at 5 s; `downed` lies the first 8 s)
  // (slice 5: by the walls; the player stands, turning to face the clone,
  // with its back to the −z wall (`wallback`), along the +x wall with the
  // clone coming along it (`wallside`: its blows sweep across the wall), or
  // the clone starts with its own back to the +z wall (`pinned`), or the
  // player stands in the +x −z corner (`corner`); PLACES)
  wallback: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  wallside: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  pinned: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  corner: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  // (fix-ups 3: behind a kite shield: a guard it cannot get through, as
  // the sword's middle guard was taken to be before Blade.COVER)
  rackguard: (P, C, t, dt) => { P.shield = "kite-shield"; turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 0; },
  rackswap: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); if (t >= 5000) P.weapon = "spear"; },
  // (items as matter, slice 3b: by the racks, the player still and facing
  // the clone, in light plate and in heavy plate: SUITED)
  rackplate: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  rackheavy: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  // (the armour stand, slice 3: the clone goes back mid-fight. `standswap`:
  // at 15 s the player takes up a mace and walks to the −x wall by its own
  // stand (to (−9, −4)), then faces the clone; `standstay`: the mace at
  // 15 s, the player staying where it is; `standlost`: at 15 s the clone's
  // helmet and cuirass are destroyed, the player staying with its broadsword)
  standswap: (P, C, t, dt) => { if (t >= 15000) { P.weapon = "mace"; toward(P, C, [-9, -4], dt); } else turnTo(P, yawFacing(P.pos, C.pos), dt); },
  standstay: (P, C, t, dt) => { if (t >= 15000) P.weapon = "mace"; turnTo(P, yawFacing(P.pos, C.pos), dt); },
  standlost: (P, C, t, dt) => { if (t >= 15000 && !P.lost) { P.lost = true; C.lose = [0, 2]; } turnTo(P, yawFacing(P.pos, C.pos), dt); },
  downed: (P, C, t, dt) => { P.down = t < 8000; if (!P.down) turnTo(P, yawFacing(P.pos, C.pos), dt); },
  swing: (P, C, t, dt) => {
    turnTo(P, yawFacing(P.pos, C.pos), dt);
    if (!P.swing || t - P.swing.t0 >= 2000) {
      const v = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, "blade", "light");
      P.swing = { t0: t, holdMs: 0, windup: 180, active: 160, recover: 260, baseActive: 160, held: false, aim: { height: 1.3 }, kind: "light", variant: v, hand: "right" };
    }
  },
};

// (the bow, slice 4) The bow duels: each { move (the player's script, as
// SCENARIOS'), clone ("bow": its bow in both hands and its broadsword
// stowed; else a LOADOUTS name), archer (the player shoots: a scripted
// archer), shield (the player's left hand: "round-shield" or "kite-shield",
// raised mid all the while), rackside (the arena's own layout, the racks
// in reach), start (m apart) }.
const walkAt = (P, C, dt, speed, stop = 1.2) => {
  const dx = C.pos[0] - P.pos[0], dz = C.pos[2] - P.pos[2], d = Math.hypot(dx, dz);
  turnTo(P, yawFacing(P.pos, C.pos), dt);
  if (d <= stop) return;
  const k = Math.min(d - stop, speed * SIM_PLAYER_PACE * dt) / d;
  P.pos[0] += dx * k; P.pos[2] += dz * k;
};
// (the scripted archer: it aims at the clone's place now and its pace as seen this long ago, a person's reaction)
const ARCHER_REACT_MS = 250;
// (throwing, slice 3: `inaway` keeps this far off once it has come in)
const INAWAY_M = 11;
const WALK_V = () => Move.C.sv_maxspeed * Move.C.WALK;
export const BOW_SCENARIOS = {
  // (the clone's bow against a player)
  still: { clone: "bow", move: SCENARIOS.still },
  walkin: { clone: "bow", move: (P, C, t, dt) => walkAt(P, C, dt, WALK_V()) },
  runin: { clone: "bow", move: (P, C, t, dt) => walkAt(P, C, dt, Move.C.sv_maxspeed) },
  across: { clone: "bow", move: SCENARIOS.across },
  roundin: { clone: "bow", shield: "round-shield", move: (P, C, t, dt) => walkAt(P, C, dt, WALK_V()) },
  kitein: { clone: "bow", shield: "kite-shield", move: (P, C, t, dt) => walkAt(P, C, dt, WALK_V()) },
  // (throwing, slice 3: you walk in to 3 m, inside its near range (it
  // throws its bow at you, or changes over), then keep away at a run
  // (off while it is within INAWAY_M), so it may go back for its bow)
  inaway: { clone: "bow", move: (P, C, t, dt) => {
    const d = Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]);
    if (!P.turned && d > 3) { walkAt(P, C, dt, WALK_V()); return; }
    P.turned = true;
    if (d < INAWAY_M) away(P, C, dt, Move.C.sv_maxspeed); else turnTo(P, yawFacing(P.pos, C.pos), dt);
  } },
  // (your bow against the clone's loadout: you stand and shoot, or back away between draws)
  archer: { clone: "sword", archer: true, move: SCENARIOS.still },
  archerround: { clone: "sword+round", archer: true, move: SCENARIOS.still },
  archerback: { clone: "sword", archer: true, move: (P, C, t, dt) => { if (!P.draw && Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < 8) away(P, C, dt, WALK_V()); else turnTo(P, yawFacing(P.pos, C.pos), dt); } },
  // (both with bows)
  duel: { clone: "bow", archer: true, move: SCENARIOS.still },
  // (choosing: by the racks, its sword in hand and its bow on its rack;
  // you stand off or keep away)
  rackstill: { clone: "sword", rackside: true, move: SCENARIOS.still },
  rackaway: { clone: "sword", rackside: true, move: (P, C, t, dt) => { if (Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < 9) away(P, C, dt, WALK_V()); else turnTo(P, yawFacing(P.pos, C.pos), dt); } },
  rackrun: { clone: "sword", rackside: true, move: SCENARIOS.runaway },
};
// (weather, slice 8) the weather table's own player scripts (not in the default table)
const WEATHER_MOVES = {
  // (weather, slice 8: the player runs off for 4 s, back turned, then
  // stands still facing away (`hide`), or runs off and then walks across
  // for 5 s (`hidecross`): out of sight at night, its prints left in the snow)
  hide: (P, C, t, dt) => { if (t < 4000) away(P, C, dt, Move.C.sv_maxspeed); },
  hidecross: (P, C, t, dt) => {
    if (t < 4000) away(P, C, dt, Move.C.sv_maxspeed);
    else if (t < 9000) { const v = Move.C.sv_maxspeed * Move.C.WALK * SIM_PLAYER_PACE, lim = 10; P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + v * dt * (P.pos[0] > 0 ? -1 : 1) * (P.crossSign || (P.crossSign = P.pos[0] > 0 ? 1 : -1)))); }
  },
};
// The scenarios each DUEL_SIM_BOW runs.
export const BOW_RUNS = { clone: ["still", "walkin", "runin", "across", "roundin", "kitein", "inaway"], player: ["archer", "archerround", "archerback"], both: ["duel"], choose: ["rackstill", "rackaway", "rackrun"] };
// (throwing, slice 2) The throwing duels: each { clone (a LOADOUTS or
// THROW_LOADOUTS name), stowed (a weapon it has stowed), move (the
// player's script), thrower (the player throws: its weapon, "spear" or
// "dagger"), shield (the player's left hand, raised mid all the while),
// start (m apart) }.
export const THROW_LOADOUTS = { "sword+dagger": [["right", "broadsword"], ["left", "dagger"]] };
// (keeping away: it walks off, back turned, while the clone is within KEEP_M; else it faces it)
const KEEP_M = 8;
const keepAway = (P, C, t, dt) => { if (Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < KEEP_M) away(P, C, dt, WALK_V()); else turnTo(P, yawFacing(P.pos, C.pos), dt); };
// (the scripted thrower: a fresh thing in hand this long after a throw, so many in all)
const THROWER_GAP_MS = 1500, THROWER_SUPPLY = 8;
export const THROW_SCENARIOS = {
  // (the clone throws: you keep away at a walk or at a run (off while it is
  // within KEEP_M), run all the while, or stand)
  spear: { clone: "spear", move: keepAway },
  spearrun: { clone: "spear", move: SCENARIOS.runaway },
  spearkeep: { clone: "spear", move: (P, C, t, dt) => { if (Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < KEEP_M) away(P, C, dt, Move.C.sv_maxspeed); else turnTo(P, yawFacing(P.pos, C.pos), dt); } },
  spearstill: { clone: "spear", move: SCENARIOS.still, start: 8 },
  spearround: { clone: "spear", shield: "round-shield", move: keepAway },
  dagger: { clone: "sword+dagger", move: keepAway },
  stowed: { clone: "sword", stowed: "mace", move: keepAway },
  // (you throw: you stand, or back away between throws; daggers; at its shield)
  you: { clone: "sword", thrower: "spear", move: SCENARIOS.still },
  youback: { clone: "sword", thrower: "spear", move: (P, C, t, dt) => { if (P.thrower.wind === null && Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < KEEP_M) away(P, C, dt, WALK_V()); else turnTo(P, yawFacing(P.pos, C.pos), dt); } },
  youdagger: { clone: "sword", thrower: "dagger", move: SCENARIOS.still },
  youround: { clone: "sword+round", thrower: "spear", move: SCENARIOS.still },
  // (both: its spear against your spears, you keeping still)
  both: { clone: "spear", thrower: "spear", move: SCENARIOS.still },
};
// The scenarios each DUEL_SIM_THROW runs.
export const THROW_RUNS = { clone: ["spear", "spearkeep", "spearrun", "spearstill", "spearround", "dagger", "stowed"], player: ["you", "youback", "youdagger", "youround"], both: ["both"] };
// The anatomy part an arrow meeting capsule `part` at height `y` lodges in (game/src/anatomy.rs's ids).
const ARROW_PART = { head: 0, torso: 1, "left-arm": 4, "right-arm": 8, "left-leg": 12, "right-leg": 14 };
// Where segment a → b (world, m) first meets the body standing at `pos`
// facing `yaw` (its capsules, BODY), and its raised shield (`shield`: a
// board 0.35 m before its chest, round 0.3 m across its middle, a kite 0.3
// by 0.5): { what: "shield" | part, at } or null.
function arrowMeets(a, b, pos, yaw, shield) {
  const F = [-Math.sin(yaw), -Math.cos(yaw)], R = [Math.cos(yaw), -Math.sin(yaw)];
  if (shield) {
    const c = [pos[0] + F[0] * 0.35, 1.15, pos[2] + F[1] * 0.35];
    const sa = (a[0] - c[0]) * F[0] + (a[2] - c[2]) * F[1], sb = (b[0] - c[0]) * F[0] + (b[2] - c[2]) * F[1];
    if (sa > 0 && sb <= 0) {
      const u = sa / (sa - sb), q = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u);
      const lat = (q[0] - c[0]) * R[0] + (q[2] - c[2]) * R[1], up = q[1] - c[1];
      const kite = shield === "kite-shield", w = 0.3, h = kite ? 0.5 : 0.3;
      if ((lat / w) ** 2 + (up / h) ** 2 <= 1) return { what: "shield", at: q };
    }
  }
  let best = null;
  for (const cap of BODY) {
    const A = [pos[0] + R[0] * cap.a[0], cap.a[1], pos[2] + R[1] * cap.a[0]], B = [pos[0] + R[0] * cap.b[0], cap.b[1], pos[2] + R[1] * cap.b[0]];
    const m = Live.closest(a, b, A, B);
    if (m.d <= cap.r && (!best || m.ta < best.ta)) best = { what: cap.part, ta: m.ta, at: [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * m.ta) };
  }
  return best;
}

// (slice 3b) the suit each scenario's player wears (none elsewhere)
const SUITED = { rackplate: 3, rackheavy: 4 };
// The part (Blade.PARTS' names) of the capsule `part` met at height `y` (m).
function partMet(part, y) {
  if (part === "head") return "head";
  if (part === "torso") return y >= 1.45 ? "neck" : y < 1.0 ? "hips" : "chest";
  const side = part.startsWith("left") ? "left" : "right";
  if (part.endsWith("arm")) return y > 1.2 ? `${side}-arm` : `${side}-forearm`;
  return y > 0.55 ? `${side}-leg` : y > 0.12 ? `${side}-knee` : `${side}-foot`;
}

// (fix-ups 3) Where on a standing body a landed blow met it, by the
// height of the blade's nearest point (m): the head, the body, the thighs,
// the knees, the shins.
export const whereOn = (y) => (y >= 1.5 ? "head" : y >= 0.9 ? "body" : y >= 0.58 ? "thigh" : y >= 0.4 ? "knee" : "shin");

// Where a scenario starts the two (slice 5's by the walls): { P, C } [x, z];
// any other: the player at the middle and the clone `start` m along +z.
const PLACES = {
  wallback: (start) => ({ P: [0, -11.2], C: [0, -11.2 + start] }),
  wallside: (start) => ({ P: [11.5, 0], C: [11.0, start] }),
  corner: (start) => ({ P: [11.4, -11.4], C: [11.4 - start * 0.7, -11.4 + start * 0.7] }),
  pinned: (start) => ({ P: [0, 11.0 - start], C: [0, 11.0] }),
};

// The player's body as capsules (a 1.8 m body, Blade.PARTS' heights): each
// [lateral m to its right, height m] at both ends, and a radius; its sword
// arm hangs forward of the hip as the carried guard does.
export const BODY = [
  { part: "torso", a: [0, 0.9], b: [0, 1.45], r: 0.17 },
  { part: "head", a: [0, 1.58], b: [0, 1.72], r: 0.11 },
  { part: "left-leg", a: [-0.1, 0.08], b: [-0.1, 0.85], r: 0.08 },
  { part: "right-leg", a: [0.1, 0.08], b: [0.1, 0.85], r: 0.08 },
  { part: "left-arm", a: [-0.2, 1.42], b: [-0.28, 1.0], r: 0.06 },
  { part: "right-arm", a: [0.2, 1.42], b: [0.28, 1.0], r: 0.06 },
];
// How near the blade p0-p1 (the clone's frame) comes to a body part's
// surface, the body standing at `at` (clone frame [x, z]) with its right
// `R` (clone frame [x, z]): { d (m; <= 0 touches), part, y }
export function bladeToBody(p0, p1, at, R) {
  let best = { d: Infinity, part: null, y: 0 };
  for (const c of BODY) {
    const A = [at[0] + R[0] * c.a[0], c.a[1], at[1] + R[1] * c.a[0]], B = [at[0] + R[0] * c.b[0], c.b[1], at[1] + R[1] * c.b[0]];
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, p = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
      const q = [p[0] - A[0], p[1] - A[1], p[2] - A[2]], u = dd > 0 ? Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / dd)) : 0;
      const h = Math.hypot(q[0] - u * d[0], q[1] - u * d[1], q[2] - u * d[2]) - c.r;
      if (h < best.d) best = { d: h, part: c.part, y: p[1], side: c.a[0] };
    }
  }
  return best;
}

// (stats and builds, slice 1) `build`: the clone's figures ({ frame,
// muscle, fat, endurance, speed, weight }, the server's figures frame;
// none: the default body), as main.js has them: its arm's push (Live.push),
// its swings' timing (Weapons.setSwing), its wind (Wind.setEndurance) and
// its feet (Move.burden). BUILDS: the six named bodies (build.rs NAMED,
// weights from build::build_weight_g).
export const BUILDS = {
  default: null,
  slight: { frame: 850, muscle: 600, fat: 500, endurance: 1300, speed: 1120, weight: 59793 },
  emaciated: { frame: 1000, muscle: 300, fat: 50, endurance: 700, speed: 1150, weight: 63320 },
  muscled: { frame: 1000, muscle: 2000, fat: 500, endurance: 1150, speed: 1060, weight: 79102 },
  herculean: { frame: 1200, muscle: 11000, fat: 500, endurance: 800, speed: 950, weight: 148808 },
  pudgy: { frame: 1200, muscle: 1000, fat: 2000, endurance: 750, speed: 880, weight: 108345 },
};
let SIM_MUSCLE = 1000;
// (stats and builds 2) the player's build (`playerBuild`, BUILDS' shape):
// its scripted walk and run × its pace (Move.pace: speed × the legs'
// drive), its live weapon's push and its hold in a meeting by its muscle.
// None: the default body, exactly as before.
let SIM_PLAYER_PACE = 1, SIM_PLAYER_MUSCLE = 1000;
export function simulate({ loadout = "sword", scenario = "still", seed = 1, seconds = 40, knobs = {}, start = 3.5, trace = false, nearPlayers = false, racks = 2, fall = FALLS[(seed - 1) % FALLS.length], build = null, playerBuild = null, suit = SUITED[scenario] || 0, bow = null, throwing = null, arena = null, kind = null, creature = null, light: light0 = SIM_LIGHT, weather = SIM_WEATHER } = {}) {
  const K = { ...KNOBS, ...knobs };
  // (weather, slice 8: the weather it reads, and its knobs, K.wits: tuning values, { "clone.weather": 0 } for a before)
  const light = weather && weather.light ? (typeof weather.light === "object" ? weather.light : LIGHTS[weather.light]) : light0; // (weather, slice 9: a drawn run's light is its own)
  const WK = WeatherMind.knobs(K.wits || {}), wits = WeatherMind.create();
  const simCold = weather && weather.chill ? weather.chill : SIM_COLD;
  const signs = [];
  let signFrom = null;
  const wtally = { doing: {}, refound: null, lostAt: null, dashes: 0, runS: 0 };
  // (L4: the light and the air the clone sees the player by; null: plain day)
  const sky = light ? Sky.at(light.hour) : null, simAir = Air.setFog(Air.make(), light && light.fog ? light.fog : 0);
  const simFog = light && light.banks ? Object.assign(Fog.make(), { share: light.fog }) : null;
  let fogNow = null;
  const lookOf = (now) => {
    if (!light) return undefined;
    const eye = [C.pos[0], C.pos[1] + 1.6, C.pos[2]], chest = [P.pos[0], P.pos[1] + (P.down ? 0.3 : 1.2), P.pos[2]];
    if (simFog) {
      Fog.frame(simFog, light.fog * 1000, now / 1000, null, fogNow === null ? 0 : (now - fogNow) / 1000, Fog.DEFAULTS);
      fogNow = now;
      Air.setFog(simAir, Fog.amount(simFog));
      Air.setFogShape(simAir, Fog.shape(simFog, Fog.DEFAULTS), eye);
    }
    const flames = light.torch === "player" ? [{ p: [P.pos[0] + 0.3, P.pos[1] + 1.5, P.pos[2]], color: TORCH_LIGHT, reach: TORCH_REACH }] : light.torch === "clone" ? [{ p: [C.pos[0] + 0.3, C.pos[1] + 1.5, C.pos[2]], color: TORCH_LIGHT, reach: TORCH_REACH }] : [];
    const L = Sight.lightOn(sky, flames, chest, light.shadow ? 0 : 1, 0, Sight.DEFAULTS);
    return Sight.seen({ through: Air.through(simAir, eye, chest), light: L, d: Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]), dazzled: light.torch === "clone", full: Sight.adapted(sky) }, Sight.DEFAULTS);
  };
  // (weather, slice 8: the same measure from `eye` to any point `p`: a print on the ground)
  const lookAt = (eye, p) => {
    if (!light) return 1;
    const L = Sight.lightOn(sky, [], p, light.shadow ? 0 : 1, 0, Sight.DEFAULTS);
    return Sight.seen({ through: Air.through(simAir, eye, p), light: L, d: Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]), dazzled: light.torch === "clone", full: Sight.adapted(sky) }, Sight.DEFAULTS);
  };
  // (creatures, slice 5: `kind` a kind's name; its flags (Creature.mind)
  // on the clone's view and its hazard layer, as main.js gives them; a
  // man's and an orc's are today's. `creature` (CREATURE_ROWS'): its
  // stand-ins, { posture (Down's: 1 on a knee, 7 crawling, held all the
  // while), disarm (no hand grasps, nothing held), blind (its eyes gone:
  // Senses' blind rule), noise (the player's steps and swings heard at
  // Noise.KINDS' reaches), oilS (its oil running from full to dry over
  // this many s: its pace by Creature.slowOf, stopped dry), jam ("elbow":
  // its right hand gone, its sword dropped at its feet; "knee": on one
  // knee) })
  const KIND_ID = { man: 0, woman: 0, orc: 1, undead: 2, skeleton: 3, automaton: 4 };
  const kindFlags = kind && Object.hasOwn(KIND_ID, kind) ? Creature.mind(KIND_ID[kind]) : null;
  const cr = creature || {};
  const crx = { modes: {}, blind: { turns: 0, swings: 0, heard: 0 }, oil: { blows: new Array(10).fill(0), dist: new Array(10).fill(0), frames: new Array(10).fill(0), seizedS: null }, took: null, firstNear: null };
  // (the arena, slice 3: an ARENA_SCENARIOS entry plays in the arena: its
  // racks by the plan's anchors, both bodies on its heights, the clone's
  // goals by its way, Nav, as main.js; put back to the old room after)
  const AR = arena ? arenaPlace(!!arena.fresh, arena.place || null) : null;
  if (AR) Place.use(AR.b);
  // (hazards, slice 5: the scenario's fire, the mechanisms afresh, the
  // clone's hazard knobs (arena.knobs: clone.hazards 0 for a before), its
  // memory, whether its kit floats; `hz` the tally)
  const HK = Hazard.knobs(arena && arena.knobs ? arena.knobs : {}), hst = Hazard.create();
  // (solid bodies, slice 5: the minds push, Brink, as main.js: its knobs
  // (arena.knobs: clone.edge_pm 0 for a before), its memory, its `pushy`
  // for the next frame's feet and gear; `eg` the tally: a blow landed with
  // a drop behind you within clone.edge_drive_mm, your falls past one, its
  // own time with its back near one; arena.shove (m/s): a landed blow's
  // shove on you, modelled (no server here), more for a thrust or a heavy)
  const BKN = Brink.knobs(arena && arena.knobs ? arena.knobs : {}), bst5 = Brink.create();
  let cPushy = 0, cPress = false;
  const eg = { landed: 0, toEdge: 0, youFell: 0, fellAt: null, backS: 0, kinds: {}, lowY: Infinity };
  let cFloats = !(arena && arena.floats === false), cAflame = !!(arena && arena.aflame);
  // (the readout and bodies, slice 5: the armour kinds it wears that sink
  // it (arena.plate: how many kinds it takes off before it floats, the
  // server's strap test's measure) and its strap under way, ms, at
  // armour.strap_ms a kind with both hands, as Doll.strapFrame's)
  let cPlate = arena && Number.isInteger(arena.plate) ? arena.plate : 0, cStrapMs = 0;
  const STRAP_MS = 2000;
  // (the readout and bodies, slice 2: the clone's state on the ground,
  // Down, as main.js asks it; the fire's rule for a lying, rolling body as
  // the server's: `fire.roll_ms` of lying, a roll counting `fire.roll_pm`)
  const cDown = Down.create(), DK = { ...Down.DEFAULTS }, FIRE_ROLL_MS = 3000, FIRE_ROLL_PM = 2;
  let cLyingMs = 0, cRollDir = null;
  const hz = { rolls: 0, rolledOut: null, time: {}, smokeS: 0, thickS: 0, smokeOut: null, deepS: 0, underS: 0, outS: null, breathless: 0, dropped: 0, shed: 0, afloatS: null, says: {}, cut: null, fell: null, struck: null, used: null, caught: null, tries: 0, chances: [], swimS: 0 };
  if (AR) {
    AR.mech = Mech.make(AR.b);
    AR.fire = Fire.make();
    if (arena.fire) Fire.set(AR.fire, arena.fire(AR.b));
  }
  // (the bow, slice 4: a bow duel, BOW_SCENARIOS[scenario])
  const BS = bow ? BOW_SCENARIOS[scenario] : null;
  if (BS) { loadout = BS.clone === "bow" ? "sword" : BS.clone; }
  // (throwing, slice 2: a throwing duel, THROW_SCENARIOS[scenario])
  const TS = throwing ? THROW_SCENARIOS[scenario] : null;
  if (TS) loadout = TS.clone;
  SIM_PLAYER_PACE = playerBuild ? Move.pace(playerBuild) : 1;
  SIM_PLAYER_MUSCLE = playerBuild ? playerBuild.muscle : 1000;
  SIM_MUSCLE = build ? build.muscle : 1000;
  Weapons.setMuscle(CLONE, SIM_MUSCLE);
  Weapons.setSwing(CLONE, build ? Math.floor(Math.sqrt(build.muscle * 1000)) : 1000);
  const rng = lcg(seed * 7919 + 13);
  const holds = holdsOf(BS && BS.clone === "bow" ? BOW_LOADOUT : LOADOUTS[loadout] || STRONG_LOADOUTS[loadout] || THROW_LOADOUTS[loadout]);
  // (stage 3E-5: the racks as a fresh arena has them, the player's against
  // the −z wall, the clone's on the +z; the rackside scenarios fight in the
  // arena's own layout, the player at the middle, the clone between them
  // and its own rack, or with `nearPlayers` (the slice-8 layout) in front of the player's)
  const rackside = BS ? !!BS.rackside : scenario === "rackguard" || scenario === "rackswap" || scenario === "rackplate" || scenario === "rackheavy";
  const suits = suit > 0 ? Blade.suitPieces(suit) : null; // (slice 3b: the player's pieces)
  const rack = new Map([...Rack.SPAWN()].filter(([p]) => (racks > 1 || p < Rack.PER) && !Rack.isFire(p)) /* (hazards, slice 3: the torches and pots are not the clone's rack) */.map(([p, v]) => [p, v && { ...v, item: v.item + 200 }]));
  const places = new Map(Rack.places().map((p) => [p.place, p.pos]));
  // (the bow, slice 4: its own bow, place 37, marked `bow`; the player's, 36, not its to take, as main.js)
  const rackList = () => [...rack].filter(([p, v]) => v && !(SIM_BOW && p === 2 * Rack.ROW)).map(([place, v]) => ({ place, item: v.item, weapon: v.weapon, row: ARMS.weapons[v.weapon] || null, pos: places.get(place), ...(ARMS.bows && ARMS.bows[v.weapon] ? { bow: true } : {}) }));
  // (throwing, slice 3: a bow lying on the floor, as main.js lists it for Gear)
  const floorBows = () => [...floor].filter(([, it]) => ARMS.bows && ARMS.bows[it.weapon]).map(([id, it]) => ({ place: `floor:${id}`, floor: id, item: id, weapon: it.weapon, row: ARMS.weapons[it.weapon] || null, pos: it.at, bow: true }));
  let stowed = BS && BS.clone === "bow" ? { item: 12, weapon: "broadsword" } : TS && TS.stowed ? { item: 13, weapon: TS.stowed } : null; const acts = []; // (the server modelled: a line's effect, due at `at`)
  const kit = Gear.create(); // (its gear's memory: `gear` below is Ward's)
  // (the armour stand, slice 2: its stand full, itself bare; Dress's memory)
  const dress = Dress.create(), cWorn = new Array(16).fill(0), cHanging = [];
  for (const s of [1, 2, 3, 4]) for (let p = 0; p < 16; p++) if (Blade.stuffOf(s, p) !== "none") cHanging.push({ suit: s, piece: p });
  const dst = { lines: 0, firstTake: null, backAt: [] };
  const gst = { lines: [], takes: 0, blowsDown: 0, landedDown: 0, partsDown: {}, shoveMet: 0, shoveMissed: 0, openBlows: 0, openLanded: 0 };
  const worn = loadout === "gloves";
  const dt = 1 / 60, frameMs = 1000 / 60;
  const P = { pos: [0, 0, rackside && nearPlayers ? 2 : 0], yaw: 0, swing: null, guard: null, weapon: "broadsword", openUntil: -Infinity, down: false };
  const C = Clone.create();
  C.pos = rackside && nearPlayers ? [0, 0, 2 - start] : [0, 0, start];
  C.yaw = rackside && nearPlayers ? Math.PI : 0; // facing the player (−z; near the player's rack +z)
  if (PLACES[scenario]) {
    const pl = PLACES[scenario](start);
    P.pos = [pl.P[0], 0, pl.P[1]]; C.pos = [pl.C[0], 0, pl.C[1]];
    C.yaw = yawFacing(C.pos, P.pos);
  }
  if (AR) { P.pos = arena.P.slice(); C.pos = arena.C.slice(); C.yaw = yawFacing(C.pos, P.pos); }
  const cFeet = { pos: C.pos, vy: 0, air: false }, pFeet = { pos: P.pos, vy: 0, air: false }, cRouter = Nav.router(), pRouter = Nav.router();
  const ast = { tookS: null, meetS: null, meetAt: null, maxY: -Infinity, routedS: 0, jumps: 0, drops: [], airFrom: null, walkFrame: 0 };
  P.yaw = yawFacing(P.pos, C.pos);
  const fc = Bout.fighter(CLONE, PLAYER);
  const wind = Wind.setEndurance(Wind.create(), build ? build.endurance : 1000);
  const coldSt = Cold.stages(simCold), coldC = Cold.make();
  if (simCold > 0) Cold.shrink(wind, coldSt);
  // (weather, slice 8: its temper with the weather, as main.js's weatherTemper; a man unless `kind`)
  if (weather && WK.on) K.bold = Math.min(1, Math.max(0, K.bold + WeatherMind.temper(kind || "man", { fog: light && light.fog ? light.fog : 0, snow: weather.trail ? 0.3 : 0 }, coldSt.shiver, WK)));
  // (creatures 5: a kind that never tires, as main.js's Wind.setTireless)
  if (kind && Object.hasOwn(KIND_ID, kind) && Creature.row(KIND_ID[kind]).tires === false) Wind.setTireless(wind, true);
  let mind = Mind.rested(0, K, rng);
  const feet = Feet.create(), senses = Senses.create(), ward = Ward.create(), pace = Pace.create();
  const guard = { up: false, upAt: -Infinity, downAt: -Infinity, risen: 0 };
  let mindSwing = null, primed = false, dashOrder = null, paid = 0;
  const wst = { sum: 0, min: Infinity, gasps: 0, gasping: false, gaspMs: 0 }; // (slice 4: how winded it gets)
  const st = { frames: 0, blows: 0, landed: 0, guarded: 0, missed: 0, turned: 0, aimed: {}, where: {}, firstBlowAt: null, firstLandAt: null, firstInReachAt: null, modes: {}, guardMs: 0, says: {}, why: {}, couldMs: 0, gaps: [], dist: [], misses: [], log: [] };
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const self = (now) => ({ pos: C.pos, yaw: C.yaw, posture: Number.isInteger(cr.posture) ? cr.posture : 0, caps: null, holds, arms: ARMS, radius: Move.BODY_RADIUS, wind: wind.wind, capacity: wind.capacity, body: null, kind: kindFlags });
  const pswing = (now) => (P.swing && now - P.swing.t0 < P.swing.windup + P.swing.active + P.swing.recover ? P.swing : null);
  let lastBlowAt = null;
  // (stats and builds, 1b: the clone's arm holds a met weapon by √ of its
  // push, as the server's defence; the player's is the default's)
  const pLive = Object.assign(liveRec(), playerBuild ? { armPm: Math.floor(Math.sqrt(playerBuild.muscle * 1000)) } : {}), cLive = Object.assign(liveRec(), build ? { armPm: Math.floor(Math.sqrt(build.muscle * 1000)) } : {}), live = { onClone: { n: 0, hurt: 0, moving: 0 }, onPlayer: { n: 0, hurt: 0, moving: 0 }, waryS: 0, met: { n: 0, stopped: 0, through: 0 } };
  const meetTr = Live.tracker();
  // (slice 5: the walls and the floor: its swings stopped there, its points
  // stuck, its care by a wall after a stop that met no one: Live.shyGoal)
  const walls = { swingStops: 0, swingStuck: 0, shy: 0, wallMet: 0, stuck: 0, stuckMs: 0 };
  let shy = null;
  let pPrev = null, cPrev = null;
  let pBlade = null, cMovedAt = C.pos.slice();
  // ---- (the bow, slice 4) its state: the arrows (Net's shape: arrow →
  // { kind "quiver" | "stuck" | "lodged" | "flying" | "shield", … }), the
  // clone's bow on its back, the flights, the scripted archer, the tally ----
  const AK = { ...Archer.knobs({}), ...(K.archer === 0 ? { on: false } : {}), ...(Number.isFinite(K.aimMrad) ? { aimRad: K.aimMrad / 1000 } : {}) };
  const BK = Bow.knobs({}), dragC = Bow.dragPerM(BK, Bow.REF_KG || 0.064), CBOW = 10, PBOW = 95;
  const arrows = new Map(), flights = [];
  let back = null; // (the clone's bow on its back: its holds entry)
  const arch = Archer.create();
  const bst = { shots: { clone: 0, player: 0 }, hits: { clone: {}, player: {} }, shield: { clone: 0, player: 0 }, room: { clone: 0, player: 0 }, felled: { clone: null, player: null }, legsAt: { clone: null, player: null }, reached: null, distSum: 0, distN: 0, distMin: Infinity, distMax: 0, changes: [], fetched: 0, pulled: 0, struckAt: -Infinity, struckSeen: -Infinity, bowAt: null, took: null,
    // (throwing, slice 3: its bow thrown, at what distance, what it did, its stowed weapon drawn, the bow taken up again from the floor and the arrows it carried put back in it, its shots after)
    thrown: [], thrownHits: {}, drew: 0, retook: [], refilled: 0, shotsAfter: 0 };
  if (BS) {
    if (BS.clone === "bow") for (let i = 0; i < Bow.QUIVER; i++) arrows.set(1000 + i, { kind: "quiver", bow: CBOW, slot: i });
    if (BS.archer) {
      P.archer = { draw: null, readyAt: 0 };
      P.weapon = "bow";
      holds.set(`${PLAYER}:1`, { item: PBOW, weapon: "bow" }); holds.set(`${PLAYER}:0`, { item: PBOW, weapon: "bow" });
      for (let i = 0; i < Bow.QUIVER; i++) arrows.set(2000 + i, { kind: "quiver", bow: PBOW, slot: i });
    }
    if (BS.shield) holds.set(`${PLAYER}:0`, { item: 96, weapon: BS.shield });
    if (BS.start) { C.pos = [0, 0, BS.start]; }
  }
  // ---- (throwing, slice 2) its state: the things thrown and flying, those
  // lying or stuck on the floor (item → { weapon, at (m), stuck }), each
  // thrown item's weapon, the clone's wind-up (Thrower's ctx.winding), the
  // scripted thrower, the tally ----
  const TK = Throw.knobs({}), TRK = { ...Thrower.knobs({}), ...(K.thrower === 0 ? { on: false } : {}) };
  const thr = Thrower.create();
  const hurls = [], floor = new Map(), thrownWeapon = new Map();
  let cWind = null, nextThrown = 600;
  const tst = { throws: { clone: 0, player: 0 }, hits: { clone: {}, player: {} }, leads: { clone: {}, player: {} }, shield: { clone: 0, player: 0 }, room: { clone: { lying: 0, stuck: 0 }, player: { lying: 0, stuck: 0 } }, lodged: { clone: 0, player: 0 }, felled: { clone: null, player: null }, legsAt: { clone: null, player: null }, pulled: 0, picked: 0, drawn: 0, firstThrow: null, struckSeen: -Infinity, at: [] };
  const hurl = (by, item, weapon, from, v, now) => {
    const row = ARMS.weapons[weapon];
    hurls.push({ by, item, weapon, row, f: Throw.start(row, THROWS[weapon], from, v), born: now, done: false });
    thrownWeapon.set(item, weapon);
    tst.throws[by === CLONE ? "clone" : "player"]++;
    if (by === CLONE && tst.firstThrow === null) tst.firstThrow = now / 1000;
    if (by === CLONE) tst.at.push(Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]));
  };
  if (TS) {
    if (TS.thrower) {
      P.weapon = TS.thrower;
      holds.set(`${PLAYER}:1`, { item: 91, weapon: TS.thrower });
      P.thrower = { wind: null, readyAt: 0, left: THROWER_SUPPLY };
    }
    if (TS.shield) holds.set(`${PLAYER}:0`, { item: 96, weapon: TS.shield });
    if (TS.start) C.pos = [0, 0, TS.start];
  }
  const quiverOf = (bowItem) => Bow.quiver(arrows, bowItem).map((q) => q.arrow);
  // the change-over as the server has it (rack::stow / rack::draw, the bow's place on the back)
  const changeOver = () => {
    if (Bow.held(holds, ARMS, CLONE)) {
      back = holds.get(`${CLONE}:1`); holds.delete(`${CLONE}:1`); holds.delete(`${CLONE}:0`);
      if (stowed) { holds.set(`${CLONE}:1`, stowed); stowed = null; }
    } else if (back) {
      const r = holds.get(`${CLONE}:1`);
      if (r) { stowed = r; holds.delete(`${CLONE}:1`); }
      holds.set(`${CLONE}:1`, back); holds.set(`${CLONE}:0`, back); back = null;
    }
  };
  // an arrow loosed by `by` from `from` at `v`
  const loose = (by, arrow, from, v, now) => { arrows.set(arrow, { kind: "flying" }); flights.push({ arrow, by, s: { p: from.slice(), v: v.slice() }, born: now }); bst.shots[by === CLONE ? "clone" : "player"]++; };
  // (creatures 5: disarmed, its hands gone; a jammed elbow drops its sword at its feet)
  if (cr.disarm) { holds.delete(`${CLONE}:0`); holds.delete(`${CLONE}:1`); fc.grasp.left = false; fc.grasp.right = false; }
  if (cr.jam === "elbow") { const w = holds.get(`${CLONE}:1`); holds.delete(`${CLONE}:1`); fc.grasp.right = false; if (w) floor.set(800, { weapon: w.weapon, at: [C.pos[0] + 0.35, 0, C.pos[2] + 0.2] }); }
  let heardStepAt = P.pos.slice(), heardSwing = null;
  let cVel = [0, 0], cPrevPos = C.pos.slice();
  const partWas = { C: null, P: null }; // (solid bodies, slice 1: where each was when last parted)
  const cVelSeen = [[0, 0]];
  for (let fr = 0; fr < seconds * 60; fr++) {
    const now = fr * frameMs;
    // (creatures 5: what is left of an automaton's oil, per mille; its tenth used)
    const oilPm = cr.oilS ? Math.max(0, 1000 * (1 - now / (cr.oilS * 1000))) : null, tenth = oilPm === null ? -1 : Math.min(9, Math.floor((1000 - oilPm) / 100));
    if (oilPm === 0 && crx.oil.seizedS === null) crx.oil.seizedS = now / 1000;
    if (AR) {
      // (the arena: the player walks its scripted way over the place, Nav)
      const pFrom = P.pos.slice();
      arena.move(P, C, now, dt, (to, v) => {
        const r = Nav.route(pRouter, AR.nav, P.pos, to, { ...NAV_OPTS(), maxDrop: SAFE_DROP }, now);
        if (!r.goal) return r;
        const dx = r.goal[0] - P.pos[0], dz = r.goal[1] - P.pos[2], dd = Math.hypot(dx, dz), m = Math.min(dd, v * dt);
        if (dd > 1e-6) { P.pos[0] += (dx / dd) * m; P.pos[2] += (dz / dd) * m; }
        return r;
      });
      Nav.stepBody(pFeet, AR.b, pFrom, dt, !!P.jump, WET_OPTS(AR));
      P.jump = false;
      // (solid bodies, slice 5: you fell off an edge, Brink's drop)
      if (eg.fellAt === null && P.pos[1] < arena.P[1] - Brink.DEFAULTS.dropM) { eg.fellAt = now / 1000; eg.youFell = 1; }
      // (hazards, slice 5: the mechanisms where they are this frame, for
      // both bodies, as main.js's mechFrame: the map told where a part
      // started or stopped; a body caught counted)
      const mr = Mech.step(AR.mech, now, [{ id: PLAYER, p: P.pos, hull: 0.4, height: Move.C.HEIGHT, stuck: null }, { id: CLONE, p: C.pos, hull: 0.4, height: Move.C.HEIGHT, stuck: null }]);
      for (const a of mr.touched) Nav.touch(AR.nav, a[0], a[1], a[2], a[3]);
      if (!AR.nav.done) Nav.grow(AR.nav);
      for (const c of mr.caught) if (c.body === PLAYER && hz.caught === null) hz.caught = { at: now / 1000, mech: AR.b.plan.mechs[c.mech].name };
    } else (BS ? BS.move : TS ? TS.move : SCENARIOS[scenario] || CREATURE_MOVES[scenario] || WEATHER_MOVES[scenario])(P, C, now, dt);
    const ps = pswing(now);
    if (holds.get(`${PLAYER}:1`).weapon !== P.weapon) holds.set(`${PLAYER}:1`, { item: 91, weapon: P.weapon });
    if (P.shield && !holds.get(`${PLAYER}:0`)) holds.set(`${PLAYER}:0`, { item: 92, weapon: P.shield }); // (fix-ups 3: a shield in its left hand)
    if ((BS && BS.shield) || (TS && TS.shield)) P.guard = 0; // (the bow, slice 4: its shield raised mid all the while)
    for (let i = acts.length - 1; i >= 0; i--) if (now >= acts[i].at) { acts[i].run(); acts.splice(i, 1); }
    // (a lying player: its own body settled crumpled, read as main.js reads
    // it: the middle of its voxels, its head bone, its top and chest; see
    // lying-body.mjs. Standing: a 1.8 m body's.)
    const lie = P.down ? placeLying(lying(fall), P.pos, P.yaw) : null;
    const you = {
      // (the arena, slice 3: from where its feet are: 0 in the old room)
      ...(lie || { chest: P.pos[1] + 1.3, top: P.pos[1] + 1.8, centre: [P.pos[0], P.pos[1] + 0.95, P.pos[2]], head: [P.pos[0], P.pos[1] + 1.65, P.pos[2]] }),
      pos: P.pos.slice(), posture: P.down ? Clone.CRUMPLED : 0, caps: null, id: PLAYER, yaw: P.yaw, swinging: !!ps, swing: Ward.seen(ps, now), radius: Move.BODY_RADIUS,
      look: { guard: P.down ? null : P.guard, opened: now < P.openUntil, ...(P.archer && P.archer.draw !== null ? { drawing: true } : {}), ...(P.thrower && P.thrower.wind !== null ? { winding: true } : {}), recovering: !!ps && Attack.phase(ps, now).stage === "recover", wounds: [], limp: null, eyeGone: null, breath: "easy", ...(suits ? { suit: suits } : {}) },
    };
    // (throwing, slice 2: the things lying or stuck on the floor are items it may take up)
    // (throwing, slice 3: and in bow duels, the bow it threw)
    const items = TS || BS || cr.jam ? [...floor].map(([id, it]) => ({ id, pos: it.at, row: ARMS.weapons[it.weapon] || null, rowId: it.weapon })) : [];
    const truth = Bout.view(fc, true, self(now), you, items, rig, rackside ? rack : null);
    if (!primed) { Senses.prime(senses, truth.other, now); Ward.reset(ward); Pace.reset(pace); primed = true; }
    // (creatures 5: headless, it hears the player's steps and swings, Noise.KINDS' reaches)
    if (cr.noise) {
      if (Math.hypot(P.pos[0] - heardStepAt[0], P.pos[2] - heardStepAt[2]) >= 0.6) { heardStepAt = P.pos.slice(); if (Senses.hear(senses, { kind: "step", pos: P.pos.slice(), reach: 2, t: now, by: PLAYER }, { id: CLONE, pos: C.pos }, K, rng)) crx.blind.heard++; }
      if (P.swing && P.swing !== heardSwing) { heardSwing = P.swing; if (Senses.hear(senses, { kind: "swing", pos: P.pos.slice(), reach: 2.5, t: now, by: PLAYER }, { id: CLONE, pos: C.pos }, K, rng)) crx.blind.heard++; }
    }
    const seen = Senses.perceive(senses, truth, cr.blind ? { left: 1, right: 1 } : { left: 0, right: 0 }, K, now, rng, lookOf(now));
    const fed = Feet.decide(feet, mind, seen, cPushy > 0 || cPress ? { ...Pace.knobs(K), pushy: cPushy, press: cPress } : Pace.knobs(K), now, rng);
    const steered = Senses.steer(senses, fed, seen, mind, now);
    const hs = Guard.hands(ARMS, holds, CLONE), rows = Weapons.items(holds, CLONE, ARMS).filter((e) => hs.includes(e.hand)).map((e) => ARMS.weapons[e.weapon]);
    const hand = seen.self.hand, light = Weapons.swingFor(ARMS, holds, CLONE, "light", hand) || Weapons.swingFor(ARMS, holds, CLONE, "light");
    const strength = Wind.strength(wind, now, Wind.DEFAULTS);
    const gear = {
      guards: hs.length > 0, shield: rows.some((r) => Weapons.style(r) === "shield"), lowers: Guard.swingLowers(ARMS, holds, CLONE, hand, worn),
      riseMs: Wind.raise(Guard.raiseMs(RAISE_MS, Guard.grams(ARMS, holds, CLONE), RAISE_G), strength, Wind.DEFAULTS),
      windowMs: rows.reduce((m, r) => Math.max(m, Number(r.parry_ms) > 0 ? Number(r.parry_ms) : PARRY_WINDOW), 0) || PARRY_WINDOW, restMs: PARRY_REST,
      up: guard.up, downAt: guard.up ? -Infinity : guard.downAt,
      own: light && light.def ? { windup: Number(light.def.windup_ms) || 0, active: Number(light.def.active_ms) || 0 } : null,
    };
    const warded = Ward.decide(ward, seen, steered, senses.belief, gear, K, now, rng);
    // (slice 4: its pace plans on its blows' real costs and its burdened dash, as main.js)
    const planSwing = (a) => {
      const h = a && (Weapons.swingFor(ARMS, holds, CLONE, a.kind, a.hand === "left" ? "left" : "right") || Weapons.swingFor(ARMS, holds, CLONE, a.kind));
      if (!h) return null;
      const mv = a.move || { fwd: 0, side: 0 }, style = Attack.style(h.row, h.grip);
      return { style, variant: Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: false }, style, a.kind), windPm: h.def && h.def.wind_pm };
    };
    const burdenNow = SIM_UNBURDENED ? Move.burden(null) : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build);
    const paced = Pace.decide(pace, seen, warded.decision, senses.belief, { guard: warded.guard, ward, wind: Wind.DEFAULTS, gasping: Wind.gasping(wind, now), ready: now >= mind.nextAt, crouchDrop: CROUCH.drop, crouchMs: CROUCH.ms, chargeMs: K.chargeMs, swing: planSwing, burden: burdenNow }, K, now, rng);
    // (stage 3E-5: its gear, over Pace; the lines it sends modelled below)
    const hd = (n) => { const e = holds.get(`${CLONE}:${n}`); return e ? { ...e, row: ARMS.weapons[e.weapon] || null } : null; };
    const R = hd(1), L = hd(0), wHand = R && R.row && !["shield", "fists"].includes(Weapons.style(R.row)) ? R : L;
    const youSeen = Math.hypot(senses.vel[0], senses.vel[1]);
    const gctx = {
      pushy: cPushy, // (solid bodies, slice 5)
      guard: paced.guard, mine: { right: R, left: L }, grip: R && L && R.item === L.item ? 2 : 1, stowed,
      rack: (rackside || AR ? rackList() : []).concat(BS ? floorBows() : []),
      blade: (w, h, g) => { const row = ARMS.weapons[w]; return row ? { row, style: Attack.style(row, g), grip: g, hand: h, rig } : null; },
      reach: (w, h, g) => { const row = ARMS.weapons[w]; return row ? Bout.reach(row, Attack.style(row, g), rig, g, h) : 0; },
      grips: (w) => Weapons.grips(ARMS, w, CLONE), speed: (SIM_UNBURDENED ? 1 : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build).step) * (Wind.gasping(wind, now) ? K.walk : RUN), youSpeed: Math.max(Move.C.sv_maxspeed * Move.C.WALK, youSeen || 0),
      you: P.weapon, swinging: !!fc.swing, pending: acts.length > 0, regearMs: K.regearMs,
      // (the bow, slice 4)
      bowHeld: !!Bow.held(holds, ARMS, CLONE), youBow: !!Bow.held(holds, ARMS, PLAYER), bowNear: AK.nearM, bowFar: AK.farM,
      // (the arena, slice 3: a new clone walks in to its rack first)
      ...(AR && arena.walkIn ? { walkIn: true } : {}),
    };
    // (the armour stand, slice 2: a new clone dresses at its stand first, Dress, as main.js)
    const prow = ARMS.weapons[P.weapon] || null;
    // (slice 3: a piece of its own destroyed by the scenario (C.lose: kinds): gone, not back on the stand)
    if (C.lose) { for (const k of C.lose) for (const p of Dress.KINDS[k]) cWorn[p] = 0; C.lose = null; }
    const dressed = Dress.decide(dress, seen, paced.decision, { worn: cWorn, hanging: cHanging, you: prow, youStyle: prow ? Attack.style(prow, Number(prow.hands) === 2 ? 2 : 1) : null, youMuscle: SIM_PLAYER_MUSCLE, youBow: gctx.youBow, swinging: !!fc.swing, struck: false, refused: false, speed: gctx.speed, youSpeed: gctx.youSpeed, wounds: 0, regearing: !!(kit.trip || kit.two) }, K, now);
    if (dress.phase === "back" && dress.from === now) dst.backAt.push(now / 1000); // (slice 3: when each trip back began)
    if (dressed.line) {
      dst.lines++;
      if (dst.firstTake === null) dst.firstTake = now / 1000;
      const [, , su, pi] = dressed.line.split(" ").map(Number), kind = Dress.KINDS.find((k) => k.includes(pi));
      acts.push({ at: now + 100, run: () => {
        for (const p of kind) {
          const i = cHanging.findIndex((h) => h.suit === su && h.piece === p);
          if (i < 0) continue;
          cHanging.splice(i, 1);
          if (cWorn[p]) cHanging.push({ suit: cWorn[p], piece: p });
          cWorn[p] = su;
        }
      } });
    }
    const geared = dressed.dressing ? { decision: dressed.decision, guard: false, line: null, say: dressed.say } : Gear.decide(kit, seen, paced.decision, gctx, K, now, rng);
    if (kit.judged && !gst.judged) gst.judged = { ...kit.judged, at: now / 1000 };
    if (geared.decision.take !== undefined && geared.decision.take !== null && !gst.took) gst.took = { place: geared.decision.take, at: now / 1000 };
    let d = geared.decision;
    // (the bow, slice 4: Archer over Gear, as main.js)
    let aOut = null, tOut = null;
    if (SIM_BOW || SIM_THROW) {
      const cBow = Bow.held(holds, ARMS, CLONE);
      const sMap = new Map(stowed ? [[CLONE, stowed]] : []), bMap = new Map(back ? [[CLONE, back]] : []);
      const struck = bst.struckAt > bst.struckSeen; bst.struckSeen = now;
      const actx = {
        gale: weather && weather.wind && WK.windLead ? weather.wind : null, // (weather, slice 8)
        guard: geared.guard, bow: cBow, onBack: !!back, stowed: stowed ? stowed.weapon : null, changeOver: Bow.changeOver(holds, sMap, bMap, ARMS, CLONE, "right"),
        quiver: quiverOf(cBow ? cBow.item : back ? back.item : CBOW), lying: [...arrows].filter(([, a]) => a.kind === "stuck").map(([arrow, a]) => ({ arrow, at: a.at.slice(0, 3).map((x) => x / 1000) })),
        pullable: Lodged.pullable(arrows, CLONE, { left: true, right: true }), hindered: Lodged.armHindered(arrows, CLONE), muscle: SIM_MUSCLE, bowK: BK, dragC, pullMs: 1500,
        wind: wind.wind, vel: [cVel[0], 0, cVel[1]], youBow: gctx.youBow, shield: gear.shield, youSpeed: gctx.youSpeed, youReach: Number.isFinite(seen.other.reach) ? seen.other.reach : 1,
        sees: !senses.belief || senses.belief.kind === "sees" || senses.belief.kind === "memory", swinging: !!fc.swing, wrapping: false, locked: false, struck,
        // (throwing, slice 3: as main.js)
        throwBow: !!cBow && TRK.on && !!ARMS.throws && !!ARMS.throws[cBow.weapon] && !!stowed && ["point", "tumble"].includes(ARMS.throws[stowed.weapon]),
      };
      aOut = Archer.decide(arch, seen, d, actx, AK, now, rng);
      d = aOut.decision;
      for (const line of aOut.lines) {
        const w = line.split(" ");
        if ((w[0] === "stow" || w[0] === "draw") && w[1] === "2") { bst.changes.push({ at: now / 1000, to: Bow.held(holds, ARMS, CLONE) ? (stowed ? stowed.weapon : "bare") : "bow" }); acts.push({ at: now + 500, run: changeOver }); }
        else if (w[0] === "fetch") acts.push({ at: now + 100, run: () => { const a = arrows.get(Number(w[2])); const bowItem = (Bow.held(holds, ARMS, CLONE) || {}).item ?? (back && back.item); if (a && a.kind === "stuck" && bowItem !== undefined && quiverOf(bowItem).length < Bow.QUIVER) { arrows.set(Number(w[2]), { kind: "quiver", bow: bowItem, slot: 10 + bst.fetched }); bst.fetched++; } } });
        else if (w[0] === "pull-done") {
          // (the one that hinders most: a hand, a leg, an arm; to the quiver if a bow is carried and has room, else at its feet)
          const mine = [...arrows].filter(([, a]) => a.kind === "lodged" && a.body === CLONE);
          const rank = (a) => (Lodged.handOf(a.part) !== null ? 0 : Lodged.legOf(a.part) !== null ? 1 : Lodged.armOf(a.part) !== null ? 2 : 3);
          mine.sort((x, y) => rank(x[1]) - rank(y[1]));
          if (mine.length && thrownWeapon.has(mine[0][0])) {
            // (throwing, slice 2: a thrown thing pulled goes to its free hands (both for a two-handed one), else at its feet)
            const id = mine[0][0], w = thrownWeapon.get(id), two = Number((ARMS.weapons[w] || {}).hands) >= 2, free = [1, 0].filter((n) => !holds.get(`${CLONE}:${n}`));
            arrows.delete(id);
            if (two && free.length === 2) { holds.set(`${CLONE}:1`, { item: id, weapon: w }); holds.set(`${CLONE}:0`, { item: id, weapon: w }); }
            else if (!two && free.length) holds.set(`${CLONE}:${free[0]}`, { item: id, weapon: w });
            else floor.set(id, { weapon: w, at: [C.pos[0], 0, C.pos[2]], stuck: false });
            tst.pulled++;
            bst.pulled++;
          } else if (mine.length) {
            const bowItem = (Bow.held(holds, ARMS, CLONE) || {}).item ?? (back && back.item);
            arrows.set(mine[0][0], bowItem !== undefined && bowItem !== null && quiverOf(bowItem).length < Bow.QUIVER ? { kind: "quiver", bow: bowItem, slot: 20 + bst.pulled } : { kind: "stuck", at: [C.pos[0] * 1000, 0, C.pos[2] * 1000] });
            bst.pulled++;
          }
        }
      }
      if (aOut.loose) { loose(CLONE, aOut.loose.arrow, aOut.loose.from, aOut.loose.v, now); if (bst.thrown.length) bst.shotsAfter++; }
      if (aOut.drawing) Wind.spend(wind, Bow.holdCost(BK, 1000, SIM_MUSCLE, Math.min(1000, Bow.sharePm(BK, 1000, SIM_MUSCLE, now - aOut.drawing.since)), dt), now, Wind.DEFAULTS);
    }
    // (throwing, slice 2: the Thrower over the Archer, as main.js; its
    // wind-up and throw as the server has them: the thing leaves its hands)
    // (throwing, slice 3: in bow duels too, for the bow it throws)
    if (SIM_THROW || SIM_BOW) {
      const hd = (n) => {
        const h = holds.get(`${CLONE}:${n}`);
        if (!h || !ARMS.weapons[h.weapon]) return null;
        const o = holds.get(`${CLONE}:${1 - n}`);
        return { item: h.item, weapon: h.weapon, row: ARMS.weapons[h.weapon], shape: THROWS[h.weapon] || null, hands: o && o.item === h.item ? 2 : 1, ...(ARMS.bows && ARMS.bows[h.weapon] ? { bow: true } : {}) };
      };
      const mine = { right: hd(1), left: hd(0) }, stowedT = stowed ? { weapon: stowed.weapon, shape: THROWS[stowed.weapon] || null } : null;
      const bowThrow = !!(aOut && aOut.throwBow);
      const pk = Thrower.pick({ mine, stowed: stowedT, bowThrow, winding: cWind });
      const hitArms = Lodged.inBody(arrows, CLONE).map((a) => Lodged.armOf(a.part)).filter((a) => a !== null);
      const armPm = pk && hitArms.some((a) => (pk.hands >= 2 ? [0, 1] : [pk.hand]).includes(a)) ? TK.armPm : 1000;
      if (cWind && (!holds.get(`${CLONE}:${cWind.hand}`) || holds.get(`${CLONE}:${cWind.hand}`).item !== cWind.item)) cWind = null;
      const struck = bst.struckAt > tst.struckSeen; tst.struckSeen = now;
      const tctx = {
        gale: weather && weather.wind && WK.windLead ? weather.wind : null, // (weather, slice 8)
        guard: aOut.guard, bow: !!Bow.held(holds, ARMS, CLONE), winding: cWind, mine, stowed: stowedT, throwK: TK, muscle: SIM_MUSCLE, armPm, wind: wind.wind,
        sees: !senses.belief || senses.belief.kind === "sees" || senses.belief.kind === "memory", swinging: !!fc.swing, wrapping: false, locked: false, struck, pulling: !!arch.pull,
        shield: gear.shield, incoming: hurls.some((h) => h.by === PLAYER && !h.done), bowThrow,
      };
      tOut = Thrower.decide(thr, seen, d, tctx, TRK, AK, now, rng);
      d = tOut.decision;
      if (tOut.letDown) cWind = null;
      if (tOut.windup !== null && !cWind && pk) cWind = { hand: tOut.windup, item: pk.item, since: now };
      if (tOut.throw && cWind && pk) {
        const share = Throw.sharePm(TK, now - cWind.since), speed = Throw.fullSpeed(TK, pk.row, pk.hands, SIM_MUSCLE, armPm) * (Math.floor(share) / 1000);
        for (const n of [0, 1]) if (holds.get(`${CLONE}:${n}`) && holds.get(`${CLONE}:${n}`).item === cWind.item) holds.delete(`${CLONE}:${n}`);
        // (throwing, slice 3: a bow's arrows stay with it, carried, as the server has it)
        if (pk.bow) {
          let slot = [...arrows.values()].filter((a) => a.kind === "carried" && a.body === CLONE).length;
          for (const a of quiverOf(cWind.item)) arrows.set(a, { kind: "carried", body: CLONE, slot: slot++ });
          bst.thrown.push({ at: now / 1000, d: Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]), share: Math.floor(share) });
        }
        hurl(CLONE, cWind.item, pk.weapon, tOut.throw.from, Throw.leaving(tOut.throw.dir, speed, [cVel[0], 0, cVel[1]]), now);
        cWind = null;
      }
      if (tOut.line) {
        const [verb, , n] = tOut.line.split(" ");
        if (verb === "draw") acts.push({ at: now + 500, run: () => { if (stowed && !holds.get(`${CLONE}:${n}`)) { holds.set(`${CLONE}:${n}`, stowed); stowed = null; tst.drawn++; bst.drew++; } } });
      }
    }
    // (weather, slice 8: WeatherMind over the Thrower, as main.js; the
    // weather as far as its choices need it: the grip under it, the
    // player's prints it sees, its chill, the air to where it thinks you are)
    if (weather) {
      if (weather.trail) {
        if (!signFrom || Math.hypot(P.pos[0] - signFrom[0], P.pos[2] - signFrom[2]) >= SIGN_STEP) { signFrom = P.pos.slice(); signs.push({ pos: P.pos.slice(), t: now, kind: "snow" }); }
      }
      const eye = [C.pos[0], C.pos[1] + 1.6, C.pos[2]];
      const seenSigns = [];
      for (let i = signs.length - 1; i >= 0 && seenSigns.length < 8; i--) {
        const sg = signs[i];
        if (Math.hypot(sg.pos[0] - C.pos[0], sg.pos[2] - C.pos[2]) > WK.signM) continue;
        if (lookAt(eye, [sg.pos[0], sg.pos[1] + 0.03, sg.pos[2]]) >= WK.signSeen) seenSigns.push(sg);
      }
      seenSigns.reverse();
      const yp = seen.other.pos;
      const wctx = {
        grip: Number.isFinite(weather.grip) ? weather.grip : 1, footName: weather.name || null,
        air: light ? Air.through(simAir, eye, [yp[0], yp[1] + 1.2, yp[2]]) : 1, lit: !!(light && light.torch === "clone"), shiver: coldSt.shiver,
        fires: [], fireNear: false, signs: seenSigns, night: false, torch: null, freeHand: null, torches: [], takeReach: 1.4, hurt: 0,
        fog: light && light.fog ? light.fog : 0, snow: weather.trail ? 0.3 : 0,
      };
      const wm = WeatherMind.decide(wits, seen, d, senses.belief, wctx, WK, now);
      d = wm.decision;
      if (wm.doing) add(wtally.doing, wm.doing, dt);
      const kindNow = senses.belief ? senses.belief.kind : "sees";
      if (kindNow === "lost" && wtally.lostAt === null) wtally.lostAt = now / 1000;
      if (wtally.lostAt !== null && wtally.refound === null && kindNow === "sees") wtally.refound = now / 1000 - wtally.lostAt;
      if (d.run) wtally.runS += dt;
    }
    // (slice 5, as main.js: by a wall that stopped its last swing before it
    // met anyone it orders no blow and steps off it a while; stuck, none)
    // (hazards, slice 5: the clone in the living place, Hazard, over the
    // Thrower, as main.js: it saves itself, takes a chance, waits out of
    // danger; its E at a lever and what it puts down modelled as the
    // server has them)
    if (AR) {
      // (solid bodies, slice 5: Brink, under Hazard, as main.js)
      const R2 = Move.BODY_RADIUS * 2;
      const br = Brink.decide(bst5, d, { b: AR.b, hazard: AR.hazard, me: C.pos, you: senses.belief ? seen.other.pos : P.pos, youDown: P.down, youAlive: true, radii: R2, stand: Feet.strike(truth.self.reach || 1, R2),
        shovedMe: Infinity, shovedYou: eg.fellAt === null && eg.shovedAt !== undefined ? now - eg.shovedAt : Infinity, take: false }, BKN, now);
      cPushy = br.pushy;
      cPress = br.press;
      if (br.kind) { d = br.decision; eg.kinds[br.kind] = (eg.kinds[br.kind] || 0) + dt; }
      if (br.say) add(hz.says, br.say, frameMs);
      { const bu = [C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]], n = Math.hypot(bu[0], bu[1]) || 1, e = Brink.sense(AR.b, AR.hazard, C.pos, [bu[0] / n, bu[1] / n], BKN.on ? BKN : Brink.DEFAULTS); if (e && e.dist <= Brink.DEFAULTS.backM && e.deadly >= Brink.MIN_DEADLY) eg.backS += dt; }
      Hazard.view(AR.hazard, { water: AR.water, fire: AR.fire, mech: AR.mech, now, floats: cFloats, wind: wind.wind / Math.max(1, wind.capacity), k: HK });
      const edgeHand = [1, 0].find((n) => { const h = holds.get(`${CLONE}:${n}`), row = h && ARMS.weapons[h.weapon]; return row && (row.zones || []).some((z) => z.contact === "edged"); });
      const heavyHand = cFloats ? undefined : [1, 0].find((n) => holds.get(`${CLONE}:${n}`));
      const hd0 = Hazard.decide(hst, AR.hazard, d, {
        nav: AR.nav, me: C.pos, yaw: C.yaw, you: senses.belief ? seen.other.pos : P.pos, youDown: P.down, reach: truth.self.reach, hull: 0.4, step: Move.C.STEP, height: Move.C.HEIGHT,
        aflame: cAflame, kind: kindFlags, shed: cFloats || cPlate <= 0 ? null : 2, heavy: heavyHand === undefined ? null : { hand: heavyHand === 1 ? "right" : "left" }, edge: edgeHand === undefined ? null : { hand: edgeHand === 1 ? "right" : "left" },
        swinging: !!fc.swing, fighting: true, mode: d.mode, offer: (p) => Mech.offer(AR.mech, p, now), dt, maxDrop: SAFE_DROP,
        goalY: d.goal ? (Math.hypot(d.goal[0] - P.pos[0], d.goal[1] - P.pos[2]) < 4 ? P.pos[1] : (Place.groundAt(AR.b, d.goal[0], d.goal[1]) ?? C.pos[1])) : NaN,
      }, HK, now);
      d = hd0.decision;
      if (hd0.say) add(hz.says, hd0.say, frameMs);
      if (hd0.drop) {
        // (put down at its feet: `put 2 <hand> feet`; its kit lighter, it floats)
        const n = hd0.drop === "right" ? 1 : 0, h = holds.get(`${CLONE}:${n}`);
        if (h) { for (const m of [0, 1]) if (holds.get(`${CLONE}:${m}`) && holds.get(`${CLONE}:${m}`).item === h.item) holds.delete(`${CLONE}:${m}`); hz.dropped++; }
        if (![0, 1].some((m) => holds.get(`${CLONE}:${m}`)) && arena.floatsBare) cFloats = true;
      }
      // (slice 5: a kind off every STRAP_MS while it says so; the last that
      // sank it off, it floats)
      if (Number.isInteger(hd0.shed) && !fc.swing) {
        cStrapMs += frameMs;
        if (cStrapMs >= STRAP_MS) {
          cStrapMs = 0;
          cPlate--;
          hz.shed++;
          if (cPlate <= 0) { cFloats = true; hz.afloatS = now / 1000; }
        }
      } else cStrapMs = 0;
      if (hd0.use !== null) {
        // (the server's use_thing: a `drop` lever trips the pawl: the portcullis falls)
        const u = AR.b.plan.uses[hd0.use];
        if (u && u.action === "drop") AR.mech.rows[u.target] = { from: Mech.pose(AR.mech, u.target, now), since: now, rate: 0, start: now, stop: Infinity, mode: Mech.FALL };
        if (hz.used === null) hz.used = now / 1000;
      }
      if (hst.chance && !hz.chances.includes(hst.chance.kind)) hz.chances.push(hst.chance.kind);
    }
    // (the bodies, slice 2, as main.js: asked to roll (a fire on it) it lies
    // down (crouch and a dash) and rolls; else up whenever it can. On the
    // ground it stays where it lies (a roll carries it `roll.mm`), no blow)
    {
      const rollAsk = !!d.roll, rollDue = rollAsk && !(Down.rolling(cDown) || cDown.state === Down.LIMP);
      const dir = [Math.cos(C.yaw), -Math.sin(C.yaw)];
      const o = Down.step(cDown, { legs: 0, fell: false, move: !rollAsk, crouch: rollDue && cDown.state < Down.LIMP, dash: rollDue ? { dir, left: false } : null, able: Down.able(null), windOk: wind.wind > 0 && !Wind.gasping(wind, now), hurt: 0, gasp: false, hit: false }, DK, now);
      if (o.spend) Wind.spend(wind, o.spend === "dash" ? Wind.cost("dash", {}, Wind.DEFAULTS) : DK.riseWind, now, Wind.DEFAULTS);
      if (o.throw) { cRollDir = o.throw.dir; if (o.throw.kind === "roll") hz.rolls++; }
      if (cDown.state >= Down.LIMP) d = { ...d, attack: null, dash: false, dashIn: false, run: false, goal: [C.pos[0], C.pos[2]] };
      if (cDown.state === Down.ROLLING && cRollDir) { C.pos[0] += cRollDir[0] * DK.rollM * frameMs / DK.rollMs; C.pos[2] += cRollDir[1] * DK.rollM * frameMs / DK.rollMs; }
      if (Down.lying(cDown) && cAflame) {
        cLyingMs += frameMs * (Down.rolling(cDown) ? FIRE_ROLL_PM : 1);
        if (cLyingMs >= FIRE_ROLL_MS) { cAflame = false; hz.rolledOut = now / 1000; }
      } else cLyingMs = 0;
    }
    if (shy && now >= shy.until) shy = null;
    if (shy || (cLive.stuck && now < cLive.stuck.until)) d = { ...d, attack: null, goal: shy ? Live.shyGoal(d.goal, shy.normal) : d.goal };
    if (cLive.stuck && now < cLive.stuck.until) walls.stuckMs += frameMs;
    if (geared.line) {
      gst.lines.push(geared.line);
      const [verb, , n] = geared.line.split(" "), key = `${CLONE}:${n === "1" || n === "2" ? (verb === "grip" ? 0 : n) : n}`;
      if (verb === "stow") acts.push({ at: now + 500, run: () => { stowed = holds.get(`${CLONE}:${n}`); holds.delete(`${CLONE}:${n}`); } });
      else if (verb === "draw") acts.push({ at: now + 500, run: () => { if (stowed) holds.set(`${CLONE}:${n}`, stowed); stowed = null; } });
      else if (verb === "grip" && n === "2") acts.push({ at: now + 100, run: () => { const w = holds.get(`${CLONE}:1`); if (w && !holds.get(`${CLONE}:0`)) holds.set(`${CLONE}:0`, w); } });
      else if (verb === "grip" && n === "1") acts.push({ at: now + 100, run: () => { const w = holds.get(`${CLONE}:1`), l = holds.get(`${CLONE}:0`); if (w && l && w.item === l.item) holds.delete(`${CLONE}:0`); } });
      void key;
    }
    if (d.take !== null && d.take !== undefined && d.takeFrom === "rack" && !acts.length) {
      const place = d.take, n = d.takeHand === "left" ? 0 : 1;
      gst.takes++;
      if (AR && ast.tookS === null) ast.tookS = now / 1000;
      acts.push({ at: now + 300, run: () => {
        const v = rack.get(place); if (!v) return; const old = holds.get(`${CLONE}:${n}`); holds.set(`${CLONE}:${n}`, v); rack.set(place, old || null);
        // (the bow, slice 4: a bow in both hands, ten arrows in its quiver)
        if (ARMS.bows && ARMS.bows[v.weapon]) { holds.set(`${CLONE}:${1 - n}`, v); for (let i = 0; i < Bow.QUIVER; i++) arrows.set(3000 + i, { kind: "quiver", bow: v.item, slot: i }); bst.took = { at: now / 1000, d: Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) }; }
      } });
    }
    // (throwing, slice 2: a thing lying or stuck on the floor taken up, as the server's floor take: both hands for a two-handed one)
    if ((TS || BS || cr.jam) && d.take !== null && d.take !== undefined && d.takeFrom !== "rack" && floor.has(d.take) && !acts.length) {
      const id = d.take, it = floor.get(id), n = d.takeHand === "left" ? 0 : 1;
      if (Math.hypot(it.at[0] - C.pos[0], it.at[2] - C.pos[2]) <= Rack.ITEM_REACH + 0.2) acts.push({ at: now + 300, run: () => {
        if (!floor.has(id)) return;
        const v = { item: id, weapon: it.weapon }, two = Number((ARMS.weapons[it.weapon] || {}).hands) >= 2;
        if (two && (holds.get(`${CLONE}:0`) || holds.get(`${CLONE}:1`))) return;
        if (!two && holds.get(`${CLONE}:${n}`)) return;
        if (cr.jam && crx.took === null) crx.took = { at: now / 1000, hand: n === 0 ? "left" : "right" };
        floor.delete(id);
        if (two) { holds.set(`${CLONE}:1`, v); holds.set(`${CLONE}:0`, v); } else holds.set(`${CLONE}:${n}`, v);
        tst.picked++;
        // (throwing, slice 3: a bow taken up: the arrows it carries fill its empty slots, as the server's)
        if (ARMS.bows && ARMS.bows[it.weapon]) {
          const have = new Set(Bow.quiver(arrows, id).map((q) => q.slot));
          const mine = [...arrows].filter(([, a]) => a.kind === "carried" && a.body === CLONE).sort((x, y) => x[1].slot - y[1].slot);
          let put = 0;
          for (const [a] of mine) { let s0 = 0; while (have.has(s0)) s0++; if (s0 >= Bow.QUIVER) break; have.add(s0); arrows.set(a, { kind: "quiver", bow: id, slot: s0 }); put++; }
          bst.retook.push({ at: now / 1000, d: Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) });
          bst.refilled += put;
        }
      } });
    }
    // the guard and the attack gate (main.js: Guard.key / Guard.wants)
    const mindGuard = !!(tOut ? tOut.guard : aOut ? aOut.guard : geared.guard) && !(cLive.stuck && now < cLive.stuck.until);
    const lowersNow = (!!fc.swing && Guard.swingLowers(ARMS, holds, CLONE, fc.swing.hand, worn));
    const wants = mindGuard && !lowersNow;
    if (wants && !guard.up) { guard.up = true; guard.upAt = now; }
    else if (!wants && guard.up) { guard.up = false; guard.downAt = now; }
    if (guard.up) st.guardMs += frameMs;
    // (main.js's gate: no order while its guard is wanted, unless the blow's hand does not lower it)
    const gated = (a) => wants && Guard.swingLowers(ARMS, holds, CLONE, a.hand === "left" ? "left" : "right", worn);
    // the frame's record
    const trueDist = Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]);
    const reach = truth.self.reach, strikeAt = Feet.strike(reach, 0.5);
    add(st.modes, d.mode || "plain", frameMs);
    const sayAll = [warded.say, paced.say, d.say].filter(Boolean).join(" | ");
    for (const s of [warded.say, paced.say]) if (s) add(st.says, s.replace(/\(.*?\)|\d+/g, "").trim(), frameMs);
    if (!fc.swing) st.dist.push(trueDist);
    // why it did not strike, on frames it could have: no swing running and the true player within its own reach
    const could = !fc.swing && trueDist <= reach;
    if (could && st.firstInReachAt === null) st.firstInReachAt = now;
    let why = null;
    if (could) {
      st.couldMs += frameMs;
      if (!fed.attack) why = `feet:${fed.intent}${now < mind.nextAt ? "/pause" : ""}${fed.intent === "hold" && feet.until !== null && now < feet.until ? "/dwell" : ""}`;
      else if (!steered.attack) why = `senses:${senses.belief && senses.belief.kind}`;
      else if (!warded.decision.attack) why = `ward:${warded.say || "guard"}`;
      else if (!d.attack) why = `pace:${paced.say || "?"}`;
      else if (gated(d.attack)) why = "gate:guard wanted";
      if (why) add(st.why, why.replace(/\(.*?\)|\d+/g, ""), frameMs);
    }
    // (creatures 5: dry, it has seized: no blow)
    if (oilPm === 0) d = { ...d, attack: null, dash: false, run: false };
    if (tenth >= 0) crx.oil.frames[tenth]++;
    add(crx.modes, d.mode || "fight", frameMs);
    // the attack, as main.js gives it
    if (d.attack && !gated(d.attack) && !fc.swing) {
      const a = d.attack, held = Weapons.swingFor(ARMS, holds, CLONE, a.kind, a.hand === "left" ? "left" : "right") || Weapons.swingFor(ARMS, holds, CLONE, a.kind);
      if (held) {
        const def = Wind.tired(held, strength, Wind.DEFAULTS).def;
        const mv = a.move || { fwd: 0, side: 0 };
        const style = Attack.style(held.row, held.grip);
        // (crouched as main.js crouches it: its mind's crouch, or an order
        // over a downed player, Crouch.cloneWants)
        const crouched = Crouch.cloneWants(d, { order: a }, P.down);
        const variant = Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: crouched }, style, a.kind);
        const blade = { row: held.row, style, grip: held.grip || 1, hand: held.hand === "left" ? "left" : "right", rig };
        // (crouched: it asks its aim plus the drop, from a root the drop lower: Crouch.aimHeight)
        // (a finishing blow sinks it further: Crouch.dropFor)
        const drop = crouched ? Crouch.dropFor(variant, CROUCH.drop) : 0, height = Crouch.aimHeight(a.height ?? 1.3, drop);
        fc.swing = { t0: now, kind: a.kind, variant, style, windPm: held.def.wind_pm, hand: blade.hand, holdMs: a.holdMs || 0, windup: def.windup_ms, active: def.active_ms, recover: def.recover_ms, blade, height, drop, aim: a.height ?? 1.3, best: { d: Infinity }, target: a.target || null, paid: false, down: P.down, open: style !== "shield" && now < P.openUntil };
        if (fc.swing.open) gst.openBlows++; // (fix-ups 4.3: a blow begun while your guard is knocked open)
        st.blows++;
        { const w = /(round your shield|your .*)$/.exec(a.say || ""); const k = w ? w[1] : a.target || "?"; st.aimed[k] = (st.aimed[k] || 0) + 1; } // (fix-ups 3: what it aimed at)
        if (tenth >= 0) crx.oil.blows[tenth]++;
        if (cr.blind && senses.belief && senses.belief.kind === "blind") crx.blind.swings++;
        if (P.down) gst.blowsDown++;
        if (st.firstBlowAt === null) st.firstBlowAt = now;
        if (lastBlowAt !== null) st.gaps.push(now - lastBlowAt);
        lastBlowAt = now;
        if (trace) st.log.push(`${(now / 1000).toFixed(2)} blow ${a.kind} ${variant} ${a.target || ""} bearErr=${wrap(yawFacing(C.pos, P.pos) - C.yaw).toFixed(2)} d=${trueDist.toFixed(2)} reach=${reach.toFixed(2)} ${sayAll}`);
      }
    }
    // the swing runs: the blade over its active stage against the true body
    if (fc.swing) {
      const s = fc.swing, a0 = s.t0 + s.windup + s.holdMs, e = now - a0;
      if (s.holdMs > 0 && now < a0) Wind.step(wind, 0, {}, now, Wind.DEFAULTS); // (held)
      if (!s.paid && now >= a0) { Wind.spend(wind, Wind.swingCost({ ...s, charge: Math.min(1, s.holdMs / K.chargeMs) }, Wind.DEFAULTS), now, Wind.DEFAULTS); s.paid = true; }
      if (e >= 0 && e <= s.active) {
        const path = Bout.trialPath(s.blade, s.kind, s.variant, s.height);
        if (path && path.length) {
          const i = Math.min(path.length - 1, Math.round((e / s.active) * (path.length - 1)));
          const rx = P.pos[0] - C.pos[0], rz = P.pos[2] - C.pos[2], y = C.yaw;
          const fwd = -(rx * Math.sin(y) + rz * Math.cos(y)), right = rx * Math.cos(y) - rz * Math.sin(y);
          // (the arena, slice 3: and by how much higher the player stands than it: 0 in the old room)
          const down = (q) => [q[0], q[1] - s.drop - (P.pos[1] - C.pos[1]), q[2]];
          // the player's right, in the clone's frame (a body at yaw y has its right at (cos y, −sin y))
          const wr = [Math.cos(P.yaw), -Math.sin(P.yaw)], Rl = [wr[0] * Math.cos(y) - wr[1] * Math.sin(y), wr[0] * Math.sin(y) + wr[1] * Math.cos(y)];
          // (lying: the blade, put in the world, against the lying body's voxels)
          const world = (q) => [C.pos[0] + q[0] * Math.cos(y) + q[2] * Math.sin(y), q[1], C.pos[2] - q[0] * Math.sin(y) + q[2] * Math.cos(y)];
          // (slice 5: a wall or the floor met on the way stops it there:
          // nothing after counts; a point driven in fast enough sticks, held
          // until its pull is done, the clone pulling at once)
          const wb = { base: world(down(path[i].base)), tip: world(down(path[i].tip)) };
          const g = !SIM_NO_WALLS && !s.wall && s.prevWB ? Live.crossing(s.prevWB, wb) : -1;
          if (g >= 0) {
            const o = Live.outOf(Live.blend(s.prevWB, wb, Math.min(1, g + 1e-3)));
            s.wall = { normal: o.normal };
            // (hazards, slice 5: a rope that holds something, met by an
            // edge, is cut through: what it held falls)
            const rope = AR && o.block >= 0 ? AR.hazard.ropes.find((r) => r.blocks.includes(o.block)) : null;
            if (rope && (s.blade.row.zones || []).some((z) => z.contact === "edged") && hz.cut === null) {
              hz.cut = now / 1000;
              const f = cutRope(AR, rope, now);
              if (f) hz.fell = f;
            }
            walls.swingStops++;
            const ax = [0, 1, 2].map((k) => wb.tip[k] - wb.base[k]), al = Math.hypot(...ax), axis = ax.map((x) => x / al);
            const v = [0, 1, 2].map((k) => (wb[o.end][k] - s.prevWB[o.end][k]) / dt);
            // (the arena, slice 4: a point sticks, an edge bites, by the
            // met block's matter, as the page's; the old room has none)
            const mt = Place.matterOf(Place.current(), o.block), point = Live.sticks(s.blade.row, o.end, v, axis, o.normal, mt);
            if (point || Live.bites(s.blade.row, v, axis, o.normal, mt)) {
              const sp = point ? v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2] : v[0] * o.normal[0] + v[1] * o.normal[1] + v[2] * o.normal[2];
              const pull = Live.pullMs(sp, Live.push(s.blade.grip, strength, SIM_MUSCLE));
              s.recover += pull; walls.swingStuck++; walls.stuckMs += pull;
            }
          }
          s.prevWB = wb;
          const hit = s.wall ? { d: Infinity } : P.down ? bladeToLying(lying(fall), P.pos, P.yaw, wb.base, wb.tip) : bladeToBody(down(path[i].base), down(path[i].tip), [right, -fwd], Rl);
          if (hit.d < s.best.d) { s.best = hit; s.bestGuard = P.guard; } // (fix-ups 4.3: and the guard it met there, as the server judges at the touch)
          if (hit.d <= 0 && s.metAt === undefined) s.metAt = now; // (fix-ups 4.3: when it first touched)
        }
      }
      if (now >= a0 + s.active + s.recover) {
        // judged: landed, guarded or missed
        const b = s.best;
        if (b.d <= 0) {
          const f = b.y / 1.8;
          const pg = s.bestGuard === undefined ? P.guard : s.bestGuard;
          const sGuard = pg === null ? null : pg < -0.33 ? "low" : pg > 0.33 ? "high" : "mid";
          // (fix-ups 3: judged as Blade.COVER has the player's guard: what
          // it holds (its broadsword's), at its level, against this blow's
          // class, at the height the blow was aimed (COVER's measure))
          const aimF = (s.aim - (P.pos[1] - C.pos[1])) / 1.8;
          const g = Blade.guarded({ guard: sGuard, shield: P.shield ? "left" : null, plate: P.shield || null, aim: pg, family: Attack.carryOf(ARMS.weapons[P.weapon] || null, 1), hand: "right" }, aimF, b.side, s.variant);
          // (a shield's shove on the guard: modelled as the server's guard
          // load at its most, the guard knocked open SHOVE_OPEN_MS from its touch)
          if (g && s.blade.style === "shield") P.openUntil = (s.metAt ?? now) + SHOVE_OPEN_MS;
          Gear.blow(kit, g ? "guarded" : "landed");
          if (s.blade.style === "shield") gst.shoveMet++;
          // (slice 3b: on a piece the blow does not get through: turned)
          const turned = !g && !!suits && !s.down && !Blade.through(s.blade.row, s.variant, suits, partMet(b.part, b.y));
          if (turned) st.turned++;
          else if (g) st.guarded++; else {
            // (solid bodies, slice 5: with a drop behind you within
            // clone.edge_drive_mm; arena.shove: you carried back, modelled)
            if (AR && !s.down) {
              const ux = P.pos[0] - C.pos[0], uz = P.pos[2] - C.pos[2], un = Math.hypot(ux, uz) || 1;
              const e = Brink.sense(AR.b, AR.hazard, P.pos, [ux / un, uz / un], Brink.DEFAULTS);
              eg.landed++;
              if (e && e.dist <= Brink.DEFAULTS.driveM && e.deadly >= Brink.MIN_DEADLY) eg.toEdge++;
              if (arena.shove) {
                const pushes = s.kind === "heavy" || ((s.blade.grip || 1) === 2 && /stab|thrust|lunge|plunge|jab-/.test(s.variant || "")) || s.style === "shield";
                const v = arena.shove * (pushes ? 1 : 0.35);
                Move.shove(pFeet, [(ux / un) * v, (uz / un) * v]);
                eg.shovedAt = now;
              }
            }
            st.landed++; if (!s.down) { const z = whereOn(b.y); st.where[z] = (st.where[z] || 0) + 1; } if (s.open) gst.openLanded++; if (s.down) { gst.landedDown++; gst.partsDown[b.part] = (gst.partsDown[b.part] || 0) + 1; } if (st.firstLandAt === null) st.firstLandAt = now; }
        } else { st.missed++; st.misses.push(b.d); Gear.blow(kit, "missed"); if (s.blade.style === "shield") gst.shoveMissed++; }
        if (trace) st.log.push(`${(now / 1000).toFixed(2)}   [bearErr ${wrap(yawFacing(C.pos, P.pos) - C.yaw).toFixed(2)} d ${trueDist.toFixed(2)}] -> ${b.d <= 0 ? `on the ${b.part}` : `miss by ${b.d.toFixed(2)}, nearest the ${b.part}`} at y ${Number.isFinite(b.y) ? b.y.toFixed(2) : "-"}`);
        if (s.wall && !(b.d <= 0)) { shy = { until: now + Live.SHY_MS, normal: s.wall.normal }; walls.shy++; }
        mindSwing = fc.swing;
        fc.swing = null;
      }
    }
    if (mindSwing && fc.swing !== mindSwing) { Mind.swung(mind, Math.min(now, mindSwing.t0 + mindSwing.windup + mindSwing.holdMs + mindSwing.active + mindSwing.recover), K, rng); }
    mindSwing = fc.swing;
    // the dash and the walk (Clone.step), paying the dash and the run
    // (wary of the player's live weapon: it creeps and does not dash in, Live.wary)
    const wary = Live.wary(C.pos, pBlade, Live.BODY_REACH, d.goal ? [d.goal[0], 0, d.goal[1]] : null);
    if (wary) live.waryS += dt;
    // (slice 4: what it carries burdens its feet, as main.js: Move.burden;
    // DUEL_SIM_UNBURDENED=1 leaves it out, for a before/after)
    const bd = SIM_UNBURDENED ? Move.burden(null) : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build);
    const walkK = K.walk * bd.step, runK = RUN * bd.step;
    // (the bow, slice 4: an arrow in a leg, it limps: Lodged)
    const limpN = SIM_BOW || SIM_THROW ? Lodged.legs(arrows, CLONE) : 0;
    const dashAsk = d.dash && !guard.up && !Wind.gasping(wind, now) && wind.wind > 0 && !(wary && d.dashIn) && !limpN;
    if (dashAsk && !C.dash) { Wind.spend(wind, Wind.cost("dash", { scale: bd.dashCost }, Wind.DEFAULTS), now, Wind.DEFAULTS, { defer: true }); }
    const runs = !!d.run && !Wind.gasping(wind, now) && runK > walkK && !((SIM_BOW || SIM_THROW) && guard.up) && !limpN; // (bow duels: guarding, it walks, Guard.moveInput)
    const walk0 = runs ? walkK + (runK - walkK) * strength : Number.isFinite(d.pace) ? Math.min(walkK, d.pace) : walkK;
    const walk1 = wary ? Math.min(walk0, Live.CREEP) : walk0;
    const walk2 = limpN ? Math.min(walk1, Lodged.limpCap(walkK, limpN, 600)) : walk1;
    // (creatures 5: an automaton's oil running out: its pace by Creature.slowOf (auto.slow_pm 500), stopped dry)
    const walk3 = oilPm === null ? walk2 : walk2 * (1 - Creature.slowOf(Creature.AUTOMATON, { "auto.slow_pm": 500000 }, oilPm)) * (oilPm > 0 ? 1 : 0);
    const walk = simCold > 0 ? walk3 * Cold.pace(coldC, CLONE, coldSt, now) : walk3; // (weather, slice 6)
    // (the arena, slice 3: its goal by its way over the place, as main.js's cloneGoal)
    const cFrom = C.pos.slice();
    let routed = null;
    if (AR && d.goal) {
      // (hazards, slice 5: a goal its hazard layer gave keeps its height,
      // goalY; swimming it goes straight, d.straight; its way weighs the
      // hazards, Hazard.fn)
      const gy = Number.isFinite(d.goalY) ? d.goalY : Math.hypot(d.goal[0] - P.pos[0], d.goal[1] - P.pos[2]) < 4 ? P.pos[1] : (Place.groundAt(AR.b, d.goal[0], d.goal[1]) ?? C.pos[1]);
      // (`losing`: as when it is losing and you are below: any drop, Nav.maxDrop)
      routed = d.straight ? { goal: d.goal, jump: false } : Nav.route(cRouter, AR.nav, C.pos, [d.goal[0], gy, d.goal[1]], { ...NAV_OPTS(), maxDrop: arena.losing && P.pos[1] < C.pos[1] - 1 ? Infinity : SAFE_DROP, danger: Hazard.fn(AR.hazard) }, now);
      if (routed.routed) ast.routedS += dt;
      if (routed.jump) ast.jumps++;
    }
    const goalNow = routed && routed.goal ? routed.goal : d.goal;
    const faceNow = routed && routed.routed && Math.hypot(P.pos[0] - C.pos[0], P.pos[2] - C.pos[2]) > 6 ? Math.atan2(C.pos[0] - goalNow[0], C.pos[2] - goalNow[1]) : d.face;
    const moved = Clone.step(C, dt, senses.belief ? seen.other.pos : P.pos, Number.isInteger(cr.posture) ? cr.posture : cDown.state, { goal: goalNow, face: faceNow, walk, crawl: DK.crawlSpeed, turn: fc.swing ? undefined : Overhead.DEFAULTS.over_turn * Math.PI / 180 }, undefined,
      dashAsk ? { dash: true, boostScale: (Number.isFinite(d.dashScale) ? d.dashScale : 1) * bd.dash, down: false, toward: !!d.dashIn } : undefined);
    if (tenth >= 0) crx.oil.dist[tenth] += Math.hypot(C.pos[0] - cFrom[0], C.pos[2] - cFrom[2]);
    if (crx.firstNear === null && Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) <= 1.2) crx.firstNear = now / 1000;
    // (solid bodies, slice 1: the bodies parted by the game's one rule,
    // Move.part, each of the default body's heft and radius here)
    {
      const R = Move.BODY_RADIUS, H = Move.C.HEIGHT;
      const list = [{ p: C.pos, was: partWas.C, r: R, h: H, heft: Move.heft({}) }, { p: P.pos, was: partWas.P, r: R, h: H, heft: Move.heft({}) }];
      Move.part(list, dt);
      partWas.C = C.pos.slice(); partWas.P = P.pos.slice();
    }
    if (AR) {
      cFeet.pos = C.pos;
      const wasAir = cFeet.air;
      Nav.stepBody(cFeet, AR.b, cFrom, dt, !!(routed && routed.jump), WET_OPTS(AR, cFloats));
      if (!wasAir && cFeet.air) ast.airFrom = cFrom[1];
      if (wasAir && !cFeet.air && ast.airFrom !== null && ast.airFrom - C.pos[1] > Move.C.STEP) ast.drops.push(ast.airFrom - C.pos[1]);
      ast.maxY = Math.max(ast.maxY, C.pos[1]);
      if (ast.meetS === null && Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]) < 3) { ast.meetS = now / 1000; ast.meetAt = [C.pos[0], C.pos[2]]; }
    }
    if (!C.dash) Wind.dashEnded(wind, now, Wind.DEFAULTS);
    // ---- (the bow, slice 4) the clone's own pace; the scripted archer; the flights; the tally ----
    // (throwing, slice 2: and the scripted thrower and the things thrown)
    if (SIM_BOW || SIM_THROW) {
      cVel = [(C.pos[0] - cPrevPos[0]) / dt, (C.pos[2] - cPrevPos[2]) / dt]; cPrevPos = C.pos.slice();
      // (the scripted archer sees the clone's pace a person's reaction late: ARCHER_REACT_MS)
      cVelSeen.push(cVel.slice()); if (cVelSeen.length > Math.round(ARCHER_REACT_MS / frameMs) + 1) cVelSeen.shift();
      const dist = Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]);
      const A = P.archer;
      if (A) {
        const q = quiverOf(PBOW);
        if (A.draw === null && now >= A.readyAt && q.length && dist > 2 && dist < 25) A.draw = now;
        if (A.draw !== null && dist <= 2) A.draw = null; // (it would change over: not modelled)
        if (A.draw !== null && now - A.draw >= Bow.fullMs(BK, 1000, SIM_PLAYER_MUSCLE)) {
          const from0 = Archer.fromOf(P.pos, [0, 0, 0]);
          const aimed = Archer.aim(from0, [C.pos[0], 1.3, C.pos[2]], cVelSeen[0], 50, dragC, 0);
          const dir = Archer.spread(aimed.dir, AK.aimRad, rng), from = Archer.fromOf(P.pos, dir);
          loose(PLAYER, q[0], from, Bow.leaving(dir, 50, 1, [0, 0, 0]), now);
          A.draw = null; A.readyAt = now + BK.nockMs;
        }
      }
      for (const f of flights) {
        if (f.done) continue;
        if (now - f.born > 5000) { f.done = true; continue; }
        const mine = f.by === CLONE ? "clone" : "player", them = f.by === CLONE ? "player" : "clone";
        const tPos = f.by === CLONE ? P.pos : C.pos, tYaw = f.by === CLONE ? P.yaw : C.yaw;
        const tShield = f.by === CLONE ? (BS && BS.shield) || null : guard.up && gear.shield ? (rows.find((r) => Weapons.style(r) === "shield") === ARMS.weapons["kite-shield"] ? "kite-shield" : "round-shield") : null;
        for (const seg of Bow.fly(f.s, dt, dragC, null, 1, weather && weather.wind ? weather.wind : null)) { // (weather, slice 8: the wind blows every arrow)
          const hit = arrowMeets(seg.from.p, seg.to.p, tPos, tYaw, tShield);
          const m = Bow.meets(seg.from.p, seg.to.p);
          if (hit) {
            f.done = true;
            let part = hit.what;
            if (part === "shield") {
              bst.shield[mine]++;
              // (the round shield is passed, the arm behind it struck; the kite stops it)
              if (tShield === "round-shield") part = "left-arm"; else { arrows.set(f.arrow, { kind: "shield" }); break; }
            }
            arrows.set(f.arrow, { kind: "lodged", body: f.by === CLONE ? PLAYER : CLONE, part: ARROW_PART[part] });
            const key = part === "torso" || part === "head" ? part : part.endsWith("leg") ? "leg" : "arm";
            bst.hits[mine][key] = (bst.hits[mine][key] || 0) + 1;
            if ((key === "torso" || key === "head") && bst.felled[them] === null) bst.felled[them] = now / 1000;
            if (key === "leg" && bst.legsAt[them] === null) bst.legsAt[them] = now / 1000;
            if (them === "clone") bst.struckAt = now;
            break;
          }
          if (m) {
            const L = Bow.landing(m, seg.to.v, BK);
            arrows.set(f.arrow, { kind: "stuck", at: L.at.slice() });
            bst.room[mine]++;
            f.done = true;
            break;
          }
          f.s = seg.to;
        }
      }
      // (throwing, slice 2) the scripted thrower: a full wind-up from 3 to 12 m off, let down nearer than 2.5 m
      const T = P.thrower;
      if (T) {
        if (T.wind === null && now >= T.readyAt && T.left > 0 && dist >= 3 && dist <= 12) T.wind = now;
        if (T.wind !== null && dist < 2.5) T.wind = null;
        if (T.wind !== null && now - T.wind >= TK.windupMs) {
          const w = P.weapon, row = ARMS.weapons[w], hands = Number(row.hands) >= 2 ? 2 : 1;
          const speed = Throw.fullSpeed(TK, row, hands, SIM_PLAYER_MUSCLE), c = Throw.dragPerM(TK, Throw.figures(row, THROWS[w]));
          const aimed = Archer.aim(Archer.fromOf(P.pos, [0, 0, 0]), [C.pos[0], 1.3, C.pos[2]], cVelSeen[0], speed, c, 0);
          const dir = Archer.spread(aimed.dir, AK.aimRad, rng);
          hurl(PLAYER, nextThrown++, w, Archer.fromOf(P.pos, dir), Throw.leaving(dir, speed, [0, 0, 0]), now);
          T.wind = null; T.readyAt = now + THROWER_GAP_MS; T.left--;
        }
      }
      for (const h of hurls) {
        if (h.done) continue;
        const mine = h.by === CLONE ? "clone" : "player", them = h.by === CLONE ? "player" : "clone";
        const lie = (at, stuck = false) => floor.set(h.item, { weapon: h.weapon, at: [Math.max(-11.5, Math.min(11.5, at[0])), 0, Math.max(-11.5, Math.min(11.5, at[2]))], stuck });
        if (now - h.born > 5000) { h.done = true; lie(h.f.s.p); continue; }
        const tPos = h.by === CLONE ? P.pos : C.pos, tYaw = h.by === CLONE ? P.yaw : C.yaw;
        const tShield = h.by === CLONE ? (TS && TS.shield) || (BS && BS.shield) || null : guard.up && gear.shield ? (rows.find((r) => Weapons.style(r) === "shield") === ARMS.weapons["kite-shield"] ? "kite-shield" : "round-shield") : null;
        const c = Throw.dragPerM(TK, h.f.fig), at = (p, v, t) => { const a = Throw.attitude(h.f, t, v); return { at: a, b: Throw.blade(h.f, p, a) }; };
        let t = h.f.t;
        for (const seg of Bow.fly(h.f.s, dt, c, null, 1, weather && weather.wind ? weather.wind : null)) { // (weather, slice 8)
          const step = dt / Math.max(1, Math.ceil((Math.max(1, Math.hypot(...h.f.s.v) + 9.81 * dt) * dt) / Bow.STEP_M));
          const A = at(seg.from.p, seg.from.v, t), B = at(seg.to.p, seg.to.v, t + step);
          const mid = (b) => b.base.map((x, k) => (x + b.tip[k]) / 2);
          let hit = null;
          for (const [a, b] of [[A.b.tip, B.b.tip], [mid(A.b), mid(B.b)], [A.b.base, B.b.base]]) {
            const m0 = arrowMeets(a, b, tPos, tYaw, tShield);
            if (m0 && (!hit || (m0.ta ?? 0) < (hit.ta ?? 0))) hit = m0;
          }
          const m = Throw.meets(A.b, B.b);
          if (hit) {
            h.done = true;
            const lead = Throw.variant(h.f, B.at, seg.to.v);
            tst.leads[mine][lead] = (tst.leads[mine][lead] || 0) + 1;
            if (hit.what === "shield") {
              tst.shield[mine]++;
              if (lead === "point") arrows.set(h.item, { kind: "shield" }); else lie(hit.at);
            } else {
              const part = hit.what, key = part === "torso" || part === "head" ? part : part.endsWith("leg") ? "leg" : "arm";
              tst.hits[mine][key] = (tst.hits[mine][key] || 0) + 1;
              if (lead === "point") {
                arrows.set(h.item, { kind: "lodged", body: h.by === CLONE ? PLAYER : CLONE, part: ARROW_PART[part] });
                tst.lodged[mine]++;
                if ((key === "torso" || key === "head") && tst.felled[them] === null) tst.felled[them] = now / 1000;
                if (key === "leg" && tst.legsAt[them] === null) tst.legsAt[them] = now / 1000;
              } else lie(tPos);
              if (them === "clone") bst.struckAt = now;
            }
            break;
          }
          if (m) {
            const sunk = Throw.sticks(h.f, B.at, m, seg.to.v, TK);
            lie(sunk > 0 ? m.at : m.at.map((x, k) => x + m.normal[k] * 0.1), sunk > 0);
            tst.room[mine][sunk > 0 ? "stuck" : "lying"]++;
            h.done = true;
            break;
          }
          h.f.s = seg.to;
          t += step;
          h.f.t = t;
        }
      }
      if (Bow.held(holds, ARMS, CLONE)) { bst.distSum += dist; bst.distN++; bst.distMin = Math.min(bst.distMin, dist); bst.distMax = Math.max(bst.distMax, dist); if (bst.bowAt === null) bst.bowAt = now / 1000; }
      if (bst.reached === null && BS && BS.clone === "bow" && dist <= 1.6) bst.reached = now / 1000;
    }
    // the live weapons this frame (see the header): the player's (one
    // item, no swing running) on the clone, the clone's (no swing, guard
    // down) on the player
    {
      const prow = ARMS.weapons[P.weapon] || null;
      const pheld = prow && !P.down ? { row: prow, grip: Number(prow.hands) === 2 ? 2 : 1, hand: "right" } : null;
      pBlade = liveBlade(pLive, pheld, P.pos, P.yaw, 1, !ps, dt, 0, now, null, SIM_PLAYER_MUSCLE);
      if (pheld) pLive.grip = pheld.grip;
      const ch = Weapons.swingFor(ARMS, holds, CLONE, "light");
      const cheld = ch && !ch.bare && ch.row ? { row: ch.row, grip: ch.grip || 1, hand: ch.hand === "left" ? "left" : "right" } : null;
      // (its weapon follows its look's pitch, main.js's lookAt from its head
      // to the player's: both heads 1.65 m up here, the scripted player
      // neither crouching nor leaping, so level)
      const cBlade = liveBlade(cLive, cheld, C.pos, C.yaw, strength, !fc.swing && !guard.up, dt, 0, now, walls, SIM_MUSCLE);
      if (cheld) cLive.grip = cheld.grip;
      // (slice 3: the two live weapons meeting, before either's body contact)
      if (!SIM_NO_MEETINGS) liveMeeting(pLive, pBlade, pPrev, cLive, cBlade, cPrev, now, dt, meetTr, live.met);
      pPrev = pBlade; cPrev = cBlade;
      const cMoving = Math.hypot(C.pos[0] - cMovedAt[0], C.pos[2] - cMovedAt[2]) > 0.002;
      cMovedAt = C.pos.slice();
      liveContact(pLive, pBlade, C.pos, C.yaw, now, dt, live.onClone, cMoving, kind === "orc" ? ORC_HIDE : MAN_SKIN);
      liveContact(cLive, cBlade, P.pos, P.yaw, now, dt, live.onPlayer, false);
    }
    const ran = runs && moved.speed > walkK + 0.05;
    // (hazards, slice 5: in the arena its wind afloat and under water, and
    // in thick smoke, as main.js's Wind.step; the tally of its hazards)
    const cWet = AR ? Water.body(AR.water, C.pos, Place.groundAt(AR.b, C.pos[0], C.pos[2], C.pos[1] + 0.05), now, { floats: cFloats, head: 1.62 }) : null;
    const cSmoke = AR ? Fire.smokeAt(AR.fire, AR.b, [C.pos[0], C.pos[1] + 1.6, C.pos[2]]) : 0;
    const wet = AR ? { swimming: !!cFeet.swim, under: cWet.under, smoky: cSmoke >= HK.thick } : {};
    if (!fc.swing || fc.swing.paid) Wind.step(wind, frameMs, { running: ran, air: false, dashing: !!C.dash, holding: !!fc.swing && !fc.swing.paid && fc.swing.holdMs > 0, swinging: !!fc.swing || !!cWind, guarding: guard.up, ...wet, chill: simCold > 0 ? Cold.windOf(coldSt) : null }, now, Wind.DEFAULTS);
    if (AR) {
      const here = Hazard.at(AR.hazard, C.pos);
      if (here) add(hz.time, here.kind, dt);
      if (cAflame && cWet.depth >= HK.douse) { cAflame = false; hz.dousedAt = now / 1000; } // (water over its feet past fire.douse_mm puts it out: the server's rule)
      if (cAflame) hz.aflameS = (hz.aflameS || 0) + dt;
      if (cSmoke >= HK.leaveSmoke) hz.smokeS += dt; else if (hz.smokeS > 0 && hz.smokeOut === null) hz.smokeOut = now / 1000;
      if (cSmoke >= HK.thick) hz.thickS += dt;
      const deep = cWet.depth >= Water.CHEST * 0.9 || cFeet.swim;
      if (deep) hz.deepS += dt; else if (hz.deepS > 0 && hz.outS === null) hz.outS = now / 1000;
      if (cFeet.swim) hz.swimS += dt;
      if (cWet.under) hz.underS += dt;
      if (cWet.under && wind.wind <= 0) hz.breathless += dt;
      if (hz.fell && hz.struck === null && now >= hz.fell.at) {
        const r = Move.BODY_RADIUS, f = hz.fell.box;
        hz.struck = P.pos[0] + r > f[0] && P.pos[0] - r < f[2] && P.pos[2] + r > f[1] && P.pos[2] - r < f[3] ? now / 1000 : false;
      }
    }
    st.frames++;
    { const g = Wind.gasping(wind, now); wst.sum += wind.wind; wst.min = Math.min(wst.min, wind.wind); if (g && !wst.gasping) wst.gasps++; if (g) wst.gaspMs += frameMs; wst.gasping = g; }
    if (trace && trace.from !== undefined && now >= trace.from && now <= trace.to && fr % 3 === 0) st.log.push(`  ${(now / 1000).toFixed(2)} C=${C.pos[0].toFixed(2)},${C.pos[2].toFixed(2)} P=${P.pos[0].toFixed(2)},${P.pos[2].toFixed(2)} seenP=${seen.other.pos[0].toFixed(2)},${seen.other.pos[2].toFixed(2)} goal=${d.goal ? d.goal.map((x) => x.toFixed(2)).join(",") : "-"} pace=${d.pace} run=${!!d.run} intent=${d.intent} att=${!!fed.attack} next=${(mind.nextAt / 1000).toFixed(2)}`);
    if (trace && fr % 30 === 0) st.log.push(`${(now / 1000).toFixed(2)} d=${trueDist.toFixed(2)} seen=${Math.hypot(C.pos[0] - seen.other.pos[0], C.pos[2] - seen.other.pos[2]).toFixed(2)}${feet.blow ? ` stand=${feet.blow.stand.toFixed(2)} faceErr=${wrap(feet.blow.face - C.yaw).toFixed(2)}` : ""} wind=${Math.round(wind.wind)} mode=${d.mode} intent=${d.intent} guard=${guard.up ? 1 : 0} ${sayAll}`);
  }
  const min = seconds / 60;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  if (AR) Place.use(Place.flat());
  return {
    weather: weather ? { ...wtally, dashes: C.dashes || 0, says: st.says } : null, // (weather, slice 8)
    hazards: AR ? hz : null,
    edge: AR ? { ...eg } : null, // (solid bodies, slice 5)
    creature: crx, // (creatures 5)
    arena: AR ? { ...ast, end: C.pos.slice(), you: P.pos.slice(), holding: [...holds].filter(([k]) => k.startsWith(`${CLONE}:`)).map(([k, v]) => `${k}=${v.weapon}`).join(" ") } : null,
    loadout, scenario, seed, seconds,
    blowsPerMin: st.blows / min, landShare: st.blows ? st.landed / Math.max(1, st.landed + st.missed + st.guarded + st.turned) : 0,
    landed: st.landed, missed: st.missed, guarded: st.guarded, turned: st.turned, suit, blows: st.blows, aimed: st.aimed, where: st.where,
    firstBlowS: st.firstBlowAt === null ? null : st.firstBlowAt / 1000, firstLandS: st.firstLandAt === null ? null : st.firstLandAt / 1000,
    inReachS: st.firstInReachAt === null ? null : st.firstInReachAt / 1000,
    meanGapS: mean(st.gaps) / 1000, guardShare: st.guardMs / (seconds * 1000), holdDist: mean(st.dist),
    reach: Bout.view(fc, true, self(0), { pos: P.pos, posture: 0, caps: null, id: PLAYER, radius: Move.BODY_RADIUS }, [], rig, null).self.reach,
    wind: { mean: wst.sum / Math.max(1, st.frames), min: wst.min, gasps: wst.gasps, gaspS: wst.gaspMs / 1000 },
    modes: st.modes, why: st.why, says: st.says, couldS: st.couldMs / 1000, missBy: mean(st.misses), log: st.log, live, walls,
    throw: SIM_THROW || SIM_BOW ? { ...tst, thrower: { throws: thr.throws, letdowns: thr.letdowns, draws: thr.draws, dodgeS: thr.dodgeMs / 1000 }, archer: { pulls: arch.pulls, pullsStopped: arch.pullsStopped }, firstLand: st.firstLandAt === null ? null : st.firstLandAt / 1000, holding: [...holds].filter(([k]) => k.startsWith(`${CLONE}:`)).map(([k, v]) => `${k}=${v.weapon}`).join(" "), stowedEnd: stowed && stowed.weapon, floor: [...floor].map(([, it]) => it.weapon) } : null,
    bow: SIM_BOW ? { ...bst, archer: { shots: arch.shots, changes: arch.changes, fetches: arch.fetches, pulls: arch.pulls, pullsStopped: arch.pullsStopped, letdowns: arch.letdowns }, firstLand: st.firstLandAt === null ? null : st.firstLandAt / 1000, holding: [...holds].filter(([k]) => k.startsWith(`${CLONE}:`)).map(([k, v]) => `${k}=${v.weapon}`).join(" "), back: back && back.weapon, stowedEnd: stowed && stowed.weapon } : null,
    dress: Dress.on(K) ? { took: dress.took, lines: dst.lines, firstTake: dst.firstTake, ended: dress.ended === null ? null : dress.ended / 1000, why: dress.why, broke: dress.broke, worn: Dress.KINDS.map((k) => cWorn[k[k.length - 1]]).join(""), back: { trips: dress.back.trips, took: dress.back.took, broke: dress.back.broke, why: dress.back.why.slice(), at: dst.backAt.slice() } } : null,
    gear: { trips: kit.trips, tripsPerMin: kit.trips / min, takes: gst.takes, shoves: kit.shoves, stows: gst.lines.filter((l) => l.startsWith("stow")).length, grips2: gst.lines.filter((l) => l === "grip 2 2").length, draws: gst.lines.filter((l) => l.startsWith("draw")).length, blowsDown: gst.blowsDown, landedDown: gst.landedDown, partsDown: gst.partsDown, shoveMet: gst.shoveMet, shoveMissed: gst.shoveMissed, follows: kit.follows, openBlows: gst.openBlows, openLanded: gst.openLanded, picks: kit.picks.slice(), holds: [...holds].filter(([k]) => k.startsWith(`${CLONE}:`)).map(([k, v]) => `${k}=${v.weapon}`).join(" "), stowed: stowed && stowed.weapon, lines: gst.lines, judged: gst.judged || null, took: gst.took || null },
  };
}

// (weather, slice 8) DUEL_SIM_WEATHER's table: each of the weather's rows
// (the sword against a scripted player) over the seeds, before (clone
// .weather 0: the clone as slice 7 left it, in the same weather) and after:
// blows landed of thrown, the first landed, its dashes, its running (s),
// what WeatherMind had it do (s), and for `trail` when it saw you again
// after it first lost you (s after; never; . it never lost you).
export function weatherTable(seconds = 40, seeds = [1, 2, 3], weather = SIM_WEATHER) {
  const out = [];
  const pad = (x, n) => String(x).padEnd(n);
  out.push(`${pad("row", 13)} ${pad("", 7)} ${pad("landed/blows", 13)} ${pad("first land", 11)} ${pad("dashes", 7)} ${pad("run s", 6)} ${pad("refound", 16)} doing (s)`);
  for (const sc of weather.rows) {
    for (const [label, knobs] of [["before", { wits: { "clone.weather": 0 } }], ["after", {}]]) {
      const [sc0, kind0] = sc.split(":"), [scn, at] = sc0.split("@"); // (`still@12:orc`: 12 m apart, an orc)
      const rs = seeds.map((seed) => simulate({ scenario: scn, seed, seconds, knobs, weather, ...(at ? { start: Number(at) } : {}), ...(kind0 ? { kind: kind0 } : {}) }));
      const sum = (f) => rs.reduce((x, r) => x + (f(r) || 0), 0);
      const lands = rs.map((r) => r.firstLandS).filter((x) => x !== null);
      const ref = rs.map((r) => (r.weather.lostAt === null ? "." : r.weather.refound === null ? "never" : r.weather.refound.toFixed(1)));
      const doing = {};
      for (const r of rs) for (const [k, v] of Object.entries(r.weather.doing)) doing[k] = (doing[k] || 0) + v;
      out.push(`${pad(sc, 13)} ${pad(label, 7)} ${pad(`${sum((r) => r.landed)}/${sum((r) => r.blows)}`, 13)} ${pad(lands.length ? `${(lands.reduce((a, b) => a + b, 0) / lands.length).toFixed(1)}s (${lands.length}/${rs.length})` : "never", 11)} ${pad(sum((r) => r.weather.dashes), 7)} ${pad(sum((r) => r.weather.runS).toFixed(1), 6)} ${pad(ref.join(","), 16)} ${Object.entries(doing).map(([k, v]) => `${k} ${(v / rs.length).toFixed(1)}`).join(", ") || "-"}`);
    }
  }
  return out.join("\n");
}

// (weather, slice 9) DUEL_SIM_WEATHER=draw's table: a run drawn a seed
// (drawnWeather), each of DRAW_ROWS played in it (the sword against a
// scripted player, the clone reading the weather), then per weather: the
// runs drawn (and their times), blows landed of thrown, the first landed,
// its dashes, its running (s), what WeatherMind had it do (s a run).
export function drawTable(seconds = 40, seeds = [1, 2, 3]) {
  const out = [], pad = (x, n) => String(x).padEnd(n), groups = new Map();
  out.push("the runs drawn:");
  for (const seed of seeds) {
    const weather = drawnWeather(seed), w = weather.draw;
    out.push(`  seed ${pad(seed, 4)} ${pad(weather.words, 28)} ${weather.time} (${String(Math.floor(w.hourCm / 100)).padStart(2, "0")}:${String(Math.floor(((w.hourCm % 100) * 60) / 100)).padStart(2, "0")})${weather.wind ? `, wind ${Math.hypot(weather.wind[0], weather.wind[2]).toFixed(1)} m/s` : ""}${weather.chill ? `, chill ${Math.round(weather.chill * 1000)}` : ""}`);
    const key = weather.kind + (w.windy ? "+wind" : "");
    if (!groups.has(key)) groups.set(key, { runs: 0, times: [], rs: [] });
    const g = groups.get(key);
    g.runs++;
    g.times.push(weather.time);
    for (const scenario of DRAW_ROWS) g.rs.push(simulate({ scenario, seed, seconds, weather }));
  }
  out.push("");
  out.push(`${pad("weather", 11)} ${pad("runs", 5)} ${pad("times", 24)} ${pad("landed/blows", 13)} ${pad("first land", 13)} ${pad("dashes", 7)} ${pad("run s", 6)} doing (s a bout)`);
  for (const [key, g] of [...groups].sort()) {
    const rs = g.rs, sum = (f) => rs.reduce((x, r) => x + (f(r) || 0), 0);
    const lands = rs.map((r) => r.firstLandS).filter((x) => x !== null);
    const doing = {};
    for (const r of rs) for (const [k, v] of Object.entries(r.weather.doing)) doing[k] = (doing[k] || 0) + v;
    out.push(`${pad(key, 11)} ${pad(g.runs, 5)} ${pad(g.times.join(","), 24)} ${pad(`${sum((r) => r.landed)}/${sum((r) => r.blows)}`, 13)} ${pad(lands.length ? `${(lands.reduce((a, b) => a + b, 0) / lands.length).toFixed(1)}s (${lands.length}/${rs.length})` : "never", 13)} ${pad(sum((r) => r.weather.dashes), 7)} ${pad(sum((r) => r.weather.runS).toFixed(1), 6)} ${Object.entries(doing).map(([k, v]) => `${k} ${(v / rs.length).toFixed(1)}`).join(", ") || "-"}`);
  }
  return out.join("\n");
}

export function table(seconds = 40, seeds = [1, 2, 3], scenarios = Object.keys(SCENARIOS), loadouts = Object.keys(LOADOUTS), knobs = {}, build = null, playerBuild = null) {
  const rows = [];
  for (const sc of scenarios) for (const lo of loadouts) {
    const rs = seeds.map((seed) => simulate({ loadout: lo, scenario: sc, seed, seconds, knobs, build, playerBuild }));
    const avg = (f) => rs.reduce((x, r) => x + (f(r) ?? NaN), 0) / rs.length;
    const firsts = rs.map((r) => r.firstLandS).filter((x) => x !== null);
    rows.push({
      scenario: sc, loadout: lo, bpm: avg((r) => r.blowsPerMin), land: rs.reduce((x, r) => x + r.landed, 0) / Math.max(1, rs.reduce((x, r) => x + r.landed + r.missed + r.guarded + r.turned, 0)),
      suit: rs[0].suit, turned: rs.reduce((x, r) => x + r.turned, 0), landed: rs.reduce((x, r) => x + r.landed, 0),
      dress: rs[0].dress ? { ended: Math.max(...rs.map((r) => r.dress.ended ?? Infinity)), took: rs.reduce((x, r) => x + r.dress.took, 0), broke: rs.filter((r) => r.dress.broke).length, worn: [...new Set(rs.map((r) => r.dress.worn))].join(","),
        back: { trips: rs.reduce((x, r) => x + r.dress.back.trips, 0), took: rs.reduce((x, r) => x + r.dress.back.took, 0), broke: rs.reduce((x, r) => x + r.dress.back.broke, 0), seeds: rs.filter((r) => r.dress.back.trips).length, first: rs.map((r) => r.dress.back.at[0]).filter((x) => x !== undefined) } } : null,
      trips: rs.reduce((x, r) => x + r.gear.trips, 0), held: rs.map((r) => r.gear.holds.replace(/\d+:\d=/g, "")),
      guarded: rs.reduce((x, r) => x + r.guarded, 0), firstLand: firsts.length ? Math.max(...firsts) : null, firstBlow: Math.max(...rs.map((r) => r.firstBlowS ?? Infinity)),
      wind: avg((r) => r.wind.mean), windMin: Math.min(...rs.map((r) => r.wind.min)), gasps: rs.reduce((x, r) => x + r.wind.gasps, 0),
      gap: avg((r) => r.meanGapS), guard: avg((r) => r.guardShare), dist: avg((r) => r.holdDist), reach: rs[0].reach,
      why: rs.reduce((o, r) => { for (const [k, v] of Object.entries(r.why)) o[k] = (o[k] || 0) + v / 1000 / rs.length; return o; }, {}),
      modes: rs.reduce((o, r) => { for (const [k, v] of Object.entries(r.modes)) o[k] = (o[k] || 0) + v / 1000 / rs.length; return o; }, {}),
      live: rs.reduce((o, r) => { for (const w of ["onClone", "onPlayer"]) for (const k of ["n", "hurt", "moving"]) o[w][k] += r.live[w][k]; for (const k of ["n", "stopped", "through"]) o.met[k] += r.live.met[k]; o.waryS += r.live.waryS / rs.length; return o; }, { onClone: { n: 0, hurt: 0, moving: 0 }, onPlayer: { n: 0, hurt: 0, moving: 0 }, waryS: 0, met: { n: 0, stopped: 0, through: 0 } }),
    });
  }
  return rows;
}

const f2 = (x) => (x === null || !Number.isFinite(x) ? "  -  " : x.toFixed(2));
export function print(rows, detail = false) {
  const out = ["scenario  loadout        blows/min land%  guarded firstLand(s,worst) firstBlow(s) gap(s) guard%  dist  reach wind(mean,min) gasps"];
  for (const r of rows) {
    out.push(`${r.scenario.padEnd(9)} ${r.loadout.padEnd(14)} ${r.bpm.toFixed(1).padStart(8)} ${(100 * r.land).toFixed(0).padStart(5)} ${String(r.guarded).padStart(7)} ${f2(r.firstLand).padStart(18)} ${f2(r.firstBlow).padStart(12)} ${f2(r.gap).padStart(6)} ${(100 * r.guard).toFixed(0).padStart(6)} ${f2(r.dist)} ${f2(r.reach)} ${r.wind.toFixed(0).padStart(5)} ${r.windMin.toFixed(0).padStart(4)} ${String(r.gasps).padStart(4)}`);
    if (detail) {
      const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(1)}s`).join("; ");
      out.push(`    why not: ${top(r.why)}`);
      out.push(`    modes:   ${top(r.modes)}`);
      // (slice 3b: against a suit, what was turned and what it ended holding)
      if (r.suit) {
        const ended = Object.entries(r.held.reduce((o, h) => ((o[h] = (o[h] || 0) + 1), o), {})).map(([h, n]) => `${h} ×${n}`).join(", ");
        out.push(`    armour:  suit ${r.suit}; landed ${r.landed}, turned ${r.turned}; rack trips ${r.trips}; ended holding ${ended}`);
      }
      // (the armour stand, slice 2: when it was dressed (the worst seed),
      // the takes, what it wore by kind head to feet (0 none .. 4 heavy
      // plate), the seeds it broke off in)
      if (r.dress) out.push(`    stand:   dressed by ${f2(r.dress.ended)}s; took ${r.dress.took}; wore ${r.dress.worn}; broke off ${r.dress.broke}; landed ${r.landed}, turned ${r.turned}`);
      // (slice 3: its trips back mid-fight: how many, in how many seeds, the
      // takes, broken off, and when the first began (earliest, latest))
      if (r.dress) { const b = r.dress.back; out.push(`    back:    ${b.trips} trips in ${b.seeds} seeds; took ${b.took}; broke off ${b.broke}${b.first.length ? `; first at ${f2(Math.min(...b.first))}..${f2(Math.max(...b.first))}s` : ""}`); }
    }
  }
  return out.join("\n");
}

// (the bow, slice 4) The bow duels, `mode` a DUEL_SIM_BOW: each scenario
// over the seeds, its lines: who won (the archer: a torso or head hit
// before the other came within 1.6 m (the clone: its first blow landed);
// the other: there first; none in time), the arrows (loosed, on the body
// by part, the shield, the room), when the first fell and the first leg
// hit came (worst seed), the distance the clone kept with its bow in hand,
// its change-overs, fetches and pulls, and (choosing) when it took the bow.
export function bowTable(seconds = 40, seeds = [1, 2, 3], mode = SIM_BOW, knobs = {}, build = null) {
  const out = [];
  for (const sc of BOW_RUNS[mode] || []) {
    const rs = seeds.map((seed) => simulate({ scenario: sc, seed, seconds, knobs, build, bow: true, start: BOW_SCENARIOS[sc].start ?? 10 }));
    const BSc = BOW_SCENARIOS[sc];
    const sum = (f) => rs.reduce((x, r) => x + (f(r) || 0), 0);
    const parts = (who) => { const o = {}; for (const r of rs) for (const [k, v] of Object.entries(r.bow.hits[who])) o[k] = (o[k] || 0) + v; return Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ") || "none"; };
    const wins = { archer: 0, melee: 0, none: 0 };
    for (const r of rs) {
      const b = r.bow;
      let arch = null, other = null;
      if ((BSc.clone === "bow" || mode === "choose") && !BSc.archer) { arch = b.felled.player; other = b.reached; }
      else if (BSc.archer && BSc.clone !== "bow") { arch = b.felled.clone; other = b.firstLand; }
      else if (BSc.archer && BSc.clone === "bow") { arch = b.felled.player; other = b.felled.clone; } // (both archers: "archer" is the clone)
      if (arch !== null && (other === null || arch <= other)) wins.archer++; else if (other !== null) wins.melee++; else wins.none++;
    }
    const worst = (f) => { const v = rs.map(f).filter((x) => x !== null && x !== undefined); return v.length ? `${Math.min(...v).toFixed(1)}..${Math.max(...v).toFixed(1)}s (${v.length}/${rs.length})` : "never"; };
    const lines = [`${sc.padEnd(12)} clone ${BSc.clone}${BSc.archer ? ", you shoot" : ""}${BSc.shield ? `, your ${BSc.shield} up` : ""}: wins ${BSc.archer && BSc.clone !== "bow" ? "you" : "the clone's bow"} ${wins.archer}, ${BSc.archer && BSc.clone !== "bow" ? "the clone" : BSc.archer ? "your bow" : "you (reached it)"} ${wins.melee}, none ${wins.none}`];
    if (sum((r) => r.bow.shots.clone)) lines.push(`    its arrows: ${sum((r) => r.bow.shots.clone)} loosed; on you: ${parts("clone")}; your shield ${sum((r) => r.bow.shield.clone)}; the room ${sum((r) => r.bow.room.clone)}; you fell ${worst((r) => r.bow.felled.player)}; first leg hit ${worst((r) => r.bow.legsAt.player)}`);
    if (sum((r) => r.bow.shots.player)) lines.push(`    your arrows: ${sum((r) => r.bow.shots.player)} loosed; on it: ${parts("player")}; its shield ${sum((r) => r.bow.shield.player)}; the room ${sum((r) => r.bow.room.player)}; it fell ${worst((r) => r.bow.felled.clone)}; its first blow landed ${worst((r) => r.bow.firstLand)}`);
    if (sum((r) => r.bow.distN)) lines.push(`    bow in hand: dist mean ${(sum((r) => r.bow.distSum) / sum((r) => r.bow.distN)).toFixed(1)} m, ${Math.min(...rs.map((r) => r.bow.distMin)).toFixed(1)}..${Math.max(...rs.map((r) => r.bow.distMax)).toFixed(1)}; reached ${worst((r) => r.bow.reached)}`);
    // (throwing, slice 3: its bow thrown at the change-over, and taken up again)
    if (sum((r) => r.bow.thrown.length)) {
      const ds = rs.flatMap((r) => r.bow.thrown.map((t) => t.d)), hits = {};
      for (const r of rs) for (const [k, v] of Object.entries(r.throw.hits.clone)) hits[k] = (hits[k] || 0) + v;
      lines.push(`    its bow thrown ${ds.length} (first ${worst((r) => (r.bow.thrown[0] || {}).at)}; at ${Math.min(...ds).toFixed(1)}..${Math.max(...ds).toFixed(1)} m; a full wind-up ${rs.reduce((x, r) => x + r.bow.thrown.filter((t) => t.share >= 1000).length, 0)}); on you: ${Object.entries(hits).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}, the room ${sum((r) => r.throw.room.clone.lying + r.throw.room.clone.stuck)}; drew its stowed ${sum((r) => r.bow.drew)}; took a bow up again ${sum((r) => r.bow.retook.length)} (first ${worst((r) => (r.bow.retook[0] || {}).at)}), arrows back in it ${sum((r) => r.bow.refilled)}; loosed after ${sum((r) => r.bow.shotsAfter)}`);
    }
    lines.push(`    change-overs ${sum((r) => r.bow.changes.length)} (${[...new Set(rs.flatMap((r) => r.bow.changes.map((c) => `to ${c.to}`)))].join(", ") || "-"}; first ${worst((r) => (r.bow.changes[0] || {}).at)}); fetches ${sum((r) => r.bow.archer.fetches)} (in the quiver ${sum((r) => r.bow.fetched)}); pulls ${sum((r) => r.bow.archer.pulls)} done, ${sum((r) => r.bow.archer.pullsStopped)} stopped; let down ${sum((r) => r.bow.archer.letdowns)}`);
    if (mode === "choose") lines.push(`    took the bow ${worst((r) => r.bow.took && r.bow.took.at)}; at ${rs.map((r) => (r.bow.took ? r.bow.took.d.toFixed(1) + " m" : "-")).join(", ")}; trips ${sum((r) => r.gear.trips)}; then shot ${sum((r) => r.bow.shots.clone)}; ended holding ${[...new Set(rs.map((r) => r.bow.holding.replace(/\d+:\d=/g, "")))].join(" | ")}`);
    if (rs[0].dress) lines.push(`    stand: wore ${[...new Set(rs.map((r) => r.dress.worn))].join(",")} (head to feet, 0 none .. 4 heavy plate); dressed by ${worst((r) => r.dress.ended)}`);
    out.push(lines.join("\n"));
  }
  return out.join("\n");
}

// (throwing, slice 2) The throwing duels, `mode` a DUEL_SIM_THROW: each
// scenario over the seeds, its lines: who won (the thrower: a point in the
// torso or head before the other's first landed blow, or before its own
// point fells it; else the other; none in time), the things thrown (how
// many; what led them in; on the body by part; lodged; the shield; the
// room, lying or stuck), when the first felled and the first leg hit came
// (worst seed), the distance at its throws, its let-downs, draws of what
// it had stowed, pulls and pick-ups, how long it spent sidestepping your
// wind-ups, and what it ended holding.
export function throwTable(seconds = 40, seeds = [1, 2, 3], mode = SIM_THROW, knobs = {}, build = null) {
  const out = [];
  for (const sc of THROW_RUNS[mode] || []) {
    const TSc = THROW_SCENARIOS[sc];
    const rs = seeds.map((seed) => simulate({ scenario: sc, seed, seconds, knobs, build, throwing: true, start: TSc.start ?? (TSc.thrower ? 10 : 7) }));
    const sum = (f) => rs.reduce((x, r) => x + (f(r) || 0), 0);
    const tally = (f) => { const o = {}; for (const r of rs) for (const [k, v] of Object.entries(f(r))) o[k] = (o[k] || 0) + v; return Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ") || "none"; };
    const worst = (f) => { const v = rs.map(f).filter((x) => x !== null && x !== undefined); return v.length ? `${Math.min(...v).toFixed(1)}..${Math.max(...v).toFixed(1)}s (${v.length}/${rs.length})` : "never"; };
    const wins = { clone: 0, you: 0, none: 0 };
    for (const r of rs) {
      const t = r.throw, theirs = t.felled.player, yours = t.felled.clone, blow = r.throw.firstLand;
      // (the clone wins by felling you or its first landed blow; you by felling it)
      const cAt = [theirs, blow].filter((x) => x !== null), cloneAt = cAt.length ? Math.min(...cAt) : null;
      if (cloneAt !== null && (yours === null || cloneAt <= yours)) wins.clone++; else if (yours !== null) wins.you++; else wins.none++;
    }
    const lines = [`${sc.padEnd(11)} clone ${TSc.clone}${TSc.stowed ? ` (${TSc.stowed} stowed)` : ""}${TSc.thrower ? `, you throw ${TSc.thrower}s` : ""}${TSc.shield ? `, your ${TSc.shield} up` : ""}: wins the clone ${wins.clone} (felled you or landed a blow), you ${wins.you}, none ${wins.none}; ended ${worst((r) => { const x = [r.throw.felled.player, r.throw.felled.clone, r.throw.firstLand].filter((y) => y !== null); return x.length ? Math.min(...x) : null; })}`];
    if (sum((r) => r.throw.throws.clone)) {
      const ds = rs.flatMap((r) => r.throw.at);
      lines.push(`    its throws: ${sum((r) => r.throw.throws.clone)} (first ${worst((r) => r.throw.firstThrow)}; at ${Math.min(...ds).toFixed(1)}..${Math.max(...ds).toFixed(1)} m, mean ${(ds.reduce((a, b) => a + b, 0) / ds.length).toFixed(1)}); led by ${tally((r) => r.throw.leads.clone)}; on you: ${tally((r) => r.throw.hits.clone)}; lodged ${sum((r) => r.throw.lodged.clone)}; your shield ${sum((r) => r.throw.shield.clone)}; the room: lying ${sum((r) => r.throw.room.clone.lying)}, stuck ${sum((r) => r.throw.room.clone.stuck)}; you fell ${worst((r) => r.throw.felled.player)}; first leg hit ${worst((r) => r.throw.legsAt.player)}`);
    } else lines.push(`    its throws: none`);
    if (sum((r) => r.throw.throws.player)) lines.push(`    your throws: ${sum((r) => r.throw.throws.player)}; led by ${tally((r) => r.throw.leads.player)}; on it: ${tally((r) => r.throw.hits.player)}; lodged ${sum((r) => r.throw.lodged.player)}; its shield ${sum((r) => r.throw.shield.player)}; the room: lying ${sum((r) => r.throw.room.player.lying)}, stuck ${sum((r) => r.throw.room.player.stuck)}; it fell ${worst((r) => r.throw.felled.clone)}; its first blow landed ${worst((r) => r.throw.firstLand)}`);
    lines.push(`    let down ${sum((r) => r.throw.thrower.letdowns)}; drew its stowed ${sum((r) => r.throw.drawn)}; pulled ${sum((r) => r.throw.pulled)} (stopped ${sum((r) => r.throw.archer.pullsStopped)}); picked up ${sum((r) => r.throw.picked)}; sidestepping your wind-ups ${(sum((r) => r.throw.thrower.dodgeS) / rs.length).toFixed(1)} s a run; its blows landed ${sum((r) => r.landed)} (first ${worst((r) => r.throw.firstLand)}); ended holding ${[...new Set(rs.map((r) => r.throw.holding.replace(/\d+:\d=/g, "") || "nothing"))].join(" | ")}`);
    out.push(lines.join("\n"));
  }
  return out.join("\n");
}

// ---- (the arena, slice 3) the arena scenarios: each { P, C (starts, m),
// move(P, C, t, dt, walk) (the player's script; walk(to, v) walks it its
// way to `to` at v m/s), loadout, walkIn (a new clone's walk-in to its
// rack first: from its edge only), losing } run by simulate as any, in the
// arena ----
const standAt = (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt);
export const ARENA_SCENARIOS = {
  // a new clone at its edge, you standing in the keep: it walks in to its rack, then to you
  walkin: { P: [0, 0, -2], C: [0, 0, 27.5], move: standAt, walkIn: true },
  // both from the edges; you walk in to the middle of the keep and stand
  meet: { P: [0, 0, -27.5], C: [0, 0, 27.5], walkIn: true, move: (P, C, t, dt, walk) => { if (Math.hypot(P.pos[0], P.pos[2] + 1) > 0.5) walk([0, 0, -1], WALK_V()); turnTo(P, yawFacing(P.pos, C.pos), dt); } },
  // you on the upper floor, the clone on the keep's floor: up the stair to you
  upper: { P: [7, 3, -2], C: [0, 0, 4], move: standAt },
  // you in the hollow below the upper floor's 4 m face, the clone up there: the way round, no drop past its legs
  hollow: { P: [11.5, -1, -2], C: [7, 3, -2], move: standAt },
  // the same, the clone losing (less blood than you by clone.losing_pm): it drops straight down to you
  hollowlosing: { P: [11.5, -1, -2], C: [7, 3, -2], move: standAt, losing: true },
};
export function arenaTable(seconds = 40, seeds = [1, 2, 3]) {
  const out = ["arena     loadout   took(s) meet(s)  meet at      max y  drops(m, worst) jumps routed%  blows/min land%"];
  for (const [name, A] of Object.entries(ARENA_SCENARIOS)) {
    const rs = seeds.map((seed) => simulate({ scenario: "still", seed, seconds, arena: A, loadout: A.loadout || "sword" }));
    const avg = (f) => { const v = rs.map(f).filter((x) => Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
    const f = (x, n = 1) => (Number.isFinite(x) ? x.toFixed(n) : "-");
    const worst = Math.max(0, ...rs.flatMap((r) => r.arena.drops));
    const at = rs.find((r) => r.arena.meetAt) ? rs.find((r) => r.arena.meetAt).arena.meetAt.map((x) => x.toFixed(1)).join(",") : "-";
    const land = rs.reduce((a, r) => a + r.landed, 0) / Math.max(1, rs.reduce((a, r) => a + r.landed + r.missed + r.guarded + r.turned, 0));
    out.push(`${name.padEnd(9)} ${(A.loadout || "sword").padEnd(9)} ${f(avg((r) => r.arena.tookS)).padStart(7)} ${f(avg((r) => r.arena.meetS)).padStart(7)}  ${at.padEnd(12)} ${f(avg((r) => r.arena.maxY), 2).padStart(5)}  ${String(rs.reduce((a, r) => a + r.arena.drops.length, 0)).padStart(5)}, ${worst.toFixed(2).padStart(5)}    ${f(avg((r) => r.arena.jumps), 0).padStart(5)} ${f(100 * avg((r) => r.arena.routedS / seconds), 0).padStart(7)}  ${f(avg((r) => r.blowsPerMin)).padStart(9)} ${(100 * land).toFixed(0).padStart(5)}`);
    out.push(`    holding at the end: ${[...new Set(rs.map((r) => r.arena.holding))].join(" | ")}`);
  }
  return out.join("\n");
}
// ---- (hazards, slice 5) the clone in the living place: scenarios on the
// arena's hazards, each run with the clone's hazard layer on and (where it
// says `compare`) off (clone.hazards 0: the clone before slice 5). Each {
// P, C (starts, m), move, loadout, fresh (a place of its own: it is
// changed), floats (false: its kit sinks it), aflame, fire(b) (the `fire`
// frame the scenario burns with), say(rs) (its line) } ----
const blocksOf = (b, part, keep = () => true) => {
  const out = [], B = b.blocks;
  for (let id = b.groundCount; id < b.count; id++) if (b.plan.parts[b.boxes[b.owner[id]].part].name === part && keep(B[7 * id] / 1000, B[7 * id + 2] / 1000)) out.push(id);
  return out;
};
const meanOf = (rs, f) => { const v = rs.map(f).filter((x) => Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
const sec = (x) => (Number.isFinite(x) ? `${x.toFixed(1)} s` : "-");
const countOf = (rs, f) => `${rs.filter(f).length} of ${rs.length}`;
export const HAZARD_SCENARIOS = {
  // afloat in the cistern (its ice at the south end), you on the keep's floor: out by the nearest bank
  cistern: { P: [0, 0, -4], C: [6.4, -4.25, 5.6], move: standAt, compare: true,
    say: (rs) => `out of the water ${countOf(rs, (r) => r.hazards.outS !== null)} (mean ${sec(meanOf(rs, (r) => r.hazards.outS))}), swam ${sec(meanOf(rs, (r) => r.hazards.swimS))}, head under ${sec(meanOf(rs, (r) => r.hazards.underS))}, on the ice ${sec(meanOf(rs, (r) => (r.hazards.time.thinIce || 0)))}, ended at y ${meanOf(rs, (r) => r.arena.end[1]).toFixed(2)}` },
  // the same in heavy plate: it sinks, walks the bed, puts down its sword,
  // then (the readout and bodies, slice 5) takes its plate off, the
  // heaviest kind first, 2 s a kind: nine kinds of heavy plate off, it
  // floats (the server's strap test). (Not modelled: the faint at
  // breath.faint_ms and death at breath.dead_ms, which come first.)
  cisternplate: { P: [0, 0, -4], C: [6.4, -5.3, 5.6], move: standAt, floats: false, plate: 9,
    say: (rs) => `out of the water ${countOf(rs, (r) => r.hazards.outS !== null)}, put down its sword ${countOf(rs, (r) => r.hazards.dropped > 0)}, plate off ${meanOf(rs, (r) => r.hazards.shed).toFixed(1)} kinds, afloat ${countOf(rs, (r) => r.hazards.afloatS !== null)} (at ${sec(meanOf(rs, (r) => r.hazards.afloatS))}), head under ${sec(meanOf(rs, (r) => r.hazards.underS))}, out of wind under ${sec(meanOf(rs, (r) => r.hazards.breathless))}` },
  // to you across the keep's spikes (under the bridge's west span): round them
  spikes: { P: [-4.8, 0, 5.6], C: [-4.8, 0, 0.3], move: standAt, compare: true,
    say: (rs) => `on the spikes ${sec(meanOf(rs, (r) => r.hazards.time.spikes || 0))}, met you ${sec(meanOf(rs, (r) => r.arena.meetS))}, blows/min ${meanOf(rs, (r) => r.blowsPerMin).toFixed(1)}` },
  // out of the gate's passage to you past the frozen puddle: round it where it can
  ice: { P: [-7, 0, -5.5], C: [-7, 0, -12.6], move: standAt, compare: true,
    say: (rs) => `on the ice ${sec(meanOf(rs, (r) => r.hazards.time.ice || 0))}, met you ${sec(meanOf(rs, (r) => r.arena.meetS))}` },
  // the tower's first floor afire at its north-west, its smoke thick; you stand in it
  smoke: { P: [17, 3, 15.5], C: [12.5, 3, 11], move: standAt, compare: true,
    fire: (b) => ({ blocks: new Map(blocksOf(b, "tower-f1-n", (x) => x < 14).map((id) => [id, { heat: 900, lit: true, oil: 0 }])), smoke: new Map([[b.plan.rooms.findIndex((r) => r.name === "tower-1"), 700]]), items: new Map(), bodies: new Map() }),
    say: (rs) => `in the smoke ${sec(meanOf(rs, (r) => r.hazards.smokeS))} (thick ${sec(meanOf(rs, (r) => r.hazards.thickS))}), out of it at ${sec(meanOf(rs, (r) => r.hazards.smokeOut))}, by the fire ${sec(meanOf(rs, (r) => r.hazards.time.fire || 0))}, ended at y ${meanOf(rs, (r) => r.arena.end[1]).toFixed(2)}` },
  // aflame in the field south of the race: to the water
  aflame: { P: [2, 0, 13], C: [5, 0, 17], move: standAt, aflame: true, compare: true,
    say: (rs) => `put out in the water ${countOf(rs, (r) => Number.isFinite(r.hazards.dousedAt))} (mean ${sec(meanOf(rs, (r) => r.hazards.dousedAt))}), aflame ${sec(meanOf(rs, (r) => r.hazards.aflameS || 0))}` },
  // (the bodies, slice 2) aflame there with no water in its reach
  // (clone.douse_mm 1 m): it lies down and rolls the flames out
  aflamedry: { P: [2, 0, 13], C: [5, 0, 17], move: standAt, aflame: true, compare: true, knobs: { "clone.douse_mm": 1000000 },
    say: (rs) => `rolled out ${countOf(rs, (r) => Number.isFinite(r.hazards.rolledOut))} (mean ${sec(meanOf(rs, (r) => r.hazards.rolledOut ?? NaN))}), rolls ${meanOf(rs, (r) => r.hazards.rolls).toFixed(1)}, aflame ${sec(meanOf(rs, (r) => r.hazards.aflameS || 0))}` },
  // you under the chandelier on the tower's floor, the clone by its cleat on the third floor
  chandelier: { P: [15, 0, 13], C: [12.2, 9, 13.4], move: standAt, fresh: true, compare: true,
    say: (rs) => `took the chance ${countOf(rs, (r) => r.hazards.chances.includes("cut"))}, cut the rope ${countOf(rs, (r) => r.hazards.cut !== null)} (mean ${sec(meanOf(rs, (r) => r.hazards.cut ?? NaN))}), it fell on you ${countOf(rs, (r) => Number.isFinite(r.hazards.struck))}` },
  // you in the gate's passage under the portcullis, the clone on the gatehouse's roof
  gate: { P: [-7, 0, -14.3], C: [-5, 3.4, -11.6], move: standAt, fresh: true, compare: true,
    say: (rs) => `took the chance ${countOf(rs, (r) => r.hazards.chances.includes("use"))}, pulled the lever ${countOf(rs, (r) => r.hazards.used !== null)} (mean ${sec(meanOf(rs, (r) => r.hazards.used ?? NaN))}), the portcullis caught you ${countOf(rs, (r) => r.hazards.caught !== null)}` },
};
// (creatures, slice 1b: DUEL_SIM_KIND=1 runs CREATURE_SCENARIOS, the
// design's `orc` rows) The clone as an orc: a man's mind and a man's
// swings, in one of its three builds (creature.rs: muscled, herculean or
// pudgy; the figures without the draw's spread, its weight at its denser
// muscle, build::build_weight_g), against the still, strafing and circling
// players, beside a default man. What is modelled of its hide: the
// player's live weapon on it hurts only past the hide's yield (shear 32,
// impact 22; a man's 20, 15). The player's clicked blows are not resolved
// here: the strike test `a_sword_bites_less_deep_into_an_orc` and
// `the_strike_judges_an_orc_by_its_own_matter` measure those.
export const ORC_BUILDS = {
  muscled: { ...BUILDS.muscled, weight: 81041 },
  herculean: { ...BUILDS.herculean, weight: 155093 },
  pudgy: { ...BUILDS.pudgy, weight: 109619 },
};
export const CREATURE_SCENARIOS = {
  man: { kind: null, build: null },
  "orc muscled": { kind: "orc", build: ORC_BUILDS.muscled },
  "orc herculean": { kind: "orc", build: ORC_BUILDS.herculean },
  "orc pudgy": { kind: "orc", build: ORC_BUILDS.pudgy },
  // (creatures 5: a woman (her figures a man's default: the sim has no
  // sculpt, so she fights as a man here); the rarer kinds whole, at their
  // held figures and weights (creature.rs `held`; the undead's speed the
  // middle of its 800..950; a skeleton 16.1 kg, an automaton 125.6 kg, as
  // the page check weighed them), tireless, with their kinds' flags)
  woman: { kind: "woman", build: null },
  undead: { kind: "undead", build: { frame: 1000, muscle: 1000, fat: 1000, endurance: 1000, speed: 875, weight: 76705 } },
  skeleton: { kind: "skeleton", build: { frame: 1000, muscle: 1000, fat: 0, endurance: 1000, speed: 1000, weight: 16100 } },
  automaton: { kind: "automaton", build: { frame: 1100, muscle: 2000, fat: 0, endurance: 1000, speed: 900, weight: 125600 } },
};
// (creatures, slice 5: the design's 12.2 rows, each a kind's flags and
// stand-ins on the scripted players; `creature` is simulate's. Not
// modelled: the server (a blow's harm, a part off, the jam itself); a
// crawling or kneeling clone's blade is posed from a standing root, so its
// landings are a stand-in for the ground blow; `skeletonpush` is not
// here: the sim has no push of blows or shoves on a body)
const backOffAfter = (ms, v) => (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); if (t >= ms) { const dx = P.pos[0] - C.pos[0], dz = P.pos[2] - C.pos[2], d = Math.hypot(dx, dz) || 1; P.pos[0] += (dx / d) * v * dt; P.pos[2] += (dz / d) * v * dt; } };
// (a player who steps across slowly and swings every 2 s: noise a headless clone may hear)
const stepSwing = (P, C, t, dt) => { strafe(P, C, t, dt, Move.C.sv_maxspeed * Move.C.WALK / 2); SCENARIOS.swing(P, C, t, 0); };
const CREATURE_MOVES = { creatureBackoff: backOffAfter(15000, 0.15), stepSwing };
const FEARS = ["helpless", "flee", "cower", "plead", "evade"];
export const CREATURE_ROWS = {
  undeadlegs: { kind: "undead", creature: { posture: 7 }, scenario: "creatureBackoff", start: 3, compare: { kind: null, creature: { posture: 7 } } },
  undeadhurt: { kind: "undead", creature: { disarm: true }, scenario: "still", compare: { kind: null, creature: { disarm: true } } },
  // (its head taken mid-fight: 1.8 m off, within a step's and a swing's hearing)
  headless: { kind: "skeleton", creature: { blind: true, noise: true }, scenario: "stepSwing", start: 1.8 },
  "headless still": { kind: "skeleton", creature: { blind: true, noise: true }, scenario: "still", start: 1.8 },
  oil: { kind: "automaton", creature: { oilS: 40 }, scenario: "still", seconds: 44 },
  "jam elbow": { kind: "automaton", creature: { jam: "elbow" }, scenario: "still" },
  "jam knee": { kind: "automaton", creature: { posture: 1 }, scenario: "still" },
};
export function creatureRows(seconds = 40, seeds = [1, 2, 3]) {
  const out = ["creature rows (design 12.2): the kind's flags and stand-ins; `vs` the same stand-in as a man"];
  const row = (name, R, kind, creature) => {
    const rs = seeds.map((seed) => simulate({ scenario: R.scenario, seed, seconds: R.seconds || seconds, kind, creature, start: R.start || 3.5, build: kind && CREATURE_SCENARIOS[kind] ? CREATURE_SCENARIOS[kind].build : null }));
    const bpm = meanOf(rs, (r) => r.blowsPerMin), landed = rs.reduce((x, r) => x + r.landed, 0), blows = rs.reduce((x, r) => x + r.blows, 0);
    const fear = meanOf(rs, (r) => FEARS.reduce((x, m) => x + (r.creature.modes[m] || 0), 0) / 1000);
    const firsts = rs.map((r) => r.firstLandS).filter((x) => x !== null);
    let line = `${name.padEnd(16)} ${(kind || "man").padEnd(9)} blows/min ${bpm.toFixed(1).padStart(5)}, landed ${landed} of ${blows}, first landed ${firsts.length ? `${Math.max(...firsts).toFixed(1)} s (worst)` : "never"}, reached you ${countOf(rs, (r) => r.creature.firstNear !== null)} (mean ${sec(meanOf(rs, (r) => r.creature.firstNear ?? NaN))}), feared/helpless ${fear.toFixed(1)} s`;
    if (creature.blind) line += `, heard ${meanOf(rs, (r) => r.creature.blind.heard).toFixed(1)}, blind swings ${meanOf(rs, (r) => r.creature.blind.swings).toFixed(1)}`;
    if (creature.jam === "elbow") line += `, took its sword up ${countOf(rs, (r) => r.creature.took !== null)} (${[...new Set(rs.filter((r) => r.creature.took).map((r) => r.creature.took.hand))].join(",") || "-"} hand, mean ${sec(meanOf(rs, (r) => r.creature.took ? r.creature.took.at : NaN))})`;
    out.push(line);
    if (creature.oilS) {
      const per = (k) => Array.from({ length: 10 }, (_, i) => meanOf(rs, (r) => r.creature.oil[k][i] / Math.max(1, r.creature.oil.frames[i]) * 3600));
      out.push(`    by tenths of oil used: blows/min ${per("blows").map((x) => x.toFixed(0)).join(" ")}; m/min walked ${per("dist").map((x) => x.toFixed(0)).join(" ")}; seized at ${sec(meanOf(rs, (r) => r.creature.oil.seizedS ?? NaN))}`);
    }
  };
  for (const [name, R] of Object.entries(CREATURE_ROWS)) {
    row(name, R, R.kind, R.creature);
    if (R.compare) row(`  vs`, R, R.compare.kind, R.compare.creature);
  }
  // (sink: the automaton dropped in the cistern beside the man in heavy plate, `cisternplate`)
  const A = HAZARD_SCENARIOS.cisternplate;
  for (const [label, kind, plate] of [["sink", "automaton", 0], ["  vs cisternplate", null, A.plate]]) {
    const rs = seeds.map((seed) => simulate({ scenario: "still", seed, seconds, kind, arena: { ...A, plate }, loadout: "sword" }));
    out.push(`${label.padEnd(16)} ${(kind || "man").padEnd(9)} out of the water ${countOf(rs, (r) => r.hazards.outS !== null)} (mean ${sec(meanOf(rs, (r) => r.hazards.outS))}), plate shed ${meanOf(rs, (r) => r.hazards.shed).toFixed(1)}, put down its sword ${countOf(rs, (r) => r.hazards.dropped > 0)}, head under ${sec(meanOf(rs, (r) => r.hazards.underS))}`);
  }
  return out.join("\n");
}
export function creatureTable(seconds = 40, seeds = [1, 2, 3], players = ["still", "across", "circling"]) {
  const out = ["body           player     blows/min land%  firstLand(s,worst) live on it (n, hurt, would hurt a man)"];
  for (const [name, c] of Object.entries(CREATURE_SCENARIOS)) for (const sc of players) {
    const rs = seeds.map((seed) => simulate({ scenario: sc, seed, seconds, build: c.build, kind: c.kind }));
    const bpm = rs.reduce((x, r) => x + r.blowsPerMin, 0) / rs.length;
    const land = rs.reduce((x, r) => x + r.landed, 0) / Math.max(1, rs.reduce((x, r) => x + r.landed + r.missed + r.guarded + r.turned, 0));
    const firsts = rs.map((r) => r.firstLandS).filter((x) => x !== null);
    const n = rs.reduce((x, r) => x + r.live.onClone.n, 0), hurt = rs.reduce((x, r) => x + r.live.onClone.hurt, 0), man = rs.reduce((x, r) => x + (r.live.onClone.hurtMan || 0), 0);
    out.push(`${name.padEnd(14)} ${sc.padEnd(9)} ${bpm.toFixed(1).padStart(10)} ${(100 * land).toFixed(0).padStart(5)} ${f2(firsts.length ? Math.max(...firsts) : null).padStart(18)}   ${n}, ${hurt}, ${man}`);
  }
  return out.join("\n");
}

export function hazardTable(seconds = 40, seeds = [1, 2, 3]) {
  const out = ["hazards (slice 5): the clone in the living place, its hazard layer on (and off: clone.hazards 0)"];
  for (const [name, A] of Object.entries(HAZARD_SCENARIOS)) {
    for (const on of A.compare ? [true, false] : [true]) {
      const rs = seeds.map((seed) => simulate({ scenario: "still", seed, seconds, arena: { ...A, knobs: on ? A.knobs || {} : { ...(A.knobs || {}), "clone.hazards": 0 } }, loadout: A.loadout || "sword" }));
      const says = {};
      for (const r of rs) for (const [k, v] of Object.entries(r.hazards.says)) says[k] = (says[k] || 0) + v / 1000 / rs.length;
      out.push(`${name.padEnd(12)} ${on ? "on " : "off"}  ${A.say(rs)}`);
      if (on && Object.keys(says).length) out.push(`    it said: ${Object.entries(says).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(1)} s`).join("; ")}`);
    }
  }
  return out.join("\n");
}

// ---- (solid bodies, slice 5) the minds push: the clone and the hall's
// edges (hall.txt: the south walkway, its top 4 m up; its moat opening x
// -18..-14 at z -24, 6.2 m down onto the spikes; its court-side gap x
// -12..-9 at z -20.5, 4 m down to the terrace). Each run with its edge
// play on and off (clone.edge_pm 0), a landed blow shoving you back at
// `shove` m/s for a two-handed thrust, a heavy or the shield's shove, a third of it
// for the rest (modelled: no server here). Its line: your falls, the
// blows landed with a drop behind you (within clone.edge_drive_mm), its
// own time with its back near a drop, what it did for the edge ----
export const EDGE_SCENARIOS = {
  // you a metre from the moat opening, the clone on the walkway's inner side: the drop behind you
  moat: { place: "hall.txt", P: [-16, 4, -23], C: [-16, 4, -20.9], move: standAt, shove: 2 },
  // the same opening, the clone coming along the walkway from the west: round to put it behind you
  round: { place: "hall.txt", P: [-16, 4, -22.8], C: [-19.8, 4, -22.2], move: standAt, shove: 2 },
  // the court-side gap behind you (4 m down to the terrace)
  court: { place: "hall.txt", P: [-10.5, 4, -21.2], C: [-10.5, 4, -23.2], move: standAt, shove: 2 },
  // the clone with its back to the moat opening, you on the inner side
  back: { place: "hall.txt", P: [-16, 4, -21.2], C: [-16, 4, -23.3], move: standAt, shove: 2 },
};
export function edgeTable(seconds = 40, seeds = [1, 2, 3]) {
  const out = ["edges (solid bodies, slice 5): the clone's edge play on (and off: clone.edge_pm 0); a landed blow shoves you (modelled)"];
  for (const [name, A] of Object.entries(EDGE_SCENARIOS)) {
    for (const on of [true, false]) {
      const rs = seeds.map((seed) => simulate({ scenario: "still", seed, seconds, arena: { ...A, knobs: on ? {} : { "clone.edge_pm": 0 } }, loadout: A.loadout || "sword" }));
      const landed = rs.reduce((a, r) => a + r.edge.landed, 0), toEdge = rs.reduce((a, r) => a + r.edge.toEdge, 0);
      const kinds = {};
      for (const r of rs) for (const [k, v] of Object.entries(r.edge.kinds)) kinds[k] = (kinds[k] || 0) + v / rs.length;
      out.push(`${name.padEnd(7)} ${on ? "on " : "off"}  you fell ${countOf(rs, (r) => r.edge.youFell > 0)} (mean at ${sec(meanOf(rs, (r) => r.edge.fellAt ?? NaN))}), blows landed toward a drop ${toEdge} of ${landed}, its back near a drop ${sec(meanOf(rs, (r) => r.edge.backS))}${Object.keys(kinds).length ? `; ${Object.entries(kinds).map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(", ")}` : ""}`);
    }
  }
  return out.join("\n");
}

// (deathmatch, slice 4) A free-for-all in the hall: `count` minds, each
// choosing its foe by Target (the nearest it sees, held; one that hurt it
// first; not one `clone.target_crowd` others fight), walking to it by its
// way (Nav.route, Nav.stepBody) at a walk, faced to it. What is modelled:
// the blow (in reach, 1.4 m, a swing every FFA_SWING_MS; it lands one time
// in two, else it is guarded), the wounds (FFA_BLOWS landed blows kill: a
// kill credited to the last to land one) and the respawn (FFA_BACK_MS later
// at the spawn farthest from the living). Not the mind's own layers. Its
// counts: kills, the first kill's time, the share of time a living body is
// fought by FFA_CROWD or more (crowded), how often each changed its foe.
const FFA_SWING_MS = 900, FFA_BLOWS = 4, FFA_BACK_MS = 4000, FFA_CROWD = 2, FFA_REACH = 1.4;
export function ffa(seconds = 40, seed = 1, count = 6, knobs = {}, middle = false) {
  const AR = arenaPlace(false, "hall.txt"), o = NAV_OPTS(), rnd = lcg(seed * 7919);
  const spawns = [];
  for (let i = 1; i <= 99; i++) { const a = Place.anchor(AR.b, `spawn-${i}`); if (!a) break; spawns.push(a.pos.slice()); }
  const tk = { ...Target.knobs({}), ...knobs };
  const bodies = Array.from({ length: count }, (_, i) => ({ id: i + 1, feet: { pos: middle ? [3 * Math.cos(i + seed), -0.4, 3 * Math.sin(i + seed)] : spawns[(i * 5 + seed) % spawns.length].slice(), vy: 0, air: false }, yaw: 0, r: Nav.router(), aim: Target.create(), foe: null, hits: 0, lastBy: null, swingAt: -Infinity, deadAt: null }));
  let kills = 0, first = null, crowded = 0, living = 0;
  const dt = 1 / 30;
  for (let fr = 0; fr < seconds * 30; fr++) {
    const now = (fr * 1000) / 30;
    const list = bodies.map((b) => ({ id: b.id, pos: b.feet.pos, yaw: b.yaw, alive: b.deadAt === null, target: b.foe }));
    for (const b of bodies) {
      if (b.deadAt !== null) {
        if (now - b.deadAt >= FFA_BACK_MS) {
          const far = spawns.map((p) => ({ p, d: Math.min(...bodies.filter((x) => x.deadAt === null).map((x) => Math.hypot(x.feet.pos[0] - p[0], x.feet.pos[2] - p[2])), 99) })).sort((a, c) => c.d - a.d)[0].p;
          Object.assign(b, { feet: { pos: far.slice(), vy: 0, air: false }, r: Nav.router(), aim: Target.create(), foe: null, hits: 0, lastBy: null, deadAt: null });
        }
        continue;
      }
      const eye = [b.feet.pos[0], b.feet.pos[1] + 1.6, b.feet.pos[2]];
      const sees = (x) => { const c = [x.pos[0], x.pos[1] + 1.2, x.pos[2]], d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]], len = Math.hypot(...d); const h = len > 0.01 ? Place.ray(AR.b, eye, d.map((v) => v / len), len) : null; return !h || h.t >= len - 0.3; };
      b.foe = Target.choose(b.aim, { id: b.id, pos: b.feet.pos }, list, now, tk, sees);
      const f = b.foe === null ? null : bodies[b.foe - 1];
      if (!f) continue;
      const dx = f.feet.pos[0] - b.feet.pos[0], dz = f.feet.pos[2] - b.feet.pos[2], d = Math.hypot(dx, dz);
      b.yaw = Math.atan2(-dx, -dz);
      const prev = b.feet.pos.slice();
      if (d > FFA_REACH * 0.8) {
        const g = Nav.route(b.r, AR.nav, b.feet.pos, f.feet.pos, { ...o, maxDrop: SAFE_DROP }, now);
        if (g.goal) { const gx = g.goal[0] - b.feet.pos[0], gz = g.goal[1] - b.feet.pos[2], gd = Math.hypot(gx, gz), m = Math.min(gd, WALK_V() * dt); if (gd > 1e-6) { b.feet.pos[0] += (gx / gd) * m; b.feet.pos[2] += (gz / gd) * m; } }
        Nav.stepBody(b.feet, AR.b, prev, dt, !!g.jump, o);
      }
      if (d <= FFA_REACH && Math.abs(f.feet.pos[1] - b.feet.pos[1]) < 1 && now - b.swingAt >= FFA_SWING_MS) {
        b.swingAt = now;
        if (rnd() < 0.5) {
          f.hits++; f.lastBy = b.id;
          Target.hurt(f.aim, b.id, now);
          if (f.hits >= FFA_BLOWS) { f.deadAt = now; kills++; if (first === null) first = now / 1000; }
        }
      }
    }
    for (const b of bodies) {
      if (b.deadAt !== null) continue;
      living++;
      if (Target.fighting({ id: b.id, pos: b.feet.pos }, list, -1) >= FFA_CROWD) crowded++;
    }
  }
  return { kills, first, crowded: living ? crowded / living : 0, switches: bodies.reduce((a, b) => a + b.aim.switches, 0) / count / (seconds / 60) };
}
export function ffaTable(seconds = 40, seeds = [1, 2, 3]) {
  const out = [`free-for-all (deathmatch, slice 4): six minds in the hall choosing foes by Target; blows and wounds modelled (a blow in reach every ${FFA_SWING_MS} ms lands one time in two, ${FFA_BLOWS} kill)`];
  for (const [label, knobs, middle] of [["spawns, crowd on", {}, false], ["spawns, crowd off", { crowd: 99 }, false], ["middle, crowd on", {}, true], ["middle, crowd off", { crowd: 99 }, true]]) {
    const rs = seeds.map((seed) => ffa(seconds, seed, 6, knobs, middle));
    out.push(`  ${label.padEnd(18)} kills ${(rs.reduce((a, r) => a + r.kills, 0) / rs.length).toFixed(1)} a run, first kill ${sec(meanOf(rs, (r) => r.first ?? NaN))} (none in ${rs.filter((r) => r.first === null).length} of ${rs.length}), a body fought by ${FFA_CROWD}+ ${(100 * meanOf(rs, (r) => r.crowded)).toFixed(1)}% of the time, foes changed ${meanOf(rs, (r) => r.switches).toFixed(1)} a minute each`);
  }
  return out.join("\n");
}

// (the arena, slice 3) its choices of a place, by the rules main.js uses
// (Nav.highGround with a bow, Nav.nextCover against yours), walked by its
// way and its step (Nav.route, Nav.stepBody) at its run: no mind, no
// blows, the place's part of them only. Each: where it ends, how high,
// whether you see it, how long it took.
export function arenaSpots() {
  const AR = arenaPlace(), o = NAV_OPTS(), out = ["arena spots: its choices of a place (Nav), walked by its way at its run"];
  const walk = (from, choose, seconds, label) => {
    const s = { pos: from.slice(), vy: 0, air: false }, r = Nav.router();
    let spot = null, at = -Infinity, hops = 0, exposed = 0, reachedAt = null, maxDrop = 0, airFrom = null;
    const you = [0, 0, -4];
    for (let fr = 0; fr < seconds * 60; fr++) {
      const now = fr * 1000 / 60, dt = 1 / 60, prev = s.pos.slice();
      if (!spot || (now - at > 1500 && Math.hypot(spot.x - s.pos[0], spot.z - s.pos[2]) < 0.6)) {
        const next = choose(s.pos, you);
        if (next && (!spot || next.x !== spot.x || next.z !== spot.z)) { spot = next; hops++; }
        at = now;
      }
      const goal = spot ? [spot.x, spot.y, spot.z] : you;
      const g = Nav.route(r, AR.nav, s.pos, goal, { ...o, maxDrop: SAFE_DROP }, now);
      if (g.goal) { const dx = g.goal[0] - s.pos[0], dz = g.goal[1] - s.pos[2], dd = Math.hypot(dx, dz), m = Math.min(dd, RUN * dt); if (dd > 1e-6) { s.pos[0] += (dx / dd) * m; s.pos[2] += (dz / dd) * m; } }
      const wasAir = s.air;
      Nav.stepBody(s, AR.b, prev, dt, !!g.jump, o);
      if (!wasAir && s.air) airFrom = prev[1];
      if (wasAir && !s.air && airFrom !== null) maxDrop = Math.max(maxDrop, airFrom - s.pos[1]);
      if (spot && reachedAt === null && Math.hypot(spot.x - s.pos[0], spot.z - s.pos[2]) < 0.6 && Math.abs(spot.y - s.pos[1]) < 0.4) reachedAt = now / 1000;
      if (!Nav.covered(AR.b, [you[0], you[1] + 1.6, you[2]], s.pos)) exposed += dt;
    }
    out.push(`  ${label}: from [${from.join(", ")}] to [${s.pos.map((x) => x.toFixed(1)).join(", ")}], ${hops} place(s), first reached ${reachedAt === null ? "never" : `${reachedAt.toFixed(1)} s`}, seen by you ${exposed.toFixed(1)} s of ${seconds}, worst drop ${maxDrop.toFixed(2)} m`);
  };
  walk([0, 0, 8], (me, you) => Nav.highGround(AR.nav, me, you, { maxDrop: SAFE_DROP }), 15, "with a bow, the high ground (you at the keep's south)");
  walk([-20, 0, 20], (me, you) => Nav.highGround(AR.nav, me, you, { maxDrop: SAFE_DROP }), 20, "with a bow, from the field");
  walk([0, 0, 24], (me, you) => Nav.nextCover(AR.nav, me, you, { maxDrop: SAFE_DROP }), 20, "against your bow, cover to cover (you at the keep's south)");
  // its map: built how fast, and its ways found how fast
  let t = performance.now();
  Nav.build(AR.b, o);
  const buildMs = performance.now() - t;
  t = performance.now();
  for (let i = 0; i < 20; i++) Nav.find(AR.nav, [0, 0, 27.5], [7, 3, 0], SAFE_DROP);
  out.push(`  its map: built in ${buildMs.toFixed(0)} ms (grown ${3} ms a frame on the page), a way across the field and up the stair ${((performance.now() - t) / 20).toFixed(1)} ms`);
  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}` && SIM_THROW) {
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  const knobs = process.env.DUEL_SIM_THROWER === "0" ? { thrower: 0 } : {};
  if (SIM_WEATHER && SIM_WEATHER.wind) { // (weather, slice 8: in the wind, without its lead and with it)
    console.log("-- its throws not led for the wind (clone.wind_lead 0) --");
    console.log(throwTable(seconds, seeds, SIM_THROW, { ...knobs, wits: { "clone.wind_lead": 0 } }, process.argv[5] ? BUILDS[process.argv[5]] : null));
    console.log("-- led for the wind --");
  }
  console.log(throwTable(seconds, seeds, SIM_THROW, knobs, process.argv[5] ? BUILDS[process.argv[5]] : null));
} else if (import.meta.url === `file://${process.argv[1]}` && process.env.DUEL_SIM_KIND === "1") {
  // (creatures, slice 1b: the creature rows)
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  console.log(creatureTable(seconds, seeds));
  console.log("");
  console.log(creatureRows(seconds, seeds)); // (creatures 5)
} else if (import.meta.url === `file://${process.argv[1]}` && SIM_BOW) {
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  const knobs = process.env.DUEL_SIM_ARCHER === "0" ? { archer: 0 } : {};
  if (SIM_WEATHER && SIM_WEATHER.wind) { // (weather, slice 8: in the wind, without its lead and with it)
    console.log("-- its arrows not led for the wind (clone.wind_lead 0) --");
    console.log(bowTable(seconds, seeds, SIM_BOW, { ...knobs, wits: { "clone.wind_lead": 0 } }, process.argv[5] ? BUILDS[process.argv[5]] : null));
    console.log("-- led for the wind --");
  }
  console.log(bowTable(seconds, seeds, SIM_BOW, knobs, process.argv[5] ? BUILDS[process.argv[5]] : null));
} else if (import.meta.url === `file://${process.argv[1]}` && SIM_DRAW) {
  // (weather, slice 9: runs drawn as the server draws them, per weather)
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  console.log(drawTable(seconds, seeds));
} else if (import.meta.url === `file://${process.argv[1]}` && SIM_WEATHER) {
  // (weather, slice 8: the weather's rows, before and after)
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  console.log(weatherTable(seconds, seeds, SIM_WEATHER));
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  const only = process.argv[4] ? process.argv[4].split(",") : undefined;
  // (a fifth word: the clone's named body, BUILDS; a sixth: loadouts)
  // (and a seventh: the player's named body)
  const build = process.argv[5] ? BUILDS[process.argv[5]] : null, loadouts = process.argv[6] ? process.argv[6].split(",") : undefined;
  const playerBuild = process.argv[7] ? BUILDS[process.argv[7]] : null;
  console.log(print(table(seconds, seeds, only, loadouts, {}, build, playerBuild), true));
  // (the arena, slice 3: and the arena's scenarios, after the old room's)
  if (!only && !build && !loadouts) {
    console.log("");
    console.log(arenaTable(seconds, seeds));
    console.log(arenaSpots());
    console.log("");
    console.log(hazardTable(seconds, seeds)); // (hazards, slice 5)
    console.log("");
    console.log(edgeTable(seconds, seeds)); // (solid bodies, slice 5)
    console.log("");
    console.log(ffaTable(seconds, seeds)); // (deathmatch, slice 4)
  }
}
