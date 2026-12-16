//! weapons.js's logic for what bodies hold (its models are the page's
//! drawing and are left out): held, items, heldIn, pair, grips, the swing a
//! body makes (swingFor, with the worn row and quickened timing), weights.
//! Rows stay `Val`s, as the arms frame brought them.

use std::collections::{BTreeMap, HashMap};

use clash_core::js;
use clash_core::val::Val;

use crate::net::Held;

/// Net's `holds`: (body, hand) → what that hand holds (hand 1 is the right).
pub type HoldMap = BTreeMap<(i64, i64), Held>;

pub const RIGHT: i64 = 1;
pub const BARE: &str = "fist";
pub const GLOVES: &str = "gloves";
pub const SHIELD_BURDEN_PM: f64 = 250.0;

/// The arms frame's tables (Net's `arms`).
#[derive(Debug, Clone)]
pub struct Arms {
    pub weapons: Val,
    pub attacks: Val,
    pub materials: Val,
    pub bows: Val,
    pub throws: Val,
    pub guns: Val,
}

impl Arms {
    /// `arms.weapons[id]` (None when missing or not a record).
    pub fn row(&self, id: &str) -> Option<&Val> {
        let r = self.weapons.get(id);
        matches!(r.inner(), Val::Obj(_)).then_some(r)
    }
    /// `arms.attacks[key]`, when truthy.
    pub fn attack(&self, key: &str) -> Option<&Val> {
        let r = self.attacks.get(key);
        r.truthy().then_some(r)
    }
    pub fn gun(&self, id: &str) -> Option<&Val> {
        let r = self.guns.get(id);
        r.truthy().then_some(r)
    }
}

/// The weapons module's own state by body and item (muscleOf, swingPmOf,
/// wornBy).
#[derive(Debug, Default, Clone)]
pub struct Weps {
    pub muscle: HashMap<i64, f64>,
    pub swing_pm: HashMap<i64, f64>,
    pub worn: HashMap<i64, Val>,
}

impl Weps {
    pub fn set_muscle(&mut self, body: i64, pm: f64) {
        if pm > 0.0 && pm != 1000.0 {
            self.muscle.insert(body, pm);
        } else {
            self.muscle.remove(&body);
        }
    }
    pub fn muscle_pm(&self, body: i64) -> f64 {
        self.muscle.get(&body).copied().filter(|m| *m != 0.0).unwrap_or(1000.0)
    }
    pub fn set_swing(&mut self, body: i64, pm: f64) {
        if pm > 0.0 && pm != 1000.0 {
            self.swing_pm.insert(body, pm);
        } else {
            self.swing_pm.remove(&body);
        }
    }
    /// setWorn: a record keeps the item's worn shape; anything else drops it.
    pub fn set_worn(&mut self, item: i64, worn: Option<Val>) {
        match worn {
            Some(w) if matches!(w.inner(), Val::Obj(_)) => {
                self.worn.insert(item, w);
            }
            _ => {
                self.worn.remove(&item);
            }
        }
    }
}

pub fn length_of(row: &Val) -> f64 {
    let l = row.get("length_mm");
    let v = if l.nullish() { row.get("blade_mm").num() } else { l.num() };
    if v.is_nan() || v == 0.0 { 0.0 } else { v }
}

/// The weapon's zones, base to tip (one made of its own figures when it
/// has none).
pub fn zones(row: &Val) -> Vec<Val> {
    let z = row.get("zones");
    if !z.items().is_empty() {
        return z.items().to_vec();
    }
    let mut o = Val::obj();
    o.set("from_mm", 0.0.into());
    o.set("to_mm", length_of(row).into());
    o.set("contact", row.get("contact").clone());
    let ht = row.get("half_thickness_mm").num();
    o.set("half_thickness_mm", (if ht.is_nan() { 0.0 } else { ht }).into());
    o.set("contact_area", row.get("contact_area").clone());
    o.set("pointed", false.into());
    o.set("soft", false.into());
    o.set("spikes", 0.0.into());
    vec![o]
}

/// `zones(row).some((z) => z.soft)`.
pub fn soft(row: &Val) -> bool {
    let z = row.get("zones");
    !z.items().is_empty() && z.items().iter().any(|z| z.get("soft").truthy())
}

