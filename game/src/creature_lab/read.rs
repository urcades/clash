//! Reading a creature file (docs/creature-format.md). Every refusal names
//! its line and says what was wanted.

use super::*;
use crate::schema::Contact;

/// Where a line's places are measured from: the world, or a stamped kit.
#[derive(Clone, Copy)]
struct Frame {
    at: P,
    /// Its own x, y and z in the world (a mirrored one is left-handed).
    axes: [P; 3],
    scale: f64,
}

const WORLD: Frame = Frame { at: [0.0; 3], axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], scale: 1.0 };

impl Frame {
    fn way(&self, v: P) -> P {
        add(add(scale(self.axes[0], v[0]), scale(self.axes[1], v[1])), scale(self.axes[2], v[2]))
    }
    fn place(&self, v: P) -> P {
        add(self.at, scale(self.way(v), self.scale))
    }
    /// A turning axis: over a mirror it turns the other way about.
    fn axis(&self, v: P) -> P {
        let a = self.axes;
        scale(self.way(v), dot(cross(a[0], a[1]), a[2]).signum())
    }
    fn mirrored(mut self) -> Frame {
        self.axes[0] = scale(self.axes[0], -1.0);
        self
    }
    /// A frame inside this one.
    fn inner(&self, at: P, turn: P, k: f64) -> Frame {
        let axes = WORLD.axes.map(|v| self.way((0..3).fold(v, |v, a| turned(v, WORLD.axes[a], turn[a]))));
        Frame { at: self.place(at), axes, scale: self.scale * k }
    }
}

pub fn cross(a: P, b: P) -> P {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

struct Words<'a> {
    of: Vec<&'a str>,
    at: usize,
    frame: Frame,
}

impl<'a> Words<'a> {
    fn next(&mut self, what: &str) -> Result<&'a str, String> {
        self.at += 1;
        self.of.get(self.at - 1).copied().ok_or_else(|| format!("{what} is missing"))
    }
    fn num(&mut self, what: &str) -> Result<f64, String> {
        let w = self.next(what)?;
        w.parse::<f64>().ok().filter(|v| v.is_finite() && v.abs() < 1e6).ok_or_else(|| format!("{what} is a number, not \"{w}\""))
    }
    fn size(&mut self, what: &str) -> Result<f64, String> {
        let v = self.num(what)?;
        if v > 0.0 { Ok(v) } else { Err(format!("{what} is more than 0")) }
    }
    fn three(&mut self, what: &str) -> Result<P, String> {
        Ok([self.num(&format!("{what}: x"))?, self.num(&format!("{what}: y"))?, self.num(&format!("{what}: z"))?])
    }
    fn place(&mut self, what: &str) -> Result<P, String> {
        let v = self.three(what)?;
        Ok(self.frame.place(v))
    }
    /// `turn x y z`, degrees, if the line has it.
    fn turn(&mut self) -> Result<P, String> {
        if self.of.get(self.at) != Some(&"turn") {
            return Ok([0.0; 3]);
        }
        self.at += 1;
        self.three("turn")
    }
    fn rgb(&mut self) -> Result<[u8; 3], String> {
        let w = self.next("a colour")?;
        let n = w.strip_prefix('#').filter(|h| h.len() == 6).and_then(|h| u32::from_str_radix(h, 16).ok());
        let n = n.ok_or_else(|| format!("a colour is like #8a4b32, not \"{w}\""))?;
        Ok([(n >> 16) as u8, (n >> 8) as u8, n as u8])
    }
    fn more(&self) -> bool {
        self.at < self.of.len()
    }
    fn done(&self) -> Result<(), String> {
        if self.more() { Err(format!("\"{}\" is more than the line takes", self.of[self.at..].join(" "))) } else { Ok(()) }
    }
    /// The places and radii of a limb: at least two, four numbers each.
    fn string(&mut self) -> Result<Vec<(P, f64)>, String> {
        let mut out = Vec::new();
        while self.more() {
            let p = self.place("a point")?;
            let r = self.num("a point's radius")?;
            if r < 0.0 {
                return Err("a radius is 0 or more".into());
            }
            out.push((p, r * self.frame.scale));
        }
        if out.len() < 2 { Err("wants two or more points, each x y z radius".into()) } else { Ok(out) }
    }
    /// `x y z rx ry rz [turn ax ay az]`, or a string of points.
    fn forms(&mut self, kind: &str) -> Result<Vec<Form>, String> {
        match kind {
            "ball" | "gem" => {
                let c = self.place("the ball's middle")?;
                let r = [self.size("rx")?, self.size("ry")?, self.size("rz")?];
                let t = self.turn()?;
                let axes = self.frame.inner([0.0; 3], t, 1.0).axes;
                let r = scale(r, self.frame.scale);
                Ok(vec![if kind == "gem" { Form::Gem(c, r, axes) } else { Form::Ball(c, r, axes) }])
            }
            "limb" => Ok(self.string()?.windows(2).map(|w| Form::Limb(w[0].0, w[1].0, w[0].1, w[1].1)).collect()),
            _ => Err(format!("\"{kind}\" is no shape: ball, gem or limb")),
        }
    }
}

