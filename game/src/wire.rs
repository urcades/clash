//! The bytes and lines that cross the WebSocket. See the stage-1 plan for
//! the table of frames.

use crate::pose::parse_pose;
use crate::rig::DOFS;
use crate::schema::{BodyId, PieceRow, VoxelKey, VoxelRow};
use crate::strike::{MAX_NAME, MAX_SAMPLES, Request, Sample, Struck, clip, valid_name};

/// Marks a removed voxel in a changes frame.
pub const REMOVED: u8 = 255;

fn push_voxel(out: &mut Vec<u8>, key: &VoxelKey, tissue: u8, state: u8) {
    for (axis, c) in [("x", key.x), ("y", key.y), ("z", key.z)] {
        debug_assert!(
            i8::try_from(c).is_ok(),
            "part {} voxel {axis} coordinate {c} does not fit the wire's i8",
            key.part
        );
    }
    out.extend([
        key.part,
        key.x as i8 as u8,
        key.y as i8 as u8,
        key.z as i8 as u8,
        tissue,
        state,
    ]);
}

fn header(kind: u8, body: BodyId, count: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(9 + 6 * count);
    out.push(kind);
    out.extend(body.to_le_bytes());
    out.extend((count as u32).to_le_bytes());
    out
}

/// Frame 1: every voxel of one body.
pub fn snapshot(body: BodyId, voxels: &[(VoxelKey, VoxelRow)]) -> Vec<u8> {
    let mut out = header(1, body, voxels.len());
    for (key, row) in voxels {
        push_voxel(&mut out, key, row.tissue as u8, row.state as u8);
    }
    out
}

/// Frame 2: voxels of one body that changed; `None` is a removal (state
/// 255, tissue 0).
pub fn changes(body: BodyId, changes: &[(VoxelKey, Option<VoxelRow>)]) -> Vec<u8> {
    let mut out = header(2, body, changes.len());
    for (key, row) in changes {
        match row {
            Some(row) => push_voxel(&mut out, key, row.tissue as u8, row.state as u8),
            None => push_voxel(&mut out, key, 0, REMOVED),
        }
    }
    out
}

/// The `scale` text frame: millimetres per voxel, sent before `anatomy`.
pub fn scale(mm: i32) -> String {
    format!("scale\n{mm}")
}

/// The `tuning` text frame: one `<key> <value>` line per knob.
pub fn tuning(values: &[(String, i64)]) -> String {
    let mut out = String::from("tuning\n");
    for (key, value) in values {
        out.push_str(&format!("{key} {value}\n"));
    }
    out
}

/// The `arms` text frame: the weapons and attacks as JSON
/// (`arms::arms_json`).
pub fn arms(json: &str) -> String {
    format!("arms\n{json}")
}

/// The `struck` text frame, the reply to a strike's sender:
/// `<id> <removed> <crushed> <stopped_pm> <momentum> <absorbed>`.
pub fn struck(s: &Struck) -> String {
    format!(
        "struck\n{} {} {} {} {} {}",
        s.id, s.removed, s.crushed, s.stopped_pm, s.momentum, s.absorbed
    )
}

/// The `caps` text frame: one `<body> <part_works bits> <caps bits>\n`
/// line per body, bits as decimal (bit `i` of the first is part `i`, of
/// the second capability `i` in `caps`).
pub fn caps(bodies: &[(BodyId, u16, u8)]) -> String {
    let mut out = String::from("caps\n");
    for (body, parts, held) in bodies {
        out.push_str(&format!("{body} {parts} {held}\n"));
    }
    out
}

/// The `pieces` text frame: one line per loose body, `<id> <kind> <origin>
/// <born_ms> <item or -> <rested 0|1> <7 at ints> <6 vel ints> <n> <n
/// frozen ints>`. With no pieces it is just `pieces\n`; it is always sent
/// on connect, after the snapshots.
pub fn pieces(rows: &[(BodyId, PieceRow)]) -> String {
    let mut out = String::from("pieces\n");
    for (id, p) in rows {
        let item = if p.item.is_empty() { "-" } else { &p.item };
        out.push_str(&format!(
            "{id} {} {} {} {item} {}",
            p.kind as u8, p.origin, p.born_ms, p.rested as u8
        ));
        for v in p.at.iter().chain(&p.vel) {
            out.push_str(&format!(" {v}"));
        }
        out.push_str(&format!(" {}", p.frozen.len()));
        for v in &p.frozen {
            out.push_str(&format!(" {v}"));
        }
        out.push('\n');
    }
    out
}

