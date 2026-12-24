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
  const NAMES = { broadsword: "sword", "morning-star": "morning star", "oil-pot": "oil pot", roll: "bandage", "pistol-mag": "pistol mag", "rifle-mag": "rifle mag", "carbine-mag": "carbine mag", "ammo-box": "ammo box", frag: "grenade" };
  const nameOf = (id) => (!id ? "" : Object.hasOwn(NAMES, id) ? NAMES[id] : String(id).replace(/-/g, " "));
  const MOST_PX = 3; // css px a voxel at most: a pistol stays small beside a rifle
  const PLACES = { sheath: "sheath", back: "back", hip: "hip", strap: "strap" };

  // What the bar shows, from `v`:
  //   run: { rung, state (0 fighting, 1 it yields, 2 won, 3 won sparing it),
  //     points } or null (off the ring and the range)
  //   figures: { frame, muscle, fat, endurance, speed, weight (g) } or null
  //   holds: [left, right] each { item, weapon } or null
  //   guns: [{ item, cap, per (pellets a shell), loaded, mags: [{ n, cap }],
  //     loose, reload (0..1 or null) }] for the guns in hand
  //   arrows: arrows to hand (a bow held), or null
  //   stowed, back: { item, weapon } or null; hung: [{ spot, item, weapon }]
  //   belt: [{ slot, item }] (rolls); pouches: [{ slot, item, weapon }]
  //   magRounds(item) → rounds in a magazine; magCap(weapon) → its size
  //   quiver: arrows in the quiver worn (or null); pack: things in the
  //     pack worn (or null)
  //   slots: Map key → 1..9 (Slots.assign's: the quick-switch numbers);
  //     grenade: "ready" | "pin out" (one readied in the hand) or null
  function model(v) {
    const out = { run: null, figures: null, hands: [], body: [], belt: [] };
    const num = (key) => (v.slots && v.slots.get(key)) || null;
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
      const card = { hand: h.hand, item: h.item, weapon: h.weapon, name: nameOf(h.weapon), count: null, of: null, pips: [], note: null, reload: null, n: num(`item:${h.item}`) };
      const g = (v.guns || []).find((x) => x.item === h.item);
      if (g) {
        const per = Math.max(1, g.per || 1), sh = (k) => Math.ceil(k / per);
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
    const put = (place, x) => { if (x && x.weapon) out.body.push({ place: PLACES[place], item: x.item, weapon: x.weapon, name: nameOf(x.weapon), n: num(`item:${x.item}`) }); };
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
    for (const [w, list] of small) {
      const ready = w === "frag" ? v.grenade || null : null;
      out.belt.push({ item: list[0].item, weapon: w, name: nameOf(w), n: list.length, slot: num(w === "frag" ? "frag" : `pouch:${w}`), held: !!ready, note: ready });
    }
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
  // Blocks' way (the owner, 2026-12-16): no panels, white words and white
  // silhouettes straight on the world, each line a row of ROW px over a
  // faint rule, the two corners on one grid so their rows line up. The
  // lower right lists what you carry (a gold mark and rule on what is in
  // hand; the rule fills while you reload); the lower left is you: your
  // body in white with its hurts, what you felt last, your figures, and
  // the rung on the ring and the range.
  const ROW = 22, EDGE = 22, PIC_W = 84, BODY_W = 64;
  const RULE = "rgba(255,255,255,0.28)", SHADOW = "0 1px 2px rgba(0,0,0,0.85),0 0 6px rgba(0,0,0,0.45)";
  const said = new WeakMap();
  const once = (el, k, v) => { let m = said.get(el); if (!m) said.set(el, (m = {})); if (m[k] === v) return false; m[k] = v; return true; };
  const text = (el, v) => { v = v === null || v === undefined ? "" : String(v); if (once(el, "t", v)) el.textContent = v; };
  const css = (el, v) => { if (once(el, "c", v)) el.style.cssText = v; };
  // (shown again with the display its style gave it: grid stays grid)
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
  const BASE = `position:fixed;bottom:${EDGE}px;z-index:15;pointer-events:none;font:11px/1 ${FONT};color:${TEXT};text-shadow:${SHADOW};white-space:nowrap;`;
  // the right's columns: mark, place, name, count, of, picture
  const RIGHT_COLS = `18px 56px 1fr 34px 38px ${PIC_W}px`; // (the mark: the quick-switch number)
  // the left's: body, then three label/value pairs
  const LEFT_COLS = `${BODY_W + 12}px repeat(3, 56px 44px)`;

  function mount() {
    const right = el("div", `${BASE}right:${EDGE}px;width:388px;display:grid;grid-template-columns:${RIGHT_COLS};grid-auto-rows:${ROW}px;align-items:center;`);
    const left = el("div", `${BASE}left:${EDGE}px;display:grid;grid-template-columns:${LEFT_COLS};grid-auto-rows:${ROW}px;align-items:center;align-content:end;`);
    document.body.appendChild(right); document.body.appendChild(left);
    const body = el("canvas", "position:absolute;left:0;bottom:2px;display:block;image-rendering:pixelated;", left);
    return { right, left, body, rows: [], leftRows: [], pics: new Map() };
  }

  // A little canvas: `cells` seen side on (Bar.picture) in white, scaled to
  // fit w × h css px, whole pixels a voxel, `most` px a voxel at most.
  function paint(canvas, key, cells, w, h, most = MOST_PX) {
    const tag = `${key}:${w}x${h}`;
    if (!once(canvas, "pic", tag)) return;
    const p = picture(cells || []), dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const g = canvas.getContext("2d");
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!p.px.length) return;
    const sz = Math.max(1, Math.min(Math.round(most * dpr), Math.floor(Math.min(canvas.width / p.w, canvas.height / p.h))));
    const ox = canvas.width - p.w * sz, oy = Math.round((canvas.height - p.h * sz) / 2);
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (const q of p.px) g.fillRect(ox + q.u * sz, oy + (p.h - 1 - q.v) * sz + Math.max(1, sz >> 1), sz, sz);
    // white, the darker voxels (a grip, a haft) a little grey: the shape reads
    for (const q of p.px) {
      const lum = (0.3 * q.rgb[0] + 0.59 * q.rgb[1] + 0.11 * q.rgb[2]) / 255, w8 = Math.round(205 + 50 * Math.min(1, lum * 1.6));
      g.fillStyle = `rgb(${w8},${w8},${w8})`;
      g.fillRect(ox + q.u * sz, oy + (p.h - 1 - q.v) * sz, sz, sz);
    }
  }

  // The rows the right corner lists, top to bottom, from the model.
  function rightRows(m) {
    const rows = [];
    const place = { right: "R", left: "L", "both hands": "2H", hands: "" };
    for (const h of m.hands) rows.push({ held: h.item !== null, num: h.n, key: place[h.hand] ?? h.hand, name: h.name, count: h.count, of: h.of, note: h.note === "reloading" || (h.note && !h.pips.length && !/^\d+ mags?/.test(h.note)) ? h.note : null, pips: null, empty: h.empty, reload: h.reload, item: h.item, weapon: h.weapon });
    for (const b of m.body) rows.push({ num: b.n, key: b.place, name: b.name, item: b.item, weapon: b.weapon, dim: true });
    for (const b of m.belt) {
      const key = b.weapon === "roll" ? "belt" : /-mag$/.test(b.weapon) ? "rig" : b.weapon === "quiver" || b.weapon === "pack" ? "worn" : "pouch";
      rows.push({ num: b.slot || null, held: !!b.held, note: b.note || null, key, name: b.name, count: b.pips ? null : `${b.unit ? "" : "×"}${b.n}`, pips: b.pips, item: b.item, weapon: b.weapon, dim: !b.held });
    }
    return rows;
  }

  function rowCells(parent) {
    const cell = (style) => el("div", `border-bottom:1px solid ${RULE};height:${ROW}px;box-sizing:border-box;display:flex;align-items:center;${style}`, parent);
    const r = { mark: cell(""), key: cell(`color:${DIM};text-transform:uppercase;letter-spacing:0.06em;font-size:10px;`), name: cell(""), count: cell("justify-content:flex-end;font-size:13px;font-weight:600;"), of: cell(`color:${DIM};padding-left:3px;`), pic: cell("justify-content:flex-end;position:relative;") };
    r.canvas = el("canvas", "display:block;image-rendering:pixelated;position:static;", r.pic);
    r.pips = el("div", "display:flex;gap:2px;align-items:flex-end;", r.of);
    r.ofText = el("span", "", r.of);
    r.pipEls = [];
    r.fill = el("div", `position:absolute;left:${-(4 + 40 + 30 + 30 + 4 * 6)}px;bottom:-1px;height:1px;background:${GOLD};width:0;`, r.pic);
    r.all = [r.mark, r.key, r.name, r.count, r.of, r.pic];
    return r;
  }
  function pipsDraw(holder, list, pips, h) {
    while (list.length < pips.length) {
      const p = el("div", `width:4px;height:${h}px;border:1px solid ${DIM};position:relative;box-sizing:border-box;`, holder);
      list.push({ p, fill: el("div", "", p) });
    }
    list.forEach((x, i) => {
      show(x.p, i < pips.length);
      if (i < pips.length) css(x.fill, `position:absolute;left:0;right:0;bottom:0;height:${Math.round(pips[i] * 100)}%;background:${TEXT};`);
    });
  }

  // The body in white (Doll.project's cells, front on), where it hurts
  // warm, what won't work grey, wounds red dots: `body` { cells, lo, hi,
  // hurt (Map part → 0..1), dead (bit set: parts that won't work, or
  // null), marks ([{ x, y, bleeds }]) } or null.
  function bodyDraw(canvas, body, w, h) {
    const key = body ? body.key : "none";
    if (!once(canvas, "body", key)) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const g = canvas.getContext("2d");
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!body || !body.cells.length) return;
    const tall = body.hi[1] - body.lo[1] + 1, wide = body.hi[0] - body.lo[0] + 1;
    const sz = Math.max(1, Math.floor(Math.min(canvas.width / wide, canvas.height / tall)));
    const ox = Math.round((canvas.width - wide * sz) / 2), oy = canvas.height - tall * sz;
    const X = (x) => ox + (x - body.lo[0]) * sz, Y = (y) => oy + (body.hi[1] - y) * sz;
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (const q of body.cells) g.fillRect(X(q.x) + 1, Y(q.y) + 1, sz, sz);
    for (const q of body.cells) {
      const w8 = body.dead !== null && !((body.dead >> q.part) & 1) ? 110 : 238, warm = body.hurt.get(q.part) || 0;
      g.fillStyle = warm > 0 ? `rgb(${Math.round(w8 + (255 - w8) * warm)},${Math.round(w8 - 120 * warm)},${Math.round(w8 - 150 * warm)})` : `rgb(${w8},${w8},${w8})`;
      g.fillRect(X(q.x), Y(q.y), sz, sz);
    }
    for (const mk of body.marks) {
      g.fillStyle = mk.bleeds ? "#e0261f" : "#8a3a30";
      g.fillRect(X(mk.x) - sz, Y(mk.y) - sz, 3 * sz, 3 * sz);
    }
  }

  function draw(s, m, pictureOf, extra = {}) {
    // ---- the lower right: what you carry ----
    const rows = rightRows(m);
    while (s.rows.length < rows.length) s.rows.push(rowCells(s.right));
    s.rows.forEach((r, i) => {
      const x = rows[i];
      for (const c of r.all) show(c, !!x);
      if (!x) return;
      const lit = x.held ? GOLD : RULE, tone = x.dim ? DIM : TEXT;
      css(r.mark, `border-bottom:1px solid ${lit};height:${ROW}px;box-sizing:border-box;display:flex;align-items:center;`);
      text(r.mark, x.num ? String(x.num) : ""); r.mark.style.background = "";
      r.mark.style.color = x.held ? GOLD : DIM; r.mark.style.fontSize = "12px"; r.mark.style.fontWeight = "600";
      css(r.name, `border-bottom:1px solid ${lit};height:${ROW}px;box-sizing:border-box;display:flex;align-items:center;color:${tone};`);
      for (const c of [r.key, r.count, r.of, r.pic]) c.style.borderBottomColor = lit;
      if (x.held && !x.num) r.mark.style.cssText += `background:linear-gradient(${GOLD},${GOLD}) center/2px 12px no-repeat;`;
      text(r.key, x.key); text(r.name, x.note ? `${x.name} · ${x.note}` : x.name);
      text(r.count, x.count);
      r.count.style.color = x.empty ? "#ff8a70" : tone;
      text(r.ofText, x.pips && x.pips.length ? "" : x.of);
      pipsDraw(r.pips, r.pipEls, x.pips || [], 11);
      paint(r.canvas, `${x.item}:${x.weapon}`, x.weapon ? pictureOf(x.item, x.weapon) : null, PIC_W, ROW - 4, x.held ? 3 : /roll|mag|quiver|pack/.test(x.weapon) ? 4 : 2);
      css(r.fill, `position:absolute;right:0;bottom:-1px;height:1px;background:${GOLD};width:${x.reload === null || x.reload === undefined ? 0 : Math.round(x.reload * 300)}px;`);
    });
    // ---- the lower left: you ----
    const lines = [];
    if (m.run) lines.push({ k: "rung", v: m.run.title.replace(/^rung /, ""), rest: [m.run.state, m.run.points ? `${m.run.points.replace(/ to spend at the terminal/, "")} to spend` : null].filter(Boolean).join(" · "), gold: true });
    for (const f of (extra.felt || []).slice(-3)) lines.push({ k: lines.some((l) => l.felt) ? "" : "felt", rest: f.text, felt: true, alpha: f.alpha });
    const figs = m.figures || [];
    for (let i = 0; i < figs.length; i += 3) lines.push({ pairs: figs.slice(i, i + 3) });
    while (s.leftRows.length < lines.length) {
      const cells = [];
      for (let c = 0; c < 6; c++) cells.push(el("div", `border-bottom:1px solid ${RULE};height:${ROW}px;box-sizing:border-box;display:flex;align-items:center;`, s.left));
      s.leftRows.push({ cells, wide: el("div", `grid-column:2 / -1;border-bottom:1px solid ${RULE};height:${ROW}px;box-sizing:border-box;display:flex;align-items:center;overflow:hidden;`, s.left) });
    }
    const n = lines.length;
    s.leftRows.forEach((r, i) => {
      const l = lines[i];
      const row = i + 1;
      if (!l) { for (const c of r.cells) show(c, false); show(r.wide, false); return; }
      if (l.pairs) {
        show(r.wide, false);
        r.cells.forEach((c, k) => {
          show(c, true);
          const pair = l.pairs[k >> 1], isKey = (k & 1) === 0;
          c.style.gridRow = String(row); c.style.gridColumn = String(2 + k);
          c.style.color = isKey ? DIM : TEXT; c.style.fontSize = isKey ? "10px" : "12px"; c.style.textTransform = isKey ? "uppercase" : "none"; c.style.letterSpacing = isKey ? "0.06em" : "0"; c.style.justifyContent = isKey ? "flex-start" : "flex-end"; c.style.paddingRight = isKey ? "0" : "12px"; c.style.paddingLeft = isKey ? "0" : "0";
          text(c, pair ? pair[isKey ? 0 : 1] : "");
        });
        return;
      }
      // a label, then a line across the rest
      r.cells.forEach((c, k) => show(c, k === 0));
      const c = r.cells[0];
      c.style.gridRow = String(row); c.style.gridColumn = "2"; c.style.color = l.gold ? GOLD : DIM; c.style.fontSize = "10px"; c.style.textTransform = "uppercase"; c.style.letterSpacing = "0.06em"; c.style.justifyContent = "flex-start";
      text(c, l.k);
      show(r.wide, true);
      r.wide.style.gridRow = String(row); r.wide.style.gridColumn = "3 / -1";
      r.wide.style.color = l.gold ? TEXT : TEXT; r.wide.style.opacity = l.alpha === undefined ? "1" : String(Math.max(0.25, l.alpha));
      r.wide.style.fontSize = l.v ? "11px" : "11px";
      text(r.wide, l.v ? `${l.v}   ${l.rest}` : l.rest);
    });
    // the body beside them, four rows tall, standing on the lowest rule.
    // The rows pack to the bottom (align-content:end), so the last row
    // sits on the same line as the right corner's last row; new felt rows
    // push the rung up and the corner grows upward.
    bodyDraw(s.body, extra.body || null, BODY_W, 4 * ROW - 4);
    s.left.style.minHeight = `${4 * ROW}px`;
  }

  // The lower edge's rows' height (css px) as drawn, for what sits above
  // them in the middle (the swap hint); 0 hidden.
  const height = (s) => (s && s.right.style.display !== "none" ? Math.max(s.right.getBoundingClientRect().height, s.left.getBoundingClientRect().height) + EDGE : 0);
  const setShown = (s, on) => { show(s.right, on); show(s.left, on); };

  return { model, picture, nameOf, mount, draw, height, setShown, ROW };
})();
