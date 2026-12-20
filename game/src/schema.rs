//! The fold3 database for the arena: voxel bodies, the part graph, and
//! live-editable tuning values. fold3 stores no floats, so everything is
//! an integer (tuning values are thousandths).

use std::fmt;

use crate::caps;
use fold3::schema::{Cell, Codec, Db, Declare, Events, GroupView, MapView, OrderedView, Retain, Schema, Table};

pub type BodyId = u32; // 1 = player, 2 = clone, 1000 and up made by the server
pub type PartIx = u8; // index into anatomy::PARTS

/// The first id `bodies::new_body` hands out. Ids below it are fixed
/// (1 player, 2 clone, 100 is the browser's own sword body).
pub const FIRST_PIECE: BodyId = 1000;

/// Is body `id` loose (a piece or an item, made by the server)? Decided by
/// id alone, so the capability views can tell too: ids below
/// `FIRST_PIECE` are only ever the two spawned bodies (and the browser's
/// own sword body, which is never stored).
pub fn is_loose(id: BodyId) -> bool {
    id >= FIRST_PIECE
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Tissue {
    Skin,
    Fat,
    Muscle,
    Bone,
    Nerve,
    Brain,
    Heart,
    Lung,
    Gut,
    Armor,
    /// The body's own left eye (on the +x side of the face).
    EyeLeft,
    /// The body's own right eye (on the -x side of the face).
    EyeRight,
    /// An artery (blood, slice 1): a muscle cell relabelled where an
    /// artery runs (`voxels::lay_arteries`). It cuts, crushes and weighs
    /// exactly as Muscle; only bleeding tells it apart. Appended last, as
    /// the wire and the browser index tissues by position.
    Artery,
    /// Blood, slice 4: the gut's organs, each a relabelled gut cell
    /// (`voxels::organ_at`) with Gut's material and density: a wound to the
    /// stomach or the intestines makes the body retch (`organs`); the liver
    /// (the body's right) and the spleen (its left) bleed heavily.
    Stomach,
    Intestine,
    Liver,
    Spleen,
    /// Cords: a tendon (it stands for the joint's ligaments too), a
    /// Muscle cell relabelled where one runs (`voxels::TENDONS`: the lower
    /// forearm at the wrist, behind the knee, the back of the heel). A tough cord: cut
    /// enough of a part's and that side's hand cannot grip or leg cannot
    /// bear weight (`tendon_ok`), though nothing comes off.
    Tendon,
    /// Cords: the feeling nerve, a cell relabelled beside each limb's
    /// Nerve. Cut enough of a part's and the part and everything below it
    /// is numb (`cords::numb`): no pain from blows or wounds there.
    Sense,
}

impl Tissue {
    /// The last tissue in key order: the upper bound of a range over every
    /// tissue (tied to `voxels::TISSUES` by a test).
    pub const LAST: Tissue = Tissue::Sense;
}

/// Which eye a tissue is: 0 the left, 1 the right, `None` for any other
/// tissue.
pub fn eye_of(t: Tissue) -> Option<u8> {
    match t {
        Tissue::EyeLeft => Some(0),
        Tissue::EyeRight => Some(1),
        _ => None,
    }
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum VoxelState {
    Intact,
    Crushed,
    /// Hazards, slice 3: burnt (skin, then the fat and muscle under it):
    /// not intact, so it counts as lost by every rule that counts what is
    /// intact (strength, the legs' give, the lungs); it does not bleed and
    /// is drawn dark. Appended last: the wire and the browser index states
    /// by position.
    Charred,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct VoxelKey {
    pub body: BodyId,
    pub part: PartIx,
    pub x: i16,
    pub y: i16,
    pub z: i16,
}

/// Stats and builds, slice 4: an intact voxel's `mark` with this bit set
/// is scar, flesh that grew back where the body was cut ([`crate::growth::
/// reform`]); the low bits keep their meaning (an intact skin or fat
/// voxel's bruise level, `mark & !SCAR`). Only a look: it cuts, bleeds and
/// weighs as its tissue. A crushed voxel's mark is a dent code (it is no
/// longer scar). No stored type changes: the mark is a `u8` as ever.
pub const SCAR: u8 = 0x40;

/// An intact voxel's bruise level, its mark without the [`SCAR`] bit.
pub fn bruise_of(mark: u8) -> u8 {
    mark & !SCAR
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct VoxelRow {
    pub tissue: Tissue,
    pub state: VoxelState,
    /// A spare byte per voxel for blunt damage (a bruise level on skin, a
    /// dent direction on crushed tissue); 0 until a rule writes it.
    pub mark: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct BodyRow {
    pub name: String,
    pub root: PartIx,
}

/// What a server-made body is.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Kind {
    Body,
    Piece,
    Item,
}

/// A loose body: a piece cut free of `origin`, or an item. Only bodies
/// at or above `FIRST_PIECE` have a row. Lengths are mm, angles mrad,
/// the rotation a unit quaternion ×10000.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct PieceRow {
    pub kind: Kind,
    /// The body it was cut from.
    pub origin: BodyId,
    pub born_ms: u64,
    /// The item id, empty for a piece.
    pub item: String,
    /// The source pose it keeps, as ints.
    pub frozen: Vec<i32>,
    /// mm/s xyz, then mrad/s xyz.
    pub vel: [i32; 6],
    /// Position mm xyz, then quaternion xyzw ×10000.
    pub at: [i32; 7],
    pub rested: bool,
}

/// An open wound, in the frame of its part, so it moves with whichever
/// body holds that part's voxels: `cell` a part-local voxel cell, `out` the
/// way it faces, a unit vector × 1000 in the part's bone frame. `size` is
/// how many voxels it opened; `class` how it bleeds (`wounds::DRIP`,
/// `SPURT`, `SPRAY`); `severed` when it is the face of a cut that freed a
/// piece; `at_ms` when it was made or last grew.
///
/// Blood, slice 1: `drain` is how much blood it lets out, microlitres a
/// second (`blood::drain_of`; 0 a closed wound); `artery` when it opened an
/// artery (or is the stump of a limb, by rule); `core` when it opened the
/// heart; `inner` when a blunt blow opened it under the skin (no spray);
/// `by` and `weapon` the body and weapon that made it (for a bled-out
/// death's words; the largest drain's maker when wounds merge).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Wound {
    pub part: PartIx,
    pub cell: [i16; 3],
    pub out: [i16; 3],
    pub size: u32,
    pub class: u8,
    pub severed: bool,
    pub at_ms: u64,
    pub drain: u32,
    pub artery: bool,
    pub core: bool,
    pub inner: bool,
    pub by: BodyId,
    pub weapon: String,
    /// Blood, slice 2: how many bandage rolls are tied on it (each takes a
    /// step of its drain away, `bandage::open_drain`); 0 when none, or when
    /// an edge cut its bands.
    pub rolls: u8,
    /// Blood, slice 4: a deep belly cut spilled the intestines out of it:
    /// drawn hanging from it, and it takes a roll more to close.
    pub spilled: bool,
}

/// A body's blood (blood, slice 1; a `blood` row): how much it holds when
/// full and now (microlitres), and when it was last brought up to date
/// (`settled_ms`, server `now_ms`; `blood::settle`). Full at every spawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Blood {
    pub full_ul: u64,
    pub left_ul: u64,
    pub settled_ms: u64,
}

/// What kind of body a fighter is (blood, slice 1; a `profiles` row; no
/// row is the ordinary body). Creatures, slice 2: the old `undead` switch
/// is the kind (`creature::UNDEAD`); what a kind bleeds, feels, breathes
/// and dies of is its row (`creature::KindRow`), read by kind.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Profile {
    /// Blood, slice 2: how fast its muscle wounds clot, per mille (1000
    /// ordinary; `bandage::clot`): an invisible figure, rolled for each
    /// opponent, ordinary for the player's named bodies, settable in the `
    /// menu. Kept here, not among the five figures, so nothing else ripples.
    pub clotting: u16,
    /// Blood, slice 3: the pain past which wear starts, per mille of
    /// `pain.threshold` (1000 ordinary; `pain::wear_pm`): invisible, rolled
    /// for each opponent, grown through use, settable in the ` menu.
    pub grit: u16,
    /// Creatures, slice 1a: the body's kind (`creature::HUMAN`, ...; 0 the
    /// human) and form (`sculpt::MALE` 0, `sculpt::FEMALE` 1): its make,
    /// read with its figures by `build::of`. No row is a male human.
    pub kind: u8,
    pub form: u8,
}

impl Default for Profile {
    fn default() -> Profile {
        Profile {
            clotting: 1000,
            grit: 1000,
            kind: 0,
            form: 0,
        }
    }
}

/// A body's pain and adrenaline (blood, slice 3; a `pains` row): its pain
/// `level` as of `at_ms` (it fades from then, worked out when read:
/// `pain::level_at`), and until when (server `now_ms`) it is flinched,
/// surging and crashing; an earlier deadline is simply over.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Pain {
    pub level: i64,
    pub at_ms: u64,
    pub flinch_until: u64,
    pub surge_until: u64,
    pub crash_until: u64,
}

/// Weather, slice 6 (a `warmth` row): how chilled a body is, `chill`
/// (millionths of a deadly chill: 0 warm .. 1 000 000) as of `at_ms`, the
/// `rate` it was changing at then (millionths a second, signed: worked out
/// when read, `cold::chill_at`), and the air it was in (milli-°C). No row
/// is a warm body.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Warmth {
    pub chill: i32,
    pub at_ms: u64,
    pub rate: i32,
    pub air_mc: i32,
}

/// Weather, slice 9 (the `run_weather` row, key 0): the run's weather,
/// drawn when a run starts (`weather::draw`) and kept the whole run. `seed`
/// the draw's (each bout's wander steps from it); `kind` the weather drawn
/// (`weather::CLEAR` .. `weather::WIND`), `windy` 1 when wind blows with
/// rain or snow; the grid's inputs now (per mille; `wind_dir` degrees
/// toward), wandering bout to bout; the hour now and at the draw
/// (hundredths of an hour, 0..2400); the bouts since the draw; `forced` 1
/// when the test aid set it (then nothing wanders and the hour stands).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct RunWeather {
    pub seed: u64,
    pub kind: u8,
    pub windy: u8,
    pub rain: u16,
    pub snow: u16,
    pub fog: u16,
    pub wind: u16,
    pub wind_dir: u16,
    pub gust: u16,
    pub hour_cm: u16,
    pub start_cm: u16,
    pub bouts: u32,
    pub forced: u8,
}

/// (Rules as data, slice 5) The deathmatch's match (`dm_match`, key 0):
/// the clock the poses frame counts from (kept across restarts, so the
/// pages' times only go forward), when the match began and when its end
/// began (the scoreboard's last seconds), server `now_ms`. No row: no
/// match yet (the store opens fresh).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct DmMatch {
    pub clock_ms: u64,
    pub began_ms: u64,
    pub ending_ms: Option<u64>,
}

/// (Rules as data, slice 5) A seat of the match (`dm_seats`, by body):
/// the browser (`who`) that plays the body, its name, what it chose at the
/// join (the body's build and form, the kit; a respawn's), its bot number
/// (0: a human's), when its body's life began, and once seen dead the
/// death's time and when it is due back (server `now_ms`).
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct DmSeat {
    pub who: String,
    pub name: String,
    pub build: String,
    pub form: u8,
    pub kit: u8,
    pub bot: u8,
    pub life_ms: u64,
    pub dead_ms: Option<u64>,
    pub back_ms: Option<u64>,
}

/// (Rules as data, slice 5) A death in the match (`dm_deaths`, by (when
/// the referee saw it, body)): whose body (`who`, `name`), who gets the
/// kill (`killer`'s browser, `by` its body; none: nobody), with what (the
/// death's weapon), what was last done to it (`harms::*`, 255 none), when
/// it died, where and how it lay (`pose`, `Pose::ints`; its corpse's,
/// should the server restart before its respawn), how long its life lasted
/// and the most it grew (millionths), whether it counts (not while the
/// scoreboard shows the end), and its line in the kill feed.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct DmDeath {
    pub who: String,
    pub name: String,
    pub killer: Option<String>,
    pub by: BodyId,
    pub weapon: String,
    pub cause: Cause,
    pub last: u8,
    pub at_ms: u64,
    pub pose: Vec<i32>,
    pub life_ms: u64,
    pub grown_ppm: i64,
    pub counts: bool,
    pub line: String,
}

/// Where a body stands and how: its root position (mm), yaw, pitch and
/// roll (mrad, wrapped into one turn about 0), and its posture
/// (`bodies::STANDING` .. `bodies::CRUMPLED`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Stance {
    pub pos_mm: [i32; 3],
    pub yaw_mrad: i32,
    pub pitch_mrad: i32,
    pub roll_mrad: i32,
    pub posture: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ElementRow {
    pub kind: String,
    pub ty: String,
    pub id: String,
}

