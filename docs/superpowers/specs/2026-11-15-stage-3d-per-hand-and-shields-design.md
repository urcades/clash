# Stage 3D: per-hand wielding and shields — design

Date: 2026-11-15. Fourth piece of stage 3 of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`; stage 3 is laid out in
`2026-11-13-stage-3a-clone-attacks-design.md` section 1). It extends that
document's sections 5 (either hand) and 5b (grips) and builds on 3B
(`2026-11-14-stage-3b-clash-block-parry-design.md`: weapons clash, the guard,
crouch, parry). Written while 3B was being built on `stage-3b` (3B-1 and most
of 3B-2 in, 3B-3 not started; read at 3467870). 3D is built after 3B is
finished and merged; section 12 lists what depends on how 3B ends.

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** From the stage 3 brief: "we should consider figuring out what
per-hand wielding looks like, and allowing weapons to be carried with shields
(think: Elden ring or dark souls style multi-hand armaments)".

**(owner)** From the 3B brainstorm: "hold a button to block with the current
weapon I'm holding, or a shield if one is equipped. Shields can block a
greater area of attack, more styles of attacks (swings, thrusts, bludgeons),
and potentially their material properties can withstand harder
metals/penetrating weapons." And: "blocks shouldn't be perfect bubbles of
protection"; "This is why spears are formidable against shielded opponents —
they have the ability to pinpoint attacks around a shield."

**(owner)** On the stance, with two pictures of an armoured figure holding a
sword low in the right hand and a tall kite shield on the left arm: "when held
in a neutral stance, I'd expect a sword + shield to look similar to this
stance … if the shield is held up (blocking) the sword should remain at the
side in a neutral stance. I'd expect this to be the position I take while
blocking any attacks with a shield".

**(owner)** On the hands and the buttons: "any one handed object/item/weapon
in this game should be able to be held in either hand. I think we should
essentially adapt left/right click to represent either hand's light/normal
attack, with a key modifier (X?) making attacks 'heavy'."

**(owner)** On two-handing with both hands full: "Being able to 2-hand a
weapon when wielding two weapons means we need to be able to sheath or put a
weapon away, and then ready it again, all of which require new animations."
Shown the proposal in section 8 (hip or back, `Q`, a moment's cost, a stowed
thing still solid): "this makes total sense to me".

**(owner)** On the shields (a tall iron-faced kite shield and a small round
wooden one, section 7): "both of these shields seem good to include."

**(owner)** On materials: "materials should definitely be a real physical
property. one we apply to both actors/players, armor/clothing, the
environment, and weapons/items. the implicit detail here is that weapons with
wooden parts might be able to be destroyed during combat, if we apply the same
thinking to shields".

**(owner)** On force: "both the material/weight and the actual actor's
strength + movement + momentum should factor into clashes, and fighting in
general. My hope is that we can get into really rich dynamics where for
example, an overhead axe swing, maximally charged, done from a leap or ground
above an opponent, could literally cleave the opponent in two given the
combined weapon, material, weapon weight, falling momentum, weight of
attacker, and so on."

**(owner)** On the order of that work (section 11): 3D carries item
materials, a weight derived from them and a clash decided by weight and
motion; then a new piece, "physical blows", before the clever clone: "yes".

**(owner)** On the rack with two hands (section 5): "this makes sense to me".

**(owner)** On the clone (section 9), asked whether it starts with a shield or
just the sword: "let it start with both".

## 2. Goals, non-goals, anti-goals

Goals
- Each hand holds its own item: any one-handed weapon or shield in either
  hand, for both bodies.
- Each mouse button is a hand; a held modifier makes that hand's attack heavy.
- The rack and the floor work per hand; a hand can be emptied.
- Every item is made of materials and has a weight that follows from them.
  The clash between weapons, guards and shields is decided by weight and
  motion; the stand-in thrust factor is gone.
- Two shields: solid plates that cover what they physically cover, hang at
  the side when carried and are raised with the block key while the weapon
  stays ready. Their material matters.
- A held item can be put away on the body and readied again, so a weapon can
  be taken in two hands when both hands were full.

Non-goals (other pieces)
- Force on flesh from weight, swing speed, the attacker's body and falling;
  an axe; a leap attack; higher ground. That is "physical blows" (section
  11). In 3D a blow that meets no weapon or shield wounds exactly as today.
- Items wearing, splintering, denting or breaking (the weapon-damage piece).
  3D gives it the materials to read.
- Armour and clothing; materials for the environment.
- Stamina, and a heavy shield tiring its bearer (3C).
- The clone using any of this by its own mind: raising a shield, striking
  around one, choosing what to carry, sheathing (3E).
- A crossed guard with two weapons, and both hands swinging at once.

Anti-goals
- A shield must never be a bubble. A blow is stopped only where its path
  physically meets the plate; fingers, legs, the back and whatever the plate
  does not cover stay targets. No solid is ever made wider or thicker than
  the thing drawn.
- No table of "this shield beats that weapon", and no "a shield reduces
  damage by N %". What a material does comes from its own numbers.
- The clone must not cheat and neither may the player: one rule on the
  server for both bodies, whichever hand holds what.
- The pinned sword strike, the same-blow test and the recorded strike lines
  stay as they are for a blow that meets no weapon or shield.

## 3. Approaches

Three ways to stage it were weighed.

1. **Foundation first, four builds (chosen).** Two hands; then materials and
   weight; then shields; then sheathing. Each is played before the next is
   planned. Shields arrive third, but onto hands that already hold anything
   and a clash that already knows weight, so nothing is built twice.
2. **Shield first, as a special off-hand slot.** A shield is in the owner's
   hand soonest, but the slot is torn out again when any item may go in
   either hand, which the owner has decided.
3. **One build.** Too much changes at once for the owner to judge the feel of
   any one part, and the clash re-tuning would hide behind new controls.

**(call)** The owner left the how to the designer; approach 1 was stated to
them and is used.

## 4. Two hands (build 3D-1)

What is held
- **(owner)** Any one-handed item can be held in either hand, and the two
  hands may hold two different items: sword and shield, sword and dagger, two
  maces.
- The server's `holds` already keys by (body, hand). What changes is every
  rule that assumed one item per body: taking, giving up, the grip, which
  weapon a strike is thrown with, what guards.
- **(call)** A weapon held in two hands fills both hands, as now. The gloves
  are worn on both hands and a gloved hand holds nothing else (a guess the
  owner let stand). Bare, a hand punches.
- **(call)** A hand that can no longer grasp drops what it holds; the other
  hand's item is untouched. The existing rules for a two-handed weapon losing
  one hand stand.

How two items are carried
- **(owner)** When the other hand also holds something, a one-handed weapon
  is carried low at the side, as in the owner's pictures: sword and dagger,
  or sword and shield, hang at the two sides. A lone one-handed weapon keeps
  today's carried pose (the low guard), so nothing recorded changes. (Chosen
  from three: this; low at the side always, which would need the recorded
  strike lines re-recorded; today's carry mirrored, where two blades cross.)
- **(call)** The change between the two carries, when the other hand fills
  or empties, is eased as a change of grip is today.

The buttons
- **(owner)** Left click is the left hand's light attack, right click the
  right hand's. Holding the heavy modifier (`X`) while clicking makes it that
  hand's heavy.
- **(call)** Holding the click charges that hand's attack, as holding does
  today. The modifier is read when the click goes down.
- **(call)** With one weapon in two hands, either button swings it. With the
  gloves, each button punches with its own hand.
- **(call)** An empty hand's button throws a bare punch with that hand, by
  the bare fist's numbers, whatever the other hand holds. (Today the server
  allows the bare fist only to a body holding nothing, and a punch poses both
  arms; both change so that one arm punches and the other keeps its item.)
- **(call)** A hand that is gone or cannot grasp does nothing on its button.
  This reverses 3A-2, where a body with one working hand used both buttons
  with it: light is now that hand's own click and heavy is `X` with it.
- **(call)** One swing at a time per body, with today's recovery rule: a
  click for the other hand during a swing or its recovery waits or is dropped
  exactly as a second click is today. Letting the other hand start sooner is
  the first thing to try if two weapons feel pointless; it is not built.
- **(call)** A left-hand swing is the right-hand swing mirrored, as 3A-2
  already does for a body whose right hand is gone. No new swing sets.
- **(call)** Keys for a browser that cannot lock the pointer (the test
  panes): `Z` is the left hand, `G` the right, with `X` the same modifier.
  `X` stops being the unlocked light attack that 3B-2 made it and `G` stops
  being heavy.
- **(call)** `X` sits under the hand that also holds `D`; if a heavy while
  strafing right is awkward, the modifier is one constant to move. For the
  owner to judge.

The guard with two items (before shields exist)
- **(owner)** `F` blocks with what is held.
- **(call)** One guard per body, as 3B built it. With two weapons, `F` raises
  the one that makes the better guard (the greater guard weight); the other
  stays at the side. With a shield held, section 7 rules.

The grip
- **(call)** `Q` with the other hand empty works as today. With both hands
  full it is refused (today's text, "the other hand is not free") until
  sheathing is built (section
  8). The weapon `Q` acts on is the right hand's if it has a two-handed grip,
  else the left's.

The server
- The strike must say which hand threw it, since both hands may hold the same
  kind of weapon. **(call)** The hand is added to the strike line in a way
  that leaves every recorded line valid byte for byte: absent, it means what
  it means today (the body's one weapon). The server checks that the named
  hand holds the named weapon in the grip the attack names.
- Every held item is a solid for the clash (3B-1 already places one solid per
  held item). The first thing a blow's path meets decides.
- **(call)** The clash record and the guard stay one row per body, but each
  now says which hand's item it is about, and what a strike line says the
  struck body's weapon is doing names the hand too (again leaving recorded
  lines valid). A blow that meets the other item meets a carried one. Without
  this both items would be credited as swinging or as guarding, and a body
  could not strike from behind its own raised shield (section 7). (As
  planned: the strike line names the hand and the guarding item is worked
  out in 3D-1; the stored rows gain their hand in 3D-3, where it first
  matters.)
- **(call)** The reticle shows the swing of the hand whose button was pressed
  last (the right, to begin with).

## 5. The rack and the floor with two hands (build 3D-1)

**(owner, agreed as a whole)**
- Stand by an item on the rack or the floor, hold `E` and click: left click
  takes it in the left hand, right click in the right. If that hand holds
  something, the two change places, as a swap does now.
- `E` alone, held as today, takes it in an empty hand, the right first. With
  both hands full it swaps with the right hand.
- Hold `E` and click a hand's button while near no item: that hand's item is
  put down at the feet; at the rack it goes back to its own place.
- A two-handed weapon taken with both hands free is held in two, as now;
  taken with the other hand full it is held one-handed if it has a
  one-handed grip, and refused if it has none.
- The gloves need both hands: taking them gives up both hands' items.

**(call)** Made precise after the builder check:
- While `E` is held, a click is a take or a put-down and never an attack.
  `E` alone still fires by itself after its half second, as today; a click
  during the hold fires at once for that hand. So choosing a hand means
  clicking before the hold completes. The hint by an item names both ways
  ("hold E, or E + click for a hand").
- Where an item given up goes. Today it returns to its own rack place from
  wherever the body stands. From 3D-1: taken at the rack, the item given up
  goes to its own rack place, as now; taken from the floor away from the
  rack, it is put down at the feet, where the new put-down also leaves
  things. (The message the owner agreed to said "the two change places, as
  now", which was not what a swap does; this is the designer's reading of
  it.)
- One weapon held in two hands: `E` alone gives it up whole, as today.
  `E` + click for a hand takes the new item in that hand and keeps the
  weapon in the other hand in its one-handed grip, or gives it up if it has
  none.

## 6. Materials and weight (build 3D-2)

**(owner)** Materials are a real physical property of items, as of bodies.

- Each part of each item is made of a material. **(call)** Seeded so: the
  broadsword and the dagger steel throughout, with a wooden grip; the spear a
  wooden shaft and butt with a steel point; the mace and the morning star an
  iron head on a wooden haft; the gloves leather and padding; the round
  shield wood; the kite shield an iron face on wood.
- **(call)** A material row carries its density and how it yields, in the
  same kind of numbers tissues already have (shear and impact yield and
  failure, what it absorbs). In 3D only the density and, for shields, the
  yield against an edge and a point are read; the rest is seeded for the
  weapon-damage piece. Item materials are a table of their own beside the
  tissues' for now; folding tissues, armour and the environment into one
  notion of material comes with the pieces that need it.
- A part's weight is its size times its material's density. **(call)** No
  weight is typed in or stored. The contact zones a weapon row has today do
  not describe its bulk (their thickness is a contact radius, and the grip,
  the guard and the spear's butt are not zones at all), so each weapon gains
  a list of parts along its whole length, handle and butt included: each
  part's extent, width, thickness and material. Weight is worked out from
  those. The rack's hint names each item's weight, and the server's weapons
  data carries each part's, so the owner can check them against sense (a
  broadsword a little over a kilogram, a dagger under half, a mace about one
  and a half with most of it in the head, the round shield about three, the
  kite shield five or six).

The clash by weight and motion
- **(owner)** Weight, material and the fighter's movement and momentum decide
  clashes.
- **(call)** What each side brings to a meeting becomes:
  - the attacking weapon: how much of its weight is behind the point of
    meeting, times how fast that point is travelling there (the sent path
    already shows this), with the roll as a blow has today. A charged swing
    already travels faster in the sent path, so the charge is not counted a
    second time. A thrust has the whole weapon and the arm in line behind its
    point; a cut has only the share of the blade that swings through. This
    is what replaces `clash.thrust_pm`, which is removed;
  - a swinging weapon that is struck: the same, from its own attack, and
    only while it is actually travelling toward the blow. A weapon being
    drawn back in its windup brings what a carried one does. (The server
    sees the struck weapon at one frozen pose, and today is told the same
    thing in windup, hold and active; the strike line must tell it the stage
    or the weapon's travel.);
  - a carried weapon: a small share of its weight;
  - a guard: its real weight, as squarely as the blow crosses it and as far
    as it has risen. The estimate from attack numbers that 3B-2 used
    (`guard.momentum_pm`, `guard.length_pm`) is removed;
  - two hands and leverage along the struck weapon as now.
- The outcome rule (through weakened, stopped, both stop) and everything a
  clash does afterwards are 3B's, unchanged.
- The exact sum and its knobs are the builder's. It must make these come out
  at the default knobs, tried from client-shaped lines as 3B's were:
  - a charged spear thrust into a mace's heavy swing stops it or goes
    through, against an uncharged and a half-charged mace alike;
  - a dagger stab into the same mace swing is stopped, light or heavy;
  - a sword cut is not stopped by a dagger or spear that is only being drawn
    back;
  - two equal sword cuts that meet both stop;
  - a sword cut through a carried sword loses little;
  - 3B-2's guard examples, as 3B-2 ends up pinning them (a mace on a one-handed sword guard pushes back
    and, repeated, knocks it open; a dagger guard stops almost nothing; a
    spear across stops a lot; gloves stop light blows; a blow under a high
    guard lands; lights alone never open a guard) still hold.
  If no setting gives all of them, the builder stops with the table at the
  best setting found.
- **(call)** This changes how 3B's clashes come out, on purpose. The recorded
  clash and guard lines are inputs and stay; the outcomes their tests expect
  are re-tuned, and the before and after of every example is shown to the
  owner as one table for approval. Nothing pinned for flesh changes.

## 7. Shields (build 3D-3)

The two shields
- **(owner)** A tall kite shield, iron-faced, as in the owner's pictures; and
  a small round wooden shield.
- **(call)** Sizes to start from: the kite about 1.1 m tall and 0.6 m wide,
  covering chin to thigh when raised; the round about 0.6 m across, covering
  head and chest or wherever it is pointed.
- **(call)** A shield is an item like any other: one-handed, in either hand,
  on the rack (which grows by two places), dropped when its hand cannot
  grasp. It is gripped in the hand and lies along the forearm.

How it is carried and raised
- **(owner)** Neutral: the shield hangs at its arm's side, the weapon low at
  the other side. Raised: the shield arm comes up across the front and the
  weapon stays where it was. One raised position for any attack.
- **(call)** Hanging at the side a shield is still solid and covers that
  flank, bringing what a carried thing brings.
- **(owner)** `F` raises the shield when one is held. The kite shield has one
  raised position (it already covers chin to thigh). The round shield
  follows the look, high, middle and low, as 3B's weapon guards do; with one
  position it would always leave the head or the legs open. **(call)** In
  the overhead view the hovered part places the round shield.
- **(call)** With a shield raised, the other hand can attack without the
  shield coming down: the guard is lowered by a swing only when the swinging
  item is the guarding one. So a thrust can come from behind one's own
  shield.
- **(call)** Raising takes longer the heavier the shield (start: the round
  shield about as fast as a sword guard, the kite about twice that), and a
  raised kite shield slows the walk a little. Both follow from the weight
  through a knob, not from a number per shield.
- **(call)** `F` raises every shield held. With no shield, 3D-1's rule
  stands.

What a shield does to a blow
- It is a plate in the clash: flat, with the shield's own outline and
  thickness. A blow's path that meets it goes through 3B's clash rule with
  the shield's weight behind it, so the heavy kite stops far more than the
  round one, and both stop more than a weapon held across.
- The push back, the guard load and being knocked open are 3B's, with the
  shield's weight setting how much it holds. A parry (3B-3) is the same
  timed raise.
- **(owner, after playing 3B-3)** The parry window becomes a property of
  what is held, so that a small shield (a buckler) can have about 400 ms
  where a sword has 240 ms: "Parrying works as expected, it's actually quite
  hard to get the timing right, but doable — it might be good to increase
  the window to ~400ms with smaller shields (bucklers), when they exist."
- **(owner)** Material matters. **(call)** By the material's own numbers:
  - wood yields to an edge and a point: an edge that a wooden shield stops
    bites in and is held there a moment (the attacker's recovery is longer,
    more the harder the blow); a point that beats it punches through with
    more of its blow left than the weights alone would give, and wounds what
    is behind;
  - iron does neither: an edge skids off and a point is turned unless the
    blow simply outweighs the shield;
  - a blunt blow meets both alike and is felt as push and load.
- Nothing wears: a bitten or pierced shield is whole again for the next
  blow. Marks and breakage are the weapon-damage piece.
- **(owner)** It is struck around: whatever the plate does not cover is hit
  by the existing rules, and a spear can be placed past its edge. The hand
  and forearm behind the plate are covered by it; fingers showing past it
  are not.

The shield hand's attack
- **(call)** The shield hand's click is a shove with the face, and with the
  modifier a harder blow with the rim: blunt blows by the existing rules,
  short in reach, with the shield's weight behind them in a clash, which
  makes them good at loading a guard. They get their own short swings.

## 8. Sheathing (build 3D-4)

**(owner, agreed as a whole)**
- A put-away sword, dagger, mace or morning star hangs at the hip; a shield
  or a spear goes on the back. It is drawn there and stays a real object.
- `Q` with both hands full puts the other hand's item away and takes the
  weapon in two hands. `Q` again lets go with one hand and draws the item
  back into it.
- Each takes a moment (start about half a second, a tuning value) during
  which that hand cannot attack or block.
- A stowed thing is still solid: a shield on the back stops a blow from
  behind.

**(call)**
- One thing can be stowed at a time, per body. The server holds it as a new
  place for an item, beside held, worn, rack and floor.
- Putting away and drawing without two-handing: hold `Q` and click a hand's
  button. A full hand stows its item; an empty hand draws the stowed one.
  (Needed to free a hand for the rack, and to draw after the other item was
  lost.)
- Taking a third item while both hands are full and something is stowed
  swaps with a hand as section 5 says; the stowed item is never displaced by
  a take.
- A stowed item brings what a carried one does in a clash. It stays on the
  body when the body dies and comes back to its start on `R`. What happens
  to it when the body is cut apart under it is left as found and recorded.
- The moves are new arm animations: to the hip and back, over the shoulder
  and back, for either hand. The item changes from the hand to its resting
  place at the middle of the move. A move in progress is not interrupted by
  a blow; the server refuses a stow or draw during a swing's recovery.

## 9. The clone

- One rule for both bodies: either hand, two items, the rack per hand,
  sheathing, the clash.
- **(owner)** The clone starts with the sword in its right hand and the round
  wooden shield on its left arm.
- **(call)** Its mind stays 3A's plain one. It swings with one hand: the
  right if that holds a weapon, else the left, else it shoves with a shield
  or punches. It does not raise its shield, sheathe or change what it holds
  by itself (3E). Its carried shield is solid all the same.
- **(call)** Test keys: `B` (3B-2's clone guard) raises its shield when it
  holds one. One new key (the builder picks a free one) steps the clone
  through loadouts: sword and round shield; sword and kite shield; sword and
  dagger; the spear in two hands with the round shield on its back (once
  sheathing is built). `K` and `L` swing its weapon hand as now.
- **(call)** It re-arms from the floor when it holds no weapon (a shield is
  not one), into the empty hand. Today it does so only when it holds nothing
  at all.
- Tests and recorded lines that strike the clone keep a clone without a
  shield, arranged by the test, so that no pinned sword path meets a hanging
  shield.

## 10. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per strike, take, put-down, grip, stow and draw.
  The server is the authority for what each hand holds, what is stowed, the
  clash and all damage.
- Client: plain JS, WebGL2, no libraries, no build step; logic in loadable
  modules with tests, `main.js` wiring only.
- A blow that meets no weapon or shield is resolved exactly as today
  (`a_sword_strike_is_unchanged`, the same-blow test, `sword-paths.json`,
  `sword-contact.json`, `player-strike-lines.json`). Recorded strike, clash
  and guard lines stay valid as inputs. No pin is re-recorded without the
  owner; section 6's re-tuned clash outcomes are the one intended change and
  need the owner's approval of the table.
- A solid is never larger than the thing drawn. The browser's contact test
  and the server's meeting agree on every solid, the plate included.
- Poses stay inside the joints' limits; a raised shield does not pass
  through its bearer.
- Works in all three views.
- New numbers are tuning values or data rows (weapons, attacks, materials),
  not constants in code. Pose tables are code, as the carried and guard
  poses are.
- Pure logic (which hand takes what, the weight sums, the clash, the plate
  meeting, stow rules) is tested with `cargo test` / `node --test`.

## 11. The piece after 3D: "physical blows"

Agreed with the owner as its own piece, right after 3D and before 3E, with
its own brainstorm. Recorded here so nothing said is lost.

- **(owner)** A blow's force on flesh should follow from the weapon, its
  material and weight, the attacker's strength, weight, movement and
  momentum, including falling: a fully charged overhead axe from a leap or
  from higher ground could cleave an opponent in two.
- It replaces the typed-in force under every attack, so every cut changes
  and the sword pins are re-recorded there, with the owner's approval.
- It likely adds an axe, and a leap attack and higher ground if the example
  needs them.
- What 3D leaves ready for it: item materials and weights; where a weapon's
  weight sits along it; the speed of a blade at a point of its path; a clash
  already decided by weight and motion.
- What it still needs: a weight and a strength for bodies (tissues gaining a
  density is the natural way), and the body's own velocity, vertical
  included, in a strike.

## 12. What depends on how 3B ends

- 3B-2's guard (its state, its line, its poses, `F`, `B`, `C`, `X` as the
  unlocked light) is what sections 4 and 7 build on. Section 4 moves `X` and
  `G`; if 3B-2 or 3B-3 moves keys again, the keys here follow.
- 3B-3's parry and opened-up state are used as built. If 3B-3 stores how
  long a body is opened up per weapon and grip, 3D-2 should derive that from
  weight instead, and 3D-3 must give shields theirs.
- 3B-2's guard weight estimate and 3B-1's thrust factor are removed by 3D-2;
  their knob-count pins and example tests are the ones section 6 re-tunes.
  The open owner decisions of 3B-1 on the thrust factor (3 and 4 in the
  master design's section 24) are answered by 3D-2.
- "A strike lowers the striker's guard" (3B-2) becomes "…when the guarding
  item is the one swinging" in 3D-3.
- Test counts, `FORMAT_VERSION`, `SCHEMA_VERSION` and the knob-count pins are
  re-read from the merged 3B before each plan is built.

## 13. Four builds, each played before the next

**(call)**

1. **3D-1, two hands.** Each hand holds its own item; left and right click
   with the modifier; mirrored off-hand swings; `E` plus click at the rack
   and the put-down; the guard with two weapons; the strike says its hand.
   Playable alone: a sword and a dagger, each on its own button.
2. **3D-2, materials and weight.** Item materials, derived weights shown in
   the weapons view, the clash by weight and motion, the thrust factor and
   the guard estimate removed, the examples re-tuned and shown.
3. **3D-3, shields.** The two shields as plates, carried and raised, wood
   and iron, the shove, attacking from behind a raised shield, the clone's
   starting shield and its loadout key.
4. **3D-4, sheathing.** `Q` with both hands full, hold-`Q` and click, hip
   and back, the stowed item solid, the new moves.

## 14. What the builder check found, and the calls made on it

The check read the code at 3467870 against this document
(`.superpowers/sdd/2026-11-15-stage-3d/builder-check.md`, with file:line).

Facts
- The server already places one solid per held item, takes the earliest
  meeting, and drops only the item whose hand let go. The browser places one
  item per body (`Bout.wielded`, `Weapons.held`, about fifteen callers in
  `main.js`).
- The server finds the striking item by weapon name, left hand first, and
  needs every hand holding an item of that name to grasp. With two swords
  that is wrong, so the strike must name its hand. The strike line refuses
  only leftover words, so an optional tail after the targets (beside the
  optional weapon-state tail) keeps every recorded line valid; the browser
  must leave it off whenever one item or none is held, because a pinned test
  rebuilds lines and compares bytes.
- What the struck body's weapon is doing, the clash record and the guard are
  per body and are applied to whichever held item the blade met.
- A take gives up everything in both hands; the swap line is cut at four
  words; the item given up goes to its own rack place from anywhere.
- The `E` hold fires by itself after half a second; a click while `E` is
  held is an ordinary attack today and resets the hold.
- All swing state is per body, and the stored strike row has no hand. One
  swing at a time needs nothing new but a hand on the press.
- The bare fist is allowed only to a body holding nothing, and a punch poses
  both arms.
- No zone gives a cross-section; the grip, guard and butt are not zones.
- The server can work out the attacking blade's speed from the sent path; it
  knows nothing of the struck weapon's travel, and a charged swing is already
  faster in the path.
- At 3467870 the guard is not yet in play (3B-2 Tasks 5 and 6 and all of
  3B-3 are unbuilt), so nothing here could be tried against it.

Calls made on it **(call)**: the lines so marked in sections 4, 5, 6 and 9
that mention the check or today's behaviour (the bare punch per hand; a hand
that cannot act has a dead button; the records naming a hand; the reticle;
`E` + click firing at once; where a given-up item goes; one weapon in two
hands at the rack; the parts list; the charge not counted twice; the struck
weapon's stage on the line; the clone's re-arm; shieldless clones in pinned
tests).

Decided by the owner (2026-11-15, "Your picks for both")
- **(owner)** Carried low at the side when the other hand also holds
  something; a lone weapon keeps today's carry.
- **(owner)** The kite shield has one raised position; the round shield
  follows the look.

## 15. Left to the builder

- How the strike line names the hand, and the take, put-down, stow and draw
  lines.
- How a part's cross-section is given where the zones lack it, and the
  material rows' numbers.
- The clash sum by weight and motion and its knobs, within section 6.
- How the plate is represented and met, on both sides, within "never larger
  than the thing drawn".
- The shield poses (carried, raised, the look's sweep), the shove's swings,
  the stow and draw moves.
- How wood's bite and a point's punch-through follow from the material rows.
- The free key for the clone's loadouts; where the two new rack places go.

## 16. Done means

- A sword in one hand and a dagger in the other, each swung by its own
  button, light and heavy; either taken, swapped or put down at the rack by
  hand; a lost hand drops only its own item.
- Every item shows a weight that makes sense; the section 6 examples come
  out; the thrust factor is gone; the owner has approved the before-and-after
  table.
- Carried, the shield hangs at the side and the sword low, as in the owner's
  pictures; `F` raises the shield and the sword stays. A blow on the plate is
  stopped or weakened and pushes; a blow at the legs under it, or a spear
  placed past its edge, lands. The kite stops what the round shield does
  not; a spear point punches through wood and not through iron; an edge
  sticks in wood for a moment.
- A thrust thrown from behind one's own raised shield lands.
- The clone starts with sword and round shield, and its hanging shield gets
  in the way of blows to that flank.
- `Q` with both hands full puts the shield on the back and takes the sword
  in two hands; `Q` again brings it back; a blow from behind meets the
  shield on the back.
- A blow that meets no weapon or shield gives exactly the wounds it gives
  today, and all existing tests pass or change only as section 6 says.
- The owner plays each build and judges the feel.
