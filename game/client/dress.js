// The clone at its armour stand (6d, slice 2; the stand design, section 6):
// a new clone, bare, walks to its own stand before it engages and takes its
// pieces kind by kind, choosing by the player's weapon. A layer over Pace,
// before Gear (main.js and the duel simulator wire it alike). Pure but for
// its own small memory `st`.
//
//   Dress.create() → st;  Dress.reset(st) (a new clone: its mind afresh)
//   Dress.on(knobs) (clone.stand)
//   Dress.choose(row, style, muscle) → the suit (0..4, armour::SUITS) it
//     takes for each of the ten kinds (Stand.KINDS, head to feet), against
//     the player's weapon `row` in the style `style` (Attack.style) from a
//     body of muscle `muscle` (per mille, for the spear through plate)
//   Dress.wants(choice, worn, hanging) → [{ kind, suit, piece }]: the kinds
//     it would still take (worn: its sixteen pieces' suits; hanging: its
//     stand's [{ suit, piece }])
//   Dress.decide(st, view, d, ctx, knobs, now) → { decision, line, say,
//     dressing }: off, or not dressing, `d` itself and no line. `line`: a
//     `don 2 <suit> <piece>` to send now.
//     ctx: { worn (its sixteen pieces' suits, 0 none), hanging ([{ suit,
//     piece }]: what hangs on its own stand), you (the player's weapon row,
//     or null), youStyle (its Attack.style), youMuscle (the player's, per
//     mille), swinging (a swing of its own runs), struck (it has been struck
//     since this clone began), refused (its last take was refused); for
//     the trips back: speed (m/s, its run as its gear has it), youSpeed (the
//     player's seen pace, at least their walk), wounds (its wound count),
//     regearing (its gear is on a trip, or has its shield on its back) }
//
// The choice (the design's guess, accepted): for each kind, the lightest
// suit (cloth, mail, light plate, heavy plate) whose piece there stops the
// player's weapon as the clone reads it (Blade.through: the blows its gear
// tries, light and heavy, from the moves MOVES, at the kind's part; a piece
// stops it when at most STOP of them get through); else the lightest that
// helps at all (fewer get through than bare, or plate against a blunt head:
// it bears the blow, the one way the clone's reading gives a mace anything
// to meet); else none. A suit with no such piece (mail's or cloth's
// gauntlets and boots) is not offered. Heavy plate is so taken only where
// light plate would not stop it.
//
// (creatures 5) Never for a kind whose flags (the view's `self.kind`,
// Creature.mind's) say it does not dress: the skeleton, the automaton.
// When it goes: a new clone (Dress.reset) seen bare, with pieces hanging on
// its stand, within START_MS. A clone that wears anything (the menu
// dressed it, or its respawn rolled a suit at clone.stand 0) does not go
// then.
// Mid-fight (slice 3): it goes back when it has a reason and the time. Its
// reasons: Dress's choice by the player's weapon changed since it last
// looked ("you changed weapons"), or a kind it wore is gone from its worn
// pieces (destroyed: "a piece lost"); a reason is held Gear.SEEN_MS, as the
// rack's. It is a trip only if there is something to take: a kind whose
// choice, among the suits it still has (hanging, or worn), is not what it
// wears and hangs (a lost piece's kind falls back to the next suit by the
// same rule: the one it had is gone). Its time is the rack's (Gear.there,
// Gear.yours): its run to the nearest of those mannequins and along them,
// and Gear.TAKE_S a take, no more than the player needs to come within
// their reach of the nearest; so far off, or hurt and slow, it goes. Only
// from the fight, not swinging, not while its gear is on a trip or has its
// shield on its back (ctx.regearing). It takes only those kinds, as at the
// start, then fights again; the break-off is the start's (a new wound since
// the trip began, ctx.wounds), but it may go again on a new reason.
// The trip: to each kind it wants, at its suit's mannequin, nearest
// mannequin first and head to feet: it runs to a spot KEEP in front of it,
// turns to it, and once Stand.nearest names that mannequin (the player's
// reach and facing) asks for the piece. No hold, as at the rack (Gear: the
// take is sent once in reach); one take at a time, waited on until its
// pieces show it (or ANSWER_MS, or refused: that kind given up), and its
// takes GAP_MS apart, under the server's swaps rate (4 a second, shared
// with the player's). It breaks off for good, keeping what it has on, when
// the player is seen swinging from within their reach of it (plus
// BREAK_SLACK) or it is struck; it gives the trip up after TRIP_MS.
// Against arrows (the bow, slice 4; the bow design's section 8): while the
// player holds a bow (ctx.youBow) the choice is ARROWS, not the weapon's:
// plate and mail on the chest and the legs (the chest, hips, thighs and
// knees: light plate if it has it, else heavy plate, else mail; nothing
// elsewhere). A change between a bow and a weapon in the player's hands is
// "you changed weapons", as any.
window.Dress = (() => {
  const CLONE_BODY = 2;
  const KINDS = [[0], [1], [2], [3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]];
  // (the part each kind covers, Blade.PART_PIECE's names: its right side)
  const KIND_PARTS = ["head", "neck", "chest", "hips", "right-arm", "right-forearm", "right-hand", "right-leg", "right-knee", "right-foot"];
  const SUITS = [1, 2, 3, 4]; // (lightest first)
  // (slice 4: against arrows, each kind's suits in the order it takes them; none elsewhere)
  const ARROWS = { 2: [3, 4, 2], 3: [3, 4, 2], 7: [3, 4, 2], 8: [3, 4, 2] };
  const STOP = 0.5; // at most this share of the weapon's blows through: it stops it
  const MOVES = [{ fwd: 0, side: 0 }, { fwd: 1, side: 0 }, { fwd: 0, side: 1 }, { fwd: 0, side: -1 }, { fwd: -1, side: 0 }]; // (Gear's)
  const START_MS = 1000; // ms a new clone has to be seen bare (the stand's and armour's lines may come a moment late)
  const KEEP = 0.9; // m in front of a mannequin it stands (Feet.RACK_KEEP's)
  const ANSWER_MS = 1500; // ms a take not seen answered is given up after
  const GAP_MS = 300; // ms between its takes
  const BREAK_SLACK = 0.5; // m past the player's reach a swing of theirs breaks the trip off
  const TRIP_MS = 30000; // ms the whole trip is given up after
  const RUN_FROM = 1.5; // m from its spot it runs
  const HOLD_MS = 10000; // ms a reason to go back is held (Gear.SEEN_MS, the rack's: checked in the tests)

  const on = (k) => !!k && Number(k.stand) > 0;
  // (phase: "start", "dress" (the start trip), "done" (fighting: watching
  // for a reason), "back" (a trip back); seen: the choice it last looked
  // at; relied: the suit it wore of each kind; reason: { at, why, kinds
  // (a Set, or null: any) }; only: the kinds of this trip back; back: its
  // trips back counted)
  const create = () => ({ phase: "start", at: null, from: null, asked: null, lastAt: -Infinity, tried: new Set(), took: 0, ended: null, why: null, broke: false,
    seen: null, relied: KINDS.map(() => 0), reason: null, only: null, woundsAt: 0, judged: null, back: { trips: 0, took: 0, broke: 0, kinds: 0, why: [] } });
  const reset = (st) => Object.assign(st, create());

  // (slice 5p: the choice, the reasons to go back and the trip are the
  // shared core's: crates/core/src/dress.rs, which keeps its own copies of
  // the figures here; the page hands it its stand's mannequins, the one
  // Stand.nearest names and the player's weapon by its head)
  const C = () => window.Core;
  const headOf = (row) => (row ? window.Blade.headOf(row) : null);
  // For each kind, the lightest suit that stops the weapon, else helps, else none.
  const choose = (row, style, muscle = 1000) => C().call("dress_fn", ["choose", headOf(row), style, muscle], 2);
  // (slice 4) Against arrows: each kind's suit by ARROWS among those it has.
  function arrows(has = null) {
    return KINDS.map((_, k) => (ARROWS[k] || []).find((s) => !has || has(k, s)) || 0);
  }
  // The choice for ctx: against arrows while the player holds a bow, else by their weapon.
  const pick = (ctx, has = null) => (ctx.youBow ? arrows(has) : choose(ctx.you, ctx.youStyle, ctx.youMuscle));
  // What it still has of each kind: a suit hanging (any piece of the kind) or worn (the kind whole).
  const having = (worn, hanging) => (k, s) => wornOf(worn, k) === s || (hanging || []).some((h) => h.suit === s && KINDS[k].includes(h.piece));

  // The suit worn of kind `k`: a pair is taken together, and is worn when
  // both sides are (slice 3: one side destroyed, the kind is not worn).
  const wornOf = (worn, k) => { if (!worn) return 0; const s = worn[KINDS[k][0]] | 0; return KINDS[k].every((p) => (worn[p] | 0) === s) ? s : 0; };
  function wants(choice, worn, hanging) {
    const out = [];
    choice.forEach((suit, kind) => {
      if (!suit || wornOf(worn, kind) === suit) return;
      const h = (hanging || []).find((x) => x.suit === suit && KINDS[kind].includes(x.piece));
      if (h) out.push({ kind, suit, piece: h.piece });
    });
    return out;
  }

  // Its own stand's mannequin of suit `suit`, and the spot it stands at.
  function mannequin(suit) {
    const m = window.Stand.mannequins().find((x) => x.body === CLONE_BODY && x.suit === suit);
    return m ? { m, spot: [m.pos[0] + m.facing[0] * KEEP, m.pos[2] + m.facing[1] * KEEP] } : null;
  }

  // Its memory for the core: its Sets as lists (and back).
  const lists = (st) => ({ ...st, tried: [...st.tried], only: st.only && [...st.only], reason: st.reason && { ...st.reason, kinds: st.reason.kinds && [...st.reason.kinds] } });
  const sets = (st) => ({ ...st, tried: new Set(st.tried), only: st.only && new Set(st.only), reason: st.reason && { ...st.reason, kinds: st.reason.kinds && new Set(st.reason.kinds) } });

  // dress_decide's arguments, the decision at 2 (null: it does nothing;
  // slice 5r: also crossed with the clone's other layers)
  function args(st, view, d, ctx, knobs, now) {
    if (!on(knobs) || !ctx || !view || !view.self || !view.other) return null;
    const S = window.Stand, me = view.self;
    const ms = S ? S.mannequins().filter((m) => m.body === CLONE_BODY).map((m) => ({ suit: m.suit, pos: m.pos, facing: m.facing })) : [];
    const near = S && me.pos ? S.nearest(me.pos, me.yaw, CLONE_BODY) : null;
    const c = { ...ctx, you: undefined, youHead: headOf(ctx.you) };
    return [lists(st), view, d, c, knobs, now, ms, near ? near.m.suit : NaN];
  }
  // its answer kept (null: it did nothing): { decision, line, say, dressing }
  function took(st, d, r) {
    if (!r) return { decision: d, line: null, say: null, dressing: false };
    Object.assign(st, sets(r[0]));
    return r[1];
  }
  function decide(st, view, d, ctx, knobs, now) {
    const a = args(st, view, d, ctx, knobs, now);
    return took(st, d, a && C().call("dress_decide", a, 4));
  }

  return { create, reset, on, choose, arrows, pick, ARROWS, wants, having, wornOf, decide, args, took, mannequin, KINDS, KIND_PARTS, STOP, START_MS, KEEP, ANSWER_MS, GAP_MS, BREAK_SLACK, TRIP_MS, HOLD_MS };
})();
