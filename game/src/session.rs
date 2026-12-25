//! One browser's WebSocket: the full state on connect, then every change.

mod rounds;

use std::collections::BTreeMap;
use std::net::TcpStream;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use fold3::schema::Db;
use kit::ws::{Frame, Message, Offer, Outbox, Socket};

use crate::anatomy::TORSO;
use crate::rate::Rate;
use crate::schema::{
    Arena, ArenaRead, BodyId, Death, ItemId, Place, RACK_PLACES, Tissue, VoxelKey, VoxelRow,
    is_loose,
};
use crate::wire::{self, ClientMsg};
use crate::{anatomy, arms, bodies, caps, guard, paint, rack, strike, tuning};

fn error(out: &Outbox, message: &str) {
    out.text(&format!("error\n{message}"));
}

/// Milliseconds since the Unix epoch, by the wall clock.
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// A strike's momentum roll: a xorshift64 generator, seeded per session
/// from the clock and a counter of sessions, giving 850..=1150 per mille.
struct Rolls(u64);

impl Rolls {
    fn new() -> Rolls {
        static SESSIONS: AtomicU64 = AtomicU64::new(0);
        let n = SESSIONS.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos() as u64);
        // never zero: xorshift stays at zero once there
        Rolls((nanos ^ n.wrapping_mul(0x9E37_79B9_7F4A_7C15)) | 1)
    }

    /// The next raw draw (stage 3E: a new clone's loadout is drawn from
    /// it, `respawn::random_loadout`).
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    fn next_pm(&mut self) -> i32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        850 + (x % 301) as i32
    }
}

/// The `pieces` frame for every loose body, as committed in `r`.
pub(crate) fn pieces_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.pieces.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::pieces(&rows))
}

/// The `wounds` frame for every wound, as committed in `r`.
pub(crate) fn wounds_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.wounds.iter().collect::<fold3::Result<Vec<_>>>()?;
    // (the bow, slice 3: the wounds an arrow is lodged in)
    let mut plugged = std::collections::BTreeSet::new();
    // Fold3 iterates in (body, sequence) order, so each contiguous
    // group already contains the rows needed to check for plugs.
    for group in rows.chunk_by(|((a, _), _), ((b, _), _)| a == b) {
        let ((body, _), _) = &group[0];
        for arrow in crate::lodged::arrows_in(r, *body)? {
            let wounds = group.iter().map(|((_, seq), wound)| (seq, wound));
            if let Some(seq) = crate::lodged::plug_in(wounds, &arrow) {
                plugged.insert((*body, seq));
            }
        }
    }
    Ok(wire::wounds_plugged(&rows, &plugged))
}

/// The `breaks` frame for every broken limb segment, as committed in `r`.
pub(crate) fn breaks_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.breaks.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::breaks(&rows))
}

/// The `holds` frame for every held item, then every stowed one (stage
/// 3D-4), as committed in `r`. A hold whose item has no row names the
/// weapon `-`.
pub(crate) fn holds_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut rows = Vec::new();
    for row in r.holds.iter() {
        let (key, item) = row?;
        let weapon = r.items.get(&item)?.map_or_else(|| "-".into(), |i| i.weapon);
        rows.push((key, item, weapon));
    }
    let mut stowed = Vec::new();
    let mut belts = Vec::new();
    let mut backs = Vec::new();
    let mut hung = Vec::new();
    let mut pouches = Vec::new();
    let mut with = Vec::new();
    let mut packed = Vec::new();
    let mut pockets = Vec::new();
    for row in r.items.iter() {
        let (item, row) = row?;
        match row.at {
            Place::Stowed { body } => stowed.push((body, item, row.weapon)),
            // (the bow, the change-over: a bow on the back)
            Place::OnBack { body } => backs.push((body, item, row.weapon)),
            // (blood, slice 2: the rolls on the belts)
            Place::Belt { body, slot } if row.weapon == crate::bandage::ROLL => belts.push((body, item, slot)),
            // (inventory, slice 1: a small thing in a pouch)
            Place::Belt { body, slot } => pouches.push((body, slot, item, row.weapon)),
            // (inventory, slice 1: what hangs on the right hip and the back)
            Place::Hung { body, spot } => hung.push((body, spot, item, row.weapon)),
            // (inventory, slice 2: a quiver with its bow)
            Place::With { item: bow } => with.push((item, bow)),
            // (inventory, slice 3: what is in each pack)
            Place::InPack { pack, n } => packed.push((pack, n, item, row.weapon)),
            // (inventory, the carried slots)
            Place::Pocket { body, n } => pockets.push((body, n, item, row.weapon)),
            _ => {}
        }
    }
    let mut frame = wire::holds_stowed_and_belts(&rows, &stowed, &belts);
    for (body, item, weapon) in backs {
        frame.push_str(&format!("{body} back {item} {weapon}\n"));
    }
    for (body, spot, item, weapon) in hung {
        frame.push_str(&format!("{body} hung {spot} {item} {weapon}\n"));
    }
    for (body, slot, item, weapon) in pouches {
        frame.push_str(&format!("{body} pouch {slot} {item} {weapon}\n"));
    }
    for (quiver, bow) in with {
        frame.push_str(&format!("0 with {quiver} {bow}\n"));
    }
    for (pack, n, item, weapon) in packed {
        frame.push_str(&format!("0 in {pack} {n} {item} {weapon}\n"));
    }
    for (body, n, item, weapon) in pockets {
        frame.push_str(&format!("{body} carry {n} {item} {weapon}\n"));
    }
    Ok(frame)
}

/// The `rack` frame: what lies on each rack place, as committed in `r`.
pub(crate) fn rack_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut places: [Option<(ItemId, String)>; RACK_PLACES as usize] =
        std::array::from_fn(|_| None);
    // (performance pass, slice 4: the rack places' items, by the `held_by`
    // view, its keys sorting as `Holder`, each place's in id order)
    use crate::schema::Holder;
    for row in r.held_by.range(Holder::Rack(0)..=Holder::Rack(u8::MAX)) {
        let (_, item, _) = row?;
        if let Some(row) = r.items.get(&item)?
            && let Place::Rack(place) = row.at
            && let Some(slot) = places.get_mut(place as usize)
        {
            *slot = Some((item, row.weapon));
        }
    }
    Ok(wire::rack(&places))
}

/// The `stance` frame for every stored stance, as committed in `r`.
fn stance_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.stance.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::stance(&rows))
}

/// The binary `paint` frame for every painted spot, as committed in `r`.
fn paint_frame(r: &ArenaRead<'_>) -> fold3::Result<Vec<u8>> {
    let body = r.paint_body.iter().collect::<fold3::Result<Vec<_>>>()?;
    let arena = r.paint_arena.iter().collect::<fold3::Result<Vec<_>>>()?;
    let faces = r.paint_place.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::paint(&body, &arena, &faces))
}

/// The arena, slice 1: the places a message reports held to what the place
/// allows (`place::hold`), as a body's speed is held: a strike's and a
/// live contact's posed bodies, a shot's, a stance. A new clone (`spawn`)
/// and `R` start the memory afresh.
fn hold_places(msg: ClientMsg, held: &mut crate::place::Held, db: &Db<Arena>) -> ClientMsg {
    let knobs = || {
        db.read(|r| -> fold3::Result<(i64, i64)> { Ok((tuning::value_in(r, "place.rise_mm")? / 1000, tuning::value_in(r, "place.rise_mm_s")? / 1000)) })
            .unwrap_or((1300, 6000))
    };
    let mut poses = |req: &mut strike::Request| {
        let (rise, per_s) = knobs();
        let now = now_ms();
        for t in &mut req.targets {
            if let strike::Placement::Posed(pose) = &mut t.at {
                pose.pos_mm = held.body(t.body, pose.pos_mm, now, rise, per_s);
            }
        }
    };
    match msg {
        ClientMsg::Strike(mut req, w) => {
            poses(&mut req);
            ClientMsg::Strike(req, w)
        }
        ClientMsg::Live(mut req, w) => {
            poses(&mut req);
            ClientMsg::Live(req, w)
        }
        ClientMsg::Flail(mut req, w, claim) => {
            poses(&mut req);
            ClientMsg::Flail(req, w, claim)
        }
        ClientMsg::Shot(arrow, mut req, w) => {
            poses(&mut req);
            ClientMsg::Shot(arrow, req, w)
        }
        ClientMsg::Stance(body, mut stance) => {
            let (rise, per_s) = knobs();
            stance.pos_mm = held.body(body, stance.pos_mm, now_ms(), rise, per_s);
            ClientMsg::Stance(body, stance)
        }
        // (the arena, slice 2: a landing's place held as any report, and
        // the top it fell from no higher than the body was last seen plus
        // the rise a report may make since)
        // (bodies, slice 1: a piece's landing is placed by its transform;
        // its drop is held by the place alone)
        ClientMsg::Fall(l) if l.at.is_some() => ClientMsg::Fall(l),
        ClientMsg::Fall(mut l) => {
            let (rise, per_s) = knobs();
            let now = now_ms();
            if let Some((was, t)) = held.seen(l.body) {
                let dt = i64::try_from(now.saturating_sub(t)).unwrap_or(i64::MAX / 2_000_000);
                let most = i64::from(was[1]) + rise + per_s.saturating_mul(dt) / 1000;
                l.top_mm = i32::try_from(i64::from(l.top_mm).min(most)).unwrap_or(l.top_mm);
            }
            l.pose.pos_mm = held.body(l.body, l.pose.pos_mm, now, rise, per_s);
            ClientMsg::Fall(l)
        }
        // (hazards, slice 3: a body by fire's place held as any report)
        ClientMsg::Heat(body, pos, flags) => {
            let (rise, per_s) = knobs();
            ClientMsg::Heat(body, held.body(body, pos, now_ms(), rise, per_s), flags)
        }
        // (hazards, slice 2: a wet body's place held as any report)
        ClientMsg::Wet(body, pos, under) => {
            let (rise, per_s) = knobs();
            ClientMsg::Wet(body, held.body(body, pos, now_ms(), rise, per_s), under)
        }
        // (hazards, slice 4: a body on a plate, or caught, held as any report)
        ClientMsg::Plate(body, pos) => {
            let (rise, per_s) = knobs();
            ClientMsg::Plate(body, held.body(body, pos, now_ms(), rise, per_s))
        }
        ClientMsg::Caught(mut c) => {
            let (rise, per_s) = knobs();
            c.pose.pos_mm = held.body(c.body, c.pose.pos_mm, now_ms(), rise, per_s);
            ClientMsg::Caught(c)
        }
        // (the arena, slice 5: a crush's body held as any report)
        ClientMsg::Crush(mut c) => {
            let (rise, per_s) = knobs();
            c.pose.pos_mm = held.body(c.body, c.pose.pos_mm, now_ms(), rise, per_s);
            ClientMsg::Crush(c)
        }
        ClientMsg::Spawn(s) => {
            held.forget(Some(bodies::CLONE));
            ClientMsg::Spawn(s)
        }
        ClientMsg::Reset => {
            held.forget(None);
            ClientMsg::Reset
        }
        other => other,
    }
}

/// Persistence: the loose bodies after connecting, as changes. A `pieces`
/// frame's lines keyed by their id (the first word).
pub(crate) type PieceLines = BTreeMap<Arc<str>, Arc<str>>;

pub(crate) fn piece_lines(frame: &str) -> PieceLines {
    frame
        .lines()
        .skip(1)
        .filter_map(|l| Some((Arc::from(l.split(' ').next()?), Arc::from(l))))
        .collect()
}

/// The `pieces~` frame between two keyed sets of `pieces` lines: each line
/// new or changed whole, then `-<id>` for each id gone; `None` when nothing
/// differs. The browser applies it to the whole it holds.
pub(crate) fn pieces_delta(last: &PieceLines, now: &PieceLines) -> Option<String> {
    let mut out = String::from("pieces~\n");
    let mut any = false;
    for (id, line) in now {
        if last.get(id) != Some(line) {
            out.push_str(line);
            out.push('\n');
            any = true;
        }
    }
    for id in last.keys() {
        if !now.contains_key(id) {
            out.push('-');
            out.push_str(id);
            out.push('\n');
            any = true;
        }
    }
    any.then_some(out)
}

/// The arena, slices 4-5: the `blocks` frame, every changed block of the
/// place (`<block> <level> <drop_mm>` lines; bare when none: `R`).
/// (Hazards, slice 2) the `water` frame now (`water::frame`).
pub(crate) fn water_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    crate::water::frame(r, now_ms())
}

/// (Hazards, slice 4) the `mech` frame now (`mech::frame`).
pub(crate) fn mech_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    crate::mech::frame(r, now_ms())
}

pub(crate) fn blocks_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let changes = r.place_changes.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(format!("blocks\n{}", crate::place::changes_lines(&changes)))
}

/// Items as matter, slice 1: the `floor` frame (each item lying loose).
#[cfg(test)]
pub(crate) fn floor_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    floor_with_armour(r).map(|(rows, _)| rows.frame(false))
}

pub(crate) struct FloorRows {
    equipment: String,
    arrows: Vec<(ItemId, Place)>,
}

impl FloorRows {
    pub(crate) fn frame(&self, ranges: bool) -> String {
        let mut frame = self.equipment.clone();
        wire::append_arrows(&mut frame, &self.arrows, ranges);
        frame
    }
}

