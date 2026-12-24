//! The new-game screens (`docs/superpowers/specs/2026-12-09-new-game-
//! screens-design.md`): the five starting kits, one data row each
//! ([`KITS`]), and the `kit <n>` line that gives one to the player after
//! `choose`, in one transaction: its armour piece by piece (one piece, one
//! material: [`crate::armour::set_suit`]), what it holds (whatever its
//! hands held goes home to its rack place, or to its feet), and the pack
//! and the quiver it carries.
//!
//! The weapons are fresh items, as the lab's "try it" and the clone's
//! loadout give them; the bow is the player's own (it lives on its rack
//! with its quiver of arrows, which comes onto the body with it); the pack
//! is one of the two lying by the player's rack.

use fold3::schema::Db;

use crate::armour::{CLOTH as C, HEAVY_PLATE as H, LIGHT_PLATE as L, MAIL as M, NONE as N, PIECES, POWER as P};
use crate::bodies::{LEFT, PLAYER, RIGHT};
use crate::schema::{Arena, ArenaWrite, ItemId, ItemRow, Place};

/// One starting kit.
#[derive(Clone, Copy, Debug)]
pub struct Kit {
    /// Its name, as the screens show it.
    pub name: &'static str,
    /// Each armour piece's suit (`armour::PIECE_NAMES` order: helmet,
    /// gorget, cuirass, fauld, upper arms, forearms, gauntlets, thighs,
    /// shins, boots; left then right). A piece the suit does not make
    /// (cloth or mail gauntlets and boots) is left bare.
    pub armour: [u8; PIECES],
    /// The right hand's weapon and its grip (1 or 2 hands).
    pub right: Option<(&'static str, u8)>,
    /// The left hand's (one-handed, beside the right's).
    pub left: Option<&'static str>,
    /// Whether it carries a pack.
    pub pack: bool,
}

/// The kits, in the screens' order: the duel's and the deathmatch's five,
/// then (Shellshock) the guns-only mode's, everyone in power armour.
pub const KITS: [Kit; 23] = [
    // a cloth fauld only, and a mace
    Kit { name: "naked", armour: [N, N, N, C, N, N, N, N, N, N, N, N, N, N, N, N], right: Some(("mace", 1)), left: None, pack: false },
    // padded cloth, every piece it makes; a broadsword and a buckler; a pack
    Kit { name: "page", armour: [C; PIECES], right: Some(("broadsword", 1)), left: Some("buckler"), pack: true },
    // mail cuirass, gorget and fauld; cloth helmet, arms, thighs, shins and
    // boots; bare hands for the bow; the short bow (its quiver of arrows
    // comes with it) and a pack
    Kit { name: "ranger", armour: [C, M, M, M, C, C, C, C, N, N, C, C, C, C, C, C], right: Some((crate::shot::BOW, 2)), left: None, pack: true },
    // heavy plate, all sixteen; a spear (one-handed) and a kite shield
    Kit { name: "knight", armour: [H; PIECES], right: Some(("spear", 1)), left: Some("kite-shield"), pack: false },
    // mail helmet, gorget and cuirass; light plate fauld, arms, gauntlets,
    // thighs, shins and boots; a katana
    Kit { name: "fighter", armour: [M, M, M, L, L, L, L, L, L, L, L, L, L, L, L, L], right: Some(("katana", 1)), left: None, pack: false },
    // (Shellshock) power armour, all sixteen, and a gun: the rifle in both
    // hands, the revolver, the pistol
    Kit { name: "trooper", armour: [P; PIECES], right: Some((crate::gun::RIFLE, 2)), left: None, pack: false },
    Kit { name: "gunslinger", armour: [P; PIECES], right: Some((crate::gun::REVOLVER, 1)), left: None, pack: false },
    Kit { name: "pistoleer", armour: [P; PIECES], right: Some((crate::gun::PISTOL, 1)), left: None, pack: false },
    // the shotgun and the carbine (from Blocks), both in two hands
    Kit { name: "breacher", armour: [P; PIECES], right: Some((crate::gun::SHOTGUN, 2)), left: None, pack: false },
    Kit { name: "ranger", armour: [P; PIECES], right: Some((crate::gun::CARBINE, 2)), left: None, pack: false },
    // (modern guns, slice 1) the seven bullet guns, each in both hands
    Kit { name: "marksman", armour: [P; PIECES], right: Some((crate::gun::SNIPER, 2)), left: None, pack: false },
    Kit { name: "gunner", armour: [P; PIECES], right: Some((crate::gun::GATLING, 2)), left: None, pack: false },
    Kit { name: "magnum", armour: [P; PIECES], right: Some((crate::gun::HAND_CANNON, 2)), left: None, pack: false },
    Kit { name: "rifleman", armour: [P; PIECES], right: Some((crate::gun::BURST_RIFLE, 2)), left: None, pack: false },
    Kit { name: "suppressor", armour: [P; PIECES], right: Some((crate::gun::LMG, 2)), left: None, pack: false },
    Kit { name: "slugger", armour: [P; PIECES], right: Some((crate::gun::SLUG_GUN, 2)), left: None, pack: false },
    Kit { name: "sprayer", armour: [P; PIECES], right: Some((crate::gun::SMG, 2)), left: None, pack: false },
    // (slice 2a) the charge pistol, in one hand
    Kit { name: "sparker", armour: [P; PIECES], right: Some((crate::gun::CHARGE_PISTOL, 1)), left: None, pack: false },
    // (slice 2b) the beam gun, in both hands
    Kit { name: "lancer", armour: [P; PIECES], right: Some((crate::gun::BEAM, 2)), left: None, pack: false },
    // (slice 3) the grenade launcher, in both hands
    Kit { name: "bombardier", armour: [P; PIECES], right: Some((crate::gun::GRENADE_LAUNCHER, 2)), left: None, pack: false },
    // (slice 4) the flamethrower, in both hands
    Kit { name: "torcher", armour: [P; PIECES], right: Some((crate::gun::FLAMETHROWER, 2)), left: None, pack: false },
    // (two guns at once, 2026-12-24) a revolver in each hand; an SMG in each
    Kit { name: "outlaw", armour: [P; PIECES], right: Some((crate::gun::REVOLVER, 1)), left: Some(crate::gun::REVOLVER), pack: false },
    Kit { name: "twins", armour: [P; PIECES], right: Some((crate::gun::SMG, 1)), left: Some(crate::gun::SMG), pack: false },
];

/// (Shellshock) Whether kit `k` is the guns-only mode's (it holds a gun).
pub fn guns(k: &Kit) -> bool {
    k.right.is_some_and(|(w, _)| crate::gun::is_gun(w))
}

/// Whether kit `k` is in play: a kit holding a weapon taken out of play
/// ([`crate::gun::OUT_OF_PLAY`]) is kept in the table, so the indices
/// stay, but no screen offers it, no bot draws it and `kit` refuses it.
pub fn in_play(k: &Kit) -> bool {
    !k.right.is_some_and(|(w, _)| crate::gun::out_of_play(w)) && !k.left.is_some_and(crate::gun::out_of_play)
}

/// (Shellshock) The kits a mode offers, by index: the guns-only mode's
/// (`guns`), else the rest; never one out of play.
pub fn offered(guns_only: bool) -> Vec<u8> {
    (0..KITS.len() as u8).filter(|&i| guns(&KITS[usize::from(i)]) == guns_only && in_play(&KITS[usize::from(i)])).collect()
}

/// Kit `kit`'s armour as worn: each piece its suit, or none where the
/// suit makes no such piece.
pub fn pieces(kit: &Kit) -> [u8; PIECES] {
    std::array::from_fn(|p| {
        let s = kit.armour[p];
        if crate::armour::spec(s, p as u8).is_some() { s } else { N }
    })
}

/// The `kits` text frame: one `<index> <name>` line per kit.
pub fn names() -> String {
    let mut out = String::from("kits\n");
    for (i, k) in KITS.iter().enumerate() {
        // (shellshock: a guns-only kit says so, a third word; a kit out of
        // play says `off`, and the screens skip it)
        out.push_str(&format!("{i} {}{}\n", k.name, if !in_play(k) { " off" } else if guns(k) { " guns" } else { "" }));
    }
    out
}

/// One cell of a kit's look: the body part it is drawn on, its cell in
/// that part's frame, its colour.
pub type LookCell = (crate::schema::PartIx, [i16; 3], [u8; 3]);

/// (slice 3) What kit `kit` looks like on a body of `build`'s make, for
/// the screens' figures: its armour as [`crate::armour::build`] makes it
/// for that body (what the kit line puts on), and each weapon it holds
/// upright in front of its hand, the hand at the weapon's own hold (the
/// bow in the left hand, as an archer stands). The pack and the quiver
/// hang behind and are not drawn. Made once per body shape and kit.
pub fn look(build: &crate::build::Build, kit: u8) -> std::sync::Arc<Vec<LookCell>> {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex, OnceLock};
    static MADE: OnceLock<Mutex<HashMap<([i32; 5], u8, u8), Arc<Vec<LookCell>>>>> = OnceLock::new();
    let key = (build.shape_key(), build.form, kit);
    let made = MADE.get_or_init(Default::default);
    if let Some(m) = made.lock().expect("the looks' lock").get(&key) {
        return m.clone();
    }
    let m = Arc::new(make_look(build, kit));
    made.lock().expect("the looks' lock").insert(key, m.clone());
    m
}

