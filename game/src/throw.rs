//! Throwing (ranged, part 2, slice 1; the design is
//! `docs/superpowers/specs/2026-12-05-throwing-design.md`, after the bow's,
//! `2026-12-03-ranged-bow-design.md`, whose flight and landing it shares).
//!
//! - **What is thrown.** Any held weapon or shield whose row has a `throws`
//!   row ([`crate::arms::THROWS`]): its shape, the one authored fact about a
//!   throw (point first, end over end, flat), and (slice 3) the share of
//!   its blow that lands (`blow_pm`, [`crate::arms::THROW_BLOWS`]: the
//!   bow's is small). The gloves and the fist have none. A thrown bow's
//!   arrows stay with the thrower ([`crate::shot::carry_off`]).
//! - **The wind-up** ([`wind_up`]): Y and a hand's attack button. The
//!   server stamps its start in the body's `draws` row (the bow's draw and
//!   a throw's wind-up are one thing to the server: when the arm began to
//!   gather); `shot::let_down` ends it. A full wind-up takes
//!   `throw.windup_ms`.
//! - **The throw** ([`throw`]): the body holds the item in that hand, the
//!   hands that hold it grasp, it is not knocked open, clashed, flinched,
//!   retching, moving an item, guarding or mid-swing, and the wind-up has
//!   run long enough by the server's own clock for at least
//!   `throw.least_pm` of a full one; the share claimed is held to what the
//!   clock allows. The thing leaves at its full speed ([`full_mm_s`]) × that
//!   share, along the look, plus the thrower's own motion (held to a walk).
//!   It is `Place::Flying` with a `loosed` row, as an arrow.
//! - **The speed** ([`full_mm_s`]): the force model's arm drives the thing
//!   and the arm's own share of the body (the clicked thrust's
//!   [`crate::force::THRUST_BODY_SHARE_G`]) along the throwing arc
//!   (`throw.arc_mm`) with a force in proportion to the push (the arm's
//!   push read at a metre, [`crate::live::ARM_PUSH_NMM`]; two hands push as
//!   two, a stronger body's muscle harder, an arrow in the arm at
//!   `lodged.arm_pm`): `½ (M + share) v² = F × arc`. Nothing per weapon.
//! - **Flight and landing** are the bow's: the browser flies it (by its
//!   shape, `game/client/throw.js`) and reports what it meets: a body or a
//!   weapon as a `shot` line naming the item, the attack [`ATTACK`] and
//!   what leads ([`VARIANTS`]; `crate::strike::apply_shot`), the room as a
//!   `land` line ([`land_in`]: a thrown thing that does not stick lies on
//!   the floor as any dropped item, and is picked up so).

use fold3::schema::Db;

use crate::bodies::{self, LEFT, PLAYER, RIGHT};
#[cfg(test)]
use crate::bodies::CLONE;
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Draw, ItemId, ItemRow, Loosed, Place, Weapon};

/// The shapes ([`crate::schema::ThrowRow::shape`]): point first, no tumble.
pub const POINT: u8 = 0;
/// End over end, about the balance point.
pub const TUMBLE: u8 = 1;
/// Flat, spinning about its face.
pub const FLAT: u8 = 2;
/// The attack a thrown thing's `strikes` row keeps; the cadence passes
/// over it.
pub const ATTACK: &str = "throw";
/// What leads a thrown thing into what it meets: an edge, a point, or a
/// blunt face (a blade's flat, a hilt, a haft, a head, a shield's rim).
pub const VARIANTS: [&str; 3] = ["edge", "point", "blunt"];
/// The contact area a blade's flat meets with when it lands flat (the
/// plain blunt figure of the hafts, the spear's shaft and the shields).
pub const FLAT_AREA: i32 = 1900;

/// A shape's name, as the `arms` frame carries it.
pub fn shape_name(shape: u8) -> &'static str {
    match shape {
        POINT => "point",
        TUMBLE => "tumble",
        FLAT => "flat",
        _ => "none",
    }
}

/// The `throw.*` knobs the server reads, in their own units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// The throwing arc the arm drives the thing along, mm.
    pub arc_mm: i64,
    /// ms for a full wind-up.
    pub windup_ms: i64,
    /// The least share of a full wind-up that throws, per mille.
    pub least_pm: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| crate::tuning::value_in(r, key);
        Ok(Knobs {
            arc_mm: get("throw.arc_mm")? / 1000,
            windup_ms: get("throw.windup_ms")? / 1000,
            least_pm: get("throw.least_pm")?,
        })
    }
}

