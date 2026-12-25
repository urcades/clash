//! Seed rows for materials, weapons and attacks, and their JSON view.

use fold3::schema::Db;
use paperdoll::Json;

use crate::schema::{
    Arena, ArenaRead, Attack, Contact, ItemMaterial, Material, Part, Plate, Tissue, Weapon, Zone,
};

const fn material(
    shear_y: i32,
    shear_f: i32,
    impact_y: i32,
    impact_f: i32,
    absorb_pm: i32,
) -> Material {
    Material {
        shear_y,
        shear_f,
        impact_y,
        impact_f,
        absorb_pm,
    }
}

/// The viewer demo's tissue materials, `absorb` in per mille.
const MATERIALS: [(Tissue, Material); 19] = [
    (Tissue::Skin, material(20, 40, 15, 50, 100)),
    (Tissue::Fat, material(25, 45, 20, 60, 350)),
    (Tissue::Muscle, material(35, 60, 30, 70, 250)),
    (Tissue::Bone, material(115, 130, 40, 80, 200)),
    (Tissue::Nerve, material(30, 30, 45, 40, 50)),
    // (the organs' own matter, as Dwarf Fortress gives each organ its own
    // tissue; they all shared the Gut's row, 15, 30, 20, 60, 150, before)
    // the brain keeps the old row: the head blows' lethality is calibrated
    // on it (strike's `weapons_on_the_real_body`), and the skull is its
    // armour
    (Tissue::Brain, material(15, 30, 20, 60, 150)),
    // the heart: a thick muscular wall, nearly muscle
    (Tissue::Heart, material(30, 55, 30, 70, 250)),
    // the lungs: spongy and full of air; a point or edge goes in easily,
    // but they cushion a blunt blow like fat
    (Tissue::Lung, material(12, 25, 25, 50, 350)),
    (Tissue::Gut, material(15, 30, 20, 60, 150)),
    (Tissue::Armor, material(145, 160, 70, 120, 150)),
    // an eye cuts and pierces like fat, but takes no more of a blow than
    // the skin it sits in (Skin's absorb)
    (Tissue::EyeLeft, material(25, 45, 20, 60, 100)),
    (Tissue::EyeRight, material(25, 45, 20, 60, 100)),
    // an artery is a relabelled muscle cell: Muscle's material exactly, so
    // a blow carves the body as it did before the arteries went in
    (Tissue::Artery, material(35, 60, 30, 70, 250)),
    // the gut's organs (relabelled gut cells), each its own matter now:
    // the stomach a muscular sack; the intestine tough, slippery loops that
    // roll from a blow; the liver dense and friable, split by a blunt blow
    // as easily as cut; the spleen the most friable of all
    (Tissue::Stomach, material(20, 40, 22, 60, 200)),
    (Tissue::Intestine, material(18, 40, 20, 60, 300)),
    (Tissue::Liver, material(12, 25, 12, 40, 150)),
    (Tissue::Spleen, material(10, 22, 10, 35, 150)),
    // (cords) a tendon is a tough cord: harder to cut than muscle, far
    // short of bone, and it takes a bruise without parting
    (Tissue::Tendon, material(55, 80, 45, 90, 200)),
    // the feeling nerve runs in the muscle and is cut and crushed as the
    // muscle it was: with the nerve's matter a heavy mace blow tore it out
    // and freed the upper arm (`weapons_on_the_real_body`)
    (Tissue::Sense, material(35, 60, 30, 70, 250)),
];

/// The one row every organ (brain, heart, lung, the gut's) shared before
/// each had its own.
const ORGAN_ONCE: Material = material(15, 30, 20, 60, 150);

/// (density kg/m³, shear_y, shear_f, impact_y, impact_f, absorb_pm,
/// keen_pm, shatter_pm, point_pm, spread_pm).
const fn item_material(
    density: i32,
    shear_y: i32,
    shear_f: i32,
    impact_y: i32,
    impact_f: i32,
    absorb_pm: i32,
    keen_pm: i32,
    shatter_pm: i32,
    point_pm: i32,
    spread_pm: i32,
) -> ItemMaterial {
    ItemMaterial {
        density,
        shear_y,
        shear_f,
        impact_y,
        impact_f,
        absorb_pm,
        keen_pm,
        shatter_pm,
        point_pm,
        spread_pm,
    }
}

/// What items are made of. `density` in kilograms per cubic metre; the
/// rest in the tissues' units (bone is 115, 130, 40, 80, 200); then (items
/// as matter, slice 2a) how keen an edge of it is when whole, per mille:
/// steel takes a good edge, iron a duller one, the rest none. Wood's
/// impact_y is 30 (slice 2a's tuning, was 45): a heavy blunt blow snaps a
/// shaft an edge only marks.
///
/// Slice 2b: obsidian, volcanic glass, keener than steel (1600) and
/// brittle: it yields at a fraction of steel's, and a blunt blow on it at
/// 1.5 × a voxel's threshold shatters it across (`shatter_pm`); stone, the
/// arena's floor and walls as an item material (granite: hard, dense,
/// never an edge), what a swing into them meets.
const ITEM_MATERIALS: [(&str, ItemMaterial); 23] = [
    ("steel", item_material(7850, 400, 600, 300, 500, 50, 1000, 0, 4000, 850)),
    ("iron", item_material(7700, 320, 480, 240, 420, 60, 900, 0, 4000, 850)),
    ("wood", item_material(700, 60, 95, 30, 85, 300, 0, 0, 1000, 850)),
    ("leather", item_material(900, 30, 55, 25, 75, 400, 0, 0, 1000, 850)),
    ("padding", item_material(250, 12, 28, 30, 95, 700, 0, 0, 1000, 850)),
    ("obsidian", item_material(2400, 120, 60, 90, 70, 30, 1600, 1500, 1000, 850)),
    ("stone", item_material(2700, 900, 1200, 800, 1100, 20, 0, 0, 4000, 850)),
    // (slice 3a-1: armour's mail and cloth, its plate steel; slice 3a-2:
    // the last column is what a point must bring to pass a worn voxel, per
    // mille of its shear yield: mail's rings part for a point, plate turns
    // it; and then how much of a blunt blow short of a dent it spreads
    // away: plate most, cloth a little, mail nothing)
    ("mail", item_material(7800, 360, 520, 120, 300, 40, 0, 0, 200, 0)),
    ("cloth", item_material(300, 25, 45, 20, 70, 250, 0, 0, 600, 200)),
    // (Shellshock: power armour) its strike face, a hard ceramic (boron
    // carbide's kind): far harder than steel against a point, so a fresh
    // face stops a round, but brittle: it never dents (no spread past its
    // yield: `shatter_pm`), and a round that meets it shatters it round
    // the hit (`armour.shatter_mm`), so the next one there meets only the
    // backing. Light for its strength.
    ("ceramic", item_material(2500, 2600, 900, 160, 260, 120, 0, 1000, 4000, 900)),
    // its backing: woven aramid fibre, soft armour. It catches a point
    // (a round's flattened nose, a spall) well for its weight, spreads a
    // blunt blow a little, and an edge near its gate slips through it.
    ("aramid", item_material(1440, 300, 520, 60, 160, 450, 0, 0, 9000, 400)),
    // (outfits: the cosmetics' materials, game/client/outfit.js; no item
    // or worn voxel is made of them yet, so nothing meets them) bronze, a
    // softer, heavier steel that takes a duller edge; scale (lamellar:
    // small plates laced on leather), between mail and plate; fur and
    // straw, cloth that hardly stops anything; polymer, light moulded
    // plastic that cracks past twice a voxel's threshold; glass (a visor),
    // brittle as obsidian and nearly as keen once broken.
    ("bronze", item_material(8800, 300, 480, 220, 420, 60, 800, 0, 4000, 800)),
    ("scale", item_material(4200, 340, 500, 160, 340, 80, 0, 0, 2500, 400)),
    ("fur", item_material(350, 18, 35, 20, 70, 500, 0, 0, 500, 250)),
    ("straw", item_material(120, 6, 12, 5, 20, 300, 0, 0, 200, 100)),
    ("polymer", item_material(1200, 60, 90, 40, 80, 200, 0, 2000, 1000, 500)),
    ("glass", item_material(2500, 70, 50, 50, 60, 20, 1200, 1200, 1000, 850)),
    // (the weapon metals: `crate::forge`, whose top says what each figure
    // does for a blade) brass, soft and showy; high steel, a better steel;
    // star iron, fallen from the sky: the heaviest, for hammers; mithril,
    // about half steel's weight, quick and very keen; adamantine, the
    // hardest metal and the keenest, heavier than steel, for going through
    // armour; sawatsa, high jade, past them all: a stone lighter than any
    // of them, whose edge goes through plate and does not dull.
    ("brass", item_material(8500, 220, 380, 160, 330, 70, 650, 0, 4000, 750)),
    ("high-steel", item_material(7850, 520, 780, 390, 650, 40, 1200, 0, 4600, 870)),
    ("star-iron", item_material(10_500, 480, 720, 480, 780, 30, 1100, 0, 4400, 900)),
    ("mithril", item_material(4200, 800, 1120, 430, 700, 40, 1650, 0, 6400, 880)),
    ("adamantine", item_material(9200, 1000, 1400, 750, 1100, 20, 1700, 0, 8000, 920)),
    ("sawatsa", item_material(3300, 16_000, 22_000, 4000, 5600, 20, 2000, 0, 12_000, 950)),
];

/// A part's weight in grams: its length times its cross-section times
/// `density` (kg/m³), mm³ × kg/m³ ÷ 1 000 000 = g, rounded down.
pub fn part_g(part: &Part, density: i32) -> i64 {
    let len = i64::from(part.to_mm) - i64::from(part.from_mm);
    let g = len * i64::from(part.width_mm) * i64::from(part.thickness_mm) * i64::from(density);
    g.div_euclid(1_000_000)
}

/// A weapon's weight in grams: the sum of its parts' ([`part_g`]), each
/// at the density of its material as `materials` gives it. A part whose
/// material has no row weighs nothing (the seed has none). Derived every
/// time it is needed: no row stores it.
pub fn weight_g(weapon: &Weapon, materials: &impl Fn(&str) -> Option<ItemMaterial>) -> i64 {
    weapon
        .parts
        .iter()
        .map(|p| materials(&p.material).map_or(0, |m| part_g(p, m.density)))
        .sum()
}

/// [`weight_g`] with the materials read from the arena, for callers inside
/// a transaction.
pub fn weight_in(r: &ArenaRead<'_>, weapon: &Weapon) -> fold3::Result<i64> {
    let mut sum = 0;
    for p in &weapon.parts {
        if let Some(m) = r.item_materials.get(&p.material)? {
            sum += part_g(p, m.density);
        }
    }
    Ok(sum)
}

/// The bare fist: the weapon a body strikes with when it holds nothing.
/// It is a weapon row and two attack rows, never an item: it is never on
/// the rack, in `items` or in `holds`.
pub const BARE: &str = "fist";

/// (base_momentum, windup_ms, active_ms, recover_ms).
const fn attack(base_momentum: i32, windup_ms: i32, active_ms: i32, recover_ms: i32) -> Attack {
    Attack {
        base_momentum,
        windup_ms,
        active_ms,
        recover_ms,
    }
}

/// The broadsword's rows are the calibrated ones; the others are starting
/// points.
const ATTACKS: [(&str, &str, Attack); 110] = [
    ("broadsword", "light", attack(88, 180, 160, 260)),
    ("broadsword", "heavy", attack(500, 420, 200, 480)),
    // (slice 2b: the obsidian blade, the broadsword's rows; the force
    // model derives what it swings from its matter)
    ("obsidian", "light", attack(88, 180, 160, 260)),
    ("obsidian", "heavy", attack(500, 420, 200, 480)),
    ("dagger", "light", attack(80, 120, 110, 180)),
    ("dagger", "heavy", attack(220, 280, 140, 320)),
    ("spear", "light", attack(80, 220, 180, 300)),
    ("spear", "heavy", attack(90, 460, 220, 520)),
    ("mace", "light", attack(140, 260, 180, 340)),
    ("mace", "heavy", attack(785, 520, 220, 600)),
    ("morning-star", "light", attack(160, 300, 190, 380)),
    ("morning-star", "heavy", attack(780, 580, 230, 660)),
    ("gloves", "light", attack(100, 100, 120, 160)),
    ("gloves", "heavy", attack(230, 220, 140, 260)),
    // the bare heavy bruises (from 95) and breaks nothing (to 150) at every
    // roll, uncharged and standing; 120 sits in the middle (`bare_heavy_scan`)
    (BARE, "light", attack(60, 100, 120, 160)),
    (BARE, "heavy", attack(120, 220, 140, 260)),
    // the other grip: a one-handed weapon held in two hands hits harder and
    // slower to recover (force x 4/3, wind-up and active x 5/6, recovery
    // x 5/3); the two-handed spear held in one hand is the reverse (force
    // x 3/4, wind-up and active x 5/6, recovery x 4/5)
    ("broadsword", "light-2h", attack(117, 150, 133, 433)),
    ("broadsword", "heavy-2h", attack(667, 350, 167, 800)),
    ("mace", "light-2h", attack(187, 217, 150, 567)),
    ("mace", "heavy-2h", attack(1047, 433, 183, 1000)),
    ("morning-star", "light-2h", attack(213, 250, 158, 633)),
    ("morning-star", "heavy-2h", attack(1040, 483, 192, 1100)),
    ("spear", "light-1h", attack(60, 183, 150, 240)),
    ("spear", "heavy-1h", attack(68, 383, 183, 416)),
    // the shields' shove with the face and blow with the rim (stage 3D-3):
    // starting points
    ("round-shield", "light", attack(110, 160, 140, 300)),
    ("round-shield", "heavy", attack(200, 300, 160, 420)),
    ("kite-shield", "light", attack(150, 220, 160, 380)),
    ("kite-shield", "heavy", attack(240, 380, 180, 520)),
    // the buckler's (stage 3D-3b): starting points
    ("buckler", "light", attack(90, 130, 120, 240)),
    ("buckler", "heavy", attack(160, 240, 140, 340)),
    // the second row's nine (starting points). The slicers are lighter
    // than the sword and swing a little quicker for about its force (their
    // thin edges cut as well; their lightness is what loses clashes and
    // guards, from their parts); the katana in two hands by the rule above
    ("scimitar", "light", attack(88, 160, 150, 230)),
    ("scimitar", "heavy", attack(480, 380, 190, 440)),
    ("falchion", "light", attack(95, 170, 155, 245)),
    ("falchion", "heavy", attack(520, 400, 195, 460)),
    ("machete", "light", attack(80, 140, 130, 200)),
    ("machete", "heavy", attack(400, 330, 170, 380)),
    ("katana", "light", attack(90, 165, 150, 240)),
    ("katana", "heavy", attack(500, 400, 190, 460)),
    ("katana", "light-2h", attack(120, 138, 125, 400)),
    ("katana", "heavy-2h", attack(667, 333, 158, 767)),
    // the rapier's force is low (its cut is weak); its keen point
    // (`pierce_pm`) is what makes its thrust
    ("rapier", "light", attack(70, 150, 150, 230)),
    ("rapier", "heavy", attack(280, 360, 190, 420)),
    // the great weapons and the sledgehammer: two hands, slow, much force
    ("zweihander", "light", attack(200, 240, 165, 580)),
    ("zweihander", "heavy", attack(1100, 500, 210, 1050)),
    ("executioners-sword", "light", attack(170, 230, 165, 540)),
    ("executioners-sword", "heavy", attack(950, 480, 200, 1000)),
    ("sledgehammer", "light", attack(220, 300, 180, 650)),
    ("sledgehammer", "heavy", attack(1300, 600, 230, 1200)),
    ("axe", "light", attack(110, 220, 170, 300)),
    ("axe", "heavy", attack(600, 460, 210, 540)),
    // the third row (weapons, batch 2; starting points): the épée a light
    // thruster quicker than the rapier, its cut weak; the ice pick the
    // dagger's stab and less; the pickaxe, the glaive and the colossal
    // sword two hands, slow, much force (the colossal sword the slowest of
    // all: the force model derives what it truly swings from its matter)
    ("epee", "light", attack(60, 140, 140, 210)),
    ("epee", "heavy", attack(240, 340, 180, 400)),
    ("ice-pick", "light", attack(70, 110, 100, 170)),
    ("ice-pick", "heavy", attack(200, 250, 130, 290)),
    ("pickaxe", "light", attack(200, 300, 180, 620)),
    ("pickaxe", "heavy", attack(1150, 580, 220, 1150)),
    ("glaive", "light", attack(180, 250, 175, 600)),
    ("glaive", "heavy", attack(950, 520, 220, 1050)),
    ("colossal-sword", "light", attack(380, 420, 240, 1100)),
    ("colossal-sword", "heavy", attack(2200, 850, 300, 1900)),
    // (the bow, ranged slice 1) swung, a light wooden stick: starting
    // points, never clicked (its buttons draw); read where it meets a blow
    (crate::shot::BOW, "light", attack(40, 200, 160, 260)),
    (crate::shot::BOW, "heavy", attack(90, 380, 190, 420)),
    // (ranged part 3, slice 5) the longbow swung: a longer, heavier stave
    (crate::shot::LONGBOW, "light", attack(60, 240, 170, 320)),
    (crate::shot::LONGBOW, "heavy", attack(140, 440, 200, 520)),
    // (slice 5b) the crossbow swung: a heavy wooden club
    (crate::shot::CROSSBOW, "light", attack(160, 300, 190, 520)),
    (crate::shot::CROSSBOW, "heavy", attack(420, 560, 230, 900)),
    // (slice 6) a throwing knife in the hand: a light dagger; the javelin a
    // light spear in one hand
    (crate::hurl::KNIFE, "light", attack(50, 110, 100, 160)),
    (crate::hurl::KNIFE, "heavy", attack(140, 240, 130, 280)),
    (crate::hurl::JAVELIN, "light", attack(60, 200, 170, 280)),
    (crate::hurl::JAVELIN, "heavy", attack(80, 400, 210, 460)),
    // (firearms, slice 1) the pistol swung: a small steel club
    (crate::gun::PISTOL, "light", attack(70, 160, 140, 240)),
    (crate::gun::PISTOL, "heavy", attack(200, 360, 170, 400)),
    // (firearms, slice 3) the revolver a little heavier; the rifle a
    // two-handed butt-stroke
    (crate::gun::REVOLVER, "light", attack(80, 170, 140, 250)),
    (crate::gun::REVOLVER, "heavy", attack(240, 380, 180, 420)),
    (crate::gun::RIFLE, "light", attack(200, 260, 180, 420)),
    (crate::gun::RIFLE, "heavy", attack(700, 520, 240, 760)),
    // (Shellshock) the shotgun and the carbine butt-stroke as the rifle
    (crate::gun::SHOTGUN, "light", attack(200, 260, 180, 420)),
    (crate::gun::SHOTGUN, "heavy", attack(700, 520, 240, 760)),
    (crate::gun::CARBINE, "light", attack(180, 240, 170, 400)),
    (crate::gun::CARBINE, "heavy", attack(600, 480, 230, 700)),
    // (modern guns) the long guns butt-stroke as the rifle, the heavy ones
    // slower; the handguns club as the revolver
    (crate::gun::SNIPER, "light", attack(220, 280, 190, 460)),
    (crate::gun::SNIPER, "heavy", attack(760, 560, 250, 800)),
    (crate::gun::GATLING, "light", attack(300, 380, 220, 600)),
    (crate::gun::GATLING, "heavy", attack(900, 700, 280, 1000)),
    (crate::gun::HAND_CANNON, "light", attack(90, 180, 150, 260)),
    (crate::gun::HAND_CANNON, "heavy", attack(260, 400, 180, 440)),
    // (the hand cannon fires only in both hands: its two-handed grip)
    (crate::gun::HAND_CANNON, "light-2h", attack(110, 190, 150, 270)),
    (crate::gun::HAND_CANNON, "heavy-2h", attack(320, 420, 180, 460)),
    (crate::gun::BURST_RIFLE, "light", attack(190, 250, 175, 410)),
    (crate::gun::BURST_RIFLE, "heavy", attack(650, 500, 235, 730)),
    (crate::gun::LMG, "light", attack(240, 320, 200, 500)),
    (crate::gun::LMG, "heavy", attack(800, 600, 260, 860)),
    (crate::gun::BEAM, "light", attack(200, 300, 190, 460)),
    (crate::gun::BEAM, "heavy", attack(700, 560, 250, 800)),
    (crate::gun::GRENADE_LAUNCHER, "light", attack(200, 300, 190, 460)),
    (crate::gun::GRENADE_LAUNCHER, "heavy", attack(700, 560, 250, 800)),
    (crate::gun::FLAMETHROWER, "light", attack(200, 300, 190, 460)),
    (crate::gun::FLAMETHROWER, "heavy", attack(700, 560, 250, 800)),
    (crate::gun::SLUG_GUN, "light", attack(200, 260, 180, 420)),
    (crate::gun::SLUG_GUN, "heavy", attack(700, 520, 240, 760)),
    (crate::gun::SMG, "light", attack(80, 170, 140, 250)),
    (crate::gun::SMG, "heavy", attack(220, 370, 175, 410)),
    (crate::gun::SMG, "light-2h", attack(100, 180, 145, 260)),
    (crate::gun::SMG, "heavy-2h", attack(270, 390, 175, 430)),
    // (modern guns, slice 2a) the charge pistol clubs as the pistol
    (crate::gun::CHARGE_PISTOL, "light", attack(70, 160, 140, 240)),
    (crate::gun::CHARGE_PISTOL, "heavy", attack(200, 360, 170, 400)),
    // (hazards, slice 3) the torch, a weak club in one hand; the oil pot,
    // a bonk (it is for throwing)
    (crate::fire::TORCH, "light", attack(60, 200, 160, 280)),
    (crate::fire::TORCH, "heavy", attack(260, 420, 200, 480)),
    (crate::fire::POT, "light", attack(60, 220, 160, 300)),
    (crate::fire::POT, "heavy", attack(200, 440, 200, 500)),
];

