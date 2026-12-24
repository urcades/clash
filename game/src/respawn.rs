//! Stage 3E: a new enemy after a kill. There is only ever one live enemy,
//! the clone (body 2). Once it has lain dead for `spawn.delay_ms`, the
//! browser asks for a new one (`spawn`): the dead body is turned into a
//! corpse that lies where it fell (a loose body of kind `Body`, kept by the
//! piece machinery and never evicted by the piece limit), everything it
//! still held, wore or had stowed is put on the floor beside it, and body 2
//! is made whole again at the place the browser chose, holding fresh items
//! (new ids). The player, the rack and every other floor item are not
//! touched. `R` (`bodies::reset`) still puts everything back as at the
//! start: the corpses and the extra items go.

use fold3::schema::Db;

use crate::bodies::{self, CLONE, LEFT, RIGHT, SPAWN_HOLDS, SPAWN_ITEMS};
use crate::pose::{self, Pose};
use crate::schema::{
    Arena, ArenaWrite, BodyId, BodyRow, ItemId, ItemRow, Kind, PartIx, PieceRow, Place, Stance,
    VoxelKey, VoxelRow,
};

/// The most `spawn` lines one connection may send in a second.
pub const PER_SECOND: u32 = 2;

/// What a `spawn` line asks for: where the new clone stands (x and z, mm;
/// it stands on the floor) and which way it faces (mrad), and the pose the
/// dead clone is drawn in now (its corpse keeps it, as a cut piece keeps
/// the pose it was cut in).
#[derive(Clone, Debug, PartialEq)]
pub struct Spawn {
    pub at_mm: [i32; 2],
    pub yaw_mrad: i32,
    pub corpse: Pose,
}

/// How a fresh item is held: in one hand, in both (a two-handed row), or
/// worn on both (the gloves).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hold {
    Hand(u8),
    Both,
    Worn,
}

/// One fresh item of a loadout: its weapon row and how it is held.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Carried {
    pub weapon: String,
    pub hold: Hold,
}

/// The clone's starting loadout, read from the seed data (`SPAWN_HOLDS`
/// and `SPAWN_ITEMS`): what the clone holds in each hand at the start, the
/// right hand first.
pub fn starting_loadout() -> Vec<Carried> {
    let mut out = Vec::new();
    for hand in [RIGHT, LEFT] {
        let Some((_, item)) = SPAWN_HOLDS.iter().find(|((b, h), _)| *b == CLONE && *h == hand)
        else {
            continue;
        };
        if let Some((_, weapon, ..)) = SPAWN_ITEMS.iter().find(|(id, ..)| id == item) {
            out.push(Carried {
                weapon: weapon.to_string(),
                hold: Hold::Hand(hand),
            });
        }
    }
    out
}

/// The kinds of item the clone is armed from: every weapon row an item of
/// the seed data names (`SPAWN_ITEMS`), once each, in the seed's order;
/// but not the racks' second row (homes from place 18 on: the nine
/// second-row weapons), so a new clone is armed as it was before them.
pub fn item_kinds() -> Vec<String> {
    // (the bow, ranged slice 1: places 36 and 37 are the bows', past the
    // second row; the first row is places 0..18)
    let first_row = 18;
    let mut out: Vec<String> = Vec::new();
    for (_, weapon, home, _) in SPAWN_ITEMS {
        if home < first_row && !out.iter().any(|w| w == weapon) {
            out.push(weapon.to_string());
        }
    }
    out
}

/// How a row may be carried, from its data alone: worn (a soft zone: the
/// gloves, on both hands, alone), in both hands (its default grip is two:
/// the spear, alone), a shield (it has a plate: in the left hand, beside a
/// one-handed weapon in the right), or one-handed (in the right hand,
/// with nothing, another one-handed row or a shield in the left).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    Worn,
    TwoHanded,
    Shield,
    OneHanded,
}

pub fn class_of(weapon: &crate::schema::Weapon) -> Class {
    if crate::rack::is_worn(weapon) {
        Class::Worn
    } else if bodies::default_grip(Some(weapon)) >= 2 {
        Class::TwoHanded
    } else if weapon.plate().is_some() {
        Class::Shield
    } else {
        Class::OneHanded
    }
}

/// A xorshift64 step (never zero once seeded non-zero), as the strike
/// rolls are drawn.
fn next(seed: &mut u64) -> u64 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *seed = x;
    x
}

/// A random loadout drawn from every kind of item (`item_kinds`, each
/// classed by its row: [`class_of`]), by `seed` (the session's rolls; a
/// test's own). The first item is any kind, evenly; then:
/// - worn or two-handed: alone;
/// - a shield: in the left hand, with a one-handed row in the right (the
///   clone always has something to strike with; two shields never);
/// - one-handed: in the right hand, and in the left, evenly, nothing,
///   another one-handed row (never the same row), or a shield.
///
/// Kinds with no row are left out; with none at all, nothing.
pub fn random_loadout(
    r: &crate::schema::ArenaRead<'_>,
    seed: u64,
) -> fold3::Result<Vec<Carried>> {
    random_loadout_for(r, seed, &crate::build::DEFAULT)
}

/// [`random_loadout`] for a clone of `build` (stats and builds, 1c): a
/// great weapon its push unlocks ([`crate::build::unlocks_with`]) is held,
/// evenly, in both hands as ever, in the right hand alone, or in the
/// right with a shield in the left; such weapons from the racks' second
/// row join the kinds it is armed from. For a body that unlocks nothing
/// (the default) exactly [`random_loadout`]'s draw.
pub fn random_loadout_for(
    r: &crate::schema::ArenaRead<'_>,
    seed: u64,
    build: &crate::build::Build,
) -> fold3::Result<Vec<Carried>> {
    let mut seed = seed | 1;
    let mut kinds: Vec<(String, Class)> = Vec::new();
    for name in item_kinds() {
        if let Some(w) = r.weapons.get(&name)? {
            kinds.push((name, class_of(&w)));
        }
    }
    // (1c: and the great weapons of the racks' second row that its push
    // unlocks, so a strong clone may come in with one; none for a body
    // that unlocks nothing, whose kinds are as ever)
    for (_, weapon, ..) in SPAWN_ITEMS {
        if !kinds.iter().any(|(n, _)| n == weapon) && crate::build::unlocks_with(r, build, weapon)? {
            kinds.push((weapon.to_string(), Class::TwoHanded));
        }
    }
    let of = |class: Class| -> Vec<String> {
        kinds
            .iter()
            .filter(|(_, c)| *c == class)
            .map(|(n, _)| n.clone())
            .collect()
    };
    let (ones, shields) = (of(Class::OneHanded), of(Class::Shield));
    fn pick(seed: &mut u64, list: &[String]) -> Option<String> {
        (!list.is_empty()).then(|| list[(next(seed) % list.len() as u64) as usize].clone())
    }
    let Some(first) = pick(&mut seed, &kinds.iter().map(|(n, _)| n.clone()).collect::<Vec<_>>()) else {
        return Ok(Vec::new());
    };
    let class = kinds.iter().find(|(n, _)| *n == first).map(|(_, c)| *c);
    let carried = |weapon: String, hold: Hold| Carried { weapon, hold };
    Ok(match class {
        Some(Class::Worn) => vec![carried(first, Hold::Worn)],
        Some(Class::TwoHanded) if crate::build::unlocks_with(r, build, &first)? => {
            match next(&mut seed) % 3 {
                0 => vec![carried(first, Hold::Both)],
                1 => vec![carried(first, Hold::Hand(RIGHT))],
                _ => match pick(&mut seed, &shields) {
                    Some(shield) => vec![
                        carried(first, Hold::Hand(RIGHT)),
                        carried(shield, Hold::Hand(LEFT)),
                    ],
                    None => vec![carried(first, Hold::Hand(RIGHT))],
                },
            }
        }
        Some(Class::TwoHanded) => vec![carried(first, Hold::Both)],
        Some(Class::Shield) => match pick(&mut seed, &ones) {
            Some(weapon) => vec![
                carried(weapon, Hold::Hand(RIGHT)),
                carried(first, Hold::Hand(LEFT)),
            ],
            None => vec![carried(first, Hold::Hand(LEFT))],
        },
        _ => {
            let mut out = vec![carried(first.clone(), Hold::Hand(RIGHT))];
            let left = match next(&mut seed) % 3 {
                0 => None,
                // (never two of one kind: a pair of the same row is not
                // reached by play, 3D-1's known and left)
                1 => pick(
                    &mut seed,
                    &ones.iter().filter(|w| **w != first).cloned().collect::<Vec<_>>(),
                ),
                _ => pick(&mut seed, &shields),
            };
            if let Some(weapon) = left {
                out.push(carried(weapon, Hold::Hand(LEFT)));
            }
            out
        }
    })
}

