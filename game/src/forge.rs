//! The metals a weapon may be made of: tiers that bite deeper into armour and
//! stay sharp longer, and wood, for practice.
//!
//! - **Any melee weapon of the game in any of [`METALS`]**, named
//!   `<metal>-<weapon>` (`mithril-katana`, `wooden-mace`): the weapon's own
//!   file with its metal changed, made when it is first asked for. It is
//!   held and swung as the weapon it is made after; its weight, and so its
//!   blows' force and timing, follow from the metal's density.
//! - **A wooden one is for practice**: thick blades with no edge, points
//!   rounded off, no spikes. It bruises.
//! - **What a metal does** is its row (`arms::ITEM_MATERIALS`) and nothing
//!   more, so a new one needs a row and a line here: `keen_pm` how well its
//!   edge cuts flesh, the yields how much a meeting marks it (`wear`: a
//!   harder edge stays sharp longer), and how hard it is, from the yields,
//!   how far it bites into armour, bone, shell and a shield's board
//!   ([`Bite`], `damage::cleave`).

use std::collections::BTreeMap;
use std::sync::{OnceLock, RwLock};

use fold3::schema::Db;

use crate::items::{EDGE, FACE, MATERIALS, Model, POINT};
use crate::lab::{self, Built, Design};
use crate::schema::{Arena, BodyId, Contact, ItemMaterial, ItemRow, Place, Weapon};

/// What a weapon may be made of: the word its name starts with, and its
/// item material. Softest first.
pub const METALS: [(&str, &str); 10] = [
    ("wooden", "wood"),
    ("brass", "brass"),
    ("bronze", "bronze"),
    ("iron", "iron"),
    ("steel", "steel"),
    ("high-steel", "high-steel"),
    ("star-iron", "star-iron"),
    ("mithril", "mithril"),
    ("adamantine", "adamantine"),
    ("sawatsa", "sawatsa"),
];

/// The colour of a blade of each metal.
pub fn rgb(material: &str) -> Option<[u8; 3]> {
    Some(match material {
        "wood" => [168, 124, 78],
        "brass" => [204, 168, 76],
        "bronze" => [170, 112, 62],
        "iron" => [118, 120, 126],
        "steel" => [188, 194, 204],
        "high-steel" => [214, 224, 238],
        "star-iron" => [92, 88, 128],
        "mithril" => [178, 226, 236],
        "adamantine" => [44, 112, 100],
        "sawatsa" => [118, 214, 150],
        _ => return None,
    })
}

/// Whether an item material is one a weapon's metal parts may be made of.
pub fn is_metal(material: &str) -> bool {
    material != "wood" && METALS.iter().any(|(_, m)| *m == material)
}

/// The weapon files a metal can be put to: every melee weapon of the game
/// with metal in it (not the obsidian blade).
fn file(base: &str) -> Option<&'static str> {
    if base == "obsidian" {
        return None;
    }
    lab::PORTED.iter().find(|(n, _)| *n == base).map(|(_, t)| *t).or_else(|| {
        lab::FILES.iter().find(|(p, _)| p.rsplit('/').next().and_then(|f| f.strip_suffix(".txt")) == Some(base)).map(|(_, t)| *t)
    })
}

/// A forged weapon's name taken apart: its metal's word, the metal, and
/// the weapon it is made after.
pub fn split(weapon: &str) -> Option<(&'static str, &'static str, &str)> {
    METALS.iter().find_map(|&(word, m)| {
        let base = weapon.strip_prefix(word)?.strip_prefix('-')?;
        file(base).map(|_| (word, m, base))
    })
}

/// The weapon `weapon` is made after: itself, unless it is a forged one.
pub fn base(weapon: &str) -> &str {
    split(weapon).map_or(weapon, |(.., b)| b)
}

/// The name of `weapon` made of the metal `word`: the game's own weapon when
/// that is what it is made of already.
pub fn named(word: &str, weapon: &str) -> Result<String, String> {
    let Some((_, metal)) = METALS.iter().find(|(w, _)| *w == word) else {
        return Err(format!("no weapon is made of {word:?} (one of {})", METALS.map(|(w, _)| w).join(", ")));
    };
    let of = base(weapon);
    let text = file(of).ok_or_else(|| format!("the {} cannot be made of anything else", weapon.replace('-', " ")))?;
    let d = lab::parse(text)?;
    let same = d.voxels.iter().chain(&d.head).all(|v| !is_metal(&v.material) || v.material == *metal);
    Ok(if same { of.to_string() } else { format!("{word}-{of}") })
}

