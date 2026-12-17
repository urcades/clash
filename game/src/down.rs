//! The readout and bodies, slice 2 (down and up): what a body may do by its
//! posture, as the page last said it (`stance <body> … <posture>`).
//!
//! The postures grow from five to nine (design 4.2). 0 to 3 stand, kneel,
//! sit and drag as before (by the legs); 4 is limp (the ragdoll: a faint,
//! a knock-out, death, a bad fall, a moment after lying down); 5 is down
//! (lying, under its own control); 6 rolling; 7 crawling; 8 rising.
//!
//! The server trusts the page's posture as it trusts the pose it sends
//! (design 4.6, a guess); the caps still decide what the body can do. The
//! postures are this connection's and are not stored: a reload starts
//! standing and the page says again. What each posture refuses (design
//! 4.6's table):
//!
//! | | 0..3 | down | rolling, crawling, rising, limp |
//! |---|---|---|---|
//! | a swing | as ever, not the `ground` blow | a light `ground` blow only | no |
//! | the guard raised | yes | yes | no |
//! | E: the floor, a pull, a light, a roll, a stow, a put | yes | yes | no |
//! | E at a thing (lever, door), the rack, the stand | yes | no | no |
//! | a wrap begun | yes | yes | no |
//! | a throw's wind-up, a bow's nock | yes | no | no |

use std::collections::HashMap;

use crate::schema::BodyId;
use crate::wire::{self, ClientMsg};

/// The postures past the legs' four (`bodies::STANDING..=CRUMPLED`).
pub const LIMP: u8 = 4;
pub const DOWN: u8 = 5;
pub const ROLLING: u8 = 6;
pub const CRAWLING: u8 = 7;
pub const RISING: u8 = 8;

/// The blow swung from the ground (design 4.6): a variant like any other,
/// struck only from down, its force × `ground.blow_pm`.
pub const GROUND: &str = "ground";

/// Whether every one of `bodies` is down on the floor, and there is at
/// least one: out cold or dead (`blood`'s `down` row), or its stance's
/// posture limp, down, rolling, crawling or rising. A body with no stance
/// row (the single player's, kept by its connection) counts only when out.
pub fn all_lying(r: &crate::schema::ArenaRead<'_>, bodies: impl IntoIterator<Item = BodyId>) -> fold3::Result<bool> {
    let mut any = false;
    for body in bodies {
        let lies = r.down.contains(&body)? || r.stance.get(&body)?.is_some_and(|s| s.posture >= LIMP);
        if !lies {
            return Ok(false);
        }
        any = true;
    }
    Ok(any)
}

/// What a body asks to do, for [`refuses`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    /// A swing: its attack is a heavy one; its variant the ground blow.
    Swing { heavy: bool, ground: bool },
    /// The guard raised.
    Guard,
    /// Something in reach of a hand: the floor, a pull, a light, a stow or
    /// draw, a put-down, a roll picked up, an arrow fetched.
    Reach,
    /// A thing out of reach of a body on the ground: a lever or door, the
    /// rack, the armour stand.
    Stand,
    /// A wrap begun.
    Wrap,
    /// A throw's wind-up, a bow's nock.
    Throw,
}

/// The posture's name, as a refusal says it.
pub fn name(posture: u8) -> &'static str {
    match posture {
        0 => "standing",
        1 => "kneeling",
        2 => "sitting",
        3 => "dragging",
        LIMP => "limp",
        DOWN => "down",
        ROLLING => "rolling",
        CRAWLING => "crawling",
        RISING => "rising",
        _ => "in no posture",
    }
}

/// Why a body in `posture` may not do `act`, or `None` when it may.
pub fn refuses(posture: u8, act: Act) -> Option<String> {
    let busy = matches!(posture, LIMP | ROLLING | CRAWLING | RISING);
    let ok = match act {
        Act::Swing { heavy, ground } => {
            if posture == DOWN {
                !heavy && ground
            } else {
                !busy && !ground
            }
        }
        Act::Guard | Act::Reach | Act::Wrap => !busy,
        Act::Stand | Act::Throw => posture < LIMP,
    };
    if ok {
        return None;
    }
    let what = match act {
        Act::Swing { ground: true, .. } if posture != DOWN => "swings the ground blow only from the ground",
        Act::Swing { heavy: true, .. } => "swings no heavy blow",
        Act::Swing { .. } => "swings only the ground blow",
        Act::Guard => "raises no guard",
        Act::Reach => "reaches nothing",
        Act::Stand => "reaches nothing out of a hand's reach",
        Act::Wrap => "wraps nothing",
        Act::Throw => "throws nothing",
    };
    Some(format!("{} {what}", name(posture)))
}

/// Each body's posture as this connection's page last said it (standing
/// until it says).
#[derive(Clone, Debug, Default)]
pub struct Postures(HashMap<BodyId, u8>);

impl Postures {
    pub fn get(&self, body: BodyId) -> u8 {
        self.0.get(&body).copied().unwrap_or(0)
    }
    pub fn set(&mut self, body: BodyId, posture: u8) {
        self.0.insert(body, posture);
    }
    /// One body forgotten (a new clone), or all (`R`).
    pub fn forget(&mut self, body: Option<BodyId>) {
        match body {
            Some(b) => {
                self.0.remove(&b);
            }
            None => self.0.clear(),
        }
    }