/// mm free over the top a new clone is stood on (a body's height, and
/// some): a roof's top is taken only when nothing is over it.
const STAND_CLEAR_MM: i32 = 2_000;

/// Where a corpse's items are put down, mm above the floor: they fall from
/// there in the browser and come to rest.
const ITEM_DROP_MM: i32 = 600;
/// How far apart the corpse's items are laid along x, mm.
const ITEM_SPREAD_MM: i32 = 250;
/// The turn they start with (70° off upright about z, as the browser
/// drops an item): a unit quaternion × 10000.
const ITEM_TURN: [i32; 4] = [0, 0, 5736, 8192];

/// Why a spawn was refused, carried out of its transaction.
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

/// The new clone after a kill, with `loadout`, in one transaction.
///
/// Refused, with nothing written: the place or the corpse's pose fails
/// `pose::check`; the clone is not dead (`the clone is alive`: it has no
/// `deaths` row); it died less than `spawn.delay_ms` before `now_ms` (`the
/// clone has lain dead <n> ms of <d>`).
///
/// Accepted:
/// - the dead clone's voxels, their paint and its wounds move to a new
///   loose body (a `bodies` row named `corpse` and a `pieces` row of kind
///   `Body`, origin the clone, frozen in `spawn.corpse`, at the identity,
///   at rest), drawn where it lay;
/// - every item still on the clone (held, worn or stowed) is put on the
///   floor beside the corpse (a new item body each, placed above the
///   corpse's root, falling from there in the browser); items already on
///   the floor stay where they are;
/// - body 2 is made whole (as `R` makes it: its breaks, eyes, death,
///   wounds and paint gone), stands at `spawn.at_mm` facing
///   `spawn.yaw_mrad` (its stance), and holds `loadout` as new items (ids
///   past every item there is; no home on the rack);
/// - its guard, clash record and stow move are cleared.
///
/// The player, the rack and every other loose body are not touched.
pub fn spawn(
    db: &Db<Arena>,
    spawn: &Spawn,
    loadout: &[Carried],
    now_ms: u64,
) -> Result<(), String> {
    spawn_built(db, spawn, loadout, &crate::build::DEFAULT, now_ms)
}

/// [`spawn`], the new clone of `build`'s figures (stats and builds: the
/// session rolls one at every respawn, [`crate::build::roll`]); its body
/// is shaped by them. The corpse keeps the dead clone's figures.
pub fn spawn_built(
    db: &Db<Arena>,
    spawn: &Spawn,
    loadout: &[Carried],
    build: &crate::build::Build,
    now_ms: u64,
) -> Result<(), String> {
    spawn_suited(db, spawn, loadout, build, &[crate::armour::NONE; crate::armour::PIECES], now_ms)
}

/// [`spawn_built`], the new clone wearing `suit` (items as matter, slice
/// 3a-1: the session rolls one piece kind by piece kind from the spawn's
/// draw, [`crate::armour::roll`]); the dead one's armour stays on its
/// corpse.
pub fn spawn_suited(
    db: &Db<Arena>,
    spawn: &Spawn,
    loadout: &[Carried],
    build: &crate::build::Build,
    suit: &[u8; crate::armour::PIECES],
    now_ms: u64,
) -> Result<(), String> {
    let build = build.clamped();
    let [x, z] = spawn.at_mm;
    pose::check(&Pose::rest([x, 0, z], spawn.yaw_mrad))?;
    pose::check(&spawn.corpse)?;
    let corpse = spawn.corpse.clone().clamped();
    let yaw_mrad = Pose::rest([x, 0, z], spawn.yaw_mrad).clamped().yaw_mrad;
    db.write(|tx| {
        let r = tx.read();
        // (the ladder, slice 5: or spared, through its gate: it is left
        // in its half as a body piece, as a corpse is, and waits)
        let spared = r.deaths.get(&CLONE)?.is_none();
        let Some(ended_ms) = crate::ladder::ended_at(&r)? else {
            return refuse("the clone is alive".into());
        };
        let bout = crate::ladder::rung(&r)?;
        let delay_ms = crate::tuning::value_in(&r, "spawn.delay_ms")?.max(0) / 1000;
        let dead_ms = now_ms.saturating_sub(ended_ms);
        if dead_ms < delay_ms.unsigned_abs() {
            return refuse(format!(
                "the clone has lain dead {dead_ms} ms of {delay_ms}"
            ));
        }
        let id = bodies::new_body(tx)?;
        lay_corpse(tx, CLONE, id, &corpse, now_ms, true)?;
        if spared {
            crate::ladder::wait(tx, id, bout, now_ms)?;
        } else if crate::place::ladder_spawn(spawn.at_mm) {
            crate::ladder::settle(tx)?;
        }
        // (bodies, slice 4: its harms go with its corpse; for its killer
        // the next fight is a new life)
        crate::harms::move_to(tx, CLONE, id)?;
        crate::harms::clear(tx, bodies::PLAYER)?;
        // (slice 3a-1: its armour stays on the corpse)
        crate::armour::to_corpse(tx, CLONE, id)?;
        // (the bow, ranged slice 1: and the arrows in it)
        crate::shot::to_corpse(tx, CLONE, id)?;
        // (blood, slice 2: its rolls too; inventory, slice 1: and whatever
        // else is in its pouches)
        drop_belongings(tx, CLONE, &corpse, now_ms)?;
        // whole again, as `R` makes it (written over: see `bodies::reset`)
        bodies::remake(tx, CLONE, "clone", &build)?;
        // (slice 3: the killer's body re-forms to what it has grown into,
        // its wounds kept, while the new one walks in)
        crate::growth::reform(tx, bodies::PLAYER)?;
        // (blood, slice 1) THE TEST ARENA'S STUB, not a game rule: the
        // killer's blood is full again and its wounds, a stump's included,
        // stop draining (`blood::stub_heal`)
        crate::blood::stub_heal(tx, bodies::PLAYER)?;
        arm(tx, loadout)?;
        // (blood, slice 2) a full belt, after its loadout's items, and a
        // clotting figure of its own, rolled within bounds
        // (creatures, slice 2: none for a kind that takes no bandage, the
        // undead)
        let rolls = if crate::creature::row(build.kind).clots { crate::bandage::START } else { 0 };
        crate::bandage::stock(tx, CLONE, rolls)?;
        let lo = crate::tuning::value_in(&tx.read(), "bleed.clot_min_pm")? / 1000;
        let hi = crate::tuning::value_in(&tx.read(), "bleed.clot_max_pm")? / 1000;
        let clotting = crate::bandage::roll_clotting(now_ms, lo as u16, hi as u16);
        // (slice 3: and its grit; creatures 1b: between its kind's knobs,
        // an orc's higher)
        let (gmin, gtop) = crate::creature::row(build.kind).grit;
        let glo = crate::tuning::value_in(&tx.read(), gmin)? / 1000;
        let ghi = crate::tuning::value_in(&tx.read(), gtop)? / 1000;
        let grit = crate::bandage::roll_clotting(now_ms.rotate_left(17), glo as u16, ghi as u16);
        let p = tx.profiles.get(&CLONE)?.unwrap_or_default();
        tx.profiles.upsert(CLONE, crate::schema::Profile { clotting, grit, ..p })?;
        // (slice 3a-1: and its suit, after its loadout's and its belt's
        // items)
        // (creatures, slice 3: none for a kind that wears no suit made for
        // a man, the skeleton)
        // (slice 4: a kind with its own, the automaton's works plate, in
        // that, whole)
        let suit = match crate::creature::row(build.kind).suit {
            Some(own) => crate::armour::whole(own),
            None if crate::creature::suited(build.kind) => *suit,
            None => [crate::armour::NONE; crate::armour::PIECES],
        };
        crate::armour::set_suit_built(tx, CLONE, suit, &build)?;
        tx.stance.upsert(
            CLONE,
            Stance {
                // (the arena, slice 1: on the place where it stands)
                // (hazards 3: from above, on the highest top a body fits on,
                // not the undercroft's floor under the keep's)
                pos_mm: {
                    let b = crate::place::get();
                    crate::place::hold(b, [x, b.standing_top(x, z, STAND_CLEAR_MM), z], None, 0)
                },
                yaw_mrad,
                pitch_mrad: 0,
                roll_mrad: 0,
                posture: bodies::STANDING,
            },
        )?;
        let r = tx.read();
        if r.guards.get(&CLONE)?.is_some() {
            tx.guards.remove(&CLONE)?;
        }
        if r.clashes.get(&CLONE)?.is_some() {
            tx.clashes.remove(&CLONE)?;
        }
        if r.moves.get(&CLONE)?.is_some() {
            tx.moves.remove(&CLONE)?;
        }
        Ok(())
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not spawn: {e}"),
    })
}

