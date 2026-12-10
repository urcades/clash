//! One browser's WebSocket: the full state on connect, then every change.

use std::collections::BTreeMap;
use std::net::TcpStream;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use fold3::schema::{Change, Db, Subscription};
use kit::ws::{Frame, Message, Offer, Outbox, Socket};

use crate::anatomy::TORSO;
use crate::rate::Rate;
use crate::schema::{
    Arena, ArenaRead, BodyId, Death, ItemId, Place, RACK_PLACES, Tissue, VoxelKey, VoxelRow,
    is_loose,
};
use crate::wire::{self, ClientMsg};
use crate::{anatomy, arms, bodies, caps, guard, paint, rack, strike, tuning};

/// How often a forwarding thread looks up from its subscription to see
/// whether the socket has closed.
const POLL: Duration = Duration::from_millis(200);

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
fn pieces_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.pieces.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::pieces(&rows))
}

/// The `wounds` frame for every wound, as committed in `r`.
fn wounds_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.wounds.iter().collect::<fold3::Result<Vec<_>>>()?;
    // (the bow, slice 3: the wounds an arrow is lodged in)
    let mut plugged = std::collections::BTreeSet::new();
    let mut bodies: Vec<BodyId> = rows.iter().map(|((b, _), _)| *b).collect();
    bodies.dedup();
    for body in bodies {
        let wounds = crate::wounds::of(r, body)?;
        for seq in crate::lodged::plugged(r, body, &wounds)? {
            plugged.insert((body, seq));
        }
    }
    Ok(wire::wounds_plugged(&rows, &plugged))
}

/// The `breaks` frame for every broken limb segment, as committed in `r`.
fn breaks_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows = r.breaks.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(wire::breaks(&rows))
}

/// The `holds` frame for every held item, then every stowed one (stage
/// 3D-4), as committed in `r`. A hold whose item has no row names the
/// weapon `-`.
fn holds_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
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
    Ok(frame)
}

/// The `rack` frame: what lies on each rack place, as committed in `r`.
fn rack_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut places: [Option<(ItemId, String)>; RACK_PLACES as usize] =
        std::array::from_fn(|_| None);
    for row in r.items.iter() {
        let (item, row) = row?;
        if let Place::Rack(place) = row.at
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

/// What a forwarding thread waits on: one subscription, or two.
trait Wake: Send + 'static {
    /// Wait up to `POLL` for a commit; `Ok(true)` if any came (and take
    /// every one queued behind it), `Err` once the database is gone.
    fn wait(&self) -> Result<bool, ()>;
}

impl<T: Send + 'static> Wake for Subscription<T> {
    fn wait(&self) -> Result<bool, ()> {
        match self.recv_timeout(POLL) {
            Ok(Some(_)) => {
                while let Ok(Some(_)) = self.try_recv() {}
                Ok(true)
            }
            Ok(None) => Ok(false),
            Err(_) => Err(()),
        }
    }
}

/// Wakes on either subscription: waits on the first, and at each wake-up
/// also takes what the second has queued, so a commit to the second alone
/// is seen within `POLL`.
impl<A: Send + 'static, B: Send + 'static> Wake for (Subscription<A>, Subscription<B>) {
    fn wait(&self) -> Result<bool, ()> {
        let mut woke = self.0.wait()?;
        loop {
            match self.1.try_recv() {
                Ok(Some(_)) => woke = true,
                Ok(None) => break,
                Err(_) => return Err(()),
            }
        }
        Ok(woke)
    }
}

/// Wakes on any of three subscriptions (blood, slice 4: the organs frame),
/// as the pair does.
impl<A: Send + 'static, B: Send + 'static, C: Send + 'static> Wake for (Subscription<A>, Subscription<B>, Subscription<C>) {
    fn wait(&self) -> Result<bool, ()> {
        let mut woke = self.0.wait()?;
        loop {
            match (self.1.try_recv(), self.2.try_recv()) {
                (Ok(None), Ok(None)) => break,
                (Ok(_), Ok(_)) => woke = true,
                _ => return Err(()),
            }
        }
        Ok(woke)
    }
}

