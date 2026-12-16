//! The page's `Math.random`, as the bots' host draws it.
//!
//! Live, one stream (xorshift, seeded from the clock). In a replay, each
//! place that draws has its own stream, keyed by the names of the page's
//! functions that called it (game/client/tools/bots-replay.mjs's
//! `seeded`): the Rust port names the same key at each place it draws, so
//! it draws the numbers the JavaScript drew.

use std::collections::HashMap;

/// A stream of `Math.random` numbers.
pub trait Random {
    /// The next number in [0, 1) for the place named `key` (the page's
    /// callers' names, innermost first, joined by `<`).
    fn next(&mut self, key: &str) -> f64;
}

/// bots-replay's xorshift over 32 bits, from FNV-1a of `key`.
#[derive(Clone)]
pub struct Stream(u32);

impl Stream {
    pub fn seeded(key: &str) -> Stream {
        let mut h: u32 = 2166136261;
        for u in key.encode_utf16() {
            h = (h ^ u as u32).wrapping_mul(16777619);
        }
        Stream(if h == 0 { 1 } else { h })
    }
    pub fn next(&mut self) -> f64 {
        let mut s = self.0;
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        self.0 = s;
        s as f64 / 4294967296.0
    }
}

/// The replay's streams, one per key.
#[derive(Default)]
pub struct Keyed(pub HashMap<String, Stream>);

impl Random for Keyed {
    fn next(&mut self, key: &str) -> f64 {
        let x = self.0.entry(key.to_string()).or_insert_with(|| Stream::seeded(key)).next();
        if std::env::var_os("BOTS_KEYS").is_some() {
            eprintln!("draw {key} {}", clash_core::js::show(x));
        }
        x
    }
}

/// Live: one stream for every place.
pub struct Live(Stream);

impl Live {
    pub fn new(seed: u64) -> Live {
        Live(Stream::seeded(&seed.to_string()))
    }
}

impl Random for Live {
    fn next(&mut self, _key: &str) -> f64 {
        self.0.next()
    }
}