    /// Why line `msg` is refused by its body's posture, or `None`.
    pub fn gate(&self, msg: &ClientMsg) -> Option<String> {
        let (body, act) = match msg {
            ClientMsg::Strike(req, _) => (
                req.attacker,
                Act::Swing { heavy: req.attack == "heavy", ground: req.variant == GROUND },
            ),
            ClientMsg::Guard(body, true) | ClientMsg::GuardPress(body) => (*body, Act::Guard),
            ClientMsg::Swap(body, crate::rack::Take::Floor(_), _) => (*body, Act::Reach),
            ClientMsg::Swap(body, crate::rack::Take::Rack(_), _) => (*body, Act::Stand),
            ClientMsg::Put(body, _, _)
            | ClientMsg::Stow(body, _)
            | ClientMsg::Draw(body, _)
            | ClientMsg::Light(body, _)
            | ClientMsg::Pick(body, _)
            | ClientMsg::Fetch(body, _)
            | ClientMsg::PullFrom(body, _, _)
            | ClientMsg::Grab(body, _, _, _)
            | ClientMsg::Wrestle(body, _, _, _) => (*body, Act::Reach),
            ClientMsg::Pull(body, wire::WRAP_START, _) => (*body, Act::Reach),
            ClientMsg::Wrap(body, wire::WRAP_START) => (*body, Act::Wrap),
            // (bodies, slice 5: the TAB screen's: a chosen wrap or pull as
            // the key's; armour taken off or put on as a wrap; the belt a
            // reach)
            ClientMsg::PullAt(body, wire::WRAP_START, _, _) => (*body, Act::Reach),
            ClientMsg::WrapAt(body, wire::WRAP_START, _) | ClientMsg::Strap(body, wire::WRAP_START, _, _) => (*body, Act::Wrap),
            ClientMsg::Belt(body, _) | ClientMsg::Unbelt(body, _, _) => (*body, Act::Reach),
            ClientMsg::Use(body, _) | ClientMsg::Don(body, _, _) | ClientMsg::DonAt(body, _, _, _) => (*body, Act::Stand),
            ClientMsg::WindUp(body, _) | ClientMsg::Nock(body) => (*body, Act::Throw),
            _ => return None,
        };
        refuses(self.get(body), act).map(|why| format!("body {body}: {why}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_of_what_each_posture_does() {
        let light = Act::Swing { heavy: false, ground: false };
        let heavy = Act::Swing { heavy: true, ground: false };
        let ground = Act::Swing { heavy: false, ground: true };
        let ground_heavy = Act::Swing { heavy: true, ground: true };
        for p in 0..=3 {
            for a in [light, heavy, Act::Guard, Act::Reach, Act::Stand, Act::Wrap, Act::Throw] {
                assert_eq!(refuses(p, a), None, "{p} {a:?}");
            }
            assert!(refuses(p, ground).is_some(), "{p}: the ground blow from the feet");
        }
        assert_eq!(refuses(DOWN, ground), None);
        for a in [Act::Guard, Act::Reach, Act::Wrap] {
            assert_eq!(refuses(DOWN, a), None, "down {a:?}");
        }
        for a in [light, heavy, ground_heavy, Act::Stand, Act::Throw] {
            assert!(refuses(DOWN, a).is_some(), "down {a:?}");
        }
        for p in [LIMP, ROLLING, CRAWLING, RISING] {
            for a in [light, heavy, ground, Act::Guard, Act::Reach, Act::Stand, Act::Wrap, Act::Throw] {
                assert!(refuses(p, a).is_some(), "{p} {a:?}");
            }
        }
        assert_eq!(refuses(RISING, light).unwrap(), "rising swings only the ground blow");
        assert_eq!(refuses(DOWN, heavy).unwrap(), "down swings no heavy blow");
    }

    #[test]
    fn postures_are_kept_per_body_and_forgotten() {
        let mut p = Postures::default();
        assert_eq!(p.get(1), 0);
        p.set(1, DOWN);
        p.set(2, RISING);
        assert_eq!((p.get(1), p.get(2)), (DOWN, RISING));
        assert!(p.gate(&ClientMsg::GuardPress(2)).is_some());
        assert_eq!(p.gate(&ClientMsg::GuardPress(1)), None);
        assert_eq!(p.gate(&ClientMsg::Guard(2, false)), None, "a guard lowered is never refused");
        assert!(p.gate(&ClientMsg::Use(1, 0)).is_some());
        assert!(p.gate(&ClientMsg::WindUp(1, 1)).is_some());
        assert_eq!(p.gate(&ClientMsg::Wrap(1, wire::WRAP_START)), None);
        assert_eq!(p.gate(&ClientMsg::Wrap(2, wire::WRAP_STOP)), None, "a stop is never refused");
        p.forget(Some(2));
        assert_eq!(p.get(2), 0);
        p.forget(None);
        assert_eq!(p.get(1), 0);
    }
}