/// How a tissue yields, in the viewer demo's units (`absorb_pm` is per mille).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Material {
    pub shear_y: i32,
    pub shear_f: i32,
    pub impact_y: i32,
    pub impact_f: i32,
    pub absorb_pm: i32,
}

/// What an item is made of (table `item_materials`, keyed by name):
/// `density` in kilograms per cubic metre, the other five in the tissues'
/// units ([`Material`]). Only `density` is read so far (an item's weight,
/// `arms::weight_g`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ItemMaterial {
    pub density: i32,
    pub shear_y: i32,
    pub shear_f: i32,
    pub impact_y: i32,
    pub impact_f: i32,
    pub absorb_pm: i32,
    /// Items as matter, slice 2a: how keen an edge of it is when whole,
    /// per mille (steel 1000; `wear`). Not in the `arms` frame.
    pub keen_pm: i32,
    /// Items as matter, slice 2b: how brittle it is: a blunt blow on a
    /// voxel of it at this share of that voxel's threshold, per mille, or
    /// more, takes every voxel of it in that row (it shatters across; 0
    /// never: every material but obsidian). Not in the `arms` frame.
    pub shatter_pm: i32,
    /// Items as matter, slice 3a-2: what a point must bring to pass a worn
    /// voxel of it, per mille of its `shear_y` (mail low: its rings part for
    /// a point; plate high). Not in the `arms` frame.
    pub point_pm: i32,
    /// Items as matter, slice 3a-2: how much of a blunt blow short of
    /// denting a worn voxel of it it spreads away, per mille (plate most of
    /// it; mail nothing: flexible, it passes the blow on and is never
    /// dented). Not in the `arms` frame.
    pub spread_pm: i32,
}

/// One piece of an item along its length, from `from_mm` to `to_mm`
/// measured from the weapon's base as the zones are (negative behind it:
/// the grip, the pommel, a spear's butt), `width_mm` × `thickness_mm` the
/// area of its cross-section as a rectangle, of `material` (a key of
/// `item_materials`). A part is weight only, never a solid: what meets
/// what is the zones'. Its weight is derived (`arms::part_g`), never
/// stored.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Part {
    pub name: String,
    pub from_mm: i32,
    pub to_mm: i32,
    pub width_mm: i32,
    pub thickness_mm: i32,
    pub material: String,
}

/// A shield's plate (stage 3D-3): a flat solid of its own outline and
/// thickness. `outline` is a convex polygon, counter-clockwise, in mm in
/// the plate's own plane, each point (across, along): "along" runs the
/// way the row's base → tip runs, "across" toward the bearer's elbow. Its
/// low end along is the row's base and its high end the tip, so the row's
/// `length_mm` is the outline's extent along. `half_thickness_mm` is half
/// the plate's thickness; `hold` is where the palm holds it, in the same
/// coordinates; `face` is a key of `item_materials`: what a blow meets
/// first.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Plate {
    pub outline: Vec<[i32; 2]>,
    pub half_thickness_mm: i32,
    pub hold: [i32; 2],
    pub face: String,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Contact {
    Edged,
    Blunt,
    Piercing,
}

/// One stretch of a weapon along its length, from `from_mm` to `to_mm`
/// measured from the weapon's base (the end of the grip, where the
/// business end starts): how it meets what it hits. `pointed` when the
/// zone ends in a point (it pierces on a thrust), `soft` when it only
/// ever bruises skin and fat, `spikes` how many short piercing points it
/// carries over a blunt blow.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Zone {
    pub from_mm: i32,
    pub to_mm: i32,
    pub contact: Contact,
    pub half_thickness_mm: i32,
    pub contact_area: i32,
    pub pointed: bool,
    pub soft: bool,
    pub spikes: u8,
    /// Per mille of the piercing cost (`strike.pierce_cost`) this zone's
    /// point and spikes pay: under 1000 a point goes deeper for the same
    /// momentum.
    pub pierce_pm: i32,
}

impl Zone {
    /// A pick head (weapons, batch 2: the pickaxe): a pointed, piercing
    /// zone with a spike, its point standing across the haft. It drives
    /// its point on a swing and lands blunt on a thrust, the other way
    /// round from a spear's head.
    pub fn is_pick(&self) -> bool {
        self.pointed && self.contact == Contact::Piercing && self.spikes > 0
    }
}

/// A weapon shorter than this with one pointed zone is a dagger's shape
/// (as the browser's `Attack.style` has it): its stabs, its carry, its
/// stored rows (`force::family` derives none).
pub const SHORT_MM: i32 = 400;

/// A weapon's geometry, in millimetres: the grip, then `length_mm` of
/// business end from its base, laid out as `zones` (in order, from the
/// base). `hands` is 1 or 2. `speed_pm` is the share of the attacker's
/// speed bonus (`strike.speed_gain`) its blows take, per mille. `parts`
/// are what it is made of along its whole length, grip and butt included
/// (its weight, `arms::weight_g`, follows from them). `plate` is a
/// shield's plate (none for any other row). `parry_ms` is the item's own
/// parry window in whole milliseconds; 0 means the knob
/// `parry.window_ms`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Weapon {
    pub grip_mm: i32,
    pub length_mm: i32,
    pub hands: u8,
    pub speed_pm: i32,
    pub zones: Vec<Zone>,
    pub parts: Vec<Part>,
    pub plate: Option<Plate>,
    pub parry_ms: i32,
}

impl Weapon {
    /// The dagger's shape (`style` "dagger"): one pointed zone, edged or
    /// piercing (weapons, batch 2: the ice pick), under [`SHORT_MM`] long.
    pub fn is_short_point(&self) -> bool {
        self.zones.len() == 1
            && self.zones[0].pointed
            && matches!(self.zones[0].contact, Contact::Edged | Contact::Piercing)
            && self.length_mm > 0
            && self.length_mm < SHORT_MM
    }

    /// A spear's point (`style` "spear" or "spear1"): a pointed, piercing
    /// last zone driven along the length, held at the base. Not a pick
    /// head ([`Zone::is_pick`]) and not a short point
    /// ([`Weapon::is_short_point`]).
    pub fn is_spear_point(&self) -> bool {
        self.zones
            .last()
            .is_some_and(|z| z.pointed && z.contact == Contact::Piercing && !z.is_pick())
            && !self.is_short_point()
    }

    /// The row's plate, when it is a shield.
    pub fn plate(&self) -> Option<&Plate> {
        self.plate.as_ref()
    }

    /// The zone at `mm` from the base: the one with `from_mm <= mm <
    /// to_mm`, or the last zone at its own `to_mm` (the tip). `None` off
    /// the weapon.
    pub fn zone_at(&self, mm: i32) -> Option<&Zone> {
        self.zone_index_at(mm).map(|i| &self.zones[i])
    }

    /// [`Weapon::zone_at`], as an index into `zones`.
    pub fn zone_index_at(&self, mm: i32) -> Option<usize> {
        self.zones
            .iter()
            .position(|z| z.from_mm <= mm && mm < z.to_mm)
            .or_else(|| {
                let last = self.zones.len().checked_sub(1)?;
                (mm == self.zones[last].to_mm).then_some(last)
            })
    }
}

/// An individual weapon (an item), by number.
pub type ItemId = u32;

/// How many rack places there are: two racks of nine (stage 3E-5), the
/// player's on the −z wall (places 0..9) and the clone's, mirrored, on the
/// +z wall (places 9..18; place 9 + p holds what place p does), then each
/// rack's second row of nine the same way (the player's 18..27, the
/// clone's 27..36; place 27 + p holds what place 18 + p does). Either
/// fighter takes from either. The bow (ranged, slice 1): place 36 the
/// player's bow, 37 the clone's. Hazards, slice 3: 38..42 the sconces'
/// torches, 42..48 the oil pots on the tower's shelves (`fire::SCONCES`,
/// `fire::SHELVES`), placed at the plan's anchors. Weapons, batch 2: the
/// third row, 48..53 the player's five, 53..58 the clone's. Firearms
/// (ranged part 3, slice 1): 58 the player's gun, 59 the clone's; slice
/// 3: 60, 61 the revolvers, 62, 63 the rifles.
pub const RACK_PLACES: u8 = 80;

/// Where an item is. Every item is in exactly one place.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Place {
    /// In one hand of a body (hand 0 left, 1 right); `holds` has the row.
    Held { body: BodyId, hand: u8 },
    /// On both hands of a body (the gloves); `holds` has both rows.
    Worn { body: BodyId },
    /// On a rack, at place 0..`RACK_PLACES` (9.. the clone's rack).
    Rack(u8),
    /// Lying loose: the item body (a `pieces` row of kind `Item`).
    Floor(BodyId),
    /// Put away on a body (stage 3D-4): at its hip or on its back, one
    /// item per body; no `holds` row.
    Stowed { body: BodyId },
    /// Blood, slice 2: a bandage roll on a body's belt, at slot 0..
    /// `bandage::SLOTS` (`bandage::SLOT_MM`); no `holds` row.
    Belt { body: BodyId, slot: u8 },
    /// Items as matter, slice 3a-1: an armour piece worn by a body, piece
    /// 0..`armour::PIECES` (`armour::PIECE_NAMES`); no `holds` row. A
    /// corpse keeps it.
    Armour { body: BodyId, piece: u8 },
    /// The armour stand (6d), slice 1: piece `piece` of suit `suit`
    /// (`armour::SUITS`, 1..4) hanging on `body`'s own stand; no `holds`
    /// row. Its voxels are stored once it has been worn; until then it has
    /// none and is its suit's whole build for that body
    /// (`armour::fresh`).
    Stand { body: BodyId, suit: u8, piece: u8 },
    /// The bow (ranged, slice 1): an arrow in the quiver of bow item
    /// `bow`, at slot 0..`shot::QUIVER`; the quiver goes where its bow
    /// goes (on the rack, in the hands, on the back). No `holds` row.
    Quiver { bow: ItemId, slot: u8 },
    /// The bow: an arrow loosed by `by` and in flight (its `loosed` row
    /// says from where, when and how fast); the browser flies it.
    Flying { by: BodyId },
    /// The bow: an arrow stopped in the room, stuck in the floor or the
    /// wood or lying: its transform (its tip, mm, then a quaternion × 10000
    /// that turns the arrow's own +y, tail to tip, to where it points).
    Stuck { at: [i32; 7] },
    /// The bow: an arrow lodged in a body, in the frame of the part it is
    /// in (so it moves with whichever body holds that part, as a wound):
    /// `cell` the part-local cell its tip is in, `dir` the way it points,
    /// tail to tip, a unit vector × 1000 in the part's bone frame.
    Lodged { body: BodyId, part: PartIx, cell: [i16; 3], dir: [i16; 3] },
    /// The bow (ranged, slice 1, the change-over): a bow on a body's back
    /// with its quiver, its own place beside the one stowed item
    /// (`Stowed`); one per body; no `holds` row.
    OnBack { body: BodyId },
    /// The bow, slice 2: an arrow stuck in, or through, the shield item
    /// `item`, in its model's frame (as the browser draws the shield: `x`
    /// across, `y` along its outline, `z` out from its middle plane, away
    /// from the hand), mm: `at` its tip, `dir` the way it points, tail to
    /// tip, a unit vector × 1000. It goes wherever the shield goes.
    InShield { item: ItemId, at: [i16; 3], dir: [i16; 3] },
    /// Throwing, slice 3 (the bow thrown): an arrow `body` carries with no
    /// bow to hold it, at slot `slot` (0.., as many as it has), its own
    /// quiver: the arrows of a bow it threw, and any it fetches or pulls
    /// out with no bow carried. They fill the empty slots of the next bow
    /// it holds. No `holds` row.
    Carried { body: BodyId, slot: u8 },
    /// Inventory, slice 1 (`gear`): an item hung on a body's own place
    /// `spot` ([`crate::gear::HIP_R`] the right hip, [`crate::gear::BACK`]
    /// the back strap), beside the one stowed item; no `holds` row.
    Hung { body: BodyId, spot: u8 },
    /// Inventory, slice 2: a quiver that goes with bow item `item` (on the
    /// rack, or with a bow taken by a body already wearing a quiver).
    With { item: ItemId },
    /// Inventory, slice 3: an item in pack item `pack`, at its `n`th room
    /// (wherever the pack is: worn, lying, held).
    InPack { pack: ItemId, n: u8 },
    /// Inventory, the carried slots (Ed, 2026-12-19: "a space for true
    /// freeform inventory... without a pack... maybe 8 slots"): an item a
    /// body carries in its own slot `n` (0..[`crate::gear::POCKETS`]),
    /// beside what hangs on it and what its pack holds; no `holds` row.
    Pocket { body: BodyId, n: u8 },
}

