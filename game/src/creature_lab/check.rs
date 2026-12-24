//! What is wrong with a creature, and what is so of it, in plain words: an
//! agent writes the file, reads this, and mends the file.

use super::read::turned;
use super::*;

#[derive(Clone, Debug, Default)]
pub struct Check {
    /// Each a fault to mend. Empty: the creature is sound.
    pub wrong: Vec<String>,
    /// Sizes, weights, covers, how each joint holds.
    pub facts: Vec<String>,
}

/// Hard matter: what an edge must work to cut (bone's shear yield is 115,
/// a tendon's 55, skin's 20).
const HARD: i32 = 80;

fn names(c: &Creature, parts: impl IntoIterator<Item = usize>) -> String {
    let mut v: Vec<usize> = parts.into_iter().collect();
    v.sort_unstable();
    v.dedup();
    let more = v.len().saturating_sub(8);
    let s: Vec<&str> = v.iter().take(8).map(|&p| c.parts[p].name.as_str()).collect();
    if more > 0 { format!("{} and {more} more", s.join(", ")) } else { s.join(", ") }
}

/// Every part hanging from `top`, and it.
fn under(c: &Creature, top: usize) -> Vec<bool> {
    let mut v = vec![false; c.parts.len()];
    v[top] = true;
    for (i, p) in c.parts.iter().enumerate().skip(top + 1) {
        v[i] = p.parent.is_some_and(|q| v[q]);
    }
    v
}

