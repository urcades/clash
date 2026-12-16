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

// Math.sin and Math.cos: V8's (a port of glibc's) differ from Rust's libm
// in the last bit about once in a hundred, so in the page the core asks
// the page's own (`env.msin`, `env.mcos`); Math.asin and Math.log too
// (`env.masin`, `env.mlog`: the bow's spread found one in the last bit).
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn msin(x: f64) -> f64;
    fn mcos(x: f64) -> f64;
    fn masin(x: f64) -> f64;
    fn mlog(x: f64) -> f64;
    fn mtan(x: f64) -> f64;
    fn matan(x: f64) -> f64;
}

/// `Math.sin(x)`.
#[inline]
pub fn sin(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { msin(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.sin();
}

/// `Math.cos(x)`.
#[inline]
pub fn cos(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { mcos(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.cos();
}

/// V8's `Math.hypot` of any number of values (as [`hypot`]).
pub fn hypot_n(v: &[f64]) -> f64 {
    let mut max = 0.0f64;
    let mut nan = false;
    for &x in v {
        let a = x.abs();
        if a.is_nan() {
            nan = true;
        } else if a > max {
            max = a;
        }
    }
    if max == f64::INFINITY {
        return f64::INFINITY;
    }
    if nan {
        return f64::NAN;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut comp) = (0.0f64, 0.0f64);
    for &x in v {
        let n = x.abs() / max;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * max
}

/// `Math.hypot(a, b, c)`.
#[inline]
pub fn hypot3(a: f64, b: f64, c: f64) -> f64 {
    hypot_n(&[a, b, c])
}

/// `Math.max(a, b)`: NaN when either is.
#[inline]
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b || (a == 0.0 && b == 0.0 && b.is_sign_negative()) {
        a
    } else {
        b
    }
}

/// `Math.min(a, b)`: NaN when either is.
#[inline]
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b || (a == 0.0 && b == 0.0 && a.is_sign_negative()) {
        a
    } else {
        b
    }
}

/// `Math.round(x)`: half up.
#[inline]
pub fn round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// `Number(x) || 0` for a number: NaN (and 0) to 0.
#[inline]
pub fn or0(x: f64) -> f64 {
    if x.is_nan() { 0.0 } else { x }
}

/// `Math.sqrt(x)` (exact in both).
#[inline]
pub fn sqrt(x: f64) -> f64 {
    x.sqrt()
}
/// `Math.log(x)` (the page's, as sin).
#[inline]
pub fn log(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { mlog(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.ln();
}
/// `Math.asin(x)` (the page's, as sin).
#[inline]
pub fn asin(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { masin(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.asin();
}

/// `Math.tan(x)` (the page's, as sin).
#[inline]
pub fn tan(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { mtan(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.tan();
}
/// `Math.atan(x)` (the page's, as sin).
#[inline]
pub fn atan(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { matan(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return x.atan();
}

/// `String(x)` for a number (integers and short decimals: what the page's
/// messages show).
pub fn show(x: f64) -> String {
    if x.is_nan() {
        "NaN".into()
    } else if x.is_infinite() {
        if x > 0.0 { "Infinity" } else { "-Infinity" }.into()
    } else if x == 0.0 {
        "0".into()
    } else {
        format!("{x}")
    }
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
