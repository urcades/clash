//! The weapon lab, slice 1: weapons whose voxels carry everything
//! (`docs/superpowers/specs/2026-12-07-weapon-lab-design.md`).
//!
//! A lab weapon is one plain-text file (`clash-weapon 1`, see
//! `docs/weapon-format.md`): its template, the full rows of the materials
//! it uses, its hit zones, and its voxels, each with a material, a fill
//! (how many mm of its 20 mm cube across the weapon's flat are material),
//! a purpose and a zone. Nothing derived is in the file. From it this
//! module derives what the game reads for any weapon:
//!
//! - the `weapons` row: the grip, the length, the zones (their extents
//!   from the voxels, their thickness from the fill), and the `parts`,
//!   one uniform rod per run of rows of the same material, fill and width,
//!   so the force model weighs exactly the voxels (20 × 20 × fill mm each
//!   at its material's density) and turns them as rods;
//! - the item model ([`crate::items::Model`]): its voxels, each carrying
//!   its own part;
//! - its attack rows and the rest of its handling (hands, speed, parry,
//!   throw), copied from its template's reference weapon, which the force
//!   model then scales by the weapon's own matter, as for every weapon.
//!
//! Existing weapons are untouched: they keep their parts lists until the
//! port (the design's section 11).

use std::sync::OnceLock;

use crate::items::{EDGE, FACE, MATERIALS, Model, ModelVoxel, NO_ZONE, PLAIN, POINT};
use crate::schema::{Attack, Contact, ItemMaterial, Part, Weapon, Zone};

/// The format's first line.
pub const MAGIC: &str = "clash-weapon";
/// The newest version this reader knows (2: the flail's `part` and
/// `chain` lines; a version 1 file is read as before).
pub const VERSION: i32 = 2;
/// The grain every lab weapon is on (the body's and the items').
pub const VOXEL_MM: i32 = 20;

/// The lab weapons the game ships: `game/models/weapons/`, one file each.
/// (A build step to list the folder is avoided: a file is added here.)
pub const FILES: [(&str, &str); 3] = [
    ("game/models/weapons/lab-falchion.txt", include_str!("../models/weapons/lab-falchion.txt")),
    // (the flail, slice 1: a head on a chain, hung and swung by the browser)
    ("game/models/weapons/flail.txt", include_str!("../models/weapons/flail.txt")),
    ("game/models/weapons/chain-morning-star.txt", include_str!("../models/weapons/chain-morning-star.txt")),
];

/// A hold-and-swing template: the existing weapon whose handling a design
/// borrows (its hands, speed, parry window, throw and attack rows; the
/// force model then scales the attacks by the design's matter).
pub const TEMPLATES: [(&str, &str); 6] = [
    ("sword", "broadsword"),
    ("great-sword", "zweihander"),
    ("hafted", "mace"),
    ("spear", "spear"),
    ("dagger", "dagger"),
    // (the flail, slice 5: one hand; the keyed swings carried out by the
    // haft, a held swing spins the head, no stab (the thrust jabs the
    // haft); its handling the mace's, the head and chain the file's)
    ("flail", "mace"),
];

/// The purposes a lab voxel may have: the items' four, and `grip` (where
/// the hands go; an item voxel of purpose plain in the game).
pub const PURPOSES: [&str; 5] = ["plain", "edge", "point", "face", "grip"];
const GRIP: u8 = 4;
const EDGE_PURPOSE: u8 = 1;
const POINT_PURPOSE: u8 = 2;

/// One hit zone as the file names it: its contact and flags. Its extent
/// and thickness come from its voxels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ZoneSpec {
    pub name: String,
    pub contact: Contact,
    pub pointed: bool,
    pub soft: bool,
    pub spikes: u8,
    pub pierce_pm: i32,
    /// The zone's contact spread figure (`Zone::contact_area`): a tuning
    /// figure, not a geometric area; the contact's usual one unless given.
    pub area: i32,
    /// (Slice 5) How far either side of its line the zone meets (mm, its
    /// `half_thickness_mm`), when given: a tuning figure, as `area` is;
    /// read from the voxels when not.
    pub reach: Option<i32>,
}

/// One voxel as the file gives it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LabVoxel {
    pub x: i16,
    pub y: i16,
    pub z: i16,
    /// A key of the file's materials.
    pub material: String,
    /// mm of the 20 mm cube across the flat (z) that is material, 1..=20.
    pub fill: i32,
    /// An index into [`PURPOSES`].
    pub purpose: u8,
    /// An index into the file's zones, or none.
    pub zone: Option<usize>,
    pub rgb: [u8; 3],
}

/// A weapon file, read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Design {
    pub name: String,
    pub template: String,
    pub materials: Vec<(String, ItemMaterial)>,
    pub zones: Vec<ZoneSpec>,
    pub voxels: Vec<LabVoxel>,
    /// (Version 2, the flail) The voxels of a second rigid part, the head,
    /// hung from the held part by [`Design::chain`]. Empty for a weapon of
    /// one piece.
    pub head: Vec<LabVoxel>,
    pub chain: Option<ChainSpec>,
}

/// (Version 2, the flail: `docs/superpowers/specs/2026-12-08-flail-design.md`)
/// A chain from a point on the held part to a point on the head:
/// `chain <part> <x y z> head <x y z> links N length MM <material> <grams>`,
/// each point a voxel of its part (where the chain is fixed).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChainSpec {
    pub from: [i16; 3],
    pub to: [i16; 3],
    pub links: i32,
    pub length_mm: i32,
    pub material: String,
    /// Each link's weight, grams.
    pub link_g: i32,
}

/// (The flail, slice 1) What the browser needs to hang a head on a chain
/// from a held weapon: the chain's ends (voxel cells, the held part's in
/// the item model's grid, the head's in its own), its links and their
/// weight, and the head's voxels and weight.
#[derive(Clone, Debug)]
pub struct Flail {
    pub chain: ChainSpec,
    pub head: Vec<([i16; 3], [u8; 3])>,
    pub head_g: i64,
    /// (Slice 3) The head as the blow meets with it: a ball about its own
    /// centre (the cell 0 0 0) as far out as its farthest voxel that is
    /// not plain reaches (mm; its spikes too), of the material most of its
    /// weight is, and spiked when any of its voxels is a point.
    pub radius_mm: i32,
    pub material: String,
    pub spiked: bool,
}

/// A design made ready for the game.
#[derive(Clone, Debug)]
pub struct Built {
    pub name: String,
    pub template: String,
    pub row: Weapon,
    pub model: Model,
    /// Its attack rows (the template reference's), by attack name.
    pub attacks: Vec<(String, Attack)>,
    /// Its throw shape (the reference's), if it is thrown.
    pub throw: Option<u8>,
    /// (The flail) its head on its chain, when it has one.
    pub flail: Option<Flail>,
}

/// The usual contact spread figure of each contact, the seed's commonest.
fn usual_area(c: Contact) -> i32 {
    match c {
        Contact::Edged => 45,
        Contact::Blunt | Contact::Piercing => 1900,
    }
}

/// A material's colour when a voxel gives none.
fn usual_rgb(material: &str) -> [u8; 3] {
    match material {
        "steel" => [188, 194, 204],
        "iron" => [96, 100, 108],
        "wood" => [122, 84, 52],
        "leather" => [92, 60, 40],
        "obsidian" => [30, 28, 36],
        "stone" => [128, 124, 118],
        _ => crate::forge::rgb(material).unwrap_or([160, 150, 130]),
    }
}

