//! Firearms (ranged, part 3, slice 1: the pistol and the round in a body;
//! the design is `docs/superpowers/specs/2026-12-07-ranged-part-3-design.md`,
//! section 6, after the bow's `2026-12-03-ranged-bow-design.md`, whose
//! flight, landing and hit it shares).
//!
//! - **The things.** A gun is an item of a weapon row with a [`GUNS`] row
//!   (its muzzle speed, magazine and cycle; data, not stored). Each gun
//!   carries its rounds as real items at `Place::Quiver { bow: gun, slot }`:
//!   slots `0..mag` are loaded, the slots after them its spare rounds (two
//!   more loads, carried with the gun), so the rounds go wherever the gun
//!   goes. Guns and rounds take ids from [`FIRST`] (above the torches' and
//!   pots'); the guns hang at rack places [`PLACES`].
//! - **Firing** ([`fire`]): the body holds the gun in a hand that grasps,
//!   is able, is not reloading, the gun is ready and the round is
//!   loaded. It leaves at the gun's speed along
//!   the look, plus the shooter's own motion (held to a run). It is
//!   `Place::Flying` with a `loosed` row, as an arrow: the browser flies
//!   it and reports what it meets; the server judges the hit as a strike
//!   with the round as the weapon (`crate::strike::apply_shot`).
//! - **Reloading** ([`reload_start`], [`reload_done`], [`reload_stop`]):
//!   R pressed with the gun in hand (it runs to the end on its own), `gun.reload_ms`; the spare rounds fill
//!   the empty loaded slots. The start is stamped in the body's `draws`
//!   row (as a draw or a wind-up is: one thing a body is busy with); the
//!   next shot's time is its `ready_ms`.
//! - A round fired is spent: where it comes to rest it stays
//!   (`Place::Stuck`), and is never fetched or fired again. `R` puts both
//!   guns home, loaded, with their spares ([`seed`]).

use fold3::schema::Db;

use crate::bodies::{self, LEFT, RIGHT};
#[cfg(test)]
use crate::bodies::{CLONE, PLAYER};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Draw, ItemId, ItemRow, Loosed, Place};

/// The pistol's weapon row.
pub const PISTOL: &str = "pistol";
/// The pistol's round's weapon row.
pub const ROUND: &str = "round";
/// (Slice 3) The revolver's weapon row, and its heavier round's.
pub const REVOLVER: &str = "revolver";
pub const HEAVY_ROUND: &str = "heavy-round";
/// (Slice 3) The rifle's weapon row, and its round's.
pub const RIFLE: &str = "rifle";
pub const RIFLE_ROUND: &str = "rifle-round";
/// (Shellshock, from Blocks) a pump shotgun firing eight pellets a shell,
/// and a carbine with a 60-round magazine; no rack place (kits only).
pub const SHOTGUN: &str = "shotgun";
pub const PELLET: &str = "pellet";
pub const CARBINE: &str = "carbine";
pub const CARBINE_ROUND: &str = "carbine-round";
/// (Modern guns, slice 1: `docs/superpowers/specs/2026-12-16-modern-guns-
/// design.md`) seven bullet guns, kits only, and their new rounds.
pub const SNIPER: &str = "sniper";
pub const SNIPER_ROUND: &str = "sniper-round";
pub const GATLING: &str = "gatling";
pub const HAND_CANNON: &str = "hand-cannon";
pub const CANNON_ROUND: &str = "cannon-round";
pub const BURST_RIFLE: &str = "burst-rifle";
pub const LMG: &str = "lmg";
pub const SLUG_GUN: &str = "slug-gun";
pub const SLUG: &str = "slug";
pub const SMG: &str = "smg";
/// (Modern guns, slice 2a) the charge pistol, its battery's cell (a tap's
/// bolt) and the overcharged bolt a cell becomes when it is fired charged.
pub const CHARGE_PISTOL: &str = "charge-pistol";
pub const CELL: &str = "cell";
pub const OVERCHARGE: &str = "overcharge";
/// (Modern guns, slice 2b) the beam gun and its pulse: a held stream of
/// cells, each flown as a fast, heavy pulse that bores through whatever it
/// meets, bodies and the place alike, and sears the edges.
pub const BEAM: &str = "beam";
pub const BEAM_PULSE: &str = "beam-pulse";
/// Guns taken out of play until they are redone (the owner, 2026-12-17:
/// a bot with the beam froze whole Shellshock matches): their kits are
/// offered to no one and drawn by no bot ([`crate::kits::in_play`]); the
/// code stays. Empty this to bring them back.
pub const OUT_OF_PLAY: [&str; 1] = [BEAM];

/// Whether `weapon` is a gun taken out of play ([`OUT_OF_PLAY`]).
pub fn out_of_play(weapon: &str) -> bool {
    OUT_OF_PLAY.contains(&weapon)
}
/// (Modern guns, slice 3) the grenade launcher and its grenade: a slow,
/// arcing round that bursts where it lands (`blast::burst`).
pub const GRENADE_LAUNCHER: &str = "grenade-launcher";
pub const GRENADE: &str = "grenade";
/// (Modern guns, slice 4) the flamethrower and its fuel: a stream of
/// burning globs of oil that spill and burn where they land
/// (`blast::douse`).
pub const FLAMETHROWER: &str = "flamethrower";
pub const NAPALM: &str = "napalm";
/// The first id a gun or a round takes: the guns, then their rounds.
pub const FIRST: ItemId = 1 << 23;
/// The rack places of the guns, by [`GUNS`] row, the player's then the
/// clone's: the pistols 58, 59 (slice 1), the revolvers 60, 61 and the
/// rifles 62, 63 (slice 3).
pub const PLACES: [u8; 6] = [58, 59, 60, 61, 62, 63];
/// (Faster networking) The most a shot may come before its gun has cycled,
/// ms: the jitter of its line on the way up (a third of the cycle at most).
pub const EARLY_MOST_MS: u64 = 40;
/// The most the shooter's own motion may add to a round, mm/s (a run).
pub const RUN_MOST_MM_S: i64 = 8000;

/// A gun's own data, by its weapon row (data, not stored: [`GUNS`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GunRow {
    /// The round it fires (a weapon row).
    pub round: &'static str,
    /// The speed a round leaves the muzzle at, mm/s.
    pub speed_mm_s: i32,
    /// Rounds loaded.
    pub mag: u8,
    /// Spare rounds carried with it.
    pub spare: u8,
    /// Sustained time between shots, ms.
    pub cycle_ms: i32,
    /// How hard a shot kicks the look up, mrad, for the default body
    /// with the gun in one hand (the browser's recoil; the server keeps
    /// it only to send it).
    pub kick_mrad: i32,
    /// Held, it fires again at its cycle (the rifle).
    pub auto: bool,
    /// (Slice 3) ms to load one round, one at a time (the revolver: a
    /// stopped reload keeps what it loaded); 0: a whole load in
    /// `gun.reload_ms`.
    pub round_ms: i32,
    /// (Shellshock) Rounds that leave together on one pull (a shotgun's
    /// pellets): its loaded slots are `mag` of them, `pellets` a shell; the
    /// cycle starts once a shell's last has gone, and a round-at-a-time
    /// reload puts in a shell's worth.
    pub pellets: u8,
    /// (Shellshock, from Blocks: the browser's, sent with the row) the cone
    /// a round leaves in from the hip, mrad (half-angle); grown this much
    /// by each shot, to at most `bloom_most_mrad` (it cools in the browser).
    pub spread_mrad: i32,
    pub bloom_mrad: i32,
    pub bloom_most_mrad: i32,
    /// (Modern guns) ms to reload a whole load; 0: the `gun.reload_ms`
    /// knob's.
    pub reload_ms: i32,
    /// (Modern guns) It fires only held in both hands (the hand cannon).
    pub two_hand: bool,
    /// (Modern guns, the page's, sent with the row) rounds a pull fires
    /// `cycle_ms` apart (the burst rifle), then `rest_ms` before the next
    /// pull; 0 or 1: one.
    pub burst: u8,
    pub rest_ms: i32,
    /// (Modern guns, the page's) ms the gun turns, held, before its first
    /// round (the gatling).
    pub spin_ms: i32,
    /// (Modern guns, the page's) how far F zooms with it, per mille; 0:
    /// the page's own.
    pub zoom_pm: i32,
    /// (Modern guns, the page's) the cone aimed down the sight, per mille
    /// of the hip's; 0: the page's own (the sniper's is far tighter).
    pub aimed_pm: i32,
    /// (Modern guns, slice 2a) Its rounds are a battery's cells: spent, they
    /// come back to it one at a time ([`recharge`]).
    pub battery: bool,
    /// (Slice 2a, the page's but for the cost) held this long, a pull
    /// fires overcharged, spending `charge_cells` cells in one bolt.
    pub charge_ms: i32,
    pub charge_cells: u8,
    /// (Slice 2a, the page's) taps in quick succession before it vents,
    /// and how long a vent (or an overcharge's overheat) lasts, ms.
    pub vent_shots: u8,
    pub vent_ms: i32,
}