/// Send a whole text frame again, re-read by `read`, each time `sub`
/// commits, but only when it differs from the last one sent on this
/// connection (`last`, at first the one sent on connect). Stops when
/// `closed` is set, the outbox or the database is gone, or a read fails
/// (after an error frame naming `what`).
fn forward_frame(
    sub: impl Wake,
    db: Arc<Db<Arena>>,
    out: Outbox,
    closed: Arc<AtomicBool>,
    mut last: String,
    read: fn(&ArenaRead<'_>) -> fold3::Result<String>,
    what: &'static str,
) {
    crate::place::spawn(move || {
        while !closed.load(Ordering::Relaxed) {
            match sub.wait() {
                Ok(true) => match db.read(read) {
                    Ok(frame) if frame == last => {}
                    Ok(frame) => {
                        if !out.text(&frame) {
                            return;
                        }
                        last = frame;
                    }
                    Err(e) => {
                        error(&out, &format!("could not read {what}: {e}"));
                        return;
                    }
                },
                Ok(false) => {}
                Err(()) => break,
            }
        }
    });
}

/// Persistence: the loose bodies after connecting, as changes. A `pieces`
/// frame's lines keyed by their id (the first word).
fn piece_lines(frame: &str) -> BTreeMap<String, String> {
    frame
        .lines()
        .skip(1)
        .filter_map(|l| Some((l.split(' ').next()?.to_string(), l.to_string())))
        .collect()
}

/// The `pieces~` frame between two keyed sets of `pieces` lines: each line
/// new or changed whole, then `-<id>` for each id gone; `None` when nothing
/// differs. The browser applies it to the whole it holds.
pub(crate) fn pieces_delta(last: &BTreeMap<String, String>, now: &BTreeMap<String, String>) -> Option<String> {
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

/// [`forward_frame`] for `pieces`, sending [`pieces_delta`]s.
fn forward_pieces(sub: impl Wake, db: Arc<Db<Arena>>, out: Outbox, closed: Arc<AtomicBool>, first: String) {
    crate::place::spawn(move || {
        let mut last = piece_lines(&first);
        while !closed.load(Ordering::Relaxed) {
            match sub.wait() {
                Ok(true) => match db.read(pieces_frame) {
                    Ok(frame) => {
                        let now = piece_lines(&frame);
                        if let Some(delta) = pieces_delta(&last, &now) {
                            if !out.text(&delta) {
                                return;
                            }
                            last = now;
                        }
                    }
                    Err(e) => {
                        error(&out, &format!("could not read pieces: {e}"));
                        return;
                    }
                },
                Ok(false) => {}
                Err(()) => break,
            }
        }
    });
}

/// The arena, slices 4-5: the `blocks` frame, every changed block of the
/// place (`<block> <level> <drop_mm>` lines; bare when none: `R`).
/// (Hazards, slice 2) the `water` frame now (`water::frame`).
fn water_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    crate::water::frame(r, now_ms())
}

/// (Hazards, slice 4) the `mech` frame now (`mech::frame`).
fn mech_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    crate::mech::frame(r, now_ms())
}

fn blocks_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let changes = r.place_changes.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(format!("blocks\n{}", crate::place::changes_lines(&changes)))
}

/// Items as matter, slice 1: the `floor` frame (each item lying loose).
fn floor_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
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
            _ => {}
        }
    }
    rows.sort_unstable();
    worn.sort_unstable();
    hung.sort_unstable();
    // (the bow, ranged slice 1: every arrow, last)
    let arrows = crate::shot::arrows(r)?;
    // (bodies, slice 5: each loose armour piece's piece, before the arrows)
    let shed = r.shed.iter().collect::<fold3::Result<Vec<_>>>()?;
    Ok(format!("{}{}{}{}{}", wire::floor(&rows), wire::armour(&worn), wire::stand(&hung), wire::shed(&shed), wire::arrows(&arrows)))
}