/// Read a weapon file. Every refusal names its line.
pub fn parse(text: &str) -> Result<Design, String> {
    let mut magic = false;
    let (mut name, mut template, mut voxel_mm) = (None, None, None);
    let mut materials: Vec<(String, ItemMaterial)> = Vec::new();
    let mut zones: Vec<ZoneSpec> = Vec::new();
    let mut voxels: Vec<LabVoxel> = Vec::new();
    let mut head: Vec<LabVoxel> = Vec::new();
    let mut chain: Option<ChainSpec> = None;
    let mut version = 1;
    // (version 2) the parts named so far: voxels go to the head once a
    // second part (`part head`) is named, else to the held part
    let mut parts_named: Vec<String> = Vec::new();
    for (n, line) in text.lines().enumerate() {
        let at = |why: String| format!("line {}: {why}", n + 1);
        let line = line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let w: Vec<&str> = line.split_whitespace().collect();
        let int = |s: &str| s.parse::<i32>().map_err(|_| at(format!("not a whole number: {s}")));
        if !magic {
            match w.as_slice() {
                [m, v] if *m == MAGIC => {
                    version = int(v)?;
                    if !(1..=VERSION).contains(&version) {
                        return Err(at(format!("version {v}; this reader knows 1 to {VERSION}")));
                    }
                    magic = true;
                    continue;
                }
                _ => return Err(at(format!("the first line must be `{MAGIC} {VERSION}`"))),
            }
        }
        match w.as_slice() {
            ["name", n] => name = Some(n.to_string()),
            ["part", p] if version >= 2 => {
                if parts_named.iter().any(|q| q == p) {
                    return Err(at(format!("part {p} given twice")));
                }
                if parts_named.len() == 1 && *p != "head" {
                    return Err(at(format!("the second part is the head: `part head`, not {p}")));
                }
                if parts_named.len() >= 2 {
                    return Err(at("a weapon has at most two parts (the held part and its head)".into()));
                }
                parts_named.push(p.to_string());
            }
            ["chain", from, fx, fy, fz, to, tx, ty, tz, "links", links, "length", length, material, grams] if version >= 2 => {
                let coord = |s: &str| i16::try_from(int(s)?).map_err(|_| at(format!("out of range: {s}")));
                if parts_named.first().map(String::as_str) != Some(*from) || *to != "head" {
                    return Err(at("a chain runs from the held part (the first `part`) to `head`".into()));
                }
                if !materials.iter().any(|(k, _)| k == material) {
                    return Err(at(format!("material {material} has no `material` line above it")));
                }
                let (links, length_mm, link_g) = (int(links)?, int(length)?, int(grams)?);
                if !(1..=24).contains(&links) || !(20..=3000).contains(&length_mm) || !(1..=2000).contains(&link_g) {
                    return Err(at("a chain has 1..=24 links, 20..=3000 mm, 1..=2000 g a link".into()));
                }
                if chain.is_some() {
                    return Err(at("one chain only".into()));
                }
                chain = Some(ChainSpec {
                    from: [coord(fx)?, coord(fy)?, coord(fz)?],
                    to: [coord(tx)?, coord(ty)?, coord(tz)?],
                    links,
                    length_mm,
                    material: material.to_string(),
                    link_g,
                });
            }
            ["template", t] => template = Some(t.to_string()),
            ["voxel_mm", mm] => voxel_mm = Some(int(mm)?),
            ["material", key, nums @ ..] => {
                if nums.len() != 10 {
                    return Err(at(format!(
                        "a material is `material <key> <density> <shear_y> <shear_f> <impact_y> <impact_f> <absorb_pm> <keen_pm> <shatter_pm> <point_pm> <spread_pm>`, got {} numbers",
                        nums.len()
                    )));
                }
                let v: Vec<i32> = nums.iter().map(|s| int(s)).collect::<Result<_, _>>()?;
                if materials.iter().any(|(k, _)| k == key) {
                    return Err(at(format!("material {key} given twice")));
                }
                materials.push((
                    key.to_string(),
                    ItemMaterial {
                        density: v[0],
                        shear_y: v[1],
                        shear_f: v[2],
                        impact_y: v[3],
                        impact_f: v[4],
                        absorb_pm: v[5],
                        keen_pm: v[6],
                        shatter_pm: v[7],
                        point_pm: v[8],
                        spread_pm: v[9],
                    },
                ));
            }
            ["zone", zname, contact, flags @ ..] => {
                if zones.iter().any(|z| z.name == *zname) {
                    return Err(at(format!("zone {zname} given twice")));
                }
                let contact = match *contact {
                    "edged" => Contact::Edged,
                    "blunt" => Contact::Blunt,
                    "piercing" => Contact::Piercing,
                    c => return Err(at(format!("a zone's contact is edged, blunt or piercing, not {c}"))),
                };
                let mut z = ZoneSpec {
                    name: zname.to_string(),
                    contact,
                    pointed: false,
                    soft: false,
                    spikes: 0,
                    pierce_pm: 1000,
                    area: usual_area(contact),
                    reach: None,
                };
                let mut f = flags.iter();
                while let Some(flag) = f.next() {
                    let mut num = |what: &str| -> Result<i32, String> {
                        let s = f.next().ok_or_else(|| at(format!("{what} wants a number after it")))?;
                        int(s)
                    };
                    match *flag {
                        "pointed" => z.pointed = true,
                        "soft" => z.soft = true,
                        "spikes" => {
                            z.spikes = u8::try_from(num("spikes")?).map_err(|_| at("spikes is 0..255".into()))?
                        }
                        "pierce" => z.pierce_pm = num("pierce")?,
                        "area" => z.area = num("area")?,
                        "reach" => {
                            let n = num("reach")?;
                            if !(1..=200).contains(&n) {
                                return Err(at("reach is 1..=200 mm".into()));
                            }
                            z.reach = Some(n);
                        }
                        other => return Err(at(format!("no such zone flag: {other}"))),
                    }
                }
                zones.push(z);
            }
            ["voxel", x, y, z, material, fill, purpose, zone, rest @ ..] => {
                let coord = |s: &str| i16::try_from(int(s)?).map_err(|_| at(format!("out of range: {s}")));
                if !materials.iter().any(|(k, _)| k == material) {
                    return Err(at(format!("material {material} has no `material` line above it")));
                }
                let fill = int(fill)?;
                if !(1..=VOXEL_MM).contains(&fill) {
                    return Err(at(format!("a fill is 1..={VOXEL_MM} mm, not {fill}")));
                }
                let purpose = PURPOSES
                    .iter()
                    .position(|p| p == purpose)
                    .ok_or_else(|| at(format!("no such purpose: {purpose} (one of {})", PURPOSES.join(", "))))?
                    as u8;
                let zone = match *zone {
                    "-" => None,
                    zn => Some(
                        zones
                            .iter()
                            .position(|z| z.name == zn)
                            .ok_or_else(|| at(format!("zone {zn} has no `zone` line above it")))?,
                    ),
                };
                let rgb = match rest {
                    [] | ["-"] => usual_rgb(material),
                    [hex] => {
                        let v = u32::from_str_radix(hex, 16)
                            .ok()
                            .filter(|_| hex.len() == 6)
                            .ok_or_else(|| at(format!("not a colour: {hex}")))?;
                        [(v >> 16) as u8, (v >> 8) as u8, v as u8]
                    }
                    _ => return Err(at(format!("not understood: {line}"))),
                };
                let v = LabVoxel {
                    x: coord(x)?,
                    y: coord(y)?,
                    z: coord(z)?,
                    material: material.to_string(),
                    fill,
                    purpose,
                    zone,
                    rgb,
                };
                let into = if parts_named.len() == 2 { &mut head } else { &mut voxels };
                if into.iter().any(|o| (o.x, o.y, o.z) == (v.x, v.y, v.z)) {
                    return Err(at(format!("a second voxel at {x} {y} {z}")));
                }
                into.push(v);
            }
            _ => return Err(at(format!("not understood: {line}"))),
        }
    }
    if !magic {
        return Err(format!("empty: the first line must be `{MAGIC} {VERSION}`"));
    }
    let name = name.ok_or("no `name` line")?;
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(format!("a name is letters, digits and `-`, not {name:?}"));
    }
    let template = template.ok_or("no `template` line")?;
    match voxel_mm {
        Some(VOXEL_MM) => {}
        Some(mm) => return Err(format!("voxel_mm is {mm}; this game's grain is {VOXEL_MM}")),
        None => return Err("no `voxel_mm` line".into()),
    }
    match (&chain, head.is_empty()) {
        (Some(_), true) => return Err("a chain with no head: give the head's voxels after `part head`".into()),
        (None, false) => return Err("a head with no chain: give a `chain` line".into()),
        _ => {}
    }
    if let Some(c) = &chain {
        if !voxels.iter().any(|v| [v.x, v.y, v.z] == c.from) {
            return Err(format!("the chain's start {:?} is not a voxel of the held part", c.from));
        }
        if !head.iter().any(|v| [v.x, v.y, v.z] == c.to) {
            return Err(format!("the chain's end {:?} is not a voxel of the head", c.to));
        }
    }
    Ok(Design {
        name,
        template,
        materials,
        zones,
        voxels,
        head,
        chain,
    })
}

/// The template's reference weapon.
pub fn reference(template: &str) -> Option<&'static str> {
    TEMPLATES.iter().find(|(t, _)| *t == template).map(|(_, r)| *r)
}

/// Make a design ready for the game, or say why it cannot be.
///
/// - The base (where the business end starts, mm 0) is the low edge of
///   the lowest row holding a zoned voxel; every grip voxel lies behind
///   it, and the grip runs from the lowest grip row's low edge to the base.
/// - Each zone runs from its own lowest row to the next zone's lowest row
///   (the first from the base, the last to the length): zones follow one
///   another along the weapon, as every weapon's do; a voxel in front of
///   the base is in the zone of its row. A row holding voxels painted with
///   two zones, or zones out of order, is refused.
/// - The length is the far edge of the farthest row. Every voxel must be
///   joined to a grip voxel (touching face, edge or corner).
/// - A zone's half thickness is half the thickness across the flat of what
///   meets first (an edged zone's edge voxels, a piercing zone's point
///   voxels, when it has them; else all its voxels): their greatest fill
///   when one voxel thick, else their whole extent across; rounded up.
pub fn build(d: &Design) -> Result<Built, String> {
    build_held(d, None)
}

