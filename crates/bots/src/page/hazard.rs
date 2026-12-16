//! hazard.js, as far as the bots read it now: the zones Hazard.make finds
//! in a place (spikes, ice, what mechanisms sweep, plates), which Brink
//! reads. TODO: the hazard mind itself (water, fire, mechanisms).

use clash_core::val::Val;

use super::place::Built;
use crate::rec;

fn mm_box(bx: [f64; 6]) -> [f64; 4] {
    [bx[0] / 1000.0, bx[2] / 1000.0, bx[3] / 1000.0, bx[5] / 1000.0]
}
fn grow(a: [f64; 4], e: f64, ez: f64) -> Val {
    Val::Arr(vec![(a[0] - e).into(), (a[1] - ez).into(), (a[2] + e).into(), (a[3] + ez).into()])
}
fn box_of(b: &Built, ids: &[usize]) -> [f64; 6] {
    let mut out = [f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    let src: &[i32] = b.orig.as_deref().unwrap_or(&b.core.blocks);
    for &id in ids {
        for a in 0..3 {
            out[a] = out[a].min(src[7 * id + a] as f64);
            out[3 + a] = out[3 + a].max(src[7 * id + 3 + a] as f64);
        }
    }
    out
}

/// Hazard.make(b).zones.
pub fn zones(b: &Built) -> Val {
    let plan = &b.plan;
    let mut zones = vec![];
    let mat_name = |i: usize| plan.materials.get(i).map_or("", |m| m.name.as_str());
    for part in &plan.parts {
        let m = mat_name(part.material);
        let bx = part.bx.map(|v| v as f64);
        if m == "spikes" {
            zones.push(rec! { "kind" => "spikes", "at" => grow(mm_box(bx), 0.2, 0.2), "y0" => bx[1] / 1000.0 - 0.4, "y1" => bx[4] / 1000.0 + 0.05 });
        } else if m == "ice" {
            let at = mm_box(bx);
            let top = bx[4] / 1000.0;
            let over = plan.basins.iter().position(|w| (w.at[0] as f64) < bx[3] && (w.at[2] as f64) > bx[0] && (w.at[1] as f64) < bx[5] && (w.at[3] as f64) > bx[2] && (w.bottom as f64) < bx[1]);
            zones.push(rec! { "kind" => if over.is_some() { "thinIce" } else { "ice" }, "at" => grow(at, 0.3, 0.3), "y0" => top - 0.1, "y1" => top + 0.1, "basin" => over.map_or(-1.0, |i| i as f64) });
        }
    }
    let held: Vec<usize> = plan.holds.iter().map(|h| h.mech).collect();
    let plated: Vec<usize> = plan.plates.iter().flat_map(|p| p.targets.iter().copied()).collect();
    for (i, d) in plan.mechs.iter().enumerate() {
        let ids = &b.mech_blocks[i];
        if ids.is_empty() {
            continue;
        }
        let bx = box_of(b, ids);
        let at = mm_box(bx);
        let (h, p) = (held.contains(&i), plated.contains(&i));
        if d.kind == "swing" {
            zones.push(rec! { "kind" => "under", "mech" => i as f64, "at" => grow(at, 0.3, 0.3), "y0" => f64::NEG_INFINITY, "y1" => bx[1] / 1000.0 - 0.5, "live" => "hung" });
        } else if d.kind == "slide" && (h || p) {
            let g = if h { grow(at, 0.1, 0.6) } else { grow(at, 0.3, 0.3) };
            zones.push(rec! { "kind" => "under", "mech" => i as f64, "at" => g, "y0" => f64::NEG_INFINITY, "y1" => bx[1] / 1000.0 + (d.lo.min(d.hi) as f64) / 1000.0 + 0.3, "live" => "up" });
        } else if d.kind == "turn" || d.kind == "slide" {
            zones.push(rec! { "kind" => "gear", "mech" => i as f64, "at" => grow(at, 0.5, 0.5), "y0" => bx[1] / 1000.0 - 1.9, "y1" => bx[4] / 1000.0, "live" => "moving" });
        }
    }
    for (k, p) in plan.plates.iter().enumerate() {
        let bx = box_of(b, &b.plate_blocks[k]);
        let weight = p.targets.iter().find(|&&t| plan.mechs.get(t).is_some_and(|m| m.kind == "slide"));
        zones.push(rec! { "kind" => "under", "mech" => weight.map_or(-1.0, |w| *w as f64), "at" => grow(mm_box(bx), 0.2, 0.2), "y0" => bx[4] / 1000.0 - 0.3, "y1" => bx[4] / 1000.0 + 0.3, "live" => "up" });
    }
    Val::Arr(zones)
}
