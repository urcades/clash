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
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);

  // The distinct variants of the weapon's blows in `style` (light and heavy, each move).
  function variants(style) {
    const out = new Set();
    for (const kind of ["light", "heavy"]) for (const m of MOVES) out.add(window.Attack.variant({ ...m, ground: true, boost: false }, style, kind));
    return [...out];
  }
  // For each kind, the suits that stop the weapon and those that help,
  // lightest first (cached by row, style and muscle).
  const ranked = new WeakMap();
  function rank(row, style, muscle) {
    const key = `${style}|${muscle}`;
    let byRow = ranked.get(row);
    if (!byRow) ranked.set(row, (byRow = new Map()));
    if (byRow.has(key)) return byRow.get(key);
    const { Blade } = window, vs = variants(style), head = Blade.headOf(row);
    const out = KINDS.map((pieces, k) => {
      const part = KIND_PARTS[k], piece = pieces[pieces.length - 1];
      const offered = SUITS.filter((s) => Blade.stuffOf(s, piece) !== "none");
      const share = (s) => {
        const suit = new Array(16).fill(0);
        for (const p of pieces) suit[p] = s;
        return vs.filter((v) => Blade.through(row, v, suit, part, muscle)).length / Math.max(1, vs.length);
      };
      return { stops: offered.filter((s) => share(s) <= STOP), helps: offered.filter((s) => share(s) < 1 || (head === "blunt" && Blade.stuffOf(s, piece) === "plate")) };
    });
    byRow.set(key, out);
    return out;
  }
  // `has(kind, suit)` (optional): only the suits it still has (slice 3: a
  // destroyed piece is gone); without it, every suit.
  function choose(row, style, muscle = 1000, has = null) {
    if (!row) return KINDS.map(() => 0);
    return rank(row, style, muscle).map((r, k) => {
      const ok = (s) => !has || has(k, s);
      return r.stops.find(ok) || r.helps.find(ok) || 0;
    });
  }
  // (slice 4) Against arrows: each kind's suit by ARROWS among those it has.
  function arrows(has = null) {
    return KINDS.map((_, k) => (ARROWS[k] || []).find((s) => !has || has(k, s)) || 0);
  }
  // The choice for ctx: against arrows while the player holds a bow, else by their weapon.
  const pick = (ctx, has = null) => (ctx.youBow ? arrows(has) : choose(ctx.you, ctx.youStyle, ctx.youMuscle, has));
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

  // (slice 3) In the fight: its reasons to go back, held SEEN_MS; with
  // one, something to take and the time, the trip's kinds (else null).
  function watch(st, view, d, ctx, now) {
    const worn = ctx.worn || [], hanging = ctx.hanging || [];
    const pure = pick(ctx).join(",");
    const reason = (why, k) => {
      const r = st.reason && now - st.reason.at <= HOLD_MS ? st.reason : null;
      st.reason = { at: now, why: r && r.why !== why ? `${r.why}; ${why}` : why, kinds: k === null || (r && !r.kinds) ? null : new Set([...(r ? r.kinds : []), k]) };
    };
    if (st.seen === null) st.seen = pure;
    else if (pure !== st.seen) { st.seen = pure; reason("you changed weapons", null); }
    KINDS.forEach((_, k) => {
      const w = wornOf(worn, k);
      if (w) st.relied[k] = w;
      else if (st.relied[k]) { st.relied[k] = 0; reason("a piece lost", k); }
    });
    if (st.reason && now - st.reason.at > HOLD_MS) st.reason = null;
    if (!st.reason || (d.mode && !/^fight/.test(d.mode)) || ctx.swinging || ctx.regearing || !Number.isFinite(ctx.speed) || !Number.isFinite(ctx.youSpeed)) return null;
    const r = st.reason, choice = pick(ctx, having(worn, hanging));
    const todo = wants(choice, worn, hanging).filter((t) => !r.kinds || r.kinds.has(t.kind));
    if (!todo.length) { st.reason = null; return null; }
    // (its time, the rack's: Gear.there, Gear.yours)
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]], G = window.Gear;
    const spots = [...new Set(todo.map((t) => t.suit))].map((x) => mannequin(x)).filter(Boolean).map((x) => x.spot);
    if (!spots.length) { st.reason = null; return null; }
    const first = spots.reduce((a, b) => (G.there(M, a, 1) <= G.there(M, b, 1) ? a : b));
    let span = 0;
    for (const a of spots) for (const b of spots) span = Math.max(span, Math.hypot(a[0] - b[0], a[1] - b[1]));
    const trip = G.there(M, first, ctx.speed) + span / Math.max(0.1, ctx.speed) + todo.length * G.TAKE_S;
    const yours = Math.min(...spots.map((x) => G.yours(P, x, ctx.youSpeed, Number.isFinite(you.reach) ? you.reach : 0, me.radius || 0, you.radius || 0)));
    st.judged = { trip, yours, n: todo.length, at: now };
    if (trip > yours) return null;
    st.reason = null;
    return { why: r.why, kinds: new Set(todo.map((t) => t.kind)) };
  }

  function decide(st, view, d, ctx, knobs, now) {
    const off = { decision: d, line: null, say: null, dressing: false };
    if (!on(knobs) || !ctx || !view || !view.self || !view.other) return off;
    // (creatures 5: a kind that wears nothing from the stand, the skeleton,
    // or is bolted in its own plates, the automaton, never goes)
    if (view.self.kind && view.self.kind.dresses === false) { st.phase = "done"; return off; }
    if (st.at === null) st.at = now;
    const worn = ctx.worn || [], hanging = ctx.hanging || [];
    const back = () => st.phase === "back";
    const end = (why, broke = false) => {
      if (back()) { st.back.broke += broke ? 1 : 0; st.only = null; }
      else { st.ended = now; st.why = why; st.broke = broke; }
      st.phase = "done"; st.asked = null;
      return { ...off, say: why };
    };
    if (st.phase === "start") {
      if (!worn.some((x) => x > 0) && hanging.length) { st.phase = "dress"; st.from = now; }
      else { if (now - st.at > START_MS) st.phase = "done"; return off; }
    }
    if (st.phase === "done") {
      // (the start trip broken off: it does not go back for it, but a new reason may take it)
      const go = watch(st, view, d, ctx, now);
      if (!go) return off;
      Object.assign(st, { phase: "back", from: now, only: go.kinds, asked: null, tried: new Set(), woundsAt: Number.isFinite(ctx.wounds) ? ctx.wounds : 0 });
      st.back.trips++; st.back.kinds += go.kinds.size; st.back.why.push(go.why);
      st.backWhy = go.why;
    }
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    // (attacked: it fights in what it has on; on a trip back, a wound since it began)
    if (back() && Number.isFinite(ctx.wounds)) st.woundsAt = Math.min(st.woundsAt, ctx.wounds);
    const struck = back() ? Number.isFinite(ctx.wounds) && ctx.wounds > st.woundsAt : ctx.struck;
    const reach = (Number.isFinite(you.reach) ? you.reach : 1) + (me.radius || 0) + (you.radius || 0) + BREAK_SLACK;
    if (struck || (you.swinging && Math.hypot(P[0] - M[0], P[1] - M[1]) <= reach)) return end("attacked at the stand: it fights", true);
    // (its last take answered, refused or lost)
    if (st.asked) {
      const a = st.asked;
      if (wornOf(worn, a.kind) === a.suit) { st.asked = null; if (back()) st.back.took++; else st.took++; }
      else if (ctx.refused || now - a.at > ANSWER_MS) { st.tried.add(`${a.kind}:${a.suit}`); st.asked = null; }
    }
    const choice = pick(ctx, having(worn, hanging));
    const todo = wants(choice, worn, hanging).filter((t) => !st.tried.has(`${t.kind}:${t.suit}`) && (!back() || st.only.has(t.kind)));
    if (!st.asked && !todo.length) return end(back() ? "back from its stand" : st.took ? `dressed (${st.took} taken)` : "nothing at the stand for your weapon");
    if (now - st.from > TRIP_MS) return end("gave up the stand");
    if (d.mode && !/^fight/.test(d.mode)) return off; // (evading, helpless, re-arming: its feet's, the trip waits; Pace's "fight, …" is the fight)
    // the next take: the one asked, else the nearest mannequin's, head to feet
    let t = st.asked ? { kind: st.asked.kind, suit: st.asked.suit } : null;
    if (!t) {
      const dist = (x) => { const s = mannequin(x.suit); return s ? Math.hypot(s.spot[0] - M[0], s.spot[1] - M[1]) : Infinity; };
      t = todo.slice().sort((a, b) => (a.suit === b.suit ? a.kind - b.kind : dist(a) - dist(b)))[0];
    }
    const at = mannequin(t.suit);
    if (!at) return end("no stand");
    const far = Math.hypot(at.spot[0] - M[0], at.spot[1] - M[1]), mid = [at.m.pos[0], at.m.pos[2]];
    const out = { ...d, attack: null, crouch: false, dash: false, dashIn: false, intent: "dress", mode: "dress", goal: at.spot, run: far > RUN_FROM, pace: null, face: far < RUN_FROM ? yawTo(M, mid) : yawTo(M, at.spot) };
    const near = window.Stand.nearest(me.pos, me.yaw, CLONE_BODY);
    let line = null;
    if (!st.asked && near && near.m.suit === t.suit && !ctx.swinging && now - st.lastAt >= GAP_MS) {
      line = `don ${CLONE_BODY} ${t.suit} ${t.piece}`;
      st.asked = { kind: t.kind, suit: t.suit, at: now };
      st.lastAt = now;
    }
    const names = window.Stand;
    return { decision: out, line, say: `${back() ? `back to its stand (${st.backWhy})` : "to its stand"}: the ${names.SUIT_NAMES[t.suit]} ${names.KIND_NAMES[t.kind]}`, dressing: true };
  }

  return { create, reset, on, choose, arrows, pick, ARROWS, wants, having, wornOf, decide, watch, mannequin, variants, KINDS, KIND_PARTS, STOP, START_MS, KEEP, ANSWER_MS, GAP_MS, BREAK_SLACK, TRIP_MS, HOLD_MS };
})();
