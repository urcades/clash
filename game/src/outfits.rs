//! Outfits as items: every outfit of the cosmetics sandbox (PR 51; the
//! looks the browser draws, `game/client/outfit.js`) as real armour a body
//! can wear. Each outfit is a set of items, each worn as an armour piece
//! (`Place::Armour`, its piece the one most of it lies over), every voxel
//! of its own material (`items::MATERIALS`, bronze, fur, polymer, glass
//! and the rest among them): blows meet them as they meet the suits'
//! pieces, and they weigh what the sandbox weighed them. An outfit that
//! wears the game's own cloth, mail or plate wears those pieces, made for
//! the body as a stand's are, in their refinished colour where it has one
//! (blackened, russeted, bronze, brass).
//!
//! Barely in play (the owner, 2026-12-16): no stand, rack, kit or loot
//! gives one out. Shellshock's bots wear a modern one drawn each life
//! (`dm::BOT_OUTFITS`: tactical, response team or powered), and
//! `outfit <body> <name>` (a test line) puts one on, taking off whatever
//! the body wore.
//!
//! The catalogue (`models/outfits.txt`, written by
//! `game/tools/outfits-catalogue.mjs` from the sandbox's export) was cut
//! for the default man's body, so it sits a little loose or tight on
//! another build.

use std::sync::OnceLock;

use fold3::schema::Db;

use crate::schema::{Arena, ArenaWrite, BodyId, Holder, ItemId, ItemRow, ItemVoxel, Place};

const CATALOGUE: &str = include_str!("../models/outfits.txt");

/// The first item id an outfit's items take: body `b`'s from
/// `FIRST + b × PER_BODY` up (no other item's id moves for them).
pub const FIRST: ItemId = 1 << 26;
/// How many item ids each body's outfit may take.
pub const PER_BODY: ItemId = 1 << 10;
/// An outfit item's weapon name begins with this: `outfit:<outfit>:<item>`.
pub const PREFIX: &str = "outfit:";

/// One item of an outfit: its name, the piece it is worn as, its layer
/// (skin, under, armour, over), its mass (g) and its voxels.
#[derive(Clone, Debug)]
pub struct Item {
    pub name: String,
    pub piece: u8,
    pub layer: String,
    pub mass_g: i64,
    pub voxels: Vec<Cell>,
}

/// One voxel of an outfit item: its part and cell in that part's frame
/// (as `armour::Cell`), its material (`items::MATERIALS`' index), its
/// colour, and whether it lies in place of the skin.
#[derive(Clone, Copy, Debug)]
pub struct Cell {
    pub part: u8,
    pub at: [i16; 3],
    pub material: u8,
    pub rgb: [u8; 3],
    pub flush: bool,
}

/// One outfit: its name, its own items, and the game's armour pieces it
/// wears (suit, piece, and the piece's cells recoloured when it is
/// refinished: part, cell, colour).
#[derive(Clone, Debug)]
pub struct Outfit {
    pub name: String,
    pub items: Vec<Item>,
    pub game: Vec<(u8, u8, Vec<(u8, [i16; 3], [u8; 3])>)>,
}

fn unbase64(s: &str) -> Vec<u8> {
    let val = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => u32::from(c - b'A'),
            b'a'..=b'z' => u32::from(c - b'a') + 26,
            b'0'..=b'9' => u32::from(c - b'0') + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        })
    };
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in s.bytes() {
        let Some(v) = val(c) else { continue };
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    out
}

