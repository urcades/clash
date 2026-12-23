//! The clever clone's blade (`game/client/blade.js`), line for line: what
//! it sees of the player (`seen`), the targets in the owner's order, what a
//! guard really covers (COVER, `guarded`), whether a blow gets through the
//! armour over a part (`stuffOf`, `through`), plate's gaps and battered
//! pieces, and the plan: where it strikes and with what blow, for a
//! standing player (`plan`) and a lying one (`downed`), each blow tried by
//! the game's own swing ([`Trials`], Bout.trial).

use crate::js::JsF64;
use crate::attack::{self, Style};
use crate::blade_data::{Cover, COVER, COVER_LEVELS, GUARD_HANDS, PARTS};
use crate::js;
use crate::val::Val;
use std::f64::consts::PI;

/// m: a blade this near a spot meets it.
pub const HIT: f64 = 0.12;
/// m: the spot a blow is judged at, this much nearer than the body's middle.
pub const DEPTH: f64 = 0.1;

const COVER_STEP: f64 = 0.05;
const SHIELD_WIDE: f64 = 0.35;
const LIGHT_PLATE: i32 = 3;
const HEAVY_PLATE: i32 = 4;

/// A weapon's head (its last zone's contact; `headOf`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Head {
    Edged,
    Blunt,
    Piercing,
    /// any other contact (or none)
    Other,
}

/// `/stab|thrust|lunge|plunge|jab-/`.
pub fn is_thrust(v: &str) -> bool {
    ["stab", "thrust", "lunge", "plunge", "jab-"].iter().any(|p| v.contains(p))
}
/// `/jab$|straight|hook-left|hammer|cross/`.
fn is_punch(v: &str) -> bool {
    v.ends_with("jab") || ["straight", "hook-left", "hammer", "cross"].iter().any(|p| v.contains(p))
}
/// `blowClass`: 0 cut, 1 sweep, 2 backhand, 3 thrust (COVER's order).
pub fn blow_class(v: &str) -> usize {
    if v.contains("sweep") {
        1
    } else if v.contains("backhand") {
        2
    } else if is_thrust(v) || is_punch(v) {
        3
    } else {
        0
    }
}

/// `armourOn(knobs)`.
pub fn armour_on(knobs: &Val) -> bool {
    knobs.truthy() && knobs.get("armour").num() > 0.0
}

/// `x | 0`.
pub fn int32(x: f64) -> i32 {
    if !x.is_finite() {
        return 0;
    }
    (x.trunc().rem_euclid(4294967296.0) as u32) as i32
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stuff {
    Plate,
    Mail,
    Cloth,
    None,
}
/// `stuffOf(suit, piece)`.
pub fn stuff_of(suit: i32, piece: i32) -> Stuff {
    let arm_or_body = piece <= 7;
    let leg = (10..=13).contains(&piece);
    if suit == LIGHT_PLATE || suit == HEAVY_PLATE {
        return Stuff::Plate;
    }
    if suit == 2 && arm_or_body {
        return Stuff::Mail;
    }
    if (suit == 1 || suit == 2) && (arm_or_body || leg) {
        return Stuff::Cloth;
    }
    Stuff::None
}

/// `PART_PIECE[part]`.
fn part_piece(part: &str) -> Option<i32> {
    Some(match part {
        "head" => 0,
        "neck" => 1,
        "torso" | "chest" | "back" => 2,
        "hips" => 3,
        "left-arm" => 4,
        "right-arm" => 5,
        "left-forearm" => 6,
        "right-forearm" => 7,
        "left-hand" | "left-fingers" => 8,
        "right-hand" | "right-fingers" => 9,
        "left-leg" => 10,
        "right-leg" => 11,
        "left-knee" | "left-shin" => 12,
        "right-knee" | "right-shin" => 13,
        "left-foot" => 14,
        "right-foot" => 15,
        "left-elbow" => 4,
        "right-elbow" => 5,
        "left-armpit" | "right-armpit" => 2,
        "left-knee-back" => 10,
        "right-knee-back" => 11,
        _ => return None,
    })
}
const GAP_PARTS: [&str; 6] = ["left-elbow", "right-elbow", "left-armpit", "right-armpit", "left-knee-back", "right-knee-back"];

/// `worn(suit)`: a list with any piece on.
pub fn worn(suit: &Val) -> bool {
    matches!(suit.inner(), Val::Arr(_)) && suit.items().iter().any(|x| x.num() > 0.0)
}

/// `through(row, variant, suit, part, muscle)`: whether a blow of a
/// weapon whose head is `head` gets through the piece over `part`.
pub fn through(head: Head, variant: &str, suit: &Val, part: &str, muscle: f64) -> bool {
    if !worn(suit) {
        return true;
    }
    let piece = part_piece(part).unwrap_or(2);
    let on = int32(suit.n(piece as usize));
    let stuff = stuff_of(on, piece);
    let thrust = is_thrust(variant);
    if stuff == Stuff::None || stuff == Stuff::Cloth {
        return true;
    }
    if head == Head::Blunt {
        return true;
    }
    if GAP_PARTS.contains(&part) && stuff == Stuff::Plate && thrust {
        return true;
    }
    if stuff == Stuff::Mail {
        return thrust || head == Head::Piercing;
    }
    let lance = match on {
        LIGHT_PLATE => 2000.0,
        HEAVY_PLATE => 4000.0,
        _ => f64::INFINITY,
    };
    if head == Head::Piercing && thrust && muscle >= lance {
        return true;
    }
    if part == "head" && on == LIGHT_PLATE {
        return true;
    }
    part == "neck" && thrust
}

fn cover(name: &str) -> Option<&'static Cover> {
    COVER.iter().find(|(n, _)| *n == name).map(|(_, c)| c)
}
/// `coverOf(s)`.
fn cover_of(s: &Val) -> &'static Cover {
    if s.get("shield").truthy() {
        return s.get("plate").str().and_then(cover).or_else(|| cover("round-shield")).unwrap();
    }
    if s.get("family").is("blade") && s.get("hand").is("left") {
        return cover("blade|left").unwrap();
    }
    if let Some(c) = s.get("family").str().and_then(cover) {
        return c;
    }
    if s.get("bare").truthy() { cover("fists") } else { cover("blade") }.unwrap()
}
/// `levelIndex(s)`.
fn level_index(s: &Val) -> usize {
    let aim = s.get("aim");
    let l = if aim.finite() {
        aim.num()
    } else {
        match s.get("guard").str() {
            Some("low") => -1.0,
            Some("high") => 1.0,
            _ => 0.0,
        }
    };
    let mut best = 0;
    for i in 1..COVER_LEVELS.len() {
        if (COVER_LEVELS[i] - l).abs() < (COVER_LEVELS[best] - l).abs() {
            best = i;
        }
    }
    best
}
/// `guarded(s, f, side, variant)`: whether a target (fraction `f` of the
/// height, `side` m) lies behind the guard `s` holds against a blow of
/// `variant` (None: against every class).
pub fn guarded(s: &Val, f: f64, side: f64, variant: Option<&str>) -> bool {
    if !s.get("guard").truthy() || s.get("turned").truthy() {
        return false;
    }
    let shield = s.get("shield");
    if shield.truthy() && !(if shield.is("right") { side > -SHIELD_WIDE } else { side < SHIELD_WIDE }) {
        return false;
    }
    let rows = cover_of(s);
    let i = level_index(s);
    let h = f * 1.8;
    let half = COVER_STEP / 2.0;
    let covered = |c: usize| rows[c][i].iter().any(|[lo, hi]| h >= lo - half && h < hi + half);
    match variant {
        Some(v) => covered(blow_class(v)),
        None => (0..4).all(covered),
    }
}

