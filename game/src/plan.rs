//! Body plans: creatures made from a file (`creature_lab`, slice 1) as
//! bodies of the game, with as many parts as the file gives them.
//!
//! A man's parts are 0 to 15 (`anatomy::PARTS`). Each plan's parts are
//! numbered from a place of their own ([`Plan::first`]), so a part's number
//! alone says whose it is, where it hinges and what it hangs from, and no
//! rule about a man's head or hand can take a claw for one. What a voxel is
//! made of is the tissue whose rules it keeps ([`slots`]).

use std::sync::OnceLock;

use crate::creature::{self, KindRow};
use crate::creature_lab::{self, Creature};
use crate::pose::Pose;
use crate::schema::{Material, PartIx, Tissue};
use crate::voxels::{Fill, VOXEL_MM};

/// How many numbers a part may have.
pub const PART_IDS: usize = 256;
/// A man's parts: the numbers below it (`anatomy::PARTS`).
pub const MAN_PARTS: usize = crate::anatomy::PARTS.len();

/// The numbers of the parts a body of kind `kind` has.
pub fn parts_of(kind: u8) -> std::ops::Range<PartIx> {
    of_kind(kind).map_or(0..MAN_PARTS as PartIx, |p| p.first..p.first + p.parts.len() as PartIx)
}

/// The creatures the game can put in the world: (kind, its first part's
/// number, its file's name).
const PLANS: [(u8, PartIx, &str); 1] = [(creature::CRAB, 64, "giant-crab")];

pub struct Part {
    pub name: String,
    pub parent: Option<PartIx>,
    /// Its joint's cell in the body's grid.
    pub cell: [i32; 3],
    /// Whether it has a nerve of its own (else it obeys its parent's).
    pub nerve: bool,
    pub job: &'static str,
}

pub struct Plan {
    pub kind: u8,
    pub first: PartIx,
    pub parts: Vec<Part>,
    /// By part number, those before `first` empty.
    pub fills: Vec<Fill>,
    pub row: KindRow,
    /// Its attacks that strike, by name (`crate::maul`).
    pub blows: Vec<(String, creature_lab::Blow)>,
    /// What cracks under a heavy blow: its tissue, the force that breaks a
    /// piece out, and how far round the blow, mm (`strike::crack`).
    pub cracks: Vec<(Tissue, i64, f64)>,
}

/// The tissue whose rules each material of `c` keeps: the first of a job
/// its own ([`creature_lab::JOBS`]), a second one that holds a cord's (it
/// holds a body together too), and later ones that digest the other organs
/// of the belly.
pub fn slots(c: &Creature) -> Vec<Tissue> {
    let mut used: Vec<Tissue> = Vec::new();
    c.matters.iter().map(|m| {
        let next: &[Tissue] = match m.tissue {
            Tissue::Bone => &[Tissue::Bone, Tissue::Tendon],
            Tissue::Gut => &[Tissue::Gut, Tissue::Liver, Tissue::Stomach, Tissue::Intestine, Tissue::Spleen],
            _ => return m.tissue,
        };
        let t = next.iter().copied().find(|t| !used.contains(t)).unwrap_or(m.tissue);
        used.push(t);
        t
    }).collect()
}