pub fn check(c: &Creature, b: &Built) -> Check {
    let mut k = Check::default();
    let n = b.voxels.len();

    // --- size and weight
    let (mut lo, mut hi) = ([i32::MAX; 3], [i32::MIN; 3]);
    let mut kg = 0.0;
    let mut mass = [0.0; 3];
    let mut count = vec![0usize; c.parts.len()];
    for v in &b.voxels {
        for a in 0..3 {
            lo[a] = lo[a].min(v.at[a]);
            hi[a] = hi[a].max(v.at[a]);
        }
        let m = V * V * V * 1e-9 * c.matters[usize::from(v.matter)].density as f64;
        kg += m;
        mass = add(mass, scale(middle_of(v.at), m));
        count[usize::from(v.part)] += 1;
    }
    let mass = scale(mass, 1.0 / kg);
    let span: P = std::array::from_fn(|a| f64::from(hi[a] - lo[a] + 1) * V);
    k.facts.push(format!("{:.2} m high, {:.2} m wide, {:.2} m long; {n} voxels in {} parts; {kg:.0} kg", span[1] / 1000.0, span[0] / 1000.0, span[2] / 1000.0, c.parts.len()));
    for (p, _) in count.iter().enumerate().filter(|(_, n)| **n == 0) {
        k.wrong.push(format!("{} has no voxels: give it a shape, or a bigger one", c.parts[p].name));
    }
    let far: Vec<usize> = b.voxels.iter().filter(|v| {
        let o = cell_at(c.parts[usize::from(v.part)].at);
        (0..3).any(|a| (v.at[a] - o[a]).abs() > 127)
    }).map(|v| v.part.into()).collect();
    if !far.is_empty() {
        k.wrong.push(format!("{} reaches over 127 voxels (2.5 m) from its joint, more than the game can send: split it", names(c, far)));
    }

    // --- one body, by the rule that lops limbs in a fight
    let all = cells(c, b);
    let s = split(&all, 0);
    let mut pieces: Vec<Vec<usize>> = s.free.clone();
    pieces.extend(s.crumbs.iter().map(|&i| vec![i]));
    pieces.sort_by_key(|p| std::cmp::Reverse(p.len()));
    let loose: usize = pieces.iter().map(Vec::len).sum();
    let joined = pieces.is_empty();
    for p in pieces.iter().take(6) {
        let mid = scale(p.iter().fold([0.0; 3], |a, &i| add(a, middle_of(b.voxels[i].at))), 1.0 / p.len() as f64);
        let mut of: Vec<&str> = p.iter().map(|&i| c.matters[usize::from(b.voxels[i].matter)].key.as_str()).collect();
        of.sort_unstable();
        of.dedup();
        let parts = names(c, p.iter().map(|&i| b.voxels[i].part.into()));
        k.wrong.push(format!("{} voxels of {parts} ({}) hang loose round {:.0} {:.0} {:.0} and would drop at the first cut", p.len(), of.join(", "), mid[0], mid[1], mid[2]));
    }
    if pieces.len() > 6 {
        k.wrong.push(format!("and {} more loose pieces", pieces.len() - 6));
    }
    // pokes: a stab's worth out of the middle of each part, and at its
    // joint: what else comes away?
    let mut frail = Vec::new();
    for (i, p) in c.parts.iter().enumerate().skip(1) {
        let hole = p.at;
        let left: Vec<sever::Cell> = all.iter().filter(|x| len(sub(middle_of(x.at), hole)) > 35.0).cloned().collect();
        let went: usize = split(&left, 0).free.iter().map(Vec::len).sum();
        let hung: usize = under(c, i).iter().zip(&count).filter(|(u, _)| **u).map(|(_, n)| n).sum();
        if went * 2 > hung && hung > 200 {
            frail.push(i);
        }
    }
    if !frail.is_empty() {
        k.facts.push(format!("one 7 cm wound at the joint takes these off: {}", names(c, frail)));
    }

    // --- wiring: what each brain or gem moves
    let limbs: Vec<usize> = (0..c.parts.len()).filter(|&i| c.parts[i].job != "trunk").collect();
    let minds: Vec<usize> = (0..c.organs.len()).filter(|&i| c.matters[c.organs[i].matter].job == "thinks").collect();
    let mut reached = vec![false; c.parts.len()];
    for &m in &minds {
        let seen = signal_from(c, b, |v| usize::from(v.organ) == m);
        let mut mine = vec![0usize; c.parts.len()];
        for (v, s) in b.voxels.iter().zip(&seen) {
            mine[usize::from(v.part)] += usize::from(*s);
        }
        let got: Vec<usize> = limbs.iter().copied().filter(|&p| mine[p] > 0).collect();
        got.iter().for_each(|&p| reached[p] = true);
        k.facts.push(if got.len() == limbs.len() { format!("{} moves every limb", c.organs[m].name) } else { format!("{} moves {} of {} limbs: {}", c.organs[m].name, got.len(), limbs.len(), names(c, got)) });
    }
    let dumb: Vec<usize> = limbs.iter().copied().filter(|&p| !reached[p]).collect();
    let wired = !minds.is_empty() && dumb.is_empty();
    if minds.is_empty() {
        k.wrong.push("nothing in it thinks: give it an organ of a material that \"thinks\"".into());
    } else if !wired {
        k.wrong.push(format!("no signal reaches {}: run a wire, or let \"signal\" pass through what they are made of", names(c, dumb)));
    }
    for (i, o) in c.organs.iter().enumerate() {
        if !b.voxels.iter().any(|v| usize::from(v.organ) == i) {
            k.wrong.push(format!("{} has no voxels: it lies outside {}", o.name, c.parts[o.part].name));
        }
    }
    match &c.dies {
        Some((n, of)) => k.facts.push(format!("dies when {n} of {} are lost: {}", of.len(), of.join(", "))),
        None => k.wrong.push("nothing kills it: say how with \"dies <how many> <organs>\"".into()),
    }

    // --- standing: feet on the floor, and the weight over them
    let feet: Vec<[f64; 2]> = b.voxels.iter().filter(|v| v.at[1] <= 1).map(|v| [f64::from(v.at[0]) * V, f64::from(v.at[2]) * V]).collect();
    let mut stands = true;
    if feet.is_empty() {
        stands = false;
        k.wrong.push(format!("it floats: its lowest voxel is {:.0} mm off the floor", f64::from(lo[1]) * V));
    } else {
        // (the weight is over its feet when no line through it has every
        // foot on one side)
        let spare = (0..72).map(|i| {
            let (s, c) = (f64::from(i) * 5f64.to_radians()).sin_cos();
            feet.iter().map(|f| (f[0] - mass[0]) * c + (f[1] - mass[2]) * s).fold(f64::MIN, f64::max)
        }).fold(f64::MAX, f64::min);
        if spare < 0.0 {
            stands = false;
            k.wrong.push(format!("it would topple: its weight is {:.0} mm outside its feet", -spare));
        } else {
            k.facts.push(format!("stands: its weight is {spare:.0} mm inside its feet"));
        }
    }

    // --- joints at their ends: does a limb go into the body?
    let mut clips = Vec::new();
    for (i, p) in c.parts.iter().enumerate() {
        let moves = under(c, i);
        for s in &p.swings {
            for deg in [s.lo, s.hi] {
                if deg == 0.0 {
                    continue;
                }
                let mut into = HashMap::new();
                for v in b.voxels.iter().filter(|v| moves[usize::from(v.part)] && v.part as usize != i) {
                    let q = add(p.at, turned(sub(middle_of(v.at), p.at), s.axis, deg));
                    if let Some(&j) = b.index.get(&cell_at(q)) {
                        let o = &b.voxels[j as usize];
                        if !moves[usize::from(o.part)] && f64::from(o.deep) > 2.0 * V {
                            *into.entry(usize::from(o.part)).or_insert(0usize) += 1;
                        }
                    }
                }
                let sum: usize = into.values().sum();
                if sum > 40 {
                    let round = s.axis.map(|v| format!("{v:.1}")).join(" ");
                    clips.push((sum, format!("{} swung {deg:.0} round ({round}) goes into {} ({sum} voxels)", p.name, names(c, into.into_keys()))));
                }
            }
        }
    }
    clips.sort_by(|a, b| b.cmp(a));
    k.wrong.extend(clips.into_iter().take(6).map(|x| x.1));

    // --- what covers each organ, on its weakest side
    let mut covers = HashMap::new();
    for (i, o) in c.organs.iter().enumerate() {
        let mine: Vec<P> = b.voxels.iter().filter(|v| usize::from(v.organ) == i).map(|v| middle_of(v.at)).collect();
        if mine.is_empty() {
            continue;
        }
        let from = scale(mine.iter().fold([0.0; 3], |a, p| add(a, *p)), 1.0 / mine.len() as f64);
        let mut best = (f64::MAX, f64::MAX, "");
        let mut hards = Vec::new();
        const RAYS: usize = 400;
        for r in 0..RAYS {
            let y = 1.0 - 2.0 * (r as f64 + 0.5) / RAYS as f64;
            let (s, co) = (r as f64 * 2.399_963).sin_cos();
            let w = (1.0 - y * y).sqrt();
            let d = [w * co, y, w * s];
            let (mut hard, mut any, mut at) = (0.0, 0.0, 0.0);
            // (to the first open air, and past it: an eye socket's far
            // side is still cover, so go on to the body's edge)
            while at < span[0] + span[1] + span[2] {
                if let Some(&j) = b.index.get(&cell_at(add(from, scale(d, at)))) {
                    let v = &b.voxels[j as usize];
                    if usize::from(v.organ) != i {
                        any += V / 2.0;
                        hard += if c.matters[usize::from(v.matter)].figures[0] >= HARD { V / 2.0 } else { 0.0 };
                    }
                }
                at += V / 2.0;
            }
            hards.push(hard);
            if (hard, any) < (best.0, best.1) {
                let side = (0..3).max_by(|a, b| d[*a].abs().total_cmp(&d[*b].abs())).expect("three axes");
                best = (hard, any, [["its left", "its right"], ["above", "below"], ["the front", "the back"]][side][usize::from(d[side] < 0.0)]);
            }
        }
        hards.sort_by(f64::total_cmp);
        let bare = hards.iter().filter(|h| **h == 0.0).count();
        covers.insert(o.name.clone(), (best.0, hards[RAYS / 10]));
        if ["thinks", "pumps"].contains(&c.matters[o.matter].job) {
            k.facts.push(if bare > 0 {
                format!("{}: nothing hard over it on {} of 100 sides", o.name, (bare * 100).div_ceil(RAYS))
            } else {
                format!("{}: covered all round, thinnest from {}, {:.0} mm hard ({:.0} mm in all)", o.name, best.2, best.0, best.1)
            });
        }
    }

    // --- what the file itself asks
    for (said, e) in &c.expects {
        let (ok, is) = match e {
            Expect::Joined => (joined, format!("{loose} voxels loose")),
            Expect::Wired => (wired, "some limbs get no signal".into()),
            Expect::Stands => (stands, "it does not".into()),
            Expect::Parts(m) => (*m == c.parts.len(), format!("it has {}", c.parts.len())),
            Expect::VoxelsUnder(m) => (n < *m, format!("it has {n}")),
            Expect::HeightMm(a, z) => ((*a..=*z).contains(&span[1]), format!("it is {:.0}", span[1])),
            Expect::Cover(o, over, mm) => {
                // (a nerve's way out is no hole in a skull: "over" is on nine
                // sides in ten, "under" on the weakest)
                let (weak, most) = covers.get(o).copied().unwrap_or_default();
                let is = if *over { most } else { weak };
                (if *over { is >= *mm } else { is <= *mm }, format!("it is {is:.0}"))
            }
        };
        if !ok {
            k.wrong.push(format!("expected {said}: {is}"));
        }
    }
    k
}