// ---- the plan: where it strikes and with what blow ----


const HIT_DOWN: f64 = 0.06;
const DOWN_INTO: f64 = 0.08;
const DOWN_FLOOR: f64 = 0.11;
const DOWN_LOW: f64 = 0.17;
const STAND_STEP: f64 = 0.15;
const GUARD_WIDE: f64 = 0.22;
const LEVEL_EDGE: f64 = 0.33;
const TURNED: f64 = (110.0 * PI) / 180.0;
const EDGE: f64 = 0.3;
const READ: [f64; 3] = [0.5, 0.75, 0.95];
const AIM: [f64; 3] = [0.12, 0.06, 0.02];
const WIND_SPARE: f64 = 100.0;
const CHARGE_SHARE: f64 = 0.6;
const MOVES: [(f64, f64); 4] = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (0.0, -1.0)];
const LOW: f64 = 0.45;
const TURNS: [f64; 3] = [0.0, 0.45, -0.45];
const STOMP_TURNS: [f64; 2] = [0.22, -0.22];
const DOWN_SIDE_MAX: f64 = 1.2;
pub const WORN: f64 = 8.0;
const PIECE_PART: [&str; 16] = ["head", "neck", "chest", "hips", "left-arm", "right-arm", "left-forearm", "right-forearm", "left-hand", "right-hand", "left-leg", "right-leg", "left-shin", "right-shin", "left-foot", "right-foot"];
const PIECE_SAY: [&str; 16] = ["helmet", "gorget", "breastplate", "fauld", "left upper arm", "right upper arm", "left vambrace", "right vambrace", "left gauntlet", "right gauntlet", "left thigh", "right thigh", "left greave", "right greave", "left boot", "right boot"];
const ARM_UP: f64 = 0.12;
const ARM_DOWN: f64 = 0.18;
const ARMPIT_DROP: f64 = 0.07;
const ARMPIT_IN: f64 = 0.02;
const ARMPIT_SIDE: f64 = 0.64;
const FRONT: f64 = 0.5;
const NECK_W: f64 = 0.5;
/// Wind.DEFAULTS' heavy and charge.
const WIND_HEAVY: f64 = 140.0;
const WIND_CHARGE: f64 = 100.0;
/// Crouch's: the drop a finishing blow is thrown from, the stomp's, the blows that sink.
const BLOW_DROP: f64 = 0.45;
const STOMP_DROP: f64 = 0.1;
const SINK: [&str; 5] = ["crouch-plunge", "rim-down", "slam", "low-sweep", "low-backhand"];
/// Mortal.HEAD_MARGIN, Mind.HEAD_SLACK.
const HEAD_MARGIN: f64 = 0.15;
const HEAD_SLACK: f64 = 0.1;

/// A weapon in hand as Bout.trial takes it (`{ row, style, grip, hand, rig }`).
#[derive(Clone, Debug)]
pub struct Wielded {
    /// Attack.style's name for it (the page's string)
    pub style: &'static str,
    /// its row (the core's key), None for none
    pub key: Option<u32>,
    /// the rig it is swung on (a posing handle), None for none
    pub rig: Option<usize>,
    pub head: Head,
    pub grip: Option<f64>,
    pub left: bool,
}
impl Wielded {
    /// From the page's descriptor `{ key, rig, style, grip, hand, head }` (null: none).
    pub fn from_val(v: &Val) -> Option<Wielded> {
        if !v.truthy() {
            return None;
        }
        let key = v.get("key");
        let rig = v.get("rig");
        Some(Wielded {
            style: v.get("style").str().unwrap_or("?"),
            key: (key.finite() && key.num() >= 0.0).then(|| key.num() as u32),
            rig: (rig.finite() && rig.num() > 0.0).then(|| rig.num() as usize),
            head: head_of(v.get("head")),
            grip: v.get("grip").finite().then(|| v.get("grip").num()),
            left: v.get("hand").is("left"),
        })
    }
}
/// A head by its contact's name.
pub fn head_of(v: &Val) -> Head {
    match v.str() {
        Some("edged") => Head::Edged,
        Some("blunt") => Head::Blunt,
        Some("piercing") => Head::Piercing,
        _ => Head::Other,
    }
}