/// The armour stand (6d): each stand piece sent as made new, by item, with
/// what it was made as (its body, suit, piece and that body's shape).
type FreshSent = std::collections::HashMap<ItemId, (BodyId, u8, u8, [i32; 5])>;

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
/// whole item (or one gone).
fn worn_frame(r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Option<String>> {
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
    let json = Json::Obj(vec![("end_mm".to_string(), end), ("parts".to_string(), parts)]);
    Ok(Some(format!("worn\n{item} {}", json.to_string())))
}

/// The armour stand (6d): add to `sends` the voxels of every piece on a
/// stand that has none stored, made new ([`crate::armour::fresh`]), where
/// `sent` does not have it as it is now (or `touched` sent it empty); and
/// an item `sent` had that is no longer such a piece, with the voxels it
/// has now (none: gone), unless `sends` has it already.
fn fresh_sends(
    r: &ArenaRead<'_>,
    sends: &mut Vec<(ItemId, Vec<crate::schema::ItemVoxel>)>,
    sent: &mut FreshSent,
    touched: &std::collections::BTreeSet<ItemId>,
) -> fold3::Result<()> {
    let mut now: FreshSent = std::collections::HashMap::new();
    for row in r.items.range(crate::armour::STAND_FIRST..) {
        let (item, i) = row?;
        if let Place::Stand { body, suit, piece } = i.at
            && r.item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_none()
        {
            let shape = crate::growth::formed(r, body)?.shape_key();
            now.insert(item, (body, suit, piece, shape));
        }
    }
    let mut shapes: std::collections::HashMap<BodyId, crate::build::Build> = std::collections::HashMap::new();
    let mut fresh: Vec<(ItemId, Vec<crate::schema::ItemVoxel>)> = Vec::new();
    let mut ids: Vec<ItemId> = now.keys().copied().collect();
    ids.sort_unstable();
    for item in ids {
        let what = now[&item];
        if sent.get(&item) == Some(&what) && !touched.contains(&item) {
            continue;
        }
        let (body, suit, piece, _) = what;
        let build = match shapes.get(&body) {
            Some(b) => *b,
            None => {
                let b = crate::growth::formed(r, body)?;
                shapes.insert(body, b);
                b
            }
        };
        fresh.push((item, crate::armour::fresh(&build, suit, piece)));
    }
    let mut gone: Vec<ItemId> = sent.keys().filter(|k| !now.contains_key(k)).copied().collect();
    gone.sort_unstable();
    for item in gone {
        if !sends.iter().any(|(i, _)| *i == item) {
            sends.push((item, crate::items::voxels_of(r, item)?));
        }
    }
    // (a fresh piece's voxels after any empty send of its id this round)
    sends.retain(|(i, _)| !now.contains_key(i));
    sends.extend(fresh.into_iter());
    *sent = now;
    Ok(())
}

/// Items as matter, slice 1: what a browser that has asked for items
/// (`want`) gets: every item's voxels (frame 5) and the `floor` frame when
/// it asks (`all`, set by its `items` line), then an item's again, whole,
/// whenever any of its voxels changes, and `floor` whenever it differs from
/// the last sent. One thread sends them all, each read when it is sent, so
/// the last frame for an item is never older than the one before it.
fn forward_items(
    voxels_sub: Subscription<((ItemId, u16), Change<crate::schema::ItemVoxel>)>,
    items_sub: Subscription<(ItemId, Change<crate::schema::ItemRow>)>,
    db: Arc<Db<Arena>>,
    out: Outbox,
    closed: Arc<AtomicBool>,
    want: Arc<AtomicBool>,
    all: Arc<AtomicBool>,
) {
    crate::place::spawn(move || {
        let mut last_floor: Option<String> = None;
        let mut fresh_sent: FreshSent = std::collections::HashMap::new();
        while !closed.load(Ordering::Relaxed) {
            let mut touched = std::collections::BTreeSet::new();
            let mut moved = false;
            match voxels_sub.recv_timeout(POLL) {
                Ok(Some(c)) => touched.extend(c.changes.into_iter().map(|(k, _)| k.0)),
                Ok(None) => {}
                Err(_) => break,
            }
            loop {
                match voxels_sub.try_recv() {
                    Ok(Some(c)) => touched.extend(c.changes.into_iter().map(|(k, _)| k.0)),
                    Ok(None) => break,
                    Err(_) => return,
                }
            }
            loop {
                match items_sub.try_recv() {
                    Ok(Some(_)) => moved = true,
                    Ok(None) => break,
                    Err(_) => return,
                }
            }
            if !want.load(Ordering::Acquire) {
                continue;
            }
            let everything = all.swap(false, Ordering::AcqRel);
            let read = db.read(|r| -> fold3::Result<_> {
                let mut sends = if everything {
                    crate::items::all(r)?
                } else {
                    let mut v = Vec::new();
                    for item in &touched {
                        v.push((*item, crate::items::voxels_of(r, *item)?));
                    }
                    v
                };
                // (the armour stand, 6d: a piece on a stand never worn has
                // no stored voxels; it is sent its voxels made new, once
                // for each body, suit, piece and shape its id is)
                if everything {
                    fresh_sent.clear();
                }
                if everything || moved || !touched.is_empty() {
                    fresh_sends(r, &mut sends, &mut fresh_sent, &touched)?;
                }
                let floor = if everything || moved || last_floor.is_none() {
                    Some(floor_frame(r)?)
                } else {
                    None
                };
                // (weapon damage, slice 2: what is left of each weapon
                // sent, for the browser to swing, reach and weigh)
                let mut worn = Vec::new();
                for (item, _) in &sends {
                    if let Some(f) = worn_frame(r, *item)? {
                        worn.push(f);
                    }
                }
                Ok((sends, floor, worn))
            });
            let (sends, floor, worn) = match read {
                Ok(x) => x,
                Err(e) => {
                    error(&out, &format!("could not read the items: {e}"));
                    return;
                }
            };
            for (item, voxels) in sends {
                if !out.send(&Frame::Binary(wire::item_voxels(item, &voxels))) {
                    return;
                }
            }
            for f in worn {
                if !out.text(&f) {
                    return;
                }
            }
            if let Some(f) = floor {
                if everything || last_floor.as_ref() != Some(&f) {
                    if !out.text(&f) {
                        return;
                    }
                    last_floor = Some(f);
                }
            }
        }
    });
}

/// The `caps` frame for every body that is not a piece or item, as
/// committed in `r`.
fn caps_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut lines = Vec::new();
    for body in r.bodies.iter() {
        let (body, _) = body?;
        if is_loose(body) {
            continue;
        }
        let (parts, held) = caps::read(r, body)?;
        lines.push((body, parts, held, lungs_pm(r, body)?));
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
fn eyes_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    eyes_frame_at(r, now_ms())
}

/// The `figures` frame: the standing bodies' figures and weights.
fn figures_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::figures(&crate::build::frame_rows(r)?))
}

/// The `kind` frame (creatures 1a): each body's kind and form.
fn kind_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::kinds(&crate::build::kind_rows(r)?))
}

/// The `blood` frame (blood, slice 1).
fn blood_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::blood(&crate::blood::frame_rows(r)?))
}

/// The `pain` frame (blood, slice 3), timed by the wall clock now.
fn pain_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::pain(&crate::pain::frame_rows(r, now_ms())?))
}

