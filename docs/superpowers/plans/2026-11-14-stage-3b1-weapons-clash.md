# Stage 3B-1: weapons clash — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Weapons are solid for strikes: a swing whose path meets the other body's weapon (carried or swinging) is stopped, weakened, or knocks it aside, by one server rule for both bodies.

**Architecture:** The server learns to place each struck body's held weapon from the pose a strike already carries (a port of the browser's `Attack.blade`), finds the first instant the attacker's blade path meets it, and applies a pure clash sum before flesh is resolved. The strike line gains an optional tail saying what the struck body's weapon is doing; a new `clash` frame tells the browser the outcome. The browser's contact test learns about weapons, halts the losing swing, and makes the struck weapon's arm give. No guard, crouch or parry here (3B-2, 3B-3).

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-14-stage-3b-clash-block-parry-design.md` (sections 2, 3, 7, 8 "3B-1", 11).

**Required reading for every task:** `.superpowers/sdd/2026-11-14-stage-3b/builder-check.md` (facts A2, A3 with file:line), `.superpowers/sdd/2026-11-14-stage-3a3-clone-attacks/interface-digest.md` (the swing pipeline; line numbers a few commits old), `docs/HANDOFF.md` (method and standing constraints).

## Global Constraints

- A blow that meets no weapon is resolved exactly as today: `a_sword_strike_is_unchanged`, `a_blow_is_resolved_the_same_whoever_throws_it`, `sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `player-strike-lines.json`, `clone.bin` are untouched and green; `node game/client/tools/swing-keys.mjs check` passes. If a pin fails, stop and report.
- One clash rule for both bodies; no player/clone branch on the server.
- No block bubble: a path is affected only where it geometrically meets a weapon's solid. The handle between the palm and the weapon's `base` is not part of the solid, so fingers on the grip stay ordinary targets.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike. New stored state bumps `FORMAT_VERSION` 36 → 37 (and `SCHEMA_VERSION` 11 → 12 if a table is added) in Task 2 only, with the pin tests updated.
- Client: no libraries, no build step; new files go in `game/src/page.rs` `FILES` before `main.js`.
- New numbers are tuning knobs (`clash.*`), not constants in code; adding knobs updates the four count pins (75 today).
- An honest browser is assumed (spec section 11).
- Never touch `.reference/fold3`, `../fold3`, ports 8090/8095/8096 or the repo's `data/`. Builders: 8097 (server writer), 8098 (client writer), scratch data, stop by pid. One writer per file.
- After any `main.js` change: the client suite passes and the page loads in a browser with no console errors.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning

