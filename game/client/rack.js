// The weapon rack on the wall behind the player's spawn, and hold-E to swap.
//
// The player spawns at z = −4 facing the clone along +z, so the wall behind
// it is the −z wall (z = −ARENA_HALF). The rack is centred on it: eight places
// 0.6 m apart at 1.2 m height, place 0 at −x (the left as the player faces
// the wall), each facing into the arena (+z; yaw π in movement.js's
// convention). It stands 8 cm off the wall, inside the 0.4 m the player's
// hull keeps from it, so it blocks nothing.
//
// What hangs where is the server's `rack` frame (Net: a map place → { item,
// weapon } or null). Each weapon is drawn with its hand model (Weapons.model)
// hanging vertically, point or head down from just under the bar; the spear
// stands upright on its butt; a shield (stage 3D-3) flat against the wall,
// face out, its top under the bar; the gloves as a pair of boxing gloves
// (Weapons.glove) hanging cuff up, side by side.
// The bar and pegs are a darker shade of the wall.
//
// A swap: facing a filled place within REACH (or standing within ITEM_REACH
// of a weapon on the floor; the nearer wins), holding E for HOLD_S sends
// `swap rack <place>` (or `swap floor <item body id>`); the server answers
// with `holds`, `rack` and `pieces` frames, or `error\nswap: …`. A hold
// fires once: E must be let go before it can fire again.
//
// The clone's rack (stage 3E-5): a second rack of nine, mirrored on the +z
// wall behind the clone's spawn, places 9..17 (place 9 + p holds a copy of
// what place p does, and sits where place p would seen from the clone's
// side: place 9 at +x, the left as the clone faces its wall), facing into
// the arena (−z; yaw 0). Either fighter takes from either rack.
//
// The second row (the nine second-row weapons): each rack goes on along its
// wall with nine more places, the player's 18..26 and the clone's 27..35
// (place 27 + p a copy of place 18 + p, mirrored as the first row is),
// ROW_SHIFT further along (+x on the player's wall, the same 0.6 m apart,
// so the two rows read as one rack of eighteen) and hung higher, at
// HEIGHT2: the zweihander's 1.3 m blade hangs clear of the floor and its
// grip under 2.1 m. It stands beside the first row, not above it: a take
// is aimed by where the body stands and faces (horizontally), so two
// places one above the other could not be told apart. Its bars are BAR3
// (the player's) and BAR4 (the clone's), its places' bodies from FIRST2
// (`bodyOf`). The clone's own choices (its gear, its re-arming, its keeping
// off the racks) see only the first row (places 0..ROW): it fights as it
// did before the second row came.
//
// The third row (weapons, batch 2: the épée, the ice pick, the pickaxe, the
// glaive and the colossal sword): five more places on each rack wall, the
// player's 48..52 and the clone's 53..57 (place 53 + q a copy of 48 + q,
// mirrored), after the torches' and pots' places so no place moves. They
// hang on the first row's other side, past the bow, THIRD_SPACING apart
// (closer than the rows' 0.6 m: the keep's gate is near) and at HEIGHT3,
// high enough that the glaive's and the colossal sword's long blades hang
// clear of the floor; place 48 (the épée) furthest out, the colossal sword
// nearest the bow. Their bars are BAR5 (the player's) and BAR6 (the
// clone's), their places' bodies from THIRD_BODY. The clone's choices see
// none of them.
window.Rack = (() => {
  // (the bow, ranged slice 1: and the two bows' places after both rows,
  // BOWS)
  const PER = 9, ROW = 2 * PER, BOWS = 2, SPACING = 0.6, HEIGHT = 1.2;
  // (hazards, slice 3) the sconces' torches and the tower's oil pots, on
  // places of their own after the bows' (the server's fire::SCONCES and
  // fire::SHELVES): each at its anchor of the place, upright, taken with E
  // as from the rack; nobody's rack
  const FIRE_FIRST = 2 * ROW + BOWS;
  const FIRE_ANCHORS = ["torch-keep-n", "torch-keep-e", "torch-undercroft", "torch-tower", "oil-1", "oil-2", "oil-3", "oil-4", "oil-5", "oil-6"];
  const FIRE_ITEM = 1 << 22; // (the server's fire::FIRST)
  const FIRE_BODY = 170; // their drawn bodies, 170..179 (clear of the stands' 160..167)
  const FIRE_RISE = 1.6; // (m) the most a fire place may be over or under a body's middle, reached
  // (weapons, batch 2) the third row's places, after the fire places
  const THIRD = 5, THIRD_FIRST = FIRE_FIRST + FIRE_ANCHORS.length;
  const isFire = (place) => place >= FIRE_FIRST && place < THIRD_FIRST;
  const isThird = (place) => place >= THIRD_FIRST && place < THIRD_FIRST + 2 * THIRD;
  // (firearms, slice 1) the guns' places after the third row's (the
  // server's gun::PLACES): the player's pistol at GUN_FIRST on its rack,
  // the clone's at GUN_FIRST + 1 on its; drawn as GUN_BODY + 0, 1 (192, 193: past the third row's bars)
  const GUN_FIRST = THIRD_FIRST + 2 * THIRD, GUN_ITEM = 1 << 23, GUN_BODY = 192, GUN_X = 6.5;
  // (slice 3: the revolvers GUN_FIRST + 2, 3 and the rifles + 4, 5, each
  // pair the player's then the clone's; drawn as GUN_BODY + 2..5, 194..197)
  const GUNS = 6, GUN_STEP = 0.5;
  const isGun = (place) => place >= GUN_FIRST && place < GUN_FIRST + GUNS;
  // (ranged part 3, slice 5) the longbows on along the same wall, the
  // player's then the clone's (the server's shot::PLACES 64, 65; ids from
  // shot.rs FIRST + 22, 23), drawn as GUN_BODY + 6, 7 (198, 199)
  // (slice 5b: then the crossbows, 66 and 67, ids FIRST + 44, 45; drawn 200, 201)
  // (slice 6: then three throwing knives and three javelins each, 68..79,
  // each pair the player's then the clone's, ids from the server's
  // hurl::FIRST (1 << 24); drawn 202..213)
  const HURL_FIRST = GUN_FIRST + GUNS + 4, HURL_ITEM = 1 << 24, HURLS = 12;
  const WALL_N = GUNS + 4 + HURLS, LONG_FIRST = GUN_FIRST + GUNS, XBOW_FIRST = LONG_FIRST + 2, LONG_GAP = 0.8;
  const onWall = (place) => place >= GUN_FIRST && place < GUN_FIRST + WALL_N;
  const COUNT = GUN_FIRST + WALL_N;
  let anchors = null; // the place's anchors (mm), for the fire places
  const HEIGHT2 = 1.75, ROW_SHIFT = PER * SPACING; // (m) the second row's height, and how far along it starts
  // (m) the third row's height, its places' spacing and its middle's x on
  // the player's wall (the clone's at −THIRD_X): from 4.2 m out, past the
  // bow's 3.6, to 5.92 m
  const HEIGHT3 = 1.95, THIRD_SPACING = 0.43, THIRD_X = -(4.2 + ((THIRD - 1) / 2) * THIRD_SPACING);
  // the player's rack's wall (z: the place's `rack` anchor; the old room's
  // −z wall at −12, the arena's keep's south wall's inner face); the
  // clone's on −WALL_Z (setPlace)
  let WALL_Z = -12;
  const OUT = 0.08; // how far the weapons hang off the wall (m)
  const REACH = 1.6, FACING = (50 * Math.PI) / 180, ITEM_REACH = 1.2;
  const HOLD_S = 0.5;
  // a shield's top hangs SHIELD_BELOW voxels under the place's height (the
  // bar's cells end a voxel under it: half a voxel clear); a cell's top is
  // HALF_CELL voxels above its centre
  const SHIELD_BELOW = 1.5, HALF_CELL = 0.5;
  // (the gun range) m a handgun's grip hangs under its place's height, and
  // a magazine's top
  const PISTOL_BELOW = 0.1, MAG_BELOW = 0.06;
  // body ids: the bar, then one per place (110–119 are the rack's)
  const BAR = 110, FIRST = 111;
  // the clone's rack's bar (its places are FIRST + 9..17: 120..128)
  const BAR2 = 129;
  // the second row's bars (the player's, the clone's) and its places' bodies (FIRST2 + 0..17: 132..149)
  const BAR3 = 130, BAR4 = 131, FIRST2 = 132;
  // (weapons, batch 2) the third row's bars (the player's, the clone's) and
  // its places' bodies (THIRD_BODY + 0..9: 180..189, clear of the fire
  // places' 170..179)
  const BAR5 = 190, BAR6 = 191, THIRD_BODY = 180;
  // The body a rack place's weapon is drawn as.
  const bodyOf = (place) => (place < ROW ? FIRST + place : onWall(place) ? GUN_BODY + place - GUN_FIRST : isThird(place) ? THIRD_BODY + place - THIRD_FIRST : place >= FIRE_FIRST ? FIRE_BODY + place - FIRE_FIRST : FIRST2 + place - ROW);
  const BAR_RGB = [62, 64, 76], PEG_RGB = [44, 45, 54];
  const BAR_PAST = 0.1; // (m) how far the bar runs past the outer pegs

  // Each place: { place, pos (world, metres: where the weapon hangs from),
  // yaw (the way it faces) }.
  const firstRow = () => Array.from({ length: ROW }, (_, p) => (p < PER
    ? { place: p, pos: [(p - (PER - 1) / 2) * SPACING, HEIGHT, WALL_Z + OUT], yaw: Math.PI }
    : { place: p, pos: [-((p - PER) - (PER - 1) / 2) * SPACING, HEIGHT, -WALL_Z - OUT], yaw: 0 }));
  // (the second row: place ROW + q where first-row place q is, ROW_SHIFT further along its wall, at HEIGHT2)
  // (the bow, ranged slice 1: the player's bow at place 36, two places
  // beyond the first row's place 0 on its wall, hung at HEIGHT2 for its
  // 1.5 m; the clone's at 37, mirrored on its wall)
  const BOW_X = ((PER - 1) / 2 + 2) * SPACING, BOW_FIRST = 1 << 21;
  const layout = () => {
    const first = firstRow();
    return [...first, ...first.map((f) => ({ place: ROW + f.place, pos: [f.pos[0] + (f.place < PER ? ROW_SHIFT : -ROW_SHIFT), HEIGHT2, f.pos[2]], yaw: f.yaw })),
      { place: 2 * ROW, pos: [-BOW_X, HEIGHT2, WALL_Z + OUT], yaw: Math.PI }, { place: 2 * ROW + 1, pos: [BOW_X, HEIGHT2, -WALL_Z - OUT], yaw: 0 },
      ...FIRE_ANCHORS.map((name, i) => {
        const a = anchors && anchors.get(name);
        return { place: FIRE_FIRST + i, pos: a ? [a[0] / 1000, a[1] / 1000, a[2] / 1000] : [1000, -1000, 1000], yaw: a ? a[3] / 1000 : 0 };
      }),
      // (weapons, batch 2) the third row: place THIRD_FIRST + q on the
      // player's wall, THIRD_FIRST + THIRD + q its mirror on the clone's
      ...Array.from({ length: 2 * THIRD }, (_, i) => {
        const q = i % THIRD, x = THIRD_X + (q - (THIRD - 1) / 2) * THIRD_SPACING;
        return i < THIRD
          ? { place: THIRD_FIRST + i, pos: [x, HEIGHT3, WALL_Z + OUT], yaw: Math.PI }
          : { place: THIRD_FIRST + i, pos: [-x, HEIGHT3, -WALL_Z - OUT], yaw: 0 };
      }),
      // (firearms, slice 1: each gun on its rack's wall at the first row's
      // height, past the third row's end)
      // (slice 3: the revolver and the rifle on along it, GUN_STEP apart)
      ...Array.from({ length: WALL_N }, (_, i) => {
        const x = GUN_X + Math.floor(i / 2) * GUN_STEP + (i >= GUNS ? LONG_GAP : 0) + (i >= GUNS + 2 ? 0.5 : 0) + (i >= GUNS + 4 ? 0.5 : 0);
        return i % 2 ? { place: GUN_FIRST + i, pos: [x, HEIGHT, -WALL_Z - OUT], yaw: 0 } : { place: GUN_FIRST + i, pos: [-x, HEIGHT, WALL_Z + OUT], yaw: Math.PI };
      })];
  };
  // (the hub's shop, 2026-12-18: Ed's "port over the rack system... a very
  // simple shopfront") A place with a `shop-<place>` anchor (x y z yaw:
  // where its weapon hangs from, the way it faces) hangs there instead, on
  // a shop's wall; once any place has one, the places without one are off
  // (never offered nor drawn) and the bars are not drawn. The same swap
  // takes from them; what a hand gives up goes home to its own shop peg.
  const SHOP_FLOOR = 0.15; // (m) the shops' floor, under a hung place: a spear stands on it
  let shopMode = false;
  // (the Mausoleum, 2026-12-23: its weapons hang on the pillars round the
  // well the same way, taken, not bought: a fighting floor of the Tower
  // says so by its `tower-floor` anchor; torches and pots keep their own
  // anchors where a place has them)
  let buying = false;
  const shopped = (list) => {
    const shop = (place) => anchors && anchors.get(`shop-${place}`);
    shopMode = list.some((p) => shop(p.place));
    buying = shopMode && !anchors.get("tower-floor");
    if (!shopMode) return list;
    return list.map((p) => {
      const a = shop(p.place);
      if (!a && isFire(p.place) && anchors.get(FIRE_ANCHORS[p.place - FIRE_FIRST])) return p;
      return a ? { place: p.place, pos: [a[0] / 1000, a[1] / 1000, a[2] / 1000], yaw: a[3] / 1000, shop: true } : { place: p.place, pos: [1000, -1000, 1000], yaw: p.yaw, off: true };
    });
  };
  const PLACES = shopped(layout());
  const places = () => PLACES.map((p) => ({ place: p.place, pos: p.pos.slice(), yaw: p.yaw }));
  // Which rack place `place` is on (0 the player's, 1 the clone's), that
  // rack's wall (z), and the way into the room from it (+1 or −1).
  // (the bow, slice 4: the bows' places, 36 the player's and 37 the clone's)
  // (weapons, batch 2: the third row's, the clone's from THIRD_FIRST + THIRD)
  const rackOf = (place) => (onWall(place) ? (place - GUN_FIRST) % 2 : isThird(place) ? (place - THIRD_FIRST >= THIRD ? 1 : 0) : place >= FIRE_FIRST ? 0 : place >= 2 * ROW ? place - 2 * ROW : place % ROW >= PER ? 1 : 0);
  const wallOf = (place) => (rackOf(place) ? -WALL_Z : WALL_Z);
  const inward = (place) => (rackOf(place) ? -1 : 1);
  // Where a body stands `keep` m off the wall in front of `place`: [x, z].
  // (a shop's peg, and the Pit's: `keep` m out the way the peg faces, yaw 0 looking −z)
  const stand = (place, keep) => (PLACES[place].shop
    ? [PLACES[place].pos[0] - Math.sin(PLACES[place].yaw) * keep, PLACES[place].pos[2] - Math.cos(PLACES[place].yaw) * keep]
    : [PLACES[place].pos[0], wallOf(place) + inward(place) * keep]);
  // The racks' walls (z).
  const WALLS = [WALL_Z, -WALL_Z];
  // (the arena, slice 1) the racks laid out on the place's `rack` anchor's
  // wall (its z; the racks stand centred on x = 0), as the place changes
  function setPlace(b) {
    const a = b && b.anchors && b.anchors.get("rack");
    anchors = (b && b.anchors) || null;
    WALL_Z = a ? a[2] / 1000 : -12;
    PLACES.splice(0, PLACES.length, ...shopped(layout()));
    WALLS.splice(0, 2, WALL_Z, -WALL_Z);
  }
  if (window.Place) window.Place.listen(setPlace);

  // The rack as a fresh arena has it (the server's spawn, game/src/bodies.rs
  // SPAWN_ITEMS): place 0 empty (the player holds its broadsword), place 6
  // empty (the clone holds its round shield, stage 3D-3), the others filled
  // (the buckler at place 8, stage 3D-3b).
  // The clone's rack (stage 3E-5): places 9..17 full, items 11..19, place
  // 9 + p a copy of place p's weapon.
  const SECOND = ["scimitar", "falchion", "machete", "katana", "rapier", "zweihander", "executioners-sword", "sledgehammer", "axe"];
  // (weapons, batch 2) the third row's five, places 48..52 (items 38..42)
  // and the clone's copies on 53..57 (items 43..47)
  const THIRD_ROW = ["epee", "ice-pick", "pickaxe", "glaive", "colossal-sword"];
  // (the gun range: its racks are stocked with guns by the server, so a
  // fresh rack is what its `rack` frame says; nothing guessed here)
  let range = false;
  const setRange = (on) => { range = !!on; };
  const SPAWN = () => (range ? new Map() : spawnRing());
  const spawnRing = () => new Map([[0, null], [1, { item: 3, weapon: "mace" }], [2, { item: 4, weapon: "morning-star" }],
    [3, { item: 5, weapon: "spear" }], [4, { item: 6, weapon: "dagger" }], [5, { item: 7, weapon: "gloves" }],
    [6, null], [7, { item: 9, weapon: "kite-shield" }], [8, { item: 10, weapon: "buckler" }],
    ...["broadsword", "mace", "morning-star", "spear", "dagger", "gloves", "round-shield", "kite-shield", "buckler"].map((weapon, p) => [PER + p, { item: 11 + p, weapon }]),
    // (the second row: places 18..26 items 20..28, the clone's 27..35 items 29..37)
    ...SECOND.map((weapon, p) => [ROW + p, { item: 20 + p, weapon }]), ...SECOND.map((weapon, p) => [ROW + PER + p, { item: 29 + p, weapon }]),
    // (the bow, ranged slice 1: the bows, ids from game/src/shot.rs FIRST)
    [2 * ROW, { item: BOW_FIRST, weapon: "bow" }], [2 * ROW + 1, { item: BOW_FIRST + 1, weapon: "bow" }],
    // (hazards, slice 3: the torches and the pots)
    ...FIRE_ANCHORS.map((name, i) => [FIRE_FIRST + i, { item: FIRE_ITEM + i, weapon: name.startsWith("torch") ? "torch" : "oil-pot" }]),
    ...THIRD_ROW.map((weapon, q) => [THIRD_FIRST + q, { item: 38 + q, weapon }]), ...THIRD_ROW.map((weapon, q) => [THIRD_FIRST + THIRD + q, { item: 43 + q, weapon }]),
    // (firearms, slice 1: the pistols, ids from game/src/gun.rs FIRST)
    [GUN_FIRST, { item: GUN_ITEM, weapon: "pistol" }], [GUN_FIRST + 1, { item: GUN_ITEM + 1, weapon: "pistol" }],
    // (slice 3: each gun row's block of ids, its two guns then their rounds: the server's gun::spawn_rows)
    [GUN_FIRST + 2, { item: GUN_ITEM + 92, weapon: "revolver" }], [GUN_FIRST + 3, { item: GUN_ITEM + 93, weapon: "revolver" }],
    [GUN_FIRST + 4, { item: GUN_ITEM + 142, weapon: "rifle" }], [GUN_FIRST + 5, { item: GUN_ITEM + 143, weapon: "rifle" }],
    // (ranged part 3, slice 5: the longbows, the server's shot::spawn_rows' second block)
    [LONG_FIRST, { item: BOW_FIRST + 22, weapon: "longbow" }], [LONG_FIRST + 1, { item: BOW_FIRST + 23, weapon: "longbow" }],
    [XBOW_FIRST, { item: BOW_FIRST + 44, weapon: "crossbow" }], [XBOW_FIRST + 1, { item: BOW_FIRST + 45, weapon: "crossbow" }],
    // (slice 6: the server's hurl::spawn_rows)
    ...Array.from({ length: HURLS }, (_, i) => [HURL_FIRST + i, { item: HURL_ITEM + i, weapon: i < HURLS / 2 ? "throwing-knife" : "javelin" }])]);
  // Who holds what in a fresh arena (the server's SPAWN_HOLDS), as Net's
  // `holds` map ("body:hand" → { item, weapon }; hand 1 the right) for the
  // player's body id `player` and the clone's `clone`: each its broadsword
  // in its right hand, and the clone its round shield in its left.
  const spawnHolds = (player, clone) => new Map([[`${player}:1`, { item: 1, weapon: "broadsword" }], [`${clone}:0`, { item: 8, weapon: "round-shield" }],
    [`${clone}:1`, { item: 2, weapon: "broadsword" }]]);

  // (the gun range) the magazines and speedloaders: no weapon row; a take
  // puts one in the chest rig (the server's gun::MAGS)
  const MAGS = new Set(["pistol-mag", "speedloader", "rifle-mag", "carbine-mag"]);
  const isMag = (weapon) => MAGS.has(weapon);
  // (Shellshock) an ammo box lying about the yard: no weapon row; a take
  // makes the held gun's spares whole (the server's strew::AMMO_BOX)
  const AMMO_BOX = "ammo-box";
  // How a weapon is named on screen.
  const name = (weapon) => String(weapon).replace(/-/g, " ");

  // The swap target from where the player stands (`pos`, world, feet) and
  // looks (`yaw`): a filled rack place within REACH and within FACING of
  // straight ahead, or a weapon on the floor (`items`: { id, weapon, pos })
  // within ITEM_REACH, whichever is nearer (horizontal distances); but a
  // faced rack place wins over a floor item unless that item is within
  // FLOOR_FIRST and faced too (a weapon just put down at the rack is not
  // offered straight back): { kind: "rack", place, item, weapon, d } or
  // { kind: "floor", id, weapon, d }; null when there is none.
  const FLOOR_FIRST = 0.6;
  function nearest(pos, yaw, rack, items) {
    let best = null, floor = null;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), cosMax = Math.cos(FACING);
    for (const p of PLACES) {
      const r = rack && rack.get(p.place);
      if (!r || !r.weapon || p.off) continue;
      const dx = p.pos[0] - pos[0], dz = p.pos[2] - pos[2], d = Math.hypot(dx, dz);
      if (!(d <= REACH)) continue;
      if ((isFire(p.place) || p.shop) && !(Math.abs(p.pos[1] - (pos[1] || 0) - HEIGHT) <= FIRE_RISE)) continue; // (a sconce, a shelf or a peg on another floor)
      if (d > 1e-6 && (dx * fx + dz * fz) / d < cosMax) continue;
      if (!best || d < best.d) best = { kind: "rack", place: p.place, item: r.item, weapon: r.weapon, d };
    }
    for (const it of items || []) {
      if (!it || !it.weapon || !it.pos) continue;
      const d = Math.hypot(it.pos[0] - pos[0], it.pos[2] - pos[2]);
      if (!(d <= ITEM_REACH)) continue;
      const faced = d < 1e-6 || ((it.pos[0] - pos[0]) * fx + (it.pos[2] - pos[2]) * fz) / d >= cosMax;
      if (!floor || d < floor.d) floor = { kind: "floor", id: it.id, weapon: it.weapon, d, faced };
    }
    if (floor && (!best || (floor.d <= FLOOR_FIRST && floor.faced))) best = floor;
    if (best && best.kind === "floor") delete best.faced;
    return best;
  }

  // Where a weapon the player gives up with no home falls from (world):
  // AHEAD in front of its feet (`pos`, facing `yaw`) when that is at least
  // WALL_KEEP from every wall; else the first of BEHIND it, to its left, to
  // its right and ahead whose spot is at least CLEAR from every wall (at
  // the rack: not into the wall, nor nearer than the rack's places; in a
  // corner: not into the wall behind either); else ahead.
  const AHEAD = 0.35, BEHIND = 0.8, WALL_KEEP = 0.6, CLEAR = 0.5, WALL = 12;
  function dropAt(pos, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const at = (dx, dz) => [pos[0] + dx, pos[1], pos[2] + dz];
    const room = (p) => WALL - Math.max(Math.abs(p[0]), Math.abs(p[2]));
    const ahead = at(fx * AHEAD, fz * AHEAD);
    if (room(ahead) >= WALL_KEEP) return ahead;
    // (then to either side)
    const tries = [at(-fx * BEHIND, -fz * BEHIND), at(fz * BEHIND, -fx * BEHIND), at(-fz * BEHIND, fx * BEHIND), ahead];
    return tries.find((p) => room(p) >= CLEAR) || ahead;
  }

  // What the swap's key is (the target's identity: "rack:<place>" or
  // "floor:<id>"; null for none): a hold that changes target starts over.
  const targetKey = (target) => (!target ? null : target.kind === "rack" ? `rack:${target.place}` : `floor:${target.id}`);

  // Whether a swap may be asked for this frame: there is a target, the
  // panel is shut, no swing or charge runs, the socket is open.
  const mayRequest = ({ target, panel, swinging, connected }) => !!target && allowed(panel, swinging, connected);

  // How the page treats a server error line: "swap" (a refused swap: shown
  // over the HUD for SWAP_ERROR_MS), "hidden" (a harmless race: a `rest:`
  // for a piece already gone, too many swaps, a swap refused while the last
  // strike still recovers, right after a swing ends; or, 3D-4, while a
  // stow or draw is still being made, at the move's very end), else
  // "shown" (the panel's error line and the console).
  const SWAP_ERROR_MS = 2000;
  function errorKind(message) {
    if (/^rest:/.test(message)) return "hidden";
    if (/^swap:/.test(message)) return /^swap: slow down/.test(message) || /still (recovering|stowing or drawing)/.test(message) ? "hidden" : "swap";
    // a refused put-down (3D-1): as a refused swap
    if (/^put:/.test(message)) return /^put: slow down/.test(message) || /still (recovering|stowing or drawing)/.test(message) ? "hidden" : "swap";
    // a refused grip change: the same line over the HUD, for the same time
    if (/^grip:/.test(message)) return /^grip: slow down/.test(message) || /still recovering/.test(message) ? "hidden" : "swap";
    // a refused take at the armour stand (6d): as a refused swap
    if (/^don:/.test(message)) return /^don: slow down/.test(message) ? "hidden" : "swap";
    // a refused stow or draw (3D-4): as a refused put-down
    if (/^(stow|draw):/.test(message)) return /^(stow|draw): slow down/.test(message) || /still recovering/.test(message) ? "hidden" : "swap";
    // (hazards, slice 3) a refused light: as a refused swap; a body's heat
    // line too often, or for a body gone: harmless
    if (/^light:/.test(message)) return /^light: slow down/.test(message) ? "hidden" : "swap";
    if (/^heat:/.test(message)) return "hidden";
    // (hazards, slice 4) a refused E at a mechanism: as a refused swap; a
    // plate or a catch the server did not take: harmless
    if (/^use:/.test(message)) return /^use: slow down/.test(message) ? "hidden" : "swap";
    if (/^(plate|caught):/.test(message)) return "hidden";
    return "shown";
  }

  // What R puts back at once (the server's frames follow, only if they
  // changed): the rack as at spawn, no hold, no refused swap shown.
  // (the gun range: the rack as shown stays until the server's frame,
  // which comes only if R changed it)
  const afterReset = (now) => ({ rack: range && now ? now : SPAWN(), hold: holdState(), error: null });

  // Whether a swap may be aimed at all: the panel shut (`panel` false), no
  // swing or charge running (`swinging` false), the socket open.
  const allowed = (panel, swinging, connected) => !panel && !swinging && !!connected;

  // The line that asks for the swap of `target` (from `nearest`) for body
  // `body`: the player's (`body` undefined or 1) names no body; another's
  // (the clone, 2) names it first. With `hand` ("left" | "right" | 0 | 1,
  // stage 3D-1 call 5) the take is into that hand: its last word, 0 the
  // left and 1 the right; undefined or null, the server's choice.
  function line(target, body, hand) {
    const what = target.kind === "rack" ? `rack ${target.place}` : `floor ${target.id}`;
    const head = body === undefined || body === 1 ? `swap ${what}` : `swap ${body} ${what}`;
    return hand === undefined || hand === null ? head : `${head} ${handWord(hand)}`;
  }
  // A hand as a line names it: 0 the left, 1 the right.
  function handWord(hand) {
    if (hand === "left" || hand === 0) return 0;
    if (hand === "right" || hand === 1) return 1;
    throw new Error(`rack: the hand ${hand} is neither left nor right`);
  }
  // Q + a hand's button (stage 3D-4): `stow [<body>] <0|1>` when that hand
  // of body `body` (the player when not given) holds something in `holds`
  // (Net's), else `draw [<body>] <0|1>` when `stowed` (Net's: body → item)
  // names one, else null (nothing to do). The server refuses the rest.
  // (the bow, the change-over: `backs`, Net's map body → the bow on its
  // back: with nothing stowed, a draw takes that bow; a stow with a bow in
  // hand or on the back changes over, the server's rule)
  // (inventory, slice 1: `hung`, the `holds` frame's things hung on the
  // right hip and the back; the server draws them when nothing is stowed)
  function sheatheLine(holds, stowed, hand, body, backs, hung) {
    const who = body === undefined || body === 1 ? "" : `${body} `, h = handWord(hand);
    const id = body === undefined ? 1 : body;
    if (holds && holds.has(`${id}:${h}`)) return `stow ${who}${h}`;
    if (stowed && stowed.has(id)) return `draw ${who}${h}`;
    if (hung && (hung.get(id) || []).length) return `draw ${who}${h}`;
    if (backs && backs.has(id)) return `draw ${who}${h}`;
    return null;
  }
  // The line that puts down what the player's hand `hand` ("left" |
  // "right" | 0 | 1) holds (3D-1 call 6): `home` (back to its own rack
  // place; the server falls back on the feet) when `near` the rack
  // (nearRack), else `feet`. Another body's (`body`: the clone, 2; N)
  // names it first, as its swap does.
  const putLine = (hand, near, body) => `put ${body === undefined || body === 1 ? "" : `${body} `}${handWord(hand)} ${near ? "home" : "feet"}`;
  // Whether a body standing at `pos` (world, feet) is within REACH of a
  // rack place (horizontally), as a rack take is offered from.
  const nearRack = (pos) => PLACES.some((p) => !isFire(p.place) && Math.hypot(p.pos[0] - pos[0], p.pos[2] - pos[2]) <= REACH); // (not a sconce or a shelf: hazards, slice 3)

  // The swaps sent on this socket and not yet answered, oldest first:
  // [{ owner (the body it is for), item (the item it asks for), at (ms) }].
  // The server answers each refused swap with one `swap:` error, in the
  // order the lines were sent; a swap it makes has no reply of its own (the
  // `holds` frame that follows is sent whenever the holds change, whoever
  // changed them, and only if they differ), so one is answered when a
  // `holds` frame shows its body holding its item. An answered swap answers
  // every older one too (the server takes them in order).
  const swaps = () => [];
  const swapSent = (q, owner, item, at) => { q.push({ owner, item, at }); };
  // A `swap:` error: the oldest unanswered swap is the one refused
  // (null: none known, an error for no swap this page sent).
  const swapRefused = (q) => (q.length ? q.shift() : null);
  // A `holds` frame (`holds`: Net's map "body:hand" → { item }): the swaps
  // it answers (the newest whose body now holds its item, and every older
  // one), taken from the queue; [] when none.
  function swapHeld(q, holds) {
    let last = -1;
    q.forEach((s, i) => {
      for (const [k, v] of holds || []) if (Number(k.slice(0, k.indexOf(":"))) === s.owner && v && v.item === s.item) last = i;
    });
    return last < 0 ? [] : q.splice(0, last + 1);
  }
  // Swaps still unanswered after `ms` (a reply lost: a holds frame that
  // never came) are forgotten at `now`, so later errors are not pinned on
  // them. Returns the forgotten.
  function swapStale(q, now, ms) {
    let n = 0;
    while (n < q.length && now - q[n].at > ms) n++;
    return q.splice(0, n);
  }
  // Whether a swap of body `owner` awaits its answer.
  const swapPending = (q, owner) => q.some((s) => s.owner === owner);
  // The item a swap of `target` (from `nearest`) asks for.
  const targetItem = (target) => (target.kind === "rack" ? target.item : target.id);

  // What E and a hand's button (`take`: "left" / "right", Input.takeHand;
  // null: E alone) do this frame (3D-1): { take (that hand, or null when it
  // cannot grasp: call 11, its button does nothing), put (the hand whose
  // item is put down: nothing in reach (`target` null), the body holding
  // something (`holding`), not `locked`, `allowed` (Rack.allowed: no swing,
  // the panel shut, connected), and that hand holding (`holdsIn(hand)`);
  // else null), allowed (what `hold` may fire: a take that may be asked,
  // `ask`, or a put-down), mayPut (a put-down may be offered: the HUD's
  // hint while E is held) }. `moving` (stage 3D-4: the player's stow or
  // draw is being made, Attack.stowRunning): nothing may fire, so E alone
  // waits for the move to end (the server refuses a take or put-down
  // meanwhile, for the whole body); the hint stays.
  function frameChoice({ take, grasp, ask, target, holding, locked, allowed, holdsIn, moving }) {
    const hand = take && grasp && grasp[take] ? take : null;
    const mayPut = !target && !!holding && !locked && !!allowed;
    const put = mayPut && hand && holdsIn(hand) ? hand : null;
    return { take: hand, put: moving ? null : put, allowed: !moving && (!!ask || !!put), mayPut };
  }

  // Holding E: { t (seconds held toward a swap), fired (this hold has
  // swapped), key (the target held toward, targetKey) }.
  const holdState = () => ({ t: 0, fired: false, key: null });
  // One frame of the hold: `down` (E is held), `dt` seconds, `allowed` (a
  // target, no swing or charge, the panel shut, connected: otherwise the
  // hold starts over), `key` (the target's targetKey: another target starts
  // the hold over). True once, on the frame it has been held HOLD_S on one
  // target; it fires again only after E is let go. `take` (3D-1 call 10:
  // a hand's button pressed during the hold, "left" | "right" | 0 | 1)
  // fires it at once, that frame, and ends the hold as a firing does;
  // undefined or null, the hold alone fires at HOLD_S.
  function hold(state, down, dt, allowed = true, key = null, take = null) {
    if (!down) {
      state.t = 0;
      state.fired = false;
      state.key = null;
      return false;
    }
    if (state.fired) return false;
    if (!allowed) {
      state.t = 0;
      return false;
    }
    if (key !== state.key) {
      state.key = key;
      state.t = 0;
    }
    state.t += dt > 0 ? Math.min(dt, 0.1) : 0;
    if (state.t < HOLD_S && (take === undefined || take === null)) return false;
    state.fired = true;
    state.t = 0;
    return true;
  }
  // How far the hold has come, 0..1.
  const progress = (state) => Math.max(0, Math.min(1, state.t / HOLD_S));
  const clearHold = (state) => { state.t = 0; state.fired = false; state.key = null; };

  // The hint for `target` (from `nearest`), or null when there is none.
  // It names both ways: E alone, and E with a hand's button (3D-1), and
  // (3D-2) what the item weighs, worked out from `arms` ({ weapons,
  // materials }: Weapons.itemWeight), "(1.49 kg)", the gloves "(0.57 kg the
  // pair)"; without a weight (no `arms`, no parts or no materials) as before.
  function hint(target, arms) {
    if (!target) return null;
    const text = `hold E, or E + click for a hand: ${buying && target.kind === "rack" ? "buy" : "take"} the ${name(target.weapon)}`; // (the shop: bought, for nothing yet)
    const W = window.Weapons, g = W && arms ? W.itemWeight(arms, target.weapon) : null;
    if (g === null || g === undefined) return text;
    return `${text} (${W.kg(g)}${W.wornPair(arms, target.weapon) ? " the pair" : ""})`;
  }

  // What the swap offers `target` (from `nearest`) to a body whose hands
  // grasp as `grasp` ({ left, right }), with `weapons` (the `arms` frame's
  // rows): { text, take } (`take`: a swap may be sent). A weapon needing
  // both hands is named but not offered with one; null (nothing shown)
  // when no hand grasps, there is no target or `weapons` has no row for it.
  // `attacks` (the `arms` frame's, optional): a weapon with a `light-1h`
  // row has a one-handed grip and is offered to one hand. `materials` (the
  // frame's, optional) lets the hint name the weight (`hint`).
  // `oneHand` (optional, 1c): the taker's own grips include one hand
  // (a great weapon its push unlocks: Weapons.grips with the body).
  function offer(target, weapons, grasp, attacks, materials, oneHandToo) {
    if (!target || !grasp || !(grasp.left || grasp.right)) return null;
    // (weapon damage, slice 6: a broken-off end, made a weapon when taken)
    if (target.weapon === "debris") return { text: "hold E: take up the broken-off end", take: true };
    // (the gun range: a magazine or a speedloader goes in the chest rig)
    if (MAGS.has(target.weapon)) return { text: `hold E: put the ${name(target.weapon)} in your chest rig`, take: true };
    if (target.weapon === AMMO_BOX) return { text: "hold E: take rounds for your gun from the ammo box", take: true };
    const row = weapons && weapons[target.weapon];
    if (!row) return null;
    const oneHand = !!(attacks && attacks[`${target.weapon}/light-1h`]) || oneHandToo === true;
    if (Number(row && row.hands) >= 2 && !oneHand && !(grasp.left && grasp.right)) return { text: `the ${name(target.weapon)} needs both hands`, take: false };
    return { text: hint(target, { weapons, materials }), take: true };
  }

  // What the rack shows for the `rack` frame: per filled place its body id
  // and weapon, in place order; but a place whose item `holds` (Net's map,
  // optional) says some hand holds is drawn empty: the `holds` and `rack`
  // frames of one swap may come in either order, a moment apart, and a
  // weapon is never drawn in two places.
  function shown(rack, holds) {
    const held = new Set();
    if (holds) for (const h of holds.values()) if (h && Number.isInteger(h.item)) held.add(h.item);
    const out = [];
    for (const p of PLACES) {
      const r = rack && rack.get(p.place);
      if (r && r.weapon && !held.has(r.item) && !p.off) out.push({ place: p.place, body: bodyOf(p.place), weapon: r.weapon });
    }
    return out;
  }

  // The bar and its pegs as model cells ({ part, x, y, z, rgb }), drawn by
  // `barMatrix`: a bar reaching BAR_PAST past the outer places (stage
  // 3D-3b: nine places the rack's full width would pass a model's
  // −128..127 cells at 20 mm), its middle at height HEIGHT, a peg standing
  // out under it at each place.
  // With `third` (weapons, batch 2), the third row's shorter bar: THIRD
  // pegs THIRD_SPACING apart about its middle.
  function bar(voxelMm, third = false) {
    const m = voxelMm / 1000, cells = [];
    const [n, gap] = third ? [THIRD, THIRD_SPACING] : [PER, SPACING];
    const half = Math.round((((n - 1) * gap) / 2 + BAR_PAST) / m), tall = Math.max(2, Math.round(0.05 / m));
    for (let x = -half; x < half; x++) for (let y = 0; y < tall; y++) for (let z = 0; z < 2; z++) cells.push({ part: 0, x, y, z, rgb: BAR_RGB });
    for (let q = 0; q < n; q++) {
      const x = Math.round(((q - (n - 1) / 2) * gap) / m);
      for (let z = 2; z < 2 + Math.max(2, Math.round(0.05 / m)); z++) cells.push({ part: 0, x, y: 0, z, rgb: PEG_RGB });
    }
    return cells;
  }
  // The bar's world matrix (column-major): its cells' origin on the wall;
  // `rack` 1 (stage 3E-5) the clone's, turned half a turn about y on the
  // +z wall (the pegs stand the same x apart either way); `row` 1 the
  // second row's bar, ROW_SHIFT along and at HEIGHT2; `row` 2 (weapons,
  // batch 2) the third row's (`bar(voxelMm, true)`), at THIRD_X and HEIGHT3.
  function barMatrix(voxelMm, out = new Float32Array(16), rack = 0, row = 0) {
    const m = voxelMm / 1000, s = rack ? -1 : 1;
    out.fill(0);
    out[5] = out[15] = 1;
    out[0] = out[10] = s;
    out[12] = row === 2 ? s * THIRD_X : row ? s * ROW_SHIFT : 0;
    out[13] = (row === 2 ? HEIGHT3 : row ? HEIGHT2 : HEIGHT) - m;
    out[14] = s * (WALL_Z + m / 2);
    return out;
  }

  // The gloves as they hang on the rack: the two boxing gloves the hands
  // wear (Weapons.glove), knuckles down, their cuffs just under the bar,
  // side by side a little apart, the palms facing out.
  function gloves(voxelMm) {
    const out = [], gap = Math.max(1, Math.round(0.01 / (voxelMm / 1000)));
    for (const side of ["left", "right"]) {
      const g = window.Weapons.glove(voxelMm, side);
      let top = -Infinity, lo = Infinity, hi = -Infinity;
      for (const c of g) { top = Math.max(top, c.y); lo = Math.min(lo, c.x); hi = Math.max(hi, c.x); }
      const dx = side === "left" ? -gap - hi : gap - lo;
      for (const c of g) out.push({ part: 0, x: c.x + dx, y: c.y - top - 1, z: c.z, rgb: c.rgb });
    }
    return out;
  }

  // The world matrix (column-major) of a weapon model hanging at `place`:
  // `row` the weapon's row (its grip_mm), `style` its swing family
  // (Weapons.style). A blade or a haft hangs point or head down from just
  // under the bar (the model turned half a turn about z: its broad side
  // still faces out); the spear stands upright on its butt; a shield
  // ("shield": its plate's model, Weapons.model) hangs flat against the
  // wall as it is drawn in the hand, its across along the wall, its along
  // up and its outer layer (the face) out, the top of its highest cells
  // under the bar; the gloves' rack model (`gloves`) hangs as it is.
  function matrix(place, row, style, voxelMm, out = new Float32Array(16)) {
    const p = PLACES[place], m = voxelMm / 1000;
    out.fill(0);
    out[10] = out[15] = 1;
    out[12] = p.pos[0];
    out[14] = p.pos[2];
    if (isFire(place)) {
      // (hazards, slice 3) a torch in its sconce, a pot on its shelf: upright, its grip's end at the anchor
      out[0] = out[5] = 1;
      out[13] = p.pos[1] + ((row && row.grip_mm) || 0) / 1000 + m;
      return out;
    }
    if (style === "pistol" || style === "mag") {
      // (the gun range) a handgun hung flat on the wall from its peg, its
      // side out, muzzle along the wall, its slide just under the bar; a
      // magazine or a speedloader upright, clear under the bar
      if (style === "pistol") {
        out[1] = 1; // its across (the slide's way) up
        out[4] = -1; // its length along the wall
        out[13] = p.pos[1] - PISTOL_BELOW;
      } else {
        out[0] = out[5] = 1;
        out[13] = p.pos[1] - MAG_BELOW;
      }
      // (the clone's rack: half a turn about y)
      if (rackOf(place)) for (const i of [0, 2, 4, 6, 8, 10]) out[i] = -out[i] || 0;
      return out;
    }
    if (style === "spear") {
      out[0] = out[5] = 1;
      out[13] = ((row && row.grip_mm) || 0) / 1000 + m; // the butt on the floor
    } else if (style === "shield") {
      out[0] = out[5] = 1;
      // (Attack is loaded before a shield is ever hung: a page without it fails here, loudly)
      const pl = window.Attack.plateOf(row), top = pl ? Math.floor(pl.high / voxelMm + 1e-9) : 0;
      out[13] = p.pos[1] - SHIELD_BELOW * m - (top + HALF_CELL) * m;
    } else if (style === "fists") {
      out[0] = out[5] = 1;
      out[13] = p.pos[1] - m;
    } else {
      out[0] = out[5] = -1;
      out[13] = p.pos[1] - 2 * m; // the base (guard) just under the bar
    }
    // (the clone's rack, stage 3E-5: the same hang turned half a turn about y)
    if (p.shop) {
      // (the shop: the player's rack's hang (facing +z, yaw π) turned to the
      // peg's facing; a spear on the shop's floor)
      // (the Pit, 2026-12-20: pegs on a floor below the street; the
      // spear's butt on whatever floor is under its peg)
      if (style === "spear") { const P = window.Place, g = P && P.groundAt && P.current() ? P.groundAt(P.current(), p.pos[0], p.pos[2], p.pos[1]) : null; out[13] += g === null || g === undefined ? SHOP_FLOOR : g; }
      const t = p.yaw - Math.PI, c = Math.cos(t), sn = Math.sin(t);
      for (const j of [0, 4, 8]) { const x = out[j], z = out[j + 2]; out[j] = c * x + sn * z; out[j + 2] = -sn * x + c * z; }
    } else if (rackOf(place)) for (const i of [0, 1, 2, 8, 9, 10]) out[i] = -out[i] || 0;
    return out;
  }

  return {
    swaps, swapSent, swapRefused, swapHeld, swapStale, swapPending, targetItem,
    setRange, isMag, AMMO_BOX,
    places, nearest, allowed, shopMode: () => shopMode, mayRequest, targetKey, dropAt, errorKind, afterReset, SWAP_ERROR_MS, line, putLine, sheatheLine, nearRack, frameChoice, holdState, hold, progress, clearHold, hint, offer, name, shown, bar, barMatrix, gloves, matrix, SPAWN, spawnHolds,
    BAR, FIRST, HOLD_S, REACH, ITEM_REACH, COUNT,
    PER, BAR2, WALLS, get WALL_Z() { return WALL_Z; }, rackOf, wallOf, inward, stand, setPlace,
    ROW, BAR3, BAR4, FIRST2, bodyOf, SECOND, FIRE_FIRST, FIRE_ANCHORS, isFire,
    THIRD, THIRD_FIRST, THIRD_ROW, BAR5, BAR6, THIRD_BODY, isThird, GUN_FIRST, isGun, LONG_FIRST, XBOW_FIRST, HURL_FIRST, onWall,
  };
})();
