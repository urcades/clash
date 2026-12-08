// Stats and builds, slice 2: choosing a body. At the start of a fresh
// arena (the server says `life 0`) and after `R` (a fresh start: today's
// way on from a death, "YOU DIED — press R"), the six named bodies stand
// in a row, each drawn from its own sculpted voxels as the server makes
// them (front view, shaded as the game shades it: Voxels.exposed with its
// look), with its name, its five figures and its weight as numbers. The
// player picks one; nothing else happens until it does (main.js locks the
// player and holds the clone).
//
//   Chooser.create() → state { open, bodies: [{ index, name, figures,
//     voxels }], sel, asked }
//   Chooser.lineup(s, bodies): the `lineup` frame's names and figures
//   Chooser.body(s, index, voxels): one named body's voxels (kind 4)
//   Chooser.ready(s) → whether every body has its voxels
//   Chooser.key(s, code) → { pick: index } for a choice, else null (the
//     selection moves): ←/→ or A/D move, 1..6 pick that body, Enter or
//     Space pick the selected one
//   Chooser.project(voxels, origins, look) → the body's front view:
//     { cells: [{ x, y, z, rgb }] (body-space cells, nearest last), lo, hi }
//   Chooser.text(body) → its label lines: name; figures; weight
//   Chooser.mount(s, { origins, onPick, onSuit }) / Chooser.draw(s) /
//     Chooser.setOpen(s, open): the DOM overlay (browser only)
//
// Creatures, slice 1a: two rows of six, the men and the women (a lineup
// body's `form`, 1 a woman; none a man). One row shows at a time; ↑/↓ or
// W/S move between them (`row`, kept while the page lives, so the row
// shown first is the one last chosen); ←/→, A/D and 1–6 move and pick
// within the row; Chooser.key's { pick } is the body's lineup index.
//
// Items as matter, slice 3a-1: after a body is picked, the suit (`step`
// "suit"): none, padded cloth, mail, light plate, heavy plate (SUITS), the
// last one picked selected to start (`suit`, kept while the page lives);
// ←/→ or A D move, 1..5 pick that suit, Enter or Space the selected one,
// Escape or Backspace back to the bodies; Chooser.key then answers
// { suit: index }.
window.Chooser = (() => {
  const SUITS = ["none", "padded cloth", "mail", "light plate", "heavy plate"];
  const create = () => ({ open: false, bodies: [], sel: 0, row: 0, asked: false, dom: null, drawn: false, step: "body", suit: 0 });
  const ROWS = ["men", "women"];
  // (creatures 1a) a body's row: its form; the rows that have bodies; the
  // bodies of the row shown, in lineup order
  const formOf = (b) => (b && b.form === 1 ? 1 : 0);
  const rows = (s) => [0, 1].filter((r) => s.bodies.some((b) => formOf(b) === r));
  const shown = (s) => s.bodies.filter((b) => formOf(b) === s.row);

  function lineup(s, bodies) {
    const had = new Map(s.bodies.map((b) => [b.index, b.voxels]));
    s.bodies = bodies.slice().sort((a, b) => a.index - b.index).map((b) => ({ ...b, voxels: had.get(b.index) || null }));
    s.drawn = false;
  }
  function body(s, index, voxels) {
    let b = s.bodies.find((x) => x.index === index);
    if (!b) s.bodies.push((b = { index, name: `body ${index}`, figures: null, voxels: null }));
    b.voxels = voxels;
    s.drawn = false;
  }
  const ready = (s) => s.bodies.length > 0 && s.bodies.every((b) => b.voxels && b.figures);

  function key(s, code) {
    if (s.step === "suit") {
      const m = SUITS.length;
      if (code === "ArrowLeft" || code === "KeyA") { s.suit = (s.suit + m - 1) % m; return null; }
      if (code === "ArrowRight" || code === "KeyD") { s.suit = (s.suit + 1) % m; return null; }
      const d = /^Digit([1-9])$/.exec(code);
      if (d && Number(d[1]) <= m) { s.suit = Number(d[1]) - 1; return { suit: s.suit }; }
      if (code === "Enter" || code === "Space" || code === "NumpadEnter") return { suit: s.suit };
      if (code === "Escape" || code === "Backspace") { s.step = "body"; return null; }
      return null;
    }
    // (creatures 1a: ↑/↓ or W/S to the other row, the same place along it)
    const have = rows(s);
    if (code === "ArrowUp" || code === "KeyW" || code === "ArrowDown" || code === "KeyS") {
      const at = have.indexOf(s.row), step = code === "ArrowUp" || code === "KeyW" ? have.length - 1 : 1;
      if (have.length > 1) { s.row = have[(Math.max(0, at) + step) % have.length]; s.drawn = false; }
      return null;
    }
    if (!have.includes(s.row) && have.length) s.row = have[0];
    const row = shown(s), n = row.length;
    if (!n) return null;
    if (s.sel >= n) s.sel = n - 1;
    const pick = () => ({ pick: row[s.sel].index });
    if (code === "ArrowLeft" || code === "KeyA") { s.sel = (s.sel + n - 1) % n; return null; }
    if (code === "ArrowRight" || code === "KeyD") { s.sel = (s.sel + 1) % n; return null; }
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit && Number(digit[1]) <= n) { s.sel = Number(digit[1]) - 1; return pick(); }
    if (code === "Enter" || code === "Space" || code === "NumpadEnter") return pick();
    return null;
  }
  // The lineup body of index `index` (a pick's), or null.
  const byIndex = (s, index) => s.bodies.find((b) => b.index === index) || null;
  // The line that chooses body `b`: `choose <name>`, ` female` for a woman.
  const chooseLine = (b) => `choose ${b.name}${formOf(b) === 1 ? " female" : ""}`;

  // The front view (the body faces +z, the viewer; its left, +x, on the
  // viewer's right): every exposed voxel at its body-space cell with its
  // drawn colour, lit from the front and above by its smooth normal and
  // darkened by its ambient occlusion, as the game draws it.
  function project(voxels, origins, look) {
    const V = window.Voxels, set = V.create();
    for (const v of voxels) V.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state || 0, null, v.mark || 0);
    const ex = V.exposed(set, origins, null, undefined, look);
    const L = [0.35, 0.55, 0.76], cells = [];
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < ex.count; i++) {
      if (i >= ex.count - ex.caps) break; // (joint caps hide inside the rest pose)
      const o = origins[ex.parts[i]] || [0, 0, 0];
      const x = o[0] + ex.positions[3 * i], y = o[1] + ex.positions[3 * i + 1], z = o[2] + ex.positions[3 * i + 2];
      const n = [0, 1, 2].map((c) => ex.normals[3 * i + c] / 127);
      const lit = (0.42 + 0.58 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2])) * (0.55 + 0.45 * (ex.ao[i] / 255));
      const rgb = [0, 1, 2].map((c) => Math.min(255, Math.round(ex.colors[3 * i + c] * lit)));
      cells.push({ x, y, z, rgb });
      lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x);
      lo[1] = Math.min(lo[1], y); hi[1] = Math.max(hi[1], y);
    }
    cells.sort((a, b) => a.z - b.z);
    return { cells, lo, hi };
  }

  function text(b) {
    const f = b.figures || {};
    const kg = Number.isFinite(f.weight) ? (f.weight / 1000).toFixed(1) : "?";
    return [
      b.name,
      `frame ${f.frame}  muscle ${f.muscle}  fat ${f.fat}`,
      `endurance ${f.endurance}  speed ${f.speed}`,
      `${kg} kg`,
    ];
  }

  const api = { create, lineup, body, ready, key, project, text, byIndex, chooseLine, shown, SUITS, ROWS };
  if (typeof document === "undefined") return api;

  // The overlay: a dark full-window layer, a title, one column per body
  // (a canvas and its label), clicked to pick; the selected one framed.
  // (the sound pass, slice 6) the interface layer's sound `n` (Sound.ui),
  // when the page has the sound code; nothing in a test
  const uiSound = (n) => { try { if (typeof window !== "undefined" && window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* (never stops the page) */ } };
  function mount(s, { onPick, onSuit }) {
    const root = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0;z-index:20;display:none;background:rgba(10,11,14,0.93);color:#e8eaed;" +
      "font:13px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;flex-direction:column;align-items:center;justify-content:center;";
    const title = document.createElement("div");
    title.style.cssText = "font-size:20px;font-weight:600;margin-bottom:6px;";
    title.textContent = "Choose a body";
    const hint = document.createElement("div");
    hint.style.cssText = "opacity:0.7;margin-bottom:16px;";
    hint.textContent = "← → or A D to look along the row · ↑ ↓ or W S: men or women · 1–6 or Enter to choose · or click a body";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:0;align-items:flex-end;justify-content:center;width:100vw;box-sizing:border-box;padding:0 6px;";
    root.append(title, hint, row);
    document.body.appendChild(root);
    // (slice 3a-1: the suits, under the bodies once one is picked)
    const suits = document.createElement("div");
    suits.style.cssText = "display:none;gap:8px;justify-content:center;margin-top:14px;";
    const suitButtons = SUITS.map((name, i) => {
      const b = document.createElement("div");
      b.textContent = `${i + 1}  ${name}`;
      b.style.cssText = "padding:6px 12px;border:2px solid transparent;border-radius:6px;cursor:pointer;";
      b.addEventListener("mouseenter", () => { s.suit = i; draw(s); });
      b.addEventListener("click", (e) => { e.stopPropagation(); s.suit = i; draw(s); uiSound("confirm"); if (s.onSuit) s.onSuit(i); });
      suits.appendChild(b);
      return b;
    });
    root.append(suits);
    s.dom = { root, row, cols: [], hint, title, suits, suitButtons };
    s.onPick = onPick;
    s.onSuit = onSuit;
    // keys while open are the chooser's alone
    const keys = (e) => {
      if (!s.open) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type !== "keydown" || e.repeat) return;
      const was = `${s.step}:${s.row}:${s.sel}:${s.suit}`;
      const r = key(s, e.code);
      draw(s);
      uiSound(r && (r.pick !== undefined || r.suit !== undefined) ? "confirm" : was !== `${s.step}:${s.row}:${s.sel}:${s.suit}` ? "click" : "refuse");
      if (r && r.pick !== undefined && s.onPick) s.onPick(r.pick);
      if (r && r.suit !== undefined && s.onSuit) s.onSuit(r.suit);
    };
    window.addEventListener("keydown", keys, true);
    window.addEventListener("keyup", keys, true);
    // a resized window draws the row anew at its new scale
    window.addEventListener("resize", () => { s.drawn = false; draw(s); });
  }

  function columns(s) {
    const d = s.dom;
    d.row.textContent = "";
    d.cols = shown(s).map((b, i) => {
      const col = document.createElement("div");
      col.style.cssText = "display:flex;flex-direction:column;align-items:center;cursor:pointer;padding:8px 2px;border-radius:6px;border:2px solid transparent;flex:1 1 0;min-width:0;box-sizing:border-box;overflow:hidden;";
      const canvas = document.createElement("canvas");
      const label = document.createElement("div");
      label.style.cssText = "text-align:center;white-space:pre-wrap;font-size:12px;font-variant-numeric:tabular-nums;margin-top:6px;max-width:100%;";
      col.append(canvas, label);
      col.addEventListener("mouseenter", () => { s.sel = i; draw(s); });
      col.addEventListener("click", (e) => { e.stopPropagation(); if (s.step !== "body") return; s.sel = i; draw(s); uiSound("confirm"); if (s.onPick) s.onPick(b.index); });
      d.row.appendChild(col);
      return { col, canvas, label };
    });
  }

  function draw(s) {
    const d = s.dom;
    if (!d || !s.open) return;
    const row = shown(s);
    if (d.cols.length !== row.length || d.row.dataset.form !== String(s.row)) { columns(s); d.row.dataset.form = String(s.row); s.drawn = false; }
    if (!s.drawn && ready(s) && s.origins) {
      // one scale for all, so sizes compare: the tallest fits 60% of the
      // window's height, the widest a sixth of its width (creatures 1a:
      // over both rows, so a woman and a man compare too)
      const all = s.bodies.map((b) => project(b.voxels, s.origins, window.Voxels.look(b.figures)));
      const views = row.map((b) => all[s.bodies.indexOf(b)]);
      const tall = Math.max(...all.map((v) => v.hi[1] - v.lo[1] + 1));
      const wide = Math.max(...all.map((v) => v.hi[0] - v.lo[0] + 1));
      // (the title and the labels keep about 250 px of the height)
      const px = Math.max(1, Math.floor(Math.min(Math.max(window.innerHeight * 0.35, window.innerHeight - 250) / (tall + 1), (window.innerWidth / Math.max(1, row.length) - 24) / wide)));
      const floor = Math.min(...all.map((v) => v.lo[1]));
      views.forEach((v, i) => {
        const c = d.cols[i].canvas;
        c.width = wide * px; c.height = (tall + 1) * px;
        // (the page styles every canvas to fill the window: this one keeps its own size)
        c.style.cssText = `width:${c.width}px;height:${c.height}px;flex:none;display:block;image-rendering:pixelated;`;
        const g = c.getContext("2d");
        const cx = c.width / 2 - ((v.lo[0] + v.hi[0]) / 2) * px;
        for (const q of v.cells) {
          g.fillStyle = `rgb(${q.rgb[0]},${q.rgb[1]},${q.rgb[2]})`;
          g.fillRect(Math.round(cx + q.x * px - px / 2), Math.round((floor + tall - q.y) * px), px, px);
        }
      });
      s.drawn = true;
    }
    d.cols.forEach((c, i) => {
      // (a figure and its number never part when a narrow column wraps the line)
      c.label.textContent = text(row[i]).map((l) => l.replace(/([a-z]+) (\d)/g, "$1\u00a0$2")).join("\n");
      c.col.style.borderColor = i === s.sel ? "#e8c46a" : "transparent";
      c.col.style.background = i === s.sel ? "rgba(232,196,106,0.08)" : "transparent";
    });
    d.hint.textContent = s.step === "suit"
      ? "← → or A D to look along the suits · 1–5 or Enter to choose · or click a suit · Esc: back to the bodies"
      : ready(s)
        ? `← → or A D to look along the row · ${rows(s).length > 1 ? "↑ ↓ or W S: men or women · " : ""}1–6 or Enter to choose · or click a body`
        : "bringing the bodies…";
    d.title.textContent = s.step === "suit" ? "Choose a suit" : rows(s).length > 1 ? `Choose a body: the ${ROWS[s.row]}` : "Choose a body";
    d.suits.style.display = s.step === "suit" ? "flex" : "none";
    d.suitButtons.forEach((b, i) => {
      b.style.borderColor = i === s.suit ? "#e8c46a" : "#3a3d44";
      b.style.background = i === s.suit ? "rgba(232,196,106,0.12)" : "transparent";
    });
  }

  function setOpen(s, open, origins) {
    s.open = !!open;
    if (s.open) s.step = "body";
    if (origins) s.origins = origins;
    if (!s.dom) return;
    s.dom.root.style.display = s.open ? "flex" : "none";
    if (s.open) {
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      draw(s);
    }
  }

  return { ...api, mount, draw, setOpen };
})();
