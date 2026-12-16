//! JavaScript's numbers where Rust's differ.

/// V8's `Math.hypot` of two: the larger magnitude scaled out, the squares
/// summed with Kahan's compensation, the root scaled back (Rust's `hypot`
/// can differ from it in the last bit).
#[inline]
pub fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    if a.is_nan() || b.is_nan() {
        return if a == f64::INFINITY || b == f64::INFINITY { f64::INFINITY } else { f64::NAN };
    }
    let max = if a > b { a } else { b };
    if max == f64::INFINITY {
        return f64::INFINITY;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut comp) = (0.0f64, 0.0f64);
    for v in [a, b] {
        let n = v / max;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * max
}

#[cfg(test)]
mod tests {
    #[test]
    fn hypot_is_v8s() {
        assert_eq!(super::hypot(3.0, 4.0), 5.0);
        assert_eq!(super::hypot(0.0, -0.0), 0.0);
        assert!(super::hypot(f64::NAN, 1.0).is_nan());
        assert_eq!(super::hypot(f64::NAN, f64::NEG_INFINITY), f64::INFINITY);
    }
}