/// (Modern guns) The new fields as the older rows have them.
const PLAIN: GunRow = GunRow {
    round: ROUND,
    speed_mm_s: 0,
    mag: 0,
    spare: 0,
    cycle_ms: 0,
    kick_mrad: 0,
    auto: false,
    round_ms: 0,
    pellets: 1,
    spread_mrad: 0,
    bloom_mrad: 0,
    bloom_most_mrad: 0,
    reload_ms: 0,
    two_hand: false,
    burst: 1,
    rest_ms: 0,
    spin_ms: 0,
    zoom_pm: 0,
    aimed_pm: 0,
    battery: false,
    charge_ms: 0,
    charge_cells: 0,
    vent_shots: 0,
    vent_ms: 0,
};

/// Every gun row: the pistol (a semi-automatic, one hand, fifteen 8 g
/// rounds at 360 m/s, a shot a press); (slice 3) the revolver (one hand,
/// six 10 g rounds at 440 m/s, loaded a round at a time); the rifle (two
/// hands, thirty 11 g rounds at 850 m/s, held for 12 a second).
pub const GUNS: [(&str, GunRow); 16] = [
    (
        PISTOL,
        GunRow {
            round: ROUND,
            speed_mm_s: 360_000,
            mag: 15,
            spare: 30,
            cycle_ms: 120,
            kick_mrad: 60,
            auto: false,
            round_ms: 0,
            pellets: 1,
            spread_mrad: 10,
            bloom_mrad: 6,
            bloom_most_mrad: 40,
            ..PLAIN
        },
    ),
    (
        REVOLVER,
        GunRow {
            round: HEAVY_ROUND,
            speed_mm_s: 440_000,
            mag: 6,
            spare: 18,
            cycle_ms: 250,
            kick_mrad: 120,
            auto: false,
            round_ms: 500,
            pellets: 1,
            spread_mrad: 8,
            bloom_mrad: 14,
            bloom_most_mrad: 45,
            ..PLAIN
        },
    ),
    (
        RIFLE,
        GunRow {
            round: RIFLE_ROUND,
            speed_mm_s: 850_000,
            mag: 30,
            spare: 60,
            cycle_ms: 83,
            kick_mrad: 50,
            auto: true,
            round_ms: 0,
            pellets: 1,
            spread_mrad: 6,
            bloom_mrad: 4,
            bloom_most_mrad: 40,
            ..PLAIN
        },
    ),
    (
        // (Shellshock) a pump shotgun: two hands, six shells of eight 3 g
        // pellets at 400 m/s, a pump between shots, a shell in at a time
        SHOTGUN,
        GunRow {
            round: PELLET,
            speed_mm_s: 400_000,
            mag: 48,
            spare: 144,
            cycle_ms: 700,
            kick_mrad: 150,
            auto: false,
            round_ms: 450,
            pellets: 8,
            spread_mrad: 45,
            bloom_mrad: 10,
            bloom_most_mrad: 30,
            ..PLAIN
        },
    ),
    (
        // (Shellshock, Blocks' carbine) two hands, sixty 4.5 g rounds at
        // 750 m/s, held for 10 a second
        CARBINE,
        GunRow {
            round: CARBINE_ROUND,
            speed_mm_s: 750_000,
            mag: 60,
            spare: 120,
            cycle_ms: 100,
            kick_mrad: 32,
            auto: true,
            round_ms: 0,
            pellets: 1,
            spread_mrad: 7,
            bloom_mrad: 4,
            bloom_most_mrad: 40,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a heavy bolt-action rifle: five 42 g rounds at
        // 880 m/s (~16 kJ, four rifles' worth), a hard kick, lost from the
        // hip but dead true down its scope (six times)
        SNIPER,
        GunRow {
            round: SNIPER_ROUND,
            speed_mm_s: 880_000,
            mag: 5,
            spare: 25,
            cycle_ms: 1400,
            kick_mrad: 320,
            spread_mrad: 22,
            bloom_mrad: 20,
            bloom_most_mrad: 60,
            reload_ms: 3000,
            zoom_pm: 6000,
            aimed_pm: 25,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a rotary gun: it spins up before it fires, then
        // pours rifle rounds at 33 a second from a 150-round belt (and 100
        // more), a long reload
        GATLING,
        GunRow {
            round: RIFLE_ROUND,
            speed_mm_s: 850_000,
            mag: 150,
            spare: 100,
            cycle_ms: 30,
            kick_mrad: 22,
            auto: true,
            spread_mrad: 14,
            bloom_mrad: 2,
            bloom_most_mrad: 50,
            reload_ms: 6000,
            spin_ms: 600,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a heavy handgun firing a 20 g hollow point at
        // 460 m/s (~2.1 kJ); it fires only in both hands
        HAND_CANNON,
        GunRow {
            round: CANNON_ROUND,
            speed_mm_s: 460_000,
            mag: 5,
            spare: 20,
            cycle_ms: 400,
            kick_mrad: 260,
            spread_mrad: 8,
            bloom_mrad: 25,
            bloom_most_mrad: 60,
            reload_ms: 2400,
            two_hand: true,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a burst rifle: three rifle rounds a pull 55 ms
        // apart, a third of a second between bursts, a tight cone
        BURST_RIFLE,
        GunRow {
            round: RIFLE_ROUND,
            speed_mm_s: 850_000,
            mag: 36,
            spare: 72,
            cycle_ms: 55,
            kick_mrad: 30,
            spread_mrad: 3,
            bloom_mrad: 5,
            bloom_most_mrad: 25,
            burst: 3,
            rest_ms: 330,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a drum-fed light machine gun: 100 rifle rounds at
        // 11 a second, steadier than the gatling, a long reload
        LMG,
        GunRow {
            round: RIFLE_ROUND,
            speed_mm_s: 850_000,
            mag: 100,
            spare: 100,
            cycle_ms: 90,
            kick_mrad: 40,
            auto: true,
            spread_mrad: 9,
            bloom_mrad: 3,
            bloom_most_mrad: 35,
            reload_ms: 5500,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a pump gun firing one solid 28 g slug a shell at
        // 480 m/s (~3.2 kJ): what pellets cannot break, it does
        SLUG_GUN,
        GunRow {
            round: SLUG,
            speed_mm_s: 480_000,
            mag: 6,
            spare: 24,
            cycle_ms: 750,
            kick_mrad: 200,
            round_ms: 500,
            spread_mrad: 6,
            bloom_mrad: 15,
            bloom_most_mrad: 40,
            ..PLAIN
        },
    ),
    (
        // (Modern guns) a machine pistol: forty pistol rounds at 25 a
        // second, wild from the hip
        SMG,
        GunRow {
            round: ROUND,
            speed_mm_s: 380_000,
            mag: 40,
            spare: 80,
            cycle_ms: 40,
            kick_mrad: 22,
            auto: true,
            spread_mrad: 14,
            bloom_mrad: 3,
            bloom_most_mrad: 55,
            reload_ms: 1600,
            ..PLAIN
        },
    ),
    (
        // (Modern guns, slice 2a) an energy pistol on a battery of forty
        // cells: taps fire quick glowing bolts that sear; held 1.2 s, an
        // overcharged bolt of five cells that breaks armour, then it
        // overheats. A bolt is a heavy, slow glob (its energy is its mass
        // at its speed: the matter rules' measure)
        CHARGE_PISTOL,
        GunRow {
            round: CELL,
            speed_mm_s: 70_000,
            mag: 40,
            spare: 40,
            cycle_ms: 160,
            kick_mrad: 25,
            spread_mrad: 6,
            bloom_mrad: 4,
            bloom_most_mrad: 30,
            reload_ms: 1800,
            battery: true,
            charge_ms: 1200,
            charge_cells: 5,
            vent_shots: 9,
            vent_ms: 1500,
            ..PLAIN
        },
    ),
    (
        // (Modern guns, slice 2b) the beam: held, a stream of twenty pulses
        // a second off a battery of sixty cells (three seconds of beam).
        // Each pulse is fast and heavy enough to bore straight through a
        // body and cut out each block it crosses (`matter::beam_cut`)
        BEAM,
        GunRow {
            round: BEAM_PULSE,
            speed_mm_s: 1_500_000,
            mag: 60,
            spare: 60,
            cycle_ms: 50,
            kick_mrad: 2,
            spread_mrad: 1,
            bloom_mrad: 0,
            bloom_most_mrad: 0,
            auto: true,
            reload_ms: 2200,
            two_hand: true,
            battery: true,
            ..PLAIN
        },
    ),
    (
        // (Modern guns, slice 3) a grenade launcher in both hands: six
        // grenades in its cylinder, lobbed slow (75 m/s) so they arc; each
        // bursts where it lands, knocking out the place round it and
        // striking the bodies near it (`blast`)
        GRENADE_LAUNCHER,
        GunRow {
            round: GRENADE,
            speed_mm_s: 75_000,
            mag: 6,
            spare: 12,
            cycle_ms: 650,
            kick_mrad: 70,
            spread_mrad: 6,
            bloom_mrad: 6,
            bloom_most_mrad: 30,
            reload_ms: 3600,
            two_hand: true,
            ..PLAIN
        },
    ),
    (
        // (Modern guns, slice 4) a flamethrower in both hands: held, a
        // stream of twenty-five burning globs a second off a tank of a
        // hundred (four seconds); each lands as spilt oil, alight, that
        // burns on for its fuel; a body it splashes is oiled and catches
        FLAMETHROWER,
        GunRow {
            round: NAPALM,
            speed_mm_s: 18_000,
            mag: 100,
            spare: 100,
            cycle_ms: 40,
            kick_mrad: 1,
            spread_mrad: 35,
            bloom_mrad: 0,
            bloom_most_mrad: 0,
            auto: true,
            reload_ms: 3000,
            two_hand: true,
            ..PLAIN
        },
    ),
];

/// (Slice 3) Whether round `weapon` opens up in flesh (a hollow point:
/// the pistol's and the revolver's), not a full-jacketed rifle round.
pub fn hollow(weapon: &str) -> bool {
    weapon == ROUND || weapon == HEAVY_ROUND || weapon == CANNON_ROUND
}

/// The gun row of weapon `weapon`, if it is a gun.
pub fn row(weapon: &str) -> Option<GunRow> {
    GUNS.iter().find(|(w, _)| *w == weapon).map(|(_, g)| *g)
}

/// Whether `weapon` is a gun.
pub fn is_gun(weapon: &str) -> bool {
    row(weapon).is_some()
}

/// Whether `weapon` is a round.
pub fn is_round(weapon: &str) -> bool {
    weapon == OVERCHARGE || GUNS.iter().any(|(_, g)| g.round == weapon)
}

/// (Modern guns, slice 2a) Whether round `weapon` is energy: it sears what
/// it meets (Blocks' Beam): its wound is burnt, not cut, so it does not
/// bleed, and what it crushes round its track is charred.
pub fn sears(weapon: &str) -> bool {
    weapon == CELL || weapon == OVERCHARGE || weapon == BEAM_PULSE
}

/// The `gun.*` knobs the server reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// ms to reload.
    pub reload_ms: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs { reload_ms: crate::tuning::value_in(r, "gun.reload_ms")? / 1000 })
    }
}

/// Every gun's and round's row as a fresh arena has them: the player's
/// gun at [`FIRST`] on place 58, the clone's at `FIRST + 1` on place 59,
/// each with its magazine loaded and its spares (the player's rounds
/// first, then the clone's).
pub fn spawn_rows() -> Vec<(ItemId, ItemRow)> {
    // (each gun row's block of ids in turn: its two guns, then their
    // rounds; the pistols' first, as slice 1 numbered them)
    let mut out = Vec::new();
    let mut base = FIRST;
    for (n, (weapon, g)) in GUNS.iter().take(PLACES.len() / 2).enumerate() {
        let places = &PLACES[2 * n..2 * n + 2];
        for (i, &place) in places.iter().enumerate() {
            out.push((base + i as ItemId, ItemRow { weapon: (*weapon).into(), home: i32::from(place), at: Place::Rack(place) }));
        }
        let per = ItemId::from(g.mag) + ItemId::from(g.spare);
        for i in 0..places.len() {
            for slot in 0..(g.mag + g.spare) {
                out.push((
                    base + places.len() as ItemId + i as ItemId * per + ItemId::from(slot),
                    ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: base + i as ItemId, slot } },
                ));
            }
        }
        base += places.len() as ItemId * (1 + per);
    }
    out
}

pub fn seed(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    // (the gun range: its racks hang guns, magazines and speedloaders in
    // every place the ring hangs a blade, a bow or a javelin)
    if crate::place::is_range() {
        return seed_block(tx, FIRST, KIT_FIRST, range_rows());
    }
    // (slice 6: the knives' and javelins' ids above the guns' are hurl's)
    // (deathmatch, slice 1: the hall's racks hang no firearms)
    // (shellshock: the kits' guns, from KIT_FIRST, are no rack's: a duel's
    // R takes them back; the hall's matches keep them through a restart)
    if crate::place::is_hall() {
        return seed_block(tx, FIRST, KIT_FIRST, Vec::new());
    }
    seed_block(tx, FIRST, crate::hurl::FIRST, spawn_rows())
}

/// (The gun range) What hangs on the player's rack, by place: the first
/// row the five guns, the second and third rows the magazines, the wall
/// past the guns the speedloaders and two more pistol magazines, the bow's
/// place and the longbow's and crossbow's the long guns again. The
/// opponent's rack hangs the same, mirrored ([`mirror`]).
pub const RANGE_STOCK: [(u8, &str); 35] = [
    (0, PISTOL),
    (1, REVOLVER),
    (2, CARBINE),
    (3, RIFLE),
    (4, SHOTGUN),
    (5, RIFLE),
    (6, CARBINE),
    (7, REVOLVER),
    (8, PISTOL),
    (18, "pistol-mag"),
    (19, "pistol-mag"),
    (20, "pistol-mag"),
    (21, "rifle-mag"),
    (22, "rifle-mag"),
    (23, "rifle-mag"),
    (24, "carbine-mag"),
    (25, "carbine-mag"),
    (26, "carbine-mag"),
    (36, SHOTGUN),
    (48, "pistol-mag"),
    (49, "rifle-mag"),
    (50, "rifle-mag"),
    (51, "carbine-mag"),
    (52, "carbine-mag"),
    (58, PISTOL),
    (60, REVOLVER),
    (62, RIFLE),
    (64, SHOTGUN),
    (66, CARBINE),
    (68, "speedloader"),
    (70, "speedloader"),
    (72, "speedloader"),
    (74, "speedloader"),
    (76, "pistol-mag"),
    (78, "pistol-mag"),
];

/// The opponent's rack place that mirrors the player's `place`: the rows'
/// copies (0..9 → 9..18, 18..27 → 27..36, 48..53 → 53..58), the bows' 36
/// → 37, and on the gun wall each even place's odd neighbour.
pub fn mirror(place: u8) -> u8 {
    match place {
        0..=8 | 18..=26 => place + 9,
        48..=52 => place + 5,
        _ => place + 1,
    }
}

/// (The gun range) The range's rack rows: [`RANGE_STOCK`] on both racks,
/// each gun loaded (a gun fed by magazines or a speedloader with no spares
/// of its own: they hang beside it; the shotgun with its spare shells),
/// each magazine full.
pub fn range_rows() -> Vec<(ItemId, ItemRow)> {
    let mut out = Vec::new();
    let mut id = FIRST;
    for (place, name) in RANGE_STOCK.iter().map(|&(p, n)| (p, n)).chain(RANGE_STOCK.iter().map(|&(p, n)| (mirror(p), n))) {
        let at = id;
        id += 1;
        out.push((at, ItemRow { weapon: name.into(), home: i32::from(place), at: Place::Rack(place) }));
        let (round, n) = match (row(name), gun_of_mag(name).and_then(row)) {
            (Some(g), _) => (g.round, g.mag + if mag_of(name).is_some() { 0 } else { g.spare }),
            (None, Some(g)) => (g.round, g.mag),
            _ => continue,
        };
        for slot in 0..n {
            out.push((id, ItemRow { weapon: round.into(), home: -1, at: Place::Quiver { bow: at, slot } }));
            id += 1;
        }
    }
    out
}

/// (Shellshock) The first id of a gun given by a kit (the guns-only mode's
/// bodies) and its rounds: above the racks' guns, below hurl's, so
/// [`rounds`] knows them and [`seed`] leaves them be.
pub const KIT_FIRST: ItemId = FIRST + (1 << 20);

/// (Shellshock) A fresh `weapon` (a gun) in `body`'s `hand`, loaded, with
/// its spares, on the next free ids from [`KIT_FIRST`] (after the last
/// given: a dead body's gun lies where it fell). Returns the gun's id.
pub fn arm(tx: &mut ArenaWrite<'_>, body: BodyId, weapon: &str, hand: u8) -> fold3::Result<ItemId> {
    let Some(g) = row(weapon) else { return refuse(format!("{weapon} is not a gun")) };
    let gun = free_kit(tx)?;
    let n = ItemId::from(g.mag) + ItemId::from(g.spare);
    if gun + n >= crate::hurl::FIRST {
        return refuse("no ids left for a kit's gun".into());
    }
    make_loaded(tx, gun, weapon, g, Place::Held { body, hand })?;
    Ok(gun)
}

/// Gun `weapon` (row `g`) written whole as item `gun` at `at`, loaded,
/// with its spares on the ids just after it (`gun + 1 ..= gun + mag +
/// spare`): a kit's gun, and (Shellshock) one lying about the yard.
pub fn make_loaded(tx: &mut ArenaWrite<'_>, gun: ItemId, weapon: &str, g: GunRow, at: Place) -> fold3::Result<()> {
    tx.items.upsert(gun, ItemRow { weapon: weapon.into(), home: -1, at })?;
    crate::items::restore(tx, gun, weapon)?;
    for slot in 0..(g.mag + g.spare) {
        let id = gun + 1 + ItemId::from(slot);
        // (modern guns, slice 2a: a battery's cells know their gun, to come
        // back to it spent)
        let home = if g.battery { i32::try_from(gun).unwrap_or(-1) } else { -1 };
        tx.items.upsert(id, ItemRow { weapon: g.round.into(), home, at: Place::Quiver { bow: gun, slot } })?;
        crate::items::restore(tx, id, g.round)?;
    }
    Ok(())
}

/// (Shellshock, an ammo box taken) Gun `gun`'s spare rounds made whole
/// (every empty spare slot filled, on kit ids past every committed one):
/// how many went in. A battery's gun takes none (it charges itself).
pub fn top_up(tx: &mut ArenaWrite<'_>, gun: ItemId) -> fold3::Result<usize> {
    let Some(g) = tx.items.get(&gun)?.and_then(|i| row(&i.weapon)) else { return Ok(0) };
    if g.battery {
        return Ok(0);
    }
    let mut next = free_kit(tx)?;
    let r = tx.read();
    let have = rounds(&r, gun)?;
    drop(r);
    let mut n = 0;
    for slot in g.mag..g.mag + g.spare {
        if !have.iter().any(|(s, _)| *s == slot) {
            tx.items.upsert(next, ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: gun, slot } })?;
            crate::items::restore(tx, next, g.round)?;
            next += 1;
            n += 1;
        }
    }
    Ok(n)
}