/// [`build`] with its hands, speed and parry window given (hands, speed
/// per mille, parry ms) instead of its template's: a ported weapon of the
/// game's own, built while the game's rows are being made.
pub(crate) fn build_held(d: &Design, held: Option<(u8, i32, i32)>) -> Result<Built, String> {
    let reference =
        reference(&d.template).ok_or_else(|| format!("no template {:?} (one of {})", d.template, template_names()))?;
    for (key, m) in &d.materials {
        let Some(at) = MATERIALS.iter().position(|k| k == key) else {
            return Err(format!(
                "material {key} is not one of this game's ({}); new materials are not taken yet",
                MATERIALS.join(", ")
            ));
        };
        let game = crate::arms::seed_item_material(MATERIALS[at]).expect("every items::MATERIALS key has a row");
        if game != *m {
            return Err(format!("material {key}'s numbers differ from this game's: {game:?}"));
        }
    }
    if d.voxels.is_empty() {
        return Err("no voxels".into());
    }
    if d.zones.is_empty() {
        return Err("no zones: a weapon needs at least one hit zone".into());
    }
    let grips: Vec<&LabVoxel> = d.voxels.iter().filter(|v| v.purpose == GRIP).collect();
    if grips.is_empty() {
        return Err("no grip voxels: mark where the hands go with purpose `grip`".into());
    }
    // each zone's rows
    let mut first_row: Vec<Option<i16>> = vec![None; d.zones.len()];
    let mut row_zone: std::collections::BTreeMap<i16, usize> = std::collections::BTreeMap::new();
    for v in &d.voxels {
        let Some(z) = v.zone else { continue };
        if v.purpose == GRIP {
            return Err(format!("the grip voxel at {} {} {} is painted with zone {}", v.x, v.y, v.z, d.zones[z].name));
        }
        if let Some(&o) = row_zone.get(&v.y)
            && o != z
        {
            return Err(format!("row {} holds both zone {} and zone {}", v.y, d.zones[o].name, d.zones[z].name));
        }
        row_zone.insert(v.y, z);
        first_row[z] = Some(first_row[z].map_or(v.y, |r: i16| r.min(v.y)));
    }
    for (z, r) in first_row.iter().enumerate() {
        if r.is_none() {
            return Err(format!("zone {} has no voxels", d.zones[z].name));
        }
    }
    let starts: Vec<i16> = first_row.iter().map(|r| r.unwrap()).collect();
    if starts.windows(2).any(|w| w[0] >= w[1]) {
        return Err("zones must be listed from the grip outward, each starting past the last".into());
    }
    // every zoned row lies within its own zone's span
    for (&y, &z) in &row_zone {
        let after = starts.get(z + 1).copied().unwrap_or(i16::MAX);
        if y < starts[z] || y >= after {
            return Err(format!("row {y} is painted zone {} but lies in another zone's span", d.zones[z].name));
        }
    }
    let base_row = starts[0];
    let base_grid = i32::from(base_row) * VOXEL_MM;
    let top_row = d.voxels.iter().map(|v| v.y).max().unwrap();
    let length_mm = (i32::from(top_row) + 1) * VOXEL_MM - base_grid;
    let low_grip = grips.iter().map(|v| v.y).min().unwrap();
    if let Some(g) = grips.iter().find(|v| v.y >= base_row) {
        return Err(format!("the grip voxel at {} {} {} is not behind the first zone", g.x, g.y, g.z));
    }
    let grip_mm = base_grid - i32::from(low_grip) * VOXEL_MM;
    joined(d)?;
    let row_mm = |y: i16| i32::from(y) * VOXEL_MM - base_grid; // a row's low edge from the base
    let zone_of_row = |y: i16| -> u8 {
        if y < base_row {
            return NO_ZONE;
        }
        let z = starts.iter().rposition(|&s| s <= y).unwrap_or(0);
        z as u8
    };
    // the zones
    let mut zones = Vec::with_capacity(d.zones.len());
    for (z, spec) in d.zones.iter().enumerate() {
        let from_mm = row_mm(starts[z]);
        let to_mm = starts.get(z + 1).map_or(length_mm, |&s| row_mm(s));
        let all: Vec<&LabVoxel> =
            d.voxels.iter().filter(|v| v.y >= base_row && usize::from(zone_of_row(v.y)) == z).collect();
        // what meets first: an edged zone's edge voxels, a piercing zone's
        // point voxels, when it has them (an axe's thin bit, not its haft)
        let meets = match spec.contact {
            Contact::Edged => Some(EDGE_PURPOSE),
            Contact::Piercing => Some(POINT_PURPOSE),
            Contact::Blunt => None,
        };
        let mine: Vec<&LabVoxel> = match meets {
            Some(p) if all.iter().any(|v| v.purpose == p) => all.iter().copied().filter(|v| v.purpose == p).collect(),
            _ => all,
        };
        // (slice 5) each (x, y) column of those voxels: its thickness
        // across the flat (one voxel: its fill; more: their whole extent
        // across, in voxels); an edge or a point the middle such column (the
        // edge's usual thickness, a stray thicker voxel aside), a blunt
        // zone its thickest of its main material (the head's breadth)
        // (a blunt zone by its main material alone, the one most of its
        // voxels in line with the grip are: a haft read by its wood, not by
        // the steel of a head drawn beside or over it)
        let mut by_material: std::collections::BTreeMap<&str, usize> = std::collections::BTreeMap::new();
        let on_axis = |v: &LabVoxel| d.voxels.iter().any(|g| g.purpose == GRIP && g.x == v.x);
        let axial = if mine.iter().any(|v| on_axis(v)) { mine.iter().copied().filter(|v| on_axis(v)).collect() } else { mine.clone() };
        for v in &axial {
            *by_material.entry(v.material.as_str()).or_default() += 1;
        }
        let main = by_material.iter().max_by_key(|(m, n)| (**n, std::cmp::Reverse(**m))).map(|(m, _)| *m).unwrap_or("");
        let mut columns: std::collections::BTreeMap<(i16, i16), Vec<&LabVoxel>> = std::collections::BTreeMap::new();
        for v in mine.iter().filter(|v| meets.is_some() || v.material == main) {
            columns.entry((v.x, v.y)).or_default().push(v);
        }
        let mut across: Vec<i32> = columns
            .values()
            .map(|c| {
                let (lo, hi) = (c.iter().map(|v| v.z).min().unwrap_or(0), c.iter().map(|v| v.z).max().unwrap_or(0));
                if c.len() == 1 { c[0].fill } else { (i32::from(hi - lo) + 1) * VOXEL_MM }
            })
            .collect();
        across.sort_unstable();
        let sharp = meets.is_some_and(|p| mine.iter().all(|v| v.purpose == p));
        let thick = if across.is_empty() {
            VOXEL_MM
        } else if sharp {
            across[across.len() / 2]
        } else {
            across[across.len() - 1]
        };
        zones.push(Zone {
            from_mm,
            to_mm,
            contact: spec.contact,
            half_thickness_mm: spec.reach.unwrap_or((thick + 1) / 2),
            contact_area: spec.area,
            pointed: spec.pointed,
            soft: spec.soft,
            spikes: spec.spikes,
            pierce_pm: spec.pierce_pm,
        });
    }
    // the parts: per row, the voxels of each (material, fill) a rod of
    // their joint width; runs of equal rows along the weapon merged
    let mut rows: std::collections::BTreeMap<(String, i32), std::collections::BTreeMap<i16, i32>> =
        std::collections::BTreeMap::new();
    for v in &d.voxels {
        *rows.entry((v.material.clone(), v.fill)).or_default().entry(v.y).or_insert(0) += 1;
    }
    let mut parts: Vec<Part> = Vec::new();
    // (material, fill, y) → part index
    let mut part_of: std::collections::BTreeMap<(String, i32, i16), u8> = std::collections::BTreeMap::new();
    for ((material, fill), by_row) in &rows {
        let mut run: Option<(i16, i16, i32)> = None; // (first y, last y, count)
        let close = |run: (i16, i16, i32), parts: &mut Vec<Part>, part_of: &mut std::collections::BTreeMap<(String, i32, i16), u8>| -> Result<(), String> {
            let i = u8::try_from(parts.len()).map_err(|_| "more than 256 parts: too many distinct rows".to_string())?;
            parts.push(Part {
                name: format!("{material}-{fill}mm-{}", run.0),
                from_mm: row_mm(run.0),
                to_mm: row_mm(run.1) + VOXEL_MM,
                width_mm: run.2 * VOXEL_MM,
                thickness_mm: *fill,
                material: material.clone(),
            });
            for y in run.0..=run.1 {
                part_of.insert((material.clone(), *fill, y), i);
            }
            Ok(())
        };
        for (&y, &count) in by_row {
            run = match run {
                Some((a, b, c)) if b + 1 == y && c == count => Some((a, y, c)),
                Some(r) => {
                    close(r, &mut parts, &mut part_of)?;
                    Some((y, y, count))
                }
                None => Some((y, y, count)),
            };
        }
        if let Some(r) = run {
            close(r, &mut parts, &mut part_of)?;
        }
    }
    let (hands, speed_pm, parry_ms) = match held {
        Some(h) => h,
        None => {
            let t = crate::arms::seed_row(reference).ok_or_else(|| format!("no seed row {reference}"))?;
            (t.hands, t.speed_pm, t.parry_ms)
        }
    };
    let row = Weapon { grip_mm, length_mm, hands, speed_pm, zones, parts, plate: None, parry_ms };
    held_by_template(&d.template, &row)?;
    // (the flail, slice 5: a head on a chain is a flail, and a flail has one)
    match (d.template == "flail", d.chain.is_some()) {
        (true, false) => {
            return Err("the flail template hangs a head on a chain: a `clash-weapon 2` file with `part head`, its voxels and a `chain` line".into());
        }
        (false, true) => return Err(format!("a head on a chain is a flail: use the flail template, not {}", d.template)),
        _ => {}
    }
    let model = Model {
        weapon: d.name.clone(),
        centre0_mm: VOXEL_MM / 2 - base_grid,
        voxels: d
            .voxels
            .iter()
            .map(|v| ModelVoxel {
                x: v.x,
                y: v.y,
                z: v.z,
                material: MATERIALS.iter().position(|k| *k == v.material).unwrap() as u8,
                purpose: match v.purpose {
                    1 => EDGE,
                    2 => POINT,
                    3 => FACE,
                    _ => PLAIN,
                },
                zone: zone_of_row(v.y),
                part: part_of.get(&(v.material.clone(), v.fill, v.y)).copied(),
                rgb: v.rgb,
            })
            .collect(),
    };
    Ok(Built {
        name: d.name.clone(),
        template: d.template.clone(),
        row,
        model,
        attacks: crate::arms::seed_attacks_of(reference),
        throw: crate::arms::THROWS.iter().find(|(w, _)| *w == reference).map(|(_, s)| *s),
        flail: d.chain.as_ref().map(|c| Flail {
            chain: c.clone(),
            head: d.head.iter().map(|v| ([v.x, v.y, v.z], v.rgb)).collect(),
            head_g: d
                .head
                .iter()
                .map(|v| {
                    let density = d.materials.iter().find(|(k, _)| *k == v.material).map_or(0, |(_, m)| m.density);
                    i64::from(VOXEL_MM * VOXEL_MM * v.fill) * i64::from(density) / 1_000_000
                })
                .sum(),
            radius_mm: head_radius_mm(&d.head),
            material: head_material(&d.head, &d.materials),
            spiked: d.head.iter().any(|v| v.purpose == POINT_PURPOSE),
        }),
    })
}

