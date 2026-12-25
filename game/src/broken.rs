//! Weapon damage, slice 6: a broken-off end taken up and fought with.
//!
//! What breaks off a weapon is debris (`items::DEBRIS`): no weapon. When a
//! body takes it from the floor it is made one, once: a weapon file
//! ([`design`]) is written for it from its own voxels, each as the weapon
//! it came off has it (the shipped or ported design whose voxels lie where
//! its do, of the same material and purpose: their fill and zone), held
//! by its broken end (its lowest [`GRIP_ROWS`] rows, the end nearest the
//! grip it broke from, become its grip: a fragment held like a shiv), and
//! swung by the first template that takes its shape (a dagger's for a short
//! point, else a sword's, ...). It is kept as a design named
//! `broken-<item>-<n>` (in `{data}/broken`, loaded at start), its rows put
//! in the arena (`lab::seed_one`), and the item rewritten as it: its
//! voxels the same, each keeping its marks. Too small to hold (fewer than
//! [`GRIP_ROWS`] + [`MIN_BLADE_ROWS`] rows), it stays debris.

use crate::items::{self, MATERIALS};
use crate::lab::{self, Design, LabVoxel};
use crate::schema::{Arena, BodyId, Contact, ItemVoxel};
use fold3::schema::Db;

/// What a broken-off end's weapon name starts with.
pub const PREFIX: &str = "broken-";
/// The rows held: 80 mm, a one-handed grip.
pub const GRIP_ROWS: i16 = 4;
/// The fewest rows past the grip for it to be a weapon.
pub const MIN_BLADE_ROWS: i16 = 2;
/// The templates tried, in order.
const TEMPLATES: [&str; 4] = ["dagger", "sword", "hafted", "spear"];

/// Whether `weapon` is a broken-off end made a weapon.
pub fn is_broken(weapon: &str) -> bool {
    weapon.starts_with(PREFIX)
}

/// Every design the game ships (ported and lab files), read.
fn sources() -> &'static [Design] {
    static READ: std::sync::OnceLock<Vec<Design>> = std::sync::OnceLock::new();
    READ.get_or_init(|| {
        lab::PORTED
            .iter()
            .map(|(_, t)| *t)
            .chain(lab::FILES.iter().map(|(_, t)| *t))
            .filter_map(|t| lab::parse(t).ok())
            .flat_map(|d| {
                // (and each made of every other metal)
                let forged: Vec<Design> = crate::forge::METALS.iter().filter_map(|(m, _)| crate::forge::design(&format!("{m}-{}", d.name))).collect();
                std::iter::once(d).chain(forged)
            })
            .collect()
    })
}

/// The design (and each of `voxels`' match in it) whose voxels lie where
/// `voxels` do, of the same material and purpose.
fn source_of(voxels: &[ItemVoxel]) -> Option<(&'static Design, Vec<&'static LabVoxel>)> {
    let purpose = |p: u8| match p {
        items::EDGE => 1u8,
        items::POINT => 2,
        items::FACE => 3,
        _ => 0,
    };
    'design: for d in sources() {
        let mut found = Vec::with_capacity(voxels.len());
        for v in voxels {
            let material = MATERIALS.get(usize::from(v.material)).copied().unwrap_or("");
            let m = d.voxels.iter().find(|w| {
                (w.x, w.y, w.z) == (v.x, v.y, v.z)
                    && w.material == material
                    && (w.purpose == purpose(v.purpose) || (w.purpose == 4 && v.purpose == items::PLAIN))
            });
            match m {
                Some(m) => found.push(m),
                None => continue 'design,
            }
        }
        return Some((d, found));
    }
    None
}

fn contact_name(c: Contact) -> &'static str {
    match c {
        Contact::Edged => "edged",
        Contact::Blunt => "blunt",
        Contact::Piercing => "piercing",
    }
}

