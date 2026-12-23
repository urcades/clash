// The flail swung (the flail, slice 2:
// docs/superpowers/specs/2026-12-08-flail-design.md, section 6): what the
// arm does with a flail in the hand, for either body by the same code.
// Pure functions of their arguments; the caller keeps each body's state
// (`create`) beside its chain's (Chain.create).
//
// - A click is the usual keyed swing, carried by the haft; the head on the
//   chain (Chain.step) lags and comes round late: nothing here moves it.
// - Held (the swing's hold stage, for a slash, sweep, backhand or chop),
//   the wrist turns the haft in a small cone, its tip going round a circle
//   of `spinMm` (`drive`), its own way, at least as fast as the chain
//   swings of itself (a head hanging still is pumped like a swing until it
//   goes over the top). Once the head goes round faster, the wrist goes
//   with it a lead ahead, as a hand spinning a weight does: up to a quarter
//   turn, less as the chain's pull (the head's weight and its turning)
//   outgrows the arm's force at the hand (Live.push over ARM_M, `push` of
//   it). The wrist's small circle alone spins the head up slowly; the rest
//   of the arm's work (the whole arm swinging it, not posed) urges the head
//   round directly (`urge`): `push` of the arm's force, less as the head
//   nears the fastest the arm could whirl the whole flail (`most`,
//   Live.whirl's rule for haft, chain and head at the head's reach), so it
//   never passes it.
// - Let go, the swing runs from where it was drawn back; the wrist's
//   circle eases out over EASE_MS and the head leaves along its tangent,
//   carried by the chain (a let-go at the wrong point throws wide: nothing
//   here aims it).
// - The stab and the lunge are the haft's jab (its iron cap, blunt): no
//   spin, a held one charges as any held swing does.
// - The chain pulls back on the hand (`pull`): the hand gives toward the
//   head by `pull` × the chain's pull over the arm's force, at most
//   PULL_MOST, turned into the arm's turn about its shoulder (`armTurn`,
//   for Attack.lagArm).
//
// The state (`create`): { mode ("idle" | "swing" | "spin" | "release" |
// "jab"), since (ms: the mode began), phi (the wrist's circle, radians),
// way (+1 / -1: the spin's own way), head ({ at, v, speed }: the head's
// centre (world m), velocity (m/s) and speed, set by `sense` each frame;
// null before the first), share (the spin's speed over `most`, 0..1),
// most (m/s), pull ([yaw, pitch], the arm's give, eased) }. Slice 3 claims
// the head's blows from `head` and `mode`.
//
// Units: metres, seconds, kilograms, radians. Matrices are Mat's,
// column-major, as Attack.itemMatrix makes them (+y along the haft).
window.Flail = (() => {
  const G = 9.81;
  // The arm's lever, shoulder to hand (m): its push (N·m, Live.push) as a
  // force at the hand.
  const ARM_M = 0.6;
  // The wrist's circle comes on over this when the spin starts, and eases
  // out over it once let go (ms).
  const EASE_MS = 120;
  // The fastest the wrist goes round its circle (rad/s), and how fast it
  // takes up its lead on a head that goes round (per second).
  const WRIST_RATE = 60, LOCK = 20;
  // The most the chain's pull turns the arm (radians), and how fast the
  // arm's give follows it (per second).
  const PULL_MOST = 0.35, PULL_RATE = 12;
  // The swings that spin when held; the jabs.
  const SPINS = new Set(["slash", "sweep", "backhand", "chop", "low-sweep", "low-backhand", "slam"]);
  const JABS = new Set(["stab", "lunge"]);
  // The knobs' defaults (flail.spin_mm, flail.spin_push, flail.pull;
  // slice 4: flail.link_mm, the chain's half thickness, mm).
  const DEFAULTS = Object.freeze({ spinMm: 150, push: 0.25, pull: 0.3, linkMm: 8 });

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

  const create = (way = 1) => ({ mode: "idle", since: 0, phi: 0, way: way < 0 ? -1 : 1, head: null, share: 0, most: 0, pull: [0, 0] });
  // Whether row `row` is a flail (its row has a chain: Chain.of).
  const is = (row) => !!Chain.of(row);

  // What a body holding a flail is doing with it: `swing` its running
  // swing (null: none) at stage `stage` (Attack.phase's); `prev` the mode
  // it was in.
  function modeOf(swing, stage, prev) {
    if (!swing) return "idle";
    if (JABS.has(swing.variant)) return "jab";
    if (!SPINS.has(swing.variant)) return "swing";
    if (stage === "hold") return "spin";
    if (stage === "active" && (prev === "spin" || prev === "release")) return "release";
    return "swing";
  }
  // The state's mode for this frame (in place; returns it).
  function frame(s, swing, stage, now) {
    const mode = modeOf(swing, stage, s.mode);
    if (mode !== s.mode) { s.mode = mode; s.since = now; }
    if (mode === "idle" || mode === "jab") s.share = 0;
    return s;
  }
  // How far the wrist's circle is on (0..1) at `now`.
  function amount(s, now) {
    const u = clamp((now - s.since) / EASE_MS, 0, 1);
    return s.mode === "spin" ? u : s.mode === "release" ? 1 - u : 0;
  }

  // The flail's figures: { haft (Live.inertia's for the held row), head
  // (kg), chain (kg), length (m, the chain's), anchor (m, the chain's
  // fixing from the hand), reach (m, the head's centre from the hand at
  // full stretch), whole (Live.inertia's shape for haft, chain and head
  // about the hand) }, or null.
  function figures(row, materials) {
    const chain = Chain.of(row), haft = chain ? window.Live.inertia(row, materials) : null;
    if (!haft) return null;
    const head = (Number(chain.head_g) || 0) / 1000, links = (chain.links * (Number(chain.link_g) || 0)) / 1000;
    const length = chain.length_mm / 1000, anchor = Math.max(0, haft.reach), reach = anchor + length, mid = anchor + length / 2;
    const mass = haft.mass + head + links;
    const first = haft.balance * haft.mass + links * mid + head * reach;
    const turn = haft.turn + links * mid * mid + head * reach * reach;
    return { haft, head, chain: links, length, anchor, reach, whole: { mass, balance: first / mass, turn } };
  }
  // The fastest the head can go (m/s) with the arm's push `tau` (N·m):
  // the whole flail whirled as the live weapon's rule has it, at the
  // head's reach.
  const most = (fig, tau) => (fig ? window.Live.whirl(fig.whole, tau) * fig.reach : 0);

  // The head as chain state `c` has it (Chain's, stepped over `dt`):
  // { at, v, speed }, or null.
  function headOf(c, dt) {
    if (!c || !(dt > 0)) return null;
    const j = 3 * c.n, h = Math.min(dt, Chain.MOST_DT) / Chain.SUBSTEPS; // (Chain.step's own clamp)
    const v = [(c.p[j] - c.q[j]) / h, (c.p[j + 1] - c.q[j + 1]) / h, (c.p[j + 2] - c.q[j + 2]) / h];
    return { at: [c.p[j], c.p[j + 1], c.p[j + 2]], v, speed: Math.hypot(v[0], v[1], v[2]) };
  }
  // After the chain is stepped: the head noted on the state (and its
  // share of `most`, `vMost`, while it spins). Returns the state.
  function sense(s, c, dt, vMost) {
    const h = headOf(c, dt);
    if (h) s.head = h;
    s.most = vMost > 0 ? vMost : 0;
    if (s.mode === "spin" || s.mode === "release") s.share = s.head && s.most > 0 ? clamp(s.head.speed / s.most, 0, 1) : 0;
    return s;
  }

  // Rotate `v` about unit axis `k` by angle `a` (Rodrigues).
  function turn(v, k, cos, sin) {
    const kv = cross(k, v), d = dot(k, v) * (1 - cos);
    return [v[0] * cos + kv[0] * sin + k[0] * d, v[1] * cos + kv[1] * sin + k[1] * d, v[2] * cos + kv[2] * sin + k[2] * d];
  }

  // The wrist's turn this frame, on the haft's matrix `m` (in place;
  // returns it): while it spins or eases out, the haft turned about the
  // palm (`gripM` behind the matrix's origin, along it) so its chain's
  // fixing goes round a circle of `k.spinMm` across the haft, the wrist
  // leading the head (last frame's, `s.head`) as the opening describes.
  // `o` = { chain (the row's), metres (a voxel's), gripM, tau (the arm's
  // push, N·m), fig (`figures`), now, dt, k (the knobs) }.
  function drive(s, m, o) {
    const amt = amount(s, o.now);
    if (!(amt > 0) || !o.fig) return m;
    const x = [m[0], m[1], m[2]], y = [m[4], m[5], m[6]], z = [m[8], m[9], m[10]];
    const origin = [m[12], m[13], m[14]];
    const pivot = [0, 1, 2].map((r) => origin[r] - y[r] * o.gripM);
    const fix = Chain.apply(m, Chain.cellAt(o.chain.from, o.metres));
    const L = Math.hypot(...sub(fix, pivot));
    const a = Math.min((o.k.spinMm / 1000) * amt, 0.8 * L);
    if (!(a > 0) || !(L > 0)) return m;
    // where the head is round the circle, and which way it goes: the
    // wrist goes round its own way at least as fast as the chain swings of
    // itself (a head hanging still is pumped, like a swing, until it goes
    // over the top), and once the head goes round faster, with it, a lead
    // ahead of it
    const swingRate = Math.sqrt(G / Math.max(0.05, o.fig.length)), dt = Math.max(0, o.dt);
    let rate = s.way * swingRate, lock = 0, want = s.phi;
    const h = s.head;
    if (h) {
      const r = sub(h.at, fix), ru = dot(r, x), rw = dot(r, z);
      const vu = dot(h.v, x), vw = dot(h.v, z), r2 = ru * ru + rw * rw;
      const om = r2 > 1e-6 ? (ru * vw - rw * vu) / r2 : 0;
      const pullN = o.fig.head * (h.speed * h.speed / Math.max(0.05, o.fig.length) + G);
      const force = (o.k.push * o.tau) / ARM_M;
      const vMost = s.most > 0 ? s.most : most(o.fig, o.tau);
      const share = Math.min(1, force / Math.max(1e-6, pullN)) * Math.max(0, 1 - (h.speed / Math.max(1e-6, vMost)) ** 2);
      rate = s.way * Math.min(WRIST_RATE, Math.max(swingRate, om * s.way));
      lock = clamp((om * s.way) / swingRate - 1, 0, 1);
      want = Math.atan2(rw, ru) + s.way * Math.asin(clamp(share, 0, 1));
    }
    const ahead = s.phi + rate * dt;
    s.phi = wrap(ahead + lock * Math.min(1, LOCK * dt) * wrap(want - ahead));
    const d = [0, 1, 2].map((r) => Math.cos(s.phi) * x[r] + Math.sin(s.phi) * z[r]);
    if (o.c && h && s.mode === "spin") urge(s, o.c, fix, y, d, o, dt);
    const k = cross(y, d), kl = Math.hypot(k[0], k[1], k[2]);
    if (!(kl > 1e-9)) return m;
    const axis = [k[0] / kl, k[1] / kl, k[2] / kl], sin = a / L, cos = Math.sqrt(1 - sin * sin);
    const nx = turn(x, axis, cos, sin), ny = turn(y, axis, cos, sin), nz = turn(z, axis, cos, sin);
    const no = turn(sub(origin, pivot), axis, cos, sin);
    for (let r = 0; r < 3; r++) {
      m[r] = nx[r]; m[4 + r] = ny[r]; m[8 + r] = nz[r];
      m[12 + r] = pivot[r] + no[r];
    }
    return m;
  }

  // The arm's work on the head beyond the wrist's circle (the whole arm
  // swinging it round, which the pose does not show): the head urged
  // round the circle its own way (across the haft `y`, about the chain's
  // fixing `fix`; a head on the haft's line is urged across the wrist's
  // way `d`) by `k.push` of the arm's force at the hand, less as it nears
  // the most the arm can give it (`s.most`), for `dt`. In place on chain
  // state `c` (its head's last step, so the step carries it).
  function urge(s, c, fix, y, d, o, dt) {
    const h = s.head, vMost = s.most > 0 ? s.most : most(o.fig, o.tau);
    if (!h || !(vMost > 0) || !(o.fig.head > 0)) return;
    const r = sub(h.at, fix), along = dot(r, y);
    let rad = [r[0] - y[0] * along, r[1] - y[1] * along, r[2] - y[2] * along];
    if (Math.hypot(rad[0], rad[1], rad[2]) < 0.05) rad = d;
    const t = cross(y, rad), tl = Math.hypot(t[0], t[1], t[2]);
    if (!(tl > 1e-9)) return;
    const f = ((o.k.push * o.tau) / ARM_M) * Math.max(0, 1 - (h.speed / vMost) ** 2);
    const dv = (f / o.fig.head) * dt * s.way / tl, j = 3 * c.n, sub_h = dt / Chain.SUBSTEPS;
    for (let k = 0; k < 3; k++) c.p[j + k] += t[k] * dv * sub_h;
  }

  // The chain's pull on the hand this frame: the hand's give toward the
  // head (world m), from the head (`s.head`) and the chain's fixing `fix`
  // (world): the head's weight and its turning along the chain, as a share
  // of the arm's force at the hand, `k.pull` of the arm's lever, at most
  // PULL_MOST of it. [0, 0, 0] with no head.
  function pull(s, fix, fig, tau, k) {
    const h = s.head;
    if (!h || !fig || !fix) return [0, 0, 0];
    const r = sub(h.at, fix), d = Math.hypot(r[0], r[1], r[2]);
    if (!(d > 1e-6)) return [0, 0, 0];
    const u = [r[0] / d, r[1] / d, r[2] / d];
    // (the head's speed across the chain turns it about the fixing; along
    // it, nothing: a chain pulls only when taut)
    const vAlong = dot(h.v, u), across2 = Math.max(0, h.speed * h.speed - vAlong * vAlong);
    const pullN = Math.max(0, fig.head * (across2 / Math.max(0.05, d) - G * u[1]));
    const force = Math.max(1e-6, tau / ARM_M);
    const give = Math.min(PULL_MOST, (k.pull * pullN) / force) * ARM_M;
    return [u[0] * give, u[1] * give, u[2] * give];
  }
  // The arm's turn about its shoulder (Attack.lagArm's { yaw (+ toward the
  // body's left), pitch (+ up) }) that moves the hand by `delta` (world
  // m, small), the shoulder at `shoulder`, the hand at `hand`, the body
  // facing `yaw` (its forward [-sin yaw, 0, -cos yaw]).
  function armTurn(delta, shoulder, hand, yaw) {
    const r = sub(hand, shoulder);
    const up = [0, 1, 0], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const a = cross(up, r), b = cross(right, r);
    const ty = dot(delta, a) / Math.max(0.01, dot(a, a)), tp = dot(delta, b) / Math.max(0.01, dot(b, b));
    return { yaw: clamp(ty, -PULL_MOST, PULL_MOST), pitch: clamp(tp, -PULL_MOST, PULL_MOST) };
  }
  // The arm's give eased toward `want` ({ yaw, pitch }) over `dt` (in
  // place on `s.pull`); returns { yaw, pitch }.
  function ease(s, want, dt) {
    const g = 1 - Math.exp(-PULL_RATE * Math.max(0, dt));
    s.pull[0] += (want.yaw - s.pull[0]) * g;
    s.pull[1] += (want.pitch - s.pull[1]) * g;
    return { yaw: s.pull[0], pitch: s.pull[1] };
  }

  // ---- the head's blows (the flail, slice 3; game/src/flail.rs) ----
  // The head's segment (m): the server meets with a HEAD_MM segment along
  // the chain through the head's centre, swollen by its radius.
  const HEAD_M = 0.01;
  // The head as a weapon row for the touch tests (Cut.reach, Bout's): a
  // short blunt segment whose half thickness is the head's radius
  // (`chain.radius_mm`, the server's; half the head's cells across
  // without it), or null.
  function headRow(row) {
    const chain = Chain.of(row);
    if (!chain) return null;
    const r = Number(chain.radius_mm) > 0 ? Number(chain.radius_mm) : 30;
    const mm = HEAD_M * 1000;
    return { grip_mm: 0, length_mm: mm, hands: 1, zones: [{ from_mm: 0, to_mm: mm, contact: "blunt", half_thickness_mm: r }] };
  }
  // The head's centre (world m) on chain state `c`: its centre cell (0 0
  // 0) under Chain.headMatrix's (`m` its scratch matrix).
  function centreOf(c, chain, metres, m) {
    return Chain.apply(Chain.headMatrix(c, chain, metres, m), Chain.cellAt([0, 0, 0], metres));
  }
  // One sample of a flail line: the haft `haft` ({ base, tip }), the head's
  // centre and the chain's points (fixing first, the head's eye last) of
  // chain state `c`, all world m, each moved by `by` (m: the body met's
  // move since, so the path is relative to it; none: as they are).
  function sample(haft, centre, c, by) {
    const d = by || [0, 0, 0], mv = (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
    const chain = [];
    for (let i = 0; i <= c.n; i++) chain.push(mv([c.p[3 * i], c.p[3 * i + 1], c.p[3 * i + 2]]));
    return { base: mv(haft.base), tip: mv(haft.tip), head: mv(centre), chain };
  }
  // A sample moved by `by` (m).
  const moved = (s, by) => ({ base: s.base.map((x, k) => x + by[k]), tip: s.tip.map((x, k) => x + by[k]), head: s.head.map((x, k) => x + by[k]), chain: s.chain.map((p) => p.map((x, k) => x + by[k])) });
  // The head's segment of sample `s` as a blade ({ base, tip }, m): along
  // the chain's last link through the head's centre.
  function headBlade(s) {
    const eye = s.chain[s.chain.length - 1], d = [0, 1, 2].map((k) => s.head[k] - eye[k]);
    const l = Math.hypot(d[0], d[1], d[2]), u = l > 1e-6 ? d.map((x) => x / l) : [0, -1, 0], h = HEAD_M / 2;
    return { base: s.head.map((x, k) => x - u[k] * h), tip: s.head.map((x, k) => x + u[k] * h) };
  }
  // The flail line `word` ("fstrike" or "flive") from strike line
  // `strikeLine` (Cut.request's over the haft's samples, attack "flail")
  // and `samples` (the same samples with their head and chain): the
  // chain's point count after the sample count, and each sample's head's
  // centre and chain's points after its haft's six words (mm). Null when
  // they do not fit.
  function line(strikeLine, word, samples) {
    if (typeof strikeLine !== "string" || !strikeLine.startsWith("strike ") || !samples.length) return null;
    const w = strikeLine.split(" "), n = Number(w[8]), c = samples[0].chain.length;
    if (n !== samples.length || samples.some((s) => s.chain.length !== c)) return null;
    const mm = (v) => Math.round(v * 1000);
    const out = [word, ...w.slice(1, 9), String(c)];
    for (let i = 0; i < n; i++) {
      out.push(...w.slice(9 + 6 * i, 15 + 6 * i), ...samples[i].head.map(mm));
      for (const p of samples[i].chain) out.push(...p.map(mm));
    }
    out.push(...w.slice(9 + 6 * n));
    return out.join(" ");
  }

  return { HEAD_M, headRow, centreOf, sample, moved, headBlade, line, G, ARM_M, EASE_MS, urge, WRIST_RATE, LOCK, PULL_MOST, PULL_RATE, SPINS, JABS, DEFAULTS, create, is, modeOf, frame, amount, figures, most, headOf, sense, drive, pull, armTurn, ease };
})();
