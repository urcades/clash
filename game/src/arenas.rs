//! Every page's own arena. A page names its arena by a random id (kept in
//! its tab, `client/room.js`); each arena is its own store at
//! `{data}/arenas/<id>`, opened with `schema::open_store` and set up as the
//! server's one arena was (`bodies::ensure_spawned`, `arms::seed`). Open
//! stores are kept here, shared by the sockets of the same id, closed a
//! while after their last socket leaves, and deleted from disk after a long
//! idle. These limits are about hosting, not the game: server constants,
//! not tuning knobs.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use fold3::schema::Db;

use crate::schema::{self, Arena};
use crate::{arms, bodies};

/// How long a store stays open after its last socket left: a reload, or a
/// dropped connection coming back, finds it still open.
pub const CLOSE_AFTER: Duration = Duration::from_secs(120);

/// How long an arena's files are kept on disk after it was last used.
pub const DELETE_AFTER: Duration = Duration::from_secs(24 * 60 * 60);

/// The most arenas open at once. Measured on a release build (resident
/// memory, fresh arenas, one page each): 17 MB with none open, 30 MB with
/// one (the first page also pays one-off costs), 45 MB with eight, so
/// about 2 MB more for each arena after the first; a fresh arena's store
/// is about 0.3 MB on disk. Memory allows far more; eight keeps the work
/// of every page's strikes and threads small on a small box. When all
/// eight have a page connected, the next new page is refused; an arena
/// whose pages have all left gives its place up at once.
pub const MAX_OPEN: usize = 8;

/// How often idle stores are looked for and closed.
pub const SWEEP_EVERY: Duration = Duration::from_secs(30);

/// How often (besides at start-up) arenas idle past `DELETE_AFTER` are
/// deleted.
pub const DELETE_EVERY: Duration = Duration::from_secs(60 * 60);

/// The longest arena id taken.
pub const MAX_ID: usize = 32;

/// What a refused page is told, after `arena full:` (`client/room.js`).
pub const FULL: &str = "arena full: the arena is full, try again later";

/// Whether `id` names an arena: 1 to `MAX_ID` characters, a-z and 0-9.
pub fn valid_id(id: &str) -> bool {
    (1..=MAX_ID).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// Why a page got no arena.
#[derive(Debug, PartialEq, Eq)]
pub enum Refused {
    /// The id is missing, too long, or not a-z0-9.
    BadId,
    /// `MAX_OPEN` arenas are in use.
    Full,
    /// The arena does not exist (only a page's socket makes one).
    Missing,
    /// Its store would not open or set up.
    Failed(String),
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Refused::BadId => write!(f, "an arena id is 1 to {MAX_ID} characters, a-z and 0-9"),
            Refused::Full => f.write_str(FULL),
            Refused::Missing => f.write_str("no such arena"),
            Refused::Failed(why) => write!(f, "could not open the arena: {why}"),
        }
    }
}

struct Open {
    db: Arc<Db<Arena>>,
    /// Leases held (a page's socket, a request).
    leases: usize,
    /// When the last lease was let go (when opened, until one is).
    left: Instant,
}

/// The open arenas, under `dir` (`{data}/arenas`).
pub struct Arenas {
    dir: PathBuf,
    max_open: usize,
    close_after: Duration,
    delete_after: Duration,
    open: Mutex<HashMap<String, Open>>,
}

/// One user of an open arena: its store stays open while this is held.
pub struct Lease {
    arenas: Arc<Arenas>,
    id: String,
    db: Arc<Db<Arena>>,
}

impl Lease {
    pub fn db(&self) -> &Arc<Db<Arena>> {
        &self.db
    }

    pub fn id(&self) -> &str {
        &self.id
    }
}

impl Drop for Lease {
    fn drop(&mut self) {
        let mut open = self.arenas.lock();
        if let Some(o) = open.get_mut(&self.id) {
            o.leases = o.leases.saturating_sub(1);
            o.left = Instant::now();
        }
        drop(open);
        self.arenas.touch(&self.id);
    }
}

impl Arenas {
    /// The arenas under `dir` (made if missing), with the server's limits.
    pub fn new(dir: impl Into<PathBuf>) -> std::io::Result<Arc<Arenas>> {
        Arenas::with_limits(dir, MAX_OPEN, CLOSE_AFTER, DELETE_AFTER)
    }

