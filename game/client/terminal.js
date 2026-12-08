// The ladder, slice 3: the terminal in your half of the ring
// (docs/superpowers/specs/2026-12-08-ladder-design.md, section 7). E at it
// opens this panel: your banked points (each win banks 3), and muscle,
// endurance and speed, each with − and + for the points to put there. A
// point is 4 % of the slight body's figure, on your base, outside what
// use grows; Done sends them (`spend <m> <e> <s>`), and the body re-forms
// at once. Nothing is spent until Done; Escape or Cancel closes it.
//
//   Terminal.create() → state { open, bank, steps [m, e, s], sel }
//   Terminal.key(s, code) → { done: [m, e, s] } | { close: true } | null:
//     ↑/↓ or W/S pick a row, ←/→ or A/D take or put a point, 1–3 put one
//     on that row, Enter spends, Escape cancels
//   Terminal.mount(s, { onDone, onClose }) / Terminal.setOpen(s, open) /
//     Terminal.draw(s, figures) (browser only)
window.Terminal = (() => {
  const ROWS = [["muscle", "muscle"], ["endurance", "endurance"], ["speed", "speed"]];
  const create = () => ({ open: false, bank: 0, steps: [0, 0, 0], sel: 0, dom: null, figures: null });
  const left = (s) => s.bank - s.steps.reduce((a, b) => a + b, 0);

  function key(s, code) {
    if (code === "Escape") return { close: true };
    if (code === "ArrowUp" || code === "KeyW") { s.sel = (s.sel + 2) % 3; return null; }
    if (code === "ArrowDown" || code === "KeyS") { s.sel = (s.sel + 1) % 3; return null; }
    if (code === "ArrowLeft" || code === "KeyA") { if (s.steps[s.sel] > 0) s.steps[s.sel] -= 1; return null; }
    if (code === "ArrowRight" || code === "KeyD") { if (left(s) > 0) s.steps[s.sel] += 1; return null; }
    const d = /^Digit([1-3])$/.exec(code);
    if (d) { s.sel = Number(d[1]) - 1; if (left(s) > 0) s.steps[s.sel] += 1; return null; }
    if (code === "Enter" || code === "NumpadEnter") return s.steps.some((v) => v > 0) ? { done: s.steps.slice() } : { close: true };
    return null;
  }

  // (the sound pass, slice 6) the interface layer's sound `n` (Sound.ui),
  // when the page has the sound code; nothing in a test
  const uiSound = (n) => { try { if (typeof window !== "undefined" && window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* (never stops the page) */ } };
  function mount(s, { onDone, onClose }) {
    if (typeof document === "undefined") return;
    const root = document.createElement("div");
    root.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:30;display:none;min-width:340px;" +
      "font:14px/1.4 ui-monospace,Menlo,monospace;color:#e8e8e8;background:rgba(18,20,24,0.94);border:1px solid #6a6050;border-radius:6px;padding:14px 18px";
    document.body.appendChild(root);
    s.dom = { root, onDone, onClose };
    const act = (r) => {
      if (!r) return draw(s);
      if (r.close) { uiSound("close"); onClose(); } else if (r.done) { uiSound("confirm"); onDone(r.done); }
    };
    s.dom.act = act;
    window.addEventListener("keydown", (e) => {
      if (!s.open) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // (slice 6: a step taken or a row picked clicks; a point that cannot
      // be placed or taken back is refused)
      const was = `${s.sel}:${s.steps.join(",")}`, r = key(s, e.code);
      if (!r && !e.repeat) uiSound(was !== `${s.sel}:${s.steps.join(",")}` ? "click" : "refuse");
      act(r);
    }, true);
  }

  function setOpen(s, open) {
    s.open = open;
    if (open) s.steps = [0, 0, 0];
    if (s.dom) s.dom.root.style.display = open ? "block" : "none";
    if (open) draw(s);
  }

  function draw(s, figures) {
    if (figures) s.figures = figures;
    if (!s.dom || !s.open) return;
    const f = s.figures || {}, d = s.dom;
    d.root.textContent = "";
    const line = (text, css = "") => { const el = document.createElement("div"); el.style.cssText = css; el.textContent = text; d.root.appendChild(el); return el; };
    line("The terminal", "font-weight:600;font-size:16px;margin-bottom:6px");
    line(`points banked: ${s.bank}   left to place: ${left(s)}`, "margin-bottom:8px;color:#d8c890");
    ROWS.forEach(([name, label], i) => {
      const row = document.createElement("div");
      row.style.cssText = `display:flex;align-items:center;gap:8px;margin:3px 0;padding:2px 4px;border-radius:3px;${i === s.sel ? "background:rgba(216,200,144,0.15)" : ""}`;
      const btn = (t, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.style.cssText = "width:26px;background:#2c2e34;color:#e8e8e8;border:1px solid #555;border-radius:3px;font:inherit;cursor:pointer"; b.addEventListener("click", () => { const was = s.steps.join(","); s.sel = i; fn(); uiSound(was !== s.steps.join(",") ? "click" : "refuse"); draw(s); }); return b; };
      const label_ = document.createElement("span"); label_.style.cssText = "flex:1"; label_.textContent = `${i + 1}  ${label} ${f[name] !== undefined ? f[name] : ""}`;
      const n = document.createElement("span"); n.style.cssText = "width:36px;text-align:center"; n.textContent = s.steps[i] ? `+${s.steps[i]}` : "0";
      row.append(label_, btn("−", () => { if (s.steps[i] > 0) s.steps[i] -= 1; }), n, btn("+", () => { if (left(s) > 0) s.steps[i] += 1; }));
      d.root.appendChild(row);
    });
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:10px";
    const big = (t, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.style.cssText = "padding:3px 12px;background:#3a3426;color:#e8e8e8;border:1px solid #6a6050;border-radius:3px;font:inherit;cursor:pointer"; b.addEventListener("click", fn); return b; };
    bar.append(big("Cancel", () => d.act({ close: true })), big("Done", () => d.act(key(s, "Enter"))));
    d.root.appendChild(bar);
    line("↑↓ pick · ←→ or 1–3 place a point · Enter spend · Esc cancel · each point: 4 % of a slight body's figure", "margin-top:8px;font-size:11px;color:#9a9a9a");
  }

  return { create, key, mount, setOpen, draw, left };
})();
