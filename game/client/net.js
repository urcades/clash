// The WebSocket protocol. Text frames are `<kind>\n<body>`: `anatomy` (JSON),
// `scale` (millimetres per voxel), `tuning` (`<key> <value>` lines), `arms`
// (JSON: `{"weapons": {id: row}, "attacks": {"weapon/attack": row},
// "materials": {name: row}}`; `materials` {} from an older server),
// `struck` (the reply to a strike: `<id> <removed> <crushed> <stopped_pm>
// <momentum> <absorbed> <p> <p piece ids>`, the ids of the pieces it freed;
// the older 6 ints alone mean none; then maybe ` w <n>` and n `<body>
// <part>` pairs, the parts it reached, decoded `reached` [{ body, part }]), `caps` (one `<body> <part_works bits> <caps
// bits> [<lungs_pm>]` line per body, decoded { parts, caps, lungsPm } (absent: 1000)), `pieces` (one line per loose body: `<id> <kind> <origin>
// <born_ms> <item or -> <rested 0|1> <7 at> <6 vel> <n> <n frozen ints>`; kind
// 0 body, 1 piece, 2 item; `at` is mm x y z then a quaternion x y z w in
// 1/10000; `vel` mm/s then mrad/s; `frozen` the source's pose ints, any
// count), `wounds` (one line per open wound: `<body> <seq> <part> <3 cell>
// <3 out> <size> <class> <severed 0|1> <at_ms>`; cell part-local, out a
// unit vector × 1000 in the frame of the bone the cell moves with, class 0
// drip, 1 spurt, 2 spray, at_ms the server's clock; decoded as a map
// "body:seq" → wound), `holds` (one `<body> <hand> <item> <weapon>` line
// per hand holding an item, hand 0 left, 1 right; weapon `-` when the
// server has no row for the item; decoded as a map "body:hand" → { item,
// weapon (id, or null) }), `rack` (one `<place> <item> <weapon>` line per
// rack place, `<place> - -` when empty; a map place → { item, weapon } or
// null), `breaks` (one `<body> <part> <segment> <level> <y>` line per
// broken bone segment, level 1 partly, 2 fully broken, y a part-local row;
// a list of { body, part, segment, level, y }), `stance` (one `<body> <x y
// z mm> <yaw pitch roll mrad> <posture>` line per body whose place is
// stored; a map body → { pos, yaw, pitch, roll, posture }), `eyes` (one
// `<body> <left_ms> <right_ms>` line per body with a shut eye: the
// milliseconds left on each eye's shut, 0 open; a map body → [left_ms,
// right_ms], empty when none), `error`. In
// `arms`, each weapon row has `grip_mm`, `length_mm`, `hands` and `zones`
// (from_mm, to_mm along it from the end of the grip, contact,
// half_thickness_mm, contact_area, pointed, soft, spikes), and still the
// first zone's figures at its top level; from stage 3D-2 also `parts`
// (name, from_mm, to_mm, width_mm, thickness_mm, material, weight_g) and
// `weight_g`, and each material's density, shear_y, shear_f, impact_y,
// impact_f, absorb_pm (Weapons.weight works the weight out from them).
// Binary frames are little-endian: kind u8 (1 snapshot, 2 changes), body
// u32, count u32, then `count` voxels of 7 bytes: part u8, x i8, y i8, z
// i8, tissue u8, state u8 (255 removed), mark u8; or kind 3, `paint` (see decodePaint). A binary kind
// this client does not know decodes to null and is ignored.
// Items as matter, slice 1: once the browser sends `items`, binary kind 5
// is one item's voxels, whole: item u32 where a snapshot has its body,
// count u32, then `count` records of 15 bytes, x, y, z i16, material,
// purpose, zone, state, mark, r, g, b, part u8 (slice 3a-1: the body part
// an armour voxel sits on), in its model's order (decoded { item, voxels:
// [{ x, y, z, material, purpose, zone, state, mark, rgb, part }] };
// none: the item is gone); and the `floor` text frame, one `<body> <item>`
// line per item lying loose (decoded { items: Map body → item }).
// Kinds 129/130/133 transpose the bytes of 1/2/5 into columns. Kind 136
// adds an epoch and sparse item keys. A kind 9 patch names its baseline
// and new epoch, then the changed keys in ascending order.
window.Net = (() => {
  // a part as the page counts it (a creature's own parts: Plans)
  const near = (part) => (window.Plans ? window.Plans.near(part) : part);
  const HEADER = 9, VOXEL = 7, REMOVED = 255, ITEM_VOXEL = 15;
  const WEAPON_ID = /^[\w-]+$/; // a weapon id, or `-`

  // A `struck` (`lived`, `flailed`) frame's figures after the word `kind`
  // (`rest`, its ` t` tail taken off), or null.
  function struckFigures(kind, rest) {
    const cut = rest.indexOf(" w ");
    const n = ints(cut < 0 ? rest : rest.slice(0, cut));
    if (!n || n.length < 6) return null;
    const p = n.length === 6 ? 0 : n[6];
    if (n.length !== (n.length === 6 ? 6 : 7 + p) || p < 0) return null;
    const [id, removed, crushed, stoppedPm, momentum, absorbed] = n;
    const out = { type: kind, id, removed, crushed, stoppedPm, momentum, absorbed, pieces: n.slice(7) };
    if (cut >= 0) {
      const w = ints(rest.slice(cut + 3));
      if (!w || w.length < 1 || w[0] < 0 || w.length !== 1 + 2 * w[0]) return null;
      out.reached = [];
      for (let i = 0; i < w[0]; i++) out.reached.push({ body: w[1 + 2 * i], part: near(w[2 + 2 * i]) });
    }
    return out;
  }
  // `rest` without its ` t <pm>` tail, and the tail's pm (-1 none; null
  // not a number).
  function turnedTail(rest) {
    const at = rest.lastIndexOf(" t ");
    if (at < 0) return [rest, -1];
    const pm = rest.slice(at + 3).trim();
    return /^\d+$/.test(pm) ? [rest.slice(0, at), Number(pm)] : [rest, null];
  }

  // The whitespace-separated integers of `text`, or null if any word is not one.
  function ints(text) {
    const words = text.trim().split(/\s+/);
    if (words[0] === "") return null;
    const out = words.map(Number);
    return out.every(Number.isSafeInteger) && words.every((w) => /^-?\d+$/.test(w)) ? out : null;
  }

  function decodeText(text) {
    const cut = text.indexOf("\n");
    const kind = cut < 0 ? text : text.slice(0, cut);
    const rest = cut < 0 ? "" : text.slice(cut + 1);
    if (kind === "anatomy") {
      try { return { type: "anatomy", parts: JSON.parse(rest) }; } catch { return null; }
    }
    // (the arena, slice 1) `place`: `<version> <blocks> <digest>`, the
    // plan's text, then `changes` and a `<block> <level> <drop_mm>` line
    // per changed block (slices 4-5)
    const changeLines = (text) => {
      const changes = [];
      for (const line of text.split("\n")) {
        const n = ints(line);
        if (n && n.length === 3 && n[0] >= 0) changes.push(n);
      }
      return changes;
    };
    if (kind === "place") {
      const cut2 = rest.indexOf("\n"), head = ints(rest.slice(0, cut2 < 0 ? rest.length : cut2));
      const body = cut2 < 0 ? "" : rest.slice(cut2 + 1), at = body.lastIndexOf("changes\n");
      if (!head || head.length !== 3 || at < 0) return null;
      // (cached plans) a `from <path>` line in the plan's stead: the page
      // fetches the text (`connect` does, before handing the frame on)
      const planText = body.slice(0, at), from = /^from (\/\S+)\n$/.exec(planText);
      return { type: "place", version: head[0], blocks: head[1], digest: head[2], plan: from ? null : planText, ...(from ? { from: from[1] } : {}), changes: changeLines(body.slice(at + 8)) };
    }
    // (slices 4-5) `blocks`: every changed block of the place, whole (bare
    // after R); `blocks~`: only the blocks changed since the last, applied
    // over what the page holds (`<block> 0 0` for one whole again)
    if (kind === "blocks") return { type: "blocks", changes: changeLines(rest) };
    if (kind === "blocks~") return { type: "blocks", changes: changeLines(rest), partial: true };
    if (kind === "scale") {
      const mm = Number(rest.trim());
      return rest.trim() !== "" && Number.isFinite(mm) && mm > 0 ? { type: "scale", mm } : null;
    }
    if (kind === "tuning") {
      const values = new Map();
      for (const line of rest.split("\n")) {
        const [name, value] = line.trim().split(/\s+/);
        if (name && Number.isFinite(Number(value))) values.set(name, Number(value));
      }
      return { type: "tuning", values };
    }
    if (kind === "arms") {
      let arms;
      try { arms = JSON.parse(rest); } catch { return null; }
      const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
      if (!isObj(arms) || !isObj(arms.weapons) || !isObj(arms.attacks)) return null;
      // (the bow, ranged slice 1: and each bow row's draw weight and speed,
      // when the server sends them)
      return { type: "arms", weapons: arms.weapons, attacks: arms.attacks, materials: isObj(arms.materials) ? arms.materials : {}, ...(isObj(arms.bows) ? { bows: arms.bows } : {}), ...(isObj(arms.throws) ? { throws: arms.throws } : {}), ...(isObj(arms.guns) ? { guns: arms.guns } : {}) }; // (firearms, slice 1: the guns' rows)
    }
    // (weapon damage, slice 2: what is left of an item, or "-": whole)
    if (kind === "worn") {
      const sp = rest.indexOf(" "), item = Number(rest.slice(0, sp)), body = rest.slice(sp + 1).trim();
      if (sp < 0 || !Number.isSafeInteger(item)) return null;
      if (body === "-") return { type: "worn", item, worn: null };
      let worn;
      try { worn = JSON.parse(body); } catch { return null; }
      return { type: "worn", item, worn: worn && typeof worn === "object" ? worn : null };
    }
    if (kind === "error") return { type: "error", message: rest };
    if (kind === "struck" || kind === "lived" || kind === "flailed") {
      // (`lived`, the force model's slice 1: a live contact's reply, the
      // same figures under its own word)
      // (bodies, slice 1: then maybe ` w <n>` and n `<body> <part>` pairs,
      // the parts it reached, first touched first: `reached`)
      // (blades turned by armour, shown: last maybe ` t <pm>`, when worn
      // armour turned the edge or point, as `stopped_pm`: `turnedPm`,
      // absent when it did not)
      const [body, turnedPm] = turnedTail(rest);
      if (turnedPm === null) return null;
      const out = struckFigures(kind, body);
      if (out && turnedPm >= 0) out.turnedPm = turnedPm;
      return out;
    }
    // (blades turned by armour, shown) `glanced`: one `<attacker> <body>
    // <part> <x> <y> <z> <e|p> <momentum>` line per body whose worn armour
    // turned a blow's edge or point (the armour cell part-local)
    if (kind === "glanced") {
      const rows = [];
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        if (w.length !== 8 || (w[6] !== "e" && w[6] !== "p")) continue;
        const n = ints([...w.slice(0, 6), w[7]].join(" "));
        if (!n) continue;
        rows.push({ attacker: n[0], body: n[1], part: n[2], cell: [n[3], n[4], n[5]], point: w[6] === "p", momentum: n[6] });
      }
      return { type: "glanced", rows };
    }
    // (the bow, ranged slice 1) `shot`: `<arrow>` and then a strike's
    // figures; `loosed`: `<arrow> <mm/s>`, the speed it left at
    if (kind === "shot") {
      // (then maybe ` w <n>` and the parts reached, as `struck` has them;
      // last maybe ` t <pm>`, taken off: an arrow's skid is its own)
      const body = turnedTail(rest)[0];
      const cut = body.indexOf(" w ");
      const n = ints(cut < 0 ? body : body.slice(0, cut));
      if (!n || n.length < 8 || n.length !== 8 + n[7] || n[7] < 0) return null;
      const [arrow, id, removed, crushed, stoppedPm, momentum, absorbed] = n;
      const out = { type: "shot", arrow, id, removed, crushed, stoppedPm, momentum, absorbed, pieces: n.slice(8) };
      if (cut >= 0) {
        const w = ints(body.slice(cut + 3));
        if (!w || w.length < 1 || w[0] < 0 || w.length !== 1 + 2 * w[0]) return null;
        out.reached = [];
        for (let i = 0; i < w[0]; i++) out.reached.push({ body: w[1 + 2 * i], part: near(w[2 + 2 * i]) });
      }
      return out;
    }
    if (kind === "loosed") {
      const n = ints(rest);
      return n && n.length === 2 ? { type: "loosed", arrow: n[0], speed: n[1] } : null;
    }
    // (firearms, slice 1) `fired`: `<round> <mm/s>`, the speed it left at
    if (kind === "fired") {
      const n = ints(rest);
      return n && n.length === 2 ? { type: "fired", round: n[0], speed: n[1] } : null;
    }
    // (throwing, slice 1) `thrown`: `<item> <mm/s>`, the speed it left at
    if (kind === "thrown") {
      const n = ints(rest);
      return n && n.length === 2 ? { type: "thrown", item: n[0], speed: n[1] } : null;
    }
    // (`met`, the force model's slice 3: a live contact's meeting of
    // weapons, the clash figures under its own word)
    if (kind === "clash" || kind === "met") {
      // `<attacker> <defender> <T|S|B> <at_pm> <left_pm> <dx> <dy> <dz>`:
      // the strike's blade met the defender's weapon and went through (T),
      // was stopped (S), or both stopped (B); where along the sent path and
      // the momentum it kept (thousandths), its travel there (× 1000); a
      // guarding weapon adds ` g <push_mm> <open_ms> <taken>` (stage 3B-2:
      // how far the blocker is pushed, how long it is knocked open from the
      // meeting, 0: not; stage 3C: the whole units of momentum the guard
      // took, a parry's too), decoded as `guard` (no key without it); a
      // parry (stage 3B-3) adds after it ` p <back_mm> <open_ms>` (how far
      // the attacker is knocked back, how long it is opened from the
      // meeting), decoded as `parry` (no key without it). The take is
      // optional (a 3B frame's two-number guard tail: no `taken` key, read
      // as nothing taken). So: 8, 11 or 12, 14 or 15 words; a `p` tail only
      // after a `g` tail; tail figures whole, none negative.
      // stage 3D-3: an edge a wooden shield stopped bites in: a last
      // ` k <ms>` tail (whole, not negative), decoded as `bite` (no key
      // without it), taken off before the rest is read as before.
      const w = rest.trim().split(/\s+/);
      let bite = null;
      if (w.length >= 2 && w[w.length - 2] === "k") {
        const b = ints(w[w.length - 1]);
        if (!b || b.length !== 1 || b[0] < 0) return null;
        bite = b[0];
        w.length -= 2;
      }
      const GUARD = { 8: 0, 11: 2, 12: 3, 14: 2, 15: 3 }[w.length];
      if (GUARD === undefined) return null;
      const tailAt = (at, mark, count) => {
        if (w[at] !== mark) return null;
        const t = ints(w.slice(at + 1, at + 1 + count).join(" "));
        return t && t.length === count && t.every((v) => v >= 0) ? t : null;
      };
      const parried = w.length >= 14;
      const tail = GUARD ? tailAt(8, "g", GUARD) : null, parry = parried ? tailAt(9 + GUARD, "p", 2) : null;
      if ((GUARD && !tail) || (parried && !parry)) return null;
      const n = /^[TSB]$/.test(w[2]) ? ints([...w.slice(0, 2), ...w.slice(3, 8)].join(" ")) : null;
      if (!n) return null;
      const clash = { type: kind, attacker: n[0], defender: n[1], outcome: w[2], atPm: n[2], leftPm: n[3], dir: n.slice(4, 7) };
      if (tail) clash.guard = tail.length === 3 ? { pushMm: tail[0], openMs: tail[1], taken: tail[2] } : { pushMm: tail[0], openMs: tail[1] };
      if (parry) clash.parry = { backMm: parry[0], openMs: parry[1] };
      if (bite !== null) clash.bite = bite;
      return clash;
    }
    if (kind === "caps") {
      // one `<body> <parts> <caps> <lungs_pm>` line per body (stage 3C: the
      // per mille of the torso's lung voxels still intact; a 3B line
      // without it: whole lungs, 1000)
      const bodies = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        // (cords: then the numb parts' bits and the cut tendons' parts' bits)
        if (n && (n.length === 3 || (n.length >= 4 && n.length <= 6 && n[3] >= 0))) {
          const b = { parts: n[1], caps: n[2], lungsPm: n.length >= 4 ? n[3] : 1000 };
          if (n.length >= 5) Object.assign(b, { numb: n[4], cut: n.length >= 6 ? n[5] : 0 });
          bodies.set(n[0], b);
        }
      }
      return { type: "caps", bodies };
    }
    if (kind === "pieces" || kind === "pieces~") {
      // (persistence: `pieces~` carries only the lines new or changed since
      // the last, then `-<id>` for each id gone; Net.applyPieces folds it
      // into the whole)
      const pieces = new Map(), gone = [];
      for (const line of rest.split("\n")) {
        const words = line.trim().split(/\s+/);
        if (words.length === 1 && /^-\d+$/.test(words[0])) { gone.push(Number(words[0].slice(1))); continue; }
        if (words.length < 20 || words[0] === "") continue;
        const head = ints([words[0], words[1], words[2], words[3]].join(" "));
        const flags = ints([words[5], ...words.slice(6, 19)].join(" "));
        const n = Number(words[19]);
        const frozen = n === 0 ? [] : ints(words.slice(20).join(" "));
        if (!head || !flags || !Number.isSafeInteger(n) || n < 0 || !frozen || frozen.length !== n) continue;
        pieces.set(head[0], {
          kind: head[1], origin: head[2], bornMs: head[3], item: words[4] === "-" ? null : words[4],
          rested: flags[0] !== 0, at: flags.slice(1, 8), vel: flags.slice(8, 14), frozen,
        });
      }
      return kind === "pieces" ? { type: "pieces", pieces } : { type: "pieces", delta: true, pieces, gone };
    }
    if (kind === "holds") {
      // one `<body> <hand> <item> <weapon>` line per held item (hand 0
      // left, 1 right), decoded as a map "body:hand" → { item, weapon };
      // bare when none. Then one `<body> stowed <item> <weapon>` line per
      // stowed item (stage 3D-4): `stowed`, a map body → { item, weapon }.
      // (blood, slice 2) and one `<body> belt <item> <slot>` line per roll
      // on a belt: `belts`, a map body → [{ item, slot }] in slot order.
      // (the bow, the change-over: and one `<body> back <item> <weapon>`
      // line per bow on a back: `backs`, a map body → { item, weapon },
      // only when there is one)
      // (inventory, slice 1: and `<body> hung <spot> <item> <weapon>` per
      // thing hung, spot 0 the right hip, 1 the back strap: `hung`, a map
      // body → [{ spot, item, weapon }]; `<body> pouch <slot> <item>
      // <weapon>` per small thing in a belt pouch: `pouches`, a map body →
      // [{ slot, item, weapon }])
      const holds = new Map(), stowed = new Map(), belts = new Map(), backs = new Map(), hung = new Map(), pouches = new Map(), withs = new Map(), packs = new Map(), carried = new Map();
      for (const line of rest.split("\n")) {
        const words = line.trim().split(/\s+/);
        // (inventory, the carried slots: `<body> carry <n> <item> <weapon>`, a
        // thing in a body's own slot: `carried`, a map body → [{ n, item, weapon }])
        if (words.length === 5 && words[1] === "carry") {
          const n = ints(`${words[0]} ${words[2]} ${words[3]}`);
          if (!n || !WEAPON_ID.test(words[4]) || words[4] === "-") continue;
          if (!carried.has(n[0])) carried.set(n[0], []);
          carried.get(n[0]).push({ n: n[1], item: n[2], weapon: words[4] });
          continue;
        }
        if (words.length === 5 && (words[1] === "hung" || words[1] === "pouch")) {
          const n = ints(`${words[0]} ${words[2]} ${words[3]}`);
          if (!n || !WEAPON_ID.test(words[4]) || words[4] === "-") continue;
          const map = words[1] === "hung" ? hung : pouches, k = words[1] === "hung" ? "spot" : "slot";
          if (!map.has(n[0])) map.set(n[0], []);
          map.get(n[0]).push({ [k]: n[1], item: n[2], weapon: words[4] });
          continue;
        }
        // (inventory, slice 3: `0 in <pack> <n> <item> <weapon>`, a thing in
        // a pack: `packs`, a map pack → [{ n, item, weapon }])
        if (words.length === 6 && words[1] === "in") {
          const n = ints(`${words[2]} ${words[3]} ${words[4]}`);
          if (!n || !WEAPON_ID.test(words[5])) continue;
          if (!packs.has(n[0])) packs.set(n[0], []);
          packs.get(n[0]).push({ n: n[1], item: n[2], weapon: words[5] });
          continue;
        }
        if (words.length !== 4) continue;
        // (inventory, slice 2: `0 with <quiver> <bow>`, a quiver that goes
        // with its bow: `withs`, a map bow → quiver)
        if (words[1] === "with") {
          const n = ints(`${words[2]} ${words[3]}`);
          if (n) withs.set(n[1], n[0]);
          continue;
        }
        if (words[1] === "back") {
          const n = ints(`${words[0]} ${words[2]}`);
          if (n && WEAPON_ID.test(words[3]) && words[3] !== "-") backs.set(n[0], { item: n[1], weapon: words[3] });
          continue;
        }
        if (words[1] === "belt") {
          const n = ints(`${words[0]} ${words[2]} ${words[3]}`);
          if (n) {
            if (!belts.has(n[0])) belts.set(n[0], []);
            belts.get(n[0]).push({ item: n[1], slot: n[2] });
          }
          continue;
        }
        if (words[1] === "stowed") {
          const n = ints(`${words[0]} ${words[2]}`);
          if (n && WEAPON_ID.test(words[3]) && words[3] !== "-") stowed.set(n[0], { item: n[1], weapon: words[3] });
          continue;
        }
        const n = ints(words.slice(0, 3).join(" "));
        if (n && WEAPON_ID.test(words[3])) holds.set(`${n[0]}:${n[1]}`, { item: n[2], weapon: words[3] === "-" ? null : words[3] });
      }
      for (const list of belts.values()) list.sort((a, b) => a.slot - b.slot);
      for (const list of hung.values()) list.sort((a, b) => a.spot - b.spot);
      for (const list of pouches.values()) list.sort((a, b) => a.slot - b.slot);
      return { type: "holds", holds, stowed, belts, ...(backs.size ? { backs } : {}), ...(hung.size ? { hung } : {}), ...(pouches.size ? { pouches } : {}), withs, packs, carried };
    }
    if (kind === "floor" || kind === "arrows~") {
      const removed = [];
      // (slice 3a-1: then an `armour` line and one `<body> <item> <piece>`
      // line per armour piece worn: `armour`, a map body → [{ item, piece }];
      // slice 3b: and the suit the piece is from, `<suit>` 0..4, as `suit`)
      // (the armour stand, 6d: then a `stand` line and one `<body> <item>
      // <suit> <piece>` line per piece hanging on a stand: `stand`, a map
      // body → [{ item, suit, piece }])
      // (the bow, ranged slice 1: then an `arrows` line and one line per
      // arrow: `0 <arrow> <bow> <slot>` in a quiver, `1 <arrow> <by>` in
      // flight, `2 <arrow> <7 transform ints>` stuck or lying, `3 <arrow>
      // <body> <part> <cell 3> <dir 3 × 1000>` lodged, `4 <arrow> <shield
      // item> <at 3 mm> <dir 3 × 1000>` in a shield (slice 2), `5 <arrow>
      // <body> <slot>` carried by a body with no bow (throwing, slice 3):
      // `arrows`, a map arrow → { kind "quiver" | "flying" | "stuck" |
      // "lodged" | "shield" | "carried", … })
      // (bodies, slice 5: then a `shed` line and one `<item> <piece>` line
      // per loose armour piece: `shed`, a map item → piece)
      const items = new Map(), armour = new Map(), stand = new Map(), arrows = new Map(), shed = new Map();
      let inStand = false, inArrows = false, inShed = false;
      for (const line of rest.split("\n")) {
        if (line === "stand") { inStand = true; continue; }
        if (line === "armour") { inStand = false; continue; }
        if (line === "shed") { inShed = true; inStand = false; continue; }
        if (line === "arrows") { inArrows = true; inStand = false; inShed = false; continue; }
        const n = ints(line);
        if (inShed) {
          if (n && n.length === 2) shed.set(n[0], n[1]);
        } else if (inArrows) {
          if (!n) continue;
          if (n[0] === -1 && n.length === 2) removed.push(n[1]);
          else if (n[0] === 0 && n.length === 4) arrows.set(n[1], { kind: "quiver", bow: n[2], slot: n[3] });
          // With quivers=1 a full floor may group contiguous slots.
          // Restore ID order before the usual prediction/reload handlers.
          else if (kind === "floor" && n[0] === 6 && n.length === 5 &&
                   n[1] >= 0 && n[1] + n[4] <= 0x100000000 && n[2] >= 0 && n[2] <= 0xffffffff &&
                   n[3] >= 0 && n[4] >= 2 && n[3] + n[4] <= 256) {
            for (let i = 0; i < n[4]; i++) arrows.set(n[1] + i, { kind: "quiver", bow: n[2], slot: n[3] + i });
          }
          else if (n[0] === 1 && n.length === 3) arrows.set(n[1], { kind: "flying", by: n[2] });
          else if (n[0] === 2 && n.length === 9) arrows.set(n[1], { kind: "stuck", at: n.slice(2) });
          else if (n[0] === 3 && n.length === 10) arrows.set(n[1], { kind: "lodged", body: n[2], part: near(n[3]), cell: n.slice(4, 7), dir: n.slice(7) });
          else if (n[0] === 4 && n.length === 9) arrows.set(n[1], { kind: "shield", item: n[2], at: n.slice(3, 6), dir: n.slice(6) });
          else if (n[0] === 5 && n.length === 4) arrows.set(n[1], { kind: "carried", body: n[2], slot: n[3] });
        } else if (inStand) {
          if (n && n.length === 4) {
            if (!stand.has(n[0])) stand.set(n[0], []);
            stand.get(n[0]).push({ item: n[1], suit: n[2], piece: n[3] });
          }
        } else if (n && n.length === 2) items.set(n[0], n[1]);
        else if (n && (n.length === 3 || n.length === 4)) {
          if (!armour.has(n[0])) armour.set(n[0], []);
          armour.get(n[0]).push(n.length === 4 ? { item: n[1], piece: n[2], suit: n[3] } : { item: n[1], piece: n[2] });
        }
      }
      if (kind === "arrows~") return { type: "ammo", arrows, removed };
      return { type: "floor", items, armour, stand, arrows, shed };
    }
    if (kind === "rack") {
      // one `<place> <item> <weapon>` line per place, `<place> - -` when
      // empty: a map place → { item, weapon } or null
      const places = new Map();
      for (const line of rest.split("\n")) {
        const words = line.trim().split(/\s+/);
        if (words.length !== 3) continue;
        const place = ints(words[0]);
        if (!place) continue;
        if (words[1] === "-" && words[2] === "-") places.set(place[0], null);
        else {
          const item = ints(words[1]);
          if (item && WEAPON_ID.test(words[2]) && words[2] !== "-") places.set(place[0], { item: item[0], weapon: words[2] });
        }
      }
      return { type: "rack", places };
    }
    if (kind === "breaks") {
      // one `<body> <part> <segment> <level> <y>` line per broken segment
      const breaks = [];
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (!n || n.length !== 5) continue;
        const [body, part, segment, level, y] = n;
        breaks.push({ body, part, segment, level, y });
      }
      return { type: "breaks", breaks };
    }
    if (kind === "stance") {
      // one `<body> <x y z mm> <yaw pitch roll mrad> <posture>` line per
      // body with a stored place; bare when none
      const stances = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (!n || n.length !== 8) continue;
        stances.set(n[0], { pos: n.slice(1, 4), yaw: n[4], pitch: n[5], roll: n[6], posture: n[7] });
      }
      return { type: "stance", stances };
    }
    if (kind === "death") {
      // one `<body> <attacker> <weapon> <attack> <variant> <cause> <contact>
      // <eye>` line per death, and (blood, slice 1) `<part> <inner>` (255:
      // no part); bare when none
      const deaths = new Map();
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        if (w.length !== 8 && w.length !== 10 && w.length !== 11) continue;
        const n = ints([w[0], w[1], w[7]].join(" "));
        if (!n || (n[2] !== 0 && n[2] !== 1)) continue;
        const d = { attacker: n[1], weapon: w[2], attack: w[3], variant: w[4], cause: w[5], contact: w[6], eye: n[2] === 1 };
        const more = w.length === 10 ? ints(`${w[8]} ${w[9]}`) : null;
        if (more) Object.assign(d, { part: more[0] === 255 ? null : near(more[0]), inner: more[1] === 1 });
        // (bodies, slice 4: how a suffocation came: drowned, smoke, lungs, cord)
        if (w.length === 11) d.how = w[10];
        deaths.set(n[0], d);
      }
      return { type: "death", deaths };
    }
    // (deathmatch, slice 2) an extra fighter come at this page's asking:
    // `fighter\n<body> <x y z mm> <yaw mrad>`
    if (kind === "fighter") {
      const n = ints(rest);
      return n && n.length === 5 ? { type: "fighter", body: n[0], pos: n.slice(1, 4), yaw: n[4] } : null;
    }
    // (the ladder, slice 3) your banked points: `points\n<n>`
    if (kind === "points") {
      const n = Number(rest.trim());
      return Number.isFinite(n) ? { type: "points", bank: n } : null;
    }
    // (the ladder, slice 5) `ladder\n<bank> <state> <rung> <note>`: state 0
    // a bout on, 1 the opponent yielding, 2 spared; note "spawned",
    // "returns" (a spared one back) or "-"
    if (kind === "ladder") {
      // (slice 6: then the run's kills and spares)
      const [b, st, r, note, k, sp] = rest.trim().split(/\s+/);
      const bank = Number(b), state = Number(st), rung = Number(r), kills = Number(k), spares = Number(sp);
      return [bank, state, rung].every(Number.isFinite) ? { type: "ladder", bank, state, rung, note: note && note !== "-" ? note : null, kills: Number.isFinite(kills) ? kills : 0, spares: Number.isFinite(spares) ? spares : 0 } : null;
    }
    if (kind === "report") {
      // (bodies, slice 4) the after-fight report: per fighter its death,
      // `d <body> <cause> <how> <attacker> <weapon> <contact> <eye> <part>
      // <inner>`, then each harm of its life, `h <body> <seq> <ago_ms> <by>
      // <weapon> <attack> <variant> <cause> <part> <what> <reached> <broke>
      // <severed> <stopped>`
      const deaths = new Map(), harms = [];
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        if (w[0] === "d" && w.length === 10) {
          const n = ints([w[1], w[4], w[7], w[8], w[9]].join(" "));
          if (!n) continue;
          deaths.set(n[0], { cause: w[2], how: w[3] === "-" ? null : w[3], attacker: n[1], weapon: w[5], contact: w[6], eye: n[2] === 1, part: n[3] === 255 ? null : near(n[3]), inner: n[4] === 1 });
        } else if (w[0] === "h" && w.length === 15) {
          const n = ints([w[1], w[2], w[3], w[4], ...w.slice(9)].join(" "));
          if (!n || n.some((v) => v < 0)) continue;
          harms.push({ body: n[0], seq: n[1], agoMs: n[2], by: n[3], weapon: w[5], attack: w[6], variant: w[7], cause: w[8], part: near(n[4]), what: n[5], reached: n[6], broke: n[7], severed: n[8], stopped: n[9] });
        }
      }
      return { type: "report", deaths, harms };
    }
    // (deathmatch, slice 3) the match's roster (`<id> <name>` lines), a
    // move pulled back (`<x y z mm>`), and the ping for the round trip
    if (kind === "dm") {
      const roster = new Map();
      for (const line of rest.split("\n")) {
        const m = /^(\d+) (.+)$/.exec(line.trim());
        if (m) roster.set(Number(m[1]), m[2]);
      }
      return { type: "dm", roster };
    }
    // (solid bodies, slice 2) a blow's shoves: `<body> <vx> <vz>` (level
    // mm/s) a line, decoded as m/s; (slice 4) then `1` knocked down, `0` not
    if (kind === "shove") {
      const rows = [];
      for (const line of rest.split("\n")) {
        const n = ints(line);
        // (slice 4: and 1 when it was past the body's balance: knocked down)
        if (n && (n.length === 3 || n.length === 4)) rows.push({ body: n[0], v: [n[1] / 1000, n[2] / 1000], down: n[3] === 1 });
      }
      return rows.length ? { type: "shove", rows } : null;
    }
    if (kind === "dm-back") {
      const n = ints(rest);
      // (slice 4: to the bots' host, the body it was: a fourth number)
      if (n && n.length === 4) return { type: "dmBack", pos: n.slice(0, 3).map((v) => v / 1000), body: n[3] };
      return n && n.length === 3 ? { type: "dmBack", pos: n.map((v) => v / 1000) } : null;
    }
    if (kind === "dm-ping") return /^\d+$/.test(rest.trim()) ? { type: "dmPing", t: rest.trim() } : null;
    // (deathmatch, slice 5) the scoreboard (`<play|end> <left_ms> <goal>`,
    // then `<kills> <deaths> <longest_ms> <grown_ppm> <seated> <name>` a
    // browser), a death's line for the log, and this page's body made anew
    if (kind === "dm-board") {
      const lines = rest.split("\n");
      const head = (lines[0] || "").trim().split(/\s+/);
      if (head.length !== 3 || !["play", "end"].includes(head[0])) return null;
      const rows = [];
      for (const line of lines.slice(1)) {
        const m = /^(\d+) (\d+) (\d+) (-?\d+) ([01]) (.+)$/.exec(line.trim());
        if (m) rows.push({ kills: Number(m[1]), deaths: Number(m[2]), longestMs: Number(m[3]), grownPpm: Number(m[4]), seated: m[5] === "1", name: m[6] });
      }
      return { type: "dmBoard", over: head[0] === "end", leftMs: Number(head[1]), goal: Number(head[2]), rows };
    }
    // (Shellshock) another page's round: `<body> <round> <from mm> <vel mm/s>`
    // (a thrown hand grenade: then `1` and the ms left on its fuse)
    if (kind === "dm-fire") {
      const n = ints(rest);
      return n && n.length >= 8 && n.length <= 10 ? { type: "dmFire", body: n[0], round: n[1], from: n.slice(2, 5).map((v) => v / 1000), v: n.slice(5, 8).map((v) => v / 1000), frag: n[8] === 1, fuseMs: n.length === 10 ? n[9] : undefined } : null;
    }
    // (crippling, round 2) `dm-boom`: `<x y z mm>`, a hand grenade burst
    if (kind === "dm-boom") { const n = ints(rest); return n && n.length === 3 ? { type: "dmBoom", at: n.map((v) => v / 1000) } : null; }
    // `primed`: `<body> <item>`, the pin out of its grenade
    if (kind === "primed") { const n = ints(rest); return n && n.length === 2 ? { type: "primed", body: n[0], item: n[1] } : null; }
    if (kind === "dm-log") return rest.trim() ? { type: "dmLog", text: rest.trim() } : null;
    // (late deaths) a fighter laid down as a corpse at its death: `<body>`
    if (kind === "dm-laid") { const n = ints(rest); return n && n.length === 1 ? { type: "dmLaid", body: n[0] } : null; }
    // (slice 4: to the bots' host, the bot made anew and where it stands,
    // `<body> <x y z mm> <yaw mrad>`; and the bots it plays. To a page, its
    // own body, with its life's start after; bare, the arena made fresh)
    if (kind === "dm-respawn") {
      const n = ints(rest);
      return n && (n.length === 5 || n.length === 6) ? { type: "dmRespawn", body: n[0], pos: n.slice(1, 4).map((v) => v / 1000), yaw: n[4] / 1000, ...(n.length === 6 ? { life: n[5] } : {}) } : { type: "dmRespawn" };
    }
    if (kind === "dm-bots") return { type: "dmBots", ids: rest.trim().split(/\s+/).filter((w) => /^\d+$/.test(w)).map(Number) };
    // stats and builds, slice 2: whether a life is in progress (`life 1`;
    // `life 0`: choose a body), and the six named bodies to choose from
    if (kind === "life 0" || kind === "life 1") return { type: "life", on: kind === "life 1" };
    if (kind === "lineup") {
      const bodies = [];
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        // (creatures 1a: a woman's line ends ` female`)
        const female = w.length === 9 && w[8] === "female";
        if (w.length !== 8 && !female) continue;
        const n = ints([w[0], ...w.slice(2, 8)].join(" "));
        if (!n || !/^[a-z-]+$/.test(w[1])) continue;
        const b = { index: n[0], name: w[1], figures: { frame: n[1], muscle: n[2], fat: n[3], endurance: n[4], speed: n[5], weight: n[6] } };
        if (female) b.form = 1;
        bodies.push(b);
      }
      return { type: "lineup", bodies };
    }
    // (the new-game screens) the starting kits: one `<index> <name>` line each
    // (shellshock: a guns-only kit's line has a third word, `guns`; a kit
    // out of play, `off`: it keeps its index and is offered nowhere)
    if (kind === "kits") {
      const kits = [], guns = [], off = [];
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        if ((w.length === 2 || (w.length === 3 && (w[2] === "guns" || w[2] === "off"))) && /^\d+$/.test(w[0]) && /^[a-z-]+$/.test(w[1])) {
          kits[Number(w[0])] = w[1];
          if (w[2] === "guns") guns.push(Number(w[0]));
          if (w[2] === "off") off.push(Number(w[0]));
        }
      }
      return { type: "kits", kits: kits.filter((k) => k !== undefined), guns, off };
    }
    if (kind === "figures") {
      // stats and builds: one `<body> <frame> <muscle> <fat> <endurance>
      // <speed> <weight_g>` line per standing body (figures per mille)
      const figures = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (!n || n.length !== 7) continue;
        figures.set(n[0], { frame: n[1], muscle: n[2], fat: n[3], endurance: n[4], speed: n[5], weight: n[6] });
      }
      return { type: "figures", figures };
    }
    if (kind === "eyes") {
      const eyes = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 3 && n[1] >= 0 && n[2] >= 0) eyes.set(n[0], [n[1], n[2]]);
      }
      return { type: "eyes", eyes };
    }
    if (kind === "grabs") {
      // (grappling, slice 1) one `<holder> <holding part> <target> <part>
      // <ms held> <act> <ms in act> <work>` line per hold that stands
      const grabs = [];
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 8) grabs.push({ holder: n[0], by: n[1], target: n[2], part: n[3], heldMs: n[4], act: n[5], actMs: n[6], work: n[7] });
      }
      return { type: "grabs", grabs };
    }
    if (kind === "wrestled") {
      const w = rest.trim().split(/\s+/), n = ints(`${w[0]} ${w[1]} ${w[3]} ${w[4]}`);
      if (n && w.length === 5) return { type: "wrestled", body: n[0], hand: n[1], kind: w[2], a: n[2], b: n[3] };
    }
    if (kind === "struggled") {
      const n = ints(rest);
      if (n && n.length === 3) return { type: "struggled", body: n[0], freed: n[1], of: n[2] };
    }
    if (kind === "organs") {
      // (blood, slice 4) one `<body> <retch_ago_ms> <retch_every_ms>
      // <breathless_ms>` line per body
      const organs = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 4 && n.slice(1).every((v) => v >= 0)) organs.set(n[0], { retchAgoMs: n[1], everyMs: n[2], breathlessMs: n[3] });
      }
      return { type: "organs", organs };
    }
    // (weather, slice 1) the grid: `grid` (everything: `at <epoch> <step>`,
    // a `c <chunk> <col> <floor> <mat> <packed> <loose> <ice> <water> <kind>
    // <tint> <f0> <f1> <f2> <f3>` line a stack, then `gridc` lines), a
    // change `gridc <step> pour <x> <y> <z> <units>`, the server's step
    // `gridt <step>`, its sum `gridh <step> <sum>`. (Slice 2) `at <epoch>
    // <step> <rain>`; a change `gridc <step> rain <pm>`
    const gridChange = (line) => {
      const w = line.trim().split(/\s+/);
      if (w[0] === "gridc" && w[2] === "rain" && w.length === 4) {
        const st = Number(w[1]), pm = Number(w[3]);
        return Number.isInteger(st) && Number.isInteger(pm) ? { step: st, kind: "rain", pm } : null;
      }
      // (weather, slice 3) `gridc <step> snow <pm>`, `fill <units>`, `press
      // <x> <y> <z> <dx> <dz> <hl> <hw> <keep>`, `dig <x> <y> <z> <r> <dx>
      // <dz> <bite>`, `melt <x> <y> <z> <r> <units> <water>`
      // (weather, slice 4) `gridc <step> wind <pm> <dir> <gust>`
      // (weather, slice 5) `gridc <step> fog <pm>`
      // (weather, slice 7) `gridc <step> spill <x> <y> <z> <units> <kind>`,
      // `ignite <x> <y> <z> <r>`
      // (fix-ups) `gridc <step> stain <kind> (<x> <y> <z> <n>)…`, up to 8 spots
      if (w[0] === "gridc" && w[2] === "stain" && w.length >= 8 && (w.length - 4) % 4 === 0) {
        const st = Number(w[1]), n = w.slice(3).map(Number);
        if (!Number.isInteger(st) || !n.every(Number.isInteger)) return null;
        const spots = [];
        for (let q = 1; q + 3 < n.length; q += 4) spots.push(n.slice(q, q + 4));
        return { step: st, kind: "stain", liquid: n[0], spots };
      }
      const SNOW = { snow: 1, fill: 1, press: 8, dig: 7, melt: 6, wind: 3, fog: 1, spill: 5, ignite: 4 };
      if (w[0] === "gridc" && Object.hasOwn(SNOW, w[2]) && w.length === 3 + SNOW[w[2]]) {
        const st = Number(w[1]), n = w.slice(3).map(Number);
        if (!Number.isInteger(st) || !n.every(Number.isInteger)) return null;
        if (w[2] === "snow") return { step: st, kind: "snow", pm: n[0] };
        if (w[2] === "fill") return { step: st, kind: "fill", units: n[0] };
        if (w[2] === "fog") return { step: st, kind: "fog", pm: n[0] };
        if (w[2] === "spill") return { step: st, kind: "spill", at: n.slice(0, 3), units: n[3], liquid: n[4] };
        if (w[2] === "ignite") return { step: st, kind: "ignite", at: n.slice(0, 3), r: n[3] };
        if (w[2] === "wind") return { step: st, kind: "wind", pm: n[0], dir: n[1], gust: n[2] };
        if (w[2] === "press") return { step: st, kind: "press", at: n.slice(0, 3), dir: [n[3], n[4]], hl: n[5], hw: n[6], keep: n[7] };
        if (w[2] === "dig") return { step: st, kind: "dig", at: n.slice(0, 3), r: n[3], dir: [n[4], n[5]], bite: n[6] };
        return { step: st, kind: "melt", at: n.slice(0, 3), r: n[3], units: n[4], water: n[5] };
      }
      if (w[0] !== "gridc" || w[2] !== "pour" || w.length !== 7) return null;
      const n = w.slice(3).map(Number), st = Number(w[1]);
      if (!Number.isInteger(st) || !n.every(Number.isInteger)) return null;
      return { step: st, kind: "pour", at: [n[0], n[1], n[2]], units: n[3] };
    };
    if (kind === "grid") {
      const lines = rest.split("\n"), head = /^at (\d+) (\d+)(?: (\d+))?(?: (\d+) (\d+) (\d+))?(?: (\d+) (\d+) (\d+) (\d+) (\d+) (\d+))?(?: (\d+))?$/.exec((lines[0] || "").trim());
      if (!head) return null;
      const cells = [], changes = [];
      for (const line of lines.slice(1)) {
        if (line.startsWith("gridc ")) { const c = gridChange(line); if (c) changes.push(c); continue; }
        const w = line.trim().split(/\s+/);
        if (w[0] !== "c" || w.length < 15 || w.length > 19) continue; // (weather, slice 3: and `fell`; slice 7: and `dye`; fix-ups: `stain`, `bled`)
        const n = w.slice(1).map(Number);
        if (!n.every(Number.isInteger)) continue;
        cells.push({ ck: n[0], col: n[1], floor: n[2], mat: n[3], packed: n[4], loose: n[5], ice: n[6], water: n[7], kind: n[8], tint: n[9], flow: n.slice(10, 14), fell: n.length > 14 ? n[14] : 0, dye: n.length > 15 ? n[15] : 0, stain: n.length > 16 ? n[16] : 0, bled: n.length > 17 ? n[17] : 0 });
      }
      return { type: "grid", epoch: Number(head[1]), step: Number(head[2]), rain: head[3] === undefined ? 0 : Number(head[3]),
        snow: head[4] === undefined ? 0 : Number(head[4]), fallen: head[5] === undefined ? 0 : Number(head[5]), fallRem: head[6] === undefined ? 0 : Number(head[6]), cells, changes, // (weather, slice 3)
        wind: Number(head[7] || 0), windDir: Number(head[8] || 0), gust: Number(head[9] || 0), drifted: Number(head[10] || 0), driftRem: Number(head[11] || 0), driftOct: Number(head[12] || 0), fog: Number(head[13] || 0) }; // (weather, slice 4; slice 5: the fog)
    }
    if (kind.startsWith("gridc ")) { const c = gridChange(kind); return c ? { type: "gridChange", change: c } : null; }
    if (kind.startsWith("gridt ")) { const st = Number(kind.slice(6)); return Number.isInteger(st) ? { type: "gridClock", step: st } : null; }
    if (kind.startsWith("gridh ")) {
      const w = kind.split(" ").map(Number);
      return w.length === 3 && Number.isInteger(w[1]) && Number.isInteger(w[2]) ? { type: "gridSum", step: w[1], sum: w[2] } : null;
    }
    if (kind === "water") {
      // (hazards, slice 2) `sluice <0|1>` (1 shut), then one `<basin>
      // <level_mm> <toward_mm>` line per basin of the plan; the levels as
      // the server had them when it sent the frame
      const lines = rest.split("\n").filter((l) => l.trim() !== "");
      const head = /^sluice ([01])$/.exec((lines[0] || "").trim());
      if (!head) return null;
      const levels = [];
      for (const line of lines.slice(1)) {
        const n = ints(line);
        if (n && n.length === 3 && n[0] >= 0) levels.push({ basin: n[0], level: n[1], toward: n[2] });
      }
      return { type: "water", shut: head[1] === "1", levels };
    }
    if (kind === "fire") {
      // (hazards, slice 3) what burns, smokes or is hot: `b <block> <heat>
      // <lit 0|1> <oil_ml>`, `s <room> <smoke per mille>`, `i <item> <lit
      // 0|1> <heat>`, `o <body> <aflame bits> <oiled 0|1> <hottest metal>`
      const blocks = new Map(), smoke = new Map(), items = new Map(), bodies = new Map();
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/), n = ints(w.slice(1).join(" "));
        if (!n) continue;
        if (w[0] === "b" && n.length === 4 && n[0] >= 0) blocks.set(n[0], { heat: n[1], lit: n[2] === 1, oil: n[3] });
        else if (w[0] === "s" && n.length === 2 && n[0] >= 0) smoke.set(n[0], n[1]);
        else if (w[0] === "i" && n.length === 3 && n[0] >= 0) items.set(n[0], { lit: n[1] === 1, heat: n[2] });
        else if (w[0] === "o" && n.length === 4 && n[0] >= 0) bodies.set(n[0], { aflame: n[1], oiled: n[2] === 1, metal: n[3] });
      }
      return { type: "fire", blocks, smoke, items, bodies };
    }
    if (kind === "mech") {
      // (hazards, slice 4) one `<mech> <from> <rate> <start_rel_ms>
      // <stop_rel_ms> <mode>` line per mechanism with a motion of its own
      // (times from when the frame was sent; stop −1: never)
      const rows = [];
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 6 && n[0] >= 0 && n[5] >= 0 && n[5] <= 2) rows.push({ mech: n[0], from: n[1], rate: n[2], start: n[3], stop: n[4], mode: n[5] });
      }
      return { type: "mech", rows };
    }
    if (kind === "lit") {
      // (hazards, slice 3) the answer to a `light`: `<body> torch`, `<body>
      // arrow <item>` or `<body> hot`
      const w = rest.trim().split(/\s+/), body = Number(w[0]);
      if (!Number.isInteger(body) || !["torch", "arrow", "hot"].includes(w[1])) return null;
      return { type: "lit", body, what: w[1], item: w[1] === "arrow" ? Number(w[2]) : null };
    }
    if (kind === "float") {
      // (hazards, slice 2) one `<body> <density kg/m³>` line per body
      const floats = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 2 && n[1] > 0) floats.set(n[0], n[1]);
      }
      return { type: "float", floats };
    }
    if (kind === "weather") {
      // (weather, slice 9) the run's weather: `<kind> <windy> <rain> <snow>
      // <fog> <wind> <wind_dir> <gust> <hour_cm> <start_cm> <bouts>
      // <forced>`, or `-` (none drawn)
      const n = ints(rest.trim());
      if (!n || n.length !== 12) return { type: "weather", weather: null };
      const [k, windy, rain, snow, fog, wind, windDir, gust, hourCm, startCm, bouts, forced] = n;
      return { type: "weather", weather: { kind: k, windy, rain, snow, fog, wind, windDir, gust, hourCm, startCm, bouts, forced } };
    }
    if (kind === "warmth") {
      // (weather, slice 6) one `<body> <chill_pm> <rate_pm_min> <air_dc>`
      // line per body with a chill
      const warmth = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 4 && n[1] >= 0) warmth.set(n[0], { chill: n[1], rate: n[2], air: n[3] });
      }
      return { type: "warmth", warmth };
    }
    if (kind === "warmcheck") {
      // (rules as data, slice 4) per body the page's facts and the
      // server's: `<body> <wet> <wind> <fire> <effort> <roof>` twice (the
      // server's `-` while it has none)
      const rows = [];
      for (const line of rest.split("\n")) {
        const w = line.trim().split(/\s+/);
        if (w.length !== 11) continue;
        const num = (x) => (x === "-" ? null : Number(x));
        rows.push({ body: Number(w[0]), page: w.slice(1, 6).map(num), server: w.slice(6, 11).map(num) });
      }
      return { type: "warmcheck", rows };
    }
    if (kind === "pain") {
      // (blood, slice 3) one `<body> <pain> <wear_pm> <flinch_ms> <surge_ms>
      // <crash_ms> <grit>` line per body
      const pain = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 7 && n.slice(1).every((v) => v >= 0)) pain.set(n[0], { pain: n[1], wearPm: n[2], flinchMs: n[3], surgeMs: n[4], crashMs: n[5], grit: n[6] });
      }
      return { type: "pain", pain };
    }
    if (kind === "kind") {
      // (creatures 1a) one `<body> <kind> <form>` line per body that is not
      // a male human (form 1: a woman)
      const kinds = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        // (body cosmetics: and a fourth, its chosen look, Groom's code)
        if (n && n.length === 3 && n[1] >= 0 && n[2] >= 0) kinds.set(n[0], { kind: n[1], form: n[2] });
        else if (n && n.length === 4 && n[1] >= 0 && n[2] >= 0 && n[3] >= 0) kinds.set(n[0], { kind: n[1], form: n[2], look: n[3] });
      }
      return { type: "kind", kinds };
    }
    if (kind === "blood") {
      // (blood, slice 1) one `<body> <left_pm> <undead>` line per body
      const blood = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        // (slice 2: then its clotting figure, per mille)
        if (n && (n.length === 3 || n.length === 4) && n[1] >= 0 && n[1] <= 1000) blood.set(n[0], { pm: n[1], undead: n[2] === 1, clotting: n.length === 4 ? n[3] : 1000 });
      }
      return { type: "blood", blood };
    }
    // `wounds~`: only the wounds new or changed since the last frame, and a
    // bare `<body> <seq>` line for each wound gone; `connect` applies it
    // over the last whole set and hands on the whole set
    if (kind === "wounds" || kind === "wounds~") {
      const wounds = new Map(), gone = [];
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 2 && kind === "wounds~") gone.push(`${n[0]}:${n[1]}`);
        if (!n || n.length < 13) continue; // later fields, if any, are not known here
        const [body, seq, part, cx, cy, cz, ox, oy, oz, size, cls, severed, atMs] = n;
        const w = { body, seq, part: near(part), cell: [cx, cy, cz], out: [ox, oy, oz], size, cls, severed: severed !== 0, atMs };
        // (blood, slice 1: its drain, µl/s, and whether it opened an
        // artery, is inner and opened the heart)
        if (n.length >= 17) Object.assign(w, { drain: n[13], artery: n[14] !== 0, inner: n[15] !== 0, core: n[16] !== 0 });
        // (blood, slice 2: the rolls tied on it)
        if (n.length >= 18) w.rolls = n[17];
        // (slice 4: whether it spilled the intestines)
        if (n.length >= 19) w.spilled = n[18] !== 0;
        // (the bow, slice 3: whether an arrow is lodged in it: its drain a
        // step lower, and it cannot be wrapped)
        if (n.length >= 20) w.plugged = n[19] !== 0;
        wounds.set(`${body}:${seq}`, w);
      }
      return kind === "wounds" ? { type: "wounds", wounds } : { type: "wounds", wounds, gone, partial: true };
    }
    return null;
  }

  // A `paint` frame (binary kind 3): count u32, then per entry a tag u8:
  // 0 a body voxel (body u32, part u8, x i8, y i8, z i8, strength u8), 1 a
  // field wall's cell (surface u8, u i16, v i16, strength u8), (bodies,
  // slice 3) 2 a block face's cell (block u32, face u8, u i16, v i16,
  // strength u8). Null if it is cut short or has an unknown tag.
  function decodePaint(view) {
    if (view.byteLength < 5) return null;
    const count = view.getUint32(1, true), entries = [];
    let at = 5;
    for (let i = 0; i < count; i++) {
      if (at >= view.byteLength) return null;
      const tag = view.getUint8(at);
      if (tag === 0 && at + 10 <= view.byteLength) {
        entries.push({
          kind: "body", body: view.getUint32(at + 1, true), part: near(view.getUint8(at + 5)),
          x: view.getInt8(at + 6), y: view.getInt8(at + 7), z: view.getInt8(at + 8), s: view.getUint8(at + 9),
        });
        at += 10;
      } else if (tag === 1 && at + 7 <= view.byteLength) {
        entries.push({ kind: "arena", surface: view.getUint8(at + 1), u: view.getInt16(at + 2, true), v: view.getInt16(at + 4, true), s: view.getUint8(at + 6) });
        at += 7;
      } else if (tag === 2 && at + 11 <= view.byteLength) {
        entries.push({ kind: "face", block: view.getUint32(at + 1, true), face: view.getUint8(at + 5), u: view.getInt16(at + 6, true), v: view.getInt16(at + 8, true), s: view.getUint8(at + 10) });
        at += 11;
      } else return null;
    }
    return { type: "paint", entries };
  }

  // Read directly from either layout. In a column frame, successive bytes
  // of the same row are count bytes apart, even within an i16.
  function itemVoxel(view, at, stride) {
    const u = (k) => view.getUint8(at + k * stride);
    const signed = (k) => u(k) + 256 * view.getInt8(at + (k + 1) * stride);
    return {
      x: signed(0), y: signed(2), z: signed(4),
      material: u(6), purpose: u(7), zone: u(8), state: u(9), mark: u(10), rgb: [u(11), u(12), u(13)], part: u(14),
    };
  }

  function decodeItem(view, kind) {
    const item = view.getUint32(1, true), count = view.getUint32(5, true);
    const keyed = kind === 136, columns = keyed || kind === 133;
    const start = keyed ? HEADER + 8 : HEADER;
    const size = start + (keyed ? ITEM_VOXEL + 2 : ITEM_VOXEL) * count;
    if (columns ? view.byteLength !== size : view.byteLength < size) return null;
    if (keyed && count > 65536) return null;
    const voxels = new Array(count), keys = keyed ? new Array(count) : null;
    for (let i = 0; i < count; i++) {
      const at = start + (columns ? i : ITEM_VOXEL * i);
      if (keyed) {
        // The server encodes key - row number, so intact runs compress.
        const off = at + ITEM_VOXEL * count;
        const key = i + view.getUint8(off) + 256 * view.getUint8(off + count);
        if (key > 65535 || (i && key <= keys[i - 1])) return null;
        keys[i] = key;
      }
      voxels[i] = itemVoxel(view, at, columns ? count : 1);
    }
    if (keyed) return { type: "itemVoxels", item, voxels, keys, epoch: view.getBigUint64(HEADER, true) };
    return { type: "itemVoxels", item, voxels };
  }

  function decodeItemPatch(view) {
    const item = view.getUint32(1, true), count = view.getUint32(5, true);
    let at = HEADER + 16;
    if (count > 65536 || at + 3 * count > view.byteLength) return null;
    const before = view.getBigUint64(HEADER, true), epoch = view.getBigUint64(HEADER + 8, true);
    if (epoch <= before) return null;
    const changes = new Array(count);
    for (let i = 0; i < count; i++) {
      if (at + 3 > view.byteLength) return null;
      const key = view.getUint16(at, true), op = view.getUint8(at + 2);
      if (op > 1 || (i && key <= changes[i - 1].key)) return null;
      at += 3;
      if (op && at + ITEM_VOXEL > view.byteLength) return null;
      changes[i] = { key, voxel: op ? itemVoxel(view, at, 1) : null };
      if (op) at += ITEM_VOXEL;
    }
    return at === view.byteLength ? { type: "itemPatch", item, before, epoch, changes } : null;
  }

  // Fold3 keys survive earlier deletions. Walk both sorted lists once,
  // sharing unchanged cells. Inserts always arrive in a full snapshot.
  function applyItemPatch(previous, msg, convert = (v) => v) {
    if (!previous?.keys || previous.cells?.length !== previous.keys.length ||
        previous.epoch !== msg.before || msg.epoch <= msg.before) return null;
    const keys = [], cells = [];
    let next = 0;
    for (let i = 0; i < previous.keys.length; i++) {
      const key = previous.keys[i], change = msg.changes[next];
      if (change && change.key < key) return null;
      if (change && change.key === key) {
        next++;
        if (change.voxel === null) continue;
        cells.push(convert(change.voxel));
      } else cells.push(previous.cells[i]);
      keys.push(key);
    }
    return next === msg.changes.length ? { cells, keys, epoch: msg.epoch } : null;
  }

  function decodeBinary(data) {
    if (data.byteLength < 1) return null;
    const view = new DataView(data);
    const kind = view.getUint8(0);
    if (kind === 3) return decodePaint(view);
    // (deathmatch, slice 3) kind 7: every body's pose (Dm.decode)
    if (kind === 7) return window.Dm ? window.Dm.decode(view) : null;
    if (data.byteLength < HEADER) return null;
    if (kind === 5 || kind === 133 || kind === 136) return decodeItem(view, kind);
    if (kind === 9) return decodeItemPatch(view);
    // (the new-game screens, slice 3) kind 6: a starting kit's look on a
    // lineup body (`index × 16 + kit` where an item has its id), its cells
    // laid out as an item's voxels
    if (kind === 6) {
      const it = decodeItem(view, kind);
      return it && { type: "kitLook", index: Math.floor(it.item / 16), kit: it.item % 16, cells: it.voxels.map((v) => ({ part: v.part, x: v.x, y: v.y, z: v.z, rgb: v.rgb })) };
    }
    const columns = kind === 129 || kind === 130;
    if (!columns && kind !== 1 && kind !== 2 && kind !== 4) return null;
    const body = view.getUint32(1, true), count = view.getUint32(5, true);
    const size = HEADER + VOXEL * count, stride = columns ? count : 1;
    if (columns ? data.byteLength !== size : data.byteLength < size) return null;
    const voxels = new Array(count), changes = kind === 2 || kind === 130;
    // (a creature with parts of its own, by any voxel that is one of them: a
    // new one is made a man and then the creature, and its changes begin with
    // the man's voxels taken out. By the first alone the page kept the giant
    // crab for a man, and threw every frame)
    let plan = null;
    if (window.Plans) for (let i = 0; i < count && !plan; i++) plan = window.Plans.of(view.getUint8(HEADER + (columns ? i : VOXEL * i)));
    let kept = 0;
    for (let i = 0; i < count; i++) {
      const at = HEADER + (columns ? i : VOXEL * i), state = view.getUint8(at + 5 * stride);
      if (plan && !window.Plans.of(view.getUint8(at))) continue; // (the man's it was: gone with his set, remadeAs)
      const v = {
        part: near(view.getUint8(at)), x: view.getInt8(at + stride), y: view.getInt8(at + 2 * stride), z: view.getInt8(at + 3 * stride),
        tissue: view.getUint8(at + 4 * stride), state, mark: view.getUint8(at + 6 * stride),
      };
      if (changes) v.removed = state === REMOVED;
      voxels[kept++] = v;
    }
    voxels.length = kept;
    // (kind 4, stats and builds 2: a named body to choose, its place in
    // the lineup where a snapshot has its body id)
    if (kind === 4) return { type: "lineupBody", index: body, voxels };
    return changes ? { type: "changes", body, changes: voxels, plan } : { type: "snapshot", body, voxels, plan };
  }

  // One message, or null for a frame this client does not know.
  function decode(data) {
    return typeof data === "string" ? decodeText(data) : decodeBinary(data);
  }

  // Whether an `arms` message can stand in for the current arms: it has
  // its `weapons` and `attacks` objects, and a row for the weapon
  // `weaponId` when one is given (the weapon held now; none: any will do).
  function usableArms(msg, weaponId) {
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    return isObj(msg) && isObj(msg.weapons) && isObj(msg.attacks) && (weaponId == null || isObj(msg.weapons[weaponId]));
  }

  // Opens `url`, hands each decoded message to `handlers[type]`, calls
  // `handlers.close()` (if given) when the socket closes, and reconnects a
  // second later. `send` drops text while disconnected, and returns whether
  // it went; `connected()` says whether it would.
  //
  // (Cached plans) A `place` frame naming its plan's file (`from`) is held,
  // and every message after it, while the text is fetched (the browser
  // caches it for good: its path changes with it; this page keeps it too,
  // for a reconnect), then handed on with `plan` filled in, in order. A
  // fetch that fails closes the socket: the reconnect asks again.
  const plans = new Map(); // path → its text, or the fetch of it
  // (`from`: the text's promise, where the place's worker is fetching it
  // already: asked for once, as Chrome holds a second fetch of a file being
  // cached for up to 20 s; if that fails it is fetched here)
  const planText = (path, from = null) => {
    if (!plans.has(path)) {
      const here = () => fetch(path).then((r) => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.text(); });
      const got = from ? from.catch(here) : here();
      plans.set(path, got);
      got.then((text) => plans.set(path, text), () => plans.delete(path));
    }
    return plans.get(path);
  };
  function prefetchPlan(path, from = null) {
    // Only a successful authoritative place frame can use this text. A
    // failed hint is evicted by planText so a later frame can retry.
    if (typeof path === "string" && /^\/place\/[a-z]+\.txt\?h=[0-9a-f]{16}$/.test(path) && typeof fetch === "function") {
      return planText(path, from); // (its text, or the promise of it)
    }
    return null;
  }
  // The whole set of wounds after `msg`: its own, or (`wounds~`) `last`
  // with its wounds set and its gone ones dropped, in body, sequence order
  // as a whole frame has them.
  function woundsOver(last, msg) {
    if (!msg.partial) return msg.wounds;
    const next = new Map(last);
    for (const key of msg.gone) next.delete(key);
    for (const [key, w] of msg.wounds) next.set(key, w);
    return new Map([...next].sort(([, a], [, b]) => a.body - b.body || a.seq - b.seq));
  }

  function connect(url, handlers) {
    let socket = null;
    const open = () => {
      const s = socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      let held = null; // messages waiting on a plan's fetch, or null
      let wounds = new Map(); // the last whole set of wounds (`wounds~` is applied over it)
      const hand = (msg) => {
        if (msg && msg.type === "wounds") msg = { type: "wounds", wounds: wounds = woundsOver(wounds, msg) };
        const handler = msg && handlers[msg.type];
        if (handler) handler(msg);
      };
      const take = (msg) => {
        if (held) { held.push(msg); return; }
        if (!msg || msg.type !== "place" || !msg.from) { hand(msg); return; }
        const text = planText(msg.from);
        if (typeof text === "string") { hand({ ...msg, plan: text }); return; }
        held = [];
        text.then(
          (plan) => {
            if (socket !== s) return;
            const after = held;
            held = null;
            hand({ ...msg, plan });
            for (const m of after) take(m);
          },
          (e) => { console.error("place: could not fetch the plan", e); if (socket === s) s.close(); },
        );
      };
      socket.onmessage = (event) => take(decode(event.data));
      socket.onclose = () => {
        if (handlers.close) handlers.close();
        setTimeout(open, 1000);
      };
    };
    open();
    return {
      send: (text) => {
        if (!socket || socket.readyState !== 1) return false;
        socket.send(text);
        return true;
      },
      connected: () => !!socket && socket.readyState === 1,
    };
  }

  return { decode, woundsOver, applyItemPatch, usableArms, connect, prefetchPlan };
})();