/// The bow (ranged, slice 1): each bow row's draw weight and speed
/// ([`crate::schema::BowRow`]). A longbow later is another row.
pub const BOWS: [(&str, crate::schema::BowRow); 3] = [
    (
        crate::shot::BOW,
        crate::schema::BowRow {
            draw_pm: 1000,
            speed_mm_s: 50_000,
        },
    ),
    // (ranged part 3, slice 5) the longbow: half as heavy again to draw, a
    // faster arrow; a default body draws it to about 95 %
    (
        crate::shot::LONGBOW,
        crate::schema::BowRow {
            draw_pm: 1500,
            speed_mm_s: 60_000,
        },
    ),
    // (slice 5b) the crossbow: spanned with a lever, over
    // `shot::SPAN_MS` × its draw weight ÷ the body's muscle, all or
    // nothing; every bolt leaves at its full speed, whoever spans it
    (
        crate::shot::CROSSBOW,
        crate::schema::BowRow {
            draw_pm: 1000,
            speed_mm_s: 65_000,
        },
    ),
];

/// Throwing (ranged, part 2, slice 1): how each thrown weapon leaves the
/// hand ([`crate::schema::ThrowRow`]), one shape per family, the one
/// authored fact about a throw: point first (the dagger, the spear), end
/// over end (the blades and the hafted heads; slice 3: the bow) or flat
/// (the shields). The gloves, the fist and the arrow have none: they are
/// not thrown.
pub const THROWS: [(&str, u8); 46] = {
    use crate::throw::{FLAT, POINT, TUMBLE};
    [
        ("dagger", POINT),
        ("spear", POINT),
        ("broadsword", TUMBLE),
        ("obsidian", TUMBLE),
        ("scimitar", TUMBLE),
        ("falchion", TUMBLE),
        ("machete", TUMBLE),
        ("katana", TUMBLE),
        ("rapier", TUMBLE),
        ("zweihander", TUMBLE),
        ("executioners-sword", TUMBLE),
        ("mace", TUMBLE),
        ("morning-star", TUMBLE),
        ("sledgehammer", TUMBLE),
        ("axe", TUMBLE),
        ("round-shield", FLAT),
        ("kite-shield", FLAT),
        ("buckler", FLAT),
        (crate::shot::BOW, TUMBLE),
        (crate::shot::LONGBOW, TUMBLE),
        (crate::shot::CROSSBOW, TUMBLE),
        (crate::hurl::KNIFE, POINT),
        (crate::hurl::JAVELIN, POINT),
        // (weapons, batch 2) the ice pick point first, as the dagger; the
        // rest end over end
        ("epee", TUMBLE),
        ("ice-pick", POINT),
        ("pickaxe", TUMBLE),
        ("glaive", TUMBLE),
        ("colossal-sword", TUMBLE),
        // (hazards, slice 3) end over end
        (crate::fire::TORCH, TUMBLE),
        (crate::fire::POT, TUMBLE),
        // (firearms, slice 1) end over end; (slice 3) the revolver and rifle too
        (crate::gun::PISTOL, TUMBLE),
        (crate::gun::REVOLVER, TUMBLE),
        (crate::gun::RIFLE, TUMBLE),
        (crate::gun::SHOTGUN, TUMBLE),
        (crate::gun::CARBINE, TUMBLE),
        (crate::gun::SNIPER, TUMBLE),
        (crate::gun::GATLING, TUMBLE),
        (crate::gun::HAND_CANNON, TUMBLE),
        (crate::gun::BURST_RIFLE, TUMBLE),
        (crate::gun::LMG, TUMBLE),
        (crate::gun::SLUG_GUN, TUMBLE),
        (crate::gun::SMG, TUMBLE),
        (crate::gun::CHARGE_PISTOL, TUMBLE),
        (crate::gun::BEAM, TUMBLE),
        (crate::gun::GRENADE_LAUNCHER, TUMBLE),
        (crate::gun::FLAMETHROWER, TUMBLE),
    ]
};

/// Throwing, slice 3: the share of a thrown thing's blow that lands
/// ([`crate::schema::ThrowRow::blow_pm`]), per mille, for the rows whose
/// share is not 1000. The bow's long, thin, springy limbs take most of a
/// blow in bending: thrown, it lands like a stick (the owner's "highly
/// ineffectual"), a bruise at most, never a break (tuned so a full-speed
/// bow to a bare head bruises and breaks nothing: 150 bruised nothing,
/// 200 a few voxels; crushing begins above 600).
/// Firearms, slice 1: what of a point's piercing cost a round's nose pays,
/// per mille (blunter than an arrow's bodkin, `shot::ARROW_PIERCE_PM`).
pub const ROUND_PIERCE_PM: i32 = 400;

/// Firearms, slice 1: the `arms` frame's `guns` object ([`crate::gun::GUNS`]).
fn guns_frame() -> Vec<(String, Json)> {
    crate::gun::GUNS
        .iter()
        .map(|(id, g)| {
            (
                id.to_string(),
                obj(vec![
                    ("round", Json::Str(g.round.into())),
                    ("speed_mm_s", Json::Int(g.speed_mm_s.into())),
                    ("mag", Json::Int(g.mag.into())),
                    ("spare", Json::Int(g.spare.into())),
                    ("cycle_ms", Json::Int(g.cycle_ms.into())),
                    ("kick_mrad", Json::Int(g.kick_mrad.into())),
                    // (slice 3) held, it fires on; a round at a time, ms
                    ("auto", Json::Bool(g.auto)),
                    ("round_ms", Json::Int(g.round_ms.into())),
                    // (Shellshock) pellets a pull; the cone and its bloom, mrad
                    ("pellets", Json::Int(g.pellets.into())),
                    ("spread_mrad", Json::Int(g.spread_mrad.into())),
                    ("bloom_mrad", Json::Int(g.bloom_mrad.into())),
                    ("bloom_most_mrad", Json::Int(g.bloom_most_mrad.into())),
                    // (modern guns) its own reload, both hands, burst, spin,
                    // zoom and aimed cone
                    ("reload_ms", Json::Int(g.reload_ms.into())),
                    ("two_hand", Json::Bool(g.two_hand)),
                    ("burst", Json::Int(g.burst.into())),
                    ("rest_ms", Json::Int(g.rest_ms.into())),
                    ("spin_ms", Json::Int(g.spin_ms.into())),
                    ("zoom_pm", Json::Int(g.zoom_pm.into())),
                    ("aimed_pm", Json::Int(g.aimed_pm.into())),
                    // (slice 2a) a battery's: the charge, its cost, the vent
                    ("battery", Json::Bool(g.battery)),
                    ("charge_ms", Json::Int(g.charge_ms.into())),
                    ("charge_cells", Json::Int(g.charge_cells.into())),
                    ("vent_shots", Json::Int(g.vent_shots.into())),
                    ("vent_ms", Json::Int(g.vent_ms.into())),
                ]),
            )
        })
        .collect()
}

pub const THROW_BLOWS: [(&str, i32); 2] = [(crate::shot::BOW, 200), (crate::shot::LONGBOW, 200)];

/// The share of `weapon`'s thrown blow that lands, per mille
/// ([`THROW_BLOWS`], else 1000).
pub fn throw_blow_pm(weapon: &str) -> i32 {
    THROW_BLOWS.iter().find(|(w, _)| *w == weapon).map_or(1000, |(_, pm)| *pm)
}

/// The other grip: one hand becomes two and two becomes one.
pub fn other_grip(weapon_hands: u8) -> u8 {
    if weapon_hands >= 2 { 1 } else { 2 }
}

/// The attack row for `kind` held in `grip` hands, when `default` is the
/// weapon's own grip: `kind` itself, else `"{kind}-{grip}h"`.
pub fn grip_attack(kind: &str, grip: u8, default: u8) -> String {
    if grip == default {
        kind.to_string()
    } else {
        format!("{kind}-{grip}h")
    }
}

/// The shape row for `weapon` held in `grip` hands: `weapon` itself for
/// the default grip, else `"{weapon}-{grip}h"` (the caller falls back to
/// `weapon` when that row is missing).
pub fn grip_shape(weapon: &str, grip: u8, default: u8) -> String {
    grip_attack(weapon, grip, default)
}

/// An attack name without its grip suffix: `"heavy-2h"` is `"heavy"`.
pub fn base_kind(attack: &str) -> &str {
    attack
        .strip_suffix("-1h")
        .or_else(|| attack.strip_suffix("-2h"))
        .unwrap_or(attack)
}

/// A plain zone: not pointed, not soft, no spikes.
const fn zone(
    from_mm: i32,
    to_mm: i32,
    contact: Contact,
    half_thickness_mm: i32,
    contact_area: i32,
) -> Zone {
    Zone {
        from_mm,
        to_mm,
        contact,
        half_thickness_mm,
        contact_area,
        pointed: false,
        soft: false,
        spikes: 0,
        pierce_pm: 1000,
    }
}

/// A part (name, from..to mm, width × thickness mm, material).
fn part(
    name: &str,
    from_mm: i32,
    to_mm: i32,
    width_mm: i32,
    thickness_mm: i32,
    material: &str,
) -> Part {
    Part {
        name: name.to_string(),
        from_mm,
        to_mm,
        width_mm,
        thickness_mm,
        material: material.to_string(),
    }
}