    /// As `new`, with other limits (the tests').
    pub fn with_limits(
        dir: impl Into<PathBuf>,
        max_open: usize,
        close_after: Duration,
        delete_after: Duration,
    ) -> std::io::Result<Arc<Arenas>> {
        let dir = dir.into();
        std::fs::create_dir_all(&dir)?;
        Ok(Arc::new(Arenas {
            dir,
            max_open,
            close_after,
            delete_after,
            open: Mutex::new(HashMap::new()),
        }))
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Open>> {
        self.open.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Where arena `id`'s store is.
    pub fn store_path(&self, id: &str) -> PathBuf {
        self.dir.join(id)
    }

    fn used_path(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.used"))
    }

    /// Mark arena `id` as used now (its `.used` file's time).
    fn touch(&self, id: &str) {
        let _ = std::fs::write(self.used_path(id), b"");
    }

    /// The arena `id`'s store, opened (and made, the first time) if it is
    /// not open yet: a page's socket.
    pub fn enter(self: &Arc<Self>, id: &str) -> Result<Lease, Refused> {
        self.lease(id, true)
    }

    /// As `enter`, but never makes an arena that has no store on disk: a
    /// request that only reads one.
    pub fn visit(self: &Arc<Self>, id: &str) -> Result<Lease, Refused> {
        self.lease(id, false)
    }

    fn lease(self: &Arc<Self>, id: &str, make: bool) -> Result<Lease, Refused> {
        if !valid_id(id) {
            return Err(Refused::BadId);
        }
        let mut open = self.lock();
        if let Some(o) = open.get_mut(id) {
            o.leases += 1;
            let db = o.db.clone();
            drop(open);
            self.touch(id);
            return Ok(Lease {
                arenas: self.clone(),
                id: id.to_string(),
                db,
            });
        }
        let path = self.store_path(id);
        if !make && !path.exists() {
            return Err(Refused::Missing);
        }
        if open.len() >= self.max_open {
            // full: the arena unused longest makes room, if one is unused
            // (its store is on disk; it opens again when its page returns)
            let idle = open
                .iter()
                .filter(|(_, o)| o.leases == 0 && Arc::strong_count(&o.db) == 1)
                .min_by_key(|(_, o)| o.left)
                .map(|(id, _)| id.clone());
            match idle {
                Some(idle) => close(open.remove(&idle)),
                None => return Err(Refused::Full),
            }
        }
        let db = open_arena(&path).map_err(Refused::Failed)?;
        let db = Arc::new(db);
        open.insert(
            id.to_string(),
            Open {
                db: db.clone(),
                leases: 1,
                left: Instant::now(),
            },
        );
        drop(open);
        self.touch(id);
        Ok(Lease {
            arenas: self.clone(),
            id: id.to_string(),
            db,
        })
    }

    /// How many arenas are open.
    pub fn open_count(&self) -> usize {
        self.lock().len()
    }

    /// Whether arena `id` is open.
    pub fn is_open(&self, id: &str) -> bool {
        self.lock().contains_key(id)
    }

    /// Close every store with no lease for `close_after` (and nothing else
    /// still holding it, such as a socket's last forwarding thread).
    /// Returns how many were closed.
    pub fn sweep(&self) -> usize {
        let mut open = self.lock();
        let idle: Vec<String> = open
            .iter()
            .filter(|(_, o)| {
                o.leases == 0
                    && o.left.elapsed() >= self.close_after
                    && Arc::strong_count(&o.db) == 1
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in &idle {
            close(open.remove(id));
        }
        idle.len()
    }

    /// Delete the files of every arena not open and not used for
    /// `delete_after`: its store, its format marker, any store moved aside
    /// by a format change, and its `.used` file. Returns the ids deleted.
    pub fn delete_stale(&self) -> Vec<String> {
        // held throughout, so no page opens an arena while it is deleted
        let open = self.lock();
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        // each arena's files: `<id>`, and `<id>.<anything>`
        let mut files: HashMap<String, Vec<PathBuf>> = HashMap::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let id = name.split('.').next().unwrap_or("").to_string();
            if valid_id(&id) {
                files.entry(id).or_default().push(entry.path());
            }
        }
        let now = SystemTime::now();
        let mut deleted = Vec::new();
        for (id, paths) in files {
            if open.contains_key(&id) {
                continue;
            }
            let last = paths.iter().filter_map(|p| last_modified(p)).max();
            let stale =
                last.is_none_or(|t| now.duration_since(t).unwrap_or_default() >= self.delete_after);
            if !stale {
                continue;
            }
            for p in &paths {
                let _ = if p.is_dir() {
                    std::fs::remove_dir_all(p)
                } else {
                    std::fs::remove_file(p)
                };
            }
            deleted.push(id);
        }
        deleted.sort();
        deleted
    }

    /// Close idle stores every `SWEEP_EVERY` and delete stale arenas every
    /// `DELETE_EVERY`, on a thread of its own, for as long as the server
    /// runs.
    pub fn keep(self: &Arc<Self>) {
        let arenas = self.clone();
        std::thread::spawn(move || {
            let mut deleted_at = Instant::now();
            loop {
                std::thread::sleep(SWEEP_EVERY);
                arenas.sweep();
                if deleted_at.elapsed() >= DELETE_EVERY {
                    deleted_at = Instant::now();
                    for id in arenas.delete_stale() {
                        println!("deleted arena {id}: unused for a day");
                    }
                }
            }
        });
    }
}

/// The newest modification time of `path`, or of a file directly in it.
fn last_modified(path: &Path) -> Option<SystemTime> {
    let own = std::fs::metadata(path).and_then(|m| m.modified()).ok();
    let inner = std::fs::read_dir(path)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().and_then(|m| m.modified()).ok())
        .max();
    own.max(inner)
}

/// Close a store taken out of the map (checkpointed, then let go).
fn close(o: Option<Open>) {
    if let Some(o) = o
        && let Ok(db) = Arc::try_unwrap(o.db)
    {
        let _ = db.close();
    }
}

/// Open the store at `path` and set it up as the server's arena.
pub(crate) fn open_arena(path: &Path) -> Result<Db<Arena>, String> {
    let shown = path.display().to_string();
    let now_secs = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let db = match schema::open_store(&shown, now_secs) {
        Ok((db, moved)) => {
            if let Some(moved) = moved {
                println!(
                    "the arena at {shown} was from another version; moved it to {} and started it fresh",
                    moved.to.display()
                );
            }
            db
        }
        Err(schema::OpenError::InUse) => return Err(format!("the store at {shown} is in use")),
        Err(e) => return Err(format!("the store at {shown}: {e}")),
    };
    bodies::ensure_spawned(&db)
        .and_then(|()| arms::seed(&db))
        // (the weapon lab, slice 1: and the shipped lab weapons)
        .and_then(|()| crate::lab::seed(&db))
        // (inventory, slice 3: the packs by the racks, if missing)
        .and_then(|()| crate::gear::lay_packs(&db, false))
        // (the gun range: its bodies start with pistols)
        .and_then(|()| crate::ladder::range_arm(&db))
        // (beasts, slice 1: the meadow's body 2 is a dog)
        .and_then(|()| crate::meadow::ready(&db))
        .map_err(|e| format!("setting up {shown}: {e}"))?;
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("duel-arenas-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Take `n` voxels out of `db` (a stand-in for a blow's damage).
    fn remove_some(db: &Db<Arena>, n: usize) {
        let keys: Vec<_> = db
            .read(|r| {
                r.voxels
                    .iter()
                    .take(n)
                    .map(|v| v.map(|v| v.0))
                    .collect::<fold3::Result<Vec<_>>>()
            })
            .unwrap();
        db.write(|w| {
            for k in &keys {
                w.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn ids_are_short_and_plain() {
        assert!(valid_id("a1b2c3"));
        assert!(valid_id(&"a".repeat(MAX_ID)));
        for bad in [
            "",
            "A1",
            "a-b",
            "../x",
            "a.b",
            "a b",
            "é",
            &"a".repeat(MAX_ID + 1),
        ] {
            assert!(!valid_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_bad_id_is_refused_and_nothing_is_made() {
        let dir = temp_dir("bad");
        let arenas = Arenas::new(&dir).unwrap();
        for bad in ["", "../arena", "ABC", "a.format"] {
            assert_eq!(arenas.enter(bad).err(), Some(Refused::BadId));
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn two_ids_get_separate_stores_and_bodies() {
        let dir = temp_dir("two");
        let arenas = Arenas::new(&dir).unwrap();
        let a = arenas.enter("aaaa").unwrap();
        let b = arenas.enter("bbbb").unwrap();
        assert!(!Arc::ptr_eq(a.db(), b.db()));
        assert!(dir.join("aaaa").is_dir() && dir.join("bbbb").is_dir());
        // both have the two bodies
        for l in [&a, &b] {
            let ids: Vec<_> = l
                .db()
                .read(|r| {
                    r.bodies
                        .iter()
                        .map(|b| b.map(|b| b.0))
                        .collect::<fold3::Result<Vec<_>>>()
                })
                .unwrap();
            assert!(ids.contains(&bodies::PLAYER) && ids.contains(&bodies::CLONE));
        }
        // the same id shares its store
        let a2 = arenas.enter("aaaa").unwrap();
        assert!(Arc::ptr_eq(a.db(), a2.db()));
        assert_eq!(arenas.open_count(), 2);
        // a strike in one leaves the other whole
        let count = |l: &Lease| l.db().read(|r| r.voxels.iter().count());
        let before = count(&b);
        remove_some(a.db(), 50);
        assert_eq!(count(&b), before);
        assert_eq!(count(&a), before - 50);
        drop((a, a2, b));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_cap_refuses_the_next_arena() {
        let dir = temp_dir("cap");
        let arenas = Arenas::with_limits(&dir, 2, CLOSE_AFTER, DELETE_AFTER).unwrap();
        let a = arenas.enter("a").unwrap();
        let b = arenas.enter("b").unwrap();
        assert_eq!(arenas.enter("c").err(), Some(Refused::Full));
        assert_eq!(Refused::Full.to_string(), FULL);
        // an open arena still takes another page
        let a2 = arenas.enter("a").unwrap();
        // one left (and nothing else holding it): it makes room
        drop(b);
        let c = arenas.enter("c").unwrap();
        assert!(!arenas.is_open("b"));
        assert_eq!(arenas.open_count(), 2);
        drop((a, a2, c));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_idle_store_closes_and_opens_again_as_it_was() {
        let dir = temp_dir("idle");
        let arenas = Arenas::with_limits(&dir, 8, Duration::from_millis(50), DELETE_AFTER).unwrap();
        let a = arenas.enter("abc").unwrap();
        remove_some(a.db(), 1);
        let left = a.db().read(|r| r.voxels.iter().count());
        // held: never closed
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(arenas.sweep(), 0);
        drop(a);
        // just left: not yet
        assert_eq!(arenas.sweep(), 0);
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(arenas.sweep(), 1);
        assert!(!arenas.is_open("abc"));
        // back: the same arena, from disk
        let a = arenas.enter("abc").unwrap();
        assert_eq!(a.db().read(|r| r.voxels.iter().count()), left);
        drop(a);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_request_never_makes_an_arena() {
        let dir = temp_dir("visit");
        let arenas = Arenas::new(&dir).unwrap();
        assert_eq!(arenas.visit("nope").err(), Some(Refused::Missing));
        assert!(!dir.join("nope").exists());
        drop(arenas.enter("yes").unwrap());
        assert!(arenas.visit("yes").is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn stale_arenas_are_deleted_and_open_or_fresh_ones_kept() {
        let dir = temp_dir("stale");
        let arenas =
            Arenas::with_limits(&dir, 8, Duration::ZERO, Duration::from_millis(100)).unwrap();
        drop(arenas.enter("old").unwrap());
        assert_eq!(arenas.sweep(), 1);
        let held = arenas.enter("held").unwrap();
        // something not an arena's is never touched
        std::fs::write(dir.join("NOTES"), b"x").unwrap();
        assert!(dir.join("old.format").exists());
        std::thread::sleep(Duration::from_millis(150));
        drop(arenas.enter("new").unwrap());
        assert_eq!(arenas.sweep(), 1);
        assert_eq!(arenas.delete_stale(), vec!["old".to_string()]);
        assert!(
            !dir.join("old").exists()
                && !dir.join("old.format").exists()
                && !dir.join("old.used").exists()
        );
        assert!(
            dir.join("new").exists() && dir.join("held").exists() && dir.join("NOTES").exists()
        );
        drop(held);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
