//! The 16 parts of the combatant: ids, rig hierarchy and pivots, and the
//! paperdoll body built from their voxels.
//!
//! Lengths are millimetres. y is up, x is the body's left (+) to right (−),
//! z is forward (+). A part's `pivot` is where it hinges, in its rig
//! parent's frame (for the rig root, `hips`, in the body frame with the
//! floor at y = 0). Pivots are the sculpt's joint centres snapped to the
//! voxel grid, so every voxel has integer coordinates in its part's frame.
//! Rest pose: standing, arms hanging slightly away from the sides.

use paperdoll::{AcceptToken, Body, Element, Endpoint, InsertVessel, Json, Side, Vessel};

use crate::schema::PartIx;
use crate::sculpt;
use crate::voxels::{self, GRID_Y0, VOXEL_MM};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Part {
    pub id: &'static str,
    pub rig_parent: Option<PartIx>,
    pub pivot: [i32; 3],
    pub nerve: bool,
}

pub const HEAD: PartIx = 0;
pub const NECK: PartIx = 1;
pub const TORSO: PartIx = 2;
pub const HIPS: PartIx = 3;
pub const UPPER_LEFT_ARM: PartIx = 4;
pub const LOWER_LEFT_ARM: PartIx = 5;
pub const LEFT_HAND: PartIx = 6;
pub const LEFT_FINGERS: PartIx = 7;
pub const UPPER_RIGHT_ARM: PartIx = 8;
pub const LOWER_RIGHT_ARM: PartIx = 9;
pub const RIGHT_HAND: PartIx = 10;
pub const RIGHT_FINGERS: PartIx = 11;
pub const LEFT_LEG: PartIx = 12;
pub const LEFT_FOOT: PartIx = 13;
pub const RIGHT_LEG: PartIx = 14;
pub const RIGHT_FOOT: PartIx = 15;

/// To the nearest multiple of `VOXEL_MM`, halves away from zero (so
/// mirrored joints snap to mirrored cells).
const fn snap(v: i32) -> i32 {
    let half = VOXEL_MM / 2;
    if v >= 0 {
        (v + half) / VOXEL_MM * VOXEL_MM
    } else {
        -((-v + half) / VOXEL_MM * VOXEL_MM)
    }
}

/// To the nearest voxel centre: y centres sit `GRID_Y0` above multiples
/// of `VOXEL_MM`, so the lowest row of voxels rests on the floor.
const fn on_grid(j: [i32; 3]) -> [i32; 3] {
    [snap(j[0]), snap(j[1] - GRID_Y0) + GRID_Y0, snap(j[2])]
}

const fn mirrored(j: [i32; 3]) -> [i32; 3] {
    [-j[0], j[1], j[2]]
}

/// Every part's pivot in the body frame, rest pose, in `PARTS` order.
#[rustfmt::skip]
const BODY_PIVOTS: [[i32; 3]; 16] = [
    on_grid(sculpt::SKULL_BASE),
    on_grid(sculpt::NECK_BASE),
    on_grid(sculpt::WAIST),
    on_grid(sculpt::PELVIS),
    on_grid(sculpt::SHOULDER),
    on_grid(sculpt::ELBOW),
    on_grid(sculpt::WRIST),
    on_grid(sculpt::KNUCKLES),
    mirrored(on_grid(sculpt::SHOULDER)),
    mirrored(on_grid(sculpt::ELBOW)),
    mirrored(on_grid(sculpt::WRIST)),
    mirrored(on_grid(sculpt::KNUCKLES)),
    on_grid(sculpt::HIP),
    on_grid(sculpt::ANKLE),
    mirrored(on_grid(sculpt::HIP)),
    mirrored(on_grid(sculpt::ANKLE)),
];

/// A man's part's pivot in the body frame, rest pose: on the voxel grid.
const fn man_pivot(ix: PartIx) -> [i32; 3] {
    BODY_PIVOTS[ix as usize]
}

/// A part's pivot in the body frame, rest pose: on the voxel grid (a
/// creature's part's too: `plan.rs`).
pub fn body_pivot(ix: PartIx) -> [i32; 3] {
    match BODY_PIVOTS.get(usize::from(ix)) {
        Some(at) => *at,
        None => {
            let c = origins()[usize::from(ix)].expect("a part that is one").map(|v| v * VOXEL_MM);
            [c[0], c[1] + GRID_Y0, c[2]]
        }
    }
}