/// (The ladder, slice 5) the new clone, just spawned, takes on waiting
/// piece `from`'s body: its cells, paint and wounds (scars, lost parts and
/// all) over the fresh ones, its shape as the piece's figures made it, then
/// re-formed to its new figures ([`crate::growth::reform`]: what can grow
/// back grows, as scar where it fills a wound). The piece goes.
pub fn take_body(tx: &mut ArenaWrite<'_>, from: BodyId) -> fold3::Result<()> {
    let r = tx.read();
    let voxels: Vec<(VoxelKey, VoxelRow)> = r.voxels.range(range_of(from)).collect::<fold3::Result<_>>()?;
    if voxels.is_empty() {
        return Ok(());
    }
    let paint: Vec<(VoxelKey, u8)> = r.paint_body.range(range_of(from)).collect::<fold3::Result<_>>()?;
    let wounds = crate::wounds::of(&r, from)?;
    let shape = crate::build::of(&r, from)?;
    let old: Vec<VoxelKey> = r.voxels.range(range_of(CLONE)).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<_>>()?;
    let old_paint: Vec<VoxelKey> = r.paint_body.range(range_of(CLONE)).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<_>>()?;
    let old_wounds = crate::wounds::of(&r, CLONE)?;
    drop(r);
    for k in old {
        tx.voxels.remove(&k)?;
    }
    for k in old_paint {
        tx.paint_body.remove(&k)?;
    }
    for (seq, _) in old_wounds {
        tx.wounds.remove(&(CLONE, seq))?;
    }
    for (k, row) in voxels {
        tx.voxels.upsert(VoxelKey { body: CLONE, ..k }, row)?;
    }
    for (k, c) in paint {
        tx.paint_body.upsert(VoxelKey { body: CLONE, ..k }, c)?;
    }
    for (seq, w) in wounds {
        tx.wounds.upsert((CLONE, seq), w)?;
    }
    crate::growth::set_formed(tx, CLONE, &shape)?;
    crate::growth::reform(tx, CLONE)?;
    bodies::remove_piece(tx, from)
}

/// Which enemy stands now (stage 3E): how many corpses the clone has left,
/// 0 at the start and after `R` (which removes every loose body). Each
/// spawn lays one; a corpse is never evicted. A strike line's ` e` tail
/// names the count its page last saw (`strike::Winds::enemy`).
pub fn enemy_count(r: &crate::schema::ArenaRead<'_>) -> fold3::Result<u32> {
    let mut n = 0;
    for row in r.pieces.iter() {
        let (_, p) = row?;
        if p.kind == Kind::Body && p.origin == CLONE {
            n += 1;
        }
    }
    Ok(n)
}

/// Every voxel key of `body`.
fn range_of(body: BodyId) -> std::ops::RangeInclusive<VoxelKey> {
    let at = |part: PartIx, c: i16| VoxelKey {
        body,
        part,
        x: c,
        y: c,
        z: c,
    };
    at(0, i16::MIN)..=at(PartIx::MAX, i16::MAX)
}

/// The clone's voxels (as committed), their paint and its wounds copied to
/// loose body `id`, with its `bodies` and `pieces` rows. The clone's own
/// rows are left for `bodies::remake` to clear. A settled pose sleeps on
/// arrival. A match can instead hand the last standing pose to gravity.
pub(crate) fn lay_corpse(tx: &mut ArenaWrite<'_>, body: BodyId, id: BodyId, frozen: &Pose, now_ms: u64, rested: bool) -> fold3::Result<()> {
    let r = tx.read();
    let voxels: Vec<(VoxelKey, VoxelRow)> =
        r.voxels.range(range_of(body)).collect::<fold3::Result<_>>()?;
    let paint: Vec<(VoxelKey, u8)> = r
        .paint_body
        .range(range_of(body))
        .collect::<fold3::Result<_>>()?;
    let wounds = crate::wounds::of(&r, body)?;
    let figures = crate::growth::formed(&r, body)?;
    let profile = r.profiles.get(&body)?;
    crate::build::write(tx, id, &figures)?;
    // (creatures 1a: and its profile, its make with it, so a blow on the
    // corpse is judged by what it was, as every reader of a body's spawn
    // voxels reads its make)
    match profile {
        Some(p) => tx.profiles.upsert(id, p)?,
        None if tx.profiles.get(&id)?.is_some() => {
            tx.profiles.remove(&id)?;
        }
        None => {}
    }
    let mut count = [0u32; crate::plan::PART_IDS];
    for (k, row) in voxels {
        if let Some(n) = count.get_mut(k.part as usize) {
            *n += 1;
        }
        tx.voxels.upsert(VoxelKey { body: id, ..k }, row)?;
    }
    for (k, s) in paint {
        tx.paint_body.upsert(VoxelKey { body: id, ..k }, s)?;
    }
    for (seq, w) in wounds {
        tx.wounds.upsert((id, seq), w)?;
    }
    // the part it holds most of (the first of equals), as a cut piece's
    let root = (0..count.len())
        .max_by_key(|&p| (count[p], std::cmp::Reverse(p)))
        .unwrap_or(0) as PartIx;
    tx.bodies.upsert(
        id,
        BodyRow {
            name: "corpse".into(),
            root,
        },
    )?;
    tx.pieces.upsert(
        id,
        PieceRow {
            kind: Kind::Body,
            origin: body,
            born_ms: now_ms,
            item: String::new(),
            frozen: frozen.ints(),
            vel: [0; 6],
            at: bodies::STILL,
            rested,
        },
    )
}

/// Every item still on the clone (held, worn or stowed, then what is in its
/// pouches), in id order, put
/// on the floor above the corpse's root, side by side; (throwing, slice 3)
/// the arrows it carried with no bow lying beside them.
pub(crate) fn drop_belongings(tx: &mut ArenaWrite<'_>, body: BodyId, corpse: &Pose, now_ms: u64) -> fold3::Result<()> {
    // (performance pass, slice 4: the items on it, not every item)
    let mut items: Vec<ItemId> = crate::items::held(&tx.read(), crate::schema::Holder::Body(body))?
        .into_iter()
        .filter_map(|(id, row)| match row.at {
            Place::Held { body: on, .. } | Place::Worn { body: on } | Place::Stowed { body: on } | Place::OnBack { body: on } | Place::Hung { body: on, .. } | Place::Pocket { body: on, .. } if on == body => Some(id),
            _ => None,
        })
        .collect();
    // (dropped gear lies where it fell: the rolls and whatever else is in
    // its pouches lie beside the corpse too, not at no place for each page
    // to guess)
    items.extend(crate::bandage::pouches_of(&tx.read(), body)?.into_iter().map(|(_, roll)| roll));
    let [x, cy, z] = corpse.pos_mm;
    for (i, item) in items.into_iter().enumerate() {
        let id = bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?;
        let Some(row) = tx.pieces.get(&id)? else {
            continue;
        };
        let along = (i as i32).saturating_mul(ITEM_SPREAD_MM);
        let [qx, qy, qz, qw] = ITEM_TURN;
        tx.pieces.upsert(
            id,
            PieceRow {
                // (the arena, slice 1: above the place where it lies)
                at: [x.saturating_add(along), crate::place::rest_on(x.saturating_add(along), z, cy.saturating_add(500)).1.saturating_add(ITEM_DROP_MM), z, qx, qy, qz, qw],
                ..row
            },
        )?;
    }
    // (throwing, slice 3: the arrows it carried with no bow lie by the
    // corpse, as arrows on the floor do, to be fetched)
    for (i, (_, arrow)) in crate::shot::carried(&tx.read(), body)?.into_iter().enumerate() {
        let Some(row) = tx.items.get(&arrow)? else { continue };
        let along = (i as i32).saturating_mul(ITEM_SPREAD_MM / 5);
        let at = crate::shot::lying([x.saturating_add(along), z.saturating_add(ITEM_SPREAD_MM)], [1.0, 0.0, 0.0], corpse.pos_mm[1].saturating_add(500));
        tx.items.upsert(arrow, ItemRow { at: Place::Stuck { at }, ..row })?;
    }
    Ok(())
}

