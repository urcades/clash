// The new-game screens (docs/superpowers/specs/2026-12-09-new-game-
// screens-design.md): at the start of a fresh arena (the server says
// `life 0`) and after `R` (a fresh start: today's way on from a death,
// "YOU DIED — press R"), four flat blue screens, one at a time (`step`):
//
//   "title": CLASH and a New Game button (Enter), in the open sky right of
//            the Tower seen from far off (Title; the plain blue where it
//            can't be drawn, and on the range and the meadow);
//   "body":  the slight man and the slight woman, side by side (←/→ or A D
//            move, 1/2 or Enter choose, or click one);
//   "look":  (body cosmetics) the chosen body from the front and the back,
//            with its hair, fringe, hair colour, skin, eyes and beard
//            (Groom), each row stepped with ←/→ (↑/↓ pick the row, or
//            click), R a look drawn at random, Enter goes on;
//   "kit":   the chosen body five times, once in each starting kit (←/→,
//            1–5 or Enter, or click one);
//   "start": the chosen body in its kit, and a Start button (Enter).
//
// (deathmatch, slice 3) A match, entered from the Tower's inn (toMatch), goes
// through the same kit screens (`s.dm` set); its Start step has a name line
// (typed once, kept by main.js; a short random name if left empty) and its
// Start opens the match's page (main.js) instead.
//
// Back (top left) or Esc goes to the step before; the small Title link to
// the first. Nothing is sent to the server until Start: main.js then sends
// the body (`choose`) and the kit, and closes the screens. Meanwhile the
// player is locked and the clone holds still (main.js).
//
// The bodies are drawn from their own sculpted voxels as the server makes
// them (front view, shaded as the game shades it: Voxels.exposed with its
// look), small, standing on the blue.
//
//   Chooser.create() → state { open, step, bodies: [{ index, name, form,
//     figures, voxels }], sel, kit, kits }
//   Chooser.lineup(s, bodies): the `lineup` frame's names and figures
//   Chooser.body(s, index, voxels): one named body's voxels (kind 4)
//   Chooser.kits(s, names): the `kits` frame's names
//   Chooser.look(s, index, kit, cells): a kit's look on a body (kind 6)
//   Chooser.offered(s) → the bodies offered: the slight man, the slight
//     woman (the other bodies stay for the clone and the test aids)
//   Chooser.ready(s) → whether the offered bodies have their voxels
//   Chooser.key(s, code) → { start: true } on Start, else null (the step
//     or the selection moves)
//   Chooser.chosen(s) → the body chosen; Chooser.startLines(s) → the lines
//     Start sends
//   Chooser.project(voxels, origins, look, over) → the body's front view:
//     { cells: [{ x, y, z, rgb }] (body-space cells, nearest last), lo, hi };
//     `over` (optional): a kit's cells [{ part, x, y, z, rgb }], drawn in
//     place of the body's where they meet, lit by their open sides
//   Chooser.toMatch(s, guns, form, kit): an open screen put at a match's
//     kits (the town's Usher); back from there, key gives { cancel: true }
//   Chooser.covers(s) → whether the title's picture hides the world (nothing
//     of it need be drawn)
//   Chooser.mount(s, { onStart, onCancel }) / Chooser.draw(s) / Chooser.setOpen(s,
//     open): the DOM screens (browser only)
window.Chooser = (() => {
  // (slice 2) the starting kits' names, until the server's `kits` frame
  // tells them (its table, `kits::KITS`, is the one that counts)
  const KITS = ["naked", "page", "ranger", "knight", "fighter"];
  const STEPS = ["title", "body", "look", "kit", "start"];
  // (body cosmetics) the look's rows, as the screen names them
  // (outfits: and what it wears, its kit, and the outfit's cloth colours)
  const LOOK_ROWS = [["hair", "Hair"], ["fringe", "Fringe"], ["hairColour", "Hair colour"], ["skin", "Skin"], ["eyes", "Eyes"], ["beard", "Beard"],
    ["outfit", "Outfit"], ["kit", "Kit"], ["dye", "Cloth dye"], ["trim", "Trim"]];
  const FORMS = ["Man", "Woman"];
  // (shellshock's modern armour) what a guns kit is worn in: the kit's own
  // black power armour, or one of the outfits the server knows as modern
  // armour (dm::BOT_OUTFITS), worn as real items in its place
  const ARMOURS = ["power armour", "tactical", "tactical-urban", "tactical-arctic", "response-swat", "response-gasmask", "response-ranger", "response-cap",
    "powered-scout", "powered-marine", "powered-heavy", "powered-recon", "powered-medic", "powered-engineer", "powered-vanguard", "powered-salvage", "visor-rig"];
  const create = () => ({ open: false, step: "title", dm: false, guns: false, armour: 0, gunKits: new Set(), offKits: new Set(), name: "", bodies: [], sel: 0, kit: 0, kits: KITS.slice(), looks: new Map(), groom: null, lookRow: 0, asked: false, dom: null, drawn: false, views: new Map() });
  const covers = (s) => !!(s.open && s.picture);
  const formOf = (b) => (b && b.form === 1 ? 1 : 0);

  function lineup(s, bodies) {
    const had = new Map(s.bodies.map((b) => [b.index, b.voxels]));
    s.bodies = bodies.slice().sort((a, b) => a.index - b.index).map((b) => ({ ...b, voxels: had.get(b.index) || null }));
    s.views.clear();
    s.drawn = false;
  }
  function body(s, index, voxels) {
    let b = s.bodies.find((x) => x.index === index);
    if (!b) s.bodies.push((b = { index, name: `body ${index}`, figures: null, voxels: null }));
    b.voxels = voxels;
    s.views.clear();
    s.drawn = false;
  }
  // The man, then the woman: the slight body of each form (any body of
  // that form if the lineup has no slight one).
  function offered(s) {
    return [0, 1].map((f) => s.bodies.find((b) => formOf(b) === f && b.name === "slight") || s.bodies.find((b) => formOf(b) === f)).filter(Boolean);
  }
  const ready = (s) => offered(s).length > 0 && offered(s).every((b) => b.voxels);
  const chosen = (s) => offered(s)[s.sel] || null;

  // (shellshock) The kits offered, by index: the guns-only match's (s.guns),
  // else the rest; s.kit is always one of them.
  // (the gun range: its kits are the guns')
  const kitsOffered = (s) => { const all = s.kits.map((_, i) => i).filter((i) => !s.offKits.has(i) && s.gunKits.has(i) === !!(s.guns || s.range)); return all.length ? all : [0]; };
  const fitKit = (s) => { const k = kitsOffered(s); if (!k.includes(s.kit)) s.kit = k[0]; };
  // (shellshock's modern armour) whether the screens offer armour (a guns
  // kit's), the armour's name, its outfit (none: the kit's own suit), and
  // a step through them by `d` (±1)
  const armoured = (s) => !!(s.guns || s.range);
  const armourName = (s) => ARMOURS[s.armour] || ARMOURS[0];
  const armourOutfit = (s) => (armoured(s) && s.armour > 0 ? armourName(s) : null);
  const stepArmour = (s, d) => { s.armour = ((s.armour | 0) + d + ARMOURS.length) % ARMOURS.length; s.views.clear(); s.drawn = false; };
  const armourOf = (s, name) => { const i = ARMOURS.indexOf(name); s.armour = i < 0 ? 0 : i; };
  // How many choices the step has (the title and Start: one).
  const count = (s) => (s.step === "body" ? Math.max(1, offered(s).length) : s.step === "kit" ? kitsOffered(s).length : 1);
  // (the Usher's trip: opened at the kit, so back from there is out)
  function back(s) {
    if (s.trip && s.step === "kit") return { cancel: true };
    const i = STEPS.indexOf(s.step);
    if (i > 0) s.step = STEPS[i - 1];
    s.drawn = false;
    return null;
  }
  // (the way into the deathmatches, 2026-12-23) From the Tower's town, open
  // (setOpen) at the kits of a match (`guns`: Shellshock's), the body being
  // the one you have (`form`), `kit` the one kept for that match, if any.
  function toMatch(s, guns, form, kit) {
    s.trip = true; s.dm = true; s.guns = !!guns;
    s.sel = Math.max(0, offered(s).findIndex((b) => formOf(b) === form));
    if (Number.isInteger(kit)) s.kit = kit;
    fitKit(s);
    s.step = "kit"; s.drawn = false;
  }
  function next(s) {
    const i = STEPS.indexOf(s.step);
    if (i < STEPS.length - 1) s.step = STEPS[i + 1];
    s.drawn = false;
  }
  // (body cosmetics) the look chosen: kept, else drawn for the chosen body's form
  function groomOf(s) {
    if (!s.groom) s.groom = window.Groom.roll((Math.random() * 4294967296) >>> 0, formOf(chosen(s)));
    return s.groom;
  }
  // Step row `field` of the look by `d` (±1) through its choices.
  function stepLook(s, field, d) {
    const names = window.Groom.CHOICES[field], g = { ...groomOf(s) };
    const i = Math.max(0, names.indexOf(g[field]));
    g[field] = names[(i + d + names.length) % names.length];
    s.groom = g;
    s.drawn = false;
  }
  function rollLook(s) {
    // (outfits: the body drawn anew, what it wears kept)
    const was = groomOf(s);
    s.groom = { ...window.Groom.roll((Math.random() * 4294967296) >>> 0, formOf(chosen(s))), outfit: was.outfit, kit: was.kit, dye: was.dye, trim: was.trim };
    s.drawn = false;
  }
  // The look's code (Groom.encode), what main.js sends as `look <body> <code>`.
  const lookCode = (s) => window.Groom.encode(groomOf(s));
  function key(s, code) {
    if (code === "Escape" || code === "Backspace") return back(s);
    const enter = code === "Enter" || code === "Space" || code === "NumpadEnter";
    if (s.step === "look") {
      const n = LOOK_ROWS.length;
      if (code === "ArrowUp" || code === "KeyW") s.lookRow = (s.lookRow + n - 1) % n;
      else if (code === "ArrowDown" || code === "KeyS") s.lookRow = (s.lookRow + 1) % n;
      else if (code === "ArrowLeft" || code === "KeyA") stepLook(s, LOOK_ROWS[s.lookRow][0], -1);
      else if (code === "ArrowRight" || code === "KeyD") stepLook(s, LOOK_ROWS[s.lookRow][0], 1);
      else if (code === "KeyR") rollLook(s);
      else if (enter) next(s);
      return null;
    }
    if (s.step === "title") {
      // (the Tower's world, Ed 2026-12-19: "for each mode or area ... that is
      // integrated into the tower's primary game world ... eliminate it from
      // the new game screen and just simply have the tower be the entry
      // point"; the 1v1 is found in the Pit while playing) New Game enters
      // the Tower town, `/?tower=1&new=1`, choosing your body, look and kit there
      if (enter && !s.tower && !s.range && !s.meadow && typeof location !== "undefined" && location.pathname === "/") { location.href = "/?tower=1&new=1"; return null; }
      if (enter) { s.dm = false; s.guns = false; fitKit(s); next(s); }
      // (the gun range: its own page, `/?range=1`; from there, back to the
      // title. Ed 2026-12-20: its duels are the Shooting Gallery's now, the
      // crews' night gun yard in the Tower town, found there, not on the title)
      if (code === "KeyG" && s.range && typeof location !== "undefined") location.href = "/";
      // (the matches and the meadow are found in the Tower's world too, since
      // 2026-12-23: the Usher in the inn, the road out of the North Gate)
      if (code === "KeyM" && s.meadow && typeof location !== "undefined") location.href = "/";
      // (the tower greybox: its own page, `/?tower=1`; from there, back to the ring)
      return null;
    }
    if (s.step === "start") return enter ? { start: true } : null;
    if (s.step === "kit") {
      // (shellshock: through the kits offered, s.kit a kit's own index)
      const ks = kitsOffered(s), n = ks.length;
      let i = Math.max(0, ks.indexOf(s.kit));
      // (shellshock's modern armour: ↑ ↓ through the armours)
      if (armoured(s) && (code === "ArrowUp" || code === "KeyW")) { stepArmour(s, -1); return null; }
      if (armoured(s) && (code === "ArrowDown" || code === "KeyS")) { stepArmour(s, 1); return null; }
      if (code === "ArrowLeft" || code === "KeyA") { s.kit = ks[(i + n - 1) % n]; return null; }
      if (code === "ArrowRight" || code === "KeyD") { s.kit = ks[(i + 1) % n]; return null; }
      const d = /^Digit([1-9])$/.exec(code);
      if (d && Number(d[1]) <= n) { s.kit = ks[Number(d[1]) - 1]; next(s); return null; }
      if (enter) { s.kit = ks[i]; next(s); }
      return null;
    }
    const n = count(s), field = s.step === "body" ? "sel" : "kit";
    if (s[field] >= n) s[field] = n - 1;
    if (code === "ArrowLeft" || code === "KeyA") { s[field] = (s[field] + n - 1) % n; return null; }
    if (code === "ArrowRight" || code === "KeyD") { s[field] = (s[field] + 1) % n; return null; }
    const d = /^Digit([1-9])$/.exec(code);
    if (d && Number(d[1]) <= n) { s[field] = Number(d[1]) - 1; next(s); return null; }
    if (enter && (s.step !== "body" || ready(s))) next(s);
    return null;
  }
  // The line that chooses body `b`: `choose <name>`, ` female` for a woman.
  const chooseLine = (b) => `choose ${b.name}${formOf(b) === 1 ? " female" : ""}`;
  // What Start sends: the body, then its kit (`kit <n>`).
  // (the gun range: and the armour chosen, worn in place of the kit's
  // suit: the `outfit` line, for the player's body, 1)
  const startLines = (s) => (chosen(s) ? [chooseLine(chosen(s)), `kit ${s.kit}`, ...(s.range && armourOutfit(s) ? [`outfit 1 ${armourOutfit(s)}`] : [])] : []);
  // (slice 3) What kit `kit` looks like on lineup body `index`: its
  // armour's and its held weapons' cells (kind 6), drawn over the body.
  function look(s, index, kit, cells) {
    s.looks.set(`${index}:${kit}`, cells);
    s.views.delete(`${index}:${kit}`);
    s.drawn = false;
  }
  // The `kits` frame's names.
  function kits(s, names, guns = [], off = []) {
    if (!names.length) return;
    s.kits = names.slice();
    s.gunKits = new Set(guns);
    s.offKits = new Set(off);
    if (s.kit >= s.kits.length) s.kit = 0;
    fitKit(s);
    s.drawn = false;
  }
  // A kit's name as the screens show it.
  const kitName = (s, i) => { const n = s.kits[i] || `kit ${i + 1}`; return n[0].toUpperCase() + n.slice(1); };

  // The front view (the body faces +z, the viewer; its left, +x, on the
  // viewer's right): every exposed voxel at its body-space cell with its
  // drawn colour, lit from the front and above by its smooth normal and
  // darkened by its ambient occlusion, as the game draws it.
  function project(voxels, origins, look, over) {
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
    if (over && over.length) {
      // a kit's cells: in place of the body's cell where one is, each lit
      // by the open sides around it (no occlusion)
      const at = (x, y, z) => `${x},${y},${z}`;
      const mine = new Map();
      for (const c of over) {
        const o = origins[c.part] || [0, 0, 0];
        mine.set(at(o[0] + c.x, o[1] + c.y, o[2] + c.z), c.rgb);
      }
      const body = new Set();
      for (const v of voxels) { const o = origins[v.part] || [0, 0, 0]; body.add(at(o[0] + v.x, o[1] + v.y, o[2] + v.z)); }
      const kept = cells.filter((c) => !mine.has(at(c.x, c.y, c.z)));
      cells.length = 0; cells.push(...kept);
      const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      for (const [k, rgb] of mine) {
        const [x, y, z] = k.split(",").map(Number);
        const n = [0, 0, 0];
        let open = 0;
        for (const d of SIDES) {
          const q = at(x + d[0], y + d[1], z + d[2]);
          if (!mine.has(q) && !body.has(q)) { n[0] += d[0]; n[1] += d[1]; n[2] += d[2]; open++; }
        }
        if (!open) continue;
        const len = Math.hypot(n[0], n[1], n[2]) || 1;
        const lit = 0.42 + 0.58 * Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / len);
        cells.push({ x, y, z, rgb: rgb.map((c) => Math.min(255, Math.round(c * lit))) });
        lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x);
        lo[1] = Math.min(lo[1], y); hi[1] = Math.max(hi[1], y);
      }
    }
    cells.sort((a, b) => a.z - b.z);
    return { cells, lo, hi };
  }

  // (body cosmetics) A figure's front view with the chosen look: its skin
  // and eyes (a palette), its painted scalp and its grown hair, fitted
  // under what the kit wears on its head. `back`: seen from behind.
  function groomed(voxels, origins, look, figures, over, back) {
    const G = window.Groom, V = window.Voxels, base = G.rebase(origins);
    const world = (c) => { const o = base[c.part] || [0, 0, 0]; return { part: c.part, tissue: c.tissue, x: o[0] + c.x, y: o[1] + c.y, z: o[2] + c.z }; };
    const tpl = G.template(look, voxels.map(world), []);
    const set = V.create();
    for (const v of voxels) V.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state || 0, null, v.mark || 0);
    // (outfits) its outfit, left off what the kit wears, a helmet to the hair
    const O = window.Outfit, worn = (over || []).map(world);
    const dress = O ? O.fit(outfitTemplate(voxels, world, look), set, base, new Set(worn.map((c) => O.pieceOf(c.part, c.y)))) : { set: null, paint: new Map(), head: [] };
    const helmet = worn.filter((c) => c.part === 0).map((c) => [c.x, c.y, c.z]).concat(dress.head);
    const palette = G.palette(look, V.COLORS);
    const fit = G.fit(tpl, set, base, helmet, (palette || V.COLORS)[0]);
    const cellsOf = (vs) => (vs ? Array.from(vs.voxels.values()).map((v) => ({ part: v.part, x: v.x, y: v.y, z: v.z, rgb: v.rgb })) : []);
    const hair = cellsOf(fit.hair).concat(cellsOf(dress.set));
    const shade = { ...(V.look(figures) || {}), palette: palette || undefined, paint: dress.paint.size ? new Map([...fit.paint, ...dress.paint]) : fit.paint };
    if (!back) return project(voxels, origins, shade, hair.concat(over || []));
    // from behind: the body turned half round (x and z negated), drawn the same way
    const turn = (c) => ({ ...c, x: -c.x, z: -c.z });
    const o2 = origins.map((o) => (o ? [-o[0], o[1], -o[2]] : o));
    return project(voxels.map(turn), o2, shade && { ...shade, paint: turnPaint(shade.paint) }, hair.concat(over || []).map(turn));
  }
  // (outfits) an outfit's template, the last few kept (the front and back
  // views, and each kit's figure, are the same body in the same outfit)
  const outfitTemplates = new Map();
  function outfitTemplate(voxels, world, look) {
    const k = `${look.outfit}:${look.kit}:${look.dye}:${look.trim}`;
    const had = outfitTemplates.get(k);
    if (had && had.voxels === voxels) return had.tpl;
    const tpl = window.Outfit.template(look, voxels.map(world));
    if (outfitTemplates.size > 8) outfitTemplates.clear();
    outfitTemplates.set(k, { voxels, tpl });
    return tpl;
  }
  // a paint map's keys turned half round, as `groomed`'s back view turns the cells
  function turnPaint(paint) {
    const V = window.Voxels, out = new Map();
    for (const [k, rgb] of paint) {
      const z = (k % 256) - 128, y = (Math.floor(k / 256) % 256) - 128, x = (Math.floor(k / 65536) % 256) - 128, part = Math.floor(k / 16777216);
      out.set(V.key(part, -x, y, -z), rgb);
    }
    return out;
  }

  const api = { create, lineup, body, kits, kitsOffered, look, offered, ready, chosen, key, back, toMatch, chooseLine, startLines, kitName, project, groomed, lookCode, stepLook, rollLook, armourName, armourOutfit, armourOf, stepArmour, covers, KITS, STEPS, LOOK_ROWS, ARMOURS };
  if (typeof document === "undefined") return api;

  // (the sound pass, slice 6) the interface layer's sound `n` (Sound.ui),
  // when the page has the sound code; nothing in a test
  const uiSound = (n) => { try { if (typeof window !== "undefined" && window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* (never stops the page) */ } };
  const BLUE = "#0a4796";
  const SERIF = "Georgia,'Times New Roman',Times,serif";
  const BUTTON = `background:#fff;color:${BLUE};border:none;border-radius:3px;padding:7px 22px;font:600 15px ${SERIF};cursor:pointer;letter-spacing:0.02em;`;

  function mount(s, { onStart, onCancel }) {
    const root = document.createElement("div");
    root.style.cssText = `position:fixed;inset:0;z-index:25;display:none;background:${BLUE};color:#fff;` +
      `font:14px/1.4 ${SERIF};flex-direction:column;align-items:center;justify-content:center;user-select:none;`;
    const backButton = document.createElement("button");
    backButton.textContent = "← Back";
    backButton.style.cssText = BUTTON + "position:absolute;left:18px;top:16px;padding:5px 14px;font-size:13px;";
    const titleLink = document.createElement("a");
    titleLink.textContent = "Title";
    titleLink.href = "#";
    titleLink.style.cssText = "position:absolute;right:20px;top:20px;color:#fff;opacity:0.8;font-size:13px;";
    const heading = document.createElement("div");
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:18px;align-items:flex-end;justify-content:center;max-width:100vw;box-sizing:border-box;padding:0 12px;";
    const label = document.createElement("div");
    label.style.cssText = "margin-top:10px;font-size:16px;min-height:22px;";
    // (shellshock's modern armour) Armour ‹ name › under a guns kit's figures
    const armourBox = document.createElement("div");
    armourBox.style.cssText = "margin-top:12px;display:flex;align-items:center;gap:8px;font-size:15px;";
    const armourVal = document.createElement("div");
    armourVal.style.cssText = "min-width:150px;text-align:center;";
    const armourStep = (txt, d) => {
      const b = document.createElement("button");
      b.textContent = txt;
      b.style.cssText = BUTTON + "padding:1px 9px;font-size:14px;";
      b.addEventListener("click", (e) => { e.stopPropagation(); stepArmour(s, d); uiSound("click"); draw(s); });
      return b;
    };
    const armourTitle = document.createElement("div");
    armourTitle.textContent = "Armour";
    armourBox.append(armourTitle, armourStep("‹", -1), armourVal, armourStep("›", 1));
    const action = document.createElement("button");
    action.style.cssText = BUTTON + "margin-top:18px;";
    // (the gun range) the title's button there: the range, or back to the ring from it
    const rangeButton = document.createElement("button");
    rangeButton.style.cssText = BUTTON + "margin-top:10px;";
    // (beasts, slice 1) the title's button there: back to the ring
    const meadowButton = document.createElement("button");
    meadowButton.style.cssText = BUTTON + "margin-top:10px;";
    // (the tower greybox) a title button: the tower, or back to the ring from it
    const towerButton = document.createElement("button");
    towerButton.style.cssText = BUTTON + "margin-top:10px;";
    // (deathmatch, slice 3) the match's name line on its Start step
    const nameLine = document.createElement("input");
    nameLine.type = "text";
    nameLine.maxLength = 16;
    nameLine.placeholder = "your name (or one is drawn)";
    nameLine.style.cssText = `margin-top:14px;padding:6px 10px;border:none;border-radius:3px;font:15px ${SERIF};width:220px;text-align:center;color:${BLUE};`;
    const hint = document.createElement("div");
    hint.style.cssText = "position:absolute;left:0;right:0;bottom:14px;text-align:center;font-size:12px;opacity:0.6;";
    // (body cosmetics) the look's rows: ‹ name ›, and a Random button
    const lookBox = document.createElement("div");
    lookBox.style.cssText = "margin-top:14px;display:grid;grid-template-columns:auto auto auto auto;gap:4px 14px;align-items:center;"; // (outfits: two columns of rows)
    const lookRows = LOOK_ROWS.map(([field, name], i) => {
      const t = document.createElement("div");
      t.textContent = name;
      t.style.cssText = "text-align:right;font-size:14px;cursor:pointer;";
      const ctl = document.createElement("div");
      ctl.style.cssText = "display:flex;align-items:center;gap:6px;";
      const mk = (txt, d) => {
        const b = document.createElement("button");
        b.textContent = txt;
        b.style.cssText = BUTTON + "padding:1px 9px;font-size:14px;";
        b.addEventListener("click", (e) => { e.stopPropagation(); s.lookRow = i; stepLook(s, field, d); uiSound("click"); draw(s); });
        return b;
      };
      const val = document.createElement("div");
      val.style.cssText = "min-width:96px;text-align:center;font-size:14px;";
      ctl.append(mk("‹", -1), val, mk("›", 1));
      t.addEventListener("click", (e) => { e.stopPropagation(); s.lookRow = i; draw(s); });
      lookBox.append(t, ctl);
      return { field, t, val };
    });
    const randomButton = document.createElement("button");
    randomButton.textContent = "Random";
    randomButton.style.cssText = BUTTON + "margin-top:10px;padding:4px 16px;font-size:13px;";
    randomButton.addEventListener("click", (e) => { e.stopPropagation(); rollLook(s); uiSound("click"); draw(s); });
    root.append(backButton, titleLink, heading, row, label, armourBox, lookBox, randomButton, nameLine, action, rangeButton, meadowButton, towerButton, hint);
    document.body.appendChild(root);
    s.dom = { root, backButton, titleLink, heading, row, label, armourBox, armourVal, action, rangeButton, meadowButton, towerButton, nameLine, hint, lookBox, lookRows, randomButton, cols: [], step: null };
    s.onStart = onStart;
    s.onCancel = onCancel;
    const moved = (was) => uiSound(was !== `${s.step}:${s.sel}:${s.kit}` ? "click" : "refuse");
    const state = () => `${s.step}:${s.sel}:${s.kit}`;
    const go = (r, was) => {
      draw(s);
      if (r && r.cancel) { if (s.onCancel) s.onCancel(); return; }
      if (r && r.start) { uiSound("confirm"); if (s.onStart) s.onStart(); return; }
      if (STEPS.indexOf(s.step) > STEPS.indexOf(was.split(":")[0])) uiSound("confirm");
      else moved(was);
    };
    backButton.addEventListener("click", (e) => { e.stopPropagation(); const was = state(); go(back(s), was); });
    titleLink.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); const was = state(); s.step = "title"; s.drawn = false; go(null, was); });
    action.addEventListener("click", (e) => { e.stopPropagation(); const was = state(); go(key(s, "Enter"), was); });
    rangeButton.addEventListener("click", (e) => { e.stopPropagation(); const was = state(); go(key(s, "KeyG"), was); });
    meadowButton.addEventListener("click", (e) => { e.stopPropagation(); const was = state(); go(key(s, "KeyM"), was); });
    towerButton.addEventListener("click", (e) => { e.stopPropagation(); const was = state(); go(key(s, "KeyT"), was); });
    nameLine.addEventListener("input", () => { s.name = nameLine.value; });
    // keys while open are the screens' alone
    const keys = (e) => {
      if (!s.open) return;
      // (deathmatch, slice 3: typing a name: the line's own keys, but Enter starts and Esc goes back)
      if (e.target === nameLine && e.code !== "Enter" && e.code !== "NumpadEnter" && e.code !== "Escape") { e.stopImmediatePropagation(); return; }
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type !== "keydown" || e.repeat) return;
      const was = state();
      go(key(s, e.code), was);
    };
    window.addEventListener("keydown", keys, true);
    window.addEventListener("keyup", keys, true);
    // a resized window draws the figures anew at their new scale
    window.addEventListener("resize", () => { s.drawn = false; draw(s); });
  }

  // The figures a step shows: [{ key, body, kit }] (kit null: bare).
  function figures(s) {
    if (s.step === "body") return offered(s).map((b) => ({ key: `${b.index}`, body: b, kit: null }));
    const b = chosen(s);
    if (!b) return [];
    if (s.step === "look") return [{ key: `${b.index}:front`, body: b, kit: null }, { key: `${b.index}:back`, body: b, kit: null, back: true }];
    if (s.step === "kit") return kitsOffered(s).map((k) => ({ key: `${b.index}:${k}`, body: b, kit: k }));
    if (s.step === "start") return [{ key: `${b.index}:${s.kit}`, body: b, kit: s.kit }];
    return [];
  }
  // A figure's front view, made once.
  // (body cosmetics: after the body is chosen, in the chosen look)
  function view(s, f) {
    const kitCells = f.kit === null ? null : s.looks.get(f.key);
    if (s.step === "body" || !window.Groom) {
      if (!s.views.has(f.key)) s.views.set(f.key, project(f.body.voxels, s.origins, window.Voxels.look(f.body.figures), kitCells));
      return s.views.get(f.key);
    }
    // (shellshock's modern armour: a guns kit's figure in the armour chosen,
    // drawn as its outfit, in place of the kit's suit and gun)
    const dressed = f.kit !== null && armourOutfit(s);
    const k = `${f.key}:${lookCode(s)}:${dressed || ""}`;
    const look = dressed ? { ...groomOf(s), outfit: dressed, kit: "full" } : groomOf(s);
    if (!s.views.has(k)) s.views.set(k, groomed(f.body.voxels, s.origins, look, f.body.figures, dressed ? null : kitCells, !!f.back));
    return s.views.get(k);
  }

  function columns(s, figs) {
    const d = s.dom;
    d.row.textContent = "";
    d.cols = figs.map((f, i) => {
      const col = document.createElement("div");
      col.style.cssText = "display:flex;flex-direction:column;align-items:center;padding:8px 10px 6px;border-bottom:3px solid transparent;cursor:pointer;";
      const canvas = document.createElement("canvas");
      const name = document.createElement("div");
      name.style.cssText = "margin-top:8px;font-size:15px;white-space:nowrap;";
      col.append(canvas, name);
      if (s.step === "body" || s.step === "kit") {
        const field = s.step === "body" ? "sel" : "kit";
        const v = s.step === "kit" ? kitsOffered(s)[i] : i; // (shellshock: a kit column is its kit's own index)
        col.addEventListener("mouseenter", () => { if (s[field] !== v) { s[field] = v; draw(s); } });
        col.addEventListener("click", (e) => { e.stopPropagation(); s[field] = v; next(s); draw(s); uiSound("confirm"); });
      } else col.style.cursor = "default";
      d.row.appendChild(col);
      return { col, canvas, name };
    });
  }

  function paint(s, figs) {
    const d = s.dom, views = figs.map((f) => view(s, f));
    // one scale for all on the screen, so sizes compare; small: the
    // tallest fits 40% of the window's height, the row its width
    const tall = Math.max(...views.map((v) => v.hi[1] - v.lo[1] + 1));
    const wide = Math.max(...views.map((v) => v.hi[0] - v.lo[0] + 1));
    const each = (window.innerWidth - 40) / Math.max(2, figs.length) - 40;
    const px = Math.max(1, Math.floor(Math.min((window.innerHeight * 0.4) / (tall + 1), each / wide)));
    const floor = Math.min(...views.map((v) => v.lo[1]));
    views.forEach((v, i) => {
      const c = d.cols[i].canvas;
      c.width = wide * px; c.height = (tall + 1) * px;
      // (the page styles every canvas to fill the window: this one keeps its own size)
      c.style.cssText = `width:${c.width}px;height:${c.height}px;flex:none;display:block;image-rendering:pixelated;position:static;`;
      const g = c.getContext("2d");
      g.clearRect(0, 0, c.width, c.height);
      const cx = c.width / 2 - ((v.lo[0] + v.hi[0]) / 2) * px;
      for (const q of v.cells) {
        g.fillStyle = `rgb(${q.rgb[0]},${q.rgb[1]},${q.rgb[2]})`;
        g.fillRect(Math.round(cx + q.x * px - px / 2), Math.round((floor + tall - q.y) * px), px, px);
      }
    });
  }

  const HEADINGS = { title: "CLASH", body: "Select Body", look: "Choose a Look", kit: "Select Starting Class", start: "Start" };
  const HINTS = {
    title: "Enter: new game",
    body: "← → to look · 1 2 or Enter to choose · or click one · Esc: back",
    look: "↑ ↓ a row · ← → change it · R: random · Enter: choose · Esc: back",
    kit: "← → to look · a number or Enter to choose · or click one · Esc: back",
    armour: "← → a kit · ↑ ↓ its armour · a number or Enter to choose · Esc: back",
    start: "Enter: start · Esc: back",
  };
  // The title's picture put up on its step and taken down off it (Title).
  function pictured(s) {
    const d = s.dom, want = s.open && s.step === "title" && !s.range && !s.meadow && !!window.Title;
    if (want && !s.picture && !s.unpictured) {
      s.picture = window.Title.show(d.root);
      s.unpictured = !s.picture; // (not tried again)
    } else if (!want && s.picture) { window.Title.hide(s.picture); s.picture = null; d.root.style.background = BLUE; }
    const on = !!s.picture;
    d.root.style.alignItems = on ? "flex-start" : "center";
    d.root.style.paddingBottom = on ? "3vh" : "";
    d.root.style.paddingLeft = "";
    d.hint.style.textAlign = on ? "right" : "center";
    d.hint.style.right = on ? "20px" : "0";
    d.hint.style.opacity = on ? "0.8" : "0.6";
    d.root.style.boxSizing = "border-box";
    d.root.style.textShadow = on ? "0 1px 30px rgba(14,20,40,0.35)" : "";
  }
  // The words fitted to the open sky between the Tower and the window's
  // right edge, in its middle.
  function inTheSky(s) {
    const d = s.dom, w = window.innerWidth, left = window.Title.shot(w, window.innerHeight).left * w, room = w - left - Math.min(60, w * 0.04);
    let px = Math.min(170, 0.18 * window.innerHeight);
    const size = (v) => { d.heading.style.fontSize = `${v}px`; return d.heading.getBoundingClientRect().width; };
    let wide = size(px);
    if (wide > room) wide = size((px *= (room / wide) * 0.99));
    d.heading.style.marginBottom = `${Math.round(Math.max(14, px * 0.2))}px`;
    d.root.style.paddingLeft = `${Math.round(left + (room - wide) * 0.45)}px`;
    d.action.style.marginLeft = `${Math.round(px * 0.05)}px`; // (under the C's own edge)
  }
  function draw(s) {
    const d = s.dom;
    if (!d) return;
    pictured(s);
    if (!s.open) return;
    const figs = figures(s);
    if (d.step !== s.step || d.cols.length !== figs.length) { columns(s, figs); d.step = s.step; s.drawn = false; }
    const title = s.step === "title";
    d.heading.textContent = s.dm && s.step === "start" ? (s.guns ? "Shellshock" : "Deathmatch") : HEADINGS[s.step];
    d.heading.style.cssText = title
      ? "white-space:nowrap;font-size:min(22vw,150px);font-weight:700;letter-spacing:0.06em;line-height:1;margin-bottom:28px;"
      : "font-size:34px;font-weight:600;margin-bottom:26px;";
    d.backButton.style.display = title ? "none" : "";
    d.titleLink.style.display = title || s.trip ? "none" : "";
    d.row.style.display = figs.length ? "flex" : "none";
    const has = figs.length > 0 && figs.every((f) => f.body.voxels);
    if (!s.drawn && has && s.origins) { paint(s, figs); s.drawn = true; }
    const pick = s.step === "body" ? s.sel : s.step === "kit" ? kitsOffered(s).indexOf(s.kit) : -1;
    // (body cosmetics) the look's rows, shown on its step
    const looking = s.step === "look" && !!window.Groom;
    d.lookBox.style.display = looking ? "grid" : "none";
    d.randomButton.style.display = looking ? "" : "none";
    if (looking) {
      const g = groomOf(s);
      d.lookRows.forEach((r, i) => {
        r.val.textContent = g[r.field];
        r.t.style.opacity = i === s.lookRow ? "1" : "0.65";
        r.t.style.textDecoration = i === s.lookRow ? "underline" : "none";
      });
    }
    d.cols.forEach((c, i) => {
      const f = figs[i];
      c.name.textContent = s.step === "body" ? FORMS[formOf(f.body)] : s.step === "look" ? (f.back ? "Back" : "Front") : kitName(s, f.kit);
      c.name.style.display = s.step === "start" ? "none" : "";
      c.col.style.borderBottomColor = i === pick ? "#fff" : "transparent";
      c.name.style.opacity = pick < 0 || i === pick ? "1" : "0.65";
    });
    d.label.style.display = s.step === "start" ? "" : "none";
    d.label.textContent = s.step === "start" && chosen(s) ? `${FORMS[formOf(chosen(s))]} · ${kitName(s, s.kit)}${armoured(s) ? ` · ${armourName(s)}` : ""}` : "";
    d.armourBox.style.display = s.step === "kit" && armoured(s) ? "flex" : "none";
    d.armourVal.textContent = armourName(s);
    d.action.textContent = title ? "New Game" : s.step === "start" ? (s.dm ? (s.guns ? "Join Shellshock" : "Join the Deathmatch") : "Start") : "Choose";
    d.rangeButton.textContent = s.range ? "Back to the Title" : "Gun Range";
    d.rangeButton.title = s.range ? "the melee ring" : "the long lane: gunfights from cover, the loop of the ring";
    d.rangeButton.style.display = title && s.range ? "" : "none"; // (the Shooting Gallery is found in the town)
    d.meadowButton.style.display = title && s.meadow ? "" : "none";
    d.towerButton.style.display = "none"; // (the Tower is New Game now)
    d.towerButton.textContent = "The Tower";
    d.towerButton.title = "the town and the tower's floors, to walk; a bout waits in the Pit";
    d.meadowButton.textContent = "Back to the Title";
    d.nameLine.style.display = s.step === "start" && s.dm ? "" : "none";
    if (d.nameLine.value !== s.name && document.activeElement !== d.nameLine) d.nameLine.value = s.name;
    d.action.style.display = s.step === "body" && !ready(s) ? "none" : "";
    d.hint.textContent = s.step === "body" && !ready(s) ? "bringing the bodies…" : s.range && title ? "Enter: a new run on the range · G: back to the title" : s.meadow && title ? "Enter: walk into the meadow · M: back to the title" : s.tower && title ? "Enter: walk into the town · L flies, PageUp/PageDown jump a floor" : s.step === "kit" && armoured(s) ? HINTS.armour : HINTS[s.step];
    if (s.range && title) d.heading.textContent = "THE RANGE";
    if (s.meadow && title) d.heading.textContent = "THE MEADOW";
    if (s.tower && title) d.heading.textContent = "THE TOWER";
    d.action.style.marginLeft = "";
    if (s.picture) inTheSky(s);
  }

  function setOpen(s, open, origins) {
    s.open = !!open;
    if (s.trip) { s.trip = false; s.dm = false; s.guns = false; fitKit(s); } // (over: the town's own screens are not a match's)
    if (s.open) { s.step = "title"; s.drawn = false; }
    if (origins) s.origins = origins;
    if (!s.dom) return;
    s.dom.root.style.display = s.open ? "flex" : "none";
    if (s.open) {
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      draw(s);
    } else pictured(s);
  }

  return { ...api, mount, draw, setOpen };
})();
