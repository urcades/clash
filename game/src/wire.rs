//! The bytes and lines that cross the WebSocket. See the stage-1 plan for
//! the table of frames.

use crate::schema::{BodyId, VoxelKey, VoxelRow};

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
    out.extend([key.part, key.x as i8 as u8, key.y as i8 as u8, key.z as i8 as u8, tissue, state]);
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

#[derive(Debug, PartialEq, Eq)]
pub enum ClientMsg {
    Set(String, i64),
    ResetTuning,
}

pub fn parse(line: &str) -> Result<ClientMsg, String> {
    let words: Vec<&str> = line.split_whitespace().collect();
    match words.as_slice() {
        ["reset-tuning"] => Ok(ClientMsg::ResetTuning),
        ["set", key, value] => value
            .parse()
            .map(|v| ClientMsg::Set(key.to_string(), v))
            .map_err(|_| format!("{value:?} is not an integer")),
        _ => Err(format!("unknown request {line:?}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scale_frame_is_kind_newline_millimetres() {
        assert_eq!(scale(20), "scale\n20");
        assert_eq!(scale(25), "scale\n25");
    }
}
