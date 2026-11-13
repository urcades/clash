# Stage 2B-2: six weapons, the rack, and blunt damage

Date: 2026-11-13. Builds on `2026-11-12-voxel-duel-arena-design.md` (sections 14–16 describe what exists) and `2026-11-12-stage-2b1-severing-design.md`. Where this document disagrees with them, this one wins for stage 2B-2.

Stage 2B is being built in pieces, each played before the next is planned: (1) severing, done; (2) this document; (3) eyes and blindness; (4) an overhead camera with hover aiming.

Lines marked **(owner)** are what the owner said. Lines marked **(call)** are the designer's decision and can be overruled. Unmarked detail follows from one of those or from what is already built.

## 1. Why

There is one weapon, and it only cuts. The fight is meant to be read from the body, and so far the body can only be opened and taken apart. Different weapons should leave different damage that can be told apart at a glance: a slice, a tunnel, a bruise, a break. This piece adds the other five weapons, a way to choose between them, and blunt damage as a visible thing of its own.

## 2. Goals

- Six weapons: broadsword (exists), mace, morning star, spear, dagger, punching gloves. **(owner)**
- A rack on the arena wall. Walk up to a weapon, see a hint to hold E, hold E, and the held weapon and the wall weapon change places. **(owner)**
- A blunt blow leaves major bruising on bare skin. **(owner)**
- Struck hard enough at the right angle, parts of the body are dislodged or broken visibly. **(owner)**
- A limb whose bone is fully broken hangs uselessly. **(owner)**
- The spear is about reach and thrusting; it produces bleeding and organ damage; at its best a solid thrust to the head kills in one hit; it has no sweeping attacks, so it is easy to dodge, and later to parry or deflect. **(owner)**
- Dagger: shortest, fastest, weakest; needs a charge or a soft target. Morning star: the mace's meaner sibling, blunt mass plus spikes that tear small bleeding punctures; slowest and heaviest. Punching gloves: both hands, jabs and hooks, bruises and at full charge breaks, never opens skin. **(designer's proposals; the owner said "they all seem correct")**
- Light and heavy attacks, movement-chosen variants, aim by camera pitch and hold-to-charge work for every weapon, as they do for the sword. (Carried from stage 2A.)

## 3. Not in this piece

- Armor, and armor denting under blows. **(owner: later)** The way voxels deform here is chosen so armor can use it.
- Parrying, deflecting, blocking: they need an opponent who defends (stage 3). The spear's thrust is built so that it can be knocked off line then.
- Projectiles: bow and arrows, thrown knives. **(owner: "eventually")**
- Weapons taking damage themselves (dents, breaks). Later, with materials for items.
- Blood loss weakening or killing. Bleeding stays visual, as in 2B-1.
- The clone choosing or changing weapons. It keeps its broadsword. **(call)**
- Any change to how standing and walking feel.

## 4. What must not happen

- A blunt weapon that removes voxels like a blade, or a blade that bruises. The damage must say what did it.
- Bruising that looks like blood paint, or like the reddening around a cut. Three different things, three different looks.
- Six weapons that differ only in numbers. Each must look different in the hand and leave a different mark.
- The rack or a swap leaving the stored arena inconsistent (a weapon in two places, or nowhere).
- Tuning the sword's existing numbers as a side effect.

## 5. Blunt damage

### What exists

A strike carries momentum. An edged weapon shears voxels (removes them); when it can no longer shear, it stops and crushes what it rests on. A crushed voxel stays in place, is drawn darker, and no longer counts as intact: crushed bone fails the "enough bone" test, crushed nerve breaks the signal, crushed tissue does not hold a part on. Weapons already have a contact kind (edged, blunt, piercing) and a contact area; only edged is used.

### Which contact a hit is (call)

