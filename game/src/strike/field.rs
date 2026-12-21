//! Hand grenades settle a field of contacts on one fighter at a time.
//! A ray has no inventory, loose projectile or independent strike row.
//! Its own speed and layer resistance still determine what it can penetrate.
//! At the boundary the usual strike writer handles every real cell change,
//! severing, blood, releases, death and triggers, once for the whole field.
use super::*;
use crate::grenade::{self, FRAG_FADE_MM, FRAG_MM_S, FRAG_ROUND};

type Hit = (V3, f64);

#[derive(Clone, Copy)]
pub(super) struct Burst<'a> {
    pub at: [i32; 3],
    // None is the second, pressure-only pass.
    pub hits: Option<&'a [Hit]>,
}

fn speed(t: f64) -> i64 {
    (f64::from(FRAG_MM_S) * (-t / FRAG_FADE_MM).exp()).max(1000.0) as i64
}

pub(super) fn units_for(mass: i64, speed: i64, fast: i64) -> i32 {
    let pm = crate::shot::momentum_pm(mass, speed, fast);
    i32::try_from((pm + 500) / 1000).unwrap_or(i32::MAX)
}

// Match the sampling and contact-centred sweep used for individual
// fragment strikes. Clamping the first sample to the blast centre shortens
// a point-blank strike where the centre overlaps a body.
fn segment(at: V3, (d, t): Hit) -> [Sample; 41] {
    let travel = f64::from(FRAG_MM_S) * (-t / FRAG_FADE_MM).exp() / 1000.0;
    let before = travel - (travel * 0.5).min(300.0);
    std::array::from_fn(|i| {
        let u = t - before + travel * i as f64 / 40.0;
        let tip = [0, 1, 2].map(|k| (at[k] + d[k] * u) as f32);
        let base = [0, 1, 2].map(|k| tip[k] - (d[k] * 13.0) as f32);
        Sample { base, tip }
    })
}

impl FragmentBatch<'_> {
    pub(crate) fn field(
        &mut self,
        attacker: BodyId,
        body: BodyId,
        pose: Pose,
        at: [i32; 3],
        hits: &[Hit],
        now_ms: u64,
    ) -> Result<bool, String> {
        let Some(&first) = hits.first() else {
            return Ok(false);
        };
        let req = Request {
            attacker,
            weapon: FRAG_ROUND.into(),
            attack: crate::shot::ATTACK.into(),
            variant: crate::shot::VARIANT.into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 1,
            path: segment(at.map(f64::from), first).to_vec(),
            targets: vec![Target { body, at: Placement::Posed(pose) }],
            weapons: Vec::new(),
            hand: None,
        };
        let field = Burst { at, hits: Some(hits) };
        apply_inner(self.db, &req, &Winds::full(), now_ms, 1000, false, None, None, None, true, None, Some(self), Some(field))
            .map(|s| s.is_some())
    }
}

// Keep the first contact's order. Never allow a later bruise to fill a
// hole, or charge the wound ledger twice for a cell on overlapping tracks.
fn rank(e: Effect) -> u16 {
    match e {
        Effect::Removed => 258,
        Effect::Crushed => 257,
        Effect::Dented(_) => 256,
        Effect::Bruised(level) => u16::from(level),
    }
}

#[derive(Default)]
struct Changes {
    cells: FxMap<VoxelKey, usize>,
    layers: FxMap<usize, usize>,
}