/// Every part's joint in the body's grid at rest, by its number, a man's
/// and every creature's; none for a number no part has.
pub fn origins() -> &'static [Option<[i32; 3]>; crate::plan::PART_IDS] {
    static ALL: std::sync::OnceLock<[Option<[i32; 3]>; crate::plan::PART_IDS]> = std::sync::OnceLock::new();
    ALL.get_or_init(|| std::array::from_fn(|ix| match BODY_PIVOTS.get(ix) {
        Some(at) => Some(voxels::cell_of(*at)),
        None => crate::plan::of_part(ix as PartIx).and_then(|p| p.part(ix as PartIx)).map(|p| p.cell),
    }))
}

/// What a part hangs from (a man's or a creature's).
pub fn parent_of(ix: PartIx) -> Option<PartIx> {
    match PARTS.get(usize::from(ix)) {
        Some(p) => p.rig_parent,
        None => crate::plan::of_part(ix)?.part(ix)?.parent,
    }
}

/// Whether a part has a nerve of its own (a man's or a creature's).
pub fn nerved(ix: PartIx) -> bool {
    match PARTS.get(usize::from(ix)) {
        Some(p) => p.nerve,
        None => crate::plan::of_part(ix).and_then(|p| p.part(ix)).is_none_or(|p| p.nerve),
    }
}

/// A part's name; "?" for a number no part has.
pub fn name_of(ix: PartIx) -> &'static str {
    match PARTS.get(usize::from(ix)) {
        Some(p) => p.id,
        None => crate::plan::of_part(ix).and_then(|p| p.part(ix)).map_or("?", |p| p.name.as_str()),
    }
}

const fn part(id: &'static str, ix: PartIx, rig_parent: Option<PartIx>, nerve: bool) -> Part {
    let at = man_pivot(ix);
    let pivot = match rig_parent {
        Some(p) => {
            let up = man_pivot(p);
            [at[0] - up[0], at[1] - up[1], at[2] - up[2]]
        }
        None => at,
    };
    Part {
        id,
        rig_parent,
        pivot,
        nerve,
    }
}

/// In the order of the plan's Global Constraints; a part's index is its
/// `PartIx`. `nerve`: the part holds Nerve (the cord runs from the brain
/// through head, neck and torso to the hips; branches reach the hands and
/// the ankles; fingers and feet have none).
#[rustfmt::skip]
pub const PARTS: [Part; 16] = [
    part("head", HEAD, Some(NECK), true),
    part("neck", NECK, Some(TORSO), true),
    part("torso", TORSO, Some(HIPS), true),
    part("hips", HIPS, None, true),
    part("upper-left-arm", UPPER_LEFT_ARM, Some(TORSO), true),
    part("lower-left-arm", LOWER_LEFT_ARM, Some(UPPER_LEFT_ARM), true),
    part("left-hand", LEFT_HAND, Some(LOWER_LEFT_ARM), true),
    part("left-fingers", LEFT_FINGERS, Some(LEFT_HAND), false),
    part("upper-right-arm", UPPER_RIGHT_ARM, Some(TORSO), true),
    part("lower-right-arm", LOWER_RIGHT_ARM, Some(UPPER_RIGHT_ARM), true),
    part("right-hand", RIGHT_HAND, Some(LOWER_RIGHT_ARM), true),
    part("right-fingers", RIGHT_FINGERS, Some(RIGHT_HAND), false),
    part("left-leg", LEFT_LEG, Some(HIPS), true),
    part("left-foot", LEFT_FOOT, Some(LEFT_LEG), false),
    part("right-leg", RIGHT_LEG, Some(HIPS), true),
    part("right-foot", RIGHT_FOOT, Some(RIGHT_LEG), false),
];

