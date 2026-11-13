//! Open wounds: where a strike opened blood-carrying tissue, and the two
//! faces of every cut that freed a piece. A wound is kept in its part's
//! own frame (a part-local cell and a direction in the part's bone frame),
//! so it moves with the body or piece that holds the part without being
//! rewritten.

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::anatomy::{
    HIPS, LEFT_LEG, NECK, RIGHT_LEG, TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM, body_pivot,
};
use crate::schema::{ArenaRead, ArenaWrite, BodyId, PartIx, Tissue, VoxelKey, Wound};
use crate::sever;
use crate::voxels::cell_of;
use crate::{rig, strike};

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
/// other side, in face steps through empty cells.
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

/// The wounds a strike opened in one body: for each part where it removed
/// blood-carrying tissue (`removed`, the blade's removals with their
/// tissues), one wound at the centroid of those voxels, as many voxels in
/// size. It faces away from the part's bone axis (the line through the
/// part's pivot along its local y) toward the centroid; a centroid within
/// half a voxel of the axis faces against `blade`, the blade's world
/// travel at first contact, carried into the part's bone frame by
/// `bones`.
pub fn opened(
    removed: &[(VoxelKey, Tissue)],
    bones: &strike::Bones,
    blade: [f64; 3],
    now_ms: u64,
) -> Vec<Wound> {
    let mut by_part: BTreeMap<PartIx, Vec<[f64; 3]>> = BTreeMap::new();
    for (k, t) in removed {
        if bleeds(*t) {
            let c = [k.x, k.y, k.z].map(f64::from);
            by_part.entry(k.part).or_default().push(c);
        }
    }
    by_part
        .into_iter()
        .map(|(part, cells)| {
            let n = cells.len() as f64;
            let c = [0, 1, 2].map(|i| cells.iter().map(|p| p[i]).sum::<f64>() / n);
            let cell = c.map(|v| v.round() as i16);
            let radial = [c[0], 0.0, c[2]];
            let out = if (c[0] * c[0] + c[2] * c[2]).sqrt() >= 0.5 {
                unit_ints(radial)
            } else {
                let m = &bones[rig::bone_of(part, cell[1])];
                unit_ints(into_bone(m, blade.map(|v| -v)))
            };
            Wound {
                part,
                cell,
                out: out.unwrap_or([0, 1000, 0]),
                size: cells.len() as u32,
                class: class_of(part, cell[1]),
                severed: false,
                at_ms: now_ms,
            }
        })
        .collect()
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
/// `from` in the fewest face steps through cells no voxel of `occupied`
/// holds (1 when they touch), or one step more, within `FACING_STEPS`.
fn facing(
    cells: &[sever::Cell],
    from: &[usize],
    to: &HashSet<usize>,
    occupied: &HashMap<[i32; 3], usize>,
) -> Vec<usize> {
    let mut seen: HashSet<[i32; 3]> = from.iter().map(|&i| cells[i].at).collect();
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
                    None => next.push(n),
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
    }
}

/// The two faces of the cut between what a body kept (`kept`) and a
/// group freed from it (`group`), both indices into `cells` (the body's
/// voxels after the blade; `alive` says which are still there, crumbs
/// being gone): the body's at the centroid of its voxels facing the group,
/// the piece's at the centroid of its voxels facing the body, each as big
/// as its face, facing the other's centroid. `None` when no face is found
/// within `FACING_STEPS`.
pub fn severed(
    cells: &[sever::Cell],
    alive: &[bool],
    kept: &[usize],
    group: &[usize],
    now_ms: u64,
) -> Option<(Wound, Wound)> {
    let occupied: HashMap<[i32; 3], usize> = (0..cells.len())
        .filter(|&i| alive[i])
        .map(|i| (cells[i].at, i))
        .collect();
    let body_face = facing(cells, group, &kept.iter().copied().collect(), &occupied);
    if body_face.is_empty() {
        return None;
    }
    let piece_face = facing(
        cells,
        &body_face,
        &group.iter().copied().collect(),
        &occupied,
    );
    if piece_face.is_empty() {
        return None;
    }
    let (a, b) = (centroid(cells, &body_face), centroid(cells, &piece_face));
    let ab = [0, 1, 2].map(|k| b[k] - a[k]);
    Some((
        face_wound(cells, &body_face, a, ab, now_ms),
        face_wound(cells, &piece_face, b, ab.map(|v| -v), now_ms),
    ))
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
    /// else added, replacing the smallest (then oldest) when the body
    /// already has `max`.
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
            .filter(|(_, e)| e.part == w.part && dist2(e) <= MERGE_CELLS * MERGE_CELLS)
            .min_by_key(|(seq, e)| (dist2(e), **seq))
            .map(|(seq, _)| *seq);
        if let Some(seq) = near {
            let e = self.now.get_mut(&seq).expect("found above");
            e.size = e.size.saturating_add(w.size);
            e.at_ms = w.at_ms;
            if w.severed && !e.severed {
                (e.cell, e.out, e.class, e.severed) = (w.cell, w.out, w.class, true);
            }
            return;
        }
        while self.now.len() >= max {
            let smallest = self
                .now
                .iter()
                .min_by_key(|(seq, e)| (e.size, e.at_ms, **seq))
                .map(|(seq, _)| *seq)
                .expect("not empty");
            self.now.remove(&smallest);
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

    /// Drop what was gathered for `body`: it is being removed.
    pub fn forget(&mut self, body: BodyId) {
        self.books.remove(&body);
    }

    /// Write what changed: a wound gone is removed, a changed one written
    /// over, a new one added.
    pub fn write(self, tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
        for (body, book) in self.books {
            for seq in book.before.keys().filter(|s| !book.now.contains_key(s)) {
                tx.wounds.remove(&(body, *seq))?;
            }
            for (seq, w) in book.now {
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
        }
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