/// (The flail, slice 3) How far a head's voxels reach from its centre
/// (the cell 0 0 0's centre), mm: its farthest voxel's centre that is not
/// plain (the chain's eye is plain) and half a voxel more; at least half a
/// voxel.
fn head_radius_mm(head: &[LabVoxel]) -> i32 {
    let half = f64::from(VOXEL_MM) / 2.0;
    let far = head
        .iter()
        .filter(|v| v.purpose != 0)
        .map(|v| (f64::from(v.x).powi(2) + f64::from(v.y).powi(2) + f64::from(v.z).powi(2)).sqrt() * f64::from(VOXEL_MM))
        .fold(0.0, f64::max);
    (far + half).round() as i32
}

/// (The flail, slice 3) The material most of a head's weight is.
fn head_material(head: &[LabVoxel], materials: &[(String, ItemMaterial)]) -> String {
    let mut by: Vec<(String, i64)> = Vec::new();
    for v in head {
        let density = materials.iter().find(|(k, _)| *k == v.material).map_or(0, |(_, m)| m.density);
        let g = i64::from(v.fill) * i64::from(density);
        match by.iter_mut().find(|(k, _)| *k == v.material) {
            Some((_, w)) => *w += g,
            None => by.push((v.material.clone(), g)),
        }
    }
    by.into_iter().max_by_key(|(_, g)| *g).map(|(k, _)| k).unwrap_or_default()
}

/// The shortest grip one hand holds, mm (the seed's shortest is the
/// dagger's 100).
pub const ONE_HAND_GRIP_MM: i32 = 80;
/// The shortest grip two hands hold, mm (the seed's shortest two-handed
/// grips are the sledgehammer's and the pickaxe's 150).
pub const TWO_HAND_GRIP_MM: i32 = 140;

/// Slice 3: refused unless the template can hold the design and will swing
/// it as it says. The game reads how a weapon is swung from its shape (the
/// force model's family, the page's swing style), so a template whose shape
/// the game would read as another's is refused, with what to change:
///
/// - `spear`: a spear's point (`Weapon::is_spear_point`: it thrusts);
/// - `dagger`: a short point (`Weapon::is_short_point`: it stabs);
/// - `hafted`: a blunt first zone and a head beyond it (a pick head too);
/// - `sword`, `great-sword`: neither of those shapes (a blade);
///
/// and the grip long enough for its hands: [`ONE_HAND_GRIP_MM`], or
/// [`TWO_HAND_GRIP_MM`] for a two-handed template.
pub fn held_by_template(template: &str, row: &Weapon) -> Result<(), String> {
    let (grip_mm, length_mm, hands) = (row.grip_mm, row.length_mm, row.hands);
    let stabs = row.is_short_point();
    let thrusts = row.is_spear_point();
    let hafted = !stabs && !thrusts && row.zones.len() > 1 && row.zones[0].contact == Contact::Blunt;
    let short = crate::schema::SHORT_MM;
    match template {
        "spear" if !thrusts => {
            return Err(format!(
                "the spear template thrusts: its last zone must be `piercing pointed` (a spearhead; with no spikes, which make a pick), the weapon {short} mm or longer"
            ));
        }
        "dagger" if !stabs => {
            return Err(format!(
                "the dagger template stabs: one `pointed` zone, edged or piercing, shorter than {short} mm (this is {length_mm} mm, {} zones)",
                row.zones.len()
            ));
        }
        "hafted" if !hafted => {
            return Err("the hafted template swings a head on a haft: a `blunt` first zone (the haft), then the head's zone, and no spearhead".into());
        }
        "flail" if !hafted => {
            return Err("the flail template's held part is a haft: a `blunt` first zone (the haft), then the cap the chain hangs from, and no spearhead".into());
        }
        "sword" | "great-sword" if thrusts => {
            return Err(format!("a {template} does not thrust: its last zone is a spearhead; use the spear template, or make it edged"));
        }
        "sword" | "great-sword" if stabs => {
            return Err(format!("this shape is a dagger's (one pointed zone under {short} mm): use the dagger template, or make it longer"));
        }
        "sword" | "great-sword" if hafted => {
            return Err(format!("a blunt first zone and a head make a hafted weapon: use the hafted template, or make the {template}'s first zone edged"));
        }
        _ => {}
    }
    let need = if hands >= 2 { TWO_HAND_GRIP_MM } else { ONE_HAND_GRIP_MM };
    if grip_mm < need {
        return Err(format!(
            "the grip is {grip_mm} mm; {} hold{} at least {need} mm ({} grip voxels in a row)",
            if hands >= 2 { "two hands" } else { "one hand" },
            if hands >= 2 { "" } else { "s" },
            (need + VOXEL_MM - 1) / VOXEL_MM
        ));
    }
    Ok(())
}

/// Slice 3: what about a design that builds may not be what was meant,
/// said without refusing it.
pub fn warnings(d: &Design, b: &Built, weight_g: i64, reference_g: i64) -> Vec<String> {
    let mut out = Vec::new();
    for (i, spec) in d.zones.iter().enumerate() {
        let mine = || b.model.voxels.iter().filter(|v| usize::from(v.zone) == i);
        if spec.contact == Contact::Edged && !mine().any(|v| v.purpose == EDGE) {
            out.push(format!("zone {} is edged but has no `edge` voxels: nothing on it is sharp to wear down (give it edges)", spec.name));
        }
        if spec.pointed && !mine().any(|v| v.purpose == POINT) {
            out.push(format!("zone {} is pointed but has no `point` voxel: its point cannot be lost (mark its tip)", spec.name));
        }
        if spec.contact == Contact::Blunt && b.row.zones.get(i).is_some_and(|z| z.to_mm == b.row.length_mm) && b.row.zones.len() > 1 && !mine().any(|v| v.purpose == FACE) {
            out.push(format!("zone {} is a blunt head with no `face` voxels: mark where it strikes", spec.name));
        }
    }
    if reference_g > 0 {
        let reference = reference(&b.template).unwrap_or("");
        if weight_g * 2 > reference_g * 5 {
            out.push(format!("{:.1} kg is over two and a half times the {reference} it moves like ({:.1} kg): it will be very slow", weight_g as f64 / 1000.0, reference_g as f64 / 1000.0));
        } else if weight_g * 5 < reference_g * 2 {
            out.push(format!("{:.1} kg is under two fifths of the {reference} it moves like ({:.1} kg): it will hit lightly", weight_g as f64 / 1000.0, reference_g as f64 / 1000.0));
        }
    }
    match d.template.as_str() {
        "sword" if b.row.length_mm > 1100 => out.push(format!("{} mm is long for one hand: the great-sword template may suit it", b.row.length_mm)),
        "great-sword" if b.row.length_mm < 700 => out.push(format!("{} mm is short for two hands: the sword template may suit it", b.row.length_mm)),
        _ => {}
    }
    out
}

/// Refused unless every voxel is joined to a grip voxel, through voxels
/// that touch face, edge or corner.
fn joined(d: &Design) -> Result<(), String> {
    let at: std::collections::BTreeSet<(i16, i16, i16)> = d.voxels.iter().map(|v| (v.x, v.y, v.z)).collect();
    let mut seen = std::collections::BTreeSet::new();
    let mut todo: Vec<(i16, i16, i16)> =
        d.voxels.iter().filter(|v| v.purpose == GRIP).map(|v| (v.x, v.y, v.z)).collect();
    while let Some(p) = todo.pop() {
        if !seen.insert(p) {
            continue;
        }
        let (x, y, z) = p;
        // face, edge or corner: a curved blade or a spike drawn on the
        // grid touches its neighbour along a diagonal
        for dx in -1..=1i16 {
            for dy in -1..=1i16 {
                for dz in -1..=1i16 {
                    let q = (x + dx, y + dy, z + dz);
                    if at.contains(&q) && !seen.contains(&q) {
                        todo.push(q);
                    }
                }
            }
        }
    }
    match d.voxels.iter().find(|v| !seen.contains(&(v.x, v.y, v.z))) {
        Some(v) => Err(format!("the voxel at {} {} {} is not joined to the grip", v.x, v.y, v.z)),
        None => Ok(()),
    }
}

