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

// Use a segment along the selected ray. Never start behind the origin,
// even at point blank. No fragment gains penetration from its neighbours.
fn segment(at: V3, (d, t): Hit) -> [Sample; 2] {
    let travel = speed(t) as f64 / 1000.0;
    let behind = (travel * 0.5).min(300.0);
    [(t + behind - travel).max(0.0), t + behind].map(|u| {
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
        let Some(&first) = hits.first() else { return Ok(false) };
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

// Cluster only shallow tracks entering the same patch, from the same side
// and on the same material layer. A breach changes the next surface.
struct Patch {
    part: PartIx,
    point: [f32; 3],
    layer: Option<ItemId>,
    dir: V3,
    stop: i32,
}

impl Patch {
    fn overlaps(&self, p: &Placed, layer: Option<ItemId>, d: V3) -> bool {
        self.layer == layer
            && self.part == p.key.part
            && (0..3).map(|k| self.dir[k] * d[k]).sum::<f64>() >= 0.95
            && (0..3).map(|k| (self.point[k] - p.world_mm[k]).powi(2)).sum::<f32>() <= (2 * VOXEL_MM).pow(2) as f32
    }
}

impl Burst<'_> {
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
        let mut patches = Vec::<Patch>::new();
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
        for &(d, t) in self.hits.unwrap() {
            let path = segment(at, (d, t));
            let start = path[0].tip.map(f64::from);
            let end = path[1].tip.map(f64::from);
            let mut stop =
                solids.iter().filter_map(|s| clash::meeting(&path, 1, &blade, s)).map(|m| m.sample_pm).min().unwrap_or(1000);
            let (mut met, instants) =
                scan_meetings::<false>(groups, &path, weapon, knobs.thrust_cos, None, Some(GridSource::Prepared(layers)), worn, grow);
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
                let layer = worn.and_then(|w| first.index.checked_sub(tissue).map(|i| w.cells[0][i].item));
                if let Some(prev) = patches.iter().find(|patch| patch.overlaps(p, layer, d)) {
                    stop = stop.min(prev.stop);
                } else {
                    let v = speed(t);
                    let attack =
                        Attack { base_momentum: units_for(mass, v, cavity.fast_mm_s), windup_ms: 0, active_ms: 0, recover_ms: 0 };
                    let momentum = start_momentum(weapon, &attack, 0, 1000, 0, knobs);
                    let (mut ray, _) =
                        resolve_contacts(groups, &path, weapon, materials, knobs, None, None, worn, momentum, met, instants);
                    let spent = round_cavity(&mut ray, bodies, mass, v, cavity);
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
                        behind_plate(&mut ray, bodies, armoured, w, mass, v);
                        shatter(&mut ray, armoured, w, shatter_mm);
                    }
                    if !ray.effects.iter().any(|(_, e)| *e == Effect::Removed)
                        && !ray.armour.iter().any(|(_, _, h)| *h == ArmourHit::Removed)
                    {
                        patches.push(Patch { part: p.key.part, point: p.world_mm, layer, dir: d, stop });
                    }
                    for &((_, part), _) in &ray.parts_met_in {
                        if !incoming.iter().any(|&(p, _)| p == part) {
                            incoming.push((part, d.map(|x| x * v as f64)));
                        }
                    }
                    changes.merge(&mut out, ray);
                }
            }
            let tip = [0, 1, 2].map(|i| start[i] + (end[i] - start[i]) * f64::from(stop) / 1000.0);
            grazes.extend(grenade::grazed_on_belt(&inventory.grenades, bones, &[start, tip]));
        }
        Ok(out)
    }
}

// Pressure is a single broad front at the same height, depth and falloff
// as the old landing. Project each cell onto its sweep once. Its vertical
// offset sets the leading reach of the rounded slab at that height.
pub(super) fn pressure(
    groups: &[Group<'_>],
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(BodyId, Tissue) -> Material,
    knobs: &Knobs,
    worn: Option<&Worn>,
) -> Outcome {
    let (placed, bones) = groups[0];
    let origin = [0, 1, 2].map(|k| (f64::from(path[0].base[k]) + f64::from(path[0].tip[k])) * 0.5);
    let len = f64::from(crate::fall::DEPTH_MM);
    let d = [0, 1, 2].map(|k| (f64::from(path.last().unwrap().tip[k]) - f64::from(path[0].tip[k])) / len);
    let radius = zone_grow(&weapon.zones[0]);
    let mut met = Vec::new();
    let mut dents = [0; rig::BONES];
    for (index, p) in placed.iter().enumerate() {
        let y = f64::from(p.world_mm[1]) - origin[1];
        if y.abs() > radius {
            continue;
        }
        let u = (f64::from(p.world_mm[0]) - origin[0]) * d[0] + (f64::from(p.world_mm[2]) - origin[2]) * d[2];
        let reach = (radius * radius - y * y).sqrt();
        if u + reach < 0.0 || u - reach > len {
            continue;
        }
        let b = usize::from(p.bone);
        if dents[b] == 0 {
            dents[b] = dent_code(rotate_into(&bones[b], d));
        }
        met.push(Met {
            instant: (u - reach).max(0.0).ceil() as usize,
            group: 0,
            index,
            zone: 0,
            contact: Contact::Blunt,
            dent: dents[b],
            along_mm: weapon.length_mm / 2,
            thrusting: false,
        });
    }
    // On the same cell armour shields the tissue underneath.
    met.sort_unstable_by_key(|m| (m.instant, placed[m.index].row.tissue != Tissue::Armor, m.index));
    let instants = (0..=crate::fall::DEPTH_MM)
        .map(|i| Instant {
            time_pm: i * 1000 / crate::fall::DEPTH_MM,
            step: (i / VOXEL_MM) as usize,
            interval: ((i as usize * (path.len() - 1)) / len as usize).min(path.len() - 2),
        })
        .collect();
    let start = start_momentum(weapon, attack, 0, 1000, 0, knobs);
    resolve_contacts(groups, path, weapon, materials, knobs, None, None, worn, start, met, instants).0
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
    fn a_shallow_patch_is_local_to_the_surface_and_incident_side() {
        let mut p = skin();
        let d = [1.0, 0.0, 0.0];
        let patch = Patch { part: p.key.part, point: p.world_mm, layer: Some(1), dir: d, stop: 100 };
        p.world_mm[1] += VOXEL_MM as f32;
        assert!(patch.overlaps(&p, Some(1), d));
        assert!(!patch.overlaps(&p, None, d));
        assert!(!patch.overlaps(&p, Some(2), d));
        assert!(!patch.overlaps(&p, Some(1), d.map(|x| -x)));
        p.key.part = crate::anatomy::HIPS;
        assert!(!patch.overlaps(&p, Some(1), d));
        p.key.part = patch.part;
        p.world_mm[1] += 2.0 * VOXEL_MM as f32;
        assert!(!patch.overlaps(&p, Some(1), d));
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