/// (Performance pass, slice 4) What holds an item, by its place: the key
/// of the `held_by` view, so the items a body, an item, a rack place or a
/// loose item body holds are found without reading every item.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Holder {
    /// On a body: held, worn, stowed, on its belt or back, hung, carried,
    /// its armour, on its own stand, lodged in it.
    Body(BodyId),
    /// With an item: in its pack or quiver, with its bow, in its board.
    Item(ItemId),
    /// On a rack place.
    Rack(u8),
    /// Lying as a loose item body.
    Floor(BodyId),
    /// In flight.
    Air,
    /// Stuck in the room.
    Room,
}

/// What holds an item at `at`.
pub fn holder_of(at: &Place) -> Holder {
    match *at {
        Place::Held { body, .. }
        | Place::Worn { body }
        | Place::Stowed { body }
        | Place::Belt { body, .. }
        | Place::Armour { body, .. }
        | Place::Stand { body, .. }
        | Place::Lodged { body, .. }
        | Place::OnBack { body }
        | Place::Carried { body, .. }
        | Place::Pocket { body, .. }
        | Place::Hung { body, .. } => Holder::Body(body),
        Place::Quiver { bow: item, .. } | Place::With { item } | Place::InShield { item, .. } | Place::InPack { pack: item, .. } => Holder::Item(item),
        Place::Rack(p) => Holder::Rack(p),
        Place::Floor(body) => Holder::Floor(body),
        Place::Flying { .. } => Holder::Air,
        Place::Stuck { .. } => Holder::Room,
    }
}

/// The arena, slices 4-5 (`matter`): what a fight has done to one block of
/// the place (a `place_changes` row): its level (0 whole, 1 to 3 marked,
/// chipped, cracked or cut into, [`BlockState::GONE`] knocked out or cut
/// through: no longer there), how far it has fallen (mm; a loose piece
/// lying lower than the plan built it) and when it last changed (server
/// `now_ms`: a piece's fall, which a `crush` names).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct BlockState {
    pub level: u8,
    pub drop_mm: i32,
    pub since_ms: u64,
}

impl BlockState {
    /// The level of a block no longer there.
    pub const GONE: u8 = 4;
}

/// Hazards, slice 3 (`fire`): one block's fire (a `fires` row): its heat
/// (whole units, the `burn` rows'), whether it burns, the fuel it has left
/// (ms) and had when it caught, and the oil spilt on it (ml). A block with
/// no row is cold, unlit and dry.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct FireRow {
    pub heat: i32,
    pub lit: bool,
    pub fuel_ms: i32,
    pub full_ms: i32,
    pub oil_ml: i32,
}

/// Hazards, slice 3: an item's fire (an `item_fire` row): a torch or an
/// arrow lit until `lit_until` (server `now_ms`; 0 unlit), a weapon's heat
/// (whole units) as it was at `at_ms` (it cools from then), and whether it
/// is splashed with oil.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ItemFire {
    pub lit_until: u64,
    pub heat: i32,
    pub at_ms: u64,
}

/// Hazards, slice 3: a body's fire (a `burning` row): the parts aflame
/// (bits by `PartIx`), each part's metal heat (what it wears, whole
/// units), when it was splashed with oil and when it was soaked (server
/// `now_ms`, 0 never), and since when it has lain down (0 standing).
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct BodyFire {
    pub aflame: u16,
    pub metal: [i32; 16],
    pub oiled_ms: u64,
    pub soaked_ms: u64,
    pub lying_ms: u64,
}

/// Hazards, slice 2 (`water`): a basin's level on its way (a `water`
/// row): the level it was at (mm) at `at_ms` (server `now_ms`), and the
/// level it moves toward from then at `water.fill_mm_s`. A basin with no
/// row stands at its plan level.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct WaterRow {
    pub from_mm: i32,
    pub toward_mm: i32,
    pub at_ms: u64,
}

/// Weather, slice 1 (`grid`): one stack on the grid, a surface's in a
/// 20 mm column: its column in the chunk, its floor (mm, the top it sits
/// on) and that floor's material, packed snow and ice (20 mm voxels),
/// loose snow and liquid (hundredths of a mm), the liquid's kind and tint,
/// and the liquid's outflow toward +x, −x, +z, −z (hundredths of a mm a
/// step). (Weather, slice 3) `fell`: a stack whose snow a body, a blow or
/// a fire changed: the grid's `fallen` then, plus one (0: its snow is the
/// fallen snow's, worked out, not kept). (Weather, slice 7) `dye`: how
/// much of `water` is the liquid of `kind` (blood, ooze, vomit, oil; the
/// rest is water), and `tint`: oil aflame (0 not). (Weather fix-ups,
/// blood on snow) `stain`: blood (or another liquid) landed on its snow,
/// kind × 16 + how much (0..=15; 0 none), and `bled`: the grid's `fallen`
/// when it last landed, plus one (the snow fallen since covers it).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct GridCell {
    pub col: u16,
    pub floor: i32,
    pub mat: u8,
    pub packed: u16,
    pub loose: u32,
    pub ice: u16,
    pub water: u32,
    pub kind: u8,
    pub tint: u8,
    pub flow: [i32; 4],
    pub fell: u32,
    pub dye: u32,
    pub stain: u8,
    pub bled: u32,
}

/// Weather, slice 1: a chunk's stacks (a `grid_cells` row).
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct GridChunk {
    pub cells: Vec<GridCell>,
}

/// Weather, slice 1: the grid's clock: its step, and its epoch (moved on
/// by `R`, so a grid kept in memory knows to start again). (Weather, slice
/// 2) `rain`: the rain's strength, per mille (0 none; `R` keeps it).
/// (Slice 3) `snow`: the snowfall's strength, per mille (`R` keeps it);
/// `fallen`: the snow fallen on open ground (hundredths of a mm, at a full
/// share) and what is left over of a hundredth (`fall_rem`); `R` clears
/// both.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct GridClock {
    pub step: u64,
    pub epoch: u32,
    pub rain: u16,
    pub snow: u16,
    pub fallen: u32,
    pub fall_rem: u32,
    /// Weather, slice 4: the wind (strength and gustiness per mille, the
    /// bearing it blows toward in degrees) and the snow drifted (its
    /// amount, remainder and octant: `grid::Grid::drift`).
    pub wind: u16,
    pub wind_dir: u16,
    pub gust: u16,
    pub drifted: u32,
    pub drift_rem: u32,
    pub drift_oct: u8,
    /// Weather, slice 5: the fog's density (per mille).
    pub fog: u16,
}

/// Hazards, slice 4 (`mechs`): a mechanism's motion, from which its pose
/// at any time is worked out (`mech::pose_at`): mode 0, linear: `from`
/// (mm or mrad) at `since_ms`, moving at `rate` a second while the time is
/// between `start_ms` and `stop_ms` (a stall moves the start on; the
/// wheel's stop is when the race runs dry), held between the plan's lo
/// and hi; mode 1, falling from `from` from `start_ms` under gravity, to
/// lo; mode 2, swinging: `from` the swing's size (mrad) at `start_ms`,
/// dying away, `rate` the way it swings (a yaw, mrad).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct MechRow {
    pub from: i32,
    pub since_ms: u64,
    pub rate: i32,
    pub start_ms: u64,
    pub stop_ms: u64,
    pub mode: u8,
}

/// The bow (ranged, slice 1): a body's draw (a `draws` row): when it began
/// (server `now_ms`; 0 not drawing) and when its next arrow is nocked (it
/// may not draw before).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Draw {
    pub since_ms: u64,
    pub ready_ms: u64,
}

/// The bow: an arrow in flight (a `loosed` row): who loosed it, when
/// (server `now_ms`), the most its speed was as it left the bow (mm/s),
/// where it left from (mm) and its velocity then (mm/s).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Loosed {
    pub by: BodyId,
    pub at_ms: u64,
    pub speed_mm_s: i32,
    pub from: [i32; 3],
    pub vel: [i32; 3],
}

/// The bow: a bow row's own data (a `bows` row, by weapon): its draw
/// weight, the muscle a full draw needs (per mille of the default body's
/// muscle), and the speed it looses a fully drawn arrow at (mm/s).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct BowRow {
    pub draw_pm: i32,
    pub speed_mm_s: i32,
}

/// Throwing (ranged, part 2, slice 1): how a weapon row leaves the hand
/// when thrown (a `throws` row, by weapon): its `shape`, the one authored
/// fact about a throw (`throw::POINT`, `throw::TUMBLE` or `throw::FLAT`).
/// A row with none is not thrown (the gloves, the fist). Slice 3: and
/// `blow_pm`, the share of a thrown thing's blow that lands on what it
/// meets, per mille (1000 for all but the bow, whose springy limbs take
/// most of it: [`crate::arms::THROW_BLOWS`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ThrowRow {
    pub shape: u8,
    pub blow_pm: i32,
}

/// Items as matter, slice 3a-1: a body's suit (a `suits` row): the suit of
/// each of its sixteen pieces (`armour::SUITS`, 0 none).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Suit {
    pub pieces: [u8; 16],
}

/// One item: which weapon it is (a `weapons` key), its home place on the
/// rack (−1 for none) and where it is now.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ItemRow {
    pub weapon: String,
    pub home: i32,
    pub at: Place,
}

/// Items as matter, slice 1: one part an item voxel carries, and its share
/// of that part, per mille (`items::matter`): of its grams, and of its
/// turning resistance about the hand. The shares of a part add to 1000.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Share {
    pub part: u8,
    pub grams_pm: u16,
    pub turn_pm: u16,
}

/// Items as matter, slice 1: one voxel of an item (an `item_voxels` row,
/// keyed by item and its index in its weapon's model): its cell in the
/// item's model frame (`items`), its material (an index into
/// `items::MATERIALS`), purpose (`items::PLAIN`, `EDGE`, `POINT`, `FACE`),
/// zone (an index into its weapon's zones, `items::NO_ZONE` behind the
/// base), state (`items::WHOLE`) and mark (0), its drawn colour, and its
/// matter.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ItemVoxel {
    pub x: i16,
    pub y: i16,
    pub z: i16,
    pub material: u8,
    pub purpose: u8,
    pub zone: u8,
    pub state: u8,
    pub mark: u8,
    pub rgb: [u8; 3],
    pub matter: Vec<Share>,
    /// Slice 3a-1: the body part an armour voxel sits on (its cell is in
    /// that part's frame); 0 for a weapon's.
    pub part: u8,
}

/// A broken bone in one limb segment: `level` 1 partly, 2 fully broken
/// (a whole segment has no row), at part-local row `y`.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Break {
    pub level: u8,
    pub y: i16,
}

/// One way to swing a weapon; times in milliseconds.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Attack {
    pub base_momentum: i32,
    pub windup_ms: i32,
    pub active_ms: i32,
    pub recover_ms: i32,
}

/// One resolved strike. `stopped_pm` is -1 when the blade was not stopped,
/// else the fraction of the path at which it stopped, per mille. `targets`
/// are the bodies it named, in the order sent; `removed` and `crushed` are
/// totals over all of them.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Strike {
    pub attacker: BodyId,
    pub targets: Vec<BodyId>,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub speed_mm_s: i32,
    /// How charged the attack was, per mille, as allowed (clamped).
    pub charge_pm: i32,
    pub momentum: i32,
    pub removed: u32,
    pub crushed: u32,
    pub stopped_pm: i32,
    pub at_ms: u64,
}

/// What killed a body: its head cut off (a piece made by the killing blow
/// holds more than half of the head it had), its heart, or else its brain.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Cause {
    Head,
    Brain,
    Heart,
    /// Blood, slice 4: both lungs gone or the cord cut in the neck: the
    /// breath stopped (`organs::settle`).
    Suffocated,
    /// Blood, slice 1: the blood ran out (`blood::settle`), outside a
    /// strike; the death names the worst open wound's maker and part.
    Bled,
    /// Blood, slice 1: a cut freed the hips or the lower trunk.
    Halved,
}

/// The blow that killed a body: who struck it, with what (weapon id,
/// attack, variant, as the strike named them), what failed (`cause`), how
/// the weapon met the tissue that failed (the most frequent contact among
/// the strike's effects on it; all its effects on the body for `Head`),
/// whether a point went into an eye, and when (server `now_ms`).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Death {
    pub attacker: BodyId,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub cause: Cause,
    pub contact: Contact,
    pub eye: bool,
    pub at_ms: u64,
    /// Blood, slice 1: the part a bled-out death's worst wound was in, and
    /// whether that wound was inner (a blow, not a cut); `NO_PART` for the
    /// other causes, and for a bled death with no wound left to name.
    pub part: PartIx,
    pub inner: bool,
    /// (Bodies, slice 4) How a [`Cause::Suffocated`] death came: the
    /// `harms::HOW_*` codes (drowned, smoke, lungs, cord); 0 for the other
    /// causes.
    pub how: u8,
}

