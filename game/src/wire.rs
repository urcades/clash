//! The bytes and lines that cross the WebSocket. See the stage-1 plan for
//! the table of frames.

use crate::bodies::PLAYER;
#[cfg(test)]
use crate::bodies::CLONE;
use crate::clash::{Clash, WeaponState};
use crate::paint::{ArenaCell, Entry, FaceCell, MAX_ENTRIES};
use crate::pose::{POSE_INTS, parse_pose};
use crate::rack::{PutTo, Take};
use crate::schema::{
    BodyId, Break, Cause, Death, ItemId, ItemVoxel, PieceRow, RACK_PLACES, Stance, VoxelKey,
    VoxelRow, Wound,
};
use crate::strike::{
    MAX_NAME, MAX_SAMPLES, MAX_SPAN_MS, MAX_TARGETS, Placement, Request, Sample, Struck, Target,
    Winds, check_rigid, clip, valid_name,
};

/// Marks a removed voxel in a changes frame.
pub const REMOVED: u8 = 255;

/// Bytes per voxel record: part, x, y, z, tissue, state, mark.
pub const VOXEL_RECORD: usize = 7;

fn push_voxel(out: &mut Vec<u8>, key: &VoxelKey, tissue: u8, state: u8, mark: u8) {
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
        mark,
    ]);
}

fn header(kind: u8, body: BodyId, count: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(9 + VOXEL_RECORD * count);
    out.push(kind);
    out.extend(body.to_le_bytes());
    out.extend((count as u32).to_le_bytes());
    out
}

/// Frame 1: every voxel of one body, `VOXEL_RECORD` bytes each.
pub fn snapshot(body: BodyId, voxels: &[(VoxelKey, VoxelRow)]) -> Vec<u8> {
    let mut out = header(1, body, voxels.len());
    for (key, row) in voxels {
        push_voxel(&mut out, key, row.tissue as u8, row.state as u8, row.mark);
    }
    out
}

/// Frame 2: voxels of one body that changed; `None` is a removal (state
/// 255, tissue 0, mark 0).
pub fn changes(body: BodyId, changes: &[(VoxelKey, Option<VoxelRow>)]) -> Vec<u8> {
    change_records(body, changes.iter().map(|(key, row)| (key, row.as_ref())))
}

pub(crate) fn change_records<'a>(
    body: BodyId,
    changes: impl ExactSizeIterator<Item = (&'a VoxelKey, Option<&'a VoxelRow>)>,
) -> Vec<u8> {
    let mut out = header(2, body, changes.len());
    for (key, row) in changes {
        match row {
            Some(row) => push_voxel(&mut out, key, row.tissue as u8, row.state as u8, row.mark),
            None => push_voxel(&mut out, key, 0, REMOVED, 0),
        }
    }
    out
}

/// Items as matter, slice 1: bytes per item voxel record in frame 5: x,
/// y, z (i16 each), material, purpose, zone, state, mark, r, g, b; slice
/// 3a-1: then the body part an armour voxel sits on (0 a weapon's).
pub const ITEM_RECORD: usize = 15;

/// Items as matter, slice 1: frame 5, every voxel of one item, whole (sent
/// again whole whenever any of them changes; none when the item is gone):
/// a snapshot's header with the item id where a snapshot has its body, then
/// `ITEM_RECORD` bytes a voxel, in its model's order, little endian. Sent
/// only to a browser that asked (`items`).
pub fn item_voxels(item: ItemId, voxels: &[ItemVoxel]) -> Vec<u8> {
    let mut out = Vec::with_capacity(9 + ITEM_RECORD * voxels.len());
    out.push(5);
    out.extend(item.to_le_bytes());
    out.extend((voxels.len() as u32).to_le_bytes());
    for v in voxels {
        push_item(&mut out, v);
    }
    out
}

fn push_item(out: &mut Vec<u8>, v: &ItemVoxel) {
    for c in [v.x, v.y, v.z] {
        out.extend(c.to_le_bytes());
    }
    out.extend([v.material, v.purpose, v.zone, v.state, v.mark]);
    out.extend(v.rgb);
    out.push(v.part);
}

// Negotiated by /ws?dm=...&vox=1. Group like bytes before the existing
// WebSocket compressor. Tiny frames keep their original representation.
pub(crate) fn columnar(bytes: Vec<u8>) -> Vec<u8> {
    if bytes.len() < kit::ws::SQUEEZE {
        return bytes;
    }
    let stride = match bytes[0] {
        1 | 2 => VOXEL_RECORD,
        5 => ITEM_RECORD,
        _ => return bytes,
    };
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&bytes[..9]);
    out[0] |= 0x80;
    columns(&mut out, &bytes[9..], stride);
    out
}

fn columns(out: &mut Vec<u8>, rows: &[u8], stride: usize) {
    debug_assert_eq!(rows.len() % stride, 0);
    for i in 0..stride {
        out.extend(rows.iter().skip(i).step_by(stride).copied());
    }
}

/// Stored armour snapshot. Keep Fold3's actual key through deletions.
/// The final two columns are key minus row number, usually all zero.
pub(crate) fn armour_snapshot(item: ItemId, epoch: u64, keys: &[u16], voxels: &[ItemVoxel]) -> Vec<u8> {
    debug_assert_eq!(keys.len(), voxels.len());
    let mut out = header(0x88, item, voxels.len());
    out.reserve(8 + (ITEM_RECORD + 2) * voxels.len());
    out.extend(epoch.to_le_bytes());
    let rows = item_voxels(item, voxels);
    columns(&mut out, &rows[9..], ITEM_RECORD);
    for shift in [0, 8] {
        out.extend(keys.iter().enumerate().map(|(i, &key)| ((key - i as u16) >> shift) as u8));
    }
    out
}

/// Sparse replacements and removals, addressed relative to one exact
/// snapshot. Never depend on dense positions after a deleted cell.
pub(crate) fn armour_patch(item: ItemId, before: u64, epoch: u64, rows: &std::collections::BTreeMap<u16, Option<ItemVoxel>>) -> Vec<u8> {
    let mut out = header(9, item, rows.len());
    out.extend(before.to_le_bytes());
    out.extend(epoch.to_le_bytes());
    for (&key, row) in rows {
        out.extend(key.to_le_bytes());
        out.push(u8::from(row.is_some()));
        if let Some(v) = row {
            push_item(&mut out, v);
        }
    }
    out
}

/// The new-game screens, slice 3: frame 6, what starting kit `kit` looks
/// like on lineup body `index` (`kits::look`), for the screens' figures:
/// a snapshot's header with `index × 16 + kit` where a snapshot has its
/// body, then frame 5's `ITEM_RECORD` bytes a cell (x, y, z in its part's
/// frame; material, purpose, zone, state and mark 0; its colour; its
/// part).
pub fn kit_look(index: u32, kit: u8, cells: &[crate::kits::LookCell]) -> Vec<u8> {
    let mut out = Vec::with_capacity(9 + ITEM_RECORD * cells.len());
    out.push(6);
    out.extend((index * 16 + u32::from(kit)).to_le_bytes());
    out.extend((cells.len() as u32).to_le_bytes());
    for (part, at, rgb) in cells {
        for c in at {
            out.extend(c.to_le_bytes());
        }
        out.extend([0, 0, 0, 0, 0]);
        out.extend(rgb);
        out.push(*part as u8);
    }
    out
}

/// Items as matter, slice 3a-1: the `armour` text frame, one `<body>
/// <item> <piece> <suit>` line per armour piece worn (piece 0..16,
/// `armour::PIECE_NAMES`; slice 3b: the suit the piece is from, 0..4,
/// `armour::SUITS`); sent right after `floor`, in the same frame's text (a
/// browser that does not know it reads only `floor`'s lines).
pub fn armour(rows: &[(BodyId, ItemId, u8, u8)]) -> String {
    let mut out = String::from("armour\n");
    for (body, item, piece, suit) in rows {
        out.push_str(&format!("{body} {item} {piece} {suit}\n"));
    }
    out
}

/// The armour stand (6d): the `stand` block, one `<body> <item> <suit>
/// <piece>` line per piece hanging on a stand (`body`'s own; suit 1..4,
/// piece 0..16); sent after the `armour` block, in the `floor` frame's
/// text.
pub fn stand(rows: &[(BodyId, ItemId, u8, u8)]) -> String {
    let mut out = String::from("stand\n");
    for (body, item, suit, piece) in rows {
        out.push_str(&format!("{body} {item} {suit} {piece}\n"));
    }
    out
}

/// (Bodies, slice 5) The `shed` block, one `<item> <piece>` line per
/// loose armour piece (piece 0..16); sent after the `stand` block, before
/// `arrows`, in the `floor` frame's text.
pub fn shed(rows: &[(ItemId, u8)]) -> String {
    let mut out = String::from("shed\n");
    for (item, piece) in rows {
        out.push_str(&format!("{item} {piece}\n"));
    }
    out
}

/// The bow (ranged, slice 1): the `arrows` block, one line per arrow by
/// where it is: `0 <arrow> <bow> <slot>` in a quiver, `1 <arrow> <by>` in
/// flight, `2 <arrow> <x y z mm> <qx qy qz qw × 10000>` stuck or lying in
/// the room (its tip, and the turn from +y to its tail-to-tip way), `3
/// <arrow> <body> <part> <cell x y z> <dir x y z × 1000>` lodged in a body
/// (in its part's frame), `4 <arrow> <shield item> <at x y z mm> <dir x y z
/// × 1000>` in a shield (in its model's frame, slice 2), `5 <arrow> <body>
/// <slot>` carried by a body with no bow (throwing, slice 3); sent last in
/// the `floor` frame's text.
pub fn arrows(rows: &[(ItemId, crate::schema::Place)]) -> String {
    let mut out = String::new();
    append_arrows(&mut out, rows, false);
    out
}

