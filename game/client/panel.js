// The tuning panel: an HTML overlay on the right edge listing every live
// tuning value, one number field per knob. Values travel as integer
// thousandths; the fields show them divided by 1000.
//
// `create(send)` builds the overlay (hidden) and returns the panel;
// `update(panel, values)` takes a `tuning` message's Map of key → thousandths;
// `error(panel, text)` shows a server error line; `setOpen(panel, open)`.
// The pure parts (`parseField`, `formatValue`, `fieldTexts`) need no DOM.
window.Panel = (() => {
  // Field text → integer thousandths to send, or null when it is not a
  // finite number (nothing is sent).
  function parseField(text) {
    const t = String(text).trim();
    if (t === "") return null;
    const n = Number(t);
    if (!Number.isFinite(n)) return null;
    const v = Math.round(n * 1000);
    return Number.isSafeInteger(v) ? v : null;
  }

  // Stored integer thousandths → field text (1200 → "1.2").
  const formatValue = (v) => String(v / 1000);

  // What a `tuning` message shows: key → text for every value except the
  // field being edited (`editing` is its key, or null).
  function fieldTexts(values, editing) {
    const out = new Map();
    for (const [key, value] of values) if (key !== editing) out.set(key, formatValue(value));
    return out;
  }

  const api = { parseField, formatValue, fieldTexts };
  if (typeof document === "undefined") return api;

  const STYLE = {
    root: "position:fixed;top:0;right:0;bottom:0;width:320px;box-sizing:border-box;overflow-y:auto;" +
      "display:none;padding:12px;background:#14161a;color:#e8eaed;z-index:10;" +
      "font:13px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;border-left:1px solid #3a3f47;",
    error: "min-height:1.4em;margin:0 0 8px;color:#ff8a80;font-weight:600;word-break:break-word;",
    row: "display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0;",
    label: "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;",
    field: "width:100px;box-sizing:border-box;padding:3px 6px;background:#0c0d10;color:#e8eaed;" +
      "border:1px solid #4a5059;border-radius:3px;font:inherit;text-align:right;",
    reset: "margin-top:12px;width:100%;padding:6px;background:#2b3038;color:#e8eaed;" +
      "border:1px solid #4a5059;border-radius:3px;font:inherit;cursor:pointer;",
  };

  function make(tag, style, text) {
    const el = document.createElement(tag);
    el.style.cssText = style;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function create(send) {
    const root = make("div", STYLE.root);
    root.id = "tuning-panel";
    const errorLine = make("div", STYLE.error);
    const rows = make("div", "");
    const reset = make("button", STYLE.reset, "Reset to defaults");
    reset.type = "button";
    root.append(errorLine, rows, reset);
    document.body.appendChild(root);

    // Typing in the panel must never reach the game's window key handlers.
    // Backquote still passes so the panel can be closed from a field.
    const stop = (e) => { if (e.code !== "Backquote") e.stopPropagation(); };
    root.addEventListener("keydown", stop);
    root.addEventListener("keyup", stop);
    root.addEventListener("keypress", (e) => e.stopPropagation());

    const panel = { root, errorLine, rows, fields: new Map(), last: new Map(), editing: null, send };
    reset.addEventListener("click", () => send("reset-tuning"));
    return panel;
  }

  // Put the last server value back in a field.
  function restore(panel, key) {
    const field = panel.fields.get(key);
    if (field && panel.last.has(key)) field.value = formatValue(panel.last.get(key));
  }

  function commit(panel, key) {
    if (panel.editing !== key) return;
    panel.editing = null;
    const field = panel.fields.get(key);
    const v = parseField(field.value);
    if (v === null || v === panel.last.get(key)) restore(panel, key);
    else panel.send(`set ${key} ${v}`);
  }

  function addRow(panel, key) {
    const row = make("label", STYLE.row);
    const field = make("input", STYLE.field);
    field.type = "text";
    field.inputMode = "decimal";
    field.autocomplete = "off";
    field.spellcheck = false;
    row.append(make("span", STYLE.label, key), field);
    row.firstChild.title = key;
    panel.rows.appendChild(row);
    panel.fields.set(key, field);
    field.addEventListener("focus", () => { panel.editing = key; });
    field.addEventListener("blur", () => commit(panel, key));
    field.addEventListener("keydown", (e) => {
      if (e.code === "Enter") field.blur();
      else if (e.code === "Escape") { restore(panel, key); panel.editing = null; field.blur(); }
      else if (e.code === "Backquote") e.preventDefault(); // not a number; the key closes the panel
    });
  }

  function update(panel, values) {
    for (const [key, value] of values) {
      if (!panel.fields.has(key)) addRow(panel, key);
      panel.last.set(key, value);
    }
    for (const [key, text] of fieldTexts(values, panel.editing)) panel.fields.get(key).value = text;
    panel.errorLine.textContent = ""; // a change went through
  }

  // Show the server's refusal; fields (other than the one being edited)
  // return to the values the server holds.
  function error(panel, text) {
    panel.errorLine.textContent = text;
    for (const key of panel.fields.keys()) if (key !== panel.editing) restore(panel, key);
  }

  function setOpen(panel, open) {
    panel.root.style.display = open ? "block" : "none";
    if (!open && panel.root.contains(document.activeElement)) document.activeElement.blur();
  }

  return { ...api, create, update, error, setOpen };
})();
