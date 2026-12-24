// Deathmatch, slice 3: a page of the one shared match (`/?dm`;
// docs/superpowers/specs/2026-12-09-deathmatch-design.md, sections 3 and 7;
// the server's `game/src/dm.rs`).
//
// The title's Deathmatch button goes through the body and kit screens and a
// name line, keeps the choice in localStorage (`duel.dm`) and opens `/?dm`.
// That page joins before the game starts (`/dm/join`: its browser's id,
// kept in localStorage as `duel.dm.who`, so a page that comes back gets its
// body and name back), is given its body id, and starts the game with that
// id as the player's (main.js's `duelMain`), its socket `/ws?dm=<who>`.
//
// Every other body is a puppet, drawn from the poses the server sends about
// 60 times a second (binary kind 7, only the poses new since the last:
// Dm.decode), a little behind real time (as little as the route's own
// unevenness lets, from `dm.interp_min_ms` up to `dm.interp_ms`), between
// the two poses either side (Dm.track, Dm.push, Dm.at). The page reports
// its own body's pose 30 times a second (`dm-at <pose>`, Dm.atLine); a move the server finds impossible comes back as `dm-back`.
//
//   Dm.wanted(location) → whether this page plays the match
//   Dm.who(storage, random) → this browser's id (made once, kept)
//   Dm.load(storage) / Dm.save(storage, choice): { body, form, kit, name }
//   Dm.randomName(random) → a short name for one left empty
//   Dm.joinUrl(choice, who), Dm.joined(text) → { id, pos (m), yaw } or null
//   Dm.wsUrl(location, who)
//   Dm.decode(view) → { type: "poses", bodies: [{ body, t, pose }] }
//   Dm.track() / Dm.push(track, t, pose, arrived) / Dm.at(track, now, interpMs, floorMs)
//   Dm.angles(pose, order, out): a pose's joint angles into a Rig angle set
//   Dm.atLine(words) → the `dm-at` line for Cut.poseWords' words
//   Dm.mine(line, id) → a line worded for body 1 (the modules' way) said
//     for body `id`
//   Dm.boot(location, start): joins, then start({ id, who, pos, yaw, name })
//   Dm.boardTable(board, sinceMs) → the scoreboard as { key, text, head,
//     rows } for the flat card (main.js boardCard)
//   Dm.boardLines(board, sinceMs) → the scoreboard's lines (slice 5: held
//     I, or the match's end): its title and clock, then a row a browser
window.Dm = (() => {
  const KEY = "duel.dm", WHO = "duel.dm.who";
  const VALID = /^[a-z0-9]{1,32}$/;
  const POSES = 7, DOFS = 35;
  const WORDS = ["Ash", "Bram", "Cole", "Dace", "Edda", "Fenn", "Gale", "Hask", "Ivo", "Jory", "Kell", "Lark", "Mott", "Nell", "Orr", "Pike", "Quill", "Rook", "Sable", "Tarn", "Ulf", "Vale", "Wren", "Yarr"];
  const KEEP = 20; // poses kept a body
  const EXTRA_MS = 80; // the longest a late pose is carried on past the newest

  // Scale GPU work only after sustained missed frames. Recover slowly
  // to avoid repeatedly resizing render targets near a threshold: each
  // resize costs a frame of 0.1-0.2 s, so a recovery that did not last
  // RELAPSE frames makes the next one wait four times as long (2026-12-23:
  // on a Mac at full size it went up and down again every 3 s).
  const RECOVER = 180, RELAPSE = 900, RECOVER_MOST = 180 * 64;
  function frameBudget(state, ms) {
    if (ms <= 0 || !Number.isFinite(ms)) return state.level;
    state.slow = ms > 24 ? state.slow + (ms > 100 ? 4 : 1) : Math.max(0, state.slow - 1);
    state.fast = ms < 19 ? state.fast + 1 : 0;
    state.since = (state.since ?? Infinity) + 1; // (frames since the last recovery)
    if (state.slow >= 8 && state.level < 2) {
      if (state.since < RELAPSE) state.wait = Math.min(RECOVER_MOST, (state.wait || RECOVER) * 4);
      state.level++;
      state.slow = 0;
    } else if (state.fast >= (state.wait || RECOVER) && state.level > 0) {
      state.level--;
      state.fast = 0;
      state.since = 0;
    }
    return state.level;
  }

  const wanted = (loc) => new URLSearchParams(loc.search).has("dm");
  // (shellshock) whether this page plays the guns-only match (`/?dm&guns`)
  const guns = (loc) => new URLSearchParams(loc.search).has("guns");
  const GUNS_KIT = 5; // (the trooper, until one is kept)
  let title = "DEATHMATCH";

  function who(storage, random) {
    const fresh = () => Array.from(random(8), (b) => b.toString(16).padStart(2, "0")).join("");
    try {
      const kept = storage.getItem(WHO);
      if (typeof kept === "string" && VALID.test(kept)) return kept;
      const made = fresh();
      storage.setItem(WHO, made);
      return made;
    } catch {
      return fresh();
    }
  }
  function load(storage) {
    try {
      const c = JSON.parse(storage.getItem(KEY) || "null");
      return c && typeof c === "object" ? c : null;
    } catch {
      return null;
    }
  }
  function save(storage, c) {
    try { storage.setItem(KEY, JSON.stringify(c)); } catch { /* (no storage: this load only) */ }
  }
  const randomName = (random = Math.random) => `${WORDS[Math.floor(random() * WORDS.length) % WORDS.length]} ${10 + Math.floor(random() * 90)}`;
  const joinUrl = (c, w, g = false) => `/dm/join?who=${w}&name=${encodeURIComponent(c.name || "")}&body=${encodeURIComponent(c.body || "slight")}&form=${c.form | 0}&kit=${g ? (c.gunsKit ?? GUNS_KIT) | 0 : c.kit | 0}${g ? `&mode=guns&armour=${encodeURIComponent(c.armour || "")}` : ""}`;
  function joined(text) {
    const lines = String(text).split("\n");
    if (lines[0] !== "joined") return null;
    const n = (lines[1] || "").trim().split(/\s+/).map(Number);
    if (n.length !== 5 || !n.every(Number.isFinite)) return null;
    return { id: n[0], pos: [n[1] / 1000, n[2] / 1000, n[3] / 1000], yaw: n[4] / 1000 };
  }
  const wsUrl = (loc, w) => `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}/ws?dm=${w}${hostKey(loc) ? `&key=${hostKey(loc)}${hostPart(loc)}` : ""}${guns(loc) ? "&mode=guns" : ""}`;

  // kind 7: count u8, then per body: body u8, t u32, x y z i32 (mm), yaw
  // lift pitch roll and DOFS angles i16 (mrad, mm, mrad, mrad, cdeg)
  function decode(view) {
    if (view.byteLength < 2 || view.getUint8(0) !== POSES) return null;
    const count = view.getUint8(1), each = 1 + 4 + 12 + 2 * (4 + DOFS);
    if (view.byteLength < 2 + count * each) return null;
    const bodies = [];
    for (let i = 0; i < count; i++) {
      let o = 2 + i * each;
      const body = view.getUint8(o), t = view.getUint32(o + 1, true);
      o += 5;
      const pos = [0, 1, 2].map((k) => view.getInt32(o + 4 * k, true) / 1000);
      o += 12;
      const s = (k) => view.getInt16(o + 2 * k, true);
      const cdeg = new Int16Array(DOFS);
      for (let k = 0; k < DOFS; k++) cdeg[k] = s(4 + k);
      bodies.push({ body, t, pose: { pos, yaw: s(0) / 1000, lift: s(1) / 1000, pitch: s(2) / 1000, roll: s(3) / 1000, cdeg } });
    }
    return { type: "poses", bodies };
  }

  // A body's poses, the clock's offset, and how far behind it must be drawn
  // to stay smooth (`need`: the worst wait lately past a pose for the next,
  // ms; `lag`: the delay drawn now, eased toward it).
  const track = () => ({ samples: [], offset: null, arrivedAt: null, need: [], lag: null, drawnAt: null });
  const NEED_KEEP = 90; // (about 3 s of poses)
  // A pose reported at server time `t` (ms) come at local time `arrived`:
  // kept once, in order; the clock's offset is the earliest any came,
  // let creep up 1 ms a second (so two clocks that drift apart, or a route
  // that got slower for good, are followed rather than starved).
  function push(tr, t, pose, arrived) {
    const last = tr.samples[tr.samples.length - 1];
    if (last && t <= last.t) return;
    tr.samples.push({ t, pose });
    if (tr.samples.length > KEEP) tr.samples.shift();
    const off = arrived - t;
    const crept = tr.offset === null ? off : tr.offset + Math.max(0, arrived - tr.arrivedAt) / 1000;
    tr.offset = Math.min(crept, off);
    tr.arrivedAt = arrived;
    // (how long past the last pose's time this one came: the delay a
    // smooth drawing needs, on this route at this rate)
    if (last) {
      tr.need.push(arrived - tr.offset - last.t);
      if (tr.need.length > NEED_KEEP) tr.need.shift();
    }
  }
  // The delay to draw `tr` at: the second worst of its recent needs and 4
  // ms to spare, within `floorMs` and `interpMs`; eased toward it (at most
  // a tenth faster or slower than real time), so nothing jumps.
  function lagOf(tr, now, interpMs, floorMs) {
    const lo = Math.min(floorMs, interpMs);
    let want = interpMs;
    if (tr.need.length >= 10) {
      // Second maximum including ties, without sorting per puppet per frame.
      let first = -Infinity, second = -Infinity;
      for (const n of tr.need) {
        if (n >= first) { second = first; first = n; }
        else if (n > second) second = n;
      }
      want = Math.max(lo, Math.min(interpMs, second + 4));
    }
    const dt = tr.drawnAt === null ? Infinity : Math.max(0, now - tr.drawnAt);
    tr.drawnAt = now;
    if (tr.lag === null || !Number.isFinite(dt) || dt > 500) tr.lag = want;
    else tr.lag += Math.max(-dt / 10, Math.min(dt / 10, want - tr.lag));
    return tr.lag;
  }
  const mix = (a, b, u) => a + (b - a) * u;
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  // The pose to draw at local time `now`: `interpMs` behind the latest
  // the server can have sent (with `floorMs`, less when the poses come
  // steadily enough: lagOf), between the two either side (the newest when
  // none is newer), or null before any.
  function at(tr, now, interpMs, floorMs) {
    const s = tr.samples;
    if (!s.length) return null;
    const lag = floorMs === undefined ? interpMs : lagOf(tr, now, interpMs, floorMs);
    const want = now - tr.offset - lag;
    if (want <= s[0].t) return s[0].pose;
    if (want >= s[s.length - 1].t) {
      // (past the newest: a late pose. Carried on along its last step, its
      // place and facing only, for at most EXTRA_MS, so a gap is a glide
      // rather than a stop and a jump; then held)
      const b = s[s.length - 1], a = s[s.length - 2];
      if (!a || b.t - a.t <= 0 || b.t - a.t > 150) return b.pose;
      const u = Math.min(want - b.t, EXTRA_MS) / (b.t - a.t);
      return { ...b.pose, pos: [0, 1, 2].map((k) => b.pose.pos[k] + (b.pose.pos[k] - a.pose.pos[k]) * u), yaw: b.pose.yaw + wrap(b.pose.yaw - a.pose.yaw) * u };
    }
    let i = s.length - 1;
    while (s[i - 1].t > want) i--;
    const a = s[i - 1], b = s[i], u = Math.max(0, Math.min(1, (want - a.t) / (b.t - a.t)));
    const cdeg = new Int16Array(DOFS);
    for (let k = 0; k < DOFS; k++) cdeg[k] = Math.round(mix(a.pose.cdeg[k], b.pose.cdeg[k], u));
    return {
      pos: [0, 1, 2].map((k) => mix(a.pose.pos[k], b.pose.pos[k], u)),
      yaw: a.pose.yaw + wrap(b.pose.yaw - a.pose.yaw) * u, lift: mix(a.pose.lift, b.pose.lift, u),
      pitch: a.pose.pitch + wrap(b.pose.pitch - a.pose.pitch) * u, roll: a.pose.roll + wrap(b.pose.roll - a.pose.roll) * u, cdeg,
    };
  }
  // A pose's angles into Rig angle set `out` (degrees), in `order`
  // (Cut.JOINT_ORDER: [key, count]).
  function angles(pose, order, out) {
    let k = 0;
    for (const [key, count] of order) {
      const v = out[key];
      for (let d = 0; d < count; d++, k++) if (v && d < v.length) v[d] = pose.cdeg[k] / 100;
    }
    out.lift = pose.lift;
    return out;
  }
  const atLine = (words) => `dm-at ${words.join(" ")}`;
  // The lines whose second word is the body that acts (the modules word
  // them for body 1, the player's body in the duel).
  const BODY_FIRST = new Set([
    "chill", "reload", "windup", "nock", "letdown", "fetch", "stance", "fall", "fallcheck", "swap", "put", "stow", "draw", "pass", "guard", "grip", "stone",
    "wrap", "wrap-done", "wrap-stop", "pull", "pull-done", "pull-stop", "pull-from", "strip", "strip-done", "strip-stop", "wear", "wear-done", "wear-stop",
    "belt", "unbelt", "hang", "unhang", "hone", "mend", "gear", "pack", "unpack", "wet", "heat", "light", "use", "plate", "pick", "rolls",
    "clotting", "pain", "surge", "grit", "retch", "suffocate", "undead", "kind", "figures", "grow", "obsidian", "suit", "don", "loose", "fire", "throw",
  ]);
  function mine(line, id) {
    if (typeof line !== "string" || id === 1) return line;
    const w = line.split(" ");
    if (!BODY_FIRST.has(w[0])) return line;
    // (`grip <n>`: the player's grip, in the duel's old words)
    if (w[0] === "grip" && w.length === 2) return `grip ${id} ${w[1]}`;
    if (w[1] !== "1") return line;
    w[1] = String(id);
    return w.join(" ");
  }

  // (slice 4) The bots' host: the body line `line` names (its second word
  // for the lines the modules word for a body, and a blow's, a pose's and
  // the feet's), or null when it names none.
  const BLOWS = new Set(["strike", "live", "fstrike", "flive", "poise", "dm-at"]);
  function bodyOf(line) {
    if (typeof line !== "string") return null;
    const w = line.split(" ");
    if (!BODY_FIRST.has(w[0]) && !BLOWS.has(w[0])) return null;
    const b = Number(w[1]);
    return Number.isInteger(b) ? b : null;
  }
  // Whether the host says `line`: one that names no body, or names a bot
  // it plays (`bots`), the one driven now when one is (`driving`).
  function hostLine(line, bots, driving) {
    const b = bodyOf(line);
    if (b === null) return true;
    return bots.has(b) && (driving === null || driving === b);
  }
  // (slice 4) The bots' host's key (`/?dm&host=<key>`), or null: a page.
  const hostKey = (loc) => { const k = new URLSearchParams(loc.search).get("host"); return k && /^[0-9a-f]{1,64}$/.test(k) ? k : null; };
  // (bots over both cores) Which of the bots' helpers it is (`&part=<n>`), as the socket's words.
  const hostPart = (loc) => { const p = new URLSearchParams(loc.search).get("part"); return p && /^[0-9]$/.test(p) ? `&part=${p}` : ""; };
  // Where the host's ghost stands: a corner of the field, off the island.
  const GHOST_AT = [30.5, 0, 30.5];

  // (Shellshock's arena loads sooner, 2026-12-23) The guns-only match's
  // place asked for before the join is answered (`path`, CLASH_PLANS): the
  // place's worker fetches its text, hands it here (Net keeps it for the
  // `place` frame) and draws the chunks meanwhile. What the worker
  // says is kept (`said`) until the page takes it over (loadPlace in
  // main.js), if the server's place is this one. null where it can't be.
  const AHEAD_ID = 0; // (the worker's job; the page's own count from 1)
  let ahead = null;
  function lookAhead(path) {
    if (!path || typeof Worker !== "function" || !window.CLASH_WORKERS) return;
    try {
      let got, lost;
      const text = new Promise((ok, no) => { got = ok; lost = no; });
      const a = { id: AHEAD_ID, path, text: null, said: [], worker: new Worker(window.CLASH_WORKERS.place) };
      a.heard = (m) => { if (m.t === "text") got(m.text); else if (m.t === "error") lost(new Error(m.message)); }; // (still told once the page has taken the worker over)
      a.worker.onmessage = (e) => { a.heard(e.data); if (e.data.t !== "text") a.said.push(e.data); };
      a.worker.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); a.dead = true; a.heard({ t: "error", message: "the worker failed" }); a.said.push({ t: "error", id: AHEAD_ID, message: "the worker failed" }); };
      a.worker.postMessage({ t: "build", id: AHEAD_ID, path, lod: new URLSearchParams(window.location?.search || "").get("lod") !== "0", sharedQuads: true, focus: null });
      a.text = window.Net?.prefetchPlan?.(path, text);
      if (!a.text) { a.worker.terminate(); return; }
      Promise.resolve(a.text).catch(() => {}); // (the `place` frame asks again)
      ahead = a;
    } catch { ahead = null; }
  }
  // The place begun ahead, once: the page's to use or stop.
  const takeAhead = () => { const a = ahead; ahead = null; return a; };

  // Joins (retrying while the match is full), then starts the game.
  // (slice 4: the bots' host joins no seat: it starts at once)
  function boot(loc, start) {
    if (guns(loc)) title = "SHELLSHOCK"; // (shellshock: the board says which match)
    const key = hostKey(loc);
    if (key) { setTimeout(() => start({ id: 7, who: "bots", pos: GHOST_AT.slice(), yaw: 0, name: "bots", host: key }), 0); return; }
    const storage = window.localStorage;
    const w = who(storage, (n) => crypto.getRandomValues(new Uint8Array(n)));
    const c = load(storage) || { body: "slight", form: 0, kit: 4, name: "" };
    if (!c.name) { c.name = randomName(); save(storage, c); }
    let note = null;
    const say = (text) => {
      if (!note) {
        note = document.createElement("div");
        note.style.cssText = "position:fixed;left:0;right:0;top:40%;text-align:center;color:#eee;font:16px Georgia,serif;";
        document.body.appendChild(note);
      }
      note.textContent = text;
    };
    // A bot may have freed a seat in the join request itself. Poll quickly
    // for that case, backing off if the bot still has a fight to finish.
    let delay = 100;
    const retry = (text) => {
      const waiting = text.startsWith("dm wait:");
      say(`${text.trim() || "the match did not answer"} (trying again)`);
      setTimeout(tryJoin, waiting ? delay : 3000);
      delay = waiting ? Math.min(1000, delay * 2) : 100;
    };
    if (guns(loc)) lookAhead(window.CLASH_PLANS?.guns);
    const tryJoin = () => {
      fetch(joinUrl(c, w, guns(loc))).then(async (r) => {
        const text = await r.text(), j = r.ok ? joined(text) : null;
        if (!j) return retry(text);
        // Overlap the map transfer with renderer startup and the handshake.
        window.Net?.prefetchPlan?.(r.headers?.get("X-Clash-Plan"));
        if (ahead) ahead.worker.postMessage({ t: "focus", id: ahead.id, at: [j.pos[0], j.pos[2]], y: j.pos[1] });
        if (note) note.remove();
        // (once: a game that fails to start is not started again)
        setTimeout(() => start({ ...j, who: w, name: c.name }), 0);
      }).catch(() => retry(""));
    };
    tryJoin();
  }

  // (slice 5) The scoreboard as lines of text: `board` the last `dm-board`
  // (Net's dmBoard), `sinceMs` how long ago it came (the clock runs on):
  // names, kills, deaths, and at the end the longest life and the most
  // grown. Nothing about wounds.
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function boardLines(board, sinceMs = 0) {
    if (!board) return [];
    const left = board.leftMs - sinceMs;
    const out = [board.over ? `THE MATCH IS OVER — a new one in ${clock(left)}` : `${title} — ${clock(left)} left${board.goal > 0 ? `, first to ${board.goal} kills` : ""}`, ""];
    const pad = (t, n) => (t.length >= n ? t.slice(0, n) : t + " ".repeat(n - t.length));
    out.push(`${pad("", 18)}${pad("kills", 7)}${pad("deaths", 8)}${board.over ? `${pad("longest life", 14)}grew` : ""}`);
    for (const r of board.rows) {
      const name = r.seated ? r.name : `${r.name} (left)`;
      const extra = board.over ? `${pad(clock(r.longestMs), 14)}${(r.grownPpm / 10000).toFixed(1)}%` : "";
      out.push(`${pad(name, 18)}${pad(String(r.kills), 7)}${pad(String(r.deaths), 8)}${extra}`);
    }
    return out;
  }
  // The same board as a table for the flat bar-type card (2026-12-17):
  // { key, text, head: [column names], rows: [{ name, left, cells }] },
  // the title as the key ("match over" / the match's name) and the clock
  // beside it; the longest life and growth only at the match's end.
  function boardTable(board, sinceMs = 0) {
    if (!board) return null;
    const left = clock(board.leftMs - sinceMs);
    const head = board.over ? ["kills", "deaths", "longest life", "grew"] : ["kills", "deaths"];
    const rows = board.rows.map((r) => ({
      name: r.name, left: !r.seated,
      cells: [String(r.kills), String(r.deaths)].concat(board.over ? [clock(r.longestMs), `${(r.grownPpm / 10000).toFixed(1)}%`] : []),
    }));
    return board.over
      ? { key: "match over", text: `a new one in ${left}`, head, rows }
      : { key: title, text: `${left} left${board.goal > 0 ? `, first to ${board.goal} kills` : ""}`, head, rows };
  }

  return { frameBudget, wanted, guns, who, load, save, randomName, joinUrl, joined, wsUrl, decode, track, push, at, angles, atLine, mine, boot, takeAhead, boardLines, boardTable, bodyOf, hostLine, hostKey, POSES, KEY };
})();
