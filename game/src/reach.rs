//! Performance pass, slice 6: a strike reads only the parts it can reach.
//!
//! Each body keeps, per bone, the box of the part-local cells its voxels
//! have held ([`Extents`]): made from a full read the first time a strike
//! places the body, and grown by every voxel written to it since (the
//! store's voxel changes, taken after each commit). A box never shrinks
//! when voxels go, so it always holds every voxel the body has.
//!
//! A strike asks [`reachable`] which parts the blade's swept path can come
//! near: a part is read when any of its bones' boxes, grown by the
//! blade's thickness and [`MARGIN_MM`], meets the box of any stretch of
//! the path (both ends of the blade, and of the forearm behind it, at two
//! samples in a row, carried into the bone's frame). Everything a strike
//! does lands on a voxel the blade met, on another voxel of that voxel's
//! part, or (a round stopped by plate) within two cells of the armour it
//! met; so a part left unread is one the strike could not have touched.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, Weak};

use fold3::schema::{Change, Db, Subscription};

use crate::anatomy::PARTS;
use crate::pose::Placed;
use crate::rig::{self, BONES};
use crate::schema::{Arena, BodyId, VoxelKey, VoxelRow};
use crate::voxels::VOXEL_MM;

/// How much further than the blade's own thickness a part's box is looked
/// for, mm: the farthest any of a strike's effects lands from where the
/// blade met (a round stopped by plate bruises the body's voxels within
/// two cells' diagonal, `2√3` cells, of the armour it met: under 70 mm at
/// 20 mm cells), and a cell more besides.
pub const MARGIN_MM: f64 = 5.0 * VOXEL_MM as f64;

/// A bone's box of part-local cells (lowest, highest), if it has a voxel.
pub type Cells = Option<([i16; 3], [i16; 3])>;

/// Per body, per bone, the box its voxels lie in (see the module docs).
pub struct Extents {
    sub: Subscription<(VoxelKey, Change<VoxelRow>)>,
    boxes: HashMap<BodyId, [Cells; BONES]>,
}

fn grow(boxes: &mut [Cells; BONES], key: &VoxelKey) {
    if usize::from(key.part) >= PARTS.len() {
        return; // never placed
    }
    let c = [key.x, key.y, key.z];
    let b = boxes[rig::bone_of(key.part, key.y)].get_or_insert((c, c));
    for i in 0..3 {
        b.0[i] = b.0[i].min(c[i]);
        b.1[i] = b.1[i].max(c[i]);
    }
}

impl Extents {
    /// Take every committed change queued: a voxel written to a body kept
    /// here grows its bone's box. Called after each commit and before
    /// each use, so the boxes always hold the committed state.
    fn drain(&mut self) {
        while let Ok(Some(commit)) = self.sub.try_recv() {
            for (key, change) in &commit.changes {
                if change.after().is_some()
                    && let Some(b) = self.boxes.get_mut(&key.body)
                {
                    grow(b, key);
                }
            }
        }
    }

    /// `body`'s boxes, if it is kept here.
    pub fn of(&mut self, body: BodyId) -> Option<[Cells; BONES]> {
        self.drain();
        self.boxes.get(&body).copied()
    }

    /// Keep `body` from now on, its boxes those of `placed` (all of its
    /// voxels, read in the transaction that asks).
    pub fn keep(&mut self, body: BodyId, placed: &[Placed]) -> [Cells; BONES] {
        self.drain();
        let mut b: [Cells; BONES] = [None; BONES];
        for p in placed {
            grow(&mut b, &p.key);
        }
        self.boxes.insert(body, b);
        b
    }
}

/// The part a bone's voxels belong to (each bone carries one part's: a
/// leg's shin is its leg's).
fn part_of(bone: usize) -> usize {
    match bone {
        rig::LEFT_SHIN => usize::from(crate::anatomy::LEFT_LEG),
        rig::RIGHT_SHIN => usize::from(crate::anatomy::RIGHT_LEG),
        b => b,
    }
}

