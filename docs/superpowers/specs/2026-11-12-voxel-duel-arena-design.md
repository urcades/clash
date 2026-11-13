# Voxel duel arena: design

Date: 2026-11-12. Status: approved by the owner on 2026-11-12.

Lines marked **(call)** are decisions made by the design's author, not by the project owner. Everything else was said or agreed by the owner in conversation.

## 1. Intent

A small tester arena for a health-bar-less fighting game. One player fights one clone of themselves in an empty room, in very fast loops: hit, get hit, reset. Its purpose is to judge gamefeel (movement and the moment of a hit) without any other game systems in the way.

It is a real-time version of the "versus" demo in `paperdoll-viewer`, which is itself inspired by Dwarf Fortress combat. Damage lands on specific body tissue. An arm hit can disable the arm or make it drop its weapon. A severed leg cripples movement. Head, neck and nerve hits throw off aim, incapacitate, or kill.

Two libraries are the point of the exercise and must carry as much of the game as they sensibly can:

- **fold3** (`../fold3`, Rust): an embedded database whose derived views update inside every commit and whose subscriptions deliver per-commit changes.
- **paperdoll** (`urcades/paperdoll`, TypeScript, protocol `paper-doll/v3`): the body-structure protocol. Vessels (body parts) joined by ports, each containing ordered elements (tissue layers, items).

## 2. Goals, non-goals, anti-goals

**Goals**

- WASD movement, jump on Space, dash on double-tapped direction, attack on mouse buttons, with the movement feel of the owner's earlier game "blocks".
- A camera that toggles between first person and third person.
- Bodies made of voxels about 2.5 cm on a side, solid all the way through and typed by tissue, so cuts are visible and cross-sections show skin, fat, muscle, bone and armor.
- Damage with no health bar: strikes remove or crush voxels, and every consequence follows from which voxels are left.
- Different weapons and attack types (edged, blunt, piercing) produce visibly and mechanically different wounds.
- A reset that takes one key press and no perceptible time.

**Non-goals**

- Inventory, equipment, classes, levelling, level design.
- Multiplayer, anti-cheat, lag compensation. One browser tab talks to one local server.
- Bit-exact twinning of simulation code between Rust and JavaScript.
- Deployment to Flowerpanel. It should not be made impossible, but nothing is built for it.
- Sound, particle effects beyond what is needed to read a hit, menus beyond the few listed here.

**Anti-goals** (these make it a failure even if it runs)

- Any hidden hit-point total standing in for the voxel model. Blood volume is the only pool, and no strike subtracts from it directly.
- Hits that feel random: the player must be able to aim at a limb and understand afterwards why the strike did what it did.
- Blocks' systems leaking in: its world, weapons, health, bots, classes, or corpse-carving code.
- A reset loop slow enough that the owner stops iterating.

## 3. Shape of the system

```
browser (JavaScript, WebGL2)              server (Rust, one process)
---------------------------------         ----------------------------------
input, movement for both fighters   -->   strike requests
rig and animation                         voxel carving, momentum, severing
clone's moment-to-moment behaviour        fold3: bodies, voxels, wounds, blood,
rendering of voxels and arena               capabilities, rounds, tuning
reticle and strike preview          <--   fold3 subscription deltas
                                          paperdoll kernel (Rust port)
```

- The server owns every fact about a body and every rule about damage. All of it lives in fold3.
- The browser owns motion: where each fighter is, how its bones are posed, and what the camera sees. **(call)** This includes the clone's movement and attack timing, which run in the browser using the same movement function as the player, driven by simple decision code instead of keys. The clone's decisions read the same capability data the server publishes, so a clone with a dead arm cannot swing it.
- Transport is one WebSocket. HTTP serves the page and scripts.

**Why motion stays in the browser (call):** fold3 has no floating-point storage, and positions change every frame with nothing derived from them. Putting the rig on the server as well would mean writing it twice and keeping the two copies identical. For a single-player tester the browser is trusted for geometry.

### Repository layout (call)

```
Cargo.toml                 workspace
crates/paperdoll/          Rust port of the paper-doll/v3 kernel
crates/kit/                HTTP, WebSocket, page serving; lifted from blocks' kit
game/                      the server binary
game/src/                  schema, carving, strikes, bleeding, rounds
game/client/*.js           browser code, embedded into the binary at build time
docs/
```

- fold3 is a path dependency on `../fold3`. **(call)**
- No third-party crates beyond what fold3 itself needs, and no JavaScript libraries or build step, following blocks. **(call)**

### What is lifted from blocks

Source: `flowercomputers/flowerpanel-gallery`.