/// The words of a `strike` line before the sample count: `strike`,
/// attacker, target, weapon, attack, variant, speed, charge, the pose.
const STRIKE_HEAD: usize = 8 + 5 + DOFS;
/// The most words a `strike` line can have.
const MAX_STRIKE_WORDS: usize = STRIKE_HEAD + 1 + 6 * MAX_SAMPLES;
/// The longest a `strike` line can be: the three names, and every other
/// word an `i32` (at most 11 characters) with a separator.
const MAX_STRIKE_BYTES: usize = 3 * (MAX_NAME + 1) + (MAX_STRIKE_WORDS - 3) * 12;

/// `strike <attacker> <target> <weapon> <attack> <variant> <speed_mm_s>
/// <charge_pm> <5 + DOFS pose ints> <n> <6n sample ints>`. Bounded before
/// anything is allocated from the line: its length, its word count, then
/// `n`. The charge is any `i32` here; `strike::apply` clamps it. A line
/// without it (the format before charge) does not add up and is refused.
fn parse_strike(line: &str) -> Result<Request, String> {
    if line.len() > MAX_STRIKE_BYTES {
        return Err(format!(
            "a strike line is at most {MAX_STRIKE_BYTES} bytes, not {}",
            line.len()
        ));
    }
    let words: Vec<&str> = line.split_whitespace().take(MAX_STRIKE_WORDS + 1).collect();
    if !(STRIKE_HEAD + 1..=MAX_STRIKE_WORDS).contains(&words.len()) {
        return Err(format!(
            "a strike line has {}..={MAX_STRIKE_WORDS} words",
            STRIKE_HEAD + 1
        ));
    }
    fn num<T: std::str::FromStr>(word: &str, what: &str) -> Result<T, String> {
        word.parse()
            .map_err(|_| format!("{what} {:?} is not an integer in range", clip(word)))
    }
    let name = |word: &str| {
        if valid_name(word) {
            Ok(word.to_string())
        } else {
            Err(format!("{:?} is not a valid name", clip(word)))
        }
    };
    let pose_ints = words[8..STRIKE_HEAD]
        .iter()
        .map(|w| num::<i64>(w, "pose value"))
        .collect::<Result<Vec<_>, _>>()?;
    let n: usize = num(words[STRIKE_HEAD], "sample count")?;
    if !(2..=MAX_SAMPLES).contains(&n) {
        return Err(format!("a path has 2..={MAX_SAMPLES} samples, not {n}"));
    }
    let ints = &words[STRIKE_HEAD + 1..];
    if ints.len() != 6 * n {
        return Err(format!(
            "{n} samples are {} integers, not {}",
            6 * n,
            ints.len()
        ));
    }
    let mut path = Vec::with_capacity(n);
    for s in ints.as_chunks::<6>().0 {
        let mut v = [0f32; 6];
        for (out, w) in v.iter_mut().zip(s) {
            *out = num::<i32>(w, "sample coordinate")? as f32;
        }
        path.push(Sample {
            base: [v[0], v[1], v[2]],
            tip: [v[3], v[4], v[5]],
        });
    }
    Ok(Request {
        attacker: num(words[1], "attacker")?,
        target: num(words[2], "target")?,
        weapon: name(words[3])?,
        attack: name(words[4])?,
        variant: name(words[5])?,
        speed_mm_s: num(words[6], "speed")?,
        charge_pm: num(words[7], "charge")?,
        pose: parse_pose(&pose_ints)?,
        path,
    })
}

#[derive(Debug, PartialEq)]
pub enum ClientMsg {
    Set(String, i64),
    ResetTuning,
    Strike(Box<Request>),
    Reset,
}

