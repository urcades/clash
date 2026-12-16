// The clever clone's gear (stage 3E-5, the eighth slice; design section
// 10): over Pace, the last layer. It changes weapons at a rack by its own
// choice, uses its shield (behind it in, the shove against a guard it has
// not got through), puts the shield on its back to take its weapon in two
// hands at a downed or knocked-open player and draws it again after, and
// with two weapons strikes with the hand its trials favour. Pure but for
// its own small memory `g`; its only chance is the pick at the rack, drawn
// from `rng` (its mind's, so the simulator repeats; none: the best).
//
//   Gear.create() → g;  Gear.reset(g);  Gear.on(knobs) (clone.gear)
//   Gear.score(ctx, weapon, hand, grip, s, youReach) → how well that item
//     does against the player as last seen: REACH_W × its reach over
//     theirs (± REACH_CAP m) + the share of its blows (Bout.trial: each
//     kind, the variants a few movements give, at the heights of the
//     player's head, chest, belly and thigh, from its striking distance)
//     that meet a part their guard (and shield) does not cover
//   Gear.blow(g, result) → its blow judged: "guarded" (met the guard or a
//     parry), "missed" (touched nothing) or "landed"
//   Gear.decide(g, view, d, ctx, knobs, now, rng) → { decision, guard, line, say }
//     off: `d` itself, ctx.guard, no line.
//     `line`: a wire line to send now (`stow 2 <h>`, `draw 2 <h>`,
//     `grip 2 <n>`), or null. A take at the rack goes as the feet's
//     (`take`, `takeFrom` "rack", `takeHand`, `takeItem`: Bout.takeLine).
//     ctx: { guard (Pace's), mine: { right, left } (each { weapon, row,
//     item } or null), grip (1|2: its weapon hand's), stowed (a weapon
//     id or null), rack ([{ place, item, weapon, row, pos }]: the filled
//     places it knows of), blade(weapon, hand, grip) (Bout.trial's `w` or
//     null), reach(weapon, hand, grip) (m), grips(weapon) ([1, 2]: the
//     grips that row has), speed (m/s: its run, or its walk when it cannot run), youSpeed (m/s: the fastest
//     the player has been seen moving lately, at least their walk), you (the player's
//     weapon id or null), swinging, pending (a line still unanswered),
//     regearMs (clone.regear_ms), walkIn (the arena: a new clone walks
//     in to its rack first, its first trip, for anything better at all) }
//
// Changing weapons (10): it goes to a rack only from the fight (not
// re-arming, evading or helpless: the feet's), at most once each regearMs,
// when either (a) the player took up another weapon since it last looked,
// or (b) STOPPED_N of its blows in a row were stopped by their guard or
// missed (Gear.blow); and
// only when it has the time: getting to the rack (at its run while it has
// the wind) and the take (TAKE_S) is quicker than the player can come
// within their reach of it there at the pace they have been seen moving
// (at least their walk: ctx.youSpeed). (The way back to the measure is not
// counted: it comes back facing them with the new weapon in hand.) What it takes is
// a rack item whose score beats what it holds by MARGIN: the best, or (fix-
// ups, call 1) any of those within knobs.pickMargin (gear.pick_margin_pm,
// PICK_MARGIN by default) of the best, drawn at random (`rng`), so the
// spear's reach does not win every trip. `g.picks` keeps each pick and
// what it was drawn from (the simulator's report). On the way it
// turns its back (the player may punish that); it gives up after TRIP_MS
// or when the item is gone.
// The shield: with a shield and a weapon, out-reached (the player's reach
// over its own by OUTREACH) and not striking, it raises the shield and
// comes in to its striking distance behind it; SHOVE_AFTER blows in a row
// stopped by the guard, its next blow is the shield's light (the shove),
// which loads that guard. (Fix-ups, 4.3) A shove that knocks the guard
// open (look.opened, seen within knobs.followMs after it) is followed at
// once by its weapon hand's light, uncharged, its pause not waited out.
// At a player down or knocked open, with a shield in one hand and a
// weapon that has a two-handed grip in the other, it stows the shield
// (`stow`), takes two hands (`grip 2 2`), and once the player has been up
// and closed UP_MS, goes back to one hand and draws the shield; a step not
// answered in STEP_MS is given up. (Fix-ups, 4.4)
// The spear in one hand with the other hand free takes two hands the same
// way over a player down (no shield to stow), and one again once it is up.
// Two weapons: the blow goes in the hand whose item scores better against
// the guard as seen (ties: the hands in turn).
// The armour it faces (items as matter, slice 3b; clone.armour, 0: as
// before): what the player wears, as seen (look.suit), weighs each trial
// blow by whether it gets through the piece over the height it is aimed at
// (Blade.through: a blow that does not counts clone.unfit_pm of one that
// does); against plate it also tries the neck. A suit seen changed since it
// last looked (or first seen, anything worn) is a reason to go to the rack,
// as a weapon the player took up is, for SEEN_MS.
// The bow (ranged, part 1, slice 4; the bow design's section 8): a bow on
// the rack (ctx.rack's `bow`: its own, place 37) is scored not by trials
// but by bowScore: BOW_W × how far off the player is (0 at ctx.bowNear or
// nearer, 1 halfway to ctx.bowFar or more) × a third of (1 + how slow they have
// been seen (1 at their walk or slower, 0 at a run) + whether they are
// unshielded (1, else 0)); likeliest when they are far, slow and
// unshielded, and never within ctx.bowNear. It is not taken
// against a player who holds a bow (it closes on them: Archer), nor with
// the other hand full (a bow needs both). Taking it, at the rack it first stows the
// weapon in its hand (`stow 2 <h>`), so that it can change over to it
// later (Archer). A further reason to go: the player seen farther than
// FAR_M for FAR_MS (only when a bow is on the rack), for which only the bow
// is considered (another blade does not answer distance). With a bow in both
// hands (ctx.bowHeld) it changes nothing else: Archer has it.
// (Firearms, slice 4: its own guns on the rack, ctx.rack's `gun`, are
// chosen the same way, by gunScore (the bow's × GUN_W ÷ BOW_W, 0 within
// Gunner.NEAR_M), against anything the player holds; a two-handed gun
// needs the other hand free; the weapon in hand stowed first, as for the
// bow. With a gun in hand ctx.bowHeld is true: Gunner has it.)
// (Throwing, slice 3: a bow lying on the floor, the one it threw, is in
// ctx.rack too, with `floor` its floor body and `pos` where it lies: scored
// and chosen as the rack's bow, the trip goes to it (Rack.ITEM_REACH) and
// takes it from the floor (`takeFrom` "floor"); the arrows it carries fill
// it, the server's.)
window.Gear = (() => {
  // (slice 5l: the decision is the core's, crates/core/src/gear.rs, with
  // its own copy of these numbers; the ones here are for the page's tests
  // and the simulator)
  const CLONE_BODY = 2; // (the clone's body, for its muscle)
  const STOPPED_N = 3; // blows in a row stopped or short: plainly not working
  const SHOVE_AFTER = 2; // blows in a row into the guard before a shove
  const TAKE_S = 0.5; // s a take at the rack costs it
  const MARGIN = 0.15; // a rack item's score over what it holds
  const REACH_W = 0.5, REACH_CAP = 0.6; // the reach's weight in the score, and its most (m)
  const TRIP_MS = 9000; // ms a trip to the rack is given up after
  const SEEN_MS = 10000; // ms the player's change of weapon is a reason to go
  const SHOVE_SLACK = 0.08; // m inside the farthest the shove meets the guard it shoves from (its senses err a few cm)
  const SHOVE_AIM = 1.3; // m: the shove aimed at the chest, before the guard
  const OUTREACH = 0.2; // m: out-reached by this, it comes in behind its shield
  const UP_MS = 700; // ms the player is up and closed before it draws its shield again
  const STEP_MS = 1500; // ms a stow, draw or grip asked is waited for
  const HEIGHTS = [0.92, 0.72, 0.55, 0.3]; // the head, chest, belly and thigh, of the height
  // the rack's wall (Rack's: the place's, the arena, slice 1)
  const wallZ = () => (window.Rack ? window.Rack.WALL_Z : -12);
  const BOW_W = 1.5; // the bow's score at its best (far, slow, unshielded)
  const GUN_W = 1.8; // (firearms, slice 4) a gun's, the same way: likelier than the bow
  const FAR_M = 8, FAR_MS = 2500; // the player this far, this long: a reason to go (a bow on the rack)

  const on = (k) => !!k && k.gear > 0;
  // the pick's margin (fix-ups, call 1: gear.pick_margin_pm, as a score:
  // per mille of one): the rack items scoring within it of the best are
  // picked among at random; 0, the best
  const PICK_MARGIN = 0.2;
  const create = () => ({ first: true, shove: null, lastChange: -Infinity, you: undefined, youChangedAt: -Infinity, suit: undefined, stopped: 0, guardStops: 0, trip: null, two: null, upSince: null, turn: 0, blowAt: -Infinity, trips: 0, shoves: 0, stows: 0, farSince: null, picks: [], follow: null, follows: 0, pushShoveAt: -Infinity });
  const reset = (g) => Object.assign(g, create(), { trips: g.trips, shoves: g.shoves, stows: g.stows, picks: g.picks, follows: g.follows });

  // (slice 5l: the decision is the core's, crates/core/src/gear.rs; it is
  // handed only what it reads, a weapon by its index in `weapons`, and asks
  // the ctx's closures through Core (blade, reach, grips); the trial of a
  // blow it runs itself)
  const STYLES = ["blade", "blade2", "spear", "spear1", "dagger", "fists", "shield"];
  const HEADS = { edged: 0, blunt: 1, piercing: 2 };
  const viewOf = (v) => v && {
    self: v.self && { pos: v.self.pos, radius: v.self.radius, reach: v.self.reach },
    other: v.other && { pos: v.other.pos, radius: v.other.radius, reach: v.other.reach, down: v.other.down, look: v.other.look && { guard: v.other.look.guard, opened: v.other.look.opened, suit: v.other.look.suit }, hands: v.other.hands && { shield: v.other.hands.shield, family: v.other.hands.family, plate: v.other.hands.plate, hand: v.other.hands.hand } },
  };
  // (Move.C's run and walk; Gunner's near: the bow's and the gun's scores)
  function paces(ctx) {
    const C = window.Move ? window.Move.C : { sv_maxspeed: 6, WALK: 0.35 };
    return { ...ctx, run: C.sv_maxspeed, walk: C.sv_maxspeed * C.WALK, gunNear: window.Gunner ? window.Gunner.NEAR_M : 3 };
  }
  function ctxOf(ctx) {
    const weapons = [], idx = new Map();
    const wi = (w) => { if (!idx.has(w)) { idx.set(w, weapons.length); weapons.push(w); } };
    const styleOf = (row) => (row ? String(window.Weapons.style(row)) : null);
    const held = (e) => { if (!e) return e; wi(e.weapon); return { item: e.item, weapon: e.weapon, style: styleOf(e.row) }; };
    const keep = window.Feet ? window.Feet.RACK_KEEP : 0.9, reachR = window.Rack ? window.Rack.REACH : 1.6, itemReach = window.Rack ? window.Rack.ITEM_REACH : 1.2;
    const rack = (ctx.rack || []).map((r) => {
      wi(r.weapon);
      const onFloor = r.floor !== undefined && r.floor !== null;
      const stand = onFloor ? [r.pos[0], r.pos[2]] : window.Rack && window.Rack.stand ? window.Rack.stand(r.place, keep) : [r.pos[0], wallZ() + keep]; // (its own rack's wall: stage 3E-5)
      return { place: r.place, item: r.item, weapon: r.weapon, style: styleOf(r.row), pos: r.pos, bow: r.bow, gun: r.gun, floor: r.floor, stand, reachR: onFloor ? itemReach : reachR };
    });
    const mine = { right: held(ctx.mine.right), left: held(ctx.mine.left) };
    return {
      out: paces({
        guard: ctx.guard, mine, grip: ctx.grip, stowed: ctx.stowed, rack, weapons, speed: ctx.speed, youSpeed: ctx.youSpeed, you: ctx.you, swinging: ctx.swinging, pending: ctx.pending, regearMs: ctx.regearMs,
        pushy: ctx.pushy, walkIn: ctx.walkIn, bowHeld: ctx.bowHeld, youBow: ctx.youBow, bowNear: ctx.bowNear, bowFar: ctx.bowFar,
        muscle: window.Weapons.musclePm ? window.Weapons.musclePm(CLONE_BODY) : 1000, feet: !!window.Feet,
      }),
      weapons,
    };
  }
  // What the core asks of the ctx's closures (core.js's gearDecide `kit`).
  function kitOf(ctx, weapons) {
    const blades = [], hand = (h) => (h ? "right" : "left");
    return [
      (w, h, g) => { const b = ctx.blade(weapons[w], hand(h), g); if (!b) return -1; blades.push(b); return blades.length - 1; },
      (i, f) => {
        const b = blades[i], { Motion } = window;
        if (f === 0) return STYLES.indexOf(b.style);
        if (f === 1) return b.row && b.rig ? window.Core.rowKey(b.row) : -1;
        if (f === 2) return b.row && b.rig && Motion && Motion.coreRig ? Motion.coreRig(b.rig).h : -1;
        return HEADS[window.Blade.headOf(b.row)] ?? 3;
      },
      (w, h, g) => ctx.reach(weapons[w], hand(h), g),
      (w) => { const gs = ctx.grips(weapons[w]) || []; return (gs.includes(1) ? 1 : 0) | (gs.includes(2) ? 2 : 0); },
    ];
  }

  // A blow of its own judged (the host's: "guarded" when it met the
  // player's guard or parry, "missed" when it touched nothing, else
  // "landed"): blows in a row stopped or short, and into the guard, counted.
  function blow(g, result) {
    Object.assign(g, window.Core.gearBlow(g, result));
  }

  // Its time (s) from M to `stand` at `speed` (m/s), and the player's (from
  // P, at `youSpeed`) to come within `within` (m, taken off in turn: their
  // reach and the two bodies' radii) of it: it has the time when its own,
  // with its takes, is no more than theirs. (Shared with Dress, its
  // mid-fight trip to its stand.)
  const there = (M, stand, speed) => Math.hypot(stand[0] - M[0], stand[1] - M[1]) / Math.max(0.1, speed);
  const yoursAt = (P, stand, youSpeed, ...within) => Math.max(0, within.reduce((d, w) => d - w, Math.hypot(stand[0] - P[0], stand[1] - P[1]))) / Math.max(0.1, youSpeed);

  // The bow's score against the player as last seen (see the header), and
  // a gun's (the core's).
  const bowScore = (view, ctx) => window.Core.call("gear_bow_score", [viewOf(view), paces(ctx), false], 3);
  const gunScore = (view, ctx) => window.Core.call("gear_bow_score", [viewOf(view), paces(ctx), true], 3);

  // gear_decide's arguments, the decision at 2, and its kit's questions
  // (null: off; slice 5r: also crossed with the clone's other layers)
  function args(g, view, d, ctx, knobs, now, rng = null) {
    if (!on(knobs) || !ctx || !view || !view.self || !view.other) return null;
    const { out, weapons } = ctxOf(ctx);
    return { args: [g, viewOf(view), d, out, knobs, now, typeof rng === "function"], kit: kitOf(ctx, weapons) };
  }
  // its answer kept (null: off): { decision, guard, line, say }
  function took(g, d, ctx, r) {
    if (!r) return { decision: d, guard: ctx ? ctx.guard : false, line: null, say: null };
    Object.assign(g, r[0]);
    return r[1];
  }
  function decide(g, view, d, ctx, knobs, now, rng = null) {
    const a = args(g, view, d, ctx, knobs, now, rng);
    return took(g, d, ctx, a && window.Core.gearDecide(...a.args.slice(0, 6), typeof rng === "function" ? rng : null, a.kit));
  }

  return { create, reset, on, decide, args, took, blow, bowScore, gunScore, GUN_W, BOW_W, FAR_M, FAR_MS, there, yours: yoursAt, STOPPED_N, SHOVE_AFTER, SHOVE_AIM, SHOVE_SLACK, TAKE_S, MARGIN, PICK_MARGIN, REACH_W, REACH_CAP, TRIP_MS, SEEN_MS, OUTREACH, UP_MS, STEP_MS, HEIGHTS };
})();