fn make_look(build: &crate::build::Build, kit: u8) -> Vec<LookCell> {
    let Some(k) = KITS.get(usize::from(kit)) else { return Vec::new() };
    let fills = crate::voxels::fills_for(build);
    let mut out: Vec<LookCell> = Vec::new();
    for (_, _, cells) in crate::armour::build(&fills, &pieces(k)) {
        out.extend(cells.into_iter().map(|c| (c.part, c.at, c.rgb)));
    }
    let og = crate::armour::origins();
    let body_z = fills.iter().enumerate().flat_map(|(p, f)| f.iter().map(move |((_, _, z), _)| og[p][2] + i32::from(*z)));
    let kit_z = out.iter().map(|(p, at, _)| og[*p as usize][2] + i32::from(at[2]));
    let nearest = body_z.chain(kit_z).max().unwrap_or(0);
    let bow = |w: &str| w == crate::shot::BOW || w == crate::shot::LONGBOW;
    let mut held: Vec<(&str, crate::schema::PartIx)> = Vec::new();
    if let Some((w, _)) = k.right {
        held.push((w, if bow(w) { crate::anatomy::LEFT_HAND } else { crate::anatomy::RIGHT_HAND }));
    }
    if let Some(w) = k.left {
        held.push((w, crate::anatomy::LEFT_HAND));
    }
    for (weapon, hand) in held {
        let (Some(m), Some(row)) = (crate::items::model(weapon), crate::arms::seed_row(weapon)) else { continue };
        let cells = &fills[hand as usize];
        if cells.is_empty() {
            continue;
        }
        let n = cells.len() as i32;
        let mid = |f: fn(&(i16, i16, i16)) -> i16| cells.iter().map(|(c, _)| i32::from(f(c))).sum::<i32>() / n;
        // in front of all the body and its armour, so drawn over them
        let front = nearest - og[hand as usize][2] + 1;
        let (hx, hy) = (mid(|c| c.0), mid(|c| c.1));
        let vm = crate::items::models().voxel_mm.max(1);
        let grip = (crate::items::hand_mm(&row) - m.centre0_mm).div_euclid(vm);
        for v in &m.voxels {
            let at = [hx + i32::from(v.x), hy + i32::from(v.y) - grip, front + i32::from(v.z)];
            let [Ok(x), Ok(y), Ok(z)] = at.map(i16::try_from) else { continue };
            out.push((hand, [x, y, z], v.rgb));
        }
    }
    out
}

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

