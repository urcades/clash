//! Open wounds: where a strike opened blood-carrying tissue, and the two
//! faces of every cut that freed a piece. A wound is kept in its part's
//! own frame (a part-local cell and a direction in the part's bone frame),
//! so it moves with the body or piece that holds the part without being
//! rewritten.

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::anatomy::{
    HIPS, LEFT_LEG, NECK, RIGHT_LEG, TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM, body_pivot,
};
use crate::schema::{ArenaRead, ArenaWrite, BodyId, Contact, PartIx, Tissue, VoxelKey, Wound};
use crate::sever;
use crate::voxels::cell_of;
use crate::{blood, rig, strike};

/// Drops falling from the wound.
pub const DRIP: u8 = 0;
/// A shorter pulsing stream.
pub const SPURT: u8 = 1;
/// Far, fast, in pulses.
pub const SPRAY: u8 = 2;

/// A new wound this close to one in the same part (cells, straight-line)
/// grows that one instead.
const MERGE_CELLS: i32 = 3;

/// Looking for the faces of a cut, the farthest a voxel may be from the
/// other side, in face steps through the cells the strike emptied.
const FACING_STEPS: u32 = 8;

/// How a wound on `part` at part-local row `cell_y` bleeds: the neck
/// sprays; the torso, hips, upper arms and a leg above the knee spurt;
/// everything else (forearms, hands, fingers, a leg below the knee, feet,
/// the head) drips.
pub fn class_of(part: PartIx, cell_y: i16) -> u8 {
    match part {
        NECK => SPRAY,
        TORSO | HIPS | UPPER_LEFT_ARM | UPPER_RIGHT_ARM => SPURT,
        LEFT_LEG | RIGHT_LEG if rig::bone_of(part, cell_y) == part as usize => SPURT,
        _ => DRIP,
    }
}

/// Does this tissue carry blood: everything but skin, fat, bone and armor.
pub fn bleeds(t: Tissue) -> bool {
    !matches!(t, Tissue::Skin | Tissue::Fat | Tissue::Bone | Tissue::Armor)
}

/// A direction as a unit vector × 1000; `None` when it has no length.
fn unit_ints(v: [f64; 3]) -> Option<[i16; 3]> {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    (len > 1e-9 && len.is_finite()).then(|| v.map(|c| (c / len * 1000.0).round() as i16))
}

/// A world direction in the frame of the bone whose matrix is `m`
/// (column-major, rigid).
fn into_bone(m: &[f32; 16], d: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|c| (0..3).map(|r| f64::from(m[4 * c + r]) * d[r]).sum())
}

/// An opened wound whose centroid is at least this far from its part's
/// bone axis (voxels) faces away from the axis; nearer, the radial
/// direction is noise and it faces the side the blade came in from.
const RADIAL_MIN_CELLS: f64 = 2.0;

