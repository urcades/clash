// A cut, on the browser's side: whether the blade has reached the target,
// the `strike` line that asks the server to carve it, where the target's
// voxels are (rigid bones, as the server places them), the queue that
// reveals the server's changes as the blade passes them, and the target's
// flinch. Pure functions of their arguments; the caller keeps the state.
//
// A blade is { base, tip } in world metres (Attack.blade). Rigid bones: a
// voxel moves with its part's bone, or with the shin for a leg voxel below
// the knee (Rig.skin's splits); its centre is its cell × the voxel size in
// that bone's frame. The browser draws blended joints, which may differ by
// a few centimetres: the accepted tolerance.
window.Cut = (() => {
  // The server's joints and their dof counts, in the order a pose's angles
  // follow (game/src/rig.rs JOINT_ORDER); the client's angle sets use the
  // same keys and dof order.
  const JOINT_ORDER = [
    ["torso", 3], ["neck", 3], ["head", 3],
    ["upper-left-arm", 3], ["lower-left-arm", 1], ["left-hand", 2], ["left-fingers", 1],
    ["upper-right-arm", 3], ["lower-right-arm", 1], ["right-hand", 2], ["right-fingers", 1],
    ["left-leg", 3], ["left-foot", 2], ["right-leg", 3], ["right-foot", 2],
    ["left-knee", 1], ["right-knee", 1],
  ];
  const MAX_SAMPLES = 64;
  const MAX_SUBSTEPS = 32; // per frame, between two blade positions
  const FLINCH_CAP = 15, FLINCH_PER_MOMENTUM = 0.1, FLINCH_MS = 300; // degrees, degrees per unit absorbed, ms
  const TWO_PI = 2 * Math.PI;

  // Whether the segment a→b is within `reach` of any point in the flat
  // array `points` (x, y, z, x, y, z, ...).
  function near(a, b, points, reach) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len2 = dx * dx + dy * dy + dz * dz, r2 = reach * reach;
    // the segment's box, grown by reach: most points fail this cheaply
    const x0 = Math.min(a[0], b[0]) - reach, x1 = Math.max(a[0], b[0]) + reach;
    const y0 = Math.min(a[1], b[1]) - reach, y1 = Math.max(a[1], b[1]) + reach;
    const z0 = Math.min(a[2], b[2]) - reach, z1 = Math.max(a[2], b[2]) + reach;
    for (let i = 0; i + 2 < points.length; i += 3) {
      const px = points[i], py = points[i + 1], pz = points[i + 2];
      if (px < x0 || px > x1 || py < y0 || py > y1 || pz < z0 || pz > z1) continue;
      const qx = px - a[0], qy = py - a[1], qz = pz - a[2];
      let t = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = qx - t * dx, ey = qy - t * dy, ez = qz - t * dz;
      if (ex * ex + ey * ey + ez * ez < r2) return true;
    }
    return false;
  }

  // "A reach": what the functions here test a weapon against a voxel with,
  // the one reach for the contact test, the reveal queue, `nearby`, the
  // contact span and the preview, so they cannot disagree. It is made by
  // `reach` from the weapon row and the voxel size, in one of two forms.
  //
  // The broadsword's (one edged zone, not pointed; also a row without
  // zones): a number, the contact distance (metres). The server cuts a voxel
  // when the blade, grown by its half thickness, meets the voxel's cube, so
  // a centre as far as the grown cube's corner, (voxel / 2 + half
  // thickness) × √3, may be cut. With the sword's 2 mm that sphere is
  // within a few mm of the cube, and its numbers are pinned (the sword does
  // not change).
  //
  // Every other weapon's (the mace, the morning star, the spear, the
  // dagger, the gloves): a box profile, the server's own test
  // (strike.rs `meetings_in`). A voxel is met when the weapon segment base→
  // tip meets the voxel's cube grown by voxel / 2 + a zone's half
  // thickness, the cube axis-aligned in the voxel's bone frame: clipped
  // against the cube grown by the thickest zone, the zone at the middle of
  // that clip (along = t × length_mm, `zoneAt`) decides; a thinner zone
  // must meet its own cube, and if the middle of that clip lies in another
  // zone, that zone's own cube. When the weapon thrusts, a piercing or
  // pointed zone pierces, and then the voxel's centre must also lie within
  // the zone's grown half thickness of the segment (the server's axis
  // rule); swung across, a piercing zone is blunt and a pointed one edged,
  // with no axis rule. Whether it thrusts is judged per instant, as the
  // server judges it: a blade's own `thrust` flag (`markThrust` on a path's
  // samples, `thrustAt` frame by frame), else the profile's `thrust` (the
  // `thrusting` it was made with: Attack.drivesIn, a swing that may
  // thrust). { box: true, thrust, lengthMm, zones: [{ fromMm, toMm, from, to
  // (fractions of base→tip), g (the grown cube's half size, metres), r (its
  // corner, g × √3: the bounding sphere every test culls with first),
  // point (piercing or pointed) }], grow (the thickest g), max (grow × √3),
  // min (the least r), step (how far the weapon may move between tests:
  // half a voxel, the server's instants) }.
  const reachOf = (half, voxelMm) => ((voxelMm / 2 + Math.max(0, Number(half) || 0)) * Math.sqrt(3)) / 1000;
  const zonesOf = (weapon) => (weapon && Array.isArray(weapon.zones) && weapon.zones.length ? weapon.zones : null);
  // Whether the row keeps the sword's sphere: one edged zone, not pointed
  // nor soft, or no zones at all.
  function sphereRow(weapon) {
    const zones = zonesOf(weapon);
    // (weapon damage, slice 2: a blade broken short is met as the server
    // meets it, by its box, so nothing past what is left of it is met)
    if (zones && shortened(weapon)) return false;
    return !zones || (zones.length === 1 && zones[0].contact === "edged" && !zones[0].pointed && !zones[0].soft);
  }
  // Whether a worn row (Weapons.wornRow) ends short of its length.
  function shortened(weapon) {
    const zones = zonesOf(weapon);
    const len = Number(weapon.length_mm ?? weapon.blade_mm) || 0;
    return !!weapon.worn && !!zones && len > 0 && zones[zones.length - 1].to_mm < len;
  }
  function reach(weapon, voxelMm, thrusting = false) {
    const zones = zonesOf(weapon);
    if (sphereRow(weapon)) return reachOf(weapon ? (zones ? zones[0] : weapon).half_thickness_mm : 0, voxelMm);
    const len = Number(weapon.length_mm ?? weapon.blade_mm) || zones[zones.length - 1].to_mm || 1;
    const g = (z) => (voxelMm / 2 + Math.max(0, Number(z.half_thickness_mm) || 0)) / 1000;
    const out = {
      box: true, thrust: !!thrusting, lengthMm: len,
      zones: zones.map((z) => ({ fromMm: z.from_mm, toMm: z.to_mm, from: z.from_mm / len, to: z.to_mm / len, g: g(z), r: reachOf(z.half_thickness_mm, voxelMm), point: z.contact === "piercing" || !!z.pointed })),
    };
    out.zones[0].from = 0;
    if (!shortened(weapon)) out.zones[out.zones.length - 1].to = 1;
    out.grow = Math.max(voxelMm / 2000, ...out.zones.map((z) => z.g));
    out.max = out.grow * Math.sqrt(3);
    out.min = Math.min(...out.zones.map((z) => z.r));
    out.step = Math.min(voxelMm / 2000, ...out.zones.map((z) => z.g));
    return out;
  }
  // (Solid bodies, slice 3: whatever meets first) Weapon row `weapon` as a
  // swing meets with all of it, the server's strike::whole: behind its base
  // its grip (`grip_mm`, a blunt zone of `gripHalfMm`), and the forearm
  // behind the hand that holds it (`forearmMm` long, a soft blunt zone of
  // `forearmHalfMm`), met along its own segment (armBlade). The hand is at
  // the grip's end; a spear's at its base, its butt behind. `meet` = {
  // forearmMm, forearmHalfMm, gripHalfMm } (the meet.* knobs). Returns {
  // row (a copy whose zones and length count from the grip's end: every one
  // moved on by backMm, the grip's length; the row itself without a grip),
  // backMm, handMm (the palm, mm behind the base), arm (the forearm as a
  // row of its one zone, base the elbow and tip the palm; null with no
  // forearm) }, or null when nothing lies behind (a shield, no zones).
  function whole(weapon, meet) {
    const zones = zonesOf(weapon), len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) || 0 : 0;
    if (!zones || !(len > 0) || weapon.plate || !meet) return null;
    const last = zones[zones.length - 1];
    const short = zones.length === 1 && !!last.pointed && (last.contact === "edged" || last.contact === "piercing") && len < 400;
    const spear = !!last.pointed && last.contact === "piercing" && !(Number(last.spikes) > 0) && !short;
    const grip = Math.max(0, Number(weapon.grip_mm) || 0), fore = Math.max(0, Number(meet.forearmMm) || 0);
    if (!(grip > 0) && !(fore > 0)) return null;
    const blunt = (from, to, half, soft) => ({ from_mm: from, to_mm: to, contact: "blunt", half_thickness_mm: Math.max(0, Number(half) || 0), contact_area: 1900, pointed: false, soft, spikes: 0 });
    const row = grip > 0 ? { ...weapon, zones: [blunt(0, grip, meet.gripHalfMm, false), ...zones.map((z) => ({ ...z, from_mm: z.from_mm + grip, to_mm: z.to_mm + grip }))], length_mm: len + grip, blade_mm: undefined } : weapon;
    const arm = fore > 0 ? { zones: [blunt(0, fore, meet.forearmHalfMm, true)], length_mm: fore, grip_mm: 0 } : null;
    return { row, backMm: grip, handMm: spear ? 0 : grip, arm };
  }
  // Blade `b` ({ base, tip } in metres, and whatever else it carries)
  // carried back `backMm` along its line behind its base, for a weapon
  // `lengthMm` long (whole's).
  function wholeBlade(b, lengthMm, backMm) {
    if (!b || !(backMm > 0) || !(lengthMm > 0)) return b;
    const k = backMm / lengthMm;
    return { ...b, base: [0, 1, 2].map((i) => b.base[i] + (b.base[i] - b.tip[i]) * k) };
  }
  // The forearm of blade `b` (a weapon `lengthMm` long) as a blade of
  // whole's `arm` row: { base (the elbow), tip (the palm, `handMm` behind
  // the base) }, metres. The forearm runs from the palm along cos 15° ×
  // `edge` (Attack.edge, unit; the hand's EDGE) + sin 15° × the weapon's
  // axis, `foreMm` long (the server's strike::arm_segments); with no edge,
  // straight back along the weapon's line.
  const C15 = Math.cos((15 * Math.PI) / 180), S15 = Math.sin((15 * Math.PI) / 180);
  function armBlade(b, lengthMm, handMm, foreMm, edge) {
    if (!b || !(lengthMm > 0) || !(foreMm > 0)) return null;
    const d = [0, 1, 2].map((i) => b.tip[i] - b.base[i]), l = Math.hypot(d[0], d[1], d[2]);
    if (!(l > 0)) return null;
    const a = d.map((x) => x / l), m = 1 / 1000;
    const palm = [0, 1, 2].map((i) => b.base[i] - a[i] * handMm * m);
    const way = edge ? [0, 1, 2].map((i) => edge[i] * C15 + a[i] * S15) : a.map((x) => -x);
    return { base: [0, 1, 2].map((i) => palm[i] + way[i] * foreMm * m), tip: palm };
  }
  // The bounding contact distance (metres) at `alongMm` from the weapon's
  // base: its zone's (the one starting there at a boundary, the last at the
  // tip) grown cube's corner. (The sword's is its whole reach.)
  function reachAt(weapon, alongMm, voxelMm) {
    const zones = zonesOf(weapon);
    if (!zones) return reachOf(weapon ? weapon.half_thickness_mm : 0, voxelMm);
    let z = zones.find((q) => q.from_mm <= alongMm && alongMm < q.to_mm);
    if (!z) z = alongMm < zones[0].from_mm ? zones[0] : zones[zones.length - 1];
    return reachOf(z.half_thickness_mm, voxelMm);
  }
  // A reach's largest distance (a box profile's bounding sphere) and the
  // longest step the weapon may take between two tests.
  const most = (reach) => (typeof reach === "number" ? reach : reach.max);
  const least = (reach) => (typeof reach === "number" ? reach : reach.step);

  // Points to test against: a flat array of world positions (x, y, z, ...;
  // their cubes then axis-aligned in the world), or a placed body ({ world,
  // bone, axes }: `place` fills `axes`, each bone's rotation, so each
  // voxel's cube is aligned in its bone's frame, as the server has it).
  const worldOf = (points) => (points && points.world ? points.world : points);

  // The zone index of a box profile at `mm` along the weapon (the
  // server's Weapon::zone_index_at), −1 off the weapon.
  function zoneIndexAt(prof, mm) {
    const zones = prof.zones;
    for (let i = 0; i < zones.length; i++) if (zones[i].fromMm <= mm && mm < zones[i].toMm) return i;
    return mm === zones[zones.length - 1].toMm ? zones.length - 1 : -1;
  }
  // The part t0..t1 (into CLIP) of the segment a + t (b − a), t in 0..1,
  // inside the cube [−g, g]³ (slab method; the server's clip_segment).
  const CLIP = [0, 0], LA = [0, 0, 0], LB = [0, 0, 0];
  function clip(a, b, g) {
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const d = b[i] - a[i];
      if (d === 0) {
        if (a[i] < -g || a[i] > g) return false;
      } else {
        const u = (-g - a[i]) / d, w = (g - a[i]) / d;
        t0 = Math.max(t0, Math.min(u, w));
        t1 = Math.min(t1, Math.max(u, w));
        if (t0 > t1) return false;
      }
    }
    CLIP[0] = t0; CLIP[1] = t1;
    return true;
  }
  // The squared distance from the origin to the segment a→b.
  function originDist2(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len2 = dx * dx + dy * dy + dz * dz;
    let t = len2 > 0 ? -(a[0] * dx + a[1] * dy + a[2] * dz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = a[0] + t * dx, ey = a[1] + t * dy, ez = a[2] + t * dz;
    return ex * ex + ey * ey + ez * ez;
  }
  // Which zone of box profile `prof` meets the voxel centred at world
  // (cx, cy, cz), its bone's axes `axes` from `ax` (9 numbers: the bone's x,
  // y and z axes in world, as a rigid matrix's columns; null for the
  // world's), when the weapon lies a→b (world metres): its index, −1 for
  // none. The met zone's clip (fractions of a→b) is left in CLIP. As the
  // server's `meet` in strike.rs `meetings_in`.
  function meetZone(a, b, cx, cy, cz, axes, ax, prof, thrust = prof.thrust) {
    const px = a[0] - cx, py = a[1] - cy, pz = a[2] - cz, qx = b[0] - cx, qy = b[1] - cy, qz = b[2] - cz;
    if (axes) {
      for (let c = 0; c < 3; c++) {
        const o = ax + 3 * c, x = axes[o], y = axes[o + 1], z = axes[o + 2];
        LA[c] = x * px + y * py + z * pz;
        LB[c] = x * qx + y * qy + z * qz;
      }
    } else {
      LA[0] = px; LA[1] = py; LA[2] = pz; LB[0] = qx; LB[1] = qy; LB[2] = qz;
    }
    if (!clip(LA, LB, prof.grow)) return -1;
    const along = (t) => Math.round(t * prof.lengthMm);
    let zi = zoneIndexAt(prof, along((CLIP[0] + CLIP[1]) / 2));
    if (zi < 0) return -1;
    let g = prof.zones[zi].g;
    if (g < prof.grow) {
      // a thinner zone: its own cube, and where along it that is
      if (!clip(LA, LB, g)) return -1;
      const other = zoneIndexAt(prof, along((CLIP[0] + CLIP[1]) / 2));
      if (other >= 0 && other !== zi) {
        // that lies in another zone: the voxel is that zone's, if its own
        // cube is met too
        zi = other;
        g = prof.zones[zi].g;
        if (!clip(LA, LB, g)) return -1;
      }
    }
    if (thrust && prof.zones[zi].point && originDist2(LA, LB) > g * g) return -1;
    return zi;
  }
  // Whether the segment a→b meets any of `points` (see worldOf) by box
  // profile `prof`: each point culled by the bounding box and sphere first.
  function nearBox(a, b, points, prof, thrust = prof.thrust) {
    const world = worldOf(points), axes = points && points.axes, bone = points && points.bone;
    const reach = prof.max, r2 = reach * reach;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len2 = dx * dx + dy * dy + dz * dz;
    const x0 = Math.min(a[0], b[0]) - reach, x1 = Math.max(a[0], b[0]) + reach;
    const y0 = Math.min(a[1], b[1]) - reach, y1 = Math.max(a[1], b[1]) + reach;
    const z0 = Math.min(a[2], b[2]) - reach, z1 = Math.max(a[2], b[2]) + reach;
    for (let i = 0; i + 2 < world.length; i += 3) {
      const px = world[i], py = world[i + 1], pz = world[i + 2];
      if (px < x0 || px > x1 || py < y0 || py > y1 || pz < z0 || pz > z1) continue;
      const qx = px - a[0], qy = py - a[1], qz = pz - a[2];
      let t = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = qx - t * dx, ey = qy - t * dy, ez = qz - t * dz;
      if (ex * ex + ey * ey + ez * ez > r2) continue;
      if (meetZone(a, b, px, py, pz, axes && bone ? axes : null, axes && bone ? 9 * bone[i / 3] : 0, prof, thrust) >= 0) return true;
    }
    return false;
  }
  // Whether the segment a→b (a weapon, base to tip) meets any of `points`
  // by its reach.
  function nearR(a, b, points, reach, thrust) {
    if (typeof reach === "number") return near(a, b, worldOf(points), reach);
    return nearBox(a, b, points, reach, thrust === undefined ? reach.thrust : thrust);
  }
  // Whether a pointed or piercing zone thrusts for `blade`: its own flag
  // (`thrust`, set by `markThrust` or `thrustAt` as the server judges each
  // instant), else the reach's (`thrusting` when it was made).
  const thrustOf = (blade, reach) => (blade && typeof blade.thrust === "boolean" ? blade.thrust : typeof reach === "number" ? false : reach.thrust);

  // Whether `blade` meets, by `reach` (from `reach`), any of
  // `targetPoints`: the flat world positions of the target's voxel centres
  // this frame, or the placed body itself (see worldOf: a box profile then
  // tests each cube in its bone's frame).
  const touches = (blade, targetPoints, reach) => nearR(blade.base, blade.tip, targetPoints, reach, thrustOf(blade, reach));

  const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // How many even steps take the blade from `from` to `to` without either
  // end moving more than `step`.
  const steps = (from, to, step) =>
    Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(Math.max(dist(from.base, to.base), dist(from.tip, to.tip)) / Math.max(least(step), 1e-6))));

  // The first point between last frame's blade `from` and this frame's
  // `to`, as a fraction (0..1] of the way, at which the blade touches the
  // target (moving linearly, in steps no longer than `reach`, so it never
  // passes a voxel); −1 if it does not. With `from` null, `to` alone: 1 or −1.
  function firstTouch(from, to, targetPoints, reach) {
    if (!from) return touches(to, targetPoints, reach) ? 1 : -1;
    const n = steps(from, to, reach), th = thrustOf(to, reach);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      if (nearR(mix(from.base, to.base, f), mix(from.tip, to.tip, f), targetPoints, reach, th)) return f;
    }
    return -1;
  }

  // What the blade would meet along `samples` (blades in world metres, in
  // order, as Attack.path gives them): the voxels of the placed `body`
  // (`rigid` then `place`: its `count` and `world`) that come within
  // `reach`, as `hits` (indices into the body, in the order the blade meets
  // them: by instant, then distance to the blade then), `first` (hits[0],
  // or −1 when it meets nothing) and `firstAt` (how far along the samples
  // that first meeting is: 0 at the first sample, k at sample k, fractions
  // between; Infinity when it meets nothing). The blade moves linearly from sample to
  // sample in the steps `firstTouch` takes, so preview meets something
  // exactly when the contact test, run from sample to sample, would fire.
  // At most `cap` hits: the sweep stops once that many are met.
  // With a box profile, `zone` (an index into its zones) counts only the
  // voxels that zone meets: whether the head itself meets anything.
  // (performance pass, slice 6) A placed body's voxels by bone (`start`,
  // `index`: bone b's are index[start[b]..start[b + 1]]), made once per
  // placed set and kept on it; and each bone's box of its voxels' world
  // positions now (x0 y0 z0 x1 y1 z1; `odd` a bone with a coordinate that
  // is not a number, always looked at).
  const BONE_SCAN_LEAST = 64;
  let wholeScan = false;
  function boneBoxes(body) {
    const n = body.count, bone = body.bone;
    if (!bone || bone.length < n) return null;
    let by = body.byBone;
    if (!by || by.bone !== bone || by.n !== n) {
      let nb = 0;
      for (let i = 0; i < n; i++) if (bone[i] + 1 > nb) nb = bone[i] + 1;
      const start = new Int32Array(nb + 1), index = new Int32Array(n);
      for (let i = 0; i < n; i++) start[bone[i] + 1]++;
      for (let b = 0; b < nb; b++) start[b + 1] += start[b];
      const at = start.slice(0, nb);
      for (let i = 0; i < n; i++) index[at[bone[i]]++] = i;
      by = body.byBone = { bone, n, start, index, box: new Float64Array(6 * nb), odd: new Uint8Array(nb) };
    }
    const { start, index, box, odd } = by, world = body.world;
    for (let b = 0; b + 1 < start.length; b++) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, nan = 0;
      for (let j = start[b]; j < start[b + 1]; j++) {
        const i = index[j], x = world[3 * i], y = world[3 * i + 1], z = world[3 * i + 2];
        if (x !== x || y !== y || z !== z) { nan = 1; continue; }
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      const o = 6 * b;
      box[o] = x0; box[o + 1] = y0; box[o + 2] = z0; box[o + 3] = x1; box[o + 4] = y1; box[o + 5] = z1;
      odd[b] = nan;
    }
    return by;
  }
  // (a test aid) every preview scans every voxel, as before slice 6
  const previewWhole = (on) => { wholeScan = !!on; };

  const PREVIEW_CAP = 300;
  function preview(samples, body, reach, cap = PREVIEW_CAP, zone = -1) {
    const n = body.count, world = body.world;
    if (!samples.length || !n || !(cap > 0)) return { hits: new Uint32Array(0), first: -1, firstAt: Infinity };
    // scratch kept on the body: which voxels are met (stamped per call)
    // and how near, and the candidates of one stretch of the path
    if (!body.scratch || body.scratch.met.length < n) {
      body.scratch = { met: new Int32Array(n), near: new Float64Array(n), candidates: new Int32Array(n), round: 0 };
    }
    const sc = body.scratch, met = sc.met, near2 = sc.near, cand = sc.candidates, round = ++sc.round;
    const boxed = typeof reach !== "number", r2 = boxed ? reach.max * reach.max : reach * reach, grow = most(reach);
    const axes = boxed && body.axes && body.bone ? body.axes : null;
    const hits = [], now = [];
    // tests the blade a→b against the candidates `cand[0..count)`; the ones
    // met are added to `hits`, nearest first
    const test = (a, b, count, th) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len2 = dx * dx + dy * dy + dz * dz;
      now.length = 0;
      for (let c = 0; c < count; c++) {
        const i = cand[c];
        if (met[i] === round) continue;
        const qx = world[3 * i] - a[0], qy = world[3 * i + 1] - a[1], qz = world[3 * i + 2] - a[2];
        let t = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = qx - t * dx, ey = qy - t * dy, ez = qz - t * dz, d2 = ex * ex + ey * ey + ez * ez;
        if (!(d2 < r2)) continue;
        if (boxed) {
          // the server's box (culled by its bounding sphere above), ordered
          // as the server orders, by the centre's distance to the blade
          const zi = meetZone(a, b, world[3 * i], world[3 * i + 1], world[3 * i + 2], axes, axes ? 9 * body.bone[i] : 0, reach, th);
          if (zi < 0 || (zone >= 0 && zi !== zone)) continue;
        }
        met[i] = round; near2[i] = d2; now.push(i);
      }
      if (now.length > 1) now.sort((p, q) => near2[p] - near2[q] || p - q);
      for (const i of now) hits.push(i);
    };
    // (performance pass, slice 6) each bone's box this call: a stretch of
    // the path looks only at the voxels of the bones whose box its own box
    // meets (the same voxels: the test is each voxel's, as before; only
    // their order differs, and `test` orders what it meets itself)
    const parts = !wholeScan && n >= BONE_SCAN_LEAST ? boneBoxes(body) : null;
    // the voxels inside the box of blades `from` and `to`, grown by reach
    const gather = (from, to) => {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const p of [from.base, from.tip, to.base, to.tip]) {
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
        if (p[2] < z0) z0 = p[2]; if (p[2] > z1) z1 = p[2];
      }
      x0 -= grow; y0 -= grow; z0 -= grow; x1 += grow; y1 += grow; z1 += grow;
      let count = 0;
      if (parts) {
        const { start, index, box, odd } = parts;
        for (let b = 0; b + 1 < start.length; b++) {
          const o = 6 * b;
          if (!odd[b] && (box[o + 3] < x0 || box[o] > x1 || box[o + 4] < y0 || box[o + 1] > y1 || box[o + 5] < z0 || box[o + 2] > z1)) continue;
          for (let j = start[b]; j < start[b + 1]; j++) {
            const i = index[j], x = world[3 * i], y = world[3 * i + 1], z = world[3 * i + 2];
            if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 && met[i] !== round) cand[count++] = i;
          }
        }
        return count;
      }
      for (let i = 0; i < n; i++) {
        const x = world[3 * i], y = world[3 * i + 1], z = world[3 * i + 2];
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 && met[i] !== round) cand[count++] = i;
      }
      return count;
    };
    test(samples[0].base, samples[0].tip, gather(samples[0], samples[0]), thrustOf(samples[0], reach));
    let firstAt = hits.length ? 0 : Infinity;
    for (let k = 1; k < samples.length && hits.length < cap; k++) {
      const from = samples[k - 1], to = samples[k], count = gather(from, to);
      if (!count) continue;
      const s = steps(from, to, reach), th = thrustOf(to, reach);
      for (let i = 1; i <= s && hits.length < cap; i++) {
        test(mix(from.base, to.base, i / s), mix(from.tip, to.tip, i / s), count, th);
        if (firstAt === Infinity && hits.length) firstAt = k - 1 + i / s;
      }
    }
    const out = Uint32Array.from(hits.length > cap ? hits.slice(0, cap) : hits);
    return { hits: out, first: out.length ? out[0] : -1, firstAt };
  }

  // A weapon's head, for the reticle (a blunt head's blow is previewed as
  // it lands, `landing`, and drawn as a disc of its size): its last zone (from
  // `from_mm` to `to_mm` along the weapon, from the base) as fractions of
  // base→tip, and its `radius` (metres): the zone's half thickness and half
  // a voxel. Null for a row without zones or with no length.
  function head(weapon, voxelMm) {
    const zones = weapon && Array.isArray(weapon.zones) ? weapon.zones : [];
    const len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) : 0;
    if (!zones.length || !(len > 0)) return null;
    const z = zones[zones.length - 1];
    return {
      from: Math.max(0, Math.min(1, z.from_mm / len)), to: Math.max(0, Math.min(1, z.to_mm / len)),
      radius: (Math.max(0, Number(z.half_thickness_mm) || 0) + voxelMm / 2) / 1000, contact: z.contact,
    };
  }

  // What a blow that lands would meet (a blunt weapon: it stops where it
  // lands, it does not cut on): where the weapon moving along `samples`
  // first comes within its reach (`reach`, zone by zone) of the placed
  // `body` (`firstAt`, as `preview` counts it; that is where the contact
  // test fires), and the voxels within that reach of the weapon at that
  // instant, nearest first, at most `cap` (`hits`, `first` hits[0]): the
  // head's, and the haft's if it is the haft that lands. None (first −1,
  // firstAt Infinity) when it passes the body by.
  const NONE = { hits: new Uint32Array(0), first: -1, firstAt: Infinity };
  const LANDED = [{ base: [0, 0, 0], tip: [0, 0, 0] }];
  function landing(samples, body, reach, cap = PREVIEW_CAP) {
    if (!samples.length) return NONE;
    const at = preview(samples, body, reach, 1).firstAt;
    if (at === Infinity) return NONE;
    const k = Math.min(samples.length - 1, Math.floor(at)), f = at - k, a = samples[k], b = samples[Math.min(samples.length - 1, k + 1)];
    const l = LANDED[0];
    for (let i = 0; i < 3; i++) { l.base[i] = a.base[i] + (b.base[i] - a.base[i]) * f; l.tip[i] = a.tip[i] + (b.tip[i] - a.tip[i]) * f; }
    l.thrust = f > 0 ? b.thrust : a.thrust; // (judged as the instant it landed at)
    const m = preview(LANDED, body, reach, cap);
    return { hits: m.hits, first: m.first, firstAt: m.hits.length ? at : Infinity };
  }

  // The last zone (the head, the point, the fist) of a reach: its index
  // in a box profile; −1 (the whole weapon) for the sword's number.
  const headZone = (reach) => (typeof reach === "number" ? -1 : reach.zones.length - 1);

  // Whether the reticle's path `samples` meets the placed `bodies` only with
  // a zone that is not the weapon's last (the spear's shaft, a haft): the
  // weapon is too close for its head, and the reticle says so instead of
  // showing the head's ring on what lies behind. False when nothing is met,
  // when the head meets anything, or for a weapon of one zone.
  function tooClose(samples, bodies, reach) {
    if (typeof reach === "number" || reach.zones.length < 2) return false;
    let met = false;
    for (const b of bodies) {
      if (preview(samples, b, reach, 1, headZone(reach)).first >= 0) return false;
      if (!met) met = preview(samples, b, reach, 1).first >= 0;
    }
    return met;
  }

  // A thrust (or a punch) whose head is already inside a body where its
  // path begins (the first active frame touched: the player stood closer
  // than the point's reach) would be resolved from inside. The path
  // `samples` as the strike should send it: when the head meets any of the
  // placed `bodies` at samples[0], one sample put before it, the weapon
  // backed along its own axis until its head meets none of them, then
  // `margin` (metres) further, so the server resolves it from the skin
  // inward; else `samples` itself.
  const SKIN_MARGIN = 0.04, BACK_MOST = 1.5, BACK_STEP = 0.01;
  function fromSkin(samples, bodies, reach, margin = SKIN_MARGIN) {
    if (!samples.length || !bodies.length) return samples;
    const s0 = samples[0], zone = headZone(reach);
    // (a point that is not thrusting at its first sample, as the server
    // judges it, meets as an edge or blunt: it is not backed out)
    if (s0.thrust === false) return samples;
    const len = dist(s0.base, s0.tip);
    if (!(len > 0)) return samples;
    const axis = [0, 1, 2].map((k) => (s0.tip[k] - s0.base[k]) / len);
    const back = (d) => ({ base: s0.base.map((v, k) => v - axis[k] * d), tip: s0.tip.map((v, k) => v - axis[k] * d), thrust: s0.thrust });
    const inside = (d) => {
      const one = [back(d)];
      return bodies.some((b) => preview(one, b, reach, 1, zone).first >= 0);
    };
    if (!inside(0)) return samples;
    let lo = 0, hi = BACK_STEP;
    while (inside(hi)) {
      lo = hi;
      hi += BACK_STEP;
      if (hi > BACK_MOST) return samples; // (never out: leave it to the server)
    }
    for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; }
    return [back(hi + margin), ...samples];
  }

  // Whether the weapon thrusts at each instant, as the server judges it
  // (strike.rs `meetings_in`): a pointed or piercing zone pierces only when
  // its point travels along the weapon's axis, |cos| between the axis and
  // the travel at least `thrustCos` (strike.thrust_cos, 0.82), the travel
  // since the latest earlier instant at least `still` (a quarter voxel)
  // away, else to the earliest later one; less travel than that is no
  // thrust. Judged at the middle of the weapon's last pointed zone.
  // `markThrust` sets `thrust` on each of `samples` (a path, in order) and
  // returns them; a reach with no pointed zone (the sword's, the mace's,
  // the gloves') leaves them unmarked.
  const THRUST_COS = 0.82;
  const pointT = (reach) => {
    if (typeof reach === "number") return -1;
    for (let i = reach.zones.length - 1; i >= 0; i--) if (reach.zones[i].point) return (reach.zones[i].from + reach.zones[i].to) / 2;
    return -1;
  };
  const pointOn = (blade, t) => [0, 1, 2].map((k) => blade.base[k] + (blade.tip[k] - blade.base[k]) * t);
  function travelCos(blade, d, still) {
    const ax = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), dd = Math.hypot(...d), aa = Math.hypot(...ax);
    if (dd < still || aa === 0) return 0;
    return Math.abs(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / (dd * aa);
  }
  function markThrust(samples, reach, thrustCos = THRUST_COS, voxelMm = 20) {
    const t = pointT(reach);
    if (t < 0 || !samples.length) return samples;
    const still = voxelMm / 4000, pts = samples.map((s) => pointOn(s, t));
    for (let k = 0; k < samples.length; k++) {
      let d = [0, 0, 0];
      for (let j = k - 1; j >= 0; j--) { d = [0, 1, 2].map((i) => pts[k][i] - pts[j][i]); if (Math.hypot(...d) >= still) break; }
      if (!(Math.hypot(...d) >= still)) for (let j = k + 1; j < samples.length; j++) { d = [0, 1, 2].map((i) => pts[j][i] - pts[k][i]); if (Math.hypot(...d) >= still) break; }
      samples[k].thrust = travelCos(samples[k], d, still) >= thrustCos;
    }
    return samples;
  }
  // The same, frame by frame (the contact trigger): `blade` this frame
  // judged against `state.at` (the point where it last was at least `still`
  // back; the first frame against `ahead`, the blade a little further along
  // the path, or the reach's own flag without one); sets `blade.thrust`,
  // keeps `state` (from `{}`) and returns the flag. A reach with no pointed
  // zone leaves the blade unmarked (undefined).
  function thrustAt(state, blade, reach, thrustCos = THRUST_COS, voxelMm = 20, ahead = null) {
    const t = pointT(reach);
    if (t < 0) return undefined;
    const still = voxelMm / 4000, p = pointOn(blade, t);
    let d = null;
    if (state.at) {
      const back = [0, 1, 2].map((i) => p[i] - state.at[i]);
      if (Math.hypot(...back) >= still) { d = back; state.at = p; }
    } else state.at = p;
    if (!d && ahead) d = [0, 1, 2].map((i) => pointOn(ahead, t)[i] - p[i]);
    blade.thrust = d ? travelCos(blade, d, still) >= thrustCos : typeof state.thrust === "boolean" ? state.thrust : reach.thrust;
    state.thrust = blade.thrust;
    return blade.thrust;
  }

  // How far (metres) the weapon's tip travels along `samples` from `at`
  // (as `preview` counts it: k at sample k, fractions between) to the end.
  function travelAfter(samples, at) {
    if (!(at < samples.length - 1)) return 0;
    const k = Math.max(0, Math.floor(at)), f = Math.max(0, at - k);
    let out = (1 - f) * dist(samples[k].tip, samples[k + 1].tip);
    for (let i = k + 1; i + 1 < samples.length; i++) out += dist(samples[i].tip, samples[i + 1].tip);
    return out;
  }

  // Where in the active stage (u) the weapon first touches any of the
  // placed `bodies` on its last stretch, from last frame's blade `prev` (at
  // `prevU`) to `end`, the blade where the active stage ends (u 1), when the
  // stage ended between two frames: −1 when it touches none, or for the
  // sword's reach (a number: its strikes stay as they were).
  function lastStretch(prev, prevU, end, bodies, reach) {
    if (typeof reach === "number" || !prev || !end || !(prevU < 1)) return -1;
    let f = -1;
    for (const b of bodies) {
      const g = firstTouch(prev, end, b, reach);
      if (g >= 0 && (f < 0 || g < f)) f = g;
    }
    return f < 0 ? -1 : prevU + (1 - prevU) * f;
  }

  // The distance (metres) from `point` to the blade as it moves along
  // `samples` (linearly from one to the next, looked at every 5 cm or so of
  // either end's travel); Infinity for no samples.
  const PATH_STEP = 0.05;
  function segmentDistance(a, b, p) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len2 = dx * dx + dy * dy + dz * dz;
    const qx = p[0] - a[0], qy = p[1] - a[1], qz = p[2] - a[2];
    let t = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(qx - t * dx, qy - t * dy, qz - t * dz);
  }
  function pathDistance(samples, point) {
    if (!samples.length) return Infinity;
    let best = segmentDistance(samples[0].base, samples[0].tip, point);
    for (let k = 1; k < samples.length; k++) {
      const from = samples[k - 1], to = samples[k], s = steps(from, to, PATH_STEP);
      for (let i = 1; i <= s; i++) best = Math.min(best, segmentDistance(mix(from.base, to.base, i / s), mix(from.tip, to.tip, i / s), point));
    }
    return best;
  }

  // The stretch of `blade` that is within `reach` of any of the first
  // `count` points of `world` (flat, metres): { t0, t1 } as fractions of
  // the way from base to tip, or null when it meets none.
  // `world` may be a placed body (see worldOf).
  function contactSpan(blade, points, count, reach) {
    const world = worldOf(points), boxed = typeof reach !== "number";
    const axes = boxed && points.axes && points.bone ? points.axes : null;
    const a = blade.base, b = blade.tip, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const zones = boxed ? [] : [{ from: 0, to: 1, r: reach }], g = most(reach);
    const len2 = dx * dx + dy * dy + dz * dz;
    const x0 = Math.min(a[0], b[0]) - g, x1 = Math.max(a[0], b[0]) + g;
    const y0 = Math.min(a[1], b[1]) - g, y1 = Math.max(a[1], b[1]) + g;
    const z0 = Math.min(a[2], b[2]) - g, z1 = Math.max(a[2], b[2]) + g;
    let t0 = Infinity, t1 = -Infinity;
    for (let i = 0; i < count; i++) {
      const px = world[3 * i], py = world[3 * i + 1], pz = world[3 * i + 2];
      if (px < x0 || px > x1 || py < y0 || py > y1 || pz < z0 || pz > z1) continue;
      if (boxed) {
        // the stretch of the weapon inside the met zone's grown cube
        if (meetZone(a, b, px, py, pz, axes, axes ? 9 * points.bone[i] : 0, reach, thrustOf(blade, reach)) < 0) continue;
        if (CLIP[0] < t0) t0 = CLIP[0];
        if (CLIP[1] > t1) t1 = CLIP[1];
        continue;
      }
      const qx = px - a[0], qy = py - a[1], qz = pz - a[2];
      const tt = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
      for (const z of zones) {
        const t = tt < z.from ? z.from : tt > z.to ? z.to : tt;
        const ex = qx - t * dx, ey = qy - t * dy, ez = qz - t * dz;
        if (ex * ex + ey * ey + ez * ez >= z.r * z.r) continue;
        if (t < t0) t0 = t;
        if (t > t1) t1 = t;
      }
    }
    return t1 < 0 ? null : { t0, t1 };
  }

  // The bodies (each { centre, radius, ... }: a bounding sphere, world
  // metres) that the blade moving along `samples` comes within `reach` of,
  // nearest first, at most `max` (a strike names at most 8).
  // Bodies whose sphere lies off the path's box (grown by reach) are
  // passed over without measuring.
  function nearby(samples, bodies, reach, max = MAX_TARGETS) {
    const near = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of samples) for (const p of [s.base, s.tip]) for (let k = 0; k < 3; k++) {
      if (p[k] < lo[k]) lo[k] = p[k];
      if (p[k] > hi[k]) hi[k] = p[k];
    }
    for (const b of bodies) {
      const c = b.centre, g = b.radius + most(reach);
      if (c[0] < lo[0] - g || c[0] > hi[0] + g || c[1] < lo[1] - g || c[1] > hi[1] + g || c[2] < lo[2] - g || c[2] > hi[2] + g) continue;
      const d = pathDistance(samples, b.centre) - b.radius;
      if (d < most(reach)) near.push({ b, d });
    }
    near.sort((p, q) => p.d - q.d);
    return near.slice(0, max).map((x) => x.b);
  }

  // The strikes awaiting their reply, as the ids of the swings that sent
  // them: the server answers every strike, in order, with one `struck` or
  // one `error` whose message starts `strike: `, so the oldest id is the
  // swing a reply is for.
  const replies = () => ({ ids: [] });
  const sent = (q, swingId) => { q.ids.push(swingId); };
  // The swing the reply that has just come is for, or null if no strike awaits one.
  const answered = (q) => (q.ids.length ? q.ids.shift() : null);
  // For an `error` message: the swing it refuses, as `answered`, if it is a
  // strike's refusal; any other error answers no strike and leaves `q` alone.
  const refused = (q, message) => (message.startsWith("strike: ") ? answered(q) : null);
  // Nothing sent will be answered (the socket closed).
  const forget = (q) => { q.ids.length = 0; };

  // Where (u, 0..1 of the active stage) a blade that touched at `uAt` stops,
  // for a `struck` reply's `stoppedPm` (per mille of the sent path's time,
  // which ran from the contact to the end of the active stage), the blade
  // being at `uNow` when the reply comes: never behind where it already is.
  // `uEnd` is where the sent path ended (past 1 when it carried on past the
  // active stage; `uAt` below the contact when a sample was put before it).
  const stopAt = (uAt, stoppedPm, uNow, uEnd = 1) => Math.max(uNow, uAt + ((uEnd - uAt) * Math.min(1000, stoppedPm)) / 1000);

  const int = (x, what) => {
    if (!Number.isFinite(x)) throw new Error(`strike: ${what} is not a finite number`);
    const r = Math.round(x);
    return r === 0 ? 0 : r; // never "-0"
  };
  // Radians to the same turn in (−π, π].
  const wrapYaw = (a) => a - TWO_PI * Math.ceil((a - Math.PI) / TWO_PI);

  const MAX_TARGETS = 8, MAX_SPAN_MS = 2000;
  // The `strike` line: `strike <attacker> <weapon> <attack> <variant>
  // <speed mm/s> <charge> <span ms> <n> <samples> <k> <targets>`.
  // `speed` in m/s (toward the target; never sent negative); `charge` 0..1
  // (how long the attack was held, Attack.charge), sent in thousandths,
  // rounded and held to 0..1000; `spanMs` the time the samples cover
  // (contact to the end of the active stage), sent in whole ms held to
  // 1..2000. `samples` are blades (world metres), sent as base and tip in
  // mm; more than 64 are thinned to 64 evenly spread ones, keeping the first
  // and last. `targets` (1..8) are the bodies the blade may cross, each
  // either { body, pose } for an articulated body, sent `<body> A` and the
  // 42 pose ints, or { body, at } for a piece, sent `<body> R` and its
  // transform. A pose is { pos (metres), yaw, pitch?, roll? (radians, each
  // wrapped to (−π, π]), angles (an angle set, degrees, with `lift` in
  // metres) }: sent as position mm ×3, yaw mrad, lift mm, pitch mrad, roll
  // mrad, then every angle in JOINT_ORDER in centidegrees (a joint the angle
  // set lacks is sent as 0; keys the server does not know are not sent). A
  // transform `at` is metres x y z then a quaternion x y z w (Pieces' `at`):
  // sent as mm and the quaternion normalised, × 10000. `weapons`
  // (optional) says what posed targets' held weapons do: [{ body, state }],
  // state "C" (carried) or { attack, chargePm } (swinging that attack at
  // that charge, thousandths); when any posed target's state is not "C"
  // the line ends `w <m>` and, for each posed target named there (once,
  // in the targets' order), `<body> C` or `<body> S <attack> <charge_pm>`;
  // otherwise nothing is added (no tail: every weapon carried). `winds`
  // (optional, stage 3C) says how winded the bodies are: { attacker,
  // bodies: [[body, wind]] }, each figure 0..1000 or null (fresh:
  // Wind.claim); when any figure is not null the line ends (after any
  // weapons tail) `b <attacker_wind> <m>` and, for each posed target named
  // there (once, in the targets' order), `<body> <wind>`, a null written as
  // 1000; otherwise nothing is added (no tail: everyone fresh). A state
  // { hand, attack, chargePm } (stage 3D-1, call 2: a body holding two
  // items, `hand` "left" | "right" | 0 | 1 the swinging one's) is written
  // `<body> H <0|1> <attack> <charge_pm>` in place of `S`. A state {
  // hand, attack, chargePm, travel } (stage 3D-2, call 7: a swing in its
  // active stage, `travel` its item's { base, tip } velocities, world
  // mm/s) is written `<body> V <0|1> <attack> <charge_pm> <bx> <by> <bz>
  // <tx> <ty> <tz>`, whole; any other state as before. `hand`
  // (optional, 3D-1 call 1: "left" | "right" | 0 | 1) is the striking
  // hand: the line ends ` h <0|1>`, after any weapons and wind tails;
  // undefined or null adds nothing. Throws on a non-finite number (a
  // travel's too), no targets or more than 8, a zero quaternion, or a hand
  // that is none (a travel's too).
  // A pose ({ pos, yaw, pitch?, roll?, angles }, as `request` takes a
  // target's) as the wire's integers: position mm ×3, yaw mrad, lift mm,
  // pitch mrad, roll mrad, then every angle in JOINT_ORDER in centidegrees
  // (stage 3E: a `spawn` line sends the dead clone's this way). Throws on a
  // number that is not finite.
  function poseWords({ pos, yaw, pitch, roll, angles }) {
    const words = [];
    for (let k = 0; k < 3; k++) words.push(int(pos[k] * 1000, "position"));
    words.push(int(wrapYaw(yaw) * 1000, "yaw"), int((angles.lift || 0) * 1000, "lift"),
      int(wrapYaw(pitch || 0) * 1000, "pitch"), int(wrapYaw(roll || 0) * 1000, "roll"));
    for (const [key, count] of JOINT_ORDER) {
      const v = angles[key];
      for (let d = 0; d < count; d++) words.push(v && d < v.length ? int(v[d] * 100, `${key} angle`) : 0);
    }
    return words;
  }

  function request(attacker, weaponId, kind, variant, speed, charge, spanMs, samples, targets, weapons, winds, hand) {
    const words = ["strike", int(attacker, "attacker"), weaponId, kind, variant,
      Math.max(0, int(speed * 1000, "speed")), Math.min(1000, Math.max(0, int(charge * 1000, "charge"))),
      Math.min(MAX_SPAN_MS, Math.max(1, int(spanMs, "span")))];
    let path = samples;
    if (path.length > MAX_SAMPLES) {
      path = Array.from({ length: MAX_SAMPLES }, (_, i) => samples[Math.round((i * (samples.length - 1)) / (MAX_SAMPLES - 1))]);
    }
    words.push(path.length);
    for (const s of path) for (const end of [s.base, s.tip]) for (let k = 0; k < 3; k++) words.push(int(end[k] * 1000, "blade"));
    if (!(targets.length >= 1 && targets.length <= MAX_TARGETS)) throw new Error(`strike: ${targets.length} targets, not 1..${MAX_TARGETS}`);
    words.push(targets.length);
    for (const t of targets) {
      words.push(int(t.body, "target"));
      if (t.pose) {
        words.push("A", ...poseWords(t.pose));
      } else {
        const at = t.at, q = at.slice(3, 7), len = Math.hypot(...q);
        if (!(len > 0)) throw new Error(`strike: body ${t.body}: the quaternion is zero`);
        // (bodies, slice 1: a ragdoll piece by its folded pose now, F)
        const folded = t.folded && t.folded.length >= 42;
        words.push(folded ? "F" : "R");
        for (let k = 0; k < 3; k++) words.push(int(at[k] * 1000, "position"));
        for (let k = 0; k < 4; k++) words.push(int((q[k] / len) * 10000, "quaternion"));
        if (folded) for (let k = 0; k < 42; k++) words.push(int(t.folded[k], "pose"));
      }
    }
    const tail = [];
    for (const t of targets) {
      const w = t.pose && weapons ? weapons.find((x) => x.body === t.body) : null;
      if (w && !tail.some((x) => x.body === t.body)) tail.push(w);
    }
    if (tail.some((w) => w.state !== "C")) {
      words.push("w", tail.length);
      for (const w of tail) {
        words.push(int(w.body, "weapon body"));
        if (w.state === "C") words.push("C");
        // (the force model, slice 3: a weapon in no swing moving live,
        // Live.tail: `L <0|1> <bx> <by> <bz> <tx> <ty> <tz>`, mm/s)
        else if (w.state.live) {
          const { base, tip } = w.state.live;
          words.push("L", handWord(w.state.hand));
          for (const end of [base, tip]) for (let k = 0; k < 3; k++) words.push(int(end && end[k], "live travel"));
        } else if (w.state.travel) {
          const { base, tip } = w.state.travel;
          words.push("V", handWord(w.state.hand), w.state.attack, Math.min(1000, Math.max(0, int(w.state.chargePm, "weapon charge"))));
          for (const end of [base, tip]) for (let k = 0; k < 3; k++) words.push(int(end && end[k], "travel"));
        } else if (w.state.hand !== undefined && w.state.hand !== null) words.push("H", handWord(w.state.hand), w.state.attack, Math.min(1000, Math.max(0, int(w.state.chargePm, "weapon charge"))));
        else words.push("S", w.state.attack, Math.min(1000, Math.max(0, int(w.state.chargePm, "weapon charge"))));
      }
    }
    const breathed = [];
    for (const t of targets) {
      const b = t.pose && winds && winds.bodies ? winds.bodies.find((x) => x[0] === t.body) : null;
      if (b && !breathed.some((x) => x[0] === t.body)) breathed.push(b);
    }
    const attackerWind = winds ? winds.attacker ?? null : null;
    if (attackerWind !== null || breathed.some((b) => b[1] !== null && b[1] !== undefined)) {
      const figure = (v, what) => (v === null || v === undefined ? 1000 : Math.min(1000, Math.max(0, int(v, what))));
      words.push("b", figure(attackerWind, "attacker wind"), breathed.length);
      for (const [body, wind] of breathed) words.push(int(body, "wind body"), figure(wind, "wind"));
    }
    if (hand !== undefined && hand !== null) words.push("h", handWord(hand));
    return words.join(" ");
  }
  // A hand as the strike line writes it: 0 the left, 1 the right.
  function handWord(hand) {
    if (hand === "left" || hand === 0) return 0;
    if (hand === "right" || hand === 1) return 1;
    throw new Error(`strike: the hand ${hand} is neither left nor right`);
  }

  // The bone a voxel at part-local cell y of `part` moves with.
  function boneOf(part, y, skin) {
    if (skin) for (const sp of skin.splits) if (part === sp.part && y < sp.below && (sp.above === undefined || y > sp.above)) return sp.bone;
    return part;
  }

  // What placing a voxel set needs, made once per change of the set: per
  // voxel its bone and its centre in that bone's frame (metres), in the
  // set's order. `skin` is Rig.skin's; `voxelMetres` the voxel size.
  function rigid(set, skin, voxelMetres) {
    const voxels = Array.from(set.voxels.values()), n = voxels.length;
    const bone = new Uint16Array(n), local = new Float32Array(3 * n);
    voxels.forEach((v, i) => {
      bone[i] = boneOf(v.part, v.y, skin);
      local[3 * i] = v.x * voxelMetres; local[3 * i + 1] = v.y * voxelMetres; local[3 * i + 2] = v.z * voxelMetres;
    });
    return { count: n, bone, local, world: new Float32Array(3 * n) };
  }

  // The world positions of `body`'s voxels (from `rigid`) for bone matrices
  // `bones` (Rig.matrices), as a flat array (body.world, reused). A voxel
  // whose bone has no matrix is put at infinity. Each bone's rotation (its
  // matrix's three axes, 9 numbers per bone) is kept in body.axes: the
  // frame a box profile tests each voxel's cube in.
  function place(body, bones) {
    const { count, bone, local, world } = body, nb = bones.length / 16;
    if (!body.axes || body.axes.length !== 9 * nb) body.axes = new Float64Array(9 * nb);
    for (let b = 0; b < nb; b++) for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) body.axes[9 * b + 3 * c + r] = bones[16 * b + 4 * c + r];
    for (let i = 0; i < count; i++) {
      const b = bone[i], j = 3 * i;
      if (b >= nb) { world[j] = world[j + 1] = world[j + 2] = Infinity; continue; }
      const o = 16 * b, x = local[j], y = local[j + 1], z = local[j + 2];
      world[j] = bones[o] * x + bones[o + 4] * y + bones[o + 8] * z + bones[o + 12];
      world[j + 1] = bones[o + 1] * x + bones[o + 5] * y + bones[o + 9] * z + bones[o + 13];
      world[j + 2] = bones[o + 2] * x + bones[o + 6] * y + bones[o + 10] * z + bones[o + 14];
    }
    return world;
  }

  // The world position of one voxel (or change) { part, x, y, z }, or null
  // if its bone has no matrix.
  function point(v, bones, skin, voxelMetres) {
    const b = boneOf(v.part, v.y, skin);
    if (!(b >= 0 && 16 * b + 16 <= bones.length)) return null;
    const o = 16 * b, x = v.x * voxelMetres, y = v.y * voxelMetres, z = v.z * voxelMetres;
    return [0, 1, 2].map((r) => bones[o + r] * x + bones[o + 4 + r] * y + bones[o + 8 + r] * z + bones[o + 12 + r]);
  }
  // The same voxel as a placed body of one ({ world, bone, axes }: what
  // the reveal queue tests a box profile against), or null.
  function voxelAt(v, bones, skin, voxelMetres) {
    const p = point(v, bones, skin, voxelMetres);
    if (!p) return null;
    const o = 16 * boneOf(v.part, v.y, skin), axes = new Float64Array(9);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) axes[3 * c + r] = bones[o + 4 * c + r];
    return { world: p, count: 1, bone: [0], axes };
  }

  // The reveal queue: the target's removals and crushes, held while a
  // swing runs and handed back as the blade reaches each one's voxel. It
  // keeps the blade's trail (every position given to `release`, with steps
  // between), so a change that arrives after the blade went by is handed
  // back at once.
  // It also keeps the ids of the pieces the cut freed (`free`), handed out
  // once (`freed`) when the cut is revealed in full, so they leave as the
  // blade passes.
  const pending = () => ({ held: [], trail: [], last: null, freed: [] });

  function hold(q, changes) {
    for (const change of changes) q.held.push({ change, checked: 0 });
  }

  // Adds `blade` (or nothing, if null) to the trail, then returns the held
  // changes whose voxel the trail has met by `reach`. `pointOf(change)`
  // gives a change's voxel in world metres (or as a placed body of one,
  // `voxelAt`, for its bone's frame), or null (kept until `flush`).
  function release(q, blade, pointOf, reach) {
    if (blade) {
      const th = thrustOf(blade, reach);
      if (!q.last) q.trail.push([blade.base, blade.tip, th]);
      else {
        const n = steps(q.last, blade, reach);
        for (let i = 1; i <= n; i++) q.trail.push([mix(q.last.base, blade.base, i / n), mix(q.last.tip, blade.tip, i / n), th]);
      }
      q.last = { base: blade.base.slice(), tip: blade.tip.slice() };
    }
    const out = [], keep = [];
    for (const h of q.held) {
      const p = pointOf(h.change);
      let reached = false;
      if (p) {
        for (let i = h.checked; i < q.trail.length && !reached; i++) reached = nearR(q.trail[i][0], q.trail[i][1], p, reach, q.trail[i][2]);
        h.checked = q.trail.length;
      }
      (reached ? out : keep).push(reached ? h.change : h);
    }
    q.held = keep;
    return out;
  }

  // Every change still held, in the order they came; the queue is then empty.
  function flush(q) {
    const out = q.held.map((h) => h.change);
    q.held = [];
    return out;
  }

  // Adds piece ids to those the cut freed.
  function free(q, ids) {
    for (const id of ids) if (!q.freed.includes(id)) q.freed.push(id);
  }
  // The ids of the pieces the cut freed; the list is then empty.
  function freed(q) {
    const out = q.freed;
    q.freed = [];
    return out;
  }

  // When a cut `c` ({ activeEnd, sentAt, replyAt }, ms; sentAt and replyAt
  // null until sent or answered) is over and what it holds is shown, the
  // pieces it freed starting to move: at the active stage's end, or
  // AFTER_REPLY_MS after its reply if that comes later; while no reply has
  // come, not before REVEAL_AFTER_MS after the strike (a reply on its way
  // brings the pieces to free). So a cut-off part leaves as the blade passes.
  const REVEAL_AFTER_MS = 400, AFTER_REPLY_MS = 50;
  function finishAt(c) {
    if (c.replyAt !== null && c.replyAt !== undefined) return Math.max(c.activeEnd, c.replyAt + AFTER_REPLY_MS);
    return Math.max(c.activeEnd, c.sentAt === null || c.sentAt === undefined ? -Infinity : c.sentAt + REVEAL_AFTER_MS);
  }

  // Forgets every held change, the trail and the freed pieces.
  function drop(q) {
    q.held = [];
    q.freed = [];
    q.trail = [];
    q.last = null;
  }

  // A flinch for a blow that took `absorbed` momentum, the blade travelling
  // along `travel` (world, horizontal part used) into a body facing `yaw`,
  // at `t` (ms): the waist bends away from the blow (with it), by
  // FLINCH_PER_MOMENTUM degrees per unit absorbed, at most FLINCH_CAP; null
  // for none.
  function flinch(absorbed, travel, yaw, t) {
    const len = Math.hypot(travel[0], travel[2]);
    const amount = Math.min(FLINCH_CAP, Math.max(0, absorbed) * FLINCH_PER_MOMENTUM);
    if (!(len > 0) || !(amount > 0)) return null;
    // travel in the body frame: +x the body's left, +z its front
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const left = (-cy * travel[0] + sy * travel[2]) / len, front = (-sy * travel[0] - cy * travel[2]) / len;
    // waist bend (+ tips the chest to the front) and side (+ tips it to the
    // body's right), so the chest moves along the travel
    return { t0: t, bend: amount * front, side: -amount * left };
  }

  // Adds flinch `f` at `t` (ms) to the angle set `angles` (after
  // Motion.angles, before Rig.clamp), in place; it fades to nothing over
  // FLINCH_MS. Returns `angles`.
  function lean(f, t, angles) {
    if (!f || !angles.torso) return angles;
    const e = (t - f.t0) / FLINCH_MS;
    if (e < 0 || e >= 1) return angles;
    const k = (1 - e) * (1 - e);
    angles.torso[1] += f.bend * k;
    angles.torso[2] += f.side * k;
    return angles;
  }

  return {
    JOINT_ORDER, poseWords, PREVIEW_CAP, MAX_TARGETS, SKIN_MARGIN, THRUST_COS, markThrust, thrustAt, reach, tooClose, fromSkin, travelAfter, lastStretch, touches, firstTouch, preview, previewWhole, landing, head, reachAt, pathDistance, nearby, whole, wholeBlade, armBlade, contactSpan, replies, sent, answered, refused, forget, stopAt,
    request, boneOf, rigid, place, point, voxelAt, meetZone, pending, hold, release, flush, free, freed, drop, flinch, lean, finishAt, REVEAL_AFTER_MS,
  };
})();