| Lifted and adapted | Left behind |
|---|---|
| `kit/` server pieces: `http`, `ws`, `serve`, page shell, build hash | `page.js`, `blocks.rs`, world and chunk code |
| `demos/blocks/src/blocks/movement.js`: the pure `step(state, input, env)` function and its constants | Guns, classes, totems, minions, vehicles, fluids |
| (not `controls.js`: on reading, it is weapon-sight and scroll-wheel code) | Health, armor and ammo rules |
| The pattern of embedding scripts with `include_str!` and serving one hashed file | `npc.rs` path-finding, `pocket.rs` |
| | `carve.js` and `corpse.rs` (new carving code is written here) |
| | `body.js` rig (tied to blocks' weapon grips) |

- `kit` currently depends on fold2 in a few places (`Subscription`, `Db::checkpoint`, `inspect`). Those are adapted to fold3 or dropped.
- Movement keeps blocks' run speed, gravity, jump height, acceleration, friction, air control and dash. Wall-running, wall-jumping and sliding are switched off to start with. **(call)**
- The values worth knowing: run 8 blocks/s, gravity 27.5 blocks/s², jump height 1.2 blocks, fixed step 15 ms. One block is one metre here. **(call)**

## 4. The body

### Structure

The body is the 16-part combatant from `paperdoll-viewer/src/sample-document.ts`:

- head, neck, torso, hips
- per side: upper arm, lower arm, hand, fingers
- per side: leg, foot

The parts and their connections are a paperdoll body. The rig has one bone per part, so a part is also the unit of animation. **(call)**

### What paperdoll does at runtime

Agreed by the owner:

- Every structural change to a body goes through the Rust port's own operations, so paperdoll's laws are enforced. A severed limb is a `disconnect`. A dropped weapon is a `removeElement`. A weapon placed in a hand is an `insertElement` checked against the hand's `accepts`.
- fold3 stores the structure. Within one transaction the server reads the body's rows, applies the kernel operation, and writes the result back.
- The port covers: the document types, the seven operations, validation of the eight laws, and writing a document out as JSON.
- The port leaves out: parsing JSON, and the migrations from older protocol versions.
- "Wields" is a fold3 table shaped like the relation in the versus demo (one weapon per hand, one hand per weapon). The scene layer it comes from (paperchain) is not ported.

### Voxels

- Voxel size is 2.5 cm. A body about 1.8 m tall is roughly 5,000 to 9,000 voxels. **(call on the exact size; the owner said 2 to 3 cm.)**
- Each voxel belongs to exactly one part and sits at integer coordinates in that part's own frame. Voxels do not deform; each part moves as a rigid block with its bone, and neighbouring parts overlap slightly at joints. **(call)**
- Each voxel has a **tissue**: skin, fat, muscle, bone, nerve, organ (brain, heart, lung, gut, with which organ recorded), or armor.
- Each voxel has a **state**: intact or crushed. A removed voxel is simply absent.
- Bodies are generated by code, not authored. Each part is a simple solid (capsule, ellipsoid or box) filled from the outside in: one voxel of skin, then fat, then muscle, with a bone core and a nerve strand running beside the bone. The head has a skull shell around a brain. The torso has ribs around heart, lungs and gut. The neck carries the spine and spinal cord. **(call)** The exact proportions are left to the builder; the reference is the image the owner supplied, saved at `docs/superpowers/specs/assets/body-reference.webp` (a smooth, neutral humanoid in an A-pose at this voxel density).

### Voxels are the truth

The owner chose this explicitly: voxels are the authority, and paperdoll is the structure they hang on.

- The viewer demo's per-layer `integrity` number is replaced by a count. "Left forearm bone integrity" is the number of intact bone voxels in that part divided by the number it started with.
- Those counts are fold3 views over the voxel table. Nothing stores integrity separately.
- The server can export any body as a valid `paper-doll/v3` JSON document, with one tissue element per layer per part and the derived integrity in the element's `data`, so the existing viewer can open a mid-fight body. **(call)**

### Materials

Each tissue and each armor type has the material numbers the viewer demo already uses (`shearY`, `shearF`, `impactY`, `impactF`, `absorb` in `paperdoll-viewer/src/combat.ts` and `sample-document.ts`). They are rows in a fold3 table, start from the demo's values, and are stored as integers. **(call)**

## 5. Strikes

### Input and attack selection

- Left mouse button: light attack. Right mouse button: heavy attack. **(call on the right button; the owner asked for light and heavy.)**
- Light is fast and shallow. Heavy is slower, carries more momentum and cuts deeper.
- Movement at the moment of the click picks the variant. The owner asked for movement to matter; this particular mapping is a **(call)**:

| Movement state | Variant |
|---|---|
| Standing or strafing | Horizontal sweep from the side being moved toward |
| Moving forward | Thrust |
| In the air | Overhead downward chop |
| Coming out of a dash | Lunge, with extra momentum from speed |

- The attacker's speed toward the target at contact adds to the strike's momentum. **(call)**

### Reticle

The owner asked for a reticle that previews or hints where the strike will land.

- The reticle draws the path the weapon will take across whatever is in front of the player: a flat line for a sweep, a vertical line for a chop, a point for a thrust. **(call)**
- It updates continuously as the movement state changes, before any click.
- It is drawn in both camera modes.

### Weapons

| Weapon | Strike shape | Intended result |
|---|---|---|
| Broadsword | Long thin plane | Deep cuts, severing |
| Dagger | Short plane; a narrow point on a thrust | Shallow cuts, deep punctures, fast |
| Spear | Narrow line with long reach | Punctures through to organs, little cutting |
| Mace | Blunt volume | Crushed bone under intact skin; the limb stays attached |
| Morning star | Blunt volume plus short spikes | Crushing with punctures on top |
| Punching gloves | Small blunt volume, low momentum | Bruising and staggers; a baseline |

- Each weapon has a light and a heavy attack. The weapon is chosen from a simple on-screen list or number keys. **(call)**
- Weapon and attack definitions (shape, dimensions, base momentum, wind-up and recovery times, edged or blunt or piercing contact) are rows in fold3. **(call)**
- Build order: broadsword first, then the other five.

Hands and disarming, agreed by the owner:

- Every weapon is one-handed and held in the right hand, the spear included.
- When that hand cannot grasp, the weapon drops and stays dropped until reset. There is no picking up, switching hands or re-arming during a round.
- A fighter without a weapon punches with whichever hand still works.
- The punching gloves are fists on both hands, not a wielded item.
- A fighter with no working hand cannot attack. The duel clone keeps closing distance anyway. **(call)**

### Resolving a strike

1. The browser plays the swing. At the moment the weapon first touches the target, it takes the rest of the weapon's planned path as a series of samples of the weapon's shape in world space, together with the target's sixteen part transforms at contact.
2. It sends one strike request at that moment: attacker, target, weapon, attack, variant, attacker speed, and those samples. The server answers with how far the weapon got and whether it was stopped. (Agreed by the owner.)
3. The server converts each sample into each target part's own voxel frame and finds the voxels the shape passes through, in the order the weapon meets them.
4. Starting momentum comes from the attack's base value, the attacker's speed, and a small random factor (the demo uses plus or minus 15%).
5. For each voxel met, the server compares the remaining momentum against that voxel's material:
   - **Edged or piercing contact, enough momentum to shear:** the voxel is removed and momentum drops a little.
   - **Blunt contact, or an edge that has been stopped, with enough momentum to crush:** the voxel becomes crushed and momentum drops by the material's absorption. A crushed voxel stays in place and no longer counts as intact.
   - **Not enough momentum:** the weapon stops there. Remaining momentum passes inward as a weaker blunt effect, as in the demo.
6. The strike ends when momentum falls below a floor or the sweep ends.
7. The server then checks connectivity (below), writes everything in **one fold3 transaction**, and the views update in the same commit.

The thresholds and formulas start from `applyStrike` in `paperdoll-viewer/src/combat.ts`, re-expressed per voxel instead of per layer. Getting the numbers to feel right is tuning work for the builder and owner together; the demo's values are only the starting point.

### The moment of contact

Agreed by the owner:

- A strike is resolved at first contact, in one transaction, not after the swing ends.
- Voxels disappear as the blade reaches them on screen. The browser already has the full result, and reveals it in step with the swing.
- If the weapon was stopped, it visibly stops or sticks where the server said it stopped, with a brief hit-pause.
- The victim staggers in proportion to the momentum their body absorbed. A hard enough hit interrupts the victim's own swing. Stagger applies to the player and the clone alike, and both the movement code and the clone's decision code must respect it.
- The length of the hit-pause and the stagger thresholds are tuning values.

**Wound types come from geometry.** A plane leaves a slice, a line leaves a tunnel, a blunt volume leaves crushed tissue in place. Nothing labels a wound "cut" or "fracture".

### Severing

- After a strike, the server walks the body's intact and crushed voxels outward from the torso, through touching voxels within a part and across joints between connected parts.
- Anything not reached has been cut off. It becomes a separate loose piece: its voxels are re-assigned to that piece, and the browser drops it to the floor.
- Parts lying wholly inside the cut-off piece are disconnected in the paperdoll body. A part cut through the middle stays on the body with the voxels it has left. **(call)**
- A wielded weapon in a cut-off hand goes with the hand.
- This walk is done in ordinary code inside the write, because fold3 views cannot be recursive.

## 6. Consequences

All of these are derived from voxels. The client reads them through subscriptions and never computes them itself.

### Capabilities (fold3 views or values written in the strike transaction)

| Capability | True when |
|---|---|
| Part functions | The part is attached, enough of its bone is intact, and its nerve strand is unbroken all the way back to the brain |
| Can grasp (per hand) | Hand and both arm parts on that side function |
| Can stand (per leg) | Leg and foot on that side function |
| Conscious | Brain mostly intact, blood above the unconscious level, not stunned |
| Alive | Brain and heart not destroyed, head attached, blood above zero |

- "Nerve unbroken back to the brain" is the idea behind the viewer's powered-mech demo (`power.ts`): a flow that stops at any break. It is computed at strike time in the write and stored per part. **(call)**
- The exact thresholds ("enough bone", "mostly intact") are tuning values in fold3.

### What the player feels

| Cause | Effect |
|---|---|
| One leg cannot stand | Slow limp, lower eye height, camera rolled toward that side (the owner asked for all three) |
| Neither leg can stand | Crawling |
| Sword hand cannot grasp | The weapon drops |
| Head or nerve damage | Aim sway; a hard enough blunt head hit stuns briefly **(call)** |
| Heavy blood loss | Vision dims and narrows, then unconsciousness **(call)** |

The same effects apply to the clone.

### Bleeding

The owner asked for a full cut to start a bleed that kills unless bandaged.

- Blood is a single integer volume per body, as in the demo.
- Every strike that removes or crushes blood-carrying tissue creates one wound record per part it touched. Its bleed rate grows with how much tissue was opened, and a severed stump bleeds the most. **(call)**
- The server drains blood on a steady tick of about ten times a second. **(call)**
- **Bandaging:** hold a key for about two seconds. The player cannot attack while doing it. It stops the worst unbandaged wound. **(call on the details.)**

### Rounds

- A round ends when either fighter is dead or unconscious. **(call)**
- One key resets both bodies to whole at any time. **(call)** Reset must be fast: regenerate or restore the voxel rows in one transaction.
- Every strike is a row in a fold3 event log, so a short end-of-round summary (what was hit, with what, and what it cost) can be shown from it. **(call)** Keep it plain text.

## 7. Modes

- **Duel:** the clone moves toward the player and attacks with the same weapons and moves. The owner asked only that it actively try to attack; how clever it is is left to the builder, with simple being fine.
- **Punching bag:** the clone stands still. A small menu sets its condition:
  - unarmored
  - armored: armor voxels wrapped around the body as a preset, not an equipment system **(call on that reading)**
  - blocking: the clone holds its weapon in a guard. A strike that meets the guarding weapon first loses most of its momentum. **(call)** Blocking for the player is not in scope unless the owner asks.

## 8. What lives in fold3

The owner wants fold3 behind as many interactive elements as possible. This is the intended split. Table and view names are the builder's to choose.

**Stored**

- Bodies, parts, and the connections between parts (the paperdoll structure).
- Voxels: body, part, position, tissue, state.
- Starting voxel counts per part and tissue.
- Wield relations (which hand holds which weapon), following the versus demo.
- Strikes, as an event log.
- Wounds, with bleed rate and whether bandaged.
- Blood per body.
- Per-part nerve signal, written at strike time.
- Round state and mode.
- Materials, weapons, attacks.
- Tuning: movement constants, thresholds, bleed rates. **(call)** The browser subscribes to these, so changing a value changes the feel without a restart. This is meant as the main tool for gamefeel iteration.
  - Editing surface **(call)**: a plain in-page panel opened with one key, which releases the pointer while open. It lists every tuning value with a number field, writes each change to the server straight away, and has a "reset to defaults" button.
  - A value stored on disk wins over the default in the code. A value with no stored row takes the code's default. **(call)**

**Derived as views**

- Intact and crushed counts per body, part and tissue; integrity ratios.
- Capabilities.
- Total bleed rate per body.
- Round outcome.

**Rules as fold3 constraints where they fit**

- A hand that cannot grasp cannot hold a weapon.
- A body that is not conscious cannot strike or bandage.
- Attack timing: a new strike is refused before the previous one's recovery has elapsed.

**Not in fold3**

- Positions, velocities, bone poses, camera, and loose pieces' resting places. These live in the browser.

**Notes for the builder about fold3 as read on 2026-11-12**

- No floating-point storage: use integers or fixed-point.
- No recursive views: connectivity and nerve signal are computed in the write.
- No networking of its own: subscriptions are forwarded over the WebSocket by this project.
- Row types are encoded by field order with no migration, so changing a stored type means bumping the schema version or clearing the data.
- Open the database on disk with the default relaxed durability. **(call)** Tuning then survives restarts.

## 9. Client

- WebGL2, hand-written, with instanced cubes. **(call)**
- Only voxels with at least one missing neighbour are drawn. A cut therefore exposes the tissue colours underneath with no special cross-section mode. **(call)**
- Tissue colours must be clearly distinct: skin, fat, muscle, bone, nerve, each organ, armor, and a darker shade for crushed.
- On connect the server sends each body's voxels in a compact binary form; after that, only changes.
- Camera: first person at eye height, third person behind and above the shoulder, toggled with one key. The body is the same model in both. Pointer lock on click.
- Animation is procedural from movement state and attack phase. Quality bar: readable swings and a readable limp, not polish.
- The arena is a flat floor with walls at a comfortable duelling distance and enough surface detail to judge speed.

## 10. Build order

Each stage is playable on its own and is reviewed with the owner before the next.

1. **Arena and body.** Server, page, movement, jump, dash, camera toggle. The voxel body generated, stored in fold3, sent to the browser, rendered and animated. Live tuning table working.
2. **Cutting the punching bag.** Strike requests, carving, momentum, counts and capabilities as views, severing, loose pieces, the reticle. Broadsword first, then the other five weapons.
3. **Taking damage.** The duel clone, the player's own impairment, bleeding, bandaging, round end, reset, round summary.
4. **Conditions.** Armored and blocking presets for the punching bag.

## 11. Testing

- Rust tests for the parts with real logic: the paperdoll kernel port, body generation counts, carving and momentum on small hand-built voxel blocks, severing, nerve signal, capability views, bleeding.
- The exported `paper-doll/v3` document is checked against the JSON schema in the paperdoll repository.
- The movement function keeps running under Node, as it does in blocks.
- Feel is judged by the owner playing each stage.

## 12. Left to the builder

- Table, view and message names; the wire format.
- Exact body proportions and tissue thicknesses.
- How many samples a swing sends, and how the swept shape is tested against voxels.
- The clone's decision logic.
- All numeric starting values not given here.
- How loose pieces fall and settle.

## 13. Sources read for this design

- `flowercomputers/fold3` (local `../fold3`)
- `urcades/paperdoll`: `src/protocol.ts`, `docs/spec.md`, `schema/paper-doll-v3.schema.json`
- `urcades/paperdoll-viewer`: `src/combat.ts`, `src/power.ts`, `src/sample-document.ts`, `src/scene.ts`, `src/workbench.ts`
- `flowercomputers/flowerpanel-gallery`: `kit/`, `demos/blocks/`

## 14. Amendments made while building stage 1 (2026-11-12)

These replace the earlier text where they conflict. Lines marked **(owner)** came from the owner looking at the running game; the rest are builder calls.

- **Body shape (owner):** the body is one sculpted form, not sixteen stacked solids. It is defined as a smooth blend of rounded shapes in the rest pose, filled with voxels, and then divided among the same 16 parts along the joints, so parts tile exactly with no overlap or gap. References: `assets/body-reference.webp`, `assets/body-reference-sculpted.webp`.
- **Voxel size:** 20 mm, a single constant (`VOXEL_MM`). 15 and 25 mm also pass the tests. The server announces the size to the browser.
- **Skeleton and nerves:** an anatomical skeleton (skull, spine, ribcage, pelvis, long bones that meet across joints) and a spinal cord shielded by bone, with nerve branches that run unbroken from the brain to each hand and ankle. Every surface voxel is skin; fat lies only under the skin of the torso and hips.
- **Joints and motion (owner):** the browser gives every part a joint with a type and limits (hinge elbows and knees, ball shoulders and hips, and so on), a knee inside the single leg part, and soft blending of voxels near joints so bends curve instead of colliding. Head, neck and waist turn and bend to follow where a character looks. This is all client-side; the server still sees 16 rigid parts.
- **Shading:** voxels are lit with smooth per-voxel normals and soft shadowing in creases. Voxels on an intact joint's cut face are drawn as skin.
- **Stored data:** the store carries a format marker. If it does not match the code, the server names the store's path, says to delete it, and exits. fold3's own `version` setting only rebuilds derived views and is not a format check.
- **fold3 location:** a clone pinned in `.reference/fold3`, because the owner's `../fold3` checkout was behind the commit this was built against.
- **Not lifted from blocks:** `controls.js` (it is weapon-sight and scroll-wheel code).

### Inputs for the stage 2 plan

- A strike should send the attacker's and target's pose as joint angles (root position and yaw, plus about forty angles), not sixteen matrices: leg voxels below the knee follow a shin bone that is not one of the 16 parts. The server then needs the same joint maths and knee rule as the browser.
- The server's hit tests use rigid parts, while the browser draws blended joints, so the two differ by a few centimetres inside joint bands. Treat that as the hit tolerance.
- Loose pieces need their own body ids; the browser currently draws only bodies 1 and 2 and at most 16 parts each.
- There is no reusable way yet to load a body's paperdoll structure inside a write transaction; severing needs one.
- Voxel change messages carry no strike id, so the browser cannot yet reveal a cut in step with the swing.
- The browser rebuilds a body's whole surface on any change (about 5–10 ms); revealing a cut progressively will need this to be incremental.
- A hip bent past about 90° shows a crease at the groin, and an arm raised nearly overhead breaks up at the shoulder, because each voxel blends between only two bones.

## 15. Amendments made while building stage 2A, "the first cut" (2026-11-12)

Stage 2 was split. 2A is the broadsword against the idle clone: aimed swings, the reticle, carving on the server, capabilities, reset. 2B is everything else that was in stage 2 (below). These replace earlier text where they conflict. Lines marked **(owner)** came from the owner playing the build; the rest are builder calls.

### How a strike works now

- **What the browser sends:** one `strike` text frame with the swing's kind, variant, speed and charge, the blade's path (base and tip in world millimetres, up to 64 samples), and both bodies' poses as integers: root position, yaw, lift, and 35 joint angles in centidegrees. The server ports the browser's joint maths (`game/src/rig.rs`) and both are pinned to one fixture (`game/tests/fixtures/poses.json`), including joint limits and the knee split.
- **Rigid server, blended browser:** the server tests rigid parts; the browser draws blended joints. They differ by a few centimetres inside joint bands, and that is the accepted hit tolerance.
- **Contact:** the blade is a segment grown by half its thickness (2 mm). It touches a voxel when that capsule intersects the voxel's cube, tested in the bone's own frame. Centre-distance tests made the width of a cut depend on how the blade lined up with the grid.
- **Stepping:** the path is walked in instants no more than half a voxel of travel apart (at most 64 per interval), so a fast blade cannot skip voxels. Voxels are met in order of instant, then distance, then key.
- **Momentum:** integer thousandths. A voxel shears if the momentum left is at least its tissue's threshold; otherwise the blade stops and crushes what it rests on. The random roll (850–1150 per mille) scales the starting momentum; the shear thresholds are never rolled (rolling them made bone uncuttable or butter). What applies only to the blunt impact threshold, and not to the shear threshold, is the weapon's contact-area spread.
- **Width binding:** cutting several voxels abreast in the same 20 mm of travel costs more per voxel: cost = shear × cut cost / 1000 × (1000 + bind × (width − 1)) / 1000, with cut cost and bind in thousandths as stored (in `strike.rs` the momentum is carried in thousandths, so the code reads `shear_f × cut_cost × (1000 + bind × engaged) / 1000`). This is what separates a neck from a chest: counting voxels alone could not.
- **Numbers at hand-over:** cut cost 60, bind 200, heavy base momentum 500, light 88, crush 20, floor 8000, speed gain 10000; 25 live knobs. A level heavy cut takes a thigh at every roll; slanted 60 mm across the thigh, a heavy click removes 37 voxels and no bone. A light click does not reach bone in the upper arm.
- **One transaction:** a strike reads the bodies, carves, floods the nerve signal and records itself in one fold3 write. Capabilities (grasp left/right, stand left/right, conscious, alive) are fold3 views read inside that transaction.
- **Reveal in step with the blade:** the server's reply names the strike; the browser queues the removed voxels and reveals them as the drawn blade reaches them.
- **Reset:** `R` restores both bodies.

### Swings

- **Plain shapes (owner):** the first swings read as "a hooked punch ... a mostly-piercing attack that comes in from the right side". They are now: a diagonal slash from high right to low left (standing or backing off), a level sweep and backhand (strafing right and left), a straight stab along the aim line (moving forward), a chop (in the air) and a lunge (after a dash). Light and heavy share a shape; heavy draws back and follows through further.
- **How they are authored:** slashes and stabs are six keyed sets of arm angles each, found by a search tool (`game/client/tools/swing-keys.mjs`; run it again if the body or the joint limits change). The chop and the carried pose still solve the arm from a sword path. Both shoulders may now come 30° across the chest.
- **Aim:** the camera's pitch sets where a swing passes: the aimed spot is 1 m ahead of the body's centre (`AIM_DIST`), at a height above the floor of 1.3 m + 1.5 m × tan(pitch) (`SLASH_LEVEL`, `AIM_AHEAD`), held to 0.25–2.0 m (`SLASH_LOW`, `SLASH_HIGH`; all in `game/client/attack.js`). Low slashes crouch. Looking down past about 35° the stab cannot reach the spot (about 0.4 m off at 0.6 rad); the reticle shows where it will really go.
- **Charged attacks (owner):** holding an attack button holds the drawn-back pose and charges for `strike.charge_ms` (900 ms); releasing strikes with momentum × (1 + `strike.charge_gain` × charge), 2.5× at full, and an active stage up to `strike.charge_quicken` (a quarter) shorter. A click is unchanged. It applies to light and heavy and every variant. Strikes per second fall in every case: about 1.67 light clicks a second against 0.69 full charges, 0.91 heavy against 0.51. In voxels removed per second, a full charge costs for light (20.0 → 18.5, through the upper arm) but gains for heavy on a slanted thigh cut (33.6 → 44.6), where the click glances and the charge cuts through. Both are tunable with `strike.charge_gain` and `strike.charge_ms`. The server caps the charge a strike may claim by the time since the previous strike. Armor and weapon contact, where clicks should glance and charges penetrate, use this same momentum when they arrive.
- **Reticle (owner):** drawn on the body: the voxels the blade will meet glow, a floor shadow shows the path, the line is dashed when out of reach, and a ring shows the charge. A list in the corner names what the clone can no longer do.

### Motion

- **Borrowed approach (owner):** walking uses planted foot targets with leg IK, as in the owner's body-definition lab, on this project's own body. Legs limp or give way with the stand capabilities.
- **Stopped on purpose (owner):** the owner judged motion good enough and asked that no more time go into it. Known and left: the hips can jump 8–12 cm in one frame if a run starts or stops in the middle of a low sweep; a foot about to land skids up to 26 cm on a sudden stop; a dash stop slides a planted foot about 12–16 cm.

### Stored data

- `FORMAT_VERSION` is 10. A marker file beside the store (`data/arena.format`) is checked before the store is opened, because a changed row layout fails inside fold3's open before any in-store check can run. On a mismatch the old store is moved aside, never deleted, and a fresh arena starts. A store in use by another server (its lock held) is refused, not moved: the server checks the lock before any rename, and binds its port before it touches the store at all.
- Removing and re-adding the same keys in one fold3 transaction is very slow (1.37 s against 4 ms for overwriting); reset overwrites.

### Moved to stage 2B and later

- **2B:** severing with pieces that fall and tumble (owner: physically informed, with blood); the other five weapons; a weapon rack on the wall to choose from (owner); bruising and reddening skin, blackening under blunt blows (owner); visible eyes, and blindness when they are damaged (owner); an overhead fixed camera with screen-relative WASD, aiming by hovering the cursor over the enemy's body with the same glow (owner); bodies that cannot walk through each other.
- **Stages 3–4:** the clone attacks; the player is impaired; bleeding and bandages; clothing and armor that turn cuts at the cost of blunt trauma (owner); weapons and armor with their own material that dent, pierce and break (owner); punching-bag conditions.

## 16. Amendments made while building stage 2B-1 (2026-11-12/13)

Stage 2B-1 is severing, loose pieces, blood and the postures of a body missing parts (`2026-11-12-stage-2b1-severing-design.md`). These replace the stage design and its plan where they differ. Lines marked **(owner)** came from the owner; the rest are builder calls.

### What was built

- **Coming off:** after every strike the server walks each struck body's voxels outward from the torso inside the strike's transaction (`game/src/sever.rs`). Whatever is not reached becomes a loose piece: a new body with its own id, a `pieces` row, its voxels re-keyed to it, and a starting velocity. A piece is rigid and frozen in the pose it was cut in. A piece can be struck and cut again. The `struck` reply ends with the ids of the pieces and items it made. Free groups under `sever.crumb_max` (6) voxels are removed and make nothing else.
- **Pieces move in the browser** (gravity 27.5 m/s², spin, floor and walls) and report where they rest in a `rest` message; the server stores it, so a reload shows them where they lay and a strike can hit them. Walking into a piece asleep below knee height and within 0.35 m nudges it at half your speed (only above 0.1 m/s). Pieces do not collide with the clone or the player. A struck piece the browser has not released within 3 s leaves anyway.
- **The body that is left:** the clone is standing, kneeling (one shin cut, or a leg that cannot stand), sitting (a thigh cut with no knee left), dragging (neither leg stands) or crumpled (not alive or not conscious). It goes from one to the next over 1.0 s and shuffles at 1.6, 0.45, 0.3 and 0.2 m/s (standing to dragging). Each posture is an explicit pose solved onto the floor; there is no general support solver. A pose is now 42 integers (pitch and roll added), so a lying body is hit-tested where it lies. The browser sends `stance` (place, tilt, posture) once the clone settles; the server stores it and a reload restores it without replaying the fall.
- **Blood:** a strike writes wounds (fold3 table `wounds`, in the part's own frame). Browser-only drops are launched from them; where a drop lands is painted (strengths 1 to 3) on body voxels, floor and wall cells, and the browser sends it in batches. Skin within 3 voxels (60 mm) of a cut face is reddened by the browser and not stored.
- **What lives where:** fold3 holds pieces, items, wounds, paint, holds and the clone's stance as well as the voxels. The browser holds motion, drops, running paint and the reddening. Reset clears pieces, items, wounds, paint and stance and restores both bodies and their swords.

### Where the build differs from the design or the plan

- **Attachment rule (plan defect, then reviewed):** a voxel holds only if it is structural (not skin, not fat) and intact (crushed voxels do not hold) and has at least `sever.bridge_min` (3) structural neighbours among its 26; those conducting voxels are linked by shared faces. The design's "narrowest bridge" is not a true narrowest-point test. Voxels that reach no conducting group by face steps form groups of their own, so a skin-only part such as the fingers falls as a piece. The body is the group holding the most voxels of the torso, not the largest group (a low cut across the waist keeps the upper body). A loose piece keeps its largest group. Forearm severing: 117 voxels move to the piece; thigh 978; neck 548; waist 4301.
- **How hard a piece is flung (owner asked that severity decide tumble or arc):** the plan's formula gave the same speed for a click and a full charge. As built, the velocity is the blade's direction where it first met the body times the momentum left on leaving it times `sever.fling` (5 mm/s per unit), plus 0.6 m/s (`sever.push_mm_s`) outward, held to 9 m/s. Spin is 0.5 × speed / half-extent (at least 100 mm), up to 25 rad/s. Measured on a swing with the blade tip at 12 m/s: forearm, light click 0.98 m/s, light full charge 2.4, heavy click 2.9, heavy full 7.5; neck, light click no head off (the cord is cut and the sword drops), light full 1.6, heavy click 2.1, heavy full 6.7 (spun at the 25 rad/s cap). A cut that only just gets through (8 units left) gives 0.6 m/s, the push alone. These are guesses at the owner's taste; one knob retunes them.
- **Engaged width is counted per body**, so a second body in the path does not bind the blade in the first.
- **Items:** a held weapon is a `pieces` row of kind item with no voxels and no `bodies` row; it takes no damage and cannot be struck. Items count toward `sever.max_pieces`. The player's sword is not released (the clone does not attack). Which hand holds what is stored in `holds` (both bodies hold a broadsword at spawn).
- **The sword drops when its hand cannot grasp**, so cutting the spinal cord or the head, or the nerve above the hand, drops it with no velocity. When the hand itself is cut off, the item takes the piece's velocity, but only if the piece holds more of the hand part than the body keeps (a chip off the hand is not the hand).
- **Wounds as built:** one wound per part where the blade removed blood-carrying tissue (not skin, fat, bone or armor), at the centroid and as big as the voxels, plus two faces for every cut that frees a piece, found through the cells the strike emptied (within 8 face steps; a cut with no face found makes none). A new wound within 3 cells of one in the same part grows it. A wound on a part with no voxel left is dropped; a body keeps at most `blood.max_wounds` (16). Class: neck spray; torso, hips, upper arms and a leg above the knee spurt; the rest drip. Direction: against the blade's travel where it met the part, unless the centroid is 2 or more voxels from the part's axis, when it faces away from the axis. A cut face faces the other group's centroid. A non-severing slash of the neck makes a spray wound, as designed.
- **Drops as built:** gravity 9.81 m/s², not the world's 27.5 (that would cut a spray's reach to about 1.1 m). Peak rates 6, 40 and 120 drops/s (drip, spurt, spray) at 12 voxels or more, scaled by size and `blood.rate`, at least `blood.min_rate` (4/s). Launch speeds 0.4, 2.2 and 5.0 m/s, and speed fades with pressure so an old spray drips. Spurt and spray pulse at 1.2 Hz. A wound's age starts when the browser first sees it; wounds present on connect are old. On a body a wound falls to `blood.drip` (1.5/s) and stays; on a piece it runs dry in `blood.piece_dry_ms`.
- **Running paint:** the plan's rule either never stopped or let levels grow downward, so a landing makes a voxel wet (12) and a run carries wetness less one; a streak runs about 12 voxels from where blood keeps landing, runs straight down on an upright face, and dries. A full floor cell spills to its lowest neighbour (a pool spreads only once full); a full wall cell raises the cell below to level 2. Only raises are sent, so a reloaded streak shows its highest level.
- **Where paint may land:** the server keeps paint on any existing voxel of any body and any cell inside the arena; the design asked for a surface voxel of a wounded body or a piece. So spray can paint the player. Drops land at the drawn walls (12 m). Blade paint is browser-only and gone on reload. At most 20 `paint` messages a second and `blood.max_cells` cells.
- **One viewer:** the browser that plays moves pieces and the clone and its reports are taken as they come. A second browser gets voxel changes, `pieces`, `wounds`, `holds`, `caps` and `tuning` as they change, but `paint` and `stance` only on connect (and paint moved with a cut voxel is not forwarded), and it runs its own piece motion. Nothing makes two browsers agree.
- **Postures as built:** "sitting" is in fact down on one knee and one hand (the root pitched 52° and the waist 20°; less would not let the hands reach the floor). Dragging lies pitched 84° with the hands reaching ahead. A crumple is one of four lying poses (forward, back, left, right) by the last blow's direction; the side poses are three-quarters prone (roll 72°, pitch 50°) so the body stays under 0.45 m. The speeds, turn rates and the 1.0 s stumble are constants in `clone.js` and `motion.js`, not knobs.
- **The clone (call):** it turns to face you (180°/s standing, 60°/s down) and, when you are within `clone.evade_range_mm` (1.8 m), backs straight away until you are 0.3 m beyond it, staying 0.6 m from the walls. `clone.evade` 0 makes it stand still. It never pushes you.
- **The blocker:** you and the clone are upright cylinders of 0.25 m radius, so your centres stay 0.5 m apart. The clone's cylinder is as tall as its highest voxel but at least 1.0 m.

### Performance and fold3

- **Strike transaction, release build, median of 30, before and after the write-order fix:** forearm 2.28 and 2.14 ms; thigh 9.44 and 5.17; neck 4.82 and 3.55; low torso (hips and both legs come off) 125.9 and 5.43. Reset after the low-torso cut fell from about 186 to 6 ms. `cargo test -p duel --release --lib -- --ignored apply_time --nocapture` prints them.
- **fold3 finding (for the owner, who owns fold3):** a write to a key that sorts before many keys already removed in the same transaction is slow. With 4000 voxels, 151 ms against 2.4 ms in other orders. Severing now removes every old key before it writes any new one, and reset writes the two bodies before it removes pieces. The same family as stage 2A's finding that removing and re-adding the same keys is slow.

### Stored data

- `FORMAT_VERSION` is 16 (it was 10) and `SCHEMA_VERSION` is 4 (it was 2). New tables: `pieces`, `next_body`, `wounds`, `paint_body`, `paint_arena`, `holds`, `stance`, and the view `paint_cells`. There are 41 knobs (16 new: `sever.*` 6, `blood.*` 8, `clone.*` 2).

### Known and left

- **Never seen in a real in-game swing** (only with hand-written strikes or unit tests): a limb released as the blade passes; a sword dropped by a swing; the crumple direction following a real blow (live crumples all fell forward); a tumbling piece spraying; a spray thrown far sideways by a standing clone; drops reaching a wall; a hit on a lying piece; the walk nudge; the clone sliding along a wall. Frame rate and mouse aim were not judged.
- Shallow wounds are a few voxels and hard to see past a metre or two. At default rates a pool grows slowly (a handful of cells every 10 s once the first spray is over) and much of it lands on the lying body. `blood.rate`, `blood.drip` and `blood.min_rate` are the levers.
- Walked into, the clone looks pushed: it backs away at up to 1.6 m/s while the blocker holds you 0.5 m off. A lying body's blocker is still the cylinder at the hips, so you can walk into its head and legs (about 0.9 m past it).
- Posture: it can flicker for a frame while a cut is revealed, a support stopped mid-step is lowered rather than tidied, and a crumpled body that loses a piece can drop a few centimetres in one frame. Kneeling and dragging were seen live; sitting reads as crawling and needs the owner's look.
- A piece can come to rest under the clone's feet, where a walk cannot nudge it. A wound's age is the browser's, so another browser sees old wounds as old.
- Parked: per-frame matrix allocations in the pieces code; the pose decoder is written twice (`pieces.js`, `cut.js`); the client accepts a frozen pose of any odd length; items use a denser contact set than pieces; `main.js` (about 1200 lines), `motion.js` (about 1290) and `strike.rs` (about 6300) are large.
- The browser tab that crashed several times during stage 2A strikes is still unexplained.

### Moved to the next pieces of stage 2B and later

- **2B-2:** the other five weapons; a weapon rack on the wall to choose from (owner); bruising and reddening skin from blows, blackening under blunt ones (owner). **2B-3:** visible eyes and blindness when they are damaged (owner). **2B-4:** an overhead fixed camera with screen-relative WASD, aiming by hovering the cursor over the body with the same glow (owner).
- **Stages 3–4:** the clone attacks; the player is impaired and can be wounded; blood loss weakening a body, bandages, healing and fire; picking up dropped items; clothing and armor that turn cuts at the cost of blunt trauma (owner); weapons and armor with materials that dent, pierce and break, and items that can be damaged; punching-bag conditions.
