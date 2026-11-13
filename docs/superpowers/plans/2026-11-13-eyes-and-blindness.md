# Eyes and Blindness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Both bodies get visible, destroyable eyes that can also swell shut; a player's lost or shut eye turns the blind side of the view into a colourless murk in which noise shows things as fading voxel outlines.

**Architecture:** Server: two new tissues (left eye, right eye) inlaid in the face with the skull opened behind them, two new capability bits derived by views, and a `shut` table of deadlines written inside the strike transaction and sent as an `eyes` frame. Client: a pure `sight.js` (who sees what, the blind-side plane), a murk term in the existing shaders driven by two uniforms, and a pure `noise.js` (a list of noise events and their rings) whose rings light voxel edges inside the murk. No framebuffer, no post-pass.

**Tech Stack:** Rust (`game/src`, package `duel`, fold3), plain JS + WebGL2 (`game/client`, no libraries, no build), `cargo test --workspace`, `node --test game/client/test/`.

**Spec:** `docs/superpowers/specs/2026-11-13-eyes-and-blindness-design.md`

**Code facts:** `.superpowers/sdd/2026-11-13-eyes-and-blindness/interface-digest.md` (file:line for everything named below; implementers read the sections their task names).

## Global Constraints

- Branch `eyes` from `overhead-camera` (045f808 plus the design and plan commits). Never commit to `main`.
- One server writer and one client writer at a time. Server tasks S1 → S2 → S3 in order; client tasks C1 → C2 → C3 in order; C1 may run beside S2/S3 once S1 is committed; C2 starts after S3.
- No floats stored; views cannot read tuning or the clock and cannot be recursive; one transaction per strike.
- Plain JS, no libraries, no build step; a new client file is added to `FILES` in `game/src/page.rs` before `main.js`.
- With both eyes seeing, every view renders through the same shader arithmetic as before (murk amount 0 adds nothing) and no noise is recorded or drawn.
- The HUD (a separate 2D canvas) is never murked. Nothing is ever flat black.
- `game/client/test/fixtures/sword-paths.json`, `sword-contact.json` stay unmodified; the server pin `a_sword_strike_is_unchanged` passes untouched (its cases hit the torso, arms, neck and a leg, not the head). `node game/client/tools/swing-keys.mjs check` passes.
- Head-touching strike tests may change because the head now has eyes and an opened orbit; each changed expectation is listed in the task report with before and after and why.
- Never ports 8090, 8095, 8096 or the repository's `data/`; checks use port 8097 and a scratch data folder.
- Commit by explicit path; trailer `Co-Authored-By: <the implementing model> <noreply@anthropic.com>`.

## Wire and names (shared by every task)