/// The wounds a strike opened in one body: for each part where it removed
/// blood-carrying tissue (`removed`, the blade's removals with their
/// tissues), one wound at the centroid of those voxels, as many voxels in
/// size. It faces the side the blade entered that part from: against
/// `blade_of(part)`, the blade's world travel where it first met the part,
/// carried into the part's bone frame by `bones`. A centroid at least
/// `RADIAL_MIN_CELLS` from the part's bone axis (the line through its
/// pivot along its local y) faces away from the axis instead, as does one
/// whose blade did not move. A wound whose voxels were mostly pierced
/// (`removed` carries each voxel's contact) bleeds one class higher, up to
/// `SPRAY`.
///
/// Blood, slice 1: its drain is by what it opened (`blood::Knobs::
/// drain_of`): each voxel's vascular value, and its part's artery run
/// when an artery voxel was among them (`artery`); `core` when the heart
/// was.
pub fn opened(
    removed: &[(VoxelKey, Tissue, Contact)],
    bones: &strike::Bones,
    blade_of: &dyn Fn(PartIx) -> [f64; 3],
    now_ms: u64,
    k: &blood::Knobs,
) -> Vec<Wound> {
    // per part: the blood-carrying cells, how many were pierced, and their
    // tissues
    #[allow(clippy::type_complexity)]
    let mut by_part: BTreeMap<PartIx, (Vec<[f64; 3]>, usize, Vec<Tissue>)> = BTreeMap::new();
    for (key, t, contact) in removed {
        if bleeds(*t) {
            let c = [key.x, key.y, key.z].map(f64::from);
            let (cells, pierced, tissues) = by_part.entry(key.part).or_default();
            cells.push(c);
            tissues.push(*t);
            *pierced += usize::from(*contact == Contact::Piercing);
        }
    }
    by_part
        .into_iter()
        .map(|(part, (cells, pierced, tissues))| {
            let n = cells.len() as f64;
            let c = [0, 1, 2].map(|i| cells.iter().map(|p| p[i]).sum::<f64>() / n);
            let cell = c.map(|v| v.round() as i16);
            let radial = unit_ints([c[0], 0.0, c[2]]);
            let entry = || {
                let m = &bones[rig::bone_of(part, cell[1])];
                unit_ints(into_bone(m, blade_of(part).map(|v| -v)))
            };
            let out = if (c[0] * c[0] + c[2] * c[2]).sqrt() >= RADIAL_MIN_CELLS {
                radial
            } else {
                entry().or(radial)
            };
            Wound {
                part,
                cell,
                out: out.unwrap_or([0, 1000, 0]),
                size: cells.len() as u32,
                class: if 2 * pierced > cells.len() {
                    (class_of(part, cell[1]) + 1).min(SPRAY)
                } else {
                    class_of(part, cell[1])
                },
                severed: false,
                at_ms: now_ms,
                ..vessels(part, cell[1], &tissues, k)
            }
        })
        .collect()
}

/// The blood fields of a wound in `part` at row `cell_y` that opened
/// `tissues` (the rest are filled by the caller): its drain, whether an
/// artery or the heart was among them, not inner, made by no one yet.
pub fn vessels(part: PartIx, cell_y: i16, tissues: &[Tissue], k: &blood::Knobs) -> Wound {
    let artery = tissues.contains(&Tissue::Artery);
    let run = if artery { blood::run_of(part, cell_y) } else { None };
    Wound {
        part,
        cell: [0; 3],
        out: [0; 3],
        size: 0,
        class: DRIP,
        severed: false,
        at_ms: 0,
        drain: k.drain_of(tissues.iter().copied().filter(|t| bleeds(*t)), run),
        artery,
        core: tissues.contains(&Tissue::Heart),
        inner: false,
        by: 0,
        weapon: String::new(),
        rolls: 0,
        spilled: false,
    }
}

const FACES: [[i32; 3]; 6] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
];

/// The voxels of `to` that face `from` across a cut: those reached from
/// `from` in the fewest face steps through `emptied` cells (what the
/// strike removed: the kerf and the crumbs), 1 when they touch, or one
/// step more, within `FACING_STEPS`. So the walk covers the cut and not
/// the air around the group, and a voxel merely near the group across
/// open air (a hand hanging by the thigh) is not a face.
fn facing(
    cells: &[sever::Cell],
    from: &[usize],
    to: &crate::fxhash::FxSet<usize>,
    occupied: &crate::fxhash::FxMap<[i32; 3], usize>,
    emptied: &HashSet<[i32; 3]>,
) -> Vec<usize> {
    let mut seen: crate::fxhash::FxSet<[i32; 3]> = from.iter().map(|&i| cells[i].at).collect();
    let mut layer: Vec<[i32; 3]> = seen.iter().copied().collect();
    let mut found: Vec<usize> = Vec::new();
    let mut first: Option<u32> = None;
    for step in 1..=FACING_STEPS {
        if first.is_some_and(|f| step > f + 1) {
            break;
        }
        let mut next = Vec::new();
        for c in &layer {
            for d in FACES {
                let n = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
                if !seen.insert(n) {
                    continue;
                }
                match occupied.get(&n) {
                    Some(i) if to.contains(i) => {
                        found.push(*i);
                        first.get_or_insert(step);
                    }
                    Some(_) => {}
                    None if emptied.contains(&n) => next.push(n),
                    None => {}
                }
            }
        }
        layer = next;
    }
    found.sort_unstable();
    found
}