/// The rows `want` written whole in ids `from..to`, and no other row there
/// (a held one's hands go free): the guns', and (slice 6) the knives' and
/// javelins'.
pub fn seed_block(tx: &mut ArenaWrite<'_>, from: ItemId, to: ItemId, want: Vec<(ItemId, ItemRow)>) -> fold3::Result<()> {
    let have: Vec<ItemId> = tx.read().items.range(from..to).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<_>>()?;
    for id in have {
        if !want.iter().any(|(w, _)| *w == id) {
            for key in bodies::FIGHTERS.flat_map(|b| [(b, LEFT), (b, RIGHT)]) {
                if tx.holds.get(&key)? == Some(id) {
                    tx.holds.remove(&key)?;
                }
            }
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    for (id, row) in want {
        match tx.items.get(&id)? {
            Some(had) if had == row => {}
            Some(had) => {
                if let Place::Held { body, .. } = had.at {
                    for hand in [LEFT, RIGHT] {
                        if tx.holds.get(&(body, hand))? == Some(id) {
                            tx.holds.remove(&(body, hand))?;
                        }
                    }
                }
                tx.items.upsert(id, row.clone())?;
            }
            None => tx.items.upsert(id, row.clone())?,
        }
        crate::items::restore(tx, id, &row.weapon)?;
    }
    Ok(())
}

/// The gun `body` holds (in either hand: the right first), the hand, and
/// its row, read with this transaction's writes.
pub fn held(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, u8, GunRow)>> {
    for hand in [RIGHT, LEFT] {
        if let Some(item) = tx.holds.get(&(body, hand))?
            && let Some(it) = tx.items.get(&item)?
            && let Some(g) = row(&it.weapon)
        {
            return Ok(Some((item, hand, g)));
        }
    }
    Ok(None)
}

/// The guns `body` holds, the right hand's first: one, or (two guns at
/// once, 2026-12-24) a one-handed gun in each hand.
pub fn both(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<(ItemId, u8, GunRow)>> {
    let mut out: Vec<(ItemId, u8, GunRow)> = Vec::new();
    for hand in [RIGHT, LEFT] {
        if let Some(item) = tx.holds.get(&(body, hand))?
            && let Some(it) = tx.items.get(&item)?
            && let Some(g) = row(&it.weapon)
            && !out.iter().any(|(i, ..)| *i == item)
        {
            out.push((item, hand, g));
        }
    }
    Ok(out)
}

/// Of the guns `body` holds, the one in `hand`, else (none said, or no
/// gun there) [`held`]'s.
fn held_in(tx: &ArenaWrite<'_>, body: BodyId, hand: Option<u8>) -> fold3::Result<Option<(ItemId, u8, GunRow)>> {
    let guns = both(tx, body)?;
    Ok(guns.iter().find(|(_, h, _)| Some(*h) == hand).or(guns.first()).copied())
}

/// The `draws` row that times the shots of `body`'s left hand while the
/// other holds a gun too, so that each fires at its own cycle: a key no
/// body has. (A reload, a draw or a wind-up is the body's own row.)
pub const fn left_key(body: BodyId) -> BodyId {
    body | 1 << 31
}

fn round_slot(gun: ItemId, id: ItemId, at: &Place) -> Option<u8> {
    match *at {
        Place::Quiver { bow, slot } if bow == gun && (FIRST..crate::hurl::FIRST).contains(&id) => Some(slot),
        _ => None,
    }
}

/// The rounds in `gun`, (slot, round), by slot, as committed in `r`: the
/// loaded ones are those under its `mag`.
pub fn rounds(r: &ArenaRead<'_>, gun: ItemId) -> fold3::Result<Vec<(u8, ItemId)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items in it, not every item)
    for (id, i) in crate::items::held(r, crate::schema::Holder::Item(gun))? {
        if let Some(slot) = round_slot(gun, id, &i.at) {
            out.push((slot, id));
        }
    }
    out.sort_unstable();
    Ok(out)
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not fire: {e}"),
    }
}

/// Why `body` cannot fire or reload now with its gun in `hand`, if it
/// cannot: a fighter, alive and awake, that hand grasps, and it is not
/// knocked open, blocking, clashed, flinched, retching, moving an item or
/// mid-swing.
/// (Crippling) Whether `body` has a leg that does not stand or a hand that
/// does not grasp.
fn crippled(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    use crate::caps::{GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT};
    let (_, held) = crate::caps::read(r, body)?;
    Ok([GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT].iter().any(|b| held & (1 << b) == 0))
}

fn unable(r: &ArenaRead<'_>, body: BodyId, hand: u8, now_ms: u64) -> fold3::Result<Option<String>> {
    if !bodies::is_fighter(body) {
        return Ok(Some(format!("body {body} is no fighter")));
    }
    let (_, held) = crate::caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(crate::caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(crate::caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    if !has(if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT }) {
        return Ok(Some("the gun's hand does not grasp".into()));
    }
    if let Some(g) = r.guards.get(&body)? {
        if now_ms < g.open_until_ms {
            return Ok(Some("opened".into()));
        }
        if g.since_ms != 0 {
            return Ok(Some("blocking".into()));
        }
    }
    if r.clashes.get(&body)?.is_some_and(|s| now_ms < s.until_ms) {
        return Ok(Some("clashed".into()));
    }
    if crate::pain::flinched(r, body, now_ms)? {
        return Ok(Some("flinched".into()));
    }
    if crate::organs::retching(r, body, now_ms)? {
        return Ok(Some("retching".into()));
    }
    if r.moves.get(&body)?.is_some_and(|m| now_ms < m.until_ms) {
        return Ok(Some("stowing or drawing".into()));
    }
    if crate::strike::recovered_at(r, body, now_ms)?.is_some_and(|t| now_ms < t) {
        return Ok(Some("mid-swing".into()));
    }
    Ok(None)
}

/// A shot as the browser asks it (`fire <body> <round> <from> <dir>
/// <velocity>`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fire {
    pub body: BodyId,
    pub round: ItemId,
    /// Where the round leaves from (the muzzle), mm.
    pub from: [i32; 3],
    /// The way it leaves (the look), a unit vector × 1000.
    pub dir: [i32; 3],
    /// The shooter's own velocity, mm/s.
    pub body_mm_s: [i32; 3],
    /// (Modern guns, slice 2a) fired charged: a battery gun spends
    /// `charge_cells` cells, the round going as an [`OVERCHARGE`].
    pub charged: bool,
}

/// Use server arrival times. A shot may arrive up to a third of a cycle
/// early, but every accepted shot advances the deadline by a full cycle.
fn next_ready_ms(g: &GunRow, due: u64, now: u64) -> Option<u64> {
    let cycle = g.cycle_ms.max(0) as u64;
    if now.saturating_add((cycle / 3).min(EARLY_MOST_MS)) < due {
        return None;
    }
    // gunInput fires on the first frame after each deadline. Re-anchoring
    // on every late frame accumulates drift until an on-time shot fails.
    // Keep at most one 60 Hz frame (and at most half a cycle) of lateness
    // for single-round automatics. Match gunInput's 34 ms idle reset.
    let carry = if g.auto && g.burst <= 1 && g.pellets <= 1 && due != 0 && now.saturating_sub(due) < 34 {
        (cycle / 2).min(17)
    } else {
        0
    };
    Some(due.max(now.saturating_sub(carry)).saturating_add(cycle))
}

/// `f.body` fires `f.round` at `now_ms`, as the module says. Returns the
/// round's speed as it leaves, mm/s.
pub fn fire(db: &Db<Arena>, f: &Fire, now_ms: u64) -> Result<i32, String> {
    fire_observed(db, f, now_ms, None)
}

// Capture the deadline actually checked inside this transaction. A separate
// read could observe a different draw. No logging while holding the writer.
pub(crate) fn fire_observed(
    db: &Db<Arena>,
    f: &Fire,
    now_ms: u64,
    deadline: Option<&mut Option<u64>>,
) -> Result<i32, String> {
    let dl = f.dir.map(f64::from);
    let len = (dl[0] * dl[0] + dl[1] * dl[1] + dl[2] * dl[2]).sqrt();
    if !(900.0..=1100.0).contains(&len) {
        return Err("a shot's way is a unit vector × 1000".into());
    }
    if !crate::place::get().in_room(f.from, 500) {
        return Err("a shot is from inside the room".into());
    }
    db.write(|tx| {
        // (two guns at once: the one the round is in)
        let guns = both(tx, f.body)?;
        let r = tx.read();
        let within = r.items.get(&f.round)?.map(|i| i.at);
        let Some(&(gun, hand, g)) = guns.iter().find(|(gun, ..)| matches!(within, Some(Place::Quiver { bow, .. }) if bow == *gun)).or(guns.first()) else {
            return refuse("not holding a gun".into());
        };
        let timed = if guns.len() > 1 && hand == LEFT { left_key(f.body) } else { f.body };
        if let Some(why) = unable(&r, f.body, hand, now_ms)? {
            return refuse(why);
        }
        // (modern guns: the hand cannon fires only in both hands)
        // (crippling, the owner: a crippled body, a leg that does not stand
        // or a hand that does not grasp, fires it in one hand anyway, a
        // last-ditch effort: its page throws the rounds wild)
        if g.two_hand && tx.holds.get(&(f.body, if hand == LEFT { RIGHT } else { LEFT }))? != Some(gun) && !crippled(&r, f.body)? {
            return refuse("it takes both hands".into());
        }
        let had = r.draws.get(&f.body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if had.since_ms != 0 {
            return refuse("reloading".into());
        }
        let had = if timed == f.body { had } else { r.draws.get(&timed)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 }) };
        if let Some(slot) = deadline {
            *slot = Some(had.ready_ms);
        }
        let Some(ready_ms) = next_ready_ms(&g, had.ready_ms, now_ms) else {
            return refuse(format!("the gun fires again in {} ms", had.ready_ms - now_ms));
        };
        // A single round only needs its own slot. Pellets need the loaded
        // count to finish a shell, and overcharge spends other cells in order.
        let overcharge = f.charged && g.battery && g.charge_cells > 1;
        let shell_done = if g.pellets <= 1 && !overcharge {
            let slot = r.items.get(&f.round)?.and_then(|i| round_slot(gun, f.round, &i.at));
            if slot.is_none_or(|slot| slot >= g.mag) {
                return refuse(format!("round {} is not loaded", f.round));
            }
            true
        } else {
            let have = rounds(&r, gun)?;
            if !have.iter().any(|&(slot, id)| id == f.round && slot < g.mag) {
                return refuse(format!("round {} is not loaded", f.round));
            }
            let loaded = have.iter().filter(|&&(slot, _)| slot < g.mag).count();
            // (modern guns, slice 2a: an overcharge spends its cells: the
            // round goes as the overcharged bolt, the others are drained, out
            // of the battery until it recharges them)
            if overcharge {
                if loaded < usize::from(g.charge_cells) {
                    return refuse("the battery is too low to overcharge".into());
                }
                let others = have.into_iter()
                    .filter(|&(slot, id)| slot < g.mag && id != f.round)
                    .map(|(_, id)| id)
                    .take(usize::from(g.charge_cells) - 1);
                drop(r);
                for id in others {
                    if let Some(row) = tx.items.get(&id)? {
                        tx.items.upsert(id, ItemRow { at: Place::Stuck { at: [f.from[0], f.from[1], f.from[2], 10000, 0, 0, 0] }, ..row })?;
                    }
                }
                if let Some(row) = tx.items.get(&f.round)? {
                    tx.items.upsert(f.round, ItemRow { weapon: OVERCHARGE.into(), ..row })?;
                }
            }
            g.pellets <= 1 || (loaded - 1) % usize::from(g.pellets) == 0
        };
        let speed = f64::from(g.speed_mm_s);
        let mut own = f.body_mm_s.map(f64::from);
        let ol = (own[0] * own[0] + own[1] * own[1] + own[2] * own[2]).sqrt();
        if ol > RUN_MOST_MM_S as f64 {
            own = own.map(|c| c * RUN_MOST_MM_S as f64 / ol);
        }
        let vel: [i32; 3] = std::array::from_fn(|i| (dl[i] / len * speed + own[i]).round() as i32);
        let fv = vel.map(f64::from);
        let total = (fv[0] * fv[0] + fv[1] * fv[1] + fv[2] * fv[2]).sqrt().round() as i32;
        tx.loosed.upsert(f.round, Loosed { by: f.body, at_ms: now_ms, speed_mm_s: total, from: f.from, vel })?;
        bodies::move_item(tx, f.round, Place::Flying { by: f.body })?;
        if shell_done {
            tx.draws.upsert(timed, Draw { since_ms: 0, ready_ms })?;
        }
        Ok(total)
    })
    .map_err(refusal)
}

/// `body` begins to reload the gun it holds at `now_ms`: it is able, has
/// spare rounds and room for them, and is not already drawing, winding up
/// or reloading. `which`: with a gun in each hand, the hand whose gun it
/// is (the done and the stop name it again).
pub fn reload_start(db: &Db<Arena>, body: BodyId, which: Option<u8>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some((gun, hand, g)) = held_in(tx, body, which)? else {
            return refuse("not holding a gun".into());
        };
        let r = tx.read();
        if let Some(why) = unable(&r, body, hand, now_ms)? {
            return refuse(why);
        }
        let have = rounds(&r, gun)?;
        let loaded = have.iter().filter(|(s, _)| *s < g.mag).count();
        if loaded >= usize::from(g.mag) {
            return refuse("the gun is full".into());
        }
        // (the gun range, slice 2: or a magazine for it in the rig)
        let weapon = r.items.get(&gun)?.map(|i| i.weapon).unwrap_or_default();
        if !have.iter().any(|(s, _)| *s >= g.mag) && !has_mag(&r, body, &weapon)? {
            return refuse("no rounds left".into());
        }
        let had = r.draws.get(&body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if had.since_ms != 0 {
            return refuse("busy".into());
        }
        tx.draws.upsert(body, Draw { since_ms: now_ms, ..had })
    })
    .map_err(refusal)
}

