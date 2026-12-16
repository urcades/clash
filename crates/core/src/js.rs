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

// Math.sin and Math.cos: V8's (fdlibm's) differ from Rust's libm in the
// last bit about once in a hundred, so in the page the core asks the
// page's own (natively, V8's own: crate::vmath) (`env.msin`, `env.mcos`); Math.asin and Math.log too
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
    return crate::vmath::sin(x);
}

/// `Math.cos(x)`.
#[inline]
pub fn cos(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { mcos(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return crate::vmath::cos(x);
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
    return crate::vmath::log(x);
}
/// `Math.asin(x)` (the page's, as sin).
#[inline]
pub fn asin(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { masin(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return crate::vmath::asin(x);
}

/// `Math.tan(x)` (the page's, as sin).
#[inline]
pub fn tan(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { mtan(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return crate::vmath::tan(x);
}
/// `Math.atan(x)` (the page's, as sin).
#[inline]
pub fn atan(x: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    return unsafe { matan(x) };
    #[cfg(not(target_arch = "wasm32"))]
    return crate::vmath::atan(x);
}

/// `Math.atan2`, `Math.acos`, `Math.exp` and `Math.pow` as methods: in
/// the page Rust's own (its WebAssembly libm agrees with V8's for them),
/// natively V8's ([`crate::vmath`]), since the server's libc does not.
pub trait JsF64 {
    fn jatan2(self, x: f64) -> f64;
    fn jacos(self) -> f64;
    fn jexp(self) -> f64;
    fn jpow(self, y: f64) -> f64;
}
impl JsF64 for f64 {
    #[inline]
    fn jatan2(self, x: f64) -> f64 {
        #[cfg(target_arch = "wasm32")]
        return self.atan2(x);
        #[cfg(not(target_arch = "wasm32"))]
        return crate::vmath::atan2(self, x);
    }
    #[inline]
    fn jacos(self) -> f64 {
        #[cfg(target_arch = "wasm32")]
        return self.acos();
        #[cfg(not(target_arch = "wasm32"))]
        return crate::vmath::acos(self);
    }
    #[inline]
    fn jexp(self) -> f64 {
        #[cfg(target_arch = "wasm32")]
        return self.exp();
        #[cfg(not(target_arch = "wasm32"))]
        return crate::vmath::exp(self);
    }
    #[inline]
    fn jpow(self, y: f64) -> f64 {
        #[cfg(target_arch = "wasm32")]
        return self.powf(y);
        #[cfg(not(target_arch = "wasm32"))]
        return crate::vmath::pow(self, y);
    }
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

/// `x.toFixed(d)` (|x| < 1e21): the exact decimal, rounded half up (away
/// from zero), as the page's.
pub fn fixed(x: f64, d: usize) -> String {
    if !x.is_finite() {
        return show(x);
    }
    let neg = x < 0.0;
    // (every digit of the binary value: rounded here by hand, ties up)
    let exact = format!("{:.1100}", x.abs());
    let (int, frac) = exact.split_once('.').unwrap();
    let mut digits: Vec<u8> = int.bytes().chain(frac.bytes().take(d)).map(|b| b - b'0').collect();
    if frac.as_bytes()[d] >= b'5' {
        let mut i = digits.len();
        loop {
            if i == 0 {
                digits.insert(0, 1);
                break;
            }
            i -= 1;
            if digits[i] == 9 {
                digits[i] = 0;
            } else {
                digits[i] += 1;
                break;
            }
        }
    }
    let n = digits.len() - d;
    let mut s: String = digits[..n].iter().map(|c| (c + b'0') as char).collect();
    if d > 0 {
        s.push('.');
        s.extend(digits[n..].iter().map(|c| (c + b'0') as char));
    }
    if neg { format!("-{s}") } else { s }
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
    #[test]
    fn fixed_is_the_pages() {
        use super::fixed;
        assert_eq!(fixed(0.125, 2), "0.13");
        assert_eq!(fixed(1.005, 2), "1.00");
        assert_eq!(fixed(0.995, 2), "0.99");
        assert_eq!(fixed(9.999, 2), "10.00");
        assert_eq!(fixed(-0.001, 2), "-0.00");
        assert_eq!(fixed(-0.0, 2), "0.00");
        assert_eq!(fixed(2.5, 0), "3");
        assert_eq!(fixed(0.3, 2), "0.30");
    }
}