fn make(kind: u8, first: PartIx, name: &str) -> Plan {
    let text = creature_lab::FILES.iter().find(|(n, _)| *n == name).expect("a plan's file is one of the game's").1;
    let c = creature_lab::parse(text).expect("the game's creatures read");
    let b = creature_lab::build(&c).expect("the game's creatures build");
    let slot = slots(&c);
    let cells: Vec<[i32; 3]> = c.parts.iter().map(|p| creature_lab::cell_at(p.at)).collect();
    let mut fills = vec![Fill::new(); usize::from(first) + c.parts.len()];
    for v in &b.voxels {
        let part = usize::from(v.part);
        let at: [i16; 3] = std::array::from_fn(|k| (v.at[k] - cells[part][k]) as i16);
        fills[usize::from(first) + part].push(((at[0], at[1], at[2]), slot[usize::from(v.matter)]));
    }
    fills.iter_mut().for_each(|f| f.sort_unstable());
    let parts = c.parts.iter().enumerate().map(|(i, p)| Part {
        name: p.name.clone(),
        parent: p.parent.map(|q| first + q as PartIx),
        cell: cells[i],
        nerve: p.parent.is_none() || fills[usize::from(first) + i].iter().any(|(_, t)| *t == Tissue::Nerve),
        job: p.job,
    }).collect();
    let (mut materials, mut densities): (Vec<(Tissue, Material)>, Vec<(Tissue, i64)>) = Default::default();
    for (m, t) in c.matters.iter().zip(&slot) {
        if materials.iter().any(|(u, _)| u == t) {
            continue;
        }
        let [shear_y, shear_f, impact_y, impact_f, absorb_pm] = m.figures;
        materials.push((*t, Material { shear_y, shear_f, impact_y, impact_f, absorb_pm }));
        densities.push((*t, m.density));
    }
    // (what it lives and dies by is the file's: `dies`, each organ's job)
    let vital: Vec<Tissue> = [Tissue::Brain, Tissue::Heart].into_iter().filter(|t| {
        c.dies.as_ref().is_some_and(|(_, names)| c.organs.iter().any(|o| {
            c.matters[o.matter].tissue == *t && names.iter().any(|n| o.name == *n || n.strip_suffix('*').is_some_and(|n| o.name.starts_with(n)))
        }))
    }).collect();
    let dog = creature::ROWS.iter().find(|r| r.kind == creature::DOG).expect("a dog has a row");
    let row = KindRow {
        kind,
        name: Box::leak(name.replace('-', " ").into_boxed_str()),
        fill: kind,
        materials: Box::leak(materials.into_boxed_slice()),
        densities: Box::leak(densities.into_boxed_slice()),
        vitals: Box::leak(vital.into_boxed_slice()),
        // (it has gills, and no head whose loss is its end but its brain's)
        breathes: false,
        halved_ends: false,
        head_ends: false,
        chars: false,
        ..*dog
    };
    let blows = c.moves.iter().filter_map(|m| Some((m.name.clone(), m.blow.clone()?))).collect();
    let cracks = c.cracks.iter().map(|&(m, force, mm)| (slot[m], force, mm)).collect();
    Plan { kind, first, parts, fills, row, blows, cracks }
}

fn all() -> &'static [OnceLock<Plan>; PLANS.len()] {
    static ALL: [OnceLock<Plan>; PLANS.len()] = [const { OnceLock::new() }; PLANS.len()];
    &ALL
}

fn nth(i: usize) -> &'static Plan {
    let (kind, first, name) = PLANS[i];
    all()[i].get_or_init(|| make(kind, first, name))
}

/// Kind `kind`'s plan; none for one with a man's parts.
pub fn of_kind(kind: u8) -> Option<&'static Plan> {
    PLANS.iter().position(|p| p.0 == kind).map(nth)
}

/// What a pose of a body of kind `kind` names ([`Pose::plan`]): the kind,
/// if it has a plan, else 0.
pub fn own(kind: u8) -> u8 {
    of_kind(kind).map_or(0, |p| p.kind)
}

/// The plan part `part` is of; none for a man's.
pub fn of_part(part: PartIx) -> Option<&'static Plan> {
    if part < PLANS[0].1 {
        return None;
    }
    PLANS.iter().rposition(|p| p.1 <= part).map(nth).filter(|p| p.part(part).is_some())
}

/// Every plan.
pub fn plans() -> impl Iterator<Item = &'static Plan> {
    (0..PLANS.len()).map(nth)
}

impl Plan {
    pub fn part(&self, part: PartIx) -> Option<&Part> {
        self.parts.get(usize::from(part.checked_sub(self.first)?))
    }

    /// Every part's bone under `pose`, in part order: a part turns about
    /// its own joint by its x, then y, then z angle, each about the axis
    /// the ones before have turned.
    pub fn bones(&self, pose: &Pose, out: &mut [[f32; 16]]) {
        for (i, p) in self.parts.iter().enumerate() {
            let mm = p.cell.map(|c| f64::from(c * VOXEL_MM));
            let (mut m, at) = match p.parent {
                None => (crate::rig::root(pose), [mm[0], mm[1] + f64::from(crate::voxels::GRID_Y0), mm[2]]),
                Some(q) => {
                    let q = usize::from(q - self.first);
                    let up = self.parts[q].cell.map(|c| f64::from(c * VOXEL_MM));
                    (out[q], [mm[0] - up[0], mm[1] - up[1], mm[2] - up[2]])
                }
            };
            crate::rig::hinge(&mut m, at, pose.limbs[i]);
            out[i] = m;
        }
    }
}
