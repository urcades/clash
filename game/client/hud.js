// What is drawn over the world: the reticle (where the weapon would go,
// whether it would meet the target, and where first, how charged a held
// attack is, and for a blunt weapon its head at the end of the path), the
// two logs and the after-fight report (the readout and bodies, slice 4:
// `felt` your log at the bottom left, `seen` the clone's at the top left,
// each [{ text, alpha }] as Readout.shown gives them; `report` the
// report's columns), and the swap hint at the bottom centre (`swap`: {
// text (the hint, or null), progress (0..1, E held toward it: a ring that
// fills), ring (false: no ring, the words only: nothing is offered; true
// when not given), error (a refused swap's words, or null) }). With `close` (only a
// shaft or a haft would meet the target: Cut.tooClose) the path is drawn
// thin and dim with a small "too close", and no ring, contact or head.
// In the overhead view (`view` "over") the same path is drawn, seen from
// above, but not the centre dot or the contact ring, and a held charge's
// meter rings the cursor. After a change of view its name shows at the top
// centre for a moment (`viewLabel`). `project`, `reticle`, `discRadius`,
// `chargeLook`, `wrapText` and `viewLabel` are pure; `draw` paints them
// on a 2D canvas context, in CSS pixels, clearing it first.
//
// Bits are the server's `caps` frame: part bit i is anatomy part i (`names`
// gives the ids, in that order); capability bits are GRASP_LEFT 0,
// GRASP_RIGHT 1, STAND_LEFT 2, STAND_RIGHT 3, CONSCIOUS 4, ALIVE 5.
//
// The testing bars (stage 3C, `wind.show` on): with `wind` ({ player,
// clone }: Wind records) two bars at the bottom left, the player's lowest,
// each filled to its wind and marked at its capacity (`windBars`, pure);
// without `wind`, none. A testing aid, not the game's: wind is meant to be
// read from the bodies.
window.Hud = (() => {
  const GRASP_LEFT = 0, GRASP_RIGHT = 1, STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5;
  const NEAR_W = 0.05; // clip w below this (metres in front of the eye) is behind or at the camera
  const RING_UNDER = 24; // px: a path shorter than this is drawn as a ring (a stab, a lunge)
  const RING_RADIUS = 7, DOT_RADIUS = 2, CONTACT_RADIUS = 6;
  const HEAD_MIN = 3, HEAD_MAX = 28; // px: the smallest and largest head disc drawn
  const PATH = "rgba(255, 244, 214, 0.9)", OUTLINE = "rgba(0, 0, 0, 0.75)";
  const CONTACT = "rgba(255, 196, 120, 1)";
  const OUT_OF_REACH = { alpha: 0.45, dash: [5, 6] }; // the path when it meets nothing
  const TOO_CLOSE = { alpha: 0.45, width: 0.75, ring: 4, text: "too close", px: 11 }; // the path when only a shaft would meet
  const TEXT = "#f2efe6", BACKING = "rgba(0, 0, 0, 0.55)";
  // a held attack's charge: the path thickens from PATH_WIDTH by up to
  // CHARGE_WIDTH and warms toward CHARGED; a meter round the centre dot
  // fills a turn, and at full charge closes into a ring with a halo
  const PATH_WIDTH = 1.5, CHARGE_WIDTH = 2.5, METER_RADIUS = 9, HALO_RADIUS = 13;
  const PALE = [255, 244, 214], CHARGED = [255, 176, 64];
  const FONT_PX = 12, LINE_PX = 16, PAD = 6, MARGIN = 10;
  const HINT_PX = 15, HINT_BOTTOM = 56, HINT_RING = 8, ERROR = "#ffb4a0";
  const LABEL_MS = 1500, LABEL_PX = 16, LABEL_TOP = 18; // the view's name after a change
  const VIEW_NAMES = { first: "first person", third: "third person", over: "overhead" };

  // The world point `p` (metres) projected by `viewProj` (Mat, column-major)
  // to pixels of a `width` × `height` view, x right and y down: { x, y }, or
  // null when it is behind the camera.
  function project(p, viewProj, width, height) {
    const m = viewProj;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (!(w > NEAR_W)) return null;
    const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w;
    const y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
  }

  // The samples' blade tips (`{ tip }`, as Attack.path gives them), each
  // projected as `project` does; points behind the camera are dropped.
  // With `seeAt` (optional: world point → 0..1), each point carries `see`,
  // what it says at its tip (`draw` fades the path by it).
  function reticle(samples, viewProj, width, height, seeAt = null) {
    const out = [];
    for (const s of samples) {
      const q = project(s.tip, viewProj, width, height);
      if (!q) continue;
      if (seeAt) q.see = seeAt(s.tip);
      out.push(q);
    }
    return out;
  }

  // The radius in pixels of a disc of `radius` metres at the world point
  // `p`, seen by `viewProj` in a `width` × `height` view (from the
  // projections of `p` and of a point `radius` above it); 0 when `p` is
  // behind the camera.
  function discRadius(p, radius, viewProj, width, height) {
    const m = viewProj;
    const w0 = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15], w1 = w0 + m[7] * radius;
    if (!(w0 > NEAR_W) || !(w1 > NEAR_W)) return 0;
    const x0 = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y0 = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const x1 = x0 + m[4] * radius, y1 = y0 + m[5] * radius;
    return Math.hypot((x1 / w1 - x0 / w0) * width / 2, (y1 / w1 - y0 / w0) * height / 2);
  }

  // How the reticle looks for a held attack's `charge` (0..1; null when
  // none is held): the path's `width` and colour, its `glow` (0..1, how far
  // toward CHARGED), and whether the charge is `full`.
  function chargeLook(charge) {
    if (charge === null || charge === undefined) return null;
    const c = Math.min(1, Math.max(0, Number(charge) || 0));
    const rgb = PALE.map((v, k) => Math.round(v + (CHARGED[k] - v) * c));
    return { width: PATH_WIDTH + CHARGE_WIDTH * c, glow: c, color: `rgba(${rgb.join(", ")}, ${0.9 + 0.1 * c})`, full: c >= 1 };
  }

  // The view's name to show at `now` (ms) for the view `view` entered at
  // `since` (ms; null: the view never changed since the page loaded): for
  // LABEL_MS after the change, else null.
  function viewLabel(view, since, now) {
    if (since === null || since === undefined || !(now - since < LABEL_MS)) return null;
    return VIEW_NAMES[view] || null;
  }

  // The top centre's words at `now`: the view's name (as viewLabel, for the
  // view entered at `viewSince`) or the notice `note` ({ text, since }, or
  // null; as `notice`), whichever began later while both show; null when
  // neither does.
  function slot(view, viewSince, note, now) {
    const a = viewLabel(view, viewSince, now);
    const b = note ? notice(note.text, note.since, now) : null;
    if (a === null || b === null) return a === null ? b : a;
    return note.since >= viewSince ? b : a;
  }

  const length = (pts) => {
    let n = 0;
    for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return n;
  };

  // Strokes the current path twice: a dark outline under a pale (or the
  // given) line.
  function stroke(ctx, width, color = PATH) {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  // (blood, slice 2, the owner) How the wrap's meter looks at `progress`
  // (0..1, the share of the wrap's time gone; null when not wrapping): the
  // charge meter's arc, in the bands' cream, with no halo (a wrap that
  // completes is done, not held).
  const WRAPPING = [236, 226, 200];
  function wrapLook(progress) {
    if (progress === null || progress === undefined) return null;
    const c = Math.min(1, Math.max(0, Number(progress) || 0));
    return { width: PATH_WIDTH, glow: c, color: `rgba(${WRAPPING.join(", ")}, 0.95)`, full: false };
  }

  // The charge meter round the centre (cx, cy): an arc from the top,
  // clockwise, the charge's share of a turn; full, a whole ring and a halo.
  function meter(ctx, cx, cy, look) {
    const top = -Math.PI / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, METER_RADIUS, top, top + 2 * Math.PI * look.glow);
    stroke(ctx, look.full ? 3 : 2, look.color);
    if (!look.full) return;
    ctx.beginPath();
    ctx.arc(cx, cy, HALO_RADIUS, top, top + 2 * Math.PI);
    ctx.globalAlpha = 0.6;
    stroke(ctx, 1, look.color);
    ctx.globalAlpha = 1;
  }

  // Clears `ctx` (a `width` × `height` CSS-pixel view; the caller sets the
  // device-pixel transform) and draws the reticle `points` (a thin line, or
  // a small ring at its end when shorter than RING_UNDER px): solid when the
  // swing would meet the target (`reach`), with a ring at the first contact
  // (`contact`, pixels, or null), else dimmed and dashed; then a centre dot,
  // and the logs (`felt`, `seen`) and the report (`report`) as the header says. With a
  // held attack's `charge` (0..1, else null or missing), the path looks as
  // `chargeLook` says and the charge meter rings the centre dot. With
  // `head` ({ x, y } the blunt weapon's head's middle where the path ends,
  // pixels, and r its radius there; or null or missing), a line path ends
  // in a filled disc there of that radius (HEAD_MIN..HEAD_MAX px), dimmed
  // with the path when out of reach; a ring path (a thrust) stays a ring.
  // With `view` "over" (overhead) the centre dot and the contact ring are
  // not drawn, and the charge meter rings `cursor` ({ x, y } CSS px, or
  // null: the centre). `label` (a string, or null): drawn at the top centre.
  // A point of the path, `contact` and `head` may carry `see` (0..1: how
  // much of it the eyes see there, 1 when missing): the path is then drawn a
  // segment at a time, each at the lesser `see` of its ends (not at all at
  // 0), and the ring, the contact ring and the head disc at their own.
  // The testing bars' places (CSS px) for `wind` ({ player, clone }, Wind
  // records; either may be missing) on a `size` ({ width, height }) canvas:
  // [{ x, y, w, h, fill, mark, name }], the player's first and lowest;
  // `fill` its wind and `mark` its capacity, each against a whole body's
  // 1000 (0..1); `name` the label drawn over it.
  const BAR_W = 160, BAR_H = 8, BAR_GAP = 14, BAR_WHOLE = 1000;
  const BAR_NAMES = ["you", "clone"];
  function windBars(wind, size) {
    const out = [], share = (v) => Math.min(1, Math.max(0, (Number(v) || 0) / BAR_WHOLE));
    const h = Number(size && size.height) || 0;
    [wind && wind.player, wind && wind.clone].forEach((w, i) => {
      if (!w) return;
      out.push({ x: MARGIN, y: h - MARGIN - BAR_H - i * (BAR_H + BAR_GAP), w: BAR_W, h: BAR_H, fill: share(w.wind), mark: share(w.capacity), name: BAR_NAMES[i] });
    });
    return out;
  }
  function windDraw(ctx, bars) {
    ctx.font = `${FONT_PX - 2}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "bottom";
    for (const b of bars) {
      ctx.fillStyle = BACKING;
      ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      ctx.fillStyle = PATH;
      ctx.fillRect(b.x, b.y, b.w * b.fill, b.h);
      ctx.fillStyle = CONTACT;
      ctx.fillRect(b.x + b.w * b.mark - 1, b.y - 3, 2, b.h + 6);
      ctx.fillStyle = TEXT;
      ctx.fillText(b.name || "", b.x, b.y - 3);
    }
  }

  // (Ranged aiming, 2026-12-08) The crosshair at (x, y) for `cross` ({ red
  // (it is on a body), tick (0..1: a hit's mark fading), gap (px more
  // between the arms: the kick) }): four short arms round the centre dot,
  // outlined, red over a body; a hit draws a small X outside them.
  const CROSS_GAP = 4, CROSS_LEN = 8, TICK_IN = 9, TICK_OUT = 15;
  const CROSS_RED = "rgba(255, 70, 50, 0.95)", TICK = "rgba(255, 255, 255, ";
  function crosshair(ctx, x, y, { red = false, tick = 0, gap = 0 }) {
    const g = CROSS_GAP + Math.max(0, Math.min(20, gap)), arms = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const line = (w, style) => {
      ctx.lineWidth = w;
      ctx.strokeStyle = style;
      ctx.beginPath();
      for (const [dx, dy] of arms) { ctx.moveTo(x + dx * g, y + dy * g); ctx.lineTo(x + dx * (g + CROSS_LEN), y + dy * (g + CROSS_LEN)); }
      ctx.stroke();
    };
    line(3.5, OUTLINE);
    line(1.5, red ? CROSS_RED : PATH);
    if (tick > 0) {
      ctx.beginPath();
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.moveTo(x + dx * TICK_IN, y + dy * TICK_IN); ctx.lineTo(x + dx * TICK_OUT, y + dy * TICK_OUT); }
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(0, 0, 0, ${0.75 * tick})`;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = TICK + tick + ")";
      ctx.stroke();
    }
  }

  // Blood, slice 1: a woozy player's view closing in from the edges
  // (Stage.vignette's { dark, clear }): black at the edges by `dark`, the
  // middle `clear` of the half-diagonal untouched.
  function vignette(ctx, width, height, v) {
    if (!v || !(v.dark > 0) || typeof ctx.createRadialGradient !== "function") return;
    const cx = width / 2, cy = height / 2, r = Math.hypot(cx, cy);
    const g = ctx.createRadialGradient(cx, cy, r * Math.max(0, Math.min(1, v.clear)) * 0.6, cx, cy, r);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${Math.min(1, v.dark)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // (blood, slice 2) With `wrap` (0..1 while the player wraps, else null)
  // the wrap's meter rings the same place the charge meter would.
  function draw(ctx, { width, height, points, felt = null, seen: seenLog = null, report = null, reach, contact, charge = null, wrap = null, head = null, swap = null, close = false, view = null, cursor = null, label = null, screen = null, wind = null, vignette: closing = null, cross = null, inset = 0 }) {
    const look = chargeLook(charge), over = view === "over";
    const seen = !points || points.every((p) => seeOf(p) >= 1);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (screen && screen.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${screen.dim})`;
      ctx.fillRect(0, 0, width, height);
    }
    vignette(ctx, width, height, closing);
    if (!seen && points.length) {
      unseenPath(ctx, points, close, reach, look, head);
    } else if (close && points && points.length) {
      ctx.globalAlpha = TOO_CLOSE.alpha;
      ctx.beginPath();
      const end = points[points.length - 1];
      if (points.length > 1 && length(points) >= RING_UNDER) {
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      } else ctx.arc(end.x, end.y, TOO_CLOSE.ring, 0, 2 * Math.PI);
      stroke(ctx, TOO_CLOSE.width);
      ctx.font = `${TOO_CLOSE.px}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = PATH;
      ctx.fillText(TOO_CLOSE.text, end.x + TOO_CLOSE.ring + 4, end.y);
      ctx.globalAlpha = 1;
    } else if (points && points.length) {
      ctx.globalAlpha = reach ? 1 : OUT_OF_REACH.alpha;
      ctx.setLineDash(reach ? [] : OUT_OF_REACH.dash);
      ctx.beginPath();
      const line = points.length > 1 && length(points) >= RING_UNDER;
      if (line) {
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      } else {
        const end = points[points.length - 1];
        ctx.arc(end.x, end.y, RING_RADIUS, 0, 2 * Math.PI);
      }
      if (look) stroke(ctx, look.width, look.color);
      else stroke(ctx, PATH_WIDTH);
      ctx.setLineDash([]);
      if (line && head && head.r > 0 && seeOf(head) > 0) {
        if (seeOf(head) < 1) ctx.globalAlpha = (reach ? 1 : OUT_OF_REACH.alpha) * seeOf(head);
        headDisc(ctx, head, look);
      }
      ctx.globalAlpha = 1;
    }
    if (reach && contact && !close && !over && seeOf(contact) > 0) {
      const fade = seeOf(contact) < 1;
      if (fade) ctx.globalAlpha = seeOf(contact);
      ctx.beginPath();
      ctx.arc(contact.x, contact.y, CONTACT_RADIUS, 0, 2 * Math.PI);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = CONTACT;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (fade) ctx.globalAlpha = 1;
    }
    const wrapping = wrapLook(wrap);
    for (const m of [look, wrapping]) {
      if (!m || !(m.glow > 0)) continue;
      const at = over && cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y) ? cursor : { x: width / 2, y: height / 2 };
      meter(ctx, at.x, at.y, m);
    }
    if (!over) {
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, DOT_RADIUS, 0, 2 * Math.PI);
      ctx.fillStyle = OUTLINE;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, DOT_RADIUS - 0.75, 0, 2 * Math.PI);
      ctx.fillStyle = PATH;
      ctx.fill();
    }
    if (cross && !over) crosshair(ctx, width / 2, height / 2, cross);
    if (swap) hintAt(ctx, width, height, swap, inset);
    if (label) {
      ctx.font = `${LABEL_PX}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "top";
      const w = ctx.measureText(label).width;
      ctx.fillStyle = BACKING;
      ctx.fillRect(width / 2 - w / 2 - PAD, LABEL_TOP - PAD, w + 2 * PAD, LABEL_PX + 2 * PAD);
      ctx.fillStyle = TEXT;
      ctx.fillText(label, width / 2 - w / 2, LABEL_TOP);
    }
    // (bodies, slice 4: the clone's log at the top left, yours at the
    // bottom left, above the testing bars when they show)
    if (seenLog && seenLog.length) logDraw(ctx, seenLog, MARGIN, false);
    const bars = wind ? windBars(wind, { width, height }) : [];
    if (felt && felt.length) logDraw(ctx, felt, height - MARGIN - inset - (bars.length ? bars.length * (BAR_H + BAR_GAP) + 12 : 0), true);
    if (wind) windDraw(ctx, bars);
    if (screen) screenText(ctx, width, height, screen);
    if (report) reportDraw(ctx, width, height, report, !!screen);
  }

  // A log's lines ({ text, alpha }) on a dark backing at the left, from `y`
  // down (or, `up`, ending at `y`), each at its own alpha.
  function logDraw(ctx, lines, y, up) {
    ctx.font = `${FONT_PX}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "top";
    const h = lines.length * LINE_PX + 2 * PAD - (LINE_PX - FONT_PX);
    const top = up ? y - h : y;
    const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width));
    const a = Math.max(...lines.map((l) => l.alpha));
    ctx.globalAlpha = a;
    ctx.fillStyle = BACKING;
    ctx.fillRect(MARGIN, top, w + 2 * PAD, h);
    ctx.fillStyle = TEXT;
    lines.forEach((l, i) => {
      ctx.globalAlpha = Math.max(0, Math.min(1, l.alpha));
      ctx.fillText(l.text, MARGIN + PAD, top + PAD + i * LINE_PX);
    });
    ctx.globalAlpha = 1;
  }

  // `text` broken into lines no wider than `max` px by `measure` (text →
  // px), at spaces; a word wider than `max` stands alone.
  function wrapText(text, max, measure) {
    const out = [];
    let line = "";
    for (const word of String(text).split(/\s+/).filter((w) => w)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > max) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  // The after-fight report (Readout.report's { columns: [{ title, lines,
  // killed }] }, and its `alpha`): two columns on a dark backing, yours on
  // the left, each harm a line, what killed last; under the death screen
  // when it shows, else in the upper middle.
  const REPORT_W = 920, REPORT_PX = 13, REPORT_LINE = 17, REPORT_MOST = 22;
  function reportDraw(ctx, width, height, report, under) {
    const cols = report.columns || [];
    if (!cols.length) return;
    const w = Math.min(REPORT_W, width - 2 * MARGIN), colW = (w - 3 * PAD * 2) / 2;
    const x0 = (width - w) / 2;
    ctx.font = `${REPORT_PX}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "top";
    const measure = (t) => ctx.measureText(t).width;
    const laid = cols.map((c) => {
      let rows = [];
      for (const l of c.lines) rows.push(...wrapText(l, colW, measure).map((t, i) => (i ? `  ${t}` : t)));
      if (rows.length > REPORT_MOST) rows = rows.slice(0, REPORT_MOST - 1).concat("  and more.");
      return { title: c.title, rows, killed: wrapText(c.killed, colW, measure) };
    });
    const tall = Math.max(...laid.map((c) => c.rows.length + c.killed.length + 2));
    const h = tall * REPORT_LINE + 3 * PAD + REPORT_LINE;
    const y0 = under ? Math.min(height - h - MARGIN, height * 0.62) : Math.max(MARGIN + 30, height * 0.18);
    ctx.globalAlpha = Math.max(0, Math.min(1, report.alpha ?? 1));
    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.fillRect(x0, y0, w, h);
    laid.forEach((c, k) => {
      const x = x0 + 2 * PAD + k * (colW + 2 * PAD);
      let y = y0 + PAD;
      ctx.font = `bold ${REPORT_PX + 1}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillStyle = TEXT;
      ctx.fillText(c.title, x, y);
      y += REPORT_LINE * 1.5;
      ctx.font = `${REPORT_PX}px ui-monospace, Menlo, Consolas, monospace`;
      for (const r of c.rows) { ctx.fillText(r, x, y); y += REPORT_LINE; }
      ctx.fillStyle = ERROR;
      for (const r of c.killed) { ctx.fillText(r, x, y); y += REPORT_LINE; }
    });
    ctx.font = `${REPORT_PX - 2}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = "rgba(242, 239, 230, 0.6)";
    ctx.fillText("Esc, TAB or an attack closes this", x0 + 2 * PAD, y0 + h - PAD - REPORT_LINE + 4);
    ctx.globalAlpha = 1;
  }

  // The death or unconscious screen's words, centred: the title at 42 % of
  // the height, the cause under it at a third of its size, the hint at a
  // quarter; white with a dark outline.
  function screenText(ctx, width, height, { title, sub, hint, run }) {
    const big = Math.min(width / 8, 96);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const put = (text, nominal, y, weight) => {
      if (!text) return;
      ctx.font = `${weight}${nominal}px ui-monospace, Menlo, Consolas, monospace`;
      const measured = ctx.measureText(text).width;
      const px = measured > 0 ? nominal * Math.min(1, (width - 32) / measured) : nominal;
      ctx.font = `${weight}${px}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.lineWidth = Math.max(2, px / 8);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      ctx.strokeText(text, width / 2, y);
      ctx.fillStyle = "#fff";
      ctx.fillText(text, width / 2, y);
    };
    const y = height * 0.42;
    put(title, big, y, "bold ");
    put(sub, big / 3, y + big * 0.8, "");
    put(hint, big / 4, y + big * 0.8 + big / 3 + big * 0.2, "");
    // (the ladder, slice 6) the run, a line each, over the title (the
    // after-fight report takes the space under it)
    if (Array.isArray(run)) run.forEach((line, i) => put(line, big / 5, y - big * 0.75 - (run.length - 1 - i) * (big / 5) * 1.4, ""));
    ctx.textAlign = "start";
    ctx.textBaseline = "top";
  }

  // `text` while `now` is within LABEL_MS of `since` (ms), else null.
  function notice(text, since, now) {
    if (since === null || since === undefined) return null;
    return now - since < LABEL_MS ? text : null;
  }

  const seeOf = (p) => (p && Number.isFinite(p.see) ? Math.max(0, Math.min(1, p.see)) : 1);

  // The blunt head's disc at `head` (its radius held to HEAD_MIN..HEAD_MAX),
  // in the path's colour (`look`'s, while charging) with a thin outline.
  function headDisc(ctx, head, look) {
    ctx.beginPath();
    ctx.arc(head.x, head.y, Math.min(HEAD_MAX, Math.max(HEAD_MIN, head.r)), 0, 2 * Math.PI);
    ctx.fillStyle = look ? look.color : PATH;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The path (and its head, or its "too close") where the eyes see only
  // some of it: as `draw` would, a segment at a time at the lesser `see` of
  // its ends; a ring, the head disc and the words at their own point's.
  function unseenPath(ctx, points, close, reach, look, head) {
    const base = close ? TOO_CLOSE.alpha : reach ? 1 : OUT_OF_REACH.alpha;
    const strokeIt = () => (close ? stroke(ctx, TOO_CLOSE.width) : look ? stroke(ctx, look.width, look.color) : stroke(ctx, PATH_WIDTH));
    const end = points[points.length - 1], line = points.length > 1 && length(points) >= RING_UNDER;
    ctx.setLineDash(reach || close ? [] : OUT_OF_REACH.dash);
    if (line) {
      for (let i = 1; i < points.length; i++) {
        const a = Math.min(seeOf(points[i - 1]), seeOf(points[i]));
        if (!(a > 0)) continue;
        ctx.globalAlpha = base * a;
        ctx.beginPath();
        ctx.moveTo(points[i - 1].x, points[i - 1].y);
        ctx.lineTo(points[i].x, points[i].y);
        strokeIt();
      }
    } else if (seeOf(end) > 0) {
      ctx.globalAlpha = base * seeOf(end);
      ctx.beginPath();
      ctx.arc(end.x, end.y, close ? TOO_CLOSE.ring : RING_RADIUS, 0, 2 * Math.PI);
      strokeIt();
    }
    ctx.setLineDash([]);
    if (close && seeOf(end) > 0) {
      ctx.globalAlpha = base * seeOf(end);
      ctx.font = `${TOO_CLOSE.px}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = PATH;
      ctx.fillText(TOO_CLOSE.text, end.x + TOO_CLOSE.ring + 4, end.y);
    } else if (!close && line && head && head.r > 0 && seeOf(head) > 0) {
      ctx.globalAlpha = base * seeOf(head);
      headDisc(ctx, head, look);
    }
    ctx.globalAlpha = 1;
  }

  // The swap hint at the bottom centre: a ring filling as E is held (none
  // with `ring` false), then the words; a refused swap's words above it.
  function hintAt(ctx, width, height, { text, progress = 0, ring: hasRing = true, error = null }, inset = 0) {
    ctx.font = `${HINT_PX}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "middle";
    const y = height - Math.max(HINT_BOTTOM, inset + 22);
    if (error) {
      const w = ctx.measureText(error).width;
      ctx.fillStyle = BACKING;
      ctx.fillRect(width / 2 - w / 2 - PAD, y - 34 - HINT_PX / 2 - PAD, w + 2 * PAD, HINT_PX + 2 * PAD);
      ctx.fillStyle = ERROR;
      ctx.fillText(error, width / 2 - w / 2, y - 34);
    }
    if (!text) return;
    const w = ctx.measureText(text).width, ring = hasRing ? 2 * HINT_RING + PAD : 0, left = width / 2 - (w + ring) / 2;
    ctx.fillStyle = BACKING;
    ctx.fillRect(left - PAD, y - HINT_PX / 2 - PAD, w + ring + 2 * PAD, HINT_PX + 2 * PAD);
    if (!hasRing) {
      ctx.fillStyle = TEXT;
      ctx.fillText(text, left, y);
      ctx.textBaseline = "top";
      return;
    }
    const cx = left + HINT_RING, p = Math.max(0, Math.min(1, progress));
    ctx.beginPath();
    ctx.arc(cx, y, HINT_RING - 1, 0, 2 * Math.PI);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (p > 0) {
      ctx.beginPath();
      ctx.arc(cx, y, HINT_RING - 1, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * p);
      ctx.strokeStyle = CONTACT;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = TEXT;
    ctx.fillText(text, left + ring, y);
    ctx.textBaseline = "top";
  }

  // The swap line `draw` takes as `swap` (or null: nothing to show), from
  // what the rack offers (`offer`: Rack.offer's { text, take }, or null),
  // how far E has been held toward it (`progress`, 0..1), a refused swap's,
  // put-down's or grip's words (`error`, or null) and, with nothing in
  // reach while E is held and a hand holds something (3D-1 call 6), `put`
  // ({ near: within the rack's reach }): E with a hand's button puts that
  // hand's item down, on its rack place or at the feet. A take that can be
  // sent fills a ring as E is held; nothing else has one.
  function swapBox({ offer = null, progress = 0, error = null, put = null }) {
    const text = offer ? offer.text : put ? `E + click: put that hand's item ${put.near ? "back on the rack" : "down at your feet"}` : null;
    if (!text && !error) return null;
    const ring = !!offer && !!offer.take;
    return { text, progress: ring ? progress : 0, ring, error };
  }

  return { project, reticle, discRadius, chargeLook, wrapLook, wrapText, viewLabel, notice, slot, windBars, swapBox, draw };
})();