/// How much sooner than `gun.reload_ms` (or a round's `round_ms`) after
/// its start a reload's done is taken: the page times the reload from its
/// own send, and the start can reach the server later than the done does.
/// Without it a jittery connection had its finished reloads refused ("the
/// reload is done in 40 ms"), the gun left empty.
const RELOAD_GRACE_MS: i64 = 250;

/// `body`'s reload is done at `now_ms` (`gun.reload_ms` after its start):
/// its spare rounds, by slot, fill the gun's empty loaded slots. (Slice 3)
/// A gun loaded a round at a time (`round_ms`, the revolver) takes a round
/// for each `round_ms` gone, at least one.
pub fn reload_done(db: &Db<Arena>, body: BodyId, which: Option<u8>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some((gun, _, g)) = held_in(tx, body, which)? else {
            return refuse("not holding a gun".into());
        };
        let r = tx.read();
        let Some(d) = r.draws.get(&body)?.filter(|d| d.since_ms != 0) else {
            return refuse("not reloading".into());
        };
        let k = Knobs::read(&r)?;
        // (the done line can come in sooner after the start than the page
        // timed it, by the network's jitter: RELOAD_GRACE_MS of it is let by)
        let since = i64::try_from(now_ms.saturating_sub(d.since_ms)).unwrap_or(i64::MAX).saturating_add(RELOAD_GRACE_MS);
        let most = if g.round_ms > 0 {
            let n = since / i64::from(g.round_ms);
            if n < 1 {
                return refuse(format!("the round is in in {} ms", i64::from(g.round_ms) - since));
            }
            usize::try_from(n).unwrap_or(usize::MAX).saturating_mul(usize::from(g.pellets.max(1)))
        } else {
            // (modern guns: a gun's own reload time, else the knob's)
            let whole = if g.reload_ms > 0 { i64::from(g.reload_ms) } else { k.reload_ms };
            if since < whole {
                return refuse(format!("the reload is done in {} ms", whole - since));
            }
            usize::MAX
        };
        // (the gun range, slice 2: a gun with no spares of its own and a
        // magazine in the rig changes magazines)
        let spare = rounds(&r, gun)?.iter().any(|(s, _)| *s >= g.mag);
        drop(r);
        if spare || !change_mag(tx, body, gun, g, now_ms)? {
            load(tx, gun, g, most)?;
        }
        tx.draws.upsert(body, Draw { since_ms: 0, ..d })
    })
    .map_err(refusal)
}