/// `v` turned `deg` round a unit axis.
pub fn turned(v: P, axis: P, deg: f64) -> P {
    let (s, c) = deg.to_radians().sin_cos();
    add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1.0 - c)))
}

fn axis_of(w: &str) -> Result<usize, String> {
    ["x", "y", "z"].iter().position(|a| *a == w).ok_or_else(|| format!("an axis is x, y or z, not \"{w}\""))
}

/// The axis a limb through these points bends round at the second.
fn bend(a: P, b: P, c: P) -> P {
    let n = cross(sub(b, a), sub(c, b));
    if len(n) < 1.0 { [1.0, 0.0, 0.0] } else { scale(n, 1.0 / len(n)) }
}

/// Whether a name fits a pattern with at most one `*`.
fn fits(pattern: &str, name: &str) -> bool {
    match pattern.split_once('*') {
        None => pattern == name,
        Some((a, b)) => name.len() >= a.len() + b.len() && name.starts_with(a) && name.ends_with(b),
    }
}

impl Creature {
    fn matter(&self, w: &str) -> Result<usize, String> {
        self.matters.iter().position(|m| m.key == w).ok_or_else(|| format!("no material \"{w}\" above this line"))
    }
    fn layer(&self, w: &str) -> Result<usize, String> {
        self.layers.iter().position(|m| m.name == w).ok_or_else(|| format!("no layers \"{w}\" above this line"))
    }
    fn part(&self, w: &str) -> Result<usize, String> {
        self.parts.iter().position(|m| m.name == w).ok_or_else(|| format!("no part \"{w}\" above this line"))
    }
    fn on(&self, w: &str) -> Result<On, String> {
        if w == "*" {
            return Ok(On::All);
        }
        let mut out = Vec::new();
        for pat in w.split(',') {
            let was = out.len();
            out.extend(self.parts.iter().enumerate().filter(|(_, p)| fits(pat, &p.name)).map(|(i, _)| i));
            if out.len() == was {
                return Err(format!("no part above this line fits \"{pat}\""));
            }
        }
        Ok(On::Some(out))
    }
    fn hang(&mut self, name: String, job: &str, parent: &str, at: P, layers: usize) -> Result<usize, String> {
        let job = PART_JOBS.iter().find(|j| **j == job).ok_or_else(|| format!("\"{job}\" is no part's job: {}", PART_JOBS.join(", ")))?;
        let parent = if parent == "-" { None } else { Some(self.part(parent)?) };
        if parent.is_none() != self.parts.is_empty() {
            return Err("the first part is the trunk (parent \"-\"), and every other hangs from a part".into());
        }
        if self.part(&name).is_ok() {
            return Err(format!("there is already a part \"{name}\""));
        }
        if self.parts.len() == MAX_PARTS {
            return Err(format!("a creature has at most {MAX_PARTS} parts"));
        }
        self.parts.push(Part { name, parent, job, at, layers, bend: [1.0, 0.0, 0.0], swings: Vec::new() });
        Ok(self.parts.len() - 1)
    }
}