fn of(holds: &HoldMap, body: i64, hand: i64) -> Option<&Held> {
    holds.get(&(body, hand)).filter(|h| h.weapon.as_deref().is_some_and(|w| !w.is_empty()))
}

/// Weapons.held: { id, weapon, hands, hand }.
#[derive(Debug, Clone, PartialEq)]
pub struct HeldNow {
    pub id: i64,
    pub weapon: String,
    pub hands: u8,
    pub left: bool,
}

pub fn held(holds: &HoldMap, body: i64) -> Option<HeldNow> {
    let right = of(holds, body, RIGHT);
    let left = of(holds, body, 1 - RIGHT);
    let h = right.or(left)?;
    let two = matches!((right, left), (Some(r), Some(l)) if r.item == l.item);
    Some(HeldNow { id: h.item, weapon: h.weapon.clone().unwrap(), hands: if two { 2 } else { 1 }, left: right.is_none() })
}

/// An entry of Weapons.items: { hand, item, weapon, grip }.
#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub left: bool,
    pub item: i64,
    pub weapon: String,
    pub grip: u8,
}

pub fn items(holds: &HoldMap, body: i64, arms: Option<&Arms>) -> Vec<Item> {
    let worn = |w: &str| match arms.and_then(|a| a.row(w)) {
        Some(row) => soft(row),
        None => w == GLOVES,
    };
    let left = of(holds, body, 1 - RIGHT);
    let right = of(holds, body, RIGHT);
    if let (Some(l), Some(r)) = (left, right) {
        if l.item == r.item && !worn(l.weapon.as_deref().unwrap()) {
            return vec![Item { left: false, item: r.item, weapon: r.weapon.clone().unwrap(), grip: 2 }];
        }
    }
    let mut out = Vec::new();
    if let Some(l) = left {
        out.push(Item { left: true, item: l.item, weapon: l.weapon.clone().unwrap(), grip: 1 });
    }
    if let Some(r) = right {
        out.push(Item { left: false, item: r.item, weapon: r.weapon.clone().unwrap(), grip: 1 });
    }
    out
}

pub fn held_in(holds: &HoldMap, body: i64, left: bool, arms: Option<&Arms>) -> Option<Item> {
    let list = items(holds, body, arms);
    list.iter().find(|e| e.grip == 2).or_else(|| list.iter().find(|e| e.left == left)).cloned()
}

pub fn pair(holds: &HoldMap, body: i64) -> bool {
    match (holds.get(&(body, 1 - RIGHT)), holds.get(&(body, RIGHT))) {
        (Some(l), Some(r)) => {
            let w = |h: &Held| h.weapon.as_deref().is_some_and(|w| !w.is_empty());
            w(l) && w(r) && l.item != r.item
        }
        _ => false,
    }
}

pub fn unlocked(weps: &Weps, row: &Val, body: i64) -> bool {
    let one = row.get("one_hand");
    let Some(m) = weps.muscle.get(&body).copied() else { return false };
    let push = one.get("push_pm").num();
    one.truthy() && m != 0.0 && push > 0.0 && m >= push
}

/// The grips weapon `id` can be held in by `body` (sorted), [] for none.
pub fn grips(arms: &Arms, weps: &Weps, id: &str, body: Option<i64>) -> Vec<u8> {
    let Some(row) = arms.row(id) else { return vec![] };
    if id == BARE || soft(row) {
        return vec![];
    }
    let d: u8 = if row.get("hands").num() >= 2.0 { 2 } else { 1 };
    let o = 3 - d;
    let other = arms.attack(&format!("{id}/light-{o}h")).is_some() || (o == 1 && body.is_some_and(|b| unlocked(weps, row, b)));
    let mut out = if other { vec![d, o] } else { vec![d] };
    out.sort();
    out
}

pub fn attack_row<'a>(arms: &'a Arms, id: &str, name: &str) -> Option<&'a Val> {
    if let Some(s) = arms.attack(&format!("{id}/{name}")) {
        return Some(s);
    }
    let r = arms.row(id)?.get("one_hand");
    let a = r.get(name);
    (r.truthy() && a.truthy()).then_some(a)
}

