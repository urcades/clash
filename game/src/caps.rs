//! What a body can still do. The logic lives in the fold3 views
//! `bone_ok`, `part_works`, `organs`, `brain_half` and `caps` (see
//! `schema.rs`), which fold3 keeps current inside every commit; this
//! module only names the capability indices and packs the views' rows
//! for one body into bits. A key a view lacks reads as false.

use fold3::schema::MapRead;

use crate::anatomy::{
    LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, RIGHT_FOOT, RIGHT_HAND,
    RIGHT_LEG, UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::schema::{ArenaRead, ArenaWrite, BodyId, PartIx};

pub const GRASP_LEFT: u8 = 0;
pub const GRASP_RIGHT: u8 = 1;
pub const STAND_LEFT: u8 = 2;
pub const STAND_RIGHT: u8 = 3;
pub const CONSCIOUS: u8 = 4;
pub const ALIVE: u8 = 5;
pub const EYE_LEFT: u8 = 6;
pub const EYE_RIGHT: u8 = 7;
pub const CAPS: usize = 8;

/// The capability a working part counts toward, if any: the `caps` view
/// feeds each `part_works` row to it.
pub(crate) fn cap_of_part(part: PartIx) -> Option<u8> {
    match part {
        UPPER_LEFT_ARM | LOWER_LEFT_ARM | LEFT_HAND => Some(GRASP_LEFT),
        UPPER_RIGHT_ARM | LOWER_RIGHT_ARM | RIGHT_HAND => Some(GRASP_RIGHT),
        LEFT_LEG | LEFT_FOOT => Some(STAND_LEFT),
        RIGHT_LEG | RIGHT_FOOT => Some(STAND_RIGHT),
        _ => None,
    }
}

/// How many conditions must hold for the capability: for alive, enough
/// of the brain and of the heart still there, intact or crushed (the
/// `organ_ok` view: 95% and 90%), and enough of the brain intact (the
/// `brain_sound` view: 27%); those and half the brain intact for
/// conscious; those three and the parts above for grasp and stand (a body
/// that is not alive cannot grasp or stand, so it lets go of what it
/// holds).
pub(crate) fn conditions_of(cap: u8) -> i64 {
    match cap {
        GRASP_LEFT | GRASP_RIGHT => 3 + 3,
        STAND_LEFT | STAND_RIGHT => 2 + 3,
        ALIVE => 3,
        EYE_LEFT | EYE_RIGHT => 1,
        CONSCIOUS => 4,
        _ => i64::MAX,
    }
}

/// `(part_works bits by PartIx, caps bits by capability index)` for
/// `body`, as committed in `r`.
pub fn read(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<(u16, u8)> {
    bits(&r.part_works, &r.caps, body)
}

/// As [`read`], but inside a write transaction, including its own
/// writes: fold3 has already brought the views up to date with them.
pub fn read_in(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<(u16, u8)> {
    bits(&tx.part_works, &tx.caps, body)
}

/// A live view read runs Fold3's graph. Skip the extra part_works read
/// when a strike only needs the capability bits.
pub(crate) fn held_in(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<u8> {
    held_bits(&tx.caps, body)
}

fn bits(
    part_works: &MapRead<'_, (BodyId, PartIx), bool>,
    caps: &MapRead<'_, (BodyId, u8), bool>,
    body: BodyId,
) -> fold3::Result<(u16, u8)> {
    let mut parts = 0u16;
    for row in part_works.range((body, 0)..=(body, PartIx::MAX)) {
        let ((_, part), works) = row?;
        if works && (part as u32) < u16::BITS {
            parts |= 1 << part;
        }
    }
    Ok((parts, held_bits(caps, body)?))
}

fn held_bits(caps: &MapRead<'_, (BodyId, u8), bool>, body: BodyId) -> fold3::Result<u8> {
    let mut held = 0u8;
    for row in caps.range((body, 0)..(body, CAPS as u8)) {
        let ((_, cap), holds) = row?;
        if holds {
            held |= 1 << cap;
        }
    }
    Ok(held)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::{self, Arena, Tissue, VoxelKey, VoxelRow, VoxelState};
    use fold3::schema::Db;

    const ALL_PARTS: u16 = u16::MAX;
    const ALL_CAPS: u8 = u8::MAX;
    /// Dead, with both eyes in their sockets: the eyes do not depend on life.
    const EYES_ONLY: u8 = (1 << EYE_LEFT) | (1 << EYE_RIGHT);

    fn spawned() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        db
    }

    fn bits_of(db: &Db<Arena>, body: BodyId) -> (u16, u8) {
        db.read(|r| read(r, body)).unwrap()
    }

    fn has(caps: u8, cap: u8) -> bool {
        caps & (1 << cap) != 0
    }

    /// Every voxel of `tissue` in `body` (in `part`, or in every part).
    fn voxels_of(
        r: &ArenaRead<'_>,
        body: BodyId,
        part: Option<PartIx>,
        tissue: Tissue,
    ) -> Vec<(VoxelKey, VoxelRow)> {
        let (p0, p1) = part.map_or((0, PartIx::MAX), |p| (p, p));
        let key = |part, v| VoxelKey {
            body,
            part,
            x: v,
            y: v,
            z: v,
        };
        r.voxels
            .range(key(p0, i16::MIN)..=key(p1, i16::MAX))
            .map(|row| row.unwrap())
            .filter(|(_, v)| v.tissue == tissue)
            .collect()
    }

    /// The first `per_mille` of the matching voxels, rounded up.
    fn some_of(
        db: &Db<Arena>,
        body: BodyId,
        part: Option<PartIx>,
        tissue: Tissue,
        per_mille: usize,
    ) -> Vec<(VoxelKey, VoxelRow)> {
        let all = db.read(|r| voxels_of(r, body, part, tissue));
        assert!(!all.is_empty(), "no {tissue:?} in {part:?}");
        let n = (all.len() * per_mille).div_ceil(1000);
        all.into_iter().take(n).collect()
    }

    fn remove(db: &Db<Arena>, rows: &[(VoxelKey, VoxelRow)]) {
        db.write(|tx| {
            for (k, _) in rows {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
    }

    const EYES: [(u8, Tissue); 2] = [(EYE_LEFT, Tissue::EyeLeft), (EYE_RIGHT, Tissue::EyeRight)];

    fn crush(db: &Db<Arena>, rows: &[(VoxelKey, VoxelRow)]) {
        db.write(|tx| {
            for (k, v) in rows {
                let row = VoxelRow {
                    state: VoxelState::Crushed,
                    ..v.clone()
                };
                tx.voxels.upsert(k.clone(), row)?;
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn a_fresh_body_has_both_eyes() {
        let db = spawned();
        for body in [PLAYER, CLONE] {
            let (_, caps) = bits_of(&db, body);
            assert!(has(caps, EYE_LEFT) && has(caps, EYE_RIGHT), "{caps:b}");
        }
    }

    #[test]
    fn an_eye_is_lost_past_half() {
        for (cap, tissue) in EYES {
            let other = if cap == EYE_LEFT { EYE_RIGHT } else { EYE_LEFT };
            let db = spawned();
            let eye = db.read(|r| voxels_of(r, PLAYER, Some(0), tissue));
            assert_eq!(eye.len(), 2);
            remove(&db, &eye[..1]);
            assert!(has(bits_of(&db, PLAYER).1, cap), "1 of 2 gone still has it");
            remove(&db, &eye[1..]);
            let (_, caps) = bits_of(&db, PLAYER);
            assert!(!has(caps, cap), "2 of 2 gone loses it: a false row");
            assert!(has(caps, other), "the other eye is unaffected");
            assert!(has(caps, ALIVE) && has(caps, CONSCIOUS));

            let db = spawned();
            let eye = db.read(|r| voxels_of(r, PLAYER, Some(0), tissue));
            crush(&db, &eye[..1]);
            assert!(
                has(bits_of(&db, PLAYER).1, cap),
                "1 of 2 crushed still has it"
            );
            remove(&db, &eye[1..]);
            let (_, caps) = bits_of(&db, PLAYER);
            assert!(!has(caps, cap), "1 gone and 1 crushed loses it");
            assert!(has(caps, other));
        }
    }

    #[test]
    fn a_severed_head_leaves_the_body_without_eyes() {
        let db = spawned();
        let piece: BodyId = crate::schema::FIRST_PIECE;
        let head = db.read(|r| voxels_of(r, CLONE, Some(0), Tissue::Skin));
        assert!(!head.is_empty());
        let mut moved = Vec::new();
        for (_, tissue) in EYES {
            moved.extend(db.read(|r| voxels_of(r, CLONE, Some(0), tissue)));
        }
        db.write(|tx| {
            for (k, v) in &moved {
                tx.voxels.remove(k)?;
                tx.voxels.upsert(
                    VoxelKey {
                        body: piece,
                        ..k.clone()
                    },
                    v.clone(),
                )?;
            }
            Ok(())
        })
        .unwrap();
        let (_, caps) = bits_of(&db, CLONE);
        assert!(!has(caps, EYE_LEFT) && !has(caps, EYE_RIGHT), "{caps:b}");
        db.read(|r| {
            assert_eq!(r.caps.range((piece, 0)..=(piece, u8::MAX)).count(), 0);
        });
    }

    #[test]
    fn fresh_body_can_do_everything() {
        let db = spawned();
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
        assert_eq!(bits_of(&db, CLONE), (ALL_PARTS, ALL_CAPS));
    }

    #[test]
    fn half_the_forearm_bone_gone_stops_the_grasp() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone, 600);
        remove(&db, &gone);
        let (parts, caps) = bits_of(&db, PLAYER);
        assert_eq!(parts, ALL_PARTS & !(1 << LOWER_LEFT_ARM));
        assert!(!has(caps, GRASP_LEFT));
        assert!(has(caps, GRASP_RIGHT));
        assert!(has(caps, STAND_LEFT) && has(caps, ALIVE) && has(caps, CONSCIOUS));
    }

    #[test]
    fn less_than_half_the_bone_gone_still_works() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone, 400);
        remove(&db, &gone);
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
    }

    #[test]
    fn all_the_bone_gone_is_not_working() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone, 1000);
        remove(&db, &gone);
        db.read(|r| {
            // the count is gone from `intact`, but the part still has a
            // row, and it says false
            assert_eq!(
                r.intact
                    .get(&(PLAYER, LOWER_LEFT_ARM, Tissue::Bone))
                    .unwrap(),
                None
            );
            assert_eq!(
                r.bone_ok.get(&(PLAYER, LOWER_LEFT_ARM)).unwrap(),
                Some(false)
            );
            assert_eq!(
                r.part_works.get(&(PLAYER, LOWER_LEFT_ARM)).unwrap(),
                Some(false)
            );
            assert_eq!(r.caps.get(&(PLAYER, GRASP_LEFT)).unwrap(), Some(false));
        });
    }

    /// (Cords) Cutting the wrist's tendons loses that hand's grip, and
    /// the hamstring that leg's stand, while every part still works (the
    /// limb moves); cutting the arm's feeling nerve numbs the arm below.
    #[test]
    fn a_cut_tendon_loses_the_grip_or_stand_but_not_the_part() {
        let db = spawned();
        let wrist = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Tendon, 500);
        remove(&db, &wrist);
        let (parts, caps) = bits_of(&db, PLAYER);
        assert_eq!(parts, ALL_PARTS);
        assert!(!has(caps, GRASP_LEFT) && has(caps, GRASP_RIGHT));
        let ham = some_of(&db, PLAYER, Some(LEFT_LEG), Tissue::Tendon, 400);
        remove(&db, &ham);
        let (parts, caps) = bits_of(&db, PLAYER);
        assert_eq!(parts, ALL_PARTS);
        assert!(!has(caps, STAND_LEFT) && has(caps, STAND_RIGHT));
        assert_eq!(db.read(|r| crate::cords::cut(r, PLAYER)).unwrap(), (1 << LOWER_LEFT_ARM) | (1 << LEFT_LEG));
        assert_eq!(db.read(|r| crate::cords::numb(r, PLAYER)).unwrap(), 0);
        let sense = some_of(&db, PLAYER, Some(UPPER_LEFT_ARM), Tissue::Sense, 600);
        remove(&db, &sense);
        let numb = db.read(|r| crate::cords::numb(r, PLAYER)).unwrap();
        assert!(crate::cords::is_numb(numb, LEFT_HAND) && crate::cords::is_numb(numb, UPPER_LEFT_ARM));
        assert!(!crate::cords::is_numb(numb, UPPER_RIGHT_ARM));
        assert!(has(bits_of(&db, PLAYER).1, GRASP_RIGHT));
    }

    #[test]
    fn no_signal_no_function() {
        let db = spawned();
        db.write(|tx| tx.signal.upsert((PLAYER, LEFT_LEG), false))
            .unwrap();
        let (parts, caps) = bits_of(&db, PLAYER);
        assert_eq!(parts, ALL_PARTS & !(1 << LEFT_LEG));
        assert!(!has(caps, STAND_LEFT));
        assert!(has(caps, STAND_RIGHT));
    }

    #[test]
    fn crushed_bone_counts_as_gone() {
        let db = spawned();
        let crushed = some_of(&db, PLAYER, Some(LEFT_LEG), Tissue::Bone, 600);
        db.write(|tx| {
            for (k, v) in &crushed {
                let row = VoxelRow {
                    state: VoxelState::Crushed,
                    ..v.clone()
                };
                tx.voxels.upsert(k.clone(), row)?;
            }
            Ok(())
        })
        .unwrap();
        let (parts, caps) = bits_of(&db, PLAYER);
        assert_eq!(parts, ALL_PARTS & !(1 << LEFT_LEG));
        assert!(!has(caps, STAND_LEFT));
    }

    #[test]
    fn no_heart_no_life() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, None, Tissue::Heart, 1000);
        remove(&db, &gone);
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(!has(caps, ALIVE));
        assert!(!has(caps, CONSCIOUS));
        // a row that says false, not a missing one
        db.read(|r| {
            assert_eq!(r.organs.get(&(PLAYER, Tissue::Heart)).unwrap(), Some(0));
            assert_eq!(r.caps.get(&(PLAYER, ALIVE)).unwrap(), Some(false));
        });
    }

    /// Creatures, slice 2 (design 3.6): an undead owes nothing for its
    /// heart, so with all of it gone it lives; without its brain it dies,
    /// as a man does. Made a man again, its heart is owed once more. A
    /// man's `vitals` are what the view summed from `baseline` before.
    #[test]
    fn an_undead_lives_without_its_heart() {
        let db = spawned();
        let count = |t: Tissue| db.read(|r| voxels_of(r, PLAYER, None, t)).len() as i64;
        db.read(|r| {
            for t in [Tissue::Brain, Tissue::Heart] {
                let want = -crate::schema::alive_pm(t) * count(t);
                assert_eq!(r.vitals.get(&(PLAYER, t)).unwrap(), Some(want), "{t:?}");
            }
        });
        crate::creature::set_kind(&db, PLAYER, crate::creature::UNDEAD).unwrap();
        db.read(|r| assert_eq!(r.vitals.get(&(PLAYER, Tissue::Heart)).unwrap(), Some(0)));
        let gone = some_of(&db, PLAYER, None, Tissue::Heart, 1000);
        remove(&db, &gone);
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(has(caps, ALIVE) && has(caps, CONSCIOUS));
        crate::creature::set_kind(&db, PLAYER, crate::creature::HUMAN).unwrap();
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(!has(caps, ALIVE));
        crate::creature::set_kind(&db, PLAYER, crate::creature::UNDEAD).unwrap();
        let gone = some_of(&db, PLAYER, None, Tissue::Brain, 1000);
        remove(&db, &gone);
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(!has(caps, ALIVE));
        // whole again at a spawn, still undead (its profile stays)
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
        db.read(|r| assert_eq!(r.vitals.get(&(PLAYER, Tissue::Heart)).unwrap(), Some(0)));
    }

    /// Ruling Q27: a body that is not alive cannot grasp or stand, though
    /// its limbs still work; it lives again with them all on respawn.
    #[test]
    fn a_dead_body_cannot_grasp_or_stand() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, None, Tissue::Heart, 1000);
        remove(&db, &gone);
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, EYES_ONLY));
        db.read(|r| {
            for cap in [GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT] {
                assert_eq!(r.caps.get(&(PLAYER, cap)).unwrap(), Some(false));
            }
        });
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
    }

    #[test]
    fn no_brain_no_life() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, None, Tissue::Brain, 1000);
        remove(&db, &gone);
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(!has(caps, ALIVE));
        assert!(!has(caps, CONSCIOUS));
        db.read(|r| {
            assert_eq!(r.organs.get(&(PLAYER, Tissue::Brain)).unwrap(), Some(0));
            assert_eq!(r.brain_half.get(&PLAYER).unwrap(), Some(false));
            assert_eq!(r.caps.get(&(PLAYER, ALIVE)).unwrap(), Some(false));
            assert_eq!(r.caps.get(&(PLAYER, CONSCIOUS)).unwrap(), Some(false));
        });
    }

    /// Ruling (stage 2B-2): a body lives while it keeps at least 95% of
    /// its brain and 90% of its heart intact. (This replaces "half a brain
    /// is not conscious, but alive": at 60% gone it is now dead.)
    #[test]
    fn half_a_brain_is_dead() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, None, Tissue::Brain, 600);
        remove(&db, &gone);
        let (_, caps) = bits_of(&db, PLAYER);
        assert!(!has(caps, ALIVE));
        assert!(!has(caps, CONSCIOUS));
    }

    /// The limits: 4% of the brain taken away lives, 6% dies; 49% of the
    /// heart taken away lives, 51% dies (blood, slice 1: a smaller heart
    /// wound is the fastest clock, not an instant death); a voxel of either a blunt blow
    /// crushed is still there (the owner: a crushed brain kills only when
    /// little is left intact, `a_crushed_brain_kills_only_when_little_is_left`;
    /// brain a blade crushed is gone, `a_blade_crushed_brain_is_gone`).
    #[test]
    fn brain_and_heart_damage_kills() {
        let at = |tissue: Tissue, per_mille: usize, crush: bool| {
            let db = spawned();
            let gone = some_of(&db, PLAYER, None, tissue, per_mille);
            if crush {
                db.write(|tx| {
                    for (k, _) in &gone {
                        tx.voxels.update(k, |v| {
                            // a blunt crush (a dent code)
                            v.state = VoxelState::Crushed;
                            v.mark = 7;
                        })?;
                    }
                    Ok(())
                })
                .unwrap();
            } else {
                remove(&db, &gone);
            }
            let (_, caps) = bits_of(&db, PLAYER);
            (has(caps, ALIVE), has(caps, CONSCIOUS))
        };
        let n = |t: Tissue| {
            let db = spawned();
            db.read(|r| voxels_of(r, PLAYER, None, t)).len()
        };
        // whole voxels, rounded up: pick shares safely either side
        let brain = n(Tissue::Brain);
        let heart = n(Tissue::Heart);
        let under = |count: usize, pm: usize| (count * pm / 1000).saturating_sub(1) * 1000 / count;
        let over = |count: usize, pm: usize| (count * pm).div_ceil(1000) * 1000 / count + 1;
        assert_eq!(at(Tissue::Brain, under(brain, 50), false), (true, true));
        assert_eq!(at(Tissue::Brain, over(brain, 50), false), (false, false));
        assert_eq!(at(Tissue::Brain, over(brain, 50), true), (true, true));
        assert_eq!(at(Tissue::Heart, under(heart, 500), false), (true, true));
        assert_eq!(at(Tissue::Heart, over(heart, 500), false), (false, false));
        // ruling Q26: a crushed heart voxel is still there
        assert_eq!(at(Tissue::Heart, over(heart, 500), true), (true, true));
    }

    /// Ruling Q26, at exact counts: the body dies when the brain voxels
    /// still there (intact or crushed) fall below 95% of spawn, or the
    /// heart voxels still there below 50% (blood, slice 1; was 90%). A heart crushed through and
    /// through, none taken away, lives. (The brain's crushed share has its
    /// own limit, `a_crushed_brain_kills_only_when_little_is_left`.)
    #[test]
    fn only_a_heart_taken_away_kills() {
        let n = |t: Tissue| {
            let db = spawned();
            db.read(|r| voxels_of(r, PLAYER, None, t)).len()
        };
        let (brain, heart) = (n(Tissue::Brain), n(Tissue::Heart));
        // the most voxels that can go: 1000·(n − k) ≥ pm·n
        let most = |count: usize, pm: usize| count - (pm * count).div_ceil(1000);
        let lose = |tissue: Tissue, k: usize, crush: bool| {
            let db = spawned();
            let all = db.read(|r| voxels_of(r, PLAYER, None, tissue));
            let gone = &all[..k];
            if crush {
                db.write(|tx| {
                    for (key, _) in gone {
                        tx.voxels.update(key, |v| {
                            // a blunt crush (a dent code)
                            v.state = VoxelState::Crushed;
                            v.mark = 7;
                        })?;
                    }
                    Ok(())
                })
                .unwrap();
            } else {
                remove(&db, gone);
            }
            let (_, caps) = bits_of(&db, PLAYER);
            (
                has(caps, ALIVE),
                has(caps, CONSCIOUS),
                has(caps, GRASP_RIGHT),
            )
        };
        let b = most(brain, 950);
        let h = most(heart, 500);
        assert!(b >= 1 && h >= 1, "brain {brain} heart {heart}");
        assert_eq!(
            lose(Tissue::Brain, b, false),
            (true, true, true),
            "brain {b}"
        );
        assert_eq!(lose(Tissue::Brain, b + 1, false), (false, false, false));
        assert_eq!(lose(Tissue::Brain, b + 1, true), (true, true, true));
        assert_eq!(
            lose(Tissue::Heart, h, false),
            (true, true, true),
            "heart {h}"
        );
        assert_eq!(lose(Tissue::Heart, h + 1, false), (false, false, false));
        assert_eq!(lose(Tissue::Heart, heart, true), (true, true, true));
    }

    /// Ruling Q42, at exact counts: a brain voxel crushed by a stopped
    /// blade or point (mark 0) is gone, like a removed one, for the 95%
    /// rule; one crushed by a blunt blow (a dent code) is not. Blade-
    /// crushed and removed voxels add up.
    #[test]
    fn a_blade_crushed_brain_is_gone() {
        let db0 = spawned();
        let all = db0.read(|r| voxels_of(r, PLAYER, None, Tissue::Brain));
        let n = all.len();
        let most = n - (950 * n).div_ceil(1000);
        let state = |crushed: usize, mark: u8, removed: usize| {
            let db = spawned();
            db.write(|tx| {
                for (key, _) in &all[..crushed] {
                    tx.voxels.update(key, |v| {
                        v.state = VoxelState::Crushed;
                        v.mark = mark;
                    })?;
                }
                for (key, _) in &all[crushed..crushed + removed] {
                    tx.voxels.remove(key)?;
                }
                Ok(())
            })
            .unwrap();
            let (_, caps) = bits_of(&db, PLAYER);
            (has(caps, ALIVE), has(caps, CONSCIOUS))
        };
        assert!(most >= 2, "brain {n}");
        // blade crush (mark 0)
        assert_eq!(state(most, 0, 0), (true, true), "{most} blade-crushed");
        assert_eq!(state(most + 1, 0, 0), (false, false));
        assert_eq!(state(most - 1, 0, 1), (true, true));
        assert_eq!(state(most, 0, 1), (false, false));
        // blunt crush (dent codes 1 and 26) is still there
        for mark in [1, 26] {
            assert_eq!(state(most + 1, mark, 0), (true, true), "mark {mark}");
        }
    }

    /// The owner: only a charged blow to the head kills. A crushed brain
    /// kills only once less than 27% of it is left intact (crushed and
    /// removed voxels both count against that), at exact counts; below
    /// half intact the body is alive but not conscious, and still grasps.
    #[test]
    fn a_crushed_brain_kills_only_when_little_is_left() {
        let db0 = spawned();
        let all = db0.read(|r| voxels_of(r, PLAYER, None, Tissue::Brain));
        let n = all.len();
        // the most voxels that may be lost and still keep pm of n intact
        let most = |pm: usize| n - (pm * n).div_ceil(1000);
        let state = |crushed: usize, removed: usize| {
            let db = spawned();
            db.write(|tx| {
                for (key, _) in &all[..crushed] {
                    tx.voxels.update(key, |v| {
                        // a blunt crush (a dent code)
                        v.state = VoxelState::Crushed;
                        v.mark = 7;
                    })?;
                }
                for (key, _) in &all[crushed..crushed + removed] {
                    tx.voxels.remove(key)?;
                }
                Ok(())
            })
            .unwrap();
            let (_, caps) = bits_of(&db, PLAYER);
            (
                has(caps, ALIVE),
                has(caps, CONSCIOUS),
                has(caps, GRASP_RIGHT),
            )
        };
        let sound = most(270);
        let half = most(500);
        assert!(half < sound, "brain {n}");
        assert_eq!(state(half, 0), (true, true, true), "{half} crushed");
        assert_eq!(
            state(half + 1, 0),
            (true, false, true),
            "{} crushed",
            half + 1
        );
        assert_eq!(state(sound, 0), (true, false, true), "{sound} crushed");
        assert_eq!(
            state(sound + 1, 0),
            (false, false, false),
            "{} crushed",
            sound + 1
        );
        // removed voxels count against it too, alongside their own limit
        let r = most(950);
        assert_eq!(state(sound - r, r), (true, false, true));
        assert_eq!(state(sound + 1 - r, r), (false, false, false));
    }

    #[test]
    fn views_update_in_the_same_commit() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone, 600);
        let (before, during) = db
            .write(|tx| {
                for (k, _) in &gone {
                    tx.voxels.remove(k)?;
                }
                let held = held_in(tx, PLAYER)?;
                let during = read_in(tx, PLAYER)?;
                assert_eq!(held, during.1);
                Ok((read(&tx.read(), PLAYER)?, during))
            })
            .unwrap();
        assert_eq!(before, (ALL_PARTS, ALL_CAPS));
        assert!(!has(during.1, GRASP_LEFT));
        assert_eq!(during.0, ALL_PARTS & !(1 << LOWER_LEFT_ARM));
        assert_eq!(bits_of(&db, PLAYER), during);
    }

    /// Each body's rows stand alone: a view keyed by part or tissue
    /// without the body would mix the clone's losses with the player's.
    #[test]
    fn bodies_do_not_leak() {
        let db = spawned();
        let gone = some_of(&db, CLONE, None, Tissue::Heart, 1000);
        remove(&db, &gone);
        let gone = some_of(&db, CLONE, Some(LOWER_LEFT_ARM), Tissue::Bone, 1000);
        remove(&db, &gone);
        // less than half: the player's forearm still works, though pooled
        // with the clone's it would be 30% of the pair's bone
        let gone = some_of(&db, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone, 400);
        remove(&db, &gone);

        let (parts, caps) = bits_of(&db, CLONE);
        assert_eq!(parts, ALL_PARTS & !(1 << LOWER_LEFT_ARM));
        // a body that is not alive grasps and stands with nothing (ruling
        // Q27), though its other parts still work
        assert_eq!(caps, EYES_ONLY);
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
        db.read(|r| {
            let bone = |body| r.bone_ok.get(&(body, LOWER_LEFT_ARM)).unwrap();
            assert_eq!((bone(PLAYER), bone(CLONE)), (Some(true), Some(false)));
            let heart = |body| r.organs.get(&(body, Tissue::Heart)).unwrap();
            assert_eq!(heart(CLONE), Some(0));
            assert!(heart(PLAYER).is_some_and(|n| n > 0));
        });
    }

    /// `(part, count of its Bone voxels)` for every part of `body`.
    fn bone_counts(db: &Db<Arena>, body: BodyId) -> Vec<(PartIx, usize)> {
        db.read(|r| {
            (0..16)
                .map(|part| (part, voxels_of(r, body, Some(part), Tissue::Bone).len()))
                .collect()
        })
    }

    #[test]
    fn exactly_half_the_bone_still_works() {
        let db = spawned();
        let (part, n) = bone_counts(&db, PLAYER)
            .into_iter()
            .find(|&(_, n)| n > 0 && n % 2 == 0)
            .expect("a part with an even count of Bone voxels");
        let all = db.read(|r| voxels_of(r, PLAYER, Some(part), Tissue::Bone));
        remove(&db, &all[..n / 2]);
        db.read(|r| {
            assert_eq!(r.part_works.get(&(PLAYER, part)).unwrap(), Some(true));
        });
        remove(&db, &all[n / 2..n / 2 + 1]);
        db.read(|r| {
            assert_eq!(r.part_works.get(&(PLAYER, part)).unwrap(), Some(false));
        });
    }

    #[test]
    fn a_part_with_no_bone_needs_only_signal() {
        let db = spawned();
        let bone = db.read(|r| voxels_of(r, PLAYER, Some(LOWER_LEFT_ARM), Tissue::Bone));
        assert!(!bone.is_empty());
        db.write(|tx| {
            tx.baseline
                .remove(&(PLAYER, LOWER_LEFT_ARM, Tissue::Bone))?;
            for (k, _) in &bone {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        db.read(|r| {
            assert_eq!(r.bone_ok.get(&(PLAYER, LOWER_LEFT_ARM)).unwrap(), None);
            assert_eq!(
                r.part_works.get(&(PLAYER, LOWER_LEFT_ARM)).unwrap(),
                Some(true)
            );
        });
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
    }

    #[test]
    fn respawn_restores_everything() {
        let db = spawned();
        let gone = some_of(&db, PLAYER, None, Tissue::Brain, 1000);
        remove(&db, &gone);
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(bits_of(&db, PLAYER), (ALL_PARTS, ALL_CAPS));
    }

    #[test]
    fn an_unknown_body_can_do_nothing() {
        let db = spawned();
        assert_eq!(bits_of(&db, 99), (0, 0));
    }
    /// Release-mode timing of one commit removing 300 voxels from three
    /// parts: `cargo test -p duel --release -- --ignored strike_sized_commit_time --nocapture`.
    #[test]
    #[ignore]
    fn strike_sized_commit_time() {
        use crate::schema::{PartIx, VoxelKey};
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        let pick = |part: PartIx| -> Vec<VoxelKey> {
            let key = |v| VoxelKey {
                body: 1,
                part,
                x: v,
                y: v,
                z: v,
            };
            db.read(|r| {
                r.voxels
                    .range(key(i16::MIN)..=key(i16::MAX))
                    .take(100)
                    .map(|row| row.unwrap().0)
                    .collect()
            })
        };
        let mut gone = pick(2);
        gone.extend(pick(5));
        gone.extend(pick(12));
        assert_eq!(gone.len(), 300);
        let mut times = Vec::new();
        for _ in 0..30 {
            crate::bodies::spawn(&db, 1, "player").unwrap();
            let t = std::time::Instant::now();
            db.write(|tx| {
                for k in &gone {
                    tx.voxels.remove(k)?;
                }
                Ok(())
            })
            .unwrap();
            times.push(t.elapsed());
        }
        times.sort();
        println!(
            "300-voxel commit: min {:?} median {:?} max {:?}",
            times[0],
            times[times.len() / 2],
            times[times.len() - 1]
        );
    }
}
