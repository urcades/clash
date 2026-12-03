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
//     since this clone began), refused (its last take was refused) }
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
// When it goes: a new clone (Dress.reset) seen bare, with pieces hanging on
// its stand, within START_MS. It is not otherwise dressed again (mid-fight
// returns are the next slice). A clone that wears anything (the menu
// dressed it, or its respawn rolled a suit at clone.stand 0) does not go.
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
window.Dress = (() => {
  const CLONE_BODY = 2;
  const KINDS = [[0], [1], [2], [3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]];
  // (the part each kind covers, Blade.PART_PIECE's names: its right side)
  const KIND_PARTS = ["head", "neck", "chest", "hips", "right-arm", "right-forearm", "right-hand", "right-leg", "right-knee", "right-foot"];
  const SUITS = [1, 2, 3, 4]; // (lightest first)
  const STOP = 0.5; // at most this share of the weapon's blows through: it stops it
  const MOVES = [{ fwd: 0, side: 0 }, { fwd: 1, side: 0 }, { fwd: 0, side: 1 }, { fwd: 0, side: -1 }, { fwd: -1, side: 0 }]; // (Gear's)
  const START_MS = 1000; // ms a new clone has to be seen bare (the stand's and armour's lines may come a moment late)
  const KEEP = 0.9; // m in front of a mannequin it stands (Feet.RACK_KEEP's)
  const ANSWER_MS = 1500; // ms a take not seen answered is given up after
  const GAP_MS = 300; // ms between its takes
  const BREAK_SLACK = 0.5; // m past the player's reach a swing of theirs breaks the trip off
  const TRIP_MS = 30000; // ms the whole trip is given up after
  const RUN_FROM = 1.5; // m from its spot it runs

  const on = (k) => !!k && Number(k.stand) > 0;
  const create = () => ({ phase: "start", at: null, from: null, asked: null, lastAt: -Infinity, tried: new Set(), took: 0, ended: null, why: null, broke: false });
  const reset = (st) => Object.assign(st, create());
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);

  // The distinct variants of the weapon's blows in `style` (light and heavy, each move).
  function variants(style) {
    const out = new Set();
    for (const kind of ["light", "heavy"]) for (const m of MOVES) out.add(window.Attack.variant({ ...m, ground: true, boost: false }, style, kind));
    return [...out];
  }
  const chosen = new WeakMap();
  function choose(row, style, muscle = 1000) {
    if (!row) return KINDS.map(() => 0);
    const key = `${style}|${muscle}`;
    let byRow = chosen.get(row);
    if (!byRow) chosen.set(row, (byRow = new Map()));
    if (byRow.has(key)) return byRow.get(key).slice();
    const { Blade } = window, vs = variants(style), head = Blade.headOf(row);
    const out = KINDS.map((pieces, k) => {
      const part = KIND_PARTS[k], piece = pieces[pieces.length - 1];
      const offered = SUITS.filter((s) => Blade.stuffOf(s, piece) !== "none");
      const share = (s) => {
        const suit = new Array(16).fill(0);
        for (const p of pieces) suit[p] = s;
        return vs.filter((v) => Blade.through(row, v, suit, part, muscle)).length / Math.max(1, vs.length);
      };
      const stops = offered.find((s) => share(s) <= STOP);
      if (stops) return stops;
      const helps = offered.find((s) => share(s) < 1 || (head === "blunt" && Blade.stuffOf(s, piece) === "plate"));
      return helps || 0;
    });
    byRow.set(key, out);
    return out.slice();
  }

  // The suit worn of kind `k` (its last piece's: a pair is taken together).
  const wornOf = (worn, k) => (worn ? worn[KINDS[k][KINDS[k].length - 1]] | 0 : 0);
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

  function decide(st, view, d, ctx, knobs, now) {
    const off = { decision: d, line: null, say: null, dressing: false };
    if (!on(knobs) || !ctx || !view || !view.self || !view.other || st.phase === "done") return off;
    if (st.at === null) st.at = now;
    const worn = ctx.worn || [], hanging = ctx.hanging || [];
    const end = (why, broke = false) => { st.phase = "done"; st.ended = now; st.why = why; st.broke = broke; st.asked = null; return { ...off, say: why }; };
    if (st.phase === "start") {
      if (!worn.some((x) => x > 0) && hanging.length) { st.phase = "dress"; st.from = now; }
      else { if (now - st.at > START_MS) st.phase = "done"; return off; }
    }
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    // (attacked: it fights in what it has on)
    const reach = (Number.isFinite(you.reach) ? you.reach : 1) + (me.radius || 0) + (you.radius || 0) + BREAK_SLACK;
    if (ctx.struck || (you.swinging && Math.hypot(P[0] - M[0], P[1] - M[1]) <= reach)) return end("attacked at the stand: it fights", true);
    // (its last take answered, refused or lost)
    if (st.asked) {
      const a = st.asked;
      if (wornOf(worn, a.kind) === a.suit) { st.asked = null; st.took++; }
      else if (ctx.refused || now - a.at > ANSWER_MS) { st.tried.add(`${a.kind}:${a.suit}`); st.asked = null; }
    }
    const choice = choose(ctx.you, ctx.youStyle, ctx.youMuscle);
    const todo = wants(choice, worn, hanging).filter((t) => !st.tried.has(`${t.kind}:${t.suit}`));
    if (!st.asked && !todo.length) return end(st.took ? `dressed (${st.took} taken)` : "nothing at the stand for your weapon");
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
    return { decision: out, line, say: `to its stand: the ${names.SUIT_NAMES[t.suit]} ${names.KIND_NAMES[t.kind]}`, dressing: true };
  }

  return { create, reset, on, choose, wants, decide, mannequin, variants, KINDS, KIND_PARTS, STOP, START_MS, KEEP, ANSWER_MS, GAP_MS, BREAK_SLACK, TRIP_MS };
})();