/// What a swing is made with: Weapons.swingFor's answer.
#[derive(Debug, Clone)]
pub struct Swing {
    pub weapon: String,
    pub row: Val,
    pub def: Val,
    pub item: Option<i64>,
    pub hands: u8,
    pub left: bool,
    pub bare: bool,
    pub one_arm: bool,
    pub grip: u8,
    pub attack: String,
    pub paired: bool,
}

fn quickened(weps: &Weps, body: i64, def: Val) -> Val {
    let Some(pm) = weps.swing_pm.get(&body).copied() else { return def };
    if !def.truthy() || pm == 0.0 {
        return def;
    }
    let t = |ms: &Val| js::round((ms.num() * 1000.0) / pm);
    let mut q = def.spread();
    q.set("windup_ms", t(def.get("windup_ms")).into());
    q.set("active_ms", t(def.get("active_ms")).into());
    q.set("recover_ms", t(def.get("recover_ms")).into());
    q
}

pub fn worn_row(arms: &Arms, weps: &Weps, item: Option<i64>, id: &str, row: &Val) -> Val {
    let w = item.and_then(|i| weps.worn.get(&i));
    let own = arms.row(id);
    let (Some(w), Some(own)) = (w, own) else { return row.clone() };
    if !row.truthy() {
        return row.clone();
    }
    let num0 = |v: &Val| {
        let n = v.num();
        if n.is_nan() { 0.0 } else { n }
    };
    let shift = num0(row.get("grip_mm")) - num0(own.get("grip_mm"));
    let mut out = row.spread();
    out.set("worn", true.into());
    if w.get("end_mm").finite() {
        let end = w.get("end_mm").num() - shift;
        let mut list: Vec<Val> = zones(row).into_iter().filter(|z| z.get("from_mm").num() < end).map(|z| z.spread()).collect();
        if let Some(last) = list.last_mut() {
            let to = js::min(last.get("to_mm").num(), end);
            last.set("to_mm", to.into());
        }
        out.set("zones", Val::Arr(list));
    }
    if let Val::Arr(parts) = w.get("parts").inner() {
        let parts: Vec<Val> = parts
            .iter()
            .map(|p| {
                let mut q = p.spread();
                q.set("from_mm", (p.get("from_mm").num() - shift).into());
                q.set("to_mm", (p.get("to_mm").num() - shift).into());
                q
            })
            .collect();
        let g = parts.iter().fold(0.0, |a, p| a + num0(p.get("weight_g")));
        out.set("parts", Val::Arr(parts));
        out.set("weight_g", g.into());
    }
    out
}

fn swing_any(arms: &Arms, weps: &Weps, holds: &HoldMap, body: i64, kind: &str, hand: Option<bool>, able: Option<(bool, bool)>) -> Option<Swing> {
    if let Some(left) = hand {
        return swing_in(arms, weps, holds, body, kind, left, able);
    }
    let h = held(holds, body);
    let id = h.as_ref().map_or(BARE.to_string(), |h| h.weapon.clone());
    let mut row = arms.row(&id)?.clone();
    let mut def = arms.attack(&format!("{id}/{kind}"))?.clone();
    let mut attack = kind.to_string();
    if let Some(h) = &h {
        let own: u8 = if row.get("hands").num() >= 2.0 { 2 } else { 1 };
        if grips(arms, weps, &id, Some(body)).len() > 1 && h.hands != own {
            let name = format!("{kind}-{}h", h.hands);
            if let Some(other) = attack_row(arms, &id, &name) {
                def = other.clone();
                attack = name;
                if let Some(r) = arms.row(&format!("{id}-{}h", h.hands)) {
                    row = r.clone();
                }
            }
        }
    }
    Some(match h {
        Some(h) => Swing { weapon: id, row, def, item: Some(h.id), hands: h.hands, left: h.left, bare: false, one_arm: false, grip: h.hands, attack, paired: false },
        None => Swing { weapon: id, row, def, item: None, hands: 1, left: false, bare: true, one_arm: false, grip: 1, attack, paired: false },
    })
}