/// `weapon`'s design, when it is a forged one: its weapon's file, its metal
/// changed.
pub fn design(weapon: &str) -> Option<Design> {
    let (_, metal, of) = split(weapon)?;
    let mut d = lab::parse(file(of)?).ok()?;
    let row = crate::arms::seed_item_material(metal)?;
    let new = rgb(metal)?;
    d.name = weapon.to_string();
    let bright = |c: [u8; 3]| c.iter().map(|&v| i32::from(v)).sum::<i32>();
    // (a fitting of another colour, a gilt guard, keeps it)
    let grey = |c: [u8; 3]| c.iter().max().unwrap() - c.iter().min().unwrap() <= 40;
    let mut tones: BTreeMap<[u8; 3], usize> = BTreeMap::new();
    for v in d.voxels.iter().chain(&d.head).filter(|v| is_metal(&v.material) && grey(v.rgb)) {
        *tones.entry(v.rgb).or_default() += 1;
    }
    let main = tones.iter().max_by_key(|(_, n)| **n).map_or(600, |(c, _)| bright(*c)).max(1);
    let wooden = metal == "wood";
    for v in d.voxels.iter_mut().chain(&mut d.head).filter(|v| is_metal(&v.material)) {
        if grey(v.rgb) || wooden {
            let share = (bright(v.rgb) * 1000 / main).clamp(550, 1250);
            v.rgb = new.map(|c| (i32::from(c) * share / 1000).min(255) as u8);
        }
        v.material = metal.to_string();
        if wooden {
            // (a practice blade is thick, its edge and point rounded off)
            v.fill = (v.fill * 4).clamp(10, lab::VOXEL_MM);
            if matches!(v.purpose, 1 | 2) {
                v.purpose = 3;
            }
        }
    }
    if wooden {
        for z in &mut d.zones {
            // (a spear's or a dagger's head still thrusts, but a rounded one
            // hardly goes in)
            let thrusts = z.pointed && matches!(d.template.as_str(), "spear" | "dagger");
            if z.contact != Contact::Blunt {
                z.contact = if thrusts { Contact::Piercing } else { Contact::Blunt };
                z.reach = z.reach.map(|r| r.max(6));
                z.area = 1900;
            }
            z.pointed = thrusts;
            z.spikes = 0;
            z.pierce_pm = if thrusts { 20_000 } else { 1000 };
        }
    } else if let Some(c) = d.chain.as_mut() {
        let was = d.materials.iter().find(|(k, _)| *k == c.material).map_or(row.density, |(_, m)| m.density);
        c.link_g = (c.link_g * row.density / was.max(1)).max(1);
        c.material = metal.to_string();
    }
    if !d.materials.iter().any(|(k, _)| k == metal) {
        d.materials.push((metal.to_string(), row));
    }
    Some(d)
}

/// A forged weapon, built once and kept (there are only so many: each
/// weapon in each metal).
pub fn built(weapon: &str) -> Option<&'static Built> {
    static MADE: OnceLock<RwLock<BTreeMap<String, &'static Built>>> = OnceLock::new();
    let (.., of) = split(weapon)?;
    let made = MADE.get_or_init(Default::default);
    if let Some(b) = made.read().ok()?.get(weapon) {
        return Some(b);
    }
    // (its hands, speed and handling its weapon's own)
    let like = crate::arms::seed_row(of).or_else(|| lab::shipped().iter().find(|b| b.name == of).map(|b| b.row.clone()))?;
    let mut b = lab::build_held(&design(weapon)?, Some((like.hands, like.speed_pm, like.parry_ms)))
        .unwrap_or_else(|e| panic!("{weapon}: {e}"));
    let own = crate::arms::seed_attacks_of(of);
    if !own.is_empty() {
        b.attacks = own;
        b.throw = crate::arms::THROWS.iter().find(|(w, _)| *w == of).map(|(_, s)| *s);
    }
    let b: &'static Built = Box::leak(Box::new(b));
    Some(*made.write().ok()?.entry(weapon.to_string()).or_insert(b))
}

/// The shape row of a forged weapon's other grip (the one-handed spear's,
/// `arms::grip_shape`), when its weapon has one: its own row measured as far
/// on as the weapon's is.
pub fn other_grip(b: &Built) -> Option<(String, Weapon)> {
    let (.., of) = split(&b.name)?;
    let (own, one) = (crate::arms::seed_row(of)?, crate::arms::seed_row(&format!("{of}-1h"))?);
    let mm = one.grip_mm - own.grip_mm;
    let mut w = Weapon { hands: one.hands, speed_pm: one.speed_pm, ..b.row.clone() };
    w.grip_mm += mm;
    w.length_mm -= mm;
    for p in &mut w.parts {
        p.from_mm -= mm;
        p.to_mm -= mm;
    }
    for z in &mut w.zones {
        z.from_mm = (z.from_mm - mm).max(0);
        z.to_mm -= mm;
    }
    Some((format!("{}-1h", b.name), w))
}