/// The speed a thing of `mass_g` leaves the hand at after a full wind-up,
/// mm/s: `v² = 2 F arc ÷ (M + share)`, `F` the arm's push read at a metre
/// ([`crate::live::ARM_PUSH_NMM`] ÷ 1000 N) × `hands` (two push as
/// [`crate::live::TWO_HANDS`]) × `push_pm` (the body's muscle) × `arm_pm`
/// (an arrow in the arm), the share [`crate::force::THRUST_BODY_SHARE_G`].
pub fn full_mm_s(mass_g: i64, hands: u8, push_pm: i64, arm_pm: i64, arc_mm: i64) -> i64 {
    let h: u128 = if hands >= 2 { crate::live::TWO_HANDS as u128 } else { 1 };
    let m = (mass_g.max(0) + crate::force::THRUST_BODY_SHARE_G).max(1) as u128;
    // v² (mm²/s²) = 2 × push[N·mm] × hands × push_pm × arm_pm/1000 × arc[mm] ÷ m[g]
    let v2 = 2 * crate::live::ARM_PUSH_NMM.max(0) as u128 * h * push_pm.max(0) as u128 * arm_pm.clamp(0, 1000) as u128 / 1000 * arc_mm.max(0) as u128 / m;
    i64::try_from(v2.isqrt()).unwrap_or(i64::MAX)
}

/// The share of a full wind-up after `held_ms`, per mille.
pub fn share_pm(k: &Knobs, held_ms: i64) -> i64 {
    (held_ms.max(0) * 1000 / k.windup_ms.max(1)).min(1000)
}

/// `weapon`'s balance point, mm from its base (its parts' masses at
/// `density`), or half its length with no mass.
pub fn balance_mm(weapon: &Weapon, density: &impl Fn(&str) -> Option<i32>) -> f64 {
    let (mut mass, mut first) = (0.0f64, 0.0f64);
    for p in &weapon.parts {
        let Some(d) = density(&p.material) else { continue };
        let g = crate::arms::part_g(p, d) as f64;
        mass += g;
        first += g * (f64::from(p.from_mm) + f64::from(p.to_mm)) / 2.0;
    }
    if mass > 0.0 { first / mass } else { f64::from(weapon.length_mm) / 2.0 }
}

/// [`balance_mm`] at the densities committed in `r`.
pub fn balance_in(r: &ArenaRead<'_>, weapon: &Weapon) -> fold3::Result<f64> {
    let mut densities = std::collections::BTreeMap::new();
    for p in &weapon.parts {
        if !densities.contains_key(&p.material)
            && let Some(m) = r.item_materials.get(&p.material)?
        {
            densities.insert(p.material.clone(), m.density);
        }
    }
    Ok(balance_mm(weapon, &|n: &str| densities.get(n).copied()))
}

/// `weapon` landing flat (a thrown thing whose blunt side leads, the
/// `blunt` variant): every zone blunt and pointless; an edge's zone meets
/// with its flat, as wide as the widest part over it (half of it either
/// side of its line) and a contact area of [`FLAT_AREA`] at least.
pub fn blunted(weapon: &Weapon) -> Weapon {
    let mut w = weapon.clone();
    for z in &mut w.zones {
        if z.contact != crate::schema::Contact::Blunt {
            let wide = weapon
                .parts
                .iter()
                .filter(|p| p.from_mm < z.to_mm && p.to_mm > z.from_mm)
                .map(|p| p.width_mm)
                .max()
                .unwrap_or(0);
            z.contact = crate::schema::Contact::Blunt;
            z.contact_area = z.contact_area.max(FLAT_AREA);
            z.half_thickness_mm = z.half_thickness_mm.max(wide / 2);
        }
        z.pointed = false;
    }
    w
}

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not throw: {e}"),
    }
}

/// What `body` would throw with `hand`: the item that hand holds, its row,
/// and the hands that hold it and grasp; refused (as [`Refused`]) when the
/// hand holds nothing, the thing is not thrown, or the hand cannot grasp.
fn thrown_by(r: &ArenaRead<'_>, body: BodyId, hand: u8) -> fold3::Result<(ItemId, ItemRow, Vec<u8>)> {
    if hand != LEFT && hand != RIGHT {
        return refuse("a hand is 0 or 1".into());
    }
    let Some(item) = r.holds.get(&(body, hand))? else {
        return refuse(format!("hand {hand} holds nothing"));
    };
    let Some(row) = r.items.get(&item)? else {
        return refuse(format!("there is no item {item}"));
    };
    if r.throws.get(&row.weapon)?.is_none() {
        return refuse(format!("the {} is not thrown", row.weapon));
    }
    let (_, held) = crate::caps::read(r, body)?;
    let grasps = |h: u8| held & (1 << (crate::caps::GRASP_LEFT + h)) != 0;
    if !grasps(hand) {
        return refuse(format!("hand {hand} cannot grasp"));
    }
    let mut hands = Vec::new();
    for h in [LEFT, RIGHT] {
        if r.holds.get(&(body, h))? == Some(item) && grasps(h) {
            hands.push(h);
        }
    }
    Ok((item, row, hands))
}