/// The player given kit `kit` (a `kit` line), in one transaction.
pub fn choose(db: &Db<Arena>, kit: u8, now_ms: u64) -> Result<(), String> {
    let Some(k) = KITS.get(usize::from(kit)).copied() else {
        return Err(format!("there is no kit {kit}"));
    };
    if !in_play(&k) {
        return Err(format!("the {} kit is out of play", k.name));
    }
    db.write(|tx| give(tx, &k, now_ms)).map_err(|e| match e.rejected::<Refused>() {
        Some(r) => r.0.clone(),
        None => format!("could not give the kit: {e}"),
    })
}

fn give(tx: &mut ArenaWrite<'_>, k: &Kit, now_ms: u64) -> fold3::Result<()> {
    crate::armour::set_suit(tx, PLAYER, pieces(k))?;
    // the hands emptied: home to the rack, or at the feet
    for hand in [RIGHT, LEFT] {
        let Some(item) = tx.holds.get(&(PLAYER, hand))? else { continue };
        let Some(row) = tx.items.get(&item)? else { continue };
        match u8::try_from(row.home) {
            Ok(place) => crate::bodies::move_item(tx, item, Place::Rack(place))?,
            Err(_) => {
                crate::bodies::put_on_floor(tx, item, PLAYER, now_ms, [0; 6])?;
            }
        }
    }
    if let Some((weapon, grip)) = k.right {
        if crate::shot::is_bow(&tx.read(), weapon)? {
            // the player's own bow (the first of its row's), from wherever it lies
            if let Some((bow, _)) = crate::shot::spawn_rows().into_iter().find(|(_, r)| r.weapon == weapon) {
                if let Some(ItemRow { at: Place::Floor(loose), .. }) = tx.items.get(&bow)? {
                    crate::bodies::remove_loose(tx, loose)?;
                }
                crate::bodies::set_grip(tx, PLAYER, bow, grip, RIGHT)?;
            }
        } else {
            fresh(tx, PLAYER, weapon, grip, RIGHT)?;
        }
    }
    if let Some(weapon) = k.left {
        fresh(tx, PLAYER, weapon, 1, LEFT)?;
    }
    if k.pack && crate::gear::hung_at(tx, PLAYER, crate::gear::PACK)?.is_none() {
        for id in crate::gear::PACK_FIRST..crate::gear::PACK_FIRST + ItemId::from(crate::gear::PACKS_EACH) {
            if let Some(ItemRow { at: Place::Floor(loose), .. }) = tx.items.get(&id)? {
                crate::bodies::remove_loose(tx, loose)?;
                crate::bodies::move_item(tx, id, Place::Hung { body: PLAYER, spot: crate::gear::PACK })?;
                break;
            }
        }
    }
    Ok(())
}

