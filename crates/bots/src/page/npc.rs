//! A fighter the page keeps (main.js's `makeNpc`): the clone, the
//! deathmatch's other bodies (puppets, drawn from the server's poses) and
//! the host's own bots (driven). Its fields come over as the parts that
//! use them are ported; each keeps main.js's name.

use super::clone::{self, State};
use super::place::Built;

/// `Motion`'s posture record on a pose (`s.posture`).
#[derive(Debug, Clone, Default)]
pub struct Posture {
    pub from: i64,
    pub to: i64,
    pub u: f64,
    pub fall: i64,
    pub go: f64,
    pub span: f64,
    /// `snap`: the angle set eased from (None: none)
    pub snap: Option<clash_core::rig::Angles>,
    /// the tilt it is settling into (what the stance keeps)
    pub pitch: f64,
    pub roll: f64,
    pub dt: f64,
    /// `shownLift`: a lying body's height as last shown
    pub shown_lift: Option<f64>,
    /// posturePose's memo, by slot (to, from, then the way's poses k0..)
    pub memo: [Option<super::posture::Memo>; 8],
    /// (prone and rising) the way between postures (pathOf), None: a plain blend
    pub path: Option<Vec<super::posture::Key>>,
    /// (prone and rising) how far off the floor the pose it was in was (`c0`)
    pub c0: Option<f64>,
    /// (prone and rising, slice 2) the floor's slope eased (`k`), and the share it rests on (`kk`)
    pub k: f64,
    pub kk: f64,
    /// handTo's memo, by side
    pub hands: [Option<super::posture::HandMemo>; 2],
}

pub const STUMBLE_S: f64 = 1.0;

pub fn fall_index(f: &str) -> i64 {
    match f {
        "back" => 1,
        "left" => 2,
        "right" => 3,
        _ => 0,
    }
}

/// The pose state (main.js's `pose`, Motion's `s`).
#[derive(Debug, Clone)]
pub struct Pose {
    pub yaw: f64,
    pub speed: f64,
    pub stride: f64,
    pub air: f64,
    pub boost: f64,
    pub t: f64,
    pub vy: f64,
    pub feet: clash_core::motion::Walker,
    pub look_yaw: f64,
    pub look_pitch: f64,
    pub travel: [f64; 2],
    pub limp: f64,
    pub limp_for: Vec<f64>,
    pub stand: [bool; 2],
    pub down: bool,
    pub down_for: f64,
    pub dead: bool,
    pub posture: Option<Posture>,
    pub lame: i64,
    pub hands: [bool; 2],
    pub fall: String,
    /// `hull`: what it rests on (Motion.hull of its voxels; None: its joints')
    pub hull: Option<std::sync::Arc<super::posture::Hull>>,
    /// its breath (Wind.breath: phase, depth, sag, gasp), None locked
    pub breath: Option<[f64; 4]>,
    /// (prone and rising, slice 2) the floor's slope along it (slopeUnder)
    pub slope: f64,
}

impl Pose {
    pub fn new() -> Pose {
        let mut p = Pose {
            yaw: 0.0,
            speed: 0.0,
            stride: 0.0,
            air: 0.0,
            boost: 0.0,
            t: 0.0,
            vy: 0.0,
            feet: clash_core::motion::Walker::default(),
            look_yaw: 0.0,
            look_pitch: 0.0,
            travel: [0.0, 1.0],
            limp: 0.0,
            limp_for: vec![0.0; 16],
            stand: [true, true],
            down: false,
            down_for: 0.0,
            dead: false,
            posture: None,
            lame: 0,
            hands: [true, true],
            fall: "forward".into(),
            hull: None,
            breath: None,
            slope: 0.0,
        };
        p.settle(0, None);
        p
    }

    /// Motion.settle(s, target, fall)
    pub fn settle(&mut self, target: i64, fall: Option<&str>) {
        let p = self.posture.get_or_insert_with(|| Posture { u: 1.0, ..Posture::default() });
        p.from = target;
        p.to = target;
        p.u = 1.0;
        p.snap = None;
        p.go = 0.0;
        p.span = STUMBLE_S;
        p.path = None;
        if let Some(f) = fall {
            p.fall = fall_index(f);
        }
    }
}