impl Changes {
    fn merge(&mut self, out: &mut Outcome, ray: Outcome) {
        for ((key, effect), contact) in ray.effects.into_iter().zip(ray.contacts) {
            if let Some(&i) = self.cells.get(&key) {
                if rank(effect) > rank(out.effects[i].1) {
                    out.effects[i].1 = effect;
                    out.contacts[i] = contact;
                }
            } else {
                self.cells.insert(key.clone(), out.effects.len());
                out.effects.push((key, effect));
                out.contacts.push(contact);
            }
        }
        for (g, j, hit) in ray.armour {
            let severity = |h| match h {
                ArmourHit::Removed => 257u16,
                ArmourHit::Pushed(_) => 256,
                ArmourHit::Marked(n) => u16::from(n),
            };
            if let Some(&i) = self.layers.get(&j) {
                if severity(hit) > severity(out.armour[i].2) {
                    out.armour[i].2 = hit;
                }
            } else {
                self.layers.insert(j, out.armour.len());
                out.armour.push((g, j, hit));
            }
        }
        for &(part, _) in &ray.parts_met_in {
            if !out.parts_met_in.iter().any(|&(p, _)| p == part) {
                out.parts_met_in.push((part, 0));
            }
        }
        for (body, eye, level) in ray.shut {
            match out.shut.iter_mut().find(|v| (v.0, v.1) == (body, eye)) {
                Some(v) => v.2 = v.2.max(level),
                None => out.shut.push((body, eye, level)),
            }
        }
        // A single strike summary reports its heaviest absorbed contact.
        // Do not sum momenta into a synthetic, much deeper piercing strike.
        if out.start_pm == 0 || ray.start_pm - ray.left_pm > out.start_pm - out.left_pm {
            out.momentum = ray.momentum;
            out.left = ray.left;
            out.left_pm = ray.left_pm;
            out.stopped_pm = ray.stopped_pm;
            out.start_pm = ray.start_pm;
            out.per_body = ray.per_body;
            out.met_in = ray.met_in;
            out.trace = ray.trace;
            out.turned = ray.turned;
            out.angles = ray.angles;
        }
        out.met += ray.met;
    }
}

// Keep the placed cells in key order. A removed cell is masked in the
// contact grid and must also stop qualifying as intact cavity tissue.
// The writer still needs the unmodified pose to transfer severed cells.
fn advance(tissue: &mut [Placed], mut combined: Option<&mut Vec<Placed>>, worn: Option<&mut Worn>, ray: &Outcome) {
    for (key, effect) in &ray.effects {
        let Ok(i) = tissue.binary_search_by(|p| p.key.cmp(key)) else {
            continue;
        };
        let row = &mut tissue[i].row;
        match effect.after(row) {
            Some(next) => *row = next,
            None => row.state = VoxelState::Crushed,
        }
        if let Some(all) = combined.as_mut() {
            all[i].row = row.clone();
        }
    }
    if let Some(w) = worn {
        for &(g, j, hit) in &ray.armour {
            let cell = &mut w.cells[g][j];
            match hit {
                ArmourHit::Marked(n) if !cell.pushed => cell.mark = cell.mark.max(n),
                ArmourHit::Pushed(code) => {
                    cell.pushed = true;
                    cell.mark = code;
                }
                _ => {}
            }
        }
    }
}