- A weapon is described as zones along its length, each with a contact kind, thickness and contact area: the sword is one edged zone; the dagger one edged zone that ends in a point; the spear a long blunt shaft (little mass) ending in a piercing head; the mace and morning star a haft that does little and a blunt head (the morning star's head also carries spikes); a fist is one short blunt zone from wrist to knuckles.
- The server decides the contact for each voxel met from geometry, never from the variant's name: the zone that met the voxel gives the kind; a zone that "ends in a point" pierces when the weapon is travelling mostly along its own length (a thrust) and cuts when it is travelling across it.
- The existing rule for a blade that has stopped (it crushes what it rests on) is unchanged, so the sword behaves exactly as it does now. The new blunt rule below applies only to blunt zones.

### Blunt contact

- A blunt weapon never shears. It spends its momentum crushing, starting where it lands and working inward along its direction of travel, spreading over its contact area. **(call on the mechanics; all numbers are knobs)**
- **Skin is tough against blunt blows:** skin and fat over a blunt impact are bruised, not crushed, until the blow is heavy enough to split them. Muscle underneath is crushed more easily, and bone breaks when the momentum reaching it is over its impact threshold. So a moderate blow bruises; a hard one breaks the bone under skin that is still whole; a very hard one pulps everything across. **(call)**
- Momentum that the body absorbs staggers it more than a cut of the same strength (the stagger rule exists from stage 2A).

### Bruising **(owner)**

- A bruise is stored damage: each skin voxel has a bruise level from 0 to 3, raised by the blunt momentum that reached it. **(call)**
- **Look:** level 1 reddened, level 2 dark red-purple, level 3 purple-black. The centre of a hard blow is darkest, fading outward over a few voxels. It tints the skin voxel itself; it is not a layer of paint and does not run or drip.
- Repeated blows on the same place deepen it to the cap.
- A bruise stays for the round; reset clears it. A bruised voxel that moves to a severed piece keeps its bruise.
- Crushed flesh under bruised skin shows through as a darker, sunken-looking patch (crushed voxels are already drawn darker when exposed; under intact skin the bruise carries the signal).

### Breaking **(owner)**

- **Partly broken (call):** some of a bone's cross-section is crushed, but enough is intact. The limb works. The skin over it is bruised dark. Another blow there finishes it.
- **What keeps a broken limb on (call; this changes 2B-1's attachment rule in one respect):** crushed muscle still holds a part on; crushed bone, skin and fat do not. So a blow that breaks the bone and pulps the muscle around it leaves the limb attached by that muscle, hanging. Flesh left crushed by a stopped blade now holds too, which is the more sensible reading.
- **Burst (call):** a blunt blow that lands on flesh already crushed, with enough momentum left, bursts it: those voxels are removed (as crumbs and drops). A limb comes off under blunt blows only when the muscle across it has been burst, by one very heavy blow or by repeated ones.
- **Fully broken (owner):** the bone is crushed right across. The limb no longer works (the capability rule already says so) and hangs uselessly: its joints go slack, and it also bends at the break, so it is visible where it was hit. **(the bend is a call)** A hand on a broken arm drops what it holds (existing rule).
- **Where it bends (call):** the browser finds the break as the level along the limb's length where the bone's intact cross-section is smallest once the limb has stopped working, and lets the part hinge there, limp, as it already lets a leg hinge at the knee. One break per part is enough. The server keeps treating the part as one rigid piece, so its hit test on a dangling limb can be off by more than the usual joint tolerance; accepted for this piece, and stated.
- **A broken leg** gives way and the body goes down into the postures built in 2B-1.
- **Ribs and skull (call):** these do not hang. A chest with broken ribs is drawn slightly caved over the break; a skull blow that crushes enough brain kills without opening anything. The owner was offered both and did not object.

### Dislodging **(owner)**

- **Knocked off:** a blow, or a second blow, that bursts the muscle right across frees the limb as a piece, which is flung by the momentum left, as cut pieces are. A charged mace takes a hand off at the wrist in one blow; a forearm takes a charged blow on an arm already broken.
- **Knocked out of place (call):** burst voxels leave a pit; fragments cut off by it come away as crumbs and small pieces under the existing rules. It is what makes a pulped area look broken open and not only dark.
- **Dents (call, minimal in this piece):** crushed voxels are drawn pushed in by a fraction of a voxel along the direction of the blow that crushed them, so a crushed patch reads as a dent. The direction is stored with the crush (one small value per crushed voxel). This is the hook armor will use later: an armor voxel that is dented rather than removed.

## 6. The weapons

Each weapon is a row in fold3 (as the sword is): contact kind, length of grip and business end, thickness, contact area, mass, and per attack the base momentum and the three stage times. The numbers below are starting points and all become knobs or seed values; the builder calibrates them against the body, as was done for the sword, without changing the sword's.

| Weapon | Hands | Contact | Reach | Speed | What it leaves |
|---|---|---|---|---|---|
| Broadsword | right | edged | long | medium | slices; severs |
| Dagger | right | edged, with a point | short | fastest | shallow slices, narrow stabs |
| Spear | both | piercing | longest | medium | deep narrow tunnels, organ hits, heavy bleeding for its size |
| Mace | right | blunt | medium | slow | bruises, breaks, knocks parts off |
| Morning star | right | blunt, with spikes | medium-long | slowest | bruises and breaks, plus small bleeding punctures |
| Gloves | both, no item | blunt | arm's length | fast | bruises; charged, breaks a jaw or rib; never opens skin |

### Piercing (the spear, and the dagger's stab)

- A point meets very few voxels at a time, so the width-binding rule barely applies and it goes deep on little momentum. It removes the voxels on its line: a tunnel. **(follows from the existing rules; the piercing contact kind sets a small cross-section)**
- A tunnel opens little flesh but reaches organs. A puncture wound bleeds at a higher class for its size than a slice of the same size. **(owner: emphasis on bleeding and organ damage; the class bump is a call)**
- A thrust through the brain or the heart kills (existing rules). **(owner: one-hit kill with a solid thrust to the head)**
- A click pokes into muscle and stops at bone; a charged thrust goes through. (Existing momentum rules.)

### The spear in the hand **(owner for the character; details are calls)**

- Two hands on the shaft; the left hand follows the shaft.
- Standing, moving forward, and after a dash: thrusts (stab and lunge), which are its real attacks.
- Strafing: a short sideways jab at the same reach; backing off: a quick withdraw-and-thrust. In the air: a downward thrust. No sweeps.
- The thrust travels along a straight, narrow line and commits: it cannot be redirected once released. That is what makes it easy to sidestep now and to deflect later.
- Inside about half its reach it is weak: the point is past the target and the shaft does little (a blunt contact with small momentum).

### Mace and morning star in the hand

- One hand, the same six movement-chosen swings as the sword (diagonal, level and backhand swings, a forward strike, a chop, a lunge), with their own slower timing and heavier follow-through. **(call: the mace, morning star and dagger use the sword's keyed arm poses unchanged, re-timed; only their length and so their reach differ. The spear and the gloves get new keyed swings, found with the existing search tool.)**
- The head is a small blunt volume at the end of a haft; the haft does little.
- Morning star: the head's spikes are piercing contacts of short depth laid over the blunt blow, so each hit bruises and breaks like the mace and also leaves a few small punctures that bleed.

### Dagger in the hand

- One hand, the sword's swings shortened and quickened; the forward attack is a quick stab. Low momentum: a click opens skin and muscle; a charge, or a soft target (neck, belly), does real harm.

### Gloves

- No item: the hands themselves. Selecting the gloves empties the right hand (the previous weapon goes to the rack) and both fists come up into a guard.
- Light: a jab with the leading hand. Heavy: a cross or hook with the rear hand. Strafing: hooks from that side. Forward: a straight. In the air: a downward hammer fist. After a dash: a lunging straight.
- Blunt contact with a small area and the least momentum of the six. Bruises; at full charge can break a jaw, a rib or a forearm. It never splits skin, as a rule and not by tuning accident: its zone is marked soft, and a soft zone only ever bruises skin and fat, whatever its momentum.
- The gloves are one item worn on both hands. A light attack strikes with the left fist, a heavy with the right.
- A hand that cannot grasp cannot punch with that hand.

## 7. The rack **(owner)**

- One wall of the arena carries a rack with a place for each of the six weapons. The player starts holding the broadsword, so the rack starts with five places filled; the gloves hang there as a pair.
- Standing within reach of a filled place and facing it shows a hint: "hold E: take the mace" (or whichever). Holding E for about half a second swaps: the held weapon goes to that place, the wall weapon to the hand. Empty-handed (after gloves), the wall weapon is simply taken and the gloves return to their place.
- Not while a swing or a charge is in progress. **(call)**
- **Each weapon has its own place (call):** every weapon is an individual item with a home place on the rack. Swapping returns the held weapon to its own home place and takes the one being faced. A weapon with no home place (the clone's sword, a second broadsword) is put down at the player's feet when swapped away.
- The server refuses a strike that names a weapon the attacker is not holding. **(call)**
- **Dropped weapons (call):** the same hold-E works on a weapon lying on the floor (the clone's dropped sword): the held weapon is put down where the player stands and the dropped one is taken.
- Where every weapon is (a hand, a rack place, the floor) is stored in fold3 with 2B-1's "who holds what", and a swap is one transaction, so a weapon is always in exactly one place. A reload keeps it. Reset returns every weapon to its starting place.
- A weapon keeps its blood stains when it goes back on the rack; stains on weapons are still browser-only and are lost on reload, as blade paint is. **(call)**
- The reticle, reach and preview follow the held weapon: the reach circle on the floor, the path line, and the voxels the weapon would meet. For blunt weapons the preview marks where the head will land instead of a slice.

## 8. What lives where

**fold3**
- Weapon and attack rows for all six (seed data); knobs for the new rules.
- Bruise level per skin voxel; the dent direction of crushed voxels.
- Where each weapon is: held, on a rack place, or on the floor.
- Strikes, wounds, pieces and capabilities as before; a strike records the weapon used.

**Browser**
- Each weapon's shape (built from its row), the swings for each weapon, the hinge at a break, the caved chest, dent drawing, bruise colours, the rack and the E hint.

**Messages (builder's to shape)**
- Browser to server: a swap request (which place or floor item). Strikes already name their weapon.
- Server to browser: where weapons are; bruises with voxel changes.

## 9. Constraints carried from earlier stages

- No floats stored; one transaction per strike and per swap; refusals write nothing.
- Never write a key that sorts before many keys already removed in the same transaction; remove before writing in bulk moves.
- A change to a stored row's layout bumps `FORMAT_VERSION`.
- The sword's seed numbers and the 2A calibration tests do not change.
- Swing poses for one-handed weapons come from the existing keyed swings and the committed search tool; the standing and walking code is not touched.
- Plain JavaScript and WebGL2, no libraries; Rust on the server.
- The server is the authority: the browser previews and reveals; it does not decide damage.

## 10. How we will know it works

Things the owner should be able to do:

1. Walk to the rack, see the hint, hold E, and walk away holding the mace, with the sword now on the wall.
2. Hit the clone's bare upper arm with the mace, lightly: a red bruise. Harder: a dark bruise and, underneath, a partly broken bone; the arm still works. Charged: the arm hangs, bent at the break, and the sword drops.
3. Mace to the shin: the clone goes down. Mace to the head, charged: it dies with the skull unopened.
4. A charged mace blow across a wrist: the hand comes off and is flung.
5. Take the spear: thrusts only. A click stops in the muscle; a charged thrust to the chest tunnels through and the wound spurts; a charged thrust to the head kills. Step sideways from where a thrust was aimed and it passes.
6. Take the dagger: quick shallow cuts; a charged stab to the neck sprays.
7. Take the morning star: the mace's bruise and break, with a few small bleeding holes in it.
8. Take the gloves: fists up; jabs bruise; a charged cross to the ribs breaks them; skin never opens.
9. Pick the clone's dropped sword up off the floor.
10. Tell, from across the arena, which weapon made which mark on the clone.
11. Reload: weapons, bruises and breaks are as they were. Reset: everything back.

Tests the builder owes: blunt resolution on constructed limbs and on the real body (bruise only, break under whole skin, crush across and free); the cap that keeps gloves from splitting skin; piercing depth and narrowness against edged for the same momentum; the puncture's bleed class; every weapon × light/heavy × six variants producing a valid strike the server accepts; a swap as one transaction with every refusal case; each weapon always in exactly one place across swaps, drops, severing, reset and reload; the sword's calibration tests untouched; the break hinge chosen at the smallest intact cross-section; crushed muscle holding a limb on and burst muscle freeing it, with 2B-1's severing tests otherwise unchanged; a strike with a weapon not held refused.

## 11. Left to the builder

- All numbers, calibrated per weapon against the real body and then exposed as knobs or seed values.
- How blunt momentum spreads and attenuates through tissue, within section 5.
- The swing shapes for the spear and the gloves, and the re-timing of the one-handed swings.
- How the rack is drawn and where on the wall it sits.
- Table, view and message names and layouts.
