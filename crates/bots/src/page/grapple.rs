//! Grapple.mind (game/client/grapple.js, grappling slice 3): what a bot
//! asks the server about holds, at most one line every MIND_MS. Line for
//! line with the JavaScript: keep the two the same.

pub const MIND_MS: f64 = 700.0;
pub const MIND_STRUGGLE: f64 = 0.5;
pub const MIND_THROW: f64 = 0.3;
pub const MIND_REGRIP: f64 = 0.5;
pub const MIND_REACH_M: f64 = 0.95;
pub const MIND_GRAB: f64 = 0.3;
pub const MIND_GRAB_ARMED: f64 = 0.08;
const NECK: i64 = 1;
const SQUEEZE: i64 = 1;
const LEFT_HAND: i64 = 6;
const RIGHT_HAND: i64 = 10;
const LIMBS: [i64; 4] = [5, 9, 12, 14];

/// Its memory (`m`).
#[derive(Debug, Clone, Copy, Default)]
pub struct Grip {
    pub at: f64,
}

/// A hold of its (`mine`'s rows): the holding part, the body and part held, the act.
#[derive(Debug, Clone, Copy)]
pub struct Mine {
    pub by: i64,
    pub target: i64,
    pub part: i64,
    pub act: i64,
}

/// Its foe as the mind sees it.
#[derive(Debug, Clone)]
pub struct Foe {
    pub id: i64,
    pub dist: f64,
    pub down: bool,
    pub alive: bool,
    /// the foe's hands holding a weapon (0 left, 1 right)
    pub armed: Vec<u8>,
}

/// The view (`v`).
#[derive(Debug, Clone)]
pub struct View {
    pub id: i64,
    pub yaw: f64,
    pub awake: bool,
    pub swinging: bool,
    pub fighting: bool,
    pub held: bool,
    pub mine: Vec<Mine>,
    /// its hands that could take hold (0 left, 1 right)
    pub free: Vec<u8>,
    pub foe: Option<Foe>,
}

const fn hand_part(hand: u8) -> i64 {
    if hand == 0 { LEFT_HAND } else { RIGHT_HAND }
}
const fn hand_of(part: i64) -> Option<u8> {
    match part {
        LEFT_HAND => Some(0),
        RIGHT_HAND => Some(1),
        _ => None,
    }
}

/// The line to send, if any.
pub fn mind(m: &mut Grip, v: &View, now: f64, rng: &mut dyn FnMut() -> f64) -> Option<String> {
    if !v.awake || now - m.at < MIND_MS {
        return None;
    }
    m.at = now;
    let id = v.id;
    if v.held {
        return (rng() < MIND_STRUGGLE).then(|| format!("struggle {id}"));
    }
    if let Some(g) = v.mine.first() {
        let h = hand_of(g.by)?;
        let Some(foe) = v.foe.as_ref().filter(|f| f.id == g.target && f.alive) else {
            return Some(format!("letgo {id} {h}"));
        };
        if g.part == NECK {
            return (g.act != SQUEEZE).then(|| format!("wrestle {id} {h} 0 0 0"));
        }
        if foe.down {
            return (rng() < MIND_REGRIP).then(|| format!("letgo {id} {h}"));
        }
        if rng() < MIND_THROW {
            let (x, z) = ((-v.yaw.sin() * 1000.0).round() as i64, (-v.yaw.cos() * 1000.0).round() as i64);
            return Some(format!("wrestle {id} {h} 1 {x} {z}"));
        }
        return Some(format!("wrestle {id} {h} 0 0 0"));
    }
    let foe = v.foe.as_ref()?;
    if !v.fighting || v.swinging || !foe.alive || !(foe.dist <= MIND_REACH_M) || v.free.is_empty() {
        return None;
    }
    if rng() >= if v.free.len() > 1 { MIND_GRAB } else { MIND_GRAB_ARMED } {
        return None;
    }
    let hand = v.free[0];
    let part = if foe.down {
        NECK
    } else if !foe.armed.is_empty() {
        hand_part(foe.armed[((rng() * foe.armed.len() as f64) as usize).min(foe.armed.len() - 1)])
    } else if rng() < 0.4 {
        NECK
    } else {
        LIMBS[((rng() * LIMBS.len() as f64) as usize).min(LIMBS.len() - 1)]
    };
    Some(format!("grab {id} {hand} {} {part}", foe.id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn view() -> View {
        View { id: 3, yaw: 0.0, awake: true, swinging: false, fighting: true, held: false, mine: vec![], free: vec![0, 1], foe: Some(Foe { id: 4, dist: 0.6, down: true, alive: true, armed: vec![] }) }
    }

    #[test]
    fn a_bot_takes_a_downed_neck_squeezes_it_and_pulls_free_when_held() {
        let mut m = Grip::default();
        let mut zero = || 0.0;
        assert_eq!(mind(&mut m, &view(), 1000.0, &mut zero).as_deref(), Some("grab 3 0 4 1"));
        assert_eq!(mind(&mut m, &view(), 1200.0, &mut zero), None, "at most one line a turn");
        let mut v = view();
        v.mine = vec![Mine { by: LEFT_HAND, target: 4, part: NECK, act: 0 }];
        assert_eq!(mind(&mut m, &v, 2000.0, &mut zero).as_deref(), Some("wrestle 3 0 0 0 0"));
        v.mine[0].act = SQUEEZE;
        assert_eq!(mind(&mut m, &v, 3000.0, &mut zero), None, "kept squeezing");
        v.held = true;
        assert_eq!(mind(&mut m, &v, 4000.0, &mut zero).as_deref(), Some("struggle 3"));
    }
}