/// Why `body` cannot wind up or throw now, if it cannot: it is a fighter,
/// alive and awake, not knocked open, clashed, flinched, retching or
/// moving an item, its guard is down and it is not mid-swing.
fn unable(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<Option<String>> {
    if !bodies::is_fighter(body) {
        return Ok(Some(format!("body {body} is no fighter")));
    }
    let (_, held) = crate::caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(crate::caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(crate::caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    if let Some(g) = r.guards.get(&body)? {
        if now_ms < g.open_until_ms {
            return Ok(Some("opened".into()));
        }
        if g.since_ms != 0 {
            return Ok(Some("blocking".into()));
        }
    }
    if r.clashes.get(&body)?.is_some_and(|s| now_ms < s.until_ms) {
        return Ok(Some("clashed".into()));
    }
    if crate::pain::flinched(r, body, now_ms)? {
        return Ok(Some("flinched".into()));
    }
    if crate::organs::retching(r, body, now_ms)? {
        return Ok(Some("retching".into()));
    }
    if r.moves.get(&body)?.is_some_and(|m| now_ms < m.until_ms) {
        return Ok(Some("stowing or drawing".into()));
    }
    if crate::strike::recovered_at(r, body, now_ms)?.is_some_and(|t| now_ms < t) {
        return Ok(Some("mid-swing".into()));
    }
    Ok(None)
}

/// `body` begins to wind up hand `hand` at `now_ms`: it holds a thrown
/// thing there and is able ([`unable`]). Stamps the wind-up's start (one
/// already begun keeps its start).
pub fn wind_up(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let r = tx.read();
        if let Some(why) = unable(&r, body, now_ms)? {
            return refuse(why);
        }
        thrown_by(&r, body, hand)?;
        let had = r.draws.get(&body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if had.since_ms != 0 {
            return Ok(());
        }
        tx.draws.upsert(body, Draw { since_ms: now_ms, ..had })
    })
    .map_err(refusal)
}

/// A throw as the browser asks it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Throw {
    pub body: BodyId,
    /// The hand whose button let go (0 left, 1 right).
    pub hand: u8,
    /// The share of a full wind-up the browser claims, per mille.
    pub share_pm: i32,
    /// Where the thing leaves from (its balance point), mm.
    pub from: [i32; 3],
    /// The way it leaves (the look), a unit vector × 1000.
    pub dir: [i32; 3],
    /// The thrower's own velocity, mm/s.
    pub body_mm_s: [i32; 3],
}

/// The speed `body` throws its `item` (weapon row `weapon`) at with
/// `hands` at a full wind-up, mm/s ([`full_mm_s`]).
pub fn speed_of(r: &ArenaRead<'_>, body: BodyId, weapon: &Weapon, hands: &[u8], k: &Knobs) -> fold3::Result<i64> {
    let mass = crate::arms::weight_in(r, weapon)?;
    let push = crate::build::of(r, body)?.push_pm();
    let arm = crate::lodged::arm_pm(r, body, hands)?;
    let n = u8::try_from(hands.len().max(1)).unwrap_or(2);
    Ok(full_mm_s(mass, n, push, arm, k.arc_mm))
}

/// `t.body` throws what `t.hand` holds at `now_ms`, as the module says.
/// Returns the item and its speed as it leaves, mm/s.
pub fn throw(db: &Db<Arena>, t: &Throw, now_ms: u64) -> Result<(ItemId, i32), String> {
    let dl = t.dir.map(f64::from);
    let len = (dl[0] * dl[0] + dl[1] * dl[1] + dl[2] * dl[2]).sqrt();
    if !(900.0..=1100.0).contains(&len) {
        return Err("a throw's way is a unit vector × 1000".into());
    }
    if !crate::place::get().in_room(t.from, 500) {
        return Err("a throw is from inside the room".into());
    }
    db.write(|tx| {
        let r = tx.read();
        if let Some(why) = unable(&r, t.body, now_ms)? {
            return refuse(why);
        }
        let (item, row, hands) = thrown_by(&r, t.body, t.hand)?;
        let Some(d) = r.draws.get(&t.body)?.filter(|d| d.since_ms != 0) else {
            return refuse("not winding up".into());
        };
        let k = Knobs::read(&r)?;
        let held = i64::try_from(now_ms.saturating_sub(d.since_ms)).unwrap_or(i64::MAX);
        let share = i64::from(t.share_pm.clamp(0, 1000)).min(share_pm(&k, held));
        if share < k.least_pm {
            return refuse(format!("wound up {share} of 1000, under {}", k.least_pm));
        }
        let Some(weapon) = r.weapons.get(&row.weapon)? else {
            return refuse(format!("there is no weapon {:?}", row.weapon));
        };
        let speed = speed_of(&r, t.body, &weapon, &hands, &k)? * share / 1000;
        let mut own = t.body_mm_s.map(f64::from);
        let ol = (own[0] * own[0] + own[1] * own[1] + own[2] * own[2]).sqrt();
        let most = crate::shot::WALK_MOST_MM_S as f64;
        if ol > most {
            own = own.map(|c| c * most / ol);
        }
        let vel: [i32; 3] = std::array::from_fn(|i| (dl[i] / len * speed as f64 + own[i]).round() as i32);
        let fv = vel.map(f64::from);
        let total = (fv[0] * fv[0] + fv[1] * fv[1] + fv[2] * fv[2]).sqrt().round() as i32;
        tx.loosed.upsert(
            item,
            Loosed {
                by: t.body,
                at_ms: now_ms,
                speed_mm_s: total,
                from: t.from,
                vel,
            },
        )?;
        bodies::move_item(tx, item, Place::Flying { by: t.body })?;
        // (slice 3: a thrown bow's arrows stay with the body that threw it)
        if crate::shot::is_bow(&tx.read(), &row.weapon)? {
            crate::shot::carry_off(tx, t.body, item)?;
        }
        tx.draws.upsert(t.body, Draw { since_ms: 0, ..d })?;
        Ok((item, total))
    })
    .map_err(refusal)
}

/// The thrown `item` (row `row`, in flight) came to rest in the room at
/// `at` (a transform of its model, mm and a quaternion × 10000): it lies
/// on the floor as any dropped item does (a loose item body, falling from
/// there unless `stuck`: a point stuck in the floor or the wood stays as
/// it is), its `loosed` row gone. Returns the new loose body.
pub fn land_in(tx: &mut ArenaWrite<'_>, item: ItemId, at: [i32; 7], stuck: bool, now_ms: u64) -> fold3::Result<BodyId> {
    let by = tx.read().loosed.get(&item)?.map_or(PLAYER, |l| l.by);
    let body = bodies::put_on_floor(tx, item, by, now_ms, [0; 6])?;
    if let Some(p) = tx.pieces.get(&body)? {
        tx.pieces.upsert(body, crate::schema::PieceRow { at, rested: stuck, ..p })?;
    }
    if tx.read().loosed.get(&item)?.is_some() {
        tx.loosed.remove(&item)?;
    }
    Ok(body)
}

/// Thing `item` in flight came to rest in the room at `at` (the `land`
/// line; with its tenth word `stuck` 1 a point stuck there): an arrow by
/// [`crate::shot::land`], a thrown thing by [`land_in`]. Refused unless it
/// is in flight; the place must be inside the room and the quaternion not
/// zero.
pub fn land(db: &Db<Arena>, item: ItemId, at: [i32; 7], stuck: bool, now_ms: u64) -> Result<(), String> {
    let arrow = db
        .read(|r| r.items.get(&item))
        .map_err(|e| e.to_string())?
        .is_none_or(|row| row.weapon == crate::shot::ARROW || crate::gun::is_round(&row.weapon));
    if arrow {
        return crate::shot::land(db, item, at);
    }
    if !crate::place::get().in_room([at[0], at[1], at[2]], 1000) {
        return Err("a thing lands inside the room".into());
    }
    if at[3..].iter().all(|&c| c == 0) {
        return Err("the quaternion is zero".into());
    }
    db.write(|tx| {
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if !matches!(row.at, Place::Flying { .. }) {
            return refuse(format!("item {item} is not in flight"));
        }
        land_in(tx, item, at, stuck, now_ms).map(|_| ())
    })
    .map_err(refusal)
}

/// Where a thrown thing that met a body and did not stay lies: falling
/// from `at` (mm), along `travel` (its model's +y turned to it, level).
pub fn lying_at(at: [f64; 3], travel: [f64; 3]) -> [i32; 7] {
    let mut d = [travel[0], 0.0, travel[2]];
    if d[0].abs() + d[2].abs() <= 0.0 {
        d = [0.0, 0.0, 1.0];
    }
    let q = crate::shot::quat_to(d);
    // (the arena, slice 1: inside the field, at least 100 mm over the
    // place's top under it, at most 4 m over it)
    let (x, ground, z) = crate::place::rest_on(at[0] as i32, at[2] as i32, at[1] as i32);
    let y = (at[1] as i32).clamp(ground + 100, ground + 4000);
    [
        x,
        y,
        z,
        q[0],
        q[1],
        q[2],
        q[3],
    ]
}

#[cfg(test)]
mod tests;
