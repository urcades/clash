//! What main.js keeps in its closures, as the bots' host needs it, and
//! its socket's handlers (main.js `handlers`): each message heard made so.

use super::place::{self, Built};
use crate::net::Msg;

#[derive(Default)]
pub struct World {
    /// The place the page plays in (`Place.current()`), as the server's
    /// `place` frame built it (`serverPlace`).
    pub place: Option<Built>,
}

impl World {
    /// A message heard (main.js's `handlers[msg.type](msg)`).
    pub fn heard(&mut self, _now: f64, msg: Msg) {
        match msg {
            Msg::Place { blocks, digest, plan, changes, .. } => self.on_place(blocks, digest, &plan, &changes),
            Msg::Blocks(changes) => {
                if let Some(b) = self.place.as_mut() {
                    b.apply(&changes);
                }
            }
            _ => {}
        }
    }

    fn on_place(&mut self, blocks: i64, digest: i64, plan: &str, changes: &[[i64; 3]]) {
        let b = match place::parse(plan).and_then(place::build) {
            Ok(b) => b,
            Err(e) => {
                eprintln!("place: the plan does not build {e}");
                return;
            }
        };
        if b.count as i64 != blocks || i64::from(b.digest) != digest {
            eprintln!("place: built {} blocks (digest {}), the server {} ({})", b.count, b.digest, blocks, digest);
        }
        if let Some(p) = &self.place {
            if p.digest == b.digest && p.count == b.count {
                self.place.as_mut().unwrap().apply(changes);
                return;
            }
        }
        self.place = Some(b);
        self.place.as_mut().unwrap().apply(changes);
    }
}
