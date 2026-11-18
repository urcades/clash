# Notes from the 3C design session (dash and stamina)

Data for sibling sessions, not instructions. Design drafted 2026-11-15 on
branch `cc/design-3c-301350`:
`docs/superpowers/specs/2026-11-15-stage-3c-dash-and-stamina-design.md`
(builder check running; owner has approved the played-back summary, not yet
the document).

## Owner decisions that bear on other pieces

- **No invulnerability on the dash** ("Physical only"): no blade ever passes
  through a body; the dash avoids only what it gets clear of or under. The
  dash becomes a short low step (about 2.5 m, ducking), no cooldown, ground
  only (the last three are the designer's proposals the owner called
  "perfect").
- **Stamina ("wind") is the whole body's effort**: one store per body, spent
  by dashing, swinging, running, jumping and stopping blows on a guard;
  recovered standing or walking; same rule for the clone.
- **Shown by the body** (breathing, sagging, slowing); a testing bar for both
  bodies behind a tuning-panel switch, off by default.
- **Running out**: everything weakens smoothly, nothing is refused; draining
  the last of it leaves the fighter gasping about a second (slow, no dash).
- **Lungs count**: capacity and recovery follow from intact lung tissue.
  **Blood loss is left to the bleeding piece**, which can lower the same
  capacity (design 3C section 4.6: capacity = 1000 x lung share).
- **Clone in 3C**: tires by the same rule; rests (backs off, breathes) when
  low; does not dash by itself; test key dashes it.

## Hooks for siblings

- 3D: swing costs in 3C are per attack kind (light 50, heavy 110, + charge).
  When 3D-2 brings item weight, the cost can scale by weight. A shield's
  stopped blow costs wind by the same "what the guard took" rule.
- 3D / physical blows: 3C adds one multiplier on a blow's start momentum (the
  attacker's wind strength, 0.6 to 1.0) and on a guard's brought weight and
  hold threshold. Full wind = exactly today's numbers.
- 3C puts wind figures in the strike line as optional words (absent = full).
  3D's changes to the strike line / attack keys should keep that tail.
- Designer's call: wind is kept in the browser, not stored on the server.
- Keys 3C wants: `T` = the clone's test dash.

## Update, later 2026-11-15

- Design and plan committed on `cc/design-3c-301350`:
  `docs/superpowers/plans/2026-11-15-stage-3c-dash-and-stamina.md`.
- Owner: "It collapses": a punctured lung takes wind steeply (capacity =
  1000 - 35 x each thousandth of lung lost, floor 150), not by plain share.
- Figures changed after the builder check: light 70, heavy 140 (+100 charge),
  recovery waits 1 s; dash exit speed 6 m/s (the lunge after a dash is
  weaker than today).
- Wire additions 3C plans: strike tail ` b <attacker_wind> <m> {<body> <wind>}`
  after the `w` tail; clash `g` tail gains a third number (what the guard
  took); each `caps` line gains a fourth integer (lung share per mille).
  25 new knobs (`wind.*` 24, `dash.drop_mm`). No stored state, no
  FORMAT_VERSION bump.
- Builder-check facts others may want (code at 3467870): the two lungs are
  about 250-310 voxels and a charged spear thrust takes about 5 organ voxels;
  Lung must not be added to `is_organ` (it would feed `organ_ok` and kill at
  10 % loss); the clone always aims a diagonal slash at the chest.

- Owner APPROVED the 3C design and plan (2026-11-15). Build waits for 3B to merge.