/// Bout.trial: how near (m) the blade of `w` swung so passes the spot
/// `fwd` m ahead, `right` m to the right, `at` m up.
pub trait Trials {
    #[allow(clippy::too_many_arguments)]
    fn trial(&mut self, w: &Wielded, heavy: bool, variant: &str, height: f64, fwd: f64, right: f64, at: f64) -> f64;
}

fn lerp3(t: [f64; 3], skill: f64) -> f64 {
    if skill <= 5.0 { t[0] + ((t[1] - t[0]) * skill) / 5.0 } else { t[1] + ((t[2] - t[1]) * (skill - 5.0)) / 5.0 }
}
fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}
fn parts(id: &str) -> Option<[f64; 2]> {
    PARTS.iter().find(|(n, _)| *n == id).map(|(_, p)| *p)
}
fn obj(kv: Vec<(&str, Val)>) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn show(v: &Val) -> String {
    match v {
        Val::Num(x) => js::show(*x),
        Val::Undef => "undefined".into(),
        Val::Null => "null".into(),
        Val::Bool(b) => b.to_string(),
        _ => v.str().unwrap_or("").to_string(),
    }
}

/// `seen(view)`: what it sees of the player.
pub fn seen(view: &Val) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let look = you.get("look");
    let feet = you.get("pos").n(1);
    let top = you.get("top");
    let tall = js::max(0.5, (if top.finite() { top.num() } else { feet + 1.8 }) - feet);
    let lg = look.get("guard");
    let g = lg.finite().then(|| lg.num());
    let level = match g {
        None => Val::Null,
        Some(g) => Val::from(if g < -LEVEL_EDGE { "low" } else if g > LEVEL_EDGE { "high" } else { "mid" }),
    };
    let mut turned = false;
    let mut from = None;
    let mut joints = None;
    let yaw = you.get("yaw");
    if yaw.finite() {
        let y = yaw.num();
        let (mp, yp) = (me.get("pos"), you.get("pos"));
        let to = (mp.n(0) - yp.n(0)).jatan2(mp.n(2) - yp.n(2));
        turned = wrap(y + PI - to).abs() > TURNED;
        let (dx, dz) = (mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
        let d = js::or0(js::hypot(dx, dz));
        let d = if d == 0.0 { 1.0 } else { d };
        let r = [js::cos(y), -js::sin(y)];
        let f = [-js::sin(y), -js::cos(y)];
        from = Some(obj(vec![("fwd", ((dx * f[0] + dz * f[1]) / d).into()), ("right", ((dx * r[0] + dz * r[1]) / d).into())]));
        let js_ = you.get("joints");
        if js_.truthy() {
            let mut out = Val::obj();
            if let Val::Obj(kv) = js_.inner() {
                for (k, p) in kv {
                    if matches!(p.inner(), Val::Arr(_)) && p.items().iter().all(|x| x.finite()) {
                        out.set(k.as_str(), obj(vec![("h", (p.n(1) - feet).into()), ("side", ((p.n(0) - yp.n(0)) * r[0] + (p.n(2) - yp.n(2)) * r[1]).into())]));
                    }
                }
            }
            joints = Some(out);
        }
    }
    let h = you.get("hands");
    let hands = if h.truthy() { h.clone() } else { obj(vec![("armed", false.into()), ("hand", Val::Null), ("gloves", false.into()), ("shield", Val::Null)]) };
    let or_null = |v: &Val| if v.truthy() { v.clone() } else { Val::Null };
    let chest = you.get("chest");
    let mut s = obj(vec![
        ("feet", feet.into()),
        ("tall", tall.into()),
        ("guard", level),
        ("aim", g.map_or(Val::Null, Val::Num)),
        ("family", or_null(hands.get("family"))),
        ("plate", or_null(hands.get("plate"))),
        ("opened", look.get("opened").truthy().into()),
        ("busy", look.get("recovering").truthy().into()),
        ("turned", turned.into()),
        ("down", you.get("down").truthy().into()),
        ("armed", hands.get("armed").truthy().into()),
        ("hand", hands.get("hand").clone()),
        ("gloves", hands.get("gloves").truthy().into()),
        ("shield", hands.get("shield").clone()),
        ("bare", (!hands.get("armed").truthy() && !hands.get("gloves").truthy() && !hands.get("shield").truthy()).into()),
        ("wounds", if matches!(look.get("wounds").inner(), Val::Arr(_)) { look.get("wounds").clone() } else { Val::Arr(vec![]) }),
        ("limp", or_null(look.get("limp"))),
        ("eyeGone", or_null(look.get("eyeGone"))),
        ("healing", look.get("healing").truthy().into()),
        ("staggered", look.get("staggered").truthy().into()),
        ("blinded", look.get("blinded").truthy().into()),
        ("chest", if chest.finite() { ((chest.num() - feet) / tall).into() } else { parts("chest").unwrap()[0].into() }),
    ]);
    let suit = look.get("suit");
    if worn(suit) {
        s.set("suit", suit.slice());
        if matches!(look.get("wear").inner(), Val::Arr(_)) {
            s.set("wear", look.get("wear").slice());
        }
    }
    if let Some(f) = from {
        s.set("from", f);
    }
    if let Some(j) = joints {
        s.set("joints", j);
    }
    s
}