/// The centroid of some cells' rest body cells.
fn centroid(cells: &[sever::Cell], ix: &[usize]) -> [f64; 3] {
    let n = ix.len() as f64;
    [0, 1, 2].map(|k| ix.iter().map(|&i| f64::from(cells[i].at[k])).sum::<f64>() / n)
}

/// A wound at body cell `at` (rest frame), in the part of the voxel of
/// `ix` nearest it, facing `out` (a rest-frame direction, which is the
/// part's bone frame at rest).
fn face_wound(
    cells: &[sever::Cell],
    ix: &[usize],
    at: [f64; 3],
    out: [f64; 3],
    now_ms: u64,
    k: &blood::Knobs,
) -> Wound {
    let d2 = |i: usize| {
        (0..3)
            .map(|k| (f64::from(cells[i].at[k]) - at[k]).powi(2))
            .sum::<f64>()
    };
    let near = *ix
        .iter()
        .min_by(|&&a, &&b| d2(a).total_cmp(&d2(b)))
        .expect("a face has voxels");
    let part = cells[near].key.part;
    let o = cell_of(body_pivot(part));
    let cell = [0, 1, 2].map(|k| (at[k] - f64::from(o[k])).round() as i16);
    Wound {
        part,
        cell,
        out: unit_ints(out).unwrap_or([0, 1000, 0]),
        size: ix.len() as u32,
        class: class_of(part, cell[1]),
        severed: true,
        at_ms: now_ms,
        // (blood, slice 1: a face bleeds by what it shows)
        ..vessels(part, cell[1], &ix.iter().map(|&i| cells[i].row.tissue).collect::<Vec<_>>(), k)
    }
}

/// The faces of the cuts a strike made in one body: `cells` are the
/// body's voxels after the blade, `alive` says which are still there
/// (crumbs being gone), and `emptied` holds the rest body cells the strike
/// removed (the blade's and the crumbs), the only cells a walk crosses.
pub struct Faces<'a> {
    cells: &'a [sever::Cell],
    occupied: crate::fxhash::FxMap<[i32; 3], usize>,
    emptied: HashSet<[i32; 3]>,
}