pub(crate) fn floor_with_armour(r: &ArenaRead<'_>) -> fold3::Result<(FloorRows, std::collections::BTreeSet<ItemId>)> {
    let mut arrows = Vec::new();
    let mut rows = Vec::new();
    let mut worn = Vec::new();
    let mut hung = Vec::new();
    for row in r.items.iter() {
        let (item, i) = row?;
        match i.at {
            Place::Floor(body) => rows.push((body, item)),
            // (slice 3a-1: the armour each body wears, after the floor's)
            // (slice 3b: and the suit its piece is from, as the clone sees it)
            Place::Armour { body, piece } => {
                let suit = crate::armour::SUITS.iter().position(|s| *s == i.weapon).unwrap_or(0) as u8;
                worn.push((body, item, piece, suit));
            }
            // (the armour stand, 6d: what hangs on each stand, after the armour)
            Place::Stand { body, suit, piece } => hung.push((body, item, suit, piece)),
            _ if crate::shot::in_arrows(&i) => arrows.push((item, i.at)),
            _ => {}
        }
    }
    rows.sort_unstable();
    worn.sort_unstable();
    hung.sort_unstable();
    // (bodies, slice 5: each loose armour piece's piece, before the arrows)
    let shed = r.shed.iter().collect::<fold3::Result<Vec<_>>>()?;
    let equipment = format!("{}{}{}{}", wire::floor(&rows), wire::armour(&worn), wire::stand(&hung), wire::shed(&shed));
    Ok((FloorRows { equipment, arrows }, worn.into_iter().map(|(_, item, _, _)| item).collect()))
}

/// The armour stand (6d): each stand piece sent as made new, by item, with
/// what it was made as (its body, suit, piece and that body's shape).
/// Kept in send order and shared by pages that saw the same snapshot.
pub(crate) type FreshSent = BTreeMap<ItemId, (BodyId, u8, u8, [i32; 5])>;

/// Weapon damage, slice 7: the whetstone (`at` none) or the anvil (`at`
/// where the body was last held) on what `body` holds in `hand`, once in
/// most of its hold (`wear.hone_ms`, `wear.mend_ms`) for a body.
fn tend(
    db: &Db<Arena>,
    tended: &mut std::collections::HashMap<(BodyId, bool), u64>,
    body: BodyId,
    hand: u8,
    at: Option<Option<[i32; 3]>>,
) -> Result<(), String> {
    let mending = at.is_some();
    let key = if mending { "wear.mend_ms" } else { "wear.hone_ms" };
    let hold = u64::try_from(db.read(|r| tuning::value_in(r, key)).unwrap_or(3000).max(0)).unwrap_or(0);
    let now = now_ms();
    if tended.get(&(body, mending)).is_some_and(|&t| now.saturating_sub(t) < hold * 4 / 5) {
        return Err("slow down".into());
    }
    tended.insert((body, mending), now);
    match at {
        Some(p) => crate::hone::mend(db, body, hand, p).map(|_| ()),
        None => crate::hone::hone(db, body, hand).map(|_| ()),
    }
}

/// Weapon damage, slice 2: the `worn` text frame for item `item`, when it
/// is a weapon with a model: `worn\n<item> <json>`, the json
/// `{"end_mm": <the end of what is left, mm from its base in its own row;
/// null while its tip is there>, "parts": [<its parts as heavy as what is
/// left, in its own row>] or null while every part is whole}`; `-` for a
/// whole item (or one gone). A shield with a piece cut off it has its
/// `"outline": [[across, along], ...]` too, what is left of its plate, mm.
pub(crate) fn worn_frame(r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Option<String>> {
    use paperdoll::Json;
    let Some(row) = r.items.get(&item)? else {
        return Ok(Some(format!("worn\n{item} -")));
    };
    if crate::items::model(&row.weapon).is_none_or(|m| m.voxels.is_empty()) {
        return Ok(None);
    }
    let Some(own) = r.weapons.get(&row.weapon)? else {
        return Ok(None);
    };
    let worn = crate::items::worn_row(r, item, &row.weapon, own.clone())?;
    if worn == own {
        return Ok(Some(format!("worn\n{item} -")));
    }
    let end = if worn.zones == own.zones {
        Json::Null
    } else {
        Json::Int(worn.zones.last().map_or(0, |z| z.to_mm).into())
    };
    let parts = if worn.parts == own.parts {
        Json::Null
    } else {
        let mut list = Vec::new();
        for p in &worn.parts {
            let g = match r.item_materials.get(&p.material)? {
                Some(m) => crate::arms::part_g(p, m.density),
                None => 0,
            };
            list.push(crate::arms::part_json(p, g));
        }
        Json::Arr(list)
    };
    let mut json = vec![("end_mm".to_string(), end), ("parts".to_string(), parts)];
    if let Some(p) = worn.plate.as_ref().filter(|_| worn.plate != own.plate) {
        let at = |q: &[i32; 2]| Json::Arr(q.iter().map(|&c| Json::Int(c.into())).collect());
        json.push(("outline".to_string(), Json::Arr(p.outline.iter().map(at).collect())));
    }
    let json = Json::Obj(json);
    Ok(Some(format!("worn\n{item} {}", json.to_string())))
}

/// The armour stand (6d): every piece on a stand that has no voxels
/// stored, by item, with what it is made as (its body, suit, piece and
/// that body's shape). Only the two stands there are, of [`bodies::PLAYER`]
/// and [`bodies::CLONE`]: a match's other fighters have pieces hung to be
/// dressed from, on no stand a page draws or `don_from` takes from (56 a
/// fighter, about 290 KB each, sent to every page joining until
/// 2026-12-23).
pub(crate) fn stand_pieces_in(r: &ArenaRead<'_>, memo: &mut crate::feeds::ItemsMemo) -> fold3::Result<FreshSent> {
    let mut now = FreshSent::new();
    for row in r.items.range(crate::armour::STAND_FIRST..) {
        let (item, i) = row?;
        if let Place::Stand { body, suit, piece } = i.at
            && body <= bodies::CLONE
            && r.item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_none()
        {
            let shape = memo.stand_build(r, body)?.shape_key();
            now.insert(item, (body, suit, piece, shape));
        }
    }
    Ok(now)
}

#[cfg(test)]
pub(crate) fn stand_pieces(r: &ArenaRead<'_>) -> fold3::Result<FreshSent> {
    stand_pieces_in(r, &mut crate::feeds::ItemsMemo::default())
}

/// The armour stand (6d): add to `sends` the voxels of every piece on a
/// stand that has none stored, made new ([`crate::armour::fresh`]), where
/// `sent` does not have it as it is now (or `touched` sent it empty); and
/// an item `sent` had that is no longer such a piece, with the voxels it
/// has now (none: gone), unless `sends` has it already. (Performance pass,
/// slice 3: what is read kept in `memo`, once for every page.)
pub(crate) fn fresh_sends_in(
    r: &ArenaRead<'_>,
    sends: &mut Vec<(ItemId, Arc<Vec<crate::schema::ItemVoxel>>)>,
    sent: &mut Arc<FreshSent>,
    touched: &std::collections::BTreeSet<ItemId>,
    memo: &mut crate::feeds::ItemsMemo,
) -> fold3::Result<()> {
    let now = memo.stands(r)?;
    // An ordinary hit on worn armour leaves all fresh pieces alone.
    // Still replace an empty send for a touched stand with its fresh cells.
    if *sent == now && !touched.iter().any(|id| now.contains_key(id))
        && !sends.iter().any(|(id, _)| now.contains_key(id))
    {
        *sent = now;
        return Ok(());
    }
    let mut fresh = Vec::new();
    for (&item, &what) in now.iter() {
        if sent.get(&item) == Some(&what) && !touched.contains(&item) {
            continue;
        }
        fresh.push((item, memo.fresh(r, item, what)?));
    }
    for &item in sent.keys() {
        if !now.contains_key(&item) && !sends.iter().any(|(i, _)| *i == item) {
            sends.push((item, memo.stored_voxels(r, item)?));
        }
    }
    // (a fresh piece's voxels after any empty send of its id this round)
    sends.retain(|(i, _)| !now.contains_key(i));
    sends.extend(fresh);
    *sent = now;
    Ok(())
}

/// [`fresh_sends_in`] with a memo of its own, voxels as they are.
#[cfg(test)]
fn fresh_sends(
    r: &ArenaRead<'_>,
    sends: &mut Vec<(ItemId, Vec<crate::schema::ItemVoxel>)>,
    sent: &mut Arc<FreshSent>,
    touched: &std::collections::BTreeSet<ItemId>,
) -> fold3::Result<()> {
    let mut memo = crate::feeds::ItemsMemo::default();
    let mut shared: Vec<(ItemId, Arc<Vec<crate::schema::ItemVoxel>>)> = sends.drain(..).map(|(i, v)| (i, Arc::new(v))).collect();
    fresh_sends_in(r, &mut shared, sent, touched, &mut memo)?;
    sends.extend(shared.into_iter().map(|(i, v)| (i, v.to_vec())));
    Ok(())
}

/// The `caps` frame for every body that is not a piece or item, as
/// committed in `r`.
pub(crate) fn caps_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut lines = Vec::new();
    for body in r.bodies.iter() {
        let (body, _) = body?;
        if is_loose(body) {
            continue;
        }
        let (parts, held) = caps::read(r, body)?;
        lines.push((body, parts, held, lungs_pm(r, body)?, crate::cords::numb(r, body)?, crate::cords::cut(r, body)?));
    }
    Ok(wire::caps(&lines))
}

/// The share of `body`'s lungs still intact, per mille, as committed in
/// `r` (stage 3C): its torso's intact Lung voxels (`intact`; none when the
/// view has no row) over their spawn count (`baseline`), at most 1000;
/// 1000 when there is no spawn count. Lung is not an organ the body dies
/// of (`schema::is_organ`): this only tells the browser how much wind the
/// body can hold.
pub(crate) fn lungs_pm(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let key = (body, TORSO, Tissue::Lung);
    let base = i64::from(r.baseline.get(&key)?.unwrap_or(0));
    if base <= 0 {
        return Ok(1000);
    }
    let intact = r.intact.get(&key)?.unwrap_or(0).max(0);
    Ok((intact * 1000 / base).min(1000))
}

/// The `eyes` frame: per body with a `shut` row, the milliseconds left on
/// each eye's shut at `now_ms` (0 open, an expired deadline too).
pub(crate) fn eyes_frame_at(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<String> {
    let mut by_body: BTreeMap<BodyId, (u64, u64)> = BTreeMap::new();
    for row in r.shut.iter() {
        let ((body, eye), until) = row?;
        let left = until.saturating_sub(now_ms);
        let entry = by_body.entry(body).or_default();
        if eye == 0 {
            entry.0 = left;
        } else {
            entry.1 = left;
        }
    }
    let rows: Vec<(BodyId, u64, u64)> = by_body.into_iter().map(|(b, (l, r))| (b, l, r)).collect();
    Ok(wire::eyes(&rows))
}

/// The `eyes` frame as committed in `r`, timed by the wall clock now.
pub(crate) fn eyes_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    eyes_frame_at(r, now_ms())
}

/// The `figures` frame: the standing bodies' figures and weights.
pub(crate) fn figures_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::figures(&crate::build::frame_rows(r)?))
}

/// The `kind` frame (creatures 1a): each body's kind and form.
pub(crate) fn kind_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::kinds_looks(&crate::build::kind_rows(r)?, &crate::build::look_rows(r)?))
}

/// The `blood` frame (blood, slice 1).
pub(crate) fn blood_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::blood(&crate::blood::frame_rows(r)?))
}

/// The `pain` frame (blood, slice 3), timed by the wall clock now.
pub(crate) fn pain_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::pain(&crate::pain::frame_rows(r, now_ms())?))
}

/// The `grabs` frame (grappling, slice 1), timed by the wall clock now.
pub(crate) fn grabs_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::grabs(&crate::grapple::frame_rows(r, now_ms())?))
}

/// The `organs` frame (blood, slice 4), timed by the wall clock now.
pub(crate) fn organs_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::organs(&crate::organs::frame_rows(r, now_ms())?))
}