fn parse() -> Vec<Outfit> {
    let mut out: Vec<Outfit> = Vec::new();
    let mut at = |name: &str| -> usize {
        if let Some(n) = out.iter().position(|o| o.name == name) {
            return n;
        }
        out.push(Outfit { name: name.to_string(), items: Vec::new(), game: Vec::new() });
        out.len() - 1
    };
    let mut lines: Vec<(usize, &str)> = Vec::new();
    for line in CATALOGUE.lines() {
        if line.starts_with('#') || line.is_empty() {
            continue;
        }
        let words: Vec<&str> = line.split(' ').collect();
        let n = at(words[1]);
        lines.push((n, line));
    }
    for (n, line) in lines {
        let w: Vec<&str> = line.split(' ').collect();
        match w[0] {
            "i" if w.len() == 7 => {
                let bytes = unbase64(w[6]);
                let voxels = bytes
                    .chunks_exact(8)
                    .map(|b| Cell {
                        part: b[0],
                        at: [i16::from(b[1]) - 64, i16::from(b[2]) - 64, i16::from(b[3]) - 64],
                        material: b[4] & 127,
                        rgb: [b[5], b[6], b[7]],
                        flush: b[4] & 128 != 0,
                    })
                    .collect();
                out[n].items.push(Item {
                    name: w[5].to_string(),
                    piece: w[2].parse().unwrap_or(2),
                    layer: w[3].to_string(),
                    mass_g: w[4].parse().unwrap_or(0),
                    voxels,
                });
            }
            "g" if w.len() == 5 => {
                let recolour = if w[4] == "-" {
                    Vec::new()
                } else {
                    unbase64(w[4])
                        .chunks_exact(7)
                        .map(|b| (b[0], [i16::from(b[1]) - 64, i16::from(b[2]) - 64, i16::from(b[3]) - 64], [b[4], b[5], b[6]]))
                        .collect()
                };
                out[n].game.push((w[2].parse().unwrap_or(0), w[3].parse().unwrap_or(0), recolour));
            }
            _ => {}
        }
    }
    out
}

/// Every outfit, in the catalogue's order (made once).
pub fn catalogue() -> &'static [Outfit] {
    static C: OnceLock<Vec<Outfit>> = OnceLock::new();
    C.get_or_init(parse)
}

/// The outfit named `name`.
pub fn outfit(name: &str) -> Option<&'static Outfit> {
    catalogue().iter().find(|o| o.name == name)
}

/// The item an outfit item's weapon name names, and its outfit.
pub fn item_of(weapon: &str) -> Option<(&'static Outfit, &'static Item)> {
    let rest = weapon.strip_prefix(PREFIX)?;
    let (o, i) = rest.split_once(':')?;
    let o = outfit(o)?;
    Some((o, o.items.iter().find(|it| it.name == i)?))
}

/// What one voxel of outfit item `weapon` weighs (mg): its item's mass
/// shared over the voxels it was made with (a cut takes its share).
pub fn voxel_mg(weapon: &str) -> Option<i64> {
    let (_, it) = item_of(weapon)?;
    Some(it.mass_g * 1000 / (it.voxels.len() as i64).max(1))
}

/// Whether item `id` is one of the outfits' (by its id).
pub fn is_outfit_id(id: ItemId) -> bool {
    (FIRST..FIRST + PER_BODY * 1_000_000).contains(&id)
}

/// Take off everything `body` wears (its armour and any outfit) and put
/// outfit `name` on it ("none": nothing): its own items, and the game's
/// pieces it wears made for the body. A test line's (`outfit <body>
/// <name>`); no stand, rack or kit gives an outfit (Shellshock's bots
/// wear one: [`wear`]). Refused when the
/// body is not a fighter, is dead, or there is no such outfit.
pub fn dress(db: &Db<Arena>, body: BodyId, name: &str) -> Result<(), String> {
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter wears an outfit, not body {body}"));
    }
    let fit = if name == "none" { None } else { Some(outfit(name).ok_or_else(|| format!("there is no outfit {name}"))?) };
    db.write(|tx| {
        let r = tx.read();
        let (_, alive) = crate::caps::read(&r, body)?;
        if alive & (1 << crate::caps::ALIVE) == 0 {
            return Err(fold3::Error::reject(Refused(format!("body {body} is dead"))));
        }
        let build = crate::growth::formed(&r, body)?;
        crate::armour::undress(tx, body)?;
        if let Some(fit) = fit {
            wear(tx, body, fit, &build)?;
        }
        Ok(())
    })
    .map_err(|e| e.to_string())
}

