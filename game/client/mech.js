// Hazards, slice 4: the mechanisms on the page (the server's: game/src/mech.rs).
//
// A mechanism is a set of the place's blocks with a pose (the plan's
// `mech` lines, Place.parse): a turn (mrad, without end: the mill's wheel
// and gears, the windlass's drum), a slide (mm: the lift, the portcullis,
// the sluice's gate, the murder hole's weight), a hinge (mrad: doors, the
// trap, levers) or a swing (a pendulum: the chandelier, the cage, the
// counterweight). The server is the authority: its `mech` frame gives
// each motion of its own (`set`), and the page moves it on by the same
// rule every frame (`pose`, as the server's `pose_row`): no tick between.
//
// `step` puts the place where the mechanisms are this frame, for both
// bodies alike (one rule): a slide's blocks raised (Place.raise: Move,
// Nav and the weapons meet them there), a body standing on one carried up
// with it; a hinge's blocks out of the way while it is open (Place.setOff;
// and while a body stands where it would shut, which is then caught). It
// says what the page sends: a body caught by a moving part (in the turning
// gears, under a falling slide, in a shutting door, struck by a swinging
// weight, or a weapon jammed in a moving part: `caught` lines, a few a
// second, STEP_MS), a body come onto a pressure plate (`plate`), and where
// the clone's map must be told (a mechanism started or stopped, or a door
// opened or shut). `model` is a part's matrix, for the drawing.
window.Mech = (() => {
  const G = 9810; // mm/s²
  const LINEAR = 0, FALL = 1, SWING = 2;
  const STILL_MRAD = 20, STEP_MS = 250;
  // (the knobs the page moves poses by: mech.wheel_mrad_s, the turn the
  // wheel has before any frame; mech.swing_ms, how long a swing takes to
  // die away; mech.reach_mm, how near E reaches, m)
  const DEFAULTS = { wheel_mrad_s: 700, swing_ms: 12000, reach: 1.6 };
  const VERB = { sluice: "work the sluice", lift: "work the lift", drop: "trip the portcullis", wind: "turn the windlass", door: "open or shut the door", push: "push it", bell: "ring the bell: the next bout", terminal: "the terminal: spend your points", ammo: "fill your magazines for the gun in hand" };

  function make(b) {
    const mechs = b.plan.mechs, n = mechs.length, B = b.orig || b.blocks;
    const middle = [], radius = [], box = [];
    for (let i = 0; i < n; i++) {
      const ids = b.mechBlocks[i];
      const c = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const id of ids) {
        for (let a = 0; a < 3; a++) {
          c[a] += (B[7 * id + a] + B[7 * id + 3 + a]) / 2;
          lo[a] = Math.min(lo[a], B[7 * id + a]);
          hi[a] = Math.max(hi[a], B[7 * id + 3 + a]);
        }
      }
      middle.push(c.map((v) => v / Math.max(1, ids.length)));
      box.push([...lo, ...hi]);
      // (the farthest corner from the pivot: where a turning part can reach)
      const pv = mechs[i].pivot;
      let r = 0;
      for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) r = Math.max(r, Math.hypot(x - pv[0], y - pv[1], z - pv[2]));
      radius.push(r);
    }
    return {
      b, rows: new Array(n).fill(null), middle, radius, box,
      raised: new Float64Array(n), // mm each slide's blocks are raised in the place now
      meshed: new Float64Array(n), // mm each slide was raised when its mesh was built
      off: Uint8Array.from(mechs, (d, i) => (b.mechBlocks[i].length && b.off[b.mechBlocks[i][0]] ? 1 : 0)), // a hinge's blocks out of the way now (Place.build's: one started open)
      doors: new Set(b.plan.uses.filter((u) => u.action === "door").map((u) => u.target)), // the hinges E opens and shuts
      wasMoving: new Uint8Array(n), caughtAt: new Map(), onPlate: new Map(), knobs: { ...DEFAULTS },
    };
  }

  // The `mech` frame's rows (Net's), received at `now` (ms).
  function set(m, msg, now) {
    for (const r of msg.rows) {
      if (r.mech < 0 || r.mech >= m.rows.length) continue;
      m.rows[r.mech] = { from: r.from, since: now, rate: r.rate, start: now + r.start, stop: r.stop < 0 ? Infinity : now + r.stop, mode: r.mode };
    }
  }

  // Mechanism i's motion, or what it does with none: the wheel turns, the rest stand at their start.
  function rowOf(m, i) {
    if (m.rows[i]) return m.rows[i];
    const d = m.b.plan.mechs[i];
    return { from: d.start, since: 0, rate: d.driver === "water" ? m.knobs.wheel_mrad_s : 0, start: 0, stop: Infinity, mode: LINEAR };
  }
  function root(b, i) {
    let at = i;
    for (let k = 0; k < 8; k++) {
      const d = b.plan.mechs[at];
      if (d.kind === "turn" && Number.isInteger(d.driver)) at = d.driver;
      else break;
    }
    return at;
  }
  const swingLen = (m, i) => Math.max(100, m.b.plan.mechs[i].pivot[1] - m.middle[i][1]);
  const omega = (m, i) => Math.sqrt(G / swingLen(m, i));

  // Mechanism i's pose at t (ms) by `row` (mm or mrad).
  function poseRow(m, i, row, t) {
    const d = m.b.plan.mechs[i], lo = Math.min(d.lo, d.hi), hi = Math.max(d.lo, d.hi);
    if (row.mode === FALL) {
      const dt = Math.max(0, t - row.start) / 1000;
      return Math.max(lo, row.from - 0.5 * G * dt * dt);
    }
    if (row.mode === SWING) {
      const dt = Math.max(0, t - row.start) / 1000;
      return row.from * Math.exp((-dt * 1000) / Math.max(1, m.knobs.swing_ms)) * Math.sin(omega(m, i) * dt);
    }
    const run = Math.max(0, Math.min(Math.max(t, row.since), row.stop) - Math.max(row.since, row.start));
    const p = row.from + (row.rate * run) / 1000;
    return d.kind === "turn" ? p : Math.min(hi, Math.max(lo, p));
  }
  function pose(m, i, t) {
    const d = m.b.plan.mechs[i];
    if (d.kind === "turn" && Number.isInteger(d.driver)) return (pose(m, d.driver, t) * d.ratio) / 1000;
    return poseRow(m, i, rowOf(m, i), t);
  }
  // Whether mechanism i's motion (its root's) moves at t.
  function moving(m, i, t) {
    const ro = root(m.b, i), row = rowOf(m, ro), d = m.b.plan.mechs[ro];
    if (row.mode === FALL) return t >= row.start && poseRow(m, ro, row, t) > Math.min(d.lo, d.hi) + 0.5;
    if (row.mode === SWING) return row.from * Math.exp(-Math.max(0, t - row.start) / Math.max(1, m.knobs.swing_ms)) > STILL_MRAD;
    if (row.rate === 0 || t < row.start || t >= row.stop) return false;
    if (d.kind === "turn") return true;
    const p = poseRow(m, ro, row, t);
    return row.rate > 0 ? p < Math.max(d.lo, d.hi) - 0.5 : p > Math.min(d.lo, d.hi) + 0.5;
  }
  const swingDir = (row) => [Math.sin(row.rate / 1000), Math.cos(row.rate / 1000)];
  // the axis a mechanism turns about now (a unit vector), and how far (radians)
  function turning(m, i, p) {
    const d = m.b.plan.mechs[i];
    if (d.kind === "swing") {
      const w = swingDir(rowOf(m, i));
      return { axis: [-w[1], 0, w[0]], angle: p / 1000 };
    }
    const axis = [0, 0, 0];
    axis[d.axis] = 1;
    return { axis, angle: p / 1000 };
  }
  // v turned `angle` about unit axis k (right-handed, the server's `rotate`)
  function rotate(v, k, angle) {
    const c = Math.cos(angle), s = Math.sin(angle), dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    const cross = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    return [0, 1, 2].map((a) => v[a] * c + cross[a] * s + k[a] * dot * (1 - c));
  }

  // Part i's matrix at t (column-major, metres): from where its mesh was
  // built to where it is drawn now.
  // (`ajar`, the inn's people: a hinge drawn at least this share of the way
  // open for someone who is not a body the server knows; drawn only)
  function model(m, i, t, out = new Float32Array(16), ajar = 0) {
    const d = m.b.plan.mechs[i];
    let p = pose(m, i, t);
    if (ajar > 0 && d.kind === "hinge") { const a = d.hi * ajar * ajar * (3 - 2 * ajar); if (Math.abs(a) > Math.abs(p)) p = a; }
    out.fill(0);
    out[15] = 1;
    if (d.kind === "slide") {
      out[0] = out[5] = out[10] = 1;
      out[13] = (Math.round(p) - m.meshed[i]) / 1000;
      return out;
    }
    const { axis: k, angle } = turning(m, i, p);
    const c = Math.cos(angle), s = Math.sin(angle), t1 = 1 - c;
    const K = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];
    const R = [0, 1, 2].map((r) => [0, 1, 2].map((q) => (r === q ? c : 0) + s * K[r][q] + t1 * k[r] * k[q]));
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) out[q * 4 + r] = R[r][q];
    const pv = d.pivot.map((v) => v / 1000);
    for (let r = 0; r < 3; r++) out[12 + r] = pv[r] - (R[r][0] * pv[0] + R[r][1] * pv[1] + R[r][2] * pv[2]);
    return out;
  }

  // Where block id of mechanism i is at pose p: { mid, half } (mm; a turned
  // block's half its radius each way), as the server's `posed`.
  function posed(m, i, id, p) {
    const b = m.b, d = b.plan.mechs[i], B = b.orig || b.blocks, o = 7 * id, drop = b.drop[id];
    const mid = [(B[o] + B[o + 3]) / 2, (B[o + 1] + B[o + 4]) / 2 - drop, (B[o + 2] + B[o + 5]) / 2];
    const half = [(B[o + 3] - B[o]) / 2, (B[o + 4] - B[o + 1]) / 2, (B[o + 5] - B[o + 2]) / 2];
    if (d.kind === "slide") return { mid: [mid[0], mid[1] + p, mid[2]], half };
    if (d.kind === "turn") return { mid, half };
    const { axis, angle } = turning(m, i, p), pv = d.pivot;
    const t = rotate([mid[0] - pv[0], mid[1] - pv[1], mid[2] - pv[2]], axis, angle);
    const r = Math.hypot(half[0], half[1], half[2]);
    return { mid: [t[0] + pv[0], t[1] + pv[1], t[2] + pv[2]], half: [r, r, r] };
  }

  // Whether a body's hull (feet p, m; hull and height, m; grown `grow` m)
  // meets box { mid, half } (mm).
  function meets(body, at, grow = 0) {
    const p = body.p, h = body.hull + grow;
    const x = p[0] * 1000, y = p[1] * 1000, z = p[2] * 1000, hm = h * 1000;
    return Math.abs(at.mid[0] - x) < at.half[0] + hm && Math.abs(at.mid[2] - z) < at.half[2] + hm
      && at.mid[1] + at.half[1] > y + 20 && at.mid[1] - at.half[1] < y + body.height * 1000;
  }
  // whether mechanism i could reach the body at all (its blocks' box, or
  // the sphere a turning part sweeps)
  function near(m, i, body, p) {
    const d = m.b.plan.mechs[i], q = body.p.map((v) => v * 1000), bx = m.box[i], pad = (body.hull + 0.2) * 1000;
    if (d.kind === "slide") return q[0] > bx[0] - pad && q[0] < bx[3] + pad && q[2] > bx[2] - pad && q[2] < bx[5] + pad && q[1] < bx[4] + p + 200 && q[1] + body.height * 1000 > bx[1] + p - 200;
    if (d.kind === "turn") return q[0] > bx[0] - pad && q[0] < bx[3] + pad && q[2] > bx[2] - pad && q[2] < bx[5] + pad && q[1] < bx[4] + 200 && q[1] + body.height * 1000 > bx[1] - 200;
    const pv = d.pivot, r = m.radius[i] + pad;
    const dx = Math.max(0, Math.abs(q[0] - pv[0]) - 0), dz = Math.abs(q[2] - pv[2]);
    const dy = Math.max(0, pv[1] - r - (q[1] + body.height * 1000), q[1] - (pv[1] + r));
    return dx * dx + dz * dz <= r * r && dy <= 0;
  }

  // This frame's mechanisms at t (ms) for `bodies` ([{ id, p (feet, m,
  // moved: a body on a rising slide is carried), hull, height, stuck
  // ({ block, hand: "left"|"right" } or null: a weapon lodged in a block) }]):
  // the place made so, and { caught: [{ body, mech, block, what }], plates:
  // [{ body, pos (mm) }], touched: [[x0, z0, x1, z1] m] (where the clone's
  // map is out of date), changed: [mechanism] (blocks whose solidity changed) }.
  function step(m, t, bodies, ajar = null) {
    const b = m.b, mechs = b.plan.mechs, out = { caught: [], plates: [], touched: [], changed: [] };
    const B = b.blocks;
    for (let i = 0; i < mechs.length; i++) {
      const d = mechs[i], ids = b.mechBlocks[i];
      if (b.mechLoose[i] || !ids.length) continue;
      const p = pose(m, i, t), mov = moving(m, i, t);
      const bx = m.box[i], area = [bx[0] / 1000 - 0.5, bx[2] / 1000 - 0.5, bx[3] / 1000 + 0.5, bx[5] / 1000 + 0.5];
      if (!!m.wasMoving[i] !== mov) { m.wasMoving[i] = mov ? 1 : 0; if (d.kind === "slide" || d.kind === "hinge") out.touched.push(area); }
      let hit = null; // the first block that catches each body: Map body → block
      const catches = (body, block, what) => { (hit || (hit = new Map())).set(body.id, { block, what }); };
      if (d.kind === "slide") {
        const mm = Math.round(p), dmm = mm - m.raised[i];
        if (dmm !== 0) {
          // a body standing on it is carried up (down, Move's fall takes it)
          if (dmm > 0) {
            for (const body of bodies) {
              if (!body.p) continue;
              for (const id of ids) {
                if (b.level[id] >= Place.GONE) continue;
                const o = 7 * id, top = B[o + 4] / 1000;
                if (B[o] / 1000 < body.p[0] + body.hull && B[o + 3] / 1000 > body.p[0] - body.hull && B[o + 2] / 1000 < body.p[2] + body.hull && B[o + 5] / 1000 > body.p[2] - body.hull && Math.abs(body.p[1] - top) < 0.08) {
                  body.p[1] = top + dmm / 1000;
                  break;
                }
              }
            }
          }
          Place.raise(b, ids, mm);
          m.raised[i] = mm;
          out.changed.push(i);
        }
        // (falling or let down onto a body: it is under it)
        if (mov && rowOf(m, root(b, i)).mode !== SWING && (rowOf(m, i).mode === FALL || rowOf(m, i).rate < 0)) {
          for (const body of bodies) {
            if (!body.p || !near(m, i, body, p)) continue;
            for (const id of ids) {
              if (b.level[id] >= Place.GONE) continue;
              const at = posed(m, i, id, p);
              if (meets(body, at) && at.mid[1] - at.half[1] > body.p[1] * 1000 + 300) { catches(body, id, 0); break; }
            }
          }
        }
      } else if (d.kind === "hinge") {
        // (a door swinging open lets by from the start of its swing; one swinging shut, till it is half shut)
        const row = m.doors.has(i) ? rowOf(m, i) : null, opening = !!row && mov && row.rate * (d.hi - d.lo) > 0;
        const open = opening || Place.hingeOpen(d, p);
        let inWay = false;
        if (!open || m.off[i]) {
          // (a body where it would shut keeps it out of the way: shut on it, it is caught)
          for (const body of bodies) {
            if (!body.p || !near(m, i, body, p)) continue;
            for (const id of ids) {
              if (b.level[id] >= Place.GONE) continue;
              const o = 7 * id;
              const shut = { mid: [(B[o] + B[o + 3]) / 2, (B[o + 1] + B[o + 4]) / 2, (B[o + 2] + B[o + 5]) / 2], half: [(B[o + 3] - B[o]) / 2, (B[o + 4] - B[o + 1]) / 2, (B[o + 5] - B[o + 2]) / 2] };
              if (meets(body, shut)) { inWay = true; if (mov && !opening && m.doors.has(i)) catches(body, id, 0); break; }
            }
          }
        }
        const off = open || inWay || (ajar && ajar.get(d.name) > 0.5) ? 1 : 0; // (`ajar`: drawn open for one of the inn's people, it lets the player by too)
        if (off !== m.off[i]) { m.off[i] = off; Place.setOff(b, ids, !!off); out.touched.push(area); out.changed.push(i); }
        // (a door is held only by a body standing in the doorway it shuts: it
        // brushes past any other. Its boards' reach is taken as a ball 1 m
        // round, and anybody near it used to stall it half way. 2026-12-23)
        if (mov && !m.doors.has(i) && Math.abs(d.hi - d.lo) > 1000) {
          for (const body of bodies) {
            if (!body.p || !near(m, i, body, p)) continue;
            for (const id of ids) {
              if (b.level[id] >= Place.GONE) continue;
              if (meets(body, posed(m, i, id, p), -0.1)) { catches(body, id, 0); break; }
            }
          }
        }
      } else if (mov) {
        // a turning part: touching it; a swinging thing: where it swings to
        for (const body of bodies) {
          if (!body.p || !near(m, i, body, p)) continue;
          for (const id of ids) {
            if (b.level[id] >= Place.GONE) continue;
            if (meets(body, posed(m, i, id, p), d.kind === "turn" ? 0.08 : 0)) { catches(body, id, 0); break; }
          }
        }
      }
      // a weapon lodged in a moving part
      if (mov) for (const body of bodies) if (body.stuck && Number.isInteger(body.stuck.block) && b.mechOf[body.stuck.block] === i) catches(body, body.stuck.block, body.stuck.hand === "left" ? 1 : 2);
      if (hit) {
        for (const [id, c] of hit) {
          const key = `${i}:${id}:${c.what}`, last = m.caughtAt.get(key);
          if (last !== undefined && t - last < STEP_MS) continue;
          m.caughtAt.set(key, t);
          out.caught.push({ body: id, mech: i, block: c.block, what: c.what });
        }
      }
    }
    // pressure plates: a body come onto one (its feet on its top)
    for (const body of bodies) {
      if (!body.p) continue;
      b.plan.plates.forEach((pl, k) => {
        const on = b.plateBlocks[k].some((id) => {
          const o = 7 * id;
          return b.level[id] < Place.GONE && body.p[0] * 1000 >= B[o] - 100 && body.p[0] * 1000 < B[o + 3] + 100 && body.p[2] * 1000 >= B[o + 2] - 100 && body.p[2] * 1000 < B[o + 5] + 100 && Math.abs(body.p[1] * 1000 - B[o + 4]) <= 150;
        });
        const key = `${body.id}:${k}`, was = m.onPlate.get(key) || false;
        if (on && !was) out.plates.push({ body: body.id, pos: body.p.map((v) => Math.round(v * 1000)) });
        m.onPlate.set(key, on);
      });
    }
    return out;
  }

  // How near thing k's nearest block is to a chest at p (mm), and its middle: { d (m), at: [x, z] (m) }, or null with none left
  function reachOf(m, k, p, t) {
    const b = m.b, chest = [p[0] * 1000, p[1] * 1000 + 1200, p[2] * 1000];
    let dmin = Infinity, mid = null;
    for (const id of b.useBlocks[k]) {
      if (b.level[id] >= Place.GONE) continue;
      const mi = b.mechOf[id];
      let at;
      if (mi >= 0) at = posed(m, mi, id, pose(m, mi, t));
      else {
        const B = b.blocks, o = 7 * id;
        at = { mid: [(B[o] + B[o + 3]) / 2, (B[o + 1] + B[o + 4]) / 2, (B[o + 2] + B[o + 5]) / 2], half: [(B[o + 3] - B[o]) / 2, (B[o + 4] - B[o + 1]) / 2, (B[o + 5] - B[o + 2]) / 2] };
      }
      let d2 = 0;
      for (let a = 0; a < 3; a++) d2 += Math.max(0, Math.abs(at.mid[a] - chest[a]) - at.half[a]) ** 2;
      if (Math.sqrt(d2) < dmin) { dmin = Math.sqrt(d2); mid = at.mid; }
    }
    return mid ? { d: dmin / 1000, at: [mid[0] / 1000, mid[2] / 1000] } : null;
  }
  // What E would do at the nearest thing within reach of a body at p
  // (feet, m) at t: { use (the `use` line's index), text, d (m) } or null.
  function offer(m, p, t) {
    const b = m.b;
    let best = null;
    b.plan.uses.forEach((u, k) => {
      const r = reachOf(m, k, p, t);
      // (a little short of the server's reach: a moment's walk is forgiven there)
      if (r && r.d <= m.knobs.reach * 0.9 && (!best || r.d < best.d)) best = { use: k, text: `hold E: ${VERB[u.action] || "use it"}`, d: r.d, at: r.at };
    });
    if (best) {
      const u = b.plan.uses[best.use], d = b.plan.mechs[u.target], tp = pose(m, u.target, t);
      if (u.action === "door") best.text = Place.hingeOpen(d, tp) ? "hold E: shut the door" : "hold E: open the door";
      else if (u.action === "wind") best.text = tp >= Math.max(d.lo, d.hi) - 0.5 ? "hold E: wind the portcullis down" : "hold E: wind the portcullis up";
      else if (u.action === "push") best.text = `hold E: push the ${u.thing}`;
      else if (u.action === "sluice") best.text = "hold E: pull the sluice lever";
      else if (u.action === "lift") best.text = "hold E: send the lift";
      else if (u.action === "drop") best.text = "hold E: pull the portcullis lever";
    }
    return best;
  }

  // The other leaf of a pair of doors (`<name>` and `<name>-half`) by use k,
  // when it stands as k's does (both shut, or both open) and is in reach: its use, or -1
  function pair(m, k, p, t) {
    const b = m.b, name = b.plan.mechs[b.plan.uses[k].target].name, other = name.endsWith("-half") ? name.slice(0, -5) : `${name}-half`;
    const o = b.plan.uses.findIndex((u) => u.action === "door" && b.plan.mechs[u.target].name === other);
    if (o < 0) return -1;
    const open = (u) => { const i = b.plan.uses[u].target; return Place.hingeOpen(b.plan.mechs[i], pose(m, i, t)); };
    const r = reachOf(m, o, p, t);
    return open(o) === open(k) && r && r.d <= m.knobs.reach * 0.95 ? o : -1;
  }

  return { pair, DEFAULTS, LINEAR, FALL, SWING, STEP_MS, make, set, rowOf, root, pose, poseRow, moving, model, posed, step, offer, rotate };
})();