impl<'a> Faces<'a> {
    pub fn new(cells: &'a [sever::Cell], alive: &[bool], emptied: HashSet<[i32; 3]>) -> Faces<'a> {
        let occupied = (0..cells.len())
            .filter(|&i| alive[i])
            .map(|i| (cells[i].at, i))
            .collect();
        Faces {
            cells,
            occupied,
            emptied,
        }
    }

    /// The two faces of the cut between two groups of voxels (indices into
    /// `cells`; what the body kept, or groups freed from it): `a`'s at the
    /// centroid of its voxels facing `b`, `b`'s at the centroid of its
    /// voxels facing `a`, each as big as its face, facing the other's
    /// centroid. `None` when no face is found within `FACING_STEPS`.
    pub fn between(
        &self,
        a: &[usize],
        b: &[usize],
        now_ms: u64,
        k: &blood::Knobs,
    ) -> Option<(Wound, Wound)> {
        let cells = self.cells;
        let a_face = facing(
            cells,
            b,
            &a.iter().copied().collect(),
            &self.occupied,
            &self.emptied,
        );
        if a_face.is_empty() {
            return None;
        }
        let b_face = facing(
            cells,
            &a_face,
            &b.iter().copied().collect(),
            &self.occupied,
            &self.emptied,
        );
        if b_face.is_empty() {
            return None;
        }
        let (ca, cb) = (centroid(cells, &a_face), centroid(cells, &b_face));
        let ab = [0, 1, 2].map(|k| cb[k] - ca[k]);
        Some((
            face_wound(cells, &a_face, ca, ab, now_ms, k),
            face_wound(cells, &b_face, cb, ab.map(|v| -v), now_ms, k),
        ))
    }
}

/// The index of the voxel among `cells` (those `alive`) nearest a wound:
/// of its part, at its part-local cell, else the nearest to it. `None`
/// when no voxel of that part is left.
pub fn nearest(cells: &[sever::Cell], alive: &[bool], w: &Wound) -> Option<usize> {
    let c = w.cell.map(i32::from);
    (0..cells.len())
        .filter(|&i| alive[i] && cells[i].key.part == w.part)
        .min_by_key(|&i| {
            let k = &cells[i].key;
            let d = [
                i32::from(k.x) - c[0],
                i32::from(k.y) - c[1],
                i32::from(k.z) - c[2],
            ];
            (d[0] * d[0] + d[1] * d[1] + d[2] * d[2], i)
        })
}

/// Every wound `body` has, as committed in `r`, by sequence number.
pub fn of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<BTreeMap<u32, Wound>> {
    r.wounds
        .range((body, 0)..=(body, u32::MAX))
        .map(|row| row.map(|((_, seq), w)| (seq, w)))
        .collect()
}

/// One body's wounds over a transaction: as committed, as they now are,
/// and the next sequence number to hand out.
struct Book {
    before: BTreeMap<u32, Wound>,
    now: BTreeMap<u32, Wound>,
    next: u32,
}

impl Book {
    fn insert(&mut self, w: Wound) {
        self.now.insert(self.next, w);
        self.next = self.next.saturating_add(1);
    }

    /// Record `w`: grown into the nearest wound of its part within
    /// `MERGE_CELLS` (sizes added, its time renewed; a cut face takes
    /// over the place, direction and class of an open wound it meets),
    /// else added, replacing one when the body already has `max`.
    ///
    /// Blood, slice 1: an inner wound grows only an inner one and an open
    /// one only an open one; grown, the drains add, it is an artery or
    /// core wound if either was, and it is named for the larger drain's
    /// maker. The one replaced at the cap is a closed wound (drain 0)
    /// first, then the least drain, then the smallest, then the oldest;
    /// never an artery or core wound. When only those are left, a new
    /// wound that is neither is dropped, and one that is either is kept
    /// past the cap.
    fn add(&mut self, w: Wound, max: usize) {
        if max == 0 {
            return;
        }
        let dist2 = |a: &Wound| {
            (0..3)
                .map(|k| (i32::from(a.cell[k]) - i32::from(w.cell[k])).pow(2))
                .sum::<i32>()
        };
        let near = self
            .now
            .iter()
            .filter(|(_, e)| {
                e.part == w.part && e.inner == w.inner && dist2(e) <= MERGE_CELLS * MERGE_CELLS
            })
            .min_by_key(|(seq, e)| (dist2(e), **seq))
            .map(|(seq, _)| *seq);
        if let Some(seq) = near {
            let e = self.now.get_mut(&seq).expect("found above");
            e.size = e.size.saturating_add(w.size);
            e.at_ms = w.at_ms;
            if w.drain >= e.drain {
                (e.by, e.weapon) = (w.by, w.weapon.clone());
            }
            e.drain = e.drain.saturating_add(w.drain);
            e.artery |= w.artery;
            e.core |= w.core;
            if w.severed && !e.severed {
                (e.cell, e.out, e.class, e.severed) = (w.cell, w.out, w.class, true);
            }
            return;
        }
        let kept = |e: &Wound| e.artery || e.core;
        while self.now.len() >= max {
            let least = self
                .now
                .iter()
                .filter(|(_, e)| !kept(e))
                .min_by_key(|(seq, e)| (e.drain > 0, e.drain, e.size, e.at_ms, **seq))
                .map(|(seq, _)| *seq);
            match least {
                Some(seq) => {
                    self.now.remove(&seq);
                }
                None if kept(&w) => break,
                None => return,
            }
        }
        self.insert(w);
    }
}

/// Wound changes gathered over one transaction and written at its end,
/// since a transaction's reads see only what was committed before it.
pub struct Ledger {
    max: usize,
    books: BTreeMap<BodyId, Book>,
}

impl Ledger {
    /// A ledger keeping at most `max` wounds per body.
    pub fn new(max: usize) -> Ledger {
        Ledger {
            max,
            books: BTreeMap::new(),
        }
    }