/// The time every store's commits have spent taking their voxel changes
/// into the boxes, ns (for the timing aid).
pub static DRAINED_NS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn registry() -> MutexGuard<'static, Vec<(usize, Weak<Mutex<Extents>>)>> {
    static REG: OnceLock<Mutex<Vec<(usize, Weak<Mutex<Extents>>)>>> = OnceLock::new();
    REG.get_or_init(|| Mutex::new(Vec::new()))
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

/// The store's [`Extents`], made the first time it is asked for: it
/// follows the store's voxel changes, taken after every commit (on the
/// committing thread, before the next transaction can start). Found by the
/// address of the store's shared state (on the heap: it does not move
/// with the `Db`); it lives as long as the store (only the store's commit
/// hook holds it), so a store made later at the same address gets its own.
///
/// Lock it only inside a write transaction, and let go before it returns.
pub fn extents(db: &Db<Arena>) -> Arc<Mutex<Extents>> {
    let at = std::ptr::from_ref(&**db.store()).cast::<()>() as usize;
    let mut reg = registry();
    reg.retain(|(_, w)| w.strong_count() > 0);
    if let Some(e) = reg.iter().find(|(a, _)| *a == at).and_then(|(_, w)| w.upgrade()) {
        return e;
    }
    let sub = db.read(|r| r.voxels.subscribe());
    let e = Arc::new(Mutex::new(Extents { sub, boxes: HashMap::new() }));
    let held = e.clone();
    db.raw().on_commit(move |_| {
        let t = std::time::Instant::now();
        held.lock().unwrap_or_else(PoisonError::into_inner).drain();
        DRAINED_NS.fetch_add(t.elapsed().as_nanos() as u64, std::sync::atomic::Ordering::Relaxed);
    });
    reg.push((at, Arc::downgrade(&e)));
    e
}

/// What a blow sweeps (see the module docs): for each stretch of its path,
/// the four points it lies between (in world mm), and how far from them
/// its zones meet a voxel's centre (a cell's half plus the thickest
/// zone's half thickness).
pub struct Swept {
    pub stretches: Vec<[[f64; 3]; 4]>,
    pub reach_mm: f64,
}

/// World mm into the frame of the bone whose rigid matrix is `m` (as the
/// strike's own carving does it).
fn to_local(m: &[f32; 16], w: [f64; 3]) -> [f64; 3] {
    let d = [0, 1, 2].map(|i| w[i] - f64::from(m[12 + i]));
    [0, 1, 2].map(|c| (0..3).map(|r| f64::from(m[4 * c + r]) * d[r]).sum())
}

/// The parts (bit `p` for part `p`) of a body with `boxes`, placed by
/// `bones`, that `swept` can come near: those with a bone whose box, grown
/// by `swept.reach_mm` and [`MARGIN_MM`], meets the box of any stretch
/// carried into that bone's frame. A box that is not finite (a stretch
/// with a point that is not) counts as near.
pub fn reachable(boxes: &[Cells; BONES], bones: &[[f32; 16]; BONES], swept: &Swept) -> u32 {
    let size = f64::from(VOXEL_MM);
    let grow = swept.reach_mm + MARGIN_MM;
    let mut parts = 0u32;
    for (bone, cells) in boxes.iter().enumerate() {
        let Some((lo, hi)) = cells else { continue };
        let part = part_of(bone);
        if parts & (1 << part) != 0 {
            continue;
        }
        let lo = lo.map(|c| f64::from(c) * size - grow);
        let hi = hi.map(|c| f64::from(c) * size + grow);
        let near = swept.stretches.iter().any(|s| {
            let l = s.map(|p| to_local(&bones[bone], p));
            (0..3).all(|i| {
                let a = l.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min);
                let b = l.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max);
                // (NaN anywhere: near)
                !(b < lo[i] || a > hi[i])
            })
        });
        if near {
            parts |= 1 << part;
        }
    }
    parts
}

/// Whether the voxel `key` (a part in `PARTS`) placed by `bones` is
/// within reach of `swept` (as [`reachable`] judges a bone's box, for its
/// one cell).
pub fn voxel_near(key: &VoxelKey, bones: &[[f32; 16]; BONES], swept: &Swept) -> bool {
    if usize::from(key.part) >= PARTS.len() {
        return false;
    }
    let mut boxes: [Cells; BONES] = [None; BONES];
    grow(&mut boxes, key);
    reachable(&boxes, bones, swept) != 0
}

