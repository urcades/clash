// Instant hits (docs/superpowers/specs/2026-12-11-instant-hits-design.md,
// slice 2): what a page's own fighter's blow meets first, worked out at
// contact from the bodies as this page draws them, so the blow's feedback
// (its sound, a splash of blood, the hit-pause, the struck body's flinch)
// does not wait for the server's reply. Nothing here changes what is sent
// or what the server judges; the reply still says what the blow did.
//
// The meeting is the server's order as the page knows it: Cut.preview's
// (by instant, then distance to the blade) on each body the strike names,
// and the other fighter's held weapons met on the way (Bout.weaponTouch):
// whichever the path meets first. A held weapon met first is a meeting of
// weapons: left to the server's `clash` frame, as before.
//
// Slice 3 (the predicted surface cut) builds on `first` and `surface`: the
// voxels `surface` gives are the ones the page may take out at once (below:
// `predictable`, the prediction book, `view`).
window.Hits = (() => {
  // The server's tissue indices (game/src/schema.rs Tissue) this needs.
  const BONE = 3, ARMOR = 9;
  // A splash at contact: thrown along the blade's travel, lifted a little,
  // at about this speed (m/s) and spread (the sideways share of it), as a
  // fresh spurt's burst (Blood.freshDrops' class 1) times `hits.splash_pm`.
  const SPLASH_SPEED = 2.5, SPLASH_SPREAD = 0.5, SPLASH_LIFT = 0.3, SPLASH_CLASS = 1;

  // What a voxel of tissue `t` is to a blow: "armour" (a body's own shell),
  // "bone", else "flesh" (skin, fat, muscle, nerve, organs, arteries).
  const kindOf = (t) => (t === ARMOR ? "armour" : t === BONE ? "bone" : "flesh");

  // The first thing a weapon (row `row`) moving along `samples` (blades in
  // world metres, a strike's path from its contact on: Bout.strikeLine's
  // `samples`) meets: of `bodies` (placed records { id, rigid: Cut.rigid's
  // placed this frame, with its `voxels` }) within `reach` (Cut.reach's),
  // and of `solids` (the foe's held weapons, Bout.solids'; may be empty).
  // `covered(id, voxel)` (optional) says whether a worn piece lies over a
  // body's voxel: a blow there meets the armour first. At most `cap` voxels
  // of each body are previewed (the first and those after it, for `surface`).
  // Returns null when it meets nothing; { kind: "weapon", firstAt, solid }
  // for a held weapon met first; else { kind ("flesh" | "bone" | "armour"),
  // body (its id), voxel ({ part, x, y, z, tissue, ... }), at (its centre,
  // world), firstAt (Cut.preview's), hits (the body's voxel indices met, in
  // order), rigid (the body's) }.
  function first(samples, bodies, reach, solids, row, covered, cap = 96) {
    const { Cut, Bout } = window;
    if (!samples || !samples.length) return null;
    let best = null;
    for (const v of bodies || []) {
      const r = v && v.rigid;
      if (!r || !r.count || !r.voxels) continue;
      const m = Cut.preview(samples, r, reach, Math.max(1, cap));
      if (m.first < 0 || !(m.firstAt < (best ? best.firstAt : Infinity))) continue;
      best = { body: v.id, index: m.first, firstAt: m.firstAt, hits: m.hits, rigid: r };
    }
    // a held weapon met before any body
    if (solids && solids.length && row) {
      const limit = best ? best.firstAt : Infinity;
      const w0 = Bout.weaponTouch(null, samples[0], solids, row);
      if (w0) return 0 <= limit ? { kind: "weapon", firstAt: 0, solid: w0.solid } : finish(best, covered);
      for (let k = 1; k < samples.length && k - 1 < limit; k++) {
        const w = Bout.weaponTouch(samples[k - 1], samples[k], solids, row);
        if (w && k - 1 + w.u <= limit) return { kind: "weapon", firstAt: k - 1 + w.u, solid: w.solid };
      }
    }
    return finish(best, covered);
  }
  function finish(best, covered) {
    if (!best) return null;
    const r = best.rigid, i = best.index, voxel = r.voxels[i];
    if (!voxel) return null;
    const at = [r.world[3 * i], r.world[3 * i + 1], r.world[3 * i + 2]];
    const kind = covered && covered(best.body, voxel) ? "armour" : kindOf(voxel.tissue);
    return { kind, body: best.body, voxel, at, firstAt: best.firstAt, hits: best.hits, rigid: r };
  }

  // The surface a blow that met flesh first goes through: of `met`'s hits
  // (first's), in the order met, the voxels of flesh before the first of
  // bone or a body's shell, at most `cap`; none when it met armour or bone
  // first. [{ index, voxel }].
  function surface(met, cap) {
    const out = [];
    if (!met || met.kind !== "flesh" || !(cap > 0)) return out;
    for (const i of met.hits) {
      const voxel = met.rigid.voxels[i];
      if (!voxel || kindOf(voxel.tissue) !== "flesh") break;
      out.push({ index: i, voxel });
      if (out.length >= cap) break;
    }
    return out;
  }

  // A clicked swing's momentum as the page can guess it (the server's
  // strike::apply without its roll and the striker's own speed): its attack
  // row's `base_momentum` (`def`) raised by its charge (0..1) at
  // `strike.charge_gain` (`gain`, thousandths: 1500 is 1.5 more at full).
  function swingMomentum(def, charge, gain) {
    const base = Math.max(0, Number(def && def.base_momentum) || 0);
    return (base * (1000 + Math.max(0, Number(gain) || 0) * Math.max(0, Math.min(1, Number(charge) || 0)))) / 1000;
  }

  // A splash of blood at contact for a blow through `soft` voxels of flesh
  // travelling along `travel` (any length, world): { n (drops: `share` of
  // a fresh spurt's burst of that size, Blood.freshDrops, with blood knobs
  // `k`), dir (unit), speed, spread }, or null for none.
  function splash(soft, travel, share, k) {
    const n = Math.round(Math.max(0, share) * window.Blood.freshDrops(soft, SPLASH_CLASS, k));
    if (!(n > 0)) return null;
    const t = travel || [0, 0, 0], l = Math.hypot(t[0], t[1], t[2]);
    const d = l > 0 ? [t[0] / l, t[1] / l + SPLASH_LIFT, t[2] / l] : [0, 1, 0], dl = Math.hypot(d[0], d[1], d[2]);
    return { n, dir: d.map((x) => x / dl), speed: SPLASH_SPEED, spread: SPLASH_SPREAD };
  }

  // The contact-to-feedback measure (a test aid: `window.duelHits()`, and
  // `?hitscheck` logs it): strikes sent, how many were felt at contact, and
  // the times (ms) from contact to first feedback and to the reply.
  const aid = () => ({ sent: 0, felt: 0, toFeel: [], toReply: [], since: 0 });
  function summary(a) {
    const q = (xs, p) => { if (!xs.length) return null; const s = xs.slice().sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10; };
    return { sent: a.sent, felt: a.felt, feel: { n: a.toFeel.length, median: q(a.toFeel, 0.5), p90: q(a.toFeel, 0.9), max: q(a.toFeel, 1) }, reply: { n: a.toReply.length, median: q(a.toReply, 0.5), p90: q(a.toReply, 0.9), max: q(a.toReply, 1) } };
  }

  // ---- slice 3: the predicted surface cut ----
  // At contact a clicked swing or thrust that met flesh first may take out
  // the surface it surely goes through (`surface`'s voxels) on the
  // attacker's page at once, before the server's reply; the reply corrects
  // it. Nothing here changes a voxel set: a predicted voxel is only HIDDEN
  // from the body's mesh (`view`), so everything the page works out from
  // its voxels (and so everything it sends) is as without prediction, and
  // putting one back shows the voxel and its paint exactly as they were.

  // The flesh tissues' rows as the server cuts them (game/src/arms.rs
  // MATERIALS: [shear_y, shear_f]; a test reads them from there), by the
  // server's tissue index; null for bone and a shell (never predicted).
  const FLESH = [[20, 40], [25, 45], [35, 60], null, [30, 30], [15, 30], [15, 30], [15, 30], [15, 30], null, [25, 45], [25, 45], [35, 60], [15, 30], [15, 30], [15, 30], [15, 30]];

  // The momentum (whole units) an edge needs to take out the first 1, 2, ...
  // voxels of `layer` (surface's), by the server's edged rule (strike.rs:
  // each voxel while momentum ≥ max(its shear_y, the floor), costing
  // shear_f × cut_cost / 1000; no bind, no roll): [need of 1, need of 2, ...],
  // up to the first voxel that is not flesh. `k`: { cutCost
  // (strike.cut_cost as stored: 60), floor (strike.floor / 1000: units) }.
  function needs(layer, k) {
    const out = [], cut = Number.isFinite(k && k.cutCost) ? k.cutCost : 60, floor = Number.isFinite(k && k.floor) ? k.floor : 8;
    let spent = 0, most = 0;
    for (const e of layer || []) {
      const row = e && e.voxel ? FLESH[e.voxel.tissue] : null;
      if (!row) break;
      most = Math.max(most, spent + Math.max(row[0], floor));
      out.push(most);
      spent += (row[1] * cut) / 1000;
    }
    return out;
  }

  // Whether weapon row `row` moving along `samples` comes within `margin`
  // (metres) of any of `solids` (Bout.solids'): each solid's zones (or
  // plate) made `margin` thicker, met as Bout.weaponTouch meets them.
  function solidNear(samples, solids, row, margin) {
    const { Bout } = window;
    if (!samples || !samples.length || !solids || !solids.length || !row) return false;
    const m = Math.max(0, Number(margin) || 0);
    const fat = solids.map((s) => ({ ...s, zones: (s.zones || []).map((z) => ({ ...z, half: z.half + m })), ...(s.plate ? { plate: { ...s.plate, half: s.plate.half + m } } : {}) }));
    if (Bout.weaponTouch(null, samples[0], fat, row)) return true;
    for (let k = 1; k < samples.length; k++) if (Bout.weaponTouch(samples[k - 1], samples[k], fat, row)) return true;
    return false;
  }

  // Whether a swing of `row` along `samples` (metres) lands with its
  // blade's flat, the page's edge direction `edge` (world) at the first
  // sample: the server's strike::flat_on, in metres (`voxelM`: a voxel's
  // size; `flatDeg`: meet.flat_deg; `thrustCos`: strike.thrust_cos / 1000).
  function flat(samples, row, edge, flatDeg, thrustCos, voxelM) {
    const z = row && Array.isArray(row.zones) ? row.zones.find((q) => q.contact === "edged") : null;
    const len = Number(row && row.length_mm) || 0;
    if (!z || !samples || !samples.length || !(len > 0) || !edge) return false;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => Math.hypot(a[0], a[1], a[2]);
    const first = samples[0], ax = [0, 1, 2].map((i) => first.tip[i] - first.base[i]), al = norm(ax);
    if (al < 1e-9) return false;
    const axis = ax.map((x) => x / al), across = (d) => { const a = dot(d, axis); return [0, 1, 2].map((i) => d[i] - axis[i] * a); };
    const el0 = norm(edge);
    if (el0 < 1e-9 || Math.abs(dot(edge, axis)) > el0 * Math.sin((15 * Math.PI) / 180)) return false;
    const e = across(edge), t = (Number(z.from_mm) + Number(z.to_mm)) / 2 / len;
    const at = (s) => [0, 1, 2].map((i) => s.base[i] + (s.tip[i] - s.base[i]) * t), p0 = at(first);
    let d = null;
    for (let k = 1; k < samples.length && !d; k++) { const p = at(samples[k]), q = [0, 1, 2].map((i) => p[i] - p0[i]); if (norm(q) >= voxelM / 2) d = q; }
    if (!d || Math.abs(dot(d, axis)) >= norm(d) * thrustCos) return false;
    const dd = across(d), dl = norm(dd), el = norm(e);
    if (dl < 1e-9 || el < 1e-9) return false;
    return Math.abs(dot(dd, e)) / (dl * el) < Math.cos((flatDeg * Math.PI) / 180);
  }

  // The cautious rule: of `layer` (surface's), the voxels a blow may take
  // out at once: { take (a prefix of layer), why (null, or the first reason
  // none or not all are taken) }. `g`: { blunt (a blunt contact: crushes,
  // not cuts), flat (lands with its flat), solidNear (a held weapon or a
  // shield of the target's within reach of the path), guarded (the target's
  // guard up or freshly pressed: a parry may come), covered(voxel) (a hard
  // worn piece right over it: hardOver), momentum (guessed, units), min (`hits.predict_min`
  // as a factor), cutCost, floor }. Each voxel taken is one the guessed
  // momentum takes `min` times over (needs).
  function predictable(layer, g) {
    const none = (why) => ({ take: [], why });
    if (!layer || !layer.length) return none("no flesh");
    if (g.blunt) return none("blunt");
    if (g.flat) return none("flat");
    if (g.solidNear) return none("weapon near");
    if (g.guarded) return none("guard");
    if (!(g.momentum > 0)) return none("momentum");
    const need = needs(layer, g);
    let n = 0, why = null;
    for (; n < need.length; n++) {
      if (g.covered && g.covered(layer[n].voxel)) { why = "armour"; break; }
      if (!(g.momentum >= g.min * need[n])) { why = "momentum"; break; }
    }
    return { take: layer.slice(0, n), why: n === 0 ? why || "no flesh" : null };
  }

  // Whether a blow whose weapon's head (Cut.head's) meets with `contact`
  // (the page's "edge" | "point" | "blunt") strikes blunt on the server: a
  // blunt head, or a piercing one that is not thrusting (the server's
  // ruling: a piercing zone not thrusting strikes blunt, as a spear swung).
  const strikesBlunt = (head, contact) => contact === "blunt" || (!!head && (head.contact === "blunt" || (head.contact === "piercing" && contact !== "point")));

  // The worn materials that keep a prediction off (items.rs MATERIALS, by
  // index): metal and hard ones (steel, iron, wood, obsidian, stone, mail).
  // Leather, padding and cloth do not (the owner: cloth and padding no
  // longer block; leather, as soft, is a guess).
  const HARD = new Set([0, 1, 2, 5, 6, 7]);
  // Whether one of `keys` (Voxels.key's of a body's hard worn cells) lies
  // right over voxel `v`: on its own cell or on one of its six faces (a
  // piece merely near, two cells off, does not count).
  function hardOver(keys, v) {
    if (!keys || !keys.size || !v) return false;
    const key = window.Voxels.key;
    if (keys.has(key(v.part, v.x, v.y, v.z))) return true;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (keys.has(key(v.part, v.x + dx, v.y + dy, v.z + dz))) return true;
    return false;
  }
  // Whether a blow that met `met` (first's) met flesh first as far as a
  // prediction goes: flesh, or flesh that only a worn piece near it made
  // "armour" (hardOver decides those).
  const fleshFirst = (met) => !!met && (met.kind === "flesh" || (met.kind === "armour" && !!met.voxel && kindOf(met.voxel.tissue) === "flesh"));

  // The predictions of a page (one book): `list` the open ones, `hidden`
  // body → Map(voxel key → prediction) of the voxels its mesh leaves out,
  // and the measure (`stats`, a test aid: blows predicted, voxels, put back
  // by cause, contact to the first voxel gone in ms and frames).
  const statsNew = () => ({ blows: 0, voxels: 0, shown: 0, kept: 0, backVoxels: 0, backBlows: {}, backBlowsAll: 0, skipped: {}, toGone: [], framesToGone: [] });
  const book = () => ({ list: [], hidden: new Map(), frame: 0, stats: statsNew() });
  const vkey = (c) => ((c.part * 256 + c.x + 128) * 256 + c.y + 128) * 256 + c.z + 128; // (Voxels.key, no range check)

  // A prediction for the strike tagged `key` (Bout.key) on body `body`:
  // `take` (predictable's) as removals to hold in the reveal queue `q`
  // (each { part, x, y, z, removed: true, body, predicted }), revealed with
  // the blade (`show`). Returns the prediction ({ changes, ... }).
  function predict(B, key, body, take, q, now) {
    const pr = { key, body, q, sentAt: now, replyAt: null, done: false, keys: new Map(), shown: new Set(), changes: [], back: 0, gone: false, frame: B.frame };
    for (const e of take) {
      const v = e.voxel, c = { part: v.part, x: v.x, y: v.y, z: v.z, removed: true, body, predicted: pr };
      pr.keys.set(vkey(c), c);
      pr.changes.push(c);
    }
    if (!pr.changes.length) return null;
    B.list.push(pr);
    B.stats.blows++;
    B.stats.voxels += pr.changes.length;
    return pr;
  }
  // A blow not predicted, and why (the measure).
  function skipped(B, why) {
    B.stats.skipped[why] = (B.stats.skipped[why] || 0) + 1;
  }
  // A predicted change `c` reached by the blade at `now`: its voxel is
  // hidden (true), unless its prediction is over (false).
  function show(B, c, now) {
    const pr = c && c.predicted;
    if (!pr || pr.done) return false;
    const k = vkey(c);
    if (pr.shown.has(k)) return false;
    pr.shown.add(k);
    if (!B.hidden.has(pr.body)) B.hidden.set(pr.body, new Map());
    B.hidden.get(pr.body).set(k, pr);
    B.stats.shown++;
    if (!pr.gone) {
      pr.gone = true;
      B.stats.toGone.push(now - pr.sentAt);
      B.stats.framesToGone.push(B.frame - pr.frame);
    }
    return true;
  }
  // Prediction `pr` ends: the voxels in `keep` (keys the server removed)
  // stay hidden until the server's change is applied (`applied`); every
  // other is shown again, and none of its changes still waits in the
  // reveal queue (the server's own reveal there). Returns whether any
  // hidden voxel came back (its body's mesh is to be built again).
  function end(B, pr, cause, keep) {
    if (pr.done) return false;
    pr.done = true;
    B.list.splice(B.list.indexOf(pr), 1);
    if (pr.q) pr.q.held = pr.q.held.filter((h) => !(h.change && h.change.predicted === pr));
    const hid = B.hidden.get(pr.body);
    let back = 0, shownBack = false;
    for (const k of pr.keys.keys()) {
      if (keep && keep.has(k)) { B.stats.kept++; continue; }
      back++;
      if (hid && hid.get(k) === pr) { hid.delete(k); shownBack = true; }
    }
    if (hid && !hid.size) B.hidden.delete(pr.body);
    if (back) {
      B.stats.backVoxels += back;
      B.stats.backBlows[cause] = (B.stats.backBlows[cause] || 0) + 1;
      B.stats.backBlowsAll++;
    }
    pr.back = back;
    pr.cause = back ? cause : null;
    return shownBack;
  }
  const byKey = (B, key) => B.list.find((p) => p.key === key) || null;
  // The strike tagged `key` was refused: its prediction goes back.
  // Returns the bodies whose mesh changed.
  function refused(B, key) {
    const pr = byKey(B, key);
    return pr && end(B, pr, "refused") ? [pr.body] : [];
  }
  // The strike tagged `key` was answered at `now`, removing `removed`
  // voxels in all: with none, its prediction goes back at once (a parry, a
  // clash, armour, too little momentum: the reply says otherwise).
  function answered(B, key, removed, now) {
    const pr = byKey(B, key);
    if (!pr) return [];
    pr.replyAt = now;
    return removed > 0 ? [] : end(B, pr, "nothing removed") ? [pr.body] : [];
  }
  // A `changes` frame of body `body` came at `now` (after the page applied
  // or held it): the open predictions on it whose strike was answered, or
  // that this frame removes anything from, end: what the server removed
  // stays gone, the rest comes back at once. Returns the bodies whose mesh
  // changed.
  function arrived(B, body, changes, now) {
    const out = [];
    if (!Array.isArray(changes) || !changes.length) return out;
    const removed = new Set();
    for (const c of changes) if (c.removed) removed.add(vkey(c));
    for (const pr of B.list.slice()) {
      if (pr.body !== body || (pr.replyAt === null && !removed.size)) continue;
      if (end(B, pr, "not removed", removed)) out.push(body);
    }
    return out;
  }
  // The server's changes `changes` of body `body` were applied to its set:
  // a voxel hidden for a prediction now goes (or stays) as the set says.
  function applied(B, body, changes) {
    const hid = B.hidden.get(body);
    if (!hid) return;
    for (const c of changes) hid.delete(vkey(c));
    if (!hid.size) B.hidden.delete(body);
  }
  // Each frame (`now`): a prediction with nothing to settle it
  // REVEAL_AFTER_MS (Cut's) after its strike goes back. Returns the bodies
  // whose mesh changed.
  function due(B, now, afterMs) {
    B.frame++;
    const out = [];
    for (const pr of B.list.slice()) if (now - pr.sentAt >= afterMs && end(B, pr, pr.replyAt === null ? "no reply" : "no changes")) out.push(pr.body);
    return out;
  }
  // Body `body` was made anew or dropped (its set replaced): its
  // predictions are over and nothing of it is hidden.
  function forgetBody(B, body) {
    for (const pr of B.list.slice()) if (pr.body === body) { pr.done = true; B.list.splice(B.list.indexOf(pr), 1); if (pr.q) pr.q.held = pr.q.held.filter((h) => !(h.change && h.change.predicted === pr)); }
    B.hidden.delete(body);
  }
  // Everything forgotten (a reset, a closed socket): nothing hidden.
  function clear(B) {
    for (const pr of B.list) { pr.done = true; if (pr.q) pr.q.held = pr.q.held.filter((h) => !(h.change && h.change.predicted === pr)); }
    B.list = [];
    B.hidden.clear();
  }
  // Voxel set `set` of body `body` as its mesh is built: the set itself,
  // or, with voxels hidden, a set of the rest (the same voxel objects).
  function view(B, body, set) {
    const hid = B.hidden.get(body);
    if (!hid || !hid.size) return set;
    const voxels = new Map();
    for (const [k, v] of set.voxels) if (!hid.has(k)) voxels.set(k, v);
    return { voxels, dirty: true };
  }
  // The measure, summed: { blows, voxels, kept, back (blows with any voxel
  // put back, by cause), backPct, gone (ms and frames, contact to the first
  // voxel hidden), skipped }; with `reset`, started again.
  function predictSummary(B, reset) {
    const s = B.stats, q = (xs, p) => { if (!xs.length) return null; const o = xs.slice().sort((x, y) => x - y); return Math.round(o[Math.min(o.length - 1, Math.floor(p * o.length))] * 10) / 10; };
    const out = {
      clicked: s.clicked || 0, blows: s.blows, voxels: s.voxels, shown: s.shown, kept: s.kept, backVoxels: s.backVoxels, back: { ...s.backBlows }, backBlows: s.backBlowsAll,
      backPct: s.blows ? Math.round((1000 * s.backBlowsAll) / s.blows) / 10 : null,
      gone: { n: s.toGone.length, median: q(s.toGone, 0.5), p90: q(s.toGone, 0.9), max: q(s.toGone, 1), frames: { median: q(s.framesToGone, 0.5), max: q(s.framesToGone, 1) } },
      skipped: { ...s.skipped },
    };
    if (reset) B.stats = statsNew();
    return out;
  }

  return {
    first, surface, swingMomentum, splash, kindOf, aid, summary, BONE, ARMOR,
    FLESH, needs, solidNear, flat, predictable, book, predict, skipped, show, refused, answered, arrived, applied, due, forgetBody, clear, view, predictSummary, vkey, HARD, hardOver, fleshFirst, strikesBlunt,
  };
})();