/// The twenty-five weapons, the bare fist, the one-handed spear's shape and the
/// three shields among them (the last nine the rack's second row). The
/// broadsword is one
/// plain edged zone, exactly the single-contact sword of before; the
/// others' numbers are starting points.
///
/// A shield (stage 3D-3) is a row with a plate. Its base is the low end
/// of its outline along and its tip the high end, so `length_mm` is the
/// outline's extent along and its parts and its one zone are measured
/// from that base like any row's; a part's width is the outline's area
/// over its length (the rectangle of the same area).
fn weapons() -> [(&'static str, Weapon); 63] {
    use Contact::{Blunt, Edged, Piercing};
    let weapon = |grip_mm, length_mm, hands, speed_pm, zones| Weapon {
        grip_mm,
        length_mm,
        hands,
        speed_pm,
        zones,
        parts: vec![],
        plate: None,
        parry_ms: 0,
    };
    let parts = |w: Weapon, parts: Vec<Part>| Weapon { parts, ..w };
    // (the weapon lab, slice 5) a melee weapon read from its own weapon
    // file (`game/models/weapons/<id>.txt`): its parts, zones, grip and
    // length are its voxels'; its hands and speed are its own here
    let ported = |id: &str, hands: u8, speed_pm: i32| {
        let b = crate::lab::ported(id).unwrap_or_else(|| panic!("no weapon file for {id}"));
        Weapon { hands, speed_pm, ..b.row.clone() }
    };
    // the one-handed spear's shape: the spear's, measured `mm` further on
    let ported_from_middle = |id: &str, mm: i32| {
        let mut w = ported(id, 1, 250);
        w.grip_mm += mm;
        w.length_mm -= mm;
        for p in &mut w.parts {
            p.from_mm -= mm;
            p.to_mm -= mm;
        }
        for z in &mut w.zones {
            z.from_mm = (z.from_mm - mm).max(0);
            z.to_mm -= mm;
        }
        w
    };
    let plate = |w: Weapon,
                 outline: &[[i32; 2]],
                 half_thickness_mm,
                 hold: [i32; 2],
                 face: &str,
                 parry_ms| Weapon {
        plate: Some(Plate {
            outline: outline.to_vec(),
            half_thickness_mm,
            hold,
            face: face.to_string(),
        }),
        parry_ms,
        ..w
    };
    [
        (
            "broadsword",
            ported("broadsword", 1, 1000),
        ),
        (
            "dagger",
            ported("dagger", 1, 200),
        ),
        (
            // held a third of the way up: the base is the rear hand, with
            // 800 mm of butt behind it (drawn, no contact) and 1600 mm of
            // shaft and head in front, 2400 mm in all
            "spear",
            ported("spear", 2, 250),
        ),
        (
            // the spear held in one hand, at its middle: the same 2.4 m
            // spear, so the hand is 1200 mm from the butt. A shape row only,
            // never an item (the spear's one-handed attacks are rows of
            // `spear`)
            "spear-1h",
            // the spear's own file, measured from its middle (400 mm on)
            ported_from_middle("spear", 400),
        ),
        (
            "mace",
            ported("mace", 1, 250),
        ),
        (
            "morning-star",
            ported("morning-star", 1, 250),
        ),
        (
            "gloves",
            // one glove (the pair is two of it): a leather shell from the
            // wrist, padding inside it over the fist (the two overlap)
            parts(
                weapon(
                    0,
                    110,
                    2,
                    150,
                    vec![Zone {
                        soft: true,
                        ..zone(0, 110, Blunt, 42, 300)
                    }],
                ),
                vec![
                    part("shell", -80, 110, 100, 8, "leather"),
                    part("padding", 0, 110, 90, 60, "padding"),
                ],
            ),
        ),
        (
            // a small round wooden board, 0.6 m across: a 16-sided figure
            // inside a 300 mm circle (never larger than the disc drawn)
            "round-shield",
            plate(
                parts(
                    weapon(0, 600, 1, 150, vec![zone(0, 600, Blunt, 7, 1900)]),
                    vec![part("board", 0, 600, 459, 15, "wood")],
                ),
                &[
                    [300, 0],
                    [277, 114],
                    [212, 212],
                    [114, 277],
                    [0, 300],
                    [-114, 277],
                    [-212, 212],
                    [-277, 114],
                    [-300, 0],
                    [-277, -114],
                    [-212, -212],
                    [-114, -277],
                    [0, -300],
                    [114, -277],
                    [212, -212],
                    [277, -114],
                ],
                7,
                [-110, 0],
                "wood",
                // the knob's window (stage 3D-3b: the buckler has the long one)
                0,
            ),
        ),
        (
            // a tall kite, 1.1 m by 0.6 m, point down: a wooden board with
            // an iron face over it (a 0.73 mm sheet, written as 1 mm over
            // the narrower width; the two parts overlap on purpose)
            "kite-shield",
            plate(
                parts(
                    weapon(0, 1100, 1, 100, vec![zone(0, 1100, Blunt, 5, 1900)]),
                    vec![
                        part("board", 0, 1100, 402, 10, "wood"),
                        part("face", 0, 1100, 295, 1, "iron"),
                    ],
                ),
                &[
                    [0, -700],
                    [220, -250],
                    [300, 150],
                    [240, 400],
                    [-240, 400],
                    [-300, 150],
                    [-220, -250],
                ],
                5,
                [-110, 0],
                "iron",
                0,
            ),
        ),
        (
            // a buckler, 0.32 m across, gripped at its middle: a lime-wood
            // disc 5 mm thick (examples B, E and F hold at every roll, the
            // sword light's bite with 19 ms to spare; ruling B2, stage 3D-3b), a 16-sided figure inside a 160 mm circle
            // (stage 3D-3b). Its window is its own, 400 ms.
            "buckler",
            plate(
                parts(
                    weapon(0, 320, 1, 150, vec![zone(0, 320, Blunt, 2, 1900)]),
                    vec![part("board", 0, 320, 243, 5, "wood")],
                ),
                &[
                    [160, 0],
                    [147, 61],
                    [113, 113],
                    [61, 147],
                    [0, 160],
                    [-61, 147],
                    [-113, 113],
                    [-147, 61],
                    [-160, 0],
                    [-147, -61],
                    [-113, -113],
                    [-61, -147],
                    [0, -160],
                    [61, -147],
                    [113, -113],
                    [147, -61],
                ],
                2,
                [0, 0],
                "wood",
                400,
            ),
        ),
        // ---- the second row (nine weapons). Edges are 1 mm half thick (the
        // sword's 2): a thinner edge meets fewer voxels at once and binds
        // less. Their weights follow from their parts (`weight_g`).
        (
            // a curved sabre, drawn straight: 0.80 m blade, 854 g
            "scimitar",
            ported("scimitar", 1, 1000),
        ),
        (
            // a short, broad, single-edged blade that widens toward its
            // tip (the weight forward): 0.72 m, 895 g
            "falchion",
            ported("falchion", 1, 1000),
        ),
        (
            // a wide, thin chopping blade on a wooden grip, no guard:
            // 0.46 m, 547 g
            "machete",
            ported("machete", 1, 1000),
        ),
        (
            // a 0.70 m blade with a point, a long grip for one hand or
            // two (its `-2h` attacks): 908 g
            "katana",
            ported("katana", 1, 1000),
        ),
        (
            // a long narrow blade, a keen point (pierce_pm under the
            // dagger's 590) and little force behind its edge: 1.05 m,
            // 946 g. An edged zone, as the dagger's: not a spear's
            // piercing one
            "rapier",
            ported("rapier", 1, 1000),
        ),
        (
            // the great sword: two hands, a 1.3 m blade with a point and
            // a 0.4 m grip, 1.76 m in all, 2864 g
            "zweihander",
            ported("zweihander", 2, 1000),
        ),
        (
            // two hands, a wide 0.9 m blade with a square end: no point,
            // so no thrust pierces. 2061 g
            "executioners-sword",
            ported("executioners-sword", 2, 1000),
        ),
        (
            // two hands: a wooden haft, 1.03 m, and an iron head 130 mm
            // across, 3 kg of the 3573 g
            "sledgehammer",
            ported("sledgehammer", 2, 250),
        ),
        (
            // one hand: a wooden haft and a steel head with an edge, its
            // 80 mm bit the last zone: 901 g
            "axe",
            ported("axe", 1, 250),
        ),
        // ---- the third row (weapons, batch 2: the rest of the melee
        // weapons). Their weights follow from their parts.
        (
            // a stiff triangular blade 0.90 m long under a bell guard, no
            // edge to speak of (edged as the rapier's, its cut weak by its
            // force) and a keen point (pierce_pm under the rapier's 450):
            // 699 g
            "epee",
            ported("epee", 1, 1000),
        ),
        (
            // a round steel spike 0.20 m long on a short wooden handle: one
            // pointed, piercing zone under 0.4 m, so a dagger's shape (its
            // stabs), the keenest point there is; swung, it taps blunt.
            // 116 g
            "ice-pick",
            ported("ice-pick", 1, 200),
        ),
        (
            // two hands: a wooden haft 0.99 m and a steel pick head 0.45 m
            // across it. The head's zone is piercing with a spike: a pick
            // head, its point across the haft, driven by the swing (and
            // blunt on a thrust). 2739 g
            "pickaxe",
            ported("pickaxe", 2, 250),
        ),
        (
            // two hands: a wooden pole 1.7 m and a 0.45 m single-edged blade
            // with a point on its end, the rear hand near the butt: 2.05 m
            // ahead of it. A hafted blade (the force model's hafted family),
            // the great weapons' swings. 1777 g
            "glaive",
            ported("glaive", 2, 250),
        ),
        (
            // the colossal sword: a slab of iron more than a blade, 1.7 m
            // long and 0.2 m wide, a thick edge and no point (no thrust
            // pierces), a 0.43 m grip for two hands. 10 kg (10111 g): the
            // force model makes it lag; a strong body swings it
            "colossal-sword",
            ported("colossal-sword", 2, 1000),
        ),
        (
            // (items as matter, slice 2b) the obsidian blade: a one-handed
            // blade of volcanic glass on a wooden grip, keener than steel
            // and brittle (its material's); given from the ` menu, never
            // on a rack or in a loadout
            "obsidian",
            ported("obsidian", 1, 1000),
        ),
        (
            // (the bow, ranged slice 1) a wooden stave 1.5 m long, held at
            // its middle in the off hand, drawn with the other: the handle
            // 60 mm under the base, the upper limb above it (its one zone,
            // blunt: swung it is a light stick), the lower limb behind the
            // hand; its string drawn only. Its draw weight and speed are
            // its `bows` row ([`BOWS`]). 598 g
            crate::shot::BOW,
            parts(
                weapon(60, 750, 2, 250, vec![zone(0, 750, Blunt, 12, 1900)]),
                vec![
                    part("lower limb", -810, -60, 30, 18, "wood"),
                    part("handle", -60, 0, 32, 24, "wood"),
                    part("upper limb", 0, 750, 30, 18, "wood"),
                ],
            ),
        ),
        (
            // (ranged part 3, slice 6) a throwing knife: a flat steel blade
            // 150 mm, edged with a keen point, its handle wrapped steel;
            // balanced to fly point first. About 100 g
            crate::hurl::KNIFE,
            parts(
                weapon(
                    70,
                    150,
                    1,
                    1000,
                    vec![Zone { pointed: true, pierce_pm: 590, ..zone(0, 150, Edged, 2, 25) }],
                ),
                vec![part("handle", -70, 0, 20, 10, "steel"), part("blade", 0, 150, 22, 3, "steel")],
            ),
        ),
        (
            // (slice 6) a javelin: a light ash shaft 1.9 m held a little
            // behind its middle, a slim steel head; thrown point first, a
            // poor spear in the hand. About 850 g
            crate::hurl::JAVELIN,
            parts(
                weapon(
                    800,
                    1200,
                    1,
                    300,
                    vec![zone(0, 1120, Blunt, 8, 2000), Zone { pointed: true, ..zone(1120, 1200, Piercing, 4, 1900) }],
                ),
                vec![part("shaft", -800, 1120, 24, 24, "wood"), part("head", 1120, 1200, 20, 6, "steel")],
            ),
        ),
        (
            // (ranged part 3, slice 5b) the crossbow: a wooden stock 0.8 m
            // with a steel prod across its front and a stirrup; held in
            // both hands at the stock's grip, the tiller ahead. Its draw
            // weight and speed are its `bows` row. About 3.5 kg
            crate::shot::CROSSBOW,
            parts(
                weapon(260, 540, 2, 400, vec![zone(0, 540, Blunt, 16, 3500)]),
                vec![
                    part("butt", -260, 0, 50, 60, "wood"),
                    part("tiller", 0, 440, 44, 50, "wood"),
                    part("prod", 440, 500, 640, 24, "steel"),
                    part("stirrup", 500, 540, 120, 16, "steel"),
                ],
            ),
        ),
        (
            // (ranged part 3, slice 5) the longbow: a yew stave 1.9 m long,
            // held as the bow, its limbs longer and thicker. 1.0 kg
            crate::shot::LONGBOW,
            parts(
                weapon(60, 950, 2, 230, vec![zone(0, 950, Blunt, 14, 2400)]),
                vec![
                    part("lower limb", -1010, -60, 34, 22, "wood"),
                    part("handle", -60, 0, 36, 28, "wood"),
                    part("upper limb", 0, 950, 34, 22, "wood"),
                ],
            ),
        ),
        (
            // (the bow) an arrow: a wooden shaft 0.7 m and a steel point
            // 50 mm, its keen piercing zone; the fletching drawn only.
            // 64 g, a war arrow's (the design's 30 g, a hunting arrow's,
            // cannot reach the ribs' bone at 50 m/s with the speed factor
            // set above every melee contact: see the design's "what was
            // built"). Never held: it leaves the quiver for the bow
            crate::shot::ARROW,
            parts(
                weapon(
                    0,
                    750,
                    1,
                    0,
                    vec![
                        zone(0, 700, Blunt, 4, 100),
                        Zone {
                            pointed: true,
                            pierce_pm: crate::shot::ARROW_PIERCE_PM,
                            ..zone(700, 750, Piercing, 2, 200)
                        },
                    ],
                ),
                vec![
                    part("shaft", 0, 700, 10, 10, "wood"),
                    part("point", 700, 750, 10, 4, "steel"),
                ],
            ),
        ),
        (
            // (firearms, slice 1) a semi-automatic pistol, held in one
            // hand: its grip behind the hand, its steel slide and barrel
            // 150 mm ahead of it along the look; swung, a small blunt club.
            // Its muzzle speed, magazine and cycle are its `GUNS` row
            // ([`crate::gun::GUNS`]). About 640 g
            crate::gun::PISTOL,
            parts(
                weapon(40, 150, 1, 300, vec![zone(0, 150, Blunt, 10, 600)]),
                vec![part("grip", -100, 0, 30, 25, "wood"), part("slide", 0, 150, 28, 18, "steel")],
            ),
        ),
        (
            // (firearms, slice 1) a pistol round: a 9 mm steel slug 13 mm
            // long, about 8 g; its round nose a piercing point that pays
            // the whole of a point's cost (not an arrow's keen bodkin).
            // Never held: it leaves the gun
            crate::gun::ROUND,
            parts(
                weapon(0, 13, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 13, Piercing, 4, 64) }]),
                vec![part("slug", 0, 13, 9, 9, "steel")],
            ),
        ),
        (
            // (firearms, slice 3) a revolver: a long barrel 190 mm ahead of
            // the hand, a heavy cylinder, a wooden grip; one hand. About
            // 1.1 kg
            crate::gun::REVOLVER,
            parts(
                weapon(50, 190, 1, 300, vec![zone(0, 190, Blunt, 10, 700)]),
                vec![part("grip", -110, 0, 32, 28, "wood"), part("frame", 0, 190, 36, 24, "steel")],
            ),
        ),
        (
            // (firearms, slice 3) the revolver's round: a heavier 9 mm
            // slug, 16 mm, about 10 g
            crate::gun::HEAVY_ROUND,
            parts(
                weapon(0, 16, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 16, Piercing, 4, 64) }]),
                vec![part("slug", 0, 16, 9, 9, "steel")],
            ),
        ),
        (
            // (firearms, slice 3) a rifle, held in two hands: the stock
            // behind the trigger hand, the steel receiver and barrel 600 mm
            // ahead along the look, the other hand on the fore-end; swung,
            // a club. About 3.3 kg
            crate::gun::RIFLE,
            parts(
                weapon(200, 600, 2, 300, vec![zone(0, 600, Blunt, 12, 900)]),
                vec![part("stock", -320, 0, 40, 50, "wood"), part("barrel", 0, 600, 22, 28, "steel")],
            ),
        ),
        (
            // (firearms, slice 3) the rifle's round: a pointed 7.62 mm
            // jacketed bullet, 28 mm, about 11 g; it does not open up
            crate::gun::RIFLE_ROUND,
            parts(
                weapon(0, 28, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 28, Piercing, 4, 64) }]),
                vec![part("slug", 0, 28, 7, 7, "steel")],
            ),
        ),
        (
            // (Shellshock) a pump shotgun in two hands: a wooden stock
            // behind the hand, a steel barrel and tube 520 mm ahead. About
            // 3.4 kg
            crate::gun::SHOTGUN,
            parts(
                weapon(200, 520, 2, 300, vec![zone(0, 520, Blunt, 12, 900)]),
                vec![part("stock", -320, 0, 40, 50, "wood"), part("barrel", 0, 520, 24, 32, "steel")],
            ),
        ),
        (
            // (Shellshock) a 00 buck pellet: an 8 mm ball, about 3 g, blunt
            // nosed (it pays a round's share of a point's cost)
            crate::gun::PELLET,
            parts(
                weapon(0, 8, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 8, Piercing, 4, 64) }]),
                vec![part("ball", 0, 8, 8, 8, "steel")],
            ),
        ),
        (
            // (Shellshock) a carbine in two hands: shorter and lighter than
            // the rifle. About 2.8 kg
            crate::gun::CARBINE,
            parts(
                weapon(180, 460, 2, 300, vec![zone(0, 460, Blunt, 12, 800)]),
                vec![part("stock", -280, 0, 36, 46, "wood"), part("barrel", 0, 460, 20, 26, "steel")],
            ),
        ),
        (
            // (Shellshock) the carbine's round: a pointed 5.56 mm bullet,
            // 23 mm, about 4.5 g; it does not open up
            crate::gun::CARBINE_ROUND,
            parts(
                weapon(0, 23, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 23, Piercing, 4, 64) }]),
                vec![part("slug", 0, 23, 6, 6, "steel")],
            ),
        ),
        (
            // (modern guns) a heavy bolt-action rifle, scoped, in two
            // hands: a long wooden stock, the heavy barrel 760 mm on. About
            // 6 kg
            crate::gun::SNIPER,
            parts(
                weapon(220, 760, 2, 300, vec![zone(0, 760, Blunt, 12, 900)]),
                vec![part("stock", -380, 0, 42, 56, "wood"), part("barrel", 0, 760, 26, 32, "steel")],
            ),
        ),
        (
            // (modern guns) the sniper's round: a 12.7 mm bullet 32 mm
            // long, about 42 g; it does not open up
            crate::gun::SNIPER_ROUND,
            parts(
                weapon(0, 32, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 32, Piercing, 4, 64) }]),
                vec![part("slug", 0, 32, 13, 13, "steel")],
            ),
        ),
        (
            // (modern guns) a rotary gun held at the hip in two hands: a
            // steel housing behind the hand, six barrels bundled 620 mm on.
            // About 12 kg
            crate::gun::GATLING,
            parts(
                weapon(200, 620, 2, 300, vec![zone(0, 620, Blunt, 22, 1600)]),
                vec![part("housing", -200, 0, 40, 50, "steel"), part("barrels", 0, 620, 40, 44, "steel")],
            ),
        ),
        (
            // (modern guns) a heavy handgun: a wooden grip, a long, deep
            // steel frame and barrel. About 2 kg
            crate::gun::HAND_CANNON,
            parts(
                weapon(60, 230, 1, 300, vec![zone(0, 230, Blunt, 12, 800)]),
                vec![part("grip", -120, 0, 34, 30, "wood"), part("frame", 0, 230, 40, 28, "steel")],
            ),
        ),
        (
            // (modern guns) the hand cannon's round: a 12.7 mm hollow
            // point, 18 mm, about 20 g
            crate::gun::CANNON_ROUND,
            parts(
                weapon(0, 18, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 18, Piercing, 4, 64) }]),
                vec![part("slug", 0, 18, 12, 12, "steel")],
            ),
        ),
        (
            // (modern guns) a burst rifle in two hands: carbine-sized.
            // About 3 kg
            crate::gun::BURST_RIFLE,
            parts(
                weapon(180, 500, 2, 300, vec![zone(0, 500, Blunt, 12, 800)]),
                vec![part("stock", -280, 0, 36, 46, "wood"), part("barrel", 0, 500, 22, 28, "steel")],
            ),
        ),
        (
            // (modern guns) a drum-fed light machine gun in two hands: a
            // stock, a heavy barrel 640 mm on. About 7 kg
            crate::gun::LMG,
            parts(
                weapon(200, 640, 2, 300, vec![zone(0, 640, Blunt, 14, 1000)]),
                vec![part("stock", -320, 0, 40, 50, "wood"), part("barrel", 0, 640, 30, 36, "steel")],
            ),
        ),
        (
            // (modern guns) a slug gun: a pump shotgun's shape. About 3.4 kg
            crate::gun::SLUG_GUN,
            parts(
                weapon(200, 520, 2, 300, vec![zone(0, 520, Blunt, 12, 900)]),
                vec![part("stock", -320, 0, 40, 50, "wood"), part("barrel", 0, 520, 24, 32, "steel")],
            ),
        ),
        (
            // (modern guns) a solid 18 mm slug, 11 mm long, about 28 g
            crate::gun::SLUG,
            parts(
                weapon(0, 11, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 11, Piercing, 4, 64) }]),
                vec![part("slug", 0, 11, 18, 18, "steel")],
            ),
        ),
        (
            // (modern guns) a machine pistol: a grip and a boxy steel body
            // with its magazine through the grip. About 2.1 kg
            crate::gun::SMG,
            parts(
                weapon(60, 300, 1, 300, vec![zone(0, 300, Blunt, 10, 700)]),
                vec![part("grip", -110, 0, 30, 28, "wood"), part("body", 0, 300, 34, 26, "steel")],
            ),
        ),
        (
            // (modern guns, slice 2a) the charge pistol: a grip, a stubby
            // housing round its emitter. About 1 kg
            crate::gun::CHARGE_PISTOL,
            parts(
                weapon(50, 190, 1, 300, vec![zone(0, 190, Blunt, 10, 700)]),
                vec![part("grip", -110, 0, 30, 28, "wood"), part("housing", 0, 190, 34, 22, "steel")],
            ),
        ),
        (
            // (slice 2a) a tap's bolt: a glob of plasma, its energy stood
            // for by a 190 g mass at its speed (~470 J at 70 m/s, a pistol
            // round's); it sears ([`crate::gun::sears`])
            crate::gun::CELL,
            parts(
                weapon(0, 27, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 27, Piercing, 4, 64) }]),
                vec![part("glob", 0, 27, 30, 30, "steel")],
            ),
        ),
        (
            // (slice 2a) the overcharged bolt: 1.4 kg at 70 m/s (~3.4 kJ,
            // most of a rifle round), wide: it breaks armour
            crate::gun::OVERCHARGE,
            parts(
                weapon(0, 60, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 60, Piercing, 10, 300) }]),
                vec![part("glob", 0, 60, 60, 50, "steel")],
            ),
        ),
        (
            // (modern guns, slice 2b) the beam gun in two hands: a stock, a
            // long housing round its emitter and its coils. About 5 kg
            crate::gun::BEAM,
            parts(
                weapon(200, 560, 2, 300, vec![zone(0, 560, Blunt, 14, 950)]),
                vec![part("stock", -300, 0, 40, 46, "wood"), part("housing", 0, 560, 34, 30, "steel")],
            ),
        ),
        (
            // (slice 2b) a beam's pulse: a 30 mm bore of heat, its energy
            // stood for by ~220 g at 1.5 km/s (~250 kJ): it goes through
            // anything and is never spent in a body; it sears
            crate::gun::BEAM_PULSE,
            parts(
                weapon(0, 40, 1, 0, vec![Zone { pointed: true, pierce_pm: ROUND_PIERCE_PM, ..zone(0, 40, Piercing, 15, 300) }]),
                vec![part("pulse", 0, 40, 30, 30, "steel")],
            ),
        ),
        (
            // (modern guns, slice 3) the grenade launcher: a stock, a fat
            // cylinder, a short wide barrel. About 5 kg
            crate::gun::GRENADE_LAUNCHER,
            parts(
                weapon(200, 420, 2, 300, vec![zone(0, 420, Blunt, 22, 1600)]),
                vec![part("stock", -300, 0, 40, 46, "wood"), part("cylinder", 0, 180, 120, 120, "steel"), part("barrel", 180, 420, 48, 48, "steel")],
            ),
        ),
        (
            // (slice 3) a 40 mm grenade: about half a kilo, blunt-nosed. It
            // bursts where it lands (`blast`); a direct hit is its burst
            crate::gun::GRENADE,
            parts(
                weapon(0, 40, 1, 0, vec![zone(0, 40, Blunt, 20, 1200)]),
                vec![part("shell", 0, 40, 40, 40, "steel")],
            ),
        ),
        (
            // (modern guns, slice 4) the flamethrower: a stock, a fuel tank
            // slung under, a long nozzle. About 6 kg
            crate::gun::FLAMETHROWER,
            parts(
                weapon(200, 560, 2, 300, vec![zone(0, 560, Blunt, 16, 1100)]),
                vec![part("stock", -300, 0, 40, 46, "wood"), part("tank", 0, 260, 90, 90, "steel"), part("nozzle", 260, 560, 30, 30, "steel")],
            ),
        ),
        (
            // (slice 4) a glob of burning fuel: light and soft; it spills
            // and burns where it lands (`blast::douse`)
            crate::gun::NAPALM,
            parts(
                weapon(0, 20, 1, 0, vec![zone(0, 20, Blunt, 10, 300)]),
                vec![part("glob", 0, 20, 20, 20, "wood")],
            ),
        ),
        (
            // (hazards, slice 3) a torch: a short wooden club, its head a
            // pitch-soaked rag (cloth) that burns; a weak club. 342 g.
            // Lit, it lights what it touches (`fire`)
            crate::fire::TORCH,
            parts(
                weapon(100, 500, 1, 250, vec![zone(0, 380, Blunt, 12, 1900), zone(380, 500, Blunt, 25, 1800)]),
                vec![part("haft", -150, 380, 26, 26, "wood"), part("head", 380, 500, 50, 50, "cloth")],
            ),
        ),
        (
            // (hazards, slice 3) an oil pot: held by its rag-stopped neck
            // (cloth), its belly near a litre of oil (leather stands in for
            // the oil and the thin clay round it). About 0.9 kg. Thrown, it
            // breaks where it lands and spills its oil (`fire::break_pot`)
            crate::fire::POT,
            parts(
                weapon(60, 160, 1, 250, vec![zone(0, 160, Blunt, 70, 2500)]),
                vec![part("neck", -60, 0, 40, 40, "cloth"), part("belly", 0, 160, 100, 60, "leather")],
            ),
        ),
        (
            // a bare hand, smaller and softer than a gloved one; never an
            // item, so never on the rack
            BARE,
            weapon(
                0,
                90,
                1,
                150,
                vec![Zone {
                    soft: true,
                    ..zone(0, 90, Blunt, 38, 300)
                }],
            ),
        ),
    ]
}

