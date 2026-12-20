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
//! table (then its length and each UTF-16 unit; it takes the next number),
//! 11 a pinned page object (then its pin: [`Pinned`]). An answer starts
//! with the pins made and let go ([`tell_pins`]).
//!
//! The string table is one list both sides keep alike: a string either
//! side sends first goes with its units, and from then on by its number.
//! It only grows (the mind's words, keys and the page's names are few).

#[derive(Clone, Debug, PartialEq, Default)]
pub enum Val {
    #[default]
    Undef,
    Null,
    Bool(bool),
    Num(f64),
    Str(Sym),
    Arr(Vec<Val>),
    Obj(Vec<(Sym, Val)>),
    Ref(Handle),
    /// A page object and what it holds.
    Kept(Handle, std::rc::Rc<Val>),
}

/// A page object: by its index in this call's list, or pinned (kept by the
/// page across calls for as long as the core holds it: [`Pinned`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Handle {
    Call(u32),
    Pin(u32),
}

/// Pins made this call (pin, index in the call's list) and pins let go,
/// told the page with the answer.
static mut PINNED: Vec<(u32, u32)> = Vec::new();
static mut RELEASED: Vec<u32> = Vec::new();
static mut NEXT_PIN: u32 = 0;

/// A value the core keeps past the call: its page objects pinned, and let
/// go when it is dropped.
#[derive(Debug)]
pub struct Pinned(pub Val);

impl Pinned {
    #[allow(static_mut_refs)]
    pub fn new(v: &Val) -> Pinned {
        fn pin(v: &Val) -> Val {
            let h = |h: Handle| match h {
                Handle::Call(r) => unsafe {
                    let p = NEXT_PIN;
                    NEXT_PIN = NEXT_PIN.wrapping_add(1);
                    PINNED.push((p, r));
                    Handle::Pin(p)
                },
                pinned => pinned,
            };
            match v {
                Val::Ref(x) => Val::Ref(h(*x)),
                Val::Kept(x, inner) => Val::Kept(h(*x), std::rc::Rc::new(pin(inner))),
                Val::Arr(a) => Val::Arr(a.iter().map(pin).collect()),
                Val::Obj(kv) => Val::Obj(kv.iter().map(|(k, x)| (*k, pin(x))).collect()),
                x => x.clone(),
            }
        }
        Pinned(pin(v))
    }
}

impl Drop for Pinned {
    #[allow(static_mut_refs)]
    fn drop(&mut self) {
        fn walk(v: &Val) {
            match v {
                Val::Ref(Handle::Pin(p)) => unsafe { RELEASED.push(*p) },
                Val::Kept(x, inner) => {
                    if let Handle::Pin(p) = x {
                        unsafe { RELEASED.push(*p) }
                    }
                    walk(inner);
                }
                Val::Arr(a) => a.iter().for_each(walk),
                Val::Obj(kv) => kv.iter().for_each(|(_, x)| walk(x)),
                _ => {}
            }
        }
        walk(&self.0);
    }
}

/// The pins made and let go since last asked, onto the head of an answer:
/// [made, (pin, index)..., let go, pin...].
#[allow(static_mut_refs)]
pub fn tell_pins(t: &mut Vec<f64>) {
    let (made, gone) = unsafe { (&mut PINNED, &mut RELEASED) };
    t.push(made.len() as f64);
    for (p, r) in made.drain(..) {
        t.push(p as f64);
        t.push(r as f64);
    }
    t.push(gone.len() as f64);
    for p in gone.drain(..) {
        t.push(p as f64);
    }
}

/// `a === b`.
pub fn same(a: &Val, b: &Val) -> bool {
    match (a, b) {
        (Val::Num(x), Val::Num(y)) => x == y,
        (Val::Ref(x) | Val::Kept(x, _), Val::Ref(y) | Val::Kept(y, _)) => x == y,
        (Val::Arr(_) | Val::Obj(_), _) | (_, Val::Arr(_) | Val::Obj(_)) => false,
        _ => a == b,
    }
}

