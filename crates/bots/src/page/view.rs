//! What a bot's mind is shown (bout.js's view, 814-980): its own body and
//! hands, the foe's, the floor's items and the rack's, as a record the
//! minds take (Bout.view's keys and order).

use std::collections::HashMap;

use clash_core::attack::{self, Def, Move, Opts, Row, Style};
use clash_core::js;
use clash_core::motion::Motion;
use clash_core::rig::Root;
use clash_core::val::Val;

use super::weapons::{self, Arms, HoldMap, Weps};

/// Mortal.state: "alive", "unconscious" or "dead" (caps null: alive).
pub fn mortal_state(caps: Option<i64>) -> &'static str {
    const CONSCIOUS: i64 = 4;
    const ALIVE: i64 = 5;
    match caps {
        None => "alive",
        Some(c) if c & (1 << ALIVE) == 0 => "dead",
        Some(c) if c & (1 << CONSCIOUS) != 0 => "alive",
        Some(_) => "unconscious",
    }
}

/// Attack.style of a row (and grip), by its name.
pub fn style_of(row: &Val, grip: Option<f64>) -> Style {
    attack::style(Some(&Row::from_val(row)), grip)
}
pub fn style_name(s: Style) -> &'static str {
    match s {
        Style::Blade => "blade",
        Style::Blade2 => "blade2",
        Style::Spear => "spear",
        Style::Spear1 => "spear1",
        Style::Dagger => "dagger",
        Style::Fists => "fists",
        Style::Shield => "shield",
    }
}
/// Attack.plateOf(row) is truthy.
pub fn plated(row: &Val) -> bool {
    Row::from_val(row).plate.is_some()
}

/// Clone.weapon: the hand whose item is its weapon (the right first; a
/// shield only when no other), with that weapon's id.
pub fn clone_weapon(holds: &HoldMap, body: i64, arms: Option<&Arms>) -> Option<(String, bool)> {
    let plated = |w: &str| arms.and_then(|a| a.row(w)).is_some_and(plated);
    let mut shield = None;
    for (n, left) in [(weapons::RIGHT, false), (1 - weapons::RIGHT, true)] {
        let Some(h) = holds.get(&(body, n)) else { continue };
        let Some(w) = h.weapon.as_deref().filter(|w| !w.is_empty()) else { continue };
        if !plated(w) {
            return Some((w.to_string(), left));
        }
        if shield.is_none() {
            shield = Some((w.to_string(), left));
        }
    }
    shield
}

/// Bout.weaponSwing: the light swing of `id`'s weapon hand.
pub fn weapon_swing(arms: &Arms, weps: &Weps, holds: &HoldMap, id: i64) -> Option<weapons::Swing> {
    match clone_weapon(holds, id, Some(arms)) {
        Some((_, left)) => weapons::swing_for(arms, weps, holds, id, "light", Some(left), None),
        None => weapons::swing_for(arms, weps, holds, id, "light", None, None),
    }
}