fn template_names() -> String {
    TEMPLATES.iter().map(|(t, _)| *t).collect::<Vec<_>>().join(", ")
}

/// (Slice 5, the port) The game's own melee weapons, each its own weapon
/// file: their rows' parts, zones, grip and length are their voxels'
/// (`arms` gives each its hands and speed), their models the files'.
pub const PORTED: [(&str, &str); 20] = [
    ("axe", include_str!("../models/weapons/axe.txt")),
    ("broadsword", include_str!("../models/weapons/broadsword.txt")),
    ("colossal-sword", include_str!("../models/weapons/colossal-sword.txt")),
    ("dagger", include_str!("../models/weapons/dagger.txt")),
    ("epee", include_str!("../models/weapons/epee.txt")),
    ("executioners-sword", include_str!("../models/weapons/executioners-sword.txt")),
    ("falchion", include_str!("../models/weapons/falchion.txt")),
    ("glaive", include_str!("../models/weapons/glaive.txt")),
    ("ice-pick", include_str!("../models/weapons/ice-pick.txt")),
    ("katana", include_str!("../models/weapons/katana.txt")),
    ("mace", include_str!("../models/weapons/mace.txt")),
    ("machete", include_str!("../models/weapons/machete.txt")),
    ("morning-star", include_str!("../models/weapons/morning-star.txt")),
    ("obsidian", include_str!("../models/weapons/obsidian.txt")),
    ("pickaxe", include_str!("../models/weapons/pickaxe.txt")),
    ("rapier", include_str!("../models/weapons/rapier.txt")),
    ("scimitar", include_str!("../models/weapons/scimitar.txt")),
    ("sledgehammer", include_str!("../models/weapons/sledgehammer.txt")),
    ("spear", include_str!("../models/weapons/spear.txt")),
    ("zweihander", include_str!("../models/weapons/zweihander.txt")),
];

/// The hands each template's weapon is held in (its reference's), for
/// the port's shape rules: the port builds before the game's rows exist.
const TEMPLATE_HANDS: [(&str, u8); 6] =
    [("sword", 1), ("great-sword", 2), ("hafted", 1), ("spear", 2), ("dagger", 1), ("flail", 1)];

/// A ported weapon, built (parsed once; a file that does not build is a
/// build mistake, and panics with its name).
pub fn ported(weapon: &str) -> Option<&'static Built> {
    static BUILT: OnceLock<Vec<Built>> = OnceLock::new();
    BUILT
        .get_or_init(|| {
            PORTED
                .iter()
                .map(|(name, text)| {
                    let d = parse(text).unwrap_or_else(|e| panic!("{name}.txt: {e}"));
                    assert_eq!(&d.name, name, "{name}.txt names another weapon");
                    let hands = TEMPLATE_HANDS.iter().find(|(t, _)| *t == d.template).map_or(1, |(_, h)| *h);
                    build_held(&d, Some((hands, 1000, 0))).unwrap_or_else(|e| panic!("{name}.txt: {e}"))
                })
                .collect()
        })
        .iter()
        .find(|b| b.name == weapon)
}

/// The shipped lab weapons, read and built once (a file that fails is a
/// build mistake, and panics with its name and reason).
pub fn shipped() -> &'static [Built] {
    static BUILT: OnceLock<Vec<Built>> = OnceLock::new();
    BUILT.get_or_init(|| {
        let mut out: Vec<Built> = Vec::new();
        for (path, text) in FILES {
            let b = parse(text).and_then(|d| build(&d)).unwrap_or_else(|e| panic!("{path}: {e}"));
            assert!(
                crate::arms::seed_row(&b.name).is_none() && out.iter().all(|o| o.name != b.name),
                "{path}: the name {} is taken",
                b.name
            );
            out.push(b);
        }
        out
    })
}

/// Write the shipped lab weapons' rows (weapon, attacks, throw) over
/// whatever is there: their files are the truth. Kept apart from
/// [`crate::arms::seed`], whose rows are the old weapons' and whose tests
/// count them; the arena opener calls both.
pub fn seed(db: &fold3::schema::Db<crate::schema::Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        for b in shipped() {
            write_rows(tx, b)?;
        }
        Ok(())
    })?;
    // (slice 2: and every saved design, its stale items taken out)
    let mut names: Vec<String> = saved().read().map(|s| s.keys().cloned().collect()).unwrap_or_default();
    // (and every weapon of another metal this arena has had made)
    names.extend(db.read(|r| {
        r.weapons.iter().map(|w| w.map(|(n, _)| n)).filter(|n| !matches!(n, Ok(n) if crate::forge::split(n).is_none())).collect::<fold3::Result<Vec<_>>>()
    })?);
    for n in names {
        if let Err(e) = seed_one(db, &n) {
            eprintln!("lab design {n}: {e}");
        }
    }
    Ok(())
}

/// A lab weapon's template (shipped or saved), or `None` when `weapon` is
/// not one.
pub fn template_of(weapon: &str) -> Option<String> {
    if let Some(b) = shipped().iter().find(|b| b.name == weapon) {
        return Some(b.template.clone());
    }
    if let Some(b) = crate::forge::built(weapon) {
        return Some(b.template.clone());
    }
    saved().read().ok()?.get(weapon).map(|s| s.built.template.clone())
}

/// A lab weapon's template reference weapon.
pub fn reference_of(weapon: &str) -> Option<&'static str> {
    template_of(weapon).and_then(|t| reference(&t))
}

/// (The flail) A lab weapon's head and chain, when it has them (the
/// design on the test bench first, slice 5).
pub fn flail_of(weapon: &str) -> Option<Flail> {
    if let Some(f) = bench::flail_under_test(weapon) {
        return Some(f);
    }
    if let Some(b) = shipped().iter().find(|b| b.name == weapon) {
        return b.flail.clone();
    }
    if let Some(b) = crate::forge::built(weapon) {
        return b.flail.clone();
    }
    saved().read().ok()?.get(weapon).and_then(|s| s.built.flail.clone())
}

/// Whether `weapon` is a lab weapon (shipped or saved).
pub fn is_lab(weapon: &str) -> bool {
    template_of(weapon).is_some()
}

// ---------------------------------------------------------------------
// Slice 2: designs saved from the lab page, the readout, and existing
// weapons opened as a starting point.

/// A design saved from the lab: its file text and what it builds to, its
/// model kept for the life of the server (each save leaks one; a debug
/// tool's few).
pub struct Saved {
    pub text: String,
    pub built: Built,
    pub model: &'static Model,
}

/// The saved designs, by name.
pub fn saved() -> &'static std::sync::RwLock<std::collections::BTreeMap<String, Saved>> {
    static SAVED: OnceLock<std::sync::RwLock<std::collections::BTreeMap<String, Saved>>> = OnceLock::new();
    SAVED.get_or_init(Default::default)
}

/// A saved design's model (the items' lookup for a weapon the seed file
/// has no model for).
pub fn saved_model(weapon: &str) -> Option<&'static Model> {
    saved().read().ok()?.get(weapon).map(|s| s.model)
}