/// (Deathmatch, slice 2) An extra fighter, `body`, just written as
/// `build` in this transaction, given kit `k`: its armour, and fresh
/// weapons in its hands (a bow kit's bow is the player's own, with its
/// quiver, so a fighter is given no bow kit: [`crate::fighters`] draws
/// among the others); no pack.
pub fn arm(tx: &mut ArenaWrite<'_>, body: crate::schema::BodyId, k: &Kit, build: &crate::build::Build) -> fold3::Result<()> {
    crate::armour::set_suit_built(tx, body, pieces(k), build)?;
    if let Some((weapon, grip)) = k.right {
        fresh(tx, body, weapon, grip, RIGHT)?;
    }
    if let Some(weapon) = k.left {
        fresh(tx, body, weapon, 1, LEFT)?;
    }
    Ok(())
}

/// A fresh, whole `weapon` in `body`'s `hand`, held in `grip` hands.
fn fresh(tx: &mut ArenaWrite<'_>, body: crate::schema::BodyId, weapon: &str, grip: u8, hand: u8) -> fold3::Result<()> {
    if tx.weapons.get(&weapon.to_string())?.is_none() {
        return Err(fold3::Error::reject(Refused(format!("there is no weapon {weapon:?}"))));
    }
    let mut id = crate::items::top_id(&tx.read())?.saturating_add(1);
    while tx.items.get(&id)?.is_some() {
        id = id.saturating_add(1);
    }
    // (shellshock: a gun comes with its rounds, its ids in the guns' kit block)
    if crate::gun::is_gun(weapon) {
        let id = crate::gun::arm(tx, body, weapon, hand)?;
        return crate::bodies::set_grip(tx, body, id, grip, hand);
    }
    tx.items.upsert(id, ItemRow { weapon: weapon.to_string(), home: -1, at: Place::Held { body, hand } })?;
    crate::items::fresh(tx, id, weapon)?;
    crate::bodies::set_grip(tx, body, id, grip, hand)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The beam gun is out of play: no mode offers its kit, the screens
    /// are told so, and `kit` refuses it.
    #[test]
    fn the_beam_kit_is_out_of_play() {
        let lancer = KITS.iter().position(|k| k.name == "lancer").unwrap() as u8;
        assert!(!offered(true).contains(&lancer) && !offered(false).contains(&lancer));
        assert!(names().contains(&format!("{lancer} lancer off\n")));
        assert!(choose(&crate::schema::memory(), lancer, 0).is_err());
    }
    use crate::schema::{self, BodyId};

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        crate::gear::lay_packs(&db, false).unwrap();
        db
    }

    fn held(db: &Db<Arena>, hand: u8) -> Option<String> {
        db.read(|r| -> fold3::Result<_> {
            Ok(match r.holds.get(&(PLAYER, hand))? {
                Some(id) => r.items.get(&id)?.map(|i| i.weapon),
                None => None,
            })
        })
        .unwrap()
    }

    fn hung(db: &Db<Arena>, body: BodyId) -> Vec<(u8, String)> {
        db.read(|r| crate::gear::hung_of(r, body)).unwrap().into_iter().map(|(s, _, w)| (s, w)).collect()
    }

    /// Each kit, after a chosen body: the armour its row names (bare where
    /// the suit makes no such piece), its weapons in hand, its pack and
    /// quiver on; the broadsword it held is home; every item in one place.
    #[test]
    fn each_kit_dresses_and_arms_the_player_as_its_row_says() {
        for (n, k) in KITS.iter().enumerate().filter(|(_, k)| in_play(k)) {
            let db = arena();
            crate::build::choose(&db, "slight", 0).unwrap();
            choose(&db, n as u8, 1000).unwrap();
            let worn: Vec<(u8, u8)> = db
                .read(|r| -> fold3::Result<_> {
                    let mut out = Vec::new();
                    for row in r.items.iter() {
                        let (_, i) = row?;
                        if let Place::Armour { body: PLAYER, piece } = i.at {
                            out.push((piece, crate::armour::SUITS.iter().position(|s| *s == i.weapon).unwrap() as u8));
                        }
                    }
                    out.sort();
                    Ok(out)
                })
                .unwrap();
            let want: Vec<(u8, u8)> = pieces(k).iter().enumerate().filter(|(_, s)| **s != N).map(|(p, s)| (p as u8, *s)).collect();
            assert_eq!(worn, want, "{}", k.name);
            assert_eq!(held(&db, RIGHT).as_deref(), k.right.map(|r| r.0), "{}", k.name);
            let left = match k.right {
                Some((w, 2)) => Some(w),
                _ => k.left,
            };
            assert_eq!(held(&db, LEFT).as_deref(), left, "{}", k.name);
            let h = hung(&db, PLAYER);
            assert_eq!(h.iter().any(|(s, _)| *s == crate::gear::PACK), k.pack, "{} {h:?}", k.name);
            if k.right.is_some_and(|r| r.0 == crate::shot::BOW) {
                assert!(h.iter().any(|(s, _)| *s == crate::gear::QUIVER), "{h:?}");
                let q = db.read(|r| crate::gear::hung_of(r, PLAYER)).unwrap().into_iter().find(|(s, ..)| *s == crate::gear::QUIVER).unwrap().1;
                assert_eq!(db.read(|r| crate::shot::quiver(r, q)).unwrap().len(), usize::from(crate::shot::START_ARROWS));
            }
            // the broadsword the player held is home on its rack place
            assert_eq!(db.read(|r| r.items.get(&1)).unwrap().unwrap().at, Place::Rack(0), "{}", k.name);
            crate::bodies::each_item_in_one_place(&db);
            // R takes it all back (the session lays the packs anew after)
            crate::bodies::reset(&db).unwrap();
            crate::gear::lay_packs(&db, true).unwrap();
            crate::bodies::each_item_in_one_place(&db);
        }
        assert!(choose(&arena(), KITS.len() as u8, 0).is_err());
    }
}