/// The `death` frame: every `deaths` row, in body order.
/// (The ladder, slice 5) `ladder\n<bank> <state> <rung> <note> <kills>
/// <spares>` to this page: [`crate::ladder::state`], a note ("spawned",
/// "returns" for a spared opponent back, else "-"), and (slice 6) the run's
/// kills and spares ([`crate::ladder::tally`]).
/// (Deathmatch, slice 2) Whether a line about `body` may go now: the
/// duel's two count against `shared`, as they always have; each extra
/// fighter has a `per`-a-second limit of its own for each kind of line.
/// (Deathmatch fix-ups: every line that names its body and counted against
/// the swaps' rate, the wraps, pulls, belts, packs and the rest, too; the
/// bots' host, five bodies on one connection, was told "slow down".)
/// (Deathmatch fix-ups 2: judged at `at`, when the line came in.)
fn allow(shared: &mut Rate, extra: &mut std::collections::HashMap<(&'static str, BodyId), Rate>, kind: &'static str, per: u32, body: BodyId, at: Instant) -> bool {
    if body <= bodies::CLONE {
        return shared.allow(at);
    }
    extra.entry((kind, body)).or_insert_with(|| Rate::per_second(per)).allow(at)
}

/// (Rules as data, slice 2) Body `body` was laid down or made anew at `t`
/// (ms): its rows in the motion store and its feet forgotten, and its
/// stance, where the server put it, written there.
pub fn placed_anew(db: &Db<Arena>, motion: &crate::motion::Store, falls: &crate::falls::Falls, body: BodyId, t: u64) {
    motion.forget(body);
    falls.forget(body);
    if let Ok(Some(s)) = db.read(|r| r.stance.get(&body)) {
        let mut pose = crate::pose::Pose::rest(s.pos_mm, s.yaw_mrad);
        (pose.pitch_mrad, pose.roll_mrad) = (s.pitch_mrad, s.roll_mrad);
        motion.put(body, t, &pose);
    }
}

/// (Rules as data, slice 2) The most `at` lines a body's page may send in
/// a second (it sends about 30).
pub const AT_PER_SECOND: u32 = 45;
/// (Shellshock) Things in flight meeting blocks a second, a connection.
pub const MEETS_PER_SECOND: u32 = 96;

/// The most lines read from a page and not yet acted on; past it the
/// reader waits, and the page's socket with it.
const LINES_WAITING: usize = 4096;

/// (Deathmatch fix-ups 2) `sock`'s messages, read on a thread of their own
/// and each stamped with when it came in, so a line that waited while
/// the connection's thread was busy (a long write elsewhere holding the
/// store) is judged by its limits as of when it came, not in a heap with
/// the lines that queued behind it. The reader keeps reading while the
/// lines are acted on, up to [`LINES_WAITING`].
fn read_apart(mut sock: Socket) -> std::sync::mpsc::Receiver<(Instant, Message)> {
    let (tx, rx) = std::sync::mpsc::sync_channel(LINES_WAITING);
    std::thread::spawn(move || {
        while let Some(m) = sock.recv() {
            if tx.send((Instant::now(), m)).is_err() {
                break;
            }
        }
    });
    rx
}

fn send_ladder(db: &Db<Arena>, out: &Outbox, note: &str) {
    if let Ok((bank, state, rung, (kills, spares))) = db.read(|r| -> fold3::Result<_> {
        Ok((crate::ladder::bank(r)?, crate::ladder::state(r)?, crate::ladder::rung(r)?, crate::ladder::tally(r)?))
    }) {
        out.text(&format!("ladder\n{bank} {state} {rung} {note} {kills} {spares}"));
    }
}

pub(crate) fn death_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows: Vec<(BodyId, Death)> = r.deaths.iter().collect::<fold3::Result<_>>()?;
    Ok(wire::death(&rows))
}

/// Serve one WebSocket until it closes. Blocks the calling thread.
pub fn run(db: Arc<Db<Arena>>, stream: TcpStream, offer: &Offer) {
    run_in(db, stream, offer, false, false, None);
}

/// (Deathmatch, slice 3) A page of the match, `who` (which joined): the
/// duel's session on the match's store, in its place, playing its own
/// body only (`dm::acting`), the duel-only lines refused, its body's
/// reports kept and checked, blows checked against where their targets
/// were (`dm::Match::check_blow`).
/// (Slice 4) `key`: the bots' helper's socket, which plays every bot body.
/// (Bots over both cores) `key` comes with the helper's `part`.
pub fn run_dm(m: Arc<crate::dm::Match>, who: &str, key: Option<(&str, u8)>, stream: TcpStream, offer: &Offer, packed: bool) {
    run_dm_with_quivers(m, who, key, stream, offer, packed, false);
}

pub(crate) fn run_dm_with_quivers(
    m: Arc<crate::dm::Match>, who: &str, key: Option<(&str, u8)>, stream: TcpStream,
    offer: &Offer, packed: bool, quivers: bool,
) {
    let _here = m.here();
    run_in(m.db().clone(), stream, offer, packed, quivers, Some((m, who.to_string(), key.map(|(k, p)| (k.to_string(), p)))));
}

