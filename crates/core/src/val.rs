//! A plain page record (an object of numbers, flags, strings, lists and
//! records), as the mind's modules read and build them, with JavaScript's
//! own rules for what is true, what a number is and what a missing key
//! gives. It crosses to and from the page on a tape of f64s:
//!
//! 0 undefined, 1 null, 2 false, 3 true, 4 a number (then the number),
//! 5 a string (then its number in the string table), 6 a list (then its
//! length, then each item), 7 a record (then its key count, then each key's
//! number in the string table and its value), 8 an object the page keeps
//! (then its index in the page's list for this call: the core can only pass
//! it on, test it present, or drop it), 9 an object the page keeps whose
//! contents the core reads too (then its index, then the value: handed back
//! untouched it goes back as that same object), 10 a string new to the
//! table (then its length and each UTF-16 unit; it takes the next number).
//!
//! The string table is one list both sides keep alike: a string either
//! side sends first goes with its units, and from then on by its number.
//! It only grows (the mind's words, keys and the page's names are few).

#[derive(Clone, Debug, PartialEq)]
pub enum Val {
    Undef,
    Null,
    Bool(bool),
    Num(f64),
    Str(Sym),
    Arr(Vec<Val>),
    Obj(Vec<(Sym, Val)>),
    Ref(u32),
    /// A page object (its index) and what it holds.
    Kept(u32, Box<Val>),
}

pub static UNDEF: Val = Val::Undef;

/// A string by its number in the string table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sym(pub u32);

struct Table {
    strs: Vec<&'static str>,
    ids: std::collections::HashMap<&'static str, u32>,
    /// How many of the table's strings the page knows.
    told: usize,
}

static mut TABLE: Option<Table> = None;

#[allow(static_mut_refs)]
fn table() -> &'static mut Table {
    unsafe { TABLE.get_or_insert_with(|| Table { strs: Vec::new(), ids: std::collections::HashMap::new(), told: 0 }) }
}

impl Sym {
    pub fn of(s: &str) -> Sym {
        let t = table();
        if let Some(&id) = t.ids.get(s) {
            return Sym(id);
        }
        let k: &'static str = Box::leak(s.to_string().into_boxed_str());
        let id = t.strs.len() as u32;
        t.strs.push(k);
        t.ids.insert(k, id);
        Sym(id)
    }
    pub fn as_str(self) -> &'static str {
        table().strs[self.0 as usize]
    }
}

