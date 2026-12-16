//! (Rust core, slice 1) The page's core (`client/core.wasm`) must be built
//! from the core's source as it is: `tools/build-core.sh` writes the .wasm
//! and the sum of the source it came from (`client/core.wasm.sum`, POSIX
//! `cksum`); a build whose source sums otherwise stops here and says so.

use std::path::Path;

fn cksum(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (i, t) in table.iter_mut().enumerate() {
        let mut c = (i as u32) << 24;
        for _ in 0..8 {
            c = if c & 0x8000_0000 != 0 { (c << 1) ^ 0x04C1_1DB7 } else { c << 1 };
        }
        *t = c;
    }
    let mut crc = 0u32;
    let mut feed = |b: u8| crc = (crc << 8) ^ table[(((crc >> 24) ^ u32::from(b)) & 0xff) as usize];
    for &b in data {
        feed(b);
    }
    let mut len = data.len();
    while len > 0 {
        feed((len & 0xff) as u8);
        len >>= 8;
    }
    !crc
}

fn main() {
    let core = Path::new("../crates/core");
    let mut files: Vec<_> = std::fs::read_dir(core.join("src")).expect("crates/core/src").filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|x| x == "rs")).collect();
    files.sort();
    let mut all = std::fs::read(core.join("Cargo.toml")).expect("crates/core/Cargo.toml");
    for f in &files {
        all.extend(std::fs::read(f).expect("a core source file"));
        println!("cargo:rerun-if-changed={}", f.display());
    }
    println!("cargo:rerun-if-changed=../crates/core/Cargo.toml");
    println!("cargo:rerun-if-changed=../crates/core/src");
    println!("cargo:rerun-if-changed=client/core.wasm.sum");
    let want = cksum(&all).to_string();
    let have = std::fs::read_to_string("client/core.wasm.sum").unwrap_or_default();
    if have.trim() != want {
        panic!("game/client/core.wasm is older than crates/core: run tools/build-core.sh (needs `rustup target add wasm32-unknown-unknown`) and commit the .wasm and its .sum");
    }
}