/// Every seed weapon's id (the weapon lab's port survey).
#[cfg(test)]
pub(crate) fn weapon_ids() -> Vec<&'static str> {
    weapons().iter().map(|(w, _)| *w).collect()
}

/// (the weapon lab, slice 5) The rows read from weapon files, as the
/// browser's tools copy them (`game/client/tools/ported-rows.json`): each
/// row's `grip_mm`, `length_mm`, `hands`, `speed_pm`, `zones` and `parts`.
#[cfg(test)]
pub(crate) fn ported_rows_json() -> String {
    let rows = weapon_ids()
        .into_iter()
        .filter(|id| crate::lab::ported(id.strip_suffix("-1h").unwrap_or(id)).is_some())
        .map(|id| {
            let w = seed_row(id).unwrap();
            let part = |p: &Part| {
                obj(vec![
                    ("name", Json::Str(p.name.clone())),
                    ("from_mm", Json::Int(p.from_mm.into())),
                    ("to_mm", Json::Int(p.to_mm.into())),
                    ("width_mm", Json::Int(p.width_mm.into())),
                    ("thickness_mm", Json::Int(p.thickness_mm.into())),
                    ("material", Json::Str(p.material.clone())),
                ])
            };
            let row = obj(vec![
                ("grip_mm", Json::Int(w.grip_mm.into())),
                ("length_mm", Json::Int(w.length_mm.into())),
                ("hands", Json::Int(w.hands.into())),
                ("speed_pm", Json::Int(w.speed_pm.into())),
                ("zones", Json::Arr(w.zones.iter().map(zone_json).collect())),
                ("parts", Json::Arr(w.parts.iter().map(part).collect())),
            ]);
            format!("  {}: {}", Json::Str(id.into()).to_string(), row.to_string())
        })
        .collect::<Vec<_>>();
    format!("{{\n{}\n}}\n", rows.join(",\n"))
}

/// A seed weapon row by its id, as [`seed`] writes it (for tests).
#[cfg(test)]
pub(crate) fn seed_weapon(id: &str) -> Option<Weapon> {
    seed_row(id)
}

/// A seed weapon row by its id, as [`seed`] writes it (the stored rows
/// never change, so this is what the arena holds).
pub(crate) fn seed_row(id: &str) -> Option<Weapon> {
    weapons().into_iter().find(|(w, _)| *w == id).map(|(_, w)| w)
}

/// A seed attack row, as [`seed`] writes it.
pub(crate) fn seed_attack(weapon: &str, attack: &str) -> Option<Attack> {
    ATTACKS
        .iter()
        .find(|(w, a, _)| *w == weapon && *a == attack)
        .map(|(_, _, a)| a.clone())
}

/// The name of the `i`th seed item material, in seed order (the order of
/// `items::MATERIALS`).
#[cfg(test)]
pub(crate) fn item_material_name(i: usize) -> Option<&'static str> {
    ITEM_MATERIALS.get(i).map(|(n, _)| *n)
}

/// A seed item material's row (the weapon lab checks a file's against it).
pub(crate) fn seed_item_material(name: &str) -> Option<ItemMaterial> {
    ITEM_MATERIALS.iter().find(|(n, _)| *n == name).map(|(_, m)| m.clone())
}

/// Every seed attack row of `weapon`, by attack name (a lab weapon's
/// template copies its reference's).
pub(crate) fn seed_attacks_of(weapon: &str) -> Vec<(String, Attack)> {
    ATTACKS
        .iter()
        .filter(|(w, _, _)| *w == weapon)
        .map(|(_, a, row)| (a.to_string(), row.clone()))
        .collect()
}

/// A seed item material's density (kg/m³).
pub(crate) fn seed_density(name: &str) -> Option<i32> {
    ITEM_MATERIALS
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, m)| m.density)
}

/// Write the rows that are missing; never overwrite an existing row.
pub fn seed(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        for (tissue, m) in MATERIALS {
            // (the organs' own matter: a store seeded when every organ
            // shared one row takes each organ's own; a row tuned since is
            // kept)
            let stale = m != ORGAN_ONCE && tx.read().materials.get(&tissue)? == Some(ORGAN_ONCE);
            if stale || !tx.read().materials.contains(&tissue)? {
                tx.materials.upsert(tissue, m)?;
            }
        }
        // (creatures, slice 1b: each kind's own matter, where it differs)
        for row in crate::creature::ROWS.iter().chain(crate::plan::plans().map(|p| &p.row)) {
            for (tissue, m) in row.materials {
                if !tx.read().kind_materials.contains(&(row.kind, *tissue))? {
                    tx.kind_materials.upsert((row.kind, *tissue), m.clone())?;
                }
            }
        }
        for (name, m) in ITEM_MATERIALS {
            let name = name.to_string();
            if !tx.read().item_materials.contains(&name)? {
                tx.item_materials.upsert(name, m)?;
            }
        }
        for (id, w) in weapons() {
            let id = id.to_string();
            if !tx.read().weapons.contains(&id)? {
                tx.weapons.upsert(id, w)?;
            }
        }
        for (weapon, attack, a) in ATTACKS {
            let key = (weapon.to_string(), attack.to_string());
            if !tx.read().attacks.contains(&key)? {
                tx.attacks.upsert(key, a)?;
            }
        }
        // (the bow, ranged slice 1)
        for (id, b) in BOWS {
            let id = id.to_string();
            if !tx.read().bows.contains(&id)? {
                tx.bows.upsert(id, b)?;
            }
        }
        // (throwing, slice 1)
        for (id, shape) in THROWS {
            let blow_pm = throw_blow_pm(id);
            let id = id.to_string();
            if !tx.read().throws.contains(&id)? {
                tx.throws.upsert(id, crate::schema::ThrowRow { shape, blow_pm })?;
            }
        }
        Ok(())
    })
}

pub(crate) fn contact_name(c: Contact) -> &'static str {
    match c {
        Contact::Edged => "edged",
        Contact::Blunt => "blunt",
        Contact::Piercing => "piercing",
    }
}

fn zone_json(z: &Zone) -> Json {
    obj(vec![
        ("from_mm", Json::Int(z.from_mm.into())),
        ("to_mm", Json::Int(z.to_mm.into())),
        ("contact", Json::Str(contact_name(z.contact).into())),
        ("half_thickness_mm", Json::Int(z.half_thickness_mm.into())),
        ("contact_area", Json::Int(z.contact_area.into())),
        ("pointed", Json::Bool(z.pointed)),
        ("soft", Json::Bool(z.soft)),
        ("spikes", Json::Int(z.spikes.into())),
        ("pierce_pm", Json::Int(z.pierce_pm.into())),
    ])
}

fn obj(members: Vec<(&str, Json)>) -> Json {
    Json::Obj(
        members
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect(),
    )
}

pub(crate) fn part_json(p: &Part, weight_g: i64) -> Json {
    obj(vec![
        ("name", Json::Str(p.name.clone())),
        ("from_mm", Json::Int(p.from_mm.into())),
        ("to_mm", Json::Int(p.to_mm.into())),
        ("width_mm", Json::Int(p.width_mm.into())),
        ("thickness_mm", Json::Int(p.thickness_mm.into())),
        ("material", Json::Str(p.material.clone())),
        ("weight_g", Json::Int(weight_g)),
    ])
}

fn plate_json(p: &Plate) -> Json {
    let point = |[x, y]: [i32; 2]| Json::Arr(vec![Json::Int(x.into()), Json::Int(y.into())]);
    obj(vec![
        (
            "outline",
            Json::Arr(p.outline.iter().copied().map(point).collect()),
        ),
        ("half_thickness_mm", Json::Int(p.half_thickness_mm.into())),
        ("hold", point(p.hold)),
        ("face", Json::Str(p.face.clone())),
    ])
}

/// `{"weapons": {id: {...}}, "attacks": {"weapon/attack": {...}},
/// "materials": {name: {...}}}`. Each weapon carries `grip_mm`,
/// `length_mm`, `hands`, `speed_pm` and its `zones`, and, for readers of
/// the single-contact rows, `blade_mm` (= `length_mm`) and its first
/// zone's `contact`, `half_thickness_mm` and `contact_area`; then its
/// `weight_g` and its `parts`, each with its own `weight_g` (both derived
/// here, [`weight_g`]); then its `parry_ms` and, for a row with a plate,
/// its `plate` (`outline` as `[[across, along], …]`, `half_thickness_mm`,
/// `hold` as `[across, along]`, `face`). `materials` are the item
/// materials, each with its
/// `density`, `shear_y`, `shear_f`, `impact_y`, `impact_f`, `absorb_pm`.
/// An attack row as the `arms` frame carries it.
fn attack_json(a: &Attack, wind_pm: i64) -> Json {
    obj(vec![
        ("base_momentum", Json::Int(a.base_momentum.into())),
        ("windup_ms", Json::Int(a.windup_ms.into())),
        ("active_ms", Json::Int(a.active_ms.into())),
        ("recover_ms", Json::Int(a.recover_ms.into())),
        ("wind_pm", Json::Int(wind_pm)),
    ])
}