/// A target: a part where it strikes.
#[derive(Clone, Debug)]
pub struct Target {
    pub part: String,
    pub h: f64,
    pub f: f64,
    pub side: f64,
    pub say: Option<String>,
    pub open: bool,
    pub id: &'static str,
    pub rank: f64,
    pub guarded: bool,
}
impl Target {
    pub fn to_val(&self) -> Val {
        let mut o = obj(vec![("part", Val::from(self.part.as_str())), ("h", self.h.into()), ("f", self.f.into()), ("side", self.side.into())]);
        o.set("say", self.say.as_ref().map_or(Val::Undef, |t| Val::from(t.as_str())));
        if self.open {
            o.set("open", true.into());
        }
        o.set("id", self.id.into());
        o.set("rank", self.rank.into());
        o.set("guarded", self.guarded.into());
        o
    }
}
/// `part(s, id, { say })`.
fn part(s: &Val, id: &str, say: Option<&str>) -> Target {
    let [f, side] = parts(id).unwrap_or_else(|| parts("chest").unwrap());
    let ff = if id == "chest" || id == "back" || id == "torso" { s.get("chest").num() } else { f };
    Target { part: id.into(), h: ff * s.get("tall").num(), f: ff, side, say: say.map(Into::into), open: false, id: "", rank: 0.0, guarded: false }
}
fn level_at(g: &Val) -> f64 {
    match g.str() {
        Some("low") => -1.0,
        Some("mid") => 0.0,
        Some("high") => 1.0,
        _ => f64::NAN,
    }
}
/// `coverAt(rows, level)`.
fn cover_at(rows: &[[f64; 2]; 5], level: f64) -> [f64; 2] {
    let l = js::min(1.0, js::max(-1.0, level));
    let mut i = 0;
    while i < COVER_LEVELS.len() - 2 && l > COVER_LEVELS[i + 1] {
        i += 1;
    }
    let u = (l - COVER_LEVELS[i]) / (COVER_LEVELS[i + 1] - COVER_LEVELS[i]);
    let (a, b) = (rows[i], rows[i + 1]);
    [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
}

/// `targets(s)`: in the owner's order, those whose condition holds.
pub fn targets(s: &Val) -> Vec<Target> {
    let mut out = Vec::new();
    let guard = s.get("guard");
    let shield = s.get("shield");
    let add = |rank: f64, id: &'static str, ps: Vec<Target>, out: &mut Vec<Target>| {
        for mut p in ps {
            p.id = id;
            p.rank = rank;
            p.guarded = !p.open && guarded(s, p.f, p.side, None);
            out.push(p);
        }
    };
    // 1. a killing blow that is open
    let low = guard.is("low") || s.get("opened").truthy();
    if low || s.get("turned").truthy() {
        let mut ps = Vec::new();
        if low {
            ps.push(part(s, "neck", Some("your neck")));
            ps.push(part(s, "head", Some("your head")));
        }
        if s.get("turned").truthy() {
            let mut b = part(s, "back", Some("your back"));
            b.open = true;
            ps.push(b);
        }
        add(1.0, "kill", ps, &mut out);
    }
    // 2. a disarm
    let hand = s.get("hand");
    if s.get("armed").truthy() && hand.truthy() {
        let left = hand.is("left");
        let sg = if left { -1.0 } else { 1.0 };
        let weapon = if left { "left" } else { "right" };
        let fam = s.get("family");
        let lefty = fam.is("blade") && left;
        let rows = if guard.truthy() && !shield.truthy() {
            let name = if lefty { "blade|left".to_string() } else { show(fam) };
            GUARD_HANDS.iter().find(|(n, _)| *n == name).map(|(_, r)| r)
        } else {
            None
        };
        let aim = s.get("aim");
        let at = rows.map(|r| cover_at(r, if aim.finite() { aim.num() } else { level_at(guard) }));
        let rh = parts("right-hand").unwrap();
        let f = match at {
            Some(a) => a[0],
            None => {
                if guard.truthy() {
                    match guard.str() {
                        Some("high") => 0.86,
                        Some("mid") => 0.69,
                        Some("low") => 0.53,
                        _ => f64::NAN,
                    }
                } else {
                    rh[0]
                }
            }
        };
        let hs = match at {
            Some(a) => (if lefty { -a[1] } else { a[1] }) * sg,
            None => sg * rh[1],
        };
        let arm = if at.is_some() { hs } else { sg * parts("right-forearm").unwrap()[1] };
        let tall = s.get("tall").num();
        let mk = |part: String, f: f64, side: f64, say: &str| Target { part, h: f * tall, f, side, say: Some(say.into()), open: false, id: "", rank: 0.0, guarded: false };
        let ps = vec![mk(format!("{weapon}-hand"), f, hs, "your weapon hand"), mk(format!("{weapon}-forearm"), f + 0.06, arm, "your weapon arm")];
        add(2.0, "disarm", ps, &mut out);
    }
    // 3. whatever the guard leaves uncovered
    if guard.truthy() || shield.truthy() {
        let mut ps = Vec::new();
        if shield.truthy() {
            let mut p = part(s, "chest", None);
            p.side = (if shield.is("right") { -1.0 } else { 1.0 }) * EDGE;
            p.say = Some("round your shield".into());
            ps.push(p);
        }
        for (id, say) in [("head", "your head"), ("right-leg", "your legs"), ("right-knee", "your knees"), ("right-shin", "your shins")] {
            let p = part(s, id, Some(say));
            if !guarded(s, p.f, p.side, None) {
                ps.push(p);
            }
        }
        add(3.0, "open", ps, &mut out);
    }
    // 4. what is already hurt
    let wounds = s.get("wounds");
    let (limp, eye) = (s.get("limp"), s.get("eyeGone"));
    if !wounds.is_empty() || limp.truthy() || eye.truthy() {
        let mut ps = Vec::new();
        for w in wounds.items() {
            let w = show(w);
            if parts(&w).is_some() {
                ps.push(part(s, &w, Some(&format!("your wounded {}", w.replace('-', " ")))));
            }
        }
        if limp.truthy() {
            ps.push(part(s, &format!("{}-leg", show(limp)), Some("the leg you limp on")));
        }
        if eye.truthy() {
            let mut p = part(s, "chest", None);
            p.side = (if eye.is("right") { 1.0 } else { -1.0 }) * GUARD_WIDE;
            p.say = Some("your blind side".into());
            ps.push(p);
        }
        add(4.0, "hurt", ps, &mut out);
    }
    // 5. otherwise the chest
    add(5.0, "chest", vec![part(s, "chest", Some("your chest"))], &mut out);
    out
}

