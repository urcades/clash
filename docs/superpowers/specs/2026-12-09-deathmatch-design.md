# Deathmatch

Written 2026-12-09 from a design conversation with the owner. **(owner)**
marks the owner's answers; **(guess)** marks the designer's choices, for the
owner to check. The model is Blocks, Clash's predecessor
(`flowerpanel-gallery/demos/blocks`; live at flowergallery.fly.dev/blocks),
adapted to Clash's bodies and mechanics.

## 1. What the owner asked for

"A true multiplayer mode for CLASH, basically deathmatch in Blocks style,
with a dedicated arena/level, with the same mechanics around bots for
whenever only one or two humans join the game. (bots should fill in
available player slots)". (owner, 2026-12-09)

## 2. The owner's answers

| # | Question | Answer |
|---|---|---|
| 1 | Beside the duel or instead | **(owner)** A mode beside it. The duel and the ladder stay as they are; both share bodies, kits and combat. |
| 2 | Bodies in a match | **(owner)** Six, bots filling every place a human does not. A knob. |
| 3 | The arena | **(owner)** After Blocks' brutalist hall, but redesigned from the ground up for Clash (falls, spikes, weather, water, snow, wind): grand but sized for melee, open to the sky, an open-air brutalist walkway arena inside a large spiked moat. The layout of section 5 was agreed as the starting point. |
| 4 | Finding a match | **(owner)** One shared public match: "Deathmatch" on the title always joins the one running match. |
| 5 | After a death | **(owner)** Respawn in your chosen kit. |
| 6 | Growth | **(owner)** Resets each death: growth works as a streak. |
| 7 | A match | **(owner)** 10 minutes or 15 kills, then a 20 s scoreboard, then a fresh arena. |
| 8 | Who decides what | **(owner)** Blocks' model (section 7). |
| 9 | The dead | **(owner)** Every corpse stays all match. |
| 10 | What is shown | **(owner)** A scoreboard on a held key and a line in the log when someone dies. |
| 11 | How it reaches the owner | **(owner)** Each slice deployed live behind the Deathmatch button (from the slice that makes it playable). |

## 3. Joining and leaving

- The CLASH title gets a second button, **Deathmatch**, beside New Game.
  It leads through the same body and class screens, then a name line
  (typed once, kept in the browser; a short random name if left empty)
  **(guess)**, then into the match.
- A human takes a bot's place: the bot leaves at its next death or at once
  if it is out of the fight **(guess)**. With six humans in, a seventh is
  told the match is full and offered to watch **(guess)**.
- Leaving: your body stays for a few seconds, then falls where it stands
  (a corpse like any other; no kill credited), and a bot takes the place
  **(guess)**. Coming back in the same match keeps your kills and deaths
  (the browser's id, as Blocks' cookie).

## 4. The match

- **Length**: `dm.match_s` 600 or `dm.kills` 15, whichever first.
- **Kill credit**: the last body to hurt the dead within `dm.credit_s`
  (5 s) **(guess)**: a shove into the moat, a fall, a bleed-out or a cut
  artery all count. A death with no one to credit counts for nobody and
  costs nothing.
- **Respawn**: after `dm.respawn_s` (4 s) **(guess)**, in your kit, the
  slight body you chose, at a spawn chosen away from recent fighting and
  out of sight of the living (Blocks' rule). No spawn protection beyond
  that **(guess: Clash fights are slow to kill)**.
- **Growth** resets each death; healing works as in the duel within a life.
- **End**: 20 s on the scoreboard (kills, deaths, longest life, the most
  grown) **(guess: the last two)**. Then the arena is made fresh: corpses,
  pieces, blood, marks and lying items cleared; racks refilled; the weather
  and hour drawn again (the run draw of the weather project); everyone
  respawns.
- **Shown**: a scoreboard while a key is held (**guess: O**: names, kills,
  deaths, the clock, nothing about wounds) and a log line for each death
  ("Bot 3 was killed by Ana", "Ana fell into the moat"). No health, no hit
  indicators, as everywhere in Clash.

## 5. The arena

A new plan, `game/models/hall.txt`, designed for Clash. Every number moves
after the owner walks it.

- **The island**: about 48 m of stone, in a **moat** 6 m wide and 4 m deep
  with spikes on its floor. Rain runs off into the moat, which fills
  slowly and hides the spikes under water. No way out: the island is the
  arena.
- **The court**: a sunken floor about 36 m square, stepped down toward its
  middle like the ring's, so heavy rain pools there and snow drifts into
  the corners.
- **The columns**: eight concrete columns, about 3 m square and 12 m
  tall, in a ring round the court's middle; they carry the walkways and
  give cover.
- **The low walkway**: 4 m up, 3 m wide, round the court's edge. Its
  parapet has gaps on the court side (a 4 m drop that hurts); it is open to
  the moat in places (a shove there ends on the spikes).
- **The high bridges**: two, 8 m up, 2 m wide, no parapet, across the
  court between the columns; the wind is strongest there.
- **Stairs**: a broad stair from the court to the low walkway on one side;
  narrow stairs inside two columns up to the bridges.
- **Racks**: four in alcoves under the low walkway, one a side; a prized
  rack of great weapons where the bridges meet.
- **Light**: torches on the columns, braziers in the court; between them
  the night is dark.
- **Spawns**: about twelve, over all three levels.
- Concrete reads as the ring's stone (a new pale `concrete` matter row
  **(guess)**).