1. A weapon's solid is its blade segment (base to tip, as `Attack.blade` gives it) inflated by each zone's `half_thickness_mm`. The attacker's blade is the sent path's base–tip segment per sample, inflated the same way.
2. In 3B-1 a struck body's weapon is in one of two states: `C` carried or `S` swinging. Guarding is 3B-2.
3. What each side brings (thousandths, integers): the attacker brings the momentum today's strike sum already computes. A swinging weapon brings its own attack's base momentum scaled by its charge exactly as a strike's is, with no roll and no body speed. A carried weapon brings `clash.carried_pm` (start 150) per mille of its default light attack's base momentum. Two hands on the struck weapon multiply what it brings by `clash.two_hands_pm` (start 1300).
4. Leverage: what the struck weapon brings is scaled down linearly from 1000 ‰ at its base to `clash.tip_pm` (start 500) at its tip, by where along it the meeting is.
5. Outcome: if the two are within `clash.even_pm` (start 150) per mille of the larger, **both stop**. Otherwise the larger **goes through** with the smaller taken off its momentum, and the smaller's weapon is **knocked aside**. An attacker that loses is **stopped** at the meeting instant and touches no flesh.
6. A body whose swing was stopped by a clash is recorded (`clashes`: body → until_ms, the meeting time plus that body's attack recovery). Its own strike arriving before then is refused with `strike: clashed`, which the browser treats as quiet.
7. Wire, additive: the strike line may end with `w <m>` then `m` × (`<body> C` | `<body> S <attack> <charge_pm>`). With the tail absent every struck weapon is carried, and the browser omits the tail when that is so, so today's recorded lines stay byte-identical.
8. New frame to the sender, before `struck`: `clash\n<attacker> <defender> <outcome T|S|B> <at_pm> <left_pm> <dx> <dy> <dz>` — through / stopped / both; where along the path; per mille of the attacker's momentum left; the attacker's travel direction at the meeting in mm per unit (for the knock).
9. The knocked-aside or stopped weapon's arm "gives": a decaying offset on the weapon arm for `clash.give_ms` (start 250), client-side only. The hit pause applies to both fighters' swings.
10. The clone's mind treats a clash that stopped its swing as a finished swing (it pauses as after any attack).

## Review Focus

- A path that meets a weapon and flesh in the same sample: the earlier meeting wins; flesh before the weapon is carved at full momentum, flesh after it at what is left. → Task 2 tests.
- Both fighters' strikes for the same mid-air meeting arriving one after the other: exactly one clash is resolved, the second is refused quietly, neither body is wounded by a stopped blade. → Task 2 and Task 4 tests.
- A struck body holding nothing, holding gloves (two fist solids), holding a weapon in the left hand, or holding one weapon in two hands. → Task 1 and Task 2 tests.
- The clone's carried sword hanging between the player's blade and the clone's body in ordinary play: does every normal cut on the clone now clip its sword? Measure how often with the recorded player strike lines, and report before tuning. → Task 2 step, Task 5 play.
- R, reload or socket close while a clash record is live. → Task 2 and Task 4 tests.

---

### Task 1: Server — place a held weapon from a pose

**Files:**
- Create: `game/src/wield.rs`, `game/client/tools/record-blades.mjs`, `game/tests/fixtures/blades.json`
- Modify: `game/src/lib.rs` (module), tests in `wield.rs`

**Interfaces:**
- Produces: `wield::Solid { base: [i32; 3], tip: [i32; 3], zones: Vec<(i32 /*from_mm*/, i32 /*to_mm*/, i32 /*half_thickness_mm*/)>, hands: u8 }` (world mm) and `wield::solids(pose: &Pose, held: &[Held]) -> Vec<Solid>` where `Held { hand: Hand, weapon: &Weapon, grip: u8 }`; gloves give one solid per gloved hand; nothing held gives none. `wield::held_by(r, body) -> Vec<Held>`-equivalent reading `holds`, items, `bodies::grip_of`, `arms::grip_shape`.
- Port of `Attack.blade(rig, bones, weapon, hand)` (attack.js ~2151–2173: `PALM`, `GRIP` 15° tilt, `EDGE`, left-hand mirrors, the spear's rear-palm base and right-hand-frame rule, the fists rule), integer mm out.

- [ ] **Step 1:** write `tools/record-blades.mjs`: with the test loader, for the sword, mace, morning star, dagger, spear (two hands), spear one-handed, gloves, each right- and left-handed where it applies, at the rest pose and three recorded poses (a carry, a mid-swing from `Attack.apply`, a kneeling posture), write `{ pose ints as the strike line sends them, weapon, hand, grip, base mm, tip mm }` to `game/tests/fixtures/blades.json`. Commit tool and fixture alone.
- [ ] **Step 2: failing test** `wield::tests::blades_match_the_browser`: every fixture entry's `solids` base and tip within 3 mm per axis. Also `nothing_held_gives_no_solid`, `gloves_give_one_solid_per_hand`, `a_two_handed_weapon_is_one_solid_with_hands_2`.
- [ ] **Step 3:** implement; `cargo test -p duel wield`.
- [ ] **Step 4:** `cargo test -p duel` all pass; commit `feat(server): place a held weapon from a pose`.

### Task 2: Server — the clash rule in the strike

**Files:**
- Create: `game/src/clash.rs`
- Modify: `game/src/strike.rs` (`Request`, `apply`, where the path enters `resolve_bodies`), `game/src/wire.rs` (strike tail, `clash` frame), `game/src/session.rs`, `game/src/schema.rs` (`clashes` table, versions), `game/src/tuning.rs` (five knobs: `clash.carried_pm` 150, `clash.two_hands_pm` 1300, `clash.tip_pm` 500, `clash.even_pm` 150, `clash.give_ms` 250000; count 75 → 80 in the four pins), `game/src/arms.rs` (format pin), `game/tests/server.rs`

**Interfaces:**
- Consumes: `wield::solids`, `wield::held_by`.
- Produces: `clash::meeting(path: &[Sample], blade_zones, solid: &Solid) -> Option<Meeting { sample_pm: i32, along_pm: i32 /* along the struck weapon */, dir: [i32; 3] }>` (segment against inflated segment, first instant); `clash::resolve(attacker: i64, defender: i64, knobs) -> Outcome { Through { left_pm }, Stopped, Both }`; `clash::brings(state: Carried | Swinging { attack, charge_pm }, weapon, hands, along_pm, knobs) -> i64`.
- Produces (wire): calls 7 and 8 above; `strike: clashed` refusal (call 6); `Struck` gains `clash: Option<Clash>`; `Request` gains `weapons: Vec<(BodyId, WeaponState)>` defaulting to empty.
- Behaviour in `apply`: with no meeting, nothing changes. With a meeting at instant `t`: flesh met before `t` resolves as today; then the outcome: `Through` → the rest of the path resolves with momentum × `left_pm`; `Stopped`/`Both` → the path ends at `t`, `stopped_pm` is set (for blunt weapons too; update the doc comment that says it is always −1 for blunt), nothing after `t` is touched. `Both` (and a `Through` won by the attacker against a swinging weapon) writes the struck body's `clashes` row; `Stopped` writes the attacker's own cadence as a normal strike does. R (the arena reset) clears `clashes`.

- [ ] **Step 1: failing tests** in `clash.rs`: `even_forces_stop_both`, `the_stronger_goes_through_with_the_weaker_taken_off`, `a_weaker_attacker_is_stopped`, `leverage_falls_toward_the_tip`, `two_hands_bring_more`, `a_carried_weapon_brings_little`, `a_path_that_misses_the_solid_has_no_meeting`, `the_first_meeting_wins`. In `strike.rs` tests: `a_blow_that_meets_no_weapon_is_unchanged` (the same-blow test's request with and without an empty tail gives equal outcomes); `a_stopped_blade_cuts_nothing_past_the_weapon`; `flesh_before_the_weapon_is_cut_at_full_force`; `a_blade_through_a_carried_sword_arrives_weaker` (removed count strictly less than the same blow with the struck body unarmed, and > 0); `a_spear_thrust_stops_a_mace_swing` (charged spear thrust path into a mace's head while the struck body's state is `S heavy 0`: outcome not `Stopped`, the mace body gets a `clashes` row, and its strike sent next is refused `clashed`); `a_dagger_does_not_stop_a_mace`; `blunt_weapons_can_be_stopped`; `reset_clears_clashes`. In `wire.rs`: `parses_a_strike_tail`, `a_line_without_a_tail_parses_as_before`, `writes_a_clash_frame`. In `tests/server.rs`: `a_clash_is_reported_before_struck`, count pin.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4: measure before tuning.** Write an ignored test `how_often_a_normal_cut_clips_the_carried_sword` that replays each line of `game/client/test/fixtures/player-strike-lines.json` against a clone carrying its sword at rest and prints which meet the sword and with what outcome. Put the table in the report. Do not tune it away; the controller rules on it.
- [ ] **Step 5:** `cargo test -p duel` all pass; pins untouched; commit `feat(server): weapons clash in the strike`.

### Task 3: Client — weapons in the contact test and on the wire

**Files:**
- Modify: `game/client/bout.js`, `game/client/cut.js` (`request` tail), `game/client/main.js`, tests `bout.test.mjs`, `cut.test.mjs`

**Interfaces:**
- Produces: `Bout.solids(f_other, rig, bones, weapons) → [{ base, tip, zones, hands }]` (metres, from `Attack.blade` and the weapon row; both gloves; none when unarmed); `Bout.weaponTouch(prevBlade, blade, solids, reach) → { u, along } | null`; the fighter's per-frame contact test (`Bout`'s frame-by-frame touch used by `cutFrame` and `Bout.reach`) returns the earlier of the body touch and the weapon touch; `Bout.weaponState(f_other, now) → "C" | { attack, chargePm }`; `Cut.request(..., targets, weapons)` appends the tail of call 7 only when some state is not `"C"`.
- A strike is now sent when the blade first touches a body, a piece, **or the other fighter's weapon**; the struck body is always named as a target with its pose (so the server can place its weapon), as today.

- [ ] **Step 1: failing tests:** `a_blade_that_meets_only_the_weapon_still_sends_a_strike`; `the_tail_is_absent_when_every_weapon_is_carried` and `the_players_strike_lines_are_unchanged` stays green untouched; `the_tail_names_a_swinging_weapon`; `gloves_are_two_solids`; `an_unarmed_body_has_no_solid`; `the_handle_is_not_part_of_the_solid` (a path through the fingers' place between palm and base gives a body touch, no weapon touch).
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** client suite, swing-keys check, page load on 8098 with a swing into the passive clone's carried sword: a strike line goes out and a `clash` frame comes back (log it); console clean.
- [ ] **Step 5:** commit `feat(client): the contact test and the strike line know weapons`.

### Task 4: Client — showing the clash

**Files:**
- Modify: `game/client/bout.js`, `game/client/clone.js`/`attack.js` only for the arm's give, `game/client/mind.js` (call 10), `game/client/main.js` (`clash` handler, `strike: clashed` quiet, noise kind `clash`), `game/client/mortal.js` (`quietRefusal`), tests

**Interfaces:**
- Consumes: the `clash` frame (call 8), `clash.give_ms`.
- Produces: `Bout.clashed(fighters, msg, now) → { halts: [fighter ids], gives: [{ id, dir, since }] }` (pure): `T` → the defender's weapon gives, and the defender's swing halts if it was swinging; `S` → the attacker's swing halts (`stoppedAt` from `at_pm`, hit pause) and the defender's weapon gives a little; `B` → both halt, both pause. `Bout.give(g, now, ms) → 0..1` decaying; applied as an offset to the weapon arm after posing, inside the joints' limits (`Rig.clamp` after).
- The attacker's own `struck` reply still drives its stop when it carries `stopped_pm`; do not stop twice.

- [ ] **Step 1: failing tests:** `through_gives_the_defenders_weapon_and_halts_its_swing`, `stopped_halts_the_attacker_only`, `both_halts_both`, `the_give_decays_to_nothing`, `a_clashed_refusal_is_quiet`, `the_mind_pauses_after_a_clash_stops_its_swing`, `a_clash_and_a_struck_stop_the_swing_once`, `closing_the_socket_forgets_gives`.
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** client suite; page on 8098: swing into the clone's swing (K, then F) until a `B` and a `T` are both seen; the stopped blade visibly halts at the other weapon, the knocked weapon's arm gives, no wound appears past a stopped blade; R mid-clash; console clean. Screenshots `t4-*.jpg` in the workspace.
- [ ] **Step 5:** commit `feat(client): clashing weapons halt and give`.

### Task 5: Calibrate against the owner's examples, play, document

**Files:**
- Modify: `game/src/tuning.rs` defaults only if the examples need it (with the pins), `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (section 24), `README.md`

- [ ] **Step 1:** with client-shaped paths (recorded the way `record-strike-lines.mjs` does, standing still), check and tune the five knobs so that: a charged spear thrust into a mace heavy swing is not stopped and stops the mace; a dagger swing into a mace swing is stopped; a sword light into a carried sword goes through weakened; two equal sword lights meeting stop both. Add each as a Rust test with the recorded path.
- [ ] **Step 2: play it** on 8098 with the clone fighting: trade blows for two minutes and count clashes by outcome; with the clone passive, cut at it from the front, each side and behind and note how often its carried sword gets in the way (Review Focus 4). Report numbers; if ordinary frontal cuts are clipped more than about one time in five, stop and report rather than tune.
- [ ] **Step 3:** docs: section 24 "Weapons clash" in the style of sections 21–23 (what was built, the calls, known and left, judge by eye); README counts.
- [ ] **Step 4:** all suites; commit `feat: weapons clash; calibrated against the owner's examples`.