/// `weakness(s)`: how many weakenings it sees.
pub fn weakness(s: &Val) -> f64 {
    ["bare", "opened", "turned", "busy", "eyeGone", "healing", "staggered", "blinded"].iter().filter(|k| s.get(k).truthy()).count() as f64
}

fn joint<'a>(s: &'a Val, id: &str) -> Option<&'a Val> {
    let j = s.get("joints");
    if !j.truthy() {
        return None;
    }
    let p = j.get(id);
    p.truthy().then_some(p)
}

/// `gaps(s, row, muscle)`: plate's gaps it aims at first, thrusts only.
pub fn gaps(s: &Val, head: Head, muscle: f64) -> Vec<Target> {
    let suit = s.get("suit");
    if !worn(suit) || head == Head::Blunt {
        return Vec::new();
    }
    let plate = |piece: i32| stuff_of(int32(suit.n(piece as usize)), piece) == Stuff::Plate;
    let chest = plate(2);
    if chest && through(head, "thrust", suit, "chest", muscle) {
        return Vec::new();
    }
    let fv = s.get("from");
    let (ffwd, fright) = if fv.truthy() { (fv.get("fwd").num(), fv.get("right").num()) } else { (1.0, 0.0) };
    let tall = s.get("tall").num();
    let mut out: Vec<(Target, f64)> = Vec::new();
    let mk = |part: String, h: f64, side: f64, say: String| Target { part, h, f: h / tall, side, say: Some(say), open: false, id: "", rank: 0.0, guarded: false };
    for side in ["right", "left"] {
        let sh = joint(s, &format!("{side}-shoulder"));
        let el = joint(s, &format!("{side}-elbow"));
        let sg = if side == "right" { 1.0 } else { -1.0 };
        if let (true, Some(sh), Some(el)) = (chest, sh, el) {
            if el.get("h").num() >= sh.get("h").num() - ARM_UP && sg * fright >= ARMPIT_SIDE {
                let h = sh.get("h").num() - ARMPIT_DROP;
                out.push((mk(format!("{side}-armpit"), h, sh.get("side").num() - sg * ARMPIT_IN, format!("your {side} armpit")), 0.0));
            }
        }
        let hangs = match (sh, el) {
            (Some(sh), Some(el)) => sh.get("h").num() - el.get("h").num() >= ARM_DOWN,
            _ => !s.get("guard").truthy(),
        };
        if plate(if side == "right" { 5 } else { 4 }) && hangs && ffwd >= FRONT {
            let (h, sd) = match el {
                Some(el) => (el.get("h").num(), el.get("side").num()),
                None => {
                    let p = parts(&format!("{side}-elbow")).unwrap();
                    (p[0] * tall, p[1])
                }
            };
            out.push((mk(format!("{side}-elbow"), h, sd, format!("the inside of your {side} elbow")), 4.0));
        }
        if plate(if side == "right" { 11 } else { 10 }) && s.get("turned").truthy() {
            let (h, sd) = match joint(s, &format!("{side}-knee")) {
                Some(kn) => (kn.get("h").num(), kn.get("side").num()),
                None => {
                    let p = parts(&format!("{side}-knee-back")).unwrap();
                    (p[0] * tall, p[1])
                }
            };
            out.push((mk(format!("{side}-knee-back"), h, sd, format!("the back of your {side} knee")), 2.0));
        }
    }
    if chest {
        let s0 = int32(suit.n(0));
        if s0 == LIGHT_PLATE || stuff_of(s0, 0) == Stuff::None {
            out.push((part(s, "head", Some("your face")), 1.0));
        }
        let say = if stuff_of(int32(suit.n(1)), 1) == Stuff::Plate { "the seam at your neck" } else { "your neck" };
        out.push((part(s, "neck", Some(say)), 3.0));
    }
    out.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    let turned = s.get("turned").truthy();
    out.into_iter()
        .map(|(mut p, _)| {
            p.id = "gap";
            p.rank = 0.0;
            p.guarded = !turned && !(p.part.contains("armpit") || p.part.contains("knee-back")) && guarded(s, p.f, p.side, Some("thrust"));
            p
        })
        .collect()
}

/// `weakened(s)`: the pieces it sees battered, the worst first.
pub fn weakened(s: &Val) -> Vec<Target> {
    let suit = s.get("suit");
    let wear = s.get("wear");
    if !worn(suit) || !matches!(wear.inner(), Val::Arr(_)) {
        return Vec::new();
    }
    let tall = s.get("tall").num();
    let mut out: Vec<(Target, f64)> = Vec::new();
    for p in 0..16 {
        let stuff = stuff_of(int32(suit.n(p)), p as i32);
        let w = js::or0(wear.n(p));
        if (stuff != Stuff::Plate && stuff != Stuff::Mail) || w < WORN {
            continue;
        }
        let mut t = part(s, PIECE_PART[p], None);
        let side = if p % 2 == 0 { "left" } else { "right" };
        let sh = joint(s, &format!("{side}-shoulder"));
        let el = joint(s, &format!("{side}-elbow"));
        if let (true, Some(sh), Some(el)) = (p == 4 || p == 5, sh, el) {
            let h = (sh.get("h").num() + el.get("h").num()) / 2.0;
            t.h = h;
            t.f = (sh.get("h").num() + el.get("h").num()) / 2.0 / tall;
            t.side = (sh.get("side").num() + el.get("side").num()) / 2.0;
        }
        if let (true, Some(el)) = (p == 6 || p == 7, el) {
            t.h = el.get("h").num() - 0.1;
            t.f = (el.get("h").num() - 0.1) / tall;
            t.side = el.get("side").num();
        }
        t.say = Some(format!("your battered {}", PIECE_SAY[p]));
        out.push((t, w));
    }
    out.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    out.into_iter()
        .map(|(mut t, _)| {
            t.id = "worn";
            t.rank = 0.0;
            t.guarded = guarded(s, t.f, t.side, None);
            t
        })
        .collect()
}