impl Default for Pose {
    fn default() -> Pose {
        Pose::new()
    }
}

/// Where it is drawn (Motion.root).
#[derive(Debug, Clone, Default)]
pub struct Root {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub lift: f64,
}

/// The walker its step moves (`n.walker`: pos is its state's).
#[derive(Debug, Clone, Default)]
pub struct Walker {
    pub vy: f64,
    pub air: bool,
    pub shove: Option<[f64; 2]>,
    pub swim: bool,
    pub slide: Option<[f64; 2]>,
}

/// Its fighter (Bout.fighter), as far as ported.
#[derive(Debug, Clone, Default)]
pub struct Fighter {
    /// its grasp (left, right), from its caps
    pub grasp: (bool, bool),
    pub locked: bool,
    pub crumpled: bool,
    /// the body it fights (its live weapon's foe)
    pub other: i64,
    /// its running swing (Attack.step's), an early press kept, the order
    /// its mind gave (Bout.give), its swings' count, its step back
    pub swing: Option<Swung>,
    pub early: Option<String>,
    pub order: Option<Order>,
    pub seq: i64,
    pub step_back: Option<StepBack>,
    pub heard: bool,
    /// Bout.place's: where it stood last frame and its velocity from there
    pub position: Option<[f64; 3]>,
    pub velocity: [f64; 3],
    /// a clash's give on its weapon arm (Bout.showClash)
    pub give: Option<super::clash::Give>,
    /// its running cut (beginCut's)
    pub cut: Option<super::strike::Cut>,
}

/// An order of its mind's (Bout.give): { kind, holdUntil, height, hand, move, pressed }.
#[derive(Debug, Clone, Default)]
pub struct Order {
    pub kind: String,
    pub hold_until: f64,
    pub height: f64,
    /// Some(true): the left
    pub hand: Option<bool>,
    pub mv: Option<(f64, f64)>,
    pub pressed: bool,
}

/// A swing as the page keeps it: the core's, and what Overhead.beginSwing
/// and cloneSwing add.
#[derive(Debug, Clone)]
pub struct Swung {
    pub s: clash_core::attack::Swing,
    /// `press`: the kind its order pressed
    pub press: String,
    pub kind: String,
    pub weapon: String,
    pub row: clash_core::val::Val,
    pub grip: u8,
    pub attack: String,
    pub wind_pm: Option<f64>,
    pub item: Option<i64>,
    pub model: Option<String>,
    /// its number (beginCut's), 0 until begun
    pub id: i64,
    /// a hit-pause (from, until)
    pub pause: Option<(f64, f64)>,
}

/// Its step back (stepBackFrame): { swing, m, away, at, planted, given }.
#[derive(Debug, Clone)]
pub struct StepBack {
    pub swing: i64,
    pub m: f64,
    pub away: [f64; 2],
    pub at: f64,
    pub planted: bool,
    pub given: bool,
}