/// Up to `most` of gun `gun`'s spare rounds, by slot, into its empty
/// loaded slots.
fn load(tx: &mut ArenaWrite<'_>, gun: ItemId, g: GunRow, most: usize) -> fold3::Result<()> {
    let have = rounds(&tx.read(), gun)?;
    let mut empty = (0..g.mag).filter(|s| !have.iter().any(|(h, _)| h == s));
    for &(_, round) in have.iter().filter(|(s, _)| *s >= g.mag).take(most) {
        let Some(to) = empty.next() else { break };
        if let Some(row) = tx.items.get(&round)? {
            tx.items.upsert(round, ItemRow { at: Place::Quiver { bow: gun, slot: to }, ..row })?;
        }
    }
    Ok(())
}

/// `body` stops reloading (a blow, a press, letting E go) at `now_ms`.
/// Nothing to stop writes nothing. (Slice 3) A gun loaded a round at a
/// time keeps the rounds it had in by then.
pub fn reload_stop(db: &Db<Arena>, body: BodyId, which: Option<u8>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some((gun, _, g)) = held_in(tx, body, which)? else {
            return Ok(());
        };
        if let Some(d) = tx.read().draws.get(&body)?
            && d.since_ms != 0
        {
            if g.round_ms > 0 {
                let n = now_ms.saturating_sub(d.since_ms) / u64::try_from(g.round_ms).unwrap_or(1).max(1);
                load(tx, gun, g, usize::try_from(n).unwrap_or(usize::MAX))?;
            }
            tx.draws.upsert(body, Draw { since_ms: 0, ..d })?;
        }
        Ok(())
    })
    .map_err(refusal)
}

