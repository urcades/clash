# Handoff: the voxel duel arena

Written 2026-11-14 for an agent picking this work up from another session.
Read this first, then the files it points to. Everything here was true at
`main` = 1f2ee4c, branch `stage-3b` (the 3B design, uncommitted).

## 1. What this is

A 1v1 voxel "tester arena" duel game. The owner owns **fold3** (a Rust
embedded database) and **paperdoll**; the game exists partly to exercise
fold3. One browser plays one player against one clone.

- Server: Rust crate `duel` in `game/src`, on fold3 (pinned clone at
  `.reference/fold3`, commit 81cc070; **never** modify it or `../fold3`;
  report database findings to the owner). One transaction per strike, swap
  or grip; no floats stored; views cannot read tuning or the clock. The
  server is the authority for all damage, capabilities, holds and deaths.
- Client: plain JS + WebGL2 in `game/client`, no libraries, no build step.
  Files are embedded with `include_str!` in `game/src/page.rs` (`FILES`,
  28 entries) and served as `/game.js`. One WebSocket.
- Tests: `cargo test -p duel` (lib 440 + 13 ignored, server 58),
  `node --test game/client/test/` (732), `node game/client/tools/swing-keys.mjs check`.
- Versions: `FORMAT_VERSION` 36, `SCHEMA_VERSION` 11 (`game/src/schema.rs`).
  A format bump moves the stored arena aside automatically.
- No git remote. Nothing is ever pushed.

## 2. How the game has been designed

The master design is `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`.
Its numbered sections 14-23 are amendments, one per built piece, each ending
with "Known and left" and a judge-by-eye list for the owner. Piece designs:

| Piece | Design | State |
|---|---|---|
| Stage 1 (bodies, movement) | master design | merged |
| 2A sword, swings, charge, carving | master design | merged |
| 2B-1 severing, pieces, blood, clone postures | `2026-11-12-stage-2b1-severing-design.md` | merged |
| 2B-2 mace, morning star, spear, dagger, gloves, rack, blunt damage | `2026-11-13-stage-2b2-weapons-design.md` | merged |
| Overhead camera with hover aiming | `2026-11-13-overhead-camera-design.md` | merged |
| Eyes and blindness | `2026-11-13-eyes-and-blindness-design.md` | merged |
| 3A-1 mortal player, 3A-2 either hand, 3A-2b grips, 3A-3 the clone attacks | `2026-11-13-stage-3a-clone-attacks-design.md` | merged (main 1f2ee4c) |
| **3B weapons clash, block, parry, crouch** | `2026-11-14-stage-3b-clash-block-parry-design.md` | **design drafted, awaiting builder check and owner approval** |
| 3C dash i-frames + stamina; 3D per-hand wielding + shields; 3E the clever clone | section 1 of the 3A design | not started |

Later ideas the owner has mentioned: bleeding consequences and bandages,
armour that dents, weapons taking damage, projectile weapons (bow, thrown
knives). Newer ideas and feedback from play sessions are logged in
`docs/FEEDBACK.md`.

Design principles that have held throughout:
- Physical, not abstract. Damage is voxels and tissues; capabilities
  (grasp, stand, see) follow from what is left. No health bars, no hit
  indicators ("the injuries I sustain are enough").
- One rule for both bodies. The clone uses the player's swing, contact and
  strike code; a server test pins that a blow is resolved the same whoever
  throws it.
- "The sword does not change": pinned by `a_sword_strike_is_unchanged`,
  `sword-paths.json`, `sword-contact.json`, and since 3A-3
  `player-strike-lines.json`. Never re-record a pin without the owner.