## 6. Bots

- Bots fill the match to six. They are today's clone: the same mind,
  movement, swing, contact and weather mind (the 1:1 rule), run on the
  server side (section 7), each with a kit drawn at random from the five
  and the slight body **(guess)**, named "Bot 1".."Bot 5".
- **More than one foe**: the mind gains a choice of target: the nearest
  it can see, held for a while; one that just hurt it is preferred; it
  does not pile onto a body two others are already fighting (Blocks'
  `CROWD` idea) **(guess)**. Bots fight each other as readily as humans.
- The ladder's temperament, the weather mind and the hazards' mind keep
  working; the duel simulator gains a free-for-all row to tune it.

## 7. Who decides what (Blocks' model)

- **Each browser moves only its own body.** The server checks every
  reported move is possible (speed, walls, falls), as Blocks'
  `Relay::plausible`; one that is not is pulled back.
- **The server sends every body's position and pose to every page**
  about 30 times a second (Blocks: a compact binary pose, sent more often
  for bodies near you). Others are drawn a little behind real time so
  they move smoothly.
- **Blows**: your page finds the contact against what it sees, as today;
  the server checks it against where the target was a moment ago, allowing
  for your lag (capped), then judges the damage. Damage, deaths, holds and
  kill credit stay the server's.
- **Falls and the moat** are judged by the server from the positions it
  is sent, not reported by a page.
- **Bots** run in a helper process beside the server (node, loading the
  same client files the duel simulator loads), speaking the same lines a
  page speaks. They live in no player's browser, so the match goes on
  whoever leaves.
- **What has to change underneath**: the server and the page today know
  exactly two bodies (body 1 and 2, about 170 named variables in
  `main.js`, the protocol's checks, the racks, respawn and the ladder);
  each browser has its own arena; nothing sends positions back. Bodies
  become a list on both sides; the duel keeps working as the list's
  two-body case.
- The deathmatch store is one shared arena on the server; the duel's
  per-browser arenas are untouched.

## 8. The dead

Every corpse stays all match **(owner)**. A body at rest must cost almost
nothing: a settled corpse is drawn as one still mesh and leaves the
physics; its blood joins the grid as now. Target: 60 fps on the owner's
machine with six fighting and 50 corpses lying, in weather. If that
cannot be met, the builder says so before cutting anything.

## 9. How it is built and judged

Slices on a branch; from slice 3, each merged and deployed live behind the
Deathmatch button on the owner's word **(owner)**.

1. **The arena**, walkable in today's duel (a place you can choose, or a
   test aid), to judge its size and drops.
2. **Many bodies** inside the server and the page, still one browser: the
   duel unchanged; a test aid adds bodies.
3. **A shared world**: the deathmatch store, the Deathmatch button, two
   browsers see each other move and fight; positions sent to all;
   blows checked with lag.
4. **Bots on the server**, filling to six; the mind's target choice.
5. **The match**: kills and credit, respawn in kit, the scoreboard and
   kill line, the end and the fresh arena.
6. **Many corpses made cheap**, and the frame-rate target.

Tests stay minimal, as for weather; a few server rules (kill credit, the
move check, the lag check) earn tests because they are costly to get
wrong.

## 10. Not in this design

Teams; several maps or a vote; private matches by link; growth carried
across matches or a career; chat; ranked play; spectating beyond a full
match's offer to watch; mobs or creatures in the match; firearms in the
arena's racks **(guess: they stay out, as in the ring)**.