/// [`Death::part`] when no part is named.
pub const NO_PART: PartIx = PartIx::MAX;

/// (Bodies, slice 4) One thing done to a body in a life (a `harms` row,
/// `harms`): when (server `now_ms`), by whom and with what (as the strike
/// named them; `-` when no weapon), what did it (`cause`, the `harms::`
/// causes: a blow, a fall, spikes, fire, water, smoke, blood, breath), the
/// part (`NO_PART`: the whole body), how (`what`: cut, crush, pierce, burn;
/// 0 none), the tissues it reached (a bit per [`Tissue`], by its place in
/// the enum), a bone it broke (`broke`: segment << 4 | level, 0 none), the
/// parts it freed (`severed`, a bit per part), the body's capability bits
/// as they were before it (`had`), and those it is known to have stopped
/// when written (`stopped`: a knock-out, a faint). All ints.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Harm {
    pub at_ms: u64,
    pub by: BodyId,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub cause: u8,
    pub part: PartIx,
    pub what: u8,
    pub reached: u32,
    pub broke: u8,
    pub severed: u16,
    pub had: u16,
    pub stopped: u16,
}

/// A body's retching (blood, slice 4; a `retches` row): since when, a wave
/// every `every_ms` lasting `organs::Knobs::retch_ms`, for as long as wound
/// `seq` stays open (`organs::AID` for the ` menu's, which lasts a while).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Retch {
    pub since_ms: u64,
    pub every_ms: u64,
    pub seq: u32,
}

/// A hold one body has on another (grappling, slice 1; a `grabs` row,
/// keyed by the holder and the part it holds with): the body and part
/// held, since when (server `now_ms`), what the holder is doing with it
/// (`act`: `grapple::HOLD`, `SQUEEZE`, ...) since `act_ms`, and the work
/// that act has done so far (`work`, per mille of what it takes: a
/// wrench's twist, a creature's shake).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Grab {
    pub target: BodyId,
    pub part: PartIx,
    pub since_ms: u64,
    pub act: u8,
    pub act_ms: u64,
    pub work: u32,
}

/// A body's guard (stage 3B-2): since when it has been raised (server
/// `now_ms`; 0 while it is down), the load it has taken (thousandths of
/// momentum) as it stood at `load_at_ms` (it drains from then on, worked
/// out when next read: `guard::drained`), and until when the body is
/// knocked open (server `now_ms`; an earlier deadline is simply not open).
/// Stage 3B-3: when it last went down (`down_ms`, server `now_ms`; 0 when
/// it never has, or that is not known), and whether this raise was a
/// rested press that has not yet parried (`fresh`, `crate::parry`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Guard {
    pub since_ms: u64,
    pub load: i64,
    pub load_at_ms: u64,
    pub open_until_ms: u64,
    pub down_ms: u64,
    pub fresh: bool,
}

/// A swing a clash stopped or knocked aside (a `clashes` row): until when
/// (server `now_ms`) the body's own strikes are refused, and which hand's
/// swing it was: 0 the left hand's item, 1 the right's, 2 the whole body.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Stopped {
    pub until_ms: u64,
    pub hand: u8,
}

/// A stow or a draw in progress (stage 3D-4, a `moves` row): until when
/// (server `now_ms`) the hand that made it neither strikes nor guards, and
/// which hand: 0 the left, 1 the right, 2 both (an item in two hands).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Moving {
    pub until_ms: u64,
    pub hand: u8,
}

/// (Bodies, slice 5) An armour piece being taken off or put on (a
/// `straps` row): since when (server `now_ms`), what (`strap::STRIP` or
/// `strap::WEAR`) and what at: the piece (0..`armour::PIECES`) for a strip,
/// the loose item body for a wear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Strap {
    pub since_ms: u64,
    pub what: u8,
    pub target: u32,
}

#[derive(Schema)]
pub struct Arena {
    pub bodies: Table<BodyId, BodyRow>,
    /// (body, part, side 0..4 in `Side::ALL` order) -> neighbour; both
    /// directions are stored.
    pub ports: Table<(BodyId, PartIx, u8), PartIx>,
    /// (body, part, position in `contains`).
    pub elements: Table<(BodyId, PartIx, u16), ElementRow>,
    pub voxels: Table<VoxelKey, VoxelRow>,
    /// Voxel count at spawn.
    pub baseline: Table<(BodyId, PartIx, Tissue), u32>,
    /// Thousandths.
    pub tuning: Table<String, i64>,
    /// The stored-format marker; see `FORMAT_VERSION`.
    pub format: Cell<u64>,
    pub materials: Table<Tissue, Material>,
    /// Creatures, slice 1b: a kind's matter where it differs from the
    /// human's `materials` (the orc's hide and muscle), by (kind, tissue);
    /// seeded from `creature::ROWS` by `arms::seed`. The strike judges a
    /// body's voxel by its kind's row first, else `materials`.
    pub kind_materials: Table<(u8, Tissue), Material>,
    /// What items are made of, by name ([`ItemMaterial`]).
    pub item_materials: Table<String, ItemMaterial>,
    pub weapons: Table<String, Weapon>,
    /// (weapon, attack).
    pub attacks: Table<(String, String), Attack>,
    /// The last 256 strikes.
    pub strikes: Events<Strike>,
    /// Does this part's nerve still reach the brain.
    pub signal: Table<(BodyId, PartIx), bool>,
    /// Loose bodies by id (pieces and items).
    pub pieces: Table<BodyId, PieceRow>,
    /// The next id `bodies::new_body` returns; absent means `FIRST_PIECE`.
    pub next_body: Cell<u32>,
    /// (body, sequence number within the body) -> an open wound.
    pub wounds: Table<(BodyId, u32), Wound>,
    /// Blood on a body voxel: strength 1..=3. A row goes with its voxel
    /// (removed with it, re-keyed when it moves to a piece).
    pub paint_body: Table<VoxelKey, u8>,
    /// Blood on a 20 mm cell of the field's walls, keyed (surface, u, v):
    /// 1 the +x wall, 2 −x, 3 +z, 4 −z (`paint::inside` gives the ranges;
    /// surface 0, the old floor, is no longer kept: bodies, slice 3).
    /// Strength 1..=3.
    pub paint_arena: Table<(u8, i16, i16), u8>,
    /// (Bodies, slice 3: blood kept by face) Blood on a 20 mm cell of a
    /// block's face, keyed (block, face 0..=5: +x −x +y −y +z −z, u, v),
    /// u and v from the face's low corner (`paint::face_centre`).
    /// Strength 1..=3. A block knocked out loses its rows.
    pub paint_place: Table<(u32, u8, i16, i16), u8>,
    /// (body, hand: 0 left, 1 right) -> the item that hand holds.
    pub holds: Table<(BodyId, u8), ItemId>,
    /// Where a body the browser moves stands (only the clone, for now).
    pub stance: Table<BodyId, Stance>,
    /// Every individual weapon and where it is.
    pub items: Table<ItemId, ItemRow>,
    /// Items as matter, slice 1: (item, index in its weapon's model) -> one
    /// voxel of that item ([`ItemVoxel`], `items`). Never in `voxels`.
    pub item_voxels: Table<(ItemId, u16), ItemVoxel>,
    /// Items as matter, slice 3a-1: a body's suit ([`Suit`]), what its
    /// armour is built from whenever its body is written; kept through `R`
    /// for the player (the clone's goes: its first after `R` has none).
    pub suits: Table<BodyId, Suit>,
    /// (body, part, segment: 0, or 1 for a leg's shin) -> its broken bone,
    /// only where it is broken (`breaks`).
    pub breaks: Table<(BodyId, PartIx, u8), Break>,
    /// (body, eye: 0 left, 1 right) -> when that eye, swollen shut by a
    /// blunt blow, opens again (server `now_ms`). An expired deadline is
    /// simply open; a body without that eye has no row.
    pub shut: Table<(BodyId, u8), u64>,
    /// The body that died -> the blow that killed it, written once by the
    /// strike that took its life (never rewritten); cleared with the body
    /// (`bodies::remove_body`, so by `reset`).
    pub deaths: Table<BodyId, Death>,
    /// A body whose swing a clash stopped or knocked aside -> until when
    /// (server `now_ms`) its own strikes are refused (`strike: clashed`):
    /// the meeting plus its attack's recovery, and which hand's swing it
    /// stopped ([`Stopped`]). An expired row is simply no clash; cleared by
    /// `reset`.
    pub clashes: Table<BodyId, Stopped>,
    /// A body that has raised its guard at least once -> its guard
    /// ([`Guard`]): set by its `guard` lines (`guard::set`), loaded and
    /// knocked open by the blows it stops (`strike::apply`), lowered by its
    /// own strike and by a new connection; cleared by `reset`. No row is a
    /// guard that is down with no load.
    pub guards: Table<BodyId, Guard>,
    /// A body that has put an item away or drawn one (stage 3D-4) -> until
    /// when that hand is busy with it ([`Moving`]): written by
    /// `rack::stow` and `rack::draw`; an expired row is simply no move;
    /// cleared by `reset`.
    pub moves: Table<BodyId, Moving>,
    /// Blood, slice 1: each spawned body's blood ([`Blood`]), written full
    /// by every spawn (`bodies::fill_body`), drained by `blood::settle`;
    /// removed with the body.
    pub blood: Table<BodyId, Blood>,
    /// Blood, slice 1: a body that is down from blood loss, present only
    /// when true: `blood::FAINT` (not conscious) or `blood::DEAD`. The
    /// capability views read it as they read a lost organ. Removed with
    /// the body.
    pub down: Table<BodyId, u8>,
    /// (Bodies, slice 1) A faint that ends -> when (server `now_ms`): a
    /// knock-out's end, or a breath faint's once its breath is back
    /// (`blood::wake`). Present only with a `down` row of `blood::FAINT`.
    pub wakes: Table<BodyId, u64>,
    /// (Bodies, slice 4) (body, seq) -> one thing done to it in its life
    /// ([`Harm`]), appended in the transaction that did it, never merged.
    /// A new life clears a body's rows (`bodies::remove_body`, and the
    /// killer's at the next clone's spawn); a corpse takes its clone's.
    pub harms: Table<(BodyId, u32), Harm>,
    /// Blood, slice 1: a fighter's kind ([`Profile`]), by body id (1 the
    /// player, 2 the clone); kept through `R` and respawns, as tuning is.
    pub profiles: Table<BodyId, Profile>,
    /// Creatures, slice 2 (design 3.6): (body, Brain or Heart) -> what a
    /// spawned body owes of that organ to stay alive, `−alive_pm × its
    /// spawn count` for a vital slot of its kind, 0 for one that is not
    /// (an undead's heart): summed with what it keeps by `organ_ok`.
    /// Written with its spawn counts (`bodies::fill_body`,
    /// `growth::reform`, `creature::set_kind`), removed with the body.
    pub vitals: Table<(BodyId, Tissue), i64>,
    /// Blood, slice 2: a body wrapping a wound -> since when (server
    /// `now_ms`; `bandage::start`); gone when it finishes, stops, strikes or
    /// is struck.
    pub wraps: Table<BodyId, u64>,
    /// Blood, slice 3: each body's pain and adrenaline ([`Pain`]); no row
    /// is none. Removed with the body.
    pub pains: Table<BodyId, Pain>,
    /// Weather, slice 6: each body's chill ([`Warmth`]); no row is warm.
    /// Removed with the body.
    pub warmth: Table<BodyId, Warmth>,
    /// Weather, slice 9: the run's weather ([`RunWeather`], key 0); kept
    /// through `R`, which draws it again (`weather::new_run`).
    pub run_weather: Table<u8, RunWeather>,
    /// Blood, slice 4: a body retching from a stomach or intestine wound
    /// ([`Retch`]); a row whose wound is closed or gone is no retching.
    pub retches: Table<BodyId, Retch>,
    /// Blood, slice 4: a body that cannot breathe -> since when (server
    /// `now_ms`; `organs::settle` faints it and kills it).
    pub breaths: Table<BodyId, u64>,
    /// Grappling, slice 1: what a body holds with one of its own parts (a
    /// hand, or a creature's jaw), by (holder, holding part) ([`Grab`]).
    /// The `grabs` frame sends only the holds that still stand
    /// (`grapple::stands`); `R` clears it.
    pub grabs: Table<(BodyId, PartIx), Grab>,
    /// The bow (ranged, slice 1): a body's draw ([`Draw`]); cleared by
    /// `reset`.
    pub draws: Table<BodyId, Draw>,
    /// The bow: each arrow in flight ([`Loosed`]); gone when it lands or
    /// hits.
    pub loosed: Table<ItemId, Loosed>,
    /// The bow: each bow row's draw weight and speed ([`BowRow`]), seeded
    /// with the weapons.
    pub bows: Table<String, BowRow>,
    /// The bow, slice 3 (lodged): a body pulling an arrow out of itself ->
    /// since when (server `now_ms`; `lodged::start`); gone when it
    /// finishes, stops, strikes or is struck (as `wraps`).
    pub pulls: Table<BodyId, u64>,
    /// (Bodies, slice 5) a body taking an armour piece off or putting one
    /// on ([`Strap`]; `strap::start`); gone when it finishes, stops,
    /// strikes or is struck (as `wraps`).
    pub straps: Table<BodyId, Strap>,
    /// (Bodies, slice 5) an armour item lying loose -> the piece it is
    /// (0..`armour::PIECES`): written when it is taken off, gone when it is
    /// worn again or its item goes (`items::forget`).
    pub shed: Table<ItemId, u8>,
    /// Throwing (ranged, part 2, slice 1): each thrown weapon row's shape
    /// ([`ThrowRow`]), seeded with the weapons. A thrown item's wind-up is
    /// its body's `draws` row and its flight its `loosed` row, as an
    /// arrow's.
    pub throws: Table<String, ThrowRow>,
    /// The arena (project 10): what a fight has changed of the place's
    /// plan, by block number (`place`; ground columns first, then the
    /// parts' blocks, in the plan's order) -> its state ([`BlockState`]:
    /// how hurt it is, gone, or fallen and lying lower; slices 4-5,
    /// `matter`); `R` clears it.
    pub place_changes: Table<u32, BlockState>,
    /// Hazards, slice 2: each basin's level on its way, by its number in
    /// the plan ([`WaterRow`]; no row: its plan level, still); `R` clears
    /// it.
    pub water: Table<u32, WaterRow>,
    /// Hazards, slice 2: each sluice's state, by number (0 the mill's):
    /// true shut; no row open. Slice 4's lever works it; until then a `
    /// menu aid. `R` clears it.
    pub sluice: Table<u32, bool>,
    /// Hazards, slice 2: a body drowning -> since when (server `now_ms`):
    /// its `breaths` row is the water's, and goes when its head comes up
    /// (`water::surface`).
    pub drowning: Table<BodyId, u64>,
    /// Hazards, slice 3 (`fire`): each block's fire, by number (a block
    /// with no row is cold and dry); `R` clears it.
    pub fires: Table<u32, FireRow>,
    /// Each smoke room's smoke (per mille: 1000 as thick as smoke gets),
    /// by its index in the plan's rooms; no row clear.
    pub smoke: Table<u32, i32>,
    /// Lit torches and arrows, hot weapons ([`ItemFire`]).
    pub item_fire: Table<ItemId, ItemFire>,
    /// Bodies afire, oiled, soaked, or with hot metal on them.
    pub burning: Table<BodyId, BodyFire>,
    /// A body choking in smoke -> since when: its `breaths` row is the
    /// smoke's, as `drowning`'s is the water's.
    pub choking: Table<BodyId, u64>,
    /// When the fire last ticked (server `now_ms`), under key 0.
    pub fire_clock: Table<u8, u64>,
    /// Hazards, slice 4 (`mech`): each mechanism's motion, by its index in
    /// the plan ([`MechRow`]; no row: at its start pose, still, or the
    /// wheel turning with the sluice open); `R` clears it.
    pub mechs: Table<u32, MechRow>,
    /// Weather, slice 1 (`grid`): the 20 mm grid's stacks, by chunk (its
    /// key in the grid, [`GridChunk`]); kept with the run, `R` clears it.
    pub grid_cells: Table<u32, GridChunk>,
    /// Weather, slice 1: the grid's clock under key 0 ([`GridClock`]).
    pub grid_clock: Table<u8, GridClock>,
    /// (Rules as data, slice 5) The deathmatch's match, under key 0
    /// ([`DmMatch`]); only the match's store has rows in the `dm_*` tables.
    pub dm_match: Table<u8, DmMatch>,
    /// (Rules as data, slice 5) Who plays which body ([`DmSeat`]).
    pub dm_seats: Table<BodyId, DmSeat>,
    /// (Rules as data, slice 5) Every browser in this match, seated or
    /// gone, by its `who` -> its name (a scoreboard row each).
    pub dm_players: Table<String, String>,
    /// (Rules as data, slice 5) The match's deaths ([`DmDeath`]), oldest
    /// first: the kill feed reads the newest.
    pub dm_deaths: Table<(u64, BodyId), DmDeath>,
    /// Count of voxels with state `Intact`, by (body, part, tissue).
    #[view]
    pub intact: MapView<(BodyId, PartIx, Tissue), i64>,
    /// Does this part keep enough of its spawn bone (`BONE_KEEP_PM`).
    /// Only parts with Bone at spawn have a row; one whose bone is all
    /// gone has a row that says false.
    #[view]
    pub bone_ok: MapView<(BodyId, PartIx), bool>,
    /// (Cords) Does this part keep enough of its spawn tendon
    /// (`TENDON_KEEP_PM`). Only parts with Tendon at spawn have a row. A
    /// false row fails the grasp or stand its part counts toward (`caps`),
    /// not the part itself: the limb still moves.
    #[view]
    pub tendon_ok: MapView<(BodyId, PartIx), bool>,
    /// Does this part work: it has signal, and enough bone if it had any.
    /// Every part with a `signal` row has a row here.
    #[view]
    pub part_works: MapView<(BodyId, PartIx), bool>,
    /// Intact Brain and Heart voxels per body; 0, not absent, when all
    /// are gone.
    #[view]
    pub organs: MapView<(BodyId, Tissue), i64>,
    /// Does this body keep enough of its spawn Brain (`BRAIN_ALIVE_PM`)
    /// and of its spawn Heart (`HEART_ALIVE_PM`) still there, intact or
    /// crushed (but brain a blade crushed is gone), to live: one row per
    /// (body, organ).
    #[view]
    pub organ_ok: MapView<(BodyId, Tissue), bool>,
    /// Does this body keep at least `BRAIN_SOUND_PM` of its spawn brain
    /// intact (not crushed) to live.
    #[view]
    pub brain_sound: MapView<BodyId, bool>,
    /// Does this body keep at least `BRAIN_KEEP_PM` of its spawn brain.
    #[view]
    pub brain_half: MapView<BodyId, bool>,
    /// (body, capability index in `caps`) -> does it hold. Every
    /// capability of a spawned body has a row.
    #[view]
    pub caps: MapView<(BodyId, u8), bool>,
    /// (Performance pass, slice 4) Every item by what holds it
    /// ([`holder_of`] its place), in id order: `items::held` reads it.
    #[view]
    pub held_by: GroupView<Holder, ItemId>,
    /// How many `paint_arena` rows there are, under key 0 (absent when
    /// there are none), so the cell limit is checked without a scan.
    #[view]
    pub paint_cells: MapView<u8, i64>,
    /// (Bodies, slice 3) How many `paint_place` rows there are, under key
    /// 0 (absent when none): counted with `paint_cells` against the limit.
    #[view]
    pub paint_faces: MapView<u8, i64>,
    /// (Rules as data, slice 5) Each browser's kills in the match (deaths
    /// that count, credited to it); none: no row.
    #[view]
    pub dm_kills: MapView<String, i64>,
    /// (Rules as data, slice 5) Each browser's deaths that count.
    #[view]
    pub dm_died: MapView<String, i64>,
    /// (Rules as data, slice 5) Each browser's lives that ended and count:
    /// the longest (ms) and the most grown in one (millionths).
    #[view]
    pub dm_lives: MapView<String, (u64, i64)>,
    /// (Rules as data, slice 5) The scoreboard: every browser in the match
    /// by its kills (0 for none), ordered.
    #[view]
    pub dm_board: OrderedView<String, i64>,
    /// All remaining cells by tissue, including crushed and charred cells.
    /// Their mass survives until the cells actually leave the body.
    #[view]
    pub tissue_cells: MapView<(BodyId, Tissue), i64>,
    /// Counts by item and material. A dent changes neither mass nor volume.
    #[view]
    pub material_cells: MapView<(ItemId, u8), i64>,
}