/// Paperdoll topology, copied from the viewer's combatant document:
/// (part, neighbour it hangs from, the neighbour's side it attaches to).
/// The part's own port is on the opposite side. Breadth-first from `torso`.
#[rustfmt::skip]
const ATTACHMENTS: [(PartIx, PartIx, Side); 15] = [
    (NECK, TORSO, Side::Top),
    (UPPER_LEFT_ARM, TORSO, Side::Left),
    (UPPER_RIGHT_ARM, TORSO, Side::Right),
    (HIPS, TORSO, Side::Bottom),
    (HEAD, NECK, Side::Top),
    (LOWER_LEFT_ARM, UPPER_LEFT_ARM, Side::Left),
    (LOWER_RIGHT_ARM, UPPER_RIGHT_ARM, Side::Right),
    (LEFT_LEG, HIPS, Side::Left),
    (RIGHT_LEG, HIPS, Side::Right),
    (LEFT_HAND, LOWER_LEFT_ARM, Side::Left),
    (RIGHT_HAND, LOWER_RIGHT_ARM, Side::Right),
    (LEFT_FINGERS, LEFT_HAND, Side::Left),
    (RIGHT_FINGERS, RIGHT_HAND, Side::Right),
    (LEFT_FOOT, LEFT_LEG, Side::Bottom),
    (RIGHT_FOOT, RIGHT_LEG, Side::Bottom),
];

pub const ROOT: &str = "torso";

pub fn part_ix(id: &str) -> Option<PartIx> {
    PARTS.iter().position(|p| p.id == id).map(|i| i as PartIx)
}

/// What every vessel accepts: tissue, and items (armour, later).
pub fn accepts() -> Vec<AcceptToken> {
    vec![
        AcceptToken {
            kind: "tissue".into(),
            ty: None,
        },
        AcceptToken {
            kind: "item".into(),
            ty: None,
        },
    ]
}

/// A tissue element as it appears in a vessel's `contains`.
pub fn tissue_element(tissue: crate::schema::Tissue, data: Option<Json>) -> Element {
    let name = voxels::tissue_name(tissue);
    Element {
        kind: "tissue".into(),
        ty: Some(name.into()),
        id: Some(name.into()),
        data,
        body: None,
    }
}

/// The combatant as a paperdoll body: one vessel per part, wired as in the
/// viewer's combatant document, each containing one element per tissue its
/// voxels hold, outermost first.
pub fn body() -> Body {
    body_of(voxels::fills())
}

/// [`body`] from fills already computed, one per part in `PARTS` order.
pub fn body_of(fills: &[voxels::Fill]) -> Body {
    let empty = || Vessel {
        accepts: Some(accepts()),
        contains: vec![],
        ports: Default::default(),
    };
    let mut body = Body {
        root: ROOT.into(),
        vessels: [(ROOT.to_string(), empty())].into(),
    };
    for (child, parent, side) in ATTACHMENTS {
        let at = Endpoint {
            vessel: PARTS[parent as usize].id.into(),
            side,
        };
        let options = InsertVessel {
            id: Some(PARTS[child as usize].id.into()),
            at: Some(at),
        };
        body = paperdoll::insert_vessel(&body, empty(), options)
            .expect("anatomy attachments are valid")
            .0;
    }
    for (p, fill) in PARTS.iter().zip(fills) {
        for tissue in voxels::tissues_in(fill) {
            body = paperdoll::insert_element(&body, p.id, tissue_element(tissue, None), None)
                .expect("tissue elements are accepted and unique")
        }
    }
    body
}