/// The weapon file for debris `voxels`, named `name`, with template
/// `template` (see the module).
fn text(name: &str, template: &str, d: &Design, voxels: &[ItemVoxel], from: &[&LabVoxel]) -> String {
    let low = voxels.iter().map(|v| v.y).min().unwrap_or(0);
    let mut out = format!(
        "clash-weapon 1\n# Broken off a {}: held by its broken end.\nname {name}\nvoxel_mm {}\ntemplate {template}\n",
        d.name,
        lab::VOXEL_MM
    );
    let mut used: Vec<&str> = from.iter().map(|w| w.material.as_str()).collect();
    used.sort();
    used.dedup();
    for (key, m) in d.materials.iter().filter(|(k, _)| used.contains(&k.as_str())) {
        out.push_str(&format!(
            "material {key} {} {} {} {} {} {} {} {} {} {}\n",
            m.density, m.shear_y, m.shear_f, m.impact_y, m.impact_f, m.absorb_pm, m.keen_pm, m.shatter_pm, m.point_pm, m.spread_pm
        ));
    }
    // the zones its blade keeps, in the design's order
    let blade = |v: &ItemVoxel| v.y >= low + GRIP_ROWS;
    let mut zones: Vec<usize> = voxels
        .iter()
        .zip(from)
        .filter(|(v, _)| blade(v))
        .filter_map(|(_, w)| w.zone)
        .collect();
    zones.sort();
    zones.dedup();
    for &zi in &zones {
        let z = &d.zones[zi];
        let mut line = format!("zone {} {}", z.name, contact_name(z.contact));
        if z.pointed {
            line.push_str(" pointed");
        }
        if z.soft {
            line.push_str(" soft");
        }
        if z.spikes > 0 {
            line.push_str(&format!(" spikes {}", z.spikes));
        }
        line.push_str(&format!(" pierce {} area {}", z.pierce_pm, z.area));
        if let Some(r) = z.reach {
            line.push_str(&format!(" reach {r}"));
        }
        out.push_str(&line);
        out.push('\n');
    }
    for (v, w) in voxels.iter().zip(from) {
        let (purpose, zone) = if blade(v) {
            (lab::PURPOSES[usize::from(w.purpose.min(3))], w.zone.map_or("-".to_string(), |z| d.zones[z].name.clone()))
        } else {
            ("grip", "-".to_string())
        };
        out.push_str(&format!(
            "voxel {} {} {} {} {} {purpose} {zone} {:02x}{:02x}{:02x}\n",
            v.x, v.y, v.z, w.material, w.fill, v.rgb[0], v.rgb[1], v.rgb[2]
        ));
    }
    out
}

/// The weapon file for debris `voxels` as a weapon named `name`, or why
/// it cannot be one.
pub fn design(name: &str, voxels: &[ItemVoxel]) -> Result<String, String> {
    let (Some(low), Some(high)) = (voxels.iter().map(|v| v.y).min(), voxels.iter().map(|v| v.y).max()) else {
        return Err("there is nothing of it".into());
    };
    if high - low + 1 < GRIP_ROWS + MIN_BLADE_ROWS {
        return Err("it is too small to hold".into());
    }
    let (d, from) = source_of(voxels).ok_or("it is not of any weapon the game knows")?;
    let mut why = String::new();
    for template in TEMPLATES {
        let t = text(name, template, d, voxels, &from);
        match lab::parse(&t).and_then(|x| lab::build(&x)) {
            Ok(_) => return Ok(t),
            Err(e) => why = e,
        }
    }
    Err(format!("it cannot be held: {why}"))
}

