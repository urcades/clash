// The clone reads the weather (weather and light, slice 8; the design's
// section 12). A layer over the Thrower, under the hazards: main.js and the
// duel simulator wire it alike. It is told only what a player could see or
// feel (its own feet, the air between it and where it thinks you are, the
// prints and blood it can see by the one sight measure, the fires, its own
// chill, the wind it can read from the debris), never where you are. Pure
// but for its own small memory `w`.
//
//   WeatherMind.knobs(values) → { on (clone.weather), foot (clone.footing_pm),
//     slip (clone.slip_cost), care (clone.care_grip_pm), careWalk
//     (clone.care_walk_mm_s), closeAir (clone.close_air_pm), signM
//     (clone.sign_mm), signSeen (clone.sign_seen_pm), warmM (clone.warm_mm),
//     coldBold (clone.cold_bold_pm), fogBold (clone.fog_bold_pm), torch
//     (clone.torch), torchM (clone.torch_mm), windLead (clone.wind_lead) }
//   WeatherMind.cost(f, k) → m of way a metre for footing f: { drag (Snow
//     .underFoot's: 1 firm, less in loose snow), depth (m of standing
//     water or liquid), grip (Move.grip's under foot, 0..1), fire (burning
//     oil there) }: the time it loses there (1 / drag − 1, the water's
//     depth over WADE_M) and the slip (k.slip × (1 − grip)), × k.foot;
//     burning oil FIRE_COST more. Nav's `footing` (its path prefers firmer
//     ground: design 12).
//   WeatherMind.temper(kind, w, shiver, k) → what the weather adds to its
//     boldness (−1..1): the orc and the undead bolder by k.fogBold in fog
//     or a blizzard (`w`: { fog, snow } shares 0..1), a man or a woman
//     more careful by half that; a shivering body less bold by
//     k.coldBold × shiver (the undead and the automaton feel no cold, so
//     their shiver is 0).
//   WeatherMind.create() → w; WeatherMind.reset(w)
//   WeatherMind.decide(w, view, d, belief, ctx, k, now) → { decision, say,
//     light (a hand to light its torch at a fire now: `light 2 <hand>`), doing
//     (what it does, a word for the duel simulator's tally) }:
//     off or not fighting, `d` itself. ctx: { grip (the hold under its
//     feet), footName (what makes it slip: "ice", "oil", "packed snow",
//     "wet ground", "blood"; null firm), air (the air's share between its
//     eye and where it thinks you are, Air.through), lit (it carries a
//     flame), shiver (Cold.stages's, 0..1), fires ([{ p }]: flames that
//     warm, not a body's), fireNear (a fire within its reach to light a
//     torch from), signs ([{ pos, t, kind: "snow" | "blood" }]: your prints
//     and blood it sees now, newest last), night (the eye is night-adapted),
//     torch ({ hand, lit }: a torch it holds, or null), freeHand (0 | 1 |
//     null), torches ([{ place, item, pos }]: torches in their sconces),
//     takeReach (m), hurt (Feet.hurt's 0..1000), fog, snow (the shares) }.
//
// What it does, in order (each said on the HUD, clone.show):
// - Slippery under it (grip under k.care: ice, oil, packed snow, blood):
//   no dash, no lunge in, no run, its walk at most k.careWalk ("careful on
//   the ice").
// - At night, out of the fight (not seeing you within ENGAGED_M) and not
//   badly hurt: a free hand and no flame, it fetches the nearest torch from
//   its sconce within k.torchM ("fetches a torch"); holding one unlit, it
//   lights it at the nearest fire ("lights its torch"). It knows a flame
//   shows it far: carrying one, it never counts on closing unseen.
// - It has lost you: it follows the newest of your prints or your blood it
//   can see (newer than the last it reached, and than its last sight of
//   you), reaching each in turn ("follows your tracks", "follows your
//   blood"); none to see, it searches as before (Senses.steer).
// - Shivering, out of the fight: to the nearest fire within k.warmM, and
//   stands by it ("goes to the fire to warm"); none, it keeps moving rather
//   than stand ("keeps moving in the cold").
// - Thick air between it and where it thinks you are (under k.closeAir:
//   fog, a blizzard), no flame on it: it closes on you walking, quiet, no
//   run nor dash ("closes in the fog unseen"), seeing you dimly it comes in
//   to its reach rather than hang off.
window.WeatherMind = (() => {
  const ENGAGED_M = 6; // m: seeing you within this, it is in the fight (no torch, no fire)
  const ARRIVE_M = 0.8; // m from a print, a fire or a torch it counts as there
  const WADE_M = 0.3; // m of water a metre that costs a metre more (Water's wading drag, about)
  const FIRE_COST = 30; // m of way a metre on burning oil (the hazards' clone.fire_cost)
  const DRAG_LEAST = 0.2; // the slowest loose snow counted (its cost capped at 4 m a metre)
  const WARM_M = 1.1; // m from a fire it stands to warm
  const CIRCLE_M = 1.5, CIRCLE_RATE = 0.6; // m out and rad/s round: keeping moving in the cold
  const LIGHT_MS = 1500; // ms between its tries to light a torch
  const HURT_TORCH = 500; // hurt (0..1000) past which it fetches no torch
  const DIM = 0.3; // Senses.DIM: seen under this share, it sees you dimly
  const BUSY = new Set(["flee", "cower", "plead", "helpless", "yield", "rearm", "regear", "wrap"]);

  const knobs = (values) => {
    const v = (key, d) => { const x = values && values[key] !== undefined && values[key] !== null ? Number(values[key]) : NaN; return Number.isFinite(x) ? x / 1000 : d; };
    return {
      on: v("clone.weather", 1) > 0, foot: v("clone.footing_pm", 1000) / 1000, slip: v("clone.slip_cost", 2),
      care: v("clone.care_grip_pm", 500) / 1000, careWalk: v("clone.care_walk_mm_s", 1400) / 1000,
      closeAir: v("clone.close_air_pm", 500) / 1000, signM: v("clone.sign_mm", 12000) / 1000, signSeen: v("clone.sign_seen_pm", 150) / 1000,
      warmM: v("clone.warm_mm", 20000) / 1000, coldBold: v("clone.cold_bold_pm", 300) / 1000, fogBold: v("clone.fog_bold_pm", 150) / 1000,
      torch: v("clone.torch", 1) > 0, torchM: v("clone.torch_mm", 25000) / 1000, windLead: v("clone.wind_lead", 1) > 0,
    };
  };
  const DEFAULTS = knobs({});

  function cost(f, k = DEFAULTS) {
    if (!f) return 0;
    const drag = Math.max(DRAG_LEAST, Math.min(1, Number.isFinite(f.drag) ? f.drag : 1));
    const slow = 1 / drag - 1, wade = f.depth > 0.02 ? f.depth / WADE_M : 0;
    const slip = k.slip * (1 - Math.max(0, Math.min(1, Number.isFinite(f.grip) ? f.grip : 1)));
    return Math.max(0, k.foot) * (slow + wade + slip) + (f.fire ? FIRE_COST : 0);
  }

  function temper(kind, w, shiver, k = DEFAULTS) {
    const fog = Math.max(0, Math.min(1, (w && w.fog) || 0)), snow = Math.max(0, Math.min(1, (w && w.snow) || 0));
    const thick = Math.max(fog, Math.max(0, (snow - 0.5) / 0.5)); // (a blizzard: the snow's upper half)
    const by = kind === "orc" || kind === "undead" ? 1 : kind === "man" || kind === "woman" ? -0.5 : 0;
    return by * k.fogBold * thick - k.coldBold * Math.max(0, Math.min(1, shiver || 0));
  }

  const create = () => ({ trailT: -Infinity, trailKind: null, lightAt: -Infinity, circle: null, follows: 0, warms: 0, closes: 0, cares: 0, torches: 0 });
  const reset = (w) => Object.assign(w, create());

  const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[2] - to[2]);
  const nearest = (me, list, most) => {
    let best = null, bd = most;
    for (const x of list || []) { const p = x.p || x.pos; if (!p) continue; const dd = flat(me, p); if (dd < bd) { bd = dd; best = x; } }
    return best;
  };

  function decide(w, view, d, belief, ctx, k, now) {
    const out = (decision, say = null, o = {}) => ({ decision, say, light: null, doing: null, ...o });
    if (!k || !k.on || !d || !view || !view.self || !view.fighting || !ctx) return out(d);
    const me = view.self.pos, you = view.other, b = belief;
    const busy = d.intent === "helpless" || d.intent === "rearm" || BUSY.has(d.mode) || d.take !== null && d.take !== undefined;
    const sees = !b || b.kind === "sees", dist = you && you.pos ? flat(me, you.pos) : Infinity;
    const engaged = sees && dist < ENGAGED_M;
    const o = { ...d }, says = [];
    let light = null, doing = null;
    // (its last sight of you: prints older than that lead where it saw you)
    if (b && b.kind === "sees") w.trailT = Math.max(w.trailT, now - 2000);

    // the footing under it
    const careful = Number.isFinite(ctx.grip) && ctx.grip < k.care;
    if (careful) {
      says.push(`careful on the ${ctx.footName || "slippery ground"}`);
      w.cares++;
      doing = "care";
    }
    let goalSet = false;
    const goTo = (p, face, text, what) => { o.goal = [p[0], p[2]]; if (face !== undefined) o.face = face; o.attack = null; o.dash = false; o.dashIn = false; o.pace = null; says.push(text); goalSet = true; doing = what; };

    // at night, a torch
    if (k.torch && ctx.night && !busy && !engaged && !(ctx.hurt > HURT_TORCH)) {
      if (ctx.torch && !ctx.torch.lit) {
        if (ctx.fireNear) {
          o.goal = [me[0], me[2]]; o.attack = null; goalSet = true; doing = "torch";
          says.push("lights its torch");
          if (now - w.lightAt >= LIGHT_MS) { w.lightAt = now; light = ctx.torch.hand; }
        } else {
          const f = nearest(me, ctx.fires, k.torchM);
          if (f) goTo(toward(f.p, me, WARM_M * 0.6), undefined, "goes to light its torch", "torch");
        }
      } else if (!ctx.lit && !ctx.torch && ctx.freeHand !== null && ctx.freeHand !== undefined) {
        const t = nearest(me, ctx.torches, k.torchM);
        if (t) {
          if (flat(me, t.pos) <= (ctx.takeReach || 1.4)) {
            o.goal = [me[0], me[2]]; o.attack = null; goalSet = true; doing = "torch";
            Object.assign(o, { take: t.place, takeFrom: "rack", takeHand: ctx.freeHand, takeItem: t.item });
            says.push("takes a torch");
            w.torches++;
          } else goTo(toward(t.pos, me, 0.6), undefined, "fetches a torch", "torch");
        }
      }
    }

    // lost: your trail
    if (!goalSet && !busy && b && b.kind === "lost" && ctx.signs && ctx.signs.length) {
      let pick = null;
      for (const s of ctx.signs) if (s.t > w.trailT && (!pick || s.t > pick.t)) pick = s;
      if (pick && flat(me, pick.pos) < ARRIVE_M) {
        w.trailT = pick.t; // (reached: on to the next newer one it sees)
        pick = null;
        for (const s of ctx.signs) if (s.t > w.trailT && (!pick || s.t > pick.t)) pick = s;
      }
      if (pick) {
        goTo(pick.pos, yawTo(me, pick.pos), pick.kind === "blood" ? "follows your blood" : "follows your tracks", "trail");
        o.run = false;
        w.follows++;
      }
    }

    // chilled: a fire, or keep moving
    if (!goalSet && !busy && !engaged && ctx.shiver > 0) {
      const f = nearest(me, ctx.fires, k.warmM);
      if (f) {
        const at = toward(f.p, me, WARM_M);
        if (flat(me, at) > ARRIVE_M) goTo(at, undefined, "goes to the fire to warm", "warm");
        else { o.goal = [me[0], me[2]]; o.face = yawTo(me, f.p); o.attack = null; says.push("warms at the fire"); goalSet = true; doing = "warm"; }
        w.warms++;
      } else if (!o.goal || Math.hypot(o.goal[0] - me[0], o.goal[1] - me[2]) < 0.3) {
        if (!w.circle) w.circle = { a: Math.atan2(me[2], me[0]), at: now };
        w.circle.a += (CIRCLE_RATE * Math.min(250, now - w.circle.at)) / 1000;
        w.circle.at = now;
        o.goal = [me[0] + CIRCLE_M * Math.cos(w.circle.a), me[2] + CIRCLE_M * Math.sin(w.circle.a)];
        o.pace = null;
        says.push("keeps moving in the cold");
        goalSet = true; doing = "move";
      }
    } else w.circle = null;

    // thick air: closing unseen
    if (!goalSet && !busy && b && you && Number.isFinite(ctx.air) && ctx.air < k.closeAir && !ctx.lit
      && (b.kind === "memory" || b.kind === "heard" || (b.kind === "sees" && b.look < DIM))) {
      o.run = false; o.dash = false;
      if (b.kind === "sees" && (!d.mode || /^fight/.test(d.mode))) {
        const reach = Math.max(0.9, (view.self.reach || 0) * 0.8 + (view.self.radius || 0) + (you.radius || 0));
        if (dist > reach) o.goal = [you.pos[0] + ((me[0] - you.pos[0]) / dist) * reach, you.pos[2] + ((me[2] - you.pos[2]) / dist) * reach];
      }
      says.push(ctx.snow > ctx.fog ? "closes in the snow unseen" : "closes in the fog unseen");
      w.closes++;
      doing = doing || "close";
    } else if (ctx.lit && b && b.kind !== "sees" && Number.isFinite(ctx.air) && ctx.air < k.closeAir) says.push("its torch shows it");

    // (slippery: no dash, no lunge in, no run, short steps, whatever it does)
    if (careful) {
      o.dash = false; o.dashIn = false; o.run = false;
      o.pace = Number.isFinite(o.pace) ? Math.min(o.pace, k.careWalk) : k.careWalk;
    }
    return { decision: o, say: says.length ? says.join(" · ") : null, light, doing };
  }
  // a point `m` m from `p` toward `from` (on the floor; `p`'s height kept)
  function toward(p, from, m) {
    const dx = from[0] - p[0], dz = from[2] - p[2], dd = Math.hypot(dx, dz);
    return dd > 1e-6 ? [p[0] + (dx / dd) * Math.min(m, dd), p[1], p[2] + (dz / dd) * Math.min(m, dd)] : p.slice();
  }

  return { DEFAULTS, knobs, cost, temper, create, reset, decide, toward, ENGAGED_M, ARRIVE_M, WADE_M, FIRE_COST, WARM_M, DIM };
})();
