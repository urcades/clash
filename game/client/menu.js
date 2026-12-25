// The Esc menu: the game's meta actions, off the play keys. Escape (or
// the pointer lock lost to the browser's Escape) brings it up over the
// game, which runs on beneath it; Escape again, Resume or a click on
// Resume puts it away. Its rows are what the page gives (`items`): today
// "Start again" (the reset R once was: the arena, the ladder's run, the
// range, sent as `reset`) and Resume. ↑/↓ pick a row, Enter takes it.
//
//   Menu.create() → state { open, sel, items }
//   Menu.key(s, code) → { pick: id } | { close: true } | null
//   Menu.mount(s, { onPick, onClose }) / Menu.setOpen(s, open, items, note)
//     (browser only) / Menu.redraw(s): a row's words changed
window.Menu = (() => {
  const create = () => ({ open: false, sel: 0, items: [], note: "", dom: null });

  // One key while it is up: ↑/↓ or W/S move the pick, Enter or Space
  // takes it, Escape closes.
  function key(s, code) {
    const n = s.items.length;
    if (code === "Escape") return { close: true };
    if (!n) return null;
    if (code === "ArrowUp" || code === "KeyW") { s.sel = (s.sel + n - 1) % n; return null; }
    if (code === "ArrowDown" || code === "KeyS") { s.sel = (s.sel + 1) % n; return null; }
    if (code === "Enter" || code === "NumpadEnter" || code === "Space") return { pick: s.items[s.sel].id };
    return null;
  }

  const uiSound = (n) => { try { if (typeof window !== "undefined" && window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* (never stops the page) */ } };

  function mount(s, { onPick, onClose }) {
    if (typeof document === "undefined") return;
    const root = document.createElement("div");
    // (Ed's taste: no dark panel; white text over the game, a dim behind
    // it only so the words read)
    root.style.cssText = "position:fixed;inset:0;z-index:31;display:none;align-items:center;justify-content:center;flex-direction:column;gap:6px;" +
      "background:rgba(0,0,0,0.35);font:15px/1.5 ui-monospace,Menlo,monospace;color:#fff;text-shadow:0 1px 2px #000";
    document.body.appendChild(root);
    s.dom = { root, onPick, onClose };
    window.addEventListener("keydown", (e) => {
      if (!s.open) return;
      if (e.code === "Escape") return; // (Input's: it puts the menu away, so the lock is not asked twice)
      e.preventDefault();
      e.stopImmediatePropagation();
      const was = s.sel, r = key(s, e.code);
      if (r && r.pick) { uiSound("confirm"); onPick(r.pick); return; }
      if (was !== s.sel) uiSound("click");
      draw(s);
    }, true);
  }

  function setOpen(s, open, items, note) {
    s.open = open;
    if (items) { s.items = items; s.sel = Math.max(0, items.findIndex((it) => it.first)); }
    if (note !== undefined) s.note = note || "";
    if (s.dom) s.dom.root.style.display = open ? "flex" : "none";
    if (open) draw(s);
  }

  function draw(s) {
    if (!s.dom || !s.open) return;
    const root = s.dom.root;
    root.textContent = "";
    const title = document.createElement("div");
    title.textContent = "MENU";
    title.style.cssText = "letter-spacing:0.2em;margin-bottom:8px;opacity:0.8";
    root.appendChild(title);
    s.items.forEach((it, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `${i === s.sel ? "▸ " : "  "}${it.label}`;
      b.style.cssText = `min-width:220px;text-align:left;background:none;border:none;border-bottom:1px solid ${i === s.sel ? "#fff" : "rgba(255,255,255,0.25)"};` +
        "color:#fff;font:inherit;text-shadow:inherit;padding:3px 6px;cursor:pointer;white-space:pre";
      b.addEventListener("mouseenter", () => { if (s.sel !== i) { s.sel = i; draw(s); } });
      b.addEventListener("click", () => { uiSound("confirm"); s.dom.onPick(it.id); });
      root.appendChild(b);
    });
    if (s.note) {
      const n = document.createElement("div");
      n.textContent = s.note;
      n.style.cssText = "margin-top:10px;font-size:12px;opacity:0.7;max-width:360px;text-align:center";
      root.appendChild(n);
    }
  }

  return { create, key, mount, setOpen, redraw: draw };
})();
