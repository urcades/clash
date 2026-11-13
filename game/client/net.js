// The WebSocket protocol. Text frames are `<kind>\n<body>`: `anatomy` (JSON),
// `scale` (millimetres per voxel), `tuning` (`<key> <value>` lines), `arms`
// (JSON: `{"weapons": {id: row}, "attacks": {"weapon/attack": row}}`),
// `struck` (the reply to a strike: `<id> <removed> <crushed> <stopped_pm>
// <momentum> <absorbed> <p> <p piece ids>`, the ids of the pieces it freed;
// the older 6 ints alone mean none), `caps` (one `<body> <part_works bits> <caps
// bits>` line per body), `pieces` (one line per loose body: `<id> <kind> <origin>
// <born_ms> <item or -> <rested 0|1> <7 at> <6 vel> <n> <n frozen ints>`; kind
// 0 body, 1 piece, 2 item; `at` is mm x y z then a quaternion x y z w in
// 1/10000; `vel` mm/s then mrad/s; `frozen` the source's pose ints, any
// count), `wounds` (one line per open wound: `<body> <seq> <part> <3 cell>
// <3 out> <size> <class> <severed 0|1> <at_ms>`; cell part-local, out a
// unit vector × 1000 in the frame of the bone the cell moves with, class 0
// drip, 1 spurt, 2 spray, at_ms the server's clock; decoded as a map
// "body:seq" → wound), `holds` (one `<body> <hand> <weapon>` line per
// weapon held, hand 0 left, 1 right; decoded as a map "body:hand" →
// weapon id), `stance` (one `<body> <x y z mm> <yaw pitch roll mrad>
// <posture>` line per body whose place is stored; a map body → { pos,
// yaw, pitch, roll, posture }), `error`. Binary frames are little-endian: kind u8
// (1 snapshot, 2 changes), body u32, count u32, then `count` voxels of 6
// bytes: part u8, x i8, y i8, z i8, tissue u8, state u8 (255 removed); or
// kind 3, `paint` (see decodePaint). A binary kind this client does not
// know decodes to null and is ignored.
window.Net = (() => {
  const HEADER = 9, VOXEL = 6, REMOVED = 255;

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
      return { type: "arms", weapons: arms.weapons, attacks: arms.attacks };
    }
    if (kind === "error") return { type: "error", message: rest };
    if (kind === "struck") {
      const n = ints(rest);
      if (!n || n.length < 6) return null;
      const p = n.length === 6 ? 0 : n[6];
      if (n.length !== (n.length === 6 ? 6 : 7 + p) || p < 0) return null;
      const [id, removed, crushed, stoppedPm, momentum, absorbed] = n;
      return { type: "struck", id, removed, crushed, stoppedPm, momentum, absorbed, pieces: n.slice(7) };
    }
    if (kind === "caps") {
      const bodies = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (n && n.length === 3) bodies.set(n[0], { parts: n[1], caps: n[2] });
      }
      return { type: "caps", bodies };
    }
    if (kind === "pieces") {
      const pieces = new Map();
      for (const line of rest.split("\n")) {
        const words = line.trim().split(/\s+/);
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
      return { type: "pieces", pieces };
    }
    if (kind === "holds") {
      // one `<body> <hand> <weapon>` line per held weapon (hand 0 left, 1
      // right), decoded as a map "body:hand" → weapon id; bare when none
      const holds = new Map();
      for (const line of rest.split("\n")) {
        const words = line.trim().split(/\s+/);
        if (words.length !== 3) continue;
        const n = ints(`${words[0]} ${words[1]}`);
        if (n && /^[\w-]+$/.test(words[2])) holds.set(`${n[0]}:${n[1]}`, words[2]);
      }
      return { type: "holds", holds };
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
    if (kind === "wounds") {
      const wounds = new Map();
      for (const line of rest.split("\n")) {
        const n = ints(line);
        if (!n || n.length < 13) continue; // later fields, if any, are not known here
        const [body, seq, part, cx, cy, cz, ox, oy, oz, size, cls, severed, atMs] = n;
        wounds.set(`${body}:${seq}`, {
          body, seq, part, cell: [cx, cy, cz], out: [ox, oy, oz], size, cls, severed: severed !== 0, atMs,
        });
      }
      return { type: "wounds", wounds };
    }
    return null;
  }

  // A `paint` frame (binary kind 3): count u32, then per entry a tag u8:
  // 0 a body voxel (body u32, part u8, x i8, y i8, z i8, strength u8), 1 an
  // arena cell (surface u8, u i16, v i16, strength u8). Null if it is cut
  // short or has an unknown tag.
  function decodePaint(view) {
    if (view.byteLength < 5) return null;
    const count = view.getUint32(1, true), entries = [];
    let at = 5;
    for (let i = 0; i < count; i++) {
      if (at >= view.byteLength) return null;
      const tag = view.getUint8(at);
      if (tag === 0 && at + 10 <= view.byteLength) {
        entries.push({
          kind: "body", body: view.getUint32(at + 1, true), part: view.getUint8(at + 5),
          x: view.getInt8(at + 6), y: view.getInt8(at + 7), z: view.getInt8(at + 8), s: view.getUint8(at + 9),
        });
        at += 10;
      } else if (tag === 1 && at + 7 <= view.byteLength) {
        entries.push({ kind: "arena", surface: view.getUint8(at + 1), u: view.getInt16(at + 2, true), v: view.getInt16(at + 4, true), s: view.getUint8(at + 6) });
        at += 7;
      } else return null;
    }
    return { type: "paint", entries };
  }

  function decodeBinary(data) {
    if (data.byteLength < 1) return null;
    const view = new DataView(data);
    const kind = view.getUint8(0);
    if (kind === 3) return decodePaint(view);
    if (data.byteLength < HEADER) return null;
    if (kind !== 1 && kind !== 2) return null;
    const body = view.getUint32(1, true), count = view.getUint32(5, true);
    if (data.byteLength < HEADER + VOXEL * count) return null;
    const voxels = [];
    for (let i = 0; i < count; i++) {
      const at = HEADER + VOXEL * i, state = view.getUint8(at + 5);
      const v = {
        part: view.getUint8(at), x: view.getInt8(at + 1), y: view.getInt8(at + 2), z: view.getInt8(at + 3),
        tissue: view.getUint8(at + 4), state,
      };
      if (kind === 2) v.removed = state === REMOVED;
      voxels.push(v);
    }
    return kind === 1 ? { type: "snapshot", body, voxels } : { type: "changes", body, changes: voxels };
  }

  // One message, or null for a frame this client does not know.
  function decode(data) {
    return typeof data === "string" ? decodeText(data) : decodeBinary(data);
  }

  // Whether an `arms` message can stand in for the current arms: it has
  // its `weapons` and `attacks` objects, and a row for the weapon `weaponId`.
  function usableArms(msg, weaponId) {
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    return isObj(msg) && isObj(msg.weapons) && isObj(msg.attacks) && isObj(msg.weapons[weaponId]);
  }

  // Opens `url`, hands each decoded message to `handlers[type]`, calls
  // `handlers.close()` (if given) when the socket closes, and reconnects a
  // second later. `send` drops text while disconnected, and returns whether
  // it went; `connected()` says whether it would.
  function connect(url, handlers) {
    let socket = null;
    const open = () => {
      socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      socket.onmessage = (event) => {
        const msg = decode(event.data);
        const handler = msg && handlers[msg.type];
        if (handler) handler(msg);
      };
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

  return { decode, usableArms, connect };
})();