impl Declare for Arena {
    fn declare(b: &mut ArenaBuilder) {
        b.strikes.retain(Retain::Count(256));
        b.intact.define(
            &b.voxels
                .filter(|_, v| v.state == VoxelState::Intact)
                .key_by_with(|k, v| (k.body, k.part, v.tissue))
                .count(),
        );
        b.held_by.define(
            &b.items
                .map_with(|id, row| (holder_of(&row.at), *id))
                .key_by(|&(h, _)| h)
                .map(|&(_, id)| id),
        );
        b.paint_cells
            .define(&b.paint_arena.key_by_with(|_, _| 0u8).count());
        b.paint_faces
            .define(&b.paint_place.key_by_with(|_, _| 0u8).count());
        declare_match(b);
        declare_caps(b);
        // Append derived counts after the older views so their keyspace
        // names stay put. The current material and tuning values are read
        // at query time, never baked into a count.
        b.tissue_cells.define(&b.voxels.key_by_with(|k, v| (k.body, v.tissue)).count());
        b.material_cells.define(&b.item_voxels.key_by_with(|k, v| (k.0, v.material)).count());
    }
}

/// A part works while it keeps at least this much of its spawn bone,
/// per mille. A constant, not a tuning value: a view's closures run
/// inside fold3's graph and cannot read the `tuning` table.
const BONE_KEEP_PM: i64 = 500;

/// (Cords) A part's tendon holds while it keeps at least this much of its
/// spawn tendon, per mille: the wrist's (4 cells a side) parts at the
/// second cell cut, the hamstring's (14) at the sixth, the heel's (10) at
/// the fourth. A constant for the same reason.
const TENDON_KEEP_PM: i64 = 650;

/// A body is conscious while it keeps at least this much of its spawn
/// brain, per mille. A constant for the same reason.
const BRAIN_KEEP_PM: i64 = 500;

/// A body has an eye while it keeps at least this much of that eye's
/// spawn voxels intact, per mille. A constant for the same reason.
const EYE_KEEP_PM: i64 = 500;

/// A body is alive while it keeps at least this much of its spawn brain
/// still there, per mille: removed voxels and voxels a stopped blade or
/// point crushed are gone (a blade or point that destroys more than a
/// twentieth kills); voxels a blunt blow crushed are still there.
const BRAIN_ALIVE_PM: i64 = 950;

/// A body is alive while it keeps at least this much of its spawn brain
/// intact, per mille: a blunt blow kills by crushing (with what it
/// removes) more than this leaves. Chosen between a mace or morning-star
/// heavy click, which leaves at least 43 of 105 intact, and a fully
/// charged mace blow, which leaves at most 14 (owner: only a charged blow
/// to the head kills).
const BRAIN_SOUND_PM: i64 = 270;

/// A body is alive while it keeps at least this much of its spawn heart,
/// per mille: intact or crushed (a blow that crushes the heart through the
/// ribs does not kill; a blade or point that takes it away does).
///
/// Blood, slice 1: 500, so a body dies at once only when more than half
/// its heart is gone; a smaller wound to the heart is the fastest clock
/// (`blood`: the heart's drain). Creatures, slice 2: one limit for every
/// body whose heart is vital; the view does not read a body's kind, the
/// spawn writes what it owes (`vitals`: 0 for an undead's heart).
const HEART_ALIVE_PM: i64 = 500;

/// A brain voxel a stopped blade or point crushed: crushed with mark 0
/// (a blunt crush always stores a dent code 1..=26). It counts as
/// destroyed, like a removed one.
fn blade_crushed_brain(v: &VoxelRow) -> bool {
    v.tissue == Tissue::Brain && v.state == VoxelState::Crushed && v.mark == 0
}

/// What share of an organ a body must keep, intact or crushed, to live,
/// per mille (when that organ is vital to its kind: `creature::vitals_of`).
pub fn alive_pm(t: Tissue) -> i64 {
    match t {
        Tissue::Brain => BRAIN_ALIVE_PM,
        _ => HEART_ALIVE_PM,
    }
}

/// The gates `part_works` combines per part: tags on its input rows.
const GATE_BONE: u8 = 0;
const GATE_SIGNAL: u8 = 1;
const GATE_BREAK: u8 = 2;

fn is_organ(t: Tissue) -> bool {
    matches!(t, Tissue::Brain | Tissue::Heart)
}

