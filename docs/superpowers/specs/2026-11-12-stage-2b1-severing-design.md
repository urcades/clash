# Stage 2B-1: severing, loose pieces and blood

Date: 2026-11-12. Builds on `2026-11-12-voxel-duel-arena-design.md` (the main design; its sections 14 and 15 describe what exists after stages 1 and 2A). Where this document and the main design disagree, this one wins for stage 2B-1.

Stage 2B was split into four pieces, each played before the next is planned: (1) severing, this document; (2) the other five weapons, a wall rack, blunt damage and bruising; (3) eyes and blindness; (4) an overhead camera with hover aiming.

Lines marked **(owner)** are what the owner said. Lines marked **(call)** are the designer's decision and can be overruled. Unmarked detail follows from one of those.

## 1. Why

After 2A a sword carves the clone, and capabilities are lost, but a limb cut clean through stays floating where it was. The fight has no health bar, so what a cut did has to be read from the body itself. This stage makes the result of a cut physical and visible: the part comes off and falls, both ends bleed, the body that is left behaves like a body missing that part.

## 2. Goals

- A part cut free of the body leaves it at once and falls. **(owner)**
- Whatever a severed hand held falls with it. **(owner)**
- Blood comes from the stump and from the loose piece. **(owner)**
- The body's bleeding continues; in a later stage it stops only when bandaged, healed or burned. **(owner)**
- The skin around a cut is reddened or discoloured. **(owner)**
- Blood looks like paint laid over voxels, so the whole picture stays pixelated. **(owner)**
- Blood in the air is short-lived voxels, shaped by where the wound is: a neck sprays, other places spurt or drip. Where a drop lands becomes painted. **(owner)**
- Loose pieces and dropped items stay in the arena and can be damaged further. **(owner)**
- A severed head tumbles, falls or arcs away according to the speed and force of the cut, with its spray. **(owner)**
- A body that loses a leg really loses mobility: it stumbles down, stands on a knee stump where it has one, kneels on the leg it has left, keeps its contacts planted with inverse kinematics as far as possible, and can still shuffle around. **(owner)**
- A body that loses its head crumples to the ground and goes on bleeding into a pool for some time. **(owner)**

## 3. Not in this stage

- Blood loss has no effect on the clone (no weakening, fainting or death from it), and there is no bandage, healing or fire. **(owner agreed)** Wounds are recorded so the later stage can drain blood from them.
- The player's body is not damaged (the clone does not attack until stage 3).
- No new weapons, no blunt damage, no bruising from blows, no armor, no material for items (a dropped sword is an object that falls and lies there; it cannot be dented yet).
- Picking up a dropped item. **(call)**
- Anything about motion feel beyond what losing a part requires. The owner has said walking and general motion are good enough and does not want time spent polishing them.

## 4. What must not happen

- A part that is still joined by real tissue floats off, or a part that is cut through stays put. The rule in section 5 has to match what the eye sees.
- Blood that looks smooth, glossy or like a different art style from the voxels.
- The stored arena growing without limit from paint, pieces or wounds.
- A cut on the screen that disagrees with what the server stored (the 2A rule: the server decides, the browser reveals in step with the blade).
- Reset leaving anything behind.

## 5. Coming off

### When a piece is free

- After a strike has carved, the server walks the struck body's remaining voxels outward from the torso, through touching voxels inside a part and across joints between connected parts (main design, "Severing"). Whatever is not reached is free. This runs in ordinary code inside the strike's transaction.
- **Hanging by a thread (call):** a bridge made only of skin and fat does not hold. If the only path between two regions runs through fewer than `sever.bridge_min` voxels of muscle or bone at its narrowest (default 3, a tuning knob), the bridge voxels are removed and the far side is free. Without this, limbs dangle from a single skin voxel.
- A struck loose piece is walked the same way, from its largest connected group, so a piece can be cut into smaller pieces.
- **Small crumbs (call):** a free group smaller than `sever.crumb_max` voxels (default 6) is simply removed and turned into blood drops, not made a piece.

### What a piece is

