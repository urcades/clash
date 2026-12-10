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
  const CLONE_BODY = 2; // (the clone's body, for its muscle)
  const STOPPED_N = 3; // blows in a row stopped or short: plainly not working
  const SHOVE_AFTER = 2; // blows in a row into the guard before a shove
  const TAKE_S = 0.5; // s a take at the rack costs it
  const MARGIN = 0.15; // a rack item's score over what it holds
  const REACH_W = 0.5, REACH_CAP = 0.6; // the reach's weight in the score, and its most (m)
  const TRIP_MS = 9000; // ms a trip to the rack is given up after
  const SEEN_MS = 10000; // ms the player's change of weapon is a reason to go
  const SHOVE_IN = 0.8; // × the shield's reach (plus its radius): the shove's distance when its path cannot be tried
  const SHOVE_SLACK = 0.08; // m inside the farthest the shove meets the guard it shoves from (its senses err a few cm)
  const SHOVE_AIM = 1.3; // m: the shove aimed at the chest, before the guard
  const SHOVE_STEP = 0.01; // m: the stands tried for the shove's reach
  const SHOVE_GRACE_MS = 150; // ms its shove is held to before its swing shows (the order's frame or two)
  const MEASURE = 1.2; // m: the measure it comes back to (the sim's report of the round trip only)
  const OUTREACH = 0.2; // m: out-reached by this, it comes in behind its shield
  const UP_MS = 700; // ms the player is up and closed before it draws its shield again
  const STEP_MS = 1500; // ms a stow, draw or grip asked is waited for
  const PUSH_SHOVE_MS = 2500; // (solid bodies, slice 5) ms between its shoves at a player near a drop
    const HEIGHTS = [0.92, 0.72, 0.55, 0.3]; // the head, chest, belly and thigh, of the height
  // (slice 3b: the part each height is, for the armour over it; and the
  // neck's height, tried too against plate)
  const HEIGHT_PARTS = ["head", "chest", "chest", "right-leg"], NECK = 0.83;
  const MOVES = [{ fwd: 0, side: 0 }, { fwd: 1, side: 0 }, { fwd: 0, side: 1 }, { fwd: 0, side: -1 }, { fwd: -1, side: 0 }];
  const TALL = 1.8, BODY_PAD = 0.1; // a 1.8 m body; m of body round the spot a blade still meets
  // the rack's wall (Rack's: the place's, the arena, slice 1)
  const wallZ = () => (window.Rack ? window.Rack.WALL_Z : -12);
  const HAND_N = { left: 0, right: 1 };
  const BOW_W = 1.5; // the bow's score at its best (far, slow, unshielded)
  const GUN_W = 1.8; // (firearms, slice 4) a gun's, the same way: likelier than the bow
  const FAR_M = 8, FAR_MS = 2500; // the player this far, this long: a reason to go (a bow on the rack)

  const on = (k) => !!k && k.gear > 0;
  // the pick's margin (fix-ups, call 1: gear.pick_margin_pm, as a score:
  // per mille of one): the rack items scoring within it of the best are
  // picked among at random; 0, the best
  const PICK_MARGIN = 0.2;
  // (fix-ups, 4.3) how long (ms) after its shove it looks for your guard
  // knocked open, for the quick blow (knobs.followMs, gear.follow_ms)
  const FOLLOW_MS = 400;
  const followMs = (k) => (k && Number.isFinite(k.followMs) ? Math.max(0, k.followMs) : FOLLOW_MS);
  const pickMargin = (k) => (k && Number.isFinite(k.pickMargin) ? Math.max(0, k.pickMargin) : PICK_MARGIN);
  const create = () => ({ first: true, shove: null, lastChange: -Infinity, you: undefined, youChangedAt: -Infinity, suit: undefined, stopped: 0, guardStops: 0, trip: null, two: null, upSince: null, turn: 0, blowAt: -Infinity, trips: 0, shoves: 0, stows: 0, farSince: null, picks: [], follow: null, follows: 0, pushShoveAt: -Infinity });
  const reset = (g) => Object.assign(g, create(), { trips: g.trips, shoves: g.shoves, stows: g.stows, picks: g.picks, follows: g.follows });

  const isShield = (e) => !!e && !!e.row && window.Weapons.style(e.row) === "shield";
  const isWeapon = (e) => !!e && !!e.row && !["shield", "fists"].includes(window.Weapons.style(e.row));
  const level = (g) => (g === null || g === undefined ? null : typeof g === "string" ? g : g < -0.33 ? "low" : g > 0.33 ? "high" : "mid");
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);

  // The player's guard as last seen: { guard, shield } as Blade.guarded
  // takes it; (slice 3b, with knobs that read armour and anything worn)
  // and `suit`, the suit of each piece seen, and `unfit`, what a blow that
  // does not get through it counts (clone.unfit_pm).
  const suitOf = (view) => { const look = (view.other || {}).look || {}; return Array.isArray(look.suit) && look.suit.some((x) => x > 0) ? look.suit : null; };
  function guardSeen(view, knobs) {
    const o = view.other || {}, look = o.look || {};
    const h = o.hands || {};
    // (fix-ups 3: and what its guard really covers: the look's level, the family, the shield's row)
    const out = { guard: level(look.guard), shield: h.shield || null, aim: typeof look.guard === "number" ? look.guard : null, family: h.family || null, plate: h.plate || null, hand: h.hand || null };
    const suit = window.Blade && window.Blade.armourOn(knobs) ? suitOf(view) : null;
    // (the owner's spear through plate: its own muscle, for a lance)
    if (suit) Object.assign(out, { suit, unfit: Math.max(0, Math.min(1000, Number(knobs.unfitPm) || 0)) / 1000, muscle: window.Weapons.musclePm ? window.Weapons.musclePm(CLONE_BODY) : 1000 });
    return out;
  }

  function score(ctx, weapon, hand, grip, s, youReach) {
    const { Bout, Attack, Blade } = window, w = ctx.blade(weapon, hand, grip), reach = ctx.reach(weapon, hand, grip);
    let open = 0, tried = 0;
    if (w) {
      const at = Math.max(0.5, 0.9 * reach);
      // (slice 3b: against plate, the neck too)
      const plate = !!s.suit && Blade.stuffOf(s.suit[2] | 0, 2) === "plate";
      const hs = plate ? [...HEIGHTS, NECK] : HEIGHTS, parts = plate ? [...HEIGHT_PARTS, "neck"] : HEIGHT_PARTS;
      for (const kind of ["light", "heavy"]) {
        const vs = new Set(MOVES.map((m) => Attack.variant({ ...m, ground: true, boost: false }, w.style, kind)));
        for (const v of vs) hs.forEach((f, i) => {
          tried++;
          const d = Bout.trial(w, kind, v, f * TALL, at, 0);
          if (d <= Blade.HIT + BODY_PAD && !Blade.guarded(s, f, 0)) open += !s.suit || Blade.through(w.row, v, s.suit, parts[i], s.muscle) ? 1 : s.unfit;
        });
      }
    }
    const share = tried ? open / tried : 0;
    const r = Number.isFinite(youReach) ? Math.max(-REACH_CAP, Math.min(REACH_CAP, reach - youReach)) : 0;
    return REACH_W * r + share;
  }

  // The farthest the player's middle may be (m, from its own) for the
  // shield's light (the shove, aimed `aim` m up, straight ahead) to meet
  // the body there, by the blade's own rule (Bout.trial within Blade.HIT of
  // a spot Blade.DEPTH nearer than the middle); 0: nowhere past `least`.
  const shoveFar = new WeakMap();
  function shoveReach(w, aim, least) {
    if (!w || !w.row) return 0;
    const key = `${w.hand}|${w.style}|${aim}|${least.toFixed(3)}`;
    let byRow = shoveFar.get(w.row);
    if (!byRow) shoveFar.set(w.row, (byRow = new Map()));
    if (byRow.has(key)) return byRow.get(key);
    const { Bout, Attack, Blade } = window, v = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, w.style, "light");
    let far = 0;
    for (let d = least; d <= least + 1.5; d += SHOVE_STEP) if (Bout.trial(w, "light", v, aim, Math.max(0.05, d - Blade.DEPTH), 0) <= Blade.HIT) far = d;
    byRow.set(key, far);
    return far;
  }

  // Whether the item in `hand` (ctx.mine's) swings in one hand as the
  // one-handed spear (Attack.style "spear1"), by ctx.blade.
  function spearInOne(ctx, hand) {
    const m = ctx.mine[hand], b = m && ctx.blade(m.weapon, hand, 1);
    return !!b && b.style === "spear1";
  }
  // its weapon hand (the right first) and the other
  function hands(mine) {
    const r = mine.right, l = mine.left;
    const weaponHand = isWeapon(r) ? "right" : isWeapon(l) ? "left" : null;
    const shieldHand = isShield(r) ? "right" : isShield(l) ? "left" : null;
    return { weaponHand, shieldHand, both: isWeapon(r) && isWeapon(l) && r.item !== l.item };
  }

  // A blow of its own judged (the host's: "guarded" when it met the
  // player's guard or parry, "missed" when it touched nothing, else
  // "landed"): blows in a row stopped or short, and into the guard, counted.
  function blow(g, result) {
    g.stopped = result === "guarded" || result === "missed" ? g.stopped + 1 : 0;
    g.guardStops = result === "guarded" ? g.guardStops + 1 : 0;
  }

  // Its time (s) from M to `stand` at `speed` (m/s), and the player's (from
  // P, at `youSpeed`) to come within `within` (m, taken off in turn: their
  // reach and the two bodies' radii) of it: it has the time when its own,
  // with its takes, is no more than theirs. (Shared with Dress, its
  // mid-fight trip to its stand.)
  const there = (M, stand, speed) => Math.hypot(stand[0] - M[0], stand[1] - M[1]) / Math.max(0.1, speed);
  const yoursAt = (P, stand, youSpeed, ...within) => Math.max(0, within.reduce((d, w) => d - w, Math.hypot(stand[0] - P[0], stand[1] - P[1]))) / Math.max(0.1, youSpeed);

  // The bow's score against the player as last seen (see the header).
  function bowScore(view, ctx) {
    const me = view.self, you = view.other, dist = Math.hypot(you.pos[0] - me.pos[0], you.pos[2] - me.pos[2]);
    const near = Number.isFinite(ctx.bowNear) ? ctx.bowNear : 5, farM = Number.isFinite(ctx.bowFar) ? ctx.bowFar : 12;
    const clamp = (x) => Math.max(0, Math.min(1, x));
    const C = window.Move ? window.Move.C : { sv_maxspeed: 6, WALK: 0.35 }, run = C.sv_maxspeed, walk = C.sv_maxspeed * C.WALK;
    const far = clamp((dist - near) / Math.max(0.1, (farM - near) / 2)), slow = clamp((run - (Number(ctx.youSpeed) || walk)) / Math.max(0.1, run - walk));
    const open = you.hands && you.hands.shield ? 0 : 1;
    return (BOW_W * far * (1 + slow + open)) / 3;
  }
  // (firearms, slice 4) A gun's score: the bow's, by GUN_W; never within
  // Gunner.NEAR_M (the bow's near, the gun's own).
  function gunScore(view, ctx) {
    const near = window.Gunner ? window.Gunner.NEAR_M : 3;
    return (bowScore(view, { ...ctx, bowNear: near }) * GUN_W) / BOW_W;
  }

  // The best rack item for its weapon hand, or null; with the time it would take.
  function choose(g, view, ctx, h, now, onlyBow = false, margin = MARGIN, rng = null) {
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    const s = guardSeen(view, g.knobs), youReach = Number.isFinite(you.reach) ? you.reach : 0;
    g.judged = null;
    const cur = ctx.mine[h.weaponHand], cs = cur ? score(ctx, cur.weapon, h.weaponHand, ctx.grip || 1, s, youReach) : 0;
    const other = ctx.mine[h.weaponHand === "right" ? "left" : "right"];
    const keep = window.Feet ? window.Feet.RACK_KEEP : 0.9, reachR = window.Rack ? window.Rack.REACH : 1.6;
    let best = null;
    const pool = []; // (each weapon that would do, the best place of each)
    for (const r of ctx.rack || []) {
      if (!r.bow && !r.gun && (onlyBow || !isWeapon(r) || (cur && r.weapon === cur.weapon))) continue;
      // (the bow: both hands, never against a bow: see the header)
      if (r.bow && (other || ctx.youBow)) continue;
      // (firearms, slice 4: a gun, not the one it holds; against anything)
      if (r.gun && cur && r.weapon === cur.weapon) continue;
      const grips = r.bow ? [2] : ctx.grips(r.weapon);
      const grip = grips.includes(1) ? 1 : 2;
      if (grip === 2 && other) continue; // (held only in two hands: the other hand is full)
      const sc = r.bow ? bowScore(view, ctx) : r.gun ? gunScore(view, ctx) : score(ctx, r.weapon, h.weaponHand, grip, s, youReach);
      if (sc < cs + margin) continue;
      // (throwing, slice 3: a bow lying on the floor, `floor` its body: it goes to it)
      const onFloor = r.floor !== undefined && r.floor !== null;
      const stand = onFloor ? [r.pos[0], r.pos[2]] : window.Rack && window.Rack.stand ? window.Rack.stand(r.place, keep) : [r.pos[0], wallZ() + keep]; // (its own rack's wall: stage 3E-5)
      const trip = there(M, stand, ctx.speed) + TAKE_S; // (to the rack and the take: back at the measure it faces them, its new weapon in hand)
      const yours = yoursAt(P, stand, ctx.youSpeed, youReach, me.radius, you.radius);
      // (what the design's round trip would be: on to the measure from the
      // rack, MEASURE m from the player; kept for the sim's report, never
      // the rule: g.judged)
      const back = Math.max(0, Math.hypot(stand[0] - P[0], stand[1] - P[1]) - MEASURE) / Math.max(0.1, ctx.speed);
      if (!g.judged || sc > g.judged.score || (sc === g.judged.score && trip < g.judged.trip)) g.judged = { place: r.place, weapon: r.weapon, score: sc, trip, round: trip + back, yours };
      if (trip > yours && margin === MARGIN) continue; // (the walk-in's first trip is made whatever the time: you are far off)
      // (the same weapon on both racks: the nearer)
      const it = { ...r, score: sc, was: cs, stand, reachR: onFloor ? (window.Rack ? window.Rack.ITEM_REACH : 1.2) : reachR, hand: h.weaponHand, trip, yours };
      const same = pool.findIndex((x) => x.weapon === r.weapon);
      if (same < 0) pool.push(it);
      else if (sc > pool[same].score || (sc === pool[same].score && trip < pool[same].trip)) pool[same] = it;
      if (best && (sc < best.score || (sc === best.score && trip >= best.trip))) continue;
      best = it;
    }
    // (fix-ups, call 1: not always the best: any weapon within the pick's
    // margin of it, drawn by its mind's chance; none: the best, as before)
    const near = best ? pool.filter((x) => x.score >= best.score - pickMargin(g.knobs)) : [];
    if (near.length > 1 && typeof rng === "function") best = near[Math.min(near.length - 1, Math.floor(rng() * near.length))];
    if (best) g.picks.push({ weapon: best.weapon, of: pool.map((x) => [x.weapon, Math.round(x.score * 1000) / 1000]), near: near.length });
    return best;
  }

  function decide(g, view, d, ctx, knobs, now, rng = null) {
    const off = { decision: d, guard: ctx ? ctx.guard : false, line: null, say: null };
    if (!on(knobs) || !ctx || !view || !view.self || !view.other) return off;
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    const h = hands(ctx.mine);
    let out = { ...d }, guard = ctx.guard, line = null, say = null;
    g.knobs = knobs;
    // what the player holds: a change seen
    if (g.you === undefined) g.you = ctx.you;
    else if (ctx.you !== g.you) { g.you = ctx.you; if (ctx.you) g.youChangedAt = now; }
    // (slice 3b) what the player wears: a change seen (or the first sight
    // of anything worn), when it reads armour
    // (only when what it holds would not get through it all: a weapon that
    // fits stays in hand)
    if (window.Blade && window.Blade.armourOn(knobs)) {
      const suit = suitOf(view), key = suit ? suit.join(",") : "";
      if (g.suit === undefined ? key !== "" : key !== g.suit) {
        const cur = h.weaponHand ? ctx.mine[h.weaponHand] : null, yr = Number.isFinite(you.reach) ? you.reach : 0;
        const sAs = guardSeen(view, knobs), sBare = { guard: sAs.guard, shield: sAs.shield, aim: sAs.aim, family: sAs.family, plate: sAs.plate, hand: sAs.hand };
        const unfit = !!cur && !!sAs.suit && score(ctx, cur.weapon, h.weaponHand, ctx.grip || 1, sAs, yr) < score(ctx, cur.weapon, h.weaponHand, ctx.grip || 1, sBare, yr) - 1e-9;
        g.suitChangedAt = unfit || !suit ? now : -Infinity;
      }
      g.suit = key;
    }
    const fight = !d.mode || d.mode === "fight";
    // (the bow: the player far off a while, a reason when a bow is on the rack)
    const distNow = Math.hypot(P[0] - M[0], P[1] - M[1]);
    const fightish = !d.mode || /^fight/.test(d.mode); // (Pace's "fight, running" too: chasing you)
    if (fightish && distNow > FAR_M) { if (g.farSince === null) g.farSince = now; } else g.farSince = null;
    const farWhy = g.farSince !== null && now - g.farSince >= FAR_MS && (ctx.rack || []).some((r) => r.bow || r.gun);

    // ---- the trip to the rack ----
    if (g.trip) {
      const t = g.trip, held = ctx.mine[t.hand];
      const there = (ctx.rack || []).find((r) => r.place === t.place && r.item === t.item);
      if (held && held.item === t.item) { g.trip = null; g.lastChange = now; g.stopped = 0; g.guardStops = 0; say = `took up the ${t.weapon}`; }
      else if (!there || now - t.at > TRIP_MS || !(fight || (t.bow && (fightish || d.mode === "rearm")))) { g.trip = null; g.lastChange = now; say = "gave up the rack"; }
      else {
        const near = Math.hypot(t.pos[0] - M[0], t.pos[2] - M[1]);
        out = { ...out, attack: null, crouch: false, dash: false, intent: "regear", mode: "regear", goal: t.stand, run: near > 1.5, pace: null };
        out.face = near < 1.5 ? yawTo(M, [t.pos[0], t.pos[2]]) : yawTo(M, t.stand);
        // (for the bow: no other take of its feet's (its hand emptied, they re-arm);
        // the weapon in its hand stowed at the rack first, once)
        if (t.bow) out.take = null;
        if (t.stow && near <= t.reachR + 1) { line = t.stow; t.stow = null; return { decision: { ...out, take: null }, guard: false, line, say: `its ${held ? held.weapon : "weapon"} stowed for the bow` }; }
        if (near <= t.reachR - 0.1 && !ctx.swinging && !ctx.pending) Object.assign(out, t.floor !== undefined ? { take: t.floor, takeFrom: "floor", takeHand: t.hand, takeItem: t.item } : { take: t.place, takeFrom: "rack", takeHand: t.hand, takeItem: t.item });
        return { decision: out, guard: false, line: null, say: say || (t.floor !== undefined ? `to the ${t.weapon} on the floor` : `to the rack for the ${t.weapon}`) };
      }
    }

    // (a bow in both hands: Archer's)
    if (ctx.bowHeld) return { decision: out, guard, line: null, say };

    // ---- the shield on its back for two hands, and back again ----
    // (solid bodies, slice 5: you near a drop behind you, ctx.pushy (Brink):
    // two hands on a spear held in one with the other hand free, kept while
    // it lasts)
    const pushy = Number(ctx.pushy) > 0;
    const openNow = !!you.down || !!(you.look && you.look.opened) || (pushy && !h.shieldHand && !!g.two && !g.two.shieldHand);
    if (openNow) g.upSince = null; else if (g.upSince === null) g.upSince = now;
    const wh = h.weaponHand || (g.two && g.two.hand);
    // (fix-ups, 4.3: not while its shove's quick blow is to come)
    if (!g.two && openNow && fight && h.shieldHand && h.weaponHand && !g.shove && g.follow === null && !ctx.stowed && !ctx.swinging && !ctx.pending && ctx.grips(ctx.mine[h.weaponHand].weapon).includes(2)) {
      g.two = { step: "stow", at: now, hand: h.weaponHand, shieldHand: h.shieldHand };
      g.stows++;
      line = `stow 2 ${HAND_N[h.shieldHand]}`;
      say = "shield on its back: two hands";
    } else if (!g.two && (you.down || pushy) && fight && !h.shieldHand && h.weaponHand && !ctx.mine[h.weaponHand === "right" ? "left" : "right"] && (ctx.grip || 1) !== 2 && !ctx.swinging && !ctx.pending && ctx.grips(ctx.mine[h.weaponHand].weapon).includes(2) && spearInOne(ctx, h.weaponHand)) {
      // (fix-ups, 4.4: the spear in one hand, the other free, over a lying
      // player: two hands on it, and one again once it is up)
      g.two = { step: "grip2", at: now, hand: h.weaponHand, shieldHand: null };
      line = "grip 2 2";
      say = "two hands on the spear";
    } else if (g.two) {
      const t = g.two, late = now - t.at > STEP_MS, closed = g.upSince !== null && now - g.upSince >= UP_MS;
      const step = (s, l) => { t.step = s; t.at = now; line = l; };
      if (!ctx.pending && !ctx.swinging) {
        if (t.step === "stow" && ctx.stowed && !ctx.mine[t.shieldHand]) step(closed ? "grip1" : "grip2", closed ? null : "grip 2 2");
        else if (t.step === "grip2" && (ctx.grip === 2 || late)) step(closed || late ? "grip1" : "two", null);
        else if (t.step === "two" && closed) step("grip1", ctx.grip === 2 ? "grip 2 1" : null);
        else if (t.step === "grip1" && (ctx.grip !== 2 || late) && !t.shieldHand) g.two = null;
        else if (t.step === "grip1" && (ctx.grip !== 2 || late)) step("draw", ctx.stowed && !ctx.mine[t.shieldHand] ? `draw 2 ${HAND_N[t.shieldHand]}` : null);
        else if (t.step === "draw" && (!ctx.stowed || late)) { g.two = null; say = ctx.stowed ? null : "shield drawn again"; }
        else if (t.step === "stow" && late) g.two = null;
      }
    }

    // ---- choosing to change at a rack ----
    if (!g.two && (fight || farWhy) && h.weaponHand && !ctx.swinging && !ctx.pending && now - g.lastChange >= ctx.regearMs) {
      const suitAt = Number.isFinite(g.suitChangedAt) ? g.suitChangedAt : -Infinity;
      const why = now - g.youChangedAt <= SEEN_MS && g.youChangedAt > g.lastChange ? "you changed weapons"
        : now - suitAt <= SEEN_MS && suitAt > g.lastChange ? "your armour" : g.stopped >= STOPPED_N ? "it is not getting through"
        : farWhy ? "you keep away" : g.first && ctx.walkIn ? "to arm" : null;
      // (the arena, slice 3: a new clone in the arena walks in from its
      // edge to its rack first, for anything there better than its plain
      // sword at all; ctx.walkIn)
      const best = why ? choose(g, view, ctx, h, now, why === "you keep away", why === "to arm" ? 1e-9 : MARGIN, rng) : null;
      g.first = false;
      if (best) {
        g.trip = { place: best.place, item: best.item, weapon: best.weapon, hand: best.hand, pos: best.pos, stand: best.stand, reachR: best.reachR, at: now, ...(best.floor !== undefined && best.floor !== null ? { floor: best.floor } : {}) };
        // (the bow: the weapon in hand stowed first, when nothing is)
        // (firearms, slice 4: a gun the same way)
        if (best.bow || best.gun) g.trip.bow = true;
        if ((best.bow || best.gun) && ctx.mine[best.hand] && !ctx.stowed) g.trip.stow = `stow 2 ${HAND_N[best.hand]}`;
        g.trips++;
        g.stopped = 0;
        out = { ...out, attack: null, intent: "regear", mode: "regear", goal: best.stand, face: yawTo(M, best.stand), run: true };
        return { decision: out, guard: false, line, say: `${why}: ${best.floor !== undefined && best.floor !== null ? `to the ${best.weapon} on the floor` : `to the rack for the ${best.weapon}`} (${best.score.toFixed(2)} over ${best.was.toFixed(2)})` };
      }
      if (why && now - g.youChangedAt > SEEN_MS) g.youChangedAt = -Infinity;
      if (why === "you keep away") g.farSince = now; // (asked again only after FAR_MS more)
      if (why && now - suitAt > SEEN_MS) g.suitChangedAt = -Infinity;
    }

    // ---- its shove running: it keeps in at its distance till the shove
    // is over (it does not step out of its own shove, as after a blow) ----
    if (g.shove) {
      if (ctx.swinging || now - g.shove.at < SHOVE_GRACE_MS) {
        const dist = Math.hypot(P[0] - M[0], P[1] - M[1]), k = dist > 1e-6 ? Math.max(0, (dist - g.shove.stand) / dist) : 0;
        out = { ...out, attack: null, goal: [M[0] + (P[0] - M[0]) * k, M[1] + (P[1] - M[1]) * k], face: yawTo(M, P), intent: "in", run: false, dash: false, pace: null };
        return { decision: out, guard, line, say: say || "the shove" };
      }
      g.shove = null;
      g.follow = now + followMs(g.knobs); // (fix-ups, 4.3: if it knocked your guard open, a quick blow at once)
    }

    // ---- after its shove: your guard knocked open, a quick blow while it is ----
    // (fix-ups, 4.3: the light of its weapon hand, no charge, at once, its
    // pause after the shove not waited out; looked for until FOLLOW_MS
    // after the shove, gear.follow_ms)
    if (g.follow !== null && now > g.follow) g.follow = null;
    if (g.follow !== null && !!(you.look && you.look.opened) && h.weaponHand && fight && !you.down && !ctx.swinging && !ctx.pending && !g.two) {
      const a = out.attack || { kind: "light", height: 1.3 };
      out = { ...out, attack: { ...a, kind: "light", holdMs: 0, hand: h.weaponHand } };
      g.follow = null;
      g.follows++;
      guard = false;
      say = "your guard is open: a quick blow";
      return { decision: out, guard, line, say };
    }

    // ---- the blow: which hand, the shove ----
    // (solid bodies, slice 5: you near a drop behind you, ctx.pushy: the
    // shove, its strongest push, every PUSH_SHOVE_MS, guard or none)
    const pushShove = pushy && now - g.pushShoveAt >= PUSH_SHOVE_MS;
    if ((out.attack || (h.shieldHand && (g.guardStops >= SHOVE_AFTER || pushShove) && fight && !you.down)) && !ctx.swinging) {
      const a = out.attack || { kind: "light", height: 1.3 };
      if (h.shieldHand && h.weaponHand && (g.guardStops >= SHOVE_AFTER || pushShove) && !g.two) {
        // (the shove reaches less than its weapon: in to its own distance
        // first, the farthest the plate's own path (Bout.trial) still meets
        // the guard there, less SHOVE_SLACK; never nearer than the bodies allow)
        const radii = me.radius + you.radius, dist = Math.hypot(P[0] - M[0], P[1] - M[1]);
        const sw = ctx.blade(ctx.mine[h.shieldHand].weapon, h.shieldHand, 1);
        // (its path not to be had, no rig yet: the old estimate, SHOVE_IN of the plate's reach past its own radius)
        const far = sw ? shoveReach(sw, SHOVE_AIM, radii) : SHOVE_IN * ctx.reach(ctx.mine[h.shieldHand].weapon, h.shieldHand, 1) + me.radius + SHOVE_SLACK;
        const at = Math.max(radii, far - SHOVE_SLACK);
        // (it shoves once that near, or once against them: the bodies stop
        // it at `radii`, its senses a few cm off)
        // (no shove that meets them past the bodies' touch (far 0): none,
        // its blows go on as they were)
        if (far <= 0) { /* (nothing) */ } else if (dist > Math.max(at + SHOVE_STEP, Math.min(far, radii + SHOVE_SLACK))) {
          // (walking in as far as the bodies allow: it shoves on the way, once near enough)
          const k = Math.max(0, (dist - radii) / dist);
          out = { ...out, attack: null, goal: [M[0] + (P[0] - M[0]) * k, M[1] + (P[1] - M[1]) * k], face: yawTo(M, P), intent: "in", pace: null };
          guard = true;
          say = "in behind the shield to shove";
        } else {
          out.attack = { ...a, hand: h.shieldHand, kind: "light", holdMs: 0, move: { fwd: 0, side: 0 }, height: SHOVE_AIM };
          g.guardStops = 0;
          g.shoves++;
          if (pushShove) g.pushShoveAt = now;
          g.shove = { at: now, stand: at };
          guard = false; // (the shove is the shield's own blow: its guard comes down for it, never gating it)
          say = "the shove: to load your guard";
        }
      } else if (h.both && out.attack) {
        const s = guardSeen(view, knobs), yr = Number.isFinite(you.reach) ? you.reach : 0;
        const sr = score(ctx, ctx.mine.right.weapon, "right", 1, s, yr), sl = score(ctx, ctx.mine.left.weapon, "left", 1, s, yr);
        const hand = Math.abs(sr - sl) < 0.05 ? (g.turn++ % 2 ? "left" : "right") : sr > sl ? "right" : "left";
        out.attack = { ...a, hand };
      }
    }

    // ---- in behind the shield against a longer weapon ----
    if (!out.attack && h.shieldHand && h.weaponHand && !g.two && fight && !you.down) {
      const reach = Number.isFinite(me.reach) ? me.reach : 0, yr = Number.isFinite(you.reach) ? you.reach : 0;
      if (yr > reach + OUTREACH && (d.intent === "out" || d.intent === "hold")) {
        const dist = Math.hypot(P[0] - M[0], P[1] - M[1]), stand = window.Feet ? window.Feet.strike(reach, me.radius + you.radius) : reach * 0.85;
        if (dist > stand) {
          const k = (dist - stand) / dist;
          out = { ...out, goal: [M[0] + (P[0] - M[0]) * k, M[1] + (P[1] - M[1]) * k], face: yawTo(M, P), intent: "in", run: false, dash: false };
          guard = true;
          say = say || "in behind the shield";
        }
      }
    }
    return { decision: out, guard, line, say };
  }

  return { create, reset, on, decide, blow, score, bowScore, gunScore, GUN_W, BOW_W, FAR_M, FAR_MS, hands, guardSeen, there, yours: yoursAt, STOPPED_N, SHOVE_AFTER, SHOVE_AIM, SHOVE_SLACK, shoveReach, TAKE_S, MARGIN, PICK_MARGIN, REACH_W, REACH_CAP, TRIP_MS, SEEN_MS, OUTREACH, UP_MS, STEP_MS, HEIGHTS };
})();