/// A smooth curve through the points (Catmull-Rom), at `t` 0..1.
fn curve(p: &[(P, f64)], t: f64) -> (P, f64) {
    let n = p.len() - 1;
    let i = ((t * n as f64) as usize).min(n - 1);
    let u = t * n as f64 - i as f64;
    let g = |k: isize| {
        let (q, r) = p[k.clamp(0, n as isize) as usize];
        [q[0], q[1], q[2], r]
    };
    let k = i as isize;
    let (a, b, c, d) = (g(k - 1), g(k), g(k + 1), g(k + 2));
    let o: [f64; 4] = std::array::from_fn(|j| {
        0.5 * (2.0 * b[j] + (c[j] - a[j]) * u + (2.0 * a[j] - 5.0 * b[j] + 4.0 * c[j] - d[j]) * u * u + (3.0 * b[j] - a[j] - 3.0 * c[j] + d[j]) * u * u * u)
    });
    ([o[0], o[1], o[2]], o[3].max(0.0))
}

/// Reads a creature file.
pub fn parse(text: &str) -> Result<Creature, String> {
    let mut c = Creature { blend: 20.0, signal: vec!["signals"], blood: "none".into(), ..Default::default() };
    let mut begun = false;
    let mut kits = Kits { world: WORLD, done: Vec::new(), open: None };
    for (n, line) in text.lines().enumerate() {
        // ("# " starts a remark; "#8a4b32" is a colour)
        let line = if line.trim_start().starts_with('#') { "" } else { line.split(" # ").next().unwrap_or("") }.trim();
        if line.is_empty() {
            continue;
        }
        if !begun {
            if line != "clash-creature 1" {
                return Err(format!("line {}: a creature file begins \"clash-creature 1\"", n + 1));
            }
            begun = true;
            continue;
        }
        kits.line(&mut c, line).map_err(|e| format!("line {}: {e}\n  {line}", n + 1))?;
    }
    if let Some((name, _)) = kits.open {
        return Err(format!("the kit \"{name}\" has no \"end\""));
    }
    if c.parts.is_empty() {
        return Err("a creature needs a trunk: part <name> trunk - <x y z> <layers>".into());
    }
    Ok(c)
}

/// Kits: lines written once and stamped anywhere, turned and scaled.
struct Kits {
    world: Frame,
    done: Vec<(String, Vec<String>)>,
    open: Option<(String, Vec<String>)>,
}

impl Kits {
    fn line(&mut self, c: &mut Creature, line: &str) -> Result<(), String> {
        let key = line.split_whitespace().next().unwrap_or("").trim_end_matches('~');
        match (&mut self.open, key) {
            (Some(_), "kit" | "stamp") => Err("a kit holds no other kit".into()),
            (Some(_), "end") => {
                self.done.extend(self.open.take());
                Ok(())
            }
            (Some((_, lines)), _) => {
                lines.push(line.into());
                Ok(())
            }
            (None, "kit") => {
                self.open = Some((line.split_whitespace().nth(1).ok_or("a kit has a name")?.into(), Vec::new()));
                Ok(())
            }
            // everything after it, this much bigger
            (None, "scale") => twice(line, WORLD, |w| {
                if !c.parts.is_empty() {
                    return Err("scale comes before the first part".into());
                }
                self.world.scale = w.size("the scale")?;
                Ok(())
            }),
            (None, "stamp") => twice(line, self.world, |w| {
                // stamp <kit> <name> <parent> <x y z> [turn x y z] [scale k]
                let kit = w.next("the kit")?;
                let (_, lines) = self.done.iter().find(|(n, _)| n == kit).ok_or_else(|| format!("no kit \"{kit}\" above this line"))?;
                let name = w.next("its name")?;
                let parent = w.next("the part it hangs from")?;
                let at = w.three("where it goes")?;
                let turn = w.turn()?;
                let k = if w.of.get(w.at) == Some(&"scale") { w.at += 1; w.size("the scale")? } else { 1.0 };
                let frame = w.frame.inner(at, turn, k);
                for l in lines {
                    let l = l.replace('%', name).replace('^', parent);
                    twice(&l, frame, |w| read(c, w, &l)).map_err(|e| format!("{e}\n  in the kit: {l}"))?;
                }
                Ok(())
            }),
            (None, _) => twice(line, self.world, |w| read(c, w, line)),
        }
    }
}