    fn book(&mut self, r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<&mut Book> {
        Ok(match self.books.entry(body) {
            std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::btree_map::Entry::Vacant(e) => {
                let before = of(r, body)?;
                let next = before.keys().next_back().map_or(0, |s| s.saturating_add(1));
                let now = before.clone();
                e.insert(Book { before, now, next })
            }
        })
    }

    /// `body`'s wounds as they now stand, by sequence number.
    pub fn wounds(&mut self, r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u32, Wound)>> {
        let book = self.book(r, body)?;
        Ok(book.now.iter().map(|(s, w)| (*s, w.clone())).collect())
    }

    /// Record a new wound on `body` (see `Book::add`).
    pub fn add(&mut self, r: &ArenaRead<'_>, body: BodyId, w: Wound) -> fold3::Result<()> {
        let max = self.max;
        self.book(r, body)?.add(w, max);
        Ok(())
    }

    /// Move wound `seq` of `from` to body `to`, under a new sequence
    /// number there, unchanged.
    pub fn carry(
        &mut self,
        r: &ArenaRead<'_>,
        from: BodyId,
        seq: u32,
        to: BodyId,
    ) -> fold3::Result<()> {
        let Some(w) = self.book(r, from)?.now.remove(&seq) else {
            return Ok(());
        };
        self.book(r, to)?.insert(w);
        Ok(())
    }

    /// Blood, slice 2: an edge or a point removed flesh at part-local row
    /// `y` of `part`: every band on a wound of that part within two rows is
    /// cut (its rolls back to 0).
    pub fn cut_bands(&mut self, r: &ArenaRead<'_>, body: BodyId, part: PartIx, y: i16) -> fold3::Result<()> {
        for w in self.book(r, body)?.now.values_mut() {
            if w.part == part && w.rolls > 0 && (w.cell[1] - y).abs() <= 2 {
                w.rolls = 0;
            }
        }
        Ok(())
    }

    /// Blood, slice 4: the newest, largest-draining wound `body` has in
    /// `parts`, as it now stands (the wound a blow to the gut opened).
    pub fn newest_in(&mut self, r: &ArenaRead<'_>, body: BodyId, parts: &[PartIx]) -> fold3::Result<Option<u32>> {
        Ok(self
            .book(r, body)?
            .now
            .iter()
            .filter(|(_, w)| parts.contains(&w.part))
            .max_by_key(|(seq, w)| (w.at_ms, w.drain, **seq))
            .map(|(seq, _)| *seq))
    }

    /// Blood, slice 4: wound `seq` of `body` spilled the intestines.
    pub fn spill(&mut self, r: &ArenaRead<'_>, body: BodyId, seq: u32) -> fold3::Result<()> {
        if let Some(w) = self.book(r, body)?.now.get_mut(&seq) {
            w.spilled = true;
        }
        Ok(())
    }

    /// Remove wound `seq` of `body`.
    pub fn remove(&mut self, r: &ArenaRead<'_>, body: BodyId, seq: u32) -> fold3::Result<()> {
        self.book(r, body)?.now.remove(&seq);
        Ok(())
    }

    /// Drop what was gathered for `body`: it is being removed.
    pub fn forget(&mut self, body: BodyId) {
        self.books.remove(&body);
    }

    /// Write what changed: a wound gone is removed, a changed one written
    /// over, a new one added.
    ///
    /// (Creatures, slice 3) A body of a kind without a fluid (the
    /// skeleton, and a piece of one) drains nothing from any wound.
    pub fn write(self, tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
        for (body, book) in self.books {
            for seq in book.before.keys().filter(|s| !book.now.contains_key(s)) {
                tx.wounds.remove(&(body, *seq))?;
            }
            let dry = !crate::creature::row_in(tx, body)?.fluid;
            for (seq, mut w) in book.now {
                if dry {
                    w.drain = 0;
                }
                if book.before.get(&seq) != Some(&w) {
                    tx.wounds.upsert((body, seq), w)?;
                }
            }
        }
        Ok(())
    }
}

/// Remove every wound `body` has, as committed.
pub fn remove_all(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let seqs: Vec<u32> = of(&tx.read(), body)?.into_keys().collect();
    for seq in seqs {
        tx.wounds.remove(&(body, seq))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{HEAD, LEFT_FOOT, LEFT_HAND, LOWER_LEFT_ARM};
    use crate::schema::memory;

    fn wound(part: PartIx, cell: [i16; 3], size: u32, at_ms: u64) -> Wound {
        Wound {
            part,
            cell,
            out: [0, 0, 1000],
            size,
            class: class_of(part, cell[1]),
            severed: false,
            at_ms,
            drain: 0,
            artery: false,
            core: false,
            inner: false,
            by: 0,
            weapon: String::new(),
            rolls: 0,
            spilled: false,
        }
    }

    const IDENTITY: [f32; 16] = [
        1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
    ];

    fn removed_at(part: PartIx, cells: &[(i16, i16, i16)]) -> Vec<(VoxelKey, Tissue, Contact)> {
        cells
            .iter()
            .map(|&(x, y, z)| {
                let key = VoxelKey {
                    body: 2,
                    part,
                    x,
                    y,
                    z,
                };
                (key, Tissue::Muscle, Contact::Edged)
            })
            .collect()
    }

    /// A slash through a whole cross-section leaves the centroid near the
    /// axis (here half a voxel off it, toward +x): the wound faces the side
    /// the blade came in from, not the noisy radial direction.
    #[test]
    fn an_opened_wound_near_the_axis_faces_the_blades_entry() {
        let bones = [IDENTITY; rig::BONES];
        let mut row = Vec::new();
        for x in -1..=2 {
            for z in -1..=1 {
                row.push((x, -5, z));
            }
        }
        let removed = removed_at(LOWER_LEFT_ARM, &row);
        // travelling +x: it came in from −x
        let w = opened(&removed, &bones, &|_| [3000.0, 0.0, 0.0], 9, &blood::Knobs::defaults());
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].out, [-1000, 0, 0]);
        // travelling −z: it came in from +z
        let w = opened(&removed, &bones, &|_| [0.0, 0.0, -50.0], 9, &blood::Knobs::defaults());
        assert_eq!(w[0].out, [0, 0, 1000]);
        // a blade that did not move leaves the radial direction
        let w = opened(&removed, &bones, &|_| [0.0; 3], 9, &blood::Knobs::defaults());
        assert_eq!(w[0].out, [1000, 0, 0]);
    }

