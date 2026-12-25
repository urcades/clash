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

  // Stats and builds, slice 2: the bodies' section, above the knobs and
  // not one of them (nothing here is a `set` line or counted with the
  // knobs). Each body's five figures, per mille (whole numbers, within
  // RANGES: the server holds them there), and its weight, read only; a
  // change sends `figures <body> <frame> <muscle> <fat> <endurance>
  // <speed>` (the shape's figures re-form the body); each named body a
  // button that sends its five. NAMED and RANGES are build.rs's (a Rust
  // test reads them here).
  const FIGURES = ["frame", "muscle", "fat", "endurance", "speed"];
  const RANGES = { frame: [800, 1250], muscle: [91, 11000], fat: [0, 2000], endurance: [500, 2000], speed: [800, 1250] };
  const NAMED = [
    ["default", [1000, 1000, 1000, 1000, 1000]],
    ["slight", [850, 600, 500, 1300, 1120]],
    ["emaciated", [1000, 300, 50, 700, 1150]],
    ["muscled", [1000, 2000, 500, 1150, 1060]],
    ["herculean", [1200, 11000, 500, 800, 950]],
    ["pudgy", [1200, 1000, 2000, 750, 880]],
  ];
  const DEFAULT_FIGURES = { frame: 1000, muscle: 1000, fat: 1000, endurance: 1000, speed: 1000 };
  // The line that sets body `body`'s figure `name` to `text` (whole per
  // mille) from its figures `now`, or null when `text` is not a whole
  // number; held to the figure's range.
  function figuresLine(body, now, name, text) {
    const t = String(text).trim();
    if (!/^-?\d+$/.test(t)) return null;
    const [lo, hi] = RANGES[name];
    const f = { ...DEFAULT_FIGURES, ...(now || {}), [name]: Math.min(hi, Math.max(lo, Number(t))) };
    return `figures ${body} ${FIGURES.map((k) => f[k]).join(" ")}`;
  }
  const namedLine = (body, name) => {
    const n = NAMED.find(([k]) => k === name);
    return n ? `figures ${body} ${n[1].join(" ")}` : null;
  };

  // Blood, slice 1: the test aid's buttons, each setting the player's blood
  // (thousandths of full) just past a stage line at the default lines
  // (`bleed-to <pm>`): full, just above woozy, deep in woozy, just above
  // faint, and just past it.
  const BLOOD_AIDS = [["full", 1000], ["woozy line", 610], ["woozy", 420], ["faint line", 260], ["faint", 240]];
  const undeadLine = (body, on) => `undead ${body} ${on ? 1 : 0}`;
  // Creatures, slice 2: the kind pin per body (the undead switch's place):
  // a body made of a kind with a man's voxels (Creature.KINDS: man, orc,
  // undead), its wounds and blood as they are; (slice 3) to or from the
  // skeleton, a kind of its own voxels, the body is made anew, whole.
  const kindLine = (body, kind) => `kind ${body} ${kind | 0}`;
  // Blood, slice 2: a body's clotting figure (per mille, 500..2000) and
  // its belt's roll count (0..5); `clone-wrap` is the browser's own (the
  // clone wraps now, Mend), never sent.
  const CLOTTING = [500, 2000];
  function clottingLine(body, text) {
    const t = String(text).trim();
    if (!/^\d+$/.test(t)) return null;
    return `clotting ${body} ${Math.min(CLOTTING[1], Math.max(CLOTTING[0], Number(t)))}`;
  }
  const rollsLine = (body, n) => `rolls ${body} ${Math.min(5, Math.max(0, n | 0))}`;
  const CLONE_WRAP = "clone-wrap";
  // (deathmatch, slice 2) the test aid's extra fighters: one more (up to
  // six bodies), or every extra one taken off; the page's own, never sent
  const ADD_FIGHTER = "add-fighter", DROP_FIGHTERS = "drop-fighters";
  // Blood, slice 3: a body's pain now (0..100000), a surge, its grit
  // (500..3000 per mille).
  function painLine(body, text) {
    const t = String(text).trim();
    if (!/^\d+$/.test(t)) return null;
    return `pain ${body} ${Math.min(100000, Number(t))}`;
  }
  const surgeLine = (body) => `surge ${body}`;
  function gritLine(body, text) {
    const t = String(text).trim();
    if (!/^\d+$/.test(t)) return null;
    return `grit ${body} ${Math.min(3000, Math.max(500, Number(t)))}`;
  }

  const api = { parseField, formatValue, fieldTexts, FIGURES, RANGES, NAMED, figuresLine, namedLine, BLOOD_AIDS, undeadLine, kindLine, CLOTTING, clottingLine, rollsLine, CLONE_WRAP, ADD_FIGHTER, DROP_FIGHTERS, painLine, surgeLine, gritLine };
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
    const bodies = make("div", "margin:0 0 14px;padding-bottom:10px;border-bottom:1px solid #3a3f47;");
    root.append(errorLine, bodies, rows, reset);
    document.body.appendChild(root);

    // Typing in the panel must never reach the game's window key handlers.
    // Backquote still passes so the panel can be closed from a field.
    const stop = (e) => { if (e.code !== "Backquote") e.stopPropagation(); };
    root.addEventListener("keydown", stop);
    root.addEventListener("keyup", stop);
    root.addEventListener("keypress", (e) => e.stopPropagation());
    // (the sound pass, slice 6: the interface layer: a button clicks, a
    // value entered confirms)
    const ui = (n) => { try { if (window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* */ } };
    root.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("button")) ui("click"); });
    root.addEventListener("keydown", (e) => { if (e.code === "Enter" && e.target && e.target.tagName === "INPUT") ui("confirm"); });

    const panel = { root, errorLine, rows, bodies, bodyFields: new Map(), figures: new Map(), fields: new Map(), last: new Map(), editing: null, send, kinds: new Map(), clotting: new Map(), grit: new Map() };
    for (const [body, title] of [[1, "player"], [2, "opponent"]]) addBody(panel, body, title);
    addBlood(panel);
    addWater(panel);
    addFire(panel);
    addLight(panel);
    addRain(panel);
    addSnow(panel);
    addGale(panel);
    addCold(panel);
    updateBodies(panel, new Map());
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

  // One body's block in the bodies' section.
  function addBody(panel, body, title) {
    const head = make("div", "font-weight:600;margin:6px 0 2px;", `${title} body`);
    panel.bodies.appendChild(head);
    const fields = {};
    for (const name of FIGURES) {
      const row = make("label", STYLE.row);
      const field = make("input", STYLE.field);
      field.type = "text";
      field.inputMode = "numeric";
      field.autocomplete = "off";
      field.spellcheck = false;
      row.append(make("span", STYLE.label, `${name} (${RANGES[name][0]}–${RANGES[name][1]})`), field);
      panel.bodies.appendChild(row);
      fields[name] = field;
      const send = () => {
        const line = figuresLine(body, panel.figures.get(body), name, field.value);
        const was = (panel.figures.get(body) || DEFAULT_FIGURES)[name];
        if (line && Number(field.value) !== was) panel.send(line);
        else field.value = String(was);
      };
      field.addEventListener("keydown", (e) => {
        if (e.code === "Enter") field.blur();
        else if (e.code === "Backquote") e.preventDefault();
      });
      field.addEventListener("blur", send);
    }
    const weight = make("div", "opacity:0.75;margin:2px 0;", "");
    panel.bodies.appendChild(weight);
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name] of NAMED) {
      const b = make("button", "padding:2px 6px;background:#2b3038;color:#e8eaed;border:1px solid #4a5059;border-radius:3px;font:inherit;cursor:pointer;", name);
      b.type = "button";
      b.addEventListener("click", () => panel.send(namedLine(body, name)));
      buttons.appendChild(b);
    }
    panel.bodies.appendChild(buttons);
    // (creatures, slice 2: the kind pin, in the undead switch's place; an
    // undead bleeds dark and slow but never faints or dies of it, and ends
    // only when its brain or its head goes)
    const kindRow = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;align-items:center;");
    kindRow.appendChild(make("span", "opacity:0.75;margin-right:4px;", "kind"));
    const kindButtons = new Map();
    for (const [kind, name] of (window.Creature ? window.Creature.KINDS : [[0, "man"]])) {
      const b = make("button", "padding:2px 6px;background:#2b3038;color:#e8eaed;border:1px solid #4a5059;border-radius:3px;font:inherit;cursor:pointer;", name);
      b.type = "button";
      b.addEventListener("click", () => panel.send(kindLine(body, kind)));
      kindRow.appendChild(b);
      kindButtons.set(kind, b);
    }
    panel.bodies.appendChild(kindRow);
    panel.kinds.set(body, kindButtons);
    // (blood, slice 2: its clotting figure, and its belt's rolls)
    const clotRow = make("label", STYLE.row);
    const clot = make("input", STYLE.field);
    clot.type = "text";
    clot.inputMode = "numeric";
    clot.autocomplete = "off";
    clotRow.append(make("span", STYLE.label, `clotting (${CLOTTING[0]}–${CLOTTING[1]})`), clot);
    clot.addEventListener("keydown", (e) => {
      if (e.code === "Enter") clot.blur();
      else if (e.code === "Backquote") e.preventDefault();
    });
    clot.addEventListener("blur", () => { const line = clottingLine(body, clot.value); if (line) panel.send(line); });
    panel.bodies.appendChild(clotRow);
    panel.clotting.set(body, clot);
    const rolls = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;align-items:center;");
    rolls.appendChild(make("span", "opacity:0.75;margin-right:4px;", "rolls"));
    for (let n = 0; n <= 5; n++) {
      const b = make("button", "padding:2px 6px;background:#2b3038;color:#e8eaed;border:1px solid #4a5059;border-radius:3px;font:inherit;cursor:pointer;", String(n));
      b.type = "button";
      b.addEventListener("click", () => panel.send(rollsLine(body, n)));
      rolls.appendChild(b);
    }
    if (body === 2) {
      const w = make("button", "padding:2px 6px;background:#3a2226;color:#e8eaed;border:1px solid #6a4a50;border-radius:3px;font:inherit;cursor:pointer;", "wrap now");
      w.type = "button";
      w.addEventListener("click", () => panel.send(CLONE_WRAP));
      rolls.appendChild(w);
    }
    panel.bodies.appendChild(rolls);
    // (blood, slice 3: its grit, its pain now, and a surge)
    const field = (label, line, map) => {
      const row = make("label", STYLE.row);
      const f = make("input", STYLE.field);
      f.type = "text";
      f.inputMode = "numeric";
      f.autocomplete = "off";
      row.append(make("span", STYLE.label, label), f);
      f.addEventListener("keydown", (e) => {
        if (e.code === "Enter") f.blur();
        else if (e.code === "Backquote") e.preventDefault();
      });
      f.addEventListener("blur", () => { const l = line(body, f.value); if (l) panel.send(l); });
      panel.bodies.appendChild(row);
      if (map) map.set(body, f);
    };
    field("grit (500–3000)", gritLine, panel.grit);
    field("set pain (0–100000)", painLine, null);
    const s = make("button", "padding:2px 6px;background:#3a2226;color:#e8eaed;border:1px solid #6a4a50;border-radius:3px;font:inherit;cursor:pointer;", "surge now");
    s.type = "button";
    s.addEventListener("click", () => panel.send(surgeLine(body)));
    panel.bodies.appendChild(s);
    // (blood, slice 4: it retches now; it stops breathing now)
    // (items as matter, slice 2b: an obsidian blade put in either hand,
    // what that hand held put at the feet)
    // (items as matter, slice 3a-1: a whole suit put on, made for its body)
    const suits = [["no armour", 0], ["padded cloth", 1], ["mail", 2], ["light plate", 3], ["heavy plate", 4]].map(([n, i]) => [`suit: ${n}`, `suit ${body} ${i}`]);
    for (const [label, line] of [["retch now", `retch ${body}`], ["suffocate now", `suffocate ${body}`], ["obsidian, left hand", `obsidian ${body} 0`], ["obsidian, right hand", `obsidian ${body} 1`], ...suits]) {
      const b = make("button", "margin-left:4px;padding:2px 6px;background:#3a2226;color:#e8eaed;border:1px solid #6a4a50;border-radius:3px;font:inherit;cursor:pointer;", label);
      b.type = "button";
      b.addEventListener("click", () => panel.send(line));
      panel.bodies.appendChild(b);
    }
    // (what it holds made again of another metal: `forge.rs` METALS)
    const metals = make("div", "margin:4px 0 0;", "held weapon made of");
    for (const metal of ["wooden", "brass", "bronze", "iron", "steel", "high-steel", "star-iron", "mithril", "adamantine", "sawatsa"]) {
      const b = make("button", "margin-left:4px;padding:2px 6px;background:#22343a;color:#e8eaed;border:1px solid #4a6a70;border-radius:3px;font:inherit;cursor:pointer;", metal.replace("-", " ").replace("wooden", "wood"));
      b.type = "button";
      b.addEventListener("click", () => panel.send(`forge ${metal} ${body}`));
      metals.appendChild(b);
    }
    panel.bodies.appendChild(metals);
    // (the weapon lab, slice 1: each lab weapon put in either hand, filled
    // in by setLab when the arms frame names them)
    const lab = make("div", "margin:4px 0 0;");
    panel.bodies.appendChild(lab);
    if (!panel.labRows) panel.labRows = new Map();
    panel.labRows.set(body, lab);
    panel.bodyFields.set(body, { fields, weight });
  }

  // Blood, slice 1: the player's blood test aid (BLOOD_AIDS) under the
  // bodies.
  function addBlood(panel) {
    panel.bodies.appendChild(make("div", "font-weight:600;margin:10px 0 2px;", "player's blood (test aid)"));
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, pm] of BLOOD_AIDS) {
      const b = make("button", "padding:2px 6px;background:#3a2226;color:#e8eaed;border:1px solid #6a4a50;border-radius:3px;font:inherit;cursor:pointer;", name);
      b.type = "button";
      b.addEventListener("click", () => panel.send(`bleed-to ${pm}`));
      buttons.appendChild(b);
    }
    // (the ladder, slice 2) ending a bout without a fight
    const end = make("button", "padding:2px 6px;background:#3a2226;color:#e8eaed;border:1px solid #6a4a50;border-radius:3px;font:inherit;cursor:pointer;", "opponent bleeds out (ends the bout)");
    end.type = "button";
    end.addEventListener("click", () => panel.send("bleed-to 0 2"));
    buttons.appendChild(end);
    // (slice 5) and a spare without the pleading (it yields at once)
    const spare = make("button", "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", "opponent yields (spare it)");
    spare.type = "button";
    spare.addEventListener("click", () => panel.send("yield"));
    buttons.appendChild(spare);
    // (deathmatch, slice 2) extra fighters, each against you
    for (const [label, line] of [["add a fighter", ADD_FIGHTER], ["remove extra fighters", DROP_FIGHTERS]]) {
      const b = make("button", "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", label);
      b.type = "button";
      b.addEventListener("click", () => panel.send(line));
      buttons.appendChild(b);
    }
    // (deathmatch, slice 6) corpses strewn over the place, to measure them
    for (const n of [10, 25]) {
      const b = make("button", "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", `lay ${n} corpses`);
      b.type = "button";
      b.addEventListener("click", () => panel.send(`corpses ${n}`));
      buttons.appendChild(b);
    }
    panel.bodies.appendChild(buttons);
  }

  // Hazards, slice 2: the mill's sluice (a test aid; slice 4's lever by
  // the race does the same with E, and both go through the same line's code):
  // one button, `sluice 1` shuts it (the race drains, the undercroft
  // floods), `sluice 0` opens it; its label follows the `water` frame
  // (setSluice).
  function addWater(panel) {
    panel.bodies.appendChild(make("div", "font-weight:600;margin:10px 0 2px;", "the water (test aid)"));
    const b = make("button", "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", "shut the sluice");
    b.type = "button";
    panel.sluiceShut = false;
    b.addEventListener("click", () => panel.send(`sluice ${panel.sluiceShut ? 0 : 1}`));
    panel.sluice = b;
    panel.bodies.appendChild(b);
    // (weather, slice 1) the grid's test aid: water poured where you look
    // (`panel.onPour`, the page's: a `pour` line, water.pour_l litres)
    const pour = make("button", "padding:2px 6px;margin-left:6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", "pour water here");
    pour.type = "button";
    pour.addEventListener("click", () => { if (panel.onPour) panel.onPour(); });
    panel.bodies.appendChild(pour);
    // (weather, slice 7) and blood or oil (`panel.onPour(kind)`: 1 blood, 4 oil)
    for (const [label, kind] of [["pour blood here", 1], ["pour oil here", 4], ["light oil here", 255]]) {
      const b = make("button", "padding:2px 6px;margin-left:6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;", label);
      b.type = "button";
      b.addEventListener("click", () => { if (panel.onPour) panel.onPour(kind); });
      panel.bodies.appendChild(b);
    }
  }
  // Hazards, slice 3: fire (test aid): one button sets alight the block
  // the player faces or stands on (`panel.onKindle`, the page's: a
  // `kindle <block>` line; what does not burn does not catch)
  function addFire(panel) {
    panel.bodies.appendChild(make("div", "font-weight:600;margin:10px 0 2px;", "fire (test aid)"));
    const b = make("button", "padding:2px 6px;background:#3a2a1e;color:#e8eaed;border:1px solid #6a5040;border-radius:3px;font:inherit;cursor:pointer;", "set alight what you face (or stand on)");
    b.type = "button";
    b.addEventListener("click", () => { if (panel.onKindle) panel.onKindle(); });
    panel.bodies.appendChild(b);
  }
  // Weather, slice 9: the run's weather (test aid), one panel: what the
  // run drew (`setWeather`), the weather forced (a kind at the strength
  // and wind of the two sliders: `weather set <kind> <pm> <wind>`), drawn
  // again (`weather draw`) or let wander again from the next bout
  // (`weather free`), all sent through `panel.onWeather(line)`; then the
  // time of day, and the fine overrides under it (fog, rain, snow, wind,
  // cold: each holds the run's weather as set). (Weather and light, slice
  // L1: the time of day: a slider over the hours, a button for each phase,
  // and the hour running on (to watch the sun go round); `panel.onLight(
  // hour, run, send)`, the page's, sends the hour (`weather hour <cm>`);
  // `setLight` shows what it has.)
  const LIGHT_HOURS = [["dawn", 6.2], ["day", 10], ["noon", 12.5], ["dusk", 17.8], ["night", 23]];
  const WEATHER_KINDS = [["clear", 0, null], ["rain", 1, null], ["snow", 2, null], ["fog", 3, null], ["wind", 4, null], ["blizzard", 2, [900, 850]]];
  function addLight(panel) {
    const style = "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;";
    const button = (name, act, parent) => {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", act);
      parent.appendChild(b);
      return b;
    };
    const send = (line) => { if (panel.onWeather) panel.onWeather(line); };
    panel.bodies.appendChild(make("div", "font-weight:600;margin:10px 0 2px;", "weather (test aid): the run's draw"));
    const drawn = make("div", "margin:2px 0;", "no weather drawn");
    const how = make("div", "margin:0 0 4px;font-size:11px;opacity:0.8;", "");
    const runRow = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    button("draw again", () => send("draw"), runRow);
    const free = button("let it wander", () => send("free"), runRow);
    const row = (name, value) => {
      const l = make("div", "font-size:11px;opacity:0.8;", name);
      const sl = make("input", "width:100%;", "");
      Object.assign(sl, { type: "range", min: "0", max: "1000", step: "10", value: String(value) });
      return [l, sl];
    };
    const [l1, strength] = row("strength (the kind set below)", 600), [l2, wind] = row("wind with it", 0);
    const kinds = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, kind, fixed] of WEATHER_KINDS) {
      button(name, () => {
        if (fixed) { strength.value = String(fixed[0]); wind.value = String(fixed[1]); }
        send(`set ${kind} ${kind === 0 ? 0 : Number(strength.value)} ${Number(wind.value)}`);
      }, kinds);
    }
    for (const el of [drawn, how, runRow, l1, strength, l2, wind, make("div", "font-size:11px;opacity:0.8;", "set (held: nothing wanders, the hour stands)"), kinds]) panel.bodies.appendChild(el);
    panel.weather = { drawn, how, free, strength, wind };
    panel.bodies.appendChild(make("div", "font-weight:600;margin:8px 0 2px;", "time of day"));
    const label = make("div", "margin:2px 0;", "");
    const slider = make("input", "width:100%;", "");
    Object.assign(slider, { type: "range", min: "0", max: "24", step: "0.05" });
    slider.addEventListener("change", () => { if (panel.onLight) panel.onLight(Number(slider.value)); });
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, hour] of LIGHT_HOURS) button(name, () => { if (panel.onLight) panel.onLight(hour); }, buttons);
    const run = button("let the hours run", () => { if (panel.onLight) panel.onLight(NaN, !panel.lightRun); }, buttons);
    panel.bodies.appendChild(label);
    panel.bodies.appendChild(slider);
    panel.bodies.appendChild(buttons);
    panel.light = { label, slider, run };
    panel.bodies.appendChild(make("div", "font-weight:600;margin:8px 0 2px;", "overrides (each holds the run's weather as set)"));
    // (slice L3) the fog (test aid; weather, slice 5: the weather's fog,
    // until slice 9's draw): 0 none .. 1 a few metres, sent when let go
    // (`panel.onFog(amount)`: a `fog <pm>` line); whether its banks drift
    // (`panel.onFogDrift(on)`, the page's own); `setFog` shows the grid's
    const fogLabel = make("div", "margin:6px 0 2px;", "");
    const fog = make("input", "width:100%;", "");
    Object.assign(fog, { type: "range", min: "0", max: "1", step: "0.01" });
    fog.addEventListener("change", () => { if (panel.onFog) panel.onFog(Number(fog.value)); });
    const driftRow = make("label", "display:flex;gap:6px;align-items:center;margin:2px 0 4px;", "");
    const drift = make("input", "", "");
    Object.assign(drift, { type: "checkbox", checked: true });
    drift.addEventListener("change", () => { if (panel.onFogDrift) panel.onFogDrift(drift.checked); });
    driftRow.appendChild(drift);
    driftRow.appendChild(make("span", "", "bank drift"));
    panel.bodies.appendChild(fogLabel);
    panel.bodies.appendChild(fog);
    panel.bodies.appendChild(driftRow);
    panel.fog = { label: fogLabel, slider: fog, drift };
  }
  // (weather, slice 2) the rain (test aid, until slice 9's draw): its
  // strength, sent when let go (`panel.onRain(pm)`, the page's: a `rain
  // <pm>` line), and off; `setRain` shows the grid's
  function addRain(panel) {
    const label = make("div", "margin:6px 0 2px;", "rain: none");
    const slider = make("input", "width:100%;", "");
    Object.assign(slider, { type: "range", min: "0", max: "1000", step: "10", value: "0" });
    slider.addEventListener("change", () => { if (panel.onRain) panel.onRain(Number(slider.value)); });
    const style = "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;";
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, pm] of [["no rain", 0], ["light", 250], ["steady", 550], ["heavy", 1000]]) {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", () => { if (panel.onRain) panel.onRain(pm); });
      buttons.appendChild(b);
    }
    panel.bodies.appendChild(label);
    panel.bodies.appendChild(slider);
    panel.bodies.appendChild(buttons);
    panel.rain = { label, slider };
  }
  function setRain(panel, pm) {
    if (!panel || !panel.rain) return;
    panel.rain.label.textContent = pm > 0 ? `rain: ${Math.round(pm / 10)} %` : "rain: none";
    if (document.activeElement !== panel.rain.slider) panel.rain.slider.value = String(pm);
  }
  // (weather, slice 3) the snow: the snowfall's strength
  // (`panel.onSnow(pm)`: a `snow <pm>` line) and off, and the snow lying
  // filled to a depth at once (`panel.onSnowFill(mm)`: a `snowfill <mm>`
  // line; 0 clears it, footprints and all); `setSnow` shows the grid's
  function addSnow(panel) {
    const label = make("div", "margin:6px 0 2px;", "snow: none");
    const slider = make("input", "width:100%;", "");
    Object.assign(slider, { type: "range", min: "0", max: "1000", step: "10", value: "0" });
    slider.addEventListener("change", () => { if (panel.onSnow) panel.onSnow(Number(slider.value)); });
    const style = "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;";
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, pm] of [["no snow", 0], ["light", 250], ["steady", 550], ["heavy", 1000]]) {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", () => { if (panel.onSnow) panel.onSnow(pm); });
      buttons.appendChild(b);
    }
    const fills = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, mm] of [["clear the snow", 0], ["fill 60 mm", 60], ["fill 200 mm", 200], ["fill 500 mm", 500]]) {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", () => { if (panel.onSnowFill) panel.onSnowFill(mm); });
      fills.appendChild(b);
    }
    panel.bodies.appendChild(label);
    panel.bodies.appendChild(slider);
    panel.bodies.appendChild(buttons);
    panel.bodies.appendChild(fills);
    panel.snow = { label, slider };
  }
  function setSnow(panel, pm, depthM) {
    if (!panel || !panel.snow) return;
    const lying = depthM > 0.001 ? `, ${Math.round(depthM * 1000)} mm lying` : "";
    panel.snow.label.textContent = (pm > 0 ? `snow: ${Math.round(pm / 10)} %` : "snow: none") + lying;
    if (document.activeElement !== panel.snow.slider) panel.snow.slider.value = String(pm);
  }
  // (weather, slice 4) the wind: its strength, the bearing it
  // blows toward (degrees: 0 toward +x, 90 toward +z) and its gustiness,
  // three sliders sent together (`panel.onGale(pm, dir, gust)`: a `gale
  // <pm> <dir> <gust>` line); `setGale` shows the grid's, and the gust now
  function addGale(panel) {
    const label = make("div", "margin:6px 0 2px;", "wind: none");
    const row = (name, max, step, value) => {
      const l = make("div", "font-size:11px;opacity:0.8;", name);
      const s = make("input", "width:100%;", "");
      Object.assign(s, { type: "range", min: "0", max: String(max), step: String(step), value: String(value) });
      return [l, s];
    };
    const [l1, strength] = row("strength", 1000, 10, 0), [l2, dir] = row("toward (degrees)", 359, 1, 0), [l3, gust] = row("gusts", 1000, 10, 500);
    const send = () => { if (panel.onGale) panel.onGale(Number(strength.value), Number(dir.value), Number(gust.value)); };
    for (const s of [strength, dir, gust]) s.addEventListener("change", send);
    const style = "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;";
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, pm] of [["calm", 0], ["breeze", 250], ["windy", 550], ["gale", 1000]]) {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", () => { strength.value = String(pm); send(); });
      buttons.appendChild(b);
    }
    for (const el of [label, l1, strength, l2, dir, l3, gust, buttons]) panel.bodies.appendChild(el);
    panel.gale = { label, strength, dir, gust };
  }
  // (weather, slice 6) the cold: the place's air set outright
  // (°C, sent when let go: `panel.onColdAir(c)`, a `coldair <dc>` line;
  // null back to the weather's) and your own chill set (`panel.onChill(pm)`:
  // a `chill 1 <pm>` line: "chill me" to the numb line, "warm me" to none);
  // `setCold` shows the air at you and your chill (a test aid: numbers)
  function addCold(panel) {
    const label = make("div", "margin:6px 0 2px;", "cold: the weather's air");
    const slider = make("input", "width:100%;", "");
    Object.assign(slider, { type: "range", min: "-20", max: "30", step: "1", value: "10" });
    slider.addEventListener("change", () => { if (panel.onColdAir) panel.onColdAir(Number(slider.value)); });
    const style = "padding:2px 6px;background:#22303a;color:#e8eaed;border:1px solid #4a5a6a;border-radius:3px;font:inherit;cursor:pointer;";
    const buttons = make("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;");
    for (const [name, act] of [["the weather's air", () => panel.onColdAir && panel.onColdAir(null)], ["-10 °C", () => panel.onColdAir && panel.onColdAir(-10)],
      ["chill me", () => panel.onChill && panel.onChill(800)], ["shiver", () => panel.onChill && panel.onChill(350)], ["warm me", () => panel.onChill && panel.onChill(0)]]) {
      const b = make("button", style, name);
      b.type = "button";
      b.addEventListener("click", act);
      buttons.appendChild(b);
    }
    panel.bodies.appendChild(label);
    panel.bodies.appendChild(slider);
    panel.bodies.appendChild(buttons);
    panel.cold = { label, slider };
  }
  function setCold(panel, air, chill) {
    if (!panel || !panel.cold) return;
    panel.cold.label.textContent = air === null ? "cold: warm" : `cold: air ${air.toFixed(1)} °C here, chill ${Math.round(chill * 1000)} ‰`;
  }
  function setGale(panel, pm, dir, gust, speedMs) {
    if (!panel || !panel.gale) return;
    const g = panel.gale;
    g.label.textContent = pm > 0 ? `wind: ${Math.round(pm / 10)} % toward ${dir}°, gusts ${Math.round(gust / 10)} %, ${speedMs.toFixed(1)} m/s now` : "wind: none";
    for (const [el, v] of [[g.strength, pm], [g.dir, dir], [g.gust, gust]]) if (document.activeElement !== el) el.value = String(v);
  }
  function setFog(panel, amount, farSeen, drift) {
    if (!panel || !panel.fog) return;
    panel.fog.label.textContent = amount > 0 ? `fog: ${Math.round(amount * 100)} %, seen to about ${Number.isFinite(farSeen) ? Math.round(farSeen) : "∞"} m here` : "fog: none";
    if (document.activeElement !== panel.fog.slider) panel.fog.slider.value = String(amount);
    if (drift !== undefined) panel.fog.drift.checked = !!drift;
  }
  function setLight(panel, hour, run, phase) {
    if (!panel || !panel.light) return;
    panel.lightRun = !!run;
    const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
    panel.light.label.textContent = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}, ${phase}`;
    if (document.activeElement !== panel.light.slider) panel.light.slider.value = String(hour);
    panel.light.run.textContent = run ? "stop the hours" : "let the hours run";
  }
  // (weather, slice 9) the run's weather as the server said (`w`: the
  // `weather` frame's, null none drawn; `name` its words)
  function setWeather(panel, w, name) {
    if (!panel || !panel.weather) return;
    const p = panel.weather;
    if (!w) { p.drawn.textContent = "no weather drawn (R draws one)"; p.how.textContent = ""; return; }
    const hm = (cm) => `${String(Math.floor(cm / 100)).padStart(2, "0")}:${String(Math.floor(((cm % 100) * 60) / 100)).padStart(2, "0")}`;
    const kinds = ["clear", "rain", "snow", "fog", "wind"];
    p.drawn.textContent = `this run: ${name} (${kinds[w.kind] || "?"}${w.windy ? " with wind" : ""}), bout ${w.bouts + 1}`;
    p.how.textContent = `${w.forced ? "set by hand: held" : "drawn: wanders a bout at a time"} · began ${hm(w.startCm)}, now ${hm(w.hourCm)} · rain ${w.rain} snow ${w.snow} fog ${w.fog} wind ${w.wind} toward ${w.windDir}° gusts ${w.gust} ‰`;
    const main = [0, w.rain, w.snow, w.fog, w.wind][w.kind] || 0;
    if (document.activeElement !== p.strength) p.strength.value = String(main);
    if (document.activeElement !== p.wind) p.wind.value = String(w.kind === 4 ? 0 : w.wind);
    p.free.disabled = !w.forced;
    p.free.style.opacity = w.forced ? "1" : "0.5";
  }
  function setSluice(panel, shut) {
    if (!panel || !panel.sluice) return;
    panel.sluiceShut = !!shut;
    panel.sluice.textContent = shut ? "open the sluice (shut now)" : "shut the sluice (open now)";
  }

  // Blood, slice 1: each body's clotting, as the `blood` frame says (a
  // Map body → { pm, undead, clotting }).
  function updateBlood(panel, blood) {
    for (const [body, field] of panel.clotting) if (document.activeElement !== field && blood.get(body)) field.value = String(blood.get(body).clotting ?? 1000);
  }

  // Creatures, slice 2: each body's kind as the `kind` frame says (a Map
  // body → { kind, form }; none a man): its button marked.
  function updateKinds(panel, kinds) {
    if (!panel || !panel.kinds) return;
    for (const [body, buttons] of panel.kinds) {
      const kind = (kinds.get(body) || { kind: 0 }).kind | 0;
      for (const [k, b] of buttons) b.style.borderColor = k === kind ? "#e8eaed" : "#4a5059";
    }
  }

  // Blood, slice 3: each body's grit as the `pain` frame says.
  function updatePain(panel, pain) {
    for (const [body, field] of panel.grit) if (document.activeElement !== field && pain.get(body)) field.value = String(pain.get(body).grit);
  }

  // The bodies' figures as the figures frame last said (a Map body →
  // { frame, …, weight }; a body it does not name is the default body).
  function updateBodies(panel, figures, defaultWeight) {
    if (!panel.bodyFields) return;
    panel.figures = new Map(figures);
    for (const [body, { fields, weight }] of panel.bodyFields) {
      const f = figures.get(body) || { ...DEFAULT_FIGURES, weight: defaultWeight };
      for (const name of FIGURES) if (document.activeElement !== fields[name]) fields[name].value = String(f[name]);
      weight.textContent = Number.isFinite(f.weight) ? `weight ${(f.weight / 1000).toFixed(1)} kg (read only)` : "weight —";
    }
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

  // The weapon lab, slice 1: the lab weapons (names, as the arms frame
  // marks them), a button for each hand of each body.
  function setLab(panel, names) {
    if (!panel || !panel.labRows) return;
    for (const [body, row] of panel.labRows) {
      row.textContent = "";
      for (const name of names) {
        for (const [hand, side] of [[0, "left"], [1, "right"]]) {
          const b = make("button", "margin-left:4px;padding:2px 6px;background:#22343a;color:#e8eaed;border:1px solid #4a6a70;border-radius:3px;font:inherit;cursor:pointer;", `${name}, ${side} hand`);
          b.type = "button";
          b.addEventListener("click", () => panel.send(`lab ${name} ${body} ${hand}`));
          row.appendChild(b);
        }
      }
    }
  }

  function setOpen(panel, open) {
    panel.root.style.display = open ? "block" : "none";
    if (!open && panel.root.contains(document.activeElement)) document.activeElement.blur();
  }

  return { ...api, create, update, updateBodies, updateBlood, updateKinds, updatePain, setSluice, setLight, setWeather, setFog, setRain, setSnow, setGale, setCold, error, setOpen, setLab };
})();