- Each free group becomes a new body in fold3 with its own id, marked as a loose piece, recording which body it came from and when. Its voxels are re-assigned to it in the same transaction, keeping their tissue and state.
- Parts lying wholly inside the piece move to it with their joints to each other, so a forearm, hand and fingers come off as one piece. A part cut through the middle is split: what is still connected stays on the body, the rest goes to the piece. (The main design said a part cut through stays whole on the body; this replaces that.)
- **Rigid (call):** a piece is rigid from the moment it is free, frozen in the pose it had. Its joints do not flop. This keeps the server's hit tests on pieces exact and is cheap; a limp arm or a rag-doll head can come later if it reads badly.
- **The clone holds a sword (call):** today the clone holds nothing and the server stores no "who holds what"; the player's sword exists only in the browser. So that "anything it was holding" means something, this stage gives the clone a broadsword carried in its right hand in the same low guard the player uses, and stores which hand holds which item for both bodies. The clone still never swings it.
- **Items:** an item held by a hand that leaves the body, or by a hand that can no longer grasp (2A's capability), is released as its own loose object at that moment. In this stage it is rigid, has no tissue, and takes no damage. It is stored like a piece (what it is, where it rests).
- Capabilities, nerve signal and the condition list update in the same transaction, as in 2A: a body with no head is not alive; a missing leg cannot stand; a missing hand cannot grasp.

### How it leaves

- The server records, for each new piece, the velocity it starts with: the blade's velocity at the cut, scaled by the share of the strike's starting momentum that the blade still had when it left that body (zero if it stopped inside), plus a small push away from the body. **(call)** This is the momentum at the end of the blade's passage through the body, not at the exact voxel that parted the piece: it is cheap, and it gives the wanted difference, since a cut that only just gets through has little left and a clean pass has a lot. Momentum left over carries on into whatever the blade meets next, including a piece behind the body. So a charged sweep flings a forearm or sends a head arcing, and a cut that only just gets through lets it tumble off and drop. **(owner, for the head; extended to all pieces as a call)**
- The scale, the push, and a cap on the speed are tuning knobs.

### Falling and lying

- The browser moves loose pieces and items: gravity, spin, bouncing off the floor and walls with friction, coming to rest. It is a simple rigid body per piece, not a general physics engine. **(call)**
- When a piece comes to rest (and again if it is disturbed and settles), the browser tells the server where, and the server stores that resting pose, so a reload shows the arena as it was and the server can hit-test a piece where it lies. This replaces the main design's "loose pieces' resting places live in the browser". **(call)**
- A strike can hit any body the blade crosses: the clone and any piece. The browser already sends the target's pose with a strike; it now sends the pose of every body the blade's path comes near. A piece in flight can be hit too.
- Walking into a piece nudges it; pieces never block movement. **(call)**
- The player and the clone can no longer walk through each other: they push apart like two upright cylinders. **(call; noticed in 2A)**
- A limit on loose pieces (default 64, a knob): past it, the oldest piece at rest is removed. **(call)**
- **One viewer (call):** the game is played from one browser at a time. That browser moves the pieces and the clone and its reports are taken as they come. A second browser may connect and will see stored state, but nothing is done to make two browsers agree on motion.

## 6. The body that is left

### Losing a leg

- **Cut below the knee:** the clone goes down on that side onto the knee stump and kneels on the other leg. **(owner)**
- **Cut at the thigh, no knee left (call):** there is nothing to stand on at that side; it sits lower, on the remaining knee, with the hands down for support.
- **Both legs gone (call):** it lies forward and drags itself by the arms.
- **Going down:** a stumble toward the missing side and a catch, over about a second, not a snap. **(owner: "stumble to the ground")**
- **Still mobile (owner):** in each of these states it can shuffle: slowly, with every contact it has (foot, knee, stump, hand) planted and stepped by the same foot-target method the walk uses. Speeds per state are knobs.
- The rule is general, not a list of special cases: each frame the body works out which supports it has (feet, knees, stump ends, hands), picks the lowest stable arrangement, and solves the limbs to them. The cases above are what that should produce. If a general solver proves too much for this stage, the named cases are the minimum. **(call)**

### Losing an arm or hand

- The stump moves as the arm did. A two-handed pose falls back to one hand. Nothing else changes in this stage.

### Losing the head, or dying another way

- The body crumples to the ground: the joints give way and it folds down over about a second and lies still. **(owner)**
- The neck sprays, then gushes, then pools for some time. **(owner)**
- A crumpled body is still a body: it can be cut further, and pieces can be taken off it.
- **Crumpling is posed, not simulated (call):** the browser folds the body through a short collapse into one of a few lying poses chosen by which way it was pushed. The pose the server needs for hit tests must describe a lying body, so the pose message gains the root's tilt (today it carries position, heading and height only).

### So that there is something to see

- The clone still does not attack. It turns to keep facing the player and edges away when the player is close, at whatever speed its state allows, so crippled movement can be seen. **(call; offered to the owner, not objected to)** One new tuning knob turns this off so the clone stands still (the first piece of the later punching-bag menu).
- **Where the clone is, is stored (call):** the browser reports the clone's position, heading, tilt and posture (standing, kneeling, sitting, dragging, crumpled) whenever it settles, and the server stores it. After a reload the clone is where it was, already in that posture, next to its own pool and pieces, without replaying the fall.

## 7. Blood

### Wounds

- A strike that opens flesh creates wound records in fold3: where (body, part, a position on the cut face), how big (voxels of blood-carrying tissue opened), what kind of place, and when. A severing makes one on the stump and one on the piece.
- **Pressure by place (owner's idea, numbers are calls):** each part has a bleed class.
  - Spray: neck. Far, fast, in pulses.
  - Spurt: torso, hips, upper arms, thighs. A shorter pulsing stream.
  - Drip: forearms, hands, fingers, lower legs, feet, head (other than the neck). Drops falling from the wound.
- A wound's output starts at its class and size, and falls over time to a slow drip. On the body it then stays at that drip indefinitely in this stage (nothing stops it yet). On a loose piece it runs dry in a few seconds. **(call on the curves; all knobs)**
- A deep cut that does not sever bleeds the same way at a smaller scale, so a slash across the neck sprays even if the head stays on. **(call, offered to the owner)**

### In the air

- The browser turns each wound's output into drops: small red voxels, about half the size of a body voxel, launched from the wound along its outward direction with spread and speed from the bleed class, then falling under gravity. **(owner: temporary voxels)**
- Drops exist only in the browser. They are not stored and not sent. A cap on live drops (a knob) keeps the frame rate.

### Paint

- Where a drop lands, that spot is painted: a voxel face on a body or a piece, or a cell of the floor or a wall. Floor and walls take paint on the same 20 mm grid as voxels. **(owner: paint over voxels)**
- Paint has a small number of strengths (for example 1 to 3) so a single drop reads as a speck and a pool reads as solid; more blood on the same spot raises it to the cap. **(call)**
- **On the body:** paint also runs. From a bleeding wound, and from any heavily painted spot, it creeps down the surface a voxel at a time under gravity, leaving a streak that thins as it goes. **(call)**
- **On the floor:** under a steady source the pool spreads outward cell by cell to a limit set by how much has fallen. A moving source leaves a trail. **(call)**
- **On the blade:** the length of the blade that passed through flesh is painted. **(call)** The player's sword is not a stored object, so blade paint lives in the browser only and is gone after a reload; this is the one exception to "a reload shows the same stains".
- **Stored:** the browser sends paint to the server in small batches; the server checks each batch loosely (a body spot must be an existing surface voxel of a body that has a wound or is a piece; a floor or wall spot must be inside the arena; the batch must be within a rate limit), stores it, and sends it to any other viewer. A reload shows the same stains. **(call)**
- **Bounded:** paint is one row per painted spot, not per drop, so a pool cannot grow the store past the arena's surface. Body paint goes with the voxel: a painted voxel that is removed takes its paint with it; one that moves to a piece keeps it.
- Reset clears all paint, wounds, pieces and dropped items, and restores both bodies and what they held.

### Discoloured skin

- Skin within a few voxels of a cut face is tinted red-dark, strongest at the edge and fading out over about 60 mm. **(owner asked for the effect; distance and look are calls)**
- It is worked out by the browser from the voxels (how near a skin voxel is to removed tissue of its own body) and is not stored. **(call)** Bruising from blunt blows, which the owner also asked for, is stored damage and belongs to the weapons stage.

## 8. What lives where

**fold3 (server)**
- Loose pieces as bodies: origin, time, starting velocity, resting pose.
- Voxels, re-assigned to pieces; parts and joints split or moved.
- Dropped items: what, where it rests.
- Wounds: body, part, place, size, class, time.
- Paint: body-voxel faces and floor/wall cells with a strength.
- Tuning knobs for everything marked as one above.
- Capabilities and conditions, as views, now reflecting missing parts.

**Browser**
- Motion of pieces and items until they rest; drops; the running and spreading of paint (reported to the server as paint); discoloured skin; the clone's posture, collapse and shuffling; the clone's facing and edging away.

**Messages (builder's to shape)**
- Server to browser: pieces created by a strike (with starting velocity) arrive with that strike's result, so the browser can release them in step with the blade as it does voxels; wounds; paint from other viewers; items released.
- Browser to server: resting poses; paint batches; strikes carrying the poses of every body near the blade's path, including the root's tilt.

## 9. Constraints carried from earlier stages

- No floats stored in fold3; integers in millimetres, thousandths and so on.
- fold3 views cannot be recursive: connectivity is computed in the write.
- Removing and re-adding the same keys in one fold3 transaction is very slow; overwrite instead (matters for re-assigning voxels to a piece and for reset).
- A change to a stored row's layout needs `FORMAT_VERSION` bumped; the marker file then moves the old arena aside on start.
- The server's hit tests use rigid parts; the browser draws blended joints; a few centimetres of difference at joints is the accepted tolerance. The cut face of a severed joint should be drawn as the tissue it is, not as skin (stage 1 draws intact joint faces as skin).
- The browser draws at most two bodies of 16 parts today, and rebuilds a body's whole surface on any change. Pieces need many bodies and cheaper updates.
- Plain JavaScript and WebGL2 in the browser, no libraries, no build step. Rust on the server.
- Everything the strike does stays in one transaction.

## 10. How we will know it works

Things the owner should be able to do in the running game:

1. Cut the clone's forearm through: it drops at once, tumbles, comes to rest; the stump drips; the piece drips briefly; skin at both cut ends is discoloured; paint collects under the stump.
2. Do the same with a charged sweep: the forearm is flung.
3. Cut the sword hand off (when the clone holds something): the item falls separately.
4. Cut a leg below the knee: the clone stumbles down to a knee stump and a kneel, and shuffles away from the player.
5. Cut a leg at the thigh; then the other leg: lower each time, still moving.
6. Cut the neck part-way: spray without severing. Cut it through with a light blow: the head tumbles off. With a charged blow: it arcs away. The body crumples and a pool grows.
7. Cut a piece lying on the floor in two.
8. Reload the page: pieces, the dropped sword, stains, wounds and the clone's place and posture are as they were (blade paint excepted). Press reset: everything is gone and both bodies are whole.
9. Walk into the clone: no passing through.

Tests the builder owes: the connectivity walk and the bridge rule on constructed bodies; a piece's voxels, parts and capabilities after a severing, all in one transaction; a piece cut again; starting velocity from blade speed and momentum; paint validation, bounds and reset; the store not growing past its limits; pose with tilt agreeing between browser and server; and the browser's piece motion coming to rest.

## 11. Left to the builder

- Table, view and message names and layouts.
- The rigid-body method for pieces and how a piece's shape is approximated for bouncing.
- How supports are chosen and solved for a body missing limbs, within section 6.
- The collapse poses.
- All numbers: they start as guesses and become tuning knobs.
- How to draw many pieces and paint efficiently.
