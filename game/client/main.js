// The game: messages from the server, tuning values, the camera, the
// player's sword and swings, and the frame loop. Starts on load and assigns
// nothing.
//
// Yaw is Move's throughout (forward is [−sin yaw, 0, −cos yaw]); Input's yaw
// goes unchanged to Move and the camera. The player's body follows it: at
// once in first person, with a lag in third (the head and torso lead).
(() => {
  const { Move, Mat, Rig, Motion, Attack, Voxels, Net, Input, Render } = window;
  const PLAYER = 1, CLONE = 2, SWORD = 100; // SWORD: the player's sword, a client-made voxel body
  const WEAPON = "broadsword";
  const NO_HIDE = new Set();
  const DEG = Math.PI / 180;
  const LIMIT = 11.6; // the hull's centre may come this close to a wall
  const CAMERA_LIMIT = 11.8, CAMERA_FLOOR = 0.2;
  const EYE_ABOVE_HEAD = 0.08;
  const TURN_MAX = 2 * Math.PI, TURN_EASE = 6; // body turn: up to 360°/s, slowing as it closes in
  const AIR_RAMP = 6, BOOST_RAMP = 8; // per second, the pose's air and boost factors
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
  // Pose states, reused every frame (see Motion.angles).
  const playerPose = {
    pos: null, yaw: input.yaw, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0,
    look: { yaw: 0, pitch: 0 }, travel: [0, 1],
  };
  const clonePose = {
    pos: [0, 0, 4], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0,
    look: { yaw: 0, pitch: 0 }, travel: [0, 1],
  };
  let demoAngles = null, demoT = 0; // the clone's range-of-motion demo (hold J)

  // Weapons and attacks, as the `arms` message gives them. FALLBACK: a copy
  // of the server's seed rows (game/src/arms.rs) until a server that sends
  // `arms` answers; the message replaces it.
  let arms = {
    weapons: { broadsword: { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 } },
    attacks: {
      "broadsword/light": { base_momentum: 90, windup_ms: 180, active_ms: 160, recover_ms: 260 },
      "broadsword/heavy": { base_momentum: 150, windup_ms: 420, active_ms: 200, recover_ms: 480 },
    },
  };
  let swing = null; // the player's swing (Attack.start), null when none runs
  // Whether the player's right hand can grasp, so swing: true until the
  // server's `caps` say otherwise (their handler, a later task, calls
  // setRightGrasp).
  let rightGrasp = true;
  const setRightGrasp = (can) => { rightGrasp = !!can; };
  void setRightGrasp;
  let swordDirty = true; // the sword's voxels wait for the weapon row and the voxel size
  const swordBones = new Float32Array(16), swordRest = new Float32Array(3);
  let playerAngles = null;

  // The rig and its skinning description wait for both `scale` and
  // `anatomy` (the knees snap to voxel layers).
  let rig = null, skin = null, rest = null, head = -1, firstPersonHide = new Set();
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
    rest = Rig.rest(rig);
    demoAngles = Rig.zero(rig);
    playerAngles = Rig.zero(rig);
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
      swordDirty = true;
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
    arms(msg) {
      arms = { weapons: msg.weapons, attacks: msg.attacks };
      swordDirty = true;
    },
    error(msg) {
      console.error("server:", msg.message);
      Panel.error(panel, msg.message);
    },
  };
  net = Net.connect(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`, handlers);

  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // to [−π, π]
  const toward = (x, target, step) => x + clamp(target - x, -step, step);

  // Fills the player's pose state for this frame.
  function posePlayer(pos, dt, t) {
    const s = playerPose;
    if (!input.third) {
      s.yaw = input.yaw;
      s.look.yaw = 0;
      s.look.pitch = 0;
    } else {
      const d = wrap(input.yaw - s.yaw);
      s.yaw = wrap(s.yaw + Math.sign(d) * Math.min(Math.abs(d), dt * Math.min(TURN_MAX, TURN_EASE * Math.abs(d))));
      s.look.yaw = wrap(input.yaw - s.yaw);
      s.look.pitch = input.pitch;
    }
    const v = player.v, speed = Math.hypot(v[0], v[2]);
    s.pos = pos;
    s.speed = speed;
    s.stride = stride;
    s.t = t;
    s.vy = v[1];
    s.air = toward(s.air, player.ground ? 0 : 1, AIR_RAMP * dt);
    s.boost = toward(s.boost, player.boost ? 1 : 0, BOOST_RAMP * dt);
    if (speed > 0.1) {
      // velocity in the body frame: +x the body's left, +z its front
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      s.travel[0] = (-cy * v[0] + sy * v[2]) / speed;
      s.travel[1] = (-sy * v[0] - cy * v[2]) / speed;
    }
    return s;
  }

  // The sword's voxel body, from the weapon row: drawn on its own (no
  // anatomy origins, no skinning), every voxel on bone 0.
  function buildSword() {
    const weapon = arms.weapons[WEAPON];
    if (!weapon || voxelMm === null) return;
    swordDirty = false;
    const set = Voxels.create();
    for (const v of Attack.sword(weapon, voxelMm)) Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
    try {
      Render.setBody(renderer, SWORD, Voxels.exposed(set, null, null));
    } catch (e) {
      logOnce("sword", e);
    }
  }

  // A click's swing: none while one runs or the right hand cannot grasp;
  // which one comes from the movement keys and state, aimed with the
  // camera's pitch.
  function startSwing(kind, now) {
    if (swing || !rightGrasp) return;
    const def = arms.attacks[`${WEAPON}/${kind}`];
    if (!def) return;
    const axis = (pos, neg) => (input.held.has(pos) ? 1 : 0) - (input.held.has(neg) ? 1 : 0);
    const variant = Attack.variant({
      fwd: axis("KeyW", "KeyS"), side: axis("KeyD", "KeyA"), ground: player.ground,
      boost: player.boost ? 0 : player.t - player.boostAt - Move.C.BOOST_MS,
    });
    swing = Attack.start(def, kind, variant, now, { pitch: input.pitch });
  }

  // Aims the clone's look at `target` (world) from its head at `from`.
  function lookAt(s, from, target) {
    const dx = target[0] - from[0], dy = target[1] - from[1], dz = target[2] - from[2];
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const ahead = -sy * dx - cy * dz, left = -cy * dx + sy * dz;
    s.look.yaw = Math.atan2(left, ahead);
    s.look.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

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

  let last = performance.now(), stride = 0, lastPos = null, cloneHead = null;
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

    if (Input.takeReset(input)) {
      if (net) net.send("reset");
      swing = null;
    }
    if (swing && Attack.phase(swing, now).stage === "done") swing = null;
    const attack = Input.takeAttack(input);
    if (attack) startSwing(attack, now);
    if (swordDirty) buildSword();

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
    // The player's standing eye height; third person follows the head once
    // the rig is known.
    let eye = [pos[0], pos[1] + Move.eye(), pos[2]];
    if (rig) {
      const dt = Math.min(0.1, frameMs / 1000), t = now / 1000;
      // motion, then the sword arm's pose on top (the carried pose when no
      // swing runs), then the limits
      const angles = Motion.angles(rig, posePlayer(pos, dt, t), playerAngles);
      const bones = Rig.matrices(rig, playerPose, Rig.clamp(rig, Attack.apply(rig, angles, swing, now)));
      // Third person looks at the head; first person keeps the steady
      // standing eye, with only a small footfall bob.
      if (!input.third) eye[1] += Motion.eyeBob(playerPose);
      else if (head >= 0) eye = [bones[16 * head + 12], bones[16 * head + 13] + EYE_ABOVE_HEAD, bones[16 * head + 14]];
      if (sets.has(PLAYER)) {
        bodies.push({ id: PLAYER, bones, rest, hide: input.third ? NO_HIDE : firstPersonHide });
        // the sword in the right hand, in both views
        const weapon = arms.weapons[WEAPON];
        if (weapon) {
          Attack.swordMatrix(rig, bones, weapon, (voxelMm || 25) / 1000, swordBones);
          bodies.push({ id: SWORD, bones: swordBones, rest: swordRest, hide: NO_HIDE });
        }
      }
      if (sets.has(CLONE)) {
        let cloneBones;
        if (!input.panel && input.held.has("KeyJ")) {
          demoT += dt;
          cloneBones = Rig.matrices(rig, clonePose, Motion.demo(rig, demoT, demoAngles));
        } else {
          demoT = 0;
          clonePose.t = t;
          // its head (as last drawn) turns toward the player's eyes
          if (cloneHead) lookAt(clonePose, cloneHead, eye);
          cloneBones = Rig.pose(rig, clonePose);
        }
        if (head >= 0) {
          cloneHead = cloneHead || [0, 0, 0];
          for (let k = 0; k < 3; k++) cloneHead[k] = cloneBones[16 * head + 12 + k];
        }
        bodies.push({ id: CLONE, bones: cloneBones, rest, hide: new Set() });
      }
    }

    const aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
    const proj = Mat.perspective(cam.fov_deg * DEG, aspect, 0.05, 100);
    Render.draw(renderer, { view: view(eye), proj, bodies });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
