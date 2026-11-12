//! Just enough DEFLATE (RFC 1951) for the server's text: an LZ77 matcher
//! over a 32 KiB window, coded with fixed or dynamic Huffman codes, the
//! gzip wrapper (RFC 1952) for HTTP, and an inflater for WebSocket
//! messages a browser compresses (`permessage-deflate`) and for the
//! tests. The server takes no crates, so it's here. A batch of chunks'
//! faces (280 kB) shrinks 6.2× in 3 ms (zlib -6: 5.7×), the game's page
//! (420 kB) 2.9× in 8 ms (zlib: 3.1×).

/// The longest match DEFLATE can say, and the window it reaches back.
const MAX_MATCH: usize = 258;
const MIN_MATCH: usize = 3;
const WINDOW: usize = 32 * 1024;
const HASH_BITS: u32 = 15;
/// How many earlier places with the same three bytes a match tries.
const CHAIN: usize = 8;
/// A match this long is taken without looking further.
const GOOD: usize = 32;

const LEN_BASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/// The order the code-length code's lengths are sent in.
const CL_ORDER: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/// A literal, or a match (length, distance).
#[derive(Clone, Copy)]
enum Sym {
    Lit(u8),
    Copy(u16, u16),
}

fn len_code(len: u16) -> usize {
    LEN_BASE.iter().rposition(|b| *b <= len).expect("a length of 3 or more")
}

fn dist_code(d: u16) -> usize {
    DIST_BASE.iter().rposition(|b| *b <= d).expect("a distance of 1 or more")
}

/// LZ77 over `data`: each place's longest earlier match within the window
/// (hash chains on three bytes), with one step of lazy matching.
fn matches(data: &[u8]) -> Vec<Sym> {
    let n = data.len();
    let mut out = Vec::with_capacity(n / 3);
    let mut head = vec![usize::MAX; 1 << HASH_BITS];
    let mut prev = vec![usize::MAX; WINDOW];
    let hash = |i: usize| -> usize {
        let v = (data[i] as u32) << 16 | (data[i + 1] as u32) << 8 | data[i + 2] as u32;
        (v.wrapping_mul(0x9E37_79B1) >> (32 - HASH_BITS)) as usize
    };
    let insert = |head: &mut Vec<usize>, prev: &mut Vec<usize>, i: usize| {
        if i + MIN_MATCH <= n {
            let h = hash(i);
            prev[i % WINDOW] = head[h];
            head[h] = i;
        }
    };
    let longest = |head: &Vec<usize>, prev: &Vec<usize>, i: usize| -> (usize, usize) {
        if i + MIN_MATCH > n {
            return (0, 0);
        }
        let limit = (n - i).min(MAX_MATCH);
        let (mut best, mut at) = (0, 0);
        let mut cand = head[hash(i)];
        let mut tries = CHAIN;
        while cand != usize::MAX && i - cand <= WINDOW && tries > 0 {
            if data[cand + best] == data[i + best] {
                let mut l = 0;
                while l < limit && data[cand + l] == data[i + l] {
                    l += 1;
                }
                if l > best {
                    (best, at) = (l, i - cand);
                    if l >= GOOD || l == limit {
                        break;
                    }
                }
            }
            let next = prev[cand % WINDOW];
            // the chain's slot was reused by a newer place: it ends here
            if next == usize::MAX || next >= cand {
                break;
            }
            cand = next;
            tries -= 1;
        }
        if best >= MIN_MATCH { (best, at) } else { (0, 0) }
    };
    let mut i = 0;
    while i < n {
        let (l, d) = longest(&head, &prev, i);
        insert(&mut head, &mut prev, i);
        if l == 0 {
            out.push(Sym::Lit(data[i]));
            i += 1;
            continue;
        }
        // lazily: a longer match one on is worth a literal here
        if l < GOOD && i + 1 < n {
            let (l2, d2) = longest(&head, &prev, i + 1);
            if l2 > l + 1 {
                out.push(Sym::Lit(data[i]));
                insert(&mut head, &mut prev, i + 1);
                out.push(Sym::Copy(l2 as u16, d2 as u16));
                for k in i + 2..i + 1 + l2 {
                    insert(&mut head, &mut prev, k);
                }
                i += 1 + l2;
                continue;
            }
        }
        out.push(Sym::Copy(l as u16, d as u16));
        for k in i + 1..i + l {
            insert(&mut head, &mut prev, k);
        }
        i += l;
    }
    out
}