/// This immutable sentinel is always Undef and never contains an Rc.
struct Undef(Val);
unsafe impl Sync for Undef {}
static UNDEF_V: Undef = Undef(Val::Undef);
#[allow(non_snake_case)]
#[inline]
fn UNDEF_REF() -> &'static Val {
    &UNDEF_V.0
}

/// A string by its number in the string table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sym(pub u32, #[cfg(not(target_arch = "wasm32"))] &'static str);

#[derive(Default)]
struct Table {
    strs: Vec<&'static str>,
    ids: std::collections::HashMap<&'static str, u32>,
    /// How many of the table's strings the page knows.
    told: usize,
}

impl Table {
    fn intern(&mut self, s: &str) -> u32 {
        if let Some(&id) = self.ids.get(s) {
            return id;
        }
        let k: &'static str = Box::leak(s.to_string().into_boxed_str());
        let id = self.strs.len() as u32;
        self.strs.push(k);
        self.ids.insert(k, id);
        id
    }
}

// Each browser has its own single-threaded Wasm instance.
#[cfg(target_arch = "wasm32")]
#[allow(static_mut_refs)]
fn table() -> &'static mut Table {
    static mut TABLE: Option<Table> = None;
    unsafe { TABLE.get_or_insert_with(Table::default) }
}

#[cfg(target_arch = "wasm32")]
impl Sym {
    pub fn of(s: &str) -> Sym {
        Sym(table().intern(s))
    }

    pub fn as_str(self) -> &'static str {
        table().strs[self.0 as usize]
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn table() -> std::sync::MutexGuard<'static, Table> {
    use std::sync::{LazyLock, Mutex};
    static TABLE: LazyLock<Mutex<Table>> = LazyLock::new(|| Mutex::new(Table::default()));
    TABLE.lock().unwrap_or_else(|e| e.into_inner())
}

// Native matches can run concurrently. IDs must mean the same thing
// across threads. Cache only the symbols this thread has used. Keep
// the string in the symbol so record reads need no indirection.
#[cfg(not(target_arch = "wasm32"))]
impl Sym {
    pub fn of(s: &str) -> Sym {
        thread_local! {
            static IDS: std::cell::RefCell<std::collections::HashMap<&'static str, Sym>> = Default::default();
        }
        IDS.with_borrow_mut(|ids| {
            if let Some(&sym) = ids.get(s) {
                return sym;
            }
            let sym = {
                let mut all = table();
                let id = all.intern(s);
                Sym(id, all.strs[id as usize])
            };
            ids.insert(sym.1, sym);
            sym
        })
    }

    pub fn as_str(self) -> &'static str {
        self.1
    }
}

/// undefined, to lend.
pub fn undef() -> &'static Val {
    UNDEF_REF()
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
            Val::Obj(kv) => kv.iter().find(|(k, _)| k.as_str() == key).map(|(_, v)| v).unwrap_or(UNDEF_REF()),
            _ => UNDEF_REF(),
        }
    }
    /// The list's items, taken (a kept list's copied).
    pub fn into_items(self) -> Vec<Val> {
        match self {
            Val::Arr(a) => a,
            Val::Kept(_, v) => v.items().to_vec(),
            _ => Vec::new(),
        }
    }
    /// `x[i]` of a list.
    pub fn at(&self, i: usize) -> &Val {
        match self.inner() {
            Val::Arr(a) => a.get(i).unwrap_or(UNDEF_REF()),
            _ => UNDEF_REF(),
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
            Val::Ref(Handle::Call(t[*i - 1] as u32))
        }
        9 => {
            let r = t[*i] as u32;
            *i += 1;
            Val::Kept(Handle::Call(r), std::rc::Rc::new(read(t, i)))
        }
        _ => {
            // (a new string, then what was to be read)
            let n = t[*i] as usize;
            *i += 1;
            let units: Vec<u16> = t[*i..*i + n].iter().map(|&u| u as u16).collect();
            *i += n;
            let s = String::from_utf16_lossy(&units);
            let k: &'static str = Box::leak(s.into_boxed_str());
            // Release the native lock before reading another definition.
            {
                let tb = &mut *table();
                let id = tb.strs.len() as u32;
                tb.strs.push(k);
                tb.ids.entry(k).or_insert(id);
                tb.told = tb.strs.len();
            }
            read(t, i)
        }
    }
}

