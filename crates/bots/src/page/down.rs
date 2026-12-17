//! down.js: a living body's states on the ground (Down), and fall.js's
//! tracker (Fall). Line for line; pure.

pub const STANDING: i64 = 0;
pub const KNEELING: i64 = 1;
pub const SITTING: i64 = 2;
pub const DRAGGING: i64 = 3;
pub const LIMP: i64 = 4;
pub const DOWN: i64 = 5;
pub const ROLLING: i64 = 6;
pub const CRAWLING: i64 = 7;
pub const RISING: i64 = 8;

/// Down.DEFAULTS (the `down.*`, `rise.*`, `roll.*`, `crawl.*` knobs).
#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub lie_ms: f64,
    pub fall_ms: f64,
    pub rise_ms: f64,
    pub rise_wind_pm: f64,
    pub rise_most: f64,
    pub rise_wind: f64,
    pub roll_ms: f64,
    pub roll_m: f64,
    pub crawl_speed: f64,
}

impl Default for Knobs {
    fn default() -> Knobs {
        Knobs { lie_ms: 900.0, fall_ms: 600.0, rise_ms: 1200.0, rise_wind_pm: 1.0, rise_most: 3.0, rise_wind: 180.0, roll_ms: 500.0, roll_m: 0.7, crawl_speed: 0.25 }
    }
}

impl Knobs {
    /// Down.knob: whether `key` was one.
    pub fn knob(&mut self, key: &str, value: f64) -> bool {
        let (slot, per): (&mut f64, f64) = match key {
            "down.lie_ms" => (&mut self.lie_ms, 1000.0),
            "down.fall_ms" => (&mut self.fall_ms, 1000.0),
            "rise.ms" => (&mut self.rise_ms, 1000.0),
            "rise.wind_pm" => (&mut self.rise_wind_pm, 1e6),
            "rise.most_pm" => (&mut self.rise_most, 1e6),
            "rise.wind" => (&mut self.rise_wind, 1000.0),
            "roll.ms" => (&mut self.roll_ms, 1000.0),
            "roll.mm" => (&mut self.roll_m, 1e6),
            "crawl.speed_mm_s" => (&mut self.crawl_speed, 1e6),
            _ => return false,
        };
        let v = value / per;
        if v.is_finite() {
            *slot = if v > 0.0 { v } else { 0.0 };
        }
        true
    }
}

/// Down.create's record.
#[derive(Debug, Clone, Copy)]
pub struct Down {
    pub state: i64,
    pub since: f64,
    pub until: f64,
    pub rise_ms: f64,
    pub rise_to: i64,
}

impl Default for Down {
    fn default() -> Down {
        Down { state: STANDING, since: 0.0, until: 0.0, rise_ms: 0.0, rise_to: STANDING }
    }
}

/// Down.able's answer.
#[derive(Debug, Clone, Copy)]
pub struct Able {
    pub rise: bool,
    pub to: i64,
    pub crawl: bool,
    pub roll: [bool; 2],
}

pub fn able(legs: i64, arms: [bool; 2], stands: [bool; 2]) -> Able {
    let push = arms[0] || arms[1] || (stands[0] && stands[1]);
    Able { rise: legs <= SITTING && push, to: SITTING.min(legs), crawl: arms[0] || arms[1] || stands[0] || stands[1], roll: [arms[0] || stands[0], arms[1] || stands[1]] }
}

pub fn rise_ms(k: &Knobs, hurt: f64, gasp: bool) -> f64 {
    let h = if hurt.is_nan() { 0.0 } else { hurt.max(0.0) };
    k.rise_ms * (1.0f64.max(k.rise_most)).min(1.0 + h + if gasp { k.rise_wind_pm } else { 0.0 })
}

/// A dash asked: a world direction, toward its own left.
#[derive(Debug, Clone, Copy)]
pub struct Dash {
    pub dir: [f64; 2],
    pub left: bool,
}