/// Outfit `fit` put on `body` (made for `build`) in this transaction, over
/// whatever it wears: each item on the first id free from the body's own
/// block up (a corpse keeps the outfit it died in, on its ids).
pub(crate) fn wear(tx: &mut ArenaWrite<'_>, body: BodyId, fit: &Outfit, build: &crate::build::Build) -> fold3::Result<()> {
    let mut next = FIRST + body.min(1_000_000 - 1) * PER_BODY;
    let mut put = |tx: &mut ArenaWrite<'_>, weapon: String, piece: u8, voxels: Vec<ItemVoxel>| -> fold3::Result<()> {
        if voxels.is_empty() {
            return Ok(());
        }
        // (shellshock: a bot's corpse still wears its last life's outfit)
        while tx.items.get(&next)?.is_some() {
            next += 1;
        }
        let id = next;
        next += 1;
        crate::items::forget(tx, id)?;
        for (i, v) in voxels.into_iter().enumerate() {
            let Ok(i) = u16::try_from(i) else { break };
            tx.item_voxels.upsert((id, i), v)?;
        }
        tx.items.upsert(id, ItemRow { weapon, home: -1, at: Place::Armour { body, piece } })
    };
    // the game's own pieces first (worn under), refinished where it says
    for (suit, piece, recolour) in &fit.game {
        let mut voxels = crate::armour::fresh(build, *suit, *piece);
        if !recolour.is_empty() {
            let by: std::collections::HashMap<(u8, [i16; 3]), [u8; 3]> = recolour.iter().map(|(p, at, rgb)| ((*p, *at), *rgb)).collect();
            for v in &mut voxels {
                if let Some(rgb) = by.get(&(v.part, [v.x, v.y, v.z])) {
                    v.rgb = *rgb;
                }
            }
        }
        put(tx, crate::armour::SUITS[usize::from(*suit)].to_string(), *piece, voxels)?;
    }
    for it in &fit.items {
        let voxels = it
            .voxels
            .iter()
            .map(|c| ItemVoxel {
                x: c.at[0],
                y: c.at[1],
                z: c.at[2],
                material: c.material,
                purpose: crate::items::PLAIN,
                zone: crate::items::NO_ZONE,
                state: crate::items::WHOLE,
                mark: 0,
                rgb: c.rgb,
                matter: Vec::new(),
                part: c.part,
            })
            .collect();
        put(tx, format!("{PREFIX}{}:{}", fit.name, it.name), it.piece, voxels)?;
    }
    Ok(())
}

/// The items `body` wears of an outfit (by weapon name), as `tx` has them.
pub fn worn(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<ItemId>> {
    Ok(crate::items::held_now(tx, Holder::Body(body))?
        .into_iter()
        .filter(|(_, row)| matches!(row.at, Place::Armour { body: b, .. } if b == body) && row.weapon.starts_with(PREFIX))
        .map(|(id, _)| id)
        .collect())
}

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

#[cfg(test)]
mod tests {
    use super::*;

    /// The catalogue reads whole: every outfit, every item with voxels of
    /// known materials, every game piece a real one.
    #[test]
    fn the_catalogue_reads_whole() {
        let c = catalogue();
        assert_eq!(c.len(), 53); // (round 13: visor-rig)
        let items: usize = c.iter().map(|o| o.items.len()).sum();
        assert!(items > 500, "{items}");
        for o in c {
            for it in &o.items {
                assert!(!it.voxels.is_empty(), "{} {}", o.name, it.name);
                assert!(usize::from(it.piece) < crate::armour::PIECES);
                assert!(it.voxels.iter().all(|v| usize::from(v.material) < crate::items::MATERIALS.len() && v.part < 16));
                assert_eq!(item_of(&format!("{PREFIX}{}:{}", o.name, it.name)).map(|(_, i)| i.name.as_str()), Some(it.name.as_str()));
            }
            for (suit, piece, _) in &o.game {
                assert!(crate::armour::spec(*suit, *piece).is_some(), "{} {suit} {piece}", o.name);
            }
        }
        assert!(outfit("russeted-plate").is_some_and(|o| o.game.iter().any(|(_, _, rc)| !rc.is_empty())));
    }

    /// Dressed, a body wears the outfit's items as armour (and weighs
    /// them); "none" takes them off again.
    #[test]
    fn a_body_dresses_and_undresses() {
        use crate::bodies::PLAYER;
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        dress(&db, PLAYER, "legionary").unwrap();
        let o = outfit("legionary").unwrap();
        let (n, g) = db
            .read(|r| -> fold3::Result<_> {
                let n = crate::items::held(r, Holder::Body(PLAYER))?.iter().filter(|(_, i)| matches!(i.at, Place::Armour { .. })).count();
                Ok((n, crate::fall::armour_g(r, PLAYER)?))
            })
            .unwrap();
        assert_eq!(n, o.items.len() + o.game.len());
        let own: i64 = o.items.iter().map(|i| i.mass_g).sum();
        assert!(g >= own * 95 / 100, "{g} g worn, its own items {own} g");
        assert!(dress(&db, PLAYER, "tuxedo").is_err());
        dress(&db, PLAYER, "none").unwrap();
        assert_eq!(db.read(|r| crate::fall::armour_g(r, PLAYER)).unwrap(), 0);
    }
}