fn swing_in(arms: &Arms, weps: &Weps, holds: &HoldMap, body: i64, kind: &str, left: bool, able: Option<(bool, bool)>) -> Option<Swing> {
    if let Some((l, r)) = able {
        if !(if left { l } else { r }) {
            return None;
        }
    }
    let e = held_in(holds, body, left, Some(arms));
    let id = e.as_ref().map_or(BARE.to_string(), |e| e.weapon.clone());
    let mut row = arms.row(&id)?.clone();
    let mut def = arms.attack(&format!("{id}/{kind}"))?.clone();
    let mut attack = kind.to_string();
    let Some(e) = e else {
        let other = held_in(holds, body, !left, Some(arms)).is_some();
        return Some(Swing { weapon: id, row, def, item: None, hands: 1, left, bare: true, one_arm: other, grip: 1, attack, paired: false });
    };
    let own: u8 = if row.get("hands").num() >= 2.0 { 2 } else { 1 };
    if grips(arms, weps, &id, Some(body)).len() > 1 && e.grip != own {
        let name = format!("{kind}-{}h", e.grip);
        if let Some(other) = attack_row(arms, &id, &name) {
            def = other.clone();
            attack = name;
            if let Some(r) = arms.row(&format!("{id}-{}h", e.grip)) {
                row = r.clone();
            }
        }
    }
    Some(Swing { weapon: id, row, def, item: Some(e.item), hands: e.grip, left: e.left, bare: false, one_arm: false, grip: e.grip, attack, paired: false })
}

/// Weapons.swingFor: the swing `body` makes as `kind` (with `hand`, that
/// hand's; `able`, the hands it can use).
pub fn swing_for(arms: &Arms, weps: &Weps, holds: &HoldMap, body: i64, kind: &str, hand: Option<bool>, able: Option<(bool, bool)>) -> Option<Swing> {
    let mut out = swing_any(arms, weps, holds, body, kind, hand, able)?;
    if !out.bare {
        out.row = worn_row(arms, weps, out.item, &out.weapon, &out.row);
    }
    if weps.swing_pm.contains_key(&body) {
        out.def = quickened(weps, body, out.def);
    }
    Some(out)
}

pub fn part_grams(part: &Val, materials: &Val) -> Option<f64> {
    let name = part.get("material");
    let m = match name.inner() {
        Val::Str(s) => materials.get(s.as_str()),
        _ => return None,
    };
    let d = m.get("density");
    let ok = matches!(d, Val::Num(n) if n.fract() == 0.0 && n.abs() <= 9007199254740991.0);
    if !ok {
        return None;
    }
    let v = ((part.get("to_mm").num() - part.get("from_mm").num()) * part.get("width_mm").num() * part.get("thickness_mm").num() * d.num()) / 1_000_000.0;
    Some(v.floor())
}

pub fn weight(arms: &Arms, id: &str) -> Option<f64> {
    let row = arms.row(id)?;
    let parts = row.get("parts").items();
    if parts.is_empty() {
        return None;
    }
    let mut sum = 0.0;
    for p in parts {
        sum += part_grams(p, &arms.materials)?;
    }
    Some(sum)
}

pub fn item_grams(arms: &Arms, weps: &Weps, id: &str, item: i64) -> Option<f64> {
    if let Some(w) = weps.worn.get(&item) {
        if let Val::Arr(parts) = w.get("parts").inner() {
            let mut sum = 0.0;
            for p in parts {
                sum += part_grams(p, &arms.materials)?;
            }
            return Some(sum);
        }
    }
    weight(arms, id)
}

/// Weapons.carried: the grams of what `body`'s hands hold (a shield's at
/// its burden; worn gloves none), None when a weight is unknown.
pub fn carried(arms: &Arms, weps: &Weps, holds: &HoldMap, body: i64) -> Option<f64> {
    let mut sum = 0.0;
    for e in items(holds, body, Some(arms)) {
        let row = arms.row(&e.weapon);
        if row.is_some_and(soft) {
            continue;
        }
        let g = item_grams(arms, weps, &e.weapon, e.item)?;
        sum += if row.is_some_and(|r| r.get("plate").truthy()) { (g * SHIELD_BURDEN_PM) / 1000.0 } else { g };
    }
    Some(sum)
}