/// What a body can still do: `bone_ok`, `part_works`, `organs`,
/// `brain_half` and `caps`, from `baseline`, `intact` and `signal`.
///
/// Missing keys are the trap here: `intact` drops a group whose count
/// reaches zero, and a join drops a key one side lacks. So every
/// "all gone" case is built to stay a row: thresholds are a `sum` over
/// the spawn count (always present while the body exists) concatenated
/// with the intact count (absent at zero, which is then simply nothing
/// added), and capabilities count their conditions that hold rather
/// than trusting that each condition has a row.
///
/// Loose bodies ([`is_loose`]) have no capabilities: their
/// intact counts are left out, so with no spawn counts and no signal they
/// have no rows here at all.
/// (Rules as data, slice 5) The match's scores as views over its deaths,
/// as Blocks' frags are: kills by killer, deaths by the dead, the best
/// life by the dead, and the board (every player, by kills).
fn declare_match(b: &mut ArenaBuilder) {
    let counted = b.dm_deaths.filter(|_, d| d.counts);
    let credited = counted.filter(|_, d| d.killer.is_some());
    b.dm_kills.define(&credited.key_by_with(|_, d| d.killer.clone().unwrap_or_default()).count());
    b.dm_died.define(&counted.key_by_with(|_, d| d.who.clone()).count());
    b.dm_lives.define(
        &counted
            .key_by_with(|_, d| d.who.clone())
            .map(|d| (d.life_ms, d.grown_ppm))
            .aggregate(|_, lives| {
                let longest = lives.iter().map(|((l, _), _)| *l).max().unwrap_or(0);
                let grown = lives.iter().map(|((_, g), _)| *g).max().unwrap_or(0);
                (longest, grown)
            }),
    );
    let seated = b.dm_players.key_by_with(|who, _| who.clone()).map(|_| 0i64);
    let kills = credited.key_by_with(|_, d| d.killer.clone().unwrap_or_default()).map(|_| 1i64);
    b.dm_board.define(
        &seated
            .concat(&kills)
            .aggregate(|_, ns| ns.iter().map(|(n, times)| n * times).sum::<i64>()),
    );
}

fn declare_caps(b: &mut ArenaBuilder) {
    // bone_ok: Σ(1000·intact − BONE_KEEP_PM·baseline) ≥ 0, per part
    // with bone at spawn.
    let bone_owed = b
        .baseline
        .filter(|k, _| k.2 == Tissue::Bone)
        .key_by_with(|k, _| (k.0, k.1))
        .map(|n| -BONE_KEEP_PM * i64::from(*n));
    let bone_left = b
        .intact
        .filter(|k, _| k.2 == Tissue::Bone && !is_loose(k.0))
        .key_by_with(|k, _| (k.0, k.1))
        .map(|n| 1000 * n);
    b.bone_ok
        .define(&bone_owed.concat(&bone_left).sum().map(|m| *m >= 0));

    // (cords) tendon_ok: as bone_ok, over the part's Tendon
    let tendon_owed = b
        .baseline
        .filter(|k, _| k.2 == Tissue::Tendon)
        .key_by_with(|k, _| (k.0, k.1))
        .map(|n| -TENDON_KEEP_PM * i64::from(*n));
    let tendon_left = b
        .intact
        .filter(|k, _| k.2 == Tissue::Tendon && !is_loose(k.0))
        .key_by_with(|k, _| (k.0, k.1))
        .map(|n| 1000 * n);
    b.tendon_ok
        .define(&tendon_owed.concat(&tendon_left).sum().map(|m| *m >= 0));

    // part_works: the part's signal and, if it has one, its bone_ok
    // row, tagged and gathered per part: works when the signal row is
    // there and true and nothing gathered is false.
    let signal_gate = b.signal.map(|s| (GATE_SIGNAL, *s)).grouped();
    let bone_gate = b.bone_ok.map(|ok| (GATE_BONE, *ok)).grouped();
    // a fully broken segment stops its part (loose bodies have none of
    // these gates, so no rows); a broken rib or skull does not (fix-ups,
    // call 5)
    let break_gate = b
        .breaks
        .filter(|k, _| !is_loose(k.0) && crate::breaks::stops_part(k.1))
        .key_by_with(|k, _| (k.0, k.1))
        .map(|br| (GATE_BREAK, br.level < 2));
    b.part_works.define(
        &signal_gate
            .concat(&bone_gate)
            .concat(&break_gate)
            .aggregate(|_, gates| {
                gates.iter().any(|((g, on), _)| *g == GATE_SIGNAL && *on)
                    && gates.iter().all(|((_, on), _)| *on)
            }),
    );

    // organs: intact Brain/Heart per body, with a 0 from each spawn
    // count so the key stays when every voxel is gone.
    let organ_spawned = b
        .baseline
        .filter(|k, _| is_organ(k.2))
        .key_by_with(|k, _| (k.0, k.2))
        .map(|_| 0i64);
    let organ_left = b
        .intact
        .filter(|k, _| is_organ(k.2) && !is_loose(k.0))
        .key_by_with(|k, _| (k.0, k.2))
        .map(|n| *n);
    b.organs.define(&organ_spawned.concat(&organ_left).sum());

    // organ_ok: Σ(vitals + 1000·kept) ≥ 0 per (body, organ), as bone_ok;
    // (creatures, slice 2) what it owes is its `vitals` row, written at
    // spawn by its kind: −alive_pm·baseline for a vital organ (exactly the
    // sum this view made from `baseline` before), 0 for one that is not
    let organ_owed = b
        .vitals
        .filter(|k, _| is_organ(k.1) && !is_loose(k.0))
        .key_by_with(|k, _| *k)
        .map(|n| *n);
    // what is still there of each, intact or crushed: taking it away
    // kills; brain crushed by a stopped blade or point (mark 0) counts as
    // taken away, brain crushed by a blunt blow (a dent code) as still
    // there (it counts toward brain_sound, below)
    let organ_kept = b
        .voxels
        .filter(|k, v| is_organ(v.tissue) && !is_loose(k.body) && !blade_crushed_brain(v))
        .key_by_with(|k, v| (k.body, v.tissue))
        .count()
        .map(|n| 1000 * n);
    b.organ_ok
        .define(&organ_owed.concat(&organ_kept).sum().map(|m| *m >= 0));

    // brain_sound: as bone_ok, over the body's intact Brain.
    let sound_owed = b
        .baseline
        .filter(|k, _| k.2 == Tissue::Brain)
        .key_by_with(|k, _| k.0)
        .map(|n| -BRAIN_SOUND_PM * i64::from(*n));
    let sound_left = b
        .intact
        .filter(|k, _| k.2 == Tissue::Brain && !is_loose(k.0))
        .key_by_with(|k, _| k.0)
        .map(|n| 1000 * n);
    b.brain_sound
        .define(&sound_owed.concat(&sound_left).sum().map(|m| *m >= 0));

    // brain_half: as bone_ok, over the body's Brain in every part.
    let brain_owed = b
        .baseline
        .filter(|k, _| k.2 == Tissue::Brain)
        .key_by_with(|k, _| k.0)
        .map(|n| -BRAIN_KEEP_PM * i64::from(*n));
    let brain_left = b
        .intact
        .filter(|k, _| k.2 == Tissue::Brain && !is_loose(k.0))
        .key_by_with(|k, _| k.0)
        .map(|n| 1000 * n);
    b.brain_half
        .define(&brain_owed.concat(&brain_left).sum().map(|m| *m >= 0));

    // caps: one condition row per (body, capability), from the parts it
    // needs, the organs present, and brain_half; a capability holds when
    // the conditions that hold number `conditions_of(cap)` and none fails.
    let from_parts = b.part_works.entries().filter_map(|&((body, part), works)| {
        caps::cap_of_part(part).map(|cap| ((body, cap), works))
    });
    // alive and conscious each need both organs kept and the brain sound
    // (conscious also half the brain, below); so do grasp and stand: a
    // body that is not alive holds nothing and stands on nothing
    let alive_caps = |body: BodyId, ok: bool| {
        [
            caps::ALIVE,
            caps::CONSCIOUS,
            caps::GRASP_LEFT,
            caps::GRASP_RIGHT,
            caps::STAND_LEFT,
            caps::STAND_RIGHT,
        ]
        .map(|cap| ((body, cap), ok))
    };
    let from_organs = b
        .organ_ok
        .entries()
        .flat_map(move |&((body, _), ok)| alive_caps(body, ok));
    let from_sound = b
        .brain_sound
        .entries()
        .flat_map(move |&(body, ok)| alive_caps(body, ok));
    let from_brain = b
        .brain_half
        .entries()
        .map(|&(body, half)| ((body, caps::CONSCIOUS), half));
    // eye held: as bone_ok, per (body, eye capability) over its intact
    // eye voxels. The spawn count keeps the row when every voxel is
    // gone, and a severed head's voxels belong to a loose body (no
    // intact count), so the body reads as having neither eye.
    let eye_owed = b
        .baseline
        .filter(|k, _| eye_of(k.2).is_some())
        .key_by_with(|k, _| (k.0, caps::EYE_LEFT + eye_of(k.2).unwrap_or(0)))
        .map(|n| -EYE_KEEP_PM * i64::from(*n));
    let eye_left = b
        .intact
        .filter(|k, _| eye_of(k.2).is_some() && !is_loose(k.0))
        .key_by_with(|k, _| (k.0, caps::EYE_LEFT + eye_of(k.2).unwrap_or(0)))
        .map(|n| 1000 * n);
    let from_eyes = eye_owed
        .concat(&eye_left)
        .sum()
        .entries()
        .map(|&(k, m)| (k, m >= 0));
    // blood, slice 1: a `down` row (present only when true) fails
    // conscious (a faint) or every capability alive holds up (bled out)
    let from_down = b.down.entries().flat_map(move |&(body, level)| {
        let dead = alive_caps(body, false);
        let faint = [((body, caps::CONSCIOUS), false); 6];
        if level >= crate::blood::DEAD { dead } else { faint }
    });
    // the bow, slice 3 (lodged): an arrow lodged in a hand (or its
    // fingers) fails that hand's grasp while it is in
    let from_lodged = b.items.entries().filter_map(|(_, row)| match row.at {
        Place::Lodged { body, part, .. } => crate::lodged::hand_of(part).map(|h| ((body, caps::GRASP_LEFT + h), false)),
        _ => None,
    });
    // (cords) a cut tendon fails its part's grasp or stand (only a false
    // adds a row, as a lodged arrow's does)
    let from_tendons = b
        .tendon_ok
        .entries()
        .filter_map(|&((body, part), ok)| if ok { None } else { caps::cap_of_part(part).map(|cap| ((body, cap), false)) });
    b.caps.define(
        &from_parts
            .concat(&from_lodged)
            .concat(&from_tendons)
            .concat(&from_eyes)
            .concat(&from_down)
            .concat(&from_organs)
            .concat(&from_sound)
            .concat(&from_brain)
            .key_by(|(k, _)| *k)
            .map(|(_, on)| *on)
            .aggregate(|&(_, cap), conds| {
                let held: i64 = conds.iter().filter(|(on, _)| *on).map(|(_, n)| n).sum();
                held == caps::conditions_of(cap) && conds.iter().all(|(on, _)| *on)
            }),
    );
}

/// Version of the derived views; fold3 rebuilds them when it changes.
/// 26: fix-ups, call 5: a ribs' or skull's `breaks` row does not stop its
/// part (`part_works`). 27: the performance pass, slice 4: `held_by`.
/// 28: rules as data, slice 5: the match's views (`dm_kills`, `dm_died`,
/// `dm_lives`, `dm_board`). 29: cords, the `tendon_ok` view.
/// 30: tissue and material counts for mass and buoyancy.
pub const SCHEMA_VERSION: u64 = 30;