// ---- (The gun range, slice 2) magazines ----
//
// A magazine is an item of its own (`<gun>-mag`, no `weapons` row: the
// swap and the rack refuse it, as a bandage roll) holding real rounds at
// `Place::Quiver { bow: mag, slot }`, carried in the chest rig: belt slots
// [`RIG_FIRST`].. (`Place::Belt`, after the five pouches the belt has),
// [`RIG`] of them, over the cuirass. A gun fed by magazines carries no
// spare rounds of its own: its reload ([`reload_done`]) takes the fullest
// magazine of its kind from the rig; the rounds left in the gun go into
// that magazine, which goes back in its pouch, or falls at the feet empty.
// The range's guns come so ([`stock_rig`]); the ammo crate (`use ... ammo`)
// fills the rig for the gun in hand (and a gun's own spares, for the guns
// with no magazine: the revolver and the shotgun).

/// The first belt slot of the chest rig, and how many pouches it has.
pub const RIG_FIRST: u8 = 8;
pub const RIG: u8 = 6;
/// The guns fed by magazines, and their magazines' item names.
/// (The range's racks) the revolver's speedloader: six rounds in at once.
pub const MAGS: [(&str, &str); 4] = [(PISTOL, "pistol-mag"), (REVOLVER, "speedloader"), (RIFLE, "rifle-mag"), (CARBINE, "carbine-mag")];
/// Full magazines the range gives with a gun.
pub const RIG_START: u8 = 4;

