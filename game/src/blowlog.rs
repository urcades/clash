//! Deeper cuts, slice 1: the blow log. Every committed blow (a clicked
//! swing, a live contact, a thrown thing, an arrow or a round, a flail's
//! head, a stomp, a landing), by any body, writes one line to the server's
//! log (stdout, beside the `dm:` lines), so a person reading it can see why
//! a blow did or did not take a limb: who struck whom, with what, the
//! momentum and what set it, what met it (a clash, a guard, a parry),
//! whether it landed flat, the armour it met, the voxels it took by tissue
//! and why it stopped. Behind the knob `log.blows` (on at 1000, off at 0).
//! It reads what the strike already worked out; it decides nothing.

use std::collections::HashMap;

use crate::anatomy::PARTS;
use crate::schema::{ArenaRead, Attack, BodyId, Tissue, VoxelKey, VoxelRow, Weapon};
use crate::strike::{ArmourHit, Effect, Knobs, Outcome, Request, Worn};

/// What set a clicked blow's force, each per mille (1000: no change): the
/// attacker's wind (its strength at that wind), pain, an opened target, its
/// build's drive, an arrow lodged in its arm, a blow from the ground, a
/// blow on a body down on the floor.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Force {
    pub wind: i64,
    pub pain: i64,
    pub opened: i64,
    pub build: i64,
    pub lodged: i64,
    pub ground: i64,
    pub downed: i64,
}

impl Default for Force {
    fn default() -> Force {
        Force { wind: 1000, pain: 1000, opened: 1000, build: 1000, lodged: 1000, ground: 1000, downed: 1000 }
    }
}

/// The held weapon a blow met: whose, which, how it was held (a parry, a
/// guard, a swing, a carried weapon, a chain's wrap), the blow and what the
/// weapon brought (thousandths), and what came of it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Met {
    pub defender: BodyId,
    pub weapon: String,
    pub how: &'static str,
    pub blow: i64,
    pub brought: i64,
    pub result: String,
}

/// Whether blows are logged (`log.blows`).
pub fn on(r: &ArenaRead<'_>) -> fold3::Result<bool> {
    Ok(crate::tuning::value_in(r, "log.blows")? > 0)
}