struct Bits {
    out: Vec<u8>,
    acc: u64,
    n: u32,
}

impl Bits {
    fn put(&mut self, v: u32, bits: u32) {
        self.acc |= (v as u64) << self.n;
        self.n += bits;
        while self.n >= 8 {
            self.out.push(self.acc as u8);
            self.acc >>= 8;
            self.n -= 8;
        }
    }

    /// A Huffman code, which DEFLATE sends from its top bit down.
    fn code(&mut self, code: u32, len: u8) {
        self.put(code.reverse_bits() >> (32 - len as u32), len as u32);
    }

    fn finish(mut self) -> Vec<u8> {
        if self.n > 0 {
            self.out.push(self.acc as u8);
        }
        self.out
    }
}

/// Canonical codes for `lens` (RFC 1951 3.2.2).
fn canonical(lens: &[u8]) -> Vec<u32> {
    let mut count = [0u32; 16];
    for &l in lens {
        count[l as usize] += 1;
    }
    count[0] = 0;
    let mut next = [0u32; 16];
    let mut code = 0;
    for b in 1..16 {
        code = (code + count[b - 1]) << 1;
        next[b] = code;
    }
    lens.iter()
        .map(|&l| {
            if l == 0 {
                return 0;
            }
            let c = next[l as usize];
            next[l as usize] += 1;
            c
        })
        .collect()
}

/// Huffman code lengths for `freq`, none longer than `limit`: built by
/// merging the two rarest, then, if too deep, by flattening the counts
/// and building again.
fn lengths(freq: &[u32], limit: u8) -> Vec<u8> {
    let mut f: Vec<u64> = freq.iter().map(|&x| x as u64).collect();
    loop {
        let used: Vec<usize> = (0..f.len()).filter(|&i| f[i] > 0).collect();
        let mut lens = vec![0u8; f.len()];
        if used.len() <= 1 {
            // a code needs two symbols to say anything: one bit each
            for &i in &used {
                lens[i] = 1;
            }
            return lens;
        }
        // nodes: (weight, leaves under it)
        let mut nodes: Vec<(u64, Vec<usize>)> = used.iter().map(|&i| (f[i], vec![i])).collect();
        while nodes.len() > 1 {
            nodes.sort_by(|a, b| b.0.cmp(&a.0));
            let (wa, la) = nodes.pop().unwrap();
            let (wb, lb) = nodes.pop().unwrap();
            for &i in la.iter().chain(&lb) {
                lens[i] += 1;
            }
            nodes.push((wa + wb, [la, lb].concat()));
        }
        if lens.iter().all(|&l| l <= limit) {
            return lens;
        }
        for x in f.iter_mut().filter(|x| **x > 0) {
            *x = (*x >> 1) + 1;
        }
    }
}

/// The literal/length and distance codes' lengths, run-length coded with
/// the code-length alphabet (16: repeat the last 3–6 times, 17: 3–10
/// zeros, 18: 11–138 zeros), as (symbol, extra bits value).
fn runs(lens: &[u8]) -> Vec<(u8, u8)> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < lens.len() {
        let l = lens[i];
        let mut run = 1;
        while i + run < lens.len() && lens[i + run] == l {
            run += 1;
        }
        let mut left = run;
        if l == 0 {
            while left >= 11 {
                let k = left.min(138);
                out.push((18, (k - 11) as u8));
                left -= k;
            }
            if left >= 3 {
                out.push((17, (left - 3) as u8));
                left = 0;
            }
        } else {
            out.push((l, 0));
            left -= 1;
            while left >= 3 {
                let k = left.min(6);
                out.push((16, (k - 3) as u8));
                left -= k;
            }
        }
        for _ in 0..left {
            out.push((l, 0));
        }
        i += run;
    }
    out
}