pub fn parse(line: &str) -> Result<ClientMsg, String> {
    // no request has more than three words: a fourth makes any unknown
    let words: Vec<&str> = line.split_whitespace().take(4).collect();
    match words.as_slice() {
        ["strike", ..] => parse_strike(line).map(|r| ClientMsg::Strike(Box::new(r))),
        ["reset"] => Ok(ClientMsg::Reset),
        ["reset-tuning"] => Ok(ClientMsg::ResetTuning),
        ["set", key, value] => value
            .parse()
            .map(|v| ClientMsg::Set(key.to_string(), v))
            .map_err(|_| format!("{value:?} is not an integer")),
        _ => Err(format!("unknown request {:?}", clip(line))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::pose::Pose;
    use crate::rig::DOFS;
    use crate::strike::{MAX_SAMPLES, Sample};

    #[test]
    fn scale_frame_is_kind_newline_millimetres() {
        assert_eq!(scale(20), "scale\n20");
        assert_eq!(scale(25), "scale\n25");
    }

    #[test]
    fn struck_caps_and_arms_frames() {
        let s = Struck {
            id: 77,
            removed: 12,
            crushed: 3,
            stopped_pm: -1,
            momentum: 150,
            absorbed: 140,
        };
        assert_eq!(struck(&s), "struck\n77 12 3 -1 150 140");
        assert_eq!(
            caps(&[(1, 65535, 63), (2, 65503, 62)]),
            "caps\n1 65535 63\n2 65503 62\n"
        );
        assert_eq!(arms("{\"weapons\":{}}"), "arms\n{\"weapons\":{}}");
    }

    /// `strike` with a pose of 40 integers and `n` samples.
    fn line(head: &str, pose: &[i64], n: &str, samples: &[[i64; 6]]) -> String {
        let mut words = vec![head.to_string()];
        words.extend(pose.iter().map(i64::to_string));
        words.push(n.to_string());
        for s in samples {
            words.extend(s.iter().map(i64::to_string));
        }
        words.join(" ")
    }

    const HEAD: &str = "strike 1 2 broadsword heavy backhand 2500 750";

    fn pose_ints() -> Vec<i64> {
        let mut v = vec![0i64; 5 + DOFS];
        (v[0], v[1], v[2], v[3], v[4]) = (100, 0, -1500, 700, -40);
        v[5 + 12] = 4500;
        v
    }

    fn two() -> Vec<[i64; 6]> {
        vec![[1, 2, 3, 4, 5, 6], [-10, 1200, -300, 800, 1250, -310]]
    }

    #[test]
    fn parses_a_strike_line() {
        let msg = parse(&line(HEAD, &pose_ints(), "2", &two())).unwrap();
        let ClientMsg::Strike(req) = msg else {
            panic!("{msg:?}")
        };
        let mut pose = Pose::rest([100, 0, -1500], 700);
        pose.lift_mm = -40;
        pose.angles_cdeg[12] = 4500;
        let want = Request {
            attacker: 1,
            target: 2,
            weapon: "broadsword".into(),
            attack: "heavy".into(),
            variant: "backhand".into(),
            speed_mm_s: 2500,
            charge_pm: 750,
            pose,
            path: vec![
                Sample {
                    base: [1.0, 2.0, 3.0],
                    tip: [4.0, 5.0, 6.0],
                },
                Sample {
                    base: [-10.0, 1200.0, -300.0],
                    tip: [800.0, 1250.0, -310.0],
                },
            ],
        };
        assert_eq!(*req, want);
        // extra whitespace is fine, and so is the most samples
        let spaced = line(HEAD, &pose_ints(), "2", &two()).replace(' ', "  \t");
        assert!(matches!(parse(&spaced), Ok(ClientMsg::Strike(_))));
        let most = vec![[0; 6]; MAX_SAMPLES];
        let ClientMsg::Strike(req) = parse(&line(HEAD, &pose_ints(), "64", &most)).unwrap() else {
            panic!()
        };
        assert_eq!(req.path.len(), MAX_SAMPLES);
        assert_eq!(parse("reset"), Ok(ClientMsg::Reset));
    }

    /// The charge is read as sent; `strike::apply` clamps it into 0..=1000.
    #[test]
    fn a_strike_carries_its_charge() {
        for charge in [0, 1000, -3, 5000] {
            let head = format!("strike 1 2 broadsword heavy slash 2500 {charge}");
            let ClientMsg::Strike(req) = parse(&line(&head, &pose_ints(), "2", &two())).unwrap()
            else {
                panic!()
            };
            assert_eq!(req.charge_pm, charge);
        }
    }

    /// A line in the format before charge (no charge after the speed) is
    /// refused as malformed, as every other strike line that is not in
    /// the format is: its words no longer add up.
    #[test]
    fn a_strike_without_its_charge_is_refused() {
        let old = "strike 1 2 broadsword heavy slash 2500";
        for n in [2, 3, MAX_SAMPLES] {
            let samples = vec![[7; 6]; n];
            let err = parse(&line(old, &pose_ints(), &n.to_string(), &samples)).unwrap_err();
            assert!(err.len() < 200, "{err}");
        }
        let beyond = "strike 1 2 broadsword heavy slash 2500 3000000000";
        assert!(parse(&line(beyond, &pose_ints(), "2", &two())).is_err());
    }

    #[test]
    fn rejects_malformed_strike_lines() {
        let pose = pose_ints();
        let mut bad = vec![
            ("too few ints", line(HEAD, &pose[..39], "2", &two())),
            ("no samples at all", line(HEAD, &pose, "", &[])),
            (
                "non-integer",
                line(HEAD, &pose, "2", &two()).replace("1200", "12.5"),
            ),
            ("NaN", line(HEAD, &pose, "2", &two()).replace("1200", "NaN")),
            ("n not matching", line(HEAD, &pose, "3", &two())),
            ("n short", line(HEAD, &pose, "1", &two())),
            ("n = 0", line(HEAD, &pose, "0", &[])),
            ("n = 1", line(HEAD, &pose, "1", &two()[..1])),
            ("n = 65", line(HEAD, &pose, "65", &vec![[0; 6]; 65])),
            ("n huge", line(HEAD, &pose, "4000000000", &two())),
            ("n negative", line(HEAD, &pose, "-2", &two())),
            (
                "sample beyond i32",
                line(HEAD, &pose, "2", &two()).replace("1200", "3000000000"),
            ),
            (
                "pose beyond i32",
                line(HEAD, &pose, "2", &two()).replace("4500", "3000000000"),
            ),
            (
                "lift beyond",
                line(HEAD, &pose, "2", &two()).replace("-40", "-2001"),
            ),
            (
                "bad body",
                line(
                    "strike x 2 broadsword heavy backhand 0 0",
                    &pose,
                    "2",
                    &two(),
                ),
            ),
            (
                "bad speed",
                line(
                    "strike 1 2 broadsword heavy backhand fast 0",
                    &pose,
                    "2",
                    &two(),
                ),
            ),
            (
                "bad charge",
                line(
                    "strike 1 2 broadsword heavy backhand 0 full",
                    &pose,
                    "2",
                    &two(),
                ),
            ),
            (
                "bad name",
                line(
                    "strike 1 2 broad/sword heavy backhand 0 0",
                    &pose,
                    "2",
                    &two(),
                ),
            ),
            (
                "long name",
                line(
                    &format!("strike 1 2 {} heavy a 0 0", "w".repeat(33)),
                    &pose,
                    "2",
                    &two(),
                ),
            ),
            ("garbage", "strike banana".into()),
            ("bare", "strike".into()),
            ("reset with args", "reset now".into()),
            ("far too long", format!("{HEAD} {}", "1 ".repeat(100_000))),
        ];
        bad.push((
            "trailing word",
            format!("{} 9", line(HEAD, &pose, "2", &two())),
        ));
        for (name, text) in bad {
            let err = parse(&text).expect_err(&format!("{name}: {text:.80}"));
            assert!(err.len() < 200, "{name}: a long error: {err:.300}");
        }
        let err = parse(&"fly ".repeat(10_000)).unwrap_err();
        assert!(err.len() < 200, "{err:.300}");
    }
}