/// Where saved designs are kept: `{data}/lab/<name>.txt`.
pub fn designs_dir() -> std::io::Result<String> {
    let dir = format!("{}/lab", kit::data_dir()?);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// A design ready to be saved: read, built, and its name free (not an
/// existing weapon's, not a shipped lab weapon's).
pub fn check(text: &str) -> Result<Built, String> {
    let b = parse(text).and_then(|d| build(&d))?;
    if crate::arms::seed_row(&b.name).is_some() || shipped().iter().any(|s| s.name == b.name) || crate::forge::split(&b.name).is_some() {
        return Err(format!("the name {} is taken by a weapon of the game: give the design its own", b.name));
    }
    Ok(b)
}

/// Keep `text` as a saved design (in memory; and in `dir` when given).
pub fn remember(text: &str, dir: Option<&str>) -> Result<Built, String> {
    let built = check(text)?;
    if let Some(dir) = dir {
        std::fs::write(format!("{dir}/{}.txt", built.name), text).map_err(|e| format!("could not save: {e}"))?;
    }
    let model: &'static Model = Box::leak(Box::new(built.model.clone()));
    saved()
        .write()
        .map_err(|_| "the saved designs are poisoned".to_string())?
        .insert(built.name.clone(), Saved { text: text.to_string(), built: built.clone(), model });
    Ok(built)
}

/// Load every saved design from `dir` (a file that no longer builds is
/// skipped and said).
pub fn load_saved(dir: &str) -> Vec<String> {
    let mut said = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else { return said };
    let mut paths: Vec<_> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
    paths.sort();
    for p in paths {
        if p.extension().is_none_or(|x| x != "txt") {
            continue;
        }
        let text = std::fs::read_to_string(&p).unwrap_or_default();
        if let Err(e) = remember(&text, None) {
            said.push(format!("{}: {e}", p.display()));
        }
    }
    said
}

/// The rows a lab weapon `b` puts in an arena: its weapon row, attack rows
/// and throw.
pub(crate) fn write_rows(tx: &mut crate::schema::ArenaWrite<'_>, b: &Built) -> fold3::Result<()> {
    tx.weapons.upsert(b.name.clone(), b.row.clone())?;
    for (attack, a) in &b.attacks {
        tx.attacks.upsert((b.name.clone(), attack.clone()), a.clone())?;
    }
    if let Some(shape) = b.throw {
        let like = crate::forge::split(&b.name).map(|(.., of)| of).filter(|of| crate::arms::seed_row(of).is_some());
        let blow_pm = crate::arms::throw_blow_pm(like.or(reference(&b.template)).unwrap_or(""));
        tx.throws.upsert(b.name.clone(), crate::schema::ThrowRow { shape, blow_pm })?;
    }
    // (a forged weapon's other grip: the one-handed spear's shape)
    if let Some((name, row)) = crate::forge::other_grip(b) {
        tx.weapons.upsert(name, row)?;
    }
    Ok(())
}

/// Put saved design `weapon` in this arena as it is now: its rows written,
/// and every item of it from an earlier save (its row changed, or its
/// voxels are not where the design's are) remade whole as it is now.
pub fn seed_one(db: &fold3::schema::Db<crate::schema::Arena>, weapon: &str) -> Result<(), String> {
    let (built, model) = {
        let s = saved().read().map_err(|_| "poisoned".to_string())?;
        match s.get(weapon) {
            Some(d) => (d.built.clone(), d.model),
            None => match shipped().iter().find(|b| b.name == weapon).or_else(|| crate::forge::built(weapon)) {
                Some(b) => (b.clone(), crate::items::model(weapon).ok_or("no model")?),
                None => return Err(format!("there is no lab weapon {weapon:?}")),
            },
        }
    };
    let stale = db.write(|tx| {
        // a design whose row changed remakes every copy; else only a copy
        // whose voxels are not where the design's are
        let changed = tx.read().weapons.get(&weapon.to_string())?.as_ref() != Some(&built.row);
        let mut stale = Vec::new();
        for row in tx.read().items.iter() {
            let (id, item) = row?;
            if item.weapon != weapon {
                continue;
            }
            let voxels = crate::items::voxels_of(&tx.read(), id)?;
            let fits = voxels.len() <= model.voxels.len()
                && crate::items::fits(model, voxels.iter().enumerate().map(|(i, v)| (i as u16, v)));
            if changed || !fits {
                stale.push(id);
            }
        }
        write_rows(tx, &built)?;
        Ok(stale)
    })
    .map_err(|e| e.to_string())?;
    // remade whole as the design is now, wherever they are (a second
    // transaction: it reads the row the first wrote)
    db.write(|tx| {
        for &id in &stale {
            crate::items::fresh(tx, id, weapon)?;
        }
        Ok(())
    })
    .map_err(|e| e.to_string())
}

/// (The flail, slice 5) What the lab reads out of a flail: its head's
/// weight, its chain's length and weight, its reach at full stretch (from
/// the hand to the head's far side: the haft's tip, the chain, the eye,
/// the head's radius, mm), and the fastest each named build can spin the
/// head (mm/s): the server's own bound ([`crate::flail::Spec::most`] at
/// that body's [`crate::live::Might`], one hand), what a spin tends to.
#[derive(Clone, Debug, PartialEq)]
pub struct FlailFigures {
    pub head_g: i64,
    pub chain_mm: i32,
    pub chain_g: i64,
    pub reach_mm: i64,
    pub spun: Vec<(&'static str, i64)>,
}

/// The named builds' might ([`crate::strike::might_of`]'s rule, each at
/// its own weight), worked out once.
pub fn build_mights() -> &'static [(&'static str, crate::live::Might)] {
    static MIGHTS: OnceLock<Vec<(&'static str, crate::live::Might)>> = OnceLock::new();
    MIGHTS.get_or_init(|| {
        crate::build::NAMED
            .iter()
            .map(|(name, build)| {
                let might = if *build == crate::build::DEFAULT {
                    crate::live::Might::DEFAULT
                } else {
                    crate::live::Might::of(build, crate::build::build_weight_g(build))
                };
                (*name, might)
            })
            .collect()
    })
}

/// [`FlailFigures`] of a built design, or `None` when it has no head on a
/// chain (or its haft is not live).
pub fn flail_figures(b: &Built) -> Option<FlailFigures> {
    let f = b.flail.as_ref()?;
    let density = |m: &str| crate::arms::seed_item_material(m).map(|m| m.density);
    let haft = crate::live::figures(&b.row, &density)?;
    let spec = crate::flail::Spec::of(f);
    let grip = b.row.hands.max(1);
    Some(FlailFigures {
        head_g: f.head_g,
        chain_mm: f.chain.length_mm,
        chain_g: i64::from(f.chain.links) * i64::from(f.chain.link_g),
        reach_mm: (spec.reach(&haft) * 1000.0).round() as i64 + i64::from(f.radius_mm),
        spun: build_mights().iter().map(|(n, m)| (*n, (spec.most(&haft, m.push(grip)) * 1000.0).round() as i64)).collect(),
    })
}

/// What the lab shows of a design: its figures and its blows beside its
/// template's, as JSON, or why it cannot be built.
pub fn readout(text: &str) -> Result<paperdoll::Json, String> {
    use paperdoll::Json;
    let design = parse(text)?;
    let b = build(&design)?;
    let reference = reference(&b.template).unwrap_or("broadsword");
    let db = crate::schema::memory();
    crate::arms::seed(&db).map_err(|e| e.to_string())?;
    let id = format!("{}", b.name);
    // (under its own name unless that is taken: a readout of an existing
    // weapon's starting point still reads)
    let id = if crate::arms::seed_row(&id).is_some() { format!("lab:{id}") } else { id };
    let mut as_id = b.clone();
    as_id.name = id.clone();
    db.write(|tx| write_rows(tx, &as_id)).map_err(|e| e.to_string())?;
    let int = |v: i64| Json::Int(v);
    let s = |v: &str| Json::Str(v.to_string());
    db.read(|r| -> fold3::Result<Json> {
        let mat = |n: &str| crate::arms::seed_item_material(n);
        let weight = crate::arms::weight_g(&b.row, &mat);
        let matter = crate::force::matter_in(r, &b.row)?;
        let hand = crate::live::hand_mm(&b.row);
        // balance: the centre of mass, mm from the hand toward the tip
        let (mut gm, mut g) = (0i64, 0i64);
        for p in &b.row.parts {
            let pg = mat(&p.material).map_or(0, |m| crate::arms::part_g(p, m.density));
            gm += pg * i64::from(p.from_mm + p.to_mm - 2 * hand);
            g += pg;
        }
        let balance = if g > 0 { gm / (2 * g) } else { 0 };
        let family = match crate::force::family(&b.row) {
            Some(crate::force::Family::Swung) => "cut (a blade)",
            Some(crate::force::Family::Hafted) => "cut (a head on a haft)",
            Some(crate::force::Family::Thrust) => "thrust",
            None => "its template's own rows",
        };
        let mut blows = Vec::new();
        for (attack, _) in &b.attacks {
            let mine = crate::force::effective(r, &id, attack)?;
            let theirs = crate::force::effective(r, reference, attack)?;
            let row = |a: Option<crate::schema::Attack>| match a {
                Some(a) => Json::Obj(vec![
                    ("force".into(), int(a.base_momentum.into())),
                    ("windup_ms".into(), int(a.windup_ms.into())),
                    ("active_ms".into(), int(a.active_ms.into())),
                    ("recover_ms".into(), int(a.recover_ms.into())),
                ]),
                None => Json::Null,
            };
            blows.push(Json::Obj(vec![
                ("attack".into(), s(attack)),
                ("design".into(), row(mine)),
                ("template".into(), row(theirs)),
            ]));
        }
        let zones = b
            .row
            .zones
            .iter()
            .zip(design.zones.iter().cloned())
            .map(|(z, spec)| {
                Json::Obj(vec![
                    ("name".into(), s(&spec.name)),
                    ("contact".into(), s(crate::arms::contact_name(z.contact))),
                    ("from_mm".into(), int(z.from_mm.into())),
                    ("to_mm".into(), int(z.to_mm.into())),
                    ("half_thickness_mm".into(), int(z.half_thickness_mm.into())),
                    ("area".into(), int(z.contact_area.into())),
                    ("pointed".into(), Json::Bool(z.pointed)),
                ])
            })
            .collect();
        let reference_g = crate::arms::seed_row(reference).map_or(0, |r| crate::arms::weight_g(&r, &mat));
        // (the flail, slice 5: its head and chain read out; weighed whole
        // against the mace it moves like)
        let flail = flail_figures(&b);
        let whole_g = weight + flail.as_ref().map_or(0, |f| f.head_g + f.chain_g);
        let warned = warnings(&design, &b, whole_g, reference_g);
        Ok(Json::Obj(vec![
            ("name".into(), s(&b.name)),
            ("warnings".into(), Json::Arr(warned.iter().map(|w| s(w)).collect())),
            ("template".into(), s(&b.template)),
            ("borrows".into(), s(reference)),
            ("voxels".into(), int(b.model.voxels.len() as i64)),
            ("weight_g".into(), int(weight)),
            ("balance_mm".into(), int(balance)),
            ("turn_g_mm2".into(), int(matter.map_or(0, |m| m.turn))),
            ("grip_mm".into(), int(b.row.grip_mm.into())),
            ("length_mm".into(), int(b.row.length_mm.into())),
            ("hands".into(), int(b.row.hands.into())),
            ("driven".into(), s(family)),
            ("zones".into(), Json::Arr(zones)),
            ("blows".into(), Json::Arr(blows)),
            (
                "flail".into(),
                match &flail {
                    None => Json::Null,
                    Some(f) => Json::Obj(vec![
                        ("head_g".into(), int(f.head_g)),
                        ("chain_mm".into(), int(f.chain_mm.into())),
                        ("chain_g".into(), int(f.chain_g)),
                        ("links".into(), int(b.flail.as_ref().map_or(0, |x| x.chain.links).into())),
                        ("reach_mm".into(), int(f.reach_mm)),
                        (
                            "spun".into(),
                            Json::Arr(
                                f.spun
                                    .iter()
                                    .map(|(n, v)| Json::Obj(vec![("build".into(), s(n)), ("mm_s".into(), int(*v))]))
                                    .collect(),
                            ),
                        ),
                    ]),
                },
            ),
        ]))
    })
    .map_err(|e| e.to_string())
}

/// A design written as its weapon file.
pub fn write(d: &Design) -> String {
    let mut out = format!("clash-weapon {}\nname {}\nvoxel_mm {VOXEL_MM}\ntemplate {}\n", if d.chain.is_some() { 2 } else { 1 }, d.name, d.template);
    let used = |k: &str| d.voxels.iter().chain(&d.head).any(|v| v.material == k) || d.chain.as_ref().is_some_and(|c| c.material == k);
    for (key, m) in d.materials.iter().filter(|(k, _)| used(k)) {
        out += &format!(
            "material {key} {} {} {} {} {} {} {} {} {} {}\n",
            m.density, m.shear_y, m.shear_f, m.impact_y, m.impact_f, m.absorb_pm, m.keen_pm, m.shatter_pm, m.point_pm, m.spread_pm
        );
    }
    for z in &d.zones {
        out += &format!("zone {} {}", z.name, crate::arms::contact_name(z.contact));
        out += if z.pointed { " pointed" } else { "" };
        out += if z.soft { " soft" } else { "" };
        if z.spikes > 0 {
            out += &format!(" spikes {}", z.spikes);
        }
        out += &format!(" pierce {} area {}", z.pierce_pm, z.area);
        if let Some(r) = z.reach {
            out += &format!(" reach {r}");
        }
        out.push('\n');
    }
    let voxels = |out: &mut String, vs: &[LabVoxel]| {
        for v in vs {
            let zone = v.zone.map_or("-", |z| d.zones[z].name.as_str());
            *out += &format!(
                "voxel {} {} {} {} {} {} {zone} {:02x}{:02x}{:02x}\n",
                v.x, v.y, v.z, v.material, v.fill, PURPOSES[usize::from(v.purpose)], v.rgb[0], v.rgb[1], v.rgb[2]
            );
        }
    };
    if let Some(c) = &d.chain {
        out += "part haft\n";
        voxels(&mut out, &d.voxels);
        out += "part head\n";
        voxels(&mut out, &d.head);
        let at = |c: [i16; 3]| format!("{} {} {}", c[0], c[1], c[2]);
        out += &format!("chain haft {} head {} links {} length {} {} {}\n", at(c.from), at(c.to), c.links, c.length_mm, c.material, c.link_g);
    } else {
        voxels(&mut out, &d.voxels);
    }
    out
}

/// An existing weapon written as a lab design, as a starting point: its
/// model's voxels, filled so that each part's voxels weigh what the part
/// does ([`port_fills`]), the voxels behind the base on its grip, shaft or haft marked `grip`
/// (else those of wood or leather, else all of them), and its zones named
/// in order. `None` for a weapon with no model, a shield, or a
/// lab weapon (open its own file).
pub fn starting_point(weapon: &str) -> Option<String> {
    if let Some(s) = saved().read().ok()?.get(weapon) {
        return Some(s.text.clone());
    }
    if let Some(i) = FILES.iter().position(|(p, _)| p.ends_with(&format!("/{weapon}.txt"))) {
        return Some(FILES[i].1.to_string());
    }
    // (and one made of another metal, `crate::forge`, as that)
    if let Some(d) = crate::forge::design(weapon) {
        return Some(write(&Design { name: format!("my-{weapon}"), ..d }));
    }
    // (slice 5) a ported weapon opens as its own file, under a name of
    // the designer's own
    if let Some((_, text)) = PORTED.iter().find(|(n, _)| *n == weapon) {
        return Some(text.replacen(&format!("\nname {weapon}\n"), &format!("\nname my-{weapon}\n"), 1));
    }
    from_seed(weapon, &format!("my-{weapon}"), "# Opened in the lab from the game's {weapon}: its voxels, filled so each\n# part weighs what it did (at most 20 mm a voxel).\n")
}

/// (Slice 5, the port) an old weapon's own file: [`starting_point`]'s
/// design under the weapon's own name.
pub fn port_text(weapon: &str) -> Option<String> {
    from_seed(weapon, weapon, "# Ported from the game's parts list and model (the weapon lab, slice 5):\n# each part's voxels filled to weigh what the part did.\n")
}

fn from_seed(weapon: &str, name: &str, header: &str) -> Option<String> {
    let row = crate::arms::seed_row(weapon)?;
    if row.plate.is_some() {
        return None;
    }
    let model = crate::items::model(weapon)?;
    if model.voxels.is_empty() {
        return None;
    }
    let model = &bridged(weapon, model);
    let model = &reparted(&row, model, crate::items::models().voxel_mm);
    let vmm = crate::items::models().voxel_mm;
    let behind = |v: &ModelVoxel| model.centre0_mm + i32::from(v.y) * vmm < 0;
    let part_name = |v: &ModelVoxel| v.part.and_then(|p| row.parts.get(usize::from(p))).map(|p| p.name.as_str()).unwrap_or("");
    let held = |v: &ModelVoxel| matches!(part_name(v), "grip" | "shaft" | "haft" | "handle");
    let soft = |v: &ModelVoxel| matches!(MATERIALS.get(usize::from(v.material)).copied(), Some("wood" | "leather"));
    let rule: &dyn Fn(&ModelVoxel) -> bool = if model.voxels.iter().any(|v| behind(v) && held(v)) {
        &|v| behind(v) && held(v)
    } else if model.voxels.iter().any(|v| behind(v) && soft(v)) {
        &|v| behind(v) && soft(v)
    } else {
        &|v| behind(v)
    };
    // (slice 5) the hand holds no further back than the weapon's grip: a
    // grip drawn longer than its figure keeps its hand where it was
    let reach = (row.grip_mm + vmm / 2) / vmm * vmm;
    let within = |v: &ModelVoxel| model.centre0_mm + i32::from(v.y) * vmm - vmm / 2 >= -reach;
    let held_by = |v: &ModelVoxel| rule(v) && within(v);
    let rule: &dyn Fn(&ModelVoxel) -> bool = if model.voxels.iter().any(held_by) { &held_by } else { rule };
    let template = if row.is_short_point() {
        "dagger"
    } else if row.is_spear_point() {
        "spear"
    } else if row.zones.len() > 1 && row.zones[0].contact == crate::schema::Contact::Blunt {
        "hafted"
    } else if row.hands >= 2 {
        "great-sword"
    } else {
        "sword"
    };
    let header = header.replace("{weapon}", weapon);
    let mut out = format!("clash-weapon 1\n{header}name {name}\nvoxel_mm 20\ntemplate {template}\n");
    let mut used: Vec<&str> = model.voxels.iter().filter_map(|v| MATERIALS.get(usize::from(v.material)).copied()).collect();
    used.sort();
    used.dedup();
    for m in used {
        let r = crate::arms::seed_item_material(m)?;
        out += &format!(
            "material {m} {} {} {} {} {} {} {} {} {} {}\n",
            r.density, r.shear_y, r.shear_f, r.impact_y, r.impact_f, r.absorb_pm, r.keen_pm, r.shatter_pm, r.point_pm, r.spread_pm
        );
    }
    for (i, z) in row.zones.iter().enumerate() {
        out += &format!("zone z{i} {}", crate::arms::contact_name(z.contact));
        if z.pointed {
            out += " pointed";
        }
        if z.soft {
            out += " soft";
        }
        if z.spikes > 0 {
            out += &format!(" spikes {}", z.spikes);
        }
        if z.pierce_pm != 1000 {
            out += &format!(" pierce {}", z.pierce_pm);
        }
        out += &format!(" area {}\n", z.contact_area);
    }
    let fills = port_fills(&row, model);
    let part_zone = |u: &ModelVoxel| -> Option<u8> {
        let mut counts = std::collections::BTreeMap::new();
        for w in model.voxels.iter().filter(|w| w.part == u.part && w.zone != NO_ZONE && !behind(w)) {
            *counts.entry(w.zone).or_insert(0) += 1;
        }
        counts.into_iter().max_by_key(|&(z, n)| (n, z)).map(|(z, _)| z).or(if u.zone == NO_ZONE { None } else { Some(u.zone) })
    };
    for (v, fill) in model.voxels.iter().zip(fills) {
        let material = MATERIALS.get(usize::from(v.material))?;
        let purpose = if rule(v) { "grip" } else { crate::items::PURPOSES[usize::from(v.purpose)] };
        // (a row is one zone: the furthest out of the zones its voxels'
        // parts mostly lie in, so a blunt head drawn down over its haft
        // starts its zone where it is drawn; an edge's zone stays where the
        // weapon had it, an axe's beard below it)
        let row_zone = model.voxels.iter().filter(|u| u.y == v.y && !behind(u))
            .filter_map(|u| part_zone(u).filter(|&z| z == u.zone || row.zones.get(usize::from(z)).is_some_and(|z| z.contact == crate::schema::Contact::Blunt)))
            .max();
        let zone = match row_zone {
            Some(z) if !behind(v) => format!("z{z}"),
            _ => "-".to_string(),
        };
        out += &format!(
            "voxel {} {} {} {material} {fill} {purpose} {zone} {:02x}{:02x}{:02x}\n",
            v.x, v.y, v.z, v.rgb[0], v.rgb[1], v.rgb[2]
        );
    }
    Some(out)
}

/// (Slice 5) The voxels an old model lacks to be joined, each a copy of
/// the voxel beside it at a new place: the blade's core through the épée's
/// and the rapier's cup guards, and the morning star's side spike's root.
const BRIDGES: [(&str, [i16; 3], [i16; 3]); 4] = [
    ("epee", [-1, 1, 0], [-1, 2, 0]),
    ("epee", [-1, 0, 0], [-1, 2, 0]),
    ("rapier", [-1, 0, 0], [-1, 1, 0]),
    ("morning-star", [2, 36, 0], [1, 36, 0]),
];

/// `model` with its [`BRIDGES`] (each where no voxel is yet).
fn bridged(weapon: &str, model: &Model) -> Model {
    let mut m = model.clone();
    for (w, at, like) in BRIDGES {
        let free = !m.voxels.iter().any(|v| [v.x, v.y, v.z] == at);
        if w == weapon && free && let Some(src) = m.voxels.iter().find(|v| [v.x, v.y, v.z] == like).cloned() {
            m.voxels.push(ModelVoxel { x: at[0], y: at[1], z: at[2], ..src });
        }
    }
    m
}

/// (Slice 5) `model` with each voxel that lies well outside its part's
/// rod across (further from the grip's line than half the part's width or
/// thickness and a voxel) given to the widest part within two voxels of
/// it along the weapon: a cup guard's ring drawn in the blade's first rows
/// weighs as guard, not as blade, so the blade's steel stays along it.
fn reparted(row: &Weapon, model: &Model, vmm: i32) -> Model {
    let mut m = model.clone();
    let grip: Vec<i16> = m.voxels.iter().filter(|v| v.part.and_then(|p| row.parts.get(usize::from(p))).is_some_and(|p| p.name == "grip")).map(|v| v.x).collect();
    if grip.is_empty() {
        return m;
    }
    let axis = f64::from(grip.iter().map(|&x| i32::from(x)).sum::<i32>()) / grip.len() as f64;
    let centre = |v: &ModelVoxel| model.centre0_mm + i32::from(v.y) * vmm;
    for v in &mut m.voxels {
        let Some(p) = v.part.and_then(|p| row.parts.get(usize::from(p))) else { continue };
        let off_x = (f64::from(v.x) - axis).abs() * f64::from(vmm);
        let off_z = f64::from(v.z.unsigned_abs()) * f64::from(vmm);
        if off_x <= f64::from(p.width_mm) / 2.0 + f64::from(vmm) && off_z <= f64::from(p.thickness_mm) / 2.0 + f64::from(vmm) {
            continue;
        }
        let c = centre(v);
        let wider = row
            .parts
            .iter()
            .enumerate()
            .filter(|(_, q)| q.material == p.material && q.from_mm - 2 * vmm <= c && c <= q.to_mm + 2 * vmm)
            .max_by_key(|(_, q)| q.width_mm.max(q.thickness_mm));
        if let Some((i, q)) = wider
            && q.width_mm.max(q.thickness_mm) > p.width_mm.max(p.thickness_mm)
        {
            v.part = Some(i as u8);
        }
    }
    m
}

/// Each of `model`'s voxels' fill (mm, 1..=20) such that each part's
/// voxels weigh what the part does (`arms::part_g`): its whole millimetres
/// shared out, edges and points at the even share rounded down (the
/// thinnest), the rest evenly along the part. A part too heavy
/// for its voxels at 20 mm (a thick grip drawn one voxel wide) is held at
/// 20; one too light for them at 1 mm is held at 1.
pub fn port_fills(row: &Weapon, model: &Model) -> Vec<i32> {
    let mut fills = vec![20; model.voxels.len()];
    for (pi, p) in row.parts.iter().enumerate() {
        let mine: Vec<usize> = (0..model.voxels.len()).filter(|&i| model.voxels[i].part == Some(pi as u8)).collect();
        if mine.is_empty() {
            continue;
        }
        let Some(m) = crate::arms::seed_item_material(&p.material) else { continue };
        let mm3 = crate::arms::part_g(p, m.density) as f64 * 1e6 / f64::from(m.density.max(1));
        let n = mine.len() as i64;
        let total = ((mm3 / f64::from(VOXEL_MM * VOXEL_MM)).round() as i64).clamp(n, 20 * n);
        // edges and points at the even share rounded down; the rest shared
        // out evenly along the part (each voxel's running share rounded),
        // so no end of a long blade is the heavier for rounding
        let sharp = |i: usize| model.voxels[i].purpose == EDGE || model.voxels[i].purpose == POINT;
        let (edges, mut rest): (Vec<usize>, Vec<usize>) = mine.iter().partition(|&&i| sharp(i));
        let (edges, mut rest) = if rest.is_empty() { (Vec::new(), edges) } else { (edges, std::mem::take(&mut rest)) };
        rest.sort_by_key(|&i| {
            let v = &model.voxels[i];
            (v.y, v.x, v.z)
        });
        let low = total / n;
        for &i in &edges {
            fills[i] = low as i32;
        }
        let share = total - low * edges.len() as i64;
        let m = rest.len() as i64;
        for (k, &i) in rest.iter().enumerate() {
            let k = k as i64;
            let at = |k: i64| (2 * k * share + m) / (2 * m);
            fills[i] = (at(k + 1) - at(k)).clamp(1, 20) as i32;
        }
    }
    fills
}

/// What the lab page lists: templates, the materials in full, the shipped
/// and saved designs, and the existing weapons it can open.
pub fn list_json() -> paperdoll::Json {
    use paperdoll::Json;
    let s = |v: &str| Json::Str(v.to_string());
    let mut designs: Vec<String> = shipped().iter().map(|b| b.name.clone()).collect();
    if let Ok(saved) = saved().read() {
        // (weapon damage, slice 6: not a broken-off end taken up)
        designs.extend(saved.keys().filter(|k| !crate::broken::is_broken(k)).cloned());
    }
    let weapons: Vec<Json> = crate::bodies::SPAWN_ITEMS
        .iter()
        .map(|(_, w, ..)| *w)
        .chain(["obsidian"])
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .filter(|w| crate::arms::seed_row(w).is_some_and(|r| r.plate.is_none()) && crate::items::model(w).is_some_and(|m| !m.voxels.is_empty()))
        .map(s)
        .collect();
    let materials = MATERIALS
        .iter()
        .filter_map(|m| {
            let r = crate::arms::seed_item_material(m)?;
            Some(Json::Obj(vec![
                ("key".into(), s(m)),
                ("metal".into(), Json::Bool(crate::forge::is_metal(m))),
                ("row".into(), s(&format!(
                    "{} {} {} {} {} {} {} {} {} {}",
                    r.density, r.shear_y, r.shear_f, r.impact_y, r.impact_f, r.absorb_pm, r.keen_pm, r.shatter_pm, r.point_pm, r.spread_pm
                ))),
                ("rgb".into(), s(&{
                    let c = usual_rgb(m);
                    format!("{:02x}{:02x}{:02x}", c[0], c[1], c[2])
                })),
            ]))
        })
        .collect();
    Json::Obj(vec![
        ("templates".into(), Json::Arr(TEMPLATES.iter().map(|(t, _)| s(t)).collect())),
        ("purposes".into(), Json::Arr(PURPOSES.iter().map(|p| s(p)).collect())),
        ("materials".into(), Json::Arr(materials)),
        ("designs".into(), Json::Arr(designs.iter().map(|d| s(d)).collect())),
        ("weapons".into(), Json::Arr(weapons)),
        // (slice 4: what the test bench strikes, and where on a body)
        ("targets".into(), Json::Arr(bench::TARGETS.iter().map(|t| s(t)).collect())),
        ("places".into(), Json::Arr(bench::places().iter().map(|(p, _, _)| s(p)).collect())),
    ])
}

pub mod bench;

#[cfg(test)]
mod tests;