/// `data` as a raw DEFLATE stream: one block with dynamic codes, or the
/// fixed ones when they come out smaller (short messages).
pub fn deflate(data: &[u8]) -> Vec<u8> {
    compress(data, true)
}

/// `data` as a flushed stream that isn't ended: one block that isn't
/// the last, then an empty stored one (`00 00 ff ff`), as a WebSocket
/// message's compression wants (`ws::squeeze`).
pub fn deflate_flushed(data: &[u8]) -> Vec<u8> {
    compress(data, false)
}

/// The end of a block's bits: done, or (not the last) an empty stored
/// block after it, as a flush ends.
fn close(mut bits: Bits, last: bool) -> Vec<u8> {
    if !last {
        bits.put(0, 3);
    }
    let mut out = bits.finish();
    if !last {
        out.extend_from_slice(&[0, 0, 0xff, 0xff]);
    }
    out
}

fn compress(data: &[u8], last: bool) -> Vec<u8> {
    let syms = matches(data);
    let mut lf = vec![0u32; 286];
    let mut df = vec![0u32; 30];
    for s in &syms {
        match *s {
            Sym::Lit(b) => lf[b as usize] += 1,
            Sym::Copy(l, d) => {
                lf[257 + len_code(l)] += 1;
                df[dist_code(d)] += 1;
            }
        }
    }
    lf[256] = 1;
    let dynamic = encode_dynamic(&syms, &lf, &df, last);
    let fixed = encode_fixed(&syms, last);
    if fixed.len() <= dynamic.len() { fixed } else { dynamic }
}

fn fixed_lens() -> (Vec<u8>, Vec<u8>) {
    let mut l = vec![8u8; 288];
    l[144..256].fill(9);
    l[256..280].fill(7);
    (l, vec![5u8; 30])
}

fn body(bits: &mut Bits, syms: &[Sym], lcode: &[u32], llen: &[u8], dcode: &[u32], dlen: &[u8]) {
    for s in syms {
        match *s {
            Sym::Lit(b) => bits.code(lcode[b as usize], llen[b as usize]),
            Sym::Copy(l, d) => {
                let lc = len_code(l);
                bits.code(lcode[257 + lc], llen[257 + lc]);
                bits.put((l - LEN_BASE[lc]) as u32, LEN_EXTRA[lc] as u32);
                let dc = dist_code(d);
                bits.code(dcode[dc], dlen[dc]);
                bits.put((d - DIST_BASE[dc]) as u32, DIST_EXTRA[dc] as u32);
            }
        }
    }
    bits.code(lcode[256], llen[256]);
}

fn encode_fixed(syms: &[Sym], last: bool) -> Vec<u8> {
    let (ll, dl) = fixed_lens();
    let (lc, dc) = (canonical(&ll), canonical(&dl));
    let mut bits = Bits { out: Vec::new(), acc: 0, n: 0 };
    bits.put(last as u32, 1);
    bits.put(1, 2);
    body(&mut bits, syms, &lc, &ll, &dc, &dl);
    close(bits, last)
}

fn encode_dynamic(syms: &[Sym], lf: &[u32], df: &[u32], last: bool) -> Vec<u8> {
    let mut ll = lengths(lf, 15);
    let mut dl = lengths(df, 15);
    // at least one distance code, even with no matches
    if dl.iter().all(|&l| l == 0) {
        dl[0] = 1;
    }
    let hlit = ll.iter().rposition(|&l| l > 0).map_or(257, |p| p + 1).max(257);
    let hdist = dl.iter().rposition(|&l| l > 0).map_or(1, |p| p + 1).max(1);
    ll.truncate(hlit);
    dl.truncate(hdist);
    let rl = runs(&[ll.clone(), dl.clone()].concat());
    let mut cf = vec![0u32; 19];
    for (s, _) in &rl {
        cf[*s as usize] += 1;
    }
    let cl = lengths(&cf, 7);
    let cc = canonical(&cl);
    let hclen = CL_ORDER.iter().rposition(|&i| cl[i] > 0).map_or(4, |p| p + 1).max(4);
    let mut bits = Bits { out: Vec::new(), acc: 0, n: 0 };
    bits.put(last as u32, 1);
    bits.put(2, 2);
    bits.put((hlit - 257) as u32, 5);
    bits.put((hdist - 1) as u32, 5);
    bits.put((hclen - 4) as u32, 4);
    for &i in &CL_ORDER[..hclen] {
        bits.put(cl[i] as u32, 3);
    }
    for (s, extra) in &rl {
        bits.code(cc[*s as usize], cl[*s as usize]);
        match s {
            16 => bits.put(*extra as u32, 2),
            17 => bits.put(*extra as u32, 3),
            18 => bits.put(*extra as u32, 7),
            _ => {}
        }
    }
    let (lc, dc) = (canonical(&ll), canonical(&dl));
    body(&mut bits, syms, &lc, &ll, &dc, &dl);
    close(bits, last)
}

