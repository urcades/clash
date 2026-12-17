//! Dm (game/client/dm.js): the deathmatch's words, as far as the host
//! needs them. Line for line.

/// The lines whose second word is the body that acts.
pub const BODY_FIRST: &[&str] = &[
    "chill", "reload", "windup", "nock", "letdown", "fetch", "stance", "fall", "fallcheck", "swap", "put", "stow", "draw", "guard", "grip", "stone", "wrap", "wrap-done", "wrap-stop", "pull", "pull-done", "pull-stop", "pull-from", "strip", "strip-done", "strip-stop", "wear", "wear-done", "wear-stop", "belt", "unbelt", "hang", "unhang", "hone", "mend", "gear", "pack", "unpack", "wet", "heat", "light", "use", "plate", "pick", "rolls", "clotting", "pain", "surge", "grit", "retch", "suffocate", "undead", "kind", "figures", "grow", "obsidian", "suit", "don", "loose", "fire", "throw",
];
const BLOWS: [&str; 6] = ["strike", "live", "fstrike", "flive", "poise", "dm-at"];

/// A line worded for body 1 said for body `id`.
pub fn mine(line: &str, id: i64) -> String {
    if id == 1 {
        return line.to_string();
    }
    let mut w: Vec<&str> = line.split(' ').collect();
    if !BODY_FIRST.contains(&w[0]) {
        return line.to_string();
    }
    if w[0] == "grip" && w.len() == 2 {
        return format!("grip {id} {}", w[1]);
    }
    if w.get(1) != Some(&"1") {
        return line.to_string();
    }
    let s = id.to_string();
    w[1] = &s;
    w.join(" ")
}

/// The body line `line` names, or None.
pub fn body_of(line: &str) -> Option<i64> {
    let w: Vec<&str> = line.split(' ').collect();
    if !BODY_FIRST.contains(&w[0]) && !BLOWS.contains(&w[0]) {
        return None;
    }
    // Number(w[1]): an integer (" " and "" are 0; undefined NaN)
    let t = w.get(1)?.trim();
    if t.is_empty() {
        return Some(0);
    }
    let v: f64 = t.parse().ok()?;
    (v.is_finite() && v.fract() == 0.0).then_some(v as i64)
}

/// Whether the host says `line`.
pub fn host_line(line: &str, bots: &std::collections::HashSet<i64>, driving: Option<i64>) -> bool {
    match body_of(line) {
        None => true,
        Some(b) => bots.contains(&b) && driving.is_none_or(|d| d == b),
    }
}

// ---- a puppet's poses (dm.js track, push, at, angles) ----

const KEEP: usize = 20;
const EXTRA_MS: f64 = 80.0;
const NEED_KEEP: usize = 90;
const DOFS: usize = 35;

/// A pose as the server sends it (Dm's pose).
#[derive(Debug, Clone)]
pub struct Pose {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub lift: f64,
    pub pitch: f64,
    pub roll: f64,
    pub cdeg: Vec<f64>,
}

/// A body's poses, the clock's offset, how far behind it is drawn.
#[derive(Debug, Clone, Default)]
pub struct Track {
    pub samples: std::collections::VecDeque<(f64, Pose)>,
    pub offset: Option<f64>,
    pub arrived_at: f64,
    pub need: std::collections::VecDeque<f64>,
    pub lag: Option<f64>,
    pub drawn_at: Option<f64>,
}

fn mix(a: f64, b: f64, u: f64) -> f64 {
    a + (b - a) * u
}
fn wrap(a: f64) -> f64 {
    let tp = 2.0 * std::f64::consts::PI;
    a - tp * clash_core::js::round(a / tp)
}

/// Dm.push(tr, t, pose, arrived)
pub fn push(tr: &mut Track, t: f64, pose: Pose, arrived: f64) {
    let last_t = tr.samples.back().map(|s| s.0);
    if last_t.is_some_and(|l| t <= l) {
        return;
    }
    tr.samples.push_back((t, pose));
    if tr.samples.len() > KEEP {
        tr.samples.pop_front();
    }
    let off = arrived - t;
    let crept = match tr.offset {
        None => off,
        Some(o) => o + (arrived - tr.arrived_at).max(0.0) / 1000.0,
    };
    tr.offset = Some(crept.min(off));
    tr.arrived_at = arrived;
    if let Some(l) = last_t {
        tr.need.push_back(arrived - tr.offset.unwrap() - l);
        if tr.need.len() > NEED_KEEP {
            tr.need.pop_front();
        }
    }
}