/// `heavyOk(s, me, knobs)`.
fn heavy_ok(s: &Val, me: &Val, knobs: &Val) -> bool {
    let cr = knobs.get("cloneRest").num();
    let rest = if cr.is_finite() { cr } else { 250.0 };
    let wind = if me.get("wind").finite() { me.get("wind").num() } else { 1000.0 };
    (s.get("opened").truthy() || s.get("down").truthy() || s.get("turned").truthy() || s.get("busy").truthy()) && wind - WIND_HEAVY - WIND_CHARGE >= rest + WIND_SPARE
}

/// A blow it can throw.
#[derive(Clone, Debug)]
struct Blow {
    heavy: bool,
    variant: &'static str,
    mv: (f64, f64),
}
/// `blows(me, kinds, crouch)`.
fn blows(w: &Wielded, kinds: &[bool], crouch: bool) -> Vec<Blow> {
    let st = Style::of(w.style).unwrap_or(Style::Blade);
    let mut out: Vec<Blow> = Vec::new();
    for &heavy in kinds {
        for (fwd, side) in MOVES {
            let m = attack::Move { fwd, side, ground: Some(true), crouch, down: false, boost: None };
            let variant = attack::variant(&m, st, heavy);
            if out.iter().any(|b| b.heavy == heavy && b.variant == variant) {
                continue;
            }
            out.push(Blow { heavy, variant, mv: (fwd, side) });
        }
    }
    out
}
pub fn sinks(v: &str) -> bool {
    SINK.contains(&v)
}
fn drop_for(v: &str, drop: f64) -> f64 {
    if sinks(v) {
        js::max(BLOW_DROP, js::or0(drop))
    } else if v == "stomp" {
        STOMP_DROP
    } else {
        js::or0(drop)
    }
}

/// A blow found: `{ ...b, gap, stand, crouch, height, face }`.
#[derive(Clone, Debug)]
struct Found {
    b: Blow,
    gap: f64,
    stand: f64,
    crouch: bool,
    height: f64,
    face: f64,
}

/// `tryBlows(me, list, h, spot, places, stands, modes, drop)`.
#[allow(clippy::too_many_arguments)]
fn try_blows(tr: &mut dyn Trials, w: &Wielded, list: &[Blow], h: f64, spot: [f64; 2], places: &dyn Fn(f64) -> [f64; 2], stands: &[f64], modes: &[bool], drop: f64, has_crouch: bool) -> Option<Found> {
    let stomp = list.iter().any(|b| b.variant == "stomp");
    let turns: Vec<f64> = if stomp { TURNS.iter().chain(STOMP_TURNS.iter()).copied().collect() } else { TURNS.to_vec() };
    for &stand in stands {
        let at = places(stand);
        let (rx, rz) = (spot[0] - at[0], spot[1] - at[1]);
        let to = (at[0] - spot[0]).jatan2(at[1] - spot[1]);
        for &crouch in modes {
            let mut best: Option<Found> = None;
            for &turn in &turns {
                let y = to + turn;
                let fwd = -(rx * js::sin(y) + rz * js::cos(y));
                let right = rx * js::cos(y) - rz * js::sin(y);
                for b in list {
                    if !TURNS.contains(&turn) && b.variant != "stomp" {
                        continue;
                    }
                    let aim = if crouch { h + (if has_crouch { drop_for(b.variant, drop) } else { drop }) } else { h };
                    let gap = tr.trial(w, b.heavy, b.variant, aim, js::max(0.05, fwd - DEPTH), right, aim);
                    let down = has_crouch && (sinks(b.variant) || b.variant == "stomp");
                    if gap <= (if down { HIT_DOWN } else { HIT }) && best.as_ref().is_none_or(|x| gap < x.gap - 1e-9) {
                        best = Some(Found { b: b.clone(), gap, stand, crouch, height: h, face: wrap(y) });
                    }
                }
            }
            if best.is_some() {
                return best;
            }
        }
    }
    None
}

/// `stands(strikeAt, radii, reach)`.
fn stands(strike_at: f64, radii: f64, reach: f64) -> Vec<f64> {
    let mut out = Vec::new();
    let mut d = strike_at;
    while d >= radii - 1e-9 {
        out.push(d);
        d -= STAND_STEP;
    }
    if out.last().is_none_or(|&l| l > radii + 1e-9) {
        out.push(radii);
    }
    let mut d = strike_at + STAND_STEP;
    while d <= reach + 1e-9 {
        out.push(d);
        d += STAND_STEP;
    }
    out
}

/// What the page tells the plan besides the view: the clone's muscle (per
/// mille) and whether Crouch is there.
pub struct Env {
    pub muscle: f64,
    pub crouch: bool,
}