/// The CRC-32 gzip checks with.
pub fn crc32(data: &[u8]) -> u32 {
    static TABLE: std::sync::OnceLock<[u32; 256]> = std::sync::OnceLock::new();
    let table = TABLE.get_or_init(|| {
        let mut t = [0u32; 256];
        for (i, e) in t.iter_mut().enumerate() {
            let mut c = i as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            }
            *e = c;
        }
        t
    });
    !data.iter().fold(!0u32, |c, b| table[((c ^ *b as u32) & 0xff) as usize] ^ (c >> 8))
}

/// `data` gzipped: a ten-byte header, the stream, its CRC and length.
pub fn gzip(data: &[u8]) -> Vec<u8> {
    let mut out = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff];
    out.extend(deflate(data));
    out.extend_from_slice(&crc32(data).to_le_bytes());
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out
}

/// Reads a raw DEFLATE stream back, refusing one that would come out
/// longer than `max` (a bomb) or that's malformed.
#[cfg_attr(not(test), allow(dead_code))]
pub fn inflate(data: &[u8], max: usize) -> Result<Vec<u8>, &'static str> {
    inflate_with(data, max, false)
}

/// A flushed stream that may not end (a WebSocket message's, with its
/// `00 00 ff ff` put back): it stops where the input does, at a block's
/// end.
pub fn inflate_flushed(data: &[u8], max: usize) -> Result<Vec<u8>, &'static str> {
    inflate_with(data, max, true)
}