pub struct Npc {
    pub id: i64,
    /// Its mortal record's caps (`n.rec.caps`, applyCaps's).
    pub caps: Option<crate::net::Caps>,
    pub f: Fighter,
    /// Target's record (`n.aim`), made by chooseFoes.
    pub aim: Option<super::target::Target>,
    pub state: State,
    pub walker: Walker,
    pub pose: Pose,
    pub root: Root,
    /// another page's body, drawn from the server's poses
    pub puppet: bool,
    pub name: Option<String>,
    pub angles: Option<clash_core::rig::Angles>,
    pub foe: Option<i64>,
    pub senses_prime: bool,
    pub dead_at: Option<f64>,
    pub hit_at: f64,
    pub hit_seen: f64,
    /// Its wind (`n.wind`).
    pub wind: super::wind::Wind,
    /// Its minds' memories.
    pub minds: super::minds::State,
    /// `n.pushy`, `n.press` (Brink's), `n.vel`, `n.prevAt`.
    pub pushy: f64,
    pub press: bool,
    pub vel: [f64; 3],
    pub prev_at: Option<(f64, [f64; 3])>,
    /// Its guard (`n.guard`).
    pub guard: super::guard::Guard,
    /// struckAt, and when Mend, the Archer and the Thrower last looked
    /// for a blow (mendSeenAt, archerSeenAt, throwerSeenAt).
    pub struck_at: f64,
    pub mend_seen_at: f64,
    pub archer_seen_at: f64,
    pub thrower_seen_at: f64,
    /// Its gun's recoil (Gun.recoilNew), wrapping, a take asked (item, at).
    /// (Two guns at once) `off_recoil`: the second gun's; `two`: which it
    /// uses.
    pub recoil: super::gun::Recoil,
    pub off_recoil: super::gun::Recoil,
    pub two: super::gun::Two,
    pub wrapping: bool,
    pub wrap_asked: bool,
    pub take: Option<(i64, f64)>,
    /// `kitLineAt`: when its gear's last stow, draw or grip line went.
    pub kit_line_at: f64,
    /// `hazardLineAt`: when its last hang (or hazard) line went.
    pub hazard_line_at: f64,
    /// `hipTried`: the items it tried hanging on its hip.
    pub hip_tried: std::collections::HashSet<i64>,
    /// (grappling, slice 3) its grappling mind's memory (Grapple.mind's `m`)
    pub grip: super::grapple::Grip,
    /// (felt wounds) since when it has lain hopeless, and whether it has
    /// given in this life
    pub hopeless: Option<f64>,
    pub gave_in: bool,
    /// `kitStopped`: its blow met a guard (Gear.blow's "guarded").
    pub kit_stopped: bool,
    /// `mindSwing`: the swing (its id) its mind's pause waits on
    pub mind_swing: Option<i64>,
    /// its last blow's lean (Cut.flinch)
    pub flinch: Option<super::blows::Flinch>,
    /// its live contacts' bookkeeping (liveTrackers')
    pub live_tracker: super::live::Tracker,
    /// that swing's (activeEnd, recover) as last seen
    pub mind_swing_end: Option<(f64, f64)>,
    /// Its crouch (Crouch.create's u, drop), the drop its swings aim from.
    pub crouch: (f64, f64),
    /// dashDrop: the dash's duck (m)
    pub dash_drop: f64,
    pub aim_drop: f64,
    /// What npcPose's Clone.step is told: the dash asked, the decision.
    pub dash_order: Option<DashOrder>,
    pub decision: clash_core::val::Val,
    pub clone_stands: bool,
    pub legs: usize,
    /// its feet's mode said last, what it senses (cb.sensed), its run
    pub mode: Option<String>,
    pub sensed: clash_core::val::Val,
    pub ran: bool,
    pub ward_aim: clash_core::val::Val,
    /// `swingPaid`: the swing (its id) its wind paid for
    pub swing_paid: Option<i64>,
    /// its way (Nav.router), the dashes paid for (cb.paid)
    pub router: super::pose::Router,
    /// `spot`: the bow's place it goes to (cloneGoal)
    pub spot: super::pose::Spot,
    pub paid: Option<(f64, f64)>,
    /// its drawn top over its feet (n.top), once posed
    pub top: Option<f64>,
    /// its bones as last placed (Rig.matrices: 16 f32 a bone)
    pub bones: Vec<f32>,
    /// gunShows' record
    pub gun_show: super::arms::Show,
    pub off_show: super::arms::Show,
    /// (gun stances) its reload's, its throw's and its wrap's part of its arms' pose
    pub reload: Option<super::arms::Reload>,
    pub work: Option<super::arms::Doing>,
    pub tossed: Option<super::arms::Tossed>,
    /// bowShows: how its draw looks (Bow.showStep).
    pub bow_show: super::arms::BowShow,
    /// a puppet's poses (n.track)
    pub track: super::dm::Track,
    /// Its state on the ground (downs), its fall tracker (fallState), a bad
    /// landing this frame (downFell), when a flinch or landing last struck
    /// it (downHit), the ragdoll's throw (downThrow), a limp ended (downLay).
    pub down: super::down::Down,
    pub fall: super::down::Fall,
    pub down_fell: bool,
    pub down_hit: f64,
    pub down_throw: Option<[f64; 6]>,
    pub down_lay: bool,
    /// rec.limpAt (each part's, ms), rec.downAt
    pub limp_at: [f64; 16],
    pub down_at: f64,
    /// rec.legs (Clone.legs of its voxels) and the voxels' build it was counted from
    pub legs_left: Option<[clone::Leg; 2]>,
    pub legs_of: u64,
    /// its ragdoll while limp (limps), where it was last frame (walkerWas)
    pub rag: Option<super::pose::Limp>,
    pub was: Option<[f64; 3]>,
    /// the left hand's holds on a shaft (s.leftHold) and a two-handed blade (s.offHold)
    pub left_hold: clash_core::hold::Hold,
    pub off_hold: Option<clash_core::hold::Hold>,
    /// liveStates: its carried weapon trailing its turning (Live).
    pub live: Option<super::live::Lag>,
    /// liveStoneAt: when its live weapon's last stone line went, by hand (left, right).
    pub stone_at: [f64; 2],
}

