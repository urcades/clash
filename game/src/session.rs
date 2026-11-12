//! One browser's WebSocket: the full state on connect, then every change.

use std::collections::BTreeMap;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use fold3::schema::{Change, Db};
use kit::ws::{Frame, Message, Offer, Outbox, Socket};

use crate::schema::{Arena, BodyId, VoxelKey, VoxelRow};
use crate::wire::{self, ClientMsg};
use crate::{anatomy, tuning};

/// How often a forwarding thread looks up from its subscription to see
/// whether the socket has closed.
const POLL: Duration = Duration::from_millis(200);

fn error(out: &Outbox, message: &str) {
    out.text(&format!("error\n{message}"));
}

/// Serve one WebSocket until it closes. Blocks the calling thread.
pub fn run(db: Arc<Db<Arena>>, stream: TcpStream, offer: &Offer) {
    let Ok(mut sock) = Socket::accept(stream, offer) else { return };
    let out = sock.outbox();

    // Subscriptions and snapshot come from one read, so a commit lands in
    // exactly one of them (a subscription starts after the snapshot's epoch).
    let setup = db.read(|r| -> fold3::Result<_> {
        let voxel_sub = r.voxels.subscribe();
        let tuning_sub = r.tuning.subscribe();
        let mut by_body: BTreeMap<BodyId, Vec<(VoxelKey, VoxelRow)>> = BTreeMap::new();
        for body in r.bodies.iter() {
            by_body.insert(body?.0, Vec::new());
        }
        for voxel in r.voxels.iter() {
            let (key, row) = voxel?;
            by_body.entry(key.body).or_default().push((key, row));
        }
        Ok((voxel_sub, tuning_sub, tuning::effective_in(r)?, by_body))
    });
    let (voxel_sub, tuning_sub, knobs, by_body) = match setup {
        Ok(s) => s,
        Err(e) => return error(&out, &format!("could not read the arena: {e}")),
    };

    out.text(&wire::scale(crate::voxels::VOXEL_MM));
    out.text(&format!("anatomy\n{}", anatomy::anatomy_json().to_string()));
    out.text(&wire::tuning(&knobs));
    for (body, voxels) in &by_body {
        out.send(&Frame::Binary(wire::snapshot(*body, voxels)));
    }
    drop(by_body);

    // Each forwarder polls with a timeout and stops when `closed` is set
    // (the reading loop below ended), when its outbox is gone, or when the
    // database is.
    let closed = Arc::new(AtomicBool::new(false));
    {
        let (out, closed) = (out.clone(), closed.clone());
        std::thread::spawn(move || {
            while !closed.load(Ordering::Relaxed) {
                let commit = match voxel_sub.recv_timeout(POLL) {
                    Ok(Some(c)) => c,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                let mut by_body: BTreeMap<BodyId, Vec<(VoxelKey, Option<VoxelRow>)>> =
                    BTreeMap::new();
                for (key, change) in commit.changes {
                    let after = match change {
                        Change::Insert(v) | Change::Replace(_, v) => Some(v),
                        Change::Delete(_) => None,
                    };
                    by_body.entry(key.body).or_default().push((key, after));
                }
                for (body, changes) in by_body {
                    if !out.send(&Frame::Binary(wire::changes(body, &changes))) {
                        return;
                    }
                }
            }
        });
    }
    {
        let (out, closed, db) = (out.clone(), closed.clone(), db.clone());
        std::thread::spawn(move || {
            while !closed.load(Ordering::Relaxed) {
                match tuning_sub.recv_timeout(POLL) {
                    Ok(Some(_)) => {
                        // one frame covers any commits queued behind this one
                        while let Ok(Some(_)) = tuning_sub.try_recv() {}
                        match tuning::effective(&db) {
                            Ok(knobs) => {
                                if !out.text(&wire::tuning(&knobs)) {
                                    return;
                                }
                            }
                            Err(e) => {
                                error(&out, &format!("could not read tuning: {e}"));
                                return;
                            }
                        }
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        });
    }

    while let Some(msg) = sock.recv() {
        let Message::Text(line) = msg else { continue };
        let result = match wire::parse(&line) {
            Ok(ClientMsg::Set(key, value)) => tuning::set(&db, &key, value),
            Ok(ClientMsg::ResetTuning) => tuning::reset(&db).map_err(|e| e.to_string()),
            Err(e) => Err(e),
        };
        if let Err(e) = result {
            error(&out, &e);
        }
    }
    closed.store(true, Ordering::Relaxed);
}