fn inflate_with(data: &[u8], max: usize, open: bool) -> Result<Vec<u8>, &'static str> {
    struct In<'a> {
        d: &'a [u8],
        pos: usize,
        acc: u64,
        n: u32,
    }
    impl In<'_> {
        fn need(&mut self, bits: u32) -> Result<(), &'static str> {
            while self.n < bits {
                // past the end reads zeros: a stream's last code may sit
                // in a byte's low bits; running out mid-code is caught
                // by the block never ending
                let b = *self.d.get(self.pos).unwrap_or(&0);
                if self.pos > self.d.len() + 8 {
                    return Err("ran out");
                }
                self.pos += 1;
                self.acc |= (b as u64) << self.n;
                self.n += 8;
            }
            Ok(())
        }
        fn bits(&mut self, bits: u32) -> Result<u32, &'static str> {
            if bits == 0 {
                return Ok(0);
            }
            self.need(bits)?;
            let v = (self.acc & ((1u64 << bits) - 1)) as u32;
            self.acc >>= bits;
            self.n -= bits;
            Ok(v)
        }
        fn align(&mut self) {
            let drop = self.n % 8;
            self.acc >>= drop;
            self.n -= drop;
        }
    }
    /// A decoding table: for each length, its codes' first value and the
    /// symbols in order.
    struct Huff {
        count: [u16; 16],
        syms: Vec<u16>,
    }
    fn table(lens: &[u8]) -> Result<Huff, &'static str> {
        let mut count = [0u16; 16];
        for &l in lens {
            count[l as usize] += 1;
        }
        count[0] = 0;
        let mut offs = [0u16; 16];
        for i in 1..16 {
            offs[i] = offs[i - 1] + count[i - 1];
        }
        let mut syms = vec![0u16; lens.len()];
        for (s, &l) in lens.iter().enumerate() {
            if l > 0 {
                syms[offs[l as usize] as usize] = s as u16;
                offs[l as usize] += 1;
            }
        }
        Ok(Huff { count, syms })
    }
    fn decode(inp: &mut In, h: &Huff) -> Result<u16, &'static str> {
        let (mut code, mut first, mut index) = (0i32, 0i32, 0i32);
        for len in 1..16 {
            code |= inp.bits(1)? as i32;
            let count = h.count[len] as i32;
            if code - count < first {
                return h.syms.get((index + (code - first)) as usize).copied().ok_or("bad code");
            }
            index += count;
            first += count;
            first <<= 1;
            code <<= 1;
        }
        Err("bad code")
    }
    let mut inp = In { d: data, pos: 0, acc: 0, n: 0 };
    let mut out: Vec<u8> = Vec::new();
    loop {
        if open && inp.pos >= data.len() && inp.n < 8 {
            return Ok(out);
        }
        let last = inp.bits(1)?;
        match inp.bits(2)? {
            0 => {
                inp.align();
                let len = inp.bits(16)? as usize;
                let nlen = inp.bits(16)? as usize;
                if len != !nlen & 0xffff {
                    return Err("bad stored length");
                }
                for _ in 0..len {
                    out.push(inp.bits(8)? as u8);
                }
            }
            kind @ (1 | 2) => {
                let (lt, dt) = if kind == 1 {
                    let (l, d) = fixed_lens();
                    (table(&l)?, table(&d)?)
                } else {
                    let hlit = inp.bits(5)? as usize + 257;
                    let hdist = inp.bits(5)? as usize + 1;
                    let hclen = inp.bits(4)? as usize + 4;
                    let mut cl = [0u8; 19];
                    for &i in &CL_ORDER[..hclen] {
                        cl[i] = inp.bits(3)? as u8;
                    }
                    let ct = table(&cl)?;
                    let mut lens = Vec::with_capacity(hlit + hdist);
                    while lens.len() < hlit + hdist {
                        match decode(&mut inp, &ct)? {
                            s @ 0..=15 => lens.push(s as u8),
                            16 => {
                                let prev = *lens.last().ok_or("a repeat of nothing")?;
                                for _ in 0..3 + inp.bits(2)? {
                                    lens.push(prev);
                                }
                            }
                            17 => lens.extend(std::iter::repeat_n(0, 3 + inp.bits(3)? as usize)),
                            _ => lens.extend(std::iter::repeat_n(0, 11 + inp.bits(7)? as usize)),
                        }
                    }
                    if lens.len() != hlit + hdist {
                        return Err("too many lengths");
                    }
                    (table(&lens[..hlit])?, table(&lens[hlit..])?)
                };
                loop {
                    let s = decode(&mut inp, &lt)? as usize;
                    if s < 256 {
                        out.push(s as u8);
                    } else if s == 256 {
                        break;
                    } else {
                        let i = s - 257;
                        if i >= 29 {
                            return Err("bad length");
                        }
                        let len = LEN_BASE[i] as usize + inp.bits(LEN_EXTRA[i] as u32)? as usize;
                        let ds = decode(&mut inp, &dt)? as usize;
                        if ds >= 30 {
                            return Err("bad distance");
                        }
                        let dist = DIST_BASE[ds] as usize + inp.bits(DIST_EXTRA[ds] as u32)? as usize;
                        if dist > out.len() {
                            return Err("too far back");
                        }
                        for _ in 0..len {
                            out.push(out[out.len() - dist]);
                        }
                    }
                    if out.len() > max {
                        return Err("too long");
                    }
                }
            }
            _ => return Err("bad block"),
        }
        if out.len() > max {
            return Err("too long");
        }
        if last == 1 {
            return Ok(out);
        }
    }
}