#[cfg(test)]
thread_local! {
    /// The lines this thread wrote, for tests.
    pub static WRITTEN: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Write one line to the log.
pub fn write(line: &str) {
    println!("blow: {line}");
    #[cfg(test)]
    WRITTEN.with(|w| w.borrow_mut().push(line.to_string()));
}

/// A per mille figure as a share, `30%`.
pub fn share(pm: i64) -> String {
    format!("{}%", (pm + 5).div_euclid(10))
}

/// A per mille figure as a factor, `x0.95`.
fn times(pm: i64) -> String {
    let v = (pm.max(0) + 5) / 10;
    format!("x{}.{:02}", v / 100, v % 100)
}

/// Thousandths as whole units.
fn units(pm: i64) -> i64 {
    pm.div_euclid(1000)
}

/// A body's name: its seat's in a deathmatch (a bot marked), else the
/// player, the clone, a piece or a body by number.
pub fn who(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<String> {
    if let Some(seat) = r.dm_seats.get(&body)? {
        let name = if seat.name.is_empty() { format!("body {body}") } else { seat.name.clone() };
        return Ok(if seat.bot > 0 { format!("{name} (bot)") } else { name });
    }
    Ok(if r.pieces.get(&body)?.is_some() {
        format!("piece {body}")
    } else if body == crate::bodies::PLAYER {
        "player".into()
    } else if body == crate::bodies::CLONE {
        "clone".into()
    } else {
        format!("body {body}")
    })
}

fn tissue_name(t: Tissue) -> String {
    match t {
        Tissue::EyeLeft | Tissue::EyeRight => "eye".into(),
        t => format!("{t:?}").to_lowercase(),
    }
}

fn part_name(part: u8) -> &'static str {
    PARTS.get(usize::from(part)).map_or("?", |p| p.id)
}

/// Counts in the order first seen, `skin 3, muscle 12`.
fn tally(list: &[(String, u32)]) -> String {
    list.iter().map(|(k, n)| format!("{k} {n}")).collect::<Vec<_>>().join(", ")
}

fn bump(list: &mut Vec<(String, u32)>, key: String) {
    match list.iter_mut().find(|(k, _)| *k == key) {
        Some(e) => e.1 += 1,
        None => list.push((key, 1)),
    }
}

/// The armour a blow met, by material: what it did to each (cut through,
/// dented, marked), the momentum entering and leaving each body's armour,
/// and where armour turned an edge or a point. Read before the strike
/// writes its marks. Empty when it met none.
pub fn armour<O>(
    r: &ArenaRead<'_>,
    w: &Worn,
    outcome: &Outcome,
    bodies: &[(BodyId, Vec<crate::pose::Placed>, crate::strike::Bones, O)],
) -> fold3::Result<String> {
    let mut by: Vec<(String, [u32; 3])> = Vec::new();
    for &(g, j, hit) in &outcome.armour {
        let Some(cell) = w.cells.get(g).and_then(|c| c.get(j)) else { continue };
        let name = material_of(r, cell)?;
        let at = match hit {
            ArmourHit::Removed => 0,
            ArmourHit::Pushed(_) => 1,
            ArmourHit::Marked(_) => 2,
        };
        match by.iter_mut().find(|(k, _)| *k == name) {
            Some(e) => e.1[at] += 1,
            None => {
                let mut n = [0; 3];
                n[at] = 1;
                by.push((name, n));
            }
        }
    }
    let mut parts: Vec<String> = by
        .iter()
        .map(|(name, n)| {
            let said: Vec<String> = ["cut", "dented", "marked"]
                .iter()
                .zip(n)
                .filter(|(_, n)| **n > 0)
                .map(|(what, n)| format!("{what} {n}"))
                .collect();
            format!("{name} {}", said.join(" "))
        })
        .collect();
    for &(g, m_in, m_out) in &outcome.trace.armour {
        let body = bodies.get(g).map_or(String::from("?"), |b| who(r, b.0).unwrap_or_default());
        parts.push(format!("{body}'s armour took {} of {}", units(m_in - m_out), units(m_in)));
    }
    for (i, &(_, _, along, lead, m)) in outcome.turned.iter().enumerate() {
        let lead = if lead == crate::schema::Contact::Piercing { "point" } else { "edge" };
        let by = match outcome.trace.turned_by.get(i).and_then(|&(g, j)| w.cells.get(g).and_then(|c| c.get(j))) {
            Some(cell) => material_of(r, cell)?,
            None => "?".into(),
        };
        parts.push(format!("{by} turned the {lead} ({along} mm along it) with {} in hand", units(m)));
    }
    Ok(parts.join(", "))
}

/// An armour voxel's material, by name.
fn material_of(r: &ArenaRead<'_>, cell: &crate::strike::ArmourCell) -> fold3::Result<String> {
    Ok(match r.item_voxels.get(&(cell.item, cell.index))? {
        Some(v) => crate::items::MATERIALS.get(usize::from(v.material)).copied().unwrap_or("?").to_string(),
        None => "?".into(),
    })
}

/// One blow, as the strike worked it out, for its line.
pub struct Blow<'a> {
    pub req: &'a Request,
    /// What kind of blow, when not a clicked swing: live, throw, arrow,
    /// round, flail, stomp, landing.
    pub kind: &'a str,
    pub attack: &'a Attack,
    pub weapon: &'a Weapon,
    pub roll_pm: i32,
    pub charge_pm: i32,
    pub knobs: &'a Knobs,
    pub why: Force,
    pub met: Option<&'a Met>,
    pub flat: bool,
    pub armour: &'a str,
    pub outcome: &'a Outcome,
    /// How many of `outcome.effects` the blade made (the rest: driven in).
    pub blade_did: usize,
    pub rows: &'a crate::fxhash::FxMap<&'a VoxelKey, &'a VoxelRow>,
    pub pieces: &'a [(BodyId, Vec<VoxelKey>)],
}