/// A string's number at `*i`, after any new strings defined ahead of it.
fn read_sym(t: &[f64], i: &mut usize) -> Sym {
    let id = t[*i] as u32;
    *i += 1;
    Sym(
        id,
        #[cfg(not(target_arch = "wasm32"))]
        table().strs[id as usize],
    )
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
            tell(t, s.0);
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
                tell(t, k.0);
            }
            t.push(7.0);
            t.push(kv.len() as f64);
            for (k, x) in kv {
                t.push(k.0 as f64);
                write(t, x);
            }
        }
        Val::Ref(h) | Val::Kept(h, _) => match h {
            Handle::Call(r) => {
                t.push(8.0);
                t.push(*r as f64);
            }
            Handle::Pin(p) => {
                t.push(11.0);
                t.push(*p as f64);
            }
        },
    }
}

/// Sends the page every string it does not know yet (at the head of an
/// answer, so both tables are alike again before the page sends any).
pub fn tell_all(t: &mut Vec<f64>) {
    let n = table().strs.len();
    if n > 0 {
        tell(t, n as u32 - 1);
    }
}

/// Sends the page every string up to `s` it does not know yet.
fn tell(t: &mut Vec<f64>, s: u32) {
    let tb = &mut *table();
    while tb.told <= s as usize {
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
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn native_hosts_share_symbol_ids_across_concurrent_table_growth() {
        let start = std::sync::Barrier::new(4);
        let all = std::thread::scope(|scope| {
            let hosts: Vec<_> = (0..4).map(|host| {
                let barrier = &start;
                scope.spawn(move || {
                    barrier.wait();
                    let mut own = Vec::new();
                    for i in 0..256 {
                        let key = format!("host-{host}-{i}");
                        let sym = Sym::of(&key);
                        own.push((sym, Sym::of(&format!("shared-{i}"))));
                        assert_eq!(sym.as_str(), key);
                    }
                    own
                })
            }).collect();
            hosts.into_iter().map(|h| h.join().unwrap()).collect::<Vec<_>>()
        });
        // IDs and lookups still agree after all four host caches are gone.
        for (host, symbols) in all.iter().enumerate() {
            for (i, &(own, shared)) in symbols.iter().enumerate() {
                assert_eq!(own.as_str(), format!("host-{host}-{i}"));
                assert_eq!(shared, all[0][i].1);
                assert_eq!(Sym::of(own.as_str()), own);
                assert_eq!(table().strs[own.0 as usize], own.as_str());
            }
        }
    }

    #[test]
    fn a_record_crosses_and_back() {
        let mut v = Val::obj();
        v.set("goal", Val::pair(1.5, -0.0));
        v.set("say", "careful on the ice".into());
        v.set("attack", Val::Ref(Handle::Call(3)));
        v.set("pace", Val::Null);
        v.set("x", Val::Undef);
        // (read back as the page would send it: its strings already told)
        let mut t = Vec::new();
        {
            let tb = &mut *table();
            tb.told = tb.strs.len();
        }
        write(&mut t, &v);
        let mut i = 0;
        assert_eq!(read(&t, &mut i), v);
        assert_eq!(i, t.len());
        assert!(!v.get("missing").truthy() && v.get("pace").num() == 0.0 && v.get("x").num().is_nan());
    }
}