- New numbers are tuning values (panel on `` ` ``) or weapon data rows.
- The owner judges by look and feel: show screenshots or a playable build
  early. Attack feel matters more than motion polish.

Keys today: WASD, Shift run, Space, mouse left/right light/heavy (also X/G),
F hold = block (guard), F pressed just before a blow lands = parry, C hold =
crouch, E hold = rack / pick up, Q grip, V view, R reset, P clone
fighting/passive, K/L clone swings on demand (L a half-charged heavy), B
hold = the clone guards (B tapped just after your swing = it parries), H
clone takes your hand, [ ] eyes, J joint demo, `` ` `` tuning.

## 3. The development method

Each piece goes through the superpowers workflow (plugin at
`~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/`):

1. **Brainstorm** with the owner (one question per message, play back in
   chunks, mark guesses as guesses).
2. **Design doc** in `docs/superpowers/specs/`, lines marked **(owner)** or
   **(call)**. A fresh subagent does a **builder check** against the code;
   only questions the owner alone can answer go back to them, once.
3. **Owner approves the design.** Nothing is built before that.
4. **Plan** in `docs/superpowers/plans/` (writing-plans skill): tasks with
   exact interfaces and named tests, Global Constraints, Review Focus.
5. **Subagent-driven build**: a workspace per plan under
   `.superpowers/sdd/<date>-<stage>/` (git-ignored, kept on purpose) holding
   `progress.md` (the ledger: every ruling, parked finding, commit),
   `shared.md` (rules every task obeys), `interface-digest.md`, task
   briefs / reports / reviews, screenshots. One server writer and one client
   writer at a time, never two writers in one file. Each task: implementer
   → task review (spec + quality, reviewer probes or plays from a
   `git archive` export on port 8099) → fix rounds → ledger. The controller
   rules on conflicts and records `Ruling: …` instead of stalling.
6. **Final whole-branch review played in a browser**, one fix dispatch.
7. **Refresh the owner's try-out copy** (section 4) and hand over: what was
   verified, what was only forced, what is a guess, a judge-by-eye list.
8. **Merge to `main` only on the owner's explicit word** (fast-forward).

Lessons recorded along the way:
- `main.js` is loaded by no test. After any change to it, run the client
  suite (it has a parse test) and load the page in a browser.
- Move logic out of `main.js` into loadable modules (`bout.js`, `mind.js`,
  `hands.js`) so it can be tested; record today's output as a fixture
  before a refactor.
- Calibrate from client-shaped strike paths, standing still
  (`speed_mm_s` in a strike is the attacker's body speed).
- When a figure in a brief cannot hold on the real code, the builder stops
  with evidence and the controller rules.
- The in-app browser pane has no pointer lock and throttles timers: drive
  it with synthetic key events and, if needed, an uncommitted tick hook in
  a scratch copy.

Standing constraints from the owner:
- Never touch ports 8090 / 8095 / 8096 or the repo's `data/` carelessly.
  Builders use 8097 (server) and 8098 (client), reviewers 8099, always with
  a scratch data folder; stop servers by pid, never `pkill`.
- Say so before or when restarting 8095.
- Do not load 8095 in a second browser while the owner plays: each page
  runs its own clone mind in the shared arena.
- The owner's name, email and project details are private: never send them
  to external services.
- Commit trailer: `Co-Authored-By: <model name> <noreply@anthropic.com>`.
- The owner often follows over Remote Control: put any question in the
  message text, not only in a button.

## 4. Where things live on this machine

- Repo: `/Users/edouard/Developer/fold-paperdoll-test`
- This session's transcript (the full conversation, JSONL; large, so grep
  or read it in parts):
  `/Users/edouard/.claude/projects/-Users-edouard-Developer-fold-paperdoll-test/d14a0bdd-4f57-47f3-a3d2-3d8640b5eb02.jsonl`
- Session memory (short notes on stage status and owner preferences):
  `/Users/edouard/.claude/projects/-Users-edouard-Developer-fold-paperdoll-test/memory/`
  (`MEMORY.md` is the index).
- The owner's try-out copy on http://127.0.0.1:8095/: a scratch worktree at
  `/private/tmp/claude-501/-Users-edouard--claude-spares-spare-Dgs6vq/d14a0bdd-4f57-47f3-a3d2-3d8640b5eb02/scratchpad/try`
  (currently detached at 1f2ee4c). It is under `/private/tmp`, so a reboot
  can clear it; recreate it with `git worktree add --detach <path> <commit>`
  and link `.reference` into it if missing. To refresh: there,
  `git checkout --detach <commit>`, `cargo build -q --release -p duel`, kill
  only the `target/release/duel` listener on 8095 (the other pid on that
  port is the owner's browser), `PORT=8095 nohup cargo run -q --release -p duel > ../try-server.log &`,
  wait with `until curl -sf …`, check `/game.js` parses with `node --check`.
- Ledgers to read before planning anything:
  `.superpowers/sdd/2026-11-14-stage-3a3-clone-attacks/progress.md` (latest
  build), `…/interface-digest.md` beside it (a file:line map of the swing
  pipeline, the clone, the server's strike and swap paths, tuning, keys),
  and the earlier `…/2026-11-14-stage-3a2b-grips/`,
  `…/2026-11-14-stage-3a2-either-hand/`, `…/2026-11-13-stage-3a1-mortal-player/`.

## 5. Exactly where the work stopped

- `main` = 1f2ee4c holds everything through 3A-3. Branch `stage-3b` is
  checked out with two uncommitted files: this handoff and the 3B design.
- 3B brainstorm is finished. The owner's answers are quoted in section 1 of
  the 3B design; the **(call)** lines there are the designer's and the owner
  has not yet read the document.
- A builder check of the 3B design is DONE and folded into section 11 of the design (the owner answered its one question: remove the dip for thrusts too and re-record the spear fixture; the owner then APPROVED the design: "Approved, plan it"). Original note: its findings go to
  `.superpowers/sdd/2026-11-14-stage-3b/builder-check.md`. If that file is
  missing or incomplete, run the check again (prompt template:
  `…/skills/brainstorming/builder-check-prompt.md`). It was asked to
  establish five facts: whether a low aim dips the body today and which
  pinned fixtures include that; whether the server knows where weapons are
  at strike time; what "halt on contact" a clash can reuse; whether F and C
  are free and whether a crouch posture exists; and what clock a parry
  window can be judged on.
- Next steps: fold the check into the design; bring the owner only the
  questions that are theirs, in one message; get the owner's approval of the
  design; then plan 3B-1 (weapons clash) and build it by the method above.
  3B is three builds (clash; block + crouch; parry), each played before the
  next is planned.
- Open owner decision from 3A-3: how close the clone stands (0.85 of reach,
  1.13 m with the sword, a constant in `game/client/mind.js`). At that
  distance a heavy cuts about half as deep as at 0.6 m; a standing player
  dies in 7-11 sword blows.

## 6. Update, later on 2026-11-14

- The owner approved the 3B design. The plan for the first build is written
  and committed: `docs/superpowers/plans/2026-11-14-stage-3b1-weapons-clash.md`
  (five tasks: place a held weapon on the server; the clash rule in the
  strike; weapons in the browser's contact test and strike line; showing the
  clash; calibrate, play, document). Its "Calls made while planning" 1-10
  are the designer's and the owner has not read them yet.
- Nothing of 3B is built. To continue: get the owner's word on the plan,
  then run it with superpowers:subagent-driven-development. Create the
  workspace with that skill's `scripts/sdd-workspace <plan>`; write a
  `shared.md` like the one in
  `.superpowers/sdd/2026-11-14-stage-3a3-clone-attacks/`; Task 1 (server)
  can run first on its own, Task 2 after it; Tasks 3-4 are the client
  writer's, after Task 2's wire format is in.
- Branch: `stage-3b` (from main 1f2ee4c), docs only so far.
- The owner chose to hand off here ("Hand off instead") without saying yes
  or no to the 3B-1 plan itself. Start by asking the owner whether the plan
  captures what they want (its calls 1-10 and the carried-sword risk in its
  Review Focus), then build. No agents are running and no servers were left
  up by this session except the owner's try-out copy on 8095 (at 1f2ee4c).

## 7. Update: 3B-1 (weapons clash) built, 2026-11-14

- The owner approved the 3B-1 plan ("Yes, build it"). It is built on
  `stage-3b`, fa305d2..5b48d44 (11 commits), reviewed task by task and as a
  whole branch played in a browser. **Not merged**: it waits for the owner
  to play it and say so.
- Counts now: `cargo test -p duel` lib 483 + 15 ignored, server 59; client
  754; `FORMAT_VERSION` 37, `SCHEMA_VERSION` 12; 82 tuning knobs
  (`clash.*`: carried_pm 150, two_hands_pm 1300, tip_pm 500, even_pm 250,
  give_ms 250, give_mm 300, thrust_pm 3500).
- What was built, the calls, known-and-left and the judge-by-eye list are
  section 24 of the master design. The ledger with every ruling is
  `.superpowers/sdd/2026-11-14-stage-3b1-weapons-clash/progress.md`; the
  final review is `final-review.md` beside it.
- The try-out copy on 8095 is at 5b48d44 (the format bump moved the old
  arena aside to `data/arena.v36-*` in that copy).
- **Four open owner decisions** (section 24, "Open owner decisions"):
  1. The clone's carried sword is met by swings from the front at 1.35 to
     1.6 m: near-misses that now ring and pause both swings. Options: accept,
     a different carried pose, carried weapons not solid, `clash.carried_pm` 0.
  2. Swings rarely meet swings in ordinary fighting because the clone closes
     to about 1.17 m (ties to the open 3A-3 decision on how close it stands).
  3. The thrust factor of 3.5 is large, and a struck dagger or spear brings
     it in its windup too.
  4. The spear-stops-mace example holds only against an uncharged mace heavy,
     and only an uncharged dagger light is stopped by the mace. Options:
     accept, give weapons a weight in 3B-2 in place of the thrust factor, or
     drop the factor and the spear example.
- Next: the owner plays 3B-1 and answers those; then plan 3B-2 (block +
  crouch, where F becomes block, X the unlocked light attack, C crouch).

## 8. Update: 3B-3 (parry) built, 2026-11-15

- Built on `stage-3b` (3B-2 before it): 4afe543 (server), d2dfe43 and
  853297d (browser), then Task 4's calibration, play and docs. A fresh
  press of `F` that raises the guard shortly before a blow meets it parries:
  the blow stops, the attacker is knocked back 0.7 m and opened (1.46 s for
  a one-handed sword, by weapon and grip), and any blow on an opened body
  starts with 1.5 times the momentum. `B` tapped makes the clone parry.
- The owner played it at 2e939d7: "Parrying works as expected, it's
  actually quite hard to get the timing right, but doable — it might be
  good to increase the window to ~400ms with smaller shields (bucklers),
  when they exist. I also think we should extend the opening a little more,
  like half a second". The opening was lengthened (a85371a); the window
  stays 240 ms; bucklers with a ~400 ms window are recorded for 3D.
- Counts now: `cargo test -p duel` lib 568 + 18 ignored, server 65; client
  854; `FORMAT_VERSION` 39, `SCHEMA_VERSION` 13; 102 tuning knobs (`parry.*`:
  window_ms 240 ms, rest_ms 300 ms, open_pm 1.365, open_two_hands_pm 0.7,
  open_min_ms 900 ms, open_max_ms 1900 ms, force_pm 1.5, back_mm 700,
  back_ms 400 ms).
- What was built, the calls, play, open decisions and the judge-by-eye list
  are section 26 of the master design. The ledger with every ruling is
  `.superpowers/sdd/2026-11-15-stage-3b3-parry/progress.md`, with each
  task's report and review beside it.

## 9. Update: 3B merged, 3C built, and how the work is run now (2026-11-15)

- **All of 3B is merged.** The owner said "Merge 3B"; `main` was
  fast-forwarded to 1275f5f (3B-1 clash, 3B-2 block and crouch, 3B-3 parry;
  master design sections 24-26).
- **3C (dash and wind) is built end to end on `stage-3c`** (tip aa312ba,
  from main plus the 3C design branch): 3C-1 is design section 27, 3C-2
  (wind in the fight) section 28. **Not merged**: it waits for the owner's
  word. The owner has played the dash ("it feels good") and the first wind
  build ("it feels right so far"), not yet the calibrated numbers or the
  tiring clone. The try-out copy on 8095 is at d1704b8 (same code).
- Counts: `cargo test -p duel` lib 594 + 20 ignored, server 69; client 949;
  `swing-keys.mjs check` passes. `FORMAT_VERSION` 39, `SCHEMA_VERSION` 13,
  127 tuning knobs.
- Keys new in 3C: double tap = the short low dash (no cooldown); `T` = the
  clone dashes back (a testing aid); `wind.show` 1 in the panel draws the
  two wind bars. From 3B: `F` hold = block and a fresh press = parry, `X`
  light, `G` heavy, `C` crouch, `B` hold = the clone guards, tap = it
  parries.
- Wire added in 3C: a strike line may end
  ` b <attacker_wind> <m> {<body> <wind>}` (only when someone is below half
  wind or gasping); the clash guard tail is `g <push_mm> <open_ms> <taken>`;
  each caps line ends with the lung share per mille.
- Calibrated in 3C's last task: `wind.lung_gain` 35 → 25, `wind.rest_ms`
  1000 → 1400 (a change to what the owner had played: recovery starts 0.4 s
  later), `wind.block` 160 → 320. New pinned fixture `wind-lines.json`.
- Open for the owner on 3C (section 28): whether the 1.4 s wait spoils the
  wind they liked; the price of blocking; heavies coming through a held
  guard into the lungs (a few such wounds take the wind store to its 15 %
  floor until `R`); whether a winded clone can be read from the front; the
  spread in how many swings the clone throws before it rests (7-11).

**How the work is run now** (the owner's instructions, 2026-11-15; these
replace steps 5-8 of section 3 where they differ):
- No per-plan approval stop: "want to finish ... end to end". Plans are
  refreshed against the current `main` before a piece is built.
- **The owner reviews by playing.** As soon as a task is playable the
  try-out copy on 8095 is refreshed and the owner is told what changed and
  what to try with the real keys; fixes come from the owner's feedback.
- **One automated pass per task, code only, on Haiku**: it reads the diff
  against the brief and runs focused tests; no browser, no played review by
  agents, no big final review. Builders run on Opus, planners on Fable.
- Every dispatched agent gets a ten-minute check-in; a builder never ends
  its turn with a server or build of its own still running.
- **A piece merges into `main` on the owner's word**, fast-forward, never
  pushed. Order: 3B (done) → 3C → 3D → 3E → the later ideas.
- Owner-approved designs and first-build plans, docs only, each on its own
  branch until its build starts: `cc/design-3c-301350` (in `stage-3c`),
  `cc/design-3d-082db2` (3D per-hand wielding and shields),
  `cc/pensive-mclean-d9b1ef` (3E the clever clone),
  `cc/design-later-ideas-500ea6` (bleeding and bandages, armour and weapon
  damage, projectiles). For 3D: the owner wants a smaller shield (a buckler)
  to parry on a wider window of about 400 ms, so the parry window must
  become a property of what is held.
- Ledgers for these builds: `.superpowers/sdd/2026-11-14-stage-3b2-block-and-crouch/`,
  `…/2026-11-15-stage-3b3-parry/`, `…/2026-11-15-stage-3c-dash-and-stamina/`.

**The owner's move to live playtests (2026-11-16).** The owner's words:
"frankly I think the testing methodology for this game is way too slow,
I'd rather encourage we move to live playtests for raw testing + feedback
loops". The method that follows, as the controller reads it (this replaces
the list above where they differ):
- Small playable slices, refreshed to 8095 at once; the owner's play is the
  test, and fixes come from what the owner says.
- Builders run only focused tests for what they touched; the full suites
  run once, before a merge.
- No per-task code review, no scripted agent play checks, and no
  calibration or before-and-after-table tasks unless the owner asks.
- Still: the suites green before a merge, no pinned fixture re-recorded
  without the owner, and a merge only on the owner's word.

## 10. Update: 3C merged, 3D-1 (two hands) built (2026-11-15)

- **3C is merged.** On the owner's word, `main` was fast-forwarded to
  2b27ccc (3C-1 dash and 3C-2 wind; master design sections 27-28).
- **3D-1 (two hands) is built on `stage-3d`**, from `main` 2b27ccc plus the
  3D design branch. **Not merged**: it waits for the owner's word. What was
  built, the calls, the recorded pins, what play showed and what is left
  are master design section 29; the build's ledger and task reports are in
  `.superpowers/sdd/2026-11-15-stage-3d1-two-hands/`.
- **Keys now** (the README's Controls has the whole list):
  - left mouse or `Z`: the left hand's attack; right mouse or `G`: the
    right hand's. A press is light; `X` held as it goes down makes it
    heavy. Holding the button charges.
  - an empty hand punches (one arm, when the other holds something); a
    weapon in two hands swings from either button; with the gloves each
    button punches with its own glove; a hand that is gone or cannot grasp
    does nothing.
  - `E` held: at the rack or a floor item, takes it into an empty hand (the
    right first; both full, swaps the right); `E` + a click takes into that
    hand at once, or with nothing in reach puts that hand's item down (on
    its rack place by the rack, else at the feet).
  - with two items held both hang at the sides and `F` raises the heavier.
  - `N` (a test key): the clone takes the dagger into its left hand beside
    its sword; `N` again puts it back.
  - unchanged: `F`, `C`, `Q`, `V`, `R`, `P`, `B`, `K`, `L`, `H`, `T`, `J`,
    `[`, `]`, the double-tap dash, `` ` ``.
  - Recipes in sections 24-28 are as written; with the sword in the right
    hand, their `X` is the right click, their `G` is `X` held with it, and
    "take the mace (hold `E`)" is `E` + right click.
- **Wire added in 3D-1** (all optional; every recorded line stays valid):
  - a strike's hand, the line's last two words: `… b 300 1 2 1000 h 0`;
  - a struck body's swinging hand, in the weapons tail: `… w 1 2 H 1 light 299`;
  - a take into a hand: `swap rack 4 0`, `swap 2 floor 1001 1`;
  - a put-down: `put 0 home`, `put 1 feet`, `put 2 0 home`.
- Counts: `cargo test -p duel` lib 650 + 22 ignored, server 72; client
  1026; `swing-keys.mjs check` passes. `FORMAT_VERSION` 39,
  `SCHEMA_VERSION` 13, 127 tuning knobs (unchanged). New pinned fixture
  `pair-lines.json` (with its currency test).
- **Open for the owner** (section 29): the side carry against the pictures;
  whether `X` is reachable while strafing, and with `C` or `F`; whether two
  weapons with one swing at a time are worth holding; the dead button of a
  lost hand; the one-arm punch; where a swapped-out item goes; plain `E`
  now picking up a second item; the clone's dagger at its side, which is
  hard to hit first. Known and left: the left item of a pair gains no new
  stains; the tired pair sags about 2 cm (8 cm alone); the side carry's
  worst tip jump 0.0755 m against 0.08 and its wrist at its limit; two of
  one kind cannot be reached by play. One question from play not
  reproduced: Task 7 saw the player's caps with both grasps off while the
  server still held its dagger; the server's let-go rule was checked for
  every way an arm can fail, with one item and two, and is unchanged from
  before 3D-1 (section 29, Known and left).
- **Still to plan in 3D** (the 3D design, sections 6-8): **3D-2 materials
  and weight** (what a weapon is made of and weighs, feeding its swing and
  its guard); **3D-3 shields**, including the buckler, whose parry window
  of about 400 ms (a sword's is 240) is a property of the held item, read
  where the guarding item is known; **3D-4 sheathing**. Each is planned
  against the then-current `main` before it is built, and played before
  the next.

## 11. Update: 3D-1 merged, 3D-2 (materials and weight) built (2026-11-16)

- **3D-1 is merged.** On the owner's word (2026-11-15), `main` was
  fast-forwarded to 7aeb0c0 (two hands; master design section 29).
- **3D-2 (materials and weight) is built on `stage-3d`**, from 7aeb0c0.
  **Merged to `main` at 9f7ade9 on the owner's word, 2026-11-16** (this
  line first said "Not merged"; corrected in 3D-3's Task 12). What was
  built, the calls and rulings, the examples, what play showed and what
  is left are master design section 30; the ledger and task reports are
  in `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/`.
  - Every weapon is made of parts, each of a material (steel, iron, wood,
    leather, padding), and its weight is worked out from them, never
    stored: sword 1.17 kg, dagger 0.31, spear 1.53, mace 1.49, morning star
    1.62, gloves 0.57 the pair. The rack's hint names it.
  - A clash is decided by the weight behind the meeting point times that
    point's speed (plus the attacker's own speed); a thrust or a punch has
    the whole weapon and the arm behind it; a struck weapon swings only in
    its active stage and when not clearly moving with the blow (the new
    `V` entry carries its travel); a guard holds by its real weight. The
    thrust factor and the guard's estimated weight are gone.
  - The heavier item in grams guards: a spear in one hand now guards
    before a sword.
- **The owner approved the table** (2026-11-16: "Approve the table", no
  row changed). The changed clash and guard outcomes are in the commit
  marked `retune(unapproved)`, d93f889, with its test follow-up 65e6f85
  (also marked); the mark is what they were called when made, and both now
  stand. The owner's document is
  `docs/superpowers/specs/2026-11-16-stage-3d2-before-and-after.md` (27
  rows: 10 same, 8 changed, 6 better match the design, 3 worse). The owner
  had already approved the parry openings following weight ("yes,
  acceptable", 2026-11-16). Not yet answered by the owner: whether a dash
  should count for less in a thrust, whether to end a stab in flight when
  its hand is emptied, and whether the mace heads keep their sensible
  weights. **Merged** to `main` at 9f7ade9 on the owner's word the same
  day (2026-11-16; this line first said "Not merged").
- Wire added in 3D-2 (optional; every recorded line stays valid): the
  weapons tail's `<body> V <hand> <attack> <charge_pm> <bx> <by> <bz> <tx>
  <ty> <tz>` (`… w 1 2 V 1 heavy 0 -2508 -2386 1872 -8087 -6651 659`); the
  `arms` frame's `weight_g`, `parts` and `materials`. `S` and `H` now mean a
  swing that is not travelling.
- Counts: `cargo test -p duel` lib 704 + 28 ignored, server 74; client
  1050; `swing-keys.mjs check` passes. `FORMAT_VERSION` 40,
  `SCHEMA_VERSION` 14, 128 tuning knobs (removed `clash.thrust_pm`,
  `guard.momentum_pm`, `guard.length_pm`; added `clash.arm_g`,
  `clash.drive_pm`, `clash.max_speed_mm_s`, `guard.weight_pm`;
  `clash.carried_pm` now per gram). Calibrated: `guard.weight_pm` 930,
  `guard.glance_pm` 650, `guard.push_mm` 275, `parry.open_pm` 1343. New
  pinned fixtures `weight-lines.json` (currency test) and
  `clash-before-3d2.json` (the before-table from 7aeb0c0).
- **Open for the owner** (section 30; the table itself was approved on
  2026-11-16, above): the
  two equal sword cuts that do not both stop as recorded (M6); the thin
  dagger-guard and glove margins; the mace heads weighed as iron heads, not
  the drawn solid; larger pushes (up to 275 mm); a spent guard giving way
  sooner to heavies; how much a running or dashing blow brings (section
  30, What play showed); each weight on the hint.
- **What remains in 3D**: **3D-3 shields**, with the buckler's parry
  window of about 400 ms as a property of the held item (read inside
  `strike::defence`, where the guarding item is known), and the materials'
  yields (stored, unread so far) against an edge and a point; **3D-4
  sheathing**. Then **3E** (the clever clone) and the later ideas
  (bleeding and bandages, armour and weapon damage, projectiles). Each is
  planned against the then-current `main` and played before the next.

## 12. Update: 3D-3 (shields) built, not merged (2026-11-16)

- **3D-3 (shields) is built on `stage-3d`**, from 9f7ade9 (`main`, 3D-2
  merged). **Not merged**: it waits on the owner's word, and the owner has
  not yet answered the before-and-after document
  (`docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md`). What
  was built, the calls and rulings, the examples, what play showed and
  what is left are master design section 31; the ledger and task reports
  are in `.superpowers/sdd/2026-11-16-stage-3d3-shields/`.
- Commits after 9f7ade9, in git's order: cdec378 (plan); f9eec9d (Task
  1); 8962a8e (2); 0e4b33f (1); 65371f2 (3); e21fd56 (7); bacd088 (4);
  671094f (8); 720ed5d (5); 743362d (8); fa8443f (6); ca0e81d, d78ae13
  (9); 207ad72, 40011a4 (10); 1a97d3b, 244682d (11); then Task 12's be401a8
  (three figures corrected in the owner's document), 2f9d401 (a test
  comment) and the docs commit. There is no `retune(unapproved)` commit:
  no earlier outcome pin changed.
- **Two shields**, rows with a plate: the round shield (wood, 0.6 m, 2.89
  kg, its own parry window of 400 ms) and the kite (wood under iron, 1.1
  × 0.6 m, 5.59 kg). The clone starts with the round shield in its left
  hand; the kite is on the rack's rightmost place.
- **Keys now** (the README's Controls has the whole list):
  - `F` raises every held shield; the other hand still attacks, and the
    shield stays up through that swing. Without a shield, as before (the
    heavier item guards). A heavier shield rises slower (the kite 231 ms)
    and slows a walk (the kite to four fifths).
  - with a shield in a hand, that hand's button shoves with its face; `X`
    held with it swings the rim.
  - `N` steps the clone through four loadouts: sword and kite, sword and
    dagger, sword alone, sword and round shield (it starts with the last).
  - unchanged: everything else in section 10's list.
- **Wire added in 3D-3** (optional; every recorded line stays valid): the
  `clash` frame's last tail ` k <ms>` (how much longer a bitten edge is
  held); the `rack` frame has eight lines; the `arms` frame's weapons
  carry `parry_ms` and, for a shield, `plate` (`outline`,
  `half_thickness_mm`, `hold`, `face`).
- Counts at the docs commit (my runs): `cargo test -p duel` lib 786 + 34
  ignored, server 75; client 1130; `swing-keys.mjs check` passes.
  `FORMAT_VERSION` 41, `SCHEMA_VERSION` 15, 132 tuning knobs (added
  `guard.raise_g`, `guard.walk_g`, `shield.bite_ms`, `shield.pierce_pm`).
  New pinned fixtures `replies-before-3d3.json` (every recorded reply from
  9f7ade9) and `shield-lines.json` (currency test).
- **Task 1 answers section 30's open question on a stab in flight**: a
  swing now ends in the browser as soon as the server has emptied its
  hand, so no line is sent for an emptied hand (Task 1's builder: 9 of 9
  hand losses mid-swing dropped the swing, 0 refused). In Task 12's play
  0 of 258 strike lines were refused, but section 30's dagger race itself
  was not tried again.
- **Open for the owner** (section 31; the controller's rulings S1-S12 and
  the planner's 23 decisions are each open to the owner):
  - the headline of the document: three design examples, B (the kite
    stops what the round shield does not), E (a point punches through
    wood) and F (an edge sticks in wood for 100 ms or more), do not hold
    with only the three new knobs; four options are written there, and
    none is chosen;
  - the table itself, which nobody has approved;
  - the round shield standing in for the buckler with the 400 ms window;
  - two shields sharing one guard and one load, and the browser drawing
    the pair's rise at the heavier shield's speed while the server counts
    the met shield's;
  - the shove and the rim blow doing nothing to flesh; the rim blow not
    reaching the chest;
  - tight clearances (walking 8-11 mm from the thigh).
- **What remains in 3D**: **3D-4 sheathing** (a stowed place for a shield
  or weapon, `Q` with both hands full, the back and the hip). Then **3E**
  (the clever clone) and the later ideas. Each is planned against the
  then-current `main` and played before the next.

## 13. Update: 3D-3b (the buckler) built, not merged (2026-11-16)

- **The owner's words**, 2026-11-16, answering the before-and-after
  document's four options: "Add a buckler". It is the only thing the owner
  has decided about shields. **Not merged; the table is not approved.**
- **The buckler:** a row with a plate, 0.32 m across, a 16-sided 5 mm
  wooden board, 272 g, held at its middle, its own parry window of 400 ms.
  It hangs at the rack's ninth place (the rightmost); the clone still
  starts with sword and round shield, and `N` steps it through five
  loadouts (sword + kite, sword + buckler, sword + dagger, sword alone,
  sword + round shield; the buckler is skipped while the player holds it).
  The round shield's parry window is now the knob's 240 ms (the
  controller's steer; the owner can overrule it).
- **On it, at rolls 850 / 1000 / 1150:** a sword light is stopped and held
  119 / 141 / 162 ms; a sword heavy both-stops at the weak roll (held 499
  ms) and goes through at the others keeping 28.8 / 38.1 %; a mace heavy
  goes through keeping 67.9 / 72.7 / 76.3 %; a charged spear goes through
  keeping 82.7 / 85.3 / 87.2 % and wounds. So examples B, E and F hold on
  the buckler; the round shield and the kite stop all of these, and their
  tests now say so (the one `retune(unapproved)` commit).
- **Rulings:** B1, the buckler has its own shove and rim-blow motions, no
  limit loosened; B2, the board is 5 mm not 6, for margin on F (a slightly
  weaker buckler).
- **Commits after 68766e1:** 3fcc2ac (plan); 0d29a5f (server: the row,
  nine places, format 42); 4924557 (client: rack, poses, `N`); 5d65144
  (scenes recorded, examples pinned); d03e51e (B2: 5 mm); ef172cd (the
  light's bites pinned); then the `retune(unapproved)` commit and the docs
  commit.
- **Versions:** `FORMAT_VERSION` 42 (the owner's stored arena on 8095 was
  moved aside at the refresh after d03e51e), `SCHEMA_VERSION` 15, 132
  knobs; 11 weapon rows, 28 attacks, 10 items, 9 rack places.
- **Ledgers:** `.superpowers/sdd/2026-11-16-stage-3d3-shields/` (S1-S12)
  and `.superpowers/sdd/2026-11-16-stage-3d3b-buckler/` (B1, B2, task
  reports, `calibration.md`).
- **Known and left:** nothing on screen says the buckler's window is wider
  (the browser never reads `parry_ms`); it covers much less (its low guard
  ends at 0.717 m); in scripted play its rim blow never reached the clone;
  the rack's bar is 0.2 m shorter at each end since the ninth place.
  Plan Task 5 (a scripted play check and the master design's section 31b)
  is replaced by the owner's own play.
- **What remains in 3D:** 3D-4 sheathing.

## 14. Update: 3D-4 (sheathing) built in playable slices, not merged (2026-11-16)

- **The owner's words**, all 2026-11-16: "Start sheathing"; "Stow and draw
  moves"; "Stowed shield blocks"; on a shield on the back, "Yes, full
  weight"; "Build the last part". **Not merged, and the owner has not yet
  said these slices feel right.**
- **As built:** `stow [<body>] <0|1>` puts that hand's item away (one per
  body, a weapon in two hands whole), `draw [<body>] <0|1>` draws it into an
  empty hand as a take would hold it; the `holds` frame gains one
  `<body> stowed <item> <weapon>` line. In play: `Q` + a hand's click; `Q`
  alone with both hands full stows the other item and takes the weapon in
  two (`client/sheathe.js`), `Q` again draws it back. Each move takes 500 ms
  (knob `stow.move_ms`, a `moves` row per body); that hand neither strikes
  nor guards, and the body's stow, draw, grip, take and put-down wait for
  it. Hip or back is decided by the row's data (a plate or a row over
  1500 mm goes on the back); the stowed item is a solid placed by one rule
  on both sides (`wield::stow_place` / `Attack.stowPlace`); a stowed plate
  meets a blow at its full weight but never guards or parries. A take never
  moves the stowed item (section 8's call, pinned against the same take
  with nothing stowed).
- **Versions:** `FORMAT_VERSION` 44, `SCHEMA_VERSION` 16, 133 knobs.
- **Commits after e867bf6:** 6d0c248 (stow and draw), ae8ea64 (the moves),
  a26dc7f (the stowed solid), 742a5fe (a back shield at full weight),
  61cb48b (`Q` with both hands full), d4b0cbc (takes beside a stowed item),
  then this docs commit.
- **Suites, run once at d4b0cbc:** lib 825 passed + 31 ignored, server 77,
  client 1160 (five timing benchmarks failed under load and pass alone);
  `swing-keys.mjs check` all pass. Fixtures untouched.
- **Method:** built in playable slices with focused tests only, under the
  owner's live-playtest method; NOTHING was checked in a browser by any
  builder after slice 1. The owner's play is the test.
- **Known and left:** the item comes back into the left hand after `Q`; the
  buckler on the back stops a sword sweep that a raised buckler does not
  stop from the front (cause unchecked); a clash on a stowed item sounds at
  the weapon hand; the clone has no stow key; the resting place does not
  change when the torso is cut away; the two-handed spear's stow moves only
  the clicking arm. Ledger and slice reports:
  `.superpowers/sdd/2026-11-16-stage-3d4-sheathing/`.

## 15. Update: 3D merged; 3E (the respawn, the clever clone, the finishing blow) built and merged (2026-11-17)

- **3D is on `main`:** sheathing was merged on the owner's word ("Merge it")
  at b9e9a09.
- **The owner's words for 3E**, 2026-11-16 and 17: "I meant explicitly a new
  enemy is spawned into the existing game state after the current enemy is
  dispatched, not multi-enemy fighting" (trigger "automatically, after a
  delay"; "randomize the enemy loadout with all available items every time
  one spawns in"; the dead "should all persist"); "Smarter clone"; on a
  desperate clone, "it should always seek to regain a weapon if possible, or
  if it's totally injured/disarmed/dismembered, eventually I want the clone
  to exhibit cowering or pleading or flee-like behavior" and, of the
  flee / cower / plead proposal, "These are all perfect"; "The blade"; "The
  guard"; "Wind and dash"; "Start gear"; "Build the rack"; on the finishing
  blow, "Crouch + attack, and stomp". To close: "merge everything and just
  basically tie 3E up in a nice bow".
- **The respawn** (merged first, at 1505159): the browser sends
  `spawn <x> <z> <yaw> <pose>` `spawn.delay_ms` (3000) after the enemy dies.
  The enemy is always body 2; the corpse becomes a `pieces` row of kind
  `Body` named `corpse`, never evicted; the new enemy's items are fresh
  copies with new ids, its loadout random by data (gloves alone; the spear
  alone; a one-handed weapon in the right with nothing, another weapon or a
  shield in the left). The strike line has an optional last tail ` e <n>`
  (the enemy's count, the number of the clone's corpses): a strike naming an
  older enemy is refused quietly, so a blow sent at the dead never lands on
  its successor. `R` resets everything.
- **The clone's mind** is in the browser, a stack of modules each wrapping
  the one before, each with an off knob that gives the layer below exactly:
  `mind.js` (the old `Mind.decide`, untouched) → `feet.js` (the measure from
  both reaches, circling, stepping in and out, re-arming when disarmed, a
  "how hurt" figure 0-1000; modes fight / evade / rearm / helpless) →
  `cower.js` (flee along the walls, cower when cornered or off its feet,
  plead when helpless and stood over; behaviour only, no yield rule) →
  `senses.js` (a field of 100° each side, a reaction time 450 / 250 / 180 ms
  at skill 0 / 5 / 10, memory, hearing, blindness; the player's velocity
  from its own late sightings, led by skill in distance and bearing) →
  `blade.js` (targets in the owner-approved order: the killing blow, the
  disarm, what the guard leaves open, what is hurt, the chest; `Bout.trial`
  tries a blow's path) → `ward.js` (reads a seen swing; steps out, parries,
  guards or strikes first by boldness; guards only a blow that is coming or
  a player coming in on it) → `pace.js` (a wind floor, breathing, the dash
  out and the lunge in, the crouch-duck, running; the player's breath read
  from the body) → `gear.js` (changes weapon at a rack by trial at most once
  per `clone.regear_ms`, comes in behind a shield, shoves a guard it cannot
  pass, stows the shield to two-hand on a downed or open player, picks each
  hand's blow). The design is on branch `cc/pensive-mclean-d9b1ef`
  (`docs/superpowers/specs/2026-11-15-stage-3e-clever-clone-design.md`);
  where this section and that text differ, this section is what was built.
- **The duel simulator — use it on every change to the clone.** Seven slices
  were built with unit tests per layer and no browser; together they did not
  fight (the owner's recording: 16 s behind a raised shield, circling,
  swinging at the floor). `game/client/tools/duel-sim.mjs` runs the whole
  stack as `main.js` wires it, headless, against scripted players (still,
  turned away, walking away, strafing, circling, guarding, swinging, downed,
  at the racks): `node game/client/tools/duel-sim.mjs 40 8` (seconds,
  seeds). A blow lands when the real swing path touches the player's body
  (cylinders standing; `tools/lying-body.mjs` poses the real crumpled body's
  voxels). Loose pins in `game/client/test/duel-sim.test.mjs`. It models the
  server's judging, it is not the server: the player's blows are not
  resolved and the weapon rows are test values.
- **The clone's rack:** the rack has 18 places; 9-17 are a second rack on
  the +z wall, mirrored, place 9+p holding a copy of place p's item (items
  11-19). Either fighter takes from either. `grip [<body>] <1|2>` takes a
  body like `stow` and `draw`.
- **The finishing blow:** attacking while crouched throws a downward blow, so
  every weapon reaches a body on the floor (before, only the sword and the
  mace did, for either fighter). Variants `crouch-plunge` (dagger, spear),
  `rim-down` (a shield's heavy; the kite by its own keys), `stomp` (gloves
  and bare fists: the body rises onto its standing leg and drives the heel
  down). The plunge and the rim sink the body from 0.3 to 0.45 m over the
  windup (`Crouch.BLOW_DROP`). The server judges the path the page sends;
  the variant name is only checked and echoed. The existing swings' figures
  in `swing-keys.mjs check` are byte-identical.
- **Versions:** `FORMAT_VERSION` 45 (the second rack; an arena stored at 44
  is moved aside to `data/arena.v44-<unix seconds>` and a fresh one
  started), `SCHEMA_VERSION` 16, 154 knobs (the clone's are `clone.*`;
  `spawn.delay_ms`).
- **Commits after b9e9a09:** eca2518, ba4a2f0, 2b54ed5, 7f6e3c9, 520def2,
  1505159 (the respawn and its fixes); 0d8a385 (feet), 75082b0 (re-arm,
  evade), a259621, 1ec3315, 208dc51 (flee, cower, plead), a9357aa (senses),
  4ca33fe (blade), 57e8d56 (guard), 0951adf (wind and dash); 73d1ea5,
  97e8476, c3bf7ab (it fights: no resting guard, leads a mover, tracks a
  strafer); 849df88 (gear), ed0419e (the second rack), 5a3adbf, f02cf7d (a
  lying player, the shove); 32ff6a4, df7af4d, 4ec86b9, bede593 (the
  finishing blow); then this docs commit.
- **Method:** playable slices to the try-out copy on 8095, focused tests
  only, no browser check by any builder; the owner's play and, since
  73d1ea5, the duel simulator are the tests. The try-out worktree is
  `.claude/worktrees/try-8095` (git-ignored; it was under `/private/tmp`
  until a restart wiped it with the stored arena).
- **Known and left:** dagger and gloves are weak against a player who keeps
  moving (30-50 % landing on a strafer, nothing on one who circles); slow
  strafing lands 67 % for the sword; the clone always picks the spear when it
  changes weapon; after a shove its blows still land nothing on a held
  guard; the rack-trip time rule counts one way only (the design's there and
  back never fits); the stomp is sent as the body's punch (`fist` or
  `gloves`) with the heel's path, so a body with no grasping hand cannot
  stomp; the spear's finishing blow is a low thrust along the floor; a clone
  with a one-handed spear still waits over a lying player; hits on a lying
  body nearly all report "torso"; the camera does not follow the extra sink
  or the stomp's rise; the player's knees, shins and back have no guard
  against the clone's low aims; the server's guard has no level (the
  clone's is drawn only); dropped items still vanish past `sever.max_pieces`
  (64), against "it should all persist"; the cause of a new enemy once
  wearing the last one's wounds was never reproduced (three faults fixed).
  Not seen in a browser by anyone but the owner: the second rack, the
  two-handed clone, the finishing blows. Ledger and reports:
  `.superpowers/sdd/2026-11-16-stage-3e-respawn/`.