    /// A centroid two voxels or more off the axis faces away from it,
    /// whatever the blade did.
    #[test]
    fn an_opened_wound_off_the_axis_faces_outward() {
        let bones = [IDENTITY; rig::BONES];
        let removed = removed_at(
            LOWER_LEFT_ARM,
            &[(2, -5, 0), (2, -5, 1), (3, -5, 0), (3, -5, 1)],
        );
        let w = opened(&removed, &bones, &|_| [0.0, 0.0, 3000.0], 9, &blood::Knobs::defaults());
        assert_eq!(w.len(), 1);
        // (2.5, 0.5) from the axis
        assert_eq!(w[0].out, [981, 0, 196]);
    }

    /// A wound whose removed blood-carrying voxels were mostly pierced
    /// bleeds one class higher than its place gives, up to a spray; half
    /// or fewer, or pierced skin only, leave the class as it is.
    #[test]
    fn a_puncture_bleeds_one_class_higher() {
        let bones = [IDENTITY; rig::BONES];
        let with = |part, contacts: &[Contact]| {
            let mut removed = removed_at(part, &[(0, -5, 0), (0, -5, 1), (0, -5, 2), (0, -5, 3)]);
            for (r, c) in removed.iter_mut().zip(contacts) {
                r.2 = *c;
            }
            opened(&removed, &bones, &|_| [0.0, 0.0, 3000.0], 9, &blood::Knobs::defaults())[0].class
        };
        use Contact::{Edged, Piercing};
        let pierced = [Piercing; 4];
        assert_eq!(with(LOWER_LEFT_ARM, &[Edged; 4]), DRIP);
        assert_eq!(with(LOWER_LEFT_ARM, &pierced), SPURT);
        assert_eq!(
            with(LOWER_LEFT_ARM, &[Piercing, Piercing, Piercing, Edged]),
            SPURT
        );
        assert_eq!(
            with(LOWER_LEFT_ARM, &[Piercing, Piercing, Edged, Edged]),
            DRIP
        );
        assert_eq!(with(UPPER_LEFT_ARM, &pierced), SPRAY);
        assert_eq!(with(NECK, &pierced), SPRAY);
        // only blood-carrying voxels count: pierced skin over cut muscle
        let mut removed = removed_at(LOWER_LEFT_ARM, &[(0, -5, 0), (0, -5, 1), (0, -5, 2)]);
        removed[0].1 = Tissue::Skin;
        removed[0].2 = Piercing;
        removed[1].1 = Tissue::Skin;
        removed[1].2 = Piercing;
        let w = opened(&removed, &bones, &|_| [0.0, 0.0, 3000.0], 9, &blood::Knobs::defaults());
        assert_eq!((w[0].size, w[0].class), (1, DRIP));
    }

