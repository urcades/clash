# Voxel duel arena: design

Date: 2026-11-12. Status: approved by the owner on 2026-11-12.

> **This design covers the early stages only** (the arena, the first strikes, the clone, up to section 32, sheathing). It is not kept up to date past them. Every later project (3E and the buckler, the force model, stats, blood, items as matter, the bow, throwing, the arena, hazards, bodies, creatures, fix-ups) has its own design in `docs/superpowers/specs/`, and `docs/BACKLOG.md` lists the projects and their state. Where they differ from this page, they win. (Retired by the owner, fix-ups call 8, 2026-12-07.)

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

## 17. Amendments made while building stage 2B-2 (2026-11-13)

Stage 2B-2 is five more weapons, the rack and blunt damage (`2026-11-13-stage-2b2-weapons-design.md`). These replace that design and its plan where they differ. **(owner)** marks what the owner asked for; the rest are builder calls and rulings (Q1 to Q34 in the build ledger).

### What was built

- **Blunt damage:** a blunt zone never shears. A blow resolves one depth layer at a time per body: the voxels met within one travel step share the momentum entering the layer, which pays their mean cost and keeps their mean share once. Intact skin and fat are bruised (level 1 to 3, in the voxel's `mark` byte) and split only at `blunt.split` times their crush threshold; other intact tissue is crushed with a dent code (the blow's direction as one of 26 neighbour steps in the voxel's bone frame, in the same byte). Crushed tissue bursts (is removed) at `blunt.burst` times its threshold. Breaks are rows in `breaks` per limb segment (each arm part and hand one; each leg a thigh and a shin). Fully broken stops the part (`part_works`), so the capability rules already in place make the hand drop what it holds and the leg give way.
- **The weapons:** six rows of zones (`arms.rs`). Mace: haft 0 to 520 mm (half thickness 12 mm, area 1900) and head 520 to 700 mm (45 mm, area 1700). Morning star: haft 0 to 660 mm and head 660 to 850 mm (50 mm, area 1850, 3 spikes). Spear (since the owner played it): the weapon's base is the rear hand, held a third of the way up, with 800 mm of butt behind it (`grip_mm`, drawn, no contact); shaft 0 to 1300 mm blunt (15 mm, area 2000) and a pointed piercing head 1300 to 1600 mm (6 mm, area 1900), 2400 mm in all (it was grip 300, shaft 0 to 1800, head 1800 to 2100). Dagger: one pointed edged zone, 280 mm, its point paying `pierce_pm` 590 of `strike.pierce_cost` on soft tissue (bone and armor always ask their full shear; every other zone 1000). Gloves: one soft blunt zone, 110 mm (42 mm, area 300). The sword is one plain edged zone, unchanged. Seed momenta (light/heavy): dagger 80/220 (105/220 until the final review: the dagger is the weakest blade, Q34), spear 80/90, mace 140/785, morning star 160/780, gloves 100/230; sword 88/500 as before. `speed_pm` (the weapon's share of the attacker's running-in bonus, per mille): sword 1000, dagger 200 (500 until the owner's feedback, so a light stab running in stays under bone, Q43), spear 250, mace 250, morning star 250, gloves 150.
- **The rack (owner):** on the wall behind the spawn (z = -12 m): six places 0.6 m apart at 1.2 m, 8 cm off the wall; the bar and the weapons are drawn from the same voxel sets as the hand. A hint, hold E for 0.5 s, `swap rack <place>` or `swap floor <id>`. The swap is one transaction on the server (`rack.rs`).
- **What lives where:** fold3 holds the weapons' zones and rows, `items` (every weapon and its place), `holds`, `breaks`, and the mark byte. The browser holds the models, the swings (the sword's, mace's and morning star's are the sword's keys re-timed; the fists' are keys found by `swing-keys.mjs`; the spear's thrusts and the dagger's stabs are paths of the palm with the weapon held one way, the arm solved along them, since the owner played it), the bruise colours (level 1 `[120,80,140]` mixed 0.5, level 2 `[95,40,85]` 0.7, level 3 `[45,25,55]` 0.85), the dents (a crushed voxel pushed 5/16 voxel along its dent; skin over crushed flesh 3/16 inward and darkened 0.85), the break hinges (eight at most, a pendulum from the break row), the rack and the hint.

### Where the build differs from the design or the plan

