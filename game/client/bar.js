// The bottom bar (the HUD pass, 2026-12-16): what you are and what you
// carry, in one place along the bottom edge, over the world.
//
//   left    the run (the rung, what to do next, points to spend) over your
//           build's figures and weight
//   centre  what is in your hands, each item a card with its picture (its
//           own voxels, seen side on), its name and, for a gun, the rounds
//           in it over what is left (each magazine a pip filled to its
//           rounds, or the loose spares); for a bow, the arrows to hand
//   then    what hangs on you to draw (the sheath, the back, the hip and
//           the back strap), smaller cards, dim
//   right   the belt and the rig: bandage rolls, magazines, small things,
//           the quiver's arrows and the pack
//
// Bar.model(v) is pure (what to show, from the game's view); Bar.mount()
// and Bar.draw(s, model, pictureOf) are the DOM's (browser only). A write
// goes to the page only when what it says changed. Bar.picture(cells) is
// pure: a model's voxels seen side on (its longest extent across, its
// next down, nearest wins), for the cards' little canvases.
window.Bar = (() => {
  const GOLD = "#e8c46a", TEXT = "#ece9e1", DIM = "rgba(236,233,225,0.55)", FAINT = "rgba(236,233,225,0.32)";
  const PANEL = "background:rgba(12,12,14,0.62);border:1px solid rgba(255,255,255,0.08);border-radius:4px;";
  const FONT = "ui-monospace,Menlo,Consolas,monospace";
  const NAMES = { broadsword: "sword", "morning-star": "morning star", "oil-pot": "oil pot", roll: "bandage", "pistol-mag": "pistol mag", "rifle-mag": "rifle mag", "carbine-mag": "carbine mag" };
  const nameOf = (id) => (!id ? "" : Object.hasOwn(NAMES, id) ? NAMES[id] : String(id).replace(/-/g, " "));
  const MOST_PX = 3; // css px a voxel at most: a pistol stays small beside a rifle
  const PLACES = { sheath: "sheath", back: "back", hip: "hip", strap: "strap" };

  // What the bar shows, from `v`:
  //   run: { rung, state (0 fighting, 1 it yields, 2 won, 3 won sparing it),
  //     points } or null (off the ring and the range)
  //   figures: { frame, muscle, fat, endurance, speed, weight (g) } or null
  //   holds: [left, right] each { item, weapon } or null
  //   gun: { item, cap, per (pellets a shell), loaded, mags: [{ n, cap }],
  //     loose, reload (0..1 or null) } for the gun in hand, or null
  //   arrows: arrows to hand (a bow held), or null
  //   stowed, back: { item, weapon } or null; hung: [{ spot, item, weapon }]
  //   belt: [{ slot, item }] (rolls); pouches: [{ slot, item, weapon }]
  //   magRounds(item) → rounds in a magazine; magCap(weapon) → its size
  //   quiver: arrows in the quiver worn (or null); pack: things in the
  //     pack worn (or null)
  function model(v) {
    const out = { run: null, figures: null, hands: [], body: [], belt: [] };
    if (v.run) {
      const r = v.run, won = r.state >= 2;
      out.run = {
        title: `rung ${r.rung}`,
        state: r.state === 1 ? "it yields" : won ? (r.state === 3 ? "won · spared" : "won") : "fighting",
        goal: r.state === 1 ? "let it go, or finish it" : won ? "rest, then ring the bell by your gate" : null,
        points: r.points > 0 ? `${r.points} point${r.points === 1 ? "" : "s"} to spend at the terminal` : null,
      };
    }
    if (v.figures) {
      const f = v.figures, n = (x) => (x !== undefined && x !== null && Number.isFinite(Number(x)) ? Number(x) : 1000);
      out.figures = [["frame", n(f.frame)], ["muscle", n(f.muscle)], ["fat", n(f.fat)], ["end", n(f.endurance)], ["speed", n(f.speed)],
        ["kg", ((Number(f.weight) > 0 ? Number(f.weight) : 70000) / 1000).toFixed(1)]];
    }
    // the hands: one card an item (both hands on one item: one card)
    const [l, r] = v.holds || [null, null];
    const items = [];
    if (r && r.weapon) items.push({ hand: l && l.item === r.item ? "both hands" : "right", ...r });
    if (l && l.weapon && !(r && r.item === l.item)) items.push({ hand: "left", ...l });
    for (const h of items) {
      const card = { hand: h.hand, item: h.item, weapon: h.weapon, name: nameOf(h.weapon), count: null, of: null, pips: [], note: null, reload: null };
      if (v.gun && v.gun.item === h.item) {
        const g = v.gun, per = Math.max(1, g.per || 1), sh = (k) => Math.ceil(k / per);
        card.count = String(sh(g.loaded));
        card.of = `/${sh(g.cap)}`;
        card.pips = (g.mags || []).map((m) => Math.max(0, Math.min(1, m.n / Math.max(1, m.cap))));
        const loose = sh(g.loose || 0);
        card.note = g.reload !== null && g.reload !== undefined ? "reloading"
          : g.mags && g.mags.length ? `${g.mags.length} mag${g.mags.length === 1 ? "" : "s"}${loose ? ` +${loose}` : ""}`
          : `${loose} spare${per > 1 ? " shells" : ""}`;
        card.empty = g.loaded === 0;
        card.reload = g.reload ?? null;
      } else if (v.arrows !== null && v.arrows !== undefined && /bow/.test(h.weapon)) {
        card.count = String(v.arrows);
        card.note = v.arrows === 1 ? "arrow" : "arrows";
        card.empty = v.arrows === 0;
      }
      out.hands.push(card);
    }
    if (!out.hands.length) out.hands.push({ hand: "hands", item: null, weapon: null, name: "bare hands", count: null, of: null, pips: [], note: null, reload: null });
    // on the body, to draw
    const put = (place, x) => { if (x && x.weapon) out.body.push({ place: PLACES[place], item: x.item, weapon: x.weapon, name: nameOf(x.weapon) }); };
    put("sheath", v.stowed);
    put("back", v.back);
    for (const h of v.hung || []) if (h.spot === 0) put("hip", h); else if (h.spot === 1) put("strap", h);
    // the belt and the rig: alike things together
    const rolls = (v.belt || []).length;
    if (rolls) out.belt.push({ item: v.belt[0].item, weapon: "roll", name: "bandage", n: rolls });
    const mags = [], small = new Map();
    for (const p of v.pouches || []) {
      if (/-mag$/.test(p.weapon)) mags.push(p);
      else small.set(p.weapon, (small.get(p.weapon) || []).concat(p));
    }
    for (const [w, list] of small) out.belt.push({ item: list[0].item, weapon: w, name: nameOf(w), n: list.length });
    if (mags.length) {
      const by = new Map();
      for (const m of mags) by.set(m.weapon, (by.get(m.weapon) || []).concat(m));
      for (const [w, list] of by) {
        const cap = v.magCap ? v.magCap(w) : 0;
        const pips = list.map((m) => (v.magRounds && cap ? Math.max(0, Math.min(1, v.magRounds(m.item) / cap)) : 1)).sort((a, b) => b - a);
        out.belt.push({ item: list[0].item, weapon: w, name: nameOf(w), n: list.length, pips });
      }
    }
    if (v.quiver !== null && v.quiver !== undefined) out.belt.push({ item: null, weapon: "quiver", name: "quiver", n: v.quiver, unit: "arrows" });
    if (v.pack !== null && v.pack !== undefined) out.belt.push({ item: null, weapon: "pack", name: "pack", n: v.pack, unit: v.pack === 1 ? "thing" : "things" });
    return out;
  }

  // A model's voxels (`cells`: [{ x, y, z, rgb }]) seen side on: its
  // longest extent across (u), its next up (v), the third toward the eye
  // (nearest drawn); { w, h, px: [{ u, v, rgb }] } with u, v from 0, v up.
  // (A gun's slide is toward -x in the item's own voxels: v runs down x,
  // so it sits on top and the grip hangs below.)
  function picture(cells) {
    if (!cells || !cells.length) return { w: 0, h: 0, px: [] };
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const c of cells) [c.x, c.y, c.z].forEach((x, k) => { if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; });
    const ext = [0, 1, 2].map((k) => hi[k] - lo[k]);
    // across: the longest extent; up: whichever of the other two shows
    // more of it (a sword's flat, not its edge)
    const U = [0, 1, 2].sort((a, b) => ext[b] - ext[a] || a - b)[0], rest = [0, 1, 2].filter((k) => k !== U);
    const area = (k) => new Set(cells.map((c) => `${[c.x, c.y, c.z][U]},${[c.x, c.y, c.z][k]}`)).size;
    const [V, D] = area(rest[0]) >= area(rest[1]) ? rest : [rest[1], rest[0]];
    const w = ext[U] + 1, h = ext[V] + 1, best = new Map();
    for (const c of cells) {
      const p = [c.x, c.y, c.z], u = p[U] - lo[U], vv = hi[V] - p[V], d = p[D], key = u * 4096 + vv;
      const had = best.get(key);
      if (!had || d > had.d) best.set(key, { u, v: vv, d, rgb: c.rgb });
    }
    // a little light from the near side: the nearest cells a touch brighter
    const px = [];
    for (const b of best.values()) {
      const t = ext[D] ? (b.d - lo[D]) / ext[D] : 1, k = 0.82 + 0.28 * t;
      px.push({ u: b.u, v: b.v, rgb: b.rgb.map((x) => Math.max(0, Math.min(255, Math.round(x * k)))) });
    }
    return { w, h, px };
  }

  // ---- the DOM (browser only) ----
  const said = new WeakMap();
  const once = (el, k, v) => { let m = said.get(el); if (!m) said.set(el, (m = {})); if (m[k] === v) return false; m[k] = v; return true; };
  const text = (el, v) => { v = v === null || v === undefined ? "" : String(v); if (once(el, "t", v)) el.textContent = v; };
  const css = (el, v) => { if (once(el, "c", v)) el.style.cssText = v; };
  // (shown again with the display its style gave it: flex stays flex)
  const show = (el, on) => {
    const m = said.get(el) || {}; said.set(el, m);
    if (m.shown === on) return;
    if (m.display === undefined) m.display = el.style.display === "none" ? "" : el.style.display;
    m.shown = on;
    el.style.display = on ? m.display : "none";
  };
  function el(tag, style, parent) {
    const e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (parent) parent.appendChild(e);
    return e;
  }

  function mount() {
    const root = el("div", `position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:15;pointer-events:none;display:flex;gap:6px;align-items:stretch;font:11px/1.25 ${FONT};color:${TEXT};white-space:nowrap;`);
    document.body.appendChild(root);
    const run = el("div", `${PANEL}padding:6px 10px;display:flex;flex-direction:column;justify-content:flex-end;gap:4px;min-width:150px;`, root);
    const head = el("div", "display:flex;gap:8px;align-items:baseline;", run);
    const title = el("span", `font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${GOLD};`, head);
    const state = el("span", `color:${DIM};`, head);
    const goal = el("div", `color:${TEXT};`, run);
    const points = el("div", `color:${GOLD};`, run);
    const figs = el("div", "display:flex;gap:9px;", run);
    const hands = el("div", "display:flex;gap:6px;", root);
    const body = el("div", "display:flex;gap:6px;", root);
    const belt = el("div", `${PANEL}padding:6px 8px;display:flex;gap:10px;align-items:flex-end;`, root);
    return { root, run, title, state, goal, points, figs, figCells: [], hands, handCards: [], body, bodyCards: [], belt, beltCells: [], pics: new Map() };
  }

  // A card's little canvas: `key`'s picture (pictureOf(item, weapon) →
  // cells), scaled to fit w × h css pixels, whole pixels a voxel.
  function paint(s, canvas, key, cells, w, h, most = MOST_PX) {
    const tag = `${key}:${w}x${h}`;
    if (!once(canvas, "pic", tag)) return;
    const p = picture(cells || []), dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const g = canvas.getContext("2d");
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!p.px.length) return;
    const sz = Math.max(1, Math.min(Math.round(most * dpr), Math.floor(Math.min((canvas.width - 4) / p.w, (canvas.height - 4) / p.h))));
    const ox = Math.round((canvas.width - p.w * sz) / 2), oy = Math.round((canvas.height - p.h * sz) / 2);
    // a dark outline first (each cell a pixel bigger), then the cells
    g.fillStyle = "rgba(0,0,0,0.65)";
    for (const q of p.px) g.fillRect(ox + q.u * sz - 1, oy + (p.h - 1 - q.v) * sz - 1, sz + 2, sz + 2);
    for (const q of p.px) {
      g.fillStyle = `rgb(${q.rgb[0]},${q.rgb[1]},${q.rgb[2]})`;
      g.fillRect(ox + q.u * sz, oy + (p.h - 1 - q.v) * sz, sz, sz);
    }
  }

  function handCard(parent) {
    const c = el("div", `${PANEL}padding:5px 9px 6px;display:flex;flex-direction:column;gap:3px;min-width:150px;position:relative;`, parent);
    const top = el("div", "display:flex;justify-content:space-between;gap:8px;", c);
    const name = el("span", "font-size:12px;", top);
    const hand = el("span", `color:${FAINT};text-transform:uppercase;letter-spacing:0.06em;font-size:10px;`, top);
    const mid = el("div", "display:flex;align-items:flex-end;gap:10px;justify-content:space-between;", c);
    const pic = el("canvas", "display:block;image-rendering:pixelated;position:static;", mid);
    const ammo = el("div", "display:flex;flex-direction:column;align-items:flex-end;gap:2px;", mid);
    const nums = el("div", "display:flex;align-items:baseline;gap:1px;", ammo);
    const count = el("span", "font-size:26px;line-height:1;font-weight:600;", nums);
    const of = el("span", `font-size:12px;color:${DIM};`, nums);
    const pips = el("div", "display:flex;gap:2px;", ammo);
    const note = el("div", `color:${DIM};font-size:10px;`, ammo);
    const bar = el("div", `position:absolute;left:0;bottom:0;height:2px;background:${GOLD};`, c);
    return { c, name, hand, pic, ammo, count, of, pips, pipEls: [], note, bar };
  }
  function pipsDraw(holder, list, pips, h) {
    while (list.length < pips.length) {
      const p = el("div", `width:5px;height:${h}px;border:1px solid ${DIM};position:relative;box-sizing:border-box;`, holder);
      list.push({ p, fill: el("div", `position:absolute;left:0;right:0;bottom:0;background:${TEXT};`, p) });
    }
    list.forEach((x, i) => {
      show(x.p, i < pips.length);
      if (i < pips.length) css(x.fill, `position:absolute;left:0;right:0;bottom:0;height:${Math.round(pips[i] * 100)}%;background:${pips[i] > 0 ? TEXT : "transparent"};`);
    });
  }

  function draw(s, m, pictureOf) {
    // the run and the figures
    show(s.title.parentNode, !!m.run);
    if (m.run) { text(s.title, m.run.title); text(s.state, m.run.state); }
    show(s.goal, !!(m.run && m.run.goal)); text(s.goal, m.run && m.run.goal);
    show(s.points, !!(m.run && m.run.points)); text(s.points, m.run && m.run.points);
    const figs = m.figures || [];
    while (s.figCells.length < figs.length) {
      const cell = el("div", "display:flex;flex-direction:column;", s.figs);
      s.figCells.push({ cell, v: el("span", "font-size:12px;", cell), k: el("span", `font-size:9px;color:${FAINT};text-transform:uppercase;letter-spacing:0.05em;`, cell) });
    }
    s.figCells.forEach((x, i) => { show(x.cell, i < figs.length); if (i < figs.length) { text(x.v, figs[i][1]); text(x.k, figs[i][0]); } });
    show(s.run, !!(m.run || figs.length));
    // the hands
    while (s.handCards.length < m.hands.length) s.handCards.push(handCard(s.hands));
    s.handCards.forEach((c, i) => {
      const h = m.hands[i];
      show(c.c, !!h);
      if (!h) return;
      css(c.c, `${PANEL}padding:5px 9px 6px;display:flex;flex-direction:column;gap:3px;min-width:150px;position:relative;${h.item !== null ? `border-color:${GOLD};box-shadow:0 0 0 1px rgba(232,196,106,0.25) inset;` : ""}`);
      text(c.name, h.name); text(c.hand, h.hand);
      paint(s, c.pic, `${h.item}:${h.weapon}`, h.weapon ? pictureOf(h.item, h.weapon) : null, 150, 44, 4);
      show(c.ammo, h.count !== null);
      text(c.count, h.count); text(c.of, h.of);
      css(c.count, `font-size:26px;line-height:1;font-weight:600;color:${h.empty ? "#ff8a70" : TEXT};`);
      pipsDraw(c.pips, c.pipEls, h.pips || [], 12);
      text(c.note, h.note);
      css(c.bar, `position:absolute;left:0;bottom:0;height:2px;background:${GOLD};width:${h.reload === null ? 0 : Math.round(h.reload * 100)}%;`);
    });
    // on the body
    while (s.bodyCards.length < m.body.length) {
      const c = el("div", `${PANEL}padding:5px 8px 6px;display:flex;flex-direction:column;gap:3px;opacity:0.85;`, s.body);
      const top = el("div", "display:flex;justify-content:space-between;gap:8px;", c);
      s.bodyCards.push({ c, name: el("span", `color:${DIM};`, top), place: el("span", `color:${FAINT};text-transform:uppercase;letter-spacing:0.06em;font-size:10px;`, top), pic: el("canvas", "display:block;image-rendering:pixelated;position:static;", c) });
    }
    s.bodyCards.forEach((c, i) => {
      const b = m.body[i];
      show(c.c, !!b);
      if (!b) return;
      text(c.name, b.name); text(c.place, b.place);
      paint(s, c.pic, `${b.item}:${b.weapon}`, pictureOf(b.item, b.weapon), 96, 30);
    });
    // the belt
    show(s.belt, m.belt.length > 0);
    while (s.beltCells.length < m.belt.length) {
      const c = el("div", "display:flex;flex-direction:column;align-items:center;gap:2px;", s.belt);
      const row = el("div", "display:flex;align-items:flex-end;gap:4px;", c);
      const pic = el("canvas", "display:block;image-rendering:pixelated;position:static;", row);
      const pips = el("div", "display:flex;gap:2px;align-items:flex-end;", row);
      const n = el("span", "font-size:13px;font-weight:600;", row);
      s.beltCells.push({ c, pic, pips, pipEls: [], n, name: el("span", `font-size:9px;color:${FAINT};text-transform:uppercase;letter-spacing:0.05em;`, c) });
    }
    s.beltCells.forEach((c, i) => {
      const b = m.belt[i];
      show(c.c, !!b);
      if (!b) return;
      paint(s, c.pic, `${b.item}:${b.weapon}`, pictureOf(b.item, b.weapon), 24, 26, 5);
      pipsDraw(c.pips, c.pipEls, b.pips || [], 16);
      show(c.n, !b.pips);
      text(c.n, b.pips ? "" : `${b.unit ? "" : "×"}${b.n}`);
      text(c.name, b.name);
    });
  }

  // The bar's height (css px) as drawn, for what sits above it; 0 hidden.
  const height = (s) => (s && s.root.style.display !== "none" ? Math.ceil(s.root.getBoundingClientRect().height) + 10 : 0);
  const setShown = (s, on) => show(s.root, on);

  return { model, picture, nameOf, mount, draw, height, setShown };
})();