    #[test]
    fn classes_by_place() {
        assert_eq!(class_of(NECK, 0), SPRAY);
        for part in [TORSO, HIPS, UPPER_LEFT_ARM, UPPER_RIGHT_ARM] {
            assert_eq!(class_of(part, 0), SPURT, "{part}");
        }
        for part in [HEAD, LOWER_LEFT_ARM, LEFT_HAND, LEFT_FOOT] {
            assert_eq!(class_of(part, 0), DRIP, "{part}");
        }
        // a leg: spurts above the knee, drips below it
        let knee = rig::knee_y_cells(LEFT_LEG);
        let above = (knee + 0.5) as i16;
        let below = (knee - 0.5).floor() as i16;
        for leg in [LEFT_LEG, RIGHT_LEG] {
            assert_eq!(class_of(leg, above), SPURT);
            assert_eq!(class_of(leg, below), DRIP);
        }
    }

    #[test]
    fn what_bleeds() {
        for t in [Tissue::Skin, Tissue::Fat, Tissue::Bone, Tissue::Armor] {
            assert!(!bleeds(t), "{t:?}");
        }
        for t in [
            Tissue::Muscle,
            Tissue::Nerve,
            Tissue::Brain,
            Tissue::Heart,
            Tissue::Lung,
            Tissue::Gut,
        ] {
            assert!(bleeds(t), "{t:?}");
        }
    }

    fn written(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId) -> Vec<(u32, Wound)> {
        db.read(|r| of(r, body)).unwrap().into_iter().collect()
    }