- **Zone and contact come from geometry:** the zone met at its place along the weapon gives the kind. A pointed zone pierces only when the weapon thrusts there (point travel within `strike.thrust_cos` of its axis, and the voxel within the zone's half thickness plus half a voxel of the axis). A piercing zone swung across is blunt with its own area (Q4), so a spear head swept sideways bruises.
- **Absorb rules under blunt blows:** crushed tissue absorbs half as much (keeps `1000 - absorb_pm/2`) so repeated blows reach deeper (Q20); skin or fat bruised to level n keeps `1000 - absorb_pm x (4-n)/4` (Q21). **A heavy enough blow bursts fresh flesh** in the same blow at `blunt.burst` times its threshold (Q7); the plan's burst needed a prior crush and could never happen in one blow. A soft zone never bursts, splits or spikes.
- **Spikes** drive a skin voxel and up to two more along the blow at the piercing cost, never on a soft zone, and stop at bone (Q14).
- **Puncture class:** a wound whose removed blood-carrying voxels were mostly pierced bleeds one class higher.
- **What holds a limb on (changes 2B-1's rule, Q15a, Q24, Q31):** structural voxels are intact non-skin, non-fat tissue and crushed muscle. Intact skin and fat count only in a row where nothing has been taken away (the row still has every voxel it had at spawn); they hold within a part, and across parts only at a joint (a rig parent and child, the child's voxel in its two rows nearest the joint). Skin and fat never make a group: a group counts only if it has a non-skin voxel that conducts through non-skin neighbours alone. So a limb crushed inside whole skin hangs, and the arm resting against the flank does not hold the flank. The attachment walk now runs when a strike crushed or removed anything on a body (Q11).
- **One difference to sword severing (Q18):** torso skin voxels no longer leave with a severed upper arm. Two pinned sword freeings of the upper arm free 292 and 364 voxels, where they freed 293 and 368. The carve itself (what a sword removes and crushes) is unchanged and pinned by `a_sword_strike_is_unchanged`. Of 1584 reviewer strikes, 1500 free exactly what the old code freed, 84 keep a few skin voxels more, none frees more.
- **Breaks (Q10, Q28):** from the proximal-most bone row that still has bone, flood intact bone through all 26 neighbours; fully broken when bone remains beyond the farthest row reached (y = that row), or all bone of the nearest row is crushed. A stump (nothing beyond the cut) is never broken. Cracked (level 1) = some row keeps at most `break.partly` of its spawn bone intact, so half of a 2-voxel row counts; the outermost row of a stump is not counted. Arm bones are 1 to 2 voxels a row, so a crack is often all or nothing.
- **`speed_pm` is new (Q25):** the plan had no per-weapon speed share. Starting momentum is `base x roll + max(speed, 0) x strike.speed_gain/1000 x speed_pm/1000`, then the charge; at 1000 the sword's arithmetic is exactly the old one. It is a seed value in the weapon row, not a knob, and `arms` carries it. The shares are the largest round values that keep every row holding at 8 m/s.
- **Death (Q13, Q26, Q27; split after the owner played it, Q42):** the brain is dead when more than 5 % (of 105 voxels) is destroyed (removed, or crushed by a blade or point that stopped in it: a crushed voxel with no dent code), or when less than 27 % is left intact (`brain_sound`; a blunt blow's crush counts only here, with what is removed). The heart counts what is present, intact or crushed: dead when more than 10 % (of 44) is removed. A punch or a mace blow through the ribs crushes the heart and does not kill; a blade or point through it does. Conscious also needs half the brain. A body that is not alive cannot grasp or stand, so it lets go of its weapon.
- **Items and the swap:** every weapon is an item with a home place (the clone's sword has none); `holds` names item ids. A swap gives up everything held, each item to its own home place, and a homeless weapon is put on the floor, 0.35 m ahead of the feet when that is 0.6 m clear of every wall, else the first of 0.8 m behind, to the left and to the right that is 0.5 m clear of every wall (`rack.js` `dropAt`), and is not offered back at once. The server also refuses a swap until the last strike has recovered, over 4 a second, and for a hand that cannot grasp. A one-handed weapon is in hand 1; the spear and the gloves are on both hands; worn gloves are never dropped and go home only when both hands are gone. The rack never shows a weapon the hands hold, whatever order the frames arrive in.
- **The spear in the hand (Q9; rebuilt after the owner played it, below):** the lead hand holds where the shaft passes its own spot in front of the lower chest, so the shaft slides through it; it lets go partway through the thrust and returns in recovery. The aimed spot is where the point is at mid-thrust for the current charge, from the row. The server finds every thrust at least 0.926 along the shaft (so it pierces). The spear has no sweeps (owner).
- **Fists:** one set of keys on the right arm, thrown mirrored by the left; light is the left fist, heavy the right. The strike line carries the fist's wrist and knuckle point.
- **Reticle and contact test the server's box (Q6; final review I5):** every weapon but the sword is tested as the server tests it: the weapon segment against each voxel's cube grown by voxel/2 + that zone's half thickness, in the voxel's bone frame, with the server's choice of zone and, for a thrust the axis rule for a piercing or pointed zone (`Cut.meetZone`), judged per sample as the server judges it since the owner played it (`Cut.markThrust`, `Cut.thrustAt`: the point's travel within `strike.thrust_cos` of the axis); swung across, a pointed zone meets by its cube alone; the old sphere (x sqrt 3, up to 40 mm too generous for a mace head) is only the cull. The trigger, the reveal, the contact span, the preview and where a blunt head lands all use it, so a low mace sweep at 1 m that the server would miss neither glows nor strikes. The sword keeps its pinned sphere. When the active stage ends between two frames, its last stretch is tested too (not for the sword).
- **A thrust or a punch starts outside the skin (final review I2):** a spear thrust, a dagger stab (thrusting at its first sample), or a punch whose head is already inside a body on the first active frame sends one sample before the real ones, backed along the weapon's axis until the head meets nothing, then 40 mm more (`Cut.fromSkin`). The reticle draws the path thin and dim with a small "too close" and no ring when only a shaft or haft can touch (`Cut.tooClose`): the spear at 1.6 m bruises with its shaft.
- **A punch carries through (final review I3):** the strike path for the fists goes on 0.10 m past the end of the active stage along the punch's final direction (3 more samples, the span longer by as many sample intervals; the drawn punch is unchanged), so a cross that touches late in its stroke still delivers its blow. The reticle's ring for fists needs 0.03 m of stroke and carry left after the touch, which every touch within the stroke now has.
- **A fist never crushes the brain (server, Q33):** under a soft zone a brain voxel takes the blow as tissue below its threshold and stays intact; a punch to the head bruises and can break bone but cannot kill by crushed brain.
- **The kink at a break:** a fixed 25 degrees at the break, folding away from the striker (the way the blow travelled), so a break shows on a clone whose limp arm hangs straight (Q30). A piece cut from a hanging limb leaves where it was drawn (a snapshot of the hinges is taken per strike).
- **Paint on a weapon** only when the strike's reply removed something (Q29): a bruise is not blood. Weapon paint waits by strike id, and a late reply still paints.
- **Not built as designed:** a chest with broken ribs caved over the break (only the dents and bruise show); rib and skull breaks have no rows.

### Calibration as measured (standing still, rolls 850 / 1000 / 1150)

Calibrated standing still (Q25), not at a run: a first calibration at 6 to 8.6 m/s let a bonus of +60 to +86 units swamp the light weapons. All 19 rows below hold at all three rolls (asserted by `weapons_on_the_real_body`; the first 17 were the plan's, the last two guard against one-hit kills). They also hold running in at 8 m/s, which `weapons_scan` reports and does not assert.

| weapon, attack | target | outcome |
|---|---|---|
| mace light click | upper arm | bruise 1; no bone crushed |
| mace heavy click | upper arm | bruise 3; 8 to 23 muscle crushed; no break; nothing freed |
| morning star heavy click | upper arm | bruise 3; 11 to 29 muscle crushed; 3 spike holes, 8 removed; 1 wound |
| mace heavy full | upper arm | fully broken, cannot grasp, not freed |
| mace heavy full | wrist | hand freed, flung 4.4 to 6.0 m/s |
| mace heavy full | shin | fully broken, cannot stand, not freed |
| mace heavy full | head | dead, brain intact 9 to 14 of 105, no skull skin removed (front) |
| spear light click | chest | tunnel 3 deep, stops before bone, no organ |
| spear heavy full | chest | 12 removed, heart or lung hit (5), spurt, within 3 x 3 |
| spear heavy full | head | dead (7 brain voxels removed) |
| spear light click, heavy full (shaft, 600 mm from the hands) | chest | bruise at most 1, nothing crushed |
| dagger light click slash | upper arm | skin at every roll, muscle at 1000 and 1150, never bone (retargeted, Q34; since the owner played it the dagger only stabs, so this row is no longer reached in play: an edge meets only in a hook-stab's arc) |
| dagger heavy full stab | upper chest (where a real stab lands, 1.42 m) | a spurt with lung or heart removed, or 8 or more muscle on a narrow line; nothing freed; alive at 850 (retargeted from the neck, which a real stab cannot reach, Q34) |
| gloves light click | jaw | bruise 1, nothing crushed |
| gloves heavy full | ribs | 11 to 17 rib bone crushed, skin and fat whole |
| gloves heavy full | forearm | fully broken, nothing freed, skin whole |
| gloves heavy full | sternum | alive, heart crushed 38 to 44 of 44, nothing removed |
| mace heavy click | upper arm against the flank | alive (heart crushed 16 of 44) |

Mace heavy clicks at the upper arm (2000 simulated sequences of 6, rolls uniform over 850 to 1150): broken by click 1 / 2 / 3 / 4 / 5 / 6 = 0 / 51 / 75 / 89 / 95 / 97 %, never freed. Forearm: 43 / 82 / 95 / 99 / 99.5 / 99.9 %. At roll 1000 both break at the second click.

Strikes a second, click and full charge (900 ms hold included), and starting momentum at roll 1000 standing still, click / full:
- broadsword light 1.67 / 0.67, 88 / 220; heavy 0.91 / 0.50, 500 / 1250. Dagger light 2.44 / 0.76, 80 / 200; heavy 1.35 / 0.61, 220 / 550.
- Spear light 1.43 / 0.62, 80 / 200; heavy 0.83 / 0.48, 90 / 225. Mace light 1.28 / 0.60, 140 / 350; heavy 0.75 / 0.45, 785 / 1962.
- Morning star light 1.15 / 0.56, 160 / 400; heavy 0.68 / 0.42, 780 / 1950. Gloves light 2.63 / 0.78, 100 / 250; heavy 1.61 / 0.66, 230 / 575.

### Stored data

- `FORMAT_VERSION` is 27 (it was 16; 24 at the final review, then the spear's mid-shaft row, the dagger's `pierce_pm` and its `speed_pm` 200 after the owner played it) and `SCHEMA_VERSION` is 10 (it was 4; 8 at the final review, then `brain_sound` and the blade-crushed brain). New tables: `items`, `breaks`. Changed: `weapons` (grip, length, hands, `speed_pm`, a list of zones, each with `pierce_pm`), `holds` (the value is an item id), the voxel row (the `mark` byte). New views: `organ_ok`, `brain_sound`; `part_works` gained a break gate; alive, conscious, grasp and stand now follow `organ_ok`. 52 knobs (11 new: `strike.thrust_cos`, `strike.pierce_cost`, `blunt.*` 6, `break.partly`, `cam.down_forward`, `cam.down_drop`). New frames `rack`, `breaks`, `swap` message; voxel records are 7 bytes.

### Known and left

- **Morning star frees a forearm with one click** on the upper arm's elbow-end row at high rolls (about 18 % of rolls there, from about 1091). Its spikes take the joint rows' skin and nerve and the bone behind is crushed. Pinned in the tests as the one exception to "a click frees no limb". At roll 1150 repeated morning-star clicks free the forearm; at 850 and 1000 they never break an arm.
- **The thigh never cracks under mace clicks** (6 clicks, every roll). **A charged cross breaks a thigh or an upper arm outright** on the first blow: the ribs row would fail at low rolls if the gloves were weakened. **A charged mace to the side of the head** knocks off a skull cap (131 to 140 voxels at rolls 1000 and 1150; at 850 two skull skin voxels and a small piece; the clone is dead in every case); from the front it removes no skull skin.
- **Thin margins** (momentum window around the seed): the mace wrist at roll 850 holds from 1000 per mille of the seed momentum and fails at 975; the mace shin at roll 1150 holds up to 1025. They share one window set by `blunt.burst` (2700 moves 2.5 % between them). Mace click at 850: 7.5 %; morning star click at 850: 2.5 %.
- A gloves blow on skin another weapon already crushed can let crumbs or a hand go through the attachment walk. A slanted stump can read cracked (level 1); the client may draw it. Bruise levels 2 and 3 are only 40 units apart. An i64 overflow in `settle` at absurd momentum is unfixed.
- **The server hit-tests a dangling limb where it would be unbroken**; the browser tests the hanging one, so a blade through a dangling forearm can strike and miss.
- **Dagger reach** is 0.73 to 0.92 m from the body's centre with its stabs (0.65 to 0.82 m with the sword's swings before): it hits a standing clone, but a clone backing away at 1.6 m/s can step out of reach (`clone.evade` 0 stops the retreat). **The hammer fist** is aimed at the target's world height from a jump and connects up to about 0.5 m of foot height; a hook always sweeps inward from its own fist's side. The hold E facing uses the camera's yaw, which leads the body a little in third person.
- **A mace heavy click to the head no longer kills** (7a78b92: the owner reversed it, "Only when charged"): the 27 %-intact rule replaced counting crushed brain as lost. **A 60 % light sword cut into the neck no longer takes the head off** (whole skin and two muscle voxels hold it, under the whole-row-skin rule Q15a/Q31; 14 of the 2592 grid cases; the clone lives, paralysed). **Skull pieces come off under a charged mace from the front** as well as the side (at rolls of 1000 and up). **Marks from different weapons** are distinguishable at 2.5 m but not at 5 m.
- **Weapon stains are lost on reload**, and are kept per weapon type, not per item (the clone's dropped sword wears the player's broadsword stains). **The clone never changes weapon** and holds no spear or gloves. A spear used with a dead left arm differs only visually.
- **Sizes:** `strike.rs` 12,507 lines (most of it tests and scan harnesses), `attack.js` 2,173, `main.js` 1,608, `cut.js` 847, `motion.js` 1,372 (it was untouched).
- **For the owner to judge by eye:** the spear and dagger points listed under "After the owner played it" below; the dent depth (crack lines up to 3/16 voxel between pushed and unpushed cubes) and the level-1 bruise colour; the curled fingers reading as a slab; the guarding fist staying within 0.12 m of its guard in the body's frame (0.093 m measured); the straight arriving about 45 % downward; the forearm breaking on the first mace click 4 times in 10; the blunt heavy slash following through past its last key (sigma 1.49 against 1.4); shoulder scatter at a 90 degree raise (it predates this piece).

### After the owner played it (2026-11-13)

The owner played the six weapons in first person and asked for four changes, then ruled on a fifth:

- **The spear:** the rear hand was "gripping the very end of the spear as though it were a sword", and there was "visually no difference from it being charged and it being thrust". Built: the rear hand is the weapon's base, a third of the way up (the row: grip 800 of butt behind it, 1600 ahead, shaft 0 to 1300, head 1300 to 1600). Every thrust is one straight path of the rear palm with the shaft held one way, the arm solved along it from reference arms (`swing-keys.mjs spear-refs`); low, level and high paths are blended for the aim, the body crouching for a low aim. The windup draws back a little; held, the draw deepens with the charge (the rear hand back past the hip, the waist wound and leaning back, the shaft's axis still); let go, it drives to full extension. Point travel, light thrust aimed level: 0.44 / 0.65 / 0.86 m uncharged / half / full (heavy 0.51 / 0.69 / 0.86; jabs to 0.69, the plunge to 0.62), always ending in the same place. The point now ends 1.92 m out (it was 2.56 m). The guard is 24 degrees up. Aimed low, the deepest draw is held back so the lead hand keeps the shaft.
- **The dagger:** "feeble ... no one would attack with a dagger using the same swing a sword uses. it should be stabbier, more thrust-oriented damage with greater ability to pierce". Built: its own style (a single pointed edged zone under 400 mm) whose every attack is a stab along the blade: stab, lunge, hook-stab right and left (the point comes round from that side, then drives in), draw-stab, plunge. Reach 0.73 to 0.92 m; the aimed spot runs from the knee to the face (0.47 to 1.55 m) at about 0.6 m. On the server its point passes soft tissue at `pierce_pm` 590 of the pierce cost; bone always asks its full shear (Q43), and with `speed_pm` 200 a light stab stops at bone, standing or running in, while a heavy stab passes the ribs.
- **The gloves:** "a weird vertical strap that doesn't make sense to me, they should maybe come off more like large rounded punching gloves". Built: a boxing glove drawn on each hand (a ball of saddle-brown leather about 150 mm across with a cream cuff, browser bodies 102 and 103), the wearer's hands hidden; the rack shows the pair; the strike segment lies inside the glove.
- **The camera:** "when i look down, the camera position means that I mostly see my own body take up the screen". Built: in first person the eye leans forward and down as the pitch drops (`cam.down_forward` 0.25 m, `cam.down_drop` 0.05 m at 60 degrees, eased; 0.05 m forward with the gloves on, so the eye stays behind the guard), and the player's own head, neck, torso and hips are not drawn.
- **A mace click to the head (the owner: "Only when charged"):** the brain rule was split (7a78b92, then Q42): dead when more than 5 % is destroyed (removed, or crushed by a blade or point), or when less than 27 % is left intact (blunt crushing). A mace click to the head, light or heavy, leaves the clone alive at every roll (a heavy click from the side at roll 1150 crushes 56 to 62 and leaves it alive but unconscious); a heavy full charge kills at every roll; a sword that stops in the brain kills as before.

Known and left from the review, for the owner to judge by eye:
- The spear leans 28 degrees in at full extension, which reads as bending at the waist. The lead hand lets go partway through the thrust (about 40 to 75 % of the stroke aimed level, earlier aimed low).
- The dagger's level stab rises about 23 degrees into the chest; the blade is small in side views. A hook-stab sweeps an arc before it drives in, and there it meets as an edge (the client now judges it per sample as the server does).
- The gloves are large on screen looking down, and the forearm's narrow end shows as a skin stub at the cuff.
- A half-charged mace to the face at an unlucky roll leaves the clone alive but unconscious.

### What is next

- **Remaining pieces of stage 2B:** 2B-3 eyes and blindness when they are damaged (owner); 2B-4 an overhead fixed camera with screen-relative WASD, aiming by hovering the cursor over the body with the same glow (owner).
- **Later stages:** the clone fights back, parrying and deflecting (the spear's thrust is built to be knocked off line), bleeding with consequences, armor that dents (the dent direction is the hook) and weapons that take damage.
- **The owner's later request:** projectile weapons, a bow and arrows and thrown knives.

## 18. The overhead camera (stage 2B-4, 2026-11-13)

The owner's 2B-4 has its own design, `docs/superpowers/specs/2026-11-13-overhead-camera-design.md` ("the overhead design" below), and plan, `docs/superpowers/plans/2026-11-13-overhead-camera.md`. This section records what was built against it, the figures measured, and what is known and left. The client does it all; the server only seeds the tuning values.

### What was built, by section of the overhead design

- **3, the view:** a fixed camera south of the look-at point, 50° below level, a 30° field of view, 22 m back (`over_dist`; the plan's 34 m drew the character 68 px tall at 1080, against the asked tenth of the screen). The look-at point is the feet at 1 m, eased at 8/s. It leans toward the cursor by 15 % of the cursor's offset from the feet as seen through the camera with no lean (`Overhead.LEAN_SHARE`), at most 1 m. Going by the camera with no lean stops the lean chasing a still cursor; the share stops the scene sliding under a moving one. A wall between the camera and the look-at point is not drawn, nor the rack if it hangs on that wall; in practice that is the south wall only. The camera is not clamped to the arena.
- **4, switching:** `V` cycles first, third, overhead, first. The view's name shows top centre for 1.5 s after each change (not on load). In overhead the pointer lock is let go, the cursor is a crosshair, it is tracked in canvas CSS pixels, and clicks (and F/G) attack without the lock. Entering overhead keeps the heading. Leaving it, the look is the body's heading, level. `input.third` is unchanged for its readers.
- **5, moving and facing:** WASD moves in screen directions (yaw 0). The cursor's floor point, or the hovered part's, gives a yaw. A point within 0.2 m of the feet gives none, and the body keeps its yaw. The body turns toward that yaw at up to 540°/s. The look leads through the waist, whose share of the look yaw is 0.5 in overhead (`over_waist`) and 0.3 elsewhere as before.
- **6, aiming:** picking uses the parts' screen boxes. For each part with voxels, its centre and up to 8 extreme voxels are projected as the HUD projects. The box is grown by 12 px, the nearest centre wins, and a tie (within 0.5 px) goes to the part nearer the camera. The previous hover is held while it is still a candidate, unless another centre is more than 4 px nearer (`Overhead.HOLD_PX`). A loose piece is one target. Parts are rebuilt from the present voxels every frame, so a part cut away is gone. A click aims the swing at the hovered part's middle height above the feet (`Attack.aimPitch`, each style inverted within its limits), or level at chest height (1.3 m) with nothing hovered. While a charge is held the aim follows the hover. A swing begun in one view keeps its aim through a change of view. Per style:
  - the blade's slash: its real path, standing, where the weapon crosses the line through the aimed spot 1 m ahead, tabled every 0.05 rad;
  - the other blade swings: the rule `SLASH_LEVEL + AIM_AHEAD·tan(pitch)`. A blade stab or lunge is held to the pitches its turn accepts. The chop's pitch is held to ±20°;
  - spear and dagger: their `strokeSpot`;
  - fists: their `fistAim` spot.
  The swing then runs unchanged, so the same position, yaw, pitch, variant and charge send the same strike line from either view (tested through the helpers `main.js` itself calls, `Overhead.beginSwing` and `heldAim`).
- **7, what is shown:** the hovered part is tinted on its body. A per-body uniform (the part, or −1 for a whole loose piece, and a colour and amount) mixes those voxels' lit colour toward warm white-yellow (amount 0.7) when this frame's aim preview meets that body, and 40 % of that toward pale grey when it does not or is too close. Bodies without a tint take the shader's old path, so first and third person are unchanged. The aim preview's voxel glow is kept. The swing's path is drawn from above (dashed and dim with no contact; a thrust's short path is a ring), the mace's head disc is kept, the centre dot and contact ring are not drawn, and the charge ring is at the cursor (screen centre while the cursor is unknown).
- **8, choosing the swing:** the keys are read in the body's frame, with ties near a diagonal holding the last pick (`snapAxes`). The rack's facing test and where a dropped weapon lands use the body's yaw in overhead and the camera's yaw elsewhere, as before.

### Stored data

`FORMAT_VERSION` is 29 (it was 27). 60 knobs (8 new: `cam.over_pitch_deg` 50°, `cam.over_fov_deg` 30°, `cam.over_dist` 22 m, `cam.over_follow` 8/s, `cam.over_lean` 1 m, `cam.over_turn` 540°/s, `cam.over_pick_px` 12 px, `cam.over_waist` 0.5). No schema change.

### Figures measured

- **Character height:** a 1.8 m segment is 105 px on a 1080 px view at the seeds. The whole sculpted body (with its depth seen at 50°) spans about 121 px at 1080 in the browser.
- **Waist twist:** at 90° of cursor offset the waist takes 0.5 × 90° = 45°, held at the rig's 35°. At 60° it takes 30° (18° with the old share). At 540°/s a large offset lasts at most about 0.17 s.
- **Picking cost:** parts plus pick over the real clone (8614 voxels) and 20 pieces (16614 voxels): 0.21 ms a frame.
- **The lean:** a player keeping the cursor on a part about 3 m away sees the cursor come within 2 px of where it rests in 19 frames at 60 Hz. The scene moves 34 px; with the old 1:1 lean it moved 63 to 94 px and took 27 to 29 frames. A part far enough for the lean to reach 1 m settles at the follow ease's pace, about 25 frames.
- **The tint:** a torso pixel goes from (199, 165, 134) to (238, 219, 151) when it is in reach, and a forearm pixel from (232, 192, 157) to (232, 204, 178) when it is out of reach.
- **Frame time** (the frame's JS plus `gl.finish`, the in-app browser, 1280 × 720 at device pixel ratio 2, the clone and no loose pieces): median 1.4 ms in overhead against 1.2 ms in first person.
- **The aim against the real path** (worst miss inside each style's limits, at 0.3, 0.6, 0.9, 1.3 and 1.7 m): sword and mace slash 3 mm (the rule alone was 121 mm at 0.3 m), sword stab 19 mm, spear 0, dagger 5 mm, gloves jab 12 mm.

### Known and left

- A slash aimed at a far limb meets the nearer limb first, as in first person. The clone's left arm hangs in front of its left thigh, on the blade's entry side.
- The dagger (highest aim 1.55 m) and the fists (1.65 m) cannot reach the middle of a standing head (1.67 m) by their styles' existing limits: they aim at the limit, and the dagger cuts head and upper torso together.
- Small parts drawn on top of each other (a forearm, its hand and fingers project within 1.5 px of each other) are kept from flickering by the 4 px hold. Moving onto another of them needs its centre clearly nearer.
- The lean is a share (0.15) of the cursor's offset. It is a constant, not a knob, and the owner may want it moved.
- The slash's aim table is measured with the body standing at rest. Walking or crouching moves the real pass a little. The table costs about 8 to 18 ms once per weapon row, kind and variant, on the first hover.
- The sweep and the backhand pass 0.1 to 0.26 m beside the aimed line, so they keep the rule.
- The tint out of reach is faint on pale skin.

## 19. Eyes and blindness (stage 2B-3, 2026-11-13)

The last piece of stage 2B has its own design, `docs/superpowers/specs/2026-11-13-eyes-and-blindness-design.md` ("the eyes design" below), and plan, `docs/superpowers/plans/2026-11-13-eyes-and-blindness.md`. This section records what was built against it, the figures measured, the heavier blood built alongside at the owner's request, what is recorded for the stage where the clone fights, and what is left for the owner to judge by eye.

### What was built, by section of the eyes design

- **3, the eyes on the body:** two tissues, `EyeLeft` (wire byte 10) and `EyeRight` (11), after `Armor`. Each eye is a row of two voxels in the head's face at eye height, one voxel deep, in place of the skin there: the left eye at head cells (1,6,5) and (2,6,5), the right at (−1,6,5) and (−2,6,5). The body's left is +x in the rig's frame, so the left eye is on the viewer's right when facing the body. They are drawn a darker shade of the skin (142, 112, 90; about 64 % of the skin's colour), after the owner found the first black 2 × 2 eyes read as sunglasses. Behind each eye the skull is opened: 3 bone voxels per eye become fat (for the left, (1,6,4), (2,6,4) and (2,6,3)), so a point through the eye is not stopped by bone. Eye material: Fat's cut and pierce, Skin's absorb. An intact eye is not a wound (no sore tint, no "over crushed" look). Eyes are never structural (they hold nothing on); a loose head keeps its eye voxels and has no sight.
- **4, losing an eye:** lost when fewer than `EYE_KEEP_PM` = 500 ‰ of the eye's spawn voxels are intact (crushed does not count as intact): one of two left is still had, both gone is lost. Having each eye is a capability bit, `EYE_LEFT` = 6 and `EYE_RIGHT` = 7, filling the `u8`; fully capable is 255. The bits do not depend on being alive or conscious (the browser combines them). Swollen shut: the strike notes, per body and eye, the bruise level (1 to 3) the blow's momentum gives at any skin voxel beside an intact eye voxel, or at an intact eye voxel the blow does not crush; in the same transaction (`swell`) an eye still had is shut until `max(existing, now + sight.shut_<level>_ms)`, and an eye no longer had loses any deadline. A soft zone (the gloves) never crushes an eye: where a hard zone would have, it shuts it for the level its momentum gives skin (at least 1). The table is `shut: Table<(BodyId, u8), u64>` (eye 0 left, 1 right; a deadline in server milliseconds), cleared by reset and by removing a body. The `eyes` frame is `eyes\n` then `<body> <left_ms> <right_ms>` per body with a row, the milliseconds left at send (0 open, a past deadline sent as 0); it follows `caps` on connect and is re-sent whenever `shut` changes. The browser stores deadlines on its own clock (`Sight.onEyes`) and blindness fades from 1 to 0 over the last `sight.clear_ms`. An eye sees when it is had, not shut, and the body is conscious and alive.
- **5, the ruined view:** `game/client/sight.js`. The blind side is the vertical plane through the head along the way the head faces (third person and overhead, from the head bone), or through the eye along the camera's yaw in first person, so there the edge is the screen's centre line. A point's murk is `mix(right, left, smoothstep(−sin 6°, sin 6°, s))`, with `s` the sine of its bearing off the facing. The murk colour is `[0.10, 0.105, 0.115] × (1 + keep × (4·lum − 1))` with keep 0.12, mixed in by the murk amount, so it never reaches black. The arithmetic is written once in a syntax valid in both GLSL and JS; the shaders' `murkAmount` and the tests' evaluator are generated from it. It applies in the voxel program (bodies, weapons, rack, gloves, pieces, items), the blood drops and the arena (paint included); the preview glow and the floor path fade by it; while blind a full-screen sky pass murks the sky where a ray from the camera meets the floor or the far distance on the blind side. The HUD is a separate 2D canvas, never murked; its swing path, contact ring and head disc fade where the eyes do not see. With both eyes seeing `Sight.frame` is null, the murk uniforms are zero, no sky pass runs, and every program returns exactly its old colour.
- **6, noise and outlines:** `game/client/noise.js`. A noise is a point, a reach and a time. Its ring travels along the floor at `sight.ring_speed` (horizontal distance, so it lights everything above the floor it crosses); a point is lit from when the ring reaches it, fading linearly over `sight.outline_ms`, times `1 − d / reach × 0.5`, and nothing beyond the reach is lit. In the voxel, drop and arena programs, inside the murk, `a × sight.outline × edge × (the brightest of the live noises)` of a pale colour (0.80, 0.86, 0.90) is added. For a cube, `edge` is 1 within 12 % of a face's border (from the cube's own corner coordinates, one varying, antialiased by the screen derivative) and 0 inside it, so every exposed voxel face shows its outline; for the arena it is the floor's 1 m grid lines, the walls' top, foot and corners, about 1.5 px wide. The shader's `noiseLit` and `Noise.lit` are generated from one list of steps. Eight slots in a uniform array, times sent relative to the frame's own time (the origin rolls every frame, so the floats stay small however long the page runs); a noise is dropped when its ring has passed its reach and its fade has ended, the oldest first past eight. One function in `main.js`, `noiseAt(kind, pos, reach)`, records them, only while an eye of the player's does not see:
  - a footfall of the player or the clone, 2 m: a foot's landing count (`f.lands`) rising, at the foot;
  - a swing beginning, 2.5 m, at the player's right hand;
  - a blow landing, 8 m × (1 + 0.5 × charge) × 1.25 for a blunt head, when its `struck` reply arrives, at the weapon's head (its last zone's middle) at the strike's first contact sample;
  - a piece or dropped weapon first touching the floor, 5 m (`Pieces.step` returns them);
  - the clone going down (its `down` rising edge), 5 m;
  - a rack swap asked for, 2 m.
  The clone does not swing yet, so it makes no swing noise.
- **7, trying it:** `[` and `]` send `eye left` / `eye right`, which cycle the sender's own eye (the player's): seeing → shut (`sight.shut_3_ms`) → gone (its voxels removed, a wound of their size opened, the deadline cleared) → seeing (its spawn voxels put back intact, the wound there removed). At most 4 a second. Reset restores both bodies' eyes and clears every deadline. The clone's list shows `left eye shut`, `right eye lost`, or `blind` when both are lost; its eye lines and its caps wait together for the cut's reveal.

### Stored data

`FORMAT_VERSION` is 32 (it was 29: 30 for the eye tissues, 31 for the eyes as a row of two, 32 for the `shut` table). `SCHEMA_VERSION` is 11 (it was 10: the eye capability bits). 69 knobs (9 new, `sight.*`: `shut_1_ms` 3000, `shut_2_ms` 5500, `shut_3_ms` 8000 (plain milliseconds, read by the server), `clear_ms` 1000 ms, `murk_keep` 0.12, `blend_deg` 6°, `ring_speed` 12 m/s, `outline_ms` 1000 ms, `outline` 0.7; the browser reads all nine). The eye message and frame add nothing else to the store.

### Figures measured

- **The head:** 502 voxels before and after. Before: skin 221, muscle 41, bone 130, nerve 5, brain 105. After: skin 217, fat 6, muscle 41, bone 124, nerve 5, brain 105, left eye 2, right eye 2.
- **Blows to an eye** (`eye_strike_table`, the real clone standing still, rolls 850, 1000 and 1150; identical across rolls unless said):
  - dagger light, heavy and heavy-full stab into the left eye: the eye's inner voxel removed, 6 brain voxels removed, dead. The spear's thrusts the same.
  - broadsword light slash across both eyes: both eyes removed (2 + 2), 1 to 4 brain voxels removed by how deep the tip goes (20 or 40 mm in), alive and conscious.
  - mace light click across or into the left eye: both eyes shut 3000 ms. Mace heavy click across: both eyes crushed (lost, not shut), alive and conscious.
  - gloves: no glove blow at any charge or roll crushes an eye; one that reaches an eye or the skin beside it shuts it, nearly always for 3000 ms (the bruise thresholds 560 and 600 are rarely reached by a fist): 5500 ms for a heavy full blow at roll 1150, 8000 ms only on skin already bruised. The rest of the head fares exactly as it did before the gloves' eye rule (checked over 36 glove head blows; the 12 front ones are pinned by a test).
  - a lethal full mace or morning-star blow to the back of the head: the front of the skull and face (141 to 171 voxels) comes off as a piece at every roll for the morning star and at 850 and 1000 for the mace (at 1150 the mace already freed a 117-voxel piece before the eyes). The opened orbits are the cause: with the same eyes and the orbits left as bone the result equals the body before the eyes. The clone is already dead in every such row.
- **The sword's pin:** `a_sword_strike_is_unchanged` passes. Its field 7 (a fingerprint of the removed voxels' tissue bytes) was re-recorded for the new tissues, and the same strikes folded back to the old tissues (eyes as skin, orbit fat as bone) are asserted equal to the old values, so the strike itself is proven unchanged. `sword-paths.json` and `sword-contact.json` are unchanged.
- **The view with both eyes seeing:** the whole canvas's pixels (954 × 772, hashed after 120 frames of a fake 16 ms clock from the spawn pose) are identical before and after the murk and again before and after the outlines, in first person, third person and overhead.
- **Frame time** (the frame's JS plus `gl.finish`, the in-app browser, 954 × 772, first person, mean of 300 frames): 0.27 ms seeing, 0.33 ms blind in both eyes with no noise, 0.33 ms blind with eight noises lighting the view.

### The heavier blood, built alongside

The owner, during the build: "can we up the blood flow? right now I'd like to see more dramatic sprays/spurts/pooling, it's like a drizzle atm". And: "it'd be interesting if walking or moving over existing blood paint marks 'smeared' the paint in the direction movement happens, whether it's on the wall or ground or even on weapons/bodies".

- **Seeds:** `blood.rate` 1 → 3, `blood.fade_ms` 6000 → 14000 ms, `blood.drip` 1.5 → 5 drops/s, `blood.max_drops` 800 → 3000, `blood.min_rate` 4 → 10 drops/s. No bound changed.
- **Gushes:** a fresh spurt or spray bleeds 3 × its rate at first, falling linearly to its own over 250 ms (not for wounds already open on connect). Spurts are thrown at 3.2 m/s (was 2.2), sprays at 6.5 m/s (was 5.0) in a 28° cone (was 22°), and the pulse dips to 0.2 (was 0.35). At most 128 drops are emitted a frame (was 40).
- **Pools:** a landing on a wet floor cell (level 1 or 2) makes it solid; a pool's edge cell newly wetted wets one bare neighbour; a landing on a full wall cell runs down to the first cell with room. Pools cover about twice the area for the same landings (1000 landings at one point: 454 cells wet and 388 solid, against 224 and 197).
- **Smears and prints:** a foot that plants (its landing count moving on) in at least 4 painted cells under its sole (100 × 240 mm, 50 mm ahead of the ankle) smears them along the body's ground velocity, or its facing below 0.2 m/s; each lane of the footprint moves its paint into a thinning streak ahead, lifting at most one level from any cell, and full cells give a level more to the sole, so total paint never grows. The sole then leaves prints on clean floor for 6 steps: level 2 for two, level 1 for two, then level 1 on part of the cells. A boost smears under both feet every 40 mm; a lying clone smears a 0.12 m patch under it as it moves; a piece or dropped weapon touching the floor or a wall smears a 0.04 m patch there; a body within 0.45 m of a wall smears a 0.2 × 0.3 m patch at shoulder height (1.2 m). One smear changes at most 128 cells and all smears and prints at most 1500 a second. The cells are sent as ordinary paint. Smearing paint on bodies and weapons (a blade wiping a body, a limb dragging) was not built.

### Recorded for the stage where the clone fights

Not built now, as the eyes design agreed with the owner:

- A blind clone. The owner: it "would basically be unable to proactively fight, and would need to either swing around wildly or rely on sounds to locate other players". The noise list (`noiseAt`: kind, place, reach, time) is the one place events are made, shaped for the clone's hearing and real audio to read later.
- A half-blind clone (the designer's guess; the owner was unsure): it has a blind side, notices attacks from that side late or not at all, and misjudges distance, so its swings fall short or long more often.

### For the owner to judge by eye

- Any dagger or spear click into an eye kills, through the opened bone.
- A light sword slash across the face takes both eyes.
- A lethal full blow to the back of the head knocks the brow off (the opened bone).
- Any glove blow reaching an eye shuts it; the time follows the blow's strength through the bruise level, which for a fist is nearly always level 1 (3 s). The times are the `sight.shut_*_ms` knobs.
- The murk's darkness: its pixels are about 27 to 36 of 255, and with both eyes gone the clone and its sword barely show between noises (`sight.murk_keep`).
- The outline look and its timings: the voxel-face grid it draws on bodies, the 1 m floor grid and wall edges, the ring speed, the 1 s fade and the reaches. Every exposed voxel face is outlined, so close up a body reads as a fine grid and at a distance as a faint pale fill. A walk's settling steps after the keys are let go (up to about 1.1 s later) still make footfalls.
- The eyes' shade.
- In third person and overhead the blind side's edge is sharp where it crosses the player's own body near the head (the blend is an angle from the head); in first person the soft edge is wide at the horizon and narrow at the feet.
- The centre dot still shows when fully blind.
- The clone's eye lines now appear with the blow's reveal, as its caps do.
- The builder and the reviewers suggest raising `sight.murk_keep` from 0.12 to about 0.2 to 0.25.
- Left as found (ruling E4): one cell on the forehead's midline, head cell (0,6,5), has skin directly over brain with no bone, from before the eyes; and a morning-star click to the head now removes 1 to 2 brain voxels through an eye socket (the clone stays alive and conscious).
- A dagger or spear thrust into an eye takes one of its two voxels, so the eye still counts as had; the clone's list shows only "dead", since every such thrust kills.
- Not seen by eye, only by tests: the blood's opening gush and the wider pools' edge film; smears on walls, by pieces and dropped weapons, by a boost along the floor and by the lying clone. Seen: footprints, the dent a foot leaves in a pool, and the sole reloading.
- Walking through a pool wears it down a level per step on the cells stepped on; at a run (strides of about 2.7 m) a small pool is often caught by one foot only, so the trail of prints comes from that foot; a body near a wall smears a fixed patch at shoulder height, not where a limb touches.
- After a reload the cells a smear lowered are back at their old level while its streaks and prints stay (the server keeps the higher level), so walking through a pool repeatedly and reloading adds blood.
- A loud blow's ring can be cut short: the noise list keeps eight and drops the oldest, so several footfalls from two walking bodies can push out a blow's ring before its fade ends.

## 20. The mortal player (stage 3A-1, 2026-11-13)

Stage 3A has its own design, `docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md` ("the 3A design" below); 3A-1 is the first of its three plans, `docs/superpowers/plans/2026-11-13-stage-3a1-mortal-player.md`. This section records what was built, the stored data and messages it added, the calls made while building it, and what is left for the owner to judge by eye.

### What was built, by section 4 of the 3A design

- **The server lets the player's hands go.** The skip that kept the player's hands from being lost is gone: a hand cut off, or whose arm is broken through or nerve-cut, drops what it held, the player's as the clone's. A body that is not conscious after a strike counts as grasping with neither hand, so a knocked-out or dead body drops its weapon (the clone too). Worn gloves still come off only when both hands are gone.
- **The server refuses a blow a body cannot make,** before the cadence check, reading the committed caps; nothing changes. The refusals, after `strike: `: `body <id> is dead`, `body <id> is unconscious`, `body <id> cannot grasp <weapon>` (a held weapon needs every hand that holds it; a worn one at least one). A dead or unconscious body that held a weapon is refused earlier, as `not holding <weapon>`: the killing (or stunning) strike already made it let go, and holding is checked first. So `is dead` and `is unconscious` are reached only with worn gloves, or by writing the store directly. The browser keeps quiet about these four refusals of the player's own strike (a console warning only; its reply is still taken in order), since they only say it had not yet heard.
- **The killing blow is recorded.** A `deaths` table (`Table<BodyId, Death>`) gets a row, in the strike's own transaction, for each target that was alive before the strike and is not after it (and has no row yet): the attacker, the weapon, attack and variant as the strike named them, the cause, the contact and whether a point went into an eye, and the server time. The cause is `head` when one piece the blow made holds more than half of the head the body had, else `heart` when the heart failed, else `brain`. The contact is the most frequent among the blow's effects on the failed organ's tissue (all its effects on the body for `head`), ties going to piercing, then edged, then blunt. R (removing the bodies) clears the rows.
- **The `death` frame:** `death\n`, then one line per row in body order, `<body> <attacker> <weapon> <attack> <variant> <cause> <contact> <eye 0|1>`, e.g. `1 2 broadsword heavy slash brain edged 0`; bare `death\n` when no body is dead. It is sent on connect after `eyes` and again whenever `deaths` changes. The browser (`Net`) keeps a line only with all eight fields and an eye of 0 or 1.
- **The cause's words** (`Mortal.cause`): `Decapitated by a <weapon>`; a brain: `<Weapon> thrust through the eye`, `Brain pierced by a <weapon>`, `Brain cut by a <weapon>`, `Skull crushed by a <weapon>`; a heart: `Heart pierced by a <weapon>`, `Heart cut by a <weapon>`, `Chest crushed by a <weapon>`; otherwise `Killed by a <weapon>`. The weapon is named `sword`, `morning star` and `punch` for the broadsword, the morning star and the gloves, and by its id otherwise.
- **The player's body acts on its damage** as the clone's does, one implementation for both bodies: its posture from its own caps and what is left of its legs (kneeling, sitting, dragging, crumpled), the root that posture gives (what its bones, wounds, weapon, strike paths, footfalls and smears go by), its fully broken limbs hanging, a piece cut from a hanging limb leaving from where it hung, and a weapon its hand lets go falling from that hand (one a swap puts down still lands at its feet). Off its feet it moves at the clone's posture speeds (kneeling 0.45, sitting 0.3, dragging 0.2 m/s; crumpled 0) with no run, dash or jump; in first person the eye is its head's, the view rolled with the body. A swing is allowed in every posture but crumpled. The player's own condition list is not shown.
- **Dead:** the world stays drawn and is dimmed (black at 0.55 over it), not murked: the renderer and the HUD get no blindness, although a dead body's caps read as blind, so no murk and no noise outlines. Over it, centred, `YOU DIED`, the cause, and `press R`. The body lies crumpled and the camera stays with it. Until the `death` row has come (it and the caps arrive in either order, perhaps a frame apart) the cause line is simply absent, never a wrong one. A reload while dead shows the same screen from the connect frames alone.
- **Unconscious:** the both-eyes murk as it already falls out of `Sight` (an unconscious body sees nothing), with `UNCONSCIOUS — press R` over it.
- **The lock,** while dead or unconscious: movement is the crumpled sample (still), the body does not turn (the camera still looks about), no swing starts, a swing whose strike was not sent (in its windup, held, or not yet met anything) ends unstruck, the swap does nothing (no target, no hint, holding E counts nothing), and the eye keys and the test keys do nothing. R, V and the tuning panel work. A swing whose strike was already sent runs to its end and its reply is consumed in order.
- **A swing that loses what it needs** without the lock (its hand cut off or useless, its weapon let go) also ends unstruck if its strike has not gone (`Mortal.losesSwing`), so no strike the server would refuse is sent; and the swap offers nothing while neither hand can grasp.
- **Falling beside the clone:** while the player is off its feet its head is kept 0.15 m outside the clone's 0.25 m hull, the body eased back along its facing at up to 1.5 m/s, so a player cut down at arm's length falls short of the clone rather than into it. Standing, nothing changes.
- **The clone's death:** when its shown caps go from alive to dead (its caps wait for the player's blow to be revealed, so the notice comes with the reveal), `CLONE DEAD` shows for 1.5 s where the view's name does; whichever of the two began later has the place. Not on connecting to an arena whose clone is already dead. No full-screen text; its condition list says `dead` as before.
- **R** clears the death rows, the lock and the notice in the browser at once; the server's `death\n` follows.
- **The test keys** (a testing aid, until 3A-3 gives the clone its own swing): `K` and `L` make the clone's held weapon strike the player once, light or heavy, through the real strike line (attacker 2, the player as it is posed now the one target): the plain standing variant for the weapon's style, charge 0, from where the clone stands turned to face the player, aimed with the player's look pitch held to −0.6..0.3 rad (level in overhead). `clone.evade` must be 0, or the clone keeps 1.8 m away and the blow falls short. The clone's cadence applies. With the sword, looking up meets the head from about 0.8 m; at 1.0 m and beyond it often passes in front.

### Stored data

`FORMAT_VERSION` is 33 (it was 32: the `deaths` table). `SCHEMA_VERSION` stays 11. No knob was added.

### Calls made while building

- A blow on the player applies when the server's answer arrives (its voxels, caps, wounds, breaks and pieces), until 3A-3 gives the clone a swing whose blade can reveal it; only its wounds and new pieces wait for the player's own running cut, as any do.
- Unconsciousness cannot be produced in play yet: it comes from a blunt blow to the head, and the clone holds only its sword until 3A-3. It was checked by forcing the player's caps in the browser.
- The test strike was first aimed at the player's pose before its root existed (ruling P1); it now goes by the root. Its aim is clamped to −0.6..0.3 rad (ruling P6), since past 0.3 rad up the blade passes over the head.
- Under a speed cap the ground friction's stop speed is the lesser of `sv_stopspeed` and the wished speed, or a capped body stalled at 0.07 m/s (ruling P2); with no cap movement is unchanged.
- The lock drops any swing whose strike has not gone, not only one in its windup or held: a crumpled body's blade could otherwise still meet the clone in its active stage and be refused by the server.
- Fixed on the way: since ef7edd1 (before this stage) `main.js` declared `headAt` twice and did not load in any browser; a test now checks every client file parses.

### Known and left

- With the sword the test keys cut erratically below the knee: the same aim cut a shin once and at the knee in eight later tries. An arm bone broken through by the clone's sword was not produced; the hanging arm was checked by forcing a `breaks` frame.
- The player's posture uses the leg count of the frame before (harmless in play).
- After R on a player that was not hurt the server sends no `caps` frame; the browser shows none, which reads as whole. A `caps` frame showing the clone dead that was already on its way when R was pressed does not raise `CLONE DEAD`: the notice is not given for 1 s after R (no kill is that quick).
- The overhead view's hover aim is worked out as if standing (the feet's height and the standing aim tables), so from the knees or the ground the blow lands lower than the hovered part.
- A reload with the player off its feet or dead puts it straight into its posture, lying forward whichever way it fell, and at the spawn point (0, 0, −4): its place and stance are not stored, unlike the clone's, so its dropped sword and blood stay 7 to 8 m away where it fell.
- Smears are not per body: the lying clone smears the floor where it lies and its feet and wall smears stop when it is down; a lying or crawling player does not smear the floor, still leaves sole prints and still brushes a wall at shoulder height.
- Crawling counts footfalls (the walker's landings go on), so with an eye gone a crawling body makes footstep noises; the clone does the same.
- Design section 6's "the overhead view's hover aiming works from the ground too" is not met (ruling P7): the aim is worked out as if standing. Making it real needs a measured aim table per posture, or a search along the real path at each click.
- A swing whose strike was sent keeps running its cut while locked, its blade read from the crumpled body's hand; it only changes when held changes are revealed, and they flush when the cut ends anyway.

### For the owner to judge by eye

- The crawl speeds (the clone's posture speeds: kneeling 0.45, sitting 0.3, dragging 0.2 m/s).
- The first-person eye when down: from the head bone, rolled with the body; when dead it is about 0.2 m off the floor.
- The dim's strength on the death screen, 0.55.
- The cause wording (above), and that a sword stopping in the brain reads `Brain cut by a sword`.
- That the dead body cannot be turned with the mouse while the camera can look about.
- The unconscious screen is the full murk with one line; there is no coming round in 3A. The body's own fall is heard, so the clone and its sword show as outlines for a moment in the murk.
- The death text covers your own body in third person and overhead: the corpse lies at the screen's centre, under `YOU DIED` and `press R`.
- Dead in first person you look along your own body from about 0.23 m up: forearms at both sides and the tops of the legs in the middle (the torso is not drawn in first person), the clone standing over you.
- A spine cut (one level `L` from the side did it) leaves you alive and awake with every limb limp: you drag yourself at about 0.17 m/s, the standing clone's `K`/`L` pass over you, and nothing ends it but R. There is no screen for this state.
- Falling beside the clone: you fall short of it (the body eased back up to 1.5 m/s while the head would be inside its hull). Whether that reads as falling short or as sliding back.
- Crawling sounds like walking when an eye is gone, and a sitting body still leaves sole prints.
- A reload while dead moves the corpse to the spawn point, face down.

## 21. Either hand (stage 3A-2, 2026-11-14)

3A-2 is the second plan of the 3A design (`docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md`, section 5; the plan is `docs/superpowers/plans/2026-11-14-stage-3a2-either-hand.md`). This section records what was built, the stored data it changed, the calls made while building it, and what is left for the owner to judge by eye.

### What was built

- **The swap rule** (`rack::swap`, the rack and the floor alike). A one-handed weapon goes to the right hand while it can grasp, else to the left. The spear needs both hands. The gloves (worn) need at least one. The refusals, after `swap: `: `neither hand can grasp the <weapon>`, `both hands must grasp to take the spear`, `neither hand can take the gloves`. While both hands grasp everything is as before.
- **What the browser offers** (`Rack.offer`): `hold E: take the <weapon>` with the ring when the hands can take it; with one hand, the spear is named but not offered: `the spear needs both hands`, no ring, and holding E sends nothing; with no hand that grasps, no hint at all.
- **A weapon in the left hand** is drawn there (`Attack.swordMatrix(..., hand)`), carried by the left arm, swung with it, and falls from that hand when let go (`playerSwordAt` is the left hand's matrix). The reticle, the overhead hover aim, the contact test, the strike's path and the swing's noise all follow the swing's hand. The clone is drawn and posed in either hand the same way (its left-hand holding is only reached by forcing its holds until 3A-3), and a body leans on the hand that does not hold the weapon.
- **The mirror rule.** A left-handed swing is computed as its right-handed twin, the variant's side swapped (sweep and backhand, the dagger's hook-stabs, the spear's jabs), then mirrored about the body's centre plane: the waist's twist and side bend negated, the right arm's solution written into the left arm's joints. So the blade crosses the way the player asked: strafing right still sweeps right to left on the screen. The overhead aim tables are the twin's. The strike line names the variant the player asked for (`sweep`), not the twin's (`backhand`). The spear is not mirrored (it needs both hands). The pinned right-handed sword is unchanged: `sword-paths.json`, `swing-keys.mjs check`, and the sent line of a right-handed swing from a fixed stance is character for character what d154841 sent (72 lines over every blade variant, both kinds, three pitches, first person and overhead).
- **The bare fist.** A body with nothing in either hand strikes with the `fist` row: a seventh weapon in the `arms` frame that is never an item, never on the rack, never drawn, painted or dropped. Its zone is soft, like the gloves': 90 mm long, 38 mm half-thick, contact area 300, speed share 150 per mille; light 60 (100/120/160 ms), heavy 120 (220/140/260 ms) base momentum, against the gloves' 100 and 230. An uncharged heavy punch bruises and breaks nothing at every roll (it bruises from 95 and breaks a forearm from 155: 120 sits in the middle). The server takes `fist` from a body with no `holds` row and at least one grasping hand; the cause of death reads `... by a punch`.
- **Standing unarmed:** the arms hang as motion has them, with no guard; a click punches, the punching arm rising from where it hangs over the windup and back over the recovery (`Hands.bareWeight` eases the fists' pose in over motion's: no pop at either end). Gloves are not drawn and the hands show. The fists' guard (gloved or bare) is never posed on an arm that does not work (`Hands.hang`): a limp arm or a stump hangs as motion has it.
- **One hand:** with the gloves or bare, both clicks punch with the hand that is left (`Attack.fistHand`); with both, light is the left fist and heavy the right as before. A glove is drawn only on a hand that is on the body: at least half of its part's voxels, limp or not (`Hands.there`, against the most that part has been seen with on either body; `Weapons.gloveHides`). A punch, gloved or bare, ends unstruck once its own fist stops grasping, even while the other fist could punch (`Hands.goesOn`). With both hands gone nothing swings, nothing is offered and nothing is said.
- **The test key `H`:** the clone's held weapon makes one heavy blow through the player's right wrist as it is posed now, or the left once the right hand is taken (its part limp, as a lost part is): the blade lies across the forearm and its travel, its tip end pointing away from the body (upward when it stands upright), the wrist 0.15 of its length from the guard, and sweeps level from 0.3 m outside the wrist to 0.08 m past it, 0.02 m short of the wrist pivot so the whole hand leaves (`Hands.blow`). It takes the hand whatever is held: the sword, the mace, the gloves, the spear (whose carry keeps the rear hand close, so the sweep's end also nicks the torso), standing or walking. It goes through the test strike's path: attacker 2, variant `sweep`, charge 0, its reply queued under `Mortal.TEST`. `clone.evade` must be 0, as for `K` and `L`. An unarmed clone does not punch for `K`, `L` or `H` in this stage ("the clone holds nothing").

### Stored data

`FORMAT_VERSION` is 34 (it was 33: the `fist` weapon and its two attack rows). `SCHEMA_VERSION` stays 11. No knob was added.

### Calls made while building

- The strike line keeps its layout: it does not say which hand swung (the server needs only the item held), and it names the variant the player asked for.
- Which wrist `H` takes goes by the hand part's limp bit, not by its voxels: the first version cut 0.01 m into the hand, which left a few of its voxels on the stump, so a second press hit the stump again and a glove stayed drawn there. It now cuts just short of the wrist. Its blade first held the wrist at 0.7 of its length with no rule for which way it pointed; with the forearm held at an angle (walking, the spear's carry) the long end ran into the torso, the torso took the momentum and the hand stayed on, limp (the final review saw 7 forearm voxels go with the spear). The blade now points away from the body with the wrist near the guard.
- The reticle's swing is made again for a left-handed variant change, because the mirrored twin is made once per swing.
- The spear's comments that said it is held in the right hand alone when the left cannot grasp are corrected: in this stage it is dropped instead (grips, 3A-2b, change that).

### Known and left

- The refusal `neither hand can grasp the <weapon>` is never shown: with no grasping hand the browser offers nothing and sends nothing, so the words the plan's call names cannot come back.
- The overhead hover aims by height only: hovering one leg, a left-handed slash meets the other leg first (it comes from the other side), as a right-handed one meets the near hand before the hovered leg; and left-handed, a low hover on the far-side leg can land higher, at the torso or neck (the clone is not symmetric: its sword arm is raised on its right). The swing itself is the exact mirror.
- A body's whole hand count is the most seen on either body; a page that connects to two bodies both missing part of the same hand takes what is left as whole until R.
- `Weapons.held` shows one item per body; holding two different items, one per hand, does not arise (a swap gives up what is held).
- The rack's offer for an unknown weapon row shows nothing (before the first `arms` frame only the broadsword is known).
- Driving the page faster than real time (the play-test's `?tick` hook) floods the server's paint limit (`paint: slow down`); at real speed there are no such errors.

### For the owner to judge by eye

- How a left-handed swing reads: the same swings mirrored, the right arm left where motion has it, the blade crossing the screen the way you asked.
- The bare punch's weight: light 60 and heavy 120, against the gloves' 100 and 230; it bruises, it does not break.
- Standing unarmed with the arms down, the arm rising into the punch and the other arm coming up to guard only while a punch runs.
- One glove on the hand that is left, and the stump bare.
- `H` taking the hand in one press, and the sword falling from it.

## 22. Grips: one hand or two (stage 3A-2b, 2026-11-14)

3A-2b is the third plan of the 3A design (`docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md`, section 5b; the plan is `docs/superpowers/plans/2026-11-14-stage-3a2b-grips.md`). This section records what was built, the stored data it changed, the calls made while building it, and what is left for the owner to judge by eye.

### What was built

- **The naming rule** (server and browser agree). A weapon row's own `hands` is its default grip `d`; the other grip `g` exists exactly when the attack row `(<weapon>, "light-<g>h")` does. That grip's attack rows are `(<weapon>, "<kind>-<g>h")`, and its shape row, when it differs, is `"<weapon>-<g>h"`. No existing weapon or attack row was edited; the Weapon and Attack structs gained no field.
- **The rows.** The broadsword, mace and morning star have `light-2h` and `heavy-2h`: force ×4/3, wind-up and active ×5/6, recovery ×5/3 (the broadsword's light 117 at 150/133/433 ms, heavy 667 at 350/167/800; the mace's 187 and 1047, recovering 567 and 1000 ms; the morning star's 213 and 1040, recovering 633 and 1100 ms; the first version had ×5/4, which the final review found made no difference to when the next swing could start). The spear has `light-1h` and `heavy-1h`, the reverse: force ×3/4, wind-up and active ×5/6, recovery ×4/5 (60 at 183/150/240, 68 at 383/183/416), and the shape row `spear-1h`: the same 2.4 m spear held at its middle, 1200 mm ahead of the hand and 1200 behind, never an item. The dagger, gloves and fist have one grip.
- **The grip on the wire.** The grip held is the number of `holds` lines naming the held item. `grip 1` / `grip 2` asks for one; the refusals, after `grip: `: `a grip is 1 or 2`, `nothing held to grip`, `the <weapon> has no one-handed grip` / `no two-handed grip`, `body <n> is still recovering for <ms> ms`, `both hands must grasp to hold the <weapon> in two`, and the rate's `slow down`. A strike in the other grip names that grip's attack (`heavy-2h`, `light-1h`; the default grip keeps plain `light` / `heavy`) and the variant the player asked for; naming the wrong grip's attack is refused with `strike: the <weapon> is held in one hand` (or `in two hands`), which the browser keeps quiet. A body that loses a hand keeps a two-handed weapon in the other; the spear is taken one-handed when only one hand grasps. The clone uses the same rules and keeps its default grip (it never changes grip in this stage).
- **`Q`** (`Hands.gripPress`): with a weapon that has two grips, no swing running and the body not locked, it sends `Weapons.gripLine(next)`. During a swing or its recovery the HUD's top line says `finish the swing first`; with one grasping hand, asking for two says `needs both hands`; otherwise nothing. A change is shown only when the `holds` frame confirms it, and the top line then names the new grip, `two hands` / `one hand` (`Hands.gripChange`: for any change of the same item's grip, a lost hand's too). `grip:` errors go to the HUD's swap line (`Rack.errorKind`), never the panel.
- **The two styles.** `blade2`, a sword, mace or morning star in two hands: carried in the two-handed guard (the hands by the belly, the blade forward and up), swung with its own keyed swings (`ARM_KEYS_2H`: slash, sweep, backhand, stab, lunge, chop, and the cleave, which every grounded heavy that is not the lunge is), the right hand upper and never mirrored, the left palm on the handle 90 mm below the right (`Attack.offHand`, eased on and off, one state per body). `spear1`, the spear in one hand: carried couched (point forward and 10° up, butt behind under the forearm), thrusting with the one arm along `SPEAR1_PATHS` in either hand (mirrored in the left), about three quarters of the two-handed reach, drawn with the `spear-1h` row's model. Swings, the reticle (its swing rebuilt when the weapon, hand or grip changes), the overhead aim, stage times and recovery all use the grip's rows (`Weapons.swingFor`).
- **Drawing.** The player and the clone are drawn in the grip their `holds` say (`carriedBy` in `main.js`; `Clone.finish` takes the grip). A hand lost while two-handed lets go: the weapon stays in the other, left-handed one-handed if the right went. A change of grip or of the holding hand while no swing runs eases both arms from the pose last shown over 150 ms (`Hands.carryBlend`; the two guards are 234 mm apart at the right hand, now at most 38 mm a frame). A one-handed spear that falls is placed as the spear's own item where the drawn one was (the two models' butts meet). The blade's stains are one set per weapon across its grips (Calls, below). A running swing is drawn with its own grip; no swing starts while a grip asked for is unanswered.
- **The test key `H`** still takes the right hand. With a weapon in two hands the blade's short end is kept to 0.035 of its length past the cut (`Hands.AT_HELD`; 0.15 otherwise), because the left palm lies about 0.1 m below on the handle and the first version took both hands.

### Stored data

`FORMAT_VERSION` is 36 (it was 34: 35 for the grip's rows and the grip kept in `holds`, 36 for the longer two-handed recovery). `SCHEMA_VERSION` stays 11. No knob was added.

### Calls made while building

- The grip notice shows for any change of the same item's grip, not only one asked for with `Q`: a hand lost while two-handed shows `one hand`.
- The grip-change ease is in the browser over the carried pose (both arms, both bodies), not in `Attack.apply`; a swing never eases, and a swap or picking up is not eased (as before).
- The off hand's left arm is not asked of `Attack.offHand` when the left hand cannot grasp, even before the `holds` frame drops the grip.
- A weapon keeps one stain set across its grips, in its own model's cells: the one-handed spear's model is the same voxels 16 rows (400 mm) along the shaft (`Paint.shapeRows`), and `Paint.swapBlade` moves the stains when the grip changes, so blood on the point stays on the point, and the rack and the floor show the same stains. (The first version kept them per model, and Q made the spear's blood vanish and come back.)
- A grip asked for and not yet answered blocks new swings (`Hands.gripSettled`: until the `holds` frame shows it, a `grip:` error, or 500 ms), so a click right after Q does not swing in the grip going away (the server would refuse the strike quietly and the swing would deal nothing). A running swing is drawn and posed with its own grip, row and model (`Hands.swingCarried`), never the newest `holds`.

### Known and left

- Fixed in c8d4cbf: as first built, the cleave landed right of the body's centre line and missed a target straight ahead, the heavy lunge aimed down let go of the handle, and some two-handed cuts travelled near flat. The two-handed swings were re-keyed (edge first, down the middle), the guard re-posed and the off-hand elbow rate-limited; the final review saw the cleave take the head of a clone straight ahead at 1.1 m.
- In first person with a blade in two hands the hands are out of view; with the first guard (before c8d4cbf re-posed it) the blade stood up the middle of the view.
- Overhead, a spear thrust (either grip) hovered at the head lands at the neck or torso or bruises only; hovering a leg with a two-handed slash meets the arm that hangs in front of it (the aim is by height only, as in section 21).
- The clone's grips are reached only by forcing its `holds` (or a strike that cuts its hand while it holds the spear, which needs the clone to hold one: 3A-3).
- The two-handed cleave comes down on the head of a standing opponent wherever it is aimed, including an overhead hover on the torso or a leg (the final review: torso hovered gave head 59, neck 30, torso 9; a leg hovered gave head 169). Aim by height (section 21) does not reach a heavy in two hands.

### For the owner to judge by eye

- How much harder two hands feel: the broadsword's heavy took 28 head voxels in one hand and 49 in two (the cleave, the clone standing, 0.3 m aside); the light slash 13 and 19.
- The cleave: its arc from overhead, and where it comes down (see Known and left).
- The recovery cost: ×5/3 in two hands, and whether it reads as a commitment.
- The cleave comes down on the head of a standing opponent wherever it is aimed (see Known and left): whether aim should matter for a heavy in two hands.
- The one-handed spear's reach and couched carry, and its jabs (a light thrust took 7 to 8 torso voxels, like the two-handed one's 7).
- The off hand's look on the handle in the guard and through the swings, and the 150 ms ease when the grip changes.

## 23. The clone attacks (stage 3A-3, 2026-11-14)

3A-3 is the fourth plan of the 3A design (`docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md`, sections 3, 6-9; the plan is `docs/superpowers/plans/2026-11-14-stage-3a3-clone-attacks.md`). This section records what was built, the calls made while planning and building it, and what is left for the owner to judge by eye.

### What was built

- **A fighter per attacker** (`bout.js`, `Bout.fighter`). The browser's swing, contact and strike glue, which was the player's alone, is a record per attacker: the player's (`fp`, its keys) and the clone's (`fc`, its orders). Both go through the same `Attack.step`, the same frame-by-frame contact test (`Bout.firstTouch`, `Bout.lastTouch`), the same strike line (`Bout.strikeLine`, attacker 1 or 2) and the same server rules. The player's lines are byte-identical to before (pinned by `player-strike-lines.json`, recorded before the move). Replies go to their owner (`Bout.tag`: owner and swing number); what a strike does to a body (its voxels, caps, wounds, breaks, eyes, hands, pieces) waits for the reveal of the cut that struck that body (`Bout.held`), so both cuts can run at once.
- **The clone swings.** An order `{ kind, holdUntil, height }` (`Bout.input`) is fed to its fighter as synthetic keys; the swing is the plain standing variant of its weapon's style, aimed at a height (`Bout.begin`), drawn on its arm (`Clone.finish` with the swing), and paused when its blade meets something. Holding nothing it punches with the bare fist. A new order is taken only while no swing runs and none waits (`Bout.give`). A swing is lost, for either fighter, when its hand or weapon goes before its strike was sent (`Bout.losesSwing`).
- **The mind** (`mind.js`, `Mind.create/decide/swung`): pure, from a narrow view (`Bout.view`: both bodies' places, facings, caps, the held weapon's reach and swing state, the player's chest and top heights, the weapons lying on the floor) it returns where to walk, which way to face, an attack (`kind`, `holdMs`, `height`) and an item to take. It stands off at max(0.85 × reach, the two radii) and attacks when within max(reach, stand-off + 0.05 m) and facing within 20°, its pause over and no swing running. `Mind.decide` is called once per frame; `Mind.swung` when the clone's swing ends.
- **The reach** (`Bout.reach(row, style, rig, grip, hand)`): the largest horizontal distance of the weapon's tip from the root over the active stage of its standing light swing, aimed at 1.3 m, measured from the swing itself and cached. With the seeded rows: broadsword 1.32 m (stand-off 1.12), mace 1.14 (0.97), morning star 1.27 (1.08), spear two-handed 1.92 (1.63), one-handed 1.60 (1.36), dagger 0.74 (0.63), bare fist 0.61 (0.52, the radii floor 0.5).
- **Fighting** (`main.js`). The arena starts fighting. `Clone.step` gets the mind's goal and face and walks at `clone.walk_mm_s` standing (its posture's slow pace down); `clone.evade` is not read and `J` does nothing. The mind's attack becomes an order (a charge held past the windup for `holdMs`); its look goes to the player's head. Unarmed, with a grasping hand and a weapon lying at rest within 1.2 m (`Rack.ITEM_REACH`), it sends `swap 2 floor <id>` (`Bout.takeLine`, `Rack.line(target, 2)`): one at a time, never while a cut strikes it, cleared by the `holds` frame, an error (quiet, and not asked again for 1 s) or 1 s. The gloves on the floor are not a weapon to take up.
- **`P`** (`Input.takeMode`): fighting ↔ passive, `clone fighting` / `clone passive` in the view name's slot (the latest of it, the grip's notice and `CLONE DEAD`). Passive is the clone of before: `Clone.step` with `{ evade, range }`, evading, `J` working, its head on the camera eye. `R` keeps the mode and starts its mind afresh.
- **`K` / `L`** are real: a visible light or heavy swing at the player through the clone's fighter, in either mode (passive, it is first turned to face the player within 2.5 m; fighting, it turns at its rate). **`H`** is unchanged.
- **The server** gained only `swap <body> rack|floor …` for body 1 or 2 (refusing a dead or unconscious body) and six knobs: `clone.walk_mm_s` 1600000, `clone.light` 600, `clone.heavy` 250, `clone.charged` 150, `clone.pause_min_ms` 600000, `clone.pause_max_ms` 1200000. A test pins that the same blow resolves the same whoever throws it.
- **The clone's strike speed** is its velocity toward the player, clamped to its walking pace now, and none after a jump (a stance, a snapshot, R: `Bout.velocity`), since the server does not cap `speed_mm_s`.

### Stored data

None changed. `FORMAT_VERSION` stays 36 and `SCHEMA_VERSION` 11; the knobs store only overrides.

### Calls made while planning

1. What the clone's blow does to the player waits for its blade to pass, as the player's does on the clone, the player's grasp and lock included; a player strike the server refuses in that window stays quiet.
2. The hit pause applies to the clone's swing too. The player's body does not lean when struck (no hit indicator); the clone's lean stays.
3. The clone's weapon takes no blood stains in 3A-3.
4. Re-arming: the clone never walks to a weapon and never uses the rack. Unarmed with a grasping hand it takes a weapon lying within 1.2 m of it, else punches.
5. `K` / `L` became real swings; `H` stays.
6. The passive toggle is `P`; the arena starts fighting; `R` keeps the mode.
7. Wire: `swap <body> rack <place>` / `swap <body> floor <id>`; the 3-word forms stay the player's.
8. Stand-off: replaced while building (Ruling M1): max(0.85 × reach, the two radii), attacking within max(reach, stand-off + 0.05 m), facing within 20°. The plan's "radii plus 0.15 m" floor was larger than the fist's reach, so an unarmed clone would never have attacked.
9. A charged attack holds for a random 40 %–100 % of the full charge time.
10. Aim: the middle of the player's chest standing, the player's highest point down; from its knees or the ground the clone's aim is worked out as if standing and lands low.
11. Fighting and the `J` demo are exclusive.

### Calls made while building

- The radii are the player's blocker's, `Move.BODY_RADIUS` (0.25 m) for both bodies; the player is `down` when its posture is not standing; its chest is halfway from its waist joint to its neck's as last posed, its top the highest point of its placed body (1.3 m above its feet while unknown).
- A charged attack's `holdMs` is the swing's own (time held past the windup), so the order is let go at `now + windup + holdMs`; a click (`holdMs` 0) is let go at once. Taking `now + holdMs` literally would leave most charges with no charge at all (a 40 % hold, 360 ms, is shorter than a heavy's windup).
- The clone takes up only a weapon lying at rest (its piece asleep), not one still falling: the first version took its dropped sword in the frame it fell, before it reached the floor. While it falls the clone punches.
- The swaps sent on the socket are kept in order (`Rack.swaps`): a `swap:` error is the oldest unanswered swap's (the server refuses in order, one error each); a swap made has no reply of its own, so it is answered when a `holds` frame shows its body holding its item (and every older one with it); one unanswered for 3 s is forgotten. A refusal of the clone's is only logged; the clone's pending swap is cleared only by its own answer, its refusal, or 1 s.
- A new mind (a load, `R`, `P` back to fighting) waits a pause drawn from the knobs before its first attack (`Mind.rested`), as after a swing.
- An order is ignored while the clone's swing runs or another order waits (`K` during an `L` charge used to let the heavy go at once and lose the light).
- The reach and stand-off are judged by the game's own frame-by-frame contact test, not by a strike line over the whole remaining path (which, with the punch's carry-through, overstated the fist: live it lands at 0.7 m and not at 0.8 m; its stand-off is 0.52 m).

### Known and left

- Standing still, the player dies in roughly 7 to 11 sword blows (19 to 28 s from a fresh load, about 5 s of it walking up, over two runs), depending on the attack mix; most light slashes take little. At the sword's stand-off (1.12 m; it stood at 1.13 m in play) a heavy cuts about half as deep as at 0.6 m (31-45 voxels against 84): the stand-off is the first thing for the owner to tune.
- A downed player is struck at its highest point with a standing swing aimed low; the slash comes down across the lying body rather than chopping into it.
- Two browsers on one server each run a mind and each strike for body 2; the server's cadence per attacker bounds it.
- The swap rate (4 a second) is the connection's: the clone's take and the player's `E` share it. After a refusal the clone waits 1 s.
- A clone that loses its sword hand to a test blow (`H`-like forcing) re-arms within about a second and a half; through a real swing of the player's it waits for that cut's reveal first.
- The clone's weapon still takes no stains (call 3).

### For the owner to judge by eye

- The clone's pace: walking up at 1.6 m/s, how close it stands for each weapon (the sword 1.12 m, the spear 1.63, the dagger 0.63, a fist 0.52), and the pause between its swings.
- How often it lands, and how fast the player dies standing still (7 to 11 blows); first the stand-off, which sets how deep its heavies bite (see Known and left).
- How its swings read from the receiving end: windup, a charge held, the hit pause, its blade passing and the wound appearing with it.
- Losing its sword hand: the sword falling, the clone punching while it falls, then taking it up left-handed and fighting on; with both hands gone, only following.
- On its knees after losing a foot: shuffling after you and swinging low.
- `P`: the notice, the passive clone backing away as before, and fighting again.

## 24. Weapons clash (stage 3B-1, 2026-11-14)

3B-1 is the first plan of the 3B design (`docs/superpowers/specs/2026-11-14-stage-3b-clash-block-parry-design.md`, sections 2, 3, 7, 8 and 11; the plan is `docs/superpowers/plans/2026-11-14-stage-3b1-weapons-clash.md`). Weapons are now solid. A blow whose path meets the other body's weapon, carried or swinging, can go through it weaker, be stopped there, or stop both swings. The server decides this with one rule for both bodies. There is no guard, crouch or parry yet; those are 3B-2 and 3B-3. This section records what was built, the calls made, what play showed, the decisions left open for the owner, and what to judge by eye.

### What was built

- **The server places the struck body's weapon.** A strike already carries the pose of each body it passes. From that pose the server now works out where each held weapon is, as the browser draws it: a sword in either hand, one weapon held in two hands, a glove on each hand.
  - The weapon is solid from where its blade starts to its tip, as thick as the weapon is.
  - The handle between the palm and the blade is not solid, so fingers on the grip can still be cut.
- **The first meeting decides.** The server sweeps the blow's blade along its path and finds the first moment it touches a held weapon.
  - Flesh the blade reaches before that moment is cut at full force.
  - What happens after it depends on the clash.
- **The clash sum.** Two numbers are compared, in the same units as a blow's momentum.
  - **The blow brings** its momentum as the strike already works it out: the attack's base momentum, the roll, the attacker's running speed and the charge. A pointed weapon thrusting along its own length brings 3.5 times that (`clash.thrust_pm`, see the calls below).
  - **A swinging weapon brings** its own attack's base momentum scaled by its charge, with no roll and no running speed. A swinging dagger or spear brings 3.5 times that, since every attack of theirs is a thrust (`clash.thrust_pm`).
  - **A carried weapon brings** 15 % of its light attack's base momentum (`clash.carried_pm`); a carried sword brings about 13.
  - **Two hands** on the struck weapon multiply what it brings by 1.3 (`clash.two_hands_pm`).
  - **Leverage:** what the struck weapon brings falls in a straight line from all of it at the start of its blade to half of it at its tip (`clash.tip_pm` 500), by where along it the blow meets it.
- **Three outcomes.**
  - **Both stop:** the two numbers are within 25 % of the larger (`clash.even_pm`).
  - **Goes through:** the blow is larger. It carries on with the weapon's number taken off and cuts what lies behind at that weaker strength; the struck weapon is knocked aside.
  - **Stopped:** the weapon is larger. The blow ends at the weapon and cuts nothing past it.
- **A swing a clash stopped stays stopped.** The server keeps a short record (`clashes`) for each body whose swing a clash stopped: the defender on both-stop and on a swing gone through, the attacker on stopped and both-stop. It lasts until the meeting plus that attack's recovery time: 0.16 to 1.1 s after the meeting, depending on the attack.
  - Until it runs out, that body's own strike for the stopped swing is refused quietly (`strike: clashed`).
  - Any other blow that meets its weapon counts it as carried, whatever the browser said it was doing.
- **Wire.**
  - The strike line may end with what the struck body's weapon is doing (`w 1 2 S heavy 0`: body 2 is swinging its heavy, uncharged). The browser leaves it off when the weapon is carried, so the old lines are unchanged byte for byte.
  - The server answers a clash with a `clash` frame just before `struck`: who struck whose weapon, the outcome (`T` through, `S` stopped, `B` both), where along the path, how much of the blow was kept, and which way the blade was travelling.
- **The browser.**
  - Its contact test now also checks the other fighter's held weapons, so a blade that meets only a weapon still sends a strike.
  - On a `clash` frame the losing swing halts and both running swings pause for the hit pause (60 ms).
  - The knocked or stopped weapon's arm gives: it is pushed along the blow's way by up to 0.3 m at the tip (`clash.give_mm`), fading out over 0.25 s (`clash.give_ms`).
  - The clash sounds like a blow.
  - A halted swing sends no strike of its own, and the strike reply that follows does not stop it a second time.
- **The clone's mind** treats a swing a clash stopped as a finished swing: it pauses as after any attack.

### Stored data

- One new table, `clashes`: a body and the time its clash record runs out.
- `FORMAT_VERSION` 36 → 37, `SCHEMA_VERSION` 11 → 12. Knob defaults are not stored, so the two knobs added at the end needed no further bump.

### Calls made while planning

1. A weapon's solid is its blade, from where the blade starts to its tip, as thick as each part of the weapon is. The attacking blade is treated the same way.
2. In 3B-1 a struck weapon is either carried or swinging. Guarding comes in 3B-2.
3. What each side brings is as above: the blow its own momentum, a swinging weapon its attack's base momentum scaled by its charge, a carried weapon 15 % of its light attack's, two hands × 1.3.
4. Leverage falls in a straight line from the start of the struck weapon's blade to half at its tip.
5. Near-even meetings (within `clash.even_pm`) stop both. Otherwise the larger wins: a winning blow goes through weakened, a losing blow is stopped and touches no flesh.
6. A body whose swing was stopped is recorded until the meeting plus its recovery; its own strike before then is refused quietly.
7. The strike line's tail is optional and is sent only when the struck weapon is swinging.
8. The `clash` frame goes to the sender, before `struck`.
9. The give is drawn by the browser only and lasts `clash.give_ms`, 250 ms. The hit pause applies to both fighters' swings.
10. The clone's mind treats a clash-stopped swing as a finished one.

### Calls made while building and calibrating

- **A swing halted by a clash counts as carried from then on.** The browser does this from the clash frame. The server now does it too, from its `clashes` record, so the winner's own strike for the same meeting (often sent in the same frame) does not count the loser's weapon as still swinging.
- **The give's size is a knob,** `clash.give_mm`, 300 mm. How much of that each outcome uses stays fixed in the browser: all of it for the knocked-aside weapon, 0.35 for the weapon that stopped a blow, 0.5 for each weapon in both-stop. So does the largest turn of any one joint, 45°.
- **`clash.even_pm` 150 → 250.** At 150 two equal sword lights stopped each other only when they met near the start of the struck blade. At 250 they do whenever they meet in its first half.
- **A new knob, `clash.thrust_pm`, 3500.** A pointed weapon (the dagger, the spear) whose blade travels along its own length at the meeting brings 3.5 times its blow against a weapon; its force goes down its length. "Along its own length" uses the same test as piercing, `strike.thrust_cos` 0.82.
  - **It works both ways, but the order of arrival still matters.** A swinging dagger or spear that is struck brings 3.5 times its swing too, while a carried one does not.
    - This was added so that a spear meeting a mace would not swing entirely on whose strike reached the server first. In the spear example's scene, the mace's own strike, if it arrives first, meets the spear 65 % of the way along it, where the spear brings 616 against the mace's 785. That is within a quarter, so both stop, and the spear's own strike is then refused. Before this, the mace went through keeping 78 % of its blow.
    - **The outcome still differs by order.** If the spear's strike arrives first, the spear goes through. If the mace's arrives first, both stop.
    - **One recorded timing still lets the mace through.** With the clone's swing begun 40 ms earlier than in the example (581 against 785, 26 % apart, just outside a quarter), the mace goes through.
    - In the final reviewer's play, the browser sent the player's strike first every time both strikes went out for one meeting.
  - **Why it was needed:** the owner's example is that a charged spear thrust stops a mace's heavy swing, while a dagger is still stopped by the same mace. The defender's 3.5 has no direction test: a dagger or spear brings it in its windup and hold too, so one being drawn back for a stab can stop a sword light (see open decision 3).
  - The charged spear thrust brings 200. The mace's heavy at its head brings 392 to 485.
  - No setting of the existing knobs gives both. Even with no leverage at the tip, the near end of the mace head still brings 187, which is a both-stop at best, and the dagger (80) must still lose to that same head.
- **The four examples were recorded as the browser builds them.**
  - Both bodies stood still. Each frame was posed at 60 frames a second, as in play, and the strike line was built by the game's own code (`game/client/tools/record-clash-lines.mjs`).
  - The recordings are a new pinned fixture, `game/client/test/fixtures/clash-lines.json`, and the server tests replay them. The mace's own strike in the spear example's scene is a second one, `clash-lines-clone.json`.
- **Each example, at the default knobs and a middle roll:**

  | Owner example | The blow brings | Where it meets the weapon | The weapon brings | Outcome |
  |---|---|---|---|---|
  | A fully charged spear thrust into the clone's mace swinging its heavy **uncharged**, 1.8 m apart | 200 × 3.5 = 700 | 87 % of the way along the mace (its head) | 445 | goes through, keeping 36 % of its blow; the mace's swing is stopped. Against a charged mace heavy it does not hold: see open decision 4 |
  | A dagger's light stab, uncharged, into the mace's heavy, 1.25 m apart | 80 × 3.5 = 280 | 74 % along (the head's start) | 493 | the dagger is stopped; it cuts nothing |
  | A sword light into the clone's carried sword, 1.6 m apart | 88 | 36 % along | 10 | goes through, keeping 88 % of its blow |
  | Two sword lights meeting, 1.9 m apart | 88 | 31 % along | 74 | both stop |

- **How firm the examples are.** Over the other recorded distances and timings:
  - against an uncharged mace heavy, the spear went through at every point of the mace head (from 76 % to 100 % along);
  - the dagger was stopped at every point from 56 % to 77 % along;
  - two sword lights both stopped when they met in the first half of the struck sword (6 of 11 recorded meetings), and the blow went through keeping 27 % to 43 % when they met further out.

### What play showed

All play was in the browser at real speed: 60 frames a second, the real clock, keys sent by script.

- **Against the fighting clone, sword against sword, light blows, three sessions of about two minutes each:**
  - 30 clashes in all, every one the player's light going through the clone's carried sword, keeping 85 % to 92 % of its blow.
  - No swing ever met a swing, even when the player answered each of the clone's swings within 0.12 s.
  - The fighting clone walks in to about 1.17 m before it swings, and at that range blades cut flesh before they can cross.
- **Both swings meeting, forced.** The clone was passive and swung on demand (`K` light, `L` heavy), with the player 1.6 to 2.2 m away.

  | Trial | Tries | Both stop | Player went through | Player stopped | No meeting |
  |---|---|---|---|---|---|
  | Sword light against the clone's light | 30 | 8 | 4 | 0 | 18 |
  | Sword light timed into the clone's half-charged heavy | 30 | 0 | 0 | 5 | 22 (and 3 where only the clone's heavy met the player's sword) |
  | Dagger light (a stab) into the clone's half-charged mace heavy, 1.0 to 1.4 m apart | 20 | 0 | 0 | 2 | 16 (and 2 where only the mace met the dagger) |

  - In the sword-against-heavy trials, the clone's own heavy went through the player's sword 6 times. Three came right after the player's light was stopped, counting the halted sword as carried, as ruled. In the other three the player's light had met nothing, and those trials are not counted as "no meeting".
  - In the dagger trials, the clone's mace went through the player's dagger in 2 further trials.
  - **Every halted swing stopped inside its active stage.**
  - **The dagger stopped by the mace** stopped 40 % of the way through its active stage, and the mace's arm gave. In first person the short dagger is mostly below the view, so the stop is hard to see. Screenshot: `.superpowers/sdd/2026-11-14-stage-3b1-weapons-clash/t5-dagger-stopped-by-mace.jpg`.
  - So both-stop and stopped happen at the default knobs when swings meet, but in this session they were reached only by setting up the distance and the timing.
- **The final reviewer's play.** This was separate from the counts above. Frames were driven at 60 a second and judged from stills and logs.
  - **A two-minute fight:** 63 player strikes and 28 clashes. 27 were the player's blade through the clone's carried sword, none of which cut flesh, and 1 was the clone's blade through the player's sword. There was no both-stop and no stopped.
  - **Sword light against the clone's light:** 18 forced tries gave 5 both-stop, 2 through and 11 no meeting.
  - **Charged spear thrust against the clone's `L` mace heavy:** 4 meetings in 12 tries, all both-stop.
  - **Dagger against the `L` heavy:** 1 meeting in 8 tries, a dagger heavy and the mace both stopped.

### Open owner decisions

None of these is settled. Each waits for the owner.

1. **The clone's carried sword gets in the way of frontal cuts.** The clone was passive and stood still; each cut was made 1.0 to 1.6 m in front of it, or from its sides or behind.
   - **How often:** 22 of 60 frontal cuts clip it (37 %), all of them from 1.35 to 1.6 m away (21 of 24 cuts there). None of 27 cuts from 1.0 to 1.2 m clipped it, and none of 60 from the sides or behind.
   - **What a clip is, in practice:** every clip goes through; by the numbers a light keeps 85 % to 89 % of its blow and a heavy 97 % to 98 %. But the blade meets the carried sword at the very end of its stroke, at a distance where it would have missed the body anyway.
     - In the final review's play, 31 of 31 clips cut no flesh at all: 27 in a two-minute fight, where they were 27 of 63 player strikes, and 4 standing at 1.4 to 1.5 m. That sample was sword only, at 1.1 to 1.9 m.
     - At 1.0 to 1.3 m, where cuts do wound, the reviewer saw no clip.
     - I did not record whether my own 22 clipped cuts wounded.
     - So what the owner will mostly see is not weaker cuts but **near-misses that now ring, knock the clone's sword aside and pause both swings for 60 ms**, where before they were clean misses. A clip followed by a wound is possible by the rule, but none was seen.
   - **Why:** the carried sword sticks out about 1 m in front of the clone at waist-to-chest height.
   - **The options:**
     - a different carried pose, the blade raised or turned away;
     - carried weapons not solid, so only a swinging weapon clashes;
     - `clash.carried_pm` 0, so that a clip costs nothing but still counts as a clash;
     - or accept it as the sword being in the way.
2. **Swing against swing does not come up in ordinary fighting.** The fighting clone closes to about 1.17 m before it swings, so the two blades cut flesh before they can meet. This ties to the open 3A-3 decision on how close the clone stands (section 23, Known and left). Both-stop and stopped were seen only with the distance and timing set up by hand.
3. **The thrust bonus of 3.5 is large.** Dagger and spear thrusts now beat most swings they meet: a dagger stab brings 280 and a charged spear thrust 700, against 88 for a sword light and 500 for its heavy.
   - Beyond the four examples, any dagger or spear stab now goes through a swinging sword light and knocks it aside.
   - An uncharged dagger stab can beat a sword heavy near the sword's tip.
   - A struck dagger or spear brings its 3.5 times without any check on which way it is moving, and in its windup and hold as well as its active stage. A dagger being drawn back for a stab can stop a sword light.
   - A sword swing that meets a swinging dagger now meets 3.5 times what the dagger brought before. A sword light is stopped by it (210 against 88 at the dagger's middle; before, the sword went through). A sword heavy against a dagger heavy comes out even, so both stop (578 against 500; before, the sword went through).
4. **The two mace examples hold only against an uncharged mace heavy.**
   - **The spear example's true state:**
     - It holds in the recorded test, against an uncharged mace heavy: 700 against 445, the spear goes through.
     - Against the clone's on-demand heavy (`L`), which is always held to half charge, the mace brings about 780 to 790 at its head against the spear's 700. That is within a quarter, so **both stop**. The final reviewer saw this in 4 of 4 meetings, and never saw the spear go through in play.
     - Against a fully charged mace heavy (about 1110 at its head), **the spear is stopped**.
     - By arithmetic, the spear goes through only while the mace heavy is charged under about 12 %. The fighting clone throws uncharged heavies a quarter of the time, and charged attacks (40 % to 100 % charge) 15 % of the time.
   - **The dagger side:** only the uncharged dagger stab is stopped by the mace. An uncharged dagger light is stopped by the mace's uncharged heavy swing (280 against 493). A dagger heavy goes through it keeping about 36 % of its blow (770 against 493), and a fully charged dagger light keeps about 29 % (700 against 493). Before the thrust knob, all three were stopped. Against the half-charged `L` heavy, the final reviewer saw a dagger heavy and the mace both stop (1 meeting in 8 tries).
   - By the attack rows, a dagger heavy brings more than a fully charged spear light (220 against 200), so no single thrust factor lets the spear through and stops every dagger stab. Doing both needs the weapons to have a weight, which the rows do not have yet.
   - **The options:**
     - accept it;
     - give the weapons a weight in 3B-2, where the guard needs one anyway, and replace the thrust factor with it;
     - or drop the thrust factor, and with it the spear example.
   - A test pins today's dagger results so that any change to them is deliberate. No test yet covers the spear against a charged mace heavy.

### Known and left

- **Where a stopped blade rests.** Its tip rests 0.26 to 0.37 m past the meeting point: one frame to find the meeting plus the round trip to the server, and a blade is never moved back. It reads as crossed blades.
- **Late meetings.** A meeting in about the last frame of the active stage comes back too late to halt the swing: at most 10 % to 14 % of meetings, and none was seen in 12. The swing then passes through the other weapon on screen, though the server cuts nothing past the meeting.
- **The clash compares each blow's starting strength,** not what is left of it after flesh it cut first.
- **Clash records survive a reload.** They are not cleared by a reload or a closed connection; they run out 0.16 to 1.1 s after the meeting (the attack's recovery). One swing right after a reload may be swallowed quietly.
- **Two places for a broken arm's weapon.** The browser places weapons from the bones as drawn, with a broken limb hanging; the server places them from the pose sent, without the hang. A weapon in a fully broken arm can sit a little differently on each side.
- **The meeting can be found one fine step late:** at most the two blades' half thicknesses together, a few millimetres.
- **The recorded cuts of earlier stages** (`player-strike-lines.json`, made at 1.2 m) clip the carried sword 0 times in 14. Play at greater distances does, see the open decisions.
- **Gloves clash.** A blow to a gloved hand meets the glove first; a carried glove takes about 17 % off a light sword cut.
- **Fixed in the browser, not knobs:** how much of the give each outcome uses (all of it for the knocked weapon, 0.35 for a stopping one, 0.5 each in both-stop) and the largest turn of one joint in the give, 45°.
- **A swing halted in its windup** plays out its windup, then holds at the start of its active stage.

### For the owner to judge by eye

- Swing at the clone from just out of reach (about 1.4 to 1.5 m in front). Your blade now rings off its carried sword and knocks it, where before it was a clean miss. Is that welcome, or noise? See the first open decision.
- A fully charged spear thrust into the clone's mace heavy (stand about 1.8 m off; `L` makes the clone swing a half-charged heavy). Expect both to stop, not the thrust carrying on: the spear wins only against an uncharged heavy. Is a both-stop right against a half-charged mace, or should the spear win? See open decision 4.
- A dagger stab into the mace's heavy: the uncharged light stopped at the mace; a dagger heavy going through an uncharged mace heavy, and stopping a half-charged one dead along with itself. Acceptable? (See open decision 4.) In first person it is hard to see; third person or a side view may show it better.
- A sword light against a swinging dagger or spear: the sword is now stopped by it, even by a dagger only being drawn back for its stab. Does a weapon in its windup resisting as hard as one in full swing feel right when you poke at it?
- Two sword lights meeting at about 1.7 to 1.9 m (`K`, then `X` a moment later; until 3B-2 the light was also on `F`, which now holds the guard): do both blades read as stopped, and is the pause enough to feel it? (In 3B-2's play, 6 tries at 1.73 to 1.78 m from the passive clone gave 3 where the player's light went through the clone's carried sword and 3 with no meeting; no both-stop.)
- A bare fist stopped by a swinging sword, and left unharmed.
- The give: 0.3 m at the tip over a quarter second. Too much, too little, too slow?
- Halts that land late: a blade that should have stopped but sails through the other weapon.
- Gloves: a blow to a gloved hand meeting the glove first.
- Everything about motion. The builder and the final reviewer judged from stills and numbers only; whether the halts and the give look right moving is for the owner to say.

## 25. Block and crouch (stage 3B-2, 2026-11-15)

3B-2 is the second plan of the 3B design (`docs/superpowers/specs/2026-11-14-stage-3b-clash-block-parry-design.md`, sections 4, 6, 7, 8 and 11; the plan is `docs/superpowers/plans/2026-11-14-stage-3b2-block-and-crouch.md`). Holding `F` raises what you hold into a guard that follows your look. A blow that physically meets it goes through 3B-1's clash rule, pushes you back and loads the guard until it is knocked open. Holding `C` crouches. A low aim no longer dips the body. The light attack moved from `F` to `X`. There is no parry and no stronger blow on an opened body yet; those are 3B-3 (section 26). The plan was built without the owner's approval, on the owner's "keep going" (its ruling R-D), so everything below that is a choice is the controller's, not the owner's, and is open.

### What was built

- **Keys.**
  - `F` (hold): guard.
  - `C` (hold): crouch.
  - `X`: the light attack, which was on `F` (the left mouse button too, as before; `G` is still the heavy).
  - `B` (hold, a testing aid): the clone guards, for as long as `B` is down and at least 0.4 s after the press. While it guards, its mind does not attack.
  - `K` and `L` are as in 3B-1: the clone swings a light, or a heavy held to half charge (510 per mille), at you.
- **The guard's place is the pose.** A strike line already carries the struck body's pose; the server places the guarding weapon from it exactly as it places a carried one (section 24). Nothing else about the guard's place is sent.
- **Guard poses.** There is one family of poses per carried style:
  - a one-handed blade (sword, mace, morning star);
  - the same in two hands;
  - the two-handed spear held across;
  - the one-handed spear;
  - the dagger;
  - the fists (gloves or bare forearms).
  
  Each has a low, a middle and a high key. The look's pitch sweeps between them (±0.6 rad is full low or high; in the overhead view, the height of the hovered part). The look's turn from the body shifts the guard sideways, but in first person the body follows the camera at once, so the guard never turns sideways there.
  - The guard takes 0.12 s to rise (`guard.raise_ms`).
  - Guarding, you walk; there is no run or dash.
  - Pressing an attack lowers the guard and swings; with `F` still down the guard comes back after the swing.
  - The blades and the one-handed spear stand where the clone's slash comes in: the hand left of centre, the weapon out to the left and up.
  - A one-handed sword or mace in the left hand has its own keys and also stands to the left.
  - The dagger and the one-handed spear in the left hand are the right hand's guard mirrored, so they stand on the right.
- **The server judges the guard.** A held weapon is guarding when:
  - its body's guard row is raised;
  - the body is not knocked open, and is alive and conscious;
  - it has no live clash record;
  - the strike's tail does not say it is swinging.
- **What a guard brings.**
  - **Its weight** comes from numbers the weapon already has: the default-grip heavy attack's base momentum × 1.15 (`guard.momentum_pm`) + the weapon's length in mm × 0.55 (`guard.length_pm`). That gives a sword 1070, a dagger 407, a mace 1288, a morning star 1365, a two-handed spear 984 (× 1.3 in two hands) and a glove 325.
  - **How much of that weight meets the blow:** half for a blow travelling along the weapon (`guard.glance_pm`), all of it for one straight across, and in between by angle.
  - **How far the guard has risen** decides how much of that it brings over what a carried weapon brings.
  - Then two hands and leverage apply as for any struck weapon (section 24), and 3B-1's clash rule decides, unchanged.
- **Load, knocked open and push.**
  - Each meeting loads the guard with what it took off the blow: the lesser of the blow and what the guard brought.
  - The load drains at 100 a second (`guard.drain_per_s`).
  - Past the weapon's weight with hands × 1.2 (`guard.hold_pm`), the guard is knocked open:
    - it is down;
    - for 1.05 s (`guard.open_ms`) the body's guard lines and its strikes are refused (`guard: body N is opened`, and `strike: opened`, which is quiet in the browser);
    - its weapon counts as carried;
    - in the browser its weapon arm is thrown along the blow, and it cannot attack or guard and moves at the crouch's pace.
  - Each stopped or met blow pushes the blocker back, along the floor straight away from the attacker, by up to 170 mm (`guard.push_mm`) × what the guard took ÷ its weight. The push stays inside the walls.
  - Until the final review the push followed the blow's travel (the plan's call 9). The clone's slash runs across the blocker, so 20 blocked blows moved the reviewer 0.72 m sideways and 0.04 m back. The owner's words were "I'd expect to be pushed back slightly", so the direction now runs from the attacker to the blocker. The knocked-open arm is still thrown along the blow.
  - A guarding body gets no clash record: it was not swinging, so its guard stays up.
- **Bare hands.** `F` raises the forearms. The server places no solid for them, so they are flesh: no clash, push, load or opening. Gloves are solids and do all four.
- **The guard is lowered and told** on a strike of your own, on death, on unconsciousness, when a hand is lost or dropped, and on a swap or grip change (lowered and raised again with the new weapon).
  - `R` clears every guard.
  - A new connection lowers every guard, so a reloaded page starts with none.
  - A refused guard line is sent again after 0.3 s.
- **Crouch.**
  - `C` lowers the body by 0.3 m (`crouch.drop_mm`) over 0.15 s (`crouch.ms`), feet kept.
  - Crouched you walk at most 0.8 m/s (`crouch.speed_mm_s`), with no run, dash or jump, and no crouch in the air.
  - Swings come from the lower shoulder; an overhead aim asks for the hovered height plus the drop.
  - A body in an injury posture (kneeling, sitting, lying, crumpled) ignores the crouch.
  - Nothing about the crouch is stored or sent.
- **The clone crouches** only to strike a downed player:
  - it stands closer over one: 0.8 of its usual distance from the body's middle, but its goal is never nearer the downed head than its own radius plus 0.25 m (`Mortal.HEAD_MARGIN` 0.15 + `Mind.HEAD_SLACK` 0.1; see the next point);
  - it aims half way up the downed body;
  - it never crouches against a standing player and never guards by its own mind.
- **A downed head is kept clear of the clone** (from 3A, `main.js`): while the player is off its feet, its body is eased back along its facing until its head is 0.15 m beyond the clone's body (`Mortal.HEAD_MARGIN`, now shared with the clone's mind).
  - Until the final review the closer stand-off put the clone over the head. The push moved the body, the clone followed, and a lying player facing the clone was pushed across the arena into the wall. In the reviewer's play that was 10.75 m in 15 s with no key held, the legs ending through the wall and the first-person eye inside the clone; on the stage's base the same body moved 0.00 m.
  - Fixed and tested: the goal clears the head for every downed posture, facing and weapon. The mind and the push driven together for 6 s leave the body where it lies; without the fix it moved up to 7.15 m.
- **The low-aim dip is gone.** A low aim used to lower the whole body, by up to 0.3 m, and lean the waist in. Now only the arm aims. The lowest reach standing / crouched: slash 0.91 / 0.61 m, spear 0.92 / 0.62 m, dagger 0.82 / 0.52 m. With the dip, the lowest standing reach was 0.39 / 0.57 / 0.47 m.

### Stored data and wire

- **A new table, `guards`:** per body, since when it has guarded (0: down), its load, when that was last worked out, and until when it is knocked open.
- **Versions.** `FORMAT_VERSION` 37 → 38, `SCHEMA_VERSION` 12 → 13.
- **Knobs.** 82 → 93: eight `guard.*` and three `crouch.*`.
- **New browser line:** `guard <body> <0|1>`, stamped on arrival. At most 20 a second per connection; past that it is refused with `guard: slow down`.
- **The `clash` frame's tail.** It gains ` g <push_mm> <open_ms>` when the struck weapon was guarding, for example `clash\n2 1 B 0 0 -835 -533 -136 g 87 0`. `open_ms` is greater than 0 when the blow knocked the guard open, counted from the meeting.

### Calls made while planning (the plan's 1-20, in short)

1. The guard is one row per body (`guards`).
2. It reaches the server as `guard <body> <0|1>` lines; its place is the pose in the other fighter's strike line.
3. When a guard counts (above).
4. Its weight comes from the heavy attack's base momentum and the weapon's length; there is no weapon column.
5. What it brings: carried plus the rest of its weight met as squarely as the blow crosses it, as far as it has risen; then hands and leverage.
6. The outcome is 3B-1's clash rule, unchanged; a guarding defender gets no clash record.
7. Load, drain, knocked open; the blow that knocks it open is still resolved as it stood.
8. What "knocked open" means, on both sides.
9. The push is in the `clash` tail; the browser moves the blocker, the server moves no body.
10. A body's own strike lowers its guard; a new connection lowers every guard; `R` clears them.
11. Bare-hand guards are flesh; gloves are solids.
12. The guard poses: six families, three keys each, swept by the look.
13. What you can do while guarding.
14. The crouch is a layer on the pose, not a sixth posture.
15. The crouch's numbers.
16. The dip goes, whole.
17. The clone crouches only to finish a downed player.
18. A crouched body aims like a standing one, the drop lower.
19. The keys.
20. The owner's mace example is tried the way the keys allow: take the mace from the rack and strike the clone's `B` guard; the mace on the player's guard is pinned by a recorded-line server test.

### Calls made while building

- **The clone's slash comes down the player's left side, so the guards were moved there** (Task 5b). Before, the clone's blade cut the guarding hand or forearm first: 0 of about 30 mind blows met the guard. After, 48 of 50 did, none cutting the hand or forearm. The poses are shaped to that one attack (see the open decisions).
- **The clone downs a player at closer range.** It stands 0.8 of its usual distance over a downed player and aims half way up the body (`Mind.DOWN_*`, constants in `mind.js`), because its blows on a kneeling player otherwise passed over it.
  - As built in Task 2 this fought the head push and shoved a downed player across the arena. Since the final review the stand-off keeps clear of the push.
  - The game's own contact test from the corrected stand-off (`a_crouched_clones_light_swing_passes_through_a_downed_body`, touches over 4 frame phases × 4 facings):

    | weapon | kneeling | sitting | lying |
    |---|---|---|---|
    | sword | 16 | 16 | 13 (was 14) |
    | mace | 16 | 16 | 16 |
    | spear | 12 | 16 | 0 |
    | dagger | 12 | 12 (was 16) | 0 |
- **A left-handed one-handed blade got its own guard keys** (cherry-picked as `632df6f`), tuned against the right-handed clone's slash only.
- **The calibration** (Task 6) changed five knobs:

  | knob | planned start | now |
  |---|---|---|
  | `guard.momentum_pm` | 1000 | 1150 |
  | `guard.hold_pm` | 2000 | 1200 |
  | `guard.drain_per_s` (per second) | 150 | 100 |
  | `guard.push_mm` | 250 | 170 |
  | `guard.open_ms` | 500 ms | 1050 ms |

  - **1150** keeps the one real meeting of a light with a glove stopped at every roll.
  - **1200 and 100 a second** make the owner's mace knock a sword guard open on the third blow, and let the clone's heavies reach it in play, while lights alone do not.
  - **170** keeps the mace's push at 100 mm or more and the sword heavy's near 80 mm, so a pushed guard is not walked out of the next blow's way.
  - **1050 ms** makes the opening long enough for a light to land in it. After the knocking heavy, your own recovery drops presses for about 0.68 s, so a light pressed at once reaches the clone about 0.94 s after the meeting. At 0.9 s it landed only because the clone's guard was still rising. An uncharged heavy pressed at once (about 1.17 s) meets the guard raised again.
- **The examples are recorded as the browser builds them** (`game/client/tools/record-guard-lines.mjs`, pinned `game/client/test/fixtures/guard-lines.json`). The clone's sword light, sword heavy, mace light and mace heavy:
  - uncharged and at `L`'s 510 per mille;
  - aimed at the head, the chest and the legs (0.6 m);
  - from the clone's stand-off for its weapon (0.85 of its reach: 1.12 m for the sword, 0.97 m for the mace);
  - into six guards (one-handed sword, two-handed sword, dagger, spear across, gloves, one-handed mace) at three levels: 432 lines.
  
  The gloves' lights never met a glove in those lines, so six more lines were recorded aimed where a light does meet one (`guard-lines-gloves.json`). The server tests replay all of them at rolls 850, 1000 and 1150.

### The owner's examples, at the calibrated knobs

All the clone's blows into the player's guard; rolls 850 / 1000 / 1150 of the blow. S stopped, B both stop, T goes through (keeping that many per mille).

| Example | Blow and charge | At the planned knobs | Now | Holds |
|---|---|---|---|---|
| A mace on a sword guard pushes it back | mace heavy, uncharged, at the chest, on the middle one-handed sword guard | B, B, T276; push 164 mm | B, B, B; push 106 / 111 / 111 mm | yes |
| … half charged keeps under 60 % | the same at 510 | T440, T524, T586 | T397, T488, T555 | yes |
| … and knocks the guard open on the 3rd to 5th | 510, one every 2.5 s | the 6th | the 3rd (each roll; the uncharged heavy also the 3rd) | yes |
| A dagger guard stops almost nothing | every recorded blow | met: 0 of 72 high, 6 of 72 middle, 6 of 72 low | the same | yes |
| … a heavy that meets it beyond its middle goes through | sword heavy, uncharged, at the head, low dagger guard, met 89 % along | T509, T583, T637 | T466, T546, T605 | yes (the only such line) |
| A spear across stops a lot | sword heavy, uncharged, at the chest, middle spear guard, met half way along | S, S, S | S, S, S | yes |
| … the mace half of it | mace heavy, uncharged, at the chest | no meeting | no meeting | **no**: pinned as it is (open decision 2) |
| Gloves stop light blows | mace light, uncharged, aimed at 1.8 m, 0.2 m beyond its stand-off | B, B, T266 | B, B, B | yes, on this one meeting; **a sword light on a glove was never met** (below) |
| … a sword heavy goes through weaker | sword heavy on a glove | T647-T772 | T606-T745 | yes |
| A blow at the legs under a high guard lands | every legs line on a high guard | the same cut as with the guard down, for 5 guards | the same | yes, **without the two-handed spear** (open decision 3) |
| Lights alone never open a guard | sword light once a second for 30 s, middle sword guard | never | never, stopped every time | yes |
| 3B-1's four examples | | pass | pass, untouched | yes |

- **The gloves.** The six sword lights recorded where the browser's contact test meets a glove first meet it at its very end, and the server reaches flesh there first, so they come to no clash. So "gloves stop a light" is shown only for a mace light.
- **Named tests:**
  - `owner_example_a_mace_on_a_sword_guard_pushes_back_and_opens_it`
  - `owner_example_a_dagger_guard_stops_almost_nothing`
  - `owner_example_a_spear_across_stops_a_lot`
  - `the_maces_heavy_passes_inside_a_spear_guard` (today's truth)
  - `owner_example_gloves_stop_a_mace_light_and_a_sword_heavy_goes_through_weaker`
  - `a_blow_at_the_legs_under_a_high_guard_lands`
  - `lights_alone_never_open_a_guard`

### What play showed

All in the browser at 60 frames a second on the real clock, by the Task 6 builder, keys sent by script. Forced: the look only (there is no pointer lock in the test browser): turned to face the clone every 10 ms where it says "facing", and steered while `W` was held. Not forced: positions, weapons, knobs. Every count below was reached by play unless it says otherwise.

- **`F` at chest height against the fighting clone, two minutes, facing it.**
  - Two runs: 63 and 63 blows; all 126 met the guard.
  - Outcomes: 99 stopped, 19 both stop, 8 went through.
  - Pushes: 11 to 96 mm.
  - The guard was knocked open 6 times. In the first run that came after 4, 5, 4 and 4 of the clone's heavies (with lights in between); in the second after 11 and 6, because the mind's heavies came further apart and the load drained.
  - Every wound (8) came from a charged heavy going through the guard; none got round it, and none cut a hand or forearm.
- **The same without turning:** 65 blows, 10 met the guard, 45 wounded, 7 cut a hand or forearm. The player ended lying.
- **`L` on the held sword guard** (pressed every 1.65 s so the mind had no turn): knocked open on the 3rd (B, T, T).
- **The mace from the rack, `B` held, uncharged `G`:**
  - knocked open on the 3rd blow at the 0.9 s opening, and on the 4th twice at 1.05 s;
  - a mace light pressed at once after the opening reached the clone about 1.15 s after it and was stopped by the guard raised again: **with the mace, nothing lands in the opening**;
  - with the sword, knocked open on the 4th and the 3rd, and a light pressed at once landed (sent about 0.94 s after; the guard was back up at 1.05 s).
- **A dagger guard against `K` and `L`, 10 each:** 0 and 0 met.
- **A guard at the wrong height.**
  - Crouched with a low guard against `K` (10): 0 met, 8 wounded.
  - Standing with a high guard against `K` (10): 0 met, 8 wounded.
  - Crouched with the middle guard against `K` (10): 10 stopped.
- **The clone over a lying player** (downed by its own blows: both legs' stand taken by wounds, top 0.57 m):
  - head toward the clone, 0 of 10 wounded;
  - facing away, 10 of 10;
  - side on, 7 of 10.
  - In 7 runs the real mind never left the player kneeling or sitting.
- **Walls.** With your back to a wall (7 blows) or in a corner (6 blows), all on the guard. Afterwards you walk out freely (5.45 m in 2 s).
- **Guard state.**
  - `R`, a grip change, a lost hand and a swap at the rack, each with `F` held: the guard went down and came up again within about 0.16 s.
  - A dropped connection: raised again 1.2 s later.
  - A reload: the server's guard was down (the clone's next 4 blows met nothing).
  - Death: lowered 0.13 s after.
  - `F` and `B` toggled every 50 ms for 2 s: no refusal.
  - The one console warning in the session: a clone guard raised a few ms before the server's opening ended, refused, and raised again 0.3 s later.
  - Not reached: unconsciousness then waking with `F` held.
- **Crouch.**
  - With every grip: down 0.300 m, 0.74 to 0.76 m in a second of walking, up on release.
  - Held through `R`: crouched again.
  - Through death: up while dead, crouched again after `R`.
  - Through a reload: the new page stands.
  - Lying: ignored.
  - A crouched light aimed low at the clone guarding with `B` cut its guarding left hand, low on its left, not its legs.

**After the final review's fixes** (the builder's play, same method, 62.6 frames a second; forced: the look only):
- **The push is back.** Each of 6 blocked blows measured on its own moved the player straight away from the clone by exactly its push (14 to 90 mm) and 0.000 m sideways.
- **`F` facing the fighting clone for 2 min:**
  - 68 blows, 68 met the guard (S 53, B 13, T 2);
  - knocked open twice;
  - 2 wounds, both through the guard;
  - the player moved 2.32 m back over the run (the clone following) and 0 m sideways.
- **Heavies to knock a guard open.**
  - Yours under `L`: the 3rd (B, T, T + open was before; now T, T, T + open). In a second run, mixed with the mind's own heavies, the 4th heavy in all.
  - The clone's `B` guard under your `G`: the 4th, 3rd and 4th.
  - Unchanged from the calibration's figures, so `guard.hold_pm` stays.
- **Downed alive** (lying, by wounds, no key held), 35 s each:
  - facing the clone: moved 0.000 m, the clone no nearer than 1.08 m, 14 of 19 blows wounded;
  - facing away (a fresh body): moved 0.000 m, 17 of 20 wounded;
  - side on (a fresh body): moved 0.000 m, 13 of 16 wounded before it died.
  - A second 35 s facing away on the already-carved body: 0 of 18. The clone strikes the same spot, carved out by then.
  - Kneeling and sitting were not produced.

**The final reviewer's play** (a separate session at f4f4c17, before these fixes; forced: the look only):
- `F` facing the fighting clone: 20 of 20 blows met the guard (S 14, B 2, T 4). The 6th heavy knocked it open and the wound put the reviewer on the ground about 73 s in.
- Lying with `F` still held: **0 of 35** blows met the guard and all 35 wounded.
- Back to a wall and in a corner: 16 of 16 met.
- Each weapon's middle guard against the fighting clone, 13 to 14 s each:
  - mace 6 of 6 stopped;
  - mace in two hands 5 of 5 met;
  - sword in two hands 6 of 6 stopped;
  - spear in two hands 6 of 6;
  - spear in one hand 6 of 6;
  - dagger 0 of 5;
  - **gloves 0 of 6, all 6 wounded**.
- `B` with `G` knocked the clone's guard open on the 4th, and an `X` pressed at once landed, sent 921 ms after.
- Crouched low lights at the clone took its left hand, never a leg.
- Not reached by the reviewer:
  - the left-hand guard after `H` (its `E` did not find the dropped sword; covered only by `guard-meets.test.mjs`);
  - unconscious then waking with `F` held (by no one);
  - the mace on the clone's `B` guard (the builder did reach it, above).

### Open owner decisions

None of these is settled.

1. **The guards are shaped to the one attack the clone throws** (its slash, coming down the player's left side).
   - Holding `F` while facing the clone, 48 of 50 of its blows met the guard in Task 5b's play and 126 of 126 in Task 6's, none cutting the hand or forearm.
   - The guard only holds while you face the clone: 5 of 38 met it when never turning (Task 5b), 10 of 65 (Task 6).
   - A one-handed sword or mace in the left hand now meets the clone's slash with the weapon first at all three levels, tuned against the right-handed clone's slash only. A dagger or one-handed spear in the left hand still guards on the wrong side (the mirror).
   - The two-handed spear's high guard leaves the head open, and its middle guard holds only within about 6 cm of the clone's usual distance.
   - The gloves cannot get in front of a blow from the side: their middle guard met 0 of 6 of the clone's ordinary blows in the final reviewer's play, all 6 wounding.
   - The low guards sit at about 1.0 m and leave the legs open to a thrust.
   - When the clone throws more than one kind of attack (3E), the guards will need looking at again.
2. **The mace slips inside a spear held across.**
   - From the mace's own stand-off (0.97 m) the clone's uncharged mace heavy at the chest passes inside the middle two-handed spear guard and cuts the upper left arm; the spear is met first only with the clone 1.03 to 1.09 m off. Pinned by `the_maces_heavy_passes_inside_a_spear_guard`.
   - More broadly, **at its own stand-off the clone's mace hits the player's upper left arm first, under every guard**. Against the sword guard the server still meets the guard further along the same path (so the owner's mace example holds), but some flesh is cut first.
   - The clone holds a mace only if it picks one up from the floor, so this is seen only after the clone has lost its sword.
   - Options: accept it; a guard pose that reaches further out; the clone standing further off with a mace.
3. **The two-handed spear's high guard catches blows at the legs.** Its shaft reaches down to 0.96 m, sloping down to the left, so the slash meets it on the way down to the legs (8 of 8 legs lines). It is the same pose limit as that guard not covering the head. The example "a blow at the legs under a high guard lands" is judged without it.
4. **"Gloves stop light blows" is shown only for a mace light.** A sword light was never seen meeting a glove the server agrees with.
5. **The opening's length and what lands in it.**
   - At 1.05 s, after a sword heavy knocks a guard open a light pressed at once lands, but a heavy does not, and with the mace (slower recovery) nothing lands.
   - Per weapon and grip openings are 3B-3's: built, see section 26 (the parry's opening; knocked open stays 1.05 s).
   - The stronger blow on an opened body (× 1.5) is not built: built in 3B-3, see section 26 (it applies to a body knocked open too).
6. **A guard held on the ground stops nothing.** The guard poses are laid out for a standing body, and a downed body poses the same standing guard. In the final reviewer's play, 0 of 35 of the clone's blows met a lying player's raised guard and all 35 wounded. The spec's call is that a downed body can block from the ground with what it holds. A ground guard is a later pose task.
7. **The push's direction.** It is now straight back from the attacker (the owner's "pushed back slightly"), overruling the plan's call 9 (along the blow, which in play was mostly sideways). Is back, and this much (14 mm for a light, 70 to 100 mm for a heavy), right?
8. **3B-1's four open decisions are unchanged and still open** (section 24): the carried sword in the way, swing against swing at the clone's distance, the thrust factor, and the two mace examples. The guard's weight now exists beside the thrust factor; it does not replace it (the plan's ruling R-C).

### Known and left

- **The pose limits come from the joints:**
  - the two-handed blade or mace guards at middle and high are nearly alike and read like "port arms";
  - the two-handed spear's rear arm sticks out sideways, and its high guard reaches down to 0.96 m (open decision 3);
  - the one-handed spear's high guard is barely higher than its middle;
  - the fists' low guard is at the chest (about 1.3 m).
- **Pressing attack from a guard pops straight into the swing pose.** In first person the guard never turns sideways.
- **The clone over a downed player.**
  - It crouches only to strike a downed player, and stands closer (0.8 of its usual distance, kept clear of the head push), aiming half way up the body.
  - A lying player whose head is toward the clone was mostly missed before the final review's fix (3 of 40 in Task 2's play, 0 of 10 in Task 6's). From the corrected stand-off, 14 of 19 wounded in one 35 s run.
  - The spear and the dagger cannot reach a lying body even crouched: their lowest reach is 0.62 m and 0.52 m, against a top of 0.38 m.
  - The clone strikes the same spot every blow, so later blows graze.
  - In Task 6's play the real mind left the player lying with a top of about 0.57 m, never kneeling. The browser test's lying body is 0.39 m (0.49 m with one hand not working); the held weapon's arm is not posed in it.
- **Lowest reach:** standing / crouched, slash 0.91 / 0.61 m, spear 0.92 / 0.62 m, dagger 0.82 / 0.52 m. Before the dip was removed: 0.39 / 0.57 / 0.47 m standing.
- **Two sources of "opened".** The browser times the opening from the meeting as it heard it; the server by its own clock. A clone guard raised a few ms early is refused and raised again 0.3 s later.
- **Loads in play depend on the mind's rhythm.** The guard drains between heavies, so with the clone's heavies far apart the guard was knocked open only on the 11th.
- **Smaller items left:**
  - clash and guard records survive a reload briefly;
  - the mind's `DOWN_*` values and the guard line's pacing (`GAP_MS`, `RETRY_MS`) are code constants, not knobs;
  - the browser test's kneeling body (1.345 m tall) is a shin cut off, not what play produced.

### For the owner to judge by eye

Each of these was tried as written in Task 6's play or the final fix wave's. Where play went on past what the recipe says, it says so.

- **Block the clone.** Hold `F`, look at the clone's chest and keep turning to face it.
  - Its blows stop on your sword with a ring and push you straight back a little.
  - Every few of its heavies your guard is knocked open: your sword arm is thrown down along the blow for about a second.
  - Its charged heavies come through the guard weaker and cut you. Sooner or later (in the final reviewer's play, about 73 s in) one of them puts you on the ground, and there your guard does nothing (open decision 6).
  - Does the push read as back?
  - Does being knocked open feel like a punishment you can see coming?
  - Is a guard that lets charged heavies through that much right, and can you tell one is coming?
- **Make the clone guard.** Hold `B`; the fighting clone stops attacking and holds its sword up.
  - `X` (the light) stops on it.
  - `G` (the heavy), clicked as fast as it comes back, knocks the guard open on the 3rd or 4th. Press `X` the moment you can after the last heavy: the light lands. A `G` instead meets the guard raised again.
  - Is about a second of opening right?
- **The owner's mace example, as the keys allow.** Take the mace from the rack (stand at it and hold `E`), hold `B` and click `G` on the clone's guard: each heavy pushes the clone about 9 cm, and the 3rd or 4th knocks its guard open. A light right after does not land with the mace (its recovery is longer).
- **Half-charged heavies on your guard.** Hold `F` facing the clone and press `L` as soon as each swing is over: the 3rd half-charged heavy knocks your guard open, and the ones that go through cut you.
- **The wrong height.** Hold `F` looking down (a low guard) or up (a high guard) and let the clone swing at you (`K`): its light, aimed at your chest, meets no guard and mostly cuts you (8 of 10 each way in play). Look level and it stops.
- **Crouch.** Hold `C`: you drop 0.3 m and walk slowly. Crouched, `F` looking level still stops `K`.
- **A dagger guard.** Take the dagger from the rack and hold `F`: the clone's blows go straight past it.
- **The guards' look.** Check each style in third person (`V`), especially the ones in the pose limits above.
- **Down on the ground** (let the clone wound your legs): it stands over you and strikes; your body is no longer shoved across the arena. Does its closer stand-off look right?
- **The gloves' guard:** the clone's sword goes round it every time (0 of 6). The owner's own example was that gloves offer a lot of area. The gloves' guard also fills most of the first-person view, and the two-handed spear's is almost out of it: are both acceptable?
- **The clone's swinging arm** passes right in front of your eyes while you stand and block.
- **A crouched low swing** takes the clone's hand or forearm, not its legs.
- **Everything about motion,** the guard poses in third person included. The builders and the reviewer judged from logs and stills only, and the reviewer's third-person stills were too small to judge the poses.

## 26. Parry (stage 3B-3, 2026-11-15)

3B-3 is the third plan of the 3B design (`docs/superpowers/specs/2026-11-14-stage-3b-clash-block-parry-design.md`, section 5 and the parts of 2, 3, 4, 7, 8, 9, 10 and 11 about the timed block, the opened-up state and the deeper cut; the plan is `docs/superpowers/plans/2026-11-15-stage-3b3-parry.md`). A fresh press of `F` that raises the guard shortly before a blow physically meets it parries the blow: the blow stops there, the attacker is knocked back about a long step and "opened up" for a time its weapon and grip give, and any blow on an opened body (parried, or with its guard knocked open as in section 25) is resolved with half as much force again, so it cuts deeper. `B` tapped makes the clone parry in the same way. The plan was built without the owner's approval, on the owner's "keep going" (its ruling R-A), so everything below that is a choice is the controller's, not the owner's, and is open.

### What was built

- **Keys.** No new key.
  - `F` pressed (not held from before) parries a blow that meets the guard soon after. Against the clone's light (`K`, or its own lights when fighting): press `F` as the clone's sword arm starts to come down, between about 30 and 150 ms after its swing starts (2 to 9 frames at 60 a second; the blow lands about 270 ms after the swing starts). Press too early (with the swing, or before it) and the guard has been up longer than the window by the time the blade arrives: it only blocks (a small push back). Press too late (from about 170 ms into the swing) and the guard has not yet risen into the blade's way: nothing meets it and the blow cuts you. Against a heavy held to half charge (`L`) the band is wider in time, about 730 to 910 ms after the press of `L`, because the blade comes down later.
  - `B` tapped (a fresh press) makes the clone parry the same way, if you stand in front of it: tap it about 90 ms after you press `X`. Held from before your swing it only blocks.
- **Only a pressed raise can parry.** The guard line gains a third value, `guard <body> 2`: "raised by a fresh press". The browser sends it for the first raise within 250 ms of the key going down (`Guard.PRESS_MS`); every other raise (the guard back after your own swing, a refused raise sent again, the lower-and-raise under a changed weapon, a reconnect) is `guard <body> 1`. The server marks the raise `fresh` only if the guard had been down for `parry.rest_ms` (300 ms) or was never raised. So holding `F` never parries, re-pressing it within 300 ms of letting go only blocks, and tapping it fast leaves the body unguarded most of the time.
- **The window.** A fresh guard met by a blow no more than `parry.window_ms` (240 ms; the plan started at 150) after the press reached the server parries it. Both times are the server's: the press's arrival, and the meeting (the strike's arrival plus the meeting's share of the line's span). The meeting must be physical: `clash::meeting` on the pose the strike line carries, exactly as for a block. A blade that reaches flesh before the guard cuts that flesh as ever.
- **What a parry does** (the server):
  - the blow is stopped at the meeting, outcome `S`, whatever the clash sum would have said (a charged heavy that would beat a held guard is parried all the same);
  - the parrying guard takes no load and no push, stays up, and is no longer fresh (one parry per press);
  - the attacker gets its clash record as on any `S` (it recovers from the stopped swing), and its guard row is opened until the meeting plus its opening: its strikes are refused (`strike: clashed`, then `strike: opened`, both quiet in the browser) and its guard lines refused (`guard: body N is opened`); its weapon counts as carried.
- **The opening's length** is worked out, not stored: the attacker's weapon's guard weight (section 25) × 1.365 ms per unit (`parry.open_pm`), × 0.7 in two hands (`parry.open_two_hands_pm`), held between 900 and 1900 ms (`parry.open_min_ms`, `parry.open_max_ms`). The owner asked for "like half a second" more after playing it; the figures before that are beside the new ones:

  | weapon | one hand | two hands | before (one / two) |
  |---|---|---|---|
  | broadsword | 1460 ms | 1022 ms | 963 / 674 |
  | mace | 1757 ms | 1230 ms | 1158 / 811 |
  | morning star | 1862 ms | 1303 ms | 1200 (held at the old maximum) / 859 |
  | spear | 1042 ms | 939 ms | 687 / 619 |
  | dagger, gloves, bare fist | 900 ms (the minimum) | — | 600 |

- **What the browser does** with a parry (the `clash` frame's ` p <back_mm> <open_ms>` tail): the attacker is knocked back 0.7 m (`parry.back_mm`) along the line from the parrier to it, over 0.4 s (`parry.back_ms`), quick at first, inside the walls; its weapon arm is thrown out wide to its weapon hand's side and a little back (`Guard.PARRIED_M` 0.8 m), easing out as the knocked-open arm does; for the opening it cannot attack or guard and moves at the crouch's pace. The parrier is not moved and its guard stays up.
- **The deeper cut.** A strike any of whose posed targets is opened (parried, or with its guard knocked open by repeated heavies as in section 25) starts with its momentum × 1.5 (`parry.force_pm`), in the one place the starting momentum is worked out, so both the clash sum and the carving see it. It goes only by the server's clock. A body that is not opened is resolved exactly as before (at 1.5 nothing else changes; at the knob's 1.0 the old expression is used, not a multiply).
- **The clone** parries only on `B`. Its own mind neither blocks nor parries (the spec leaves that to 3E). While it guards or is opened its mind does not attack.

### Stored data and wire

- **`guards` gains two fields:** `down_ms` (when the guard last went down: by a line, by its body's own strike, or by being knocked open; 0 never or unknown) and `fresh` (this raise was a rested press and has not parried). A new connection (`guard::lower_all`) clears `fresh` and leaves `down_ms`, so the first press after a reload may parry.
- **Versions.** `FORMAT_VERSION` 38 → 39 (the stored arena is moved aside), `SCHEMA_VERSION` 13 (no derived view changed).
- **Knobs.** 93 → 102: `parry.window_ms` 240 ms, `parry.rest_ms` 300 ms, `parry.open_pm` 1.365, `parry.open_two_hands_pm` 0.7, `parry.open_min_ms` 900 ms, `parry.open_max_ms` 1900 ms, `parry.force_pm` 1.5, `parry.back_mm` 700 mm, `parry.back_ms` 400 ms (the browser's).
- **The guard line:** `guard <body> <0|1|2>`; `2` is accepted silently under the same rate and refusals as `1`.
- **The `clash` frame on a parry:** `clash\n<a> <d> S <at_pm> 0 <dx> <dy> <dz> g 0 0 p <back_mm> <open_ms>`; the guard tail is kept, empty. From play: `clash\n2 1 S 0 0 -442 -526 -726 g 0 0 p 700 1460`. Without a parry the frame is byte for byte 3B-2's.

### Calls made while planning (the plan's 1-15, in short; all the controller's)

1. A parry is a fresh guard met inside `parry.window_ms` of its raise, at a meeting the blade reached; no weapon is excluded, and a guard the path does not meet is no parry.
2. Only a pressed raise can parry (`guard <body> 2`, fresh only after `parry.rest_ms` down); a `1` is never fresh, and a second press on a raised guard does not refresh it.
3. A parry's outcome is `S` by rule, not by the clash sum; the parrying guard takes no load and no push, stays up and loses `fresh`.
4. The parried attacker is opened by 3B-2's own state (strikes and guard lines refused, weapon carried, slow in the browser).
5. The opening's length per weapon and grip is worked out from the guard weight, not stored.
6. Knocked open (`guard.open_ms`, 1050 ms) stays one knob.
7. The deeper cut is the strike's starting momentum × `parry.force_pm`, for a body opened either way.
8. The knock-back is the browser's, told in the `clash` frame's tail; the server moves no body.
9. The opened-up pose is 3B-2's thrown arm, thrown wide (`Guard.PARRIED_M` 0.8 m).
10. The parry frame keeps an empty guard tail and adds ` p <back_mm> <open_ms>`; without a parry the frame is 3B-2's byte for byte.
11. `B` is a press for the clone as `F` is for the player; held, it guards at least 0.4 s.
12. `FORMAT_VERSION` 39, `SCHEMA_VERSION` 13.
13. A new connection does not stamp `down_ms`: the first press after a reload may parry.
14. "Reachable by a person": against the clone's `K` on a one-handed sword guard, the presses that parry at least 4 times in 5 make a band at least 100 ms (6 frames) wide, and 30 presses scattered ± 50 ms about its middle parry at least 20 times; `parry.window_ms` buys it.
15. Bare forearms cannot parry (no solid); a body on the ground parries as it blocks: not at all.

### Calls made while building and calibrating

- **A `guard <b> 1` on a raised fresh guard keeps it fresh** (Task 1; the controller's ruling): the window runs from the press either way.
- **A press is spent when its raise is sent, and stays `2` within 250 ms of the key going down** (Task 2), so a line held back by the 125 ms pacing is still a press, and never one older than 250 ms.
- **The window was widened from 150 to 240 ms** (Task 4, once, with its reason). At 150 ms, Task 3's play found the presses that parry 4 in 5 only about 50-70 ms wide: a press must come late enough to be inside the window, yet early enough that the guard has risen into the blade's way. The recorded rising guards show where the second limit lies: the clone's light at the chest meets the one-handed sword guard 6 frames (100 ms) into its rise but not 4 frames (67 ms) in. So the band is the window less about 100 ms; at 240 ms it measured 127 ms (below).
- **Where the meeting falls on the sent path** (addendum to the Task 1 review): in the recorded lines almost every meeting is at the very start of the strike line's path (the latest 52 ms into it), and in play the clone's `K` met the guard at 0-2 per mille, `L` at 0-77. So judging the window to the meeting, not to the strike's arrival, costs nothing a press could have had; the rule stands.
- **The opening was lengthened on the owner's word** (after the owner played 2e939d7): `parry.open_pm` 900 → 1365, `parry.open_min_ms` 600 → 900 ms, `parry.open_max_ms` 1200 → 1900 ms, so every opening is about 1.52 times as long and nothing but the lightest weapons is held at a limit. Knocked open (`guard.open_ms`) is unchanged.
- **The examples are recorded as the browser builds them** (`game/client/tools/record-parry-lines.mjs`, pinned `game/client/test/fixtures/parry-lines.json`, checked current by `test/parry-lines.test.mjs`): the clone's sword light, sword heavy and mace heavy, uncharged and at 510 per mille, at the chest and the head, from its stand-off, into the middle and the high guard of the one-handed sword, two-handed sword, dagger, spear across, gloves and one-handed mace, the guard posed as it is 33, 67, 100 and 133 ms into its rise (2, 4, 6 and 8 frames): 576 lines. Each is replayed with the guard a rested press raised that long before the strike's arrival (`parry_lines_table` prints them all).

### The owner's examples, at the knobs as built

Rolls 850, 1000 and 1150 each. The rise is how long before the strike's arrival the press was.

| Example | Lines, charge and rise | Figures | Holds |
|---|---|---|---|
| A well-timed block throws the blow aside (`owner_example_a_well_timed_block_throws_the_blow_aside`) | every sword and mace line on the middle one-handed sword guard that the server meets the guard in (uncharged and 510; rises 33-133 ms, all within the window) | `S` with ` p 700 1460` (sword) / ` p 700 1757` (mace); the blade stopped at the meeting; nothing cut where the browser met the weapon first (flesh before the meeting is cut as ever); the clone opened until the meeting + its opening. 10 line groups parried | yes |
| A block raised too early is only a block (`a_block_raised_too_early_is_only_a_block`) | the 50 fully risen lines (133 ms) that meet a guard, the press 1 ms more than the window before the meeting | the same reply as 3B-2's guard raised a second before | yes |
| A parry that is not in the way is no parry (`a_parry_that_is_not_in_the_way_is_no_parry`) | every line the server meets no weapon in (1264 replays: the early rises, the dagger's) | the same wound as with the guard down, the press still fresh, nobody opened; dagger lines parried: 12 of 288 (4 %) | yes |
| The opening is longer for a heavy weapon in one hand (`the_opening_is_longer_for_a_heavy_weapon_in_one_hand`) | the clone's parried sword light, sword heavy and mace heavy, one hand and two | 1460 / 1022, 1460 / 1022, 1757 / 1230 ms | yes, inside 0.9-1.9 s (the spec's 0.6-1.2 s before the owner lengthened it) |
| A blow on an opened body cuts deeper (`owner_example_a_blow_on_an_opened_body_cuts_deeper`) | the player's 14 recorded strike lines on the standing clone, opened and not | wherever the plain blow removes and crushes 10 or more, the opened one does at least 1.2 times as much (sword light 9-11 → 12-18; sword heavy 54-72 → 75-100; dagger 12 → 15-26) | yes |
| 3B-1's four and 3B-2's seven examples | | untouched, green | yes |

### What play showed

In the browser at 60 frames a second (62.5 measured) on the real clock, through a real socket, by the Task 4 builder, keys sent by script through the page's own key handlers. Forced: the look (turned to face the clone; there is no pointer lock in the test browser) and `clone.evade` 0 (as the tuning panel sets it, so the passive clone stands for its own `K`). Not forced: positions (walked with `W`/`S`), weapons, every other knob. Everything below was reached by play unless it says forced. The band and counts (a)-(g) were measured at the 963 ms opening; the opening does not bear on them.

- **The band against `K`** (100 presses, 5 at each frame from 0 to about 335 ms after `K`; the clone's blow meets the guard 255-289 ms after `K`):

  | `F` after `K` | parried | only blocked | met nothing (cut) |
  |---|---|---|---|
  | 2-22 ms | 1 of 9 | 8 | 0 |
  | **27-154 ms** | **41 of 41** | 0 | 0 |
  | 167-187 ms | 3 of 10 | 0 | 7 |
  | 200-336 ms | 0 of 40 | 0 | 40 |

  **The band: 27 to 154 ms after `K`, 127 ms (about 7.5 frames) wide**, presses 119 to 237 ms before the meeting. At the plan's 150 ms window (Task 3's play) it was about 50-70 ms.
- **A person's hand:** 30 presses at the band's middle (90 ms after `K`) ± up to 50 ms, the offsets drawn once at random: **30 of 30 parried**. The same against `L` (817 ms ± 50): 30 of 30.
- **Against `L`:** the band runs from 727 ms after `L` to past 907 ms (the sweep stopped there), at least 180 ms wide.
- **The fighting clone**, `F` pressed 178 ms before each of its next 20 blows (timing forced from its swing): 16 parried; the 4 others cut the player, 3 of them because the script pressed `F` late and 1 a charged swing. The mind began no swing inside any of the 16 openings.
- **The counter** (opening 963 ms; 10 each): `W` held and `X` at once lands 286-307 ms after the meeting, 10 of 10, removing and crushing 20.8 on average against 10.2 for the same light on a clone not opened from where the parried one ends up; `G` clicked at once lands 446-451 ms after, 10 of 10, 102.3 against 52.2. **With the 1460 ms opening** (5 each): a light, an uncharged heavy and a fully charged heavy (sent 910-928 ms after the meeting) pressed at once all land inside it, and so do two lights in a row (the second sent 880-898 ms after).
- **The player parried** (`X`, `B` tapped about 90 ms after; 10 tries at the 963 ms opening, 3 at 1460, each from in front of the clone): parried every time; knocked back 0.700 m; presses dropped until the opening ends (the first swing began 970-988 ms after the frame at 963). The clone's `K` pressed at once falls short (the player is 1.8 m off), 0 of 5; walking back in first, its light landed only after the opening had ended. `B` held from before: 10 `X`, 0 parried, 10 blocked.
- **What must not parry:** `F` held two minutes against the fighting clone, 52 blows met the guard: 0 parried (knocked open twice). `F` toggled every 100 ms for 30 s: 0 parried. (Task 3: `F` let go and pressed again inside 300 ms: 6 of 6 only blocked.)
- **A wall:** the player as the attacker, its back 0.31 m from where the wall stops it: parried, moved 0.31 m and stopped at the wall, nothing through it, and walked away freely after. (Task 3: the clone knocked back against a wall at 0.4 m and flat against it, held inside.)
- **No well-timed press became a plain block** through the line pacing: of 80 presses inside the band, every raise went as `guard 1 2` within 17 ms and parried.
- **Screenshots** (`.superpowers/sdd/2026-11-15-stage-3b3-parry/t4-*.jpg`): the parried clone in first and third person, the parried player in first person.

### Where the spec and the build differ

- **The window is 240 ms**, against the spec's 150 ms start: at 150 the band a person can hit was 50-70 ms. The owner, having played it at 240: "it's actually quite hard to get the timing right, but doable".
- **The opening is 0.9 to 1.9 s**, against the spec's 0.6 to 1.2 s, on the owner's word ("extend the opening a little more, like half a second").
- **Knocked open is not shorter than every parry opening** (call 6): the spec calls a knocked-open guard "section 5's state, shorter"; it stays 1050 ms, shorter than every opening now but the dagger's, gloves' and fist's (900 ms) and the two-handed spear's (939 ms).
- **The opening is derived from the weapon's guard weight**, not set per weapon and grip as the spec's "tuning values per weapon and grip, in data" might suggest: one knob scales them all.

### Open owner decisions

None of these is settled.

1. **The window and the rest.** The window is one number (240 ms, "hard but doable") and the rest before a fresh press 300 ms.
2. **A parry stops any blow whatever the weapons**: a dagger guard that a charged mace heavy does meet, pressed in time, parries it. Only the meeting (shape) and the timing decide.
3. **The knock-back against the counter's reach.** 0.7 m puts the parried clone about 1.8 m off; a light pressed at once still lands (`W` held), but the parried player cannot be reached by the clone's `K` at once.
4. **The opening per weapon is derived**, one knob for all; if a weapon should open differently, it needs a data value.
5. **The clone does not parry by its own mind** until the clever clone (3E, designed); only `B` makes it.
6. Sections 24 and 25's open owner decisions are unchanged and still open.

### Owner feedback and what comes next

After playing 2e939d7 the owner said: "Parrying works as expected, it's actually quite hard to get the timing right, but doable — it might be good to increase the window to ~400ms with smaller shields (bucklers), when they exist. I also think we should extend the opening a little more, like half a second".
- The opening was lengthened (above).
- **For later:** smaller shields (bucklers), when they exist in 3D, should parry on a wider window of about 400 ms; so the window will need to be a property of what is held, not one global knob. The window stays 240 ms for weapons.

### Known and left

- **What cannot parry:**
  - holding `F` (or `B`) from before the blow: only a block;
  - pressing it again within 0.3 s of letting go: only a block;
  - bare forearms (no solid: no block, no parry);
  - a body on the ground (its guard poses are a standing body's: no block, no parry);
  - the dagger and the gloves against the clone's slash: their guards barely meet it at all (section 25), so they rarely parry; dagger lines parried 12 of 288 in the recorded replays, and in play neither was tried this time;
  - a guard the blow does not meet (wrong height, not facing the attacker).
- **The clone's `B` guard faces its front.** The passive clone turns to you for `K`, not for `B`: from 0.87 m to one side of its front, 5 of 5 of the player's lights met no guard. Stand in front of it.
- **The opened-up arm in a still.** In first-person stills some 0.3 s after a parry the parried clone's sword hand reads low at its side rather than clearly thrown out wide; it eases out as the knocked-open arm does.
- **The server's opening and the browser's** are timed on two clocks, as in 3B-2; after a reload the server's runs on while the browser shows none (strikes refused quietly).
- Not reached in this build's play: each weapon parrying `K` and each weapon parried (cut by the controller; the server tests and the openings table cover the figures), death, a reload and a dropped socket while opened (Task 3 reached reload and socket, clean), a corner. Also not played this time: re-pressing `F` inside the rest, a blow going through, a weapon swap or grip change around a parry; the clone taking your hand (`H`) while you are opened, and `F` and `B` hammered together; the overhead view and a screenshot of the deeper cut. Task 3 played the re-press (only a block, 6 of 6).

### For the owner to judge by eye

Each was tried as written in Task 4's play at the knobs as built (1460 ms sword opening), unless it says otherwise.

- **Parry the clone's light.** Open the panel (`` ` ``), set `clone.evade` to 0, close it, and press `P` so the clone stands. Walk up in front of it to about a sword's length. Press `K`, and press `F` as its sword arm starts to come down: about 30 to 150 ms after `K` (2 to 9 frames; the middle, about 90 ms, is safest). Tried 3 of 3 (and 30 of 30 scattered ± 50 ms about the middle, 41 of 41 inside the band).
  - Its blow stops dead on your sword and you are not pushed; the clone is thrown back about 0.7 m (it stood 1.78 m off afterwards), its sword arm out to its right, and for its opening (1.46 s with the sword) it cannot swing.
  - Press `F` together with `K` or before it and you only block (a small push back); press it later than about 170 ms and the blade cuts you before your guard is in the way.
  - Is the timing right? The owner found it "quite hard … but doable".
- **Counter it.** On the parry, hold `W` and press `X` at once: it lands and cuts about twice as deep as the same light on a clone not opened. A heavy (`G`), even one held to full charge, pressed at once also lands; so do two lights in a row. Tried 2 of 2 (light), and 5 of 5 each for the heavies.
- **The fighting clone.** Leave the clone fighting (`P`), face it, and press `F` as each of its swings starts down. Tried 5 of 5 (the press timed by script from the swing: forced).
- **Holding `F` does not parry.** Hold `F` before `K`: only a block. Tried 2 of 2.
- **Be parried.** Stand in front of the clone, press `X` and tap `B` about 90 ms later: your sword is flung out to the right, you are thrown back about 0.7 m and for about 1.5 s your presses do nothing and you move slowly. Tried 3 of 3 (thrown back 0.61 m at 250 ms, 0.70 m at 700 ms; an `X` 0.7 s in began no swing; the slow walk was measured in Task 3's play, not this time). Hold `B` from before `X` and it only blocks (10 of 10 at the old opening).
- **A heavier weapon stays open longer** (not tried in play this time): take the mace from the rack and be parried with it (`X`, `B` tapped): about 1.76 s.
- **Does the opened-up state read?** Watch the parried clone's arm in third person (`V`): it should look thrown wide, not just lowered. Tried once, in a still only (`t4-parried-third.jpg`): too small to judge the arm.

## 27. The dash and the breath (stage 3C-1, 2026-11-15)

3C-1 is the first of the two builds of the 3C design (`docs/superpowers/specs/2026-11-15-stage-3c-dash-and-stamina-design.md`, owner-approved; sections 3, 4.1-4.5 and 5; the plan is `docs/superpowers/plans/2026-11-15-stage-3c-dash-and-stamina.md`, Tasks 2-5). The double-tap dash becomes a short, low step on the ground with no cooldown, and each body gets one store of wind ("stamina") that dashing, running, jumping and swinging spend and that rest brings back; out of it, the body gasps for a moment. Wind is shown on the bodies, not on a bar: they breathe faster and deeper, sag, and in a gasp bend forward with the weapon low. A testing switch draws two bars. Nothing about wind weakens a swing or a guard yet, and nothing about it reaches the server in a strike: that is 3C-2 (Tasks 6-9; the server's half, Task 6, is already in and invisible at full wind). The owner has played the dash ("it feels good") and wind's slowdown ("it feels right so far") before this section was written; the breathing and the bars (Task 5) have not been played by the owner yet.

**Changed since the owner played it (3C-2's calibration, section 28):** the wait before wind comes back, `wind.rest_ms`, is now 1.4 s, not the 1 s the owner played (empty to full still takes about 6.2 s once it starts, now 7.6 s from the last spending instead of 7.3; six dashes and fifteen lights still gasp; a dash's gasp no longer gets any wind back during itself). The figures below are as 3C-1 built and played them.

### What was built

- **The dash** (Task 3). Double-tap a direction: the body steps about 2.5 m in 0.2 s (12.5 m/s, `move.BOOST_SPEED`, `move.BOOST_MS` 200), leaving at 6 m/s (`move.BOOST_EXIT`; a runner keeps the run), so a tap alone stops about 3.6-3.8 m away. Another dash can start the moment one ends (`move.BOOST_COOLDOWN` 0). Only on the ground: a double tap in the air does nothing and costs nothing. Not while crouched, guarding or opened (as 3B). The body ducks through it: the hips drop up to 0.35 m (`dash.drop_mm`), eased in over the first quarter and out over the last, through the crouch's own leg solve, so the drop is in the drawn pose, the contact test and the pose a strike line carries (measured in play: the passive clone's light carried the player's lift at −212 mm mid-dash, against −3 to −11 standing). Sideways the drop is 0.24 m: the leg trailing out cannot reach the floor lower (rig reach, `Crouch.dashDepth`). The dash and the crouch do not add: the body takes the deeper of the two.
- **Wind** (Task 4, `game/client/wind.js`, both bodies through the same functions). A store from 0 to the body's capacity (a whole body's 1000; lung wounds lower it in 3C-2). Costs: a dash 180, a jump 60 (each autohop too), a light swing 70 and a heavy 140 plus up to 100 for its charge, paid when the swing is let go; running (`Shift` with a direction on the ground) 35 a second, holding a charge 40 a second. After any spending, recovery waits 1 s, then runs 160 a second (a raised guard, 40 % of that); empty to full takes about 6.3 s after the wait. Below half a whole body's store (`wind.fresh_pm`) the dash is slower (half as long at empty), the jump lower (0.6 of its height), and the run sinks toward a walk. A cost bigger than what is left takes what is left and starts **the gasp**: 1 s in which the body walks at the crouch's pace with no run, dash or jump (a dash's gasp starts when the dash ends). `R`, a reload, death and unconsciousness give a full store.
- **The breath** (Task 5). `Wind.breath` turns each body's store into how it breathes, and `Motion.angles` poses it on top of the walk and before the crouch, on both bodies:
  - how hard it breathes follows how far the store is below a whole body's 1000: from 0.25 breaths a second and a breath that barely moves anything (fresh) to 1.6 a second and the full depth (empty or gasping); it follows the store over about half a second, so a dash deepens the breath over a moment rather than in one jump;
  - breathing in, the chest rises (the waist leans back up to 2.5° at full depth, forward as much breathing out) and the arms lift a little from the shoulders (3°); breathing out, the whole body sinks up to 25 mm on its knees (the feet stay put; none while dashing or in the air);
  - below the fresh mark the spine bows forward (up to 6°), the free arms hang closer, and the carried weapon hangs up to 80 mm lower (both bodies; not under a raised guard, which takes it up as it rises; not during a swing);
  - **the gasp**: over 0.15 s the waist bends forward as far as it goes (about 30°, its limit), the head is pulled down by 25° from where it looks, and the carried weapon drops to a low carry by the thigh (0.25 m lower, or as low as the arm reaches); it eases out over 0.3 s when the gasp ends;
  - in first person the eye sinks up to 15 mm breathing out, at full depth;
  - a gasping body is heard, for a blind player's sonar, at its chest as its gasp starts and again at its middle (a new noise kind, `breath`, reach 3 m).
- **The testing bars.** `wind.show` (off by default) set to 1 in the panel draws two plain bars at the bottom left, the clone's above yours, each filled to that body's wind and marked at its capacity.

### Stored data and wire

- **Nothing stored.** `FORMAT_VERSION` 39 and `SCHEMA_VERSION` 13 unchanged.
- **Knobs** 102 → 127 (Task 2): the 25 `wind.*` and `dash.*` knobs (call 2 below) and new defaults for the four `move.BOOST_*`. The server reads only `wind.fresh_pm`, `wind.force_floor_pm`, `wind.guard_floor_pm` and `wind.raise_pm` (3C-2's); everything else is the browser's.
- **The server's 3C-2 frames** (Task 6, in this branch; the browser reads them since Task 5): the `clash` frame's guard tail carries a third number, what the guard took in whole units of momentum, a parry's too (`clash\n2 1 S 412 0 0 -6 1000 g 13 1050 501`, `clash\n2 1 S 380 0 835 -533 136 g 0 0 97 p 700 1460`); each `caps` line carries a fourth integer, the per mille of the torso's lung voxels still intact (`caps\n1 65535 255 1000\n2 4087 192 995\n`). The browser keeps both in what it decodes and uses neither yet. A strike line may end in a wind tail ` b <attacker_wind> <m> {<body> <wind>}`; today's browser never writes one (3C-2).

### Calls made

The spec's own **(call)** lines (section 3: the short low ground-only dash, no cooldown, the exit speed of 6 m/s and the weaker lunge, the eye and aim dropping with the body; section 4: the store and its figures, the measure against a whole body's 1000, the gasp; section 5: the breathing layer, the gasp pose, the bars), and the plan's, none ruled on by the owner:

1. One plan, two builds: 3C-1 (this section) and 3C-2.
2. The 25 knobs and their start values (`wind.dash` 180, `wind.light` 70, `wind.heavy` 140, `wind.charge` 100, `wind.jump` 60, `wind.hold_per_s` 40, `wind.run_per_s` 35, `wind.block` 160, `wind.regen_per_s` 160, `wind.guard_regen_pm` 400, `wind.rest_ms` 1000, `wind.fresh_pm` 500, `wind.gasp_ms` 1000, `wind.dash_floor_pm` 500, `wind.force_floor_pm` 600, `wind.windup_pm` 1400, `wind.guard_floor_pm` 600, `wind.raise_pm` 1400, `wind.jump_floor_pm` 600, `wind.lung_gain` 35, `wind.lungs_floor_pm` 150, `wind.clone_rest` 250, `wind.clone_ready` 700, `wind.show` 0, `dash.drop_mm` 350).
3. The dash's defaults: 12.5 m/s for 200 ms, out at 6, no cooldown.
4. Strength is one number, 1 at or above the fresh mark, wind ÷ fresh below it, 0 in a gasp; each weakened thing goes from its floor at 0 to whole at 1.
5. A tired dash is slower, not briefer (so the lunge's window is unchanged); a tired jump is lower.
6. Spending follows what the movement did, not what was asked (a refused dash or hop costs nothing; every autohop costs).
7. The gasp never sends the crouch's `down` (it would end the dash that caused it); it walks at the crouch's pace instead, and a dash's gasp starts when the dash ends.
8. The dash's drop and the crouch's do not add.
12. The breath noise is pushed only for a gasping body, at its start and its middle, reach 3 m.
- R5. The test keys (`K`, `L`, later `T`) cost the clone wind whether it fights or is passive; nothing a passive clone does by itself costs anything.
- R8. The server's 3C-2 task ran beside 3C-1; the owner plays 3C-1 before 3C-2 is shown.

Made while building (the builders' and controller's, not the owner's):

- The sideways dash drops 0.24 m, not 0.35 (rig reach; Task 3, ruled by the controller).
- Running is `Shift` and a direction held on the ground (what is asked, not the speed reached), so it drains against a wall too (Task 4).
- Recovery waits the full second even during a gasp (Task 4; left as built after the owner's "feels right so far").
- The waist cannot bend 35° (its limit is 30°): the gasp bends it to half a degree short of its limit, room kept for the breath's swing, and the head goes down by 25° more than its look (Task 5).
- The rig has no joint that lifts a shoulder: "the shoulders rise 25 mm" is built as the whole body sinking 25 mm on its knees breathing out, plus the arms lifting 3° breathing in (Task 5).
- The breath follows the store over about half a second rather than jumping at a spend (Task 5).
- The dash's drop for each frame moved out of `main.js` into `Crouch.dashFrame`, and a dash cut short now rises at its own depth's pace (sideways 0.24 m clears in the same 50 ms as 0.35 m ahead) (Task 5).

### What play showed

At 60 frames a second on the real clock (62-63 measured), through a real socket, keys sent by script through the page's own key handlers, at the default knobs. Forced: the look (turned by setting it; there is no pointer lock in the test browser). Everything else below was reached by play unless it says forced.

- **The dash** (Task 3): 2.50 m when it ends, 200 ms, deepest drop 0.350 m backward, 0.240 m sideways; two dashes back to back 6.19 m; refused in the air, crouched and guarding; a click just after a dash, or 80 ms into it, is still the lunge.
- **Wind** (Task 4): double taps 0.4 s apart leave 820, 640, 460, 280, 100: **the sixth gasps** (Task 5 played it again: the same, 6). The fifteenth light swing in a row gasps (the clone's `K` too, Task 5: 15). Running gasps after 28.6 s (top speed 8.0 m/s for 15 s, then sinking to about 4). The gasp lasts 1.0 s, walking 0.81 m/s; empty to full 6.26 s after the wait. A tired dash is 2.50 / 1.88 / 1.25 m at wind 1000 / 250 / 0 and a jump 1.20 / 0.72 m at 1000 / 0 (wind set directly: forced).
- **The breath** (Task 5): the player's breath went from depth 0.05 at a whole store to 1 in the gasp, sag to 1; the two breath noises came 513 ms apart; the clone's breath followed its `K` swings (depth 0.74 and sag 0.44 at 279 wind; 0.83 and 0.65 at 175). The bodies were judged in still screenshots from the side (`.superpowers/sdd/2026-11-15-stage-3c-dash-and-stamina/t5-fresh.jpg`, `t5-tired.jpg`, `t5-gasping.jpg`: the clone fresh, tired at 175 after twelve `K`, gasping after fifteen): in profile the gasp is plain (bent forward, knees bent, sword low); tired is subtler (the chest high on the in-breath, the head back, the sword a little lower). **Seen from in front** (the usual third-person view of the clone), a gasp reads mostly as the sword dropping low; the forward bend is foreshortened and hard to tell from fresh. Screenshot timing and the side view were set by script (forced); the gasps were reached by play.
- **The bars:** `wind.show` 1 (set in the panel) drew both bars, matching the stores (yours 0.64 after two dashes, the clone's 1.0); set back to 0, none.
- **`R` and a reload** refill both stores (1000 at once, no gasp due).
- **3B still works with the new frames:** with the clone fighting and `F` held, its blows met the guard and pushed (15, 15, 96 and 27 mm); the player's `X` with `B` tapped after it was parried (thrown back 700 mm, opened 1460 ms); `H` took the player's sword hand: the `caps` frame arrived (`1 62463 253 1000`) and the sword fell. Console clean.

### Known and left

- **The duck against the clone's slash.** The clone's sword swing is a diagonal slash at the chest; against it a dash protects by distance, not by ducking. A level blow at head height passes over a dashing body (pinned by tests in all four ways), but nothing the clone does today swings level at the head; the duck was not seen to save anyone in play.
- **The lunge is weaker.** A lunge gets the attacker's speed toward the target added to its blow (10 whole units per m/s for the sword). Worked out from that rule, not measured in play, for the sword's light (88 at roll 1000): thrown in the dash, 88 + 125 = 213 now against 88 + 400 = 488 before (12.5 against 40 m/s); thrown just after it, 88 + 60 = 148 against 88 + 130 = 218 (out at 6 against 13 m/s). How much weaker it should be is the owner's to judge (`move.BOOST_EXIT`, `strike.speed_gain`).
- **`dash.drop_mm` above 400 mm** (above 240 sideways) is silently held to what the legs reach, though the knob's range is 0-600. **`move.BOOST_COOLDOWN`** is still a live knob, 0 by default; above 0 it brings the cooldown back.
- **The gasp after swings and running recovers nothing:** recovery waits 1 s after any spending and the gasp lasts 1 s, so only a dash's gasp (it starts 0.2 s after its spend) gets a little back (31 wind measured).
- **The gasp does not brake the dash before it:** the body slides out of the sixth dash at its exit speed for about 0.6 s, so the slow walk is felt only in the gasp's second half.
- **Running drains while `Shift` and a direction are held, even against a wall**; a dash into a wall still costs its 180.
- **A gasp from a swing is hidden by the swing:** the swing's own waist pose rules while its recovery runs, so the forward bend shows only once the swing is over (the weapon drops as soon as no swing runs).
- **The gasp's head** goes down 25° from where the body looks; the clone looks at your head, so its gasping head stays fairly level while its back bends.
- **The breath reaches the server in the pose.** A strike's carried pose includes the breath (at most about 0.15° at a whole store, up to 25 mm lower and the waist bent in a gasp). Nothing about wind is in the strike line at full wind, and the recorded fixtures are untouched.
- Not played this time: the longer counts (running to a walk, the refill time, dashing back from the clone's swings), death or going down mid-dash, the overhead view's bars, the breath in first person (only its numbers).

### For the owner to judge by eye

- **Dash until you gasp.** Press `V` for third person and double-tap `A`/`D` six times, about half a second apart: the sixth leaves you gasping for a second, unable to dash or jump, walking slowly. Turn so you see your body from the side (the look turns the camera before the body follows) to see it bent forward, heaving, weapon low; from straight behind it is harder to see.
- **Fresh and tired.** Fresh, the body is nearly still. As wind falls it breathes faster and deeper and the shoulders and weapon sag. In first person the view rises and falls a little when you are out of breath.
- **The clone.** Press `P` (passive), stand to its side about two sword lengths off, and press `K` fifteen times about 0.75 s apart: it breathes harder as it swings, and the fifteenth leaves it gasping, bent over with its sword low (`t5-gasping.jpg`). Its swings cost it wind; nothing weakens yet.
- **The bars.** Open the panel (`` ` ``), set `wind.show` to 1: two bars at the bottom left, yours lowest, the clone's above, each with a mark at its capacity. Do they agree with what the bodies show?
- **Is the gasp readable from in front?** From the front the bend foreshortens; if it should read there too, the head going down further or the knees bending more is the place to change.
- **The lunge.** A click just after a dash still lunges, weaker than before (above). Is it weak enough, or too weak?
- **Recovery and the gasp** (Task 4's open points): should a gasp refill some wind while it lasts, and should it brake the dash that caused it?

## 28. Wind in the fight (stage 3C-2, 2026-11-15)

3C-2 is the second build of the 3C design (`docs/superpowers/specs/2026-11-15-stage-3c-dash-and-stamina-design.md`, sections 4.4, 4.6-4.8, 6 and 10; the plan's Tasks 6-9). Wind now changes the fight: a tired fighter's swing winds up slower and lands weaker, a tired guard rises slower, stops less and is pushed further, every blow stopped on a guard costs wind, a wound to the lungs shrinks the store for good, and the clone tires by the same rules, backs off to breathe and comes back. `T` makes the clone dash. Task 9 calibrated three numbers from recorded lines and play (`wind.lung_gain`, `wind.rest_ms`, `wind.block`; not the clone's own thresholds, below). The owner has played 3C-1 (section 27) but none of 3C-2 when this was written.

### What was built

- **The server's part** (Task 6). A strike line may end with a wind tail, ` b <attacker_wind> <m> {<body> <wind>}` (each 0..1000 against a whole body's 1000; written by the browser only when a figure is below the fresh mark or a body is gasping, which it sends as 0; absent means full). The server turns a figure into a strength (whole at or above `wind.fresh_pm` 500, falling in a straight line to a floor at 0) and multiplies: the attacker's blow by it (floor `wind.force_floor_pm` 0.6; folded into the same factor an opened body's deeper cut uses, so both carving and clash see it); a struck body's guard by its own (what it brings and how much load it holds before it is knocked open, floor `wind.guard_floor_pm` 0.6; its rise counted up to `wind.raise_pm` 1.4 times as slow), and a struck body's swing by its force floor. A tired guard is pushed further by the same blow (it holds less). Whether a blow is parried does not change with wind. The `clash` frame's guard tail carries what the guard took (`g <push_mm> <open_ms> <taken>`, a parry's too), and each `caps` line the per mille of the torso's lung voxels still intact. Nothing is stored.
- **The browser's part** (Task 7). Swings begun tired have their windup stretched (up to `wind.windup_pm` 1.4 times at empty: a sword light 180 ms fresh, 252 ms at empty); the guard's drawn rise is stretched the same way; strike lines carry the tail. Every guard tail in a `clash` frame (block or parry) costs the guard's body `wind.block` per 1000 whole units taken. The caps' lung share sets the store's capacity: `1000 − wind.lung_gain × each thousandth lost`, never under `wind.lungs_floor_pm` 0.15 of a whole store; a capacity that falls below the wind held takes the wind down with it, with no gasp. Recovery runs at capacity ÷ 1000 of its rate. A locked body is refilled only to its capacity; `R` and a new connection put the lungs back as the next caps say.
- **The clone** (Task 8). Fighting, it rests when its wind is under `wind.clone_rest` (250) and no swing runs or order waits (an order already given is carried out first), and comes back at `wind.clone_ready` (700) or its capacity less 50 if that is lower. Resting, it walks backward to 1.8 times its reach from the player, facing them, and does not attack, crouch or take up a weapon; followed, it keeps backing away. A passive clone never rests. `T` (one press) makes the clone dash straight back from the player, refused as the player's dash is (crouched, guarding, opened, off its feet, gasping), slower when tired, paid as the player's; it uses the player's dash rule itself (`Move.dashSpeed`, `dashLeft`, `dashOver`, `dashExit`), then slides to a stop with the player's friction (about 3.6 m in all). The tired clone's charged hold is timed from its stretched windup.
- **Task 9's code items.** The player's death or unconsciousness ends the clone's rest. The wind wiring with logic moved out of `main.js` into `Wind` (`tired`, `raise`, `blocked`, `refill`), with tests. Recorded wind lines (`game/client/tools/record-wind-lines.mjs` → `game/client/test/fixtures/wind-lines.json`, pinned, currency test `wind-lines.test.mjs`) carry the examples below.

### Calibrated (Task 9)

| knob | before | after | why |
|---|---|---|---|
| `wind.lung_gain` | 35 | **25** | At 35 the recorded charged spear thrust into a lung (share 975) left only the 15 % floor, and two clone heavies to the chest (979, Task 7's play) left 26.5 %. At 25 the thrust leaves 375 (the spec's "near 300" example holds: 200-450 at every roll), the two heavies leave 475, a one-voxel nick (995) 875, and a second thrust the floor. |
| `wind.rest_ms` | 1000 | **1400** | At the clone's pace (about 1.3 s from a release to its next windup) the 1 s wait let a light's 70 come back before the next swing (34-89 measured, mean 53), so only heavies tired it: against a held guard it first rested after 25 swings. Its own thresholds could not fix that: set to 800/950 it rested after 1, 3, 4, 2 and 7 swings (one charged heavy is enough). At 1.4 s the usual gap between blows gives almost nothing back, the spec's own purpose for the wait (4.3); controller's ruling. **A change to what the owner played:** for the player, recovery after any spending starts 0.4 s later; empty to full is 6.24 s once it starts (7.65 s from the last spending; before 6.26 s after a 1 s wait); a dash's gasp no longer recovers anything during itself (before, about 31); six dashes 0.4 s apart and fifteen back-to-back lights still gasp (measured in play, unchanged). |
| `wind.block` | 160 | **320** | At 160 holding a guard against the fighting clone for a minute never took the player below about 800 (a blocked light cost 12-15, heavies 64-97, and the guard's 40 % recovery between blows and in the clone's rests gave it back). At 320 the same minute took the player down to 330 at its lowest and to about 400-630 at the minute's end (a blocked light about 25, a heavy stopped 120-200, a parry about 30). |
| `wind.clone_rest`, `wind.clone_ready` | 250, 700 | unchanged | see `wind.rest_ms` |

Not changed: the dash, every swing, jump, run and hold cost, the floors and stretches, `wind.guard_regen_pm`, every `guard.*`, `parry.*` and `clash.*` knob.

### The examples (Task 9, recorded lines, rolls 850 / 1000 / 1150)

| example (test in `game/src/strike.rs`) | figures | holds? |
|---|---|---|
| A spent fighter's heavy cuts about as a fresh light (`a_spent_fighters_heavy_cuts_about_as_a_fresh_light`) | the player's sword heavy at wind 0 removes 22 / 24 / 28 voxels, fresh 34 / 38 / 44; the fresh light 5 / 6 / 6 (momentum 255-345 against 425-575 and 74-101) | yes: fewer than fresh, no fewer than the light (it cuts several times what a light does: "about" is generous) |
| A spent guard is knocked open by about two-thirds as many blows (`a_spent_guard_is_knocked_open_by_about_two_thirds_as_many_blows`) | the clone's sword light every 2.5 s on the player's middle sword guard, its drain off: 18 / 15 / 13 blows fresh, 14 / 12 / 11 at 250, 11 / 9 / 8 spent (0.61 / 0.60 / 0.62) | yes, on the light (the controller's ruling: E2 is judged on the light) |
| The same with the clone's sword heavy (`a_heavy_opens_a_spent_guard_in_about_as_many_blows`, today's truth, not tuned) | fresh 6 / 5 / 4 blows, spent 5 / 5 / 5 (drain on, every 2.5 s): sooner at 850, the same at 1000, later at 1150 | **no**: see Known and left |
| A deep spear wound in a lung leaves a capacity near 300 (`a_deep_spear_wound_in_a_lung_leaves_a_capacity_near_300`) | the charged spear thrust (aimed 0.1 m to the player's right of the middle, which reaches the clone's left lung at every roll; straight down the middle it meets the heart and at most 1-2 lung voxels): lung share 975 at every roll, capacity 375 | yes |
| The duck is real on the server (`the_duck_is_real_on_the_server`) | a level sweep at 1.659 m (the standing head's middle) against the player posed mid-dash straight back (top 1.398 m): the browser's contact test does not meet it and the server, sent the line anyway, removes 0; at the shins (0.30 m) it removes 11 / 11 / 13; at head height against the player standing, 7 / 7 / 7 | yes |
| Every earlier example (3B-1's four, 3B-2's seven, 3B-3's five) | untouched | yes; no fixture re-recorded |

The thrust out of wind (0) reaches the lung less: share 991 / 991 / 987 (capacity 775 / 775 / 675).

### Calls

The plan's (none ruled on by the owner): 9 (the wind tail, written only below the fresh mark, absent = full), 10 (what the guard took, a third number in the guard tail; a tired guard pushed further), 11 (the lung share, a fourth integer on each caps line), 12 (in section 27), 13 (the clone's rest, a flag in its mind; `K`/`L` still swing a resting clone), 14 (`T`), 15 (the duck proved by a recorded level slash, not by the clone's own swing), 16 (swings paid when let go, the charge's share by its charge, the hold trickling); and the refresh's R1 (the wind rides beside the strike request, `apply` = `apply_winded` at full wind), R2 (the attacker's strength folded into the opened-body factor), R3 (a parry costs wind as a stopped blow; its tail `g 0 0 <taken>`), R4 (`T` as the clone step's seventh argument), R5 (the test keys `K`, `L`, `T` cost the clone wind in either mode; nothing a passive clone does by itself costs anything), R6 (the stretched windup applied where the swing is begun, the clone's charged hold too), R7 (no speed bonus for a swing the clone throws mid-dash).

Made while building (builders' and controller's):
- A wind figure of 1000 for a named body is exactly full strength; the tail can grow to the longest legal line with both tails (Task 6).
- The browser keeps each body's last lung share, so a locked body is refilled only to what its lungs hold (Task 7). A 3B guard tail with a third figure is now valid (it is the take).
- `T`'s slide after the dash uses the player's friction (about 3.6 m in all; no slide would be exactly 2.5 m). With lungs so small that the come-back point is under 250, the clone rests below the come-back point instead (it would flicker otherwise). A resting clone does not take up a weapon. A running clone dash ends when it goes down (Task 8).
- E2 judged on the light; the heavy's figures pinned as they are (Task 9, controller). `wind.rest_ms` raised instead of the clone's thresholds or the swing costs (Task 9, controller, on the evidence above). The clone's dash calls the player's dash rule; the player's death ends the clone's rest (Task 9, from Task 8's code pass).

### What play showed

At 62.5 frames a second on the real clock (a worker ticks the frames because the test browser throttles them; never a slowed clock), through a real socket, keys sent by script through the page's own key handlers. Forced: the look (set by script to face the clone; no pointer lock). Knobs set over the socket where said. Everything else was reached by play.

- **Tired swings and guards** (Task 7): a light thrown in a gasp wound up in 252 ms against 180 fresh and arrived with momentum 56 and 50 against 99 and 87. A gasping player still swings and guards (the guard rose over 168 ms against 120).
- **Stopped blows** (Task 7, at the old `wind.block` 160): a fresh clone light on the guard cost 13-15, a heavy that went through 96, a parry 15.4; thirty lights 0.8 s apart took the player from 1000 to 698.
- **The clone rests** (Task 8 at the old wait; Task 9 at 1.4 s), against `F` held from full after `R`: at 1 s, 25 swings before the first rest (Task 8 and Task 9 alike, 44.7 and 49.4 s); at 1.4 s, **9, 11 and 8 swings** in three runs (later rests after 4 to 10 swings, by how many heavies it threw); at 1.5 s, 7. Each rest lasts 3.8-4.6 s (3.4-3.6 at 1 s), backing to 2.36 m (1.8 × its sword's reach) and coming back at about 704. Chased while resting it backs away and throws nothing (Task 8).
- **A minute of blocking** the fighting clone (`wind.block` 320, `wind.rest_ms` 1.4 s; 30 blows, 10 heavies): the player went from 1000 down to 330 at its lowest, refilling while the clone rested, and was at about 400-630 at the minute. In at least four of the six minute-long runs with `F` held, a clone heavy came through the guard into the chest (lung shares down to 995, 979, 878 and 865: stores of 875, 475 and the floor), and in two (at the old knobs) the player was killed. Whether those heavies were charged was not logged, nor how tired the player's guard was at each; nothing here shows they came through because the guard was tired.
- **Light swings as fast as they come until the gasp** (Task 9, at the defaults): the fifteenth light gasps (each 70: 1000, 930, … 20).
- **`T`** (Task 8): 2.50 m in 12 frames, sliding to 3.61 m, dropping 0.35 m; the sixth in a row gasps; refused while gasping or while the clone guards.
- **Lungs** (Task 7 and Task 9): caps `1 65295 254 991` set the player's capacity to 775 (at `wind.lung_gain` 25); **after a reload the capacity was still 775, matching the server's caps frame** (`caps\n1 65295 254 991\n…`); after `R` the capacity was full again (1000) and the caps said 1000. Console: only errors from the test's own extra sockets closing.

### Known and left

- **Against heavies a tired guard opens in about as many blows as a fresh one** (sooner on a weak roll, later on a strong one): the clone's sword heavy opens a fresh middle sword guard in 6/5/4 blows (rolls 850/1000/1150) and a spent one in 5/5/5. What a guard takes off a blow is the lesser of the blow and what the guard brings, and a tired guard brings and holds less in the same proportion, so a heavy (more than the guard brings) loads it about as fast against its lower limit. Measured with other guard floors (not changed): at 0.8 the spent guard opened in 5/4/4 blows; at 0.3 and at 0 it never opened, the heavy going through it each time; the floor at which that starts lies between 0.3 and 0.6 and was not measured. At the default 0.6 the spent guard took 375 of the heavy and the heavy did not go through at rolls 850 and 1000 (it went through at 1150). Against lights, a spent guard opens after about 0.6 as many.
- **In play, clone heavies came through a held guard into the chest** in at least four of six minute-long runs (whether charged was not logged), and with `wind.lung_gain` 25 a few such wounds leave the floor. Lung wounds last until `R`.
- **How many swings before the clone rests varies** with its mix of lights and heavies: 7 to 11 first rests seen at 1.4-1.5 s, and later rests after 4 to 10. The rule a rest follows (`wind.clone_rest`, `wind.clone_ready`) is as specced; `REST_OFF` (1.8 × reach) and the 50-wind slack before it comes back are constants in `mind.js`.
- **A clone with very small lungs** (capacity under 300) rests only below the wind it comes back at, so its rests are short and frequent; after the recorded spear thrust (capacity 375) it rests below 250 and comes back at 325, after two or three swings (worked out, not played).
- **A strike the server refuses has still cost its wind** (paid when let go).
- **A charge held at zero wind keeps re-gasping** until it is let go.
- **No gasp recovers anything now** (the 1.4 s wait outlasts every gasp; a dash's gasp got about 31 back at the old wait). **The gasp does not brake the dash before it.**
- **The gasp reads plainly only from the side**, and a gasp caused by a swing is hidden until the swing ends (section 27).
- **The breath reaches a real swing only on joints the swing does not drive** (about 0.15° at full wind), which the pinned pose fixtures cannot see.
- **The drawn guard rise uses the live wind every frame, while the server stretches the rise once from the wind in the strike line**: they agree only while wind is constant through the rise.
- **The clone's swing aim ignores its own dash drop** (it matters only for `K` or `L` pressed during `T`). **A swing the clone throws mid-dash gets no speed bonus** only while `clone.walk_mm_s` stays below about 6.25 m/s (R7). **A resting clone does not take up a weapon.** **After `T` the clone slides on to about 3.6 m**, as the player's dash does to about 3.8 m.
- **A tired line's frames land at slightly different places along the swing** (its windup is longer), so single voxel counts at one wind are noisy; the momentum is exact.
- Not played this time: death, a weapon swap or a lost sword hand while winded; the tired guard against `L` by the real keys (figures from recorded lines only).

### For the owner to judge by eye

- **The clone rests.** With the clone fighting (the start; `P` switches), hold `F` facing it: it should back off after roughly eight to twelve swings (sooner when it throws heavies), breathe hard about four seconds 2.4 m away, and come back. Walk after it while it rests: it keeps backing away and does not swing.
- **Blocking tires you.** Keep holding `F` through a minute of its attacks: you should sag toward half your store and below, refilling a little each time it rests (`wind.show` 1 in the panel shows the bars). Is that the right price for standing behind a guard?
- **Swinging tires you.** Swing light (`X`) as fast as you can: the fifteenth leaves you gasping. About one light every two seconds roughly holds even (worked out from the wait and the swing's length, not played).
- **A tired guard against heavies.** Hold `F` against the clone's `L` (`P` for passive first), fresh and again after six dashes (double-tap a direction six times): the recorded lines say the guard opens after about as many heavies either way (5 blows tired against 4 to 6 fresh), and that out of wind a strong heavy (the top roll) went through where fresh it was stopped. (From recorded lines; not played.)
- **The lungs.** Take the spear from the rack (`E`), charge a full thrust (hold the attack until the ring is full) and drive it into the clone's chest a little to its left of the middle (your right): when its breathing changes for good, its rests should come after two or three swings and be short (worked out from its capacity, 375 after the recorded thrust; not played). A spear in your own lungs leaves you short of wind until `R`.
- **The recovery wait is now 1.4 s** (was 1 s): does wind coming back a little later spoil the dash and wind you already liked?

## 29. Two hands (stage 3D-1, 2026-11-15)

3D-1 is the first build of the 3D design (`docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, sections 4, 5, 9, 10, 12-14 and 16; plan `docs/superpowers/plans/2026-11-15-stage-3d1-two-hands.md`, Tasks 0-8). Each hand holds its own item. The left mouse button is the left hand's attack and the right button the right hand's; a press is light, and heavy with `X` held as it goes down; an empty hand punches; `E` + a click takes or puts down with that hand; with two items held, both hang at the sides and `F` raises the heavier. One swing at a time per body, as before. Built on branch `stage-3d` (from `main` 2b27ccc, where 3B and 3C were merged on the owner's word); not merged.

### What was built

- **The server** (Tasks 1-3).
  - A strike may name its hand: an optional tail ` h <0|1>` (0 left, 1 right), the line's last two words, after the `w` weapons tail and the `b` wind tail (`… h 0`). Without it the striking item is found as before. With it, that hand must hold the named weapon (`hand 1 does not hold the dagger`), and a `fist` needs that hand empty (`hand 0 is not empty`); only the named hand must grasp. The grip check and a parried attacker's opening read the named hand's item.
  - The weapons tail gains a third entry, `<body> H <hand> <attack> <charge_pm>`: "this hand's item is swinging, anything else this body holds is carried". The browser sends it in place of `S` only for a body holding two different items (`… w 1 2 H 1 light 299`). An `H` naming either hand of the gloves swings both gloves (they are one item).
  - The guard is credited to one item: of a guarding body's items, the one with the greatest guard weight (`guard::guarding`; heavy row momentum × `guard.momentum_pm` + held length × `guard.length_pm`), the right hand's on a tie, the gloves as one item. Only that item guards, takes load and can parry; a blow that meets the other item meets a carried one. At the default knobs: broadsword 1 070 000, dagger 407 000, mace 1 287 750, morning star 1 364 500, spear 983 500 in two hands and 763 500 in one, a glove 325 000. So sword + dagger guards with the sword, sword + mace with the mace, mace + morning star with the morning star.
  - A take may name a hand: `swap [<body>] rack <place> [<0|1>]`, `swap [<body>] floor <id> [<0|1>]`. With no hand named it goes to an empty hand that grasps, the right first; with both full it swaps with the right hand. Only the named (or chosen) hand's item is given up: from a rack take it goes to its own rack place (the feet if it has none or the place is taken); from a floor take it is put at the feet. A weapon held in two hands keeps its other hand in its one-handed grip when a hand is named (given up whole when no hand is named, or when it has no one-handed grip). A two-handed-by-default weapon taken while the other hand stays full is held one-handed when it has that grip, else refused (`the other hand is not free`). The gloves give up both hands.
  - A put-down: `put [<body>] <0|1> <home|feet>` (`put 0 home`, `put 2 0 home`). `home` with the place taken, or an item with no home, falls to the feet. Refused as `put: hand 0 holds nothing`, and for a dead, unconscious or recovering body; it counts with swaps in the rate (4 a second).
  - `Q` (`grip`) acts on the right hand's item when it has both grips, else the left's.
- **The browser** (Tasks 4-7).
  - Holding is per hand (`Weapons.items`, `heldIn`, `pair`, `swingFor` with a hand, `pressed`; `Bout.wielded` places one solid per item, so a carried second item is solid in the contact test, and both bodies agree on what is held).
  - The buttons: left mouse or `Z` the left hand, right mouse or `G` the right; `X` held as the press goes down makes it heavy (`X` pressed later changes nothing). Holding the button charges. While `E` is held a press is a take or a put-down and never an attack. A hand that is gone or cannot grasp does nothing on its button. A weapon in two hands swings from either button; with the gloves each button punches with its own glove. An empty hand beside a held item punches with that arm only (the held arm stays carried).
  - Two different items are each carried low at their own side (a new carried family, `side`; mirrored for the left), eased over 150 ms when the pair forms or breaks. One item keeps today's carry bit for bit.
  - The guard rises on the arm of the item `Guard.hand` picks, by the same figures as the server.
  - The reticle shows the swing of the hand whose button was pressed last (the right until one is).
  - A dropped item starts from the hand that last held it; two of one kind dropped together start at two different hands (`Pieces.dropRecord`).
  - The clone's weapon hand is its right if that holds a weapon, else its left; `K` and `L` swing it, and it re-arms from the floor into an empty hand. **`N`** (a test key) gives the clone the dagger in its left hand beside its sword (`swap 2 rack 4 0`), and again puts it back (`put 2 0 home`).
  - Task 8 moved the pure choices `main.js` had made inline into modules, with tests: the press (`Weapons.pressed`), `Q`'s item (`Weapons.gripTarget`), what `E` with a button does (`Rack.frameChoice`), the side a parried swing is thrown to (`Bout.parriedHand`, which no longer needs the cut to be still running), and where a dropped item starts (`Pieces.dropRecord`).

### Stored data

Nothing new. `holds` already keyed by (body, hand); no row type, key or seed changed. `FORMAT_VERSION` 39, `SCHEMA_VERSION` 13, 127 tuning knobs, all as before.

### The calls

The plan's (none ruled on by the owner; see the plan for the reasons):
1. The strike's hand is a ` h <0|1>` tail, last; sent only when the attacker holds two different items, or punches bare while the other hand holds something.
2. The `H` entry, sent only for a body holding two different items.
3. The guarding item is derived (heaviest guard weight, the right on a tie, the gloves as one).
4. The stored clash and guard rows do not gain a hand in 3D-1 (3D-3 needs it, for a thrust from behind one's own shield).
5. A take names a hand as its last word; without one, an empty hand, the right first; both full, the right.
6. `put [<body>] <0|1> <home|feet>`; the browser says `home` within the rack's reach.
7. An item given up by a rack take goes home; by a floor take, to the feet.
8. A named take beside a two-handed weapon keeps it one-handed in the other hand, when it can be.
9. The buttons (left/right = hands, `Z`/`G` without the lock, `X` held = heavy).
10. `E` alone fires after its half second; a press during the hold fires at once for that hand.
11. A hand that is gone or cannot grasp does nothing on its button; an empty hand punches.
12. A weapon in two hands swings from either button; each button punches with its own glove.
13. Two items carried at the sides; one item unchanged.
14. The reticle follows the last button pressed.
15. Stains on the second item: only if nothing stored changes (it did not fit: see Known and left).
16. The clone's weapon hand, its re-arming, and `N`.
17. `Q` on the right hand's item if it has two grips, else the left's.

Made while building (controller's rulings and builders' calls):
- T1: existing rack and server tests that meant "swap what I hold" now name the holding hand and keep their expectations; tests about the no-hand rule were rewritten to call 5.
- T2: ` h` is the line's last two words, after the wind tail.
- T3: ` h` is sent for a bare punch beside one held item (planning call 1).
- T4: a put-down from a hand that cannot grasp is allowed by the server (letting go needs no grip).
- T5: `carryPair`, `cloneLoadout`, the stain gate and the clash and parry hand choices may stay in `main.js` for this build (Known and left).
- Refusal texts chosen by builders: `hand <h> is not empty`, `a strike's hand is 0 or 1`, `a swinging hand is 0 or 1`, `hand <h> holds nothing`, `there is no hand <h>`.
- An `H` naming a hand that holds a weapon in two hands credits it for either hand (the browser never sends that).
- A body named swinging (`S` or `H`) guards with nothing, as before.
- `N` back to the sword alone is `put 2 0 home` (the clone's sword has no rack place, so no take can leave it alone).
- The gloves keep their two-handed swing row and punch with the pressed hand's fist by narrowing the hands that may punch.

**The recipes of sections 24-28 stay as written.** Read with the sword in the right hand: what they call `X` is now the right click (or `G`), what they call `G` is `X` held with it, and "take the mace (hold `E`)" is `E` + right click (plain `E` would put the mace in the empty left hand beside the sword).

### Recorded and pinned

`game/client/tools/record-pair-lines.mjs` → `game/client/test/fixtures/pair-lines.json` (pinned; the currency test `pair-lines.test.mjs` records it again and compares bytes). Both bodies standing still at full wind, posed at 60 a second by the game's own code. Entries: the player with sword right and dagger left throwing each hand's light and heavy at the clone from 0.85 of that item's reach (dagger 0.625 m, sword 1.121 m; lines ending ` h 0` and ` h 1`); the player's sword light that met the clone's left dagger first (only with the clone turned 1.2 rad side-on, a low thrust from 1.1 m: facing it, none of several thousand blows tried, over the movement keys, 0.7-2.0 m, aims from 0.3 m above the floor to level and up to 0.9 m to either side, met the dagger first: flesh is met before it, the dagger hanging at the hip under the hand); the same sword light from the pinned distances 1.0-1.3 m, facing (7 lines, all meeting flesh first); the clone's sword light on the player guarding with sword and dagger, once on each item (the dagger again only with the player turned side-on); and the player's left punch beside its sword, light and heavy.

Rust pins in `game/src/strike.rs`:
- `a_recorded_left_hand_strike_resolves_with_the_daggers_rows`: the `h 0` lines resolve exactly as the dagger held alone with no hand named (the dagger's rows, the same carving); named for the right hand they are refused; the right hand's lines resolve as the sword alone.
- `a_recorded_blow_on_the_off_hand_item_meets_a_carried_one`: the blow on the clone's dagger resolves as the same line against the dagger held alone, carried (a clash, no guard); the pinned-distance lines resolve as against the sword alone.
- `a_recorded_blow_on_a_pairs_guard_is_guarded_only_on_the_heavier`: on the sword the guard pushes and loads; on the dagger no guard, the guard row untouched, the reply the guard-down reply.
- `a_recorded_one_arm_punch_bruises_as_a_bare_punch_does`: the `h 0` punch resolves exactly as the same punch with nothing held (the heavy marks 46 skin voxels; the light at 0.5 m bruises nothing, as the bare light does).
- `the_server_places_a_pair_where_the_browser_does`: every entry's solids (the struck body's, and the attacker's own pair) as the server places them from the line's pose: the same items in the same order, the worst axis difference 1 mm (limit 5).

No fixture of an earlier stage was re-recorded; every earlier pin and currency test is green.

### What play showed

At 61-62 frames a second on the real clock (a worker ticks the frames, as before), through a real socket, keys and buttons sent by script through the page's own handlers. Forced: the pointer lock (faked so the mouse turns the view), and the look turned by script toward the clone or the rack. Nothing was set through a hook and no item given over the wire except by `N`. Task 7's play (each button, `X`, `E` + click, `N`, `H`, death and reload with two items, `Q`) is in its report; Task 8's:

- **Two minutes against the fighting clone with sword and dagger:** 99 presses, 53 swings begun (left dagger 2 light, 2 heavy; right sword 25 light, 24 heavy), 11 strike lines sent (4 named ` h 1` while both were held, 7 after), **no strike refused**, 2 clashes (the player's blows going through the clone's sword). After 10.7 s a clone cut stopped the player's left arm grasping (caps `1 65295 254`) and the dagger dropped in the same commit; the left button then did nothing for the rest of the run (45 presses, no swing). None of the dagger's four swings reached the clone at the distance the player stood (about 1.1 m).
- **Two minutes with `N` on** (the clone holding sword and dagger; the player its sword): 105 presses, 83 swings, 9 strike lines sent, no refusal, no clash. Of the player's blows while the clone held both, 3 reached it, from 1.11-1.24 m: **none met its dagger** (all met flesh first). The browser named the clone's swinging hand in its lines (`w 1 2 H 1 light 299`). The clone later lost its left arm and fought on with the sword.
- **Twenty takes and put-downs in a row**, ten at the rack and ten away, with both hands: no refusal; every item was where `holds`, `rack` and `pieces` and the hint said: `swap rack 1 0`, `swap rack 4 1` (the sword went home to place 0), `swap rack 2 0` (the mace went home), `put 1 home`, `put 0 home`, …, `swap rack 3 1` beside the mace (the spear held one-handed), `put 1 feet`, `swap floor 1015 0` (the spear into both hands, both being free), `put 0 feet`, `swap floor 1018 0`. Twice, `E` + right click meant as a put-down took the item lying at the feet instead (it lay in reach, so the take was offered and the hint said so; the held item went to the feet).
- **A hand lost while holding two.** The player (sword right, dagger left, a sword heavy charging): `H` took the right hand; the charging swing ended with no line sent; `holds` became `1 0 6 dagger`; the right button began nothing; the left gave a dagger light and a dagger heavy; the dagger was no longer carried as a pair. The clone (`N`: sword right, dagger left): the player's heavy backhand stopped its right arm (caps `2 … 253`) and only the sword dropped; the clone fought on with the dagger in its left (lights and a heavy stab, lines with no ` h`) and killed the player.
- **The gloves per button:** `E` at the gloves, then `Z`, `G`, `X` + `Z`, `X` + `G`: each began a punch with its own fist (light left, light right, heavy left, heavy right), and only that arm reached out (the shoulder to hand distance grew 0.257-0.261 m on the pressed side, 0 on the other).
- The page loaded with no console messages.

### Known and left

- **The left item of a pair gains no new stains**: only body 100's model takes new paint; the left item shows its weapon type's kept stains.
- **The tired pair sags about 2 cm**, against 8 cm for a lone item: the side carry already hangs near the arm's full reach.
- **The side carry's worst tip jump is 0.0755 m** at 60 a second (sword light chop, right hand) against the 0.08 limit, and its wrist sits at its −20 limit.
- **A put-down from a hand that cannot grasp is allowed by the server but never sent by the browser** (call 11 against ruling T4).
- **`N` returns the clone to the sword alone with `put 2 0 home`**, not a take.
- **Two of one kind cannot be reached by play** (one mace in the arena); covered by tests only.
- **A carried dagger at the side is hard to hit first**: in recorded lines, only side-on; in play, never (0 of 3 reaching blows). The 3B-1 open question on the carried sword is not made worse by it.
- **Put-down beside an item on the floor**: with an item in reach, `E` + click takes it (the hint says so), so to put down there you step away first.
- **Left in `main.js` for this build** (ruling T5): the pair's carry (`carryPair`), the `N` loadout steps, the stain gate, and the choice of which hand a clash sounds and gives at.
- **Open question for the owner (from Task 7's play, not reproduced):** after the fighting clone cut the player, the player's caps showed both grasp bits off (caps 252) while the server's `holds` still had the left hand's dagger. Checked in Task 8: the server lets go whenever a struck body's hand can no longer grasp, by the hand, the forearm, the upper arm cut through, the upper arm's bone broken across by a mace, or the upper arm's nerve gone, with one item or two, one arm or both (`a_hand_whose_arm_fails_lets_go_with_one_item_or_two`, `both_arms_failing_drop_both_items`; the same tests give the same answer on the code before 3D-1, commit ced5c11, whose `release` is unchanged). In Task 8's play the dagger dropped in the same commit the grasp went. What remains: a grasp can only change inside a strike on that body, and `release` runs in every such strike, so the state Task 7 saw would need a change to the voxels outside a strike, or a reading of two frames taken at different moments. Not changed.

### For the owner to judge by eye

- **The side carry against your pictures.** Take the dagger with `E` + left click at the rack beside your sword: both should hang low at your sides. Look in third person (`V`).
- **Is `X` reachable while strafing?** `X` is under the same fingers as `A`, `S`, `D`. Try a heavy (`X` held, then a click) while strafing.
- **`X` with `C` and `F`.** A heavy while crouched is `C` + `X` + click; a heavy the moment a guard comes down is `F` let go, `X` held, click. One hand holds all three.
- **Two weapons, one swing at a time.** With sword and dagger, does holding two feel worth it?
- **The dead button of a lost hand.** `H` takes your right hand: the right button does nothing, the left still swings.
- **The one-arm punch.** With the sword in the right, left click punches with the left arm only, the sword arm staying carried.
- **Where a swapped-out item goes.** `E` + right click at the mace sends the sword to its rack place; from the floor the item you held is put at your feet.
- **Plain `E` now picks up a second item** where it used to swap: hold `E` at the mace with the sword in hand and you hold both. `E` + right click swaps.
- **The clone with two** (`N`): does its dagger at its side read? Can you hit it?

## 30. Materials and weight (stage 3D-2, 2026-11-16)

3D-2 is the second build of the 3D design (`docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, section 6 and what sections 2, 3, 9, 10 and 12-16 say about it; plan `docs/superpowers/plans/2026-11-15-stage-3d2-materials-and-weight.md`, Tasks 1-9; ledger and reports in `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/`). Every item is made of parts, each of a material, and weighs what its parts weigh; the rack's hint names the weight. A clash between weapons, and a blow on a guard, is decided by weight and motion: the weight of the weapon behind the meeting point times how fast that point travels. The thrust factor and the guard's estimated weight are gone. Built on branch `stage-3d` after 3D-1 was merged to `main` on the owner's word (2026-11-15, 7aeb0c0). **Not merged.** The changed clash and guard outcomes are in one commit marked `retune(unapproved)` (d93f889, with its test follow-up 65e6f85) that the owner approved on 2026-11-16 by approving the before-and-after table (`docs/superpowers/specs/2026-11-16-stage-3d2-before-and-after.md`: "Approve the table", no row changed); the mark is what the commits were called when made. Where this section says something waits on the table, it was written before that approval.

### What was built

- **Item materials** (Task 2). A new table `item_materials`, keyed by name, beside the tissues' `materials`: `density` (kg/m³) and four yields and an absorb share in the tissues' units (`shear_y`, `shear_f`, `impact_y`, `impact_f`, `absorb_pm`). Only `density` is read in 3D-2; the yields are for 3D-3.

  | name | density | shear_y | shear_f | impact_y | impact_f | absorb_pm |
  |---|---|---|---|---|---|---|
  | steel | 7850 | 400 | 600 | 300 | 500 | 50 |
  | iron | 7700 | 320 | 480 | 240 | 420 | 60 |
  | wood | 700 | 60 | 95 | 45 | 85 | 300 |
  | leather | 900 | 30 | 55 | 25 | 75 | 400 |
  | padding | 250 | 12 | 28 | 30 | 95 | 700 |

- **Parts** (Task 2). Each weapon row gains `parts`: `{ name, from_mm, to_mm, width_mm, thickness_mm, material }`, measured from the weapon's base as its zones are, negative behind it (grip, pommel, the spear's butt). Width × thickness is the part's cross-section as a rectangle of the same area. A part weighs `(to_mm − from_mm) × width_mm × thickness_mm × density ÷ 1 000 000` grams, rounded down; a weapon weighs the sum (`arms::weight_g`, `arms::weight_in`). Weight is never stored, never a knob and never typed into a test's rows: it is worked out from the parts each time, on both sides. A part is weight only, never a solid: the zones are still what meets.

  | row | parts (from..to mm, width × thickness, material: grams) | weight |
  |---|---|---|
  | broadsword | pommel −150..−120, 28 × 28 steel: 184; grip −120..−10, 30 × 24 wood: 55; guard −10..0, 160 × 10 steel: 125; blade 0..900, 38 × 3 steel: 805 | 1169 g |
  | dagger | pommel −118..−100, 22 × 22 steel: 68; grip −100..−8, 26 × 20 wood: 33; guard −8..0, 70 × 8 steel: 35; blade 0..280, 26 × 3 steel: 171 | 307 g |
  | spear | shaft −800..1300, 28 × 28 wood: 1152; head 1300..1600, 32 × 5 steel: 376 | 1528 g |
  | spear-1h | the same spear measured from its middle: shaft −1200..900; head 900..1200 | 1528 g |
  | mace | haft −160..520, 26 × 26 wood: 321; head 520..700, 29 × 29 iron: 1165 | 1486 g |
  | morning-star | haft −160..660, 26 × 26 wood: 388; head 660..850, 29 × 29 iron: 1230 | 1618 g |
  | gloves (one glove) | shell −80..110, 100 × 8 leather: 136; padding 0..110, 90 × 60 padding: 148 | 284 g (the pair 568 g) |
  | fist | none | 0 |

- **The browser** (Tasks 3 and 6). `Weapons.weight` works each weight out again from the `arms` frame's parts and materials; the frame also carries each part's and each weapon's `weight_g` as the server derived it, and a test holds the two sides equal on every row. The rack's hint names the weight: `hold E, or E + click for a hand: take the mace (1.49 kg)`, the gloves `(0.57 kg the pair)`. Nothing else on screen names a weight. `Bout.track` follows each body's held solids frame to frame and `Bout.travel` gives the velocity of a solid's base and tip; the swinging item's travel goes on the strike line as a `V` entry (below). The guarding hand is the heavier item by grams (`Guard.hand`, `Guard.heldWeight`).
- **The clash sum** (Tasks 4, 5 and 7; `game/src/clash.rs`, called from `strike::defence`). Momentum stays in thousandths of a unit; one whole unit is 0.1 kg·m/s, so grams × mm/s ÷ 100 is thousandths (`clash::G_MM_S_PER_PM` = 100, a unit, not a knob). What each side brings:
  - **The weight behind a point** (`clash::behind_g`). In line, the whole weapon plus `clash.arm_g` for each arm driving it. Otherwise the weapon's moment about the palm over the square of the point's distance from the palm, at most the whole weapon: `min(weight, Σ part_g × (d² + len²/12) ÷ r²)`, `d` a part's middle from the palm, `len` its length, `r` the point from the palm (at least 1 mm). The palm is `grip_mm` behind the base, at the base for the two spear rows. At the seeded figures the sword has 1169 g behind a point a quarter along its blade, 502 g at three quarters and 305 g at its tip; the mace all 1486 g up to three quarters and 989 g at its end.
  - **In line** (`clash::in_line`): the weapon has a soft zone (a fist, a glove), or its point travels within `strike.thrust_cos` (0.82) of its own axis. Any weapon: a sword's stab has the sword behind it. Arms behind a blow (ruling M2): a punch, bare or gloved, has one arm; a weapon in two hands two; otherwise one.
  - **The attacking weapon** (`clash::blow`): `behind_g × speed ÷ 100 × drive`, then × the roll and × the force the starting momentum already takes (an opened target, a winded attacker). `speed` is the meeting point's speed in the sent path (the fine step it was met in over that step's share of `span_ms`) plus the line's `speed_mm_s` (the attacker's own speed toward its target) when positive, at most `clash.max_speed_mm_s`. The charge is not counted again: a charged swing already travels faster.
  - **Drive** (ruling M1 on the plan's Stop 1: every recorded heavy travels slower than its light, so weight × speed alone gave a heavy cut about what a light brings): 1 for a blow in line; for a cut `1 + (R − 1) × clash.drive_pm`, `R` the attack row's force over the same weapon's default-grip light row's (the sword's heavy 5.68, its light in two hands 1.33). At `clash.drive_pm` 1000 a heavy keeps today's ratio over a light. A thrust never takes it.
  - **A struck weapon that is swinging** (`clash::struck_swing`): the same sum from its own travel, at the meeting's place along it, with no roll and with the wind strength a struck swing takes. Two hands and the lever do not multiply it (the weight behind its point already falls toward its tip), so one meeting gives the same two figures whichever fighter's line arrives first. It counts as swinging only when its line entry is `V` and its point moves and does not clearly move with the blow: **ruling M5**, the cosine between its travel and the blow's is at most 0.5 (`clash::swings_against`, the constant `clash::WITH_COS_PM` = 500; a point at exactly 0.5 still swings). The plan's calls 6 and 7 said "toward the blow (a negative dot product)"; that read two swings crossing near a right angle as each carried, and both went through each other (Task 7's measurement), so the rule as built is "not clearly with it". A point that does not move never swings.
  - **A struck weapon that is not swinging** (carried, drawn back in its windup or hold, an `S` or `H` entry, a `V` that does not move or moves with the blow): `weight_g × clash.carried_pm` (`clash::carried`), then two hands (`clash.two_hands_pm`) and the lever (`clash.tip_pm`) as before. It is still a swing for what follows: knocked aside on `T`, and it overrules a guard.
  - **A guard** (`guard::own`): its weight is the item's grams × `guard.weight_pm` (`guard::weight`), with the carried share, the rise (`guard.raise_ms`) and the glance (`guard.glance_pm`) as before; two hands and the lever as before; `holds` is that weight with its hands. Load, drain, push and opening are 3B-2's rules. A parried attacker's opening is `parry::open_ms` of its striking weapon's guard weight by the same formula.
  - `clash::resolve` and everything after it are unchanged: within `clash.even_pm` of the larger both stop, else the larger goes through with the other's share taken off, or is stopped.
- **The guarding hand** (call 9): the hand of the heavier item in grams, the right on a tie, the gloves one item; the same integer arithmetic on both sides, no knob. What changed from 3D-1: a spear in one hand (1528 g) now guards in preference to a sword (1169 g). Sword and dagger, sword and mace, mace and morning star come out as before.

### Stored data and the wire

- `FORMAT_VERSION` 39 → 40 (the weapon row gains `parts`, a table and seeds added) and `SCHEMA_VERSION` 13 → 14 (the `item_materials` table). A format bump moves an older store aside (`<store>.v39-<time>`) and starts a fresh one; tuning overrides set in the old store stay in it.
- **Knobs 127 → 128.** Removed: `clash.thrust_pm`, `guard.momentum_pm`, `guard.length_pm`. Added: `clash.arm_g` (6000 g, 0 to 20 000), `clash.drive_pm` (1000, 0 to 1000), `clash.max_speed_mm_s` (40 m/s, stored in thousandths as 40 000 000), `guard.weight_pm` (930, 0 to 10 000). `clash.carried_pm` keeps its key and changes meaning: thousandths of momentum per gram of a carried weapon (11, 0 to 1000; it was 150 per mille of the light attack's force).
- **The `V` entry** (Task 4, call 7). One new form in the strike line's `w` tail, eleven words: `<body> V <hand> <attack> <charge_pm> <bx> <by> <bz> <tx> <ty> <tz>`: the item in `hand` (0 left, 1 right; one in two hands is named right; the gloves are one item) is in the active stage of `attack`, and the six numbers are the velocity of its solid's base and of its tip, world frame, mm/s, each held to ±60 000 by the browser. Example (`weight-lines.json`, the player's charged spear thrust into the clone's mace heavy): `… w 1 2 V 1 heavy 0 -2508 -2386 1872 -8087 -6651 659`. The point's velocity is the two ends mixed by how far along the meeting is. The browser sends `V` only in the active stage of a swing that is not stopped and only when it knows the item's travel since the last frame; with none (the first frame posed, a gap over 100 ms between frames, a position that is not finite) it sends `S` or `H` as before, which the server reads as not travelling. `C`, `S` and `H` parse as before and every recorded line stays valid.
- The `arms` frame gains per weapon `weight_g` and `parts` (each with its `weight_g`) and a top-level `materials`.

### The calibrated defaults (Task 7)

`guard.weight_pm` 1000 → **930** (the dagger guard), `guard.glance_pm` 500 → **650** (the gloves, which `weight_pm` alone could not keep), `guard.push_mm` 170 → **275** (the mace's push on a one-handed sword guard, 100-250 mm), `parry.open_pm` 1365 → **1343** (the sword's openings kept at 1460 ms in one hand and 1022 in two). Unchanged: `clash.arm_g` 6000, `clash.drive_pm` 1000, `clash.carried_pm` 11, `clash.even_pm` 250 (ruling M6), `clash.tip_pm` 500, `clash.two_hands_pm` 1300, `guard.hold_pm` 1200, `guard.drain_per_s` 100 000.

**The parry openings follow weight** (ruling M7; the owner, 2026-11-16: "yes, acceptable"): sword 1460 / 1022 ms (one hand / two), mace 1855 / 1299 (was 1757 / 1230), morning star 1900 (the most) / 1414, spear 1900 / 1335 (was 1042 / 939), dagger, gloves and a bare fist 900 (the least). The owner approved this first; the rest of the table followed the same day.

### The examples and how each comes out

Judged on lines recorded with the struck weapon's travel (`weight-lines.json`, Task 6) and the earlier stages' guard lines, at rolls 850 / 1000 / 1150, at the defaults. The owner's table has 27 rows; these are the spec's section-6 examples.

| example | comes out |
|---|---|
| A charged spear thrust into an uncharged or half-charged mace heavy | on the spear's line both stop, both stop, through keeping 31-32 %; on the mace's own line the spear stops it, both stop, both stop (uncharged) and both stop at every roll (half charged). The mace never goes through. Pinned per roll in `weight_example_a_charged_spear_thrust_is_not_stopped_by_a_mace_heavy` |
| A dagger stab, light or heavy, into the same mace swing | stopped at every roll, both maces |
| A sword cut into a dagger or a spear only being drawn back | goes through, keeping 96-97 % (dagger) and 82-87 % (spear), as through that weapon carried |
| Two equal sword cuts both stop | **not as recorded** (ruling M6): the one recorded pair met the player's blade near its tip and the clone's near its hilt; on the player's line the player is stopped, on the clone's the clone goes through keeping 37-53 %. The test is set aside for the owner |
| A sword cut through a carried sword loses little | goes through keeping 82-87 % |
| The mace on a one-handed sword guard pushes back and, repeated, opens it | uncharged: stopped, pushed back 110-149 mm, not opened; half charged every 2.5 s: opens on blow 5 / 4 / 3 |
| A dagger guard stops almost nothing | the sword heavy met beyond the dagger's middle goes through at every roll, keeping 28-47 % |
| A spear held across stops a lot | stopped, pushed back 54-73 mm |
| Gloves stop light blows | the mace light on a glove: both stop; every sword heavy that meets a glove goes through |
| A blow under a high guard lands | every one of the 958 guard lines that meet no weapon gives a byte-identical reply |
| Lights alone never open a guard | 30 sword lights a second apart: all stopped, pushed back 24-33 mm, never opened |

A blow that meets no weapon, and the flesh a blow cuts before it meets one, are exactly as at 7aeb0c0: every one of 3333 such cases in the before-table (`game/tests/fixtures/clash-before-3d2.json`, 4530 cases recorded from 7aeb0c0 by Task 1) gives a byte-identical reply.

### The calls

The plan's calls 1-15 (the planner's, none ruled on by the owner) stand as the plan states them, except where a ruling below changed them. Rulings made while building (the controller's, open to the owner):

- **M1** (Stop 1): option (b), the knob `clash.drive_pm`; a thrust never takes it.
- **M2**: a punch, bare or gloved, has one arm behind it; a weapon in two hands two.
- **M3**: `flesh_before_the_weapon_is_cut_at_full_force` is a mixed test (a clash outcome first, flesh after); its `S` scene now reads as not travelling, so the heavy goes through (left 943); the flesh assertions are untouched, and a `V` twin keeps the stop.
- **M4**: `a_strike_with_no_hand_is_resolved_as_before` is mixed too; its no-weapon cases are covered live by Task 1's literals.
- **M5**: a struck `V` weapon swings unless it clearly moves with the blow (cos above 0.5); zero travel is carried. This replaces calls 6 and 7's "toward".
- **M6**: `clash.even_pm` kept at 250; the recorded "equal" sword pair is not equal along the blades, and leverage deciding it is the rule.
- **M7**: the parry openings other than the sword's follow weight; the owner accepted it.
- **M8**: "contradict" for one meeting's two lines means each attacker through the other's weapon, or each stopped by the other; combinations with a both-stop are two separate blows with separate rolls.

Builders' calls: one fixture (`weight-lines.json`) holds both bodies' lines; the browser sends `V` for every active swing, one item or two (so an active swing always names its hand); `Bout.swingTravel` picks the swinging item's travel (logic out of `main.js`); in Task 8's marked commit seven synthetic rule tests send `V` in place of `S` so their names stay true, four moved to a recorded line, six were removed with a note each; the code pass on that commit was answered in 65e6f85 (the parry test now on the recorded dagger guard at default knobs; the socket parry test's guard risen at once so what it took is derived, 170-230; `a_spent_guard_opens_sooner_against_heavies` replaces the removed 3C test; outcomes pinned again in M3's test and per roll in the spear example).

### Recorded and pinned

- `game/tests/fixtures/clash-before-3d2.json` (Task 1): 4530 cases from 7aeb0c0 (every recorded line of every earlier stage at rolls 850, 1000 and 1150); sha256 1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752, byte-identical to the commit that recorded it (0e7d72a).
- `game/client/test/fixtures/weight-lines.json` (Task 6, `record-weight-lines.mjs`; currency test `weight-lines.test.mjs`): 19 entries, both bodies standing still at full wind, posed at 60 a second by the game's own code, the struck weapon's travel from its pose a frame apart as `Bout.track` gives it.
- No fixture of an earlier stage was re-recorded; every currency test and never-change pin is green.

### What play showed

Task 9, at 62.4-62.6 frames a second on the real clock, through a real socket to a release build of the branch on port 8098 (a scratch copy). The in-app pane was hidden and throttled, so an uncommitted worker tick drove the frames, and read-only wrappers logged the socket's frames. Keys and buttons were synthetic events through the page's own handlers in the overhead view (no pointer lock there; the cursor aims). Forced: `clone.evade` set to 0 in the panel so the passive clone stood still; the cursor placed by script on the clone's chest or the rack place. No position was set, no item given over the wire except by `N`, no other knob changed. Default knobs otherwise.

- **(a) a cut at the carried sword** (by play, `P` passive, right click from 1.66-1.72 m at the chest): 3 of 3 met it and went through, keeping 80-84 %, and cut nothing after (the stroke ends there). From 1.36 m the cut met flesh, not the sword (5 of 5).
- **(b) two sword lights** (`K` then a right click 0-160 ms later, 1.36 m, 10 tries): the blades met once, the player's light going through the clone's sword keeping 85 % (the clone's swing was still in its windup, sent as `S`, so carried). The clone's lines named the player's active sword as `V` when it was active. No both-stop seen.
- **(c) the dagger into `L`** (`E` + left click at the rack, left click 650-960 ms after `L`, 0.94-1.0 m, 6 tries): the dagger never met the clone's sword; the clone's heavy cut the player's left arm each time and the dagger dropped. In that race the browser sent a stab already begun for the hand the server had just emptied, and the server refused it: three `strike: hand 0 does not hold the dagger` and two `strike: body 1 cannot grasp fist` (see Known and left). The dagger-into-mace example stands on its recorded lines.
- **(d) the spear thrust into `L`** (the spear in two hands by `E` + right click with both hands empty, X held and right click held 900 ms, 1.67 m, 5 tries): each time the clone's heavy met the spear first. While the spear was in its windup and charge (sent `S`, charge 239-448) the heavy went through it keeping 96 % (a weapon drawn back is carried); once, with the thrust in its active stage (sent `V`), both stopped.
- **(e) sword and spear in one hand** (by play, `E` + left click at the spear beside the sword): `F` raised the left arm, the spear's, 4 of 4; `K` on it was stopped every time with a guard tail (the server credited the spear: the two sides agree), push 16-21 mm.
- **(f) `N`, `B`**: the clone (sword right, dagger left) raised its right arm, the sword's.
- **The player's sword guard (`F`) against `K` and `L`** (1.13-1.52 m): `K` 10 of 10 stopped, pushed back 26-36 mm, taken 105-142 units, never opened; `L` 8 of 10 met the guard (6 both stop, 2 stopped, pushed back 122-193 mm, taken 485-762, never opened in a single blow; one fell short, one from 0.91 m cut under it). **Back to the wall** (the fighting clone, the player at z −11.3 with `F` held for 25 s): 9 blows on the guard, all stopped, pushed 23-144 mm; the player was held at the limit (−11.6 m), never through the wall, and walked off 0.64 m in half a second after.
- **The player's mace on the clone's guard (`B`)** (by play, `E` + right click at the mace, about 2.2 s apart): 5 lights stopped, pushed it 29-39 mm; then 4 heavies, both stop, pushed 158-186 mm, and **the fourth heavy knocked the guard open** (1050 ms). The spear's charged thrust at the clone's guard (2 tries) passed it and met flesh.
- **Body speed (call 14).** By play a running (Shift) or dashing light with the sword is a stab (moving forward picks the stab), and in 7 tries it met flesh, not the clone's guard; the line's `speed_mm_s` was 0 in most of them (probably because the bodies had already come together by the time of contact) and 800-4927 mm/s in the rest. So what each brings was measured from recorded lines with `speed_mm_s` set to 4, 8 (a run) and 12.5 m/s (a dash), in a scratch test (forced, not play), rolls 850 / 1000 / 1150:
  - a sword light on a raised sword guard takes 98-133 units standing, 178-240 running, 222-301 dashing: still stopped every time, pushed 24-33, 45-60, 56-76 mm;
  - a sword heavy on the same guard: standing stopped or both stop; running both stop, through, through; dashing through at every roll (keeping 40-56 %);
  - a sword light into the clone's active light (the recorded pair): stopped standing, stopped/both/both running, both stop dashing;
  - **in line the body's speed counts the most**, because the whole weapon and the arms (6-14 kg) are behind it: a dagger light into a mace heavy is stopped standing, both/both/through running, both/through/through dashing; a dagger heavy goes through on two rolls dashing; the charged spear thrust goes through the mace at every roll running (keeping 59-70 %) where standing it mostly both-stops.
  - So a dash does not make a cut absurd (a light is still stopped by a guard), but it can turn a dagger stab into one that goes through a mace heavy, against the spec's example. Whether a running stab should bring that much is for the owner (Known and left).
- **Two minutes against the fighting clone with the sword** (`P`, by play: closing to 0.95-1.35 m, right clicks, a third of them heavies, `F` held now and then): 79 presses, 39 guards; 43 strike lines (16 the player's, 27 the clone's); **0 refused**; 5 clashes: 1 the player's cut going through the clone's carried sword (keeping 96 %), 4 the clone's blows stopped on the player's guard (pushed 33-123 mm). Neither died; each lost its left hand's grasp. Nothing looked or sounded wrong in what the logs show: no push through a wall, no guard that never opened or opened at once (the only opening was the mace's fourth heavy). The overhead view at this size cannot show which hand a ring sounds at; with one item each it is always the weapon hand.
- The page logged no console errors of its own; the only errors were the server's five refusals above, shown by the page.

### Known and left

- **Two equal sword cuts do not both stop as recorded** (row 7, ruling M6). In play two lights meeting will usually have one winner, decided by where along each blade they met.
- **The dagger guard and the gloves rest on one recorded line each, with thin margins**: the dagger guard lets the low head blow through at the weak roll by 27.8 % against the 25 % `clash.even_pm` needs; the glove stops the mace light at the strong roll by 22.1 % against 25 %. A small change to `guard.weight_pm` or `guard.glance_pm` flips either.
- **The mace and morning-star heads are weighed as sensible iron heads** (1.17 and 1.23 kg: 29 × 29 mm of iron along the head), not as the drawn solid, which as solid iron would weigh about 4 kg.
- **The gloves' pair rule is row-based**: the hint doubles a row whose `hands` is 2 and that is soft. A future two-handed soft item (a shield strap?) would be doubled too; 3D-3 should look at it.
- **No key gives the clone a mace**; every example with the clone's mace is judged from recorded lines only, as in 3B.
- **The meeting point's speed is computed in floating point** (in `clash::meeting` and `struck_swing`, as the meeting itself always was) before being stored as an integer; what is stored and sent stays integer, but two machines could in principle differ by one in a rounding.
- **Duplicate bodies across `C`, `S`, `H` and `V` entries are accepted; the first wins** (as before 3D-2).
- **The body's own speed** (call 14) is added plainly to the meeting point's speed, and no recorded line has it (all were made standing still), so calibration did not see it. It matters most in line: a running or dashing stab or thrust adds 8-12.5 m/s to a point moving about 5 m/s with 6 kg or more behind it, so a dashing dagger stab can go through a mace heavy (What play showed). Cuts gain less (a light on a guard is still stopped). Open for the owner.
- **A strike refused after its hand was lost.** When a blow empties a hand while that hand's own swing is in flight, the browser still sends the swing's line naming the hand, and the server refuses it (`strike: hand 0 does not hold the dagger`, `strike: body 1 cannot grasp fist`); seen five times in Task 9's dagger tries, never in the two-minute fight. It comes from 3D-1's hand tail, not from 3D-2, and was not changed.
- **A pushed body near a wall:** the largest push is now 275 mm (it was 170); `Guard.shove` holds both bodies inside the walls by place, whatever the push (`the_largest_push_since_3d2_keeps_both_bodies_inside_the_walls`).
- **Pushes are larger** in general: a sword heavy pushes a sword guard back 124-167 mm (it was 67-91).
- **A spent guard gives way sooner to heavies** (rows 22 and 25): repeated heavies open it in 3 blows where they took 5.

### For 3D-3

3D-3 (shields) can read: each material's yields (`item_materials`, unused here), `arms::weight_g` and `arms::weight_in` for any item row, `clash::behind_g` for the weight behind a point, `guard::weight` for a guard's weight, and the parry decision, which stays inside `strike::defence` where the guarding item is in hand (3D-1's ruling), so a buckler's wider window can be a property of the held item read there. No rule here asks whether an item "is a weapon".

### Section 24's open decisions 3 and 4, answered

- **3 (the thrust bonus of 3.5 was large):** the bonus is gone. A thrust has the whole weapon and the arms behind its point, so a charged spear thrust brings about 857 units against the mace's head, and a dagger stab 260-396 against a mace heavy's 727-867. A struck dagger or spear brings its own swing only in its active stage and only when its travel is not clearly with the blow; drawn back (its windup or hold) it is a carried weapon, and a sword cut goes through it.
- **4 (the mace examples held only against an uncharged heavy):** against an uncharged or a half-charged mace heavy the charged spear thrust is no longer stopped (both stop on the weak and middle rolls, through on the strong) and the mace never goes through it; the dagger is stopped by both.

### For the owner to judge by eye

- **Each weight on the rack's hint** (hold `E` near each): sword 1.17 kg, dagger 0.31, spear 1.53, mace 1.49, morning star 1.62, gloves 0.57 the pair. Do they make sense?
- **Does a heavy still feel heavier than a light against a guard?** Hold `F` with the sword and let the clone swing `K` (light) then `L` (half-charged heavy).
- **The dagger against a mace, and the spear against a mace**: only from recorded lines (no key gives the clone a mace); read rows 1-4 of the table.
- **A charge now adds speed only**: a charged blow travels faster; it is not multiplied again.
- **The spear in one hand guards in preference to the sword**: take the sword (`E` + right click) and the spear (`E` + left click), hold `F`: the spear's arm rises.
- **Pushes on a guard are larger**: up to 275 mm.
- **A running or dashing blow** carries the body's speed into a clash (play above).

## 31. Shields (stage 3D-3, 2026-11-16)

3D-3 is the third build of the 3D design (`docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, section 7 and what sections 2, 3, 4, 9, 10, 12-16 say about shields; plan `docs/superpowers/plans/2026-11-16-stage-3d3-shields.md`, Tasks 1-12; ledger and reports in `.superpowers/sdd/2026-11-16-stage-3d3-shields/`). Two shields, held in either hand as plates: carried at the side, raised with `F` while the other hand's weapon stays ready, stopping what their weight and face stop, struck around, and used to shove. The parry window is a property of the held item. Built on branch `stage-3d` after 3D-2 was merged to `main` on the owner's word (2026-11-16, 9f7ade9). **Not merged.** The owner's document, `docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md`, is **not approved**: its headline (three of the design's examples, B, E and F, do not hold, with four options) is the owner's to decide, and nothing below says otherwise.

### What was built

- **The lost swing (Task 1, carried over from 3D-2).** A swing in flight now ends in the browser as soon as the server has emptied its hand (the browser already held that frame; only the swing did not read it). What is drawn still waits for the cut's reveal. This answers section 30's "A strike refused after its hand was lost".
- **The rows (Task 3).** A shield is a weapon row with a `plate` and a `parry_ms`; nothing asks an item for its name.

  | row | plate | parts | weight | parry window | light / heavy (base momentum, windup / active / recovery ms) |
  |---|---|---|---|---|---|
  | round-shield | a 16-sided figure inside a 300 mm circle (0.6 m across), 14 mm thick as a solid (half 7), `hold` [−110, 0] (across, along), face `wood` | board 0..600, 459 × 15 wood: 2891 g | 2.89 kg | `parry_ms` 400 | 110 (160 / 140 / 300), 200 (300 / 160 / 420) |
  | kite-shield | 1.1 × 0.6 m, point down (7 points from [0, −700] to [±240, 400]), 10 mm thick as a solid (half 5), `hold` [−110, 0], face `iron` | board 0..1100, 402 × 10 wood: 3095 g; face 0..1100, 295 × 1 iron: 2498 g | 5.59 kg | 0 (the knob, 240 ms) | 150 (220 / 160 / 380), 240 (380 / 180 / 520) |

  A plate outline is convex, counter-clockwise (one wound the other way is no plate, ruling S6) and symmetric about its middle line (S8). A row with no plate, or one with no area, is an ordinary item on both sides. Neither shield is "worn" (the gloves' pair rule does not touch them).
- **Where the plate sits (Task 4 and 7).** In the plane of the forearm and the grip direction, on the back of the hand: its middle plane 80 mm from the palm (50 mm of hand, 30 mm gap, S4), its face turned away from the bearer (S5). Server and browser place it by the same arithmetic; a recorded plate's worst corner differs by 0.6 mm between them.
- **The meeting (Task 4).** A blade is met against the plate as a flat solid of its outline and thickness, never larger than drawn; a blade from behind meets its back, a path that starts touching meets it at once.
- **Every shield guards (Task 5).** Every held shield guards, beside any weapon; with no shield the heavier item guards as in 3D-2. A strike lowers its attacker's guard only when the striking item is a guarding one, so a sword swung from behind a raised shield leaves the shield up. The stored `clashes` row says which hand's swing it stopped, so a stopped sword does not take the shield down. Two shields share the body's one guard row and one load (planner's call 9).
- **The rise and the walk by weight (Tasks 5 and 8).** A guard rises in `guard.raise_ms` (120 ms) up to `guard.raise_g` (2900 g), in proportion above it: the round shield 120 ms, the kite 231 ms. A raised guard heavier than `guard.walk_g` (4500 g) slows the walk to `walk_g ÷ weight`: the kite to 804 ‰ (2.25 m/s), the round shield not at all.
- **The parry window of the item (Task 5).** Read where the guarding item is known: the row's `parry_ms` when above 0, else `parry.window_ms` (240 ms). The round shield 400, everything else 240.
- **Wood and iron (Task 6).** An attacker's edge whose material's `shear_y` is above the face's `shear_f` bites it: steel bites wood (60 / 95) and not iron. A bite holds the attacker up to `shield.bite_ms` longer, in proportion to the blow over what the shield brought. A point that beats a yielding face keeps `shield.pierce_pm` (half) of what it lost going through. At the recorded speeds no point beats the round shield.
- **The poses (Tasks 7 to 9).** Carried at the side; raised across the front at the look's height (low, middle, high; the kite has one raised position since its plate is 1 m or longer); lifted while walking to clear the thigh; crouched; two shields each on its own side. All inside the joints' limits.
- **The shove and the rim (Task 9).** With a shield in a hand, that hand's light is a shove with the face (the plate's middle line as its solid) and its heavy (`X`) a rim blow. A shield is always "in line" in a clash, so its whole weight and the arm are behind a shove.
- **The clone (Task 9).** It starts with the round shield in its left hand (rack place 6, empty at spawn). `N` steps it through sword and kite, sword and dagger, sword alone, sword and round shield. `B` raises its shield.

### Stored data and the wire

- `FORMAT_VERSION` 40 → 41 and `SCHEMA_VERSION` 14 → 15 (Task 3): the weapon row gains `plate` (`Plate`: `outline`, `half_thickness_mm`, `hold`, `face`) and `parry_ms`; the `clashes` table's value becomes `Stopped { until_ms, hand }` (until when the body's strikes are refused, and which hand's swing was stopped). Nothing about a bite is stored. A format bump moves an older store aside (`<store>.v40-<time>`).
- Eight rack places in one row (0.6 m apart), nine items (the two shields added; the round shield's home is place 6, the kite on place 7).
- The `clash` frame's last tail, ` k <ms>`: how much longer a bitten edge is held, whole ms, only when above 0 (`clash\n1 2 S 412 0 -613 -98 784 g 61 0 208 k 240`). With no bite the frame is exactly as before.
- The `rack` frame has eight lines; the `arms` frame's weapons carry `parry_ms` and, for a shield, `plate`.
- **Knobs 128 → 132:** `guard.raise_g` (2900 g, 0 to 50 000), `guard.walk_g` (4500 g, 0 to 50 000, read by the browser), `shield.bite_ms` (499.999 ms, stored 499 999, 0 to 2 000 000), `shield.pierce_pm` (500, 0 to 1000).

### The calls

The plan's "Planner's decisions" 1-23 stand as written there (none ruled on by the owner; each is for the owner to overrule). Rulings made while building, **the controller's, not the owner's**, each open to the owner:

- **S1**: the 19 weight lines join the before-recording through a wrapper, `recorded_cases_before_shields()`, not `recorded_cases()`.
- **S2**: the test arena's shield put-back joins the spawn's transaction through a test-only entry point; no pin re-recorded.
- **S3**: a body that loses its grasp drops its shield too; the 6 affected recorded replies differ only by that piece, asserted exactly.
- **S4**: the plate's middle plane is 30 mm beyond the back of the hand (80 mm from the palm).
- **S5**: the plate's normal flipped from the plan's on both sides (the plan's faced the bearer).
- **S6**: an outline wound clockwise is no plate.
- **S7**: the standing low guard reaches 0.58 m, not the plan's 0.55; no arm pose within the limits goes lower without a lean.
- **S8**: plate outlines are symmetric, pinned on both sides.
- **S9**: the round shield's face may turn up to 26° off forward in one sliver of the rise (levels 0.625-0.63).
- **S10**: `Clash`'s Debug text leaves `bite_ms` out when 0, so the before-fixtures still match.
- **S11**: the rise-time pins moved with the calibrated `guard.raise_g`; they are the knob's own seed.
- **S12**: `shield.bite_ms` is the largest value keeping the longest bite under half a second (499.999 ms).

Calibration (Task 10, with S12): `shield.bite_ms` 300 000 → 1 000 000 (Task 10) → 499 999 (ruling S12), `guard.raise_g` 3000 → 2900, `shield.pierce_pm` 500 unchanged. No existing knob moved.

### The table

The owner's table is in `docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md`: 34 rows (3 same, 6 changed, 22 new, 3 new that do not hold: B, E and F). **It has not been approved**, and the decision it opens with is open: (1) accept the shields as built, (2) thin the round shield's board, (3) add a light buckler, (4) a shield-only factor. Three figures in it were corrected in Task 12 (be401a8): row 8's ratio (the mace heavy brings 0.27 to 0.36 of the round shield's 2 089 065), the sword heavy's bites before S12 named per scene (105-142 ms on the round shield alone, 119-162 ms on the pair's), and row 20's places (one recorded place per rim scene).

### Recorded and pinned

- `game/tests/fixtures/replies-before-3d3.json` (Task 2): every recorded reply from 9f7ade9, 4587 cases; sha256 77ff222c2acf6d17958a4c5a5d68c9b14449d56210fa55ae43c0354549065adc, unchanged. Every case replies exactly as before. `clash-before-3d2.json` is byte-identical (1717bada…95752).
- `game/client/test/fixtures/shield-lines.json` (Task 10, `record-shield-lines.mjs`; currency test `shield-lines.test.mjs`): 24 entries, both bodies posed at 60 a second by the game's own code, each with what it meets, the guard level, the struck plates' corners and the part it lands nearest.
- Examples A, C, D, G, H, I, J and K are pinned; B, E and F are ignored new tests with their reason. No earlier outcome pin was set aside or edited; there is no `retune(unapproved)` commit.

### What play showed (Task 12)

Played on 8097 (a release build of 244682d; scratch data), default knobs except `clone.evade` set to 0 in the panel for the passive clone, at 56-60 frames a second on the real clock. The in-app pane was hidden, which throttles the page, so a worker timer drove the page's frames (an uncommitted, page-side wrapper; no game code changed), keys and buttons were synthetic events through the page's own handlers, and the pointer lock was faked in first person. No position was set and no item given except by the keys. Counts come from the socket's frames.

- **(a) Two minutes against the fighting clone** with sword and kite (`F` held in alternating four-second spans; 120 s of fighting over 159 s, 11 resets after the clone died, each time a brain cut by the player's heavy): the clone sent 25 strike lines. With `F` up, 6, all stopped on the kite (pushed 3-20 mm, taken 69-384, never opened); none came round or under it. With `F` down, 19: 3 went through a carried item (keeping 85 %, 33 %, 32 %), 16 cut flesh. The player's 26 strike lines all reached flesh, one after going through the clone's hanging shield (keeping 94 %). **0 refused.**
- **(b) Ten right clicks with `F` held** (kite left, sword right): 10 of 10 left the kite up (no lowering sent), 10 of 10 landed (cutting 1-10 voxels).
- **(c) The clone's raised shields (`B`).** Sword heavies on the kite: 9 met, all stopped (pushed 20-29 mm, taken 391-559), none held (the kite never bites); the tenth was out of reach. Sword heavies on the round shield: 10 of 10 stopped, pushed 37-52 mm, **held 91-126 ms** (`k`), longer than the recorded scene's 52-71 ms. Charged spear thrusts (spear in both hands by holding `E` with both hands free) on the round shield: 11 met, 7 stopped and 4 both stopped (pushed 68-271 mm; one knocked the guard open 1050 ms); none went through. On the kite: 5 met, all stopped (35-46 mm). Sword heavies first aimed low (the hovered legs) cut under the raised kite (49, 41 and 29 voxels). So E (a point through wood) does not hold in play either.
- **(d) The clone's shield hanging (`P`):** ten sword lights at its shield side all met the hanging round shield and went on keeping 32-49 %, cutting nothing after; ten at its sword side all cut flesh (1-9 voxels).
- **(e) Parrying `K` (`F` pressed 100 ms after `K`).** Round shield in the left hand: every meeting with the raised shield was parried, 9 of 9 (opened 1460 ms, held 9-31 ms more by the bite); 35 other `K` blows landed on the body, not the shield, because of where the bodies stood after the knock-backs (the passive clone is thrown back 0.7 m each time) or because the player stood too close or looked low. Sword alone, same timing: 4 parried, 4 cut flesh. The comparison the brief asks (a press early enough that only the 400 ms window parries) was not achieved: eight tries with `F` pressed before `K` all cut flesh, not meeting the guard. Example I stands on its recorded lines.
- **(f) The shove and the rim blow:** not achieved. No shove reached the clone (no strike line was sent in 20 left clicks with the kite in the left hand); as in Task 10, closing to 0.6 m in play did not happen. The rim blow and shoves on its guard were not tried.
- **(g) Both shields** (kite left, round right): `F` sent one raise and both rose, each on its own side (third person). `K` met the round shield three times, stopped, pushed 4-6 mm, held 11-13 ms; the kite was not met.
- **(h) `H` with the kite in the right hand, the sword in the left, `F` held:** the `H` blow met the raised kite and was stopped (twice, pushed 5-7 mm). With `F` lowered it went through the hanging kite (keeping 37 %) and took the right hand; the kite dropped, and `F` then raised the sword. `R` restored the start each time (11 times in (a) and more).
- **Each shield in each hand:** kite left and right, round left and right, all taken with `E` + click. The hint names 5.59 kg and 2.89 kg.
- **`N`**: the four loadouts in order, each named at the top. **Views:** first person, third person and overhead all draw the shields; in third person the raised pair, high, low, crouched (`C`) and walking (`D`) showed no shield through its bearer at that size. A plate a few millimetres from a thigh cannot be judged by eye in these screenshots.
- **Deaths:** before (a) began the player died twice to the clone's sword, both times `Heart cut by a sword` (the second, logged, by a heavy slash; the first came before the socket was being logged); in (a) the clone died 11 times; `R` ended each.
- Over the whole session (39 minutes, 258 strike lines): **0 server refusals; no console errors** from the page, and the server printed only its start line.

### Known and left

- **B, E and F do not hold** (the owner's document): at the seeded weights both shields stop every realistic blow; the material rule shows only as a short bite.
- **F in play straddles its threshold.** The recorded scene fails: a sword heavy on the round shield is held 52-71 ms against F's 100 ms. In play (Task 12, (c)) blows were faster than the recorded scene's and the round shield held a sword heavy 91-126 ms, 8 of 10 at 100 ms or more. So the pinned test fails while play sits on both sides of 100 ms; this is for the owner's choice among the document's options, and nothing was tuned for it.
- **The two sides disagree on a pair's rise:** with two shields the browser draws the shared guard rising at the heavier shield's speed (231 ms for the kite); the server counts it risen at the met shield's (120 ms for the round). A blow on the round shield in the first 231 ms may be stopped by a guard the browser still shows rising. Not fixed.
- **The shove and the rim blow do nothing to flesh**, and the rim blow aimed at the chest lands on the forearm; in play neither reached the clone.
- **A sword thrust bites wood like a cut:** the sword's zone is edged with no point, so on a wooden face it leads with its edge (only the spear's and the dagger's points count as points).
- **A parry on a wooden face adds the bite on top of the parry's opening** (seen in play: parried, opened 1460 ms, and held 9-31 ms more).
- **The plate is drawn thicker than its solid:** the drawn plate's layers round to whole voxels (20-25 mm), while the solid is 14 mm (round) and 10 mm (kite), so a blade stops a few millimetres inside the drawn face.
- **With two shields one shared guard rises, on the server at the speed of the shield that is met** (the browser draws it at the heavier's; above).
- **Logic still in `main.js`** (as the code is at 0e7be1f): the choice among `Guard.drawn`'s three answers for the player's raised guard (`each`, `one`, `beside`) and the calls each makes; the carry's inline `guarding(h)` test (a hand among the guarding hands); the walk's `playerGuard.up ? Guard.walkPm(…) : 1000`; and which carried item the clone's pose follows (`clonePair ? carriedBy(…) : carriedBy(CLONE)`). Each calls tested module code; the branches themselves have no test of their own.
- **Clearances are tight:** walking 8-11 mm from the thigh; the kite crouched 0.03-0.04 m; the shove's face 22.3° off its travel against 25°.
- **Row 5** (a shield guards beside a heavier weapon) cannot show in play: no seeded weapon outweighs either shield.
- **Parked findings** (ledger): the before wrapper omits one precondition, its test's name overreaches, the fixture parser is fragile; the gloves branch of the lost swing has no deciding test; plate layers round to whole voxels, so a thin plate draws 20-25 mm thick; `spawnHolds` is a literal table in `rack.js`; a live row about the other hand can make an overlapping swing count as carried.

### For the owner to judge by eye

What to try, with which keys (each step was tried as written in Task 12 unless marked):

1. **Look at the clone** (`V` for third person): sword low at its right, round shield upright at its left.
2. **Give the clone each shield: `N`.** It starts with sword and round shield; `N` gives it sword and kite; `N` again sword and dagger; again the sword alone; again the round shield. The top line names each.
3. **Take the kite:** walk to the rack's rightmost place, `E` + left click. It hangs at your left; your sword stays low at your right. The hint names its weight, 5.59 kg.
4. **Raise it: hold `F`.** The kite comes across your front and the sword stays where it was. Look up and down: it does not move. (Raising was tried; looking up and down with the kite raised was not.)
5. **Attack from behind it:** with `F` held, right click. The sword thrusts or cuts and the kite stays up.
6. **Let the clone hit it:** `K` (its light) and `L` (its half-charged heavy) with `F` held. Then lower it and take the same blows. (Not tried as written: `K` and `L` were not pressed against the kite. The fighting clone's own lights and heavies were taken on the kite raised and lowered in (a).)
7. **Strike around a shield:** `N` to sword and kite, hold `B` (the clone raises it). Cut at its legs under the kite; take the spear (hold `E` at the spear with both hands free) and place a thrust past the kite's edge. (The thrust past the edge not tried.)
8. **Wood against iron:** with `B` held, a charged spear thrust at the middle of the kite, then `N` round to the round shield and the same thrust: by the design it should punch through the wood and not the iron; as built it does not (example E). A sword cut the round shield stops holds your blade about a tenth of a second.
9. **The small shield's parry:** put the kite back (`E` + left click at the rack), take the round shield when `N` has sent it home (the seventh place). Tap `F` just before `K` lands: the window is 400 ms, where your sword's is 240. Look up and down with `F` held: the round shield follows. (Tried: the round shield taken from its place after `N` sent it home, and `F` tapped 100 ms after `K`; the kite was not put back by `E` + click (`R` returned it). Not shown: the window's difference. Not tried: looking up and down with the round shield raised.)
10. **Shove:** with a shield in the left hand, left click shoves with its face; `X` held and left click swings its rim. Try a shove on the clone's guard (`B`). (Not achieved in Task 12.)
11. **Its flank:** `P` so the clone stands, and cut at its shield side with the shield hanging, then at its sword side.
12. **Both shields:** take the round shield and the kite; `F` raises both.
13. **The fix carried over from 3D-2:** take the dagger in the left hand, `P` (the clone fights), and stab as it swings at you. When it takes your arm the stab should simply end; no red `strike: hand 0 does not hold the dagger` in the panel. (Not tried in Task 12.)

### For 3D-4

Sheathing can read: a shield is a row with a plate (`Weapon::plate`, `parry_ms`), never a name; a carried plate is already a solid on both sides, so a shield stowed on the back or hip is one more place for the same plate; the `clashes` row already carries the hand whose swing it stopped. Every held shield guards; a stowed one should not.

## 32. Sheathing (stage 3D-4, 2026-11-16)

Built from section 8 of `2026-11-15-stage-3d-per-hand-and-shields-design.md`
in five playable slices under the owner's live-playtest method: `stow` and
`draw` (`Q` + a hand's click, `Q` with both hands full), a 500 ms move per
hand (`stow.move_ms`), the stowed item a solid at the hip or on the back, a
stowed shield meeting a blow at its full weight, and takes that never move
the stowed item. Format 44, schema 16, 133 knobs. Not merged. What was
built, the owner's words and what is left: `docs/HANDOFF.md` section 14.