fn lag_of(tr: &mut Track, now: f64, interp_ms: f64, floor_ms: f64) -> f64 {
    let lo = floor_ms.min(interp_ms);
    let mut want = interp_ms;
    if tr.need.len() >= 10 {
        let (mut first, mut second) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &n in &tr.need {
            if n >= first {
                second = first;
                first = n;
            } else {
                second = second.max(n);
            }
        }
        want = lo.max(interp_ms.min(second + 4.0));
    }
    let dt = tr.drawn_at.map_or(f64::INFINITY, |d| (now - d).max(0.0));
    tr.drawn_at = Some(now);
    match tr.lag {
        Some(l) if dt.is_finite() && dt <= 500.0 => tr.lag = Some(l + (-dt / 10.0).max((dt / 10.0).min(want - l))),
        _ => tr.lag = Some(want),
    }
    tr.lag.unwrap()
}

/// Dm.at(tr, now, interpMs, floorMs): the pose to draw now.
pub fn at(tr: &mut Track, now: f64, interp_ms: f64, floor_ms: Option<f64>) -> Option<Pose> {
    if tr.samples.is_empty() {
        return None;
    }
    let lag = match floor_ms {
        None => interp_ms,
        Some(f) => lag_of(tr, now, interp_ms, f),
    };
    let s = &tr.samples;
    let want = now - tr.offset.unwrap_or(0.0) - lag;
    if want <= s[0].0 {
        return Some(s[0].1.clone());
    }
    let n = s.len();
    if want >= s[n - 1].0 {
        let b = &s[n - 1];
        if n < 2 || b.0 - s[n - 2].0 <= 0.0 || b.0 - s[n - 2].0 > 150.0 {
            return Some(b.1.clone());
        }
        let a = &s[n - 2];
        let u = (want - b.0).min(EXTRA_MS) / (b.0 - a.0);
        let mut p = b.1.clone();
        for k in 0..3 {
            p.pos[k] = b.1.pos[k] + (b.1.pos[k] - a.1.pos[k]) * u;
        }
        p.yaw = b.1.yaw + wrap(b.1.yaw - a.1.yaw) * u;
        return Some(p);
    }
    let mut i = n - 1;
    while s[i - 1].0 > want {
        i -= 1;
    }
    let (a, b) = (&s[i - 1], &s[i]);
    let u = ((want - a.0) / (b.0 - a.0)).clamp(0.0, 1.0);
    let cdeg = (0..DOFS).map(|k| clash_core::js::round(mix(a.1.cdeg.get(k).copied().unwrap_or(0.0), b.1.cdeg.get(k).copied().unwrap_or(0.0), u))).collect();
    Some(Pose {
        pos: [mix(a.1.pos[0], b.1.pos[0], u), mix(a.1.pos[1], b.1.pos[1], u), mix(a.1.pos[2], b.1.pos[2], u)],
        yaw: a.1.yaw + wrap(b.1.yaw - a.1.yaw) * u,
        lift: mix(a.1.lift, b.1.lift, u),
        pitch: a.1.pitch + wrap(b.1.pitch - a.1.pitch) * u,
        roll: a.1.roll + wrap(b.1.roll - a.1.roll) * u,
        cdeg,
    })
}

/// Dm.angles(pose, Cut.JOINT_ORDER, out)
pub fn angles(p: &Pose, rig: &super::rig::Rig, out: &mut clash_core::rig::Angles) {
    let mut k = 0;
    for (key, count) in super::cut::JOINT_ORDER {
        let j = rig.joint_index(key);
        for d in 0..count {
            if let Some(j) = j {
                if d < rig.joints[j].dofs.len() {
                    out.v[j][d] = p.cdeg.get(k).copied().unwrap_or(0.0) / 100.0;
                }
            }
            k += 1;
        }
    }
    out.lift = p.lift;
}
