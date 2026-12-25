// The weapon lab, slice 2 (docs/superpowers/specs/2026-12-07-weapon-lab-design.md,
// sections 7 to 9): a page of its own at /lab where a weapon is built
// voxel by voxel, read, saved, exported and tried in the arena.
//
// Every action is a line of the lab's command language, run by `run`:
// every click, button and field sends one, and the console at the foot of
// the page shows it and what it answered. Typing a line there does what the
// button does. Agents drive the same page: `window.Lab.run(line)` runs a
// line (or a whole script, one line after another, stopping at the first
// refusal) and resolves to what it printed. `help` lists the commands.
//
// The design is kept here as the weapon file's parts (docs/weapon-format.md);
// the server derives everything else (/lab/readout) and keeps saved designs
// (/lab/save). Plain JS and WebGL2, no build step, like the game's page.
//
// The flail, slice 5: a version 2 file (`part`, `chain`) opens too. The
// held part is the design's voxels, edited as any weapon's; the head and
// the chain are kept as the file gave them and written back, and drawn
// hanging from the chain's fixing (`hanging`). Loaded with no page (a
// test), only the file's reader and writer are set up, as `LabFile`.
(() => {
  "use strict";
  const VOXEL_MM = 20;

  // ---------------------------------------------------------------------
  // The design
  const blank = (name = "my-weapon") => ({
    name,
    template: "sword",
    zones: [{ name: "blade", contact: "edged", pointed: false, soft: false, spikes: 0, pierce: 1000, area: null, reach: null }],
    voxels: new Map(), // "x,y,z" → { x, y, z, material, fill, purpose, zone, rgb }
    // (version 2, the flail) the held part's name, the head's voxels (as
    // the voxels), and the chain { from, to, links, length, material, grams }
    part: null,
    head: new Map(),
    chain: null,
  });
  const key = (x, y, z) => `${x},${y},${z}`;
  const state = {
    design: blank(),
    list: { templates: [], purposes: [], materials: [], designs: [], weapons: [] },
    materials: new Map(), // key → { row, rgb }
    brush: { material: "steel", fill: 20, purpose: "plain", zone: "-" },
    mirror: { x: false, z: false },
    tool: "add",
    view: "look",
    camera: { yaw: 0.6, pitch: 0.35, dist: 60, target: [0, 10, 0] },
    readout: null,
    bench: null,
    refusal: null,
    hover: null,
    framed: false,
  };

  const USUAL_AREA = { edged: 45, blunt: 1900, piercing: 1900 };

  function hexRgb(h) {
    const v = parseInt(h, 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  const rgbHex = (c) => c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  function brushRgb(material, purpose) {
    const m = state.materials.get(material);
    const c = m ? hexRgb(m.rgb) : [160, 150, 130];
    return purpose === "edge" || purpose === "point" ? c.map((v) => v + (255 - v) * 0.3) : c;
  }

  // The materials a weapon's metal can be recast in, and how one compares
  // with steel.
  const metals = () => [...state.materials].filter(([, m]) => m.metal).map(([k]) => k);
  function about(key) {
    const row = (k) => (state.materials.get(k)?.row || "").split(" ").map(Number);
    const m = row(key), s = row("steel"), pm = (i) => Math.round((100 * m[i]) / s[i]);
    return `against steel: weight ${pm(0)}%, hardness ${pm(1)}%, keenness ${pm(6)}%`;
  }

  // The design as a weapon file (version 2 when it has a head on a chain).
  const text = () => writeText(state.design, state.materials);
  function writeText(d, materials) {
    const two = !!d.chain;
    const out = [`clash-weapon ${two ? 2 : 1}`, `name ${d.name}`, `voxel_mm ${VOXEL_MM}`, `template ${d.template}`];
    const all = [...d.voxels.values(), ...(two ? d.head.values() : [])].map((v) => v.material);
    if (two) all.push(d.chain.material);
    const used = [...new Set(all)].sort();
    for (const m of used) {
      const row = materials.get(m);
      out.push(`material ${m} ${row ? row.row : "?"}`);
    }
    for (const z of d.zones) {
      let line = `zone ${z.name} ${z.contact}`;
      if (z.pointed) line += " pointed";
      if (z.soft) line += " soft";
      if (z.spikes) line += ` spikes ${z.spikes}`;
      if (z.pierce !== 1000) line += ` pierce ${z.pierce}`;
      if (z.area !== null && z.area !== USUAL_AREA[z.contact]) line += ` area ${z.area}`;
      if (z.reach !== null) line += ` reach ${z.reach}`;
      out.push(line);
    }
    const voxels = (m) => {
      const vs = [...m.values()].sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z);
      for (const v of vs) out.push(`voxel ${v.x} ${v.y} ${v.z} ${v.material} ${v.fill} ${v.purpose} ${v.zone} ${rgbHex(v.rgb)}`);
    };
    if (two) out.push(`part ${d.part || "haft"}`);
    voxels(d.voxels);
    if (two) {
      const c = d.chain;
      out.push("part head");
      voxels(d.head);
      out.push(`chain ${d.part || "haft"} ${c.from.join(" ")} head ${c.to.join(" ")} links ${c.links} length ${c.length} ${c.material} ${c.grams}`);
    }
    return out.join("\n") + "\n";
  }

  // A weapon file read into a design (the server checks it; this only
  // reads its words).
  function readText(t) {
    const d = { name: "my-weapon", template: "sword", zones: [], voxels: new Map(), part: null, head: new Map(), chain: null };
    let magic = false, version = 1, into = d.voxels;
    for (const [n, raw] of t.split("\n").entries()) {
      const line = raw.split("#")[0].trim();
      if (!line) continue;
      const w = line.split(/\s+/);
      if (!magic) {
        if (w[0] !== "clash-weapon" || (w[1] !== "1" && w[1] !== "2")) throw new Error(`line ${n + 1}: the first line must be \`clash-weapon 1\` (or 2)`);
        version = Number(w[1]);
        magic = true;
        continue;
      }
      if (version >= 2 && w[0] === "part") {
        if (!d.part) d.part = w[1];
        else if (w[1] === "head") into = d.head;
        else throw new Error(`line ${n + 1}: the second part is the head: \`part head\``);
        continue;
      }
      if (version >= 2 && w[0] === "chain") {
        // chain <part> x y z head x y z links N length MM <material> <grams>
        if (w.length !== 15 || w[5] !== "head" || w[9] !== "links" || w[11] !== "length") throw new Error(`line ${n + 1}: a chain is \`chain <part> x y z head x y z links N length MM <material> <grams>\``);
        d.chain = { from: w.slice(2, 5).map(Number), to: w.slice(6, 9).map(Number), links: Number(w[10]), length: Number(w[12]), material: w[13], grams: Number(w[14]) };
        continue;
      }
      if (w[0] === "name") d.name = w[1];
      else if (w[0] === "template") d.template = w[1];
      else if (w[0] === "voxel_mm" || w[0] === "material") continue;
      else if (w[0] === "zone") d.zones.push(zoneOf(w.slice(1), n + 1));
      else if (w[0] === "voxel") {
        const [x, y, z] = w.slice(1, 4).map(Number), material = w[4];
        const rgb = w[8] && w[8] !== "-" ? hexRgb(w[8]) : brushRgb(material, w[6]);
        into.set(key(x, y, z), { x, y, z, material, fill: Number(w[5]), purpose: w[6], zone: w[7], rgb });
      } else throw new Error(`line ${n + 1}: not understood: ${line}`);
    }
    if (!magic) throw new Error("empty: the first line must be `clash-weapon 1`");
    return d;
  }

  function zoneOf(w, at) {
    const [name, contact, ...flags] = w;
    if (!name || !["edged", "blunt", "piercing"].includes(contact)) throw new Error(`${at ? `line ${at}: ` : ""}a zone is \`<name> <edged|blunt|piercing> [pointed] [soft] [spikes N] [pierce N] [area N] [reach N]\``);
    const z = { name, contact, pointed: false, soft: false, spikes: 0, pierce: 1000, area: null, reach: null };
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i];
      if (f === "pointed") z.pointed = true;
      else if (f === "soft") z.soft = true;
      else if (f === "spikes" || f === "pierce" || f === "area" || f === "reach") {
        const v = Number(flags[++i]);
        if (!Number.isFinite(v)) throw new Error(`${f} wants a number after it`);
        z[f] = v;
      } else throw new Error(`no such zone flag: ${f}`);
    }
    return z;
  }

  // (no page: a test reads and writes files, and nothing else is set up)
  if (typeof document === "undefined") {
    globalThis.LabFile = { readText, writeText };
    return;
  }

  // ---------------------------------------------------------------------
  // Commands
  const ints = (w, n, what) => {
    const v = w.slice(0, n).map(Number);
    if (v.length < n || v.some((x) => !Number.isInteger(x))) throw new Error(`${what} wants ${n} whole numbers`);
    return v;
  };
  // The places a mirror makes of one (x mirrored about the weapon's middle,
  // between x = -1 and x = 0, as the game's models are; z about z = 0).
  function mirrored(x, y, z) {
    const out = [[x, y, z]];
    if (state.mirror.x) for (const [a, b, c] of [...out]) out.push([-1 - a, b, c]);
    if (state.mirror.z) for (const [a, b, c] of [...out]) out.push([a, b, -c]);
    return [...new Map(out.map((p) => [key(...p), p])).values()];
  }
  function voxelFrom(x, y, z, w) {
    const b = state.brush;
    const material = w[0] || b.material, fill = w[1] !== undefined ? Number(w[1]) : b.fill, purpose = w[2] || b.purpose, zone = w[3] || b.zone;
    if (!state.materials.has(material)) throw new Error(`no material ${material} (one of ${[...state.materials.keys()].join(", ")})`);
    if (!Number.isInteger(fill) || fill < 1 || fill > VOXEL_MM) throw new Error(`a fill is 1..${VOXEL_MM} mm, not ${w[1]}`);
    if (!state.list.purposes.includes(purpose)) throw new Error(`no purpose ${purpose} (one of ${state.list.purposes.join(", ")})`);
    if (zone !== "-" && !state.design.zones.some((q) => q.name === zone)) throw new Error(`no zone ${zone}: add it with zone-add`);
    const rgb = w[4] && w[4] !== "-" ? hexRgb(w[4]) : brushRgb(material, purpose);
    return { x, y, z, material, fill, purpose, zone: purpose === "grip" ? "-" : zone, rgb };
  }
  function boxOf(w, what) {
    const [x0, y0, z0, x1, y1, z1] = ints(w, 6, what);
    const out = [];
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) out.push([x, y, z]);
    if (out.length > 20000) throw new Error("a box of more than 20000 voxels");
    return out;
  }
  function paintOne(v) {
    const b = state.brush;
    v.material = b.material;
    v.fill = b.fill;
    v.purpose = b.purpose;
    v.zone = b.purpose === "grip" ? "-" : b.zone;
    v.rgb = brushRgb(v.material, v.purpose);
  }

  const HELP = [
    "new [name]                      a blank design",
    "open <weapon or design>         start from an existing weapon or a saved design",
    "import                          (then the file's lines) read a weapon file; a pasted file starting `clash-weapon 1` works too",
    "text                            print the design as a weapon file",
    "name <name> | template <" + "template>",
    "material <m> | fill <1..20> | purpose <p> | zone <z or ->     set the brush",
    "zone-add <name> <edged|blunt|piercing> [pointed] [soft] [spikes N] [pierce N] [area N] [reach N]",
    "zone-set <name> ... | zone-del <name>",
    "set x y z [material fill purpose zone rgb]     a voxel (the brush where left out)",
    "clear x y z | paint x y z       remove a voxel; give one the brush",
    "recast <metal or wood>          all its metal made of another; wood makes it a practice weapon, thick and with no edge",
    "box x0 y0 z0 x1 y1 z1 | clearbox ... | paintbox ...",
    "mirror <x|z> <on|off>           x mirrors about the weapon's middle; z across its flat",
    "edges <zone> [both|+x|-x]       the outermost voxels of each of its rows made edges, the rest plain",
    "tool <add|remove|paint> | view <look|purpose|zone|material>",
    "readout | save | export | try   read it; keep it; download it; save it and take it into the arena",
    "test [target] [attack] [place] [cut|stab|spun] [strength‰]   one blow on a still target (body, a suit, stone, post); what it did to the target and the weapon (spun: a flail's head at the fastest a full spin gives)",
    "list | frame | camera <yaw> <pitch> <dist> | help",
  ].join("\n");

  async function command(line) {
    const w = line.trim().split(/\s+/), [verb, ...rest] = w, d = state.design;
    switch (verb) {
      case "help": return HELP;
      case "new": state.design = blank(rest[0]); state.framed = false; changed(); return `a blank design, ${state.design.name}`;
      case "open": {
        if (!rest[0]) throw new Error("open <weapon or design>");
        const r = await fetch(`/lab/open?weapon=${encodeURIComponent(rest[0])}`);
        if (!r.ok) throw new Error(`no weapon or design ${rest[0]} to open (list names them)`);
        state.design = readText(await r.text());
        state.framed = false;
        changed();
        return `opened ${rest[0]} as ${state.design.name}: ${state.design.voxels.size} voxels`;
      }
      case "text": return text().trimEnd();
      case "name":
        if (!/^[A-Za-z0-9-]+$/.test(rest[0] || "")) throw new Error("a name is letters, digits and -");
        d.name = rest[0]; changed(); return `named ${d.name}`;
      case "template":
        if (!state.list.templates.includes(rest[0])) throw new Error(`no template ${rest[0]} (one of ${state.list.templates.join(", ")})`);
        d.template = rest[0]; changed(); return `template ${d.template}`;
      case "material":
        if (!state.materials.has(rest[0])) throw new Error(`no material ${rest[0]} (one of ${[...state.materials.keys()].join(", ")})`);
        state.brush.material = rest[0]; ui(); return `brush material ${rest[0]}`;
      case "fill": {
        const f = Number(rest[0]);
        if (!Number.isInteger(f) || f < 1 || f > VOXEL_MM) throw new Error(`a fill is 1..${VOXEL_MM} mm`);
        state.brush.fill = f; ui(); return `brush fill ${f} mm`;
      }
      case "purpose":
        if (!state.list.purposes.includes(rest[0])) throw new Error(`no purpose ${rest[0]} (one of ${state.list.purposes.join(", ")})`);
        state.brush.purpose = rest[0]; ui(); return `brush purpose ${rest[0]}`;
      case "zone":
        if (rest[0] !== "-" && !d.zones.some((z) => z.name === rest[0])) throw new Error(`no zone ${rest[0]}: add it with zone-add`);
        state.brush.zone = rest[0]; ui(); return `brush zone ${rest[0]}`;
      case "zone-add": case "zone-set": {
        const z = zoneOf(rest), at = d.zones.findIndex((q) => q.name === z.name);
        if (verb === "zone-add" && at >= 0) throw new Error(`zone ${z.name} is there: zone-set changes it`);
        if (verb === "zone-set" && at < 0) throw new Error(`no zone ${z.name}`);
        if (at >= 0) d.zones[at] = z; else d.zones.push(z);
        changed(); return `zone ${z.name} ${z.contact}`;
      }
      case "zone-del": {
        const at = d.zones.findIndex((q) => q.name === rest[0]);
        if (at < 0) throw new Error(`no zone ${rest[0]}`);
        d.zones.splice(at, 1);
        for (const v of d.voxels.values()) if (v.zone === rest[0]) v.zone = "-";
        if (state.brush.zone === rest[0]) state.brush.zone = "-";
        changed(); return `zone ${rest[0]} removed; its voxels in none`;
      }
      case "set": {
        const [x, y, z] = ints(rest, 3, "set");
        const v = voxelFrom(x, y, z, rest.slice(3));
        const ps = mirrored(x, y, z);
        for (const [a, b, c] of ps) d.voxels.set(key(a, b, c), { ...v, x: a, y: b, z: c });
        changed(); return `${ps.length} set`;
      }
      case "clear": {
        const [x, y, z] = ints(rest, 3, "clear");
        let n = 0;
        for (const p of mirrored(x, y, z)) n += d.voxels.delete(key(...p)) ? 1 : 0;
        changed(); return `${n} cleared`;
      }
      case "paint": {
        const [x, y, z] = ints(rest, 3, "paint");
        let n = 0;
        voxelFrom(0, 0, 0, []); // (the brush checked)
        for (const p of mirrored(x, y, z)) { const v = d.voxels.get(key(...p)); if (v) { paintOne(v); n++; } }
        changed(); return `${n} painted`;
      }
      case "box": case "clearbox": case "paintbox": {
        const cells = boxOf(rest, verb);
        const v = verb === "box" ? voxelFrom(0, 0, 0, rest.slice(6)) : null;
        if (verb === "paintbox") voxelFrom(0, 0, 0, []);
        let n = 0;
        for (const [x, y, z] of cells)
          for (const p of mirrored(x, y, z)) {
            const k = key(...p);
            if (verb === "box") { d.voxels.set(k, { ...v, x: p[0], y: p[1], z: p[2] }); n++; }
            else if (verb === "clearbox") n += d.voxels.delete(k) ? 1 : 0;
            else if (d.voxels.has(k)) { paintOne(d.voxels.get(k)); n++; }
          }
        changed(); return `${n} ${verb === "box" ? "set" : verb === "clearbox" ? "cleared" : "painted"}`;
      }
      case "mirror": {
        if (!["x", "z"].includes(rest[0]) || !["on", "off"].includes(rest[1])) throw new Error("mirror <x|z> <on|off>");
        state.mirror[rest[0]] = rest[1] === "on"; ui(); return `mirror ${rest[0]} ${rest[1]}`;
      }
      case "recast": {
        const to = rest[0], m = state.materials.get(to);
        if (!m || !(m.metal || to === "wood")) throw new Error(`recast <${[...metals(), "wood"].join("|")}>`);
        const all = [...d.voxels.values(), ...(d.head ? d.head.values() : [])];
        const mine = all.filter((v) => state.materials.get(v.material)?.metal);
        if (!mine.length) throw new Error("no metal in this design to recast");
        const zones = new Set(), light = (c) => c[0] + c[1] + c[2], old = (v) => light(hexRgb(state.materials.get(v.material).rgb));
        for (const v of mine) {
          // (its shading kept; a fitting of another colour, gilt, keeps that)
          if (to === "wood" || Math.max(...v.rgb) - Math.min(...v.rgb) <= 40 || rgbHex(v.rgb) === rgbHex(brushRgb(v.material, v.purpose))) {
            const share = Math.max(0.55, Math.min(1.25, light(v.rgb) / Math.max(1, old(v))));
            v.rgb = hexRgb(m.rgb).map((c) => Math.min(255, Math.round(c * share)));
          }
          v.material = to;
          if (to !== "wood") continue;
          v.fill = Math.min(VOXEL_MM, Math.max(10, v.fill * 4));
          if (v.purpose === "edge" || v.purpose === "point") v.purpose = "face";
          if (v.zone !== "-") zones.add(v.zone);
        }
        for (const z of d.zones) if (zones.has(z.name)) Object.assign(z, { contact: "blunt", pointed: false, spikes: 0, pierce: 1000, area: USUAL_AREA.blunt });
        if (d.chain && state.materials.get(d.chain.material)?.metal && m.metal) {
          const weighs = (k) => Number(state.materials.get(k).row.split(" ")[0]);
          d.chain.grams = Math.max(1, Math.round(d.chain.grams * weighs(to) / weighs(d.chain.material)));
          d.chain.material = to;
        }
        state.brush.material = to;
        changed(); return `${mine.length} voxels recast in ${to}`;
      }
      case "edges": {
        const zone = rest[0], side = rest[1] || "both";
        if (!d.zones.some((z) => z.name === zone)) throw new Error(`no zone ${zone}`);
        if (!["both", "+x", "-x"].includes(side)) throw new Error("edges <zone> [both|+x|-x]");
        const rows = new Map();
        for (const v of d.voxels.values()) if (v.zone === zone) (rows.get(v.y) || rows.set(v.y, []).get(v.y)).push(v);
        let n = 0;
        for (const vs of rows.values()) {
          const lo = Math.min(...vs.map((v) => v.x)), hi = Math.max(...vs.map((v) => v.x));
          for (const v of vs) {
            const edge = (side !== "-x" && v.x === hi) || (side !== "+x" && v.x === lo);
            const p = edge ? "edge" : "plain";
            if (v.purpose !== p && (v.purpose === "edge" || v.purpose === "plain")) { v.purpose = p; v.rgb = brushRgb(v.material, p); n++; }
          }
        }
        changed(); return `${n} voxels of ${zone} changed`;
      }
      case "tool":
        if (!["add", "remove", "paint"].includes(rest[0])) throw new Error("tool <add|remove|paint>");
        state.tool = rest[0]; ui(); return `tool ${rest[0]}`;
      case "view":
        if (!["look", "purpose", "zone", "material"].includes(rest[0])) throw new Error("view <look|purpose|zone|material>");
        state.view = rest[0]; draw(); ui(); return `view ${rest[0]}`;
      case "camera": {
        const [yaw, pitch, dist] = rest.map(Number);
        if (![yaw, pitch, dist].every(Number.isFinite)) throw new Error("camera <yaw> <pitch> <dist> (radians, radians, voxels)");
        Object.assign(state.camera, { yaw, pitch, dist }); draw(); return "camera set";
      }
      case "frame": state.framed = false; draw(); return "framed";
      case "list":
        await loadList();
        return [`templates: ${state.list.templates.join(", ")}`, `designs: ${state.list.designs.join(", ") || "none"}`, `weapons to open: ${state.list.weapons.join(", ")}`, `materials: ${[...state.materials.keys()].join(", ")}`].join("\n");
      case "readout": {
        const r = await readout(false);
        return describe(r);
      }
      case "test": {
        const t = { target: "", attack: "", place: "", way: "", strength: "" };
        for (const w of rest) {
          if (state.list.targets.includes(w)) t.target = w;
          else if (state.list.places.includes(w)) t.place = w;
          else if (w === "cut" || w === "stab" || w === "spun") t.way = w;
          else if (/^\d+$/.test(w)) t.strength = w;
          else t.attack = w;
        }
        const extra = Object.entries(t).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("");
        const r = await post("/lab/bench", extra);
        benchSound(t, r); // (the sound pass, slice 6)
        state.bench = r.lines.join("\n"); side();
        return state.bench;
      }
      case "save": {
        const r = await post("/lab/save");
        state.readout = r; state.refusal = null; side();
        await loadList();
        return `saved ${d.name}\n${describe(r)}`;
      }
      case "export": {
        const t = text(), a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([t], { type: "text/plain" }));
        a.download = `${d.name}.txt`;
        document.body.appendChild(a); a.click(); a.remove();
        return t.trimEnd();
      }
      case "try": {
        await command("save");
        window.open(`/?lab=${encodeURIComponent(d.name)}`, "_blank");
        return `saved ${d.name}; the arena opens in a new tab with it in the player's right hand (or use the \` menu there)`;
      }
      default: throw new Error(`no command ${verb} (help lists them)`);
    }
  }

  // (the sound pass, slice 6) The test bench's strike heard by what it did
  // (the page now carries the game's sound code, sound-events.js and
  // sound.js, before this file): on stone or the timber post a weapon's
  // impact on that matter, by the strike's speed and whether the post was
  // marked; on a body (bare or armoured) a blow from its figures: the force,
  // what of the armour was cut or dented (none: it turned the blow), the
  // voxels cut and crushed as flesh, and bone where a bone broke. Played
  // centred, as the listener's own bench.
  function benchSound(t, r) {
    const S = window.Sound, E = window.SoundEvents;
    if (!S || !E || !r) return;
    try {
      const at = [0, 1.2, -1.5], d = state.design, count = new Map();
      for (const v of d.voxels.values()) count.set(v.material, (count.get(v.material) || 0) + 1);
      let own = null, most = 0;
      for (const [m, n] of count) if (n > most) [own, most] = [m, n];
      const weight = state.readout && Number.isFinite(state.readout.weight_g) ? state.readout.weight_g : null;
      const target = t.target || "body", strength = Number(t.strength) > 0 ? Number(t.strength) / 1000 : 1;
      if (target === "stone" || target === "post") {
        const marked = target === "post" && r.post_now !== r.post_was;
        S.play(E.describe("impact", at, 1, 0, { material: target === "post" ? "timber" : "stone", own, weight, speed: (t.way === "stab" ? 6 : 10) * strength, stuck: marked && t.way === "stab", surface: "wall" }), null);
        return;
      }
      const armour = { cloth: "cloth", mail: "mail", "light-plate": "plate", "heavy-plate": "plate" }[target] || null;
      const removed = r.removed | 0, crushed = r.crushed | 0, bone = Math.min(removed, (r.breaks | 0) * 6);
      const soft = Math.max(0, removed - bone);
      const tissue = { skin: Math.round(soft * 0.15), fat: Math.round(soft * 0.15), muscle: soft - 2 * Math.round(soft * 0.15), bone, nerve: 0, organ: 0, armor: 0, crushed, crushedBone: (r.breaks | 0) > 0 ? Math.min(crushed, 6) : 0, removed };
      const contact = t.way === "stab" ? "point" : null;
      S.play(E.describe("blow", at, 1, 0, { material: own, weight, momentum: r.force, contact, blunt: false, tissue, armour, heavy: target === "heavy-plate",
        armourCut: r.armour_gone | 0, dent: r.armour_marked | 0, glance: !!armour && !(r.armour_gone > 0) && !(r.armour_marked > 0) && removed + crushed === 0, stopped: r.stopped_pm >= 0 }), null);
    } catch (e) {
      console.warn("bench sound:", e.message);
    }
  }
  async function post(path, extra = "") {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `text=${encodeURIComponent(text())}${extra}` });
    const body = await r.text();
    if (!r.ok) throw new Error(body.trim());
    return JSON.parse(body);
  }
  async function readout(quiet) {
    try {
      const r = await post("/lab/readout");
      state.readout = r; state.refusal = null; side();
      return r;
    } catch (e) {
      state.refusal = e.message; side();
      if (!quiet) throw e;
      return null;
    }
  }
  function describe(r) {
    if (!r) return "";
    const lines = [
      `${r.name}: ${r.voxels} voxels, ${(r.weight_g / 1000).toFixed(2)} kg, balance ${r.balance_mm} mm from the hand, turning ${(r.turn_g_mm2 / 1e9).toFixed(3)} kg·m²`,
      `grip ${r.grip_mm} mm, reach ${r.length_mm} mm, ${r.hands === 2 ? "two hands" : "one hand"}, template ${r.template} (borrows the ${r.borrows}'s handling), driven as ${r.driven}`,
    ];
    for (const z of r.zones) lines.push(`zone ${z.name}: ${z.contact}${z.pointed ? ", pointed" : ""}, ${z.from_mm}..${z.to_mm} mm, half thickness ${z.half_thickness_mm} mm, area ${z.area}`);
    for (const w of r.warnings || []) lines.push(`warning: ${w}`);
    for (const b of r.blows) {
      const f = (a) => (a ? `force ${a.force}, ${a.windup_ms}/${a.active_ms}/${a.recover_ms} ms` : "none");
      lines.push(`${b.attack}: ${f(b.design)}  (the ${r.borrows}: ${f(b.template)})`);
    }
    // (the flail, slice 5: the head, the chain, the reach, the spin)
    if (r.flail) {
      const f = r.flail;
      lines.push(`head ${(f.head_g / 1000).toFixed(2)} kg on a chain of ${f.chain_mm} mm (${f.links} links, ${(f.chain_g / 1000).toFixed(2)} kg)`);
      lines.push(`reach at full stretch ${f.reach_mm} mm (the hand to the head's far side)`);
      lines.push(`fastest spun head: ${f.spun.map((s) => `${s.build} ${(s.mm_s / 1000).toFixed(1)} m/s`).join(", ")}`);
    }
    return lines.join("\n");
  }

  // Run one line, or a script of many (a weapon file is imported whole).
  async function run(input) {
    const src = String(input);
    const trimmed = src.trim();
    if (trimmed.startsWith("clash-weapon") || trimmed.startsWith("import")) {
      const t = trimmed.startsWith("import") ? trimmed.slice(6).trim() : trimmed;
      echo("import", "in");
      try {
        state.design = readText(t);
        state.framed = false;
        changed();
        const out = `imported ${state.design.name}: ${state.design.voxels.size} voxels`;
        echo(out, "out");
        return out;
      } catch (e) {
        echo(e.message, "err");
        throw e;
      }
    }
    const outs = [];
    for (const line of src.split("\n")) {
      const l = line.split("#")[0].trim();
      if (!l) continue;
      echo(l, "in");
      try {
        const out = await command(l);
        if (out) echo(out, "out");
        outs.push(out);
      } catch (e) {
        echo(e.message, "err");
        throw new Error(`${l}: ${e.message}`);
      }
    }
    // (a script, or a new design: framed whole again)
    if (outs.length > 1) { state.framed = false; draw(); }
    return outs.join("\n");
  }

  let readTimer = null;
  function changed() {
    state.bench = null;
    draw();
    ui();
    clearTimeout(readTimer);
    readTimer = setTimeout(() => readout(true), 250);
  }

  async function loadList() {
    const r = await fetch("/lab/list");
    state.list = await r.json();
    state.materials = new Map(state.list.materials.map((m) => [m.key, { row: m.row, rgb: m.rgb, metal: m.metal }]));
    ui();
  }

  // ---------------------------------------------------------------------
  // The page
  const css = (el, s) => ((el.style.cssText = s), el);
  const el = (tag, s = "", t) => { const e = css(document.createElement(tag), s); if (t !== undefined) e.textContent = t; return e; };
  const canvas = el("canvas", "position:fixed;left:300px;top:0;right:0;bottom:170px;width:calc(100vw - 300px);height:calc(100vh - 170px);display:block;cursor:crosshair");
  const sideEl = el("div", "position:fixed;left:0;top:0;bottom:170px;width:300px;overflow:auto;background:#1c2027;border-right:1px solid #333a44;padding:10px;box-sizing:border-box");
  const consoleEl = el("div", "position:fixed;left:0;right:0;bottom:0;height:170px;background:#101317;border-top:1px solid #333a44;display:flex;flex-direction:column;font:12px ui-monospace,Menlo,monospace");
  const logEl = el("div", "flex:1;overflow:auto;padding:6px 10px;white-space:pre-wrap");
  const inputEl = el("input", "border:0;border-top:1px solid #333a44;background:#0c0e11;color:#e8eaed;padding:7px 10px;font:inherit;outline:none");
  inputEl.placeholder = "a command (help lists them); Enter runs it";
  consoleEl.append(logEl, inputEl);
  const controls = el("div"), sheet = el("div", "margin-top:10px;font:12px ui-monospace,Menlo,monospace;white-space:pre-wrap;line-height:1.45");
  sideEl.append(el("div", "font-weight:600;font-size:15px;margin-bottom:8px", "Weapon lab"), controls, sheet);
  document.body.append(canvas, sideEl, consoleEl);

  function echo(text, kind) {
    const colour = { in: "#8ab4f8", out: "#cfd3d8", err: "#f28b82" }[kind];
    const line = el("div", `color:${colour}`, kind === "in" ? `> ${text}` : text);
    logEl.appendChild(line);
    while (logEl.childNodes.length > 400) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }
  const send = (line) => run(line).catch(() => {});
  const history = [];
  let hi = 0;
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && inputEl.value.trim()) { history.push(inputEl.value); hi = history.length; send(inputEl.value); inputEl.value = ""; }
    else if (e.key === "ArrowUp" && hi > 0) { inputEl.value = history[--hi]; e.preventDefault(); }
    else if (e.key === "ArrowDown" && hi < history.length) { inputEl.value = history[++hi] || ""; e.preventDefault(); }
  });
  inputEl.addEventListener("paste", (e) => {
    const t = (e.clipboardData || window.clipboardData).getData("text");
    if (t.includes("\n")) { e.preventDefault(); send(t); }
  });

  const button = (label, line, on = false) => {
    const b = el("button", `margin:2px;padding:3px 7px;background:${on ? "#2f4a6a" : "#262b33"};color:#e8eaed;border:1px solid ${on ? "#8ab4f8" : "#3f4652"};border-radius:3px;font:inherit;cursor:pointer`, label);
    b.type = "button";
    b.addEventListener("click", () => { const l = typeof line === "function" ? line() : line; if (l) send(l); });
    return b;
  };
  const row = (label, ...kids) => { const r = el("div", "margin:6px 0"); r.append(el("div", "color:#9aa0a6;font-size:11px;margin-bottom:2px", label), ...kids); return r; };
  const select = (options, value, line) => {
    const s = el("select", "background:#262b33;color:#e8eaed;border:1px solid #3f4652;border-radius:3px;padding:2px;font:inherit;max-width:100%");
    for (const o of options) { const op = el("option", "", o); op.value = o; s.appendChild(op); }
    s.value = value;
    s.addEventListener("change", () => send(line(s.value)));
    return s;
  };

  function ui() {
    const d = state.design, b = state.brush;
    controls.textContent = "";
    const nameIn = el("input", "width:150px;background:#262b33;color:#e8eaed;border:1px solid #3f4652;border-radius:3px;padding:2px 4px;font:inherit");
    nameIn.value = d.name;
    nameIn.addEventListener("change", () => send(`name ${nameIn.value}`));
    controls.append(
      row("design", nameIn, select(state.list.templates, d.template, (v) => `template ${v}`)),
      row("start from", button("blank", "new"), select(["open…", ...state.list.designs, ...state.list.weapons], "open…", (v) => `open ${v}`), button("import file", () => { pickFile(); return null; })),
      row("tool (shift-click removes, alt-click paints)", ...["add", "remove", "paint"].map((t) => button(t, `tool ${t}`, state.tool === t))),
      row("material", ...[...state.materials.keys()].map((m) => {
        const x = button(m, `material ${m}`, b.material === m);
        x.style.borderLeft = `6px solid #${state.materials.get(m).rgb}`;
        x.title = about(m);
        return x;
      })),
      row("recast all its metal in", ...[...metals(), "wood"].map((m) => {
        const x = button(m, `recast ${m}`);
        x.style.borderLeft = `6px solid #${state.materials.get(m)?.rgb}`;
        x.title = about(m);
        return x;
      })),
      row(`fill: ${b.fill} mm of 20 across the flat`, (() => {
        const r = el("input", "width:200px");
        Object.assign(r, { type: "range", min: 1, max: 20, value: b.fill });
        r.addEventListener("change", () => send(`fill ${r.value}`));
        return r;
      })()),
      row("purpose", ...state.list.purposes.map((p) => button(p, `purpose ${p}`, b.purpose === p))),
      row("zone (painted on what you add or paint)", ...["-", ...d.zones.map((z) => z.name)].map((z) => button(z, `zone ${z}`, b.zone === z)), button("+ zone", () => {
        const spec = prompt("zone-add <name> <edged|blunt|piercing> [pointed] [soft] [spikes N] [pierce N] [area N] [reach N]", "head blunt");
        return spec ? `zone-add ${spec}` : null;
      })),
      row("zones, from the grip out", ...d.zones.map((z) => el("div", "", `${z.name}: ${z.contact}${z.pointed ? " pointed" : ""}${z.soft ? " soft" : ""}${z.spikes ? ` spikes ${z.spikes}` : ""}`))),
      row("mirror", button(`x ${state.mirror.x ? "on" : "off"}`, `mirror x ${state.mirror.x ? "off" : "on"}`, state.mirror.x), button(`z ${state.mirror.z ? "on" : "off"}`, `mirror z ${state.mirror.z ? "off" : "on"}`, state.mirror.z)),
      row("view", ...["look", "purpose", "zone", "material"].map((v) => button(v, `view ${v}`, state.view === v)), button("frame", "frame")),
      row("", button("readout", "readout"), button("save", "save"), button("export", "export"), button("try it", "try")),
      row("test bench: a heavy blow on the chest (or the test command for more)", ...state.list.targets.map((t) => button(t, `test ${t}`))),
    );
  }
  function pickFile() {
    const f = el("input");
    f.type = "file";
    f.accept = ".txt,text/plain";
    f.addEventListener("change", async () => { if (f.files[0]) send(await f.files[0].text()); });
    f.click();
  }

  function side() {
    if (state.refusal) {
      sheet.style.color = "#f28b82";
      sheet.textContent = `Not buildable yet:\n${state.refusal}`;
    } else if (state.readout) {
      sheet.style.color = "#cfd3d8";
      sheet.textContent = describe(state.readout);
    } else sheet.textContent = "";
    if (state.bench) sheet.textContent += `\n\nlast test:\n${state.bench}`;
    if (state.hover) sheet.textContent += `\n\nunder the pointer: ${state.hover.join(" ")}`;
  }

  // ---------------------------------------------------------------------
  // The view: WebGL2, the design's faces, an orbit camera.
  const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
  const faceProg = program(
    "#version 300 es\nin vec3 p; in vec3 n; in vec3 c; uniform mat4 m; out vec3 vc; void main(){ vec3 l=normalize(vec3(0.5,0.8,0.6)); float k=0.5+0.5*max(dot(n,l),0.0)+0.08*n.y; vc=c*k; gl_Position=m*vec4(p,1.0); }",
    "#version 300 es\nprecision mediump float; in vec3 vc; out vec4 o; void main(){ o=vec4(vc,1.0); }",
  );
  const lineProg = program(
    "#version 300 es\nin vec3 p; uniform mat4 m; void main(){ gl_Position=m*vec4(p,1.0); }",
    "#version 300 es\nprecision mediump float; uniform vec4 c; out vec4 o; void main(){ o=c; }",
  );
  const faceBuf = gl.createBuffer(), lineBuf = gl.createBuffer(), hoverBuf = gl.createBuffer();
  let faceCount = 0, lineCount = 0;

  const ZONE_COLOURS = [[230, 120, 90], [110, 170, 240], [150, 210, 110], [220, 190, 80], [190, 120, 220], [90, 200, 200]];
  const PURPOSE_COLOURS = { plain: [140, 140, 140], edge: [250, 220, 90], point: [250, 110, 80], face: [120, 170, 250], grip: [140, 200, 120] };
  function colourOf(v) {
    if (state.view === "purpose") return PURPOSE_COLOURS[v.purpose] || [200, 200, 200];
    if (state.view === "zone") { const i = state.design.zones.findIndex((z) => z.name === v.zone); return i < 0 ? [70, 72, 78] : ZONE_COLOURS[i % ZONE_COLOURS.length]; }
    if (state.view === "material") { const m = state.materials.get(v.material); return m ? hexRgb(m.rgb) : [200, 0, 200]; }
    return v.rgb;
  }

  const FACES = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
    [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
    [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
    [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
  ];
  // (The flail, slice 5) The head and chain drawn still, hanging from the
  // chain's fixing on the held part: over its side in a quarter turn
  // (clear of the haft), then straight down at full stretch, the head's
  // eye at its end. In voxels: { links: [[a, b], …], at } where `at` is
  // where the head's cell 0 0 0's corner goes.
  const DRAPE = 2.5; // voxels: the quarter turn's radius
  function hanging(d) {
    const c = d.chain;
    if (!c || !d.head.size) return null;
    const fix = c.from.map((v) => v + 0.5), len = c.length / VOXEL_MM, arc = (Math.PI / 2) * DRAPE;
    const along = (s) => {
      if (s <= arc) { const a = s / DRAPE; return [fix[0] + DRAPE * (1 - Math.cos(a)), fix[1] - DRAPE * Math.sin(a), fix[2]]; }
      return [fix[0] + DRAPE, fix[1] - DRAPE - (s - arc), fix[2]];
    };
    const pts = [];
    for (let i = 0; i <= c.links; i++) pts.push(along((len * i) / c.links));
    const end = pts[pts.length - 1];
    return { links: pts.slice(1).map((b, i) => [pts[i], b]), at: [0, 1, 2].map((i) => end[i] - c.to[i] - 0.5) };
  }
  function bounds() {
    const d = state.design, vs = [...d.voxels.values()];
    if (!vs.length) return { lo: [-2, -6, -1], hi: [2, 30, 1] };
    const lo = [0, 1, 2].map((i) => Math.min(...vs.map((v) => [v.x, v.y, v.z][i])));
    const hi = [0, 1, 2].map((i) => Math.max(...vs.map((v) => [v.x, v.y, v.z][i])) + 1);
    const h = hanging(d);
    if (h) for (const v of d.head.values()) for (let i = 0; i < 3; i++) {
      const p = [v.x, v.y, v.z][i] + h.at[i];
      lo[i] = Math.min(lo[i], Math.floor(p)); hi[i] = Math.max(hi[i], Math.ceil(p + 1));
    }
    return { lo, hi };
  }
  // A map of voxels' faces (those not hidden by a neighbour), moved by `off`.
  function cubes(map, off, colour, data) {
    for (const v of map.values()) {
      const c = colour(v).map((x) => x / 255), t = v.fill / VOXEL_MM, z0 = 0.5 - t / 2;
      for (const [n, quad] of FACES) {
        const nb = map.get(key(v.x + n[0], v.y + n[1], v.z + n[2]));
        if (nb && (n[2] === 0 ? nb.fill >= v.fill : nb.fill === VOXEL_MM && v.fill === VOXEL_MM)) continue;
        const p = quad.map(([a, b, cz]) => [v.x + a + off[0], v.y + b + off[1], v.z + z0 + cz * t + off[2]]);
        for (const i of [0, 1, 2, 0, 2, 3]) data.push(...p[i], ...n, ...c);
      }
    }
  }
  // A link: a thin box from `a` to `b`, `r` voxels each side of its line,
  // turned a quarter about it from the last (as a chain's links are).
  function link(a, b, r, c, turn, data) {
    const u = [0, 1, 2].map((i) => b[i] - a[i]), l = Math.hypot(...u) || 1;
    const d = u.map((x) => x / l), ref = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let e = cr(d, ref), f = cr(d, e);
    if (turn) [e, f] = [f, e];
    const w = e.map((x) => x * r), th = f.map((x) => x * r * 0.35);
    const corner = (s, i, j) => [0, 1, 2].map((k) => (s ? b : a)[k] + i * w[k] + j * th[k]);
    const quads = [[[0, -1, -1], [1, -1, -1], [1, 1, -1], [0, 1, -1], f.map((x) => -x)], [[0, -1, 1], [0, 1, 1], [1, 1, 1], [1, -1, 1], f], [[0, -1, -1], [0, -1, 1], [1, -1, 1], [1, -1, -1], e.map((x) => -x)], [[0, 1, -1], [1, 1, -1], [1, 1, 1], [0, 1, 1], e]];
    for (const q of quads) {
      const n = q[4], p = q.slice(0, 4).map(([s, i, j]) => corner(s, i, j));
      for (const k of [0, 1, 2, 0, 2, 3]) data.push(...p[k], ...n, ...c);
    }
  }
  function rebuild() {
    const d = state.design, data = [];
    cubes(d.voxels, [0, 0, 0], colourOf, data);
    const h = hanging(d);
    if (h) {
      const m = state.materials.get(d.chain.material), c = (m ? hexRgb(m.rgb) : [110, 112, 118]).map((x) => x / 255);
      h.links.forEach(([a, b], i) => link(a, b, 0.3, c, i % 2 === 1, data));
      cubes(d.head, h.at, (v) => (state.view === "look" || state.view === "material" ? colourOf(v) : [150, 150, 160]), data);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, faceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    faceCount = data.length / 9;
    // a grid on the flat behind the weapon, and the base line
    const { lo, hi } = bounds(), lines = [], zb = lo[2] - 0.02;
    for (let x = lo[0] - 3; x <= hi[0] + 3; x++) lines.push(x, lo[1] - 3, zb, x, hi[1] + 3, zb);
    for (let y = lo[1] - 3; y <= hi[1] + 3; y++) lines.push(lo[0] - 3, y, zb, hi[0] + 3, y, zb);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.DYNAMIC_DRAW);
    lineCount = lines.length / 3;
    if (!state.framed && d.voxels.size) {
      state.camera.target = lo.map((l, i) => (l + hi[i]) / 2);
      state.camera.dist = Math.max(20, (hi[1] - lo[1]) * 1.6);
      state.framed = true;
    }
  }

  // matrices (column-major)
  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function lookAt(e, t, u) {
    const sub = (a, b) => a.map((x, i) => x - b[i]), norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = norm(sub(e, t)), x = norm(cross(u, z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
  }
  function mul(a, b) {
    const o = new Array(16).fill(0);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
    return o;
  }
  function eye() {
    const c = state.camera, t = c.target;
    return [t[0] + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), t[1] + c.dist * Math.sin(c.pitch), t[2] + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)];
  }
  let viewProj = null;
  function draw() {
    if (!gl) return;
    rebuild();
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.08, 0.09, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    viewProj = mul(perspective(0.8, w / Math.max(1, h), 0.5, 2000), lookAt(eye(), state.camera.target, [0, 1, 0]));
    gl.useProgram(lineProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(lineProg, "m"), false, viewProj);
    gl.uniform4f(gl.getUniformLocation(lineProg, "c"), 0.25, 0.28, 0.33, 1);
    const pl = gl.getAttribLocation(lineProg, "p");
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.enableVertexAttribArray(pl);
    gl.vertexAttribPointer(pl, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(gl.LINES, 0, lineCount);
    gl.disableVertexAttribArray(pl);
    gl.useProgram(faceProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(faceProg, "m"), false, viewProj);
    gl.bindBuffer(gl.ARRAY_BUFFER, faceBuf);
    const at = ["p", "n", "c"].map((a) => gl.getAttribLocation(faceProg, a));
    at.forEach((a, i) => { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 36, i * 12); });
    gl.drawArrays(gl.TRIANGLES, 0, faceCount);
    at.forEach((a) => gl.disableVertexAttribArray(a));
    if (state.hover) {
      const [x, y, z] = state.hover, b = [];
      const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([a, bb, cc]) => [x + a, y + bb, z + cc]);
      for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) b.push(...c[i], ...c[j]);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(lineProg);
      gl.uniform4f(gl.getUniformLocation(lineProg, "c"), 0.54, 0.71, 0.97, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, hoverBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pl);
      gl.vertexAttribPointer(pl, 3, gl.FLOAT, false, 12, 0);
      gl.drawArrays(gl.LINES, 0, 24);
      gl.disableVertexAttribArray(pl);
    }
  }

  // Picking: the ray under the pointer against every voxel's cell; with
  // none hit, the plane through the middle of the z = 0 layer.
  function invert(m) {
    const inv = new Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06, d = 1 / det;
    inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
    inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
    inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
    inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
    return inv;
  }
  function unproject(m, x, y, z) {
    const v = [0, 1, 2, 3].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]);
    return [v[0] / v[3], v[1] / v[3], v[2] / v[3]];
  }
  function pick(e) {
    if (!viewProj) return null;
    const r = canvas.getBoundingClientRect(), nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((e.clientY - r.top) / r.height) * 2;
    const inv = invert(viewProj), o = unproject(inv, nx, ny, -1), far = unproject(inv, nx, ny, 1);
    const dir = far.map((v, i) => v - o[i]);
    let best = null;
    for (const v of state.design.voxels.values()) {
      let t0 = -Infinity, t1 = Infinity, axis = -1, sign = 0;
      const lo = [v.x, v.y, v.z], hi = [v.x + 1, v.y + 1, v.z + 1];
      let miss = false;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(dir[i]) < 1e-12) { if (o[i] < lo[i] || o[i] > hi[i]) { miss = true; break; } continue; }
        let a = (lo[i] - o[i]) / dir[i], b = (hi[i] - o[i]) / dir[i], s = -1;
        if (a > b) { [a, b] = [b, a]; s = 1; }
        if (a > t0) { t0 = a; axis = i; sign = s; }
        t1 = Math.min(t1, b);
      }
      if (miss || t0 > t1 || t0 < 0) continue;
      if (!best || t0 < best.t) { const n = [0, 0, 0]; n[axis] = sign; best = { t: t0, at: lo, n }; }
    }
    if (best) return { at: best.at, beside: best.at.map((x, i) => x + best.n[i]) };
    if (Math.abs(dir[2]) < 1e-9) return null;
    const t = (0.5 - o[2]) / dir[2];
    if (t < 0) return null;
    const p = [Math.floor(o[0] + dir[0] * t), Math.floor(o[1] + dir[1] * t), 0];
    return { at: null, beside: p };
  }

  let drag = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, moved: false, button: e.button }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) {
        if (drag.button === 2) {
          const c = state.camera, s = c.dist / 600;
          c.target = [c.target[0] - dx * s * Math.cos(c.yaw), c.target[1] + dy * s, c.target[2] + dx * s * Math.sin(c.yaw)];
        } else {
          state.camera.yaw -= dx * 0.008;
          state.camera.pitch = Math.max(-1.5, Math.min(1.5, state.camera.pitch + dy * 0.008));
        }
        drag.x = e.clientX; drag.y = e.clientY;
        draw();
      }
      return;
    }
    const p = pick(e), h = p ? p.at || p.beside : null;
    if (String(h) !== String(state.hover)) { state.hover = h; draw(); side(); }
  });
  canvas.addEventListener("pointerup", (e) => {
    const was = drag;
    drag = null;
    if (!was || was.moved || was.button !== 0) return;
    const p = pick(e);
    if (!p) return;
    const tool = e.shiftKey ? "remove" : e.altKey || e.ctrlKey ? "paint" : state.tool;
    if (tool === "add") send(`set ${p.beside.join(" ")}`);
    else if (p.at) send(`${tool === "remove" ? "clear" : "paint"} ${p.at.join(" ")}`);
  });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); state.camera.dist = Math.max(4, Math.min(600, state.camera.dist * Math.exp(e.deltaY * 0.001))); draw(); }, { passive: false });
  window.addEventListener("resize", draw);

  window.Lab = { run, text, state };
  // (the sound pass, slice 6: audio wakes on the first key or press; the
  // volume control in the corner, M mutes, not while typing)
  if (window.Sound) window.Sound.attach();
  loadList()
    .then(() => run(new URLSearchParams(location.search).get("open") ? `open ${new URLSearchParams(location.search).get("open")}` : "open lab-falchion"))
    .catch((e) => echo(e.message, "err"));
  echo("The weapon lab. Click to add a voxel, shift-click to remove, alt-click to paint; drag to turn, right-drag to move, wheel to zoom. `help` lists the commands.", "out");
})();