/// The `organs` frame (blood, slice 4), timed by the wall clock now.
fn organs_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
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

fn death_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let rows: Vec<(BodyId, Death)> = r.deaths.iter().collect::<fold3::Result<_>>()?;
    Ok(wire::death(&rows))
}

/// Serve one WebSocket until it closes. Blocks the calling thread.
pub fn run(db: Arc<Db<Arena>>, stream: TcpStream, offer: &Offer) {
    run_in(db, stream, offer, None);
}

/// (Deathmatch, slice 3) A page of the match, `who` (which joined): the
/// duel's session on the match's store, in its place, playing its own
/// body only (`dm::acting`), the duel-only lines refused, its body's
/// reports kept and checked, blows checked against where their targets
/// were (`dm::Match::check_blow`).
/// (Slice 4) `key`: the bots' helper's socket, which plays every bot body.
pub fn run_dm(m: Arc<crate::dm::Match>, who: &str, key: Option<&str>, stream: TcpStream, offer: &Offer) {
    let _here = m.here();
    run_in(m.db().clone(), stream, offer, Some((m, who.to_string(), key.map(str::to_string))));
}

fn run_in(db: Arc<Db<Arena>>, stream: TcpStream, offer: &Offer, dm: Option<(Arc<crate::dm::Match>, String, Option<String>)>) {
    let Ok(sock) = Socket::accept(stream, offer) else {
        return;
    };
    let out = sock.outbox();
    // (deathmatch, slice 3) the page's seat: its body, held until the
    // socket closes
    let seat = match dm {
        Some((m, who, key)) => match key.map_or_else(|| m.attach(&who, out.clone()), |k| m.attach_host(&k, out.clone())) {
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
    if let Err(e) = crate::shot::land_flying(&db) {
        error(&out, &format!("could not land the arrows: {e}"));
    }

    // Subscriptions and snapshot come from one read, so a commit lands in
    // exactly one of them (a subscription starts after the snapshot's epoch).
    let setup = db.read(|r| -> fold3::Result<_> {
        let voxel_sub = r.voxels.subscribe();
        let tuning_sub = r.tuning.subscribe();
        let caps_sub = r.caps.subscribe();
        let parts_sub = r.part_works.subscribe();
        // the lung share in the caps frame moves with the intact counts
        let intact_sub = r.intact.subscribe();
        let pieces_sub = r.pieces.subscribe();
        // (the bow, slice 3: and `items`: an arrow lodged in a wound, or
        // pulled from it, changes its line)
        let wounds_sub = (r.wounds.subscribe(), r.items.subscribe());
        // `holds` names each item's weapon, so it follows `items` too
        let holds_sub = (r.holds.subscribe(), r.items.subscribe());
        let items_sub = r.items.subscribe();
        let breaks_sub = r.breaks.subscribe();
        let shut_sub = r.shut.subscribe();
        let deaths_sub = r.deaths.subscribe();
        // (blood, slice 1) the frame names who is undead, from `profiles`
        let blood_sub = (r.blood.subscribe(), r.profiles.subscribe());
        // (slice 3) pain follows its rows and the wounds (their ache)
        let pain_sub = (r.pains.subscribe(), r.wounds.subscribe(), r.items.subscribe());
        // (slice 4) retching and breath follow their rows and the wounds
        let organs_sub = (r.retches.subscribe(), r.breaths.subscribe(), r.wounds.subscribe());
        // a body's figures are kept in `tuning`, its weight in `baseline`
        let figures_sub = (r.tuning.subscribe(), r.baseline.subscribe());
        // (items as matter: an item's voxels, and where items lie, for a
        // browser that asks)
        let item_voxels_sub = (r.item_voxels.subscribe(), r.items.subscribe());
        // (the arena, slices 4-5: what a fight has changed of the place)
        let blocks_sub = r.place_changes.subscribe();
        // (hazards, slice 2: the water's levels and the sluice; each body's
        // density, by what it is made of, holds and wears)
        let water_sub = (r.water.subscribe(), r.sluice.subscribe());
        let float_sub = (r.items.subscribe(), r.intact.subscribe());
        // (hazards, slice 4: the mechanisms' motions)
        let mech_sub = r.mechs.subscribe();
        // (creatures 1a: each body's make, from `profiles`; a corpse's
        // comes and goes with its body row)
        let kind_sub = (r.profiles.subscribe(), r.bodies.subscribe());
        let mut by_body: BTreeMap<BodyId, Vec<(VoxelKey, VoxelRow)>> = BTreeMap::new();
        for body in r.bodies.iter() {
            by_body.insert(body?.0, Vec::new());
        }
        for voxel in r.voxels.iter() {
            let (key, row) = voxel?;
            by_body.entry(key.body).or_default().push((key, row));
        }
        Ok((
            (
                voxel_sub, tuning_sub, caps_sub, parts_sub, intact_sub, pieces_sub, wounds_sub,
                holds_sub, items_sub, breaks_sub, shut_sub, deaths_sub, figures_sub, blood_sub,
                pain_sub, organs_sub, item_voxels_sub, blocks_sub, water_sub, float_sub, mech_sub,
                kind_sub,
            ),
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
    });
    let (
        (
            voxel_sub,
            tuning_sub,
            caps_sub,
            parts_sub,
            intact_sub,
            pieces_sub,
            wounds_sub,
            holds_sub,
            items_sub,
            breaks_sub,
            shut_sub,
            deaths_sub,
            figures_sub,
            blood_sub,
            pain_sub,
            organs_sub,
            item_voxels_sub,
            blocks_sub,
            water_sub,
            float_sub,
            mech_sub,
            kind_sub,
        ),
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
        out.send(&Frame::Binary(wire::snapshot(*body, voxels)));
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

    // Each forwarder polls with a timeout and stops when `closed` is set
    // (the reading loop below ended), when its outbox is gone, or when the
    // database is.
    let closed = Arc::new(AtomicBool::new(false));
    {
        let (out, closed) = (out.clone(), closed.clone());
        crate::place::spawn(move || {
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
    // The pieces, wounds, holds and rack frames are re-read whole when their
    // table commits and sent only if they differ from the last one sent
    // here (`holds` follows `holds` and `items`, `rack` follows `items`).
    // (persistence: the pieces as changes only, so a floor kept full of
    // items and debris costs a commit only its own lines)
    forward_pieces(pieces_sub, db.clone(), out.clone(), closed.clone(), pieces_now);
    forward_frame(
        holds_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        holds_now,
        holds_frame,
        "holds",
    );
    forward_frame(
        items_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        rack_now,
        rack_frame,
        "the rack",
    );
    // (the arena, slices 4-5: every change to the place, whole, each time
    // the table commits; both pages are sent it)
    forward_frame(
        blocks_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        blocks_now,
        blocks_frame,
        "the place",
    );
    // (hazards, slice 2: the levels when the sluice moves; the densities
    // when what a body holds or is made of changes)
    forward_frame(water_sub, db.clone(), out.clone(), closed.clone(), water_now, water_frame, "the water");
    // (hazards, slice 3) the fire: ticked by the server a step at a time
    // (`fire::tick`, from its clock, so two pages on one arena do not tick
    // it twice), and its frame sent when it differs from the last sent
    {
        let (out, closed, db) = (out.clone(), closed.clone(), db.clone());
        let mut last = fire_now;
        crate::place::spawn(move || {
            while !closed.load(Ordering::Relaxed) {
                std::thread::sleep(std::time::Duration::from_millis(crate::fire::STEP_MS));
                if db.read(crate::fire::active).unwrap_or(false)
                    && let Err(e) = crate::fire::tick(&db, now_ms())
                {
                    error(&out, &e);
                }
                // (armour, finished: the stands refill on their own)
                if let Err(e) = crate::armour::restock(&db, now_ms()) {
                    error(&out, &format!("could not refill the stands: {e}"));
                }
                match db.read(|r| crate::fire::frame(r, now_ms())) {
                    Ok(frame) if frame == last => {}
                    Ok(frame) => {
                        if !out.text(&frame) {
                            return;
                        }
                        last = frame;
                    }
                    Err(_) => return,
                }
            }
        });
    }
    // (weather, slice 1) the grid: stepped by the server from its clock
    // (`grid::tick`; two pages on one arena do not step it twice); this
    // page is sent the whole grid first and again when it is loaded anew
    // (`R`) or the page asks (`grid-sync`), then the changes made (`gridc`),
    // the clock each second (`gridt`) and the sums (`gridh`)
    let grid_sync = Arc::new(AtomicBool::new(true));
    {
        let (out, closed, db, sync) = (out.clone(), closed.clone(), db.clone(), grid_sync.clone());
        crate::place::spawn(move || {
            let (mut generation, mut seq, mut summed, mut ticks) = (0u64, 0u64, 0u64, 0u64);
            while !closed.load(Ordering::Relaxed) {
                std::thread::sleep(std::time::Duration::from_millis(crate::grid::STEP_MS));
                if let Err(e) = crate::grid::tick(&db, now_ms()) {
                    error(&out, &e);
                    continue;
                }
                let Ok(h) = crate::grid::host(&db) else { continue };
                let mut lines: Vec<String> = Vec::new();
                {
                    let h = h.lock().unwrap_or_else(|e| e.into_inner());
                    if h.generation != generation || sync.swap(false, Ordering::Relaxed) {
                        generation = h.generation;
                        seq = h.seq;
                        summed = h.grid.step;
                        lines.push(h.grid.frame());
                        lines.push(format!("gridt {}", h.grid.step));
                    } else {
                        for (n, line) in &h.changes {
                            if *n > seq {
                                lines.push(line.clone());
                            }
                        }
                        seq = h.seq;
                        for (st, sum) in &h.hashes {
                            if *st > summed {
                                lines.push(format!("gridh {st} {sum}"));
                                summed = *st;
                            }
                        }
                        if ticks.is_multiple_of(20) {
                            lines.push(format!("gridt {}", h.grid.step));
                        }
                    }
                }
                ticks += 1;
                for line in lines {
                    if !out.text(&line) {
                        return;
                    }
                }
            }
        });
    }
    forward_frame(float_sub, db.clone(), out.clone(), closed.clone(), float_now, crate::water::float_frame, "the floats");
    // (weather, slice 9) the run's weather and hour; sent again whenever
    // the run's row changes (a draw, a bout, the test aid)
    match db.read(|r| -> fold3::Result<_> { Ok((r.run_weather.subscribe(), crate::weather::frame(r)?)) }) {
        Ok((sub, now)) => {
            out.text(&now);
            forward_frame(sub, db.clone(), out.clone(), closed.clone(), now, crate::weather::frame, "the run's weather");
        }
        Err(e) => error(&out, &format!("could not read the run's weather: {e}")),
    }
    forward_frame(mech_sub, db.clone(), out.clone(), closed.clone(), mech_now, mech_frame, "the mechanisms");
    forward_frame(
        breaks_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        breaks_now,
        breaks_frame,
        "breaks",
    );
    forward_frame(
        shut_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        eyes_now,
        eyes_frame,
        "eyes",
    );
    forward_frame(
        deaths_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        death_now,
        death_frame,
        "deaths",
    );
    forward_frame(
        figures_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        figures_now,
        figures_frame,
        "figures",
    );
    forward_frame(
        kind_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        kind_now,
        kind_frame,
        "kind",
    );
    forward_frame(
        blood_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        blood_now,
        blood_frame,
        "blood",
    );
    forward_frame(
        organs_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        organs_now,
        organs_frame,
        "organs",
    );
    forward_frame(
        pain_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        pain_now,
        pain_frame,
        "pain",
    );
    forward_frame(
        wounds_sub,
        db.clone(),
        out.clone(),
        closed.clone(),
        wounds_now,
        wounds_frame,
        "wounds",
    );
    {
        let (out, closed, db) = (out.clone(), closed.clone(), db.clone());
        crate::place::spawn(move || {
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
    {
        // The caps frame carries `part_works`, `caps` and the lung share
        // (from `intact`) for every body that is not loose
        // (`schema::is_loose`, by id, so a body never turns loose). It
        // waits on `caps` and, at each wake-up, also takes what
        // `part_works` and `intact` have queued, so a change to either
        // alone goes out within POLL.
        // A frame goes out only when it differs from the last one sent on
        // this connection, so a commit seen on both subscriptions, or one
        // that moves the views but not what the frame shows, sends nothing
        // new.
        let (out, closed, db) = (out.clone(), closed.clone(), db.clone());
        crate::place::spawn(move || {
            let mut last = caps_now;
            while !closed.load(Ordering::Relaxed) {
                let mut woke = match caps_sub.recv_timeout(POLL) {
                    Ok(c) => c.is_some(),
                    Err(_) => break,
                };
                loop {
                    match (
                        caps_sub.try_recv(),
                        parts_sub.try_recv(),
                        intact_sub.try_recv(),
                    ) {
                        (Ok(None), Ok(None), Ok(None)) => break,
                        (Ok(_), Ok(_), Ok(_)) => woke = true,
                        _ => return,
                    }
                }
                if !woke {
                    continue;
                }
                match db.read(caps_frame) {
                    Ok(frame) if frame == last => {}
                    Ok(frame) => {
                        if !out.text(&frame) {
                            return;
                        }
                        last = frame;
                    }
                    Err(e) => {
                        error(&out, &format!("could not read capabilities: {e}"));
                        return;
                    }
                }
            }
        });
    }

    // (items as matter: sent once this browser asks, `items`)
    let items_want = Arc::new(AtomicBool::new(false));
    let items_all = Arc::new(AtomicBool::new(false));
    forward_items(
        item_voxels_sub.0,
        item_voxels_sub.1,
        db.clone(),
        out.clone(),
        closed.clone(),
        items_want.clone(),
        items_all.clone(),
    );

    let mut rolls = Rolls::new();
    let mut paint_rate = Rate::per_second(paint::MAX_PER_SECOND);
    // (slice 2) each body its own: the player's posture changes are said
    // too, and must not crowd out the clone's
    let mut stance_rate = Rate::per_second(bodies::STANCES_PER_SECOND);
    let mut player_stance_rate = Rate::per_second(bodies::STANCES_PER_SECOND);
    let mut fall_rate = Rate::per_second(crate::fall::PER_SECOND);
    let mut swap_rate = Rate::per_second(rack::SWAPS_PER_SECOND);
    // (weapon damage, slice 7) when each body last honed or mended
    let mut tended: std::collections::HashMap<(BodyId, bool), u64> = std::collections::HashMap::new();
    let mut grip_rate = Rate::per_second(rack::GRIPS_PER_SECOND);
    let mut stone_rate = Rate::per_second(crate::stone::PER_SECOND);
    // (fix 8, 2026-12-09: a swing's blow on the place has its own limit, so
    // a weapon leaned on a wall, which meets it every frame, never uses up
    // the blows' lines)
    let mut blow_rate = Rate::per_second(crate::stone::PER_SECOND);
    let mut eye_rate = Rate::per_second(bodies::EYES_PER_SECOND);
    let mut guard_rate = Rate::per_second(guard::PER_SECOND);
    let mut spawn_rate = Rate::per_second(crate::respawn::PER_SECOND);
    // (deathmatch, slice 2: the extra fighters' lines)
    let mut fighter_rate = Rate::per_second(crate::fighters::PER_SECOND);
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
    let lines = read_apart(sock);
    while let Ok((came, msg)) = lines.recv() {
        let Message::Text(line) = msg else { continue };
        let at_ms = now_ms().saturating_sub(u64::try_from(came.elapsed().as_millis()).unwrap_or(0));
        // (deathmatch, slice 3) its body's pose, and its round trip
        if let Some(seat) = &seat {
            // (slice 5: a page whose body was made anew is loading again)
            if seat.m.stale(seat.body, seat.conn) {
                continue;
            }
            if let Some(rest) = line.strip_prefix("dm-at ") {
                let ints: Result<Vec<i64>, _> = rest.split_whitespace().map(str::parse::<i64>).collect();
                // (slice 4: the bots' helper names the body first)
                let (body, ints) = match ints {
                    Ok(v) if seat.host && !v.is_empty() => (BodyId::try_from(v[0]).unwrap_or(0), Ok(v[1..].to_vec())),
                    other => (seat.body, other),
                };
                if !seat.plays(body) {
                    continue;
                }
                match ints.map_err(|_| "a dm-at line is a pose's integers".to_string()).and_then(|v| crate::pose::parse_pose(&v)) {
                    Ok(pose) => {
                        if let Err(back) = seat.m.report(body, pose, at_ms) {
                            if seat.host {
                                out.text(&format!("dm-back\n{} {} {} {body}", back[0], back[1], back[2]));
                            } else {
                                out.text(&format!("dm-back\n{} {} {}", back[0], back[1], back[2]));
                            }
                        }
                    }
                    Err(e) => error(&out, &format!("dm-at: {e}")),
                }
                continue;
            }
            if let Some(rest) = line.strip_prefix("dm-pong ") {
                if let Ok(t) = rest.trim().parse::<u64>() {
                    seat.m.pong(seat.body, t, at_ms);
                }
                continue;
            }
        }
        // a strike's, a rest's, a paint's, a stance's, a swap's, a put's, a
        // grip's, an eye's or a guard's refusal is labelled, so the client
        // can tell it apart as the answer to what it sent
        let label = match line.split_whitespace().next() {
            Some(
                word @ ("strike" | "live" | "fstrike" | "flive" | "rest" | "paint" | "stance" | "swap" | "put" | "stow"
                | "draw" | "grip" | "eye" | "guard" | "spawn" | "fighter" | "fighter-off" | "corpse" | "choose" | "figures" | "pulse" | "wrap"
                | "wrap-done" | "wrap-stop" | "pick" | "obsidian" | "lab" | "stone" | "suit" | "kit" | "don"
                | "nock" | "letdown" | "loose" | "shot" | "land" | "fetch" | "pull" | "pull-done" | "fire" | "reload"
                | "pull-stop" | "pull-from" | "windup" | "throw" | "fall" | "meets" | "crush" | "wet"
                | "heat" | "light" | "kindle" | "use" | "plate" | "caught" | "strip" | "strip-done"
                | "strip-stop" | "wear" | "wear-done" | "wear-stop" | "belt" | "unbelt" | "hang" | "unhang" | "hone" | "mend" | "gear" | "pack" | "unpack" | "open" | "shut" | "spend" | "yield" | "spared"),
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
                        ClientMsg::Strike(req, _) | ClientMsg::Live(req, _) | ClientMsg::Flail(req, _, _) | ClientMsg::Shot(_, req, _) => seat.m.check_blow(req.attacker, req, at_ms).map(|()| m),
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
        let shove = |s: &strike::Struck| {
            if s.shoves.is_empty() {
                return;
            }
            let poise_of = |b: BodyId| match &seat {
                Some(seat) => seat.m.poise(b),
                None => poises.get(&b).copied().unwrap_or_default(),
            };
            let rows: Vec<(BodyId, [i32; 2], bool)> = db
                .read(|r| {
                    let k = crate::push::Balance::read(r)?;
                    s.shoves
                        .iter()
                        .map(|(b, v)| {
                            let up = seat.is_some() || postures.get(*b) < crate::down::LIMP;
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
                if stone_rate.allow(came) {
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
            Ok(ClientMsg::Items) => {
                items_all.store(true, Ordering::Release);
                items_want.store(true, Ordering::Release);
                Ok(())
            }
            Ok(ClientMsg::Lineup) => {
                out.text(&wire::lineup_names());
                // (the new-game screens: and the starting kits' names)
                out.text(&crate::kits::names());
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
                for (i, (_, b)) in wire::lineup_builds().iter().enumerate() {
                    out.send(&Frame::Binary(wire::lineup(i as u32, &crate::voxels::fills_for(b))));
                }
                Ok(())
            }
            Ok(ClientMsg::Choose(name, form)) => crate::build::choose(&db, &name, form),
            // (the new-game screens: the kit chosen with the body, at Start)
            Ok(ClientMsg::Kit(n)) => crate::kits::choose(&db, n, now_ms()),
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
                strike::apply_winded(&db, &req, &winds, now_ms(), rolls.next_pm()).map(|s| {
                    // the clash first: the browser halts and gives before
                    // it reads what the blade did
                    if let Some(c) = &s.clash {
                        out.text(&wire::clash(c));
                    }
                    out.text(&wire::struck(&s));
                    shove(&s);
                })
            }
            // (the force model, slice 1: a live contact; its own reply)
            Ok(ClientMsg::Live(req, winds)) => {
                strike::apply_live(&db, &req, &winds, now_ms()).map(|s| {
                    // (slice 3: a meeting of weapons first)
                    if let Some(c) = &s.clash {
                        out.text(&wire::met(c));
                    }
                    out.text(&wire::lived(&s));
                    shove(&s);
                })
            }
            // (the flail, slice 3: a head's blow; its own reply)
            Ok(ClientMsg::Flail(req, winds, claim)) => {
                strike::apply_flail(&db, &req, &claim, &winds, now_ms()).map(|s| {
                    if let Some(c) = &s.clash {
                        out.text(&wire::met(c));
                    }
                    out.text(&wire::flailed(&s));
                    shove(&s);
                })
            }
            Ok(ClientMsg::Reset) => {
                ice_load.clear();
                fire_seen.clear();
                postures.forget(None);
                // (inventory, slice 3: and the packs laid again by the racks)
                bodies::reset(&db).and_then(|()| crate::gear::lay_packs(&db, true)).map_err(|e| e.to_string())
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
                Ok(())
            }
            Ok(ClientMsg::Stance(body, stance)) => {
                let rate = if body == bodies::PLAYER { &mut player_stance_rate } else { &mut stance_rate };
                if allow(rate, &mut extra_rates, "stance", bodies::STANCES_PER_SECOND, body, came) {
                    let posture = stance.posture;
                    bodies::set_stance(&db, body, stance).map(|()| postures.set(body, posture))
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
                if crate::place::is_ring() && spawn_rate.allow(came) {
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
                            let loadout = db
                                .read(|r| crate::respawn::random_loadout_for(r, seed, &build))
                                .map_err(|e| format!("could not draw a loadout: {e}"))?;
                            crate::respawn::spawn_suited(&db, &spawn, &loadout, &build, &suit, now_ms())?;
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
                } else if !crate::place::is_ring() && spawn_rate.allow(came) {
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
                    crate::fighters::add(&db, rolls.next_u64()).map(|(body, stance)| {
                        postures.forget(Some(body));
                        held.forget(Some(body));
                        out.text(&crate::fighters::line(body, &stance));
                    })
                } else {
                    Err("slow down".into())
                }
            }
            Ok(ClientMsg::FighterOff(body)) => {
                if fighter_rate.allow(came) {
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
            // (weather, slice 6) the bodies' warmth, answered to this page
            Ok(ClientMsg::Warm(hour, facts)) => {
                if warm_rate.allow(came) {
                    crate::cold::warm(&db, hour, &facts, now_ms()).map(|rows| {
                        out.text(&wire::warmth(&rows));
                    })
                } else {
                    Ok(())
                }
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
            Ok(ClientMsg::CloneBloodTo(pm)) => crate::blood::set_left(&db, bodies::CLONE, pm, now_ms()),
            Ok(ClientMsg::BloodTo(pm)) => crate::blood::set_left(&db, bodies::PLAYER, pm, now_ms()),
            Ok(ClientMsg::Undead(body, on)) => crate::blood::set_undead(&db, body, on),
            Ok(ClientMsg::Kind(body, kind)) => crate::creature::set_kind(&db, body, kind),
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
                crate::gun::fire(&db, &f, now_ms())
                    .map(|speed| {
                        out.text(&format!("fired\n{} {speed}", f.round));
                    })
                    .map_err(|why| format!("body {body}: {why}"))
            }
            Ok(ClientMsg::Reload(body, step)) => match step {
                wire::WRAP_START => crate::gun::reload_start(&db, body, now_ms()),
                wire::WRAP_DONE => crate::gun::reload_done(&db, body, now_ms()),
                _ => crate::gun::reload_stop(&db, body, now_ms()),
            },
            Ok(ClientMsg::Shot(arrow, req, winds)) => {
                strike::apply_shot(&db, arrow, &req, &winds, now_ms()).map(|s| {
                    out.text(&wire::shot(arrow, &s));
                    shove(&s);
                })
            }
            Ok(ClientMsg::Land(arrow, at)) => crate::throw::land(&db, arrow, at, false, now_ms()),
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
        match (result, label) {
            (Err(e), Some(label)) => error(&out, &format!("{label}: {e}")),
            (Err(e), None) => error(&out, &e),
            (Ok(()), _) => {}
        }
    }
    closed.store(true, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {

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
        let mut sent: FreshSent = std::collections::HashMap::new();
        let mut sends = Vec::new();
        db.read(|r| fresh_sends(r, &mut sends, &mut sent, &Default::default())).unwrap();
        assert_eq!(sends.len(), 111);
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