/// Where broken-off ends made weapons are kept: `{data}/broken`.
pub fn dir() -> std::io::Result<String> {
    let dir = format!("{}/broken", kit::data_dir()?);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Debris lying as piece body `id` made a weapon (see the module), when
/// it is debris (true); nothing for anything else. Two transactions: the design's
/// rows, then the item rewritten.
pub fn arm(db: &Db<Arena>, id: BodyId, now_ms: u64) -> Result<bool, String> {
    let found = db
        .write(|tx| {
            let Some((item, row)) = crate::bodies::item_on_floor(tx, id)? else { return Ok(None) };
            if row.weapon != items::DEBRIS {
                return Ok(None);
            }
            Ok(Some((item, items::voxels_of(&tx.read(), item)?)))
        })
        .map_err(|e| e.to_string())?;
    let Some((item, voxels)) = found else { return Ok(false) };
    let name = format!("{PREFIX}{item}-{now_ms}");
    let t = design(&name, &voxels).map_err(|e| format!("that piece cannot be taken up: {e}"))?;
    // (kept on disk, so it is still a weapon after a restart; not by tests)
    let keep = if cfg!(test) { None } else { dir().ok() };
    lab::remember(&t, keep.as_deref())?;
    lab::seed_one(db, &name)?;
    db.write(|tx| {
        let Some((at, row)) = crate::bodies::item_on_floor(tx, id)? else { return Ok(()) };
        if at != item || row.weapon != items::DEBRIS {
            return Ok(());
        }
        tx.items.upsert(item, crate::schema::ItemRow { weapon: name.clone(), ..row })?;
        items::fresh(tx, item, &name)?;
        // each voxel keeps its marks
        if let Some(m) = items::model(&name) {
            for (i, w) in m.voxels.iter().enumerate() {
                let Some(old) = voxels.iter().find(|v| (v.x, v.y, v.z) == (w.x, w.y, w.z)) else { continue };
                let key = (item, i as u16);
                if let Some(v) = tx.item_voxels.get(&key)? {
                    tx.item_voxels.upsert(key, ItemVoxel { state: old.state, mark: old.mark, rgb: old.rgb, ..v })?;
                }
            }
        }
        Ok(())
    })
    .map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_broadswords_broken_off_half_is_a_weapon_held_by_its_broken_end() {
        let m = items::model("broadsword").unwrap();
        let top = m.voxels.iter().map(|v| v.y).max().unwrap();
        let row = crate::arms::seed_row("broadsword").unwrap();
        let whole = items::whole("broadsword", &row);
        let tip: Vec<ItemVoxel> = whole.iter().filter(|v| v.y > top - 20).cloned().collect();
        let t = design("broken-9-1", &tip).unwrap();
        let b = lab::build(&lab::parse(&t).unwrap()).unwrap();
        // the tip end is a blade still, shorter than the sword's
        assert!(b.row.length_mm < row.length_mm, "{}", b.row.length_mm);
        assert!(b.row.zones.iter().any(|z| z.contact == Contact::Edged));
        // a sliver is not
        let sliver: Vec<ItemVoxel> = whole.iter().filter(|v| v.y > top - 3).cloned().collect();
        assert!(design("broken-9-2", &sliver).is_err());
    }

    #[test]
    fn a_blade_snapped_on_stone_is_taken_up_and_held_by_its_broken_end() {
        use crate::bodies::{self, PLAYER};
        let db = crate::schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        // the broadsword (item 1) met stone hard at its middle, blunt: it snaps
        let m = crate::stone::Meeting {
            body: PLAYER,
            hand: bodies::RIGHT,
            attack: Some("heavy".into()),
            along_pm: 500,
            axis_cos_pm: 0,
            speed_mm_s: 40_000,
            surface: 1,
            block: None,
        };
        let debris = || {
            db.read(|r| {
                let mut out = Vec::new();
                for row in r.items.iter() {
                    let (id, i) = row?;
                    if let crate::schema::Place::Floor(body) = i.at
                        && i.weapon == items::DEBRIS
                    {
                        out.push((body, id, items::voxels_of(r, id)?.len()));
                    }
                }
                Ok::<_, fold3::Error>(out)
            })
            .unwrap()
        };
        for n in 0..20 {
            crate::stone::meet(&db, &m, None, 1000 + 200 * n).unwrap();
            if debris().iter().any(|d| d.2 > 20) {
                break;
            }
        }
        let (body, item, _) = *debris().iter().max_by_key(|d| d.2).expect("it broke");
        assert!(arm(&db, body, 9000).unwrap());
        let weapon = db.read(|r| r.items.get(&item)).unwrap().unwrap().weapon;
        assert!(is_broken(&weapon), "{weapon}");
        assert!(db.read(|r| r.weapons.get(&weapon)).unwrap().is_some());
        // and the player takes it up into the left hand
        crate::rack::swap(&db, PLAYER, crate::rack::Take::Floor(body), Some(bodies::LEFT), 20_000).unwrap();
        assert_eq!(db.read(|r| r.holds.get(&(PLAYER, bodies::LEFT))).unwrap(), Some(item));
    }
}