fn run_in(db: Arc<Db<Arena>>, stream: TcpStream, offer: &Offer, packed: bool, quivers: bool, dm: Option<(Arc<crate::dm::Match>, String, Option<(String, u8)>)>) {
    let Ok(sock) = Socket::accept(stream, offer) else {
        return;
    };
    let out = sock.outbox();
    // (deathmatch, slice 3) the page's seat: its body, held until the
    // socket closes
    let seat = match dm {
        Some((m, who, key)) => match key.map_or_else(|| m.attach(&who, out.clone()), |(k, part)| m.attach_host(&k, part, out.clone())) {
            Some(seat) => Some(seat),
            None => {
                eprintln!("dm: a socket for {who} that has not joined");
                error(&out, "dm: join the match first (/dm/join)");
                out.send(&Frame::Close(Some(1008)));
                return;
            }
        },
        None => None,
    };

    // a browser that has just loaded holds no guard: every guard goes down
    // (deathmatch, slice 3: in the match, its own)
    let lowered = match &seat {
        Some(seat) if seat.host => Ok(()),
        Some(seat) => guard::set(&db, seat.body, false, now_ms()).map_err(|e| e.to_string()),
        None => guard::lower_all(&db).map_err(|e| e.to_string()),
    };
    if let Err(e) = lowered {
        error(&out, &format!("could not lower the guards: {e}"));
    }
    // (the bow, ranged slice 1: nor flies any arrow: each lies where it was
    // loosed)
    // (faster networking: in the match, only its own body's; another
    // page's rounds still in the air are its page's to land)
    let landed = match &seat {
        None => crate::shot::land_flying(&db, None),
        Some(seat) if seat.host => Ok(()),
        Some(seat) => crate::shot::land_flying(&db, Some(seat.body)),
    };
    if let Err(e) = landed {
        error(&out, &format!("could not land the arrows: {e}"));
    }

    // (performance pass, slice 3) the page joins its store's feeds before
    // its snapshot is read: each sends it, once started below, what is
    // built from a commit newer than the snapshot, as its own
    // subscriptions did
    let items_want = Arc::new(AtomicBool::new(false));
    let items_all = Arc::new(AtomicBool::new(false));
    // (rules as data, slice 1) the store's motion store: every pose this
    // page's bodies are taken at, after it is taken (`motion`)
    let motion = crate::motion::of(&db);
    // (rules as data, slice 2) the store's falls: each pose taken is seen
    // for its feet, and a landing judged (`falls::moved`)
    let falls = crate::falls::of(&db);
    let feeds = match crate::feeds::join(&db, &out, items_want.clone(), items_all.clone()) {
        Ok(c) => c,
        Err(e) => return error(&out, &format!("could not read the arena: {e}")),
    };
    if packed { feeds.enable_packed_voxels(); }
    if quivers { feeds.enable_quiver_ranges(); }
    let setup = {
        let snap = db.snapshot();
        let since = snap.epoch();
        let r = db.at(&snap);
        let r = &r;
        (|| -> fold3::Result<_> {
            let mut by_body: BTreeMap<BodyId, Vec<(VoxelKey, VoxelRow)>> = BTreeMap::new();
            for body in r.bodies.iter() {
                by_body.insert(body?.0, Vec::new());
            }
            for voxel in r.voxels.iter() {
                let (key, row) = voxel?;
                by_body.entry(key.body).or_default().push((key, row));
            }
            Ok((
                since,
                tuning::effective_in(r)?,
                arms::arms_json(r)?.to_string(),
                by_body,
                pieces_frame(r)?,
                wounds_frame(r)?,
                breaks_frame(r)?,
                paint_frame(r)?,
                holds_frame(r)?,
                rack_frame(r)?,
                stance_frame(r)?,
                caps_frame(r)?,
                eyes_frame(r)?,
                death_frame(r)?,
                figures_frame(r)?,
                blood_frame(r)?,
                pain_frame(r)?,
                organs_frame(r)?,
                water_frame(r)?,
                crate::water::float_frame(r)?,
                kind_frame(r)?,
            ))
        })()
    };
    let (
        since,
        knobs,
        arms_json,
        by_body,
        pieces_now,
        wounds_now,
        breaks_now,
        paint_now,
        holds_now,
        rack_now,
        stance_now,
        caps_now,
        eyes_now,
        death_now,
        figures_now,
        blood_now,
        pain_now,
        organs_now,
        water_now,
        float_now,
        kind_now,
    ) = match setup {
        Ok(s) => s,
        Err(e) => return error(&out, &format!("could not read the arena: {e}")),
    };

    out.text(&wire::scale(crate::voxels::VOXEL_MM));
    // (the arena, slice 1) the place's plan and what a fight has changed of
    // it: before anything that stands or lies in it
    let changes = db.read(|r| r.place_changes.iter().collect::<fold3::Result<Vec<_>>>()).unwrap_or_default();
    out.text(&crate::place::frame(&changes));
    let blocks_now = format!("blocks\n{}", crate::place::changes_lines(&changes));
    out.text(&format!("anatomy\n{}", anatomy::anatomy_json().to_string()));
    out.text(&wire::tuning(&knobs));
    out.text(&wire::arms(&arms_json));
    for (body, voxels) in &by_body {
        let bytes = wire::snapshot(*body, voxels);
        out.send(&Frame::Binary(if packed { wire::columnar(bytes) } else { bytes }));
    }
    drop(by_body);
    // always sent, even bare: it ends the snapshots
    out.text(&pieces_now);
    out.text(&wounds_now);
    out.text(&breaks_now);
    // paint is sent once, here, and not forwarded during play: the
    // browser that painted it already shows it
    out.send(&Frame::Binary(paint_now));
    out.text(&holds_now);
    out.text(&rack_now);
    // sent once, here: only the browser that moves the clone sends it, and
    // it already knows
    out.text(&stance_now);
    out.text(&caps_now);
    // how long each shut eye stays shut, counted down by the browser from
    // receipt; sent again whenever `shut` changes
    out.text(&eyes_now);
    // the blow that killed each dead body; sent again whenever it changes
    out.text(&death_now);
    // (creatures 1a) each body's kind and form; sent again whenever it
    // changes
    out.text(&kind_now);
    // each body's blood left (blood, slice 1); sent again whenever it moves
    out.text(&blood_now);
    // each body's pain (slice 3); sent again whenever it changes
    out.text(&pain_now);
    // (slice 4) retching and breath; sent again whenever they change
    out.text(&organs_now);
    // (hazards, slice 2) the water's levels and each body's density; each
    // sent again whenever it changes
    out.text(&water_now);
    out.text(&float_now);
    // (hazards, slice 3) what burns, smokes, is lit or hot; sent again by
    // the fire's thread whenever it differs
    let fire_now = db.read(|r| crate::fire::frame(r, now_ms())).unwrap_or_else(|_| "fire\n".to_string());
    out.text(&fire_now);
    // (hazards, slice 4) the mechanisms' motions; sent again whenever one
    // changes (the page moves them on between)
    let mech_now = db.read(mech_frame).unwrap_or_else(|_| "mech\n".to_string());
    out.text(&mech_now);
    // each standing body's figures and weight (stats and builds), only
    // when one is not the default body (the browser takes no frame for
    // all default); sent again whenever they change (a respawn, `R`)
    if !crate::build::frame_rows_all_default(&figures_now) {
        out.text(&figures_now);
    }

    // (performance pass, slice 3) every change from here on comes from the
    // store's feeds (`feeds`): each built once for every page on the
    // store, and sent to this one where it differs from what this one was
    // last sent (at first, what was sent above)
    use crate::feeds::Text;
    feeds.start_voxels(since);
    // (persistence: the pieces as changes only, so a floor kept full of
    // items and debris costs a commit only its own lines)
    feeds.start_pieces(since, &pieces_now);
    feeds.start_text(Text::Holds, since, holds_now);
    feeds.start_text(Text::Rack, since, rack_now);
    // (the arena, slices 4-5: every change to the place, whole)
    feeds.start_text(Text::Blocks, since, blocks_now);
    // (hazards, slice 2: the levels when the sluice moves; the densities
    // when what a body holds or is made of changes)
    feeds.start_text(Text::Water, since, water_now);
    // (hazards, slice 3) the fire: ticked by the server a step at a time
    // (`fire::tick`, from its clock), its frame sent when it differs
    feeds.start_fire(&out, fire_now);
    // (rules as data, slice 4) the warmth: judged by the server, the
    // `warmth` frame sent as it changes
    feeds.start_warmth(&out);
    // (weather, slice 1) the grid: stepped by the server from its clock
    // (`grid::tick`); this page is sent the whole grid first and again
    // when it is loaded anew (`R`) or the page asks (`grid-sync`), then the
    // changes made (`gridc`), the clock each second (`gridt`) and the sums
    // (`gridh`)
    let grid_sync = Arc::new(AtomicBool::new(true));
    feeds.start_grid(&out, grid_sync.clone());
    feeds.start_text(Text::Float, since, float_now);
    // (weather, slice 9) the run's weather and hour; sent again whenever
    // the run's row changes (a draw, a bout, the test aid)
    {
        let snap = db.snapshot();
        match crate::weather::frame(&db.at(&snap)) {
            Ok(now) => {
                out.text(&now);
                feeds.start_text(Text::Weather, snap.epoch(), now);
            }
            Err(e) => error(&out, &format!("could not read the run's weather: {e}")),
        }
    }
    // (grappling, slice 1) the holds that stand; sent again whenever they change
    {
        let snap = db.snapshot();
        match grabs_frame(&db.at(&snap)) {
            Ok(now) => {
                out.text(&now);
                feeds.start_text(Text::Grabs, snap.epoch(), now);
            }
            Err(e) => error(&out, &format!("could not read the holds: {e}")),
        }
    }
    feeds.start_text(Text::Mech, since, mech_now);
    feeds.start_text(Text::Breaks, since, breaks_now);
    feeds.start_text(Text::Eyes, since, eyes_now);
    feeds.start_text(Text::Deaths, since, death_now);
    feeds.start_text(Text::Figures, since, figures_now);
    feeds.start_text(Text::Kind, since, kind_now);
    feeds.start_text(Text::Blood, since, blood_now);
    feeds.start_text(Text::Organs, since, organs_now);
    feeds.start_text(Text::Pain, since, pain_now);
    feeds.start_text(Text::Wounds, since, wounds_now);
    // the knobs, sent whole at every commit to `tuning`
    feeds.start_text(Text::Tuning, since, wire::tuning(&knobs));
    // The caps frame carries `part_works`, `caps` and the lung share (from
    // `intact`) for every body that is not loose (`schema::is_loose`, by
    // id, so a body never turns loose), sent when it differs.
    feeds.start_text(Text::Caps, since, caps_now);
    // (items as matter: sent once this browser asks, `items`)
    feeds.start_items(since);

    let mut rolls = Rolls::new();
    let mut paint_rate = Rate::per_second(paint::MAX_PER_SECOND);
    // (slice 2) each body its own: the player's posture changes are said
    // too, and must not crowd out the clone's
    let mut stance_rate = Rate::per_second(bodies::STANCES_PER_SECOND);
    let mut player_stance_rate = Rate::per_second(bodies::STANCES_PER_SECOND);
    let mut fall_rate = Rate::per_second(crate::fall::PER_SECOND);
    // (rules as data, slice 2) the duel page's `at` lines, the player's and
    // the clone's each their own (extras' in `extra_rates`)
    let mut player_at_rate = Rate::per_second(AT_PER_SECOND);
    let mut at_rate = Rate::per_second(AT_PER_SECOND);
    let mut swap_rate = Rate::per_second(rack::SWAPS_PER_SECOND);
    // (grappling, slice 1) when each body last pulled against a hold, and the pulls' seed
    let mut pulled: std::collections::HashMap<BodyId, u64> = std::collections::HashMap::new();
    let mut pull_seed: u64 = now_ms();
    // (weapon damage, slice 7) when each body last honed or mended
    let mut tended: std::collections::HashMap<(BodyId, bool), u64> = std::collections::HashMap::new();
    let mut grip_rate = Rate::per_second(rack::GRIPS_PER_SECOND);
    let mut stone_rate = Rate::per_second(crate::stone::PER_SECOND);
    // (Shellshock: rounds meeting the room have their own count, a shotgun's
    // eight pellets and a bots' host's many guns heaped on the stones')
    let mut meets_rate = Rate::per_second(MEETS_PER_SECOND);
    // (fix 8, 2026-12-09: a swing's blow on the place has its own limit, so
    // a weapon leaned on a wall, which meets it every frame, never uses up
    // the blows' lines)
    let mut blow_rate = Rate::per_second(crate::stone::PER_SECOND);
    let mut eye_rate = Rate::per_second(bodies::EYES_PER_SECOND);
    let mut guard_rate = Rate::per_second(guard::PER_SECOND);
    let mut spawn_rate = Rate::per_second(crate::respawn::PER_SECOND);
    // (deathmatch, slice 2: the extra fighters' lines)
    let mut fighter_rate = Rate::per_second(crate::fighters::PER_SECOND);
    let mut town_rate = Rate::per_second(crate::fighters::TOWN_PER_SECOND);
    let mut off_rate = Rate::per_second(crate::fighters::OFF_PER_SECOND);
    // (and each extra fighter's own limits, so the duel's two keep theirs: `allow`)
    let mut extra_rates: std::collections::HashMap<(&'static str, BodyId), Rate> = std::collections::HashMap::new();
    // (stats and builds, slice 3: a browser reports each body's effort
    // every couple of seconds; a few a second at most)
    let mut grow_rate = Rate::per_second(4);
    // (blood, slice 1: the browser pulses about four times a second)
    let mut pulse_rate = Rate::per_second(8);
    // (weather, slice 6: the page warms both bodies about twice a second)
    let mut warm_rate = Rate::per_second(6);
    // (the arena, slice 1) where this connection last put each body: the
    // places it reports are held to what the place allows
    let mut held = crate::place::Held::default();
    // (the arena, slice 5) each (fall, body) a `crush` has struck already
    let mut crushed: std::collections::HashSet<(u64, BodyId)> = std::collections::HashSet::new();
    // (hazards, slice 2) the weight this connection has seen on the ice
    let mut ice_load = crate::water::Load::default();
    let mut fire_seen = crate::fire::Seen::default();
    let mut heat_rate = Rate::per_second(crate::fire::PER_SECOND);
    let mut pour_rate = Rate::per_second(crate::grid::PER_SECOND);
    // (weather, slice 3) feet, bodies and blows in the snow: both bodies' steps
    let mut snow_rate = Rate::per_second(crate::grid::SNOW_PER_SECOND);
    let mut stain_rate = Rate::per_second(crate::grid::STAIN_PER_SECOND); // (weather fix-ups: blood on snow)
    let mut wet_rate = Rate::per_second(crate::water::PER_SECOND);
    // (hazards, slice 4) E at things, plates, and bodies caught; when each
    // (mechanism, body) was last struck, and each fall that struck a body
    let mut mech_rate = Rate::per_second(crate::mech::PER_SECOND);
    let mut caught_at: std::collections::HashMap<(u16, BodyId), u64> = std::collections::HashMap::new();
    let mut fell_on: std::collections::HashSet<(u16, u64, BodyId)> = std::collections::HashSet::new();
    // (the readout and bodies, slice 2) each body's posture as this page
    // last said it: what it may do by it (`down::Postures::gate`)
    let mut postures = crate::down::Postures::default();
    // (solid bodies, slice 4) each body's feet as this page last said them
    // (`poise`), for its balance; in the match, the match keeps them
    let mut poises: std::collections::HashMap<BodyId, crate::push::Poise> = std::collections::HashMap::new();
    // (deathmatch, slice 3) the roster, to this page as it opens
    // (slice 5: and the scoreboard, and the last deaths' lines)
    if let Some(seat) = &seat {
        out.text(&seat.m.roster());
        for text in seat.m.greet() {
            out.text(&text);
        }
    }
    // (deathmatch fix-ups 2: each line with when it came in, `came`; its
    // limits and the match's checks judge it then)
    // Compare complete frame arrivals within this connection on the
    // monotonic clock, separately from the game's millisecond timestamps.
    let trace_origin = (crate::benchstat::on()
        && std::env::var("CLASH_TRACE_ROUNDS").is_ok_and(|s| s == "1"))
        .then(Instant::now);
    let lines = read_apart(sock);
    // (faster networking: in the match, a backlog's stale poses dropped)
    let host = seat.as_ref().map(|s| s.host);
    let turns = seat.as_ref().is_some_and(|s| s.m.guns());
    type DuelBalance<'a> = (&'a std::collections::HashMap<BodyId, crate::push::Poise>, &'a crate::down::Postures);
    let send_shove = |s: &strike::Struck, duel: Option<DuelBalance<'_>>| {
        if s.shoves.is_empty() {
            return;
        }
        // (rules as data, slice 2: a shove sends a body off its feet)
        for (b, _) in &s.shoves {
            falls.shoved(*b, now_ms());
        }
        let poise_of = |b: BodyId| match &seat {
            Some(seat) => seat.m.poise(b),
            None => duel.and_then(|(poises, _)| poises.get(&b)).copied().unwrap_or_default(),
        };
        let rows: Vec<(BodyId, [i32; 2], bool)> = db
            .read(|r| {
                let k = crate::push::Balance::read(r)?;
                s.shoves
                    .iter()
                    .map(|(b, v)| {
                        let up = seat.is_some() || duel.is_some_and(|(_, postures)| postures.get(*b) < crate::down::LIMP);
                        let bal = crate::push::balance_of(r, *b, poise_of(*b), &k)?;
                        Ok((*b, *v, up && crate::push::knocks(*v, bal)))
                    })
                    .collect::<fold3::Result<Vec<_>>>()
            })
            .unwrap_or_else(|_| s.shoves.iter().map(|(b, v)| (*b, *v, false)).collect());
        match &seat {
            Some(seat) => {
                for (body, v, down) in &rows {
                    seat.m.shove(*body, *v, *down, now_ms());
                }
            }
            None => {
                out.text(&wire::shoves(&rows));
            }
        }
    };
    let mut dispatch = |(came, msg): rounds::Line| -> Option<rounds::Chain> {
        let Message::Text(line) = msg else { return None };
        let at_ms = now_ms().saturating_sub(u64::try_from(came.elapsed().as_millis()).unwrap_or(0));
        // (deathmatch, slice 3) its body's pose, and its round trip
        if let Some(seat) = &seat {
            // (a page gone on in its new body: heard from here)
            if let Some(life) = line.strip_prefix("dm-anew ") {
                if let Ok(life) = life.trim().parse::<u64>() {
                    seat.m.anew_heard(seat.body, seat.conn, life);
                }
                return None;
            }
            // (slice 5: a page whose body was made anew is loading again)
            if seat.m.stale(seat.body, seat.conn) {
                return None;
            }
            if line == "arrows~" {
                feeds.enable_ammo_deltas();
                return None;
            }
            if let Some(rest) = line.strip_prefix("dm-at ") {
                let ints: Result<Vec<i64>, _> = rest.split_whitespace().map(str::parse::<i64>).collect();
                // (slice 4: the bots' helper names the body first)
                let (body, ints) = match ints {
                    Ok(v) if seat.host && !v.is_empty() => (BodyId::try_from(v[0]).unwrap_or(0), Ok(v[1..].to_vec())),
                    other => (seat.body, other),
                };
                if !seat.plays(body) {
                    return None;
                }
                match ints.map_err(|_| "a dm-at line is a pose's integers".to_string()).and_then(|v| crate::pose::parse_pose(&v)) {
                    Ok(pose) => {
                        let kept = seat.m.report(body, pose, at_ms);
                        if kept.is_ok() {
                            crate::benchstat::moved(body, came);
                            // (slice 2: its feet seen, a landing struck)
                            if let Err(e) = crate::falls::moved(&db, &motion, &falls, body, at_ms, &pose) {
                                eprintln!("dm: body {body}'s fall: {e}");
                            }
                        }
                        if let Err(back) = kept {
                            // (slice 2: where the server holds it, in the
                            // motion store)
                            motion.put(body, at_ms, &crate::pose::Pose { pos_mm: back, ..pose });
                            if seat.host {
                                out.text(&format!("dm-back\n{} {} {} {body}", back[0], back[1], back[2]));
                            } else {
                                out.text(&format!("dm-back\n{} {} {}", back[0], back[1], back[2]));
                            }
                        }
                    }
                    Err(e) => error(&out, &format!("dm-at: {e}")),
                }
                crate::benchstat::handled(came.elapsed());
                return None;
            }
            if let Some(rest) = line.strip_prefix("dm-pong ") {
                if let Ok(t) = rest.trim().parse::<u64>() {
                    seat.m.pong(seat.body, t, at_ms);
                }
                return None;
            }
        }
        // (rules as data, slice 2) the duel page's bodies' poses, `at <body>
        // <pose>`, about 30 a second each: held as any report, seen for
        // their feet, a landing struck (`falls::moved`)
        if seat.is_none()
            && let Some(rest) = line.strip_prefix("at ")
        {
            let ints: Result<Vec<i64>, _> = rest.split_whitespace().map(str::parse::<i64>).collect();
            let r = match ints {
                Ok(v) if !v.is_empty() => {
                    let body = BodyId::try_from(v[0]).unwrap_or(0);
                    let rate = match body {
                        bodies::PLAYER => &mut player_at_rate,
                        bodies::CLONE => &mut at_rate,
                        _ => extra_rates.entry(("at", body)).or_insert_with(|| Rate::per_second(AT_PER_SECOND)),
                    };
                    if !rate.allow(came) {
                        Err("slow down".to_string())
                    } else {
                        crate::pose::parse_pose(&v[1..]).and_then(|mut pose| {
                            let (rise, per_s) = db
                                .read(|r| -> fold3::Result<(i64, i64)> { Ok((tuning::value_in(r, "place.rise_mm")? / 1000, tuning::value_in(r, "place.rise_mm_s")? / 1000)) })
                                .unwrap_or((1300, 6000));
                            pose.pos_mm = held.body(body, pose.pos_mm, at_ms, rise, per_s);
                            crate::falls::moved(&db, &motion, &falls, body, at_ms, &pose)
                        })
                    }
                }
                _ => Err("an at line is `at <body> <pose>`".to_string()),
            };
            if let Err(e) = r {
                error(&out, &format!("at: {e}"));
            }
            return None;
        }
        // (slice 2, `fall.check`) the page's own judgment of a fall, the old
        // `fall` line's words: judged without a write, beside the server's
        if let Some(rest) = line.strip_prefix("fallcheck ") {
            if let Ok(ClientMsg::Fall(mut l)) = wire::parse(&format!("fall {rest}"))
                && l.at.is_none()
                && seat.as_ref().is_none_or(|s| s.plays(l.body))
            {
                let (rise, per_s) = db
                    .read(|r| -> fold3::Result<(i64, i64)> { Ok((tuning::value_in(r, "place.rise_mm")? / 1000, tuning::value_in(r, "place.rise_mm_s")? / 1000)) })
                    .unwrap_or((1300, 6000));
                // (its place held as the line's was; not kept, the at lines keep it)
                let mut h = crate::place::Held::default();
                if let Some((p, t)) = held.seen(l.body) {
                    h.body(l.body, p, t, rise, per_s);
                }
                l.pose.pos_mm = h.body(l.body, l.pose.pos_mm, at_ms, rise, per_s);
                crate::falls::page_check(&db, &falls, *l, at_ms);
            }
            return None;
        }
        // a strike's, a rest's, a paint's, a stance's, a swap's, a put's, a
        // grip's, an eye's or a guard's refusal is labelled, so the client
        // can tell it apart as the answer to what it sent
        let label = match line.split_whitespace().next() {
            Some(
                word @ ("strike" | "live" | "fstrike" | "flive" | "rest" | "paint" | "stance" | "swap" | "put" | "stow"
                | "draw" | "grip" | "pass" | "eye" | "guard" | "spawn" | "fighter" | "town" | "fighter-off" | "corpse" | "choose" | "figures" | "look" | "pulse" | "wrap"
                | "wrap-done" | "wrap-stop" | "pick" | "obsidian" | "lab" | "forge" | "stone" | "suit" | "kit" | "don"
                | "nock" | "letdown" | "loose" | "shot" | "land" | "fetch" | "pull" | "pull-done" | "fire" | "reload"
                | "pull-stop" | "pull-from" | "give-in" | "prime" | "lob" | "cook-off" | "windup" | "throw" | "fall" | "meets" | "crush" | "wet"
                | "heat" | "light" | "kindle" | "use" | "plate" | "caught" | "strip" | "strip-done"
                | "strip-stop" | "wear" | "wear-done" | "wear-stop" | "belt" | "unbelt" | "hang" | "unhang" | "hone" | "mend" | "gear" | "pack" | "unpack" | "pocket" | "unpocket" | "stash" | "buy" | "board" | "deliver" | "open" | "shut" | "spend" | "yield" | "spared" | "grab" | "letgo" | "struggle" | "wrestle" | "latch" | "unlatch"),
            ) => Some(word),
            _ => None,
        };
        // (deathmatch, slice 3) in the match: the duel's own lines refused,
        // a line for any body but its own refused, a blow whose target was
        // nowhere near refused (before the place holds what it names), the
        // warmth told for its own body only
        let parsed = match (&seat, wire::parse(&line)) {
            (Some(seat), Ok(m)) => {
                if crate::dm::duel_only(&m) {
                    Err("not in the deathmatch".to_string())
                } else if let Some(b) = crate::dm::acting(&m).filter(|b| !seat.plays(*b)) {
                    Err(format!("body {b} is not yours"))
                } else {
                    match &m {
                        ClientMsg::Strike(req, _) | ClientMsg::Live(req, _) | ClientMsg::Flail(req, _, _) | ClientMsg::Shot(_, req, _) => {
                            let start = std::time::Instant::now();
                            let checked = seat.m.check_blow(req.attacker, req, at_ms);
                            crate::benchstat::blow(start.elapsed());
                            if matches!(m, ClientMsg::Shot(..)) {
                                crate::benchstat::shot_checked(start.saturating_duration_since(came), start.elapsed());
                            } else {
                                crate::benchstat::blow_checked(start.saturating_duration_since(came), start.elapsed());
                            }
                            checked.map(|()| m)
                        }
                        ClientMsg::Warm(hour, facts) => Ok(ClientMsg::Warm(*hour, facts.iter().filter(|(b, _)| seat.plays(*b)).cloned().collect())),
                        _ => Ok(m),
                    }
                }
            }
            (_, parsed) => parsed,
        };
        let parsed = parsed.map(|m| hold_places(m, &mut held, &db));
        let parsed = parsed.and_then(|m| match postures.gate(&m) {
            Some(why) => Err(why),
            None => Ok(m),
        });
        // (solid bodies, slice 2) a blow's shoves: to this page in the
        // duel (it moves every body it drives), in the match to the page
        // that owns each body pushed (the match keeps it for the move check)
        // (slice 4: each with whether it was past the body's balance, by
        // its legs, mass and muscle and its page's poise: knocked down)
        // (blades turned by armour, shown) where armour turned a blow's edge
        // or point: to this page and, in the deathmatch, to every other
        let glance = |attacker: BodyId, s: &strike::Struck| {
            if let Some(line) = wire::glanced(attacker, s) {
                out.text(&line);
                if let Some(seat) = &seat {
                    seat.m.glanced(seat.conn, &line);
                }
            }
        };
        let shove = |s: &strike::Struck| send_shove(s, Some((&poises, &postures)));
        // (rules as data, slice 2) the bodies this line lays down or makes
        // anew: their poses and feet forgotten, and where the server put
        // them written to the motion store
        let anew: Vec<BodyId> = match &parsed {
            Ok(ClientMsg::Reset) => vec![bodies::PLAYER, bodies::CLONE],
            Ok(ClientMsg::Spawn(_)) => vec![bodies::CLONE],
            Ok(ClientMsg::FighterOff(b) | ClientMsg::Corpse(b, _)) => vec![*b],
            _ => Vec::new(),
        };
        let mut trigger = None;
        let result = match parsed {
            // (stats and builds, slice 2: the choice of a body and the `
            // menu's figures; each answered only to this page)
            Ok(ClientMsg::Life) => db
                .read(crate::build::life_in_progress)
                .map(|on| {
                    out.text(&format!("life {}", u8::from(on)));
                })
                .map_err(|e| e.to_string()),
            // (bodies, slice 4: the after-fight report, to this page)
            Ok(ClientMsg::Report) => crate::harms::read_report(&db, now_ms()).map(|text| {
                out.text(&text);
            }),
            // (items as matter, slice 2b: a weapon met stone)
            // (the arena, slice 4: the block it met, held to where this
            // connection last held the body)
            Ok(ClientMsg::Stone(m)) => {
                let rate = if m.attack.is_some() { &mut blow_rate } else { &mut stone_rate };
                if allow(rate, &mut extra_rates, if m.attack.is_some() { "blow" } else { "stone" }, crate::stone::PER_SECOND, m.body, came) {
                    let at = held.seen(m.body).map(|(p, _)| p);
                    crate::stone::meet(&db, &m, at, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            // (the arena, slice 4: a thing in flight met a block; counted
            // with the stone lines)
            Ok(ClientMsg::Meets(item, block, surface, variant)) => {
                if meets_rate.allow(came) {
                    crate::matter::thing_meets(&db, item, block, surface, &variant, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            // (the arena, slice 5: a falling piece landed on a body; once a
            // body for a fall, counted with the falls; no reply, the
            // frames show what it did)
            Ok(ClientMsg::Crush(c)) => {
                let key = db.read(|r| r.place_changes.get(&c.block)).ok().flatten().map(|s| (s.since_ms, c.body));
                if key.is_some_and(|k| crushed.contains(&k)) {
                    Err(format!("body {} was struck by that piece already", c.body))
                } else if fall_rate.allow(came) {
                    let r = crate::matter::crush(&db, &c, now_ms()).map(|_| ());
                    if r.is_ok()
                        && let Some(k) = key
                    {
                        crushed.insert(k);
                    }
                    r
                } else {
                    Err("slow down".into())
                }
            }
            // (items as matter, slice 3a-1: a suit for either body, from the
            // chooser or the ` menu)
            Ok(ClientMsg::Suit(body, suit)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::armour::choose(&db, body, suit)
                } else {
                    Err("slow down".into())
                }
            }
            // (the armour stand, 6d: a take at a body's own stand; counted
            // with the swaps)
            Ok(ClientMsg::Don(body, suit, piece)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::armour::don(&db, body, suit, piece)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::DonAt(body, suit, piece, from)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::armour::don_from(&db, body, from, suit, piece, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // (items as matter, slice 2b: the ` menu's obsidian blade)
            Ok(ClientMsg::Obsidian(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::items::give(&db, body, hand, "obsidian", now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // (the weapon lab, slice 1: the ` menu's lab weapons)
            Ok(ClientMsg::Lab(weapon, body, hand)) => {
                if !crate::lab::is_lab(&weapon) {
                    Err(format!("there is no lab weapon {weapon:?}"))
                } else if swap_rate.allow(came) {
                    // (slice 2: a design saved from the lab is put in this
                    // arena as it is now, and the page told its rows)
                    crate::lab::seed_one(&db, &weapon)
                        .and_then(|()| crate::items::give(&db, body, hand, &weapon, now_ms()))
                        .inspect(|()| {
                            if let Ok(j) = db.read(|r| arms::arms_json(r)) {
                                out.text(&wire::arms(&j.to_string()));
                            }
                        })
                } else {
                    Err("slow down".into())
                }
            }
            // (the weapon metals: the ` menu's, and the smith's)
            Ok(ClientMsg::Forge(metal, body)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::forge::reforge(&db, body, &metal).inspect(|()| {
                        if let Ok(j) = db.read(|r| arms::arms_json(r)) {
                            out.text(&wire::arms(&j.to_string()));
                        }
                    })
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Items) => {
                items_all.store(true, Ordering::Release);
                items_want.store(true, Ordering::Release);
                Ok(())
            }
            Ok(ClientMsg::Lineup) => {
                out.text(&wire::lineup_names());
                // (the new-game screens: and the starting kits' names)
                out.text(&crate::kits::names());
                // (the bodies first: the town's people are made of them)
                for (i, (_, b)) in wire::lineup_builds().iter().enumerate() {
                    out.send(&Frame::Binary(wire::lineup(i as u32, &crate::voxels::fills_for(b))));
                }
                // (slice 3: and how each kit looks on the bodies offered,
                // the slight ones)
                for (i, (name, b)) in wire::lineup_builds().iter().enumerate() {
                    if *name != "slight" {
                        continue;
                    }
                    for k in 0..crate::kits::KITS.len() as u8 {
                        out.send(&Frame::Binary(wire::kit_look(i as u32, k, &crate::kits::look(b, k))));
                    }
                }
                Ok(())
            }
            Ok(ClientMsg::Choose(name, form)) => crate::build::choose(&db, &name, form),
            // (the new-game screens: the kit chosen with the body, at Start)
            // (the gun range, slice 2: and its magazines on the chest rig)
            Ok(ClientMsg::Kit(n)) => crate::kits::choose(&db, n, now_ms()).and_then(|()| {
                if !crate::place::is_range() {
                    return Ok(());
                }
                crate::gun::stock_held(&db, bodies::PLAYER).map_err(|e| format!("could not fill the rig: {e}"))
            }),
            Ok(ClientMsg::Grow(body, report)) => {
                if grow_rate.allow(came) {
                    crate::growth::effort(&db, body, report)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Figures(body, v)) => {
                crate::build::set_body(&db, body, &crate::build::Build::from_values(v))
            }
            Ok(ClientMsg::Set(key, value)) => tuning::set(&db, &key, value),
            Ok(ClientMsg::ResetTuning) => tuning::reset(&db).map_err(|e| e.to_string()),
            Ok(ClientMsg::Strike(req, winds)) => {
                let start = std::time::Instant::now();
                let judged = strike::apply_winded(&db, &req, &winds, now_ms(), rolls.next_pm());
                crate::benchstat::blow_judged(start.elapsed());
                judged.map(|s| {
                    // the clash first: the browser halts and gives before
                    // it reads what the blade did
                    if let Some(c) = &s.clash {
                        out.text(&wire::clash(c));
                    }
                    out.text(&wire::struck(&s));
                    glance(req.attacker, &s);
                    shove(&s);
                })
            }
            // (the force model, slice 1: a live contact; its own reply)
            Ok(ClientMsg::Live(req, winds)) => {
                let start = std::time::Instant::now();
                let judged = strike::apply_live(&db, &req, &winds, now_ms());
                crate::benchstat::blow_judged(start.elapsed());
                judged.map(|s| {
                    // (slice 3: a meeting of weapons first)
                    if let Some(c) = &s.clash {
                        out.text(&wire::met(c));
                    }
                    out.text(&wire::lived(&s));
                    glance(req.attacker, &s);
                    shove(&s);
                })
            }
            // (the flail, slice 3: a head's blow; its own reply)
            Ok(ClientMsg::Flail(req, winds, claim)) => {
                let start = std::time::Instant::now();
                let judged = strike::apply_flail(&db, &req, &claim, &winds, now_ms());
                crate::benchstat::blow_judged(start.elapsed());
                judged.map(|s| {
                    if let Some(c) = &s.clash {
                        out.text(&wire::met(c));
                    }
                    out.text(&wire::flailed(&s));
                    glance(req.attacker, &s);
                    shove(&s);
                })
            }
            Ok(ClientMsg::Reset) => {
                ice_load.clear();
                fire_seen.clear();
                postures.forget(None);
                // (inventory, slice 3: and the packs laid again by the racks)
                bodies::reset(&db).and_then(|()| crate::gear::lay_packs(&db, true)).and_then(|()| crate::ladder::range_arm(&db)).and_then(|()| crate::meadow::ready(&db)).map_err(|e| e.to_string())
            }
            Ok(ClientMsg::Rest(id, at, pose)) => bodies::set_rest_posed(&db, id, at, pose.as_deref()),
            Ok(ClientMsg::Paint(entries)) => {
                if paint_rate.allow(came) {
                    paint::apply(&db, &entries, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            // (the arena, slice 2: a landing, struck by the place; no reply,
            // the frames show what it did)
            Ok(ClientMsg::Fall(l)) => {
                if allow(&mut fall_rate, &mut extra_rates, "fall", crate::fall::PER_SECOND, l.body, came) {
                    crate::fall::land(&db, &l, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            // (solid bodies, slice 4: a body's feet, kept for its balance;
            // in the match, by the match, for others' blows)
            Ok(ClientMsg::Poise(body, poise)) => {
                match &seat {
                    Some(seat) => seat.m.set_poise(body, poise),
                    None => {
                        poises.insert(body, poise);
                    }
                }
                motion.poise(body, poise);
                Ok(())
            }
            Ok(ClientMsg::Stance(body, stance)) => {
                let rate = if body == bodies::PLAYER { &mut player_stance_rate } else { &mut stance_rate };
                if allow(rate, &mut extra_rates, "stance", bodies::STANCES_PER_SECOND, body, came) {
                    let posture = stance.posture;
                    let kept = stance.clone();
                    bodies::set_stance(&db, body, stance).map(|()| {
                        postures.set(body, posture);
                        motion.stance(body, at_ms, &kept);
                        falls.posture(body, posture);
                    })
                } else {
                    Err("slow down".into())
                }
            }
            // a testing aid: the sender's own eye (a browser plays the
            // player), seeing -> shut -> gone -> seeing
            Ok(ClientMsg::Eye(eye)) => {
                if eye_rate.allow(came) {
                    bodies::cycle_eye(&db, bodies::PLAYER, eye, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // the player or the clone swaps; the rate is the connection's
            Ok(ClientMsg::Swap(body, take, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    // (weapon damage, slice 6: a broken-off end taken up is
                    // made a weapon first, and the page told its rows)
                    let armed = match take {
                        rack::Take::Floor(id) => crate::broken::arm(&db, id, now_ms()).map(|made| {
                            if made
                                && let Ok(j) = db.read(|r| arms::arms_json(r))
                            {
                                out.text(&wire::arms(&j.to_string()));
                            }
                        }),
                        _ => Ok(()),
                    };
                    armed.and_then(|()| rack::swap(&db, body, take, hand, now_ms()))
                } else {
                    Err("slow down".into())
                }
            }
            // a put-down counts with the swaps
            Ok(ClientMsg::Put(body, hand, to)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    rack::put(&db, body, hand, to, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // a stow or a draw counts with the swaps (stage 3D-4)
            Ok(ClientMsg::Stow(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    rack::stow(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Draw(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    rack::draw(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // either body grips (the clone's, stage 3E-5: its page's mind)
            Ok(ClientMsg::Grip(body, n)) => {
                if allow(&mut grip_rate, &mut extra_rates, "grip", rack::GRIPS_PER_SECOND, body, came) {
                    rack::grip(&db, body, n, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // (gun stances) from one hand to the other
            Ok(ClientMsg::Pass(body, hand)) => {
                if allow(&mut grip_rate, &mut extra_rates, "grip", rack::GRIPS_PER_SECOND, body, came) {
                    rack::pass(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // either body's guard, stamped with the server's clock on arrival
            Ok(ClientMsg::Guard(body, up)) => {
                if allow(&mut guard_rate, &mut extra_rates, "guard", guard::PER_SECOND, body, came) {
                    guard::set(&db, body, up, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // a guard raised by a fresh press: the same rate, the same label
            // (slice 2: from the ground, no parry: a press there only raises it)
            Ok(ClientMsg::GuardPress(body)) => {
                if allow(&mut guard_rate, &mut extra_rates, "guard", guard::PER_SECOND, body, came) {
                    if postures.get(body) == crate::down::DOWN {
                        guard::set(&db, body, true, now_ms())
                    } else {
                        guard::press(&db, body, now_ms())
                    }
                } else {
                    Err("slow down".into())
                }
            }
            // a new clone after a kill (stage 3E), asked for by the browser
            // once the dead one has lain for `spawn.delay_ms`
            Ok(ClientMsg::Spawn(spawn)) => {
                postures.forget(Some(bodies::CLONE));
                if crate::place::ladder_spawn(spawn.at_mm) && spawn_rate.allow(came) {
                    // (the ladder, slice 2: in the ring, only once the bell
                    // has rung; the rung's opponent, its kind, figures and
                    // suit by the ladder; its loadout as ever; its gate up)
                    let seed = rolls.next_u64();
                    db.read(|r| -> fold3::Result<(bool, u32)> { Ok((crate::ladder::ready(r)?, crate::ladder::rung(r)?)) })
                        .map_err(|e| format!("could not read the ladder: {e}"))
                        .and_then(|(ready, rung)| if ready { Ok(rung) } else { Err("ring the bell first".into()) })
                        // (slice 5: a spared one due back comes as this
                        // rung's, its make kept and its body taken back)
                        .and_then(|rung| {
                            db.read(|r| -> fold3::Result<_> {
                                let back = crate::ladder::returner(r, rung)?;
                                Ok((back.map(|(id, _, _)| id), crate::ladder::opponent_as(r, seed, rung, back.map(|(_, k, f)| (k, f)))?))
                            })
                            .map_err(|e| format!("could not make the opponent: {e}"))
                        })
                        .and_then(|(back, (build, suit))| {
                            // (the gun range: a gun and the range's suit
                            // for the rung, in place of a blade's loadout)
                            if crate::place::is_range() {
                                let rung = db.read(|r| crate::ladder::rung(r)).map_err(|e| format!("could not read the ladder: {e}"))?;
                                let (gun, grip, suit, outfit) = crate::ladder::range_kit(rung, seed);
                                crate::respawn::spawn_suited(&db, &spawn, &[], &build, &suit, now_ms())?;
                                crate::build::draw_look(&db, bodies::CLONE, seed)?;
                                // (shellshock's modern armour, as its bots wear it)
                                if let Some(fit) = outfit.and_then(crate::outfits::outfit) {
                                    db.write(|tx| crate::outfits::wear(tx, bodies::CLONE, fit, &build)).map_err(|e| format!("could not dress the opponent: {e}"))?;
                                }
                                db.write(|tx| {
                                    let id = crate::gun::arm(tx, bodies::CLONE, gun, bodies::RIGHT)?;
                                    bodies::set_grip(tx, bodies::CLONE, id, grip, bodies::RIGHT)
                                })
                                    .map_err(|e| format!("could not arm the opponent: {e}"))?;
                                // (slice 2: its magazines on its chest rig)
                                crate::gun::stock_held(&db, bodies::CLONE).map_err(|e| format!("could not arm the opponent: {e}"))?;
                                if let Some(id) = back {
                                    crate::ladder::bring_back(&db, id)?;
                                }
                                return Ok(back);
                            }
                            let loadout = db
                                .read(|r| crate::respawn::random_loadout_for(r, seed, &build))
                                .map_err(|e| format!("could not draw a loadout: {e}"))?;
                            crate::respawn::spawn_suited(&db, &spawn, &loadout, &build, &suit, now_ms())?;
                            // (a look of its own; a spared one that
                            // returns keeps the look it left with)
                            if back.is_none() {
                                crate::build::draw_look(&db, bodies::CLONE, seed)?;
                            }
                            if let Some(id) = back {
                                crate::ladder::bring_back(&db, id)?;
                            }
                            Ok(back)
                        })
                        .and_then(|back| {
                            crate::ladder::let_in(&db, now_ms())?;
                            // (weather, slice 9: a new bout: the run's
                            // weather wanders, the hour moves on)
                            crate::weather::next_bout(&db)?;
                            send_ladder(&db, &out, if back.is_some() { "returns" } else { "spawned" });
                            Ok(())
                        })
                } else if !crate::place::ladder_spawn(spawn.at_mm) && spawn_rate.allow(came) {
                    // (a random loadout from every kind of item, drawn from
                    // this session's rolls)
                    let seed = rolls.next_u64();
                    // (and its figures, rolled from the same draw: stats
                    // and builds; no second draw, so the strike rolls after
                    // it are as before; a great weapon its push unlocks
                    // may be drawn in one hand, 1c)
                    let build = crate::build::roll(seed ^ 0x5741_7453_0000_0001);
                    // (creatures 1a: and its make, a woman by
                    // `spawn.female_pm` or `spawn.pin`, from the same draw)
                    db.read(|r| crate::creature::drawn(r, seed, &build))
                        .map_err(|e| format!("could not draw a make: {e}"))
                        .and_then(|build| {
                            let loadout = db
                                .read(|r| crate::respawn::random_loadout_for(r, seed, &build))
                                .map_err(|e| format!("could not draw a loadout: {e}"))?;
                            // (items as matter, slice 3a-1: its armour,
                            // piece kind by piece kind, from the same draw;
                            // the armour stand, 6d slice 2: none while
                            // clone.stand is on, as it dresses at its stand)
                            let suit = db.read(|r| crate::armour::spawn_suit(r, seed)).map_err(|e| format!("could not read clone.stand: {e}"))?;
                            crate::respawn::spawn_suited(&db, &spawn, &loadout, &build, &suit, now_ms())?;
                            // (and a look of its own, from the same draw)
                            crate::build::draw_look(&db, bodies::CLONE, seed)?;
                            // (weather, slice 9: a new bout)
                            crate::weather::next_bout(&db)
                        })
                } else {
                    Err("slow down".into())
                }
            }
            // (deathmatch, slice 2: the ` menu's extra fighters; each answered
            // only to this page)
            Ok(ClientMsg::Fighter) => {
                if fighter_rate.allow(came) {
                    crate::fighters::add(&db, rolls.next_u64()).and_then(|(body, stance)| crate::meadow::beast(&db, body).map(|()| (body, stance)).map_err(|e| e.to_string())).map(|(body, stance)| {
                        postures.forget(Some(body));
                        held.forget(Some(body));
                        placed_anew(&db, &motion, &falls, body, at_ms);
                        out.text(&crate::fighters::line(body, &stance));
                    })
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Town(who)) => {
                if town_rate.allow(came) {
                    crate::fighters::add_town(&db, who).map(|(body, stance)| {
                        postures.forget(Some(body));
                        held.forget(Some(body));
                        placed_anew(&db, &motion, &falls, body, at_ms);
                        out.text(&crate::fighters::line(body, &stance));
                    })
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::FighterOff(body)) => {
                if off_rate.allow(came) {
                    postures.forget(Some(body));
                    held.forget(Some(body));
                    crate::fighters::remove(&db, body)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Corpse(body, pose)) => {
                if fighter_rate.allow(came) {
                    postures.forget(Some(body));
                    held.forget(Some(body));
                    crate::fighters::lay_down(&db, body, &pose, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // (deathmatch, slice 6) the ` menu's corpses, to measure them;
            // in the match only when the server was started with DM_AIDS=1
            Ok(ClientMsg::Corpses(n)) => {
                if seat.is_some() && std::env::var("DM_AIDS").map_or(true, |v| v != "1") {
                    Err("not in the deathmatch".into())
                } else if fighter_rate.allow(came) {
                    // (fix-ups 2: laid on a thread of its own)
                    crate::fighters::strew_apart(db.clone(), n, rolls.next_u64());
                    Ok(())
                } else {
                    Err("slow down".into())
                }
            }
            // (the ladder, slice 2) the gates between bouts
            Ok(ClientMsg::Open) => crate::ladder::open(&db, now_ms()),
            // (the ladder, slice 3) the bank, and spending it at the terminal
            Ok(ClientMsg::Points) => db.read(crate::ladder::bank).map(|n| {
                out.text(&format!("points\n{n}"));
                send_ladder(&db, &out, "-");
            }).map_err(|e| format!("could not read the bank: {e}")),
            Ok(ClientMsg::Yield) => crate::ladder::yield_now(&db, now_ms()).map(|()| send_ladder(&db, &out, "-")),
            Ok(ClientMsg::Spared) => crate::ladder::spared(&db, held.seen(bodies::CLONE).map(|(p, _)| p), now_ms()).map(|()| send_ladder(&db, &out, "-")),
            Ok(ClientMsg::Spend(steps)) => crate::ladder::spend(&db, held.seen(bodies::PLAYER).map(|(p, _)| p), steps).map(|n| {
                out.text(&format!("points\n{n}"));
            }),
            Ok(ClientMsg::Shut) => crate::ladder::shut(&db, held.seen(bodies::CLONE).map(|(p, _)| p), now_ms()),
            // (hazards, slice 2) a body in water or on ice: its drowning
            // held to the levels, its weight on the ice; and the sluice
            Ok(ClientMsg::Wet(body, pos, under)) => {
                if allow(&mut wet_rate, &mut extra_rates, "wet", crate::water::PER_SECOND, body, came) {
                    crate::water::wet(&db, body, pos, under, now_ms(), &mut ice_load)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Sluice(shut)) => crate::water::set_sluice(&db, shut, now_ms()),
            // (hazards, slice 4) E at a thing, from where the body was held
            Ok(ClientMsg::Use(body, thing)) => {
                if mech_rate.allow(came) {
                    let at = held.seen(body).map(|(p, _)| p);
                    crate::mech::use_thing(&db, body, usize::from(thing), at, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Plate(body, pos)) => {
                if mech_rate.allow(came) {
                    crate::mech::plate(&db, body, pos, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            // (a part strikes a body at most once a step; a fall or a
            // swing's pass once)
            Ok(ClientMsg::Caught(c)) => {
                let now = now_ms();
                let row = db.read(|r| r.mechs.get(&u32::from(c.mech))).ok().flatten();
                let once = row.filter(|r| r.mode != crate::mech::LINEAR).map(|r| (c.mech, r.start_ms, c.body));
                let soon = caught_at.get(&(c.mech, c.body)).is_some_and(|&t| now.saturating_sub(t) + 50 < crate::mech::STEP_MS);
                if once.is_some_and(|k| fell_on.contains(&k)) || soon {
                    Err(format!("body {} was caught by that already", c.body))
                } else if mech_rate.allow(came) {
                    caught_at.insert((c.mech, c.body), now);
                    let r = crate::mech::caught(&db, &c, now).map(|o| {
                        if matches!(o, crate::mech::Outcome::Struck(_))
                            && let Some(k) = once
                        {
                            fell_on.insert(k);
                        }
                    });
                    r
                } else {
                    Err("slow down".into())
                }
            }
            // (hazards, slice 3) a body by fire, afire or in smoke; lighting
            // what a hand holds at a fire (answered `lit <body> <what>`);
            // the test aid that sets a block alight
            Ok(ClientMsg::Heat(body, pos, flags)) => {
                if allow(&mut heat_rate, &mut extra_rates, "heat", crate::fire::PER_SECOND, body, came) {
                    crate::fire::heat(&db, body, pos, flags, now_ms(), &mut fire_seen)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Light(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    let at = held.seen(body).map(|(p, _)| p);
                    crate::fire::light(&db, body, hand, at, now_ms()).map(|lit| {
                        let what = match lit {
                            crate::fire::Lit::Torch => "torch".to_string(),
                            crate::fire::Lit::Arrow(a) => format!("arrow {a}"),
                            crate::fire::Lit::Hot => "hot".to_string(),
                        };
                        out.text(&format!("lit\n{body} {what}"));
                    })
                } else {
                    Err("slow down".into())
                }
            }
            // (weather, slice 1) the grid's test aid, and a page's ask for all of it
            Ok(ClientMsg::Pour(at, litres, kind)) => {
                if pour_rate.allow(came) {
                    crate::grid::pour_as(&db, at, litres, kind)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Rain(pm)) => {
                if pour_rate.allow(came) {
                    crate::grid::set_rain(&db, pm).and_then(|()| crate::weather::note(&db, |w| w.rain = pm))
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Snow(pm)) => {
                if pour_rate.allow(came) {
                    crate::grid::set_snow(&db, pm).and_then(|()| crate::weather::note(&db, |w| w.snow = pm))
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Gale(pm, dir, gust)) => {
                if pour_rate.allow(came) {
                    crate::grid::set_wind(&db, pm, dir, gust).and_then(|()| crate::weather::note(&db, |w| (w.wind, w.wind_dir, w.gust) = (pm, dir, gust)))
                } else {
                    Err("slow down".into())
                }
            }
            // (weather, slice 6) the bodies' warmth (rules as data, slice
            // 4: judged by the server, `warmth`; a page in check mode still
            // sends its own facts, answered with the server's beside them,
            // and nothing applied)
            Ok(ClientMsg::Warm(_, facts)) => {
                if warm_rate.allow(came) {
                    out.text(&crate::warmth::check(&db, &facts, now_ms()));
                }
                Ok(())
            }
            Ok(ClientMsg::ColdAir(mc)) => {
                crate::cold::set_override(mc);
                Ok(())
            }
            Ok(ClientMsg::Chill(body, pm)) => crate::cold::set_chill(&db, body, i64::from(pm), now_ms()).map(|rows| {
                out.text(&wire::warmth(&rows));
            }),
            Ok(ClientMsg::Fog(pm)) => {
                if pour_rate.allow(came) {
                    crate::grid::set_fog(&db, pm).and_then(|()| crate::weather::note(&db, |w| w.fog = pm))
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::SnowFill(mm)) => {
                if pour_rate.allow(came) {
                    crate::grid::fill_snow(&db, mm)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::SnowPress(at, dir, hl, hw)) => {
                if snow_rate.allow(came) {
                    crate::grid::press(&db, at, dir, hl, hw)
                } else {
                    Ok(())
                }
            }
            Ok(ClientMsg::SnowBlood(kind, spots)) => {
                if stain_rate.allow(came) {
                    crate::grid::stain(&db, kind, &spots)
                } else {
                    Ok(())
                }
            }
            Ok(ClientMsg::SnowDig(at, r, dir, pm)) => {
                if snow_rate.allow(came) {
                    crate::grid::dig(&db, at, r, dir, pm)
                } else {
                    Ok(())
                }
            }
            Ok(ClientMsg::GridSync) => {
                grid_sync.store(true, Ordering::Relaxed);
                Ok(())
            }
            // (weather, slice 9) the run's weather's test aid
            Ok(ClientMsg::Weather(a)) => {
                if pour_rate.allow(came) {
                    crate::weather::aid(&db, a, rolls.next_u64())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Kindle(block)) => db.write(|tx| crate::fire::kindle(tx, block, now_ms())).map_err(|e| e.to_string()),
            // (blood, slice 1) both bodies' blood brought up to now
            Ok(ClientMsg::Pulse) => {
                if pulse_rate.allow(came) {
                    // (deathmatch, slice 2: every fighter standing, the duel's two first)
                    db.read(bodies::fighters)
                        .map_err(|e| format!("could not read the fighters: {e}"))
                        .and_then(|list| crate::blood::pulse(&db, &list, now_ms()))
                } else {
                    Err("slow down".into())
                }
            }
            // (crippling: the body turns what it holds on itself; a match's only)
            Ok(ClientMsg::GiveIn(body)) => match &seat {
                Some(seat) => seat.m.give_in(body, now_ms()),
                None => Err("give-in: only in a match".into()),
            },
            // (crippling, round 2) hand grenades: the pin, the throw or drop, the fuse
            Ok(ClientMsg::Prime(body)) => crate::grenade::prime(&db, body, at_ms).map(|item| {
                out.text(&format!("primed\n{body} {item}"));
            }),
            Ok(ClientMsg::Lob(body, item, from, dir, vel, drop_it)) => crate::grenade::lob(&db, body, item, from, dir, vel, drop_it, at_ms).map(|speed| {
                if speed > 0
                    && let Some(seat) = &seat
                    && let Ok(Some(l)) = db.read(|r| r.loosed.get(&item))
                {
                    seat.m.lobbed(seat.conn, body, item, l.from, l.vel, crate::grenade::fuse_left(item, at_ms).unwrap_or(crate::grenade::COOK_MS));
                }
            }),
            Ok(ClientMsg::CookOff(body)) if turns => return Some(rounds::Chain::Cook(body, now_ms())),
            Ok(ClientMsg::CookOff(body)) => crate::grenade::cook_off(&db, body, now_ms()).map(|_| ()),
            Ok(ClientMsg::CloneBloodTo(pm)) => crate::blood::set_left(&db, bodies::CLONE, pm, now_ms()),
            Ok(ClientMsg::BloodTo(pm)) => crate::blood::set_left(&db, bodies::PLAYER, pm, now_ms()),
            Ok(ClientMsg::Undead(body, on)) => crate::blood::set_undead(&db, body, on),
            Ok(ClientMsg::Kind(body, kind)) => crate::creature::set_kind(&db, body, kind),
            // (body cosmetics) a body's look, kept and sent in the `kind` frame
            Ok(ClientMsg::Look(body, code)) => crate::build::set_look(&db, body, code),
            // (outfits as items) the test line that dresses a body in one
            Ok(ClientMsg::Outfit(body, name)) => crate::outfits::dress(&db, body, &name),
            // (blood, slice 2) wrapping, picking up a roll, and the test aids
            Ok(ClientMsg::Wrap(body, step)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    match step {
                        wire::WRAP_START => crate::bandage::start(&db, body, at_ms),
                        wire::WRAP_DONE => crate::bandage::finish(&db, body, at_ms),
                        _ => crate::bandage::stop(&db, body),
                    }
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Pick(body, id)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::bandage::pick(&db, body, id)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Rolls(body, n)) => crate::bandage::set_rolls(&db, body, n),
            Ok(ClientMsg::Clotting(body, pm)) => crate::bandage::set_clotting(&db, body, pm),
            // (blood, slice 3) test aids: pain, a surge, grit
            Ok(ClientMsg::PainTo(body, level)) => crate::pain::set_pain(&db, body, level, now_ms()),
            Ok(ClientMsg::Surge(body)) => crate::pain::surge(&db, body, now_ms()),
            Ok(ClientMsg::Grit(body, pm)) => crate::pain::set_grit(&db, body, pm),
            // (blood, slice 4) test aids: retching, suffocation
            Ok(ClientMsg::Retch(body)) => crate::organs::retch_now(&db, body, now_ms()),
            Ok(ClientMsg::Suffocate(body)) => crate::organs::suffocate_now(&db, body, now_ms()),
            // (grappling, slice 1: a hold taken, let go, pulled against;
            // counted against the swaps' rate)
            Ok(ClientMsg::Grab(body, hand, target, part)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::grapple::grab(&db, body, crate::grapple::hand_part(hand), target, part, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::LetGo(body, hand)) => crate::grapple::let_go(&db, body, crate::grapple::hand_part(hand)),
            // (beasts, slice 4: a jaw's hold, the head holding; counted as a grab)
            Ok(ClientMsg::Latch(body, target, part)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::bite::latch(&db, body, target, part, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Unlatch(body)) => crate::grapple::let_go(&db, body, crate::anatomy::HEAD),
            // (grappling, slice 2: a hold worked; a throw that wins shoves
            // the body held down, as a blow past its balance does)
            Ok(ClientMsg::Wrestle(body, hand, throw, way)) => {
                pull_seed = pull_seed.wrapping_add(0x9e37_79b9_7f4a_7c15);
                crate::grapple::wrestle(&db, body, crate::grapple::hand_part(hand), throw, way, pull_seed, now_ms()).map(|moved| {
                    use crate::grapple::Moved;
                    let (kind, a, b) = match moved {
                        Moved::Squeeze(on) => ("squeeze", i32::from(on), 0),
                        Moved::Wrench(work, gave) => ("wrench", work as i32, i32::from(gave)),
                        Moved::Strip(won) => ("strip", i32::from(won), 0),
                        Moved::Throw(won, _, _) => ("throw", i32::from(won), 0),
                        Moved::Nothing => ("nothing", 0, 0),
                    };
                    out.text(&format!("wrestled\n{body} {hand} {kind} {a} {b}"));
                    if let Moved::Throw(true, v, target) = moved {
                        falls.shoved(target, now_ms());
                        match &seat {
                            Some(seat) => seat.m.shove(target, v, true, now_ms()),
                            None => {
                                out.text(&wire::shoves(&[(target, v, true)]));
                            }
                        }
                    }
                })
            }
            Ok(ClientMsg::Struggle(body)) => {
                let t = now_ms();
                if pulled.get(&body).is_some_and(|&at| t < at + crate::grapple::PULL_MS) {
                    Err("slow down".into())
                } else {
                    pulled.insert(body, t);
                    { pull_seed = pull_seed.wrapping_add(0x9e37_79b9_7f4a_7c15); crate::grapple::struggle(&db, body, pull_seed, t) }.map(|(freed, of)| {
                        out.text(&format!("struggled\n{body} {freed} {of}"));
                    })
                }
            }
            // (the bow, ranged slice 1; the loose answered with the speed
            // it left at: `loosed <arrow> <mm/s>`)
            Ok(ClientMsg::Nock(body)) => crate::shot::draw(&db, body, now_ms()),
            Ok(ClientMsg::LetDown(body)) => crate::shot::let_down(&db, body),
            Ok(ClientMsg::Loose(l)) => crate::shot::loose(&db, &l, now_ms()).map(|speed| {
                out.text(&format!("loosed\n{} {speed}", l.arrow));
            }),
            // (firearms, slice 1: a shot answered with the round and the
            // speed it left at: `fired <round> <mm/s>`)
            Ok(ClientMsg::Fire(f)) => {
                let body = f.body;
                let start = crate::benchstat::on().then(std::time::Instant::now);
                // (faster networking: judged by when its line came, so a
                // backlog here doesn't bunch two shots into one cycle)
                let fired = if let (Some(origin), Some(start)) = (trace_origin, start) {
                    let mut due = None;
                    let result = crate::gun::fire_observed(&db, &f, at_ms, Some(&mut due));
                    trigger = Some((body, f.round, came.duration_since(origin), start, due, result.is_ok()));
                    result
                } else {
                    crate::gun::fire(&db, &f, at_ms)
                };
                fired
                    .map(|speed| {
                        out.text(&format!("fired\n{} {speed}", f.round));
                        if let Some(start) = start {
                            println!("stats: fire body={body} round={} dispatch_us={} reply_us={}",
                                f.round, start.saturating_duration_since(came).as_micros(), start.elapsed().as_micros());
                        }
                        // (Shellshock) the other pages see its tracer
                        if let Some(seat) = &seat
                            && let Ok(Some(l)) = db.read(|r| r.loosed.get(&f.round))
                        {
                            seat.m.fired(seat.conn, body, f.round, l.from, l.vel);
                        }
                    })
                    .map_err(|why| format!("body {body}: round {}: {why}", f.round))
            }
            Ok(ClientMsg::Reload(body, step, hand)) => match step {
                wire::WRAP_START => crate::gun::reload_start(&db, body, hand, at_ms),
                wire::WRAP_DONE => crate::gun::reload_done(&db, body, hand, at_ms),
                _ => crate::gun::reload_stop(&db, body, hand, at_ms),
            },
            Ok(ClientMsg::Shot(arrow, req, winds)) => {
                use crate::benchstat::Schedule;
                let start = std::time::Instant::now();
                let schedule_start = Schedule::sample();
                let replied = std::cell::Cell::new(None);
                let reply = |s: &strike::Struck| {
                    if out.text(&wire::shot(arrow, s)) {
                        let elapsed = start.elapsed();
                        replied.set(Some((elapsed, Schedule::sample())));
                        crate::benchstat::shot_replied(elapsed);
                    }
                };
                let time = now_ms();
                let mut triggers = Vec::new();
                let judged = strike::shot_in(&db, arrow, &req, &winds, time, Some(&reply), turns.then_some(&mut triggers));
                let timing = rounds::Timing {
                    came, start, schedule: schedule_start, replied: replied.get(), body: req.attacker, round: arrow,
                };
                if !triggers.is_empty() && let Ok(struck) = judged {
                    return Some(rounds::Chain::Shot { triggers, at_ms: time, struck: Box::new(struck), timing });
                }
                timing.finish();
                judged.map(|s| shove(&s))
            }
            Ok(ClientMsg::Land(arrow, at)) => crate::throw::land(&db, arrow, at, false, now_ms()),
            // (modern guns, slice 3: a grenade bursts; counted with the meetings)
            Ok(ClientMsg::Burst(item, at)) => {
                if crate::grenade::too_early(item, now_ms()) {
                    Err(format!("grenade {item}'s fuse is not out yet"))
                } else if meets_rate.allow(came) {
                    if turns { return Some(rounds::Chain::Burst(item, at, now_ms())); }
                    crate::grenade::burst(&db, item, at, now_ms()).map(|_| ())
                } else {
                    Err("slow down".into())
                }
            }
            // (slice 4: a glob of fuel lands; a stream of them, not counted)
            Ok(ClientMsg::Douse(item, at, body)) => crate::blast::douse(&db, item, at, body, now_ms()),
            // (throwing, slice 1: a thrown thing at rest in the room; the
            // wind-up; the throw, answered with the item and the speed it
            // left at: `thrown <item> <mm/s>`)
            // (hazards, slice 3: an oil pot breaks where it lands, and
            // splashes the bodies near, where this connection holds them)
            Ok(ClientMsg::Landed(item, at, stuck)) => {
                if crate::fire::is_pot(&db, item) {
                    let near: Vec<(BodyId, [i32; 3])> = bodies::FIGHTERS.filter_map(|b| held.seen(b).map(|(p, _)| (b, p))).collect();
                    crate::fire::break_pot(&db, item, [at[0], at[1], at[2]], &near, now_ms())
                } else {
                    crate::throw::land(&db, item, at, stuck, now_ms())
                }
            }
            // (a refused wind-up or throw names its body first, `body <id>:
            // <why>`, so the page can tell the player's from the clone's)
            Ok(ClientMsg::WindUp(body, hand)) => crate::throw::wind_up(&db, body, hand, now_ms()).map_err(|why| format!("body {body}: {why}")),
            Ok(ClientMsg::Throw(t)) => {
                let body = t.body;
                crate::throw::throw(&db, &t, now_ms())
                    .map(|(item, speed)| {
                        out.text(&format!("thrown\n{item} {speed}"));
                    })
                    .map_err(|why| format!("body {body}: {why}"))
            }
            Ok(ClientMsg::Fetch(body, arrow)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::shot::fetch(&db, body, arrow)
                } else {
                    Err("slow down".into())
                }
            }
            // (the bow, slice 3: an arrow pulled out of one's own body, or
            // from a fallen one)
            Ok(ClientMsg::Pull(body, step, drop)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    match step {
                        wire::WRAP_START => crate::lodged::start(&db, body, at_ms),
                        wire::WRAP_DONE => crate::lodged::finish(&db, body, at_ms, drop),
                        _ => crate::lodged::stop(&db, body),
                    }
                } else {
                    Err("slow down".into())
                }
            }
            // (bodies, slice 5: the TAB screen's choices, and armour and
            // rolls moved by hand; counted with the swaps)
            Ok(ClientMsg::WrapAt(body, step, seq)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    match step {
                        wire::WRAP_START => crate::bandage::start_at(&db, body, Some(seq), at_ms),
                        _ => crate::bandage::finish_at(&db, body, Some(seq), at_ms),
                    }
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::PullAt(body, step, drop, arrow)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    match step {
                        wire::WRAP_START => crate::lodged::start_at(&db, body, Some(arrow), at_ms),
                        _ => crate::lodged::finish_at(&db, body, Some(arrow), at_ms, drop),
                    }
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Strap(body, step, what, target)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    match step {
                        wire::WRAP_START => crate::strap::start(&db, body, what, target, at_ms),
                        wire::WRAP_DONE => crate::strap::finish(&db, body, what, target, at_ms),
                        _ => crate::strap::stop(&db, body),
                    }
                } else {
                    Err("slow down".into())
                }
            }
            // (weapon damage, slice 7: the whetstone, the anvil; each once
            // in most of its hold for a body)
            Ok(ClientMsg::Hone(body, hand)) => tend(&db, &mut tended, body, hand, None),
            Ok(ClientMsg::Mend(body, hand)) => tend(&db, &mut tended, body, hand, Some(held.seen(body).map(|(p, _)| p))),
            Ok(ClientMsg::Belt(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::strap::belt(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Unbelt(body, slot, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::strap::unbelt(&db, body, slot, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Hang(body, hand, spot)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::hang(&db, body, hand, spot, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Unhang(body, spot, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::unhang(&db, body, spot, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Pack(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::pack(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Unpack(body, n, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::unpack(&db, body, n, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Pocket(body, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::pocket(&db, body, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Unpocket(body, n, hand)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::unpocket(&db, body, n, hand, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Stash(body, loose)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::stash(&db, body, loose, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Buy(body, what)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    let feet = held.seen(body).map_or([0, 0, 0], |(p, _)| p);
                    crate::gear::buy(&db, body, &what, feet)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Board(body, what)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    let feet = held.seen(body).map_or([0, 0, 0], |(p, _)| p);
                    crate::board::board(&db, body, &what, feet, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Gallery(body, what)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    if what == "sword" && body == bodies::CLONE {
                        crate::gallery::home(&db)
                    } else {
                        crate::gallery::arm(&db, body, &what, now_ms())
                    }
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Deliver(body)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::deliver(&db, body)
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::Gear(body, loose)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::gear::put_on(&db, body, loose, now_ms())
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::PullFrom(body, arrow, drop)) => {
                if allow(&mut swap_rate, &mut extra_rates, "swap", rack::SWAPS_PER_SECOND, body, came) {
                    crate::lodged::pull_from(&db, body, arrow, drop)
                } else {
                    Err("slow down".into())
                }
            }
            Err(e) => Err(e),
        };
        // (loot: a severed part set down by a body with no stance kept, the
        // player's, put where the body was last seen)
        if result.is_ok()
            && matches!(line.split_whitespace().next(), Some("put" | "swap" | "unpocket" | "unpack"))
            && let Some(body) = line.split_whitespace().nth(1).and_then(|b| b.parse::<BodyId>().ok())
            && let Some((feet, _)) = held.seen(body)
        {
            let _ = crate::gear::place_unparked(&db, feet);
        }
        if result.is_ok() {
            for b in anew {
                placed_anew(&db, &motion, &falls, b, at_ms);
            }
        }
        match (result, label) {
            (Err(e), Some(label)) => error(&out, &format!("{label}: {e}")),
            (Err(e), None) => error(&out, &e),
            (Ok(()), _) => {}
        }
        if let Some((body, round, arrival, start, due, accepted)) = trigger {
            // Both the fired and error paths have attempted to enqueue
            // their answer. handler_us includes any tracer broadcast.
            let handler_us = start.elapsed().as_micros();
            let due = due.map_or_else(|| "-".to_owned(), |ms| ms.to_string());
            println!("stats: trigger body={body} round={round} received_us={} at_ms={at_ms} due_ms={due} dispatch_us={} handler_us={handler_us} accepted={}",
                arrival.as_micros(), start.saturating_duration_since(came).as_micros(), u8::from(accepted));
        }
        None
    };
    let mut inbox = rounds::Inbox::new(lines);
    while let Some(input) = inbox.next(host) {
        if let Some(chain) = dispatch(input) {
            rounds::drain(chain, &db, &out, &mut inbox, &mut dispatch, |s| send_shove(s, None));
        }
    }
    // (performance pass, slice 3) out of the store's feeds
    drop(feeds);
}

#[cfg(test)]
mod tests {

    /// Faster networking: a backlog keeps each body's newest pose only,
    /// every other line, in order.
    #[test]
    fn a_backlog_keeps_each_bodys_newest_pose() {
        use kit::ws::Message;
        let t = Instant::now();
        let l = |s: &str| (t, Message::Text(s.to_string()));
        let replay = |batch: Vec<_>, host| {
            let (tx, rx) = std::sync::mpsc::channel();
            for line in batch { tx.send(line).unwrap(); }
            drop(tx);
            let mut inbox = rounds::Inbox::new(rx);
            std::iter::from_fn(|| inbox.next(Some(host))).map(|(_, msg)| match msg {
                Message::Text(s) => s,
                _ => String::new(),
            }).collect::<Vec<_>>()
        };
        let batch = || vec![l("dm-at 7 1"), l("dm-at 8 1"), l("strike x"), l("dm-at 7 2"), l("dm-at 7 3"), l("dm-pong 5")];
        assert_eq!(replay(batch(), true), ["dm-at 8 1", "strike x", "dm-at 7 3", "dm-pong 5"]);
        assert_eq!(replay(batch(), false), ["strike x", "dm-at 7 3", "dm-pong 5"]);
    }

    /// Persistence: only lines new or changed go, then the ids gone.
    #[test]
    fn the_pieces_delta_sends_only_changes() {
        let a = piece_lines("pieces\n1000 1 2 3 - 1 a\n1001 2 1 3 sword 0 b\n");
        let b = piece_lines("pieces\n1001 2 1 3 sword 1 b\n1002 1 2 4 - 0 c\n");
        assert_eq!(
            pieces_delta(&a, &b).unwrap(),
            "pieces~\n1001 2 1 3 sword 1 b\n1002 1 2 4 - 0 c\n-1000\n"
        );
        assert_eq!(pieces_delta(&b, &b), None);
    }

    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};

    /// Items as matter, slice 3b: each worn piece's line names the suit it
    /// is from (0..4, `armour::SUITS`), as the clone reads the armour.
    #[test]
    fn the_armour_lines_name_each_pieces_suit() {
        let db = crate::schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        crate::armour::choose(&db, PLAYER, crate::armour::HEAVY_PLATE).unwrap();
        crate::armour::choose(&db, CLONE, crate::armour::MAIL).unwrap();
        let text = db.read(|r| floor_frame(r)).unwrap();
        let lines: Vec<Vec<u32>> = text
            .split("armour\n")
            .nth(1)
            .unwrap()
            .split("stand\n")
            .next()
            .unwrap()
            .lines()
            .map(|l| l.split(' ').map(|w| w.parse().unwrap()).collect())
            .collect();
        assert_eq!(lines.iter().filter(|l| l[0] == PLAYER).count(), crate::armour::PIECES);
        assert!(lines.iter().all(|l| l.len() == 4));
        assert!(lines.iter().filter(|l| l[0] == PLAYER).all(|l| l[3] == crate::armour::HEAVY_PLATE as u32));
        assert!(lines.iter().filter(|l| l[0] == CLONE).all(|l| l[3] == crate::armour::MAIL as u32));
    }

    /// The armour stand (6d): the `stand` block names each piece hanging
    /// on each body's own stand; a piece taken leaves it; a piece never
    /// worn is sent its voxels made new, and the same as it has once worn.
    #[test]
    fn the_stand_lines_and_a_fresh_pieces_voxels() {
        use crate::armour::{self, CLOTH, HELMET, LIGHT_PLATE, STAND_FIRST};
        let db = crate::schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let stand = |db: &fold3::schema::Db<crate::schema::Arena>| -> Vec<Vec<u32>> {
            let text = db.read(|r| floor_frame(r)).unwrap();
            // (the bow, ranged slice 1: the `arrows` block after it; the
            // TAB doll, bodies 5: the `shed` block between)
            let after = text.split("stand\n").nth(1).unwrap();
            let block = after.split("shed\n").next().unwrap().split("arrows\n").next().unwrap();
            block.lines().map(|l| l.split(' ').map(|w| w.parse().unwrap()).collect()).collect()
        };
        let lines = stand(&db);
        assert_eq!(lines.iter().filter(|l| l[0] == PLAYER).count(), 56);
        assert_eq!(lines.iter().filter(|l| l[0] == CLONE).count(), 56);
        assert!(lines.iter().all(|l| l.len() == 4 && l[1] >= STAND_FIRST && (1..=4).contains(&l[2])));
        let helmet = lines.iter().find(|l| l[0] == PLAYER && l[2] == LIGHT_PLATE as u32 && l[3] == HELMET as u32).unwrap()[1];
        let made = db.read(|r| armour::fresh_of(r, helmet)).unwrap().unwrap();
        assert!(!made.is_empty());
        armour::don(&db, PLAYER, LIGHT_PLATE, HELMET).unwrap();
        let lines = stand(&db);
        assert_eq!(lines.iter().filter(|l| l[0] == PLAYER).count(), 55);
        assert!(!lines.iter().any(|l| l[1] == helmet));
        assert_eq!(db.read(|r| crate::items::voxels_of(r, helmet)).unwrap(), made);
        assert_eq!(db.read(|r| armour::fresh_of(r, helmet)).unwrap(), None);
        // (the sends: every fresh piece once, then only what changes)
        let mut sent = Arc::default();
        let mut sends = Vec::new();
        db.read(|r| fresh_sends(r, &mut sends, &mut sent, &Default::default())).unwrap();
        assert_eq!(sends.len(), 111);
        assert!(sends.windows(2).all(|pair| pair[0].0 < pair[1].0));
        // Worn damage should not resend the stand. A touched piece on
        // that same stand still replaces its empty placeholder.
        let mut worn = vec![(helmet, made.clone())];
        db.read(|r| fresh_sends(r, &mut worn, &mut sent, &[helmet].into())).unwrap();
        assert_eq!(worn, vec![(helmet, made)]);
        let fresh = sends[0].0;
        let mut touched = vec![(fresh, Vec::new())];
        db.read(|r| fresh_sends(r, &mut touched, &mut sent, &[fresh].into())).unwrap();
        assert_eq!(touched, sends[..1]);
        let mut again = Vec::new();
        db.read(|r| fresh_sends(r, &mut again, &mut sent, &Default::default())).unwrap();
        assert!(again.is_empty());
        armour::don(&db, PLAYER, CLOTH, HELMET).unwrap();
        db.read(|r| fresh_sends(r, &mut again, &mut sent, &Default::default())).unwrap();
        // (the cloth helmet is worn: its id is no fresh piece now, sent as stored)
        assert_eq!(again.len(), 1);
        assert!(!again[0].1.is_empty());
    }
}
