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
  // first. [{ index, voxel }]. With `aroundBone` (an edge: deeper cuts,
  // slice 2, the server's edge goes around a bone it cannot shear), bone
  // met after the first flesh does not end it: its voxels are in the list
  // too (only flesh counts toward `cap`), and only a shell ends it.
  function surface(met, cap, aroundBone) {
    const out = [];
    if (!met || met.kind !== "flesh" || !(cap > 0)) return out;
    let flesh = 0;
    for (const i of met.hits) {
      const voxel = met.rigid.voxels[i];
      const kind = voxel ? kindOf(voxel.tissue) : null;
      if (kind !== "flesh" && !(aroundBone && kind === "bone")) break;
      out.push({ index: i, voxel });
      if (kind === "flesh" && ++flesh >= cap) break;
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
  const FLESH = [[20, 40], [25, 45], [35, 60], null, [30, 30], [15, 30], [30, 55], [12, 25], [15, 30], null, [25, 45], [25, 45], [35, 60], [20, 40], [18, 40], [12, 25], [10, 22], [55, 80], [35, 60]]; // (cords: 17 tendon, 18 the feeling nerve)
  // Bone's row (the same MATERIALS: [shear_y, shear_f]): what an edge going
  // around it pays (deeper cuts, slice 2). Never predicted cut.
  const BONE_ROW = [115, 130];
  // What an edge pays at a bone voxel with momentum `m` (units), by the
  // server's rule (strike.rs, deeper cuts slice 2): its cut cost (shear_f ×
  // cut_cost / 1000, no bind) if it shears it (m ≥ shear_y), else that ×
  // strike.bone_drag_pm / 1000 (`k.boneDrag`, 1000) as it goes around.
  function boneCost(m, k) {
    const cut = Number.isFinite(k && k.cutCost) ? k.cutCost : 60, drag = Number.isFinite(k && k.boneDrag) ? k.boneDrag : 1000;
    const full = (BONE_ROW[1] * cut) / 1000;
    return m >= BONE_ROW[0] ? full : (full * drag) / 1000;
  }

  // The momentum (whole units) a blade needs to take out the first 1, 2,
  // ... voxels of `layer` (surface's), by the server's rules (strike.rs):
  // each voxel while momentum ≥ max(its shear yield, the floor), costing
  // its cut. An edge: yield shear_y, cost shear_f × cut_cost / 1000 (no
  // bind, no roll). A point (`k.point`: a piercing zone thrusting): yield
  // shear_y × pierce_pm / 1000, cost shear_f × cut_cost × pierce_cost /
  // 1000 × pierce_pm / 1000 (/ 1000 for units). [need of 1, need of 2,
  // ...], up to the first voxel that is not flesh. `k`: { cutCost
  // (strike.cut_cost as stored: 60), floor (strike.floor / 1000: units),
  // point, pierce (the zone's pierce_pm), pierceCost (strike.pierce_cost) }.
  function needs(layer, k) {
    const out = [];
    let spent = 0, most = 0;
    for (const e of layer || []) {
      const c = cutOf(e, k);
      if (!c) break;
      most = Math.max(most, spent + c.at);
      out.push(most);
      spent += c.cost;
    }
    return out;
  }
  // One flesh voxel `e` (a layer's entry) to a blade (needs' `k`): { at (the
  // momentum it needs: its yield or the floor), cost }, or null if not flesh.
  function cutOf(e, k) {
    const row = e && e.voxel ? FLESH[e.voxel.tissue] : null;
    if (!row) return null;
    const cut = Number.isFinite(k && k.cutCost) ? k.cutCost : 60, floor = Number.isFinite(k && k.floor) ? k.floor : 8;
    const point = !!(k && k.point), pierce = point && Number.isFinite(k.pierce) ? k.pierce : 1000, pc = point && Number.isFinite(k.pierceCost) ? k.pierceCost : 500;
    const yieldAt = point ? (row[0] * pierce) / 1000 : row[0];
    return { at: Math.max(yieldAt, floor), cost: point ? (row[1] * cut * pc / 1000 * pierce / 1000) / 1000 : (row[1] * cut) / 1000 };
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
  // sample: the server's strike::flat_at, in metres (`voxelM`: a voxel's
  // size; `flatDeg`: meet.flat_deg; `thrustCos`: strike.thrust_cos / 1000).
  // (deeper cuts, slice 5: judged where the blade meets, at sample `k`,
  // `alongMm` from its base; without them, at the middle of its first
  // edged zone at the first sample, as strike::flat_on.) The edge is
  // carried to sample k by the least turn of the blade's axis.
  function flat(samples, row, edge, flatDeg, thrustCos, voxelM, k = 0, alongMm = null) {
    const z = row && Array.isArray(row.zones) ? row.zones.find((q) => q.contact === "edged") : null;
    const len = Number(row && row.length_mm) || 0;
    if (!z || !samples || !samples.length || !(len > 0) || !edge) return false;
    const kk = Math.max(0, Math.min(samples.length - 1, Math.floor(Number(k) || 0)));
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => Math.hypot(a[0], a[1], a[2]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (s) => { const a = [0, 1, 2].map((i) => s.tip[i] - s.base[i]), l = norm(a); return l < 1e-9 ? null : a.map((x) => x / l); };
    const axis0 = unit(samples[0]), axis = unit(samples[kk]);
    if (!axis0 || !axis) return false;
    const el0 = norm(edge);
    if (el0 < 1e-9 || Math.abs(dot(edge, axis0)) > el0 * Math.sin((15 * Math.PI) / 180)) return false;
    let ec = edge;
    const c = dot(axis0, axis);
    if (c > -1 + 1e-9) { const v = cross(axis0, axis), vxe = cross(v, edge), vvxe = cross(v, vxe); ec = [0, 1, 2].map((i) => edge[i] + vxe[i] + vvxe[i] / (1 + c)); }
    const across = (d) => { const a = dot(d, axis); return [0, 1, 2].map((i) => d[i] - axis[i] * a); };
    const e = across(ec), t = Math.max(0, Math.min(1, (Number.isFinite(alongMm) ? alongMm : (Number(z.from_mm) + Number(z.to_mm)) / 2) / len));
    const at = (s) => [0, 1, 2].map((i) => s.base[i] + (s.tip[i] - s.base[i]) * t), p0 = at(samples[kk]);
    let d = null;
    for (let j = kk + 1; j < samples.length && !d; j++) { const p = at(samples[j]), q = [0, 1, 2].map((i) => p[i] - p0[i]); if (norm(q) >= voxelM / 2) d = q; }
    for (let j = kk - 1; j >= 0 && !d; j--) { const p = at(samples[j]), q = [0, 1, 2].map((i) => p0[i] - p[i]); if (norm(q) >= voxelM / 2) d = q; }
    if (!d || Math.abs(dot(d, axis)) >= norm(d) * thrustCos) return false;
    const dd = across(d), dl = norm(dd), el = norm(e);
    if (dl < 1e-9 || el < 1e-9) return false;
    return Math.abs(dot(dd, e)) / (dl * el) < Math.cos((flatDeg * Math.PI) / 180);
  }

  // Of `layer` (surface's), the run its weapon's cutting zones meet: for a
  // weapon (`zones`, its row's) with a blunt zone (a haft, a grip), the
  // voxels `metBy(i)` (Cut.preview's hits for zone i, with a box reach)
  // has for a zone that is not blunt, up to the first that none of them
  // meets (the server meets that one with the haft: blunt, nothing cut).
  function bladeOnly(layer, zones, metBy) {
    if (!layer || !layer.length || !Array.isArray(zones) || zones.length < 2) return layer;
    const cutting = zones.map((z, i) => (z && z.contact !== "blunt" ? i : -1)).filter((i) => i >= 0);
    if (cutting.length === zones.length) return layer;
    const met = new Set();
    for (const i of cutting) for (const v of metBy(i)) met.add(v);
    let n = 0;
    while (n < layer.length && met.has(layer[n].index)) n++;
    return layer.slice(0, n);
  }

  // The server's item materials (game/src/arms.rs ITEM_MATERIALS, in
  // items.rs MATERIALS order; a test reads them from there): [shear_y,
  // shear_f, absorb_pm, point_pm].
  const ITEM = [[400, 600, 50, 4000], [320, 480, 60, 4000], [60, 95, 300, 1000], [30, 55, 400, 1000], [12, 28, 700, 1000], [120, 60, 30, 1000], [900, 1200, 20, 4000], [360, 520, 40, 200], [25, 45, 250, 600],
    // (Shellshock: ceramic, aramid; outfits: bronze, scale, fur, straw, polymer, glass)
    [2600, 900, 120, 4000], [300, 520, 450, 9000], [300, 480, 60, 4000], [340, 500, 80, 2500], [18, 35, 500, 500], [6, 12, 300, 200], [60, 90, 200, 1000], [70, 50, 20, 1000],
    // (the weapon metals: brass, high steel, star iron, mithril, adamantine, sawatsa)
    [220, 380, 70, 4000], [520, 780, 40, 4600], [480, 720, 30, 4400], [800, 1120, 40, 6400], [1000, 1400, 20, 8000], [16000, 22000, 20, 12000]];

  // A blow through the soft worn voxels `mats` (material indices) over its
  // entry, with momentum `m` (units), as strike.rs's armour layer (the
  // first step's armour, unheavy): each voxel passed when m ≥ its yield
  // (an edge: shear_y × armour.edge_pm / 1000; a point, `k.armourPoint`:
  // shear_y × point_pm / 1000 × pierce_pm / 1000), costing (an edge)
  // shear_f × cut_cost × edge_pm / 10^6, (a point) shear_f × cut_cost ×
  // pierce_cost / 1000 × pierce_pm / 1000 / 1000, all kept; the layer pays
  // its voxels' mean cost. One not passed turns the blade: the rest of the
  // body is met blunt, nothing is cut (its material's absorb_pm is what
  // is kept of a blow turned). { m (what is left, units), turned }.
  function throughSoft(mats, m, k) {
    if (!mats || !mats.length) return { m, turned: false };
    const cut = Number.isFinite(k.cutCost) ? k.cutCost : 60, edge = Number.isFinite(k.edgePm) ? k.edgePm : 5500;
    const pierce = Number.isFinite(k.pierce) ? k.pierce : 1000, pc = Number.isFinite(k.pierceCost) ? k.pierceCost : 500;
    // (deeper cuts, slice 3: an edge with softSlip of a voxel's yield, short
    // of it, slips through, the voxel keeping softKeep per mille of what is
    // left: the layer keeps their mean, as strike.rs's)
    const slip = Number.isFinite(k.softSlip) ? k.softSlip : 350, softKeep = Number.isFinite(k.softKeep) ? k.softKeep : 400;
    let cost = 0, keep = 0;
    for (const i of mats) {
      const row = ITEM[i];
      if (!row) return { m: 0, turned: true };
      const at = k.armourPoint ? (row[0] * row[3] / 1000 * pierce) / 1000 : (row[0] * edge) / 1000;
      const slips = !k.armourPoint && !(m >= at) && m >= (at * slip) / 1000;
      if (!(m >= at) && !slips) return { m: 0, turned: true };
      cost += k.armourPoint ? (row[1] * cut * pc / 1000 * pierce / 1000) / 1000 : (row[1] * cut * edge) / 1e6;
      keep += slips ? softKeep : 1000;
    }
    return { m: ((m - cost / mats.length) * keep) / (mats.length * 1000), turned: false };
  }

  // The cautious rule: of `layer` (surface's), the voxels a blow may take
  // out at once: { take (a prefix of layer), why (null, or the reason none
  // is taken), depth (the voxels the guess takes) }. `g`: { blunt (a blunt
  // contact: crushes, not cuts), flat (lands with its flat), solidNear (a
  // held weapon or a shield of the target's within reach of the path),
  // guarded (the target's guard up or freshly pressed: a parry may come),
  // covered(voxel) (a hard worn piece right over it: hardOver), soft(voxel)
  // (the soft worn voxels' materials right over it: softOver), momentum
  // (guessed, units), depthPm (`hits.predict_depth_pm`: the share of the
  // depth taken), and needs' and throughSoft's knobs }. The depth: the
  // voxels the momentum left after the soft armour takes (needs), up to a
  // hard piece; taken: that × depthPm, at least one; none under one.
  function predictable(layer, g) {
    const none = (why) => ({ take: [], why, depth: 0 });
    if (!layer || !layer.length) return none("no flesh");
    if (g.blunt) return none("blunt");
    if (g.flat) return none("flat");
    if (g.solidNear) return none("weapon near");
    if (g.guarded) return none("guard");
    if (!(g.momentum > 0)) return none("momentum");
    if (g.covered && g.covered(layer[0].voxel)) return none("armour");
    // the server's walk, voxel by voxel: a hard piece over one ends it; the
    // first soft one over one is the blow's armour layer (strike.rs: only
    // the first armour step is charged), passed and paid for or the blade
    // turned (the rest blunt: nothing more cut); then the voxel's yield
    // (or the floor) and its cost (cutOf)
    // (deeper cuts, slice 2: an edge goes around bone it cannot shear, and
    // never takes it here: a bone entry in the layer, surface's with
    // aroundBone, costs the blade, and the flesh past it may be taken)
    let m = g.momentum, d = 0, softMet = false, turned = false;
    const cutList = [];
    for (let j = 0; j < layer.length; j++) {
      const voxel = layer[j].voxel;
      if (voxel && kindOf(voxel.tissue) === "bone") {
        if (g.point || j === 0) break;
        const floor = Number.isFinite(g.floor) ? g.floor : 8;
        if (!(m >= floor)) break;
        m -= boneCost(m, g);
        continue;
      }
      const c = cutOf(layer[j], g);
      if (!c) break;
      if (j > 0 && g.covered && g.covered(voxel)) break;
      if (!softMet && g.soft) {
        const mats = g.soft(voxel);
        if (mats && mats.length) {
          softMet = true;
          const t = throughSoft(mats, m, g);
          if (t.turned) { turned = true; break; }
          m = t.m;
        }
      }
      if (!(m >= c.at)) break;
      m -= c.cost;
      cutList.push(layer[j]);
      d++;
    }
    if (turned && d === 0) return none("soft armour");
    if (d < 1) return none(cutOf(layer[0], g) ? "momentum" : "no flesh");
    const share = Number.isFinite(g.depthPm) ? g.depthPm : 500;
    const n = Math.max(1, Math.floor((d * share) / 1000));
    return { take: cutList.slice(0, n), why: null, depth: d };
  }

  // Whether a blow whose weapon's head (Cut.head's) meets with `contact`
  // (the page's "edge" | "point" | "blunt") strikes blunt on the server: a
  // blunt head, or a piercing one that is not thrusting (the server's
  // ruling: a piercing zone not thrusting strikes blunt, as a spear swung).
  const strikesBlunt = (head, contact) => contact === "blunt" || (!!head && (head.contact === "blunt" || (head.contact === "piercing" && contact !== "point")));

  // The worn materials that keep a prediction off (items.rs MATERIALS, by
  // index): metal and hard ones (steel, iron, wood, obsidian, stone, mail,
  // power armour's ceramic; outfits: bronze, scale, glass). Leather,
  // padding, cloth and aramid do not (the owner: cloth and padding no
  // longer block; leather and aramid, as soft, are guesses): throughSoft
  // prices them.
  const HARD = new Set([0, 1, 2, 5, 6, 7, 9, 11, 12, 16, 17, 18, 19, 20, 21, 22]);
  // The cells right over voxel `v` (Voxels.key's): its own, and out from
  // each of its open faces (the neighbour not in its body: `occupied(key)`)
  // up to `reach` cells, to the first one of its body: what lies over a
  // wound's floor as well as over whole skin. A piece to the side does not
  // count. With no `occupied`, its own cell and its six faces.
  const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function overKeys(v, occupied, reach = 3) {
    const key = window.Voxels.key, out = [key(v.part, v.x, v.y, v.z)];
    for (const [dx, dy, dz] of FACES) {
      for (let n = 1; n <= (occupied ? reach : 1); n++) {
        const k = key(v.part, v.x + dx * n, v.y + dy * n, v.z + dz * n);
        if (occupied && occupied(k)) break;
        out.push(k);
      }
    }
    return out;
  }
  // Whether one of `keys` (a Set of a body's hard worn cells' Voxels.key's)
  // lies right over voxel `v` (overKeys; a piece merely near does not count).
  function hardOver(keys, v, occupied) {
    if (!keys || !keys.size || !v) return false;
    return overKeys(v, occupied).some((k) => keys.has(k));
  }
  // The materials of `cells` (Map of Voxels.key → material index: a body's
  // soft worn cells) right over voxel `v` (overKeys).
  function softOver(cells, v, occupied) {
    const out = [];
    if (!cells || !cells.size || !v) return out;
    for (const k of overKeys(v, occupied)) {
      const m = cells.get(k);
      if (m !== undefined) out.push(m);
    }
    return out;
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
      if (pr.ownReply && pr.replyAt === null) continue; // (a round's: only after its own reply, not another round's frame in a burst)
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
  // REVEAL_AFTER_MS (Cut's; its own `afterMs`, a round's) after its strike
  // goes back. Returns the bodies
  // whose mesh changed.
  function due(B, now, afterMs) {
    B.frame++;
    const out = [];
    for (const pr of B.list.slice()) if (now - pr.sentAt >= (pr.afterMs || afterMs) && end(B, pr, pr.replyAt === null ? "no reply" : "no changes")) out.push(pr.body);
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
    FLESH, BONE_ROW, boneCost, needs, solidNear, flat, predictable, book, predict, skipped, show, refused, answered, arrived, applied, due, forgetBody, clear, view, predictSummary, vkey, HARD, hardOver, fleshFirst, strikesBlunt, ITEM, throughSoft, softOver, overKeys, bladeOnly,
  };
})();
