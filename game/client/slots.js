// Quick-switch numbers (Ed, 2026-12-18): the number row 1-9 picks what
// you carry. Each weapon on the body (in a hand, in the sheath, on the
// back, at the hip or the back strap, in a pouch) and the grenades on the
// vest get a number when they come onto the body, the lowest free one, and
// keep it while they stay on you, wherever they move; the lower right
// corner shows it. Pressing it takes that thing into your hand: what the
// hand held goes away first (the server's stow: the sheath, else the
// first free place it fits), then the thing is drawn. The grenades' number
// readies a grenade in the hand; a click then pulls the pin and letting go
// throws it (main.js fragFrame).
//
//   Slots.create() → s
//   Slots.entries(v) → [{ key, item, weapon, at }] what has a number, in
//     the order they are numbered (hands, sheath, back, hip, strap,
//     pouches, the grenades). v: { holds [left, right] ({ item, weapon }
//     or null), stowed, back ({ item, weapon } or null), hung
//     [{ spot, item, weapon }], pouches [{ slot, item, weapon }],
//     isWeapon(name) }. Pouch weapons of one kind share one number (the
//     first is drawn), as the grenades do.
//   Slots.assign(s, entries) → Map key → number: the kept numbers, the
//     gone ones freed, the new ones the lowest free (none past 9)
//   Slots.keyOf(place, x) → the key a bar row's thing goes by
//   Slots.plan(entry, v, hand, moveMs) → { lines: [{ line, after }] } |
//     { grenade: true } | { bow: true } | { refuse } | null (in hand already)
window.Slots = (() => {
  const MAX = 9;
  const GRENADE = "frag";
  // (the server's grenade::FIRST.., WORN, PRIMED; loot: and the bandolier's, grenade::MORE_FIRST.., MORE)
  const GRENADE_SLOTS = [5, 6, 7, ...Array.from({ length: 14 }, (_, k) => 32 + k)];

  const create = () => ({ by: new Map() });

  const keyOf = (place, x) => (place === "grenade" ? "frag" : place === "pouch" ? `pouch:${x.weapon}` : `item:${x.item}`);

  function entries(v) {
    const out = [], seen = new Set();
    const add = (key, x, at) => { if (seen.has(key)) return; seen.add(key); out.push({ key, item: x.item, weapon: x.weapon, at }); };
    const [l, r] = v.holds || [null, null];
    if (r && r.weapon) add(keyOf("item", r), r, { kind: "hand", hand: 1 });
    if (l && l.weapon) add(keyOf("item", l), l, { kind: "hand", hand: 0 });
    if (v.stowed && v.stowed.weapon) add(keyOf("item", v.stowed), v.stowed, { kind: "sheath" });
    if (v.back && v.back.weapon) add(keyOf("item", v.back), v.back, { kind: "back" });
    for (const h of (v.hung || []).filter((x) => x.spot < 2).sort((a, b) => a.spot - b.spot)) if (h.weapon) add(keyOf("item", h), h, { kind: "hung", spot: h.spot });
    const isWeapon = v.isWeapon || (() => false);
    for (const p of [...(v.pouches || [])].sort((a, b) => a.slot - b.slot)) {
      if (p.weapon === GRENADE || /-mag$/.test(p.weapon) || !isWeapon(p.weapon)) continue;
      add(keyOf("pouch", p), p, { kind: "belt", slot: p.slot });
    }
    const frag = (v.pouches || []).find((p) => p.weapon === GRENADE && GRENADE_SLOTS.includes(p.slot));
    if (frag) add("frag", frag, { kind: "grenade" });
    return out;
  }

  function assign(s, list) {
    const now = new Set(list.map((e) => e.key));
    for (const k of [...s.by.keys()]) if (!now.has(k)) s.by.delete(k);
    const taken = new Set(s.by.values());
    for (const e of list) {
      if (s.by.has(e.key)) continue;
      let n = 1;
      while (taken.has(n) && n <= MAX) n++;
      if (n > MAX) continue;
      s.by.set(e.key, n);
      taken.add(n);
    }
    return s.by;
  }

  // What pressing `e`'s number sends, with `hand` (0 | 1) the hand to fill.
  function plan(e, v, hand, moveMs = 500) {
    if (!e) return null;
    if (e.at.kind === "hand") return null;
    if (e.at.kind === "grenade") return { grenade: true };
    if (e.at.kind === "back") return { bow: true };
    const held = (v.holds || [])[hand];
    const draw = e.at.kind === "sheath" ? `draw 1 ${hand}`
      : e.at.kind === "hung" ? `unhang 1 ${e.at.spot} ${hand}`
      : e.at.kind === "belt" ? `unbelt 1 ${e.at.slot} ${hand}`
      : null;
    if (!draw) return null;
    if (!held || !held.weapon) return { lines: [{ line: draw, after: 0 }] };
    return { lines: [{ line: `stow 1 ${hand}`, after: 0 }, { line: draw, after: moveMs + 60 }] };
  }

  return { create, entries, assign, keyOf, plan, MAX, GRENADE };
})();