/// The magazine item name of gun `gun`, if it takes magazines.
pub fn mag_of(gun: &str) -> Option<&'static str> {
    MAGS.iter().find(|(g, _)| *g == gun).map(|(_, m)| *m)
}

/// The gun a magazine item `mag` feeds.
pub fn gun_of_mag(mag: &str) -> Option<&'static str> {
    MAGS.iter().find(|(_, m)| *m == mag).map(|(g, _)| *g)
}

/// Whether item name `weapon` is a magazine.
pub fn is_mag(weapon: &str) -> bool {
    gun_of_mag(weapon).is_some()
}

/// `body`'s chest rig as committed in `r`: (slot, magazine, its name), by slot.
pub fn rig_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId, String)>> {
    let mut out = Vec::new();
    for (id, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if let Place::Belt { body: b, slot } = item.at
            && b == body
            && slot >= RIG_FIRST
            && is_mag(&item.weapon)
        {
            out.push((slot, id, item.weapon));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// The first kit id past every committed one (and past `after`).
/// [`next_kit`], past what this transaction has written too (each writes
/// its ids in one run, so the first free is the end of them).
fn free_kit(tx: &mut ArenaWrite<'_>) -> fold3::Result<ItemId> {
    let mut id = next_kit(&tx.read(), KIT_FIRST)?;
    while tx.items.get(&id)?.is_some() {
        id += 1;
    }
    Ok(id)
}

fn next_kit(r: &ArenaRead<'_>, after: ItemId) -> fold3::Result<ItemId> {
    let last = r.items.range(KIT_FIRST..crate::hurl::FIRST).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>()?.into_iter().max();
    Ok(last.map_or(KIT_FIRST, |l| l + 1).max(after))
}

/// `body`'s rig holds at least `n` full magazines for gun `gun` and none
/// for another (each
/// magazine of its kind filled, new ones in the free pouches), and the
/// gun `held` (when given) has no spare rounds of its own; for a gun with
/// no magazine, its spares are made whole instead. New items take kit ids
/// past every committed one: call it in a transaction of its own, after
/// the one that made the gun.
pub fn stock_rig(tx: &mut ArenaWrite<'_>, body: BodyId, gun: &str, held: Option<ItemId>, n: u8) -> fold3::Result<()> {
    let Some(g) = row(gun) else { return Ok(()) };
    let mut next = free_kit(tx)?;
    let r = tx.read();
    let Some(mag) = mag_of(gun) else {
        // (the revolver, the shotgun: the gun's own spares made whole)
        if let Some(item) = held {
            let have = rounds(&r, item)?;
            drop(r);
            for slot in g.mag..g.mag + g.spare {
                if !have.iter().any(|(s, _)| *s == slot) {
                    tx.items.upsert(next, ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: item, slot } })?;
                    crate::items::restore(tx, next, g.round)?;
                    next += 1;
                }
            }
        }
        return Ok(());
    };
    // (magazines for another gun go back: the crate's, or the rack's with
    // the gun they fed; their rounds with them)
    let mut rig = Vec::new();
    let mut gone = Vec::new();
    let mut home = Vec::new();
    for (slot, id, name) in rig_of(&r, body)? {
        if name == mag {
            rig.push((slot, id, name));
        } else if let Some(place) = r.items.get(&id)?.and_then(|i| u8::try_from(i.home).ok()) {
            // (the range's racks: one taken from a rack goes back to its place, rounds and all)
            home.push((id, place));
        } else {
            gone.push(id);
            gone.extend(rounds(&r, id)?.into_iter().map(|(_, round)| round));
        }
    }
    let mut fill: Vec<(ItemId, Vec<u8>)> = Vec::new();
    let mut kind = 0u8;
    for (_, id, name) in &rig {
        if name == mag {
            kind += 1;
            let have: Vec<u8> = rounds(&r, *id)?.into_iter().map(|(s, _)| s).collect();
            fill.push((*id, (0..g.mag).filter(|s| !have.contains(s)).collect()));
        }
    }
    let spares: Vec<ItemId> = match held {
        Some(item) => rounds(&r, item)?.into_iter().filter(|(s, _)| *s >= g.mag).map(|(_, id)| id).collect(),
        None => Vec::new(),
    };
    let free: Vec<u8> = (RIG_FIRST..RIG_FIRST + RIG).filter(|s| !rig.iter().any(|(t, _, _)| t == s)).collect();
    drop(r);
    for (id, place) in home {
        bodies::move_item(tx, id, Place::Rack(place))?;
    }
    for id in spares.into_iter().chain(gone) {
        tx.items.remove(&id)?;
        crate::items::forget(tx, id)?;
    }
    for (id, slots) in fill {
        for slot in slots {
            tx.items.upsert(next, ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: id, slot } })?;
            crate::items::restore(tx, next, g.round)?;
            next += 1;
        }
    }
    for slot in free.into_iter().take(usize::from(n.saturating_sub(kind))) {
        let id = next;
        next += 1;
        tx.items.upsert(id, ItemRow { weapon: mag.into(), home: -1, at: Place::Belt { body, slot } })?;
        for s in 0..g.mag {
            tx.items.upsert(next, ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: id, slot: s } })?;
            crate::items::restore(tx, next, g.round)?;
            next += 1;
        }
    }
    Ok(())
}