/// cb.dashOrder.
#[derive(Debug, Clone, Copy, Default)]
pub struct DashOrder {
    pub dash: bool,
    pub boost_scale: f64,
    pub down: bool,
    pub toward: bool,
}

impl Npc {
    /// makeNpc(id), as far as ported.
    pub fn new(id: i64, place: Option<&Built>, minds: super::minds::State) -> Npc {
        let state = clone::create(place);
        Npc {
            id,
            caps: None,
            f: Fighter::default(),
            aim: None,
            state,
            walker: Walker::default(),
            pose: Pose::new(),
            root: Root::default(),
            puppet: false,
            name: None,
            angles: None,
            foe: None,
            senses_prime: true,
            dead_at: None,
            hit_at: f64::NEG_INFINITY,
            hit_seen: f64::NEG_INFINITY,
            wind: super::wind::Wind::default(),
            minds,
            pushy: 0.0,
            press: false,
            vel: [0.0; 3],
            prev_at: None,
            guard: super::guard::create(id),
            struck_at: f64::NEG_INFINITY,
            mend_seen_at: f64::NEG_INFINITY,
            archer_seen_at: f64::NEG_INFINITY,
            thrower_seen_at: f64::NEG_INFINITY,
            recoil: super::gun::recoil_new(),
            off_recoil: super::gun::recoil_new(),
            two: Default::default(),
            wrapping: false,
            wrap_asked: false,
            take: None,
            kit_line_at: f64::NEG_INFINITY,
            hazard_line_at: f64::NEG_INFINITY,
            hip_tried: Default::default(),
            grip: Default::default(),
            hopeless: None,
            gave_in: false,
            kit_stopped: false,
            mind_swing: None,
            flinch: None,
            live_tracker: Default::default(),
            mind_swing_end: None,
            crouch: (0.0, 0.0),
            dash_drop: 0.0,
            aim_drop: 0.0,
            dash_order: None,
            decision: clash_core::val::Val::Null,
            clone_stands: true,
            legs: 0,
            mode: None,
            sensed: clash_core::val::Val::Null,
            ran: false,
            ward_aim: clash_core::val::Val::Null,
            swing_paid: None,
            router: super::pose::Router::default(),
            spot: super::pose::Spot::default(),
            paid: None,
            top: None,
            bones: Vec::new(),
            gun_show: Default::default(),
            off_show: Default::default(),
            reload: None,
            work: None,
            tossed: None,
            bow_show: Default::default(),
            track: super::dm::Track::default(),
            down: Default::default(),
            fall: Default::default(),
            down_fell: false,
            down_hit: f64::NEG_INFINITY,
            down_throw: None,
            down_lay: false,
            limp_at: [0.0; 16],
            down_at: 0.0,
            legs_left: None,
            legs_of: u64::MAX,
            rag: None,
            was: None,
            left_hold: Default::default(),
            off_hold: None,
            live: None,
            stone_at: [f64::NEG_INFINITY; 2],
        }
    }
}