- Tissues appended after `Armor`: `EyeLeft` (wire byte 10), `EyeRight` (11). Left and right are the body's own (the body's left is +x in the rig's frame; confirm against the digest, section B).
- Capability bits: `EYE_LEFT = 6`, `EYE_RIGHT = 7` (has that eye). `CAPS = 8`; the field stays `u8`; "fully capable" is 255.
- Constant `EYE_KEEP_PM: u32 = 500` beside `BRAIN_ALIVE_PM`: an eye is had while its intact voxels are at least half its spawn count.
- Table `shut: Table<(BodyId, u8), u64>`: eye 0 = left, 1 = right → deadline in server milliseconds (`now_ms`).
- Frame `eyes`: `eyes\n` then one line per body that has a row, `<body> <left_ms> <right_ms>` (milliseconds remaining at send, 0 = open). Sent on connect after `caps`, and whenever `shut` changes.
- Client message `eye left` / `eye right`: cycles the SENDER'S OWN body's eye: seeing → shut (deadline = now + `sight.shut_3_ms`) → gone (that eye's voxels removed, deadline cleared) → seeing (its spawn voxels put back intact with mark 0, deadline cleared).
- Tuning knobs (`knob(key, seed, min, max)`), count 60 → 69:
  - `sight.shut_1_ms` 3000, 500, 30000; `sight.shut_2_ms` 5500, 500, 30000; `sight.shut_3_ms` 8000, 500, 30000 (read by the strike)
  - `sight.clear_ms` 1000, 0, 5000 (the fade back in at the end of a shut)
  - `sight.murk_keep` 120, 0, 600 (per mille of the shading that survives in the murk)
  - `sight.blend_deg` 6000, 0, 30000 (soft edge of the blind side, thousandths of a degree)
  - `sight.ring_speed` 12000, 1000, 60000 (mm/s)
  - `sight.outline_ms` 1000, 100, 5000
  - `sight.outline` 700, 0, 1000 (per mille brightness of an outline)

## Review Focus

1. An eye that is both lost and has a pending shut deadline reads as lost, and the condition text says "lost", never "shut". (S3, C2)
2. A severed head: the body left behind has neither eye (its eye voxels moved to the piece), so both bits are false rather than vacuously true; the loose head has no sight state and no `eyes` line. (S2)
3. Reconnecting mid-shut shows the correct remaining time; a deadline already past reads as open; no server timer is needed for it to reopen on a client that stayed connected. (S3, C2)
4. The murk through a view change, a window resize and a reset: no stale uniforms, no half-murked frame after R, first person's boundary on the screen's centre line. (C2)
5. An unconscious or dead player sees nothing with both eyes present; a player with both eyes seeing pays nothing (no noise recorded, murk uniforms zero). (C2, C3)

---

### Task S1: Eyes on the body (server)

**Files:**
- Modify: `game/src/schema.rs` (`Tissue`), `game/src/voxels.rs` (`TISSUES`, `tissue_name`, `tissue_at`/the head's assignment), `game/src/sculpt.rs` if the eye cells are defined there, `game/src/arms.rs` (`MATERIALS`, `FORMAT_VERSION` 29 → 30), `game/src/bodies.rs:593` and `game/src/strike.rs:~7296` (the `baseline.range(..)` upper bound `Tissue::Armor` → the last tissue), `game/src/anatomy.rs:673` (test char), tests
- Digest sections: A, B

**Interfaces:**
- Produces: `Tissue::EyeLeft`, `Tissue::EyeRight`; `pub fn eye_of(t: Tissue) -> Option<u8>` in `schema.rs` (0 left, 1 right); `pub fn eye_cells(eye: u8) -> &'static [(i8, i8, i8)]` in `voxels.rs`: the head-part cells of that eye (used by S3 to restore an eye).
- Each eye: surface cells of the head's face at eye height replacing the Skin there, one voxel deep, mirror images of each other across x = 0. Start with 2 wide × 2 tall at x = ±1..2 (4 voxels per eye). The Bone voxel(s) directly behind each eye cell along −z, up to the Brain, become Fat (the orbit). Nothing else in the head changes.
- Material for both eyes: copy Fat's row in `MATERIALS`.
- In the strike, an eye is not `skin_like` and not `hard`; it takes the generic soft path (cut, pierced, or crushed by a blunt blow at its impact threshold).

- [ ] **Step 1:** Confirm the face cells with `cargo test -p duel print_body -- --ignored --nocapture` (the digest's cells came from a Python copy). Write failing tests: `each_body_has_two_eyes_on_the_face` (each eye tissue has 4 voxels in the head part, all with an open +z face, mirrored in x, between the same y rows); `the_skull_is_open_behind_each_eye` (walking −z from each eye cell meets only Fat until Brain; a cell one column outside the eye still meets Bone); `eyes_are_the_only_change_to_the_head` (voxel count of the head by tissue: Skin −8, EyeLeft +4, EyeRight +4, Bone −n, Fat +n, with n reported; every other part's counts as before); `removing_a_body_removes_its_eye_baselines`.
- [ ] **Step 2:** Run them — FAIL.
- [ ] **Step 3:** Implement. Update `surface_is_skin_everywhere` to "surface is skin except the eyes" and keep `mirror_symmetry` true up to EyeLeft ↔ EyeRight.
- [ ] **Step 4:** `cargo test --workspace`. For every head-touching strike test whose expectation moves, decide whether the new result is the eyes/orbit doing what the design says; update it and list it in the report. `a_sword_strike_is_unchanged` must pass untouched.
- [ ] **Step 5:** Add ignored-by-default scan `eye_strike_table` printing, on the real clone standing still, rolls 850/1000/1150: light and heavy dagger stab and spear thrust at the centre of an eye (eye voxels removed, deepest tissue reached, brain voxels removed, alive/conscious), a light sword slash across both eyes, a glove jab and a mace click on an eye (crushed or not). Put the table in the report.
- [ ] **Step 6:** Commit `feat(server): eyes in the face, and an open orbit behind each`.

---

### Task S2: Having an eye is a capability (server)

**Files:**
- Modify: `game/src/schema.rs` (`declare_caps`, constants, `SCHEMA_VERSION` 10 → 11), `game/src/caps.rs` (bits, `CAPS`, `alive_caps`/`conditions_of`, tests' `ALL_CAPS`), `game/src/wire.rs` tests and `game/tests/server.rs` (`FULLY_CAPABLE` 63 → 255)
- Digest section: C

**Interfaces:**
- Consumes: S1's tissues.
- Produces: `pub const EYE_LEFT: u8 = 6; pub const EYE_RIGHT: u8 = 7;` in `caps.rs`; `EYE_KEEP_PM`; the `caps` view sets bit 6/7 when the body's intact voxels of that eye tissue (in its head part, on the body itself, not on loose pieces) are ≥ 500 ‰ of its spawn baseline. Crushed eye voxels do not count as intact. The eye bits do not depend on being alive or conscious (the client combines those).

- [ ] **Step 1:** Failing tests in `caps.rs`: `a_fresh_body_has_both_eyes`; `an_eye_is_lost_past_half` (2 of 4 removed: had; 3 of 4: lost; 2 removed + 1 crushed: lost) for each eye independently; `a_severed_head_leaves_the_body_without_eyes` (cut the neck through with the existing helper; the body's bits 6 and 7 are false; the piece has no caps row).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement the `eye_ok` views after the pattern of `bone_ok`, feeding `caps`. Fix `ALL_CAPS` so `(1 << CAPS) - 1` does not overflow at 8.
- [ ] **Step 4:** `cargo test --workspace` — pass.
- [ ] **Step 5:** Commit `feat(server): having each eye is a capability`.

---

### Task S3: Swollen shut, the `eyes` frame, the test message, tuning (server)

**Files:**
- Modify: `game/src/schema.rs` (the `shut` table), `game/src/strike.rs` (`Outcome`, the blunt branch), `game/src/tuning.rs` (nine knobs; count 69), `game/src/wire.rs` (`ClientMsg::Eye`, the `eyes` frame), `game/src/session.rs` (subscribe, send on connect after `caps`, forward; handle `eye`), `game/src/bodies.rs` (`remove_body`/reset clears `shut`), `game/src/arms.rs` (`FORMAT_VERSION` 30 → 31), `game/tests/server.rs` (`initial()` order, knob count), README knob count if stated
- Digest sections: D, E

**Interfaces:**
- Consumes: S1 `eye_of`, `eye_cells`; S2 bits.
- Produces: everything under "Wire and names" above, plus in `strike.rs`: `Outcome.shut: Vec<(BodyId, u8, u8)>` (body, eye, level 1..3), filled for a BLUNT contact (including soft zones) when the blow's momentum gives bruise level ≥ 1 at (a) a Skin voxel of the head that is a 6-neighbour of an intact voxel of that eye, whether or not the stored mark rises, or (b) an intact voxel of that eye itself that the blow does not crush (level as that momentum would give skin). The highest level per (body, eye) in the strike is kept. After the effects are applied, for each entry whose eye is still had (≥ half intact after this strike): `shut[(body, eye)] = max(existing, now_ms + sight.shut_<level>_ms)`. An eye lost in the same strike gets no deadline, and any deadline it had is removed.

- [ ] **Step 1:** Failing tests: in `strike.rs` — `a_punch_beside_the_eye_shuts_it` (glove jab at the skin next to the left eye: `shut` row for (CLONE, 0) = now + the level's ms; right eye untouched); `a_second_blow_restarts_the_time` (same blow 1 s later at the same level: no mark change, deadline moves later; a weaker later blow does not shorten it); `a_weak_blow_on_the_eye_itself_shuts_it`; `a_blade_does_not_shut_an_eye`; `a_crushed_eye_is_lost_not_shut` (mace heavy full charge: bit false, no row). In `wire.rs` — the `eyes` frame text for two bodies; `eye left` parses. In `game/tests/server.rs` — `eyes` follows `caps` on connect; `eye left` three times cycles shut → gone → seeing (caps bit 6: true, false, true; the eye's 4 voxels back intact); R clears a deadline; a deadline in the past is sent as 0; knob count 69 with the nine seeds.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `cargo test --workspace` — pass; no test name disappears.
- [ ] **Step 5:** Commit `feat(server): an eye swells shut for a while; the eyes frame and its test message`.

---

### Task C1: Eyes drawn, and not as wounds (client)

**Files:**
- Modify: `game/client/voxels.js` (`COLORS` for tissues 10 and 11, the sore-red seed rule ~line 304, `overCrushed` if it reads tissues), tests `game/client/test/voxels.test.mjs`
- Digest sections: A (client tables), F (voxels.js)

**Interfaces:**
- Consumes: tissue bytes 10, 11 from S1.
- Produces: `Voxels.EYE_LEFT = 10`, `Voxels.EYE_RIGHT = 11`, `Voxels.isEye(tissue)`; intact eyes drawn near-black with a slight warm tint (e.g. `[0.09, 0.07, 0.06]`); a crushed eye drawn as crushed tissue is today; an intact exposed eye is not a sore-red seed; a removed eye exposes what is behind it and reddens the skin round it as any wound does.

- [ ] **Step 1:** Failing tests: `an intact eye on the surface does not redden the skin round it` (build a small set: skin plane with one eye voxel; no skin instance carries the sore tint); `a removed eye does` (remove it: neighbours tint); `eyes have their own colour` (not the skin fallback).
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** `node --test game/client/test/` — pass.
- [ ] **Step 5:** Run on port 8097 (needs S1 committed): screenshots `e1-face-close.jpg` (first person, facing the clone at 1 m), `e1-third.jpg`, `e1-overhead.jpg` (default zoom) into `.superpowers/sdd/2026-11-13-eyes-and-blindness/`. If 2 × 2 reads as goggles, say so in the report (the controller rules on 1 × 2).
- [ ] **Step 6:** Commit `feat(client): eyes are drawn, and a healthy eye is not a wound`.

---

### Task C2: Sight and the murk (client)

**Files:**
- Create: `game/client/sight.js` (`window.Sight`), `game/client/test/sight.test.mjs`
- Modify: `game/src/page.rs` (`FILES` 22 → 23), `game/client/net.js` (parse `eyes`), `game/client/input.js` (`BracketLeft`/`BracketRight` one-shots, `takeEye`), `game/client/hud.js` (`conditions`), `game/client/render.js` (murk in the voxel, arena and drop programs), `game/client/main.js`
- Digest sections: C (caps frame on the client), F, H, I

**Interfaces:**
- Consumes: caps bits 6, 7; the `eyes` frame; knobs `sight.*` (main.js stores `sight.<name>` as `sight[name] = value / 1000`, like `cam.*`; defaults in `Sight.DEFAULTS` with the seeds' natural values: ms as milliseconds — note `/1000` turns the ms seeds into seconds; keep seconds everywhere on the client).
- Produces (pure, in `sight.js`):
  - `Sight.create()` → `{ shut: Map<body, { until: [leftMs, rightMs] }> }`; `Sight.onEyes(state, lines, nowMs)` stores `until = nowMs + remaining` per eye (0 → 0).
  - `Sight.blind(state, body, caps, eye, nowMs, knobs)` → 0..1: 1 when the body lacks that eye's bit, or is not CONSCIOUS or not ALIVE, or `until > nowMs` — except over the last `clear_ms` of a shut, where it falls linearly 1 → 0; else 0.
  - `Sight.status(state, body, caps, eye, nowMs)` → `"lost" | "shut" | "fine"` (lost wins over shut).
  - `Sight.plane(headMatrix)` → `[nx, ny, nz, d]`: the vertical plane through the head's pivot along the head's facing, with the normal pointing to the body's LEFT (so signed distance > 0 is the left side); the head bone's matrix columns give left, up, front and pivot (digest H).
  - `Sight.amount(side, blindLeft, blindRight, blend)` (the same arithmetic the shader does, for tests): with `s` = signed distance to the plane divided by distance from the head in the horizontal plane (the sine of the bearing off the facing), `w = smoothstep(−sin(blend), sin(blend), s)`; result `mix(blindRight, blindLeft, w)`.
  - `Hud.conditions(..., eyes)` gains an optional last argument `{ left, right }` of statuses and adds, before the grasp lines: `"blind"` when neither eye is fine and at least one is lost... exactly: both lost → `"blind"`; otherwise per eye `"left eye lost"` / `"left eye shut"` / (same for right); both not fine but not both lost → the two lines.
- Rendering: the vertex shaders of the voxel, arena and drop programs pass world position; uniforms `uBlindPlane` (vec4), `uBlind` (vec2: left, right amounts), `uBlindHead` (vec3), `uBlindBlend` (float, sine of the blend angle), `uMurk` (vec4: rgb murk colour `[0.10, 0.105, 0.115]`, a = `murk_keep`). Fragment: `a = amount(...)`; `lum = dot(color, vec3(0.299, 0.587, 0.114))`; `color = mix(color, uMurk.rgb * (1.0 + uMurk.a * (lum * 4.0 − 1.0)), a)` — a little of the shading survives, nothing goes to black. With `uBlind == vec2(0)` the mix is the identity. The overhead tint, the preview glow and (in `main.js`/`hud.js`) the drawn path are multiplied by `1 − a` at the hovered part's centre / along the path's points.
- `main.js`: `Frame.blind = { plane, head, left, right }` computed for the PLAYER each frame from its head bone (in first person from the camera's eye and yaw: the plane through the eye along the view direction, so the boundary is the screen's centre line); the sky/clear colour is mixed toward the murk colour by `max(left, right)` when both are > 0 (by `min(left, right)`), so an all-blind frame has no bright sky. `[` and `]` send `eye left` / `eye right` (not while the panel is open, not with Ctrl/Meta/Alt). The clone's condition list gets its eye statuses.

- [ ] **Step 1:** Failing tests in `sight.test.mjs`: `a missing eye is blind; a present, open eye is not`; `an unconscious or dead body is blind in both`; `a shut eye is blind until its time, clearing over the last clear_ms` (values at −2 s, −0.5 s, 0, +0.1 s of the deadline); `lost wins over shut`; `the plane's left is the body's left` (head facing −z at the origin: the point `[-1, 1.6, -2]`... state the expected sign from the rig's convention and test both sides, and a head turned 90°); `the blind side is the lost eye's side, with a soft edge` (`amount` at bearings −30°, 0°, +30° with blend 6°: 1 / about 0.5 / 0 for a lost left eye — sign per the convention); `both lost is 1 everywhere`. In `hud.test.mjs`: the condition lines for each combination. In `input.test.mjs`: `[` and `]` are one-shot eye requests, not with the panel open. In a new `render-murk.test.mjs` (or within `sight.test.mjs`): the GLSL `amount` source and `Sight.amount` are generated from one shared string or the test evaluates both on a grid — say which.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement.
- [ ] **Step 4:** `node --test game/client/test/`, `swing-keys.mjs check`, `cargo test --workspace` — pass; fixtures unmodified.
- [ ] **Step 5:** Run on 8097: with `[`: screenshots `e2-first-left-gone.jpg`, `e2-third-left-gone.jpg`, `e2-overhead-left-gone.jpg`, `e2-both-gone.jpg`, `e2-shut-clearing.jpg`, and `e2-fine.jpg` in each view compared by eye with a screenshot from before the change at the same pose (and, if the browser tools allow reading pixels, an exact comparison of a canvas readback). Report frame times fine vs. blind.
- [ ] **Step 6:** Commit `feat(client): a lost or shut eye turns its side of the view to murk`.

---

### Task C3: Noise and outlines; docs (client)

**Files:**
- Create: `game/client/noise.js` (`window.Noise`), `game/client/test/noise.test.mjs`
- Modify: `game/src/page.rs` (`FILES` 23 → 24), `game/client/render.js`, `game/client/main.js`, `game/client/pieces.js` (surface the first floor touch), `README.md`, `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (section 19)
- Digest sections: F, G

**Interfaces:**
- Consumes: C2's murk amount in the shaders; knobs `sight.ring_speed`, `sight.outline_ms`, `sight.outline`.
- Produces (pure, in `noise.js`):
  - `Noise.KINDS = { step: 2, swing: 2.5, blow: 8, drop: 5, fall: 5, swap: 2 }` (reach in metres); a blow's reach is `8 × (1 + 0.5·charge) × (blunt ? 1.25 : 1)`.
  - `Noise.create()`; `Noise.push(list, { kind, pos: [x, y, z], reach, t })` (t in seconds; keeps at most `Noise.MAX = 8`, dropping the oldest; `Noise.live(list, t, knobs)` drops those whose ring has reached its `reach` and whose fade has ended).
  - `Noise.lit(noise, point, t, knobs)` → 0..1: with `d` the horizontal distance from the noise to the point, `0` if `d > reach`; the ring arrives at `ta = noise.t + d / ring_speed`; before it 0; after it `1 − (t − ta) / outline_ms` clamped, times `1 − d / reach × 0.5`.
  - `Noise.uniforms(list, t)` → `Float32Array(8 × 4)` of `[x, z, t0, reach]` (unused slots reach 0) for the shader, with times relative to a rolling origin so float precision holds.
  - `Noise.footfalls(prevStance, stance, feetWorld)` → the feet that planted this frame (stance false → true), for both bodies.
- The game's one place noises are made: a function `noiseAt(kind, pos, extra)` in `main.js`, called from: the player's and the clone's footfalls; a swing's start (at the hand); a landed blow (when the `struck` reply arrives, at the strike's first contact sample kept from `sendStrike`); a piece's or dropped item's first floor touch (`Pieces.step` now returns or records the pieces that touched this step); the clone's `down` rising edge; a rack swap. It records nothing while the player sees with both eyes.
- Rendering: in the three programs, inside the murk (`a > 0`), add `a × sight.outline × edge × max over the 8 noises of lit(...)` of a pale colour `[0.80, 0.86, 0.90]`, where `edge` is 1 near a voxel face's border (within about 12 % of the face, from the cube's face coordinates) and 0 inside it, so shapes show as voxel-edge outlines; for the arena, `edge` is the floor grid's lines and the walls' top and corner edges. The shader `lit` and `Noise.lit` share their arithmetic as in C2.

- [ ] **Step 1:** Failing tests in `noise.test.mjs`: `a ring reaches a point after distance / speed and fades over outline_ms`; `nothing is lit beyond the reach`; `a louder blow reaches further` (charge and blunt factors); `at most eight noises are kept, the oldest dropped`; `finished noises are dropped`; `a foot that plants makes a footfall; a foot already down does not; standing still makes none`; `uniforms pack x, z, t0, reach and zero the unused slots`; `no noise is recorded while both eyes see` (through the small pure gate `Noise.wanted(blindLeft, blindRight)`).
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement.
- [ ] **Step 4:** `node --test game/client/test/`, `swing-keys.mjs check`, `cargo test --workspace` — pass.
- [ ] **Step 5:** Run on 8097 with both eyes gone: screenshots `e3-walking.jpg` (rings from the feet), `e3-blow.jpg` (within 0.3 s of landing a mace blow on the clone), `e3-still.jpg` (2 s after standing still: murk only), `e3-one-eye-overhead.jpg`. Report frame time blind with 8 live noises vs. fine.
- [ ] **Step 6:** Docs: README (eyes, the two test keys, what blindness looks like, the nine `sight.*` knobs, FORMAT/SCHEMA versions and test counts from the suites) and section 19 of the arena design pointing at the eyes design: what was built per design section, measured figures (eye voxel counts, the S1 strike table in brief, shut times), what is recorded for the stage where the clone fights (the owner's words on blind and half-blind clones), and what is left for the owner's eye (murk darkness, outline look, timings). Commit `feat(client): noise shows the murk's shapes as fading outlines; docs`.