/// Bout.reach, cached per row, style, grip and hand: the horizontal
/// reach of the tip over a standing light swing aimed REACH_AIM m up.
#[derive(Default)]
pub struct Reach {
    keys: HashMap<String, u32>,
    got: HashMap<(u32, &'static str, u8, bool), f64>,
}

const REACH_AIM: f64 = 1.3;
const REACH_SAMPLES: usize = 24;

impl Reach {
    /// The row's key for the core's measures (one per distinct row).
    pub fn key_of(&mut self, row: &Val) -> u32 {
        let k = format!("{row:?}");
        if let Some(&n) = self.keys.get(&k) {
            return n;
        }
        let n = self.keys.len() as u32;
        self.keys.insert(k, n);
        // (lent to the core's trials, as Core.rowKey's rows are)
        clash_core::ffi::lend_row(n, Row::from_val(row));
        n
    }
    /// The key of a row already kept.
    pub fn known_key(&self, row: &Val) -> Option<u32> {
        self.keys.get(&format!("{row:?}")).copied()
    }
    pub fn reach(&mut self, m: &mut Motion, row: &Val, style: Style, grip: u8, left: bool) -> f64 {
        let key = self.key_of(row);
        let id = (key, style_name(style), grip, left);
        if let Some(r) = self.got.get(&id) {
            return *r;
        }
        let w = Row::from_val(row);
        // (Bout.begin: canSwing holds with both hands free)
        let variant = attack::variant(&Move { fwd: 0.0, side: 0.0, ground: Some(true), crouch: false, down: false, boost: None }, style, false);
        let def = Def { windup_ms: 100.0, active_ms: 100.0, recover_ms: 100.0 };
        let mut s = attack::start(&def, false, variant, 0.0, Some(0.0), Some(0.0), None);
        attack::wield(&mut s, Some(&w), &Opts { left, grasp: Some((true, true)), grip: Some(grip as f64), one_arm: false, paired: false });
        m.attack();
        let Motion { rig, attack, .. } = m;
        let c = attack.as_mut().unwrap();
        let st = c.stances.clone();
        let pitch = c.aim_pitch(rig, &st, key, &w, &s, REACH_AIM);
        if pitch.is_finite() {
            s.pitch = pitch;
        }
        let mut most: f64 = 0.0;
        for (_, tip) in c.path(rig, &Root::default(), &st.t1, &w, &s, 0.0, REACH_SAMPLES) {
            most = js::max(most, js::hypot(tip[0], tip[2]));
        }
        self.got.insert(id, most);
        most
    }
}

/// What the page knows of the bot itself (mindView's `me`).
pub struct Me {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub posture: f64,
    pub caps: Option<i64>,
    pub radius: f64,
    pub wind: f64,
    pub capacity: f64,
    pub body: Val,
    pub kind: Val,
}

/// What it sees of its foe (mindView's `you`); Val::Null where not told.
pub struct You {
    pub pos: [f64; 3],
    pub posture: f64,
    pub caps: Option<i64>,
    pub id: i64,
    pub yaw: f64,
    pub swinging: bool,
    pub swing: Val,
    pub radius: f64,
    pub chest: Option<f64>,
    pub top: Option<f64>,
    pub centre: Option<[f64; 3]>,
    pub head: Option<[f64; 3]>,
    pub parts: Val,
    pub joints: Val,
    pub look: Val,
}

/// The fighter's side of it: its grasp, its swing and order.
pub struct Fighter {
    pub id: i64,
    pub grasp: (bool, bool),
    /// its swing running: (activeEnd, recover)
    pub swing: Option<(f64, f64)>,
    pub order: bool,
}

/// A floor item it could take up: { id, pos, row, rowId }.
pub struct FloorItem {
    pub id: i64,
    pub pos: [f64; 3],
    pub row: Option<Val>,
    pub row_id: String,
}

fn v3(p: [f64; 3]) -> Val {
    Val::Arr(p.iter().map(|&x| Val::Num(x)).collect())
}
fn hand_word(left: bool) -> Val {
    (if left { "left" } else { "right" }).into()
}

/// Bout.handsOf: what body `id` shows in its hands.
pub fn hands_of(arms: &Arms, holds: &HoldMap, id: i64) -> Val {
    let mut armed = false;
    let mut hand = Val::Null;
    let mut gloves = false;
    let mut shield = Val::Null;
    let mut family: Option<Val> = None;
    let mut plate: Option<Val> = None;
    for (left, n) in [(false, 1), (true, 0)] {
        let Some(h) = holds.get(&(id, n)) else { continue };
        let Some(w) = h.weapon.as_deref() else { continue };
        let Some(row) = arms.row(w) else { continue };
        let r = Row::from_val(row);
        let st = attack::style(Some(&r), None);
        if arms.gun(w).is_some() && !armed {
            armed = true;
            hand = hand_word(left);
            family = Some(carry_name(attack::carry_of(Some(&r), Some(1.0), false)).into());
            continue;
        }
        if st == Style::Shield {
            if shield.nullish() {
                shield = hand_word(left);
                plate = Some(w.into());
            }
        } else if st == Style::Fists {
            gloves = true;
            if family.as_ref().is_none_or(|f| !f.truthy()) {
                family = Some("fists".into());
            }
        } else if !armed {
            let o = holds.get(&(id, 1 - n));
            armed = true;
            hand = hand_word(left);
            let grip = if o.is_some_and(|o| o.item == h.item) { 2.0 } else { 1.0 };
            family = Some(carry_name(attack::carry_of(Some(&r), Some(grip), false)).into());
        }
    }
    let mut out = Val::obj();
    out.set("armed", armed.into());
    out.set("hand", hand);
    out.set("gloves", gloves.into());
    out.set("shield", shield);
    // (keys added after, in the order the page first sets them)
    let mut order: Vec<(&str, Val)> = vec![];
    if let Some(f) = family {
        order.push(("family", f));
    }
    if let Some(p) = plate {
        order.push(("plate", p));
    }
    // (the page sets `family` and `plate` as it meets them: a plate first
    // when the shield is the right hand's and the weapon the left's)
    if order.len() == 2 && plate_first(arms, holds, id) {
        order.swap(0, 1);
    }
    for (k, v) in order {
        out.set(k, v);
    }
    out
}

/// Whether handsOf sets `plate` before `family` (the hand it meets first,
/// the right, holds the shield).
fn plate_first(arms: &Arms, holds: &HoldMap, id: i64) -> bool {
    let Some(h) = holds.get(&(id, 1)) else { return false };
    let Some(w) = h.weapon.as_deref() else { return false };
    arms.gun(w).is_none() && arms.row(w).is_some_and(|row| style_of(row, None) == Style::Shield)
}

pub fn carry_name(c: attack::CarryKind) -> &'static str {
    use attack::CarryKind as C;
    match c {
        C::Blade => "blade",
        C::Blade2 => "blade2",
        C::Spear => "spear",
        C::Spear1 => "spear1",
        C::Short => "short",
        C::Side => "side",
        C::Fists => "fists",
        C::Shield => "shield",
    }
}

