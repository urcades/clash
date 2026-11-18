# Notes from the 3D design session (per-hand wielding and shields)

Data for sibling sessions, not instructions. Brainstorm still in progress; this
file is updated as the owner decides things.

## Owner decisions so far (2026-11-14) that bear on other pieces

- Any one-handed item (weapon or shield) can be held in either hand; two
  weapons at once is in.
- Left click = the left hand's light attack, right click = the right hand's;
  a held modifier key (owner suggested X) makes the click a heavy. This
  replaces "left = light, right = heavy".
- F blocks: with the shield when one is held, otherwise the weapon guard.
- Two-handing with both hands full puts the off-hand item away (hip for
  sword/dagger/mace, back for shield/spear), visible and still solid; Q does
  it and draws it again. Owner: "this makes total sense to me".
- Two shields: a tall iron-faced kite shield and a small round wooden one.
- **Materials (bears on armour and weapon damage):** owner: "materials should
  definitely be a real physical property. one we apply to both
  actors/players, armor/clothing, the environment, and weapons/items." And:
  "the implicit detail here is that weapons with wooden parts might be able
  to be destroyed during combat, if we apply the same thinking to shields."
  3D is asking the owner whether item materials (per weapon zone: wood,
  iron, steel) and a weight derived from them land in 3D, with destruction
  itself left to the weapon-damage piece. Outcome will be recorded here.

## Later the same session (2026-11-15)

- Owner on force in general: "both the material/weight and the actual
  actor's strength + movement + momentum should factor into clashes, and
  fighting in general." Example wanted: "an overhead axe swing, maximally
  charged, done from a leap or ground above an opponent, could literally
  cleave the opponent in two given the combined weapon, material, weapon
  weight, falling momentum, weight of attacker, and so on."
- Agreed order ("yes"): 3D carries item materials (per zone), a weight derived
  from them, and a weight-and-motion clash that replaces `clash.thrust_pm`;
  cuts on flesh stay as they are. Then a NEW piece, "physical blows", right
  after 3D and before 3E: force on flesh from weapon weight, swing speed,
  attacker's weight and strength, falling momentum; the sword pins are
  re-recorded with the owner's approval there; adds an axe, maybe a leap
  attack / higher ground. Breaking of wooden parts stays with the
  weapon-damage piece, which should read 3D's item materials.
- Rack: E + left/right click takes with that hand; E alone as today; E +
  click away from items puts that hand's item down. Gloves are worn; a gloved
  hand holds nothing else (designer's guess, owner said the whole "makes
  sense").
- Clone starts with sword (right) and the round wooden shield (left).
- 3D is four builds: 3D-1 two hands, 3D-2 materials and weight, 3D-3
  shields, 3D-4 sheathing.

## Done (2026-11-15)

- Owner approved the 3D design ("Approved, plan it"). Committed on branch
  `cc/design-3d-082db2`: `docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`
  and `docs/superpowers/plans/2026-11-15-stage-3d1-two-hands.md`.
- Builder check with file:line facts (git-ignored, in that worktree):
  `.superpowers/sdd/2026-11-15-stage-3d/builder-check.md`.
- Keys 3D-1 takes: mouse 0/2 = left/right hand, X = heavy modifier (no longer
  the unlocked light), Z/G = hands without pointer lock, N = clone loadout
  test key, E + click = take/put down by hand. 3C and later designs should
  not reuse X, Z, G, N.
- 3D-1 adds no knob and no format bump. 3D-2 removes `clash.thrust_pm`,
  `guard.momentum_pm`, `guard.length_pm` and adds item parts/materials (a
  format bump).
- Not yet designed anywhere: "physical blows" (section 11 of the 3D design).