    #[test]
    fn nearby_wounds_merge() {
        let db = memory();
        db.write(|tx| {
            let mut l = Ledger::new(16);
            let r = tx.read();
            l.add(&r, 2, wound(TORSO, [0, 0, 5], 4, 10))?;
            // 3 cells away in the same part: grows the first
            l.add(&r, 2, wound(TORSO, [0, 3, 5], 6, 20))?;
            // as near, another part: its own
            l.add(&r, 2, wound(NECK, [0, 0, 5], 1, 20))?;
            // 4 cells away: its own
            l.add(&r, 2, wound(TORSO, [0, -4, 5], 2, 30))?;
            l.write(tx)
        })
        .unwrap();
        let w = written(&db, 2);
        assert_eq!(w.len(), 3, "{w:?}");
        assert_eq!(w[0].0, 0);
        assert_eq!(
            (w[0].1.cell, w[0].1.size, w[0].1.at_ms),
            ([0, 0, 5], 10, 20)
        );
        assert_eq!((w[1].1.part, w[2].1.cell), (NECK, [0, -4, 5]));

        // a cut face meeting an open wound takes its place
        db.write(|tx| {
            let mut l = Ledger::new(16);
            let face = Wound {
                severed: true,
                out: [1000, 0, 0],
                ..wound(TORSO, [1, 1, 5], 3, 40)
            };
            l.add(&tx.read(), 2, face)?;
            l.write(tx)
        })
        .unwrap();
        let w = written(&db, 2);
        assert_eq!(w.len(), 3);
        let first = &w[0].1;
        assert!(first.severed);
        assert_eq!(
            (first.cell, first.out, first.size),
            ([1, 1, 5], [1000, 0, 0], 13)
        );
    }

    #[test]
    fn the_wound_limit_holds() {
        let db = memory();
        db.write(|tx| {
            let mut l = Ledger::new(3);
            let r = tx.read();
            for (i, size) in [5, 2, 9].into_iter().enumerate() {
                l.add(&r, 2, wound(TORSO, [0, 10 * i as i16, 0], size, i as u64))?;
            }
            l.write(tx)
        })
        .unwrap();
        db.write(|tx| {
            let mut l = Ledger::new(3);
            l.add(&tx.read(), 2, wound(TORSO, [0, 100, 0], 1, 9))?;
            l.write(tx)
        })
        .unwrap();
        let w = written(&db, 2);
        // the smallest (size 2, seq 1) made way; the new one is seq 3
        assert_eq!(
            w.iter().map(|(s, w)| (*s, w.size)).collect::<Vec<_>>(),
            [(0, 5), (2, 9), (3, 1)]
        );
        // none at all with a limit of zero
        db.write(|tx| {
            let mut l = Ledger::new(0);
            l.add(&tx.read(), 7, wound(TORSO, [0, 0, 0], 1, 0))?;
            l.write(tx)
        })
        .unwrap();
        assert!(written(&db, 7).is_empty());
    }

    #[test]
    fn carried_wounds_change_body_and_keep_their_place() {
        let db = memory();
        db.write(|tx| {
            let mut l = Ledger::new(16);
            let r = tx.read();
            l.add(&r, 2, wound(TORSO, [0, 0, 0], 1, 0))?;
            l.add(&r, 2, wound(LEFT_HAND, [0, 0, 0], 2, 0))?;
            l.write(tx)
        })
        .unwrap();
        db.write(|tx| {
            let mut l = Ledger::new(16);
            let r = tx.read();
            l.add(&r, 1000, wound(LEFT_HAND, [5, 5, 5], 7, 0))?;
            l.carry(&r, 2, 1, 1000)?;
            l.write(tx)
        })
        .unwrap();
        assert_eq!(written(&db, 2).len(), 1);
        let piece = written(&db, 1000);
        assert_eq!(
            piece.iter().map(|(s, w)| (*s, w.size)).collect::<Vec<_>>(),
            [(0, 7), (1, 2)]
        );
        db.write(|tx| remove_all(tx, 1000)).unwrap();
        assert!(written(&db, 1000).is_empty());
        assert_eq!(written(&db, 2).len(), 1);
    }
}