impl Burst<'_> {
    pub fn remains(self, placed: &[Placed], hits: &[grenade::CorpseHit]) -> Outcome {
        let at = self.at.map(f64::from);
        let v = f64::from(VOXEL_MM);
        // A shallow cylinder beyond the first clear impact. Speed sets
        // depth and the extra radius of the torn channel. Never run a
        // channel back through the origin, or start it through a plate.
        let tracks: Vec<_> = hits
            .iter()
            .filter(|h| !h.blocked)
            .map(|h| {
                let (d, t) = (h.dir, h.distance);
                let fraction = speed(t) as f64 / f64::from(FRAG_MM_S);
                (d, t, t + fraction * f64::from(FRAG_MM_S) / 2000., (v * (0.8 + 0.5 * fraction)).powi(2))
            })
            .collect();
        // More than a normal volley striking at contact range fractures
        // the remnant. Two sets of oblique cracks, a voxel wide and
        // about a hand apart, sever actual cells. Use the connectivity
        // walk's rest grid so bending an arm doesn't close a crack.
        let shatter = hits.iter().filter(|h| h.distance < f64::from(crate::fall::DEPTH_MM)).count() > grenade::FRAG_HITS;
        let pivots: [[i32; 3]; 16] = std::array::from_fn(|ix| cell_of(body_pivot(ix as PartIx)));
        // Offset fracture planes from the first impact so different
        // trajectories leave different pieces without drawing more RNG.
        let [dx, dy, dz] = hits[0].dir.map(|c| (c * 9.0).round() as i32);
        let crack = |k: &VoxelKey| {
            let [x, y, z] = pivots[k.part as usize];
            let (x, y, z) = (x + i32::from(k.x) + dx, y + i32::from(k.y) + dy, z + i32::from(k.z) + dz);
            (x + (2 * y - z).div_euclid(7)) % 9 == 0 || (y + (z - 2 * x).div_euclid(7)) % 10 == 0
        };
        let mut out = empty_outcome(0);
        for p in placed {
            let q = [0, 1, 2].map(|k| f64::from(p.world_mm[k]) - at[k]);
            let norm2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
            let seam = shatter && norm2 < 1_000_000.0 && crack(&p.key);
            if seam
                || tracks.iter().any(|&(d, first, end, width2)| {
                    let u = q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
                    u >= first - 0.01 && u <= end && norm2 - u * u < width2
                })
            {
                out.effects.push((p.key.clone(), Effect::Removed));
                out.contacts.push(if seam { Contact::Blunt } else { Contact::Piercing });
            }
        }
        out
    }

    pub fn leading_speed(&self) -> i64 {
        speed(self.hits.expect("fragment contacts")[0].1)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn fragments(
        self,
        tx: &ArenaWrite<'_>,
        req: &Request,
        posed: &[(BodyId, Pose)],
        inventories: &FxMap<BodyId, TargetItems>,
        bodies: &[(BodyId, Vec<Placed>, Bones, Origin)],
        armoured: &[Option<Vec<Placed>>],
        groups: &[Group<'_>],
        weapon: &Weapon,
        materials: &dyn Fn(BodyId, Tissue) -> Material,
        knobs: &Knobs,
        worn: Option<&Worn>,
        cavity: &CavityKnobs,
        mass: i64,
        shatter_mm: f64,
        grazes: &mut Vec<(ItemId, [i32; 3])>,
        incoming: &mut Vec<(PartIx, V3)>,
        grids: &mut [ContactGrid; 2],
    ) -> fold3::Result<Outcome> {
        let at = self.at.map(f64::from);
        let mut out = empty_outcome(0);
        let mut changes = Changes::default();
        let hits = self.hits.unwrap();
        let multiple = hits.len() > 1;
        let mut scratch = multiple.then(|| bodies.to_vec());
        let mut combined = armoured[0].as_ref().filter(|_| multiple).cloned();
        let mut gear = worn.filter(|_| multiple).cloned();
        let (body, pose) = &posed[0];
        let (cells, bones) = groups[0];
        let tissue = bodies[0].1.len();
        let inventory = &inventories[body];

        // Pose handheld and stowed cover once. A fragment stops on a held
        // solid. Body armour below still uses the full material response.
        let holds = wield::held_by(tx, *body)?;
        let mut solids = wield::solids(pose, &holds.iter().map(wield::Holding::held).collect::<Vec<_>>());
        if *body != req.attacker
            && inventory.stowed
            && let Some(h) = wield::stowed_by(tx, *body)?
            && let Some(s) = wield::stow_place(pose, &h.weapon)
        {
            solids.push(s);
        }
        let blade: Vec<_> = weapon.zones.iter().map(|z| (z.from_mm, z.to_mm, z.half_thickness_mm)).collect();
        // All rays see the same cell indices. Changes below mask holes.
        let [body_grid, armour_grid] = grids;
        let layers = [body_grid.get(&cells[..tissue]), armour_grid.get(&cells[tissue..])];
        let grow = weapon.zones.iter().map(zone_grow).fold(f64::from(VOXEL_MM) / 2.0, f64::max);
        for (index, &(d, t)) in hits.iter().enumerate() {
            let view = scratch.as_deref().unwrap_or(bodies);
            let cells = if multiple { combined.as_deref().unwrap_or(&view[0].1) } else { cells };
            let groups: &[Group<'_>] = &[(cells, bones)];
            let worn = gear.as_ref().or(worn);
            let path = segment(at, (d, t));
            let start = path[0].tip.map(f64::from);
            let end = path.last().unwrap().tip.map(f64::from);
            let mut stop =
                solids.iter().filter_map(|s| clash::meeting(&path, 1, &blade, s)).map(|m| m.sample_pm).min().unwrap_or(1000);
            let (mut met, instants) = scan_meetings::<false>(
                groups,
                &path,
                weapon,
                knobs.thrust_cos,
                None,
                Some(GridSource::Prepared(layers)),
                worn,
                grow,
            );
            met.retain(|m| {
                if instants[m.instant].time_pm > stop {
                    return false;
                }
                if m.index < tissue {
                    changes.cells.get(&cells[m.index].key).is_none_or(|&i| out.effects[i].1 != Effect::Removed)
                } else {
                    changes.layers.get(&(m.index - tissue)).is_none_or(|&i| out.armour[i].2 != ArmourHit::Removed)
                }
            });
            if let Some(first) = met.first() {
                let p = &cells[first.index];
                let v = speed(t);
                let attack =
                    Attack { base_momentum: units_for(mass, v, cavity.fast_mm_s), windup_ms: 0, active_ms: 0, recover_ms: 0 };
                let momentum = start_momentum(weapon, &attack, 0, 1000, 0, knobs);
                let (mut ray, _) =
                    resolve_contacts(groups, &path, weapon, materials, knobs, None, None, worn, momentum, met, instants);
                let spent = round_cavity(&mut ray, view, mass, v, cavity);
                // Tissue drag can exhaust the round before the material
                // solver's stop. Never graze a belt beyond its last hit.
                if spent || ray.trace.floored {
                    let q = ray
                        .effects
                        .iter()
                        .rev()
                        .find_map(|(key, effect)| if *effect == Effect::Removed { find_voxel(bodies, key) } else { None })
                        .unwrap_or(p);
                    let distance = (0..3).map(|k| (f64::from(q.world_mm[k]) - start[k]) * d[k]).sum::<f64>();
                    let travel = (0..3).map(|k| (end[k] - start[k]) * d[k]).sum::<f64>();
                    stop = stop.min((1000.0 * distance / travel.max(1.0)).max(0.0) as i32);
                    ray.stopped_pm = if ray.stopped_pm < 0 { stop } else { stop.min(ray.stopped_pm) };
                }
                if ray.stopped_pm >= 0 {
                    stop = stop.min(ray.stopped_pm);
                    ray.left = 0;
                    ray.left_pm = 0;
                    if let Some((_, left, stopped)) = ray.per_body.first_mut() {
                        *left = 0;
                        *stopped = true;
                    }
                }
                if let Some(w) = worn {
                    behind_plate(&mut ray, view, armoured, w, mass, v);
                    shatter(&mut ray, armoured, w, shatter_mm);
                }
                for &((_, part), _) in &ray.parts_met_in {
                    if !incoming.iter().any(|&(p, _)| p == part) {
                        incoming.push((part, d.map(|x| x * v as f64)));
                    }
                }
                if index + 1 < hits.len()
                    && let Some(next) = &mut scratch
                {
                    advance(&mut next[0].1, combined.as_mut(), gear.as_mut(), &ray);
                }
                changes.merge(&mut out, ray);
            }
            let tip = [0, 1, 2].map(|i| start[i] + (end[i] - start[i]) * f64::from(stop) / 1000.0);
            grazes.extend(grenade::grazed_on_belt(&inventory.grenades, bones, &[start, tip]));
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn skin() -> Placed {
        Placed {
            key: VoxelKey { body: 1, part: crate::anatomy::TORSO, x: 0, y: 0, z: 0 },
            row: VoxelRow { tissue: Tissue::Skin, state: VoxelState::Intact, mark: 0 },
            bone: 0,
            world_mm: [0.0; 3],
        }
    }

    #[test]
    fn overlapping_rays_see_prior_bruising_and_crushing_in_both_lookups() {
        let mut cells = [skin()];
        let mut combined = cells.to_vec();
        for effect in [Effect::Bruised(2), Effect::Crushed] {
            let mut ray = empty_outcome(1000);
            ray.effects.push((cells[0].key.clone(), effect));
            let next = effect.after(&cells[0].row).unwrap();
            advance(&mut cells, Some(&mut combined), None, &ray);
            assert_eq!(cells[0].row, next);
            assert_eq!(combined[0].row, next);
        }
    }

    #[test]
    fn later_hits_cannot_restore_a_breach_or_duplicate_the_wound() {
        let mut changes = Changes::default();
        let mut out = empty_outcome(0);
        let key = skin().key;
        for (effect, contact, armour) in [
            (Effect::Bruised(2), Contact::Blunt, ArmourHit::Marked(1)),
            (Effect::Removed, Contact::Piercing, ArmourHit::Removed),
            (Effect::Crushed, Contact::Blunt, ArmourHit::Pushed(1)),
        ] {
            let mut ray = empty_outcome(1000);
            ray.effects.push((key.clone(), effect));
            ray.contacts.push(contact);
            ray.armour.push((0, 1, armour));
            changes.merge(&mut out, ray);
        }
        assert_eq!(out.effects, [(key, Effect::Removed)]);
        assert_eq!(out.contacts, [Contact::Piercing]);
        assert_eq!(out.armour, [(0, 1, ArmourHit::Removed)]);
    }
}