pub fn arms_json(r: &ArenaRead<'_>) -> fold3::Result<Json> {
    let mut item_materials = std::collections::BTreeMap::new();
    for row in r.item_materials.iter() {
        let (name, m) = row?;
        item_materials.insert(name, m);
    }
    let material = |name: &str| item_materials.get(name).cloned();
    let mut weapons = Vec::new();
    for row in r.weapons.iter() {
        let (id, w) = row?;
        let zones = w.zones.iter().map(zone_json).collect();
        let mut members = vec![("grip_mm", Json::Int(w.grip_mm.into()))];
        if let Some(first) = w.zones.first() {
            members.extend([
                ("contact", Json::Str(contact_name(first.contact).into())),
                (
                    "half_thickness_mm",
                    Json::Int(first.half_thickness_mm.into()),
                ),
                ("contact_area", Json::Int(first.contact_area.into())),
            ]);
        }
        members.extend([
            ("blade_mm", Json::Int(w.length_mm.into())),
            ("length_mm", Json::Int(w.length_mm.into())),
            ("hands", Json::Int(w.hands.into())),
            ("speed_pm", Json::Int(w.speed_pm.into())),
            ("zones", Json::Arr(zones)),
            ("weight_g", Json::Int(weight_g(&w, &material))),
            (
                "parts",
                Json::Arr(
                    w.parts
                        .iter()
                        .map(|p| {
                            let g = material(&p.material).map_or(0, |m| part_g(p, m.density));
                            part_json(p, g)
                        })
                        .collect(),
                ),
            ),
            ("parry_ms", Json::Int(w.parry_ms.into())),
        ]);
        if let Some(p) = w.plate() {
            members.push(("plate", plate_json(p)));
        }
        // (the weapon lab, slice 1: a lab weapon says so, and its template)
        if let Some(t) = crate::lab::template_of(&id).filter(|_| !crate::broken::is_broken(&id)) {
            members.push(("lab", Json::Str(t.into())));
        }
        // (the flail, slice 1: its head on its chain, for the browser to
        // hang and swing: the chain's ends as voxel cells, the held part's
        // in the item model's grid and the head's in its own)
        if let Some(f) = crate::lab::flail_of(&id) {
            let cell = |c: [i16; 3]| Json::Arr(c.iter().map(|&v| Json::Int(v.into())).collect());
            let head = f
                .head
                .iter()
                .map(|(c, rgb)| {
                    Json::Arr(c.iter().map(|&v| Json::Int(v.into())).chain(rgb.iter().map(|&v| Json::Int(v.into()))).collect())
                })
                .collect();
            members.push((
                "chain",
                obj(vec![
                    ("from", cell(f.chain.from)),
                    ("to", cell(f.chain.to)),
                    ("links", Json::Int(f.chain.links.into())),
                    ("length_mm", Json::Int(f.chain.length_mm.into())),
                    ("link_g", Json::Int(f.chain.link_g.into())),
                    ("head_g", Json::Int(f.head_g)),
                    // (slice 3: the ball the head's blows meet with, mm)
                    ("radius_mm", Json::Int(f.radius_mm.into())),
                    ("head", Json::Arr(head)),
                ]),
            ));
        }
        // (stats and builds, 1c: a great weapon a strong enough arm may
        // hold in one hand: the push it takes, per mille of the default
        // body's, and its one-handed rows, derived; no weapon stores them)
        if let Some(need) = crate::build::one_hand_push_pm(r, &id)? {
            let mut one = vec![("push_pm".to_string(), Json::Int(need))];
            for kind in ["light", "heavy"] {
                let name = format!("{kind}-1h");
                if let Some(a) = crate::force::effective(r, &id, &name)? {
                    one.push((name.clone(), attack_json(&a, crate::force::wind_pm(r, &id, &name)?)));
                }
            }
            members.push(("one_hand", Json::Obj(one)));
        }
        weapons.push((id, obj(members)));
    }
    let mut attacks = Vec::new();
    for row in r.attacks.iter() {
        let ((weapon, attack), stored) = row?;
        // (the clicked attack as every reader sees it: derived from the
        // weapon's matter, `force::effective`)
        let a = crate::force::effective(r, &weapon, &attack)?.unwrap_or(stored);
        attacks.push((
            format!("{weapon}/{attack}"),
            obj(vec![
                ("base_momentum", Json::Int(a.base_momentum.into())),
                ("windup_ms", Json::Int(a.windup_ms.into())),
                ("active_ms", Json::Int(a.active_ms.into())),
                ("recover_ms", Json::Int(a.recover_ms.into())),
                // (slice 4: what a swing of it costs in wind against its
                // reference's, `force::wind_pm`)
                ("wind_pm", Json::Int(crate::force::wind_pm(r, &weapon, &attack)?)),
            ]),
        ));
    }
    let materials = item_materials
        .iter()
        .map(|(name, m)| {
            (
                name.clone(),
                obj(vec![
                    ("density", Json::Int(m.density.into())),
                    ("shear_y", Json::Int(m.shear_y.into())),
                    ("shear_f", Json::Int(m.shear_f.into())),
                    ("impact_y", Json::Int(m.impact_y.into())),
                    ("impact_f", Json::Int(m.impact_f.into())),
                    ("absorb_pm", Json::Int(m.absorb_pm.into())),
                ]),
            )
        })
        .collect();
    // (the bow, ranged slice 1: each bow row's draw weight and speed)
    let mut bows = Vec::new();
    for row in r.bows.iter() {
        let (id, b) = row?;
        let span = if crate::shot::spans(&id) { crate::shot::SPAN_MS as i32 } else { 0 };
        bows.push((
            id,
            obj(vec![
                ("draw_pm", Json::Int(b.draw_pm.into())),
                ("speed_mm_s", Json::Int(b.speed_mm_s.into())),
                // (slice 5b) a crossbow's spanning time at a draw weight
                // of the body's muscle, ms; 0 for a bow
                ("span_ms", Json::Int(span.into())),
            ]),
        ));
    }
    // (firearms, slice 1: each gun row's round, speed, magazine, cycle and
    // kick)
    let guns = guns_frame();
    // (throwing, slice 1: each thrown weapon's shape, by name)
    let mut throws = Vec::new();
    for row in r.throws.iter() {
        let (id, t) = row?;
        throws.push((id, Json::Str(crate::throw::shape_name(t.shape).into())));
    }
    Ok(obj(vec![
        ("weapons", Json::Obj(weapons)),
        ("attacks", Json::Obj(attacks)),
        ("materials", Json::Obj(materials)),
        ("throws", Json::Obj(throws)),
        ("bows", Json::Obj(bows)),
        ("guns", Json::Obj(guns)),
    ]))
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{self, FORMAT_VERSION, Material, Strike, Tissue, memory};
    use paperdoll::Json;

    fn member<'a>(json: &'a Json, key: &str) -> &'a Json {
        let Json::Obj(members) = json else {
            panic!("not an object: {json:?}")
        };
        &members
            .iter()
            .find(|(k, _)| k == key)
            .unwrap_or_else(|| panic!("no {key}"))
            .1
    }

    #[test]
    fn seed_writes_every_material() {
        let db = memory();
        seed(&db).unwrap();
        use Tissue::*;
        db.read(|r| {
            for t in [
                Skin, Fat, Muscle, Bone, Nerve, Brain, Heart, Lung, Gut, Armor, EyeLeft, EyeRight,
                Artery, Stomach, Intestine, Liver, Spleen,
            ] {
                assert!(r.materials.get(&t).unwrap().is_some(), "{t:?}");
            }
            assert_eq!(
                r.materials.get(&Bone).unwrap(),
                Some(Material {
                    shear_y: 115,
                    shear_f: 130,
                    impact_y: 40,
                    impact_f: 80,
                    absorb_pm: 200
                })
            );
            // (creatures, slice 1b: the orc's own matter, and only where it
            // differs from a man's: the human's table is untouched)
            let orc = crate::creature::ORC;
            assert_eq!(r.kind_materials.get(&(orc, Skin)).unwrap(), Some(crate::creature::ORC_HIDE));
            assert_eq!(r.kind_materials.get(&(orc, Muscle)).unwrap(), Some(crate::creature::ORC_MUSCLE));
            assert_eq!(r.kind_materials.get(&(orc, Artery)).unwrap(), Some(crate::creature::ORC_MUSCLE));
            assert_eq!(r.kind_materials.get(&(orc, Bone)).unwrap(), None);
            // (slice 4: the automaton's own matter, every slot it has: 10 rows;
            // beasts: the dog's hide and, slice 5, the deer's)
            assert_eq!(r.kind_materials.iter().count(), 3 + 10 + 2);
        });
    }

    #[test]
    fn seed_is_idempotent_and_keeps_edits() {
        let db = memory();
        seed(&db).unwrap();
        db.write(|tx| {
            tx.weapons
                .update(&"broadsword".to_string(), |w| w.length_mm = 700)
                .map(|_| ())
        })
        .unwrap();
        seed(&db).unwrap();
        db.read(|r| {
            assert_eq!(
                r.weapons
                    .get(&"broadsword".to_string())
                    .unwrap()
                    .unwrap()
                    .length_mm,
                700
            )
        });
    }

    #[test]
    fn arms_json_lists_the_broadsword() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(|r| arms_json(r)).unwrap();
        let blade = member(member(member(&json, "weapons"), "broadsword"), "blade_mm");
        assert_eq!(blade, &Json::Int(900));
        let heavy = member(member(&json, "attacks"), "broadsword/heavy");
        assert_eq!(member(heavy, "base_momentum"), &Json::Int(500));
        // the bare fist, which is never an item, is a weapon the client reads
        let fist = member(member(&json, "weapons"), "fist");
        assert_eq!(member(fist, "length_mm"), &Json::Int(90));
        assert!(matches!(
            member(member(&json, "attacks"), "fist/light"),
            Json::Obj(_)
        ));
        // the zones, and the first zone's fields at the top for old readers
        let mace = member(member(&json, "weapons"), "mace");
        assert_eq!(member(mace, "length_mm"), &Json::Int(700));
        assert_eq!(member(mace, "blade_mm"), &Json::Int(700));
        assert_eq!(member(mace, "hands"), &Json::Int(1));
        let sword = member(member(&json, "weapons"), "broadsword");
        assert_eq!(member(sword, "speed_pm"), &Json::Int(1000));
        assert!(matches!(member(mace, "speed_pm"), Json::Int(_)));
        assert_eq!(member(mace, "contact"), &Json::Str("blunt".into()));
        assert_eq!(member(mace, "half_thickness_mm"), &Json::Int(12));
        assert_eq!(member(mace, "contact_area"), &Json::Int(1900));
        let Json::Arr(zones) = member(mace, "zones") else {
            panic!("zones")
        };
        assert_eq!(zones.len(), 2);
        let head = &zones[1];
        for (key, want) in [
            ("from_mm", Json::Int(520)),
            ("to_mm", Json::Int(700)),
            ("contact", Json::Str("blunt".into())),
            ("half_thickness_mm", Json::Int(45)),
            ("contact_area", Json::Int(1700)),
            ("pointed", Json::Bool(false)),
            ("soft", Json::Bool(false)),
            ("spikes", Json::Int(0)),
        ] {
            assert_eq!(member(head, key), &want, "{key}");
        }
    }

    #[test]
    fn seed_gives_twenty_weapons_with_zones() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let rows: Vec<(String, Weapon)> = r.weapons.iter().map(|w| w.unwrap()).collect();
            let ids: Vec<&str> = rows.iter().map(|(id, _)| id.as_str()).collect();
            assert_eq!(
                ids,
                [
                    "arrow",
                    "axe",
                    "beam",
                    "beam-pulse",
                    "bow",
                    "broadsword",
                    "buckler",
                    "burst-rifle",
                    "cannon-round",
                    "carbine",
                    "carbine-round",
                    "cell",
                    "charge-pistol",
                    "colossal-sword",
                    "crossbow",
                    "dagger",
                    "epee",
                    "executioners-sword",
                    "falchion",
                    "fist",
                    "flamethrower",
                    "gatling",
                    "glaive",
                    "gloves",
                    "grenade",
                    "grenade-launcher",
                    "hand-cannon",
                    "heavy-round",
                    "ice-pick",
                    "javelin",
                    "katana",
                    "kite-shield",
                    "lmg",
                    "longbow",
                    "mace",
                    "machete",
                    "morning-star",
                    "napalm",
                    "obsidian",
                    "oil-pot",
                    "overcharge",
                    "pellet",
                    "pickaxe",
                    "pistol",
                    "rapier",
                    "revolver",
                    "rifle",
                    "rifle-round",
                    "round",
                    "round-shield",
                    "scimitar",
                    "shotgun",
                    "sledgehammer",
                    "slug",
                    "slug-gun",
                    "smg",
                    "sniper",
                    "sniper-round",
                    "spear",
                    "spear-1h",
                    "throwing-knife",
                    "torch",
                    "zweihander"
                ]
            );
            for (id, w) in &rows {
                // zones run from the base to the tip with no gap or overlap
                assert!(!w.zones.is_empty(), "{id}");
                assert_eq!(w.zones[0].from_mm, 0, "{id}");
                assert_eq!(w.zones.last().unwrap().to_mm, w.length_mm, "{id}");
                for pair in w.zones.windows(2) {
                    assert_eq!(pair[0].to_mm, pair[1].from_mm, "{id}");
                }
                assert!(w.zones.iter().all(|z| z.from_mm < z.to_mm), "{id}");
                let hands = if matches!(
                    id.as_str(),
                    "spear"
                        | "gloves"
                        | "zweihander"
                        | "executioners-sword"
                        | "sledgehammer"
                        | "bow"
                        | "longbow"
                        | "crossbow"
                        | "pickaxe"
                        | "glaive"
                        | "colossal-sword"
                        | "rifle"
                        | "shotgun"
                        | "carbine"
                        | "sniper"
                        | "gatling"
                        | "burst-rifle"
                        | "lmg"
                        | "slug-gun"
                        | "beam"
                        | "grenade-launcher"
                        | "flamethrower"
                ) {
                    2
                } else {
                    1
                };
                assert_eq!(w.hands, hands, "{id}");
                // spear-1h is a shape row only: its attacks are the spear's
                // (the bow, ranged slice 1: an arrow has none: a shot is
                // its own)
                if id == "spear-1h" || id == crate::shot::ARROW || crate::gun::is_round(&id) {
                    continue;
                }
                for attack in ["light", "heavy"] {
                    let key = (id.clone(), attack.to_string());
                    assert!(r.attacks.get(&key).unwrap().is_some(), "{id}/{attack}");
                }
            }
            let get = |id: &str| rows.iter().find(|(k, _)| k == id).unwrap().1.clone();
            let spear = get("spear");
            assert_eq!((spear.grip_mm, spear.length_mm), (800, 1600));
            assert_eq!(spear.zone_at(100).unwrap().contact, Contact::Blunt);
            assert_eq!(spear.zone_at(1299).unwrap().contact, Contact::Blunt);
            let head = spear.zone_at(1600).unwrap();
            assert_eq!((head.contact, head.pointed), (Contact::Piercing, true));
            assert!(get("dagger").zones[0].pointed);
            assert_eq!(get("dagger").zones[0].pierce_pm, 590);
            assert_eq!(get("dagger").zones[0].contact, Contact::Edged);
            // (weapons, batch 2) the ice pick a short point, the pickaxe's
            // head a pick's, neither a spear
            assert!(get("ice-pick").is_short_point() && !get("ice-pick").is_spear_point());
            assert!(get("pickaxe").zones[1].is_pick() && !get("pickaxe").is_spear_point());
            assert!(spear.is_spear_point() && !spear.zones[1].is_pick());
            let star = get("morning-star");
            assert_eq!(star.zone_at(700).unwrap().spikes, 3);
            assert_eq!(star.zone_at(659).unwrap().spikes, 0);
            let mace = get("mace");
            assert_eq!(mace.zone_at(520).unwrap().half_thickness_mm, 45);
            assert_eq!(mace.zone_at(519).unwrap().half_thickness_mm, 12);
            assert_eq!(mace.zone_at(701), None);
            assert_eq!(mace.zone_at(-1), None);
            let gloves = get("gloves");
            assert_eq!(gloves.length_mm, 110);
            assert!(gloves.zones[0].soft && gloves.zones[0].contact == Contact::Blunt);
            let fist = get(BARE);
            assert_eq!(
                (fist.grip_mm, fist.length_mm, fist.hands, fist.speed_pm),
                (0, 90, 1, 150)
            );
            assert_eq!(
                fist.zones,
                vec![Zone {
                    soft: true,
                    ..zone(0, 90, Contact::Blunt, 38, 300)
                }]
            );
        });
    }

    /// The second row's nine: each seeds with its light and heavy (the
    /// katana its two-handed pair too, no other one a second grip), weighs
    /// what its parts make, and has the shape its family needs.
    #[test]
    fn the_second_row_weapons_seed_with_attacks_and_weights() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let get = |id: &str| r.weapons.get(&id.to_string()).unwrap().unwrap();
            let attack = |w: &str, a: &str| r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
            for (id, hands, grams) in [
                ("scimitar", 1, 854),
                ("falchion", 1, 895),
                ("machete", 1, 547),
                ("katana", 1, 866),
                ("rapier", 1, 946),
                ("zweihander", 2, 2328),
                ("executioners-sword", 2, 1813),
                ("sledgehammer", 2, 3529),
                ("axe", 1, 901),
            ] {
                let w = get(id);
                assert_eq!(w.hands, hands, "{id}");
                assert_eq!(weight_in(r, &w).unwrap(), grams, "{id}");
                assert!(w.plate.is_none() && w.parry_ms == 0, "{id}");
                assert!(w.zones.iter().all(|z| !z.soft), "{id}");
                for a in ["light", "heavy"] {
                    assert!(attack(id, a).is_some(), "{id}/{a}");
                }
                let two = id == "katana";
                for a in ["light-2h", "heavy-2h"] {
                    assert_eq!(attack(id, a).is_some(), two, "{id}/{a}");
                }
                for a in ["light-1h", "heavy-1h"] {
                    assert_eq!(attack(id, a), None, "{id}/{a}");
                }
            }
            let sword = weight_in(r, &get("broadsword")).unwrap();
            for id in ["scimitar", "falchion", "machete", "katana", "rapier"] {
                assert!(weight_in(r, &get(id)).unwrap() < sword, "{id} lighter than the sword");
            }
            // no point is a spear's (piercing): the rapier's and the
            // zweihander's are edged, as the dagger's
            for id in ["rapier", "katana", "zweihander"] {
                let tip = get(id).zones.last().unwrap().clone();
                assert_eq!((tip.contact, tip.pointed), (Contact::Edged, true), "{id}");
            }
            assert_eq!(get("rapier").zones[0].pierce_pm, 450);
            // the executioner's sword has a square end: no point
            assert!(!get("executioners-sword").zones[0].pointed);
            let hammer = get("sledgehammer");
            assert_eq!(hammer.zone_at(850).unwrap().contact, Contact::Blunt);
            assert_eq!(hammer.zone_at(850).unwrap().half_thickness_mm, 65);
            let axe = get("axe");
            assert_eq!(axe.zone_at(100).unwrap().contact, Contact::Blunt);
            assert_eq!(axe.zone_at(560).unwrap().contact, Contact::Edged);
        });
    }

    /// The sword does not change: one plain edged zone with the numbers
    /// of the single-contact row it replaces.
    #[test]
    fn the_broadsword_row_is_one_plain_edged_zone() {
        let db = memory();
        seed(&db).unwrap();
        let sword = db
            .read(|r| r.weapons.get(&"broadsword".to_string()))
            .unwrap()
            .unwrap();
        assert_eq!(
            sword,
            Weapon {
                grip_mm: 120,
                length_mm: 900,
                hands: 1,
                speed_pm: 1000,
                zones: vec![Zone {
                    from_mm: 0,
                    to_mm: 900,
                    contact: Contact::Edged,
                    half_thickness_mm: 2,
                    contact_area: 45,
                    pointed: false,
                    soft: false,
                    spikes: 0,
                    pierce_pm: 1000,
                }],
                parts: expected_parts("broadsword", &[]),
                plate: None,
                parry_ms: 0,
            }
        );
        db.read(|r| {
            let attack = |a: &str| {
                r.attacks
                    .get(&("broadsword".to_string(), a.to_string()))
                    .unwrap()
                    .unwrap()
            };
            assert_eq!(attack("light"), super::attack(88, 180, 160, 260));
            assert_eq!(attack("heavy"), super::attack(500, 420, 200, 480));
        });
    }

    #[test]
    fn strikes_keep_the_last_256() {
        let db = memory();
        db.write(|tx| {
            for i in 0..300u64 {
                tx.strikes.push(Strike {
                    attacker: 1,
                    targets: vec![2],
                    weapon: "broadsword".into(),
                    attack: "light".into(),
                    variant: "a".into(),
                    speed_mm_s: 1,
                    charge_pm: 0,
                    momentum: 1,
                    removed: 0,
                    crushed: 0,
                    stopped_pm: -1,
                    at_ms: i,
                })?;
            }
            Ok(())
        })
        .unwrap();
        db.read(|r| assert_eq!(r.strikes.len().unwrap(), 256));
    }

    /// The five item materials of the plan's call 1.
    #[test]
    fn the_item_materials_are_seeded() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let rows: Vec<(String, ItemMaterial)> =
                r.item_materials.iter().map(|m| m.unwrap()).collect();
            let m = |density, shear_y, shear_f, impact_y, impact_f, absorb_pm, keen_pm, shatter_pm, point_pm, spread_pm| ItemMaterial {
                density,
                shear_y,
                shear_f,
                impact_y,
                impact_f,
                absorb_pm,
                keen_pm,
                shatter_pm,
                point_pm,
                spread_pm,
            };
            assert_eq!(
                rows,
                vec![
                    ("adamantine".to_string(), m(9200, 1000, 1400, 750, 1100, 20, 1700, 0, 8000, 920)),
                    ("aramid".to_string(), m(1440, 300, 520, 60, 160, 450, 0, 0, 9000, 400)),
                    ("brass".to_string(), m(8500, 220, 380, 160, 330, 70, 650, 0, 4000, 750)),
                    ("bronze".to_string(), m(8800, 300, 480, 220, 420, 60, 800, 0, 4000, 800)),
                    ("ceramic".to_string(), m(2500, 2600, 900, 160, 260, 120, 0, 1000, 4000, 900)),
                    ("cloth".to_string(), m(300, 25, 45, 20, 70, 250, 0, 0, 600, 200)),
                    ("fur".to_string(), m(350, 18, 35, 20, 70, 500, 0, 0, 500, 250)),
                    ("glass".to_string(), m(2500, 70, 50, 50, 60, 20, 1200, 1200, 1000, 850)),
                    ("high-steel".to_string(), m(7850, 520, 780, 390, 650, 40, 1200, 0, 4600, 870)),
                    ("iron".to_string(), m(7700, 320, 480, 240, 420, 60, 900, 0, 4000, 850)),
                    ("leather".to_string(), m(900, 30, 55, 25, 75, 400, 0, 0, 1000, 850)),
                    ("mail".to_string(), m(7800, 360, 520, 120, 300, 40, 0, 0, 200, 0)),
                    ("mithril".to_string(), m(4200, 800, 1120, 430, 700, 40, 1650, 0, 6400, 880)),
                    ("obsidian".to_string(), m(2400, 120, 60, 90, 70, 30, 1600, 1500, 1000, 850)),
                    ("padding".to_string(), m(250, 12, 28, 30, 95, 700, 0, 0, 1000, 850)),
                    ("polymer".to_string(), m(1200, 60, 90, 40, 80, 200, 0, 2000, 1000, 500)),
                    ("sawatsa".to_string(), m(3300, 16_000, 22_000, 4000, 5600, 20, 2000, 0, 12_000, 950)),
                    ("scale".to_string(), m(4200, 340, 500, 160, 340, 80, 0, 0, 2500, 400)),
                    ("star-iron".to_string(), m(10_500, 480, 720, 480, 780, 30, 1100, 0, 4400, 900)),
                    ("steel".to_string(), m(7850, 400, 600, 300, 500, 50, 1000, 0, 4000, 850)),
                    ("stone".to_string(), m(2700, 900, 1200, 800, 1100, 20, 0, 0, 4000, 850)),
                    ("straw".to_string(), m(120, 6, 12, 5, 20, 300, 0, 0, 200, 100)),
                    ("wood".to_string(), m(700, 60, 95, 30, 85, 300, 0, 0, 1000, 850)),
                ]
            );
        });
    }

    #[test]
    fn every_part_names_a_seeded_material() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for row in r.weapons.iter() {
                let (id, w) = row.unwrap();
                for p in &w.parts {
                    assert!(
                        r.item_materials.get(&p.material).unwrap().is_some(),
                        "{id}/{}: {}",
                        p.name,
                        p.material
                    );
                }
            }
        });
    }

    /// (name, from, to, width, thickness, material, grams).
    type SeededPart = (&'static str, i32, i32, i32, i32, &'static str, i64);

    /// The plan's call 2, as literals: every row's parts with each part's
    /// grams, and the row's weight. (The weapon lab, slice 5: a ported
    /// row's parts are its weapon file's, so its list here is empty and
    /// `expected_parts` reads the file.)
    const SEEDED: [(&str, &[SeededPart], i64); 8] = [
        (
            "broadsword",
            &[],
            1169,
        ),
        (
            "dagger",
            &[],
            307,
        ),
        (
            "spear",
            &[],
            1528,
        ),
        (
            "spear-1h",
            &[],
            1528,
        ),
        (
            "mace",
            &[],
            1486,
        ),
        (
            "morning-star",
            &[],
            1618,
        ),
        (
            "gloves",
            &[
                ("shell", -80, 110, 100, 8, "leather", 136),
                ("padding", 0, 110, 90, 60, "padding", 148),
            ],
            284,
        ),
        ("fist", &[], 0),
    ];

    /// A row's parts: a ported row's are its weapon file's (the one-handed
    /// spear's are the spear's, 400 mm further on), the rest are `list`.
    fn expected_parts(id: &str, list: &[SeededPart]) -> Vec<Part> {
        let file = |f: &str| crate::lab::ported(f).map(|b| b.row.parts.clone());
        match id {
            "spear-1h" => file("spear")
                .unwrap()
                .into_iter()
                .map(|p| Part {
                    from_mm: p.from_mm - 400,
                    to_mm: p.to_mm - 400,
                    ..p
                })
                .collect(),
            _ => file(id).unwrap_or_else(|| seeded_parts(list)),
        }
    }

    fn seeded_parts(list: &[SeededPart]) -> Vec<Part> {
        list.iter()
            .map(|&(name, from, to, w, t, mat, _)| super::part(name, from, to, w, t, mat))
            .collect()
    }

    fn seeded_row(db: &Db<Arena>, id: &str) -> Weapon {
        db.read(|r| r.weapons.get(&id.to_string()))
            .unwrap()
            .unwrap_or_else(|| panic!("no {id}"))
    }

    /// The browser's tools copy the ported rows from a file the server
    /// writes (`CLASH_WRITE_PORTED=1 cargo test -p duel ported_rows`).
    #[test]
    fn the_browsers_copy_of_the_ported_rows_is_the_servers() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/client/tools/ported-rows.json");
        let want = super::ported_rows_json();
        if std::env::var("CLASH_WRITE_PORTED").is_ok() {
            std::fs::write(path, &want).unwrap();
        }
        assert_eq!(std::fs::read_to_string(path).unwrap(), want);
    }

    #[test]
    fn the_seeded_weights() {
        let db = memory();
        seed(&db).unwrap();
        let weights: Vec<i64> = SEEDED.iter().map(|&(_, _, g)| g).collect();
        assert_eq!(weights, [1169, 307, 1528, 1528, 1486, 1618, 284, 0]);
        db.read(|r| {
            let density = |m: &str| {
                r.item_materials
                    .get(&m.to_string())
                    .unwrap()
                    .unwrap()
                    .density
            };
            for (id, list, total) in SEEDED {
                let w = r.weapons.get(&id.to_string()).unwrap().unwrap();
                assert_eq!(w.parts, expected_parts(id, list), "{id}");
                let grams: i64 = w.parts.iter().map(|p| part_g(p, density(&p.material))).sum();
                assert_eq!(grams, total, "{id}");
                for (p, &(name, .., g)) in w.parts.iter().zip(list) {
                    assert_eq!(part_g(p, density(&p.material)), g, "{id}/{name}");
                }
                assert_eq!(weight_in(r, &w).unwrap(), total, "{id}");
                let read = |m: &str| r.item_materials.get(&m.to_string()).unwrap();
                assert_eq!(weight_g(&w, &read), total, "{id}");
            }
        });
    }

    /// Weight follows from the parts: double one part's width in a row
    /// read back from the table and that part's grams double. No field of
    /// a weapon row or an item row holds a weight (the rows are written
    /// out whole, so a new field would not compile here).
    #[test]
    fn weight_is_derived_from_parts() {
        let db = memory();
        seed(&db).unwrap();
        db.write(|tx| {
            tx.weapons
                .update(&"broadsword".to_string(), |w| {
                    let blade = w.parts.iter_mut().max_by_key(|p| part_g(p, 7850)).unwrap();
                    blade.width_mm *= 2;
                })
                .map(|_| ())
        })
        .unwrap();
        let sword = seeded_row(&db, "broadsword");
        // (the weapon lab, slice 5: the sword's parts are its file's rods;
        // the heaviest is doubled)
        let file = expected_parts("broadsword", &[]);
        let was = file.iter().max_by_key(|p| part_g(p, 7850)).unwrap();
        db.read(|r| {
            let blade = sword.parts.iter().find(|p| p.name == was.name).unwrap();
            assert_eq!(blade.width_mm, 2 * was.width_mm);
            let (old, new) = (part_g(was, 7850), part_g(blade, 7850));
            assert!((new - 2 * old).abs() <= 1, "{new} vs 2 x {old}");
            assert_eq!(weight_in(r, &sword).unwrap(), 1169 - old + new);
        });
        let Weapon {
            grip_mm: _,
            length_mm: _,
            hands: _,
            speed_pm: _,
            zones: _,
            parts: _,
            plate: _,
            parry_ms: _,
        } = sword;
        let schema::ItemRow {
            weapon: _,
            home: _,
            at: _,
        } = schema::ItemRow {
            weapon: "broadsword".into(),
            home: 0,
            at: schema::Place::Rack(0),
        };
        // a part with no material row weighs nothing
        let none = |_: &str| None;
        assert_eq!(weight_g(&sword, &none), 0);
    }

    #[test]
    fn the_two_spear_rows_weigh_the_same() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let weight = |id: &str| {
                let w = r.weapons.get(&id.to_string()).unwrap().unwrap();
                weight_in(r, &w).unwrap()
            };
            assert_eq!(weight("spear"), weight("spear-1h"));
            assert_eq!(weight("spear"), 1528);
        });
    }

    /// Every row but the gloves, the rows with a plate (the shields) and
    /// the fist: the parts run in order, each from where the last ended, to
    /// the end of the weapon. The gloves' two parts overlap on purpose (the
    /// padding is inside the shell), and so do a plate row's
    /// (`a_plates_parts_…`); a plate row's board starts at 0, not behind
    /// its base.
    #[test]
    fn parts_cover_the_weapon_and_do_not_overlap() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for row in r.weapons.iter() {
                let (id, w) = row.unwrap();
                // (the bow, ranged slice 1: an arrow is never held, so has
                // no grip)
                if matches!(id.as_str(), "gloves" | crate::shot::ARROW) || crate::gun::is_round(&id) || w.plate.is_some() || id == BARE {
                    continue;
                }
                assert!(!w.parts.is_empty(), "{id}");
                assert!(w.parts.iter().all(|p| p.from_mm < p.to_mm), "{id}");
                // (the weapon lab, slice 5) a ported row's parts are its
                // file's rods, side by side: they reach from behind the
                // base to the end
                let file = id.strip_suffix("-1h").unwrap_or(id.as_str());
                if crate::lab::ported(file).is_some() {
                    assert!(w.parts.iter().any(|p| p.from_mm < 0), "{id}");
                    assert_eq!(w.parts.iter().map(|p| p.to_mm).max(), Some(w.length_mm), "{id}");
                    continue;
                }
                // from behind the base: the grip, a pommel or a butt
                assert!(w.parts[0].from_mm < 0, "{id}");
                for pair in w.parts.windows(2) {
                    assert_eq!(pair[0].to_mm, pair[1].from_mm, "{id}");
                }
                assert_eq!(w.parts.last().unwrap().to_mm, w.length_mm, "{id}");
            }
            let gloves = r.weapons.get(&"gloves".to_string()).unwrap().unwrap();
            assert_eq!(gloves.parts.len(), 2);
            assert!(gloves.parts[1].from_mm < gloves.parts[0].to_mm);
        });
    }

    #[test]
    fn a_mace_is_mostly_head() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for id in ["mace", "morning-star"] {
                let w = r.weapons.get(&id.to_string()).unwrap().unwrap();
                // (the weapon lab, slice 5: the head is the file's iron)
                let density = r.item_materials.get(&"iron".to_string()).unwrap().unwrap().density;
                let head: i64 = w.parts.iter().filter(|p| p.material == "iron").map(|p| part_g(p, density)).sum();
                let all = weight_in(r, &w).unwrap();
                assert!(head * 4 > all * 3, "{id}: {head} of {all}");
            }
        });
    }

    #[test]
    fn the_arms_frame_carries_materials_parts_and_weights() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(arms_json).unwrap();
        let Json::Obj(top) = &json else { panic!() };
        let keys: Vec<&str> = top.iter().map(|(k, _)| k.as_str()).collect();
        // (the bow, ranged slice 1: and the bows' draw weights and speeds;
        // throwing, slice 1: before them, each thrown weapon's shape)
        assert_eq!(keys, ["weapons", "attacks", "materials", "throws", "bows", "guns"]);
        assert_eq!(member(member(&json, "throws"), "dagger"), &Json::Str("point".into()));
        assert_eq!(member(member(&json, "throws"), "axe"), &Json::Str("tumble".into()));
        assert_eq!(member(member(&json, "throws"), "buckler"), &Json::Str("flat".into()));
        let steel = member(member(&json, "materials"), "steel");
        let Json::Obj(fields) = steel else { panic!() };
        assert_eq!(
            fields.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(),
            [
                "density",
                "shear_y",
                "shear_f",
                "impact_y",
                "impact_f",
                "absorb_pm"
            ]
        );
        assert_eq!(member(steel, "density"), &Json::Int(7850));
        let Json::Obj(materials) = member(&json, "materials") else {
            panic!()
        };
        // (slice 2b: and obsidian and stone; 3a-1: mail and cloth)
        assert_eq!(materials.len(), 23); // (the weapon metals: brass to sawatsa) (Shellshock: ceramic and aramid) (outfits: bronze, scale, fur, straw, polymer, glass)
        for (id, list, total) in SEEDED {
            let w = member(member(&json, "weapons"), id);
            let Json::Obj(fields) = w else { panic!() };
            let keys: Vec<&str> = fields.iter().map(|(k, _)| k.as_str()).collect();
            // nothing already in the frame moves: the two members of 3D-2
            // follow the zones, and 3D-3's parry window is last (a row with
            // no plate has no `plate`)
            assert_eq!(
                &keys[keys.len() - 4..],
                ["zones", "weight_g", "parts", "parry_ms"],
                "{id}"
            );
            assert_eq!(member(w, "weight_g"), &Json::Int(total), "{id}");
            let Json::Arr(parts) = member(w, "parts") else {
                panic!()
            };
            let want = expected_parts(id, list);
            assert_eq!(parts.len(), want.len(), "{id}");
            let mut grams = 0;
            for (i, (p, part)) in parts.iter().zip(&want).enumerate() {
                let Part { name, from_mm: from, to_mm: to, width_mm: width, thickness_mm: thick, material: mat } = part.clone();
                let Json::Int(g) = member(p, "weight_g") else { panic!() };
                grams += g;
                // a listed part's grams are pinned; a file's add up
                let g = list.get(i).map_or(*g, |l| l.6);
                let (name, mat) = (name.as_str(), mat.as_str());
                let Json::Obj(f) = p else { panic!() };
                assert_eq!(
                    f.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(),
                    [
                        "name",
                        "from_mm",
                        "to_mm",
                        "width_mm",
                        "thickness_mm",
                        "material",
                        "weight_g"
                    ]
                );
                for (key, want) in [
                    ("name", Json::Str(name.into())),
                    ("from_mm", Json::Int(from.into())),
                    ("to_mm", Json::Int(to.into())),
                    ("width_mm", Json::Int(width.into())),
                    ("thickness_mm", Json::Int(thick.into())),
                    ("material", Json::Str(mat.into())),
                    ("weight_g", Json::Int(g)),
                ] {
                    assert_eq!(member(p, key), &want, "{id}/{name}/{key}");
                }
            }
            assert_eq!(grams, total, "{id}");
        }
        let text = json.to_string();
        let first = &expected_parts("dagger", &[])[0];
        let head = format!(
            r#""weight_g":307,"parts":[{{"name":"{}","from_mm":{},"to_mm":{},"width_mm":{},"thickness_mm":{},"material":"{}","weight_g":"#,
            first.name, first.from_mm, first.to_mm, first.width_mm, first.thickness_mm, first.material
        );
        assert!(text.contains(&head), "{text}");
    }

    /// Format 40: the weapon row gained `parts`, the `item_materials`
    /// table came, the seeds changed (stage 3D-2). Format 41: the weapon
    /// row gained `plate` and `parry_ms`, a `clashes` row became a
    /// `Stopped`, the two shields were seeded (stage 3D-3). Format 42: the
    /// buckler's rows were seeded and the round shield's `parry_ms` went
    /// from 400 to 0 (stage 3D-3b): a seed value changed, and `seed` writes
    /// only missing rows. Format 43: `Place` gained `Stowed` (stage 3D-4).
    /// Format 44: the `moves` table came (stage 3D-4). Format 45: the
    /// clone's rack's nine seed items (stage 3E-5). Format 46: the rack's
    /// second row, nine weapons and their attacks, eighteen seed items.
    /// Format 47: blood, slice 1 (the Artery tissue and its material, the
    /// wound and death rows, the blood, down and profiles tables). Format
    /// 48: blood, slice 2 (the belt, bands, clotting, wraps). Format 49:
    /// blood, slice 3 (grit, the pains table). Format 50: blood, slice 4
    /// (the gut's organs). Format 51: items as matter, slice 1 (the
    /// `item_voxels` table). Format 52: slice 2a (the item material's
    /// `keen_pm`). Format 53: wood's `impact_y` 45 -> 30 (slice 2a's
    /// tuning: wood gives to a blow before an edge). Format 54: slice 2b
    /// (`shatter_pm`, obsidian and stone, the obsidian weapon). Format 55:
    /// slice 3a-1 (armour worn: its place, its voxels' part, suits, mail and
    /// cloth). Format 56: slice 3a-2 (the item material's `point_pm`).
    /// Format 57: its `spread_pm`. Format 58: the armour stand, slice 1
    /// (`Place::Stand`). Format 59: the bow, ranged slice 1 (its places,
    /// tables, weapons and rack places). Format 60: its own place on the
    /// back (`Place::OnBack`). Format 61: an arrow in a shield. Format 62:
    /// the `pulls` table (the bow, slice 3). Format 63: the `throws` table
    /// (throwing, slice 1). Format 64: throwing, slice 3 (the throw row's
    /// `blow_pm`, the bow's row, `Place::Carried`). Format 65: the arena,
    /// slice 1 (`place_changes`, the 64 m room). Format 66: the arena,
    /// slices 4-5 (`BlockState`, the posts and beams in shorter blocks).
    /// Format 67: hazards, slice 1 (the place grows: a plan change).
    /// Format 68: hazards, slice 2 (the `water`, `sluice` and `drowning`
    /// tables; the plan's `fill` lines).
    /// Format 69: hazards, slice 3 (fire: the `fires`, `smoke`,
    /// `item_fire`, `burning`, `choking` and `fire_clock` tables; a charred
    /// voxel; the torches and oil pots on rack places 38..47).
    /// Format 70: hazards, slice 4 (mechanisms: the `mechs` table; doors,
    /// a trap, a pawl and its rope, levers in the plan: a plan change).
    /// Format 71: the readout and bodies, slice 1 (the `wakes` table).
    /// Format 72: the readout and bodies, slice 3 (the `paint_place` table).
    /// Format 73: the readout and bodies, slice 4 (the `harms` table; the
    /// death row's `how`). Format 74: slice 5 (the `straps` and `shed`
    /// tables). Format 75: creatures, slice 1a (the profile's `kind` and
    /// `form`). Format 76: creatures, slice 1b (the `kind_materials`
    /// table). Format 77: creatures, slice 2 (the `vitals` table; the
    /// profile's `undead` gone into its kind). Format 78: weapons, batch
    /// 2 (five weapons, the third row's ten rack places 48..58).
    #[test]
    fn format_version_was_bumped() {
        // (79: firearms, slice 1: the pistol and the round, the guns' places 58, 59)
        assert_eq!(FORMAT_VERSION, 102); // (102: inventory, the carried slots, `Place::Pocket`; 101: cords, the tendon_ok view moved the derived keyspaces; 100: grappling, slice 1, the grabs table; 99: rules as data, slice 5, the match in the store; 98: the performance pass, slice 4, items by holder; 97: weather fix-ups, blood on snow and the ring's terraced floor; 96: weather, slice 9, the run's draw; 95: weather, slice 7, the liquids; 94: weather, slice 6, the cold; 93: weather, slice 5, the fog; 92: weather, slice 4, the wind; 91: weather, slice 3, the snow; 90: weather, slice 2, the rain; 89: weather, slice 1, the grid; 88: inventory, slice 3, the pack; 87: inventory, slice 2, the quiver; 86: inventory, slice 1, `Place::Hung`; 80: the pistol's model; 81: firearms, slice 3: the revolver and the rifle, places 60..64; 82: the weapon lab, slice 5; 83: the longbow, places 64, 65; 84: the crossbow, 66, 67; 85: knives and javelins, 68..79)
    }

    /// The `clashes` table (stage 3B-1) came with schema 12, the `guards`
    /// table (stage 3B-2) with 13, `item_materials` (stage 3D-2) with 14,
    /// the `clashes` row as a `Stopped` (stage 3D-3) with 15, `moves`
    /// (stage 3D-4) with 16, the caps view reading `down` (blood, slice 1)
    /// with 17, the caps view reading arrows lodged in a hand (the bow,
    /// slice 3) with 18, the `wakes` table (bodies, slice 1) with 19, the
    /// `paint_faces` view (bodies, slice 3) with 20, the `harms` table
    /// (bodies, slice 4) with 21, the `straps` and `shed` tables (bodies,
    /// slice 5) with 22, the profile's kind and form (creatures, slice 1a)
    /// with 23, the `kind_materials` table (creatures, slice 1b) with 24,
    /// `organ_ok` reading the `vitals` table (creatures, slice 2) with 25,
    /// `part_works` passing over the ribs' and skull's breaks (fix-ups,
    /// call 5) with 26.
    #[test]
    fn schema_version_was_bumped() {
        assert_eq!(crate::schema::SCHEMA_VERSION, 30); // (30: tissue and material counts)
    }

    #[test]
    fn the_other_grip_has_rows() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let attack = |w: &str, a: &str| r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
            for (w, a, want) in [
                ("broadsword", "light-2h", super::attack(117, 150, 133, 433)),
                ("broadsword", "heavy-2h", super::attack(667, 350, 167, 800)),
                ("mace", "light-2h", super::attack(187, 217, 150, 567)),
                ("mace", "heavy-2h", super::attack(1047, 433, 183, 1000)),
                (
                    "morning-star",
                    "light-2h",
                    super::attack(213, 250, 158, 633),
                ),
                (
                    "morning-star",
                    "heavy-2h",
                    super::attack(1040, 483, 192, 1100),
                ),
                ("spear", "light-1h", super::attack(60, 183, 150, 240)),
                ("spear", "heavy-1h", super::attack(68, 383, 183, 416)),
            ] {
                assert_eq!(attack(w, a), Some(want), "{w}/{a}");
            }
            let one = r.weapons.get(&"spear-1h".to_string()).unwrap().unwrap();
            assert_eq!(
                one,
                Weapon {
                    grip_mm: 1200,
                    length_mm: 1200,
                    hands: 1,
                    speed_pm: 250,
                    zones: vec![
                        zone(0, 900, Contact::Blunt, 15, 2000),
                        Zone {
                            pointed: true,
                            ..zone(900, 1200, Contact::Piercing, 6, 1900)
                        },
                    ],
                    parts: expected_parts("spear-1h", &[]),
                    plate: None,
                    parry_ms: 0,
                }
            );
            // no attack rows of its own
            for a in ["light", "heavy", "light-1h", "heavy-1h"] {
                assert_eq!(attack("spear-1h", a), None, "{a}");
            }
            // dagger, gloves and fist have no other grip
            for w in ["dagger", "gloves", BARE] {
                for a in ["light", "heavy"] {
                    for g in ["1h", "2h"] {
                        assert_eq!(attack(w, &format!("{a}-{g}")), None, "{w}/{a}-{g}");
                    }
                }
                assert_eq!(r.weapons.get(&format!("{w}-1h")).unwrap(), None);
                assert_eq!(r.weapons.get(&format!("{w}-2h")).unwrap(), None);
            }
        });
    }

    /// Every row that existed before the other grip, as literal values.
    #[test]
    fn todays_rows_are_untouched() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for (w, a, m, wi, ac, re) in [
                ("broadsword", "light", 88, 180, 160, 260),
                ("broadsword", "heavy", 500, 420, 200, 480),
                ("dagger", "light", 80, 120, 110, 180),
                ("dagger", "heavy", 220, 280, 140, 320),
                ("spear", "light", 80, 220, 180, 300),
                ("spear", "heavy", 90, 460, 220, 520),
                ("mace", "light", 140, 260, 180, 340),
                ("mace", "heavy", 785, 520, 220, 600),
                ("morning-star", "light", 160, 300, 190, 380),
                ("morning-star", "heavy", 780, 580, 230, 660),
                ("gloves", "light", 100, 100, 120, 160),
                ("gloves", "heavy", 230, 220, 140, 260),
                ("fist", "light", 60, 100, 120, 160),
                ("fist", "heavy", 120, 220, 140, 260),
            ] {
                let got = r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
                assert_eq!(got, Some(super::attack(m, wi, ac, re)), "{w}/{a}");
            }
            let plain = |from, to, contact, ht, area| zone(from, to, contact, ht, area);
            use Contact::{Blunt, Edged, Piercing};
            let w = |g, l, h, s, zones| Weapon {
                grip_mm: g,
                length_mm: l,
                hands: h,
                speed_pm: s,
                zones,
                parts: vec![],
                plate: None,
                parry_ms: 0,
            };
            let want = [
                (
                    "broadsword",
                    w(120, 900, 1, 1000, vec![plain(0, 900, Edged, 2, 45)]),
                ),
                (
                    "dagger",
                    w(
                        100,
                        280,
                        1,
                        200,
                        vec![Zone {
                            pointed: true,
                            pierce_pm: 590,
                            ..plain(0, 280, Edged, 2, 25)
                        }],
                    ),
                ),
                (
                    "spear",
                    w(
                        800,
                        1600,
                        2,
                        250,
                        vec![
                            plain(0, 1300, Blunt, 15, 2000),
                            Zone {
                                pointed: true,
                                ..plain(1300, 1600, Piercing, 6, 1900)
                            },
                        ],
                    ),
                ),
                (
                    "mace",
                    w(
                        120,
                        700,
                        1,
                        250,
                        vec![
                            plain(0, 520, Blunt, 12, 1900),
                            plain(520, 700, Blunt, 45, 1700),
                        ],
                    ),
                ),
                (
                    "morning-star",
                    w(
                        120,
                        840,
                        1,
                        250,
                        vec![
                            plain(0, 660, Blunt, 12, 1900),
                            Zone {
                                spikes: 3,
                                ..plain(660, 840, Blunt, 50, 1850)
                            },
                        ],
                    ),
                ),
                (
                    "gloves",
                    w(
                        0,
                        110,
                        2,
                        150,
                        vec![Zone {
                            soft: true,
                            ..plain(0, 110, Blunt, 42, 300)
                        }],
                    ),
                ),
                (
                    "fist",
                    w(
                        0,
                        90,
                        1,
                        150,
                        vec![Zone {
                            soft: true,
                            ..plain(0, 90, Blunt, 38, 300)
                        }],
                    ),
                ),
            ];
            for (id, row) in want {
                // everything but the parts, which came later
                // (`the_seeded_weights` pins them)
                let got = r
                    .weapons
                    .get(&id.to_string())
                    .unwrap()
                    .map(|w| Weapon { parts: vec![], ..w });
                assert_eq!(got, Some(row), "{id}");
            }
        });
    }

    #[test]
    fn grip_names() {
        assert_eq!(grip_attack("light", 2, 1), "light-2h");
        assert_eq!(grip_attack("light", 1, 1), "light");
        assert_eq!(grip_attack("heavy", 1, 2), "heavy-1h");
        assert_eq!(grip_shape("spear", 1, 2), "spear-1h");
        assert_eq!(grip_shape("spear", 2, 2), "spear");
        assert_eq!(base_kind("heavy-2h"), "heavy");
        assert_eq!(base_kind("light-1h"), "light");
        assert_eq!(base_kind("heavy"), "heavy");
        assert_eq!(other_grip(1), 2);
        assert_eq!(other_grip(2), 1);
    }

    /// Two hands hit as hard and wind up quicker, but the whole cycle is
    /// about 20% longer than in one hand, so the grip is a real choice.
    #[test]
    fn two_hands_cost_time() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let cycle = |w: &str, a: &str| {
                let a = r
                    .attacks
                    .get(&(w.to_string(), a.to_string()))
                    .unwrap()
                    .unwrap();
                (a.windup_ms + a.active_ms + a.recover_ms) as f64
            };
            for w in ["broadsword", "mace", "morning-star"] {
                for k in ["light", "heavy"] {
                    let ratio = cycle(w, &format!("{k}-2h")) / cycle(w, k);
                    assert!((1.15..=1.25).contains(&ratio), "{w}/{k}: {ratio}");
                }
            }
        });
    }

    /// Stats and builds, 1c: the arms frame tells the browser which great
    /// weapons a strong arm may hold in one hand, the push it takes and
    /// the derived one-handed rows (the tools' copy, force-rows.mjs
    /// `oneHand`, gives the same: client/test/figures.test.mjs); no other
    /// weapon carries it, and the attack rows are as before.
    #[test]
    fn the_arms_frame_carries_the_one_hand_unlock() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(arms_json).unwrap();
        let weapons = member(&json, "weapons");
        let zw = member(member(weapons, "zweihander"), "one_hand");
        assert_eq!(member(zw, "push_pm"), &Json::Int(5223));
        assert_eq!(member(member(zw, "heavy-1h"), "windup_ms"), &Json::Int(960));
        assert_eq!(member(member(member(weapons, "executioners-sword"), "one_hand"), "push_pm"), &Json::Int(2370));
        let Json::Obj(all) = weapons else { panic!() };
        for (id, w) in all {
            let Json::Obj(fields) = w else { panic!() };
            let has = fields.iter().any(|(k, _)| k == "one_hand");
            // (weapons, batch 2: and the pickaxe, the glaive and the
            // colossal sword, two-handed and cut with)
            let great = ["zweihander", "executioners-sword", "sledgehammer", "pickaxe", "glaive", "colossal-sword"];
            assert_eq!(has, great.contains(&id.as_str()), "{id}");
        }
    }

    #[test]
    fn arms_json_lists_the_other_grip() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(|r| arms_json(r)).unwrap();
        let attacks = member(&json, "attacks");
        // (the force model's slice 2: the rows the browser gets are the
        // derived ones, `force::effective`: the mace's are a reference's,
        // stored; the one-handed spear's stored wind-up was 183)
        let heavy = member(attacks, "mace/heavy-2h");
        assert_eq!(member(heavy, "base_momentum"), &Json::Int(1047));
        assert_eq!(member(heavy, "recover_ms"), &Json::Int(1000));
        let spear = member(attacks, "spear/light-1h");
        assert_eq!(member(spear, "windup_ms"), &Json::Int(311));
        let one = member(member(&json, "weapons"), "spear-1h");
        assert_eq!(member(one, "hands"), &Json::Int(1));
        assert_eq!(member(one, "grip_mm"), &Json::Int(1200));
        let Json::Arr(zones) = member(one, "zones") else {
            panic!("zones")
        };
        assert_eq!(zones.len(), 2);
        let Json::Obj(a) = attacks else { panic!() };
        // (slice 2b: the obsidian blade's light and heavy; the bow's;
        // hazards, slice 3: the torch's two and the oil pot's two;
        // weapons, batch 2: five weapons' two; firearms, slice 1: the pistol's two;
        // slice 3: the revolver's and the rifle's two; the longbow's two)
        assert_eq!(a.len(), 110); // (Shellshock: the shotgun's and the carbine's two) // (modern guns: seven guns, three rounds; the hand cannon's and the smg's two-handed grips)
        assert!(a.iter().all(|(k, _)| !k.starts_with("spear-1h/")));
    }

    // --- the shields (stage 3D-3, Task 3) ---

    const ROUND_OUTLINE: [[i32; 2]; 16] = [
        [300, 0],
        [277, 114],
        [212, 212],
        [114, 277],
        [0, 300],
        [-114, 277],
        [-212, 212],
        [-277, 114],
        [-300, 0],
        [-277, -114],
        [-212, -212],
        [-114, -277],
        [0, -300],
        [114, -277],
        [212, -212],
        [277, -114],
    ];

    const KITE_OUTLINE: [[i32; 2]; 7] = [
        [0, -700],
        [220, -250],
        [300, 150],
        [240, 400],
        [-240, 400],
        [-300, 150],
        [-220, -250],
    ];

    /// The buckler (stage 3D-3b): a 16-sided figure inside a 160 mm circle.
    const BUCKLER_OUTLINE: [[i32; 2]; 16] = [
        [160, 0],
        [147, 61],
        [113, 113],
        [61, 147],
        [0, 160],
        [-61, 147],
        [-113, 113],
        [-147, 61],
        [-160, 0],
        [-147, -61],
        [-113, -113],
        [-61, -147],
        [0, -160],
        [61, -147],
        [113, -113],
        [147, -61],
    ];

    const SHIELDS: [&str; 3] = ["round-shield", "kite-shield", "buckler"];

    /// Twice the outline's area (the shoelace sum), in mm².
    fn twice_area(outline: &[[i32; 2]]) -> i64 {
        (0..outline.len())
            .map(|i| {
                let [x0, y0] = outline[i].map(i64::from);
                let [x1, y1] = outline[(i + 1) % outline.len()].map(i64::from);
                x0 * y1 - x1 * y0
            })
            .sum()
    }

    /// The plan's table, every figure.
    #[test]
    fn the_three_shields_are_seeded() {
        let db = memory();
        seed(&db).unwrap();
        let held = |outline: &[[i32; 2]], half_thickness_mm, hold, face: &str| {
            Some(Plate {
                outline: outline.to_vec(),
                half_thickness_mm,
                hold,
                face: face.to_string(),
            })
        };
        let plate = |outline: &[[i32; 2]], half_thickness_mm, face: &str| {
            held(outline, half_thickness_mm, [-110, 0], face)
        };
        assert_eq!(
            seeded_row(&db, "round-shield"),
            Weapon {
                grip_mm: 0,
                length_mm: 600,
                hands: 1,
                speed_pm: 150,
                zones: vec![zone(0, 600, Contact::Blunt, 7, 1900)],
                parts: vec![super::part("board", 0, 600, 459, 15, "wood")],
                plate: plate(&ROUND_OUTLINE, 7, "wood"),
                // the round shield's window is the knob's (stage 3D-3b)
                parry_ms: 0,
            }
        );
        assert_eq!(
            seeded_row(&db, "kite-shield"),
            Weapon {
                grip_mm: 0,
                length_mm: 1100,
                hands: 1,
                speed_pm: 100,
                zones: vec![zone(0, 1100, Contact::Blunt, 5, 1900)],
                parts: vec![
                    super::part("board", 0, 1100, 402, 10, "wood"),
                    super::part("face", 0, 1100, 295, 1, "iron"),
                ],
                plate: plate(&KITE_OUTLINE, 5, "iron"),
                parry_ms: 0,
            }
        );
        assert_eq!(
            seeded_row(&db, "buckler"),
            Weapon {
                grip_mm: 0,
                length_mm: 320,
                hands: 1,
                speed_pm: 150,
                zones: vec![zone(0, 320, Contact::Blunt, 2, 1900)],
                parts: vec![super::part("board", 0, 320, 243, 5, "wood")],
                plate: held(&BUCKLER_OUTLINE, 2, [0, 0], "wood"),
                parry_ms: 400,
            }
        );
        // the kite's outline is 442 000 mm², as the plan says
        assert_eq!(twice_area(&KITE_OUTLINE), 2 * 442_000);
        // the buckler's 77 912 mm², and its board's 243 × 320 = 77 760
        assert_eq!(twice_area(&BUCKLER_OUTLINE), 2 * 77_912);
        assert_eq!(243 * 320, 77_760);
    }

    /// The buckler is gripped at its middle; the round shield and the kite
    /// 110 mm across from it, as before (stage 3D-3b).
    #[test]
    fn the_buckler_is_held_at_its_middle() {
        let db = memory();
        seed(&db).unwrap();
        for (id, hold) in [
            ("buckler", [0, 0]),
            ("round-shield", [-110, 0]),
            ("kite-shield", [-110, 0]),
        ] {
            assert_eq!(seeded_row(&db, id).plate().unwrap().hold, hold, "{id}");
        }
    }

    #[test]
    fn the_shields_weigh_what_their_parts_weigh() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let grams = |id: &str| -> (Vec<i64>, i64) {
                let w = r.weapons.get(&id.to_string()).unwrap().unwrap();
                let parts = w
                    .parts
                    .iter()
                    .map(|p| {
                        let m = r.item_materials.get(&p.material).unwrap().unwrap();
                        part_g(p, m.density)
                    })
                    .collect();
                (parts, weight_in(r, &w).unwrap())
            };
            assert_eq!(grams("round-shield"), (vec![2891], 2891));
            assert_eq!(grams("kite-shield"), (vec![3095, 2498], 5593));
            assert_eq!(grams("buckler"), (vec![272], 272));
        });
    }

    #[test]
    fn a_plates_outline_is_convex_and_counter_clockwise() {
        let db = memory();
        seed(&db).unwrap();
        for id in SHIELDS {
            let w = seeded_row(&db, id);
            let outline = &w.plate().unwrap().outline;
            assert!(outline.len() >= 3, "{id}");
            let n = outline.len();
            for i in 0..n {
                let [ax, ay] = outline[i].map(i64::from);
                let [bx, by] = outline[(i + 1) % n].map(i64::from);
                let [cx, cy] = outline[(i + 2) % n].map(i64::from);
                // every turn is to the left: convex, counter-clockwise
                let cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
                assert!(cross > 0, "{id}: at corner {}", (i + 1) % n);
            }
            assert!(twice_area(outline) > 0, "{id}");
        }
    }

    /// A plate row's `length_mm` is its outline's extent along, from the
    /// outline's low end (the base) to its high end (the tip).
    #[test]
    fn a_plates_length_is_its_outlines_extent() {
        let db = memory();
        seed(&db).unwrap();
        for (id, length, low, high) in [
            ("round-shield", 600, -300, 300),
            ("kite-shield", 1100, -700, 400),
            ("buckler", 320, -160, 160),
        ] {
            let w = seeded_row(&db, id);
            let along: Vec<i32> = w.plate().unwrap().outline.iter().map(|p| p[1]).collect();
            let (min, max) = (*along.iter().min().unwrap(), *along.iter().max().unwrap());
            assert_eq!((min, max), (low, high), "{id}");
            assert_eq!(w.length_mm, length, "{id}");
            assert_eq!(max - min, w.length_mm, "{id}");
            // the base is the low end: the palm, which holds the plate at
            // `hold`, is `hold.along − low` from it (stage 3D-3, Task 4)
            assert_eq!(
                crate::wield::palm_mm(&w),
                w.plate().unwrap().hold[1] - low,
                "{id}"
            );
            // measured from the base: the zone and every part from 0 to the tip
            assert_eq!(w.grip_mm, 0, "{id}");
            assert_eq!(
                (w.zones[0].from_mm, w.zones.last().unwrap().to_mm),
                (0, length),
                "{id}"
            );
            for p in &w.parts {
                assert_eq!((p.from_mm, p.to_mm), (0, length), "{id}/{}", p.name);
            }
        }
    }

    /// Ruling S8: every seeded row with a plate has an outline symmetric
    /// about across = 0 (each point's mirror (−a, l) is a point of it):
    /// the plate's frame is mirrored between the hands, so only such an
    /// outline is the same shape in either hand.
    #[test]
    fn a_plates_outline_is_symmetric_about_its_middle() {
        let db = memory();
        seed(&db).unwrap();
        let rows: Vec<(String, Weapon)> = db
            .read(|r| r.weapons.iter().collect::<fold3::Result<_>>())
            .unwrap();
        let mut plates = 0;
        for (id, w) in rows {
            let Some(p) = w.plate() else { continue };
            plates += 1;
            for &[a, l] in &p.outline {
                assert!(
                    p.outline.contains(&[-a, l]),
                    "{id}: no mirror of ({a}, {l})"
                );
            }
        }
        assert_eq!(plates, SHIELDS.len());
    }

    /// Each board's `(to − from) × width` is the outline's area, within
    /// 2 %: the rectangle of the same area.
    #[test]
    fn a_plates_parts_are_its_outlines_area() {
        let db = memory();
        seed(&db).unwrap();
        for id in SHIELDS {
            let w = seeded_row(&db, id);
            let area = twice_area(&w.plate().unwrap().outline) / 2;
            let board = w.parts.iter().find(|p| p.name == "board").unwrap();
            let rect = i64::from(board.to_mm - board.from_mm) * i64::from(board.width_mm);
            assert!(
                (rect - area).abs() * 100 <= area * 2,
                "{id}: {rect} against {area}"
            );
        }
    }

    #[test]
    fn a_plates_face_is_a_seeded_material() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for id in SHIELDS {
                let w = r.weapons.get(&id.to_string()).unwrap().unwrap();
                let face = &w.plate().unwrap().face;
                assert!(
                    r.item_materials.get(face).unwrap().is_some(),
                    "{id}: {face}"
                );
            }
        });
    }

    #[test]
    fn only_the_buckler_names_a_parry_window() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let rows: Vec<(String, Weapon)> = r.weapons.iter().map(|w| w.unwrap()).collect();
            // (slice 2b: and the obsidian blade; the bow, ranged slice 1:
            // and the bow and the arrow; hazards, slice 3: the torch and
            // the oil pot; weapons, batch 2: five more; firearms, slice 1:
            // the pistol and the round; slice 3: the revolver, the rifle and
            // their rounds; ranged part 3, slice 5: the longbow)
            assert_eq!(rows.len(), 63); // (Shellshock: the shotgun, the carbine and their rounds) // (modern guns: seven guns, three rounds; the hand cannon's and the smg's two-handed grips)
            for (id, w) in rows {
                let want = if id == "buckler" { 400 } else { 0 };
                assert_eq!(w.parry_ms, want, "{id}");
                // and only the shields have a plate
                assert_eq!(w.plate().is_some(), SHIELDS.contains(&id.as_str()), "{id}");
            }
        });
    }

    /// The gloves' pair rule (a soft zone) does not take a shield: it is
    /// held, one-handed, never worn.
    #[test]
    fn a_shield_is_not_worn() {
        let db = memory();
        seed(&db).unwrap();
        for id in SHIELDS {
            let w = seeded_row(&db, id);
            assert!(!crate::rack::is_worn(&w), "{id}");
            assert_eq!(w.hands, 1, "{id}");
        }
        assert!(crate::rack::is_worn(&seeded_row(&db, "gloves")));
    }

    #[test]
    fn the_arms_frame_carries_the_plate_and_the_parry_window() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(arms_json).unwrap();
        let weapons = member(&json, "weapons");
        let point = |[x, y]: [i32; 2]| Json::Arr(vec![Json::Int(x.into()), Json::Int(y.into())]);
        for (id, outline, half, hold, face, parry) in [
            ("round-shield", &ROUND_OUTLINE[..], 7, [-110, 0], "wood", 0),
            ("kite-shield", &KITE_OUTLINE[..], 5, [-110, 0], "iron", 0),
            ("buckler", &BUCKLER_OUTLINE[..], 2, [0, 0], "wood", 400),
        ] {
            let w = member(weapons, id);
            let Json::Obj(fields) = w else { panic!() };
            let keys: Vec<&str> = fields.iter().map(|(k, _)| k.as_str()).collect();
            assert_eq!(
                &keys[keys.len() - 5..],
                ["zones", "weight_g", "parts", "parry_ms", "plate"],
                "{id}"
            );
            assert_eq!(member(w, "parry_ms"), &Json::Int(parry), "{id}");
            let plate = member(w, "plate");
            let Json::Obj(pf) = plate else { panic!() };
            assert_eq!(
                pf.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>(),
                ["outline", "half_thickness_mm", "hold", "face"],
                "{id}"
            );
            assert_eq!(
                member(plate, "outline"),
                &Json::Arr(outline.iter().copied().map(point).collect()),
                "{id}"
            );
            assert_eq!(member(plate, "half_thickness_mm"), &Json::Int(half), "{id}");
            assert_eq!(member(plate, "hold"), &point(hold), "{id}");
            assert_eq!(member(plate, "face"), &Json::Str(face.into()), "{id}");
        }
        // a row with no plate has its parry window and no `plate`
        let sword = member(weapons, "broadsword");
        assert_eq!(member(sword, "parry_ms"), &Json::Int(0));
        let Json::Obj(fields) = sword else { panic!() };
        assert!(fields.iter().all(|(k, _)| k != "plate"));
        let text = json.to_string();
        assert!(
            text.contains(r#""parry_ms":400,"plate":{"outline":[[160,0],[147,61],"#),
            "{text}"
        );
        assert!(
            text.contains(r#""parry_ms":0,"plate":{"outline":[[300,0],[277,114],"#),
            "{text}"
        );
    }

    #[test]
    fn the_shields_have_a_light_and_a_heavy() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let attack = |w: &str, a: &str| r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
            for (w, a, want) in [
                ("round-shield", "light", super::attack(110, 160, 140, 300)),
                ("round-shield", "heavy", super::attack(200, 300, 160, 420)),
                ("kite-shield", "light", super::attack(150, 220, 160, 380)),
                ("kite-shield", "heavy", super::attack(240, 380, 180, 520)),
                ("buckler", "light", super::attack(90, 130, 120, 240)),
                ("buckler", "heavy", super::attack(160, 240, 140, 340)),
            ] {
                assert_eq!(attack(w, a), Some(want), "{w}/{a}");
            }
            // one grip only: no other grip's rows
            for w in SHIELDS {
                for a in ["light-2h", "heavy-2h", "light-1h", "heavy-1h"] {
                    assert_eq!(attack(w, a), None, "{w}/{a}");
                }
            }
            // (slice 2b: and the obsidian blade's two; the bow's two;
            // hazards, slice 3: the torch's two, the oil pot's two;
            // weapons, batch 2: five weapons' two; firearms, slice 1: the
            // pistol's two; slice 3: the revolver's and the rifle's two; the longbow's two)
            assert_eq!(r.attacks.len().unwrap(), 110); // (Shellshock: the shotgun's and the carbine's two) // (modern guns: seven guns, three rounds; the hand cannon's and the smg's two-handed grips)
        });
    }
}
