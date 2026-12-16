//! JavaScript's little rules the page leans on, beside clash_core::js.

use std::cmp::Ordering;

/// `x || 1`: 0 and NaN give 1.
pub fn or1(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() { 1.0 } else { x }
}

/// A sort comparator's answer (`(a, b) => a - b`) as an Ordering: below
/// 0 less, above 0 greater, 0 and NaN equal (Array.prototype.sort is stable).
pub fn compare(d: f64) -> Ordering {
    if d < 0.0 {
        Ordering::Less
    } else if d > 0.0 {
        Ordering::Greater
    } else {
        Ordering::Equal
    }
}