/// The rig for the client: `[{"id", "parent", "pivot": [x, y, z]}, ...]`
/// in `PARTS` order, `parent` null for the rig root.
pub fn anatomy_json() -> Json {
    Json::Arr(
        PARTS
            .iter()
            .map(|p| {
                let parent = match p.rig_parent {
                    Some(ix) => Json::Str(PARTS[ix as usize].id.into()),
                    None => Json::Null,
                };
                Json::Obj(vec![
                    ("id".into(), Json::Str(p.id.into())),
                    ("parent".into(), parent),
                    (
                        "pivot".into(),
                        Json::Arr(p.pivot.iter().map(|&v| Json::Int(v.into())).collect()),
                    ),
                ])
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    use crate::voxels::VOXEL_MM;

    #[test]
    fn anatomy_body_is_valid_paperdoll() {
        let body = body();
        assert_eq!(paperdoll::validate(&body), vec![]);
        assert_eq!(body.vessels.len(), 16);
        assert_eq!(body.root, "torso");
    }

    #[test]
    fn ports_follow_the_combatant_document() {
        let body = body();
        let port = |v: &str, s: Side| {
            let e = &body.vessels[v].ports[&s];
            (e.vessel.clone(), e.side)
        };
        assert_eq!(
            port("torso", Side::Left),
            ("upper-left-arm".into(), Side::Right)
        );
        assert_eq!(port("hips", Side::Left), ("left-leg".into(), Side::Right));
        assert_eq!(
            port("left-leg", Side::Bottom),
            ("left-foot".into(), Side::Top)
        );
        assert_eq!(
            port("right-hand", Side::Right),
            ("right-fingers".into(), Side::Left)
        );
        assert_eq!(port("head", Side::Bottom), ("neck".into(), Side::Top));
        let ports: usize = body.vessels.values().map(|v| v.ports.len()).sum();
        assert_eq!(ports, 30);
    }

    #[test]
    fn part_ix_finds_every_part() {
        for (i, p) in PARTS.iter().enumerate() {
            assert_eq!(part_ix(p.id), Some(i as PartIx));
        }
        assert_eq!(part_ix("tail"), None);
        assert_eq!(PARTS.iter().filter(|p| p.rig_parent.is_none()).count(), 1);
        assert_eq!(PARTS[HIPS as usize].rig_parent, None);
    }

    type Cell = [i32; 3];

    fn ix(id: &str) -> PartIx {
        part_ix(id).unwrap()
    }

    /// A body-space pivot as a grid cell.
    fn pivot_cell(id: &str) -> Cell {
        voxels::cell_of(body_pivot(ix(id)))
    }

    /// The client's contract, read from what `anatomy_json()` emits: one
    /// root; every other part's pivot (relative to its parent) a whole
    /// number of voxels on every axis; the root's pivot whole voxels in x
    /// and z, and whole voxels plus `GRID_Y0` in y (the rows sit half a
    /// voxel up so the soles rest on the floor).
    #[test]
    fn pivots_are_on_the_grid() {
        let Json::Arr(rig) = anatomy_json() else {
            panic!("array")
        };
        let field = |part: &Json, key: &str| -> Json {
            let Json::Obj(members) = part else {
                panic!("object")
            };
            members.iter().find(|(k, _)| k == key).expect(key).1.clone()
        };
        let mut roots = 0;
        for part in &rig {
            let Json::Arr(pivot) = field(part, "pivot") else {
                panic!("pivot array")
            };
            let pivot: Vec<i64> = pivot
                .iter()
                .map(|v| match v {
                    Json::Int(n) => *n,
                    other => panic!("pivot component {other:?}"),
                })
                .collect();
            assert_eq!(pivot.len(), 3);
            let v = i64::from(VOXEL_MM);
            let whole = |n: i64| n % v == 0;
            if field(part, "parent") == Json::Null {
                roots += 1;
                let y0 = i64::from(voxels::GRID_Y0);
                assert!(
                    whole(pivot[0]) && whole(pivot[1] - y0) && whole(pivot[2]),
                    "root pivot {pivot:?}"
                );
            } else {
                assert!(pivot.iter().all(|&n| whole(n)), "{part:?}");
            }
        }
        assert_eq!(roots, 1);
        // and the emitted pivots are the ones the voxels were placed with
        for (i, p) in PARTS.iter().enumerate() {
            let up = p.rig_parent.map_or([0; 3], body_pivot);
            assert_eq!(
                [0, 1, 2].map(|a| up[a] + p.pivot[a]),
                body_pivot(i as PartIx)
            );
        }
    }

    #[test]
    fn rest_pose_height() {
        let cells = voxels::placed();
        // cube faces in tenths of a mm: half a voxel each side of a centre
        let face =
            |row: i32, side: i32| 10 * (row * VOXEL_MM + voxels::GRID_Y0) + side * 5 * VOXEL_MM;
        let top = face(cells.iter().map(|(_, c, _)| c[1]).max().unwrap(), 1);
        let low = face(cells.iter().map(|(_, c, _)| c[1]).min().unwrap(), -1);
        assert!(
            (17000..=19000).contains(&top),
            "top of head at {top} tenths of a mm"
        );
        // on the floor: at most half a mm off, from rounding half a voxel
        assert!((-5..=0).contains(&low), "soles at {low} tenths of a mm");
    }

    /// Body-space cells, optionally of one part only.
    fn cells_of(part: Option<&str>) -> Vec<Cell> {
        voxels::placed()
            .into_iter()
            .filter(|(p, _, _)| part.is_none_or(|id| *p == ix(id)))
            .map(|(_, c, _)| c)
            .collect()
    }

    /// The width in cells of the unbroken run of x columns (seen from the
    /// front, any z) at row `y` that contains column `x0`; 0 if empty.
    fn run(cells: &[Cell], y: i32, x0: i32) -> i32 {
        span(cells, y, x0).map_or(0, |(lo, hi)| hi - lo + 1)
    }

    /// The first and last column of that run, if column `x0` is filled.
    fn span(cells: &[Cell], y: i32, x0: i32) -> Option<(i32, i32)> {
        let xs: BTreeSet<i32> = cells.iter().filter(|c| c[1] == y).map(|c| c[0]).collect();
        if !xs.contains(&x0) {
            return None;
        }
        let hi = (x0..).take_while(|x| xs.contains(x)).last()?;
        let lo = (i32::MIN..=x0)
            .rev()
            .take_while(|x| xs.contains(x))
            .last()?;
        Some((lo, hi))
    }

    /// Extent in cells along `axis` of the cells at row `y`; 0 if none.
    fn extent(cells: &[Cell], y: i32, axis: usize) -> i32 {
        let vs: Vec<i32> = cells
            .iter()
            .filter(|c| c[1] == y)
            .map(|c| c[axis])
            .collect();
        match (vs.iter().min(), vs.iter().max()) {
            (Some(lo), Some(hi)) => hi - lo + 1,
            _ => 0,
        }
    }

    /// A length in whole voxels, rounded: 80 mm is 4 at 20 mm, 3 at 25, 5 at 15.
    fn rows(mm: i32) -> i32 {
        (mm + VOXEL_MM / 2) / VOXEL_MM
    }

    #[test]
    fn silhouette_is_sculpted() {
        let all = cells_of(None);
        let shoulder = pivot_cell("upper-left-arm")[1];
        let hip = pivot_cell("left-leg");
        let ankle = pivot_cell("left-foot")[1];
        let width = |y: i32| run(&all, y, 0);

        let shoulders = width(shoulder);
        let hips = width(hip[1]);
        let (waist_y, waist) = (hip[1] + 1..shoulder)
            .map(|y| (y, width(y)))
            .min_by_key(|&(y, w)| (w, -y))
            .unwrap();
        assert!(
            shoulders > hips && hips > waist,
            "shoulders {shoulders}, hips {hips}, waist {waist} (row {waist_y})"
        );

        let chest_y = shoulder - (shoulder - pivot_cell("torso")[1]) / 3;
        let centre: Vec<Cell> = all.iter().copied().filter(|c| c[0] == 0).collect();
        let (chest, waist_depth) = (extent(&centre, chest_y, 2), extent(&centre, waist_y, 2));
        assert!(
            chest > waist_depth,
            "chest depth {chest}, waist depth {waist_depth}"
        );

        // the shoulders slope from the neck: from the widest shoulder row
        // up to the first row back at neck width takes at least 100 mm (5
        // rows at 20 mm), and no row is more than 4 voxels (2 per side)
        // wider than the row above it; seen from the front, the slope's
        // run per row does not depend on the voxel size
        let neck_mid = (pivot_cell("neck")[1] + pivot_cell("head")[1]) / 2;
        let neck_w = width(neck_mid);
        let (widest, _) = (shoulder - rows(60)..=neck_mid)
            .map(|y| (y, width(y)))
            .max_by_key(|&(y, w)| (w, y))
            .unwrap();
        let top = (widest..=neck_mid).find(|&y| width(y) <= neck_w).unwrap();
        let slope: Vec<i32> = (widest..=top).map(width).collect();
        assert!(
            top - widest >= rows(100),
            "a short shoulder slope: {slope:?}"
        );
        assert!(
            slope.windows(2).all(|w| w[0] - w[1] <= 4),
            "a step in the shoulder slope: {slope:?}"
        );
        // a modest deltoid: the widest shoulder row stands at least one
        // voxel out past the upper arm (its own part) 80 mm below it
        let arm_outer = cells_of(Some("upper-left-arm"))
            .iter()
            .filter(|c| c[1] == widest - rows(80))
            .map(|c| c[0])
            .max()
            .unwrap();
        let shoulder_outer = span(&all, widest, 0).unwrap().1;
        assert!(
            shoulder_outer > arm_outer,
            "the shoulder (to {shoulder_outer}) does not stand past the arm (to {arm_outer})"
        );

        // a V: the torso just under the armpit (the torso part alone: the
        // arm hangs against it) is at least 80 mm (4 voxels at 20 mm) wider
        // than the waist; the waist is 0.44 to 0.62 of the shoulders (at
        // 20 mm: 13 of 27; see the round 3 report on why not 0.55)
        let torso = cells_of(Some("torso"));
        let under = (shoulder - rows(160)..=shoulder - rows(60))
            .map(|y| extent(&torso, y, 0))
            .max()
            .unwrap();
        assert!(
            under - waist >= rows(80),
            "under the armpit {under}, waist {waist}"
        );
        let ratio = f64::from(waist) / f64::from(shoulders);
        assert!(
            (0.44..=0.62).contains(&ratio),
            "waist {waist} / shoulders {shoulders}"
        );

        // the arm, by its own parts: a deltoid cap that stands out past the
        // upper arm below it for at least 80 mm of height; the upper arm
        // narrowing from the biceps to the elbow by 40 mm; the forearm from
        // its belly to the wrist by 20 mm
        let upper = cells_of(Some("upper-left-arm"));
        let lower = cells_of(Some("lower-left-arm"));
        let elbow = pivot_cell("lower-left-arm")[1];
        let wrist = pivot_cell("left-hand")[1];
        let mid = (shoulder + elbow) / 2;
        let biceps = (elbow + 2..=mid)
            .map(|y| extent(&upper, y, 0))
            .max()
            .unwrap();
        let cap = (mid + 1..=shoulder + rows(100))
            .filter(|&y| extent(&upper, y, 0) > biceps)
            .count() as i32;
        assert!(
            cap >= rows(80),
            "the deltoid is wider than the biceps over {cap} rows"
        );

        let at_elbow = extent(&upper, elbow + 1, 0);
        // whole voxels, rounded down: a buried bone or nerve cell has solid
        // cells either side, so no elbow is under 3 voxels, which at 25 mm
        // leaves room for 1 voxel of taper, not 2
        assert!(
            biceps - at_elbow >= 40 / VOXEL_MM,
            "upper arm {biceps} to elbow {at_elbow}"
        );
        let belly = (wrist + (elbow - wrist) / 2..elbow)
            .map(|y| extent(&lower, y, 0))
            .max()
            .unwrap();
        let at_wrist = extent(&lower, wrist + 1, 0);
        assert!(
            belly - at_wrist >= rows(20),
            "forearm {belly} to wrist {at_wrist}"
        );

        // the hand is a paddle broader than the wrist, seen from the front
        let hand = cells_of(Some("left-hand"));
        let forearm = cells_of(Some("lower-left-arm"));
        let wrist_row = pivot_cell("left-hand")[1] + 1;
        let wrist = extent(&forearm, wrist_row, 0);
        let palm = hand.iter().map(|c| c[1]).collect::<BTreeSet<_>>();
        let palm = palm.iter().map(|&y| extent(&hand, y, 0)).max().unwrap();
        assert!(palm > wrist, "hand {palm}, wrist {wrist}");

        let head = cells_of(Some("head"));
        let head_rows: BTreeSet<i32> = head.iter().map(|c| c[1]).collect();
        let head_width = |y: i32| extent(&head, y, 0);
        let widest = *head_rows
            .iter()
            .max_by_key(|&&y| (head_width(y), y))
            .unwrap();
        let narrowest_lower = *head_rows
            .iter()
            .filter(|&&y| y < widest)
            .min_by_key(|&&y| (head_width(y), y))
            .unwrap();
        assert!(head_width(narrowest_lower) < head_width(widest));
        let neck_y = (pivot_cell("neck")[1] + pivot_cell("head")[1]) / 2;
        assert!(
            width(neck_y) < head_width(widest),
            "neck {} vs head {}",
            width(neck_y),
            head_width(widest)
        );
        // the jaw, just above the skull base, is narrower than the cranium
        let jaw = width(pivot_cell("head")[1] + 1);
        assert!(
            (jaw + 1) * VOXEL_MM <= head_width(widest) * VOXEL_MM,
            "jaw {jaw} vs cranium {}",
            head_width(widest)
        );

        // thigh top 80 mm below the hip joint; knee halfway to the ankle
        let leg = cells_of(Some("left-leg"));
        let thigh = run(&leg, hip[1] - 80 / VOXEL_MM, hip[0]);
        let knee = run(&leg, (hip[1] + ankle) / 2, hip[0]);
        assert!(
            thigh - knee >= rows(60),
            "thigh {thigh}, knee {knee}: the thigh tapers by 3 voxels at 20 mm"
        );
        // the thigh tapers steadily to just above the knee
        let knee_y = (hip[1] + ankle) / 2;
        for y in knee_y + rows(80)..hip[1] - 80 / VOXEL_MM {
            assert!(
                run(&leg, y, hip[0]) <= run(&leg, y + 1, hip[0]),
                "thigh widens going down at row {y}"
            );
        }
        // a calf wider from the front than the leg just below the knee, and
        // an ankle at least 80 mm (4 voxels at 20 mm) wide
        let calf_w = (ankle + 2..knee_y)
            .map(|y| extent(&leg, y, 0))
            .max()
            .unwrap();
        let below_knee = extent(&leg, knee_y - rows(40), 0);
        assert!(
            calf_w > below_knee,
            "calf {calf_w}, below the knee {below_knee}"
        );
        let ankle_w = extent(&leg, ankle + 2, 0);
        assert!(ankle_w >= rows(80), "ankle {ankle_w}");

        // nothing on the midline below the crotch: the legs stand apart
        let crotch = (0..hip[1]).rev().find(|&y| width(y) == 0).unwrap();
        assert!(
            (0..=crotch).all(|y| width(y) == 0),
            "midline below the crotch"
        );

        let calf = extent(&leg, ankle + (hip[1] - ankle) / 4, 2);
        let ankle_depth = extent(&leg, ankle + 2, 2);
        assert!(calf > ankle_depth, "calf {calf}, ankle {ankle_depth}");
        let foot = cells_of(Some("left-foot"));
        let zs = foot.iter().map(|c| c[2]);
        let foot_len = zs.clone().max().unwrap() - zs.min().unwrap() + 1;
        assert!(
            foot_len > 2 * ankle_depth,
            "foot {foot_len}, ankle {ankle_depth}"
        );
    }

    /// `cargo test -p duel print_body -- --ignored --nocapture`: front and
    /// side silhouettes (one character per voxel), the z = 0 cross-section
    /// by tissue, and the counts, for looking at the shape without a browser.
    #[test]
    #[ignore]
    fn print_body() {
        use crate::schema::Tissue;
        let placed = voxels::placed();
        let range = |a: usize| {
            let vs = placed.iter().map(|(_, c, _)| c[a]);
            (vs.clone().min().unwrap(), vs.max().unwrap())
        };
        let ((x0, x1), (y0, y1), (z0, z1)) = (range(0), range(1), range(2));
        let filled: BTreeSet<Cell> = placed.iter().map(|(_, c, _)| *c).collect();
        println!(
            "front (facing the viewer: the body's right on the page's left), {VOXEL_MM} mm voxels:"
        );
        for y in (y0..=y1).rev() {
            let row: String = (x0..=x1)
                .map(|x| {
                    if (z0..=z1).any(|z| filled.contains(&[x, y, z])) {
                        '#'
                    } else {
                        ' '
                    }
                })
                .collect();
            println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
        }
        println!("side (facing right, +z to the right):");
        for y in (y0..=y1).rev() {
            let row: String = (z0..=z1)
                .map(|z| {
                    if (x0..=x1).any(|x| filled.contains(&[x, y, z])) {
                        '#'
                    } else {
                        ' '
                    }
                })
                .collect();
            println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
        }
        let letter = |t: Tissue| match t {
            Tissue::Skin => 's',
            Tissue::Fat => 'f',
            Tissue::Muscle => 'm',
            Tissue::Bone => 'B',
            Tissue::Nerve => 'N',
            Tissue::Brain => 'O',
            Tissue::Heart => 'H',
            Tissue::Lung => 'L',
            Tissue::Gut => 'g',
            Tissue::Armor => 'A',
            Tissue::EyeLeft | Tissue::EyeRight => 'e',
            Tissue::Artery => 'a',
            Tissue::Stomach => 'S',
            Tissue::Intestine => 'i',
            Tissue::Liver => 'V',
            Tissue::Spleen => 'P',
            Tissue::Tendon => 't',
            Tissue::Sense => 'n',
        };
        let at: std::collections::BTreeMap<Cell, Tissue> =
            placed.iter().map(|(_, c, t)| (*c, *t)).collect();
        println!(
            "front cross-section at z = 0 \
             (s skin, f fat, m muscle, B bone, N nerve, O brain, H heart, L lung, g gut, e eye, a artery):"
        );
        for y in (y0..=y1).rev() {
            let row: String = (x0..=x1)
                .map(|x| at.get(&[x, y, 0]).map_or(' ', |t| letter(*t)))
                .collect();
            println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
        }
        println!("side cross-section at x = 0:");
        for y in (y0..=y1).rev() {
            let row: String = (z0..=z1)
                .map(|z| at.get(&[0, y, z]).map_or(' ', |t| letter(*t)))
                .collect();
            println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
        }
        println!("left-arm cross-section at the shoulder pivot's z:");
        let sz = body_pivot(UPPER_LEFT_ARM)[2] / VOXEL_MM;
        for y in (y0..=y1).rev() {
            let row: String = (0..=x1)
                .map(|x| at.get(&[x, y, sz]).map_or(' ', |t| letter(*t)))
                .collect();
            if !row.trim().is_empty() {
                println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
            }
        }
        for (name, ids) in [
            (
                "left arm alone, front (upper arm, lower arm, hand, fingers)",
                &[
                    "upper-left-arm",
                    "lower-left-arm",
                    "left-hand",
                    "left-fingers",
                ][..],
            ),
            (
                "left leg alone, front (leg, foot)",
                &["left-leg", "left-foot"][..],
            ),
        ] {
            println!("{name}:");
            let mine: BTreeSet<[i32; 2]> = placed
                .iter()
                .filter(|(p, _, _)| ids.iter().any(|id| *p == ix(id)))
                .map(|(_, c, _)| [c[0], c[1]])
                .collect();
            let (lo, hi) = (
                mine.iter().map(|c| c[0]).min().unwrap(),
                mine.iter().map(|c| c[0]).max().unwrap(),
            );
            let rows: BTreeSet<i32> = mine.iter().map(|c| c[1]).collect();
            for &y in rows.iter().rev() {
                let row: String = (lo..=hi)
                    .map(|x| if mine.contains(&[x, y]) { '#' } else { ' ' })
                    .collect();
                println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
            }
        }
        println!("part map at z = 0 (hex part index):");
        let part_at: std::collections::BTreeMap<Cell, PartIx> =
            placed.iter().map(|(p, c, _)| (*c, *p)).collect();
        for y in (y0..=y1).rev() {
            let row: String = (x0..=x1)
                .map(|x| {
                    part_at
                        .get(&[x, y, 0])
                        .map_or(' ', |p| char::from_digit(u32::from(*p), 16).unwrap())
                })
                .collect();
            println!("{:5} |{}", y * VOXEL_MM + GRID_Y0, row.trim_end());
        }
        println!("counts:");
        let mut total = 0;
        for (i, p) in PARTS.iter().enumerate() {
            let mut by: std::collections::BTreeMap<Tissue, usize> = Default::default();
            for (q, _, t) in &placed {
                if *q as usize == i {
                    *by.entry(*t).or_default() += 1;
                }
            }
            let n: usize = by.values().sum();
            total += n;
            let list: Vec<String> = by
                .iter()
                .map(|(t, n)| format!("{} {n}", voxels::tissue_name(*t)))
                .collect();
            println!(
                "| {} | {n} | {} | {:?} |",
                p.id,
                list.join(", "),
                body_pivot(i as PartIx)
            );
        }
        let mut by: std::collections::BTreeMap<Tissue, usize> = Default::default();
        for (_, _, t) in &placed {
            *by.entry(*t).or_default() += 1;
        }
        println!("total {total}: {by:?}");
    }

    #[test]
    fn anatomy_json_lists_the_rig() {
        let Json::Arr(parts) = anatomy_json() else {
            panic!("array")
        };
        assert_eq!(parts.len(), 16);
        let hips = body_pivot(ix("hips")).map(|v| v.to_string()).join(",");
        assert_eq!(
            parts[3].to_string(),
            format!(r#"{{"id":"hips","parent":null,"pivot":[{hips}]}}"#)
        );
        let [x, y, z] = PARTS[8].pivot;
        assert_eq!(
            parts[8].to_string(),
            format!(r#"{{"id":"upper-right-arm","parent":"torso","pivot":[{x},{y},{z}]}}"#)
        );
        // left and right arms hang from mirrored shoulders
        let [lx, ly, lz] = PARTS[4].pivot;
        assert_eq!([lx, ly, lz], [-x, y, z]);
    }
}