/// Bout.twoOnly: the row is held only in two hands.
pub fn two_only(arms: Option<&Arms>, weps: &Weps, id: Option<&str>, row: Option<&Val>) -> bool {
    let Some(row) = row else { return false };
    let g = match (arms, id) {
        (Some(a), Some(id)) if !id.is_empty() => weapons::grips(a, weps, id, None),
        _ => vec![],
    };
    if !g.is_empty() { !g.contains(&1) } else { row.get("hands").num() >= 2.0 }
}

/// Weapons.style(row) is neither the gloves' nor a shield's.
fn is_weapon(row: Option<&Val>) -> bool {
    row.is_some_and(|r| !matches!(style_of(r, None), Style::Fists | Style::Shield))
}

pub struct Ctx<'a> {
    pub arms: Option<&'a Arms>,
    pub weps: &'a Weps,
    pub holds: &'a HoldMap,
    /// the rig's posing, for reaches and blades (None: no rig yet)
    pub motion: Option<&'a mut Motion>,
    pub reach: &'a mut Reach,
    /// the rig's posing handle, as blade records carry it
    pub rig_handle: f64,
    /// Bout's rackView(rack, holds, arms): the first row's filled places
    pub rack: Val,
}

impl Ctx<'_> {
    fn held_reach(&mut self, held: Option<&weapons::Swing>) -> f64 {
        let (Some(h), Some(m)) = (held, self.motion.as_deref_mut()) else { return 0.0 };
        let st = style_of(&h.row, Some(h.grip as f64));
        self.reach.reach(m, &h.row, st, h.grip, h.left)
    }
    fn blade(&mut self, held: &weapons::Swing) -> Val {
        let mut b = Val::obj();
        b.set("row", held.row.clone());
        b.set("style", style_name(style_of(&held.row, Some(held.grip as f64))).into());
        b.set("grip", (if held.grip == 0 { 1.0 } else { held.grip as f64 }).into());
        b.set("hand", hand_word(held.left));
        b.set("rig", self.rig_handle.into());
        b
    }
}

