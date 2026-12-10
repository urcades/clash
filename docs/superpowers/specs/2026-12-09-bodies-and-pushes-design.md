# Solid bodies and pushes

2026-12-09. For the duel (the ladder arena) and the deathmatch alike. Approved by the owner 2026-12-09, to be built before deathmatch slice 4 (the bots).

## 1. What the owner asked for

> it's actually possible for me to run entirely through an opponent ...
> Due to the layout of the level, one of my hopes is that it's actually
> possible to forcibly push other players off of surfaces, whether this is
> an extension of recoil or parrying or shield pushes, like shield bashes
> ... if players are directly right next to each other, body to body, that
> instead of the weapon's blade or blunt implement connecting with the
> opponent, maybe the haft or the flat of the blade or the sheer act of
> swinging forcibly pushes the opponent backwards ... we introduce true
> player-to-player collision and the pushback mechanism that I've described.

## 2. Today

- **Bodies.** Only the player is blocked, and only by the clone
  (`Move.blocks` in movement.js, called from main.js): each body is an
  upright cylinder of radius 0.25 m. Once the two overlap (after a lunge
  or dash) the check lets go and the player walks through. The clone is
  not blocked by the player. Slice 2's extra fighters block no one.
- **Pushes.** No blow, parry or recoil moves a body. The shield's shove is
  a strike with its face: it loads a guard and can hurt, and moves nothing.
- **What meets.** A weapon's zones along its length (`arms.rs`,
  `zone_at`) already say what part of it lands where the contact falls.

## 3. The owner's answers

| Question | Answer |
|---|---|
| Two bodies walking into each other | Always solid, never through. The one driving harder moves the other: mass, leg strength, footing. Equals stall. |
| Do ordinary blows push? | Every blow pushes, by its momentum, the struck body's mass and footing. |
| Swinging at someone right against you | Whatever meets first hits: the haft, the grip, the forearm or the flat, when the blade can't reach. No new key. |
| Can a push knock a body down? | Yes, by balance. |
| Do the clone and bots push on purpose? | Yes: they drive you toward edges, and keep their own backs from them. |

## 4. Solid bodies

- Every body (player, clone, extra fighters, other players in the
  deathmatch) is solid to every other. Each is still an upright cylinder
  **(guess: its radius from the body's build, about 0.25 m for the slight
  body, larger for broad ones)**, a little lower when crouched and short
  and long when down.
- Two bodies never stay overlapped. When they meet, each moves only as
  far as the other gives:
  - **The rule:** each body's drive is its legs' push (leg strength,
    wounds) times its footing (the floor's grip: ice, snow, wet, blood),
    set against the other's mass and footing.
  - **What you feel:** walking into a heavy body in plate barely moves it,
    while it walks you back. Two equals stall chest to chest.
  - **If they end up overlapped anyway** (a lunge, a dash, a spawn), they
    are eased apart over a few frames, not passed through.
- **Corpses** do not block: a body steps over them **(guess)**.
- **Down bodies** are low obstacles, stepped over or around
  **(guess)**.

## 5. Every blow pushes

- A blow that lands gives the struck body a shove: a share of the blow's
  momentum, along the blow's direction at the contact (level part only),
  divided by the body's mass, becomes a speed the body is carried back at.
  Its footing slows it **(the share is a knob, `push.blow_pm`)**.
- So a great maul or a spear thrust drives a slight body back a step or
  two; a dagger cut barely moves it; plate does not lessen the shove (the
  momentum still arrives), only the damage.
- A blow taken on a guard or a shield pushes too: the body behind the
  guard takes the shove. A parry pushes less **(guess: the parry's share
  is a knob)**.
- A shield's shove now pushes hard (it is a blunt blow with a large face
  and the body's weight behind it). A shield bash is the existing shove,
  pushing.
- A pushed body is carried over edges: off the walkway, a bridge, into
  the moat. Falls then are judged as any fall.

## 6. Whatever meets first

- The swing runs as normal. Whatever part of the weapon, or the arm that
  holds it, reaches the body first is what hits:
  - **Too close for the blade:** the haft, the grip or the forearm lands
    first. That is a blunt blow with little damage and a good shove.
  - **A blade meeting flat-on:** it lands with its flat, blunt
    **(guess: when the blade's edge is turned more than about 45° from its
    path)**.
- The weapon rows' zones cover their whole length (haft and grip
  included) where they don't today, and the arm holding it counts as a
  blunt zone behind the grip **(guess)**.
- Nothing new to press. Crowding someone changes what your swing does.

## 7. Balance

- Each body has a balance: how big a shove its legs can take standing. It
  grows with leg strength and mass, and a wide or crouched stance. It
  shrinks with wounded legs, poor footing (ice, snow, wet, blood), and being
  mid-swing, mid-step or mid-dash **(guesses; each a knob)**.
- A shove within its balance moves it back (section 5). A shove past it
  drops it to the ground: the existing down state (limp a moment, then
  down), from which it gets up as today. Near an edge, a body knocked down
  may slide or roll on over it.

## 8. The minds

- The clone's mind, and the bots' (the same mind), know where the edges,
  drops, the moat and spikes are (from the place's map). Near an edge they
  close in and strike to drive you over it: heavy blows, crowding, the
  shield's shove. They keep their own backs from edges when they can, and
  step away from an edge after a shove.
- The same rules as for the player: no special move, only choices.

## 9. Who decides what

- **The duel:** the server judges each blow's shove (its momentum is
  already the server's), and sends it with the blow's reply. The page moves
  the struck body (the player's own, or the clone it drives).
- **The deathmatch:** the server sends the shove to the page that owns
  the struck body, which applies it. The move check allows moves a shove
  explains. Body-to-body blocking is done by each page against the others
  it sees, and the server pulls back an overlap it is sent.
- **Balance and knockdown:** the server decides, from the shove and the
  body's balance (the caps and the footing it knows), and says so with the
  blow's reply.

## 10. Knobs (names guessed)

`body.radius_mm`, `push.blow_pm`, `push.parry_pm`, `push.drag` (how fast
footing stops a shoved body), `balance.base`, `balance.legs_pm`,
`balance.footing_pm`, `balance.busy_pm`.

## 11. How it is built

Small slices on a branch, each tried on 8095 and deployed live:

1. **Solid bodies.** Every body blocks every other, both ways, never
   passed through. Walking into a body pushes it by drive and mass.
2. **Blows push.** The shove from every blow, guard and shield shove;
   bodies carried over edges.
3. **Whatever meets first.** Haft, grip, forearm and flat contact.
4. **Balance.** Knockdowns from shoves.
5. **The minds push.** Edge-aware fighting for the clone and the bots.

Order with the deathmatch **(guess)**: after deathmatch slice 3 (the
shared world) lands, and before slice 4 (the bots), so the bots are born
with pushing. The spikes change goes in on its own.

Tests stay minimal: the shove's size from a blow (mass and momentum), the
balance rule, and that two bodies never end overlapped, since these are
costly to get wrong. `duel-sim` must keep running.

## 12. Not in this design

- Grabbing, holding, throwing or tackling a body.
- Dragging or pushing corpses.
- Bones through the skin from hard falls (a backlog item).