/// A line with a ~ is done twice: left (-l, as written), then right (-r,
/// mirrored).
fn twice(line: &str, frame: Frame, mut f: impl FnMut(&mut Words) -> Result<(), String>) -> Result<(), String> {
    let prose = matches!(line.split_whitespace().next(), Some("about" | "title"));
    let sides: &[&str] = if line.contains('~') && !prose { &["-l", "-r"] } else { &[""] };
    for side in sides {
        let made: Vec<String> = line.split_whitespace().enumerate().map(|(i, w)| w.replace('~', if i == 0 { "" } else { side })).collect();
        let frame = if *side == "-r" { frame.mirrored() } else { frame };
        let mut w = Words { of: made.iter().map(String::as_str).collect(), at: 0, frame };
        w.next("a word")?;
        f(&mut w)?;
        w.done()?;
    }
    Ok(())
}

fn read(c: &mut Creature, w: &mut Words, line: &str) -> Result<(), String> {
    let key = w.of[0];
    let rest = |w: &mut Words| {
        w.at = w.of.len();
        line.split_once(char::is_whitespace).map_or(String::new(), |(_, r)| r.trim().to_string())
    };
    match key {
        "name" => c.name = w.next("the name")?.into(),
        "title" => c.title = rest(w),
        "about" => {
            let more = rest(w);
            c.about = format!("{} {more}", c.about).trim().into();
        }
        "blood" => c.blood = w.next("blood (none, or a word for it)")?.into(),
        "blend" => c.blend = w.num("the blend, mm")?.max(0.0),
        "material" => {
            let key = w.next("the material's name")?.to_string();
            let job = w.next("the material's job")?;
            let (job, tissue) = *JOBS.iter().find(|(j, _)| *j == job)
                .ok_or_else(|| format!("\"{job}\" is no material's job: {}", JOBS.map(|j| j.0).join(", ")))?;
            let density = w.size("density, kg/m3")? as i64;
            let mut figures = [0; 5];
            for (f, what) in figures.iter_mut().zip(["shear yield", "shear fail", "impact yield", "impact fail", "absorb"]) {
                *f = w.num(what)? as i32;
            }
            let rgb = w.rgb()?;
            if c.matter(&key).is_ok() {
                return Err(format!("there is already a material \"{key}\""));
            }
            if c.matters.len() == 32 {
                return Err("a creature has at most 32 materials".into());
            }
            c.matters.push(Matter { key, job, tissue, density, figures, rgb });
        }
        "layers" => {
            let name = w.next("the layers' name")?.to_string();
            let mut of = Vec::new();
            loop {
                let m = c.matter(w.next("a material")?)?;
                if !w.more() {
                    of.push((m, 0.0));
                    break;
                }
                of.push((m, w.size("a layer's depth, mm")?));
            }
            c.layers.push(Layers { name, of });
        }
        "signal" => {
            c.signal.clear();
            while w.more() {
                let j = w.next("a job")?;
                c.signal.push(JOBS.iter().find(|(k, _)| *k == j).ok_or_else(|| format!("\"{j}\" is no material's job"))?.0);
            }
        }
        "part" => {
            let name = w.next("the part's name")?.to_string();
            let job = w.next("the part's job")?;
            let parent = w.next("the part it hangs from (- for the trunk)")?;
            let at = w.place("its joint")?;
            let layers = c.layer(w.next("its layers")?)?;
            c.hang(name, job, parent, at, layers)?;
        }
        "swing" => {
            let on = c.on(w.next("a part")?)?;
            let word = w.next("an axis (x, y, z or bend)")?;
            let axis = if word == "bend" { None } else { Some(w.frame.axis(WORLD.axes[axis_of(word)?])) };
            let (lo, hi) = (w.num("the least angle")?, w.num("the most angle")?);
            if lo > 0.0 || hi < 0.0 {
                return Err("a swing holds 0, the pose it is sculpted in: least 0 or under, most 0 or over".into());
            }
            for (i, p) in c.parts.iter_mut().enumerate() {
                if on.has(i) {
                    let axis = axis.unwrap_or(p.bend);
                    p.swings.retain(|s| dot(s.axis, axis) < 0.99);
                    p.swings.push(Swing { axis, lo, hi });
                }
            }
        }
        "ball" | "gem" | "limb" => {
            let part = c.part(w.next("a part")?)?;
            for f in w.forms(key)? {
                c.forms.push((part, f));
            }
        }
        // a jointed limb: a part for each straight piece
        "leg" | "arm" => {
            let name = w.next("its name")?.to_string();
            let mut parent = w.next("the part it hangs from")?.to_string();
            let layers = c.layer(w.next("its layers")?)?;
            let p = w.string()?;
            for (i, s) in p.windows(2).enumerate() {
                let end = i + 2 == p.len();
                let job = match (key, end) { ("leg", true) => "foot", ("arm", true) => "claw", (k, _) => k };
                let me = format!("{name}-{}", i + 1);
                let ix = c.hang(me.clone(), job, &parent, s[0].0, layers)?;
                c.forms.push((ix, Form::Limb(s[0].0, s[1].0, s[0].1, s[1].1)));
                let k = i.clamp(1, (p.len() - 2).max(1));
                if p.len() > 2 {
                    c.parts[ix].bend = bend(p[k - 1].0, p[k].0, p[k + 1].0);
                }
                parent = me;
            }
        }
        // a bending limb: `n` parts along a smooth curve
        "chain" => {
            let name = w.next("its name")?.to_string();
            let job = w.next("its job")?;
            let mut parent = w.next("the part it hangs from")?.to_string();
            let layers = c.layer(w.next("its layers")?)?;
            let n = w.size("how many parts")? as usize;
            if !(1..=MAX_PARTS).contains(&n) {
                return Err(format!("a chain has 1 to {MAX_PARTS} parts"));
            }
            let p = w.string()?;
            const FINE: usize = 5;
            for i in 0..n {
                let at = |k: usize| curve(&p, (i * FINE + k) as f64 / (n * FINE) as f64);
                let me = format!("{name}-{}", i + 1);
                let ix = c.hang(me.clone(), job, &parent, at(0).0, layers)?;
                for k in 0..FINE {
                    let (a, b) = (at(k), at(k + 1));
                    c.forms.push((ix, Form::Limb(a.0, b.0, a.1, b.1)));
                }
                parent = me;
            }
        }
        "carve" => {
            let on = c.on(w.next("the parts")?)?;
            let kind = w.next("a shape")?;
            for f in w.forms(kind)? {
                c.carves.push((on.clone(), f));
            }
        }
        "patch" => {
            let layers = c.layer(w.next("its layers")?)?;
            let on = c.on(w.next("the parts")?)?;
            let kind = w.next("a shape")?;
            for f in w.forms(kind)? {
                c.patches.push((layers, on.clone(), f));
            }
        }
        "gap" => {
            let layers = c.layer(w.next("its layers")?)?;
            let mm = w.size("how far round the joint, mm")?;
            let on = c.on(w.next("the parts whose joints")?)?;
            c.gaps.push((layers, mm, on));
        }
        "rough" => {
            let on = c.on(w.next("the parts")?)?;
            c.rough.push((on, w.size("how rough, mm")?, w.size("how far across, mm")?));
        }
        "organ" => {
            let name = w.next("its name")?.to_string();
            let matter = c.matter(w.next("its material")?)?;
            let part = c.part(w.next("the part it is in")?)?;
            let kind = w.next("a shape")?;
            let forms = w.forms(kind)?;
            // (a line more of the same organ adds to it)
            let full = c.organs.len() == 100;
            match c.organs.iter_mut().find(|o| o.name == name) {
                Some(o) if (o.matter, o.part) == (matter, part) => o.forms.extend(forms),
                Some(_) => return Err(format!("there is already an organ \"{name}\" of another material or part")),
                None if full => return Err("a creature has at most 100 organs".into()),
                None => c.organs.push(Organ { name, matter, part, forms }),
            }
        }
        "wire" => {
            let matter = c.matter(w.next("its material")?)?;
            let radius = w.size("its radius, mm")?;
            let organ = w.next("the organ it runs from")?.to_string();
            if !c.organs.iter().any(|o| o.name == organ) {
                return Err(format!("no organ \"{organ}\" above this line"));
            }
            let to = c.on(w.next("the parts it runs to")?)?;
            c.wires.push(Wire { matter, radius, organ, to });
        }
        "paint" => {
            let rgb = w.rgb()?;
            let on = c.on(w.next("the parts")?)?;
            let kind = w.next("where: up, bands, blots, ball or limb")?;
            let at = match kind {
                "up" => vec![Where::Up(w.num("how far up it faces, per mille")?)],
                "bands" => vec![Where::Bands(axis_of(w.next("an axis")?)?, w.size("how far apart, mm")?, w.size("how wide, mm")?)],
                "blots" => vec![Where::Blots(w.num("the share, per mille")?, w.size("how far across, mm")?)],
                k => w.forms(k)?.into_iter().map(Where::In).collect(),
            };
            c.paints.extend(at.into_iter().map(|at| Paint { rgb, on: on.clone(), at }));
        }
        "cracks" => {
            let key = w.next("a material")?;
            let of = c.matter(key)?;
            if c.matters[of].tissue != Tissue::Bone {
                return Err(format!("only a material that holds cracks, and \"{key}\" {}", c.matters[of].job));
            }
            c.cracks.push((of, w.size("the force that breaks a piece out")? as i64, w.size("how far round the blow, mm")?));
        }
        "dies" => {
            let n = w.size("how many organs")? as usize;
            let mut of = Vec::new();
            while w.more() {
                let pat = w.next("an organ")?;
                let was = of.len();
                of.extend(c.organs.iter().filter(|o| fits(pat, &o.name)).map(|o| o.name.clone()));
                if of.len() == was {
                    return Err(format!("no organ above this line fits \"{pat}\""));
                }
            }
            if n > of.len() {
                return Err(format!("dies when {n} organs are lost, but names {}", of.len()));
            }
            c.dies = Some((n, of));
        }
        "walk" => {
            let mut k = Walk {
                speed: w.size("how fast, mm a second")?,
                stride_ms: w.size("how long a stride takes, ms")?,
                lift: w.size("how high a foot is lifted, mm")?,
                down: w.size("the share of a stride a foot is down, per mille")?,
                side: false,
            };
            if !(200.0..=950.0).contains(&k.down) {
                return Err("a foot is down for 200 to 950 per mille of a stride".into());
            }
            if w.more() {
                match w.next("sideways")? {
                    "sideways" => k.side = true,
                    x => return Err(format!("sideways, or nothing, not \"{x}\"")),
                }
            }
            c.walk = Some(k);
        }
        "step" => {
            let on = c.on(w.next("a foot")?)?;
            let at = w.num("where in the stride it comes down, per mille")?;
            for i in (0..c.parts.len()).filter(|&i| on.has(i)) {
                if c.parts[i].job != "foot" {
                    return Err(format!("{} is no foot", c.parts[i].name));
                }
                c.steps.push((i, at));
            }
        }
        "holds" => {
            let item = w.next("what it holds")?.to_string();
            if !HELD.iter().any(|(n, _)| *n == item) {
                return Err(format!("nothing called \"{item}\" to hold: {}", HELD.map(|h| h.0).join(", ")));
            }
            let part = c.part(w.next("the part that holds it")?)?;
            let at = w.place("where the grip is")?;
            let t = w.turn()?;
            c.holds = Some((item, part, at, w.frame.inner([0.0; 3], t, 1.0).axes));
        }
        "stance" => c.moves.push(Move { name: "stance".into(), title: "Stance".into(), ms: 0.0, sets: Vec::new(), blow: None }),
        "attack" => {
            let name = w.next("its name")?.to_string();
            let ms = w.size("how long it takes, ms")?;
            let title = w.of[w.at..].join(" ");
            w.at = w.of.len();
            c.moves.push(Move { title: if title.is_empty() { name.clone() } else { title }, name, ms, sets: Vec::new(), blow: None });
        }
        // at <ms> body|reach|turn|foot|hit ...: of the attack above it
        "at" => {
            let ms = w.num("when, ms")?;
            let kind = w.next("body, reach, turn, foot or hit")?;
            let long = c.moves.last().ok_or("an \"at\" follows an attack, or the stance")?.ms;
            if !(0.0..=long).contains(&ms) {
                return Err(format!("the move above lasts {long:.0} ms, so nothing is at {ms:.0}"));
            }
            let k = w.frame.scale;
            let mut sets = Vec::new();
            match kind {
                "body" => {
                    let by = w.three("how far")?;
                    let t = w.turn()?;
                    sets.push(Set::Body(scale(w.frame.way(by), k), w.frame.axis(t)));
                }
                "reach" => {
                    let part = c.part(w.next("the part whose joint goes there")?)?;
                    let to = w.place("where")?;
                    let t = w.turn()?;
                    sets.push(Set::Reach(part, to, w.frame.axis(t)));
                }
                "turn" => {
                    let on = c.on(w.next("the parts")?)?;
                    let word = w.next("an axis (x, y, z or bend)")?;
                    let axis = if word == "bend" { None } else { Some(w.frame.axis(WORLD.axes[axis_of(word)?])) };
                    let deg = w.num("degrees")?;
                    sets.extend((0..c.parts.len()).filter(|&i| on.has(i)).map(|i| Set::Turn(i, axis.unwrap_or(c.parts[i].bend), deg)));
                }
                "foot" => {
                    let on = c.on(w.next("the feet")?)?;
                    let by = w.three("how far")?;
                    let by = scale(w.frame.way(by), k);
                    for i in (0..c.parts.len()).filter(|&i| on.has(i)) {
                        if c.parts[i].job != "foot" {
                            return Err(format!("{} is no foot", c.parts[i].name));
                        }
                        sets.push(Set::Foot(i, by));
                    }
                }
                "hit" => {
                    let at = w.place("where")?;
                    sets.push(Set::Hit(at, w.size("how far across, mm")? * k));
                }
                x => return Err(format!("\"{x}\" is nothing a move sets: body, reach, turn, foot, hit")),
            }
            c.moves.last_mut().expect("checked above").sets.extend(sets.into_iter().map(|s| (ms, s)));
        }
        // blow <from ms> <to ms> <part> <edge|point|blunt> <force> <half mm> <x y z> <x y z>
        "blow" => {
            let long = c.moves.last().filter(|m| m.ms > 0.0).ok_or("a \"blow\" follows an attack")?.ms;
            let (from, to) = (w.num("from when, ms")?, w.num("to when, ms")?);
            if !(0.0 <= from && from < to && to <= long) {
                return Err(format!("a blow falls from one moment to a later one, within the {long:.0} ms of its attack"));
            }
            let part = c.part(w.next("the part that strikes")?)?;
            let contact = match w.next("edge, point or blunt")? {
                "edge" => Contact::Edged,
                "point" => Contact::Piercing,
                "blunt" => Contact::Blunt,
                x => return Err(format!("edge, point or blunt, not \"{x}\"")),
            };
            let force = w.size("how hard")?;
            let half = w.size("half its thickness, mm")? * w.frame.scale;
            let ends = [w.place("one end")?, w.place("the other end")?];
            if len(sub(ends[1], ends[0])) < 40.0 {
                return Err("what strikes is at least 40 mm long".into());
            }
            c.moves.last_mut().expect("checked above").blow = Some(Blow { from, to, part, contact, force, half, ends });
        }
        "expect" => {
            let e = match w.next("what is expected")? {
                "joined" => Expect::Joined,
                "wired" => Expect::Wired,
                "stands" => Expect::Stands,
                "parts" => Expect::Parts(w.num("how many")? as usize),
                "under" => Expect::VoxelsUnder(w.num("how many voxels")? as usize),
                "height" => Expect::HeightMm(w.num("the least, mm")?, w.num("the most, mm")?),
                "cover" => {
                    let o = w.next("an organ")?.to_string();
                    if !c.organs.iter().any(|x| x.name == o) {
                        return Err(format!("no organ \"{o}\" above this line"));
                    }
                    let over = match w.next("over or under")? {
                        "over" => true,
                        "under" => false,
                        x => return Err(format!("over or under, not \"{x}\"")),
                    };
                    Expect::Cover(o, over, w.num("mm")?)
                }
                x => return Err(format!("\"{x}\" is nothing to expect: joined, wired, stands, parts, under, height, cover")),
            };
            c.expects.push((w.of[1..].join(" "), e));
        }
        k => return Err(format!("\"{k}\" is no word this format knows (docs/creature-format.md)")),
    }
    Ok(())
}
