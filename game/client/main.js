// The game: messages from the server, tuning values, the camera and the
// frame loop. Starts on load and assigns nothing.
//
// Yaw is Move's throughout (forward is [−sin yaw, 0, −cos yaw]); Input's yaw
// goes unchanged to Move, Rig and the camera.
(() => {
  const { Move, Mat, Rig, Voxels, Net, Input, Render } = window;
  const PLAYER = 1, CLONE = 2;
  const DEG = Math.PI / 180;
  const LIMIT = 11.6; // the hull's centre may come this close to a wall
  const CAMERA_LIMIT = 11.8, CAMERA_FLOOR = 0.2;
  const EYE_ABOVE_HEAD = 0.08;
  const UP = [0, 1, 0];

  const canvas = document.getElementById("world");
  const renderer = Render.create(canvas);
  const input = Input.create();
  // `cam.*` tuning values, in their natural units (the server sends
  // thousandths); these are the server's defaults until it says otherwise.
  // `sensitivity` is milliradians per pixel, as `Input.mouse` takes it.
  const cam = { fov_deg: 90, third_back: 3, third_up: 0.6, sensitivity: 2.5 };
  Input.attach(input, canvas, () => cam.sensitivity);
  input.yaw = Math.PI; // at z = −4, facing the clone along +z

  const env = { hits: (p) => p[1] < 0 || Math.abs(p[0]) > LIMIT || Math.abs(p[2]) > LIMIT };
  const player = Move.make([0, 0, -4]);
  const clonePose = { pos: [0, 0, 4], yaw: 0, pitch: 0, speed: 0, stride: 0, air: false, boost: false };

  // The rig and its skinning description wait for both `scale` and
  // `anatomy` (the knees snap to voxel layers).
  let rig = null, skin = null, head = -1, firstPersonHide = new Set();
  const sets = new Map(); // body id → voxel set, once its snapshot has come
  // Rest-pose part origins in body space (`Voxels.origins`), known once both
  // `scale` and `anatomy` have come; null if the pivots are off the grid, in
  // which case each part is drawn on its own. Bodies wait for it.
  let voxelMm = null, anatomyParts = null, origins;
  const logged = new Set(); // each distinct problem is reported once
  const logOnce = (what, e) => {
    if (logged.has(e.message)) return;
    logged.add(e.message);
    console.error(`${what}:`, e.message);
  };
  function placeParts() {
    if (voxelMm === null || anatomyParts === null) return;
    rig = Rig.build(anatomyParts, voxelMm);
    skin = Rig.skin(rig, voxelMm);
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    head = index("head");
    firstPersonHide = new Set([head, index("neck")].filter((i) => i >= 0));
    try {
      origins = Voxels.origins(anatomyParts, voxelMm);
    } catch (e) {
      logOnce("anatomy", e);
      origins = null;
    }
    for (const set of sets.values()) set.dirty = true;
  }

  let net = null;
  const panel = Panel.create((text) => net && net.send(text));
  let panelOpen = false;

  const handlers = {
    scale(msg) {
      Render.setVoxelSize(renderer, msg.mm / 1000);
      voxelMm = msg.mm;
      placeParts();
    },
    anatomy(msg) {
      anatomyParts = msg.parts;
      placeParts();
    },
    snapshot(msg) {
      const set = Voxels.create();
      for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
      set.dirty = true; // an empty snapshot still replaces what was drawn
      sets.set(msg.body, set);
    },
    changes(msg) {
      const set = sets.get(msg.body);
      if (!set) return; // its snapshot will carry these
      for (const c of msg.changes) {
        if (c.removed) Voxels.remove(set, c.part, c.x, c.y, c.z);
        else Voxels.put(set, c.part, c.x, c.y, c.z, c.tissue, c.state);
      }
    },
    tuning(msg) {
      for (const [key, value] of msg.values) {
        if (key.startsWith("move.")) Move.applyTuning(key.slice(5), value / 1000);
        else if (key.startsWith("cam.")) cam[key.slice(4)] = value / 1000;
      }
      Panel.update(panel, msg.values);
    },
    error(msg) {
      console.error("server:", msg.message);
      Panel.error(panel, msg.message);
    },
  };
  net = Net.connect(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`, handlers);

  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  // View matrix from the eye point: first person looks from it; third person
  // looks at it from behind and above, kept inside the arena.
  function view(eye) {
    const cp = Math.cos(input.pitch);
    const dir = [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    if (!input.third) return Mat.lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], UP);
    const from = [
      clamp(eye[0] - dir[0] * cam.third_back, -CAMERA_LIMIT, CAMERA_LIMIT),
      Math.max(CAMERA_FLOOR, eye[1] - dir[1] * cam.third_back + cam.third_up),
      clamp(eye[2] - dir[2] * cam.third_back, -CAMERA_LIMIT, CAMERA_LIMIT),
    ];
    return Mat.lookAt(from, eye, UP);
  }

  let last = performance.now(), stride = 0, lastPos = null;
  function frame(now) {
    const frameMs = Math.max(0, now - last);
    last = now;
    const { alpha } = Move.advance(player, frameMs, () => Input.sample(input), env);
    const pos = lerp(player.prev || player.p, player.p, alpha);
    if (lastPos && player.ground) stride += Math.hypot(pos[0] - lastPos[0], pos[2] - lastPos[2]);
    lastPos = pos;

    if (panelOpen !== input.panel) {
      panelOpen = input.panel;
      Panel.setOpen(panel, panelOpen);
    }

    if (origins !== undefined) {
      for (const [id, set] of sets) {
        if (!set.dirty) continue;
        try {
          Render.setBody(renderer, id, Voxels.exposed(set, origins, skin));
        } catch (e) {
          logOnce(`body ${id}`, e);
          set.dirty = false; // retried on its next change
        }
      }
    }

    const bodies = [];
    // Until the anatomy frame arrives there is no rig, so no head to follow:
    // the camera sits at the player's standing eye height.
    let eye = [pos[0], pos[1] + Move.eye(), pos[2]];
    if (rig) {
      const bones = Rig.pose(rig, {
        pos, yaw: input.yaw, pitch: input.pitch, speed: Math.hypot(player.v[0], player.v[2]),
        stride, air: !player.ground, boost: !!player.boost,
      });
      if (head >= 0) eye = [bones[16 * head + 12], bones[16 * head + 13] + EYE_ABOVE_HEAD, bones[16 * head + 14]];
      if (sets.has(PLAYER)) bodies.push({ id: PLAYER, bones, hide: input.third ? new Set() : firstPersonHide });
      if (sets.has(CLONE)) bodies.push({ id: CLONE, bones: Rig.pose(rig, clonePose), hide: new Set() });
    }

    const aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
    const proj = Mat.perspective(cam.fov_deg * DEG, aspect, 0.05, 100);
    Render.draw(renderer, { view: view(eye), proj, bodies });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