/// The stored format. Bump whenever any stored row type or key changes:
/// fold3 does not detect that, and old rows would be misread. Bump it too
/// when a seed row's value changes (`arms::seed` only writes missing rows,
/// so an old store would keep the old values). 42: the buckler's rows
/// were seeded and the round shield's `parry_ms` went from 400 to 0
/// (stage 3D-3b). 43: `Place` gained `Stowed` (stage 3D-4). 44: the
/// `moves` table came (stage 3D-4, a stow or draw takes a moment). 45:
/// the clone's rack (stage 3E-5): nine more seed items (11..20) on rack
/// places 9..18. 46: the rack's second row: nine more weapons (their
/// `weapons` and `attacks` rows) and eighteen more seed items (20..37) on
/// rack places 18..36. 47: blood, slice 1: the Artery tissue, the wound
/// row's blood fields, the death row's part, the `blood`, `down` and
/// `profiles` tables and the `bleed.*` seeds of the Artery material. 48:
/// blood, slice 2: `Place::Belt`, the wound's `rolls`, the profile's
/// `clotting`, the `wraps` table. 49: blood, slice 3: the profile's
/// `grit`, the `pains` table. 50: blood, slice 4: the gut's organs
/// (Stomach, Intestine, Liver, Spleen) and their materials; the wound's
/// `spilled`, `Cause::Suffocated`, the `retches` and `breaths` tables.
/// 51: items as matter, slice 1: the `item_voxels` table. 52: slice 2a:
/// the item material's `keen_pm`. 53: wood's `impact_y` 45 -> 30 (a seed
/// value). 54: slice 2b: the item material's `shatter_pm`, the `obsidian`
/// and `stone` materials, the `obsidian` weapon and its attacks. 55: slice
/// 3a-1: `Place::Armour`, the item voxel's `part`, the `suits` table, the
/// `mail` and `cloth` materials. 56: slice 3a-2: the item material's
/// `point_pm`. 57: its `spread_pm`. 58: the armour stand (6d), slice 1:
/// `Place::Stand`. 59: the bow (ranged, slice 1): `Place::Quiver`,
/// `Flying`, `Stuck` and `Lodged`, the `draws`, `loosed` and `bows`
/// tables, the `bow` and `arrow` weapons and their rows, two more rack
/// places (36, 37: the bows). 60: `Place::OnBack` (the bow's own place on
/// the back, the change-over). 61: `Place::InShield` (the bow, slice 2:
/// an arrow in a shield). 62: the `pulls` table (the bow, slice 3: an
/// arrow pulled out of a body). 63: the `throws` table (throwing, slice
/// 1: each thrown weapon's shape); a thrown item may be `Flying`,
/// `Lodged` or `InShield` as an arrow is. 64: throwing, slice 3 (the bow
/// thrown): the `throws` row's `blow_pm`, the bow's `throws` row,
/// `Place::Carried` (a body's arrows with no bow). 65: the arena, slice 1
/// (the ruin in the field): the `place_changes` table, a 64 m room (the
/// racks, the arrows lying and the paint where the old 24 m room had
/// none). 66: the arena, slices 4-5 (weapons meet matter, pieces fall):
/// the `place_changes` row is a [`BlockState`] (it was a bare `u8`, never
/// written), and the plan's posts and beams are laid in shorter blocks
/// (a plan change: the blocks' numbers moved). 67: hazards, slice 1
/// (the place grows): the stream's channel, the mill, the gatehouse, the
/// undercroft and the tower in the plan (a plan change: the blocks'
/// numbers moved), and the new materials and their matter rows. 68:
/// hazards, slice 2 (water and ice): the `water`, `sluice` and `drowning`
/// tables, and the cistern's sill raised to its level (a plan change: the
/// blocks' numbers moved). 69: hazards, slice 3 (fire): `VoxelState::
/// Charred`, the `fires`, `smoke`, `item_fire`, `burning`, `choking` and
/// `fire_clock` tables, the `torch` and `oil-pot` weapons and their rows,
/// and ten more rack places (38..48: the sconces' torches and the shelves'
/// pots). 70: hazards, slice 4 (mechanisms): the `mechs` table ([`MechRow`]),
/// and doors, a trap, the windlass's pawl and its rope and two levers in
/// the plan (a plan change: blocks appended at the plan's end). 71: the
/// readout and bodies, slice 1 (ragdolls): the `wakes` table (a knock-out
/// and a breath faint end), a piece's rest keeping its folded pose. 72:
/// the readout and bodies, slice 3 (blood in the world): the
/// `paint_place` table (blood by block face); `paint_arena` keeps the
/// field's walls only. 73: the readout and bodies, slice 4 (the logs and
/// the report): the `harms` table, the death row's `how`. 74: the readout
/// and bodies, slice 5 (the TAB paper doll): the `straps` and `shed`
/// tables (armour taken off and put on, loose armour pieces). 75:
/// creatures, slice 1a: the profile's `kind` and `form`. 76: creatures,
/// slice 1b: the `kind_materials` table (the orc's hide and muscle). 77:
/// creatures, slice 2 (the undead): the `vitals` table; the profile's
/// `undead` switch gone into its kind.
/// 78: weapons, batch 2: the épée, the ice pick, the pickaxe, the glaive
/// and the colossal sword, and ten more rack places (48..58: the third
/// row).
/// 79: firearms (ranged part 3, slice 1): the `pistol` and `round`
/// weapons and their rows, two more rack places (58, 59: the guns), a
/// gun's rounds at `Place::Quiver`.
/// 80: the pistol's voxel model (firearms, slice 1 fix: it had none, and
/// was drawn as a bar).
/// 81: firearms, slice 3: the `revolver` and `rifle` and their rounds
/// (`heavy-round`, `rifle-round`), four more rack places (60..64).
/// 82: the weapon lab, slice 5: the twenty melee weapons read from their
/// weapon files (their parts, zones, grips and lengths, and their models).
/// 86: inventory, slice 1: `Place::Hung` (the right hip, the back strap).
/// 87: inventory, slice 2: the quiver as an item (`Place::With`, the
/// quiver spot), 20 arrows a quiver, the racks' loose arrows.
/// 88: inventory, slice 3: the pack (`Place::InPack`, the pack spot), two
/// lying by each rack.
/// 89: weather, slice 1 (the grid): the `grid_cells` and `grid_clock`
/// tables.
/// 90: weather, slice 2 (rain): `GridClock::rain`.
/// 91: weather, slice 3 (snow): `GridCell::fell`, `GridClock::snow`,
/// `fallen`, `fall_rem`.
/// 92: weather, slice 4 (wind): `GridClock::wind`, `wind_dir`, `gust`,
/// `drifted`, `drift_rem`, `drift_oct`.
/// 93: weather, slice 5 (fog): `GridClock::fog`.
/// 94: weather, slice 6 (cold): the `warmth` table.
/// 95: weather, slice 7 (liquids): `GridCell::dye`.
/// 96: weather, slice 9 (the run's draw): the `run_weather` table.
/// 97: weather fix-ups.
/// 98: the performance pass, slice 4: the `held_by` view (items by what
/// holds them).
/// 99: rules as data, slice 5: the match in the store (`dm_match`,
/// `dm_seats`, `dm_players`, `dm_deaths` and their views).
/// 100: grappling, slice 1: the `grabs` table.
/// 101: cords (schema 29): the `tendon_ok` view moved fold3's derived
/// keyspace ids, so a store from before would not open (the deathmatch and
/// the guns-only match were off on gen 67 and 68).
/// 102: inventory, the carried slots: `Place::Pocket`.
pub const FORMAT_VERSION: u64 = 102;

/// The store was written by a different format than this code reads.
#[derive(Debug)]
pub struct FormatMismatch {
    pub stored: Option<u64>,
}

impl fmt::Display for FormatMismatch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.stored {
            Some(v) => write!(
                f,
                "stored format is {v}, this server reads {FORMAT_VERSION}"
            ),
            None => write!(
                f,
                "stored data has no format marker, this server reads {FORMAT_VERSION}"
            ),
        }
    }
}

impl std::error::Error for FormatMismatch {}

/// Stamp an empty database with `FORMAT_VERSION`; refuse one stamped
/// otherwise, or holding data but no stamp.
fn check_format(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let stored = tx.read().format.get()?;
        match stored {
            Some(FORMAT_VERSION) => Ok(()),
            None if tx.read().bodies.is_empty()? && tx.read().tuning.is_empty()? => {
                tx.format.set(FORMAT_VERSION)
            }
            stored => Err(fold3::Error::reject(FormatMismatch { stored })),
        }
    })
}

pub fn open(dir: &str) -> fold3::Result<Db<Arena>> {
    let db = Arena::open(dir).version(SCHEMA_VERSION).build()?;
    check_format(&db)?;
    Ok(db)
}

/// The marker file next to a store at `dir`: `<dir>.format`, holding the
/// `FORMAT_VERSION` that wrote it. It is read before fold3 opens the store,
/// because a store with an older row layout can fail inside fold3 itself
/// (a corrupt-looking log) before the in-store `format` cell is reached.
pub fn marker_path(dir: &str) -> std::path::PathBuf {
    std::path::PathBuf::from(format!("{dir}.format"))
}

/// A store set aside by [`open_store`]: the format its marker named (`None`
/// when it had none, or one that was not a number) and where it now is.
#[derive(Debug, PartialEq, Eq)]
pub struct MovedAside {
    pub from: Option<u64>,
    pub to: std::path::PathBuf,
}

/// Why [`open_store`] did not open the store.
#[derive(Debug)]
pub enum OpenError {
    /// Another process (another server) holds the store's lock: nothing was
    /// moved, opened or written.
    InUse,
    /// Anything else, with the old store's new place if it had already been
    /// set aside before the failure.
    Failed {
        why: String,
        moved: Option<MovedAside>,
    },
}

impl fmt::Display for OpenError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            OpenError::InUse => {
                f.write_str("another server is using this arena (its store is locked)")
            }
            OpenError::Failed { why, moved: None } => f.write_str(why),
            OpenError::Failed {
                why,
                moved: Some(m),
            } => write!(
                f,
                "{why} (the old store had already been moved to {})",
                m.to.display()
            ),
        }
    }
}

impl std::error::Error for OpenError {}

/// Whether another open store holds `<dir>/LOCK`: the probe takes the same
/// lock fold3 takes on open (`File::try_lock`, exclusive, non-blocking)
/// and lets go of it at once. No LOCK file means no open store.
fn in_use(dir: &str) -> Result<bool, String> {
    let path = std::path::Path::new(dir).join("LOCK");
    let file = match std::fs::OpenOptions::new().write(true).open(&path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("could not open {}: {e}", path.display())),
    };
    match file.try_lock() {
        Ok(()) => Ok(false), // released when `file` drops, before fold3 opens
        Err(std::fs::TryLockError::WouldBlock) => Ok(true),
        Err(std::fs::TryLockError::Error(e)) => {
            Err(format!("could not lock {}: {e}", path.display()))
        }
    }
}

/// Open the store at `dir`, first checking its marker file ([`marker_path`]).
/// A store another server has open (its lock held) is refused before
/// anything else ([`OpenError::InUse`]). A store whose marker names another
/// format, or a store with no marker at all, is neither opened nor deleted:
/// its directory is renamed aside to `<dir>.v<format or "unknown">-<now_secs>`
/// (with `-2`, `-3`… if that is taken) and a fresh store is made in its
/// place. An empty or missing directory is a fresh store. Once the store
/// opens and passes the in-store format check ([`open`]), the marker is
/// written if it says anything else (a temporary file renamed over it).
pub fn open_store(dir: &str, now_secs: u64) -> Result<(Db<Arena>, Option<MovedAside>), OpenError> {
    let failed = |why: String, moved: Option<MovedAside>| OpenError::Failed { why, moved };
    let marker = marker_path(dir);
    let is_store = std::fs::read_dir(dir).is_ok_and(|mut entries| entries.next().is_some());
    if is_store && in_use(dir).map_err(|why| failed(why, None))? {
        return Err(OpenError::InUse);
    }
    let text = std::fs::read_to_string(&marker).ok();
    let stored = text.as_deref().and_then(|t| t.trim().parse::<u64>().ok());
    let mut moved = None;
    if is_store && stored != Some(FORMAT_VERSION) {
        let version = stored.map_or("unknown".to_string(), |v| v.to_string());
        let base = format!("{dir}.v{version}-{now_secs}");
        let mut to = std::path::PathBuf::from(&base);
        for n in 2.. {
            if !to.exists() {
                break;
            }
            to = std::path::PathBuf::from(format!("{base}-{n}"));
        }
        std::fs::rename(dir, &to).map_err(|e| {
            failed(
                format!(
                    "could not move the old store {dir} aside to {}: {e}",
                    to.display()
                ),
                None,
            )
        })?;
        moved = Some(MovedAside { from: stored, to });
    }
    let db = match open(dir) {
        Ok(db) => db,
        Err(fold3::Error::Locked(_)) if moved.is_none() => return Err(OpenError::InUse),
        Err(e) => return Err(failed(e.to_string(), moved)),
    };
    let want = format!("{FORMAT_VERSION}\n");
    if text.as_deref() != Some(want.as_str()) {
        let tmp = std::path::PathBuf::from(format!("{dir}.format.tmp"));
        let written = std::fs::write(&tmp, &want).and_then(|()| std::fs::rename(&tmp, &marker));
        if let Err(e) = written {
            let _ = std::fs::remove_file(&tmp);
            let why = format!(
                "could not write the format marker {}: {e}",
                marker.display()
            );
            return Err(failed(why, moved));
        }
    }
    Ok((db, moved))
}