/// Per mille of steel's bite of a yield `y`: 1000 from iron's (`lo`) to
/// steel's (`hi`), which the game's own weapons are made of and its armour
/// is tuned to; above and below, in proportion.
fn against(y: i32, lo: i64, hi: i64) -> i64 {
    let y = i64::from(y.max(0));
    if y > hi { y * 1000 / hi } else { (y * 1000 / lo).min(1000) }
}

/// How hard an edge or a point of `m` bites, per mille of steel's.
pub fn sharp_pm(m: &ItemMaterial) -> i64 {
    against(m.shear_y, 320, 400).max(1)
}

/// The share, per mille, of its force a practice weapon's blow lands with:
/// it is for bruising, whatever it is made after.
pub fn pulled_pm(weapon: &str) -> i64 {
    if split(weapon).is_some_and(|(_, m, _)| m == "wood") { 400 } else { 1000 }
}

/// How hard a blunt head of `m` lands on what is hard, per mille of steel's:
/// half of what it is harder by (the rest of a blow is its weight), and no
/// more than adamantine's: past that a head only has its weight.
pub fn blunt_pm(m: &ItemMaterial) -> i64 {
    let pm = against(m.impact_y, 240, 300).max(1);
    if pm > 1000 { (1000 + (pm - 1000) / 2).min(1750) } else { pm }
}

/// How hard each zone of a weapon bites into armour, bone and shell, per
/// mille of what steel does: by an edge, a point and a blunt face, from
/// what those voxels of it are made of. A blow's force counts that many
/// times against what armour asks of it. 1000 for all else.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Bite {
    n: usize,
    pm: [[i64; 3]; 4],
}

impl Bite {
    /// A head that is all of one material (a flail's).
    pub fn head(m: &ItemMaterial) -> Bite {
        Bite { n: 1, pm: [[sharp_pm(m), sharp_pm(m), blunt_pm(m)]; 4] }
    }

    /// The melee weapon `weapon`'s, from its model.
    pub fn of(weapon: &str, material: &impl Fn(&str) -> Option<ItemMaterial>) -> Bite {
        if lab::ported(weapon).is_none() && !lab::is_lab(weapon) && lab::bench::model_under_test(weapon).is_none() {
            return Bite::default();
        }
        crate::items::model(weapon).map_or_else(Bite::default, |m| Bite::of_model(m, material))
    }

    fn of_model(model: &Model, material: &impl Fn(&str) -> Option<ItemMaterial>) -> Bite {
        let n = model.voxels.iter().filter(|v| v.zone != crate::items::NO_ZONE).map(|v| usize::from(v.zone) + 1).max().unwrap_or(0);
        let mut out = Bite { n, pm: [[1000; 3]; 4] };
        for (z, pm) in out.pm.iter_mut().enumerate().take(n) {
            // what most of the zone's voxels of a purpose are made of
            let most = |purpose: u8| {
                let mut count = [0usize; MATERIALS.len()];
                for v in model.voxels.iter().filter(|v| usize::from(v.zone) == z && v.purpose == purpose) {
                    if let Some(c) = count.get_mut(usize::from(v.material)) {
                        *c += 1;
                    }
                }
                let (i, &c) = count.iter().enumerate().max_by_key(|(i, c)| (**c, std::cmp::Reverse(*i)))?;
                if c == 0 { None } else { material(MATERIALS[i]) }
            };
            let (edge, point, face) = (most(EDGE), most(POINT), most(FACE));
            pm[0] = edge.as_ref().map_or(1000, sharp_pm);
            pm[1] = point.or(edge).or_else(|| face.clone()).as_ref().map_or(1000, sharp_pm);
            pm[2] = face.as_ref().map_or(1000, blunt_pm);
        }
        out
    }

    /// Zone `zone` of the `total` a blow meets with (the hand's and the
    /// grip's come before the weapon's own, `strike::whole`), by `contact`.
    pub fn at(&self, zone: usize, total: usize, contact: Contact) -> i64 {
        let Some(own) = (zone + self.n).checked_sub(total).filter(|z| *z < self.n) else { return 1000 };
        let k = match contact {
            Contact::Edged => 0,
            Contact::Piercing => 1,
            Contact::Blunt => 2,
        };
        self.pm.get(own).map_or(1000, |z| z[k])
    }
}

