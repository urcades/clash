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
  // (the figures below are the core's too, which uses its own copies;
  // the rest of them live only there)
  const ENGAGED_M = 6; // m: seeing you within this, it is in the fight (no torch, no fire)
  const ARRIVE_M = 0.8; // m from a print, a fire or a torch it counts as there
  const WADE_M = 0.3; // m of water a metre that costs a metre more (Water's wading drag, about)
  const FIRE_COST = 30; // m of way a metre on burning oil (the hazards' clone.fire_cost)
  const WARM_M = 1.1; // m from a fire it stands to warm
  const DIM = 0.3; // Senses.DIM: seen under this share, it sees you dimly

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

  // (cost, temper and decide are the shared core's:
  // crates/core/src/weather_mind.rs; what decide reads of the view and the
  // belief is handed it, nothing more)
  function cost(f, k = DEFAULTS) {
    if (!f) return 0;
    return window.Core.weatherCost(Number.isFinite(f.drag) ? f.drag : NaN, Number(f.depth), Number.isFinite(f.grip) ? f.grip : NaN, !!f.fire, k.slip, k.foot);
  }

  function temper(kind, w, shiver, k = DEFAULTS) {
    const by = kind === "orc" || kind === "undead" ? 1 : kind === "man" || kind === "woman" ? -0.5 : 0;
    return window.Core.weatherTemper(by, (w && w.fog) || 0, (w && w.snow) || 0, shiver || 0, k.fogBold, k.coldBold);
  }

  const create = () => ({ trailT: -Infinity, trailKind: null, lightAt: -Infinity, circle: null, follows: 0, warms: 0, closes: 0, cares: 0, torches: 0 });
  const reset = (w) => Object.assign(w, create());

  const viewOf = (view) => {
    if (!view) return view;
    const me = view.self, you = view.other;
    return { fighting: view.fighting, self: me && { pos: me.pos, reach: me.reach, radius: me.radius }, other: you && { pos: you.pos, radius: you.radius } };
  };

  // weather_decide's arguments, the decision at 2 (slice 5r)
  const args = (w, view, d, belief, ctx, k, now) => [w, viewOf(view), d, belief && { kind: belief.kind, look: belief.look }, ctx, k, now];
  function took(w, d, [w2, out]) {
    Object.assign(w, w2);
    return out === undefined ? { decision: d, say: null, light: null, doing: null } : out;
  }
  function decide(w, view, d, belief, ctx, k, now) {
    return took(w, d, window.Core.weatherDecide(...args(w, view, d, belief, ctx, k, now)));
  }
  return { DEFAULTS, knobs, cost, temper, create, reset, decide, args, took, ENGAGED_M, ARRIVE_M, WADE_M, FIRE_COST, WARM_M, DIM };
})();