/// Full inventories with `quivers=1` can carry consecutive item IDs
/// and consecutive slots as one line. Holes, bow changes and individual
/// projectiles retain their exact positions in the ordered stream.
pub(crate) fn append_arrows(out: &mut String, rows: &[(ItemId, crate::schema::Place)], ranges: bool) {
    use crate::schema::Place;
    use std::fmt::Write;
    out.push_str("arrows\n");
    let mut rows = rows.iter().peekable();
    while let Some((arrow, at)) = rows.next() {
        match at {
            Place::Quiver { bow, slot } => {
                let mut count = 1u32;
                if ranges {
                    while let Some((id, Place::Quiver { bow: b, slot: s })) = rows.peek() {
                        if b != bow || arrow.checked_add(count) != Some(*id)
                            || u32::from(*slot) + count != u32::from(*s)
                        {
                            break;
                        }
                        count += 1;
                        rows.next();
                    }
                }
                if count == 1 {
                    writeln!(out, "0 {arrow} {bow} {slot}").unwrap();
                } else {
                    writeln!(out, "6 {arrow} {bow} {slot} {count}").unwrap();
                }
            }
            Place::Flying { by } => out.push_str(&format!("1 {arrow} {by}
")),
            Place::Stuck { at } => {
                out.push_str(&format!("2 {arrow}"));
                for v in at {
                    out.push_str(&format!(" {v}"));
                }
                out.push('\n');
            }
            Place::Lodged { body, part, cell, dir } => out.push_str(&format!(
                "3 {arrow} {body} {part} {} {} {} {} {} {}\n",
                cell[0], cell[1], cell[2], dir[0], dir[1], dir[2]
            )),
            Place::InShield { item, at, dir } => out.push_str(&format!(
                "4 {arrow} {item} {} {} {} {} {} {}\n",
                at[0], at[1], at[2], dir[0], dir[1], dir[2]
            )),
            Place::Carried { body, slot } => out.push_str(&format!("5 {arrow} {body} {slot}\n")),
            _ => {}
        }
    }
}

/// The bow: the `shot` text frame, the reply to a shot: `<arrow>` and then
/// [`struck`]'s figures.
pub fn shot(arrow: ItemId, s: &Struck) -> String {
    format!("shot\n{arrow} {}", &struck(s)["struck\n".len()..])
}

/// Items as matter, slice 1: the `floor` text frame, one `<body> <item>`
/// line per item lying loose (`Place::Floor`), so the browser draws each
/// from its own voxels. Sent only to a browser that asked (`items`).
pub fn floor(rows: &[(BodyId, ItemId)]) -> String {
    let mut out = String::from("floor\n");
    for (body, item) in rows {
        out.push_str(&format!("{body} {item}\n"));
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
/// `<id> <removed> <crushed> <stopped_pm> <momentum> <absorbed> <p>` and
/// then the `p` ids of the pieces it cut loose.
pub fn struck(s: &Struck) -> String {
    let mut out = format!(
        "struck\n{} {} {} {} {} {} {}",
        s.id,
        s.removed,
        s.crushed,
        s.stopped_pm,
        s.momentum,
        s.absorbed,
        s.pieces.len()
    );
    for id in &s.pieces {
        out.push_str(&format!(" {id}"));
    }
    // (bodies, slice 1) the parts it reached, when it reached any: ` w <n>`
    // and n `<body> <part>` pairs, first touched first
    if !s.reached.is_empty() {
        out.push_str(&format!(" w {}", s.reached.len()));
        for (body, part) in &s.reached {
            out.push_str(&format!(" {body} {part}"));
        }
    }
    // (blades turned by armour, shown) when armour turned the edge or
    // point: ` t <pm>`, per mille of the path's time as `stopped_pm`
    if s.turned_pm >= 0 {
        out.push_str(&format!(" t {}", s.turned_pm));
    }
    out
}

/// (Blades turned by armour, shown) The `glanced` text frame: one
/// `<attacker> <body> <part> <x> <y> <z> <e|p> <momentum>` line per body
/// whose worn armour turned a blow's edge (`e`) or point (`p`): the armour
/// voxel's part and its cell in that part's frame, and the blow's starting
/// momentum; to every page, so each shows the sparks and hears the ring.
/// None when nothing was turned.
pub fn glanced(attacker: BodyId, s: &Struck) -> Option<String> {
    if s.glanced.is_empty() {
        return None;
    }
    let mut out = String::from("glanced\n");
    for g in &s.glanced {
        let [x, y, z] = g.cell;
        out.push_str(&format!("{attacker} {} {} {x} {y} {z} {} {}\n", g.body, g.part, if g.point { "p" } else { "e" }, s.momentum));
    }
    Some(out)
}

/// (Solid bodies, slice 2) The `shove` text frame: one `<body> <vx> <vz>`
/// line per body a blow pushed, the level speed (mm/s) it is carried back
/// at ([`crate::push`]). Sent after the blow's own reply (`struck`,
/// `lived`, `flailed`, `shot`), and only when it pushed a body; in the
/// deathmatch, to the page that owns the body.
/// (Slice 4) Each line ends `1` when the shove was past the body's balance
/// (it is knocked down: [`crate::push::knocks`]), else `0`.
pub fn shoves(rows: &[(BodyId, [i32; 2], bool)]) -> String {
    let mut out = String::from("shove\n");
    for (body, v, down) in rows {
        out.push_str(&format!("{body} {} {} {}\n", v[0], v[1], u8::from(*down)));
    }
    out
}

/// The `lived` text frame, the reply to a live contact (the force model,
/// slice 1): [`struck`]'s figures under its own word, so a live reply is
/// never taken for a strike's.
pub fn lived(s: &Struck) -> String {
    format!("lived{}", &struck(s)["struck".len()..])
}

/// The `flailed` text frame, the reply to a flail line (the flail, slice
/// 3): [`struck`]'s figures under its own word.
pub fn flailed(s: &Struck) -> String {
    format!("flailed{}", &struck(s)["struck".len()..])
}

/// The `met` text frame (the force model, slice 3): a live contact's
/// meeting of weapons, sent before its `lived`, [`clash`]'s figures under
/// its own word (a live contact has no swing for the browser to halt).
pub fn met(c: &Clash) -> String {
    format!("met{}", &clash(c)["clash".len()..])
}

/// The `clash` text frame, to a strike's sender before its `struck`:
/// `<attacker> <defender> <outcome T|S|B> <at_pm> <left_pm> <dx> <dy>
/// <dz>`: through, stopped or both; the meeting's place in the path's
/// time, per mille; the thousandths of the attacker's momentum left (0
/// unless through); the attacker's travel there, a unit vector × 1000.
/// When the struck weapon was guarding, a tail ` g <push_mm> <open_ms>`:
/// how far the blocker is pushed along the travel (mm) and how long it is
/// knocked open from the meeting (ms, 0 when it was not); with no guard
/// the frame is exactly as before. When that guard parried (stage 3B-3),
/// after the guard's tail a second, ` p <back_mm> <open_ms>`: how far the
/// attacker is knocked back (mm) and how long it is opened from the
/// meeting (ms); without a parry the frame is exactly as before. Stage
/// 3C: the guard's tail carries a third number, what the guard took off
/// the blow (whole units of momentum), ` g <push_mm> <open_ms> <taken>`,
/// a parry's too (` g 0 0 <taken> p …`). Stage 3D-3: when the attacker's
/// edge bit into a yielding face, after those tails a last, ` k <ms>`:
/// how much longer the attacker is held (whole ms, only when above 0);
/// with no bite the frame is exactly as before.
pub fn clash(c: &Clash) -> String {
    let mut out = format!(
        "clash\n{} {} {} {} {} {} {} {}",
        c.attacker,
        c.defender,
        c.outcome.letter(),
        c.at_pm,
        c.left_pm,
        c.dir[0],
        c.dir[1],
        c.dir[2]
    );
    if let Some(g) = &c.guard {
        out.push_str(&format!(" g {} {} {}", g.push_mm, g.open_ms, g.taken));
    }
    if let Some(p) = &c.parry {
        out.push_str(&format!(" p {} {}", p.back_mm, p.open_ms));
    }
    if c.bite_ms > 0 {
        out.push_str(&format!(" k {}", c.bite_ms));
    }
    out
}

/// The `caps` text frame: one `<body> <part_works bits> <caps bits>
/// <lungs_pm>\n` line per body, bits as decimal (bit `i` of the first is
/// part `i`, of the second capability `i` in `caps`); the last, the share
/// of the body's lungs still intact, per mille (stage 3C: the torso's
/// intact Lung voxels over its spawn count; 1000 with no spawn count).
/// (Cords) Then the numb parts' bits (`cords::numb`) and the bits of the
/// parts whose tendon is cut (`tendon_ok` false), each as decimal.
pub fn caps(bodies: &[(BodyId, u16, u8, i64, u16, u16)]) -> String {
    let mut out = String::from("caps\n");
    for (body, parts, held, lungs, numb, cut) in bodies {
        out.push_str(&format!("{body} {parts} {held} {lungs} {numb} {cut}\n"));
    }
    out
}

/// Stats and builds, slice 2: a named body's voxels for the choice, a
/// binary frame of kind 4 laid out as a snapshot (`header`, then each
/// voxel's record) with the body's place in `build::NAMED` where a
/// snapshot has its body id. The parts' cells are in each part's own
/// frame, as a snapshot's.
pub fn lineup(index: u32, fills: &[crate::voxels::Fill]) -> Vec<u8> {
    let count = fills.iter().map(Vec::len).sum();
    let mut out = header(4, index, count);
    for (part, fill) in fills.iter().enumerate() {
        for &((x, y, z), t) in fill {
            let key = VoxelKey {
                body: index,
                part: part as crate::schema::PartIx,
                x,
                y,
                z,
            };
            push_voxel(&mut out, &key, t as u8, 0, 0);
        }
    }
    out
}

/// The `lineup` text frame: one `<index> <name> <frame> <muscle> <fat>
/// <endurance> <speed> <weight_g>` line per named body; (creatures 1a)
/// the six men at 0-5, then the six women at 6-11, each woman's line
/// ending ` female` ([`lineup_builds`]).
pub fn lineup_names() -> String {
    let mut out = String::from("lineup\n");
    for (i, (name, b)) in lineup_builds().iter().enumerate() {
        let [f, m, fat, e, sp] = b.values();
        let form = if b.form == crate::sculpt::FEMALE { " female" } else { "" };
        out.push_str(&format!("{i} {name} {f} {m} {fat} {e} {sp} {}{form}\n", crate::build::build_weight_g(b)));
    }
    out
}

/// The chooser's bodies, by lineup index (creatures 1a): the named builds
/// as men, then as women; (the ladder, slice 1) in the ring only the
/// slight body, a man and a woman: every run starts slight (the others
/// stay in the ` panel's figures, and `choose` still takes any name).
pub fn lineup_builds() -> Vec<(&'static str, crate::build::Build)> {
    let ring = crate::place::is_ring();
    let named = || crate::build::NAMED.iter().filter(move |(n, _)| !ring || *n == "slight");
    let men = named().map(|(n, b)| (*n, *b));
    let women = named().map(|(n, b)| (*n, b.in_form(crate::sculpt::FEMALE)));
    men.chain(women).collect()
}

/// The `figures` text frame (stats and builds): one line per standing
/// body, `<body> <frame> <muscle> <fat> <endurance> <speed> <weight_g>`,
/// the five figures per mille ([`crate::build`]) and the body's weight at
/// spawn (its voxels by tissue, grams).
pub fn figures(rows: &[(BodyId, crate::build::Build, i64)]) -> String {
    let mut out = String::from("figures\n");
    for (body, b, w) in rows {
        let [f, m, fat, e, s] = b.values();
        out.push_str(&format!("{body} {f} {m} {fat} {e} {s} {w}\n"));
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
        push_piece(&mut out, *id, p);
        out.push('\n');
    }
    out
}

// Shared by the initial snapshot and individual committed piece edits.
// Write into one buffer, including the frozen pose.
pub(crate) fn push_piece(out: &mut String, id: BodyId, p: &PieceRow) {
    use std::fmt::Write;
    let item = if p.item.is_empty() { "-" } else { &p.item };
    write!(out, "{id} {} {} {} {item} {}", p.kind as u8, p.origin, p.born_ms, p.rested as u8).unwrap();
    for v in p.at.iter().chain(&p.vel) {
        write!(out, " {v}").unwrap();
    }
    write!(out, " {}", p.frozen.len()).unwrap();
    for v in &p.frozen {
        write!(out, " {v}").unwrap();
    }
}

/// The `wounds` text frame: one line per wound, `<body> <seq> <part> <3
/// cell ints> <3 out ints> <size> <class> <severed 0|1> <at_ms>` (cell
/// part-local, out a unit vector × 1000 in the part's bone frame). With no
/// wounds it is just `wounds\n`; it is always sent on connect, after
/// `pieces`.
pub fn wounds(rows: &[((BodyId, u32), Wound)]) -> String {
    wounds_plugged(rows, &std::collections::BTreeSet::new())
}

/// [`wounds`], each line ending in whether an arrow is lodged in that wound
/// (the bow, slice 3: `plugged` the (body, seq) of those): its drain is
/// then a step lower, and it cannot be wrapped.
pub fn wounds_plugged(rows: &[((BodyId, u32), Wound)], plugged: &std::collections::BTreeSet<(BodyId, u32)>) -> String {
    let mut out = String::from("wounds\n");
    for ((body, seq), w) in rows {
        out.push_str(&format!("{body} {seq} {}", w.part));
        for v in w.cell.iter().chain(&w.out) {
            out.push_str(&format!(" {v}"));
        }
        // (blood, slice 1: then its drain, µl/s, and whether it opened an
        // artery, is inner and opened the heart)
        // (slice 2: the drain is its open drain, less its bands' steps;
        // then the rolls tied on it)
        let plug = plugged.contains(&(*body, *seq));
        out.push_str(&format!(
            " {} {} {} {} {} {} {} {} {} {} {}\n",
            w.size,
            w.class,
            w.severed as u8,
            w.at_ms,
            crate::bandage::open_drain_as(w, plug),
            w.artery as u8,
            w.inner as u8,
            w.core as u8,
            w.rolls,
            u8::from(w.spilled),
            u8::from(plug)
        ));
    }
    out
}

/// The `breaks` text frame: one `<body> <part> <segment> <level> <y>`
/// line per broken limb segment (level 1 partly, 2 fully; `y` the
/// part-local row of the break). With none it is just `breaks\n`; it is
/// always sent on connect, right after `wounds`.
pub fn breaks(rows: &[((BodyId, u8, u8), Break)]) -> String {
    let mut out = String::from("breaks\n");
    for ((body, part, segment), b) in rows {
        out.push_str(&format!("{body} {part} {segment} {} {}\n", b.level, b.y));
    }
    out
}

/// The `eyes` text frame: one `<body> <left_ms> <right_ms>` line per body
/// with a `shut` row, the milliseconds left on each eye's shut when sent (0
/// open). With none it is just `eyes\n`; it is always sent on connect,
/// right after `caps`.
pub fn eyes(rows: &[(BodyId, u64, u64)]) -> String {
    let mut out = String::from("eyes\n");
    for (body, left, right) in rows {
        out.push_str(&format!("{body} {left} {right}\n"));
    }
    out
}

/// The `death` text frame: one
/// `<body> <attacker> <weapon> <attack> <variant> <cause> <contact> <eye>`
/// line per body with a `deaths` row, in body order (`cause` head, brain
/// or heart; `contact` edged, blunt or piercing; `eye` 1 when a point went
/// into an eye, else 0). With none it is just `death\n`; it is always sent
/// on connect, right after `eyes`, and again whenever it changes.
pub fn death(rows: &[(BodyId, Death)]) -> String {
    let mut out = String::from("death\n");
    for (body, d) in rows {
        let cause = match d.cause {
            Cause::Head => "head",
            Cause::Brain => "brain",
            Cause::Heart => "heart",
            Cause::Bled => "bled",
            Cause::Halved => "halved",
            Cause::Suffocated => "suffocated",
        };
        // (blood, slice 1: then the part a bled death's wound was in, 255
        // none, and whether it was inner)
        out.push_str(&format!(
            "{body} {} {} {} {} {cause} {} {} {} {}",
            d.attacker,
            d.weapon,
            d.attack,
            d.variant,
            crate::arms::contact_name(d.contact),
            u8::from(d.eye),
            d.part,
            u8::from(d.inner)
        ));
        // (bodies, slice 4: how a suffocation came, when it is known)
        if d.how != 0 {
            out.push_str(&format!(" {}", crate::harms::HOWS.get(usize::from(d.how)).unwrap_or(&"-")));
        }
        out.push('\n');
    }
    out
}

/// The `blood` text frame (blood, slice 1): one `<body> <left_pm>
/// <undead> <clotting>` line per body with blood (the clotting figure,
/// slice 2, for the ` menu): its blood left, thousandths of full
/// (never shown as a number: the browser pales, sways and darkens by it),
/// and 1 when it is undead. Always sent on connect, after `death`.
pub fn blood(rows: &[(BodyId, i64, bool, u16)]) -> String {
    let mut out = String::from("blood\n");
    for (body, pm, undead, clotting) in rows {
        out.push_str(&format!("{body} {pm} {} {clotting}\n", u8::from(*undead)));
    }
    out
}

/// The `kind` text frame (creatures, slice 1a): one `<body> <kind>
/// <form>` line per standing body and corpse that is not a male human
/// (no line is one: the frame is `kind` bare in a fight of two men). Sent
/// on connect and whenever a body's make changes.
pub fn kinds(rows: &[(BodyId, u8, u8)]) -> String {
    kinds_looks(rows, &[])
}

/// The `kind` frame with (body cosmetics) each body's chosen look: a
/// fourth number on its line, `<body> <kind> <form> <look>`; a body with
/// a look and the ordinary make gets a line of its own (`<body> 0 0
/// <look>`).
pub fn kinds_looks(rows: &[(BodyId, u8, u8)], looks: &[(BodyId, i64)]) -> String {
    let mut out = String::from("kind\n");
    let look = |b: &BodyId| looks.iter().find(|(l, _)| l == b).map(|(_, c)| *c);
    for (body, kind, form) in rows {
        match look(body) {
            Some(c) => out.push_str(&format!("{body} {kind} {form} {c}\n")),
            None => out.push_str(&format!("{body} {kind} {form}\n")),
        }
    }
    for (body, c) in looks {
        if !rows.iter().any(|(b, _, _)| b == body) {
            out.push_str(&format!("{body} 0 0 {c}\n"));
        }
    }
    out
}

/// The `pain` text frame (blood, slice 3): one `<body> <pain> <wear_pm>
/// <flinch_ms> <surge_ms> <crash_ms> <grit>` line per body with blood: its
/// pain when sent (the browser fades it by `pain.fade_ms`), its wear, the
/// milliseconds left of its flinch, surge and crash, counted down by the
/// browser from receipt, and its grit (for the ` menu). Never shown as a
/// number. Always sent on connect, after `blood`.
#[allow(clippy::type_complexity)]
pub fn pain(rows: &[(BodyId, i64, i64, u64, u64, u64, u16)]) -> String {
    let mut out = String::from("pain\n");
    for (body, pain, wear, flinch, surge, crash, grit) in rows {
        out.push_str(&format!("{body} {pain} {wear} {flinch} {surge} {crash} {grit}\n"));
    }
    out
}

/// The `organs` text frame (blood, slice 4): one `<body> <retch_ago_ms>
/// <retch_every_ms> <breathless_ms>` line per body with blood: how long
/// since its retching began and how often a wave comes (0 0: none), and
/// how long it has not breathed (0: it breathes); the browser counts on
/// from receipt. Always sent on connect, after `pain`.
pub fn organs(rows: &[(BodyId, u64, u64, u64)]) -> String {
    let mut out = String::from("organs\n");
    for (body, ago, every, breath) in rows {
        out.push_str(&format!("{body} {ago} {every} {breath}\n"));
    }
    out
}

/// The `grabs` text frame (grappling, slice 1): one `<holder>
/// <holding part> <target> <part> <ms held> <act> <ms in act> <work>` line
/// per hold that stands (`grapple::frame_rows`).
pub fn grabs(rows: &[[u64; 8]]) -> String {
    let mut out = String::from("grabs\n");
    for r in rows {
        out.push_str(&format!("{} {} {} {} {} {} {} {}\n", r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]));
    }
    out
}

/// The `holds` text frame: one `<body> <hand> <item> <weapon>` line per
/// held item (hand 0 left, 1 right; `weapon` the item's weapon id). With
/// none it is just `holds\n`; it is always sent on connect, after `paint`.
pub fn holds(rows: &[((BodyId, u8), ItemId, String)]) -> String {
    holds_and_stowed(rows, &[])
}

/// [`holds`] followed by one `<body> stowed <item> <weapon>` line per
/// stowed item (stage 3D-4), after the held ones. A browser that reads
/// only numbers in the second word skips them.
pub fn holds_and_stowed(
    rows: &[((BodyId, u8), ItemId, String)],
    stowed: &[(BodyId, ItemId, String)],
) -> String {
    let mut out = String::from("holds\n");
    for ((body, hand), item, weapon) in rows {
        out.push_str(&format!("{body} {hand} {item} {weapon}\n"));
    }
    for (body, item, weapon) in stowed {
        out.push_str(&format!("{body} stowed {item} {weapon}\n"));
    }
    out
}

/// [`holds_and_stowed`] followed by one `<body> belt <item> <slot>` line
/// per bandage roll on a belt (blood, slice 2).
pub fn holds_stowed_and_belts(
    rows: &[((BodyId, u8), ItemId, String)],
    stowed: &[(BodyId, ItemId, String)],
    belts: &[(BodyId, ItemId, u8)],
) -> String {
    let mut out = holds_and_stowed(rows, stowed);
    for (body, item, slot) in belts {
        out.push_str(&format!("{body} belt {item} {slot}\n"));
    }
    out
}

/// The `rack` text frame: one `<place> <item> <weapon>` line for each rack
/// place 0..`RACK_PLACES`, in order, `- -` for an empty place. It is
/// always sent on connect, after `holds`.
pub fn rack(places: &[Option<(ItemId, String)>; RACK_PLACES as usize]) -> String {
    let mut out = String::from("rack\n");
    for (place, on) in places.iter().enumerate() {
        match on {
            Some((item, weapon)) => out.push_str(&format!("{place} {item} {weapon}\n")),
            None => out.push_str(&format!("{place} - -\n")),
        }
    }
    out
}

/// The `stance` text frame: one `<body> <x> <y> <z> <yaw> <pitch> <roll>
/// <posture>` line per stored stance (mm, mrad). With none it is just
/// `stance\n`; it is always sent on connect, after `rack`.
pub fn stance(rows: &[(BodyId, Stance)]) -> String {
    let mut out = String::from("stance\n");
    for (body, s) in rows {
        let [x, y, z] = s.pos_mm;
        out.push_str(&format!(
            "{body} {x} {y} {z} {} {} {} {}\n",
            s.yaw_mrad, s.pitch_mrad, s.roll_mrad, s.posture
        ));
    }
    out
}

/// Frame 3, the `paint` frame, sent on connect after `wounds`: kind 3,
/// `count u32`, then each spot, body paint first: `0 u32 body, u8 part, i8
/// x, i8 y, i8 z, u8 s`, `1 u8 surface, i16 u, i16 v, u8 s` (a field wall)
/// or (bodies, slice 3) `2 u32 block, u8 face, i16 u, i16 v, u8 s` (a
/// block's face), little endian.
pub fn paint(body: &[(VoxelKey, u8)], arena: &[(ArenaCell, u8)], faces: &[(FaceCell, u8)]) -> Vec<u8> {
    let mut out = Vec::with_capacity(5 + 10 * body.len() + 7 * arena.len() + 11 * faces.len());
    out.push(3);
    out.extend(((body.len() + arena.len() + faces.len()) as u32).to_le_bytes());
    for (key, s) in body {
        for (axis, c) in [("x", key.x), ("y", key.y), ("z", key.z)] {
            debug_assert!(
                i8::try_from(c).is_ok(),
                "painted part {} voxel {axis} coordinate {c} does not fit the wire's i8",
                key.part
            );
        }
        out.push(0);
        out.extend(key.body.to_le_bytes());
        out.extend([
            key.part,
            key.x as i8 as u8,
            key.y as i8 as u8,
            key.z as i8 as u8,
            *s,
        ]);
    }
    for ((surface, u, v), s) in arena {
        out.extend([1, *surface]);
        out.extend(u.to_le_bytes());
        out.extend(v.to_le_bytes());
        out.push(*s);
    }
    for ((block, face, u, v), s) in faces {
        out.push(2);
        out.extend(block.to_le_bytes());
        out.push(*face);
        out.extend(u.to_le_bytes());
        out.extend(v.to_le_bytes());
        out.push(*s);
    }
    out
}

/// The most words a `paint` line can have: `paint`, `m`, and `m` entries
/// of at most eleven words (`w b`, bodies slice 3).
const MAX_PAINT_WORDS: usize = 2 + 11 * MAX_ENTRIES;
/// The longest a `paint` line can be: every word at most 11 characters
/// and a separator.
const MAX_PAINT_BYTES: usize = MAX_PAINT_WORDS * 12;

/// `paint <m>` then `m` entries (at most `MAX_ENTRIES`), each `b <body>
/// <part> <x> <y> <z> <s>` (a body voxel), `a <surface> <u> <v> <s>` (a
/// field wall's cell), (bodies, slice 3) `f <block> <face> <u> <v> <s>` (a
/// block face's cell), `w b <body> <part> <x> <y> <z> <s> <wx> <wy> <wz>`
/// (a body voxel washed down to s at world place w, mm) or `w f <block>
/// <face> <u> <v> <s>` (a face cell washed down). Every number must fit
/// its type (body and block u32, part, surface, face and s u8, w i32, the
/// rest i16). Whether a spot is kept is `paint::apply`'s to say. Bounded
/// before anything is allocated from the line.
fn parse_paint(line: &str) -> Result<ClientMsg, String> {
    if line.len() > MAX_PAINT_BYTES {
        return Err(format!(
            "a paint line is at most {MAX_PAINT_BYTES} bytes, not {}",
            line.len()
        ));
    }
    let words: Vec<&str> = line.split_whitespace().take(MAX_PAINT_WORDS + 1).collect();
    if words.len() > MAX_PAINT_WORDS {
        return Err(format!("a paint line has at most {MAX_PAINT_WORDS} words"));
    }
    fn num<T: std::str::FromStr>(word: &str, what: &str) -> Result<T, String> {
        word.parse()
            .map_err(|_| format!("{what} {:?} is not an integer in range", clip(word)))
    }
    let Some(m) = words.get(1) else {
        return Err("a paint line is `paint <m>` and m entries".into());
    };
    let m: usize = num(m, "entry count")?;
    if m > MAX_ENTRIES {
        return Err(format!(
            "a paint line has at most {MAX_ENTRIES} entries, not {m}"
        ));
    }
    let voxel = |body: &str, part: &str, x: &str, y: &str, z: &str| -> Result<VoxelKey, String> {
        Ok(VoxelKey {
            body: num(body, "body")?,
            part: num(part, "part")?,
            x: num(x, "x")?,
            y: num(y, "y")?,
            z: num(z, "z")?,
        })
    };
    let face = |block: &str, face: &str, u: &str, v: &str| -> Result<FaceCell, String> {
        Ok((num(block, "block")?, num(face, "face")?, num(u, "u")?, num(v, "v")?))
    };
    let mut entries = Vec::with_capacity(m);
    let mut rest = &words[2..];
    for _ in 0..m {
        match rest {
            ["b", body, part, x, y, z, s, tail @ ..] => {
                entries.push(Entry::Body(voxel(body, part, x, y, z)?, num(s, "strength")?));
                rest = tail;
            }
            ["a", surface, u, v, s, tail @ ..] => {
                let cell = (num(surface, "surface")?, num(u, "u")?, num(v, "v")?);
                entries.push(Entry::Arena(cell, num(s, "strength")?));
                rest = tail;
            }
            ["f", block, f, u, v, s, tail @ ..] => {
                entries.push(Entry::Face(face(block, f, u, v)?, num(s, "strength")?));
                rest = tail;
            }
            ["w", "b", body, part, x, y, z, s, wx, wy, wz, tail @ ..] => {
                let at = [num(wx, "x")?, num(wy, "y")?, num(wz, "z")?];
                entries.push(Entry::WashBody(voxel(body, part, x, y, z)?, num(s, "strength")?, at));
                rest = tail;
            }
            ["w", "f", block, f, u, v, s, tail @ ..] => {
                entries.push(Entry::WashFace(face(block, f, u, v)?, num(s, "strength")?));
                rest = tail;
            }
            _ => return Err(format!("{m} paint entries do not fit the line")),
        }
    }
    if !rest.is_empty() {
        return Err(format!("{} words after the last paint entry", rest.len()));
    }
    Ok(ClientMsg::Paint(entries))
}

/// The words of a `strike` line before the sample count: `strike`,
/// attacker, weapon, attack, variant, speed, charge, span.
const STRIKE_HEAD: usize = 8;
/// The most words one target can take: body, tag, a transform and a pose
/// (a folded piece, bodies slice 1; a creature's is the longest,
/// `plan.rs`).
const MAX_TARGET_WORDS: usize = 2 + 7 + MAX_POSE_INTS;
/// The most integers any body's pose is.
const MAX_POSE_INTS: usize = 8 + 3 * crate::rig::BONES;
/// The most words the tails can take: the weapons tail, `w`, `m`, and
/// `m` entries of at most eleven words (`<body> V <hand> <attack>
/// <charge_pm>` and six velocity words, stage 3D-2); the wind tail (stage
/// 3C), `b`, the attacker's wind, `m`, and `m` entries of two words
/// (`<body> <wind>`); the hand tail (stage 3D-1), `h` and the hand; the
/// enemy tail (stage 3E), `e` and the enemy count.
const MAX_TAIL_WORDS: usize = 2 + 11 * MAX_TARGETS + 3 + 2 * MAX_TARGETS + 2 + 2;
/// The most words a `strike` line can have.
const MAX_STRIKE_WORDS: usize =
    STRIKE_HEAD + 1 + 6 * MAX_SAMPLES + 1 + MAX_TARGETS * MAX_TARGET_WORDS + MAX_TAIL_WORDS;
/// The most names a `strike` line can hold: weapon, attack, variant, and
/// an attack per weapons tail entry.
const MAX_STRIKE_NAMES: usize = 3 + MAX_TARGETS;
/// The longest a `strike` line can be: the names, and every other word an
/// `i32` (at most 11 characters) with a separator.
const MAX_STRIKE_BYTES: usize =
    MAX_STRIKE_NAMES * (MAX_NAME + 1) + (MAX_STRIKE_WORDS - MAX_STRIKE_NAMES) * 12;

/// `strike <attacker> <weapon> <attack> <variant> <speed_mm_s> <charge_pm>
/// <span_ms> <n> <6n sample ints> <k>` then k targets, each `<body> A
/// <POSE_INTS pose ints>` (an articulated body) or `<body> R <7 transform
/// ints>` (a piece: position mm, quaternion × 10000, not zero), or (bodies,
/// slice 1) `<body> F <7 transform ints> <POSE_INTS pose ints>` (a ragdoll
/// piece moving, by its folded pose now), or (creature lab, slice 2) `C`
/// and `G`, as `A` and `F` with the pose of a creature that has its own
/// parts (`pose::ints_of`: its eighth integer is its kind), and then
/// optionally the weapons tail: `w <m>` and `m` (0..=`MAX_TARGETS`)
/// entries, each `<body> C` (its weapon carried) or `<body> S <attack>
/// <charge_pm>` (swinging that attack, charged that much; any `i32` here,
/// `strike::apply` clamps it), or (stage 3D-1) `<body> H <0|1> <attack>
/// <charge_pm>` (that hand's item swinging, anything else the body holds
/// carried), or (stage 3D-2) `<body> V <0|1> <attack> <charge_pm> <bx>
/// <by> <bz> <tx> <ty> <tz>` (that hand's item in the active stage of the
/// attack, its base and tip moving at those velocities, world frame, mm/s,
/// each an `i32`). Without the tail every struck weapon is carried. Whether a named body is a posed target is `strike::apply`'s
/// to say. Then, optionally (stage 3C), the wind tail: `b
/// <attacker_wind> <m>` and `m` (0..=k) entries `<body> <wind>`, every
/// figure 0..=1000 (a whole body's store is 1000), each body one of the
/// targets and named once; without it every body has its full wind
/// ([`Winds::full`]). Then, optionally (stage 3D-1), the hand tail, the
/// line's last two words: `h <0|1>`, the hand that strikes (0 left, 1
/// right); without it the striking item is found by the weapon's name
/// ([`crate::strike::striking`]). Then, optionally (solid bodies, slice
/// 3), the edge tail: `x <ex> <ey> <ez>`, which way the blade's edge faced
/// at the first sample (world, per mille; [`crate::strike::flat_on`]).
/// Then, optionally (stage 3E), the enemy
/// tail, last of all: `e <n>`, the enemy the page aimed at (how many
/// corpses the clone had left when it last saw it made anew,
/// [`crate::respawn::enemy_count`]); a line that names an older enemy
/// than stands now and strikes or is struck by the clone is refused;
/// without it, as before. Bounded before anything is allocated
/// from the line: its length, its word count, then `n`, then `k`
/// (1..=`MAX_TARGETS`), then `m`. The charge is any `i32` here; `strike::apply` clamps it. The span
/// is clamped into 1..=`MAX_SPAN_MS`. A line in an older format does not
/// add up and is refused.
/// (The flail, slice 3) `fstrike` or `flive`, then a strike line's words
/// after `strike` up to its sample count `n`, then `c`, the chain's points
/// (2..=[`crate::flail::MAX_POINTS`]), then `n` samples of `6 + 3 + 3c`
/// ints (the haft's base and tip as a strike line's sample, the head's
/// centre, the chain's points from its fixing to the head's eye; world
/// mm), then the strike line's rest (targets and tails) as it is. Read as
/// the strike line it carries ([`parse_strike`], every bound of its) and
/// the head's and chain's places beside it ([`crate::flail::Claim`]).
/// Bounded before anything is allocated from the line: its length, its
/// word count, `n`, then `c`.
fn parse_flail(line: &str) -> Result<ClientMsg, String> {
    const EXTRA_WORDS: usize = 1 + MAX_SAMPLES * 3 * (1 + crate::flail::MAX_POINTS);
    if line.len() > MAX_STRIKE_BYTES + EXTRA_WORDS * 12 {
        return Err(format!("a flail line is at most {} bytes", MAX_STRIKE_BYTES + EXTRA_WORDS * 12));
    }
    let words: Vec<&str> = line.split_whitespace().take(MAX_STRIKE_WORDS + EXTRA_WORDS + 1).collect();
    if words.len() > MAX_STRIKE_WORDS + EXTRA_WORDS || words.len() < STRIKE_HEAD + 2 {
        return Err("a flail line does not have the words of one".into());
    }
    let count = |word: &str, what: &str| -> Result<usize, String> {
        word.parse()
            .map_err(|_| format!("{what} {:?} is not an integer in range", clip(word)))
    };
    let n = count(words[STRIKE_HEAD], "sample count")?;
    if !(2..=MAX_SAMPLES).contains(&n) {
        return Err(format!("a path has 2..={MAX_SAMPLES} samples, not {n}"));
    }
    let c = count(words[STRIKE_HEAD + 1], "chain point count")?;
    if !(2..=crate::flail::MAX_POINTS).contains(&c) {
        return Err(format!("a chain has 2..={} points, not {c}", crate::flail::MAX_POINTS));
    }
    let width = 6 + 3 + 3 * c;
    let after = STRIKE_HEAD + 2 + width * n;
    if words.len() <= after {
        return Err(format!("{n} samples of a {c}-point chain are {} integers, then the target count", width * n));
    }
    let coordinate = |w: &str| -> Result<f32, String> {
        w.parse::<i32>()
            .map(|v| v as f32)
            .map_err(|_| format!("sample coordinate {:?} is not an integer in range", clip(w)))
    };
    let mut strike: Vec<&str> = Vec::with_capacity(words.len());
    strike.push("strike");
    strike.extend(&words[1..=STRIKE_HEAD]);
    let (mut heads, mut chains) = (Vec::with_capacity(n), Vec::with_capacity(n));
    for s in words[STRIKE_HEAD + 2..after].chunks(width) {
        strike.extend(&s[..6]);
        let v = s[6..].iter().map(|w| coordinate(w)).collect::<Result<Vec<_>, _>>()?;
        heads.push([v[0], v[1], v[2]]);
        chains.push(v[3..].chunks(3).map(|p| [p[0], p[1], p[2]]).collect::<Vec<_>>());
    }
    strike.extend(&words[after..]);
    let (req, winds) = parse_strike(&strike.join(" "))?;
    Ok(ClientMsg::Flail(Box::new(req), winds, Box::new(crate::flail::Claim { heads, chains })))
}

fn parse_strike(line: &str) -> Result<(Request, Winds), String> {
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
    let n: usize = num(words[STRIKE_HEAD], "sample count")?;
    if !(2..=MAX_SAMPLES).contains(&n) {
        return Err(format!("a path has 2..={MAX_SAMPLES} samples, not {n}"));
    }
    let after = STRIKE_HEAD + 1 + 6 * n;
    if words.len() <= after {
        return Err(format!(
            "{n} samples are {} integers, then the target count",
            6 * n
        ));
    }
    let mut path = Vec::with_capacity(n);
    for s in words[STRIKE_HEAD + 1..after].as_chunks::<6>().0 {
        let mut v = [0f32; 6];
        for (out, w) in v.iter_mut().zip(s) {
            *out = num::<i32>(w, "sample coordinate")? as f32;
        }
        path.push(Sample {
            base: [v[0], v[1], v[2]],
            tip: [v[3], v[4], v[5]],
        });
    }
    let k: usize = num(words[after], "target count")?;
    if !(1..=MAX_TARGETS).contains(&k) {
        return Err(format!("a strike names 1..={MAX_TARGETS} bodies, not {k}"));
    }
    let mut rest = &words[after + 1..];
    let mut targets = Vec::with_capacity(k);
    for _ in 0..k {
        let [body, tag, tail @ ..] = rest else {
            return Err(format!("{k} targets do not fit the line"));
        };
        let body: BodyId = num(body, "target")?;
        let count = match *tag {
            "A" => POSE_INTS,
            "R" => 7,
            "F" => 7 + POSE_INTS,
            "C" | "G" => {
                let at = if *tag == "G" { 7 } else { 0 };
                let kind = tail.get(at + 7).ok_or("a creature's pose names its kind")?;
                at + crate::pose::ints_of(num(kind, "target's kind")?)
            }
            _ => return Err(format!("target tag {:?} is not A, R, F, C or G", clip(tag))),
        };
        if tail.len() < count {
            return Err(format!("target {body} needs {count} integers"));
        }
        let ints = tail[..count]
            .iter()
            .map(|w| num::<i64>(w, "target value"))
            .collect::<Result<Vec<_>, _>>()?;
        let at = if matches!(*tag, "A" | "C") {
            Placement::Posed(parse_pose(&ints)?)
        } else {
            let mut at = [0i32; 7];
            for (out, v) in at.iter_mut().zip(&ints) {
                *out = i32::try_from(*v)
                    .map_err(|_| format!("transform value {v} is out of range"))?;
            }
            check_rigid(&at)?;
            if matches!(*tag, "F" | "G") {
                Placement::Folded(at, parse_pose(&ints[7..])?)
            } else {
                Placement::Rigid(at)
            }
        };
        targets.push(Target { body, at });
        rest = &tail[count..];
    }
    let mut weapons = Vec::new();
    if let ["w", m, tail @ ..] = rest {
        let m: usize = num(m, "weapon count")?;
        if m > MAX_TARGETS {
            return Err(format!("a strike names 0..={MAX_TARGETS} weapons, not {m}"));
        }
        rest = tail;
        for _ in 0..m {
            match rest {
                [body, "C", tail @ ..] => {
                    weapons.push((num(body, "weapon body")?, WeaponState::Carried));
                    rest = tail;
                }
                [body, "S", attack, charge, tail @ ..] => {
                    weapons.push((
                        num(body, "weapon body")?,
                        WeaponState::Swinging {
                            attack: name(attack)?,
                            charge_pm: num(charge, "weapon charge")?,
                        },
                    ));
                    rest = tail;
                }
                [body, "H", hand, attack, charge, tail @ ..] => {
                    let hand = match *hand {
                        "0" => crate::bodies::LEFT,
                        "1" => crate::bodies::RIGHT,
                        _ => return Err("a swinging hand is 0 or 1".into()),
                    };
                    weapons.push((
                        num(body, "weapon body")?,
                        WeaponState::SwingingHand {
                            hand,
                            attack: name(attack)?,
                            charge_pm: num(charge, "weapon charge")?,
                        },
                    ));
                    rest = tail;
                }
                [
                    body,
                    "V",
                    hand,
                    attack,
                    charge,
                    bx,
                    by,
                    bz,
                    tx,
                    ty,
                    tz,
                    tail @ ..,
                ] => {
                    let hand = match *hand {
                        "0" => crate::bodies::LEFT,
                        "1" => crate::bodies::RIGHT,
                        _ => return Err("a travelling hand is 0 or 1".into()),
                    };
                    let v = |w: &str| num::<i32>(w, "weapon velocity");
                    weapons.push((
                        num(body, "weapon body")?,
                        WeaponState::Travelling {
                            hand,
                            attack: name(attack)?,
                            charge_pm: num(charge, "weapon charge")?,
                            base_mm_s: [v(bx)?, v(by)?, v(bz)?],
                            tip_mm_s: [v(tx)?, v(ty)?, v(tz)?],
                        },
                    ));
                    rest = tail;
                }
                // (the force model, slice 3: the item in `hand` moving live)
                [body, "L", hand, bx, by, bz, tx, ty, tz, tail @ ..] => {
                    let hand = match *hand {
                        "0" => crate::bodies::LEFT,
                        "1" => crate::bodies::RIGHT,
                        _ => return Err("a live weapon's hand is 0 or 1".into()),
                    };
                    let v = |w: &str| num::<i32>(w, "weapon velocity");
                    weapons.push((
                        num(body, "weapon body")?,
                        WeaponState::Live {
                            hand,
                            base_mm_s: [v(bx)?, v(by)?, v(bz)?],
                            tip_mm_s: [v(tx)?, v(ty)?, v(tz)?],
                        },
                    ));
                    rest = tail;
                }
                _ => return Err(format!("{m} weapons do not fit the line")),
            }
        }
    }
    let mut winds = Winds::full();
    if let ["b", attacker, m, tail @ ..] = rest {
        let figure = |word: &str, what: &str| -> Result<i32, String> {
            let v: i32 = num(word, what)?;
            if (0..=1000).contains(&v) {
                Ok(v)
            } else {
                Err(format!("{what} {v} is not in 0..=1000"))
            }
        };
        winds.attacker_pm = figure(attacker, "attacker wind")?;
        let m: usize = num(m, "wind count")?;
        if m > targets.len() {
            return Err(format!(
                "a strike names 0..={} winds, not {m}",
                targets.len()
            ));
        }
        rest = tail;
        for _ in 0..m {
            let [body, wind, tail @ ..] = rest else {
                return Err(format!("{m} winds do not fit the line"));
            };
            let body: BodyId = num(body, "wind body")?;
            if !targets.iter().any(|t| t.body == body) {
                return Err(format!("body {body}'s wind: it is not a target"));
            }
            if winds.bodies.iter().any(|(b, _)| *b == body) {
                return Err(format!("body {body}'s wind is named twice"));
            }
            winds.bodies.push((body, figure(wind, "wind")?));
            rest = tail;
        }
    }
    let mut hand = None;
    if let ["h", word, tail @ ..] = rest {
        hand = Some(match *word {
            "0" => crate::bodies::LEFT,
            "1" => crate::bodies::RIGHT,
            _ => return Err("a strike's hand is 0 or 1".into()),
        });
        rest = tail;
    }
    // (solid bodies, slice 3) which way the blade's edge faced at the first
    // sample: `strike::Winds::edge`
    if let ["x", x, y, z, tail @ ..] = rest {
        let c = |w: &str| num::<i32>(w, "edge");
        winds.edge = Some([c(x)?, c(y)?, c(z)?]);
        rest = tail;
    }
    // (stage 3E) which enemy it was aimed at: `strike::Winds::enemy`
    if let ["e", word, tail @ ..] = rest {
        winds.enemy = Some(num(word, "enemy")?);
        rest = tail;
    }
    if !rest.is_empty() {
        return Err(format!("{} words after the last target", rest.len()));
    }
    let req = Request {
        attacker: num(words[1], "attacker")?,
        weapon: name(words[2])?,
        attack: name(words[3])?,
        variant: name(words[4])?,
        speed_mm_s: num(words[5], "speed")?,
        charge_pm: num(words[6], "charge")?,
        span_ms: num::<i32>(words[7], "span")?.clamp(1, MAX_SPAN_MS),
        path,
        targets,
        weapons,
        hand,
    };
    Ok((req, winds))
}

#[derive(Debug, PartialEq)]
pub enum ClientMsg {
    /// Stats and builds, slice 2: whether a life is in progress (replied
    /// `life 1`, or `life 0`: the player must choose a body).
    Life,
    /// (Bodies, slice 4) The after-fight report (replied to this page
    /// only: `harms::report`).
    Report,
    /// The named bodies to choose from, the six men and (creatures 1a) the
    /// six women (replied: their voxels and their figures, [`lineup`] and
    /// [`lineup_names`]).
    Lineup,
    /// (The ladder, slice 2) the opponent is down: open your gate
    /// (`ladder::open`).
    Open,
    /// (The ladder, slice 3) points from your bank spent at the terminal:
    /// muscle, endurance, speed (`spend <m> <e> <s>`; replied `points`).
    Spend([i32; 3]),
    /// (The ladder, slice 3) how many points are banked (replied
    /// `points\n<n>`).
    Points,
    /// (The ladder, slice 2) the opponent's blood set (a test aid:
    /// `bleed-to <pm> 2`; 0 ends the bout).
    CloneBloodTo(i64),
    /// (The ladder, slice 2) the opponent is inside the square: shut its
    /// gate (`ladder::shut`).
    Shut,
    /// (The ladder, slice 5) the pleading opponent was left alone: it
    /// yields, its gate up for it (`ladder::yield_now`).
    Yield,
    /// (The ladder, slice 5) the yielded opponent is through its gate:
    /// spared (`ladder::spared`).
    Spared,
    /// The player chooses a named body for this life, in a form (creatures
    /// 1a: `choose <name> [female]`, `sculpt::MALE` without the word).
    Choose(String, u8),
    /// Items as matter, slice 2b: the ` menu gives body 1 or 2 a new
    /// obsidian blade in hand 0 (left) or 1 (right).
    Obsidian(BodyId, u8),
    /// The weapon lab, slice 1: the ` menu gives body 1 or 2 a new lab
    /// weapon (named) in hand 0 (left) or 1 (right).
    Lab(String, BodyId, u8),
    /// `forge <metal> <body>`: what that body holds made again of another
    /// metal (`forge::reforge`).
    Forge(String, BodyId),
    /// Items as matter, slice 3a-1: body 1 or 2 given a whole suit
    /// (`armour::SUITS`, 0 none).
    Suit(BodyId, u8),
    /// The new-game screens: the player given starting kit `n`
    /// (`kits::KITS`), after `choose`.
    Kit(u8),
    /// The armour stand (6d): body 1 or 2 takes the kind of piece
    /// `piece` (0..16, `armour::PIECE_NAMES`) of suit `suit` (1..4) from
    /// its own stand (`armour::don`).
    Don(BodyId, u8, u8),
    /// Armour, finished: `don <body> <suit> <piece> <stand>`, a take at
    /// that body's stand.
    DonAt(BodyId, u8, u8, BodyId),
    /// Items as matter, slice 2b: a weapon met stone ([`crate::stone`]).
    Stone(crate::stone::Meeting),
    /// Items as matter, slice 1: this browser draws items from their
    /// voxels: send it every item's (frame 5) and the `floor` frame, and
    /// each again when it changes.
    Items,
    /// A body (1 the player, 2 the clone) given these five figures (the
    /// ` menu), not yet checked.
    Figures(BodyId, [i32; 5]),
    /// Stats and builds, slice 3: what a body (1 or 2) did since the last
    /// such line, as the browser saw it: wind spent (thousandths), time
    /// held at full charge (ms), distance run (mm) and dashes made while
    /// the other body lived (`growth::effort` holds each to its most).
    Grow(BodyId, [i64; 4]),
    Set(String, i64),
    ResetTuning,
    /// A strike and the wind its line's `b` tail gives (stage 3C;
    /// [`Winds::full`] without it).
    Strike(Box<Request>, Winds),
    /// A live contact (the force model, slice 1): `live` and then exactly
    /// a strike line's words after `strike` (attack `live`, variant `edge`,
    /// `point` or `blunt`, charge 0: `strike::apply_live` says), not yet
    /// checked.
    Live(Box<Request>, Winds),
    /// The flail, slice 3: a flail's head met a body (`fstrike`, swung,
    /// spun or let go; `flive`, carried: [`parse_flail`]), its haft's path
    /// as the request's and the head and chain beside it, not yet checked.
    Flail(Box<Request>, Winds, Box<crate::flail::Claim>),
    Reset,
    /// A loose body came to rest: its id and transform (position mm,
    /// quaternion × 10000), not yet checked.
    Rest(BodyId, [i32; 7], Option<Box<crate::pose::Pose>>),
    /// Spots of blood, not yet checked.
    Paint(Vec<Entry>),
    /// Where a body stands, not yet checked.
    Stance(BodyId, Stance),
    /// The arena, slice 2: a body landed (`crate::fall`), not yet checked.
    Fall(Box<crate::fall::Landing>),
    /// The arena, slice 4: a thing in flight met a block (`matter::thing_meets`):
    /// the item, the block, the surface, what led.
    Meets(ItemId, u32, u8, String),
    /// The arena, slice 5: a falling piece landed on a body (`matter::crush`).
    Crush(Box<crate::matter::Crush>),
    /// Hazards, slice 2: where a body in water or on ice stands (feet, mm),
    /// and whether its head is under with its wind gone (`water::wet`).
    Wet(BodyId, [i32; 3], bool),
    /// (Solid bodies, slice 4) `poise <body> <grip_pm> <flags>`: the grip
    /// under a body's feet and what it is busy doing, for its balance
    /// ([`crate::push::Poise`]); kept, not stored.
    Poise(BodyId, crate::push::Poise),
    /// Hazards, slice 2, a test aid (the ` menu; slice 4's lever): the
    /// mill's sluice shut (true) or open.
    Sluice(bool),
    /// Hazards, slice 3: where a body near fire, afire or in smoke stands
    /// (feet, mm) and its flags (`fire::LYING`, `fire::CHOKING`):
    /// `fire::heat`.
    Heat(BodyId, [i32; 3], u8),
    /// Hazards, slice 3: a body puts what it holds in a hand (0 left, 1
    /// right) to a fire: `fire::light`.
    Light(BodyId, u8),
    /// Hazards, slice 3, a test aid (the ` menu): the block named set
    /// alight (`fire::kindle`).
    Kindle(u32),
    /// Weather, slice 1, a test aid (the ` menu): litres poured at (x, y,
    /// z) mm onto the grid (`grid::pour`).
    Pour([i32; 3], i64, u8),
    /// Weather, slice 2, a test aid (the ` menu): the rain's strength, per
    /// mille (`grid::set_rain`).
    Rain(u16),
    /// Weather, slice 3, a test aid (the ` menu): the snowfall's strength,
    /// per mille (`grid::set_snow`), and the snow set to a depth (mm,
    /// `grid::fill_snow`).
    Snow(u16),
    SnowFill(i32),
    /// Weather, slice 4, a test aid (the ` menu): the wind's strength (per
    /// mille), the bearing it blows toward (degrees) and its gustiness (per
    /// mille) (`grid::set_wind`).
    Gale(u16, u16, u16),
    /// Weather, slice 5, a test aid (the ` menu): the fog's density (per
    /// mille) (`grid::set_fog`).
    Fog(u16),
    /// Weather, slice 6: what the page says of each body for its warmth:
    /// the hour (hundredths) and per body its facts (`cold::warm`).
    Warm(u16, Vec<(BodyId, crate::cold::Facts)>),
    /// Weather, slice 6, a test aid (the ` menu): the air set (milli-°C)
    /// or back to the weather's (`cold::set_override`).
    ColdAir(Option<i32>),
    /// Weather, slice 6, a test aid: a body's chill set (per mille,
    /// `cold::set_chill`).
    Chill(BodyId, u16),
    /// Weather, slice 3: a foot or a body pressing the snow (`grid::press`:
    /// x, y, z mm; a unit direction per mille; half its length and width, mm).
    SnowPress([i32; 3], [i32; 2], i32, i32),
    /// Weather, slice 3: a blow into the snow (`grid::dig`: x, y, z mm; its
    /// radius, mm; the way it throws, per mille; how hard, per mille).
    SnowDig([i32; 3], i32, [i32; 2], i32),
    /// Weather fix-ups: blood (or another liquid, by its kind 1..=4) landed
    /// on the snow (`grid::stain`): each spot x, y, z mm (its surface) and
    /// how much, 1..=15.
    SnowBlood(u8, Vec<[i32; 4]>),
    /// Weather, slice 1: the page's grid differs from the server's: send
    /// it the whole grid again.
    GridSync,
    /// Weather, slice 9, the test aid (the ` menu): the run's weather drawn
    /// again, set, its hour set, or let wander (`weather::aid`).
    Weather(crate::weather::Aid),
    /// Hazards, slice 4: a body does what E does at the plan's `use` thing
    /// named by its number (`mech::use_thing`).
    Use(BodyId, u16),
    /// Hazards, slice 4: a body stands on a pressure plate (feet, mm):
    /// `mech::plate`.
    Plate(BodyId, [i32; 3]),
    /// Hazards, slice 4: a body caught by a moving part (`mech::caught`).
    Caught(Box<crate::mech::Caught>),
    /// A body (the player or the clone) takes what is at a rack place or on
    /// the floor, into the hand named (0 left, 1 right) or, with none, as
    /// `rack::swap` chooses; not yet checked.
    Swap(BodyId, Take, Option<u8>),
    /// A body puts down what its hand (0 left, 1 right) holds, at its home
    /// or at the feet (stage 3D-1), not yet checked.
    Put(BodyId, u8, PutTo),
    /// A body puts away what its hand (0 left, 1 right) holds (stage
    /// 3D-4), not yet checked.
    Stow(BodyId, u8),
    /// A body draws its stowed item into its hand (stage 3D-4), not yet
    /// checked.
    Draw(BodyId, u8),
    /// A body holds its weapon in this many hands (1 or 2), not yet
    /// checked: `grip <n>` the player's, `grip <body> <n>` either body's
    /// (stage 3E-5: the clone two-hands its weapon).
    Grip(BodyId, u8),
    /// A body passes the item it holds in one hand to its other, this one
    /// (0 left, 1 right): `pass <body> <0|1>`.
    Pass(BodyId, u8),
    /// A testing aid: the sender's own eye (0 the left, 1 the right) goes
    /// on to its next state, seeing -> shut -> gone -> seeing.
    Eye(u8),
    /// A body raises (`true`) or lowers its guard, not yet checked.
    Guard(BodyId, bool),
    /// A body raises its guard by a fresh press of its key (stage 3B-3),
    /// not yet checked.
    GuardPress(BodyId),
    /// A new clone after a kill (stage 3E): where it stands and the dead
    /// one's pose; whether it may come is `respawn::spawn`'s to say.
    Spawn(Box<crate::respawn::Spawn>),
    /// (Deathmatch, slice 2) `fighter`: a new extra fighter (`fighters::add`).
    Fighter,
    /// `town <guard 0|1> <form> <x> <y> <z> <yaw> <look>`: one of the
    /// Tower town's people made a full body (`fighters::add_town`).
    Town(crate::fighters::Townsperson),
    /// `fighter-off <body>`: extra fighter `body` taken away whole.
    FighterOff(BodyId),
    /// `corpse <body> <pose>`: dead extra fighter `body` laid down in the
    /// pose its page drew it in (`fighters::lay_down`).
    Corpse(BodyId, Box<crate::pose::Pose>),
    /// (Deathmatch, slice 6) `corpses <n>`: a test aid, `n` corpses strewn
    /// over the place (`fighters::strew`).
    Corpses(u32),
    /// Blood, slice 1: settle both bodies' blood now (`blood::pulse`),
    /// sent by the browser while a body bleeds.
    Pulse,
    /// (Crippling) `give-in <body>`: the body turns what it holds on itself
    /// (`givein`); in a match only.
    GiveIn(BodyId),
    /// (Crippling, round 2) `prime <body>`: the pin out of its first worn
    /// hand grenade (`grenade::prime`).
    Prime(BodyId),
    /// `lob <body> <item> <from x y z mm> <dir x y z ×1000> <vel x y z
    /// mm/s> <drop 0|1>`: the primed grenade thrown, or dropped where it
    /// is (`grenade::lob`).
    Lob(BodyId, ItemId, [i32; 3], [i32; 3], [i32; 3], bool),
    /// `cook-off <body>`: its primed grenade's fuse has run out
    /// (`grenade::cook_off`).
    CookOff(BodyId),
    /// Blood, slice 1, a test aid (the ` menu): set the player's blood to
    /// this many thousandths of full.
    BloodTo(i64),
    /// Blood, slice 1: a body (1 or 2) is undead or not (the ` menu).
    /// Creatures, slice 2: its kind, undead or a human.
    Undead(BodyId, bool),
    /// Creatures, slice 2, a test aid (the ` menu's kind pin): a body (1
    /// or 2) is made of a kind (`creature::set_kind`).
    Kind(BodyId, u8),
    /// Body cosmetics: a body's look (hair, fringe, hair colour, skin,
    /// eyes, beard), packed by the browser (`groom.js`) into a number under
    /// [`crate::build::LOOK_MAX`]; the server only keeps and sends it.
    Look(BodyId, i64),
    /// (Outfits as items) a test line: body takes off what it wears and
    /// puts on outfit `name` (`crate::outfits`; "none": nothing).
    Outfit(BodyId, String),
    /// Blood, slice 2: a body starts (`wrap`), finishes (`wrap-done`) or
    /// stops (`wrap-stop`) wrapping a wound.
    Wrap(BodyId, u8),
    /// Blood, slice 2: a body picks up the roll lying as an item body.
    Pick(BodyId, BodyId),
    /// Blood, slice 2, test aids (the ` menu): a body's roll count, its
    /// clotting figure.
    Rolls(BodyId, u8),
    Clotting(BodyId, u16),
    /// Blood, slice 3, test aids (the ` menu): a body's pain now, a surge
    /// now, its grit.
    PainTo(BodyId, i64),
    Surge(BodyId),
    Grit(BodyId, u16),
    /// Blood, slice 4, test aids (the ` menu): a body retches now; a body
    /// stops breathing now.
    Retch(BodyId),
    Suffocate(BodyId),
    /// Grappling, slice 1: `grab <body> <hand> <target> <part>`: an empty
    /// hand takes hold of a part of another body; `letgo <body> <hand>`;
    /// `struggle <body>`: the body held pulls against what holds it.
    Grab(BodyId, u8, BodyId, crate::schema::PartIx),
    LetGo(BodyId, u8),
    Struggle(BodyId),
    /// (Beasts, slice 4) `latch <body> <target> <part>`: a beast's jaw
    /// takes hold of a part of another body (its head the holding part);
    /// `unlatch <body>`: it lets go.
    Latch(BodyId, BodyId, crate::schema::PartIx),
    Unlatch(BodyId),
    /// (Slice 2) `wrestle <body> <hand> <0|1> <x> <z>`: the hold of that
    /// hand worked: 0 the held part's own move (squeeze, strip, wrench), 1
    /// a throw down along (x, z) (any length; the server sets the speed).
    Wrestle(BodyId, u8, bool, [i32; 2]),
    /// The bow (ranged, slice 1): a body nocks and begins to draw
    /// (`nock <body>`), or lets its draw down (`letdown <body>`).
    Nock(BodyId),
    LetDown(BodyId),
    /// The bow: a body looses an arrow ([`crate::shot::Loose`]), not yet
    /// checked.
    Loose(crate::shot::Loose),
    /// The bow: an arrow in flight met bodies: `shot <arrow>` and then a
    /// strike line's words after `strike` (`strike::apply_shot` says), not
    /// yet checked.
    Shot(ItemId, Box<Request>, Winds),
    /// The bow: an arrow in flight came to rest in the room at this
    /// transform (its tip mm, a quaternion × 10000), not yet checked.
    Land(ItemId, [i32; 7]),
    /// (Modern guns, slice 3) a grenade in flight bursts at this point (mm):
    /// `burst <grenade> <x y z>` (`blast::burst`), not yet checked.
    Burst(ItemId, [i32; 3]),
    /// (Slice 4) a glob of fuel lands at this point (mm), on a body (0: the
    /// place): `douse <glob> <x y z> <body>` (`blast::douse`).
    Douse(ItemId, [i32; 3], BodyId),
    /// Throwing (slice 1): a thing in flight came to rest in the room, a
    /// `land` line with a tenth word (1: a point stuck there), not yet
    /// checked.
    Landed(ItemId, [i32; 7], bool),
    /// Throwing: a body begins to wind up a hand (`windup <body> <hand>`).
    WindUp(BodyId, u8),
    /// Throwing: a body throws what a hand holds ([`crate::throw::Throw`]),
    /// not yet checked.
    Throw(crate::throw::Throw),
    /// The bow: a body puts an arrow stuck or lying back in its quiver.
    Fetch(BodyId, ItemId),
    /// Firearms, slice 1: a body fires a round ([`crate::gun::Fire`]), not
    /// yet checked.
    Fire(crate::gun::Fire),
    /// Firearms, slice 1: a body starts (`reload <body> 0`), finishes
    /// (`reload <body> 1`) or stops (`reload <body> 2`) reloading its gun
    /// (steps as `Wrap`'s); with a gun in each hand, a last word says the
    /// hand whose gun it is (0 the left, 1 the right).
    Reload(BodyId, u8, Option<u8>),
    /// The bow, slice 3: a body starts (`pull`), finishes (`pull-done <x>
    /// <z>`: where it drops the arrow if no quiver takes it, mm) or stops
    /// (`pull-stop`) pulling an arrow out of itself (steps as `Wrap`'s).
    Pull(BodyId, u8, [i32; 2]),
    /// The bow, slice 3: a body pulls an arrow out of a fallen body
    /// (`pull-from <body> <arrow> <x> <z>`).
    PullFrom(BodyId, ItemId, [i32; 2]),
    /// (Bodies, slice 5: the TAB screen) a wrap of a chosen wound: `wrap
    /// <body> <seq>`, `wrap-done <body> <seq>` (steps as `Wrap`'s).
    WrapAt(BodyId, u8, u32),
    /// A pull of a chosen arrow: `pull <body> <arrow>`, `pull-done <body>
    /// <x> <z> <arrow>`.
    PullAt(BodyId, u8, [i32; 2], ItemId),
    /// An armour piece taken off (`strip <body> <piece>`, `strip-done
    /// <body> <piece>`, `strip-stop <body>`) or a loose one put on (`wear
    /// <body> <item body>`, `wear-done ...`, `wear-stop <body>`): the
    /// body, the step (as `Wrap`'s), `strap::STRIP` or `strap::WEAR`, and
    /// the piece or the item body (0 for a stop). (Creatures, slice 4) a
    /// bolted plate pried off another body (`pry <body> <target> <piece>`,
    /// `pry-done <body> <target> <piece>`, `pry-stop <body>`):
    /// `strap::PRY`, the target and piece as `strap::pry_target`.
    Strap(BodyId, u8, u8, u32),
    /// A roll from a hand to the belt (`belt <body> <hand>`), or from a
    /// belt slot into a hand (`unbelt <body> <slot> <hand>`).
    Belt(BodyId, u8),
    /// Weapon damage, slice 7: the whetstone on what a hand holds
    /// (`hone <body> <hand>`), or the anvil (`mend <body> <hand>`).
    Hone(BodyId, u8),
    Mend(BodyId, u8),
    Unbelt(BodyId, u8, u8),
    /// Inventory, slice 1: what a hand holds hung at a place (`hang <body>
    /// <hand> <spot>`, spot 0 the right hip, 1 the back strap), and back
    /// into a hand (`unhang <body> <spot> <hand>`).
    Hang(BodyId, u8, u8),
    Unhang(BodyId, u8, u8),
    /// Inventory, slice 2: a quiver lying loose put on (`gear <body>
    /// <loose body>`).
    Gear(BodyId, BodyId),
    /// Inventory, slice 3: what a hand holds put in the worn pack (`pack
    /// <body> <hand>`), and the thing at a room taken out (`unpack <body>
    /// <n> <hand>`).
    Pack(BodyId, u8),
    Unpack(BodyId, u8, u8),
    /// Inventory, the carried slots: what a hand holds put in the first
    /// free slot (`pocket <body> <hand>`), the thing in slot `n` taken out
    /// (`unpocket <body> <n> <hand>`), a thing lying taken straight into a
    /// slot (`stash <body> <loose body>`), a pack bought from the
    /// outfitter (`buy <body> pack|rucksack`), the parcel handed over
    /// (`deliver <body>`).
    Pocket(BodyId, u8),
    Unpocket(BodyId, u8, u8),
    Stash(BodyId, BodyId),
    Buy(BodyId, String),
    /// `board <body> stew|ale|bread|tea|bed|bunk|cot|stitch`: a dish
    /// finished, a night slept or wounds sewn, at the inn or the healer's
    /// (`board::board`)
    Board(BodyId, String),
    Deliver(BodyId),
    /// (The Shooting Gallery, 2026-12-20) `gallery <body> <gun>`: the body
    /// handed a gun off the crews' table; `gallery 2 sword`: body 2 home.
    Gallery(BodyId, String),
}

/// `loose <body> <arrow> <share_pm> <from x y z mm> <dir x y z × 1000>
/// <body velocity x y z mm/s>`: whether it may is `shot::loose`'s to say.
fn parse_loose(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a loose line is `loose <body> <arrow> <share_pm> <from x y z> <dir x y z> <velocity x y z>`";
    let words: Vec<&str> = line.split_whitespace().take(15).collect();
    if words.len() != 13 {
        return Err(USAGE.into());
    }
    let body = fighter(words[1])?;
    let arrow: ItemId = words[2].parse().map_err(|_| format!("{:?} is not an item", clip(words[2])))?;
    let mut n = [0i32; 10];
    for (i, w) in words[3..].iter().enumerate() {
        n[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    Ok(ClientMsg::Loose(crate::shot::Loose {
        body,
        arrow,
        share_pm: n[0],
        from: [n[1], n[2], n[3]],
        dir: [n[4], n[5], n[6]],
        body_mm_s: [n[7], n[8], n[9]],
    }))
}

/// `fire <body> <round> <from x y z mm> <dir x y z × 1000> <body velocity
/// x y z mm/s>` (firearms, slice 1): whether it may is `gun::fire`'s to say.
fn parse_fire(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a fire line is `fire <body> <round> <from x y z> <dir x y z> <velocity x y z>`";
    // (modern guns, slice 2a: and `1` at the end, fired charged)
    let words: Vec<&str> = line.split_whitespace().take(14).collect();
    if words.len() != 12 && !(words.len() == 13 && (words[12] == "0" || words[12] == "1")) {
        return Err(USAGE.into());
    }
    let body = fighter(words[1])?;
    let round: ItemId = words[2].parse().map_err(|_| format!("{:?} is not an item", clip(words[2])))?;
    let mut n = [0i32; 9];
    for (i, w) in words[3..12].iter().enumerate() {
        n[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    let charged = words.get(12) == Some(&"1");
    Ok(ClientMsg::Fire(crate::gun::Fire { body, round, from: [n[0], n[1], n[2]], dir: [n[3], n[4], n[5]], body_mm_s: [n[6], n[7], n[8]], charged }))
}

/// `land <arrow> <x y z mm> <qx qy qz qw × 10000>` (throwing, slice 1:
/// then, for a thrown thing, `<stuck 0|1>`).
fn parse_douse(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().collect();
    if words.len() != 6 {
        return Err("a douse line is `douse <glob> <x y z> <body>`".into());
    }
    let item: ItemId = words[1].parse().map_err(|_| format!("{:?} is not an item", clip(words[1])))?;
    let mut at = [0i32; 3];
    for (i, w) in words[2..5].iter().enumerate() {
        at[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    let body: BodyId = words[5].parse().map_err(|_| format!("{:?} is not a body", clip(words[5])))?;
    Ok(ClientMsg::Douse(item, at, body))
}

fn parse_burst(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().collect();
    if words.len() != 5 {
        return Err("a burst line is `burst <grenade> <x y z>`".into());
    }
    let item: ItemId = words[1].parse().map_err(|_| format!("{:?} is not an item", clip(words[1])))?;
    let mut at = [0i32; 3];
    for (i, w) in words[2..].iter().enumerate() {
        at[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    Ok(ClientMsg::Burst(item, at))
}

fn parse_land(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().take(11).collect();
    if words.len() == 10 {
        let item: ItemId = words[1].parse().map_err(|_| format!("{:?} is not an item", clip(words[1])))?;
        let mut at = [0i32; 7];
        for (i, w) in words[2..9].iter().enumerate() {
            at[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
        }
        let stuck = match words[9] {
            "0" => false,
            "1" => true,
            w => return Err(format!("{:?} is not 0 or 1", clip(w))),
        };
        return Ok(ClientMsg::Landed(item, at, stuck));
    }
    if words.len() != 9 {
        return Err("a land line is `land <arrow> <x y z> <qx qy qz qw>`".into());
    }
    let arrow: ItemId = words[1].parse().map_err(|_| format!("{:?} is not an item", clip(words[1])))?;
    let mut at = [0i32; 7];
    for (i, w) in words[2..].iter().enumerate() {
        at[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    Ok(ClientMsg::Land(arrow, at))
}

/// `throw <body> <hand> <share_pm> <from x y z mm> <dir x y z × 1000>
/// <body velocity x y z mm/s>`: whether it may is `throw::throw`'s to say.
fn parse_throw(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a throw line is `throw <body> <hand> <share_pm> <from x y z> <dir x y z> <velocity x y z>`";
    let words: Vec<&str> = line.split_whitespace().take(15).collect();
    if words.len() != 13 {
        return Err(USAGE.into());
    }
    let body = fighter(words[1])?;
    let hand = match words[2] {
        "0" => 0,
        "1" => 1,
        _ => return Err(USAGE.into()),
    };
    let mut n = [0i32; 10];
    for (i, w) in words[3..].iter().enumerate() {
        n[i] = w.parse().map_err(|_| format!("{:?} is not an integer", clip(w)))?;
    }
    Ok(ClientMsg::Throw(crate::throw::Throw {
        body,
        hand,
        share_pm: n[0],
        from: [n[1], n[2], n[3]],
        dir: [n[4], n[5], n[6]],
        body_mm_s: [n[7], n[8], n[9]],
    }))
}

/// `shot <arrow>` and a strike line's words after `strike`.
fn parse_shot(line: &str) -> Result<ClientMsg, String> {
    let rest = line.trim_start().strip_prefix("shot").unwrap_or("");
    let rest = rest.trim_start();
    let (arrow, tail) = rest.split_once(char::is_whitespace).ok_or("a shot line is `shot <arrow>` and a strike's words")?;
    let arrow: ItemId = arrow.parse().map_err(|_| format!("{:?} is not an item", clip(arrow)))?;
    let (req, winds) = parse_strike(&format!("strike {tail}"))?;
    Ok(ClientMsg::Shot(arrow, Box::new(req), winds))
}

/// A place's coordinate, mm, within the room (the bow, slice 3).
fn mm(w: &str) -> Result<i32, String> {
    w.parse::<i32>()
        .ok()
        .filter(|v| v.abs() <= crate::shot::ROOM_MM)
        .ok_or_else(|| format!("{:?} is not a place in the room, mm", clip(w)))
}

/// [`ClientMsg::Wrap`]'s steps.
pub const WRAP_START: u8 = 0;
pub const WRAP_DONE: u8 = 1;
pub const WRAP_STOP: u8 = 2;

/// `spawn <x> <z> <yaw> <pose>`: where the new clone stands (mm), which
/// way it faces (mrad), then the dead clone's pose as a strike sends one
/// (`pose::POSE_INTS` integers). Whether it is usable is
/// `respawn::spawn`'s to say (the pose's own limits are checked here).
/// (Deathmatch, slice 2) `corpse <body> <pose>`: a fighter's id and a pose.
fn parse_corpse(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a corpse line is `corpse <body>` and a pose";
    let words: Vec<&str> = line.split_whitespace().collect();
    if !(3..=2 + MAX_POSE_INTS).contains(&words.len()) {
        return Err(USAGE.into());
    }
    let body = fighter(words[1])?;
    let mut ints = Vec::with_capacity(crate::pose::POSE_INTS);
    for w in &words[2..] {
        ints.push(w.parse::<i64>().map_err(|_| format!("{:?} is not an integer", clip(w)))?);
    }
    Ok(ClientMsg::Corpse(body, Box::new(crate::pose::parse_pose(&ints)?)))
}

fn parse_spawn(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a spawn line is `spawn <x> <z> <yaw>` and a pose";
    let words: Vec<&str> = line.split_whitespace().collect();
    if !(5..=4 + MAX_POSE_INTS).contains(&words.len()) {
        return Err(USAGE.into());
    }
    let mut ints = Vec::with_capacity(words.len() - 1);
    for w in &words[1..] {
        let v: i64 = w
            .parse()
            .map_err(|_| format!("{:?} is not an integer", clip(w)))?;
        ints.push(v);
    }
    let int = |v: i64| i32::try_from(v).map_err(|_| format!("{v} is out of range"));
    let corpse = crate::pose::parse_pose(&ints[3..])?;
    Ok(ClientMsg::Spawn(Box::new(crate::respawn::Spawn {
        at_mm: [int(ints[0])?, int(ints[1])?],
        yaw_mrad: int(ints[2])?,
        corpse,
    })))
}

/// `guard <body> <0|1|2>`: the body a `BodyId` (whether it may guard is
/// `guard::set`'s to say), then 1 to raise, 0 to lower, or 2 to raise by
/// a fresh press (`guard::press`).
fn parse_guard(words: &[&str]) -> Result<ClientMsg, String> {
    const USAGE: &str = "a guard line is `guard <body> <0|1|2>`";
    let ["guard", body, up] = words else {
        return Err(USAGE.into());
    };
    let body: BodyId = body.parse().map_err(|_| USAGE.to_string())?;
    match *up {
        "1" => Ok(ClientMsg::Guard(body, true)),
        "0" => Ok(ClientMsg::Guard(body, false)),
        "2" => Ok(ClientMsg::GuardPress(body)),
        _ => Err(USAGE.into()),
    }
}

/// `swap [<body>] rack <place> [<hand>]` or `swap [<body>] floor <item
/// body id> [<hand>]`: three words for the player, four with the body named
/// first (a `BodyId`, `1` or `2`; whether it may swap is `rack::swap`'s to
/// say) or with a hand named last (`0` the left, `1` the right; stage
/// 3D-1), five with both. The place is a `u8`, the id a `BodyId`. Whether
/// there is anything to take is `rack::swap`'s to say.
fn parse_swap(words: &[&str]) -> Result<ClientMsg, String> {
    const USAGE: &str = "a swap line is `swap rack <place>` or `swap floor <item body id>`";
    let (body, rest) = match words {
        ["swap", first, rest @ ..] if first.parse::<BodyId>().is_ok() => {
            let body: BodyId = first.parse().expect("checked");
            if !crate::bodies::is_fighter(body) {
                return Err(format!("only a fighter swaps, not {:?}", clip(first)));
            }
            (body, rest)
        }
        ["swap", rest @ ..] => (PLAYER, rest),
        _ => return Err(USAGE.into()),
    };
    let (rest, hand) = match rest {
        [what, at, hand] => (vec![*what, *at], Some(parse_hand(hand)?)),
        _ => (rest.to_vec(), None),
    };
    match rest.as_slice() {
        ["rack", place] => place
            .parse()
            .map(|p| ClientMsg::Swap(body, Take::Rack(p), hand))
            .map_err(|_| format!("place {:?} is not a rack place", clip(place))),
        ["floor", id] => id
            .parse()
            .map(|id| ClientMsg::Swap(body, Take::Floor(id), hand))
            .map_err(|_| format!("body {:?} is not an id", clip(id))),
        _ => Err(USAGE.into()),
    }
}

/// A hand on a swap or put line: exactly `0` (the left) or `1` (the right).
fn parse_hand(word: &str) -> Result<u8, String> {
    match word {
        "0" => Ok(0),
        "1" => Ok(1),
        _ => Err(format!("hand {:?} is not 0 or 1", clip(word))),
    }
}

/// `put [<body>] <0|1> <home|feet>` (stage 3D-1): three words for the
/// player, four with the body named first (`1` or `2`; whether it may put
/// down is `rack::put`'s to say). The hand is `0` (left) or `1` (right).
fn parse_put(words: &[&str]) -> Result<ClientMsg, String> {
    const USAGE: &str = "a put line is `put [<body>] <0|1> <home|feet>`";
    let (body, hand, to) = match words {
        ["put", hand, to] => (PLAYER, hand, to),
        ["put", body, hand, to] => {
            let body: BodyId = body.parse().map_err(|_| USAGE.to_string())?;
            if !crate::bodies::is_fighter(body) {
                return Err(format!("only a fighter puts down, not {body}"));
            }
            (body, hand, to)
        }
        _ => return Err(USAGE.into()),
    };
    let hand = parse_hand(hand)?;
    let to = match *to {
        "home" => PutTo::Home,
        "feet" => PutTo::Feet,
        _ => return Err(USAGE.into()),
    };
    Ok(ClientMsg::Put(body, hand, to))
}

/// `stow [<body>] <0|1>` or `draw [<body>] <0|1>` (stage 3D-4): two words
/// for the player, three with the body named first (`1` or `2`; whether it
/// may is `rack::stow`'s or `rack::draw`'s to say). The hand is `0` (left)
/// or `1` (right).
fn parse_sheathe(words: &[&str]) -> Result<ClientMsg, String> {
    let verb = words[0];
    let usage = format!("a {verb} line is `{verb} [<body>] <0|1>`");
    let (body, hand) = match words {
        [_, hand] => (PLAYER, hand),
        [_, body, hand] => {
            let body: BodyId = body.parse().map_err(|_| usage.clone())?;
            if !crate::bodies::is_fighter(body) {
                return Err(format!("only a fighter {verb}s, not {body}"));
            }
            (body, hand)
        }
        _ => return Err(usage),
    };
    let hand = parse_hand(hand)?;
    Ok(match verb {
        "stow" => ClientMsg::Stow(body, hand),
        "pass" => ClientMsg::Pass(body, hand),
        _ => ClientMsg::Draw(body, hand),
    })
}

/// The arena, slice 2: `fall <body> <top_mm> <feet> <pose>`: body 1 or
/// 2, the highest its feet were in the fall (mm, an `i32`), 1 if it came
/// down on its feet else 0, and its pose at the landing (`POSE_INTS`
/// integers, as a strike's posed target). Whether the fall is what the
/// place allows is `fall::judge`'s to say.
fn parse_fall(line: &str) -> Result<ClientMsg, String> {
    // (bodies, slice 1) a piece's landing adds its transform: `<at 7>`
    let words: Vec<&str> = line.split_whitespace().take(12 + crate::pose::POSE_INTS).collect();
    let piece = words.len() == 11 + crate::pose::POSE_INTS;
    if words.len() != 4 + crate::pose::POSE_INTS && !piece {
        return Err(format!(
            "a fall line is `fall <body> <top_mm> <feet> <pose>`, {} words, and a piece's `<at 7>` after",
            4 + crate::pose::POSE_INTS
        ));
    }
    let body = if piece {
        words[1].parse::<BodyId>().map_err(|_| format!("body {:?} is not an id", clip(words[1])))?
    } else {
        fighter(words[1])?
    };
    let top_mm: i32 = words[2].parse().map_err(|_| format!("top {:?} is not an integer in range", clip(words[2])))?;
    let feet = match words[3] {
        "0" => false,
        "1" => true,
        w => return Err(format!("feet {:?} is not 0 or 1", clip(w))),
    };
    let end = 4 + crate::pose::POSE_INTS;
    let ints = words[4..end]
        .iter()
        .map(|w| w.parse::<i64>().map_err(|_| format!("pose value {:?} is not an integer", clip(w))))
        .collect::<Result<Vec<_>, _>>()?;
    let pose = crate::pose::parse_pose(&ints)?;
    let at = if piece {
        let mut at = [0i32; 7];
        for (v, w) in at.iter_mut().zip(&words[end..]) {
            *v = w.parse().map_err(|_| format!("{:?} is not an integer in range", clip(w)))?;
        }
        crate::strike::check_rigid(&at)?;
        Some(at)
    } else {
        None
    };
    Ok(ClientMsg::Fall(Box::new(crate::fall::Landing { body, top_mm, feet, pose, at, seen: false })))
}

/// `crush <body> <block> <pose>`: a falling piece (the one block `block`
/// is of) landed on body `body`, posed so (`matter::crush`).
fn parse_crush(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().take(4 + crate::pose::POSE_INTS).collect();
    if words.len() != 3 + crate::pose::POSE_INTS {
        return Err(format!("a crush line is `crush <body> <block> <pose>`, {} words", 3 + crate::pose::POSE_INTS));
    }
    let body = fighter(words[1])?;
    let block: u32 = words[2].parse().map_err(|_| format!("{:?} is not a block", clip(words[2])))?;
    let ints = words[3..]
        .iter()
        .map(|w| w.parse::<i64>().map_err(|_| format!("pose value {:?} is not an integer", clip(w))))
        .collect::<Result<Vec<_>, _>>()?;
    let pose = crate::pose::parse_pose(&ints)?;
    Ok(ClientMsg::Crush(Box::new(crate::matter::Crush { body, block, pose })))
}

/// (Hazards, slice 4) `caught <body> <mech> <block> <what> <pose>`: a body
/// caught by a moving part (`mech::Caught`).
fn parse_caught(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().take(6 + crate::pose::POSE_INTS).collect();
    if words.len() != 5 + crate::pose::POSE_INTS {
        return Err(format!("a caught line is `caught <body> <mech> <block> <what> <pose>`, {} words", 5 + crate::pose::POSE_INTS));
    }
    let body = fighter(words[1])?;
    let mech: u16 = words[2].parse().map_err(|_| format!("{:?} is not a mechanism", clip(words[2])))?;
    let block: u32 = words[3].parse().map_err(|_| format!("{:?} is not a block", clip(words[3])))?;
    let what: u8 = words[4].parse().ok().filter(|w| *w <= 2).ok_or("a caught line's what is 0, 1 or 2")?;
    let ints = words[5..]
        .iter()
        .map(|w| w.parse::<i64>().map_err(|_| format!("pose value {:?} is not an integer", clip(w))))
        .collect::<Result<Vec<_>, _>>()?;
    let pose = crate::pose::parse_pose(&ints)?;
    Ok(ClientMsg::Caught(Box::new(crate::mech::Caught { body, mech, block, what, pose })))
}

/// `stance <body> <x> <y> <z> <yaw> <pitch> <roll> <posture>`: nine words,
/// the body a `BodyId`, the six values `i32`, the posture a `u8`. Whether
/// they are usable is `bodies::set_stance`'s to say.
fn parse_stance(line: &str) -> Result<ClientMsg, String> {
    const USAGE: &str = "a stance line is `stance <body>`, 6 integers and a posture";
    let words: Vec<&str> = line.split_whitespace().take(10).collect();
    let [_, body, v @ .., posture] = words.as_slice() else {
        return Err(USAGE.into());
    };
    if v.len() != 6 {
        return Err(USAGE.into());
    }
    let body: BodyId = body
        .parse()
        .map_err(|_| format!("body {:?} is not an id", clip(body)))?;
    let mut ints = [0i32; 6];
    for (out, w) in ints.iter_mut().zip(v) {
        *out = w
            .parse()
            .map_err(|_| format!("{:?} is not an integer in range", clip(w)))?;
    }
    let posture: u8 = posture
        .parse()
        .map_err(|_| format!("posture {:?} is not a number", clip(posture)))?;
    let [x, y, z, yaw_mrad, pitch_mrad, roll_mrad] = ints;
    Ok(ClientMsg::Stance(
        body,
        Stance {
            pos_mm: [x, y, z],
            yaw_mrad,
            pitch_mrad,
            roll_mrad,
            posture,
        },
    ))
}

/// `rest <id> <x> <y> <z> <qx> <qy> <qz> <qw>`: nine words, every one
/// after `rest` an integer (the id a `BodyId`, the rest `i32`).
fn parse_rest(line: &str) -> Result<ClientMsg, String> {
    // (bodies, slice 1) `rest <id> <at 7>`, or with a pose: `<n> <n ints>`,
    // n 0 or `POSE_INTS` (a ragdoll's folded pose)
    const SHAPE: &str = "a rest line is `rest <id>`, 7 integers, and maybe `<n>` and n pose integers";
    let words: Vec<&str> = line.split_whitespace().take(11 + MAX_POSE_INTS).collect();
    let [_, id, rest @ ..] = words.as_slice() else {
        return Err(SHAPE.into());
    };
    if rest.len() < 7 {
        return Err(SHAPE.into());
    }
    let (at, tail) = rest.split_at(7);
    let id: BodyId = id
        .parse()
        .map_err(|_| format!("body {:?} is not an id", clip(id)))?;
    let mut out = [0i32; 7];
    for (v, w) in out.iter_mut().zip(at) {
        *v = w
            .parse()
            .map_err(|_| format!("{:?} is not an integer in range", clip(w)))?;
    }
    let pose = match tail {
        [] | ["0"] => None,
        [n, ints @ ..] if *n == ints.len().to_string() => {
            let ints = ints
                .iter()
                .map(|w| w.parse::<i64>().map_err(|_| format!("pose value {:?} is not an integer", clip(w))))
                .collect::<Result<Vec<_>, _>>()?;
            Some(Box::new(crate::pose::parse_pose(&ints)?))
        }
        _ => return Err(SHAPE.into()),
    };
    Ok(ClientMsg::Rest(id, out, pose))
}

/// Body 1 or 2, by its word.
/// (Weather, slice 6) A `warm` line: the hour (0..=2400 hundredths) and one
/// or two bodies' facts, each `<body> <wet 0..=2000> <wind 0..=1500> <fire
/// 0..=5000> <effort 0..=1000> <roof 0|1>`.
fn parse_warm(line: &str) -> Result<ClientMsg, String> {
    let bad = "a warm line is `warm <hour_cm> (<body> <wet> <wind> <fire> <effort> <roof>)+`";
    let words: Vec<&str> = line.split_whitespace().collect();
    if words.len() < 8 || (words.len() - 2) % 6 != 0 || words.len() > 2 + 6 * crate::bodies::MAX_FIGHTERS as usize {
        return Err(bad.into());
    }
    let hour: u16 = words[1].parse().ok().filter(|v| *v <= 2400).ok_or(bad)?;
    let mut out = Vec::new();
    for w in words[2..].chunks(6) {
        let n = |word: &str, most: u16| word.parse::<u16>().ok().filter(|v| *v <= most).ok_or(bad);
        out.push((
            fighter(w[0])?,
            crate::cold::Facts { wet: n(w[1], 2000)?, wind: n(w[2], 1500)?, fire: n(w[3], 5000)?, effort: n(w[4], 1000)?, roof: n(w[5], 1)? == 1 },
        ));
    }
    Ok(ClientMsg::Warm(hour, out))
}

/// The `warmth` text frame (weather, slice 6): one `<body> <chill_pm>
/// <rate_pm_min> <air_dc>` line per body with a chill: how chilled it is
/// (per mille of a deadly chill), how fast that is changing (per mille a
/// minute, signed; the browser counts on from receipt) and the air it is
/// in (tenths of a °C). Never shown as a number. Sent to the page that
/// sent a `warm` or `chill` line.
pub fn warmth(rows: &[crate::cold::FrameRow]) -> String {
    let mut out = String::from("warmth\n");
    for (body, chill, rate, air) in rows {
        out.push_str(&format!("{body} {chill} {rate} {air}\n"));
    }
    out
}

/// A `town` line's words after the first.
fn parse_town(words: &[&str]) -> Result<ClientMsg, String> {
    let n: Vec<i64> = words.iter().map(|w| w.parse()).collect::<Result<_, _>>().map_err(|_| "a town line is `town <guard> <form> <x> <y> <z> <yaw> <look>`".to_string())?;
    let &[guard @ 0..=1, form @ 0..=1, x, y, z, yaw, look] = n.as_slice() else {
        return Err("a town line is `town <guard> <form> <x> <y> <z> <yaw> <look>`".into());
    };
    let mm = |v: i64| i32::try_from(v).ok().filter(|v| v.abs() <= 10_000_000).ok_or_else(|| format!("{v} is no place in the town"));
    Ok(ClientMsg::Town(crate::fighters::Townsperson { guard: guard == 1, form: form as u8, at: [mm(x)?, mm(y)?, mm(z)?, mm(yaw)?], look }))
}

/// A fighter's body id on a line: `1` up to `bodies::MAX_FIGHTERS`
/// (deathmatch, slice 2: the duel's two and the extra fighters), written
/// plainly (no sign, no leading zero).
fn fighter(word: &str) -> Result<BodyId, String> {
    match word.parse::<BodyId>() {
        Ok(b) if crate::bodies::is_fighter(b) && b.to_string() == word => Ok(b),
        _ => Err(format!("{:?} is not a fighter (1 to {})", clip(word), crate::bodies::MAX_FIGHTERS)),
    }
}

/// (Weather fix-ups) A `snowblood <kind> (<x> <y> <z> <n>)…` line: at most
/// 32 spots, each x, y, z mm and 1..=15.
fn parse_snowblood(line: &str) -> Result<ClientMsg, String> {
    let bad = "a snowblood line is `snowblood <1..=4> (<x> <y> <z> <1..=15>)…`, at most 32 spots";
    let words: Vec<&str> = line.split_whitespace().take(2 + 4 * 32 + 1).collect();
    let (kind, rest) = match words.as_slice() {
        ["snowblood", kind, rest @ ..] => (kind, rest),
        _ => return Err(bad.into()),
    };
    let kind = kind.parse::<u8>().ok().filter(|k| (1..=4).contains(k)).ok_or(bad)?;
    if rest.is_empty() || rest.len() % 4 != 0 || rest.len() > 4 * 32 {
        return Err(bad.into());
    }
    let n: Vec<i32> = rest.iter().map(|w| w.parse::<i32>().map_err(|_| bad.to_string())).collect::<Result<_, _>>()?;
    let spots: Vec<[i32; 4]> = n.chunks(4).map(|s| [s[0], s[1], s[2], s[3]]).collect();
    if spots.iter().any(|s| !(1..=15).contains(&s[3])) {
        return Err(bad.into());
    }
    Ok(ClientMsg::SnowBlood(kind, spots))
}

/// (Crippling, round 2) `lob <body> <item> <from x y z> <dir x y z> <vel x
/// y z> <drop 0|1>`.
fn parse_lob(line: &str) -> Result<ClientMsg, String> {
    let w: Vec<&str> = line.split_whitespace().collect();
    let [_, body, item, fx, fy, fz, dx, dy, dz, vx, vy, vz, drop] = w.as_slice() else {
        return Err("a lob line is `lob <body> <item> <from x y z> <dir x y z> <vel x y z> <drop 0|1>`".into());
    };
    let n = |w: &str| w.parse::<i32>().map_err(|_| format!("{w:?} is not a number"));
    Ok(ClientMsg::Lob(
        body.parse().map_err(|_| format!("{body:?} is not a body"))?,
        item.parse().map_err(|_| format!("{item:?} is not an item"))?,
        [n(fx)?, n(fy)?, n(fz)?],
        [n(dx)?, n(dy)?, n(dz)?],
        [n(vx)?, n(vy)?, n(vz)?],
        *drop == "1",
    ))
}

pub fn parse(line: &str) -> Result<ClientMsg, String> {
    // no other request has more than nine words (a `stone` line naming its
    // block, the arena slice 4); a tenth makes any unknown
    let words: Vec<&str> = line.split_whitespace().take(10).collect();
    match words.as_slice() {
        ["strike", ..] => parse_strike(line).map(|(r, w)| ClientMsg::Strike(Box::new(r), w)),
        // (the force model, slice 1: a live contact, the strike line's
        // shape under its own word; `strike::apply_live` judges it)
        ["live", ..] => parse_strike(line).map(|(r, w)| ClientMsg::Live(Box::new(r), w)),
        // (the flail, slice 3: a head's blow, swung or carried)
        ["fstrike" | "flive", ..] => parse_flail(line),
        // (the bow, ranged slice 1)
        ["shot", ..] => parse_shot(line),
        // (weather, slice 6) `warm <hour_cm> (<body> <wet> <wind> <fire>
        // <effort> <roof>)+`, `coldair <deci-°C> | off`, `chill <body> <pm>`
        ["warm", ..] => parse_warm(line),
        // (weather fix-ups) `snowblood <kind> (<x> <y> <z> <n>)…`
        ["snowblood", ..] => parse_snowblood(line),
        ["coldair", "off"] => Ok(ClientMsg::ColdAir(None)),
        ["coldair", dc] => Ok(ClientMsg::ColdAir(Some(
            dc.parse::<i32>().ok().filter(|v| (-600..=600).contains(v)).ok_or("a coldair line is `coldair <-600..=600 tenths of a degree> | off`")? * 100,
        ))),
        ["chill", body, pm] => Ok(ClientMsg::Chill(fighter(body)?, pm.parse().ok().filter(|v| *v <= 1000).ok_or("a chill line is `chill <body> <0..=1000>`")?)),
        ["loose", ..] => parse_loose(line),
        // (firearms, slice 1)
        ["fire", ..] => parse_fire(line),
        ["reload", body, step, hand @ ..] if hand.len() < 2 => Ok(ClientMsg::Reload(
            fighter(body)?,
            match *step {
                "0" => WRAP_START,
                "1" => WRAP_DONE,
                "2" => WRAP_STOP,
                _ => return Err("a reload line is `reload <body> <0|1|2> [hand]`".into()),
            },
            match hand.first() {
                None => None,
                Some(&"0") => Some(crate::bodies::LEFT),
                Some(&"1") => Some(crate::bodies::RIGHT),
                _ => return Err("a reload's hand is 0 (the left) or 1".into()),
            },
        )),
        ["land", ..] => parse_land(line),
        ["burst", ..] => parse_burst(line),
        ["douse", ..] => parse_douse(line),
        // (throwing, slice 1)
        ["throw", ..] => parse_throw(line),
        ["windup", body, hand] => Ok(ClientMsg::WindUp(
            fighter(body)?,
            match *hand {
                "0" => 0,
                "1" => 1,
                _ => return Err("a windup line is `windup <body> <hand>`".into()),
            },
        )),
        ["nock", body] => Ok(ClientMsg::Nock(fighter(body)?)),
        ["letdown", body] => Ok(ClientMsg::LetDown(fighter(body)?)),
        ["fetch", body, arrow] => Ok(ClientMsg::Fetch(
            fighter(body)?,
            arrow.parse().map_err(|_| format!("{arrow:?} is not an item"))?,
        )),
        ["rest", ..] => parse_rest(line),
        ["paint", ..] => parse_paint(line),
        ["stance", ..] => parse_stance(line),
        ["fall", ..] => parse_fall(line),
        ["swap", ..] => parse_swap(&words),
        ["put", ..] => parse_put(&words),
        ["stow" | "draw" | "pass", ..] => parse_sheathe(&words),
        ["guard", ..] => parse_guard(&words),
        ["spawn", ..] => parse_spawn(line),
        ["fighter"] => Ok(ClientMsg::Fighter),
        ["town", rest @ ..] => parse_town(rest),
        ["fighter-off", body] => Ok(ClientMsg::FighterOff(fighter(body)?)),
        ["corpse", ..] => parse_corpse(line),
        ["corpses", n] => n.parse::<u32>().ok().filter(|n| *n >= 1 && *n <= crate::fighters::STREW_MAX).map(ClientMsg::Corpses).ok_or_else(|| format!("a corpses line is `corpses <1 to {}>`", crate::fighters::STREW_MAX)),
        ["grip", "1"] => Ok(ClientMsg::Grip(PLAYER, 1)),
        ["grip", "2"] => Ok(ClientMsg::Grip(PLAYER, 2)),
        // (deathmatch, slice 2: any fighter's grip, `grip <body> <1|2>`)
        ["grip", body, n @ ("1" | "2")] if fighter(body).is_ok() => Ok(ClientMsg::Grip(fighter(body)?, if *n == "1" { 1 } else { 2 })),
        ["grip", ..] => Err("a grip line is `grip 1` or `grip 2`".into()),
        ["eye", "left"] => Ok(ClientMsg::Eye(0)),
        ["eye", "right"] => Ok(ClientMsg::Eye(1)),
        ["eye", ..] => Err("an eye line is `eye left` or `eye right`".into()),
        ["life"] => Ok(ClientMsg::Life),
        ["report"] => Ok(ClientMsg::Report),
        ["lineup"] => Ok(ClientMsg::Lineup),
        ["open"] => Ok(ClientMsg::Open),
        ["points"] => Ok(ClientMsg::Points),
        ["spend", m, e, s] => match (m.parse::<i32>(), e.parse::<i32>(), s.parse::<i32>()) {
            (Ok(m), Ok(e), Ok(s)) if [m, e, s].iter().all(|v| (0..=1000).contains(v)) => Ok(ClientMsg::Spend([m, e, s])),
            _ => Err("a spend line is `spend <muscle> <endurance> <speed>`, each 0..=1000".into()),
        },
        ["shut"] => Ok(ClientMsg::Shut),
        ["yield"] => Ok(ClientMsg::Yield),
        ["spared"] => Ok(ClientMsg::Spared),
        ["items"] => Ok(ClientMsg::Items),
        ["stone", body, hand, attack, along, axis, speed, surface, block @ ..] if block.len() <= 1 => {
            let body = fighter(body).map_err(|_| "a stone line names a fighter".to_string())?;
            let hand = match *hand {
                "0" => 0,
                "1" => 1,
                _ => return Err("a stone line names hand 0 or 1".into()),
            };
            let attack = match *attack {
                "-" => None,
                a if valid_name(a) => Some(a.to_string()),
                a => return Err(format!("{a:?} is not an attack")),
            };
            let n = |w: &str, max: i32| {
                w.parse::<i32>()
                    .ok()
                    .filter(|v| (0..=max).contains(v))
                    .ok_or_else(|| format!("{w:?} is not a whole number up to {max}"))
            };
            let surface = n(surface, i32::from(crate::stone::SURFACES) - 1)? as u8;
            // (the arena, slice 4: the block it met, when the page names one)
            let block = match block.first() {
                Some(w) => Some(w.parse::<u32>().map_err(|_| format!("{:?} is not a block", clip(w)))?),
                None => None,
            };
            Ok(ClientMsg::Stone(crate::stone::Meeting {
                body,
                hand,
                attack,
                along_pm: n(along, 1000)?,
                axis_cos_pm: n(axis, 1000)?,
                speed_mm_s: n(speed, 1_000_000)?,
                surface,
                block,
            }))
        }
        ["stone", ..] => Err(
            "a stone line is `stone <body> <hand> <attack|-> <along_pm> <axis_cos_pm> <speed_mm_s> <surface> [<block>]`"
                .into(),
        ),
        // (the arena, slice 4) a thing in flight met a block, before it lands
        ["meets", item, block, surface, variant] => {
            let item: ItemId = item.parse().map_err(|_| format!("{:?} is not an item", clip(item)))?;
            let block: u32 = block.parse().map_err(|_| format!("{:?} is not a block", clip(block)))?;
            let surface = surface
                .parse::<u8>()
                .ok()
                .filter(|s| *s < crate::stone::SURFACES)
                .ok_or_else(|| format!("{:?} is not a surface", clip(surface)))?;
            if !crate::throw::VARIANTS.contains(variant) {
                return Err(format!("{:?} is not edge, point or blunt", clip(variant)));
            }
            Ok(ClientMsg::Meets(item, block, surface, variant.to_string()))
        }
        ["meets", ..] => Err("a meets line is `meets <item> <block> <surface> <edge|point|blunt>`".into()),
        // (the arena, slice 5) a falling piece landed on a body
        ["crush", ..] => parse_crush(line),
        ["kit", n] => match n.parse::<u8>() {
            Ok(n) if usize::from(n) < crate::kits::KITS.len() => Ok(ClientMsg::Kit(n)),
            _ => Err(format!("a kit line is `kit <0..{}>`", crate::kits::KITS.len() - 1)),
        },
        ["suit", body, suit] => {
            let body = fighter(body).map_err(|_| "a suit line names a fighter".to_string())?;
            match suit.parse::<u8>() {
                // (creatures, slice 4: the works plate is its kind's, bolted, not chosen)
                Ok(s) if s < crate::armour::WORKS => Ok(ClientMsg::Suit(body, s)),
                _ => Err("a suit line is `suit <body> <0..4>`".into()),
            }
        }
        ["don", body, suit, piece] => {
            let body = fighter(body).map_err(|_| "a don line names a fighter".to_string())?;
            match (suit.parse::<u8>(), piece.parse::<u8>()) {
                (Ok(s), Ok(p)) if (1..crate::armour::WORKS).contains(&s) && usize::from(p) < crate::armour::PIECES => {
                    Ok(ClientMsg::Don(body, s, p))
                }
                _ => Err("a don line is `don <body> <1..4> <0..15>`".into()),
            }
        }
        // (armour, finished: a take at the other body's stand)
        ["don", body, suit, piece, from] => {
            let who = |b: &str| fighter(b).map_err(|_| "a don line names a fighter".to_string());
            let (body, from) = (who(body)?, who(from)?);
            match (suit.parse::<u8>(), piece.parse::<u8>()) {
                (Ok(s), Ok(p)) if (1..crate::armour::WORKS).contains(&s) && usize::from(p) < crate::armour::PIECES => {
                    Ok(ClientMsg::DonAt(body, s, p, from))
                }
                _ => Err("a don line is `don <body> <1..4> <0..15> <stand>`".into()),
            }
        }
        ["lab", weapon, body, hand] => {
            let body = fighter(body).map_err(|_| "a lab line names a fighter".to_string())?;
            match *hand {
                "0" => Ok(ClientMsg::Lab(weapon.to_string(), body, 0)),
                "1" => Ok(ClientMsg::Lab(weapon.to_string(), body, 1)),
                _ => Err("a lab line is `lab <weapon> <body> <0|1>`".into()),
            }
        }
        ["forge", metal, body] => Ok(ClientMsg::Forge(metal.to_string(), fighter(body).map_err(|_| "a forge line names a fighter".to_string())?)),
        ["obsidian", body, hand] => {
            let body = fighter(body).map_err(|_| "an obsidian line names a fighter".to_string())?;
            match *hand {
                "0" => Ok(ClientMsg::Obsidian(body, 0)),
                "1" => Ok(ClientMsg::Obsidian(body, 1)),
                _ => Err("an obsidian line is `obsidian <body> <0|1>`".into()),
            }
        }
        ["choose", name] => Ok(ClientMsg::Choose(name.to_string(), crate::sculpt::MALE)),
        ["choose", name, "female"] => Ok(ClientMsg::Choose(name.to_string(), crate::sculpt::FEMALE)),
        ["choose", ..] => Err("a choose line is `choose <body> [female]`".into()),
        ["figures", body, f, m, fat, e, sp] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| format!("{w:?} is not an integer"));
            let body = fighter(body).map_err(|_| "a figures line names a fighter".to_string())?;
            Ok(ClientMsg::Figures(body, [n(f)?, n(m)?, n(fat)?, n(e)?, n(sp)?]))
        }
        ["grow", body, wind, full, run, dashes] => {
            let n = |w: &str| w.parse::<i64>().ok().filter(|v| *v >= 0).ok_or_else(|| format!("{w:?} is not a whole number"));
            let body = fighter(body).map_err(|_| "a grow line names a fighter".to_string())?;
            Ok(ClientMsg::Grow(body, [n(wind)?, n(full)?, n(run)?, n(dashes)?]))
        }
        ["grow", ..] => Err("a grow line is `grow <body> <wind> <full_ms> <run_mm> <dashes>`".into()),
        ["figures", ..] => Err("a figures line is `figures <body> <frame> <muscle> <fat> <endurance> <speed>`".into()),
        ["pulse"] => Ok(ClientMsg::Pulse),
        ["give-in", body] => Ok(ClientMsg::GiveIn(body.parse().map_err(|_| format!("{body:?} is not a body"))?)),
        ["prime", body] => Ok(ClientMsg::Prime(body.parse().map_err(|_| format!("{body:?} is not a body"))?)),
        ["cook-off", body] => Ok(ClientMsg::CookOff(body.parse().map_err(|_| format!("{body:?} is not a body"))?)),
        ["lob", ..] => parse_lob(line),
        // (the ladder, slice 2: the opponent's too, a test aid that ends a bout)
        ["bleed-to", pm, "2"] => pm
            .parse()
            .ok()
            .filter(|v| (0..=1000).contains(v))
            .map(ClientMsg::CloneBloodTo)
            .ok_or_else(|| "a bleed-to line is `bleed-to <0..=1000> [2]`".into()),
        ["bleed-to", pm] => pm
            .parse()
            .ok()
            .filter(|v| (0..=1000).contains(v))
            .map(ClientMsg::BloodTo)
            .ok_or_else(|| "a bleed-to line is `bleed-to <0..=1000>`".into()),
        ["undead", body, on] => {
            let body = fighter(body).map_err(|_| "an undead line names a fighter".to_string())?;
            match *on {
                "0" => Ok(ClientMsg::Undead(body, false)),
                "1" => Ok(ClientMsg::Undead(body, true)),
                _ => Err("an undead line is `undead <body> <0|1>`".into()),
            }
        }
        ["kind", body, kind] => {
            let body = fighter(body).map_err(|_| "a kind line names a fighter".to_string())?;
            kind.parse::<u8>()
                .ok()
                .filter(|k| crate::creature::settable(*k))
                .map(|k| ClientMsg::Kind(body, k))
                .ok_or_else(|| "a kind line is `kind <body> <kind>`, a kind with a row (0 to 4)".into())
        }
        ["outfit", body, name] => {
            let body = fighter(body).map_err(|_| "an outfit line names a fighter".to_string())?;
            if *name == "none" || crate::outfits::outfit(name).is_some() {
                Ok(ClientMsg::Outfit(body, (*name).to_string()))
            } else {
                Err(format!("there is no outfit {name}"))
            }
        }
        ["look", body, code] => {
            let body = fighter(body).map_err(|_| "a look line names a fighter".to_string())?;
            code.parse::<i64>()
                .ok()
                .filter(|c| (0..crate::build::LOOK_MAX).contains(c))
                .map(|c| ClientMsg::Look(body, c))
                .ok_or_else(|| "a look line is `look <body> <code>`".into())
        }
        [word @ ("wrap" | "wrap-done" | "wrap-stop"), body] => {
            let step = match *word {
                "wrap" => WRAP_START,
                "wrap-done" => WRAP_DONE,
                _ => WRAP_STOP,
            };
            Ok(ClientMsg::Wrap(fighter(body)?, step))
        }
        [word @ ("pull" | "pull-stop"), body] => {
            Ok(ClientMsg::Pull(fighter(body)?, if *word == "pull" { WRAP_START } else { WRAP_STOP }, [0, 0]))
        }
        ["pull-done", body, x, z] => Ok(ClientMsg::Pull(fighter(body)?, WRAP_DONE, [mm(x)?, mm(z)?])),
        // (bodies, slice 5: the TAB screen's choices and lines)
        [word @ ("wrap" | "wrap-done"), body, seq] => Ok(ClientMsg::WrapAt(
            fighter(body)?,
            if *word == "wrap" { WRAP_START } else { WRAP_DONE },
            seq.parse().map_err(|_| format!("{:?} is not a wound", clip(seq)))?,
        )),
        ["pull", body, arrow] => Ok(ClientMsg::PullAt(
            fighter(body)?,
            WRAP_START,
            [0, 0],
            arrow.parse().map_err(|_| format!("{:?} is not an item", clip(arrow)))?,
        )),
        ["pull-done", body, x, z, arrow] => Ok(ClientMsg::PullAt(
            fighter(body)?,
            WRAP_DONE,
            [mm(x)?, mm(z)?],
            arrow.parse().map_err(|_| format!("{:?} is not an item", clip(arrow)))?,
        )),
        [word @ ("strip" | "strip-done" | "wear" | "wear-done"), body, target] => {
            let what = if word.starts_with("strip") { crate::strap::STRIP } else { crate::strap::WEAR };
            let step = if word.ends_with("-done") { WRAP_DONE } else { WRAP_START };
            let target: u32 = target.parse().map_err(|_| format!("{:?} is not a piece or an item body", clip(target)))?;
            if what == crate::strap::STRIP && target as usize >= crate::armour::PIECES {
                return Err(format!("there is no piece {target}"));
            }
            Ok(ClientMsg::Strap(fighter(body)?, step, what, target))
        }
        [word @ ("pry" | "pry-done"), body, target, piece] => {
            let step = if word.ends_with("-done") { WRAP_DONE } else { WRAP_START };
            let on: BodyId = target.parse().map_err(|_| format!("{:?} is not a body", clip(target)))?;
            let piece: u8 = piece.parse().map_err(|_| format!("{:?} is not a piece", clip(piece)))?;
            if usize::from(piece) >= crate::armour::PIECES {
                return Err(format!("there is no piece {piece}"));
            }
            if on >= 1 << 28 {
                return Err(format!("there is no body {on}"));
            }
            Ok(ClientMsg::Strap(fighter(body)?, step, crate::strap::PRY, crate::strap::pry_target(on, piece)))
        }
        ["pry-stop", body] => Ok(ClientMsg::Strap(fighter(body)?, WRAP_STOP, crate::strap::PRY, 0)),
        ["pry" | "pry-done" | "pry-stop", ..] => Err("a pry line is `pry <body> <target body> <piece>`".into()),
        [word @ ("strip-stop" | "wear-stop"), body] => Ok(ClientMsg::Strap(
            fighter(body)?,
            WRAP_STOP,
            if word.starts_with("strip") { crate::strap::STRIP } else { crate::strap::WEAR },
            0,
        )),
        ["strip" | "strip-done" | "wear" | "wear-done" | "strip-stop" | "wear-stop", ..] => {
            Err("a strip line is `strip <body> <piece>`, a wear line `wear <body> <item body>`".into())
        }
        ["belt", body, hand] => Ok(ClientMsg::Belt(fighter(body)?, parse_hand(hand)?)),
        ["hone", body, hand] => Ok(ClientMsg::Hone(fighter(body)?, parse_hand(hand)?)),
        ["mend", body, hand] => Ok(ClientMsg::Mend(fighter(body)?, parse_hand(hand)?)),
        ["unbelt", body, slot, hand] => Ok(ClientMsg::Unbelt(
            fighter(body)?,
            slot.parse().ok().filter(|s| *s < crate::bandage::SLOTS || crate::bandage::is_roll_slot(*s)).ok_or("a slot is a roll's: 0..4, or the waist's 48..58")?,
            parse_hand(hand)?,
        )),
        ["hang", body, hand, spot] => Ok(ClientMsg::Hang(fighter(body)?, parse_hand(hand)?, spot.parse().ok().filter(|s| *s < crate::gear::SPOTS).ok_or("a place is 0 to 3")?)),
        ["unhang", body, spot, hand] => Ok(ClientMsg::Unhang(fighter(body)?, spot.parse().ok().filter(|s| *s < crate::gear::SPOTS).ok_or("a place is 0 to 3")?, parse_hand(hand)?)),
        ["pack", body, hand] => Ok(ClientMsg::Pack(fighter(body)?, parse_hand(hand)?)),
        ["unpack", body, n, hand] => Ok(ClientMsg::Unpack(fighter(body)?, n.parse().map_err(|_| format!("{n:?} is not a room"))?, parse_hand(hand)?)),
        ["gear", body, loose] => Ok(ClientMsg::Gear(fighter(body)?, loose.parse().map_err(|_| format!("{loose:?} is not a body"))?)),
        ["gear", ..] => Err("a gear line is `gear <body> <loose body>`".into()),
        ["pocket", body, hand] => Ok(ClientMsg::Pocket(fighter(body)?, parse_hand(hand)?)),
        ["unpocket", body, n, hand] => Ok(ClientMsg::Unpocket(
            fighter(body)?,
            n.parse().ok().filter(|n| *n < crate::gear::POCKETS).ok_or("a slot is 0 to 7")?,
            parse_hand(hand)?,
        )),
        ["stash", body, loose] => Ok(ClientMsg::Stash(fighter(body)?, loose.parse().map_err(|_| format!("{loose:?} is not a body"))?)),
        ["buy", body, what @ ("pack" | "rucksack")] => Ok(ClientMsg::Buy(fighter(body)?, (*what).to_string())),
        ["board", body, what @ ("stew" | "ale" | "bread" | "tea" | "bed" | "bunk" | "cot" | "stitch")] => Ok(ClientMsg::Board(fighter(body)?, (*what).to_string())),
        ["board", ..] => Err("a board line is `board <body> stew|ale|bread|tea|bed|bunk|cot|stitch`".into()),
        ["deliver", body] => Ok(ClientMsg::Deliver(fighter(body)?)),
        ["gallery", body, what] => Ok(ClientMsg::Gallery(fighter(body)?, (*what).to_string())),
        ["gallery", ..] => Err("a gallery line is `gallery <body> <gun>` or `gallery 2 sword`".into()),
        ["pocket" | "unpocket" | "stash" | "buy" | "deliver", ..] => {
            Err("a pocket line is `pocket <body> <hand>`, `unpocket <body> <slot> <hand>`, `stash <body> <loose body>`, `buy <body> pack|rucksack` or `deliver <body>`".into())
        }
        ["hang" | "unhang", ..] => Err("a hang line is `hang <body> <hand> <place>`, an unhang line `unhang <body> <place> <hand>`".into()),
        ["belt" | "unbelt", ..] => Err("a belt line is `belt <body> <hand>`, an unbelt line `unbelt <body> <slot> <hand>`".into()),
        ["pull-from", body, arrow, x, z] => Ok(ClientMsg::PullFrom(
            fighter(body)?,
            arrow.parse().map_err(|_| format!("{arrow:?} is not an item"))?,
            [mm(x)?, mm(z)?],
        )),
        ["pick", body, id] => Ok(ClientMsg::Pick(
            fighter(body)?,
            id.parse().map_err(|_| format!("{id:?} is not a body id"))?,
        )),
        ["rolls", body, n] => Ok(ClientMsg::Rolls(
            fighter(body)?,
            n.parse().ok().filter(|n| *n <= crate::bandage::SLOTS).ok_or("a rolls line is `rolls <body> <0..=5>`")?,
        )),
        ["clotting", body, pm] => Ok(ClientMsg::Clotting(
            fighter(body)?,
            pm.parse().ok().filter(|v| (500..=2000).contains(v)).ok_or("a clotting line is `clotting <body> <500..=2000>`")?,
        )),
        ["pain", body, level] => Ok(ClientMsg::PainTo(
            fighter(body)?,
            level.parse().ok().filter(|v| (0..=100_000).contains(v)).ok_or("a pain line is `pain <body> <0..=100000>`")?,
        )),
        ["surge", body] => Ok(ClientMsg::Surge(fighter(body)?)),
        ["retch", body] => Ok(ClientMsg::Retch(fighter(body)?)),
        ["suffocate", body] => Ok(ClientMsg::Suffocate(fighter(body)?)),
        // (grappling, slice 1)
        ["grab", body, hand, target, part] => Ok(ClientMsg::Grab(
            fighter(body)?,
            parse_hand(hand)?,
            target.parse().map_err(|_| format!("{target:?} is not a body id"))?,
            part.parse().ok().filter(|p: &crate::schema::PartIx| crate::anatomy::origins()[usize::from(*p)].is_some()).ok_or("there is no such part")?,
        )),
        ["letgo", body, hand] => Ok(ClientMsg::LetGo(fighter(body)?, parse_hand(hand)?)),
        // (beasts, slice 4)
        ["latch", body, target, part] => Ok(ClientMsg::Latch(
            fighter(body)?,
            target.parse().map_err(|_| format!("{target:?} is not a body id"))?,
            part.parse().ok().filter(|p: &crate::schema::PartIx| crate::anatomy::origins()[usize::from(*p)].is_some()).ok_or("there is no such part")?,
        )),
        ["unlatch", body] => Ok(ClientMsg::Unlatch(fighter(body)?)),
        ["latch" | "unlatch", ..] => Err("a latch line is `latch <body> <target> <part>` or `unlatch <body>`".into()),
        ["struggle", body] => Ok(ClientMsg::Struggle(fighter(body)?)),
        ["wrestle", body, hand, throw, x, z] => Ok(ClientMsg::Wrestle(
            fighter(body)?,
            parse_hand(hand)?,
            match *throw {
                "0" => false,
                "1" => true,
                _ => return Err("a wrestle line is `wrestle <body> <hand> <0|1> <x> <z>`".into()),
            },
            [x.parse().map_err(|_| "a wrestle line is `wrestle <body> <hand> <0|1> <x> <z>`")?, z.parse().map_err(|_| "a wrestle line is `wrestle <body> <hand> <0|1> <x> <z>`")?],
        )),
        ["grab" | "letgo" | "struggle" | "wrestle", ..] => Err("a grab line is `grab <body> <hand> <target> <part>`, `letgo <body> <hand>` or `struggle <body>`".into()),
        // (solid bodies, slice 4) `poise <body> <0..=1000> <0..=15>`
        ["poise", body, grip, flags] => {
            const USAGE: &str = "a poise line is `poise <body> <0..=1000> <0..=15>`";
            let grip_pm = grip.parse::<i64>().ok().filter(|g| (0..=1000).contains(g)).ok_or(USAGE)?;
            let flags = flags.parse::<u8>().ok().filter(|f| *f <= 15).ok_or(USAGE)?;
            Ok(ClientMsg::Poise(fighter(body)?, crate::push::Poise { grip_pm, flags }))
        }
        // (hazards, slice 2) `wet <body> <x> <y> <z> <0|1>`; `sluice <0|1>`
        ["wet", body, x, y, z, under] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a wet line is `wet <body> <x> <y> <z> <0|1>` (mm)".to_string());
            let under = match *under {
                "0" => false,
                "1" => true,
                _ => return Err("a wet line ends 0 (breathing) or 1 (drowning)".into()),
            };
            Ok(ClientMsg::Wet(fighter(body)?, [n(x)?, n(y)?, n(z)?], under))
        }
        // (hazards, slice 3) `heat <body> <x> <y> <z> <flags>` (1 lying, 2
        // out of wind, 4 rolling: bodies slice 2); `light
        // <body> <hand>`; `kindle <block>`
        ["heat", body, x, y, z, flags] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a heat line is `heat <body> <x> <y> <z> <flags>` (mm)".to_string());
            let flags = flags.parse::<u8>().ok().filter(|f| *f <= 7).ok_or("a heat line's flags are 0..=7")?;
            Ok(ClientMsg::Heat(fighter(body)?, [n(x)?, n(y)?, n(z)?], flags))
        }
        ["light", body, hand] => {
            let hand = match *hand {
                "0" => 0,
                "1" => 1,
                _ => return Err("a light line is `light <body> <0|1>`".into()),
            };
            Ok(ClientMsg::Light(fighter(body)?, hand))
        }
        ["kindle", block] => Ok(ClientMsg::Kindle(block.parse().map_err(|_| "a kindle line is `kindle <block>`")?)),
        // (hazards, slice 4) `use <body> <thing>`; `plate <body> <x> <y>
        // <z>`; `caught <body> <mech> <block> <what> <pose>`
        ["use", body, thing] => Ok(ClientMsg::Use(fighter(body)?, thing.parse().map_err(|_| "a use line is `use <body> <thing>`")?)),
        ["plate", body, x, y, z] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a plate line is `plate <body> <x> <y> <z>` (mm)".to_string());
            Ok(ClientMsg::Plate(fighter(body)?, [n(x)?, n(y)?, n(z)?]))
        }
        ["caught", ..] => parse_caught(line),
        // (weather, slice 1) `pour <x> <y> <z> <litres>`; `grid-sync`
        ["pour", x, y, z, l] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a pour line is `pour <x> <y> <z> <litres>` (mm)".to_string());
            Ok(ClientMsg::Pour([n(x)?, n(y)?, n(z)?], i64::from(n(l)?), 0))
        }
        // (weather, slice 7) `pour <x> <y> <z> <litres> <kind>`: 0 water, 1
        // blood, 2 ooze, 3 vomit, 4 oil; 255 lights the oil there
        ["pour", x, y, z, l, kind] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a pour line is `pour <x> <y> <z> <litres> <kind>` (mm)".to_string());
            let kind = kind.parse::<u8>().ok().filter(|k| *k <= 4 || *k == 255).ok_or("a liquid's kind is 0 to 4, or 255")?;
            Ok(ClientMsg::Pour([n(x)?, n(y)?, n(z)?], i64::from(n(l)?), kind))
        }
        ["grid-sync"] => Ok(ClientMsg::GridSync),
        // (weather, slice 9) `weather draw | free | hour <cm> | set <kind>
        // <pm> <wind pm>`
        ["weather", "draw"] => Ok(ClientMsg::Weather(crate::weather::Aid::Draw)),
        ["weather", "free"] => Ok(ClientMsg::Weather(crate::weather::Aid::Free)),
        ["weather", "hour", cm] => Ok(ClientMsg::Weather(crate::weather::Aid::Hour(
            cm.parse().ok().filter(|v| *v <= 2400).ok_or("a weather hour line is `weather hour <0..=2400>`")?,
        ))),
        ["weather", "set", kind, pm, wind] => {
            let bad = "a weather set line is `weather set <0..=4> <0..=1000> <0..=1000>`";
            let n = |w: &str| w.parse::<u16>().ok().filter(|v| *v <= 1000).ok_or(bad);
            let kind = kind.parse::<u8>().ok().filter(|v| *v <= 4).ok_or(bad)?;
            Ok(ClientMsg::Weather(crate::weather::Aid::Set(kind, n(pm)?, n(wind)?)))
        }
        // (weather, slice 3) `snow <0..=1000>`, `snowfill <mm>`, `snowpress
        // <x> <y> <z> <dx> <dz> <hl> <hw>`, `snowdig <x> <y> <z> <r> <dx>
        // <dz> <pm>`
        ["snow", pm] => Ok(ClientMsg::Snow(pm.parse().ok().filter(|v| *v <= 1000).ok_or("a snow line is `snow <0..=1000>`")?)),
        ["snowfill", mm] => Ok(ClientMsg::SnowFill(mm.parse().map_err(|_| "a snowfill line is `snowfill <mm>`")?)),
        ["snowpress", x, y, z, dx, dz, hl, hw] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a snowpress line is `snowpress <x> <y> <z> <dx> <dz> <hl> <hw>`".to_string());
            Ok(ClientMsg::SnowPress([n(x)?, n(y)?, n(z)?], [n(dx)?, n(dz)?], n(hl)?, n(hw)?))
        }
        ["snowdig", x, y, z, r, dx, dz, pm] => {
            let n = |w: &str| w.parse::<i32>().map_err(|_| "a snowdig line is `snowdig <x> <y> <z> <r> <dx> <dz> <pm>`".to_string());
            Ok(ClientMsg::SnowDig([n(x)?, n(y)?, n(z)?], n(r)?, [n(dx)?, n(dz)?], n(pm)?))
        }
        // (weather, slice 4) `gale <0..=1000> <0..360> <0..=1000>`
        ["gale", pm, dir, gust] => {
            let bad = "a gale line is `gale <0..=1000> <0..360> <0..=1000>`";
            Ok(ClientMsg::Gale(
                pm.parse().ok().filter(|v| *v <= 1000).ok_or(bad)?,
                dir.parse().ok().filter(|v| *v < 360).ok_or(bad)?,
                gust.parse().ok().filter(|v| *v <= 1000).ok_or(bad)?,
            ))
        }
        // (weather, slice 5) `fog <0..=1000>`
        ["fog", pm] => Ok(ClientMsg::Fog(pm.parse().ok().filter(|v| *v <= 1000).ok_or("a fog line is `fog <0..=1000>`")?)),
        // (weather, slice 2) `rain <0..=1000>`
        ["rain", pm] => Ok(ClientMsg::Rain(pm.parse().ok().filter(|v| *v <= 1000).ok_or("a rain line is `rain <0..=1000>`")?)),
        ["sluice", "0"] => Ok(ClientMsg::Sluice(false)),
        ["sluice", "1"] => Ok(ClientMsg::Sluice(true)),
        ["grit", body, pm] => Ok(ClientMsg::Grit(
            fighter(body)?,
            pm.parse().ok().filter(|v| (500..=3000).contains(v)).ok_or("a grit line is `grit <body> <500..=3000>`")?,
        )),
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

    #[test]
    fn compact_quivers_split_at_every_gap_and_flight() {
        use crate::schema::Place;
        let round = |id, bow, slot| (id, Place::Quiver { bow, slot });
        let rows = [
            round(10, 3, 0), round(11, 3, 1), round(13, 3, 2), round(14, 3, 5),
            round(15, 4, 6), (16, Place::Flying { by: 7 }), round(17, 4, 7),
            round(u32::MAX - 1, 5, 254), round(u32::MAX, 5, 255),
        ];
        let mut text = String::new();
        append_arrows(&mut text, &rows, true);
        assert_eq!(text, "arrows\n6 10 3 0 2\n0 13 3 2\n0 14 3 5\n0 15 4 6\n1 16 7\n0 17 4 7\n6 4294967294 5 254 2\n");
        assert!(arrows(&rows).starts_with("arrows\n0 10 3 0\n0 11 3 1\n"));
        let full = |block: String| clash_bots::net::decode_text(&format!("floor\n{block}"));
        let Some(clash_bots::net::Msg::Floor(old)) = full(arrows(&rows)) else { panic!() };
        let Some(clash_bots::net::Msg::Floor(new)) = full(text) else { panic!() };
        assert_eq!(new, old);
    }

    /// Creatures, slice 2: the kind pin per body, and the old undead
    /// switch as the kind.
    #[test]
    fn the_kind_and_undead_lines() {
        assert_eq!(parse("kind 2 2"), Ok(ClientMsg::Kind(CLONE, 2)));
        assert_eq!(parse("look 1 70000"), Ok(ClientMsg::Look(PLAYER, 70000)));
        assert_eq!(parse("outfit 1 legionary"), Ok(ClientMsg::Outfit(PLAYER, "legionary".into())));
        assert!(parse("outfit 1 tuxedo").is_err());
        assert!(parse("look 1 -1").is_err());
        assert_eq!(parse("kind 1 0"), Ok(ClientMsg::Kind(PLAYER, 0)));
        assert_eq!(parse("kind 1 1"), Ok(ClientMsg::Kind(PLAYER, 1)));
        assert!(parse("kind 17 2").is_err());
        // (slice 3: the skeleton has a row; slice 4: the automaton)
        assert_eq!(parse("kind 2 3"), Ok(ClientMsg::Kind(CLONE, 3)));
        assert_eq!(parse("kind 2 4"), Ok(ClientMsg::Kind(CLONE, 4)));
        assert_eq!(parse("kind 2 5"), Ok(ClientMsg::Kind(CLONE, crate::creature::DOG)));
        assert_eq!(parse("kind 2 6"), Ok(ClientMsg::Kind(CLONE, crate::creature::DEER)));
        assert!(parse("kind 2 255").is_err(), "no row for this kind");
        assert!(parse("kind 2 x").is_err());
        assert_eq!(parse("undead 2 1"), Ok(ClientMsg::Undead(CLONE, true)));
    }

    /// Items as matter, slice 1: frame 5's layout, the `floor` frame and the
    /// `items` request.
    #[test]
    fn item_voxels_layout() {
        let v = ItemVoxel {
            x: -1,
            y: -300,
            z: 2,
            material: 2,
            purpose: 1,
            zone: crate::items::NO_ZONE,
            state: 0,
            mark: 4,
            rgb: [1, 2, 3],
            matter: vec![],
            part: 9,
        };
        let b = item_voxels(7, &[v.clone(), v.clone()]);
        let keyed = armour_snapshot(7, u64::MAX, &[0, 514], &[v.clone(), v.clone()]);
        assert_eq!(keyed[0], 136);
        assert_eq!(&keyed[1..9], &b[1..9]);
        assert_eq!(&keyed[9..17], &u64::MAX.to_le_bytes());
        assert_eq!(&keyed[17..47], &b[9..24].iter().flat_map(|x| [*x, *x]).collect::<Vec<_>>());
        assert_eq!(&keyed[47..], &[0, 1, 0, 2]);
        let delta = armour_patch(7, 42, 43, &[(0, None), (514, Some(v))].into());
        assert_eq!(delta[0], 9);
        assert_eq!(&delta[1..9], &b[1..9]);
        assert_eq!(&delta[9..17], &42u64.to_le_bytes());
        assert_eq!(&delta[17..25], &43u64.to_le_bytes());
        assert_eq!(&delta[25..31], &[0, 0, 0, 2, 2, 1]);
        assert_eq!(&delta[31..], &b[9..24]);
        assert_eq!(b.len(), 9 + 2 * ITEM_RECORD);
        assert_eq!(b[0], 5);
        assert_eq!(&b[1..5], &7u32.to_le_bytes());
        assert_eq!(&b[5..9], &2u32.to_le_bytes());
        assert_eq!(&b[9..24], &[0xff, 0xff, 0xd4, 0xfe, 2, 0, 2, 1, 255, 0, 4, 1, 2, 3, 9]);
        assert_eq!(item_voxels(9, &[]), vec![5, 9, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(floor(&[(1000, 3), (1002, 40)]), "floor\n1000 3\n1002 40\n");
        assert_eq!(floor(&[]), "floor\n");
        assert_eq!(parse("items"), Ok(ClientMsg::Items));
        assert_eq!(parse("lab lab-falchion 1 1"), Ok(ClientMsg::Lab("lab-falchion".into(), PLAYER, 1)));
        assert!(parse("lab lab-falchion 17 1").is_err());
        assert_eq!(parse("obsidian 1 0"), Ok(ClientMsg::Obsidian(PLAYER, 0)));
        assert_eq!(parse("obsidian 2 1"), Ok(ClientMsg::Obsidian(CLONE, 1)));
        assert!(parse("obsidian 17 1").is_err());
        assert!(parse("obsidian 1 2").is_err());
        assert_eq!(parse("suit 1 3"), Ok(ClientMsg::Suit(PLAYER, 3)));
        assert_eq!(parse("suit 2 0"), Ok(ClientMsg::Suit(CLONE, 0)));
        assert!(parse("suit 2 5").is_err());
        assert!(parse("suit 17 1").is_err());
        assert_eq!(armour(&[(1, 50, 2, 4)]), "armour\n1 50 2 4\n");
        // (the armour stand, 6d)
        assert_eq!(parse("don 1 3 0"), Ok(ClientMsg::Don(PLAYER, 3, 0)));
        assert_eq!(parse("don 2 1 15"), Ok(ClientMsg::Don(CLONE, 1, 15)));
        assert!(parse("don 1 0 0").is_err());
        assert!(parse("don 1 5 0").is_err());
        assert!(parse("don 1 3 16").is_err());
        assert!(parse("don 17 3 0").is_err());
        assert_eq!(stand(&[(2, 1 << 20, 4, 15)]), "stand\n2 1048576 4 15\n");
        assert_eq!(
            parse("stone 2 1 heavy-2h 1000 300 9000 3"),
            Ok(ClientMsg::Stone(crate::stone::Meeting {
                body: CLONE,
                hand: 1,
                attack: Some("heavy-2h".into()),
                along_pm: 1000,
                axis_cos_pm: 300,
                speed_mm_s: 9000,
                surface: 3,
                block: None,
            }))
        );
        assert!(matches!(parse("stone 1 0 - 0 0 0 0"), Ok(ClientMsg::Stone(m)) if m.attack.is_none()));
        assert!(parse("stone 1 0 - 1001 0 0 0").is_err());
        assert!(parse("stone 1 0 - 0 0 0 6").is_err());
        // (the arena, slice 4: an underside, and the block met)
        assert!(matches!(parse("stone 1 0 - 0 0 0 5 61000"), Ok(ClientMsg::Stone(m)) if m.surface == 5 && m.block == Some(61000)));
        assert!(parse("stone 1 0 - 0 0 0 5 x").is_err());
        assert!(parse("stone 1 0 - 0 0 0 5 1 2").is_err());
        assert_eq!(parse("meets 40 61000 3 point"), Ok(ClientMsg::Meets(40, 61000, 3, "point".into())));
        assert!(parse("meets 40 61000 6 point").is_err());
        assert!(parse("meets 40 61000 3 flat").is_err());
        assert!(parse("stone 17 0 - 0 0 0 0").is_err());
        assert!(parse("stone 1 0 -").is_err());
    }

    /// Stage 3D-3: the rack had eight places, the last the kite shield's.
    /// Stage 3D-3b: nine, the last the buckler's. Stage 3E-5: eighteen,
    /// the clone's rack after the player's. The second row: thirty-six,
    /// each rack's second row after the first rows.
    #[test]
    fn the_rack_frame_has_thirty_six_lines() {
        // (the bow, ranged slice 1: and the two bows' places, 36 and 37;
        // hazards, slice 3: the torches' and the oil pots', 38..47;
        // weapons, batch 2: the third row's, 48..57; firearms,
        // slice 1: the guns', 58 and 59; slice 3: 60..63)
        assert_eq!(RACK_PLACES, 80);
        let mut places: [Option<(ItemId, String)>; RACK_PLACES as usize] =
            std::array::from_fn(|_| None);
        places[6] = Some((8, "round-shield".into()));
        places[7] = Some((9, "kite-shield".into()));
        *places.get_mut(8).expect("a ninth place") = Some((10, "buckler".into()));
        places[17] = Some((19, "buckler".into()));
        places[35] = Some((37, "axe".into()));
        places[37] = Some((crate::shot::FIRST + 1, "bow".into()));
        let text = rack(&places);
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 1 + 80, "{text:?}");
        assert_eq!(lines[0], "rack");
        assert_eq!(lines[7], "6 8 round-shield");
        assert_eq!(lines[8], "7 9 kite-shield");
        assert_eq!(lines[9], "8 10 buckler");
        assert_eq!(lines[10], "9 - -");
        assert_eq!(lines[18], "17 19 buckler");
        assert_eq!(lines[19], "18 - -");
        assert_eq!(lines[36], "35 37 axe");
        assert_eq!(lines[37], "36 - -");
        assert_eq!(lines[38], format!("37 {} bow", crate::shot::FIRST + 1));
        assert_eq!(*lines.last().unwrap(), "79 - -");
    }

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
            pieces: vec![],
            clash: None,
            reached: vec![],
            shoves: vec![],
            turned_pm: -1,
            glanced: vec![],
        };
        assert_eq!(struck(&s), "struck\n77 12 3 -1 150 140 0");
        let s = Struck {
            pieces: vec![1000, 1003],
            ..s
        };
        assert_eq!(struck(&s), "struck\n77 12 3 -1 150 140 2 1000 1003");
        // (bodies, slice 1) the parts reached, as body and part pairs
        let s = Struck { reached: vec![(2, 0), (1000, 7)], ..s };
        assert_eq!(struck(&s), "struck\n77 12 3 -1 150 140 2 1000 1003 w 2 2 0 1000 7");
        // (blades turned by armour, shown) the turn's time, and who saw it
        let g = crate::strike::Glanced { body: 2, part: 4, cell: [3, -7, 1], point: false };
        let s = Struck { turned_pm: 420, glanced: vec![g], ..s };
        assert_eq!(struck(&s), "struck\n77 12 3 -1 150 140 2 1000 1003 w 2 2 0 1000 7 t 420");
        assert_eq!(glanced(5, &s).as_deref(), Some("glanced\n5 2 4 3 -7 1 e 150\n"));
        // (solid bodies, slice 2) shoves go in a frame of their own
        assert_eq!(shoves(&[(2, [700, -35], false), (3, [0, 12], true)]), "shove\n2 700 -35 0\n3 0 12 1\n");
        assert_eq!(
            caps(&[(1, 65535, 255, 1000, 0, 0), (2, 65503, 254, 1000, 0, 0)]),
            "caps\n1 65535 255 1000 0 0\n2 65503 254 1000 0 0\n"
        );
        assert_eq!(arms("{\"weapons\":{}}"), "arms\n{\"weapons\":{}}");
    }

    /// A `strike` line: `head` (through the span), `n`, the samples, then
    /// `targets` as already written words.
    fn line(head: &str, n: &str, samples: &[[i64; 6]], targets: &str) -> String {
        let mut words = vec![head.to_string(), n.to_string()];
        for s in samples {
            words.extend(s.iter().map(i64::to_string));
        }
        words.push(targets.to_string());
        words.join(" ")
    }

    const HEAD: &str = "strike 1 broadsword heavy backhand 2500 750 400";

    fn pose_ints() -> Vec<i64> {
        let mut v = vec![0i64; POSE_INTS];
        (v[0], v[1], v[2], v[3], v[4], v[5], v[6]) = (100, 0, -1500, 700, -40, 300, -200);
        v[7 + 12] = 4500;
        v
    }

    fn words(ints: &[i64]) -> String {
        ints.iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// One posed target, body 2.
    fn clone_target() -> String {
        format!("1 2 A {}", words(&pose_ints()))
    }

    fn two() -> Vec<[i64; 6]> {
        vec![[1, 2, 3, 4, 5, 6], [-10, 1200, -300, 800, 1250, -310]]
    }

    fn the_pose() -> Pose {
        let mut pose = Pose::rest([100, 0, -1500], 700);
        (pose.lift_mm, pose.pitch_mrad, pose.roll_mrad) = (-40, 300, -200);
        pose.angles_cdeg[12] = 4500;
        pose
    }

    /// The flail, slice 3: an `fstrike` or `flive` line is a strike line
    /// with the chain's point count after the sample count and the head's
    /// centre and the chain's points after each sample's haft: read as that
    /// strike line and the claim beside it; a line that does not add up is
    /// refused; its reply is `flailed`.
    #[test]
    fn parses_a_flail_line_as_a_strike_and_its_chain() {
        let strike = line("strike 1 flail flail blunt 0 0 16", "2", &two(), &clone_target());
        // two samples, a chain of 3 points (2 links)
        let extra: [[i64; 12]; 2] = [
            [0, -400, 0, 0, 450, 0, 0, 250, 0, 0, 50, 0],
            [300, 450, 0, 0, 450, 0, 150, 450, 0, 300, 450, 40],
        ];
        let mut words = vec!["fstrike 1 flail flail blunt 0 0 16".to_string(), "2".into(), "3".into()];
        for (s, e) in two().iter().zip(&extra) {
            words.extend(s.iter().chain(e).map(i64::to_string));
        }
        words.push(clone_target());
        let fstrike = words.join(" ");
        let (Ok(ClientMsg::Strike(a, wa)), Ok(ClientMsg::Flail(b, wb, claim))) = (parse(&strike), parse(&fstrike)) else {
            panic!("{fstrike}");
        };
        assert_eq!((a, wa), (b, wb));
        assert_eq!(claim.heads, vec![[0.0, -400.0, 0.0], [300.0, 450.0, 0.0]]);
        assert_eq!(claim.chains[0], vec![[0.0, 450.0, 0.0], [0.0, 250.0, 0.0], [0.0, 50.0, 0.0]]);
        assert_eq!(claim.chains[1][2], [300.0, 450.0, 40.0]);
        // `flive` the same
        let flive = format!("flive{}", &fstrike["fstrike".len()..]);
        assert!(matches!(parse(&flive), Ok(ClientMsg::Flail(..))));
        // a chain of one point, or a sample short of its chain, refused
        let one = fstrike.replacen(" 2 3 ", " 2 1 ", 1);
        assert!(parse(&one).is_err());
        let short = fstrike.replacen(" 300 450 40 ", " 300 450 ", 1);
        assert!(parse(&short).is_err(), "{short}");
        let s = Struck {
            id: 7,
            removed: 3,
            crushed: 1,
            stopped_pm: -1,
            momentum: 207_000,
            absorbed: 20_000,
            pieces: vec![40],
            clash: None,
            reached: vec![],
            shoves: vec![],
            turned_pm: -1,
            glanced: vec![],
        };
        assert_eq!(flailed(&s), "flailed\n7 3 1 -1 207000 20000 1 40");
    }

    /// The force model, slice 1: a `live` line is the strike line's words
    /// under its own word, parsed as a strike's and kept apart from one;
    /// its reply is `lived`, the `struck` figures under that word.
    #[test]
    fn parses_a_live_line_apart_from_a_strike() {
        let strike = line(HEAD, "2", &two(), &clone_target());
        let live = format!("live{}", &strike["strike".len()..]);
        let (Ok(ClientMsg::Strike(a, wa)), Ok(ClientMsg::Live(b, wb))) = (parse(&strike), parse(&live)) else {
            panic!("{live}");
        };
        assert_eq!((a, wa), (b, wb));
        let s = Struck {
            id: 7,
            removed: 3,
            crushed: 1,
            stopped_pm: -1,
            momentum: 207_000,
            absorbed: 20_000,
            pieces: vec![40],
            clash: None,
            reached: vec![],
            shoves: vec![],
            turned_pm: -1,
            glanced: vec![],
        };
        assert_eq!(lived(&s), "lived\n7 3 1 -1 207000 20000 1 40");
        assert_eq!(struck(&s), "struck\n7 3 1 -1 207000 20000 1 40");
    }

    // The finishing blows (thrown crouched, the page's Attack.variant): their
    // variants are names like any other, the path the page's own (a heel's
    // for the stomp), so the server judges them as every strike.
    #[test]
    fn parses_the_finishing_blows() {
        for (weapon, attack, variant) in [
            ("dagger", "light", "crouch-plunge"),
            ("spear", "heavy", "crouch-plunge"),
            ("round-shield", "heavy", "rim-down"),
            ("gloves", "light", "stomp"),
            ("fist", "heavy", "stomp"),
        ] {
            let named = format!("{weapon} {attack} {variant}");
            let head = HEAD.replacen("broadsword heavy backhand", &named, 1);
            assert_ne!(head, HEAD);
            let msg = parse(&line(&head, "2", &two(), &clone_target())).unwrap();
            let ClientMsg::Strike(req, _) = msg else {
                panic!("{variant}: {msg:?}")
            };
            let got = (req.weapon.as_str(), req.attack.as_str(), req.variant.as_str());
            assert_eq!(got, (weapon, attack, variant));
        }
    }

    #[test]
    fn parses_a_strike_line() {
        let msg = parse(&line(HEAD, "2", &two(), &clone_target())).unwrap();
        let ClientMsg::Strike(req, _) = msg else {
            panic!("{msg:?}")
        };
        let want = Request {
            attacker: 1,
            weapon: "broadsword".into(),
            attack: "heavy".into(),
            variant: "backhand".into(),
            speed_mm_s: 2500,
            charge_pm: 750,
            span_ms: 400,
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
            targets: vec![Target {
                body: 2,
                at: Placement::Posed(the_pose()),
            }],
            weapons: vec![],
            hand: None,
        };
        assert_eq!(*req, want);
        // extra whitespace is fine, and so is the most samples
        let spaced = line(HEAD, "2", &two(), &clone_target()).replace(' ', "  \t");
        assert!(matches!(parse(&spaced), Ok(ClientMsg::Strike(_, _))));
        let most = vec![[0; 6]; MAX_SAMPLES];
        let ClientMsg::Strike(req, _) = parse(&line(HEAD, "64", &most, &clone_target())).unwrap()
        else {
            panic!()
        };
        assert_eq!(req.path.len(), MAX_SAMPLES);
        assert_eq!(parse("reset"), Ok(ClientMsg::Reset));
        // (stats and builds, slice 2)
        assert_eq!(parse("life"), Ok(ClientMsg::Life));
        assert_eq!(parse("report"), Ok(ClientMsg::Report));
        assert_eq!(parse("lineup"), Ok(ClientMsg::Lineup));
        assert_eq!(parse("choose pudgy"), Ok(ClientMsg::Choose("pudgy".into(), 0)));
        assert!(parse("choose").is_err());
        // (creatures 1a: the woman)
        assert_eq!(parse("choose pudgy female"), Ok(ClientMsg::Choose("pudgy".into(), 1)));
        assert!(parse("choose pudgy male").is_err());
        assert!(parse("choose pudgy female 2").is_err());
        assert_eq!(parse("figures 2 1200 7200 500 800 950"), Ok(ClientMsg::Figures(CLONE, [1200, 7200, 500, 800, 950])));
        assert!(parse("figures 17 1 1 1 1 1").is_err());
        assert!(parse("figures 1 x 1 1 1 1").is_err());
        // (slice 3)
        assert_eq!(parse("grow 1 250 0 3000 1"), Ok(ClientMsg::Grow(PLAYER, [250, 0, 3000, 1])));
        assert!(parse("grow 1 -5 0 0 0").is_err());
        assert!(parse("grow 17 0 0 0 0").is_err());
        let l = lineup_names();
        assert!(l.starts_with("lineup\n0 default 1000 1000 1000 1000 1000 76705\n"), "{l}");
        // (creatures 1a: the six men, then the six women)
        assert_eq!(l.lines().count(), 13);
        assert!(l.lines().nth(7).unwrap().starts_with("6 default 1000 1000 1000 1000 1000 "), "{l}");
        assert!(l.lines().nth(7).unwrap().ends_with(" female"), "{l}");
        let b = lineup(4, &crate::voxels::fills_for(&crate::build::named("herculean").unwrap()));
        assert_eq!((b[0], b.len()), (4, 9 + VOXEL_RECORD * 16900));
    }

    /// Stage 3E: `spawn <x> <z> <yaw>` and the dead clone's pose.
    #[test]
    fn a_spawn_line_names_the_place_and_the_corpse() {
        let mut pose = Pose::rest([1500, 200, -300], 700);
        pose.pitch_mrad = -1500;
        let words: Vec<String> = pose.ints().iter().map(i32::to_string).collect();
        let line = format!("spawn 0 -4000 3142 {}", words.join(" "));
        let Ok(ClientMsg::Spawn(s)) = parse(&line) else {
            panic!("{:?}", parse(&line))
        };
        assert_eq!((s.at_mm, s.yaw_mrad, s.corpse), ([0, -4000], 3142, pose));
        assert!(parse("spawn 0 0 0").is_err());
        assert!(parse(&format!("{line} 1")).is_err());
        assert!(parse(&line.replace("spawn 0", "spawn x")).is_err());
    }

    /// k targets after the path: articulated ones by pose (`A`), pieces by
    /// their transform (`R`), in the order sent.
    #[test]
    fn a_strike_names_several_bodies() {
        let targets = format!(
            "3 2 A {} 1000 R 500 600 -700 0 0 0 10000 1001 R -5 0 5 7071 0 0 7071",
            words(&pose_ints())
        );
        let ClientMsg::Strike(req, _) = parse(&line(HEAD, "2", &two(), &targets)).unwrap() else {
            panic!()
        };
        assert_eq!(
            req.targets,
            vec![
                Target {
                    body: 2,
                    at: Placement::Posed(the_pose())
                },
                Target {
                    body: 1000,
                    at: Placement::Rigid([500, 600, -700, 0, 0, 0, 10000])
                },
                Target {
                    body: 1001,
                    at: Placement::Rigid([-5, 0, 5, 7071, 0, 0, 7071])
                },
            ]
        );
        // the most: eight posed bodies and the most samples
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} A {}", words(&pose_ints())))
            .collect();
        let most = line(
            HEAD,
            "64",
            &vec![[-99999; 6]; MAX_SAMPLES],
            &format!("8 {}", eight.join(" ")),
        );
        assert!(most.len() <= MAX_STRIKE_BYTES);
        let ClientMsg::Strike(req, _) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(req.targets.len(), MAX_TARGETS);
    }

    /// The weapons tail: `w <m>` and m entries, carried (`C`) or swinging
    /// (`S <attack> <charge_pm>`), in the order sent.
    #[test]
    fn parses_a_strike_tail() {
        let targets = format!("2 2 A {} 3 A {}", words(&pose_ints()), words(&pose_ints()));
        let tailed = format!(
            "{} w 2 2 S heavy-2h 750 3 C",
            line(HEAD, "2", &two(), &targets)
        );
        let ClientMsg::Strike(req, _) = parse(&tailed).unwrap() else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![
                (
                    2,
                    WeaponState::Swinging {
                        attack: "heavy-2h".into(),
                        charge_pm: 750
                    }
                ),
                (3, WeaponState::Carried),
            ]
        );
        // the charge is read as sent (apply clamps it); `w 0` is no tail
        let ok = |tail: &str| {
            parse(&format!(
                "{} {tail}",
                line(HEAD, "2", &two(), &clone_target())
            ))
        };
        let Ok(ClientMsg::Strike(req, _)) = ok("w 1 2 S light -5") else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![(
                2,
                WeaponState::Swinging {
                    attack: "light".into(),
                    charge_pm: -5
                }
            )]
        );
        let Ok(ClientMsg::Strike(req, _)) = ok("w 0") else {
            panic!()
        };
        assert_eq!(req.weapons, vec![]);
        // the most: eight posed bodies, the most samples, eight swinging
        // weapons with the longest names
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} A {}", words(&pose_ints())))
            .collect();
        let swings: Vec<String> = (2..10)
            .map(|b| format!("{b} S {} -2147483648", "a".repeat(MAX_NAME)))
            .collect();
        let most = format!(
            "{} w 8 {}",
            line(
                HEAD,
                "64",
                &vec![[-99999; 6]; MAX_SAMPLES],
                &format!("8 {}", eight.join(" "))
            ),
            swings.join(" ")
        );
        assert!(most.len() <= MAX_STRIKE_BYTES);
        let ClientMsg::Strike(req, _) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(req.weapons.len(), MAX_TARGETS);
        // malformed tails are refused
        for bad in [
            "w",
            "w 1",
            "w 2 2 C",
            "w 1 2 X",
            "w 1 2 S light",
            "w 1 2 S li/ght 0",
            "w 1 2 S light full",
            "w 1 x C",
            "w 9 2 C 3 C 4 C 5 C 6 C 7 C 8 C 9 C 10 C",
            "w -1",
            "w 1 2 C 9",
            "x 1 2 C",
        ] {
            let err = ok(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
    }

    /// A line with no tail parses exactly as before: every weapon carried.
    #[test]
    fn a_line_without_a_tail_parses_as_before() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(req, _) = parse(&plain).unwrap() else {
            panic!()
        };
        assert_eq!(req.weapons, vec![]);
        let ClientMsg::Strike(empty, _) = parse(&format!("{plain} w 0")).unwrap() else {
            panic!()
        };
        assert_eq!(req, empty);
    }

    #[test]
    fn writes_a_clash_frame() {
        use crate::clash::Outcome;
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Through { left_pm: 640 },
            at_pm: 412,
            left_pm: 640,
            dir: [0, -6, 1000],
            guard: None,
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(clash(&c), "clash\n1 2 T 412 640 0 -6 1000");
        let c = Clash {
            attacker: 2,
            defender: 1,
            outcome: Outcome::Stopped,
            left_pm: 0,
            ..c
        };
        assert_eq!(clash(&c), "clash\n2 1 S 412 0 0 -6 1000");
        let c = Clash {
            outcome: Outcome::Both,
            ..c
        };
        assert_eq!(clash(&c), "clash\n2 1 B 412 0 0 -6 1000");
    }

    /// A guarding struck weapon: the frame gains ` g <push_mm> <open_ms>
    /// <taken>` (stage 3C added what the guard took).
    #[test]
    fn writes_a_clash_frame_with_a_guard() {
        use crate::clash::{GuardHit, Outcome};
        let c = Clash {
            attacker: 2,
            defender: 1,
            outcome: Outcome::Stopped,
            at_pm: 412,
            left_pm: 0,
            dir: [0, -6, 1000],
            guard: Some(GuardHit {
                push_mm: 22,
                open_ms: 0,
                taken: 88,
            }),
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(clash(&c), "clash\n2 1 S 412 0 0 -6 1000 g 22 0 88");
        let c = Clash {
            outcome: Outcome::Through { left_pm: 310 },
            left_pm: 310,
            guard: Some(GuardHit {
                push_mm: 250,
                open_ms: 500,
                taken: 1284,
            }),
            ..c
        };
        assert_eq!(clash(&c), "clash\n2 1 T 412 310 0 -6 1000 g 250 500 1284");
    }

    /// A parried blow: the guard's tail with nothing in it, then ` p
    /// <back_mm> <open_ms>`.
    #[test]
    fn writes_a_clash_frame_with_a_parry() {
        use crate::clash::{GuardHit, Outcome, ParryHit};
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Stopped,
            at_pm: 400,
            left_pm: 0,
            dir: [-835, -533, -136],
            guard: Some(GuardHit {
                push_mm: 0,
                open_ms: 0,
                taken: 0,
            }),
            parry: Some(ParryHit {
                back_mm: 700,
                open_ms: 963,
            }),
            bite_ms: 0,
        };
        assert_eq!(
            clash(&c),
            "clash\n1 2 S 400 0 -835 -533 -136 g 0 0 0 p 700 963"
        );
    }

    /// Stage 3C: what a guard took off a blow is the guard tail's third
    /// number, whole units.
    #[test]
    fn writes_a_clash_frame_with_what_the_guard_took() {
        use crate::clash::{GuardHit, Outcome};
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Stopped,
            at_pm: 412,
            left_pm: 0,
            dir: [0, -6, 1000],
            guard: Some(GuardHit {
                push_mm: 13,
                open_ms: 1050,
                taken: 501,
            }),
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(clash(&c), "clash\n1 2 S 412 0 0 -6 1000 g 13 1050 501");
    }

    /// A parry says what the guard took too: ` g 0 0 <taken> p …`.
    #[test]
    fn a_parry_frame_says_what_the_guard_took() {
        use crate::clash::{GuardHit, Outcome, ParryHit};
        let c = Clash {
            attacker: 2,
            defender: 1,
            outcome: Outcome::Stopped,
            at_pm: 380,
            left_pm: 0,
            dir: [835, -533, 136],
            guard: Some(GuardHit {
                push_mm: 0,
                open_ms: 0,
                taken: 97,
            }),
            parry: Some(ParryHit {
                back_mm: 700,
                open_ms: 1460,
            }),
            bite_ms: 0,
        };
        assert_eq!(
            clash(&c),
            "clash\n2 1 S 380 0 835 -533 136 g 0 0 97 p 700 1460"
        );
    }

    /// Stage 3D-3: an edge held in a yielding face adds ` k <ms>` after
    /// the guard's and the parry's tails.
    #[test]
    fn a_bite_is_a_k_tail() {
        use crate::clash::{GuardHit, Outcome};
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Stopped,
            at_pm: 412,
            left_pm: 0,
            dir: [-613, -98, 784],
            guard: Some(GuardHit {
                push_mm: 61,
                open_ms: 0,
                taken: 208,
            }),
            parry: None,
            bite_ms: 240,
        };
        assert_eq!(
            clash(&c),
            "clash\n1 2 S 412 0 -613 -98 784 g 61 0 208 k 240"
        );
        let c = Clash {
            parry: Some(crate::clash::ParryHit {
                back_mm: 700,
                open_ms: 963,
            }),
            ..c
        };
        assert_eq!(
            clash(&c),
            "clash\n1 2 S 412 0 -613 -98 784 g 61 0 208 p 700 963 k 240"
        );
    }

    /// With no bite the frame is byte for byte as before.
    #[test]
    fn a_clash_without_a_bite_is_as_before() {
        use crate::clash::{GuardHit, Outcome, ParryHit};
        let plain = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Through { left_pm: 640 },
            at_pm: 412,
            left_pm: 640,
            dir: [0, -6, 1000],
            guard: None,
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(clash(&plain), "clash\n1 2 T 412 640 0 -6 1000");
        let guarded = Clash {
            outcome: Outcome::Stopped,
            left_pm: 0,
            guard: Some(GuardHit {
                push_mm: 13,
                open_ms: 1050,
                taken: 501,
            }),
            ..plain
        };
        assert_eq!(
            clash(&guarded),
            "clash\n1 2 S 412 0 0 -6 1000 g 13 1050 501"
        );
        let parried = Clash {
            dir: [-835, -533, -136],
            at_pm: 400,
            guard: Some(GuardHit {
                push_mm: 0,
                open_ms: 0,
                taken: 0,
            }),
            parry: Some(ParryHit {
                back_mm: 700,
                open_ms: 963,
            }),
            ..guarded
        };
        assert_eq!(
            clash(&parried),
            "clash\n1 2 S 400 0 -835 -533 -136 g 0 0 0 p 700 963"
        );
    }

    /// Stage 3C: each caps line ends with the body's lung share, per mille.
    #[test]
    fn writes_a_caps_frame_with_lung_shares() {
        assert_eq!(
            caps(&[(1, 65535, 255, 1000, 0, 0), (2, 65535, 255, 873, 96, 4096)]),
            "caps\n1 65535 255 1000 0 0\n2 65535 255 873 96 4096\n"
        );
        assert_eq!(caps(&[(2, 0, 64, 0, 0, 0)]), "caps\n2 0 64 0 0 0\n");
        assert_eq!(caps(&[]), "caps\n");
    }

    /// Two posed targets, bodies 2 and 3.
    fn two_targets() -> String {
        format!("2 2 A {} 3 A {}", words(&pose_ints()), words(&pose_ints()))
    }

    /// Stage 3C: the wind tail, `b <attacker> <m>` and m `<body> <wind>`.
    #[test]
    fn parses_a_strike_with_winds() {
        let plain = line(HEAD, "2", &two(), &two_targets());
        let ClientMsg::Strike(req, winds) = parse(&format!("{plain} b 250 2 3 0 2 1000")).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            winds,
            Winds {
                attacker_pm: 250,
                bodies: vec![(3, 0), (2, 1000)],
                enemy: None,
                edge: None,
            }
        );
        // the request is the line's without the tail
        let ClientMsg::Strike(bare, _) = parse(&plain).unwrap() else {
            panic!()
        };
        assert_eq!(req, bare);
        // no struck body named
        let ClientMsg::Strike(_, winds) = parse(&format!("{plain} b 0 0")).unwrap() else {
            panic!()
        };
        assert_eq!(
            winds,
            Winds {
                attacker_pm: 0,
                bodies: vec![],
                enemy: None,
                edge: None,
            }
        );
    }

    /// A line without the wind tail is every body at full wind, and the
    /// request is exactly the one it always was.
    #[test]
    fn a_strike_without_winds_is_full_wind() {
        for text in [
            line(HEAD, "2", &two(), &clone_target()),
            format!("{} w 1 2 C", line(HEAD, "2", &two(), &clone_target())),
        ] {
            let ClientMsg::Strike(_, winds) = parse(&text).unwrap() else {
                panic!()
            };
            assert_eq!(winds, Winds::full());
            assert_eq!(
                Winds::full(),
                Winds {
                    attacker_pm: 1000,
                    bodies: vec![],
                    enemy: None,
                    edge: None,
                }
            );
        }
    }

    /// Malformed wind tails are refused, as the weapons tail's are.
    #[test]
    fn rejects_malformed_wind_tails() {
        let plain = line(HEAD, "2", &two(), &two_targets());
        for (name, tail) in [
            ("a body not targeted", "b 500 1 4 300"),
            ("the attacker named", "b 500 1 1 300"),
            ("a repeat", "b 500 2 2 300 2 400"),
            ("1001", "b 500 1 2 1001"),
            ("an attacker at 1001", "b 1001 0"),
            ("-1", "b 500 1 2 -1"),
            ("an attacker at -1", "b -1 0"),
            ("a missing count", "b 500"),
            ("a bare b", "b"),
            ("more than the targets", "b 500 3 2 1 3 1 4 1"),
            ("fewer than counted", "b 500 2 2 300"),
            ("a word for a figure", "b 500 1 2 full"),
            ("words after", "b 500 1 2 300 9"),
            ("weapons after winds", "b 500 0 w 0"),
        ] {
            let err = parse(&format!("{plain} {tail}")).expect_err(name);
            assert!(err.len() < 200, "{name}: {err}");
        }
        // the figures at their limits are fine
        assert!(parse(&format!("{plain} b 0 2 2 0 3 1000")).is_ok());
    }

    /// The weapons tail and then the wind tail, both read; the longest
    /// such line fits the bounds.
    #[test]
    fn a_line_with_both_tails_parses() {
        let plain = line(HEAD, "2", &two(), &two_targets());
        let ClientMsg::Strike(req, winds) =
            parse(&format!("{plain} w 2 2 S heavy-2h 750 3 C b 120 1 3 480")).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![
                (
                    2,
                    WeaponState::Swinging {
                        attack: "heavy-2h".into(),
                        charge_pm: 750
                    }
                ),
                (3, WeaponState::Carried),
            ]
        );
        assert_eq!(
            winds,
            Winds {
                attacker_pm: 120,
                bodies: vec![(3, 480)],
                enemy: None,
                edge: None,
            }
        );
        // the most: eight posed bodies, the most samples, eight swinging
        // weapons with the longest names, and eight winds
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} A {}", words(&pose_ints())))
            .collect();
        let swings: Vec<String> = (2..10)
            .map(|b| format!("{b} S {} -2147483648", "a".repeat(MAX_NAME)))
            .collect();
        let winds: Vec<String> = (2..10).map(|b| format!("{b} 1000")).collect();
        let most = format!(
            "{} w 8 {} b 1000 8 {}",
            line(
                HEAD,
                "64",
                &vec![[-99999; 6]; MAX_SAMPLES],
                &format!("8 {}", eight.join(" "))
            ),
            swings.join(" "),
            winds.join(" ")
        );
        assert!(most.len() <= MAX_STRIKE_BYTES);
        assert!(most.split(' ').count() <= MAX_STRIKE_WORDS);
        let ClientMsg::Strike(req, w) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(
            (req.weapons.len(), w.bodies.len()),
            (MAX_TARGETS, MAX_TARGETS)
        );
    }

    // --- the striking hand (stage 3D-1) ---

    /// Stage 3D-1: ` h <0|1>`, the line's last two words, names the hand
    /// that strikes; the rest of the request is the line's without it.
    #[test]
    fn parses_a_strike_with_a_hand() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(bare, _) = parse(&plain).unwrap() else {
            panic!()
        };
        for (word, hand) in [("0", 0u8), ("1", 1)] {
            let ClientMsg::Strike(req, winds) = parse(&format!("{plain} h {word}")).unwrap() else {
                panic!()
            };
            assert_eq!(req.hand, Some(hand));
            assert_eq!(winds, Winds::full());
            assert_eq!(
                Request {
                    hand: None,
                    ..(*req).clone()
                },
                *bare
            );
        }
    }

    /// The hand tail comes after the weapons tail and after the wind tail;
    /// before either it is words left over. The longest line with all
    /// three tails fits the bounds.
    #[test]
    fn a_hand_tail_follows_the_weapon_tail() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(req, _) = parse(&format!("{plain} w 1 2 C h 1")).unwrap() else {
            panic!()
        };
        assert_eq!(
            (req.hand, req.weapons.clone()),
            (Some(1), vec![(2, WeaponState::Carried)])
        );
        let ClientMsg::Strike(req, winds) =
            parse(&format!("{plain} w 1 2 C b 400 1 2 300 h 0")).unwrap()
        else {
            panic!()
        };
        assert_eq!(req.hand, Some(0));
        assert_eq!(req.weapons, vec![(2, WeaponState::Carried)]);
        assert_eq!(
            winds,
            Winds {
                attacker_pm: 400,
                bodies: vec![(2, 300)],
                enemy: None,
                edge: None,
            }
        );
        for (name, tail) in [
            ("before the weapons tail", "h 0 w 1 2 C"),
            ("before the wind tail", "w 1 2 C h 0 b 400 1 2 300"),
            ("before both", "h 0 w 1 2 C b 400 1 2 300"),
            ("named twice", "h 0 h 1"),
            ("words after", "h 0 9"),
        ] {
            let err = parse(&format!("{plain} {tail}")).expect_err(name);
            assert!(err.contains("words after the last target"), "{name}: {err}");
        }
        // the most: eight posed bodies, the most samples, eight swinging
        // weapons with the longest names, eight winds and a hand
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} A {}", words(&pose_ints())))
            .collect();
        let swings: Vec<String> = (2..10)
            .map(|b| format!("{b} S {} -2147483648", "a".repeat(MAX_NAME)))
            .collect();
        let winds: Vec<String> = (2..10).map(|b| format!("{b} 1000")).collect();
        let most = format!(
            "{} w 8 {} b 1000 8 {} h 1",
            line(
                HEAD,
                "64",
                &vec![[-99999; 6]; MAX_SAMPLES],
                &format!("8 {}", eight.join(" "))
            ),
            swings.join(" "),
            winds.join(" ")
        );
        assert!(most.len() <= MAX_STRIKE_BYTES);
        assert!(most.split(' ').count() <= MAX_STRIKE_WORDS);
        let ClientMsg::Strike(req, w) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(
            (req.weapons.len(), w.bodies.len(), req.hand),
            (MAX_TARGETS, MAX_TARGETS, Some(1))
        );
    }

    /// Stage 3E: the enemy tail comes last, after the hand tail; without it
    /// the enemy is not stated.
    #[test]
    fn an_enemy_tail_comes_last() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let Ok(ClientMsg::Strike(_, w)) = parse(&plain) else { panic!() };
        assert_eq!(w.enemy, None);
        let Ok(ClientMsg::Strike(req, w)) = parse(&format!("{plain} w 1 2 C b 400 1 2 300 h 0 e 7")) else {
            panic!()
        };
        assert_eq!((req.hand, w.enemy, w.attacker_pm), (Some(0), Some(7), 400));
        let Ok(ClientMsg::Strike(_, w)) = parse(&format!("{plain} e 0")) else { panic!() };
        assert_eq!(w.enemy, Some(0));
        for (name, tail) in [("before the hand", "e 1 h 0"), ("twice", "e 1 e 2"), ("bare", "e")] {
            assert!(parse(&format!("{plain} {tail}")).is_err(), "{name}");
        }
        assert!(parse(&format!("{plain} e -1")).is_err());
    }

    /// A hand is 0 (left) or 1 (right); anything else is refused.
    #[test]
    fn rejects_a_hand_that_is_not_0_or_1() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        for word in ["2", "-1", "256", "left", "1.0", "01x"] {
            let err = parse(&format!("{plain} h {word}")).expect_err(word);
            assert_eq!(err, "a strike's hand is 0 or 1", "{word}");
        }
        // a bare `h` is a word left over
        assert!(parse(&format!("{plain} h")).is_err());
    }

    /// A line without the tail names no hand: the plain line and every
    /// recorded line (`player-strike-lines.json`, `wind-lines.json`).
    #[test]
    fn a_strike_without_a_hand_parses_as_before() {
        let ClientMsg::Strike(req, _) = parse(&line(HEAD, "2", &two(), &clone_target())).unwrap()
        else {
            panic!()
        };
        assert_eq!(req.hand, None);
        let mut n = 0;
        for file in ["player-strike-lines.json", "wind-lines.json"] {
            let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("client/test/fixtures")
                .join(file);
            let text = std::fs::read_to_string(path).unwrap();
            for piece in text.split('"').filter(|p| p.starts_with("strike ")) {
                let ClientMsg::Strike(req, _) = parse(piece).unwrap() else {
                    panic!("{file}")
                };
                assert_eq!(req.hand, None, "{file}");
                n += 1;
            }
        }
        assert_eq!(n, 14 + 21);
    }

    #[test]
    fn parses_a_pressed_guard_line() {
        assert_eq!(parse("guard 1 2").unwrap(), ClientMsg::GuardPress(1));
        assert_eq!(parse(" guard  2  2 ").unwrap(), ClientMsg::GuardPress(2));
        // any id parses: whether it may guard is `guard::press`'s to say
        assert_eq!(parse("guard 9 2").unwrap(), ClientMsg::GuardPress(9));
    }

    #[test]
    fn parses_a_guard_line() {
        assert_eq!(parse("guard 1 1").unwrap(), ClientMsg::Guard(1, true));
        assert_eq!(parse("guard 2 0").unwrap(), ClientMsg::Guard(2, false));
        assert_eq!(parse("  guard  2   1 ").unwrap(), ClientMsg::Guard(2, true));
        // any id parses: whether it may guard is `guard::set`'s to say
        assert_eq!(parse("guard 9 1").unwrap(), ClientMsg::Guard(9, true));
    }

    #[test]
    fn rejects_malformed_guard_lines() {
        for bad in [
            "guard",
            "guard 1",
            "guard 1 3",
            "guard 1 yes",
            "guard x 1",
            "guard -1 1",
            "guard 1.0 1",
            "guard 1 1 1",
            "guard 99999999999 1",
        ] {
            assert_eq!(
                parse(bad),
                Err("a guard line is `guard <body> <0|1|2>`".to_string()),
                "{bad:?}"
            );
        }
    }

    /// The span is the time the samples cover, held to 1..=2000 ms.
    #[test]
    fn the_span_is_clamped() {
        for (sent, want) in [(400, 400), (0, 1), (-5, 1), (2000, 2000), (99999, 2000)] {
            let head = format!("strike 1 broadsword heavy slash 0 0 {sent}");
            let ClientMsg::Strike(req, _) =
                parse(&line(&head, "2", &two(), &clone_target())).unwrap()
            else {
                panic!()
            };
            assert_eq!(req.span_ms, want, "{sent}");
        }
    }

    /// The charge is read as sent; `strike::apply` clamps it into 0..=1000.
    #[test]
    fn a_strike_carries_its_charge() {
        for charge in [0, 1000, -3, 5000] {
            let head = format!("strike 1 broadsword heavy slash 2500 {charge} 400");
            let ClientMsg::Strike(req, _) =
                parse(&line(&head, "2", &two(), &clone_target())).unwrap()
            else {
                panic!()
            };
            assert_eq!(req.charge_pm, charge);
        }
    }

    /// A line in the format before this one (a target after the attacker,
    /// one 40-integer pose before the path, no span, no target list) is
    /// refused as malformed, as every other strike line that is not in the
    /// format is: its words no longer add up.
    #[test]
    fn a_strike_in_the_old_format_is_refused() {
        let old = |n: usize| {
            let mut w = vec!["strike 1 2 broadsword heavy slash 2500 0".to_string()];
            w.extend(std::iter::repeat_n("0".to_string(), 40));
            w.push(n.to_string());
            w.extend(std::iter::repeat_n("7".to_string(), 6 * n));
            w.join(" ")
        };
        for n in [2, 3, MAX_SAMPLES] {
            let err = parse(&old(n)).unwrap_err();
            assert!(err.len() < 200, "{err}");
        }
        let beyond = "strike 1 broadsword heavy slash 2500 3000000000 400";
        assert!(parse(&line(beyond, "2", &two(), &clone_target())).is_err());
    }

    /// (Bodies, slice 1) `rest <id> <at 7> <n> <n pose ints>`: a ragdoll's
    /// rest carries its folded pose; n is 0 or `POSE_INTS`, nothing else.
    #[test]
    fn parses_a_rest_line_with_a_pose() {
        let ints: Vec<String> = (0..POSE_INTS).map(|i| (i as i32 * 10).to_string()).collect();
        let line = format!("rest 1000 1 2 3 0 0 0 10000 {POSE_INTS} {}", ints.join(" "));
        let Ok(ClientMsg::Rest(1000, at, Some(pose))) = parse(&line) else { panic!("{line}") };
        assert_eq!(at, [1, 2, 3, 0, 0, 0, 10000]);
        assert_eq!(pose.ints(), (0..POSE_INTS).map(|i| i as i32 * 10).collect::<Vec<_>>());
        assert_eq!(parse("rest 1000 1 2 3 0 0 0 10000 0"), Ok(ClientMsg::Rest(1000, [1, 2, 3, 0, 0, 0, 10000], None)));
        for bad in [
            format!("rest 1000 1 2 3 0 0 0 10000 {} {}", POSE_INTS - 1, ints[1..].join(" ")),
            format!("rest 1000 1 2 3 0 0 0 10000 {POSE_INTS} {}", ints[1..].join(" ")),
            format!("rest 1000 1 2 3 0 0 0 10000 {POSE_INTS} {} 7", ints.join(" ")),
            "rest 1000 1 2 3 0 0 0 10000 1 5".into(),
        ] {
            assert!(parse(&bad).is_err(), "{bad}");
        }
    }

    /// `rest <id> <x> <y> <z> <qx> <qy> <qz> <qw>`: integers only, exactly
    /// that many. Whether the transform is usable is `bodies::set_rest`'s
    /// to say.
    #[test]
    fn parses_a_rest_line() {
        assert_eq!(
            parse("rest 1000 10 -20 30 0 7071 0 7071"),
            Ok(ClientMsg::Rest(1000, [10, -20, 30, 0, 7071, 0, 7071], None))
        );
        assert_eq!(
            parse("  rest\t1001 0 0 0 0 0 0 0 "),
            Ok(ClientMsg::Rest(1001, [0; 7], None))
        );
        for bad in [
            "rest",
            "rest 1000",
            "rest 1000 1 2 3 0 0 0",
            "rest 1000 1 2 3 0 0 0 1 9",
            "rest x 1 2 3 0 0 0 1",
            "rest -1 1 2 3 0 0 0 1",
            "rest 1000 1.5 2 3 0 0 0 1",
            "rest 1000 3000000000 2 3 0 0 0 1",
            "rest 1000 NaN 2 3 0 0 0 1",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
        let long = format!("rest {}", "1 ".repeat(100_000));
        assert!(parse(&long).unwrap_err().len() < 200);
    }

    /// `swap rack <place>` and `swap floor <id>`: three words, the player's.
    /// Whether the place or body has anything is `rack::swap`'s to say.
    #[test]
    fn parses_a_swap_line() {
        assert_eq!(
            parse("swap rack 3"),
            Ok(ClientMsg::Swap(PLAYER, Take::Rack(3), None))
        );
        assert_eq!(
            parse(" swap\tfloor  1004 "),
            Ok(ClientMsg::Swap(PLAYER, Take::Floor(1004), None))
        );
        // out of the rack's range but a place number: refused later
        assert_eq!(
            parse("swap rack 9"),
            Ok(ClientMsg::Swap(PLAYER, Take::Rack(9), None))
        );
        for bad in [
            "swap",
            "swap rack",
            "swap floor",
            "swap shelf 1",
            "swap rack -1",
            "swap rack 256",
            "swap rack x",
            "swap floor -5",
            "swap floor 1.5",
            "swap rack 1 2",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
        let long = format!("swap rack {}", "9".repeat(100_000));
        assert!(parse(&long).unwrap_err().len() < 200);
    }

    /// `swap <body> rack <place>` and `swap <body> floor <id>`: four words,
    /// the body 1 or 2; the three-word forms stay the player's.
    #[test]
    fn parses_a_swap_line_for_a_body() {
        assert_eq!(
            parse("swap 2 floor 205"),
            Ok(ClientMsg::Swap(CLONE, Take::Floor(205), None))
        );
        assert_eq!(
            parse("swap 1 rack 3"),
            Ok(ClientMsg::Swap(PLAYER, Take::Rack(3), None))
        );
        assert_eq!(
            parse("swap rack 3"),
            Ok(ClientMsg::Swap(PLAYER, Take::Rack(3), None))
        );
        for bad in [
            "swap 17 rack 1",
            "swap rack 1 2",
            "swap 2 rack",
            "swap 2",
            "swap 2 shelf 1",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
    }

    /// Stage 3D-1: a hand named last, `0` (left) or `1` (right); with the
    /// body named too the line is five words. A sixth word is refused.
    #[test]
    fn parses_a_swap_with_a_hand() {
        assert_eq!(
            parse("swap rack 4 0"),
            Ok(ClientMsg::Swap(PLAYER, Take::Rack(4), Some(0)))
        );
        assert_eq!(
            parse("swap floor 1004 1"),
            Ok(ClientMsg::Swap(PLAYER, Take::Floor(1004), Some(1)))
        );
        assert_eq!(
            parse(" swap 2\track 4  0 "),
            Ok(ClientMsg::Swap(CLONE, Take::Rack(4), Some(0)))
        );
        assert_eq!(
            parse("swap 1 floor 205 1"),
            Ok(ClientMsg::Swap(PLAYER, Take::Floor(205), Some(1)))
        );
        for bad in [
            "swap rack 1 2",
            "swap rack 1 -1",
            "swap rack 1 01",
            "swap rack 1 x",
            "swap 2 rack 4 0 1",
            "swap 2 rack 4 0 x",
            "swap rack 4 0 1",
            "swap 17 rack 4 0",
            "swap 2 floor 205 2",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
        let long = format!("swap rack 1 {}", "1".repeat(100_000));
        assert!(parse(&long).unwrap_err().len() < 200);
    }

    /// Every swap line of before 3D-1 parses as it did, with no hand.
    #[test]
    fn a_swap_without_a_hand_parses_as_before() {
        for (line, body, take) in [
            ("swap rack 0", PLAYER, Take::Rack(0)),
            ("swap rack 5", PLAYER, Take::Rack(5)),
            ("swap floor 1000", PLAYER, Take::Floor(1000)),
            ("swap 1 rack 3", PLAYER, Take::Rack(3)),
            ("swap 2 rack 3", CLONE, Take::Rack(3)),
            ("swap 2 floor 1000", CLONE, Take::Floor(1000)),
        ] {
            assert_eq!(parse(line), Ok(ClientMsg::Swap(body, take, None)), "{line}");
        }
    }

    /// `put [<body>] <0|1> <home|feet>`: three words for the player, four
    /// with the body.
    #[test]
    fn parses_a_put() {
        assert_eq!(
            parse("put 0 home"),
            Ok(ClientMsg::Put(PLAYER, 0, PutTo::Home))
        );
        assert_eq!(
            parse(" put\t1  feet "),
            Ok(ClientMsg::Put(PLAYER, 1, PutTo::Feet))
        );
        assert_eq!(
            parse("put 2 1 home"),
            Ok(ClientMsg::Put(CLONE, 1, PutTo::Home))
        );
        assert_eq!(
            parse("put 1 0 feet"),
            Ok(ClientMsg::Put(PLAYER, 0, PutTo::Feet))
        );
    }

    /// `stow [<body>] <0|1>` and `draw [<body>] <0|1>` (stage 3D-4).
    #[test]
    fn parses_a_stow_and_a_draw() {
        assert_eq!(parse("stow 0"), Ok(ClientMsg::Stow(PLAYER, 0)));
        assert_eq!(parse(" stow\t1 "), Ok(ClientMsg::Stow(PLAYER, 1)));
        assert_eq!(parse("stow 2 1"), Ok(ClientMsg::Stow(CLONE, 1)));
        assert_eq!(parse("draw 1"), Ok(ClientMsg::Draw(PLAYER, 1)));
        assert_eq!(parse("draw 1 0"), Ok(ClientMsg::Draw(PLAYER, 0)));
        assert_eq!(parse("draw 2 0"), Ok(ClientMsg::Draw(CLONE, 0)));
        for bad in [
            "stow",
            "draw",
            "stow 2",
            "draw 01",
            "stow -1",
            "stow left",
            "stow 17 0",
            "draw x 1",
            "stow 2 2",
            "stow 1 0 1",
            "draw 0 home",
        ] {
            assert!(parse(bad).is_err(), "{bad:?}");
        }
    }

    /// The `holds` frame names each stowed item after the held ones.
    #[test]
    fn the_holds_frame_names_what_is_stowed() {
        assert_eq!(
            holds_and_stowed(
                &[((CLONE, 1), 2, "broadsword".into())],
                &[
                    (PLAYER, 9, "kite-shield".into()),
                    (CLONE, 8, "round-shield".into())
                ]
            ),
            "holds\n2 1 2 broadsword\n1 stowed 9 kite-shield\n2 stowed 8 round-shield\n"
        );
        assert_eq!(holds_and_stowed(&[], &[]), holds(&[]));
    }

    #[test]
    fn rejects_malformed_put_lines() {
        for bad in [
            "put",
            "put 0",
            "put home",
            "put 2 home",
            "put 0 rack",
            "put 0 Home",
            "put 01 home",
            "put -1 feet",
            "put 17 0 home",
            "put x 0 home",
            "put 2 2 home",
            "put 1 0 feet x",
            "put 0 home feet",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
        let long = format!("put 0 {}", "h".repeat(100_000));
        assert!(parse(&long).unwrap_err().len() < 200);
    }

    /// `grip 1` and `grip 2`: two words, the player's; three with the body
    /// named first (`1` or `2`, stage 3E-5). Whether the held weapon has
    /// that grip is `rack::grip`'s to say.
    #[test]
    fn parses_a_grip_line() {
        assert_eq!(parse("grip 1"), Ok(ClientMsg::Grip(PLAYER, 1)));
        assert_eq!(parse(" grip\t2 "), Ok(ClientMsg::Grip(PLAYER, 2)));
        assert_eq!(parse("grip 1 2"), Ok(ClientMsg::Grip(PLAYER, 2)));
        assert_eq!(parse("grip 2 2"), Ok(ClientMsg::Grip(CLONE, 2)));
        assert_eq!(parse("grip 2 1"), Ok(ClientMsg::Grip(CLONE, 1)));
        for bad in [
            "grip 9", "grip", "grip 17 2", "grip 2 3", "grip 0", "grip x", "grip -1", "grip 01", "grip 2 2 2",
        ] {
            assert_eq!(
                parse(bad),
                Err("a grip line is `grip 1` or `grip 2`".into()),
                "{bad}"
            );
        }
    }

    /// `eye left` and `eye right`: exactly two words, naming the sender's
    /// own eye (0 the left, 1 the right).
    #[test]
    fn parses_an_eye_line() {
        assert_eq!(parse("eye left"), Ok(ClientMsg::Eye(0)));
        assert_eq!(parse(" eye\tright "), Ok(ClientMsg::Eye(1)));
        for bad in ["eye", "eye up", "eye 0", "eye left right", "eye Left"] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
    }

    /// One line per body with a row, milliseconds left on each eye (0
    /// open); bare `eyes\n` with none.
    #[test]
    fn eyes_frame() {
        assert_eq!(eyes(&[]), "eyes\n");
        assert_eq!(
            eyes(&[(1, 0, 1200), (2, 7400, 0)]),
            "eyes\n1 0 1200\n2 7400 0\n"
        );
    }

    /// One line per dead body, the blow that killed it; bare `death\n` with none.
    #[test]
    fn death_frame() {
        use crate::schema::Contact;
        assert_eq!(
            death(&[(
                1,
                Death {
                    attacker: 2,
                    weapon: "broadsword".into(),
                    attack: "light".into(),
                    variant: "slash".into(),
                    cause: Cause::Brain,
                    contact: Contact::Edged,
                    eye: false,
                    at_ms: 5,
                    part: crate::schema::NO_PART,
                    inner: false,
                    how: 0,
                }
            )]),
            "death\n1 2 broadsword light slash brain edged 0 255 0\n"
        );
        assert_eq!(death(&[]), "death\n");
        // (bodies, slice 4: a suffocation says how)
        let drowned = Death { attacker: 0, weapon: "-".into(), attack: "-".into(), variant: "-".into(), cause: Cause::Suffocated, contact: Contact::Edged, eye: false, at_ms: 5, part: crate::schema::NO_PART, inner: false, how: crate::harms::HOW_DROWNED };
        assert_eq!(death(&[(2, drowned)]), "death\n2 0 - - - suffocated edged 0 255 0 drowned\n");
    }

    #[test]
    fn parses_a_fall_line() {
        let pose = vec!["0"; crate::pose::POSE_INTS];
        let mut words = pose.clone();
        words[0] = "500";
        let line = format!("fall 2 3000 1 {}", words.join(" "));
        match parse(&line) {
            Ok(ClientMsg::Fall(l)) => {
                assert_eq!((l.body, l.top_mm, l.feet, l.pose.pos_mm), (CLONE, 3000, true, [500, 0, 0]));
            }
            other => panic!("{other:?}"),
        }
        for bad in [
            "fall".to_string(),
            format!("fall 17 3000 1 {}", pose.join(" ")),
            format!("fall 1 3000 2 {}", pose.join(" ")),
            format!("fall 1 high 0 {}", pose.join(" ")),
            format!("fall 1 3000 0 {}", pose[1..].join(" ")),
            format!("fall 1 3000 0 {} 0", pose.join(" ")),
            // (bodies, slice 1) a piece's transform: seven, its quaternion not zero
            format!("fall 1000 3000 0 {} 0 0 0 0 0 0 0", pose.join(" ")),
            format!("fall 1000 3000 0 {} 0 0 0 0 0 0", pose.join(" ")),
        ] {
            assert!(parse(&bad).is_err(), "{bad}");
        }
        match parse(&format!("fall 1000 3000 0 {} 5 6 7 0 0 0 10000", words.join(" "))) {
            Ok(ClientMsg::Fall(l)) => assert_eq!((l.body, l.at), (1000, Some([5, 6, 7, 0, 0, 0, 10000]))),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parses_a_stance_line() {
        assert_eq!(
            parse("stance 2 100 0 -4000 3141 -20 15 1"),
            Ok(ClientMsg::Stance(
                2,
                Stance {
                    pos_mm: [100, 0, -4000],
                    yaw_mrad: 3141,
                    pitch_mrad: -20,
                    roll_mrad: 15,
                    posture: 1,
                }
            ))
        );
        for bad in [
            "stance",
            "stance 2",
            "stance 2 1 2 3 4 5 6",
            "stance 2 1 2 3 4 5 6 0 9",
            "stance x 1 2 3 4 5 6 0",
            "stance 2 1 2 3 4 5 6.5 0",
            "stance 2 1 2 3000000000 4 5 6 0",
            "stance 2 1 2 3 4 5 6 256",
            "stance 2 1 2 3 4 5 6 -1",
        ] {
            let err = parse(bad).expect_err(bad);
            assert!(err.len() < 200, "{bad}: {err}");
        }
        assert_eq!(
            stance(&[(
                2,
                Stance {
                    pos_mm: [1, 2, 3],
                    yaw_mrad: 4,
                    pitch_mrad: 5,
                    roll_mrad: 6,
                    posture: 3
                }
            )]),
            "stance\n2 1 2 3 4 5 6 3\n"
        );
        assert_eq!(stance(&[]), "stance\n");
    }

    #[test]
    fn parses_a_paint_line() {
        let ClientMsg::Paint(e) =
            parse("paint 3 b 2 5 -3 7 0 2 a 0 -600 599 3  a 4 12 199 9").unwrap()
        else {
            panic!()
        };
        assert_eq!(
            e,
            vec![
                Entry::Body(
                    VoxelKey {
                        body: 2,
                        part: 5,
                        x: -3,
                        y: 7,
                        z: 0
                    },
                    2
                ),
                Entry::Arena((0, -600, 599), 3),
                Entry::Arena((4, 12, 199), 9),
            ]
        );
        // (bodies, slice 3) a face cell, and washes of a body voxel and a face cell
        let ClientMsg::Paint(e) =
            parse("paint 3 f 70000 2 15 -1 3 w b 2 5 -3 7 0 1 -1200 300 4500 w f 70000 3 0 9 0").unwrap()
        else {
            panic!()
        };
        assert_eq!(
            e,
            vec![
                Entry::Face((70000, 2, 15, -1), 3),
                Entry::WashBody(
                    VoxelKey {
                        body: 2,
                        part: 5,
                        x: -3,
                        y: 7,
                        z: 0
                    },
                    1,
                    [-1200, 300, 4500]
                ),
                Entry::WashFace((70000, 3, 0, 9), 0),
            ]
        );
        assert_eq!(parse("paint 0"), Ok(ClientMsg::Paint(vec![])));
        let most = format!(
            "paint 256 {}",
            "b 4294967295 255 -32768 32767 0 255 ".repeat(256)
        );
        assert!(most.len() <= MAX_PAINT_BYTES);
        let ClientMsg::Paint(e) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(e.len(), 256);
        let most = format!(
            "paint 256 {}",
            "w b 4294967295 255 -32768 32767 0 255 -2147483648 -2147483648 -2147483648 ".repeat(256)
        );
        assert!(most.len() <= MAX_PAINT_BYTES);
        let ClientMsg::Paint(e) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(e.len(), 256);
    }

    #[test]
    fn rejects_malformed_paint_lines() {
        for bad in [
            "paint".to_string(),
            "paint x".into(),
            "paint -1".into(),
            "paint 1".into(),
            "paint 2 a 0 1 1 1".into(),
            "paint 1 a 0 1 1 1 a 0 2 2 2".into(),
            "paint 1 a 0 1 1".into(),
            "paint 1 b 2 5 1 1 1".into(),
            "paint 1 c 0 1 1 1".into(),
            "paint 1 a x 1 1 1".into(),
            "paint 1 a 0 1.5 1 1".into(),
            "paint 1 a 0 1 1 NaN".into(),
            "paint 1 a 0 1 1 256".into(),
            "paint 1 a 256 1 1 1".into(),
            "paint 1 a 0 40000 1 1".into(),
            "paint 1 b -1 5 1 1 1 1".into(),
            "paint 1 b 2 256 1 1 1 1".into(),
            "paint 1 b 2 5 1 1 1 -1".into(),
            "paint 1 f 1 2 3 4".into(),
            "paint 1 f -1 2 3 4 1".into(),
            "paint 1 f 1 256 3 4 1".into(),
            "paint 1 w f 1 2 3 4".into(),
            "paint 1 w b 2 5 1 1 1 1 0 0".into(),
            "paint 1 w b 2 5 1 1 1 1 0 0 2147483648".into(),
            "paint 1 w x 1 2 3 4 1".into(),
            "paint 99999999999999999999".into(),
            format!("paint 257 {}", "a 0 1 1 1 ".repeat(257)),
            format!("paint 1 {}", "a 0 1 1 1 ".repeat(100_000)),
        ] {
            let err = parse(&bad).expect_err(&format!("{bad:.80}"));
            assert!(err.len() < 200, "{bad:.80}: {err:.300}");
        }
    }

    #[test]
    fn paint_frame_layout() {
        assert_eq!(paint(&[], &[], &[]), [3, 0, 0, 0, 0]);
        let key = VoxelKey {
            body: 1000,
            part: 4,
            x: -2,
            y: 5,
            z: 1,
        };
        assert_eq!(
            paint(&[(key, 3)], &[((2, -3, 260), 1)], &[((300, 2, 5, -2), 2)]),
            [
                3, 3, 0, 0, 0, // kind, count
                0, 0xE8, 0x03, 0, 0, 4, 0xFE, 5, 1, 3, // body
                1, 2, 0xFD, 0xFF, 0x04, 0x01, 1, // arena (a wall)
                2, 0x2C, 0x01, 0, 0, 2, 5, 0, 0xFE, 0xFF, 2, // a face (bodies, slice 3)
            ]
        );
    }

    #[test]
    fn rejects_malformed_strike_lines() {
        let pose = words(&pose_ints());
        let ok = |targets: &str| line(HEAD, "2", &two(), targets);
        let short_pose = words(&pose_ints()[..41]);
        let mut bad = vec![
            ("too few pose ints", ok(&format!("1 2 A {short_pose}"))),
            ("no samples at all", line(HEAD, "", &[], "")),
            ("non-integer", ok(&clone_target()).replace("1200", "12.5")),
            ("NaN", ok(&clone_target()).replace("1200", "NaN")),
            ("n not matching", line(HEAD, "3", &two(), &clone_target())),
            ("n short", line(HEAD, "1", &two(), &clone_target())),
            ("n = 0", line(HEAD, "0", &[], &clone_target())),
            ("n = 1", line(HEAD, "1", &two()[..1], &clone_target())),
            (
                "n = 65",
                line(HEAD, "65", &vec![[0; 6]; 65], &clone_target()),
            ),
            ("n huge", line(HEAD, "4000000000", &two(), &clone_target())),
            ("n negative", line(HEAD, "-2", &two(), &clone_target())),
            (
                "sample beyond i32",
                ok(&clone_target()).replace("1200", "3000000000"),
            ),
            (
                "pose beyond i32",
                ok(&clone_target()).replace("4500", "3000000000"),
            ),
            ("lift beyond", ok(&clone_target()).replace("-40", "-2001")),
            ("no targets", ok("")),
            ("k = 0", ok("0")),
            (
                "k = 9",
                ok(&format!("9 {}", vec![format!("2 A {pose}"); 9].join(" "))),
            ),
            ("k huge", ok("99999999999999999999")),
            ("k negative", ok("-1 2 A")),
            ("k more than given", ok(&format!("2 2 A {pose}"))),
            (
                "k fewer than given",
                ok(&format!("1 2 A {pose} 3 A {pose}")),
            ),
            ("bad tag", ok(&format!("1 2 B {pose}"))),
            ("no tag", ok(&format!("1 2 {pose}"))),
            ("bad target", ok(&format!("1 x A {pose}"))),
            ("short transform", ok("1 1000 R 1 2 3 0 0 0")),
            ("zero quaternion", ok("1 1000 R 1 2 3 0 0 0 0")),
            (
                "transform beyond i32",
                ok("1 1000 R 3000000000 0 0 0 0 0 1"),
            ),
            ("piece too far", ok(&format!("1 1000 R {} 0 0 0 0 0 1", crate::pose::MAX_POS_MM + 1))),
            (
                "bad body",
                line(
                    "strike x broadsword heavy backhand 0 0 400",
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            (
                "bad speed",
                line(
                    "strike 1 broadsword heavy backhand fast 0 400",
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            (
                "bad charge",
                line(
                    "strike 1 broadsword heavy backhand 0 full 400",
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            (
                "bad span",
                line(
                    "strike 1 broadsword heavy backhand 0 0 soon",
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            (
                "bad name",
                line(
                    "strike 1 broad/sword heavy backhand 0 0 400",
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            (
                "long name",
                line(
                    &format!("strike 1 {} heavy a 0 0 400", "w".repeat(33)),
                    "2",
                    &two(),
                    &clone_target(),
                ),
            ),
            ("garbage", "strike banana".into()),
            ("bare", "strike".into()),
            ("reset with args", "reset now".into()),
            ("far too long", format!("{HEAD} {}", "1 ".repeat(100_000))),
        ];
        bad.push(("trailing word", format!("{} 9", ok(&clone_target()))));
        for (name, text) in bad {
            let err = parse(&text).expect_err(&format!("{name}: {text:.80}"));
            assert!(err.len() < 200, "{name}: a long error: {err:.300}");
        }
        let err = parse(&"fly ".repeat(10_000)).unwrap_err();
        assert!(err.len() < 200, "{err:.300}");
    }

    /// Stage 3D-1, Task 3: a weapons tail entry `<body> H <hand> <attack>
    /// <charge_pm>` says that hand's item swings (anything else the body
    /// holds is carried); beside `C` and `S`, in the order sent. The
    /// longest line, eight five-word entries with every tail, fits.
    #[test]
    fn parses_a_weapon_tail_that_names_a_hand() {
        let targets = format!("2 2 A {} 3 A {}", words(&pose_ints()), words(&pose_ints()));
        let tailed = format!(
            "{} w 2 2 H 0 heavy 750 3 C",
            line(HEAD, "2", &two(), &targets)
        );
        let ClientMsg::Strike(req, _) = parse(&tailed).unwrap() else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![
                (
                    2,
                    WeaponState::SwingingHand {
                        hand: 0,
                        attack: "heavy".into(),
                        charge_pm: 750
                    }
                ),
                (3, WeaponState::Carried),
            ]
        );
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(req, winds) =
            parse(&format!("{plain} w 1 2 H 1 light -5 b 400 1 2 300 h 0")).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![(
                2,
                WeaponState::SwingingHand {
                    hand: 1,
                    attack: "light".into(),
                    charge_pm: -5
                }
            )]
        );
        assert_eq!((req.hand, winds.attacker_pm), (Some(0), 400));
        // malformed entries are refused
        for bad in [
            "w 1 2 H",
            "w 1 2 H 0",
            "w 1 2 H 0 light",
            "w 1 2 H 2 light 0",
            "w 1 2 H -1 light 0",
            "w 1 2 H left light 0",
            "w 1 2 H 0 li/ght 0",
            "w 1 2 H 0 light full",
        ] {
            assert!(parse(&format!("{plain} {bad}")).is_err(), "{bad}");
        }
        // the most: eight posed bodies, the most samples, eight hand-named
        // swings with the longest names, eight winds and a hand
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} A {}", words(&pose_ints())))
            .collect();
        let swings: Vec<String> = (2..10)
            .map(|b| format!("{b} H 1 {} -2147483648", "a".repeat(MAX_NAME)))
            .collect();
        let winds: Vec<String> = (2..10).map(|b| format!("{b} 1000")).collect();
        let most = format!(
            "{} w 8 {} b 1000 8 {} h 1",
            line(
                HEAD,
                "64",
                &vec![[-99999; 6]; MAX_SAMPLES],
                &format!("8 {}", eight.join(" "))
            ),
            swings.join(" "),
            winds.join(" ")
        );
        assert!(most.len() <= MAX_STRIKE_BYTES);
        assert!(most.split(' ').count() <= MAX_STRIKE_WORDS);
        let ClientMsg::Strike(req, w) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(
            (req.weapons.len(), w.bodies.len(), req.hand),
            (MAX_TARGETS, MAX_TARGETS, Some(1))
        );
    }

    /// `C` and `S` mean what they meant: the tails of the earlier tests
    /// parse to the same states, and no recorded line (every strike line
    /// in the client fixtures) parses to a hand-named swing.
    #[test]
    fn the_s_and_c_entries_parse_as_before() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(req, _) = parse(&format!("{plain} w 1 2 S heavy-2h 750")).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![(
                2,
                WeaponState::Swinging {
                    attack: "heavy-2h".into(),
                    charge_pm: 750
                }
            )]
        );
        let ClientMsg::Strike(req, _) = parse(&format!("{plain} w 1 2 C")).unwrap() else {
            panic!()
        };
        assert_eq!(req.weapons, vec![(2, WeaponState::Carried)]);
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("client/test/fixtures");
        let (mut lines, mut tailed) = (0, 0);
        for file in [
            "clash-lines.json",
            "clash-lines-clone.json",
            "guard-lines.json",
            "guard-lines-gloves.json",
            "parry-lines.json",
            "player-strike-lines.json",
            "wind-lines.json",
        ] {
            let text = std::fs::read_to_string(dir.join(file)).unwrap();
            for piece in text.split('"').filter(|p| p.starts_with("strike ")) {
                let ClientMsg::Strike(req, _) = parse(piece).unwrap() else {
                    panic!("{file}")
                };
                lines += 1;
                tailed += usize::from(!req.weapons.is_empty());
                for (_, state) in &req.weapons {
                    assert!(!matches!(state, WeaponState::SwingingHand { .. }), "{file}");
                }
            }
        }
        assert!(lines > 100 && tailed > 0, "{lines} lines, {tailed} tailed");
    }

    // -- stage 3D-2, Task 4: the struck weapon's travel (`V`)

    /// A `V` entry (call 7): `<body> V <hand> <attack> <charge_pm>` and the
    /// velocity of the item's base and tip, world frame, mm/s; the wind
    /// and hand tails still follow it.
    #[test]
    fn parses_a_weapon_tail_with_travel() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let ClientMsg::Strike(req, _) = parse(&format!(
            "{plain} w 1 2 V 1 heavy 0 -3650 -420 1210 -9810 -2140 3320"
        ))
        .unwrap() else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![(
                2,
                WeaponState::Travelling {
                    hand: 1,
                    attack: "heavy".into(),
                    charge_pm: 0,
                    base_mm_s: [-3650, -420, 1210],
                    tip_mm_s: [-9810, -2140, 3320],
                }
            )]
        );
        let ClientMsg::Strike(req, winds) = parse(&format!(
            "{plain} w 1 2 V 0 light-2h 750 0 0 0 2147483647 -2147483648 7 b 400 1 2 300 h 0"
        ))
        .unwrap() else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![(
                2,
                WeaponState::Travelling {
                    hand: 0,
                    attack: "light-2h".into(),
                    charge_pm: 750,
                    base_mm_s: [0, 0, 0],
                    tip_mm_s: [i32::MAX, i32::MIN, 7],
                }
            )]
        );
        assert_eq!(
            (req.hand, winds.attacker_pm, winds.bodies.len()),
            (Some(0), 400, 1)
        );
    }

    /// A `V` entry beside a `C` one, in the order sent.
    #[test]
    fn a_travel_entry_beside_a_carried_one() {
        let ClientMsg::Strike(req, _) = parse(&format!(
            "{} w 2 1 C 2 V 1 light 0 10 20 30 -40 -50 -60",
            line(HEAD, "2", &two(), &two_targets())
        ))
        .unwrap() else {
            panic!()
        };
        assert_eq!(
            req.weapons,
            vec![
                (1, WeaponState::Carried),
                (
                    2,
                    WeaponState::Travelling {
                        hand: 1,
                        attack: "light".into(),
                        charge_pm: 0,
                        base_mm_s: [10, 20, 30],
                        tip_mm_s: [-40, -50, -60],
                    }
                ),
            ]
        );
        // and the other way round, beside `S` and `H`
        let ClientMsg::Strike(req, _) = parse(&format!(
            "{} w 3 2 V 0 heavy 500 1 2 3 4 5 6 3 C 4 S light 0",
            line(HEAD, "2", &two(), &two_targets())
        ))
        .unwrap() else {
            panic!()
        };
        assert_eq!(req.weapons.len(), 3);
        assert!(matches!(
            req.weapons[0],
            (
                2,
                WeaponState::Travelling {
                    hand: 0,
                    charge_pm: 500,
                    ..
                }
            )
        ));
        assert_eq!(req.weapons[1], (3, WeaponState::Carried));
        assert_eq!(
            req.weapons[2],
            (
                4,
                WeaponState::Swinging {
                    attack: "light".into(),
                    charge_pm: 0
                }
            )
        );
    }

    /// The FNV-1a hash of `text`, for the recorded digests below.
    fn fnv(text: &str) -> u64 {
        text.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        })
    }

    /// `C`, `S` and `H` mean what they meant: the tails of the earlier
    /// tests parse to the same states, and every strike line of every
    /// fixture parses to the same request as at 7aeb0c0. The weapons lists
    /// are compared against literals (only the clash scenes carry a tail:
    /// three lines of `clash-lines.json` and the one of
    /// `clash-lines-clone.json`; every other line has none), and each
    /// fixture's whole parsed lines (`{request:?} {winds:?}`, one a line)
    /// against a digest recorded from 7aeb0c0's code.
    #[test]
    fn the_c_s_and_h_entries_parse_as_before() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let weapons = |tail: &str| {
            let ClientMsg::Strike(req, _) = parse(&format!("{plain} {tail}")).unwrap() else {
                panic!()
            };
            req.weapons
        };
        let swing = |attack: &str, charge_pm| WeaponState::Swinging {
            attack: attack.into(),
            charge_pm,
        };
        assert_eq!(
            weapons("w 1 2 S heavy-2h 750"),
            vec![(2, swing("heavy-2h", 750))]
        );
        assert_eq!(weapons("w 1 2 C"), vec![(2, WeaponState::Carried)]);
        assert_eq!(
            weapons("w 2 2 H 0 heavy 750 3 C"),
            vec![
                (
                    2,
                    WeaponState::SwingingHand {
                        hand: 0,
                        attack: "heavy".into(),
                        charge_pm: 750
                    }
                ),
                (3, WeaponState::Carried),
            ]
        );
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("client/test/fixtures");
        // (file, lines, the weapons lists of the lines that carry a tail
        // in file order, the digest at 7aeb0c0)
        type Tails = Vec<Vec<(BodyId, WeaponState)>>;
        let recorded: [(&str, usize, Tails, u64); 8] = [
            (
                "clash-lines.json",
                4,
                vec![
                    vec![(2, swing("heavy", 0))],
                    vec![(2, swing("heavy", 0))],
                    vec![(2, swing("light", 0))],
                ],
                0x2001625d11cb7f07,
            ),
            (
                "clash-lines-clone.json",
                1,
                vec![vec![(1, swing("light", 1000))]],
                0xbc3a62abbebfa711,
            ),
            ("guard-lines.json", 432, vec![], 0xb689281cf7c4fe8d),
            ("guard-lines-gloves.json", 6, vec![], 0x3853b881edd04dad),
            ("pair-lines.json", 20, vec![], 0x751333bd641ec7d1),
            ("parry-lines.json", 576, vec![], 0x5f57c8a4664f39d3),
            ("player-strike-lines.json", 14, vec![], 0x9b5ca123d91ee525),
            ("wind-lines.json", 21, vec![], 0x92cf7c1c8417b4da),
        ];
        for (file, count, tails, digest) in recorded {
            let text = std::fs::read_to_string(dir.join(file)).unwrap();
            let (mut all, mut lines, mut tailed) = (String::new(), 0, Vec::new());
            for piece in text.split('"').filter(|p| p.starts_with("strike ")) {
                let ClientMsg::Strike(req, winds) = parse(piece).unwrap() else {
                    panic!("{file}")
                };
                all.push_str(&format!("{req:?} {winds:?}\n"));
                lines += 1;
                if !req.weapons.is_empty() {
                    tailed.push(req.weapons.clone());
                }
            }
            assert_eq!(lines, count, "{file}");
            assert_eq!(tailed, tails, "{file}");
            assert_eq!(fnv(&all), digest, "{file}");
        }
    }

    /// A `V` entry's hand is 0 or 1, as `H`'s is; anything else is refused
    /// with the label.
    #[test]
    fn rejects_a_travelling_hand_that_is_not_0_or_1() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        for hand in ["2", "-1", "01", "left", "+1", "1.0"] {
            let err =
                parse(&format!("{plain} w 1 2 V {hand} light 0 1 2 3 4 5 6")).expect_err(hand);
            assert_eq!(err, "a travelling hand is 0 or 1", "{hand}");
        }
        for hand in ["0", "1"] {
            assert!(parse(&format!("{plain} w 1 2 V {hand} light 0 1 2 3 4 5 6")).is_ok());
        }
    }

    /// A `V` entry short of any of its eleven words is refused, and so is
    /// a velocity word that is not an `i32`, an attack that is not a name
    /// and a charge that is not an integer.
    #[test]
    fn a_travel_entry_cut_short_is_refused() {
        let plain = line(HEAD, "2", &two(), &clone_target());
        let whole = ["2", "V", "1", "light", "0", "1", "2", "3", "4", "5", "6"];
        assert!(parse(&format!("{plain} w 1 {}", whole.join(" "))).is_ok());
        for n in 1..whole.len() {
            let short = whole[..n].join(" ");
            assert!(parse(&format!("{plain} w 1 {short}")).is_err(), "{short}");
            // nor does a following tail make up the words
            assert!(
                parse(&format!("{plain} w 1 {short} b 400 1 2 300 h 0")).is_err(),
                "{short} b …"
            );
        }
        for at in 5..whole.len() {
            for bad in ["2147483648", "-2147483649", "1.5", "x", "1e3"] {
                let mut entry = whole;
                entry[at] = bad;
                let err = parse(&format!("{plain} w 1 {}", entry.join(" ")))
                    .expect_err(&format!("{at} {bad}"));
                assert!(err.starts_with("weapon velocity"), "{err}");
            }
        }
        for (at, bad) in [(3, "li/ght"), (4, "full"), (4, "2147483648"), (0, "x")] {
            let mut entry = whole;
            entry[at] = bad;
            assert!(
                parse(&format!("{plain} w 1 {}", entry.join(" "))).is_err(),
                "{bad}"
            );
        }
        // two entries promised, one sent
        assert!(parse(&format!("{plain} w 2 {}", whole.join(" "))).is_err());
    }

    /// The tail's word limit is the eleven-word entry's, and the longest
    /// line (eight folded pieces, bodies slice 1, the most samples, eight travelling items
    /// with the longest names and the widest numbers, eight winds, a hand
    /// and an enemy) fits the new limits and parses.
    #[test]
    fn a_heat_line_says_lying_out_of_wind_and_rolling() {
        assert_eq!(parse("heat 1 0 0 0 5").unwrap(), ClientMsg::Heat(1, [0, 0, 0], 5));
        assert_eq!(parse("heat 2 1 2 3 7").unwrap(), ClientMsg::Heat(2, [1, 2, 3], 7));
        assert!(parse("heat 1 0 0 0 8").is_err());
    }

    #[test]
    fn the_longest_line_fits_the_new_limits() {
        assert_eq!(
            MAX_TAIL_WORDS,
            2 + 11 * MAX_TARGETS + 3 + 2 * MAX_TARGETS + 2 + 2
        );
        assert_eq!(MAX_TAIL_WORDS, 113); // (111 before the enemy tail, stage 3E)
        let eight: Vec<String> = (2..10)
            .map(|b| format!("{b} F 0 0 0 0 0 0 10000 {}", words(&pose_ints())))
            .collect();
        let travels: Vec<String> = (2..10)
            .map(|b| {
                format!(
                    "{b} V 1 {} -2147483648 -2147483648 -2147483648 -2147483648 \
                     -2147483648 -2147483648 -2147483648",
                    "a".repeat(MAX_NAME)
                )
            })
            .collect();
        let winds: Vec<String> = (2..10).map(|b| format!("{b} 1000")).collect();
        let most = format!(
            "{} w 8 {} b 1000 8 {} h 1 e 4294967295",
            line(
                HEAD,
                "64",
                &vec![[-99999; 6]; MAX_SAMPLES],
                &format!("8 {}", eight.join(" "))
            ),
            travels.join(" "),
            winds.join(" ")
        );
        assert!(most.len() <= MAX_STRIKE_BYTES, "{} bytes", most.len());
        // (the room for a line is a creature's, whose poses are longer than a man's)
        assert_eq!(most.split(' ').count(), MAX_STRIKE_WORDS - 8 * (MAX_POSE_INTS - crate::pose::POSE_INTS));
        let ClientMsg::Strike(req, w) = parse(&most).unwrap() else {
            panic!()
        };
        assert_eq!(
            (req.weapons.len(), w.bodies.len(), req.hand),
            (MAX_TARGETS, MAX_TARGETS, Some(1))
        );
        assert!(
            req.weapons
                .iter()
                .all(|(_, s)| matches!(s, WeaponState::Travelling { hand: 1, .. }))
        );
        // one word more is refused by the count before anything is parsed
        let over = format!("{most} 0");
        assert!(parse(&over).is_err());
    }

    /// The force model, slice 3: an `L` weapon tail (the met item in a
    /// hand moving live, base and tip mm/s) and the `met` frame, a live
    /// contact's clash under its own word.
    #[test]
    fn parses_a_live_weapon_tail_and_writes_met() {
        let strike = line(HEAD, "2", &two(), &clone_target());
        let l = format!("{strike} w 1 2 L 1 10 -20 30 400 -500 600");
        let Ok(ClientMsg::Strike(r, _)) = parse(&l) else {
            panic!("{l}")
        };
        assert_eq!(
            r.weapons,
            vec![(
                2,
                WeaponState::Live {
                    hand: crate::bodies::RIGHT,
                    base_mm_s: [10, -20, 30],
                    tip_mm_s: [400, -500, 600],
                }
            )]
        );
        assert!(parse(&format!("{strike} w 1 2 L 3 0 0 0 0 0 0")).is_err());
        assert!(parse(&format!("{strike} w 1 2 L 1 0 0 0 0 0")).is_err());
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: crate::clash::Outcome::Stopped,
            at_pm: 400,
            left_pm: 0,
            dir: [1000, 0, 0],
            guard: None,
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(met(&c), format!("met{}", &clash(&c)["clash".len()..]));
        assert!(met(&c).starts_with("met\n1 2 S 400 0 1000 0 0"));
    }
}