/// Bout.view.
pub fn view(c: &mut Ctx, f: &Fighter, fighting: bool, me: &Me, you: &You, items: &[FloorItem]) -> Val {
    let held = c.arms.and_then(|a| weapon_swing(a, c.weps, c.holds, f.id));
    let chest = you.chest.unwrap_or(you.pos[1] + 1.3);
    let mut s = Val::obj();
    s.set("pos", v3(me.pos));
    s.set("yaw", me.yaw.into());
    s.set("posture", me.posture.into());
    s.set("alive", (mortal_state(me.caps) != "dead").into());
    s.set("awake", (mortal_state(me.caps) == "alive").into());
    let mut grasp = Val::obj();
    grasp.set("left", f.grasp.0.into());
    grasp.set("right", f.grasp.1.into());
    s.set("grasp", grasp);
    s.set("armed", held.as_ref().is_some_and(|h| !h.bare && !plated(&h.row)).into());
    let mut empty = Val::obj();
    empty.set("left", (!c.holds.contains_key(&(f.id, 0))).into());
    empty.set("right", (!c.holds.contains_key(&(f.id, 1))).into());
    s.set("empty", empty);
    s.set("reach", c.held_reach(held.as_ref()).into());
    s.set("style", held.as_ref().map_or(Val::Null, |h| style_name(style_of(&h.row, Some(h.grip as f64))).into()));
    s.set("hand", hand_word(held.as_ref().is_some_and(|h| h.left)));
    s.set("radius", me.radius.into());
    s.set("swinging", (f.swing.is_some() || f.order).into());
    s.set("readyAt", f.swing.map_or(0.0, |(end, rec)| end + rec).into());
    if let Some((end, _)) = f.swing {
        s.set("strikeEnd", end.into());
    }
    s.set("wind", (if me.wind.is_finite() { me.wind } else { 1000.0 }).into());
    s.set("capacity", (if me.capacity.is_finite() { me.capacity } else { 1000.0 }).into());
    s.set("body", if me.body.truthy() { me.body.clone() } else { Val::Null });
    s.set("kind", if me.kind.truthy() { me.kind.clone() } else { Val::Null });
    let blade = match (&held, c.motion.is_some()) {
        (Some(h), true) => c.blade(h),
        _ => Val::Null,
    };
    s.set("blade", blade);

    let mut o = Val::obj();
    o.set("pos", v3(you.pos));
    o.set("radius", you.radius.into());
    o.set("alive", (mortal_state(you.caps) != "dead").into());
    o.set("awake", (mortal_state(you.caps) == "alive").into());
    o.set("down", (you.posture != 0.0).into());
    o.set("chest", chest.into());
    o.set("top", you.top.unwrap_or(chest).into());
    o.set("centre", you.centre.map_or(Val::Null, v3));
    o.set("head", you.head.map_or(Val::Null, v3));
    o.set("parts", if you.parts.truthy() { you.parts.clone() } else { Val::Null });
    o.set("joints", if you.joints.truthy() { you.joints.clone() } else { Val::Null });
    let theirs = c.arms.and_then(|a| weapon_swing(a, c.weps, c.holds, you.id));
    o.set("reach", if c.arms.is_some() { c.held_reach(theirs.as_ref()).into() } else { Val::Null });
    o.set("yaw", if you.yaw.is_finite() { you.yaw.into() } else { Val::Null });
    o.set("swinging", you.swinging.into());
    if you.swing.truthy() {
        o.set("swing", you.swing.clone());
    }
    o.set("hands", c.arms.map_or(Val::Null, |a| hands_of(a, c.holds, you.id)));
    o.set("look", if you.look.truthy() { you.look.clone() } else { Val::Null });
    if let (Some(_), Some(_)) = (c.arms, c.motion.as_ref()) {
        if let Some(h) = &theirs {
            let b = c.blade(h);
            o.set("blade", b);
        }
    }

    let items: Vec<Val> = items
        .iter()
        .map(|it| {
            let mut x = Val::obj();
            x.set("id", (it.id as f64).into());
            x.set("pos", v3(it.pos));
            x.set("weapon", is_weapon(it.row.as_ref()).into());
            x.set("two", two_only(c.arms, c.weps, Some(&it.row_id), it.row.as_ref()).into());
            x
        })
        .collect();

    let mut v = Val::obj();
    v.set("fighting", fighting.into());
    v.set("self", s);
    v.set("other", o);
    v.set("items", Val::Arr(items));
    v.set("rack", c.rack.clone());
    v
}

/// Bout's rackView: the first row's shown places, as { place, item, pos, weapon, two }.
pub fn rack_view(arms: Option<&Arms>, weps: &Weps, holds: &HoldMap, rack: &std::collections::BTreeMap<i64, Option<crate::net::Held>>, places: &[crate::page::rack::Place]) -> Val {
    let Some(a) = arms else { return Val::Arr(vec![]) };
    let out = crate::page::rack::shown(places, rack, holds)
        .into_iter()
        .filter(|(p, ..)| *p < crate::page::rack::ROW)
        .map(|(p, w, item)| {
            let r = a.weapons.get(w);
            let row = if r.truthy() { Some(r) } else { None };
            let pos = places.iter().find(|q| q.place == p).map_or(Val::Undef, |q| v3(q.pos));
            let mut x = Val::obj();
            x.set("place", (p as f64).into());
            x.set("item", (item as f64).into());
            x.set("pos", pos);
            x.set("weapon", is_weapon(row).into());
            x.set("two", two_only(arms, weps, Some(w), row).into());
            x
        })
        .collect();
    Val::Arr(out)
}
