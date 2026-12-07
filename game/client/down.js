// The readout and bodies, slice 2: down and up. The states a living body
// passes through on the ground, one rule for both bodies (the player's
// keys and the clone's mind ask the same things of it). Pure; the page and
// the duel simulator use it alike.
//
// The postures (the design's 4.2): 0..3 stand, kneel, sit and drag by the
// legs, as before (Clone.posture); then
//   4 LIMP      the ragdoll: a faint, a knock-out or death (until it wakes),
//               a bad fall (`down.fall_ms`), a moment after lying down at
//               will (`down.lie_ms`); still and aware once it ends: down
//   5 DOWN      lying, under its own control
//   6 ROLLING   a dash while down: a short ragdoll throw with a turn toward
//               that side (`roll.ms`, about `roll.mm`); then down
//   7 CRAWLING  crouch held and a move key while down (or a move key alone
//               when it cannot rise), at `crawl.speed_mm_s`; let go: down
//   8 RISING    a move key while down, when it can rise: `rise.ms` × (1 +
//               the pain's wear, + `rise.wind_pm` gasping or woozy, at most
//               × `rise.most_pm`); a flinch or a landing puts it back down
// Lying down at will: crouch held and a dash, from 0..3. Each of lying
// down, a roll and a rise spends wind (a dash's, `rise.wind` for a rise);
// out of wind (none left, or gasping) none of them starts.
//
//   Down.DEFAULTS, Down.knob(k, key, value) → whether it was one
//   Down.create() → d; Down.restore(d, posture) (a stored stance)
//   Down.able({ legs, arms: [l, r], stands: [l, r] }) → { rise, to, crawl,
//     roll: [left, right] }: what the body has to rise (a leg that stands,
//     and a hand or both legs to push with; to the posture its legs give),
//     to crawl (an arm or a leg), to roll over each side (an arm or a leg
//     on that side)
//   Down.step(d, c, k, now) → { state, was, spend ("dash" | "rise" | null),
//     throw (null | { kind "lie" | "roll", dir [x, z] }), lay (a limp
//     ended: settle from the ragdoll's rest) }. c: { legs (Clone.posture's
//     0..4: 4 not conscious or dead), fell (a bad fall now), move, crouch,
//     dash (null | { dir [x, z] world, left: toward its own left }), able,
//     windOk, hurt (0..1), gasp, hit (a flinch or a landing now) }
//   Down.motion(d) → Motion's posture target (0..4); Down.span(d) → the
//     blend's time (s) or undefined; Down.limp(d) → the ragdoll is on;
//     Down.lying(d) → fire's LYING flag; Down.rolling(d)
//   Down.speeds(k) → m/s by posture 0..8 (Clone.SPEEDS's, the crawl's)
//   Down.allows(posture, act) → what the server's `down::refuses` allows:
//     act "swing" | "heavy" | "guard" | "reach" | "stand" | "wrap" | "throw"
//   Down.riseMs(k, hurt, gasp) → a rise's time (ms)
window.Down = (() => {
  const STANDING = 0, KNEELING = 1, SITTING = 2, DRAGGING = 3, LIMP = 4, DOWN = 5, ROLLING = 6, CRAWLING = 7, RISING = 8;
  const NAMES = ["standing", "kneeling", "sitting", "dragging", "limp", "down", "rolling", "crawling", "rising"];
  // the knobs in natural units (tuning.rs has their start values)
  const DEFAULTS = Object.freeze({
    lieMs: 900, fallMs: 600, riseMs: 1200, riseWindPm: 1, riseMost: 3, riseWind: 180, rollMs: 500, rollM: 0.7, crawlSpeed: 0.25,
  });
  const KEYS = {
    "down.lie_ms": ["lieMs", 1000], "down.fall_ms": ["fallMs", 1000], "rise.ms": ["riseMs", 1000],
    "rise.wind_pm": ["riseWindPm", 1e6], "rise.most_pm": ["riseMost", 1e6], "rise.wind": ["riseWind", 1000],
    "roll.ms": ["rollMs", 1000], "roll.mm": ["rollM", 1e6], "crawl.speed_mm_s": ["crawlSpeed", 1e6],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key];
    const v = Number(value) / per;
    if (Number.isFinite(v)) k[name] = Math.max(0, v);
    return true;
  }

  const create = () => ({ state: STANDING, since: 0, until: 0, riseMs: 0, riseTo: STANDING });
  // a stored stance's posture: on the ground it is down (its caps make it
  // limp again when it is out); a roll, crawl or rise is not taken up again
  function restore(d, posture) {
    const p = posture | 0;
    d.state = p >= LIMP && p <= RISING ? DOWN : p >= STANDING && p <= DRAGGING ? p : STANDING;
    d.since = d.until = 0;
    return d;
  }

  function able(o) {
    const arms = (o && o.arms) || [true, true], stands = (o && o.stands) || [true, true];
    const legs = o && Number.isInteger(o.legs) ? o.legs : STANDING;
    const push = !!arms[0] || !!arms[1] || (!!stands[0] && !!stands[1]);
    return {
      rise: legs <= SITTING && push,
      to: Math.min(SITTING, legs),
      crawl: !!arms[0] || !!arms[1] || !!stands[0] || !!stands[1],
      roll: [!!arms[0] || !!stands[0], !!arms[1] || !!stands[1]],
    };
  }

  const riseMs = (k, hurt, gasp) => k.riseMs * Math.min(Math.max(1, k.riseMost), 1 + Math.max(0, Number(hurt) || 0) + (gasp ? k.riseWindPm : 0));

  function to(d, state, now, until = 0) {
    d.state = state;
    d.since = now;
    d.until = until;
  }
  function step(d, c, k, now) {
    const was = d.state, out = { state: was, was, spend: null, throw: null, lay: false };
    const a = c.able || able(null);
    const ok = c.windOk !== false;
    if (c.legs >= LIMP) {
      // not conscious, or dead: limp until it wakes
      if (was !== LIMP || d.until !== Infinity) to(d, LIMP, now, Infinity);
    } else if (c.fell) {
      to(d, LIMP, now, Math.max(now + k.fallMs, d.state === LIMP ? d.until : 0));
    } else {
      switch (d.state) {
        case LIMP:
          if (d.until === Infinity) d.until = now; // (woken)
          if (now >= d.until) { to(d, DOWN, now); out.lay = true; }
          break;
        case ROLLING:
          if (now >= d.until) { to(d, DOWN, now); out.lay = true; }
          break;
        case DOWN:
        case CRAWLING:
          if (c.dash && ok && a.roll[c.dash.left ? 0 : 1]) {
            to(d, ROLLING, now, now + k.rollMs);
            out.spend = "dash";
            out.throw = { kind: "roll", dir: c.dash.dir };
          } else if (c.move && !c.crouch && a.rise && ok) {
            d.riseMs = riseMs(k, c.hurt, c.gasp);
            d.riseTo = a.to;
            to(d, RISING, now, now + d.riseMs);
            out.spend = "rise";
          } else if (c.move && a.crawl) {
            if (d.state !== CRAWLING) to(d, CRAWLING, now);
          } else if (d.state === CRAWLING) to(d, DOWN, now);
          break;
        case RISING:
          if (c.hit || !a.rise) to(d, DOWN, now);
          else if (now >= d.until) to(d, Math.min(d.riseTo, c.legs), now);
          break;
        default:
          if (c.crouch && c.dash && ok) {
            to(d, LIMP, now, now + k.lieMs);
            out.spend = "dash";
            out.throw = { kind: "lie", dir: c.dash.dir };
          } else d.state = c.legs;
      }
    }
    out.state = d.state;
    return out;
  }

  const motion = (d) => (d.state < LIMP ? d.state : d.state === CRAWLING ? DRAGGING : d.state === RISING ? d.riseTo : LIMP);
  const span = (d) => (d.state === RISING ? d.riseMs / 1000 : undefined);
  const limp = (d) => d.state === LIMP || d.state === ROLLING;
  const lying = (d) => d.state >= LIMP;
  const rolling = (d) => d.state === ROLLING;
  const speeds = (k) => [1.6, 0.45, 0.3, 0.2, 0, 0, 0, k.crawlSpeed, 0];

  // what each posture allows, as the server's `down::refuses` (keep them
  // the same): busy (limp, rolling, crawling, rising) nothing; down a
  // light ground blow, the guard, what a hand reaches, a wrap; 0..3 all
  // but the ground blow
  function allows(posture, act) {
    const p = posture | 0, busy = p === LIMP || p === ROLLING || p === CRAWLING || p === RISING;
    switch (act) {
      case "swing": return !busy;
      case "heavy": return p < LIMP;
      case "guard": case "reach": case "wrap": return !busy;
      case "stand": case "throw": return p < LIMP;
      default: return false;
    }
  }

  return { STANDING, KNEELING, SITTING, DRAGGING, LIMP, DOWN, ROLLING, CRAWLING, RISING, NAMES, DEFAULTS, knob, create, restore, able, step, motion, span, limp, lying, rolling, speeds, allows, riseMs };
})();