/// Per table and view: its name, rows and a hash of them ([`check::digest`]).
pub type Digest = Vec<(&'static str, usize, u64)>;

/// One line for the check aid's log (`STRIKE_CULL_LOG`, appended), and to
/// stderr.
pub fn log(line: &str) {
    eprintln!("{line}");
    if let Ok(path) = std::env::var("STRIKE_CULL_LOG") {
        use std::io::Write as _;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{line}");
        }
    }
}

/// The check aid (`STRIKE_CULL_CHECK`, see [`checking`]): each strike is
/// first resolved reading every part, its effects read back and the
/// transaction dropped, then resolved as it is kept (reading only the
/// parts it can reach); the two must leave every table and view the same.
pub mod check {
    use std::fmt::Write as _;
    use std::hash::Hasher;

    use crate::schema::ArenaRead;

    struct Sink(std::hash::DefaultHasher);

    impl std::fmt::Write for Sink {
        fn write_str(&mut self, s: &str) -> std::fmt::Result {
            self.0.write(s.as_bytes());
            Ok(())
        }
    }

    /// Per table and view of `r`: its name, rows, and a hash of every row
    /// in key order.
    pub fn digest(r: &ArenaRead<'_>) -> fold3::Result<super::Digest> {
        let mut out = Vec::new();
        macro_rules! rows {
            ($($t:ident),* $(,)?) => {$(
                let mut h = Sink(std::hash::DefaultHasher::new());
                let mut n = 0;
                for row in r.$t.iter() {
                    let row = row?;
                    let _ = write!(h, "{row:?};");
                    n += 1;
                }
                out.push((stringify!($t), n, h.0.finish()));
            )*};
        }
        macro_rules! cells {
            ($($t:ident),* $(,)?) => {$(
                let mut h = Sink(std::hash::DefaultHasher::new());
                let _ = write!(h, "{:?}", r.$t.get()?);
                out.push((stringify!($t), 1, h.0.finish()));
            )*};
        }
        rows!(
            bodies, ports, elements, voxels, baseline, tuning, materials, kind_materials, item_materials,
            weapons, attacks, strikes, signal, pieces, wounds, paint_body, paint_arena, paint_place, holds,
            stance, items, item_voxels, suits, breaks, shut, deaths, clashes, guards, moves, blood, down,
            wakes, harms, profiles, vitals, wraps, pains, warmth, run_weather, retches, breaths, draws,
            loosed, bows, pulls, straps, shed, throws, place_changes, water, sluice, drowning, fires,
            smoke, item_fire, burning, choking, fire_clock, mechs, grid_cells, grid_clock, intact,
            bone_ok, part_works, organs, organ_ok, brain_sound, brain_half, caps, paint_cells, paint_faces, held_by,
        );
        cells!(format, next_body);
        Ok(out)
    }
}

/// Whether strikes run the check aid: `STRIKE_CULL_CHECK=1` (each strike
/// resolved reading every part first, then as kept, and compared; the
/// result to stderr and to `STRIKE_CULL_LOG` if set) or `2` (the same,
/// with the every-part pass run twice: a control).
pub fn checking() -> u8 {
    static ON: OnceLock<u8> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("STRIKE_CULL_CHECK").ok().and_then(|v| v.parse().ok()).unwrap_or(0))
}

/// Whether this strike reads only the parts it can reach: yes, unless the
/// server was started with `STRIKE_CULL=0` (every part, as before slice
/// 6), or `STRIKE_CULL=alt` (every other strike: before and after measured
/// side by side in one match).
pub fn culling() -> bool {
    static ON: OnceLock<u8> = OnceLock::new();
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    match *ON.get_or_init(|| match std::env::var("STRIKE_CULL").as_deref() {
        Ok("0") => 0,
        Ok("alt") => 2,
        _ => 1,
    }) {
        0 => false,
        2 => N.fetch_add(1, std::sync::atomic::Ordering::Relaxed) % 2 == 0,
        _ => true,
    }
}

/// Whether each strike's writer time is printed (`STRIKE_TIMES=1`).
pub fn timing() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("STRIKE_TIMES").is_ok_and(|v| v == "1"))
}
