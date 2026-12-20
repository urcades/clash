//! Compare a saved version of sever.rs with the new walk on the same cells.
//! Compile from a temporary directory alongside original.rs and trial.rs.
//! See docs/performance-burst-cpu.md. Pass --cfg split_baseline to rustc
//! when original.rs already has split_for. Run the binary with --light
//! for the additional injuries in docs/performance-impact.md.
#![allow(dead_code)]
pub use duel::{anatomy, build, fxhash, schema, voxels};
use schema::{VoxelKey, VoxelRow, VoxelState};
use std::{hint::black_box, time::Instant};
mod original;
mod trial;

fn main() {
    let mut seed = 17_u32;
    let mut random = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        seed >> 16
    };
    println!("case,pair,cells,kept,free_groups,crumbs,before_us,after_us");
    let light = std::env::args().nth(1).as_deref() == Some("--light");
    let cases = if light {
        ["surface", "crush", "tunnel", "torso", "spread", "other"]
    } else {
        [
            "whole",
            "sparse",
            "punctured",
            "bisected",
            "scattered",
            "overlap",
        ]
    };
    for case in cases {
        let build = if matches!(case, "overlap" | "other") {
            build::NAMED[1].1
        } else {
            build::DEFAULT
        };
        let mut a = Vec::new();
        for (part, fill) in voxels::fills_for(&build).iter().enumerate() {
            let part = part as u8;
            let pivot = voxels::cell_of(anatomy::body_pivot(part));
            for &((x, y, z), tissue) in fill {
                let at = [
                    pivot[0] + i32::from(x),
                    pivot[1] + i32::from(y),
                    pivot[2] + i32::from(z),
                ];
                let key = VoxelKey {
                    body: 1,
                    part,
                    x,
                    y,
                    z,
                };
                let row = VoxelRow {
                    tissue,
                    state: VoxelState::Intact,
                    mark: 0,
                };
                a.push(original::Cell { key, row, at });
            }
        }
        a.sort_by(|l, r| l.key.cmp(&r.key));
        a.retain_mut(|c| {
            let r = random() % 100;
            if (!light && case != "whole" && r >= 90)
                || (matches!(case, "crush" | "spread") && r >= 95)
                || (case == "torso" && c.at[1].abs_diff(50) < 3)
            {
                c.row.state = VoxelState::Crushed;
            }
            match case {
                "surface" => !(c.at[1].abs_diff(50) < 3 && c.at[0] > 4),
                "tunnel" | "other" => !(c.at[1].abs_diff(50) < 2 && c.at[0].abs_diff(3) < 2),
                "spread" => !(r == 0 && c.at[1].abs_diff(50) < 4),
                "sparse" => r >= 2,
                "punctured" => r >= 8,
                "bisected" => c.at[1].abs_diff(50) >= 2,
                "scattered" => r >= 42,
                _ => true,
            }
        });
        if case == "overlap" {
            a.reverse();
            a.extend_from_within(0..20);
        }
        let b: Vec<_> = a
            .iter()
            .map(|c| trial::Cell {
                key: c.key.clone(),
                row: c.row.clone(),
                at: c.at,
            })
            .collect();
        #[cfg(split_baseline)]
        let before = |anchor, min, crumbs| original::split_for(&a, anchor, min, crumbs, &build);
        #[cfg(not(split_baseline))]
        let before = |anchor, min, crumbs| {
            let whole = original::whole_rows_for(&a, &build);
            original::split_with(&a, anchor, min, crumbs, &|c| {
                whole.contains(&(c.key.part, c.key.y))
            })
        };
        let after = |anchor, min, crumbs| trial::split_for(&b, anchor, min, crumbs, &build);
        let hips = anatomy::HIPS;
        for (left, right) in [
            (original::Anchor::Part(hips), trial::Anchor::Part(hips)),
            (original::Anchor::Largest, trial::Anchor::Largest),
        ] {
            for min in (0..=27).chain([u32::MAX]) {
                for crumbs in [1, 6, 100] {
                    let x = before(left, min, crumbs);
                    let y = after(right, min, crumbs);
                    assert_eq!(
                        (x.kept, x.free, x.crumbs, x.torn),
                        (y.kept, y.free, y.crumbs, y.torn),
                        "{case} anchor={left:?} min={min} crumbs={crumbs}"
                    );
                }
            }
        }
        let result = before(original::Anchor::Part(hips), 3, 6);
        for pair in 1..=31 {
            let mut times = [0; 2];
            for j in [pair % 2, 1 - pair % 2] {
                let start = Instant::now();
                for _ in 0..4 {
                    if j == 0 {
                        black_box(before(original::Anchor::Part(hips), 3, 6));
                    } else {
                        black_box(after(trial::Anchor::Part(hips), 3, 6));
                    }
                }
                times[j] = start.elapsed().as_nanos() / 4000;
            }
            println!(
                "{case},{pair},{},{},{},{},{},{}",
                a.len(),
                result.kept.len(),
                result.free.len(),
                result.crumbs.len(),
                times[0],
                times[1]
            );
        }
    }
}
