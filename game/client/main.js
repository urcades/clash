// The game: messages from the server, tuning values, the camera, the
// player's weapon and swings, and the frame loop. Starts on load and assigns
// nothing.
//
// The weapon in a hand is the server's word (`holds`, Weapons.held): the
// player's and the clone's are drawn from their item's voxels as the server
// holds them (items as matter, slice 1: frame 5, asked for with `items`;
// showItem), as is every item on the rack, stowed or lying on the floor
// (the `floor` frame names each loose body's item); the weapon's own model
// (Weapons.model) stands in until they come. The player swings what it holds, with that weapon's attack
// rows (the sword's swings for the one-handed weapons; the spear, held in
// both hands, thrusts only: Attack.variant by the weapon's style). A
// one-handed weapon is in the hand the server put it in (`held.hand`: the
// right while it can grasp, else the left): drawn there, carried by that
// arm, swung with it (a left-handed swing is its right-handed twin
// mirrored; the strike names the variant the player asked for), and it
// falls from that hand when let go. A two-handed weapon's
// shaft is held in the left hand too (Attack.twoHands) while that hand can
// grasp; it is only how it looks: the strike is the same. Each weapon has
// its carried pose (the dagger's in view, the spear's across the body).
//
// Grips: a weapon is held in one hand or two, as the server's `holds` say
// (the grip is the number of hands whose line names the held item). Q asks
// for the held weapon's other grip (`grip 1` / `grip 2`: Weapons.nextGrip,
// Hands.gripPress) when it has two, no swing runs and the body is not
// locked; during a swing or its recovery the HUD says `finish the swing
// first`, and with one grasping hand two hands `needs both hands`. The
// change is shown only when the `holds` frame confirms it, with a brief
// notice naming the new grip (`two hands` / `one hand`: Hands.gripChange,
// for any change of the same item's grip, a lost hand's too). Swings, the
// reticle, the overhead aim, stage times and recovery use the grip's rows
// (Weapons.swingFor: its attack row, and its shape row when it has one: the
// one-handed spear's `spear-1h`), and the strike names the grip's attack
// (`held.attack`, e.g. `heavy-2h`) with the variant the player asked for. A
// sword, mace or morning star in two hands is carried in the two-handed
// guard and swung with the two-handed swings (a grounded heavy is the
// cleave), the left hand on the handle under the right (Attack.offHand);
// the spear in one hand is carried couched and thrusts with the one arm,
// drawn with the `spear-1h` row's model. A hand lost while two-handed lets
// go, and the weapon stays in the other (the server's word). A change of
// grip or of the holding hand while no swing runs eases the carried pose
// over Hands.CARRY_BLEND_MS (both bodies). The clone carries what its
// `holds` say in the same grips (it never changes grip itself).
// Holding nothing, it draws nothing and stands with its arms as motion
// has them (no guard), and a click punches bare-fisted (the `fist` row,
// Weapons.swingFor) with a hand that grasps (both clicks with the one
// left: Attack.fistHand), the arm rising from where it hangs over the
// windup and back over the recovery (Hands.bareWeight).
//
// Two hands (stage 3D-1): each hand holds its own item. The left button
// (or Z) is the left hand's attack and the right button (or G) the
// right's, light, or heavy with X held as it goes down (Input); a press is
// { hand, kind } and swings what that hand holds (swingOf: a weapon in two
// hands from either button; an empty hand the bare fist, one arm while the
// other holds something; each glove its own fist; a hand that is gone or
// cannot grasp nothing), held while that hand's button is down. Two
// different items (Weapons.pair) are each drawn (the left's as PLAYER_OFF
// or CLONE_OFF) and carried low at their own side (carryPair, Clone.finish),
// one swinging or guarding at a time; F raises the heavier in grams
// (Guard.hand, as the server's guard derives it). E + a button takes into
// that hand at once, or with nothing in reach puts that hand's item down
// (on the rack near it, else at the feet: swapFrame); E alone still takes after its half second
// (the server's empty hand, the right first). The reticle shows the last
// pressed hand's swing (the right until one is). A hand lost while holding
// two drops only its item, each dropped item falling from its own hand
// (dropFrom). N (a testing aid) steps the clone through its four loadouts
// (Clone.loadoutStep: the round shield, the kite, the dagger, the sword
// alone; cloneLoadout).
//
// A cut: when the swinging blade first touches a body it can cut (the clone
// or a piece), one `strike` line goes to the server: the blade's remaining
// path and every such body whose bounding sphere that path comes within
// reach of, nearest first, at most 8 (the clone by its pose, a piece by its
// transform now, moving or not). The changes frames of the clone, of the
// pieces struck and of pieces the strike frees are held while the swing runs
// and revealed as the blade reaches each voxel (Cut.pending), the rest when
// the active stage ends or shortly after the strike's reply, whichever is
// later (400 ms after the strike while no reply has come: Cut.finishAt); the
// pieces the strike freed (named by their changes or by the reply) start
// moving then, so a limb leaves as the blade passes (or as soon as both its
// record and its voxels have come, if they come later). The `struck` reply
// stops the blade where the server says (with a brief hit-pause; never
// behind where it already is) and makes the clone flinch if it was struck. Each swing has a
// number; the server answers each strike in order (`struck`, or `error`
// with a message starting `strike: `; other errors answer nothing), so
// a reply goes to the swing that sent the oldest strike unanswered, and is
// dropped if that swing's cut is over. A closed socket, or a new snapshot of
// the clone, forgets the clone's capabilities until its next `caps`.
//
// A swing starts when its button is pressed and is held while the button
// stays down (Attack.follow): past its windup it holds the drawn-back pose
// and charges, aiming with the camera; let go, it strikes, its charge going
// with the strike. A reset, losing focus or the pointer lock, or opening
// the panel while it is held ends it unstruck. A press during another
// swing's active stage or recovery that is still held when that swing ends
// starts its own held swing then; any other press while a swing runs is
// dropped.
//
// The reticle: the path the light attack the player would make now would
// take (that variant, aimed with the camera pitch), or what is left of the
// swing that runs (a held one: where it would go let go now), and what its
// blade would meet (Cut.preview against the clone and the pieces near it,
// where they are now); a held swing's charge shows on it (Hud). All of it
// follows the held weapon: its length, its stage times and, for a weapon
// whose head (last zone) is blunt, the blow as it lands: the voxels the
// weapon would meet where it first lands (Cut.landing, each zone with its
// own reach, as the contact test has it), and a disc the head's size on
// the head where the path ends. In the world: the voxels in the blade's way
// glow (the first few hundred in all, surface voxels only), and the tip
// path's shadow lies on the floor. Over it (Hud): the tip path, solid with a
// ring at the first contact when the swing would connect, dimmed and dashed
// when it would meet nothing; and the clone's conditions. The
// clone's `caps` set its pose's limp, standing and down fields; while a cut
// runs they wait with its held changes, so the body gives way when the cut
// is revealed. The player's own `caps` say whether its hands can grasp,
// and fill its pose the same way at once (`showCaps`, one routine for both
// bodies).
//
// The player's body acts on its damage as the clone's does (one record per
// body, `mortals`): its posture comes from its own caps and what is left of
// its legs (`postureFor`), posed by Motion with the swing on top and the
// root kept off the floor (a swing is allowed in any posture but crumpled);
// its root (`playerRoot`, Motion.root) is what its bones, wounds, weapon,
// strike paths, the test strike's target, footfalls and smears go by. Off
// its feet it moves at its posture's pace (Mortal.moveInput: no run, dash or
// jump; crumpled, not at all), and in first person the eye is its head's,
// the view rolled with the body. Its fully broken segments hang (its own
// Rig.breakage, hinges and break skin), and a piece cut from a hanging limb
// leaves from where it hung. A weapon its hand lets go (not one a swap put
// down: Mortal.fromHand) falls from that hand. R stands it up whole. While
// it stands unhurt all of this is exactly what it was before.
//
// Dead or unconscious (Mortal.state of its own caps), the player is locked
// (Mortal.locks): it moves as crumpled (Mortal.moveInput posture 4) and does
// not turn, no swing starts, a swing whose strike was not sent is dropped
// unstruck (one whose strike went finishes: Mortal.dropsSwing), and the
// swap, the eye keys and the test keys do nothing; R, V and the panel work.
// The HUD shows Mortal.screen over the view: dead, the world dimmed and
// unmurked (no blindness given to the renderer or the HUD) with `YOU DIED`,
// the cause from the latest `death` frame (`deaths`; none until its row
// comes) and `press Esc`; unconscious, the murk as Sight gives it with
// `UNCONSCIOUS — press Esc`. A reload shows the same from the frames alone.
// When the clone's shown caps go from alive to dead (Mortal.died: not on a
// connect to a dead clone), `CLONE DEAD` takes the view name's place for its
// time (Hud.slot: the later of the two). R clears all of it here at once.
//
// Pieces (Pieces) fall, bounce and come to rest here; each rest is told to
// the server (`rest`). Walking into a resting piece nudges it; every body is
// solid to every other (Move.part: solidBodies).
//
// The clone has a place (Clone): it turns to face the player and edges away
// when they come close, its root feeding motion as the player's does; its
// posture comes from its capabilities and what is left of its legs; its
// place and posture go to the server (`stance`) when it settles or its
// posture changes, and the server's `stance` frame on connect puts it back.
// Its posture is posed by Motion (kneeling, sitting, dragging, crumpled,
// blended over a stumble from the pose last drawn); the root that posture
// gives (Motion.root: moved, lowered and tilted) is the one it is drawn,
// struck, cut and bled from (as the player's is, above), and its settled
// tilt goes into the stance. A reload or R puts it in its posture at once.
// Everything aimed at the clone (strikes, contact, the reticle, blocking,
// wounds, its sword, its look) takes it where it is now.
//
// The clone carries its weapon in the hand that holds it (Clone.arm,
// Attack's carried pose) while the server's `holds` says so. When a strike makes the
// server drop it, the item (a `pieces` line of kind 2, no voxels, naming its
// weapon) is drawn as that weapon where the clone's was until the cut
// releases it, then falls like a piece and reports its rest. Items are never cut, struck, aimed at
// or landed on by drops.
//
// Wounds (the server's `wounds`) bleed drops (Blood) from where they are on
// the bodies drawn this frame: the clone and the player by their bones, a
// piece by its drawn bones (so a tumbling piece sprays as it spins, and its
// drops take the piece's velocity there). Drops land on the floor, a wall or
// a placed body (its rigid voxels, as the cut finds them); the landings wait
// in Blood for the painter.
//
// Paint (Paint): each landing paints its spot (a body voxel, a floor or
// wall cell); paint runs down the bodies as they are placed this frame,
// pools on the floor, and new spots are sent to the server in small
// batches (`paint`); the server's `paint` frame on connect brings back what
// was stored. A painted voxel's instance colour is tinted in place
// (Render.tintBody), never by rebuilding the body; the floor and walls take
// it as textures (Render.paintArena). The weapon's stretch that was inside
// a body during a cut is painted on the player's weapon (browser only;
// forgotten when another weapon is in the hand). A voxel that
// moves to a new piece keeps its paint; one removed loses it.
//
// Moving through paint smears it (`smearFrame`, Paint.smear): a foot newly
// planted (its walker's count of landings, `lands`, moved on) on the floor drags what is
// under its sole along its body's ground velocity (its facing when nearly
// still), and a sole that stood in blood leaves fading prints
// (Paint.plant); a boost along the floor smears under both feet as it
// goes; a lying clone, and a piece or dropped weapon touching the floor
// while it moves, smear where they touch; a body near a wall, or a piece
// touching one, smears the wall beside it as it moves along. A smear's
// cells go the way a landing's do (drawn, queued, sent as `paint`).
//
// Noise (`noiseAt`, Noise): while an eye of the player's does not see, what
// is heard shows the murk's shapes as fading outlines. Noises are made by
// either body's footfalls (a landing counted), a swing beginning (at the
// player's swinging hand), a blow landing (its `struck` reply; where the
// weapon's head was at the strike's first contact sample, louder charged
// and blunt), a piece or dropped weapon first touching the floor
// (Pieces.step), the clone going down, and a rack swap asked for. With both
// eyes seeing nothing is recorded and none is drawn.
//
// The test keys (Input.takeTest: K light, L heavy, H the hand; a testing
// aid). K and L: the clone performs a light or heavy swing at the player
// through its own fighter (`fc`), the same code as the player's swing: an
// order ({ kind, holdUntil, height }: Bout.input) fed to Attack.step, the
// swing drawn on its arm (Clone.finish), its contact test (cutFrame) and its
// strike line (Bout.strikeLine: attacker 2, the player and pieces as
// targets), its reply, hit pause and reveal as the player's are. It holds
// nothing: it punches (the bare fist). A light is a click; a heavy is held
// through its windup and half the charge time. It aims at the middle of
// the player's chest while the player stands, else at the highest point
// of its body (Bout.aimHeight). Passive, with the player within
// FACE_RANGE it is first turned to face them; fighting, its mind turns it.
// Passive with `clone.evade` on, the clone keeps 1.8 m away and the blow
// falls short: set it to 0 to be struck. While the clone's swing runs, J
// (its joint demo) does nothing.
//
// The clone fights (P switches it to passive and back; the arena starts
// fighting, R keeps the mode; `clone fighting` / `clone passive` said a
// moment where the view's name is). Each frame its mind (Mind.decide, once,
// on Bout.view's view of both bodies) says where it walks (a stand-off
// from the player by the reach of what it holds, Bout.reach) and faces,
// which Clone.step follows at clone.walk_mm_s; when to attack, which
// becomes an order for its fighter as K and L give (a charge held past the
// windup for its share of strike.charge_ms); and, unarmed, a weapon on the
// floor within reach to take up (`swap 2 floor <id>`, one at a time:
// Bout.takeLine). When its swing is over the mind waits its pause
// (Mind.swung). Fighting, `clone.evade` is not read, J does nothing, and
// its head looks at the player's head. Passive, it is the clone of before.
// Its wind (stage 3C) is kept by the player's rules (one Wind record each):
// its swings, its test dashes and the blows its guard stops cost it, K, L
// and T in either mode (R5); fighting, its mind rests it when low
// (`wind.clone_rest`, back at `wind.clone_ready`: Mind.decide's
// `resting`). A charge it holds is timed from its stretched windup
// (Mind.chargeHold of Wind.windup, R6).
// T (Input.takeCloneDash; a testing aid): the clone dashes straight back
// from the player (Clone.step's `order`, R4), by Move's figures, asked
// through the player's own refusals (Crouch.moveInput, Guard.moveInput,
// Mortal.moveInput, Wind.moveInput: no dash crouched, guarding, opened, off
// its feet or gasping; tired, slower), paid as the player's (Wind.paid),
// ducking (Crouch.dashFrame into its pose's crouch), leaning (its pose's
// boost) and smearing as the player's dash does. Not while the player is
// locked.
// H: a heavy blow of the clone's weapon, level, through the player's right
// wrist as it is posed now (the left once the right hand is taken: its
// part limp, as a lost part is; Hands.target, Hands.blow), so a hand can
// be taken off in one press: sent at the key press through the real strike
// line (attacker 2, the single target the player as posed now), no swing
// drawn, what it does to the player applied as it arrives (its wounds
// wait for any running cut). It waits in the same reply queue as the
// fighters' strikes, tagged Bout.testTag() ({ owner: 0, id: Mortal.TEST }):
// its `struck` or `strike:` error (only logged) leaves both fighters'
// swings and cuts alone, and the pieces its `struck` names are released at
// once. Nothing is sent when the clone holds nothing.
//
// The crouch (Crouch): while C is held (Input.crouchHeld) and the player
// stands on the ground, not locked, it goes down by `crouch.drop_mm` over
// `crouch.ms` (and back up as long when let go): Motion lowers the body's
// root with the feet kept (`playerPose.crouch`), the first-person eye goes
// down as far, it walks at most `crouch.speed_mm_s` with no run, dash or
// jump (Crouch.moveInput), and its swings come from the lower shoulder
// (overhead aims ask for the height plus the drop: aimState's `drop`).
// The clone crouches only to strike a downed player (Crouch.cloneWants:
// its mind's `crouch`, or an order or swing while the player is down),
// aiming its order's height plus the drop it crouches to, and walks no
// faster than the crouch's pace while down. R and a lock stand both up at
// once. Nothing about the crouch is sent.
//
// The dash's duck (stage 3C): while the player's dash runs, the body is
// lowered through the same layer by Crouch.dashDrop (`dash.drop_mm`, eased
// in and out over the dash; less sideways, Crouch.dashDepth), the larger of
// it and the crouch's (Crouch.lower: `playerLow`). The drawn pose, the eye,
// the aim, the guard's aim and the pose a strike carries all go by it, so
// a blade over where the head was meets nothing.
//
// The guard (Guard): while F is held (Input.blockHeld) and the player is
// not swinging or recovering, not asking for an attack, not locked,
// crumpled or knocked open, what it holds rises into its guard over
// `guard.raise_ms` (Attack.guard, after the carried pose; bare-handed or
// gloved, both forearms) where the look puts it (Guard.aim: the pitch, in
// overhead the hovered part, and the look's turn from the body), and the
// server is told (`guard 1 1`, `guard 1 0` when it goes down: Guard.step,
// once a change, again until sent); a fresh press of F (Guard.key, told
// every frame) makes the first raise for it, within 250 ms, `guard 1 2`,
// which the server may judge a parry. A pressed attack lowers it and swings;
// with F still down it comes back after the swing. Guarding, the body
// walks (no run or dash: Guard.moveInput). A held weapon that changes
// under a raised guard (a swap, a grip, a hand lost, one taken up) is told
// down and up again (Guard.holding). A `clash` frame with a guard tail
// pushes the blocker back, away from the attacker, over `clash.give_ms`
// (Guard.pushStep, kept inside the arena) and, knocked open, throws its
// weapon arm along the blow (Guard.openGive through Attack.give) and, from
// the meeting for the frame's `open_ms`, it cannot attack (presses and
// orders dropped) or guard, and moves at the crouch's pace. A parry tail
// (`p <back_mm> <open_ms>`) leaves the parrier as it was (its guard up,
// no push) and opens the attacker in the same way: knocked back `back_mm`
// from the parrier over `parry.back_ms` (Guard.parried, kept inside the
// arena), opened for `open_ms` from the meeting, its weapon arm thrown
// wide to its weapon hand's side (Guard.wide). B is the clone's test guard
// (Guard.testKey: held, and at least 400 ms from a press; a fresh press is
// `guard 2 2`, as F's): it guards the same way toward its own look (at the
// player's head), its mind's attacks not given meanwhile. A refused guard
// line goes to the console and puts that record down a moment (Guard.refused); R,
// a closed socket (the server lowers every guard on a connection) and a
// reload start both afresh.
//
// Yaw is Move's throughout (forward is [−sin yaw, 0, −cos yaw]); Input's yaw
// goes unchanged to Move and the camera. The player's body follows it: at
// once in first person, with a lag in third (the head and torso lead).
// (deathmatch, slice 3) the game, started at once for the duel (`DM`
// null), or once a page of the match (`/?dm`, Dm.boot) has joined: `DM` its
// seat ({ id, who, pos, yaw, name }), its body the player's.
const duelMain = (DM) => {
  const frameBudget = { level: 0, slow: 0, fast: 0 }; // (perf/arena-latency) Dm.frameBudget
  const { Move, Mat, Rig, Motion, Attack, Voxels, Net, Input, Render, Cut, Hud, Pieces, Blood, Paint, Clone, Weapons, Rack, Camera, Hands, Crouch, Guard } = window;
  // SWORD and CLONE_SWORD: the weapons in the player's and the clone's
  // hands, client-made voxel bodies
  // PLAYER_GLOVES and CLONE_GLOVES: the boxing gloves drawn on a wearer's
  // hands (Weapons.gloves), client-made voxel bodies too
  // PLAYER_OFF and CLONE_OFF (3D-1): the left hand's item while the other
  // hand holds another (Weapons.pair); SWORD and CLONE_SWORD then the right's
  // (deathmatch, slice 3: in the match the player is the body it was
  // given, and there is no clone: CLONE names no body, its record idle)
  // (deathmatch, slice 4: the bots' host, `DM.host`, has no body of its
  // own: its player is a ghost (GHOST, a body the server never has), and
  // each bot it plays an npc; while a bot is driven, PLAYER and the
  // player's records name its foe, asFoe)
  const HOST = !!(DM && DM.host), GHOST = 7;
  // (the gun range, slice 1: `/?range=1`, the ring's loop in a long lane
  // for gunfights, in the server's range arenas)
  const RANGE = !DM && typeof location !== "undefined" && new URLSearchParams(location.search).has("range");
  // (beasts, slice 1: `/?meadow=1`, the open field to walk among the
  // creatures, in the server's meadow arenas; no bouts: body 2 is a dog
  // held in its stance, never thinking)
  const MEADOW = !DM && !RANGE && typeof location !== "undefined" && new URLSearchParams(location.search).has("meadow");
  // (the tower greybox: `/?tower=1`, the town and the tower's empty floors
  // up to the cloud deck's top, to walk and feel its size; no fighting, the
  // page's fly key (Tower.flyKey) and its far view (Vista) on)
  const TOWER = !DM && !RANGE && !MEADOW && typeof location !== "undefined" && new URLSearchParams(location.search).has("tower");
  // (performance pass, slice 1) The bots' host with no screen (bots.mjs
  // sets `window.duelHeadless`; a browser's page never has it, and it is
  // read only on the host): nothing drawn, no mesh built for looks, no
  // shell, no blown bits, no flames' shapes, no view or HUD. Everything a
  // blow is found by and every line the host sends is worked out as before.
  const HEADLESS = HOST && !!window.duelHeadless;
  let PLAYER = HOST ? GHOST : DM ? DM.id : 1;
  const CLONE = DM ? 0 : 2, SWORD = 100, CLONE_SWORD = 101, PLAYER_GLOVES = 102, CLONE_GLOVES = 103, PLAYER_OFF = 104, CLONE_OFF = 105;
  // PLAYER_STOWED and CLONE_STOWED (3D-4): each body's stowed item, at its
  // hip or on its back (Attack.stowMatrix)
  const PLAYER_STOWED = 106, CLONE_STOWED = 107;
  // (deathmatch, slice 2) Every fighter but the player is an npc: the
  // duel's clone (body 2) and the extra fighters (3 up to MAX_FIGHTERS, the
  // ` menu's "add a fighter"), each a record of all a clone's own state
  // (makeNpc) driven through the one wiring (fighterFrame); `npcs` holds
  // them by id, the clone first. `cb` is the npc being driven now: each in
  // turn within a frame, and the clone's whenever none is (so every rule
  // written for the clone is the duel's as before). The extra fighters'
  // held items, gloves and stowed items are drawn on ids from NPC_DRAW.
  const MAX_FIGHTERS = 6, NPC_DRAW = 7000000;
  let cb = null;
  const npcs = new Map();
  let dmNames = new Map(); // (deathmatch, slice 3: the match's roster, body → name)
  // (deathmatch, slice 4: on the bots' host, the bots it plays (`dm-bots`),
  // and the one driven now, or null)
  let dmBots = new Set(), driving = null;
  const ghostShotAt = new Map(); // (Shellshock: another page's last shot by body, ms)
  let dmBoard = null, dmBoardAt = 0, dmBoardEl = null; // (slice 5: the last scoreboard, when it came, and its overlay)
  // (blood, slice 2) each body's belt rolls are drawn as Belt.drawId(body,
  // slot), 900.. (Belt.matrix): clear of the racks' 110..149
  const NO_HIDE = new Set();
  const DEG = Math.PI / 180;
  // (the arena, slice 1: the place, Place: its blocks stop bodies, the
  // camera, weapons, arrows, blood and pieces; the old room's 11.6 m limit
  // is the hull's half width off the field's walls)
  const HULL = 0.4; // m: the player's hull each side of its centre (Move's 0.8 m)
  const limitNow = () => Place.current().half - HULL; // the hull's centre may come this close to a field wall
  const CAMERA_PAD = 0.2; // m: the third-person camera keeps this off what it would pass into
  // metres beyond the clone's hull a downed player's head is kept, and how
  // fast (m/s) its body is eased back to keep it there
  const HEAD_MARGIN = Mortal.HEAD_MARGIN, HEAD_PUSH = 1.5; // (the margin is shared with the clone's mind)
  const EYE_ABOVE_HEAD = 0.08;
  const TURN_MAX = 2 * Math.PI, TURN_EASE = 6; // body turn: up to 360°/s, slowing as it closes in
  const AIR_RAMP = 6, BOOST_RAMP = 8; // per second, the pose's air and boost factors
  const UP = [0, 1, 0];
  const PATH_SAMPLES = 12; // blade samples sent with a strike, contact to the end of the active stage
  const RETICLE_SAMPLES = 16; // blade samples of the reticle's path, every frame
  const FLOOR_LIFT = 0.003; // metres: the tip path's shadow, just above the floor
  const GLOW = 0.5, GLOW_PULSE = 0.08, GLOW_HZ = 1.5; // the highlight's strength, and its slow pulse
  const LOOK_EASE = 6; // per second: an unconscious clone's head comes back to rest
  const FACE_RANGE = 2.5; // m: K and L turn the clone to face a player this near (the test swing's facing)
  const SWAP_FORGET_MS = 3000; // ms: a swap unanswered this long is forgotten (Rack.swapStale)
  const CHEST_AIM = 1.3; // m above the clone's feet: its aim while the player's chest is not known (Overhead's CHEST)
  // capability bits of a `caps` line (game/src/caps.rs; the rest are read by Mortal)
  const GRASP_LEFT = 0, GRASP_RIGHT = 1;
  const WHOLE_CAPS = 255; // every caps bit: a body with none shown (whole)

  const canvas = document.getElementById("world");
  const renderer = HEADLESS ? { failed: true } : Render.create(canvas); // (perf 1: no screen, nothing made for one)
  // the HUD's 2D canvas over the world's (the panel, made later, stays on top)
  const overlay = document.createElement("canvas");
  overlay.style.cssText = "position:fixed;left:0;top:0;pointer-events:none"; // sized as the world canvas (drawHud)
  canvas.after(overlay);
  const hud = overlay.getContext("2d");
  const input = Input.create();
  // `cam.*` tuning values, in their natural units (the server sends
  // thousandths); these are the server's defaults until it says otherwise.
  // `sensitivity` is milliradians per pixel, as `Input.mouse` takes it.
  // `down_forward` and `down_drop` (metres): how far the first-person eye
  // leans forward and down looking down (Camera; the server may not send
  // them yet, and these defaults stand until it does). The `over_*` values
  // are the overhead view's (Overhead).
  const cam = { fov_deg: 90, third_back: 3, third_up: 0.6, sensitivity: 2.5, ...Camera.DEFAULTS, ...Camera.CLEAR, ...Overhead.DEFAULTS };
  Input.attach(input, canvas, () => cam.sensitivity / (1 + (aimZoom() - 1) * aimUp)); // (ranged aiming: slower turning while zoomed)
  // (the sound: audio wakes on the first key or press; M mutes, not while
  // the panel has the keys; the volume control in the corner. `listenerView`:
  // the camera's last view matrix, where sounds are heard from)
  Sound.attach({ ignore: () => !!input.panel });
  let listenerView = null;
  input.yaw = Math.PI; // at its start, facing the clone along +z

  // (weather, slice 3) the snow (Snow): what the page makes of the grid's
  // snow (its strength drawn, the feet in it, the prints sent); made here,
  // before the feet that read it
  const snow = Snow.make();
  const snowKnobs = { ...Snow.DEFAULTS };
  // (weather, slice 4) the wind (Gale: its gusts as the grid's clock has
  // them, the same for both bodies) and what it blows (Debris: the page's
  // own leaves, straw and grit); made here, before the feet it nudges
  const gale = Gale.make();
  const galeKnobs = { ...Gale.DEFAULTS };
  const blown = Debris.make(1400);
  // (weather, slice 5) the fog (Fog: its density the grid's, how it lies
  // worked out from the grid's clock and wind, the same on every page)
  const fogState = Fog.make();
  const fogKnobs = { ...Fog.DEFAULTS };
  try { if (localStorage.getItem("duel.fogDrift") === "0") Fog.setDrift(fogState, false); } catch { /* (no storage: drifting) */ }
  const env = { hits: (p, h) => Place.hits(Place.current(), p, h, HULL), free: (p, h) => Place.free(Place.current(), p, h, HULL), footing: (p) => Place.footing(Place.current(), p, HULL), climb: (p) => Place.climbAt(Place.current(), p, HULL), wet: (p) => wetFoot(p), slick: (p) => slickFoot(p), snow: (p) => Snow.underFoot(snowUnder(p), snowKnobs), nudge: (p) => galeNudge(PLAYER, p) }; // (weather, slice 2: wet ground holds the feet less; slice 3: snow drags and slips; slice 4: a strong gust nudges)
  // the player's start: the place's `player` anchor (the old room's [0, 0,
  // −4] facing +z; the arena's −z edge of the field)
  const startOf = () => (DM ? { pos: DM.pos.slice(), yaw: DM.yaw } : Place.anchor(Place.current(), "player") || { pos: [0, 0, -4], yaw: Math.PI }); // (deathmatch, slice 3: where the server put its body)
  let player = Move.make(startOf().pos);
  // (the tower greybox: its fly and floor keys, its readout; its far view)
  const tower = TOWER && !HEADLESS ? Tower.create() : null;
  if (tower) Tower.attach(tower, document);
  const vistaOpts = () => ({ clouds: new URLSearchParams(location.search).get("clouds") !== "0", div: Number(new URLSearchParams(location.search).get("cloudres")) || 2 });
  let vista = TOWER && !HEADLESS ? Vista.create(vistaOpts()) : null;
  // (the Tower's world, Ed 2026-12-18) a place that is a floor of the Tower
  // (Shellshock's yard) says so by its `tower-floor` anchor: x, its height
  // up the Tower (mm) as y, the drum's radius (mm) as z: the land, the
  // clouds and the drum round it drawn as from that high
  let towerFloor = null;
  Place.listen((b) => {
    const a = b.anchors && b.anchors.get("tower-floor");
    const asked = typeof location !== "undefined" ? Number(new URLSearchParams(location.search).get("floor")) : 0; // (`&floor=20`: try another height up the Tower)
    towerFloor = a ? { lift: asked > 0 ? asked * 96 + 4 : a[1] / 1000, r: a[2] / 1000 } : null;
    if (TOWER || HEADLESS) return;
    vista = towerFloor ? Vista.create({ ...vistaOpts(), lift: towerFloor.lift, drum: { r: towerFloor.r, below: 3, above: 100 } }) : null;
  });
  // (the hub's townsfolk, town.js) page-local figures that keep the shops,
  // browse in them and walk the square, the quay and the road: never sent,
  // never struck. Bodies made one every TOWN_EVERY ms from the lineup's slight man and
  // woman with a drawn look (Groom.roll) in plain clothes, posed with the
  // walk the player has (Motion), drawn only within TOWN_DRAW m.
  // (2026-12-18, headless swiftshader: about 180 ms to make one, 0.6 ms a
  // frame to pose all 21; about 185k voxels drawn)
  const TOWN_ID = 4000000, TOWN_HAIR = 4100000, TOWN_DRESS = 4200000, TOWN_DRAW = 60, TOWN_EVERY = 250;
  let town = null;
  function dropTown() {
    if (!town) return;
    for (const f of town.made) for (const id of f.ids) { drawn.delete(id); Render.dropBody(renderer, id); }
    town = null;
  }
  // folk `i`'s bodies (its own, its hair, its outfit) made and shown; false while the lineup's bodies have not come
  function makeTownFolk(i) {
    const f = town.T.folk[i], offered = Chooser.offered(chooser).filter((b) => b.voxels);
    // (the lineup's voxels come only when asked: the new-game screens ask, a walk straight in does not)
    if (!offered.length && !chooser.asked && chooser.bodies.length && net && net.send("lineup")) chooser.asked = true;
    if (!offered.length || !origins || !rig) return false;
    const src = offered.find((b) => (b.form === 1 ? 1 : 0) === f.form) || offered[0], form = src.form === 1 ? 1 : 0;
    const look = { ...Groom.roll(f.seed, form), outfit: f.outfit, kit: f.kit, dye: f.dye, trim: f.trim };
    const base = Groom.rebase(origins), world = (c) => { const o = base[c.part] || [0, 0, 0]; return { part: c.part, tissue: c.tissue, x: o[0] + c.x, y: o[1] + c.y, z: o[2] + c.z }; };
    const cells = src.voxels.map(world), set = Voxels.create();
    for (const v of src.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state || 0, null, v.mark || 0);
    const dress = Outfit.fit(Outfit.template(look, cells), set, base, new Set());
    const palette = Groom.palette(look, Voxels.COLORS);
    const fit = Groom.fit(Groom.template(look, cells, []), set, base, dress.head, (palette || Voxels.COLORS)[0]);
    const paint = dress.paint.size ? new Map([...fit.paint, ...dress.paint]) : fit.paint;
    const id = TOWN_ID + i, ids = [id];
    showBody(id, set, Voxels.exposed(set, origins, skin, undefined, { ...(Voxels.look(src.figures) || {}), palette: palette || undefined, paint }));
    if (fit.hair && fit.hair.voxels.size) { showBody(TOWN_HAIR + i, fit.hair, Voxels.exposed(fit.hair, origins, skin)); ids.push(TOWN_HAIR + i); }
    if (dress.set && dress.set.voxels.size) { showBody(TOWN_DRESS + i, dress.set, Voxels.exposed(dress.set, origins, skin)); ids.push(TOWN_DRESS + i); }
    town.made.push({ i, ids, bones: null, angles: Rig.zero(rig), root: null, y: null,
      pose: { pos: [f.x, 0, f.z], yaw: f.yaw, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1], feet: Motion.feet() } });
    return true;
  }
  // moves the townsfolk on and adds the ones near the eye to `bodies`
  function townFrame(bodies, eye, now) {
    if (!town || !rig || !origins) return;
    const dt = town.at === null ? 0 : Math.min(0.1, (now - town.at) / 1000);
    town.at = now;
    Town.step(town.T, dt, player && player.p ? [player.p[0], player.p[2]] : null);
    if (town.made.length < town.T.folk.length) {
      try { const m0 = performance.now(); if (now < (town.tryAt || 0)) { /* (one made every TOWN_EVERY ms: each takes a frame's worth) */ } else if (!makeTownFolk(town.made.length)) town.tryAt = now + 500; else { town.makeMs.push(Math.round(performance.now() - m0)); town.tryAt = now + TOWN_EVERY; } } catch (e) { logOnce("townsfolk", e); town.T.folk.length = town.made.length; }
    }
    const b = Place.current(), t = now / 1000, t0 = performance.now(); // (the posing's time: duelTownStats)
    for (const m of town.made) {
      const f = town.T.folk[m.i];
      if (Math.hypot(f.x - eye[0], f.z - eye[2]) > TOWN_DRAW) { m.y = null; continue; }
      // (on the ground under it, up a step of at most 0.6 m)
      const g = b ? Place.groundAt(b, f.x, f.z, (m.y === null ? 0.5 : m.y) + 0.6) : null;
      m.y = g === null ? (m.y === null ? 0 : m.y) : g;
      const s = m.pose;
      s.pos[0] = f.x; s.pos[1] = m.y; s.pos[2] = f.z;
      s.yaw = f.yaw; s.speed = f.speed; s.stride = f.stride; s.t = t + m.i * 7.3; s.look.yaw = f.look;
      Motion.step(rig, s, dt);
      Motion.angles(rig, s, m.angles);
      m.root = Motion.root(s, m.angles, m.root || undefined);
      m.bones = Rig.matrices(rig, m.root, Rig.clamp(rig, m.angles), m.bones || new Float32Array(16 * (rig.bones.length + Rig.BREAK_BONES)));
      for (const id of m.ids) bodies.push({ id, bones: m.bones, rest, hide: NO_HIDE });
    }
    town.ms += (performance.now() - t0 - town.ms) * 0.05;
  }
  // (the hub, talk: Ed 2026-12-18) Holding E by one of the townsfolk opens
  // a talk (Talk) in the box along the bottom (TalkBox). While it is open
  // the keys are the talk's: 1-4 choose, E, Space or Enter show the rest of
  // a line at once, Esc ends it; nothing else reaches the game (the keys
  // are caught before Input sees them), and the one spoken to stops and
  // turns to the player (Town.hold). `talkFlags` remember what was said
  // and done (the quests read and set them).
  const TALK_REACH = 2.4, TALK_CONE = 0.9, talkFlags = {};
  let talking = null; // { talk, f } while a talk is open
  function talkEnd() {
    if (!talking) return;
    Town.hold(talking.f, null);
    talking = null;
    TalkBox.hide();
  }
  function talkKey(e) {
    if (!talking) return;
    const code = e.code, now = performance.now();
    e.stopImmediatePropagation();
    if (code === "Escape") { talkEnd(); return; } // (the pointer lock's own Esc still lets go of the pointer)
    e.preventDefault();
    if (e.repeat) return;
    if (code === "KeyE" || code === "Space" || code === "Enter") { TalkBox.finish(); TalkBox.frame(now); return; }
    const m = /^Digit([1-9])$/.exec(code);
    if (!m || !TalkBox.typed()) return;
    const k = Number(m[1]) - 1, v = Talk.view(talking.talk, talkFlags);
    if (k >= v.choices.length) return;
    const go = Talk.choose(talking.talk, k, talkFlags);
    // (the carried slots: a choice's server line, a sale or a handing over)
    for (const line of talking.talk.sends.splice(0)) dollQueue.push({ line, at: now });
    if (!go) talkEnd();
    else TalkBox.show(Talk.view(talking.talk, talkFlags), now);
  }
  if (typeof window !== "undefined" && TOWER) {
    window.addEventListener("keydown", talkKey, true);
    window.addEventListener("mousedown", (e) => { if (talking) e.stopImmediatePropagation(); }, true);
  }
  function talkFrame(dt, rackTarget) {
    if (talking) {
      if (!town || fp.locked || deaths.has(PLAYER)) { talkEnd(); return false; }
      Town.hold(talking.f, [player.p[0], player.p[2]]);
      TalkBox.frame(performance.now());
      swapTarget = null; putOffer = null; swapOffer = null;
      return true;
    }
    if (!town || fp.locked || !Down.allows(downOf(PLAYER).state, "stand")) return false;
    const near = Town.nearest({ folk: town.T.folk.slice(0, town.made.length) }, [player.p[0], player.p[2]], bodyYaw(), TALK_REACH, TALK_CONE);
    if (!near || (rackTarget && rackTarget.d <= near.d)) return false;
    const key = Talk.scriptFor(near.f), talk = key && Talk.start(key);
    if (!talk) return false;
    const who = Talk.view(talk, talkFlags).name;
    swapTarget = null; putOffer = null;
    swapOffer = { text: `hold E: talk to ${/^(A|An) /.test(who) ? who.toLowerCase() : who.split(",")[0]}`, take: true };
    if (!Rack.hold(holdE, input.held.has("KeyE"), dt, true, `talk:${near.i}`, null)) return true;
    talking = { talk, f: near.f };
    for (const k of ["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "ShiftLeft", "ShiftRight", "Space"]) input.held.delete(k);
    Town.hold(near.f, [player.p[0], player.p[2]]);
    TalkBox.show(Talk.view(talk, talkFlags), performance.now());
    return true;
  }
  // (the errand: Ed 2026-12-18, "a simple fetch quest... grab a misplaced
  // delivery from another shop across the canal") The outfitter asks for
  // her parcel (talkFlags.parcelAsked); it lies by the healer's door, a
  // real thing the server keeps (gear::PARCEL_ITEM): held E takes it
  // straight into your inventory (`stash`; Ed 2026-12-19: "when I pick up
  // the package... it should end up in the inventory"); carrying it is
  // parcelGot; handed over in a talk (`deliver`) it is done (parcelDone)
  // and goes back to its door for the next errand. A note in the corner
  // says what is left to do.
  const carriesParcel = () => {
    const mine = [...(carried.get(PLAYER) || []), ...(wornPack(PLAYER) !== null ? packs.get(wornPack(PLAYER)) || [] : [])];
    return mine.some((r) => r.weapon === PARCEL_ITEM) || [0, 1].some((h) => { const x = holds && holds.get(`${PLAYER}:${h}`); return !!x && x.weapon === PARCEL_ITEM; });
  };
  let parcelSent = -Infinity;
  function parcelFrame(dt, rackTarget) {
    if (!town || fp.locked || talking) return false;
    let best = null;
    for (const piece of Pieces.list(pieces)) {
      if (piece.kind !== Pieces.ITEM || piece.item !== PARCEL_ITEM || piece.placed === false) continue;
      const at = piece.sim ? piece.sim.c : piece.at;
      if (!at) continue;
      const d = Math.hypot(at[0] - player.p[0], at[2] - player.p[2]);
      if (d <= Talk.PARCEL.reach && Math.abs(at[1] - player.p[1]) <= 1.2 && (!best || d < best.d)) best = { id: piece.id, d };
    }
    if (!best || (rackTarget && rackTarget.d <= best.d)) return false;
    swapTarget = null; putOffer = null;
    if (!talkFlags.parcelAsked) { swapOffer = { text: "a parcel in sackcloth, tied with red twine: not yours", take: false }; return true; }
    swapOffer = { text: "hold E: take the outfitter's parcel", take: true };
    if (!Rack.hold(holdE, input.held.has("KeyE"), dt, true, "parcel", null)) return true;
    const now = performance.now();
    if (now - parcelSent < 1000) return true;
    parcelSent = now;
    dollQueue.push({ line: `stash 1 ${best.id}`, at: now });
    Readout.push(seenLog, { key: "parcel", one: "You stow the parcel. It's heavier than it looks." }, now, readoutKnobs);
    return true;
  }
  // (the Tower's world, Ed 2026-12-19: "in order to play the 1v1 arena, I
  // need to walk to it now from the tower" ... "yes, to the end") The 1v1
  // is fought in the Pit, the ring sunk into the town's south quarter
  // (tools/tower-pit.py): body 2 stands at its far gate (the plan's `clone`
  // mark), passive; walk down the terraces and into the ring's square and
  // it fights; step out and it stands down. (`&at=pit`: a check's start on
  // the Pit's rim, `pit-start`; New Game, `&new=1`, starts on Hall Square:
  // the Pit is found, not pointed to)
  const PIT_START = TOWER && typeof location !== "undefined" && new URLSearchParams(location.search).get("at") === "pit";
  // (the Tower's world, Ed 2026-12-20) the Shooting Gallery: the crews'
  // night gun yard in the Rag Warren (tools/tower-gallery.py). By day its
  // gate is chained; after dark, stepping into its gatehouse loads the
  // Gallery, the range's place (`/?range=1&from=town`: its lane, ladder and
  // racks), and walking back out of its near gate loads the town again at
  // the gatehouse (`&at=gallery`). The hour goes along both ways (`&hour=`).
  const Q = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
  const GALLERY_START = TOWER && Q.get("at") === "gallery";
  const FROM_TOWN = RANGE && Q.get("from") === "town";
  const ASKED_HOUR = Q.has("hour") && Number.isFinite(Number(Q.get("hour"))) ? ((Number(Q.get("hour")) % 24) + 24) % 24 : null;
  const NEW_GAME = TOWER && typeof location !== "undefined" && (new URLSearchParams(location.search).has("new") || PIT_START || GALLERY_START);
  const pit = { in: false, startDue: null };
  const gallery = { left: false, noteAt: -Infinity };
  function galleryFrame(now) {
    if (gallery.left || chooser.open || !serverPlace) return;
    const go = (href) => { gallery.left = true; location.href = `${href}&hour=${lightState.hour.toFixed(2)}`; };
    if (FROM_TOWN) {
      // (the Gallery: out through the near end's gate, back to the town)
      if (player.p[2] < -42.4 && Math.abs(player.p[0]) < 2) go("/?tower=1&at=gallery");
      return;
    }
    const g = TOWER && serverPlace.anchors && serverPlace.anchors.get && serverPlace.anchors.get("gallery-gate");
    if (!g) return;
    const dx = player.p[0] - g[0] / 1000, dz = player.p[2] - g[2] / 1000;
    if (dx > 0.8 || dx < -1.8 || Math.abs(dz) > 2.5) return;
    if (Sky.phase(lightState.hour) === "night") return go("/?range=1&from=town");
    if (now - gallery.noteAt > 5000) { gallery.noteAt = now; modeNote = { text: "the gate is chained shut. Come back after dark.", since: now }; }
  }
  function pitFrame(now) {
    if (!TOWER || !serverPlace) return;
    const a = serverPlace.anchors;
    const mid = a && a.get && a.get("pit-middle");
    if (pit.startDue !== null && now >= pit.startDue) {
      pit.startDue = null;
      // (`&at=gallery`: out of the Gallery, on the street before its gatehouse, facing away)
      const g = GALLERY_START && a && a.get && a.get("gallery-gate");
      const st = g ? [g[0] + 4000, g[1], g[2], -1571] : a && a.get && a.get("pit-start");
      if (st) { player.p = [st[0] / 1000, st[1] / 1000, st[2] / 1000]; player.v = [0, 0, 0]; input.yaw = st[3] / 1000; }
    }
    if (!mid || chooser.open) return;
    const [mx, my, mz] = [mid[0] / 1000, mid[1] / 1000, mid[2] / 1000];
    const inside = Math.abs(player.p[0] - mx) < 12 && Math.abs(player.p[2] - mz) < 12 && player.p[1] < my + 3;
    if (inside !== pit.in) {
      pit.in = inside;
      fighting = inside;
      modeNote = { text: inside ? "a bout in the Pit" : "out of the ring: the bout stands down", since: now };
      if (inside) { cb.mind = Mind.rested(now, mindKnobs, Math.random); cb.sensesPrime = true; }
    }
  }
  function errandFrame() {
    if (!TOWER) return;
    talkFlags.parcelGot = carriesParcel();
    TalkBox.note(!town || input.tab || !talkFlags.parcelAsked || talkFlags.parcelDone ? null
      : talkFlags.parcelGot ? "Bring the parcel back to Isaura, the outfitter, on the quay row."
      : "Fetch Isaura's parcel from Sister Maelis, the healer, across the canal.");
  }
  window.duelTalk = () => (talking ? { ...Talk.view(talking.talk, talkFlags), flags: { ...talkFlags } } : { flags: { ...talkFlags } }); // (browser checks)
  // (?folk=N: at most N of them, 0 none; for the checks)
  const FOLK_MAX = (() => { const v = typeof location !== "undefined" && new URLSearchParams(location.search).get("folk"); return v === null || v === false || v === "" ? Infinity : Number(v) || 0; })();
  if (TOWER && !HEADLESS) Place.listen((b) => { talkEnd(); dropTown(); const T = FOLK_MAX > 0 && Town.create(b && b.anchors, 1871); if (T) T.folk.length = Math.min(T.folk.length, FOLK_MAX); town = T ? { T, made: [], at: null, ms: 0, makeMs: [] } : null; });
  window.duelTownStats = () => (town ? { ms: +town.ms.toFixed(2), made: town.made.length, makeMs: town.makeMs.slice(0, 30), voxels: town.made.reduce((n, m) => n + m.ids.reduce((k, id) => k + (drawn.get(id) ? drawn.get(id).exposed.count : 0), 0), 0) } : null);
  window.duelTown = () => (town ? town.T.folk.map((f, i) => ({ kind: f.kind, route: f.route, x: +f.x.toFixed(2), z: +f.z.toFixed(2), speed: +f.speed.toFixed(2), made: i < town.made.length })) : null);
  // Pose states, reused every frame (see Motion.angles), each with its
  // walker record (`feet`), moved on once a frame by Motion.step. Both
  // bodies carry what their damage does to the pose (as the clone's below):
  // unhurt, the player's pose is exactly what it always was.
  let playerPose = {
    pos: null, yaw: input.yaw, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0,
    look: { yaw: 0, pitch: 0 }, travel: [0, 1], feet: Motion.feet(),
    limp: 0, limpFor: new Float32Array(16), stand: [true, true], down: false, downFor: 0, dead: false,
    posture: null, lame: 0, hands: [true, true], hull: null, fall: "forward",
  };
  Motion.settle(playerPose, 0);
  // where the player is drawn, struck and bled from (Motion.root): standing
  // unhurt, playerPose's own place and yaw, untilted
  let playerRoot = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
  // The overhead view (Overhead): the camera's eased look-at point (null:
  // taken at once), the inverse of last frame's view-projection there (null:
  // none yet), where the cursor points ({ ray, floor, yaw: the yaw it asks
  // the body to turn to }, each frame) and the last swing keys picked from
  // the screen-relative movement.
  let overFocus = null, overInvViewProj = null, lastAxes = null, lastView = input.view;
  // when the view last changed (ms; null: not since the page loaded: its
  // name shows a moment after a change, Hud.viewLabel), and the canvas's
  // cursor style before overhead made it a crosshair
  let viewChangedAt = null, cursorStyle = "";
  const overAim = { ray: null, floor: null, yaw: playerPose.yaw };
  // The yaw the rack's facing test and a dropped weapon's place go by: the
  // body's in overhead (the cursor plays no part), the camera's in first
  // and third person (as it always was there).
  const bodyYaw = () => (driving !== null || Input.over(input) ? playerPose.yaw : input.yaw); // (deathmatch, slice 4: a bot's foe faces as it is posed)
  // The part under the cursor in overhead ({ body, part, centre }, or
  // null): picked at the end of each overhead frame from the bodies as they
  // were placed and drawn then (Overhead.parts, afresh: a part cut away is
  // gone), and used by the next frame's turn and swing.
  let hover = null;
  // The pitch the swing `s` (wielded, with its row) is aimed with: the
  // camera's in first and third person; in overhead the one that aims it at
  // the hovered part's middle, or at chest height (Overhead.swingPitch).
  // (crouched or dashing, `drop`: the overhead aim asks for the hovered
  // height plus it)
  const aimState = () => ({ over: Input.over(input), pitch: input.pitch, hover, feet: player.p[1], drop: playerLow });
  const aimPitch = (s) => Overhead.swingPitch(aimState(), s, s && s.row, rig);
  // The clone's place (Clone: it faces the player and edges away; its
  // stance is kept by the server), and whether this connection's `stance`
  // frame has come (until then a sword never placed waits for it).
  // (the arena, slice 1) the clone's step held by the place, by the
  // player's rules (Move's): it goes where its hull fits lifted by a step
  // (up a stair, a ramp, the ground's unevenness), sliding along what stops
  // it (one axis at a time), and stands on the highest top under its hull,
  // falling to it under gravity when that is below it. (slice 3) It jumps
  // when its way says so (Move's jump), and the step is Nav's (stepBody),
  // the duel simulator's too. `from`: where it stood before this frame's
  // step. `cloneFeet.air`: in the air (jumping or falling).
  const navOpts = () => ({ hull: HULL, height: Move.C.HEIGHT, step: Move.C.STEP, jump: Move.C.JUMP_HEIGHT - 0.1, gravity: Move.C.sv_gravity, jumpSpeed: Move.C.JUMP_SPEED });
  function placeClone(from, dt, jump) {
    cb.walker.pos = cb.state.pos;
    Nav.stepBody(cb.walker, Place.current(), from, dt, !!jump, { ...navOpts(), water: (p) => wetAt(p, waterHow[cb.id]), wet: (p) => wetFoot(p), slick: (p) => slickFoot(p), snow: (p) => Snow.underFoot(snowUnder(p), snowKnobs), nudge: (p) => galeNudge(cb.id, p) }); // (weather, slice 2: one rule for both; slice 3: and the snow's; slice 4: and the gusts')
  }
  // (the arena, slice 3) the clone's map of the place (Nav), grown a few ms
  // a frame once the place is known (navGrow), so no frame stalls; its way
  // (cloneRouter); its high ground with a bow and its cover from yours,
  // looked for at most each SPOT_MS (cloneSpot)
  let nav = null;
  const NAV_MS = 3, SPOT_MS = 1000;
  Place.listen((b) => { nav = TOWER ? null : Nav.create(b, navOpts()); // (the tower greybox: no one routes there; its 1.3 km would take minutes)
 for (const n of npcs.values()) { n.router = Nav.router(); n.spot = { at: -Infinity, spot: null, kind: null, since: null }; } });
  // (hazards, slice 5) the clone in the living place (Hazard): the place's
  // dangers (what its way weighs), its memory (saving itself, a chance)
  let hazard = null;
  Place.listen((b) => { hazard = Hazard.make(b); for (const n of npcs.values()) n.hazardState = Hazard.create(); });
  // the drop it takes on its way (Nav.maxDrop: its legs, fleeing, you below, the blood)
  function cloneMaxDrop(decision, nk) {
    const me = cb.state.pos, you = player.p;
    const caps = cb.rec.caps ? cb.rec.caps.caps : null;
    const legs = caps === null ? 2 : ((caps >> 2) & 1) + ((caps >> 3) & 1);
    const blood = (id) => (bloodOf.get(id) ? bloodOf.get(id).pm : 1000);
    return Nav.maxDrop({ giveMm: Number(tuningValues["fall.give_mm"]) / 1000, legs, fleeing: decision.mode === "flee", below: you[1] < me[1] - 1, mine: blood(cb.id), yours: blood(PLAYER) }, nk);
  }
  function cloneGoal(decision, now) {
    const nk = Nav.knobs(tuningValues);
    if (!nk.on) return null;
    const b = Place.current(), me = cb.state.pos, you = player.p, g = decision.goal;
    const maxDrop = cloneMaxDrop(decision, nk);
    // (the bow: the high ground; against your bow: cover, then the next)
    const dist = Math.hypot(you[0] - me[0], you[2] - me[2]);
    const bowMine = !!(arms && holds && Bow.held(holds, arms, cb.id)), bowYours = !!(arms && holds && Bow.held(holds, arms, PLAYER));
    const kind = decision.mode === "regear" || decision.mode === "flee" ? null : bowMine && dist > 5 ? "high" : bowYours && !bowMine && dist > 6 ? "cover" : null;
    if (kind !== cb.spot.kind) cb.spot = { at: -Infinity, spot: null, kind, since: null };
    // (hazards, slice 5: Hazard's goal comes with its height, goalY; swimming
    // out it goes straight, decision.straight; its way weighs the danger on it)
    if (decision.straight) return { goal: [g[0], g[1]], jump: false, routed: false };
    let goal = [g[0], Number.isFinite(decision.goalY) ? decision.goalY : Math.hypot(g[0] - you[0], g[1] - you[2]) < 4 ? you[1] : (Place.groundAt(b, g[0], g[1]) ?? me[1]), g[1]];
    let face;
    if (kind && nav && nav.done) {
      const s = cb.spot, at = s.spot && Math.hypot(s.spot.x - me[0], s.spot.z - me[2]) < 0.6 && Math.abs(s.spot.y - me[1]) < 0.4;
      if (at && s.since === null) s.since = now;
      const done = kind === "cover" && at && now - s.since >= nk.coverMs;
      if ((!s.spot && now - s.at >= SPOT_MS) || done) {
        s.at = now; s.since = null;
        s.spot = kind === "high" ? Nav.highGround(nav, me, you, { maxDrop }, nk) : Nav.nextCover(nav, me, you, { maxDrop });
      }
      if (s.spot) {
        goal = [s.spot.x, s.spot.y, s.spot.z];
        face = Math.atan2(me[0] - you[0], me[2] - you[2]);
      }
    }
    const r = Nav.route(cb.router, nav, me, goal, { ...navOpts(), maxDrop, danger: hazard ? Hazard.fn(hazard) : null, footing: cloneFooting(WeatherMind.knobs(tuningValues)) }, now); // (weather, slice 8: firmer ground)
    // (going its way round, well off you: it faces where it goes)
    if (face === undefined && r.routed && dist > 6) face = Math.atan2(me[0] - r.goal[0], me[2] - r.goal[1]);
    return face === undefined ? r : { ...r, face };
  }
  // (the arena, slice 2) falls: one tracker for each body, by the same
  // rule (Fall); a landing that came down more than a step is played here
  // at once (its sound, a bad fall's limp). (Rules as data, slice 2: the
  // server sees every fall itself, from the poses it is sent, `at` and
  // `dm-at`, and the place, and judges it as a blow (game/src/falls.rs);
  // with `fall.check` on, the page's own judgment goes too, as
  // `fallcheck`, set beside the server's.) Nothing is shown: the body's
  // state shows the hurt.
  let playerFallState = Fall.create();
  let screamDue = 0; // (the tower: a deadly fall's next scream, ms)
  // (a body line about the clone once this page has asked for a new one
  // is about the dead one, soon a corpse: the server would take it for the
  // new clone, who stands elsewhere. None goes until it comes.)
  const staleClone = (id) => id === CLONE && respawn.asked;
  function landed(body, s, p, grounded, pushing, stands, poseOf) {
    // (bodies, slice 1: limp, its ragdoll lands for it)
    if (limps.has(body)) { Fall.step(s, p[1], true, false); return; }
    const l = Fall.step(s, p[1], grounded, pushing);
    if (!Fall.worth(l, Move.C.STEP) || !net || !rig || staleClone(body)) return;
    const pose = poseOf();
    if (!pose) return;
    const feet = stands && !l.pushed;
    if (Number(tuningValues["fall.check"]) > 0) {
      try {
        net.send("fallcheck" + Fall.line(body, l, feet, { ...pose, pos: p.slice() }).slice(4));
      } catch (e) {
        console.warn("fall:", e.message);
      }
    }
    // (the sound pass, slice 4) a fall from a height heard by its drop
    const spikes = !!Place.current() && Place.footing(Place.current(), p, HULL) === "spikes"; // (slice 6: come down on spikes)
    noiseAt("land", p.slice(), undefined, body, 0.6 + Math.min(1, l.drop / 3), { drop: l.drop, feet, on: onBody(p, body) ? "body" : spikes ? "spikes" : "floor", armour: armourKind(body), creature: speakerOfBody(body).creature });
    // (bodies, slice 1) a bad fall: off its feet, or past what its legs
    // give (fall.give_mm, sound legs): limp a while, then down
    // (slice 2: Down takes it from here; a landing puts a rise back down)
    const give = Number(tuningValues["fall.give_mm"]) / 1e6;
    downHit.set(body, performance.now());
    if (!feet || (Number.isFinite(give) && l.drop > give)) downFell.add(body);
  }
  // (hazards, slice 2) the water (Water): the place's basins at the levels
  // the server's `water` frame gives (kept, `waterMsg` at `waterAt`, and
  // put on the place again whenever it changes), the `water.*` knobs, each
  // body's density (the `float` frame). One rule for both bodies' feet:
  // the player's through env.water (Move), the clone's through its step's
  // opts.water (Nav.stepBody). `waterHow`: what each body's feet go by
  // this frame (floats: lighter than water, wind left, not gasping, not
  // locked; head: how high its head is over its feet, low when down).
  let water = null, waterMsg = null, waterAt = 0;
  const waterKnobs = { ...Water.DEFAULTS }, densityOf = new Map();
  // (the readout and bodies, slice 1) ragdolls' knobs (rag.*), and (slice
  // 2) Down's: how long a bad fall or lying down leaves a body limp, the
  // rise's, the roll's and the crawl's (down.*, rise.*, roll.*, crawl.*)
  const ragKnobs = { ...Ragdoll.DEFAULTS }, downKnobs = { ...Down.DEFAULTS };
  // (slice 2) each body's state on the ground (Down), one rule for both:
  // downs (body → Down's record), downFell (bodies whose landing was bad
  // this frame), downHit (body → when a flinch or a landing last struck
  // it: a rise is put back down), downThrow (body → the ragdoll's start
  // [v, w] when it goes limp by its own will: lying down, a roll),
  // downLay (bodies whose limp ended: the lying pose eased from the
  // ragdoll's), and the posture the player's stance last told the server
  const downs = new Map([[PLAYER, Down.create()], [CLONE, Down.create()]]);
  const downOf = (id) => downs.get(id) || downs.get(PLAYER);
  const downFell = new Set(), downHit = new Map(), downThrow = new Map(), downLay = new Set();
  let playerStanceSent = { posture: -1, at: -Infinity };
  window.duelDowns = () => Array.from(downs, ([id, d]) => [id, Down.NAMES[d.state]]); // (solid bodies, slice 4, browser checks: each body's state on the ground, read only)
  window.duelBotRecords = () => npcs; // (Rust core, slice 6: the bots' records for bots-replay --dump, read only)
  // the water a ragdoll's bone is in at (x, z): { level, flow } or null
  const ragWater = (x, z) => (water ? Water.at(water, x, z, performance.now(), waterKnobs) : null);
  const waterHow = { [PLAYER]: { floats: true, head: 1.62 }, [CLONE]: { floats: true, head: 1.62 } };
  // (the readout and bodies, slice 3) the blood in the water (Dye), made with it
  let dye = null;
  const dyeKnobs = { ...Dye.DEFAULTS };
  // (weather, slice 1) the grid (Grid): the server's voxel water, stepped
  // here by the same rules a few steps behind; Water reads it where no
  // basin is wet (water.grid), so wading, floating, sounds and missiles
  // follow it. Made anew with the place (the server sends it whole again).
  // (slice 1b) Stepped and drawn in a worker (Grid.remote, /grid-worker.js,
  // versioned as game.js is); where none can be made, or it breaks, here.
  let grid = null, gridAsked = -Infinity;
  const gridKnobs = { ...Grid.DEFAULTS };
  const gridWorkerUrl = () => {
    const s = typeof document !== "undefined" && document.querySelector('script[src*="/game.js"]');
    return s ? s.src.replace("/game.js", "/grid-worker.js") : "/grid-worker.js";
  };
  function makeGrid(b, worker) {
    const g = (worker && Grid.remote(b, gridWorkerUrl())) || Grid.make(b);
    if (water) water.grid = g;
    Grid.use(g);
    return g;
  }
  Place.listen((b) => {
    if (typeof materialPattern !== "undefined") materialPattern.clear(); // (weather, slice 2)
    water = Water.make(b); if (waterMsg) Water.set(water, waterMsg, waterAt); Water.use(water); dye = Dye.make(b, water);
    const was = grid;
    if (was && was.remote) was.worker.terminate();
    grid = makeGrid(b, true);
    snowClear = true; // (weather, slice 3: the snow drawn anew)
    if (was && was.loaded && net) askGrid(performance.now(), true);
  });
  function askGrid(now, force) {
    if (!net || (!force && now - gridAsked < 1000)) return;
    gridAsked = now;
    try { net.send("grid-sync"); } catch { /* (asked again later) */ }
  }
  // each frame: the grid on toward the server's clock (the basins' levels
  // now, mm), and asked again whole if it went astray
  let gridCost = 0;
  function gridFrame(now, eye) {
    if (!grid) return;
    if (grid.remote && grid.failed) {
      // (the worker broke: a grid of the page's own, the whole asked again)
      grid.worker.terminate();
      grid = makeGrid(grid.b, false);
      snowClear = true;
      askGrid(now, true);
    }
    const t0 = performance.now();
    const levels = water ? water.basins.map((_, i) => Math.round(Water.level(water, i, now, waterKnobs) * 1000)) : null;
    Grid.run(grid, now, levels, gridKnobs, 6, eye ? [eye[0], eye[1], eye[2]] : null); // (weather, slice 3: the eye, its snow drawn first)
    gridCost = gridCost * 0.95 + (performance.now() - t0) * 0.05;
    if (Grid.wanted(grid)) askGrid(now, false);
  }
  // (the page's cost a frame, ms; a remote grid's: the worker's a run, and
  // the page's taking what it sent)
  window.duelGrid = () => ({ grid, cost: gridCost, stored: grid ? Grid.stored(grid) : 0, worker: grid && grid.remote ? { cost: grid.cost, took: grid.mainMs, stacks: grid.stacks } : null });
  function wetAt(p, how) {
    if (!water) return Water.DRY;
    const b = Place.current();
    return Water.body(water, p, b ? Place.groundAt(b, p[0], p[2], p[1] + 0.05) : null, performance.now(), how, waterKnobs);
  }
  env.water = (p) => wetAt(p, waterHow[PLAYER]);
  // a swing begun with the water over its shoulders is slower (its times
  // × this; the server's blow is as it was: a seam)
  const swingDrag = (feet, now) => (water ? Water.stretch(water, feet, now, waterKnobs) : 1);
  function setWaterHow(id, w, locked, down, now) {
    const h = waterHow[id];
    h.floats = Water.floats(densityOf.get(id)) && w.wind > 0 && !Wind.gasping(w, now) && !locked;
    h.head = locked || down ? 0.3 : 1.62;
  }
  // the water drawn (Render's frame.water): its surfaces now, and the
  // screen tinted while the eye is under (its buffer kept between frames)
  let waterVerts = null;
  const UNDER_TINT = [0.1, 0.22, 0.25, 0.55];
  function waterFrame(eye, now) {
    if (!water) return null;
    gridFrame(now, eye);
    const s = Water.surfaces(water, now, waterKnobs, waterVerts);
    waterVerts = s.data;
    // (slice 3) the blood in it drawn, and the eye under it sees it reddened
    const under = eye && Water.under(water, eye, now, waterKnobs), red = under && dye ? Dye.at(dye, eye[0], eye[2]) : 0;
    const tint = !under ? null : red > 0 ? UNDER_TINT.map((c, i) => (i < 3 ? c + (UNDER_BLOOD[i] - c) * red : Math.min(0.8, c + 0.2 * red))) : UNDER_TINT;
    return { data: s.data, count: s.count, grid: grid ? Grid.mesh(grid) : null, time: now / 1000, under: tint, dye: dye ? Dye.texture(dye) : null };
  }
  const UNDER_BLOOD = [0.3, 0.03, 0.035];
  // `wet` lines: while a body is in water or stands on ice, a few a second
  // (WET_MS), where its feet are and whether its head is under with no
  // wind left (or locked): the server drowns it by its levels and weighs
  // the ice by them; one more when it leaves (its head up)
  const WET_MS = 250, wetSent = new Map();
  function sendWet(id, p, w, locked, now) {
    if (!net || !water || staleClone(id)) return;
    const b = Place.current();
    const how = wetAt(p, waterHow[id]);
    const onIce = !!b && Place.footing(b, p, HULL) === "ice";
    const was = wetSent.get(id);
    if (how.depth <= 0 && !onIce) {
      if (was) { wetSent.delete(id); net.send(`wet ${id} ${Math.round(p[0] * 1000)} ${Math.round(p[1] * 1000)} ${Math.round(p[2] * 1000)} 0`); }
      return;
    }
    if (was && now - was.at < WET_MS) return;
    const drowning = how.under && (w.wind <= 0 || locked);
    wetSent.set(id, { at: now });
    net.send(`wet ${id} ${Math.round(p[0] * 1000)} ${Math.round(p[1] * 1000)} ${Math.round(p[2] * 1000)} ${drowning ? 1 : 0}`);
  }
  // (hazards, slice 3) fire (Fire): the server's `fire` frame kept. One
  // rule for both bodies: `heat` lines a few a second (HEAT_MS) while a
  // body is by a fire (HEAT_NEAR of its middle), aflame or oiled, or its
  // head in smoke; one more when it leaves; flags: 1 lying, 2 out of wind
  // (or locked: it would choke where the smoke is thick). The server chars,
  // catches, douses and chokes by them. `fireKnobs`: fire.reach_mm (how
  // near a fire E lights or heats), fire.thick_pm (the smoke a head chokes
  // in; its wind spent there too, wind.smoke_per_s).
  const fire = Fire.make();
  Fire.use(fire);
  const fireKnobs = { reach: 1.5, thick: Fire.THICK, burnsAt: 300 };
  const HEAT_MS = 250, HEAT_NEAR = 3, heatSent = new Map();
  const headOf = (p, down) => [p[0], p[1] + (down ? 0.3 : 1.6), p[2]];
  // what the fire does to a body at p this frame: { by (a fire near), afire
  // (aflame or oiled), aflame, smoke (at its head, 0..1) }
  function fireOn(id, p, down) {
    const b = Place.current();
    const aflame = Fire.aflame(fire, id);
    return {
      by: Fire.near(fire, b, [p[0], p[1] + 0.8, p[2]], HEAT_NEAR) !== null, aflame: aflame !== 0,
      afire: aflame !== 0 || Fire.oiled(fire, id), smoke: Fire.smokeAt(fire, b, headOf(p, down)),
    };
  }
  function sendHeat(id, p, w, down0, locked, now) {
    if (!net || staleClone(id)) return;
    // (slice 2: lying is Down's too, and rolling, flag 4, puts it out sooner: `fire.roll_pm`)
    const d = downOf(id), down = !!down0 || Down.lying(d), rolls = Down.rolling(d) ? 4 : 0;
    const on = fireOn(id, p, down), was = heatSent.get(id);
    const line = (flags) => net.send(`heat ${id} ${Math.round(p[0] * 1000)} ${Math.round(p[1] * 1000)} ${Math.round(p[2] * 1000)} ${flags}`);
    // (weather, slice 2: and while it carries a flame in the rain, which may put it out)
    if (!on.by && !on.afire && on.smoke <= 0 && !(rain.share > 0 && carriesLight(id))) {
      if (was) { heatSent.delete(id); line(down ? 1 : 0); }
      return;
    }
    if (was && now - was.at < HEAT_MS) return;
    heatSent.set(id, { at: now });
    line((down ? 1 : 0) | (w.wind <= 0 || locked ? 2 : 0) | rolls);
  }
  // (solid bodies, slice 4) A body's poise, for the server's balance
  // (push::balance_mm_s): `poise <id> <grip> <flags>`, the grip under its
  // feet (footingAt's, per mille in steps of 50) and what it is busy at (1
  // mid-swing: its wind-up, hold or blow; 2 mid-step; 4 mid-dash; 8
  // crouched), on each change, at most every POISE_MS. One rule for every
  // body this page drives. o: { swing (its swing or null), dash, low }.
  const poiseSent = new Map(), POISE_MS = 100, POISE_STEP = 0.5; // (m/s: moving faster is mid-step, a guess)
  function tellPoise(id, p, o, now) {
    if (!net || staleClone(id)) return;
    const was = poiseSent.get(id);
    const dt = was ? (now - was.t) / 1000 : 0, speed = was && dt > 0 ? Math.hypot(p[0] - was.p[0], p[2] - was.p[2]) / dt : 0;
    const stage = o.swing ? Attack.phase(o.swing, now).stage : null;
    const grip = Math.round(Math.max(0, Math.min(1, footingAt(p).grip)) * 20) * 50;
    const flags = (stage === "windup" || stage === "hold" || stage === "active" ? 1 : 0) | (speed > POISE_STEP ? 2 : 0) | (o.dash ? 4 : 0) | (o.low ? 8 : 0);
    const next = { ...(was || { grip: -1, flags: -1, at: -Infinity }), p: p.slice(), t: now };
    poiseSent.set(id, next);
    if ((next.grip === grip && next.flags === flags) || now - next.at < POISE_MS) return;
    if (net.send(`poise ${id} ${grip} ${flags}`)) Object.assign(next, { grip, flags, at: now });
  }
  // The flames the page adds to the fire frame's (Fire.points' `extra`):
  // a lit thing at its tip wherever it is drawn (a hand, a sconce, the
  // floor), a hot weapon's tip glowing, a body aflame up its height. From
  // this frame's bodies (drawn id → its item: `itemOfDrawn`).
  const fireExtra = [];
  let firePoints = null;
  function itemOfDrawn(id) {
    const held = (key) => { const e = holds && holds.get(key); return e ? e : null; };
    if (id === SWORD) return held(`${PLAYER}:1`);
    if (id === PLAYER_OFF) return held(`${PLAYER}:0`);
    if (id === CLONE_SWORD) return held(`${CLONE}:1`);
    if (id === CLONE_OFF) return held(`${CLONE}:0`);
    for (const n of npcs.values()) if (id === n.draw.sword || id === n.draw.off) return held(`${n.id}:${id === n.draw.sword ? 1 : 0}`); // (deathmatch, slice 2)
    for (let p = Rack.FIRE_FIRST; p < Rack.COUNT; p++) if (Rack.bodyOf(p) === id) return rack.get(p) || null; // (and the third row's)
    const it = floorItem && floorItem.get(id);
    return it !== undefined && it !== null ? { item: typeof it === "object" ? it.item : it, weapon: null } : null;
  }
  let flameLights = []; // (weather and light, slice L2: this frame's, FireLight.gather)
  // (Shellshock) The muzzle flashes: each shot's burst of light a little
  // ahead of the muzzle, for Gun.FLASH_MS (and drawn at least once, however
  // slow the frames), its strength by the round's energy; a shell's pellets
  // (or one volley) one flash. Lit as a flame is (FireLight's "muzzle"):
  // the place, the bodies and the fog around it. The player's own at
  // OWN_FLASH of its strength: in fog a flash at the eye lights all the air
  // seen, a white-out each shot.
  const flashes = [], OWN_FLASH = 0.2;
  // (modern guns: what a bolt or the beam sears glows and smoulders a while
  // where it met, a body or the place: { p, born, ms, much })
  const embers = [], EMBERS_MOST = 160;
  function searAt(p, n = 3, ms = 2600) {
    if (!p) return;
    const now = performance.now();
    for (let i = 0; i < n; i++) {
      const j = n > 1 ? 0.04 : 0;
      embers.push({ p: [p[0] + j * Math.sin(i * 2.1), p[1] + j * Math.cos(i * 1.7), p[2] + j * Math.cos(i * 2.9)], born: now, ms: ms * (0.7 + 0.3 * ((i * 7) % 5) / 4), much: 1 });
    }
    while (embers.length > EMBERS_MOST) embers.shift();
  }
  // (Ed: energy hits make gibs that glow) What a bolt or the beam tore from
  // a body flies off as hot chunks, white-hot, cooling through orange and
  // red to char (Gun's ember debris), with plasma sparks of its colour.
  function searedGibs(at, d, torn, f) {
    if (HEADLESS || !at) return;
    const n = Math.min(24, 3 + Math.round(torn / 6)), back = d.map((c) => -c * 0.4);
    const ground = Place.groundAt(Place.current(), at[0], at[2], at[1], 0), floor = ground === null || ground === undefined ? -Infinity : ground + 0.02;
    Gun.throwDebris(debris, "ember", at, d.map((c, i) => c * 0.6 + back[i] * 0.2 + (i === 1 ? 0.3 : 0)), n, 3.5, 0.9, floor);
    const rgb = f && f.beam ? Gun.BEAM_RGB : f && (f.over || f.weapon === "overcharge") ? Gun.OVER_RGB : Gun.BOLT_RGB;
    Gun.throwDebris(debris, PLASMA_SPARK_KIND(rgb), at, back, 10 + n, 4, 1.2);
  }
  // The beam's tunnel: the faces round where it cut through are burnt, in
  // four rays out from its way at `p` (along `d`), as far as `reach` m.
  function searRound(p, d, reach = 0.7) {
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const a = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]], al = Math.hypot(...a) || 1;
    const u = a.map((c) => c / al), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (const r of [u, w, u.map((c) => -c), w.map((c) => -c)]) {
      const m = Bow.meets(p, p.map((c, i) => c + r[i] * reach));
      if (!m || m.block === null || m.block === undefined || m.block < 0) continue;
      const ax = Math.abs(m.normal[0]) > 0.5 ? 0 : Math.abs(m.normal[1]) > 0.5 ? 1 : 2;
      Paint.hole(paint, m.block, 2 * ax + (m.normal[ax] < 0 ? 1 : 0), m.at, 2);
      searAt(m.at, 1);
    }
  }
  let flashSeq = 0;
  function muzzleFlash(from, v, kg, now, own) {
    const sp = Math.hypot(v[0], v[1], v[2]) || 1, p = from.map((c, i) => c + (v[i] / sp) * 0.1);
    const much = Math.min(1, 0.45 + (0.5 * (kg || 0.008) * sp * sp) / 4000) * (own ? OWN_FLASH : 1);
    const near = flashes.find((f) => now - f.born < 30 && Math.hypot(f.p[0] - p[0], f.p[1] - p[1], f.p[2] - p[2]) < 0.4);
    if (near) { near.much = Math.max(near.much, much); return; }
    flashes.push({ p, much, born: now, shown: false, key: `m${++flashSeq}` });
  }
  window.duelFlash = (from, v, kg, own) => muzzleFlash(from, v || [0, 0, 400], kg || 0.008, performance.now(), own); // (browser checks: a flash there)
  // (the hub at night) a place with more lamps than lights (the Tower's
  // city: ~150) lights and draws only those nearest the eye: the renderer
  // takes the FLAMES_MAX brightest of FireLight's MOST, which kept the first
  // in the plan's order, not the near ones
  // (Ed 2026-12-18: "the lighting in windows and in other contexts is
  // visible from much further away"; then: "visible for about as large an
  // area as the main hub... the distance from the vault to the canalside
  // arch-gate", ~90 m, ~75 lamps) Those behind the eye past their own reach
  // light nothing seen and are left out. Within LAMPS_WHOLE m each lamp is
  // its own light; past it lamps are gathered by cells (LAMPS_CELL m, twice
  // that past LAMPS_FAR m), each cell one light at its lamps' middle,
  // as strong as all of them and reaching over the cell (n, reach, no
  // shadow, no flame of its own drawn); candles past CANDLES_FAR m are left
  // out: the renderer's 32 then cover the
  // whole tract. A brazier counts as half as far. Worked out again when the
  // eye moves 2 m or turns 0.2 rad.
  const LAMPS_NEAR = 40, LAMPS_REACH = 160, LAMPS_WHOLE = 14, LAMPS_CELL = 14, LAMPS_FAR = 40, CANDLES_FAR = 24; // lamps, m
  let nearOf = { list: null, at: null, yaw: 0, out: [] };
  function nearLamps(list, eye, yaw = 0) {
    if (!eye || list.length <= LAMPS_NEAR) return list;
    if (nearOf.list === list && nearOf.at && Math.hypot(eye[0] - nearOf.at[0], eye[1] - nearOf.at[1], eye[2] - nearOf.at[2]) < 2 && Math.abs(wrap(yaw - nearOf.yaw)) < 0.2) return nearOf.out;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), scored = [], cells = new Map();
    for (const l of list) {
      const dx = l.p[0] - eye[0], dz = l.p[2] - eye[2], d2 = dx * dx + (l.p[1] - eye[1]) ** 2 + dz * dz;
      if (d2 > LAMPS_REACH * LAMPS_REACH) continue;
      const reach = l.kind === "brazier" ? FireLight.BRAZIER.reach : 12;
      if (dx * fx + dz * fz < -reach && d2 > reach * reach) continue; // (behind, its pool too)
      const d = Math.sqrt(d2);
      if (l.kind === "candle" && d > CANDLES_FAR) continue; // (an indoor lamp or a hearth: a small pool, behind walls from out here)
      if (d <= LAMPS_WHOLE || l.kind !== "lamp") { scored.push({ l, s: l.kind === "brazier" ? d2 / 4 : d2 }); continue; }
      const size = d > LAMPS_FAR ? 2 * LAMPS_CELL : LAMPS_CELL;
      const key = `${size}:${Math.floor(l.p[0] / size)}:${Math.floor(l.p[1] / size)}:${Math.floor(l.p[2] / size)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { lamps: [], size }));
      c.lamps.push(l);
    }
    for (const [key, c] of cells) {
      if (c.lamps.length === 1) { const l = c.lamps[0]; scored.push({ l, s: (l.p[0] - eye[0]) ** 2 + (l.p[1] - eye[1]) ** 2 + (l.p[2] - eye[2]) ** 2 }); continue; }
      const p = [0, 0, 0];
      for (const l of c.lamps) for (let k = 0; k < 3; k++) p[k] += l.p[k] / c.lamps.length;
      let spread = 0;
      for (const l of c.lamps) spread = Math.max(spread, Math.hypot(l.p[0] - p[0], l.p[2] - p[2]));
      const g = { name: `cell:${key}`, p, out: [0, 0], kind: "lamp", n: c.lamps.length, reach: FireLight.LAMP.reach + spread, cell: true };
      scored.push({ l: g, s: (p[0] - eye[0]) ** 2 + (p[1] - eye[1]) ** 2 + (p[2] - eye[2]) ** 2 });
    }
    const out = scored.sort((a, b) => a.s - b.s).slice(0, LAMPS_NEAR).map((e) => e.l);
    nearOf = { list, at: eye.slice(), yaw, out };
    return out;
  }
  window.duelLamps = () => nearOf.out.map((l) => ({ name: l.name, n: l.n || 1, d: nearOf.at ? Math.round(Math.hypot(l.p[0] - nearOf.at[0], l.p[2] - nearOf.at[2])) : null })); // (for the checks: the lamps lighting now)
  // (the wheel at night, Ed 2026-12-19) fireflies: each `fireflies-*`
  // anchor a cloud of FIREFLIES small yellow-green glows (x y z, the
  // cloud's radius (mm) as its yaw) wandering slowly and blinking, drawn
  // within FIREFLY_SEEN m of the eye; no light of their own
  const FIREFLIES = 18, FIREFLY_SEEN = 60;
  const fireflyClouds = new WeakMap();
  function fireflies(b, eye, t, share) {
    if (!b || !b.anchors || !eye) return;
    let clouds = fireflyClouds.get(b);
    if (!clouds) {
      clouds = [];
      for (const [name, a] of b.anchors) if (name.startsWith("fireflies-")) clouds.push({ p: [a[0] / 1000, a[1] / 1000, a[2] / 1000], r: Math.max(1, a[3] / 1000) });
      fireflyClouds.set(b, clouds);
    }
    clouds.forEach((c, ci) => {
      if (Math.hypot(c.p[0] - eye[0], c.p[1] - eye[1], c.p[2] - eye[2]) > FIREFLY_SEEN + c.r) return;
      for (let i = 0; i < FIREFLIES; i++) {
        const s = ci * 97 + i * 13.7, w = 0.05 + 0.04 * Math.sin(s * 1.3);
        const x = c.p[0] + c.r * (0.6 * Math.sin(t * w + s) + 0.3 * Math.sin(t * w * 2.3 + s * 2.1));
        const z = c.p[2] + c.r * (0.6 * Math.cos(t * w * 1.1 + s * 1.7) + 0.3 * Math.sin(t * w * 1.9 + s * 0.6));
        const y = c.p[1] + 1.6 * Math.sin(t * w * 3.1 + s * 0.9) + 0.5 * Math.sin(t * 0.7 + s);
        const blink = Math.max(0, Math.sin(t * (0.9 + 0.5 * Math.sin(s)) + s * 3.3));
        if (blink < 0.05) continue;
        fireExtra.push({ p: [x, y, z], size: 0.16, firefly: true, shade: blink * share });
      }
    });
  }
  const BRAZIER_FIRE = [[0, 0, 0.42], [0.38, 0.1, 0.3], [-0.34, 0.2, 0.3], [0.1, -0.38, 0.3], [-0.12, -0.32, 0.26]];
  function fireFrame(bodies, eye, now, light) {
    fireExtra.length = 0;
    litDrawn.length = 0; // (the sound pass, slice 5: the small flames heard)
    if (fire.items.size) for (const b of bodies) {
      const e = itemOfDrawn(b.id);
      if (!e || e.item === undefined || e.item === null) continue;
      const lit = Fire.itemLit(fire, e.item), hot = Fire.itemHot(fire, e.item);
      if (!lit && hot < fireKnobs.burnsAt) continue;
      const row = e.weapon && arms ? arms.weapons[e.weapon] : null, len = row ? Weapons.lengthOf(row) / 1000 : 0.4, m = b.bones;
      const tip = [m[12] + m[4] * len, m[13] + m[5] * len, m[14] + m[6] * len];
      fireExtra.push({ p: tip, size: lit ? 0.22 : 0.06, light: lit ? "torch" : "hot", skip: b.id }); // (L2: and its light, FireLight)
      litDrawn.push({ id: b.id, p: tip, lit });
    }
    for (const [id, pos, down] of [[PLAYER, player.p, playerPose.down], ...Array.from(npcs.values(), (n) => [n.id, n.state.pos, n.pose.down])]) {
      const bits = Fire.aflame(fire, id);
      if (!bits || !pos) continue;
      let n = 0;
      for (let k = bits; k; k &= k - 1) n++;
      const tall = down ? 0.3 : 1.7, count = Math.min(6, 1 + (n >> 1));
      for (let i = 0; i < count; i++) fireExtra.push({ p: [pos[0] + 0.15 * Math.sin(i * 2.3), pos[1] + 0.1 + (tall * (i + 0.5)) / count, pos[2] + 0.15 * Math.cos(i * 2.3)], size: 0.3, light: "body", by: id, skip: [id, SHELL + id] });
    }
    // (weather, slice 7) the oil aflame on the grid: a flame each 200 mm
    // square, heard as a body's flames are, and lit as one body's (its
    // first two flames: FireLight's one light a body)
    const oilFlames = grid ? Grid.flamesOf(grid) : [];
    for (let i = 0; i < oilFlames.length; i++) {
      const f = oilFlames[i], p = [(f[0] + f[3]) / 2000, f[4] / 1000 + 0.08, (f[2] + f[5]) / 2000];
      fireExtra.push({ p, size: 0.32, light: i < 2 ? "body" : undefined, by: "oil" });
      if (i % 4 === 0 && litDrawn.length < 12) litDrawn.push({ id: `oil${i}`, p, lit: true });
    }
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i], age = now - f.born;
      const ms = f.ms || Gun.FLASH_MS; // (modern guns, slice 3: a burst's flash is long and wide)
      if (f.shown && age > ms || age > 1000 + ms) { flashes.splice(i, 1); continue; }
      f.shown = true;
      const fade = Math.max(0.4, 1 - Math.max(0, age) / ms);
      fireExtra.push({ p: f.p, size: f.size ? f.size * (0.35 + 0.65 * fade) : (f.ms ? 0.5 : 0.05) + 0.07 * f.much * fade, light: "muzzle", much: f.much * fade, key: f.key }); // (a hand grenade's: its own fireball, Ed 2026-12-18)
    }
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i], age = now - e.born;
      if (age > e.ms || age < -1000) { embers.splice(i, 1); continue; }
      const fade = 1 - age / e.ms;
      fireExtra.push({ p: e.p, size: 0.02 + 0.07 * fade * fade, by: "sear" });
    }
    plasmaLights(fireExtra); // (modern guns: the bolts in flight light the place)
    const b = Place.current();
    // (weather and light, slice L2) the place's lamps (the ring's torches in
    // their sconces), lit by the hour: drawn as a carried torch is, and heard
    const lamps = nearLamps(FireLight.lamps(b), eye, input.yaw), share = FireLight.lampShare(light);
    for (const l of lamps) if (l.kind === "brazier") for (const [ox, oz, sz] of BRAZIER_FIRE) fireExtra.push({ p: [l.p[0] + ox, l.p[1] - 0.45, l.p[2] + oz], size: sz * (0.6 + 0.4 * share) }); // (the precinct's fire bowls: a heap of flames, day and night)
    if (share > 0) for (const l of lamps) {
      if (l.kind !== "lamp" || l.cell) continue; // (a cell of far lamps: their own flames not drawn, too far to see)
      fireExtra.push({ p: [l.p[0], l.p[1] - 0.1, l.p[2]], size: 0.22 * share });
      if (share > 0.5) litDrawn.push({ id: l.name, p: l.p, lit: true });
    }
    for (const w of FireLight.wicks(b)) fireExtra.push({ p: w.p, size: 0.022 }); // (yard light: each votive's own small flame; its bank's light is FireLight's)
    if (share > 0.15) fireflies(b, eye, now / 1000, share); // (the wheel at night, Ed 2026-12-19: fireflies over the garden and the groves)
    flameLights = FireLight.gather(fire, b, now / 1000, fireExtra, lamps, share, Math.min(1, gale.speed / 16)); // (weather, slice 4: guttering in the wind)
    if (HEADLESS) return null; // (perf 1: the flames' light only; their shapes and smoke are seen)
    firePoints = Fire.points(fire, b, now / 1000, fireExtra, firePoints, gale.speed > 0.3 ? (p) => Gale.flameLean(gale, Gale.keep(gale, skyMap, p)) : null); // (slice 4: leaning downwind, less in shelter)
    return { flames: firePoints.flames, smoke: firePoints.smoke, glows: firePoints.glows, tint: eye ? Fire.tint(fire, b, eye) : null };
  }
  // E by a fire: light the torch in a hand, an arrow on the bow, or heat
  // the weapon held (`light 1 <hand>`; the server says whether it was in
  // reach): what is offered, { text, hand } or null
  function lightOffer() {
    if (!holds || !arms) return null;
    const b = Place.current();
    const d = Fire.near(fire, b, [player.p[0], player.p[1] + 1.2, player.p[2]], fireKnobs.reach);
    if (d === null) return null;
    const r = holds.get(`${PLAYER}:1`), l = holds.get(`${PLAYER}:0`);
    const torch = [r, l].find((e) => e && e.weapon === "torch" && !Fire.itemLit(fire, e.item));
    if (torch) return { text: "hold E: light the torch", hand: torch === r ? 1 : 0, d };
    if ([r, l].some((e) => e && e.weapon === "bow")) return { text: "hold E: light an arrow (drawn)", hand: r && r.weapon === "bow" ? 1 : 0, d };
    const blade = [r, l].find((e) => e && e.weapon !== "torch" && e.weapon !== "oil-pot" && e.weapon !== "gloves" && arms.weapons[e.weapon] && !/shield|buckler/.test(e.weapon));
    if (blade && Fire.itemHot(fire, blade.item) < fireKnobs.burnsAt) return { text: `hold E: heat the ${Rack.name(blade.weapon)}`, hand: blade === r ? 1 : 0, d };
    return null;
  }
  // what the fire has a body doing, for its wind (Wind.step: smoky, its
  // head in thick smoke; aflame)
  function fireWind(id, p, down) {
    if (!p) return { smoky: false, aflame: false };
    const on = fireOn(id, p, down);
    return { smoky: on.smoke >= fireKnobs.thick, aflame: on.aflame };
  }
  function kindleAid() {
    // (the test aid) the block the player faces within 2 m at its chest,
    // else the one under its feet
    const b = Place.current();
    if (!b || !net) return;
    const cp = Math.cos(input.pitch), dir = [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    const eye = [player.p[0], player.p[1] + 1.5, player.p[2]];
    const hit = Place.segment(b, eye, [eye[0] + dir[0] * 2.5, eye[1] + dir[1] * 2.5, eye[2] + dir[2] * 2.5]);
    const under = hit ? null : Place.segment(b, [player.p[0], player.p[1] + 0.1, player.p[2]], [player.p[0], player.p[1] - 0.5, player.p[2]]);
    const at = hit || under;
    if (at && at.block !== undefined && at.block !== null) net.send(`kindle ${at.block}`);
  }
  // (weather, slice 1) the grid's test aid: `water.pour_l` litres poured
  // where the player looks (within 8 m, a little back toward it off what it
  // meets), else 1.5 m ahead of its feet
  // (weather, slice 7) `kind`: 1 blood, 4 oil (a tenth of the water's litres, at least 1)
  function pourAid(kind = 0) {
    const b = Place.current();
    if (!b || !net) return;
    const cp = Math.cos(input.pitch), dir = [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    const eye = [player.p[0], player.p[1] + 1.5, player.p[2]];
    const hit = Place.segment(b, eye, [eye[0] + dir[0] * 8, eye[1] + dir[1] * 8, eye[2] + dir[2] * 8]);
    const flat = Math.hypot(dir[0], dir[2]) || 1;
    const at = hit ? hit.at.map((v, i) => v - dir[i] * 0.15) : [player.p[0] + (dir[0] / flat) * 1.5, player.p[1] + 0.3, player.p[2] + (dir[2] / flat) * 1.5];
    if (kind === 255) { const g = Place.groundAt(b, at[0], at[2], at[1] + 0.3); if (g !== null && g !== undefined) at[1] = g; } // (lit on the floor there)
    const litres = kind === 255 ? 0 : kind ? Math.max(1, Math.round(gridKnobs.pour / 10)) : Math.max(1, gridKnobs.pour); // (255: light the oil there)
    net.send(`pour ${Math.round(at[0] * 1000)} ${Math.round(at[1] * 1000)} ${Math.round(at[2] * 1000)} ${litres}${kind ? ` ${kind}` : ""}`);
    if (kind !== 255) noiseAt("splash", at, undefined, 0, 1, { what: "item", mass: 40, speed: 3 });
  }
  // (hazards, slice 4) the mechanisms (Mech): the server's `mech` frame
  // kept (`mechMsg` at `mechAt`, put on the place again whenever it
  // changes) and moved on every frame by the same rule (mechFrame): the
  // place made so for both bodies (one rule: the player's Move and the
  // clone's Nav.stepBody meet the blocks where they are), a body on the
  // rising lift carried, `caught` and `plate` lines sent for either body,
  // the clone's map told where a part started or stopped. Each part drawn
  // by itself where it is (Render.setMoving; its mesh built again when its
  // blocks change: mechMeshes).
  let mech = null, mechMsg = null, mechAt = 0, mechDirty = true;
  const mechModels = [];
  Place.listen((b) => {
    mech = b.mechBlocks ? Mech.make(b) : null;
    if (mech && mechMsg) Mech.set(mech, mechMsg, mechAt);
    if (mech) Object.assign(mech.knobs, mechKnobs);
    mechDirty = true;
  });
  const mechKnobs = { ...Mech.DEFAULTS };
  // each mechanism's part drawn by itself (a part come loose is the place's)
  function mechMeshes(ids) {
    const b = Place.current();
    if (!mech || !b || mech.b !== b) return;
    const list = [];
    b.plan.mechs.forEach((d, i) => {
      if (ids && !ids.has(i)) return;
      const key = `mech${i}`;
      if (b.mechLoose[i]) { list.push({ key, mesh: { key, pos: new Float32Array(0), uv: new Uint16Array(0), info: new Uint8Array(0), index: new Uint32Array(0), faces: 0 }, model: null }); return; }
      const blocks = new Set(b.mechBlocks[i].filter((id) => b.level[id] < Place.GONE));
      mech.meshed[i] = mech.raised[i];
      list.push({ key, mesh: blocks.size ? Place.mesh(b, { only: blocks, whole: true })[0] || null : null, model: Mech.model(mech, i, performance.now()) });
    });
    // (the others kept as they were)
    const keep = ids ? b.plan.mechs.map((d, i) => i).filter((i) => !ids.has(i)).map((i) => ({ key: `mech${i}` })) : [];
    Render.setMoving(renderer, list.concat(keep));
  }
  // (the place's changes) a mechanism whose blocks changed drawn again; a
  // hung thing cut down or a block of it knocked out comes loose: the
  // place's, drawn in its chunks, swinging no more
  function mechChanged(changes) {
    const b = Place.current();
    if (!mech || !b || mech.b !== b) return null;
    const touched = new Set(), loose = new Set();
    for (const c of changes) {
      const i = b.mechOf[c.id];
      if (i < 0) continue;
      touched.add(i);
      if (!b.mechLoose[i] && b.plan.mechs[i].kind === "swing" && (c.level >= Place.GONE || c.drop !== 0)) loose.add(i);
    }
    const keys = new Set();
    for (const i of loose) {
      b.mechLoose[i] = 1;
      for (const id of b.mechBlocks[i]) keys.add(Place.chunkKey(b, id));
    }
    if (touched.size) mechMeshes(touched);
    return keys;
  }
  // This frame's mechanisms (Mech.step) for both bodies, and what they send.
  function mechFrame(now) {
    const b = Place.current();
    if (!mech || !b || mech.b !== b || !b.plan.mechs.length) return;
    if (mechDirty) { mechDirty = false; mechMeshes(null); }
    const stuck = (id) => { const s = stuckBy.get(id); return s ? { block: s.block, hand: s.hand } : null; };
    const bodies = [{ id: PLAYER, p: player.p, hull: HULL, height: Move.C.HEIGHT, stuck: stuck(PLAYER) }];
    for (const n of npcs.values()) if (sets.has(n.id) && n.state.pos) bodies.push({ id: n.id, p: n.state.pos, hull: HULL, height: Move.C.HEIGHT, stuck: stuck(n.id) });
    const r = Mech.step(mech, now, bodies);
    if (nav) for (const a of r.touched) Nav.touch(nav, a[0], a[1], a[2], a[3]);
    // each part where it is now (the meshes as they were built)
    const list = [];
    b.plan.mechs.forEach((d, i) => {
      if (b.mechLoose[i]) return;
      mechModels[i] = Mech.model(mech, i, now, mechModels[i]);
      list.push({ key: `mech${i}`, model: mechModels[i] });
    });
    Render.setMoving(renderer, list);
    if (!net || !onServerPlace()) return;
    for (const c of r.caught) {
      if (staleClone(c.body)) continue;
      const pose = c.body === PLAYER ? Clone.target(playerPose, playerAngles, playerRoot, PLAYER).pose : Clone.target(cb.state, cb.angles, cb.root, cb.id).pose;
      const p = c.body === PLAYER ? player.p : cb.state.pos;
      if (!rig || !pose) continue;
      try { net.send(["caught", c.body, c.mech, c.block, c.what, ...Cut.poseWords({ ...pose, pos: p.slice() })].join(" ")); } catch (e) { console.warn("caught:", e.message); }
      caughtHeard(c, p, now); // (the sound pass, slice 6: a swinging weight or a dropped gate striking a body)
    }
    for (const pl of r.plates) if (!staleClone(pl.body)) net.send(`plate ${pl.body} ${pl.pos[0]} ${pl.pos[1]} ${pl.pos[2]}`);
  }
  // E at a mechanism (a lever, a door, the windlass, a hung thing) within
  // reach: what is offered, { use, text, d } or null (the server says
  // whether it was in reach: `use 1 <thing>`)
  function mechOffer() {
    const b = Place.current();
    if (!mech || !b || mech.b !== b || !onServerPlace()) return null;
    const o = Mech.offer(mech, player.p, performance.now());
    // (the ladder, slice 2: the bell only between bouts)
    if (o && !ladderEnded() && b.plan.uses[o.use] && b.plan.uses[o.use].action === "bell") return null;
    return o;
  }
  const cloneKnobs = { evade: true, range: 1.8 }; // clone.evade, clone.evade_range_mm
  // The clone's mind (Mind): `fighting` (P switches it; the arena starts
  // fighting and R keeps it), its memory, and its knobs (clone.light,
  // clone.heavy, clone.charged as shares; clone.pause_min_ms and
  // clone.pause_max_ms in ms; clone.walk_mm_s as `walk`, m/s standing; the
  // full charge time is strike.charge_ms, `charging`'s). Passive, the clone
  // is today's: Clone.step with `cloneKnobs`.
  // (wind.clone_rest and wind.clone_ready as cloneRest and cloneReady: when it rests)
  const mindKnobs = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 600, pauseMax: 1200, chargeMs: 900, walk: 2.8, cloneRest: Wind.DEFAULTS.clone_rest, cloneReady: Wind.DEFAULTS.clone_ready };
  // (a new mind waits a pause before its first attack: Mind.rested)
  let fighting = !MEADOW && !TOWER, modeNote = null; // (beasts, slice 1: the meadow never fights)
  // Its feet (Feet, stage 3E-1): the clever footwork over the plain mind,
  // on while clone.mind is (mindKnobs.mind, with clone.skill and
  // clone.bold_pm as skill and bold: none until the tuning frame tells
  // them, and until then the plain mind alone); made afresh with the mind
  // Its senses (Senses, stage 3E's fourth slice): what its eyes and ears
  // give it, a moment late; on with clone.senses (and clone.mind). Primed
  // (it knows where the player is, as if it walked in facing them) at the
  // start, on R, on P and when a new clone comes. `sensed`: the view it
  // last acted on; `cloneShow`: clone.show, the HUD line of what it believes.
  let cloneShow = false, playerRunning = false;
  // (stage 3E-3: the clone's guard, Ward: its memory, the level and side its
  // guard is raised to while the mind raises it, the parry knobs it times by)
  let parryWindowMs = 240, parryRestMs = 300;
  // (stage 3E-4: its wind and dash, Pace: its memory; clone.run_mm_s, its
  // run (m/s); whether it ran last frame, paid as a run by Wind.step)
  let cloneRunSpeed = 6;
  // Its gear (stage 3E-5: Gear, over Pace): its memory, clone.regear_ms, and
  // whether its swing running met the player's guard or a parry (a clash)
  let regearMs = 20000;
  const KIT_LINE_MS = 600; // ms a stow, draw or grip it sent is waited on before the next
  // Its stand (the armour stand, 6d slice 2: Dress, between Pace and Gear):
  // its memory; the wounds it had when this clone began (more since: it was
  // struck); when it and the player last sent a take at a stand (a `don:`
  // refusal is the later one's), and whether its own was refused
  // (the bow, slice 4: the clone and the bow, Archer, over Mend: its
  // memory; when it last looked for a blow on it; its own pace, m/s)
  // (throwing, slice 2: the clone throws, Thrower, over Archer: its memory)
  // (firearms, slice 4: the clone and the gun, Gunner, over Archer: its
  // memory, and its own recoil, Gun.shot's and Gun.settle's as the player's)
  window.duelGunner = () => ({ ...cb.gnr, last: cb.gunnerLast }); // (for the console and the browser checks)
  window.duelRig = () => ({ pouches: Object.fromEntries(pouches || []), offer: swapOffer && swapOffer.text, rounds: [...arrowsBy].filter(([, x]) => x.kind === "quiver").length, drawn: [...itemShown].filter(([k]) => k >= 910 && k < 922) }); // (the gun range, slice 2: browser checks)
  window.duelClone = () => ({ id: cb.id, hands: holds ? [holds.get(`${cb.id}:0`), holds.get(`${cb.id}:1`)] : null, pos: cb.state.pos.slice(), you: player.p.slice(), mode: cb.mode, fighting, chooser: chooser.open, gun: holds && arms ? (Gun.held(holds, arms, cb.id) || {}).weapon : null, mine: holds && arms ? (Gun.held(holds, arms, PLAYER) || {}).weapon : null, belief: cb.senses && cb.senses.belief ? cb.senses.belief.kind : null }); // (the gun range: browser checks)
  let playerDonAt = -Infinity;
  // The crouch (Crouch): the `crouch.*` knobs in natural units (the
  // defaults stand until the server sends them: crouch.drop_mm,
  // crouch.speed_mm_s, crouch.ms), the player's and the clone's records,
  // and the drop the clone's swings aim from (the one it crouches to)
  const crouchKnobs = { ...Crouch.DEFAULTS };
  let playerCrouch = Crouch.create();
  // The dash's duck: dash.drop_mm in metres (the default stands until the
  // server sends it), the player's dash drop this frame (Crouch.dashDrop)
  // and the drop the player is posed with, the larger of it and the
  // crouch's (Crouch.lower): the drawn body, the eye, the aim and the guard
  // all go by `playerLow`
  let dashDropM = Crouch.DASH_DROP, playerDashDrop = 0, playerLow = 0;
  // (the clone's test dash drop this frame, T: Crouch.dashFrame of its
  // `cloneState.dash`; and the dash order T gave this frame, Clone.step's)
  // Wind (Wind): the `wind.*` knobs (the defaults stand until the server
  // sends them), each body's store, the player's dashes and hops already
  // paid for (Wind.paid), the swing each fighter last paid for (Wind.swung)
  // and the player's last movement input (whether it runs)
  const windKnobs = { ...Wind.DEFAULTS };
  let playerWind = Wind.create();
  let playerPaid = { dashes: player.dashes, hops: player.hops }, playerSwingPaid = null, playerMoved = null;
  // (3C Task 7) each body's lung share as its caps last said (Wind.setLungs;
  // put back after a locked body's store is refilled), and body `id`'s
  // store, its strength now and what a strike line says of it (Wind.claim)
  const lungsOf = new Map([[PLAYER, 1000], [CLONE, 1000]]);
  // Blood, slice 1 (Stage): each body's blood left (the `blood` frame:
  // body → { pm, undead }), the stage lines, the pallor each body was last
  // shaded with, and when the last `pulse` went
  let bloodOf = new Map();
  // (blood, slice 3) pain and adrenaline (Pain), as the `pain` frame says
  const painState = Pain.create();
  // (blood, slice 4) retching and breath (Organs), as the `organs` frame says
  const organsState = Organs.create();
  const grapple = Grapple.state(); // (grappling, slice 1: the holds that stand, the server's)
  window.duelGrabs = () => grapple.grabs.slice(); // (a testing aid, read only)
  const retchingNow = (id, now) => Organs.retching(organsState, id, now, tuningValues);
  const painKnobs = () => Pain.knobs(tuningValues);
  const stageKnobs = { ...Stage.DEFAULTS };
  const paleShown = new Map([[PLAYER, 0], [CLONE, 0]]);
  let pulseAt = -Infinity;
  const PULSE_MS = 250;
  // (weather, slice 6) The cold (Cold): each body's chill as the server's
  // `warmth` frame says, its stages (shiver, tired, numb) and what they do
  // to its pace (slower, stumbling); coldFrame sends the `warm` line
  const coldState = Cold.make();
  const coldKnobs = { ...Cold.DEFAULTS };
  const coldShown = new Map([[PLAYER, 0], [CLONE, 0]]);
  const coldOf = (id, now) => Cold.stages(Cold.chill(coldState, id, now), coldKnobs);
  const coldPace = (id, now) => Cold.pace(coldState, id, coldOf(id, now), now, coldKnobs);
  // How deep into woozy body `id` is (0 fine or undead), and its pallor
  // in steps of PALE_STEP (a step reshades the body).
  const woozyOf = (id) => { const b = bloodOf.get(id); return b && !Pain.surging(painState, id, performance.now()) ? Stage.depth(b.pm, stageKnobs, b.undead) : 0; };
  // (creatures, slice 4) how slowed body `id` moves: its woozy depth, or
  // (an automaton) how far below its oil's slowing line it is, the deeper
  // (Creature.slowOf); used only for its pace, never its view or its wind
  const paceOf = (id) => Math.max(woozyOf(id), Creature.slowOf(kindOf(id), tuningValues, (bloodOf.get(id) || {}).pm));
  const PALE_STEP = 0.04;
  const paleOf = (id) => { const b = bloodOf.get(id); return b ? Math.round(Stage.pallor(b.pm) / PALE_STEP) * PALE_STEP : 0; };
  // A body's wind store from its lungs, lowered while woozy (Stage.lungs).
  // (weather, slice 6: and smaller while chilled, Cold.shrink)
  const setLungsOf = (id) => { const w = windOf(id); if (w) Cold.shrink(Wind.setLungs(w, Stage.lungs(lungsOf.get(id) ?? 1000, woozyOf(id)), windKnobs), coldOf(id, performance.now()), coldKnobs); };
  const windOf = (id) => (id === PLAYER ? playerWind : npcs.has(id) ? npcs.get(id).wind : null);
  const windStrength = (id, now) => { const w = windOf(id); return w ? Wind.strength(w, now, windKnobs) : 1; };
  // (stats and builds, slice 1) each standing body's figures and weight as
  // the server's figures frame last said ({ frame, muscle, fat, endurance,
  // speed, weight }); none known: the default body's. Its muscle is its
  // arm's push (Live.push), its endurance its wind (Wind.setEndurance),
  // its weight, speed and muscle its feet (Move.burden), and its swings'
  // timing follows its push (Weapons.setSwing, the server's swing_pm).
  let bodyFigures = new Map();
  // (creatures 1a) each body's kind and form as the server's kind frame
  // last said (Map body → { kind, form }); none: a male human. The seen
  // log and the report say "she" and "her" of a woman.
  let bodyKinds = new Map();
  const formOf = (id) => (bodyKinds.get(id) || { form: 0 }).form;
  // (creatures 1b) each body's kind (Creature's: 0 a human, 1 an orc), its
  // row, and the look a body of it is drawn with: its palette and scar over
  // `look` (Voxels.exposed's); a human's `look` as it is
  const kindOf = (id) => (bodyKinds.get(id) || { kind: 0 }).kind;
  // (creatures, slice 2) body `id`'s wounds' share of a man's drops, or
  // null for one that bleeds as a man does (Blood.emit)
  const oozeOf = (id) => Creature.oozeOf(kindOf(id), tuningValues, (bloodOf.get(id) || {}).pm);
  function kindLook(id, look) {
    const kind = kindOf(id), palette = Creature.palette(kind, Voxels.COLORS);
    // (slice 2: and whether the skin by its cuts reddens)
    // (slice 3: and the slots it draws glowing, the skeleton's core and eyes)
    // (creatures 6: and whether its shell is flush, shaded on its body)
    return palette ? { ...(look || {}), palette, scar: Creature.scar(kind), sore: Creature.row(kind).sore, glow: Creature.glow(kind), flush: !!Creature.row(kind).flush } : look;
  }
  // (creatures 1b) whether this clone's life has been named in the seen log
  // ("You face an orc."): once, when first seen; again after it dies
  let cloneNamed = false;
  // (the HUD pass, 2026-12-16) The bottom bar (Bar): the run and your
  // figures (the owner, 2026-11-19, had them as a debugging line; 2026-12-16
  // gathered into the bar with the rung), what is in your hands (a gun's
  // rounds and magazines), what hangs on you to draw, and the belt.
  // Drawn by barFrame.
  const barDom = Bar.mount();
  let barAt = -Infinity, barUp = true, barRun = null, barInset = 0, barPatch = null, barBody = null, barBodyAt = -Infinity, barProj = { key: null, p: null };
  window.duelBar = (patch) => { barPatch = patch || null; barAt = -Infinity; }; // (browser checks: fields laid over the bar's view)
  const showStats = () => { barAt = -Infinity; };
  const muscleOf = (id) => { const f = bodyFigures.get(id); return f ? f.muscle : 1000; };
  // (stats and builds, slice 2) Choosing a body: at a fresh arena's first
  // connect (the server answers `life 0`) and after R (a fresh start: from a
  // death, "press R"), the new-game screens (Chooser: title, body, kit,
  // start) until Start sends the body (`choose <name>`) and its kit. Meanwhile the player is locked and the
  // clone holds still and orders nothing (its `fighting` held, given back
  // with a fresh mind on the pick). A reconnect into a life in progress is
  // answered `life 1` and asks nothing.
  // (stats and builds, slice 3) Growth through use: what each body does
  // that the server cannot see, tallied here and reported every
  // GROW_EVERY_MS (`grow <body> <wind> <full_ms> <run_mm> <dashes>`): wind
  // spent, time held at full charge, distance run and dashes made while
  // the other body lives (Growth.tally). The server grows the figures
  // (only in a life) and sends them back in the figures frame; muscle it
  // grows itself, from blows.
  const GROW_EVERY_MS = 2000;
  const efforts = new Map([[PLAYER, Growth.create()], [CLONE, Growth.create()]]);
  let growSentAt = 0;
  // (body cosmetics) the look this browser chose (Groom's code), kept
  const LOOK_KEY = "clash.look";
  const storedLook = () => { try { const v = window.localStorage.getItem(LOOK_KEY); return v !== null && /^\d+$/.test(v) ? Number(v) : null; } catch { return null; } };
  const chooser = Chooser.create();
  chooser.range = RANGE; // (the gun range: its gun kits, its title)
  chooser.meadow = MEADOW; // (beasts, slice 1: its title)
  chooser.tower = TOWER; // (the tower greybox: its title)
  try { chooser.name = (Dm.load(window.localStorage) || {}).name || ""; } catch { /* (no storage) */ } // (deathmatch, slice 3: the name kept)
  let chooserFighting = null;
  function openChooser() {
    if (chooser.open) return;
    chooserFighting = fighting;
    fighting = false;
    Chooser.setOpen(chooser, true, origins || null);
    // (the Tower's world: New Game's `/?tower=1&new=1` goes straight to the body)
    if (((TOWER && NEW_GAME) || FROM_TOWN) && chooser.step === "title") { Chooser.key(chooser, "Enter"); Chooser.draw(chooser); }
    barUp = false; Bar.setShown(barDom, false); // (the new-game screens: the bar hides while they are open)
    Sound.ui("open"); // (the sound pass, slice 6)
    if (!Chooser.ready(chooser) && net && net.send("lineup")) chooser.asked = true;
  }
  function closeChooser(now) {
    if (!chooser.open) return;
    Chooser.setOpen(chooser, false);
    barUp = true; Bar.setShown(barDom, true);
    Sound.ui("close"); // (the sound pass, slice 6)
    fighting = MEADOW || TOWER ? false : chooserFighting === null ? true : chooserFighting; // (beasts, slice 1: the meadow's beasts never fight)
    pit.in = false; // (the Tower's world: back in the Pit's ring, the bout starts again)
    chooserFighting = null;
    cb.mind = Mind.rested(now, mindKnobs, Math.random);
    cb.feet = Feet.create();
    cb.sensesPrime = true;
  }
  window.duelChooserClose = () => closeChooser(performance.now()); // (modern guns, browser checks: a kit sent by hand, back to the fight)
  // (the new-game screens) Start: the body chosen (`choose <name>
  // [female]`), then its kit; nothing was sent before
  function startChosen() {
    // (deathmatch, slice 3: the match's page, with the choice kept for it)
    // (body cosmetics: the look chosen, kept by this browser and sent for its body)
    try { window.localStorage.setItem(LOOK_KEY, String(Chooser.lookCode(chooser))); } catch { /* (no storage) */ }
    if (chooser.dm) {
      const b = Chooser.chosen(chooser);
      if (!b) return;
      let kept = null;
      try { kept = Dm.load(window.localStorage); } catch { /* (no storage) */ }
      const name = chooser.name.trim() || (kept && kept.name) || Dm.randomName();
      // (shellshock: the guns-only match's kit kept beside the melee one's)
      // (shellshock's modern armour: and its armour, kept with its kit)
      const kits = chooser.guns ? { kit: (kept && kept.kit) ?? 4, gunsKit: chooser.kit, armour: Chooser.armourName(chooser) } : { kit: chooser.kit, gunsKit: kept && kept.gunsKit, armour: kept && kept.armour };
      try { Dm.save(window.localStorage, { body: b.name, form: b.form === 1 ? 1 : 0, ...kits, name }); } catch { /* (no storage: the defaults) */ }
      location.href = chooser.guns ? "/?dm=1&guns=1" : "/?dm=1";
      return;
    }
    const lines = Chooser.startLines(chooser);
    if (!lines.length) return;
    if (!(net && net.connected && net.connected())) { Panel.error(panel, "not connected: nothing was started"); return; }
    for (const line of lines) net.send(line);
    net.send(`look ${PLAYER} ${Chooser.lookCode(chooser)}`);
    closeChooser(performance.now());
    if (TOWER && (PIT_START || GALLERY_START)) pit.startDue = performance.now() + 1500; // (the Tower's world: then on to the Pit's rim)
    // (the weapon lab, slice 2: a page opened by the lab's "try it",
    // /?lab=<design>, puts the design in the player's right hand once)
    if (labAsked) { net.send(`lab ${labAsked} 1 1`); labAsked = null; }
  }
  let labAsked = (() => { const n = new URLSearchParams(location.search).get("lab"); return n && /^[A-Za-z0-9-]+$/.test(n) ? n : null; })();
  Chooser.mount(chooser, { onStart: startChosen });
  if (storedLook() !== null) chooser.groom = Groom.decode(storedLook()); // (body cosmetics: the look kept)
  try { const kept = Dm.load(window.localStorage); if (kept && kept.armour) Chooser.armourOf(chooser, kept.armour); } catch { /* (no storage) */ } // (shellshock's modern armour: the one kept)
  // (the ladder, slice 3) the terminal's panel: E at the terminal opens it
  // (mechUseFrame), Done spends (`spend <m> <e> <s>`, from where you stand)
  const terminal = Terminal.create();
  function openTerminal() {
    if (terminal.open) return;
    Terminal.setOpen(terminal, true);
    // (the sound pass, slice 6: the stone opened in the world; its panel's own)
    const at = terminalAt();
    if (at) noiseAt("terminal", at, undefined, PLAYER, 1, { stage: "open" });
    Sound.ui("open");
    Terminal.draw(terminal, bodyFigures.get(PLAYER));
    if (document.exitPointerLock) document.exitPointerLock();
    if (net) net.send("points");
  }
  // The Esc menu (Menu): the meta actions off the play keys. "Start again"
  // is the reset that R once was (the arena, the ladder's run, the range:
  // `reset`, the server's range_arm and packs with it); not in the
  // deathmatch, where the dead come back by themselves, dm.respawn_s after.
  const menu = Menu.create();
  let startAgainAsked = false;
  function menuItems(down) {
    const out = [];
    if (!DM) out.push({ id: "again", label: down ? "Start again" : "Start again (reset)", first: down });
    out.push({ id: "resume", label: "Resume", first: !down });
    return out;
  }
  function openMenu(down) {
    if (menu.open) return;
    Menu.setOpen(menu, true, menuItems(down), DM ? "In the match the dead come back by themselves. Hold K to give in: turn what you hold on yourself. 1-9 take what you carry into your hand, by the numbers at the lower right. The grenades' number readies one: hold a click to pull the pin, let go to throw it (down, you drop it where you lie)." : "R reloads a gun. E takes, puts and uses.");
    Input.setMenu(input, true);
    Sound.ui("open");
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }
  function closeMenu(relock) {
    if (!menu.open) return;
    Menu.setOpen(menu, false);
    Input.setMenu(input, false);
    Sound.ui("close");
    // (a click is a gesture the lock may be asked on; Escape is not)
    if (relock && !Input.over(input) && canvas.requestPointerLock) {
      try { const asked = canvas.requestPointerLock(); if (asked && typeof asked.catch === "function") asked.catch(() => {}); } catch { /* stay unlocked */ }
    }
  }
  // (`down`: the player dead or out, Start again first)
  function menuAsked(m, down) {
    if (chooser.open || terminal.open || input.panel) return;
    if (m === "toggle" && menu.open) closeMenu(false);
    else openMenu(down);
  }
  Menu.mount(menu, {
    onPick: (id) => {
      closeMenu(id === "resume");
      if (id === "again") startAgainAsked = true;
    },
  });
  window.duelMenu = () => ({ open: menu.open, items: menu.items.map((it) => it.id), sel: menu.sel, held: input.menuOpen, asked: input.menu });
  Terminal.mount(terminal, {
    onDone: (steps) => {
      tellStanceNow(performance.now());
      if (net) net.send(`spend ${steps.join(" ")}`);
      Terminal.setOpen(terminal, false);
    },
    onClose: () => Terminal.setOpen(terminal, false),
  });
  // (the readout and bodies, slice 5) the TAB paper doll: its screen
  // (Doll.create), the player's strap (taking armour off or putting it on:
  // Doll.strapFrame, `strapAsk` the drag's { what, target } until it is
  // done, stopped or refused), the lines a drag queued ({ line, at }), when
  // a strap line was last sent by each body (whose a refusal is), the
  // loose armour pieces (the floor frame's `shed`: item → piece), the
  // player's dressed set's version (the doll redrawn when it changes), and
  // the clone's shedding (its strap; the pieces it took off, until the
  // floor frame says so)
  const doll = Doll.create();
  const strapState = Doll.strapCreate();
  let strapAsk = null, dollQueue = [], playerStrapAt = -Infinity, shedBy = new Map(), dollSetVer = 0, dollDrawnAt = -Infinity;
  Doll.mount(doll, { onDrop: dollDrop, pictureOf: (item, weapon) => thingCells(item, weapon) }); // (TAB's tiles: each thing's own voxels, as the bar's)
  if (Sound.dock && doll.dom) Sound.dock(doll.dom.root); // (the owner, 2026-12-16: the sound and ui volumes on TAB, not on the game's screen)
  // (the sound project, slice 2) the strikes whose blows are heard once
  // what they did has arrived (awaitBlow, blowChanges, blowStruck,
  // blowsDue); the pieces' changes come before their strike's reply
  // (body → { changes, t }); the most of each body part seen (body:part →
  // SoundEvents.peakOf's, its state before a blow); each body's last cry
  // and effort (SoundEvents.voiceDue)
  const blowsHeard = [], earlyPieceChanges = new Map(), partPeaks = new Map(), voiceLast = new Map();
  // (slices 3 and 4) the clashes heard once their strike's reply is in
  // (clashHeard: { attacker, at, facts, t }); the deaths waiting for their
  // `death` row (body → { pos, aware, t }: deathsDue); the bodies whose
  // death has been voiced (never again until alive); when each body was
  // last in the air (a landing's step)
  const clashesHeard = [], deathsHeard = new Map(), deathVoiced = new Set(), airAt = new Map();
  // (the sound pass, slice 4) a body gone down, its fall waiting to be
  // heard as it meets the floor (body → { facts, t }: limpFrame, bodiesFrame)
  const fallsHeard = new Map();
  // (the sound project, extra layers; sound only, never noises: layersFrame)
  // the run of drops after a deep cut (SoundEvents.bleed), the lodged
  // blades waiting to come out (attacker → { swing, depth, bone, material,
  // pos, t }), each layer's rate limits (key → ms: SoundEvents.due), each
  // body's last yaw, posture, swing stage, dash and tip positions (for its
  // rustles and scrapes), the player's strain and heartbeat, the clone's
  // pleading, each body's laboured breathing, each body's last cry shapes
  const layers = {
    bleed: SoundEvents.bleed(), lodged: new Map(), last: new Map(), was: new Map(), tips: new Map(),
    strain: 0, heart: SoundEvents.heart(), plead: SoundEvents.plead(), breathing: new Map(), shapes: new Map(), muffle: 0, peak: 0, peaks: new Map(),
  };
  const AIR_MS = 120;
  let playerAirFrom = null;
  const windClaim = (id, now) => { const w = windOf(id); return w ? Wind.claim(w, now, windKnobs) : null; };
  // (a tired body's guard rises slower: guard.raise_ms stretched, as the
  // server credits it; a heavy guard slower still, before that stretch:
  // Guard.raiseMs by the heaviest guarding item, stage 3D-3)
  const raiseFor = (id, now) => Wind.raise(Guard.raiseMs(raiseMs, guardGrams(id), guardWeights.raiseG), windStrength(id, now), windKnobs);
  // Every hand whose item guards (Guard.hands: every held shield, else the
  // heaviest item's), and the heaviest of those items in grams
  // (Guard.grams; null: none known), for body `id`.
  const guardHands = (id) => Guard.hands(arms, holds, id);
  const guardGrams = (id) => Guard.grams(arms, holds, id);
  // (the force model, slice 4) The burden on body `id`'s feet: what both its
  // hands carry against the broadsword alone (Move.burden).
  // (items as matter, slice 3a-2: and the armour it wears, Weapons.armourBurden)
  const armourOn = (id) => ((armourBy.get(id) || []).flatMap(({ item }) => (itemCells.get(item) || { cells: [] }).cells));
  // (inventory, slice 4) what body `id` carries off its hands: stowed, on
  // its back, hung, in its pouches and in the pack it wears (and the pack
  // and quiver themselves), grams, at `gear.burden_pm` of that, as worn
  // armour. A thing with no weapon row weighs GEAR_G's grams.
  // (the carried slots: and what is in them; the rucksack heavier, the
  // parcel of dyed wool heavy. Past what its strength carries easily,
  // CARRY_G × its muscle, a load weighs in whole: overburdened)
  const GEAR_G = { roll: 60, quiver: 450, pack: 900, rucksack: 1900, parcel: 2500 };
  const CARRY_G = 14000;
  const carryG = (id) => CARRY_G * (bodyFigures.get(id) && Number(bodyFigures.get(id).muscle) > 0 ? Number(bodyFigures.get(id).muscle) / 1000 : 1);
  const gearGrams = (id) => {
    if (!arms) return 0;
    const things = [stowed.get(id), backs.get(id), ...(hung.get(id) || []), ...(pouches.get(id) || []), ...(carried.get(id) || [])];
    const pack = wornPack(id);
    if (pack !== null) things.push(...(packs.get(pack) || []));
    let sum = 0;
    for (const t of things) {
      if (!t || !t.weapon) continue;
      const g = arms.weapons[t.weapon] ? Weapons.itemGrams(arms, t.weapon, t.item) : null;
      sum += g === null ? GEAR_G[t.weapon] || 0 : g;
    }
    return sum;
  };
  const gearBurden = (id) => {
    const sum = gearGrams(id), easy = carryG(id), pm = Number.isFinite(tuningValues["gear.burden_pm"]) ? tuningValues["gear.burden_pm"] : 250;
    return (Math.min(sum, easy) * pm) / 1000 + Math.max(0, sum - easy);
  };
  // the words for body `id`'s load (the TAB inventory's): light, heavy, overburdened
  const loadWords = (id) => { const k = gearGrams(id) / carryG(id); return k > 1 ? "overburdened" : k > 0.7 ? "heavy" : "light"; };
  // (faster networking: worked out once a body a frame, not at each ask:
  // a suit of power armour's every voxel was walked several times a frame
  // for each bot, about a ninth of the bots' helper's time)
  const burdenMemo = new Map();
  // (and the armour's weight, walked voxel by voxel, at most every 250 ms a
  // body: a step's pace may lag a cut or a soaking by that much)
  const armourWeights = new Map();
  const armourWeight = (id) => {
    const now = performance.now(), kept = armourWeights.get(id);
    if (kept && now - kept.at < 250) return kept.w;
    const w = Weapons.armourBurden(armourOn(id), tuningValues, Rain.clothWeight(rain.bodies.get(id) || 0, rainKnobs));
    armourWeights.set(id, { at: now, w });
    return w;
  };
  const burdenOf0 = (id) => {
    const kept = burdenMemo.get(id);
    if (kept) return kept;
    const held = arms ? Weapons.carried(arms, holds, id) : null;
    const worn = armourWeight(id) + gearBurden(id); // (inventory, slice 4: and what it carries) (weather, slice 2: soaked cloth heavier)
    const b = Move.burden(held === null ? null : held + worn, arms ? Weapons.weight(arms, "broadsword") : null, bodyFigures.get(id));
    burdenMemo.set(id, b);
    return b;
  };
  // (blood, slice 3: a surging body steps quicker, Pain.pace)
  const burdenOf = (id) => {
    const b = burdenOf0(id), k = typeof painState === "undefined" ? 1 : Pain.pace(painState, id, performance.now(), painKnobs());
    return k === 1 ? b : { ...b, step: b.step * k };
  };
  // (blood, slice 3) the clone's aim shaken by its wear: its blow's height, m
  // (weather, slice 6: and a shiver shakes it, by the same share as the player's view)
  const cloneAimShake = (now) => { const w = Pain.wear(painState, cb.id, now, painKnobs()), c = coldOf(cb.id, now).shiver * coldKnobs.aimMrad / Pain.DEFAULTS.aimMrad; return w > 0 || c > 0 ? (Math.random() - 0.5) * 0.3 * Math.min(1, w + c) : 0; };
  // Whether body `id`'s swing (or press) of `hand` lowers its guard
  // (Guard.swingLowers: the server lowers it only for a guarding item's).
  const swingLowers = (id, hand) => Guard.swingLowers(arms, holds, id, hand, wears(id));
  // The hand a press of fighter `f` would swing with (Weapons.pressedHand).
  const pressedHand = (f, press) => Weapons.pressedHand(arms, holds, f.id, press, f.grasp);
  // The guard (Guard): guard.raise_ms in ms (the default stands until the
  // server sends it), and the player's and the clone's records
  let raiseMs = Guard.RAISE_MS;
  // guard.raise_g and guard.walk_g (grams, stage 3D-3: Guard.raiseMs and
  // Guard.walkPm), as the server's tuning frame sends them; until it has,
  // none (the weight slows neither)
  const guardWeights = Guard.weights();
  // parry.back_ms in ms: how long a parried fighter's knock-back takes
  // (Guard.parried; the default stands until the server sends it)
  let backMs = 400;
  // How long a stow or a draw takes (3D-4: `stow.move_ms`, ms, from the
  // tuning frame; until it comes, none) and the player's move in progress
  // (Attack.stowMove, or null): that hand neither swings nor guards
  // meanwhile, and its arm goes to the resting place and back
  let stowMs = 0, playerMove = null;
  // Stage 3E: a new clone a moment after the last one dies (Respawn): the
  // ask's state, and how long the dead clone lies first (`spawn.delay_ms`)
  const respawn = Respawn.create();
  let spawnDelayMs = 3000;
  // Q with both hands full (3D-4): the item a Q stowed and the step still
  // to come (Sheathe); lost with the page, so after a reload Q only grips
  const playerQ = Sheathe.create();
  let playerGuard = Guard.create(PLAYER);
  const allGuards = () => [playerGuard, ...Array.from(npcs.values(), (n) => n.guard)];
  // the swaps this socket sent and not yet answered, the player's and the
  // clone's, oldest first (Rack.swaps: a `swap:` error is the oldest's, a
  // `holds` frame showing a swap's item held answers it)
  const swaps = Rack.swaps();
  // the clone's floor swap asked for ({ id, at }: Bout.takeLine; id null
  // after a refusal), or null: none is asked again until it is answered,
  // refused, or SWAP_MS has passed
  let loadoutNote = null; // N's notice naming the clone's loadout on the HUD ({ text, since }: Hud.slot), or null
  // the hand whose button was pressed last: the reticle shows its swing
  // (3D-1 call 14), the right until one is
  let reticleHand = "right";
  let stanceSeen = false;
  let reopened = false; // the socket closed since the clone's last snapshot
  // What a body's damage does to its pose, one record per body (the player
  // and the clone alike): { id, pose (its pose state), caps (its latest
  // `caps` line as shown, { parts, caps }, or null: whole), limpAt (when
  // each part went limp, ms), downAt (when it went down, ms), aware (awake
  // to look about), legs and legsOf (what is left of its legs, Clone.legs,
  // and the cuttable entry they were counted from; not counted while
  // legsWait: true, R was pressed with a foot gone, so the server's voxels
  // putting it back are on their way (with both feet there R leaves the
  // count alone: no voxel frame need come, and none matters to the
  // posture); "voxels", they came and are counted once its set is remade),
  // settle (the player's, on a connect: its posture is put in place at once,
  // with no fall, when its caps and its legs from the current voxels are
  // known; until then it keeps the posture it has), brk (Rig.breakage: its
  // fully broken segments hang; the hinges are made with its voxels), skin
  // and rest (its skin and rest pose with the break bones, or null), hands
  // ([left, right]: whether each hand is on its body: at least half of its
  // part's voxels, against the most that part has been seen with on either
  // body, `handFull`: Hands.counts, Hands.there; both until its voxels say) }.
  const mortal = (id, pose) => ({
    id, pose, caps: null, limpAt: new Float64Array(16), downAt: 0, aware: true, legs: null, legsOf: null, legsWait: false,
    settle: false, brk: Rig.breakage(), skin: null, rest: null, hands: [true, true],
  });
  let playerRec = mortal(PLAYER, playerPose);
  const mortals = new Map([[PLAYER, playerRec]]); // (and each npc's: makeNpc)
  const bodyIds = () => [PLAYER, ...npcs.keys()]; // (deathmatch, slice 2: every fighter's body)
  // the player's bone matrices, with room for its break bones (Rig.hinge)
  let playerBones = null;
  // the player's weapon's world matrix as last drawn (null: never), where a
  // weapon its hand lets go starts from (Pieces.placeItems); when a swap
  // was last asked for (ms), so a weapon it puts down is told from one it
  // drops (Mortal.fromHand); the last blow on it (Cut.flinch: which way it
  // falls), or null
  let swapSentAt = -Infinity, playerFlinch = null;
  let testTravel = null; // the last test strike's blade direction (where its blow pushes)
  // What a strike did to the body it struck, waiting for its cut's reveal
  // (Bout.held): each body's `caps` line (the one shown is its record's,
  // rec.caps), its row of the latest `eyes` frame (Sight.onEyes' held rows,
  // shown with its caps), and the latest whole-arena `wounds` and `breaks`
  // frames (shown when the last cut ends).
  const waiting = Bout.held();
  // Sight: the player's own caps bits as the server last sent them (null:
  // not yet, or reset: seeing), the shut eyes of both bodies (the `eyes`
  // frame) and the `sight.*` knobs in their natural units (Sight: seconds,
  // shares, degrees); what the player cannot see is murked (Sight.frame).
  let playerCaps = null;
  // The latest `death` frame's rows (body → Net's decoded death; empty: none
  // dead; whether the player is locked this frame is `fp.locked`), and
  // when the clone was last seen to die (ms, for its notice; null: not
  // since the page loaded or R); whether this connection's first `caps`
  // frame has come (until then the clone's caps
  // are not known, so a clone found dead is no death; after it a clone
  // with no caps shown is whole, as after R).
  let deaths = new Map(), capsKnown = false;
  // (stage 3E: which enemy this page's strikes are aimed at, Respawn.enemy;
  // sent as each strike line's ` e` tail)
  let enemy = 0;
  // (the ladder, slice 2: docs/superpowers/specs/2026-12-08-ladder-design.md)
  // The ring is the place with a bell. Between bouts: once the opponent
  // has lain dead spawn.delay_ms the page asks to open your gate (`open`);
  // when it sees your gate lowering after that (you rang the bell: E at
  // it, a `use` line) it waits LADDER_CALL_MS and asks for the next
  // opponent in its half (`spawn` at the `opponent-half` anchor); once it
  // sees the opponent inside the square with its gate up, `shut`. The
  // rung is the fallen plus one; the opponent's skill climbs with it
  // (2 at rung 1 to 10 at rung 9; clone.skill off the ring), and in the
  // ring it makes no rack or stand trips (it arrives kitted).
  const LADDER_CALL_MS = 3000, LADDER_SHUT_MS = 1000;
  // (the gun range: the square's faces are the plan's `square` anchor, x
  // then z; the ring's 12 m without one. Inside: 0.6 m in from them.)
  const squareOf = () => { const a = Place.current() && Place.anchor(Place.current(), "square"); return a ? [a.pos[0], a.pos[2]] : [12, 12]; };
  const squareIn = () => squareOf().map((v) => v - 0.6);
  const ladder = { deadAt: null, opened: false, bellAt: null, spawnSent: false, shutAt: -Infinity,
    // (slice 5, mercy: the server's state, 0 fighting, 1 yielding, 2 spared;
    // since when it has pleaded unhit, its wounds then; when `yield` and
    // `spared` were last sent; whether its hands were emptied)
    state: 0, rung: null, askedAt: -Infinity, kills: 0, spares: 0, runOver: false, runKept: false, pleadSince: null, pleadWounds: 0, yieldAt: -Infinity, sparedAt: -Infinity, dropped: false };
  const SPARE_MS = 5000, LADDER_LINE_MS = 1000;
  const throughZ = () => squareOf()[1] + 1.8; // (13.8 in the ring)
  const cloneWoundCount = () => { let n = 0; for (const [, rec] of blood.wounds) if (rec.w.body === CLONE) n++; return n; };
  const ladderEnded = () => deaths.has(CLONE) || ladder.state === 2;
  // (slice 5) the mercy watch, each frame while it stands: pleading, and no
  // new wound on it, for SPARE_MS: `yield`; yielding, its hands emptied
  // once and, through its gate, `spared` (after a stance line: the server
  // judges where it was last held)
  function mercyStep(now) {
    if (ladder.state === 0) {
      const wounds = cloneWoundCount();
      if (cb.mode !== "plead" || wounds > ladder.pleadWounds || fp.locked) { ladder.pleadSince = null; ladder.pleadWounds = wounds; return; }
      if (ladder.pleadSince === null) ladder.pleadSince = now;
      if (now - ladder.pleadSince >= SPARE_MS && now - ladder.yieldAt > LADDER_LINE_MS && net.send("yield")) { ladder.yieldAt = now; ladder.state = 1; }
      return;
    }
    if (ladder.state !== 1) return;
    if (!ladder.dropped) {
      ladder.dropped = true;
      for (const n of [0, 1]) if (holds && holds.get(`${CLONE}:${n}`)) net.send(Rack.putLine(n === 1 ? "right" : "left", false, CLONE));
    }
    if (cb.state.pos[2] > throughZ() && now - ladder.sparedAt > LADDER_LINE_MS) {
      const told = Clone.line(cb.state);
      if (net.send(told)) Clone.sent(cb.state, told, now);
      if (net.send("spared")) ladder.sparedAt = now;
    }
  }
  // (slice 6) the run: its figures at its start (kept per arena, so a
  // reload still knows them), its words on the death screen, and the ten
  // best runs kept in this browser (an arena's store goes after a day idle)
  // (the gun range: its runs and its best kept apart from the ring's)
  const RUN_KEY = () => `clash.run.${RANGE ? "range-" : MEADOW ? "meadow-" : TOWER ? "tower-" : ""}${arenaId}`, BEST_KEY = RANGE ? "clash.best-range" : "clash.best", BEST_MAX = 10;
  const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (private mode: kept for this page only) */ } }, drop: (k) => { try { localStorage.removeItem(k); } catch (e) { /* */ } } };
  const figs = (f) => (f ? { frame: f.frame | 0, muscle: f.muscle | 0, endurance: f.endurance | 0, speed: f.speed | 0 } : null);
  function runStart() {
    const kept = store.get(RUN_KEY());
    if (kept && kept.start) return kept.start;
    const f = bodyFigures.get(PLAYER);
    if (!f || chooser.open || !inRing() || (ladder.kills + ladder.spares) > 0 || !Number.isFinite(ladder.rung)) return null;
    const start = figs(f);
    store.set(RUN_KEY(), { start });
    return start;
  }
  function runLines() {
    const wins = ladder.kills + ladder.spares, earned = 3 * wins, spent = Math.max(0, earned - (terminal.bank | 0));
    const kept = store.get(RUN_KEY()), a = kept && kept.start, b = figs(bodyFigures.get(PLAYER));
    // (the HUD pass, round 3: a key and its words a row, as the bar's)
    const f = (k) => (!b ? "?" : a && a[k] !== b[k] ? `${a[k]} → ${b[k]}` : String(b[k]));
    // (weather, slice 9: and the run's weather, and its time from the draw to now)
    const w = runWeather, from = w ? RunWeather.timeOf(w.startCm) : "", to = w ? RunWeather.timeOf(w.hourCm) : "";
    return [
      { key: "run", text: `rung ${rungNow()} reached · ${ladder.kills} killed · ${ladder.spares} spared` },
      { key: "points", text: `${earned} earned · ${spent} spent` },
      { key: "body", text: `muscle ${f("muscle")} · endurance ${f("endurance")} · speed ${f("speed")}` },
      ...(w ? [{ key: "weather", text: `${RunWeather.name(w)}, ${from === to ? `at ${to}` : `from ${from} into ${to}`}` }] : []),
    ];
  }
  function bestRuns() { const b = store.get(BEST_KEY); return Array.isArray(b) ? b : []; }
  function keepBestRun() {
    const runs = bestRuns().concat([{ rung: rungNow(), kills: ladder.kills, spares: ladder.spares, date: new Date().toISOString().slice(0, 10) }]);
    runs.sort((x, y) => y.rung - x.rung || y.kills + y.spares - (x.kills + x.spares));
    store.set(BEST_KEY, runs.slice(0, BEST_MAX));
  }
  // (slice 6) blood on your weapons kept through a reload: every weapon's
  // stains (Paint.weaponStains) saved in this browser per arena every few
  // seconds while they change, and put back as an item's kept stains before
  // it is first taken in hand (Paint.keepWeapon); R forgets them
  const bladeStore = {
    key: () => `clash.blood.${RANGE ? "range-" : MEADOW ? "meadow-" : TOWER ? "tower-" : ""}${arenaId}`, at: -Infinity, last: "", loaded: null,
    fill(item) {
      if (this.loaded === null) this.loaded = store.get(this.key()) || {};
      if (item !== null && item !== undefined) Paint.keepWeapon(paint, item, this.loaded[item]);
    },
    step(now) {
      if (now - this.at < 3000) return;
      this.at = now;
      if (this.loaded === null) this.fill(null);
      for (const id of Object.keys(this.loaded)) Paint.keepWeapon(paint, Number(id), this.loaded[id]);
      const text = JSON.stringify(Paint.weaponStains(paint, bladeKept, bladeRows));
      if (text !== this.last) { this.last = text; this.loaded = JSON.parse(text); try { localStorage.setItem(this.key(), text); } catch (e) { /* */ } }
    },
    clear() { this.loaded = {}; this.last = ""; store.drop(this.key()); },
  };
  // (slice 5) where a yielding opponent walks: to the middle of its gate's
  // line first when off it, then out to its half; spared, it stays
  function mercyGoal() {
    const p = cb.state.pos;
    const sz = squareIn()[1], half = Place.current() && Place.anchor(Place.current(), "opponent-half");
    if (p[2] < sz && Math.abs(p[0]) > 1.0) return [0, Math.min(p[2], sz - 1)];
    return [0, half ? half.pos[2] : 16];
  }
  let skillKnob = 5, boldKnob = 0.4, ladderPointsAt = null, lastSeen = null;
  const inRing = () => !!(Place.current() && Place.anchor(Place.current(), "bell"));
  const rungNow = () => (Number.isFinite(ladder.rung) ? ladder.rung : enemy + 1); // (slice 5: the server's, once told: spared ones count)
  const gateRow = (name) => {
    const b = Place.current(), i = b && b.plan && b.plan.mechs ? b.plan.mechs.findIndex((d) => d.name === name) : -1;
    return i >= 0 && mech && mech.rows ? mech.rows[i] : null;
  };
  window.duelLadder = () => ({ ...ladder, ring: inRing(), rung: rungNow(), dead: deaths.has(CLONE), s: gateRow("gate-s"), n: gateRow("gate-n"), offer: mechOffer(), skill: mindKnobs.skill, bold: mindKnobs.bold }); // (for the console and the browser checks)
  window.duelFace = (yaw) => { input.yaw = yaw; }; // (browser checks: turn the player)
  // (solid bodies, slice 2: a testing aid, read only: the last shoves told, m/s)
  const shovesSeen = [];
  const shovedAt = new Map(); // (solid bodies, slice 5) body → when it last took a shove (ms)
  window.duelShoves = () => shovesSeen.slice();
  window.duelSend = (line) => !!net && net.send(line); // (browser checks: a line as the page would send it)
  window.duelHour = (h) => { lightState.hour = lightState.target = h; return !!net && net.send(hourLine(h)); }; // (browser checks: the page's own clock set, as the tower page runs its day)
  window.duelFrag = () => ({ ...frag, pouches: pouches.get(PLAYER) || [], all: [...pouches.keys()], belts: [...belts.keys()], held: Input.grenadeHeld(input), ready: fragReady, slots: [...slots.by] }); // (browser checks: the hand grenades, the quick-switch numbers)
  window.duelSnowCaps = () => ({ fell: snow.fell, onView: snow.onView ? snow.onView.length : 0, caps: snow.caps ? [...snow.caps].map(([id, c]) => [id, c.from]) : [] }); // (fix-ups, browser checks: the snow on things)
  window.duelPut = (x, y, z, pitch) => { player.p = [x, y, z]; player.v = [0, 0, 0]; if (Number.isFinite(pitch)) input.pitch = pitch; }; // (weather, slice 4, browser checks: the player put somewhere, looking up or down)
  function ladderStep(now) {
    if (!net || !net.connected()) return;
    if (!Number.isFinite(ladder.rung) && now - ladder.askedAt > 3000 && net.send("points")) ladder.askedAt = now; // (slice 5: its state, once a connect)
    if (!ladderEnded()) {
      ladder.deadAt = null; ladder.opened = false; ladder.bellAt = null; ladder.spawnSent = false;
      mercyStep(now);
      const n = gateRow("gate-n"), p = cb.state.pos;
      if (ladder.state === 0 && n && n.rate > 0 && Math.abs(p[0]) < squareIn()[0] && Math.abs(p[2]) < squareIn()[1] && now - ladder.shutAt > LADDER_SHUT_MS) {
        // (where it stands first: a walking clone reports only when still)
        const told = Clone.line(cb.state);
        if (net.send(told)) Clone.sent(cb.state, told, now);
        if (net.send("shut")) ladder.shutAt = now;
      }
      return;
    }
    if (ladder.deadAt === null) ladder.deadAt = now;
    if (fp.locked) return;
    if (!ladder.opened && now - ladder.deadAt >= spawnDelayMs && net.send("open")) { ladder.opened = true; ladderPointsAt = now; }
    if (ladderPointsAt !== null && now - ladderPointsAt > 800) { net.send("points"); ladderPointsAt = null; } // (slice 3: the win's points, for the readout)
    const s = gateRow("gate-s");
    if (ladder.bellAt === null && s && s.rate < 0 && s.since >= ladder.deadAt) ladder.bellAt = now;
    if (ladder.bellAt !== null && !ladder.spawnSent && now - ladder.bellAt >= LADDER_CALL_MS && rig && cb.angles) {
      const a = Place.anchor(Place.current(), "opponent-half"), at = a ? { pos: a.pos.slice(), yaw: a.yaw } : Respawn.place(player.p);
      let line = null;
      try { line = Respawn.line(at, Clone.target(cb.state, cb.angles, cb.root, cb.id).pose); } catch (e) { logOnce("spawn", e); }
      if (line && net.send(line)) { ladder.spawnSent = true; respawn.asked = true; respawn.deadAt = ladder.deadAt; respawn.place = at; }
    }
  }
  let deathsLive = false; // (a `death` frame seen on this connection: the next is not a connect's)
  // when R was last sent (ms): a clone's death in a `caps` frame within
  // RESET_QUIET_MS of it was on its way before the reset (no kill is that quick)
  let resetAt = -Infinity;
  const RESET_QUIET_MS = 1000;
  let eyeDown = false; // the first-person eye is going down from its feet (Mortal.eyeDown)
  const sightState = Sight.create();
  const sight = { ...Sight.DEFAULTS };
  // (the readout and bodies, slice 4) The two logs: yours (what you felt)
  // and the clone's (what you saw or heard of it), each body's state as
  // last told against (Readout.snap), and from when (ms) the logs listen
  // (a connect's first frames are old news); the after-fight report shown
  // ({ report, at }, or null) and the last one, kept until the next death
  // replaces it (slice 5: TAB's "Last fight" page reads `lastFight`).
  const readoutKnobs = Readout.knobs();
  const feltLog = Readout.create(), seenLog = Readout.create();
  const readSnaps = new Map();
  let readFrom = Infinity, reportShown = null, lastFight = null;
  // The noises showing in the murk (Noise; seconds on performance.now's
  // clock), each body's foot landings as last seen, and the shader's slots.
  const noises = Noise.create(), heardLands = new Map(), noiseSlots = new Float32Array(4 * Noise.MAX);
  // the head bone's pivot (offset `at` in `bones`), for Sight.frame: one array, refilled each frame
  const blindHead = [0, 0, 0];
  const blindHeadAt = (bones, at) => { blindHead[0] = bones[at + 12]; blindHead[1] = bones[at + 13]; blindHead[2] = bones[at + 14]; return blindHead; };
  let aimSwing = null; // the swing the reticle asks Attack.path about, reused
  const bareKept = {}; // the arms as motion has them, under the fists' pose (Hands.keep)
  // the most voxels each hand's part ([left, right]) has been seen with on
  // either body: a whole hand's count (the bodies are made alike; a page
  // that connects to two bodies both missing a hand takes what is left as
  // whole until R)
  const handFull = [0, 0];
  let demoAngles = null, demoT = 0; // the clone's range-of-motion demo (hold J)

  // Weapons and attacks, as the `arms` message gives them. FALLBACK: a copy
  // of the server's seed rows (game/src/arms.rs) until a server that sends
  // `arms` answers; the message replaces it.
  let arms = {
    weapons: { broadsword: { contact: "edged", grip_mm: 120, blade_mm: 900, length_mm: 900, hands: 1, half_thickness_mm: 2, contact_area: 45 } },
    attacks: {
      "broadsword/light": { base_momentum: 88, windup_ms: 180, active_ms: 160, recover_ms: 260 },
      "broadsword/heavy": { base_momentum: 500, windup_ms: 420, active_ms: 200, recover_ms: 480 },
    },
  };
  // The player as a fighter (Bout.fighter): `swing` its swing (Attack.start,
  // plus its number `id`), null when none runs; `early` the kind of an
  // early press kept for when the swing ends (Attack.step), or null; `seq`
  // the last swing's number; `cut` (below); `grasp` whether each hand can
  // grasp, so swing what it holds (a swap puts a one-handed weapon in the
  // right; the left holds a weapon the right cannot, and a two-handed
  // weapon's shaft: the spear needs both hands, losing either lets it go),
  // both true until the server's `caps` say otherwise; `locked` dead or
  // unconscious (Mortal.locks); `crumpled`, `angles`, `bones`, `position`
  // and `velocity` filled each frame. Its weapon takes blood stains.
  let fp = Bout.fighter(PLAYER, CLONE);
  fp.paints = true;
  fp.rec = playerRec;
  fp.pose = playerPose;
  fp.root = playerRoot;
  // (deathmatch, slice 2) An npc (the clone, body 2, or an extra fighter):
  // every piece of state the clone's wiring keeps, its own. Its place
  // (`state`: Clone, kept by the server's stance) and its step held by the
  // place (`walker`: Nav.stepBody's, `walker.air` in the air); its way
  // (`router`, `spot`: cloneGoal); its memory in the living place
  // (`hazardState`, `hazardLineAt`); its falls (`fallState`); its mind
  // (Mind, `mindSwing`), feet (Feet, `mode`), helpless poses (Cower),
  // senses (`senses`, `sensesPrime`, `sensed`), guard (Ward, `wardAim`),
  // weather (WeatherMind), pace (Pace, `ran`), gear (Gear, `kitStopped`,
  // `kitLineAt`), stand (Dress, `dressWounds`, `donAt`, `donRefused`),
  // bow (Archer, `drawing`, `archerSeenAt`, `vel`, `prevAt`), throws
  // (Thrower), gun (Gunner, `recoil`), wounds (Mend, `wrapping`, `hitAt`,
  // `wrapAsked`), crouch, dash and wind (as the player's), shedding
  // (`strap`, `shedDone`, `strapAt`, `shedWant`), its guard, its floor
  // take, its pose, root and damage (`rec`, Mortal's), its fighter (`f`:
  // Bout.fighter, swinging when told to, its weapon taking no stains),
  // its last blow's flinch, carry, drawn bones and top, shyness of a wall,
  // when it died (`deadAt`), and the ids its items are drawn on.
  function makeNpc(id) {
    const state = Clone.create();
    const pose = {
      pos: state.pos, yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0, feet: Motion.feet(),
      look: { yaw: 0, pitch: 0 }, travel: [0, 1],
      limp: 0, limpFor: new Float32Array(16), stand: [true, true], down: false, downFor: 0, dead: false,
      // its posture (Motion.posture): the side it cannot stand on, the hands
      // it can lean on, its voxels' extremes (Motion.hull) and which way a
      // blow would fell it
      posture: null, lame: 0, hands: [true, true], hull: null, fall: "forward",
    };
    Motion.settle(pose, 0);
    const root = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 }; // where it is drawn (Motion.root)
    const rec = mortal(id, pose);
    const f = Bout.fighter(id, PLAYER);
    f.rec = rec;
    f.pose = pose;
    f.root = root;
    f.position = state.pos.slice();
    const draw = id === CLONE ? { sword: CLONE_SWORD, off: CLONE_OFF, gloves: CLONE_GLOVES, stowed: CLONE_STOWED } : { sword: NPC_DRAW + 8 * id, off: NPC_DRAW + 8 * id + 1, gloves: NPC_DRAW + 8 * id + 2, stowed: NPC_DRAW + 8 * id + 3 };
    return {
      id, state, walker: { pos: state.pos, vy: 0, air: false }, router: Nav.router(), spot: { at: -Infinity, spot: null, kind: null, since: null },
      hazardState: Hazard.create(), hazardLineAt: -Infinity, fallState: Fall.create(),
      mind: Mind.rested(performance.now(), mindKnobs, Math.random), mindSwing: null, feet: Feet.create(), mode: null, cower: Cower.create(Math.random() * 1000),
      senses: Senses.create(), sensesPrime: true, sensed: null, ward: Ward.create(), wardAim: null, wits: WeatherMind.create(),
      pace: Pace.create(), ran: false, kit: Gear.create(), kitStopped: false, kitLineAt: -Infinity,
      brink: Brink.create(), pushy: 0, press: false, // (solid bodies, slice 5: its sense of edges, Brink; how much its next blow should push)
      dress: Dress.create(), dressWounds: 0, donAt: -Infinity, donRefused: false,
      arch: Archer.create(), archerSeenAt: -Infinity, vel: [0, 0, 0], prevAt: null, drawing: null,
      thr: Thrower.create(), throwerSeenAt: -Infinity, gnr: Gunner.create(), recoil: Gun.recoilNew(), gunnerLast: null,
      mend: Mend.create(), wrapping: false, hitAt: -Infinity, struckAt: -Infinity, mendSeenAt: -Infinity, wrapAsked: false,
      crouch: Crouch.create(), aimDrop: 0, dashDrop: 0, dashOrder: undefined,
      wind: Wind.create(), swingPaid: null, paid: { dashes: state.dashes, hops: 0 },
      strap: Doll.strapCreate(), shedDone: new Set(), strapAt: -Infinity, shedWant: null,
      guard: Guard.create(id), take: null, hipTried: new Set(),
      pose, root, rec, f, flinch: null, carry: {}, deadAt: null, shy: null,
      angles: null, bones: null, top: null, head: null, gloveBones: new Float32Array(32), stowedBones: new Float32Array(16),
      draw, t: null,
    };
  }
  cb = makeNpc(CLONE);
  // (deathmatch, slice 3: in the match the clone's record stays idle, in
  // no list: every other body is a puppet, addNpc)
  if (!DM) {
    npcs.set(CLONE, cb);
    mortals.set(CLONE, cb.rec);
  }
  // Runs `fn` with `cb` set to npc `n` (and back to what it was after).
  // (deathmatch, slice 4: on the bots' host, a bot driven sees its foe as
  // the clone sees the player: asFoe; `driving` the bot driven now)
  const drive = (n, fn) => { const was = cb, wasD = driving; cb = n; driving = HOST && !n.puppet ? n.id : null; try { return driving !== null ? asFoe(n, fn) : fn(); } finally { cb = was; driving = wasD; } };
  // (deathmatch, slice 4) On the bots' host, `fn` run for bot `n` with
  // its foe (`n.foe`, Target's) as the player: PLAYER and the player's
  // records (its place, pose, root, angles, bones, body, caps, damage,
  // guard, wind and fighter) its foe's, so every rule written for the clone
  // against the player reads its foe; then back. With no foe, as it is (the
  // ghost, far off and unseen).
  function asFoe(n, fn) {
    const m = n.foe !== null && n.foe !== undefined ? npcs.get(n.foe) : null;
    if (!m) return fn();
    const was = { PLAYER, player, playerPose, playerRoot, playerAngles, playerBones, playerBody, playerCaps, playerRec, playerGuard, playerWind, fp };
    PLAYER = m.id;
    player = { p: m.state.pos, v: m.vel || [0, 0, 0], ground: !(m.walker && m.walker.air), boost: m.state.dash || null, swim: !!(m.walker && m.walker.swim), dashes: m.state.dashes || 0, hops: 0, prev: null };
    playerPose = m.pose; playerRoot = m.root; playerAngles = m.angles; playerBones = m.bones; playerBody = cuttable.get(m.id) || null;
    playerCaps = m.rec.caps ? m.rec.caps.caps : null; playerRec = m.rec; playerGuard = m.guard; playerWind = m.wind; fp = m.f;
    try { return fn(); } finally { ({ PLAYER, player, playerPose, playerRoot, playerAngles, playerBones, playerBody, playerCaps, playerRec, playerGuard, playerWind, fp } = was); }
  }
  // (deathmatch, slice 4) On the bots' host, each bot's foe this frame
  // (Target: the nearest it sees, held a while; one that just hurt it
  // first; not one two others already fight), its fighter's other.
  function chooseFoes(now) {
    if (!HOST) return;
    const tk = Target.knobs(tuningValues), b = Place.current();
    const bodies = [];
    for (const n of npcs.values()) {
      if (!sets.has(n.id) || !n.state.known) continue;
      // (crippling: down, crawling or dragging itself: weak, sought out)
      const weak = n.state.posture !== Clone.STANDING || !!(n.pose && n.pose.posture && n.pose.posture.to !== Clone.STANDING);
      bodies.push({ id: n.id, pos: n.state.pos, yaw: n.state.yaw, alive: !deaths.has(n.id) && !n.f.locked, target: n.puppet ? undefined : n.foe, weak });
    }
    for (const n of npcs.values()) {
      if (n.puppet) continue;
      if (!n.aim) n.aim = Target.create();
      // (a blow on it: the body nearest it and facing it hurt it, as a player
      // would judge it)
      if (n.hitAt > (n.hitSeen ?? -Infinity)) {
        n.hitSeen = n.hitAt;
        let by = null, near = Target.FIGHT_M;
        for (const o of bodies) {
          if (o.id === n.id || !o.alive) continue;
          const d = Math.hypot(o.pos[0] - n.state.pos[0], o.pos[2] - n.state.pos[2]);
          if (d < near && Target.fighting({ id: n.id, pos: n.state.pos }, [{ ...o, target: o.target === undefined ? undefined : o.target }], -1) > 0) { near = d; by = o.id; }
        }
        if (by !== null) Target.hurt(n.aim, by, now);
      }
      const eye = [n.state.pos[0], n.state.pos[1] + 1.6, n.state.pos[2]];
      const sees = (o) => {
        const c = [o.pos[0], o.pos[1] + 1.2, o.pos[2]], d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]], len = Math.hypot(...d);
        if (!b || len < 0.01) return true;
        const hit = Place.ray(b, eye, d.map((v) => v / len), len);
        return !hit || hit.t === undefined || hit.t >= len - 0.3;
      };
      n.foe = Target.choose(n.aim, { id: n.id, pos: n.state.pos }, bodies, now, tk, sees);
      n.f.other = n.foe !== null ? n.foe : GHOST;
    }
  }
  // The npc with body `id`, or null.
  const npcOf = (id) => npcs.get(id) || null;
  // A line the minds' modules (Mend, Gear, Archer, Gunner, Thrower) word
  // for body 2, said for the npc driven now (`cb`), and sent.
  const npcLine = (l) => (cb.id === CLONE || typeof l !== "string" ? l : l.replace(/^(\S+) 2(?= |$)/, `$1 ${cb.id}`));
  const npcSent = []; // (the gun range: a testing aid, the clone's last lines)
  const npcSend = (l) => { if (typeof l === "string") { npcSent.push(l); if (npcSent.length > 40) npcSent.shift(); } return net.send(npcLine(l)); };
  window.duelNpcSent = () => npcSent.slice();
  // (for the console and the browser checks: each npc's place, mind's mode and state)
  window.duelNpcs = () => Array.from(npcs.values(), (n) => ({ id: n.id, pos: n.state.pos.map((v) => Math.round(v * 100) / 100), mode: n.mode, swing: !!n.f.swing, dead: deaths.has(n.id), locked: n.f.locked, drawn: !!n.bones, goal: n.t && n.t.decision && n.t.decision.goal, attack: !!(n.t && n.t.decision && n.t.decision.attack), say: n.t && n.t.decision && n.t.decision.say, intent: n.t && n.t.decision && n.t.decision.intent, restMs: Math.round(n.mind.nextAt - performance.now()), order: !!n.f.order, sees: !!(n.sensed && n.sensed.other), shove: n.walker && n.walker.shove ? n.walker.shove.map((v) => Math.round(v * 100) / 100) : null, edge: n.brink ? n.brink.kind : null, pushy: n.pushy || 0, edges: n.brink ? { ...n.brink.counts } : null, shoves: n.kit ? n.kit.shoves : 0, two: n.kit && n.kit.two ? n.kit.two.step : null, puppet: !!n.puppet, foe: n.foe ?? null, crowd: n.aim ? n.aim.crowd : null, switches: n.aim ? n.aim.switches : null })); // (deathmatch, slice 4: and on the bots' host, each bot's foe)
  // (deathmatch, slice 4: a testing aid, read only: an npc's body as driven)
  window.duelNpcBody = (id) => { const n = npcs.get(id); return n ? { lift: n.angles && n.angles.lift, root: n.root, posture: n.state.posture, pose: { posture: n.pose.posture, down: n.pose.down, dead: n.pose.dead }, walker: { pos: n.walker.pos, air: n.walker.air, swim: n.walker.swim, vy: n.walker.vy }, down: downOf(id).state, dead: deaths.has(id), known: n.state.known, top: n.top, set: sets.has(id), t: !!n.t, locked: n.f.locked } : null; };
  // Every fighter: the player's, then each npc's (Bout.fighter).
  const fighters = () => [fp, ...Array.from(npcs.values(), (n) => n.f)];
  const running = () => Bout.cuts(fighters()); // the cuts running now
  // the strikes awaiting the server's reply, as their tags (Bout.tag: the
  // fighter's body and its swing's number; the test keys' Bout.testTag)
  const replies = Cut.replies();
  // A fighter's `cut`: that of its current (or last) swing against the
  // clone, from the swing's start until its held changes are all applied:
  // { swing, q (the reveal queue), activeEnd (ms), prevBlade, prevU (last frame's blade and
  // u in the active stage), sentAt (ms, null until a strike is sent), uAt
  // and uEnd (u where the sent path starts and ends: the contact and 1,
  // unless samples were added before or after, see sendStrike), thrust
  // (whether the point thrusts frame by frame: Cut.thrustAt's state),
  // travel (the blade's direction then), targets (the bodies the strike
  // named), pending (a reply is awaited) }; null when none.
  let hitPauseMs = 60; // strike.hit_pause_ms
  let giveMs = 250; // clash.give_ms: how long a clashed weapon's arm gives (Bout.giving)
  let giveM = Attack.GIVE_M; // clash.give_mm: how far it gives at most, metres (Attack.give)
  // what holding an attack does (strike.charge_ms, strike.charge_quicken),
  // as Attack.start takes it
  const charging = { chargeMs: 900, quicken: 0.25 };
  // what a flail does held and swung (the flail, slice 2: flail.spin_mm,
  // flail.spin_push, flail.pull; Flail.DEFAULTS)
  const flailKnobs = { ...Flail.DEFAULTS };
  // strike.thrust_cos: a point thrusts (pierces) only when it travels
  // within this cosine of the weapon's axis (Cut.markThrust, as the server)
  let thrustCos = Cut.THRUST_COS;
  const playerLeftHold = {}; // its left hand's hold on a shaft, eased (Attack.twoHands)
  let playerOffHold = {}; // its left hand's hold on a two-handed blade's handle, eased (Attack.offHand)
  // the carried pose eased across a change of grip or hand (Hands.carryBlend), per body
  const playerCarry = {};
  let gripNote = null; // the grip's notice on the HUD ({ text, since }: Hud.slot), or null
  // a grip asked for and not yet answered ({ grip, item, since }: Hands.gripSettled), or null: no swing starts meanwhile
  let gripPending = null;
  let modelsDirty = true; // the weapons' voxels wait for their rows and the voxel size
  const swordBones = new Float32Array(16), swordRest = new Float32Array(3);
  // Each weapon's model by weapon id (built from `arms` once the voxel
  // size is known): { cells (Weapons.model), set (its voxel set), points
  // (its voxel centres in its model frame, flat, metres: an item's shape,
  // Pieces.setShape) }. The gloves' has no voxels.
  const models = new Map();
  // The rack's own models (built with the weapons'): the bar with its pegs
  // and the gloves' small pair, voxel sets; and the matrices it is drawn
  // with (the bar's, then one per place).
  let rackModels = null;
  const rackBarAt = new Float32Array(16), rackBarAt2 = new Float32Array(16), rackBarAt3 = new Float32Array(16), rackBarAt4 = new Float32Array(16), rackBarAt5 = new Float32Array(16), rackBarAt6 = new Float32Array(16), rackAt = Array.from({ length: Rack.COUNT }, () => new Float32Array(16));
  // The swap (Rack): what the player would take now (or null), holding E,
  // and a refused swap's words shown a moment ({ text, until } or null).
  let swapTarget = null, swapError = null;
  let swapOffer = null; // what the swap offers that target (Rack.offer: { text, take }), or null
  // nothing to take in reach, E held and a hand holding something: E + click
  // puts it down ({ near: Rack.nearRack }: home or the feet; Hud.swapBox), or null
  let putOffer = null;
  const holdE = Rack.holdState();
  let bladeKept = null; // the item whose stains body 100 carries now (Paint.swapBlade: kept per item)
  let bladeRows = 0; // how many rows the model drawn on body 100 sits from that weapon's own (modelRows)
  // Gloves worn: a boxing glove drawn on each of the wearer's hands
  // (Weapons.gloves, placed by Attack.gloveMatrices), its own hands and
  // fingers not drawn (Camera.hidden); browser only.
  const wears = (id) => {
    const held = Weapons.held(holds, id), row = held && arms.weapons[held.weapon];
    return !!row && Weapons.style(row) === "fists";
  };
  const playerGloveBones = new Float32Array(32), gloveRest = new Float32Array(6);
  // the parts a body is drawn without: by [first person][gloves] (Camera.hidden)
  let hides = [[NO_HIDE, NO_HIDE], [NO_HIDE, NO_HIDE]];
  const hideOf = (firstPerson, gloves) => hides[firstPerson ? 1 : 0][gloves ? 1 : 0];
  // A wearer's gloves, drawn on its hands (`bones` its bone matrices, `out`
  // the pair's matrices) as body `id`.
  // Only the gloves of the hands on its body are drawn (`rec.hands`:
  // Weapons.gloveHides).
  function drawGloves(bodies, id, bones, out, rec) {
    if (!rackModels || !showRackModel(id, "gloves", rackModels.pair)) return;
    bodies.push({ id, bones: Attack.gloveMatrices(rig, bones, out), rest: gloveRest, hide: GLOVE_HIDES[rec.hands[0] ? 1 : 0][rec.hands[1] ? 1 : 0] });
  }
  // the glove parts hidden, by [left hand there][right hand there]
  const GLOVE_HIDES = [false, true].map((l) => [false, true].map((r) => new Set(Weapons.gloveHides(l, r))));
  // Who holds what (the server's `holds`: "body:hand" → { item, weapon };
  // null until it says). The clone's weapon is drawn, and its arm carries
  // it, while a hand holds one; where a weapon the server has just dropped
  // starts from is its hand's last item's place (lastHeld, dropFrom).
  let holds = null;
  // What each body has stowed (3D-4: the `holds` frame's, Net's: body →
  // { item, weapon }), shown at once, where Attack.stowPlace puts it
  let stowed = new Map();
  let backs = new Map(); // (the bow, the change-over: the bow on each body's back, Net's `backs`)
  const playerStowedBones = new Float32Array(16);
  // (blood, slice 2) the rolls on each belt (the `holds` frame's: body →
  // [{ item, slot }]), the player's wrap (Belt.create, `wrapState`), and each body's
  // bands as last shaded
  let belts = new Map();
  // (inventory, slice 1) what hangs on each body (body → [{ spot, item,
  // weapon }], spot 0 the right hip, 1 the back strap) and the small things
  // in its belt pouches (body → [{ slot, item, weapon }]), the `holds`
  // frame's
  let hung = new Map(), pouches = new Map();
  // (inventory, slice 2) each quiver that goes with its bow (bow → quiver),
  // and the quiver body `body` shoots from with bow `bow`: the one it wears
  // (its quiver place, spot 2), else its bow's
  let withs = new Map();
  const QUIVER_SPOT = 2, QUIVER_ITEM = "quiver";
  // (inventory, slice 3) what is in each pack (pack → [{ n, item, weapon }])
  // and the pack body `body` wears (its pack place, spot 3)
  let packs = new Map();
  const PACK_SPOT = 3, PACK_ITEM = "pack";
  // (inventory, the carried slots) what each body carries in its own slots
  // (body → [{ n, item, weapon }]); the larger pack; the errand's parcel
  let carried = new Map();
  const RUCKSACK_ITEM = "rucksack", PARCEL_ITEM = "parcel", isPackItem = (w) => w === PACK_ITEM || w === RUCKSACK_ITEM;
  // (inventory, slice 5) what the clone's draw (Q's rule, the server's
  // rack::draw) would bring out: its stowed item, else what hangs on its
  // right hip, else on its back strap
  const cloneDrawable = () => stowed.get(cb.id) || (hung.get(cb.id) || []).find((r) => r.spot === 0) || (hung.get(cb.id) || []).find((r) => r.spot === 1) || undefined;
  // (inventory, slice 5) the clone's held items it has tried to hang on its
  // right hip before taking another (each tried once: the server judges)
  const wornPack = (body) => { const h = (hung.get(body) || []).find((r) => r.spot === PACK_SPOT); return h ? h.item : null; };
  const wornQuiver = (body) => { const h = (hung.get(body) || []).find((r) => r.spot === QUIVER_SPOT); return h ? h.item : null; };
  const quiverOf = (body, bow) => { const w = wornQuiver(body); return w !== null ? w : bow !== null && bow !== undefined ? (withs.has(bow) ? withs.get(bow) : null) : null; };
  const hungBones = Array.from({ length: 8 }, () => new Float32Array(16));
  // (deathmatch, slice 6: an extra's index past the eight made when first wanted)
  const hungAt = (i) => hungBones[i] || (hungBones[i] = new Float32Array(16));
  // (inventory, slice 3) a worn pack's matrix: the torso's turn, its model's
  // foot at the small of the back
  function packMatrix(bones, out) {
    const torso = rig ? rig.parts.findIndex((p) => p.id === "torso") : -1;
    if (torso < 0) return null;
    const o = 16 * torso, at = [0, 0.08, -0.19];
    for (let k = 0; k < 12; k++) out[k] = bones[o + k];
    for (let r = 0; r < 3; r++) out[12 + r] = bones[o + 12 + r] + bones[o + r] * at[0] + bones[o + 4 + r] * at[1] + bones[o + 8 + r] * at[2];
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }
  // drawn ids 720..723: 720 + 2 × (body − 1) + spot; (slice 2) 724, 725 the
  // quivers; (slice 3) 726, 727 the packs (slice 3: moved from 960, the
  // throw's and the arrows' ids)
  const HUNG_DRAW = 720;
  // (inventory, slice 2) a worn quiver's matrix: its model's +y along the
  // arrows' way at the first slot's tail, Bow.quiverAt
  function quiverMatrix(bones, out) {
    const torso = rig ? rig.parts.findIndex((p) => p.id === "torso") : -1;
    if (torso < 0) return null;
    const q = Bow.quiverAt(bones, torso, 7), d = q.dir, l = Math.hypot(d[0], d[1], d[2]) || 1;
    const Y = d.map((c) => c / l), up = Math.abs(Y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const X = [up[1] * Y[2] - up[2] * Y[1], up[2] * Y[0] - up[0] * Y[2], up[0] * Y[1] - up[1] * Y[0]], xl = Math.hypot(...X) || 1;
    for (let k = 0; k < 3; k++) X[k] /= xl;
    const Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    for (let r = 0; r < 3; r++) { out[r] = X[r]; out[4 + r] = Y[r]; out[8 + r] = Z[r]; out[12 + r] = q.tail[r] + Y[r] * 0.12; } // (below the nocks)
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }
  const wrapState = Belt.create();
  const tuningValues = {};
  // The movement sample while the player wraps: a slow walk (Belt.moveInput).
  const wrapping = (sample) => (wrapState.since === null && strapState.since === null ? sample : Belt.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, Number.isFinite(tuningValues["bandage.walk_pm"]) ? tuningValues["bandage.walk_pm"] / 1000 : 400));
  // (the bow, slice 3) the player's pull of an arrow out of itself (plain E
  // held: Lodged.frame), at wrapping's costs: a slow walk; and its limp
  // with an arrow in a thigh or shin (Lodged.moveInput, the clone's too)
  const pullState = Lodged.create();
  const pulling = (sample) => (pullState.since === null ? sample : Belt.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, Lodged.knobs(tuningValues).walkPm));
  // (slice 6b) planted for a step back, the forward key gives nothing
  const planting = (sample) => (stepPlanted(fp) && sample.fwd > 0 ? { ...sample, fwd: 0 } : sample);
  // (crippling, felt wounds: a leg with a wound in it this life limps as a
  // leg with an arrow in it does)
  const limping = (sample) => Lodged.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, woundedLimbs(PLAYER).legs.size, Lodged.knobs(tuningValues).legPm);
  // (crippling, the owner: wounds you feel before the limb fails) The legs
  // (0 left, 1 right) and the arms (hand and fingers too) of body `body`
  // a wound or a lodged arrow is in, this life.
  function woundedLimbs(body) {
    const legs = new Set(), arms = new Set();
    for (const w of woundList()) {
      if (w.body !== body) continue;
      const l = Lodged.legOf(w.part), a = Lodged.sideOf(w.part);
      if (l !== null) legs.add(l);
      if (a !== null) arms.add(a);
    }
    for (const a of Lodged.inBody(arrowsBy, body)) { const l = Lodged.legOf(a.part), s = Lodged.sideOf(a.part); if (l !== null) legs.add(l); if (s !== null) arms.add(s); }
    return { legs, arms };
  }
  // (felt wounds) A gun held in a wounded arm wanders: the look drifts by
  // SWAY_RAD for each wounded arm on it (the gun's hand's counts twice), a
  // slow sum of sines, moved by its change each frame so the aim fights it.
  const SWAY_RAD = 0.012;
  const sway = { yaw: 0, pitch: 0 };
  function woundSway(now) {
    const gun = Gun.held(holds, arms, PLAYER);
    let amp = 0;
    if (gun && !fp.locked) {
      const hurt = woundedLimbs(PLAYER).arms, hand = gun.hand ? 1 : 0;
      amp = SWAY_RAD * ((hurt.has(hand) ? 2 : 0) + (hurt.has(1 - hand) && gunHands(PLAYER, gun) > 1 ? 1 : 0));
    }
    const t = now / 1000;
    const yaw = amp * (Math.sin(1.3 * t) + 0.6 * Math.sin(2.9 * t + 1.1)), pitch = amp * 0.7 * (Math.sin(1.7 * t + 0.4) + 0.5 * Math.sin(3.7 * t));
    input.yaw += yaw - sway.yaw;
    input.pitch = Math.max(-1.5, Math.min(1.5, input.pitch + pitch - sway.pitch));
    sway.yaw = yaw; sway.pitch = pitch;
  }
  // (felt wounds) A reload with a wounded arm takes RELOAD_HURT longer for each.
  const RELOAD_HURT = 0.4;
  // (blood, slice 3) body `id` flinched: its swing still in its windup ends
  // unstruck, and it is pushed back from the other as a parried body is
  // (Guard.parried with no open time: not the parry's opened state).
  const FLINCH_BACK_MM = 120, FLINCH_BACK_MS = 220;
  function painFlinch(id, now) {
    const f = id === PLAYER ? fp : npcs.has(id) ? npcs.get(id).f : null;
    if (!f) return;
    downHit.set(id, now); // (bodies, slice 2: a rise is put back down)
    if (f.swing && !swingSent(f)) lockSwing(f, now);
    const me = id === PLAYER ? player.p : cb.state.pos, other = id === PLAYER ? cb.state.pos : player.p;
    if (!me || !other) return;
    Guard.parried(id === PLAYER ? playerGuard : cb.guard, { backMm: FLINCH_BACK_MM, openMs: 0 }, [me[0] - other[0], 0, me[2] - other[2]], now, null, FLINCH_BACK_MS);
  }
  // This frame of the player's wrap (hold O): started, finished or
  // stopped as Belt.frame says; an attack, a block or a lock abandons it.
  function wrapFrame(now) {
    const hands = (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0);
    const can = !fp.locked && !input.panel && hands > 0 && (wrapState.since !== null || Down.allows(downOf(PLAYER).state, "wrap")) && Belt.canWrap(woundList(), belts.get(PLAYER), PLAYER);
    const abandon = !!fp.swing || !!(playerGuard && playerGuard.up);
    // (slice 5: the doll's mouse held on a wound wraps that one)
    const dh = input.tab && doll.hold && doll.hold.kind === "wrap" ? doll.hold : null;
    const line = Belt.frame(wrapState, { held: dh ? true : input.held.has("KeyO"), can, abandon, now, ms: Belt.wrapMs(tuningValues, hands), pick: dh ? dh.seq : undefined });
    if (line && net) net.send(line);
  }
  // (slice 5) This frame of the player's strap (a worn piece dragged to the
  // feet, a loose one onto the doll): it runs while the doll is open, as
  // the wrap does while O is held, and stops with an attack, a block, a
  // lock, the doll closed or the posture's no.
  function strapFrame(now) {
    const hands = (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0);
    const can = !fp.locked && !input.panel && hands > 0 && (strapState.since !== null || Down.allows(downOf(PLAYER).state, "wrap"));
    const abandon = !!fp.swing || !!(playerGuard && playerGuard.up);
    const line = Doll.strapFrame(strapState, { held: input.tab && strapAsk !== null, can, abandon, now, ms: Doll.strapMs(tuningValues, hands, strapAsk ? (strapAsk.what === Doll.STRIP ? strapAsk.target : strapAsk.piece) : undefined), body: PLAYER, what: strapAsk ? strapAsk.what : null, target: strapAsk ? strapAsk.target : null });
    if (!line) return;
    if (net) net.send(line);
    playerStrapAt = now;
    if (/-(done|stop)\b/.test(line)) strapAsk = null;
  }
  // (slice 5) This frame of the clone's strap: while its hazard layer says
  // its armour sinks it (Hazard's `shed`), it takes the heaviest kind off,
  // by the player's rule and lines.
  function cloneStrapFrame(now) {
    const caps = cb.rec.caps ? cb.rec.caps.caps : 0;
    const hands = (caps & 1) + ((caps >> 1) & 1);
    const line = Doll.strapFrame(cb.strap, { held: cb.shedWant !== null, can: !cb.f.locked && hands > 0, abandon: !!cb.f.swing, now, ms: Doll.strapMs(tuningValues, hands, cb.shedWant), body: cb.id, what: Doll.STRIP, target: cb.shedWant });
    if (!line) return;
    if (net) net.send(line);
    cb.strapAt = now;
    if (/-done\b/.test(line)) cb.shedDone.add(cb.strap.target);
  }
  const bandsShown = new Map([[PLAYER, "[]"], [CLONE, "[]"]]);
  const beltBones = Array.from({ length: 10 }, () => new Float32Array(16));
  const woundList = () => Array.from(blood.wounds.values(), (rec) => rec.w);
  // (performance pass, slice 2) body `id`'s look now: its pallor, bands and
  // cold (a fighter's; none for anything else), noted as shown
  function lookNow(id) {
    if (id !== PLAYER && !npcs.has(id)) return { pale: 0, bands: [], cold: 0 };
    const pale = paleOf(id), bands = Belt.bands(woundList(), id), cold = Cold.look(Cold.chill(coldState, id, performance.now()));
    paleShown.set(id, pale);
    bandsShown.set(id, JSON.stringify(bands));
    coldShown.set(id, cold);
    return { pale, bands, cold };
  }
  const lookBaked = new Set(); // bodies whose look is baked into their mesh (more bands than Render.MAX_BANDS, or the aid's bake)
  // (test aid, for same-frame checks and counts) bake: every look baked into
  // the mesh, as before this slice (set, then mark the bodies dirty);
  // builds: bodies built (lookBuilds: of them, for a look alone), looks:
  // looks sent without a build
  const lookAid = { bake: false, builds: 0, lookBuilds: 0, looks: 0 };
  // (performance pass, slice 5; test aid, for same-output checks and
  // before/after times) whole: every body's surface worked out whole, as
  // before the slice (no memo); builds: bodies built for their voxels or
  // looks; ms: the time of those builds in all (and the longest); again,
  // againMs: of them, the sets built before (not a body new or sent whole); check:
  // each build from the memo also worked out whole and compared, array for
  // array (checked: bodies compared, differ: those that were not the same)
  // (after the performance pass) forgot: memos let go by bodies left
  // unbuilt for MEMO_IDLE_MS (not a knob: what a body looks like does not
  // depend on it)
  const meshAid = { whole: false, builds: 0, ms: 0, longest: 0, check: false, checked: 0, differ: 0, exposedMs: 0, shellMs: 0, figures: 0, breaks: 0, again: 0, againMs: 0, shellsKept: 0, forgot: 0 };
  const MEMO_IDLE_MS = 10000;
  let memoSweptAt = -Infinity;
  window.duelMesh = (whole, check) => {
    if (whole !== undefined) meshAid.whole = !!whole;
    if (check !== undefined) meshAid.check = !!check;
    const memo = { builds: 0, full: 0, changed: 0, redone: 0, still: 0 };
    const why = {};
    for (const set of sets.values()) if (set.memo) { for (const k in memo) memo[k] += set.memo.stats[k]; for (const k in set.memo.stats.why) why[k] = (why[k] || 0) + set.memo.stats.why[k]; }
    memo.why = why;
    return { ...meshAid, memo };
  };
  const shadeBuilt = new Map(); // (slice 5) each body's shading from its figures (Voxels.look, as JSON) when last built
  const sameMesh = (a, b) => a.count === b.count && a.caps === b.caps &&
    ["parts", "positions", "colors", "normals", "ao", "bones", "bones2", "weights", "pushes", "pre", "codes", "instance"].every((f) => a[f].length === b[f].length && a[f].every((x, i) => Object.is(x, b[f][i])));
  window.duelLooks = (bake) => {
    if (bake !== undefined && !!bake !== lookAid.bake) { lookAid.bake = !!bake; for (const set of sets.values()) set.dirty = true; }
    return { ...lookAid, baked: [...lookBaked] };
  };
  // Body `id`'s belt rolls, drawn on its body posed by `bones`; a slot
  // emptied frees its drawn body.
  // (blood, slice 4) the spilled intestines of the two bodies' wounds,
  // drawn as 920 + 5 × (body − 1) + k (k < 5) hanging from each wound
  const SPILL = "spill";
  // (deathmatch, slice 6: the extras' spills, 3 to MAX_FIGHTERS, drawn as
  // SPILL_EXTRA + 5 × body + k, clear of the belts' and the mark's ids; each
  // matrix made when first wanted: a bot's spilled gut threw every frame)
  const SPILL_EXTRA = 7500000, spillBones = new Map();
  const spillId = (id, k) => (id <= 2 ? 920 + 5 * (id - 1) + k : SPILL_EXTRA + 5 * id + k);
  // (expressive gibs, Ed 2026-12-17: "the spilled organs when the body's
  // core is cut or shot or torn open" want more emphasis) Each spilled
  // loop now swings as it hangs (its own phase, turned a little apart from
  // the others), and a wound newly spilled throws a gush: loops of gut and
  // lumps of offal tumbling out onto the ground with a sheet of blood.
  // Organ voxels torn from the core by any blow or round (organTorn, from
  // a `changes` frame) throw their own chunks too, as many as were taken.
  const spillSeen = new Set(), organTears = [], FRESH_SPILL = { gut: 30, offal: 6, purple: 6 };
  const ORGAN_TISSUE = new Map([[5, "brain"], [6, "offal"], [7, "offal"], [8, "gut"], [13, "gut"], [14, "gut"], [15, "purple"], [16, "purple"]]); // (brain, heart, lung, gut, stomach, intestine, liver, spleen: readout.js T)
  const STRANDS = "strands", BRAIN = "brain";
  // brainOut: body → { n (brain voxels taken), made (its set's madeAt) }:
  // past BRAIN_MIN its newest head wound shows brain spilling (drawGore)
  const brainOut = new Map(), BRAIN_MIN = 4, HEAD_PART = 0;
  function organTorn(body, changes) {
    if (HEADLESS || !Array.isArray(changes) || !(body < Pieces.FIRST_LOOSE ? fluidOf(body) === "blood" : true)) return;
    const got = { gut: 0, offal: 0, purple: 0, brain: 0 };
    let sx = 0, sy = 0, sz = 0, part = -1, m = 0;
    for (const c of changes) {
      const kind = c.removed ? ORGAN_TISSUE.get(c.tissue) : undefined;
      if (!kind) continue;
      got[kind]++;
      if (part < 0) part = c.part;
      if (c.part === part) { sx += c.x; sy += c.y; sz += c.z; m++; }
    }
    const n = got.gut + got.offal + got.purple + got.brain;
    if (!n) return;
    if (got.brain) {
      const set = sets.get(body), made = set ? set.madeAt || 0 : 0, b = brainOut.get(body);
      brainOut.set(body, { n: (b && b.made === made ? b.n : 0) + got.brain, made });
    }
    const cell = [sx / m, sy / m, sz / m], o = Math.hypot(cell[0], cell[2]) > 0.5 ? [cell[0], 0, cell[2]] : [0, 0, 1], ol = Math.hypot(...o);
    organTears.push({ body, part, cell, out: o.map((x) => Math.round((1000 * x) / ol)), got, t: performance.now() });
    while (organTears.length > 16) organTears.shift();
  }
  // A gush out of `at` along unit `d`: `got` ({ gut, offal, purple, brain,
  // scrap }: how many of each) tumbling out, and `blood0` drops.
  function gush(at, d, got, blood0) {
    const place = Place.current(), g = place ? Place.groundAt(place, at[0], at[2], at[1], 0) : null;
    const floor = g === null || g === undefined ? -Infinity : g + 0.02;
    const out = [d[0] * 0.8, d[1] * 0.8 + 0.35, d[2] * 0.8];
    for (const kind of ["gut", "offal", "purple", "brain", "scrap"]) if (got[kind] > 0) Gun.throwDebris(debris, kind, at, out, got[kind], kind === "scrap" ? 3.2 : 2.3, 0.55, floor);
    const cap = Math.max(bloodKnobs.max_drops, GUN_DROPS);
    Blood.spray(blood, at, out, blood0, 3.0, 0.6, cap);
    Blood.spray(blood, at, [d[0] * 0.3, -1, d[2] * 0.3], Math.round(blood0 * 0.6), 1.2, 0.5, cap); // (a sheet pouring down)
  }
  // A foot down at `p` pops the gibs under it: each bursts into scraps and
  // a splat of blood (Ed: "if they're stepped on ... they might pop").
  function squashGibs(p) {
    if (HEADLESS || !debris.count) return;
    const popped = Gun.squash(debris, p);
    if (!popped.length) return;
    const cap = Math.max(bloodKnobs.max_drops, GUN_DROPS);
    for (const q of popped) {
      const at = [q.p[0], q.p[1] + 0.03, q.p[2]];
      Gun.throwDebris(debris, "scrap", at, [0, 1, 0], 4, 2.2, 0.9, q.p[1]);
      Blood.spray(blood, at, [0, 1, 0], 70, 2.0, 0.9, cap);
    }
  }
  window.duelGush = (at, d = [0, 0, 1]) => gush(at, d, FRESH_SPILL, 320);
  window.duelSquash = (p) => squashGibs(p); // (browser checks) a foot down at `p` // (browser checks) a fresh spill's gush at `at`
  function drawSpills(bodies, posed) {
    const metres = (voxelMm || 25) / 1000, now = performance.now();
    while (organTears.length) {
      const t = organTears.shift();
      if (now - t.t > 800) continue;
      const at = placeWound(t, posed, metres);
      const k = t.got, more = (n) => (n ? Math.min(14, 2 + Math.round(1.5 * n)) : 0);
      if (at) gush(at.p, at.d, { gut: k.gut ? Math.min(28, 3 + 2 * k.gut) : 0, offal: more(k.offal), purple: more(k.purple), brain: more(k.brain) }, Math.min(260, 40 + 12 * (k.gut + k.offal + k.purple + k.brain)));
    }
    for (const id of bodyIds()) {
      const mine = Organs.spills(woundList(), id);
      for (let k = 0; k < 5; k++) {
        const drawId = spillId(id, k), w = mine[k];
        const at = w ? placeWound(w, posed, metres) : null;
        if (!at) { if (itemShown.has(drawId)) dropSet(drawId); continue; }
        const key = `${id}:${w.seq}`;
        if (!spillSeen.has(key)) {
          spillSeen.add(key);
          if (spillSeen.size > 256) spillSeen.delete(spillSeen.values().next().value);
          const set = sets.get(id);
          if (!HEADLESS && set && now - (set.madeAt || 0) > 1500) gush(at.p, at.d, FRESH_SPILL, 320); // (a fresh spill, not one seen on connect)
        }
        if (!spillBones.has(drawId)) spillBones.set(drawId, new Float32Array(16));
        const m = spillBones.get(drawId);
        Organs.swing(m, now / 1000, id * 1.7 + k * 2.3, k);
        for (let r = 0; r < 3; r++) m[12 + r] = at.p[r] + at.d[r] * 0.02;
        if (showWeapon(drawId, SPILL, false)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
      }
    }
    drawGore(bodies, posed, metres, now);
  }
  // (expressive gibs, Ed 2026-12-17: for "truly destructive wounds") Every
  // cut-off face (a severed wound of STUMP_MIN voxels or more: a limb off,
  // a body cut in two), on a body or its piece, hangs strands of torn
  // muscle; a face across the torso or hips hangs the spilled gut as
  // well; a head that has lost BRAIN_MIN brain voxels hangs brain from its
  // newest wound. A face newly seen throws its own gush. Drawn ids from
  // GORE_DRAW, one per wound and kind while shown (at most GORE_MAX).
  const GORE_DRAW = 9000000, GORE_MAX = 48, STUMP_MIN = 6, goreIds = new Map(), goreBones = new Map(), goreFree = [];
  let goreNext = 0;
  const CORE_PARTS = [2, 3]; // (torso, hips: readout.js)
  function drawGore(bodies, posed, metres, now) {
    const want = [], list = woundList();
    for (let i = list.length - 1; i >= 0 && want.length < GORE_MAX; i--) {
      const w = list[i];
      if (!w.severed || !((w.size | 0) >= STUMP_MIN)) continue;
      if (w.body < Pieces.FIRST_LOOSE && fluidOf(w.body) !== "blood") continue;
      want.push({ w, kind: STRANDS });
      if (CORE_PARTS.includes(w.part)) want.push({ w, kind: SPILL });
    }
    for (const [body, b] of brainOut) {
      const set = sets.get(body);
      if (!set || set.madeAt !== b.made) { brainOut.delete(body); continue; }
      if (b.n < BRAIN_MIN || want.length >= GORE_MAX) continue;
      let head = null;
      for (const w of list) if (w.body === body && w.part === HEAD_PART) head = w;
      if (head) want.push({ w: head, kind: BRAIN });
    }
    const shown = new Set();
    want.forEach(({ w, kind }, n) => {
      const key = `${w.body}:${w.seq}:${kind}`;
      const at = placeWound(w, posed, metres);
      if (!at) return;
      if (!goreIds.has(key)) {
        goreIds.set(key, goreFree.length ? goreFree.pop() : GORE_DRAW + goreNext++);
        const set = sets.get(w.body);
        if (!HEADLESS && set && now - (set.madeAt || 0) > 1500) {
          gush(at.p, at.d, kind === SPILL ? FRESH_SPILL : kind === BRAIN ? { brain: 8, scrap: 4 } : { scrap: 8, offal: 2 }, kind === STRANDS ? 140 : 300);
        }
      }
      const id = goreIds.get(key);
      shown.add(key);
      if (!goreBones.has(id)) goreBones.set(id, new Float32Array(16));
      const m = goreBones.get(id);
      Organs.swing(m, now / 1000, w.body * 0.9 + (w.seq | 0) * 1.3, kind === SPILL ? 2 : n % 5);
      for (let r = 0; r < 3; r++) m[12 + r] = at.p[r] + at.d[r] * 0.015;
      if (itemShown.has(id) && itemShown.get(id) !== kind) dropSet(id);
      if (showWeapon(id, kind, false)) bodies.push({ id, bones: m, rest: swordRest, hide: NO_HIDE });
    });
    for (const [key, id] of goreIds) {
      if (shown.has(key)) continue;
      if (itemShown.has(id)) dropSet(id);
      goreIds.delete(key);
      goreFree.push(id);
    }
  }
  function drawBelt(bodies, id, bones) {
    const mine = belts.get(id) || [];
    for (let slot = 0; slot < Belt.SLOTS; slot++) {
      const drawId = Belt.drawId(id, slot);
      // (inventory, slice 1: or a small thing in that pouch, drawn as itself)
      const small = (pouches.get(id) || []).find((r) => r.slot === slot);
      const has = mine.some((r) => r.slot === slot) || !!small;
      if (!has) { if (itemShown.has(drawId)) dropSet(drawId); continue; }
      if (small && itemShown.has(drawId) && itemShown.get(drawId) !== small.weapon) dropSet(drawId);
      const m = Belt.matrix(rig, bones, slot, beltBones[5 * (id - 1) + slot]);
      if (m && showWeapon(drawId, small ? small.weapon : Belt.ROLL, false)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
    }
  }
  // (The gun range, slice 2) body `id`'s chest rig: the magazines in its
  // pouches (belt slots RIG_FIRST.., the server's `gun::RIG_FIRST`), drawn
  // in a row across the front of the chest, over the armour. Drawn ids
  // 910..921: RIG_DRAW + RIG × (body − 1) + pouch (bodies 1, 2 only).
  const RIG_FIRST = 8, RIG = 6, RIG_DRAW = 910, rigBones = Array.from({ length: 2 * RIG }, () => new Float32Array(16));
  function rigMatrix(bones, k, out) {
    const torso = rig ? rig.parts.findIndex((p) => p.id === "torso") : -1;
    if (torso < 0) return null;
    const o = 16 * torso, at = [-0.15 + 0.06 * k, 0.1, 0.22];
    for (let i = 0; i < 12; i++) out[i] = bones[o + i];
    for (let r = 0; r < 3; r++) out[12 + r] = bones[o + 12 + r] + bones[o + r] * at[0] + bones[o + 4 + r] * at[1] + bones[o + 8 + r] * at[2];
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }
  function drawRig(bodies, id, bones) {
    if (id < 1 || id > 2) return;
    const mine = pouches.get(id) || [];
    for (let k = 0; k < RIG; k++) {
      const drawId = RIG_DRAW + RIG * (id - 1) + k, h = mine.find((r) => r.slot === RIG_FIRST + k);
      if (!h || !models.has(h.weapon)) { if (itemShown.has(drawId)) dropSet(drawId); continue; }
      if (itemShown.has(drawId) && itemShown.get(drawId) !== h.weapon) dropSet(drawId);
      const m = rigMatrix(bones, k, rigBones[RIG * (id - 1) + k]);
      if (m && showWeapon(drawId, h.weapon, false)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
    }
  }
  // (inventory, slice 1) what hangs on body `id`'s right hip and back
  // strap, drawn on its body posed by `bones`
  function drawHung(bodies, id, bones) {
    const mine = hung.get(id) || [];
    // (inventory, slice 2: the quiver on its place, over the right shoulder
    // where its arrows are drawn, Bow.quiverAt)
    {
      const drawId = HUNG_DRAW + 4 + (id - 1), h = mine.find((r) => r.spot === QUIVER_SPOT);
      const m = h ? quiverMatrix(bones, hungAt(4 + (id - 1))) : null;
      if (m && showItem(drawId, h.item, QUIVER_ITEM, 0, true)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
      else if (itemShown.has(drawId)) dropSet(drawId);
    }
    // (inventory, slice 3: the pack on the back, below the quiver)
    {
      const drawId = HUNG_DRAW + 6 + (id - 1), h = mine.find((r) => r.spot === PACK_SPOT);
      const m = h ? packMatrix(bones, hungAt(6 + (id - 1))) : null;
      if (m && showWeapon(drawId, models.has(h.weapon) ? h.weapon : PACK_ITEM, false)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
      else if (itemShown.has(drawId)) dropSet(drawId);
    }
    for (let spot = 0; spot < 2; spot++) {
      const drawId = HUNG_DRAW + 2 * (id - 1) + spot, h = mine.find((r) => r.spot === spot);
      const row = h && arms.weapons[h.weapon], model = row ? models.get(h.weapon) : null;
      if (!model || !model.cells.length) { if (itemShown.has(drawId)) dropSet(drawId); continue; }
      const m = Attack.stowMatrix(rig, bones, row, (voxelMm || 25) / 1000, hungAt(2 * (id - 1) + spot), spot);
      if (m && showItem(drawId, h.item, h.weapon, 0, true)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
    }
  }
  // Body `id`'s stowed item, drawn as `drawId` on its body posed by
  // `bones` (into `out`), or its drawn body freed when nothing is stowed.
  function drawStowed(bodies, id, drawId, bones, out) {
    const s = stowed.get(id), row = s && arms.weapons[s.weapon], model = row ? models.get(s.weapon) : null;
    if (!model || !model.cells.length) {
      if (itemShown.has(drawId)) dropSet(drawId);
      return;
    }
    const m = Attack.stowMatrix(rig, bones, row, (voxelMm || 25) / 1000, out);
    if (m && showItem(drawId, s.item, s.weapon, 0, true)) bodies.push({ id: drawId, bones: m, rest: swordRest, hide: NO_HIDE });
  }

  // ---- the bow (ranged, part 1, slice 1; bow.js) ----
  // Where each arrow is (the `floor` frame's `arrows`: arrow → { kind, … }),
  // the player's draw ({ hand, since, arrow, bow }, or null), when its next
  // arrow is nocked (ms, performance.now's), the arrows it has loosed and
  // flies here (arrow → { s: { p, v } m and m/s, born, done }), and each
  // arrow's drawn matrix.
  let arrowsBy = new Map(), bowDraw = null, bowReadyAt = 0;
  const flying = new Map(), arrowBones = Array.from({ length: Bow.DRAWS }, () => new Float32Array(16));
  const arrowDraw = new Map(); // (inventory, slice 2) arrow → its draw id, while drawn
  // (the hit mark: where the arrow would land now, null when none)
  let bowMark = null;
  const bowKnobs = () => Bow.knobs(tuningValues);
  // (slice 1b: the draw seen) how each body's draw looks (Bow.showStep),
  // its pose this frame (Bow.pose's, the body's frame; none when not
  // posed), where its bow, string and arrow are drawn (world: { nock, dir,
  // palm, arrow }), and this frame's thin lines (Render's ribbons: the
  // strings, the arrows in flight, their streaks)
  const bowShows = new Map([[PLAYER, Bow.showNew()], [CLONE, Bow.showNew()]]), bowPosed = new Map(), bowWorld = new Map();
  const ribbons = { data: new Float32Array(Bow.RIBBON_FLOATS * 6 * 600), count: 0 };
  // (modern guns) the plasma's ribbons, drawn added as light (Render's glows)
  const glows = { data: new Float32Array(Bow.RIBBON_FLOATS * 6 * 1500), count: 0 };
  // A bow's model drawn in the pose: its voxels without the string (drawn
  // bent instead), from the item's own voxels while they are known: { key,
  // parts (Bow.bowParts), set }; null.
  const bowModels = new Map();
  function bowModelOf(item, weapon) {
    const own = itemModel(item), model = own || models.get(weapon), row = arms && arms.weapons[weapon];
    if (!model || !row || voxelMm === null) return null;
    const key = own ? `bowpose:${item}:${own.ver}` : `bowpose:${weapon}`;
    let b = bowModels.get(key);
    if (!b) {
      if (bowModels.size > 16) bowModels.clear();
      const parts = Bow.bowParts(model.cells, Math.max(1, Math.round((Number(row.grip_mm) || 60) / voxelMm))), set = Voxels.create();
      for (const c of parts.keep) Voxels.put(set, 0, c.x, c.y, c.z, 0, 0, c.rgb);
      b = { key, parts, set };
      bowModels.set(key, b);
    }
    return b;
  }
  // How far behind the grip the string rests (m), by the bow's model.
  function bowBrace(item, weapon) {
    const b = bowModelOf(item, weapon);
    return b && b.parts.string ? ((b.parts.grip[0] - b.parts.string.x) * voxelMm) / 1000 : 0.07;
  }
  // The bow pose on body `body`'s `angles` this frame (Bow.pose), looking
  // along `look` (world, unit) from its facing `yaw`, while it holds a bow
  // in both hands and `can` (upright, no stow running; the pose eases on
  // and off, Bow.showStep); its result kept in bowPosed.
  function bowPose(body, angles, look, yaw, can, now) {
    const k = bowKnobs(), st = bowShows.get(body), bow0 = Bow.held(holds, arms, body);
    const bow = bow0 && Bow.spans(bow0.row) ? null : bow0; // (slice 5b: a crossbow is shouldered as a gun, gunPose)
    let share = null, cap = 1;
    if (body === PLAYER && bowDraw && bow) {
      share = Bow.sharePm(k, bowDraw.bow.row.draw_pm, muscleOf(PLAYER), now - bowDraw.since) / 1000;
      cap = Bow.capPm(k, bowDraw.bow.row.draw_pm, muscleOf(PLAYER)) / 1000;
    } else if (npcs.has(body) && npcs.get(body).drawing && bow) { // (slice 4: the clone's draw, the same pose)
      share = Bow.sharePm(k, bow.row.draw_pm, muscleOf(body), now - npcs.get(body).drawing.since) / 1000;
      cap = Bow.capPm(k, bow.row.draw_pm, muscleOf(body)) / 1000;
    }
    Bow.showStep(st, k, now, share, cap, !!bow && can);
    bowPosed.delete(body);
    if (!bow || !(st.w > 0) || !rig) return;
    const r = Bow.pose(rig, angles, Bow.phases(st, k, now), Bow.toBody(look, yaw), now / 1000, bowBrace(bow.item, bow.weapon), st.w);
    if (r) bowPosed.set(body, r);
  }
  // Whether body `body`'s bow is drawn in the pose this frame (else in its
  // hand, as any held weapon).
  const bowShown = (body) => bowPosed.has(body) && bowShows.get(body).w >= 0.5;
  // The bow of body `body` drawn in the pose (bones `bones`, facing `yaw`):
  // without its string, its handle in the bow hand's palm, along the look;
  // the string a ribbon from tip to tip, bent back to the string hand
  // while it holds it (never ahead of where it rests). Notes where the
  // arrow on it goes (bowWorld). Drawn as POSED_IDS[body].
  const POSED_IDS = { [1]: 930, [2]: 931 }, posedBones = { [1]: new Float32Array(16), [2]: new Float32Array(16) };
  function bowDrawPosed(bodies, body, bones, yaw) {
    const id = POSED_IDS[body], r = bowPosed.get(body), bow = Bow.held(holds, arms, body);
    bowWorld.delete(body);
    const b = r && bow && bowShown(body) && rig ? bowModelOf(bow.item, bow.weapon) : null;
    const grip = b ? Bow.palmAt(rig, bones, "left") : null, palm = b ? Bow.palmAt(rig, bones, "right") : null;
    if (!b || !grip || !palm) { if (itemShown.has(id)) dropSet(id); return; }
    const metres = voxelMm / 1000, d = Bow.toWorld(r.ln.d, yaw), up = Bow.toWorld(r.ln.up, yaw);
    const m = Bow.bowMatrix(grip, d, up, b.parts.grip, metres, posedBones[body]);
    if (showRackModel(id, b.key, b.set)) bodies.push({ id, bones: m, rest: swordRest, hide: NO_HIDE });
    const s = b.parts.string, rest = s ? Bow.cellAt(m, [s.x, b.parts.grip[1], 0], metres) : grip;
    let nock = rest;
    if (r.onString) {
      const ahead = (palm[0] - rest[0]) * d[0] + (palm[1] - rest[1]) * d[1] + (palm[2] - rest[2]) * d[2];
      if (ahead < 0) nock = palm;
    }
    if (s) {
      const top = Bow.cellAt(m, [s.x, s.hi, 0], metres), low = Bow.cellAt(m, [s.x, s.lo, 0], metres);
      const c = Bow.rgba(Bow.STRING_RGB), px = Bow.STRING_PX * (window.devicePixelRatio || 1);
      if (nock !== rest) {
        ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, top, nock, Bow.STRING_M, px, c);
        ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, nock, low, Bow.STRING_M, px, c);
      } else ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, top, low, Bow.STRING_M, px, c);
    }
    // (the arrow passes the stave on its right, Bow.STAVE_OFF)
    const right = Bow.toWorld(r.ln.right, yaw), restAt = grip.map((c, k) => c + right[k] * Bow.STAVE_OFF);
    const g = [restAt[0] - nock[0], restAt[1] - nock[1], restAt[2] - nock[2]], gl = Math.hypot(g[0], g[1], g[2]);
    bowWorld.set(body, { nock, dir: gl > 0.1 ? g.map((v) => v / gl) : d, palm, arrow: r.arrow });
  }
  // the floor frame's arrows: one the server has put down is no longer flown here
  // (another page's round, a ghost, flies on to where it meets the place: Gun.applyAmmo)
  function bowFloor(arrows) {
    arrowsBy = arrows;
    for (const [id, f] of Array.from(flying)) {
      if (f.ghost && f.fuseAt === undefined) continue;
      const a = arrows.get(id);
      if (a && a.kind === "flying") f.confirmed = true;
      else if (f.confirmed || (a && a.kind !== "quiver")) flying.delete(id);
    }
  }
  // A refused loose: its arrow is not flown here (the server keeps it in
  // the quiver); a refused nock: no draw. Whether the message was the bow's.
  function bowRefused(message) {
    if (message.startsWith("loose: ")) { for (const [id, f] of flying) if (!f.confirmed) flying.delete(id); return true; }
    if (message.startsWith("nock: ")) { bowDraw = null; return true; }
    // (firearms, slice 1: a refused shot is not flown here; a refused reload ends it here)
    if (message.startsWith("fire: ")) { Gun.refused(flying, message); return true; }
    if (message.startsWith("reload: ")) { gunReload.since = null; heldSound(`loading:${PLAYER}`, "loading", null, null); return true; }
    // (slice 3: a refused pull ends it here; a refused pull from the fallen is harmless)
    if (/^pull(-done)?: /.test(message)) { pullState.since = null; console.warn(message); return true; }
    return /^(letdown|shot|land|fetch|pull-stop|pull-from): /.test(message);
  }
  function bowLetDown() {
    if (!bowDraw) return;
    bowDraw = null;
    if (net) net.send("letdown 1");
    lineSound("letdown 1", performance.now()); // (the sound pass, slice 2)
  }
  const shoulderAim = (from, look, yaw) => centreAim(shoulderCamera(from, look, yaw));
  const drawnAim = () => rangedAim;
  // The way the player aims (unit, world): the look in first and third
  // person; in overhead at the hovered part, else at chest height above the
  // floor under the cursor.
  function bowAim(from, firing = false, pressLook = null) {
    if (Input.over(input)) {
      const to = hover ? hover.centre : overAim.floor ? [overAim.floor[0], 1.2, overAim.floor[2]] : null;
      if (to) {
        const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], l = Math.hypot(d[0], d[1], d[2]);
        if (l > 0.05) return d.map((c) => c / l);
      }
      const y = playerPose.yaw;
      return [-Math.sin(y), 0, -Math.cos(y)];
    }
    // The HUD's aim is from the previous frame. Fire along the click's
    // direction (the live one for held fire) before applying recoil.
    // From the shoulder, converge on the freshly aimed point. Only the
    // drawn grip/preview can reuse the last raycast.
    return Input.rangedDirection(input, from, pressLook, firing ? shoulderAim : drawnAim);
  }
  // ---- (ranged grips and aiming, 2026-12-08) the crosshair and the zoomed aim ----
  // With a gun or a bow in hand, in first or third person: a crosshair in
  // the screen's middle; shots go toward what it is on (centreAim: the
  // first block or body along the camera's middle line past the eye), so
  // third person aims true too; it reddens over a body and ticks when a
  // shot of the player's meets one. F held (in place of the guard) raises
  // the gun to the eye and zooms the view AIM_ZOOM times, at a walk.
  let lastCam = null, rangedAim = null, aimUp = 0, aimT = 0, hitTickAt = -Infinity;
  const AIM_ZOOM = 2, AIM_EASE_MS = 140, AIM_FAR = 150, TICK_MS = 250;
  const CLONE_R = 0.22, CLONE_H = 1.85;
  const SHOULDER_BACK = 2, SHOULDER_OUT = 0.55, SHOULDER_UP = 0.2; // (m: the third-person camera with a gun or bow up)
  const rangedUp = () => !!(arms && (Gun.held(holds, arms, PLAYER) || Bow.held(holds, arms, PLAYER)));
  const aimWanted = () => !Input.over(input) && !fp.locked && Input.blockHeld(input) && rangedUp() && Down.allows(downOf(PLAYER).state, "guard");
  function aimEase(now) {
    const dt = Math.max(0, Math.min(100, now - (aimT || now)));
    aimT = now;
    aimUp = aimWanted() ? Math.min(1, aimUp + dt / AIM_EASE_MS) : Math.max(0, aimUp - dt / AIM_EASE_MS);
  }
  // (modern guns: the held gun's own zoom, the sniper's scope)
  const aimZoom = () => { const g = Gun.held(holds, arms, PLAYER); return (g && Gun.zoomOf(g.row)) || AIM_ZOOM; };
  const aimFov = () => cam.fov_deg / (1 + (aimZoom() - 1) * aimUp);
  const aimWalk = (sample) => (aimUp > 0 ? Belt.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, 1000) : sample);
  // The first thing along the camera's middle line: { point, body (CLONE
  // or null), t (m from the camera) }; the far point when nothing.
  function centreAim(camera = lastCam) {
    if (!camera || Input.over(input)) return null;
    const { pos, dir, skip } = camera, from = pos.map((v, k) => v + dir[k] * skip);
    const m = Place.ray(Place.current(), from, dir, AIM_FAR - skip);
    let t = m ? skip + m.t : AIM_FAR, body = null;
    // (the clone: an upright capsule round its feet)
    const c = cb.state.pos, alive = sets.has(CLONE);
    if (alive && c) {
      const ox = pos[0] - c[0], oz = pos[2] - c[2], a = dir[0] * dir[0] + dir[2] * dir[2];
      const b = ox * dir[0] + oz * dir[2], q = ox * ox + oz * oz - CLONE_R * CLONE_R, disc = b * b - a * q;
      if (a > 1e-9 && disc >= 0) {
        const t0 = (-b - Math.sqrt(disc)) / a, t1 = (-b + Math.sqrt(disc)) / a;
        for (const tc of [t0, t1]) {
          if (!(tc > skip && tc < t)) continue;
          const y = pos[1] + dir[1] * tc;
          if (y >= c[1] && y <= c[1] + CLONE_H) { t = tc; body = CLONE; break; }
        }
      }
    }
    return { point: pos.map((v, k) => v + dir[k] * t), body, t };
  }
  // Where an arrow leaves from: in front of the eye along the aim.
  const bowFrom = (dir) => { const e = standEye || [player.p[0], player.p[1] + 1.6, player.p[2]]; return [e[0] + dir[0] * 0.45, e[1] - 0.08 + dir[1] * 0.45, e[2] + dir[2] * 0.45]; };
  // This frame's presses while the player holds a bow in both hands: a
  // press nocks and draws (`nock 1`), letting it go looses (`loose …`) or,
  // under a quarter drawn, lets it down. No swing is made of it.
  function bowInput(inp, now) {
    const bow = Bow.held(holds, arms, PLAYER);
    if (!bow) { bowLetDown(); return; }
    const k = bowKnobs();
    if (inp.pressed) {
      if (bowDraw && bowDraw.spanned && !bowDraw.fresh) bowDraw.fire = true; // (slice 5b: a spanned crossbow looses at a press)
      if (!bowDraw && now >= bowReadyAt && !fp.swing && Down.allows(downOf(PLAYER).state, "throw") && !Lodged.armHindered(arrowsBy, PLAYER)) { // (slice 3: an arrow in an arm draws no bow)
        const q = Bow.quiver(arrowsBy, quiverOf(PLAYER, bow.item)); // (inventory, slice 2)
        if (q.length && net && net.send("nock 1")) { bowDraw = { hand: inp.pressed.hand, since: now, arrow: q[0].arrow, bow }; lineSound("nock 1", now); } // (the sound pass, slice 2)
      }
      inp.pressed = null;
      fp.early = null;
    }
    // (ranged part 3, slice 5b: a crossbow spans while held; let go early it
    // slips back; spanned it holds with nothing held, and the next press looses)
    if (bowDraw && Bow.spans(bow.row)) {
      if (!bowDraw.spanned && Bow.spanSharePm(bow.row, muscleOf(PLAYER), now - bowDraw.since) >= 1000) { bowDraw.spanned = true; bowDraw.fresh = true; }
      if (!bowDraw.spanned) { if (!Input.attackHeld(input, bowDraw.hand)) bowLetDown(); return; }
      if (bowDraw.fresh) { if (!Input.attackHeld(input, "left") && !Input.attackHeld(input, "right")) bowDraw.fresh = false; return; }
      if (!bowDraw.fire) return;
    } else if (!bowDraw || Input.attackHeld(input, bowDraw.hand)) return;
    const share = Bow.spans(bow.row) ? 1000 : Bow.sharePm(k, bow.row.draw_pm, muscleOf(PLAYER), now - bowDraw.since);
    const arrow = bowDraw.arrow;
    bowDraw = null;
    if (share < k.leastPm) { if (net) net.send("letdown 1"); lineSound("letdown 1", now); return; }
    const dir = bowAim(standEye || player.p, true, Bow.spans(bow.row) ? inp.pressLook : null), from = bowFrom(dir);
    const v = Bow.leaving(dir, bow.row.speed_mm_s / 1000, share / 1000, player.v);
    const mm = (a) => a.map((c) => Math.round(c * 1000)).join(" ");
    const line = `loose 1 ${arrow} ${Math.floor(share)} ${mm(from)} ${dir.map((c) => Math.round(c * 1000)).join(" ")} ${mm(player.v || [0, 0, 0])}`;
    if (net && net.send(line)) {
      flying.set(arrow, { s: { p: from, v }, born: now, done: false, trail: HEADLESS ? null : [Bow.blade(from, v).base], bolt: Bow.spans(bow.row) }); // (headless, no streak is drawn: no trail)
      Bow.loosed(bowShows.get(PLAYER), now); // (slice 1b: the string snaps forward)
      noiseAt("bow", handsOf(PLAYER) || from, undefined, PLAYER, 1, { ...bowSound(bow), stage: "loose", share: share / 1000 }); // (the sound pass, slice 2)
    }
    bowReadyAt = now + k.nockMs;
  }
  // The walk while drawing: no run, dash or jump.
  // (throwing, slice 1: and while winding up a throw)
  const bowWalk = (sample) => ((bowDraw && !bowDraw.spanned) || throwWinds.has(PLAYER) ? Belt.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, 1000) : sample);
  // Holding a draw costs wind; out of wind, it falls back.
  function bowWind(frameMs, now) {
    if (!bowDraw || Bow.spans(bowDraw.bow.row)) return; // (slice 5b: spanning or spanned costs no wind to hold)
    const k = bowKnobs(), share = Bow.sharePm(k, bowDraw.bow.row.draw_pm, muscleOf(PLAYER), now - bowDraw.since);
    Wind.spend(playerWind, Bow.holdCost(k, bowDraw.bow.row.draw_pm, muscleOf(PLAYER), share, frameMs / 1000), now, windKnobs);
    if (playerWind.wind <= 0) bowLetDown();
  }
  // Each arrow the player flies, a frame on: stepped finely, tested against
  // the bodies the player fights and their held weapons (a meeting sends
  // `shot <arrow>` and a strike line along its flight on through them) and
  // against the room (`land <arrow>` where it rests).
  // How long a flight's streak is drawn (m): (slice 2b) a beam's whole
  // line, a round's tracer, an arrow's streak.
  const trailM = (f, k) => (f.beam ? Gun.BEAM_M : f.round || !k ? Gun.TRACER_M : k.streakM);
  function bowFly(now, dt) {
    if (!flying.size || !arms || !arms.weapons.arrow) return;
    const k = bowKnobs(), arrowC = Bow.dragPerM(k, Bow.massKg(arms)), arrowRow = arms.weapons.arrow;
    const arrowReach = Cut.reach(arrowRow, voxelMm || 25, true);
    // (slice 4: each arrow against the bodies its archer fights, the player's or the clone's)
    const against = new Map();
    const of = (by) => {
      if (!against.has(by)) { const F = npcs.has(by) ? npcs.get(by).f : fp; against.set(by, { F, bodies: placedBodies(F).filter((v) => v.placed && v.id !== by), solids: foeSolids(F) }); }
      return against.get(by);
    };
    const wet = Water.flight(water, now, waterKnobs);
    for (const [arrow, f] of flying) {
      if (f.done) continue;
      if (f.fuseAt !== undefined && fragFuse(arrow, f, dt, wet, now)) continue; // (a thrown hand grenade: at rest, or its fuse out)
      if (f.ghost) { ghostFlies(f, dt, wet, now); continue; } // (Shellshock: another page's round)
      const { F, bodies, solids } = of(f.by || PLAYER);
      const by = f.by || PLAYER, what = f.round ? "round" : f.bolt ? "bolt" : "arrow"; // (the sound pass, slice 2)
      if (now - f.born > 15000) { f.done = true; continue; }
      if (f.beam && now - f.born > Gun.BEAM_RANGE_MS) { f.done = true; f.doneAt = now; continue; } // (slice 2b: a beam reaches so far)
      // (firearms, slice 1: a round flies by its own row, drag and length)
      const row = f.weapon ? arms.weapons[f.weapon] || arrowRow : arrowRow, reach = f.weapon ? Cut.reach(row, voxelMm || 25, true) : arrowReach;
      const c = f.c !== undefined ? f.c : arrowC;
      // (modern guns, slice 2a: an overcharged bolt bends toward its body)
      if (f.home !== undefined && f.home !== null) { const hv = placedAll().find((v) => v.id === f.home), hm = boltMiddle(hv); if (hm) f.s = { ...f.s, v: Gun.steer(f.s.v, f.s.p, hm, dt) }; }
      // (hazards, slice 2: into the water it keeps little of its speed and slows fast)
      // (Rust core, slice 4: each step's first touch on the bodies with it, Bow.flyTouching)
      // (slice 2b: a beam goes on through block after block within the frame)
      for (let pass = 0; pass < (f.beam ? 16 : 1); pass++) {
      if (pass && !f.again) break;
      f.again = false;
      for (const seg of Bow.flyTouching(f.s, dt, c, wet, waterKnobs.arrow, windAt(f.s.p), f.len, bodies, reach)) { // (weather, slice 4: carried by the wind)
        missilePasses(f, seg, by, what === "round"); // (the sound pass, slice 2: a hiss passing near, a splash)
        missileWet(f, seg, wet, by, what);
        const a = Bow.blade(seg.from.p, seg.from.v, f.len), b = Bow.blade(seg.to.p, seg.to.v, f.len);
        let hit = seg.hit;
        const w = Bout.weaponTouch(a, b, solids, row), foe = foeOf(F);
        const fv = foe && bodies.find((v) => v.id === foe.id);
        if (w && fv && (!hit || w.u < hit.u)) hit = { u: w.u, v: fv, w };
        const m = Bow.meets(seg.from.p, seg.to.p);
        if (f.weapon === Gun.NAPALM && (hit || m)) { // (modern guns, slice 4: fuel spills and burns where it lands)
          const onBody = hit && (!m || hit.u <= m.u), u = onBody ? hit.u : m.u, at = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * u);
          // (on a wall it runs down to the floor under it, and burns there)
          if (!onBody && Math.abs(m.normal[1]) < 0.5) { const out = at.map((c, i) => c + m.normal[i] * 0.05), g = Place.groundAt(Place.current(), out[0], out[2], out[1], 0); if (g !== null && g !== undefined) { at[0] = out[0]; at[2] = out[2]; at[1] = g + 0.01; } }
          fuelLands(arrow, f, at, onBody ? hit.v.id : 0, now, true);
          break;
        }
        if (f.fuseAt !== undefined && (hit || m)) { fragBounce(f, seg, hit, m); break; } // (Ed 2026-12-18: a thrown hand grenade bounces and rolls till its fuse burns down)
        if (f.weapon === Gun.GRENADE && (hit || m)) { // (modern guns, slice 3: a grenade bursts where it lands, a body or the place)
          const u = hit && (!m || hit.u <= m.u) ? hit.u : m.u, at = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * u);
          grenadeBurst(arrow, f, at, hit && (!m || hit.u <= m.u) ? null : m, now, true);
          break;
        }
        if (hit && (!m || hit.u <= m.u)) { bowShot(arrow, f, seg, hit, now); f.doneAt = now; break; }
        if (m && f.beam) { beamMeets(arrow, f, seg, m, now); f.again = !f.done; break; } // (slice 2b: a beam cuts on through)
        if (m && f.round) {
          // (firearms, slice 2) a round meets the place's matter: a hole, chips, and on
          if (roundMeets(arrow, f, seg, m, now)) break;
          const L = Bow.landing(m, seg.to.v, k);
          if (net) net.send(`land ${arrow} ${L.at.join(" ")}`);
          f.done = true;
          f.doneAt = now;
          f.at = L.at;
          if (f.trail) Bow.trailPush(f.trail, m.at.slice(), trailM(f) + 0.1);
          break;
        }
        if (m) {
          const L = Bow.landing(m, seg.to.v, k);
          // (the arena, slice 4: the block it met takes it, before it lands)
          const mb = blockNamed(m.block);
          if (net && mb !== null) net.send(`meets ${arrow} ${mb} ${Live.surfaceOf(m.normal.map((c) => -c || 0))} point`);
          if (net) net.send(`land ${arrow} ${L.at.join(" ")}`);
          missileMeets(m, seg.to.v, by, what, "arrow", L.stuck); // (the sound pass, slice 2)
          f.done = true;
          f.doneAt = now;
          f.at = L.at;
          if (f.trail) Bow.trailPush(f.trail, Bow.blade(m.at, seg.to.v, f.len).base, trailM(f, k) + 0.1);
          break;
        }
        f.s = seg.to;
        if (f.trail) Bow.trailPush(f.trail, Bow.blade(seg.to.p, seg.to.v, f.len).base, trailM(f, k) + 0.1); // (slice 1b: where its tail has really been)
      }
      }
    }
  }
  // (Shellshock) Another page's round `f`, a tracer only: it flies as
  // rounds do and stops at the first body or block it meets, telling the
  // server nothing (its own page does).
  function ghostFlies(f, dt, wet, now) {
    if (now - f.born > (f.fuseAt !== undefined ? 15000 : 5000)) { f.done = true; return; } // (a hand grenade lies till its fuse is out)
    const row = arms.weapons[f.weapon] || arrowRow, reach = Cut.reach(row, voxelMm || 25, true);
    const bodies = Bout.placed(placedAll(), { id: f.by }, pieceKind).filter((v) => v.placed); // (every body but its shooter's: this page's own too, so it is seen to hit you)
    for (const seg of Bow.flyTouching(f.s, dt, f.c, wet, waterKnobs.arrow, windAt(f.s.p), f.len, bodies, reach)) {
      missilePasses(f, seg, f.by, true);
      let u = seg.hit ? seg.hit.u : Infinity;
      const m = Bow.meets(seg.from.p, seg.to.p);
      if (m && m.u < u) u = m.u;
      if (u <= 1) {
        const at = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * u);
        if (f.fuseAt !== undefined) { fragBounce(f, seg, seg.hit && seg.hit.u === u ? seg.hit : null, m && m.u === u ? m : null); return; } // (a thrown hand grenade: bounces; its burst comes with its fuse)
        if (f.weapon === Gun.GRENADE) { grenadeBurst(null, f, at, m && m.u === u ? m : null, now, false); return; }
        if (f.weapon === Gun.NAPALM) { fuelLands(null, f, at, 0, now, false); return; } // (modern guns, slice 3: seen to burst here too)
        if (seg.hit && seg.hit.u === u && seg.hit.v && !Gun.sears(f.weapon)) {
          ghostMet(seg.hit.v.id, at, seg.to.v, now, blowPower(f.kg, Math.hypot(...seg.to.v), f.from, at)); // (blood on every page) (modern guns: not a bolt's)
          ghostOnArmour(f, seg.hit.v, at, seg.to.v, row, reach, now); // (hits that show: sparks off armour on every page)
        }
        if (Gun.sears(f.weapon)) { // (modern guns: it glows where it seared, and what it tore flies off glowing)
          const onBody = seg.hit && seg.hit.u === u;
          searAt(at, onBody ? 4 : 2);
          if (onBody) { const sp = Math.hypot(...seg.to.v) || 1; searedGibs(at, seg.to.v.map((c) => c / sp), 30, f); }
        }
        // (bullet bites) another page's round seen carving the wall it met, as its own page does
        if (m && m.u === u && !(seg.hit && seg.hit.u === u) && m.block !== null && m.block !== undefined && m.block >= 0 && f.weapon !== Gun.BEAM_PULSE) ghostBites(f, m, seg.to.v);
        if (f.trail) Bow.trailPush(f.trail, at, trailM(f) + 0.1);
        f.done = true; f.doneAt = now; f.at = at;
        return;
      }
      f.s = seg.to;
      if (f.trail) Bow.trailPush(f.trail, Bow.blade(seg.to.p, seg.to.v, f.len).base, trailM(f) + 0.1);
    }
  }
  // ---- rounds on armour, shown (hits that show, Ed 2026-12-17) ----
  // Ed, playing Shellshock: kills took longer than he expected, and hits on
  // power armour did not show themselves. A round that meets worn armour
  // now shows it at once, on every page: sparks burst off the face, a
  // short flash lights it, and on pages other than the shooter's (which
  // hears the shot's reply) the armour rings. Where it shatters power
  // armour's ceramic the chips burst off too (shellShatters, own page; the
  // ceramic's here); one that goes on into flesh sprays blood as well
  // (gunExit, ghostTorn), so a round stopped and one through read apart.
  // armourShotAt: body → when its last flash and ring were shown (a
  // shotgun's pellets together are one).
  const armourShotAt = new Map(), ARMOUR_SHOT_SAME_MS = 60, CERAMIC_MATERIAL = 9;
  function roundOnArmour(body, at, d, much, now, heard, by, ceramic = false) {
    if (HEADLESS) return;
    const place = Place.current(), g = place ? Place.groundAt(place, at[0], at[2], at[1], 0) : null;
    const floor = g === null || g === undefined ? -Infinity : g + 0.01;
    const o = [-d[0], 0.35 - d[1], -d[2]], ol = Math.hypot(o[0], o[1], o[2]) || 1, out = o.map((x) => x / ol);
    at = at.map((c, i) => c - d[i] * 0.07); // (met.at is the body voxel under the shell: out on its face)
    Gun.throwDebris(debris, "spark", at, out, Math.round(16 + 20 * much), 5 + 4 * much, 0.75, floor);
    Gun.throwDebris(debris, "spark", at, out, Math.round(4 + 6 * much), 11 + 5 * much, 0.25, floor); // (a few fast streaks)
    if (ceramic) Gun.throwDebris(debris, "ceramic", at, out, 12, 3.4, 0.7, floor);
    if (now - (armourShotAt.get(body) ?? -Infinity) < ARMOUR_SHOT_SAME_MS) return;
    armourShotAt.set(body, now);
    if (armourShotAt.size > 64) armourShotAt.delete(armourShotAt.keys().next().value);
    flashes.push({ p: at.map((c, i) => c - d[i] * 0.04), much: 0.25 + 0.35 * much, born: now, shown: false, key: `a${++flashSeq}` });
    if (!heard) return;
    try {
      Sound.play(SoundEvents.describe("blow", at, 0, now, {
        by, contact: "point", missile: "round", momentum: 150 + 450 * much, tissue: { armor: 1 },
        armour: armourKind(body) || "plate", own: body === PLAYER || by === PLAYER,
      }), listenerView);
    } catch (e) {
      logOnce("armour shot sound", e);
    }
  }
  window.duelArmourShot = (body, at, d, much = 0.7, ceramic = true) => roundOnArmour(body, at, d, much, performance.now(), true, -1, ceramic); // (browser checks: a round on armour shown there)
  window.duelRoundBlood = (at, d, torn = 20, exit = null) => roundBlood(at, d, torn, exit); // (browser checks: a round's blood there)
  // Another page's round (`f`, a tracer) met placed body `v` at `at` going
  // `vel`: what it met first there (Hits.first, as its own page does), and
  // when that is worn armour, shown so.
  function ghostOnArmour(f, v, at, vel, row, reach, now) {
    if (HEADLESS || !v || !v.rigid) return;
    const sp = Math.hypot(vel[0], vel[1], vel[2]) || 1, d = vel.map((x) => x / sp), samples = [];
    for (let i = 0; i < 9; i++) {
      const t = -0.1 + (0.9 * i) / 8;
      samples.push(Bow.blade(at.map((c, k) => c + d[k] * t), vel, f.len));
    }
    let met = null;
    try {
      met = Hits.first(samples, [v], reach, [], row, armourOver, 4);
    } catch (e) {
      logOnce("ghost armour", e);
      return;
    }
    if (!met || met.kind !== "armour") return;
    const cover = coverOf(met.body), mv = met.voxel;
    let ceramic = false;
    if (cover && mv) for (let dx = -2; dx <= 2 && !ceramic; dx++) for (let dy = -2; dy <= 2 && !ceramic; dy++) for (let dz = -2; dz <= 2 && !ceramic; dz++) ceramic = cover.hard.get(Voxels.key(mv.part, mv.x + dx, mv.y + dy, mv.z + dz)) === CERAMIC_MATERIAL;
    roundOnArmour(met.body, met.at, d, Math.min(1, ((f.kg || 0.008) * sp) / 4), now, true, f.by, ceramic);
  }
  // (Blood on every page) Another page's round sprays here too: its own
  // page sprays from its shot's reply (gunExit, roundBores), this one when
  // its tracer met a body (ghostMet) and the server took flesh from that
  // body (ghostTorn: a `changes` frame's removed voxels), in either order
  // within GHOST_MS. A round that only met armour takes no flesh and sprays
  // nothing.
  const GHOST_MS = 600, ghostMets = [], ghostTears = new Map();
  function ghostMet(body, at, v, now, power = 0) {
    const sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((x) => x / sp);
    const torn = ghostTears.get(body);
    if (torn && now - torn.t <= GHOST_MS) { ghostTears.delete(body); ghostSpray(body, at, d, torn.n, power); return; }
    ghostMets.push({ body, at, d, t: now, power });
    while (ghostMets.length && (ghostMets.length > 32 || now - ghostMets[0].t > GHOST_MS)) ghostMets.shift();
  }
  function ghostTorn(body, changes) {
    if (HEADLESS || !Array.isArray(changes)) return;
    let n = 0;
    for (const c of changes) if (c.removed && c.tissue !== Hits.ARMOR) n++;
    if (!n) return;
    const now = performance.now(), i = ghostMets.findIndex((m) => m.body === body && now - m.t <= GHOST_MS);
    if (i < 0) { ghostTears.set(body, { n, t: now }); if (ghostTears.size > 32) ghostTears.delete(ghostTears.keys().next().value); return; }
    const m = ghostMets.splice(i, 1)[0];
    ghostSpray(body, m.at, m.d, n, m.power);
  }
  function ghostSpray(body, at, d, torn, power = 0) {
    if (body < Pieces.FIRST_LOOSE && fluidOf(body) !== "blood") return;
    const depth = Math.min(0.5, (torn * (voxelMm || 25)) / 1000);
    roundBlood(at, d, torn, at.map((c, k) => c + d[k] * depth), body, power);
  }
  // (Firearms, slice 2) Round `arrow` (flight `f`) met the place (`m`, Bow.meets)
  // in `seg`: the block takes it (`meets`, once a block), a hole is left
  // where it went in (and out), chips, splinters or dust fly back off the
  // face, and by Gun.meetBlock it ricochets (sparks) or goes on through
  // (true: it flies on from there) or stops in it (false: it lands there).
  const debris = Gun.debrisNew(), debrisOut = {};
  // (Modern guns, slice 4) Glob of fuel `arrow` (flight `f`) lands at `at`
  // (m), on body `body` (0: the place): its own page says so (`douse`); the
  // fire it starts comes back in the fire frame. Every page sees it splash.
  function fuelLands(arrow, f, at, body, now, own) {
    f.done = true; f.doneAt = now; f.at = at;
    if (f.trail) Bow.trailPush(f.trail, at.slice(), trailM(f) + 0.1);
    if (own && net) net.send(`douse ${arrow} ${at.map((c) => Math.round(c * 1000)).join(" ")} ${body | 0}`);
    if (Math.random() < 0.35) Gun.throwDebris(debris, "spark", at, [0, 1, 0], 4, 2, 1.2);
  }
  // (Modern guns, slice 3) Grenade `arrow` (flight `f`) bursts at `at` (m),
  // on the place's `m` (Bow.meets) or a body (null). Its own page says so
  // (`burst`, `own`) and knocks out the blocks the server will (its whole
  // list follows); every page sees the flash, the debris, the scorch.
  // (Ed 2026-12-18: "a small few seconds delay ... right now they just
  // immediately explode upon contact") A thrown hand grenade (`f.fuseAt`:
  // when its fuse, lit when the pin came out, burns down) does not burst
  // where it lands: it bounces off what it meets (FRAG_BOUNCE of its speed
  // back off the face, FRAG_SLIDE along it; off a body it drops at its
  // feet) and, slow on a floor, lies there. Its fuse out, it bursts where
  // it is: its own page says so (`burst`), the others see it.
  const FRAG_BOUNCE = 0.3, FRAG_SLIDE = 0.55, FRAG_REST = 1.2, FRAG_FLY_DRAW = 940, FRAG_FLY_MAX = 8;
  function fragBounce(f, seg, hit, m) {
    const onBody = hit && (!m || hit.u <= m.u), u = onBody ? hit.u : m.u, v = seg.to.v;
    const at = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * u);
    f.bounces = (f.bounces || 0) + 1;
    if (onBody) {
      // (off a body it loses nearly all its way and drops there)
      const sp = Math.hypot(...v) || 1;
      f.s = { p: at.map((c, i) => c - (v[i] / sp) * 0.12), v: [-v[0] * 0.12, Math.min(0, v[1]) * 0.1, -v[2] * 0.12] };
      return;
    }
    const n = m.normal, vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    const nv = [0, 1, 2].map((i) => (v[i] - vn * n[i]) * FRAG_SLIDE - vn * n[i] * FRAG_BOUNCE);
    const p = at.map((c, i) => c + n[i] * 0.04);
    f.lastM = m;
    if ((n[1] > 0.6 && Math.hypot(...nv) < FRAG_REST) || f.bounces > 14) { f.rest = true; f.s = { p, v: [0, 0, 0] }; return; }
    f.s = { p, v: nv };
  }
  // A thrown hand grenade's frame before it flies on: at rest it waits;
  // its fuse out, it bursts where it is (true: nothing more this frame).
  function fragFuse(arrow, f, dt, wet, now) {
    if (f.done) return true;
    if (now >= f.fuseAt) { grenadeBurst(f.ghost ? null : arrow, f, f.s.p.slice(), f.rest ? f.lastM || null : null, now, !f.ghost); return true; }
    return !!f.rest;
  }
  // The thrown hand grenades in flight or lying, drawn as the worn ones are
  // (ids FRAG_FLY_DRAW.., FRAG_FLY_MAX of them), turning as they fly.
  const fragFlyBones = Array.from({ length: FRAG_FLY_MAX }, () => new Float32Array(16));
  function drawFlyingFrags(bodies, now) {
    if (!rig || !models.has(FRAG)) return;
    let k = 0;
    for (const f of flying.values()) {
      if (f.fuseAt === undefined || f.done || !f.s || k >= FRAG_FLY_MAX) continue;
      const out = fragFlyBones[k], id = FRAG_FLY_DRAW + k++, a = f.rest ? (f.restYaw ??= (now % 6283) / 1000) : (now - f.born) / 60;
      const c = Math.cos(a), sn = Math.sin(a);
      out.set([c, 0, -sn, 0, 0, 1, 0, 0, sn, 0, c, 0, f.s.p[0], f.s.p[1] - 0.02, f.s.p[2], 1]);
      if (showWeapon(id, FRAG, false)) bodies.push({ id, bones: out, rest: swordRest, hide: NO_HIDE });
    }
    for (; k < FRAG_FLY_MAX; k++) if (itemShown.has(FRAG_FLY_DRAW + k)) dropSet(FRAG_FLY_DRAW + k);
  }
  // (Ed 2026-12-18: "a pretty long delay between them exploding near an
  // enemy and the enemy reflecting the damage") A hand grenade's fragments
  // seen meeting the bodies near the burst at once, on every page, before
  // the server's strikes (and their wounds) come back: sparks off each
  // body in the open within FRAG_SEEN_M (more the nearer), blood from the
  // nearest.
  const FRAG_SEEN_M = 6, FRAG_BLOOD_M = 3;
  function fragsSeen(at, floor) {
    for (const v of placedAll()) {
      const mid = boltMiddle(v), w = v.rigid && v.rigid.world, n = v.rigid ? v.rigid.count : 0;
      if (!mid || !w || !n) continue;
      const dist = Math.hypot(mid[0] - at[0], mid[1] - at[1], mid[2] - at[2]);
      if (dist > FRAG_SEEN_M || Bow.meets(at, mid)) continue;
      const k = Math.max(1, Math.round(8 * (1 - dist / FRAG_SEEN_M)));
      for (let j = 0; j < k; j++) {
        const i = Math.floor(Math.random() * n), p = [w[3 * i], w[3 * i + 1], w[3 * i + 2]];
        const l = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) || 1, d = p.map((c, r) => (c - at[r]) / l);
        Gun.throwDebris(debris, "spark", p, d.map((c) => -c), 6, 8, 0.8, floor);
        if (dist < FRAG_BLOOD_M) ghostSpray(v.id, p, d, 4, 1);
      }
    }
  }
  function grenadeBurst(arrow, f, at, m, now, own) {
    f.done = true; f.doneAt = now; f.at = at;
    if (f.trail) Bow.trailPush(f.trail, at.slice(), trailM(f) + 0.1);
    if (own && net) net.send(`burst ${arrow} ${at.map((c) => Math.round(c * 1000)).join(" ")}`);
    const hand = f.fuseAt !== undefined || f.hand; // (a hand grenade: its case flies apart every way, Ed 2026-12-18)
    flashes.push({ p: at.slice(), much: hand ? 3 : 1, born: now, shown: false, key: `b${++flashSeq}`, ms: hand ? Gun.BLAST_FLASH_MS * 1.8 : Gun.BLAST_FLASH_MS, size: hand ? 1.7 : 0 });
    const place = Place.current(), ground = Place.groundAt(place, at[0], at[2], at[1] + 0.2, 0), floor = ground === null || ground === undefined ? -Infinity : ground + 0.01;
    const out = m ? at.map((c, i) => c + m.normal[i] * 0.05) : at;
    for (const d of [[0, 1, 0], [1, 0.4, 0], [-1, 0.4, 0], [0, 0.4, 1], [0, 0.4, -1]]) {
      Gun.throwDebris(debris, "spark", out, d, 14, 12, 0.9, floor);
      Gun.throwDebris(debris, "stone", out, d, 10, 8, 0.9, floor);
    }
    Gun.throwDebris(debris, "earth", out, [0, 1, 0], 30, 6, 1.2, floor);
    if (hand) fragsSeen(at, floor);
    if (hand) { // (its fragments: fast sparks and scraps of its case every way, a puff of embers, more stone thrown up)
      Gun.throwDebris(debris, "spark", out, [0, 0.1, 0], 160, 45, 1, floor);
      Gun.throwDebris(debris, "scrap", out, [0, 0.2, 0], 60, 25, 1, floor);
      Gun.throwDebris(debris, "ember", out, [0, 0.6, 0], 40, 5, 0.9, floor);
      Gun.throwDebris(debris, "stone", out, [0, 1, 0], 40, 12, 0.8, floor);
    }
    if (m && m.block !== null && m.block !== undefined && m.block >= 0) {
      const ax = Math.abs(m.normal[0]) > 0.5 ? 0 : Math.abs(m.normal[1]) > 0.5 ? 1 : 2;
      Paint.hole(paint, m.block, 2 * ax + (m.normal[ax] < 0 ? 1 : 0), m.at, 2); // (a scorch where it burst)
    }
    noiseAt("blow", at, Noise.blowReach(0, true) * 3, 0, 1, { weapon: f.weapon, material: "stone", charge: 1, ricochet: false }, true);
    if (!own || place !== serverPlace) return;
    // (the blocks it knocks out, at once, in its bowl; the server cracks
    // the rest and sinks the ground)
    const B = place.blocks, O = place.orig || B, cut = [], r = Gun.BLAST_CUT;
    for (let id = place.groundCount || 0; id < place.count; id++) {
      if (place.level[id] >= Place.GONE || O[7 * id + 1] <= 0) continue;
      const lo = [B[7 * id] / 1000, B[7 * id + 1] / 1000, B[7 * id + 2] / 1000], hi = [B[7 * id + 3] / 1000, B[7 * id + 4] / 1000, B[7 * id + 5] / 1000];
      if (lo[0] > at[0] + r || hi[0] < at[0] - r || lo[2] > at[2] + r || hi[2] < at[2] - r) continue;
      if (Gun.inBowl(at, lo, hi)) cut.push(id);
    }
    if (!cut.length) return;
    const list = [...(place.changedIds || [])].map((k) => [k, place.level[k], place.drop[k]]).filter((c) => !cut.includes(c[0]));
    for (const id of cut) { list.push([id, Place.GONE, place.drop[id] | 0]); guessedBlocks.add(id); }
    placeChanged(list, now, false);
  }
  // (Modern guns, slice 2b, after Blocks' Beam) Beam pulse `arrow` met the
  // place (`m`) in `seg`: the block is cut out (`meets`, once a block: the
  // server takes it to gone and kindles what is round it); embers fly off
  // both faces and it flies on out the far side (true: the flight goes on
  // from there). The ground, which never goes, stops it with a scorch
  // (false: it ends).
  function beamMeets(arrow, f, seg, m, now) {
    const place = Place.current(), id = m.block, B = place.blocks;
    const v = seg.to.v, sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((c) => c / sp);
    f.met = f.met || new Set();
    const mb = blockNamed(id);
    if (net && mb !== null && !f.met.has(mb)) { f.met.add(mb); net.send(`meets ${arrow} ${mb} ${Live.surfaceOf(m.normal.map((c) => -c || 0))} point`); }
    const back = m.normal, out = m.at.map((c, i) => c + back[i] * 0.01);
    const ground = Place.groundAt(place, out[0], out[2], out[1], 0), floor = ground === null || ground === undefined ? -Infinity : ground + 0.01;
    Gun.throwDebris(debris, "spark", out, back, 10, 5, 0.6, floor);
    const own = id === null || id === undefined || id < 0 || id < (place.groundCount || 0);
    if (own) {
      const ax = Math.abs(m.normal[0]) > 0.5 ? 0 : Math.abs(m.normal[1]) > 0.5 ? 1 : 2;
      Paint.hole(paint, id, 2 * ax + (m.normal[ax] < 0 ? 1 : 0), m.at, 2); // (a scorch where it stopped)
      searAt(m.at, 3);
      noiseAt("blow", m.at, Noise.blowReach(0, true), 0, 1, { weapon: f.weapon, material: "stone", charge: 1 }, true);
      f.done = true; f.doneAt = now; f.at = m.at;
      if (f.trail) Bow.trailPush(f.trail, m.at.slice(), trailM(f) + 0.1);
      return true;
    }
    const lo = [0, 1, 2].map((a) => B[7 * id + a] / 1000), hi = [0, 1, 2].map((a) => B[7 * id + 3 + a] / 1000);
    const past = Gun.boxExit(m.at, d, lo, hi);
    // (cut out here at once, as the server will: its whole list follows)
    if (mb !== null && place === serverPlace && place.level[id] < Place.GONE) {
      const list = [...(place.changedIds || [])].map((k) => [k, place.level[k], place.drop[k]]).filter((c) => c[0] !== id);
      list.push([id, Place.GONE, place.drop[id] | 0]);
      guessedBlocks.add(id);
      placeChanged(list, now, false);
    }
    Gun.throwDebris(debris, "spark", past, d, 8, 6, 0.5, floor);
    // (its edges sear: the faces round the hole burnt, glowing a while)
    if (!HEADLESS) { searRound(m.at.map((c, i) => c + d[i] * 0.05), d); searRound(past.map((c, i) => c - d[i] * 0.05), d); }
    if (!f.cutSound) { f.cutSound = true; noiseAt("blow", m.at, Noise.blowReach(0, true), 0, 1, { weapon: f.weapon, material: "stone", charge: 1, through: true }, true); }
    f.s = { p: past, v };
    if (f.trail) Bow.trailPush(f.trail, past.slice(), trailM(f) + 0.1);
    return true;
  }
  // ---- bites (Ed, 2026-12-18: bullets that really bite into walls) ----
  // Round `f` going `v` met the place where Bow.meets found `m`: how it
  // meets the block (Gun.meetBlock), from the floor of any crater already
  // cut where it met (so rounds into one hole bore on: an LMG chews deeper
  // than one pistol shot), and the crater it carves (Gun.biteShape: by
  // what it bored, its calibre and the material) cut into the face; out
  // of a block thin enough, a hole and the scab or splinters round it on
  // the far face. Every page carves what it sees (its own rounds and
  // others' tracers) the same way. Returns meetBlock's answer, with `cls`.
  function biteBlock(f, m, v) {
    const place = Place.current(), id = m.block, B = place.blocks;
    const sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((c) => c / sp);
    const mat = id !== null && id !== undefined && id >= 0 ? Place.material(place, id) : null;
    const cls = (mat && mat.cls) || "stone";
    if (!mat) return { kind: "stop", face: 0, bored: 0, cls };
    const lo = [0, 1, 2].map((a) => B[7 * id + a] / 1000), hi = [0, 1, 2].map((a) => B[7 * id + 3 + a] / 1000);
    const ax = Math.abs(m.normal[0]) > 0.5 ? 0 : Math.abs(m.normal[1]) > 0.5 ? 1 : 2, face = 2 * ax + (m.normal[ax] < 0 ? 1 : 0);
    const thick = B[7 * id + 3 + ax] - B[7 * id + ax], cos = Math.max(0.15, -(d[0] * m.normal[0] + d[1] * m.normal[1] + d[2] * m.normal[2]));
    const was = f.energy || Gun.sears(f.weapon) ? 0 : Paint.biteAt(paint, id, face, m.at);
    const into = Math.min(was, thick) / 1000 / cos; // (m along the round to the crater's floor)
    const p = m.at.map((c, i) => c + d[i] * into);
    const r = Gun.meetBlock(p, v, f.kg || 0.008, lo, hi, m.normal, cls, mat.density, gunKnobs());
    r.cls = cls;
    if (r.kind === "ricochet") {
      Paint.bite(paint, id, r.face, m.at, [[0, 0, 4]], thick);
      return r;
    }
    const boredMm = (r.bored || 0) * 1000, pen = Math.min(was, thick) + boredMm * cos;
    const seed = (Math.round(m.at[0] * 1000) * 73856093) ^ (Math.round(m.at[1] * 1000) * 19349663) ^ (Math.round(m.at[2] * 1000) * 83492791);
    const cells = Gun.biteShape(boredMm, boredMm * cos, cls, f.weapon, seed);
    cells[0][2] = r.kind === "through" ? Infinity : pen;
    Paint.bite(paint, id, face, m.at, cells, thick);
    if (r.kind === "through") {
      const ek = r.exitFace >> 1, et = B[7 * id + 3 + ek] - B[7 * id + ek];
      Paint.bite(paint, id, r.exitFace, r.exit, Gun.exitShape(boredMm, 0, cls, f.weapon, seed), et);
    } else if (cls !== "timber" && cls !== "earth") {
      // (stone: a round that stopped near the far side spalls it off)
      const left = thick - pen, back = m.at.map((c, i) => c - m.normal[i] * (thick / 1000));
      const scab = Gun.exitShape(boredMm, left, cls, f.weapon, seed);
      if (scab.length) Paint.bite(paint, id, face ^ 1, back, scab, thick);
    }
    return r;
  }
  // A tracer's round (another page's, or a bot's) met the place: carved
  // there, with its chips or splinters thrown, as the shooter's page sees.
  function ghostBites(f, m, v) {
    try {
      const r = biteBlock(f, m, v);
      if (HEADLESS) return;
      const place = Place.current(), out = m.at.map((c, i) => c + m.normal[i] * 0.01), g = Place.groundAt(place, out[0], out[2], out[1], 0);
      const kind = r.cls === "timber" ? "timber" : r.cls === "earth" ? "earth" : "stone";
      const sp = Math.hypot(v[0], v[1], v[2]) || 1, much = Math.min(1, (0.5 * (f.kg || 0.008) * sp * sp) / 500);
      // (Ed 2026-12-19: heard where it meets the wall, as the shooter's own page hears it)
      if (r.kind === "ricochet") { noiseAt("blow", m.at, Noise.blowReach(0, true), f.by || 0, 1, { weapon: f.weapon, material: "stone", ricochet: true, charge: much }, true); return; }
      noiseAt("blow", m.at, Noise.blowReach(0, true), f.by || 0, 1, { weapon: f.weapon, material: kind, charge: much, through: r.kind === "through" }, true);
      Gun.throwDebris(debris, kind, out, m.normal, Math.round(10 + 20 * much), 3, 0.7, g === null || g === undefined ? -Infinity : g + 0.01);
    } catch (e) {
      logOnce("ghost bites", e);
    }
  }
  function roundMeets(arrow, f, seg, m, now) {
    const place = Place.current(), id = m.block;
    const v = seg.to.v, sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((c) => c / sp);
    const mat = id !== null && id !== undefined && id >= 0 ? Place.material(place, id) : null;
    const r = biteBlock(f, m, v), cls = r.cls, kind = cls === "timber" ? "timber" : cls === "earth" ? "earth" : "stone";
    f.met = f.met || new Set();
    const mb = blockNamed(id);
    if (net && mb !== null && !f.met.has(mb)) { f.met.add(mb); net.send(`meets ${arrow} ${mb} ${Live.surfaceOf(m.normal.map((c) => -c || 0))} point`); }
    const back = m.normal, out = m.at.map((c, i) => c + back[i] * 0.01);
    const ground = Place.groundAt(place, out[0], out[2], out[1], 0); // (under where they fly off, not the block's own top)
    const floor = ground === null || ground === undefined ? -Infinity : ground + 0.01;
    const energy = 0.5 * (f.kg || 0.008) * sp * sp, much = Math.min(1, energy / 500);
    if (r.kind === "ricochet") {
      Gun.throwDebris(debris, "spark", out, r.v.map((c) => c / sp), Math.round(10 + 14 * much), 9, 0.35);
      Gun.throwDebris(debris, kind, out, back, Math.round(6 + 8 * much), 3, 0.5, floor);
      noiseAt("blow", m.at, Noise.blowReach(0, true), 0, 1, { weapon: f.weapon, material: "stone", ricochet: true, charge: much }, true);
      f.s = { p: out, v: r.v };
      if (f.trail) Bow.trailPush(f.trail, m.at.slice(), trailM(f) + 0.1);
      return true;
    }
    if (f.energy) Paint.hole(paint, id, r.face, m.at, 2); // (a bolt's scorch round its seared bowl; a round's mark is its crater, biteBlock)
    if (f.energy) searAt(out, f.over ? 6 : 3); // (modern guns: a bolt's scorch glows a while)
    const n = kind === "timber" ? 18 + 30 * much : kind === "earth" ? 24 + 30 * much : 14 + 26 * much;
    Gun.throwDebris(debris, kind, out, back, Math.round(n), kind === "earth" ? 2.5 : 3.5, kind === "earth" ? 0.9 : 0.7, floor);
    noiseAt("blow", m.at, Noise.blowReach(0, true), 0, 1, { weapon: f.weapon, material: kind, charge: much, through: r.kind === "through" }, true); // (the sound pass, slice 2: on through a plank)
    if (r.kind !== "through") return false;
    // (out the far side: a hole there too, and splinters thrown on with it)
    const exitFace = r.exitFace, exitN = [0, 0, 0];
    exitN[exitFace >> 1] = exitFace & 1 ? -1 : 1;
    const past = r.exit.map((c, i) => c + d[i] * 0.01);
    Gun.throwDebris(debris, kind, past, d, Math.round(n * 0.8), 6, 0.45, floor);
    f.s = { p: past, v: r.v };
    if (f.trail) Bow.trailPush(f.trail, past.slice(), trailM(f) + 0.1);
    return true;
  }
  // A shot: the arrow met body `hit.v` at `hit.u` of `seg`: the line runs
  // its tip from a little before there on through 0.8 m at its speed.
  function bowShot(arrow, f, seg, hit, now) {
    if ((f.by || PLAYER) === PLAYER && hit.v && hit.v.id !== PLAYER) hitTickAt = now; // (ranged aiming: the crosshair's tick)
    const p0 = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * hit.u);
    const v = seg.to.v, sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((x) => x / sp);
    const back = 0.1, ahead = 0.8, n = 9, samples = [];
    for (let i = 0; i < n; i++) {
      const t = -back + ((back + ahead) * i) / (n - 1);
      samples.push(Bow.blade([0, 1, 2].map((k) => p0[k] + d[k] * t), v, f.len));
    }
    const target = strikeTarget(hit.v);
    f.done = true;
    f.at = null;
    f.s = { p: p0, v };
    // (the sound pass, slice 2: a held thing met first is heard as itself)
    const what = f.round ? "round" : f.bolt ? "bolt" : "arrow", heldMet = missileMetHeld(hit.w, hit.v.id, p0, v, f.by || PLAYER, what, f.weapon || "arrow");
    if (!target || !net) return;
    let line = null;
    try {
      line = Cut.request(f.by || PLAYER, f.weapon || "arrow", "shot", "point", 0, 0, ((back + ahead) / sp) * 1000, samples, [target], undefined, undefined, null); // (slice 4: the clone's arrows too) (firearms: a round names its own row)
    } catch (e) {
      logOnce("shot", e);
    }
    if (!line) return;
    if (f.round) { roundsShot.set(arrow, f); if (roundsShot.size > 16) roundsShot.delete(roundsShot.keys().next().value); } // (the floor frame can drop the flight before the reply)
    if (net.send(Respawn.tail(`shot ${arrow}${line.slice("strike".length)}`, enemy))) missileAwait(arrow, f.by || PLAYER, hit.v.id, p0, what, f.weapon || "arrow", "point", heldMet, now, { samples, v: hit.v, row: arms.weapons[f.weapon || "arrow"] || arms.weapons.arrow, round: f.round ? { arrow, f, speed: sp, kg: f.kg || 0.008, d } : null });
  }
  // (crippling) K held in a match: since when, and whether `give-in` went
  const GIVE_IN_MS = 1200;
  const giveIn = { since: null, sent: false };
  // (crippling, round 2) hand grenades: worn at belt slots FRAG_FIRST..
  // (the server's grenade::FIRST, WORN), the primed one at FRAG_PRIMED (in
  // the hand, pin out). 4 pressed pulls the pin (`prime`); let go, it is
  // thrown along the aim (`lob … 0`) and bursts where it lands, or dropped
  // where you are (`lob … 1`) when down or crawling; held FRAG_COOK_MS, or
  // dropped and left that long, its fuse runs out (`cook-off`).
  const FRAG = "frag", FRAG_FIRST = 5, FRAG_WORN = 2, FRAG_PRIMED = 7, FRAG_COOK_MS = 4000, FRAG_DRAW = 930;
  const frag = { asked: false, since: null, item: null, dropped: false, sent: false, thrown: false };
  // (quick-switch, Ed 2026-12-18) The numbers 1-9 on what you carry
  // (slots.js), and whether a grenade is readied in the hand: a click then
  // pulls its pin and letting go throws it.
  const slots = Slots.create();
  let fragReady = false;
  function slotsNow() {
    const hand = (h) => { const x = holds && holds.get(`${PLAYER}:${h}`); return x && x.weapon ? { item: x.item, weapon: x.weapon } : null; };
    const v = {
      holds: [hand(0), hand(1)], stowed: stowed.get(PLAYER) || null, back: backs.get(PLAYER) || null,
      hung: hung.get(PLAYER) || [], pouches: pouches.get(PLAYER) || [],
      isWeapon: (w) => !!(arms && arms.weapons && arms.weapons[w]),
    };
    const list = Slots.entries(v);
    Slots.assign(slots, list);
    return { v, list };
  }
  // A number pressed: what carries it comes to the hand (the grenades:
  // one readied, or put back).
  function slotPress(n, now) {
    const { v, list } = slotsNow();
    const e = list.find((x) => slots.by.get(x.key) === n);
    if (!e) return;
    if (frag.since !== null && !frag.sent) return; // (a pin out: throw it first)
    const g = graspNow(), hand = g.right ? 1 : g.left ? 0 : 1;
    const queue = (lines) => { for (const l of lines) dollQueue.push({ line: l.line, at: now + l.after }); };
    if (e.at.kind === "grenade") {
      fragReady = !fragReady;
      // (the hand freed for it: what it held goes away)
      if (fragReady && v.holds[hand]) queue([{ line: `stow 1 ${hand}`, after: 0 }]);
      Sound.ui("place");
      return;
    }
    fragReady = false;
    if (fp.locked || fp.swing || Attack.stowRunning(playerMove, now)) return;
    const r = Slots.plan(e, v, hand, stowMs || 500);
    if (!r) return;
    if (r.bow) {
      const line = Bow.changeOver(holds, stowed, backs, arms, PLAYER, hand === 0 ? "left" : "right")
        || (!v.holds[0] && !v.holds[1] && !v.stowed && !v.hung.some((h) => h.spot < 2) ? `draw 1 ${hand}` : null);
      if (line) queue([{ line, after: 0 }]);
      else gripNote = { text: "Q draws the bow", since: now };
      return;
    }
    if (r.lines) queue(r.lines);
  }
  const fragBones = Array.from({ length: 2 * (FRAG_WORN + 1) }, () => new Float32Array(16));
  const roundsShot = new Map(); // (firearms: a round's flight by id, for its shot's reply)
  // Where an arrow lodged in a body is: { p (its tip), d } (world), or
  // null when that body is not drawn.
  function lodgedAt(a, posed) {
    let bones = null, bodySkin = skin;
    if (npcs.has(a.body)) { const n = npcs.get(a.body); bones = sets.has(a.body) ? n.bones : null; bodySkin = n.rec.skin || skin; }
    else if (a.body === PLAYER) { bones = sets.has(PLAYER) && posed ? posed.bones : null; bodySkin = playerRec.skin || skin; }
    else if (a.body >= Pieces.FIRST_LOOSE) {
      const rec = pieces.pieces.get(a.body);
      if (rec && rec.out && sets.has(a.body)) bones = rec.out;
    }
    if (!bones || !skin) return null;
    let bone = a.part;
    if (bodySkin) for (const sp of bodySkin.splits) if (a.part === sp.part && a.cell[1] < sp.below && (sp.above === undefined || a.cell[1] > sp.above)) bone = sp.bone;
    return Blood.woundPoint({ cell: a.cell, out: a.dir }, bones, bone, (voxelMm || 25) / 1000);
  }
  // (slice 2) Where an arrow in a shield is: { p (its tip), d } (world),
  // placed with the shield as last drawn in a hand, or null (the shield is
  // in no hand drawn now: the arrow is not drawn).
  function shieldArrowAt(a) {
    for (const recs of lastHeld.values()) {
      for (const r of Object.values(recs)) {
        if (!r || r.item !== a.item || !r.at || !arms) continue;
        const pl = Attack.plateOf(arms.weapons[r.weapon]);
        if (!pl) continue;
        const v = (voxelMm || 25) / 1000, back = ((Attack.plateLayers(pl, v * 1000) - 1) / 2) * v;
        return Bow.inShield(r.at, a.at, a.dir, back);
      }
    }
    return null;
  }
  // Each arrow drawn: in its bow's quiver over its carrier's shoulder (one
  // fewer each shot), flying, stuck or lying in the room, lodged in a body.
  function bowDrawArrows(bodies, posed) {
    const shown = new Set();
    // (inventory, slice 2: each arrow drawn keeps the draw id it was given
    // while it is drawn; the ids of those not drawn this frame go free)
    const drawn = new Set();
    const put = (arrow, m) => {
      const id = arrowDraw.get(arrow);
      if (id === undefined || !m) return;
      drawn.add(arrow);
      if (showItem(id, arrow, "arrow", 0, false)) { bodies.push({ id, bones: m, rest: swordRest, hide: NO_HIDE }); shown.add(id); }
    };
    // (faster networking: the draw ids taken, gathered once a frame, not
    // once an arrow: with many rounds about and every id taken, that was
    // about a tenth of the bots' helper's time)
    let taken = null;
    const slotOf = (arrow) => {
      if (arrowDraw.has(arrow)) return arrowDraw.get(arrow) - Bow.DRAW;
      if (!taken) taken = new Set(arrowDraw.values());
      if (taken.size >= Bow.DRAWS) return -1;
      for (let i = 0; i < Bow.DRAWS; i++) if (!taken.has(Bow.DRAW + i)) { arrowDraw.set(arrow, Bow.DRAW + i); taken.add(Bow.DRAW + i); return i; }
      return -1;
    };
    const torso = rig ? rig.parts.findIndex((p) => p.id === "torso") : -1;
    const carriers = new Map();
    // (slice 1b: the next arrow of a bow posed, not yet loosed here, is on
    // its string or in its string hand, as bowWorld says, else in the quiver)
    const onBow = new Map();
    for (const body of bodyIds()) {
      const bow = Bow.carried(holds, stowed, arms, body, backs);
      const bones = body === PLAYER ? (posed && sets.has(PLAYER) ? posed.bones : null) : sets.has(body) ? npcs.get(body).bones : null;
      // (inventory, slice 2: the arrows drawn on the body that wears their
      // quiver, or carries the bow it goes with)
      const qv = quiverOf(body, bow);
      if (qv !== null && bones && torso >= 0) carriers.set(qv, bones);
      const w = bowWorld.get(body), next = w && w.arrow && bow !== null && qv !== null ? Bow.quiver(arrowsBy, qv).find((q) => !flying.has(q.arrow)) : null;
      if (next) onBow.set(next.arrow, w);
    }
    for (const [arrow, a] of arrowsBy) {
      const slot = slotOf(arrow), m = slot >= 0 ? arrowBones[slot] : null;
      if (!m) continue;
      const f = flying.get(arrow);
      if (f && a.kind !== "stuck" && a.kind !== "lodged") {
        // (slice 1b: drawn from the loose, not from the server's word)
        if (!f.done) put(arrow, Bow.matrix(f.s.p, f.s.v, m));
        else if (f.at) put(arrow, Bow.matrixAt(f.at, m));
        else put(arrow, Bow.matrix(f.s.p, f.s.v, m));
      } else if (onBow.has(arrow) && a.kind === "quiver") {
        const w = onBow.get(arrow), tail = w.arrow === "hand" ? w.palm : w.nock;
        put(arrow, Bow.matrix(tail.map((c, r) => c + w.dir[r] * Bow.LENGTH_M), w.dir, m));
      } else if (a.kind === "quiver") {
        const bones = carriers.get(a.bow);
        if (!bones) continue;
        const q = Bow.quiverAt(bones, torso, a.slot);
        put(arrow, Bow.matrix(q.tail.map((c, r) => c + q.dir[r] * Bow.LENGTH_M), q.dir, m));
      } else if (a.kind === "stuck") put(arrow, Bow.matrixAt(a.at, m));
      else if (a.kind === "lodged") {
        const at = lodgedAt(a, posed);
        if (at) put(arrow, Bow.matrix(at.p, at.d, m));
      } else if (a.kind === "shield") {
        // (slice 2: in a shield held in a hand, placed with it)
        const at = shieldArrowAt(a);
        if (at) put(arrow, Bow.matrix(at.p, at.d, m));
      }
    }
    for (const arrow of Array.from(arrowDraw.keys())) if (!drawn.has(arrow)) arrowDraw.delete(arrow);
    for (let i = 0; i < Bow.DRAWS; i++) if (!shown.has(Bow.DRAW + i) && itemShown.has(Bow.DRAW + i)) dropSet(Bow.DRAW + i);
  }
  // E by an arrow stuck or lying within reach (nearer than what the rack or
  // the floor offers): held, it goes back in the quiver of the bow carried
  // (`fetch 1 <arrow>`). Whether E was the arrow's this frame.
  // (throwing, slice 3: with no bow, it goes with the arrows it carries;
  // the next bow it holds takes them)
  function bowFetch(dt, target) {
    const near = fetchNear();
    if (!near || (target && target.d < near.d)) return false;
    const bowless = Bow.carried(holds, stowed, arms, PLAYER, backs) === null;
    swapOffer = { text: bowless ? `hold E: take up the arrow (${Bow.carriedBy(arrowsBy, PLAYER).length} carried, no bow)` : "hold E: the arrow back in the quiver", take: true };
    putOffer = null;
    const eHeld = !fp.locked && input.held.has("KeyE");
    if (Rack.hold(holdE, eHeld, dt, true, `arrow:${near.arrow}`, null) && net && net.send(`fetch 1 ${near.arrow}`)) lineSound(`fetch 1 ${near.arrow}`, performance.now()); // (the sound pass, slice 6)
    return true;
  }
  // (the bow, slice 3) This frame of the player's pull of an arrow out of
  // itself: plain E held (no click) with one in it that a working hand
  // reaches (Lodged.pullable), started, finished or stopped as Lodged.frame
  // says; an attack, a block or a lock abandons it. Whether E was the
  // pull's this frame (nothing else takes plain E then).
  function pullFrame(take) {
    const can = !fp.locked && !input.panel && Lodged.pullable(arrowsUnlessRounds(), PLAYER, fp.grasp); // (firearms, slice 1: a round stays in)
    if (!can && pullState.since === null && !pullState.spent) return false;
    // (slice 5: the doll's mouse held on an arrow pulls that one)
    const dh = input.tab && doll.hold && doll.hold.kind === "pull" ? doll.hold : null;
    const eHeld = !fp.locked && (!!dh || input.held.has("KeyE")) && (take === null || take === undefined);
    if (can) {
      swapTarget = null;
      putOffer = null;
      swapOffer = { text: "hold E: pull the arrow out", take: true };
    }
    const abandon = !!fp.swing || !!(playerGuard && playerGuard.up);
    const line = Lodged.frame(pullState, { held: eHeld, can, abandon, now: performance.now(), ms: Lodged.knobs(tuningValues).pullMs, drop: [player.p[0] * 1000, player.p[2] * 1000], pick: dh ? dh.arrow : undefined });
    if (line && net) net.send(line);
    if (line) lineSound(line, performance.now()); // (the sound pass, slice 2)
    // (E still held after a pull: nothing else takes it, one arrow a hold)
    return (can || (pullState.spent && eHeld)) && (take === null || take === undefined);
  }
  // (firearms, slice 1) the arrows, without the rounds: a round is not
  // fetched or pulled out (it stays where it went)
  const arrowsUnlessRounds = () => new Map([...arrowsBy].filter(([id]) => id < Gun.FIRST));
  // The nearest arrow lying or stuck within reach to fetch, { arrow, d },
  // or null (slice 3: a snapped head is not fetched: it is not shot again).
  const fetchNear = () => Bow.nearest(new Map([...arrowsBy].filter(([id]) => id < Gun.FIRST && !Lodged.snapped(itemCells.has(id) ? itemCells.get(id).cells : null))), player.p, Rack.ITEM_REACH);
  // (slice 3) E by an arrow lodged in a fallen body (the clone dead or out,
  // a corpse, a piece) within reach, nearer than what the rack or the floor
  // offers: held, it comes out (`pull-from 1 <arrow> <x> <z>`), one a hold,
  // as a roll is taken. Whether E was the arrow's this frame.
  function fallenPull(dt, target) {
    let near = null;
    for (const [arrow, a] of arrowsBy) {
      if (!a || a.kind !== "lodged" || a.body === PLAYER || arrow >= Gun.FIRST) continue; // (firearms, slice 1: a round stays in)
      if (a.body === CLONE && !cloneFallen()) continue;
      if (!npcs.has(a.body) && a.body < Pieces.FIRST_LOOSE) continue;
      const at = lodgedAt(a, null);
      if (!at) continue;
      const d = Math.hypot(at.p[0] - player.p[0], at.p[2] - player.p[2]);
      if (d <= Rack.ITEM_REACH && (!near || d < near.d)) near = { arrow, d };
    }
    if (!near || (target && target.d < near.d)) return false;
    // (an arrow lying nearer is fetched instead, with a bow carried)
    const lying = Bow.carried(holds, stowed, arms, PLAYER, backs) === null ? null : fetchNear();
    if (lying && lying.d < near.d) return false;
    swapOffer = { text: "hold E: pull the arrow out", take: true };
    putOffer = null;
    const eHeld = !fp.locked && input.held.has("KeyE");
    if (Rack.hold(holdE, eHeld, dt, true, `lodged:${near.arrow}`, null) && net) {
      net.send(`pull-from 1 ${near.arrow} ${Math.round(player.p[0] * 1000)} ${Math.round(player.p[2] * 1000)}`);
      // (the sound pass, slice 2: the head tearing free of the fallen)
      const a = arrowsBy.get(near.arrow), at = a && lodgedAt(a, null);
      if (at) noiseAt("pull", at.p, undefined, PLAYER, 1, { stage: "done", ...lodgedDepthOf(a.body, a) });
    }
    return true;
  }
  // Whether the clone has fallen: dead, or not conscious (its caps).
  function cloneFallen() {
    if (deaths.has(CLONE)) return true;
    const c = cb.rec && cb.rec.caps ? cb.rec.caps.caps : null;
    return c !== null && Mortal.locks(Mortal.state(c));
  }
  // The hit mark (shot.mark): while drawing, a small fixed-size mark where
  // the arrow loosed now would first meet a body, a held weapon, the floor
  // or a wall, drop included (Bow.markAt); no crosshair. Drawn as MARK_ID.
  const MARK_ID = 939, MARK_RGB = [200, 40, 32], markBones = new Float32Array(16);
  let markSet = null;
  function bowMarkAt() {
    const k = bowKnobs();
    if (!bowDraw || !k.mark || !arms || !arms.weapons.arrow) return null;
    const now = performance.now(), share = Bow.sharePm(k, bowDraw.bow.row.draw_pm, muscleOf(PLAYER), now - bowDraw.since);
    const dir = bowAim(standEye || player.p), from = bowFrom(dir);
    const v = Bow.leaving(dir, bowDraw.bow.row.speed_mm_s / 1000, share / 1000, player.v);
    const row = arms.weapons.arrow, reach = Cut.reach(row, voxelMm || 25, true);
    const bodies = placedBodies(fp).filter((b) => b.placed && b.id !== PLAYER), solids = foeSolids(fp);
    const hit = (a, b) => {
      const pa = Bow.blade(a.p, a.v), pb = Bow.blade(b.p, b.v);
      let u = Bout.firstTouch(pa, pb, bodies, reach, [], row);
      const w = Bout.weaponTouch(pa, pb, solids, row);
      if (w && (u < 0 || w.u < u)) u = w.u;
      return u;
    };
    return Bow.markAt(from, v, Bow.dragPerM(k, Bow.massKg(arms)), hit);
  }
  function bowDrawMark(bodies) {
    if (!bowMark || voxelMm === null) { if (itemShown.has(MARK_ID)) dropSet(MARK_ID); return; }
    if (!markSet) {
      markSet = Voxels.create();
      for (const x of [-1, 0]) for (const y of [-1, 0]) for (const z of [-1, 0]) Voxels.put(markSet, 0, x, y, z, 0, 0, MARK_RGB);
    }
    if (!showRackModel(MARK_ID, "bow:mark", markSet)) return;
    const m = (voxelMm || 25) / 1000;
    markBones.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, bowMark[0] + m / 2, bowMark[1] + m / 2, bowMark[2] + m / 2, 1]);
    bodies.push({ id: MARK_ID, bones: markBones, rest: swordRest, hide: NO_HIDE, noShadow: true }); // (L1: a mark, not a thing)
  }
  // Each bow on a back (the change-over), drawn as BACK_IDS[body]: where a
  // long item is stowed on the back (Attack.stowMatrix), a hand's width
  // further back, beside a stowed weapon.
  const BACK_IDS = { [1]: 937, [2]: 938 }, backBones = { [1]: new Float32Array(16), [2]: new Float32Array(16) };
  function bowDrawBacks(bodies, posed) {
    for (const body of bodyIds()) {
      const id = BACK_IDS[body], b = backs.get(body), row = b && arms && arms.weapons[b.weapon];
      const bones = body === PLAYER ? (posed && sets.has(PLAYER) ? posed.bones : null) : sets.has(body) ? npcs.get(body).bones : null;
      const m = row && bones && rig ? Attack.stowMatrix(rig, bones, row, (voxelMm || 25) / 1000, backBones[body]) : null;
      if (!m || !showItem(id, b.item, b.weapon, 0, false)) { if (itemShown.has(id)) dropSet(id); continue; }
      for (let r = 0; r < 3; r++) m[12 + r] += m[8 + r] * 0.07;
      bodies.push({ id, bones: m, rest: swordRest, hide: NO_HIDE });
    }
  }
  // (slice 1b) Each arrow flown here seen in flight: never thinner than
  // Bow.FLIGHT_PX, its fletching pale; behind it a streak along the path its
  // tail has really flown, shot.streak_mm long, fading back along it, and
  // fading out over shot.streak_ms once it has stopped.
  function bowFlightLines(now) {
    const k = bowKnobs(), dpr = window.devicePixelRatio || 1, px = Bow.FLIGHT_PX * dpr;
    const fletch = Bow.rgba(Bow.FLETCH_RGB), shaft = Bow.rgba(Bow.SHAFT_RGB);
    for (const f of flying.values()) {
      if (!f.trail) continue;
      // (firearms, slice 1: a round's tracer: its own length, colour and fade)
      const fadeMs = f.beam ? Gun.BEAM_MS : f.round ? Gun.TRACER_MS : k.streakMs, len = trailM(f, k);
      const fade = f.done ? (fadeMs > 0 ? (now - (f.doneAt || now)) / fadeMs : 1) : 0;
      const tail = f.done ? f.trail[f.trail.length - 1] : Bow.blade(f.s.p, f.s.v, f.len).base;
      if (!f.done && !f.round) {
        const sp = Math.hypot(f.s.v[0], f.s.v[1], f.s.v[2]) || 1, mid = tail.map((c, r) => c + (f.s.v[r] / sp) * Bow.FLETCH_M);
        ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, tail, mid, Bow.FLIGHT_M, px, fletch);
        ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, mid, f.s.p, Bow.FLIGHT_M, px, shaft);
      }
      if (fade >= 1) continue;
      const rgb = f.weapon === Gun.NAPALM ? Gun.FLAME_RGB : f.energy || Gun.sears(f.weapon) ? (f.over || f.weapon === "overcharge" ? Gun.OVER_RGB : Gun.BOLT_RGB) : f.round ? Gun.TRACER_RGB : Bow.STREAK_RGB; // (modern guns: a bolt glows) (slice 4: fuel burns)
      if (f.beam) { // (slice 2b: a beam's line is hot and even along its length) (Ed: blue plasma, a white core)
        const a = Bow.streakAlpha(0, fade) / Bow.STREAK_ALPHA;
        for (const g of Bow.streak(tail, f.trail, len)) {
          glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, Bow.STREAK_M * Gun.BEAM_WIDTH * 4, px * 6, Bow.rgba(Gun.BEAM_RGB, 0.35 * a));
          glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, Bow.STREAK_M * Gun.BEAM_WIDTH * 1.5, px * 3, Bow.rgba(Gun.BEAM_RGB, 0.9 * a));
          glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, Bow.STREAK_M * Gun.BEAM_WIDTH * 0.5, px * 1.5, Bow.rgba(PLASMA_CORE, a));
        }
        continue;
      }
      if (f.energy || Gun.sears(f.weapon)) { plasmaDraw(f, tail, fade, rgb, px); continue; } // (Ed: a bolt is plasma)
      for (const g of Bow.streak(tail, f.trail, len)) {
        ribbons.count = Bow.ribbon(ribbons.data, ribbons.count, g.a, g.b, Bow.STREAK_M, px, Bow.rgba(rgb, Bow.streakAlpha(g.ua, fade)), Bow.rgba(rgb, Bow.streakAlpha(g.ub, fade)));
      }
    }
  }
  // (modern guns, Ed: "bright green or blue or red pure energy ... they
  // should trail, spark") A plasma bolt: a ball of light at its head, white
  // at the heart, and a long tail of its colour thinning behind; it sheds
  // sparks as it goes and lights what it passes (plasmaLights).
  const PLASMA_CORE = [235, 255, 245], PLASMA_TRAIL_M = 3.2, PLASMA_SPARK_KIND = (rgb) => (rgb === Gun.OVER_RGB ? "plasma-red" : rgb === Gun.BEAM_RGB ? "plasma-blue" : "plasma-green");
  function plasmaDraw(f, tail, fade, rgb, px) {
    const over = rgb === Gun.OVER_RGB, big = over ? 1.8 : 1, keep = 1 - Math.min(1, fade);
    const core = PLASMA_CORE.map((c, i) => (c + rgb[i]) / 2);
    for (const g of Bow.streak(tail, f.trail, PLASMA_TRAIL_M * big)) {
      const ua = (1 - g.ua) * keep, ub = (1 - g.ub) * keep;
      glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, 0.09 * big * (0.4 + 0.6 * (1 - g.ua)), px * 6, Bow.rgba(rgb, 0.45 * ua * ua), Bow.rgba(rgb, 0.45 * ub * ub));
      glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, 0.026 * big, px * 3, Bow.rgba(rgb, 0.95 * ua), Bow.rgba(rgb, 0.95 * ub));
      glows.count = Bow.ribbon(glows.data, glows.count, g.a, g.b, 0.01 * big, px * 1.5, Bow.rgba(core, ua), Bow.rgba(core, ub));
    }
    if (f.done || !f.s) return;
    const sp = Math.hypot(f.s.v[0], f.s.v[1], f.s.v[2]) || 1, d = f.s.v.map((c) => c / sp), head = f.s.p;
    const back = head.map((c, i) => c - d[i] * 0.16 * big), front = head.map((c, i) => c + d[i] * 0.05 * big);
    glows.count = Bow.ribbon(glows.data, glows.count, back, front, 0.24 * big, px * 12, Bow.rgba(rgb, 0.5));
    glows.count = Bow.ribbon(glows.data, glows.count, back, front, 0.1 * big, px * 7, Bow.rgba(rgb, 1));
    glows.count = Bow.ribbon(glows.data, glows.count, back.map((c, i) => (c + head[i]) / 2), front, 0.045 * big, px * 4, Bow.rgba(PLASMA_CORE, 1));
    if (!HEADLESS) Gun.throwDebris(debris, PLASMA_SPARK_KIND(rgb), head, d.map((c) => -c * 0.3), over ? 3 : 1, 2.5, 1.2);
  }
  // Each plasma bolt in flight lights what it passes (FireLight "plasma").
  function plasmaLights(extra) {
    let n = 0;
    for (const [id, f] of flying) {
      if (f.done || !f.s || !(f.energy || Gun.sears(f.weapon)) || n++ > 12) continue;
      const rgb = f.beam ? Gun.BEAM_RGB : f.over || f.weapon === "overcharge" ? Gun.OVER_RGB : Gun.BOLT_RGB;
      extra.push({ p: f.s.p, light: "plasma", rgb, much: f.over || f.weapon === "overcharge" ? 1.8 : f.beam ? 0.6 : 1, key: `pl${id}`, noFlame: true });
    }
  }
  // (browser checks) a plasma bolt from `from` at `v` (m/s): kind "tap", "over" or "beam"; and seared gibs at `at`
  window.duelRound = (from, v, weapon = "round") => { const id = 910000 + flying.size, kg = Gun.roundKg(arms, weapon); flying.set(id, { s: { p: from.slice(), v: v.slice() }, from: from.slice(), born: performance.now(), done: false, weapon, round: true, kg, c: 0, len: 0.015, trail: [from.slice()], ghost: true, by: -1 }); return id; }; // (bullet bites, browser checks: a round of `weapon` flown as another page's, carving what it meets)
  window.duelPlasma = (from, v, kind = "tap") => { const id = 900000 + flying.size; flying.set(id, { s: { p: from.slice(), v: v.slice() }, born: performance.now(), done: false, weapon: kind === "beam" ? Gun.BEAM_PULSE : "cell", round: true, kg: 0.004, c: 0, len: 0.015, trail: [from.slice()], energy: true, over: kind === "over", beam: kind === "beam", by: -1 }); return id; };
  // (browser checks) a hand grenade thrown from `from` at `v` (m/s), its fuse out in `fuseMs`, seen as another page's; and where it is now
  window.duelLobFrag = (from, v, fuseMs = 2500) => { const id = 910000 + flying.size; flying.set(id, { s: { p: from.slice(), v: v.slice() }, born: performance.now(), done: false, weapon: Gun.GRENADE, round: true, kg: 0.4, c: Gun.dragPerM(bowKnobs(), 0.4), len: 0.06, trail: null, ghost: true, by: -1, fuseAt: performance.now() + fuseMs }); return id; };
  window.duelFragAt = (id) => { const f = flying.get(id); return f ? { p: f.s.p.slice(), rest: !!f.rest, done: !!f.done, bounces: f.bounces || 0, flashes: flashes.length } : null; };
  window.duelGibs = (at, d = [0, 0, 1], kind = "tap") => searedGibs(at, d, 60, { beam: kind === "beam", over: kind === "over" });
  // This frame of the bow: the flights, the arrows drawn, the hit mark.
  function bowFrame(bodies, posed, now, frameMs) {
    bowFly(now, Math.min(0.1, frameMs / 1000));
    gunSettle(Math.min(100, frameMs)); // (firearms, slice 1: the look settles after a kick)
    throwFly(now, Math.min(0.1, frameMs / 1000)); // (throwing, slice 1)
    throwDraw(bodies, posed);
    drawFlyingFrags(bodies, now); // (Ed 2026-12-18: thrown hand grenades seen flying and lying)
    bowDrawBacks(bodies, posed);
    bowDrawArrows(bodies, posed);
    bowFlightLines(now);
    bowMark = bowMarkAt();
    bowDrawMark(bodies);
  }
  // ---- firearms (ranged, part 3, slice 1; gun.js) ----
  // The player's gun: when it may fire next (ms, its cycle), its recoil
  // (Gun.recoilNew's), its reload (Lodged.progress's shape: { since }), and
  // the pose's ease for each body ({ w, t }).
  let gunReadyAt = 0;
  const gunRecoil = Gun.recoilNew(), gunReload = { since: null }, gunTrigger = Gun.triggerNew();
  const gunShows = new Map([[PLAYER, { w: 0, t: 0 }], [CLONE, { w: 0, t: 0 }]]);
  const gunKnobs = () => Gun.knobs(tuningValues);
  const GUN_EASE_MS = 140;
  // How many hands hold body `body`'s gun.
  let gunAuto = false; // (slice 3: a held button fires on, from its press until let go or empty)
  // (crippling, the owner: "a last-ditch effort") Lying down or crawling, a
  // gun still fires; crippled (a leg that does not stand, a hand that does
  // not grasp) a two-handed gun fires in one hand; lying, a leg gone or
  // a two-handed gun in one hand, the player is desperate and every round
  // goes wild (its cone × DESPERATE, plus
  // DESPERATE_RAD; its kick × DESPERATE_KICK).
  const DESPERATE = 3, DESPERATE_RAD = 0.06, DESPERATE_KICK = 2;
  const gunPosture = () => { const p = downOf(PLAYER).state; return Down.allows(p, "throw") || p === Down.DOWN || p === Down.CRAWLING; };
  const crippled = () => { const c = playerCaps; return c !== null && c !== undefined && [0, 1, 2, 3].some((bit) => !(c & (1 << bit))); }; // (the server's gun::crippled)
  function desperate(gun) {
    const p = downOf(PLAYER).state, c = playerCaps;
    const legless = c !== null && c !== undefined && (!(c & (1 << 2)) || !(c & (1 << 3)));
    return legless || p === Down.DOWN || p === Down.CRAWLING || (Gun.twoHand(gun.row) && gunHands(PLAYER, gun) < 2);
  }
  const gunHands = (body, g) => { const o = holds.get(`${body}:${1 - g.hand}`); return o && o.item === g.item ? 2 : 1; };
  // Where a round leaves from: the muzzle, in front of the eye along the aim
  // (the pose holds the gun there).
  // (crippling, round 2) The 4 key and the primed grenade's fuse, each frame.
  function fragFrame(now, dead) {
    // (quick-switch: the readied grenade's pin is a held click; with none
    // left on you, and none out, the hand is empty again)
    if (fragReady && frag.since === null && !Slots.entries({ pouches: pouches.get(PLAYER) || [] }).length) fragReady = false;
    Input.setGrenade(input, fragReady && !dead);
    const held = fragReady && Input.grenadeHeld(input) && !input.panel && !input.menuOpen && !dead;
    const mine = (pouches.get(PLAYER) || []);
    const primed = mine.find((r) => r.slot === FRAG_PRIMED && r.weapon === FRAG);
    if (held && !frag.asked && frag.since === null && !fp.locked) {
      frag.asked = true;
      if (mine.some((r) => r.weapon === FRAG && r.slot >= FRAG_FIRST && r.slot < FRAG_FIRST + FRAG_WORN) && net) net.send(`prime ${PLAYER}`);
    }
    if (frag.since === null) { if (!held) frag.asked = false; return; }
    if (primed) frag.item = primed.item;
    // let go: thrown along the aim, or dropped where you lie
    if (!held && !frag.dropped && frag.item !== null && !frag.sent) {
      const p = downOf(PLAYER).state, canThrow = Down.allows(p, "throw") && (fp.grasp.left || fp.grasp.right);
      const dir = bowAim(standEye || player.p, true), from = gunFrom(dir);
      const mm = (a) => a.map((c) => Math.round(c * 1000)).join(" ");
      if (canThrow) {
        // (lobbed up a little over the aim)
        const d = [dir[0], dir[1] + 0.25, dir[2]], l = Math.hypot(...d), u = d.map((c) => c / l);
        if (net && net.send(`lob ${PLAYER} ${frag.item} ${mm(from)} ${u.map((c) => Math.round(c * 1000)).join(" ")} ${mm(player.v || [0, 0, 0])} 0`)) {
          const v = [0, 1, 2].map((k) => u[k] * 14 + Math.max(-2.5, Math.min(2.5, (player.v || [0, 0, 0])[k])));
          const kg = 0.4;
          flying.set(frag.item, { s: { p: from.slice(), v }, born: now, done: false, weapon: Gun.GRENADE, round: true, kg, c: Gun.dragPerM(bowKnobs(), kg), len: 0.06, trail: null, fuseAt: frag.since + FRAG_COOK_MS });
          frag.sent = true;
          frag.thrown = true;
        }
      } else {
        const at = [player.p[0], player.p[1] + 0.15, player.p[2]];
        if (net && net.send(`lob ${PLAYER} ${frag.item} ${mm(at)} 0 -1000 0 0 0 0 1`)) frag.dropped = true;
      }
    }
    if (!frag.sent && now - frag.since >= FRAG_COOK_MS) {
      frag.sent = true;
      if (net) net.send(`cook-off ${PLAYER}`);
    }
    // (quick-switch: thrown, the next is ready once the hand is empty of it)
    if (frag.thrown && !primed && now - frag.since > 250) Object.assign(frag, { since: null, item: null, dropped: false, sent: false, thrown: false, asked: held });
    if (frag.sent && now - frag.since > FRAG_COOK_MS + 1500) Object.assign(frag, { since: null, item: null, dropped: false, sent: false, thrown: false, asked: held });
  }
  // (crippling, round 2) Body `id`'s worn grenades, on the front of its
  // belt (the server's grenade::SLOT_MM), and the primed one in its right
  // hand. Drawn ids 930..935 (bodies 1, 2 only).
  function drawFrags(bodies, id, bones) {
    if (id < 1 || id > 2 || !rig || !models.has(FRAG)) return;
    const mine = pouches.get(id) || [];
    const hips = rig.parts.findIndex((p) => p.id === "hips"), hand = rig.parts.findIndex((p) => p.id === "right-hand" || p.id === "rightHand" || p.id === "hand-right");
    // (quick-switch: the player's readied grenade, pin in, is in the hand)
    const readied = id === PLAYER && fragReady && !mine.some((r) => r.slot === FRAG_PRIMED && r.weapon === FRAG) ? mine.filter((r) => r.weapon === FRAG && r.slot >= FRAG_FIRST && r.slot < FRAG_FIRST + FRAG_WORN).sort((a, b) => a.slot - b.slot)[0] : null;
    for (let k = 0; k <= FRAG_WORN; k++) {
      const drawId = FRAG_DRAW + (FRAG_WORN + 1) * (id - 1) + k, slot = k < FRAG_WORN ? FRAG_FIRST + k : FRAG_PRIMED;
      const h = mine.find((r) => r.slot === slot && r.weapon === FRAG);
      const inHand = k === FRAG_WORN || (readied && h === readied);
      const bone = !inHand ? hips : hand >= 0 ? hand : hips;
      // (a dropped one lies at the feet; drawn so on its own page)
      const lying = k === FRAG_WORN && id === PLAYER && frag.dropped;
      if (!h || bone < 0) { if (itemShown.has(drawId)) dropSet(drawId); continue; }
      const out = fragBones[(FRAG_WORN + 1) * (id - 1) + k], o = 16 * bone;
      const at = !inHand ? [k ? 0.15 : -0.15, -0.01, 0.13] : [0, -0.06, 0.03];
      for (let i = 0; i < 12; i++) out[i] = bones[o + i];
      for (let r = 0; r < 3; r++) out[12 + r] = bones[o + 12 + r] + bones[o + r] * at[0] + bones[o + 4 + r] * at[1] + bones[o + 8 + r] * at[2];
      if (lying) { out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]); out[12] = player.p[0] + 0.3; out[13] = player.p[1] + 0.05; out[14] = player.p[2]; }
      out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
      if (showWeapon(drawId, FRAG, false)) bodies.push({ id: drawId, bones: out, rest: swordRest, hide: NO_HIDE });
    }
  }
  const gunFrom = (dir) => { const e = standEye || [player.p[0], player.p[1] + 1.6, player.p[2]]; return [e[0] + dir[0] * 0.55, e[1] - 0.07 + dir[1] * 0.55, e[2] + dir[2] * 0.55]; };
  // (Shellshock, from Blocks) A pull of the trigger, the player's or the
  // clone's alike: the gun's pellets (one, or a shotgun shell's eight) of
  // the `loaded` rounds not yet flying, each thrown within the cone
  // (Gun.cone: the row's spread, the heat, the body's speed, `aimed`),
  // each said (`fire <body> …` through `send`) and flown here; then the
  // gun heats. Whether the first was taken.
  function gunVolley(body, gun, st, loaded, from, dir, vel, aimed, now, send, opts = null) {
    const row = gun.row, n = Math.max(1, Number(row.pellets) || 1);
    // (modern guns, slice 2a: an overcharged bolt: its own row's mass, a
    // `1` on its line, and the body it bends toward)
    const charged = !!(opts && opts.charged), roundRow = charged ? "overcharge" : row.round;
    const ready = loaded.filter((q) => !flying.has(q.round)).slice(0, n);
    if (!ready.length) return false;
    const cone = Gun.cone(st, row, vel, gunHands(body, gun), aimed, now) * (opts && opts.wild > 1 ? opts.wild : 1) + (opts && opts.wild > 1 ? DESPERATE_RAD : 0);
    const mm = (a) => a.map((c) => Math.round(c * 1000)).join(" ");
    const k = bowKnobs(), kg = Gun.roundKg(arms, roundRow);
    let any = false;
    for (const q of ready) {
      const d = Gun.scatter(dir, cone, Math.random);
      const line = `fire ${body === PLAYER ? 1 : 2} ${q.round} ${mm(from)} ${d.map((c) => Math.round(c * 1000)).join(" ")} ${mm(vel || [0, 0, 0])}${charged ? " 1" : ""}`;
      if (!send(line)) break;
      any = true;
      const v = Gun.leaving(d, row.speed_mm_s / 1000, vel);
      muzzleFlash(from, v, kg, now, body === PLAYER);
      flying.set(q.round, { s: { p: from.slice(), v }, from: from.slice(), born: now, done: false, weapon: roundRow, round: true, kg, c: Gun.dragPerM(k, kg), len: 0.015, trail: HEADLESS ? null : [from.slice()], ...(body === PLAYER ? {} : { by: body }), ...(Gun.sears(roundRow) ? { energy: true, over: charged, home: opts && opts.home, beam: roundRow === Gun.BEAM_PULSE } : {}) });
    }
    if (any) Gun.heat(st, row, now);
    return any;
  }
  // This frame's press while the player holds a gun: a press of the gun's
  // hand fires its first loaded round (`fire 1 …`) at its cycle at most;
  // with none loaded, a dry click. No swing is made of it.
  function gunInput(inp, now) {
    const gun = Gun.held(holds, arms, PLAYER);
    if (!gun) return;
    // (slice 3: a gun in both hands fires from either hand's button; one
    // that fires on (the rifle) fires at its cycle while the button is held)
    const two = gunHands(PLAYER, gun) === 2, mine = (hand) => two || hand === (gun.hand ? "right" : "left");
    const press = !!inp.pressed && mine(pressedHand(fp, inp.pressed));
    const anyHeld = Input.attackHeld(input, "right") && mine("right") || Input.attackHeld(input, "left") && mine("left");
    // (modern guns, slice 2a: a battery gun charges while held, fires on letting go)
    if (Gun.battery(gun.row) && Gun.chargeMs(gun.row) > 0) { energyInput(inp, gun, press, anyHeld, now); return; }
    const holding = !press && Gun.auto(gun.row) && gunAuto && anyHeld;
    // (modern guns: a burst runs on by itself once pulled)
    const bursting = gunTrigger.burstLeft > 0;
    if (!anyHeld && !press) gunTrigger.spunSince = null;
    if (!press && !holding && !bursting) { if (!Input.attackHeld(input, "right") && !Input.attackHeld(input, "left")) gunAuto = false; return; }
    if (press) {
      inp.pressed = null;
      fp.early = null;
      gunAuto = true;
      // (a press while reloading stops it, as R again does: a revolver
      // keeps the rounds in by then; the next press fires)
      if (gunReload.since !== null) { gunReloadStop(now); gunAuto = false; return; }
    }
    if (gunReload.since !== null || now < gunReadyAt || fp.swing || !gunPosture() || Lodged.armHindered(arrowsBy, PLAYER)) return;
    // (modern guns: one that takes both hands clicks dry in one)
    if (Gun.twoHand(gun.row) && gunHands(PLAYER, gun) < 2 && !crippled()) { gunTrigger.burstLeft = 0; if (press) noiseAt("shot", gunFrom(bowAim(standEye || player.p)), 1, PLAYER, 1, { weapon: gun.weapon, empty: true }); return; }
    // (modern guns: the gatling turns before its first round, held)
    const spin = Gun.spinMs(gun.row);
    if (spin > 0) {
      if (gunTrigger.spunSince === null) gunTrigger.spunSince = now;
      if (now - gunTrigger.spunSince < spin) return;
    }
    // (modern guns: a pull of a burst gun fires its burst)
    if (!bursting && Gun.burstOf(gun.row) > 1) gunTrigger.burstLeft = Gun.burstOf(gun.row);
    if (gunTrigger.burstLeft > 0) gunTrigger.burstLeft--;
    // (modern guns: timed from when the round was due while it fires on, so
    // a 25-a-second gun is not held to the frame rate's multiples)
    gunReadyAt = (now - gunReadyAt < 34 ? gunReadyAt : now) + Math.max(20, Number(gun.row.cycle_ms) || 120) + (gunTrigger.burstLeft > 0 ? 0 : Gun.restMs(gun.row));
    const r = gunRounds(PLAYER, gun), next = r.loaded.find((q) => !flying.has(q.round));
    const dir = bowAim(standEye || player.p, true, press ? inp.pressLook : null), from = gunFrom(dir);
    if (!next) { gunAuto = false; gunTrigger.burstLeft = 0; if (press) noiseAt("shot", from, 1, PLAYER, 1, { weapon: gun.weapon, empty: true }); return; }
    const wild = desperate(gun) ? DESPERATE : 1; // (crippling: down or crippled, the aim is wild)
    if (!gunVolley(PLAYER, gun, gunRecoil, r.loaded, from, dir, player.v, aimUp, now, (line) => net && net.send(line), wild > 1 ? { wild } : null)) return;
    const d = Gun.shot(gunRecoil, gun.row, muscleOf(PLAYER), gunHands(PLAYER, gun), now);
    if (wild > 1) { d.up *= DESPERATE_KICK; d.aside *= DESPERATE_KICK; }
    input.pitch = Math.max(-1.5, Math.min(1.5, input.pitch + d.up));
    input.yaw += d.aside;
    noiseAt("shot", from, undefined, PLAYER, 1, gunShotFacts(gun)); // (the sound pass, slice 2: the gun's own)
  }
  // (Modern guns, slice 2a) The charge pistol's trigger: a press starts a
  // charge; letting go fires a tap's bolt, or (held Gun.chargeMs, with the
  // cells for it) an overcharged one that bends toward the body nearest the
  // aim and overheats the gun; taps in quick succession make it vent.
  // While it vents, or the battery is flat, a pull clicks.
  function energyInput(inp, gun, press, anyHeld, now) {
    const tr = gunTrigger, row = gun.row;
    if (press) {
      inp.pressed = null;
      fp.early = null;
      if (gunReload.since !== null) { gunReloadStop(now); return; }
      if (tr.chargeSince === null) tr.chargeSince = now;
      return;
    }
    if (tr.chargeSince === null || anyHeld) return;
    const held = now - tr.chargeSince;
    tr.chargeSince = null;
    if (gunReload.since !== null || now < gunReadyAt || fp.swing || !gunPosture() || Lodged.armHindered(arrowsBy, PLAYER)) return;
    const dir = bowAim(standEye || player.p, true), from = gunFrom(dir);
    const r = gunRounds(PLAYER, gun), free = r.loaded.filter((q) => !flying.has(q.round));
    if (Gun.venting(tr, now) || !free.length) { noiseAt("shot", from, 1, PLAYER, 1, { weapon: gun.weapon, empty: true }); return; }
    const charged = held >= Gun.chargeMs(row) && free.length >= Gun.chargeCells(row);
    gunReadyAt = now + Math.max(20, Number(row.cycle_ms) || 120);
    if (!gunVolley(PLAYER, gun, gunRecoil, free, from, dir, player.v, aimUp, now, (line) => net && net.send(line), charged ? { charged: true, home: homeTarget(from, dir) } : null)) return;
    if (charged) Gun.overheat(tr, row, now); else Gun.tap(tr, row, now);
    for (let i = 0; i < (charged ? 3 : 1); i++) {
      const d = Gun.shot(gunRecoil, row, muscleOf(PLAYER), gunHands(PLAYER, gun), now);
      input.pitch = Math.max(-1.5, Math.min(1.5, input.pitch + d.up));
      input.yaw += d.aside;
    }
    noiseAt("shot", from, undefined, PLAYER, 1, { ...gunShotFacts(gun), charged }); // (modern guns: an overcharge sounds its own)
  }
  // (Slice 2a) How far the player's battery gun is charged (0..1), or null
  // when it is not charging.
  function gunCharge(now) {
    const g = Gun.held(holds, arms, PLAYER);
    return g && Gun.battery(g.row) && gunTrigger.chargeSince !== null ? Gun.chargeOf(g.row, gunTrigger.chargeSince, now) : null;
  }
  // (Slice 2a) The middle of body `v` (boltMiddle) (a placed body: some of its voxels).
  function boltMiddle(v) {
    const w = v && v.rigid && v.rigid.world, n = v && v.rigid ? v.rigid.count : 0;
    if (!w || !n) return null;
    const step = Math.max(1, Math.floor(n / 40)), m = [0, 0, 0];
    let k = 0;
    for (let i = 0; i < n; i += step) { m[0] += w[3 * i]; m[1] += w[3 * i + 1]; m[2] += w[3 * i + 2]; k++; }
    return m.map((c) => c / k);
  }
  // (Slice 2a) The body an overcharge bends toward: the whole body (not a
  // loose piece) whose middle is nearest the aim, within Gun.HOME_CONE and
  // 60 m; its id, or null.
  function homeTarget(from, dir) {
    let best = null, bestA = Gun.HOME_CONE;
    for (const v of placedBodies(fp)) {
      if (v.id >= Pieces.FIRST_LOOSE) continue;
      const m = boltMiddle(v);
      if (!m) continue;
      const w = [m[0] - from[0], m[1] - from[1], m[2] - from[2]], l = Math.hypot(w[0], w[1], w[2]);
      if (!(l > 0.5 && l < 60)) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, (w[0] * dir[0] + w[1] * dir[1] + w[2] * dir[2]) / l)));
      if (a < bestA) { bestA = a; best = v.id; }
    }
    return best;
  }
  // The look settles back after a shot (Gun.settle), a frame on.
  function gunSettle(dt) {
    if (!(Math.abs(gunRecoil.up) > 1e-5 || Math.abs(gunRecoil.aside) > 1e-5)) return;
    const gun = Gun.held(holds, arms, PLAYER), hands = gun ? gunHands(PLAYER, gun) : 1;
    const d = Gun.settle(gunRecoil, muscleOf(PLAYER), hands, dt);
    input.pitch = Math.max(-1.5, Math.min(1.5, input.pitch + d.up));
    input.yaw += d.aside;
  }
  // (The gun range, slice 2) Gun `gun`'s rounds as body `body` has them:
  // its own, and the rounds in the magazines for it in its chest rig.
  function gunRounds(body, gun) {
    const name = Gun.magOf(gun.weapon), mags = name ? (pouches.get(body) || []).filter((p) => p.weapon === name).map((p) => p.item) : [];
    return Gun.rounds(arrowsBy, gun.item, gun.row.mag, mags);
  }
  // R pressed with a gun in hand, room in its magazine and spare rounds:
  // it reloads (`reload 1 0`), and the reload runs to its end by itself
  // (`reload 1 1` after gun.reload_ms, or a round-at-a-time gun's rounds).
  // R again, a hand's press (gunFire), the gun gone or the body locked
  // stops it (`reload 1 2`: a revolver keeps the rounds in by then). Not E:
  // nothing within reach takes the reload's key from it any more, so a
  // weapon on the floor, the rack or the stand near cannot swallow it.
  // Returns the hint to show where nothing nearer is offered, or null.
  function gunReloadFrame(pressed) {
    const gun = Gun.held(holds, arms, PLAYER), now = performance.now();
    if (gunReload.since !== null) {
      if (!gun || fp.locked || pressed) gunReloadStop(now);
      else if (now - gunReload.since >= (gunReload.ms || gunKnobs().reloadMs)) {
        gunReload.since = null;
        if (net) net.send("reload 1 1");
        lineSound("reload 1 1", now); // (the sound pass, slice 2)
      }
      return null;
    }
    if (!gun) return null;
    const r = gunRounds(PLAYER, gun);
    if (!Gun.canReload(r, gun.row.mag)) return null;
    if (pressed && !fp.locked) {
      if (net && net.send("reload 1 0")) { gunReload.since = now; gunReload.ms = Gun.reloadMs(gun.row, r.loaded.length, r.spare.length, gunKnobs().reloadMs, !r.spare.some((x) => x.slot < gun.row.mag + 1000) && r.mags.some((m) => m.n > 0)) * (1 + RELOAD_HURT * woundedLimbs(PLAYER).arms.size); lineSound("reload 1 0", now); }
      return null;
    }
    const per = Math.max(1, Number(gun.row.pellets) || 1), sh = (n) => Math.ceil(n / per), fed = r.mags.filter((m) => m.n > 0);
    const noun = gun.weapon === "revolver" ? "speedloader" : "magazine";
    return { text: fed.length ? `R: ${gun.weapon === "revolver" ? "speedload" : "change magazine"} (${r.loaded.length}/${gun.row.mag}; ${fed.length} ${noun}${fed.length > 1 ? "s" : ""}, next ${fed[0].n})` : `R: reload (${sh(r.loaded.length)}/${sh(gun.row.mag)}, ${sh(r.spare.length)} spare${per > 1 ? " shells" : ""})`, take: true };
  }
  // The reload stopped short (`reload 1 2`).
  function gunReloadStop(now) {
    if (gunReload.since === null) return;
    gunReload.since = null;
    if (net) net.send("reload 1 2");
    lineSound("reload 1 2", now); // (the sound pass, slice 2)
  }
  // The walk while reloading: no run, dash or jump.
  const gunWalk = (sample) => (gunReload.since !== null ? Belt.moveInput(sample, Move.C.sv_maxspeed * Move.C.WALK, 1000) : sample);
  // The gun pose on body `body`'s `angles` this frame (Gun.pose), looking
  // along `look` (world, unit) from its facing `yaw`, while it holds a gun
  // and `can` (upright, no stow running), eased on and off.
  function gunPose(body, angles, look, yaw, can, now) {
    const st = gunShows.get(body), xb = Bow.held(holds, arms, body);
    // (slice 5b: a crossbow in both hands is shouldered as the rifle is)
    const gun = Gun.held(holds, arms, body) || (xb && Bow.spans(xb.row) ? { item: xb.item, weapon: xb.weapon, hand: 1, row: xb.row } : null);
    const dt = Math.max(0, Math.min(100, now - (st.t || now)));
    st.t = now;
    const want = gun && can && !(body === PLAYER && gunReload.since !== null) ? 1 : 0;
    st.can = can;
    st.held = !!gun;
    st.w = want ? Math.min(1, st.w + dt / GUN_EASE_MS) : Math.max(0, st.w - dt / GUN_EASE_MS); // (at 1 it stays: not eased down while wanted)
    st.look = null;
    if (!gun || !(st.w > 0) || !rig) return;
    // (crippling: K held, the gun turns round on the player, its muzzle
    // coming back at the face over the first two thirds of the hold)
    if (body === PLAYER && giveIn.since !== null && !giveIn.sent) look = giveInLook(look, Math.min(1, (now - giveIn.since) / (GIVE_IN_MS * 0.66)));
    const kick = Gun.kickAt(body === PLAYER ? gunRecoil : cb.recoil, now, muscleOf(body), gunHands(body, gun)); // (slice 4: the clone's own)
    // (slice 3: a gun held in both hands is shouldered, the trigger hand
    // nearer, the other on its fore-end)
    // (ranged grips: a pistol in both hands wrapped, a long gun's butt in
    // the shoulder; the gun's own way, which the drawn gun takes)
    const side = gun.hand ? "right" : "left", kind = Gun.kindOf(gun.row, gunHands(body, gun));
    const p = Gun.pose(rig, angles, Bow.toBody(look, yaw), side, kick, st.w, kind, gun.weapon, (voxelMm || 25) / 1000, body === PLAYER ? aimUp : 0);
    st.look = look.slice();
    st.barrel = p ? Bow.toWorld(p.barrel, yaw) : look.slice();
    st.weapon = gun.weapon;
    st.miss = p ? [p.miss, p.support] : null;
    st.kick = kick;
    st.item = gun.item;
    st.side = gun.hand ? "right" : "left";
  }
  // (crippling) The look `look` (world, unit) turned `u` (0..1, eased) of
  // the way round to point back at the face: up a little, then behind.
  function giveInLook(look, u) {
    const e = u * u * (3 - 2 * u), back = [-look[0], 0.45, -look[2]];
    const v = [0, 1, 2].map((k) => look[k] * (1 - e) + back[k] * e + (k === 1 ? Math.sin(Math.PI * e) * 0.6 : 0));
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((c) => c / l);
  }
  // (for the console and the browser checks: the gun's state)
  window.duelGun = () => ({ shows: [...gunShows].map(([b, st]) => ({ b, w: st.w, can: st.can, held: st.held, look: st.look, miss: st.miss, kind: st.weapon })), swing: !!fp.swing, reload: gunReload.since, recoil: { ...gunRecoil } });
  // Body `body`'s gun drawn in the pose (bones `bones`, world): its matrix
  // into `out` in place of the hand's carry, the grip in the palm, the
  // barrel (the model's y) along the look, lifted by the kick, the slide
  // (the model's −x) up. Whether it did (item `item` is the gun posed, the
  // pose shown at least half on).
  function gunMatrix(body, item, bones, out) {
    const st = gunShows.get(body);
    if (!st || !st.look || st.item !== item || !(st.w >= 0.5) || !rig || !out) return false;
    const palm = Bow.palmAt(rig, bones, st.side), A = Bow.armsOf(rig);
    if (!palm || !A) return false;
    const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((c) => c / l); };
    // (ranged grips: the bore where the pose points it, lifted by the
    // kick; the top turned with the trigger hand's fist round the grip)
    const lk = st.barrel || st.look, flat = unit([-lk[0] * lk[1], 1 - lk[1] * lk[1], -lk[2] * lk[1]]);
    const Y = unit(lk.map((c, k) => c + flat[k] * 0.5 * (st.kick || 0)));
    const o = 16 * A[st.side].hand, G = [0, Math.sin(15 * Math.PI / 180), Math.cos(15 * Math.PI / 180)];
    const fist = [0, 1, 2].map((r) => bones[o + r] * G[0] + bones[o + 4 + r] * G[1] + bones[o + 8 + r] * G[2]);
    const top = flat[0] * fist[0] + flat[1] * fist[1] + flat[2] * fist[2] > 0.3 ? fist : flat;
    const upY = top[0] * Y[0] + top[1] * Y[1] + top[2] * Y[2], U = unit(top.map((c, k) => c - Y[k] * upY));
    const X = U.map((c) => -c), Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
    const m = (voxelMm || 25) / 1000, g = Gun.GRIP_OF(st.weapon);
    const T = [0, 1, 2].map((r) => palm[r] - (g[0] * X[r] + g[1] * Y[r] + g[2] * Z[r]) * m);
    out.set([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1]);
    return true;
  }
  // (deathmatch) A puppet's gun along its look: its page posed its arms
  // (gunPose) but sends angles only, so here its look is its head's way
  // (Motion's face turns the head to the look; the gun's twist keeps it
  // there) and the gun shows while its trigger hand is closed as the gun
  // pose closes it (Gun.GUN_CURL: not reloading, swinging or carrying).
  // Without it gunMatrix finds no look and the gun is carried as a blade is.
  function puppetGun(body, bones) {
    const st = gunShows.get(body), n = npcs.get(body), A = rig && Bow.armsOf(rig);
    if (!st || !n || !n.angles || !A) return;
    const xb = Bow.held(holds, arms, body);
    const gun = Gun.held(holds, arms, body) || (xb && Bow.spans(xb.row) ? { item: xb.item, weapon: xb.weapon, hand: 1, row: xb.row } : null);
    const side = gun && gun.hand ? "right" : "left", f = n.angles[`${side}-fingers`];
    const posed = !!gun && !n.f.locked && !!f && Math.abs(f[0] - Gun.GUN_CURL) < 3;
    st.w = posed ? 1 : 0;
    st.held = !!gun;
    st.look = null;
    if (!posed) return;
    const o = 16 * A.head, l = Math.hypot(bones[o + 8], bones[o + 9], bones[o + 10]) || 1;
    st.look = [-bones[o + 8] / l, -bones[o + 9] / l, -bones[o + 10] / l];
    st.barrel = null;
    st.kick = 0;
    st.item = gun.item;
    st.weapon = gun.weapon;
    st.side = side;
  }
  // A round's reply: where it went out of the body (the tissue it bored on
  // along its way from where it met), blood is thrown on with what it kept.
  // (realistic guns, the owner: "blood should splatter copiously when an
  // entity is shot") a burst back out of the entry toward the shooter, and
  // a heavier cone out of the exit along the way on (a round that stayed
  // in: the entry's only, heavier)
  function gunExit(f, msg) {
    if (!f || !f.round || !f.s || !(msg.removed + msg.crushed > 0) || f.sprayed || f.energy) return; // (modern guns: a bolt sears, no blood) // (bullet hits at once: sprayed at contact already)
    const v = f.s.v, sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((x) => x / sp), back = d.map((x) => -x);
    const torn = msg.removed + msg.crushed, through = msg.momentum - msg.absorbed > 0 && msg.stoppedPm < 0;
    const depth = Math.min(0.5, (msg.removed * (voxelMm || 25)) / 1000);
    roundBlood(f.s.p, d, torn, through ? f.s.p.map((c, k) => c + d[k] * depth) : null, Number.isFinite(msg.id) ? msg.id : -1, blowPower(f.kg, sp, f.from, f.s.p));
  }
  const GUN_DROPS = 3000; // (the most drops a shot's spray may keep in the air) (hits that show: twice as many, for the bigger sprays)
  // (Hits that show, Ed 2026-12-17: "blood spatter/sprays a little more
  // dramatic without modifying the bleed-out timing") A round's blood at
  // contact, from unit way `d`, `torn` voxels taken: a burst back out of
  // the entry at `at` toward the shooter with a fine mist hanging round
  // it, and, out of `exit` (null: it stayed in), a heavier cone along the
  // way on with its own mist. Drops in the air only: the wounds' bleeding
  // (the server's) is untouched.
  function roundBlood(at, d, torn, exit, body = -1, power = 0) {
    const cap = Math.max(bloodKnobs.max_drops, GUN_DROPS), back = d.map((x) => -x), lift = [back[0], back[1] + 0.4, back[2]];
    Blood.spray(blood, at, back, Math.min(420, 90 + 4 * torn), 4.2, 0.65, cap);
    Blood.spray(blood, at, lift, Math.min(160, 50 + 2 * torn), 1.6, 1.1, cap); // (the mist)
    if (exit) {
      // (wall spatter: the exit's drops skip their own body a moment, so
      // they fly on instead of landing on it where they left)
      Blood.spray(blood, exit, d, Math.min(900, 180 + 8 * torn), 7.5, 0.5, cap, body);
      Blood.spray(blood, exit, d, Math.min(220, 60 + 3 * torn), 2.4, 1.2, cap, body);
    }
    if (power > BLOW.least) blowback(exit || at.map((c, k) => c + d[k] * BLOW.through_m), d, power, body, cap);
  }
  // (Wall spatter, Ed 2026-12-18: "any shots fired at this range [should]
  // have painted the wall behind the opponent, like blood spray + gibs sent
  // onto the wall backwards") A heavy round met close blows out the far
  // side, whether it came out or not: a fast, tight sheet of blood along
  // the way on, a slower fan under it, and scraps and lumps of flesh flung
  // after it; gibs that meet a wall stick there and splat (gibWall).
  // `power` 0..1: blowPower's. Drops in the air and gibs only: the wound
  // and its bleeding (the server's) are untouched.
  const BLOW = { full_j: 3000, near_m: 2.5, far_m: 9, least: 0.03, through_m: 0.22 };
  // The blow-out of a round of `kg` at `speed` m/s that left the muzzle at
  // `from` and met a body at `at`: its energy's share of BLOW.full_j (a
  // slug's ~3.2 kJ, a rifle's), full up to near_m away, none past far_m.
  function blowPower(kg, speed, from, at) {
    if (!(kg > 0) || !(speed > 0) || !from || !at) return 0;
    const dist = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    const near = Math.max(0, Math.min(1, (BLOW.far_m - dist) / (BLOW.far_m - BLOW.near_m)));
    return Math.min(1, (0.5 * kg * speed * speed) / BLOW.full_j) * near;
  }
  function blowback(at, d, power, body, cap) {
    const out = [d[0], d[1] + 0.06, d[2]];
    Blood.spray(blood, at, out, Math.round(120 + 680 * power), 9 + 7 * power, 0.16, cap, body);
    Blood.spray(blood, at, out, Math.round(60 + 240 * power), 5 + 2 * power, 0.45, cap, body);
    if (HEADLESS) return;
    const place = Place.current(), g = place ? Place.groundAt(place, at[0], at[2], at[1], 0) : null;
    const floor = g === null || g === undefined ? -Infinity : g + 0.02;
    Gun.throwDebris(debris, "scrap", at, out, Math.round(4 + 22 * power), 7 + 6 * power, 0.28, floor);
    if (power > 0.4) Gun.throwDebris(debris, "offal", at, out, Math.round(1 + 4 * power), 5 + 4 * power, 0.3, floor);
  }
  // A gib flying from p0 to p1 this frame that meets the place: where (Place.segment's
  // { at, normal }), and a splat of blood thrown on along its way to paint it.
  function gibWall(p0, p1, v) {
    const place = Place.current();
    const m = place ? Place.segment(place, p0, p1) : null;
    if (!m) return null;
    const sp = Math.hypot(v[0], v[1], v[2]);
    if (sp > 2) Blood.spray(blood, p0, v.map((x) => x / sp), Math.round(Math.min(40, 6 + 3 * sp)), Math.min(8, sp), 0.35, Math.max(bloodKnobs.max_drops, GUN_DROPS));
    return m;
  }
  window.duelBlowback = (at, d = [0, 0, 1], power = 1) => blowback(at, d, power, -1, Math.max(bloodKnobs.max_drops, GUN_DROPS)); // (browser checks)

  // ---- throwing (ranged, part 2, slice 1; throw.js) ----
  // A body's wind-up (body → { hand (0 left, 1 right), since (ms), item,
  // weapon, row, shape, hands (how many hold it) }), and the things thrown
  // and flown here (item → { by, weapon, row, f (Throw.start's), born,
  // done, doneAt, m (its drawn matrix), confirmed }); each one's draw id.
  // For either body by the same code: the clone's throws (slice 2) go
  // through throwLaunch as the player's do.
  const throwWinds = new Map(), hurled = new Map(), hurledIds = new Map(), hurledBones = new Map();
  // (each item's weapon as last seen held: what a lodged thrown thing is)
  const itemWeapon = new Map();
  const throwKnobs = () => Throw.knobs(tuningValues);
  // What `body`'s hand `hand` (0, 1) would throw: { item, weapon, row,
  // shape, hands }, or null (nothing thrown there: Throw.shapeOf).
  function throwable(body, hand) {
    const h = holds.get(`${body}:${hand}`);
    if (!h || !h.weapon || !arms) return null;
    const shape = Throw.shapeOf(arms, h.weapon), row = arms.weapons[h.weapon];
    if (!shape || !row) return null;
    const other = holds.get(`${body}:${1 - hand}`);
    return { item: h.item, weapon: h.weapon, row, shape, hands: other && other.item === h.item ? 2 : 1 };
  }
  // The line naming `body` (the player's lines say 1).
  const bodyWord = (body) => (npcs.has(body) ? body : 1);
  // `body` begins to wind up its hand `hand`: `windup <body> <hand>`.
  function throwWindUp(body, hand, now) {
    const t = throwable(body, hand);
    if (!t || throwWinds.has(body)) return false;
    if (!Down.allows(downOf(body).state, "throw")) return false; // (slice 2: on the feet only, the server's table)
    if (!net || !net.send(`windup ${bodyWord(body)} ${hand}`)) return false;
    throwWinds.set(body, { ...t, hand, since: now });
    windUpAsker = body; // (slice 2: a refusal is the last asker's)
    const at = handsOf(body); // (the sound pass, slice 2: heard; its held sound is rangedFrame's)
    if (at) noiseAt("throw", at, undefined, body, 1, { stage: "windup", weapon: t.weapon, weight: gramsOf(t.weapon) }, false);
    return true;
  }
  let windUpAsker = PLAYER;
  // `body` lets its wind-up down (Y let go first, block, locked).
  function throwLetDown(body) {
    if (!throwWinds.has(body)) return;
    throwWinds.delete(body);
    if (net) net.send(`letdown ${bodyWord(body)}`);
  }
  // The share (0..1) of a full wind-up `body` has now, or null.
  function throwShare(body, now) {
    const w = throwWinds.get(body);
    return w ? Throw.sharePm(throwKnobs(), now - w.since) / 1000 : null;
  }
  // `body` throws what its wind-up holds from `from` along `dir` (world,
  // unit), moving at `bodyV` (m/s): `throw <body> <hand> <share> <from>
  // <dir> <velocity>`, and the thing flown here from now. Under
  // throw.least_pm it is let down instead. Whether it was thrown.
  function throwLaunch(body, from, dir, bodyV, now) {
    const w = throwWinds.get(body);
    if (!w) return false;
    throwWinds.delete(body);
    const k = throwKnobs(), share = Throw.sharePm(k, now - w.since);
    if (share < k.leastPm || !net) { if (net) net.send(`letdown ${bodyWord(body)}`); return false; }
    // (an arrow in a throwing arm: lodged.arm_pm, as the server)
    const arms0 = Lodged.inBody(arrowsBy, body).map((a) => Lodged.armOf(a.part)).filter((a) => a !== null);
    const throwing = w.hands >= 2 ? [0, 1] : [w.hand];
    const armPm = arms0.some((a) => throwing.includes(a)) ? k.armPm : 1000;
    const speed = Throw.fullSpeed(k, w.row, w.hands, muscleOf(body), armPm) * (Math.floor(share) / 1000);
    const v = Throw.leaving(dir, speed, bodyV);
    const mm = (a) => a.map((c) => Math.round(c * 1000)).join(" ");
    const line = `throw ${bodyWord(body)} ${w.hand} ${Math.floor(share)} ${mm(from)} ${dir.map((c) => Math.round(c * 1000)).join(" ")} ${mm(bodyV || [0, 0, 0])}`;
    if (!net.send(line)) return false;
    hurled.set(w.item, { by: body, weapon: w.weapon, row: w.row, f: Throw.start(w.row, w.shape, from, v), born: now, done: false, doneAt: null, m: null, confirmed: false });
    // (the sound pass, slice 2: the release by its weight, and the thrower's effort)
    const grams = gramsOf(w.weapon);
    noiseAt("throw", handsOf(body) || from, undefined, body, 1, { stage: "release", weapon: w.weapon, weight: grams, shape: w.shape, share: share / 1000, speed });
    const wd = windOf(body);
    if (wd && SoundEvents.voiceDue(voiceLast, body, "effort", now)) speak(body, SoundEvents.effortOf({ heavy: grams > 1500, held: true, charge: share / 1000 }, wd.wind, wd.capacity, windStrength(body, now)), now);
    return true;
  }
  // This frame of the player's throw: a press with Y held (kind "throw")
  // winds that hand up (nothing else comes of it); letting its button go
  // throws, letting Y go first lets it down. Whether the press was a throw's.
  // (Throwing, slice 3: a bow held is thrown so, in both hands. Y while the
  // bow is drawn, an arrow nocked, does nothing: let the draw down first.)
  function throwInput(inp, now) {
    const p = inp.pressed;
    if (p && p.kind === "throw") {
      inp.pressed = null;
      fp.early = null;
      const hand = p.hand === "left" ? 0 : 1;
      if (!fp.swing && !bowDraw && !throwWinds.has(PLAYER) && Down.allows(downOf(PLAYER).state, "throw") && (hand === 0 ? fp.grasp.left : fp.grasp.right)) throwWindUp(PLAYER, hand, now);
    }
    const w = throwWinds.get(PLAYER);
    if (!w) return;
    if (!holds.get(`${PLAYER}:${w.hand}`) || holds.get(`${PLAYER}:${w.hand}`).item !== w.item) { throwLetDown(PLAYER); return; }
    // (Y let go while the button is held lets it down; both let go within
    // a frame throws)
    if (Input.attackHeld(input, w.hand === 0 ? "left" : "right")) { if (!Input.throwHeld(input)) throwLetDown(PLAYER); return; }
    const dir = bowAim(standEye || player.p);
    throwLaunch(PLAYER, bowFrom(dir), dir, player.v, now);
  }
  // A thrown thing's state at `t` s on its flight with balance point `p`
  // and velocity `v`: { at (its attitude), b (its blade) }.
  const hurledAt = (h, p, v, t) => { const at = Throw.attitude(h.f, t, v); return { at, b: Throw.blade(h.f, p, at) }; };
  // Each thing flown here, a frame on: stepped finely, tested against the
  // bodies its thrower fights and their held weapons (a meeting sends
  // `shot <item>` and a strike line along its flight on through them,
  // `throw`, what leads it) and against the room (`land <item> <at>
  // <stuck>`: it lies on the floor, or stays stuck, as the server puts it).
  function throwFly(now, dt) {
    if (!hurled.size || !arms) return;
    const k = throwKnobs(), metres = (voxelMm || 25) / 1000;
    const against = new Map();
    const of = (by) => {
      if (!against.has(by)) { const F = npcs.has(by) ? npcs.get(by).f : fp; against.set(by, { F, bodies: placedBodies(F).filter((v) => v.placed && v.id !== by), solids: foeSolids(F) }); }
      return against.get(by);
    };
    for (const [item, h] of hurled) {
      if (h.done) continue;
      if (now - h.born > 15000) { h.done = true; continue; }
      const { F, bodies, solids } = of(h.by);
      const reach = Cut.reach(h.row, voxelMm || 25, h.f.shape === "point");
      const c = Throw.dragPerM(k, h.f.fig);
      let t = h.f.t;
      const wet = Water.flight(water, now, waterKnobs);
      for (const seg of Bow.fly(h.f.s, dt, c, wet, waterKnobs.arrow, windAt(h.f.s.p))) { // (hazards, slice 2: as an arrow's) (weather, slice 4: and the wind's)
        missileWet(h, seg, wet, h.by, "thrown"); // (the sound pass, slice 2)
        const step = dt / Math.max(1, Math.ceil((Math.max(1, Math.hypot(...h.f.s.v) + 9.81 * dt) * dt) / Bow.STEP_M));
        const A = hurledAt(h, seg.from.p, seg.from.v, t), B = hurledAt(h, seg.to.p, seg.to.v, t + step);
        let hit = null;
        for (const v of bodies) {
          const u = Bout.firstTouch(A.b, B.b, [v], reach, [], h.row);
          if (u >= 0 && (!hit || u < hit.u)) hit = { u, v };
        }
        const wt = Bout.weaponTouch(A.b, B.b, solids, h.row), foe = foeOf(F);
        const fv = foe && bodies.find((v) => v.id === foe.id);
        if (wt && fv && (!hit || wt.u < hit.u)) hit = { u: wt.u, v: fv, w: wt };
        const m = Throw.meets(A.b, B.b);
        if (hit && (!m || hit.u <= m.u)) { throwShot(item, h, seg, t, step, hit, now); break; }
        if (m) {
          const at = m.u > 0 ? hurledAt(h, seg.from.p.map((c0, i) => c0 + (seg.to.p[i] - c0) * m.u), seg.to.v, t + step * m.u) : A;
          const sunk = Throw.sticks(h.f, at.at, m, seg.to.v, k);
          const p0 = sunk > 0 ? at.b.base.map((c0, i) => c0 + at.at.a[i] * sunk) : at.b.base;
          const b = { base: p0, tip: p0.map((c0, i) => c0 + at.at.a[i] * h.f.fig.len) };
          h.m = Throw.matrix(h.row, b, at.at.e, metres, h.m || new Float32Array(16));
          // (the arena, slice 4: the block it met takes it, by what leads it, before it lands)
          const mb = blockNamed(m.block);
          if (net && mb !== null) net.send(`meets ${item} ${mb} ${Live.surfaceOf(m.normal.map((c) => -c || 0))} ${Throw.variant(h.f, at.at, seg.to.v)}`);
          if (net) net.send(`land ${item} ${Throw.pieceAt(h.m).join(" ")} ${sunk > 0 ? 1 : 0}`);
          missileMeets(m, seg.to.v, h.by, "thrown", h.weapon, sunk > 0); // (the sound pass, slice 2)
          h.done = true;
          h.doneAt = now;
          break;
        }
        h.f.s = seg.to;
        t += step;
        h.f.t = t;
      }
    }
  }
  // A thrown thing met body `hit.v` at `hit.u` of `seg` (from `t` s, `step`
  // s long): the line runs it from a little before there on through 0.6 m
  // at its speed, turning as it flies, what leads it at the meeting named.
  function throwShot(item, h, seg, t, step, hit, now) {
    const p0 = [0, 1, 2].map((i) => seg.from.p[i] + (seg.to.p[i] - seg.from.p[i]) * hit.u);
    const v = seg.to.v, sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((x) => x / sp), t0 = t + step * hit.u;
    const back = 0.1, ahead = 0.6, n = 9, samples = [];
    for (let i = 0; i < n; i++) {
      const s0 = -back + ((back + ahead) * i) / (n - 1);
      samples.push(hurledAt(h, p0.map((c, k) => c + d[k] * s0), v, t0 + s0 / sp).b);
    }
    const at = hurledAt(h, p0, v, t0);
    const variant = Throw.variant(h.f, at.at, v);
    h.done = true;
    h.doneAt = now;
    h.f.s = { p: p0, v };
    h.f.t = t0;
    const target = strikeTarget(hit.v);
    const heldMet = missileMetHeld(hit.w, hit.v.id, p0, v, h.by, "thrown", h.weapon); // (the sound pass, slice 2)
    if (!target || !net) return;
    let line = null;
    try {
      line = Cut.request(h.by, h.weapon, "throw", variant, 0, 0, ((back + ahead) / sp) * 1000, samples, [target], undefined, undefined, null);
    } catch (e) {
      logOnce("throw", e);
    }
    if (line && net.send(Respawn.tail(`shot ${item}${line.slice("strike".length)}`, enemy))) missileAwait(item, h.by, hit.v.id, p0, "thrown", h.weapon, variant, heldMet, now, { samples, v: hit.v, row: h.row, reach: Cut.reach(h.row, voxelMm || 25, h.f.shape === "point") });
  }
  // The floor frame's places: a thing the server has put down (on the
  // floor, in a body, in a shield) is no longer flown or drawn here.
  function throwFloor(arrows) {
    for (const [item, h] of Array.from(hurled)) {
      const a = arrows.get(item);
      if (a && a.kind === "flying") h.confirmed = true;
      else if (h.confirmed || (a && a.kind !== "flying")) hurled.delete(item);
    }
  }
  // A refused throw: its thing is not flown here (the server keeps it in
  // hand); a refused wind-up: none. Whether the message was the throw's.
  // (Both name their body, `throw: body 1: <why>`: only that body's
  // unconfirmed throw or wind-up ends, and the player's is said on screen
  // a moment, as a refused swap.)
  function throwRefused(message) {
    const m = /^(throw|windup): (?:body (\d+): )?(.*)$/s.exec(message);
    if (!m) return false;
    const body = m[2] ? Number(m[2]) : windUpAsker;
    if (m[1] === "throw") { for (const [item, h] of hurled) if (!h.confirmed && h.by === body) hurled.delete(item); }
    else throwWinds.delete(body);
    console.warn(`${m[1]} refused (body ${body}):`, m[3]);
    if (body === PLAYER) swapError = { text: `can't throw: ${m[3]}`, until: performance.now() + Rack.SWAP_ERROR_MS };
    return true;
  }
  // Each thrown thing drawn: in flight (flown here), lodged in a body, in a
  // shield; its draw id from Throw.DRAW on.
  function throwDraw(bodies, posed) {
    const shown = new Set(), metres = (voxelMm || 25) / 1000;
    const put = (item, weapon, m) => {
      const id = Throw.drawId(hurledIds, item);
      if (id === null || !showItem(id, item, weapon, 0, true)) return;
      shown.add(id);
      bodies.push({ id, bones: m, rest: swordRest, hide: NO_HIDE });
    };
    const mat = (item) => { if (!hurledBones.has(item)) hurledBones.set(item, new Float32Array(16)); return hurledBones.get(item); };
    const weaponOf = new Map();
    for (const [item, h] of hurled) {
      weaponOf.set(item, h.weapon);
      if (h.done && h.m) { put(item, h.weapon, h.m); continue; }
      const at = hurledAt(h, h.f.s.p, h.f.s.v, h.f.t);
      h.m = Throw.matrix(h.row, at.b, at.at.e, metres, h.m || new Float32Array(16));
      put(item, h.weapon, h.m);
    }
    for (const [item, a] of arrowsBy) {
      if (item >= Bow.FIRST || hurled.has(item) || !a || (a.kind !== "lodged" && a.kind !== "shield")) continue;
      const weapon = itemWeapon.get(item), row = weapon && arms && arms.weapons[weapon];
      if (!row) continue;
      const where = a.kind === "lodged" ? lodgedAt(a, posed) : shieldArrowAt(a);
      if (!where) continue;
      const d = where.d.map((c) => c / (Math.hypot(...where.d) || 1)), len = (Number(row.length_mm) || 0) / 1000;
      const base = where.p.map((c, i) => c - d[i] * len);
      let e = [d[2], 0, -d[0]];
      if (Math.hypot(...e) < 1e-6) e = [1, 0, 0];
      put(item, weapon, Throw.matrix(row, { base, tip: where.p }, e, metres, mat(item)));
    }
    for (const [item, id] of Array.from(hurledIds)) {
      if (!shown.has(id)) { if (itemShown.has(id)) dropSet(id); hurledIds.delete(item); }
    }
  }

  const holdsWait = Clone.holdsGate(); // `holds` as shown, and a frame waiting for the cut
  const SPAWN_HOLDS = () => Rack.spawnHolds(PLAYER, CLONE);
  const playerOffBones = new Float32Array(16);
  // Each body's hands' last items (3D-1), where a dropped one starts: by
  // body, "left" / "right" → { item, weapon, c (carriedBy's), bones (its
  // drawn model's matrix), at (the item's world matrix, itemAt; null: not
  // known this frame), heldAt (ms) } or null. The player's are as last
  // drawn; the clone's follow its hand every frame it is drawn (a weapon
  // the server has just dropped is carried until its cut's reveal).
  const lastPlace = new Map(); // (dropped gear lies where it fell) body → where it was when its record went (bodyDropAt)
  const lastHeld = new Map([[PLAYER, { left: null, right: null }], [CLONE, { left: null, right: null }]]);
  // What carried `c` (carriedBy's, of body `id`) is held at, from its drawn
  // model's matrix `m` (null: worked out by followHeld), noted for its hand.
  function noteHeld(id, c, m) {
    const recs = lastHeld.get(id), hand = c.held.hand === "left" ? "left" : "right";
    const r = recs[hand] || (recs[hand] = { bones: new Float32Array(16), itemAt: new Float32Array(16), at: null });
    r.item = c.held.id;
    r.weapon = c.held.weapon;
    r.c = c;
    r.heldAt = performance.now();
    if (m) placeHeld(r, m);
    return r;
  }
  function placeHeld(r, m) {
    const a = itemAt(r.c, m, r.itemAt);
    if (a !== r.itemAt) r.itemAt.set(a);
    r.at = r.itemAt;
  }
  // Each of body `id`'s noted items placed at its hand as posed (`bones`).
  function followHeld(id, bones) {
    for (const r of Object.values(lastHeld.get(id))) {
      if (!r || !r.c || !r.c.row) continue;
      placeHeld(r, liveRoll(id, r.c.row, Attack.itemMatrix(rig, bones, r.c.row, (voxelMm || 25) / 1000, r.bones, r.c.held.hand), r.c.held.hand));
    }
  }
  // The edge leads (the force model, slice 1): item matrix `m` of body
  // `id`'s carried `row` turned about the weapon's own axis by its live
  // weapon's wrist turn (Live.edgeTurn, last frame's), in place; any other
  // as it is.
  // (the flail, slice 2: and a flail in `hand` turned by its wrist's
  // circle while it spins or eases out of one, flailRoll)
  function liveRoll(id, row, m, hand) {
    const L = liveStates.get(id);
    return flailRoll(id, row, L && L.row === row && L.s.edge ? Live.rollMatrix(m, L.s.edge, (voxelMm || 25) / 2000) : m, hand);
  }
  // Where dropped item `piece` (a Pieces record: its weapon `item`) of body
  // `id` starts (Pieces.dropRecord over that body's hands' last records):
  // `claims` (body → a Set, fresh each frame) keeps two of one kind dropped
  // together from starting at one hand; only the body's own pieces claim.
  function dropFrom(id, piece, claims) {
    // (weapon damage, slice 3: debris starts where it broke, from the hand
    // that held the item it came off: the item that just lost voxels, or,
    // a stub let go whole, the item itself)
    if (piece.item === "debris") {
      const records = Object.values(lastHeld.get(id) || {}).filter((r) => r && r.at);
      const self = floorItem && floorItem.get(piece.id);
      const recent = lastBroke && performance.now() - lastBroke.at < 3000 ? lastBroke.item : null;
      const r = records.find((q) => q.item === self) || records.find((q) => q.item === recent);
      if (r) return r.at;
    }
    const now = holds ? new Set(Weapons.items(holds, id, arms).map((e) => e.item)) : new Set();
    const r = Pieces.dropRecord(Object.values(lastHeld.get(id)), piece, now, piece.origin === id ? claims.get(id) : null);
    return r ? r.at : null;
  }
  // Where a weapon drawn with its grip's shape (`c`, carriedBy) would lie as
  // its item, for the drawn matrix `m`: the item is the weapon's own model,
  // so a shape row's matrix (the one-handed spear's, whose hand is further
  // along the shaft) is moved along the shaft until the two models' butts
  // meet (into `out`); `m` itself when the drawn model is the item's.
  function itemAt(c, m, out) {
    const rows = modelRows(c);
    if (!rows) return m;
    const by = rows * ((voxelMm || 25) / 1000);
    out.set(m);
    for (let r = 0; r < 3; r++) out[12 + r] += m[4 + r] * by;
    return out;
  }
  // How many rows the model drawn for `c` (carriedBy) sits from its
  // weapon's own model along the blade (Paint.shapeRows): 0 unless it is
  // drawn with a grip's shape row (the one-handed spear's, 16 rows at 25 mm).
  function modelRows(c) {
    if (!c || c.model === c.held.weapon) return 0;
    const drawn = models.get(c.model), item = models.get(c.held.weapon);
    return drawn && item ? Paint.shapeRows(drawn.cells, item.cells) : 0;
  }
  // The rack's places (the server's `rack`: place → { item, weapon } or
  // null): as a fresh arena has them until told.
  Rack.setRange(RANGE); // (the gun range: its racks are the server's to say)
  let rack = Rack.SPAWN();
  // The broken bones (the server's `breaks`: { body, part, segment, level,
  // y } each) as shown (a strike's wait for its cut's reveal, as the caps
  // do: `waiting.breaks`); each body's fully broken segments hang (its
  // record's `brk`, Rig.breakage: its hinges are made with its voxels, and
  // with them its record's `skin`, its skin with the break bones, and `rest`).
  let breaks = [];
  // A strike's hinges as they hung when it was sent, kept for the pieces
  // it freed ({ hinges (Rig.snapshot), ids (piece ids not yet carried) },
  // or null).
  // By strike id, the last few strikes' hinges (Rig.snapshot, taken when
  // sent); by piece id, those its strike freed it with, until it is carried.
  const hingeSnaps = new Map(), carryFor = new Map(), SNAPS = 8;
  const keepLast = (map, key, value) => { map.set(key, value); while (map.size > SNAPS) map.delete(map.keys().next().value); };
  // The held weapon's stains waiting for their strike's reply (Paint.stainKeep).
  const stains = Paint.stainQueue();
  // The model each weapon body (the hands' and the items') has uploaded:
  // body id → its weapon id, or an item's key (showItem).
  const itemShown = new Map();
  // (items as matter, slice 1) each item's voxels as the server holds them
  // (frame 5): item → { cells (in its model's order, as Weapons.model's),
  // ver }; which item lies as each loose body (`floor`); and each item's
  // drawn model, by "item:rows" (itemModel).
  const itemCells = new Map(), itemModels = new Map();
  let floorItem = new Map(), itemVer = 0, lastBroke = null;
  // (items as matter, slice 3a-1) the armour each body wears (the `armour`
  // lines after `floor`: body → [{ item, piece }]), and each wearer's shell
  // (its armour voxels outside its skin: a voxel set drawn as body SHELL +
  // the wearer's id, posed with the wearer's bones; dressSet)
  let armourBy = new Map();
  // (the clone's armour tactics) armour item → the most voxels it has been seen with
  const armourSeen = new Map();
  const shells = new Map(), SHELL = 5000000;
  // (the armour stand, 6d) what hangs on each body's stand (the `stand`
  // lines after `armour`: body → [{ item, suit, piece }]); each piece's
  // middle on a mannequin as last seen, by body (Stand.middle: a map piece
  // → [x, y], what a look at a bare place aims at); the stand target this
  // frame (Stand.target, or null: what is lit); and the mannequins' world
  // matrices
  let standBy = new Map(), standTarget = null, standEye = null;
  const standMiddles = new Map([[1, new Map()], [2, new Map()]]);
  const standAt = Stand.mannequins().map(() => new Float32Array(16));
  // (body cosmetics) Each body's look (Groom): the code its page chose
  // (the `kind` frame's fourth number, bodyLooks), else one drawn from its
  // id, form and figures (a new opponent's figures are drawn anew, and so
  // its look). Laid on as a template, made once for its look, make,
  // figures and armour (its grown hair and its painted scalp, from its
  // voxels then), and fitted to its voxels at every build (Groom.fit: hair
  // that no longer hangs from its head is gone). A piece keeps the
  // template of the body it was cut from, as it was when first seen.
  // Humans only (kind 0). The grown hair is a set drawn as body HAIR + the
  // id, posed with its bones, as the armour's shell is.
  let bodyLooks = new Map();
  const grooms = new Map(), groomed = new Map(), hairs = new Map(), HAIR = 6000000;
  // (outfits, outfit.js) the outfit its look names, laid on the same way:
  // a template made once for its look, make and figures (not its armour:
  // what it wears only leaves off the outfit's voxels on those pieces),
  // fitted at every build; drawn as body OUTFIT + the id, its flush part
  // painted on the skin with the scalp's paint
  const outfits = new Map(), dressed = new Map(), OUTFIT = 8000000;
  // (a code at or past DRAWN_LOOK is a draw the server made for a new
  // opponent, build::draw_look: its look rolled from the low 32 bits)
  const DRAWN_LOOK = 2 ** 39;
  function lookCodeOf(id) {
    if (bodyLooks.has(id)) {
      const c = bodyLooks.get(id);
      return c >= DRAWN_LOOK ? Groom.encode(Groom.roll(c % 2 ** 32, formOf(id))) : c;
    }
    // (drawn from its id and form only: its figures change as it grows
    // and come after its kind, so a look drawn from them changed in play)
    return Groom.encode(Groom.roll(Groom.seedOf(id, formOf(id), null), formOf(id)));
  }
  const worldCells = (cells) => cells.map((c) => { const o = Groom.rebase(origins)[c.part] || [0, 0, 0]; return { part: c.part, tissue: c.tissue, x: o[0] + c.x, y: o[1] + c.y, z: o[2] + c.z }; });
  function groomOf(id, set) {
    if (HEADLESS || !origins) return null;
    const worn = (armourBy.get(id) || []).map(({ item }) => itemCells.get(item)).filter((known) => known);
    let g = grooms.get(id);
    if (id >= Pieces.FIRST_LOOSE) {
      if (!g) {
        const rec = pieces.pieces.get(id), from = rec && rec.kind !== Pieces.ITEM ? grooms.get(rec.origin) : null;
        if (!from) return null;
        grooms.set(id, (g = from));
      }
    } else {
      if (kindOf(id) !== 0) return null;
      const code = lookCodeOf(id), f = bodyFigures.get(id) || {};
      const sig = `${code}:${formOf(id)}:${f.frame}:${f.muscle}:${f.fat}:${(armourBy.get(id) || []).map((a) => a.item).join(",")}:${worn.length}`;
      if (!g || g.sig !== sig) {
        const look = Groom.decode(code);
        const tpl = Groom.template(look, worldCells(Array.from(set.voxels.values())), worldCells(worn.flatMap((k) => k.cells)));
        // (outfits: made again only for a new look, make or figures)
        const osig = sig.split(":").slice(0, 5).join(":");
        let o = outfits.get(id);
        if (!o || o.sig !== osig) outfits.set(id, (o = { sig: osig, tpl: Outfit.template(look, worldCells(Array.from(set.voxels.values()))) }));
        g = { sig, look, tpl, palette: Groom.palette(look, Voxels.COLORS), outfit: o.tpl };
        grooms.set(id, g);
      }
    }
    const wornCells = worldCells(worn.flatMap((k) => k.cells));
    // (outfits) its outfit, left off the pieces it wears; what the outfit
    // keeps on the head is a helmet to the hair
    const dress = Outfit.fit(g.outfit, set, Groom.rebase(origins), new Set(wornCells.map((c) => Outfit.pieceOf(c.part, c.y))));
    const helmet = wornCells.filter((c) => c.part === 0).map((c) => [c.x, c.y, c.z]).concat(dress.head);
    const fit = Groom.fit(g.tpl, set, Groom.rebase(origins), helmet, (g.palette || Voxels.COLORS)[0]);
    const paint = dress.paint.size ? new Map([...fit.paint, ...dress.paint]) : fit.paint;
    const out = { palette: g.palette, paint, hair: fit.hair, sig: fit.sig, outfit: dress.set, outfitSig: dress.sig };
    groomed.set(id, out);
    return out;
  }
  // (outfits, browser checks) each body's look as last fitted
  window.duelDress = () => Array.from(groomed, ([id, g]) => ({ id, code: lookCodeOf(id), look: grooms.get(id) && grooms.get(id).look, paint: g.paint ? g.paint.size : 0, hair: g.hair ? g.hair.voxels.size : 0, outfit: g.outfit ? g.outfit.voxels.size : 0 }));
  // a body's look (Voxels.exposed's) with its groom's palette and paint
  const groomLook = (g, look) => (g ? { ...(look || {}), palette: g.palette || (look && look.palette) || undefined, paint: g.paint } : look);
  // The wearer of armour item `item`, or null.
  const wearerOf = (item) => { for (const [body, list] of armourBy) if (list.some((a) => a.item === item)) return body; return null; };
  // Body `id`'s set (`set`) dressed in its armour, before it is shaded: an
  // armour voxel on a cell the body has recolours that voxel (cloth and mail
  // lie in place of the skin); the rest (plate's shell) goes in its shell
  // set, only where the body still has a voxel of that part within two cells
  // along an axis (a shell never floats over a limb cut off). Returns the
  // shell set, or null when it has none.
  // (performance pass, slice 5) dressSet kept with the set (Dressing)
  function dressKept(id, set) {
    const items = (armourBy.get(id) || []).map(({ item }) => shellShown(item, itemCells.get(item))).filter((known) => known);
    const kept = set.dressing || (set.dressing = Dressing.create());
    const { shell } = Dressing.dress(kept, set, items);
    if (meshAid.check) { meshAid.checked++; if (!Dressing.check(set, items, shell)) meshAid.differ++; }
    return shell;
  }
  function dressSet(id, set) {
    if (set.armourKeys) for (const k of set.armourKeys) { const v = set.voxels.get(k); if (v) delete v.rgb; }
    set.armourKeys = [];
    const worn = armourBy.get(id);
    if (!worn || !worn.length) return null;
    const shell = Voxels.create();
    const near = (c) => {
      for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        for (const k of [1, 2]) if (set.voxels.has(Voxels.key(c.part, c.x + a * k, c.y + b * k, c.z + d * k))) return true;
      }
      return false;
    };
    for (const { item } of worn) {
      const known = shellShown(item, itemCells.get(item));
      if (!known) continue;
      for (const c of known.cells) {
        const k = Voxels.key(c.part, c.x, c.y, c.z), v = set.voxels.get(k);
        if (v) { v.rgb = c.rgb; set.armourKeys.push(k); } else if (near(c)) Voxels.put(shell, c.part, c.x, c.y, c.z, 0, 0, c.rgb);
      }
    }
    return shell.voxels.size ? shell : null;
  }
  let bladeHeld = undefined; // the player's held item and weapon whose paint body 100 carries ("item:weapon")
  let bladeItem = null; // the item body 100 carries (null: none)
  let playerAngles = null;
  // The bodies a blade can cut (the clone and the pieces), by id: { id,
  // rigid (its voxels for rigid placement, Cut.rigid), exposed (its drawn
  // instances, Voxels.exposed), instance (per voxel of rigid, its instance
  // there, −1 when not drawn on the surface, so the preview's voxels can be
  // highlighted), voxels (the voxels of rigid, in its order: what a drop
  // lands on), shown and shownCount (the highlight last uploaded:
  // instance indices, so an unchanged one is not sent again), placed (this
  // frame), centre and radius (its bounding sphere where placed), top (its
  // highest point) }; remade when its set changes.
  const cuttable = new Map();
  // The player's body as drops meet it and paint runs on it: an entry like
  // cuttable's (never a cut's or the reticle's), or null.
  let playerBody = null;
  // Each drawn body's instances by voxel, to tint them: id → { exposed,
  // index (Map voxel key → instance) }; remade with the body.
  const drawn = new Map();
  // This frame's reticle: the blade samples (or null) and where they first
  // meet a body (world, or null).
  // For a blunt weapon, `head` is its head (Cut.head): the preview is
  // where the head lands, and the path ends in a disc of its size.
  // `close`: only a zone short of the head (a shaft, a haft) would meet a
  // body (Cut.tooClose): the path is drawn thin and dim, with no ring.
  // `met`: the ids of the bodies the preview met (the hovered part is
  // tinted bright on one of them, Overhead.hoverTint).
  const aim = { samples: null, contact: null, head: null, close: false, met: new Set() };
  const headAt = [0, 0, 0]; // the head's middle at the path's end, reused
  let highlightStale = true;

  // The rig and its skinning description wait for both `scale` and
  // `anatomy` (the knees snap to voxel layers).
  let rig = null, skin = null, rest = null, head = -1;
  let footBones = [-1, -1]; // the left and right feet's bones (smearFrame)
  let handBone = -1, leftHandBone = -1; // the right and left hands' (a swing's noise, H's blow)
  let foreBones = [-1, -1]; // the left and right forearms' (H's blow)
  let torsoBone = -1, neckBone = -1; // the waist's and neck's (the clone's aim at the player's chest)
  let jointBones = {}; // (the clone's armour tactics) joint name → bone index
  let handParts = [-1, -1]; // the left and right hands' part indices (which hands a body has: Hands.counts)
  const sets = new Map(); // body id → voxel set: made by a body's first snapshot or changes
  const pieces = Pieces.create(); // loose bodies from the server's `pieces` frame (ids 1000 and up)
  let piecesWhole = new Map(); // (persistence) the server's whole `pieces` set, kept up by `pieces~` changes
  const blood = Blood.create({ seed: (Math.random() * 2 ** 32) >>> 0 }); // the wounds and their drops
  const bloodKnobs = Blood.knobs(); // `blood.*` tuning values, in natural units
  const paint = Paint.create({ seed: (Math.random() * 2 ** 32) >>> 0 }); // the stains
  // Rest-pose part origins in body space (`Voxels.origins`), known once both
  // `scale` and `anatomy` have come; null if the pivots are off the grid, in
  // which case each part is drawn on its own. Bodies wait for it.
  let voxelMm = null, anatomyParts = null, origins;
  const logged = new Set(); // each distinct problem is reported once
  const logOnce = (what, e) => {
    if (logged.has(e.message)) return;
    logged.add(e.message);
    console.error(`${what}:`, e.message);
  };
  function placeParts() {
    if (voxelMm === null || anatomyParts === null) return;
    rig = Rig.build(anatomyParts, voxelMm);
    skin = Rig.skin(rig, voxelMm);
    rest = Rig.rest(rig);
    demoAngles = Rig.zero(rig);
    playerAngles = Rig.zero(rig);
    for (const n of npcs.values()) n.angles = Rig.zero(rig);
    cb.bones = playerBones = null;
    for (const m of mortals.values()) {
      m.brk.hinges = []; // (made again with the body's voxels, below)
      m.skin = m.rest = null;
    }
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    head = index("head");
    footBones = [index("left-foot"), index("right-foot")];
    handBone = index("right-hand");
    leftHandBone = index("left-hand");
    foreBones = [index("lower-left-arm"), index("lower-right-arm")];
    torsoBone = index("torso");
    neckBone = index("neck");
    // (the clone's armour tactics: the joints whose plate leaves a gap)
    jointBones = { "left-shoulder": index("upper-left-arm"), "right-shoulder": index("upper-right-arm"), "left-elbow": index("lower-left-arm"), "right-elbow": index("lower-right-arm"), "left-knee": rig.bones.findIndex((b) => b.id === "left-shin"), "right-knee": rig.bones.findIndex((b) => b.id === "right-shin") };
    handParts = [leftHandBone, handBone]; // (a part's bone is its own index)
    const ids = rig.parts.map((p) => p.id);
    hides = [false, true].map((firstPerson) => [false, true].map((gloves) => Camera.hidden(ids, { firstPerson, gloves })));
    try {
      origins = Voxels.origins(anatomyParts, voxelMm);
    } catch (e) {
      logOnce("anatomy", e);
      origins = null;
    }
    for (const set of sets.values()) set.dirty = true;
  }

  function dropSet(id) {
    Hits.forgetBody(predictBook, id); // (instant hits, slice 3)
    if (shells.has(id)) { shells.delete(id); drawn.delete(SHELL + id); Render.dropBody(renderer, SHELL + id); }
    Paint.dropBody(paint, SHELL + id); // (blood on armour: its shell's paint)
    if (hairs.has(id)) { hairs.delete(id); drawn.delete(HAIR + id); Render.dropBody(renderer, HAIR + id); } // (body cosmetics)
    if (dressed.has(id)) { dressed.delete(id); drawn.delete(OUTFIT + id); Render.dropBody(renderer, OUTFIT + id); } // (outfits)
    if (id >= Pieces.FIRST_LOOSE) outfits.delete(id);
    if (id >= Pieces.FIRST_LOOSE) grooms.delete(id);
    groomed.delete(id);
    sets.delete(id);
    shadeBuilt.delete(id);
    cuttable.delete(id);
    drawn.delete(id);
    if (id === PLAYER) playerBody = null;
    itemShown.delete(id);
    Paint.dropBody(paint, id);
    Render.dropBody(renderer, id);
    Bout.forgetEarly(waiting, id); // (changes kept for its record: it will not come)
  }
  // Frees the sets of loose bodies that are not (or no longer) pieces.
  function sweepSets(now) {
    for (const id of Pieces.unlisted(pieces, sets, now)) dropSet(id);
  }

  let net = null;
  // (blood, slice 2: the ` menu's "wrap now" is the browser's own, for the
  // clone's mind: Mend, not yet built; never sent)
  // (blood, slice 2) the clone's wrapping (Mend), when a blow last changed
  // its voxels (it interrupts the wrap), and what it was told
  const mendKnobs = () => {
    const v = (k, d) => (Number.isFinite(tuningValues[k]) ? tuningValues[k] : d);
    return { wrapUl: v("clone.wrap_ul_s", 20000000) / 1000, range: v("clone.wrap_range_mm", 3000000) / 1e6, retryMs: v("clone.wrap_retry_ms", 2000000) / 1000 };
  };
  function mendCtx(now, caps) {
    const hands = caps !== null && caps !== undefined ? ((caps & 1) ? 1 : 0) + ((caps & 2) ? 1 : 0) : 2;
    const struck = cb.hitAt > cb.mendSeenAt || cb.struckAt > cb.mendSeenAt; // (fix-ups: or its own live blow, which ends a wrap on the server too)
    cb.mendSeenAt = now;
    return {
      wounds: woundList().filter((w) => w.body === cb.id), rolls: (belts.get(cb.id) || []).length, hands,
      woozy: woozyOf(cb.id), wrapMs: Belt.wrapMs(tuningValues, hands), struck, force: cb.wrapAsked, down: cb.f.locked || !Down.allows(downOf(cb.id).state, "wrap"), // (slice 2: limp, rolling, crawling or rising, no wrap)
      bandages: Creature.mind(kindOf(cb.id)).bandages, // (creatures 5: a kind that takes none never wraps)
    };
  }
  // (deathmatch, slice 2: "add a fighter" asks the server for one, up to
  // MAX_FIGHTERS bodies; "remove extra fighters" takes each off)
  function panelFighters(add) {
    if (!net) return false;
    if (add) return npcs.size + 1 < MAX_FIGHTERS ? net.send("fighter") : (Panel.error(panel, `at most ${MAX_FIGHTERS} fighters`), false);
    for (const id of Array.from(npcs.keys())) if (id !== CLONE && net.send(`fighter-off ${id}`)) dropNpc(id);
    return true;
  }
  const panel = Panel.create((text) => (text === Panel.CLONE_WRAP ? ((cb.wrapAsked = true), true) : text === Panel.ADD_FIGHTER ? panelFighters(true) : text === Panel.DROP_FIGHTERS ? panelFighters(false) : net && net.send(text)));
  Panel.updateBodies(panel, new Map(), Move.DEFAULT_BODY_G);
  panel.onKindle = kindleAid; // (hazards, slice 3: the fire test aid)
  panel.onPour = (kind) => pourAid(kind || 0); // (weather, slice 1: the grid's test aid; slice 7: blood and oil)
  // (weather and light, slice L1) The time of day. (Weather, slice 9: the
  // run's, the server's: the `weather` frame's hour, which the page's
  // follows at LIGHT_EASE hours a second (a bout's hour passes over a few
  // seconds), at once on the first frame and when the test aid sets it.)
  // While the test aid's `run` is on the hour passes at LIGHT_RUN hours a
  // second here, and is sent to the server every LIGHT_SEND_MS.
  const LIGHT_RUN = 0.2, LIGHT_EASE = 0.1, LIGHT_SEND_MS = 2000;
  const lightState = { hour: Sky.DEFAULT_HOUR, target: null, run: false, at: 0, sentAt: -Infinity };
  // (weather, slice 9) the run's weather as the server last said (null:
  // none drawn); the test aid sends `weather draw | free | hour <cm> | set
  // <kind> <pm> <wind>`
  let runWeather = null;
  const hourLine = (h) => `weather hour ${Math.max(0, Math.min(2399, Math.round((((h % 24) + 24) % 24) * 100)))}`;
  panel.onLight = (hour, run) => {
    if (run !== undefined) lightState.run = !!run;
    if (Number.isFinite(hour)) {
      lightState.hour = lightState.target = ((hour % 24) + 24) % 24;
      if (net) net.send(hourLine(lightState.hour));
    }
    if (run === false && net) net.send(hourLine(lightState.hour));
    Panel.setLight(panel, lightState.hour, lightState.run, Sky.phase(lightState.hour));
  };
  window.duelHour = (hour, run) => panel.onLight(hour, run); // (browser checks: the hour set, e.g. the Tower's skyline at night)
  panel.onWeather = (line) => { if (net) net.send(`weather ${line}`); };
  Panel.setLight(panel, lightState.hour, lightState.run, Sky.phase(lightState.hour));
  // (weather and light, slice L3) The air (Air): the fog (weather, slice
  // 5: the grid's, fogFrame), what falls (slices 2 and 3: Air.setFalling)
  // and the fires' smoke, each frame.
  const air = Air.make();
  // (weather, slice 5) the fog's test aid: its density for the grid (a
  // `fog <pm>` line, until slice 9's draw), and whether its banks drift
  // (this page's own)
  panel.onFog = (amount) => {
    const pm = Math.max(0, Math.min(1000, Math.round(Number(amount) * 1000) || 0));
    if (towerFog) { towerFog.base = pm; towerFog.sent = pm; towerFog.at = performance.now(); } // (the tower: a new baseline, still ebbing)
    if (net) net.send(`fog ${pm}`);
  };
  // (the tower, Ed 2026-12-18) the fog ebbing about its baseline
  // (Tower.fogAt): sent as a `fog` line when it has moved a little, at most
  // every few seconds (the pages ease toward it). `duelTowerFog.on = false`
  // holds it.
  const towerFog = TOWER ? { on: true, started: false, base: Tower.FOG.base, seed: Math.random() * 100, t0: performance.now(), sent: -1, at: -Infinity } : null;
  if (towerFog) window.duelTowerFog = towerFog;
  function towerFogFrame(now) {
    if (!towerFog || !towerFog.on || !towerFog.started || !net || now - towerFog.at < 3000) return;
    const pm = Tower.fogAt(lightState.hour, (now - towerFog.t0) / 1000, towerFog.base, towerFog.seed);
    if (Math.abs(pm - towerFog.sent) >= 8 && net.send(`fog ${pm}`)) { towerFog.sent = pm; towerFog.at = now; }
  }
  panel.onFogDrift = (on) => {
    Fog.setDrift(fogState, on);
    try { localStorage.setItem("duel.fogDrift", on ? "1" : "0"); } catch { /* (not kept) */ }
  };
  Panel.setFog(panel, 0, Infinity, fogState.drift);
  // (weather, slice 2) The rain (Rain): its strength is the grid's (the
  // server's `rain` changes: Grid.rainOf), the same on every page; here
  // what the page makes of it each frame: the drawn strength, the wet
  // ground and bodies, the air's falling rain, the sky's cloud, the sound,
  // the drops on the view. The test aid sends `rain <pm>` (until slice 9's
  // draw).
  const rain = Rain.make();
  const rainKnobs = { ...Rain.DEFAULTS };
  const materialPattern = new Map(); // a material's name → its pattern (the place's)
  panel.onRain = (pm) => { if (net) net.send(`rain ${Math.max(0, Math.min(1000, Math.round(pm)))}`); };
  let rainShown = -1, rainAt = 0, rainOpen = 1;
  // (weather, slice 7) the grid's liquid under feet at p, if it is not
  // water: { kind, share } (Grid.waterAt's); how slick it makes the
  // ground: blood (ooze, vomit) wets it, up to liquid.blood_slip_pm of
  // the rain's wettest, by its share (wetFoot); oil holds the feet less
  // still, toward move.OIL_GRIP (slickFoot)
  let bloodSlip = 0.8;
  function liquidFoot(p) {
    const w = grid ? Grid.waterAt(grid, p[0], p[1], p[2]) : null;
    return w && w.kind ? w : null;
  }
  function slickFoot(p) {
    const l = liquidFoot(p);
    return l && l.kind === Grid.OIL ? Math.min(1, l.share * 2) : 0;
  }
  // how wet the ground under feet at p is for their hold (Move.grip's `wet`)
  function wetFoot(p) {
    const l = liquidFoot(p), blood = l && l.kind !== Grid.OIL ? Math.min(1, l.share * 1.5) * bloodSlip : 0;
    return Math.max(blood, rainFoot(p));
  }
  function rainFoot(p) {
    if (!(rain.ground > 0)) return 0;
    const b = Place.current();
    if (!b) return 0;
    const name = Place.footing(b, p, HULL);
    if (!name) return 0;
    let pat = materialPattern.get(name);
    if (pat === undefined) {
      const m = ((b.plan && b.plan.materials) || []).find((x) => x.name === name);
      materialPattern.set(name, (pat = m ? m.pattern : ""));
    }
    return Rain.footing(rain, pat, Rain.open(skyMap, [p[0], p[1] + 0.1, p[2]]));
  }
  function rainFrame(now, eye) {
    const dt = rainAt ? (now - rainAt) / 1000 : 0;
    rainAt = now;
    Rain.frame(rain, grid ? Grid.rainOf(grid) : 0, dt, Fog.damp(fogState, fogKnobs)); // (weather, slice 5: the fog dampens the open ground)
    Air.setFalling(air, "rain", Rain.sigma(rain, rainKnobs));
    if (rain.pm !== rainShown) { rainShown = rain.pm; Panel.setRain(panel, rain.pm); }
    // the bodies soak under the open rain and dry under a roof
    Rain.soak(rain, PLAYER, Rain.open(skyMap, [player.p[0], player.p[1] + 1.8, player.p[2]]), dt, rainKnobs);
    Rain.soak(rain, CLONE, Rain.open(skyMap, [cb.state.pos[0], cb.state.pos[1] + 1.8, cb.state.pos[2]]), dt, rainKnobs);
    // the sound: how open the sky is round the ear (its column and four
    // round it, 2 m out), a roof overhead, puddles at the feet
    let open = 0;
    for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) open += Rain.open(skyMap, [eye[0] + dx, eye[1], eye[2] + dz]) ? 0.2 : 0;
    const top = skyMap ? Sky.topAt(skyMap, eye[0], eye[2]) : -Infinity, roof = top > eye[1] && top < eye[1] + 6 ? 1 : 0;
    const puddle = grid && Grid.waterAt(grid, player.p[0], player.p[1], player.p[2]) ? 1 : 0;
    Sound.setRain(rain.share, open, roof, puddle);
    rainOpen = open; // (the thunder's: dulled under a roof)
    return { share: rain.share, wet: rain.ground, time: now / 1000, open: Rain.open(skyMap, eye) };
  }
  // (weather, slice 3) The snow: its strength and what lies are the
  // grid's (Grid.snowOf, Grid.fallenOf, Grid.snowAt: the server's `snow`
  // changes and its rules, the same on every page); here each frame the
  // drawn strength, the air's falling snow, the lying snow's regions sent
  // to be drawn, the hush. The prints (feet, a body lying, blows) are sent
  // as `snowpress` and `snowdig` lines; the server applies them for every
  // page. The test aid sends `snow <pm>` and `snowfill <mm>`.
  panel.onSnow = (pm) => { if (net) net.send(`snow ${Math.max(0, Math.min(1000, Math.round(pm)))}`); };
  panel.onSnowFill = (mm) => { if (net) net.send(`snowfill ${Math.max(0, Math.min(2000, Math.round(mm)))}`); };
  let snowShown = "", snowAt = 0, snowClear = true;
  // the snow at p (m) (Grid.snowAt), or null; nothing asked while none lies
  const snowy = () => !!grid && (Grid.fallenOf(grid) > 0 || (grid.remote ? grid.snowRead.size > 0 : grid.chunks.size > 0));
  function snowUnder(p) {
    return p && snowy() ? Grid.snowAt(grid, p[0], p[1], p[2], gridKnobs.snow_most) : null;
  }
  function snowFrame(now, eye) {
    const dt = snowAt ? (now - snowAt) / 1000 : 0;
    snowAt = now;
    Snow.frame(snow, grid ? Grid.snowOf(grid) : 0, dt);
    snow.fell = (snow.fell || 0) + Math.min(0.25, dt) * (snow.share || 0); // (fix-ups) seconds of full snowfall, for the snow on things
    Air.setFalling(air, "snow", Snow.sigma(snow, snowKnobs));
    const parts = grid ? Grid.snowParts(grid, eye) : [];
    if (parts.length || snowClear) { Render.setSnow(renderer, parts, snowClear); snowClear = false; }
    const fallen = grid ? Grid.fallenOf(grid) : 0, here = snowUnder(player.p);
    const shown = `${snow.pm} ${Math.round(here ? here.depth * 1000 : 0)}`;
    if (shown !== snowShown) { snowShown = shown; Panel.setSnow(panel, snow.pm, here ? here.depth : 0); }
    let open = 0;
    if (snow.share > 0) for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) open += Rain.open(skyMap, [eye[0] + dx, eye[1], eye[2] + dz]) ? 0.2 : 0;
    Sound.setSnow(snow.share, open, here ? Math.min(1, here.depth / 0.15) : 0);
    if (!grid) return null;
    return { share: snow.share, time: now / 1000, fell: snow.fell, fallen, most: gridKnobs.snow_most, x0: grid.fx0 / 1000, z0: grid.fz0 / 1000 };
  }
  // (weather, slice 6) The cold. The server keeps each body's chill
  // (cold.rs); about twice a second this page says what only it sees of
  // both bodies, by one rule (coldFacts): the hour, how soaked each is
  // (the rain's soak, snow falling on it, wading, loose snow at its legs),
  // the wind at its head after its shelter, the fires' heat at its chest
  // (FireLight's lights; aflame, too much), its effort, a roof over it.
  // Each frame: a fire dries a soaked body (and its cloth steams), breath
  // shows in cold air, a shivering body's breath is heard, its skin goes
  // pale and blue. The test aids send `coldair <dc> | off` and `chill 1
  // <pm>` (the ` menu).
  const COLD_LINE_MS = 500;
  let coldSentAt = -Infinity, coldAt = 0, coldAirShown = "";
  // (rules as data, slice 4) the check mode: `?warmcheck` (or
  // duelWarmCheck(true)) sends the old `warm` line; the server's answers
  // (`warmcheck`: the page's facts and its own) kept for reading, and the
  // page's time spent working out its facts
  const warmCheck = { on: typeof location !== "undefined" && new URLSearchParams(location.search).has("warmcheck"), ms: 0, lines: 0, rows: [], doing: new Map() };
  window.duelWarmCheck = (on) => { if (on !== undefined) warmCheck.on = !!on; return warmCheck; };
  const snowSoak = new Map([[PLAYER, 0], [CLONE, 0]]);
  panel.onColdAir = (c) => { if (net) net.send(c === null ? "coldair off" : `coldair ${Math.max(-600, Math.min(600, Math.round(c * 10)))}`); };
  panel.onChill = (pm) => { if (net) net.send(`chill ${PLAYER} ${Math.max(0, Math.min(1000, Math.round(pm)))}`); };
  // (deathmatch fix-ups: each npc's own place and pose, not the one driven
  // last; and facts only for the bodies this page plays: in the duel every
  // one, in the match its player's, on the bots' host its bots', never the
  // host's ghost)
  const coldPos = (id) => (id === PLAYER ? player.p : npcs.has(id) ? npcs.get(id).state.pos : null);
  const coldDown = (id) => { const pose = id === PLAYER ? playerPose : npcs.has(id) ? npcs.get(id).pose : null; return !!pose && !!(pose.down || pose.dead); };
  const coldPlays = (id) => !DM || (HOST ? npcs.has(id) && !npcs.get(id).puppet : id === PLAYER);
  function coldFacts(id, now) {
    const p = coldPos(id);
    if (!p || !coldPlays(id) || deaths.has(id) || !sets.has(id)) return null;
    const down = coldDown(id), hd = headOf(p, down), chest = [p[0], p[1] + (down ? 0.25 : 1.2), p[2]];
    const under = snowUnder(p);
    const wading = wetAt(p, waterHow[id]).depth || (grid && Grid.waterAt(grid, p[0], p[1], p[2]) ? 0.02 : 0);
    const wet = Cold.wet(Math.max(rain.bodies.get(id) || 0, snowSoak.get(id) || 0), wading, down && under ? Math.max(under.depth, 0.3) : under ? under.loose : 0, 0.4);
    const v = windAt(hd);
    return {
      id, wet, roof: !Rain.open(skyMap, hd), effort: coldState.effort.get(id) || 0,
      wind: v && galeKnobs.speed > 0 ? Math.hypot(v[0], v[2]) / galeKnobs.speed : 0,
      fire: Cold.heat(flameLights, chest, Fire.aflame(fire, id) !== 0),
    };
  }
  function coldFrame(now) {
    const dt = coldAt ? Math.min(0.25, (now - coldAt) / 1000) : 0;
    coldAt = now;
    // (rules as data, slice 4) the server works out each body's facts
    // itself (warmth.rs, by these rules) from where it is: in the duel from
    // the page's `at` lines (slice 2's, `atFrame`: one position line for
    // falls and warmth), in the match from `dm-at`; in check mode
    // (`?warmcheck`) the page still works out and sends its own facts,
    // answered with the server's beside them (`warmcheck`), timed
    if (net && warmCheck.on && now - coldSentAt >= COLD_LINE_MS) {
      const t0 = performance.now();
      const rows = bodyIds().map((id) => coldFacts(id, now)).filter(Boolean);
      const line = Cold.line(lightState.hour, rows);
      warmCheck.ms += performance.now() - t0; warmCheck.lines++;
      if (HOST && warmCheck.lines % 100 === 0) console.log(`warmcheck-cost ${warmCheck.lines} ${warmCheck.ms.toFixed(2)}`);
      if (line && net.send(line)) coldSentAt = now;
    }
    const v = windAt(player.p) || [0, 0, 0];
    for (const id of bodyIds()) {
      const p = coldPos(id);
      if (!p) continue;
      const down = coldDown(id), hd = headOf(p, down), chest = [p[0], p[1] + (down ? 0.25 : 1.1), p[2]];
      // snow falling on it soaks it slowly (under a roof it dries)
      const open = Rain.open(skyMap, hd), ss = snowSoak.get(id) || 0;
      snowSoak.set(id, open && snow.share > 0 ? Math.min(1, ss + (dt * snow.share) / 150) : Math.max(0, ss - dt / 600));
      // a fire dries what is soaked, and wet cloth steams by it
      const h = Cold.heat(flameLights, chest, false), soak = rain.bodies.get(id) || 0;
      if (h > 0.1 && (soak > 0 || ss > 0)) {
        rain.bodies.set(id, Math.max(0, soak - (dt * h) / 90));
        snowSoak.set(id, Math.max(0, (snowSoak.get(id) || 0) - (dt * h) / 90));
        if (!deaths.has(id)) Cold.steam(coldState, chest, Math.max(soak, ss), h, dt);
      }
      if (deaths.has(id) || !sets.has(id)) continue;
      // breath in cold air, at the mouth, out the way it faces
      const bones = id === PLAYER ? playerBones : npcs.get(id).bones, pose = id === PLAYER ? playerPose : npcs.get(id).pose;
      if (bones && head >= 0 && pose && pose.breath && !(id === PLAYER && !Input.over(input) && !input.third)) {
        const yaw = id === PLAYER ? input.yaw : npcs.get(id).state.yaw, f = [-Math.sin(yaw), 0, -Math.cos(yaw)];
        const hb = [bones[16 * head + 12], bones[16 * head + 13], bones[16 * head + 14]];
        Cold.breathe(coldState, id, [hb[0] + f[0] * 0.1, hb[1] + 0.07, hb[2] + f[2] * 0.1], pose.breath.phase, Cold.airOf(coldState, id), f, dt, coldKnobs);
      } else if (bones && head >= 0 && pose && pose.breath) {
        // (first person: the breath shows just ahead of the eye)
        const f = [-Math.sin(input.yaw), 0, -Math.cos(input.yaw)];
        const hb = [bones[16 * head + 12], bones[16 * head + 13], bones[16 * head + 14]];
        Cold.breathe(coldState, id, [hb[0] + f[0] * 0.28, hb[1] + 0.02, hb[2] + f[2] * 0.28], pose.breath.phase, Cold.airOf(coldState, id), f, dt, coldKnobs);
      }
      const st = coldOf(id, now);
      // a shivering breath now and then (the sound pass's shiver voice)
      if (Cold.shiverDue(coldState, id, st, now)) speak(id, { gesture: "shiver", intensity: 0.4 + 0.6 * st.shiver }, now);
      // the skin's cold, in steps: a step reshades the body
      if (Cold.look(st.chill) !== coldShown.get(id)) { const set = sets.get(id); if (set) set.look = true; coldShown.set(id, Cold.look(st.chill)); }
    }
    Cold.puffsFrame(coldState, dt, v);
    const air = Cold.airOf(coldState, PLAYER), shown = `${air === null ? "-" : air.toFixed(1)} ${Math.round(Cold.chill(coldState, PLAYER, now) * 1000)}`;
    if (shown !== coldAirShown) { coldAirShown = shown; Panel.setCold(panel, air, Cold.chill(coldState, PLAYER, now)); }
  }
  // A body lying in the snow prints it with its own shape (fix-ups: not a
  // wide box from its feet to its head, pressed again at every jolt of its
  // fall: that was a tract cleared round a corpse): each limb, the trunk
  // and the head pressed under where it lies, once it has lain still, and
  // again when it is moved on; both bodies, by the same rule.
  const SNOW_HALF = { hips: 0.16, head: 0.1, neck: 0.06, torso: 0.17, "upper-left-arm": 0.06, "upper-right-arm": 0.06, "lower-left-arm": 0.05, "lower-right-arm": 0.05, "left-hand": 0.045, "right-hand": 0.045, "left-fingers": 0.04, "right-fingers": 0.04, "left-leg": 0.08, "right-leg": 0.08, "left-foot": 0.05, "right-foot": 0.05 };
  const SNOW_LYING_OVER = 0.15; // m: a segment this far over the snow's surface (or less) presses it
  function snowBody(id, bones, corpse = false) {
    if (!net || !bones || !rig || head < 0 || !snowy()) return;
    const rec = corpse ? null : mortals.get(id);
    if (!corpse && (!rec || !(rec.pose.down || rec.pose.dead))) return;
    const at = (b) => [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]];
    const segs = [];
    rig.parts.forEach((p, i) => {
      // (each part's parent, from its pivot to this part's: the parent's own length, its width)
      const par = p.parent === null || p.parent === undefined ? null : rig.parts[p.parent];
      if (!par || !SNOW_HALF[par.id] || 16 * i + 16 > bones.length) return;
      segs.push({ a: at(p.parent), b: at(i), hw: SNOW_HALF[par.id] });
    });
    // the head itself: up its own axis from the neck's joint
    const hb = at(head), up = [bones[16 * head + 4], bones[16 * head + 5], bones[16 * head + 6]];
    segs.push({ a: hb, b: [hb[0] + up[0] * 0.22, hb[1] + up[1] * 0.22, hb[2] + up[2] * 0.22], hw: 0.1 });
    // (each foot: its own length forward of the ankle, along its axis)
    for (const f of footBones) if (f >= 0) { const fa = at(f), fw = [-bones[16 * f + 8], -bones[16 * f + 9], -bones[16 * f + 10]]; segs.push({ a: fa, b: [fa[0] + fw[0] * 0.2, fa[1] + fw[1] * 0.2, fa[2] + fw[2] * 0.2], hw: 0.05 }); }
    const low = segs.filter((g) => { const p = [(g.a[0] + g.b[0]) / 2, Math.min(g.a[1], g.b[1]), (g.a[2] + g.b[2]) / 2], u = snowUnder([p[0], p[1] + 0.3, p[2]]); return u && p[1] - g.hw <= u.floor + u.depth + SNOW_LYING_OVER; });
    const lines = Snow.shape(snow, id, low.length ? low : [], hb, performance.now());
    for (const line of lines) net.send(line);
  }
  // A weapon's point or head going through the snow (`tip` now, `prev` a
  // frame before, `dt` s between) knocks it out, thrown the way it goes.
  function snowSweep(id, tip, prev, dt, blunt) {
    if (!net || !tip || !prev || !(dt > 0) || !snowy()) return;
    const at = Grid.snowAt(grid, tip[0], tip[1] + 0.6, tip[2], gridKnobs.snow_most);
    if (!at || tip[1] > at.floor + at.depth) return;
    const v = [(tip[0] - prev[0]) / dt, (tip[1] - prev[1]) / dt, (tip[2] - prev[2]) / dt];
    const line = Snow.blow(snow, id, [tip[0], at.floor, tip[2]], [v[0], v[2]], Math.hypot(v[0], v[1], v[2]), blunt, performance.now());
    if (line) net.send(line);
  }
  // (weather, slice 4) The wind: its strength, bearing and gustiness are
  // the grid's (Grid.windOf: the server's `wind` changes), its gusts worked
  // out from the grid's clock (Grid.timeOf), so both bodies, and every
  // page, feel the same gust at once. Here each frame: the wind felt
  // (Gale.frame), the plumes and flames leaning, the blown bits, the bed,
  // the panel's line. It carries missiles (windAt, Bow.fly), nudges a body
  // in a strong gust (galeNudge, Move's env and Nav's opts), masks what the
  // clone hears (noiseAt). The drifts are the grid's (Grid.driftOf: drawn
  // by the lying snow's lee shares). The test aid sends `gale <pm> <dir>
  // <gust>` (until slice 9's draw).
  panel.onGale = (pm, dir, gust) => {
    if (net) net.send(`gale ${Math.max(0, Math.min(1000, Math.round(pm)))} ${((Math.round(dir) % 360) + 360) % 360} ${Math.max(0, Math.min(1000, Math.round(gust)))}`);
  };
  let galeAt = 0, galeShown = "";
  // the wind at p (m): [x, y, z] m/s, or null in a calm
  const windAt = (p) => (gale.speed > 0 && p ? Gale.at(gale, skyMap, p) : null);
  // the nudge a strong gust gives body `id` with feet at p (none lying down)
  function galeNudge(id, p) {
    if (!(gale.speed > galeKnobs.nudgeAt)) return null;
    const pose = id === PLAYER ? playerPose : cb.pose;
    if (pose && (pose.down || pose.dead)) return null;
    const f = bodyFigures.get(id);
    return Gale.nudge(gale, skyMap, p, (f && Number(f.weight) > 0 ? Number(f.weight) : 76705) / 1000, galeKnobs);
  }
  // a floor material's pattern by its name (the place's), kept
  function patternOf(name) {
    if (!name) return "";
    let pat = materialPattern.get(name);
    if (pat === undefined) {
      const m = ((Place.current() && Place.current().plan && Place.current().plan.materials) || []).find((x) => x.name === name);
      materialPattern.set(name, (pat = m ? m.pattern : ""));
    }
    return pat;
  }
  const blownWays = {
    ground: (x, z, y) => { const b = Place.current(); return b ? Place.groundAt(b, x, z, y) : null; },
    pattern: (x, y, z) => { const b = Place.current(); return b ? patternOf(Place.footing(b, [x, y, z], 0.01)) : ""; },
    snow: (x, y, z) => { const at = snowy() ? Grid.snowAt(grid, x, y + 0.05, z, gridKnobs.snow_most) : null; return at ? at.depth : 0; },
  };
  let blownPlace = null;
  let galeCost = 0; // (ms a frame on the page's thread, eased: for the console)
  window.duelGale = () => ({ gale: { ...gale }, cost: galeCost, flying: blown.flying, moving: blown.moving, drift: grid ? Grid.driftOf(grid) : null }); // (for the console and the browser checks)
  function galeFrame(now, eye) {
    const t0 = performance.now();
    const out = galeFrameOf(now, eye);
    galeCost = galeCost * 0.95 + (performance.now() - t0) * 0.05;
    return out;
  }
  function galeFrameOf(now, eye) {
    const dt = galeAt ? (now - galeAt) / 1000 : 0;
    galeAt = now;
    Gale.frame(gale, grid ? Grid.windOf(grid) : null, grid ? Grid.timeOf(grid, now) : null, dt, galeKnobs);
    Air.setLean(air, Gale.lean(gale));
    const shown = `${gale.pm} ${grid ? Grid.windOf(grid).dir : 0} ${gale.gustPm} ${gale.speed.toFixed(1)}`;
    if (shown !== galeShown) { galeShown = shown; Panel.setGale(panel, gale.pm, grid ? Grid.windOf(grid).dir : 0, gale.gustPm, gale.speed); }
    // the blown bits round the eye (laid again for a new place)
    if (blownPlace !== Place.current()) { blownPlace = Place.current(); blown.placed = false; }
    if (blownPlace && !HEADLESS) Debris.frame(blown, gale, skyMap, eye, dt, now, blownWays); // (perf 1: the page's alone, seen only)
    // the bed: the wind at the ear, walls near upwind (a whistle), a roof
    const kept = Gale.keep(gale, skyMap, eye), open = Rain.open(skyMap, eye) ? 1 : 0.35;
    Sound.setGale((gale.speed * kept) / Math.max(1, galeKnobs.speed), gale.speed > 0 ? Math.min(1, 4 * kept * (1 - kept) + (kept < 0.97 ? 0.25 : 0)) : 0, open, Math.min(1, blown.moving / 40));
    const d = grid ? Grid.driftOf(grid) : { drifted: 0, oct: 0 };
    return { v: gale.v, carried: gale.carried, drift: d.drifted, oct: d.oct };
  }
  // (weather, slice 5) The fog: its density the grid's (Grid.fogOf: the
  // server's `fog` changes), how it lies worked out from the grid's time
  // and wind (Fog.frame: low over the place's low ground, banks drifting
  // with the wind, thinned by a strong one), the same on every page; the
  // air (Air.setFog, Air.setFogShape) is the one measure the view and both
  // bodies' sight read. It dampens the open ground (rainFrame), and its own
  // bed plays (a hush and drips; it masks nothing: the design's guess).
  let fogAt = 0, fogPlace = null, fogShown = "", fogCost = 0;
  window.duelFog = () => ({ fog: { ...fogState }, cost: fogCost, farSeen: Air.farSeen(air, player.p ? [player.p[0], player.p[1] + 1.6, player.p[2]] : [0, 1.6, 0]) }); // (for the console and the browser checks)
  function fogFrame(now, eye) {
    const t0 = performance.now();
    const dt = fogAt ? (now - fogAt) / 1000 : 0;
    fogAt = now;
    towerFogFrame(now);
    if (fogPlace !== Place.current()) { fogPlace = Place.current(); Fog.place(fogState, fogPlace); }
    Fog.frame(fogState, grid ? Grid.fogOf(grid) : 0, grid ? Grid.timeOf(grid, now) : null, grid ? Grid.windOf(grid) : null, dt, fogKnobs, galeKnobs.speed);
    Air.setFog(air, Fog.amount(fogState));
    Air.setFogShape(air, Fog.shape(fogState, fogKnobs), eye);
    const far = fogState.share > 0 ? Air.farSeen(air, eye) : Infinity;
    const shown = `${fogState.pm} ${Number.isFinite(far) ? Math.round(far) : -1} ${fogState.drift}`;
    if (shown !== fogShown && Math.floor(now / 250) !== Math.floor((now - dt * 1000) / 250)) { fogShown = shown; Panel.setFog(panel, fogState.pm / 1000, far, fogState.drift); }
    Sound.setFog(fogState.share * fogState.thin, Rain.open(skyMap, eye) ? 1 : 0.4);
    fogCost = fogCost * 0.95 + (performance.now() - t0) * 0.05;
  }
  function airFrame(eye) {
    return Air.setSmoke(air, fire, Place.current(), flameLights, eye);
  }
  function daylightFrame(now) {
    if (lightState.run && lightState.at) {
      lightState.hour = (lightState.hour + ((lightState.rate || LIGHT_RUN) * Math.min(100, now - lightState.at)) / 1000) % 24; // (the tower: its own, slower day)
      if (Math.floor(now / 250) !== Math.floor(lightState.at / 250)) Panel.setLight(panel, lightState.hour, true, Sky.phase(lightState.hour));
      if (net && now - lightState.sentAt >= LIGHT_SEND_MS && net.send(hourLine(lightState.hour))) lightState.sentAt = now;
    } else if (lightState.target !== null && lightState.at && lightState.hour !== lightState.target) {
      // (weather, slice 9) toward the run's hour
      lightState.hour = RunWeather.toward(lightState.hour, lightState.target, Math.min(100, now - lightState.at) / 1000, LIGHT_EASE);
      if (Math.floor(now / 250) !== Math.floor(lightState.at / 250)) Panel.setLight(panel, lightState.hour, false, Sky.phase(lightState.hour));
    }
    lightState.at = now;
    const sky = Sky.at(lightState.hour, { overcast: Math.max(Rain.overcast(rain), Snow.overcast(snow)), moon: sight.moon_pm }); // (yard light: the moon as bright as the knob) // (weather, slice 2: cloud under the rain; slice 3: and the snow)
    return (lastDaylight = stormFrame(now, sky));
  }
  // (lightning and thunder) Storm: the strikes from the shared clock and
  // the rain's strength, the same on every page; the flash lights the sky,
  // the ambient and the air, and its thunder comes after its distance over
  // sound's speed. No server work.
  let stormAt = null, stormLast = null;
  window.duelStorm = (t) => { stormAt = Number.isFinite(t) ? t : null; return stormLast; }; // (browser checks: hold the storm's clock at t; none: the shared clock)
  function stormFrame(now, sky) {
    const pm = rain.pm;
    if (!(pm >= Storm.MIN_PM)) { stormLast = null; return sky; }
    const t = stormAt ?? (grid ? Grid.timeOf(grid, now) : null) ?? now / 1000;
    const f = Storm.flash(t, pm);
    if (stormLast && !HEADLESS) for (const s of Storm.thunders(stormLast.t, t, pm)) {
      const v = listenerView, dx = Math.cos(s.az), dz = Math.sin(s.az);
      const side = v ? v[0] * dx + v[8] * dz : 0;
      Sound.thunder(s.dist, Math.max(-1, Math.min(1, side)) * 0.7, rainOpen);
    }
    stormLast = { t, glow: f.glow, bolt: f.bolt };
    return Storm.light(sky, f);
  }
  // (weather and light, slice L4) Darkness and sight: the one measure
  // (Sight.seen) of how much of a thing at `p` body `viewer`'s eye at `eye`
  // gets: the light on it (the sun or the moon, 0 in its shadow; the sky's
  // ambient, less under a roof; the flames near it), the air between
  // (Air.through), its own eyes (Sight.clearOf), and its own light dazzling
  // it (a lit torch in a hand, or aflame). The player's sight of the clone
  // (playerSight) and the clone's of the player (Senses' `look`) alike.
  let lastDaylight = null;
  const KEY_LIT_MS = 150; // ms a body's "in the sun's (or the moon's) shadow" is kept before it is cast again
  const keyLitAt = new Map(); // a key ("x,z" to 0.25 m, the hour to 0.1) → { lit, t }
  function keyLit(p, now) {
    const light = lastDaylight;
    if (!light || !(light.color[0] + light.color[1] + light.color[2] > 0)) return 1;
    const k = `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)},${Math.round(p[2] * 4)},${Math.round(light.hour * 10)}`;
    const kept = keyLitAt.get(k);
    if (kept && now - kept.t < KEY_LIT_MS) return kept.lit;
    if (keyLitAt.size > 64) keyLitAt.clear();
    const lit = Place.ray(Place.current(), p, light.key, 40) ? 0 : 1;
    keyLitAt.set(k, { lit, t: now });
    return lit;
  }
  function carriesLight(id) {
    if (Fire.aflame(fire, id)) return true;
    if (!holds) return false;
    for (const h of [0, 1]) { const e = holds.get(`${id}:${h}`); if (e && e.item !== undefined && Fire.itemLit(fire, e.item)) return true; }
    return false;
  }
  function seenShare(viewer, eye, p, eyes, now) {
    const roofed = skyMap && Sky.topAt(skyMap, p[0], p[2]) > p[1] + 0.3 ? 1 : 0;
    const light = Sight.lightOn(lastDaylight, flameLights, p, keyLit(p, now), roofed, sight);
    return Sight.seen({ clear: Sight.clearOf(eyes), through: Air.through(air, eye, p), light, d: Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]), dazzled: carriesLight(viewer), full: Sight.adapted(lastDaylight) }, sight);
  }
  // (weather, slice 8) What the clone reads of the weather (WeatherMind):
  // only what a player could see or feel. The footing at p ({ drag, depth,
  // grip, fire, name }: Snow.underFoot's drag, standing water or liquid,
  // the hold its feet get there by Move.grip as Nav.stepBody's, burning
  // oil there); what its way weighs on it (cloneFooting: a 0.5 m cell
  // worked out at most FOOT_PER_FRAME new a frame and kept FOOT_KEEP_MS,
  // only within FOOT_NEAR of it); the wind at its head when it leads its
  // throws for it (cloneGale: the debris and streaks show the wind to a
  // player); the player's prints in the snow and blood (addSign: where
  // each fell) and those the clone sees now (cloneSigns: still there, in
  // its field (all round while it searches, having lost you), within clone.sign_mm, lit at least clone.sign_seen_pm by
  // the one sight measure, the newest few); its weather temper.
  const FOOT_KEEP_MS = 3000, FOOT_PER_FRAME = 300, FOOT_NEAR = 14, FOOT_MOST = 20000;
  const footCache = new Map();
  let footNew = 0;
  function footingAt(p) {
    const b = Place.current();
    const sn = snowUnder([p[0], p[1] + 0.1, p[2]]), u = Snow.underFoot(sn, snowKnobs);
    const w = grid ? Grid.waterAt(grid, p[0], p[1] + 0.1, p[2]) : null, depth = w ? Math.max(0, w.top - w.floor) : 0;
    const name = b ? Place.footing(b, p, HULL) : null, wet = wetFoot(p), slick = slickFoot(p);
    const grip = Move.grip(name, wet, u.packed, slick);
    let fire = false;
    if (grid) for (const f of Grid.flamesOf(grid)) if (p[0] >= f[0] / 1000 - 0.2 && p[0] <= f[3] / 1000 + 0.2 && p[2] >= f[2] / 1000 - 0.2 && p[2] <= f[5] / 1000 + 0.2) { fire = true; break; }
    const blood = w && w.kind && w.kind !== Grid.OIL && w.share > 0.3;
    const what = name === "ice" ? "ice" : slick > 0.2 ? "oil" : u.packed > 0.3 ? "packed snow" : blood ? "blood" : wet > 0.3 ? "wet ground" : null;
    return { drag: u.drag, depth, grip, fire, name: what };
  }
  function cloneFooting(k) {
    if (!k.on || !(k.foot > 0) || !grid) return null;
    const me = cb.state.pos;
    return (x, y, z) => {
      if (Math.abs(x - me[0]) > FOOT_NEAR || Math.abs(z - me[2]) > FOOT_NEAR) return 0;
      const key = `${Math.round(x * 2)},${Math.round(z * 2)},${Math.round(y * 4)}`, c = footCache.get(key), t = performance.now();
      if (c && t - c.at < FOOT_KEEP_MS) return c.v;
      if (footNew >= FOOT_PER_FRAME) return c ? c.v : 0;
      footNew++;
      const v = WeatherMind.cost(footingAt([x, y, z]), k);
      if (footCache.size > FOOT_MOST) footCache.clear();
      footCache.set(key, { v, at: t });
      return v;
    };
  }
  function cloneGale() {
    if (!WeatherMind.knobs(tuningValues).windLead || !cb.state.pos) return null;
    return windAt([cb.state.pos[0], cb.state.pos[1] + 1.5, cb.state.pos[2]]);
  }
  const SIGN_MOST = 400, SIGN_LOOK = 8, SIGN_MS = 250, SIGN_COVER = 0.03, BLOOD_SIGN_MS = 300000;
  const signs = [];
  let signsSeen = [], signsAt = -Infinity;
  function addSign(p, kind) {
    if (!p) return;
    signs.push({ pos: [p[0], p[1], p[2]], t: performance.now(), kind });
    if (signs.length > SIGN_MOST) signs.splice(0, signs.length - SIGN_MOST);
  }
  function cloneSigns(now, k, eyes, eye) {
    if (now - signsAt < SIGN_MS) return signsSeen;
    // (having lost you it looks all about it, as it searches; else only in its field)
    const searching = !!cb.senses.belief && cb.senses.belief.kind === "lost" && (eyes.left < Senses.SEES || eyes.right < Senses.SEES);
    signsAt = now;
    signsSeen = [];
    const me = cb.state.pos, fl = Senses.field(eyes, null);
    let looked = 0;
    for (let i = signs.length - 1; i >= 0 && looked < SIGN_LOOK; i--) {
      const sg = signs[i];
      if (Math.hypot(sg.pos[0] - me[0], sg.pos[2] - me[2]) > k.signM) continue;
      if (sg.kind === "snow") {
        const at = snowUnder([sg.pos[0], sg.pos[1] + 0.3, sg.pos[2]]);
        if (!at || !(at.packed > 0) || at.loose > SIGN_COVER) continue; // (gone, or snowed over)
      } else if (now - sg.t > BLOOD_SIGN_MS * (rain.share > 0.3 ? 0.3 : 1)) continue; // (dried dark, or washed)
      const bb = Senses.bearing({ pos: me, yaw: cb.state.yaw }, sg.pos);
      if (!searching && !(bb >= 0 ? fl.left > 0 && bb <= fl.left : fl.right > 0 && -bb <= fl.right)) continue;
      looked++;
      if (seenShare(cb.id, eye, [sg.pos[0], sg.pos[1] + 0.03, sg.pos[2]], eyes, now) >= k.signSeen) signsSeen.push(sg);
    }
    signsSeen.reverse();
    return signsSeen;
  }
  function cloneWeather(view, eyes, eye, k, now) {
    const me = cb.state.pos, b = Place.current();
    const here = footingAt(me);
    const you = view && view.other ? view.other.pos : null;
    const hd = (n) => holds && holds.get(`${cb.id}:${n}`);
    const th = [0, 1].map((n) => hd(n)).findIndex((e) => e && e.weapon === "torch");
    const torch = th >= 0 ? { hand: th, lit: Fire.itemLit(fire, hd(th).item) } : null;
    const free = [0, 1].find((n) => !hd(n));
    const at = new Map(Rack.places().map((p) => [p.place, p.pos]));
    const torches = holds ? Rack.shown(rack, holds).filter((x) => Rack.isFire(x.place) && x.weapon === "torch" && rack.get(x.place)).map((x) => ({ place: x.place, item: rack.get(x.place).item, pos: at.get(x.place) })).filter((x) => x.pos) : [];
    return {
      grip: here.grip, footName: here.name,
      air: you ? Air.through(air, eye, [you[0], you[1] + 1.2, you[2]]) : 1,
      lit: carriesLight(cb.id), shiver: coldOf(cb.id, now).shiver,
      fires: flameLights.filter((l) => l.kind === "block" || l.kind === "lamp"),
      fireNear: !!b && Fire.near(fire, b, [me[0], me[1] + 1.2, me[2]], fireKnobs.reach) !== null,
      signs: cloneSigns(now, k, eyes, eye),
      night: Sight.adapted(lastDaylight) >= Sight.LIGHT_FULL * 0.7,
      torch, freeHand: free === undefined ? null : free, torches, takeReach: Rack.REACH - 0.2,
      hurt: Feet.hurt((view && view.self && view.self.body) || cloneBody()).hurt,
      fog: grid ? Grid.fogOf(grid) / 1000 : 0, snow: snow.share,
    };
  }
  // its boldness with the weather's (WeatherMind.temper): fog or a
  // blizzard by its kind, its shiver
  function weatherTemper(base, now) {
    const k = WeatherMind.knobs(tuningValues);
    if (!k.on) return base;
    const kind = speakerOfBody(CLONE).creature;
    return Math.min(1, Math.max(0, base + WeatherMind.temper(kind, { fog: grid ? Grid.fogOf(grid) / 1000 : 0, snow: snow.share }, coldOf(CLONE, now).shiver, k)));
  }
  let panelOpen = false;

  // (this page's own arena, Room.id; reaching sessionStorage itself may
  // throw where storage is blocked, so it is reached inside Room.id's
  // try. When the server has no arena free, a plain notice over the page
  // until a later connection gets one.)
  const tabStorage = { getItem: (k) => window.sessionStorage.getItem(k), setItem: (k, v) => window.sessionStorage.setItem(k, v) };
  const arenaId = Room.id(tabStorage, (n) => crypto.getRandomValues(new Uint8Array(n)));
  let fullNote = null;
  function showFull(text) {
    if (!fullNote) {
      fullNote = document.createElement("div");
      fullNote.style.cssText = "position:fixed;left:0;right:0;top:40%;text-align:center;color:#eee;font:16px sans-serif;pointer-events:none";
      document.body.appendChild(fullNote);
    }
    fullNote.textContent = text;
  }
  // (the arena, slice 1) the place the page plays in: the server's plan
  // (`place` frame), built here as the server built it; until it comes,
  // the old room. A new place is drawn (in chunks, once) and the player
  // put at its start.
  let placeBuilt = null;
  // (2026-12-18: every mode flashed the old room, a bare square box, for
  // a second or two before its own map) Until the server's place comes the
  // page draws over the world a plain cover saying it is loading, so the
  // first place seen is the mode's own. Taken away once the place is built
  // and drawn (the `place` frame's).
  let placeCover = null;
  if (!HEADLESS && typeof document !== "undefined") {
    placeCover = document.createElement("div");
    placeCover.style.cssText = "position:fixed;inset:0;z-index:24;background:#14161b;color:#ccc;font:16px Georgia,serif;display:flex;align-items:center;justify-content:center;pointer-events:none";
    placeCover.textContent = "Loading the place\u2026";
    document.body.appendChild(placeCover);
  }
  // (weather and light, slice L1) the place's sky map (Sky.map): the
  // ambient's darker corners, under roofs and between walls
  let skyMap = null;
  // (far chunks drawn simply) a place over LOD_FIELD m across (the Tower)
  // is cut into LOD_CUBE mm cubes, the far ones drawn as Lod.coarse's
  // cells; the blocks by cube (Lod.index) found again once blocks change
  const LOD_FIELD = 256, LOD_CUBE = 64000;
  let lodIndex = null;
  function lodOf(b) {
    const f = b.field;
    if (!window.Lod || Math.max(f[3] - f[0], f[5] - f[2]) <= LOD_FIELD || new URLSearchParams(location.search).get("lod") === "0") return null; // (`&lod=0`: all drawn whole, to compare)
    lodIndex = null;
    return { size: LOD_CUBE, groundCount: b.groundCount, coarse: (box, ground, cell) => Lod.coarse(b, box, ground, cell, lodIndex || (lodIndex = Lod.index(b, LOD_CUBE)), LOD_CUBE) };
  }
  window.duelLod = (budget) => { const L = renderer && renderer.arena && renderer.arena.lod; if (L && budget !== undefined) L.budget = budget; return L ? { drawn: Math.round(L.drawn || 0), waiting: L.queue.size, cubes: renderer.arena.chunks.length, made: renderer.arena.chunks.reduce((n, c) => n + (c.lods ? c.lods.filter(Boolean).length : 0), 0) } : null; }; // (far chunks: for the console and the browser checks)
  // (load in the background: `meshes`, the chunks drawn so far; the rest
  // come from the place's worker, placeLoadFrame)
  function usePlace(b, meshes = Place.mesh(b)) {
    Place.use(b);
    Render.setPlace(renderer, meshes, b.plan.materials, b.field, b.plan.wear && { ...b.plan.wear, groundCount: b.groundCount }, lodOf(b));
    skyMap = Sky.map(b);
    Render.setSkyMap(renderer, skyMap);
    placeBuilt = b;
  }
  usePlace(Place.flat());
  // (the arena, slices 4-5: weapons meet matter, pieces fall) The server's
  // place (the `place` frame's), whose blocks are numbered as the server's:
  // a meeting with one of them names it (`stone`, `meets`), and the
  // server's changes to it come in the `blocks` frame (placeChanged). The
  // old room before the frame names none.
  let serverPlace = null;
  // (`blocks~`) what the server has said of each changed block, and the
  // blocks this page took out at once before it heard (a burst's bowl, a
  // beam's cut): the next `blocks~` puts any of those it does not name
  // back as the server holds them, as a whole `blocks` frame used to.
  let serverBlocks = new Map();
  const guessedBlocks = new Set();
  const onServerPlace = () => !!serverPlace && Place.current() === serverPlace;
  // Weapon damage, slice 5: a weapon met block `block` at world point
  // `at` moving along `n` (into it): the face it met is scuffed there.
  function scuffAt(block, at, n) {
    if (!Number.isInteger(block) || block < 0 || !at || !n) return;
    const k = [0, 1, 2].reduce((a, i) => (Math.abs(n[i]) > Math.abs(n[a]) ? i : a), 0);
    Paint.scuff(paint, block, k * 2 + (n[k] < 0 ? 0 : 1), at);
  }
  // (fix 8, 2026-12-09) A swing's blow on the place marked where it met
  // (`at`, on the surface; `n` into it): an edge's scratch along the
  // blade's line on the face (`axis`: from the end that met along the
  // blade), a blunt head's dent (a round patch,
  // deeper at its middle), a glance's scrape along its travel (`v`); as
  // long (or as wide) as it came in fast (`speed`, m/s into the surface,
  // × `wall.mark_mm` a m/s). Each mark is a scuff (scuffAt) on whatever
  // block's face lies there: drawn on this page, as the drag's are.
  function blowMarks(at, n, axis, v, speed, blunt, glance) {
    if (!at || !n || !(speed > 0)) return;
    const per = (Number.isFinite(tuningValues["wall.mark_mm"]) ? tuningValues["wall.mark_mm"] : 25) / 1000;
    const flat = (d) => {
      const k = d[0] * n[0] + d[1] * n[1] + d[2] * n[2], u = [0, 1, 2].map((i) => d[i] - n[i] * k), l = Math.hypot(u[0], u[1], u[2]);
      return l > 1e-6 ? u.map((x) => x / l) : null;
    };
    const place = Place.current(), cell = 0.02;
    const mark = (p, times) => {
      const o = Place.outPoint(place, [p[0] + n[0] * 0.005, p[1] + n[1] * 0.005, p[2] + n[2] * 0.005]);
      if (!(o.depth > 0) || !Number.isInteger(o.block) || o.block < 0 || o.normal[0] * n[0] + o.normal[1] * n[1] + o.normal[2] * n[2] < 0.9) return;
      for (let i = 0; i < times; i++) scuffAt(o.block, p, n);
    };
    const len = Math.min(0.4, per * speed);
    if (blunt && !glance) {
      // a dent: a round patch `len` / 2 across, its middle struck hardest
      const u = flat(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]), w = u && [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      if (!u) return mark(at, 3);
      const r = Math.max(cell, len / 4);
      for (let a = -r; a <= r + 1e-9; a += cell) for (let b = -r; b <= r + 1e-9; b += cell) {
        const d = Math.hypot(a, b);
        if (d <= r) mark([0, 1, 2].map((k) => at[k] + u[k] * a + w[k] * b), d < r * 0.5 ? 3 : d < r * 0.8 ? 2 : 1);
      }
      return;
    }
    // a scratch (an edge or a point) or a scrape (a glance): a line from
    // where it met, along the blade or its travel
    const along = flat(glance ? v : axis) || flat(v);
    if (!along) return mark(at, 2);
    // (half a cell a step: a slanted line has no gaps)
    const steps = Math.max(1, Math.round(Math.max(cell, len) / (cell / 2)));
    for (let i = 0; i < steps; i++) mark([0, 1, 2].map((k) => at[k] + along[k] * (cell / 2) * i), i < steps / 3 ? 3 : 2);
  }
  const blockNamed = (block) => (onServerPlace() && Number.isInteger(block) && block >= 0 ? block : null);
  // the met block's material's row (Place.matterOf; none in the old room)
  const matterAt = (block) => (Number.isInteger(block) && block >= 0 ? Place.matterOf(Place.current(), block) : null);
  // The pieces falling now, each { key, ids (a Set of blocks), from (m:
  // how far it falls), t0 (ms), mesh, lift (m) }: drawn by Render.setFalling
  // until they land; their blocks already lie where they will (Move, Nav
  // and the weapons meet them there).
  let fallingPieces = [], fallCount = 0;
  // The server's changes `list` ([block, level, drop mm], all of them)
  // made to the place: only the chunks they touch drawn again
  // (Place.redraw), the clone's map told (Nav.touch), a weapon lodged in a
  // block now gone let go, and what fell (a drop grown: one piece for each
  // drop, as the server lets a piece fall whole) drawn falling when
  // `animate` (fallingFrame), else lying at once.
  function placeChanged(list, now, animate, partial = false) {
    const b = serverPlace;
    if (!b || Place.current() !== b) return;
    const changes = Place.apply(b, list || [], partial);
    if (!changes.length) return;
    Paint.placeChanged(paint, changes); // (bodies, slice 3: a block gone takes its paint)
    if (animate) {
      try { breaksHeard(changes); } catch { /* (the sound pass, slice 5: heard; never stops the game) */ }
      const byDrop = new Map();
      for (const c of changes) {
        if (!(c.drop > c.was.drop) || c.level >= Place.GONE) continue;
        if (c.id < b.groundCount || (b.orig || b.blocks)[7 * c.id + 1] <= 0) continue; // (the ground sunk by a burst: it does not fall)
        const d = c.drop - c.was.drop;
        if (!byDrop.has(d)) byDrop.set(d, new Set());
        byDrop.get(d).add(c.id);
      }
      for (const [d, ids] of byDrop) {
        const mesh = Place.mesh(b, { only: ids })[0] || null;
        fallingPieces.push({ key: `fall${fallCount++}`, ids, from: d / 1000, t0: now, mesh, lift: d / 1000 });
      }
    }
    const { keys, box, boxes } = Place.redraw(b, changes);
    if (grid) Grid.placeChanged(grid); // (weather, slice 1: the grid's floors again)
    for (const k of mechChanged(changes) || []) keys.add(k); // (hazards, slice 4)
    drawPlaceChunks(keys);
    let skyChanged = false;
    for (const bx of skyMap ? boxes : []) skyChanged = Sky.touch(skyMap, b, bx) || skyChanged;
    if (skyChanged) Render.setSkyMap(renderer, skyMap); // (L1: a roof broken lets the sky in)
    for (const bx of nav ? boxes : []) Nav.touch(nav, bx[0] - 0.5, bx[1] - 0.5, bx[2] + 0.5, bx[3] + 0.5);
    // (a weapon lodged in a block now gone is free: its swing runs on)
    for (const [id, st] of stuckBy) {
      if (!Number.isInteger(st.block) || st.block < 0 || b.level[st.block] < Place.GONE) continue;
      if (st.swing && st.swing.pause) st.swing.pause.until = now;
      stuckBy.delete(id);
    }
  }
  // Load in the background (2026-12-18). A new place (the `place` frame)
  // is built here a slice at a time, PLACE_SLICE_MS a frame (Place.later),
  // while the place's worker (/place-worker.js) builds it too and draws its
  // chunks, nearest the player first; they are put on the GPU a few at a
  // frame (PLACE_UPLOAD_FACES) as they come. Until it is built the page
  // stays in the place it had (the `blocks` frames kept for it); then it
  // is used with the chunks come so far, the rest following. A chunk drawn
  // here meanwhile (a change: drawPlaceChunks) is not replaced by the
  // worker's. Where no worker can be made, or it fails, or headless, the
  // place is drawn here at once, as before.
  // (`placeLoad`: { id, msg, task, b (once built), changes (the `blocks`
  // frames come while building), came (the worker's chunks not yet uploaded),
  // local (keys drawn here), done (the worker has sent all), t0 })
  const PLACE_SLICE_MS = 8, PLACE_UPLOAD_FACES = 60000;
  let placeLoad = null, placeWorker = null, placeJobs = 0;
  const placeWorkerUrl = () => gridWorkerUrl().replace("/grid-worker.js", "/place-worker.js");
  function placeWorkerOf() {
    if (placeWorker !== null) return placeWorker || null;
    placeWorker = false;
    if (HEADLESS || typeof Worker !== "function") return null;
    try { placeWorker = new Worker(placeWorkerUrl()); } catch { placeWorker = false; return null; }
    placeWorker.onmessage = (e) => placeWorkerSaid(e.data);
    placeWorker.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      console.warn("place worker failed: drawn here");
      placeWorker.terminate();
      placeWorker = false;
      if (placeLoad) placeWorkerSaid({ t: "error", id: placeLoad.id, message: "the worker failed" });
    };
    return placeWorker;
  }
  function loadPlace(msg) {
    // (the same place still being built: its changes the newer)
    if (placeLoad && !placeLoad.b && placeLoad.msg.digest === msg.digest && placeLoad.msg.blocks === msg.blocks) { placeLoad.msg = msg; placeLoad.changes = []; return; }
    if (placeLoad && placeWorker) placeWorker.postMessage({ t: "stop", id: placeLoad.id });
    const w = placeWorkerOf();
    if (!w) {
      // (no worker: built and drawn here at once, as before)
      placeLoad = null;
      let b;
      try { b = Place.build(Place.parse(msg.plan)); } catch (e) { console.error("place: the plan does not build", e); if (placeCover) placeCover.textContent = "The place did not load (see the console)"; return; }
      takePlace(msg, b, Place.mesh(b), []);
      return;
    }
    placeLoad = { id: ++placeJobs, msg, task: Place.later(msg.plan), b: null, changes: [], came: [], local: new Set(), done: false, t0: performance.now() };
    w.postMessage({ t: "build", id: placeLoad.id, text: msg.plan, focus: DM && DM.pos ? [DM.pos[0], DM.pos[2]] : null });
  }
  // the built place `b` used: the server's, drawn with `meshes` (the rest
  // to come), the fight's changes made so (`msg`'s, then `later`'s)
  function takePlace(msg, b, meshes, later) {
    if (b.count !== msg.blocks || b.digest !== msg.digest) console.error(`place: built ${b.count} blocks (digest ${b.digest}), the server ${msg.blocks} (${msg.digest})`);
    serverPlace = b;
    usePlace(b, meshes);
    // (the tower greybox, Ed 2026-12-18: it opens mid-morning in his thick
    // fog, ebbing: towerFog; and the hours run, a day in Tower.FOG.dayMin
    // minutes; the ` menu's weather and hour still change it)
    if (TOWER && net && !towerFog.started) {
      const F = Tower.FOG;
      towerFog.started = true;
      net.send(`weather set 3 ${towerFog.base} ${F.wind}`);
      net.send(`gale ${F.wind} ${F.toward} ${F.gust}`);
      const opens = ASKED_HOUR ?? F.opens; // (back from the Shooting Gallery: its hour)
      lightState.hour = lightState.target = opens; net.send(hourLine(opens));
      lightState.rate = 24 / (F.dayMin * 60); lightState.run = true;
      towerFog.sent = towerFog.base; towerFog.at = performance.now();
      Panel.setLight(panel, lightState.hour, true, Sky.phase(lightState.hour));
    }
    // (the Shooting Gallery) in from the town: the town's hour, running at its pace
    if (FROM_TOWN && net && !gallery.clock) {
      gallery.clock = true;
      lightState.hour = lightState.target = ASKED_HOUR ?? 22; net.send(hourLine(lightState.hour));
      lightState.rate = 24 / (Tower.FOG.dayMin * 60); lightState.run = true;
      Panel.setLight(panel, lightState.hour, true, Sky.phase(lightState.hour));
    }
    placeChanged(msg.changes, performance.now(), false);
    for (const m of later) blocksFrame(m, false);
    toStart();
    if (placeCover) { placeCover.remove(); placeCover = null; }
  }
  function placeWorkerSaid(m) {
    const L = placeLoad;
    if (!L || m.id !== L.id) return;
    if (m.t === "chunks") { for (const c of m.chunks) L.came.push(c); return; }
    if (m.t === "done") { L.done = true; L.workerMs = m.ms; return; }
    if (m.t === "error") {
      // (drawn here instead: at once once built)
      console.warn("place worker:", m.message);
      L.failed = true;
      if (L.b) { L.came = []; L.done = true; Render.setPlace(renderer, Place.mesh(L.b), L.b.plan.materials, L.b.field, L.b.plan.wear && { ...L.b.plan.wear, groundCount: L.b.groundCount }, lodOf(L.b)); }
    }
  }
  // a frame of the load: the place built on a slice, then the chunks
  // come uploaded, a few at a time
  function placeLoadFrame() {
    const L = placeLoad;
    if (!L) return;
    if (!L.b) {
      if (!L.task.step(PLACE_SLICE_MS)) return;
      if (L.task.error) { console.error("place: the plan does not build", L.task.error); if (placeCover) placeCover.textContent = "The place did not load (see the console)"; placeLoad = null; if (placeWorker) placeWorker.postMessage({ t: "stop", id: L.id }); return; }
      L.b = L.task.value;
      L.builtMs = performance.now() - L.t0;
      const failed = L.failed, take = failed ? Place.mesh(L.b) : L.came.splice(0, L.came.length);
      if (failed) L.done = true;
      takePlace(L.msg, L.b, take, L.changes);
      L.changes = [];
      if (placeWorker && !L.done) placeWorker.postMessage({ t: "focus", id: L.id, at: [player.p[0], player.p[2]] });
      return;
    }
    if (L.came.length) {
      const up = [];
      let faces = 0;
      while (L.came.length && (faces < PLACE_UPLOAD_FACES || !up.length)) {
        const c = L.came.shift();
        if (L.local.has(c.key)) continue;
        up.push(c);
        faces += c.faces;
      }
      Render.addChunks(renderer, up);
    }
    if (L.done && !L.came.length) {
      console.log(`place: ${L.b.count} blocks built in ${Math.round(L.task.ms)} ms of frames (${Math.round(L.builtMs)} ms), all drawn ${Math.round(performance.now() - L.t0)} ms after it came`);
      placeLoad = null;
    }
  }
  // The place's chunks `keys` built again (a piece still falling is drawn
  // by itself), and the falling pieces handed to the renderer.
  function drawPlaceChunks(keys) {
    if (placeLoad && placeLoad.b && keys) for (const k of keys) placeLoad.local.add(k); // (load in the background: the worker's not put over it)
    const skip = new Set();
    for (const f of fallingPieces) for (const id of f.ids) skip.add(id);
    if (keys && keys.size) { lodIndex = null; Render.updateChunks(renderer, Place.mesh(serverPlace, { keys, skip })); }
    Render.setFalling(renderer, fallingPieces.map((f) => ({ key: f.key, mesh: f.mesh, lift: f.lift })));
    for (const f of fallingPieces) f.mesh = null; // (uploaded once)
  }
  // Each falling piece a frame on, at Move's gravity (so a body on it falls
  // with it); landed, it is drawn in its chunks, and a body under it is
  // struck (`crush`, Matter on the server) and set on it.
  function fallingFrame(now) {
    if (!fallingPieces.length || !serverPlace) return;
    const g = Move.C.sv_gravity, landed = [];
    for (const f of fallingPieces) {
      const t = Math.max(0, now - f.t0) / 1000;
      f.lift = Math.max(0, f.from - 0.5 * g * t * t);
      if (f.lift <= 0) landed.push(f);
    }
    if (!landed.length) { Render.setFalling(renderer, fallingPieces.map((f) => ({ key: f.key, lift: f.lift }))); return; }
    fallingPieces = fallingPieces.filter((f) => f.lift > 0);
    const keys = new Set();
    for (const f of landed) {
      for (const id of f.ids) keys.add(Place.chunkKey(serverPlace, id));
      pieceLands(f);
      try { rubbleHeard(f); } catch { /* (the sound pass, slice 5: heard; never stops the game) */ }
    }
    drawPlaceChunks(keys);
  }
  // Piece `f` lands: each body under it (its hull under one of its blocks,
  // in the block where it now lies) is struck by it, a `crush` line with
  // its pose, and stood on it.
  function pieceLands(f) {
    const b = serverPlace, B = b.blocks;
    for (const [id, p, poseOf] of [
      [PLAYER, player.p, () => Clone.target(playerPose, playerAngles, playerRoot, PLAYER).pose],
      ...Array.from(npcs.values(), (n) => [n.id, n.state.pos, () => Clone.target(n.state, n.angles, n.root, n.id).pose]),
    ]) {
      if (!sets.has(id) || !p) continue;
      let hit = -1, top = -Infinity;
      for (const k of f.ids) {
        const o = 7 * k, x0 = B[o] / 1000, y0 = B[o + 1] / 1000, z0 = B[o + 2] / 1000, x1 = B[o + 3] / 1000, y1 = B[o + 4] / 1000, z1 = B[o + 5] / 1000;
        if (!(x0 < p[0] + HULL && x1 > p[0] - HULL && z0 < p[2] + HULL && z1 > p[2] - HULL)) continue;
        // (under it: its feet below the block's top where it now lies, its
        // head above its bottom; a body riding it down is on its top)
        if (p[1] < y1 - 0.05 && p[1] + Move.C.HEIGHT > y0) { if (hit < 0) hit = k; top = Math.max(top, y1); }
      }
      if (hit < 0) continue;
      // (the sound pass, slice 4) a body crushed under it
      noiseAt("crush", [p[0], p[1] + 0.5, p[2]], undefined, 0, 1, { blocks: f.ids.size, drop: f.from, material: matterSound(hit, "floor"), creature: speakerOfBody(id).creature });
      const pose = rig ? poseOf() : null;
      if (net && pose) {
        try { net.send(["crush", id, hit, ...Cut.poseWords({ ...pose, pos: p.slice() })].join(" ")); } catch (e) { console.warn("crush:", e.message); }
      }
      // (it lies where the body stood: the body on it)
      if (top > p[1] && Place.hits(b, p, Move.C.HEIGHT, HULL)) p[1] = top;
    }
  }
  // (a testing aid, read only: where the two bodies are, for a browser
  // driven by a script)
  window.duelProbe = () => ({ player: player.p.slice(), ground: player.ground, yaw: input.yaw, pitch: input.pitch, aim: rangedAim, aimUp, hitAt: hitTickAt, clone: cb.state.pos.slice(), place: Place.current().plan.version, locked: fp.locked, swing: !!fp.swing, body: PLAYER, other: fp.other });
  function toStart() {
    const s = startOf();
    Object.assign(player, Move.make(s.pos));
    input.yaw = s.yaw;
    input.pitch = 0;
    playerPose.yaw = s.yaw;
    Motion.settle(playerPose, 0);
  }
  // (deathmatch, slice 2) An extra fighter's record made (its `fighter`
  // line, or its snapshot on a connect), placed at `stance` (Net's, or
  // null: where the server's `stance` frame puts it), with the per-body
  // rows every fighter has here; or the clone's, which is always there.
  function addNpc(id, stance) {
    if (npcs.has(id)) return npcs.get(id);
    if (!(id > CLONE && id <= MAX_FIGHTERS) || id === PLAYER) return null;
    const n = makeNpc(id);
    // (deathmatch, slice 3) another page's body: a puppet, drawn from the
    // poses the server sends (puppetSet), never thought for
    if (DM) { n.puppet = !(HOST && dmBots.has(id)); n.track = Dm.track(); n.name = dmNames.get(id) || null; } // (slice 4: the host's bots are driven)
    if (rig) n.angles = Rig.zero(rig);
    n.state.body = id; // (its `stance` lines name it: Clone.line)
    npcs.set(id, n);
    mortals.set(id, n.rec);
    downs.set(id, Down.create());
    waterHow[id] = { floats: true, head: 1.62 };
    lungsOf.set(id, 1000);
    paleShown.set(id, 0);
    coldShown.set(id, 0);
    bandsShown.set(id, "[]");
    bowShows.set(id, Bow.showNew());
    gunShows.set(id, { w: 0, t: 0 });
    lastHeld.set(id, { left: null, right: null });
    snowSoak.set(id, 0);
    // (slice 4: a bot of the host's, made before its body came here)
    const due = botsDue.get(id);
    if (due) { botsDue.delete(id); stance = { pos: due.pos.map((v) => v * 1000), yaw: due.yaw * 1000, pitch: 0, roll: 0, posture: Clone.STANDING }; }
    if (stance) {
      Clone.restore(n.state, stance);
      n.state.known = true;
      n.pose.yaw = n.state.yaw;
      Motion.settle(n.pose, 0);
    }
    return n;
  }
  // An extra fighter gone (taken off, or laid down as a corpse): its record,
  // rows and drawn bodies forgotten.
  function dropNpc(id) {
    const n = npcs.get(id);
    if (!n || id === CLONE) return;
    npcs.delete(id);
    mortals.delete(id);
    if (n.state && n.state.pos) lastPlace.set(id, n.state.pos.slice(0, 3)); // (dropped gear lies where it fell: bodyDropAt)
    for (const m of [downs, lungsOf, paleShown, coldShown, bandsShown, bowShows, gunShows, lastHeld, snowSoak, stuckBy, liveStates, liveTrackers, trackers, travels]) m.delete(id);
    delete waterHow[id];
    for (const d of Object.values(n.draw)) if (itemShown.has(d)) dropSet(d);
    if (sets.has(id)) dropSet(id);
    throwWinds.delete(id);
  }
  // (deathmatch, slice 3) Puppet `n` as its page posed it `dm.interp_ms`
  // ago, or less as its poses come steadily (`dm.interp_min_ms`; Dm.at): its angles, root and place; false before any pose came.
  function puppetSet(n, now) {
    const p = Dm.at(n.track, now, Number(tuningValues["dm.interp_ms"] ?? 100000) / 1000, Number(tuningValues["dm.interp_min_ms"] ?? 100000) / 1000);
    if (!p || !rig) return false;
    if (!n.angles) n.angles = Rig.zero(rig);
    Dm.angles(p, Cut.JOINT_ORDER, n.angles);
    for (let k = 0; k < 3; k++) n.root.pos[k] = n.state.pos[k] = p.pos[k];
    n.root.yaw = n.state.yaw = n.pose.yaw = p.yaw;
    n.root.pitch = p.pitch;
    n.root.roll = p.roll;
    n.state.known = true;
    const caps = n.rec.caps ? n.rec.caps.caps : null;
    n.f.locked = Mortal.locks(Mortal.state(caps));
    n.f.crumpled = n.f.locked;
    return true;
  }
  // (deathmatch, slice 3) Each frame in the match: the player's pose
  // reported about 30 times a second (`dm-at`), and its fighter's other
  // (its live weapon's foe) the nearest living puppet.
  // (when the next `dm-at` is due: every 33 ms on a fixed schedule, sent
  // by the frame that comes up to 6 ms early, so a 60 Hz screen's frames,
  // 16.7 ms apart, give a steady 30 a second rather than now and then 20)
  let dmDue = -Infinity;
  const dmTimeToSend = (now) => {
    if (now < dmDue - 6) return false;
    dmDue = now - dmDue > 33 ? now + 33 : dmDue + 33;
    return true;
  };
  // (deathmatch) the scoreboard card, restyled 2026-12-17 to the bottom
  // bar's flat type (hud.js sheetDraw's look): no panel, white straight on
  // the world with a shadow, 10 px upper-case dim keys, 11 px words, 22 px
  // rows on faint rules; the title as the key (red at the match's end) and
  // the clock beside it, then a header row and a row a fighter, the leader
  // in gold, those who left dimmed.
  const BOARD = { text: "#ece9e1", dim: "rgba(236,233,225,0.55)", rule: "rgba(255,255,255,0.28)", red: "#ff8a70", gold: "#e8c46a" };
  function boardCard() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:50%;top:24%;transform:translateX(-50%);pointer-events:none;z-index:5;display:grid;grid-auto-rows:22px;align-items:center;font:11px/1 ui-monospace,Menlo,Consolas,monospace;color:#ece9e1;text-shadow:0 1px 2px rgba(0,0,0,0.85),0 0 6px rgba(0,0,0,0.45);white-space:nowrap;";
    document.body.appendChild(el);
    return el;
  }
  function boardCardFill(el, t) {
    const sig = t ? JSON.stringify(t) : "";
    if (!t || el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    const n = t.head.length;
    el.style.gridTemplateColumns = `minmax(160px, max-content) repeat(${n}, minmax(64px, max-content))`;
    el.textContent = "";
    const cell = (text, style, span) => {
      const c = document.createElement("div");
      c.style.cssText = `height:22px;box-sizing:border-box;display:flex;align-items:center;border-bottom:1px solid ${BOARD.rule};padding-right:18px;${span ? `grid-column:${span};` : ""}${style || ""}`;
      c.textContent = text;
      el.appendChild(c);
    };
    const key = `font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:${BOARD.dim};`;
    const over = t.key === "match over";
    cell(t.key, key + (over ? `color:${BOARD.red};` : ""));
    cell(t.text, "", `2 / span ${n}`);
    cell("", "height:11px;border-bottom:none;", `1 / span ${n + 1}`);
    cell("", key);
    for (const h of t.head) cell(h, key);
    const top = t.rows.length ? Math.max(...t.rows.map((r) => +r.cells[0])) : 0;
    t.rows.forEach((r, i) => {
      const lead = i === 0 && top > 0 && +r.cells[0] === top;
      const tone = r.left ? `color:${BOARD.dim};` : lead ? `color:${BOARD.gold};` : "";
      cell(r.left ? `${r.name} (left)` : r.name, tone);
      for (const v of r.cells) cell(v, tone);
    });
  }
  function dmFrame(now) {
    if (!DM) return;
    // (slice 5) the scoreboard while I is held, and all through the match's end
    const showBoard = !!dmBoard && (input.held.has("KeyI") || dmBoard.over);
    if (showBoard && !dmBoardEl) dmBoardEl = boardCard();
    if (dmBoardEl) {
      dmBoardEl.style.display = showBoard ? "grid" : "none";
      if (showBoard) boardCardFill(dmBoardEl, Dm.boardTable(dmBoard, now - dmBoardAt));
    }
    let best = CLONE, near = Infinity;
    for (const n of npcs.values()) {
      if (!n.puppet || !sets.has(n.id) || deaths.has(n.id)) continue;
      const d = Math.hypot(n.state.pos[0] - player.p[0], n.state.pos[2] - player.p[2]);
      if (d < near) { near = d; best = n.id; }
    }
    fp.other = best;
  }
  // Publish once the current pose is complete, before resolving hits.
  function dmPublish(now) {
    // (slice 4: the bots' host reports each bot's pose, `dm-at <body> <pose>`)
    if (HOST) {
      if (!net || !rig || !dmTimeToSend(now)) return;
      for (const n of npcs.values()) {
        if (n.puppet || !n.angles || !sets.has(n.id) || !n.state.known) continue;
        try { net.send(`dm-at ${n.id} ${Cut.poseWords(Clone.target(n.state, n.angles, n.root, n.id).pose).join(" ")}`); } catch (e) { logOnce("dm-at", e); }
      }
      return;
    }
    // (2026-12-18, Ed: Shellshock spawns dropped near the middle) nothing
    // reported before the place is built: until then the page stands in the
    // bare room, clamped to its 12 m, and the server took that as where the
    // body was, so the real spawn (tens of metres off) came back as an
    // impossible move and was sent back there (`dm-back`)
    if (!serverPlace) return;
    if (!net || !rig || !playerAngles || !sets.has(PLAYER) || now < dmDue - 6) return;
    try {
      if (net.send(Dm.atLine(Cut.poseWords(Clone.target(playerPose, playerAngles, playerRoot, PLAYER).pose)))) dmTimeToSend(now);
    } catch (e) {
      logOnce("dm-at", e);
    }
  }
  // (rules as data, slice 2) In the duel, each body this page moves (the
  // player, the clone, the extras) reported about 30 times a second
  // (`at <body> <pose>`, the pose a strike would take it in), after this
  // frame's moves and landings: the server sees its falls from them, and
  // (slice 4) works out its warmth from where it is.
  let atSentAt = -Infinity;
  function atFrame(now) {
    if (DM || !net || !rig || now - atSentAt < 33) return;
    atSentAt = now;
    const send = (id, pose) => { try { net.send(`at ${id} ${Cut.poseWords(pose).join(" ")}`); } catch (e) { logOnce("at", e); } };
    if (playerAngles && sets.has(PLAYER)) send(PLAYER, Clone.target(playerPose, playerAngles, playerRoot, PLAYER).pose);
    for (const n of npcs.values()) {
      if (n.puppet || !n.angles || !sets.has(n.id) || !n.state.known || staleClone(n.id)) continue;
      send(n.id, Clone.target(n.state, n.angles, n.root, n.id).pose);
    }
  }
  // The extra fighters dead for spawn.delay_ms: each laid down as a corpse
  // in the pose it is drawn in (`corpse <body>` and its pose, as a spawn's
  // corpse is), asked once a second until the server answers.
  function corpsesFrame(now) {
    if (!net || !rig) return;
    for (const n of npcs.values()) {
      if (n.id === CLONE || n.puppet || DM || !deaths.has(n.id) || !n.angles) continue; // (deathmatch, slice 4: in the match the referee lays them)
      if (n.deadAt === null) n.deadAt = now;
      if (now - n.deadAt < spawnDelayMs || (n.corpseAt !== undefined && now - n.corpseAt < 1000)) continue;
      try {
        if (net.send(`corpse ${n.id} ${Cut.poseWords(Clone.target(n.state, n.angles, n.root, n.id).pose).join(" ")}`)) n.corpseAt = now;
      } catch (e) {
        logOnce("corpse", e);
      }
    }
  }
  let resyncItems = false;

  function itemCell(v) {
    return { part: v.part || 0, x: v.x, y: v.y, z: v.z, rgb: Weapons.wornRgb(v.rgb, v.state, v.mark), material: v.material, state: v.state, mark: v.mark };
  }

  // Full inventory and sparse damage share sound, shell and mesh updates.
  // Only newly arrived cells need the wear tint.
  function storeItem(item, next) {
    const before = itemCells.get(item), cells = next.cells;
    shellHide.delete(item);
    if (before && cells.length && cells.length < before.cells.length) lastBroke = { item, at: performance.now() };
    if (before) itemChanged(item, before.cells, cells);
    if (cells.length) itemCells.set(item, { ...next, ver: ++itemVer });
    else itemCells.delete(item);
    const wearer = wearerOf(item), ws = wearer !== null ? sets.get(wearer) : null;
    if (ws) ws.dirty = true;
    for (const k of itemModels.keys()) if (k.startsWith(`${item}:`)) itemModels.delete(k);
  }

  // a `blocks` frame made so (`animate`: its falls drawn)
  function blocksFrame(msg, animate) {
    if (!msg.partial) {
      serverBlocks = new Map(msg.changes.map(([id, level, drop]) => [id, [level, drop]]));
      guessedBlocks.clear();
      placeChanged(msg.changes, performance.now(), animate);
      return;
    }
    const list = msg.changes.slice(), named = new Set();
    for (const [id, level, drop] of list) {
      named.add(id);
      if (level > 0 || drop !== 0) serverBlocks.set(id, [level, drop]);
      else serverBlocks.delete(id);
    }
    for (const id of guessedBlocks) if (!named.has(id)) list.push([id, ...(serverBlocks.get(id) || [0, 0])]);
    guessedBlocks.clear();
    placeChanged(list, performance.now(), animate, true);
  }

  const handlers = {
    place(msg) {
      // (slices 4-5: the same place again, a reconnect: what a fight has
      // changed of it, made so at once, no fall drawn: it fell before this
      // page saw it)
      serverBlocks = new Map(msg.changes.map(([id, level, drop]) => [id, [level, drop]]));
      guessedBlocks.clear();
      if (placeBuilt && placeBuilt === serverPlace && placeBuilt.digest === msg.digest && placeBuilt.count === msg.blocks) { placeChanged(msg.changes, performance.now(), false); return; }
      loadPlace(msg);
    },
    // (the arena, slices 4-5) every change a fight has made to the place,
    // whole, or (`partial`) only those since the last (load in the
    // background: kept for a place still being built, blocksFrame)
    blocks(msg) {
      if (placeLoad && !placeLoad.b) { placeLoad.changes.push(msg); return; }
      blocksFrame(msg, true);
    },
    scale(msg) {
      if (fullNote) { fullNote.remove(); fullNote = null; }
      Render.setVoxelSize(renderer, msg.mm / 1000);
      voxelMm = msg.mm;
      modelsDirty = true;
      placeParts();
    },
    anatomy(msg) {
      anatomyParts = msg.parts;
      placeParts();
    },
    snapshot(msg) {
      Hits.forgetBody(predictBook, msg.body); // (instant hits, slice 3: its set replaced, nothing of it hidden)
      if (msg.body === PLAYER && playerRec.legsWait) playerRec.legsWait = "voxels";
      else if (msg.body === PLAYER) playerRec.settle = true; // (a connect: put in its posture once known)
      if (msg.body === PLAYER || npcs.has(msg.body)) {
        // the snapshot carries what a cut striking it held (and the pieces'
        // changes waiting for their records: what follows replaces them)
        for (const c of running()) if (Bout.strikes(c, msg.body)) Cut.drop(c.q);
        Bout.dropEarly(waiting);
      }
      if (msg.body === PLAYER) clearHeld(PLAYER); // (its caps follow)
      if (msg.body === CLONE) {
        clearCloneCaps(); // a fresh body: its caps follow
        if (sets.has(CLONE)) {
          // made anew (a respawn or a reconnect): its stains, wounds and
          // drops go, as for R; a connect's `wounds` and `paint` follow.
          // Spots not yet sent are kept over a reconnect (they are sent
          // then), but a body respawned during play has none of them
          Paint.dropBody(paint, CLONE, !reopened);
          Blood.dropBody(blood, CLONE);
        }
        reopened = false;
      }
      if (msg.body > CLONE && msg.body <= MAX_FIGHTERS) addNpc(msg.body, null); // (deathmatch, slice 2: an extra fighter on a connect)
      const set = Voxels.create();
      for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
      set.dirty = true; // an empty snapshot still replaces what was drawn
      set.madeAt = performance.now();
      sets.set(msg.body, set);
    },
    changes(msg) {
      blowChanges(msg.body, msg.changes); // (a strike's: tallied for its sound, before they are applied)
      ghostTorn(msg.body, msg.changes); // (blood on every page: another page's round tore flesh)
      organTorn(msg.body, msg.changes); // (expressive gibs: organs torn from the core tumble out)
      { const open = hitsAid.log ? predictBook.list.slice() : null; meshAgain(Hits.arrived(predictBook, msg.body, msg.changes, performance.now())); if (open) predictLog(open); } // (instant hits, slice 3: what the server did not take shows again)
      if (msg.body === PLAYER && playerRec.legsWait) playerRec.legsWait = "voxels"; // (the reset's: counted once remade)
      if (!sets.has(msg.body)) {
        if (msg.body < Pieces.FIRST_LOOSE && !(msg.body > CLONE && msg.body <= MAX_FIGHTERS)) return; // its snapshot will carry these
        // (deathmatch, slice 2: an extra fighter made in play comes as changes)
        // a piece's voxels arrive as changes, perhaps before its `pieces` line
        const set = Voxels.create();
        set.madeAt = performance.now();
        sets.set(msg.body, set);
      }
      if (Bout.waitsForRecord(running(), msg.body, pieces.pieces.has(msg.body), waiting)) {
        // a piece whose record has not come: which cut it waits for depends
        // on the body it came from (the `pieces` handler routes them)
        for (const c of msg.changes) c.body = msg.body;
        Bout.keepEarly(waiting, msg.body, msg.changes);
        return;
      }
      const cut = holderFor(msg.body);
      if (cut) {
        // revealed with the blade; a piece this strike freed leaves then
        for (const c of msg.changes) c.body = msg.body;
        Cut.hold(cut.q, msg.changes);
        if (msg.body >= Pieces.FIRST_LOOSE && !cut.targets.has(msg.body)) Cut.free(cut.q, [msg.body]);
      } else applyChanges(msg.body, msg.changes);
    },
    pieces(msg) {
      // (persistence: a `pieces~` changes the whole this page holds)
      if (msg.delta) {
        for (const id of msg.gone) piecesWhole.delete(id);
        for (const [id, d] of msg.pieces) piecesWhole.set(id, d);
      } else piecesWhole = msg.pieces;
      msg = { ...msg, pieces: piecesWhole };
      const now = performance.now(), before = new Set(pieces.pieces.keys()), connecting = !pieces.connected;
      // (stats and builds 2: the pieces frame ends a connect's snapshots:
      // ask whether a life is in progress, to choose a body if not)
      if (connecting && net) net.send("life");
      // (body cosmetics: and the look this browser chose, kept for its body)
      if (connecting && net && !HOST && storedLook() !== null) net.send(`look ${PLAYER} ${storedLook()}`);
      for (const id of Pieces.sync(pieces, msg.pieces, now)) dropSet(id);
      enemy = Respawn.enemy(enemy, pieces.pieces, deaths.has(CLONE)); // (a corpse new while the clone lives here: the next one stands)
      // (stage 3E: a corpse new in play takes the dead clone's paint, as the
      // server moved it)
      for (const [id, rec] of pieces.pieces) if (!connecting && !before.has(id) && rec.kind === Pieces.BODY && rec.origin === CLONE) Paint.moveBody(paint, CLONE, id);
      // (blood on armour) the blood on a body's shell goes with it to its
      // corpse, any body's (the shell's paint is this page's own: Paint.OVERLAY)
      for (const [id, rec] of pieces.pieces) if (!connecting && !before.has(id) && rec.kind === Pieces.BODY) Paint.moveBody(paint, SHELL + rec.origin, SHELL + id);
      // a weapon of the player's new now: dropped by its hand (it falls from
      // there), unless a swap just put it down (at its feet)
      for (const [id, rec] of pieces.pieces) {
        if (!before.has(id) && !rec.loaded && rec.kind === Pieces.ITEM && rec.origin === PLAYER) rec.fromHand = Mortal.fromHand(swapSentAt, now);
      }
      // the changes of pieces that came before their records: to the cut
      // that strikes the body each came from, or shown now
      for (const id of [...waiting.early.keys()]) {
        const rec = pieces.pieces.get(id);
        if (!rec) continue;
        const r = Bout.routeEarly(waiting, running(), id, rec.sim ? null : rec.origin);
        if (r.cut) {
          Cut.hold(r.cut.q, r.changes);
          if (!r.cut.targets.has(id)) Cut.free(r.cut.q, [id]);
        } else applyChanges(id, r.changes);
      }
      sweepSets(now);
    },
    life(msg) {
      if (!msg.on && !DM) openChooser(); // (deathmatch, slice 3: the match's body was chosen before it joined)
    },
    // (the ladder, slice 3) your banked points
    points(msg) {
      bankHeard(terminal.bank, msg.bank); // (the sound pass, slice 6: the terminal's works)
      terminal.bank = msg.bank;
      Terminal.draw(terminal, bodyFigures.get(PLAYER));
    },
    // (the ladder, slice 5) its state; a spawn after a spare makes the new
    // one here (no death row went, so no `death` frame tells of it)
    ladder(msg) {
      const wasSpared = ladder.state === 2;
      bankHeard(terminal.bank, msg.bank); // (the sound pass, slice 6)
      terminal.bank = msg.bank;
      ladder.state = msg.state;
      ladder.rung = msg.rung;
      ladder.kills = msg.kills; ladder.spares = msg.spares; // (slice 6: the run's tally)
      if (ladder.runOver && !ladder.runKept) { ladder.runKept = true; keepBestRun(); }
      if (msg.state !== 1) ladder.dropped = false;
      if (msg.note && wasSpared && !deaths.has(CLONE)) cloneReborn(Respawn.reborn(respawn, performance.now(), player.p));
      if (msg.note === "returns") modeNote = { text: "the opponent you spared returns", since: performance.now() };
      if (msg.note) ladder.state = 0;
    },
    lineup(msg) {
      Chooser.lineup(chooser, msg.bodies);
      if (origins) chooser.origins = origins;
      Chooser.draw(chooser);
    },
    kitLook(msg) {
      Chooser.look(chooser, msg.index, msg.kit, msg.cells);
      Chooser.draw(chooser);
    },
    kits(msg) {
      Chooser.kits(chooser, msg.kits, msg.guns || [], msg.off || []);
      Chooser.draw(chooser);
    },
    lineupBody(msg) {
      Chooser.body(chooser, msg.index, msg.voxels);
      if (origins) chooser.origins = origins;
      Chooser.draw(chooser);
    },
    figures(msg) {
      bodyFigures = msg.figures;
      Panel.updateBodies(panel, bodyFigures, Move.DEFAULT_BODY_G); // (the ` menu's bodies: stats and builds 2)
      showStats();
      // (1b: a body whose figures changed is shaded anew; performance pass,
      // slice 5: only one whose shading from them, Voxels.look, changed:
      // the build gives the same body for the same shading)
      meshAid.figures++;
      for (const id of bodyIds()) {
        const set = sets.get(id);
        if (set && (meshAid.whole || JSON.stringify(Voxels.look(bodyFigures.get(id))) !== shadeBuilt.get(id))) set.dirty = true;
      }
      for (const id of bodyIds()) {
        const f = bodyFigures.get(id), muscle = f ? f.muscle : 1000;
        Wind.setEndurance(windOf(id), f ? f.endurance : 1000);
        Weapons.setSwing(id, Math.floor(Math.sqrt(muscle * 1000)));
        Weapons.setMuscle(id, muscle); // (1c: a great weapon its push unlocks, in one hand)
      }
    },
    organs(msg) {
      Organs.take(organsState, msg.organs, performance.now());
    },
    // (grappling, slice 1) the holds that stand; a pull's outcome
    grabs(msg) {
      Grapple.take(grapple, msg.grabs, performance.now());
    },
    wrestled(msg) {
      if (msg.body === PLAYER && WRESTLED[msg.kind]) modeNote = { text: WRESTLED[msg.kind](msg.a, msg.b), since: performance.now() };
    },
    struggled(msg) {
      if (msg.body === PLAYER && msg.of > 0) modeNote = { text: msg.freed > 0 ? "you pull free" : "the hold holds", since: performance.now() };
    },
    // (weather, slice 1) the grid: all of it, a change, the server's clock, its sum
    grid(msg) {
      if (grid) Grid.load(grid, msg);
    },
    gridChange(msg) {
      if (grid && !Grid.change(grid, msg.change)) askGrid(performance.now(), false);
    },
    gridClock(msg) {
      if (grid) Grid.clock(grid, msg.step, performance.now());
    },
    gridSum(msg) {
      if (grid) Grid.check(grid, msg.step, msg.sum);
    },
    water(msg) {
      // (hazards, slice 2) the basins' levels and the sluice, kept for when
      // the place changes; the drawing follows them (Render.setWater)
      waterMsg = msg;
      waterAt = performance.now();
      if (water) Water.set(water, msg, waterAt);
      Panel.setSluice(panel, msg.shut);
    },
    fire(msg) {
      // (hazards, slice 3) what burns, smokes, is lit or hot, or aflame
      Fire.set(fire, msg);
    },
    mech(msg) {
      // (hazards, slice 4) each mechanism's motion, moved on from now
      mechMsg = msg;
      mechAt = performance.now();
      if (mech) Mech.set(mech, msg, mechAt);
    },
    lit(msg) {
      // (hazards, slice 3) a `light` answered: the torch caught, an arrow
      // or the blade heated (the `fire` frame follows); (the sound pass,
      // slice 5) heard as itself: the head catching, a blade come out hot
      const at = handsOf(msg.body);
      if (at) noiseAt("fire", at, 3, msg.body, 1, { stage: "light", what: msg.what });
    },
    float(msg) {
      // (hazards, slice 2) each body's density: under water's, it floats
      densityOf.clear();
      for (const [id, d] of msg.floats) densityOf.set(id, d);
    },
    weather(msg) {
      // (weather, slice 9) the run's weather: its hour is the page's
      const was = runWeather;
      runWeather = msg.weather;
      if (runWeather && !lightState.run) {
        const h = runWeather.hourCm / 100;
        // (a new run, or the test aid's hour: at once; a bout's hour: eased)
        const fresh = !was || lightState.target === null || runWeather.startCm !== was.startCm || runWeather.bouts < was.bouts;
        if (fresh || (runWeather.forced && runWeather.hourCm !== was.hourCm)) lightState.hour = h;
        lightState.target = h;
      }
      Panel.setWeather(panel, runWeather, runWeather ? RunWeather.name(runWeather) : null);
      Panel.setLight(panel, lightState.hour, lightState.run, Sky.phase(lightState.hour));
    },
    warmth(msg) {
      // (weather, slice 6) each body's chill (Cold): its wind store follows
      Cold.take(coldState, msg.warmth, performance.now());
      for (const id of bodyIds()) setLungsOf(id);
    },
    warmcheck(msg) {
      // (rules as data, slice 4) the check mode's answers, kept (the last 4000)
      const t = Math.round(performance.now());
      for (const r of msg.rows) warmCheck.rows.push({ t, ...r, doing: warmCheck.doing.get(r.body) || null });
      if (HOST) for (const r of msg.rows) console.log(`warmcheck ${t} ${JSON.stringify({ ...r, doing: warmCheck.doing.get(r.body) || null })}`); // (the bots' host: into the server's log)
      if (warmCheck.rows.length > 4000) warmCheck.rows.splice(0, warmCheck.rows.length - 4000);
    },
    pain(msg) {
      // (blood, slice 3) each body's pain: a flinch breaks its windup and
      // pushes it back as a parry does (not opened); the ` menu's grit
      const now = performance.now();
      Pain.take(painState, msg.pain, now);
      Panel.updatePain(panel, msg.pain);
      for (const id of Pain.flinches(painState)) {
        painFlinch(id, now);
        readoutEvent(id, { kind: "flinch" }, now); // (bodies, slice 4: seen or heard)
      }
      for (const id of bodyIds()) setLungsOf(id);
    },
    kind(msg) {
      // (creatures 1b: a body whose kind changed is drawn anew in its colours)
      const was = bodyKinds;
      bodyKinds = msg.kinds;
      for (const [id, set] of sets) if (((was.get(id) || {}).kind | 0) !== kindOf(id)) set.dirty = true;
      // (body cosmetics: and each body's chosen look, drawn anew when it changed)
      const looksWas = bodyLooks;
      bodyLooks = new Map();
      for (const [id, k] of msg.kinds) if (Number.isInteger(k.look)) bodyLooks.set(id, k.look);
      for (const [id, set] of sets) if (looksWas.get(id) !== bodyLooks.get(id)) set.dirty = true;
      // (slice 2: a kind that does not tire, the undead, spends no wind;
      // the ` menu's kind pin follows the frame)
      for (const id of bodyIds()) {
        const w = windOf(id), tireless = !Creature.row(kindOf(id)).tires;
        if (w && !!w.tireless !== tireless) { Wind.setTireless(w, tireless); setLungsOf(id); }
      }
      Panel.updateKinds(panel, bodyKinds);
    },
    blood(msg) {
      // (blood, slice 1) each body's blood left: its pallor, its wind store
      // and its woozy pace follow; the ` menu's undead switches too
      bloodOf = msg.blood;
      Panel.updateBlood(panel, bloodOf);
      for (const id of bodyIds()) {
        if (paleOf(id) !== paleShown.get(id)) { const set = sets.get(id); if (set) set.look = true; }
        setLungsOf(id);
      }
    },
    wounds(msg) {
      // a cut's wounds bleed from its reveal, with the part leaving
      if (!Bout.lastCut(running())) Bout.holdWhole(waiting, "wounds", msg.wounds, performance.now());
      else Blood.wounds(blood, msg.wounds, performance.now());
      // (blood, slice 2: a body whose bands changed is shaded anew)
      for (const id of bodyIds()) if (JSON.stringify(Belt.bands(Array.from(msg.wounds.values()), id)) !== bandsShown.get(id)) { const set = sets.get(id); if (set) set.look = true; }
    },
    paint(msg) {
      Paint.load(paint, msg.entries);
      rewear(); // (the stored paint was replaced; weapons put on their kept stains again)
    },
    holds(msg) {
      // a sword a body lets go by a strike leaves its hand with the cut's
      // reveal, as its capabilities do: until then it is carried; the hands
      // of a body no cut strikes (the player's own, a swap) are shown at
      // once, with the rack frame
      const before = Weapons.held(holds, PLAYER), cuts = running();
      handlingHeard(msg); // (the sound pass, slice 3: stows, draws, the clone's takes and puts, by place)
      holds = Clone.holdsArrive(holdsWait, msg.holds, cuts.length > 0, Bout.heldBodies(cuts)).shown;
      for (const h of msg.holds.values()) if (h && h.weapon) itemWeapon.set(h.item, h.weapon); // (throwing, slice 1: what each thrown thing is)
      stowed = msg.stowed || new Map(); // (3D-4: shown at once)
      backs = msg.backs || new Map(); // (the bow, the change-over)
      belts = msg.belts || new Map(); // (blood, slice 2: the rolls on each belt)
      hung = msg.hung || new Map(); // (inventory, slice 1)
      pouches = msg.pouches || new Map();
      withs = msg.withs || new Map();
      packs = msg.packs || new Map();
      carried = msg.carried || new Map();
      // (the swaps it answers: the clone's holding the item it asked for)
      for (const done of Rack.swapHeld(swaps, msg.holds)) if (npcs.has(done.owner)) npcs.get(done.owner).take = null;
      // (a new grip of the same weapon named a moment: the change confirmed)
      const named = Hands.gripChange(before, Weapons.held(holds, PLAYER));
      if (named) gripNote = { text: named, since: performance.now() };
      if (Hands.gripSettled(gripPending, Weapons.held(holds, PLAYER), performance.now())) gripPending = null;
    },
    rack(msg) {
      rack = msg.places;
    },
    // (weapon damage, slice 2) what is left of an item: its reach and weight
    worn(msg) {
      Weapons.setWorn(msg.item, msg.worn);
    },
    itemVoxels(msg) {
      storeItem(msg.item, { cells: msg.voxels.map(itemCell), keys: msg.keys, epoch: msg.epoch });
    },
    itemPatch(msg) {
      const next = Net.applyItemPatch(itemCells.get(msg.item), msg, itemCell);
      if (next) storeItem(msg.item, next);
      // Never apply an edit to the wrong life or index. An explicit
      // inventory request always sends fresh baselines before its floor.
      else if (!resyncItems && net) resyncItems = net.send("items");
    },
    ammo(msg) {
      Gun.applyAmmo(arrowsBy, flying, msg);
    },
    floor(msg) {
      resyncItems = false;
      floorItem = msg.items;
      bowFloor(msg.arrows || new Map()); // (the bow, ranged slice 1: where each arrow is)
      throwFloor(msg.arrows || new Map()); // (throwing, slice 1: and each thrown thing)
      const standWas = standBy;
      standBy = msg.stand || new Map(); // (the armour stand, 6d: drawn as it comes)
      const shedWas = shedBy;
      shedBy = msg.shed || new Map(); // (bodies, slice 5: the loose armour pieces)
      // (slice 3a-1: a body whose armour changed is dressed anew)
      const was = armourBy;
      shedHeard(shedWas, shedBy, was); // (the sound pass, slice 3: a piece knocked loose)
      armourBy = msg.armour || new Map();
      armourHeard(was, armourBy, standWas, standBy); // (the sound pass, slice 6: a piece put on at once, a stand refilled)
      for (const id of new Set([...was.keys(), ...armourBy.keys()])) {
        if (JSON.stringify(was.get(id) || []) === JSON.stringify(armourBy.get(id) || [])) continue;
        const set = sets.get(id);
        if (set) set.dirty = true;
      }
    },
    breaks(msg) {
      if (!Bout.lastCut(running())) Bout.holdWhole(waiting, "breaks", msg.breaks, performance.now()); // shown with the cut
      else showBreaks(msg.breaks);
    },
    // (deathmatch, slice 2) an extra fighter come at this page's asking
    // (deathmatch, slice 3) every body's pose: each other's puppet given its
    // own (made when its body has come); the roster: a puppet whose page has
    // left goes; a move of ours the server would not take: back where it says;
    // its ping answered
    poses(msg) {
      if (!DM) return;
      const at = performance.now();
      for (const b of msg.bodies) {
        if (b.body === PLAYER) continue;
        const n = npcs.get(b.body) || (sets.has(b.body) ? addNpc(b.body, null) : null);
        if (n && n.puppet) Dm.push(n.track, b.t, b.pose, at);
      }
    },
    dm(msg) {
      dmNames = msg.roster;
      for (const n of [...npcs.values()]) if ((n.puppet || HOST) && !msg.roster.has(n.id)) dropNpc(n.id);
      for (const [id, name] of msg.roster) if (npcs.has(id)) npcs.get(id).name = name;
    },
    dmBack(msg) {
      if (!DM) return;
      // (slice 4: the host's bot put back where the server says)
      // (fix-ups: put there, not moved there: its weapon's last place is no
      // path for a live contact)
      if (HOST) { const n = npcs.get(msg.body); if (n && !n.puppet) { for (let k = 0; k < 3; k++) n.state.pos[k] = msg.pos[k]; n.walker.vy = 0; liveTrackers.delete(n.id); } return; }
      liveTrackers.delete(PLAYER);
      const yaw = input.yaw;
      Object.assign(player, Move.make(msg.pos));
      input.yaw = yaw;
    },
    dmPing(msg) {
      if (net) net.send(`dm-pong ${msg.t}`);
    },
    // (solid bodies, slice 2) a blow's shoves (the server's speeds): each
    // body this page drives carried back (Move.shove: the player's by
    // Move.step, the clone's and the extras' by Nav.stepBody), its feet
    // heard skidding; a puppet's is its own page's (the match sends it
    // there)
    // (slice 4) a shove past the body's balance (the server's `down`)
    // knocks it down: a bad fall's limp (Down), its ragdoll thrown on at
    // the shove's speed, falling that way (so near an edge it may slide or
    // roll on over it); the walker keeps none of it
    shove(msg) {
      for (const { body, v, down } of msg.rows) {
        shovesSeen.push({ body, v, down: !!down, at: Math.round(performance.now()) }); // (window.duelShoves)
        shovedAt.set(body, performance.now()); // (slice 5: the minds press after a shove, and step away after one: Brink)
        if (shovesSeen.length > 20) shovesSeen.shift();
        const n = body === PLAYER ? null : npcs.get(body);
        const s = body === PLAYER ? player : n && !n.puppet ? n.walker : null;
        if (!s) continue;
        if (down && !Down.lying(downOf(body))) {
          const sp = Math.hypot(v[0], v[1]) || 1, dx = v[0] / sp, dz = v[1] / sp;
          downFell.add(body);
          downThrow.set(body, [v[0], 0, v[1], dz * LIE_TIP, 0, -dx * LIE_TIP]);
          s.shove = null;
          shoveHeard(body, (sp * sp) / (2 * Math.max(0.1, Move.C.PUSH_DRAG)), false);
          continue;
        }
        Move.shove(s, v);
        const far = (v[0] * v[0] + v[1] * v[1]) / (2 * Math.max(0.1, Move.C.PUSH_DRAG));
        if (far > 0.05) shoveHeard(body, far, false);
      }
    },
    // (deathmatch, slice 5) the scoreboard (held I, or the match's end), a
    // death's line in the log, and this page's body made anew (a respawn,
    // or the fresh arena after a match): the page loads again and finds it
    dmBoard(msg) {
      dmBoard = msg; dmBoardAt = performance.now();
    },
    // (Shellshock) another page's round: flown here as a tracer only (its
    // page judges what it meets), heard as a shot where it left
    // (crippling, round 2) the pin is out of the player's grenade
    primed(msg) {
      if (msg.body !== PLAYER) return;
      Object.assign(frag, { since: performance.now(), item: msg.item, dropped: false, sent: false, thrown: false });
    },
    // (crippling, round 2) a hand grenade burst on a body, in a hand or
    // where it was dropped: seen and heard here as any grenade's
    dmBoom(msg) {
      grenadeBurst(null, { weapon: Gun.GRENADE, hand: true }, msg.at, null, performance.now(), false);
    },
    dmFire(msg) {
      if (flying.has(msg.round) || !arms) return;
      const gun = msg.frag ? null : arms.guns && Object.entries(arms.guns).find(([, g]) => g && Math.abs(Math.hypot(...msg.v) - g.speed_mm_s / 1000) < 10);
      const weapon = msg.frag ? Gun.GRENADE : gun ? gun[1].round : "round", kg = Gun.roundKg(arms, weapon);
      muzzleFlash(msg.from, msg.v, kg, performance.now());
      const fuse = msg.frag ? { fuseAt: performance.now() + (msg.fuseMs ?? FRAG_COOK_MS), trail: null, len: 0.06 } : {}; // (a thrown hand grenade: bounces till its fuse is out)
      flying.set(msg.round, { s: { p: msg.from.slice(), v: msg.v.slice() }, from: msg.from.slice(), born: performance.now(), done: false, weapon, round: true, kg, c: Gun.dragPerM(bowKnobs(), kg), len: 0.015, trail: HEADLESS ? null : [msg.from.slice()], ghost: true, by: msg.body, beam: weapon === Gun.BEAM_PULSE, ...fuse });
      const t = performance.now(), last = ghostShotAt.get(msg.body) || -Infinity;
      ghostShotAt.set(msg.body, t);
      if (gun && t - last > 30) noiseAt("shot", msg.from, undefined, msg.body, 1, gunShotFacts({ weapon: gun[0], row: gun[1] })); // (a shell's pellets one bang)
    },
    dmLog(msg) {
      Readout.push(seenLog, { key: `dm ${msg.text}`, one: msg.text }, performance.now(), readoutKnobs);
    },
    // (late deaths) a fighter laid down as a corpse at its death (a native
    // bot, which has no fall of its own): its standing puppet goes now; its
    // respawn's snapshot makes it again
    dmLaid(msg) {
      if (!DM || msg.body === PLAYER) return;
      const n = npcs.get(msg.body);
      if (n && n.puppet) dropNpc(msg.body);
    },
    dmRespawn(msg) {
      // (slice 4: the host's bot made anew: put where it stands, a fresh mind)
      if (HOST) { if (msg.body !== undefined) botAnew(msg.body, msg.pos, msg.yaw); return; }
      if (DM) location.reload();
    },
    // (blades turned by armour, shown) where worn armour turned a blow
    glanced(msg) {
      if (HOST) return;
      glancedHeard(msg.rows, performance.now());
    },
    // (slice 4) the bots the host plays: each driven, the rest puppets
    dmBots(msg) {
      if (!HOST) return;
      dmBots = new Set(msg.ids);
      for (const n of npcs.values()) {
        const bot = dmBots.has(n.id);
        if (bot === !n.puppet) continue;
        n.puppet = !bot;
        if (bot) { n.track = Dm.track(); n.sensesPrime = true; n.aim = Target.create(); }
      }
    },
    fighter(msg) {
      addNpc(msg.body, { pos: msg.pos, yaw: msg.yaw, pitch: 0, roll: 0, posture: Clone.STANDING });
    },
    stance(msg) {
      for (const [id, st] of msg.stances) {
        if (!(id > CLONE && id <= MAX_FIGHTERS)) continue;
        const n = addNpc(id, null);
        if (!n) continue; // (deathmatch, slice 3: its own body)
        Clone.restore(n.state, st);
        liveTrackers.delete(id); // (deathmatch fix-ups: put there, not moved there: its weapon's last place is no path)
        n.state.known = true;
        n.pose.yaw = n.state.yaw;
        Motion.settle(n.pose, 0);
      }
      Clone.restore(cb.state, msg.stances.get(CLONE) || null);
      cb.pose.yaw = cb.state.yaw;
      // (slice 2: on the ground it comes back down: Down.restore)
      cb.state.posture = Down.restore(downOf(CLONE), cb.state.posture).state;
      // already in its stored posture, lying as it was: no fall replayed
      Motion.settle(cb.pose, Down.motion(downOf(CLONE)), Motion.fallOfTilt(cb.state.pitch, cb.state.roll));
      stanceSeen = true;
    },
    caps(msg) {
      // (a body a cut strikes: shown with the cut, as its voxels are; else at once)
      const cuts = running();
      for (const body of bodyIds()) {
        const entry = msg.bodies.get(body);
        if (!entry) continue;
        if (Bout.holding(waiting, cuts, body)) Bout.keepCaps(waiting, body, entry);
        else applyCaps(body, entry);
      }
      if (!capsKnown) readFrom = performance.now() + READ_SETTLE_MS; // (bodies, slice 4: what a connect brings is not news)
      capsKnown = true;
    },
    death(msg) {
      const before = deaths;
      deaths = msg.deaths; // (the player's row gives the death screen its cause)
      // (stage 3E: the clone alive again in play, its death row gone: made
      // anew by a spawn, this page's or another's, or R; every page forgets
      // the dead one, the new one at the place asked for, else the
      // server's rule's)
      if (Respawn.remade(before, deaths, deathsLive)) cloneReborn(Respawn.reborn(respawn, performance.now(), player.p));
      // (bodies, slice 4: a death in play: the after-fight report is asked for)
      if (deathsLive && [PLAYER, CLONE].some((id) => deaths.has(id) && !before.has(id)) && net) net.send("report");
      // (the ladder, slice 6: your death ends the run: its tally asked for, then kept among the best)
      if (deathsLive && deaths.has(PLAYER) && !before.has(PLAYER)) Sound.ui("toll"); // (the sound pass, slice 6: the death screen)
      if (deathsLive && deaths.has(PLAYER) && !before.has(PLAYER) && inRing() && net) { ladder.runOver = true; ladder.runKept = false; net.send("points"); }
      deathsLive = true;
      enemy = Respawn.enemy(enemy, pieces.pieces, deaths.has(CLONE)); // (the clone alive here: the one now standing)
      // (deathmatch, slice 2: an extra fighter's death row gone: laid down as a corpse)
      // (deathmatch, slice 3: a puppet stays while its page is in the match: the roster says)
      if (!DM) for (const id of before.keys()) if (id > CLONE && id <= MAX_FIGHTERS && !deaths.has(id)) dropNpc(id);
    },
    // (bodies, slice 4) the after-fight report: shown now, and kept as the
    // last fight's
    report(msg) {
      // (creatures 1a: a woman's column named so)
      // (creatures 1b: an orc's column named so, its skin a hide)
      lastFight = Readout.report(msg, undefined, { 2: formOf(CLONE) }, { 1: Creature.row(kindOf(PLAYER)), 2: Creature.row(kindOf(CLONE)) });
      reportShown = { report: lastFight, at: performance.now() };
      Sound.ui("open"); // (the sound pass, slice 6)
    },
    eyes(msg) {
      // (the rows of the bodies a cut strikes are shown with it, as their caps are)
      const cuts = running();
      waiting.eyes = Sight.onEyes(sightState, msg.eyes, performance.now(), cuts.length ? Bout.heldBodies(cuts) : null);
    },
    clash(msg) {
      // the weapons met (just before the strike's own `struck`): the losing
      // swing halts at the other weapon, the knocked or stopped weapon's arm
      // gives, both swings pause (Bout.showClash); heard as loud as a blow
      const now = performance.now(), out = Bout.showClash(fighters(), msg, now, hitPauseMs, replies.ids[0] || null);
      // (on a guard: the blocker pushed back and, knocked open, opened, from
      // the meeting; parried, the guard tail is empty and the parrier keeps
      // any push it had: the attacker is knocked back from the parrier and
      // opened, its weapon arm thrown wide to its weapon hand's side)
      if (out.guard && !out.parry) Guard.hit(out.guard.id === PLAYER ? playerGuard : cb.guard, out.guard, out.guard.away, out.guard.at, out.guard.dir);
      // (the sound pass, slice 3: a body shoved back by the blow on its
      // guard, or thrown back by a parry: its feet skid)
      if (out.guard && !out.parry && Number(out.guard.pushMm) > 0) shoveHeard(out.guard.id, Number(out.guard.pushMm) / 1000, false);
      if (out.parry && Number(out.parry.backMm) > 0) shoveHeard(out.parry.id, Number(out.parry.backMm) / 1000, true);
      for (const id of [msg.attacker, msg.defender]) lastClashAt.set(id, now); // (its edge's nicks are the clash's)
      // (a stopped blow, blocked or parried, costs the guard's body wind by
      // what its guard took: Wind.blocked)
      const gw = out.guard && windOf(out.guard.id);
      if (npcs.has(msg.attacker) && ((out.guard && out.guard.id === PLAYER) || (out.parry && out.parry.id === PLAYER))) npcs.get(msg.attacker).kitStopped = true; // (its blow stopped: Gear.blow)
      if (gw) Wind.blocked(gw, out.guard.taken, now, windKnobs);
      if (out.parry) {
        const pf = fighters().find((f) => f.id === out.parry.id), yaw = pf && pf.root ? pf.root.yaw : NaN;
        // (to the side of the hand that swung when the body holds two, or
        // punched one-armed beside an item: 3D-1; else its weapon hand's)
        // (the swing kept on the fighter, `lastSwing`: its cut may have ended)
        const swung = Bout.parriedHand(arms, holds, out.parry.id, pf ? (pf.cut && pf.cut.swing) || pf.lastSwing : null);
        const wide = Number.isFinite(yaw) ? Guard.wide([-Math.sin(yaw), 0, -Math.cos(yaw)], swung) : null;
        Guard.parried(out.parry.id === PLAYER ? playerGuard : cb.guard, out.parry, out.parry.away, out.parry.at, wide, backMs);
      }
      // (else at the hand that holds the struck weapon: of two, the one
      // the attacker's sent path met, Bout.metSolid, whose give it is too)
      const att = fighters().find((f) => f.id === msg.attacker), d = fighters().find((f) => f.id === msg.defender);
      const two = !!d && Weapons.pair(holds, d.id), met = two && att && att.cut && Number.isInteger(att.cut.met) ? att.cut.met : undefined;
      const metHand = Bout.weaponHand(arms, holds, msg.defender, met), hb = metHand === "left" ? leftHandBone : handBone;
      if (two && d.give && d.give.since === now && metHand) d.give.hand = metHand;
      if (att && att.give && att.give.since === now && att.swing && Weapons.pair(holds, att.id)) att.give.hand = att.swing.hand;
      const hand = d && d.bones && hb >= 0 ? [d.bones[16 * hb + 12], d.bones[16 * hb + 13], d.bones[16 * hb + 14]] : null;
      // (a live contact's meeting, slice 3: the live weapon is what struck)
      const liveBy = msg.type === "met" && att ? liveStates.get(att.id) : null;
      const attSwing = liveBy ? { weapon: liveBy.weapon } : att ? att.swing || att.lastSwing : null;
      // (its sound waits a moment for the strike's reply, which carries the
      // momentum a clash with no guard does not: clashHeard)
      const facts = clashFacts(msg, att, attSwing);
      const where = out.at || hand;
      noiseAt("clash", where, Noise.KINDS.blow, 0, 1, facts, false);
      if (where) clashesHeard.push({ attacker: msg.attacker, at: where.slice(), facts, t: now });
      knockLive(msg); // (the force model, slice 3: the weapon that lost is knocked aside)
    },
    // a live contact's meeting of weapons (the force model, slice 3): as a
    // clash is shown and heard (a guard pushed or knocked open, a parry,
    // the met weapon's arm giving, the sound), and either weapon caught
    // live is knocked by what it took
    met(msg) {
      handlers.clash(msg);
    },
    // a live contact's reply (the force model, slice 1): the oldest sent;
    // what it freed goes now, its blow is heard as a swing's, the struck
    // body flinches from it
    lived(msg) {
      for (const id of msg.pieces) Pieces.release(pieces, id);
      handlers.blowOf(liveSent.shift(), msg);
    },
    // a flail head's blow's reply (the flail, slice 3): the oldest sent,
    // heard and felt as a live contact's
    flailed(msg) {
      for (const id of msg.pieces) Pieces.release(pieces, id);
      handlers.blowOf(flailSent.shift(), msg);
    },
    // (a live contact's or a flail head's blow `c`, answered by `msg`)
    blowOf(c, msg) {
      if (!c) return;
      if (c.met) clashHeard(c.by, msg, performance.now()); // (its meeting's sound, with the momentum: slice 3)
      const now = performance.now(), part = SoundEvents.strikingPart(rowOf(c.weapon), c.contact);
      hitReplied(c, now);
      const facts = { by: c.by, weapon: c.weapon, charge: 0, blunt: c.blunt, own: c.targets.has(PLAYER), material: part && part.material, weight: gramsOf(c.weapon) };
      const waits = blowStruck(c, msg, facts, now);
      noiseAt("blow", c.at, Noise.blowReach(0, c.blunt), 0, 1, facts, !waits && !c.felt); // (instant hits, slice 2: felt, heard at contact)
      if (!waits) hitFed(c, now);
      ragBlow(c, msg); // (bodies, slice 1)
      readoutBlows(msg, c.by, c.weapon, c.contact || (c.blunt ? "blunt" : "edged"), now); // (bodies, slice 4)
      for (const n of npcs.values()) if (c.targets.has(n.id)) {
        const leans = Cut.flinch(msg.absorbed, c.travel, n.pose.yaw, now);
        if (!c.felt) n.flinch = leans || n.flinch; // (felt at contact: it leans already)
        if (leans && c.by !== n.id) Senses.struck(n.senses, c.at, n.state, now);
        if (leans) hitFed(c, now);
      }
      if (c.targets.has(PLAYER) && !c.felt) {
        const leans = Cut.flinch(msg.absorbed, c.travel, playerPose.yaw, now);
        playerFlinch = leans || playerFlinch;
        if (leans) hitFed(c, now);
      }
    },
    // (the bow, ranged slice 1) a shot's reply: the pieces it freed; and
    // a loose's, the speed it left at
    shot(msg) {
      for (const id of msg.pieces) Pieces.release(pieces, id);
      missileStruck(msg); // (the sound pass, slice 2: heard as a blow is, and the struck body cries)
      gunExit(flying.get(msg.arrow) || roundsShot.get(msg.arrow), msg); // (firearms, slice 1: the exit's spray)
    },
    loosed() {},
    fired() {}, // (firearms, slice 1: the speed it left at)
    thrown() {}, // (throwing, slice 1: the speed it left at)
    struck(msg) {
      const sid = Cut.answered(replies);
      if (Bout.isTest(sid)) {
        // the clone's test strike: nothing of the player's swing; what it
        // freed goes now (from where a hanging limb hung when it was sent),
        // and the blow says which way the player would fall
        const key = Bout.key(sid), snap = hingeSnaps.get(key);
        hingeSnaps.delete(key);
        if (snap && snap.length) for (const id of msg.pieces) keepLast(carryFor, id, snap);
        for (const id of msg.pieces) Pieces.release(pieces, id);
        if (testTravel) playerFlinch = Cut.flinch(msg.absorbed, testTravel, playerPose.yaw, performance.now()) || playerFlinch;
        return;
      }
      // (its stains, if its fighter's weapon takes them, and the hinges its
      // pieces leave from, even after its cut)
      const owner = Bout.ownerOf(fighters(), sid), key = sid && Bout.key(sid);
      if (owner) clashHeard(owner.id, msg, performance.now()); // (a clash of this strike's: heard now, with its momentum)
      if (owner && owner.paints) {
        const keys = Paint.stainReply(stains, key, msg.removed);
        if (keys.length) Paint.paintBlade(paint, keys);
      }
      const snap = key && hingeSnaps.get(key);
      if (key) hingeSnaps.delete(key);
      if (snap && snap.length) for (const id of msg.pieces) keepLast(carryFor, id, snap);
      // its owner's cut answered (its freed pieces leave with the reveal,
      // its swing stopped where the server says and paused); none else touched
      const now = performance.now();
      // (instant hits, slice 2: a blow felt at contact paused there; the
      // reply stops it where the server says, and pauses no more)
      const felt = owner && owner.cut && Bout.cutFor(owner, sid) && owner.cut.felt;
      if (key) {
        const pr = hitsAid.log ? predictBook.list.find((p) => p.key === key) : null;
        meshAgain(Hits.answered(predictBook, key, msg.removed, now)); // (instant hits, slice 3: nothing removed: shown again)
        if (pr && pr.done) console.log(`hits back: ${JSON.stringify({ ...pr.guess, removed: msg.removed, crushed: msg.crushed, stoppedPm: msg.stoppedPm, server: msg.momentum, absorbed: msg.absorbed })}`); // (the check's log: why)
      }
      const c = Bout.answer(fighters(), sid, msg, now, felt ? 0 : hitPauseMs);
      if (c) hitReplied(c, now);
      if (c && !c.felt && msg.stoppedPm >= 0 && hitPauseMs > 0) hitFed(c, now); // (as before: the pause is its first feedback)
      if (!c) {
        // its cut is over: what it freed goes now
        for (const id of msg.pieces) Pieces.release(pieces, id);
        return;
      }
      if (c.at) {
        const weapon = c.swing && c.swing.weapon, part = SoundEvents.strikingPart(rowOf(weapon), c.contact || (c.blunt ? "blunt" : null));
        const facts = { by: owner ? owner.id : 0, weapon, charge: c.charge, blunt: c.blunt, own: !!c.targets && c.targets.has(PLAYER), material: part && part.material, weight: gramsOf(weapon), stomp: Attack.isStomp(c.swing) }; // (the sound pass, slice 3: a stomp)
        // (its sound waits for what it did, the voxel changes around this
        // reply: blowStruck; heard at once when nothing waits for them)
        const waits = blowStruck(c, msg, facts, now);
        noiseAt("blow", c.at, Noise.blowReach(c.charge, c.blunt), 0, 1, facts, !waits && !c.felt); // (felt: heard at contact)
        if (!waits) hitFed(c, now);
        ragBlow(c, msg); // (bodies, slice 1)
        readoutBlows(msg, owner ? owner.id : 0, weapon, c.contact || (c.blunt ? "blunt" : "edged"), now); // (bodies, slice 4)
      }
      // the clone leans from the blow; the player only learns which way it
      // would fall (no hit indicator) (felt at contact: it leans already;
      // the mind still feels the blow now)
      for (const n of npcs.values()) if (c.targets.has(n.id)) {
        const leans = Cut.flinch(msg.absorbed, c.travel, n.pose.yaw, now);
        if (!c.felt) n.flinch = leans || n.flinch;
        if (leans && owner && owner.id !== n.id) Senses.struck(n.senses, c.at, n.state, now); // (it feels the blow, on that side: 3E)
        if (leans) hitFed(c, now);
      }
      if (c.targets.has(PLAYER) && !c.felt) {
        const leans = Cut.flinch(msg.absorbed, c.travel, playerPose.yaw, now);
        playerFlinch = leans || playerFlinch;
        if (leans) hitFed(c, now);
      }
    },
    tuning(msg) {
      for (const [key, value] of msg.values) tuningValues[key] = value; // (blood, slice 2: Belt.wrapMs reads them)
      for (const [key, value] of msg.values) {
        if (key.startsWith("move.")) Move.applyTuning(key.slice(5), value / 1000);
        else if (key.startsWith("cam.")) cam[key.slice(4)] = value / 1000;
        else if (key.startsWith("sight.")) {
          sight[key.slice(6)] = value / 1000;
          if (key === "sight.seen_pm") mindKnobs.seenAt = sight.seen_pm; // (L4: the clone's Senses see by the same share)
        }
        else if (key === "wall.glance_pm") Live.KNOBS.glance = Math.max(0, value / 1000); // (fix 8)
        else if (key === "strike.hit_pause_ms") hitPauseMs = Math.max(0, value / 1000);
        else if (key === "clash.give_ms") giveMs = Math.max(0, value / 1000);
        else if (key === "clash.give_mm") giveM = Math.max(0, value / 1000);
        else if (key === "strike.charge_ms") charging.chargeMs = mindKnobs.chargeMs = Math.max(1, value / 1000);
        else if (key === "strike.charge_quicken") charging.quicken = value / 1000;
        else if (key === "flail.spin_mm") flailKnobs.spinMm = Math.max(0, value / 1000);
        else if (key === "flail.spin_push") flailKnobs.push = Math.max(0, value / 1000);
        else if (key === "flail.pull") flailKnobs.pull = Math.max(0, value / 1000);
        else if (key === "flail.link_mm") flailKnobs.linkMm = Math.max(0, value / 1000);
        else if (key === "strike.thrust_cos") thrustCos = value / 1000;
        else if (key.startsWith("blood.") && key.slice(6) in bloodKnobs) bloodKnobs[key.slice(6)] = value / 1000;
        else if (key === "bleed.woozy_pm") stageKnobs.woozy = value / 1000;
        else if (key === "bleed.faint_pm") stageKnobs.faint = value / 1000;
        else if (key === "clone.evade") cloneKnobs.evade = value > 0;
        else if (key === "clone.evade_range_mm") cloneKnobs.range = Math.max(0, value / 1e6);
        else if (key === "clone.light" || key === "clone.heavy" || key === "clone.charged") mindKnobs[key.slice(6)] = Math.max(0, value / 1000);
        else if (key === "clone.pause_min_ms") mindKnobs.pauseMin = Math.max(0, value / 1000);
        else if (key === "clone.pause_max_ms") mindKnobs.pauseMax = Math.max(0, value / 1000);
        else if (key === "clone.walk_mm_s") mindKnobs.walk = Math.max(0, value / 1e6);
        else if (key === "clone.mind") mindKnobs.mind = value > 0 ? 1 : 0;
        else if (key === "clone.skill") { mindKnobs.skill = value / 1000; skillKnob = mindKnobs.skill; }
        else if (key === "clone.bold_pm") { mindKnobs.bold = value / 1000; boldKnob = mindKnobs.bold; }
        else if (key === "clone.fear_pm") mindKnobs.fear = value / 1000;
        else if (key === "clone.flee_mm") mindKnobs.fleeRun = Math.max(0, value / 1000);
        else if (key === "clone.senses") mindKnobs.senses = value > 0 ? 1 : 0;
        else if (key === "clone.show") cloneShow = value > 0;
        else if (key === "clone.react_pm") mindKnobs.react = Math.max(0, value / 1000);
        else if (key === "clone.eye_out_deg" || key === "clone.eye_in_deg") mindKnobs[key === "clone.eye_out_deg" ? "eyeOut" : "eyeIn"] = Math.max(0, value / 1000) * Math.PI / 180;
        else if (key === "clone.memory_ms") mindKnobs.memoryMs = Math.max(0, value / 1000);
        else if (key === "clone.hear_pm") mindKnobs.hear = Math.max(0, value / 1000);
        else if (key === "clone.blade") mindKnobs.blade = value > 0 ? 1 : 0; // (stage 3E-2: Blade)
        else if (key === "clone.read_pm") mindKnobs.read = Math.max(0, value / 1000);
        else if (key === "clone.guard") mindKnobs.guard = value > 0 ? 1 : 0; // (stage 3E-3: Ward)
        else if (key === "clone.parry_pm") mindKnobs.parry = Math.max(0, value / 1000);
        else if (key === "clone.pace") mindKnobs.pace = value > 0 ? 1 : 0; // (stage 3E-4: Pace)
        else if (key === "clone.run_mm_s") cloneRunSpeed = Math.max(0, value / 1e6);
        else if (key === "clone.gear") mindKnobs.gear = value > 0 ? 1 : 0; // (stage 3E-5: Gear)
        else if (key === "clone.regear_ms") regearMs = Math.max(0, value);
        else if (key === "clone.armour") mindKnobs.armour = value > 0 ? 1 : 0; // (items as matter, slice 3b: it reads the armour it faces)
        else if (key === "clone.unfit_pm") mindKnobs.unfitPm = Math.max(0, Math.min(1000, value));
        else if (key === "gear.pick_margin_pm") mindKnobs.pickMargin = Math.max(0, value) / 1000; // (fix-ups, call 1: its pick at the rack)
        else if (key === "gear.follow_ms") mindKnobs.followMs = Math.max(0, value); // (fix-ups, 4.3: the quick blow after its shove)
        else if (key === "clone.stand") mindKnobs.stand = value > 0 ? 1 : 0; // (the armour stand, slice 2: it dresses at its stand)
        else if (key.startsWith("crouch.")) Crouch.knob(crouchKnobs, key, value);
        else if (key === "dash.drop_mm") dashDropM = Math.max(0, value / 1000);
        else if (key === "push.drag_mm_s2") Move.applyTuning("PUSH_DRAG", Math.max(0.1, value / 1000)); // (solid bodies, slice 2)
        else if (key.startsWith("water.")) { if (!Grid.knob(gridKnobs, key, value) && !Dye.knob(dyeKnobs, key, value)) Water.knob(waterKnobs, key, value); } // (hazards, slice 2; bodies, slice 3: the dye's)
        else if (key.startsWith("rain.")) { if (!Grid.knob(gridKnobs, key, value)) Rain.knob(rainKnobs, key, value); } // (weather, slice 2)
        else if (key.startsWith("snow.")) { if (!Grid.knob(gridKnobs, key, value)) Snow.knob(snowKnobs, key, value); } // (weather, slice 3)
        else if (key.startsWith("gale.")) { if (!Grid.knob(gridKnobs, key, value)) Gale.knob(galeKnobs, key, value); } // (weather, slice 4)
        else if (key.startsWith("fog.")) Fog.knob(fogKnobs, key, value); // (weather, slice 5)
        else if (key.startsWith("cold.")) Cold.knob(coldKnobs, key, value); // (weather, slice 6)
        else if (key.startsWith("liquid.")) { if (key === "liquid.blood_slip_pm") bloodSlip = Math.max(0, Math.min(1, value / 1e6)); else Grid.knob(gridKnobs, key, value); } // (weather, slice 7)
        else if (key.startsWith("rag.")) Ragdoll.knob(ragKnobs, key, value); // (bodies, slice 1)
        else if (Down.knob(downKnobs, key, value)) {} // (bodies, slice 2: down.*, rise.*, roll.*, crawl.*)
        else if (Readout.knob(readoutKnobs, key, value)) {} // (bodies, slice 4: log.*, report.*)
        else if (key === "fire.reach_mm") fireKnobs.reach = Math.max(0, value / 1e6); // (hazards, slice 3)
        else if (key === "fire.thick_pm") fireKnobs.thick = Math.max(0, value / 1e6);
        else if (key === "fire.burns_at") fireKnobs.burnsAt = Math.max(0, value / 1000);
        else if (key === "mech.wheel_mrad_s" || key === "mech.swing_ms" || key === "mech.reach_mm") { // (hazards, slice 4)
          if (key === "mech.reach_mm") mechKnobs.reach = Math.max(0, value / 1e6);
          else mechKnobs[key.slice(5)] = Math.max(0, value / 1000);
          if (mech) Object.assign(mech.knobs, mechKnobs);
        }
        else if (key.startsWith("wind.")) {
          Wind.knob(windKnobs, key, value);
          mindKnobs.cloneRest = windKnobs.clone_rest; // (when the clone rests: Mind.decide)
          mindKnobs.cloneReady = windKnobs.clone_ready;
        }
        else if (key === "guard.raise_ms") raiseMs = Math.max(0, value / 1000);
        else if (Guard.knob(guardWeights, key, value)) continue;
        else if (key === "parry.back_ms") backMs = Math.max(0, value / 1000);
        else if (key === "parry.window_ms") parryWindowMs = Math.max(0, value / 1000); // (the clone's parry: Ward)
        else if (key === "parry.rest_ms") parryRestMs = Math.max(0, value / 1000);
        else if (key === "stow.move_ms") stowMs = Math.max(0, value / 1000);
        else if (key === "spawn.delay_ms") spawnDelayMs = Math.max(0, value / 1000);
      }
      Panel.update(panel, msg.values);
    },
    arms(msg) {
      // one without the weapon held now would leave nothing to swing: the
      // last good rows stay
      const held = Weapons.held(holds, PLAYER), id = held && held.weapon;
      if (!Net.usableArms(msg, id)) return logOnce("arms", new Error(`an arms message without ${id || "its weapons"} was ignored`));
      arms = { weapons: msg.weapons, attacks: msg.attacks, materials: msg.materials, bows: msg.bows || {}, throws: msg.throws || {}, guns: msg.guns || {} }; // (firearms, slice 1: guns, kept) // (materials: the hint's weight, 3D-2) (bows: the bow, ranged slice 1)
      modelsDirty = true;
      // (the weapon lab, slice 1: the ` menu's lab weapons)
      Panel.setLab(panel, Object.entries(msg.weapons).filter(([, w]) => w && w.lab).map(([id]) => id).sort());
      // (items as matter, slice 1: each item's voxels, sent on every connect)
      if (net) {
        if (DM) net.send("arrows~");
        net.send("items");
      }
    },
    error(msg) {
      // (deathmatch, slice 3: its seat gone, its page too long away: join again)
      if (DM && msg.message.startsWith("dm: join the match first")) { location.reload(); return; }
      if (msg.message.startsWith(Room.FULL)) return showFull(msg.message.slice(Room.FULL.length).trim());
      if (dollRefused(msg.message)) return; // (bodies, slice 5)
      if (bowRefused(msg.message)) return; // (the bow, ranged slice 1)
      if (throwRefused(msg.message)) return; // (throwing, slice 1)
      // a strike's refusal (`strike: …`, e.g. too soon after the last) is
      // the oldest awaiting strike's reply: no hit; that swing finishes and
      // its held changes are applied as usual. Any other error answers no
      // strike.
      // (how each is shown: Rack.errorKind; a refused swap or grip said a
      // moment over the HUD, harmless races not at all; neither answers a
      // strike)
      // (a live contact refused, the force model's slice 1: the oldest
      // sent; a brush or a pass too soon, the console only)
      // (the flail, slice 3: a head's blow refused, the same)
      if (/^(fstrike|flive):/.test(msg.message)) {
        const c = flailSent.shift(), i = c ? blowsHeard.findIndex((b) => b.cut === c) : -1;
        if (i >= 0) blowsHeard.splice(i, 1);
        return console.warn("flail blow refused:", msg.message);
      }
      if (/^live:/.test(msg.message)) {
        const c = liveSent.shift(), i = c ? blowsHeard.findIndex((b) => b.cut === c) : -1;
        if (i >= 0) blowsHeard.splice(i, 1);
        return console.warn("live contact refused:", msg.message);
      }
      const how = Rack.errorKind(msg.message);
      // (a refused swap is the oldest unanswered one's, Rack.swapRefused;
      // the clone's goes to the console only)
      const refused = /^swap:/.test(msg.message) ? Rack.swapRefused(swaps) : null; // (a put-down is not queued: Rack.swaps)
      if (refused && npcs.has(refused.owner)) {
        if (refused.owner === CLONE) loadoutNote = Clone.loadoutKept(loadoutNote, refused); // (N's note withdrawn with its refused swap)
        npcs.get(refused.owner).take = { id: null, at: performance.now() }; // (not asked again for a moment: the swap rate is the connection's)
        return console.warn("clone swap refused:", msg.message);
      }
      // (the armour stand, slice 2: a take at a stand refused, the clone's
      // when it sent one last, within Dress.ANSWER_MS: the console only)
      if (/^don:/.test(msg.message) && cb.donAt > playerDonAt && performance.now() - cb.donAt < Dress.ANSWER_MS) {
        cb.donRefused = true;
        return console.warn("clone take at its stand refused:", msg.message);
      }
      if (how === "swap") swapError = { text: msg.message, until: performance.now() + Rack.SWAP_ERROR_MS };
      if (/^grip:/.test(msg.message)) gripPending = null; // (refused: the grip held stays)
      if (/^(stow|draw):/.test(msg.message)) playerMove = null; // (refused: no move)
      // (stage 3E: a spawn refused, asked again after another delay)
      if (/^spawn:/.test(msg.message)) {
        Respawn.refused(respawn, performance.now());
        if (ladder.spawnSent) { ladder.spawnSent = false; ladder.bellAt = performance.now(); } // (the ladder: asked again after LADDER_CALL_MS)
        return console.warn("spawn refused:", msg.message);
      }
      Sheathe.refused(playerQ, msg.message, performance.now()); // (Q's next step dropped, or asked again)
      if (/^(swap|put|grip|stow|draw|use):/.test(msg.message)) return;
      if (/^(plate|caught):/.test(msg.message)) return console.debug("mechanism:", msg.message); // (hazards, slice 4)
      // (a refused guard line: that body's record down a moment; the console only)
      if (/^guard:/.test(msg.message)) {
        Guard.refused(allGuards(), msg.message, performance.now());
        return console.warn("guard refused:", msg.message);
      }
      const rid = Cut.refused(replies, msg.message), owner = Bout.ownerOf(fighters(), rid);
      // (the clone's test strike, or another fighter's, refused: nothing of
      // the player's swing)
      if (owner && owner.paints) Paint.stainRefused(stains, Bout.key(rid));
      if (rid !== null) hingeSnaps.delete(Bout.key(rid));
      if (rid !== null) meshAgain(Hits.refused(predictBook, Bout.key(rid))); // (instant hits, slice 3)
      Bout.refuse(fighters(), rid); // (its cut finishes as usual)
      if (how === "hidden") return;
      const told = Bout.refusal(rid, msg.message, PLAYER);
      if (told === "test") return console.warn("test strike refused:", msg.message); // (not the panel's business)
      // (the clone's, or the player's own sent before the browser heard it
      // had let go or could not strike: quiet)
      if (told === "quiet") return console.warn("strike refused:", msg.message);
      console.error("server:", msg.message);
      Panel.error(panel, msg.message);
    },
    close() {
      // nothing sent will be answered, and what the clone could do is
      // re-sent on the next connection
      Bout.closed(replies, fighters());
      deathsLive = false; // (the next connection's first death frame is a connect's)
      Wind.reset(playerWind); // (and both breathe whole: nothing of wind is kept)
      Wind.reset(cb.wind);
      for (const id of lungsOf.keys()) lungsOf.set(id, 1000); // (the next connection's caps say the lungs)
      cb.take = null;
      swaps.length = 0; // (nothing sent will be answered)
      liveSent.length = 0; // (nor any live contact)
      clearCloneCaps();
      clearHeld(PLAYER); // (the next connection's frames say)
      Bout.dropEarly(waiting);
      capsKnown = false; // (the next connection's first frame says)
      Pieces.disconnected(pieces);
      Blood.disconnected(blood);
      // the next connection's `stance` says where the clone is; nothing is
      // told until then
      stanceSeen = false;
      cb.state.known = false;
      reopened = true; // the next clone snapshot is the reconnect's
      // (the server lowers every guard on a connection: both told afresh)
      for (const g of allGuards()) Guard.reset(g);
    },
  };
  // The running cut that holds body `id`'s changes for the blade, or null
  // (Bout.holderOf): a body's, a cut that strikes it; a piece's, a cut that
  // named it or, a new piece (not moving yet), a cut that strikes the body
  // it came from (so a limb is never shown twice).
  function holderFor(id) {
    const rec = id >= Pieces.FIRST_LOOSE ? pieces.pieces.get(id) : null;
    return Bout.holderOf(running(), id, rec ? (rec.sim ? null : rec.origin) : undefined);
  }
  net = Net.connect(DM ? Dm.wsUrl(location, DM.who) + "&vox=1" : Room.wsUrl(location, arenaId, MEADOW ? "meadow" : TOWER ? "tower" : RANGE), handlers);
  // (deathmatch, slice 3: the modules word the player's lines for body 1)
  if (DM && !HOST) { const send = net.send; net.send = (line) => send(Dm.mine(line, PLAYER)); }
  // (slice 4: the bots' host says only its bots' lines: the ghost's
  // (worded for body 1 by the modules, or for the ghost) go nowhere, and
  // while a bot is driven only that bot's go)
  if (HOST) {
    const send = net.send;
    net.send = (line) => { const l = driving === null ? Dm.mine(line, GHOST) : line; return Dm.hostLine(l, dmBots, driving) ? send(l) : false; };
  }

  // A body's capabilities (record `rec`, its `caps` line `entry`), now: its
  // conditions and what its pose loses (Mortal.showCaps); going down is
  // heard.
  function showCaps(rec, entry) {
    const now = performance.now();
    // (its notice: shown caps from alive to dead; none shown is whole once known)
    // (not from a frame sent before R reached the server: within RESET_QUIET_MS of it)
    const was = capsKnown ? (rec.caps ? rec.caps.caps : WHOLE_CAPS) : null, id = rec.id;
    const died = now - resetAt >= RESET_QUIET_MS && Mortal.died(was, entry.caps);
    if (npcs.has(id) && died) npcs.get(id).deadAt = now;
    const awake = rec.aware; // (as it was before this line: a death's voice)
    rec.caps = entry;
    // (the sound pass, slice 6: waking from unconsciousness, a gasp)
    if (was !== null && !rec.settle && SoundEvents.fallCause(was) === "unconscious" && !["unconscious", "dead"].includes(SoundEvents.fallCause(entry.caps)) && rec.pose.pos) {
      noiseAt("breath", [rec.pose.pos[0], rec.pose.pos[1] + 0.3, rec.pose.pos[2]], undefined, id, 1, { effort: "gasp", ...speakerOfBody(id) });
    }
    const r = Mortal.showCaps(rec.pose, rec.limpAt, entry, now);
    rec.aware = r.aware;
    // (the sound project, slice 4: alive again, its next death is voiced;
    // a death heard by its voice, once, from the dying body)
    if (!rec.pose.dead) deathVoiced.delete(id);
    else if (died && !rec.settle) awaitDeath(id, awake, now);
    if (r.fell) {
      rec.downAt = now;
      // (a connect's posture is not a fall) (the sound pass, slice 4: the
      // clone hears it now; it is heard as the body meets the floor)
      if (!rec.settle) {
        noiseAt("fall", rec.pose.pos, undefined, id, 1, undefined, false);
        fallsHeard.set(id, { facts: fallFacts(entry.caps), t: now });
      }
    }
  }
  // The broken bones, now: each body's hinges are remade with its voxels.
  function showBreaks(list) {
    try { bonesHeard(breaks, list); } catch { /* (the sound pass, slice 4: ribs and skulls cracking; heard, never stops the game) */ }
    breaks = list;
    ribsShown();
    meshAid.breaks++;
    for (const [id, m] of mortals) {
      // (performance pass, slice 5: only a body whose fully broken
      // segments changed is remade: its hinges come from them and its voxels)
      if (!meshAid.whole && JSON.stringify(Rig.breaksOf(list, id)) === JSON.stringify(m.brk.list)) continue;
      Rig.setBreaks(m.brk, list, id);
      const set = sets.get(id);
      if (set) set.dirty = true;
    }
  }
  // (fix-ups, call 5) each fighter's broken ribs (the torso's breaks, as
  // shown) slow its wind's return (Wind.setRibs)
  function ribsShown() {
    for (const id of bodyIds()) {
      const w = windOf(id);
      if (w) Wind.setRibs(w, breaks.filter((b) => b.body === id && b.part === 2 && (b.level | 0) >= 2).length);
    }
  }
  // Body `body`'s caps line `entry`, shown now: the player's also say
  // which hands grasp and whether it is locked (playerCaps).
  function applyCaps(body, entry) {
    // (its lungs set its store's capacity: Wind.setLungs)
    const w = windOf(body);
    if (w) {
      lungsOf.set(body, entry.lungsPm ?? 1000);
      setLungsOf(body); // (blood, slice 1: lowered while woozy)
    }
    if (body === PLAYER) {
      playerCaps = entry.caps;
      fp.grasp.right = !!((entry.caps >> GRASP_RIGHT) & 1);
      fp.grasp.left = ((entry.caps >> GRASP_LEFT) & 1) === 1;
    }
    showCaps(mortals.get(body), entry);
  }
  // What waited for cut `done`, now that it is revealed (Bout.release): the
  // capabilities, eyes and hands of the bodies no running cut still
  // strikes, and, once no cut runs, the breaks and wounds.
  function releaseHeld(done) {
    const cuts = running(), out = Bout.release(waiting, cuts, done);
    for (const [body, entry] of out.caps) applyCaps(body, entry);
    Sight.release(sightState, out.eyes);
    if (out.breaks) showBreaks(out.breaks);
    holds = Bout.revealHolds(holdsWait, Bout.heldBodies(cuts)).shown;
    if (out.wounds) Blood.wounds(blood, out.wounds, performance.now());
  }
  // Body `body` made anew (its snapshot, the socket closed): its held caps
  // and eye row are forgotten (its next frames say), its hands shown as the
  // server last said (R replaces them after), and the held wounds shown
  // unless a cut still strikes the other body (Bout.clearBody).
  function clearHeld(body) {
    const r = Bout.clearBody(waiting, running(), body);
    holds = Bout.revealHolds(holdsWait, r.still).shown;
    if (r.wounds) Blood.wounds(blood, r.wounds, performance.now());
  }
  // Back to a whole clone (a reset): the server's caps confirm it.
  function clearCloneCaps() {
    clearHeld(cb.id); // (deathmatch, slice 4: the npc driven now's, the clone's in the duel)
    clearCaps(cb.rec);
  }
  // A body's pose back to whole (record `rec`): its caps, limp parts,
  // stand, down and dead forgotten.
  function clearCaps(rec) {
    const s = rec.pose;
    rec.caps = null;
    s.limp = 0;
    s.stand[0] = s.stand[1] = true;
    s.down = s.dead = false;
    s.downFor = 0;
    rec.aware = true;
  }

  // Held changes (each marked with its `body`, the clone's when unmarked),
  // applied to their bodies.
  function applyHeld(changes) {
    const by = new Map();
    for (const c of changes) {
      // (instant hits, slice 3: a predicted removal is hidden from the mesh only)
      if (c.predicted) { if (Hits.show(predictBook, c, performance.now())) meshAgain([c.body]); continue; }
      const id = c.body === undefined ? CLONE : c.body;
      if (!by.has(id)) by.set(id, []);
      by.get(id).push(c);
    }
    for (const [id, list] of by) applyChanges(id, list);
  }

  function applyChanges(body, changes) {
    const set = sets.get(body);
    if (!set) return;
    if (npcs.has(body) && changes.length) npcs.get(body).hitAt = performance.now(); // (blood, slice 2: a blow ends its wrap)
    // (and the player's, as the server ends it: its ring stops, no wrap-done sent)
    if (body === PLAYER && changes.length && wrapState.since !== null) wrapState.since = null;
    for (const c of changes) {
      if (c.removed) {
        Voxels.remove(set, c.part, c.x, c.y, c.z);
        Paint.removed(paint, body, c.part, c.x, c.y, c.z);
      } else {
        Voxels.put(set, c.part, c.x, c.y, c.z, c.tissue, c.state, null, c.mark);
        Paint.added(paint, body, c.part, c.x, c.y, c.z, Pieces.FIRST_LOOSE);
      }
    }
    if (predictBook.hidden.has(body)) Hits.applied(predictBook, body, changes); // (slice 3: a hidden voxel now as the server has it)
  }

  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // to [−π, π]
  const toward = (x, target, step) => x + clamp(target - x, -step, step);

  // Fills the player's pose state for this frame.
  function posePlayer(pos, dt, t) {
    const s = playerPose;
    if (fp.locked) {
      // (locked: the body lies as it fell, the camera looks about)
      s.look.yaw = s.look.pitch = 0;
    } else if (Input.over(input)) {
      // overhead: the look leads toward the cursor, the body follows turn-limited
      s.yaw = Overhead.turn(s.yaw, overAim.yaw, cam, dt);
      s.look.yaw = wrap(overAim.yaw - s.yaw);
      s.look.pitch = 0;
      s.look.waist = cam.over_waist;
    } else if (!input.third) {
      s.look.waist = undefined;
      s.yaw = input.yaw;
      s.look.yaw = 0;
      s.look.pitch = 0;
    } else {
      s.look.waist = undefined;
      const d = wrap(input.yaw - s.yaw);
      s.yaw = wrap(s.yaw + Math.sign(d) * Math.min(Math.abs(d), dt * Math.min(TURN_MAX, TURN_EASE * Math.abs(d))));
      s.look.yaw = wrap(input.yaw - s.yaw);
      s.look.pitch = input.pitch;
    }
    const v = player.v, speed = Math.hypot(v[0], v[2]);
    s.pos = pos;
    s.speed = speed;
    s.stride = stride;
    s.t = t;
    s.vy = v[1];
    s.air = toward(s.air, player.ground ? 0 : 1, AIR_RAMP * dt);
    s.boost = toward(s.boost, player.boost ? 1 : 0, BOOST_RAMP * dt);
    if (speed > 0.1) {
      // velocity in the body frame: +x the body's left, +z its front
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      s.travel[0] = (-cy * v[0] + sy * v[2]) / speed;
      s.travel[1] = (-sy * v[0] - cy * v[2]) / speed;
    }
    return s;
  }

  // Each weapon's voxel body, from its row: drawn on its own (no anatomy
  // origins, no skinning), every voxel on bone 0; the same model in the
  // player's hand, the clone's and on the floor (uploaded when drawn,
  // showWeapon).
  function buildModels() {
    if (voxelMm === null) return;
    modelsDirty = false;
    models.clear();
    itemShown.clear();
    const metres = voxelMm / 1000;
    const setOf = (cells) => {
      const set = Voxels.create();
      for (const v of cells) Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
      return set;
    };
    rackModels = { bar: setOf(Rack.bar(voxelMm)), bar3: setOf(Rack.bar(voxelMm, true)), gloves: setOf(Rack.gloves(voxelMm)), pair: setOf(Weapons.gloves(voxelMm)) };
    Rack.barMatrix(voxelMm, rackBarAt);
    Rack.barMatrix(voxelMm, rackBarAt2, 1); // (the clone's rack, on the +z wall: stage 3E-5)
    Rack.barMatrix(voxelMm, rackBarAt3, 0, 1); // (each rack's second row)
    Rack.barMatrix(voxelMm, rackBarAt4, 1, 1);
    Rack.barMatrix(voxelMm, rackBarAt5, 0, 2); // (weapons, batch 2: each rack's third row)
    Rack.barMatrix(voxelMm, rackBarAt6, 1, 2);
    {
      // (blood, slice 2: a bandage roll, the browser's own model: the server
      // has no weapon row for it)
      const cells = Belt.model(), set = Voxels.create(), points = [];
      for (const v of cells) {
        Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
        points.push(v.x * metres, v.y * metres, v.z * metres);
      }
      models.set(Belt.ROLL, { cells, set, points: Float32Array.from(points) });
      // (the gun range, slice 2: the magazines, the browser's own models:
      // a steel box, longer for the rifle's and the carbine's, with a
      // brass round showing at its lips)
      for (const [name, tall, wide] of [["pistol-mag", 5, 1], ["rifle-mag", 8, 2], ["carbine-mag", 9, 2]]) {
        // (in an olive pouch to two thirds of its height, the steel and the
        // round's brass above it, so it shows against black power armour)
        const mc = [], ms = Voxels.create(), mp = [], STEEL = [70, 72, 78], BRASS = [196, 150, 70], OLIVE = [96, 100, 62], pouch = Math.ceil((tall * 2) / 3);
        for (let y = 0; y < tall; y++) for (let x = -1; x <= wide; x++) for (let z = 0; z < 3; z++) {
          const inPouch = y < pouch, rim = x < 0 || x >= wide || z === 2;
          if (!inPouch && rim) continue;
          const rgb = inPouch ? OLIVE.map((c) => c - (y === pouch - 1 ? 0 : 10)) : y === tall - 1 && z === 0 ? BRASS : STEEL.map((c) => c + (x + z) * 6);
          mc.push({ part: 0, x, y: y - tall + 2, z: z - 1, rgb });
        }
        for (const v of mc) { Voxels.put(ms, v.part, v.x, v.y, v.z, 0, 0, v.rgb); mp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(name, { cells: mc, set: ms, points: Float32Array.from(mp) });
      }
      // (crippling, round 2: a hand grenade, the browser's own model: an
      // olive egg about 6 cm across, a steel spoon and ring at its top)
      {
        const fc = [], fs = Voxels.create(), fpts = [], OLIVE = [84, 92, 52], STEEL = [150, 152, 158];
        const R = Math.max(1, Math.round(0.03 / metres)), H = Math.round(0.045 / metres);
        for (let x = -R; x <= R; x++) for (let y = -H; y <= H; y++) for (let z = -R; z <= R; z++) {
          if ((x * x) / (R * R + 0.5) + (y * y) / (H * H + 0.5) + (z * z) / (R * R + 0.5) > 1) continue;
          fc.push({ part: 0, x, y, z, rgb: OLIVE.map((c) => c - ((x + y + z) & 1) * 10) });
        }
        for (let y = H + 1; y <= H + 2; y++) fc.push({ part: 0, x: 0, y, z: 0, rgb: STEEL });
        fc.push({ part: 0, x: 1, y: H, z: 0, rgb: STEEL }, { part: 0, x: R, y: H - 1, z: 0, rgb: STEEL });
        for (const v of fc) { Voxels.put(fs, v.part, v.x, v.y, v.z, 0, 0, v.rgb); fpts.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(FRAG, { cells: fc, set: fs, points: Float32Array.from(fpts) });
      }
      // (Shellshock: an ammo box lying about the yard, the browser's own
      // model: an olive steel can about 30 cm long, a pale band round it and
      // a carry handle on its lid, big enough to spot across the court)
      {
        const ac = [], as = Voxels.create(), ap = [], OLIVE = [92, 98, 58], DARK = [70, 74, 44], BAND = [214, 196, 120], STEEL = [80, 82, 86];
        const L = Math.round(0.15 / metres), W = Math.round(0.07 / metres), H = Math.round(0.18 / metres);
        for (let x = -L; x < L; x++) for (let y = 0; y < H; y++) for (let z = -W; z < W; z++) {
          const edge = (x === -L || x === L - 1) + (z === -W || z === W - 1) + (y === 0 || y === H - 1) >= 2;
          const rgb = edge ? DARK : Math.abs(x) <= 1 ? BAND : OLIVE;
          ac.push({ part: 0, x, y, z, rgb });
        }
        for (let x = -3; x <= 3; x++) ac.push({ part: 0, x, y: H + (Math.abs(x) < 3 ? 1 : 0), z: 0, rgb: STEEL });
        for (const v of ac) { Voxels.put(as, v.part, v.x, v.y, v.z, 0, 0, v.rgb); ap.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(Rack.AMMO_BOX, { cells: ac, set: as, points: Float32Array.from(ap) });
      }
      // (the gun range's racks: the revolver's speedloader, a black ring of
      // six brass rounds about a knurled knob, about 4 cm across)
      {
        const sc = [], ss = Voxels.create(), sp = [], BLACK = [40, 40, 44], BRASS = [196, 150, 70], KNOB = [90, 92, 98];
        for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
          const centre = x === 0 && z === 0;
          sc.push({ part: 0, x, y: 0, z, rgb: centre ? KNOB : BRASS }, { part: 0, x, y: -1, z, rgb: BLACK });
          if (centre) sc.push({ part: 0, x, y: 1, z, rgb: KNOB });
        }
        for (const v of sc) { Voxels.put(ss, v.part, v.x, v.y, v.z, 0, 0, v.rgb); sp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set("speedloader", { cells: sc, set: ss, points: Float32Array.from(sp) });
      }
      // (inventory, slice 2: the quiver, a leather tube, the browser's own
      // model: about 9 cm across and 50 cm long at 20 mm voxels)
      {
        const qc = [], qs = Voxels.create(), qp = [], LEATHER = [112, 74, 44], DARK = [86, 56, 34];
        for (let y = 0; y < Math.round(0.5 / metres); y++) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
          if (Math.abs(x) + Math.abs(z) > 3 || (Math.abs(x) < 2 && Math.abs(z) < 2 && y > 0)) continue;
          qc.push({ part: 0, x, y, z, rgb: y % 8 === 0 ? DARK : LEATHER });
        }
        for (const v of qc) { Voxels.put(qs, v.part, v.x, v.y, v.z, 0, 0, v.rgb); qp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(QUIVER_ITEM, { cells: qc, set: qs, points: Float32Array.from(qp) });
      }
      // (inventory, slice 3: the pack, a canvas sack about 30 × 40 × 14 cm
      // with a flap and two straps)
      {
        const pc = [], ps = Voxels.create(), pp = [], CANVAS = [120, 104, 70], FLAP = [96, 82, 54], STRAP = [70, 50, 32];
        for (let y = 0; y < 20; y++) for (let x = -7; x <= 7; x++) for (let z = -3; z <= 3; z++) {
          const shell = Math.abs(x) === 7 || Math.abs(z) === 3 || y === 0 || y === 19;
          if (!shell || (Math.abs(x) === 7 && Math.abs(z) === 3)) continue;
          const rgb = z === 3 && (x === -4 || x === 4) ? STRAP : y >= 14 && z <= -2 ? FLAP : CANVAS;
          pc.push({ part: 0, x, y, z, rgb });
        }
        for (const v of pc) { Voxels.put(ps, v.part, v.x, v.y, v.z, 0, 0, v.rgb); pp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(PACK_ITEM, { cells: pc, set: ps, points: Float32Array.from(pp) });
      }
      // (inventory, the carried slots: the rucksack, a bigger leather sack,
      // about 38 × 54 × 20 cm, a bedroll on top; and the errand's parcel,
      // Talk.parcelCells)
      {
        const rc = [], rs = Voxels.create(), rp = [], LEATHER = [92, 72, 50], DARK = [64, 48, 34], ROLL = [128, 116, 92], BUCKLE = [176, 150, 90];
        for (let y = 0; y < 27; y++) for (let x = -9; x <= 9; x++) for (let z = -5; z <= 5; z++) {
          const shell = Math.abs(x) === 9 || Math.abs(z) === 5 || y === 0 || y === 26;
          if (!shell || (Math.abs(x) === 9 && Math.abs(z) === 5)) continue;
          const rgb = z === 5 && (x === -5 || x === 5) ? (y === 12 ? BUCKLE : DARK) : y >= 19 && z <= -4 ? DARK : y % 9 === 0 ? DARK : LEATHER;
          rc.push({ part: 0, x, y, z, rgb });
        }
        for (let x = -10; x <= 10; x++) for (let a = 0; a < 12; a++) { const t = (a / 12) * Math.PI * 2; rc.push({ part: 0, x, y: 29 + Math.round(Math.sin(t) * 2.5), z: Math.round(Math.cos(t) * 2.5), rgb: x % 5 === 0 ? DARK : ROLL }); }
        for (const v of rc) { Voxels.put(rs, v.part, v.x, v.y, v.z, 0, 0, v.rgb); rp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(RUCKSACK_ITEM, { cells: rc, set: rs, points: Float32Array.from(rp) });
        const kc = Talk.parcelCells(metres * 1000), ks = Voxels.create(), kp = [];
        for (const v of kc) { Voxels.put(ks, v.part, v.x, v.y, v.z, 0, 0, v.rgb); kp.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(PARCEL_ITEM, { cells: kc, set: ks, points: Float32Array.from(kp) });
      }
      // (slice 4: spilled intestines, the browser's own model too)
      const sc = Organs.spillModel(), ss = Voxels.create(), sp = [];
      for (const v of sc) { Voxels.put(ss, v.part, v.x, v.y, v.z, 0, 0, v.rgb); sp.push(v.x * metres, v.y * metres, v.z * metres); }
      models.set(SPILL, { cells: sc, set: ss, points: Float32Array.from(sp) });
      // (expressive gibs: a stump's strands, a brain spilling)
      for (const [name, cells] of [[STRANDS, Organs.strandsModel()], [BRAIN, Organs.brainModel()]]) {
        const set = Voxels.create(), pts = [];
        for (const v of cells) { Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb); pts.push(v.x * metres, v.y * metres, v.z * metres); }
        models.set(name, { cells, set, points: Float32Array.from(pts) });
      }
    }
    for (const [id, weapon] of Object.entries(arms.weapons)) {
      if (id === Weapons.BARE) continue; // (never an item, never drawn: nothing to show, paint or drop)
      try {
        const cells = Weapons.model(weapon, voxelMm, id), set = Voxels.create(), points = [];
        for (const v of cells) {
          Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
          points.push(v.x * metres, v.y * metres, v.z * metres);
        }
        models.set(id, { cells, set, points: Float32Array.from(points) });
      } catch (e) {
        logOnce(`weapon ${id}`, e);
      }
    }
  }

  // Shows weapon `weaponId`'s model as body `id` (uploaded when it was not
  // already); whether it can be drawn (it has a model with voxels). With
  // `wear`, it wears the kept stains of `kept` (an item, Paint.wearWeapon:
  // on the rack, or put down by the player; none when not given).
  function showWeapon(id, weaponId, wear, kept = null) {
    const model = weaponId ? models.get(weaponId) : null;
    if (!model || !model.cells.length) return false;
    if (itemShown.get(id) === weaponId) return true;
    try {
      if (wear) Paint.wearWeapon(paint, id, kept);
      showModel(id, model.set);
      itemShown.set(id, weaponId);
      return true;
    } catch (e) {
      logOnce(`weapon ${weaponId}`, e);
      return false;
    }
  }

  // (items as matter, slice 1) Item `item`'s drawn model from the server's
  // voxels, moved `rows` along its length (a grip's shape row, the
  // one-handed spear's: modelRows): { ver, cells, set, points (its voxel
  // centres, metres, Pieces.setShape) }, or null while its voxels have not
  // come.
  function itemModel(item, rows = 0) {
    const known = item === null || item === undefined ? null : itemCells.get(item);
    if (!known) return null;
    const key = `${item}:${rows}`, had = itemModels.get(key);
    if (had && had.ver === known.ver) return had;
    const metres = (voxelMm || 25) / 1000, set = Voxels.create(), points = [], cells = [];
    // (bodies, slice 5: an armour piece's cells are its parts', in each
    // part's own frame: lying loose it is drawn as worn, the parts at
    // their rest-pose origins, about its middle)
    const parted = !!origins && known.cells.some((v) => v.part);
    const at = (v) => (parted ? [0, 1, 2].map((k) => (origins[v.part] || [0, 0, 0])[k] + [v.x, v.y, v.z][k]) : [v.x, v.y, v.z]);
    const mid = [0, 0, 0];
    if (parted && known.cells.length) {
      for (const v of known.cells) at(v).forEach((x, k) => (mid[k] += x));
      for (let k = 0; k < 3; k++) mid[k] = Math.round(mid[k] / known.cells.length);
    }
    for (const v of known.cells) {
      const p = at(v), x = p[0] - mid[0], y = p[1] - mid[1] + rows, z = p[2] - mid[2];
      cells.push({ part: 0, x, y, z, rgb: v.rgb });
      Voxels.put(set, 0, x, y, z, 0, 0, v.rgb);
      points.push(x * metres, y * metres, z * metres);
    }
    const m = { ver: known.ver, cells, set, points: Float32Array.from(points) };
    itemModels.set(key, m);
    return m;
  }
  // Shows item `item` as body `id`, from its voxels as the server holds
  // them, moved `rows` along it (drawn with its grip's shape row); while
  // they have not come, its weapon's model (`weaponId`, the shape row's).
  // With `wear`, it wears the item's kept stains (Paint.wearWeapon: kept
  // per item). Whether it can be drawn.
  function showItem(id, item, weaponId, rows, wear) {
    const own = itemModel(item, rows || 0);
    if (!own) return showWeapon(id, weaponId, wear, item);
    if (!own.cells.length) return false;
    const key = `item:${item}:${rows || 0}:${own.ver}`;
    if (itemShown.get(id) === key) return true;
    try {
      if (wear) Paint.wearWeapon(paint, id, item);
      showModel(id, own.set);
      itemShown.set(id, key);
      return true;
    } catch (e) {
      logOnce(`item ${item}`, e);
      return false;
    }
  }

  // The swing variant a `kind` click ("light" when not given) would make
  // now, from the movement keys and state, for the held weapon's style in
  // its grip (the spear thrusts, in one hand or two; a blade in two hands
  // cleaves on a grounded heavy; holding nothing, the fists' punches).
  // In overhead the keys are screen directions, read in the body's frame.
  // `hand` (3D-1): the swing of that hand's button (swingOf); absent, as before.
  function currentVariant(kind = "light", hand) {
    const axis = (pos, neg) => (input.held.has(pos) ? 1 : 0) - (input.held.has(neg) ? 1 : 0);
    let fwd = axis("KeyW", "KeyS"), side = axis("KeyD", "KeyA");
    if (Input.over(input)) ({ fwd, side } = lastAxes = Overhead.snapAxes(Overhead.axes(fwd, side, playerPose.yaw), lastAxes));
    return Attack.variant({
      fwd, side, ground: player.ground, crouch: playerCrouch.drop > 0, // (crouched: the finishing blow)
      down: downOf(PLAYER).state === Down.DOWN, // (slice 2: lying, the ground blow)
      boost: player.boost ? 0 : player.t - player.boostAt - Move.C.BOOST_MS,
    }, gripStyle(hand ? heldOf(swingOf(PLAYER, kind, hand, graspNow())) : Weapons.swingFor(arms, holds, PLAYER, kind)), kind); // (holding nothing: the bare fist's)
  }
  // What a press of `hand`'s button ("left" | "right"; undefined: as before
  // the buttons were hands) would swing for body `id` now, `kind` (3D-1):
  // { held (Weapons.swingFor's for that hand: its item, a weapon in two
  // hands from either button, the bare fist when it is empty; `paired` set
  // when the body holds two items, Weapons.pair), grasp (the hands it may
  // use) }, or null (that hand cannot, or no rows). The gloves (call 12)
  // keep their own swing and punch with the pressed hand's glove: `grasp`
  // is that hand's alone (Attack.fistHand).
  function swingOf(id, kind, hand, grasp) {
    return Weapons.pressed(arms, holds, id, kind, hand, grasp);
  }
  const heldOf = (o) => (o ? o.held : null);
  // The style (Attack.style) of what Weapons.swingFor answered (`h`, or
  // null: no style), in its grip.
  const gripStyle = (h) => (h ? Attack.style(h.row, h.grip) : null);
  // The weapon row body `body` holds (null: none, or no row for it); the
  // hand it holds it in is Weapons.held's.
  function heldRow(body) {
    const held = Weapons.held(holds, body);
    return (held && arms.weapons[held.weapon]) || null;
  }
  // What `body` carries now, in its grip (null: holding nothing, or no
  // row for it): { held (Weapons.held's), row (the grip's shape row: the
  // one-handed spear's `spear-1h`, else the weapon's own), grip (1 or 2),
  // hand, model (the id of `row`, whose model is drawn), second (how the
  // left hand takes it: Hands.secondHand; null in one hand) }.
  // With `hand` (3D-1), what that hand carries (Weapons.heldIn: a weapon in
  // both hands for either), in the same shape.
  function carriedBy(body, hand) {
    let held = Weapons.held(holds, body);
    if (hand) {
      const e = Weapons.heldIn(holds, body, hand, arms);
      held = e ? { id: e.item, weapon: e.weapon, hands: e.grip, hand: e.hand } : null;
    }
    const own = held && arms.weapons[held.weapon];
    if (!own) return null;
    const h = hand ? Weapons.swingFor(arms, holds, body, "light", held.hand) : Weapons.swingFor(arms, holds, body, "light");
    const row = h && !h.bare ? h.row : own, grip = held.hands;
    const shape = `${held.weapon}-${grip}h`;
    return { held, row, grip, hand: held.hand, model: row !== own && arms.weapons[shape] === row ? shape : held.weapon, second: held.hands === 2 ? Hands.secondHand(Attack.style(row, grip)) : null };
  }
  // Whether the player's left arm can hold a shaft: it grasps (its caps),
  // and its arm and hand are not limp or lost.
  function playerLeftHand() {
    return fp.grasp.left;
  }

  // A press's swing, held until its button is let go (or null: none when
  // the hand that holds the weapon cannot grasp, or, holding nothing, no
  // hand can), with the held weapon's attack row (the bare fist's holding
  // nothing); which one comes from the movement keys and state, aimed with
  // the camera's pitch, swung in the hand that holds it (`held.hand`). It
  // keeps its weapon (`weapon` the id, `row` its row) and hand for its
  // whole run. Fighter `f`'s (the player's: its keys and aim).
  // The press is { hand, kind } (3D-1): the swing of what that hand holds
  // (swingOf; none, silently, when that hand cannot).
  function makeSwing(f, press, now) {
    if (retchingNow(f.id, now)) return null; // (blood, slice 4: retching, no blow)
    if (gripPending) return null; // (a grip asked for: not in the grip going away; Hands.gripSettled)
    const kind = press.kind, o = swingOf(f.id, kind, press.hand, f.grasp), held = heldOf(o), grasp = o && o.grasp;
    // (the fists punch with a fist that grasps: the kind's with both, else
    // the one left; a crumpled body swings nothing)
    // (checked before the variant is read, which keeps overhead's snapped axes)
    // (fix-ups, call 2: crouched on the ground, the fists stomp, whatever
    // the hands grasp: Attack.variant's rule, read without the keys)
    const stomping = !!held && gripStyle(held) === "fists" && player.ground && playerCrouch.drop > 0 && downOf(f.id).state !== Down.DOWN;
    if (!held || f.crumpled || !Attack.canSwing(held.row, kind, grasp, held.hand, held.grip, stomping ? "stomp" : undefined)) return null;
    // (slice 2: what its posture allows, the server's table: down, a light
    // ground blow only; rolling, crawling or rising, none)
    if (!Down.allows(downOf(f.id).state, kind === "heavy" ? "heavy" : "swing")) return null;
    // (tired, its windup is slower: Wind.tired, R6; the pressed hand's swing)
    const s = Bout.begin(f, Pain.tired(Wind.tired(Water.slowed(held, swingDrag(player.p, now)), windStrength(f.id, now), windKnobs), Pain.wear(painState, f.id, now, painKnobs()), painKnobs()), kind, currentVariant(kind, press.hand), now, charging, aimState(), rig, grasp);
    if (!s) return null;
    // (the model it stains, Paint: the item swung, none for a bare fist)
    const c = held.bare ? null : wears(f.id) ? carriedBy(f.id) : carriedBy(f.id, held.hand);
    s.model = c ? c.model : held.weapon;
    s.item = held.item;
    return s;
  }
  // A swing the clone's order begins (Bout.begin; null: none can): what it
  // holds (holding nothing, the bare fist), the plain standing variant of
  // its style, aimed at the order's height above its feet (crouching, that
  // height plus the drop it crouches to: Crouch.aimHeight).
  // (in the order's hand, `order.hand`: its weapon hand, 3D-1; the
  // gloves and bare hands as before)
  // (slice 4) The swing an order `a` ({ kind, hand, move }) of the clone's
  // would be, for its pace to cost it (Wind.swingCost): { style, variant,
  // windPm } as cloneSwing would begin it, or null.
  function cloneOrderSwing(a) {
    const o = a && swingOf(cb.id, a.kind, cloneHandFor(a.hand), cb.f.grasp), held = heldOf(o);
    if (!held) return null;
    const mv = a.move || { fwd: 0, side: 0 }, style = Attack.style(held.row, held.grip);
    return { style, variant: Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: cb.aimDrop > 0, down: downOf(cb.id).state === Down.DOWN }, style, a.kind), windPm: held.def && held.def.wind_pm };
  }
  function cloneSwing(kind, now) {
    const order = cb.f.order, o = order && swingOf(cb.id, kind, cloneHandFor(order.hand), cb.f.grasp), held = heldOf(o);
    if (!held) return null;
    if (!Down.allows(downOf(cb.id).state, kind === "heavy" ? "heavy" : "swing")) return null; // (slice 2: its posture's, as the player's)
    // (stage 3E-2: the blade's chosen movement gives its variant, `order.move`; else the plain standing one)
    const mv = order.move || { fwd: 0, side: 0 };
    // (crouched, over a downed player: the finishing blow, the
    // body sunk further into it, Crouch.dropFor)
    const variant = Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: cb.aimDrop > 0, down: downOf(cb.id).state === Down.DOWN }, Attack.style(held.row, held.grip), kind);
    const s = Bout.begin(cb.f, Pain.tired(Wind.tired(Water.slowed(held, swingDrag(cb.state.pos, now)), windStrength(cb.id, now), windKnobs), Pain.wear(painState, cb.id, now, painKnobs()), painKnobs()), kind, variant, now, charging, { height: Crouch.aimHeight(order.height + cloneAimShake(now), cb.aimDrop > 0 ? Crouch.dropFor(variant, cb.aimDrop) : 0), feet: cb.pose.pos[1] }, rig, o.grasp);
    if (s) {
      const c = held.bare ? null : wears(cb.id) ? carriedBy(cb.id) : carriedBy(cb.id, held.hand);
      s.model = c ? c.model : held.weapon;
      s.item = held.item;
    }
    return s;
  }
  // The hand the clone's swing is asked of (`hand`: an order's): only while
  // it holds a weapon that is not the gloves (Clone.weapon's hand when not
  // given); else none, its swing as before the buttons were hands.
  function cloneHandFor(hand) { return Clone.handFor(holds, arms, wears(cb.id), hand, cb.id); }
  // The item Q acts on (3D-1 call 17), as Weapons.held has it: the right
  // hand's when its weapon has two grips, else the left's when its has,
  // else what Weapons.held says (the server's `grip` chooses the same; with
  // the other hand full it refuses, shown on the swap line). With
  // `pending` (a grip asked for), the hand that holds its item.
  function gripHeld(pending) {
    return Weapons.gripTarget(arms, holds, PLAYER, pending);
  }
  // Which of the player's hands grasp now (its caps): { left, right }.
  const graspNow = () => ({ left: fp.grasp.left, right: fp.grasp.right });

  // Fighter `f`'s cut is over: what it holds is applied, the pieces it
  // freed start moving, and what of the body it struck waited is shown.
  function finishCut(f) {
    const done = f.cut;
    applyHeld(Cut.flush(done.q));
    for (const id of Cut.freed(done.q)) Pieces.release(pieces, id);
    f.cut = null;
    releaseHeld(done);
  }

  // A swing of fighter `f` has begun: it gets its number and its cut (the
  // last swing's leftovers applied first).
  function beginCut(f, s) {
    s.id = ++f.seq;
    f.lastSwing = s; // (its hand, for a parry that comes after its cut: Bout.parriedHand)
    if (f.cut) finishCut(f);
    f.cut = {
      swing: s, q: Cut.pending(), activeEnd: Infinity, prevBlade: null, prevU: 0, sentAt: null, replyAt: null, uAt: 0, uEnd: 1, travel: null,
      targets: new Set(), pending: false, by: f.id, other: f.other,
    };
  }

  // This frame of fighter `f`'s swing (Attack.step) by `inp` (Attack.step's
  // input: the player's keys, `playerInput`; the clone's order, Bout.input),
  // a press's swing made by `begin(kind)`: presses, early presses held
  // through the end of a swing, holding, letting go and cancels. A held
  // swing cancelled ends unstruck, and so does its cut (nothing was sent,
  // nothing is held). A swing begun is heard (`f.heard`, from its hand).
  function stepSwing(f, now, inp, begin) {
    const out = Attack.step({ swing: f.swing, early: f.early }, inp, now, begin);
    f.swing = out.swing;
    f.early = out.early;
    // (deeper cuts, slice 6: let go, a swing fits its foe's range, Bout.fit;
    // slice 6b: too near for the waist alone, the body plants and steps
    // back, Bout.fitPlan, stepBackFrame)
    if (f.swing && !f.swing.held && f.swing.fit === undefined) {
      const k = Bout.fitKnobs(tuningValues), b = stepBodyOf(f);
      const plan = Bout.fitPlan(rig, f, foeOf(f), f.swing, now, k, !!b && b.ground);
      Attack.fit(f.swing, plan.shift);
      f.stepBack = plan.plant && b ? { swing: f.swing, m: plan.step, away: plan.away, at: now + k.stepDelayMs, planted: false, given: false } : null;
    }
    stepBackFrame(f, now);
    if (out.dropped && f.cut && f.cut.swing === out.dropped) finishCut(f);
    if (out.begun) {
      beginCut(f, out.begun);
      f.heard = true;
    }
  }
  // (slice 6b) The walker fighter `f`'s body moves by: { walker (Move's
  // state for the player, Nav's for the clone and the bots), state (the
  // clone's or a bot's Clone state), ground }; null for none.
  function stepBodyOf(f) {
    if (f === fp) return { walker: player, state: null, ground: !!player.ground };
    const n = npcs.get(f.id);
    return n && !n.puppet && n.walker ? { walker: n.walker, state: n.state, ground: !n.walker.air } : null;
  }
  // (slice 6b) This frame of fighter `f`'s step back (f.stepBack, set when
  // its swing is let go): at once its feet plant (its own speed toward the
  // foe is dropped; the player's forward key and the mind's goal are held
  // while it lasts: stepPlanted); from `at` (swing.step_delay_ms on) a
  // push back of `m` metres given to the walker (Move.shove: carried by the
  // normal movement, Move.step's or Nav.stepBody's, walls and edges and
  // all; it slows at push.drag on the feet's grip). It ends with the
  // swing's blow.
  function stepBackFrame(f, now) {
    const sb = f.stepBack;
    if (!sb) return;
    const stage = f.swing === sb.swing ? Attack.phase(f.swing, now).stage : "done";
    if (stage !== "windup" && stage !== "hold" && stage !== "active") { f.stepBack = null; return; }
    const b = stepBodyOf(f);
    if (!b) { f.stepBack = null; return; }
    if (!sb.planted) {
      sb.planted = true;
      if (b.state) b.state.v = 0;
      else { const v = b.walker.v, c = -(v[0] * sb.away[0] + v[2] * sb.away[1]); if (c > 0) { v[0] += c * sb.away[0]; v[2] += c * sb.away[1]; } }
    }
    if (!sb.given && now >= sb.at) {
      sb.given = true;
      if (sb.m > 0 && b.ground) {
        const sp = Math.sqrt(2 * Math.max(0.1, Move.C.PUSH_DRAG) * sb.m);
        Move.shove(b.walker, [sb.away[0] * sp, sb.away[1] * sp]);
      }
    }
  }
  // (slice 6b) Whether fighter `f` stands planted for its step back.
  const stepPlanted = (f) => !!(f && f.stepBack);
  // Whether the button of press `p` ({ hand, kind }: Input.takeAttack's) is
  // still down: each hand's swing follows its own button (3D-1).
  const pressHeld = (p) => !!p && Input.attackHeld(input, p.hand);
  // The player's keys as Attack.step takes them, this frame: the press
  // ({ hand, kind }) is the swing of that hand's item (makeSwing), held
  // while that hand's button is down. A held
  // swing's aim follows the camera's pitch, or in overhead the hover, while
  // the view is the one it began in; after a change of view it keeps the
  // aim it had (a swing let go keeps its aim anyway).
  function playerInput(f, now) {
    // (in overhead the held swing's own pitch, while its button is down, as
    // Attack.follow sets the camera's)
    const aimed = Overhead.heldAim(f.swing, aimState(), !!f.swing && pressHeld(f.swing.press), rig);
    // (3D-4: a click on a hand still stowing or drawing does nothing)
    const pressLook = input.attackLook;
    let press = Attack.stowPress(Input.takeAttack(input), playerMove, now);
    // (grappling, slice 2: a press of a hand that holds a body works the
    // hold instead of striking: a light its part's move, a heavy a throw
    // along the look; it never swings)
    if (press && Grapple.holding(grapple, PLAYER, press.hand)) {
      wrestleSent(press, now);
      press = null;
    }
    if (press) reticleHand = press.hand; // (the reticle shows the last pressed hand's swing: call 14)
    return {
      pressed: press, pressLook, down: pressHeld, height: aimed.height,
      cancel: Input.takeCancel(input), pitch: aimed.pitch,
    };
  }

  // This frame of fighter `f`'s swing while it is locked (the player's
  // presses and cancels are taken by the caller and do nothing): an early
  // press is forgotten, and the running swing is dropped unstruck unless
  // its strike was sent (Mortal.dropsSwing); a sent one runs to its end and
  // its cut finishes as usual (its reply is still the next one awaited).
  function lockSwing(f, now) {
    f.early = null;
    if (!f.swing) return;
    const stage = Attack.phase(f.swing, now).stage;
    if (stage === "done") f.swing = null;
    else if (Mortal.dropsSwing(true, stage, swingSent(f))) dropSwing(f);
  }
  // Whether fighter `f`'s running swing's strike was sent.
  const swingSent = (f) => !!f.cut && f.cut.swing === f.swing && f.cut.sentAt !== null;
  // Fighter `f`'s running swing ends unstruck, and so does its cut (nothing
  // was sent, nothing is its).
  function dropSwing(f) {
    const dropped = f.swing;
    f.swing = null;
    if (f.cut && f.cut.swing === dropped) finishCut(f);
  }
  // The running swing ends unstruck when what it needs is gone without the
  // lock (its hand cut off or useless, its weapon let go: Mortal.losesSwing),
  // so no strike the server would refuse is sent.
  function loseSwing(f, now) {
    const swing = f.swing;
    if (!swing) return;
    // (by what the server last said is held and grasps, though the drop is
    // shown only with its cut's reveal: Bout.swingLost)
    if (Bout.swingLost(f, arms, holdsWait, waiting, swingSent(f), now)) dropSwing(f);
  }

  // While paused (a hit-pause), the swing's clock does not advance: its
  // start moves on by the part of this frame (prev..now) inside the pause.
  function holdClock(s, prev, now) {
    if (!s.pause) return;
    const paused = Math.min(now, s.pause.until) - Math.max(prev, s.pause.from);
    if (paused > 0) s.t0 += paused;
    if (now >= s.pause.until) s.pause = null;
  }

  // This frame's part of fighter `f`'s cut: the contact test (until a
  // strike is sent), then revealing held changes as the blade reaches them,
  // and the final flush. `f.angles` and `f.bones` are its posed ones this
  // frame, null when the rig is not known (the angles with the swing
  // applied: in the active stage that is the swing's own arm and waist,
  // which Attack.path replaces anyway).
  // ---- the live weapon (the force model, slice 1; see live.js) ----
  // Per fighter id: its carried weapon's trailing state (Live.create) and
  // what it is for ({ s, row, grip, hand, weapon, elev }); its contacts'
  // bookkeeping (Live.tracker); and the live contacts sent and not yet
  // answered, oldest first (each answered in order by a `lived` frame or a
  // `live:` refusal).
  const liveStates = new Map(), liveTrackers = new Map(), liveSent = [], liveEdgeM = new Float32Array(16);
  // ---- walls and floor (the force model, slice 5; see live.js) ----
  // Per fighter id: its weapon stuck in a wall or the floor ({ at (the
  // point, world), sh (its shoulder then), yaw (world: the weapon's then),
  // pullAt (ms, null until the pull begins), pullMs, swing (the clicked
  // swing that stuck it; null: its live weapon), hand }); while one is
  // there its holder neither swings nor guards. And the clone's care by a
  // wall after a swing of its was stopped there before it met anyone ({
  // until, normal }: Live.shyGoal).
  const stuckBy = new Map();
  // Where fighter `id`'s body is (its feet, world m): what a trailing
  // weapon's hold counts the body's own moves by (Live.against).
  const bodyAt = (id) => (id === PLAYER ? player.p : cb.state.pos);
  // The shoulder of the arm that carries the weapon in `hand` (world m),
  // from bones `bones`.
  const shoulderParts = new Map();
  function shoulderAt(bones, hand) {
    const key = hand === "left" ? "upper-left-arm" : "upper-right-arm";
    if (!shoulderParts.has(key)) shoulderParts.set(key, rig ? rig.parts.findIndex((p) => p.id === key) : -1);
    const i = shoulderParts.get(key);
    return i >= 0 ? [bones[16 * i + 12], bones[16 * i + 13], bones[16 * i + 14]] : null;
  }
  // A weapon met a wall or the floor: (the sound pass, slice 3) heard as
  // an impact on the matter it met (block `more.block`'s, else stone), not
  // a scrape: the weapon's striking part's own answer, as fast as it came
  // in, a scrape after it when it went on along the surface (`more.slide`),
  // a quiver when it stuck (`more.stuck`); raised through noiseAt (the
  // clone hears it); at most once per hand as often as a scrape.
  function wallHeard(id, hand, at, speed, surface, weapon, row, more = {}) {
    const now = performance.now();
    // (fix 8, 2026-12-09: a swing's blow, `more.blow`, is always heard: the
    // scrape of its own tip going into the wall a frame before must not
    // take its place; it still holds the next scrape off)
    if (!(speed > 0)) return;
    if (more.blow) layers.last.set(`scrape:${id}:${hand}`, now);
    else if (!SoundEvents.due(layers.last, `scrape:${id}:${hand}`, now, SCRAPE_GAP_MS)) return;
    lastImpact.set(id, now); // (its marks are the stone's: weaponDamage)
    const part = SoundEvents.strikingPart(row, more.blunt ? "blunt" : null);
    // (weather, slice 3) a blow into the ground under snow knocks it out,
    // thrown away from the body
    if (surface === "floor" && net && snowUnder([at[0], at[1] + 0.3, at[2]])) {
      const p = id === PLAYER ? player.p : cb.state.pos, line = Snow.blow(snow, id, at, [at[0] - p[0], at[2] - p[2]], Math.max(speed, 2), !!more.blunt, now);
      if (line) net.send(line);
    }
    noiseAt("impact", at, undefined, id, 1, { weapon, material: matterSound(more.block, surface), own: part && part.material, weight: gramsOf(weapon), speed, slide: !!more.slide, stuck: !!more.stuck, surface, blunt: !!more.blunt });
  }
  const lastImpact = new Map(); // (by fighter: when its weapon last met the place)
  // The matter of block `block` (the place's) for a sound: its own name when
  // SoundEvents knows it, else its class; with none, the floor's or the
  // walls' stone.
  function matterSound(block, surface) {
    const mat = Number.isInteger(block) && block >= 0 ? Place.material(Place.current(), block) : null;
    if (mat) return SoundEvents.MATTER.includes(mat.name) ? mat.name : mat.cls;
    return surface === "floor" ? "flag" : "stone";
  }
  // The pull of fighter `id`'s stuck weapon begins at `now` (a click, a
  // look or a step away; the clone's at once): a stuck swing's clock runs
  // again once the pull has taken its time (its pause, Bout's).
  function startPull(id, now) {
    const st = stuckBy.get(id);
    if (!st || st.pullAt !== null) return;
    st.pullAt = now;
    if (st.swing && st.swing.pause) st.swing.pause.until = now + st.pullMs;
  }
  // Fighter `f`'s stuck weapon this frame (posed): the pull begun when its
  // holder looks or steps away (Live.pulls), let go when the pull has run
  // (Live.freed) or when what stuck it is gone (its swing dropped, its
  // live weapon taken over by a swing, guard or move).
  function stuckFrame(f, now) {
    const st = stuckBy.get(f.id);
    if (!st) return;
    if (st.swing ? f.swing !== st.swing : !liveStates.get(f.id)) { stuckBy.delete(f.id); return; }
    const sh = f.bones ? shoulderAt(f.bones, st.hand) : null, root = f.id === PLAYER ? playerRoot : npcs.get(f.id).root;
    if (Live.pulls(st, { lookYaw: st.swing ? root.yaw : liveStates.get(f.id).s.ty, sh })) startPull(f.id, now);
    if (Live.freed(st, now)) {
      // (the sound pass, slice 6: a weapon pulled free of what held it)
      if (st.pullAt !== null && st.at) {
        const weapon = st.swing ? st.swing.weapon : liveStates.get(f.id) && liveStates.get(f.id).weapon, it = itemSound(weapon);
        noiseAt("wrench", st.at, undefined, f.id, 1, { matter: matterSound(st.block, "wall"), material: it.material, weight: it.weight });
      }
      stuckBy.delete(f.id);
    }
  }
  // How far fighter `id`'s carried weapon (`c`: { row, grip, hand,
  // weapon }) is turned from its carried pose this frame (Live.offset):
  // trailing its body's heading `yaw` and its view's pitch `pitch` (+ up,
  // held to the arm's reach: Live.aim), stepped by `dt`, by the arm's push
  // at its wind now; null (and its state dropped, so that it is taken up
  // again at its carried pose) with no `c`: a swing, a raised guard, a move
  // or a posture owns the arm. The view is never an output: only the weapon
  // trails.
  function liveLag(id, c, yaw, pitch, now, dt) {
    const fig = c && c.row ? Live.inertia(c.row, arms && arms.materials) : null;
    if (!fig) { liveStates.delete(id); return null; }
    let L = liveStates.get(id);
    if (!L || L.row !== c.row) liveStates.set(id, (L = { s: Live.create(yaw, 0), elev: 0.4 }));
    Object.assign(L, { row: c.row, grip: c.grip, hand: c.grip >= 2 ? "right" : c.hand, weapon: c.weapon });
    // (slice 5: stuck in a wall or the floor, it does not follow: it is
    // held where it stuck, Live.holdAt's turn from last frame, and its
    // target is still the view's, so its holder looks freely)
    const st = stuckBy.get(id);
    if (st && !st.swing) {
      if (L.hold) { L.s.yaw = Live.wrap(L.s.yaw + L.hold.yaw); L.s.pitch += L.hold.pitch; L.hold = null; }
      L.s.wy = L.s.wp = 0;
      L.s.ty = Live.wrap(yaw); L.s.tp = Live.aim(pitch);
      return Live.offset(L.s);
    }
    Live.step(L.s, { yaw, pitch: Live.aim(pitch) }, fig, Live.push(c.grip, windStrength(id, now), muscleOf(id)), dt, L.elev);
    // (slice 5: near a wall or the floor, its arm stops it there: it does
    // not go in, its turning into it is lost and a little comes back)
    L.hit = L.wall ? Live.against(L.s, L.wall, bodyAt(id)) : null;
    return Live.offset(L.s);
  }
  // A meeting of weapons `msg` (a clash or a live `met` frame; the force
  // model, slice 3): the two weapons exchange momentum (Live.exchange) by
  // what each presents where they touch and their points' speeds along
  // the blow's travel (each fighter's held solids and their travel this
  // frame: heldSolids, travels), and each one caught live (liveStates: in
  // no swing, no guard) takes its share on its trailing state
  // (Live.knock): a light blade is batted well aside by a hammer and its
  // holder's arm takes a while to bring it back; the hammer barely moves.
  // A raised guard is braced (as if far heavier: what hits it bounces off,
  // and its own push is Guard.hit's); a parry is the parry's, nothing here.
  function knockLive(msg) {
    if (msg.parry || !arms) return;
    const a = fighters().find((f) => f.id === msg.attacker), d = fighters().find((f) => f.id === msg.defender);
    const sa = heldSolids(a), sd = heldSolids(d), wa = a ? Bout.wielded(arms, holds, a.id) : [], wd = d ? Bout.wielded(arms, holds, d.id) : [];
    let best = null;
    for (let i = 0; i < sa.length; i++) for (let j = 0; j < sd.length; j++) {
      const c = Live.closest(sa[i].base, sa[i].tip, sd[j].base, sd[j].tip);
      if (!best || c.d < best.c.d) best = { i, j, c };
    }
    const n = Math.hypot(msg.dir[0], msg.dir[1], msg.dir[2]);
    if (!best || !(n > 0) || !wa[best.i] || !wd[best.j]) return;
    const dir = msg.dir.map((x) => x / n), mats = arms.materials;
    const side = (f, s, w, t, list) => {
      const fig = Live.inertia(w.row, mats), len = Number(w.row.length_mm ?? w.row.blade_mm) || 0;
      const r = (t * len - Live.handMm(w.row)) / 1000, tr = travels.get(f.id), v = tr && tr[list];
      const at = v ? v.base.map((b, k) => (b + (v.tip[k] - b) * t) / 1000) : [0, 0, 0];
      const ax = [0, 1, 2].map((k) => s.tip[k] - s.base[k]), al = Math.hypot(ax[0], ax[1], ax[2]) || 1;
      return { fig, r, speed: at[0] * dir[0] + at[1] * dir[1] + at[2] * dir[2], axis: ax.map((x) => x / al), L: liveStates.get(f.id) };
    };
    const A = side(a, sa[best.i], wa[best.i], best.c.ta, best.i), D = side(d, sd[best.j], wd[best.j], best.c.tb, best.j);
    if (!A.fig || !D.fig) return;
    const ex = Live.exchange({ m: Live.presented(A.fig, A.r), u: A.speed }, { m: msg.guard ? Infinity : Live.presented(D.fig, D.r), w: D.speed });
    // (only the weapon the live state is: one in two hands, or its hand's)
    const isLive = (L, w) => L && (w.grip >= 2 || w.hand === L.hand);
    if (!msg.guard && isLive(D.L, wd[best.j])) Live.knock(D.L.s, D.fig, D.r, dir, ex.J, D.axis);
    if (isLive(A.L, wa[best.i])) Live.knock(A.L.s, A.fig, A.r, dir, -ex.J, A.axis);
  }
  // Fighter `f`'s live weapon this frame: when it meets the other body
  // with real speed (relative to it: Live.relative), once per pass through
  // it (Live.may), a `live` line goes (the strike line's words: the bodies
  // as drawn now) and its blow is awaited and heard as a swing's is.
  // Fighter `f`'s live weapon `L` against the walls and the floor this
  // frame (slice 5), its `blade` as drawn: what its arm knows of the
  // surface it is near for next frame's hold (Live.wallOf, Live.against);
  // a meeting heard, and a point driven in along it fast enough stuck
  // (Live.sticks: from its tip's speed before it met the surface); stuck,
  // the turn that holds it where it stuck (Live.holdAt).
  const liveStoneAt = new Map(); // (fix 8: by "fighter:hand", when its live weapon's last stone line went)
  function liveWalls(f, L, blade, axis, now, dt) {
    const sh = shoulderAt(f.bones, L.hand), tip = blade.tip;
    if (L.prevTip) snowSweep(f.id, tip, L.prevTip, dt, false); // (weather, slice 3)
    const vel = L.prevTip && dt > 0 ? [0, 1, 2].map((k) => (tip[k] - L.prevTip[k]) / dt) : [0, 0, 0];
    const before = L.vel || vel; // (its speed before this frame's meeting)
    L.prevTip = tip.slice();
    L.vel = vel;
    if (!sh) { L.wall = null; return; }
    const st = stuckBy.get(f.id);
    if (st && !st.swing) { L.hold = Live.holdAt(tip, st.at, sh, L.s.ty); L.wall = null; return; }
    const was = L.wall;
    L.wall = Live.wallOf(L.s, blade, sh, L.s.ty, bodyAt(f.id));
    if (!L.wall) return;
    const o = L.wall, met = (L.hit && L.hit.speed > 0) || (o.depth > 0 && !(was && was.depth > 0));
    if (!met) return;
    // (an arm leaning it on the wall, or a slow touch, is no meeting: under
    // Live.MIN_SPEED, a brush)
    const n = o.normal, speed = Math.max(L.hit ? L.hit.speed : 0, before[0] * n[0] + before[1] * n[1] + before[2] * n[2]);
    if (!(speed >= Live.MIN_SPEED)) return;
    // (the sound pass, slice 3: sliding on along it, or stuck in it)
    const inward = before[0] * n[0] + before[1] * n[1] + before[2] * n[2], sideways = Math.hypot(before[0] - n[0] * inward, before[1] - n[1] * inward, before[2] - n[2] * inward);
    const sticks = !st && Live.sticks(L.row, o.end, before, axis, n, matterAt(o.block));
    wallHeard(f.id, L.hand, o.at, speed, o.surface, L.weapon, L.row, { block: o.block, slide: !sticks && sideways > Math.abs(inward) * 1.2, stuck: sticks });
    // (items as matter, slice 2b: the server marks the weapon where it met
    // stone; the arena, slice 4: and judges the block it met)
    // (fix 8, 2026-12-09: a weapon leaned on a wall meets it every frame;
    // its lines go at most every `wall.live_ms`, so the server's limit on
    // stone lines is left for the swings' blows)
    const gap = Number.isFinite(tuningValues["wall.live_ms"]) ? tuningValues["wall.live_ms"] : 250, key = `${f.id}:${L.hand}`;
    if (net && !(now - (liveStoneAt.get(key) ?? -Infinity) < gap)) {
      liveStoneAt.set(key, now);
      net.send(Live.stoneLine(f.id, L.hand, null, o.end, before, axis, o.surface, n, blockNamed(o.block)));
    }
    scuffAt(o.block, o.at, n); // (weapon damage, slice 5)
    if (st || !Live.sticks(L.row, o.end, before, axis, n, matterAt(o.block))) return;
    const along = before[0] * axis[0] + before[1] * axis[1] + before[2] * axis[2];
    const at = [0, 1, 2].map((k) => o.at[k] - n[k] * Math.max(0, o.depth)); // (on the surface)
    stuckBy.set(f.id, { at: Live.embedAt(at, axis), sh, yaw: L.s.yaw, pullAt: null, pullMs: Live.pullMs(along, Live.push(L.grip, windStrength(f.id, now), muscleOf(f.id))), swing: null, hand: L.hand, block: o.block });
    L.s.wy = L.s.wp = 0;
    if (npcs.has(f.id)) startPull(f.id, now); // (the clone pulls at once)
  }
  function liveFrame(f, now, dt) {
    let tr = liveTrackers.get(f.id);
    if (!tr) liveTrackers.set(f.id, (tr = Live.tracker()));
    const L = liveStates.get(f.id);
    if (!L || !f.bones || f.swing || !rig) return Live.keep(tr, null, null);
    const blade = Attack.blade(rig, f.bones, L.row, L.hand), d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), len = Math.hypot(d[0], d[1], d[2]);
    if (!(len > 0)) return Live.keep(tr, null, null);
    const axis = d.map((x) => x / len);
    L.elev = Math.asin(Math.max(-1, Math.min(1, axis[1]))); // (gravity's pull on it, next frame)
    liveWalls(f, L, blade, axis, now, dt);
    const otherAt = (npcs.has(f.other) ? npcs.get(f.other).root : playerRoot).pos;
    const rel = otherAt ? Live.relative(tr, L.row, blade, otherAt, dt, f.other) : null;
    Live.keep(tr, blade, otherAt, f.other);
    // (the wrist turns the edge into the head's travel: drawn next frame, liveRoll)
    const im = Attack.itemMatrix(rig, f.bones, L.row, (voxelMm || 25) / 1000, liveEdgeM, L.hand);
    Live.edgeTurn(L.s, [im[0], im[1], im[2]], axis, rel ? rel.v : [0, 0, 0], dt);
    if (!rel || !net || !net.connected()) return;
    const v = placedBodies(f).find((b) => b.id === f.other);
    if (!v || !v.placed) return;
    const reach = Cut.reach(L.row, voxelMm || 25, false);
    const touching = Bout.firstTouch(rel.samples[0], rel.samples[1], [v], reach, [], L.row) >= 0;
    // (the force model, slice 3: its path meeting the other's held weapon
    // is a meeting of weapons, sent once per approach, Live.may on its own
    // key, by the one of the two that closes faster there: the other's
    // weapon's own travel, relative to its body as this path is, goes in
    // the line's `L` tail and the server counts it)
    const foe = foeOf(f), met = foe ? Bout.weaponTouch(rel.samples[0], rel.samples[1], foeSolids(f), L.row) : null;
    let tailState = null;
    if (met) {
      const lt = liveTravel(foe), dtMs = dt * 1000;
      const body = rel.moved ? rel.moved.map((x) => (x / dtMs) * 1e6) : [0, 0, 0]; // (mm/s)
      const own = lt && lt.i === met.solid ? { base: lt.travel.base.map((x, k) => x - body[k]), tip: lt.travel.tip.map((x, k) => x - body[k]) } : null;
      const at = own ? own.base.map((b, k) => b + (own.tip[k] - b) * met.along) : [0, 0, 0];
      const theirs = Math.hypot(at[0], at[1], at[2]) / 1000;
      // (the other side sends it when its weapon closes faster)
      const mine = Live.may(tr, `w${v.id}`, true, rel.speed, now) && rel.speed >= theirs;
      tailState = own ? Live.tail(lt.hand, own) : null;
      // (a weapon in its swing is that swing's, Bout.weaponState, its
      // travel relative to its body as this path is)
      const sw = Bout.weaponState(foe, now, holds, Bout.swingTravel(arms, holds, foe, travels.get(foe.id)));
      if (sw !== "C") tailState = sw.travel ? { ...sw, travel: { base: sw.travel.base.map((x, k) => Math.round(x - body[k])), tip: sw.travel.tip.map((x, k) => Math.round(x - body[k])) } } : sw;
      if (!mine) return;
    } else Live.may(tr, `w${v.id}`, false, 0, now);
    if (!met && !Live.may(tr, v.id, touching, rel.speed, now)) return;
    const target = strikeTarget(v);
    if (!target) return;
    const kind = Live.contact(L.row, rel.v, axis), hand = Weapons.pair(holds, f.id) ? L.hand : null;
    const weapons = tailState ? [{ body: v.id, state: tailState }] : undefined;
    let line = null;
    try {
      line = Live.line(Cut.request(f.id, L.weapon, "live", kind, rel.speed, 0, dt * 1000, rel.samples, [target], weapons,
        { attacker: windClaim(f.id, now), bodies: target.pose ? [[v.id, windClaim(v.id, now)]] : [] }, hand));
    } catch (e) {
      logOnce("live", e);
    }
    if (!line || !net.send(Respawn.tail(line, enemy))) return;
    // (deathmatch fix-ups: a blow it strikes ends its wrap on the server,
    // bandage::interrupt; so here, else its `wrap-done` is refused)
    if (f.id === PLAYER && driving === null) wrapState.since = null;
    else if (npcs.has(f.id)) npcs.get(f.id).struckAt = performance.now(); // (after this frame's mendSeenAt, which is `now`)
    Live.sent(tr, met ? `w${v.id}` : v.id, now);
    if (met) Live.sent(tr, v.id, now); // (the body behind it is passed too, this approach)
    const c = { targets: new Set([v.id]), at: Live.headAt(L.row, blade.base, blade.tip), charge: 0, blunt: kind === "blunt", contact: kind, travel: rel.v, by: f.id, weapon: L.weapon, met: !!met };
    liveSent.push(c);
    awaitBlow(c, now); // (heard when its reply and what it did are in: hearBlow)
    // (instant hits, slice 2: felt now, unless it met the other's weapon)
    if (!met) contactFelt(c, { by: f.id, samples: rel.samples, bodies: [v], reach, solids: [], row: L.row, weapon: L.weapon, travel: rel.v, charge: 0, momentum: liveGuess(L.weapon, rel.v, axis), flinch: true }, now);
  }

  // Fighter `f`'s clicked swing meeting a wall or the floor on this
  // frame's sweep (slice 5), from `cut.prevBlade` to `blade` (its active
  // stage at `ph`): the share of the sweep where it meets it (Live.crossing),
  // or −1. Met, the swing stops there (`stoppedAt`, as a clash stops it:
  // held there to the end of its active stage, then its recovery) and is
  // heard; a point driven in along it fast enough sticks (Live.sticks):
  // the swing's clock is held until it is pulled free (its pause, without
  // end until the pull begins: startPull). A swing stopped before it met
  // anyone is the clone's care by that wall (cloneShy).
  function swingWall(f, cut, swing, weapon, blade, ph, now) {
    // (weather, slice 3) its point or head through the snow
    if (cut.prevBlade && Number.isFinite(cut.prevAt) && now > cut.prevAt) snowSweep(f.id, blade.tip, cut.prevBlade.tip, (now - cut.prevAt) / 1000, !!weapon && Weapons.zones(weapon).every((z) => z.contact === "blunt" && !z.pointed));
    if (!cut.prevBlade || !Live.meetsWalls(weapon)) return -1; // (fix 8: a fist's too)
    const g = Live.crossing(cut.prevBlade, blade);
    if (g < 0) return -1;
    // (fix 8, 2026-12-09: a blow mostly into the surface stops there; one
    // that grazes it glances along it, Live.meeting, and the swing goes on)
    const mt = Live.meeting(cut.prevBlade, blade, g), deeper = mt;
    if (!mt.glance) swing.stoppedAt = cut.prevU + (ph.u - cut.prevU) * g;
    const met = Live.blend(cut.prevBlade, blade, g);
    const dt = Number.isFinite(cut.prevAt) && now > cut.prevAt ? (now - cut.prevAt) / 1000 : 1 / 60;
    const end = mt.end, v = mt.v.map((x) => x / dt), n = mt.normal;
    const at = met[end], d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), len = Math.hypot(d[0], d[1], d[2]) || 1, axis = d.map((x) => x / len);
    const blunt = Weapons.zones(weapon).every((z) => z.contact === "blunt" && !z.pointed);
    const into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], sticksHere = !mt.glance && (Live.sticks(weapon, end, v, axis, n, matterAt(deeper.block)) || Live.bites(weapon, v, axis, n, matterAt(deeper.block))); // (the sound pass, slice 3: stuck, it quivers)
    // (fix 8: a swing's blow is always heard, not lost to its own scrape)
    wallHeard(f.id, swing.hand === "left" ? "left" : "right", at, Math.max(0, into), deeper.surface, swing.weapon, weapon, { block: deeper.block, stuck: sticksHere && !stuckBy.has(f.id), blunt, slide: mt.glance, blow: true });
    // (items as matter, slice 2b: the server marks the weapon where it met
    // stone; the arena, slice 4: and judges the block it met)
    if (net) net.send(Live.stoneLine(f.id, swing.hand === "left" ? "left" : "right", swing.attack || swing.kind, end, v, axis, deeper.surface, n, blockNamed(deeper.block)));
    const soft = Weapons.zones(weapon).some((z) => z.soft); // (fix 8: a fist marks nothing of the place)
    if (!soft) scuffAt(deeper.block, at, n); // (weapon damage, slice 5)
    if (!soft) blowMarks(at, n, end === "tip" ? axis.map((x) => -x) : axis, v, mt.glance ? Math.hypot(v[0], v[1], v[2]) / 2 : Math.max(0, into), blunt, mt.glance); // (fix 8: as hard as it came in)
    if (mt.glance) return -1;
    if (npcs.has(f.id) && cut.sentAt === null) npcs.get(f.id).shy = { until: now + Live.SHY_MS, normal: n };
    // (a point driven in sticks; slice 4: an edge cutting into timber or
    // earth fast enough bites and lodges, held as a stuck point is)
    const matter = matterAt(deeper.block), point = Live.sticks(weapon, end, v, axis, n, matter);
    if ((point || Live.bites(weapon, v, axis, n, matter)) && !stuckBy.has(f.id)) {
      const along = point ? v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2] : v[0] * n[0] + v[1] * n[1] + v[2] * n[2], grip = swing.style === "spear" || swing.style === "blade2" ? 2 : 1;
      const sh = f.bones ? shoulderAt(f.bones, swing.hand === "left" ? "left" : "right") : null;
      stuckBy.set(f.id, { at: point ? Live.embedAt(at, axis) : Live.embedAt(at, n), sh, yaw: (f.id === PLAYER ? playerRoot : cb.root).yaw, pullAt: null, pullMs: Live.pullMs(along, Live.push(grip, windStrength(f.id, now), muscleOf(f.id))), swing, hand: swing.hand === "left" ? "left" : "right", block: deeper.block });
      swing.pause = { from: swing.pause ? swing.pause.from : now, until: Infinity };
      if (npcs.has(f.id)) startPull(f.id, now); // (the clone pulls at once)
    }
    return g;
  }

  // (Solid bodies, slice 3) Fighter `f`'s forearm behind `weapon` as it is
  // drawn now, for Bout.strikeLine's `env.arm`: { blade (wholeOf's arm),
  // reach }, or null.
  function armNear(f, weapon) {
    const wh = f.bones ? wholeOf(weapon, f.swing) : null;
    const b = wh && wh.armReach ? wh.arm(Attack.blade(rig, f.bones, weapon, f.swing ? f.swing.hand : undefined), Attack.edge(rig, f.bones, weapon, f.swing ? f.swing.hand : undefined)) : null;
    return b ? { blade: b, reach: wh.armReach } : null;
  }
  // (Solid bodies, slice 3: whatever meets first) The meet.* knobs as
  // Cut.whole takes them.
  function meetKnobs() {
    const knob = (k, d) => (Number.isFinite(tuningValues[k]) ? tuningValues[k] : d);
    return { forearmMm: knob("meet.forearm_mm", 260), forearmHalfMm: knob("meet.forearm_half_mm", 40), gripHalfMm: knob("meet.grip_half_mm", 15) };
  }
  // Weapon row `weapon` swung in `swing` as all of it meets (Cut.whole):
  // { reach (its row with the grip's), blade(b) (a blade of it carried back
  // over its grip), armReach (the forearm's; null with none), arm(b, edge)
  // (the forearm of blade `b` whose edge faces `edge`, Attack.edge: as a
  // blade, elbow to palm, or null) }, or null when nothing lies behind its
  // base.
  function wholeOf(weapon, swing) {
    const meet = meetKnobs(), wh = Cut.whole(weapon, meet);
    if (!wh) return null;
    const len = Number(weapon.length_mm ?? weapon.blade_mm) || 0, v = voxelMm || 25;
    return {
      reach: Cut.reach(wh.row, v, Attack.drivesIn(swing, weapon)), blade: (b) => Cut.wholeBlade(b, len, wh.backMm),
      armReach: wh.arm ? Cut.reach(wh.arm, v) : null, arm: (b, edge) => (wh.arm ? Cut.armBlade(b, len, wh.handMm, meet.forearmMm, edge) : null),
    };
  }

  function cutFrame(f, now) {
    const cut = f.cut, swing = f.swing, posed = !!f.bones;
    const weapon = cut.swing.row;
    const metres = (voxelMm || 25) / 1000;
    const reach = Cut.reach(weapon, voxelMm || 25, Attack.drivesIn(cut.swing, weapon)); // (a thrust: the server's axis rule)
    const ours = swing && swing === cut.swing;
    const ph = ours ? Attack.phase(swing, now) : null;
    if (ours) cut.activeEnd = Attack.activeEnd(swing);
    let blade = null;
    if (ph && ph.stage === "active" && posed && weapon) {
      blade = Attack.blade(rig, f.bones, weapon, cut.swing.hand);
      // whether the point thrusts this frame, as the server judges it (its
      // first frame against a blade a little further along the path)
      if (!cut.thrust) cut.thrust = {};
      const ahead = cut.thrust.at ? null : Attack.path(rig, f.root, f.angles, weapon, swing, ph.u, 21)[1];
      Cut.thrustAt(cut.thrust, blade, reach, thrustCos, voxelMm || 25, ahead);
      // (slice 5: a wall or the floor met on this frame's sweep stops the
      // swing there, Live.crossing: a body met before it is still struck,
      // its path cut at the stop, Bout.strikeLine; nothing beyond it is)
      const gw = ours && swing.stoppedAt === null ? swingWall(f, cut, swing, weapon, blade, ph, now) : -1;
      // (a swing a clash halted sends nothing: Bout.showClash)
      if (cut.sentAt === null && (swing.stoppedAt === null || gw >= 0)) {
        // the earliest touch of any body near this frame's sweep (placed this frame)
        // (and the other fighter's held weapons: a blade meeting only one still strikes)
        // (slice 7b: a weapon met only if the path the strike sends meets it too)
        const arc = (x) => Attack.path(rig, f.root, f.angles, weapon, swing, cut.prevBlade ? cut.prevU + (ph.u - cut.prevU) * x : ph.u, PATH_SAMPLES);
        let g0 = Bout.firstTouch(cut.prevBlade, blade, placedBodies(f), reach, foeSolids(f), weapon, arc);
        // (solid bodies, slice 3: whatever meets first) its grip and the
        // forearm behind it meet bodies too (Cut.whole, the server's
        // strike::whole), and may meet one first
        const wh = wholeOf(weapon, cut.swing);
        const armNow = wh ? wh.arm(blade, Attack.edge(rig, f.bones, weapon, cut.swing.hand)) : null;
        if (wh) {
          const g1 = Bout.firstTouch(cut.prevBlade && wh.blade(cut.prevBlade), wh.blade(blade), placedBodies(f), wh.reach, null, weapon);
          if (g1 >= 0 && (g0 < 0 || g1 < g0)) g0 = g1;
          if (armNow) {
            const g2 = Bout.firstTouch(cut.prevArm || null, armNow, placedBodies(f), wh.armReach, null, weapon);
            if (g2 >= 0 && (g0 < 0 || g2 < g0)) g0 = g2;
          }
        }
        cut.prevArm = armNow; // (the forearm's sweep from this frame's)
        if (g0 >= 0 && (gw < 0 || g0 < gw)) sendStrike(f, now, weapon, cut.prevBlade ? cut.prevU + (ph.u - cut.prevU) * g0 : ph.u, !cut.prevBlade);
      }
      if (cut.sentAt !== null) paintBlade(f, cut, blade, cut.swing.model || cut.swing.weapon, weapon, reach);
      cut.prevBlade = blade;
      cut.prevU = ph.u;
      cut.prevAt = now;
    } else {
      // the active stage ended between two frames: the last stretch, to
      // where it ends (u 1), is tested too, as the reticle's path has it
      // (against bodies, not for the sword, whose strikes stay as they
      // were; against the other fighter's held weapons, for every weapon,
      // the sword's too: Bout.lastTouch)
      if (ph && ph.stage === "recover" && cut.prevBlade && cut.sentAt === null && swing.stoppedAt === null && posed && weapon) {
        const end = Attack.path(rig, f.root, f.angles, weapon, swing, 1, 1)[0];
        if (cut.thrust) Cut.thrustAt(cut.thrust, end, reach, thrustCos, voxelMm || 25);
        const arc = (x) => Attack.path(rig, f.root, f.angles, weapon, swing, cut.prevU + (1 - cut.prevU) * x, PATH_SAMPLES); // (slice 7b)
        let u = Bout.lastTouch(cut.prevBlade, cut.prevU, end, placedBodies(f), reach, foeSolids(f), weapon, arc);
        const wh = wholeOf(weapon, cut.swing); // (solid bodies, slice 3: its grip and forearm too)
        if (wh) {
          const u1 = Bout.lastTouch(wh.blade(cut.prevBlade), cut.prevU, wh.blade(end), placedBodies(f), wh.reach, null, weapon);
          if (u1 >= 0 && (u < 0 || u1 < u)) u = u1;
        }
        // (slice 5: not past a wall or the floor met on the way)
        let gw = Live.meetsWalls(weapon) ? Live.crossing(cut.prevBlade, end) : -1;
        if (gw >= 0 && Live.meeting(cut.prevBlade, end, gw).glance) gw = -1; // (fix 8: a graze glances)
        if (u >= 0 && (gw < 0 || u < cut.prevU + (1 - cut.prevU) * gw)) {
          sendStrike(f, now, weapon, u, false);
          blade = end; // (on the reveal's trail: its changes come in step)
        }
      }
      cut.prevBlade = null;
      cut.prevArm = null;
    }
    if (skin && cut.q.held.length) {
      const released = Cut.release(cut.q, blade, (c) => heldPoint(c, metres), reach);
      if (released.length) applyHeld(released);
    } else if (blade) Cut.release(cut.q, blade, () => null, reach); // keep the trail
    if (now >= Cut.finishAt(cut)) finishCut(f);
  }

  // Where a held change's voxel is now (world, with its bone's axes:
  // Cut.voxelAt), on the clone or on a piece as drawn this frame; null when
  // not known (it waits for the flush).
  function heldPoint(c, metres) {
    if (c.body === undefined || npcs.has(c.body)) { const n = npcs.get(c.body === undefined ? CLONE : c.body); return n.bones ? Cut.voxelAt(c, n.bones, n.rec.skin || skin, metres) : null; }
    if (c.body === PLAYER) return playerBones ? Cut.voxelAt(c, playerBones, playerRec.skin || skin, metres) : null;
    const rec = pieces.pieces.get(c.body);
    return rec && rec.out ? Cut.voxelAt(c, rec.out, skin, metres) : null;
  }

  // Where a dropped sword the browser has never placed falls from (1 m above
  // it): the clone's place.
  const itemDropAt = () => (stanceSeen ? cb.state.pos : null);
  // (dropped gear lies where it fell) Where an item body `id` let go falls
  // when no hand of its is known: that fighter's place, or where it was
  // last seen if it has gone (dropNpc: a corpse laid since); outside a match the
  // clone's (itemDropAt). In a match, null for a body never seen here.
  function bodyDropAt(id) {
    const n = id !== PLAYER && npcs.get(id);
    if (n && n.state && n.state.pos && (DM || id !== CLONE)) return n.state.pos;
    if (lastPlace.has(id)) return lastPlace.get(id);
    return DM ? null : itemDropAt();
  }

  // The bodies placed this frame (the clone, pieces that have voxels and a
  // record, and the player): what drops land on and paint runs over.
  function placedAll() {
    const out = [];
    for (const v of cuttable.values()) if (v.placed && v.rigid.count && sets.has(v.id)) out.push(v);
    if (playerBody && playerBody.placed && playerBody.rigid.count && sets.has(PLAYER)) out.push(playerBody);
    return out;
  }
  // The fighter `f` fights (its record, null when neither fighter is it).
  const foeOf = (f) => (f.other === fp.id ? fp : f.other === cb.f.id ? cb.f : npcs.has(f.other) ? npcs.get(f.other).f : null); // (deathmatch, slice 4: a bot's foe, any npc)
  // The held weapons of fighter `o` as solids posed this frame
  // (Bout.solids: none when it is not posed or holds nothing).
  const heldSolids = (o) => (o && o.bones && rig ? Bout.solids(o, rig, o.bones, Bout.wielded(arms, holds, o.id)) : []);
  // The held weapons of the body fighter `f` fights (heldSolids), then its
  // stowed item where the server has it (3D-4: solid too, Bout.stowedSolid)
  const foeSolids = (f) => {
    const o = foeOf(f), list = heldSolids(o), s = o && o.bones && rig ? Bout.stowedSolid(rig, o.bones, arms, stowed, o.id) : null;
    return s ? [...list, s] : list;
  };
  // Each fighter's held solids followed every frame (Bout.track, 3D-2 call
  // 7): `travels` by fighter id, each solid's travel this frame (mm/s), for
  // the `V` entry of a strike that meets its swing (foeOfStrike).
  const trackers = new Map([[fp.id, Bout.tracker()], [cb.f.id, Bout.tracker()]]), travels = new Map();
  function trackHeld(now) {
    for (const f of fighters()) { if (!trackers.has(f.id)) trackers.set(f.id, Bout.tracker()); travels.set(f.id, Bout.track(trackers.get(f.id), heldSolids(f), now)); }
  }
  // The body fighter `f` fights as Bout.strikeLine's `foe` (its placed
  // body, its held weapons, what its weapon is doing at `now`: in its
  // active stage with its item's travel, Bout.swingTravel), or undefined
  // when it is not placed this frame.
  function foeOfStrike(f, now) {
    const o = foeOf(f), body = o && placedBodies(f).find((v) => v.id === o.id);
    if (!body) return undefined;
    let state = Bout.weaponState(o, now, holds, Bout.swingTravel(arms, holds, o, travels.get(o.id)));
    // (the force model, slice 3: a weapon in no swing that its holder is
    // moving live counts its own motion where the blow meets it, `L`:
    // world mm/s, as the strike's path is)
    if (state === "C") {
      const lt = liveTravel(o), t = lt && Live.tail(lt.hand, lt.travel);
      if (t) state = t;
    }
    return { body, solids: foeSolids(f), state };
  }
  // (slice 3) Fighter `o`'s live weapon among its held solids: its index
  // there, its travel this frame (world mm/s, Bout.track's) and its hand;
  // null when it has none (a swing, a guard, a move owns the arm).
  function liveTravel(o) {
    const L = o && liveStates.get(o.id), tr = o && travels.get(o.id);
    if (!L || !tr) return null;
    const i = Bout.wielded(arms, holds, o.id).findIndex((e) => e.grip >= 2 || e.hand === L.hand);
    return i >= 0 && tr[i] ? { i, travel: tr[i], hand: L.hand } : null;
  }
  // The bodies fighter `f`'s blade can meet this frame: the other body and
  // the pieces (kind 1) placed this frame; other loose bodies cannot be
  // struck (Bout.placed).
  function placedBodies(f) {
    return Bout.placed(placedAll(), f, pieceKind);
  }
  // The kind of piece `id` (undefined: no record).
  function pieceKind(id) {
    const rec = pieces.pieces.get(id);
    return rec ? rec.kind : undefined;
  }

  // Where wound `w` is this frame ({ p, d, v }, see Blood.emit), or null
  // when its body is not drawn. `posed` is the player's, as in cutFrame.
  function placeWound(w, posed, metres) {
    let bones = null, sim = null;
    let bodySkin = skin;
    if (npcs.has(w.body)) { const n = npcs.get(w.body); bones = sets.has(w.body) ? n.bones : null; bodySkin = n.rec.skin || skin; }
    else if (w.body === PLAYER) { bones = sets.has(PLAYER) && posed ? posed.bones : null; bodySkin = playerRec.skin || skin; }
    else if (w.body >= Pieces.FIRST_LOOSE) {
      const rec = pieces.pieces.get(w.body);
      if (rec && rec.out && sets.has(w.body)) { bones = rec.out; sim = rec.sim; }
    }
    // (items as matter, slice 3a-2: a wound under whole armour drips
    // nowhere; through a hole in it, or a gap, it does)
    if (bones && underArmour(w)) return null;
    return bones && skin ? Blood.placeWound(w, bones, bodySkin, metres, sim) : null;
  }
  // Whether wound `w` (its part, cell and outward `out`, × 1000) lies under
  // its body's armour: an armour voxel on its cell, or one or two cells out
  // along `out`.
  const coverCache = new Map();
  function underArmour(w) {
    const c = w.cell ? coverOf(w.body) : null;
    if (!c) return false;
    const o = (w.out || [0, 0, 0]).map((k) => Math.round(k / 1000));
    for (const n of [0, 1, 2]) if (c.keys.has(Voxels.key(w.part, w.cell[0] + o[0] * n, w.cell[1] + o[1] * n, w.cell[2] + o[2] * n))) return true;
    return false;
  }
  // Body `body`'s worn armour cells ({ keys: Voxels.key's, hard: those of
  // metal or hard material, Hits.HARD, soft: the rest, key → material },
  // kept while its
  // items stay as they are), or null when it wears none.
  function coverOf(body) {
    const worn = armourBy.get(body);
    if (!worn || !worn.length) return null;
    let c = coverCache.get(body);
    if (!c || c.ver !== itemVer || c.worn !== worn) {
      const keys = new Set(), hard = new Map(), soft = new Map();
      for (const { item } of worn) {
        for (const v of (itemCells.get(item) || { cells: [] }).cells) {
          const key = Voxels.key(v.part, v.x, v.y, v.z);
          keys.add(key);
          if (Hits.HARD.has(v.material)) hard.set(key, v.material); // (instant hits, slice 3: what keeps a prediction off; blades turned by armour, shown: its material)
          else if (Number.isInteger(v.material)) soft.set(key, v.material); // (and what a predicted cut goes through: Hits.throughSoft)
        }
      }
      c = { ver: itemVer, worn, keys, hard, soft };
      coverCache.set(body, c);
    }
    return c;
  }
  // (instant hits, slice 2) Whether a worn piece lies over body `body`'s
  // voxel `v`: an armour cell of its part on it or within two cells of it
  // (underArmour's reach, every way: the way out is not known here).
  function armourOver(body, v) {
    const c = coverOf(body);
    if (!c || !v) return false;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) if (c.keys.has(Voxels.key(v.part, v.x + dx, v.y + dy, v.z + dz))) return true;
    return false;
  }

  // This frame's blood: the drops in the air move on and land (on the
  // floor, the walls and the bodies placed this frame), then the wounds
  // bleed new ones; the landings are painted, paint runs, and the next
  // batch of new paint goes to the server.
  const bloodGrids = new Map(); // body id → its drop grid while it lies unmoved (Blood.hitter)
  // (the readout and bodies, slice 3) the water's level at (x, z) for the
  // drops (m, or null), and how wet a point is for washing (0 dry, 1 still
  // water, 2 running)
  const waterLevelAt = (x, z) => { const a = water ? Water.at(water, x, z, performance.now(), waterKnobs) : null; return a ? a.level : null; };
  const washAt = (x, y, z) => {
    const a = water ? Water.at(water, x, z, performance.now(), waterKnobs) : null;
    return !a || !(y < a.level) ? 0 : a.flow[0] || a.flow[1] ? 2 : 1;
  };
  let paintBasins = null; // the water whose basins Paint washes in
  // (weather fix-ups: blood on snow) Drops meet the snow's surface, not the
  // ground under it: `snowHitter(hit)` is `hit` with the snow lying under
  // each drop (Grid.snowAt, one look a column a frame) in front; a drop
  // that meets it lands as { kind: "snow", point, t }. Each landing adds to
  // its 20 mm column's stain, sent to the server as `snowblood` lines (the
  // grid's `stain` change, the same on every page) a few times a second.
  const SNOW_STAIN_MS = 120, SNOW_STAIN_SPOTS = 32, SNOW_STAIN_LINES = 2; // (under the server's 20 lines a second)
  const snowStains = new Map(); // column key → [x, y, z (mm), n, kind]
  let snowStainAt = 0;
  function snowHitter(hit) {
    const tops = new Map();
    const surface = (x, z, y) => {
      const key = Math.floor(x * 50) * 100003 + Math.floor(z * 50);
      if (tops.has(key)) return tops.get(key);
      const at = Grid.snowAt(grid, x, y, z, gridKnobs.snow_most), s = at && at.depth >= 0.01 ? at.floor + at.depth : null;
      tops.set(key, s);
      return s;
    };
    return (p0, p1, skip) => {
      const h = hit(p0, p1, skip);
      if (!(p1[1] < p0[1] + 1e-6)) return h; // (only a drop going down meets the snow)
      const s = surface(p1[0], p1[2], p0[1]);
      if (s === null || !(p1[1] < s)) return h;
      const t = p0[1] <= s ? 0 : (p0[1] - s) / (p0[1] - p1[1]);
      if (h && h.t < t) return h;
      return { kind: "snow", point: [p0[0] + (p1[0] - p0[0]) * t, s, p0[2] + (p1[2] - p0[2]) * t], t };
    };
  }
  function snowStain(p, kind) {
    const key = Math.floor(p[0] * 50) * 100003 + Math.floor(p[2] * 50), was = snowStains.get(key);
    if (was) { was[3] = Math.min(15, was[3] + 1); was[4] = Math.max(was[4], kind); return; }
    if (snowStains.size < 4000) snowStains.set(key, [Math.round(p[0] * 1000), Math.round(p[1] * 1000), Math.round(p[2] * 1000), 1, kind]);
  }
  function snowStainSend(now) {
    if (!snowStains.size || !net || !net.connected() || now - snowStainAt < SNOW_STAIN_MS) return;
    snowStainAt = now;
    for (let n = 0; n < SNOW_STAIN_LINES && snowStains.size; n++) {
      const kind = snowStains.values().next().value[4], spots = [];
      for (const [key, s] of snowStains) {
        if (s[4] !== kind) continue;
        spots.push(s[0], s[1], s[2], s[3]);
        snowStains.delete(key);
        if (spots.length >= 4 * SNOW_STAIN_SPOTS) break;
      }
      net.send(`snowblood ${kind} ${spots.join(" ")}`);
    }
  }
  const stainQueue = [], STAINS_A_FRAME = 48; // (weather, slice 7) the grid's stains waiting for the painter (flat: x y z level kind)
  const bloodCost = { ms: 0, frames: 0, upload: 0 }; // (slice 3) the measure: paint, dye and their uploads
  function bloodFrame(dt, now, posed) {
    const t0 = performance.now();
    const metres = (voxelMm || 25) / 1000;
    const placed = placedAll();
    // (`stamp`: a body placed again gets a new one, so a resting corpse's
    // drop grid is built once and kept: Blood.hitter's cache)
    const bodies = placed.map((v) => ({ id: v.id, centre: v.centre, radius: v.radius, world: v.rigid.world, count: v.rigid.count, voxels: v.voxels, stamp: v.placeSeq }));
    // (blood on armour) drops meet a body's armour shell before its skin
    // under it, and paint it (Ed: blood never showed on power armour)
    for (const v of placed) if (v.shell && v.shell.rigid.count) bodies.push({ id: v.shell.id, of: v.id, centre: v.centre, radius: v.radius + 3 * metres, get world() { return shellWorld(v); }, count: v.shell.rigid.count, voxels: v.shell.voxels, stamp: v.placeSeq });
    const hit = Blood.hitter(bodies, metres, bloodGrids, water ? waterLevelAt : null);
    Blood.step(blood, dt, snowy() ? snowHitter(hit) : hit);
    Gun.debrisStep(debris, dt, gibWall); // (firearms, slice 2: chips and sparks) (wall spatter: gibs stick to walls)
    // (creatures, slice 2: an undead's wounds ooze, dark, never pulsing,
    // and its drops land dark: Creature.oozeOf, Paint's tacky look)
    // (slice 4: an automaton's drops are oil, near black, and land in
    // Paint's oil look, never drying)
    Blood.emit(blood, dt, now, (w) => placeWound(w, posed, metres), bloodKnobs, oozeOf, (id) => Creature.row(kindOf(id)).oil);
    for (const l of Blood.takeLandings(blood)) {
      // (slice 3) a drop into water reddens it; the rest paint
      if (l.kind === "water") { Dye.add(dye, l.point[0], l.point[2], 1); continue; }
      // (fix-ups) a drop on the snow stains the snow (the grid's, for every page)
      if (l.kind === "snow") {
        const row = l.from === undefined ? null : Creature.row(kindOf(l.from));
        snowStain(l.point, row && row.oil ? Grid.OIL : row && row.dark ? Grid.OOZE : Grid.BLOOD);
        if (l.from === PLAYER) addSign(l.point, "blood"); // (weather, slice 8: a drop the clone may follow)
        continue;
      }
      Paint.land(paint, l, l.from === undefined ? 0 : Creature.row(kindOf(l.from)).oil ? 3 : Creature.row(kindOf(l.from)).dark ? 1 : 0);
      dripLanded(l, now); // (extra layers: heard only in a run after a deep cut)
      if (l.from === PLAYER && l.point && l.kind === "floor") addSign(l.point, "blood"); // (weather, slice 8: a drop the clone may follow)
    }
    const running = new Map();
    for (const v of placed) if (v.rigid) running.set(v.id, { world: v.rigid.world, get shape() { return v.shape; }, half: metres / 2 }); // (slice 5: the shape made only if paint runs on it)
    for (const v of placed) if (v.shell && v.shell.rigid.count) running.set(v.shell.id, { get world() { return shellWorld(v); }, get shape() { return v.shell.shape; }, half: metres / 2 }); // (blood on armour: runs and drips on the shell)
    // nothing is taken from the queue while the socket is closed; a batch
    // that still fails to go waits again
    const batch = Paint.step(paint, dt, running, !!net && net.connected(), bloodKnobs);
    // (slice 3) runs off edges, undersides and bodies' lowest wet voxels drip
    for (const p of Paint.takeDrips(paint)) Blood.drip(blood, p, bloodKnobs.max_drops);
    // (weather, slice 7) where a liquid of the grid lay, the top keeps its
    // stain (paint's: it dries, smears and loads soles as blood landed
    // there would), a few a frame; and the rain washes the open tops
    if (grid) {
      for (const v of Grid.takeStains(grid)) stainQueue.push(v);
      let n = 0;
      while (stainQueue.length >= 5 && n++ < STAINS_A_FRAME) {
        const [x, y, z, level, kind] = stainQueue.splice(0, 5);
        if (kind === Grid.VOMIT) continue; // (vomit leaves no paint)
        Paint.stain(paint, x / 1000, y / 1000, z / 1000, level, kind === Grid.OIL ? 3 : kind === Grid.OOZE ? 1 : 0);
      }
      if (stainQueue.length > 5 * 4000) stainQueue.splice(0, stainQueue.length - 5 * 4000);
      Paint.rainWash(paint, dt, rain.pm / 1000, (p) => Rain.open(skyMap, p));
    }
    // (slice 3) water washes blood off bodies and blocks into itself
    if (water) {
      if (paintBasins !== water) { paintBasins = water; Paint.setBasins(paint, water.basins.map((bs) => bs.at)); }
      for (const [x, z, n] of Paint.wash(paint, dt, washAt, running)) Dye.add(dye, x, z, n);
      Dye.step(dye, water, now, dt, waterKnobs, dyeKnobs);
    }
    const line = Paint.line(batch);
    if (line && !net.send(line)) Paint.putBack(paint, batch);
    snowStainSend(now);
    bloodCost.ms += performance.now() - t0;
    bloodCost.frames++;
  }
  // (slice 3) for looking in from the console: the blood's states and the
  // measure (ms of paint, dye and uploads since `frames` frames ago)
  window.duelBlood = () => ({ blood, paint, dye, water, cost: bloodCost });

  // ---- smears (see the header) ----
  const FOOT_W = 0.1, FOOT_L = 0.24, FOOT_AHEAD = 0.05; // metres: a sole, and how far its middle is ahead of the ankle
  const FOOT_DOWN = 0.2; // metres: an ankle higher than this over the body's feet is not on the floor
  const STILL_SPEED = 0.2; // m/s: slower, a foot smears along its facing
  const SMEAR_STEP = 0.04; // metres a sliding contact moves between smears
  // the field's walls as paint has them (the place's half: the arena, slice
  // 1); a body's centre this close to one brushes it
  const wallAt = () => Place.current().half, WALL_REACH = 0.45;
  const BODY_WALL = { w: 0.2, h: 0.3, y: 1.2 }; // metres: the patch of wall a body brushes (a shoulder's), its middle's height
  const PIECE_PATCH = 0.04, LYING_PATCH = 0.12; // metres: the radius of floor a piece, a lying body, touches
  // id (a body's or a piece's) → { soles, lands (each foot's landings counted, last frame), prev (its place), slide, wall, surface, lie, side, sideKey }
  const smearers = new Map();
  function smearer(id) {
    let r = smearers.get(id);
    if (!r) smearers.set(id, (r = { soles: [Paint.sole(), Paint.sole()], lands: [null, null], prev: null, slide: Paint.track(), wall: Paint.track(), surface: 0, lie: Paint.track(), side: Paint.track(), sideKey: "" }));
    return r;
  }
  // The feet of body `id` (walker record `walker`, drawn by `bones`, at
  // `pos` facing `yaw`, moving at `vel`): a foot newly planted smears and
  // prints; `sliding` (a boost on the floor) smears under both feet. (Slice
  // 3) On the top under its feet, a deck's or the ground's.
  function smearFeet(id, walker, bones, pos, yaw, vel, grounded, sliding, hasFoot) {
    const r = smearer(id), fx = -Math.sin(yaw), fz = -Math.cos(yaw), sp = Math.hypot(vel[0], vel[2]);
    const dir = sp > STILL_SPEED ? [vel[0] / sp, vel[2] / sp] : [fx, fz];
    const slide = Paint.moved(r.slide, pos[0], pos[2], grounded && sliding, SMEAR_STEP), on = { y: pos[1] };
    for (let n = 0; n < 2; n++) {
      // (a landing counted since the last frame: a slow frame may hold a whole step)
      const f = walker && walker.feet && walker.feet[n], lands = (f && f.lands) || 0, planted = r.lands[n] !== null && lands !== r.lands[n];
      r.lands[n] = lands;
      if (!grounded || footBones[n] < 0 || !hasFoot(n) || !(planted || slide)) continue;
      const b = 16 * footBones[n];
      if (bones[b + 13] > pos[1] + FOOT_DOWN) continue;
      const cells = Paint.rect(bones[b + 12] + fx * FOOT_AHEAD, bones[b + 14] + fz * FOOT_AHEAD, fx, fz, FOOT_W, FOOT_L);
      if (planted) { const pr = Paint.plant(paint, r.soles[n], cells, dir, on); if (id === PLAYER && pr.printed > 0) addSign([bones[b + 12], pos[1], bones[b + 14]], "blood"); } // (weather, slice 8: a bloody print)
      else if (Paint.smearFloor(paint, cells, slide, on).painted >= Paint.LOAD_MIN) { r.soles[n].load = Paint.PRINT_STEPS; r.soles[n].look = 0; }
    }
  }
  // Something of record `r` at (x, y, z) beside a wall (`near`: touching
  // it) smears that wall's `cells` (made by `cellsAt(along, up)`) as it
  // moves along.
  function smearWallAt(r, x, y, z, near, cellsAt) {
    const dx = wallAt() - Math.abs(x), dz = wallAt() - Math.abs(z);
    const surface = dx <= dz ? (x > 0 ? 1 : 2) : z > 0 ? 3 : 4;
    if (surface !== r.surface) { r.surface = surface; r.wall.at = null; }
    const along = surface <= 2 ? z : x, d = Paint.moved(r.wall, along, y, near, SMEAR_STEP);
    if (d) Paint.smearWall(paint, surface, cellsAt(along, y), d);
  }
  const bodyWall = (along, up) => Paint.rect(along, up, 0, 1, BODY_WALL.w, BODY_WALL.h);
  const pieceWall = (along, up) => Paint.patch(along, up, PIECE_PATCH);
  // Whether a body (record `rec`) still has its foot n (0 left, 1 right).
  const SIDES = ["left", "right"];
  const hasFootOf = (rec) => (n) => !rec.legs || !rec.legs[SIDES[n]] || rec.legs[SIDES[n]].foot > 0;
  // (slice 3) body or piece `id`'s voxels as placed this frame, for Paint.pickup
  function placedView(id) {
    const e = id === PLAYER ? playerBody : cuttable.get(id);
    return e && e.placed && e.rigid ? { world: e.rigid.world, get shape() { return e.shape; } } : null;
  }
  const PICKUP_REACH = 0.05; // m: how far past its patch a lying body's voxels take up what it lies in
  // (slice 3) Something of record `r` (body or piece `id`) lying on a top at
  // `at` (world) in a patch of `radius` m: as it moves, it smears what it
  // lies in, and its voxels there take some up. `on` false: it has left
  // the top.
  function smearLying(r, id, at, radius, on) {
    const d = Paint.moved(r.lie, on ? at[0] : 0, on ? at[2] : 0, on, SMEAR_STEP);
    if (!d) return;
    const res = Paint.smearFloor(paint, Paint.patch(at[0], at[2], radius), d, { y: at[1] });
    if (res.painted) Paint.pickup(paint, id, placedView(id), at, radius + PICKUP_REACH, res.look ?? 0);
  }
  // (slice 3) A ragdoll's contacts this step (`touch`, `touchAt`: Ragdoll's
  // ways, 0 a top, 1..4 a face looking −x, +x, −z, +z): on a top it smears
  // as it lies (smearLying); against the field's walls it smears them;
  // against a block's side it smears that face.
  const FIELD_WALL_NEAR = 0.06; // m: a contact this near the field's edge is on its wall
  function smearTouch(r, id, touch, touchAt, radius) {
    const at = touch & 1 ? touchAt[0] : null;
    smearLying(r, id, at, radius, !!at);
    let way = 0;
    for (let w = 1; w <= 4 && !way; w++) if (touch & (1 << w)) way = w;
    const t = way ? touchAt[way] : null, k = way <= 2 ? 0 : 2;
    if (t && Math.abs(t[k]) >= wallAt() - FIELD_WALL_NEAR) {
      // (pieces stop a little short of the drawn walls: touching is brushing)
      smearWallAt(r, t[0], t[1], t[2], true, pieceWall);
      r.sideKey = "";
      return;
    }
    r.wall.at = null;
    if (!t) { r.side.at = null; r.sideKey = ""; return; }
    // a block's side face: (k, side, plane), cells along its u (z or x) and v (up)
    const face = { k, side: way === 2 || way === 4 ? 1 : -1, plane: t[k] }, key = `${k} ${face.side} ${Math.round(t[k] * 50)}`;
    if (key !== r.sideKey) { r.sideKey = key; r.side.at = null; }
    const u = k === 0 ? t[2] : t[0], d = Paint.moved(r.side, u, t[1], true, SMEAR_STEP);
    if (d) Paint.smear(paint, face, Paint.patch(u, t[1], radius), d);
  }
  // (slice 3) Body `id` (at `p`) on the ground, one rule for both bodies:
  // limp, its ragdoll's contacts smear (smearTouch); down, crawling, rolling
  // or rising (or the clone dead, `dead`), where it lies on the top under it.
  function smearDown(id, p, dead) {
    const r = smearer(id), L = limps.get(id);
    if (L && L.rd && !L.rd.asleep) { smearTouch(r, id, L.rd.touch | 0, L.rd.touchAt, LYING_PATCH); return; }
    const e = id === PLAYER ? playerBody : cuttable.get(id);
    const lying = !!((dead || Down.lying(downOf(id))) && e && e.placed && e.centre[1] < p[1] + 0.4);
    smearLying(r, id, lying ? [e.centre[0], p[1], e.centre[2]] : null, LYING_PATCH, lying);
  }
  // This frame's smears: the player's and the clone's feet and walls, the
  // bodies on the ground, and the moving pieces (`listed`) on the tops,
  // walls and block sides.
  function smearFrame(dt, posed, listed) {
    if (posed && playerPose.pos) {
      const p = playerRoot.pos, r = smearer(PLAYER), down = Down.lying(downOf(PLAYER));
      smearFeet(PLAYER, playerPose.feet, posed.bones, p, playerRoot.yaw, player.v, player.ground && !down, !!player.boost, hasFootOf(playerRec));
      smearWallAt(r, p[0], p[1] + BODY_WALL.y, p[2], !down && Math.min(wallAt() - Math.abs(p[0]), wallAt() - Math.abs(p[2])) <= WALL_REACH, bodyWall);
      smearDown(PLAYER, player.p, false);
    }
    for (const n of npcs.values()) if (sets.has(n.id) && n.bones) {
      const p = n.state.pos, r = smearer(n.id), vel = [0, 0, 0], down = !!n.pose.down || Down.lying(downOf(n.id));
      if (r.prev && dt > 0) for (let k = 0; k < 3; k++) vel[k] = (p[k] - r.prev[k]) / dt;
      r.prev = p.slice();
      smearFeet(n.id, n.pose.feet, n.bones, p, n.pose.yaw, vel, !down && !n.walker.air, !!n.state.dash, hasFootOf(n.rec));
      smearWallAt(r, p[0], p[1] + BODY_WALL.y, p[2], !down && Math.min(wallAt() - Math.abs(p[0]), wallAt() - Math.abs(p[2])) <= WALL_REACH, bodyWall);
      smearDown(n.id, p, !!n.pose.down);
    }
    for (const piece of listed) {
      const sim = piece.sim, r = smearer(piece.id);
      const touch = sim && !sim.asleep ? sim.touch | 0 : 0;
      smearTouch(r, piece.id, touch, sim ? sim.touchAt : [], PIECE_PATCH);
    }
    if (smearers.size > listed.length + 2) {
      const live = new Set(listed.map((pc) => pc.id));
      for (const id of smearers.keys()) if (id !== PLAYER && !npcs.has(id) && !live.has(id)) smearers.delete(id);
    }
  }

  // ---- the flail's chain (the flail, slice 1; chain.js) ----
  // Every drawn body showing a weapon whose row has a chain (held, on the
  // rack, stowed, lying or thrown) hangs its head on its chain from where
  // it is drawn this frame: each such body's chain state by body id, its
  // head drawn as CHAIN_ID + 32 × id and its links the ids after it.
  const CHAIN_ID = 6000000, chains = new Map(), chainModels = new Map();
  let chainAt = null;
  // The weapon id body `id` shows (its item's weapon, or the weapon itself).
  function shownWeapon(id) {
    const k = itemShown.get(id);
    if (typeof k !== "string") return null;
    if (!k.startsWith("item:")) return k;
    const item = k.split(":")[1];
    return itemWeapon.get(Number(item)) || itemWeapon.get(item) || null;
  }
  function chainModel(key, cells) {
    let m = chainModels.get(key);
    if (!m) {
      const set = Voxels.create();
      for (const v of cells) Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
      m = { set };
      chainModels.set(key, m);
    }
    return m;
  }
  // (the flail, slice 4: the wrap) What the chain of drawn body `id`
  // wraps: a fighter's held flail's, the other fighter's held and stowed
  // weapons and shields (foeSolids), each swollen by the chain's half
  // thickness (flail.link_mm); a racked, worn or dropped one's, nothing.
  function chainObstacles(id) {
    const f = id === SWORD || id === PLAYER_OFF ? fp : id === CLONE_SWORD || id === CLONE_OFF ? cb.f : null;
    return f ? Chain.obstaclesOf(foeSolids(f), flailKnobs.linkMm / 1000) : null;
  }
  function chainFrame(bodies, now) {
    if (!arms || voxelMm === null) return;
    const metres = (voxelMm || 25) / 1000, dt = chainAt === null ? 0 : (now - chainAt) / 1000;
    chainAt = now;
    const b0 = Place.current(), ground = b0 ? (x, z, y) => Place.groundAt(b0, x, z, y) : null;
    const seen = new Set();
    for (const b of bodies.slice()) {
      if (b.id >= CHAIN_ID) continue;
      const weapon = shownWeapon(b.id), row = weapon && arms.weapons[weapon], chain = Chain.of(row);
      if (!chain) continue;
      seen.add(b.id);
      const anchor = Chain.anchorOf(chain, b.bones, metres);
      let s = chains.get(b.id);
      if (!s || s.weapon !== weapon) {
        s = Object.assign(Chain.create(chain, anchor), { weapon, bones: [] });
        chains.set(b.id, s);
      } else Chain.step(s, chain, anchor, dt, ground, chainObstacles(b.id));
      // (the sound pass, slice 3: the chain newly bent over a blade or a rim: it wrapped it)
      const bent = s.piv ? s.piv.filter(Boolean) : [];
      if (bent.length > (s.bentHeard || 0)) chainWrapped(b.id, s, bent[bent.length - 1].key, dt);
      s.bentHeard = bent.length;
      flailSense(b.id, s, dt); // (slice 2: the head noted for the body that swings it)
      const ids = CHAIN_ID + 32 * b.id;
      for (let i = 0; i <= chain.links; i++) if (!s.bones[i]) s.bones[i] = new Float32Array(16);
      const head = chainModel(`head:${weapon}`, Chain.headCells(chain));
      if (showRackModel(ids, `chain:head:${weapon}`, head.set)) bodies.push({ id: ids, bones: Chain.headMatrix(s, chain, metres, s.bones[0]), rest: swordRest, hide: NO_HIDE, clear: b.clear });
      const cells = Chain.linkLength(chain, metres), link = chainModel(`link:${cells}`, Chain.linkCells(cells));
      for (let i = 0; i < chain.links; i++) {
        if (showRackModel(ids + 1 + i, `chain:link:${cells}`, link.set)) bodies.push({ id: ids + 1 + i, bones: Chain.linkMatrix(s, chain, metres, i, s.bones[i + 1]), rest: swordRest, hide: NO_HIDE, clear: b.clear });
      }
    }
    for (const id of Array.from(chains.keys())) if (!seen.has(id)) chains.delete(id);
  }

  // ---- the flail swung (the flail, slice 2; flail.js) ----
  // Per fighter id: what its held flail is doing (Flail.create's, with
  // { row, hand, body (the drawn body its chain hangs from: chains' key),
  // fig (Flail.figures), tau (its arm's push now) }). Slice 3's blows read
  // the head from here: `flailStates.get(id).head` ({ at, v, speed }) and
  // `.mode` ("idle" | "swing" | "spin" | "release" | "jab").
  const flailStates = new Map(), flailClock = { now: 0, dt: 0 };
  // Item matrix `m` of fighter `id`'s carried `row` in `hand`: a flail's
  // turned by its wrist's circle (Flail.drive), its state kept up to its
  // swing (Flail.frame); any other row as it is. Only the main drawn item
  // (SWORD, CLONE_SWORD: of two, the right's) is driven.
  function flailRoll(id, row, m, hand) {
    if (!arms || !hand || !Flail.is(row) || (id !== PLAYER && !npcs.has(id))) return m;
    if (hand === "left" && Weapons.pair(holds, id) && !wears(id)) return m;
    const f = id === PLAYER ? fp : cb.f, now = flailClock.now;
    let fs = flailStates.get(id);
    // (a new flail: the spin's way mirrored in the left hand)
    if (!fs || fs.row !== row || fs.hand !== hand) flailStates.set(id, (fs = Object.assign(Flail.create(hand === "left" ? -1 : 1), { row, hand })));
    fs.seen = now; // (drawn this frame: the HUD's spin is this one's)
    const swing = f.swing && f.swing.hand === hand ? f.swing : null;
    Flail.frame(fs, swing, swing ? Attack.phase(swing, now).stage : null, now);
    fs.body = id === PLAYER ? SWORD : CLONE_SWORD;
    fs.fig = Flail.figures(row, arms.materials);
    fs.tau = Live.push(1, windStrength(id, now), muscleOf(id));
    const chain = Chain.of(row), metres = (voxelMm || 25) / 1000;
    const gripM = (Number(row.grip_mm) || 0) / 1000 + metres / 2;
    // (slice 3: the haft as drawn, for the head's blows: its turn, the
    // drawn matrix over the posed one)
    fs.m0 = Float64Array.from(m);
    const out = Flail.drive(fs, m, { chain, metres, gripM, tau: fs.tau, fig: fs.fig, now, dt: flailClock.dt, k: flailKnobs, c: chains.get(fs.body) });
    fs.m1 = Float64Array.from(out);
    fs.drawnAt = now;
    return out;
  }

  // ---- the flail's head's blows (the flail, slice 3; Flail.line, game/src/flail.rs) ----
  // Per fighter id: its head's bookkeeping (Live.tracker, with `prev`: last
  // frame's sample, Flail.sample's, and each body's place then, and `at`,
  // its time); and the head's blows sent and not yet answered, oldest
  // first (each by a `flailed` frame or an `fstrike:` / `flive:` refusal).
  const flailTrackers = new Map(), flailSent = [], flailHeadM = new Float32Array(16);
  // Where body `id` is (its root, world m), for a path relative to it.
  const rootAt = (id) => (id === PLAYER ? playerRoot : npcs.has(id) ? npcs.get(id).root : null);
  // Fighter `f`'s flail's head this frame (after its chain is stepped,
  // chainFrame): met with the other fighter or its own wielder (the same
  // physics: a head come back off plate, a swing stopped short) at the
  // live weapon's speed and more (Live.may: once a pass, REPEAT_MS apart,
  // MIN_SPEED, relative to the body met), an `fstrike` line goes (swung,
  // spun or let go) or an `flive` (carried, or a jab's head) with the
  // haft as drawn, the head's centre and the chain's points; its blow is
  // awaited and heard as a live contact's.
  function flailBlows(f, now) {
    let tr = flailTrackers.get(f.id);
    if (!tr) flailTrackers.set(f.id, (tr = Live.tracker()));
    const fs = flailStates.get(f.id), c = fs ? chains.get(fs.body) : null;
    if (!fs || !c || fs.seen !== flailClock.now || !f.bones || !rig || !arms) { tr.prev = null; return; }
    const chain = Chain.of(fs.row), metres = (voxelMm || 25) / 1000;
    if (!chain || c.n !== chain.links) { tr.prev = null; return; }
    // (the haft as drawn: the posed blade turned as the wrist turned it)
    let haft = Attack.blade(rig, f.bones, fs.row, fs.hand);
    if (fs.m0 && fs.m1 && fs.drawnAt === flailClock.now) {
      const turn = Mat.multiply(fs.m1, Mat.invert(fs.m0)), at = (p) => Chain.apply(turn, p);
      haft = { base: at(haft.base), tip: at(haft.tip) };
    }
    const here = Flail.sample(haft, Flail.centreOf(c, chain, metres, flailHeadM), c);
    const places = new Map();
    for (const id of [f.id, f.other]) { const r = rootAt(id); if (r && r.pos) places.set(id, r.pos.slice()); }
    const prev = tr.prev, span = prev ? now - prev.at : 0;
    tr.prev = { s: here, places, at: now };
    if (!prev || !(span > 0) || span > 200 || !net || !net.connected()) return;
    const row = Flail.headRow(fs.row), reach = Cut.reach(row, voxelMm || 25, false);
    // (the place's matter: the head's ball come into a wall, the floor or a
    // block at speed is the weapon meeting it, a `stone` line as a live
    // weapon's, its attack `flail`: the server weighs the head's own mass
    // at its speed, slice 4; once a pass, as a body)
    const place = Place.current(), radius = row.zones[0].half_thickness_mm / 1000;
    const into = place ? Live.outPoint(here.head, place) : null, wasIn = place ? Live.outPoint(prev.s.head, place) : null;
    if (into) {
      const n = into.normal, vh = [0, 1, 2].map((k) => ((here.head[k] - prev.s.head[k]) * 1000) / span);
      const inward = vh[0] * n[0] + vh[1] * n[1] + vh[2] * n[2];
      if (Live.may(tr, "stone", into.depth > -radius && !(wasIn && wasIn.depth > -radius), inward, now)) {
        Live.sent(tr, "stone", now);
        const d = [0, 1, 2].map((k) => here.tip[k] - here.base[k]), l = Math.hypot(d[0], d[1], d[2]) || 1;
        const at = here.head.map((x, k) => x + n[k] * radius);
        wallHeard(f.id, fs.hand, at, inward, into.surface, c.weapon, fs.row, { block: into.block, blunt: true }); // (the sound pass, slice 3: a blunt head)
        net.send(Live.stoneLine(f.id, fs.hand, "flail", "tip", vh, d.map((x) => x / l), into.surface, n, blockNamed(into.block)));
        scuffAt(into.block, at, n);
      }
    }
    const all = placedAll();
    for (const id of [f.other, f.id]) {
      const v = all.find((b) => b.id === id), at = places.get(id), was = prev.places.get(id);
      if (!v || !v.placed || !at || !was) continue;
      const s0 = Flail.moved(prev.s, [0, 1, 2].map((k) => at[k] - was[k])), s1 = here;
      const h0 = Flail.headBlade(s0), h1 = Flail.headBlade(s1);
      const vel = [0, 1, 2].map((k) => ((s1.head[k] - s0.head[k]) * 1000) / span), speed = Math.hypot(vel[0], vel[1], vel[2]);
      const touching = Bout.firstTouch(h0, h1, [v], reach, [], row) >= 0;
      if (!Live.may(tr, id, touching, speed, now)) continue;
      const target = strikeTarget(v);
      if (!target) continue;
      const word = fs.mode === "idle" || fs.mode === "jab" ? "flive" : "fstrike", hand = Weapons.pair(holds, f.id) ? fs.hand : null;
      let line = null;
      try {
        line = Flail.line(Cut.request(f.id, c.weapon, "flail", "blunt", speed, 0, span, [s0, s1], [target], undefined,
          { attacker: windClaim(f.id, now), bodies: target.pose ? [[id, windClaim(id, now)]] : [] }, hand), word, [s0, s1]);
      } catch (e) {
        logOnce("flail", e);
      }
      if (!line || !net.send(Respawn.tail(line, enemy))) continue;
      Live.sent(tr, id, now);
      const sent = { targets: new Set([id]), at: s1.head, charge: 0, blunt: true, contact: "blunt", travel: vel, by: f.id, weapon: c.weapon, met: false };
      flailSent.push(sent);
      awaitBlow(sent, now);
      contactFelt(sent, { by: f.id, samples: [h0, h1], bodies: [v], reach, solids: [], row, weapon: c.weapon, travel: vel, charge: 0, momentum: liveGuess(c.weapon, vel), flinch: true }, now); // (instant hits, slice 2)
    }
  }
  // (the sound pass, slice 3) The chain of drawn body `id` (state `s`,
  // stepped by `dt`) newly wrapped the other fighter's solid `key`
  // (Chain.obstaclesOf's: `<solid>:z<zone>` a weapon's, `<solid>:e<edge>` a
  // shield's rim): heard at the head, by what it wrapped, as fast as the
  // head went; at most once in WRAP_GAP_MS.
  const WRAP_GAP_MS = 400;
  function chainWrapped(id, s, key, dt) {
    const f = id === SWORD || id === PLAYER_OFF ? fp : id === CLONE_SWORD || id === CLONE_OFF ? cb.f : null;
    if (!f || !arms || !SoundEvents.due(layers.last, `wrap:${id}`, performance.now(), WRAP_GAP_MS)) return;
    const k = String(key), held = Bout.wielded(arms, holds, f.other)[Number(k.split(":")[0])];
    const met = held ? SoundEvents.itemFacts(held.weapon, SoundEvents.metPart(held.row, null), gramsOf(held.weapon)) : null;
    const j = 3 * s.n, fs = flailStates.get(f.id);
    noiseAt("chain", [s.p[j], s.p[j + 1], s.p[j + 2]], undefined, f.id, 1, { stage: "wrap", speed: Chain.headSpeed(s, dt), weight: fs && fs.fig ? fs.fig.head * 1000 : null, material: met && met.material, shield: k.includes(":e") || !!(met && met.shield) });
  }
  // (slice 3) Each frame: each fighter's drawn flail heard as a held sound
  // on its head while its chain moves (the links' rattle) or it spins (the
  // whirr, by the head's speed and the spin's share), let go when it hangs
  // still or is not drawn; its noise raised as it starts, and while it
  // spins every FLAIL_NOISE_MS, further the faster (the clone hears it).
  const FLAIL_NOISE_MS = 500, FLAIL_STILL = 0.6, flailNoiseAt = new Map();
  function flailSoundFrame(now) {
    for (const [id, fs] of flailStates) {
      const on = (id === PLAYER || npcs.has(id)) && now - (fs.seen ?? -Infinity) < 100 && !!fs.head;
      const spin = on && (fs.mode === "spin" || fs.mode === "release"), speed = on ? fs.head.speed || 0 : 0;
      const facts = on && (spin || speed > FLAIL_STILL) ? { by: id, speed, links: speed, spin, share: fs.share || 0, weight: fs.fig ? fs.fig.head * 1000 : null } : null;
      heldSound(`flail:${id}`, "flail", on ? fs.head.at : null, facts, { kind: "chain", facts: facts ? { ...facts } : null });
      if (spin && now - (flailNoiseAt.get(id) ?? -Infinity) > FLAIL_NOISE_MS) {
        flailNoiseAt.set(id, now);
        noiseAt("chain", fs.head.at, Noise.KINDS.chain * (1 + 2 * (fs.share || 0)), id, 1, undefined, false);
      }
    }
    for (const key of rangedHeld.keys()) if (key.startsWith("flail:") && !flailStates.has(Number(key.slice(6)))) heldSound(key, "flail", null, null);
  }
  // After chain state `c` of drawn body `body` is stepped by `dt`: the
  // head noted on the flail state whose chain it is.
  function flailSense(body, c, dt) {
    for (const fs of flailStates.values()) if (fs.body === body) Flail.sense(fs, c, dt, Flail.most(fs.fig, fs.tau));
  }
  // The arm's give to fighter `id`'s flail's chain this frame (`row` the
  // row it carries in `hand`, `bones` its last posed bones, `yaw` its
  // heading): { hand, yaw, pitch } for Attack.lagArm, eased; toward none
  // while a swing other than its spin runs (the haft goes where the swing
  // says); null for any other row.
  function flailPull(id, row, hand, bones, yaw, dt) {
    const fs = flailStates.get(id);
    if (!fs || fs.row !== row || fs.hand !== hand || !bones || !Flail.is(row)) return null;
    const c = chains.get(fs.body), hb = hand === "left" ? leftHandBone : handBone, sh = shoulderAt(bones, hand);
    if (!c || hb < 0 || !sh) return null;
    const pulls = fs.mode === "idle" || fs.mode === "spin";
    const delta = pulls ? Flail.pull(fs, c.anchor, fs.fig, fs.tau, flailKnobs) : [0, 0, 0];
    const turn = Flail.armTurn(delta, sh, [bones[16 * hb + 12], bones[16 * hb + 13], bones[16 * hb + 14]], yaw);
    return { hand, ...Flail.ease(fs, turn, dt) };
  }

  // A model (no origins: each part on its own) drawn as body `id`. (Perf 1:
  // headless, nothing is made for it.)
  function showModel(id, set) {
    if (!HEADLESS) showBody(id, set, Voxels.exposed(set, null, null));
  }
  // A body's drawn instances, uploaded, with its paint put back on them.
  function showBody(id, set, exposed) {
    if (HEADLESS) return; // (perf 1: nothing drawn)
    const index = new Map();
    const p = exposed.positions;
    for (let i = 0; i < exposed.count - exposed.caps; i++) index.set(Paint.key(exposed.parts[i], p[3 * i], p[3 * i + 1], p[3 * i + 2]), i);
    drawn.set(id, { exposed, index });
    Render.setBody(renderer, id, exposed);
    tintBody(id, Paint.bodyPaint(paint, id).keys());
  }

  // Tints the instances of body `id` for the voxel keys `keys` from its
  // paint now (in place: no rebuild).
  function tintBody(id, keys) {
    const d = drawn.get(id);
    if (!d) return;
    const changes = [], c = d.exposed.colors;
    for (const k of keys) {
      const i = d.index.get(k);
      if (i === undefined) continue; // hidden: kept in the paint, shown if a cut opens it
      const level = Paint.bodyLevel(paint, id, k), look = Paint.bodyLook(paint, id, k);
      // (performance pass, slice 2: and the level and look, for a skin the renderer shades: Render.setLook)
      changes.push({ i, rgb: Paint.tint([c[3 * i], c[3 * i + 1], c[3 * i + 2]], level, look), paint: Math.max(0, Math.min(3, level | 0)) | (Math.max(0, Math.min(3, look | 0)) << 2) });
    }
    Render.tintBody(renderer, id, changes);
  }

  // This frame's paint on screen: the tints that changed and the arena's
  // changed cells.
  function paintFrame() {
    const t0 = performance.now();
    for (const [id, keys] of Paint.takeTints(paint)) tintBody(id, keys);
    bloodCost.upload += Render.paintArena(renderer, Paint.takeTexels(paint), paint.walls) || 0;
    bloodCost.ms += performance.now() - t0;
  }

  // The stretch of the weapon inside the bodies the strike named, painted
  // on the voxels of its model (weapon id `weaponId`, row `weapon`) in that
  // stretch along it (the sword's: its blade voxels, x −1 and 0): kept by
  // strike id until the strike's reply, and painted only if it removed
  // something (Paint.stainKeep: a blow that only bruises leaves the weapon
  // clean; a refused strike paints nothing; a late reply still paints).
  // Only a fighter whose weapon `paints` (the player's: body 100).
  function paintBlade(f, c, blade, weaponId, weapon, reach) {
    if (!f.paints) return;
    // (only the item body 100 carries takes stains: the other of two shows
    // its kept ones and gains none, 3D-1 call 15)
    if (c.swing.item !== undefined && c.swing.item !== null && bladeItem !== null && c.swing.item !== bladeItem) return;
    const model = models.get(weaponId);
    if (!model || !model.cells.length) return; // (the gloves and the bare fist: nothing to paint)
    let t0 = Infinity, t1 = -Infinity;
    for (const v of placedBodies(f)) {
      if (!f.cut.targets.has(v.id)) continue;
      const s = Cut.contactSpan(blade, v.rigid, v.rigid.count, reach);
      if (s) { t0 = Math.min(t0, s.t0); t1 = Math.max(t1, s.t1); }
    }
    if (t1 < 0) return;
    const keys = Weapons.stretch(model.cells, weapon, voxelMm || 25, t0, t1).map((v) => Paint.key(v.part, v.x, v.y, v.z));
    const now = Paint.stainKeep(stains, Bout.key({ owner: f.id, id: c.swing.id }), keys);
    if (now.length) Paint.paintBlade(paint, now);
  }

  // Places a cuttable body with `bones` (Cut.place) and finds its bounding
  // sphere and top.
  // (blood on armour) Body `id`'s armour shell (`set`, dressSet's) as drops
  // meet it and paint runs on it, drawn as body SHELL + id: placed with its
  // body's bones only when a drop comes near (shellWorld), its shape made
  // when paint first runs on it.
  function shellEntry(id, set, bodySkin) {
    const rigid = Cut.rigid(set, bodySkin, (voxelMm || 25) / 1000), shapeOrigins = origins;
    return {
      id: SHELL + id, rigid, voxels: rigid.voxels, seq: -1,
      get shape() { return this.shaped || (this.shaped = Paint.shape(rigid.voxels, Voxels.shownIndex(set, shapeOrigins), shapeOrigins)); },
    };
  }
  // Body entry `v`'s shell's voxels where they are this frame (placed again
  // only when its body was).
  function shellWorld(v) {
    const s = v.shell;
    if (s.seq !== v.placeSeq && v.bonesAt) { Cut.place(s.rigid, v.bonesAt); s.seq = v.placeSeq; }
    return s.rigid.world;
  }
  function placeBody(v, bones) {
    v.bonesAt = bones; // (blood on armour: its shell placed with them when a drop comes near)
    const w = Cut.place(v.rigid, bones), half = (voxelMm || 25) / 2000;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < v.rigid.count; i++) {
      const x = w[3 * i], y = w[3 * i + 1], z = w[3 * i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    v.centre = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    v.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + half * Math.sqrt(3);
    v.top = y1 + half;
    v.placed = v.rigid.count > 0 && Number.isFinite(v.radius);
    v.placeSeq = (v.placeSeq || 0) + 1; // (placed again: what was kept of its placement is stale)
  }

  // Sends fighter `f`'s strike for the contact at `u` of the active stage
  // (`first`: on the active stage's first frame), built by Bout.strikeLine
  // against the bodies it may hit (placedBodies) as they are drawn now.
  function sendStrike(f, now, weapon, u, first) {
    const swing = f.swing, cut = f.cut;
    let out, foe;
    try {
      // (`holds`: the hand the line names when what is held leaves it in doubt, 3D-1)
      foe = foeOfStrike(f, now);
      out = Bout.strikeLine(f, {
        rig, bodies: placedBodies(f), target: strikeTarget, voxelMm: voxelMm || 25, thrustCos, pathSamples: PATH_SAMPLES, foe,
        meet: meetKnobs(), // (solid bodies, slice 3: its grip and forearm name bodies too)
        arm: armNear(f, weapon),
        winds: (id) => windClaim(id, now), // (none written while both are fresh)
        holds,
      }, now, weapon, u, first);
    } catch (e) {
      logOnce("strike", e);
      cut.sentAt = now; // (tried: not again every active frame)
      return;
    }
    if (!out) return;
    cut.travel = out.travel;
    // where its blow sounds if it lands, as loud as its charge and head
    cut.at = out.at;
    cut.charge = out.charge;
    cut.blunt = out.blunt;
    cut.sentAt = now;
    cut.uAt = out.uAt;
    cut.uEnd = out.uEnd;
    cut.spanMs = out.spanMs; // (a clash's meeting: Bout.clashed)
    // (which of the other's held items its path meets first: a clash gives
    // and sounds at that one's hand, Bout.metSolid)
    const metAt = foe ? Bout.metWhere(out.samples, foe.solids, weapon) : null;
    cut.met = metAt ? metAt.solid : null;
    cut.metAlong = metAt ? metAt.along : null; // (where along it: which part of it sounds, the sound project)
    cut.targets = new Set(out.targets.map((t) => t.body));
    // (how it meets, for its sound: a point where its first contact thrusts)
    cut.contact = out.blunt ? "blunt" : out.samples[0] && out.samples[0].thrust ? "point" : "edge";
    const t = Bout.tag(f), struck = mortals.get(f.other);
    if (struck.brk.hinges.length) keepLast(hingeSnaps, Bout.key(t), Rig.snapshot(struck.brk.hinges)); // (where its pieces leave from)
    // (solid bodies, slice 3: which way its edge faces, for the server to
    // judge a blade landing flat, 0 0 0 with no edge: the line's ` x` tail,
    // before ` e`; with it the server meets with all of the weapon, its
    // grip and forearm too, as wholeOf has found the bodies)
    const ed = (f.bones && Attack.edge(rig, f.bones, weapon, swing.hand)) || [0, 0, 0];
    const line = `${out.line} x ${ed.map((x) => Math.round(x * 1000)).join(" ")}`;
    cut.pending = !!net && net.send(Respawn.tail(line, enemy));
    if (cut.pending) {
      Cut.sent(replies, t);
      awaitBlow(cut, now);
      // (instant hits, slice 2: felt now, from what this page draws; the
      // hit-pause only while the swing runs, as the reply's was)
      const st = Attack.phase(swing, now).stage;
      contactFelt(cut, {
        by: f.id, samples: out.samples, bodies: placedBodies(f).filter((v) => cut.targets.has(v.id)), reach: Cut.reach(weapon, voxelMm || 25, Attack.drivesIn(swing, weapon)),
        solids: foe ? foe.solids : [], row: weapon, weapon: swing.weapon, travel: out.travel, charge: out.charge, momentum: swingGuess(swing, out.charge),
        swing: st === "windup" || st === "active" ? swing : null, stomp: Attack.isStomp(swing), flinch: true,
        predict: true, key: Bout.key(t), edge: ed, // (slice 3: a clicked swing's or thrust's surface cut)
      }, now);
    }
    // (the server lowers a striking body's guard when the striking item is
    // a guarding one: told up again if held; a strike of the other hand
    // leaves it as it is, stage 3D-3)
    if (cut.pending && swingLowers(f.id, cut.swing ? cut.swing.hand : undefined)) Guard.struck(f.id === PLAYER ? playerGuard : (npcs.get(f.id) || cb).guard); // (deathmatch, slice 4: an npc's own)
  }
  // A placed body `v` as a strike's target (Bout.strikeLine's `target`): the
  // clone or the player as it is drawn now, a piece (kind 1) or a corpse
  // (kind 0) where it is;
  // null for any other.
  function strikeTarget(v) {
    if (npcs.has(v.id)) { const n = npcs.get(v.id); return Clone.target(n.state, n.angles, n.root, n.id); }
    if (v.id === PLAYER) return playerTarget();
    const rec = pieces.pieces.get(v.id);
    // (bodies, slice 1: a ragdoll by its folded pose now)
    return rec && (rec.kind === 1 || rec.kind === Pieces.BODY) ? { body: v.id, ...Pieces.target(rec) } : null; // (a corpse, stage 3E, is cut as a piece is)
  }

  // The player as a strike target (the clone's and H's): its pose as it is
  // drawn (its root, Motion.root: lowered and tilted in a posture), with the
  // angles it was last posed with.
  const playerTarget = () => Clone.target(playerPose, playerAngles, playerRoot, PLAYER);

  // K and L: the clone is told to swing `kind` ("light" or "heavy") at the
  // player (see the header): an order for its fighter, taken by its next
  // frame's Attack.step, unless its swing runs or an order waits (then
  // nothing). Passive, within FACE_RANGE of the player it is turned to face
  // them now. Nothing when the rig, the player's place or the clone's
  // swing row is not known.
  function cloneOrder(kind, now) {
    if (!rig || !playerPose.pos || !sets.has(CLONE)) return;
    // (its weapon hand's, Clone.weapon, 3D-1; holding nothing, the bare fist's)
    const hand = cloneHandFor(), held = heldOf(swingOf(CLONE, kind, hand, cb.f.grasp));
    if (!held) return console.warn(`test swing: no ${kind} attack for what the clone holds`);
    const p = playerPose.pos, dx = p[0] - cb.state.pos[0], dz = p[2] - cb.state.pos[2];
    // (a heavy held through its windup, stretched when tired (R6), and half
    // the charge time: charge 0.5)
    const holdMs = kind === "heavy" ? Mind.chargeHold(Wind.windup(held.def, windStrength(CLONE, now), windKnobs), charging.chargeMs / 2) : 0;
    // (not while its swing runs or an order waits: Bout.give)
    if (!Bout.give(cb.f, { kind, holdUntil: now + holdMs, height: playerAim(), hand })) return;
    // (passive only: fighting, the mind's `face` turns it, at its turn rate)
    if (!fighting && Math.hypot(dx, dz) <= FACE_RANGE) cb.pose.yaw = cb.state.yaw = Math.atan2(-dx, -dz);
  }
  // N (a testing aid, 3D-1 call 16; four loadouts, stage 3D-3): the
  // clone's next loadout (Clone.loadoutStep) sent, and named on the HUD's
  // top line.
  function cloneLoadout(now) {
    const step = Clone.loadoutOrder({ holds, rack, panel: input.panel, swinging: !!cb.f.swing, connected: !!net && net.connected() });
    if (!step) return;
    if (step.error) return Panel.error(panel, step.error);
    if (!step.line) { loadoutNote = { text: step.note, since: now, item: null }; return; }
    if (!net.send(step.line)) return;
    if (step.item !== null) Rack.swapSent(swaps, CLONE, step.item, now);
    loadoutNote = { text: step.note, since: now, item: step.item };
  }
  // Where the clone aims at the player now, m above the clone's feet
  // (Bout.aimHeight): the middle of its chest standing (its waist joint to
  // its neck's, as posed: Bout.chestOf; lower crouched), else the highest
  // point of its body as last placed; the overhead view's chest height
  // while neither is known.
  function playerAim() {
    const feet = cb.pose.pos[1], standing = !playerPose.posture || playerPose.posture.to === Clone.STANDING;
    const chest = Bout.chestOf(playerBones, torsoBone, neckBone);
    if (standing && chest !== null) return Bout.aimHeight(true, chest, 0, feet);
    if (!standing && playerBody && playerBody.placed) return Bout.aimHeight(false, 0, playerBody.top, feet);
    return CHEST_AIM;
  }

  // What the clone's mind sees this frame (Bout.view): the clone's place,
  // caps (`cloneCaps`), the light swing of what it holds (holding nothing,
  // the bare fist's) and its fighter; the player's feet, posture, caps as
  // shown, the middle of its chest (its waist joint to its neck's, as last
  // posed) and its top (as last placed); both bodies as wide as the
  // player's blocker (Move.BODY_RADIUS); the weapons lying on the floor.
  // What the clone's guard has to work with (stage 3E-3, Ward.decide's
  // `gear`): whether an item guards, a shield among them, whether a swing of
  // its weapon hand lowers its guard, the guard's rise (as drawn and as the
  // server credits it), the parry window of the guarding item (its own
  // parry_ms, else parry.window_ms), parry.rest_ms, whether its guard is up
  // and since when it is down, and its own light's windup and active stage.
  function cloneGear(view, now) {
    if (!arms || !holds) return null;
    const hs = guardHands(cb.id), entries = Weapons.items(holds, cb.id, arms).filter((e) => hs.includes(e.hand));
    const rows = entries.map((e) => arms.weapons[e.weapon]).filter(Boolean);
    const windowMs = rows.reduce((m, r) => Math.max(m, Number(r.parry_ms) > 0 ? Number(r.parry_ms) : parryWindowMs), 0) || parryWindowMs;
    const hand = view && view.self ? view.self.hand : "right", light = Weapons.swingFor(arms, holds, cb.id, "light", hand) || Weapons.swingFor(arms, holds, cb.id, "light");
    return {
      guards: hs.length > 0, shield: rows.some((r) => Weapons.style(r) === "shield"), lowers: swingLowers(cb.id, hand),
      riseMs: raiseFor(cb.id, now), windowMs, restMs: parryRestMs, up: cb.guard.up, downAt: cb.guard.up ? -Infinity : cb.guard.t0,
      own: light && light.def ? { windup: Number(light.def.windup_ms) || 0, active: Number(light.def.active_ms) || 0 } : null,
    };
  }
  // What its gear works with (stage 3E-5, Gear.decide's ctx): what each
  // hand holds and its grip, what is stowed, the rack's filled places,
  // the trial's blade and reach of a weapon, its run, the pace the player
  // has been seen moving (at least their walk), what the player holds.
  // (its run, burdened, or its walk when gasping; the pace the player has
  // been seen moving, at least their walk: its gear's and its stand's time)
  const cloneTripSpeed = (now) => burdenOf(cb.id).step * (Wind.gasping(cb.wind, now) ? mindKnobs.walk : Math.max(mindKnobs.walk, cloneRunSpeed * windStrength(cb.id, now)));
  const youSeenSpeed = () => Math.max(Move.C.sv_maxspeed * Move.C.WALK, Math.hypot(cb.senses.vel[0], cb.senses.vel[1]));
  function gearCtx(view, guard, now) {
    const hd = (n) => { const e = holds && holds.get(`${cb.id}:${n}`); return e ? { ...e, row: arms && arms.weapons[e.weapon] || null } : null; };
    const R = hd(1), L = hd(0), st = cloneDrawable(), yours = holds && holds.get(`${PLAYER}:1`); // (inventory, slice 5: or what hangs)
    const at = new Map(Rack.places().map((p) => [p.place, p.pos]));
    // (the first row only: the second row is not the clone's to choose from)
    // (the bow, slice 4: and its own bow, place 37, marked `bow`: Gear.bowScore)
    const CLONE_BOW = 2 * Rack.ROW + 1; // (ranged part 3, slice 5: and its longbow, Rack.LONG_FIRST + 1)
    let list = arms && cb.id === CLONE ? Rack.shown(rack, holds).filter((s) => s.place < Rack.ROW || s.place === CLONE_BOW || s.place === Rack.LONG_FIRST + 1 || s.place === Rack.XBOW_FIRST + 1).map((s) => ({ place: s.place, item: rack.get(s.place).item, weapon: s.weapon, row: arms.weapons[s.weapon] || null, pos: at.get(s.place), ...((s.place === CLONE_BOW || s.place === Rack.LONG_FIRST + 1 || s.place === Rack.XBOW_FIRST + 1) && arms.bows && arms.bows[s.weapon] ? { bow: true } : {}) })) : [];
    // (firearms, slice 4: and its own guns, the second of each pair on the rack wall, marked `gun`)
    if (arms && arms.guns) for (const s of Rack.shown(rack, holds)) if (Rack.isGun(s.place) && (s.place - Rack.GUN_FIRST) % 2 === 1 && arms.guns[s.weapon]) list.push({ place: s.place, item: rack.get(s.place).item, weapon: s.weapon, row: arms.weapons[s.weapon] || null, pos: at.get(s.place), gun: true });
    // (throwing, slice 3: and a bow lying on the floor, the one it threw, there to go back for)
    if (arms && arms.bows) for (const it of floorItems()) if (!it.moving && arms.bows[it.weapon]) list.push({ place: `floor:${it.id}`, floor: it.id, item: (floorItem && floorItem.get(it.id)) ?? null, weapon: it.weapon, row: arms.weapons[it.weapon] || null, pos: it.pos, bow: true });
    if (inRing()) list = list.filter((e) => e.floor !== undefined); // (the ladder, slice 2: no rack trips; it arrives kitted)
    if (RANGE) list = list.filter((e) => e.floor !== undefined && !(arms && arms.guns && arms.guns[e.weapon])); // (the gun range: it keeps the gun it came with, unless empty-handed)
    const rowOf = (w) => (arms && arms.weapons[w]) || null;
    return {
      guard, mine: { right: R, left: L }, grip: R && L && R.item === L.item ? 2 : 1, stowed: st ? st.weapon : null, rack: list,
      blade: (w, h, g) => { const row = rowOf(w); return row && rig ? { row, style: Attack.style(row, g), grip: g, hand: h, rig } : null; },
      reach: (w, h, g) => { const row = rowOf(w); return row && rig ? Bout.reach(row, Attack.style(row, g), rig, g, h) : 0; },
      grips: (w) => (arms ? Weapons.grips(arms, w, cb.id) : [1]),
      speed: cloneTripSpeed(now), youSpeed: youSeenSpeed(), you: yours ? yours.weapon : null,
      swinging: !!cb.f.swing, pending: !!cb.take || now - cb.kitLineAt < KIT_LINE_MS, regearMs,
      pushy: cb.pushy || 0, // (solid bodies, slice 5: you near a drop behind you, Brink)
      // (the arena, slice 3: in the arena a new clone walks in to its rack first)
      walkIn: Place.current() !== Place.flat() && !inRing(),
      // (the bow, slice 4)
      bowHeld: !!(arms && (Bow.held(holds, arms, cb.id) || Gun.held(holds, arms, cb.id))), youBow: !!(arms && Bow.held(holds, arms, PLAYER)), bowNear: Archer.knobs(tuningValues).nearM, bowFar: Archer.knobs(tuningValues).farM,
    };
  }
  // What its stand trip works with (the armour stand, slice 2: Dress.decide's
  // ctx): its own pieces' suits and what hangs on its own stand, the
  // player's weapon (its right hand's, as its gear reads it; bare, the
  // fist) in its grip, the player's muscle, its own swing, whether it has
  // been struck since it began, and its last take refused; (slice 3, its
  // trips back) its run and the player's seen pace as its gear has them,
  // its wounds, and whether its gear is on a trip (or its shield on its back).
  // What the clone's Archer works with (the bow, slice 4: Archer.decide's
  // ctx): its bow in hand or on its back, its quiver, the arrows it may
  // fetch, an arrow in it to pull, the change-over line, its wind and pace,
  // the player's bow, pace and reach.
  let lyingArrows = { at: null, list: [] }; // (archerCtx: the arrows lying loose, and the frame they were found in)
  function archerCtx(view, geared, now) {
    if (!arms || !holds) return null;
    const bow = Bow.held(holds, arms, cb.id), carried = Bow.carried(holds, stowed, arms, cb.id, backs), st = stowed.get(cb.id);
    const cq = quiverOf(cb.id, carried); // (inventory, slice 2)
    const quiver = cq !== null ? Bow.quiver(arrowsBy, cq).map((q) => q.arrow).filter((a) => !flying.has(a)) : [];
    // (bots over both cores: the same for every bot, found once a frame; a
    // match's rounds stuck in walls grow into the hundreds)
    if (lyingArrows.at !== now) lyingArrows = { at: now, list: [...arrowsBy].filter(([id, a]) => a && a.kind === "stuck" && !flying.has(id) && !Lodged.snapped(itemCells.has(id) ? itemCells.get(id).cells : null)).map(([arrow, a]) => ({ arrow, at: a.at.slice(0, 3).map((x) => x / 1000) })) };
    const lying = lyingArrows.list;
    const back = backs.get(cb.id), k = bowKnobs();
    const shield = Weapons.items(holds, cb.id, arms).some((e) => arms.weapons[e.weapon] && Weapons.style(arms.weapons[e.weapon]) === "shield");
    const struck = cb.hitAt > cb.archerSeenAt;
    cb.archerSeenAt = now;
    return {
      gale: cloneGale(), // (weather, slice 8: the wind it reads, led as a mover)
      guard: geared.guard, bow, onBack: !!(back && arms.bows && arms.bows[back.weapon]), stowed: st ? st.weapon : null, changeOver: Bow.changeOver(holds, stowed, backs, arms, cb.id, "right"),
      quiver, lying, pullable: Lodged.pullable(arrowsBy, cb.id, cb.f.grasp), hindered: Lodged.armHindered(arrowsBy, cb.id), muscle: muscleOf(cb.id), bowK: k, dragC: Bow.dragPerM(k, Bow.massKg(arms)),
      pullMs: Lodged.knobs(tuningValues).pullMs, wind: cb.wind.wind, vel: cb.vel, youBow: !!Bow.held(holds, arms, PLAYER) || (!Gun.held(holds, arms, cb.id) && !!Gun.held(holds, arms, PLAYER)), shield, youSpeed: youSeenSpeed(),
      youReach: view && view.other && Number.isFinite(view.other.reach) ? view.other.reach : 1, sees: !cb.senses.belief || cb.senses.belief.kind === "sees" || cb.senses.belief.kind === "memory",
      swinging: !!cb.f.swing || !!cb.take, wrapping: cb.wrapping, locked: cb.f.locked, struck,
      // (throwing, slice 3: its bow thrown at you inside its near range, with its stowed weapon to draw after)
      throwBow: !!bow && Thrower.knobs(tuningValues).on && !!Throw.shapeOf(arms, bow.weapon) && !!st && ["point", "tumble"].includes(Throw.shapeOf(arms, st.weapon)),
    };
  }
  // (the bow, slice 4) The clone looses `l` (Archer's loose): its line, and
  // the arrow flown here as the player's are (bowFly, its owner the clone).
  function cloneLoose(l, now) {
    const mm = (a) => a.map((c) => Math.round(c * 1000)).join(" ");
    const line = `loose 2 ${l.arrow} ${l.share} ${mm(l.from)} ${l.dir.map((c) => Math.round(c * 1000)).join(" ")} ${mm(cb.vel)}`;
    if (!net || !npcSend(line)) return; // (shellshock: said for the bot driven, not body 2)
    const bow = Bow.held(holds, arms, cb.id);
    flying.set(l.arrow, { s: { p: l.from.slice(), v: l.v.slice() }, born: now, done: false, trail: HEADLESS ? null : [Bow.blade(l.from, l.v).base], by: cb.id, bolt: !!bow && Bow.spans(bow.row) });
    Bow.loosed(bowShows.get(cb.id), now);
    if (bow) noiseAt("bow", handsOf(cb.id) || l.from, undefined, cb.id, 1, { ...bowSound(bow), stage: "loose", share: l.share / 1000 }); // (the sound pass, slice 2)
  }
  // What the clone's Gunner works with (firearms, slice 4: Gunner.decide's
  // ctx): the gun in its hands and its rounds, its recoil, the reload's
  // time, its pace, the round's drag, the player's reach.
  function gunnerCtx(view, geared, now) {
    // (the gun range: not before the floor frame has told its rounds, or
    // an armed clone at the start thinks its gun empty and puts it down)
    if (!arms || !holds || !arrowsBy.size) return null;
    const gun = Gun.held(holds, arms, cb.id);
    if (!gun) return null;
    const r = gunRounds(cb.id, gun), kg = Gun.roundKg(arms, gun.row.round);
    return {
      guard: geared.guard, gun, hands: gunHands(cb.id, gun), loaded: r.loaded.map((q) => q.round).filter((q) => !flying.has(q)), spare: r.spare.length,
      reloadMs: Number(gun.row.reload_ms) > 0 ? Number(gun.row.reload_ms) : gunKnobs().reloadMs, /* (modern guns: a gun's own reload) */ recoil: cb.recoil, vel: cb.vel, dragC: Gun.dragPerM(bowKnobs(), kg),
      sees: !cb.senses.belief || cb.senses.belief.kind === "sees", // (not from memory: a round through a wall is wasted) swinging: !!fc.swing || !!cloneTake, locked: fc.locked,
      youReach: view && view.other && Number.isFinite(view.other.reach) ? view.other.reach : 1, putLine: Rack.putLine(gun.hand ? "right" : "left", false, cb.id),
    };
  }
  // (firearms, slice 4) The clone fires `f` (Gunner's fire): the player's
  // line for body 2, the round flown here as the player's are (its owner the
  // clone), its own recoil kicked by the player's Gun.shot.
  function cloneFire(f, now) {
    const gun = Gun.held(holds, arms, cb.id);
    if (!gun) return;
    // (Shellshock: the same pull as the player's: its pellets, the cone; it
    // counts as aimed when it stands, from the hip when it moves; said for
    // the bot driven, not body 2)
    const r = gunRounds(cb.id, gun), first = r.loaded.filter((q) => q.round === f.round), rest = r.loaded.filter((q) => q.round !== f.round);
    const still = Math.hypot((cb.vel || [0, 0, 0])[0], (cb.vel || [0, 0, 0])[2]) < 0.5 ? 1 : 0;
    if (!net || !gunVolley(cb.id, gun, cb.recoil, first.concat(rest), f.from, f.dir, cb.vel, still, now, (line) => npcSend(line))) return;
    Gun.shot(cb.recoil, gun.row, muscleOf(cb.id), gunHands(cb.id, gun), now);
    noiseAt("shot", f.from, undefined, cb.id, 1, gunShotFacts(gun)); // (the sound pass, slice 2: the gun's own)
  }
  // What the clone's Thrower works with (throwing, slice 2: Thrower.decide's
  // ctx): what each hand holds and how it flies, what is stowed, its
  // wind-up, its muscle and an arrow in a throwing arm, a thing of the
  // player's in flight.
  function throwerCtx(view, geared, now, bowThrow = false) {
    if (!arms || !holds) return null;
    const hd = (n) => {
      const h = holds.get(`${cb.id}:${n}`);
      if (!h || !h.weapon || !arms.weapons[h.weapon]) return null;
      const o = holds.get(`${cb.id}:${1 - n}`);
      return { item: h.item, weapon: h.weapon, row: arms.weapons[h.weapon], shape: Throw.shapeOf(arms, h.weapon), hands: o && o.item === h.item ? 2 : 1, ...(arms.bows && arms.bows[h.weapon] ? { bow: true } : {}) };
    };
    const st = cloneDrawable(), w = throwWinds.get(cb.id), k = throwKnobs(); // (inventory, slice 5: or what hangs)
    const struck = cb.hitAt > cb.throwerSeenAt;
    cb.throwerSeenAt = now;
    const mine = { right: hd(1), left: hd(0) };
    const p = Thrower.pick({ mine, stowed: st ? { weapon: st.weapon, shape: Throw.shapeOf(arms, st.weapon) } : null, bowThrow, winding: w ? { item: w.item } : null });
    const hit = Lodged.inBody(arrowsBy, cb.id).map((a) => Lodged.armOf(a.part)).filter((a) => a !== null);
    const throwing = p ? (p.hands >= 2 ? [0, 1] : [p.hand]) : [];
    let incoming = false;
    for (const [, h] of hurled) if (h.by === PLAYER && !h.done) incoming = true;
    return {
      gale: cloneGale(), // (weather, slice 8)
      guard: geared.guard, bow: !!Bow.held(holds, arms, cb.id), winding: w ? { hand: w.hand, item: w.item, since: w.since } : null, mine,
      stowed: st ? { weapon: st.weapon, shape: Throw.shapeOf(arms, st.weapon) } : null, throwK: k, muscle: muscleOf(cb.id), armPm: hit.some((a) => throwing.includes(a)) ? k.armPm : 1000,
      wind: cb.wind.wind, sees: !cb.senses.belief || cb.senses.belief.kind === "sees" || cb.senses.belief.kind === "memory",
      swinging: !!cb.f.swing || !!cb.take, wrapping: cb.wrapping, locked: cb.f.locked, struck, pulling: !!cb.arch.pull,
      shield: Weapons.items(holds, cb.id, arms).some((e) => arms.weapons[e.weapon] && Weapons.style(arms.weapons[e.weapon]) === "shield"), incoming, bowThrow,
    };
  }
  const cloneWounds = () => { let n = 0; for (const [, rec] of blood.wounds) if (rec.w.body === cb.id) n++; return n; };
  function dressCtx(now) {
    const worn = new Array(16).fill(0);
    for (const a of armourBy.get(cb.id) || []) if (a.piece >= 0 && a.piece < 16 && Number.isInteger(a.suit)) worn[a.piece] = a.suit;
    const hanging = (standBy.get(cb.id) || []).map((s) => ({ suit: s.suit, piece: s.piece }));
    const r = holds && holds.get(`${PLAYER}:1`), l = holds && holds.get(`${PLAYER}:0`);
    const row = arms ? (r && arms.weapons[r.weapon]) || arms.weapons[Weapons.BARE] || null : null;
    const grip = r && l && r.item === l.item ? 2 : 1;
    const wounds = cloneWounds();
    cb.dressWounds = Math.min(cb.dressWounds, wounds);
    return {
      worn, hanging, you: row, youStyle: row ? Attack.style(row, grip) : null, youMuscle: Weapons.musclePm(PLAYER), youBow: !!(arms && Bow.held(holds, arms, PLAYER)), // (the bow, slice 4: against arrows)
      swinging: !!cb.f.swing || !!cb.take, struck: wounds > cb.dressWounds, refused: cb.donRefused,
      speed: cloneTripSpeed(now), youSpeed: youSeenSpeed(), wounds, regearing: !!(cb.kit.trip || cb.kit.two),
    };
  }
  // (Bodies, slice 1) Where a lying body's neck, chest and hips are: each
  // bone's own placed voxels' middle (null: not placed).
  function lyingParts(entry) {
    if (!entry || !entry.placed || !entry.rigid || !entry.rigid.world || !rig) return null;
    const r = entry.rigid, want = { neck: neckBone, chest: torsoBone, hips: rig.bones.findIndex((b) => b.id === "hips") }, out = {};
    for (const [k, b] of Object.entries(want)) {
      if (!(b >= 0)) continue;
      const m = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < r.count; i++) if (r.bone[i] === b) { m[0] += r.world[3 * i]; m[1] += r.world[3 * i + 1]; m[2] += r.world[3 * i + 2]; n++; }
      if (n) out[k] = [m[0] / n, m[1] / n, m[2] / n];
    }
    return out;
  }
  // (The clone's armour tactics) Where a standing body's shoulders,
  // elbows and knees are as posed (world [x, y, z]: each bone's joint), for
  // its aim at plate's gaps; null when nothing is posed yet.
  function standingJoints(bones) {
    if (!bones) return null;
    const out = {};
    for (const [k, b] of Object.entries(jointBones)) if (b >= 0) out[k] = [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]];
    return Object.keys(out).length ? out : null;
  }
  function mindView(cloneCaps) {
    const st = cb.state, standing = !playerPose.posture || playerPose.posture.to === Clone.STANDING;
    const chest = Bout.chestOf(playerBones, torsoBone, neckBone);
    // (its weapon hand's item, read by Bout.view from what it holds: 3D-1)
    const me = { pos: st.pos, yaw: st.yaw, posture: st.posture, caps: cloneCaps, holds: holds || new Map(), arms, radius: Move.BODY_RADIUS, wind: cb.wind.wind, capacity: cb.wind.capacity, body: cloneBody(), kind: Creature.mind(kindOf(cb.id)) }; // (creatures 5: its kind's flags, for its mind's layers)
    const you = {
      pos: player.p, posture: standing ? Clone.STANDING : playerPose.posture.to, caps: playerRec.caps ? playerRec.caps.caps : null,
      id: PLAYER, yaw: bodyYaw(), // (what it holds measures its reach; where it faces: the feet's)
      swinging: !!fp.swing, // (a swing of the player's running: the cowering clone flinches, 3E-3)
      swing: Ward.seen(fp.swing, performance.now()), // (what can be seen of it: its aim, kind, hand, timing; the clone's guard reads it through its senses)
      radius: Move.BODY_RADIUS, chest, top: playerBody && playerBody.placed ? playerBody.top : null,
      centre: playerBody && playerBody.placed ? playerBody.centre : null,
      head: playerHeadAt(null),
      parts: standing ? null : lyingParts(playerBody), // (bodies, slice 1: the lying aim)
      joints: standing ? standingJoints(playerBones) : null, // (the clone's armour tactics: plate's gaps where they are)
      look: playerLook(), // (stage 3E-2: what can be seen of the player, for the blade)
    };
    // (Rust core, slice 6: the plain view the server's own bots see, for
    // checking them against this page in a replay: no posed bones or
    // placed voxels, and of what can be seen of the foe only the server's
    // facts; window.duelPlainView, off but in bots-replay's --plain)
    if (window.duelPlainView) {
      Object.assign(you, { chest: null, top: null, centre: null, head: null, parts: null, joints: null, look: plainLook(you.look) });
      me.body = { ...me.body, wounds: [], pain: undefined };
    }
    // (a weapon it can take up lies on the floor: not one still falling)
    const items = floorItems().filter((it) => !it.moving).map((it) => ({ id: it.id, pos: it.pos, row: arms.weapons[it.weapon] || null, rowId: it.weapon }));
    return Bout.view(cb.f, fighting, me, you, items, rig, rack); // (and the rack's: 3E, it re-arms there too)
  }
  // What can be seen of the player (stage 3E-2, the clone's blade, through
  // its senses): the guard raised and its level (Guard.aim, −1 low .. 1
  // high; null: lowered), knocked open, a swing of theirs recovering, the
  // parts its wounds are on (anatomy ids), the leg it limps on (a broken
  // or failing leg), an eye gone. Never a key.
  const plainLook = (l) => ({ guard: null, opened: false, recovering: false, wounds: [], limp: l.limp, eyeGone: l.eyeGone, breath: "easy" });
  const cellMarks = new WeakMap(); // (an item's voxels as they came → its dents twice and scores once, summed: playerLook)
  function playerLook() {
    const now = performance.now();
    const caps = playerRec.caps ? playerRec.caps.caps : null, has = (bit) => caps === null || ((caps >> bit) & 1) === 1;
    const names = anatomyParts ? anatomyParts.map((p) => p.id) : [];
    const wounds = [];
    for (const [, rec] of blood.wounds) if (rec.w.body === PLAYER && names[rec.w.part] && !wounds.includes(names[rec.w.part])) wounds.push(names[rec.w.part]);
    const legBroken = (side) => breaks.some((b) => b.body === PLAYER && (b.level | 0) >= 2 && (names[b.part] === `${side}-leg` || names[b.part] === `${side}-foot`));
    const limp = !has(2) || legBroken("left") ? "left" : !has(3) || legBroken("right") ? "right" : null;
    const eyeGone = !has(6) ? "left" : !has(7) ? "right" : null;
    let guard = null;
    if (playerGuard.up) guard = Guard.aim({ over: Input.over(input), pitch: input.pitch, lookYaw: playerPose.look ? playerPose.look.yaw : 0, hover, feet: player.p[1] - playerLow }).level;
    const recovering = !!fp.swing && Attack.phase(fp.swing, now).stage === "recover";
    // (stage 3E-4: how its body is seen to breathe, from the breath as
    // drawn: easy, hard or gasping; never the wind figure)
    const breath = Pace.breathOf(playerPose.breath);
    // (items as matter, slice 3b: the suit of each of its sixteen pieces, as
    // drawn on it; 0 where none is worn; only when something is)
    const worn = armourBy.get(PLAYER) || [], suit = new Array(16).fill(0);
    for (const a of worn) if (a.piece >= 0 && a.piece < 16 && Number.isInteger(a.suit)) suit[a.piece] = a.suit;
    // (the clone's armour tactics: the damage seen on each piece, as drawn:
    // 3 a voxel gone (fewer than the most it was seen with), 2 one dented,
    // 1 one scored; Blade.weakened reads it)
    // (bots over both cores: a piece's marks counted once for each set of
    // its voxels that comes, not each frame for each bot looking: power
    // armour has thousands)
    const wear = new Array(16).fill(0);
    for (const a of worn) {
      const known = itemCells.get(a.item);
      if (!known || !(a.piece >= 0 && a.piece < 16)) continue;
      const n = known.cells.length, most = Math.max(armourSeen.get(a.item) || 0, n);
      armourSeen.set(a.item, most);
      let marks = cellMarks.get(known);
      if (marks === undefined) {
        marks = 0;
        for (const c of known.cells) marks += c.state === 1 ? 2 : (c.mark | 0) > 0 ? 1 : 0;
        cellMarks.set(known, marks);
      }
      wear[a.piece] = 3 * (most - n) + marks;
    }
    // (the bow, slice 4: a draw of the player's is seen, as its pose shows it)
    // (the ladder, slice 4: the openings the clone presses on: wrapping or
    // strapping or pulling an arrow, reeling (retching, or rising off the
    // ground), both eyes shut with blood)
    const healing = wrapState.since !== null || strapState.since !== null || pullState.since !== null;
    const staggered = retchingNow(PLAYER, now) || downOf(PLAYER).state === 8;
    const blinded = Sight.blind(sightState, PLAYER, playerCaps, 0, now, sight) >= 0.5 && Sight.blind(sightState, PLAYER, playerCaps, 1, now, sight) >= 0.5;
    return { ...(healing ? { healing } : {}), ...(staggered ? { staggered } : {}), ...(blinded ? { blinded } : {}), guard, opened: Guard.opened(playerGuard, now), recovering, wounds, limp, eyeGone, breath, ...(suit.some((x) => x > 0) ? { suit, wear } : {}), ...(bowDraw ? { drawing: true } : {}), ...(throwWinds.has(PLAYER) ? { winding: true } : {}) }; // (throwing, slice 2: and a wind-up)
  }
  // What the browser knows of the clone's body, for its feet (Feet.hurt):
  // its caps and part bits, the anatomy's part ids, its broken segments,
  // its wounds with their age, its lungs.
  // (hazards, slice 5) what Hazard works with this frame, and its answer:
  // the place now (its water, fire, mechanisms), its kit (a blade's edge
  // for a rope; what it holds put down when it does not float), the E it
  // holds at a lever by the player's offer (Mech.offer at its feet)
  // Hazard's arguments this frame (Rust core, slice 5r: its decision, and
  // what its ctx has of it, mode, goalY and maxDrop, the core's), or null
  // off this place
  function hazardArgs(view, now, dt) {
    const b = Place.current();
    if (!b || hazard.b !== b) return null;
    const m = mech && mech.b === b ? mech : null, floats = waterHow[cb.id].floats;
    Hazard.view(hazard, { water, waterK: waterKnobs, fire, mech: m, now, floats, wind: cb.wind.capacity > 0 ? cb.wind.wind / cb.wind.capacity : 1, k: Hazard.knobs(tuningValues) });
    const handOf = (test) => [1, 0].find((n) => { const h = holds && holds.get(`${cb.id}:${n}`), row = h && arms && arms.weapons[h.weapon]; return !!row && test(row); });
    const edge = handOf((row) => (row.zones || []).some((z) => z.contact === "edged"));
    const heavy = floats ? undefined : handOf(() => true);
    const word = (n) => (n === 1 ? "right" : "left");
    const nk = Nav.knobs(tuningValues);
    const a = Hazard.args(cb.hazardState, hazard, null, {
      nav: nav && nav.done ? nav : null, me: cb.state.pos, yaw: cb.state.yaw, you: view.other.pos, youDown: !!view.other.down, reach: (view.self && view.self.reach) || 1,
      hull: HULL, step: Move.C.STEP, height: Move.C.HEIGHT, aflame: Fire.aflame(fire, cb.id) !== 0,
      heavy: heavy === undefined ? null : { hand: word(heavy) }, edge: edge === undefined ? null : { hand: word(edge) },
      swinging: !!cb.f.swing, fighting, offer: m && onServerPlace() ? (p) => Mech.offer(m, p, now) : null, dt,
      kind: Creature.mind(kindOf(cb.id)), // (creatures 5: how its kind saves itself, if at all)
      // (bodies, slice 5: the armour it would take off to float, the
      // heaviest kind first; none while it floats)
      shed: floats ? null : Doll.heaviest((armourBy.get(cb.id) || []).filter((a) => !cb.shedDone.has(a.piece)), (id) => (itemCells.get(id) || {}).cells),
    }, Hazard.knobs(tuningValues), now);
    // (its way down as far as its blood and legs allow: the more fleeing;
    // its goal's height: yours near you, else the ground there)
    return a && { ...a, maxDrop: [cloneMaxDrop({}, nk), cloneMaxDrop({ mode: "flee" }, nk)], you: player.p, y: cb.state.pos[1] };
  }
  // (the ladder, slice 4) the clone's boldness in the ring: Feet.temper
  // over clone.bold_pm's, from what it sees of both bodies (size, the reach
  // each holds, armour pieces worn) and its own hurt and wind
  function ringTemper(now) {
    const view = lastSeen && lastSeen.self && lastSeen.other ? lastSeen : null;
    const reach = view ? [view.self.reach, view.other.reach] : [];
    return Feet.temper(boldKnob, {
      mine: bodyFigures.get(CLONE), yours: bodyFigures.get(PLAYER), reach,
      suit: [(armourBy.get(CLONE) || []).length, (armourBy.get(PLAYER) || []).length],
      hurt: Feet.hurt(cloneBody()).hurt, wind: windStrength(CLONE, now),
    });
  }
  function cloneBody() {
    const now = performance.now(), wounds = [];
    for (const [key, rec] of blood.wounds) if (rec.w.body === cb.id) wounds.push({ size: rec.w.size, cls: rec.w.cls, severed: rec.w.severed, ageMs: Blood.ageOf(blood, key, now) });
    return {
      caps: cb.rec.caps ? cb.rec.caps.caps : null, parts: cb.rec.caps ? cb.rec.caps.parts : null, names: anatomyParts ? anatomyParts.map((p) => p.id) : [],
      breaks: breaks.filter((b) => b.body === cb.id), wounds, lungsPm: lungsOf.get(cb.id),
      // (blood, slice 3: its pain and blood, Feet.hurt's in place of the stand-ins)
      pain: painState.bodies.has(cb.id) ? Pain.level(painState, cb.id, now, painKnobs()) : undefined,
      bloodPm: bloodOf.get(cb.id) ? bloodOf.get(cb.id).pm : undefined,
    };
  }
  // Where the fighting clone's head looks: the player's head, or with its
  // senses on (stage 3E) where it thinks that head is (its middle, else 1.6
  // m above where it thinks they stand).
  function sensedHead(fallback) {
    if (!cb.sensed) return playerHeadAt(fallback);
    const o = cb.sensed.other;
    return o.head || o.centre || [o.pos[0], o.pos[1] + 1.6, o.pos[2]];
  }
  // The player's head (world, as last posed), or `fallback` while unknown.
  function playerHeadAt(fallback) {
    if (!playerBones || head < 0) return fallback;
    return [playerBones[16 * head + 12], playerBones[16 * head + 13], playerBones[16 * head + 14]];
  }

  // H: the clone's held weapon strikes the player's wrist once (see the
  // header). Sent at once, never drawn; queued under Bout.testTag() when
  // sent.
  function testStrike(now) {
    if (!rig || !playerPose.pos) return;
    const kind = "heavy";
    // (its weapon hand's item, named on the line when it holds two: 3D-1)
    const hand = Weapons.pair(holds, CLONE) ? cloneHandFor() : undefined;
    const held = hand ? Weapons.swingFor(arms, holds, CLONE, kind, hand) : Weapons.swingFor(arms, holds, CLONE, kind);
    // (an unarmed clone has no blade for this blow)
    if (!held || held.bare) {
      console.warn("test strike: the clone holds nothing");
      return;
    }
    // level through the wrist of a hand not yet taken (its part not limp:
    // a lost part is limp), right first
    const side = Hands.target(!partLimp(playerRec, "right-hand"), !partLimp(playerRec, "left-hand"));
    const hb = side === "left" ? leftHandBone : handBone, fb = foreBones[side === "left" ? 0 : 1];
    const at = (b) => [playerBones[16 * b + 12], playerBones[16 * b + 13], playerBones[16 * b + 14]];
    const length = Number(held.row.length_mm ?? held.row.blade_mm) / 1000;
    // (a blade in two hands: the other palm is just below on the handle,
    // so the blade's short end is kept short: Hands.AT_HELD)
    const pc = carriedBy(PLAYER), share = pc && pc.second === "offHand" ? Hands.AT_HELD : Hands.AT;
    const samples = side && playerBones && hb >= 0 && fb >= 0 ? Hands.blow(at(hb), at(fb), playerRoot.pos, length, PATH_SAMPLES, share) : null;
    if (!samples) {
      console.warn("test strike: the player has no hand to strike");
      return;
    }
    const stroke = samples, variant = "sweep";
    const active = held.def.active_ms;
    const mid = (k) => [0, 1, 2].map((j) => (samples[k].base[j] + samples[k].tip[j]) / 2);
    const a = mid(0), b = mid(1);
    let line;
    try {
      const spanMs = Math.max(1, Math.max(1, active) * (samples.length - 1) / (stroke.length - 1));
      // (both bodies' wind, as any strike says it: none written while both are fresh)
      line = Respawn.tail(Cut.request(CLONE, held.weapon, held.attack, variant, 0, 0, spanMs, samples, [playerTarget()], undefined, { attacker: windClaim(CLONE, now), bodies: [[PLAYER, windClaim(PLAYER, now)]] }, hand), enemy);
    } catch (e) {
      logOnce("test strike", e);
      return;
    }
    if (net && net.send(line)) {
      Cut.sent(replies, Bout.testTag());
      if (swingLowers(CLONE, hand)) Guard.struck(cb.guard); // (the clone struck with a guarding item: the server lowered its guard, B told up again)
      testTravel = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; // (approximate: the active stage's first step, not at the contact; it only picks a fall's way)
      if (playerRec.brk.hinges.length) keepLast(hingeSnaps, Bout.key(Bout.testTag()), Rig.snapshot(playerRec.brk.hinges)); // (where its pieces leave from)
    } else Panel.error(panel, "not connected: no test strike was sent");
  }

  // The blade samples the reticle shows and the weapon row they are of:
  // what is left of the running swing (a held one's as if let go now; none
  // once it recovers or is stopped), else the light attack a click would
  // make now with the held weapon, and that swing; null when there is
  // nothing to show.
  function reticleSamples(now, posed) {
    if (!posed) return null;
    // (the bow, ranged slice 1: no crosshair, nor the melee reticle; its hit
    // mark is the bow's own, bowMarkAt)
    if (!fp.swing && (Bow.held(holds, arms, PLAYER) || Gun.held(holds, arms, PLAYER))) return null; // (ranged grips: nor a gun's: it is fired, not swung)
    const swing = fp.swing;
    if (swing) {
      const ph = Attack.phase(swing, now);
      if (swing.stoppedAt !== null || (ph.stage !== "windup" && ph.stage !== "hold" && ph.stage !== "active")) return null;
      const samples = Attack.path(rig, playerRoot, posed.angles, swing.row, Attack.asReleased(swing, now), ph.stage === "active" ? ph.u : 0, RETICLE_SAMPLES);
      return { samples, weapon: swing.row, swing };
    }
    // (the light attack's, or the heavy one's when only it can be made),
    // in the hand that holds the weapon; the fists' punching fist as a
    // click would choose it (the one left with one hand: Attack.fistHand)
    // (the swing of the hand whose button was pressed last, the right until
    // one is: 3D-1 call 14; the gloves' fist of that hand)
    const hand = reticleHand;
    let kind = "light", o = swingOf(PLAYER, kind, hand, graspNow()), held = heldOf(o);
    if (held && !Attack.canSwing(held.row, kind, o.grasp, held.hand, held.grip)) { kind = "heavy"; o = swingOf(PLAYER, kind, hand, graspNow()); held = heldOf(o); }
    if (!held || crumpled() || !Attack.canSwing(held.row, kind, o.grasp, held.hand, held.grip)) return null;
    const grasp = o.grasp, variant = currentVariant(kind, hand);
    // (a one-arm punch beside an item, and one of two items from its side carry)
    const opts = { hand: held.hand, grasp, grip: held.grip, ...(held.oneArm ? { oneArm: true } : {}), ...(held.paired ? { paired: true } : {}) };
    // made again for another weapon, hand, grip or pairing, and a left-handed one
    // for another variant (its mirrored twin is made once per swing: Attack)
    if (!aimSwing || aimSwing.def !== held.def || aimSwing.heldWeapon !== held.weapon || aimSwing.heldHand !== held.hand || aimSwing.grip !== held.grip || aimSwing.paired !== !!held.paired || aimSwing.oneArmed !== !!held.oneArm || (held.hand === "left" && aimSwing.asked !== variant)) {
      aimSwing = Attack.wield(Attack.start(held.def, kind, "slash", now, { pitch: 0 }), held.row, opts);
      aimSwing.def = held.def;
      aimSwing.heldWeapon = held.weapon;
      aimSwing.heldHand = held.hand;
      aimSwing.grip = held.grip;
      aimSwing.paired = !!held.paired;
      aimSwing.oneArmed = !!held.oneArm;
    }
    aimSwing.asked = variant;
    aimSwing.variant = variant;
    if (held.row && Weapons.style(held.row) === "fists") Attack.wield(aimSwing, held.row, opts); // (the punching fist and its variant name)
    aimSwing.row = held.row;
    aimSwing.aim.pitch = aimPitch(aimSwing);
    aimSwing.aim.height = player.p[1];
    return { samples: Attack.path(rig, playerRoot, posed.angles, held.row, aimSwing, 0, RETICLE_SAMPLES), weapon: held.row, swing: aimSwing };
  }

  // Each voxel's drawn instance (see `cuttable`), for the voxel set `set`
  // in the order Cut.rigid takes it and its `exposed` instances; the caps
  // (hidden joint fillers) count as not drawn.
  function instanceMap(set, exposed) {
    // (performance pass, slice 5: exposed gives it, the same, when made with origins)
    if (exposed.instance && exposed.instance.length === set.voxels.size) return exposed.instance;
    const index = new Map();
    let k = 0;
    const key = (part, x, y, z) => ((part * 256 + x + 128) * 256 + y + 128) * 256 + z + 128;
    for (const v of set.voxels.values()) index.set(key(v.part, v.x, v.y, v.z), k++);
    const out = new Int32Array(k).fill(-1), p = exposed.positions;
    for (let i = 0; i < exposed.count - exposed.caps; i++) {
      const at = index.get(key(exposed.parts[i], p[3 * i], p[3 * i + 1], p[3 * i + 2]));
      if (at !== undefined) out[at] = i;
    }
    return out;
  }

  // What the reticle's swing would meet, this frame: its samples, then
  // Cut.preview against each body placed this frame that the path comes
  // near (nearest first, Cut.PREVIEW_CAP voxels in all), where it first
  // meets one, and the highlight of those voxels on each body, uploaded
  // when it changes.
  function aimFrame(now, posed) {
    const ret = reticleSamples(now, posed), weapon = ret && ret.weapon;
    aim.samples = ret && ret.samples;
    aim.contact = null;
    aim.close = false;
    aim.met.clear();
    const head = weapon && Cut.head(weapon, voxelMm || 25);
    aim.head = head && head.contact === "blunt" ? head : null;
    const met = new Map(); // body id → its hits
    if (aim.samples && weapon) {
      const reach = Cut.reach(weapon, voxelMm || 25, Attack.drivesIn(ret.swing, weapon));
      Cut.markThrust(aim.samples, reach, thrustCos, voxelMm || 25); // (judged per sample, as the server)
      let budget = Cut.PREVIEW_CAP, firstAt = Infinity;
      const near = Cut.nearby(aim.samples, placedBodies(fp), reach, Infinity);
      aim.close = Cut.tooClose(aim.samples, near.map((v) => v.rigid), reach);
      for (const v of aim.close ? [] : near) {
        if (budget <= 0) break;
        const m = aim.head ? Cut.landing(aim.samples, v.rigid, reach, budget) : Cut.preview(aim.samples, v.rigid, reach, budget);
        if (!m.hits.length) continue;
        budget -= m.hits.length;
        met.set(v.id, m.hits);
        aim.met.add(v.id);
        if (m.firstAt < firstAt) {
          firstAt = m.firstAt;
          const w = v.rigid.world, j = 3 * m.first;
          aim.contact = [w[j], w[j + 1], w[j + 2]];
        }
      }
    }
    for (const v of cuttable.values()) {
      const hits = met.get(v.id) || [];
      if (!v.shown || v.shown.length < hits.length) v.shown = new Int32Array(Math.max(16, hits.length, v.shown ? 2 * v.shown.length : 0));
      let count = 0, changed = highlightStale || v.stale;
      if (v.instance) {
        for (const k of hits) {
          const i = k < v.instance.length ? v.instance[k] : -1;
          if (i < 0) continue;
          if (count >= v.shownCount || v.shown[count] !== i) changed = true;
          v.shown[count++] = i;
        }
      }
      if (count !== v.shownCount) changed = true;
      v.shownCount = count;
      v.stale = false;
      if (changed && v.exposed) Render.setHighlight(renderer, v.id, v.exposed, v.shown, count);
    }
    highlightStale = false;
  }

  // Whether any body's voxels glow this frame.
  function anyShown() {
    for (const v of cuttable.values()) if (v.shownCount > 0) return true;
    return false;
  }

  // The tip path's shadow on the floor (world points, or null).
  function floorPath(samples) {
    if (!samples || samples.length < 2) return null;
    const out = new Float32Array(3 * samples.length);
    // (the arena, slice 1: on the top under each point, not below the feet)
    const b = Place.current(), feet = player.p[1];
    samples.forEach((s, i) => { const g = Place.groundAt(b, s.tip[0], s.tip[2], Math.max(s.tip[1], feet + 0.05)); out[3 * i] = s.tip[0]; out[3 * i + 1] = (g === null ? 0 : g) + FLOOR_LIFT; out[3 * i + 2] = s.tip[2]; });
    return out;
  }

  // The world canvas's size in CSS pixels: the camera's aspect and the
  // overlay both take it, so the reticle lands where the world is drawn.
  const viewSize = () => ({ width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) });

  // Draws the HUD over this frame (viewProj: the camera's, for a view of
  // `size`, from viewSize; `blind`: Sight.frame's, the path fading where the
  // player cannot see; the HUD itself is never murked; `screen`:
  // Mortal.screen's, drawn over it, or null).
  // (weather, slice 2) the drops gathered on the view (more looking up),
  // under what the HUD shows
  let viewDropsAt = 0;
  // (fix-ups) Snow settles on what keeps still under the open sky: each
  // drawn body, worn or held thing, racked or lying item (Snow.settle, by
  // its bones: one rule for the player and the clone), shaken off as it
  // moves; and on the view while you stand still (Snow.view). The
  // mechanisms' tops are the renderer's (by their parts' moves).
  const capOpen = new Map(); // id → [open, when looked]
  function snowCapFrame(bodies, now) {
    const fell = snow.fell || 0;
    if (!(fell > 0)) return;
    for (const b of bodies) {
      if (!b.bones || b.bones.length < 16) continue;
      let o = capOpen.get(b.id);
      if (!o || now - o[1] > 500) {
        // (open over its highest bone)
        let top = 0;
        for (let k = 1; k < Math.min(24, b.bones.length / 16); k++) if (b.bones[16 * k + 13] > b.bones[16 * top + 13]) top = k;
        o = [Rain.open(skyMap, [b.bones[16 * top + 12], b.bones[16 * top + 13] + 0.3, b.bones[16 * top + 14]]), now];
        capOpen.set(b.id, o);
      }
      b.snow = Snow.settle(snow, b.id, b.bones, fell, o[0]);
    }
  }
  let snowViewAt = 0, snowViewYaw = 0;
  function snowOnView(now, size, eye) {
    const dt = snowViewAt ? (now - snowViewAt) / 1000 : 0;
    snowViewAt = now;
    if (!(snow.share > 0) && !(snow.onView && snow.onView.length)) return;
    const turn = Math.abs(input.yaw - snowViewYaw);
    snowViewYaw = input.yaw;
    const still = Math.hypot(player.v[0], player.v[2]) < 0.2 && turn < 0.02 && !Input.over(input) && !input.third && !deaths.has(PLAYER);
    const dpr = window.devicePixelRatio || 1;
    hud.save();
    hud.setTransform(dpr, 0, 0, dpr, 0, 0);
    hud.globalCompositeOperation = "destination-over";
    const L = lastDaylight, lit = L && L.sky && L.color ? Math.min(1, (L.sky[0] + L.sky[1] + L.sky[2] + L.color[0] + L.color[1] + L.color[2]) / 2.4) : 1;
    Snow.view(snow, hud, size.width, size.height, dt, Rain.open(skyMap, eye), still, lit);
    hud.restore();
  }
  function rainOnView(now, size, open) {
    const dt = viewDropsAt ? (now - viewDropsAt) / 1000 : 0;
    viewDropsAt = now;
    if (!rain.drops.length && !(rain.share > 0)) return;
    const dpr = window.devicePixelRatio || 1;
    hud.save();
    hud.setTransform(dpr, 0, 0, dpr, 0, 0);
    hud.globalCompositeOperation = "destination-over";
    // (as bright as the sky and the sun or moon over the eye make them)
    const L = lastDaylight, lit = L && L.sky && L.color ? Math.min(1, (L.sky[0] + L.sky[1] + L.sky[2] + L.color[0] + L.color[1] + L.color[2]) / 2.4) : 1;
    Rain.view(rain, hud, size.width, size.height, dt, open, input.pitch, lit);
    hud.restore();
  }
  // (the HUD pass) The bottom bar from the game as it stands, at most
  // every 100 ms (Bar writes only what changed).
  function barFrame(now) {
    if (!barUp || now - barAt < 100) return;
    barAt = now;
    const hand = (h) => { const x = holds && holds.get(`${PLAYER}:${h}`); return x && x.weapon ? { item: x.item, weapon: x.weapon } : null; };
    const gun = arms ? Gun.held(holds, arms, PLAYER) : null;
    let g = null;
    if (gun) {
      const r = gunRounds(PLAYER, gun), cap = Number(gun.row.mag) || 0, inMags = r.mags.reduce((a, m) => a + m.n, 0);
      const reload = gunReload.since === null ? null : Math.min(1, (now - gunReload.since) / (gunReload.ms || gunKnobs().reloadMs));
      g = { item: gun.item, cap, per: Number(gun.row.pellets) || 1, loaded: r.loaded.length, mags: r.mags.map((m) => ({ n: m.n, cap })), loose: Math.max(0, r.spare.length - inMags), reload };
    }
    const bow = arms ? Bow.carried(holds, stowed, arms, PLAYER, backs) : null, q = quiverOf(PLAYER, bow);
    const arrows = (q !== null ? Bow.quiver(arrowsBy, q).length : 0) + Bow.carriedBy(arrowsBy, PLAYER).length;
    const magRounds = (item) => { let n = 0; for (const [, a] of arrowsBy) if (a && a.kind === "quiver" && a.bow === item) n++; return n; };
    const magCap = (w) => { const row = Gun.rowOf(arms, w.replace(/-mag$/, "")); return row ? Number(row.mag) || 0 : 0; };
    const m = Bar.model(Object.assign({
      run: barRun, figures: bodyFigures.get(PLAYER) || {},
      holds: [hand(0), hand(1)], gun: g, arrows: bow ? arrows : null,
      stowed: stowed.get(PLAYER) || null, back: backs.get(PLAYER) || null, hung: (hung.get(PLAYER) || []).filter((h) => h.spot < 2),
      belt: belts.get(PLAYER) || [], pouches: pouches.get(PLAYER) || [], magRounds, magCap,
      quiver: wornQuiver(PLAYER) !== null ? arrows : null,
      pack: wornPack(PLAYER) !== null ? (packs.get(wornPack(PLAYER)) || []).length : null,
      slots: (slotsNow(), slots.by), grenade: fragReady ? (frag.since !== null && !frag.sent ? "pin out" : "ready") : null, // (quick-switch)
    }, barPatch || {}));
    const pictureOf = thingCells;
    // (round 2, the owner: your body in white with its hurts at the lower
    // left, and what you felt beside it, as Blocks' health corner)
    let body = barBody;
    if (now - barBodyAt >= 250) {
      barBodyAt = now;
      try {
        const v = dollView(now);
        if (v.set && v.origins) {
          if (barProj.key !== v.setKey) barProj = { key: v.setKey, p: Doll.project(v.set, v.origins, 0, v.look, v.shell) };
          const p = barProj.p, hurt = Doll.hurt(v), marks = Doll.marks(v, v.origins).filter((k) => k.kind === "wound").map((k) => ({ x: k.at[0], y: k.at[1], bleeds: !!k.bleeds }));
          const dead = Number.isInteger(v.parts) ? v.parts : null;
          body = { cells: p.cells, lo: p.lo, hi: p.hi, hurt, dead, marks, key: `${v.setKey}:${dead}:${[...hurt].map(([k, w]) => `${k}=${w.toFixed(2)}`).join(",")}:${marks.map((k) => `${k.x},${k.y},${k.bleeds}`).join(";")}` };
        } else body = null;
      } catch (e) { logOnce("bar body", e); body = null; }
      barBody = body;
    }
    const felt = Readout.shown(feltLog, now, readoutKnobs);
    try { Bar.draw(barDom, m, pictureOf, { body, felt: Object.assign([], barPatch && barPatch.felt ? barPatch.felt : felt) }); barInset = 0; } catch (e) { logOnce("bar", e); }
  }
  function drawHud(now, posed, viewProj, size, blind, screen) {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = size;
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
      overlay.style.width = `${width}px`;
      overlay.style.height = `${height}px`;
    }
    hud.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { samples } = aim;
    const seeAt = blind ? (p) => 1 - Sight.murkAt(blind, p) : null;
    const points = samples ? Hud.reticle(samples, viewProj, width, height, seeAt) : [];
    const reach = !!aim.contact;
    const contact = reach ? Hud.project(aim.contact, viewProj, width, height) : null;
    if (contact && seeAt) contact.see = seeAt(aim.contact);
    // (bodies, slice 4: the two logs and the report take the clone's
    // conditions' place)
    const felt = Readout.shown(feltLog, now, readoutKnobs), seen = Readout.shown(seenLog, now, readoutKnobs);
    const report = reportOf(now);
    // (the bow, slice 1b: the draw's share of full, as its string shows it)
    // (throwing, slice 1: and a wind-up's share of full)
    // (the flail, slice 2: a spin's head speed over the most the arm can give it)
    const spin = flailStates.get(PLAYER), spun = fp.swing && fp.swing.held && spin && spin.mode === "spin" && spin.seen === flailClock.now;
    const charge = spun ? spin.share : fp.swing && fp.swing.held ? Attack.charge(fp.swing, now) : throwWinds.has(PLAYER) ? throwShare(PLAYER, now) : Bow.held(holds, arms, PLAYER) ? Bow.meter(bowShows.get(PLAYER)) : gunCharge(now); // (modern guns, slice 2a: a battery gun's charge)
    // a blunt weapon's head: a disc on its middle where the path ends, its
    // size there
    let head = null;
    if (aim.head && samples && samples.length) {
      const s = samples[samples.length - 1], f = (aim.head.from + aim.head.to) / 2;
      for (let k = 0; k < 3; k++) headAt[k] = s.base[k] + (s.tip[k] - s.base[k]) * f;
      const at = Hud.project(headAt, viewProj, width, height), r = Hud.discRadius(headAt, aim.head.radius, viewProj, width, height);
      head = at && r > 0 ? { x: at.x, y: at.y, r } : null;
      if (head && seeAt) head.see = seeAt(headAt);
    }
    // (what the swap offers: a weapon the hands cannot take is named, with
    // no ring, and holding E does nothing; nothing in reach, E held and a
    // hand holding something, E + click puts it down: Hud.swapBox)
    const error = swapError && now < swapError.until ? swapError.text : null;
    if (swapError && !error) swapError = null;
    const swap = Hud.swapBox({ offer: swapOffer || (grabHint ? { text: grabHint } : null), progress: Rack.progress(holdE), error, put: putOffer });
    const cursor = input.cursor.known ? { x: input.cursor.x, y: input.cursor.y } : null;
    // (the clone's death takes the view name's place, the later of the two)
    // (and the grip's notice, the later of it and the clone's death)
    // (and the clone's mode, P's: the latest of the three still showing)
    const dead = cb.deadAt === null ? null : { text: "CLONE DEAD", since: cb.deadAt };
    // (stage 3E: a new clone named with what it carries, as the server's holds say)
    const arrival = respawn.arrivedAt === null ? null : { text: Respawn.note(holds, CLONE), since: respawn.arrivedAt };
    let note = dead;
    for (const n of [gripNote, modeNote, loadoutNote, arrival]) if (n && (!note || n.since >= note.since) && Hud.notice(n.text, n.since, now) !== null) note = n;
    const label = Hud.slot(input.view, viewChangedAt, note, now);
    // (wind.show on: the testing bars, both bodies' wind with a mark at each capacity)
    const wind = windKnobs.show ? { player: playerWind, clone: cb.wind } : undefined;
    // (blood, slice 1: woozy, the view darkens and closes from the edges)
    const vignette = Stage.vignette(woozyOf(PLAYER));
    // (blood, slice 2, the owner: a ring like the charge's shows how long the wrap has left)
    const wrap = (giveIn.since !== null && !giveIn.sent ? Math.min(1, (now - giveIn.since) / GIVE_IN_MS) : null) // (crippling: K held, the ring fills to giving in)
      ?? Belt.progress(wrapState, now, Belt.wrapMs(tuningValues, (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0)))
      ?? Lodged.progress(pullState, now, Lodged.knobs(tuningValues).pullMs) // (the bow, slice 3: the same ring for a pull)
      ?? Lodged.progress(gunReload, now, gunReload.ms || gunKnobs().reloadMs); // (firearms, slice 1: and for a reload; slice 3: the revolver's by its rounds)
    // (ranged aiming: the crosshair, red on the clone, a hit's tick, opened by the kick)
    const cross = rangedUp() ? { red: !!(rangedAim && rangedAim.body), tick: Math.max(0, 1 - (now - hitTickAt) / TICK_MS), gap: 150 * Math.abs(gunRecoil.up) } : null;
    barFrame(now);
    Hud.draw(hud, { width, height, points, felt: barUp ? null : felt, seen, report, reach, contact, charge, wrap, head: aim.close ? null : head, swap, close: aim.close, view: input.view, cursor, label, screen, wind, vignette, cross, inset: barUp ? barInset : 0, bottom: barUp && (screen || report) ? Bar.height(barDom) : 0 });
  }

  // A pair's carries on `angles` (3D-1, body `id` holding two items): each
  // at its own side (Attack.carry, paired); tired (`breath`, Wind.breath's,
  // or null: none) each lower (Hands.lower by Hands.carryLow), the
  // guarding hand's (`guardHand`) less by `guardW` as its guard rises.
  // (`guardHand`: the guarding hand, or every guarding hand, stage 3D-3)
  function carryPair(angles, id, breath, guardHand, guardW) {
    const guarding = (h) => (Array.isArray(guardHand) ? guardHand.includes(h) : h === guardHand);
    for (const e of Weapons.items(holds, id, arms)) {
      const r = Attack.rowFor(arms.weapons, e.weapon, e.grip);
      if (!r) continue;
      Attack.carry(rig, angles, r, e.hand, e.grip, true);
      if (breath) Hands.lower(rig, angles, Hands.carrySide(Attack.style(r, e.grip), e.hand), Hands.carryLow(breath) * (1 - (guarding(e.hand) ? guardW : 0)));
    }
  }
  // A pair's entries as Hands.carryBlend takes them (one per hand, paired).
  const pairList = (id) => Weapons.items(holds, id, arms).map((e) => ({ item: e.item, hand: e.hand, grip: e.grip, paired: true }));
  // Whether a body (record `rec`) can lean on hand n (0 left, 1 right): its
  // arm and hand work (`armWorks`), and it holds nothing in it (each hand
  // that carries something, 3D-1; a two-handed one counts as the right's,
  // as before; the gloves as the right's, as before).
  function handWorks(rec, n) {
    const side = n === 0 ? "left" : "right";
    if (wears(rec.id) ? n === 1 : Weapons.items(holds, rec.id, arms).some((e) => e.hand === side)) return false;
    return armWorks(rec, n);
  }
  // What body `body` holds, as a key (Guard.holding: a change under a
  // raised guard is told down and up again), null holding nothing: both
  // hands' items and grips, and the hand that guards (Guard.hand, 3D-1).
  function heldKey(body) {
    const list = Weapons.items(holds, body, arms);
    if (!list.length) return null;
    return `${list.map((e) => `${e.item}:${e.weapon}:${e.hand}:${e.grip}`).join(",")}|${guardHands(body).join(",")}`;
  }
  // Guard record `g`'s line for this frame's wish `wants` (Guard.step),
  // sent when there is one; unsent, offered again next frame.
  function tellGuard(g, wants, now) {
    const line = Guard.step(g, wants, now);
    if (line && net && net.send(line)) Guard.sent(g);
  }
  // Whether a body's arm n (0 left, 1 right) and its hand work: none of them
  // is limp (by its caps; a lost part is limp).
  function armWorks(rec, n) {
    const side = n === 0 ? "left" : "right";
    for (const id of [`upper-${side}-arm`, `lower-${side}-arm`, `${side}-hand`]) if (partLimp(rec, id)) return false;
    return true;
  }
  // (beasts, slice 1b) Whether a beast held in its stance (Creature.stance)
  // can no longer stand and goes limp, a ragdoll from where it stood: fewer
  // than three legs that work (a front leg is an arm's slots, a hind leg a
  // leg's and foot's; a lost part is limp) or its trunk limp (the spine cut)
  // (knocked out or killed it is limp already: Down.limp, locked).
  function beastFalls(id, rec) {
    if (!Creature.stance(kindOf(id))) return false;
    if (partLimp(rec, "torso") || partLimp(rec, "hips")) return true;
    return beastLegs(rec) < 3;
  }
  // How many of a beast's four legs work (beastFalls').
  function beastLegs(rec) {
    let legs = (armWorks(rec, 0) ? 1 : 0) + (armWorks(rec, 1) ? 1 : 0);
    for (const side of ["left", "right"]) if (!partLimp(rec, `${side}-leg`) && !partLimp(rec, `${side}-foot`)) legs++;
    return legs;
  }
  // (beasts, slice 2) A dog's mind, on the page (the meadow's dog is no
  // fighter): friendly until hurt. Hurt (a blow landed on it: its flinch
  // changed) it runs from you for `DOG.fleeMs`, and shies from your hand
  // while it remembers; petted (petBeast) it stays by you, glad, for
  // `DOG.petMs`; with you within `DOG.near` m it trots up and stands a
  // little off you (its place is its hips: its head comes nearer); else it wanders near where it was first seen, a new
  // spot every few seconds. On three legs it hobbles at `DOG.lame` of its
  // pace. (slice 3) Hurt on all four legs it turns on you instead: it runs
  // at you and bites (dogBite) while it is angry; a lame dog still runs.
  // What it wants this frame: { goal [x, z], face (yaw), walk (m/s),
  // wiggle (0..1), bite (a bite now) }, its record on `cb.dog`.
  const DOG = { fleeMs: 20000, petMs: 6000, near: 14, stand: 1.6, reach: 2.2, trot: 2.6, walk: 1.2, amble: 0.8, run: 4.5, roam: 6, lame: 0.4, edge: 37,
    // (slice 3) angry: its hips this far off you (its jaw at you), a bite
    // when its front teeth are within `bite` m of you, one each `biteMs`,
    // its lunge `lungeMs` long, at you and `lungeOver` past, `lungeM` at most
    close: 0.9, bite: 0.7, biteMs: 1100, lungeMs: 260, lungeM: 0.6, lungeOver: 0.15,
    // (slice 4) the share of bites that clamp on, when its teeth end
    // within `latchReach` m of a part of you; held, a shake each
    // `shakeMs`, let go after `latchMs`, or at a blow with `letGoStruck`
    latchPm: 0.55, latchReach: 0.32, shakeMs: 650, latchMs: 4500, letGoStruck: 0.35,
    // (slice 5) the pack: a dog hurt riles every packmate within `pack` m.
    // Feeding: the dead (yours, or another kind's) within `smell` m drawn
    // to, its hips `feedStand` m off the part it eats (its head down), a
    // gnaw each `gnawMs`, the teeth torn `ripM` back toward it; left when
    // what is left of the body is under `leftPm` of what it found; the
    // living you within `growl` m warned off, within `guard` m bitten
    // (`guardMs` of anger)
    pack: 18, smell: 30, feedStand: 0.72, gnawMs: 1300, ripM: 0.16, leftPm: 0.3, growl: 4, guard: 2, guardMs: 8000,
    // (slice 5) hunger: 0..1, full to starving over `hungerS` s, each gnaw
    // `gnawFeeds` of it; past `hungry` it hunts the nearest living deer
    // within `hunt` m, and a packmate hunting within `pack` m draws it in
    hungerS: 150, gnawFeeds: 0.05, hungry: 0.6, hunt: 40 };
  // (beasts, slice 5) A deer's mind: it grazes (its head down, standing a
  // while, then a few steps to fresh grass) and flees what it fears: you
  // within `wary` m (`scared` m once you have hurt it), a dog within `dogs`
  // m (`hunted` m when it hunts); away from the nearest, `run` m/s, held
  // inside the field's edge, so a pack can corner it.
  const DEER = { wary: 10, scared: 30, dogs: 12, hunted: 28, run: 6, amble: 0.7, graze: [4000, 9000], roam: 5, hurtMs: 30000 };
  function dogMind(b, now) {
    const d = b.dog || (b.dog = { goal: null, until: 0, hurtAt: -Infinity, flinch: b.flinch, petAt: -Infinity, home: b.state.pos.slice(), wiggle: 0, biteAt: -Infinity });
    if (b.flinch !== d.flinch) { d.flinch = b.flinch; if (b.flinch) { d.hurtAt = now; d.petAt = -Infinity; rilePack(b, now); } }
    // (slice 5: a beast's body lies ahead of its place: its middle, the
    // torso's and hips' between)
    const mid = Creature.stance(kindOf(PLAYER)) && rig && playerBones ? beastMiddle(playerBones) : null;
    const me = b.state.pos, you = mid || player.p, dx = you[0] - me[0], dz = you[2] - me[2], dist = Math.hypot(dx, dz) || 1e-6;
    const youLive = !deaths.has(PLAYER);
    const faceTo = (x, z) => Math.atan2(-(x - me[0]), -(z - me[2])); // (forward is [-sin yaw, -cos yaw])
    const edge = (v) => Math.max(-DOG.edge, Math.min(DOG.edge, v));
    const pace = beastLegs(b.rec) < 4 ? DOG.lame : 1;
    let out;
    const angry = youLive && ((now - d.hurtAt < DOG.fleeMs && dist < DOG.near + 6) || (preyOf && d.hunting === PLAYER));
    // (slice 5) the dead it would eat, and whether it is at them
    const food = !angry ? foodNow(b, now) : null;
    if (!food && d.feeding) { d.feeding = null; }
    // (slice 4) its jaw's hold (grappling's, the head holding), as the
    // server says it stands
    const held = Grapple.holdsBy(grapple, b.id).find((g) => g.by === 0) || null;
    if (held && !d.latchedOn) { d.latchedOn = now; d.shakeAt = now; d.shakes = 0; d.latchFlinch = b.flinch; latchSay(b, held, "on", now); }
    if (!held && d.latchedOn) { d.latchedOn = 0; latchSay(b, null, "off", now); d.biteAt = now; }
    if (held) {
      // shaking it while it holds; letting go after `latchMs`, at once
      // on three legs, and perhaps when struck
      const struck = b.flinch !== d.latchFlinch;
      d.latchFlinch = b.flinch;
      const quit = now - d.latchedOn > DOG.latchMs || pace < 1 || (struck && Math.random() < DOG.letGoStruck);
      if (quit && net && !(now - (d.unlatchAt || -Infinity) < 500)) { d.unlatchAt = now; net.send(`unlatch ${b.id}`); }
      const shake = !quit && now - d.shakeAt >= DOG.shakeMs;
      if (shake) { d.shakeAt = now; d.shakes++; }
      out = { goal: null, face: faceTo(you[0], you[2]), walk: 0, wiggle: 1, shake: shake ? held : null };
    } else if (angry && pace === 1) {
      const gx = you[0] - (dx / dist) * DOG.close, gz = you[2] - (dz / dist) * DOG.close;
      const tip = b.bones && head >= 0 ? jawOf(b).tip : null, np = tip && Creature.stance(kindOf(PLAYER)) ? nearestPart(tip, PLAYER) : null;
      const jaw = np ? np.d : tip ? Math.hypot(tip[0] - you[0], tip[2] - you[2]) : Infinity;
      const bite = jaw < DOG.bite && !(now - d.biteAt < DOG.biteMs);
      if (bite) { d.biteAt = now; d.latchTry = Math.random() < DOG.latchPm; }
      // (slice 4: as its lunge ends, its teeth in you, it may clamp on)
      if (d.latchTry && d.lungeAt && now - d.lungeAt >= DOG.lungeMs) {
        d.latchTry = false;
        const part = tip ? nearestPart(tip, PLAYER) : null;
        if (part && part.d < DOG.latchReach && net) net.send(`latch ${b.id} ${PLAYER} ${part.part}`);
      }
      out = { goal: [gx, gz], face: faceTo(you[0], you[2]), walk: DOG.run, wiggle: 0, bite };
      d.goal = null;
    } else if (angry) {
      const gx = edge(me[0] - (dx / dist) * 8), gz = edge(me[2] - (dz / dist) * 8);
      out = { goal: [gx, gz], face: faceTo(gx, gz), walk: DOG.run * pace, wiggle: 0 };
      d.goal = null;
    } else if (food) {
      // (slice 5) to the body and down at it, gnawing and tearing; you,
      // living and near, warned off and then bitten
      const at = food.at, fx = at[0] - me[0], fz = at[2] - me[2], fd = Math.hypot(fx, fz) || 1e-6;
      const gx = at[0] - (fx / fd) * DOG.feedStand, gz = at[2] - (fz / fd) * DOG.feedStand;
      const there = Math.hypot(gx - me[0], gz - me[2]) < 0.3;
      if (!d.feeding || d.feeding.id !== food.id) d.feeding = { id: food.id, gnaws: 0, gnawAt: now };
      d.feeding.down = there;
      if (there && now - d.feeding.gnawAt >= DOG.gnawMs) { d.feeding.gnawAt = now; if (dogGnaw(b, food, now)) { d.feeding.gnaws++; d.hunger = Math.max(0, (d.hunger || 0) - DOG.gnawFeeds); } }
      if (youLive && dist < DOG.guard && pace === 1) { d.hurtAt = now - DOG.fleeMs + DOG.guardMs; d.feeding = null; feedSay(b, null, "guard", now); }
      else if (youLive && dist < DOG.growl) feedSay(b, null, "growl", now);
      out = { goal: there ? null : [gx, gz], face: faceTo(at[0], at[2]), walk: (fd > 4 ? DOG.trot : DOG.walk) * pace, wiggle: 0 };
      d.goal = null;
    } else if (now - d.petAt < DOG.petMs) {
      out = { goal: null, face: faceTo(you[0], you[2]), walk: 0, wiggle: 1 };
    } else if (dist < DOG.near && now - d.hurtAt >= DOG.fleeMs) {
      const gx = you[0] - (dx / dist) * DOG.stand, gz = you[2] - (dz / dist) * DOG.stand;
      out = { goal: dist > DOG.stand + 0.25 ? [gx, gz] : null, face: faceTo(you[0], you[2]), walk: (dist > 4 ? DOG.trot : DOG.walk) * pace, wiggle: dist < 3 ? 0.35 : 0 };
      d.goal = null;
    } else {
      if (!d.goal || now > d.until || Math.hypot(d.goal[0] - me[0], d.goal[1] - me[2]) < 0.4) {
        const a = Math.random() * 2 * Math.PI, r = Math.random() * DOG.roam;
        d.goal = [edge(d.home[0] + Math.cos(a) * r), edge(d.home[2] + Math.sin(a) * r)];
        d.until = now + 5000 + Math.random() * 6000;
      }
      out = { goal: d.goal, face: faceTo(d.goal[0], d.goal[1]), walk: DOG.amble * pace, wiggle: 0 };
    }
    d.wiggle += ((out.wiggle || 0) - d.wiggle) * 0.1;
    return out;
  }
  // (beasts, slice 3) The bite: the jaw's segment (`JAW_BACK` to
  // `JAW_TIP`, the head bone's frame, metres: the dog's sculpt, dog.rs)
  // lunged at you over `DOG.lungeMs` (dogBite's reach), sent as the
  // server's `bite` (crate::bite: its teeth's blow, timed by the bare
  // fist's light row, the segment as long as that row: its front 90 mm).
  const JAW_BACK = [0, 0.0585, 0.139], JAW_TIP = [0, 0.137, 0.256], BITE_SAMPLES = 5;
  // (beasts, slice 4) The lower jaw, drawn on its own bone (Rig.jawSkin):
  // the head's voxels below the mouth's line (`JAW_UP`, the muzzle's up in
  // the head's frame) from just behind the back of the mouth on, hinged
  // there (`JAW_HINGE`, m), opened by `jawAngle`.
  const JAW_ALONG = [0, 0.56, 0.83], JAW_UP = [0, 0.83, -0.56], JAW_HINGE = [0, 0.047, 0.122];
  function jawPicks(v) {
    const m = (voxelMm || 20) / 1000, q = [v.x * m - JAW_BACK[0], v.y * m - JAW_BACK[1], v.z * m - JAW_BACK[2]];
    const along = q[1] * JAW_ALONG[1] + q[2] * JAW_ALONG[2], up = q[1] * JAW_UP[1] + q[2] * JAW_UP[2];
    return along > -0.04 && up < -0.006;
  }
  // How far body `b`'s jaw is open now (rad): wide then snapped shut over
  // a bite's lunge; clamped round what it holds, worked open and shut as
  // it shakes; panting a little when it runs; else shut.
  const JAW_WIDE = 0.62, JAW_CLAMP = 0.22;
  function jawAngle(b, now) {
    const d = b.dog;
    if (!d || !d.on) return 0;
    if (d.latchedOn) {
      const shook = d.shakeAt ? (now - d.shakeAt) / DOG.shakeMs : 1;
      return JAW_CLAMP + (shook < 0.5 ? 0.08 * Math.sin(shook * 2 * Math.PI * 2) : 0);
    }
    if (d.feeding && d.feeding.down) {
      // (slice 5) gnawing: wide as it bites in, worked as it tears
      const u = (now - d.feeding.gnawAt) / DOG.gnawMs;
      return u < 0.35 ? JAW_WIDE * 0.8 * Math.sin(Math.PI * u / 0.35) + 0.08 : 0.08 + 0.12 * Math.abs(Math.sin(u * Math.PI * 3));
    }
    if (d.lungeAt && now - d.lungeAt < DOG.lungeMs) {
      const u = (now - d.lungeAt) / DOG.lungeMs;
      return u < 0.55 ? JAW_WIDE * Math.min(1, u / 0.3) : JAW_WIDE * Math.max(0, 1 - (u - 0.55) / 0.3);
    }
    const sp = b.pose ? b.pose.speed || 0 : 0;
    return sp > 1.5 ? 0.12 + 0.05 * Math.sin(now / 90) : 0;
  }
  // Body `b`'s jaw in the world as last posed: { back, tip } (metres).
  function jawOf(b) {
    const M = b.bones, o = 16 * head;
    const at = (l) => [0, 1, 2].map((i) => M[o + i] * l[0] + M[o + 4 + i] * l[1] + M[o + 8 + i] * l[2] + M[o + 12 + i]);
    return { back: at(JAW_BACK), tip: at(JAW_TIP) };
  }
  function dogBite(b, now) {
    if (!rig || !playerPose.pos || !b.bones || head < 0 || !net) return false;
    const jaw = jawOf(b), back = jaw.back, tip = jaw.tip;
    const fist = arms && arms.weapons && arms.weapons.fist, len = fist ? Number(fist.length_mm) / 1000 : 0.09;
    const span = Math.hypot(back[0] - tip[0], back[1] - tip[1], back[2] - tip[2]) || 1;
    const base = tip.map((v, i) => v + ((back[i] - v) * len) / span);
    // (toward your middle at its jaw's height, held to your body's, and
    // `DOG.lungeOver` past it; no further than `DOG.lungeM`)
    // (slice 5: a beast's body lies ahead of its place, so at the middle
    // of its part nearest the teeth)
    const np = Creature.stance(kindOf(PLAYER)) ? nearestPart(tip, PLAYER) : null;
    const you = np ? np.at : [player.p[0], Math.min(player.p[1] + 1.3, Math.max(player.p[1] + 0.3, tip[1])), player.p[2]];
    const to = you.map((v, i) => v - tip[i]), far = Math.hypot(to[0], to[1], to[2]) || 1;
    const reach = Math.min(DOG.lungeM, far + DOG.lungeOver), f = to.map((v) => v / far);
    const samples = [];
    for (let k = 0; k < BITE_SAMPLES; k++) {
      const s = (reach * k) / (BITE_SAMPLES - 1);
      samples.push({ base: base.map((v, i) => v + f[i] * s), tip: tip.map((v, i) => v + f[i] * s) });
    }
    let line;
    try {
      line = Respawn.tail(Cut.request(b.id, "fist", "light", "bite", reach / (DOG.lungeMs / 1000), 0, DOG.lungeMs, samples, [playerTarget()], undefined, { attacker: windClaim(b.id, now), bodies: [[PLAYER, windClaim(PLAYER, now)]] }, null), enemy);
    } catch (e) {
      logOnce("dog bite", e);
      return false;
    }
    if (!net.send(line)) return false;
    Cut.sent(replies, Bout.testTag());
    b.dog.lungeAt = now;
    const at = preyOf ? ` the ${Creature.row(kindOf(preyOf.id)).name}` : "";
    Readout.push(seenLog, { key: preyOf ? `dog bites ${preyOf.id}` : "dog bites", one: `The ${Creature.row(kindOf(b.id)).name} bites${at}!`, many: (n) => `The ${Creature.row(kindOf(b.id)).name} bites${at} again and again!` }, now, readoutKnobs);
    return true;
  }
  // (beasts, slice 4) The part of body `id` whose middle (Grapple.partPoint)
  // is nearest the world point `p`: { part, d (m) }, or null.
  function nearestPart(p, id) {
    const bones = id === PLAYER ? playerBones : npcs.has(id) ? npcs.get(id).bones : null;
    if (!bones || !rig) return null;
    let best = null;
    for (let part = 0; part < rig.parts.length; part++) {
      const at = Grapple.partPoint(rig, bones, part);
      if (!at) continue;
      const d = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
      if (!best || d < best.d) best = { part, d, at };
    }
    return best;
  }
  // (beasts, slice 4) A shake of what body `b`'s jaw holds (`g`, its
  // hold): its teeth dragged across the held part, side to side by turns,
  // sent as a bite (crate::bite), its jaw worked (jawAngle).
  const SHAKE_M = 0.14;
  function dogShake(b, g, now) {
    if (!rig || !b.bones || head < 0 || !net) return false;
    const bones = g.target === PLAYER ? playerBones : npcs.has(g.target) ? npcs.get(g.target).bones : null;
    const at = bones ? Grapple.partPoint(rig, bones, g.part) : null;
    if (!at) return false;
    const jaw = jawOf(b), along = jaw.tip.map((v, i) => v - jaw.back[i]), al = Math.hypot(...along) || 1;
    const fist = arms && arms.weapons && arms.weapons.fist, len = fist ? Number(fist.length_mm) / 1000 : 0.09;
    const side = b.dog.shakes % 2 ? 1 : -1, r = [Math.cos(b.state.yaw) * side, 0, -Math.sin(b.state.yaw) * side];
    const samples = [];
    for (let k = 0; k < BITE_SAMPLES; k++) {
      const s = SHAKE_M * (2 * k / (BITE_SAMPLES - 1) - 1);
      const tip = at.map((v, i) => v + r[i] * s + (along[i] / al) * 0.03);
      samples.push({ base: tip.map((v, i) => v - (along[i] / al) * len), tip });
    }
    const tn = npcs.get(g.target), target = g.target === PLAYER ? playerTarget() : tn ? Clone.target(tn.state, tn.angles, tn.root, tn.id) : null; // (slice 5: a deer held too)
    if (!target) return false;
    let line;
    try {
      line = Respawn.tail(Cut.request(b.id, "fist", "light", "bite", (2 * SHAKE_M) / (DOG.lungeMs / 1000), 0, DOG.lungeMs, samples, [target], undefined, { attacker: windClaim(b.id, now), bodies: [[g.target, windClaim(g.target, now)]] }, null), enemy);
    } catch (e) {
      logOnce("dog shake", e);
      return false;
    }
    if (!net.send(line)) return false;
    Cut.sent(replies, Bout.testTag());
    latchSay(b, g, "shake", now);
    return true;
  }
  // (beasts, slice 4) What the readout says of a jaw's hold: clamped on,
  // shaken, let go.
  function latchSay(b, g, what, now) {
    const name = Creature.row(kindOf(b.id)).name, part = g ? Grapple.name(g.part) : "";
    const yours = g && g.target === youId() ? `your ${part}` : g && npcs.has(g.target) ? `the ${Creature.row(kindOf(g.target)).name}'s ${part}` : `its ${part}`;
    const line = what === "on" ? { key: "latch on", one: `The ${name} clamps its jaws on ${yours}!` }
      : what === "shake" ? { key: "latch shake", one: `The ${name} shakes ${yours}.`, many: (n) => `The ${name} shakes ${yours} (x${n}).` }
      : { key: "latch off", one: `The ${name} lets go.` };
    Readout.push(seenLog, line, now, readoutKnobs);
  }
  // (beasts, slice 5) The deer a hungry dog hunts: the nearest living
  // deer within `DOG.hunt` m when it is past `DOG.hungry` or a packmate
  // near it hunts; none while it is angry with you, petted, or eating.
  // Its hunger grows here, frame by frame. The deer's npc, or null.
  function preyFor(b, now) {
    const d = b.dog;
    if (!d) return null;
    if (d.hungerAt === undefined) { d.hungerAt = now; d.hunger = d.hunger ?? Math.random() * 0.4; }
    d.hunger = Math.min(1, d.hunger + (now - d.hungerAt) / 1000 / DOG.hungerS);
    d.hungerAt = now;
    const me = b.state.pos, near = (n, m) => Math.hypot(n.state.pos[0] - me[0], n.state.pos[2] - me[2]) < m;
    const riled = !deaths.has(PLAYER) && now - d.hurtAt < DOG.fleeMs, petted = now - d.petAt < DOG.petMs;
    const eating = d.feeding && d.feeding.down && d.hunger > 0.1;
    let pack = false;
    for (const n of npcs.values()) if (n !== b && n.dog && n.dog.hunting && kindOf(n.id) === kindOf(b.id) && near(n, DOG.pack)) pack = true;
    if (riled || petted || eating || !(d.hunger > DOG.hungry || pack)) { d.hunting = null; return null; }
    let best = null, bd = DOG.hunt;
    for (const n of npcs.values()) {
      if (n === b || deaths.has(n.id) || n.f.locked || Creature.row(kindOf(n.id)).bites || !Creature.stance(kindOf(n.id))) continue;
      const dd = Math.hypot(n.state.pos[0] - me[0], n.state.pos[2] - me[2]);
      if (dd < bd) { bd = dd; best = n; }
    }
    if (best && d.hunting !== best.id) Readout.push(seenLog, { key: `hunt ${best.id}`, one: `The dogs give chase to the ${Creature.row(kindOf(best.id)).name}!` }, now, readoutKnobs);
    d.hunting = best ? best.id : null;
    return best;
  }
  // A beast's middle (world m) by its bones: between its torso's and its
  // hips' middles (Grapple.partPoint); null without them.
  function beastMiddle(bones) {
    const ti = anatomyParts ? anatomyParts.findIndex((p) => p.id === "torso") : -1, hi = anatomyParts ? anatomyParts.findIndex((p) => p.id === "hips") : -1;
    const t = ti >= 0 ? Grapple.partPoint(rig, bones, ti) : null, h = hi >= 0 ? Grapple.partPoint(rig, bones, hi) : null;
    return t && h ? [(t[0] + h[0]) / 2, (t[1] + h[1]) / 2, (t[2] + h[2]) / 2] : t || h;
  }
  // `fn` run with the deer `prey` as the player (asFoe's swap: every rule
  // a dog's mind and bite read of "you" reads the deer), `preyOf` set so
  // the readout names it.
  let preyOf = null;
  function asPrey(prey, fn) {
    const was = preyOf;
    preyOf = { id: prey.id, you: was ? was.you : PLAYER };
    try { return asFoe({ foe: prey.id }, fn); } finally { preyOf = was; }
  }
  // Your own body (the player's, also inside asPrey).
  const youId = () => (preyOf ? preyOf.you : PLAYER);
  function deerMind(b, now) {
    const d = b.dog || (b.dog = { goal: null, until: 0, hurtAt: -Infinity, flinch: b.flinch, petAt: -Infinity, home: b.state.pos.slice(), wiggle: 0, biteAt: -Infinity, grazing: false, grazeUntil: 0 });
    if (b.flinch !== d.flinch) { d.flinch = b.flinch; if (b.flinch) d.hurtAt = now; }
    const me = b.state.pos, pace = beastLegs(b.rec) < 4 ? DOG.lame : 1;
    const edge = (v) => Math.max(-DOG.edge, Math.min(DOG.edge, v));
    const faceTo = (x, z) => Math.atan2(-(x - me[0]), -(z - me[2]));
    // what it fears, each pushing it away the nearer it is
    let fx = 0, fz = 0, feared = false;
    const fear = (p, within) => {
      const dx = me[0] - p[0], dz = me[2] - p[2], dd = Math.hypot(dx, dz) || 1e-6;
      if (dd > within) return;
      feared = true;
      fx += (dx / dd) * (within - dd) / within;
      fz += (dz / dd) * (within - dd) / within;
    };
    if (!deaths.has(PLAYER)) fear(player.p, now - d.hurtAt < DEER.hurtMs ? DEER.scared : DEER.wary);
    for (const n of npcs.values()) {
      if (n === b || deaths.has(n.id) || n.f.locked || !Creature.row(kindOf(n.id)).bites) continue;
      fear(n.state.pos, n.dog && n.dog.hunting === b.id ? DEER.hunted : DEER.dogs);
    }
    let out;
    if (feared) {
      const fl = Math.hypot(fx, fz) || 1;
      let gx = edge(me[0] + (fx / fl) * 10), gz = edge(me[2] + (fz / fl) * 10);
      // (at the edge: along it, not into it)
      if (Math.hypot(gx - me[0], gz - me[2]) < 3) { gx = edge(me[0] - (fz / fl) * 10); gz = edge(me[2] + (fx / fl) * 10); }
      out = { goal: [gx, gz], face: faceTo(gx, gz), walk: DEER.run * pace, wiggle: 0 };
      d.grazing = false; d.goal = null;
    } else {
      if (d.grazing && now > d.grazeUntil) { d.grazing = false; const a = Math.random() * 2 * Math.PI, r = 1 + Math.random() * DEER.roam; d.goal = [edge(me[0] + Math.cos(a) * r), edge(me[2] + Math.sin(a) * r)]; d.until = now + 8000; }
      if (!d.grazing && (!d.goal || now > d.until || Math.hypot(d.goal[0] - me[0], d.goal[1] - me[2]) < 0.4)) { d.grazing = true; d.goal = null; d.grazeUntil = now + DEER.graze[0] + Math.random() * (DEER.graze[1] - DEER.graze[0]); }
      out = d.grazing ? { goal: null, face: b.state.yaw, walk: 0, wiggle: 0 } : { goal: d.goal, face: faceTo(d.goal[0], d.goal[1]), walk: DEER.amble * pace, wiggle: 0 };
    }
    return out;
  }
  // (beasts, slice 5) The meadow's beasts kept: one dead and laid down (or
  // never made), a new one asked for (`fighter`: the server makes it the
  // kind its id is, meadow::kind_at) each `KEEP_MS`.
  const KEEP_MS = 45000;
  let keptAt = performance.now();
  function keepMeadow(now) {
    if (!MEADOW || !net) return;
    if (now - keptAt < KEEP_MS) return;
    keptAt = now;
    if (npcs.size < MAX_FIGHTERS - 1) net.send("fighter");
  }
  // (beasts, slice 5) The pack riled: every other beast of `b`'s kind
  // within `DOG.pack` m of it angry with it (as if hurt, so a lame one
  // runs), unless it is angrier already.
  function rilePack(b, now) {
    for (const n of npcs.values()) {
      if (n === b || !n.dog || kindOf(n.id) !== kindOf(b.id) || deaths.has(n.id)) continue;
      if (Math.hypot(n.state.pos[0] - b.state.pos[0], n.state.pos[2] - b.state.pos[2]) > DOG.pack) continue;
      if (n.dog.hurtAt < now) { n.dog.hurtAt = now; n.dog.petAt = -Infinity; }
    }
  }
  // (beasts, slice 5) The dead body beast `b` would eat now: you dead, a
  // dead npc or a corpse (a `pieces` body) of another kind, the nearest
  // within `DOG.smell` m with enough of it left (`DOG.leftPm` of what
  // there was when first found, by its voxels); its part nearest `b`'s
  // head and that part's middle: { id, part, at, bones, target }, or null.
  const foodFound = new Map(); // body -> its voxel count when first found
  function foodFor(b, now) {
    if (!rig) return null;
    const kind = kindOf(b.id), me = b.state.pos, from = b.head || me;
    let best = null;
    const consider = (id, bones, target) => {
      if (!bones || kindOf(id) === kind) return;
      const entry = id === PLAYER ? playerBody : cuttable.get(id);
      const count = entry && entry.voxels ? entry.voxels.length : 0;
      if (!count) return;
      if (!foodFound.has(id)) foodFound.set(id, count);
      if (count < DOG.leftPm * foodFound.get(id)) return;
      let near = null;
      for (let part = 0; part < rig.parts.length; part++) {
        const at = Grapple.partPoint(rig, bones, part);
        if (!at) continue;
        const d = Math.hypot(at[0] - from[0], at[2] - from[2]);
        if (!near || d < near.d) near = { part, at, d };
      }
      if (!near) return;
      const d = Math.hypot(near.at[0] - me[0], near.at[2] - me[2]);
      if (d > DOG.smell || (best && d >= best.d)) return;
      // (keep to the body it eats: another a little nearer does not pull it off)
      best = { id, part: near.part, at: near.at, bones, target, d: b.dog && b.dog.feeding && b.dog.feeding.id === id ? d - 2 : d };
    };
    if (deaths.has(PLAYER) && playerBones) consider(PLAYER, playerBones, () => playerTarget());
    for (const n of npcs.values()) if (n !== b && deaths.has(n.id) && n.bones) consider(n.id, n.bones, () => Clone.target(n.state, n.angles, n.root, n.id));
    for (const [id, rec] of pieces.pieces) {
      if (rec.kind !== Pieces.BODY || !rec.shape) continue;
      let bones;
      try { bones = rec.foodBones = Pieces.bones(rig, rec, rec.foodBones || new Float32Array(16 * (rig.bones.length + Rig.BREAK_BONES))); } catch (e) { logOnce("food bones", e); continue; }
      consider(id, bones, () => ({ body: id, ...Pieces.target(rec) }));
    }
    return best;
  }
  // foodFor, looked again each `FOOD_MS` a beast (the corpses' bones are
  // not free)
  const FOOD_MS = 300;
  function foodNow(b, now) {
    const d = b.dog;
    if (d.foodAt !== undefined && now - d.foodAt < FOOD_MS) return d.food;
    d.foodAt = now;
    return (d.food = foodFor(b, now));
  }
  // (beasts, slice 5) A gnaw at the dead: `b`'s teeth sunk in the middle
  // of `food`'s part and torn back toward it (`DOG.ripM`), sent as a bite
  // (crate::bite) on the body; what the readout says of it.
  function dogGnaw(b, food, now) {
    if (!net) return false;
    let target;
    try { target = food.target(); } catch (e) { logOnce("dog gnaw target", e); return false; }
    if (!target) return false;
    const at = food.at, me = b.state.pos, bx = me[0] - at[0], bz = me[2] - at[2], bl = Math.hypot(bx, bz) || 1;
    // (the teeth come down from its side, through the part's middle and a
    // little past, dragged sideways by turns as they go: the tear. A
    // sweep begun inside the flesh meets none of it)
    const bn = Math.hypot(bx / bl, 0.6, bz / bl), back = [bx / bl / bn, 0.6 / bn, bz / bl / bn];
    const fist = arms && arms.weapons && arms.weapons.fist, len = fist ? Number(fist.length_mm) / 1000 : 0.09;
    const side = (b.dog.feeding && b.dog.feeding.gnaws % 2) ? 1 : -1, r = [-back[2] * side, 0, back[0] * side];
    const samples = [];
    for (let k = 0; k < BITE_SAMPLES; k++) {
      const u = k / (BITE_SAMPLES - 1), s = DOG.ripM * (1 - u) - 0.05 * u;
      const tip = at.map((v, i) => v + back[i] * s + r[i] * (u - 0.5) * DOG.ripM * 0.6);
      samples.push({ base: tip.map((v, i) => v + back[i] * len), tip });
    }
    let line;
    try {
      line = Respawn.tail(Cut.request(b.id, "fist", "light", "bite", (DOG.ripM + 0.05) / (DOG.lungeMs / 1000), 0, DOG.lungeMs, samples, [target], undefined, { attacker: windClaim(b.id, now), bodies: food.id === PLAYER || npcs.has(food.id) ? [[food.id, windClaim(food.id, now)]] : [] }, null), enemy);
    } catch (e) {
      logOnce("dog gnaw", e);
      return false;
    }
    if (!net.send(line)) return false;
    Cut.sent(replies, Bout.testTag());
    feedSay(b, food, "gnaw", now);
    return true;
  }
  // (beasts, slice 5) What the readout says of a beast at the dead: its
  // gnawing, its growl over its meal, its turning on you for it.
  function feedSay(b, food, what, now) {
    const name = Creature.row(kindOf(b.id)).name;
    const whose = !food ? "" : food.id === youId() ? "your body" : npcs.has(food.id) ? `the dead ${Creature.row(kindOf(food.id)).name}` : "the corpse";
    const part = food ? Grapple.name(food.part) : "";
    const line = what === "gnaw" ? { key: `gnaw ${food.id}`, one: `The ${name} tears at ${whose}'s ${part}.`, many: (n) => `The ${name}s are eating ${whose}.` }
      : what === "growl" ? { key: `growl ${b.id}`, one: `The ${name} growls over its meal.` }
      : { key: `guard ${b.id}`, one: `The ${name} turns on you, guarding its meal!` };
    Readout.push(seenLog, line, now, readoutKnobs);
  }
  // (beasts, slice 2) Holding E by a standing beast's head, nothing nearer
  // to take: it is petted (dogMind). Hurt lately, it shies from the hand.
  // Whether it had E this frame.
  function petFrame(dt, rackTarget) {
    // (slice 5: the nearest beast's head of the pack)
    let b = null;
    for (const n of npcs.values()) if (n.head && Creature.row(kindOf(n.id)).bites && (!b || Math.hypot(n.head[0] - player.p[0], n.head[2] - player.p[2]) < Math.hypot(b.head[0] - player.p[0], b.head[2] - player.p[2]))) b = n;
    if (!b || !b.head || !Creature.stance(kindOf(b.id)) || fp.locked || b.f.locked || deaths.has(b.id)) return false;
    if (!Down.allows(downOf(PLAYER).state, "reach") || Down.limp(downOf(b.id)) || beastFalls(b.id, b.rec)) return false;
    const d = Math.hypot(b.head[0] - player.p[0], b.head[2] - player.p[2]);
    if (d > DOG.reach || (rackTarget && rackTarget.d <= d)) return false;
    const name = Creature.row(kindOf(b.id)).name;
    swapTarget = null;
    putOffer = null;
    swapOffer = { text: `hold E: pet the ${name}`, take: true };
    if (!Rack.hold(holdE, input.held.has("KeyE"), dt, true, `pet:${b.id}`, null)) return true;
    const now = performance.now(), m = b.dog;
    const shy = !!m && now - m.hurtAt < DOG.fleeMs;
    if (m && !shy) m.petAt = now;
    Readout.push(seenLog, shy ? { key: "pet shy", one: `The ${name} shies from your hand.` } : { key: "pet", one: `You pet the ${name}. Its whole hind end wags.` }, now, readoutKnobs);
    return true;
  }
  // Whether a body's part `id` is limp (by its caps; a lost part is limp).
  function partLimp(rec, id) {
    const i = anatomyParts ? anatomyParts.findIndex((p) => p.id === id) : -1;
    return i >= 0 && ((rec.pose.limp >> i) & 1) === 1;
  }

  // The posture a body's damage gives it this frame (record `rec`, its
  // cuttable entry `entry`; `fallback` while it has no caps), setting on its
  // pose what the posture is made with: what is left of its legs and its
  // hull, counted again when its voxels change; the side it cannot stand
  // on; the hands it can lean on; which way the last blow (`blow`,
  // Cut.flinch, or null) would fell it.
  function postureFor(rec, entry, fallback, blow) {
    const s = rec.pose;
    if (entry && skin && entry !== rec.legsOf && !rec.legsWait) {
      rec.legsOf = entry;
      rec.legs = Clone.legs(entry.voxels, skin, anatomyParts && anatomyParts.map((p) => p.id));
      s.hull = Motion.hull(rig, entry.rigid, (voxelMm || 25) / 2000); // what it rests on
    }
    const posture = rec.caps ? Clone.posture(rec.caps, rec.legs) : fallback;
    if (rec.caps) s.lame = Clone.lameSide(rec.caps, rec.legs);
    for (let n = 0; n < 2; n++) s.hands[n] = handWorks(rec, n);
    s.fall = Motion.fallOf(blow);
    return posture;
  }
  // How long a body (record `rec`) has been down and each part limp, on its
  // pose, at `now` (ms).
  function downAndLimp(rec, now) {
    const s = rec.pose;
    s.downFor = s.down ? (now - rec.downAt) / 1000 : 0;
    for (let i = 0; i < 16; i++) s.limpFor[i] = (now - rec.limpAt[i]) / 1000; // read for limp parts only
  }
  // Whether the player lies crumpled (or is going to): no swing then.
  // (slice 2: limp or rolling, Down's; down, it holds what it holds)
  const crumpled = () => fp.locked || Down.limp(downOf(PLAYER));

  // (The readout and bodies, slice 1) A living body goes limp: a ragdoll
  // (Ragdoll) made from its own voxels where it was last drawn, moving on
  // with its speed, while `want` (slice 2: Down.limp, its state limp or
  // rolling: a faint, a knock-out, death, a bad fall, a moment after lying
  // down, a roll). One rule for both bodies. Limp, the ragdoll's pose (its
  // pose ints) is drawn, struck and sent in place of the posture's, its
  // feet kept under its hips; a bone meeting the place faster than
  // `rag.blow_speed` is a landing (a `fall` line, once per `rag.land_ms`);
  // its own fall tracker waits. Gone limp by its own will, the ragdoll
  // starts with Down's throw (downThrow) instead of the body's speed. When
  // it ends (slice 2) the body is down: the lying pose eased from the
  // ragdoll's (layFrom, downLay), its yaw the ragdoll's.
  // limps: body → { rd, rigid, lastLand, yaw }
  const limps = new Map();
  const limpRoot = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
  function limpFrame(id, want, p, s, angles, root, entry, lastBones, vel, dt, now) {
    let L = limps.get(id);
    if (!want) {
      if (L) limps.delete(id);
      return false;
    }
    const rigid = entry && entry.rigid;
    if (!rig || !rigid || !rigid.count || !lastBones) return false;
    const metres = (voxelMm || 25) / 1000;
    if (!L || L.rigid !== rigid) {
      // (made again when its voxels change: from where it lies, moving on)
      const from = L ? Ragdoll.bones(L.rd, lastBones, new Float32Array(lastBones.length)) : lastBones;
      const rd = Ragdoll.make(rig, rigid, metres / 2, from, { density: densityOf.get(id), voxelM: metres });
      if (!rd) return false;
      const thrown = downThrow.get(id);
      downThrow.delete(id);
      if (L) Ragdoll.wake(rd);
      else Ragdoll.start(rd, thrown || [vel[0] || 0, vel[1] || 0, vel[2] || 0, 0, 0, 0]);
      L = { rd, rigid, lastLand: L ? L.lastLand : -Infinity, yaw: L ? L.yaw : s.yaw };
      limps.set(id, L);
    } else if (downThrow.has(id)) {
      // (a roll begun before the last limp's ragdoll was let go)
      Ragdoll.start(L.rd, downThrow.get(id));
      downThrow.delete(id);
    }
    const rd = L.rd;
    if (rd.asleep && Down.rolling(downOf(id))) Ragdoll.wake(rd);
    const out = Ragdoll.step(rd, dt, { gravity: Move.C.sv_gravity, place: Place.current(), water: ragWater }, ragKnobs);
    const ints = Ragdoll.pose(rd, null);
    if (out.blow && !(now - L.lastLand < ragKnobs.landMs)) bodyLands(id, out.blow, now); // (the sound pass, slice 4)
    if (out.blow && !(now - L.lastLand < ragKnobs.landMs) && net) {
      // a landing: its top the lowest point now plus how far its mass
      // centre fell since the last
      L.lastLand = now;
      const c = Ragdoll.centre(rd), top = Ragdoll.lowest(rd) + Math.max(0, rd.top - c[1]);
      rd.top = c[1];
      net.send(["fall", id, Math.round(top * 1000), 0, ...ints].join(" "));
    }
    const P = Pieces.pose(rig, ints);
    for (const key in rig.joints) if (angles[key] && P.angles[key]) angles[key].set(P.angles[key]);
    angles.lift = 0;
    angles.pitch = P.root.pitch;
    angles.roll = P.root.roll;
    // its feet under its hips: its place moved so its posture's root would
    // be the ragdoll's
    // (stuck in walls: carried against the place, so a ragdoll thrown
    // against a wall or under a low roof leaves the feet a hair off it, not
    // in it, Move.carry; the body stands up where it fits)
    Motion.root(s, angles, limpRoot);
    Move.carry(p, P.root.pos[0] - limpRoot.pos[0], P.root.pos[2] - limpRoot.pos[2], Move.C.HEIGHT, env);
    root.pos[0] = P.root.pos[0]; root.pos[1] = P.root.pos[1]; root.pos[2] = P.root.pos[2];
    root.yaw = P.root.yaw; root.pitch = P.root.pitch; root.roll = P.root.roll; root.lift = 0;
    L.yaw = P.root.yaw;
    return true;
  }
  // (prone and rising, slice 2) The floor's slope along a body that is on
  // the ground (Motion's `slope`, radians, + the front lower): the floor's
  // height SLOPE_REACH ahead of its place and behind it, along its yaw, as
  // high as SLOPE_UP over its feet (a step up) and, with none under one
  // end (a ledge), SLOPE_DROP below; 0 standing.
  const SLOPE_REACH = 0.7, SLOPE_UP = 0.35, SLOPE_DROP = 0.6;
  function slopeUnder(s) {
    const p = s.posture, place = Place.current();
    if (!place || !p || (p.to === 0 && p.u >= 1) || !s.pos) return 0;
    const fx = -Math.sin(s.yaw || 0), fz = -Math.cos(s.yaw || 0), y = s.pos[1];
    const at = (d) => {
      const g = Place.groundAt(place, s.pos[0] + fx * d, s.pos[2] + fz * d, y + SLOPE_UP);
      return g === null || g === undefined ? y - SLOPE_DROP : Math.max(y - SLOPE_DROP, g);
    };
    return Math.atan2(at(-SLOPE_REACH) - at(SLOPE_REACH), 2 * SLOPE_REACH);
  }
  // (slice 2) A body whose limp ended this frame (downLay) is down: its
  // yaw the ragdoll's as it lay, its lying posture the way it lies, eased
  // from the pose last drawn (`last`, still the ragdoll's). Before its
  // posture this frame. Whether it did.
  function layFrom(id, s, last) {
    if (!downLay.has(id) || !rig) return false;
    downLay.delete(id);
    const L = limps.get(id);
    if (L && Number.isFinite(L.yaw)) {
      s.yaw = L.yaw;
      if (npcs.has(id)) npcs.get(id).state.yaw = L.yaw;
      else if (!Input.over(input)) input.yaw = L.yaw;
    }
    Motion.lay(rig, s, Motion.fallOfTilt(last.pitch || 0, last.roll || 0), last);
    return true;
  }
  // (slice 2) This frame of body `id`'s state on the ground (Down.step):
  // `legs` the posture its legs and caps give (4: out), `ask` what it asks
  // { move (or a function of Down.able's answer), crouch, dash (a move
  // key's code or null), moveYaw, dashDir (a world [x, z], the clone's) }
  // (the player's keys, the clone's mind), `rec` its record, `w` its wind,
  // `lastBones` as last drawn. Pays what it spends, keeps the ragdoll's
  // throw and the lay. Returns Down's answer.
  function downFrame(id, legs, ask, rec, w, lastBones, now) {
    const d = downOf(id), s = rec.pose;
    const arms = [armWorks(rec, 0), armWorks(rec, 1)], stands = s.stand || [true, true];
    const able = Down.able({ legs: Math.min(legs, Down.DRAGGING), arms, stands });
    let dash = null;
    if (ask.dashDir) {
      // (the clone's: a world direction; toward the other side when this
      // one has no arm or leg to roll over)
      let dir = ask.dashDir, left = towardLeft(lastBones, dir);
      if (!able.roll[left ? 0 : 1] && able.roll[left ? 1 : 0]) { dir = [-dir[0], -dir[1]]; left = !left; }
      dash = { dir, left };
    } else if (ask.dash) {
      const code = ask.dash, y = ask.moveYaw;
      const f = code === "KeyW" ? 1 : code === "KeyS" ? -1 : 0, r = code === "KeyD" ? 1 : code === "KeyA" ? -1 : 0;
      const dir = [-Math.sin(y) * f + Math.cos(y) * r, -Math.cos(y) * f - Math.sin(y) * r];
      dash = { dir, left: towardLeft(lastBones, dir) };
    }
    const gasp = Wind.gasping(w, now) || woozyOf(id) > 0;
    const hit = (downHit.get(id) || -Infinity) > d.since;
    const fell = downFell.has(id);
    downFell.delete(id);
    const move = typeof ask.move === "function" ? !!ask.move(able) : !!ask.move;
    const o = Down.step(d, { legs, fell, move, crouch: !!ask.crouch, dash, able, windOk: w.wind > 0 && !Wind.gasping(w, now), hurt: Pain.wear(painState, id, now, painKnobs()), gasp, hit }, downKnobs, now);
    if (o.spend) Wind.spend(w, o.spend === "dash" ? Wind.cost("dash", {}, windKnobs) : downKnobs.riseWind, now, windKnobs);
    if (o.throw) downThrow.set(id, throwOf(o.throw, lastBones));
    if (o.lay) downLay.add(id);
    return o;
  }
  // (slice 2) The player's `stance 1 <x y z mm> <yaw pitch roll mrad>
  // <posture>` on each change of its state (Down's), so the server knows
  // what it may do; one refused (the rate) is sent again the next frame.
  function tellStance(now) {
    const st = downOf(PLAYER).state;
    if (!net || st === playerStanceSent.posture || now - playerStanceSent.at < 210) return;
    const p = player.p, int = (v) => Math.round(v) || 0, pp = playerPose.posture;
    const line = ["stance", PLAYER, int(p[0] * 1000), int(p[1] * 1000), int(p[2] * 1000), int(wrap(playerPose.yaw || 0) * 1000), int(wrap((pp && pp.pitch) || 0) * 1000), int(wrap((pp && pp.roll) || 0) * 1000), st].join(" ");
    if (net.send(line)) playerStanceSent = { posture: st, at: now };
  }
  // (the ladder, slice 2) the player's stance line now, whatever changed
  function tellStanceNow(now) {
    if (!net) return;
    const st = downOf(PLAYER).state, p = player.p, int = (v) => Math.round(v) || 0, pp = playerPose.posture;
    const line = ["stance", PLAYER, int(p[0] * 1000), int(p[1] * 1000), int(p[2] * 1000), int(wrap(playerPose.yaw || 0) * 1000), int(wrap((pp && pp.pitch) || 0) * 1000), int(wrap((pp && pp.roll) || 0) * 1000), st].join(" ");
    if (net.send(line)) playerStanceSent = { posture: st, at: now };
  }
  // Whether world direction `dir` ([x, z]) is toward the body's own left,
  // by its shoulders as last drawn (`bones`); toward the right without them.
  function towardLeft(bones, dir) {
    const l = boneOf("upper-left-arm"), r = boneOf("upper-right-arm");
    if (!bones || l < 0 || r < 0) return false;
    return (bones[16 * l + 12] - bones[16 * r + 12]) * dir[0] + (bones[16 * l + 14] - bones[16 * r + 14]) * dir[1] > 0;
  }
  const boneOf = (id) => (rig ? rig.bones.findIndex((b) => b.id === id) : -1);
  // The ragdoll's start [vx vy vz wx wy wz] for Down's throw `t`: lying
  // down, a push toward `dir` with a tip that way; a roll, across the
  // body's length toward the side `dir` is nearest, turning about that
  // length (a half turn over `roll.ms`, `roll.mm` along the floor).
  const LIE_PUSH = 1.2, LIE_TIP = 2.5; // m/s, rad/s (guesses: the body falls that way)
  function throwOf(t, bones) {
    const n = Math.hypot(t.dir[0], t.dir[1]) || 1, dx = t.dir[0] / n, dz = t.dir[1] / n;
    if (t.kind === "lie") return [dx * LIE_PUSH, 0, dz * LIE_PUSH, dz * LIE_TIP, 0, -dx * LIE_TIP];
    // its length, hips to head as last drawn (along z without them)
    const hips = boneOf("hips"), head = boneOf("head");
    let ax = 0, az = 1;
    if (bones && hips >= 0 && head >= 0) {
      ax = bones[16 * head + 12] - bones[16 * hips + 12];
      az = bones[16 * head + 14] - bones[16 * hips + 14];
      const l = Math.hypot(ax, az) || 1;
      ax /= l; az /= l;
    }
    const along = dx * ax + dz * az;
    let sx = dx - along * ax, sz = dz - along * az;
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-3) { sx = -az; sz = ax; } else { sx /= sl; sz /= sl; }
    const secs = Math.max(0.1, downKnobs.rollMs / 1000), v = downKnobs.rollM / secs, spin = Math.PI / secs;
    return [sx * v, 0.5, sz * v, sz * spin, 0, -sx * spin];
  }
  // A body's velocity this frame (m/s) from where it was (walkerWas).
  function velOf(id, p, dt) {
    const was = walkerWas.get(id);
    return was && dt > 0 ? [(p[0] - was[0]) / dt, (p[1] - was[1]) / dt, (p[2] - was[2]) / dt] : [0, 0, 0];
  }

  // (The readout and bodies, slice 1) A blow that landed (`c`: its place,
  // travel and targets; `msg` the reply) pushes each ragdoll it struck, a
  // piece or a body gone limp: the momentum the bodies took (`absorbed`,
  // Live.UNITS_PER_NS a kg·m/s) along its travel, × `rag.blow_share`.
  function ragBlow(c, msg) {
    if (!c || !c.at || !c.travel || !c.targets || !(msg.absorbed > 0)) return;
    const len = Math.hypot(c.travel[0], c.travel[1] || 0, c.travel[2]);
    if (!(len > 0)) return;
    const n = (msg.absorbed / Live.UNITS_PER_NS) * ragKnobs.blowShare / len;
    const j = [c.travel[0] * n, (c.travel[1] || 0) * n, c.travel[2] * n];
    const metres = (voxelMm || 25) / 1000;
    for (const id of c.targets) {
      if (id >= Pieces.FIRST_LOOSE) {
        const rec = pieces.pieces.get(id);
        Pieces.blow(pieces, id, c.at, j, metres ** 3 * (densityOf.get(rec ? rec.origin : CLONE) || 1000));
      } else if (limps.has(id)) Ragdoll.impulse(limps.get(id).rd, c.at, j);
    }
  }

  // (solid bodies, slice 1) Every standing body solid to every other
  // (Move.part, one rule for all): the player, the clone, the extra
  // fighters and, in the match, the others' puppets (which this page never
  // moves: its own body gives way to them). Each body's heft is its mass
  // (its build's weight, all it carries and wears at full weight: massKg)
  // × its legs' drive (its caps' legs, its muscle) × its footing there
  // (footingAt's grip); its radius from its build (body.radius_mm,
  // Move.bodyRadius); its height its drawn top (the player's less its
  // crouch). Dead, limp or lying bodies don't block (a guess). Run once a
  // frame, after the player's move; the npcs' moves are parted on the next.
  const partWas = new Map();
  const massKg = (id) => {
    const f = bodyFigures.get(id), body = f && Number(f.weight) > 0 ? Number(f.weight) : Move.DEFAULT_BODY_G;
    const held = arms ? Weapons.carried(arms, holds, id) || 0 : 0;
    const worn = Weapons.armourBurden(armourOn(id), { ...tuningValues, "armour.burden_pm": 1000 }, Rain.clothWeight(rain.bodies.get(id) || 0, rainKnobs));
    const gpm = Number.isFinite(tuningValues["gear.burden_pm"]) ? tuningValues["gear.burden_pm"] : 250;
    return (body + held + worn + (gpm > 0 ? (gearBurden(id) * 1000) / gpm : 0)) / 1000;
  };
  function solidBodies(dt) {
    const knob = (k, d) => (Number.isFinite(tuningValues[k]) ? tuningValues[k] : d);
    const radius = knob("body.radius_mm", 250) / 1000, ease = knob("body.ease_mm_s", 1500) / 1000;
    const place = Place.current(), lift = Move.C.STEP;
    const lying = (id) => downs.has(id) && Down.lying(downs.get(id));
    const legsOf = (rec) => { const c = rec && rec.caps ? rec.caps.caps : null; return c === null || c === undefined ? 2 : ((c >> 2) & 1) + ((c >> 3) & 1); };
    const solid = (id, p, h, rec, moves) => ({
      id, p, h, moves, was: partWas.get(id) || null,
      r: Move.bodyRadius((bodyFigures.get(id) || {}).weight, radius),
      heft: () => Move.heft({ kg: massKg(id), legs: legsOf(rec), muscle: muscleOf(id), footing: footingAt(p).grip }),
      fits: (q) => !place || !Place.hits(place, [q[0], q[1] + lift, q[2]], h - lift, HULL),
    });
    const list = [];
    if (!HOST && !Mortal.locks(Mortal.state(playerCaps)) && !lying(PLAYER)) list.push(solid(PLAYER, player.p, Move.C.HEIGHT - playerLow, playerRec, true)); // (deathmatch, slice 4: the host's ghost is nowhere)
    for (const n of npcs.values()) {
      if (!sets.has(n.id) || deaths.has(n.id) || n.f.locked || (n.puppet ? !n.state.known : n.top === null || lying(n.id))) continue;
      list.push(solid(n.id, n.state.pos, n.puppet ? Move.C.HEIGHT : Math.max(0.5, n.top), n.rec, !n.puppet));
    }
    const was = player.p.slice();
    if (list.length > 1) Move.part(list, dt, { ease });
    // (the player drawn between ticks: its last tick's start moved with it)
    if (player.prev) for (const k of [0, 2]) player.prev[k] += player.p[k] - was[k];
    partWas.clear();
    for (const b of list) partWas.set(b.id, b.p.slice());
    partSeen = list;
  }
  // (Grappling, slice 1) Each body held that this page moves is kept near
  // its holder (Grapple.leash), held inside the place.
  function grappleLeash(dt) {
    if (!grapple.grabs.length) return;
    const place = Place.current(), lift = Move.C.STEP;
    const posOf = (id) => (id === PLAYER ? (HOST ? null : player.p) : npcs.has(id) && sets.has(id) ? npcs.get(id).state.pos : null);
    const drives = (id) => (id === PLAYER ? !HOST : npcs.has(id) && !npcs.get(id).puppet);
    const fits = (q) => !place || !Place.hits(place, [q[0], q[1] + lift, q[2]], Move.C.HEIGHT - lift, HULL);
    const was = player.p.slice();
    Grapple.leash(grapple, posOf, drives, fits, dt);
    if (player.prev) for (const k of [0, 2]) player.prev[k] += player.p[k] - was[k];
  }
  // (solid bodies, slice 1: a testing aid, read only: the bodies last parted,
  // their radius and heft, m and kg-ish)
  let partSeen = [];
  window.duelSolid = () => partSeen.map((b) => ({ id: b.id, r: b.r, h: b.h, heft: typeof b.heft === "number" ? b.heft : null, moves: b.moves, kg: massKg(b.id) }));

  // (The readout and bodies, slice 1) Both walkers push the ragdolls their
  // hulls meet (Pieces.nudge: out of the hull, `rag.push_share` of the
  // walker's speed) and are slowed by what they push: this frame's move
  // × own / (own + pushed) (WALKER_KG, a guess). One rule for both bodies;
  // a body itself limp pushes nothing.
  const WALKER_KG = 80;
  const walkerWas = new Map();
  function walkerPushes(dt) {
    const walkers = [[PLAYER, player.p], ...Array.from(npcs.values(), (n) => [n.id, sets.has(n.id) ? n.state.pos : null])];
    for (const [id, p] of walkers) {
      const was = walkerWas.get(id);
      if (!p || limps.has(id) || !(dt > 0)) { walkerWas.set(id, p ? p.slice() : null); continue; }
      if (was) {
        const vel = [(p[0] - was[0]) / dt, 0, (p[2] - was[2]) / dt];
        const kg = Pieces.nudge(pieces, p, vel, { radius: Move.BODY_RADIUS, height: 1.8, share: ragKnobs.pushShare });
        if (kg > 0) {
          const k = WALKER_KG / (WALKER_KG + kg);
          p[0] = was[0] + (p[0] - was[0]) * k;
          p[2] = was[2] + (p[2] - was[2]) * k;
        }
      }
      walkerWas.set(id, p.slice());
    }
  }

  // Aims the clone's look at `target` (world) from its head at `from`.
  function lookAt(s, from, target) {
    const dx = target[0] - from[0], dy = target[1] - from[1], dz = target[2] - from[2];
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const ahead = -sy * dx - cy * dz, left = -cy * dx + sy * dz;
    s.look.yaw = Math.atan2(left, ahead);
    s.look.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  // View matrix from the eye point (`up`: first person's, rolled with a body
  // off its feet): first person looks from it; third person
  // looks at it from behind and above, kept inside the arena; overhead looks
  // down at its own look-at point from outside the walls if need be.
  // (a testing aid, for the browser checks: in third person, the camera
  // `back` m from a point `ahead` m along the look and `drop` m under the
  // eye, turned `yaw` (rad) round it from the look's own side and `up` m
  // higher; duelOrbit() with no arguments puts it back)
  let orbit = null;
  window.duelOrbit = (yaw, back = 0.8, up = 0.1, ahead = 0.4, drop = 0.1) => { orbit = Number.isFinite(yaw) ? { yaw, back, up, ahead, drop } : null; };
  function shoulderCamera(eye, dir, yaw) {
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)], back = SHOULDER_BACK * (1 - 0.4 * aimUp);
    const want = [0, 1, 2].map((k) => eye[k] - dir[k] * back + right[k] * SHOULDER_OUT + (k === 1 ? SHOULDER_UP : 0));
    return { pos: cameraHeld(eye, want), dir, skip: back + 0.3 };
  }
  function view(eye, up = UP) {
    if (Input.over(input)) return Mat.lookAt(Overhead.eye(overFocus, cam), overFocus, UP);
    const dir = Input.lookDir(input);
    if (orbit && input.third) { // (a testing aid: duelOrbit, a close look at the player's own hands)
      const a = input.yaw + orbit.yaw, at = [eye[0] + dir[0] * orbit.ahead, eye[1] - orbit.drop, eye[2] + dir[2] * orbit.ahead];
      return Mat.lookAt([at[0] - Math.sin(a) * orbit.back, at[1] + orbit.up, at[2] - Math.cos(a) * orbit.back], at, UP);
    }
    if (!input.third) { lastCam = { pos: eye.slice(), dir, skip: 0.2 }; return Mat.lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], up); }
    // (ranged aiming: with a gun or bow up, over the right shoulder and
    // along the look, so the crosshair is not on the head)
    if (rangedUp()) {
      lastCam = shoulderCamera(eye, dir, input.yaw);
      const at = lastCam.pos;
      return Mat.lookAt(at, [at[0] + dir[0], at[1] + dir[1], at[2] + dir[2]], UP);
    }
    const want = [eye[0] - dir[0] * cam.third_back, eye[1] - dir[1] * cam.third_back + cam.third_up, eye[2] - dir[2] * cam.third_back];
    const at = cameraHeld(eye, want), to = [eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]], l = Math.hypot(to[0], to[1], to[2]) || 1;
    lastCam = { pos: at.slice(), dir: to.map((c) => c / l), skip: l + 0.3 }; // (ranged aiming: the screen's middle passes the eye)
    return Mat.lookAt(at, eye, UP);
  }

  // Guard.shove (a blow stopped on a guard pushes its body back) held by the
  // place too (the arena, slice 1): a push that would put the hull in a
  // block goes no further than it was.
  function placeShove(p, prevP, step, limit) {
    const was = p.slice(), wasPrev = prevP ? prevP.slice() : null;
    Guard.shove(p, prevP, step, limit);
    const inside = (q) => Place.hits(Place.current(), [q[0], q[1] + Move.C.STEP, q[2]], Move.C.HEIGHT - Move.C.STEP, HULL);
    if (inside(p) && !inside(was)) {
      p[0] = was[0];
      p[2] = was[2];
      if (prevP) { prevP[0] = wasPrev[0]; prevP[2] = wasPrev[2]; }
    }
  }

  // The first-person eye (Camera.firstPersonEye: its lean forward and
  // down) held out of the place: back to the head where the lean would
  // take it into a block (the arena, slice 1).
  function firstEye(head, guard) {
    const e = Camera.firstPersonEye(head, input.pitch, input.yaw, cam, Infinity, guard);
    return Place.segment(Place.current(), head, e) ? cameraHeld(head, e) : e;
  }

  // (the arena, slice 1) A camera wanted at `want`, looking back at `eye`,
  // held short of anything of the place between them (and CAMERA_PAD off
  // it): the camera does not pass through walls.
  function cameraHeld(eye, want) {
    const d = [want[0] - eye[0], want[1] - eye[1], want[2] - eye[2]], len = Math.hypot(d[0], d[1], d[2]);
    if (!(len > 1e-6)) return want;
    const far = [want[0] + (d[0] / len) * CAMERA_PAD, want[1] + (d[1] / len) * CAMERA_PAD, want[2] + (d[2] / len) * CAMERA_PAD];
    const m = Place.segment(Place.current(), eye, far);
    if (!m) return want;
    const k = Math.max(0, m.t * (len + CAMERA_PAD) - CAMERA_PAD) / len;
    return [eye[0] + d[0] * k, eye[1] + d[1] * k, eye[2] + d[2] * k];
  }

  // Every weapon body but the one in the hand uploads again, putting on its
  // kept stains (they changed, or the stored paint was replaced).
  function rewear() {
    for (const id of Array.from(itemShown.keys())) if (id !== SWORD && id !== CLONE_SWORD) itemShown.delete(id);
  }
  // Shows the rack-only model `set` (named `key`) as body `id`.
  function showRackModel(id, key, set) {
    if (itemShown.get(id) === key) return true;
    try {
      showModel(id, set);
      itemShown.set(id, key);
      return true;
    } catch (e) {
      logOnce(`rack ${key}`, e);
      return false;
    }
  }
  // The rack on the wall (Rack): its bar, and what the `rack` frame says
  // hangs at each place, each with its weapon type's kept stains.
  function drawRack(bodies) {
    if (!rackModels || voxelMm === null) return;
    if (Rack.shopMode()) { /* (the hub's shop: pegs on its walls, no bars) */ } else {
    if (showRackModel(Rack.BAR, "rack:bar", rackModels.bar)) bodies.push({ id: Rack.BAR, bones: rackBarAt, rest: swordRest, hide: NO_HIDE });
    if (showRackModel(Rack.BAR2, "rack:bar", rackModels.bar)) bodies.push({ id: Rack.BAR2, bones: rackBarAt2, rest: swordRest, hide: NO_HIDE });
    if (showRackModel(Rack.BAR3, "rack:bar", rackModels.bar)) bodies.push({ id: Rack.BAR3, bones: rackBarAt3, rest: swordRest, hide: NO_HIDE });
    if (showRackModel(Rack.BAR4, "rack:bar", rackModels.bar)) bodies.push({ id: Rack.BAR4, bones: rackBarAt4, rest: swordRest, hide: NO_HIDE });
    if (showRackModel(Rack.BAR5, "rack:bar3", rackModels.bar3)) bodies.push({ id: Rack.BAR5, bones: rackBarAt5, rest: swordRest, hide: NO_HIDE });
    if (showRackModel(Rack.BAR6, "rack:bar3", rackModels.bar3)) bodies.push({ id: Rack.BAR6, bones: rackBarAt6, rest: swordRest, hide: NO_HIDE });
    }
    // (a place whose weapon some hand holds is drawn empty; an emptied
    // place's body is freed)
    const hung = Rack.shown(rack, holds), on = new Set(hung.map((s) => s.body));
    for (let p = 0; p < Rack.COUNT; p++) if (!on.has(Rack.bodyOf(p)) && itemShown.has(Rack.bodyOf(p))) dropSet(Rack.bodyOf(p));
    for (const s of hung) {
      const row = arms.weapons[s.weapon] || null, style = row ? Weapons.style(row) : "fists";
      const model = models.get(s.weapon);
      // (the gun range: a magazine or a speedloader, the browser's own model, hung upright)
      if (Rack.isMag(s.weapon)) {
        if (model && showWeapon(s.body, s.weapon, false)) bodies.push({ id: s.body, bones: Rack.matrix(s.place, null, "mag", voxelMm, rackAt[s.place]), rest: swordRest, hide: NO_HIDE });
        continue;
      }
      const drawn = style === "fists" || !model || !model.cells.length
        ? showRackModel(s.body, "rack:gloves", rackModels.gloves)
        : showItem(s.body, (rack.get(s.place) || {}).item, s.weapon, 0, true);
      if (!drawn) continue;
      const fists = style === "fists" || !model || !model.cells.length;
      // (the gun range: a long gun stands on its butt, as a spear does; a handgun hangs flat)
      const gun = arms.guns && arms.guns[s.weapon] && RANGE ? (Number(row && row.hands) >= 2 ? "spear" : "pistol") : null;
      bodies.push({ id: s.body, bones: Rack.matrix(s.place, row, fists ? "fists" : gun || style, voxelMm, rackAt[s.place]), rest: swordRest, hide: NO_HIDE });
    }
  }
  // (the armour stand, 6d) Each body's mannequins (Stand), each drawn with
  // the pieces hanging on it from their voxels (a piece whose voxels have
  // not come is left out), the piece aimed at lit; drawn whether its wall
  // is or not (it stands on the floor, off the wall).
  function drawStands(bodies) {
    if (!origins || !rig || voxelMm === null) return;
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    const parts = { hips: index("hips"), neck: index("neck"), head: index("head"), upperLeft: index("upper-left-arm"), upperRight: index("upper-right-arm") };
    if (Object.values(parts).some((i) => i < 0)) return;
    const centre = Stand.centreOf(origins, parts.hips);
    Stand.mannequins().forEach((m, i) => {
      const pieces = [];
      let key = `stand:${m.suit}`;
      for (const s of standBy.get(m.body) || []) {
        if (s.suit !== m.suit) continue;
        const known = itemCells.get(s.item);
        if (!known) continue;
        pieces.push({ piece: s.piece, cells: known.cells });
        key += `:${s.item}.${known.ver}`;
        const mid = Stand.middle(known.cells, origins, centre, voxelMm);
        if (mid) standMiddles.get(m.body).set(s.piece, mid);
      }
      const lit = standTarget && standTarget.on && (standTarget.from ?? standTarget.body) === m.body && standTarget.suit === m.suit ? standTarget.piece : null;
      key += `:lit${lit === null ? "-" : Stand.kindOf(lit)}`;
      if (itemShown.get(m.draw) !== key) {
        try {
          const set = Voxels.create();
          for (const v of Stand.model(origins, parts, pieces, lit)) Voxels.put(set, 0, v.x, v.y, v.z, 0, 0, v.rgb);
          showModel(m.draw, set);
          itemShown.set(m.draw, key);
        } catch (e) {
          logOnce("stand", e);
          return;
        }
      }
      bodies.push({ id: m.draw, bones: Stand.matrix(m, standAt[i]), rest: swordRest, hide: NO_HIDE });
    });
  }
  // (creatures, slice 4) This frame of the player's pry: E held looking at
  // a plate of an automaton within reach (Pry.target) pries it off, started,
  // finished or stopped as Pry.frame says (an attack, a block or a lock
  // stops it). Whether E was the pry's this frame.
  const pryState = Pry.create();
  function pryFrame(rackTarget) {
    const hands = (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0);
    const ok = !fp.locked && hands > 0 && Rack.allowed(input.panel, !!fp.swing, !!net && net.connected());
    const worn = (armourBy.get(CLONE) || []).map((a) => a.piece);
    const cp = Math.cos(input.pitch);
    const dir = Input.over(input) ? null : [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    // (standing, down or seized: a seized one's plates come off too)
    const aim = ok && kindOf(CLONE) === Creature.AUTOMATON
      ? Pry.target({ eye: standEye || [player.p[0], player.p[1] + 1.6, player.p[2]], dir, feet: cb.state.pos, yaw: cb.state.yaw, worn })
      : null;
    const live = aim && !(rackTarget && rackTarget.d <= aim.d) ? aim : null;
    const eHeld = !fp.locked && input.held.has("KeyE");
    const now = performance.now();
    if (live) {
      swapTarget = null;
      putOffer = null;
      swapOffer = { text: `hold E: pry off its ${Doll.pieceWord(live.piece, 0)}`, take: true };
    }
    // (the server's time: no blade is assumed; it refuses a done too soon)
    const need = Pry.ms(tuningValues, hands, false);
    const line = Pry.frame(pryState, { held: eHeld, can: !!live, abandon: !!fp.swing || !!(playerGuard && playerGuard.up), now, ms: need, body: PLAYER, target: CLONE, piece: live ? live.piece : null });
    if (line && net) net.send(line);
    return !!live || pryState.since !== null;
  }
  // (the armour stand, 6d) This frame at the player's own stand: the piece
  // aimed at (Stand.target, the camera's look; overhead, the next one
  // down), unless what the rack or the floor offers is nearer; holding E
  // toward it sends the take (Stand.line). Whether the stand had E this
  // frame.
  function standFrame(dt, rackTarget) {
    const ok = !fp.locked && Down.allows(downOf(PLAYER).state, "stand") && Rack.allowed(input.panel, !!fp.swing, !!net && net.connected());
    const over = Input.over(input), cp = Math.cos(input.pitch);
    const dir = over ? null : [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    // (armour, finished: the clone's stand too, to take from it)
    const at = (body) => Stand.target({
      eye: standEye || [player.p[0], player.p[1] + 1.6, player.p[2]], dir, over, pos: player.p, yaw: bodyYaw(), body, taker: PLAYER,
      stand: standBy.get(body), worn: armourBy.get(PLAYER), middles: standMiddles.get(body),
    });
    standTarget = ok ? at(PLAYER) || at(CLONE) : null;
    if (standTarget && rackTarget && rackTarget.d <= standTarget.d) standTarget = null; // (the nearer wins)
    if (!standTarget) return false;
    swapTarget = null;
    putOffer = null;
    swapOffer = { text: Stand.hint(standTarget), take: true };
    const eHeld = !fp.locked && input.held.has("KeyE");
    if (Rack.hold(holdE, eHeld, dt, true, Stand.key(standTarget), null) && net && net.send(Stand.line(standTarget))) playerDonAt = performance.now();
    return true;
  }
  // (hazards, slice 3) This frame by a fire (lightOffer), unless what the
  // rack or the floor offers is nearer: holding E sends `light 1 <hand>`.
  // Whether it had E this frame.
  function lightFrame(dt, rackTarget) {
    const offer = lightOffer();
    if (!offer || (rackTarget && rackTarget.d <= offer.d)) return false;
    swapTarget = null;
    putOffer = null;
    swapOffer = { text: offer.text, take: true };
    const eHeld = !fp.locked && input.held.has("KeyE");
    if (Rack.hold(holdE, eHeld, dt, true, `light:${offer.hand}`, null) && net) net.send(`light 1 ${offer.hand}`);
    return true;
  }
  // (hazards, slice 4) This frame by a mechanism (mechOffer), unless what
  // the rack or the floor offers is nearer: holding E sends `use 1
  // <thing>`. Whether it had E this frame.
  function mechUseFrame(dt, rackTarget) {
    if (fp.locked || !Down.allows(downOf(PLAYER).state, "stand") || !Rack.allowed(input.panel, !!fp.swing, !!net && net.connected())) return false;
    const offer = mechOffer();
    if (!offer || (rackTarget && rackTarget.d <= offer.d)) return false;
    swapTarget = null;
    putOffer = null;
    swapOffer = { text: offer.text, take: true };
    const eHeld = input.held.has("KeyE");
    const isTerminal = (b0) => b0 && b0.plan.uses[offer.use] && b0.plan.uses[offer.use].action === "terminal";
    if (isTerminal(Place.current())) {
      if (Rack.hold(holdE, eHeld, dt, true, `use:${offer.use}`, null)) openTerminal();
      return true;
    }
    if (Rack.hold(holdE, eHeld, dt, true, `use:${offer.use}`, null) && net) {
      // (the ladder, slice 2: where the player stands, first: the server
      // reaches from where it last held the body, and in a place with no
      // water or fire nothing else may have told it lately)
      tellStanceNow(performance.now());
      net.send(`use ${PLAYER} ${offer.use}`);
    }
    return true;
  }
  // The weapons lying on the floor (items): { id, weapon, pos (world),
  // moving (still falling or sliding: its Pieces sim not yet asleep) }.
  // (weapon damage, slice 6: with `debris`, what broke off a weapon too:
  // the player may take it up, and the server makes it a weapon)
  // (deathmatch fix-ups: only a piece an item lies as, by the `floor`
  // frame, as the doll's: an item piece with none the server refuses to
  // give, and a bot went back to it again and again)
  function floorItems(debris = false) {
    const out = [];
    for (const piece of Pieces.list(pieces)) {
      if (piece.kind !== Pieces.ITEM || piece.placed === false || !piece.item || !piece.at) continue;
      if (!floorItem || !floorItem.has(piece.id)) continue;
      if (!arms.weapons[piece.item] && !(debris && piece.item === "debris") && !Rack.isMag(piece.item) && piece.item !== Rack.AMMO_BOX) continue; // (items as matter, 2a: debris is no weapon to take) (Shellshock: a magazine or an ammo box lying about is taken too)
      out.push({ id: piece.id, weapon: piece.item, pos: piece.sim ? piece.sim.c : piece.at, moving: !!piece.sim && !piece.sim.asleep });
    }
    return out;
  }
  // (loot: Ed 2026-12-19, "I can finally pick up anything that happens to
  // rest on the ground") Every thing lying that the player may take up:
  // floorItems' and, past weapons, magazines and ammo boxes, a bandage
  // roll, a hand grenade, a pack, a rucksack, a quiver, the parcel, a piece
  // of loose armour (shedBy), any other item a server row names.
  function lootItems() {
    const out = [];
    for (const piece of Pieces.list(pieces)) {
      if (piece.kind !== Pieces.ITEM || piece.placed === false || !piece.item || !piece.at) continue;
      if (!floorItem || !floorItem.has(piece.id)) continue;
      if (piece.item === "debris") continue; // (weapon damage, slice 6: taken up as a weapon only by swap: floorItems(true))
      out.push({ id: piece.id, weapon: piece.item, pos: piece.sim ? piece.sim.c : piece.at, moving: !!piece.sim && !piece.sim.asleep });
    }
    for (const it of floorItems(true)) if (it.weapon === "debris") out.push(it);
    return out;
  }
  // (loot) What a lying thing that is no weapon is called, and where hold E
  // sends it: a roll to the belt, a grenade to its loops, a pack or quiver
  // put on (when none is worn), anything else into the carried slots
  // (`stash`, which the server sends to its belt place first).
  const LOOT_WORDS = { roll: "bandage roll", frag: "hand grenade", quiver: "quiver", pack: "pack", rucksack: "rucksack", parcel: "parcel" };
  function lootOffer(target) {
    if (!target || target.kind !== "floor" || !arms) return null;
    const w = target.weapon;
    if (arms.weapons[w] || Rack.isMag(w) || w === Rack.AMMO_BOX || w === "debris") return null;
    const item = floorItem.get(target.id), shed = item !== undefined && shedBy.has(item);
    const what = shed ? Doll.pieceWord(shedBy.get(item), Math.max(0, Doll.SUITS.indexOf(w))) : LOOT_WORDS[w] || w.replace(/-/g, " ");
    if (w === QUIVER_ITEM) return wornQuiver(PLAYER) === null ? { text: `hold E: put on the ${what}`, line: `gear 1 ${target.id}` } : { text: `a ${what}: you wear one already`, line: null };
    if (isPackItem(w)) return wornPack(PLAYER) === null ? { text: `hold E: put on the ${what}`, line: `gear 1 ${target.id}` } : { text: `hold E: put on the ${what} (open TAB to swap packs)`, line: null };
    const where = w === "roll" ? "to your belt" : w === "frag" ? "to your belt" : "into your inventory";
    return { text: `hold E: take the ${what} ${where}`, line: `stash 1 ${target.id}` };
  }
  let lootSent = -Infinity;
  window.duelLoot = () => ({ lying: lootItems().map((x) => [x.id, x.weapon, x.pos.map((v) => +v.toFixed(1))]), at: player.p.map((v) => +v.toFixed(1)), target: swapTarget, offer: swapOffer && swapOffer.text, belt: (belts.get(PLAYER) || []).length, carried: carried.get(PLAYER) || [], hands: [0, 1].map((h) => holds && holds.get(`${PLAYER}:${h}`)) }); // (browser checks)
  function lootFrame(dt) {
    const o = lootOffer(swapTarget);
    if (!o) return false;
    swapOffer = { text: o.text, take: !!o.line };
    putOffer = null;
    if (!o.line) return true;
    if (!Rack.hold(holdE, !fp.locked && input.held.has("KeyE"), dt, true, `loot:${swapTarget.id}`, null)) return true;
    const now = performance.now();
    if (now - lootSent < 700) return true;
    lootSent = now;
    dollQueue.push({ line: o.line, at: now });
    return true;
  }
  // Weapon damage, slice 7: the whetstone and the anvil (the server's
  // hone.rs). The anvil stands by the player's rack (hone::anvil: 7.5 m
  // along its wall, 1 m out), drawn as a dark iron anvil on a stump.
  const ANVIL_DRAW = 870, ANVIL_RGB = [52, 54, 60], ANVIL_FACE_RGB = [92, 96, 104], STUMP_RGB = [104, 74, 46];
  function anvilAt() {
    const a = Place.anchor(Place.current(), "rack"), z = a ? a.pos[2] : -12;
    return [7.5, a ? a.pos[1] : 0, z + (z < 0 ? 1 : -1)];
  }
  // Its model cells, at the voxel size: a stump, then the anvil (base,
  // waist, face) with its horn along +x.
  function anvilCells() {
    const n = (m) => Math.round((m * 1000) / (voxelMm || 20)), out = [];
    const box = (x0, x1, y0, y1, z0, z1, rgb) => {
      for (let x = n(x0); x < n(x1); x++) for (let y = n(y0); y < n(y1); y++) for (let z = n(z0); z < n(z1); z++) out.push({ x, y, z, rgb });
    };
    box(-0.12, 0.12, 0, 0.5, -0.12, 0.12, STUMP_RGB);
    box(-0.16, 0.16, 0.5, 0.58, -0.09, 0.09, ANVIL_RGB);
    box(-0.1, 0.1, 0.58, 0.64, -0.06, 0.06, ANVIL_RGB);
    box(-0.24, 0.22, 0.64, 0.74, -0.08, 0.08, ANVIL_FACE_RGB);
    box(0.22, 0.34, 0.66, 0.72, -0.04, 0.04, ANVIL_RGB);
    return out;
  }
  let anvilShown = false;
  const anvilM = new Float32Array(16);
  function drawAnvil(bodies) {
    if (voxelMm === null) return;
    if (!anvilShown) {
      try {
        const set = Voxels.create();
        for (const v of anvilCells()) Voxels.put(set, 0, v.x, v.y, v.z, 0, 0, v.rgb);
        showModel(ANVIL_DRAW, set);
        anvilShown = true;
      } catch (e) {
        logOnce("anvil", e);
        return;
      }
    }
    const p = anvilAt();
    anvilM.fill(0);
    anvilM[0] = anvilM[5] = anvilM[10] = anvilM[15] = 1;
    anvilM[12] = p[0]; anvilM[13] = p[1]; anvilM[14] = p[2];
    bodies.push({ id: ANVIL_DRAW, bones: anvilM, rest: swordRest, hide: NO_HIDE });
  }
  const toolName = (weapon) => (/^broken-/.test(weapon) ? "broken-off end" : String(weapon).replace(/-/g, " "));
  // What the player's hands hold, the right first (Weapons.heldIn's
  // entries; a hand of the server's: 0 left, 1 right).
  const handsHold = () => ["right", "left"].map((h) => Weapons.heldIn(holds, PLAYER, h, arms)).filter(Boolean);
  const handNo = (e) => (e.hand === "left" ? 0 : 1);
  // U held: the whetstone on the first edged or pointed thing a hand holds,
  // for `wear.hone_ms`, then `hone 1 <hand>` once (U let go and held again
  // hones again). A swing stops it. Whether U had the frame.
  const honing = { t: 0, done: false };
  // (the sound pass, slice 3) the whetstone's strokes on edge `e` (a hand's
  // entry; null: none), honed `share` of the way: a held sound at the hand,
  // its noise raised as it starts.
  function honeSound(e, share) {
    const row = e && rowOf(e.weapon), part = row ? SoundEvents.strikingPart(row, "edge") : null;
    const facts = e ? { by: PLAYER, weapon: e.weapon, material: part && part.material, length: row ? SoundEvents.lengthOf(row) : null, share } : null;
    heldSound(`hone:${PLAYER}`, "hone", e ? handsOf(PLAYER) : null, facts, { kind: "hone", facts: facts ? { ...facts } : null });
  }
  function honeFrame(dt) {
    const gHeld = !fp.locked && input.held.has("KeyU");
    if (!gHeld || fp.swing) {
      honing.t = 0;
      if (!gHeld) honing.done = false;
      honeSound(null);
      return false;
    }
    const sharp = (e) => { const row = arms.weapons[e.weapon]; return !!row && Weapons.zones(row).some((z) => z.contact !== "blunt" || z.pointed); };
    const e = handsHold().find(sharp);
    putOffer = null;
    if (!e) {
      swapOffer = { text: "the whetstone: hold an edge to hone it", take: false };
      honeSound(null);
      return true;
    }
    const need = Math.max(0.1, (Number(tuningValues["wear.hone_ms"]) || 3000) / 1000);
    if (!honing.done) honing.t += Math.min(Math.max(dt, 0), 0.1);
    honeSound(honing.done ? null : e, Math.min(1, honing.t / need));
    swapOffer = { text: honing.done ? `the ${toolName(e.weapon)} is honed` : `honing the ${toolName(e.weapon)} on the whetstone: ${Math.min(99, Math.round((100 * honing.t) / need))}%`, take: false };
    if (!honing.done && honing.t >= need) {
      honing.done = true;
      if (net) net.send(`hone 1 ${handNo(e)}`);
    }
    return true;
  }
  // By the anvil (within `wear.anvil_reach_mm` of it from the feet), with
  // nothing to take nearer: holding E for `wear.mend_ms` sends `mend 1
  // <hand>` once for what a hand holds. Whether the anvil had the frame.
  const mending = { t: 0, done: false }, ANVIL_BLOW_MS = 450;
  function anvilFrame(dt, rackTarget) {
    const p = anvilAt(), d = Math.hypot(player.p[0] - p[0], player.p[2] - p[2]);
    const reach = (Number(tuningValues["wear.anvil_reach_mm"]) || 1600) / 1000;
    const eHeld = !fp.locked && input.held.has("KeyE");
    if (!eHeld) mending.done = false;
    if (d > reach || (rackTarget && rackTarget.d <= d)) {
      mending.t = 0;
      return false;
    }
    const e = handsHold()[0];
    putOffer = null;
    if (!e) {
      swapOffer = { text: "the anvil: hold a weapon to beat its dents out", take: false };
      return true;
    }
    const need = Math.max(0.1, (Number(tuningValues["wear.mend_ms"]) || 4000) / 1000);
    mending.t = eHeld && !mending.done ? mending.t + Math.min(Math.max(dt, 0), 0.1) : 0;
    // (the sound pass, slice 3: the hammer on the anvil every ANVIL_BLOW_MS
    // while E beats, a last blow as it is done)
    const blowNow = performance.now(), blowAt = [p[0], p[1] + 0.75, p[2]], part = SoundEvents.strikingPart(rowOf(e.weapon));
    const blowFacts = { weapon: e.weapon, material: part && part.material, weight: gramsOf(e.weapon) };
    if (mending.t > 0 && !mending.done && blowNow - (mending.blowAt ?? -Infinity) >= ANVIL_BLOW_MS) {
      mending.blowAt = blowNow;
      noiseAt("anvil", blowAt, undefined, PLAYER, 1, blowFacts);
    }
    if (!mending.done && mending.t >= need) noiseAt("anvil", blowAt, undefined, PLAYER, 1, { ...blowFacts, last: true });
    swapOffer = { text: mending.done ? `the ${toolName(e.weapon)} is beaten out` : eHeld ? `on the anvil: ${Math.min(99, Math.round((100 * mending.t) / need))}%` : `hold E: beat the dents out of the ${toolName(e.weapon)}`, take: true };
    if (!mending.done && mending.t >= need) {
      mending.done = true;
      if (net) net.send(`mend 1 ${handNo(e)}`);
    }
    return true;
  }
  // (Grappling, slice 1) A take (E + a hand's button: `take`, "left" |
  // "right") by a hand that holds a body lets go; by an empty hand that
  // grasps, with a living body's part under the aim in reach (overhead:
  // the hovered part), takes hold of it. True when it did either (the take
  // is spent). Held, the hint names what the hands hold.
  function grabFrame(take) {
    const mine = Grapple.holdsBy(grapple, PLAYER);
    if (!take) {
      if (mine.length && !swapOffer) grabHint = `holding the ${mine.map((g) => `${grabWord(g.target)} ${Grapple.name(g.part)}`).join(" and ")} · ${Grapple.moveWord(mine[0].part, mine[0].act)} · X + click: throw · E + click: let go`;
      else if (!swapOffer && Grapple.holdsOn(grapple, PLAYER).length) {
        const on = Grapple.holdsOn(grapple, PLAYER);
        grabHint = `the ${on.map((g) => `${grabWord(g.holder).replace("'s", "")} has your ${Grapple.name(g.part)}`).join(", the ")} · dash or jump: pull free`;
      } else if (!swapOffer) grabHint = grabOffer();
      else grabHint = null;
      return false;
    }
    if (!net || !net.connected() || fp.locked) return false;
    if (Grapple.holding(grapple, PLAYER, take)) {
      net.send(`letgo ${PLAYER} ${take === "left" ? 0 : 1}`);
      return true;
    }
    if (!grabFree(take)) return false;
    const t = grabTarget(); // (window.duelGrabSeen: a testing aid)
    if (!t) return false;
    if (net.send(`grab ${PLAYER} ${take === "left" ? 0 : 1} ${t.body} ${t.part}`)) noiseAt("swap", player.p, undefined, PLAYER, 1, { action: "grab" });
    return true;
  }
  // A hand that can take hold: it grasps, is empty and no swing runs.
  const grabFree = (hand) => !!(fp.grasp && fp.grasp[hand]) && !Weapons.heldIn(holds, PLAYER, hand, arms) && !fp.swing && !Grapple.holding(grapple, PLAYER, hand);
  // The body part E + click would take hold of now, or null.
  function grabTarget() {
    const yaw = input.yaw, pitch = Input.over(input) ? 0 : input.pitch;
    const aim = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const chest = [player.p[0], player.p[1] + 1.35 - playerLow, player.p[2]];
    const alive = (id) => !deaths.has(id) && id !== PLAYER;
    const t = Grapple.pick(Overhead.parts(placedBodies(fp)), PLAYER, chest, aim, Input.over(input) ? hover : null, alive);
    grabSeen = { chest, aim, t };
    return t;
  }
  // The hint while a grab is possible (an empty hand, a body part in reach
  // under the aim): which button takes hold of what. Looked for 10 times
  // a second.
  let grabOfferAt = 0, grabOfferText = null;
  function grabOffer() {
    const now = performance.now();
    if (now - grabOfferAt < 100) return grabOfferText;
    grabOfferAt = now;
    grabOfferText = null;
    if (!net || !net.connected() || fp.locked) return null;
    const hands = ["left", "right"].filter(grabFree);
    if (!hands.length) return null;
    const t = grabTarget();
    if (!t) return null;
    const what = `the ${grabWord(t.body)} ${Grapple.name(t.part)}`;
    const keys = hands.map((h) => (h === "left" ? "left click" : "right click")).join(" or ");
    grabOfferText = `E + ${keys}: grab ${what}`;
    return grabOfferText;
  }
  let grabHint = null, struggleJump = false, grabSeen = null;
  // (Grappling, slice 2) The hold of the pressed hand worked: `wrestle`
  // (a light: the held part's move; a heavy: a throw along the look).
  function wrestleSent(press, now) {
    if (!net || fp.locked) return;
    const throwIt = press.kind === "heavy", yaw = input.yaw;
    const way = throwIt ? [Math.round(-Math.sin(yaw) * 1000), Math.round(-Math.cos(yaw) * 1000)] : [0, 0];
    if (net.send(`wrestle ${PLAYER} ${press.hand === "left" ? 0 : 1} ${throwIt ? 1 : 0} ${way[0]} ${way[1]}`)) noiseAt("swap", player.p, undefined, PLAYER, 1, { action: throwIt ? "throw" : "wrestle" });
  }
  // What the server said a hold's work did: a note at the top.
  const WRESTLED = {
    squeeze: (a) => (a ? "you squeeze the throat shut" : "you ease your grip on the throat"),
    wrench: (a, b) => (b ? "the joint gives: out of its socket" : `you wrench the joint (${Math.round(a / 10)}%)`),
    strip: (a) => (a ? "you tear the weapon from its hand" : "it keeps hold of its weapon"),
    throw: (a) => (a ? "you throw it down" : "it keeps its feet; you lose your hold"),
    nothing: () => "nothing to work there: throw it (X + click)",
  };
  window.duelGrabSeen = () => grabSeen;
  // (Grappling, slice 1) Each holding arm of `id` reaching for the part it
  // holds (Attack.reachPose), eased on and off (Grapple.reachWeights), on
  // the angles `angles` of a body at `root`.
  function grabArms(id, angles, root, dt) {
    const w = Grapple.reachWeights(grapple, id, dt);
    for (const hand of ["left", "right"]) {
      if (!(w[hand] > 0.01)) continue;
      const g = Grapple.holding(grapple, id, hand) || (grapple.last && grapple.last.get(`${id}:${hand}`));
      if (!g) continue;
      const bones = g.target === PLAYER ? playerBones : npcs.has(g.target) ? npcs.get(g.target).bones : null;
      const at = bones ? Grapple.partPoint(rig, bones, g.part) : null;
      if (!at) continue;
      if (!grapple.last) grapple.last = new Map();
      grapple.last.set(`${id}:${hand}`, g);
      Attack.reachPose(rig, angles, hand, Grapple.toBody(at, root, 0), w[hand]);
    }
  }
  const grabWord = (id) => (Creature.stance(kindOf(id)) ? `${Creature.row(kindOf(id)).name}'s` : id === CLONE ? "clone's" : "foe's"); // (beasts, slice 4: the dog's)

  // This frame of the swap: what the player faces (none while a swing or a
  // charge runs, the panel is open or the socket is closed), and holding E
  // toward it; a full hold asks the server (the server's hand: an empty
  // one, the right first). `take` (3D-1 call 10: Input.takeHand, a hand's
  // button pressed while E is held, taken every frame) asks at once, into
  // that hand; with nothing in reach it puts that hand's item down
  // (Rack.putLine: on its rack place near the rack, else at the feet).
  function swapFrame(dt, take, moving, reloadPressed) {
    // (R: the gun's reload, whatever is near; its hint shown below only
    // where E has nothing else to offer)
    const reloadHint = gunReloadFrame(reloadPressed);
    // (grappling, slice 1: E + a hand's button with that hand empty takes
    // hold of the part of a body under the aim; again, lets go)
    if (grabFrame(take)) return;
    // (weapon damage, slice 7: U held hones what a hand holds, anywhere)
    if (honeFrame(dt)) return;
    // (the bow, slice 3: plain E with an arrow in the player pulls it)
    if (pullFrame(take)) return;
    // (none while locked: no target, no hint, and holding E counts nothing)
    // (nor while neither hand can grasp; a weapon the hands cannot take,
    // the spear with one, is named and not asked for: Rack.offer)
    // (slice 2: what its posture allows, the server's table: down, what a
    // hand reaches on the floor, not the rack; rolling, crawling, rising, nothing)
    const st = downOf(PLAYER).state;
    const can = !fp.locked && Down.allows(st, "reach") && (fp.grasp.left || fp.grasp.right) && Rack.allowed(input.panel, !!fp.swing, !!net && net.connected());
    swapTarget = can ? Rack.nearest(player.p, bodyYaw(), Down.allows(st, "stand") ? rack : null, lootItems()) : null;
    // (creatures, slice 4: an automaton's plate under the look, pried with
    // E held, when nothing on the rack or the floor is nearer)
    if (pryFrame(swapTarget)) return;
    // (the armour stand, 6d: its own hold, hands or not, when it is nearer)
    if (standFrame(dt, swapTarget)) return;
    // (the bow, ranged slice 1: an arrow back in the quiver, when nearer)
    // (slice 3: one out of a fallen body, when nearer than all these)
    if (fallenPull(dt, swapTarget)) return;
    if (bowFetch(dt, swapTarget)) return;
    // (hazards, slice 4) by a lever, a door, the windlass or a hung thing,
    // nothing nearer to take: holding E works it
    if (mechUseFrame(dt, swapTarget)) return;
    // (the hub, talk) by one of the townsfolk, nothing nearer: holding E talks
    if (parcelFrame(dt, swapTarget)) return;
    if (talkFrame(dt, swapTarget)) return;
    // (beasts, slice 2) by the dog's head, nothing nearer: holding E pets it
    if (petFrame(dt, swapTarget)) return;
    // (weapon damage, slice 7) by the anvil, nothing nearer to take:
    // holding E beats the dents out of what a hand holds
    if (can && anvilFrame(dt, swapTarget)) return;
    // (hazards, slice 3) by a fire, with a torch, a bow or a weapon in hand
    // and nothing nearer to take: holding E lights or heats it
    if (can && lightFrame(dt, swapTarget)) return;
    // (blood, slice 2: a roll on the floor picked up to the belt) (loot:
    // any lying thing that is no weapon, taken where it belongs: lootFrame)
    if (lootFrame(dt)) return;
    swapOffer = Rack.offer(swapTarget, arms.weapons, graspNow(), arms.attacks, arms.materials, Weapons.grips(arms, swapTarget && swapTarget.weapon, PLAYER).includes(1)) || reloadHint; // (the spear offered to one hand: its one-handed rows; the weight from the materials) (R: the reload's hint where nothing is offered)
    const ask = can && !!swapOffer && swapOffer.take && Rack.mayRequest({ target: swapTarget, panel: input.panel, swinging: !!fp.swing, connected: !!net && net.connected() });
    const eHeld = !fp.locked && input.held.has("KeyE");
    // (a put-down has no target: nothing in reach, a hand holding something,
    // not locked, no swing, the panel shut, connected)
    // (a hand that is gone or cannot grasp does nothing on its button: call 11)
    // (Rack.frameChoice)
    const near = Rack.nearRack(player.p);
    const choice = Rack.frameChoice({
      take, grasp: fp.grasp, ask, target: swapTarget, holding: !!Weapons.items(holds, PLAYER, arms).length, locked: fp.locked,
      allowed: Rack.allowed(input.panel, !!fp.swing, !!net && net.connected()), holdsIn: (hand) => !!Weapons.heldIn(holds, PLAYER, hand, arms),
      moving, // (3D-4: E waits for a stow or draw to be made)
    });
    take = choice.take;
    const putHand = choice.put;
    putOffer = choice.mayPut && eHeld ? { near } : null;
    if (!Rack.hold(holdE, eHeld, dt, choice.allowed, ask ? Rack.targetKey(swapTarget) : putHand ? `put:${putHand}` : null, ask ? take : putHand)) return;
    if (ask) {
      if (!net.send(Rack.line(swapTarget, undefined, take))) return;
      swapSentAt = performance.now();
      Rack.swapSent(swaps, PLAYER, Rack.targetItem(swapTarget), swapSentAt);
      noiseAt("swap", player.p, undefined, PLAYER, 1, { ...swapFacts("take", swapTarget && swapTarget.weapon, swapTarget ? Rack.targetItem(swapTarget) : null), place: swapTarget && swapTarget.kind === "floor" ? "floor" : "rack" }); // (the sound pass, slice 3: from where)
    } else if (net.send(Rack.putLine(putHand, near))) {
      swapSentAt = performance.now(); // (what it puts at the feet falls there, not from the hand: Mortal.fromHand)
      const put = holds.get(`${PLAYER}:${putHand === "left" || putHand === 0 ? 0 : 1}`);
      noiseAt("swap", player.p, undefined, PLAYER, 1, { ...swapFacts("put", put && put.weapon, put && put.item), place: near ? "rack" : "floor" });
    }
  }

  // A noise of `kind` at `pos` (world, metres), `reach` metres out (its
  // kind's when not given): recorded only while one of the player's eyes
  // does not see.
  // (stage 3E: the clone hears it too, when it carries to it: `by` the
  // body that made it, 0 none; `loud` its reach's factor for the clone's
  // ears, a running body's steps, Senses.RUN_LOUD)
  // (the sound project: every noise is also played, from where it is to the
  // camera, whether or not the player sees; `detail` its facts for the
  // sound's description, SoundEvents.describe, which nothing else reads)
  // (`sounds` false: heard later, by its caller, Sound.play; a blow whose
  // facts are still arriving, blowStruck)
  function noiseAt(kind, pos, reach, by = 0, loud = 1, detail = undefined, sounds = true) {
    const t = performance.now();
    if (pos && sounds) Sound.play(SoundEvents.describe(kind, pos, by, t, detail), listenerView);
    // (deathmatch, slice 2: each npc hears it, from where it stands)
    if (pos && !window.duelPlainView) for (const n of npcs.values()) if (!n.puppet) drive(n, () => { // (the plain view: the server's bots hear nothing yet)
      // (weather, slice 2: the rain's own noise masks a share of what the
      // clone would hear, all of it out in the rain, half under a roof)
      let masked = rain.share > 0 ? 1 - Rain.mask(rain, rainKnobs) * (Rain.open(skyMap, [cb.state.pos[0], cb.state.pos[1] + 1.7, cb.state.pos[2]]) ? 1 : 0.5) : 1;
      // (weather, slice 3: the snowfall's hush and the snow lying at its ears muffle more)
      if (snow.share > 0 || snowy()) masked *= 1 - Snow.mask(snow, snowUnder(cb.state.pos), snowKnobs);
      // (weather, slice 4: the wind at its ears masks more, less in shelter)
      if (gale.speed > 0) masked *= 1 - Gale.mask(gale, Gale.keep(gale, skyMap, [cb.state.pos[0], cb.state.pos[1] + 1.7, cb.state.pos[2]]), galeKnobs);
      if (pos) Senses.hear(cb.senses, { kind, pos, reach: (reach ?? Noise.reachOf(kind)) * loud * masked, t, by }, { id: cb.id, pos: cb.state.pos }, mindKnobs, Math.random);
    });
    if (!pos || !Noise.wanted(Sight.blind(sightState, PLAYER, playerCaps, 0, t, sight), Sight.blind(sightState, PLAYER, playerCaps, 1, t, sight))) return;
    Noise.push(noises, { kind, pos, reach, t: t / 1000 });
  }
  // A gasping body is heard breathing, at its chest, as its gasp starts and
  // at its middle (Wind.heard; Noise.KINDS.breath).
  function breathNoise(w, bones, now) {
    const n = Wind.heard(w, now, windKnobs), y = Bout.chestOf(bones, torsoBone, neckBone);
    if (y === null) return;
    const id = w === playerWind ? PLAYER : cb.id;
    for (let i = 0; i < n; i++) noiseAt("breath", [bones[16 * torsoBone + 12], y, bones[16 * torsoBone + 14]], undefined, id, 1, speakerOfBody(id)); // (the sound pass, slice 4: whose breath)
  }
  // The footfalls of body `id` (its walker record and bones) since the last frame.
  function footfallNoise(id, walker, bones) {
    const lands = [0, 1].map((n) => (walker && walker.feet && walker.feet[n] && walker.feet[n].lands) || 0);
    const prev = heardLands.get(id) || null;
    heardLands.set(id, lands);
    if (!prev || !(lands[0] > prev[0] || lands[1] > prev[1])) return;
    const feet = footBones.map((b) => (b >= 0 ? [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]] : null));
    // (a body down, falling or dead makes no step sound: its noise for the
    // clone's ears and the outlines is as it was)
    const rec = mortals.get(id), silent = !!rec && (rec.pose.down || rec.pose.dead);
    for (const p of Noise.footfalls(prev, lands, feet)) {
      noiseAt("step", p, undefined, id, id === PLAYER && playerRunning ? Senses.RUN_LOUD : 1, stepFacts(id, feet.indexOf(p)), !silent);
      squashGibs(p); // (expressive gibs: a foot down pops the gibs under it)
      // (weather, slice 3) a foot down in snow presses it: a print, along the stride
      if (net && snowUnder([p[0], p[1] + 0.3, p[2]])) {
        if (id === PLAYER) addSign(p, "snow"); // (weather, slice 8: a print the clone may follow)
        const v = id === PLAYER ? [player.v[0], player.v[2]] : cb.walker.slide || [Math.sin(cb.state.yaw), Math.cos(cb.state.yaw)];
        const line = Snow.foot(snow, id, feet.indexOf(p), p, Math.hypot(v[0], v[1]) > 0.2 ? v : [Math.sin(id === PLAYER ? bodyYaw() : cb.state.yaw), Math.cos(id === PLAYER ? bodyYaw() : cb.state.yaw)]);
        if (line) net.send(line);
      }
    }
  }

  // The facts of body `id`'s footfall (foot `n`: 0 left, 1 right) for its
  // sound (SoundEvents): the player's run as its keys say, either body's
  // speed (m/s, horizontal); (slice 3) a landing (in the air within
  // LANDING_MS), a dash, a crouch, the leg it limps on (a leg that does not
  // stand, or broken through).
  const LANDING_MS = 150;
  function stepFacts(id, n) {
    const now = performance.now(), rec = mortals.get(id);
    const names = anatomyParts ? anatomyParts.map((p) => p.id) : [];
    const broken = (side) => breaks.some((b) => b.body === id && (b.level | 0) >= 2 && (names[b.part] === `${side}-leg` || names[b.part] === `${side}-foot`));
    const stand = rec ? rec.pose.stand : [true, true];
    const limp = !stand[0] || broken("left") ? "left" : !stand[1] || broken("right") ? "right" : null;
    const foot = n === 0 ? "left" : n === 1 ? "right" : undefined, landing = now - (airAt.get(id) ?? -Infinity) < LANDING_MS;
    // (the sound pass, slice 4) its armour, its load and its pack, the
    // water over the foot (wading), what walks
    const p = id === PLAYER ? player.p : cb.state.pos, level = p ? waterLevelAt(p[0], p[2]) : null;
    const more = { ...bodyLoad(id), depth: level !== null && p ? Math.max(0, level - p[1]) : 0, creature: speakerOfBody(id).creature, ...Snow.facts(p ? snowUnder([p[0], p[1] + 0.3, p[2]]) : null), ...poolFacts(p) }; // (weather, slice 3: the snow under it; slice 7: a pool of blood or oil)
    if (id === PLAYER) return { running: playerRunning, speed: Math.hypot(player.v[0], player.v[2]), foot, limp, landing, dashing: !!player.boost, crouched: playerCrouch.drop > 0, ...more };
    return { running: cb.ran, speed: cb.state.speed, foot, limp, landing, dashing: !!cb.state.dash, crouched: cb.crouch.drop > 0, ...more }; // (its own word: its walk, 2.8 m/s since fix-ups call 6, is over the voice's RUN_SPEED)
  }
  // The facts of swing `s` begun, at `now`, for its sound (SoundEvents):
  // its weapon, heavy or light, held to charge, its windup and charge.
  // (the sound pass, slice 3) and its row's: the weapon's length and
  // weight, how it is swung (its style; a flail's head on its chain), a
  // thrust (it drives in point first), and the tip's speed: its arc (the
  // reach of arm and weapon round about a right angle and more; a thrust's
  // straight push) over its active stage.
  function swingFacts(s, now) {
    if (!s) return undefined;
    const row = rowOf(s.weapon), length = row ? SoundEvents.lengthOf(row) || null : s.style === "fists" ? 250 : null;
    const thrust = !!row && s.style !== "fists" && Attack.drivesIn(s, row);
    const speed = (thrust ? 0.6 : 1.8 * ((length || 600) / 1000 + 0.6)) / Math.max(0.05, (Number(s.active) || 200) / 1000);
    return { weapon: s.weapon, heavy: s.kind === "heavy", held: !!s.held, windupMs: s.windup, charge: Attack.charge(s, now), stage: "windup",
      length, weight: gramsOf(s.weapon), style: row && Flail.is(row) ? "flail" : s.style || null, thrust, speed };
  }
  // The swing of fighter `f` let go: as its active stage starts, the blade's
  // own whoosh, once a swing, from the swinging hand in `bones` (`hb` its
  // bone). Sound only: the swing's noise (the outlines, the clone's ears)
  // was made when it began.
  function swingLoosed(f, bones, hb, by, now) {
    const s = f.swing;
    if (!s || f.loosed === s || !bones || hb < 0 || Attack.phase(s, now).stage !== "active") return;
    f.loosed = s;
    const facts = { ...swingFacts(s, now), stage: "active", windupMs: 0 };
    Sound.play(SoundEvents.describe("swing", [bones[16 * hb + 12], bones[16 * hb + 13], bones[16 * hb + 14]], by, now, facts), listenerView);
    // (and the swinger's effort, its breath as its wind is)
    const w = windOf(by);
    if (w && SoundEvents.voiceDue(voiceLast, by, "effort", now)) speak(by, SoundEvents.effortOf(facts, w.wind, w.capacity, windStrength(by, now)), now);
  }

  // ---- instant hits, slice 2: a page's own blow felt at contact ----
  // (docs/superpowers/specs/2026-12-11-instant-hits-design.md) When one of
  // this page's own fighters (the player, the clone, a bot this page plays;
  // never a puppet) sends a blow, what its path meets first as this page
  // draws it (Hits.first) is felt at once: the blow's sound (the weapon's
  // contact and the tear through the first layer of flesh, or the armour
  // or bone it met), a small splash of blood where it met flesh, a clicked
  // swing's hit-pause, and the struck body's flinch from a guessed
  // momentum. Its record is marked `felt`: the reply then starts none of
  // them again (the reply's sound is only what its tally adds:
  // SoundEvents' `after`), but still stops the swing where the server says.
  // A held weapon met first is left to the server's `clash`, as before. A
  // refused blow's sound and splash stand. `hits.at_contact` 0: as before.
  const hitsAid = Hits.aid();
  hitsAid.log = typeof location !== "undefined" && new URLSearchParams(location.search).has("hitscheck"); // (a test aid: the bots' host's DM_HITSCHECK=1)
  // (slice 3: the predicted surface cut, Hits.book: what is hidden)
  const predictBook = Hits.book();
  window.duelHits = (reset = true) => { const out = { ...Hits.summary(hitsAid), predict: Hits.predictSummary(predictBook, reset) }; if (reset) Object.assign(hitsAid, Hits.aid(), { log: hitsAid.log }); return out; };
  function hitsKnobs() {
    const v = (k, d) => (Number.isFinite(tuningValues[k]) ? tuningValues[k] : d);
    return {
      on: v("hits.at_contact", 1000) > 0, splash: v("hits.splash_pm", 333) / 1000, flinch: v("hits.flinch_pm", 750) / 1000, voxels: Math.max(0, Math.round(v("hits.predict_voxels", 24000) / 1000)),
      predict: v("hits.predict", 1000) > 0, depthPm: v("hits.predict_depth_pm", 500), nearM: v("hits.predict_near_mm", 100) / 1000,
    };
  }
  // Whether body `id` is one this page fights with (its strikes are its own).
  const ownFighter = (id) => id === PLAYER || (npcs.has(id) && !npcs.get(id).puppet);
  // Blow record `c` (a cut, a live or flail contact, a missile's) gave its
  // first feedback at `now` (the measure: contact to feedback).
  function hitFed(c, now) {
    if (!c || c.fedAt !== undefined || !Number.isFinite(c.contactAt)) return;
    c.fedAt = now;
    hitsAid.toFeel.push(now - c.contactAt);
    hitsLog(now);
  }
  // Its reply came at `now`.
  function hitReplied(c, now) {
    if (!c || c.repliedAt !== undefined || !Number.isFinite(c.contactAt)) return;
    c.repliedAt = now;
    hitsAid.toReply.push(now - c.contactAt);
  }
  function hitsLog(now) {
    if (!hitsAid.log || now - hitsAid.since < 10000) return;
    if (hitsAid.since) console.log(`hits: ${JSON.stringify(window.duelHits())}`);
    hitsAid.since = now;
  }
  // ---- blades turned by armour, shown ----
  // Worn armour that turns an edge or a point (strike.rs: under its yield,
  // the weapon goes on as a bar and cuts nothing) stops the blade there:
  // sparks fly off the armour and it rings, and the blade springs back.
  // This page's own blow shows it at contact when it can tell
  // (turnedAtContact); the server's `glanced` frame shows every other
  // (another player's, a bot's, one this page could not tell), and
  // stops this page's blade (`struck`'s turnedPm, Bout.answer).
  // glancedAt: body → when a glance on it was last shown (the server's
  // word for the same blow is then not shown again).
  const glancedAt = new Map(), GLANCE_SAME_MS = 500;
  // Whether blow `c` (`h`: contactFelt's), which met worn armour first
  // (`met`), is turned there: an edge or point (not blunt, not a missile)
  // on a hard worn cell whose yield (Hits.ITEM's shear_y × armour.edge_pm,
  // a point's × point_pm; one layer) is over the guessed momentum. { out
  // (the way off the armour, world: against the blow's travel), point,
  // material (item material index) } or null.
  function turnedAtContact(c, h, met) {
    if (h.missile || c.blunt || !(h.momentum > 0) || !met.voxel) return null;
    const contact = c.contact || "edge";
    if (contact === "blunt") return null;
    const cover = coverOf(met.body), v = met.voxel;
    if (!cover || !cover.hard.size) return null;
    let material = null;
    for (let dx = -2; dx <= 2 && material === null; dx++) for (let dy = -2; dy <= 2 && material === null; dy++) for (let dz = -2; dz <= 2 && material === null; dz++) {
      const m = cover.hard.get(Voxels.key(v.part, v.x + dx, v.y + dy, v.z + dz));
      if (m !== undefined) material = m;
    }
    const row = material === null ? null : Hits.ITEM[material];
    if (!row) return null;
    const point = contact === "point", edgePm = Number.isFinite(tuningValues["armour.edge_pm"]) ? tuningValues["armour.edge_pm"] : 5500;
    const yieldAt = point ? (row[0] * row[3]) / 1000 : (row[0] * edgePm) / 1000;
    if (!(h.momentum < yieldAt)) return null;
    const t = h.travel || [0, 0, 1], l = Math.hypot(t[0], t[1], t[2]) || 1;
    return { out: t.map((x) => -x / l), point, material };
  }
  // The striking fighter's blade (blow `c`, `h`: contactFelt's) stops
  // where it is now and springs back (Bout.glance), as the server's turn
  // will stop it (Bout.answer).
  function glanceStop(h, c, now) {
    const f = h.swing ? fighters().find((x) => x.swing === h.swing) : null;
    if (!f || f.cut !== c || !Number.isFinite(c.uAt)) return;
    const ph = Attack.phase(f.swing, now);
    if (ph.stage !== "windup" && ph.stage !== "active") return;
    if (f.swing.stoppedAt === null || f.swing.stoppedAt === undefined) f.swing.stoppedAt = Cut.stopAt(c.uAt, 0, ph.stage === "active" ? ph.u : 0, c.uEnd);
    Bout.glance(f, h.travel, now);
  }
  // A glance on body `body`'s armour shown at `at` (world), off it along
  // `out`: sparks off metal, and the armour's ring (Sound's armourStruck,
  // glancing). `g`: { by, point, momentum (units), material (item material
  // index) }.
  function glanceShown(body, at, out, g, now) {
    glancedAt.set(body, now);
    const name = ITEM_MATERIALS[g.material] || "steel";
    const armour = name === "mail" ? "mail" : name === "cloth" || name === "leather" || name === "padding" || name === "fur" || name === "straw" ? "cloth" : "plate";
    const much = g.momentum > 0 ? Math.min(1, g.momentum / 600) : 0.4;
    if (armour !== "cloth" && name !== "wood") {
      const up = [out[0], out[1] + 0.5, out[2]], l = Math.hypot(up[0], up[1], up[2]) || 1;
      Gun.throwDebris(debris, "spark", at, up.map((x) => x / l), Math.round(10 + 14 * much), 3.5 + 3 * much, 0.6);
    }
    const a = (armourBy.get(body) || [])[0];
    try {
      Sound.play(SoundEvents.describe("blow", at, 0, now, {
        by: g.by, contact: g.point ? "point" : "edge", momentum: g.momentum > 0 ? g.momentum : undefined, tissue: {},
        armour, heavy: !!a && (Number(a.suit) === 4 || Number(a.suit) === 5), own: body === PLAYER || g.by === PLAYER,
      }), listenerView);
    } catch (e) {
      logOnce("glance sound", e);
    }
  }
  // The server's `glanced` (`rows`: { attacker, body, part, cell, point,
  // momentum }): each glance not shown already, shown where its armour cell
  // is on the body as drawn now.
  function glancedHeard(rows, now) {
    for (const g of rows) {
      if (now - (glancedAt.get(g.body) ?? -Infinity) < GLANCE_SAME_MS) continue;
      const bones = g.body === PLAYER ? playerBones : npcs.has(g.body) ? npcs.get(g.body).bones : null;
      if (!bones) continue;
      const bodySkin = g.body === PLAYER ? playerRec.skin || skin : (npcs.get(g.body).rec && npcs.get(g.body).rec.skin) || skin;
      const [x, y, z] = g.cell, out = Math.hypot(x, z) > 0 ? [x, 0, z] : [0, 0, 1];
      const at = Blood.woundPoint({ cell: [x, y, z], out }, bones, Blood.boneOf(g.part, y, bodySkin), (voxelMm || 25) / 1000);
      if (!at) continue;
      let material = 0;
      for (const a of armourBy.get(g.body) || []) for (const c of (itemCells.get(a.item) || { cells: [] }).cells) if (c.part === g.part && c.x === x && c.y === y && c.z === z) material = c.material;
      glanceShown(g.body, at.p, at.d, { by: g.attacker, point: g.point, momentum: g.momentum, material }, now);
    }
  }
  // Blow record `c` sent at `now` by body `h.by`: felt now if it may be.
  // `h`: { by, samples (its path from contact on), bodies (the placed
  // records it may meet), reach, solids (the foe's held weapons, or none),
  // row (the striking row), weapon (its name), travel (world), charge,
  // momentum (guessed, units), swing (a clicked swing: it pauses), flinch
  // (whether the struck body flinches from it), missile (arrow | bolt |
  // round | thrown, or none) }.
  function contactFelt(c, h, now) {
    c.contactAt = now;
    hitsAid.sent++;
    const k = hitsKnobs();
    if (!k.on || !ownFighter(h.by) || !rig) return;
    let met = null;
    try {
      met = Hits.first(h.samples, h.bodies, h.reach, h.solids, h.row, armourOver, Math.max(1, 4 * k.voxels));
    } catch (e) {
      logOnce("hits", e);
      return;
    }
    if (!met || met.kind === "weapon") return;
    c.felt = true;
    hitsAid.felt++;
    hitFed(c, now);
    // (blades turned by armour, shown) an edge or point on hard armour it
    // cannot cut: turned there, as the server will say; the blade stops
    // and springs back, sparks fly, the armour rings
    const turned = met.kind === "armour" ? turnedAtContact(c, h, met) : null;
    if (turned) {
      glanceStop(h, c, now);
      glanceShown(met.body, met.at, turned.out, { by: h.by, point: turned.point, momentum: h.momentum, material: turned.material }, now);
      if (h.swing && hitPauseMs > 0) Bout.pause(h.swing, now, hitPauseMs);
      return;
    }
    const layer = Hits.surface(met, k.voxels);
    if (h.predict) predictBook.stats.clicked = (predictBook.stats.clicked || 0) + 1; // (the measure: clicked swings and thrusts felt)
    if (h.predict) predictCut(c, h, met, layer, k, now); // (slice 3: the surface taken out at once, if surely cut)
    // the sound: the weapon's contact and what it met first
    try {
      const contact = c.contact || (c.blunt ? "blunt" : null), part = SoundEvents.strikingPart(rowOf(h.weapon) || h.row, contact);
      const t = SoundEvents.tally();
      for (const e of layer) SoundEvents.noteChange(t, e.voxel, { ...e.voxel, removed: true });
      const { tissue } = SoundEvents.tissueOf(t), p = met.voxel.part;
      if (met.kind === "armour" && !armourOver(met.body, met.voxel)) tissue.armor = 1; // (a body's own shell)
      const name = Number.isInteger(p) && rig.parts[p] ? rig.parts[p].id : null;
      const set = sets.get(met.body);
      let before = null;
      if (set && Number.isInteger(p)) for (const [q, cen] of SoundEvents.census(set.voxels, [p])) if (q === p) before = SoundEvents.partState(cen, SoundEvents.peakOf(partPeaks.get(`${met.body}:${p}`) || null, cen)).state;
      const worn = met.kind === "armour" ? blowArmour({ body: met.body, at: met.at }, p, now, true) : {};
      Sound.play(SoundEvents.describe("blow", c.at || met.at, 0, now, {
        by: h.by, weapon: h.weapon, charge: h.charge || 0, blunt: !!c.blunt, own: met.body === PLAYER || (c.targets instanceof Set && c.targets.has(PLAYER)), material: part && part.material, weight: gramsOf(h.weapon),
        stomp: !!h.stomp, missile: h.missile, contact,
        momentum: h.momentum > 0 ? h.momentum : undefined, tissue, part: name, partBefore: before,
        ...worn, ...(met.kind === "armour" ? { dent: 1 } : {}),
        creature: met.body === PLAYER || npcs.has(met.body) ? speakerOfBody(met.body).creature : undefined,
      }), listenerView);
    } catch (e) {
      logOnce("hits sound", e);
    }
    // a splash where it met flesh (blood only: not an undead's ooze, an automaton's oil)
    if (h.round) roundFelt(c, h, met, k, now); // (bullet hits at once: the wound or the shattered shell, its blood, the flinch)
    else if (met.kind === "flesh" && k.splash > 0 && (!(met.body === PLAYER || npcs.has(met.body)) || fluidOf(met.body) === "blood")) {
      const sp = Hits.splash(layer.length, h.travel, k.splash, bloodKnobs);
      if (sp) Blood.spray(blood, met.at, sp.dir, sp.n, sp.speed, sp.spread, bloodKnobs.max_drops);
    }
    // a clicked swing's hit-pause
    if (h.swing && hitPauseMs > 0) Bout.pause(h.swing, now, hitPauseMs);
    // the struck bodies flinch (as the reply's absorbed would have them)
    if (h.flinch && h.momentum > 0 && h.travel && c.targets instanceof Set) {
      const absorbed = h.momentum * k.flinch;
      for (const n of npcs.values()) if (c.targets.has(n.id)) n.flinch = Cut.flinch(absorbed, h.travel, n.pose.yaw, now) || n.flinch;
      if (c.targets.has(PLAYER)) playerFlinch = Cut.flinch(absorbed, h.travel, playerPose.yaw, now) || playerFlinch;
    }
  }
  // (instant hits, slice 3) The predicted surface cut: a clicked swing's or
  // thrust's blow `c` (h: contactFelt's, with `key`, its strike's tag, and
  // `edge`) that met flesh first (`met`) takes out at once the voxels of
  // `layer` (Hits.surface) the cautious rule allows (Hits.predictable:
  // edged, not flat, no weapon or shield of the target's near the path,
  // its guard not up nor just pressed, no hard piece right over it, soft
  // ones paid for as the server does; `hits.predict_depth_pm` of the depth
  // the guessed momentum cuts), revealed with the
  // blade through the reveal queue and only HIDDEN from the body's mesh
  // (Hits.view): the page's voxels, and all it sends, stay the server's.
  // The reply corrects it: refused, nothing removed or a voxel the server
  // did not take shows again at once; none of it settled REVEAL_AFTER_MS
  // after the strike, it shows again (and goes with the frame if taken).
  function predictCut(c, h, met, layer, k, now) {
    if (!k.predict) return;
    if (!Hits.fleshFirst(met)) return Hits.skipped(predictBook, met.kind);
    // (a worn piece near it: only a hard one right over it keeps the cut off;
    // deeper cuts, slice 2: an edge goes around bone, so its layer goes on
    // past the bone it meets; a piercing head thrusting stops there)
    {
      const r0 = rowOf(h.weapon) || h.row, z0 = r0 && Array.isArray(r0.zones) ? r0.zones : [], hd = z0.length ? z0[z0.length - 1] : null;
      const piercing = !!hd && hd.contact === "piercing" && c.contact === "point";
      if (met.kind !== "flesh" || !piercing) layer = Hits.surface({ ...met, kind: "flesh" }, k.voxels, !piercing);
    }
    // (only what the weapon's cutting zones meet: the server meets a voxel
    // the haft reaches with the haft, blunt, and cuts nothing there)
    try {
      const wr = rowOf(h.weapon) || h.row;
      layer = Hits.bladeOnly(layer, wr && wr.zones, (zone) => Cut.preview(h.samples, met.rigid, h.reach, Math.max(1, 4 * k.voxels), zone).hits);
    } catch (e) {
      logOnce("hits blade", e);
      return;
    }
    if (!layer.length) return Hits.skipped(predictBook, "haft");
    const cover = coverOf(met.body), bodySet = sets.get(met.body), occupied = bodySet ? (key) => bodySet.voxels.has(key) : null;
    let g;
    try {
      const v = (key, d) => (Number.isFinite(tuningValues[key]) ? tuningValues[key] : d);
      const row = rowOf(h.weapon) || h.row, zs = row && Array.isArray(row.zones) ? row.zones : [], head = zs.length ? zs[zs.length - 1] : null;
      g = {
        blunt: !!c.blunt || Hits.strikesBlunt(Cut.head(row, voxelMm || 25), c.contact), flat: Hits.flat(h.samples, h.row, h.edge, v("meet.flat_deg", 45), thrustCos, (voxelMm || 25) / 1000, ...flatAt(h, met)),
        solidNear: Hits.solidNear(h.samples, h.solids, h.row, k.nearM), guarded: guardedNow(met.body, now),
        covered: (voxel) => Hits.hardOver(cover && cover.hard, voxel, occupied), soft: (voxel) => Hits.softOver(cover && cover.soft, voxel, occupied),
        momentum: predictMomentum(h, c.contact === "point"), depthPm: k.depthPm, cutCost: v("strike.cut_cost", 60), floor: v("strike.floor", 8000) / 1000,
        // (a point: a piercing head thrusting, in flesh; any thrust against
        // armour, as the server's plate point flag near the tip)
        point: !!head && head.contact === "piercing" && c.contact === "point", armourPoint: c.contact === "point",
        pierce: head && Number.isFinite(head.pierce_pm) ? head.pierce_pm : 1000, pierceCost: v("strike.pierce_cost", 500), edgePm: v("armour.edge_pm", 5500), softSlip: v("armour.soft_slip_pm", 350), softKeep: v("armour.soft_keep_pm", 400), boneDrag: v("strike.bone_drag_pm", 1000),
      };
    } catch (e) {
      logOnce("hits predict", e);
      return;
    }
    const p = Hits.predictable(layer, g);
    if (!p.take.length) return Hits.skipped(predictBook, p.why);
    const pr = Hits.predict(predictBook, h.key, met.body, p.take, c.q, now);
    if (pr) Cut.hold(c.q, pr.changes);
    if (pr && hitsAid.log) pr.guess = { weapon: h.weapon, contact: c.contact, guess: Math.round(g.momentum), need: Math.round(Hits.needs(p.take, g).pop()), n: p.take.length, depth: p.depth, soft: g.soft(layer[0].voxel).length, near: p.take.filter((e) => armourOver(met.body, e.voxel)).length, tissues: p.take.map((e) => e.voxel.tissue).join("") }; // (the check's log)
  }
  // ---- bullet hits at once (Shellshock): a round's damage shown at contact ----
  // A round of this page's own fighter that met a body (`h.round`: { arrow,
  // f (its flight), speed m/s, kg, d (its way, unit) }, `met` Hits.first's)
  // shows what it most likely did now, not when the reply comes: the struck
  // body flinches; on power armour's ceramic the disc the server shatters
  // (`armour.shatter_mm` round the shell cell it met, strike.rs shatter) is
  // hidden and its chips burst off; in bare flesh the channel it bores
  // (the server's round_cavity walk: drag by tissue, spent at
  // force.fast_mm_s) is hidden, as a clicked swing's predicted cut is, and
  // blood sprays from the entry (and the exit, through). All of it is only
  // hidden from the meshes: the reply and the server's changes settle it
  // (what it did not take shows again), and so do ROUND_PREDICT_MS.
  const ROUND_PREDICT_MS = 1500;
  // item → { keys (cells "part:x:y:z" hidden), at, src, view }
  const shellHide = new Map();
  const tune = (key, d) => (Number.isFinite(tuningValues[key]) ? tuningValues[key] : d);
  function roundFelt(c, h, met, k, now) {
    if (HEADLESS) return; // (nothing drawn: the bots' host spends no time on it)
    const r = h.round, body = met.body;
    const vm = (voxelMm || 25) / 1000, fast = tune("force.fast_mm_s", 40000000) / 1e6;
    // the flinch: the round's momentum (shot::momentum_pm's units), as absorbed
    const guess = r.kg * r.speed * Live.UNITS_PER_NS * Math.max(1, r.speed / Math.max(1, fast));
    const fl = (yaw) => Cut.flinch(guess * k.flinch, r.d, yaw, now);
    if (npcs.has(body)) { const n = npcs.get(body); n.flinch = fl(n.pose.yaw) || n.flinch; }
    else if (body === PLAYER) playerFlinch = fl(playerPose.yaw) || playerFlinch;
    try {
      if (met.kind === "armour") {
        roundOnArmour(body, met.at, r.d, Math.min(1, (r.kg * r.speed) / 4), now, false, h.by); // (hits that show: sparks and a flash, every armour; heard from the reply)
        shellShatters(body, r, met, vm, now);
      }
      else if (met.kind === "flesh") roundBores(c, h, met, vm, fast, now);
    } catch (e) {
      logOnce("round felt", e);
    }
  }
  // The channel a round bores in bare flesh, hidden now; blood from it.
  function roundBores(c, h, met, vm, fast, now) {
    const r = h.round, weapon = h.weapon || "";
    const hollow = weapon === "round" || weapon === "heavy-round"; // (gun.rs hollow: the pistol's and the revolver's)
    const drag = (tune("shot.tissue_drag_pm", 60) * (hollow ? tune("gun.hollow_pm", 2000) / 1000 : 1)) / 1e6;
    const DENSITY = { 1: 900, 3: 1900, 7: 400 }; // (strike.rs round_density_pm: fat, bone, lung; the rest as muscle)
    let v = r.speed, last = null, spent = false;
    const take = [];
    for (const i of met.hits) {
      const voxel = met.rigid.voxels[i];
      if (!voxel || voxel.tissue === Hits.ARMOR) { spent = true; break; }
      if (v <= fast) { spent = true; break; }
      take.push({ index: i, voxel });
      last = i;
      v *= 1 - Math.min(1, drag * (DENSITY[voxel.tissue] || 1000));
      if (take.length >= 64) { spent = true; break; }
    }
    if (!take.length) return;
    const through = !spent && met.hits.length < 96 && v > fast;
    const pr = Hits.predict(predictBook, `shot:${r.arrow}`, met.body, take, null, now);
    if (pr) {
      pr.ownReply = true;
      pr.afterMs = ROUND_PREDICT_MS;
      let shown = false;
      for (const ch of pr.changes) shown = Hits.show(predictBook, ch, now) || shown;
      if (shown) meshAgain([met.body]);
    }
    if (met.body !== PLAYER && npcs.has(met.body) && fluidOf(met.body) !== "blood") return;
    if (r.f && r.f.energy) { // (modern guns, slice 2a: a bolt sears: no blood, it glows)
      r.f.sprayed = true;
      searAt(met.at, 5);
      searedGibs(met.at, r.d, take.length, r.f);
      return;
    }
    const w = met.rigid.world;
    roundBlood(met.at, r.d, take.length, through && last !== null ? [w[3 * last], w[3 * last + 1], w[3 * last + 2]] : null, met.body, blowPower(r.kg, r.speed, r.f && r.f.from, met.at));
    r.f.sprayed = true; // (the reply's spray not again: gunExit)
  }
  // Power armour's ceramic met: the disc the server shatters round the
  // shell cell the round met first, hidden now; its chips burst off.
  function shellShatters(body, r, met, vm, now) {
    const bones = body === PLAYER ? playerBones : npcs.has(body) ? npcs.get(body).bones : null;
    if (!bones) return;
    const bodySkin = body === PLAYER ? playerRec.skin || skin : (npcs.get(body).rec && npcs.get(body).rec.skin) || skin;
    const mv = met.voxel, p0 = met.at.map((x, i) => x - r.d[i] * 0.3), CERAMIC = 9;
    // the shell cell nearest the round's line, first along it
    let best = null;
    for (const { item } of armourBy.get(body) || []) {
      const known = itemCells.get(item);
      if (!known) continue;
      const hid = shellHide.get(item);
      for (const cell of known.cells) {
        if (cell.material !== CERAMIC || (cell.part || 0) !== mv.part) continue;
        if (Math.max(Math.abs(cell.x - mv.x), Math.abs(cell.y - mv.y), Math.abs(cell.z - mv.z)) > 4) continue;
        if (hid && hid.keys.has(`${cell.part || 0}:${cell.x}:${cell.y}:${cell.z}`)) continue; // (shattered already: the next meets what is behind)
        const at = Blood.woundPoint({ cell: [cell.x, cell.y, cell.z], out: r.d }, bones, Blood.boneOf(cell.part || 0, cell.y, bodySkin), vm);
        if (!at) continue;
        const p = at.p.map((x, i) => x - at.d[i] * vm * 0.5), q = p.map((x, i) => x - p0[i]);
        const t = q[0] * r.d[0] + q[1] * r.d[1] + q[2] * r.d[2];
        const off = Math.hypot(q[0] - t * r.d[0], q[1] - t * r.d[1], q[2] - t * r.d[2]);
        if (off > 1.5 * vm) continue;
        if (!best || t < best.t) best = { item, cell, p, t };
      }
    }
    if (!best) return;
    const known = itemCells.get(best.item), R = tune("armour.shatter_mm", 45000) / 1e6 / vm, c0 = best.cell;
    let hide = shellHide.get(best.item);
    if (!hide) shellHide.set(best.item, (hide = { keys: new Set(), at: now, src: null, view: null }));
    hide.at = now;
    hide.src = null;
    for (const cell of known.cells) {
      if (cell.material !== CERAMIC || (cell.part || 0) !== (c0.part || 0)) continue;
      if (Math.hypot(cell.x - c0.x, cell.y - c0.y, cell.z - c0.z) <= R) hide.keys.add(`${cell.part || 0}:${cell.x}:${cell.y}:${cell.z}`);
    }
    const set = sets.get(body);
    if (set) set.dirty = true;
    const place = Place.current(), g = place ? Place.groundAt(place, best.p[0], best.p[2], best.p[1], 0) : null;
    const floor = g === null || g === undefined ? -Infinity : g + 0.01, up = [-r.d[0], 0.5 - r.d[1], -r.d[2]];
    Gun.throwDebris(debris, "ceramic", best.p, up, 18, 3.6, 0.7, floor); // (hits that show: more of them; the sparks are roundOnArmour's)
    Gun.throwDebris(debris, "fibre", best.p, up, 4, 1.5, 0.8, floor); // (the gold backing frayed where it broke)
  }
  // Item `item`'s cells as drawn (`known`, itemCells'): less a shattered
  // disc not yet confirmed (the same object while that does not change).
  function shellShown(item, known) {
    const hide = known && shellHide.get(item);
    if (!hide || !hide.keys.size) return known;
    if (hide.src !== known) {
      hide.src = known;
      hide.view = { ...known, cells: known.cells.filter((c) => !hide.keys.has(`${c.part || 0}:${c.x}:${c.y}:${c.z}`)) };
    }
    return hide.view;
  }
  // Each frame: a shattered disc the server has not confirmed shows again.
  function shellHideDue(now) {
    for (const [item, hide] of shellHide) {
      if (now - hide.at < ROUND_PREDICT_MS) continue;
      shellHide.delete(item);
      const wearer = wearerOf(item), set = wearer !== null ? sets.get(wearer) : null;
      if (set) set.dirty = true;
    }
  }
  // (deeper cuts, slice 5) where blow `h` first meets `met` (Hits.first's),
  // for Hits.flat: [the sample before it, mm along the blade there from
  // its base, the met voxel's centre put on the blade's line]
  function flatAt(h, met) {
    const ss = h.samples;
    if (!met || !ss || !ss.length || !Number.isFinite(met.firstAt) || !met.at) return [];
    const k = Math.max(0, Math.min(ss.length - 1, Math.floor(met.firstAt))), s = ss[k];
    const ax = [0, 1, 2].map((i) => s.tip[i] - s.base[i]), l = Math.hypot(ax[0], ax[1], ax[2]);
    if (!(l > 0)) return [];
    const along = (ax[0] * (met.at[0] - s.base[0]) + ax[1] * (met.at[1] - s.base[1]) + ax[2] * (met.at[2] - s.base[2])) / l;
    const row = rowOf(h.weapon) || h.row, len = Number(row && row.length_mm) || 0;
    return [k, len > 0 ? (along / l) * len : along * 1000];
  }
  // The momentum a prediction counts on (units): the swing's guess
  // (h.momentum) as the server starts it for the striker at its lowest
  // roll (850), its push (its figures' muscle, ‰: the server's
  // drive_blow_pm: √ below the default muscle (build.blow_exp_pm), the
  // figure itself at or above it, deeper cuts slice 4; the figure itself
  // for a thrust) and its wind (Wind.strength); a thrust's legs and pain
  // are left out.
  function predictMomentum(h, thrust) {
    const f = bodyFigures.get(h.by), muscle = f && Number.isFinite(f.muscle) ? f.muscle : 1000;
    const exp = thrust ? 1000 : Number.isFinite(tuningValues["build.blow_exp_pm"]) ? tuningValues["build.blow_exp_pm"] : 500;
    const drive = muscle >= 1000 ? muscle / 1000 : Math.pow(Math.max(1, muscle) / 1000, exp / 1000);
    return (h.momentum || 0) * 0.85 * drive * Math.min(1, windStrength(h.by, performance.now()));
  }
  // Whether body `id`'s guard, as this page knows it, is up or was just
  // pressed (a parry may come): a puppet's is not known here (its posed
  // weapon is: Hits.solidNear).
  function guardedNow(id, now) {
    const g = id === PLAYER ? playerGuard : npcs.has(id) ? npcs.get(id).guard : null;
    if (!g) return false;
    return !!g.up || !!g.told || Guard.weight(g, now, g.raiseMs) > 0 || now - g.keyAt <= parryWindowMs;
  }
  // (the check's log, `?hitscheck`) Of predictions `open`, those just ended
  // with a voxel put back, and why.
  function predictLog(open) {
    for (const pr of open) if (pr.done && pr.back) console.log(`hits back: ${JSON.stringify({ ...pr.guess, cause: pr.cause, back: pr.back, of: pr.keys.size })}`);
  }
  // Bodies `ids` show again what a prediction hid (or no longer hide it).
  function meshAgain(ids) {
    if (HEADLESS) return; // (nothing drawn: nothing to build again)
    for (const id of ids) { const set = sets.get(id); if (set) set.dirty = true; }
  }
  // A swing's momentum as guessed at contact (Hits.swingMomentum): its
  // attack row (the grip's) and charge, `strike.charge_gain`.
  function swingGuess(swing, charge) {
    const def = swing && arms && arms.attacks ? arms.attacks[`${swing.weapon}/${swing.attack || swing.kind}`] : null;
    return Hits.swingMomentum(def, charge, Number.isFinite(tuningValues["strike.charge_gain"]) ? tuningValues["strike.charge_gain"] : 1500);
  }
  // A live weapon's or a flail head's momentum as guessed at contact: its
  // weight moving at `v` (m/s) along `axis` (none: across), Live.momentum's.
  const liveGuess = (weapon, v, axis) => Live.momentum({ mass: (gramsOf(weapon) || 0) / 1000, turn: Infinity }, 1, v, axis || [0, 0, 0]);

  // ---- the sound project, slice 2: a blow heard as what it did ----
  // A strike's blow is heard once its reply (`struck`) and the voxel
  // changes it made have come: the server sends the reply at once and the
  // changes from its commit a moment later (or, rarely, first), body by
  // body. The changes of a body the strike names are tallied, before they
  // are applied (their tissue is read from the body's voxels as they
  // were), with the state of each part they touch; the changes of the
  // pieces its reply names take their voxels back out (they came off
  // whole). Heard when all of it is in, or BLOW_WAIT_MS after the reply.
  const BLOW_WAIT_MS = 120;
  // Cut `cut` has just sent its strike.
  function awaitBlow(cut, now) {
    for (let i = blowsHeard.length - 1; i >= 0; i--) if (blowsHeard[i].cut === cut) blowsHeard.splice(i, 1);
    blowsHeard.push({ cut, targets: new Set(cut.targets), sentAt: now, msg: null, tally: SoundEvents.tally(), before: new Map(), total: new Map(), seen: new Set(), body: null, lastAt: now });
    while (blowsHeard.length > 8) blowsHeard.shift();
  }
  // Voxel changes `changes` of body `body` have come (before anything
  // else reads them).
  function blowChanges(body, changes) {
    if (!blowsHeard.length || !Array.isArray(changes)) return;
    const now = performance.now();
    // a piece a strike cut loose: its voxels left the body whole
    const freed = blowsHeard.find((b) => b.msg && b.msg.pieces.includes(body));
    if (freed) {
      for (const c of changes) SoundEvents.notePiece(freed.tally, c);
      freed.seen.add(body);
      freed.lastAt = now;
      return;
    }
    if (body >= Pieces.FIRST_LOOSE && !sets.has(body)) {
      earlyPieceChanges.set(body, { changes, t: now }); // (a new piece, before its strike's reply)
      return;
    }
    let b = null;
    for (let i = blowsHeard.length - 1; i >= 0 && !b; i--) if (blowsHeard[i].targets.has(body)) b = blowsHeard[i];
    const set = b && sets.get(body);
    if (!set) return;
    // the state of each part it touches, before the blow
    const parts = new Set();
    for (const c of changes) if (!b.before.has(`${body}:${c.part}`)) parts.add(c.part);
    if (parts.size) {
      for (const [p, cen] of SoundEvents.census(set.voxels, parts)) {
        const k = `${body}:${p}`, peak = SoundEvents.peakOf(partPeaks.get(k) || null, cen);
        partPeaks.set(k, peak);
        b.before.set(k, SoundEvents.partState(cen, peak));
      }
    }
    if (!b.total.has(body)) b.total.set(body, set.voxels.size);
    if (b.body === null) b.body = body;
    for (const c of changes) {
      let v = null;
      try {
        v = set.voxels.get(Voxels.key(c.part, c.x, c.y, c.z)) || null;
      } catch {
        v = null;
      }
      SoundEvents.noteChange(b.tally, v, c);
    }
    b.lastAt = now;
  }
  // Cut `c`'s strike was answered (`msg`, the blow's first facts `facts`):
  // whether its sound waits for its changes (false: no strike of this
  // page's waits, heard at once by the caller).
  function blowStruck(c, msg, facts, now) {
    const b = blowsHeard.find((r) => r.cut === c && !r.msg);
    if (!b || !c.at) return false;
    Object.assign(b, { msg, facts, at: c.at.slice(), struckAt: now, contact: c.contact || null });
    for (const id of msg.pieces) {
      const e = earlyPieceChanges.get(id);
      if (!e) continue;
      for (const ch of e.changes) SoundEvents.notePiece(b.tally, ch);
      b.seen.add(id);
      earlyPieceChanges.delete(id);
    }
    blowsDue(now);
    return true;
  }
  // Each frame: the blows whose facts are all in (or waited long enough)
  // are heard; strikes never answered and stray pieces' changes forgotten.
  function blowsDue(now) {
    soundsDue(now); // (slices 3 and 4: clashes and deaths whose facts are late)
    for (const [id, e] of earlyPieceChanges) if (now - e.t > 1000) earlyPieceChanges.delete(id);
    for (let i = blowsHeard.length - 1; i >= 0; i--) {
      const b = blowsHeard[i];
      if (!b.msg) {
        if (now - b.sentAt > 2000) blowsHeard.splice(i, 1);
        continue;
      }
      const m = b.msg, quiet = m.removed === 0 && m.crushed === 0 && !m.pieces.length;
      const all = b.seen.size >= m.pieces.length && b.tally.cut.size >= m.removed && b.body !== null;
      if (!(quiet || (all && now - b.lastAt >= 8) || now - b.struckAt >= BLOW_WAIT_MS)) continue;
      blowsHeard.splice(i, 1);
      hearBlow(b, now);
    }
  }
  // The blow of strike `b`, heard from its facts; the struck body cries.
  function hearBlow(b, now) {
    const m = b.msg, { tissue, part, piecePart } = SoundEvents.tissueOf(b.tally), mo = SoundEvents.momentumOf(m);
    const name = (p) => (rig && Number.isInteger(p) && rig.parts[p] ? rig.parts[p].id : null);
    const was = part !== null && b.body !== null ? b.before.get(`${b.body}:${part}`) : null;
    const total = b.body !== null ? b.total.get(b.body) || 0 : 0;
    const desc = SoundEvents.describe("blow", b.at, 0, now, {
      after: !!(b.cut && b.cut.felt), // (instant hits, slice 2: heard at contact; this is what its tally adds)
      ...b.facts, ...(b.facts && b.facts.missile ? {} : blowArmour(b, part, now)), contact: b.contact, momentum: mo.momentum, left: mo.left, stopped: mo.stopped,
      tissue, part: name(part), partBefore: was ? was.state : null,
      severed: m.pieces.length ? name(piecePart) || "piece" : null, pieceVoxels: b.tally.pieceVoxels, pieceShare: total ? b.tally.pieceVoxels / total : 0,
      creature: b.body === PLAYER || npcs.has(b.body) ? speakerOfBody(b.body).creature : undefined, // (the sound pass, slice 4: oil, ooze, dry bone)
    });
    Sound.play(desc, listenerView);
    hitFed(b.cut, now);
    // (no voice after death, slice 4: a body dead, its death voiced, or its
    // caps waiting for the cut's reveal saying it is dead: the blow killed it)
    const body = b.body, rec = mortals.get(body), kept = waiting.caps.get(body);
    const dead = deaths.has(body) || deathVoiced.has(body) || !!(rec && rec.pose.dead) || SoundEvents.fallCause(kept ? kept.caps : null) === "dead";
    const cry = (body === PLAYER || npcs.has(body)) && !dead ? SoundEvents.cryOf(desc) : null;
    if (cry && SoundEvents.voiceDue(voiceLast, body, cry.gesture, now)) speak(body, cry, now);
    blowLayers(desc, b, now);
    if (desc.tissue && desc.tissue.bone + desc.tissue.crushedBone > 0 && desc.by) lastBoneBy.set(desc.by, now); // (slice 3: its edge's marks are bone's)
  }
  // ---- (the sound pass, slice 3) a swing's blow on armour, a finishing blow ----
  // Per body: what its worn armour's voxels last did (itemVoxels): { t, cut,
  // dent, armour, heavy }; per attacker, when its blow last met bone.
  const armourMet = new Map(), lastBoneBy = new Map();
  // The server's item materials, in its order (items.rs MATERIALS): an
  // item voxel's `material` is an index into it.
  const ITEM_MATERIALS = ["steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth", "ceramic", "aramid", "bronze", "scale", "fur", "straw", "polymer", "glass"]; // (outfits: the last six)
  // Body `body`'s armour where blow `b` met it (struck part `part`, its
  // index; none: the part whose joint is nearest the blow): its kind (plate
  // | mail | cloth, most of that part's armour cells) and whether thick
  // plate, and what its voxels did with the blow (armourMet, within
  // ARMOUR_MET_MS); `down` the body lay on the floor. (Instant hits, slice
  // 2: `peek`, at contact: what it wears only; what its voxels did is left
  // for the reply.)
  const ARMOUR_MET_MS = 400;
  function blowArmour(b, part, now, peek = false) {
    const body = b.body;
    if (body === null || body === undefined) return {};
    const rec = mortals.get(body), out = { down: !!(rec && rec.pose.down && !rec.pose.dead) };
    let p = Number.isInteger(part) ? part : null;
    const bones = body === PLAYER ? playerBones : npcs.has(body) ? npcs.get(body).bones : null;
    if (p === null && bones && b.at) {
      let best = Infinity;
      for (let i = 0; 16 * i + 14 < bones.length; i++) {
        const d = Math.hypot(bones[16 * i + 12] - b.at[0], bones[16 * i + 13] - b.at[1], bones[16 * i + 14] - b.at[2]);
        if (d < best) [best, p] = [d, i];
      }
    }
    const n = { plate: 0, mail: 0, cloth: 0 };
    let heavy = 0, all = 0;
    for (const a of armourBy.get(body) || []) {
      for (const c of (itemCells.get(a.item) || { cells: [] }).cells) {
        if (p !== null && c.part !== p) continue;
        const k = c.material === 7 ? "mail" : c.material === 8 ? "cloth" : "plate";
        n[k]++;
        all++;
        if (k === "plate" && (Number(a.suit) === 4 || Number(a.suit) === 5)) heavy++;
      }
    }
    if (all) {
      out.armour = Object.keys(n).reduce((x, y) => (n[y] > n[x] ? y : x));
      out.heavy = heavy * 2 > n.plate;
    }
    const met = peek ? null : armourMet.get(body);
    if (met && Math.abs(now - met.t) < ARMOUR_MET_MS + BLOW_WAIT_MS) {
      armourMet.delete(body);
      Object.assign(out, { armourCut: met.cut, dent: met.dent });
      if (!out.armour) Object.assign(out, { armour: met.armour, heavy: met.heavy });
    }
    return out;
  }
  // The most of item cells `cells`' materials, by name (ITEM_MATERIALS).
  function cellsMaterial(cells) {
    const n = new Map();
    for (const c of cells) n.set(c.material, (n.get(c.material) || 0) + 1);
    let best = null, k = 0;
    for (const [m, c] of n) if (c > k) [best, k] = [m, c];
    return best === null ? null : ITEM_MATERIALS[best] || null;
  }
  // The body whose hand holds item `item` (the shown holds), or null.
  function holderOf(item) {
    if (!holds) return null;
    for (const [k, v] of holds) if (v && v.item === item) return Number(k.split(":")[0]);
    return null;
  }
  // Item `item`'s voxels changed from `was` (its cells) to `voxels` (the
  // frame's): worn armour's cut or pushed-in cells kept for the blow that
  // did it (armourMet, blowArmour); a held weapon's damage heard at its
  // hand: a piece broken off (a snap), a bite out of it (a chip), its edge
  // newly marked by the place (stone, its holder's weapon just met it) or
  // by bone (no clash of its holder's just now: a clash's nicks are heard
  // as the clash).
  const lastClashAt = new Map();
  // (Shellshock) Power armour's cells `was` that are gone (not in `now`, by
  // `key`) from `wearer`'s armour: black ceramic chips burst off where the
  // shell broke, and gold aramid fibre where the backing tore, out from the
  // body, falling to the ground under them.
  function armourShards(wearer, was, now, key) {
    const bones = wearer === PLAYER ? playerBones : npcs.has(wearer) ? npcs.get(wearer).bones : null;
    if (!bones) return;
    const bodySkin = wearer === PLAYER ? playerRec.skin || skin : (npcs.get(wearer).rec && npcs.get(wearer).rec.skin) || skin;
    const vm = (voxelMm || 25) / 1000;
    let n = 0;
    for (const c of was) {
      const m = ITEM_MATERIALS[c.material];
      if ((m !== "ceramic" && m !== "aramid") || now.has(key(c))) continue;
      if (++n > 60) break; // (enough for the eye)
      const out = Math.hypot(c.x, c.z) > 0 ? [c.x, 0, c.z] : [0, 0, 1];
      const at = Blood.woundPoint({ cell: [c.x, c.y, c.z], out }, bones, Blood.boneOf(c.part || 0, c.y, bodySkin), vm);
      if (!at) continue;
      const place = Place.current(), g = place ? Place.groundAt(place, at.p[0], at.p[2], at.p[1], 0) : null;
      const floor = g === null || g === undefined ? -Infinity : g + 0.01;
      const up = [at.d[0], at.d[1] + 0.5, at.d[2]];
      if (m === "ceramic") Gun.throwDebris(debris, "ceramic", at.p, up, 2, 3.2, 0.6, floor);
      else Gun.throwDebris(debris, "fibre", at.p, up, 1, 1.4, 0.8, floor);
    }
  }
  function itemChanged(item, was, voxels) {
    if (!was.length || !voxels.length) return;
    const now = performance.now(), key = (c) => `${c.part || 0}:${c.x}:${c.y}:${c.z}`;
    const prev = new Map(was.map((c) => [key(c), c]));
    let kept = 0, dent = 0, marked = 0;
    for (const v of voxels) {
      const p = prev.get(key(v));
      if (!p) continue;
      kept++;
      if (v.state === 1 && p.state !== 1) dent++;
      if ((v.mark | 0) > (p.mark | 0)) marked++;
    }
    const lost = Math.max(0, was.length - kept), wearer = wearerOf(item);
    if (wearer !== null) {
      if (lost + dent === 0) return;
      if (lost > 0) armourShards(wearer, was, new Set(voxels.map(key)), key); // (shellshock)
      const m = cellsMaterial(was), a = (armourBy.get(wearer) || []).find((x) => x.item === item);
      armourMet.set(wearer, { t: now, cut: lost, dent, armour: m === "mail" ? "mail" : m === "cloth" ? "cloth" : "plate", heavy: !!a && (Number(a.suit) === 4 || Number(a.suit) === 5) });
      return;
    }
    const body = holderOf(item);
    if (body === null || !(lost > 0 || marked > 0)) return;
    const recent = (map) => now - (map.get(body) ?? -Infinity) < 600;
    const stage = lost >= Math.max(3, was.length * 0.06) ? "snap" : lost > 0 ? "chip" : recent(lastImpact) ? "stone" : recent(lastClashAt) ? null : "bone";
    if (!stage) return;
    const weapon = itemWeapon.get(item) || null;
    noiseAt("damage", handsOf(body), stage === "snap" ? 8 : undefined, body, 1, { stage, weapon, material: cellsMaterial(was), lost, marked, weight: gramsOf(weapon) });
  }
  // The loose armour pieces were `was` and are `now` (item → piece), the
  // bodies' armour was `worn`: a piece worn and now loose was knocked
  // loose (its straps cut): heard at its wearer, its strap tearing and it
  // clattering down by what it is.
  function shedHeard(was, now, worn) {
    for (const [item, piece] of now) {
      if (was.has(item)) continue;
      let body = null, suit = null;
      for (const [b, list] of worn) { const a = list.find((x) => x.item === item); if (a) [body, suit] = [b, a.suit]; }
      if (body === null) continue;
      const m = cellsMaterial((itemCells.get(item) || { cells: [] }).cells), p = body === PLAYER ? player.p : npcs.has(body) ? npcs.get(body).state.pos : null;
      if (!p) continue;
      noiseAt("shed", [p[0], p[1] + 1.1, p[2]], undefined, body, 1, { armour: m === "mail" ? "mail" : m === "cloth" ? "cloth" : "plate", heavy: Number(suit) === 4 || Number(suit) === 5, piece: String(piece) });
    }
  }
  // Body `id` shoved back `distance` m (a blow on its guard; `parried`: a
  // parry threw it back): its feet skid where it stands.
  function shoveHeard(id, distance, parried) {
    const p = id === PLAYER ? player.p : npcs.has(id) ? npcs.get(id).state.pos : null;
    if (p) noiseAt("shove", [p[0], p[1] + 0.05, p[2]], undefined, id, 1, { distance, parried });
  }
  // ---- (slice 3) handling: where each body's things are, and their moves heard ----
  // Per body: item → { place (hand | hip | back | pouch | pack), weapon },
  // from the last `holds` frame; and the items in packs then.
  const placesWere = new Map();
  let packedWere = null;
  function placesOf(body, msg) {
    const out = new Map(), put = (e, place) => { if (e && e.weapon && !out.has(e.item)) out.set(e.item, { place, weapon: e.weapon }); };
    for (const [k, v] of msg.holds) if (Number(k.split(":")[0]) === body) put(v, "hand");
    put((msg.stowed || new Map()).get(body), "hip");
    put((msg.backs || new Map()).get(body), "back");
    for (const h of (msg.hung || new Map()).get(body) || []) put(h, h.spot === 1 ? "back" : "hip");
    for (const h of (msg.pouches || new Map()).get(body) || []) put(h, "pouch");
    for (const h of (msg.carried || new Map()).get(body) || []) put(h, "pack"); // (the carried slots: heard as a pack's)
    return out;
  }
  // A `holds` frame `msg`: each body's things that moved, heard at it
  // (noiseAt swap, by the place): a thing from a hand to the hip, the back,
  // a pouch or a pack is stowed there; from one of them to a hand, drawn
  // from it; between them, stowed in the new one. A thing come into a hand
  // from nowhere of the body's is taken, one gone from a hand put down: the
  // clone's only (the player's are heard as they are asked: swapFrame).
  function handlingHeard(msg) {
    const packed = new Map();
    for (const list of (msg.packs || new Map()).values()) for (const e of list) packed.set(e.item, e.weapon);
    for (const body of bodyIds()) {
      const was = placesWere.get(body), now = placesOf(body, msg);
      placesWere.set(body, now);
      if (!was || !packedWere) continue;
      const p = body === PLAYER ? player.p : npcs.get(body).state.pos;
      if (!p) continue;
      const moves = [];
      let item = null;
      const heard = (action, weapon, place) => moves.push([action, weapon, place, item]);
      for ([item] of now) {
        const b = now.get(item), a = was.get(item);
        if (a && a.place === b.place) continue;
        if (a) heard(b.place === "hand" ? "draw" : "stow", b.weapon, b.place === "hand" ? a.place : b.place);
        else if (packedWere.has(item)) heard(b.place === "hand" ? "draw" : "stow", b.weapon, b.place === "hand" ? "pack" : b.place);
        else if (b.place === "hand" && npcs.has(body)) heard("take", b.weapon, null);
        else if (b.place !== "hand") heard("stow", b.weapon, b.place);
      }
      for ([item] of was) {
        const a = was.get(item);
        if (now.has(item)) continue;
        if (packed.has(item) && !packedWere.has(item)) heard("stow", a.weapon, "pack");
        else if (a.place === "hand" && npcs.has(body)) heard("put", a.weapon, null);
      }
      // (a body made anew, its things all changed at once: not handling)
      if (moves.length <= 3) for (const [action, weapon, place, it] of moves) noiseAt("swap", [p[0], p[1] + 1, p[2]], undefined, body, 1, { ...swapFacts(action, weapon, it), place });
    }
    packedWere = packed;
  }
  // (extra layers) A blow heard: a deep cut opens a run of drops (heard as
  // the blood module's drops land: dripLanded), and a blade that lodged
  // waits to come out (layersFrame).
  function blowLayers(desc, b, now) {
    if (SoundEvents.bleedOpen(layers.bleed, SoundEvents.bleedDepth(desc), now, desc.pos)) layers.bleed.fluid = b.body === PLAYER || npcs.has(b.body) ? fluidOf(b.body) : "blood"; // (the sound pass, slice 4: ooze, oil)
    const by = desc.by, f = fighters().find((x) => x.id === by);
    if (desc.stopped && desc.contact !== "blunt" && f && f.swing && !desc.missile) { // (the sound pass, slice 2: a missile's is not a swing's)
      layers.lodged.set(by, { swing: f.swing, depth: SoundEvents.lodgedDepth(desc), bone: !!(desc.tissue && desc.tissue.bone > 0), material: desc.material, pos: desc.pos.slice(), t: now });
    }
  }
  // Body `id`'s voice (`g`: SoundEvents.cryOf's or effortOf's), from its
  // throat. Sound only: no noise for the clone's ears or the outlines.
  function speak(id, g, now) {
    const bones = id === PLAYER ? playerBones : npcs.has(id) ? npcs.get(id).bones : null;
    if (!bones || neckBone < 0) return;
    const w = windOf(id), breathy = Number.isFinite(g.breathy) ? g.breathy : w ? SoundEvents.effortOf(null, w.wind, w.capacity, windStrength(id, now)).breathy : 0;
    const pos = [bones[16 * neckBone + 12], bones[16 * neckBone + 13] + 0.08, bones[16 * neckBone + 14]];
    const shape = SoundEvents.shapeOf(layers.shapes, id, g.gesture); // (extra layers: never the same cry twice running)
    // how badly hurt it already is (its voxels gone against the most seen,
    // its capabilities lost; not its wind): a maimed body screams
    const set = sets.get(id), peak = id === PLAYER ? layers.peak : layers.peaks.get(id) || 0, rec = mortals.get(id);
    const caps = id === PLAYER ? playerCaps : rec && rec.caps ? rec.caps.caps : null;
    // (blood, slice 3: its pain and blood lost, when known: Pain.strain)
    const painNow = Pain.strain(painState, id, now, bloodOf.get(id) ? bloodOf.get(id).pm : undefined, painKnobs());
    const hurt = SoundEvents.strainOf({ lost: set && peak > 0 ? Math.max(0, 1 - set.voxels.size / peak) : 0, caps: Number.isInteger(caps) ? caps : null, pain: painNow });
    const who = SoundEvents.speakerOf(Creature.row(kindOf(id)).name, formOf(id)); // (the sound pass, slice 1: what speaks)
    // (carry) bled weak: its cries thinner and quieter (from 850 pm left, all the way at 400)
    const left = bloodOf.get(id) ? bloodOf.get(id).pm : NaN, weak = Number.isFinite(left) ? Math.max(0, Math.min(1, (850 - left) / 450)) : 0;
    Sound.play(SoundEvents.describe("voice", pos, id, now, { body: id, speaker: id === PLAYER ? "player" : "clone", creature: who.creature, sex: who.sex, gesture: g.gesture, intensity: g.intensity, hurt, weak, breathy, light: g.light, style: g.style, cause: g.cause, shape: shape ?? undefined, inhale: g.inhale }), listenerView);
  }
  // (the sound pass, slice 4) What body `id` is to the ear: { creature, sex }.
  const speakerOfBody = (id) => SoundEvents.speakerOf(Creature.row(kindOf(id)).name, formOf(id));
  // What body `id` carries on it, for its steps and its moves: its worn
  // armour (plate | mail | cloth, armourKind) and its `load` (kg: its
  // armour's and its gear's burdens are at `armour.burden_pm` / `gear.burden_pm`
  // of their weight, about a quarter: taken back to the weight), a `pack`.
  function bodyLoad(id) {
    const burden = arms ? Weapons.armourBurden(armourOn(id), tuningValues, Rain.clothWeight(rain.bodies.get(id) || 0, rainKnobs)) + gearBurden(id) : 0;
    return { armour: armourKind(id), load: Math.round(burden / 25) / 10, pack: wornPack(id) !== null };
  }
  // What a body's fluid is: an undead's ooze, an automaton's oil, else blood.
  const fluidOf = (id) => { const c = speakerOfBody(id).creature; return c === "undead" ? "ooze" : c === "automaton" ? "oil" : "blood"; };
  // Whether a body landing at `at` (world m) lands on another body (not
  // `self`): a living one lying (or dead) under it, or a corpse there.
  function onBody(at, self) {
    if (!at) return false;
    for (const id of bodyIds()) {
      if (id === self) continue;
      const rec = mortals.get(id), p = id === PLAYER ? player.p : npcs.get(id).state.pos;
      if (!p || !rec || !(rec.pose.down || rec.pose.dead)) continue;
      if (Math.hypot(at[0] - p[0], at[2] - p[2]) < 0.7 && at[1] > p[1] + 0.12) return true;
    }
    for (const [pid, rec] of pieces.pieces) {
      if (pid === self || rec.kind !== Pieces.BODY || !rec.sim || !rec.sim.c) continue;
      const c = rec.sim.c;
      if (Math.hypot(at[0] - c[0], at[2] - c[2]) < 0.6 && at[1] > c[1] - 0.05) return true;
    }
    return false;
  }

  // ---- (the sound pass, slice 2) ranged: the bow, throwing, guns, missiles ----
  // Each is raised through noiseAt (the clone hears it, the outlines show
  // it), for either body by the same code. A held sound (a draw or a
  // crossbow's spanning, a wind-up, a thrown thing's flight, a revolver's
  // loading, an arrow being pulled) raises its noise as it starts and is
  // then a Sound.hold handle kept here by what makes it, given its facts
  // each frame and let go as the thing ends (rangedFrame).
  const rangedHeld = new Map(), rangedSpanned = new Map();
  // Where body `id`'s hands are (its right hand), else about its chest; null.
  function handsOf(id) {
    const bones = id === PLAYER ? playerBones : npcs.has(id) ? npcs.get(id).bones : null;
    if (bones && handBone >= 0) return [bones[16 * handBone + 12], bones[16 * handBone + 13], bones[16 * handBone + 14]];
    const p = id === PLAYER ? player.p : npcs.has(id) ? npcs.get(id).state.pos : null;
    return p ? [p[0], p[1] + 1.3, p[2]] : null;
  }
  // A bow's facts for its sounds (SoundEvents' bow): its weapon, its kind, its draw weight.
  const bowSound = (bow) => ({ weapon: bow.weapon, bow: SoundEvents.bowKindOf(bow.weapon, bow.row), weight: (Number(bow.row.draw_pm) || 1000) / 1000 });
  // The held sound kept under `key`, of `kind`, at `pos` with `facts`
  // (their `by` the body making it): started (its noise `noise` raised
  // first: { kind, reach, facts }) or given its new facts; no facts or no
  // place, let go.
  function heldSound(key, kind, pos, facts, noise = null) {
    const r = rangedHeld.get(key);
    if (!facts || !pos) {
      if (r) {
        r.stop();
        rangedHeld.delete(key);
      }
      return;
    }
    const d = SoundEvents.describe(kind, pos, facts.by || 0, performance.now(), facts);
    if (r) {
      r.update(d, listenerView);
      return;
    }
    if (noise) noiseAt(noise.kind, pos, noise.reach, facts.by || 0, 1, noise.facts, false);
    rangedHeld.set(key, Sound.hold(d, listenerView));
  }
  // Each frame: each body's draw or spanning (and a crossbow's latch as it
  // catches), its wind-up, each thrown thing's flight; a revolver's loading
  // and a pull let go when their gun or arrow is no longer there.
  function rangedFrame(now) {
    if (!arms || !holds) return;
    for (const body of bodyIds()) {
      const bow = Bow.held(holds, arms, body), drawing = body === PLAYER ? bowDraw : npcs.get(body).drawing, at = handsOf(body);
      let facts = null, spanned = false;
      if (bow && drawing) {
        const muscle = muscleOf(body), elapsed = now - drawing.since;
        if (Bow.spans(bow.row)) {
          spanned = body === PLAYER ? !!bowDraw.spanned : Bow.spanSharePm(bow.row, muscle, elapsed) >= 1000;
          if (!spanned) facts = { ...bowSound(bow), by: body, spanning: true, share: Math.min(1, elapsed / Bow.spanMs(bow.row, muscle)) };
        } else {
          const k = bowKnobs(), st = bowShows.get(body);
          facts = { ...bowSound(bow), by: body, share: Bow.sharePm(k, bow.row.draw_pm, muscle, elapsed) / 1000, full: !!st && st.fullAt !== null };
        }
      }
      // (a crossbow spanned: its latch catches the string)
      if (spanned && !rangedSpanned.get(body) && at) noiseAt("bow", at, 3, body, 1, { ...bowSound(bow), stage: "latch" });
      rangedSpanned.set(body, spanned);
      heldSound(`draw:${body}`, "draw", at, facts, { kind: "draw", facts: facts ? { ...facts } : null });
      const w = throwWinds.get(body);
      heldSound(`windup:${body}`, "windup", at, w ? { by: body, share: throwShare(body, now), weight: gramsOf(w.weapon) } : null);
      if (rangedHeld.has(`loading:${body}`) && !Gun.held(holds, arms, body)) heldSound(`loading:${body}`, "loading", null, null);
      if (rangedHeld.has(`pulling:${body}`)) {
        const a = Lodged.inBody(arrowsUnlessRounds(), body)[0];
        heldSound(`pulling:${body}`, "pulling", a ? at : null, a ? { by: body, ...lodgedDepthOf(body, a) } : null);
      }
    }
    for (const [item, h] of hurled) {
      const v = h.f.s.v;
      heldSound(`fly:${item}`, "fly", h.f.s.p, h.done ? null : { by: h.by, weapon: h.weapon, shape: h.f.shape, spin: h.f.spin, speed: Math.hypot(v[0], v[1], v[2]), weight: gramsOf(h.weapon) });
    }
    for (const key of rangedHeld.keys()) if (key.startsWith("fly:") && !hurled.has(Number(key.slice(4)))) heldSound(key, "fly", null, null);
  }
  // The sound of a wire line `line` sent for either body (the player's
  // and the clone's lines alike): a nock; a draw let down; a gun's reload
  // begun (a revolver's rounds then going in one by one), done or let go;
  // an arrow's pull begun, done (the head tearing free, a cry) or stopped.
  function lineSound(line, now) {
    const m = /^(nock|letdown|reload|pull|pull-done|pull-stop|fetch) ([1-6])(?: (\d))?/.exec(line);
    if (!m || !arms || !holds) return;
    const body = m[2] === "1" ? PLAYER : Number(m[2]), at = handsOf(body);
    if (!at) return;
    // (slice 6) an arrow taken up off the floor, into the quiver
    if (m[1] === "fetch") { noiseAt("gear", at, undefined, body, 1, { stage: "fetch" }); return; }
    if (m[1] === "nock" || m[1] === "letdown") {
      const bow = Bow.held(holds, arms, body);
      if (!bow) return;
      if (m[1] === "nock") noiseAt("bow", at, 2, body, 1, { ...bowSound(bow), stage: "nock" });
      else if (rangedHeld.has(`draw:${body}`)) noiseAt("bow", at, 2, body, 1, { ...bowSound(bow), stage: "letdown" });
      return;
    }
    if (m[1] === "reload") {
      const gun = Gun.held(holds, arms, body);
      if (!gun) return;
      const r = gunRounds(body, gun), feed = SoundEvents.feedOf(gun.row, Number((rowOf(gun.weapon) || {}).hands) || 1);
      const rounds = Math.ceil(Math.min(r.spare.length, Math.max(0, (Number(gun.row.mag) || 0) - r.loaded.length)) / Math.max(1, Number(gun.row.pellets) || 1)); // (shellshock: shells)
      const stage = m[3] === "0" ? "start" : m[3] === "1" ? "done" : "stop";
      const oneByOne = stage === "start" && (feed === "cylinder" || feed === "tube"); // (a revolver's rounds, a shotgun's shells)
      heldSound(`loading:${body}`, "loading", oneByOne ? at : null, oneByOne ? { by: body, feed, roundMs: Number(gun.row.round_ms) || 500, rounds } : null);
      noiseAt("reload", at, undefined, body, 1, { stage, feed, weapon: gun.weapon, rounds });
      return;
    }
    const a = Lodged.inBody(arrowsUnlessRounds(), body)[0], depth = a ? lodgedDepthOf(body, a) : { depth: 0.5, bone: false };
    if (m[1] === "pull") {
      heldSound(`pulling:${body}`, "pulling", at, { by: body, ...depth }, { kind: "pull", facts: { stage: "start", ...depth } });
      return;
    }
    heldSound(`pulling:${body}`, "pulling", null, null);
    if (m[1] !== "pull-done") return;
    noiseAt("pull", at, undefined, body, 1, { stage: "done", ...depth });
    if (SoundEvents.voiceDue(voiceLast, body, "hit", now)) speak(body, { gesture: "hit", intensity: 0.2 + 0.5 * depth.depth }, now);
  }
  // How deep lodged arrow `a` (Lodged.inBody's) is in body `body`: its tip
  // cell's depth under the surface along its way out (voxels of its part,
  // up to LODGED_DEEP of them: 0..1), and whether bone is at its head.
  const LODGED_DEEP = 6;
  function lodgedDepthOf(body, a) {
    const set = sets.get(body);
    if (!set || !a || !a.cell || !a.dir) return { depth: 0.5, bone: false };
    const l = Math.hypot(a.dir[0], a.dir[1], a.dir[2]) || 1, d = a.dir.map((c) => c / l);
    const at = (s, i) => { try { return set.voxels.get(Voxels.key(a.part, ...a.cell.map((x, j) => Math.round(x + s * d[j] * i)))) || null; } catch { return null; } };
    const tip = at(1, 0);
    let bone = !!tip && tip.tissue === 3, n = 0;
    for (const s of [1, -1]) {
      n = 0;
      for (let i = 1; i <= 2 * LODGED_DEEP && at(s, i); i++) n++;
      if (n > 0) break;
    }
    if (at(-1, 1) && at(-1, 1).tissue === 3) bone = true;
    return { depth: Math.min(1, n / LODGED_DEEP), bone };
  }
  // A gun's shot's facts from its rows (SoundEvents' shot): its round's
  // speed and energy, its barrel's length, held in two hands, firing on.
  function gunShotFacts(gun) {
    const row = rowOf(gun.weapon), speed = gun.row.speed_mm_s / 1000, kg = Gun.roundKg(arms, gun.row.round);
    const zap = Gun.battery(gun.row) ? (gun.row.round === Gun.BEAM_PULSE ? "beam" : "bolt") : null; // (modern guns: an energy gun zaps)
    return { weapon: gun.weapon, speed, energy: 0.5 * kg * speed * speed, barrel: row ? Weapons.lengthOf(row) : null, long: Number(row && row.hands) >= 2, auto: Gun.auto(gun.row), zap };
  }
  // The armour body `body` wears, by most of its cells (Weapons' MAIL 7,
  // CLOTH 8, the rest plate), or null: none.
  function armourKind(body) {
    const cells = armourOn(body);
    if (!cells.length) return null;
    const n = { plate: 0, mail: 0, cloth: 0 };
    for (const c of cells) n[c.material === 7 ? "mail" : c.material === 8 ? "cloth" : "plate"]++;
    return Object.keys(n).reduce((a, b) => (n[b] > n[a] ? b : a));
  }
  // A missile in flight (`f`: flying's or hurled's, `by` its owner) over
  // segment `seg`: passing within WHIZ_M of the listener (not its own) a
  // short hiss, once; of the clone's head (not its own), a noise it hears.
  // (gun sounds) A round's crack carries further (WHIZ_ROUND_M), and a
  // shotgun's pellets passing together are a few cracks, not eight
  // (WHIZ_BURST within WHIZ_BURST_MS).
  const WHIZ_M = 2.5, WHIZ_ROUND_M = 4, WHIZ_BURST = 3, WHIZ_BURST_MS = 40;
  const whizBurst = { t: -Infinity, n: 0 };
  function missilePasses(f, seg, by, round) {
    f.passed = f.passed || new Set();
    const a = seg.from.p, b = seg.to.p, ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    if (!(len2 > 1e-9)) return;
    const ears = [];
    if (by !== PLAYER) { const L = SoundEvents.listenerAt(listenerView); if (L) ears.push([PLAYER, L]); }
    for (const n of npcs.values()) if (by !== n.id && sets.has(n.id) && n.state.pos) ears.push([n.id, [n.state.pos[0], n.state.pos[1] + 1.6, n.state.pos[2]]]);
    for (const [who, ear] of ears) {
      if (f.passed.has(who)) continue;
      const t = ((ear[0] - a[0]) * ab[0] + (ear[1] - a[1]) * ab[1] + (ear[2] - a[2]) * ab[2]) / len2;
      if (!(t >= 0 && t < 1)) continue;
      const p = a.map((c, i) => c + ab[i] * t), near = Math.hypot(ear[0] - p[0], ear[1] - p[1], ear[2] - p[2]);
      if (near > (round ? WHIZ_ROUND_M : WHIZ_M)) continue;
      f.passed.add(who);
      const v = seg.to.v;
      let heard = who === PLAYER;
      if (heard && round) {
        const t = performance.now();
        if (t - whizBurst.t > WHIZ_BURST_MS) { whizBurst.t = t; whizBurst.n = 0; }
        heard = ++whizBurst.n <= WHIZ_BURST;
      }
      noiseAt("whiz", p, undefined, by, 1, { speed: Math.hypot(v[0], v[1], v[2]), round, near }, heard);
    }
  }
  // A missile (`what` arrow | bolt | round | thrown) going into water at `p`.
  function missileWet(f, seg, wet, by, what) {
    if (f.wet || !wet || !wet(seg.to.p)) return;
    f.wet = true;
    if (wet(seg.from.p)) return;
    const v = seg.to.v;
    noiseAt("missile", seg.to.p, undefined, by, 1, { what, water: true, speed: Math.hypot(v[0], v[1], v[2]) });
  }
  // A missile met the place at `m` (Bow.meets'): heard by the matter it met.
  function missileMeets(m, v, by, what, weapon, stuck) {
    const place = Place.current(), mat = m.block !== null && m.block !== undefined && m.block >= 0 ? Place.material(place, m.block) : null;
    const material = mat ? (SoundEvents.MATTER.includes(mat.name) ? mat.name : mat.cls) : m.kind === "floor" ? "earth" : m.kind === "wood" ? "timber" : "stone";
    const part = what === "thrown" ? SoundEvents.strikingPart(rowOf(weapon), null) : null;
    noiseAt("missile", m.at, undefined, by, 1, { what, weapon, material, own: part && part.material, speed: Math.hypot(v[0], v[1], v[2]), weight: gramsOf(weapon), stuck });
  }
  // A missile met a held thing of body `body` (Bout.weaponTouch's `w`: the
  // solid's index and where along it): heard as that thing (a shield's
  // board or face, a blade); true when it was one.
  function missileMetHeld(w, body, at, v, by, what, weapon) {
    if (!w || !arms) return false;
    const held = Bout.wielded(arms, holds, body), idx = w.solid;
    let met = null;
    if (held[idx]) met = SoundEvents.itemFacts(held[idx].weapon, SoundEvents.metPart(held[idx].row, w.along), gramsOf(held[idx].weapon));
    else if (idx === held.length && stowed.get(body)) met = itemSound(stowed.get(body).weapon);
    if (!met) return false;
    noiseAt("missile", at, undefined, by, 1, { what, weapon, material: met.material, shield: met.shield, speed: Math.hypot(v[0], v[1], v[2]), weight: gramsOf(weapon) });
    return true;
  }
  // A missile's shot sent (`item`, by `by`, into body `body` at `at`, led
  // by `contact`): its blow waits for the reply as a strike's does
  // (awaitBlow), so it is heard by what it did and the struck body cries.
  const missilesSent = new Map();
  // (instant hits, slice 2: `hit`, { samples, v (the body met), row }: felt
  // now, a held thing met first excepted; no pause, no flinch, as before)
  function missileAwait(item, by, body, at, what, weapon, contact, heldMet, now, hit) {
    const c = { targets: [body], at: at.slice(), contact, missile: what };
    awaitBlow(c, now);
    if (hit && !heldMet) contactFelt(c, { by, samples: hit.samples, bodies: [hit.v], reach: hit.reach || Cut.reach(hit.row, voxelMm || 25, true), solids: [], row: hit.row, weapon, missile: what, charge: 0, flinch: false, round: hit.round || null }, now);
    missilesSent.set(item, { c, by, body, what, weapon, heldMet });
    while (missilesSent.size > 16) missilesSent.delete(missilesSent.keys().next().value);
  }
  // A shot's reply `msg` for a missile sent: its blow's facts, heard when
  // its voxel changes are in (hearBlow), its noise raised now.
  function missileStruck(msg) {
    const ms = missilesSent.get(msg.arrow);
    if (!ms) return;
    missilesSent.delete(msg.arrow);
    const now = performance.now(), part = SoundEvents.strikingPart(rowOf(ms.weapon), ms.c.contact);
    const facts = { by: ms.by, weapon: ms.weapon, charge: 0, blunt: ms.c.contact === "blunt", own: ms.body === PLAYER, material: part && part.material, weight: gramsOf(ms.weapon), missile: ms.what, armour: armourKind(ms.body), heldMet: ms.heldMet };
    hitReplied(ms.c, now);
    meshAgain(Hits.answered(predictBook, `shot:${msg.arrow}`, msg.removed, now)); // (bullet hits at once: nothing removed, its predicted wound shows again)
    const waits = blowStruck(ms.c, msg, facts, now);
    noiseAt("blow", ms.c.at, Noise.blowReach(0, facts.blunt), 0, 1, facts, !waits && !ms.c.felt); // (instant hits, slice 2: felt, heard at contact)
    if (!waits) hitFed(ms.c, now);
  }

  // ---- the sound project, slice 3: what met what ----
  // Weapon `weapon`'s row (its row name; null: none) and weight (g:
  // Weapons.weight, the parts' own; null not known).
  const rowOf = (weapon) => (weapon && arms && arms.weapons ? arms.weapons[weapon] || null : null);
  const gramsOf = (weapon) => (weapon && arms ? Weapons.weight(arms, weapon) : null);
  // An item's facts for its sound, by its striking part (contact
  // `contact`, or its main one).
  const itemSound = (weapon, contact = null) => SoundEvents.itemFacts(weapon, SoundEvents.strikingPart(rowOf(weapon), contact), gramsOf(weapon));
  // The facts of clash `msg` for its sound: the attacker's item (swing
  // `attSwing`'s weapon, by its striking part: where along its own blade it
  // met is not known), the met item (the defender's held one its sent path
  // met first, Bout.metWhere, at the part where it met; else its stowed
  // one; else its first held, by its main part), the outcome, the share
  // kept, what a guard took. The momentum comes with the strike's reply
  // (clashHeard).
  function clashFacts(msg, att, attSwing) {
    const cf = SoundEvents.clashOf(msg), weapon = attSwing && attSwing.weapon;
    const cut = att && att.cut, idx = cut && Number.isInteger(cut.met) ? cut.met : null;
    const held = Bout.wielded(arms, holds, msg.defender);
    let met = null;
    if (idx !== null && held[idx]) met = SoundEvents.itemFacts(held[idx].weapon, SoundEvents.metPart(held[idx].row, cut.metAlong), gramsOf(held[idx].weapon));
    else if (idx !== null && idx === held.length && stowed.get(msg.defender)) met = itemSound(stowed.get(msg.defender).weapon);
    else if (held.length) met = SoundEvents.itemFacts(held[0].weapon, SoundEvents.metPart(held[0].row, null), gramsOf(held[0].weapon));
    return {
      by: msg.attacker, weapon, outcome: cf.outcome, taken: cf.taken ?? undefined, beaten: cf.beaten, through: cf.through, kept: cf.kept, bite: cf.bite,
      items: [itemSound(weapon), met], momentum: SoundEvents.clashMomentum(cf.taken, null),
    };
  }
  // Strike `msg` (its owner `attacker`) answered: a clash of its waiting is
  // heard now, with the momentum at the meeting (SoundEvents.clashMomentum).
  const CLASH_WAIT_MS = 60;
  function clashHeard(attacker, msg, now) {
    const i = clashesHeard.findIndex((c) => c.attacker === attacker);
    if (i < 0) return;
    const c = clashesHeard.splice(i, 1)[0];
    hearClash(c, SoundEvents.clashMomentum(c.facts.taken, msg && msg.momentum), now);
  }
  function hearClash(c, momentum, now) {
    Sound.play(SoundEvents.describe("clash", c.at, 0, now, { ...c.facts, momentum: momentum ?? c.facts.momentum }), listenerView);
  }
  // Each frame: a clash whose reply has not come in CLASH_WAIT_MS is heard
  // without it; a death whose row has not come in DEATH_WAIT_MS is voiced
  // without its cause.
  function soundsDue(now) {
    for (let i = clashesHeard.length - 1; i >= 0; i--) {
      if (now - clashesHeard[i].t < CLASH_WAIT_MS) continue;
      hearClash(clashesHeard.splice(i, 1)[0], null, now);
    }
    for (const [id, w] of deathsHeard) {
      const row = deaths.get(id) || null;
      if (!row && now - w.t < DEATH_WAIT_MS) continue;
      deathsHeard.delete(id);
      // (the sound pass, slice 4: by its cause and its kind; aflame as it died)
      const g = SoundEvents.deathOf(row, w.aware, { creature: speakerOfBody(id).creature, aflame: !!Fire.aflame(fire, id) });
      if (g) speak(id, g, now);
    }
  }
  // The facts of loose piece `id` (landing record `l`: { kind }) for its
  // drop's sound: an item's weapon, material and weight; a cut-off part's
  // or a body's weight from its voxels and the part it mostly is.
  function dropFacts(l) {
    const piece = pieces.pieces.get(l.id);
    if (l.kind === Pieces.ITEM) {
      const weapon = piece && piece.item, it = itemSound(weapon);
      return { pieceKind: l.kind, item: weapon, material: it.material, shield: it.shield, weight: it.weight };
    }
    const set = sets.get(l.id), n = set ? set.voxels.size : 0, per = new Map();
    if (set) for (const v of set.voxels.values()) per.set(v.part, (per.get(v.part) || 0) + 1);
    let main = null, most = 0;
    for (const [p, k] of per) if (k > most) [main, most] = [p, k];
    const part = rig && Number.isInteger(main) && rig.parts[main] ? rig.parts[main].id : null;
    return { pieceKind: l.kind, weight: SoundEvents.fleshGrams(n, voxelMm), part, on: l.kind === Pieces.BODY && onBody(l.at, l.id) ? "body" : undefined }; // (the sound pass, slice 4: a body on a body)
  }
  // The facts of an item handled (`weapon`, its row name) for a swap's sound.
  // (the sound pass, slice 3: a thing with no row, a broken-off end, by its
  // item `item`'s own voxels' material)
  function swapFacts(action, weapon, item) {
    const it = itemSound(weapon), cells = !it.material && item !== undefined && item !== null ? itemCells.get(item) : null;
    return { action, item: weapon || undefined, material: it.material || (cells ? cellsMaterial(cells.cells) : null), shield: it.shield, weight: it.weight };
  }

  // ---- the sound project, slice 4: falls and deaths ----
  // Body `id` (record `rec`) went down with caps `caps`: its fall, by
  // cause (SoundEvents.fallCause), at its place.
  function fallFacts(caps) {
    return { cause: SoundEvents.fallCause(caps) };
  }
  // Body `id` died at `now` (`aware` it was awake as it died): its death
  // voice waits for its `death` row (the cause), at most DEATH_WAIT_MS;
  // once per death.
  const DEATH_WAIT_MS = 250;
  function awaitDeath(id, aware, now) {
    if (deathVoiced.has(id) || (id !== PLAYER && !npcs.has(id))) return;
    deathVoiced.add(id);
    deathsHeard.set(id, { aware, t: now });
  }

  // ---- (the sound pass, slice 4) bodies ----
  // Body `id`'s ragdoll met the floor (`blow`: Ragdoll.step's { speed, at }):
  // its fall heard now if it went down a moment ago (fallsHeard), else a
  // landing of its own (a bounce, a roll's next contact), raised louder
  // for a harder meeting.
  function bodyLands(id, blow, now) {
    if (id !== PLAYER && !npcs.has(id)) return;
    const on = onBody(blow.at, id) ? "body" : ragWater(blow.at[0], blow.at[2]) && (ragWater(blow.at[0], blow.at[2]).level > blow.at[1]) ? "water" : "floor";
    const who = { speed: blow.speed, on, armour: armourKind(id), creature: speakerOfBody(id).creature };
    const f = fallsHeard.get(id);
    if (f) {
      fallsHeard.delete(id);
      Sound.play(SoundEvents.describe("fall", blow.at, id, now, { ...f.facts, ...who }), listenerView);
      return;
    }
    noiseAt("land", blow.at, undefined, id, 0.5 + Math.min(1, blow.speed / 5), who);
  }
  // Breaks frame `list` against the last (`was`): ribs and skulls newly
  // cracked or broken through, each heard as its own crack. Not the first
  // frame (a connect's breaks are old).
  let breaksKnown = false;
  function bonesHeard(was, list) {
    const first = !breaksKnown;
    breaksKnown = true;
    if (first || !Array.isArray(list) || !anatomyParts) return;
    const names = anatomyParts.map((p) => p.id);
    for (const b of list) {
      const name = names[b.part], bone = name === "head" ? "skull" : name === "torso" ? "ribs" : null;
      if (!bone || (b.body !== PLAYER && !npcs.has(b.body))) continue;
      const old = was.find((o) => o.body === b.body && o.part === b.part && o.segment === b.segment);
      if (old && (old.level | 0) >= (b.level | 0)) continue;
      const bones = b.body === PLAYER ? playerBones : cb.bones, at = bone === "skull" ? neckBone : torsoBone;
      if (!bones || at < 0) continue;
      noiseAt("crack", [bones[16 * at + 12], bones[16 * at + 13] + (bone === "skull" ? 0.15 : 0.25), bones[16 * at + 14]], undefined, b.body, 1, { bone, level: b.level | 0, creature: speakerOfBody(b.body).creature });
    }
  }
  // Each frame, for each body: a skeleton's or an automaton's frame held
  // while it lives; a wound being bandaged (the player's O, the clone's
  // wrap) held; going down at will, rolling, crawling and rising heard
  // (Down's states: a crawl every CRAWL_PULL_MS while it moves); a fall
  // whose body has not met the floor in FALL_WAIT_MS heard where it is.
  const FALL_WAIT_MS = 700, CRAWL_PULL_MS = 550;
  const downsHeard = new Map(); // body → { state, at (ms: its last crawl's pull) }
  function bodiesFrame(now) {
    for (const id of bodyIds()) {
      const rec = mortals.get(id), bones = id === PLAYER ? playerBones : npcs.get(id).bones;
      const at = bones && torsoBone >= 0 ? [bones[16 * torsoBone + 12], bones[16 * torsoBone + 13], bones[16 * torsoBone + 14]] : null;
      const alive = sets.has(id) && !!rec && !rec.pose.dead && !deathVoiced.has(id);
      const who = speakerOfBody(id), d = downOf(id);
      // the frame
      const framed = alive && (who.creature === "skeleton" || who.creature === "automaton");
      const speed = id === PLAYER ? Math.hypot(player.v[0], player.v[2]) : npcs.get(id).state.speed || 0;
      heldSound(`frame:${id}`, "frame", framed ? at : null, framed ? { by: id, creature: who.creature, speed: Down.limp(d) ? 0 : speed, jam: Creature.slowOf(kindOf(id), tuningValues, (bloodOf.get(id) || {}).pm), down: Down.lying(d) } : null,
        { kind: "frame", facts: undefined });
      // the wrap
      const wrapping = alive && (id === PLAYER ? wrapState.since !== null : npcs.get(id).wrapping);
      const share = id === PLAYER && wrapping ? Belt.progress(wrapState, now, Belt.wrapMs(tuningValues, (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0))) : 0.5;
      heldSound(`wrap:${id}`, "wrap", wrapping ? handsOf(id) : null, wrapping ? { by: id, share: Number.isFinite(share) ? share : 0.5 } : null, { kind: "wrap", facts: undefined });
      // moves on the ground
      const h = downsHeard.get(id) || { state: d.state, at: 0 };
      downsHeard.set(id, h);
      if (alive && at && h.state !== d.state) {
        const action = d.state === Down.ROLLING ? "roll" : d.state === Down.RISING ? "rise" : d.state === Down.LIMP && h.state < Down.LIMP && !fallsHeard.has(id) ? "down" : null;
        if (action) noiseAt("move", at, undefined, id, 1, { action, ...bodyLoad(id), creature: who.creature });
      }
      if (alive && at && d.state === Down.CRAWLING && speed > 0.05 && now - h.at >= CRAWL_PULL_MS) {
        h.at = now;
        noiseAt("move", at, 2, id, 1, { action: "crawl", ...bodyLoad(id), creature: who.creature });
      }
      h.state = d.state;
      // a fall not met yet
      const f = fallsHeard.get(id);
      if (f && now - f.t >= FALL_WAIT_MS) {
        fallsHeard.delete(id);
        const p = rec ? rec.pose.pos : null;
        if (p) Sound.play(SoundEvents.describe("fall", p, id, now, { ...f.facts, armour: armourKind(id), creature: who.creature }), listenerView);
      }
    }
  }

  // ---- (the sound pass, slice 5) the place ----
  // Water, ice, fire, the mechanisms and the place's matter, heard. The
  // world's events are noises (noiseAt: the clone hears them): a body or
  // a thing going into water (`splash`), a foot slipping on ice (`slip`),
  // fire catching, lit, put out, oil spilt (`fire`), a mechanism starting
  // or stopping (`mech`), a block cracked or broken (`break`), fallen
  // matter landing (`rubble`). What lasts is held (Sound.hold, through
  // heldSound): a body in water (`swim`), feet skidding on ice (`skid`), a
  // fire and a body aflame (`blaze`), a small flame (`flame`), a mechanism
  // moving (`works`), a large piece falling (`rush`). Fires, flames and
  // mechanisms are held only for the nearest few within PLACE_NEAR of the
  // listener (keepNearest), so many at once do not swamp the mix.
  const PLACE_NEAR = 30; // m
  const FIRES_HELD = 6, FLAMES_HELD = 4, WORKS_HELD = 6, RUSH_HELD = 3;
  const placeHeldKeys = new Map(); // group → the keys held now
  // The nearest `most` of `list` ([{ key, pos, facts }]) within PLACE_NEAR
  // of the listener held as `kind`; the rest of `group` let go.
  function keepNearest(group, kind, list, most) {
    const at = SoundEvents.listenerAt(listenerView);
    const near = list.map((x) => ({ x, d: at ? Math.hypot(x.pos[0] - at[0], x.pos[1] - at[1], x.pos[2] - at[2]) : 0 }))
      .filter((n) => n.d <= PLACE_NEAR).sort((a, b) => a.d - b.d).slice(0, most).map((n) => n.x);
    const keys = new Set(near.map((x) => x.key)), was = placeHeldKeys.get(group) || new Set();
    for (const k of was) if (!keys.has(k)) heldSound(k, kind, null, null);
    for (const x of near) heldSound(x.key, kind, x.pos, x.facts);
    placeHeldKeys.set(group, keys);
  }
  // What the place's sounds remember, made anew with each place.
  let placeHeard = null;
  function placeHeardNew() {
    for (const keys of placeHeldKeys.values()) for (const k of keys) heldSound(k, null, null, null);
    placeHeldKeys.clear();
    placeHeard = {
      bodies: new Map(), // body → { y (its middle's height), at, under (since, ms), ice: { v, a, calm } }
      pieces: new Map(), // piece id → { y, at }
      fires: null, // block → { box, oil } burning (null: the first fire frame not seen yet)
      oil: new Map(), // block → oil (ml) last seen
      fireMsg: null, // the fire frame last read
      aflame: new Map(), // body → its aflame bits last seen
      mech: null, // the Mech state its rows are of
      moving: [], last: [], matter: [], // each mechanism: moving, its speed last, { mass, material, hung }
      flames: new Map(), // drawn id → { p, at } (a lit thing's tip last frame)
    };
  }
  placeHeardNew();
  Place.listen(() => placeHeardNew());
  // The lit things drawn this frame (fireFrame's): { id, p (its tip), lit, hot }.
  const litDrawn = [];
  // The mass (kg), main material and what hangs it (rope | chain, a
  // mechanism's) of blocks `ids` of place `b`, and their middle (m).
  function blocksMatter(b, ids) {
    const byMat = new Map(), B = b.blocks, c = [0, 0, 0];
    let mass = 0, rope = false, chain = false, n = 0;
    for (const id of ids) {
      const o = 7 * id, vol = ((B[o + 3] - B[o]) * (B[o + 4] - B[o + 1]) * (B[o + 5] - B[o + 2])) / 1e9;
      const row = Place.material(b, id), kg = vol * (row && Number.isFinite(row.density) ? row.density : 1500);
      const name = row ? (SoundEvents.MATTER.includes(row.name) || SoundEvents.MATERIALS.includes(row.name) ? row.name : row.cls) : "stone";
      mass += kg;
      byMat.set(name, (byMat.get(name) || 0) + kg);
      if (row && row.name === "rope") rope = true;
      if (row && row.name === "iron") chain = true;
      for (let k = 0; k < 3; k++) c[k] += (B[o + k] + B[o + 3 + k]) / 2000;
      n++;
    }
    let material = null, most = -1;
    for (const [m, kg] of byMat) if (kg > most) [material, most] = [m, kg];
    return { mass, material, hung: rope ? "rope" : chain ? "chain" : null, mid: n ? c.map((v) => v / n) : null };
  }
  const bodyMiddle = (id) => {
    const bones = id === PLAYER ? playerBones : cb.bones;
    return bones && torsoBone >= 0 ? [bones[16 * torsoBone + 12], bones[16 * torsoBone + 13], bones[16 * torsoBone + 14]] : null;
  };
  const underWater = (p) => !!water && !!p && Water.under(water, p, performance.now(), waterKnobs);
  // Each frame: the place's sounds (layersFrame's).
  function placeSoundFrame(now) {
    if (!placeHeard) return;
    waterSoundFrame(now);
    iceSoundFrame(now);
    fireSoundFrame(now);
    mechSoundFrame(now);
    rushFrame(now);
  }
  // Water: each body's middle going down through the surface is a splash
  // by its mass and speed (living or dead, a ragdoll as much as a jump);
  // a loose piece's (a corpse, a part, an item) the same; a living body in
  // water held (`swim`: wading, swimming, under, drowning), its noise
  // raised as it starts; its head coming up after a while under, a gasp.
  const SPLASH_FROM = 0.8, GASP_AFTER_MS = 1200, BODY_KG = 75;
  function waterSoundFrame(now) {
    for (const id of bodyIds()) {
      const mid = sets.has(id) ? bodyMiddle(id) : null, h = placeHeard.bodies.get(id) || { y: null, at: now, under: null, ice: null };
      placeHeard.bodies.set(id, h);
      const lv = mid ? waterLevelAt(mid[0], mid[2]) : null, dt = Math.max(0.001, (now - h.at) / 1000);
      if (mid && lv !== null && h.y !== null && h.y >= lv && mid[1] < lv) {
        const speed = (h.y - mid[1]) / dt, mass = BODY_KG + (bodyLoad(id).load || 0);
        if (speed > SPLASH_FROM) noiseAt("splash", [mid[0], lv, mid[2]], undefined, id, Math.min(2, 0.5 + (mass * speed) / 400), { mass, speed, what: "body" });
      }
      h.y = mid ? mid[1] : null;
      h.at = now;
      // held, while it lives
      const rec = mortals.get(id), alive = !!mid && !!rec && !rec.pose.dead && !deathVoiced.has(id);
      const p = id === PLAYER ? player.p : npcs.get(id).state.pos, how = alive && p ? wetAt(p, waterHow[id]) : Water.DRY;
      const w = windOf(id), locked = !!(id === PLAYER ? fp : npcs.get(id).f).locked;
      const speed = id === PLAYER ? Math.hypot(player.v[0], player.v[2]) : npcs.get(id).state.speed || 0;
      const afloat = how.afloat || (id === PLAYER ? !!player.swim : !!npcs.get(id).walker.swim);
      const mode = how.depth <= 0 ? null : how.under ? (w && (w.wind <= 0 || locked) ? "drown" : "under") : afloat ? "swim" : how.depth > 0.25 ? "wade" : null;
      const who = speakerOfBody(id);
      heldSound(`swim:${id}`, "swim", mode ? mid : null, mode ? { by: id, mode, depth: how.depth, speed, creature: who.creature } : null, { kind: "swim", facts: undefined });
      // a gasp as its head comes up
      if (how.under) { if (h.under === null) h.under = now; }
      else {
        if (alive && h.under !== null && now - h.under >= GASP_AFTER_MS) {
          const head = [mid[0], mid[1] + 0.5, mid[2]];
          noiseAt("breath", head, undefined, id, 1, { effort: "gasp", ...who });
        }
        h.under = null;
      }
    }
    // loose pieces
    const seen = new Set();
    for (const [pid, pc] of pieces.pieces) {
      const c = pc.sim && pc.sim.c;
      if (!c) continue;
      seen.add(pid);
      if (pc.still) continue; // (deathmatch, slice 6: a frozen corpse goes into no water)
      const h = placeHeard.pieces.get(pid), lv = waterLevelAt(c[0], c[2]);
      if (h && lv !== null && h.y >= lv && c[1] < lv) {
        const speed = (h.y - c[1]) / Math.max(0.001, (now - h.at) / 1000);
        const item = pc.kind === Pieces.ITEM, set = sets.get(pid);
        const mass = item ? (gramsOf(pc.item) || 1000) / 1000 : SoundEvents.fleshGrams(set ? set.voxels.size : 0, voxelMm) / 1000 || 5;
        if (speed > SPLASH_FROM * 0.6) noiseAt("splash", [c[0], lv, c[2]], undefined, 0, Math.min(2, 0.5 + (mass * speed) / 400), { mass, speed, what: item ? "item" : pc.kind === Pieces.BODY ? "body" : "piece" });
      }
      placeHeard.pieces.set(pid, { y: c[1], at: now });
    }
    for (const pid of placeHeard.pieces.keys()) if (!seen.has(pid)) placeHeard.pieces.delete(pid);
  }
  // Ice: a body on its feet on ice and moving is held skidding (`skid`),
  // its soles scraping as its speed changes (the feet fighting the slide:
  // on ice they change it only slowly); a sudden fight after a calm glide,
  // or stepping onto ice fast, is a slip.
  const SKID_FROM = 0.5, SLIP_SCRABBLE = 0.55, SLIP_CALM_MS = 900, SCRABBLE_ACCEL = 10; // (m/s²: on ice the feet change a body's speed by about 12 m/s² at most)
  function iceSoundFrame(now) {
    const b = Place.current();
    for (const id of bodyIds()) {
      const h = placeHeard.bodies.get(id), p = id === PLAYER ? player.p : npcs.get(id).state.pos, rec = mortals.get(id);
      const alive = sets.has(id) && !!p && !!rec && !rec.pose.dead && !rec.pose.down && !Down.lying(downOf(id));
      const grounded = id === PLAYER ? !!player.ground : !npcs.get(id).walker.air;
      const onIce = alive && grounded && !!b && Place.footing(b, p, HULL) === "ice";
      if (!h) continue;
      const ice = h.ice || (h.ice = { p: null, v: [0, 0], at: now, fight: now, on: false, a: 0 });
      const dt = Math.max(0.001, (now - ice.at) / 1000);
      const v = id === PLAYER ? [player.v[0], player.v[2]] : ice.p && p ? [(p[0] - ice.p[0]) / dt, (p[2] - ice.p[2]) / dt] : [0, 0];
      const accel = Math.hypot(v[0] - ice.v[0], v[1] - ice.v[1]) / dt;
      ice.a += (accel - ice.a) * Math.min(1, dt * 8); // (smoothed: a frame's jitter is not a fight)
      const speed = Math.hypot(v[0], v[1]), scrabble = Math.min(1, ice.a / SCRABBLE_ACCEL);
      const skidding = onIce && speed > SKID_FROM, calm = now - ice.fight > SLIP_CALM_MS;
      if (skidding && ((!ice.on && speed > 3) || (scrabble > SLIP_SCRABBLE && calm))) noiseAt("slip", [p[0], p[1] + 0.1, p[2]], undefined, id, 1, { speed, ...bodyLoad(id) });
      if (scrabble > SLIP_SCRABBLE * 0.5) ice.fight = now;
      heldSound(`skid:${id}`, "skid", skidding ? [p[0], p[1] + 0.05, p[2]] : null, skidding ? { by: id, speed, scrabble } : null);
      ice.on = onIce;
      ice.p = p ? p.slice() : null;
      ice.v = v;
      ice.at = now;
    }
  }
  // Fire, from the server's `fire` frames: a block catching (a flare with
  // oil), a fire put out (by water: a hiss; else dying), oil spilt, a body
  // catching and put out (rolled out or doused); each fire (burning blocks
  // near one another, one fire) held by its size, a body aflame held by how
  // much burns; the lit things (torches carried, on the sconces or the
  // floor; a hot blade) and a thing held in a fire with E held, small
  // flames. A burnt-through block is the place's change (`break`).
  const FIRE_JOIN = 1.2; // m: burning blocks this near one another are one fire
  function fireSoundFrame(now) {
    const b = Place.current();
    if (!b) return;
    const burning = Fire.burning(fire, b), lit = new Map(burning.map((f) => [f.id, f]));
    const top = (box) => [(box[0] + box[3]) / 2, box[4], (box[2] + box[5]) / 2];
    const area = (box) => Math.max(0.0004, (box[3] - box[0]) * (box[5] - box[2]));
    if (placeHeard.fireMsg !== fire.blocks) {
      placeHeard.fireMsg = fire.blocks;
      if (placeHeard.fires) {
        // caught: the biggest of those newly burning, heard for them all
        const caught = burning.filter((f) => !placeHeard.fires.has(f.id));
        if (caught.length) {
          const big = caught.reduce((a, f) => (area(f.box) > area(a.box) ? f : a)), oil = caught.reduce((s, f) => s + (f.oil || 0), 0);
          noiseAt("fire", top(big.box), undefined, 0, oil > 0 ? 1.6 : 1, { stage: "catch", size: caught.reduce((s, f) => s + area(f.box), 0), oil });
        }
        // put out (two at most a frame; burnt through: the place's)
        let outs = 0;
        for (const [id, was] of placeHeard.fires) {
          if (lit.has(id) || outs >= 2 || (b.level && b.level[id] >= Place.GONE)) continue;
          const p = top(was.box), doused = underWater([p[0], p[1] - 0.05, p[2]]);
          noiseAt("fire", p, 4, 0, 1, { stage: doused ? "hiss" : "out", size: area(was.box) });
          outs++;
        }
        // oil spilt
        let spilt = 0;
        const at = [0, 0, 0];
        for (const [id, f] of fire.blocks) {
          const more = (f.oil || 0) - (placeHeard.oil.get(id) || 0);
          if (more <= 20) continue;
          const o = 7 * id;
          if (!b.blocks || id >= b.count) continue;
          at[0] += ((b.blocks[o] + b.blocks[o + 3]) / 2000) * more;
          at[1] += (b.blocks[o + 4] / 1000) * more;
          at[2] += ((b.blocks[o + 2] + b.blocks[o + 5]) / 2000) * more;
          spilt += more;
        }
        if (spilt > 0) noiseAt("fire", at.map((v) => v / spilt), 4, 0, 1, { stage: "spill", oil: spilt });
      }
      placeHeard.fires = new Map(burning.map((f) => [f.id, { box: f.box }]));
      placeHeard.oil = new Map([...fire.blocks].map(([id, f]) => [id, f.oil || 0]));
    }
    // each fire held: burning blocks joined by nearness
    const groups = [];
    for (const f of burning) {
      const p = top(f.box), g = groups.find((x) => Math.hypot(x.pos[0] - p[0], x.pos[1] - p[1], x.pos[2] - p[2]) <= FIRE_JOIN);
      if (g) {
        g.facts.size += area(f.box);
        g.facts.oil += f.oil || 0;
        g.facts.heat = Math.max(g.facts.heat, f.heat || 0);
        if (f.id < g.id) { g.id = f.id; g.key = `blaze:${f.id}`; }
      } else groups.push({ id: f.id, key: `blaze:${f.id}`, pos: p, facts: { size: area(f.box), oil: f.oil || 0, heat: f.heat || 0 } });
    }
    // bodies aflame
    for (const id of bodyIds()) {
      const bits = Fire.aflame(fire, id), was = placeHeard.aflame.get(id) || 0, mid = bodyMiddle(id);
      let n = 0;
      for (let k = bits; k; k &= k - 1) n++;
      if (mid && bits && !was) noiseAt("fire", mid, undefined, id, 1, { stage: "catch", size: 0.12 * Math.max(1, n), body: true });
      if (mid && !bits && was) noiseAt("fire", mid, 4, id, 1, { stage: underWater(mid) ? "hiss" : "out", body: true });
      placeHeard.aflame.set(id, bits);
      if (mid && bits) groups.push({ key: `burn:${id}`, pos: mid, facts: { by: id, body: true, parts: n } });
    }
    keepNearest("blaze", "blaze", groups, FIRES_HELD);
    // the small flames: lit things and hot blades where they are drawn, a
    // thing held in a fire with E
    const flames = [], dtOf = (r) => Math.max(0.001, (now - r.at) / 1000), seen = new Set();
    for (const l of litDrawn) {
      const r = placeHeard.flames.get(l.id), speed = r ? Math.hypot(l.p[0] - r.p[0], l.p[1] - r.p[1], l.p[2] - r.p[2]) / dtOf(r) : 0;
      placeHeard.flames.set(l.id, { p: l.p.slice(), at: now });
      seen.add(l.id);
      flames.push({ key: `flame:${l.id}`, pos: l.p, facts: { mode: l.lit ? "torch" : "hot", speed: Math.min(20, speed) } });
    }
    for (const id of placeHeard.flames.keys()) if (!seen.has(id)) placeHeard.flames.delete(id);
    if (holdE.key && String(holdE.key).startsWith("light:") && holdE.t > 0 && !holdE.fired && input.held.has("KeyE")) {
      const at = handsOf(PLAYER);
      if (at) flames.push({ key: "flame:kindle", pos: at, facts: { by: PLAYER, mode: "kindle" } });
    }
    keepNearest("flame", "flame", flames, FLAMES_HELD);
  }
  // The mechanisms: each moving held (`works`) by its kind, matter, mass
  // and speed (its pose's rate now: at its rim, or along its slide); a
  // mechanism moving by its own motion (not one driven by another: the
  // mill's gears go with its wheel) starting or stopping is a noise (a
  // lever's near, a heavy one's far). The ring's portcullis gates (the
  // ladder's) are mechanisms (slides) and sound as one.
  const MECH_RATE_MS = 20, MECH_MOST = 20; // ms its rate is read over; m/s at most (a row's jump)
  function mechSoundFrame(now) {
    const b = Place.current();
    if (!mech || !b || mech.b !== b) return;
    const mechs = b.plan.mechs, fresh = placeHeard.mech !== mech;
    if (fresh) {
      placeHeard.mech = mech;
      placeHeard.matter = mechs.map((d, i) => blocksMatter(b, b.mechBlocks[i]));
      placeHeard.moving = mechs.map((d, i) => Mech.moving(mech, i, now));
      placeHeard.last = mechs.map(() => 0);
    }
    const list = [];
    mechs.forEach((d, i) => {
      if (b.mechLoose[i]) return;
      const m = placeHeard.matter[i], rootI = Mech.root(b, i), row = Mech.rowOf(mech, rootI);
      const rate = (Mech.pose(mech, i, now) - Mech.pose(mech, i, now - MECH_RATE_MS)) / (MECH_RATE_MS / 1000);
      const reach = (mech.radius[i] || 1000) / 1000;
      let speed = d.kind === "slide" ? rate / 1000 : (rate / 1000) * reach;
      speed = Math.max(-MECH_MOST, Math.min(MECH_MOST, speed));
      const moving = Mech.moving(mech, i, now), mid = mech.middle[i];
      const pos = [mid[0] / 1000, mid[1] / 1000 + (d.kind === "slide" ? Mech.pose(mech, i, now) / 1000 : 0), mid[2] / 1000];
      const facts = { motion: d.kind, material: m.material, mass: m.mass, speed: d.kind === "swing" ? speed : Math.abs(speed), hung: m.hung,
        fall: row.mode === Mech.FALL, water: d.driver === "water", driven: Number.isInteger(d.driver), size: d.kind === "slide" ? undefined : reach };
      if (moving !== placeHeard.moving[i]) {
        placeHeard.moving[i] = moving;
        // (its own motion only; a swing dying away is not a stop)
        if (rootI === i && !(d.kind === "swing" && !moving)) {
          const light = m.mass < 60, loud = !moving && placeHeard.last[i] > 2 ? 1.5 : 1;
          noiseAt("mech", pos, light ? 4 : undefined, 0, loud, { ...facts, stage: moving ? "start" : "stop", speed: moving ? Math.abs(speed) : placeHeard.last[i] });
        }
      }
      if (moving) {
        placeHeard.last[i] = Math.abs(speed);
        list.push({ key: `works:${i}`, pos, facts });
      }
    });
    keepNearest("works", "works", list, WORKS_HELD);
  }
  // The place's pieces falling (fallingFrame's): a large one held rushing
  // down (`rush`) until it lands.
  const RUSH_KG = 300, RUSH_FROM = 1;
  function rushFrame(now) {
    const list = [];
    if (serverPlace && Place.current() === serverPlace) for (const f of fallingPieces) {
      if (!f.matter) f.matter = blocksMatter(serverPlace, f.ids);
      if (f.matter.mass < RUSH_KG || f.from < RUSH_FROM || !f.matter.mid) continue;
      const t = Math.max(0, now - f.t0) / 1000, mid = f.matter.mid;
      list.push({ key: `rush:${f.key}`, pos: [mid[0], mid[1] + f.lift, mid[2]], facts: { mass: f.matter.mass, speed: Move.C.sv_gravity * t, material: f.matter.material } });
    }
    keepNearest("rush", "rush", list, RUSH_HELD);
  }
  // The place's changes heard (placeChanged's, a fight's, as they come):
  // blocks cracked further or broken, by their matter (the two biggest
  // matters a change), a burnt one crumbling.
  function breaksHeard(changes) {
    const b = serverPlace, byMat = new Map();
    for (const c of changes) {
      if (!(c.level > c.was.level)) continue;
      const row = Place.material(b, c.id), name = row ? (SoundEvents.MATTER.includes(row.name) || SoundEvents.MATERIALS.includes(row.name) ? row.name : row.cls) : "stone";
      const burnt = c.level >= Place.GONE && !!placeHeard.fires && placeHeard.fires.has(c.id);
      const key = `${name}${burnt ? ":burnt" : ""}`, g = byMat.get(key) || { name, burnt, n: 0, level: 0, at: [0, 0, 0] };
      const o = 7 * c.id;
      g.at[0] += (b.blocks[o] + b.blocks[o + 3]) / 2000;
      g.at[1] += (b.blocks[o + 1] + b.blocks[o + 4]) / 2000;
      g.at[2] += (b.blocks[o + 2] + b.blocks[o + 5]) / 2000;
      g.n++;
      g.level = Math.max(g.level, c.level);
      byMat.set(key, g);
    }
    [...byMat.values()].sort((a, b2) => b2.n - a.n).slice(0, 2).forEach((g) => {
      noiseAt("break", g.at.map((v) => v / g.n), undefined, 0, 1, { material: g.name, blocks: g.n, level: g.level, burnt: g.burnt });
    });
  }
  // Piece `f` of the place landed: its matter heard landing by its mass
  // and drop (into water, a splash), louder for more.
  function rubbleHeard(f) {
    const m = f.matter || blocksMatter(serverPlace, f.ids);
    if (!m.mid || !(m.mass > 1)) return;
    const lv = waterLevelAt(m.mid[0], m.mid[2]), wet = lv !== null && lv > m.mid[1];
    noiseAt(wet ? "splash" : "rubble", [m.mid[0], wet ? lv : m.mid[1], m.mid[2]], undefined, 0, Math.min(2, 0.6 + Math.sqrt(m.mass / 2000)),
      wet ? { mass: m.mass, speed: Math.sqrt(2 * Move.C.sv_gravity * Math.max(0.1, f.from)), what: "matter" } : { material: m.material, mass: m.mass, blocks: f.ids.size, drop: f.from });
  }

  // ---- the sound project, extra layers ----
  // Sound only (Sound.play, never noiseAt: the clone's ears and the
  // outlines get what they always did): drips after a deep cut and a lodged
  // blade's drag as it comes out; cloth rustling with fast moves and a
  // weapon's tip scraping stone; the player's own heartbeat and a duller,
  // closer mix as it is hurt or winded; the pleading clone's whimpers and
  // either body's laboured breathing. Run each frame from plain state
  // (`layers`), nothing when muted or before audio is unlocked; R clears
  // it all (layersReset), a reborn clone its own (layersForget).
  const RUSTLE_GAP_MS = 300; // per body, at most one rustle this often
  const TURN_RUSTLE = 5; // rad/s: a turn crossing this rate rustles (once, as it crosses)
  const SCRAPE_GAP_MS = 110; // per hand, at most one scrape this often
  const LODGED_MAX_MS = 2500; // a lodged blade not seen to come out by then is forgotten, silently
  const DRIP_FALLBACK_MS = 450; // a deep cut's run with no real drop landed by then ticks under the wound itself
  const DRIP_SPREAD = 0.25; // m: how far from under the wound those ticks fall
  // A drop of blood landed (Blood's landing `l`): a tick, while a run
  // after a deep cut lets one through (SoundEvents.bleedTick).
  function dripLanded(l, now) {
    if (!l || !l.point || (l.kind !== "floor" && l.kind !== "wall") || !(layers.bleed.until > now)) return;
    const size = SoundEvents.bleedTick(layers.bleed, now);
    // (weather, slice 7) a drop into a pool on the grid plips
    const pool = l.kind === "floor" && grid && !!Grid.waterAt(grid, l.point[0], l.point[1], l.point[2]);
    if (size > 0) Sound.play(SoundEvents.describe("drip", l.point, 0, now, { size, surface: l.kind, fluid: layers.bleed.fluid, pool }), listenerView);
  }
  // (weather, slice 7) a step's pool: the grid's liquid not water under
  // the foot at p, and its depth (SoundEvents' step `pool`, `poolDepth`)
  const POOL_NAMES = [null, "blood", "ooze", "vomit", "oil"];
  function poolFacts(p) {
    const w = p && grid ? Grid.waterAt(grid, p[0], p[1], p[2]) : null;
    return w && w.kind && w.share >= 0.3 ? { pool: POOL_NAMES[w.kind], poolDepth: Math.max(0, w.top - w.floor) } : {};
  }
  // ---- (the sound pass, slice 6) the ladder, handling, the sweep ----
  // The ring's bell and the bouts, from its gates (the same rows ladderStep
  // reads): your gate lowering after a win is the bell struck (E at it);
  // the opponent's gate shutting with it inside, the bout's start (two
  // strokes); your gate rising after a win, the reprieve (one soft stroke,
  // and your body re-forming). The gates' own grinding is the mechanisms'
  // (slice 5). Not on a connect's first frame.
  const ladderHeard = { s: null, n: null };
  const bellAt = () => { const a = Place.anchor(Place.current(), "bell"); return a ? [a.pos[0], a.pos[1] + 0.3, a.pos[2]] : null; }; // (its anchor is where it hangs)
  function ladderSoundFrame() {
    if (!inRing()) { ladderHeard.s = ladderHeard.n = null; return; }
    const sign = (r) => (r ? Math.sign(r.rate || 0) : 0);
    const s = sign(gateRow("gate-s")), n = sign(gateRow("gate-n")), ended = ladderEnded(), at = bellAt();
    if (at && ladderHeard.s !== null && s !== ladderHeard.s && ended) {
      if (s < 0) noiseAt("bell", at, undefined, PLAYER, 1, { stage: "ring" });
      else if (s > 0) {
        noiseAt("bell", at, undefined, 0, 1, { stage: "reprieve" });
        const mid = bodyMiddle(PLAYER);
        if (mid) noiseAt("terminal", mid, 3, PLAYER, 1, { stage: "reform", points: 0, creature: speakerOfBody(PLAYER).creature });
      }
    }
    if (at && ladderHeard.n !== null && n < 0 && ladderHeard.n >= 0 && !ended && ladder.state === 0) noiseAt("bell", at, undefined, 0, 1, { stage: "start" });
    ladderHeard.s = s;
    ladderHeard.n = n;
  }
  // The terminal's stone (its top, where the works are), and what its bank
  // did: points banked (a win's) or spent (Done: the body re-forms at once).
  // Not the first bank a connect hears.
  let bankKnown = false;
  const terminalAt = () => { const b = Place.current(), a = b && (Place.anchor(b, "terminal-top") || Place.anchor(b, "terminal")); return a ? [a.pos[0], a.pos[1] + 0.1, a.pos[2]] : null; };
  function bankHeard(was, bank) {
    const first = !bankKnown;
    bankKnown = true;
    if (first || !Number.isFinite(was) || !Number.isFinite(bank) || was === bank) return;
    const at = terminalAt(), n = Math.abs(bank - was);
    if (at) noiseAt("terminal", at, undefined, PLAYER, 1, { stage: bank > was ? "bank" : "spend", points: n });
    const mid = bodyMiddle(PLAYER);
    if (bank < was && mid) noiseAt("terminal", mid, 3, PLAYER, 1, { stage: "reform", points: n, creature: speakerOfBody(PLAYER).creature });
  }
  // Armour put on at once (the stand's E, the clone dressing) and a stand
  // given a piece back (its refill), from the floor frame; a piece put on
  // by its straps ends in their buckle (the held `handle`), not here. Not
  // a connect's first frame, nor a body made anew (more than three at once).
  const SUIT_OF = (n) => (n >= 3 ? "plate" : n === 2 ? "mail" : n === 1 ? "cloth" : null);
  let floorKnown = false;
  const strapSeen = new Map(); // body → when its strap was last held (ms)
  function armourHeard(was, now, standWas, stand) {
    const first = !floorKnown;
    floorKnown = true;
    if (first) return;
    const t = performance.now();
    for (const [id, list] of now) {
      const had = new Set((was.get(id) || []).map((a) => a.piece)), added = (list || []).filter((a) => !had.has(a.piece));
      if (!added.length || added.length > 3 || t - (strapSeen.get(id) ?? -Infinity) < 1500) continue;
      const at = bodyMiddle(id);
      if (at) noiseAt("gear", at, undefined, id, 1, { stage: "don", suit: SUIT_OF(added[0].suit) });
    }
    for (const [body, list] of stand) {
      const had = new Set((standWas.get(body) || []).map((x) => x.item)), added = (list || []).filter((x) => !had.has(x.item));
      if (!added.length || added.length > 3) continue;
      const mid = standMiddles.get(body) && standMiddles.get(body).get(added[0].piece);
      if (mid) noiseAt("gear", mid, undefined, 0, 1, { stage: "refill", suit: SUIT_OF(added[0].suit) });
    }
  }
  // A mechanism's part meeting a body (Mech.step's `caught`, sent to the
  // server, which judges the harm): a swing's weight passing fast enough to
  // strike (the server's `mech.swing_hit_mm_s`, about 1.2 m/s) or a part let
  // fall, heard as matter crushing a body, once a pass. A slow press or a
  // grind is the body's own blow sounds, if any.
  const CAUGHT_GAP_MS = 600, SWING_HIT = 1.2;
  const caughtLast = new Map(); // mech:body → ms
  function caughtHeard(c, p, now) {
    if (c.what !== 0 || !placeHeard || !placeHeard.matter || !p) return;
    const b = Place.current(), d = b && b.plan.mechs[c.mech], m = placeHeard.matter[c.mech];
    if (!d || !m) return;
    const row = Mech.rowOf(mech, Mech.root(b, c.mech)), fall = !!row && row.mode === Mech.FALL, sp = placeHeard.last[c.mech] || 0;
    if (!(fall || (d.kind === "swing" && sp > SWING_HIT))) return;
    const key = `${c.mech}:${c.body}`;
    if (now - (caughtLast.get(key) ?? -Infinity) < CAUGHT_GAP_MS) return;
    caughtLast.set(key, now);
    noiseAt("crush", [p[0], p[1] + 1, p[2]], undefined, 0, 1, { blocks: b.mechBlocks[c.mech].length, drop: fall ? 2 : (sp * sp) / 19.6, material: m.material, creature: speakerOfBody(c.body).creature });
  }
  // The pack's own handling the doll's lines ask for: a reach into it or
  // out of it (REACH_MS), a pack put on or off (WEAR_MS), held while it
  // takes. (The clone does not use the pack.)
  const PACK_REACH_MS = 1500, PACK_WEAR_MS = 2000;
  const packHandling = new Map(); // body → { mode, since, ms }
  function packLineHeard(line, now) {
    let m;
    if (/^(un)?pack 1 /.test(line)) packHandling.set(PLAYER, { mode: "rummage", since: now, ms: PACK_REACH_MS });
    else if ((m = /^gear 1 (\d+)/.exec(line)) && pieces.pieces.get(Number(m[1])) && isPackItem(pieces.pieces.get(Number(m[1])).item)) packHandling.set(PLAYER, { mode: "buckle", since: now, ms: PACK_WEAR_MS });
    else if (new RegExp(`^unhang 1 ${PACK_SPOT} `).test(line)) packHandling.set(PLAYER, { mode: "buckle", since: now, ms: PACK_WEAR_MS });
  }
  // Each frame: a swing held charging, armour strapped, a pack buckled or
  // reached into, a plate pried, a lung that does not fill (held); a guard
  // raised or lowered, a pack or a quiver put on or off, a crouch, a jump's
  // take-off, a retch, both bodies by the same code; the ladder's bell.
  const swept = new Map(); // body → what was seen last frame
  let sweptAim = false;
  function sweepFrame(now) {
    ladderSoundFrame();
    for (const f of fighters()) {
      const id = f.id, rec = mortals.get(id), alive = sets.has(id) && !!rec && !rec.pose.dead && !deathVoiced.has(id);
      const who = speakerOfBody(id), hands = handsOf(id), mid = bodyMiddle(id);
      // a swing held, charging
      const s = f.swing, charging = alive && !!s && !!s.held && Attack.phase(s, now).stage === "hold";
      const it = charging ? itemSound(s.weapon) : null;
      heldSound(`charge:${id}`, "charge", charging ? hands : null, charging ? { by: id, share: Attack.charge(s, now), weight: it.weight, material: it.material, speaker: id === PLAYER ? "player" : "clone", ...who } : null, { kind: "charge" });
      // armour strapped
      const st = id === PLAYER ? strapState : cb.strap;
      let strap = null;
      if (alive && st.since !== null) {
        const off = st.what === Doll.STRIP, nHands = id === PLAYER ? (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0) : (cb.f.grasp.left ? 1 : 0) + (cb.f.grasp.right ? 1 : 0);
        const worn = (armourBy.get(id) || []).find((a) => a.piece === st.target), lying = off ? null : pieces.pieces.get(st.target);
        const piece = off ? st.target : id === PLAYER && strapAsk ? strapAsk.piece : undefined;
        const suit = off ? (worn ? SUIT_OF(worn.suit) : null) : lying ? SUIT_OF(Doll.SUITS.indexOf(lying.item)) : null;
        strap = { by: id, mode: "strap", off, suit, share: Math.min(1, (now - st.since) / Math.max(1, Doll.strapMs(tuningValues, Math.max(1, nHands), piece))) };
        strapSeen.set(id, now);
      }
      heldSound(`handle:strap:${id}`, "handle", strap ? hands : null, strap, { kind: "handle" });
      // the pack's buckles, a reach into it
      const ph = packHandling.get(id);
      if (ph && (now - ph.since > ph.ms || !alive)) packHandling.delete(id);
      const pk = packHandling.get(id);
      heldSound(`handle:pack:${id}`, "handle", pk ? hands : null, pk ? { by: id, mode: pk.mode, share: Math.min(1, (now - pk.since) / pk.ms) } : null, { kind: "handle" });
      // a lung that does not fill
      const wheezing = alive && Organs.breathless(organsState, id) && who.creature !== "skeleton" && who.creature !== "automaton";
      heldSound(`wheeze:${id}`, "wheeze", wheezing ? hands : null, wheezing ? { by: id, speaker: id === PLAYER ? "player" : "clone", ...who } : null, { kind: "wheeze" });
      // the moments
      const g = id === PLAYER ? playerGuard : cb.guard, crouched = (id === PLAYER ? playerCrouch : cb.crouch).drop > 0;
      const air = id === PLAYER ? !player.ground && !player.swim : !!cb.walker.air, vy = id === PLAYER ? player.v[1] : cb.walker.vy;
      const seen = { guard: !!(g && g.up), pack: wornPack(id) !== null, quiver: wornQuiver(id) !== null, crouched, air, retch: retchingNow(id, now) };
      const was = swept.get(id);
      swept.set(id, seen);
      if (!was || !alive || !mid) continue;
      if (seen.guard !== was.guard && hands) {
        const h = holds && (holds.get(`${id}:0`) || holds.get(`${id}:1`)), its = itemSound(h && h.weapon);
        noiseAt("gear", hands, 1.5, id, 1, { stage: seen.guard ? "guard-up" : "guard-down", material: its.material, shield: its.shield, weight: its.weight, armour: armourKind(id) });
      }
      if (seen.pack !== was.pack) noiseAt("gear", mid, 2.5, id, 1, { stage: seen.pack ? "pack-on" : "pack-off" });
      if (seen.quiver !== was.quiver) noiseAt("gear", mid, 2.5, id, 1, { stage: seen.quiver ? "quiver-on" : "quiver-off" });
      if (seen.crouched !== was.crouched && !Down.lying(downOf(id))) noiseAt("crouch", mid, undefined, id, 1, { up: !seen.crouched, ...bodyLoad(id), creature: who.creature });
      if (seen.air && !was.air && vy > 1.5) {
        const p = id === PLAYER ? player.p : cb.state.pos;
        noiseAt("jump", [p[0], p[1] + 0.05, p[2]], undefined, id, 1, { speed: vy, ...bodyLoad(id), creature: who.creature });
      }
      if (seen.retch && !was.retch) noiseAt("retch", hands || mid, undefined, id, 1, { speaker: id === PLAYER ? "player" : "clone", ...who });
    }
    // a bow or a gun raised to the eye (the player's F; the clone's draw and
    // its gun's shot are heard as they are)
    const aiming = aimWanted();
    if (aiming && !sweptAim && handsOf(PLAYER)) noiseAt("gear", handsOf(PLAYER), 1.5, PLAYER, 1, { stage: "aim" });
    sweptAim = aiming;
    // a plate pried off the automaton
    const prying = pryState.since !== null && sets.has(CLONE), pmid = prying ? bodyMiddle(CLONE) : null;
    const pryHands = (fp.grasp.left ? 1 : 0) + (fp.grasp.right ? 1 : 0);
    heldSound("pry:1", "pry", pmid, pmid ? { by: PLAYER, share: Pry.progress(pryState, now, Pry.ms(tuningValues, Math.max(1, pryHands), false)) ?? 0 } : null, { kind: "pry" });
  }
  function layersFrame(now, frameMs, playerState) {
    // (the sound pass, slice 1) the listener's place: its echo and its bed
    try {
      Sound.setPlace(SoundEvents.acousticOf(Place.current(), SoundEvents.listenerAt(listenerView)));
    } catch {
      // (never stops the game)
    }
    try {
      rangedFrame(now); // (the sound pass, slice 2: draws, wind-ups, flights held)
      flailSoundFrame(now); // (slice 3: a flail's rattle and whirr)
      bodiesFrame(now); // (slice 4: bodies' frames, wraps, moves on the ground, falls heard)
      placeSoundFrame(now); // (slice 5: water, ice, fire, the mechanisms, falling matter)
      sweepFrame(now); // (slice 6: the bell, charging, handling, the guard, crouching, jumping, retching, wheezing)
    } catch {
      // (never stops the game)
    }
    if (!Sound.ready() || Sound.muted()) {
      layers.tips.clear(); // (no scrape from a tip seen before the silence)
      return;
    }
    try {
      dripsDue(now);
      lodgedDue(now);
      for (const f of fighters()) moving(f, now, frameMs);
      ownBody(now, frameMs, playerState);
      voicesDue(now);
    } catch {
      // (a sound layer never stops the game)
    }
  }
  function dripsDue(now) {
    const b = layers.bleed;
    if (!(b.until > now) || !b.pos) return;
    if (!b.fake && !(b.heard === 0 && now - b.from > DRIP_FALLBACK_MS)) return;
    b.fake = true;
    const size = SoundEvents.bleedTick(b, now);
    if (size > 0) Sound.play(SoundEvents.describe("drip", [b.pos[0] + (Math.random() * 2 - 1) * DRIP_SPREAD, 0, b.pos[2] + (Math.random() * 2 - 1) * DRIP_SPREAD], 0, now, { size, surface: "floor", fluid: b.fluid }), listenerView);
  }
  // A lodged blade comes out as its swing recovers, ends or is dropped.
  function lodgedDue(now) {
    for (const [by, r] of layers.lodged) {
      const f = fighters().find((x) => x.id === by);
      const out = !f || f.swing !== r.swing || (f.swing && Attack.phase(f.swing, now).stage === "recover");
      if (!out && now - r.t <= LODGED_MAX_MS) continue;
      layers.lodged.delete(by);
      if (out) Sound.play(SoundEvents.describe("withdraw", r.pos, by, now, { depth: r.depth, material: r.material, bone: r.bone }), listenerView);
    }
  }
  // Fighter `f`'s rustles (a dash begun, a posture changing, a swing's
  // recovery begun, a quick turn) and its held weapons' scrapes.
  function moving(f, now, frameMs) {
    const id = f.id, bones = f.bones, rec = mortals.get(id);
    if (!bones || (rec && rec.pose.dead) || torsoBone < 0) {
      layers.was.delete(id);
      return;
    }
    const pose = id === PLAYER ? playerPose : cb.pose;
    const now1 = {
      yaw: pose.yaw, posture: pose.posture ? pose.posture.to : null,
      dash: id === PLAYER ? !!player.boost : !!cb.state.dash,
      stage: f.swing ? Attack.phase(f.swing, now).stage : null,
    };
    const was = layers.was.get(id);
    layers.was.set(id, now1);
    if (was) {
      const rate = SoundEvents.turnRate(was.yaw, now1.yaw, frameMs), wasRate = was.rate || 0;
      now1.rate = rate;
      const cause = now1.dash && !was.dash ? ["dash", 0.8]
        : now1.posture !== was.posture ? ["posture", 0.7]
          : now1.stage === "recover" && was.stage !== "recover" ? ["recover", 0.45]
            : rate >= TURN_RUSTLE && wasRate < TURN_RUSTLE ? ["turn", Math.min(1, rate / 12)] : null;
      if (cause && SoundEvents.due(layers.last, `rustle:${id}`, now, RUSTLE_GAP_MS)) {
        Sound.play(SoundEvents.describe("rustle", [bones[16 * torsoBone + 12], bones[16 * torsoBone + 13], bones[16 * torsoBone + 14]], id, now, { cause: cause[0], strength: cause[1] }), listenerView);
      }
    }
    if (!arms || !rig) return;
    for (const w of Bout.wielded(arms, holds, id)) {
      if (Attack.style(w.row) === "fists" || w.row.plate) continue;
      const { tip } = Attack.blade(rig, bones, w.row, w.hand), key = `${id}:${w.hand}`, prev = layers.tips.get(key);
      if (!tip) continue;
      layers.tips.set(key, { tip: tip.slice(), t: now, weapon: w.weapon });
      if (!prev || prev.weapon !== w.weapon) continue;
      const sc = SoundEvents.scrapeOf(tip, prev.tip, now - prev.t, Place.current());
      if (!sc || !SoundEvents.due(layers.last, `scrape:${key}`, now, SCRAPE_GAP_MS)) continue;
      const part = SoundEvents.strikingPart(w.row);
      Sound.play(SoundEvents.describe("scrape", tip, id, now, { material: part && part.material, speed: sc.speed, surface: sc.surface, weight: gramsOf(w.weapon) }), listenerView);
    }
  }
  // The player's own body: its strain (SoundEvents.strainOf: the share of
  // its voxels gone against the most seen, its capabilities lost, its
  // wind), eased; the mix closed by it (and further out cold or dead); its
  // heartbeat by it, never once dead. Heard centred: it is the listener's.
  const UNDER_MUFFLE = 0.85; // (slice 6: how closed the mix is with the listener's head under water)
  function ownBody(now, frameMs, playerState) {
    const set = sets.get(PLAYER), n = set ? set.voxels.size : 0;
    layers.peak = Math.max(layers.peak, n);
    const other = sets.get(CLONE);
    if (other) layers.peaks.set(CLONE, Math.max(layers.peaks.get(CLONE) || 0, other.voxels.size));
    const lost = layers.peak > 0 ? 1 - n / layers.peak : 0;
    const target = playerState === "dead" ? 0 : SoundEvents.strainOf({ lost, caps: Number.isInteger(playerCaps) ? playerCaps : null, strength: windStrength(PLAYER, now), pain: Pain.strain(painState, PLAYER, now, bloodOf.get(PLAYER) ? bloodOf.get(PLAYER).pm : undefined, painKnobs()) });
    layers.strain = SoundEvents.ease(layers.strain, target, frameMs);
    // (slice 6: the listener's own ears under water: the world closed, dull)
    const ears = SoundEvents.listenerAt(listenerView), drowned = !!ears && underWater(ears) ? UNDER_MUFFLE : 0;
    Sound.setMuffle(Math.max(SoundEvents.muffleOf(layers.strain, playerState), drowned));
    if (playerState === "dead") {
      layers.heart.nextAt = 0;
      return;
    }
    const bpm = SoundEvents.heartDue(layers.heart, layers.strain, now);
    if (bpm) Sound.play(SoundEvents.describe("heartbeat", [0, 0, 0], PLAYER, now, { strain: layers.strain, bpm }), null);
  }
  // The pleading clone's whimpers; either body's laboured breathing.
  function voicesDue(now) {
    const crec = mortals.get(CLONE);
    const alive = sets.has(CLONE) && cb.deadAt === null && !deathVoiced.has(CLONE) && !(crec && crec.pose.dead);
    const g = SoundEvents.pleadDue(layers.plead, Math.max(cb.cower.plead || 0, cb.cower.cower || 0), alive, now);
    if (g) speak(CLONE, { gesture: g, intensity: Math.max(cb.cower.plead || 0, cb.cower.cower || 0) }, now);
    for (const id of bodyIds()) {
      const w = windOf(id), pose = id === PLAYER ? playerPose : npcs.get(id).pose, rec = mortals.get(id);
      const br = layers.breathing.get(id) || layers.breathing.set(id, SoundEvents.breathing()).get(id);
      if (!pose.breath || !w || !w.breath || (rec && rec.pose.dead) || (npcs.has(id) && !alive)) {
        br.phase = null;
        continue;
      }
      const r = SoundEvents.breathingDue(br, pose.breath.phase, w.breath.effort, Wind.gasping(w, now), now);
      if (r) speak(id, { gesture: "pant", intensity: r.intensity, inhale: r.inhale, breathy: 1 }, now);
    }
  }
  function layersReset() {
    Object.assign(layers, { bleed: SoundEvents.bleed(), strain: 0, heart: SoundEvents.heart(), plead: SoundEvents.plead() });
    for (const k of ["lodged", "last", "was", "tips", "breathing", "shapes"]) layers[k].clear();
    fallsHeard.clear();
    downsHeard.clear();
    for (const key of [...rangedHeld.keys()]) if (/^(frame|wrap|swim|skid|charge|handle|wheeze|pry):/.test(key)) heldSound(key, null, null, null); // (slice 5: swim, skid) (slice 6: charge, handle, wheeze, pry)
    swept.clear();
    packHandling.clear();
    Sound.setMuffle(0);
  }
  function layersForget(id) {
    layers.lodged.delete(id);
    layers.was.delete(id);
    layers.breathing.delete(id);
    for (const m of [layers.tips, layers.shapes, layers.last]) for (const k of [...m.keys()]) if (k.startsWith(`${id}:`) || k.endsWith(`:${id}`) || k.includes(`:${id}:`)) m.delete(k);
    if (id === CLONE) layers.plead = SoundEvents.plead();
    fallsHeard.delete(id);
    downsHeard.delete(id);
    for (const key of [`frame:${id}`, `wrap:${id}`, `swim:${id}`, `skid:${id}`, `charge:${id}`, `handle:strap:${id}`, `handle:pack:${id}`, `wheeze:${id}`]) heldSound(key, null, null, null); // (slice 6: charge, handle, wheeze)
    swept.delete(id);
  }

  // Stage 3E: the server stood a new clone up at `at` ({ pos, yaw }:
  // Respawn.place's) in place of the dead one (now a corpse among the
  // pieces): the clone's half of resetHere. The player is not touched.
  // (deathmatch, slice 4) On the bots' host, bot `id` made anew at `pos`
  // facing `yaw` (its `dm-respawn`): its npc reborn as the clone is (a
  // fresh mind, whole, standing there), its foe chosen again; not here yet,
  // kept for when it comes (addNpc).
  const botsDue = new Map();
  function botAnew(id, pos, yaw) {
    const n = npcs.get(id);
    if (!n) { botsDue.set(id, { pos, yaw }); return; }
    const was = cb;
    cb = n;
    try { cloneReborn({ pos, yaw }); } finally { cb = was; }
    // (deathmatch fix-ups: its stance said at once, as a page joining says
    // its own: the host's connection still holds the dead one's posture,
    // lying, and refuses what a standing body does until it hears another)
    n.state.sent = null; n.state.sentPosture = null;
    n.aim = Target.create();
    n.foe = null;
    n.hitSeen = n.hitAt;
  }
  // (deathmatch, slice 4: the npc driven now's, `cb`, the clone's in the duel)
  function cloneReborn(at) {
    if (cb.f.cut) finishCut(cb.f); // (what its last cut held is shown first)
    // (fix-ups 4.6: a cut begun before the spawn, a charge held over it,
    // holds nothing of the new clone: what it held is shown now, and the
    // new one's voxels, sent as changes, are not kept for its blade)
    const remade = Bout.remade(running(), cb.id);
    applyHeld(remade.changes);
    for (const id of remade.freed) Pieces.release(pieces, id);
    cb.f.swing = cb.f.early = cb.f.order = null;
    stuckBy.delete(cb.id); cb.shy = null; // (slice 5)
    cb.f.give = null;
    cb.f.lastSwing = null;
    cb.flinch = null;
    clearCloneCaps(); // (whole: the server's caps confirm it)
    // (the dead one's wounds bleed no more from the new one, and held
    // frames from before the remake bring none of its wounds or breaks
    // back; its stains go with its corpse: Paint.moveBody)
    Blood.dropBody(blood, cb.id);
    Respawn.forgetHeld(waiting, cb.id);
    breaks = breaks.filter((b) => b.body !== cb.id);
    ribsShown();
    Rig.clearBreaks(cb.rec.brk);
    cb.rec.limpAt.fill(0); // (no limp or fall of the dead one's left in its pose)
    cb.rec.downAt = 0;
    limps.delete(cb.id); // (bodies, slice 1: the dead one's ragdoll is its corpse's now)
    downs.set(cb.id, Down.create()); // (slice 2: the new one stands)
    readSnaps.delete(cb.id); // (slice 4: the new one is told from now)
    downFell.delete(cb.id); downHit.delete(cb.id); downThrow.delete(cb.id); downLay.delete(cb.id);
    // (its feet and its fall tracker start afresh, as R's: else the dead
    // one's ground, a corpse on the tower or the gallery, is the top of a
    // first "fall" the new one is judged for where it stands)
    cb.fallState = Fall.create();
    liveTrackers.delete(cb.id); // (deathmatch fix-ups: its weapon's last place was the dead one's)
    cb.walker.vy = 0; cb.walker.air = false; cb.walker.swim = false; cb.walker.slide = null;
    cb.router = Nav.router(); cb.spot = { at: -Infinity, spot: null, kind: null, since: null };
    const cs = sets.get(cb.id);
    if (cs) cs.dirty = true;
    Clone.restore(cb.state, { pos: at.pos.map((v) => v * 1000), yaw: at.yaw * 1000, pitch: 0, roll: 0, posture: Clone.STANDING });
    cb.pose.yaw = cb.state.yaw;
    Motion.settle(cb.pose, 0);
    cb.deadAt = null;
    cb.mind = Mind.rested(performance.now(), mindKnobs, Math.random);
    cb.feet = Feet.create();
    cb.cower = Cower.create(Math.random() * 1000);
    cb.sensesPrime = true;
    cb.mindSwing = cb.take = null;
    cb.crouch = Crouch.create();
    cb.aimDrop = cb.pose.crouch = cb.dashDrop = 0;
    cb.dashOrder = undefined;
    Wind.reset(cb.wind);
    lungsOf.set(cb.id, 1000);
    layersForget(cb.id); // (the dead one's pleading, breath and lodged blade go with it)
    cb.paid = { dashes: cb.state.dashes, hops: 0 };
    cb.swingPaid = null;
    Guard.reset(cb.guard);
    cb.pose.guard = null;
  }

  // R, sent: the server's whole-body changes follow; nothing held is
  // wanted, and everything here goes back to the start.
  // ---- the readout (bodies, slice 4) ----
  const READ_SETTLE_MS = 1500; // a connect's frames are taken as they are for this long, not told
  // Body `id`'s state as the page shows it now (Readout.snap).
  function readoutSnap(id, now) {
    const rec = id === PLAYER ? playerRec : cb.rec, o = organsState.bodies.get(id);
    const pos = id === PLAYER ? player.p : cb.state.pos;
    const hand = (h) => { const x = holds && holds.get(`${id}:${h}`); return x && x.weapon ? x.weapon : null; };
    const st = stowed.get(id) || backs.get(id);
    return Readout.snap({
      caps: rec.caps ? rec.caps.caps : null,
      wounds: Array.from(blood.wounds.values(), (r) => r.w).filter((w) => w.body === id),
      breaks: breaks.filter((b) => b.body === id),
      retching: !!o && o.since !== null && o.every > 0,
      breathless: Organs.breathless(organsState, id),
      surge: Pain.surging(painState, id, now), crash: Pain.crashing(painState, id, now),
      bloodPm: bloodOf.get(id) ? bloodOf.get(id).pm : 1000, woozyPm: stageKnobs.woozy, faintPm: stageKnobs.faint,
      aflame: Fire.aflame(fire, id) !== 0,
      under: !!(pos && wetAt(pos, waterHow[id]).under),
      hands: [hand(0), hand(1)], stowed: st && st.weapon ? st.weapon : null, belted: (belts.get(id) || []).length, carried: (hung.get(id) || []).concat(pouches.get(id) || [], wornPack(id) !== null ? packs.get(wornPack(id)) || [] : []).map((r) => r.weapon), // (inventory, slice 1; slice 3: and the pack)
      posture: downOf(id).state,
      eyes: rec.caps ? [Sight.status(sightState, id, rec.caps.caps, 0, now), Sight.status(sightState, id, rec.caps.caps, 1, now)] : null,
    });
  }
  // Each body's changes since the last frame, told in its log.
  function readoutFrame(now) {
    for (const id of [PLAYER, CLONE]) {
      const next = readoutSnap(id, now), prev = readSnaps.get(id) || null;
      readSnaps.set(id, next);
      if (!capsKnown || now < readFrom) continue;
      for (const ev of Readout.changes(prev, next)) {
        if (id === CLONE && ev.kind === "died") cloneNamed = false;
        readoutEvent(id, ev, now);
      }
    }
    // (creatures 1b) a new opponent, named the first time you see it: "You
    // face an orc." (creatures 5: every kind, "You face a woman.")
    if (!cloneNamed && capsKnown && now >= readFrom && !deaths.has(CLONE) && cloneInSight(now)) {
      Readout.push(seenLog, Readout.seen({ kind: "met", a: Creature.a(kindOf(CLONE), formOf(CLONE)) }, formOf(CLONE)), now, readoutKnobs);
      cloneNamed = true;
    }
    // (the report closes with Escape or TAB, or any attack; slice 5: a
    // TAB that closes it opens no doll)
    if (Input.takeClose(input) && reportShown) {
      reportShown = null;
      Input.takeMenu(input); // (the Escape that closed it brings no menu)
      Sound.ui("close"); // (the sound pass, slice 6)
      Input.setTab(input, false);
    }
    if (input.down.size > 0) reportShown = null;
    dollFrame(now);
  }
  // Where the player's eyes are, and whether they see the world point `p`:
  // an eye that sees, `p` in its field (Senses.field's, the player's own,
  // from where it faces), nothing of the place between; and whether `p` is
  // behind (past a right angle from its front).
  function playerSight(p, now) {
    const head = playerPose.down ? 0.35 : 1.6, eye = [player.p[0], player.p[1] + head, player.p[2]];
    const blindness = { left: Sight.blind(sightState, PLAYER, playerCaps, 0, now, sight), right: Sight.blind(sightState, PLAYER, playerCaps, 1, now, sight) };
    const field = Senses.field(blindness, null);
    const b = Senses.bearing({ pos: player.p, yaw: bodyYaw() }, p);
    const inField = b >= 0 ? field.left > 0 && b <= field.left : field.right > 0 && -b <= field.right;
    // (L4: and enough of it shows through the dark and the air: Sight.seen)
    const clear = inField && !Place.segment(Place.current(), eye, p) && Sight.sees(seenShare(PLAYER, eye, p, blindness, now), sight);
    return { sees: clear, behind: Math.abs(b) > Math.PI / 2, eye };
  }
  // An event `ev` of body `id`'s: yours is felt; the clone's is told when
  // you see it (its chest or its feet in sight), else when you could hear
  // it, as heard, else not at all.
  function readoutEvent(id, ev, now) {
    if (!capsKnown || now < readFrom) return;
    if (id === PLAYER) {
      Readout.push(feltLog, Readout.felt(ev), now, readoutKnobs);
      return;
    }
    if (id !== CLONE) return;
    const at = cb.state.pos;
    const look = cloneSight(now);
    if (look.sees) {
      Readout.push(seenLog, Readout.seen(ev, formOf(CLONE), Creature.row(kindOf(CLONE))), now, readoutKnobs); // (creatures 5: in its kind's words)
      return;
    }
    const far = Math.hypot(at[0] - player.p[0], at[1] - player.p[1], at[2] - player.p[2]);
    if (far <= Readout.reach(ev)) Readout.push(seenLog, Readout.heard(ev, look.behind, formOf(CLONE), Creature.row(kindOf(CLONE))), now, readoutKnobs);
  }
  // Whether you see the clone now (its chest or its feet in sight), and
  // whether it is behind you (Readout's seen and heard).
  function cloneSight(now) {
    const at = cb.state.pos, chest = [at[0], at[1] + (cb.pose.down ? 0.3 : 1.2), at[2]], feet = [at[0], at[1] + 0.15, at[2]];
    const look = playerSight(chest, now);
    return { sees: look.sees || playerSight(feet, now).sees, behind: look.behind };
  }
  const cloneInSight = (now) => cloneSight(now).sees;
  // A strike's or a live contact's reply `msg` (its `reached` parts) by
  // body `by` with `weapon` and `contact`: a blow on each body it reached.
  function readoutBlows(msg, by, weapon, contact, now) {
    if (!msg || !msg.reached) return;
    for (const target of [PLAYER, CLONE]) {
      const parts = msg.reached.filter((r) => r.body === target).map((r) => r.part);
      if (parts.length) readoutEvent(target, Readout.blow({ target, by, weapon, contact, parts, own: by === PLAYER }), now);
    }
  }
  // The report to draw at `now` ({ columns, alpha }), or null: it fades
  // over its last second of `report.show_s`.
  function reportOf(now) {
    if (!reportShown) return null;
    const left = reportShown.at + readoutKnobs.show_s * 1000 - now;
    if (left <= 0) { reportShown = null; return null; }
    return { columns: reportShown.report.columns, alpha: Math.min(1, left / 1000) };
  }
  window.duelReport = () => lastFight; // (the last fight's report, for the console; slice 5's TAB page)

  // ---- the TAB paper doll (bodies, slice 5) ----
  // Opened and closed with input.tab (Doll.setOpen lets the pointer lock
  // go; Input asks it back as TAB closes it), and drawn from dollView at
  // most every DOLL_MS while open.
  const DOLL_MS = 50;
  function dollFrame(now) {
    if (doll.open !== input.tab) {
      Doll.setOpen(doll, input.tab);
      if (barUp) Bar.setShown(barDom, !input.tab); // (TAB has the same things, larger: the bar steps aside)
      Sound.ui(input.tab ? "open" : "close"); // (the sound pass, slice 6)
      dollDrawnAt = -Infinity;
      if (!input.tab) strapAsk = null; // (closed: a strap under way stops, strapFrame)
    }
    if (!doll.open || now - dollDrawnAt < DOLL_MS) return;
    dollDrawnAt = now;
    try {
      Doll.draw(doll, dollView(now), now);
    } catch (e) {
      logOnce("doll", e);
    }
  }
  // A thing's voxels for a picture (the bar's cards, TAB's tiles): its own
  // (its wear and stains) where it has them, else its kind's model.
  function thingCells(item, weapon) {
    const own = item !== null && item !== undefined ? itemModel(item) : null;
    if (own && own.cells.length) return own.cells;
    const worn = !weapon && item !== null && item !== undefined ? itemCells.get(item) : null; // (a worn piece's own voxels)
    return (worn || models.get(weapon) || { cells: [] }).cells;
  }
  // What the doll shows of the player now.
  function dollView(now) {
    const hand = (h) => { const x = holds && holds.get(`${PLAYER}:${h}`); return x && x.weapon ? { item: x.item, weapon: x.weapon } : null; };
    const bow = Bow.carried(holds, stowed, arms, PLAYER, backs);
    const feet = [];
    for (const piece of Pieces.list(pieces)) {
      if (piece.kind !== Pieces.ITEM || piece.placed === false) continue;
      const item = floorItem.get(piece.id), at = piece.sim ? piece.sim.c : piece.at;
      // (inventory, slice 2: a quiver lying, put on from here)
      // (slice 3: and a pack)
      // (slice 4: and a weapon lying, taken up from here: looting)
      const isQuiver = piece.item === QUIVER_ITEM, isPack = isPackItem(piece.item), isParcel = piece.item === PARCEL_ITEM;
      const isWeapon = item !== undefined && !shedBy.has(item) && !!(arms && arms.weapons[piece.item]);
      if (item === undefined || piece.item === "debris" || !at) continue; // (loot: every lying thing)
      if (Math.hypot(at[0] - player.p[0], at[2] - player.p[2]) > Rack.ITEM_REACH) continue;
      feet.push(isWeapon ? { id: piece.id, weapon: piece.item } : isPack ? { id: piece.id, pack: piece.item } : isParcel || !(shedBy.has(item) || isQuiver) ? { id: piece.id, stash: piece.item } : isQuiver ? { id: piece.id, quiver: true } : { id: piece.id, piece: shedBy.get(item), suit: Math.max(0, Doll.SUITS.indexOf(piece.item)) });
    }
    const caps = playerRec.caps;
    const busy = strapState.since !== null ? (strapState.what === Doll.STRIP ? "Taking armour off…" : "Putting armour on…")
      : wrapState.since !== null ? "Wrapping a wound…" : pullState.since !== null ? "Pulling an arrow…" : null;
    return {
      figures: bodyFigures.get(PLAYER),
      form: formOf(PLAYER), // (creatures 1a: "a woman, ..." on TAB)
      snap: readoutSnap(PLAYER, now),
      gasping: !!(playerWind && playerWind.capacity > 0 && playerWind.wind / playerWind.capacity < 0.25),
      cold: coldOf(PLAYER, now), // (weather, slice 6: its words and chilled hands and feet)
      oiled: false,
      wounds: woundList().filter((w) => w.body === PLAYER),
      breaks: breaks.filter((b) => b.body === PLAYER),
      arrows: Lodged.inBody(arrowsBy, PLAYER),
      parts: caps ? caps.parts : null, caps: caps ? caps.caps : null,
      numb: caps ? caps.numb | 0 : 0, cut: caps ? caps.cut | 0 : 0, // (cords)
      grasp: { left: fp.grasp.left, right: fp.grasp.right },
      holds: [hand(0), hand(1)],
      stowed: stowed.get(PLAYER) || null, back: backs.get(PLAYER) || null,
      belt: belts.get(PLAYER) || [],
      hung: hung.get(PLAYER) || [], pouches: pouches.get(PLAYER) || [], // (inventory, slice 1)
      // (inventory, slice 2: the quiver it wears or its bow's, and the fistful)
      quiver: (quiverOf(PLAYER, bow) !== null ? Bow.quiver(arrowsBy, quiverOf(PLAYER, bow)).length : 0) + Bow.carriedBy(arrowsBy, PLAYER).length,
      wornQuiver: wornQuiver(PLAYER) !== null,
      // (inventory, slice 3)
      wornPack: wornPack(PLAYER) !== null,
      pack: wornPack(PLAYER) !== null ? packs.get(wornPack(PLAYER)) || [] : [],
      // (inventory, the carried slots)
      carried: carried.get(PLAYER) || [],
      packKind: ((hung.get(PLAYER) || []).find((r) => r.spot === PACK_SPOT) || {}).weapon || null,
      load: loadWords(PLAYER),
      armour: armourBy.get(PLAYER) || [],
      feet,
      busy,
      set: sets.get(PLAYER), shell: shells.get(PLAYER), origins, look: groomLook(groomed.get(PLAYER), kindLook(PLAYER, Voxels.look(bodyFigures.get(PLAYER)))), setKey: `${dollSetVer}:${kindOf(PLAYER)}`, // (creatures 5: in its kind's palette, as the third-person view, drawn again when its kind changes)
      lastFight,
    };
  }
  // A drag on the doll's screen let go (Doll.act): its lines queued (a
  // draw then a put waits out the draw), a strap begun, or a refusal said.
  function dollDrop(from, to) {
    const now = performance.now();
    const r = Doll.act(from, to, dollView(now), stowMs);
    if (!r) { Sound.ui("place"); return; } // (the sound pass, slice 6: the interface's own: put back)
    if (r.refuse) { doll.msg = r.refuse; Sound.ui("refuse"); return; }
    doll.msg = null;
    Sound.ui("place");
    for (const l of r.lines) dollQueue.push({ line: l.line, at: now + l.after });
    if (r.strap) strapAsk = r.strap;
  }
  // A server refusal of a line the doll sent (strap, belt, unbelt; and while
  // it is open, a wrap, pull, stow, draw, grip or put): said in felt words
  // on its screen. A strap's of the clone's, the console's only. Whether
  // it was a strap, belt or unbelt line's (nothing else to do with it).
  function dollRefused(message) {
    const m = /^(strip|wear|belt|unbelt)(-done|-stop)?:/.exec(message);
    if (m && (m[1] === "strip" || m[1] === "wear") && cb.strapAt > playerStrapAt && performance.now() - cb.strapAt < 1000) {
      cb.strap.since = null;
      console.warn("clone strap refused:", message);
      return true;
    }
    if (m) {
      if (m[1] === "strip" || m[1] === "wear") { strapAsk = null; strapState.since = null; }
      doll.msg = Doll.refusalWords(message);
      Sound.ui("refuse"); // (the sound pass, slice 6)
      return true;
    }
    if (doll.open && /^(wrap|pull|stow|draw|grip|put)(-done|-stop)?:/.test(message)) { doll.msg = Doll.refusalWords(message); Sound.ui("refuse"); }
    return false;
  }

  function resetHere() {
    Object.assign(respawn, Respawn.create(), { reset: true }); // (no new clone asked for; R's stands at home)
    for (const id of Array.from(npcs.keys())) dropNpc(id); // (deathmatch, slice 2: R takes the extra fighters off, the server's reset too)
    // (bodies, slice 4: both logs begin again; the report closes, the last
    // fight's kept)
    readSnaps.clear();
    Readout.clear(feltLog);
    Readout.clear(seenLog);
    cloneNamed = false; // (creatures 1b)
    reportShown = null;
    for (const f of fighters()) {
      f.swing = null;
      f.early = null;
      f.order = null;
      if (f.cut) Cut.drop(f.cut.q);
      f.cut = null;
      f.give = null; // (no weapon gives)
      f.lastSwing = null;
    }
    cb.flinch = null;
    clearCloneCaps();
    Bout.takeCaps(waiting, PLAYER); // (the player stands whole: below)
    waiting.eyes.clear();
    Bout.dropEarly(waiting);
    for (const id of Pieces.reset(pieces)) dropSet(id); // the server removes them all (items too)
    holds = holdsWait.shown = SPAWN_HOLDS(); // and gives both swords and the clone's shield back (the rack's frame follows)
    stowed = new Map(); // (nothing stowed at spawn)
    backs = new Map();
    flying.clear(); // (the bow, ranged slice 1: every arrow back in its quiver)
    hurled.clear(); // (throwing, slice 1: every thrown thing home)
    throwWinds.clear();
    for (const body of bodyIds()) bowShows.set(body, Bow.showNew()); // (slice 1b)
    Archer.reset(cb.arch); // (slice 4: its draw and its fetch forgotten)
    Thrower.reset(cb.thr); // (throwing, slice 2)
    Gunner.reset(cb.gnr); // (firearms, slice 4)
    bowPosed.clear();
    bowWorld.clear();
    bowDraw = null;
    playerMove = null;
    Sheathe.forget(playerQ); // (Q's memory and next step)
    gripNote = null;
    gripPending = null;
    Clone.reset(cb.state); // and the clone stands at home (its stance forgotten)
    cb.walker.vy = 0; cb.walker.air = false; cb.router = Nav.router(); cb.spot = { at: -Infinity, spot: null, kind: null, since: null };
    playerFallState = Fall.create(); // (the arena, slice 2: no fall carried over)
    cb.fallState = Fall.create();
    limps.clear(); // (bodies, slice 1: no one limp)
    for (const id of bodyIds()) downs.set(id, Down.create()); // (slice 2: both stand)
    downFell.clear(); downHit.clear(); downThrow.clear(); downLay.clear();
    playerStanceSent = { posture: -1, at: -Infinity };
    toStart(); // (the arena, slice 1: and the player at its own start)
    cb.pose.yaw = cb.state.yaw;
    Motion.settle(cb.pose, 0); // at once
    Blood.clear(blood); // and every wound
    Paint.clear(paint); // and every stain
    // and every weapon in its starting place, no hold (frames follow)
    const back = Rack.afterReset(rack);
    rack = back.rack;
    Object.assign(holdE, back.hold);
    swapError = back.error;
    swapTarget = null;
    hingeSnaps.clear();
    carryFor.clear();
    rewear();
    breaks = []; // and every break (its frame follows)
    ribsShown();
    waiting.breaks = waiting.wholeAt = null;
    Rig.clearBreaks(cb.rec.brk);
    const cs = sets.get(CLONE);
    if (cs) cs.dirty = true; // drawn whole again this frame
    // and both bodies see again, with no murk left over (the server's caps
    // and eyes frames confirm it)
    Sight.clear(sightState);
    playerCaps = null;
    noises.length = 0;
    // and the player stands whole: no posture, limp parts, breaks or hinges
    // left, and no blow to fall by (the server's frames confirm it)
    clearCaps(playerRec);
    Motion.settle(playerPose, 0);
    // (its legs as whole; with a foot gone, not counted again until the
    // server's voxels putting it back have come: the ones it has now are the
    // cut ones)
    playerRec.legsWait = !!playerRec.legs && Clone.posture(null, playerRec.legs) !== Clone.STANDING;
    playerRec.legs = null;
    playerFlinch = testTravel = null;
    Rig.clearBreaks(playerRec.brk);
    const ps = sets.get(PLAYER);
    if (ps) ps.dirty = true;
    // and no death, lock or notice (the server's `death` frame follows)
    resetAt = performance.now();
    deaths = new Map();
    deathsHeard.clear(); // (the sound project: no death waits to be voiced, every body may die again)
    deathVoiced.clear();
    clashesHeard.length = 0;
    layersReset(); // (no drips, drags, heartbeat, muffle, whimper or breath carried over)
    fp.locked = false;
    cb.deadAt = null;
    // and the clone's mind starts afresh, fighting or passive as it was,
    // waiting a pause before it attacks
    cb.mind = Mind.rested(performance.now(), mindKnobs, Math.random);
    cb.feet = Feet.create();
    cb.cower = Cower.create(Math.random() * 1000);
    cb.sensesPrime = true;
    cb.mindSwing = cb.take = null;
    // and both stand up at once
    playerCrouch = Crouch.create();
    cb.crouch = Crouch.create();
    cb.aimDrop = playerPose.crouch = cb.pose.crouch = playerDashDrop = playerLow = cb.dashDrop = 0;
    cb.dashOrder = undefined;
    // and both have their wind back, nothing owed or due (and whole lungs:
    // the reset heals them, its caps say so)
    Wind.reset(playerWind);
    Wind.reset(cb.wind);
    for (const id of lungsOf.keys()) lungsOf.set(id, 1000);
    playerPaid = { dashes: player.dashes, hops: player.hops };
    cb.paid = { dashes: cb.state.dashes, hops: 0 };
    playerSwingPaid = cb.swingPaid = null;
    // and neither guards (the server cleared them), nor is pushed or opened
    for (const g of allGuards()) Guard.reset(g);
    cb.pose.guard = null;
  }

  // stride: metres walked on the ground (the walker record on the pose
  // state keeps the gait's phase and the planted feet from it)
  let last = performance.now(), stride = 0, lastPos = null;
  // A frame, run so that a throw in it costs that frame only: the next is
  // asked for whatever happens (a throw used to stop every frame after it:
  // the game froze). The error is logged at most once a second.
  let frameErrAt = -Infinity;
  function frame(now) {
    try {
      frameOnce(now);
    } catch (e) {
      if (now - frameErrAt > 1000) { frameErrAt = now; console.error("frame:", e); }
    }
    requestAnimationFrame(frame);
  }
  function frameOnce(now) {
    burdenMemo.clear();
    placeLoadFrame(); // (load in the background: the new place built and drawn, a slice a frame)
    if (nav && !nav.done) Nav.grow(nav, NAV_MS); // (the arena, slice 3: its map, a few ms a frame)
    fallingFrame(now); // (the arena, slice 5: pieces falling)
    mechFrame(now); // (hazards, slice 4: the mechanisms)
    const frameMs = Math.max(0, now - last), prev = last;
    last = now;
    flailClock.now = now; flailClock.dt = Math.min(0.1, frameMs / 1000); // (the flail, slice 2: flailRoll's)
    blowsDue(performance.now()); // (blows heard once what they did has come)
    { const open = hitsAid.log ? predictBook.list.slice() : null; meshAgain(Hits.due(predictBook, performance.now(), Cut.REVEAL_AFTER_MS)); if (open) predictLog(open); }
    shellHideDue(performance.now()); // (bullet hits at once: a shattered shell nothing confirmed shows again) // (instant hits, slice 3: a prediction nothing settled shows again)
    if (input.view !== lastView) {
      // entering overhead the body keeps its heading and the camera starts
      // over the feet; leaving it, the look is the body's heading, level
      // (and a visible cursor is a crosshair over the arena in overhead)
      if (input.view === "over") {
        overFocus = overInvViewProj = lastAxes = hover = null;
        overAim.ray = overAim.floor = null;
        overAim.yaw = playerPose.yaw;
        cursorStyle = canvas.style.cursor;
        canvas.style.cursor = "crosshair";
      } else if (lastView === "over") {
        hover = null;
        input.yaw = playerPose.yaw;
        input.pitch = 0;
        canvas.style.cursor = cursorStyle;
      }
      lastView = input.view;
      viewChangedAt = now;
    }
    // the posture the player's damage gives it (standing while whole): it
    // moves at that posture's pace, with no run, dash or jump off the knees
    let playerGoal = rig ? postureFor(playerRec, playerBody, Clone.STANDING, playerFlinch) : Clone.STANDING;
    // (a connect: the posture it has is kept until it is known, below)
    if (playerRec.settle) playerGoal = playerPose.posture ? playerPose.posture.to : Clone.STANDING;
    // dead or unconscious: locked, still as crumpled whatever its posture says
    let playerState = Mortal.state(playerCaps);
    fp.locked = Mortal.locks(playerState) || chooser.open || terminal.open; // (the ladder, slice 3: at the terminal too) // (choosing a body: nothing moves it)
    // (the readout and bodies, slice 2) down and up: the player's state on
    // the ground (Down) from its legs and caps, a bad fall, and its keys: a
    // move key (rises from down; with C held, crawls), a dash (with C held
    // standing, lies down; down, rolls toward that side). What it is drawn
    // in is Down's (Down.motion); what it moves at, Down's state's pace.
    const playerDown = downOf(PLAYER);
    // (grappling, slice 1: held, a dash or a fresh jump pulls against the
    // hold; the server rolls it, `struggled` answers)
    {
      const jump = input.held.has("Space"), fresh = (!!input.boost || (jump && !struggleJump)) && !fp.locked;
      struggleJump = jump;
      if (fresh && net && Grapple.holdsOn(grapple, PLAYER).length) net.send(`struggle ${PLAYER}`);
    }
    {
      const held = (c) => input.held.has(c);
      const ask = {
        move: !fp.locked && !input.panel && (held("KeyW") || held("KeyA") || held("KeyS") || held("KeyD")),
        crouch: !fp.locked && Input.crouchHeld(input), dash: fp.locked || !input.boost ? null : input.boost,
        moveYaw: Input.over(input) ? 0 : input.yaw,
      };
      // (choosing a body locks it too, but standing: only the caps' lock is out)
      const o = downFrame(PLAYER, Mortal.locks(playerState) ? Clone.CRUMPLED : playerGoal, ask, playerRec, playerWind, playerBones, now);
      if (o.throw) input.boost = null; // (the dash was Down's: not Move's too)
      tellStance(now);
    }
    if (!playerRec.settle) playerGoal = Down.motion(playerDown);
    const moveAs = () => (fp.locked ? Clone.CRUMPLED : playerDown.state);
    // C: the crouch, held, on the ground and standing (its posture settled
    // there); locked, stood up at once
    // (knocked open: no crouch, no attack, no guard, at the crouch's pace)
    const playerOpened = Guard.opened(playerGuard, now);
    const pp0 = playerPose.posture, playerStands = playerGoal === Clone.STANDING && (!pp0 || (pp0.to === Clone.STANDING && pp0.u >= 1));
    if (fp.locked) playerCrouch = Crouch.create();
    // (blood, slice 2: it wraps crouched, the wrapping pose)
    else Crouch.step(playerCrouch, Crouch.wants({ held: Input.crouchHeld(input) || wrapState.since !== null || retchingNow(PLAYER, now), ground: player.ground, standing: playerStands, locked: fp.locked, opened: playerOpened }), frameMs, crouchKnobs);
    // (overhead moves in screen directions: yaw 0 is up the screen; crouched,
    // slowly with no run, dash or jump; guarding, walking; knocked open,
    // slowly; under what a posture allows)
    // (a heavy guard raised walks slower: Guard.walkPm, stage 3D-3)
    const playerWalkPm = playerGuard.up ? Guard.walkPm(guardGrams(PLAYER), guardWeights.walkG) : 1000;
    const moveSample = () => Guard.moveInput(Crouch.moveInput(Input.sample(input, Input.over(input) ? 0 : undefined), playerCrouch.drop > 0, crouchKnobs), { guarding: playerGuard.up, opened: playerOpened, walkPm: playerWalkPm }, crouchKnobs.speed);
    // (tired: a shorter dash, a lower jump, a run sinking to a walk; gasping,
    // at the crouch's pace with no run, dash or jump: Wind.moveInput, outermost)
    const windSpeeds = { run: Move.C.sv_maxspeed, walk: Move.C.sv_maxspeed * Move.C.WALK, slow: crouchKnobs.speed };
    // (the force model, slice 4: what it carries burdens its feet, outermost:
    // its walk and run × the burden's step, its dash × its dash, the tired
    // run's cap following its burdened speeds; Move.burden)
    const playerBurden = burdenOf(PLAYER);
    const playerWindSpeeds = { ...windSpeeds, run: windSpeeds.run * playerBurden.step, walk: windSpeeds.walk * playerBurden.step };
    setWaterHow(PLAYER, playerWind, fp.locked, playerPose.down, now); // (hazards, slice 2: how its feet go in water)
    if (tower && Tower.jumps(tower, player, startOf())) liveTrackers.delete(PLAYER); // (the tower greybox: a floor's jump, or Home)
    if (tower && tower.look) { input.yaw = tower.look.yaw; input.pitch = tower.look.pitch; tower.look = null; } // (and the checks' turn: duelTower.look)
    const { alpha } = tower && Tower.flying(tower) ? Tower.fly(tower, player, input, frameMs) : Move.advance(player, frameMs, () => (playerMoved = Move.burdened(Wind.moveInput(aimWalk(gunWalk(bowWalk(pulling(wrapping(limping(Cold.moveInput(Stage.moveInput(Mortal.moveInput(planting(moveSample()), moveAs(), Down.speeds(downKnobs)), paceOf(PLAYER), Move.C.sv_maxspeed * Move.C.WALK), coldPace(PLAYER, now), Move.C.sv_maxspeed))))))), playerWind, now, windKnobs, playerWindSpeeds), playerBurden)), env);
    // (2026-12-18, Ed: Shellshock spawns still dropped him) until the place is
    // built the page stands in the bare room: held at its start there, so it
    // never falls and lands under the loading cover (a landing felt on spawn)
    if (DM && !serverPlace) toStart();
    // the dashes and hops Move started are paid for (a dash at its burden's
    // cost); a gasp a dash left due starts once no dash runs
    playerPaid = Wind.paid(playerWind, player, playerPaid, now, windKnobs, playerBurden.dashCost);
    if (!player.boost) Wind.dashEnded(playerWind, now, windKnobs);
    // the dash's duck, at the time the drawn place is, as deep as the
    // dash's way allows; a dash cut short (knocked open) rises at the
    // curve's own pace, not at once (Crouch.dashFrame)
    playerDashDrop = Crouch.dashFrame(playerDashDrop, { boost: player.boost, alpha, tickMs: Move.C.TICK * 1000, totalMs: Move.C.BOOST_MS, depth: dashDropM, travel: playerPose.travel, frameMs });
    playerLow = Crouch.lower(playerCrouch.drop, playerDashDrop);
    // a blow stopped on its guard pushes it back along the line from the
    // attacker to it (over clash.give_ms from the meeting); parried, it is
    // knocked back from the parrier (over parry.back_ms); held inside
    // the field, where its moves still go (placeShove; a place already past
    // it is brought back)
    placeShove(player.p, player.prev, Guard.pushStep(playerGuard, prev, now, giveMs), limitNow());
    solidBodies(Math.min(0.1, frameMs / 1000)); // (solid bodies, slice 1: no body through another)
    grappleLeash(Math.min(0.1, frameMs / 1000)); // (grappling, slice 1: a body held is dragged with its holder)
    // (the arena, slice 2: a landing is judged by the server: landed, Fall)
    // (hazards, slice 2: afloat, deep water caught it: a landing too)
    landed(PLAYER, playerFallState, player.p, player.ground || player.swim || !!player.climb, !!playerGuard.push, playerStands, () => Clone.target(playerPose, playerAngles, playerRoot, PLAYER).pose);
    sendWet(PLAYER, player.p, playerWind, fp.locked, now);
    sendHeat(PLAYER, player.p, playerWind, playerPose.down, fp.locked, now); // (hazards, slice 3)
    tellPoise(PLAYER, player.p, { swing: fp.swing, dash: !!player.boost, low: playerCrouch.drop > 0 }, now); // (solid bodies, slice 4)
    const pos = lerp(player.prev || player.p, player.p, alpha);
    // overhead: the camera's look-at point follows
    if (Input.over(input)) {
      // where the cursor points, through last frame's (drawn) camera: what
      // the body turns to (none, or on the feet: it keeps its yaw)
      const size = viewSize();
      overAim.ray = Overhead.ray(input.cursor, overInvViewProj, size.width, size.height);
      // (the arena, slice 1: where it meets the place, else the plane y = 0)
      const rayHit = overAim.ray ? Place.ray(Place.current(), overAim.ray.from, overAim.ray.dir, 80) : null;
      overAim.floor = rayHit ? rayHit.at : Overhead.floorPoint(overAim.ray);
      // (hovering a part: the body turns to it, not to the floor behind it)
      if (hover) overAim.floor = [hover.centre[0], 0, hover.centre[2]];
      overAim.yaw = Overhead.cursorYaw(pos, overAim.floor, playerPose.yaw);
      // the lean goes by the cursor through the camera with no lean, so it
      // does not chase itself under a still cursor
      const leanTo = Overhead.unleanedFloor(input.cursor, pos, cam, size.width, size.height);
      overFocus = Overhead.focus(overFocus, pos, leanTo, cam, Math.min(0.1, frameMs / 1000));
      // (the arena, slice 1: the place is drawn whole; no wall is hidden)
    }
    if (lastPos && player.ground) {
      const d = Math.hypot(pos[0] - lastPos[0], pos[2] - lastPos[2]);
      stride += d;
    }
    lastPos = pos;

    if (panelOpen !== input.panel) {
      panelOpen = input.panel;
      Panel.setOpen(panel, panelOpen);
      Sound.ui(panelOpen ? "open" : "close"); // (the sound pass, slice 6)
    }

    // (the Esc menu: Escape, or the lock lost to it, brings it up; not
    // over the new-game screens or the terminal, which have their own)
    { const m = Input.takeMenu(input); if (m) menuAsked(m, playerState === "dead" || playerState === "unconscious"); }
    if (startAgainAsked) {
      startAgainAsked = false;
      // not sent (the socket is closed): nothing is reset, here or there
      if (!(net && net.send("reset"))) Panel.error(panel, "not connected: nothing was reset");
      else {
        resetHere();
        playerGoal = Clone.STANDING; // (this frame's, counted before the reset)
        playerState = "alive"; // (and unlocked at once: resetHere)
        openChooser(); // (stats and builds 2: a fresh start chooses a body)
        terminal.bank = 0; // (the ladder, slice 3: a new run's bank)
        ladder.state = 0; ladder.rung = null; ladder.pleadSince = null; // (slice 5)
        ladder.kills = ladder.spares = 0; ladder.runOver = ladder.runKept = false; store.drop(RUN_KEY()); // (slice 6: a new run)
        bladeStore.clear(); // (slice 6: its weapons' blood with it)
      }
    }
    // (the eye and test keys are taken while locked too, and do nothing)
    const eyeAsked = Input.takeEye(input); // (a testing aid: the server moves the eye on)
    if (eyeAsked && !fp.locked && !(net && net.send(`eye ${eyeAsked}`))) Panel.error(panel, `not connected: the ${eyeAsked} eye was not changed`);
    const testAsked = Input.takeTest(input); // (a testing aid: the clone's weapon strikes the player)
    if ((testAsked === "light" || testAsked === "heavy") && !fp.locked && !DM) cloneOrder(testAsked, now);
    // (crippling: in a match, K held GIVE_IN_MS turns what the player holds
    // on itself, in any state but dead: `give-in`, the server's blow)
    if (DM) {
      const k = input.held.has("KeyK") && !input.panel && !input.menuOpen && playerState !== "dead";
      if (!k) { giveIn.since = null; giveIn.sent = false; }
      else if (!giveIn.sent) {
        if (giveIn.since === null) giveIn.since = now;
        if (now - giveIn.since >= GIVE_IN_MS) {
          giveIn.sent = true;
          if (!(net && net.send(`give-in ${PLAYER}`))) Panel.error(panel, "not connected: could not give in");
        }
      }
    }
    // (crippling, round 2: hand grenades, the 4 key)
    if (DM) fragFrame(now, playerState === "dead");
    else if (testAsked === "hand" && !fp.locked) testStrike(now);
    const cloneDashAsked = Input.takeCloneDash(input) && !fp.locked; // (a testing aid: the clone's dash, below)
    // (a hand's button while E is held: a take or a put-down, read every
    // frame, locked too, so one never read cannot fire later: swapFrame)
    const takeAsked = Input.takeHand(input);
    // (R: a reload of the gun in hand, taken every frame so one never read
    // cannot fire later: swapFrame, gunReloadFrame)
    const reloadAsked = Input.takeReload(input);
    // Q held + a hand's button (3D-4): that hand stows its item, or draws
    // the stowed one when empty (Rack.sheatheLine); not while locked or
    // swinging; the server's refusal shows over the HUD as a put-down's
    const sheatheAsked = Input.takeSheathe(input);
    // (quick-switch, Ed 2026-12-18: 1-9 take what carries the number)
    const slotAsked = Input.takeSlot(input);
    if (slotAsked && !chooser.open && !terminal.open && playerState !== "dead") slotPress(slotAsked, now);
    Input.setGrenade(input, fragReady && playerState !== "dead");
    // (3D-4: not while a move runs, which the server would refuse; the move
    // begins as the line goes: Attack.stowMove)
    // A stow or draw line by `hand` ("left" | "right") sent: its move
    // begins (Attack.stowMove)
    const sheatheSent = (line, hand) => {
      const kind = line.startsWith("stow") ? "stow" : "draw", key = `${PLAYER}:${hand === "left" ? 0 : 1}`;
      const it = kind === "stow" ? holds.get(key) : stowed.get(PLAYER) || (hung.get(PLAYER) || [])[0] || backs.get(PLAYER);
      // (the sound pass, slice 3: its sound comes with the server's answer,
      // by the place it went to or came from: handlingHeard)
      const entries = kind === "stow" && it ? [...holds].filter(([k, v]) => k.startsWith(`${PLAYER}:`) && v && v.item === it.item) : [];
      playerMove = it && arms && arms.weapons[it.weapon] ? Attack.stowMove({ kind, hand, weapon: arms.weapons[it.weapon], id: it.weapon, item: it.item, both: entries.length > 1, entries }, now, stowMs) : null;
    };
    // A Q step (Sheathe.press / step) sent: a stow or draw's move, or a
    // grip asked for
    const qSent = (q) => {
      if (!(net && net.send(q.line))) return Panel.error(panel, "not connected: nothing was put away or drawn");
      if (q.move) sheatheSent(q.line, q.move.hand);
      if (q.grip) gripPending = { grip: q.grip.grip, item: q.grip.item, since: now };
    };
    if (sheatheAsked && !fp.locked && !fp.swing && !Attack.stowRunning(playerMove, now)) {
      // (the bow, the change-over: Bow.changeOver first, the server's rule)
      const line = Bow.changeOver(holds, stowed, backs, arms, PLAYER, sheatheAsked) || Rack.sheatheLine(holds, stowed, sheatheAsked, undefined, backs, hung);
      if (line && net && net.send(line)) {
        Sheathe.forget(playerQ); // (put away or drawn by hand: a plain Q only grips)
        sheatheSent(line, sheatheAsked);
      }
    }
    // (bodies, slice 5: the doll's drags, sent as their keys send them)
    while (dollQueue.length && dollQueue[0].at <= now) {
      const { line } = dollQueue.shift();
      if (!(net && net.send(line))) { doll.msg = "Not connected."; dollQueue = []; break; }
      packLineHeard(line, now); // (the sound pass, slice 6: the pack's buckles, a reach into it)
      const sheathe = /^(stow|draw) 1 ([01])$/.exec(line);
      if (sheathe) sheatheSent(line, sheathe[2] === "0" ? "left" : "right");
    }
    if (Input.takeLoadout(input) && !fp.locked) cloneLoadout(now); // (a testing aid: N, the clone's next loadout)
    // Q: the held weapon's other grip, asked for (the `holds` frame confirms
    // it), or why not on the HUD (Hands.gripPress)
    // (3D-4: with both hands full, Q stows the other hand's item and takes
    // the weapon in two hands; Q again lets go and draws it: Sheathe)
    const qState = { arms, holds, stowed, grasp: graspNow(), moving: Attack.stowRunning(playerMove, now), now };
    const gripAsked0 = Input.takeGrip(input);
    // (the bow, the change-over: a plain Q with a bow in hand or on the
    // back changes over in one press, as Q + a button does; else as ever)
    const bowQ = gripAsked0 && !fp.locked && !fp.swing && !Attack.stowRunning(playerMove, now) ? Bow.changeOver(holds, stowed, backs, arms, PLAYER, "right") : null;
    if (bowQ && net && net.send(bowQ)) {
      Sheathe.forget(playerQ);
      sheatheSent(bowQ, bowQ.endsWith(" 0") ? "left" : "right");
    }
    const gripAsked = gripAsked0 && !bowQ;
    const qTwo = gripAsked && !fp.locked && !fp.swing ? Sheathe.press(playerQ, qState) : null;
    if (qTwo && qTwo.line) qSent(qTwo);
    else if (!fp.locked && !fp.swing) {
      const next = Sheathe.step(playerQ, qState);
      if (next) qSent(next);
    }
    if (gripAsked && !qTwo) {
      const q = Hands.gripPress(Weapons.nextGrip(arms, gripHeld(), PLAYER), { swinging: !!fp.swing, locked: fp.locked, grasp: graspNow() });
      if (q && q.notice) gripNote = { text: q.notice, since: now };
      else if (q && q.send) {
        if (net && net.send(Weapons.gripLine(q.send))) gripPending = { grip: q.send, item: gripHeld().id, since: now };
        else Panel.error(panel, "not connected: the grip was not changed");
      }
    }
    if (Hands.gripSettled(gripPending, gripHeld(gripPending), now)) gripPending = null; // (at most GRIP_WAIT_MS)
    fp.crumpled = crumpled(); // (as makeSwing reads it, before this frame's posture)
    if (fp.swing) holdClock(fp.swing, prev, now);
    let playerPressed = false; // (an attack asked this frame by a guarding item: the guard goes down)
    if (fp.locked) {
      Input.takeAttack(input);
      Input.takeCancel(input);
      lockSwing(fp, now);
      bowLetDown(); // (the bow, ranged slice 1)
      throwLetDown(PLAYER); // (throwing, slice 1)
    } else if (Guard.opened(playerGuard, now)) {
      bowLetDown();
      throwLetDown(PLAYER);
      // knocked open: presses dropped, as under the lock (a swing running goes on)
      const inp = playerInput(fp, now);
      inp.pressed = null;
      inp.cancel = false;
      fp.early = null;
      loseSwing(fp, now);
      stepSwing(fp, now, inp, (press) => makeSwing(fp, press, now));
    } else {
      loseSwing(fp, now);
      const inp = playerInput(fp, now);
      // (slice 5: a weapon stuck in a wall or the floor swings nothing; a
      // click pulls it free)
      if (stuckBy.has(PLAYER)) {
        if (inp.pressed) startPull(PLAYER, now);
        inp.pressed = null;
        fp.early = null;
      }
      throwInput(inp, now); // (throwing, slice 1: Y and a button wind up, the button let go throws)
      bowInput(inp, now); // (the bow, ranged slice 1: its buttons draw and loose)
      woundSway(now); // (crippling: a wounded arm's aim wanders)
      gunInput(inp, now); // (firearms, slice 1: the gun hand's button fires)
      playerPressed = !!inp.pressed && swingLowers(PLAYER, pressedHand(fp, inp.pressed));
      stepSwing(fp, now, inp, (press) => makeSwing(fp, press, now)); // a press let go within the frame is a click
    }
    // F: the guard, wanted (and the server told) as Guard.wants says; a
    // weapon changed under it told down and up again; a fresh press of F
    // (Guard.key, every frame) makes its first raise a press (`guard 1 2`)
    // (3D-4: F held raises nothing while every guarding hand is still
    // stowing or drawing: Attack.stowGuardBlocked)
    const blockHeld = Input.blockHeld(input) && !rangedUp() && Down.allows(downOf(PLAYER).state, "guard") && !Attack.stowGuardBlocked(playerMove, guardHands(PLAYER), now) && !stuckBy.has(PLAYER) && !retchingNow(PLAYER, now); // (slice 4: nor retching) // (stuck: no guard, slice 5)
    if (blockHeld) bowLetDown(); // (the bow, ranged slice 1: block lets the draw down)
    if (blockHeld) throwLetDown(PLAYER); // (throwing, slice 1: and a wind-up)
    Guard.key(playerGuard, blockHeld, now);
    Guard.holding(playerGuard, heldKey(PLAYER), now);
    // (stage 3D-3: only a swing or press of a guarding item lowers it, so a
    // sword swung from behind a raised shield leaves the shield up)
    const playerSwingLowers = !!fp.swing && swingLowers(PLAYER, fp.swing.hand), playerEarlyLowers = !!fp.early && swingLowers(PLAYER, pressedHand(fp, fp.early));
    tellGuard(playerGuard, Guard.wants(playerGuard, { held: blockHeld, swinging: playerSwingLowers, pressed: playerPressed || playerEarlyLowers, locked: fp.locked, crumpled: fp.crumpled }, now), now);
    // the player's wind: its swing paid for when let go; running (Shift, on
    // the ground, keys down, no dash) and holding a charge trickle; at rest
    // it comes back (Wind.step); locked, whole
    const pw = Wind.swung(playerWind, fp.swing, fp.swing ? Attack.phase(fp.swing, now).stage : "done", playerSwingPaid, now, windKnobs);
    playerSwingPaid = pw.paid;
    const playerRuns = !!playerMoved && !playerMoved.walk && (playerMoved.fwd !== 0 || playerMoved.side !== 0) && player.ground && !player.boost;
    playerRunning = playerRuns; // (its steps carry further to the clone's ears: Senses.RUN_LOUD)
    // (the sound project: a step within LANDING_MS of a real time in the
    // air, AIR_MS or more, is a landing; a moment off the ground is not)
    if (player.ground) playerAirFrom = null;
    else {
      if (playerAirFrom === null) playerAirFrom = now;
      if (now - playerAirFrom >= AIR_MS) airAt.set(PLAYER, now);
    }
    if (fp.locked) Wind.refill(playerWind, lungsOf.get(PLAYER), windKnobs); // (refilled to what its lungs hold)
    else {
      bowWind(frameMs, now); // (the bow, ranged slice 1: a held draw costs wind, and no wind comes back while it is held)
      const doing = { running: playerRuns, air: !player.ground, dashing: !!player.boost, holding: pw.holding, swinging: pw.swinging || !!bowDraw || throwWinds.has(PLAYER), guarding: !!playerGuard.up, swimming: player.swim, under: wetAt(player.p, waterHow[PLAYER]).under, ...fireWind(PLAYER, player.p, playerPose.down) };
      Cold.effort(coldState, PLAYER, doing, Math.hypot(player.v[0], player.v[2]), frameMs / 1000); // (weather, slice 6: its effort warms it)
      if (warmCheck.on) warmCheck.doing.set(PLAYER, { run: !!doing.running, hard: !!(doing.dashing || doing.swinging || doing.holding), swim: !!doing.swimming, guard: !!doing.guarding, speed: +Math.hypot(player.v[0], player.v[2]).toFixed(2) }); // (rules as data, slice 4: the check's note)
      doing.chill = Cold.windOf(coldOf(PLAYER, now), coldKnobs); // (and a shiver drains it)
      Wind.step(playerWind, frameMs, doing, now, windKnobs);
    }
    // and how it breathes, shown on the body (Motion.angles, the carried
    // weapon's sag, the first-person eye: Wind.breath); locked, not at all
    playerPose.breath = fp.locked ? null : Wind.breath(playerWind, frameMs, now, windKnobs);
    playerPose.shiver = fp.locked ? 0 : coldOf(PLAYER, now).shiver; // (weather, slice 6: a cold body shivers)
    // P: the clone fights or is passive (today's clone), said a moment on the HUD
    if (Input.takeMode(input)) {
      fighting = !fighting;
      modeNote = { text: fighting ? "clone fighting" : "clone passive", since: now };
      cb.mind = Mind.rested(now, mindKnobs, Math.random);
      cb.feet = Feet.create();
      cb.cower = Cower.create(Math.random() * 1000);
      cb.sensesPrime = true;
    }
    // (deathmatch, slice 2) Each npc's mind and body this frame, one
    // wiring for all (the clone's, as ever, and each extra fighter's): run
    // for each with `cb` set to it (drive); what its pose below needs is
    // kept on it (`cb.t`).
    const npcThink = () => {
      // the clone's swing, the same way, by its order (K, L, or its mind's):
      // its grasp, posture and lock from its own caps, as the player's
      const cloneCaps = cb.rec.caps ? cb.rec.caps.caps : null;
      cb.f.grasp.right = cloneCaps === null || ((cloneCaps >> GRASP_RIGHT) & 1) === 1;
      cb.f.grasp.left = cloneCaps === null || ((cloneCaps >> GRASP_LEFT) & 1) === 1;
      cb.f.locked = Mortal.locks(Mortal.state(cloneCaps));
      cb.f.crumpled = cb.f.locked || Down.limp(downOf(cb.id)); // (slice 2: limp or rolling, Down's, as the player's)
      // what its mind decides this frame (once; passive, nothing): where it
      // walks and faces (Clone.step, below), an attack (an order for its
      // fighter, unless one is already given or a swing runs), a weapon on
      // the floor to take up (a swap for body 2: Bout.takeLine)
      // (stage 3E: through its senses, the one place the truth is read for
      // it: what it perceives, a moment late; off, the truth as before)
      const truth = mindView(cloneCaps);
      if (cb.sensesPrime) {
        Senses.prime(cb.senses, truth.other, now);
        Ward.reset(cb.ward); // (a new clone answers no swing it has not seen)
        WeatherMind.reset(cb.wits); // (weather, slice 8)
        Pace.reset(cb.pace);
        Gear.reset(cb.kit);
        Brink.reset(cb.brink); cb.pushy = 0; cb.press = false; // (solid bodies, slice 5)
        Dress.reset(cb.dress);
        Archer.reset(cb.arch); // (the bow, slice 4)
        Thrower.reset(cb.thr); // (throwing, slice 2: a new clone winds nothing up)
        Gunner.reset(cb.gnr); // (firearms, slice 4)
        throwWinds.delete(cb.id);
        cb.dressWounds = cloneWounds();
        cb.donRefused = false;
        cb.sensesPrime = false;
      }
      const cloneEyes = { left: Sight.blind(sightState, cb.id, cloneCaps, 0, now, sight), right: Sight.blind(sightState, cb.id, cloneCaps, 1, now, sight) };
      // (L4: how much of the player its eyes get through the dark and the air)
      const cloneEye = [cb.state.pos[0], cb.state.pos[1] + (cb.pose.down ? 0.35 : 1.6), cb.state.pos[2]];
      const playerChest = [player.p[0], player.p[1] + (playerPose.down ? 0.3 : 1.2), player.p[2]];
      const seen = Senses.perceive(cb.senses, truth, cloneEyes, mindKnobs, now, Math.random, window.duelPlainView ? 1 : seenShare(cb.id, cloneEye, playerChest, cloneEyes, now));
      const isClone = cb.id === CLONE, dashAsked = isClone && cloneDashAsked; // (deathmatch, slice 2: the test keys, the ladder and the HUD's notes are the clone's)
      if (isClone) lastSeen = seen; // (the ladder, slice 4: its temper reads it)
      // (stage 3E-4: pacing on, the plain mind's rest rule is off: Pace.knobs)
      // (solid bodies, slice 5: you near a drop behind you, its blows the ones that push, Brink's `pushy`)
      const feetKnobs = cb.pushy > 0 || cb.press ? { ...Pace.knobs(mindKnobs), pushy: cb.pushy, press: cb.press } : Pace.knobs(mindKnobs);
      // (stage 3E-3: its guard, Ward, on what it perceives: it may step out,
      // raise its guard, time a parry or strike first; off, `steered` as it is)
      // (stage 3E-4: its wind and dash, Pace: it paces itself, presses a
      // gasping player, dashes out or in, ducks, runs; off, Ward's as it is)
      // (slice 4: its pace plans on what its blows and dashes really cost and
      // on the dash its burden lets it make: cloneOrderSwing, burdenOf)
      // (Rust core, slice 5r: every layer of its mind crosses to the core in
      // one call a frame, Core.think)
      const paceCtx = { wind: windKnobs, gasping: Wind.gasping(cb.wind, now), ready: now >= cb.mind.nextAt, crouchDrop: crouchKnobs.drop, crouchMs: crouchKnobs.ms, chargeMs: mindKnobs.chargeMs, swing: cloneOrderSwing, burden: burdenOf(cb.id) };
      const feetTold = Feet.told(feetKnobs);
      const firstA = feetTold ? Feet.args(cb.feet, cb.mind, seen, feetKnobs, now, Math.random) : Mind.args(cb.mind, seen, feetKnobs, now);
      const steerA = Senses.steerArgs(seen, cb.mind, now), wardA = Ward.args(cb.ward, seen, null, cb.senses.belief, cloneGear(seen, now), mindKnobs, now), paceA = Pace.args(cb.pace, seen, cb.senses.belief, paceCtx, mindKnobs, now);
      // (and the layers after, Dress to Hazard: their arguments gathered
      // here, the decision and guard each passes on filled in by the core,
      // what each answers acted on after, in the same order as before)
      const cloneOnFeet = downOf(cb.id).state < Down.LIMP;
      const retches = retchingNow(cb.id, now);
      if (cb.prevAt !== null && now > cb.prevAt.at) {
        const dts = (now - cb.prevAt.at) / 1000;
        cb.vel = [(cb.state.pos[0] - cb.prevAt.p[0]) / dts, 0, (cb.state.pos[2] - cb.prevAt.p[2]) / dts];
      }
      cb.prevAt = { at: now, p: cb.state.pos.slice() };
      const ak = Archer.knobs(tuningValues);
      const aidOn = Math.round((Number(tuningValues["clone.aid"]) || 0) / 1000) !== 0; // (the test aid: no bow of its own mind)
      const asks = fighting && !retches && !chooser.open && !aidOn, open = { guard: false };
      const cg = Gun.held(holds, arms, cb.id);
      Gun.settle(cb.recoil, muscleOf(cb.id), cg ? gunHands(cb.id, cg) : 1, frameMs);
      const cw0 = throwWinds.get(cb.id);
      if (cw0 && (!holds.get(`${cb.id}:${cw0.hand}`) || holds.get(`${cb.id}:${cw0.hand}`).item !== cw0.item)) throwLetDown(cb.id);
      footNew = 0;
      const wk = WeatherMind.knobs(tuningValues);
      const bk = Brink.knobs(tuningValues);
      const youP = seen && seen.other && seen.other.pos ? seen.other.pos : player.p, sr = (seen && seen.self && seen.self.radius) || HULL, yr = (seen && seen.other && seen.other.radius) || HULL;
      cb.shedWant = null;
      const hzOn = hazard && fighting && !chooser.open && !aidOn && cb.state.pos;
      const dressA = fighting && isClone ? Dress.args(cb.dress, seen, null, dressCtx(now), inRing() ? { ...mindKnobs, stand: 0 } : mindKnobs, now) : null;
      const gCtx = gearCtx(seen, false, now), gearA = Gear.args(cb.kit, seen, null, gCtx, mindKnobs, now, Math.random);
      const mendOn = fighting && !cb.f.swing, mendA = mendOn ? Mend.args(cb.mend, seen, null, mendCtx(now, cloneCaps), mendKnobs(), now) : null;
      const archerA = Archer.args(cb.arch, seen, null, asks ? archerCtx(seen, open, now) : null, ak, now);
      const gunnerA = Gunner.args(cb.gnr, seen, null, asks ? gunnerCtx(seen, open, now) : null, ak, now);
      // (its pick depends on whether the bow is thrown, Archer's: both ready)
      const trk = Thrower.knobs(tuningValues), seenAt = cb.throwerSeenAt, throwerA = [false, true].map((bowThrow) => (cb.throwerSeenAt = seenAt, Thrower.args(cb.thr, seen, null, asks ? throwerCtx(seen, open, now, bowThrow) : null, trk, ak, now)));
      const weatherA = asks && cb.state.pos && !window.duelPlainView ? WeatherMind.args(cb.wits, seen, null, cb.senses.belief, cloneWeather(seen, cloneEyes, cloneEye, wk, now), wk, now) : null;
      const brinkA = asks && cb.state.pos && cloneOnFeet ? Brink.args(cb.brink, null, {
        b: Place.current(), hazard, me: cb.state.pos, you: youP, youDown: !!(seen && seen.other && seen.other.down), youAlive: !(seen && seen.other && seen.other.alive === false),
        radii: sr + yr, stand: Feet.strike(Number(seen && seen.self && seen.self.reach) || 1, sr + yr),
        shovedMe: now - (shovedAt.get(cb.id) ?? -Infinity), shovedYou: now - (shovedAt.get(PLAYER) ?? -Infinity), take: !!cb.take,
      }, bk, now) : null;
      const hzA = hzOn && !window.duelPlainView ? hazardArgs(seen, now, frameMs / 1000) : null; // (the plain view: no weather or hazard minds yet)
      const [[fa, wardedD, wa, pa], [dr, gr, mr, ar, nr, tr, wr, brr, hr]] = Core.think(
        { told: feetTold, first: firstA, senses: cb.senses.core, steer: steerA, ward: wardA, pace: paceA, inside: Feet.inside, ducks: Pace.ducker(seen, paceCtx), scale: Pace.dashScale, attackCost: Pace.costOf(paceCtx) },
        { retches, dress: dressA, gear: gearA && gearA.args, mend: mendA, archer: archerA, gunner: gunnerA, thrower: throwerA.map((t) => t.args), weather: weatherA, brink: brinkA, hazard: hzA, kit: gearA && gearA.kit, flight: throwerA.map((t) => t.flight), world: hzA ? hzA.world : null },
        Math.random);
      if (feetTold) Feet.took(cb.feet, cb.mind, fa); else Mind.took(cb.mind, fa);
      const warded = Ward.took(cb.ward, wardedD, wa), paced = Pace.took(cb.pace, warded.decision, pa);
      gCtx.guard = paced.guard; // (what Gear was told, the core's: Pace's guard)
      // (stage 3E-5: its gear, Gear: a change of weapon at the rack, its
      // shield used, two hands on a downed player, each hand's blow; off,
      // Pace's as it is)
      // (the armour stand, slice 2: a new clone dresses at its own stand
      // first, Dress; while it does, its gear waits)
      const dressed = Dress.took(cb.dress, paced.decision, dr);
      cb.donRefused = false;
      // (slice 2: off its feet its gear, its dressing and its takes wait: a
      // call, stricter than the server's table, which lets a body that is
      // down reach the floor)
      if (dressed.line && cloneOnFeet && net && npcSend(dressed.line)) cb.donAt = now;
      const geared0 = dressed.dressing ? { decision: dressed.decision, guard: false, line: null, say: dressed.say } : Gear.took(cb.kit, paced.decision, gCtx, gr);
      if (!dressed.dressing && dressed.say && !geared0.say) geared0.say = dressed.say;
      if (geared0.line && fighting && cloneOnFeet && net && !cb.take && !cb.f.swing && npcSend(geared0.line)) cb.kitLineAt = now;
      // (blood, slice 2: its wounds, Mend: it backs off and wraps, and after
      // a blow fights a while before it tries again; the ` menu's "wrap now")
      const mended = mendOn ? Mend.took(cb.mend, mr) : { decision: geared0.decision, line: null, say: null, wrapping: false };
      cb.wrapAsked = false;
      cb.wrapping = mended.wrapping;
      if (mended.line && net) npcSend(mended.line);
      // (blood, slice 4: retching, it neither strikes nor guards)
      if (retches) mended.decision = { ...mended.decision, attack: null, dash: false, run: false };
      const geared = { ...geared0, decision: mended.decision, guard: mended.wrapping || retches ? false : geared0.guard, say: mended.say ? `${geared0.say ? `${geared0.say} · ` : ""}${mended.say}` : geared0.say };
      // (the bow, slice 4: Archer, over Mend: with its bow it keeps its
      // range, draws and looses, changes over, fetches; it pulls arrows out
      // of itself; facing yours it closes weaving. Its lines sent, its loose
      // flown here; passive or retching, a draw it held let down)
      {
        const archered = Archer.took(cb.arch, ar);
        for (const line of archered.lines) if (net && npcSend(line)) lineSound(npcLine(line), now); // (the sound pass, slice 2)
        if (archered.loose) cloneLoose(archered.loose, now);
        geared.decision = archered.decision;
        geared.guard = archered.guard;
        if (archered.say) geared.say = geared.say ? `${geared.say} · ${archered.say}` : archered.say;
        cb.drawing = archered.drawing;
        // (firearms, slice 4: Gunner, over Archer: with a gun it keeps its
        // range, fires in bursts, reloads (backing off first), puts an empty
        // gun down; its recoil settles as the player's does)
        {
          const gunned = Gunner.took(cb.gnr, nr);
          for (const line of gunned.lines) if (net && npcSend(line)) lineSound(npcLine(line), now); // (the sound pass, slice 2)
          if (gunned.fire) cloneFire(gunned.fire, now);
          cb.gunnerLast = { me: seen && seen.self && seen.self.pos, you: seen && seen.other && seen.other.pos, alive: seen && seen.other && seen.other.alive, sw: !!cb.f.swing, take: !!cb.take, say: gunned.say, fire: !!gunned.fire, held: !!cg, ctx: !!asks };
          geared.decision = gunned.decision;
          geared.guard = gunned.guard;
          if (gunned.say) geared.say = geared.say ? `${geared.say} · ${gunned.say}` : gunned.say;
        }
        if (cb.drawing) {
          const k = bowKnobs(), b = Bow.held(holds, arms, cb.id), share = b ? Bow.sharePm(k, b.row.draw_pm, muscleOf(cb.id), now - cb.drawing.since) : 0;
          if (b && !Bow.spans(b.row)) Wind.spend(cb.wind, Bow.holdCost(k, b.row.draw_pm, muscleOf(cb.id), share, frameMs / 1000), now, windKnobs);
        }
        // (throwing, slice 2: Thrower, over Archer: it throws its spear, a
        // dagger, or its weapon with another stowed when you keep 4 to 10 m
        // off, by the player's wind-up and throw; it sidesteps your wind-up;
        // after a throw it draws what it has stowed)
        const thrown = Thrower.took(cb.thr, tr);
        if (thrown.letDown) throwLetDown(cb.id);
        if (thrown.windup !== null) throwWindUp(cb.id, thrown.windup, now);
        if (thrown.throw) throwLaunch(cb.id, thrown.throw.from, thrown.throw.dir, cb.vel, now);
        if (thrown.line && net) npcSend(thrown.line);
        geared.decision = thrown.decision;
        geared.guard = thrown.guard;
        if (thrown.say) geared.say = geared.say ? `${geared.say} · ${thrown.say}` : thrown.say;
      }
      // (weather, slice 8: WeatherMind, over the Thrower: careful on slippery
      // ground, a torch at night, your trail when it has lost you, a fire
      // when chilled, closing unseen in thick air; what it is told is what a
      // player could see or feel: cloneWeather)
      {
        const wm = wr ? WeatherMind.took(cb.wits, geared.decision, wr) : null;
        if (wm) {
          geared.decision = wm.decision;
          if (wm.say) geared.say = geared.say ? `${geared.say} · ${wm.say}` : wm.say;
          if (wm.light !== null && net && !cb.f.swing && cloneOnFeet) net.send(`light ${cb.id} ${wm.light}`);
        }
      }
      // (solid bodies, slice 5: Brink, over the weather and under Hazard: it
      // drives you toward a drop behind you (round to put it there, in
      // close, its blows the ones that push, pressing after a shove) and
      // keeps its own back from one; Hazard, after, still saves it)
      {
        const br = brr ? Brink.took(cb.brink, brr) : null;
        cb.pushy = br ? br.pushy : 0;
        cb.press = !!(br && br.press);
        if (br && br.kind) {
          geared.decision = br.decision;
          if (br.say) geared.say = geared.say ? `${geared.say} · ${br.say}` : br.say;
        }
      }
      // (hazards, slice 5: Hazard, over the Thrower: it saves itself (out of
      // deep water, putting down what sinks it; to water aflame; out of smoke;
      // off breaking ice; out from under a falling part), takes a chance (a
      // rope cut over you, by its blade as any blow; a lever over your head,
      // E held as yours is: `use 2 <thing>`), and waits out of danger)
      if (hzOn) {
        const hz = hzA ? Hazard.took(cb.hazardState, geared.decision, hr) : null;
        // (inventory, slice 5: sinking, its pack goes before its plate: taken
        // off into a free hand, then put down)
        const sinking = !!hz && (!!hz.drop || Number.isInteger(hz.shed));
        const packHand = [1, 0].find((n) => { const x = holds && holds.get(`${cb.id}:${n}`); return !!x && isPackItem(x.weapon); });
        const packOn = wornPack(cb.id) !== null || packHand !== undefined;
        if (hz && Number.isInteger(hz.shed) && !packOn) cb.shedWant = hz.shed; // (slice 5: its armour off, cloneStrapFrame)
        if (hz) {
          geared.decision = hz.decision;
          if (hz.say) geared.say = geared.say ? `${geared.say} · ${hz.say}` : hz.say;
          if (sinking && packOn) geared.say = `${geared.say ? `${geared.say} · ` : ""}sheds its pack`;
          const freeHand = [1, 0].find((n) => !(holds && holds.get(`${cb.id}:${n}`)));
          if (net && onServerPlace() && now - cb.hazardLineAt >= KIT_LINE_MS && !cb.f.swing) {
            if (hz.use !== null && net.send(`use ${cb.id} ${hz.use}`)) cb.hazardLineAt = now;
            else if (sinking && packHand !== undefined && net.send(`put ${cb.id} ${packHand} feet`)) cb.hazardLineAt = now;
            else if (sinking && wornPack(cb.id) !== null && freeHand !== undefined && net.send(`unhang ${cb.id} 3 ${freeHand}`)) cb.hazardLineAt = now;
            else if (hz.drop && net.send(Rack.putLine(hz.drop, false, cb.id))) cb.hazardLineAt = now;
          }
        }
      }
      // (slice 5: by a wall that stopped its last swing before it met anyone,
      // it orders no blow and steps off it a while, Live.shyGoal; stuck, it
      // orders none until its weapon is free)
      if (cb.shy && now >= cb.shy.until) cb.shy = null;
      const decision0 = cb.shy || stuckBy.has(cb.id) ? { ...geared.decision, attack: null, goal: cb.shy ? Live.shyGoal(geared.decision.goal, cb.shy.normal) : geared.decision.goal } : geared.decision;
      // (stats and builds 2: while the player chooses a body, no blow, dash or run)
      const decision1 = chooser.open ? { ...decision0, attack: null, dash: false, run: false, dashIn: false } : decision0;
      // (the bow, ranged slice 1: the test aid, clone.aid: 1 it stands
      // still, 2 it walks at the player; neither strikes, dashes nor runs)
      const aid = Math.round((Number(tuningValues["clone.aid"]) || 0) / 1000);
      // (the ladder, slice 5: yielding, it walks out through its gate and
      // strikes at nothing; spared, it stands in its half)
      const decision1b = isClone && inRing() && ladder.state === 1 ? { ...decision1, goal: mercyGoal(), face: undefined, crouch: false, pace: undefined, attack: null, take: null, dash: false, run: false, dashIn: false, mode: "yield" }
        : isClone && inRing() && ladder.state === 2 ? { ...decision1, goal: null, attack: null, dash: false, run: false, dashIn: false } : decision1;
      const decision = aid === 1 ? { ...decision1b, goal: null, attack: null, dash: false, run: false, dashIn: false }
        : aid === 2 ? { ...decision1b, goal: [player.p[0], player.p[2]], pace: undefined, attack: null, dash: false, run: false, dashIn: false } : decision1b;
      cb.sensed = cb.senses.belief ? seen : null;
      // (its feet's state, said a moment on the HUD when it changes: 3E)
      if (decision.mode && decision.mode !== cb.mode) {
        if (isClone && (cb.mode !== null || decision.mode !== "fight")) modeNote = { text: `clone: ${decision.mode}`, since: now };
        cb.mode = decision.mode;
      }
      // (clone.show: what it believes, a line on the HUD while it fights)
      if (isClone && cloneShow && fighting) modeNote = { text: `clone: ${decision.mode || "plain"} · ${Senses.note(cb.senses, cb.state, now)}${decision.say ? ` · ${decision.say}` : ""}${warded.say ? ` · ${warded.say}` : ""}${paced.say ? ` · ${paced.say}` : ""}${geared.say ? ` · ${geared.say}` : ""}`, since: now };
      // (helpless, cowering or pleading: its poses eased toward the mode, Cower)
      Cower.step(cb.cower, fighting ? decision.mode : null, decision.flinch || 0, frameMs);
      // B: the clone's test guard (held, and at least Guard.TAP_MS from a
      // press; a fresh press of B is a press, `guard 2 2`: Guard.key, every
      // frame); knocked open or parried, its orders are dropped; while it
      // guards its mind's attacks are not given
      // (stage 3E-3: its mind's guard, Ward's, goes the same way as B: a
      // raise from down is its key going down, so its first line is a press,
      // `guard 2 2`; B held is the owner's hand and overrides it, aimed by the look)
      // (slice 2: what its posture allows: down, a light blow (the ground's)
      // and the guard; rolling, crawling or rising, neither: Down.allows)
      const cloneSt = downOf(cb.id).state;
      if (decision.attack && !Down.allows(cloneSt, "swing")) decision.attack = null;
      else if (decision.attack && decision.attack.kind === "heavy" && !Down.allows(cloneSt, "heavy")) decision.attack = { ...decision.attack, kind: "light" };
      const bHeld = isClone && Input.cloneGuardHeld(input) && Down.allows(cloneSt, "guard"), mindGuard = !bHeld && geared.guard && !stuckBy.has(cb.id) && Down.allows(cloneSt, "guard");
      if (bHeld) cb.wardAim = null;
      else if (mindGuard) cb.wardAim = warded.aim;
      Guard.key(cb.guard, bHeld || mindGuard, now); // (stuck: no guard of its mind's, slice 5)
      const cloneOpened = Guard.opened(cb.guard, now), cloneGuardKey = Guard.testKey(cb.guard, bHeld, now) || mindGuard;
      if (cloneOpened) cb.f.order = null;
      const cloneWantsGuard = () => Guard.wants(cb.guard, { held: cloneGuardKey, swinging: !!cb.f.swing && swingLowers(cb.id, cb.f.swing.hand), pressed: !!cb.f.order && swingLowers(cb.id, cloneHandFor(cb.f.order.hand)), locked: cb.f.locked, crumpled: cb.f.crumpled }, now);
      // (a blow of a hand that does not lower its guard, a sword behind a
      // raised shield, goes with the guard up, as the player's does: 3D-3)
      if (decision.attack && !cloneOpened && !(cloneWantsGuard() && swingLowers(cb.id, cloneHandFor(decision.attack.hand))) && !cb.f.order && !cb.f.swing && !cb.f.locked && rig && playerPose.pos && sets.has(cb.id)) {
        // (in its weapon hand, the mind's `hand`: 3D-1)
        const a = decision.attack, held = heldOf(swingOf(cb.id, a.kind, cloneHandFor(a.hand), cb.f.grasp));
        // (a charge is held past the windup, stretched when tired (R6): its holdMs is the swing's)
        const holdMs = held ? Mind.chargeHold(Wind.windup(held.def, windStrength(cb.id, now), windKnobs), a.holdMs) : 0;
        if (held) Bout.give(cb.f, a.move ? { kind: a.kind, holdUntil: now + holdMs, height: a.height, hand: a.hand, move: a.move } : { kind: a.kind, holdUntil: now + holdMs, height: a.height, hand: a.hand });
      }
      // its crouch: only to strike a downed player (Crouch.cloneWants), while
      // it stands (its posture settled there); its swings aim from the drop it
      // crouches to (down before their windup is over: crouch.ms is shorter)
      const cp0 = cb.pose.posture, cloneStands = cb.state.posture === Clone.STANDING && (!cp0 || (cp0.to === Clone.STANDING && cp0.u >= 1));
      // (blood, slice 2: it wraps crouched, the wrapping pose)
      const cloneCrouching = Crouch.wants({ held: Crouch.cloneWants(decision, cb.f, seen.other.down) || cb.wrapping || retchingNow(cb.id, now), ground: true, standing: cloneStands, locked: cb.f.locked, opened: cloneOpened });
      if (cb.f.locked) cb.crouch = Crouch.create();
      else Crouch.step(cb.crouch, cloneCrouching, frameMs, crouchKnobs);
      cb.aimDrop = cloneCrouching ? crouchKnobs.drop : cb.crouch.drop;
      // (stage 3E-3: a helpless clone fleeing asks for the same dash, its
      // feet's `dash`, through the same refusals and paid the same way)
      // T (one press): the clone's test dash, asked as a backward dash (the
      // boost a double tap of S would ask) through the player's own refusals
      // (crouched, guarding, opened, off its feet or locked, gasping: none;
      // tired, slower: Wind.moveInput's boostScale);
      // their `down` also ends one running (as Move's), for Clone.step below
      // (blood, slice 1: woozy, it neither dashes nor runs: Stage.moveInput)
      // (the bow, slice 3: an arrow in a leg, it limps: no dash, Lodged.moveInput)
      const cloneLegs = Lodged.legs(arrowsBy, cb.id), lodgedK = Lodged.knobs(tuningValues);
      const cloneDashAsk = Wind.moveInput(Lodged.moveInput(Stage.moveInput(Mortal.moveInput(Guard.moveInput(Crouch.moveInput(
        { yaw: cb.state.yaw, fwd: 0, side: 0, jump: false, walk: true, boost: dashAsked || (fighting && decision.dash) ? "KeyS" : null }, cb.crouch.drop > 0, crouchKnobs),
        { guarding: cb.guard.up, opened: cloneOpened }, crouchKnobs.speed),
        cb.f.locked ? Clone.CRUMPLED : cloneStands ? Clone.STANDING : Math.max(Clone.KNEELING, cb.state.posture), Clone.SPEEDS), paceOf(cb.id), mindKnobs.walk), mindKnobs.walk, cloneLegs, lodgedK.legPm), cb.wind, now, windKnobs, windSpeeds);
      // (stage 3E-4: its mind's dash in is toward the player, scaled to stop
      // at its striking distance, a tired dash shorter still)
      // (slice 4: its dash × its burden's, Move.burden; a paced dash was
      // planned on that burdened dash, Pace.dashScale)
      const paceDash = fighting && !dashAsked && decision.dash && Number.isFinite(decision.dashScale);
      const cloneBurden = burdenOf(cb.id), tiredDash = Number.isFinite(cloneDashAsk.boostScale) ? cloneDashAsk.boostScale : 1;
      const dashScale = (paceDash ? tiredDash * decision.dashScale : tiredDash) * cloneBurden.dash;
      cb.dashOrder = { dash: !!cloneDashAsk.boost && !cloneDashAsk.down, boostScale: dashScale, down: !!cloneDashAsk.down, toward: fighting && !dashAsked && !!decision.dashIn };
      if (cb.take && now - cb.take.at > Mortal.SWAP_MS) cb.take = null; // (its answer lost or never coming)
      Rack.swapStale(swaps, now, SWAP_FORGET_MS);
      let takeAsk = Bout.takeLine(cb.f, decision.take, cb.take, running(), decision.takeHand, decision.takeFrom); // (into the empty hand it names: 3D-1; at the rack: 3E)
      // (inventory, slice 5: a one-handed weapon in the hand the take would
      // empty goes onto its free right hip first, kept as a second weapon,
      // as the player's Q would; tried once an item, the server judges what
      // fits)
      if (takeAsk && net && !cb.f.swing && now - cb.hazardLineAt >= KIT_LINE_MS && !(hung.get(cb.id) || []).some((r) => r.spot === 0)) {
        const h = Number.isInteger(decision.takeHand) ? decision.takeHand : decision.takeHand === "left" ? 0 : 1;
        const held = holds && holds.get(`${cb.id}:${h}`), other = holds && holds.get(`${cb.id}:${1 - h}`);
        const row = held && arms && arms.weapons[held.weapon];
        if (held && row && !row.plate && !(other && other.item === held.item) && !cb.hipTried.has(held.item)) {
          cb.hipTried.add(held.item);
          if (net.send(`hang ${cb.id} ${h} 0`)) { cb.hazardLineAt = now; takeAsk = null; }
        }
      }
      if (takeAsk && downOf(cb.id).state < Down.LIMP && net && net.send(takeAsk)) {
        cb.take = { id: decision.take, at: now };
        Rack.swapSent(swaps, cb.id, decision.takeItem ?? decision.take, now);
      }
      // (grappling, slice 3: it grapples too, Grapple.mind; PLAYER is its foe here)
      if (net && !cb.puppet) {
        if (!cb.grip) cb.grip = {};
        const foeAt = player && player.p, me = cb.state.pos;
        const gLine = Grapple.mind(cb.grip, {
          id: cb.id, yaw: cb.state.yaw, awake: !cb.f.locked && !cb.f.crumpled && !deaths.has(cb.id), swinging: !!cb.f.swing, fighting,
          held: Grapple.holdsOn(grapple, cb.id).length > 0, mine: Grapple.holdsBy(grapple, cb.id),
          free: ["left", "right"].filter((hd) => !!(cb.f.grasp && cb.f.grasp[hd]) && !Weapons.heldIn(holds, cb.id, hd, arms) && !Grapple.holding(grapple, cb.id, hd)),
          foe: foeAt && me ? { id: PLAYER, dist: Math.hypot(foeAt[0] - me[0], foeAt[2] - me[2]), down: downOf(PLAYER).state >= Down.LIMP, alive: !deaths.has(PLAYER), armed: ["left", "right"].filter((hd) => !!Weapons.heldIn(holds, PLAYER, hd, arms)) } : null,
        }, now, Math.random);
        if (gLine) net.send(gLine);
      }
      if (cb.f.swing) holdClock(cb.f.swing, prev, now);
      if (cb.f.locked) {
        cb.f.order = null;
        lockSwing(cb.f, now);
      } else if (rig) {
        loseSwing(cb.f, now);
        stepSwing(cb.f, now, Bout.input(cb.f.order, now), (kind) => cloneSwing(kind, now));
      }
      if (cb.f.order && cb.f.order.pressed && now >= cb.f.order.holdUntil) cb.f.order = null; // (taken and let go)
      Guard.holding(cb.guard, heldKey(cb.id), now);
      tellGuard(cb.guard, cloneWantsGuard(), now);
      // the clone's wind, by the same rule: its swings (K, L or its mind's)
      // paid for when let go, a held charge trickling; it neither runs nor
      // jumps, and dashes only on T (paid where Clone.step starts it, below);
      // locked, whole
      const cw = Wind.swung(cb.wind, cb.f.swing, cb.f.swing ? Attack.phase(cb.f.swing, now).stage : "done", cb.swingPaid, now, windKnobs);
      cb.swingPaid = cw.paid;
      if (cb.f.locked) Wind.refill(cb.wind, lungsOf.get(cb.id), windKnobs);
      else {
        const doing = { running: cb.ran, air: false, dashing: !!cb.state.dash, holding: cw.holding, swinging: cw.swinging || throwWinds.has(cb.id), guarding: !!cb.guard.up, swimming: !!cb.walker.swim, under: wetAt(cb.state.pos, waterHow[cb.id]).under, ...fireWind(cb.id, cb.state.pos, cb.pose.down) };
        Cold.effort(coldState, cb.id, doing, Math.hypot(cb.vel[0], cb.vel[2]), frameMs / 1000); // (weather, slice 6: as the player's)
        if (warmCheck.on) warmCheck.doing.set(cb.id, { run: !!doing.running, hard: !!(doing.dashing || doing.swinging || doing.holding), swim: !!doing.swimming, guard: !!doing.guarding, speed: +Math.hypot(cb.vel[0], cb.vel[2]).toFixed(2) }); // (rules as data, slice 4: the check's note)
        doing.chill = Cold.windOf(coldOf(cb.id, now), coldKnobs);
        Wind.step(cb.wind, frameMs, doing, now, windKnobs);
      } // (its run, 3E-4: paid as the player's) (throwing, slice 2: no wind back while it winds up, as the player)
      cb.pose.breath = cb.f.locked ? null : Wind.breath(cb.wind, frameMs, now, windKnobs); // (as the player's)
      cb.pose.shiver = cb.f.locked ? 0 : coldOf(cb.id, now).shiver;
      // a swing of the clone's over (recovered, or dropped): its mind's pause
      // runs from then
      if (cb.mindSwing && cb.f.swing !== cb.mindSwing) { Gear.blow(cb.kit, cb.kitStopped ? "guarded" : "landed"); cb.kitStopped = false; }
      if (cb.mindSwing && cb.f.swing !== cb.mindSwing) Mind.swung(cb.mind, Math.min(now, Attack.activeEnd(cb.mindSwing) + cb.mindSwing.recover), mindKnobs, Math.random);
      cb.mindSwing = cb.f.swing;
      cb.t = { decision, aid, cloneStands, cloneLegs, lodgedK };
    };
    chooseFoes(now); // (deathmatch, slice 4: on the bots' host, each bot's foe)
    for (const n of npcs.values()) if (!n.puppet) drive(n, npcThink); // (deathmatch, slice 3: a puppet is thought for by its own page)
    corpsesFrame(now); // (deathmatch, slice 2: the dead extra fighters laid down)
    keepMeadow(now); // (beasts, slice 5)
    dmFrame(now); // (deathmatch, slice 3: the board and its nearest foe)
    // (slice 3: each body's effort this frame, for growth)
    {
      const full = (sw) => !!sw && sw.held && now - sw.t0 - sw.windup >= sw.chargeMs;
      const otherAlive = (id) => !deaths.has(id === PLAYER ? CLONE : PLAYER);
      Growth.tally(efforts.get(PLAYER), { wind: playerWind.wind, full: full(fp.swing), running: playerRuns, pos: player.p, dashes: player.dashes, otherAlive: otherAlive(PLAYER) && !chooser.open }, frameMs);
      Growth.tally(efforts.get(CLONE), { wind: cb.wind.wind, full: full(cb.f.swing), running: cb.ran, pos: cb.state.pos, dashes: cb.state.dashes, otherAlive: otherAlive(CLONE) && !chooser.open }, frameMs);
      if (now - growSentAt >= GROW_EVERY_MS && net) {
        growSentAt = now;
        for (const [id, e] of efforts) {
          if (DM && id !== PLAYER) continue; // (deathmatch, slice 3: its own body's only)
          const line = Growth.line(id, e);
          if (line) net.send(line);
        }
      }
    }
    // (stage 3E: the clone dead for spawn.delay_ms, and the player not
    // locked: one `spawn` line, the new clone at Respawn.place and the dead
    // one's pose as drawn for its corpse)
    if (inRing()) {
      ladderStep(now);
      runStart(); // (slice 6: its figures at the start, once known)
      bladeStore.step(now); // (slice 6: its weapons' blood kept)
      mindKnobs.skill = Math.min(10, rungNow() + 1);
      mindKnobs.bold = weatherTemper(ringTemper(now), now); // (slice 4: its temper, from the fight as it sees it; weather, slice 8: and the weather)
      barRun = { rung: rungNow(), state: ladderEnded() ? (ladder.state === 2 ? 3 : 2) : ladder.state === 1 ? 1 : 0, points: terminal.bank | 0 };
    } else {
      mindKnobs.skill = skillKnob;
      mindKnobs.bold = weatherTemper(boldKnob, now); // (weather, slice 8)
      barRun = null;
    }
    if (inRing()) { /* (the ladder's own call above) */ } else if (rig && cb.angles && Respawn.step(respawn, { cloneDead: deaths.has(CLONE), playerLocked: fp.locked, connected: !!net && net.connected(), now, delayMs: spawnDelayMs })) {
      const at = Respawn.place(player.p);
      let line = null;
      try {
        line = Respawn.line(at, Clone.target(cb.state, cb.angles, cb.root, cb.id).pose);
      } catch (e) {
        logOnce("spawn", e);
      }
      if (line && net.send(line)) respawn.place = at;
      else Respawn.refused(respawn, now);
    }
    // (blood, slice 1) while a living body bleeds, the server settles both
    // bodies' blood about four times a second (its `pulse`)
    if (net && now - pulseAt >= PULSE_MS) {
      let bleeding = false;
      for (const rec of blood.wounds.values()) {
        const w = rec.w;
        if (w.drain > 0 && (w.body === PLAYER || w.body === CLONE) && !deaths.has(w.body)) { bleeding = true; break; }
      }
      // (slice 4: and while a body cannot breathe)
      if (!bleeding) for (const id of bodyIds()) if (Organs.breathless(organsState, id) && !deaths.has(id)) bleeding = true;
      if (bleeding && net.send("pulse")) pulseAt = now;
    }
    if (modelsDirty) buildModels();

    sweepSets(now);
    if (origins !== undefined) {
      // (performance pass, slice 2) a body only re-shaded (`set.look`: its
      // pallor, its cold, its bands) is not rebuilt: its look goes to the
      // renderer, which mixes it into the skin (Render.setLook). Only a body
      // with more bands than the shader takes (or the aid's bake) has it
      // baked into its mesh, and is rebuilt as before.
      for (const [id, set] of sets) {
        if (set.dirty || !set.look) continue;
        const lk = lookNow(id);
        if (lookAid.bake || lk.bands.length > Render.MAX_BANDS || lookBaked.has(id)) continue;
        set.look = false;
        Render.setLook(renderer, id, lk);
        lookAid.looks++;
      }
      // (deathmatch, slice 6b: a body only re-shaded (`set.look`: its pallor,
      // its cold, its bands, all in steps) is drawn anew one a frame, and
      // not in a frame that remakes a body for its voxels: a whole body's
      // rebuild costs milliseconds, and six fighting in the cold could
      // step together)
      let looks = 1;
      for (const set of sets.values()) if (set.dirty) { looks = 0; break; }
      for (const [id, set] of sets) {
        if (!set.dirty && !(set.look && looks > 0)) continue;
        if (!set.dirty) { looks--; lookAid.lookBuilds++; }
        set.look = false;
        const builtAt = performance.now();
        set.memoIdle = false;
        try {
          // a body's skin carries its breaks (pieces have none)
          const m = mortals.get(id);
          if (m && m.legsWait === "voxels") m.legsWait = false; // (remade with the voxels that came)
          const hs = m && skin ? Rig.hinges(rig, m.brk.list, set.voxels.values(), voxelMm || 25, m.brk.hinges) : null;
          const bodySkin0 = hs ? Rig.breakSkin(rig, skin, hs) : skin;
          // (beasts, slice 4: a beast's lower jaw on its own bone, Rig.jawSkin)
          const jawed = !!hs && !!Creature.stance(kindOf(id)) && !!Creature.row(kindOf(id)).bites;
          const bodySkin = jawed ? Rig.jawSkin(rig, bodySkin0, 0, jawPicks) : bodySkin0;
          const rigid = (npcs.has(id) || id === PLAYER || id >= Pieces.FIRST_LOOSE) && skin ? Cut.rigid(set, bodySkin, (voxelMm || 25) / 1000) : null;
          // (stats and builds, 1b: a standing body's figures shade it)
          // (blood, slice 1: and pales with blood lost, Stage.pallor; slice
          // 2: and its bands; weather, slice 6: and goes pale and blue with
          // cold, Cold.look: its look, lookNow, mixed in by the renderer)
          const lk = lookNow(id), bake = lookAid.bake || lk.bands.length > Render.MAX_BANDS;
          if (id === PLAYER) dollSetVer++; // (slice 5: the doll drawn anew)
          const shade = Voxels.look(bodyFigures.get(id));
          shadeBuilt.set(id, JSON.stringify(shade));
          // (items as matter, slice 3a-1: dressed in its armour first)
          // (perf 1: the armour's colours and shell are looks: none headless)
          // (performance pass, slice 5: kept with the set, Dressing; the
          // shell the same object while nothing by it changed)
          const shell = HEADLESS ? null : meshAid.whole ? dressSet(id, set) : dressKept(id, set);
          // (creatures 1b: and in its kind's colours)
          // (perf 1: headless, only which voxels show, for paint: Voxels.shownIndex, exposed's own test)
          const shownAt = HEADLESS ? Voxels.shownIndex(set, origins) : null;
          // (performance pass, slice 5: what was worked out last time kept
          // with the set, and only the voxels near its changes done again)
          const memo = HEADLESS || meshAid.whole ? undefined : set.memo || (set.memo = Voxels.cache());
          const exposedAt = performance.now();
          // (instant hits, slice 3: less the voxels a prediction hides, Hits.view)
          const meshSet = HEADLESS ? set : Hits.view(predictBook, id, set);
          // (body cosmetics: in its look's skin, eyes and painted scalp)
          const groom = HEADLESS ? null : groomOf(id, set);
          const bodyLook = groomLook(groom, kindLook(id, bake && (lk.pale > 0 || lk.bands.length || lk.cold > 0) ? { ...(shade || {}), ...lk } : shade));
          const exposed = HEADLESS ? null : Voxels.exposed(meshSet, origins, bodySkin, undefined, bodyLook, memo);
          set.dirty = false;
          meshAid.exposedMs += performance.now() - exposedAt;
          if (memo && meshAid.check) {
            meshAid.checked++;
            if (!sameMesh(exposed, Voxels.exposed(meshSet, origins, bodySkin, undefined, bodyLook))) meshAid.differ++;
          }
          lookAid.builds++;
          if (m) {
            const c = Hands.counts(set.voxels.values(), handParts[0], handParts[1]);
            for (let n = 0; n < 2; n++) handFull[n] = Math.max(handFull[n], c[n]);
            m.hands = [0, 1].map((n) => handParts[n] < 0 || Hands.there(c[n], handFull[n]));
          }
          if (hs) {
            // (the hinges before: a piece just cut from a hanging limb leaves from where it hung)
            if (hs !== m.brk.hinges) m.brk.was = m.brk.hinges;
            m.brk.hinges = hs;
            m.brk.stale = false;
            m.skin = bodySkin;
            m.rest = Rig.breakRest(rig, rest, hs, m.rest || undefined);
            if (jawed) Rig.jawRest(rig, m.rest, 0, m.rest);
          }
          if (rigid) {
            const instance = HEADLESS ? shownAt : instanceMap(set, exposed), voxels = Array.from(set.voxels.values()), shapeOrigins = origins;
            // (instant hits, slice 3: paint runs over the surface as the
            // server has it, not less what a prediction hides)
            const paintInstance = meshSet === set ? instance : Voxels.shownIndex(set, origins);
            const entry = {
              id, rigid, exposed, instance, voxels, shown: null, shownCount: 0, stale: true,
              placed: false, centre: [0, 0, 0], radius: 0, top: 0,
              // (performance pass, slice 5: made when paint first runs on it, not with every build)
              get shape() { return this.shaped || (this.shaped = Paint.shape(voxels, paintInstance, shapeOrigins)); },
              // (blood on armour) its armour's shell (what lies outside its
              // skin: plate, power armour) as drops meet it, or null
              shell: shell ? shellEntry(id, shell, bodySkin) : null,
            };
            if (id === PLAYER) playerBody = entry;
            else cuttable.set(id, entry);
          }
          showBody(id, set, exposed);
          Render.setLook(renderer, id, bake ? null : lk);
          if (bake) lookBaked.add(id); else lookBaked.delete(id);
          const shellAt = performance.now();
          // (slice 5: a shell kept, the same skin, not flush, already drawn: drawn as it is)
          const flush = !!shell && Creature.row(kindOf(id)).flush;
          if (shell && shell === shells.get(id) && bodySkin === set.shellSkin && !flush && drawn.has(SHELL + id) && !meshAid.check) meshAid.shellsKept++;
          else if (shell) {
            set.shellSkin = bodySkin;
            // (creatures 6: an automaton's shell is flush, shaded as the body's surface)
            // (slice 5: and its own memo, kept with the body's set; a flush shell has none)
            const shellMemo = meshAid.whole ? undefined : set.shellMemo || (set.shellMemo = Voxels.cache());
            const shellLook = Creature.row(kindOf(id)).flush ? { under: set } : undefined, shellShown = Voxels.exposed(shell, origins, bodySkin, undefined, shellLook, shellMemo);
            if (shellMemo && meshAid.check) {
              meshAid.checked++;
              if (!sameMesh(shellShown, Voxels.exposed(shell, origins, bodySkin, undefined, shellLook))) meshAid.differ++;
            }
            showBody(SHELL + id, shell, shellShown);
            shells.set(id, shell);
          } else if (shells.has(id)) {
            shells.delete(id);
            drawn.delete(SHELL + id);
            Render.dropBody(renderer, SHELL + id);
          }
          meshAid.shellMs += performance.now() - shellAt;
          // (body cosmetics) its grown hair, drawn as the shell is (the same
          // set drawn as it is while the same cells are kept)
          const hairSet = groom && groom.hair;
          if (hairSet) {
            const had = hairs.get(id);
            if (!(had && had.sig === groom.sig && had.skin === bodySkin && drawn.has(HAIR + id))) {
              showBody(HAIR + id, hairSet, Voxels.exposed(hairSet, origins, bodySkin));
              hairs.set(id, { set: hairSet, sig: groom.sig, skin: bodySkin });
            }
          } else if (hairs.has(id)) {
            hairs.delete(id);
            drawn.delete(HAIR + id);
            Render.dropBody(renderer, HAIR + id);
          }
          // (outfits) its outfit's voxels, drawn as its hair is
          const outfitSet = groom && groom.outfit;
          if (outfitSet) {
            const had = dressed.get(id);
            if (!(had && had.sig === groom.outfitSig && had.skin === bodySkin && drawn.has(OUTFIT + id))) {
              showBody(OUTFIT + id, outfitSet, Voxels.exposed(outfitSet, origins, bodySkin));
              dressed.set(id, { set: outfitSet, sig: groom.outfitSig, skin: bodySkin });
            }
          } else if (dressed.has(id)) {
            dressed.delete(id);
            drawn.delete(OUTFIT + id);
            Render.dropBody(renderer, OUTFIT + id);
          }
        } catch (e) {
          logOnce(`body ${id}`, e);
          set.dirty = false; // retried on its next change
        }
        const builtMs = performance.now() - builtAt;
        meshAid.builds++; meshAid.ms += builtMs; meshAid.longest = Math.max(meshAid.longest, builtMs);
        if (set.builtOnce) { meshAid.again++; meshAid.againMs += builtMs; } // (a set built before: a wound, armour, a look; not a body made or sent anew)
        set.builtOnce = true;
        set.builtAt = now;
      }
      // (after the performance pass) a body not rebuilt for MEMO_IDLE_MS
      // (a corpse, as a rule) lets its memos go (Voxels.forget): fifty
      // corpses' kept about 130 MB of small records, and every full
      // collection of the heap went over them. Its next build, if any, is
      // worked out whole, as it would be anyway; the same arrays.
      if (now - memoSweptAt >= 1000) {
        memoSweptAt = now;
        for (const set of sets.values()) {
          if (set.memoIdle || !(now - (set.builtAt || 0) >= MEMO_IDLE_MS)) continue;
          Voxels.forget(set.memo);
          Voxels.forget(set.shellMemo);
          set.memoIdle = true;
          meshAid.forgot++;
        }
      }
    }

    if (playerRec.settle && rig && playerRec.caps && playerBody) {
      // a connect: once its caps and its voxels are known (its legs counted
      // from them now, this frame's set), put in its posture at once, with
      // no fall replayed (lying forward: its stance is not stored)
      playerGoal = postureFor(playerRec, playerBody, Clone.STANDING, playerFlinch);
      if (playerRec.legsOf === playerBody) {
        Motion.settle(playerPose, playerGoal, Motion.fallOf(null));
        playerRec.settle = false;
      } else playerGoal = playerPose.posture ? playerPose.posture.to : Clone.STANDING;
    }
    for (const v of cuttable.values()) v.placed = false;
    if (playerBody) playerBody.placed = false;
    const bodies = [];
    // The player's standing eye height; third person follows the head once
    // the rig is known.
    let eye = [pos[0], pos[1] + Move.eye(), pos[2]];
    // (3D-4: while a stow or draw is made the moved item is shown in the
    // hand, then at rest, changing at the middle (Attack.stowShown); the
    // server's word is put back once the bodies are posed and drawn)
    const serverHolds = holds, serverStowed = stowed;
    if (Attack.stowRunning(playerMove, now)) ({ holds, stowed } = Attack.stowShown(playerMove, now, holds, stowed, PLAYER));
    let viewUp = UP; // (first person in a posture: rolled with the body)
    let posed = null;
    fp.angles = fp.bones = null;
    cb.f.angles = cb.f.bones = null;
    bowPosed.clear(); // (posed again below, each body that holds a bow: bowPose)
    if (rig) {
      const dt = Math.min(0.1, frameMs / 1000), t = now / 1000;
      // motion and its posture (blending from the pose last drawn), then
      // the sword arm's pose on top (the carried pose when no swing runs),
      // then the limits, the root kept off the floor (a swing from the
      // knees or the ground)
      playerPose.crouch = Crouch.posed(playerLow, fp.swing, now); // (Motion.angles: the root lowered, the feet kept; the crouch's or the dash's, sunk into a finishing blow or risen into a stomp)
      Motion.step(rig, posePlayer(pos, dt, t), dt);
      downAndLimp(playerRec, now);
      layFrom(PLAYER, playerPose, playerAngles); // (slice 2: a limp ended: down, eased from the ragdoll)
      playerPose.slope = slopeUnder(playerPose); // (prone and rising, slice 2)
      Motion.posture(rig, playerPose, playerGoal, dt, playerAngles, Down.span(playerDown));
      const angles = Motion.angles(rig, playerPose, playerAngles);
      // (the held weapon's carried pose, by the arm of the hand that holds
      // it; a two-handed one's shaft in the left hand too, while it can
      // hold it; a crumpled body's arms are its posture's; holding nothing,
      // the arms hang as motion has them, and a bare punch rises from there
      // and comes back to it: Hands.bareWeight; the fists' guard is never
      // posed on an arm that does not work: Hands.hang)
      // (in its grip: the two-handed guard, the one-handed spear's couched
      // carry; a two-handed sword's, mace's or morning star's handle in the
      // left hand under the right: Attack.offHand; the carried pose eased
      // across a change of grip or hand: Hands.carryBlend)
      // (a running swing keeps its own grip: Hands.swingCarried)
      // (two items, 3D-1: each carried at its own side, Attack.carry paired;
      // `carried` is then the one in use: the swinging hand's, else the
      // guarding hand's, Guard.hand, whose swing or guard poses its arm only)
      const playerPair = Weapons.pair(holds, PLAYER) && !wears(PLAYER);
      const playerGuardHand = playerPair ? Guard.hand(arms, holds, PLAYER) : null, playerGuardHands = guardHands(PLAYER);
      const carried = playerPair ? carriedBy(PLAYER, fp.swing ? fp.swing.hand : playerGuardHand) : Hands.swingCarried(carriedBy(PLAYER), fp.swing), held = carried && carried.held, row = carried && carried.row;
      const playerWorks = [armWorks(playerRec, 0), armWorks(playerRec, 1)];
      const playerGuardW = Guard.weight(playerGuard, now, raiseFor(PLAYER, now));
      const playerUpright = playerPose.posture.to === Clone.STANDING && playerPose.posture.u >= 1;
      if (playerPair && !crumpled()) carryPair(angles, PLAYER, !fp.swing && playerUpright ? playerPose.breath : null, playerGuardHands, playerGuardW);
      if (!playerPair || fp.swing) Hands.poseFists(rig, angles, fp.swing, now, row, held ? held.hand : undefined, carried ? carried.grip : undefined, bareKept, playerWorks, crumpled());
      // (F: the guard as far as it has risen, where the look puts it, on the
      // carried pose; none while a swing runs or crumpled; bare-handed or
      // gloved both forearms, an arm that does not work left hanging)
      // (tired, the carried weapon hangs lower, standing and with no swing
      // running: Hands.lower by Hands.carryLow; less as the guard rises; a
      // pair's each, carryPair)
      if (!playerPair && row && held && !fp.swing && !crumpled() && playerUpright && playerPose.breath) {
        Hands.lower(rig, angles, Hands.carrySide(Attack.style(row, carried.grip), held.hand), Hands.carryLow(playerPose.breath) * (1 - playerGuardW));
      }
      // (stage 3D-3: of two, every guarding hand's item, each its own arm
      // (both shields); and beside a swing of the other hand, which leaves
      // the guard up, the guarding arms raised on top of the swing's pose)
      const playerAim = () => Guard.aim({ over: Input.over(input), pitch: input.pitch, lookYaw: playerPose.look.yaw, hover, feet: player.p[1] - playerLow });
      const playerDrawn = Guard.drawn({ weight: playerGuardW, crumpled: crumpled(), swinging: !!fp.swing, pair: playerPair, lowered: !!fp.swing && swingLowers(PLAYER, fp.swing.hand) });
      const playerOf = (h) => carriedBy(PLAYER, h);
      if (playerDrawn === "each") Attack.guards(rig, angles, Guard.raised(playerGuardHands, playerOf), playerAim(), playerGuardW);
      else if (playerDrawn === "one") {
        const fists = Attack.guardFamily(row || null, carried ? carried.grip : undefined) === "fists";
        if (fists && !row) Hands.keep(angles, bareKept); // (bare: the arms as motion has them; the gloves': kept by poseFists)
        Attack.guard(rig, angles, row || null, held ? held.hand : "right", carried ? carried.grip : undefined, playerAim(), playerGuardW);
        if (fists) Hands.hang(angles, bareKept, playerWorks);
      } else if (playerDrawn === "beside") Attack.guards(rig, angles, Guard.raised(playerGuardHands, playerOf, fp.swing.hand), playerAim(), playerGuardW);
      // (3D-4: a stow or draw's arm, to the resting place and back, on top)
      if (playerMove && !crumpled()) Attack.stowPose(rig, angles, playerMove, now);
      Rig.clamp(rig, angles); // (in every case, as the clone's are)
      // (the live weapon, the force model's slice 1: with no swing, guard,
      // move or posture, the carried weapon trails the body's turn and the
      // view's pitch by its weight, Live.step, its arm turned by it,
      // Attack.lagArm; the view never waits for it. Overhead, the view's
      // pitch is not the fighter's: level. One item only: a pair is carried
      // as before)
      const playerLiveC = !crumpled() && playerUpright && !playerPair && row && held && !fp.swing && !Attack.stowRunning(playerMove, now) && !(playerGuardW > 0) ? { row, grip: carried.grip, hand: held.hand, weapon: held.weapon } : null;
      const playerLive = liveLag(PLAYER, playerLiveC, playerPose.yaw, Input.over(input) ? 0 : input.pitch, now, dt);
      if (playerLive) Attack.lagArm(rig, angles, liveStates.get(PLAYER).hand, playerLive.yaw, playerLive.pitch);
      // (the flail, slice 2: the chain's pull gives the arm toward the head, Flail.pull)
      const playerPull = !crumpled() && row && held ? flailPull(PLAYER, row, fp.swing ? fp.swing.hand : held.hand, playerBones, playerPose.yaw, dt) : null;
      if (playerPull) Attack.lagArm(rig, angles, playerPull.hand, playerPull.yaw, playerPull.pitch);
      // (a clash's give: the weapon arm pushed along the knock, before the
      // left hand follows it; none, not a bit changed: Attack.give; knocked
      // open, thrown along the blow instead, or parried, thrown wide to its
      // weapon hand's side, each its own distance: Guard.openGive)
      const playerGive = Bout.giving(fp.give, now, giveMs), playerOpen = Guard.openGive(playerGuard, now);
      const playerRoot0 = { yaw: playerPose.yaw, pitch: angles.pitch, roll: angles.roll };
      // (of two, a clash gives at the met item's hand: `give.hand`, 3D-1)
      const gc = playerPair && fp.give && fp.give.hand ? carriedBy(PLAYER, fp.give.hand) || carried : carried, gRow = gc && gc.row;
      if (playerOpen && row && !crumpled()) Attack.give(rig, angles, row, fp.swing ? fp.swing.hand : held.hand, playerRoot0, playerOpen.dir, playerOpen.amount, playerOpen.metres);
      else if (playerGive > 0 && gRow && !crumpled()) Attack.give(rig, angles, gRow, gc !== carried ? gc.hand : fp.swing ? fp.swing.hand : held.hand, playerRoot0, fp.give.dir, playerGive, giveM);
      const second = !crumpled() && row && playerLeftHand() ? carried.second : null;
      if (second === "twoHands") Attack.twoHands(rig, angles, row, playerLeftHold, now);
      else playerLeftHold.w = playerLeftHold.t = undefined; // (taken up again at once)
      if (second === "offHand") Attack.offHand(rig, angles, row, playerOffHold, now);
      else playerOffHold = {}; // (taken up again with a fresh hold: eased on)
      Hands.carryBlend(playerCarry, crumpled() ? null : playerPair ? pairList(PLAYER) : carried ? { item: held.id, hand: carried.hand, grip: carried.grip } : null, !!fp.swing, angles, now);
      // (the bow, slice 1b: held in both hands, upright, the draw's pose
      // over all of that: Bow.pose)
      bowPose(PLAYER, angles, bowAim(standEye || player.p), playerPose.yaw, !crumpled() && playerUpright && !Attack.stowRunning(playerMove, now), now);
      gunPose(PLAYER, angles, bowAim(standEye || player.p), playerPose.yaw, !crumpled() && playerUpright && !Attack.stowRunning(playerMove, now) && !fp.swing, now); // (firearms, slice 1)
      Motion.floor(rig, playerPose, angles);
      // drawn (and struck, cut and bled from) where its posture puts it; a
      // fully broken limb hangs from its break
      Motion.root(playerPose, angles, playerRoot);
      if (!crumpled()) grabArms(PLAYER, angles, playerRoot, dt); // (grappling, slice 1: a holding hand on what it holds)
      // (bodies, slice 1: limp, the ragdoll's pose in its place)
      if (limpFrame(PLAYER, Down.limp(playerDown), player.p, playerPose, angles, playerRoot, playerBody, playerBones, player.v, dt, now)) { player.v[0] = player.v[2] = 0; }
      if (DM && !HOST) dmPublish(now);
      // (the tower, Ed 2026-12-17) a fall past the deadly height: the arms
      // windmill, the legs kick, and it screams all the way down
      {
        const dread = Fall.dread(playerFallState, player.p[1], Number(tuningValues["fall.lethal_mm"]) / 1e6);
        if (dread > 0 && !deaths.has(PLAYER)) {
          Rig.clamp(rig, Fall.flail(angles, dread, now / 1000));
          if (!(now < screamDue)) {
            speak(PLAYER, { gesture: "severed", intensity: 1 }, now);
            screamDue = now + 750 + Math.random() * 350;
          }
        }
      }
      const bones = playerBones = Rig.matrices(rig, playerRoot, angles, playerBones || new Float32Array(16 * (rig.bones.length + Rig.BREAK_BONES)));
      Rig.hinge(rig, playerRec.brk.hinges, bones, dt);
      posed = { angles, bones };
      fp.angles = angles;
      fp.bones = bones;
      // off its feet beside the clone, its head is kept out of the clone's
      // hull: the body is eased back along its facing (it falls short), at
      // most HEAD_PUSH m/s; standing, nothing here runs
      if (playerPose.posture && playerPose.posture.to !== Clone.STANDING && head >= 0 && sets.has(CLONE) && cb.top !== null) {
        const back = [Math.sin(playerRoot.yaw), Math.cos(playerRoot.yaw)];
        const d = Mortal.headClear([bones[16 * head + 12], bones[16 * head + 14]], [cb.state.pos[0], cb.state.pos[2]], back, Move.BODY_RADIUS + HEAD_MARGIN);
        const step = Math.min(d, HEAD_PUSH * dt);
        // (held inside the field, where its moves still go: placeShove)
        if (step > 0) placeShove(player.p, player.prev, [back[0] * step, back[1] * step], limitNow());
      }
      const hb = fp.swing && fp.swing.hand === "left" ? leftHandBone : handBone; // (the swinging hand)
      if (fp.heard && hb >= 0) noiseAt("swing", [bones[16 * hb + 12], bones[16 * hb + 13], bones[16 * hb + 14]], undefined, PLAYER, 1, swingFacts(fp.swing, now));
      fp.heard = false;
      swingLoosed(fp, bones, hb, PLAYER, now);
      breathNoise(playerWind, bones, now); // (gasping: heard at its chest)
      // Third person looks at the head; first person keeps the steady
      // standing eye, with only a small footfall bob, leaning forward and
      // down over the feet looking down (Camera), and out of the head as
      // third person has it once the body is in (or going to) a posture
      // other than standing, the view rolled with the body; overhead keeps
      // the standing eye (the camera is its own, and the clone looks at this).
      const pp = playerPose.posture, posing = pp.to !== Clone.STANDING || pp.u < 1;
      eyeDown = Mortal.eyeDown(eyeDown, pp);
      if (Input.over(input)) {
        // (no bob, no lean)
      } else if (!input.third && posing && head >= 0) {
        // (going down from its feet the eye moves from the standing one to
        // the head's over the stumble, Mortal.eyeShare; R stands it at once)
        const at = [bones[16 * head + 12], bones[16 * head + 13] + EYE_ABOVE_HEAD, bones[16 * head + 14]];
        const k = Mortal.eyeShare(pp, eyeDown), up = Mortal.up(playerRoot.yaw, playerRoot.roll);
        if (k < 1) {
          eye[1] += Motion.eyeBob(playerPose) + Motion.eyeBreath(playerPose.breath) - playerPose.crouch; // (going down from a crouch: from the crouched eye)
          const stand = firstEye(eye, wears(PLAYER));
          eye = stand.map((v, j) => v + (at[j] - v) * k);
          viewUp = UP.map((v, j) => v + (up[j] - v) * k);
        } else {
          eye = at;
          viewUp = up;
        }
      } else if (!input.third) {
        // (crouched or dashing, the eye as far down as the body; breathing
        // hard, it sinks a little breathing out: Motion.eyeBreath)
        eye[1] += Motion.eyeBob(playerPose) + Motion.eyeBreath(playerPose.breath) - playerPose.crouch; // (fix-ups 4.5: the body's drop as posed, sunk into a finishing blow or risen into a stomp: Crouch.posed)
        eye = firstEye(eye, wears(PLAYER));
      } else if (head >= 0) eye = [bones[16 * head + 12], bones[16 * head + 13] + EYE_ABOVE_HEAD, bones[16 * head + 14]];
      standEye = eye; // (the armour stand, 6d: where the look at a mannequin starts)
      if (sets.has(PLAYER)) {
        if (playerBody) placeBody(playerBody, bones); // where drops meet it
        const gloves = wears(PLAYER);
        bodies.push({ id: PLAYER, bones, rest: playerRec.rest || rest, hide: hideOf(input.view === "first", gloves), shadowHide: hideOf(false, gloves) }); // (L1: its shadow has a head)
        if (gloves) drawGloves(bodies, PLAYER_GLOVES, bones, playerGloveBones, playerRec);
        // the held weapon in the hand that holds it, in every view, drawn
        // with its grip's shape (the one-handed spear's `spear-1h` model);
        // another weapon in the hand takes the old one's stains with it; the
        // same weapon in another grip keeps its stains, moved to the shape
        // drawn (kept per weapon in its own model's cells, as the rack and
        // the floor draw it: Paint.swapBlade, shapeRows)
        // (two items, 3D-1: the right's on body 100, which takes the
        // stains, and the left's on PLAYER_OFF, wearing its kept ones)
        const main = playerPair ? carriedBy(PLAYER, "right") : carried, mainHeld = main && main.held;
        const weapon = main && main.row;
        const heldKey = mainHeld ? `${mainHeld.id}:${main.model}` : null;
        if (heldKey !== bladeHeld) {
          // the old item keeps its stains (on the rack, and when taken again)
          const to = mainHeld ? mainHeld.id : null, rows = mainHeld ? modelRows(main) : 0;
          if (inRing()) bladeStore.fill(to); // (the ladder, slice 6: its blood from before a reload)
          Paint.swapBlade(paint, bladeKept, to, bladeRows, rows);
          bladeKept = to;
          bladeRows = rows;
          bladeHeld = heldKey;
          bladeItem = mainHeld ? mainHeld.id : null;
          rewear();
        }
        if (weapon && showItem(SWORD, mainHeld.id, main.model, modelRows(main), false)) {
          noteHeld(PLAYER, main, liveRoll(PLAYER, weapon, Attack.itemMatrix(rig, bones, weapon, (voxelMm || 25) / 1000, swordBones, mainHeld.hand), mainHeld.hand));
          gunMatrix(PLAYER, mainHeld.id, bones, swordBones); // (firearms: the gun along the look)
          if (!bowShown(PLAYER)) bodies.push({ id: SWORD, bones: swordBones, rest: swordRest, hide: NO_HIDE }); // (a bow in the pose: bowDrawPosed)
        }
        bowDrawPosed(bodies, PLAYER, bones, playerPose.yaw);
        const off = playerPair ? carriedBy(PLAYER, "left") : null;
        if (off && off.row && showItem(PLAYER_OFF, off.held.id, off.model, modelRows(off), true)) {
          noteHeld(PLAYER, off, Attack.itemMatrix(rig, bones, off.row, (voxelMm || 25) / 1000, playerOffBones, off.held.hand));
          gunMatrix(PLAYER, off.held.id, bones, playerOffBones); // (firearms: the gun along the look)
          bodies.push({ id: PLAYER_OFF, bones: playerOffBones, rest: swordRest, hide: NO_HIDE });
        }
        drawStowed(bodies, PLAYER, PLAYER_STOWED, bones, playerStowedBones); // (3D-4: at the hip or on the back)
        drawBelt(bodies, PLAYER, bones); // (blood, slice 2)
        drawRig(bodies, PLAYER, bones); // (the gun range, slice 2)
        drawFrags(bodies, PLAYER, bones); // (crippling, round 2)
        drawHung(bodies, PLAYER, bones); // (inventory, slice 1)
      }
      // (deathmatch, slice 2) each npc posed and drawn, by the one wiring
      const npcPose = () => {
        if (!cb.t && !cb.puppet) return;
        const { decision, aid, cloneStands, cloneLegs, lodgedK } = cb.t || {};
        if (sets.has(cb.id)) {
          const clonePair = Weapons.pair(holds, cb.id) && !wears(cb.id); // (two items, 3D-1)
          // (deathmatch, slice 3: a puppet as its page posed it, a moment ago)
          if (cb.puppet) { if (!puppetSet(cb, now)) return; } else {
          // its place: facing the player, edging away when they come close, at
          // its posture's pace; its root then feeds motion as the player's does
          // (the last blow fells it its way)
          const cloneLegsPosture = postureFor(cb.rec, cuttable.get(cb.id), cb.state.posture, cb.flinch);
          // (the readout and bodies, slice 2: its state on the ground by the
          // player's rule, Down; its mind asks as the player's keys do: up
          // whenever it can (unless it is putting out a fire), a crawl when it
          // cannot and wants to go somewhere; asked to roll (hazard's save, a
          // fire on it), it lies down (crouch and a dash) and then rolls)
          const cloneDown = downOf(cb.id);
          {
            const rollAsk = fighting && !cb.f.locked && !!(decision && decision.roll);
            const goes = fighting && !!(decision && decision.goal) && Math.hypot(decision.goal[0] - cb.state.pos[0], decision.goal[1] - cb.state.pos[2]) > 0.3;
            const y = cb.state.yaw, rollDue = rollAsk && !(Down.rolling(cloneDown) || cloneDown.state === Down.LIMP);
            downFrame(cb.id, cb.f.locked ? Clone.CRUMPLED : cloneLegsPosture, {
              move: (a) => !cb.f.locked && !rollAsk && (a.rise || goes),
              crouch: rollDue && cloneDown.state < Down.LIMP,
              dashDir: rollDue ? [Math.cos(y), -Math.sin(y)] : null,
            }, cb.rec, cb.wind, cb.bones, now);
          }
          const posture = cb.f.locked ? Clone.CRUMPLED : cloneDown.state; // (its pace's: Clone.SPEEDS's, the crawl's)
          const cloneDrawn = Down.motion(cloneDown); // (what it is drawn in)
          // (fighting: walking to its mind's goal, facing where it says, at
          // clone.walk_mm_s standing; passive: today's knobs, evading)
          // (crouched, at most the crouch's pace)
          // (its feet's pace, when they set one: circling, following)
          // (stage 3E-4: running, at clone.run_mm_s, slower tired and a walk
          // gasping, as the player's run: Wind.moveInput's rule)
          // (slice 4: its walk and run × its burden's step, Move.burden, as the player's)
          const cloneStep = burdenOf(cb.id).step, cloneWalkK = mindKnobs.walk * cloneStep, cloneRunK = cloneRunSpeed * cloneStep;
          // (blood, slice 1: woozy, no run and a slower walk, Stage.moveInput's)
          const cloneWoozy = paceOf(cb.id);
          const runs = fighting && !!decision.run && !Wind.gasping(cb.wind, now) && cloneRunK > cloneWalkK && !(cloneWoozy > 0) && !(cloneLegs > 0); // (slice 3: limping, no run)
          const walk00 = (runs ? cloneWalkK + (cloneRunK - cloneWalkK) * windStrength(cb.id, now) : Number.isFinite(decision.pace) ? Math.min(cloneWalkK, decision.pace) : cloneWalkK) * coldPace(cb.id, now); // (weather, slice 6: chilled, slower; numb, it stumbles)
          const walk0w = cloneWoozy > 0 ? Math.min(walk00, Stage.moveInput({}, cloneWoozy, cloneWalkK).cap) : walk00;
          const walk0 = cloneLegs > 0 ? Math.min(walk0w, Lodged.limpCap(cloneWalkK, cloneLegs, lodgedK.legPm)) : walk0w; // (slice 3: the limp)
          const walk1 = cb.crouch.drop > 0 || Guard.opened(cb.guard, now) ? Math.min(walk0, crouchKnobs.speed) : walk0;
          // (the force model, slice 1: near the player's live weapon, held
          // where it would walk onto it, it creeps and does not dash in: Live.wary)
          const playerBlade = liveTrackers.get(PLAYER) && liveTrackers.get(PLAYER).prev;
          const wary = fighting && aid !== 2 && Live.wary(cb.state.pos, playerBlade, Live.BODY_REACH, decision && decision.goal ? [decision.goal[0], 0, decision.goal[1]] : null);
          const walk = wary ? Math.min(walk1, Live.CREEP) : walk1;
          const dashOrder = wary && cb.dashOrder && cb.dashOrder.toward ? undefined : cb.dashOrder;
          // (a blow stopped on its guard pushes it back, as the player's,
          // held inside its own walk's limit)
          const cloneFrom = cb.state.pos.slice(); // (where it stood: the place holds its step, placeClone)
          placeShove(cb.state.pos, null, Guard.pushStep(cb.guard, prev, now, giveMs), Clone.LIMIT);
          // (fighting, it turns no faster nor slower than the player's body,
          // Overhead's over_turn; within its own swing at its old rate, so a
          // slash is not swept wider by a spin: clone fix 3)
          // (T's dash order, either mode: R4, R5)
          // (the arena, slice 3: its goal by its way over the place, Nav.route:
          // straight when it can walk there on one level, else the next
          // waypoint, a jump at its edge; never down more than its legs take,
          // unless it flees or you are below and it is losing; with a bow the
          // high ground, against yours from cover to cover: cloneGoal)
          const routed = fighting && decision.goal ? cloneGoal(decision, now) : null;
          // (beasts, slice 1: a beast held in its stance stands where it is;
          // slice 2: unless its mind walks it, beastWants)
          const beastStill = !!Creature.stance(kindOf(cb.id));
          // (slice 2: on its feet, its own mind walks it, dogMind)
          // (slice 5: a deer's own mind; a hungry dog's, with the deer it
          // hunts as its foe, asPrey)
          const beastMoves = beastStill && !cb.f.locked && !Down.limp(cloneDown) && !beastFalls(cb.id, cb.rec);
          const prey = beastMoves && Creature.row(kindOf(cb.id)).bites ? preyFor(cb, now) : null;
          const beastWants = !beastMoves ? null : !Creature.row(kindOf(cb.id)).bites ? deerMind(cb, now) : prey ? asPrey(prey, () => dogMind(cb, now)) : dogMind(cb, now);
          if (cb.dog) cb.dog.on = !!beastWants;
          if (beastWants && beastWants.bite) (prey ? asPrey(prey, () => dogBite(cb, now)) : dogBite(cb, now)); // (slice 3)
          if (beastWants && beastWants.shake) dogShake(cb, beastWants.shake, now); // (slice 4)
          const moved = beastStill ? (beastWants ? Clone.step(cb.state, dt, player.p, posture, { goal: beastWants.goal, face: beastWants.face, walk: beastWants.walk, crawl: 0 }) : { yaw: cb.state.yaw, speed: 0, travel: [0, 1] }) : Clone.step(cb.state, dt, fighting && cb.sensed ? cb.sensed.other.pos : player.p, posture, fighting ? { goal: stepPlanted(cb.f) ? null : routed ? routed.goal : decision.goal, face: routed && routed.face !== undefined ? routed.face : decision.face, walk, crawl: downKnobs.crawlSpeed, turn: cb.f.swing ? undefined : cam.over_turn * Math.PI / 180 } : { ...cloneKnobs, crawl: downKnobs.crawlSpeed }, undefined, dashOrder);
          setWaterHow(cb.id, cb.wind, cb.f.locked, cb.pose.down, now);
          placeClone(cloneFrom, dt, routed && routed.jump);
          // (the arena, slice 2: its landing by the player's rule: landed)
          landed(cb.id, cb.fallState, cb.state.pos, !cb.walker.air, !!cb.guard.push, cloneStands, () => Clone.target(cb.state, cb.angles, cb.root, cb.id).pose);
          sendWet(cb.id, cb.state.pos, cb.wind, cb.f.locked, now);
          sendHeat(cb.id, cb.state.pos, cb.wind, cb.pose.down, cb.f.locked, now); // (hazards, slice 3: one rule for both)
          tellPoise(cb.id, cb.state.pos, { swing: cb.f.swing, dash: !!cb.state.dash, low: cb.crouch.drop > 0 }, now); // (solid bodies, slice 4)
          cb.dashOrder = undefined;
          cb.ran = runs && moved.speed > cloneWalkK + 0.05; // (faster than its walk: a run, paid next frame)
          // its test dashes paid for as the player's (at its burden's cost; a
          // gasp one leaves due starts once it is over), its duck and lean as
          // the player's
          cb.paid = Wind.paid(cb.wind, { dashes: cb.state.dashes, hops: 0 }, cb.paid, now, windKnobs, burdenOf(cb.id).dashCost);
          if (!cb.state.dash) Wind.dashEnded(cb.wind, now, windKnobs);
          cb.dashDrop = Crouch.dashFrame(cb.dashDrop, { boost: cb.state.dash, alpha: 1, tickMs: 0, totalMs: Move.C.BOOST_MS, depth: dashDropM, travel: cb.pose.travel, frameMs: dt * 1000 });
          cb.pose.boost = toward(cb.pose.boost, cb.state.dash ? 1 : 0, BOOST_RAMP * dt);
          cb.pose.yaw = moved.yaw;
          cb.pose.speed = moved.speed;
          cb.pose.stride = cb.state.stride;
          cb.pose.travel[0] = moved.travel[0];
          cb.pose.travel[1] = moved.travel[1];
          // (not while its own swing runs: its arm is the swing's)
          // (nor while it fights: the demo and fighting are exclusive)
          if (cb.id === CLONE && !fighting && !input.panel && input.held.has("KeyJ") && !cb.f.swing) {
            demoT += dt;
            // the demo's angles stand in for the clone's own (a strike sends them)
            const a = Motion.demo(rig, demoT, demoAngles);
            for (const key in rig.joints) cb.angles[key].set(a[key]);
            cb.angles.lift = a.lift || 0;
            cb.angles.pitch = cb.angles.roll = 0;
          } else {
            demoT = 0;
            cb.pose.t = t;
            downAndLimp(cb.rec, now);
            // its head (as last drawn) turns toward the player's eyes while
            // it is awake, and comes back to rest when it is not
            if (!cb.rec.aware) {
              const k = Math.min(1, LOOK_EASE * dt);
              cb.pose.look.yaw -= cb.pose.look.yaw * k;
              cb.pose.look.pitch -= cb.pose.look.pitch * k;
            } else if (cb.head) lookAt(cb.pose, cb.head, fighting ? sensedHead(eye) : eye); // (fighting: at the player's head, not the camera; with its senses, where it thinks it is)
            cb.pose.crouch = Crouch.posed(Crouch.lower(cb.crouch.drop, cb.dashDrop), cb.f.swing, now); // (Motion.angles, as the player's: its crouch or its dash's duck, sunk into a finishing blow or risen into a stomp)
            Motion.step(rig, cb.pose, dt);
            // its posture, blending (the stumble) from the pose last drawn
            layFrom(cb.id, cb.pose, cb.angles); // (slice 2: a limp ended: down, eased from the ragdoll)
            cb.pose.slope = slopeUnder(cb.pose); // (prone and rising, slice 2)
            Motion.posture(rig, cb.pose, cloneDrawn, dt, cb.angles, Down.span(cloneDown));
            Motion.angles(rig, cb.pose, cb.angles);
            // the sword carried as the player carries it, the last blow's
            // flinch, the root kept off the floor
            // (in the grip its holds say: Clone.finish; eased across a change
            // of grip or hand, as the player's)
            // (its swing, when one runs, as the player's: Clone.finish with it,
            // in the grip the swing keeps: Hands.swingCarried)
            // (two items, 3D-1: the one in use is the swinging hand's, else
            // its weapon hand's; each carried at its side by Clone.finish,
            // given the arms rows; the guard in the hand Guard.hand picks)
            const cg = clonePair ? null : Weapons.held(holds, cb.id) && wears(cb.id) ? carriedBy(cb.id) : null;
            const cloneGuardHand = Guard.hand(arms, holds, cb.id);
            const cc = clonePair ? carriedBy(cb.id, cb.f.swing ? cb.f.swing.hand : Clone.weapon(holds, cb.id, arms).hand) : carriedBy(cb.id), lies = cb.pose.posture && cb.pose.posture.to >= Clone.DRAGGING;
            const sc = Hands.swingCarried(cc, cb.f.swing);
            cb.pose.armsWork = [armWorks(cb.rec, 0), armWorks(cb.rec, 1)];
            const cloneGive = Bout.giving(cb.f.give, now, giveMs), cloneOpen = Guard.openGive(cb.guard, now); // (a clash's: Clone.finish; knocked open or parried, thrown instead, its own distance)
            // (of two: knocked open, the guarding item's arm; a clash's give, the met item's)
            const gives = clonePair ? carriedBy(cb.id, cloneOpen ? cloneGuardHand : cb.f.give && cb.f.give.hand) : null;
            const giveAt = gives ? { hand: gives.held.hand, row: gives.row } : {};
            cb.pose.give = cloneOpen ? { dir: cloneOpen.dir, amount: cloneOpen.amount, metres: cloneOpen.metres, ...giveAt } : cloneGive > 0 ? { dir: cb.f.give.dir, amount: cloneGive, metres: giveM, ...giveAt } : null;
            // (B: its guard as far as it has risen, toward its own look: Clone.finish;
            // the guarding item's hand and row always named, Guard.hand's)
            const cloneGuardW = Guard.weight(cb.guard, now, raiseFor(cb.id, now));
            const guards = cloneGuardHand ? cg || carriedBy(cb.id, cloneGuardHand) : null;
            const guardAt = guards ? { hand: cloneGuardHand, row: guards.row, grip: guards.grip } : {};
            // (stage 3D-3: every further guarding item, `also` (both shields);
            // `beside`: a swing of the other hand runs, which leaves it up)
            const also = Guard.raised(guardHands(cb.id), (h) => carriedBy(cb.id, h), cloneGuardHand);
            cb.pose.guard = Guard.posed({
              aim: cb.wardAim || Guard.aim({ over: false, pitch: cb.pose.look.pitch, lookYaw: cb.pose.look.yaw, hover: null, feet: 0 }), weight: cloneGuardW, at: guardAt, also,
              swinging: !!cb.f.swing, pair: clonePair, lowered: !!cb.f.swing && swingLowers(cb.id, cb.f.swing.hand),
            });
            // (the live weapon, slice 1: its carried weapon trails its own
            // turning, and its look's pitch (at the player's head), as the
            // player's does; Clone.finish turns its arm)
            const cloneLiveC = !clonePair && !lies && sc && sc.held && !cb.f.swing && !(cloneGuardW > 0) && (!cb.pose.posture || cb.pose.posture.to === Clone.STANDING) ? { row: sc.row, grip: sc.grip, hand: sc.hand, weapon: sc.held.weapon } : null;
            const cloneLive = liveLag(cb.id, cloneLiveC, cb.pose.yaw, cb.pose.look.pitch, now, dt);
            cb.pose.live = cloneLive ? { hand: liveStates.get(cb.id).hand, yaw: cloneLive.yaw, pitch: cloneLive.pitch } : null;
            // (the flail, slice 2: the chain's pull on its arm, as the player's; Clone.finish turns it)
            cb.pose.spin = !lies && sc && sc.held ? flailPull(cb.id, sc.row, cb.f.swing ? cb.f.swing.hand : sc.hand, cb.bones, cb.pose.yaw, dt) : null;
            Clone.finish(rig, cb.pose, cb.angles, holds, cb.flinch, now, sc ? sc.row : null, !!sc && !!sc.second, sc ? sc.grip : undefined, cb.f.swing, cb.id, arms);
            Hands.carryBlend(cb.carry, lies ? null : clonePair ? pairList(cb.id) : cc ? { item: cc.held.id, hand: cc.hand, grip: cc.grip } : null, !!cb.f.swing, cb.angles, now);
            // (the bow, slice 1b: the same pose as the player's, from its own
            // draw (none yet: it does not shoot), along its look)
            {
              const ly = cb.pose.look.yaw, lp = cb.pose.look.pitch, sy = Math.sin(cb.pose.yaw + ly), cy = Math.cos(cb.pose.yaw + ly);
              bowPose(cb.id, cb.angles, [-sy * Math.cos(lp), Math.sin(lp), -cy * Math.cos(lp)], cb.pose.yaw, !lies && !cb.f.swing && (!cb.pose.posture || cb.pose.posture.to === Clone.STANDING), now);
              gunPose(cb.id, cb.angles, [-sy * Math.cos(lp), Math.sin(lp), -cy * Math.cos(lp)], cb.pose.yaw, !lies && !cb.f.swing && (!cb.pose.posture || cb.pose.posture.to === Clone.STANDING), now); // (firearms, slice 1: the same pose)
            }
            // (stage 3E-3: helpless, cowering or pleading, its free working
            // arms, waist and head, Cower.pose: a pose only, never a guard; a
            // held item stays carried; on the floor, its posture's own)
            if (fighting && !cb.f.swing) Cower.pose(rig, cb.angles, cb.cower, { works: cb.pose.armsWork, held: [0, 1].map((n) => !!(holds && holds.get(`${cb.id}:${n}`))), lying: lies || cb.f.locked, t });
            // (beasts, slice 1: a dog is held in its stance, the pose its
            // voxels were sculpted in; drawn, struck and cut so)
            if (cb.dog) cb.dog.feedA = (cb.dog.feedA || 0) + ((cb.dog.on && ((cb.dog.feeding && cb.dog.feeding.down) || cb.dog.grazing) ? 1 : 0) - (cb.dog.feedA || 0)) * Math.min(1, dt * 4);
            Creature.hold(kindOf(cb.id), cb.angles, cb.dog && cb.dog.on ? { stride: cb.state.stride, speed: cb.pose.speed, wiggle: cb.dog.wiggle, feed: cb.dog.feedA, t: now / 1000, lunge: cb.dog.lungeAt ? Math.max(0, Math.sin(Math.PI * Math.min(1, (now - cb.dog.lungeAt) / DOG.lungeMs))) : 0 } : null);
          }
          // drawn (and struck, cut and bled from) where its posture puts it
          Motion.root(cb.pose, cb.angles, cb.root);
          // (bodies, slice 1: limp, the ragdoll's pose in its place)
          limpFrame(cb.id, cb.f.locked || Down.limp(cloneDown) || beastFalls(cb.id, cb.rec), cb.state.pos, cb.pose, cb.angles, cb.root, cuttable.get(cb.id), cb.bones, velOf(cb.id, cb.state.pos, dt), dt, now);
          // the stance keeps the tilt of the posture it is settling into (so
          // a reload during the fall comes back lying the way it fell)
          const cp = cb.pose.posture;
          cb.state.pitch = cp.to === 0 ? 0 : cp.pitch || 0;
          cb.state.roll = cp.to === 0 ? 0 : cp.roll || 0;
          const told = Clone.report(cb.state, now);
          if (told && net && net.send(told)) Clone.sent(cb.state, told, now);
          }
          if (!cb.puppet && !cb.f.locked) grabArms(cb.id, cb.angles, cb.root, dt); // (grappling, slice 1)
          cb.bones = Rig.matrices(rig, cb.root, Rig.clamp(rig, cb.angles), cb.bones || new Float32Array(16 * (rig.bones.length + Rig.BREAK_BONES)));
          // a fully broken limb hangs from its break (drawn, struck at, bled
          // from and painted so; the pose sent is the one unbroken)
          Rig.hinge(rig, cb.rec.brk.hinges, cb.bones, dt);
          if (head >= 0 && Creature.stance(kindOf(cb.id)) && Creature.row(kindOf(cb.id)).bites) Rig.jawTurn(rig, cb.bones, head, JAW_HINGE, jawAngle(cb, now)); // (beasts, slice 4)
          if (head >= 0) {
            cb.head = cb.head || [0, 0, 0];
            for (let k = 0; k < 3; k++) cb.head[k] = cb.bones[16 * head + 12 + k];
          }
          cb.f.angles = cb.angles; // (its cut's, below)
          cb.f.bones = cb.bones;
          const chb = cb.f.swing && cb.f.swing.hand === "left" ? leftHandBone : handBone; // (the swinging hand)
          if (cb.f.heard && chb >= 0) noiseAt("swing", [cb.bones[16 * chb + 12], cb.bones[16 * chb + 13], cb.bones[16 * chb + 14]], undefined, cb.id, 1, swingFacts(cb.f.swing, now));
          cb.f.heard = false;
          swingLoosed(cb.f, cb.bones, chb, cb.id, now);
          breathNoise(cb.wind, cb.bones, now);
          const cv = cuttable.get(cb.id);
          if (cv) {
            placeBody(cv, cb.bones); // where the cut and the preview find it
            if (cv.placed) cb.top = cv.top - cb.pose.pos[1];
          }
          const gloves = wears(cb.id);
          bodies.push({ id: cb.id, bones: cb.bones, rest: cb.rec.rest || rest, hide: hideOf(false, gloves), bound: DM && cv && cv.placed ? { centre: cv.centre, radius: cv.radius + 0.5 } : null });
          if (gloves) drawGloves(bodies, cb.draw.gloves, cb.bones, cb.gloveBones, cb.rec);
          // its weapon in the hand that holds it, drawn while the server says
          // it holds it (where the one it held last would be, in the hand it
          // was in: where a dropped one starts)
          // (in its grip's shape: the one-handed spear's `spear-1h` model)
          // (two items, 3D-1: the right's on cb.draw.sword, the left's on
          // cb.draw.off; each hand's last item followed, noteHeld)
          const held = Weapons.held(holds, cb.id), cc = held ? (clonePair ? carriedBy(cb.id, "right") : carriedBy(cb.id)) : null;
          const coff = clonePair ? carriedBy(cb.id, "left") : null;
          if (cc) noteHeld(cb.id, cc, null);
          if (coff) noteHeld(cb.id, coff, null);
          followHeld(cb.id, cb.bones);
          const rc = cc && lastHeld.get(cb.id)[cc.held.hand], ro = coff && lastHeld.get(cb.id)[coff.held.hand];
          if (cb.puppet) puppetGun(cb.id, cb.bones); // (deathmatch: its gun along its look, not carried as a blade)
          if (rc && rc.at) gunMatrix(cb.id, cc.held.id, cb.bones, rc.bones); // (firearms: the gun along the look)
          if (ro && ro.at) gunMatrix(cb.id, coff.held.id, cb.bones, ro.bones);
          if (rc && rc.at && showItem(cb.draw.sword, cc.held.id, cc.model, modelRows(cc), false) && !bowShown(cb.id)) bodies.push({ id: cb.draw.sword, bones: rc.bones, rest: swordRest, hide: NO_HIDE });
          bowDrawPosed(bodies, cb.id, cb.bones, cb.pose.yaw); // (slice 1b)
          if (ro && ro.at && showItem(cb.draw.off, coff.held.id, coff.model, modelRows(coff), false)) bodies.push({ id: cb.draw.off, bones: ro.bones, rest: swordRest, hide: NO_HIDE });
          drawStowed(bodies, cb.id, cb.draw.stowed, cb.bones, cb.stowedBones); // (3D-4)
          drawBelt(bodies, cb.id, cb.bones); // (blood, slice 2)
          drawRig(bodies, cb.id, cb.bones); // (the gun range, slice 2)
          drawFrags(bodies, cb.id, cb.bones); // (crippling, round 2)
          drawHung(bodies, cb.id, cb.bones); // (inventory, slice 1)
        } else for (const r of Object.values(lastHeld.get(cb.id))) if (r) r.at = null; // (not drawn: a dropped one falls from its place)
      };
      for (const n of npcs.values()) drive(n, npcPose);
      if (HOST) dmPublish(now);
    }
    atFrame(now); // (rules as data, slice 2: the duel's poses, for its falls)
    layersFrame(now, frameMs, playerState); // (the sound project, extra layers)
    holds = serverHolds;
    stowed = serverStowed;
    if (rig) {
      // the pieces move on (a walk nudges those at rest), and say where they came to rest
      const metres = (voxelMm || 25) / 1000;
      // a weapon just dropped is where the clone's was until it is released
      // (one the player put down falls at its feet, a little ahead; one its
      // hand let go falls from that hand)
      // (one from a body no cut strikes falls at once: Bout.holding)
      const cuts = running();
      // (each from the hand that held it: dropFrom, 3D-1)
      const dropClaims = new Map(bodyIds().map((id) => [id, new Set()]));
      // (dropped gear lies where it fell: another fighter's item starts from
      // that fighter's own hand, or falls at its own place; never the
      // clone's, which in a match is no one's and stands in one spot)
      const dropper = (piece) => (piece.origin !== PLAYER && lastHeld.has(piece.origin) ? piece.origin : CLONE);
      Pieces.placeItems(pieces, (piece) => dropFrom(dropper(piece), piece, dropClaims), (piece) => bodyDropAt(piece.origin), Rack.dropAt(player.p, bodyYaw()), (piece) => dropFrom(PLAYER, piece, dropClaims), (origin) => Bout.holding(waiting, cuts, origin));
      const listed = Pieces.list(pieces); // (nothing joins or leaves until the next message)
      const ITEM_REACH = 2.5; // m: (deathmatch, slice 6) how far a lying item reaches from its transform's origin, at most (its bounds when frozen)
      for (const piece of listed) {
        const model = piece.kind === Pieces.ITEM && !piece.shape && (itemModel(floorItem.get(piece.id)) || models.get(piece.item));
        if (model && model.points.length) Pieces.setShape(piece, model.points, metres / 2);
      }
      // (bodies, slice 1: both walkers push the ragdolls out of their way,
      // and are slowed by what they push)
      walkerPushes(Math.min(0.1, frameMs / 1000));
      for (const l of Pieces.step(pieces, Math.min(0.1, frameMs / 1000), { gravity: Move.C.sv_gravity, now, place: Place.current(), water: ragWater, rag: ragKnobs })) noiseAt("drop", l.at, undefined, 0, 1, dropFacts(l), !underWater([l.at[0], l.at[1] + 0.05, l.at[2]])); // (the sound pass, slice 5: under water its going in was the splash)
      for (const line of Pieces.reports(pieces)) if (net) net.send(line);
      for (const piece of listed) {
        if (piece.kind === Pieces.ITEM) {
          // drawn as its own weapon, by its own transform (no voxels of its
          // own; never cut, struck or landed on)
          if (piece.placed === false || !showItem(piece.id, floorItem.get(piece.id), piece.item, 0, true)) continue;
          // (deathmatch, slice 6: frozen as a corpse is, Pieces.settled; a
          // dead body's kit lies round it, so these are most of what lies)
          const frozen = Pieces.settled(piece, now, ragKnobs.freezeMs);
          const bones = frozen && piece.still && piece.out16 ? piece.out16 : Pieces.transform(piece, piece.out16 || (piece.out16 = new Float32Array(16)));
          bodies.push({ id: piece.id, bones, rest: swordRest, hide: NO_HIDE, still: frozen, bound: frozen ? { centre: piece.at, radius: ITEM_REACH } : null });
          piece.still = frozen;
          continue;
        }
        if (!sets.has(piece.id)) continue; // a piece waits for its own voxels
        const v = cuttable.get(piece.id);
        if (v && piece.shapeOf !== v.rigid) {
          // cut from a body's hanging limb: it starts where that hung, not
          // where the unbroken pose the server froze would put it
          const owner = mortals.get(piece.origin);
          if (!piece.loaded && !piece.sim && !piece.carried && owner) {
            piece.carried = true;
            // (the hinges as they hung when its strike was sent, kept until
            // its pieces are carried; else those of the last two rebuilds)
            let hs;
            if (carryFor.has(piece.id)) {
              hs = carryFor.get(piece.id);
              carryFor.delete(piece.id);
            } else {
              const now = owner.brk.hinges, was = (owner.brk.was || []).filter((h) => !now.some((c) => c.key === h.key));
              hs = was.concat(now);
            }
            const before = piece.at.join();
            Rig.carry(rig, hs, v.voxels, piece.at);
            if (piece.at.join() !== before) piece.placedHere = true; // (the server's copy is the unbroken one)
          }
          // new voxels: its shape, from where they are under the frozen pose
          piece.shapeOf = v.rigid;
          // (bodies, slice 1: of more than one bone, a ragdoll)
          if (!Pieces.setBody(rig, piece, v.rigid, metres / 2, { density: densityOf.get(piece.origin), voxelM: metres })) {
            Pieces.setShape(piece, Cut.place(v.rigid, Pieces.frozenBones(rig, piece)).slice(), metres / 2);
          }
        }
        // (deathmatch, slice 6: a corpse asleep `rag.freeze_ms` is frozen,
        // Pieces.settled: drawn with the bones it froze in, its shadow kept
        // with the place's (`still`), its snow print made once; thawed by
        // whatever wakes it)
        const frozen = Pieces.settled(piece, now, ragKnobs.freezeMs) && piece.shapeOf === (v && v.rigid);
        const kept = frozen && piece.still && piece.out;
        const bones = kept ? piece.out : Pieces.bones(rig, piece, piece.out || (piece.out = new Float32Array(16 * rig.bones.length)));
        // (a piece asleep lies where it was last placed: placed again only
        // once it moves or its voxels change, so a corpse, stage 3E, costs
        // no per-voxel work a frame)
        if (v && piece.sim && piece.sim.asleep && v.placedFor === v.rigid && v.placedAt === piece.at) v.placed = v.rigid.count > 0 && Number.isFinite(v.radius);
        else if (v) {
          placeBody(v, bones);
          v.placedFor = v.rigid;
          v.placedAt = piece.at;
        }
        bodies.push({ id: piece.id, bones, rest, hide: NO_HIDE, still: frozen, bound: frozen ? v : null });
        // (fix-ups) a corpse lying in the snow prints its own shape, as a body down does
        if (!kept && piece.kind === Pieces.BODY && bones.length >= 16 * rig.parts.length) snowBody(piece.id, bones, true);
        piece.still = frozen;
      }
      smearFrame(Math.min(0.1, frameMs / 1000), posed, listed);
      if (posed) footfallNoise(PLAYER, playerPose.feet, posed.bones);
      for (const n of npcs.values()) if (sets.has(n.id) && n.bones) footfallNoise(n.id, n.pose.feet, n.bones);
      if (posed) snowBody(PLAYER, posed.bones); // (weather, slice 3: a body lying in the snow)
      for (const n of npcs.values()) if (sets.has(n.id) && n.bones) snowBody(n.id, n.bones);
      bloodFrame(Math.min(0.1, frameMs / 1000), now, posed);
      drawSpills(bodies, posed); // (blood, slice 4)
      drawRack(bodies);
      drawStands(bodies); // (the armour stand, 6d)
      drawAnvil(bodies); // (weapon damage, slice 7)
      bowFrame(bodies, posed, now, frameMs); // (the bow, ranged slice 1)
      swapFrame(frameMs / 1000, takeAsked, Attack.stowRunning(playerMove, now), reloadAsked);
      wrapFrame(now);
      strapFrame(now); // (bodies, slice 5)
      for (const n of npcs.values()) if (!n.puppet) drive(n, () => cloneStrapFrame(now));
      // (blood, slice 3) a surge's crash: its wind to nothing
      for (const id of Pain.crashes(painState, now)) { const w = windOf(id); if (w) w.wind = 0; }
    }
    {
      // whole-arena frames held too long by overlapping cuts (Bout.staleWhole)
      const stale = Bout.staleWhole(waiting, performance.now());
      if (stale && stale.breaks) showBreaks(stale.breaks);
      if (stale && stale.wounds) Blood.wounds(blood, stale.wounds, performance.now());
    }
    {
      // both fighters as the frame left them, every frame (Bout.place); the
      // clone's velocity no faster than it walks now (a jump, a stance or R,
      // is none: Bout.velocity)
      for (const n of npcs.values()) {
        const cp = n.state.posture || Clone.STANDING;
        const top = fighting && cp === Clone.STANDING ? mindKnobs.walk : Down.speeds(downKnobs)[cp] || 0;
        Bout.place(fp, n.f, player.p, player.v, n.state.pos, frameMs / 1000, top);
      }
    }
    trackHeld(now); // (each fighter's held solids as posed this frame: their travel)
    for (const f of fighters()) if (f.cut) cutFrame(f, now);
    // (the live weapons' contacts, the force model's slice 1)
    for (const f of fighters()) liveFrame(f, now, Math.min(0.1, frameMs / 1000));
    for (const f of fighters()) stuckFrame(f, now); // (slice 5: a weapon stuck in a wall pulled, let go)
    aimFrame(now, posed);
    aimEase(now); // (ranged aiming: F held with a gun or bow)
    paintFrame();

    const size = viewSize(), aspect = size.width / size.height;
    const proj = Input.over(input)
      ? Mat.perspective(cam.over_fov_deg * DEG, aspect, 1, 200)
      : Mat.perspective(aimFov() * DEG, aspect, TOWER ? 0.1 : 0.05, TOWER ? 9000 : towerFloor ? 400 : 100); // (the Tower's world: a floor sees out to its arches and past them) (ranged aiming: zoomed while F is held) (the tower greybox: out to its top, 3.9 km up)
    // (blood, slice 1: woozy, the player's first-person view sways)
    const playerWoozy = woozyOf(PLAYER);
    // (slice 3: and trembles with pain's wear, Pain.shake)
    const playerShake = Pain.shake(now / 1000, Pain.wear(painState, PLAYER, now, painKnobs()), painKnobs()) + Cold.shake(now / 1000, coldOf(PLAYER, now), coldKnobs); // (weather, slice 6: and shivers)
    if ((playerWoozy > 0 || playerShake !== 0) && !Input.over(input) && !input.third && viewUp === UP) viewUp = Mortal.up(input.yaw, Stage.sway(now / 1000, playerWoozy).roll + playerShake);
    const viewM = view(eye, viewUp);
    listenerView = viewM;
    rangedAim = rangedUp() ? centreAim() : null; // (ranged aiming: what the crosshair is on)
    const reach = !!aim.contact;
    // what the player cannot see: the blind side of the plane through the
    // eye along the camera in first person (its edge the screen's centre
    // line), else through the head along the way the head faces
    const firstPerson = !Input.over(input) && !input.third;
    const headBone = !firstPerson && posed && head >= 0 ? 16 * head : -1;
    // (dead, nothing is murked: the screen dims the world instead)
    // (creatures 5: killed by the clone, the death screen names its kind,
    // "Decapitated by the orc's axe")
    const myDeath = deaths.get(PLAYER) || null;
    const screen0 = Mortal.screen(playerState, myDeath, myDeath && myDeath.attacker === CLONE ? Creature.who(kindOf(CLONE), formOf(CLONE)) : null);
    // (the ladder, slice 6: dead in the ring, the run's words under it)
    // (deathmatch, slice 5: no R in the match; the dead come back by themselves)
    const screen1 = screen0 && DM ? { ...screen0, title: screen0.title.replace(" — press Esc", ""), hint: screen0.hint ? "back in a moment" : "" } : screen0;
    const screen = screen1 && myDeath && inRing() ? { ...screen1, run: runLines() } : screen1;
    const blind = screen && !screen.murk
      ? null
      : headBone >= 0
        ? Sight.frame(sightState, PLAYER, playerCaps, now, sight, Sight.plane(posed.bones, headBone), blindHeadAt(posed.bones, headBone))
        : Sight.frame(sightState, PLAYER, playerCaps, now, sight, Sight.viewPlane(eye, input.yaw), eye.slice());
    // what is heard in the murk (none kept while both eyes see)
    let heard = null;
    if (!blind) noises.length = 0;
    else if (Noise.live(noises, now / 1000, sight).length) {
      heard = { slots: Noise.uniforms(noises, now / 1000, noiseSlots), count: noises.length, ringSpeed: sight.ring_speed, fade: sight.outline_ms, outline: sight.outline };
    }
    if (Input.over(input)) {
      const viewProj = Mat.multiply(proj, viewM);
      overInvViewProj = Mat.invert(viewProj);
      hover = rig ? Overhead.pick(input.cursor, Overhead.parts(placedBodies(fp)), viewProj, size.width, size.height, cam.over_pick_px, hover) : null;
      // the hovered part tinted on its body: bright when this frame's swing
      // would meet that body, dim when it cannot reach
      const tint = Overhead.hoverTint(hover, aim.met, aim.close);
      const tinted = tint && bodies.find((b) => b.id === tint.body);
      if (tinted) tinted.tint = blind ? { ...tint, amount: tint.amount * (1 - Sight.murkAt(blind, hover.centre)) } : tint;
    }
    // (items as matter, slice 3a-1: each wearer's shell, posed as it is)
    // (the clear centre: in first person the player's own arms and the
    // items in its hands see-through over the middle of the screen near the
    // eye, Camera.CLEAR; a bow or a gun, aimed over, stays solid)
    if (firstPerson) {
      const aimed = bowShown(PLAYER) || !!Gun.held(holds, arms, PLAYER);
      for (const b of bodies) {
        if (b.id === PLAYER || b.id === PLAYER_GLOVES) b.clear = 1;
        else if (!aimed && (b.id === SWORD || b.id === PLAYER_OFF)) b.clear = Camera.CLEAR_ITEM;
      }
    }
    // (corpse gear: a frozen wearer's shell is frozen with it, its shadow kept and drawn only in view, as its own)
    for (const b of bodies.slice()) if (shells.has(b.id)) bodies.push({ id: SHELL + b.id, bones: b.bones, rest: b.rest, hide: b.hide, shadowHide: b.shadowHide, clear: b.clear, still: b.still, bound: b.bound });
    // (body cosmetics: and its hair)
    for (const b of bodies.slice()) if (hairs.has(b.id)) bodies.push({ id: HAIR + b.id, bones: b.bones, rest: b.rest, hide: b.hide, shadowHide: b.shadowHide, clear: b.clear, still: b.still, bound: b.bound });
    // (outfits: and its outfit)
    for (const b of bodies.slice()) if (b.id < HAIR && dressed.has(b.id)) bodies.push({ id: OUTFIT + b.id, bones: b.bones, rest: b.rest, hide: b.hide, shadowHide: b.shadowHide, clear: b.clear, still: b.still, bound: b.bound });
    chainFrame(bodies, now); // (the flail, slice 1: each drawn flail's head on its chain, as clear as its haft)
    flailBlows(fp, now); // (slice 3: the heads' blows)
    flailBlows(cb.f, now);
    if (!HEADLESS) snowCapFrame(bodies, now); // (fix-ups: snow settles on what keeps still) (perf 1: seen only)
    const windDrawn = galeFrame(now, eye); // (weather, slice 4: before the fires, which lean and gutter in it)
    fogFrame(now, eye); // (weather, slice 5: before the rain, which takes its damp)
    const rainDrawn = rainFrame(now, eye); // (weather, slice 2)
    const snowDrawn = snowFrame(now, eye); // (weather, slice 3)
    coldFrame(now); // (weather, slice 6: warmth, breath, shivers)
    const daylight = daylightFrame(now);
    // (perf 1) headless, of what the drawing asks for only what more than
    // the drawing reads: the grid's frame (waterFrame's), the flames' light
    // (fireFrame's: warmth and sight read it), the air (sight reads it)
    if (HEADLESS) {
      if (water) gridFrame(now, eye);
      fireFrame(bodies, eye, now, daylight);
      airFrame(eye);
      ribbons.count = 0;
      glows.count = 0;
      readoutFrame(now);
      return;
    }
    // (perf/arena-latency) in a match, sustained slow frames lower the
    // pixel ratio and shadow work; sustained headroom brings them back
    if (DM) Dm.frameBudget(frameBudget, frameMs);
    // (2026-12-18) under the loading cover nothing is drawn: the frame is
    // short, so the page reads the place's frame (megabytes, taken a slice
    // a task) without waiting on drawing the old room between slices
    if (placeCover) { ribbons.count = 0; glows.count = 0; return; }
    townFrame(bodies, eye, now); // (the hub's townsfolk)
    errandFrame();
    pitFrame(now); // (the Tower's world: a bout in the Pit)
    galleryFrame(now); // (and the Shooting Gallery's gate, both ways)
    Render.draw(renderer, {
      budget: frameBudget.level,
      view: viewM, proj, bodies, drops: Gun.withDebris(Blood.drops(blood), debris, debrisOut),
      highlight: anyShown() ? { glow: GLOW + GLOW_PULSE * Math.sin(2 * Math.PI * GLOW_HZ * (now / 1000)) } : null,
      clear: firstPerson ? Camera.clear(cam) : null,
      floor: floorPath(aim.samples), floorAlpha: reach ? 0.6 : 0.35, blind, noise: heard, ribbons, glows, water: waterFrame(eye, now), fire: fireFrame(bodies, eye, now, daylight),
      light: daylight, // (weather and light, slice L1: the sun or the moon, the sky, the shadows)
      flameLights, // (slice L2: the flames' light)
      flameKnee: TOWER ? 0.8 : 0, // (the Tower's lamps and fire bowls: their brightest light eased, Ed 2026-12-18)
      glow: FireLight.lampShare(daylight), // (the hub at night: lamps' glass and windows lit from within, as the lamps are lit)
      air: airFrame(eye), // (slice L3: what is in the air, the light through it)
      dazzle: carriesLight(PLAYER) ? sight.dazzle_pm : 0, // (slice L4: your own torch dims what is far)
      rain: rainDrawn, // (weather, slice 2: the falling rain, the wet ground)
      snow: snowDrawn, // (weather, slice 3: the falling snow, the snow lying)
      wind: windDrawn, debris: Debris.instances(blown, Cold.instances(coldState)), // (weather, slice 4: the wind, what it blows) (slice 6: and breath and steam)
      vista, // (the tower greybox: the land past the field, the cloud deck)
    });
    if (tower) Tower.readout(tower, player.p);
    ribbons.count = 0; // (the next frame's, from nothing)
    glows.count = 0;
    readoutFrame(now); // (bodies, slice 4: what changed, in words)
    drawHud(now, posed, Mat.multiply(proj, viewM), size, blind, screen);
    rainOnView(now, size, rainDrawn.open && !Input.over(input)); // (weather, slice 2: drops on the view)
    snowOnView(now, size, eye); // (fix-ups: snow settled on the view)
  }
  requestAnimationFrame(frame);
};
if (window.Dm && window.Dm.wanted(location)) window.Dm.boot(location, duelMain);
else duelMain(null);