/// The next item id: one past every item there is (and past the seed's).
fn next_item(tx: &ArenaWrite<'_>) -> fold3::Result<ItemId> {
    // (the armour stand, 6d: below the stand's ids)
    let top = SPAWN_ITEMS.iter().map(|(id, ..)| *id).max().unwrap_or(0);
    Ok(top.max(crate::items::top_id(&tx.read())?).saturating_add(1))
}

/// The clone (its hands empty) given `loadout` as new items.
fn arm(tx: &mut ArenaWrite<'_>, loadout: &[Carried]) -> fold3::Result<()> {
    let mut id = next_item(tx)?;
    for c in loadout {
        let (at, hands) = match c.hold {
            Hold::Hand(hand) => (Place::Held { body: CLONE, hand }, vec![hand]),
            Hold::Both => (
                Place::Held {
                    body: CLONE,
                    hand: RIGHT,
                },
                vec![LEFT, RIGHT],
            ),
            Hold::Worn => (Place::Worn { body: CLONE }, vec![LEFT, RIGHT]),
        };
        tx.items.upsert(
            id,
            ItemRow {
                weapon: c.weapon.clone(),
                home: -1,
                at,
            },
        )?;
        crate::items::fresh(tx, id, &c.weapon)?;
        for hand in hands {
            tx.holds.upsert((CLONE, hand), id)?;
        }
        id = id.saturating_add(1);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{PLAYER, each_item_in_one_place};
    use crate::rack::{self, Take};
    use crate::schema::{self, Cause, Contact, Death, Tissue, Wound};
    use crate::{arms, caps};

    const T0: u64 = 1_000_000;
    const DELAY: u64 = 3000;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    /// The clone killed at `at_ms` as a strike kills it: its heart gone
    /// and a `deaths` row (what it holds is left as it is).
    fn kill(db: &Db<Arena>, at_ms: u64) {
        db.write(|tx| {
            let hearts: Vec<VoxelKey> = tx
                .read()
                .voxels
                .range(range_of(CLONE))
                .filter_map(|row| match row {
                    Ok((k, v)) if v.tissue == Tissue::Heart => Some(Ok(k)),
                    Ok(_) => None,
                    Err(e) => Some(Err(e)),
                })
                .collect::<fold3::Result<_>>()?;
            for k in &hearts {
                tx.voxels.remove(k)?;
            }
            tx.deaths.upsert(
                CLONE,
                Death {
                    attacker: PLAYER,
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "stab".into(),
                    cause: Cause::Heart,
                    contact: Contact::Edged,
                    eye: false,
                    at_ms,
                    part: crate::schema::NO_PART,
                    inner: false,
                    how: 0,
                },
            )
        })
        .unwrap();
    }

    fn lying() -> Pose {
        let mut p = Pose::rest([1500, 200, 2500], 700);
        p.pitch_mrad = -1500;
        p
    }

    fn ask(db: &Db<Arena>, now_ms: u64) -> Result<(), String> {
        let s = Spawn {
            at_mm: [0, 4000],
            yaw_mrad: 0,
            corpse: lying(),
        };
        spawn(db, &s, &starting_loadout(), now_ms)
    }

    /// Stats and builds, slice 3: in a life, the player's grown muscle
    /// shapes its body only at the next respawn (the pause after a kill):
    /// it re-forms then, keeping what it holds; a new clone starts its own
    /// life with no growth.
    #[test]
    fn the_killer_reforms_in_the_pause_after_a_kill() {
        let db = arena();
        crate::build::choose(&db, "default", 0).unwrap();
        let count = |db: &Db<Arena>| voxels_of(db, PLAYER).len();
        let before = count(&db);
        for _ in 0..80 {
            db.write(|tx| crate::growth::blow(tx, PLAYER)).unwrap();
            db.write(|tx| crate::growth::blow(tx, CLONE)).unwrap();
        }
        assert_eq!(crate::build::read(&db, PLAYER).unwrap().muscle, 1400);
        assert_eq!(count(&db), before, "the body waits for the kill");
        kill(&db, T0);
        ask(&db, T0 + DELAY).unwrap();
        assert!(count(&db) > before, "{} {before}", count(&db));
        db.read(|r| {
            assert_eq!(crate::growth::formed(r, PLAYER)?.muscle, 1400);
            assert!(r.holds.get(&(PLAYER, RIGHT))?.is_some());
            assert_eq!(crate::growth::tally(r, CLONE)?, [0; 5]);
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        assert_eq!(crate::build::read(&db, CLONE).unwrap(), crate::build::DEFAULT);
    }

    /// Creatures, slice 1b: an orc pinned in the draw comes in as an orc
    /// (its kind kept on its profile, one of its builds' figures, its grit
    /// between the orc's knobs, a full belt: it bandages as a man does);
    /// its corpse keeps its kind when the next clone, a man, comes in.
    #[test]
    fn a_pinned_orc_comes_in_and_its_corpse_stays_an_orc() {
        let db = arena();
        crate::tuning::set(&db, "spawn.pin", 3000).unwrap();
        let s = Spawn { at_mm: [0, 4000], yaw_mrad: 0, corpse: lying() };
        let orc = db.read(|r| crate::creature::drawn(r, 41, &crate::build::roll(41))).unwrap();
        assert_eq!(orc.kind, crate::creature::ORC);
        kill(&db, T0);
        spawn_built(&db, &s, &starting_loadout(), &orc, T0 + DELAY).unwrap();
        let (lo, hi) = db
            .read(|r| Ok::<_, fold3::Error>((crate::tuning::value_in(r, "orc.grit_min_pm")? / 1000, crate::tuning::value_in(r, "orc.grit_max_pm")? / 1000)))
            .unwrap();
        db.read(|r| {
            let p = r.profiles.get(&CLONE)?.unwrap();
            assert_eq!((p.kind, p.form), (crate::creature::ORC, crate::sculpt::MALE));
            assert!((lo..=hi).contains(&i64::from(p.grit)), "{}", p.grit);
            assert_eq!(crate::build::of(r, CLONE)?, orc.clamped());
            assert!(!crate::bandage::belt_of(r, CLONE)?.is_empty());
            assert_eq!(crate::build::kind_rows(r)?, vec![(CLONE, crate::creature::ORC, 0)]);
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        kill(&db, T0 + 10 * DELAY);
        crate::tuning::set(&db, "spawn.pin", 1000).unwrap();
        let man = db.read(|r| crate::creature::drawn(r, 42, &crate::build::DEFAULT)).unwrap();
        spawn_built(&db, &s, &starting_loadout(), &man, T0 + 11 * DELAY).unwrap();
        db.read(|r| {
            assert_eq!(crate::creature::of(r, CLONE)?, crate::creature::HUMAN);
            let rows = crate::build::kind_rows(r)?;
            assert_eq!(rows.len(), 1, "{rows:?}");
            assert!(rows[0].0 >= crate::schema::FIRST_PIECE && rows[0].1 == crate::creature::ORC, "{rows:?}");
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// Creatures, slice 2: a pinned undead comes in with no rolls on its
    /// belt, owes nothing for its heart, and its corpse stays undead.
    #[test]
    fn a_pinned_undead_comes_in_beltless_and_its_corpse_stays_undead() {
        let db = arena();
        crate::tuning::set(&db, "spawn.pin", 4000).unwrap();
        let s = Spawn { at_mm: [0, 4000], yaw_mrad: 0, corpse: lying() };
        let undead = db.read(|r| crate::creature::drawn(r, 43, &crate::build::roll(43))).unwrap();
        assert_eq!(undead.kind, crate::creature::UNDEAD);
        kill(&db, T0);
        spawn_built(&db, &s, &starting_loadout(), &undead, T0 + DELAY).unwrap();
        db.read(|r| {
            assert_eq!(crate::creature::of(r, CLONE)?, crate::creature::UNDEAD);
            assert!(crate::bandage::belt_of(r, CLONE)?.is_empty());
            assert_eq!(r.vitals.get(&(CLONE, Tissue::Heart))?, Some(0));
            assert!(r.vitals.get(&(CLONE, Tissue::Brain))?.is_some_and(|v| v < 0));
            assert!(crate::blood::undead(r, CLONE)?);
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        kill(&db, T0 + 10 * DELAY);
        crate::tuning::set(&db, "spawn.pin", 1000).unwrap();
        let man = db.read(|r| crate::creature::drawn(r, 44, &crate::build::DEFAULT)).unwrap();
        spawn_built(&db, &s, &starting_loadout(), &man, T0 + 11 * DELAY).unwrap();
        db.read(|r| {
            assert!(!crate::bandage::belt_of(r, CLONE)?.is_empty());
            assert!(r.vitals.get(&(CLONE, Tissue::Heart))?.is_some_and(|v| v < 0));
            let rows = crate::build::kind_rows(r)?;
            assert!(rows.iter().any(|&(b, k, _)| b >= crate::schema::FIRST_PIECE && k == crate::creature::UNDEAD), "{rows:?}");
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    fn alive(db: &Db<Arena>, body: BodyId) -> bool {
        let (_, held) = db.read(|r| caps::read(r, body)).unwrap();
        held & (1 << caps::ALIVE) != 0
    }

    fn voxels_of(db: &Db<Arena>, body: BodyId) -> Vec<(VoxelKey, VoxelRow)> {
        db.read(|r| r.voxels.range(range_of(body)).collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn items(db: &Db<Arena>) -> Vec<(ItemId, ItemRow)> {
        db.read(|r| r.items.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn pieces(db: &Db<Arena>) -> Vec<(BodyId, PieceRow)> {
        db.read(|r| r.pieces.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn corpses(db: &Db<Arena>) -> Vec<(BodyId, PieceRow)> {
        pieces(db)
            .into_iter()
            .filter(|(_, p)| p.kind == Kind::Body)
            .collect()
    }

    #[test]
    fn the_starting_loadout_is_the_seeds() {
        let names: Vec<(String, Hold)> = starting_loadout()
            .into_iter()
            .map(|c| (c.weapon, c.hold))
            .collect();
        assert_eq!(
            names,
            [
                ("broadsword".to_string(), Hold::Hand(RIGHT)),
                ("round-shield".to_string(), Hold::Hand(LEFT))
            ]
        );
    }

    #[test]
    fn refused_while_the_clone_lives_and_before_the_delay() {
        let db = arena();
        assert_eq!(ask(&db, T0), Err("the clone is alive".into()));
        kill(&db, T0);
        assert_eq!(
            ask(&db, T0 + DELAY - 1),
            Err("the clone has lain dead 2999 ms of 3000".into())
        );
        assert!(corpses(&db).is_empty(), "nothing written");
        assert_eq!(ask(&db, T0 + DELAY), Ok(()));
        assert!(alive(&db, CLONE));
        // a second ask finds it alive
        assert_eq!(ask(&db, T0 + 2 * DELAY), Err("the clone is alive".into()));
        // the knob moves it
        kill(&db, T0 + 10_000);
        crate::tuning::set(&db, "spawn.delay_ms", 500_000).unwrap();
        assert_eq!(ask(&db, T0 + 10_500), Ok(()));
    }

    /// Everything the player is, holds, has stowed and its wounds and
    /// guard: the same before and after a spawn.
    #[test]
    fn the_player_is_not_touched() {
        let db = arena();
        rack::swap(&db, PLAYER, Take::Rack(4), Some(LEFT), T0).unwrap();
        rack::stow(&db, PLAYER, LEFT, T0 + 100).unwrap();
        rack::swap(&db, PLAYER, Take::Rack(1), Some(LEFT), T0 + 2000).unwrap();
        crate::guard::set(&db, PLAYER, true, T0 + 2100).unwrap();
        db.write(|tx| {
            let k = voxels_of_tx(tx, PLAYER)?;
            tx.voxels.remove(&k)?;
            tx.paint_body.upsert(VoxelKey { y: k.y + 1, ..k.clone() }, 2)?;
            tx.wounds.upsert(
                (PLAYER, 0),
                Wound {
                    part: k.part,
                    cell: [k.x, k.y, k.z],
                    out: [0, 0, 1000],
                    size: 1,
                    class: 0,
                    severed: false,
                    at_ms: T0,
                    drain: 0,
                    artery: false,
                    core: false,
                    inner: false,
                    by: 0,
                    weapon: String::new(),
                    rolls: 0,
                    spilled: false,
                },
            )
        })
        .unwrap();
        let player = |db: &Db<Arena>| {
            db.read(|r| -> fold3::Result<_> {
                let held: Vec<_> = r
                    .holds
                    .iter()
                    .filter(|row| matches!(row, Ok(((PLAYER, _), _))))
                    .collect::<fold3::Result<_>>()?;
                let items: Vec<_> = r
                    .items
                    .iter()
                    .filter(|row| {
                        matches!(row, Ok((_, ItemRow { at: Place::Held { body: PLAYER, .. } | Place::Stowed { body: PLAYER } | Place::Worn { body: PLAYER }, .. })))
                    })
                    .collect::<fold3::Result<_>>()?;
                Ok((
                    r.voxels.range(range_of(PLAYER)).collect::<fold3::Result<Vec<_>>>()?,
                    r.paint_body.range(range_of(PLAYER)).collect::<fold3::Result<Vec<_>>>()?,
                    crate::wounds::of(r, PLAYER)?,
                    held,
                    items,
                    r.guards.get(&PLAYER)?,
                    r.stance.get(&PLAYER)?,
                    r.deaths.get(&PLAYER)?,
                    r.breaks.range((PLAYER, 0, 0)..=(PLAYER, PartIx::MAX, u8::MAX)).collect::<fold3::Result<Vec<_>>>()?,
                ))
            })
            .unwrap()
        };
        let before = player(&db);
        assert_eq!(before.4.len(), 3, "sword, mace and the stowed dagger");
        kill(&db, T0 + 3000);
        ask(&db, T0 + 6000).unwrap();
        assert_eq!(player(&db), before);
        each_item_in_one_place(&db);
    }

    fn voxels_of_tx(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<VoxelKey> {
        Ok(tx
            .read()
            .voxels
            .range(range_of(body))
            .next()
            .expect("a voxel")?
            .0)
    }

    /// Held (sword), dropped (the shield, on the floor before), stowed (a
    /// dagger) and worn (in another arena, the gloves): all on the floor
    /// after, and each can be taken up as any floor item.
    #[test]
    fn what_the_dead_clone_had_lies_on_the_floor_and_can_be_taken() {
        let db = arena();
        rack::swap(&db, CLONE, Take::Rack(4), Some(LEFT), T0).unwrap(); // the dagger (the shield goes home)
        rack::stow(&db, CLONE, LEFT, T0 + 100).unwrap();
        rack::swap(&db, CLONE, Take::Rack(6), Some(LEFT), T0 + 2000).unwrap(); // the shield back
        let dropped = db
            .write(|tx| bodies::put_on_floor(tx, 8, CLONE, T0, [0; 6]))
            .unwrap();
        kill(&db, T0 + 3000);
        ask(&db, T0 + 6000).unwrap();
        let at = |id: ItemId| items(&db).into_iter().find(|(i, _)| *i == id).unwrap().1.at;
        assert_eq!(at(8), Place::Floor(dropped), "dropped before: where it lay");
        for id in [2, 6] {
            assert!(matches!(at(id), Place::Floor(_)), "item {id}: {:?}", at(id));
        }
        // laid above the corpse's root, side by side
        let Place::Floor(sword) = at(2) else { unreachable!() };
        let row = pieces(&db).into_iter().find(|(b, _)| *b == sword).unwrap().1;
        assert_eq!((row.at[0], row.at[1], row.at[2]), (1500, ITEM_DROP_MM, 2500));
        assert!(!row.rested);
        each_item_in_one_place(&db);
        // the player takes each up
        for (n, id) in [2, 6, 8].into_iter().enumerate() {
            let Place::Floor(body) = at(id) else { unreachable!() };
            rack::swap(&db, PLAYER, Take::Floor(body), Some(RIGHT), T0 + 10_000 + 3000 * n as u64)
                .unwrap();
            assert_eq!(at(id), Place::Held { body: PLAYER, hand: RIGHT });
            each_item_in_one_place(&db);
        }

        let db = arena();
        rack::swap(&db, CLONE, Take::Rack(5), None, T0).unwrap(); // the gloves, worn
        kill(&db, T0 + 3000);
        ask(&db, T0 + 6000).unwrap();
        let Place::Floor(gloves) = items(&db).into_iter().find(|(i, _)| *i == 7).unwrap().1.at else {
            panic!("the gloves are not on the floor")
        };
        each_item_in_one_place(&db);
        rack::swap(&db, PLAYER, Take::Floor(gloves), None, T0 + 10_000).unwrap();
        each_item_in_one_place(&db);
    }

    /// The new clone is whole, alive, at its place, with fresh items; the
    /// dead one lies as a corpse with its voxels, paint and wounds.
    #[test]
    fn the_new_clone_is_whole_and_the_corpse_keeps_the_dead() {
        let db = arena();
        let whole = voxels_of(&db, CLONE);
        db.write(|tx| {
            let k = voxels_of_tx(tx, CLONE)?;
            tx.voxels.remove(&k)?;
            tx.paint_body.upsert(VoxelKey { y: k.y + 1, ..k.clone() }, 3)?;
            tx.wounds.upsert(
                (CLONE, 4),
                Wound {
                    part: k.part,
                    cell: [k.x, k.y, k.z],
                    out: [0, 0, 1000],
                    size: 1,
                    class: 0,
                    severed: false,
                    at_ms: T0,
                    drain: 0,
                    artery: false,
                    core: false,
                    inner: false,
                    by: 0,
                    weapon: String::new(),
                    rolls: 0,
                    spilled: false,
                },
            )
        })
        .unwrap();
        kill(&db, T0);
        let dead = voxels_of(&db, CLONE);
        assert!(!alive(&db, CLONE));
        ask(&db, T0 + DELAY).unwrap();
        assert!(alive(&db, CLONE));
        assert_eq!(voxels_of(&db, CLONE), whole);
        let [(corpse, row)] = corpses(&db).try_into().unwrap();
        assert_eq!(row.origin, CLONE);
        assert_eq!(row.frozen, lying().ints());
        assert_eq!((row.at, row.rested, row.vel), (bodies::STILL, true, [0; 6]));
        let moved: Vec<(VoxelKey, VoxelRow)> = dead
            .into_iter()
            .map(|(k, v)| (VoxelKey { body: corpse, ..k }, v))
            .collect();
        assert_eq!(voxels_of(&db, corpse), moved);
        db.read(|r| -> fold3::Result<()> {
            assert_eq!(r.paint_body.range(range_of(CLONE)).count(), 0);
            assert_eq!(r.paint_body.range(range_of(corpse)).count(), 1);
            assert!(crate::wounds::of(r, CLONE)?.is_empty());
            assert_eq!(crate::wounds::of(r, corpse)?.keys().copied().collect::<Vec<_>>(), [4]);
            assert_eq!(r.deaths.get(&CLONE)?, None);
            assert_eq!(r.bodies.get(&corpse)?.map(|b| b.name), Some("corpse".into()));
            let stance = r.stance.get(&CLONE)?.unwrap();
            assert_eq!((stance.pos_mm, stance.posture), ([0, 0, 4000], bodies::STANDING));
            // fresh items in its hands, past every id there was
            let right = r.holds.get(&(CLONE, RIGHT))?.unwrap();
            let left = r.holds.get(&(CLONE, LEFT))?.unwrap();
            // (stage 3E-5: past the clone's rack's copies, 11..20, too;
            // and the second row's, 20..38; blood, slice 2: and the belts'
            // rolls of the spawn, 38..41 and 43..46; weapons, batch 2:
            // the third row's, 38..48, so the rolls 48..51 and 53..56)
            assert_eq!((right, left), (56, 57));
            assert_eq!(r.items.get(&56)?.unwrap().weapon, "broadsword");
            assert_eq!(r.items.get(&57)?.unwrap().weapon, "round-shield");
            assert_eq!(r.items.get(&56)?.unwrap().home, -1);
            Ok(())
        })
        .unwrap();
        each_item_in_one_place(&db);
    }

    /// Every row the server keeps of body 2, but its stance and the ids of
    /// what it holds: after a spawn, those of a fresh arena's clone, however
    /// the dead one was hurt (a voxel gone, paint, a wound, a break, a shut
    /// eye, its guard up).
    #[test]
    fn after_a_spawn_every_row_of_the_clone_is_a_fresh_ones() {
        fn rows(db: &Db<Arena>) -> String {
            db.read(|r| -> fold3::Result<String> {
                let mut out = String::new();
                let mut put = |what: &str, v: String| out.push_str(&format!("{what}: {v}\n"));
                put("voxels", format!("{:?}", r.voxels.range(range_of(CLONE)).collect::<fold3::Result<Vec<_>>>()?));
                put("paint", format!("{:?}", r.paint_body.range(range_of(CLONE)).collect::<fold3::Result<Vec<_>>>()?));
                put("wounds", format!("{:?}", crate::wounds::of(r, CLONE)?));
                put("breaks", format!("{:?}", r.breaks.range((CLONE, 0, 0)..=(CLONE, PartIx::MAX, u8::MAX)).collect::<fold3::Result<Vec<_>>>()?));
                put("ports", format!("{:?}", r.ports.range((CLONE, 0, 0)..=(CLONE, PartIx::MAX, u8::MAX)).collect::<fold3::Result<Vec<_>>>()?));
                put("elements", format!("{:?}", r.elements.range((CLONE, 0, 0)..=(CLONE, PartIx::MAX, u16::MAX)).collect::<fold3::Result<Vec<_>>>()?));
                put("baseline", format!("{:?}", r.baseline.range((CLONE, 0, Tissue::Skin)..=(CLONE, PartIx::MAX, Tissue::LAST)).collect::<fold3::Result<Vec<_>>>()?));
                put("signal", format!("{:?}", r.signal.range((CLONE, 0)..=(CLONE, PartIx::MAX)).collect::<fold3::Result<Vec<_>>>()?));
                put("shut", format!("{:?} {:?}", r.shut.get(&(CLONE, 0))?, r.shut.get(&(CLONE, 1))?));
                put("deaths", format!("{:?}", r.deaths.get(&CLONE)?));
                // (bodies, slice 4: and its harms, its last life's gone with its corpse)
                put("harms", format!("{:?}", r.harms.range((CLONE, 0)..=(CLONE, u32::MAX)).collect::<fold3::Result<Vec<_>>>()?));
                put("guards", format!("{:?}", r.guards.get(&CLONE)?));
                put("clashes", format!("{:?}", r.clashes.get(&CLONE)?));
                put("moves", format!("{:?}", r.moves.get(&CLONE)?));
                put("bodies", format!("{:?}", r.bodies.get(&CLONE)?));
                let mut works = Vec::new();
                for part in 0..16 {
                    works.push(r.part_works.get(&(CLONE, part))?);
                }
                put("part_works", format!("{works:?}"));
                let mut caps = Vec::new();
                for cap in 0..16 {
                    caps.push(r.caps.get(&(CLONE, cap))?);
                }
                put("caps", format!("{caps:?}"));
                put("lungs", format!("{}", crate::session::lungs_pm(r, CLONE)?));
                // (every other row a body has: its breath, retching, draw,
                // wrap, pull, fire, choking, drowning, blood, faint, pain)
                put("breaths", format!("{:?}", r.breaths.get(&CLONE)?));
                put("retches", format!("{:?}", r.retches.get(&CLONE)?));
                put("draws", format!("{:?}", r.draws.get(&CLONE)?));
                put("wraps", format!("{:?}", r.wraps.get(&CLONE)?));
                put("pulls", format!("{:?}", r.pulls.get(&CLONE)?));
                put("burning", format!("{:?}", r.burning.get(&CLONE)?));
                put("choking", format!("{:?}", r.choking.get(&CLONE)?));
                put("drowning", format!("{:?}", r.drowning.get(&CLONE)?));
                put("blood", format!("{:?}", r.blood.get(&CLONE)?));
                put("down", format!("{:?}", r.down.get(&CLONE)?));
                put("pains", format!("{:?}", r.pains.get(&CLONE)?));
                Ok(out)
            })
            .unwrap()
        }
        let fresh = rows(&arena());
        let db = arena();
        crate::guard::set(&db, CLONE, true, T0).unwrap();
        bodies::cycle_eye(&db, CLONE, 0, T0).unwrap();
        db.write(|tx| {
            let k = voxels_of_tx(tx, CLONE)?;
            tx.voxels.remove(&k)?;
            tx.paint_body.upsert(VoxelKey { y: k.y + 1, ..k.clone() }, 3)?;
            tx.breaks.upsert((CLONE, k.part, 0), schema::Break { level: 2, y: k.y })?;
            tx.wounds.upsert(
                (CLONE, 4),
                Wound { part: k.part, cell: [k.x, k.y, k.z], out: [0, 0, 1000], size: 1, class: 0, severed: false, at_ms: T0, drain: 0, artery: false, core: false, inner: false, by: 0, weapon: String::new(), rolls: 0, spilled: false },
            )?;
            // its breath stopped by a cut cord (no water, no smoke), a
            // retch, a draw, a wrap and a pull under way, a faint
            crate::organs::start(tx, CLONE, T0)?;
            tx.retches.upsert(CLONE, schema::Retch { since_ms: T0, every_ms: 1000, seq: crate::organs::AID })?;
            tx.draws.upsert(CLONE, schema::Draw { since_ms: T0, ready_ms: T0 + 500 })?;
            tx.wraps.upsert(CLONE, T0)?;
            tx.pulls.upsert(CLONE, T0)?;
            // (bodies, slice 4: a harm in its life, and one in its killer's)
            crate::harms::push(tx, CLONE, crate::harms::new(T0, PLAYER, "mace", crate::harms::BLOW))?;
            crate::harms::push(tx, PLAYER, crate::harms::new(T0, CLONE, "mace", crate::harms::BLOW))?;
            tx.down.upsert(CLONE, crate::blood::FAINT)
        })
        .unwrap();
        kill(&db, T0);
        assert_ne!(rows(&db), fresh, "hurt before");
        ask(&db, T0 + DELAY).unwrap();
        assert_eq!(rows(&db), fresh);
        // (its harms are its corpse's; its killer's next fight begins anew)
        let (corpse, player) = db
            .read(|r| -> fold3::Result<_> {
                let corpse = r.harms.iter().filter_map(|x| x.ok()).filter(|((b, _), _)| crate::schema::is_loose(*b)).count();
                Ok((corpse, r.harms.range((PLAYER, 0)..=(PLAYER, u32::MAX)).count()))
            })
            .unwrap();
        assert_eq!((corpse, player), (1, 0));
    }

    /// The owner's "clones die immediately upon spawning": a clone whose
    /// breath stopped (its cord cut in the neck, or both lungs gone) dies
    /// of it, or of anything else; the new clone breathes. Before, the
    /// dead one's `breaths` row stayed on body 2, and the first pulse
    /// after the spawn found the new clone breathless since before it was
    /// made, past `breath.dead_ms`: it died at once, suffocated.
    #[test]
    fn a_clone_that_died_breathless_is_followed_by_one_that_breathes() {
        let db = arena();
        let k = db.read(crate::organs::Knobs::read).unwrap();
        db.write(|tx| crate::organs::start(tx, CLONE, T0)).unwrap();
        crate::blood::pulse(&db, &[CLONE], T0 + k.dead_ms).unwrap();
        let cause = db.read(|r| r.deaths.get(&CLONE)).unwrap().map(|d| d.cause);
        assert_eq!(cause, Some(Cause::Suffocated));
        let at = T0 + k.dead_ms + DELAY;
        ask(&db, at).unwrap();
        crate::blood::pulse(&db, &[PLAYER, CLONE], at + 100).unwrap();
        let death = db.read(|r| r.deaths.get(&CLONE)).unwrap();
        assert_eq!(death, None, "the new clone died at once");
        assert_eq!(db.read(|r| r.down.get(&CLONE)).unwrap(), None);
        assert!(alive(&db, CLONE));
        // and a minute on, still breathing
        crate::blood::pulse(&db, &[PLAYER, CLONE], at + 60_000).unwrap();
        assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap(), None);
    }

    /// The owner's exact report: "after successfully fighting 3-5 clones,
    /// new ones that spawn in instantly die". Kills in a row, as play
    /// makes them: the first few by the heart; then one whose cord a blow
    /// cut (its breath stopped, `organs::start`) dies of it. Before the
    /// fix every clone after that one died at its first pulse, suffocated,
    /// spawn after spawn, as the dead one's `breaths` row never went (not
    /// even with `R`).
    #[test]
    fn kill_after_kill_every_new_clone_lives_past_its_first_pulses() {
        let db = arena();
        let k = db.read(crate::organs::Knobs::read).unwrap();
        let mut now = T0;
        let mut causes = Vec::new();
        for n in 0..7 {
            // the clone of this round: alive a while after it came
            crate::blood::pulse(&db, &[PLAYER, CLONE], now + 100).unwrap();
            crate::blood::pulse(&db, &[PLAYER, CLONE], now + 2000).unwrap();
            let death = db.read(|r| r.deaths.get(&CLONE)).unwrap();
            causes.push(death.as_ref().map(|d| d.cause));
            if let Some(d) = &death {
                now = d.at_ms;
            } else {
                if n == 3 {
                    // a neck cut takes its cord: it lives breathless until
                    // breath.dead_ms, then dies of it
                    db.write(|tx| crate::organs::start(tx, CLONE, now + 2000)).unwrap();
                    now += 2000 + k.dead_ms;
                    crate::blood::pulse(&db, &[PLAYER, CLONE], now).unwrap();
                } else {
                    now += 5000;
                    kill(&db, now);
                }
            }
            now += DELAY;
            ask(&db, now).unwrap();
        }
        assert_eq!(causes, vec![None; 7], "each new clone's death at its first pulses");
    }

    /// The live machine sleeps and wakes (its clock jumps minutes at
    /// once). A new clone, made after a clone that died bleeding and
    /// breathless, then left a long while: neither its blood, its breath
    /// nor the fire count the gap against it. (A breath already stopped
    /// when the clock jumps is counted whole: `organs::settle` goes by
    /// its `since`, not in steps.)
    #[test]
    fn a_new_clone_lives_through_a_clock_jump() {
        let db = arena();
        let k = db.read(crate::organs::Knobs::read).unwrap();
        db.write(|tx| {
            let k = voxels_of_tx(tx, CLONE)?;
            tx.wounds.upsert(
                (CLONE, 0),
                Wound { part: k.part, cell: [k.x, k.y, k.z], out: [0, 0, 1000], size: 9, class: 0, severed: false, at_ms: T0, drain: 200_000, artery: true, core: false, inner: false, by: PLAYER, weapon: "broadsword".into(), rolls: 0, spilled: false },
            )?;
            crate::organs::start(tx, CLONE, T0)
        })
        .unwrap();
        crate::blood::pulse(&db, &[PLAYER, CLONE], T0 + k.dead_ms).unwrap();
        assert!(db.read(|r| r.deaths.get(&CLONE)).unwrap().is_some());
        let at = T0 + k.dead_ms + DELAY;
        ask(&db, at).unwrap();
        crate::fire::tick(&db, at).unwrap();
        for jump in [10_000, 60_000, 600_000, 3_600_000] {
            crate::blood::pulse(&db, &[PLAYER, CLONE], at + jump).unwrap();
            crate::fire::tick(&db, at + jump).unwrap();
            assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap(), None, "after {jump} ms");
            assert_eq!(db.read(|r| r.down.get(&CLONE)).unwrap(), None, "after {jump} ms");
        }
    }

    /// One rule for both bodies: `R` gives the player its breath back too.
    #[test]
    fn r_gives_a_breathless_body_its_breath_back() {
        let db = arena();
        let k = db.read(crate::organs::Knobs::read).unwrap();
        db.write(|tx| {
            crate::organs::start(tx, PLAYER, T0)?;
            crate::organs::start(tx, CLONE, T0)
        })
        .unwrap();
        bodies::reset(&db).unwrap();
        crate::blood::pulse(&db, &[PLAYER, CLONE], T0 + k.dead_ms + 1).unwrap();
        for body in [PLAYER, CLONE] {
            assert_eq!(db.read(|r| r.breaths.get(&body)).unwrap(), None);
            assert_eq!(db.read(|r| r.deaths.get(&body)).unwrap(), None);
        }
    }

    /// Three kills in a row: three corpses, every item in one place, and
    /// the piece limit never takes a corpse; `R` then puts everything back
    /// exactly as a fresh arena has it.
    #[test]
    fn three_kills_leave_three_corpses_and_r_restores_the_start() {
        let db = arena();
        crate::tuning::set(&db, "sever.max_pieces", 0).unwrap();
        for n in 0..3u64 {
            let t = T0 + n * 10_000;
            kill(&db, t);
            ask(&db, t + DELAY).unwrap();
            each_item_in_one_place(&db);
        }
        assert_eq!(corpses(&db).len(), 3);
        // the three dead clones' swords and shields, and the new one's (and,
        // stage 3E-5, the clone's rack's copy of each)
        let mut weapons: Vec<String> = items(&db).into_iter().map(|(_, i)| i.weapon).collect();
        weapons.sort();
        assert_eq!(weapons.iter().filter(|w| *w == "broadsword").count(), 6);
        assert_eq!(weapons.iter().filter(|w| *w == "round-shield").count(), 5);
        let floor = items(&db).into_iter().filter(|(_, i)| matches!(i.at, Place::Floor(_)) && i.weapon != crate::bandage::ROLL).count();
        assert_eq!(floor, 6);
        // (blood, slice 2: and each dead clone's three rolls beside it)
        let rolls = items(&db).into_iter().filter(|(_, i)| matches!(i.at, Place::Floor(_)) && i.weapon == crate::bandage::ROLL).count();
        assert_eq!(rolls, 9);
        bodies::reset(&db).unwrap();
        let fresh = arena();
        let state = |db: &Db<Arena>| {
            db.read(|r| -> fold3::Result<_> {
                Ok((
                    r.items.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.holds.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.pieces.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.bodies.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.voxels.iter().count(),
                    r.stance.iter().count(),
                    r.deaths.iter().count(),
                ))
            })
            .unwrap()
        };
        assert_eq!(state(&db), state(&fresh));
        each_item_in_one_place(&db);
    }
}

#[cfg(test)]
mod loadout_tests {
    use super::*;
    use crate::bodies::each_item_in_one_place;
    use crate::schema;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    #[test]
    fn the_kinds_are_the_seeds_items_once_each() {
        assert_eq!(item_kinds().len(), 9);
        let db = arena();
        let classes: Vec<Class> = db
            .read(|r| -> fold3::Result<Vec<Class>> {
                item_kinds()
                    .iter()
                    .map(|k| Ok(class_of(&r.weapons.get(k)?.unwrap())))
                    .collect()
            })
            .unwrap();
        for c in [Class::Worn, Class::TwoHanded, Class::Shield, Class::OneHanded] {
            assert!(classes.contains(&c), "{c:?}");
        }
    }

    /// Over many seeds every kind comes up, and every loadout is
    /// holdable: worn or two-handed alone; a shield only in the left
    /// beside a one-handed weapon; never two shields; always something to
    /// strike with; the same seed gives the same loadout.
    #[test]
    fn every_kind_comes_up_and_every_loadout_is_holdable() {
        let db = arena();
        let mut seen = std::collections::BTreeSet::new();
        db.read(|r| -> fold3::Result<()> {
            let class = |w: &str| -> fold3::Result<Class> {
                Ok(class_of(&r.weapons.get(&w.to_string())?.unwrap()))
            };
            for seed in 0..2000u64 {
                let l = random_loadout(r, seed.wrapping_mul(0x9E37_79B9_7F4A_7C15))?;
                assert_eq!(l, random_loadout(r, seed.wrapping_mul(0x9E37_79B9_7F4A_7C15))?);
                let classes: Vec<(Class, Hold)> = l
                    .iter()
                    .map(|c| Ok((class(&c.weapon)?, c.hold)))
                    .collect::<fold3::Result<_>>()?;
                match classes.as_slice() {
                    [(Class::Worn, Hold::Worn)] | [(Class::TwoHanded, Hold::Both)] => {}
                    [(Class::OneHanded, Hold::Hand(RIGHT))] => {}
                    [(Class::OneHanded, Hold::Hand(RIGHT)), (Class::OneHanded | Class::Shield, Hold::Hand(LEFT))] => {
                        assert_ne!(l[0].weapon, l[1].weapon, "seed {seed}: two of one kind");
                    }
                    other => panic!("seed {seed}: {other:?} {l:?}"),
                }
                for c in l {
                    seen.insert(c.weapon);
                }
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(seen.into_iter().collect::<Vec<_>>().len(), item_kinds().len());
    }

    /// Each loadout a spawn gives is held as the server holds a take: every
    /// item in exactly one place, over many spawns in a row.
    #[test]
    fn spawns_with_random_loadouts_keep_every_item_in_one_place() {
        let db = arena();
        for n in 0..12u64 {
            let t = 1_000_000 + n * 10_000;
            db.write(|tx| {
                tx.deaths.upsert(
                    CLONE,
                    schema::Death {
                        attacker: bodies::PLAYER,
                        weapon: "broadsword".into(),
                        attack: "heavy".into(),
                        variant: "stab".into(),
                        cause: schema::Cause::Heart,
                        contact: schema::Contact::Edged,
                        eye: false,
                        at_ms: t,
                        part: crate::schema::NO_PART,
                        inner: false,
                        how: 0,
                    },
                )
            })
            .unwrap();
            let loadout = db.read(|r| random_loadout(r, 0xA5A5 + n * 7919)).unwrap();
            let s = Spawn {
                at_mm: [0, 4000],
                yaw_mrad: 0,
                corpse: Pose::rest([0, 200, 0], 0),
            };
            spawn(&db, &s, &loadout, t + 3000).unwrap();
            each_item_in_one_place(&db);
            // (items as matter: the new items whole, the old ones' voxels kept with them)
            crate::items::each_item_whole(&db);
        }
    }

    /// Stats and builds, 1c: a herculean clone's draw may hold the
    /// Zweihänder or the executioner's sword in one hand, alone or with a
    /// shield; the default body's draw is the default draw.
    #[test]
    fn a_strong_clone_may_draw_a_great_weapon_in_one_hand() {
        let db = arena();
        let herc = crate::build::named("herculean").unwrap();
        db.read(|r| {
            let (mut alone, mut shielded) = (0, 0);
            for seed in 0..3000u64 {
                let s = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
                assert_eq!(random_loadout_for(r, s, &crate::build::DEFAULT)?, random_loadout(r, s)?);
                let l = random_loadout_for(r, s, &herc)?;
                if let Some(first) = l.first()
                    && ["zweihander", "executioners-sword"].contains(&first.weapon.as_str())
                    && first.hold == Hold::Hand(RIGHT)
                {
                    if l.len() == 2 { shielded += 1 } else { alone += 1 }
                }
            }
            assert!(alone > 0 && shielded > 0, "{alone} {shielded}");
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }
}
