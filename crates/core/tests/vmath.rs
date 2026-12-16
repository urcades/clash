//! V8's maths (Rust core, slice 6a): node 24's own answers at hard
//! points (near multiples of pi/2, huge and tiny arguments, the square
//! pow takes a short way for), bit for bit. Over a million random values
//! each were checked the same way when it was written.
use clash_core::vmath as v;

fn f(b: u64) -> f64 {
    f64::from_bits(b)
}
fn same(got: f64, want: u64, what: &str, x: u64) {
    assert_eq!(got.to_bits(), want, "{what}({:e}) = {got:e}, V8 {:e}", f(x), f(want));
}

#[test]
fn as_v8() {
    // (x, sin, cos, tan, atan, log |x|)
    for (x, s, c, t, a, l) in [
(0x3fe457a786c22681, 0x3fe2ffecf4c41173, 0x3fe9bfbe84355538, 0x3fe79cb981cf53e6, 0x3fe21ec66b15667c, 0xbfdcfe6b5accdc4d),
    (0xc002d97c86392389, 0xbfe6a09e52a1b3da, 0xbfe6a09e7a5cc3ae, 0x3fefffffc7cff27b, 0xbff2b5f4b7615850, 0x3feb6cef952139c5),
    (0x4006646018000000, 0x3fd57fb454297663, 0xbfee23f7feb24680, 0xbfd6d34067f1c77e, 0x3ff3a47f5b734492, 0x3ff077dfed05b890),
    (0xc057634054000000, 0x3fe48a7985b3efcb, 0x3fe88981564c7a4e, 0x3feac9d19df070e2, 0xbff8f63321231d12, 0x4012276dc12ab685),
    (0xc057f4638c507c5c, 0xbff0000000000000, 0x3dffa7c8d25c68af, 0xc1e02c9681987541, 0xbff8f73c60f0a1c6, 0x40123ff49d6cf81a),
    (0x405019c501fb29ab, 0x3ff0000000000000, 0x3e006711a7383c5d, 0x41df36ec00294104, 0x3ff8e263123d8855, 0x4010a91e5521d6bf),
    (0x3e112e0be826d695, 0x3e112e0be826d695, 0x3ff0000000000000, 0x3e112e0be826d695, 0x3e112e0be826d695, 0xc034b927f32bffb8),
    (0xf95631956f1bb8cf, 0x3fea075faf37843c, 0xbfe29d52f9fee963, 0xbff65f747359aa07, 0xbff921fb54442d18, 0x4083e51734a5ad6a),
    (0x7e24dcf696d3bc81, 0x3fe7842623e006b4, 0xbfe5b3c730fd5eef, 0xbff1565b8f8787cb, 0x3ff921fb54442d18, 0x40858f9320bd1df1),
    (0x4480f0cf064dd592, 0xbfeb453ab76bf397, 0x3fe0be2cef01c8f4, 0xbffa0f79c1b6b258, 0x3ff921fb54442d18, 0x40495414621954fe),
    (0x3fea7af1d653444e, 0x3fe78f56548c1974, 0x3fe5a7a1518d6c81, 0x3ff16859a628d239, 0x3fe61f0d2575c645, 0xbfc83c2ec6c816da),
    (0x400fff6ad2fd66e6, 0xbfe83633c56729c2, 0xbfe4ec698ecd61c2, 0x3ff283b5882d561e, 0x3ff5367b07fe7a3f, 0x3ff62df867cb106c),
    (0xc02c463abec8cc0e, 0xbff0000000000000, 0x3dff356a7b5d5f2f, 0xc1e067dc4613d03e, 0xbff800bb15ffc047, 0x400530c1df612adc),
    (0x3ff5fd13e20729f4, 0x3fef6256394f6885, 0x3fc8fddea065101d, 0x401417b00f825bc7, 0x3fee22d77a1142fa, 0x3fd4590ada53018f),
    ] {
        same(v::sin(f(x)), s, "sin", x);
        same(v::cos(f(x)), c, "cos", x);
        same(v::tan(f(x)), t, "tan", x);
        same(v::atan(f(x)), a, "atan", x);
        same(v::log(f(x).abs()), l, "log", x);
    }
    // (y, x, atan2)
    for (y, x, a) in [
    (0xc1512ecced6bdd99, 0xbfd898bdd246af14, 0xbff921fb6b2b77ee),
    (0xc05019c501fb6d70, 0xbffaf8ad5b82c728, 0xbff98d2b1945763b),
    (0x46293e5939a08cea, 0xb7a16c262777579c, 0x3ff921fb54442d18),
    (0x4008000000000000, 0x4010000000000000, 0x3fe4978fa3269ee1),
    ] {
        same(v::atan2(f(y), f(x)), a, "atan2", y);
    }
    // (a, asin, acos)
    for (a, s, c) in [
    (0x3fd3333333333333, 0x3fd380159e14f6ff, 0x3ff441f5ecbeef59),
    (0xbfefffeb074a771d, 0xbff90fa9f3695aa5, 0x400918d2a3d6c3df),
    (0x3fe6a0902de00d1b, 0x3fe921e737ac9cbd, 0x3fe9220f70dbbd73),
    (0xbfe0000000000000, 0xbfe0c152382d7366, 0x4000c152382d7366),
    ] {
        same(v::asin(f(a)), s, "asin", a);
        same(v::acos(f(a)), c, "acos", a);
    }
    // (q, p, pow, exp(3p), log10 q)
    for (q, p, w, e, l) in [
    (0x40203e19033a5a00, 0x4000000000000000, 0x40507d230874d250, 0x407936dc5690c08f, 0x3fed1ba551db1ddf),
    (0x4004000000000000, 0x3fe0000000000000, 0x3ff94c583ada5b53, 0x4011ed3fe64fc541, 0x3fd977d95ec10c02),
    (0x400d99999999999a, 0xbff4cccccccccccd, 0x3fc75d30f9b44e56, 0x3f94ba4baeac4bcc, 0x3fe22eb561ccc100),
    (0x3ff00068db8bac71, 0x401e000000000000, 0x3ff00312b008fee6, 0x41f604b68cf05f66, 0x3f06c4b5defc34d6),
    ] {
        same(v::pow(f(q), f(p)), w, "pow", q);
        same(v::exp(f(p) * 3.0), e, "exp", p);
        same(v::log10(f(q)), l, "log10", q);
    }
}