/// What `body` holds made again of the metal `word` (the ` menu, and the
/// smith): what is in its right hand, else its left. The new one is whole;
/// the old one goes back to its place on the rack, if it has one that is
/// free, and is melted down if not.
pub fn reforge(db: &Db<Arena>, body: BodyId, word: &str) -> Result<(), String> {
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter has a weapon made, not body {body}"));
    }
    let held = db
        .read(|r| -> fold3::Result<_> {
            for hand in [crate::bodies::RIGHT, crate::bodies::LEFT] {
                if let Some(id) = r.holds.get(&(body, hand))?
                    && let Some(row) = r.items.get(&id)?
                    && file(base(&row.weapon)).is_some()
                {
                    return Ok(Some((id, row.weapon)));
                }
            }
            Ok(None)
        })
        .map_err(|e| e.to_string())?;
    let Some((old, was)) = held else { return Err("there is nothing in your hands to make again".into()) };
    let name = named(word, &was)?;
    if split(&name).is_some() || lab::is_lab(&name) {
        lab::seed_one(db, &name)?;
    }
    db.write(|tx| {
        let Some(row) = tx.items.get(&old)? else { return Ok(()) };
        let hands: Vec<u8> = [crate::bodies::LEFT, crate::bodies::RIGHT]
            .into_iter()
            .filter_map(|h| match tx.holds.get(&(body, h)) {
                Ok(Some(i)) if i == old => Some(Ok(h)),
                Ok(_) => None,
                Err(e) => Some(Err(e)),
            })
            .collect::<fold3::Result<_>>()?;
        let Some(&hand) = hands.last() else { return Ok(()) };
        let mut id = crate::items::top_id(&tx.read())?.saturating_add(1);
        while tx.items.get(&id)?.is_some() {
            id = id.saturating_add(1);
        }
        for h in &hands {
            tx.holds.remove(&(body, *h))?;
        }
        let peg = u8::try_from(row.home).ok().map(Place::Rack);
        let mut free = peg.is_some();
        for other in tx.read().items.iter() {
            free &= Some(other?.1.at) != peg;
        }
        if let (Some(peg), true) = (peg, free) {
            tx.items.upsert(old, ItemRow { at: peg, ..row })?;
        } else {
            tx.items.remove(&old)?;
            crate::items::forget(tx, old)?;
        }
        tx.items.upsert(id, ItemRow { weapon: name.clone(), home: -1, at: Place::Held { body, hand } })?;
        for h in &hands {
            tx.holds.upsert((body, *h), id)?;
        }
        crate::items::fresh(tx, id, &name)
    })
    .map_err(|e| format!("it could not be made: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every weapon in every metal builds, weighs what its metal does, and
    /// is one the game can hold; a wooden one has no edge.
    #[test]
    fn every_weapon_is_made_of_every_metal() {
        let bases: Vec<&str> = lab::PORTED.iter().map(|(n, _)| *n).chain(["flail", "chain-morning-star", "lab-falchion"]).filter(|n| *n != "obsidian").collect();
        for of in bases {
            for (word, _) in METALS {
                let name = named(word, of).unwrap();
                if name == of {
                    continue;
                }
                let b = built(&name).unwrap();
                assert!(!b.attacks.is_empty(), "{name}");
                assert_eq!(crate::items::model(&name).unwrap().voxels.len(), crate::items::model(of).unwrap().voxels.len(), "{name}");
                if word == "wooden" {
                    assert!(b.row.zones.iter().all(|z| z.contact != Contact::Edged && z.spikes == 0), "{name}");
                }
            }
        }
        assert_eq!(named("steel", "mithril-katana").unwrap(), "katana");
        assert_eq!(named("iron", "mace").unwrap(), "mace");
        assert!(named("mithril", "obsidian").is_err());
    }

    /// The game's own weapons bite as they did before there were other
    /// metals.
    #[test]
    fn iron_and_steel_bite_alike() {
        let row = |n: &str| crate::arms::seed_item_material(n);
        for (name, _) in lab::PORTED.iter().filter(|(n, _)| *n != "obsidian") {
            let b = Bite::of(name, &row);
            assert!(b.pm.iter().take(b.n).flatten().all(|&p| p == 1000), "{name}: {b:?}");
        }
        assert!(Bite::of("adamantine-pickaxe", &row).at(1, 2, Contact::Piercing) > 2000);
    }

    /// Two hands stay on what the smith hands back, and the old one is back
    /// on its peg.
    #[test]
    fn what_is_held_is_made_again() {
        use crate::bodies::{LEFT, PLAYER, RIGHT};
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        reforge(&db, PLAYER, "mithril").unwrap();
        let held = |h| db.read(|r| -> fold3::Result<_> { Ok(match r.holds.get(&(PLAYER, h))? { Some(i) => r.items.get(&i)?.map(|w| (i, w.weapon)), None => None }) }).unwrap();
        let (id, w) = held(RIGHT).unwrap();
        assert_eq!(w, "mithril-broadsword");
        db.write(|tx| tx.holds.upsert((PLAYER, LEFT), id)).unwrap();
        reforge(&db, PLAYER, "steel").unwrap();
        assert_eq!(held(RIGHT).unwrap().1, "broadsword");
        assert_eq!(held(LEFT), held(RIGHT));
        assert!(db.read(|r| r.items.get(&id)).unwrap().is_none());
    }
}