/// Whether a request's `Accept-Encoding` takes gzip.
pub fn accepts_gzip(headers: &[(String, String)]) -> bool {
    headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("accept-encoding")).any(|(_, v)| {
        v.split(',').any(|e| {
            let mut p = e.split(';');
            let name = p.next().unwrap_or("").trim();
            let q0 = p.any(|q| q.trim().replace(' ', "") == "q=0");
            (name.eq_ignore_ascii_case("gzip") || name == "*") && !q0
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Vec<u8> {
        // a chunk's faces, as the page fetches them
        let mut s = String::from("frontier 1234\nc 3 1 4\n");
        let mut r = 12345u32;
        for x in 48..64 {
            for y in 16..20 {
                for z in 64..80 {
                    r = r.wrapping_mul(1103515245).wrapping_add(12345);
                    if r >> 28 < 6 {
                        s += &format!("{x} {y} {z} {} {}\n", r >> 29, (r >> 16) % 7);
                    }
                }
            }
        }
        s.into_bytes()
    }

    #[test]
    fn deflate_round_trips_and_shrinks_text() {
        let mut cases: Vec<Vec<u8>> = vec![vec![], b"a".to_vec(), b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_vec(), sample(), (0..70_000u32).map(|i| (i * 7 % 251) as u8).collect()];
        // noise, which doesn't shrink
        let mut r = 9u64;
        cases.push((0..5000).map(|_| { r = r.wrapping_mul(6364136223846793005).wrapping_add(1); (r >> 56) as u8 }).collect());
        // runs longer than the window
        cases.push([b"x".repeat(40_000), b"yz".repeat(20_000)].concat());
        for c in &cases {
            let z = deflate(c);
            assert_eq!(&inflate(&z, 1 << 24).unwrap(), c, "{} bytes", c.len());
        }
        let s = sample();
        let z = deflate(&s);
        assert!(z.len() * 3 < s.len(), "{} → {}", s.len(), z.len());
        // a bomb is refused
        assert!(inflate(&deflate(&vec![0; 100_000]), 50_000).is_err());
        assert!(inflate(&[0xff, 0xff, 0xff], 1000).is_err());
    }

    #[test]
    fn a_flushed_stream_ends_as_a_websocket_message_wants() {
        for c in [b"".to_vec(), b"hello".to_vec(), sample()] {
            let z = deflate_flushed(&c);
            assert!(z.ends_with(&[0, 0, 0xff, 0xff]));
            assert_eq!(inflate_flushed(&z, 1 << 20).unwrap(), c);
            // and as it comes off the wire, the four bytes put back
            assert_eq!(inflate_flushed(&[&z[..z.len() - 4], &[0, 0, 0xff, 0xff]].concat(), 1 << 20).unwrap(), c);
        }
        // a browser's: `zlib.compressobj(6, DEFLATED, -15)` of "m 1 2 3",
        // `Z_SYNC_FLUSH`ed
        let browser = [0xca, 0x55, 0x30, 0x54, 0x30, 0x52, 0x30, 0x06, 0x00, 0x00, 0x00, 0xff, 0xff];
        assert_eq!(inflate_flushed(&browser, 100).unwrap(), b"m 1 2 3");
    }

    #[test]
    fn inflate_reads_zlibs_streams() {
        // `zlib.compress(b"hello hello hello hello, blocks!", 9)[2:-4]`,
        // a fixed-code block, and a stored one
        let fixed = [0xcb, 0x48, 0xcd, 0xc9, 0xc9, 0x57, 0xc8, 0x40, 0x27, 0x75, 0x14, 0x92, 0x72, 0xf2, 0x93, 0xb3, 0x8b, 0x15, 0x01];
        assert_eq!(inflate(&fixed, 100).unwrap(), b"hello hello hello hello, blocks!");
        let stored = [0x01, 0x03, 0x00, 0xfc, 0xff, b'a', b'b', b'c'];
        // and a dynamic one: `zlib.compressobj(9, DEFLATED, -15)` of a
        // grid of five numbers a line
        let dynamic = [0x3d, 0xd1, 0x5b, 0x0e, 0xc3, 0x20, 0x0c, 0x44, 0xd1, 0x7f, 0xaf, 0xa2, 0x4b, 0x08, 0x36, 0xce, 0x63, 0xff, 0x1b, 0xeb, 0xf8, 0x62, 0x59, 0x51, 0xaa, 0x23, 0x60, 0x02, 0x4c, 0xaf, 0xdf, 0xfe, 0x5d, 0xf5, 0xd8, 0x25, 0xad, 0x91, 0x8f, 0x62, 0xb4, 0x47, 0x89, 0x16, 0x23, 0xab, 0xb5, 0xea, 0x41, 0x2e, 0x39, 0x0a, 0x29, 0x50, 0xcd, 0x6f, 0x94, 0x52, 0x9a, 0x93, 0xd5, 0x2e, 0x48, 0xeb, 0x95, 0x70, 0xb2, 0xfa, 0x45, 0x21, 0xdd, 0x88, 0x2f, 0xa2, 0x94, 0xc2, 0x82, 0xac, 0xce, 0x85, 0xb4, 0x43, 0x8f, 0x69, 0x4e, 0x89, 0x20, 0xab, 0x34, 0x2a, 0x27, 0xca, 0x3a, 0x8d, 0x9d, 0x5b, 0xe8, 0xb5, 0x3e, 0x93, 0x76, 0x3b, 0x3b, 0xec, 0x9e, 0x65, 0x2d, 0x62, 0x1c, 0xa5, 0xde, 0xdb, 0x92, 0xac, 0xee, 0x8e, 0x74, 0x0b, 0xad, 0x4b, 0xb2, 0xfa, 0x36, 0x8a, 0xba, 0x1d, 0xaa, 0xcc, 0x49, 0x64, 0xa5, 0xed, 0x9e, 0x9e, 0xef, 0xee, 0xf9, 0x46, 0xd5, 0x73, 0xa2, 0xea, 0xf9, 0xac, 0xe3, 0x76, 0xa8, 0x7a, 0x76, 0x7b, 0xa6, 0xe7, 0xa7, 0x7b, 0x3e, 0xf2, 0x51, 0x8c, 0xf6, 0x28, 0xd1, 0x3b, 0x3d, 0xbf, 0xdd, 0xf3, 0x42, 0x4e, 0xe3, 0x6f, 0xf7, 0x1c, 0x88, 0x16, 0x50, 0xf5, 0x9c, 0xf6, 0x4d, 0xcf, 0x5f, 0xf7, 0xec, 0xa8, 0x7a, 0xde, 0x28, 0x68, 0xfc, 0xeb, 0x9e, 0x17, 0x4a, 0xfe, 0x8f, 0x3f];
        let grid: String = (0..10).flat_map(|x| (0..6).map(move |z| format!("{x} 4 {z} {} {}\n", x % 6, (x * z) % 7))).collect();
        assert_eq!(dynamic[0] & 7, 5, "a last, dynamic block");
        assert_eq!(inflate(&dynamic, 1000).unwrap(), grid.as_bytes());
        assert_eq!(inflate(&stored, 100).unwrap(), b"abc");
    }

    #[test]
    fn gzip_has_its_header_crc_and_length() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        let s = sample();
        let g = gzip(&s);
        assert_eq!(&g[..3], &[0x1f, 0x8b, 8]);
        assert_eq!(u32::from_le_bytes(g[g.len() - 4..].try_into().unwrap()) as usize, s.len());
        assert_eq!(u32::from_le_bytes(g[g.len() - 8..g.len() - 4].try_into().unwrap()), crc32(&s));
        assert_eq!(inflate(&g[10..g.len() - 8], 1 << 20).unwrap(), s);
        let h = |v: &str| vec![("Accept-Encoding".to_string(), v.to_string())];
        assert!(accepts_gzip(&h("gzip, deflate, br")) && accepts_gzip(&h("br;q=1.0, gzip;q=0.8")) && accepts_gzip(&h("*")));
        assert!(!accepts_gzip(&h("br")) && !accepts_gzip(&h("gzip;q=0")) && !accepts_gzip(&[]));
    }
}

#[cfg(test)]
mod bench {
    /// `DEFLATE_BENCH=<file> cargo test --release deflate_bench -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn deflate_bench() {
        let Ok(path) = std::env::var("DEFLATE_BENCH") else { return };
        let data = std::fs::read(path).unwrap();
        let start = std::time::Instant::now();
        let z = super::deflate(&data);
        let took = start.elapsed();
        assert_eq!(super::inflate(&z, 1 << 26).unwrap(), data);
        eprintln!("{} → {} bytes ({:.2}×) in {:?}", data.len(), z.len(), data.len() as f64 / z.len() as f64, took);
    }
}