pub fn memory() -> Db<Arena> {
    let db = Arena::memory()
        .version(SCHEMA_VERSION)
        .build()
        .expect("in-memory arena schema builds");
    check_format(&db).expect("a fresh in-memory arena takes the format marker");
    db
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("duel-schema-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    fn stored_format(db: &Db<Arena>) -> Option<u64> {
        db.read(|r| r.format.get().unwrap())
    }

    #[test]
    fn fresh_database_gets_the_format() {
        let dir = temp_dir("fresh");
        let db = open(dir.to_str().unwrap()).unwrap();
        assert_eq!(stored_format(&db), Some(FORMAT_VERSION));
        db.close().unwrap();
        // and it reopens
        let db = open(dir.to_str().unwrap()).unwrap();
        assert_eq!(stored_format(&db), Some(FORMAT_VERSION));
        db.close().unwrap();
        assert_eq!(stored_format(&memory()), Some(FORMAT_VERSION));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn format_mismatch_is_refused() {
        let dir = temp_dir("mismatch");
        let path = dir.to_str().unwrap();
        let db = open(path).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.write(|tx| tx.format.set(FORMAT_VERSION + 1)).unwrap();
        db.close().unwrap();

        let err = open(path).err().expect("a different format is refused");
        let text = err.to_string();
        assert!(text.contains(&(FORMAT_VERSION + 1).to_string()), "{text}");
        assert!(text.contains(&FORMAT_VERSION.to_string()), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unmarked_nonempty_database_is_refused() {
        let dir = temp_dir("unmarked");
        let path = dir.to_str().unwrap();
        let db = open(path).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.write(|tx| tx.format.clear()).unwrap();
        db.close().unwrap();

        let err = open(path).err().expect("data without a marker is refused");
        assert!(err.to_string().contains("no format marker"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // -- the marker file and the upgrade path ------------------------------

    /// A fresh parent directory and the store's path in it, `<parent>/arena`.
    fn store_in(name: &str) -> (std::path::PathBuf, String) {
        let parent = temp_dir(name);
        std::fs::create_dir_all(&parent).unwrap();
        let store = parent.join("arena").to_str().unwrap().to_string();
        (parent, store)
    }

    fn marker(store: &str) -> String {
        std::fs::read_to_string(marker_path(store))
            .unwrap()
            .trim()
            .to_string()
    }

    fn bodies(db: &Db<Arena>) -> usize {
        db.read(|r| r.bodies.len().unwrap())
    }

    /// The directories in `parent` other than the store.
    fn set_aside(parent: &std::path::Path) -> Vec<String> {
        let mut out: Vec<String> = std::fs::read_dir(parent)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with("arena.v"))
            .collect();
        out.sort();
        out
    }

    #[test]
    fn new_body_starts_at_1000_and_counts_up() {
        let db = memory();
        let ids: Vec<BodyId> = (0..3)
            .map(|_| db.write(crate::bodies::new_body).unwrap())
            .collect();
        assert_eq!(ids, [FIRST_PIECE, FIRST_PIECE + 1, FIRST_PIECE + 2]);
        assert_eq!(FIRST_PIECE, 1000);
    }

    #[test]
    fn a_fresh_directory_gets_the_marker() {
        let (parent, store) = store_in("marker-fresh");
        let (db, moved) = open_store(&store, 1234).unwrap();
        assert!(moved.is_none());
        assert_eq!(marker(&store), FORMAT_VERSION.to_string());
        assert_eq!(marker_path(&store), parent.join("arena.format"));
        assert_eq!(bodies(&db), 0);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn a_matching_marker_opens_and_keeps_the_data() {
        let (parent, store) = store_in("marker-match");
        let (db, _) = open_store(&store, 1234).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.close().unwrap();
        let (db, moved) = open_store(&store, 5678).unwrap();
        assert!(moved.is_none());
        assert_eq!(bodies(&db), 2);
        assert!(set_aside(&parent).is_empty());
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn a_mismatched_marker_moves_the_store_aside_and_starts_fresh() {
        let (parent, store) = store_in("marker-old");
        let (db, _) = open_store(&store, 1234).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.close().unwrap();
        std::fs::write(marker_path(&store), "9\n").unwrap();
        // a store with an older row layout fails inside fold3 itself: it
        // must not be opened at all
        std::fs::write(std::path::Path::new(&store).join("MANIFEST"), [0xff, 0x00]).unwrap();

        let (db, moved) = open_store(&store, 1_800_000_000).unwrap();
        let moved = moved.expect("moved aside");
        assert_eq!(moved.from, Some(9));
        assert_eq!(moved.to, parent.join("arena.v9-1800000000"));
        assert_eq!(set_aside(&parent), ["arena.v9-1800000000"]);
        // nothing deleted: the old store is all there
        assert!(moved.to.join("MANIFEST").exists());
        assert_eq!(bodies(&db), 0, "a fresh arena");
        assert_eq!(marker(&store), FORMAT_VERSION.to_string());
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn a_store_without_a_marker_moves_aside_and_starts_fresh() {
        let (parent, store) = store_in("marker-none");
        let (db, _) = open_store(&store, 1234).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.close().unwrap();
        std::fs::remove_file(marker_path(&store)).unwrap();

        let (db, moved) = open_store(&store, 42).unwrap();
        let moved = moved.expect("moved aside");
        assert_eq!(moved.from, None);
        assert_eq!(moved.to, parent.join("arena.vunknown-42"));
        assert_eq!(bodies(&db), 0);
        assert_eq!(marker(&store), FORMAT_VERSION.to_string());
        db.close().unwrap();
        // the same second again: a second name, nothing overwritten
        std::fs::write(marker_path(&store), "garbage").unwrap();
        let (db, moved) = open_store(&store, 42).unwrap();
        assert_eq!(moved.unwrap().to, parent.join("arena.vunknown-42-2"));
        db.close().unwrap();
        assert_eq!(
            set_aside(&parent),
            ["arena.vunknown-42", "arena.vunknown-42-2"]
        );
        let _ = std::fs::remove_dir_all(&parent);
    }

    #[test]
    fn the_in_store_format_still_guards_a_marked_store() {
        let (parent, store) = store_in("marker-cell");
        let (db, _) = open_store(&store, 1234).unwrap();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        db.write(|tx| tx.format.set(FORMAT_VERSION + 1)).unwrap();
        db.close().unwrap();
        let err = open_store(&store, 1234).err().expect("refused");
        let text = err.to_string();
        assert!(text.contains(&(FORMAT_VERSION + 1).to_string()), "{text}");
        assert!(
            matches!(err, OpenError::Failed { moved: None, .. }),
            "{err:?}"
        );
        assert!(set_aside(&parent).is_empty(), "nothing moved on this path");
        let _ = std::fs::remove_dir_all(&parent);
    }

    /// Another server has the store open (its marker missing, as on the
    /// first start after markers came in): refused, and nothing moved.
    #[test]
    fn a_store_in_use_is_refused_and_not_moved() {
        let (parent, store) = store_in("marker-in-use");
        let (live, _) = open_store(&store, 1234).unwrap();
        crate::bodies::ensure_spawned_without_shield(&live).unwrap();
        std::fs::remove_file(marker_path(&store)).unwrap();
        for marker in [
            None,
            Some("9".to_string()),
            Some(FORMAT_VERSION.to_string()),
        ] {
            if let Some(text) = &marker {
                std::fs::write(marker_path(&store), text).unwrap();
            }
            let err = open_store(&store, 99).err().expect("refused");
            assert!(matches!(err, OpenError::InUse), "{marker:?}: {err:?}");
            assert!(err.to_string().contains("another server"), "{err}");
            assert!(set_aside(&parent).is_empty(), "{marker:?}: nothing moved");
            assert!(std::path::Path::new(&store).join("LOCK").exists());
        }
        // the live store is untouched and still works
        assert_eq!(bodies(&live), 2);
        live.close().unwrap();
        // once it is closed the same directory opens (the marker matches)
        let (db, moved) = open_store(&store, 99).unwrap();
        assert!(moved.is_none());
        assert_eq!(bodies(&db), 2);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    /// A failure after the old store was set aside says where it went.
    #[test]
    fn a_failure_after_the_move_says_what_was_moved() {
        let (parent, store) = store_in("marker-late");
        let (db, _) = open_store(&store, 1234).unwrap();
        db.close().unwrap();
        // a marker that cannot be read, nor replaced: a directory
        std::fs::remove_file(marker_path(&store)).unwrap();
        std::fs::create_dir(marker_path(&store)).unwrap();
        let err = open_store(&store, 77)
            .err()
            .expect("the marker cannot be written");
        let OpenError::Failed {
            moved: Some(moved), ..
        } = &err
        else {
            panic!("{err:?}")
        };
        assert_eq!(moved.to, parent.join("arena.vunknown-77"));
        assert!(moved.to.exists());
        assert!(err.to_string().contains("arena.vunknown-77"), "{err}");
        let _ = std::fs::remove_dir_all(&parent);
    }

    /// The marker is written only when it says something else, and then
    /// whole (a temporary file renamed over it), never truncated in place.
    #[test]
    fn the_marker_is_rewritten_only_when_it_differs() {
        use std::os::unix::fs::MetadataExt;
        let (parent, store) = store_in("marker-rewrite");
        let (db, _) = open_store(&store, 1234).unwrap();
        db.close().unwrap();
        let inode = || std::fs::metadata(marker_path(&store)).unwrap().ino();
        let first = inode();
        let (db, _) = open_store(&store, 1234).unwrap();
        db.close().unwrap();
        assert_eq!(inode(), first, "the same marker: left alone");
        // the same format, written differently: rewritten as the code writes it
        std::fs::write(marker_path(&store), format!(" {FORMAT_VERSION} ")).unwrap();
        let (db, moved) = open_store(&store, 1234).unwrap();
        db.close().unwrap();
        assert!(moved.is_none());
        assert_eq!(
            std::fs::read_to_string(marker_path(&store)).unwrap(),
            format!("{FORMAT_VERSION}\n")
        );
        let names: Vec<String> = std::fs::read_dir(&parent)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert!(!names.iter().any(|n| n.ends_with(".tmp")), "{names:?}");
        let _ = std::fs::remove_dir_all(&parent);
    }

    fn voxel(x: i16, state: VoxelState) -> (VoxelKey, VoxelRow) {
        (
            VoxelKey {
                body: 1,
                part: 0,
                x,
                y: 0,
                z: 0,
            },
            VoxelRow {
                tissue: Tissue::Bone,
                state,
                mark: 0,
            },
        )
    }

    #[test]
    fn mass_counts_include_damaged_cells_and_follow_changes_and_rollback() {
        let db = memory();
        let item = ItemVoxel {
            x: 0, y: 0, z: 0, material: 2, purpose: 0, zone: 0,
            state: crate::items::WHOLE, mark: 0, rgb: [0; 3], matter: Vec::new(), part: 0,
        };
        let (key, row) = voxel(0, VoxelState::Crushed);
        db.write(|tx| {
            tx.voxels.upsert(key.clone(), row.clone())?;
            tx.voxels.extend([voxel(1, VoxelState::Charred), voxel(2, VoxelState::Intact)])?;
            tx.item_voxels.upsert((7, 0), item.clone())?;
            tx.item_voxels.upsert((7, 1), item.clone())
        }).unwrap();

        let edit = |tx: &mut ArenaWrite<'_>| -> fold3::Result<()> {
            tx.voxels.remove(&key)?;
            tx.voxels.upsert(VoxelKey { body: FIRST_PIECE, ..key.clone() }, row.clone())?;
            tx.item_voxels.remove(&(7, 0))?;
            tx.item_voxels.upsert((7, 1), ItemVoxel { material: 3, ..item.clone() })?;
            // The write side sees edits, the starting snapshot still has both cells.
            assert_eq!(tx.tissue_cells.get(&(1, Tissue::Bone))?, Some(2));
            assert_eq!(tx.material_cells.get(&(7, 2))?, None);
            assert_eq!(tx.read().material_cells.get(&(7, 2))?, Some(2));
            Ok(())
        };
        let aborted = db.write(|tx| {
            edit(tx)?;
            Err::<(), _>(fold3::Error::reject(std::io::Error::other("discard the strike")))
        });
        assert!(aborted.is_err());
        db.read(|r| {
            assert_eq!(r.tissue_cells.get(&(1, Tissue::Bone)).unwrap(), Some(3));
            assert_eq!(r.material_cells.get(&(7, 2)).unwrap(), Some(2));
        });
        db.write(edit).unwrap();
        db.read(|r| {
            assert_eq!(r.tissue_cells.get(&(1, Tissue::Bone)).unwrap(), Some(2));
            assert_eq!(r.tissue_cells.get(&(FIRST_PIECE, Tissue::Bone)).unwrap(), Some(1));
            assert_eq!(r.material_cells.get(&(7, 2)).unwrap(), None);
            assert_eq!(r.material_cells.get(&(7, 3)).unwrap(), Some(1));
        });
    }

    #[test]
    fn intact_counts_follow_voxels() {
        let db = memory();
        db.write(|tx| {
            tx.voxels.extend([
                voxel(0, VoxelState::Intact),
                voxel(1, VoxelState::Intact),
                voxel(2, VoxelState::Intact),
                voxel(3, VoxelState::Crushed),
            ])
        })
        .unwrap();
        let key = (1, 0, Tissue::Bone);
        db.read(|r| assert_eq!(r.intact.get(&key).unwrap(), Some(3)));
        db.write(|tx| tx.voxels.remove(&voxel(0, VoxelState::Intact).0))
            .unwrap();
        db.read(|r| assert_eq!(r.intact.get(&key).unwrap(), Some(2)));
    }
}