/// (The ammo crate) `body`'s rig filled for the gun it holds: every
/// pouch a full magazine of its kind ([`RIG`]); a gun with no magazine
/// has its spares made whole. Refused holding no gun.
pub fn restock(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    if held(tx, body)?.is_none() {
        return refuse("hold a gun to take rounds for it".into());
    }
    stock_guns(tx, body, RIG)
}

/// [`stock_rig`] for each gun `body` holds. (The rig carries one kind of
/// magazine: a second gun with a magazine has its own spares made whole.)
fn stock_guns(tx: &mut ArenaWrite<'_>, body: BodyId, n: u8) -> fold3::Result<()> {
    let mut fed = false;
    for (gun, ..) in both(tx, body)? {
        let weapon = tx.items.get(&gun)?.map(|i| i.weapon).unwrap_or_default();
        let mag = mag_of(&weapon).is_some();
        if fed && mag {
            top_up(tx, gun)?;
            continue;
        }
        fed |= mag;
        stock_rig(tx, body, &weapon, Some(gun), n)?;
    }
    Ok(())
}

/// [`stock_rig`] for whatever gun `body` holds, [`RIG_START`] magazines,
/// in a transaction of its own (the range's guns, as they are given).
pub fn stock_held(db: &Db<Arena>, body: BodyId) -> fold3::Result<()> {
    db.write(|tx| stock_guns(tx, body, RIG_START))
}

/// The fullest magazine for gun `gun` in `body`'s rig, with a round in
/// it, as committed in `r`: (magazine, its rounds by slot).
fn fullest(r: &ArenaRead<'_>, body: BodyId, gun: &str) -> fold3::Result<Option<(ItemId, Vec<(u8, ItemId)>)>> {
    let Some(mag) = mag_of(gun) else { return Ok(None) };
    let mut best: Option<(ItemId, Vec<(u8, ItemId)>)> = None;
    for (_, id, name) in rig_of(r, body)? {
        if name != mag {
            continue;
        }
        let have = rounds(r, id)?;
        if !have.is_empty() && best.as_ref().is_none_or(|(_, b)| have.len() > b.len()) {
            best = Some((id, have));
        }
    }
    Ok(best)
}

/// The magazine change: the fullest magazine's rounds into the gun, the
/// rounds the gun had into that magazine, which stays in its pouch, or
/// falls at the feet empty.
fn change_mag(tx: &mut ArenaWrite<'_>, body: BodyId, gun: ItemId, g: GunRow, now_ms: u64) -> fold3::Result<bool> {
    let r = tx.read();
    let weapon = r.items.get(&gun)?.map(|i| i.weapon).unwrap_or_default();
    let Some((mag, fresh)) = fullest(&r, body, &weapon)? else { return Ok(false) };
    let old: Vec<ItemId> = rounds(&r, gun)?.into_iter().filter(|(s, _)| *s < g.mag).map(|(_, id)| id).collect();
    drop(r);
    for (j, id) in old.iter().enumerate() {
        if let Some(row) = tx.items.get(id)? {
            tx.items.upsert(*id, ItemRow { at: Place::Quiver { bow: mag, slot: j as u8 }, ..row })?;
        }
    }
    for (i, (_, id)) in fresh.iter().enumerate().take(usize::from(g.mag)) {
        if let Some(row) = tx.items.get(id)? {
            tx.items.upsert(*id, ItemRow { at: Place::Quiver { bow: gun, slot: i as u8 }, ..row })?;
        }
    }
    if old.is_empty() {
        bodies::put_on_floor(tx, mag, body, now_ms, [0; 6])?;
    }
    Ok(true)
}

/// Whether `body` has a magazine with a round in it for gun `weapon`.
fn has_mag(r: &ArenaRead<'_>, body: BodyId, weapon: &str) -> fold3::Result<bool> {
    Ok(fullest(r, body, weapon)?.is_some())
}

#[cfg(test)]
mod tests;

// ---- (Modern guns, slice 2a) the battery recharges ----

/// ms after a battery gun's last shot before it starts to recharge, and
/// ms for each cell after that (forty cells: about a minute and a half).
pub const RECHARGE_DELAY_MS: u64 = 3000;
pub const RECHARGE_MS: u64 = 2200;

/// When each battery gun last took a cell back (in this process: a
/// restart only makes the next cell come a little early).
static RECHARGED: std::sync::Mutex<Vec<(ItemId, u64)>> = std::sync::Mutex::new(Vec::new());

/// Each battery gun a fighter holds, with an empty loaded slot, rested
/// [`RECHARGE_DELAY_MS`] since its last shot and [`RECHARGE_MS`] since its
/// last cell came back, takes back one spent cell of its own (a `cell` or
/// `overcharge` item whose home is the gun, lying anywhere but in it or in
/// flight), as a cell, into its first empty loaded slot.
pub fn recharge(db: &Db<Arena>, now_ms: u64) -> fold3::Result<()> {
    let due: Vec<(BodyId, ItemId, GunRow)> = db.read(|r| {
        let mut out = Vec::new();
        for body in bodies::FIGHTERS {
            for hand in [RIGHT, LEFT] {
                if let Some(item) = r.holds.get(&(body, hand))?
                    && let Some(it) = r.items.get(&item)?
                    && let Some(g) = row(&it.weapon)
                    && g.battery
                {
                    let ready = r.draws.get(&body)?.map_or(0, |d| d.ready_ms);
                    if now_ms < ready.saturating_add(RECHARGE_DELAY_MS) {
                        continue;
                    }
                    let loaded = rounds(r, item)?.iter().filter(|(s, _)| *s < g.mag).count();
                    if loaded < usize::from(g.mag) && !out.iter().any(|(_, i, _)| *i == item) {
                        out.push((body, item, g));
                    }
                }
            }
        }
        Ok(out)
    })?;
    if due.is_empty() {
        return Ok(());
    }
    let mut last = RECHARGED.lock().unwrap_or_else(|e| e.into_inner());
    last.retain(|(_, at)| now_ms.saturating_sub(*at) < 60_000);
    for (_, gun, g) in due {
        if last.iter().any(|(i, at)| *i == gun && now_ms < at.saturating_add(RECHARGE_MS)) {
            continue;
        }
        let home = i32::try_from(gun).unwrap_or(-1);
        db.write(|tx| {
            let have = rounds(&tx.read(), gun)?;
            let Some(slot) = (0..g.mag).find(|s| !have.iter().any(|(h, _)| h == s)) else { return Ok(()) };
            let spent = tx
                .read()
                .items
                .range(KIT_FIRST..crate::hurl::FIRST)
                .filter_map(|row| row.ok())
                .find(|(_, i)| i.home == home && sears(&i.weapon) && !matches!(i.at, Place::Quiver { .. } | Place::Flying { .. }));
            if let Some((id, row)) = spent {
                // (slice 2b: back as its own gun's cell, a beam's pulse too)
                tx.items.upsert(id, ItemRow { weapon: g.round.into(), at: Place::Quiver { bow: gun, slot }, ..row })?;
                if tx.read().loosed.get(&id)?.is_some() {
                    tx.loosed.remove(&id)?;
                }
            }
            Ok(())
        })?;
        last.retain(|(i, _)| *i != gun);
        last.push((gun, now_ms));
    }
    Ok(())
}