/// Down.step's c.
pub struct Ask {
    pub legs: i64,
    pub fell: bool,
    pub moves: bool,
    pub crouch: bool,
    pub dash: Option<Dash>,
    pub able: Able,
    pub wind_ok: bool,
    pub hurt: f64,
    pub gasp: bool,
    pub hit: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Spend {
    Dash,
    Rise,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThrowKind {
    Lie,
    Roll,
}

/// Down.step's answer.
#[derive(Debug, Clone, Copy)]
pub struct Out {
    pub state: i64,
    pub was: i64,
    pub spend: Option<Spend>,
    pub throw: Option<(ThrowKind, [f64; 2])>,
    pub lay: bool,
}

fn to(d: &mut Down, state: i64, now: f64, until: f64) {
    d.state = state;
    d.since = now;
    d.until = until;
}

pub fn step(d: &mut Down, c: &Ask, k: &Knobs, now: f64) -> Out {
    let was = d.state;
    let mut out = Out { state: was, was, spend: None, throw: None, lay: false };
    let a = c.able;
    let ok = c.wind_ok;
    if c.legs >= LIMP {
        if was != LIMP || d.until != f64::INFINITY {
            to(d, LIMP, now, f64::INFINITY);
        }
    } else if c.fell {
        let u = if d.state == LIMP { d.until } else { 0.0 };
        to(d, LIMP, now, (now + k.fall_ms).max(u));
    } else {
        match d.state {
            LIMP => {
                if d.until == f64::INFINITY {
                    d.until = now;
                }
                if now >= d.until {
                    to(d, DOWN, now, 0.0);
                    out.lay = true;
                }
            }
            ROLLING => {
                if now >= d.until {
                    to(d, DOWN, now, 0.0);
                    out.lay = true;
                }
            }
            DOWN | CRAWLING => {
                if let Some(dash) = c.dash.filter(|dash| ok && a.roll[if dash.left { 0 } else { 1 }]) {
                    to(d, ROLLING, now, now + k.roll_ms);
                    out.spend = Some(Spend::Dash);
                    out.throw = Some((ThrowKind::Roll, dash.dir));
                } else if c.moves && !c.crouch && a.rise && ok {
                    d.rise_ms = rise_ms(k, c.hurt, c.gasp);
                    d.rise_to = a.to;
                    to(d, RISING, now, now + d.rise_ms);
                    out.spend = Some(Spend::Rise);
                } else if c.moves && a.crawl {
                    if d.state != CRAWLING {
                        to(d, CRAWLING, now, 0.0);
                    }
                } else if d.state == CRAWLING {
                    to(d, DOWN, now, 0.0);
                }
            }
            RISING => {
                if c.hit || !a.rise {
                    to(d, DOWN, now, 0.0);
                } else if now >= d.until {
                    to(d, d.rise_to.min(c.legs), now, 0.0);
                }
            }
            _ => {
                if let Some(dash) = c.dash.filter(|_| c.crouch && ok) {
                    to(d, LIMP, now, now + k.lie_ms);
                    out.spend = Some(Spend::Dash);
                    out.throw = Some((ThrowKind::Lie, dash.dir));
                } else {
                    d.state = c.legs;
                }
            }
        }
    }
    out.state = d.state;
    out
}

pub fn motion(d: &Down) -> i64 {
    if d.state < LIMP {
        d.state
    } else if d.state == CRAWLING {
        DRAGGING
    } else if d.state == RISING {
        d.rise_to
    } else {
        LIMP
    }
}
pub fn span(d: &Down) -> Option<f64> {
    (d.state == RISING).then(|| d.rise_ms / 1000.0)
}
pub fn limp(d: &Down) -> bool {
    d.state == LIMP || d.state == ROLLING
}
pub fn lying(d: &Down) -> bool {
    d.state >= LIMP
}
pub fn rolling(d: &Down) -> bool {
    d.state == ROLLING
}

/// Down.allows(posture, act).
pub fn allows(posture: i64, act: &str) -> bool {
    let p = posture;
    let busy = p == LIMP || p == ROLLING || p == CRAWLING || p == RISING;
    match act {
        "swing" | "guard" | "reach" | "wrap" => !busy,
        "heavy" | "stand" | "throw" => p < LIMP,
        _ => false,
    }
}

/// fall.js's tracker.
#[derive(Debug, Clone, Copy, Default)]
pub struct Fall {
    pub air: bool,
    pub top: f64,
    pub ground_y: f64,
    pub was_pushing: bool,
    pub pushed: bool,
}

/// A landing: { top, y, drop, pushed }.
#[derive(Debug, Clone, Copy)]
pub struct Landing {
    pub top: f64,
    pub y: f64,
    pub drop: f64,
    pub pushed: bool,
}

pub fn fall_step(s: &mut Fall, y: f64, grounded: bool, pushing: bool) -> Option<Landing> {
    if grounded {
        if !s.air {
            s.ground_y = y;
            s.was_pushing = pushing;
            return None;
        }
        let top = s.top.max(y);
        let out = Landing { top, y, drop: top - y, pushed: s.pushed };
        s.air = false;
        s.ground_y = y;
        s.was_pushing = pushing;
        s.pushed = false;
        return Some(out);
    }
    if !s.air {
        s.air = true;
        s.top = s.ground_y.max(y);
        s.pushed = s.was_pushing || pushing;
    } else {
        s.top = s.top.max(y);
    }
    None
}

pub fn worth(l: Option<&Landing>, step_m: f64) -> bool {
    l.is_some_and(|l| l.drop > step_m)
}
