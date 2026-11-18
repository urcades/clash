# Sound: design

2026-11-17. Backlog project 1. Status: awaiting the owner's approval.

## Why

The game is silent. Sound improves it with no change to any mechanic, and the
owner wants it early. The owner's standard: a sword biting a thigh should
sound different "depending on basically every factor available": whether the
thigh is intact, damaged, cut to the bone, about to be severed or being
severed; the weapon; the momentum of the hit (a tired, winded, injured or
strong attacker); and anything else that bears on it.

So a sound is a **readout of what physically happened**, not a clip attached to
an event name.

## Goals

- Every audible thing in today's game makes a sound: footfalls, swings, blows,
  clashes, guards and parries, falls, dropped pieces, weapon swaps, breath,
  death.
- A blow's sound follows from the facts of the blow.
- Synthesised in the browser now; replaceable later by richer, stranger, more
  deliberate sound design without touching the game.
- Ready for pain and voice (backlog project 5) to plug in as new events.

## Non-goals

- Music, ambience beyond the room's echo, menus.
- Recorded samples (the later pass).
- Voice from pain (needs the pain signal).
- Any change to mechanics, the server's rules, the save format or the pins.

## Anti-goals

- Sound that lies: a hit that sounds heavy and did nothing, or the reverse.
- A second, separate list of "things that make noise". What you hear, what a
  blinded player sees as outlines, and what the clone hears must stay one set
  of events.
- Fatigue: the same footstep or the same hit, identical, over and over.

## Constraints

- Plain JS in `game/client`, no libraries, no build; new files are added to
  `FILES` in `game/src/page.rs`. Web Audio only.
- Browsers start audio only after a key or click; the first input unlocks it.
- No new server tuning knob (the knob count is pinned in six places). Volume
  and mute are kept in the browser.
- The owner's method: playable slices on 8095, judged by ear in play.

## Approaches considered

1. **A table of sounds:** one recipe per combination, with variation. Quick,
   but steps between a fixed set, so every distinction needs its own recipe.
2. **Sound built straight from the physics:** every factor matters at once, but
   the description and the synthesis are welded together, so the later pass
   means redoing it.
3. **Two layers (chosen by the owner):** a description of each event in plain
   facts, and a separate voice that turns a description into sound. The voice
   is replaceable; the description is the durable part.

## Design

### Layer 1: the description (`sound-events.js`, pure, tested)

Every sound starts as a plain object. Common fields: `kind`, `pos` (world,
metres), `by` (the body that made it, 0 for none), `t`.

It is raised from the one place noises are already raised (`noiseAt` in
`main.js`), so the clone's hearing and the blind outlines see the same events.
The extra facts ride along as an optional detail object; those two readers
ignore it.

| Kind | Facts carried |
|---|---|
| `step` | which foot; walking, running or landing from a jump; the body's weight on it (limping, crouched) |
| `swing` | the weapon; light or heavy; charge; the blade's speed; the attacker's wind |
| `blow` | see below |
| `clash` | both items; each one's material where they met (steel, iron, wood); the outcome (stopped, beaten aside, parried); the momentum |
| `guard` | the guarding item and its material; what it took; whether it held |
| `fall` | the body; whether it fell dead, unconscious or legless |
| `drop` | what fell (a limb, a hand, a weapon, a shield) and its weight; what it landed on |
| `swap` | the item taken or put down; sheathed or drawn |
| `breath` | the body; easy, hard or gasping |
| `death` | the cause (head, heart, brain) |

**A blow** carries what the owner listed:

- **the weapon,** and whether it met with an edge, a point or a blunt face;
- **momentum** at the start, and how much was left: passed through, or stopped
  and where;
- **what it cut, by tissue:** counts of skin, fat, muscle, bone, nerve and organ
  voxels removed, and how many were crushed. These are tallied in the browser
  from the voxel changes that arrive with the strike;
- **the state of the part before the blow:** intact, opened, cut to the bone,
  nearly through. Read from how much of the part's cross-section was already
  gone;
- **whether something came off,** and what;
- **which part,** and whose body: a blow into your own body is marked so the
  voice can render it closer and duller.

### Layer 2: the voice (`sound.js`)

One function: take a description, make sound. Today it is Web Audio synthesis:

- **Building blocks:** filtered noise bursts (cloth, flesh, air), short pitched
  resonances (metal ring, wood knock, bone crack), low thumps (body, floor).
- **A blow is layered from its facts:** a wet tearing layer scaled by soft
  tissue cut; a crack per bone voxel broken, sharper for an edge and duller for
  a crush; the weapon's own ring or thud scaled by momentum; a dull stop when
  the blade lodges; a heavier, longer version when a piece comes off.
- **Position:** each sound is placed in space from the listener (the camera):
  left and right, and quieter with distance. One shared short echo for the
  stone room.
- **Variation:** small random shifts in pitch, length and timing on every
  sound, so repeats never match.
- **Volume and mute:** a small control in the page, remembered in the browser.
  `M` is taken by nothing today and would do for mute; the builder confirms.

Replacing this file is the whole of the later sound-design pass.

### What plugs in later

- **Pain and voice:** a `voice` kind carrying the body's pain level.
- **Armour, new weapons, materials:** more values for the fields above, not new
  machinery.
- **The force model:** momentum simply becomes a truer number.

## Build, in playable slices

1. **Everything makes a sound.** The two files, the unlock, volume and mute,
   position and echo, and a plain sound for each existing event: steps, swings,
   blows, clashes, falls, drops, swaps, breath.
2. **Blows as a readout.** The tissue tally, edge or point or blunt, momentum
   and what was left, the part's state before, severing, own body or the
   other's.
3. **Materials and guards.** Clash, guard and parry by what met what; steps and
   dropped things by weight.
4. **Deaths and falls,** by cause.

The owner plays each slice on 8095 and says what sounds wrong.

## Left to the builder

- The exact synthesis of each sound; it will be tuned by ear across slices.
- How the part's "state before" is measured from its voxels.
- Whether a few facts need a small addition to what the browser already knows
  (for example the material at a clash's meeting point); none should need the
  server's rules, the save format or a knob to change. If one does, stop and
  ask.

## Calls made here, for the owner to check

- No server knob for volume; it lives in the browser.
- One room echo for everything, not per-surface acoustics.
- The first slice gives blows one generic sound, so the whole game is audible
  before any one sound is refined.
- No independent review of this document before building, in keeping with the
  playable-slice method.