fn num_or(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn skill_of(knobs: &Val) -> f64 {
    js::min(10.0, js::max(0.0, knobs.get("skill").num()))
}
fn read_of(knobs: &Val, skill: f64) -> f64 {
    js::min(1.0, lerp3(READ, skill) * num_or(knobs.get("read"), 1.0))
}

/// `order(take, s, knobs, rng, skill)`.
fn order(take: &Found, t: &Target, s: &Val, knobs: &Val, rng: &mut dyn FnMut() -> f64, skill: f64) -> Val {
    let err = (2.0 * rng() - 1.0) * lerp3(AIM, skill);
    let lasting = s.get("down").truthy() && !s.get("busy").truthy();
    let hold_ms = if take.b.heavy && lasting { js::or0(knobs.get("chargeMs").num()) * CHARGE_SHARE } else { 0.0 };
    let v = take.b.variant;
    let word = if t.id == "disarm" {
        "going for"
    } else if is_thrust(v) {
        "thrust at"
    } else if v == "shove" || v == "rim" || v == "rim-down" {
        "shield at"
    } else if v == "stomp" {
        "stamp on"
    } else if is_punch(v) {
        "punch at"
    } else {
        "cut at"
    };
    let say = t.say.clone().unwrap_or_else(|| "undefined".into());
    obj(vec![
        ("target", Val::from(t.part.as_str())),
        ("rank", t.rank.into()),
        ("kind", Val::from(if take.b.heavy { "heavy" } else { "light" })),
        ("holdMs", hold_ms.into()),
        ("move", obj(vec![("fwd", take.b.mv.0.into()), ("side", take.b.mv.1.into())])),
        ("variant", v.into()),
        ("crouch", take.crouch.into()),
        ("height", (take.height + err).into()),
        ("stand", take.stand.into()),
        ("face", take.face.into()),
        ("say", Val::from(if s.get("down").truthy() { format!("finishing you: {say}") } else { format!("{word} {say}") })),
    ])
}

/// `plan(view, knobs, rng, strikeAt)`: the plan for a standing player, or null.
pub fn plan(tr: &mut dyn Trials, view: &Val, knobs: &Val, rng: &mut dyn FnMut() -> f64, strike_at: f64, env: &Env) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let Some(w) = Wielded::from_val(me.get("blade")).filter(|w| w.key.is_some() && w.rig.is_some()) else { return Val::Null };
    let s = seen(view);
    let skill = skill_of(knobs);
    let kinds: &[bool] = if heavy_ok(&s, me, knobs) { &[true, false] } else { &[false] };
    let list = blows(&w, kinds, false);
    let cd = knobs.get("crouchDrop");
    let drop = if cd.finite() { cd.num() } else { 0.3 };
    let radii = me.get("radius").num() + you.get("radius").num();
    let (mp, yp) = (me.get("pos"), you.get("pos"));
    let ry = if you.get("yaw").finite() { you.get("yaw").num() } else { (mp.n(0) - yp.n(0)).jatan2(mp.n(2) - yp.n(2)) + PI };
    let rr = [js::cos(ry), -js::sin(ry)];
    let (dx, dz) = (mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
    let d0 = js::or0(js::hypot(dx, dz));
    let d0 = if d0 == 0.0 { 1.0 } else { d0 };
    let u = [dx / d0, dz / d0];
    let all = targets(&s);
    let mut found: Vec<(Found, Target)> = Vec::new();
    let sts = stands(strike_at, radii, js::or0(me.get("reach").num()));
    let (y0, y2) = (yp.n(0), yp.n(2));
    let at = move |stand: f64| [y0 + u[0] * stand, y2 + u[1] * stand];
    let mut pick = |t: &Target, from: &[Blow]| -> Option<(Found, Target)> {
        let px = y0 + rr[0] * t.side;
        let pz = y2 + rr[1] * t.side;
        let modes: &[bool] = if t.f < LOW { &[false, true] } else { &[false] };
        try_blows(tr, &w, from, t.h, [px, pz], &at, &sts, modes, drop, env.crouch).map(|b| (b, t.clone()))
    };
    let open_to = |t: &Target, from: &[Blow]| -> Vec<Blow> { if t.open { from.to_vec() } else { from.iter().filter(|b| !guarded(&s, t.f, t.side, Some(b.variant))).cloned().collect() } };
    if armour_on(knobs) {
        let thrusts: Vec<Blow> = list.iter().filter(|b| is_thrust(b.variant)).cloned().collect();
        let gs = if !thrusts.is_empty() { gaps(&s, w.head, env.muscle) } else { Vec::new() };
        for pass in [false, true] {
            for t in &gs {
                if t.guarded != pass || found.len() >= 2 {
                    continue;
                }
                if let Some(r) = pick(t, &thrusts) {
                    found.push(r);
                }
            }
        }
        let wk = weakened(&s);
        for pass in [false, true] {
            for t in &wk {
                if t.guarded != pass || found.len() >= 2 {
                    continue;
                }
                let from = if pass { list.clone() } else { open_to(t, &list) };
                if !from.is_empty() {
                    if let Some(r) = pick(t, &from) {
                        found.push(r);
                    }
                }
            }
        }
    }
    if found.is_empty() && knobs.get("pushy").num() > 0.0 {
        let wind = if me.get("wind").finite() { me.get("wind").num() } else { 1000.0 };
        let rest = num_or(knobs.get("cloneRest"), 250.0);
        let pk: &[bool] = if wind - WIND_HEAVY >= rest + WIND_SPARE { &[true, false] } else { &[false] };
        let two = w.grip.filter(|g| *g != 0.0).unwrap_or(1.0) == 2.0;
        let pushers: Vec<Blow> = blows(&w, pk, false).into_iter().filter(|b| b.heavy || (two && is_thrust(b.variant))).collect();
        let ord: Vec<&Target> = all.iter().filter(|t| t.id == "chest").chain(all.iter().filter(|t| t.id != "chest" && t.id != "disarm")).chain(all.iter().filter(|t| t.id == "disarm")).collect();
        for pass in [false, true] {
            if !found.is_empty() || pushers.is_empty() {
                break;
            }
            for t in &ord {
                if !pass && t.guarded {
                    continue;
                }
                let from = if pass { pushers.clone() } else { open_to(t, &pushers) };
                if !from.is_empty() {
                    if let Some(r) = pick(t, &from) {
                        found.push(r);
                        break;
                    }
                }
            }
        }
    }
    let mut tried = vec![false; all.len()];
    for pass in [false, true] {
        if found.len() >= 2 {
            break;
        }
        for (i, t) in all.iter().enumerate() {
            if if pass { tried[i] } else { t.guarded } {
                continue;
            }
            let from = if pass { list.clone() } else { open_to(t, &list) };
            if from.is_empty() {
                continue;
            }
            let r = pick(t, &from);
            if r.is_some() && !pass {
                tried[i] = true;
            }
            if let Some(r) = r {
                found.push(r);
            }
            if found.len() >= 2 {
                break;
            }
        }
        if found.len() >= 2 {
            break;
        }
    }
    if found.is_empty() {
        return Val::Null;
    }
    let read = read_of(knobs, skill);
    let take = if found.len() > 1 && rng() >= read { &found[1] } else { &found[0] };
    order(&take.0, &take.1, &s, knobs, rng, skill)
}

fn ok3(p: &Val) -> bool {
    matches!(p.inner(), Val::Arr(_)) && p.len() >= 3 && p.items().iter().all(|x| x.finite())
}

/// `downed(view, knobs, rng, strikeAt)`: the plan for a lying player, with
/// `goal`, or null.
pub fn downed(tr: &mut dyn Trials, view: &Val, knobs: &Val, rng: &mut dyn FnMut() -> f64, strike_at: f64, env: &Env) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let Some(w) = Wielded::from_val(me.get("blade")).filter(|w| w.key.is_some() && w.rig.is_some()) else { return Val::Null };
    let c = you.get("centre");
    if !matches!(c.inner(), Val::Arr(_)) {
        return Val::Null;
    }
    let c = [c.n(0), c.n(1), c.n(2)];
    let hv = you.get("head");
    let head = matches!(hv.inner(), Val::Arr(_)).then(|| [hv.n(0), hv.n(1), hv.n(2)]);
    let (mut ax, mut az) = match head {
        Some(h) => (h[0] - c[0], h[2] - c[2]),
        None => (1.0, 0.0),
    };
    let al = js::or0(js::hypot(ax, az));
    let al = if al == 0.0 { 1.0 } else { al };
    ax /= al;
    az /= al;
    let (mut px, mut pz) = (-az, ax);
    let mp = me.get("pos");
    if (mp.n(0) - c[0]) * px + (mp.n(2) - c[2]) * pz < 0.0 {
        px = -px;
        pz = -pz;
    }
    let skill = skill_of(knobs);
    let mut s = seen(view);
    s.set("down", true.into());
    let kinds: &[bool] = if heavy_ok(&s, me, knobs) { &[true, false] } else { &[false] };
    let list = blows(&w, kinds, true);
    let cd = knobs.get("crouchDrop");
    let drop = if cd.finite() { cd.num() } else { 0.3 };
    let radii = me.get("radius").num() + you.get("radius").num();
    let clear = me.get("radius").num() + HEAD_MARGIN + HEAD_SLACK;
    let lies = you.get("parts");
    let on = |p: &Val, at: [f64; 3], wt: f64| if ok3(p) { [at[0] + (p.n(0) - at[0]) * wt, at[1], at[2] + (p.n(2) - at[2]) * wt] } else { at };
    let mut spots: Vec<(&str, [f64; 3], &str)> = Vec::new();
    if let Some(h) = head {
        spots.push(("neck", on(lies.get("neck"), [c[0] + ax * 0.6 * al, (h[1] + c[1]) / 2.0, c[2] + az * 0.6 * al], NECK_W), "your neck"));
    }
    spots.push(("chest", on(lies.get("chest"), [c[0] + ax * 0.25 * al, c[1], c[2] + az * 0.25 * al], 1.0), "your chest"));
    spots.push(("hips", on(lies.get("hips"), c, 1.0), "your body"));
    let mut found: Vec<(Found, Target, [f64; 2])> = Vec::new();
    let reach = js::or0(me.get("reach").num());
    for (part, at, say) in spots {
        let sts = stands(js::min(DOWN_SIDE_MAX, js::max(strike_at, radii)), js::min(radii, 0.4), reach);
        let place = move |stand: f64| [at[0] + px * stand, at[2] + pz * stand];
        let ok: Vec<f64> = sts
            .into_iter()
            .filter(|&st| {
                let g = place(st);
                head.is_none_or(|h| js::hypot(g[0] - h[0], g[1] - h[2]) >= clear)
            })
            .collect();
        // (prone and rising: a body lying flat, its middle low, is stabbed
        // into no lower than DOWN_FLOOR, and struck no lower than DOWN_LOW,
        // where the blow still finds it)
        let h = if w.style == "dagger" { js::max(at[1] - DOWN_INTO, DOWN_FLOOR) } else { js::max(at[1], DOWN_LOW) } - mp.n(1);
        let Some(b) = try_blows(tr, &w, &list, h, [at[0], at[2]], &place, &ok, &[true], drop, env.crouch) else { continue };
        let t = Target { part: part.into(), h: 0.0, f: 0.0, side: 0.0, say: Some(say.into()), open: false, id: "down", rank: 1.0, guarded: false };
        let goal = place(b.stand);
        found.push((b, t, goal));
        if found.len() >= 2 {
            break;
        }
    }
    if found.is_empty() {
        return Val::Null;
    }
    let read = read_of(knobs, skill);
    let take = if found.len() > 1 && rng() >= read { &found[1] } else { &found[0] };
    let mut out = order(&take.0, &take.1, &s, knobs, rng, skill);
    out.set("goal", Val::pair(take.2[0], take.2[1]));
    out
}