impl Val {
    /// What a kept object holds (anything else, itself).
    pub fn inner(&self) -> &Val {
        match self {
            Val::Kept(_, v) => v,
            v => v,
        }
    }
    /// `{ ...x }`: a new record of `x`'s keys (an empty one for no record).
    pub fn spread(&self) -> Val {
        match self.inner() {
            Val::Obj(kv) => Val::Obj(kv.clone()),
            _ => Val::obj(),
        }
    }
    /// `x.slice()`: a new list of the same items.
    pub fn slice(&self) -> Val {
        match self.inner() {
            Val::Arr(a) => Val::Arr(a.clone()),
            _ => Val::Arr(Vec::new()),
        }
    }
    /// `x.key` (undefined when missing or `x` is no record).
    pub fn get(&self, key: &str) -> &Val {
        match self.inner() {
            Val::Obj(kv) => kv.iter().find(|(k, _)| k.as_str() == key).map(|(_, v)| v).unwrap_or(&UNDEF),
            _ => &UNDEF,
        }
    }
    /// `x[i]` of a list.
    pub fn at(&self, i: usize) -> &Val {
        match self.inner() {
            Val::Arr(a) => a.get(i).unwrap_or(&UNDEF),
            _ => &UNDEF,
        }
    }
    /// `x.key = v` (a new key goes last, as on the page).
    pub fn set(&mut self, key: &str, v: Val) {
        if let Val::Obj(kv) = self {
            if let Some(slot) = kv.iter_mut().find(|(k, _)| k.as_str() == key) {
                slot.1 = v;
            } else {
                kv.push((Sym::of(key), v));
            }
        }
    }
    pub fn obj() -> Val {
        Val::Obj(Vec::new())
    }
    pub fn items(&self) -> &[Val] {
        match self.inner() {
            Val::Arr(a) => a,
            _ => &[],
        }
    }
    pub fn len(&self) -> usize {
        match self.inner() {
            Val::Arr(a) => a.len(),
            Val::Str(s) => s.as_str().encode_utf16().count(),
            _ => 0,
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    /// `!!x`.
    pub fn truthy(&self) -> bool {
        match self {
            Val::Undef | Val::Null => false,
            Val::Bool(b) => *b,
            Val::Num(n) => *n != 0.0 && !n.is_nan(),
            Val::Str(s) => !s.as_str().is_empty(),
            _ => true,
        }
    }
    /// `x === undefined || x === null`.
    pub fn nullish(&self) -> bool {
        matches!(self, Val::Undef | Val::Null)
    }
    pub fn is_undef(&self) -> bool {
        matches!(self, Val::Undef)
    }
    /// `Number(x)` (what `<`, `>` and arithmetic make of it).
    pub fn num(&self) -> f64 {
        match self {
            Val::Null => 0.0,
            Val::Bool(b) => *b as u8 as f64,
            Val::Num(n) => *n,
            Val::Str(s) => {
                let t = s.as_str().trim();
                if t.is_empty() {
                    0.0
                } else {
                    t.parse().unwrap_or(f64::NAN)
                }
            }
            _ => f64::NAN,
        }
    }
    /// `x || d` for a number.
    pub fn or(&self, d: f64) -> f64 {
        if self.truthy() { self.num() } else { d }
    }
    /// `Number.isFinite(x)`.
    pub fn finite(&self) -> bool {
        matches!(self, Val::Num(n) if n.is_finite())
    }
    /// `x === s`.
    pub fn is(&self, s: &str) -> bool {
        matches!(self, Val::Str(t) if t.as_str() == s)
    }
    pub fn str(&self) -> Option<&'static str> {
        match self {
            Val::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }
    /// `[a, b]`.
    pub fn pair(a: f64, b: f64) -> Val {
        Val::Arr(vec![Val::Num(a), Val::Num(b)])
    }
    /// A list's numbers (`p[0]`, `p[1]`, ...; NaN where not a number).
    pub fn n(&self, i: usize) -> f64 {
        self.at(i).num()
    }
}

impl From<f64> for Val {
    fn from(n: f64) -> Val {
        Val::Num(n)
    }
}
impl From<bool> for Val {
    fn from(b: bool) -> Val {
        Val::Bool(b)
    }
}
impl From<&str> for Val {
    fn from(s: &str) -> Val {
        Val::Str(Sym::of(s))
    }
}
impl From<String> for Val {
    fn from(s: String) -> Val {
        Val::Str(Sym::of(&s))
    }
}

/// Reads a value off tape `t` from `*i`.
pub fn read(t: &[f64], i: &mut usize) -> Val {
    let tag = t[*i] as u32;
    *i += 1;
    match tag {
        0 => Val::Undef,
        1 => Val::Null,
        2 => Val::Bool(false),
        3 => Val::Bool(true),
        4 => {
            *i += 1;
            Val::Num(t[*i - 1])
        }
        5 => Val::Str(read_sym(t, i)),
        6 => {
            let n = t[*i] as usize;
            *i += 1;
            Val::Arr((0..n).map(|_| read(t, i)).collect())
        }
        7 => {
            let n = t[*i] as usize;
            *i += 1;
            Val::Obj(
                (0..n)
                    .map(|_| {
                        let k = read_sym(t, i);
                        (k, read(t, i))
                    })
                    .collect(),
            )
        }
        8 => {
            *i += 1;
            Val::Ref(t[*i - 1] as u32)
        }
        9 => {
            let r = t[*i] as u32;
            *i += 1;
            Val::Kept(r, Box::new(read(t, i)))
        }
        _ => {
            // (a new string, then what was to be read)
            let n = t[*i] as usize;
            *i += 1;
            let units: Vec<u16> = t[*i..*i + n].iter().map(|&u| u as u16).collect();
            *i += n;
            let tb = table();
            let s = String::from_utf16_lossy(&units);
            let k: &'static str = Box::leak(s.into_boxed_str());
            let id = tb.strs.len() as u32;
            tb.strs.push(k);
            tb.ids.entry(k).or_insert(id);
            tb.told = tb.strs.len();
            read(t, i)
        }
    }
}

/// A string's number at `*i`, after any new strings defined ahead of it.
fn read_sym(t: &[f64], i: &mut usize) -> Sym {
    let id = t[*i] as u32;
    *i += 1;
    Sym(id)
}

/// Writes `v` onto tape `t` (new strings first sent with their units).
pub fn write(t: &mut Vec<f64>, v: &Val) {
    match v {
        Val::Undef => t.push(0.0),
        Val::Null => t.push(1.0),
        Val::Bool(b) => t.push(if *b { 3.0 } else { 2.0 }),
        Val::Num(n) => {
            t.push(4.0);
            t.push(*n);
        }
        Val::Str(s) => {
            tell(t, *s);
            t.push(5.0);
            t.push(s.0 as f64);
        }
        Val::Arr(a) => {
            t.push(6.0);
            t.push(a.len() as f64);
            for x in a {
                write(t, x);
            }
        }
        Val::Obj(kv) => {
            for (k, _) in kv {
                tell(t, *k);
            }
            t.push(7.0);
            t.push(kv.len() as f64);
            for (k, x) in kv {
                t.push(k.0 as f64);
                write(t, x);
            }
        }
        Val::Ref(r) | Val::Kept(r, _) => {
            t.push(8.0);
            t.push(*r as f64);
        }
    }
}

/// Sends the page every string it does not know yet (at the head of an
/// answer, so both tables are alike again before the page sends any).
pub fn tell_all(t: &mut Vec<f64>) {
    let n = table().strs.len();
    if n > 0 {
        tell(t, Sym(n as u32 - 1));
    }
}

/// Sends the page every string up to `s` it does not know yet.
fn tell(t: &mut Vec<f64>, s: Sym) {
    let tb = table();
    while tb.told <= s.0 as usize {
        let st = tb.strs[tb.told];
        t.push(10.0);
        let at = t.len();
        t.push(0.0);
        let mut n = 0;
        for u in st.encode_utf16() {
            t.push(u as f64);
            n += 1;
        }
        t[at] = n as f64;
        tb.told += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_record_crosses_and_back() {
        let mut v = Val::obj();
        v.set("goal", Val::pair(1.5, -0.0));
        v.set("say", "careful on the ice".into());
        v.set("attack", Val::Ref(3));
        v.set("pace", Val::Null);
        v.set("x", Val::Undef);
        // (read back as the page would send it: its strings already told)
        let mut t = Vec::new();
        table().told = table().strs.len();
        write(&mut t, &v);
        let mut i = 0;
        assert_eq!(read(&t, &mut i), v);
        assert_eq!(i, t.len());
        assert!(!v.get("missing").truthy() && v.get("pace").num() == 0.0 && v.get("x").num().is_nan());
    }
}