impl Blow<'_> {
    pub fn line(&self, r: &ArenaRead<'_>) -> fold3::Result<String> {
        let o = self.outcome;
        let req = self.req;
        let mut out: Vec<String> = Vec::new();
        // who struck whom
        let mut struck: Vec<BodyId> = o.per_body.iter().map(|b| b.0).collect();
        if struck.is_empty() {
            struck = req.targets.iter().map(|t| t.body).collect();
        }
        let names = struck.iter().map(|b| who(r, *b)).collect::<fold3::Result<Vec<_>>>()?;
        let missed = o.per_body.is_empty() && o.armour.is_empty() && o.trace.armour.is_empty() && self.met.is_none();
        let whom = if missed { format!("{} (nothing met)", names.join(", ")) } else { names.join(", ") };
        out.push(format!("{} -> {whom}", who(r, req.attacker)?));
        // with what (a landing is the place's blow: nothing more to say)
        let mut what = if self.kind == "landing" { String::from("landing") } else { format!("{} {}", req.weapon, req.attack) };
        if !req.variant.is_empty() && self.kind != "landing" {
            what.push(' ');
            what.push_str(&req.variant);
        }
        if !self.kind.is_empty() && !what.split(' ').any(|w| w == self.kind) {
            what.push_str(&format!(" ({})", self.kind));
        }
        if crate::force::is_thrust(self.weapon, &req.variant) {
            what.push_str(" thrust");
        }
        if req.charge_pm > 0 || self.charge_pm > 0 {
            what.push_str(&format!(" charge {}", share(i64::from(self.charge_pm))));
            if req.charge_pm != self.charge_pm {
                what.push_str(&format!(" (claimed {})", share(i64::from(req.charge_pm))));
            }
        }
        out.push(what);
        // the momentum and what set it
        let k = self.knobs;
        let mut set = vec![format!("base {}", self.attack.base_momentum)];
        if self.roll_pm != 1000 {
            set.push(format!("roll {}", times(i64::from(self.roll_pm))));
        }
        let speed = i64::from(req.speed_mm_s.max(0)) * k.speed_gain / 1000 * i64::from(self.weapon.speed_pm.max(0)) / 1000;
        if speed >= 500 {
            set.push(format!("speed +{}", units(speed + 500)));
        }
        if self.charge_pm > 0 {
            set.push(format!("charge {}", times(1000 + k.charge_gain * i64::from(self.charge_pm) / 1000)));
        }
        if k.force_pm != 1000 {
            let w = &self.why;
            let because: Vec<String> = [
                ("wind", w.wind),
                ("pain", w.pain),
                ("opened", w.opened),
                ("build", w.build),
                ("arrow in arm", w.lodged),
                ("from the ground", w.ground),
                ("target down", w.downed),
            ]
            .iter()
            .filter(|(_, pm)| *pm != 1000)
            .map(|(n, pm)| format!("{n} {}", times(*pm)))
            .collect();
            let because = if because.is_empty() { String::new() } else { format!(": {}", because.join(" ")) };
            set.push(format!("force {}{because}", times(k.force_pm)));
        }
        out.push(format!("momentum {} ({})", units(o.start_pm), set.join(", ")));
        // what met it
        if let Some(m) = self.met {
            let blow = if m.brought > 0 { format!("blow {} vs {}, ", units(m.blow), units(m.brought)) } else { String::new() };
            out.push(format!("met {}'s {} ({}): {blow}{}", who(r, m.defender)?, m.weapon, m.how, m.result));
        }
        if self.flat {
            out.push("landed flat".into());
        }
        if !self.armour.is_empty() {
            out.push(format!("armour: {}", self.armour));
        }
        // the voxels it took, by tissue, in the order it met them
        let (mut cut, mut crushed, mut bruised) = (Vec::new(), Vec::new(), 0u32);
        for (key, effect) in o.effects.iter().take(self.blade_did) {
            let Some(row) = self.rows.get(key) else { continue };
            match effect {
                Effect::Removed => bump(&mut cut, tissue_name(row.tissue)),
                Effect::Crushed | Effect::Dented(_) => bump(&mut crushed, tissue_name(row.tissue)),
                Effect::Bruised(_) => bruised += 1,
            }
        }
        let mut took = Vec::new();
        if !cut.is_empty() {
            took.push(format!("cut {}", tally(&cut)));
        }
        if !crushed.is_empty() {
            took.push(format!("crushed {}", tally(&crushed)));
        }
        if bruised > 0 {
            took.push(format!("bruised {bruised}"));
        }
        if o.trace.around > 0 {
            took.push(format!("went around bone {}", o.trace.around));
        }
        if let Some((a, b)) = o.trace.cut_steps {
            took.push(format!("blade {} mm into it", (b - a + 1) * crate::voxels::VOXEL_MM as usize));
        }
        out.push(if took.is_empty() { "took nothing".into() } else { took.join("; ") });
        // why it stopped
        let stopped_by_met = self.met.is_some_and(|m| m.result.contains("stopped"));
        let why = if stopped_by_met {
            "stopped: by the weapon it met".to_string()
        } else if let Some((tissue, had, needed, keen)) = o.trace.stop {
            let gate = if tissue == Tissue::Bone { "bone gate".to_string() } else { format!("{} would not cut", tissue_name(tissue)) };
            let worn = if keen < 1000 { format!(", the edge worn to {} keen", share(keen)) } else { String::new() };
            format!("stopped: {gate} (had {}, needed {}{worn})", units(had), units(needed))
        } else if !o.turned.is_empty() {
            "stopped: armour turned it".into()
        } else if o.stopped_pm >= 0 {
            "stopped: armour (skidded)".into()
        } else if o.trace.floored || (o.met > 0 && o.left_pm < k.floor) {
            "stopped: momentum spent".into()
        } else if o.per_body.is_empty() {
            "met no flesh".into()
        } else {
            "not stopped".into()
        };
        out.push(format!("{why}, left {}", o.left));
        // where
        let mut hit: Vec<String> = Vec::new();
        for ((body, part), _) in &o.parts_met_in {
            let name = part_name(*part).to_string();
            let name = if struck.len() > 1 { format!("{}'s {name}", who(r, *body)?) } else { name };
            if !hit.contains(&name) {
                hit.push(name);
            }
        }
        if !hit.is_empty() {
            let more = hit.len().saturating_sub(3);
            hit.truncate(3);
            let more = if more > 0 { format!(" +{more}") } else { String::new() };
            out.push(format!("hit {}{more}", hit.join(", ")));
        }
        for (_, keys) in self.pieces {
            let mut by: Vec<(String, u32)> = Vec::new();
            for key in keys {
                bump(&mut by, part_name(key.part).to_string());
            }
            by.sort_by_key(|e| std::cmp::Reverse(e.1));
            let names: Vec<&str> = by.iter().map(|(n, _)| n.as_str()).collect();
            out.push(format!("CUT OFF {} ({} voxels)", names.join("+"), keys.len()));
        }
        Ok(out.join(" | "))
    }
}
